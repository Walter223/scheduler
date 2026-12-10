# Magnum QA-3: browser and API coverage

Current classification: **20 anonymous browser + 42 authenticated browser + 12
direct API cases = 74 Playwright cases**. The component runner remains separate
(145 tests). See the [exact per-case route inventory](E2E_ROUTE_INVENTORY.md).

## Suite boundaries and preservation

- `frontend/e2e/`: browser interactions and visible outcomes; `npm run test:e2e`.
- `frontend/auth-e2e/`: real-Keycloak browser workflows; `npm run test:e2e:auth`.
  `test:auth` remains the compatibility command with supported `--spec` overrides.
- `frontend/api/`: direct APIRequestContext contracts; `npm run test:api`. No page,
  browser context or Keycloak service is required for API execution. Its own
  guarded test identities/sessions/proofs do not claim OIDC coverage.
- `npm run test:e2e:nightly` runs fresh API, anonymous and authenticated invocations
  with separate reports and retains failure if any suite fails. The scheduled
  matrix repeats that sequence twice on separate disposable GitHub runners.

All original 67 cases survive: four public API cases and one HTTP-only onboarding
case moved; 62 browser cases remain. Seven extracted API cases independently
report the previously embedded session, CSRF/origin, role/tenant and signup
proof/replay assertions. No coverage was made optional. Browser Setup establishes
its own saved draft through UI; it does not depend on API execution.

The required PR jobs are **Tests / API**, **E2E / Anonymous** and **E2E /
Authenticated (real Keycloak)**, alongside backend, components and two static jobs.
`Magnum / Required` requires all **seven** results to be success. Failure,
cancellation, unexpected skip, missing result, zero test discovery and invalid
reports remain fail-closed. CI retries are zero.

## Booking-to-calendar repair

The exact reproduced error was a Playwright strict-mode violation on
`getByLabel('Calendar date').fill(...)`: substring matching selected the input
and the navigation region named “Calendar dates.” `{exact:true}` fixes only
that locator. The focused real-Keycloak journey passed after correction, with
public booking persistence/capacity, Owner calendar detail and unrelated Manager
UI isolation still asserted. No production logic or security policy changed.

## Current verification

- API independently executed: **12 passed**, no failures/skips.
- Focused repaired real-Keycloak booking journey: **1 passed**.
- Backend `MIX_ENV=test mix precommit`: **582 passed**.
- Components: **145 passed**; frontend lint, TypeScript and build passed.
- CI/gate checks: **14 passed**; both workflows pass actionlint.
- Full authenticated suite: **42 passed**; anonymous browser suite: **20 passed**,
  both without failures/skips. Final auth DB verifier and independent per-case
  persistence checks passed.
- Both API/browser failure probes and zero-discovery probes exited 1 with retained
  sanitized reports. Temporary probes were removed; restored suites passed.
- Cleanup checks found no owned test fixtures or disposable Keycloak realms;
  ports 4002/5174 are free and development listeners are unchanged.
- Nightly orchestration is unit-tested; a complete hosted nightly execution is
  still unverified. See [CI](CI.md) for exact results and artifact locations.
- These results record the local QA-3 checkpoint. CI-2 publishes reviewed changes
  on a feature branch; inspect that PR’s checks for hosted acceptance. The historical
  red run’s 42/43 authenticated and 24/24 combined results must not be relabeled
  as new split-suite results.

No development records, accounts, user-owned services or development schema were
changed. API and browser catalog leases are created per invocation and cleaned;
sharing helper code does not reuse a prior suite’s mutable data.

## Historical QA-1 journey matrix

The following records QA-1 before the QA-3 reorganization. Paths/counts and local
Docker limitations in this historical section are superseded by the current
classification and verification above. Its product gaps remain relevant.

Checkpoint: 2026-12-07. This is an inventory of implemented tests, **not a claim
that the new authenticated assertions passed locally**. Docker Desktop is unavailable.
GitHub-hosted CI execution and branch protection are still unverified; see [CI](CI.md).

## Coverage matrix

Paths below are relative to `frontend/` unless prefixed `backend/`. Browser means
observable application behavior after real browser interaction. HTTP/domain tests
are supplementary and never substitute for browser coverage of an implemented UI.
All existing cases remain required on PRs; nightly repeats the same suites on fresh
runners to detect instability rather than introducing duplicate test implementations.

