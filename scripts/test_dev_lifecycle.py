"""No Docker/database mutations: mocks plus two exclusively test-owned process groups."""
import contextlib
import importlib.util
import io
import json
import os
from pathlib import Path
import pty
import select
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

SCRIPTS = Path(__file__).resolve().parent
def module(name, filename):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / filename)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result

life = module('dev_lifecycle', 'dev-lifecycle.py')
installer = module('install_dev_commands', 'install-dev-commands.py')


class LifecycleTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.stack = contextlib.ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(patch.object(life, 'ROOT', self.root))
        self.stack.enter_context(patch.object(life, 'STATE', self.root / 'state'))
        self.stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        life.private_directory(life.STATE)

    def record(self, pid=1234):
        return {'version':1,'root':str(self.root),'kind':'backend','pid':pid,'pgid':pid,
                'uid':os.getuid(),'started':'Mon Dec 14 12:00:00 2026','token':'a'*32}

    def identity(self, record):
        return {'uid':record['uid'],'pgid':record['pgid'],'started':record['started'],
                'command':f'python3 {life.SCRIPT} _serve backend {record["token"]}'}

    def test_reused_pid_wrong_command_and_foreign_group_never_receive_signals(self):
        record = self.record()
        for changes in ({'started':'different'}, {'command':'unrelated server'}, {'pgid':9999}, {'uid':9999}):
            with patch.object(life, 'ps', return_value={**self.identity(record), **changes}), \
                 patch.object(life, 'cwd', return_value=self.root), patch.object(life.os, 'killpg') as kill:
                with self.assertRaises(ValueError):life.stop_record('backend',record)
                kill.assert_not_called()

    def test_unique_command_token_and_working_directory_are_required(self):
        record = self.record()
        with patch.object(life, 'ps', return_value=self.identity(record)),patch.object(life,'cwd',return_value=self.root):
            self.assertTrue(life.owned(record,'backend'))
        with patch.object(life,'ps',return_value=self.identity(record)),patch.object(life,'cwd',return_value=self.root/'foreign'):
            with self.assertRaises(ValueError):life.owned(record,'backend')
        with patch.object(life,'ps',return_value=self.identity({**record,'token':'b'*32})):
            with self.assertRaises(ValueError):life.owned(record,'backend')

    def test_stale_empty_group_is_removed_but_orphans_and_legacy_records_are_not_adopted(self):
        life.save_record('backend',self.record())
        with patch.object(life,'ps',return_value=None),patch.object(life,'group_members',return_value=[999]):
            with self.assertRaises(ValueError):life.load_record('backend')
        self.assertTrue(life.record_path('backend').exists())
        with patch.object(life,'ps',return_value=None),patch.object(life,'group_members',return_value=[]):
            self.assertIsNone(life.load_record('backend'))
        (life.STATE/'backend.pid').write_text('old untrusted PID')
        with self.assertRaises(ValueError):life.load_record('backend')

    def test_malformed_and_symlinked_records_are_refused(self):
        path = life.record_path('backend')
        path.write_text('not JSON');path.chmod(0o600)
        with self.assertRaises(ValueError):life.load_record('backend')
        path.unlink();path.symlink_to(self.root/'unrelated')
        with self.assertRaises(ValueError):life.load_record('backend')

    def test_lock_prevents_overlapping_start_and_stop(self):
        with life.locked():
            with self.assertRaises(ValueError):
                with life.locked():pass
        with life.locked():pass

    def test_existing_services_are_preserved_and_never_claimed(self):
        with patch.object(life.shutil,'which',return_value='/tool'), \
             patch.object(life,'listeners',return_value=[9911]), \
             patch.object(life,'ps',return_value={'pgid':9911}), \
             patch.object(life,'expected_listener',return_value=True), \
             patch.object(life,'docker_ready'),patch.object(life,'auth_services'), \
             patch.object(life,'preflight'),patch.object(life,'web_ready'), \
             patch.object(life,'start_service') as start,patch.object(life,'save_record') as claim:
            life.start()
            start.assert_not_called();claim.assert_not_called()

    def test_preflight_failure_never_starts_servers(self):
        with patch.object(life.shutil,'which',return_value='/tool'), \
             patch.object(life,'existing_service',return_value=False), \
             patch.object(life,'docker_ready'),patch.object(life,'auth_services'), \
             patch.object(life,'preflight',side_effect=ValueError('schema behind')), \
             patch.object(life,'start_service') as start:
            with self.assertRaises(ValueError):life.start()
            start.assert_not_called()

    def test_preflight_precedes_server_start_without_migration_arguments(self):
        order=[]
        with patch.object(life.shutil,'which',return_value='/tool'), \
             patch.object(life,'existing_service',return_value=False), \
             patch.object(life,'docker_ready'),patch.object(life,'auth_services'), \
             patch.object(life,'preflight',side_effect=lambda:order.append('check')), \
             patch.object(life,'web_ready'), \
             patch.object(life,'start_service',side_effect=lambda kind:order.append(kind)):
            life.start()
        self.assertEqual(order,['check','backend','frontend'])
        with patch.object(life.socket,'create_connection'),patch.object(life.subprocess,'run') as run:
            life.preflight()
            self.assertEqual(run.call_args.args[0][-1],'--check')
            self.assertNotIn('--migrate',run.call_args.args[0])

    def test_port_race_records_spawned_pid_and_only_cleans_its_own_group(self):
        process=Mock(pid=1234)
        process.poll.return_value=None
        with patch.object(life.subprocess,'Popen',return_value=process), \
             patch.object(life,'ps',side_effect=[self.identity(self.record()),{'pgid':9911}]), \
             patch.object(life,'listeners',return_value=[9911]), \
             patch.object(life,'stop_record') as stop:
            with self.assertRaisesRegex(ValueError,'another process acquired'):life.start_service('backend')
            self.assertEqual(stop.call_args.args[1]['pid'],1234)
            self.assertNotEqual(stop.call_args.args[1]['pid'],9911)

    def test_all_stop_records_are_checked_before_any_side_effect(self):
        with patch.object(life,'load_record',side_effect=[self.record(),ValueError('foreign record')]), \
             patch.object(life,'stop_record') as stop,patch.object(life,'auth_services') as auth_stop:
            with self.assertRaises(ValueError):life.stop()
            stop.assert_not_called();auth_stop.assert_not_called()

    def test_auth_operations_reuse_ownership_guard_and_explicit_service_allowlist(self):
        with patch.object(life.auth,'check_source'),patch.object(life.auth,'check_reset_ownership') as ownership, \
             patch.object(life.auth,'check_compose'),patch.object(life.auth,'compose') as compose:
            life.auth_services('start')
            self.assertIn('--no-recreate',compose.call_args.args)
            self.assertEqual(set(compose.call_args.args[-3:]),life.auth.SERVICES)
            ownership.assert_called_once()
            compose.reset_mock()
            life.auth_services('stop')
            self.assertEqual(compose.call_args.args,('stop','--timeout','20',*sorted(life.auth.SERVICES)))
            self.assertNotIn('down',compose.call_args.args)

    def test_docker_is_only_opened_when_engine_is_unavailable(self):
        with patch.object(life.subprocess,'run',return_value=SimpleNamespace(returncode=0)) as run:
            life.docker_ready()
            self.assertEqual(run.call_count,1)
        with patch.object(life.sys,'platform','darwin'), \
             patch.object(life.subprocess,'run',side_effect=[SimpleNamespace(returncode=1),SimpleNamespace(returncode=0),SimpleNamespace(returncode=0)]) as run:
            life.docker_ready()
            self.assertEqual(run.call_args_list[1].args[0],['open','-a','Docker'])

    def test_unowned_stop_leaves_servers_and_unavailable_docker_untouched(self):
        with patch.object(life.shutil,'which',return_value=None), \
             patch.object(life,'stop_record') as stop,patch.object(life,'auth_services') as auth_stop:
            life.stop();life.stop()
            stop.assert_not_called();auth_stop.assert_not_called()

    def test_migration_preserves_unmanaged_listener_and_reports_pid(self):
        with patch.object(life, 'listeners', return_value=[9911]), \
             patch.object(life, 'ps', return_value={'pgid': 9911}), \
             patch.object(life, 'stop_record') as stop:
            with self.assertRaisesRegex(ValueError, r'9911.*lsof.*original terminal'):
                with life.paused_backend_for_migration():
                    self.fail('Migration entered with an unmanaged listener')
            stop.assert_not_called()

    def test_migration_refuses_listener_outside_verified_group(self):
        with patch.object(life, 'listeners', return_value=[9911]), \
             patch.object(life, 'load_record', return_value=self.record()), \
             patch.object(life, 'ps', return_value={'pgid': 9911, 'uid': os.getuid()}), \
             patch.object(life, 'stop_record') as stop:
            with self.assertRaisesRegex(ValueError, '9911'):
                with life.paused_backend_for_migration():
                    self.fail('Migration entered with a foreign group')
            stop.assert_not_called()

    def test_migration_only_restores_previously_running_backend_after_success(self):
        for scenario in ('idle', 'ready', 'keycloak-down', 'migration-failed', 'port-race'):
            with self.subTest(scenario=scenario), contextlib.ExitStack() as stack:
                record = self.record() if scenario != 'idle' else None
                stack.enter_context(patch.object(life, 'load_record', return_value=record))
                stack.enter_context(patch.object(life, 'listeners', return_value=[1235] if record else []))
                stack.enter_context(patch.object(life, 'ps', return_value=self.identity(self.record())))
                stack.enter_context(patch.object(life, 'expected_listener', return_value=True))
                stop = stack.enter_context(patch.object(life, 'stop_record'))
                start = stack.enter_context(patch.object(life, 'start_service'))
                ready = stack.enter_context(patch.object(life, 'keycloak_ready', return_value=scenario != 'keycloak-down'))
                free = stack.enter_context(patch.object(life, 'require_migration_port_free'))
                if scenario == 'port-race':
                    free.side_effect = [None, ValueError('Port 4000 occupied by PID 9911')]
                auth_services = stack.enter_context(patch.object(life, 'auth_services'))

                def apply():
                    with life.paused_backend_for_migration():
                        self.assertEqual(stop.call_count, int(record is not None))
                        start.assert_not_called()
                        with self.assertRaisesRegex(ValueError, 'Another lifecycle command'):
                            with life.locked():
                                self.fail('Migration did not retain the lifecycle lock')
                        if scenario == 'migration-failed':
                            raise ValueError('Migration failed; backup preserved')

                if scenario in ('migration-failed', 'port-race'):
                    with self.assertRaisesRegex(ValueError, 'backup preserved|verified.*9911'):
                        apply()
                else:
                    apply()

                if scenario == 'ready':
                    start.assert_called_once_with('backend')
                else:
                    start.assert_not_called()
                if scenario in ('idle', 'migration-failed'):
                    ready.assert_not_called()
                auth_services.assert_not_called()

    def test_restore_requires_the_expected_local_keycloak_issuer(self):
        issuer = 'http://auth.magnum.test:8080/realms/magnum'
        for payload, expected in (({'issuer': issuer}, True), ({'issuer': issuer + '-other'}, False)):
            with patch.object(life.urllib.request, 'build_opener') as build:
                opener = build.return_value
                opener.open.return_value.__enter__.return_value.read.return_value = json.dumps(payload).encode()
                self.assertEqual(life.keycloak_ready(), expected)
                opener.open.assert_called_once_with(issuer + '/.well-known/openid-configuration', timeout=3)
        with patch.object(life.urllib.request, 'build_opener') as build:
            build.return_value.open.side_effect = TimeoutError()
            self.assertFalse(life.keycloak_ready())

    def test_hidden_listener_blocks_migration_without_exposing_process_args(self):
        with patch.object(life, 'listeners', return_value=[]), patch.object(life.socket, 'create_connection'):
            with self.assertRaisesRegex(ValueError, 'PID.*unavailable to this account'):
                life.require_migration_port_free()

    def test_real_owned_group_stops_while_independent_test_group_survives(self):
        # These are inert test-only processes: no real ports, DBs, Docker or Magnum servers.
        script=self.root/'fixture.py'
        script.write_text('''import signal,subprocess,sys
child=subprocess.Popen([sys.executable,'-c','import signal; signal.pause()'])
def stop(*args):
 child.terminate();child.wait();sys.exit(0)
signal.signal(signal.SIGTERM,stop)
print('READY',flush=True)
signal.pause()
''')
        with patch.object(life,'SCRIPT',script):
            processes=[]
            try:
                for token in ('a'*32,'b'*32):
                    proc=subprocess.Popen([sys.executable,str(script),'_serve','backend',token],cwd=self.root,
                                          stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,start_new_session=True)
                    processes.append(proc)
                    self.assertTrue(select.select([proc.stdout],[],[],5)[0])
                    self.assertEqual(proc.stdout.readline().strip(),'READY')
                target,unrelated=processes
                record={**self.record(target.pid),'started':life.ps(target.pid)['started']}
                life.save_record('backend',record)
                self.assertTrue(life.owned(record,'backend'))
                life.stop_record('backend',record,timeout=5)
                target.wait(timeout=5)
                self.assertIsNone(unrelated.poll())
                self.assertFalse(life.record_path('backend').exists())
            finally:
                for proc in processes:
                    if proc.poll() is None:
                        proc.terminate()
                    proc.wait(timeout=5)
                    proc.stdout.close()


