#!/usr/bin/env python3
"""Fixed, sanitized classifications; never turn absent or blocked suites green."""
import json
import os
from pathlib import Path
import sys

from run import browser_failures

SETUP=('toolchain','apt_sources','chromium','auth_setup')
SUITES=('api','anonymous','authenticated')

def classify(steps, root):
    rows=[]
    for name in (*SETUP,*SUITES):
        outcome=steps.get(name,{}).get('outcome','missing')
        if outcome not in ('success','failure','cancelled','skipped','missing'):
            outcome='unknown'
        category='ready' if name in SETUP else 'passed'
        if name in SETUP:
            if outcome!='success':
                category='infrastructure_'+outcome
        elif outcome in ('skipped','missing','cancelled','unknown'):
            category='suite_'+outcome
        else:
            try:
                report=json.loads((root/('nightly-'+name)/'result.json').read_text())
                values=[report[k] for k in ('tests','failures','skipped')]
                valid=(report['suite']=='nightly-'+name and
                       report['status'] in ('passed','failed') and
                       all(type(n) is int and n>=0 for n in values) and
                       values[1]+values[2]<=values[0])
                if not valid:
                    raise ValueError('Invalid result')
                if report['tests']==0:
                    category='discovery_or_runtime_failure'
                elif report['skipped']:
                    category='unexpected_skipped_tests'
                elif report['failures']:
                    category='test_failures'  # assertion, hook or runtime; inspect safe browser locations
                elif report['status']!='passed' or outcome!='success':
                    category='suite_runtime_failure'
            except (OSError,ValueError,KeyError,TypeError):
                category='missing_or_invalid_report'
        rows.append({'stage':name,'kind':'setup' if name in SETUP else 'suite',
                     'outcome':outcome,'category':category})
    return rows

def main():
    root=Path('ci-artifacts')
    root.mkdir(exist_ok=True)
    try:
        steps=json.loads(os.environ.get('MAGNUM_NIGHTLY_STEPS','{}'))
        if not isinstance(steps,dict) or any(not isinstance(v,dict) for v in steps.values()):
            raise ValueError('Invalid step outcomes')
    except (ValueError,TypeError):
        steps={}
    rows=classify(steps,root)
    passed=all(r['outcome']=='success' and r['category'] in ('ready','passed') for r in rows)
    result={'status':'passed' if passed else 'failed','stages':rows}
    (root/'nightly-status.json').write_text(json.dumps(result,indent=2))
    summary='## Nightly setup and test classification\n\n| Stage | Kind | Outcome | Classification |\n|---|---|---|---|\n'
    summary+=''.join(f"| {r['stage']} | {r['kind']} | {r['outcome']} | {r['category']} |\n" for r in rows)
    summary+='\nPASS: all setup and suites succeeded.\n' if passed else '\nFAIL: setup, suite execution or required evidence did not succeed. Blocked suites are not passing tests.\n'
    for row in rows:
        if row['kind'] != 'suite' or row['outcome'] != 'failure':
            continue
        failures = browser_failures(root/('nightly-'+row['stage'])/'browser.json')
        if failures:
            summary+=f"\n### {row['stage']} browser failures\n\n"
            summary+=''.join(f"- `{failure['location']}` ({failure['type']})\n" for failure in failures)
    (root/'nightly-status.md').write_text(summary)
    print(summary)
    return int(not passed)

if __name__=='__main__':
    sys.exit(main())