| Journey / product capability | Existing browser coverage | Persisted checks and QA-1 addition | Missing coverage / risk | Execution |
|---|---|---|---|---|
| New verified identity → first business → ordinary Owner login → Admin/Setup; implemented | `auth-e2e/zzzzz-registration.spec.ts`: visible Keycloak registration, verification handoff, named success, refresh, login and first shop | Existing full-run `backend/scripts/auth_e2e.exs verify` checks provisioned business/shop, membership, initial Owner grant, receipt and audit | No local real-provider execution at this checkpoint; production mail/provider/deployment remains separate. **P0** | Required PR + nightly |
| Existing authenticated Owner creates independent Business B; implemented | `zzzzzzz-company-golden.spec.ts`, `zz-signup.spec.ts`: named success persists, ordinary login, both businesses selectable | Existing snapshot checks preserve A; full-run verifier checks new tenant, ownership, audit, no duplicate resources | Concurrent real-browser callback race matrix incomplete; backend concurrency tests cover proof/receipt serialization. **P0** | Required PR + nightly |
| Business/shop switching and tenant isolation; implemented | `admin.spec.ts`, `platform-separation.spec.ts`: same Owner/two businesses, mixed Owner/Manager, shop switching, revoked access and cleared prior workspace | Existing signup snapshots; new booking bridge verifies public-shop Owner visibility and unrelated Manager denial | Broader adversarial sentinel data and every possible out-of-order response are component/HTTP coverage, not full browser permutations. **P0** | Required PR + nightly |
| Owner inheritance and Manager/Shop Manager/Employee boundaries; implemented | Four `admin.spec.ts` role cases, permitted HR/crew workflows, current shop-only roster, Manager protected-Owner denial | Real session capability discovery; Manager membership mutation receives 403; Authorization/RoleManagement HTTP/domain tests cover grant/scope mixing | Hidden controls alone do not prove denial; fine-grained policy combinations remain HTTP/domain coverage. **P0** | Required PR + nightly; backend required |
| Complete saved draft progression → refresh/resume → review/finish; implemented, **unpublished** | `zzzzzzzz-ux-progress.spec.ts`: persisted progress, empty-team skip, Back, reload and 100% saved review | **Strengthened existing case:** independent DB snapshot proves no live business/shop/catalog/staff/grant/shift/appointment changes; checks revision 7, eight audit revisions, actor and saved proposals | Draft completion does not apply configuration or publish booking. Existing form-specific cases share serial draft prerequisites. **P0** | Required PR + nightly |
| Locations/mobile drafts, staff/intended roles, services/categories/pricing, branding and guided proposals; draft-only | `setup-workspace`, `staff-onboarding`, `zz-catalog-onboarding`, `zzz-branding`, `zzzz-guide`, `zzzzzzzzy-location` specs: validation, save/reload, conflict, explicit approval | Backend onboarding validators/audit/receipts; completed-draft snapshot above | No real invitations, active grants/catalog/branding, mobile travel scheduling or publication; do not count them as supported end-to-end operations. **P1** | Existing cases required PR + nightly |
| Public browsing and booking; implemented for configured default shop | `e2e/catalog`, `selection`, `validation`, `booking` specs; three booking offerings retain confirmation, price/duration/customer assertions | **Strengthened all three booking cases:** independent Repo read checks positively owned appointment ID, date, tenant/shop, pending state, server price/duration and customer fields | Public tenant-specific routing for arbitrary signup businesses does not exist. **P0** | Required PR + nightly |
| Capacity, buffer and conflict recovery; implemented | `e2e/availability.spec.ts`, `conflicts.spec.ts`: actual booking race, stale availability conflict, recovery | Existing constraints/shop locks and independent-connection backend appointment concurrency tests; new bridge confirms occupied 9 AM disappears while 11 AM remains | Browser race winner scheduling is deliberately nondeterministic; assertions require correct persisted/visible outcome. **P0** | Required PR + nightly; backend required |
| Public booking → authorized Admin calendar; implemented, previously disconnected tests | Existing booking and calendar tests covered separate halves | **One new case:** `zzzzzzzzz-qa-booking.spec.ts` books via existing POMs, independently checks exactly one persisted appointment, capacity, ordinary real login, correct calendar detail, zero implicit staff and unrelated Manager denial | New real-provider bridge is typechecked/discovered but blocked locally by Docker. **P0** | Required PR + nightly |
| Calendar list/day/week, local time, multiple shops, canceled appointments; implemented read-only | `admin.spec.ts` Owner/Shop Manager calendar cases and `calendar-ux.spec.ts` responsive keyboard workflows | Existing scheduling/calendar HTTP tests cover scoped filters, pagination, DST and projections | Full real-browser DST/locale/engine matrix absent; Chromium only. **P1** | Existing cases required PR + nightly; backend required |
| Multi-Detailer add/remove/Lead transfer/clear; implemented | Two existing `admin.spec.ts` Owner/Shop Manager crew cases preserve teammates, zero staff and optional Lead | **Strengthened both cases:** independent remaining Lead/member, retained unassignment history, covering shift and actor-specific applied audit actions | Cross-connection assignment/Lead races and audit rollback are backend tests, not simultaneous browser clicks. **P0** | Required PR + nightly; backend required |
| Employee shift creation/reschedule/cancel; **HTTP/domain only** | No browser workflow: Staff schedules is an Admin placeholder | `backend/test/scheduler_api/work_schedules_test.exs`, `work_shift_concurrency_test.exs`, controller `scheduling_controller_test.exs`; crew oracle checks persisted coverage | **Product gap:** cannot implement meaningful browser shift-management acceptance before UI exists. No fake screen added. **P0 future UI** | Backend required; browser deferred explicitly |
| HR create/contact/classification/shop assignment/termination/rehire/history; implemented | `admin.spec.ts`, `hr-ux.spec.ts`: Owner/Manager operations, Shop Manager limited roster, historical periods, no automatic restoration | Existing full-run DB verification, offboarding/rehire/controller tests and concurrency/audit rollback tests | Broader cross-business offboarding/races covered below UI; no new HR duplication. **P0** | Required PR + nightly; backend required |
| Session expiry, pending denial, live revocation, outage/recovery; implemented | `browser-auth`, `login-reliability`, `admin`, `zzzzzz-signup-recovery` specs: actual login, safe clearing, retry, owned test-backend outage | Session/CSRF/proof/account eligibility HTTP/domain tests; no injected session in golden paths | Signup network/provider faults include deliberate simulations; not every provider failure is real. Owner's personal session is never automated. **P0** | Required PR + nightly |
| Public API contract; implemented | **Not browser UI coverage:** four `e2e/contracts.api.spec.ts` tests for services, availability validation, anonymous admin denial and ownership-selector spoofing | Existing API assertions retained unchanged by QA-1 | Authenticated scope contract matrix resides in backend HTTP tests. **P0** | Required PR + nightly |
| Compensation and delegated role mutations; protected backend APIs, Admin screens incomplete | Navigation/denial only; no working browser editor claimed | Existing compensation, role-management, authorization, controller and independent-connection concurrency tests | UI-dependent end-to-end mutations deferred until product screens exist. **P1** | Backend required |