class InstallationTest(unittest.TestCase):
    def test_backups_symlinks_path_and_repeat_install(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            home=root/'home';bin_dir=home/'.local/bin';bin_dir.mkdir(parents=True)
            repo=root/'repo';(repo/'scripts').mkdir(parents=True)
            for name in installer.COMMANDS:
                (bin_dir/name).write_text('old reviewed command '+name)
                path=repo/'scripts'/name;path.write_text('#!/bin/bash\nexit 0\n');path.chmod(0o755)
            original='# unrelated configuration\n'+installer.OLD_PATH_LINE+'\n'
            (home/'.zshrc').write_text(original)
            with patch.object(installer,'ROOT',repo):
                plan=installer.install(home)
                self.assertTrue(plan['zsh_change']);self.assertFalse((bin_dir/installer.COMMANDS[0]).is_symlink())
                applied=installer.install(home,True)
                backup=Path(applied['backup'])
                self.assertEqual((backup/'zshrc').read_text(),original)
                for name in installer.COMMANDS:
                    self.assertEqual((backup/name).read_text(),'old reviewed command '+name)
                    self.assertEqual((bin_dir/name).resolve(),(repo/'scripts'/name).resolve())
                self.assertEqual((home/'.zshrc').read_text().count(installer.PATH_BLOCK),1)
                again=installer.install(home,True)
                self.assertNotIn('backup',again)
                self.assertFalse(again['zsh_change'])

    def test_custom_path_configuration_is_not_duplicated(self):
        custom='path=("$HOME/.local/bin" $path)\n# keep my configuration\n'
        self.assertEqual(installer.zsh_config(custom),custom)
        self.assertEqual(installer.zsh_config(installer.PATH_BLOCK+'\n'),installer.PATH_BLOCK+'\n')


class ShellCommandsTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name)
        for name in installer.COMMANDS:
            shutil.copy2(SCRIPTS/name,self.root/name)
        # Exact migration arguments are observed by an inert substitute, never Mix.
        (self.root/'dev-backend.py').write_text('import sys,json\nfrom pathlib import Path\nPath(__file__).with_suffix(".called").write_text(json.dumps(sys.argv[1:]))\nprint("MOCK_ONLY")\n')

    def test_migration_help_yes_flag_and_noninteractive_confirmation_never_migrate(self):
        command=['bash',str(self.root/'migrate_magnum_safely')]
        help_result=subprocess.run(command+['--help'],capture_output=True,text=True)
        self.assertEqual(help_result.returncode,0)
        self.assertIn('Unmanaged listeners',help_result.stdout)
        for args in ([],['--yes']):
            result=subprocess.run(command+args,input='MIGRATE scheduler_api_dev\n',capture_output=True,text=True)
            self.assertNotEqual(result.returncode,0)
            self.assertNotIn('MOCK_ONLY',result.stdout)
            self.assertFalse((self.root/'dev-backend.called').exists())

    def test_interactive_cancel_and_exact_confirmation_with_mock_launcher(self):
        for answer,expected in [('no',1),('MIGRATE scheduler_api_dev',0)]:
            master,slave=pty.openpty()
            proc=subprocess.Popen(['bash',str(self.root/'migrate_magnum_safely')],stdin=slave,stdout=slave,stderr=slave)
            os.close(slave)
            output=b''
            try:
                deadline=time.monotonic()+5
                while b'to continue:' not in output and time.monotonic()<deadline:
                    if select.select([master],[],[],1)[0]:output+=os.read(master,4096)
                self.assertIn(b'to continue:',output)
                os.write(master,(answer+'\n').encode())
                proc.wait(timeout=5)
                while select.select([master],[],[],1)[0]:
                    try:
                        chunk=os.read(master,4096)
                        if not chunk:break
                        output+=chunk
                    except OSError:break
                self.assertEqual(proc.returncode,expected)
                called=self.root/'dev-backend.called'
                if expected==0:
                    self.assertTrue(called.exists())
                    self.assertEqual(json.loads(called.read_text()),['--migrate','--confirm-database','scheduler_api_dev'])
                else:
                    self.assertFalse(called.exists())
            finally:
                if proc.poll() is None:proc.terminate();proc.wait(timeout=5)
                os.close(master)

    def test_start_and_stop_help_resolve_repository_through_symlinks_from_any_directory(self):
        for name in ('start_all_the_things','stop_all_the_things'):
            link=self.root/('link-'+name);link.symlink_to(SCRIPTS/name)
            result=subprocess.run(['bash',str(link),'--help'],cwd=self.root,capture_output=True,text=True)
            self.assertEqual(result.returncode,0)
            self.assertIn('usage:',result.stdout)


if __name__=='__main__':
    unittest.main()
