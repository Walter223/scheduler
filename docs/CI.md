# Magnum CI and hosted verification

The [QA coverage matrix](QA_COVERAGE.md) maps P0 journeys, independent persistence
checks, supported versus draft-only functionality and outstanding browser gaps.
QA-1 adds a separate nightly reliability workflow; required PR suites remain full
and unfiltered. See that matrix for current counts and execution evidence.

QA-3 local verification checkpoint: browser E2E and direct API contracts have independent configs,
fixtures, scripts and required jobs. Local API (12), anonymous browser (20), authenticated browser (42), backend
precommit (582) and components (145) pass. CI-2 publishes the reviewed changes on
a feature branch. Hosted acceptance is recorded by that PR’s checks and summaries;
local passes never imply hosted green or enforced branch protection. The older
hosted run below remains historical evidence of failure propagation.

## QA-3 required suites and verification

| Stable job ID | Check name | Command | Cases |
|---|---|---|---:|
| api | Tests / API | npm run test:api | 12 |
| e2e | E2E / Anonymous | npm run test:e2e | 20 |
| auth | E2E / Authenticated (real Keycloak) | npm run test:e2e:auth | 42 |

`static_backend`, `static_frontend`, `backend` and `components` remain required.
`Magnum / Required` now checks **seven** results, including `api`; each must be
exactly success. Existing failure/cancel/skip/missing-result tests apply to every
job. Both API and browser commands fail on zero discovery, failed or missing
reports. CI retries remain zero; no tests became optional. API does not install
Chromium or require Keycloak, and its automatic diagnostics do not instantiate a
page. Each invocation starts its own managed Phoenix/Vite and owned fixtures;
there is no API→E2E mutable-state prerequisite.

`test:auth` remains compatible. `test:e2e:nightly` uses `scripts/ci/nightly.py` to
run independently reported API, anonymous and authenticated suites in sequence;
it tries all three and preserves any earlier failure. The nightly matrix performs
two fresh-run repetitions on separate hosted VMs. `check-full.sh` explicitly runs
both API and anonymous suites; it no longer relies on the old mixed project.

Artifacts remain `ci-<job>-<attempt>`, with folders `api/`, `e2e/`, `auth/` (nightly:
`nightly-api/`, `nightly-anonymous/`, `nightly-authenticated/`). Each has its own
counts, duration and result JSON. Reporter entries now include an opaque test ID
and sanitized failure source location, allowing the failing statement to be found
without leaking assertion messages or provider data. Failed API tests retain
method/path/status network JSON; failed browser tests additionally retain masked
application-origin screenshots. No raw OIDC traces, cookies or tokens are uploaded.

The exact old calendar failure was a strict-mode locator collision: “Calendar date”
matched the date input and “Calendar dates” navigation. `{exact:true}` corrects the
input locator. Focused real-Keycloak verification passed with all assertions and
independent DB checks retained. No application or backend policy changed. See the
[full classification and per-case inventory](E2E_ROUTE_INVENTORY.md).

### Local QA-3 execution evidence

| Suite | Result | Wrapper duration |
|---|---|---:|
| Direct API (browser binaries unavailable) | 12 passed, 0 failed/skipped | 13.7 s |
| Anonymous browser | 20 passed, 0 failed/skipped | 16.6 s |
| Authenticated real Keycloak | 42 passed, 0 failed/skipped; final DB verifier/cleanup passed | 113.6 s |
| Backend precommit | 582 passed | ExUnit 14.0 s |
| Component | 145 passed | Vitest 1.43 s |
| CI guards / auth contract / port safety | 14 / 14 / 2 passed | focused checks |

