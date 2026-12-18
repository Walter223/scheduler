#!/usr/bin/env python3
"""Auth PR shard membership and fail-closed Playwright coverage checks."""
import argparse
from collections import Counter
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SHARDS = {
    # Admin and calendar share crew state. Booking, mobile and roster use the
    # same seeded shop, and the final operations verifier checks their writes.
    'operations': (
        'admin.spec.ts',
        'calendar-ux.spec.ts',
        'zzzzzzzzz-qa-booking.spec.ts',
        'zzzzzzzzzz-mobile-request.spec.ts',
        'zzzzzzzzzzz-staff-schedules.spec.ts',
        'zzzzzzzzzzzz-weekly-roster.spec.ts',
    ),
    # Keep pending login before signup, the golden tenant before first location,
    # and the shared draft progression in the existing Playwright file order.
    'signup': (
        'browser-auth.spec.ts',
        'hr-ux.spec.ts',
        'login-reliability.spec.ts',
        'onboarding-refinements.spec.ts',
        'platform-separation.spec.ts',
        'setup-workspace.spec.ts',
        'staff-onboarding.spec.ts',
        'zz-catalog-onboarding.spec.ts',
        'zz-signup.spec.ts',
        'zzz-branding.spec.ts',
        'zzzz-guide.spec.ts',
        'zzzzz-registration.spec.ts',
        'zzzzzz-signup-recovery.spec.ts',
        'zzzzzzz-company-golden.spec.ts',
        'zzzzzzzz-ux-progress.spec.ts',
        'zzzzzzzzy-location.spec.ts',
    ),
}
PARTITIONS = ('_auth_e2e', *(f'_auth_e2e_{name}' for name in SHARDS))
PLAYWRIGHT = ['npx', 'playwright', 'test', '--config', 'playwright.auth.config.ts']


def shard_filters(name):
    return [rf'(^|/){re.escape(spec)}$' for spec in SHARDS[name]]


def discovered_ids(suites):
    for suite in suites:
        yield from (spec['id'] for spec in suite['specs'])
        yield from discovered_ids(suite.get('suites', []))


def discover(fixture, filters=()):
    # --list needs source imports, which read the manifest before declaring tests.
    # Use a discovery-only manifest and keep Playwright's raw JSON in memory.
    result = subprocess.run([*PLAYWRIGHT, '--list', '--reporter=json', *filters], cwd=ROOT/'frontend',
                            env={**os.environ, 'BFF_E2E_FIXTURE': str(fixture)},
                            capture_output=True, text=True, timeout=60)
    try:
        data = json.loads(result.stdout)
        if result.returncode or data['errors']:
            raise ValueError
        return Counter(discovered_ids(data['suites']))
    except (KeyError, TypeError, ValueError):
        raise ValueError('Authenticated Playwright discovery failed') from None


def verify_partition(full, shards):
    if set(shards) != set(SHARDS) or not full or any(count != 1 for count in full.values()) or not all(shards.values()):
        raise ValueError('Authenticated discovery must contain unique IDs in two nonempty shards')
    combined = sum(shards.values(), Counter())
    if combined != full:
        raise ValueError(f'Auth shards do not partition discovery: {sum((full - combined).values())} missing, '
                         f'{sum((combined - full).values())} extra or duplicate')


def discover_shards():
    with tempfile.TemporaryDirectory(prefix='magnum-auth-discovery-') as directory:
        fixture = Path(directory)/'fixture.json'
        fixture.write_text(json.dumps({'users': [], 'run_id': 'discovery-only'}))
        full = discover(fixture)
        shards = {name: discover(fixture, shard_filters(name)) for name in SHARDS}
    verify_partition(full, shards)
    return shards


def verify_execution(folder, expected):
    try:
        browser = json.loads((folder/'browser.json').read_text())['tests']
        attempts = json.loads((folder/'test-timings.json').read_text())['attempts']
        if len(browser) != len(attempts):
            raise ValueError
        if any(test['status'] != timing['outcome'] for test, timing in zip(browser, attempts)):
            raise ValueError
        first = [(test['id'], timing['testKey']) for test, timing in zip(browser, attempts)
                 if timing['attempt'] == 1]
    except (OSError, KeyError, TypeError, ValueError):
        raise ValueError('Auth shard reports are missing or invalid') from None
    if Counter(test_id for test_id, _ in first) != expected or len({key for _, key in first}) != len(first):
        raise ValueError('Auth shard execution does not match discovery')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reports', nargs=2, type=Path, metavar=('OPERATIONS_DIR', 'SIGNUP_DIR'),
                        help='Also verify the two suites’ browser and timing reports')
    args = parser.parse_args()
    try:
        shards = discover_shards()
        if args.reports:
            for folder, tests in zip(args.reports, shards.values()):
                verify_execution(folder, tests)
        for name, tests in shards.items():
            print(f'{name}: {len(tests)} authenticated tests')
    except ValueError as error:
        raise SystemExit(str(error)) from None
    except (OSError, subprocess.SubprocessError):
        raise SystemExit('Authenticated shard check could not run') from None
