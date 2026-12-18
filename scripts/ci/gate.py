#!/usr/bin/env python3
"""Fail closed: the workflow's stable merge gate. No network or credentials."""
import json
import os
import sys

REQUIRED = ('static_backend', 'static_frontend', 'backend', 'components', 'api', 'auth', 'auth_signup', 'e2e')
UNSHARDED_EVENTS = {'push', 'merge_group', 'workflow_dispatch'}

def required_jobs(event):
    if event in UNSHARDED_EVENTS:
        return tuple(name for name in REQUIRED if name != 'auth_signup')
    return REQUIRED

def failures(needs, event='pull_request'):
    return [name for name in required_jobs(event) if needs.get(name, {}).get('result') != 'success']

def main():
    needs = json.loads(os.environ['MAGNUM_CI_NEEDS'])
    event = os.environ.get('GITHUB_EVENT_NAME')
    failed = failures(needs, event)
    lines = ['## Magnum required gate', '', '| Required job | Result |', '|---|---|']
    lines += [f"| {name} | {needs.get(name, {}).get('result', 'missing')} |" for name in required_jobs(event)]
    lines += ['', 'FAIL: mandatory jobs did not succeed: ' + ', '.join(failed) if failed else 'PASS: every mandatory job succeeded.']
    report = '\n'.join(lines) + '\n'
    print(report)
    if os.environ.get('GITHUB_STEP_SUMMARY'):
        with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as stream:
            stream.write(report)
    return int(bool(failed))

if __name__ == '__main__':
    sys.exit(main())
