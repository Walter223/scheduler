# Local Magnum development commands

These Bash entry points are installed as symlinks in `~/.local/bin` and resolve
their checkout through the symlink, so they work from iTerm2, VS Code's terminal
or any current directory. Python standard-library support code handles macOS
process identity/locking. No new dependency, downloaded executable or security
setting is required. Activate the repository's mise runtimes in your normal ZSH.

```zsh
source ~/.zshrc
rehash
start_all_the_things
```

## Startup

`start_all_the_things` verifies existing listeners, opens Docker Desktop only if
its engine is unavailable, and uses `scripts/auth.py`'s local Docker Desktop,
Compose ownership and source/configuration guards. It starts only `auth-db`,
`auth-mail` and `keycloak` in the fixed `magnum-auth-dev` project with
`--no-recreate`; already-running containers are not restarted/replaced. Volumes
and persisted realm settings remain intact. Missing local secrets are an explicit
setup error: no implicit `auth.py init`, account creation or realm reset.

The separate application PostgreSQL must already be available on 127.0.0.1:5432.
The existing `dev-backend.py --check` verifies the exact local database, schema
and OIDC configuration read-only. Failed preflight/pending migrations prevent new
Phoenix/Vite startup. No migration, seed or reset is ever a startup action.

Phoenix uses the existing OIDC-enabled `dev-backend.py` on 4000. Vite uses the
existing npm `dev` command with localhost/5173/strictPort. Existing recognized
Magnum listeners remain unowned; unexpected listeners cause a clear refusal,
never a port kill. Read-only catalog probes check Phoenix and Vite reachability.

Endpoints: <http://localhost:5173/admin>, <http://localhost:5173/platform>,
<http://localhost:4000/api/services>, <http://auth.magnum.test:8080>,
<http://localhost:8025>. This command does not activate identities or grant roles.

## Shutdown and ownership

```zsh
stop_all_the_things
```

Only processes started by the background lifecycle launcher are eligible for
shutdown. Each has a separate supervisor/session/process group and private JSON
record containing its PID, start time, UID, group, checkout and unique command
marker. Startup records the supervisor it spawned, **not whichever PID takes a
port**. An unrelated port-race winner is never adopted or signalled.

Stop verifies all records before signalling. It sends SIGTERM only to verified
groups, waits for graceful exit and retains records if shutdown times out. There
is no SIGKILL fallback, `pkill`, `killall` or port-based termination. PID reuse,
changed command/group/cwd, legacy `.pid` records, symlinks and ambiguous/orphaned
state fail closed with manual-inspection guidance. Exited empty groups can be
cleared safely. File locking prevents overlapping start/stop commands.

Stop then uses the existing auth ownership guard and Compose `stop` with the
explicit three-service allowlist. It never uses `down`, deletes volumes, quits
Docker Desktop or stops the separate application PostgreSQL. Existing manually
started Phoenix/Vite servers remain running; stopping auth containers will make
their authentication unavailable until auth is started again.

Private records and logs live in ignored `.local/launcher/` (directory 0700,
files 0600). Do not publish logs or record files. Do not edit a stale ownership
record to claim an existing process; inspect it and explicitly manage that server
instead. On partial startup failure, records allow a later verified stop; the
command does not automatically tear down preserved dependencies.

## Explicit migration (separate operation)

```zsh
migrate_magnum_safely
```

Requires an interactive terminal and exactly `MIGRATE scheduler_api_dev`; piped
input and `--yes` are rejected. The command delegates to:

```sh
python3 scripts/dev-backend.py --migrate --confirm-database scheduler_api_dev
```

The launcher verifies the local database and checks whether migrations are
pending before pausing any service. If port 4000 belongs to a verified
launcher-owned Phoenix, it stops that process group gracefully and holds the
lifecycle lock through the migration and any restart. It restores that backend
in the background only after the backup, migration and data-preservation checks
pass and the local Keycloak realm answers discovery. With Phoenix already
stopped, migration only updates the schema. Migration does not require a
Keycloak client secret and never starts Docker, Keycloak or Vite.

For an unmanaged listener, the command reports its PID when visible. Use
`lsof -nP -iTCP:4000 -sTCP:LISTEN` to identify it, then stop it from its original
terminal or service manager if you own it. The launcher leaves it untouched.
After a backup, migration or preservation failure, review the error and schema
before restarting Phoenix. If migration was verified but Keycloak was down or
Phoenix failed to restart, use `start_all_the_things` when ready. A successful
migration does not need to be repeated to restart the app.

`--help` is safe and never migrates. Installing or testing these commands does
not perform a migration.

## Installation, review and verification

```sh
python3 scripts/install-dev-commands.py          # dry-run paths/hashes only
python3 scripts/install-dev-commands.py --apply  # reviewed local installation
```

Existing command files and changed ZSH config are copied and verified before
replacement under ignored `.local/command-backups/<UTC timestamp>/`. The manifest
records paths and original hashes, never credentials. Existing correct symlinks
are unchanged. The installer reuses existing custom PATH configuration; for the
known standalone PATH line it substitutes an idempotent guard rather than adding
a duplicate entry. Review backup/config differences before any manual restoration.
Gatekeeper/quarantine policy is not disabled; old downloaded files remain backups.

Focused checks:

```sh
bash -n scripts/start_all_the_things scripts/stop_all_the_things scripts/migrate_magnum_safely
python3 scripts/test_dev_lifecycle.py
python3 scripts/test_dev_backend.py
```

Lifecycle tests mock Docker/DB operations, simulate port races and reused PIDs,
verify installation with temporary homes, and stop only inert test-owned process
groups while another independent test group survives. PTY confirmation tests use
a fake backend script and independently verify its arguments; no migration runs.
macOS process-inspection permission may be required in a sandbox. ShellCheck is
optional when available. Real start/stop should be exercised later by the owner;
tests/install must not stop currently running user services.

Installation checkpoint: all three commands resolved through `~/.local/bin` in
login/interactive ZSH from `/private/tmp`; help screens ran without side effects.
Repeated sourcing left the local bin directory exactly once in PATH. Reinstall
dry-run reported three unchanged symlinks and no ZSH edit. Original command hashes
and ZSH backup were verified. Bash syntax and Python compilation passed; lifecycle
tests passed 19/19 and existing guarded-backend tests passed 8/8. ShellCheck was not
available, so no ShellCheck pass is claimed. The actual read-only backend preflight
passed. Real start/stop and real migration were intentionally not executed; the
existing Phoenix/Vite PIDs were unchanged and recognized as unowned services.
