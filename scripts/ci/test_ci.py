#!/usr/bin/env python3
"""Local deterministic checks; no Docker, database, Git writes or external services."""
import contextlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT/'scripts'), str(Path(__file__).parent)]
import auth
import gate
import run as runner
import nightly
from run import counts

class GateTest(unittest.TestCase):
    def test_nightly_reports_all_suites_and_retains_earlier_failure(self):
        from types import SimpleNamespace
        for codes in ((0,0,0),(1,0,0),(0,1,0),(0,0,1)):
            with self.subTest(codes=codes), patch.object(nightly.subprocess,'run',side_effect=[SimpleNamespace(returncode=n) for n in codes]) as run:
                self.assertEqual(nightly.main(),int(any(codes)))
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

    def test_real_gate_exit_pass_fail_restore(self):
        with tempfile.TemporaryDirectory() as directory:
            summary=Path(directory)/'summary.md'
            needs={name:{'result':'success'} for name in gate.REQUIRED}
            def run():
                return subprocess.run([sys.executable,str(ROOT/'scripts/ci/gate.py')],env={**os.environ,'MAGNUM_CI_NEEDS':json.dumps(needs),'GITHUB_STEP_SUMMARY':str(summary)},capture_output=True).returncode
            self.assertEqual(run(),0)
            needs['auth']['result']='failure'
            self.assertEqual(run(),1)
            self.assertTrue(summary.exists())
            needs['auth']['result']='success'
            self.assertEqual(run(),0)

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
            with contextlib.redirect_stdout(io.StringIO()), patch.dict(os.environ,{'GITHUB_STEP_SUMMARY':''}), patch.object(runner,'ROOT',root), patch.object(sys,'argv',['run.py','--kind','browser','browser','--',sys.executable,'-c','pass']):
                self.assertEqual(runner.main(),1)
            self.assertEqual(json.loads((root/'ci-artifacts/browser/result.json').read_text())['status'],'failed')

    def test_no_raw_auth_data_in_exporter(self):
        reporter=(ROOT/'frontend/ci/reporter.ts').read_text()
        for forbidden in ('result.error.message','test.title','result.attachments'):
            self.assertNotIn(forbidden,reporter)
        self.assertIn("this.tests.length===0",reporter)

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
        self.assertIn('if: always()',text)
        self.assertNotIn('continue-on-error',text)
        self.assertNotIn('pull_request_target',text)
        self.assertNotIn('|| true',text)
        self.assertIn('name: Magnum / Required',text)
        for name in gate.REQUIRED:self.assertIn('  '+name+':',text)
        self.assertEqual(text.count('retention-days: 14'),len(gate.REQUIRED))

    def test_critical_journeys_are_required_and_nightly_uses_fresh_runners(self):
        required=(ROOT/'.github/workflows/ci.yml').read_text()
        nightly=(ROOT/'.github/workflows/qa-nightly.yml').read_text()
        for command in ('test:api','test:e2e','test:e2e:auth'):
            self.assertIn('-- npm run '+command,required)
        self.assertIn('npm run test:e2e:nightly',nightly)
        for workflow in (required,nightly):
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

if __name__=='__main__':
    unittest.main()
