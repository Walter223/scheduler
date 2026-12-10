# QA-3: separate browser E2E and direct HTTP inventory

This inventory supersedes the QA-2 classification. The
[red run 47972211671](https://github.com/Walter223/scheduler/actions/runs/47972211671)
at `aa93374` (42/43 auth and 24/24 combined anonymous/API) is historical evidence.
The results below record local QA-3 verification. CI-2 publishes the reviewed
changes on a feature branch; consult the feature PR checks for hosted acceptance.

## Classification and preservation

| Suite | Location / command | Cases | Classification |
|---|---|---:|---|
| Anonymous browser | `frontend/e2e/`; `npm run test:e2e` | 20 | Actual browser actions and visible outcomes |
| Authenticated browser | `frontend/auth-e2e/`; `npm run test:e2e:auth` | 42 | Actual browser/Keycloak workflows and visible outcomes |
| Direct HTTP | `frontend/api/`; `npm run test:api` | 12 | APIRequestContext only; no page/browser fixture |
| Components | `frontend/tests/`; `npm run test:component` | 145 | Existing Vitest/component runner |

All **67 original Playwright cases are accounted for**: four public contracts
moved from `e2e/contracts.api.spec.ts` to `api/contracts.spec.ts`; the HTTP-only
`auth-e2e/onboarding-api.spec.ts` moved to `api/onboarding.spec.ts`; 62 browser
cases remain. Seven separately reported API cases hold extracted session,
CSRF/origin, eligibility, role/tenant denial and signup proof/replay assertions.
Total: **74 Playwright cases (62 E2E + 12 API)**. API extraction preserves all
browser-visible assertions; API/DB setup and independent result verification may
remain in E2E. No component case moved. No suite requires the other suite to run.

Mixed-file disposition:

| Original mixed spec | E2E retained | Extracted HTTP coverage |
|---|---|---|
| `admin.spec.ts` | Four role nav/logout workflows | `api/access.spec.ts`: Manager membership-revoke/calendar denial |
| `browser-auth.spec.ts` | Real login, cookie flags, pending rejection, visible logout | `api/access.spec.ts`: status/no-store, CSRF/origin/logout, eligibility |
| `zz-signup.spec.ts` | Real signup, visible errors/retry, help, duplicate-click prevention, named success/history, ordinary login | `api/signup.spec.ts`: missing proof, CSRF/origin/query/timezone, replay/concurrent retries; `api/access.spec.ts`: cross-tenant HR denial |
| `zzzzzz-signup-recovery.spec.ts` | Stale-binding recovery, explicit OIDC restart, reload/focus, cookie binding, expired-cookie recovery | `api/signup.spec.ts`: exact 403 metadata body and repeated proof reads/expiry |
| `zzzzzzzzz-qa-booking.spec.ts` | Real public booking, capacity, Owner calendar, unrelated Manager UI denial; direct DB checks | `api/access.spec.ts`: direct calendar 403 and exact safe body |
| `onboarding-api.spec.ts` | No Setup UI workflow existed; login/logout belonged to existing auth cases | Entire begin/update/retry/resume HTTP contract moved to `api/onboarding.spec.ts` |

The browser Setup cases now establish any required draft through the visible Begin
Setup flow and await confirmed saving. They no longer rely on the moved API test
having run first. Existing **within-auth** serial HR/editor fixture dependencies
remain; auth stays one worker. Anonymous and API invocations each acquire a new
owned catalog lease and refuse occupied ports; sharing fixture code is not sharing
a prior suite's mutable state.

API authentication/proof fixtures use existing Accounts/AdminAccess test factories
and server-side domain primitives, with per-case identities, businesses and browser
bindings. They are guarded by MIX_ENV=test, the exact test DB and a positively owned
run lease. They are **not real-Keycloak authentication acceptance**; real OIDC remains
exclusively exercised by browser E2E. Raw credentials exist only in private fixture
transport/in-memory request contexts and never appear in reports. Cleanup runs per
case plus global fallback and preserves all development records.

## Route summary

| Frontend route | Browser coverage / remaining limits |
|---|---|
| `/` | Navigation/identity smoke and booking entry; not comprehensive Home content/visual baseline coverage |
| `/services` | Nine catalog handoffs, selection/accessibility, three complete booking offerings |
| `/contact?service=:id&size=:id` | Validation, availability, saved confirmation and conflict recovery; independent saved-booking DB checks. Bare/invalid selection and no-slots UI gaps remain. |
| `/platform` | Signup entry, platform/public identity separation and responsive smoke |
| `/signup` | Real registration/verification and existing-Owner creation, form/help, named success, retries/history and ordinary-login boundary. HTTP contracts are independently classified as API. |
| `/admin?business=:id` | RBAC, switching, dashboard, HR/lifecycle, calendar/crew, focus, expiry and outage recovery; public booking-to-calendar regression retained |
| `/setup/:businessId` | Draft editors, resume, review/finish and protected logout refresh. Unauthorized/malformed deep-link browser matrix still incomplete. |

Admin HR/calendar views are component states, not invented frontend routes.
`/api/*` and `/auth/*` are Phoenix HTTP routes and do not add frontend route coverage.
Draft completion remains unpublished; shift/compensation/access/settings UIs and
live tenant publishing/mobile booking are not implemented by this test refactor.

## Current per-case inventory

All cases are required PR checks and run nightly; no newly optional/excluded cases.
Browser rows assert visible outcomes. Their APIs/DB are used only for controlled
setup, synchronization and independent verification. API rows use direct HTTP with
status/body/security assertions and no browser navigation.

### anonymous

| Test name | Spec | Routes / journey | Verification | Execution |
|---|---|---|---|---|
| direct anonymous Admin entry stays separate from public navigation | [e2e/admin.spec.ts:3](../frontend/e2e/admin.spec.ts#L3) | `/admin; / (nav only)` — Anonymous staff entry, correct sign-in link, no tenant controls; public nav separation | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| obsolete availability requests are cancelled when the date changes | [e2e/availability.spec.ts:4](../frontend/e2e/availability.spec.ts#L4) | `/contact?service&size` — Cancel obsolete availability; retain current-date slot | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Denver calendar date / the minimum date follows Denver at midnight boundaries | [e2e/availability.spec.ts:29](../frontend/e2e/availability.spec.ts#L29) | `/contact?service&size` — Denver minimum-date boundary in Tokyo browser | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Basic Detail / books through Services and displays saved confirmation in Denver time | [e2e/booking.spec.ts:12](../frontend/e2e/booking.spec.ts#L12) | `/ → /services → /contact?service&size → /services` — Real booking, saved confirmation despite pending-form edits; three offerings | Visible UI + controlled setup/independent verification; direct DB oracle | 20/20 local passed; hosted status: feature PR checks |
| Mid Detail / books through Services and displays saved confirmation in Denver time | [e2e/booking.spec.ts:12](../frontend/e2e/booking.spec.ts#L12) | `/ → /services → /contact?service&size → /services` — Real booking, saved confirmation despite pending-form edits; three offerings | Visible UI + controlled setup/independent verification; direct DB oracle | 20/20 local passed; hosted status: feature PR checks |
| Supreme Detail / books through Services and displays saved confirmation in Denver time | [e2e/booking.spec.ts:12](../frontend/e2e/booking.spec.ts#L12) | `/ → /services → /contact?service&size → /services` — Real booking, saved confirmation despite pending-form edits; three offerings | Visible UI + controlled setup/independent verification; direct DB oracle | 20/20 local passed; hosted status: feature PR checks |
| Basic Detail / Small hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Basic Detail / Medium hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Basic Detail / Large hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Mid Detail / Small hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Mid Detail / Medium hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Mid Detail / Large hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Supreme Detail / Small hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Supreme Detail / Medium hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| Supreme Detail / Large hands off the correct selection, price and duration | [e2e/catalog.spec.ts:11](../frontend/e2e/catalog.spec.ts#L11) | `/services → /contact?service&size` — Catalog price/duration/selection handoff; nine offerings | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| a competing booking refreshes slots and preserves the customer form | [e2e/conflicts.spec.ts:4](../frontend/e2e/conflicts.spec.ts#L4) | `/contact?service&size` — Competing API client claims slot; UI conflict/recovery preserves fields | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| an obsolete conflict refresh cannot replace availability for a new date | [e2e/conflicts.spec.ts:48](../frontend/e2e/conflicts.spec.ts#L48) | `/contact?service&size` — Obsolete conflict refresh cannot overwrite new date | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| selection is exclusive, toggleable and accessible at 320px | [e2e/selection.spec.ts:3](../frontend/e2e/selection.spec.ts#L3) | `/ → /services` — Exclusive accessible selection, disabled navigation and 320px layout | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| validated fields preserve blur validation, label associations and phone formatting | [e2e/validation.spec.ts:4](../frontend/e2e/validation.spec.ts#L4) | `/contact?service&size` — Labels, blur validation, normalization, phone formatting and submit enablement | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |
| backend customer field errors identify the field and preserve the form | [e2e/validation.spec.ts:63](../frontend/e2e/validation.spec.ts#L63) | `/contact?service&size` — Real backend field rejection displayed; form retained | Visible UI + controlled setup/independent verification | 20/20 local passed; hosted status: feature PR checks |

### authenticated

| Test name | Spec | Routes / journey | Verification | Execution |
|---|---|---|---|---|
| real BFF owner uses persisted capabilities without inferred classification permissions | [auth-e2e/admin.spec.ts:18](../frontend/auth-e2e/admin.spec.ts#L18) | `/admin` — Role-specific nav/logout; no management for Employee; HTTP denial moved to API | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real BFF manager uses persisted capabilities without inferred classification permissions | [auth-e2e/admin.spec.ts:18](../frontend/auth-e2e/admin.spec.ts#L18) | `/admin` — Role-specific nav/logout; no management for Employee; HTTP denial moved to API | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real BFF shop_manager uses persisted capabilities without inferred classification permissions | [auth-e2e/admin.spec.ts:18](../frontend/auth-e2e/admin.spec.ts#L18) | `/admin` — Role-specific nav/logout; no management for Employee; HTTP denial moved to API | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real BFF employee uses persisted capabilities without inferred classification permissions | [auth-e2e/admin.spec.ts:18](../frontend/auth-e2e/admin.spec.ts#L18) | `/admin` — Role-specific nav/logout; no management for Employee; HTTP denial moved to API | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| mixed Owner and Manager scopes reset workspace and live revocation preserves only the unrelated business | [auth-e2e/admin.spec.ts:39](../frontend/auth-e2e/admin.spec.ts#L39) | `/admin?business=:id` — Mixed Owner/Manager switch, stale private UI clearing, live revocation | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| one Owner switches independently between two businesses with keyboard-accessible mobile navigation | [auth-e2e/admin.spec.ts:58](../frontend/auth-e2e/admin.spec.ts#L58) | `/admin?business=:id` — Same Owner, two tenants, shops and keyboard mobile navigation | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| expired real-login session loses workspace on the next request | [auth-e2e/admin.spec.ts:75](../frontend/auth-e2e/admin.spec.ts#L75) | `/admin` — Expire fixture session, clear management UI on refresh | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Owner dashboard shows operational totals, crew/lead, empty shop and All Shops | [auth-e2e/admin.spec.ts:86](../frontend/auth-e2e/admin.spec.ts#L86) | `/admin` — Real dashboard totals, crew/Lead, cancellation, empty shop, All Shops | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner directory separates Former Employees and retained rehire periods | [auth-e2e/admin.spec.ts:111](../frontend/auth-e2e/admin.spec.ts#L111) | `/admin (HR)` — Active/Former filtering, search, current and historical period projections | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real manager directory separates Former Employees and retained rehire periods | [auth-e2e/admin.spec.ts:111](../frontend/auth-e2e/admin.spec.ts#L111) | `/admin (HR)` — Active/Former filtering, search, current and historical period projections | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Shop Manager sees current shop-only roster and no HR history controls on mobile | [auth-e2e/admin.spec.ts:135](../frontend/auth-e2e/admin.spec.ts#L135) | `/admin (HR)` — Assigned-shop roster only, no history or mutation controls | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner creates unlinked employment, edits contact/classification and manages two shops | [auth-e2e/admin.spec.ts:156](../frontend/auth-e2e/admin.spec.ts#L156) | `/admin (HR)` — Unlinked create, contact/classification, two shop assignments, end one | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real manager creates unlinked employment, edits contact/classification and manages two shops | [auth-e2e/admin.spec.ts:156](../frontend/auth-e2e/admin.spec.ts#L156) | `/admin (HR)` — Unlinked create, contact/classification, two shop assignments, end one | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner terminates and rehires a retained employee without restoring access or history | [auth-e2e/admin.spec.ts:206](../frontend/auth-e2e/admin.spec.ts#L206) | `/admin (HR)` — Terminate, Former list, invalid same-day rehire, stable identity/new period, no restored contacts/shops | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real manager terminates and rehires a retained employee without restoring access or history | [auth-e2e/admin.spec.ts:206](../frontend/auth-e2e/admin.spec.ts#L206) | `/admin (HR)` — Terminate, Former list, invalid same-day rehire, stable identity/new period, no restored contacts/shops | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Business Manager cannot terminate Owner-classified employment without an Owner grant | [auth-e2e/admin.spec.ts:265](../frontend/auth-e2e/admin.spec.ts#L265) | `/admin (HR)` — Manager Owner-classification termination denied; profile safely cleared | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner reads a shop-local appointment list, day/week calendar and crew detail | [auth-e2e/admin.spec.ts:282](../frontend/auth-e2e/admin.spec.ts#L282) | `/admin (calendar)` — Detail, list/day/week, focus retention, cancel filter, date navigation and shop scope | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real shop_manager reads a shop-local appointment list, day/week calendar and crew detail | [auth-e2e/admin.spec.ts:282](../frontend/auth-e2e/admin.spec.ts#L282) | `/admin (calendar)` — Detail, list/day/week, focus retention, cancel filter, date navigation and shop scope | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner manages individual crew members and optional lead without replacing teammates | [auth-e2e/admin.spec.ts:331](../frontend/auth-e2e/admin.spec.ts#L331) | `/admin (calendar/crew)` — Independent add/remove, multi-member team, Lead transfer/clear/no promotion | Visible UI + controlled setup/independent verification; direct DB oracle | 42/42 local passed; hosted status: feature PR checks |
| real shop_manager manages individual crew members and optional lead without replacing teammates | [auth-e2e/admin.spec.ts:331](../frontend/auth-e2e/admin.spec.ts#L331) | `/admin (calendar/crew)` — Independent add/remove, multi-member team, Lead transfer/clear/no promotion | Visible UI + controlled setup/independent verification; direct DB oracle | 42/42 local passed; hosted status: feature PR checks |
| Admin visual foundation is compact and accessible at desktop, tablet and mobile widths | [auth-e2e/admin.spec.ts:372](../frontend/auth-e2e/admin.spec.ts#L372) | `/admin (dashboard/HR/calendar)` — Compact controls, mobile menu, long labels, responsive widths, focus retention | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| active verified staff can log in, receive session-bound CSRF, and log out locally | [auth-e2e/browser-auth.spec.ts:22](../frontend/auth-e2e/browser-auth.spec.ts#L22) | `/ (nav only) → /admin` — Real browser login, cookie flags and visible logout | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| unknown verified identity remains pending and never receives a Magnum session | [auth-e2e/browser-auth.spec.ts:35](../frontend/auth-e2e/browser-auth.spec.ts#L35) | `/ (nav only) → /admin` — Pending login denied and no normal session cookie | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner calendar agenda, crew detail and responsive visual acceptance | [auth-e2e/calendar-ux.spec.ts:10](../frontend/auth-e2e/calendar-ux.spec.ts#L10) | `/admin (calendar/crew)` — List/day/week, add/remove crew, focus, cancelled/empty shops, keyboard and widths | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real shop_manager calendar agenda, crew detail and responsive visual acceptance | [auth-e2e/calendar-ux.spec.ts:10](../frontend/auth-e2e/calendar-ux.spec.ts#L10) | `/admin (calendar/crew)` — List/day/week, add/remove crew, focus, cancelled/empty shops, keyboard and widths | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Owner HR table, responsive drawer, nested modal focus and retained history state | [auth-e2e/hr-ux.spec.ts:8](../frontend/auth-e2e/hr-ux.spec.ts#L8) | `/admin (HR)` — Search/classification, responsive drawer, history privacy, nested modal focus/Escape and retention | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| owned Phoenix outage preserves Admin and restart restores ordinary real Owner login | [auth-e2e/login-reliability.spec.ts:8](../frontend/auth-e2e/login-reliability.spec.ts#L8) | `/admin?auth_error=login_failed&business=1 → /admin` — Owned test-backend outage/recovery, normal login, safe URL state | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| platform, signup and customer website have separate responsive identities | [auth-e2e/platform-separation.spec.ts:9](../frontend/auth-e2e/platform-separation.spec.ts#L9) | `/platform; /signup; /` — Entry links/account choice, public identity separation, screenshots/overflow | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real multi-business Owner resumes dedicated Setup, preserves selection and loses access after logout | [auth-e2e/platform-separation.spec.ts:28](../frontend/auth-e2e/platform-separation.spec.ts#L28) | `/admin?business=:id ↔ /setup/:businessId` — Dedicated Setup resume, multi-business selectors, back/forward, logout+protected refresh | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Owner edits, resumes and reviews multi-location proposals with conflict recovery | [auth-e2e/setup-workspace.spec.ts:8](../frontend/auth-e2e/setup-workspace.spec.ts#L8) | `/admin → /setup/:businessId` — Locations validation, two proposed shops, resume/review, conflict reload | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Owner proposes multi-shop management without granting access, validates and resumes staff | [auth-e2e/staff-onboarding.spec.ts:8](../frontend/auth-e2e/staff-onboarding.spec.ts#L8) | `/admin → /setup/:businessId` — Proposed multi-shop management roles, duplicate rejection, save/resume/focus | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Owner saves and resumes custom category prices and shop overrides without publishing | [auth-e2e/zz-catalog-onboarding.spec.ts:10](../frontend/auth-e2e/zz-catalog-onboarding.spec.ts#L10) | `/admin → /setup/:businessId` — Draft categories/prices/overrides, missing-price validation, reload and review | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real pending signup, Owner access and responsive screens | [auth-e2e/zz-signup.spec.ts:8](../frontend/auth-e2e/zz-signup.spec.ts#L8) | `/platform → /signup → /admin` — Verified pending/existing Owner signup, conflict, proof expiry, retries, help, persistent named success | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real owner signup, Owner access and responsive screens | [auth-e2e/zz-signup.spec.ts:8](../frontend/auth-e2e/zz-signup.spec.ts#L8) | `/platform → /signup → /admin` — Verified pending/existing Owner signup, conflict, proof expiry, retries, help, persistent named success | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| Owner branding presets save resume and remain unpublished | [auth-e2e/zzz-branding.spec.ts:6](../frontend/auth-e2e/zzz-branding.spec.ts#L6) | `/admin → /setup/:businessId` — Branding validation, three presets, mobile preview and resume | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| real Owner reviews and approves structured guided setup edits and resumes history | [auth-e2e/zzzz-guide.spec.ts:6](../frontend/auth-e2e/zzzz-guide.spec.ts#L6) | `/admin → /setup/:businessId` — Structured proposal, explicit approval, branding/history reload | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| fresh browser registration stays in Keycloak; verified pending signup creates its own tenant | [auth-e2e/zzzzz-registration.spec.ts:6](../frontend/auth-e2e/zzzzz-registration.spec.ts#L6) | `/platform → /signup → /admin → /setup/:businessId` — Visible Keycloak registration/email/password action, named success refresh, ordinary login, first shop | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| Owner with only temporary login binding gets JSON 403, restarts signup, and repeated reads never consume proof | [auth-e2e/zzzzzz-signup-recovery.spec.ts:6](../frontend/auth-e2e/zzzzzz-signup-recovery.spec.ts#L6) | `/admin → /signup → /admin` — Stale-binding UI recovery, explicit restart, reload/focus retention and expired-cookie recovery | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| authenticated Owner creates an independent company without leaving signup before confirmation | [auth-e2e/zzzzzzz-company-golden.spec.ts:6](../frontend/auth-e2e/zzzzzzz-company-golden.spec.ts#L6) | `/admin → /platform → /signup → /admin → /setup/:businessId` — Existing Owner second tenant, persistent success and new first shop | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| persisted wizard progresses, skips empty team, resumes and finishes an unpublished review | [auth-e2e/zzzzzzzz-ux-progress.spec.ts:8](../frontend/auth-e2e/zzzzzzzz-ux-progress.spec.ts#L8) | `/admin → /setup/:businessId` — Saved full progression, skip empty team, Back, reload, review/finish unpublished | Visible UI + controlled setup/independent verification; direct DB oracle | 42/42 local passed; hosted status: feature PR checks |
| first location saves physical, mobile and combined plans without duplicating a shop | [auth-e2e/zzzzzzzzy-location.spec.ts:7](../frontend/auth-e2e/zzzzzzzzy-location.spec.ts#L7) | `/admin → /setup/:businessId` — Physical/mobile/both drafts, field validation, save/reload, first-shop reference | Visible UI + controlled setup/independent verification | 42/42 local passed; hosted status: feature PR checks |
| public booking persists once, removes capacity and appears only in its authorized Owner calendar | [auth-e2e/zzzzzzzzz-qa-booking.spec.ts:10](../frontend/auth-e2e/zzzzzzzzz-qa-booking.spec.ts#L10) | `/services → /contact?service&size → /admin; spoofed business branch planned` — Public booking/capacity → Owner calendar; unrelated Manager UI denial | Visible UI + controlled setup/independent verification; direct DB oracle | 42/42 local passed; hosted status: feature PR checks |

### api

| Test name | Spec | Routes / journey | Verification | Execution |
|---|---|---|---|---|
| session status, CSRF/origin rejection and logout preserve the private contract | [api/access.spec.ts:3](../frontend/api/access.spec.ts#L3) | /api/me; /auth/logout; /auth/signup; /api/admin/businesses/:id/{memberships,calendar,employees} | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| ineligible persisted identity immediately loses session and signup proof access | [api/access.spec.ts:15](../frontend/api/access.spec.ts#L15) | /api/me; /auth/logout; /auth/signup; /api/admin/businesses/:id/{memberships,calendar,employees} | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| Owner cannot read another business through spoofed calendar or HR identifiers | [api/access.spec.ts:37](../frontend/api/access.spec.ts#L37) | /api/me; /auth/logout; /auth/signup; /api/admin/businesses/:id/{memberships,calendar,employees} | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| Business Manager / membership revocation and operational calendar access are forbidden | [api/access.spec.ts:25](../frontend/api/access.spec.ts#L25) | /api/me; /auth/logout; /auth/signup; /api/admin/businesses/:id/{memberships,calendar,employees} | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| public services expose the catalog JSON contract through the Vite proxy | [api/contracts.spec.ts:30](../frontend/api/contracts.spec.ts#L30) | /api/services; /api/availability; /api/admin/appointments | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| availability returns structured slots and representative validation errors | [api/contracts.spec.ts:52](../frontend/api/contracts.spec.ts#L52) | /api/services; /api/availability; /api/admin/appointments | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| anonymous admin appointments are denied without exposing customer data | [api/contracts.spec.ts:84](../frontend/api/contracts.spec.ts#L84) | /api/services; /api/availability; /api/admin/appointments | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| ownership selectors cannot bypass the admin session requirement | [api/contracts.spec.ts:89](../frontend/api/contracts.spec.ts#L89) | /api/services; /api/availability; /api/admin/appointments | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| Owner begins, saves and resumes a private onboarding draft without applying records | [api/onboarding.spec.ts:4](../frontend/api/onboarding.spec.ts#L4) | /api/admin/businesses/:id/onboarding | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| signup metadata rejects absent proof, preserves repeated bound reads and expires safely | [api/signup.spec.ts:3](../frontend/api/signup.spec.ts#L3) | /auth/signup; /auth/signup/business; /api/me; /api/admin/context | Direct HTTP; isolated fixtures | 12/12 local passed; hosted status: feature PR checks |
| signup contracts reject missing proof, CSRF, origin, invalid timezone and conflicting replay | [api/signup.spec.ts:16](../frontend/api/signup.spec.ts#L16) | /auth/signup; /auth/signup/business; /api/me; /api/admin/context | Direct HTTP; isolated fixtures; independent persisted Owner/audit check | 12/12 local passed; hosted status: feature PR checks |
| pending verified identity / successful authorized signup activates only its identity and never issues a normal session | [api/signup.spec.ts:42](../frontend/api/signup.spec.ts#L42) | /auth/signup; /auth/signup/business; /api/me; /api/admin/context | Direct HTTP; isolated fixtures; independent persisted Owner/audit check | 12/12 local passed; hosted status: feature PR checks |

## Hosted defect and repair

The old hosted and local reproduction failed at **Calendar date `.fill()`**, not
at an appointment query or business authorization. The accessible-name substring
`getByLabel('Calendar date')` matched both the date input and the navigation region
`aria-label="Calendar dates"`. Playwright raised a **strict mode violation**.
The smallest correction is `{exact:true}` on that existing date locator. No
application, API, timezone, data, booking or authorization behavior changed.
The focused real-Keycloak journey then passed, including persisted booking checks
and its unrelated-Manager UI branch. No sleeps, retries, weakened assertions or
skips were introduced. The reporter now exports an opaque test ID and sanitized
failure source location, not raw error text/credentials.

## Verification at delivery

- **12/12 API**, **20/20 anonymous browser**, **42/42 real-Keycloak browser**
  passed independently with 0 failures/skips. API also passed with
  `PLAYWRIGHT_BROWSERS_PATH` pointing to a nonexistent browser directory.
- Full auth runner completed its final account/session/signup/HR database verifier
  and cleanup. Per-case booking, crew and completed-draft DB oracles passed.
- Backend precommit: **582 passed**; components: **145 passed**. Lint, build,
  browser/API TypeScript and workflow lint passed.
- CI guard tests **14 passed**; auth configuration tests **14 passed**; existing
  port-safety tests **2 passed**. Nightly aggregation tested with each suite failing
  independently; any failure remains a nonzero aggregate.
- Temporary API and browser canaries each produced **1 failure / exit 1**, with
  separate sanitized reports/network diagnostics and browser screenshot. Zero-test
  probes in both categories also exited 1. Probe files were removed; restored full
  API (12) and anonymous (20) runs passed. No skips/retries masked failures.
- Read-only cleanup checks: no owned API/anonymous catalogs, users, businesses or
  slot leases; no auth test users/sessions/login transactions/owned businesses;
  **0 disposable Keycloak realms**. Test ports 4002/5174 are free. Development
  listeners retain PIDs 55256 (4000) and 67028 (5173).
- At the local QA-3 checkpoint, no commit/push/PR or hosted execution had occurred.
  CI-2 is separately authorized to publish the feature branch for PR verification.
  No development migration or restart is required. Complete scheduled nightly
  execution remains unverified; its constituent suites and orchestration were tested.

## Remaining gaps / next acceptance

- CI-2 publishes the reviewed feature branch/PR; verify all seven mandatory jobs
  and `Magnum / Required` green on its final commit. Local results are not hosted proof.
- Verify enforced branch protection as described in [CI](CI.md). The historical
  red hosted run proves failure propagation, not that red PRs cannot merge.
- Observe a complete scheduled nightly run; local probes and unit checks do not
  establish hosted repeat stability.
- Remaining product/coverage gaps from QA-2: unsupported management screens,
  applying/publishing drafts, broader deep-link/empty/error/browser-engine matrix,
  and serial authenticated fixture debt. Do not count a visit as full coverage.
