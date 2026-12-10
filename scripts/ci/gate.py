#!/usr/bin/env python3
"""Fail closed: the workflow's stable merge gate. No network or credentials."""
import json
import os
import sys

REQUIRED = ('static_backend', 'static_frontend', 'backend', 'components', 'api', 'auth', 'e2e')

def failures(needs):
    return [name for name in REQUIRED if needs.get(name, {}).get('result') != 'success']

def main():
    needs = json.loads(os.environ['MAGNUM_CI_NEEDS'])
    failed = failures(needs)
    lines = ['## Magnum required gate', '', '| Required job | Result |', '|---|---|']
    lines += [f"| {name} | {needs.get(name, {}).get('result', 'missing')} |" for name in REQUIRED]
    lines += ['', 'FAIL: mandatory jobs did not succeed: ' + ', '.join(failed) if failed else 'PASS: every mandatory job succeeded.']
    report = '\n'.join(lines) + '\n'
    print(report)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
            stream.write(report)
    return int(bool(failed))

if __name__ == '__main__':
    sys.exit(main())
