# Magnum CI-1

The [QA coverage matrix](QA_COVERAGE.md) maps P0 journeys, independent persistence
checks, supported versus draft-only functionality and outstanding browser gaps.
QA-1 adds a separate nightly reliability workflow; required PR suites remain full
and unfiltered. See that matrix for current counts and execution evidence.

Status: workflow implemented and locally checked; **GitHub execution and merge
protection are not yet verified**. No commit, push, remote test branch or ruleset
mutation was performed. Do not treat local gate simulations as GitHub run evidence.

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
| Integration / Real Keycloak and critical browser journeys | npm run test:auth, full/unfiltered | both test jobs; 35 min |
| E2E / Anonymous browser and API contracts | npm run test:e2e (includes E2E TypeScript) | both test jobs; 25 min |
| Magnum / Required | scripts/ci/gate.py | always runs after all six mandatory jobs; 5 min |

The real-Keycloak job runs the full existing browser acceptance suite once,
including signed OIDC, email verification, CSRF, sessions, RBAC/tenant isolation,
new/existing Owner signup, business creation, Admin, HR, calendar and onboarding.
It covers both auth integration and authenticated E2E requirements; running that
same suite twice under separate labels would add cost without coverage. The other
browser job independently covers anonymous booking and API contracts with two workers.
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
All six results must be exactly success; failure, cancelled, skipped, timed_out,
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

## Local validation performed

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
   six jobs plus `Magnum / Required` pass. Confirm nonzero counts and cleanup.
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