## Counts and changes

Baseline: **42 authenticated cases**, plus **20 anonymous browser cases and 4 API
contracts**. QA-1 adds **one** browser case (booking-to-calendar), reaching **43
authenticated / 67 combined Playwright cases**. Six existing cases receive DB
assertions: three anonymous bookings, two crew cases, one completed wizard. No
existing case or assertion was removed; no new production route/policy was added.

Primary authenticated grouping (counts are disjoint, journeys can overlap):

| Group | Cases |
|---|---:|
| Signup, registration and proof recovery | 5 |
| Complete draft onboarding and domain editors | 8 |
| RBAC role entry | 4 |
| Multi-business switching | 3 |
| Session/pending/outage handling | 4 |
| Dashboard | 1 |
| HR/lifecycle/history | 9 |
| Calendar reads/responsive layouts | 4 |
| Crew mutations | 2 |
| Shell/platform visual behavior | 2 |
| New public booking → Admin bridge | 1 |
| **Total** | **43** |

## Isolation and reliability

Reuse `npm run test:auth` and `npm run test:e2e`; CI runs both **unfiltered**.
Separate PostgreSQL test partitions, per-run realm/client/identities, fresh browser
contexts and existing occupied-port guards remain authoritative. Auth uses one
worker because current HR/editor journeys share serial fixture prerequisites;
anonymous tests use two workers with uniquely reserved dates. Do not parallelize
the shared auth journey or run dependent specs alone and claim full verification.
Refactoring that older serial fixture chain is deferred, not hidden by retries.
CI retries remain zero. No arbitrary sleeps were added.

