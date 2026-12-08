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
    started = time.monotonic()
    total = failed = skipped = 0
    code = 1
    reason = 'command failed'
    try:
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
            total, failed, skipped = counts(args.kind, output, folder/'browser.json')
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
    sites = sorted(set(re.findall(r'(?:test/[A-Za-z0-9_./-]+\.exs|tests/[A-Za-z0-9_./-]+\.tsx):[0-9]+', locals().get('output', ''))))[:50] if code else []
    data = {'failure_locations': sites, 'suite': args.suite, 'status': 'passed' if code == 0 else 'failed', 'tests': total,
            'failures': failed, 'skipped': skipped, 'seconds': round(time.monotonic()-started, 1), 'reason': reason}
    (folder/'result.json').write_text(json.dumps(data, indent=2))
    detail = 'Static command' if args.kind == 'static' else f'{total} tests; {failed} failures; {skipped} skipped'
    summary = f"## {args.suite}\n\n**{data['status'].upper()}** — {detail}; {data['seconds']} seconds.\n\n{reason}.\n"
    if sites:
        summary += '\nFailure locations (details suppressed to protect credentials):\n' + ''.join('- ' + site + '\n' for site in sites)
    print(summary)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
            stream.write(summary)
    # Deliberately do not publish raw logs, source snippets, callback URLs or bodies.
    return 0 if code == 0 else 1

if __name__ == '__main__':
    sys.exit(main())
