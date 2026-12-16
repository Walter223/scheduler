#!/usr/bin/env python3
"""Development process ownership only; auth/DB policy stays in existing helpers."""
import argparse
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid

import auth

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = Path(__file__).resolve()
STATE = ROOT / '.local/launcher'
PORTS = {'backend': 4000, 'frontend': 5173}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def prepare_path():
    docker_bin = '/Applications/Docker.app/Contents/Resources/bin'
    if not shutil.which('docker') and Path(docker_bin, 'docker').is_file():
        os.environ['PATH'] = os.environ.get('PATH', '') + os.pathsep + docker_bin


def private_directory(path):
    require(not path.is_symlink(), 'Launcher state directory cannot be a symlink')
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(path.is_dir() and path.stat().st_uid == os.getuid(), 'Launcher state ownership mismatch')
    path.chmod(0o700)


@contextlib.contextmanager
def locked():
    private_directory(STATE.parent)
    private_directory(STATE)
    path = STATE / 'lifecycle.lock'
    require(not path.is_symlink(), 'Refusing symlinked launcher lock')
    with path.open('a') as stream:
        require(path.stat().st_uid == os.getuid(), 'Launcher lock ownership mismatch')
        path.chmod(0o600)
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError('Another lifecycle command is running; retry after it finishes') from None
        yield


def ps(pid):
    result = subprocess.run(['ps', '-p', str(pid), '-o', 'uid=,pgid=,lstart=,command='],
                            text=True, capture_output=True, env={**os.environ, 'LC_ALL': 'C'})
    if result.returncode == 1 and not result.stdout.strip():
        return None
    require(result.returncode == 0, 'Cannot inspect process ownership; nothing will be signalled')
    fields = result.stdout.strip().split(None, 7)
    require(len(fields) == 8, 'Unexpected process identity format')
    return {'uid': int(fields[0]), 'pgid': int(fields[1]),
            'started': ' '.join(fields[2:7]), 'command': fields[7]}


def group_members(pgid):
    result = subprocess.run(['ps', '-axo', 'pid=,pgid=,stat='], text=True, capture_output=True)
    require(result.returncode == 0, 'Cannot inspect process group; nothing will be signalled')
    return [int(row[0]) for line in result.stdout.splitlines()
            if len(row := line.split()) == 3 and int(row[1]) == pgid and not row[2].startswith('Z')]


def listeners(port):
    result = subprocess.run(['lsof', '-nP', '-t', f'-iTCP:{port}', '-sTCP:LISTEN'],
                            text=True, capture_output=True)
    require(result.returncode in (0, 1), 'Cannot inspect port ownership')
    return sorted({int(line) for line in result.stdout.splitlines() if line.strip()})


def cwd(pid):
    result = subprocess.run(['lsof', '-a', '-p', str(pid), '-d', 'cwd', '-Fn'],
                            text=True, capture_output=True)
    require(result.returncode == 0, 'Cannot verify service working directory')
    names = [line[1:] for line in result.stdout.splitlines() if line.startswith('n')]
    require(len(names) == 1, 'Ambiguous service working directory')
    return Path(names[0]).resolve()


def record_path(kind):
    return STATE / (kind + '.json')


def save_record(kind, record):
    fd, name = tempfile.mkstemp(prefix=kind + '-', suffix='.tmp', dir=STATE)
    try:
        with os.fdopen(fd, 'w') as stream:
            json.dump(record, stream)
        os.replace(name, record_path(kind))
    finally:
        if os.path.exists(name):
            os.unlink(name)


def owned(record, kind):
    require(isinstance(record, dict) and record.get('version') == 1 and
            record.get('root') == str(ROOT) and record.get('kind') == kind and
            type(record.get('pid')) is int and record['pid'] > 1 and
            record.get('pgid') == record['pid'] and record.get('uid') == os.getuid() and
            isinstance(record.get('started'), str) and
            isinstance(record.get('token'), str) and re.fullmatch('[a-f0-9]{32}', record['token']),
            f'{kind}: invalid ownership record; preserve it for manual inspection')
    current = ps(record['pid'])
    if current is None:
        require(not group_members(record['pgid']),
                f'{kind}: supervisor is gone but its group remains; manual inspection required')
        return False
    suffix = f' {SCRIPT} _serve {kind} {record["token"]}'
    require(current['uid'] == record['uid'] and current['pgid'] == record['pgid'] and
            current['started'] == record['started'] and current['command'].endswith(suffix) and
            cwd(record['pid']) == ROOT,
            f'{kind}: PID/start time/group/command no longer match; refusing to signal or adopt')
    return True