`backend/scripts/qa_e2e.exs` refuses every operation outside the exact
`scheduler_api_test_auth_e2e` database and owned run/issuer. The public bridge gets
a run-marked catalog and a temporary grant for its disposable Owner in the **test**
public tenant. It does not change shop configuration or publish a signup tenant.
Preparation refuses a pre-existing membership. Strict ownership checks guard
cleanup; the test's `finally` and runner's final cleanup both recover the fixture.
Only owned test rows are deleted. Ordinary test DB rejection has a focused ExUnit
test. Fixture credential files/provider output are never exported as diagnostics.

Anonymous booking DB assertions use the existing positive run lease and reserved
slot; each attempt retains its existing cleanup, including page-close-before-delete.
The new oracle does not accept a caller's arbitrary tenant selector.

## PR, nightly and merge gate

The existing mandatory `auth` and `e2e` jobs already discover these enhancements;
no optional fixture skip, grep subset or additional duplicate PR suite was added.
`Magnum / Required` requires all six mandatory jobs to succeed. CI guard tests
cover failures, cancellation, unexpected skips/missing jobs, zero discovery,
retained sanitized failure reports and restored success.

`.github/workflows/qa-nightly.yml` repeats the complete browser suites twice on
**separate fresh GitHub-hosted runners**, with fail-fast disabled. It is a
reliability supplement, not a replacement for the PR gate or automatic retry of
a failed PR. It retains the same pinned setup/actions, disposable PostgreSQL,
Keycloak/email verification and sanitized reports/screenshots/network diagnostics.
Raw auth traces, cookies, tokens and fixture manifests are never uploaded.

Cold hosted runtime is **not measured**. Existing CI estimate: 10–25 minutes wall
time / 25–60 runner minutes per PR. Nightly adds two browser-stack VM runs, each
bounded at 45 minutes (90 maximum runner minutes); expected cost must be measured
on GitHub before optimizing. Schedule is 07:17 UTC, plus manual dispatch.

## Verification at this checkpoint

- Backend: **581 passed, 0 failures** on the existing isolated test schema; new
  guard case also passed alone. Direct `Mix.Tasks.Test.run` bypassed the project's
  migration-running `mix test` alias. No migrations or development writes ran.
- Components: **145 passed, 0 failed/skipped**. Frontend lint, build and browser
  TypeScript checks passed. Backend format and warnings-as-errors compile passed.
- Anonymous Playwright: **24 passed, 0 failed/skipped, 0 retries**, two workers,
  14.6 seconds. All three independent booking persistence assertions executed.
  A temporary local config omitted schema creation/migration after confirming all
  test migrations were already up; the original CI disposable setup is unchanged.
- CI/gate tests: **12 passed**. Both workflows passed actionlint.
- Auth discovery: **43 cases / 19 files**, not executed. Read-only Docker check
  outside the sandbox failed: **Local Docker Desktop must be running**. No local
  Keycloak service was started or replaced, no auth migrations ran. The new bridge
  and enhanced auth oracles require the full isolated run once Docker is available.
- Anonymous runner teardown completed; test ports 4002/5174 are released and no
  owned anonymous catalog/appointments/slot leases remain (checked after the run).
  Auth fixture cleanup is implemented but **not exercised for the new case**.
- No new actual authenticated screenshots were captured in this checkpoint.
  CI diagnostics are configured; remote artifact publication and merge blocking
  must still be verified after an authorized commit/push. No commit/push occurred.

Run the full real-provider suite once Docker is available; do not report QA-1's
authenticated additions as accepted until that succeeds. Keep owner development
accounts, services and data out of all automated acceptance runs.