Both API and browser temporary failure canaries exited 1 with one reported failure.
Both zero-discovery probes exited 1. Canary files were removed, then complete API
and anonymous suites passed. Failure evidence remains in ignored local folders:
`ci-artifacts/qa3-api-failure-probe/`, `qa3-anonymous-failure-probe/`,
`qa3-api-zero-probe/`, `qa3-anonymous-zero-probe/`. Final pass reports are
`qa3-api-final/`, `qa3-anonymous-final/`, `qa3-authenticated-final/`. Each browser
entry includes the safe failure statement location and opaque ID; raw assertion
messages/stacks are suppressed. Actual CI uploads use the job-folder names above.

Read-only cleanup checks found zero owned fixtures in both test partitions and
zero disposable acceptance realms. Ports 4002/5174 are released; development
Phoenix/Vite retain their original PIDs. No new migration or dependency is required.
Full nightly orchestration has unit failure-propagation coverage and separately
verified constituent commands; hosted nightly repetitions have not been executed.

The extra API job adds one small disposable VM/PostgreSQL service to PR checks.
Hosted cold setup costs remain unmeasured for QA-3; the 13.7-second local API test
command is not a hosted runtime estimate. Existing timeout budgets remain explicit.
Nightly two-VM repetition is bounded at 45 minutes per VM.

### Authorized CI-2 logical commits

1. `refactor(test): separate API contracts from browser journeys` — API directory,
   fixtures/config, extracted contracts, browser prerequisite cleanup, package
   scripts, check-full integration and test-only backend fixture guards.
2. `ci: require separate API and browser acceptance jobs` — workflows, aggregate
   gate/guard tests, nightly runner and sanitized source-location diagnostics.
3. `test(e2e): disambiguate the calendar date input` — the exact-name locator
   correction in the booking-to-calendar spec. This file also contains extraction
   edits for item 1; stage those hunks separately during the approved review.
4. `docs: update split-suite coverage and CI verification` — inventory, coverage,
   CI runbook and README. Preserve the pre-existing staged QA-2 documentation.

CI-2 authorizes publishing these four logical commits on a feature branch and
opening a PR against main. Inspect all seven prerequisite checks and the aggregate,
then verify reports and cleanup. Do not merge as part of CI-2. The branch API reports
`protected: false`, the ruleset list is empty, and detailed classic protection is
inaccessible (403). An administrator must configure and verify an enforced
`Magnum / Required` rule that blocks red PRs; a green workflow alone is not protection.

## QA-2 hosted evidence and debugging (historical run)