def load_record(kind):
    require(not (STATE / (kind + '.pid')).exists(),
            f'{kind}: legacy PID record found; it cannot establish ownership. Review it manually')
    path = record_path(kind)
    if not path.exists() and not path.is_symlink():
        return None
    require(not path.is_symlink() and path.stat().st_uid == os.getuid() and
            stat.S_ISREG(path.stat().st_mode) and path.stat().st_mode & 0o077 == 0,
            f'{kind}: ownership record is not a private regular file')
    try:
        record = json.loads(path.read_text())
    except (ValueError, OSError):
        raise ValueError(f'{kind}: unreadable ownership record; manual inspection required') from None
    if owned(record, kind):
        return record
    path.unlink()
    print(f'{kind}: removed a record for an exited, empty process group')
    return None


def expected_listener(kind, pid):
    current = ps(pid)
    if not current or current['uid'] != os.getuid() or cwd(pid) != ROOT / ('backend' if kind == 'backend' else 'frontend'):
        return False
    command = current['command']
    return ('beam.smp' in command and 'phx.server' in command) if kind == 'backend' else ('node' in command and 'vite' in command)


def existing_service(kind, record):
    pids = listeners(PORTS[kind])
    require(len(pids) <= 1, f'{kind}: multiple listeners; preserving them and refusing startup')
    if not pids:
        require(record is None, f'{kind}: recorded supervisor is alive without a listener; inspect its private log')
        return False
    current = ps(pids[0])
    if record:
        require(current and current['pgid'] == record['pgid'], f'{kind}: foreign listener won the port; refusing to adopt it')
    else:
        require(expected_listener(kind, pids[0]), f'Port {PORTS[kind]} is occupied by an unrecognized service; preserved')
    print(f'{kind}: preserving existing service on {PORTS[kind]}' + (' (launcher-owned)' if record else ' (not claimed)'))
    return True


def migration_listener_error(pids):
    identities = ', '.join(map(str, pids))
    return (
        f'Port 4000 is occupied (listener PID(s): {identities}). '
        'Inspect with lsof -nP -iTCP:4000 -sTCP:LISTEN. '
        'Stop the service from its original terminal or service manager only if you own it, then retry.'
    )


def require_migration_port_free():
    pids = listeners(PORTS['backend'])
    require(not pids, migration_listener_error(pids))
    # An unprivileged lsof may not see a listener owned by another OS account.
    for host in ('127.0.0.1', '::1'):
        try:
            with socket.create_connection((host, PORTS['backend']), timeout=1):
                raise ValueError(migration_listener_error(['unavailable to this account']))
        except OSError:
            pass


def keycloak_ready():
    issuer = 'http://auth.magnum.test:8080/realms/magnum'
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    try:
        with opener.open(issuer + '/.well-known/openid-configuration', timeout=3) as response:
            document = json.loads(response.read(65_537))
        return isinstance(document, dict) and document.get('issuer') == issuer
    except (OSError, ValueError):
        return False


@contextlib.contextmanager
def paused_backend_for_migration():
    with locked():
        pids = listeners(PORTS['backend'])
        try:
            record = load_record('backend')
        except ValueError as error:
            if pids:
                raise ValueError(f'{migration_listener_error(pids)} Ownership check failed: {error}') from None
            raise

        if pids:
            current = ps(pids[0])
            require(record and len(pids) == 1 and current and
                    current['uid'] == record['uid'] and current['pgid'] == record['pgid'] and
                    expected_listener('backend', pids[0]), migration_listener_error(pids))
        elif record:
            raise ValueError('Backend supervisor is alive without a verified listener. Inspect the private log or stop it with stop_all_the_things before retrying.')

        if record:
            stop_record('backend', record)

        require_migration_port_free()
        yield

        if record and not keycloak_ready():
            print('Migration verified. Phoenix remains stopped because local Keycloak discovery is unavailable. Use start_all_the_things when ready.')
        elif record:
            try:
                require_migration_port_free()
                start_service('backend')
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                detail = str(error) if isinstance(error, ValueError) else 'Inspect the private backend log.'
                raise ValueError(f'Migration verified, but Phoenix could not be restored. {detail} Do not rerun the migration to restart Phoenix.') from None


