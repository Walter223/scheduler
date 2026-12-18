#!/usr/bin/env python3
"""Run established commands unchanged; export counts, not potentially secret-bearing logs."""
import argparse
import json
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[2]

def counts(kind, output, report):
    if kind == 'browser':
        data = json.loads(report.read_text())
        values = data['total'], data['failed'], data['skipped']
        if any(type(n) is not int or n < 0 for n in values) or values[1]+values[2] > values[0]:
            raise ValueError('Invalid browser counts')
        return values[0], max(values[1], int(data.get('status') != 'passed')), values[2]
    output = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', output)
    if kind == 'backend':
        match = re.search(r'Result:\s*(\d+) passed', output)
        if match:
            failed = re.search(r'(\d+) failed', output[match.start():])
            skipped = re.search(r'(\d+) (?:skipped|excluded)', output[match.start():])
            values = int(match[1]), int(failed[1]) if failed else 0, int(skipped[1]) if skipped else 0
            return sum(values), values[1], values[2]
        match = re.search(r'(\d+) tests?, (\d+) failures?', output)
        if match:
            return int(match[1]), int(match[2]), 0
    if kind == 'components':
        line = next((x for x in output.splitlines() if re.match(r'\s*Tests\s', x)), '')
        values = {status: int(n) for n, status in re.findall(r'(\d+) (passed|failed|skipped|todo)', line)}
        return sum(values.values()), values.get('failed', 0), values.get('skipped', 0) + values.get('todo', 0)
    return 0, 0, 0

BROWSER_LOCATION = re.compile(r'[A-Za-z0-9_-][A-Za-z0-9_.-]{0,160}\.spec\.ts:[1-9][0-9]{0,6}')
BROWSER_FAILURE_TYPES = {'failed': 'test_failure', 'timedOut': 'timeout', 'interrupted': 'interrupted'}
AUTH_SETUP_FAILURES = {
    'port_check': 'isolated port check failed',
    'docker_ownership': 'Docker runtime or ownership check failed',
    'realm_config': 'Keycloak realm configuration check failed',
    'compose_config': 'auth Compose configuration check failed',
    'compose_startup': 'auth containers failed to pull, start or become healthy',
}


def browser_failures(report):
    """Project only allowlisted source locations and Playwright outcomes."""
    try:
        tests = json.loads(report.read_text())['tests']
    except (OSError, ValueError, KeyError, TypeError):
        return []
    if not isinstance(tests, list):
        return []

    failures = set()
    for test in tests:
        if not isinstance(test, dict):
            continue
        status = test.get('status')
        if not isinstance(status, str) or status not in BROWSER_FAILURE_TYPES:
            continue
        for field in ('failureLocation', 'test'):
            location = test.get(field)
            if isinstance(location, str) and BROWSER_LOCATION.fullmatch(location):
                failures.add((location, BROWSER_FAILURE_TYPES[status]))
                break
    return [{'location': location, 'type': kind} for location, kind in sorted(failures)[:50]]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('suite')
    parser.add_argument('--kind', choices=['static', 'backend', 'components', 'browser'], default='static')
    parser.add_argument('--cwd', choices=['backend', 'frontend', '.'], default='.')
    parser.add_argument('--timeout', type=int, default=900)
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    if not re.fullmatch('[a-z][a-z0-9-]*', args.suite):
        parser.error('Invalid suite name')
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command:
        parser.error('Command required after --')
    folder = ROOT/'ci-artifacts'/args.suite
    folder.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, 'MAGNUM_CI_REPORT_DIR': str(folder)}
    browser_report = folder/'browser.json'
    started = time.monotonic()
    total = failed = skipped = 0
    code = 1
    reason = 'command failed'
    output = ''
    try:
        if args.kind == 'browser':
            browser_report.unlink(missing_ok=True)
            (folder/'test-timings.json').unlink(missing_ok=True)
            (folder/'auth-phases.json').unlink(missing_ok=True)
        process = subprocess.Popen(command, cwd=ROOT/args.cwd, env=env, text=True,
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        try:
            output, _ = process.communicate(timeout=args.timeout)
        except subprocess.TimeoutExpired:
            os.killpg(process.pid, signal.SIGINT)
            try:
                process.communicate(timeout=60)  # owned auth runner's finally/cleanup
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.communicate()
            raise
        code = process.returncode
        if args.kind != 'static':
            total, failed, skipped = counts(args.kind, output, browser_report)
            if total == 0 or failed or skipped:
                code = code or 1
                reason = 'zero tests, failures or unexpected skipped tests'
        if code == 0:
            reason = 'all checks passed'
    except subprocess.TimeoutExpired:
        code = 1
        reason = 'command timeout; inspect the failed job and reproduce locally'
    except (OSError, ValueError, KeyError, TypeError, StopIteration):
        code = 1
        reason = 'command or required test report unavailable/invalid'
    if code and args.suite in ('auth', 'auth-operations', 'auth-signup', 'nightly-authenticated'):
        for line in output.splitlines():
            marker, _, stage = line.partition(' ')
            if marker == 'MAGNUM_AUTH_SETUP_FAILED' and stage in AUTH_SETUP_FAILURES:
                reason = AUTH_SETUP_FAILURES[stage]
                break
    sites = sorted(set(re.findall(r'(?:test/[A-Za-z0-9_./-]+\.exs|tests/[A-Za-z0-9_./-]+\.tsx):[0-9]+', output)))[:50] if code else []
    failures = browser_failures(browser_report) if code and args.kind == 'browser' else []
    if failures:
        sites = sorted({failure['location'] for failure in failures})
    data = {'failure_locations': sites, 'browser_failures': failures, 'suite': args.suite, 'status': 'passed' if code == 0 else 'failed', 'tests': total,
            'failures': failed, 'skipped': skipped, 'seconds': round(time.monotonic()-started, 1), 'reason': reason}
    (folder/'result.json').write_text(json.dumps(data, indent=2))
    detail = 'Static command' if args.kind == 'static' else f'{total} tests; {failed} failures; {skipped} skipped'
    summary = f"## {args.suite}\n\n**{data['status'].upper()}** — {detail}; {data['seconds']} seconds.\n\n{reason}.\n"
    if failures:
        summary += '\nBrowser failures (details suppressed to protect credentials):\n'
        summary += ''.join(f"- `{failure['location']}` ({failure['type']})\n" for failure in failures)
    elif sites:
        summary += '\nFailure locations (details suppressed to protect credentials):\n' + ''.join('- ' + site + '\n' for site in sites)
    print(summary)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
            stream.write(summary)
    # Deliberately do not publish raw logs, source snippets, callback URLs or bodies.
    return 0 if code == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
