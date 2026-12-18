#!/usr/bin/env python3
"""Local deterministic checks; no Docker, database, Git writes or external services."""
import contextlib
from collections import Counter
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT/'scripts'), str(Path(__file__).parent)]
import auth
import auth_shards
import gate
import run as runner
import nightly
import nightly_report
import browser_apt_sources
from run import counts

class GateTest(unittest.TestCase):
    def test_auth_startup_failure_exports_only_the_allowlisted_stage(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            output = io.StringIO()
            args = ['run.py', '--kind', 'browser', 'auth', '--', sys.executable, '-c',
                    'print("MAGNUM_AUTH_SETUP_FAILED compose_startup"); print("private registry detail"); raise SystemExit(1)']
            with patch.object(runner, 'ROOT', root), patch.object(sys, 'argv', args), \
                 patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''}), contextlib.redirect_stdout(output):
                self.assertEqual(runner.main(), 1)
            report = (root/'ci-artifacts/auth/result.json').read_text()
            for value in (output.getvalue(), report):
                self.assertIn('auth containers failed to pull, start or become healthy', value)
                self.assertNotIn('private registry detail', value)

    def test_nightly_reports_all_suites_and_retains_earlier_failure(self):
        from types import SimpleNamespace
        for codes in ((0,0,0),(1,0,0),(0,1,0),(0,0,1)):
            with self.subTest(codes=codes), patch.object(nightly.subprocess,'run',side_effect=[SimpleNamespace(returncode=n) for n in codes]) as run:
                self.assertEqual(nightly.main([]),int(any(codes)))
                self.assertEqual(run.call_count,3)
                for call,name in zip(run.call_args_list,('api','anonymous','authenticated')):
                    self.assertIn('nightly-'+name,call.args[0])

    def test_api_has_no_browser_fixture_and_discovery_is_disjoint(self):
        api=(ROOT/'frontend/playwright.api.config.ts').read_text()
        browser=(ROOT/'frontend/playwright.config.ts').read_text()
        self.assertIn("testDir:'./api'",api)
        self.assertIn("testDir: './e2e'",browser)
        self.assertNotIn("name: 'api'",browser)
        for path in (ROOT/'frontend/api').glob('*.spec.ts'):
            text=path.read_text()
            for forbidden in ('page.goto','page.evaluate','browser.newContext','from \'../ci/test\''):
                self.assertNotIn(forbidden,text)
        self.assertNotIn('page', (ROOT/'frontend/api/fixtures.ts').read_text())
        self.assertFalse((ROOT/'frontend/auth-e2e/onboarding-api.spec.ts').exists())
        self.assertFalse((ROOT/'frontend/e2e/contracts.api.spec.ts').exists())
    def test_every_failure_cancel_skip_missing_unknown_is_red(self):
        base = {name: {'result': 'success'} for name in gate.REQUIRED}
        self.assertEqual(gate.failures(base), [])
        for name in gate.REQUIRED:
            for result in ('failure','cancelled','skipped','timed_out','',None):
                with self.subTest(name=name,result=result):
                    self.assertIn(name,gate.failures({**base,name:{'result':result}}))
            self.assertIn(name,gate.failures({k:v for k,v in base.items() if k!=name}))

    def test_real_gate_rejects_failed_cancelled_or_missing_pr_shards(self):
        with tempfile.TemporaryDirectory() as directory:
            summary=Path(directory)/'summary.md'
            needs={name:{'result':'success'} for name in gate.REQUIRED}
            def run(jobs, event='pull_request'):
                return subprocess.run([sys.executable,str(ROOT/'scripts/ci/gate.py')],
                                      env={**os.environ,'MAGNUM_CI_NEEDS':json.dumps(jobs),
                                           'GITHUB_STEP_SUMMARY':str(summary), 'GITHUB_EVENT_NAME':event},
                                      capture_output=True).returncode
            self.assertEqual(run(needs), 0)
            for shard in ('auth', 'auth_signup'):
                for outcome in ('failure', 'cancelled', 'skipped'):
                    self.assertEqual(run({**needs, shard: {'result': outcome}}), 1)
                self.assertEqual(run({key: value for key, value in needs.items() if key != shard}), 1)
            for event in gate.UNSHARDED_EVENTS:
                unsharded = {**needs, 'auth_signup': {'result': 'skipped'}}
                self.assertEqual(run(unsharded, event), 0)
                self.assertEqual(run({**unsharded, 'auth': {'result': 'failure'}}, event), 1)
            self.assertTrue(summary.exists())

    def test_counts_and_zero_suite(self):
        self.assertEqual(counts('backend','Result: 579 passed',Path('/nonexistent')),(579,0,0))
        self.assertEqual(counts('backend','4 tests, 1 failure',Path('/nonexistent')),(4,1,0))
        self.assertEqual(counts('components',' Tests 12 passed | 2 failed | 1 skipped (15)',Path('/nonexistent')),(15,2,1))
        self.assertEqual(counts('components','No test files found',Path('/nonexistent')),(0,0,0))

    def test_genuine_failing_test_retains_sanitized_report_then_restores(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            test=root/'deliberate.py'
            def execute():
                with contextlib.redirect_stdout(io.StringIO()), patch.dict(os.environ,{'GITHUB_STEP_SUMMARY':''}), patch.object(runner,'ROOT',root), patch.object(sys,'argv',['run.py','canary','--',sys.executable,str(test)]):
                    return runner.main()
            test.write_text('import unittest\nclass Canary(unittest.TestCase):\n def test_canary(self): self.assertTrue(False)\nunittest.main()\n')
            self.assertEqual(execute(),1)
            report=root/'ci-artifacts/canary/result.json'
            self.assertEqual(json.loads(report.read_text())['status'],'failed')
            test.write_text(test.read_text().replace('assertTrue(False)','assertTrue(True)'))
            self.assertEqual(execute(),0)
            self.assertEqual(json.loads(report.read_text())['status'],'passed')

    def test_zero_tests_and_suppressed_secret_output(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            with contextlib.redirect_stdout(io.StringIO()), patch.dict(os.environ,{'GITHUB_STEP_SUMMARY':''}), patch.object(runner,'ROOT',root), patch.object(sys,'argv',['run.py','--kind','components','empty','--',sys.executable,'-c','print("no tests; confidential-canary-value")']):
                self.assertEqual(runner.main(),1)
            text=(root/'ci-artifacts/empty/result.json').read_text()
            self.assertNotIn('confidential-canary-value',text)
            self.assertEqual(json.loads(text)['tests'],0)

    def test_missing_browser_report_fails_even_when_command_exits_zero(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            folder = root/'ci-artifacts/browser'
            folder.mkdir(parents=True)
            (folder/'browser.json').write_text(json.dumps({'total': 1, 'failed': 0, 'skipped': 0, 'status': 'passed'}))
            (folder/'test-timings.json').write_text('{}')
            with contextlib.redirect_stdout(io.StringIO()), patch.dict(os.environ,{'GITHUB_STEP_SUMMARY':''}), patch.object(runner,'ROOT',root), patch.object(sys,'argv',['run.py','--kind','browser','browser','--',sys.executable,'-c','pass']):
                self.assertEqual(runner.main(),1)
            self.assertEqual(json.loads((folder/'result.json').read_text())['status'],'failed')
            self.assertFalse((folder/'test-timings.json').exists())

    def test_browser_diagnostics_use_failure_site_or_test_declaration(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            data = {
                'total': 4, 'failed': 3, 'skipped': 0, 'status': 'failed',
                'tests': [
                    {'test': 'admin.spec.ts:18', 'status': 'failed', 'failureLocation': 'admin.spec.ts:35'},
                    {'test': 'booking.spec.ts:10', 'status': 'timedOut', 'failureLocation': 'https://private.invalid/token'},
                    {'test': 'interrupted.spec.ts:50', 'status': 'interrupted', 'error': 'confidential-canary'},
                    {'test': 'passed.spec.ts:33', 'status': 'passed'},
                ],
            }
            command = f"from pathlib import Path; import os; (Path(os.environ['MAGNUM_CI_REPORT_DIR'])/'browser.json').write_text({json.dumps(data)!r})"
            summary = io.StringIO()
            args = ['run.py', '--kind', 'browser', 'nightly-authenticated', '--', sys.executable, '-c', command]
            with contextlib.redirect_stdout(summary), patch.object(runner, 'ROOT', root), \
                 patch.object(sys, 'argv', args), patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''}):
                self.assertEqual(runner.main(), 1)
            report = json.loads((root/'ci-artifacts/nightly-authenticated/result.json').read_text())
            self.assertEqual(report['failure_locations'], ['admin.spec.ts:35', 'booking.spec.ts:10', 'interrupted.spec.ts:50'])
            steps = json.dumps({'authenticated': {'outcome': 'failure'}})
            nightly_result = subprocess.run([sys.executable, str(ROOT/'scripts/ci/nightly_report.py')],
                                            cwd=root, env={**os.environ, 'MAGNUM_NIGHTLY_STEPS': steps},
                                            text=True, capture_output=True)
            self.assertEqual(nightly_result.returncode, 1)
            for output in (summary.getvalue(), nightly_result.stdout):
                self.assertIn('`admin.spec.ts:35` (test_failure)', output)
                self.assertIn('`booking.spec.ts:10` (timeout)', output)
                self.assertIn('`interrupted.spec.ts:50` (interrupted)', output)
                for redacted in ('private.invalid', 'confidential-canary', 'passed.spec.ts'):
                    self.assertNotIn(redacted, output)

    def test_no_raw_auth_data_in_exporter(self):
        reporter=(ROOT/'frontend/ci/reporter.ts').read_text()
        for forbidden in ('result.error.message','test.title','result.attachments','result.stdout','result.stderr'):
            self.assertNotIn(forbidden,reporter.replace('test.titlePath()', ''))
        self.assertIn('this.tests.length === 0',reporter)

class RuntimeTest(unittest.TestCase):
    def test_local_keeps_original_guard(self):
        with patch.dict(os.environ,{'GITHUB_ACTIONS':''}),patch.object(auth,'check_reset_ownership') as local:
            auth.check_test_runtime()
            local.assert_called_once()

    def test_hosted_flag_alone_does_not_authorize_docker(self):
        with patch.dict(os.environ,{'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'self-hosted'}),patch.object(auth,'docker_json') as docker:
            with self.assertRaises(ValueError):auth.check_test_runtime()
            docker.assert_not_called()

    def test_only_hosted_local_linux_engine_is_accepted(self):
        root=Path('/home/runner/work/scheduler/scheduler')
        env={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','GITHUB_WORKSPACE':str(root),'MAGNUM_DISPOSABLE_CI':'true','DOCKER_HOST':'','DOCKER_TLS_VERIFY':'','DOCKER_CERT_PATH':''}
        with patch.object(Path,'resolve',return_value=root),patch.dict(os.environ,env),patch.object(auth,'ROOT',root),patch.object(auth,'docker_records',return_value=[]),patch.object(auth,'docker_json',side_effect=[[{'Name':'default','Endpoints':{'docker':{'Host':'unix:///var/run/docker.sock'}}}],{'OSType':'linux'}]):
            auth.check_test_runtime()
        with patch.object(Path,'resolve',return_value=root),patch.dict(os.environ,env),patch.object(auth,'ROOT',root),patch.object(auth,'docker_json',return_value=[{'Name':'default','Endpoints':{'docker':{'Host':'tcp://external:2375'}}}]):
            with self.assertRaises(ValueError):auth.check_test_runtime()

    def test_workflow_contract(self):
        text=(ROOT/'.github/workflows/ci.yml').read_text()
        auth_workflow=(ROOT/'.github/workflows/auth-e2e.yml').read_text()
        self.assertIn('if: always()',text)
        self.assertNotIn('continue-on-error',text)
        self.assertNotIn('pull_request_target',text)
        self.assertNotIn('|| true',text)
        self.assertIn('name: Magnum / Required',text)
        for name in gate.REQUIRED:self.assertIn('  '+name+':',text)
        self.assertEqual((text + auth_workflow).count('retention-days: 14'),len(gate.REQUIRED) - 1)
        gate_workflow = text.split('  required:\n', 1)[1]
        self.assertIn(f"needs: [{', '.join(gate.REQUIRED)}]", gate_workflow)
        operations = text.split('  auth:\n', 1)[1].split('  auth_signup:\n', 1)[0]
        signup = text.split('  auth_signup:\n', 1)[1].split('  e2e:\n', 1)[0]
        for caller in (operations, signup):
            self.assertIn('uses: ./.github/workflows/auth-e2e.yml', caller)
            self.assertIn('needs: [backend, components]', caller)
        self.assertIn("shard: ${{ github.event_name == 'pull_request' && 'operations' || '' }}", operations)
        self.assertIn("if: github.event_name == 'pull_request'", signup)
        self.assertIn('shard: signup', signup)
        self.assertIn('name: ci-${{ env.AUTH_SUITE }}-${{ github.run_attempt }}', auth_workflow)

    def test_critical_journeys_are_required_and_nightly_uses_fresh_runners(self):
        required=(ROOT/'.github/workflows/ci.yml').read_text()
        nightly=(ROOT/'.github/workflows/qa-nightly.yml').read_text()
        auth_workflow=(ROOT/'.github/workflows/auth-e2e.yml').read_text()
        for command in ('test:api','test:e2e'):
            self.assertIn('-- npm run '+command,required)
        self.assertIn('-- npm run test:e2e:auth', auth_workflow)
        self.assertIn('npm run test:e2e:nightly',nightly)
        for workflow in (required,nightly,auth_workflow):
            self.assertNotIn('--spec',workflow)
            self.assertNotIn('--grep',workflow)
            self.assertNotIn('continue-on-error',workflow)
            self.assertNotIn('|| true',workflow)
        self.assertIn('api',gate.REQUIRED)
        self.assertIn('auth',gate.REQUIRED)
        self.assertIn('e2e',gate.REQUIRED)
        self.assertIn('repetition: [1, 2]',nightly)
        self.assertIn('fail-fast: false',nightly)
        self.assertIn('runs-on: ubuntu-24.04',nightly)
        self.assertIn('if: always()',nightly)
        self.assertIn('path: ci-artifacts/',nightly)

class AuthShardTest(unittest.TestCase):
    def test_discovery_requires_two_nonempty_shards_with_exactly_once_coverage(self):
        full = Counter(['a', 'b', 'c'])
        good = {'operations': Counter(['a', 'b']), 'signup': Counter(['c'])}
        auth_shards.verify_partition(full, good)
        for shards in (
            {'operations': full},
            {**good, 'signup': Counter()},
            {**good, 'operations': Counter(['a'])},
            {**good, 'signup': Counter(['a', 'c'])},
            {**good, 'signup': Counter(['c', 'extra'])},
        ):
            with self.subTest(shards=shards), self.assertRaises(ValueError):
                auth_shards.verify_partition(full, shards)

    def test_execution_requires_reports_and_compares_first_attempt_ids(self):
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            browser = folder/'browser.json'
            timings = folder/'test-timings.json'
            expected = Counter(['a', 'b'])
            browser.write_text(json.dumps({'tests': [{'id': key, 'status': 'passed'} for key in ('a', 'a', 'b')]}))
            with self.assertRaises(ValueError):
                auth_shards.verify_execution(folder, expected)
            rows = [{'testKey': key, 'outcome': 'passed', 'attempt': number}
                    for key, number in (('key-a', 1), ('key-a', 2), ('key-b', 1))]
            timings.write_text(json.dumps({'attempts': rows}))
            auth_shards.verify_execution(folder, expected)
            with self.assertRaises(ValueError):
                auth_shards.verify_execution(folder, Counter(['a', 'c']))
            rows[1]['attempt'] = 1
            timings.write_text(json.dumps({'attempts': rows}))
            with self.assertRaises(ValueError):
                auth_shards.verify_execution(folder, expected)

class NightlyReliabilityTest(unittest.TestCase):
    def reports(self,root):
        for name in nightly_report.SUITES:
            folder=root/('nightly-'+name)
            folder.mkdir()
            (folder/'result.json').write_text(json.dumps({
                'suite':'nightly-'+name,'status':'passed','tests':2,'failures':0,'skipped':0}))

    def steps(self):
        return {name:{'outcome':'success'} for name in (*nightly_report.SETUP,*nightly_report.SUITES)}

    def test_independent_suite_selection_and_failures(self):
        from types import SimpleNamespace
        for name,script in nightly.SUITES.items():
            for code in (0,1):
                with self.subTest(name=name,code=code), patch.object(nightly.subprocess,'run',return_value=SimpleNamespace(returncode=code)) as run:
                    self.assertEqual(nightly.main(['--suite',name]),code)
                    run.assert_called_once()
                    self.assertEqual(run.call_args.args[0][-1],script)

    def test_actual_workflow_gates_setup_but_not_other_suite_success(self):
        text=(ROOT/'.github/workflows/qa-nightly.yml').read_text()
        def step(name):
            block=text.split('        id: '+name+'\n',1)[1].split('\n      - ',1)[0]
            return block
        api=step('api')
        self.assertIn("!cancelled() && steps.toolchain.outcome == 'success'",api)
        self.assertNotIn('chromium',api)
        self.assertNotIn('auth_setup',api)
        for name in ('anonymous','authenticated'):
            block=step(name)
            self.assertIn("!cancelled()",block)
            self.assertIn("steps.chromium.outcome == 'success'",block)
            self.assertNotIn('steps.api.outcome',block)
            self.assertNotIn('steps.anonymous.outcome',block)
        self.assertIn("steps.auth_setup.outcome == 'success'",step('authenticated'))
        self.assertIn('MAGNUM_NIGHTLY_REPETITION: ${{ matrix.repetition }}',step('authenticated'))
        self.assertIn("steps.chromium.outcome == 'success'",step('auth_setup'))
        self.assertIn("steps.apt_sources.outcome == 'success'",step('chromium'))
        self.assertIn('MAGNUM_NIGHTLY_STEPS: ${{ toJSON(steps) }}',text)
        for title in ('Classify setup and suite outcomes (fail closed)',
                      'Summarize even when setup or tests fail','Upload sanitized diagnostics'):
            block=text.split('      - name: '+title,1)[1].split('\n      - ',1)[0]
            self.assertIn('if: always()',block)
        self.assertNotIn('continue-on-error',text)

    def test_workflow_condition_truth_table(self):
        text=(ROOT/'.github/workflows/qa-nightly.yml').read_text()
        def runs(name,steps,cancelled=False):
            block=text.split('        id: '+name+'\n',1)[1].split('\n      - ',1)[0]
            expression=re.search(r'if: \$\{\{ (.+) \}\}',block)[1]
            terms=expression.split(' && ')
            self.assertEqual(terms[0],'!cancelled()')
            dependencies=[]
            for term in terms[1:]:
                match=re.fullmatch(r"steps\.([a-z_]+)\.outcome == 'success'",term)
                self.assertIsNotNone(match)
                dependencies.append(match[1])
            return not cancelled and all(steps.get(key)=='success' for key in dependencies)
        ready={name:'success' for name in (*nightly_report.SETUP,*nightly_report.SUITES)}
        for name in ('api','apt_sources','chromium','anonymous','auth_setup','authenticated'):
            self.assertTrue(runs(name,ready))
            self.assertFalse(runs(name,ready,cancelled=True))
        for failure in ('failure','skipped','cancelled',None):
            unavailable={**ready,'chromium':failure}
            self.assertTrue(runs('api',unavailable))
            for name in ('anonymous','auth_setup','authenticated'):
                self.assertFalse(runs(name,unavailable))
        failed_tests={**ready,'api':'failure','anonymous':'failure'}
        self.assertTrue(runs('apt_sources',failed_tests))
        self.assertTrue(runs('chromium',failed_tests))
        self.assertTrue(runs('auth_setup',failed_tests))
        self.assertTrue(runs('authenticated',failed_tests))
        failed_auth={**ready,'auth_setup':'failure'}
        self.assertTrue(runs('anonymous',failed_auth))
        self.assertTrue(runs('api',failed_auth))
        self.assertFalse(runs('authenticated',failed_auth))

    def test_classification_success_and_all_nonsuccess_setup_states(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            self.reports(root)
            rows=nightly_report.classify(self.steps(),root)
            self.assertTrue(all(r['category'] in ('ready','passed') for r in rows))
            for name in nightly_report.SETUP:
                for outcome in ('failure','cancelled','skipped','missing'):
                    steps=self.steps()
                    if outcome=='missing':del steps[name]
                    else:steps[name]['outcome']=outcome
                    rows=nightly_report.classify(steps,root)
                    row=next(r for r in rows if r['stage']==name)
                    self.assertEqual(row['category'],'infrastructure_'+outcome)

    def test_browser_setup_failure_preserves_api_results_and_blocks_browsers(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            self.reports(root)
            steps=self.steps()
            steps['chromium']['outcome']='failure'
            for name in ('auth_setup','anonymous','authenticated'):steps[name]['outcome']='skipped'
            rows={r['stage']:r for r in nightly_report.classify(steps,root)}
            self.assertEqual(rows['api']['category'],'passed')
            self.assertEqual(rows['chromium']['category'],'infrastructure_failure')
            self.assertEqual(rows['anonymous']['category'],'suite_skipped')
            self.assertEqual(rows['authenticated']['category'],'suite_skipped')

    def test_cancelled_skipped_missing_and_inconsistent_suite_results_fail_closed(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            self.reports(root)
            for name in nightly_report.SUITES:
                for outcome in ('failure','cancelled','skipped','missing'):
                    steps=self.steps()
                    if outcome=='missing':del steps[name]
                    else:steps[name]['outcome']=outcome
                    rows={r['stage']:r for r in nightly_report.classify(steps,root)}
                    self.assertNotEqual(rows[name]['category'],'passed')

    def test_assertion_failure_runtime_failure_zero_and_missing_reports_differ(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            self.reports(root)
            path=root/'nightly-anonymous/result.json'
            for data,category in (({'tests':2,'failures':1,'skipped':0},'test_failures'),
                                  ({'tests':0,'failures':0,'skipped':0},'discovery_or_runtime_failure'),
                                  ({'tests':2,'failures':0,'skipped':0},'suite_runtime_failure'),
                                  ({'tests':2,'failures':0,'skipped':1},'unexpected_skipped_tests')):
                path.write_text(json.dumps({'suite':'nightly-anonymous','status':'failed',**data}))
                rows={r['stage']:r for r in nightly_report.classify(self.steps(),root)}
                self.assertEqual(rows['anonymous']['category'],category)
                self.assertEqual(rows['authenticated']['category'],'passed')
            for content in ('not JSON','{}','[]'):
                path.write_text(content)
                rows={r['stage']:r for r in nightly_report.classify(self.steps(),root)}
                self.assertEqual(rows['anonymous']['category'],'missing_or_invalid_report')
            path.unlink()
            rows={r['stage']:r for r in nightly_report.classify(self.steps(),root)}
            self.assertEqual(rows['anonymous']['category'],'missing_or_invalid_report')

    def test_real_report_exit_and_artifact_summary_even_after_setup_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            (root/'ci-artifacts').mkdir()
            self.reports(root/'ci-artifacts')
            steps=self.steps()
            summary=root/'summary.md'
            def execute():
                return subprocess.run([sys.executable,str(ROOT/'scripts/ci/nightly_report.py')],cwd=root,
                    env={**os.environ,'MAGNUM_NIGHTLY_STEPS':json.dumps(steps)},capture_output=True)
            self.assertEqual(execute().returncode,0)
            steps['chromium']['outcome']='failure'
            for name in ('anonymous','authenticated','auth_setup'):steps[name]['outcome']='skipped'
            self.assertEqual(execute().returncode,1)
            result=json.loads((root/'ci-artifacts/nightly-status.json').read_text())
            self.assertEqual(result['status'],'failed')
            completed=subprocess.run([sys.executable,str(ROOT/'scripts/ci/job_summary.py')],cwd=root,
                env={**os.environ,'MAGNUM_JOB_STATUS':'failure','GITHUB_STEP_SUMMARY':str(summary)},capture_output=True)
            self.assertEqual(completed.returncode,0)
            self.assertIn('infrastructure_failure',summary.read_text())
            self.assertIn('suite_skipped',summary.read_text())
            self.assertTrue((root/'ci-artifacts/job.json').exists())
            self.assertEqual((root/'ci-artifacts/summary.md').read_text(),summary.read_text())
            # Unknown/missing outcomes stay red and untrusted text is not echoed.
            steps={'chromium':{'outcome':'secret-canary'}}
            output=execute()
            self.assertEqual(output.returncode,1)
            self.assertNotIn(b'secret-canary',output.stdout)

class BrowserAptSourcesTest(unittest.TestCase):
    def test_list_preserves_required_feeds_and_signing(self):
        ubuntu='deb [signed-by=/usr/share/keyrings/ubuntu.gpg] https://archive.ubuntu.com/ubuntu noble main\n'
        microsoft='deb [arch=amd64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] '+browser_apt_sources.URI+' noble main\n'
        edge='deb https://packages.microsoft.com/repos/edge stable main\n'
        updated,count=browser_apt_sources.filtered(ubuntu+microsoft+edge,'.list')
        self.assertEqual(count,1)
        self.assertIn(ubuntu,updated)
        self.assertIn(edge,updated)
        self.assertIn('# Magnum CI: unused Microsoft prod feed disabled. '+microsoft,updated)
        self.assertEqual(browser_apt_sources.filtered(updated,'.list'),(updated,0))

    def test_deb822_targets_only_single_purpose_stanza(self):
        ubuntu='Types: deb\nURIs: https://archive.ubuntu.com/ubuntu\nSuites: noble noble-updates\nComponents: main\nSigned-By: /ubuntu.gpg\n'
        microsoft='Types: deb\nURIs: '+browser_apt_sources.URI+'\nSuites: noble\nComponents: main\nSigned-By: /microsoft.gpg\n'
        updated,count=browser_apt_sources.filtered(ubuntu+'\n'+microsoft,'.sources')
        self.assertEqual(count,1)
        self.assertTrue(updated.startswith(ubuntu+'\n'))
        self.assertIn('Signed-By: /microsoft.gpg',updated)
        self.assertIn('Enabled: no',updated)
        self.assertEqual(browser_apt_sources.filtered(updated,'.sources'),(updated,0))
        for changed in (microsoft.replace('Suites: noble','Suites: noble jammy'),
                        microsoft.replace(browser_apt_sources.URI,browser_apt_sources.URI+' https://archive.ubuntu.com/ubuntu')):
            with self.assertRaises(ValueError):browser_apt_sources.filtered(changed,'.sources')

    def test_dry_run_apply_backup_and_no_matching_source(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            target=root/'microsoft-prod.list'
            original='deb '+browser_apt_sources.URI+' noble main\n'
            target.write_text(original)
            self.assertEqual(browser_apt_sources.isolate(root),1)
            self.assertEqual(target.read_text(),original)
            self.assertEqual(browser_apt_sources.isolate(root,True),1)
            self.assertEqual((root/'microsoft-prod.list.magnum-ci-backup').read_text(),original)
            self.assertEqual(browser_apt_sources.isolate(root,True),0)
            self.assertEqual(browser_apt_sources.isolate(root),0)

    def test_ambiguous_configuration_fails_before_any_write(self):
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            good=root/'a.list'
            original='deb '+browser_apt_sources.URI+' noble main\n'
            good.write_text(original)
            (root/'z.list').write_text('deb '+browser_apt_sources.URI+' jammy main\n')
            with self.assertRaises(ValueError):browser_apt_sources.isolate(root,True)
            self.assertEqual(good.read_text(),original)
            self.assertFalse((root/'a.list.magnum-ci-backup').exists())

    def test_local_self_hosted_and_non_ubuntu_runners_are_denied(self):
        allowed={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux'}
        for changed in ({'GITHUB_ACTIONS':''},{'RUNNER_ENVIRONMENT':'self-hosted'},{'RUNNER_OS':'macOS'}):
            with patch.dict(os.environ,{**allowed,**changed}),self.assertRaises(ValueError):
                browser_apt_sources.check_runner()
        with patch.dict(os.environ,allowed),patch.object(Path,'read_text',return_value='ID=ubuntu\nVERSION_ID="24.04"\n'):
            browser_apt_sources.check_runner()
        with patch.dict(os.environ,allowed),patch.object(Path,'read_text',return_value='ID=ubuntu\nVERSION_ID="22.04"\n'),self.assertRaises(ValueError):
            browser_apt_sources.check_runner()

if __name__=='__main__':
    unittest.main()