The [exact per-case route inventory](E2E_ROUTE_INVENTORY.md) records all 67 cases,
UI versus HTTP versus independent DB assertions, and latest actual outcomes.
[Run #1](https://github.com/Walter223/scheduler/actions/runs/47972211671), a push to
main at commit `aa933747e2875cd08405a9bb935de9031d601295`, ran on GitHub-hosted Linux
from 02:36:36 to 02:45:59 UTC on 2026-12-08 (about 9m23s wall time).

- Static jobs, backend (581), components (145) and anonymous/API E2E (24) passed.
- Real-Keycloak acceptance executed 43 tests: **42 passed, 1 failed, 0 skipped**.
  `zzzzzzzzz-qa-booking.spec.ts:10` failed during the calendar portion after public
  booking and real ordinary login. Its unrelated-Manager branch was not reached.
  Reproduction is needed before identifying a root cause or making a correction.
- `Magnum / Required` actually ran despite the failed prerequisite, recorded
  `auth: failure` with the other five jobs successful, and exited 1. Thus **real
  hosted failure propagation**, not just a local gate simulation, is proven.
- All six jobs uploaded sanitized artifacts, including `ci-auth-1` on failure.
  The failed-job ZIP was downloaded and inspected: browser/result JSON, masked
  screenshot and sanitized network JSON are present. Current retention is 14 days.
  Raw OIDC traces, credentials and assertion stacks are deliberately absent.
- The failed auth suite prevented its final `auth_e2e.exs verify` from running.
  Passed browser signup/HR cases do not prove that deferred DB oracle passed.
  Separate per-test crew and completed-draft DB checks did pass.
- QA-1 is correctly wired: the PR workflow executes unfiltered `npm run test:auth`
  and `npm run test:e2e`; hosted artifacts confirm discovery/execution of the new
  bridge and retained cases. No missing-fixture skip or grep subset was introduced.
- No PR-event or scheduled run was returned for this commit. Nightly repeat
  stability and green-restoration evidence are still outstanding.

### Find and debug failures in GitHub

1. Open [Actions](https://github.com/Walter223/scheduler/actions), choose **Magnum
   CI**, then select the run matching the PR/commit SHA. A checkmark on a different
   commit does not validate the current tree. Alternatively use the PR's **Checks**
   tab → the failing check → **Details**.
2. Read the run **Summary** and job graph. Open the first red prerequisite job;
   `Magnum / Required` explains which mandatory jobs failed, were cancelled or
   skipped but is not the underlying test failure. For run #1 open **Integration /
   Real Keycloak and critical browser journeys**, step **Real OIDC, RBAC, signup,
   Admin and onboarding**. Setup failures before that step mean tests did not run.
3. Check the count/status summary. Zero tests or unexpected skips are failures.
   Raw stdout/error stacks are suppressed by `scripts/ci/run.py`; a generic red
   step is not enough to identify a product defect.
4. On the run Summary, under **Artifacts**, download **ci-auth-1** (or the matching
   `ci-<job>-<attempt>`). Inspect `auth/result.json` for totals/reason and
   `auth/browser.json` for failed `spec.ts:line`. Other jobs use corresponding
   folders (`e2e/`, `backend/`, etc.). Nightly uses `nightly-<repetition>-<attempt>`
   and `nightly-auth/` / `nightly-booking/` folders.
5. Open the masked `*-failure.png` and `*-network.json` beside those JSON reports.
   Network entries contain method/path/status only; they cannot establish request
   parameters or response bodies. No Playwright HTML report or Trace Viewer ZIP is
   uploaded. Several parameterized tests share a source line and screenshot IDs
   are opaque: use the spec/line and inventory; do not infer an exact failing
   parameter from an ambiguous report. Run #1 has one uniquely located failure.
6. Reproduce with the documented disposable runner, free ports 4002/5174 and
   Docker available. For this new final bridge, the safe reproducible baseline is
   the **full unfiltered** `cd frontend && npm run test:auth`; some fixtures depend
   on earlier specs. Do not run against personal accounts, reuse dev servers or
   paste cookies, callback queries, verification links or raw auth traces.
7. After an approved repair/push, verify a **new green full run**, final DB checks
   and cleanup. Rerunning only successful jobs or a focused spec is not full-suite
   acceptance. This QA-2 audit did not trigger any run or repair the failing test.

### Remaining hosted/merge acceptance

Fix/reproduce the calendar bridge first; obtain all seven green jobs and the green
aggregate on a PR targeting main. Verify failure→repair→green evidence and retained
artifacts on that PR. Local guard tests cover cancelled/skipped/missing outcomes;
the hosted run demonstrates an actual test failure making the aggregate red.

Read-only ruleset inspection returned **[]**. Classic main branch protection
returned **403, Resource not accessible by integration**: its state is unknown.
An administrator must configure/verify **Magnum / Required** as an enforced status
check and confirm a red PR cannot merge. A red check alone does not block merges.
See the existing protection instructions below. No branch-protection mutation was
attempted. Also observe a scheduled/manual nightly run and both fresh repetitions.

## Jobs and commands

Every PR targeting main runs `.github/workflows/ci.yml`; there are no path filters
or fork exclusions. Main pushes, merge-group events and manual dispatch also run it.
`Magnum / Required` is the single stable required check.

| Job | Established commands | Dependencies / budget |
|---|---|---|
| Static / Backend | mix format --check-formatted; mix compile --warnings-as-errors; CI guard tests | independent; 25 min |
| Static / Frontend | npm run lint; npm run build (includes application TypeScript) | independent; 25 min |
| Tests / Backend | mix test (existing alias creates/migrates the test DB) | backend static; 25 min |
| Tests / Components | npm run test:component (includes test TypeScript) | frontend static; 25 min |
| E2E / Authenticated (real Keycloak) | npm run test:e2e:auth, full/unfiltered | both test jobs; 35 min |
| E2E / Anonymous | npm run test:e2e (includes test TypeScript) | both test jobs; 25 min |
| Tests / API | npm run test:api (includes test TypeScript) | both test jobs; 25 min |
| Magnum / Required | scripts/ci/gate.py | always runs after all seven mandatory jobs; 5 min |

The real-Keycloak job runs the full existing browser acceptance suite once,
including signed OIDC, email verification, CSRF, sessions, RBAC/tenant isolation,
new/existing Owner signup, business creation, Admin, HR, calendar and onboarding.
It covers both auth integration and authenticated E2E requirements; running that
same suite twice under separate labels would add cost without coverage. The other
browser job covers anonymous booking with two workers. Direct HTTP contracts run
in the independent API job without a browser.
Auth remains one worker because its existing workflows share owned fixture state.

`mix precommit` was audited: it compiles, unlocks unused dependencies, formats
in place and runs tests. CI deliberately uses the existing individual commands
with **check-only** formatting instead of mutating files or running ExUnit twice.
No production migrations, dev launcher, seeds or database resets are used.

Runtimes come from `mise.toml` (Elixir 1.20.2, OTP 28.4, Node 24). The shared setup
installs only the tools/dependencies each job needs, uses npm ci and locked Mix
resolution. No app dependency or lockfile upgrades were introduced. Third-party
actions are full-commit pinned. Caches are disabled initially to avoid trusting
cross-PR executable build/cache contents; optimize only after measured green runs.

## Isolation and prerequisites

Ubuntu 24.04 **GitHub-hosted**, ephemeral runners are required. Self-hosted/act/remote
Docker targets are intentionally unsupported by the auth guard. Each database job
has its own loopback-bound disposable PostgreSQL 18.6 service. Test code retains
scheduler_api_test, scheduler_api_test_e2e and scheduler_api_test_auth_e2e boundaries.
Ports 4002/5174 belong exclusively to that job's Phoenix/Vite, never development
4000/5173. Existing port guards fail rather than reuse or kill a listener.

Auth reuses the existing Compose services (Keycloak 26.8.1, PostgreSQL 18.6 for
Keycloak, Mailpit 1.32.0). A fresh ignored .env receives random job-local secrets;
existing .env files are refused. The workflow maps auth.magnum.test to 127.0.0.1
inside the disposable runner; exact issuer, callback, localhost origin, cookies,
S256, state, nonce and verification remain unchanged. An owned per-run realm/client
and identities are created and cleaned through the existing supported mechanisms.
No repository/organization secrets, personal identities or external email provider
are needed. Network access to runtime/package registries and container registries,
Docker Compose, Python and Chromium libraries must be available.

`auth.check_test_runtime` adds a narrow hosted-Linux branch: explicit disposable-CI
flag, hosted Linux environment, expected checkout location, local default Unix
Docker socket, Linux engine and existing resource-ownership checks. The original
Docker Desktop reset guard remains unchanged; this does not authorize resets on CI.
Capture helpers retain local behavior but use a portable temporary root on CI.
No Mac directory or user-owned local service is assumed on a GitHub runner.

Logical fixture/process cleanup remains in the runners. On job timeout/cancellation
some cleanup may be interrupted; runner VMs and their containers/volumes are then
discarded by GitHub. No `docker down --volumes` command was added. Command timeouts
first interrupt only their owned process group to allow finally cleanup, then kill
a hung group after a grace period. Job timeouts provide the outer bound.

## Failure contract and reports

No continue-on-error, fail-open dependency condition or swallowed required failure.
`if: always()` on the gate prevents failed prerequisites skipping the evaluator.
All seven results must be exactly success; failure, cancelled, skipped, timed_out,
missing and unknown results fail. A cancelled workflow/check cannot satisfy the rule.

`scripts/ci/run.py` propagates command failures and rejects zero test discovery,
skipped tests and failed reports. CI Playwright retries are zero; local anonymous
retry behavior remains unchanged. Test counts are parsed from ExUnit/Vitest or the
explicit Playwright reporter; absent/invalid reports fail closed. Static commands
are reported separately and are not incorrectly subjected to a test-count rule.

Every executed job writes a GitHub step summary and uploads only `ci-artifacts/`
with 14-day retention, including on failure. Bootstrap failures get a job summary
saying tests were not reached. The stable gate summarizes all prerequisite results.
If checkout/runner startup fails before scripts can run, artifacts may be unavailable;
the job/gate must still fail. No remote upload has yet been exercised for this workflow.

Browser reports contain file/line identifiers, counts and statuses, **not** raw
assertion errors/stacks, source snippets, attachments or DOM dumps. All browser
fixtures collect sanitized failure diagnostics: method/path/status only (no query,
headers or body) and application-origin screenshots masking inputs/textareas.
Keycloak/verification screens are excluded from automatic failure screenshots.
Raw Playwright trace ZIPs/videos are intentionally disabled in CI; the downloadable
`*-network.json` is the sanitized trace, not a Trace Viewer recording. Raw traces
would retain codes, cookies, proofs, passwords or email action links. Intentional
existing visual captures/raw test-results and fixture .env/manifests are **not**
uploaded. Backend/component raw logs are suppressed; safe failure file/line references
are retained when available. Reproduce locally for full diagnostics; do not paste
secret-bearing output into issues. All live CI identities/data are disposable.

## Local validation performed (historical CI-1 checkpoint)

- actionlint 1.7.7: workflow passed; composite/workflow YAML parsed. Action SHAs
  verified against official GitHub tag refs.
- 11 deterministic CI tests: gate success/failure/cancellation/skip/missing states,
  real subprocess exit behavior, retained failure report/restoration, zero discovery,
  suppressed canary output and hosted/local Docker guard boundaries.
- Existing auth contract tests: 14 passed; port-guard runner tests: 2 passed.
- Check-only backend formatting and warnings-as-errors compile passed.
- Backend suite through the new wrapper: **580 tests passed**, 0 skipped.
- Component suite through the wrapper: **145 tests passed**, 0 skipped.
- Frontend lint, build and E2E/auth TypeScript check passed.
- A temporary anonymous Playwright canary deliberately failed after opening the real
  platform page. Wrapper exited 1 with 1 failure and retained browser/result JSON,
  masked screenshot and sanitized network JSON. The canary was then deleted (never
  staged/committed). Restored full browser/API run: **24/24 passed**, 0 retries/skips.
- Real-auth recheck: **blocked before discovery** by unavailable local Docker daemon
  (server errors, empty engine identity). Wrapper marked it failed with 0 tests;
  no service was started/restarted. Do not substitute earlier milestone auth results
  for a pass of this new CI configuration.
- Linux hosted setup, actual GitHub artifact publication and remote gate transitions
  remain unverified until an approved push. No tests are excluded from the workflow.

Local runtime observations exclude cold Linux installation: backend ~14s,
components ~3s, anonymous suite ~14s. Hosted runtime/resource **estimates, not measured**:
10–25 min wall time and 25–60 aggregate runner minutes without caches, depending on
OTP/runtime downloads/builds and registry speed. Six worker jobs plus the gate;
heavy auth and anonymous jobs run on separate VMs. Auth adds three Compose containers
besides its application PostgreSQL service. Record real first-run timings before
changing budgets or introducing caches.

## Required GitHub validation after approval

The owner's no-commit/no-push restriction prevents executing these steps now.

1. Approve and publish the reviewed CI changes, open a PR to main, and verify all
   seven jobs plus `Magnum / Required` pass. Confirm nonzero counts and cleanup.
2. In a separate temporary PR branch, add `frontend/e2e/ci-canary.spec.ts`:

   ```ts
   import {test,expect} from '../ci/test'
   test('temporary CI failure probe',async({page})=>{
     await page.goto('/platform')
     expect(false).toBe(true)
   })
   ```

3. Verify E2E and `Magnum / Required` are red. Download the E2E artifact and inspect
   the failure screenshot, browser/result JSON and network trace for redaction.
   This is the required **actual GitHub** artifact/failure proof, not the local probe.
4. Remove only that canary, commit/push the removal with approval, and confirm green
   is restored. Never merge the failing version. Delete the temporary branch when done.
5. Verify a failed/cancelled prerequisite blocks merging; inspect gate table for skipped
   downstream jobs. Local exhaustive gate tests already cover these result combinations.
   Keep actual run URLs, check conclusions and artifact IDs in the PR as acceptance evidence.

## Required merge protection — owner action

Read-only inspection returned no repository rulesets. Classic main branch protection
returned 403 (integration lacks administration access), so **existing classic
protection is unknown**, not asserted enabled or disabled. Available connected tools
cannot configure rulesets. Workflow files alone never enforce merge restrictions.

In Walter223/scheduler → Settings → Rules → Rulesets, create an **active branch
ruleset** targeting the default branch/main (or configure equivalent classic branch
protection): require pull requests and status checks; add the exact check
**Magnum / Required**, select **GitHub Actions** as expected source, require the branch
be up to date (or use the tested merge-group trigger with a merge queue). Do not
configure this as a nonblocking evaluation rule. Keep the bypass list empty for the
intended policy, including administrators if everyone must be blocked. Disable force
pushes/deletion as appropriate. Verify plan/repository support in Settings.

Run the workflow once so the exact check is selectable. Verify the failing-canary PR
cannot merge, then the restored PR is eligible only when all other review rules pass.
Verify ruleset enforcement through Settings/API with an admin-capable connection.
Keep workflow/gate changes reviewed; consider CODEOWNERS protection for .github/,
scripts/ci/ and test infrastructure. A PR can edit its own checks, so status checks
are not a replacement for reviewing security-critical CI definitions.

## Troubleshooting

- Runtime/registry install failed: check the setup step; do not bypass or mark optional.
  Ensure pinned versions in mise.toml exist for hosted Linux; no fallback version is used.
- Docker guard rejected: only GitHub-hosted Linux is supported for CI. Do not switch
  contexts or loosen the local Desktop guard. Inspect the safe failed step summary.
- Keycloak startup/discovery failed: check exact host mapping, disposable Compose
  health and available ports. Never publish rendered Compose config or auth fixture logs.
- Zero tests or missing report: ensure expected scripts/config ran, TypeScript passed
  and the reporter path/env are intact. Do not change the minimum count to zero.
- Browser failed: inspect sanitized file/line report and diagnostics, then run the
  corresponding existing isolated command locally with free ports 4002/5174. Keep
  personal accounts and development servers out of the reproduction.
- Local full stack needs Docker running: ask the owner before starting anything that
  could restart user-owned services. Do not interpret an unavailable engine as a pass.
- Gate red with skipped jobs: fix the first failed prerequisite; do not change always()
  or allow skipped results. Artifact/report upload failure is also a job failure.

Recommended commit subject: `ci: add fail-closed Magnum test pipeline and sanitized reports`

References: [GitHub job conditions and dependencies](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax),
[required status checks](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches),
[mise action](https://github.com/jdx/mise-action),
[artifact upload](https://github.com/actions/upload-artifact).
