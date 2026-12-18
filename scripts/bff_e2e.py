#!/usr/bin/env python3
"""Opt-in real Keycloak browser tests; isolated PostgreSQL DB and temporary owned identities."""
import argparse
import json
import os
from pathlib import Path
import queue
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid

import auth
import auth_shards


def check_ports():
    for port in (4002, 5174):
        for host in ("127.0.0.1", "::1"):
            try:
                with socket.create_connection((host, port), timeout=1):
                    raise ValueError(f"Port {port} is occupied; existing servers were preserved. This exact-origin runner requires free ports 4002/5174")
            except OSError:
                pass


def run():
    started = time.monotonic()
    parser = argparse.ArgumentParser()
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--spec', action='append', default=[], help='Focused auth spec basename')
    mode.add_argument('--shard', choices=auth_shards.SHARDS, help='Run a required PR shard with its persistence verifier')
    args = parser.parse_args()
    for name in args.spec:
        auth.require(Path(name).name == name and name.endswith('.spec.ts') and (auth.ROOT/'frontend/auth-e2e'/name).is_file(), 'Invalid focused auth spec')
    filters = args.spec
    partition = '_auth_e2e'
    if args.shard:
        report_dir = os.environ.get('MAGNUM_CI_REPORT_DIR')
        auth.require(report_dir, 'Auth shards require the CI report wrapper')
        folder = Path(report_dir)
        expected = auth_shards.discover_shards()[args.shard]
        filters = auth_shards.shard_filters(args.shard)
        partition += f'_{args.shard}'
    checks = [
        ("port_check", check_ports),
        ("docker_ownership", auth.check_test_runtime),
        ("realm_config", auth.check_source),
        ("compose_config", auth.check_compose),
        ("compose_startup", lambda: auth.compose("up", "-d", "--wait", "--wait-timeout", "240")),
    ]
    for stage, check in checks:
        try:
            check()
        except (ValueError, OSError, subprocess.SubprocessError):
            # Only this fixed stage identifier is exported by the CI wrapper.
            print(f"MAGNUM_AUTH_SETUP_FAILED {stage}", file=sys.stderr)
            raise

    processes = []
    owned_names = []
    seeded = False
    realm_created = False
    control_stop = threading.Event()
    control_thread = None
    with tempfile.TemporaryDirectory(prefix="magnum-bff-e2e-") as directory:
        run_id = "magnum-bff-e2e-" + uuid.uuid4().hex
        fixture = {"run_id": run_id, "issuer": "http://auth.magnum.test:8080/realms/" + run_id, "users": []}
        client_secret = secrets.token_urlsafe(48)
        path = Path(directory) / "fixtures.json"
        env = {**os.environ, "MIX_ENV": "test", "MIX_TEST_PARTITION": partition,
               "MAGNUM_OIDC_ENABLED": "false", "BFF_E2E_FIXTURE": str(path),
               "MAGNUM_WEB_CLIENT_SECRET": client_secret, "BFF_E2E_CLIENT_ID": run_id,
               "MAGNUM_API_UPSTREAM": "http://127.0.0.1:4002", "PORT": "4002"}

        def mix(*args):
            result = subprocess.run(["mix", *args], cwd=auth.ROOT / "backend", env=env,
                                    text=True, capture_output=True, timeout=120)
            # Never echo backend/provider output containing credentials on failure.
            auth.require(result.returncode == 0, "Isolated backend fixture command failed: " + args[-1])

        def spawn(command, cwd):
            process = subprocess.Popen(command, cwd=cwd, env=env, stdout=subprocess.PIPE,
                                       stderr=subprocess.STDOUT, text=True, start_new_session=True)
            processes.append(process)
            lines = queue.Queue()
            def drain():
                for line in process.stdout:
                    if line.strip() == "AUTH_E2E_READY":
                        lines.put(True)
            threading.Thread(target=drain, daemon=True).start()
            return process, lines

        try:
            client = json.loads((auth.ROOT / "infra/auth/magnum-realm.json").read_text())["clients"][0]
            client.update(clientId=run_id, name=run_id, secret=client_secret,
                          redirectUris=["http://localhost:5174/auth/callback"],
                          webOrigins=["http://localhost:5174"])
            client["attributes"]["post.logout.redirect.uris"] = "http://localhost:5174/"
            client["attributes"]["id.token.signed.response.alg"] = "RS256"
            realm = json.loads((auth.ROOT / "infra/auth/magnum-realm.json").read_text())
            realm.update(realm=run_id, displayName="Isolated Magnum acceptance", registrationAllowed=True, requiredCredentials=["password"],
                         clients=[client], attributes={"magnum.e2e.owner": run_id})
            auth.admin_write("create", "realms", realm)
            realm_created = True
            live, = auth.admin_get("realms/" + run_id + "/clients?clientId=" + run_id)
            auth.require(len(live) == 1 and live[0]["clientId"] == run_id and
                         live[0]["redirectUris"] == client["redirectUris"] and
                         live[0]["webOrigins"] == client["webOrigins"] and
                         live[0]["attributes"]["pkce.code.challenge.method"] == "S256" and
                         live[0]["standardFlowEnabled"] and not live[0]["publicClient"] and
                         not live[0]["implicitFlowEnabled"] and not live[0]["directAccessGrantsEnabled"],
                         "Isolated client contract mismatch")
            mix("ecto.create", "--quiet")
            mix("ecto.migrate", "--quiet")
            for kind in ("active", "pending", "owner", "manager", "shop_manager", "employee", "mixed", "multi_owner", "golden_owner", "registration"):
                username = run_id + "-" + kind
                password = secrets.token_urlsafe(32)
                email = username + "@example.invalid"
                username = email  # Realm registrationEmailAsUsername is enabled.
                owned_names.append(username)
                if kind == "registration":
                    fixture["users"].append({"kind":kind,"username":username,"password":password,"email":email,"subject":None})
                    continue
                auth.admin_write("create", "realms/" + run_id + "/users", {
                    "username": username, "email": email, "emailVerified": True, "enabled": True,
                    "firstName": "E2E", "lastName": kind.title(), "requiredActions": [],
                    "credentials": [{"type": "password", "value": password, "temporary": False}],
                })
                users, = auth.admin_get("realms/" + run_id + "/users?username=" + username + "&exact=true")
                auth.require(len(users) == 1 and users[0]["username"] == username, "Owned identity not found")
                fixture["users"].append({"kind": kind, "username": username, "password": password,
                                         "email": email, "subject": users[0]["id"]})
            fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as stream:
                json.dump(fixture, stream)
            mix("run", "--no-start", "scripts/auth_e2e.exs", "seed")
            seeded = True
            if set(args.spec) == {"zzzzz-registration.spec.ts", "zzzzzzz-company-golden.spec.ts"}:
                mix("run", "--no-start", "scripts/auth_e2e.exs", "snapshot_signup_golden")
            backend, ready = spawn(["mix", "run", "--no-start", "scripts/auth_e2e.exs", "server"], auth.ROOT / "backend")
            try:
                ready.get(timeout=60)
            except queue.Empty:
                raise ValueError("Auth E2E backend/provider did not become ready") from None
            vite, _ = spawn(["npm", "run", "dev", "--", "--host", "localhost", "--port", "5174", "--strictPort"],
                            auth.ROOT / "frontend")
            deadline = time.monotonic() + 30
            while True:
                try:
                    with urllib.request.urlopen("http://localhost:5174/api/me", timeout=1) as response:
                        auth.require(json.load(response)["authenticated"] is False, "Unexpected initial session")
                    break
                except OSError:
                    auth.require(vite.poll() is None and time.monotonic() < deadline, "Vite did not become ready")
                    threading.Event().wait(0.1)  # readiness polling, not browser/test timing
            control = Path(directory) / "backend-control.json"
            env["BFF_E2E_BACKEND_CONTROL"] = str(control)
            def control_backend():
                nonlocal backend
                while not control_stop.wait(0.1):
                    if not control.exists():
                        continue
                    try:
                        command = json.loads(control.read_text())
                        control.unlink()
                        if command["action"] == "stop":
                            if backend.poll() is None:
                                os.killpg(backend.pid, signal.SIGTERM)
                                backend.wait(timeout=15)
                        elif command["action"] == "start":
                            auth.require(backend.poll() is not None, "Owned backend already running")
                            for host in ("127.0.0.1", "::1"):
                                try:
                                    with socket.create_connection((host,4002),timeout=1):
                                        raise ValueError("Test port occupied; preserving listener")
                                except OSError:
                                    pass
                            backend, ready_again = spawn(["mix", "run", "--no-start", "scripts/auth_e2e.exs", "server"], auth.ROOT / "backend")
                            ready_again.get(timeout=60)
                        else:
                            raise ValueError("Unsupported owned-server action")
                        response = {"ok": True}
                    except Exception:
                        response = {"ok": False}
                    control.with_suffix(".response").write_text(json.dumps(response))
            control_thread = threading.Thread(target=control_backend, daemon=True)
            control_thread.start()
            playwright_started = time.monotonic()
            result = subprocess.run([*auth_shards.PLAYWRIGHT, *filters],
                                    cwd=auth.ROOT / "frontend", env=env)
            playwright_finished = time.monotonic()
            auth.require(result.returncode == 0, "Real Keycloak browser suite failed")
            if set(args.spec) == {"zzzzz-registration.spec.ts", "zzzzzzz-company-golden.spec.ts"}:
                mix("run", "--no-start", "scripts/auth_e2e.exs", "verify_signup_golden")
                print("PASS: golden receipts, shops, memberships, grants, audits and unchanged original tenants")
            if args.shard:
                auth_shards.verify_execution(folder, expected)
                mix("run", "--no-start", "scripts/auth_e2e.exs", f"verify_{args.shard}")
            elif not args.spec:
                mix("run", "--no-start", "scripts/auth_e2e.exs", "verify")
            else:
                print("PASS: focused browser run; full-suite fixture outcome verification deferred to unfiltered test:auth")
            if not args.spec:
                print("PASS: real signed-token login, pending denial, role-scoped Admin acceptance, expiry and local logout")
        finally:
            control_stop.set()
            if control_thread:
                control_thread.join(timeout=60)
            for process in reversed(processes):
                if process.poll() is None:
                    os.killpg(process.pid, signal.SIGTERM)
                    process.wait(timeout=15)
            try:
                if seeded:
                    current = json.loads(path.read_text())
                    for identity in current["users"]:
                        if not identity.get("subject"):
                            recovered, = auth.admin_get("realms/" + run_id + "/users?username="+identity["username"]+"&exact=true")
                            auth.require(len(recovered) <= 1, "Ambiguous owned registration identity")
                            if recovered: identity["subject"] = recovered[0]["id"]
                    path.write_text(json.dumps(current));path.chmod(0o600)
                    mix("run", "--no-start", "scripts/auth_e2e.exs", "cleanup")
            finally:
                if realm_created:
                    for username in owned_names:
                        users, = auth.admin_get("realms/" + run_id + "/users?username=" + username + "&exact=true")
                        if not users:
                            continue
                        auth.require(len(users) == 1, "Ambiguous fixture ownership")
                        user = users[0]
                        user_id = user["id"]
                        auth.require(user["username"] == username and username.startswith(run_id),
                                     "Identity ownership changed; refusing deletion")
                        auth.admin_write("delete", "realms/" + run_id + "/users/" + user_id)
                    owned_clients, = auth.admin_get("realms/" + run_id + "/clients?clientId=" + run_id)
                    for owned in owned_clients:
                        auth.require(owned["clientId"] == run_id and owned["name"] == run_id,
                                     "Client ownership changed; refusing deletion")
                        auth.admin_write("delete", "realms/" + run_id + "/clients/" + owned["id"])
                    remaining, = auth.admin_get("realms/" + run_id + "/clients?clientId=" + run_id)
                    auth.require(not remaining, "Owned client cleanup incomplete")
                    mail_cleanup = subprocess.run([sys.executable,str(auth.ROOT/'scripts/auth_registration_fixture.py'),'--cleanup'],env=env,capture_output=True)
                    owned_realm, = auth.admin_get("realms/" + run_id)
                    auth.require(owned_realm["realm"] == run_id and owned_realm.get("attributes", {}).get("magnum.e2e.owner") == run_id, "Realm ownership changed")
                    auth.admin_write("delete", "realms/" + run_id)
                    auth.require(mail_cleanup.returncode == 0, "Owned registration mail cleanup failed")
            print("PASS: temporary Keycloak realm/identities/client and isolated account/session/login fixtures cleaned")

    if args.shard:
        phases = {
            'setupSeconds': round(playwright_started - started, 1),
            'playwrightSeconds': round(playwright_finished - playwright_started, 1),
            'verificationAndCleanupSeconds': round(time.monotonic() - playwright_finished, 1),
        }
        (folder/'auth-phases.json').write_text(json.dumps(phases, indent=2))


if __name__ == "__main__":
    try:
        run()
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        # Only our bounded messages/exception type; never dump captured subprocesses.
        print("ERROR: " + (str(error) if isinstance(error, ValueError) else type(error).__name__), file=sys.stderr)
        sys.exit(1)