def docker_ready(timeout=120):
    def available():
        return subprocess.run(['docker', 'info'], stdout=subprocess.DEVNULL,
                              stderr=subprocess.DEVNULL, timeout=10).returncode == 0
    if available():
        return
    require(sys.platform == 'darwin', 'Start local Docker Desktop, then retry')
    print('Starting Docker Desktop; waiting up to 120 seconds for its engine…')
    subprocess.run(['open', '-a', 'Docker'], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if available():
            return
        threading.Event().wait(1)  # bounded engine readiness polling, not a test retry
    raise ValueError('Docker Desktop did not become ready; inspect it and retry')


def auth_services(action):
    auth.check_source()
    auth.check_reset_ownership()  # Existing local Desktop/project/volume/network guards; no reset.
    if action == 'start':
        auth.check_compose()
        # Existing running containers can never be recreated by this command.
        auth.compose('up', '-d', '--no-recreate', '--wait', '--wait-timeout', '240', *sorted(auth.SERVICES))
    else:
        auth.compose('stop', '--timeout', '20', *sorted(auth.SERVICES))


def preflight():
    try:
        with socket.create_connection(('127.0.0.1', 5432), timeout=3):
            pass
    except OSError:
        raise ValueError('Separate application PostgreSQL on 127.0.0.1:5432 is unavailable; start it manually') from None
    print('Application PostgreSQL is reachable; verifying exact dev target/schema/OIDC with the existing read-only preflight…')
    subprocess.run([sys.executable, str(ROOT / 'scripts/dev-backend.py'), '--check'], cwd=ROOT, check=True)


def web_ready(port, timeout=20):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        try:
            with opener.open(f'http://localhost:{port}/api/services', timeout=2) as response:
                data = response.read(2_000_001)
                require(len(data) <= 2_000_000 and isinstance(json.loads(data), list),
                        f'Port {port}: unexpected API response; inspect the preserved service')
                return
        except (OSError, json.JSONDecodeError):
            threading.Event().wait(0.1)
    raise ValueError(f'Port {port}: API did not become ready; processes/ownership retained for inspection')


def serve(kind, token):
    require(re.fullmatch('[a-f0-9]{32}', token) and os.getpgrp() == os.getpid(), 'Invalid private supervisor invocation')
    command = ([sys.executable, str(ROOT / 'scripts/dev-backend.py')] if kind == 'backend' else
               ['npm', 'run', 'dev', '--', '--host', 'localhost', '--port', '5173', '--strictPort'])
    child = subprocess.Popen(command, cwd=ROOT if kind == 'backend' else ROOT / 'frontend')
    def terminate(_signum, _frame):
        if child.poll() is None:
            child.terminate()
    signal.signal(signal.SIGTERM, terminate)
    signal.signal(signal.SIGINT, terminate)
    return child.wait()


def stop_record(kind, record, timeout=30):
    require(owned(record, kind), f'{kind}: supervisor exited before shutdown; rerun to review the stale record')
    print(f'{kind}: gracefully stopping verified launcher process group {record["pgid"]}')
    os.killpg(record['pgid'], signal.SIGTERM)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if not group_members(record['pgid']):
            record_path(kind).unlink()
            return
        threading.Event().wait(0.1)
    raise ValueError(f'{kind}: group did not exit gracefully; record kept, no SIGKILL or port-based kill attempted')


def start_service(kind, timeout=60):
    path = STATE / (kind + '.log')
    require(not path.is_symlink(), 'Refusing symlinked service log')
    fd = os.open(path, os.O_WRONLY | os.O_APPEND | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    os.fchmod(fd, 0o600)
    token = uuid.uuid4().hex
    with os.fdopen(fd, 'a') as stream:
        process = subprocess.Popen([sys.executable, str(SCRIPT), '_serve', kind, token], cwd=ROOT,
                                   stdin=subprocess.DEVNULL, stdout=stream, stderr=stream,
                                   start_new_session=True)
    identity = ps(process.pid)
    require(identity is not None, f'{kind}: supervisor could not start; inspect private log')
    record = {'version': 1, 'root': str(ROOT), 'kind': kind, 'pid': process.pid,
              'pgid': process.pid, 'uid': os.getuid(), 'started': identity['started'], 'token': token}
    save_record(kind, record)
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        require(process.poll() is None, f'{kind}: startup exited; private record/log retained for inspection')
        pids = listeners(PORTS[kind])
        if pids:
            if len(pids) != 1 or not (current := ps(pids[0])) or current['pgid'] != record['pgid']:
                # Only our positively identified supervisor/group is eligible for cleanup.
                stop_record(kind, record)
                raise ValueError(f'{kind}: another process acquired the port; it was not adopted or signalled')
            require(owned(record, kind), f'{kind}: supervisor ownership changed during startup')
            print(f'{kind}: launcher-owned service listening on {PORTS[kind]}; private log: {path}')
            return
        threading.Event().wait(0.1)
    # Keep ownership, rather than claiming a later unrelated listener.
    raise ValueError(f'{kind}: readiness timed out; ownership retained. Inspect {path} or run stop_all_the_things')


def start():
    for executable in ('docker', 'mix', 'npm', 'lsof', 'ps'):
        require(shutil.which(executable), f'{executable} is missing from PATH; activate mise/install prerequisites and retry')
    records = {kind: load_record(kind) for kind in PORTS}
    running = {kind: existing_service(kind, records[kind]) for kind in PORTS}
    docker_ready()
    auth_services('start')
    preflight()  # No server starts before exact DB/schema/OIDC verification succeeds.
    for kind in PORTS:
        if not running[kind]:
            # Check again after potentially slow Docker/preflight work; never adopt a port race.
            if not existing_service(kind, None):
                start_service(kind)
        web_ready(PORTS[kind])
    print('Ready: http://localhost:5173/admin · http://localhost:5173/platform · http://localhost:8025')
    print('No migrations/reset performed. Pre-existing unowned Phoenix/Vite services remain unowned.')


def stop():
    # Validate ALL records before signalling either group or stopping containers.
    records = {kind: load_record(kind) for kind in PORTS}
    for kind in ('frontend', 'backend'):
        if records[kind]:
            stop_record(kind, records[kind])
        else:
            print(f'{kind}: no launcher-owned group; other processes preserved')
    if shutil.which('docker') and subprocess.run(['docker', 'info'], stdout=subprocess.DEVNULL,
                                                stderr=subprocess.DEVNULL, timeout=10).returncode == 0:
        auth_services('stop')
    else:
        print('Docker is unavailable; no containers touched')
    print('Application PostgreSQL, Docker Desktop and all volumes are preserved.')


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['start', 'stop', '_serve'])
    parser.add_argument('private_args', nargs='*', help=argparse.SUPPRESS)
    args = parser.parse_args(argv)
    prepare_path()
    require(not os.environ.get('CI') and os.environ.get('MIX_ENV', 'dev') == 'dev', 'Lifecycle commands are local-development only')
    if args.action == '_serve':
        require(len(args.private_args) == 2 and args.private_args[0] in PORTS, 'Invalid supervisor arguments')
        return serve(*args.private_args)
    require(not args.private_args, 'No positional arguments accepted')
    with locked():
        start() if args.action == 'start' else stop()
    return 0


if __name__ == '__main__':
    try:
        sys.exit(main())
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError):
        # Do not dump commands/environments, which may contain local credentials.
        error = sys.exc_info()[1]
        sys.exit('ERROR: ' + str(error) if isinstance(error, ValueError) else
                 'ERROR: local lifecycle prerequisite failed; existing records/logs preserved')
