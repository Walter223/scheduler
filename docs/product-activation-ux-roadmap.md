# Magnum: UX, activation, addresses and full-business QA

Repository audit on 2026-12-11, updated for UX-E.1 on 2026-12-12.
This proposal tracks the implemented signup and **draft-only** setup experience. No publication, address schema, add-on or permission change
is approved or implemented by this document. Source implementation takes precedence
over older milestone documentation and roadmap statements.

## Findings and current capability

| Area | Evidence / implemented | Missing dependency or UX risk |
|---|---|---|
| Identity and signup | `/platform` → `/signup`; signup-purpose Keycloak registration/login, verified browser-bound proof, atomic business/first-shop/membership/Owner creation; named success, then ordinary login. [Signup](../frontend/SIGNUP.md), [Provisioning](../backend/BUSINESS_PROVISIONING.md). | Signup establishes ownership, not a configured/published booking business. Email verification needs working SMTP/Mailpit. Existing Owners may create independent businesses. |
| Setup | `/setup/:businessId`, shared progress/navigation, explicit Save, refresh/resume, revision/UUID receipts, metadata audits, Owner-only authorization. [Workflow](../backend/lib/scheduler_api/business_onboarding.ex). | `completed` is terminal **draft review**, always `published=false`. No apply or publish endpoint. Field guidance supplements coarse server errors. Beginning Setup and provisioning remain separate operations. |
| Locations | Stable proposed location keys, first-shop ID reference, timezone, plain-text address, in-shop/mobile/both, inherited defaults and mobile planning. | Operational [Shop](../backend/lib/scheduler_api/organizations/shop.ex) has no address, hours or mobile configuration. Draft service areas are text, not geographic coverage. |
| Services and vehicles | Business-owned `services` and `vehicle_sizes`; shop-owned `service_prices` with exact cents and **per-vehicle** positive duration. Tenant composite FKs/unique indexes. [Catalog](../backend/lib/scheduler_api/catalog.ex). | Several mutation helpers implicitly use the default tenant; they are not a secure general catalog administration/application API. No add-on relationships, publication/version or offering-status model. |
| Service drafts | Custom categories, names/descriptions, positive USD prices, one shared duration with shop overrides, delivery modes and stable references. [Validator](../backend/lib/scheduler_api/business_onboarding/catalog_validation.ex). | Draft cannot set duration per vehicle category. Bounds are 100 services, 20 categories, 20 locations and 64 KB requests—not unlimited. Cards disclose overrides separately. Incomplete service rows cannot be persisted as valid drafts; an empty service list may be deferred but cannot pass Services. |
| Booking | Default Magnum shop catalog → availability → appointment; price/duration snapshots, locks, exclusion constraints, 30-minute buffer. [Availability](../backend/lib/scheduler_api/appointments/availability.ex). | Public controllers have no tenant-specific booking resolver. Availability still uses Denver, 09:00–18:00, Sunday closure, 30-minute slots, 90-day horizon. A shop timezone alone does not change those policies. |
| Customers/addresses | Appointment stores customer contact and vehicle text directly; price/duration snapshots retain booking economics. [Appointment](../backend/lib/scheduler_api/appointments/appointment.ex). | No customer entity, customer-address table, service-address snapshot or autocomplete provider. Employment home address is private HR data and must not become a customer-address source. Current appointment labels depend on referenced catalog data; review label snapshots before catalog publishing/renaming. |
| HR and staffing | Active/former directory, retained employment periods, nullable user links, classification history, compensation, multi-shop assignments, audited offboarding/rehire. | Proposed Setup staff create no employment/invitation/grant. Account linking is explicit; never infer it from email. Preserve current-period self-service privacy. |
| Operations | Dashboard, list/day/week calendar and crew/Lead controls; individual covering shifts including buffer, employee-overlap constraints, audited writes. | Staff schedules, compensation, access and business settings remain frontend placeholders despite protected APIs. Shop Managers have assigned-shop operational/roster scope; Business Managers do not implicitly gain scheduling access. |
| Employee | Protected own-work/shift/pay APIs for eligible verified linked identities and current periods. | No dedicated employee mobile route/workspace. Current `/admin` does not grant employees management navigation. |
| Guide/branding | Deterministic structured proposals, explicit approval into drafts; three branding previews. | No LLM, live assets, invitations, application engine, publication or mobile travel-aware booking. Approval does not execute operational changes. |
| Development | Pinned mise runtimes; guarded backend launcher/schema/backup checks; Vite and app PostgreSQL run separately. Root `compose.yaml` owns local auth DB, Keycloak and loopback Mailpit. Isolated tests use 4002/5174 and separate DB partitions/realms. | DEV-1 starts local services with one command after prerequisites. Application PostgreSQL remains separate. Imported realm defaults do not necessarily update persisted realm settings. Never reset volumes as repair. Readiness must distinguish local reality from disposable acceptance. |
| Tests/CI | Separate component, backend, direct API, anonymous browser and real-Keycloak suites; seven prerequisites feed fail-closed `Magnum / Required`. [Inventory](E2E_ROUTE_INVENTORY.md), [CI](CI.md). | One journey covers registration through saved review. Booking and crews have separate coverage. There is **no complete new-tenant publication-to-booking journey**. HTTP coverage is not browser coverage. |

P0: the activation/public booking gap blocks the full SaaS promise. P1: form density,
technical offering controls, generic validation, missing shop settings/address/shift
and employee screens. P2: wording and visual consistency. README and the older SaaS
roadmap contained stale claims that signup was unimplemented; this checkpoint
supersedes those claims without relabeling drafts as live features.

## UX-E checkpoint

The earlier signup and Setup layouts repeated instructions and gave weak guidance
between ownership and planning. The initial checkpoint marked Business complete
while asking the Owner to visit Business next. On narrow screens the full guide
and permission controls pushed everyday tasks down the page.

The [signup flow](../frontend/SIGNUP.md) now separates account choice, company
details and confirmation. The named receipt explains the ordinary sign-in handoff.
The [Owner workspace](../frontend/SETUP_WORKSPACE.md) distinguishes the selected
editor from the saved checkpoint and initially asks for first-shop confirmation.
Advanced responsibilities and guidance expand on request. Review links to each
editor, distinguishes unsaved changes and explains the terminal read-only plan.

A disposable Keycloak registration now continues through Mailpit verification,
ordinary login, saved services, exit, resume, reload and both review confirmations.
The independent database check covers one shop, one membership and Owner grant,
exact proposed values, revision events and absence of operational rows. The same
Owner is denied another fixture tenant's Setup URL and protected draft endpoint.
This closes the draft journey only. DATA-1 and SaaS-8 still require design review.

## UX-E.1 readiness findings

Signup and Setup now open the full server timezone list even with a prefilled
selection. Setup checks effective locations before assigning a person, preserves
stable keys through renames and protects dependent prices on category removal.
See [Setup behavior and evidence](../frontend/SETUP_WORKSPACE.md#ux-e1-refinements).
The registration test checks a New York operational shop against a Phoenix
proposal for that same ID and a separate Los Angeles proposal. These are three
different timezone settings and only one live shop.

### DATA-1 decisions to review

The same draft address field currently changes meaning between a storefront and
a mobile base. A combined location has only one field. Dispatch can point to a
different draft key, and free-text service areas have no distance or boundary
semantics. Do not infer permission to publish a home dispatch address from a mode
switch. Keep any existing free text for Owner review, without guessing countries,
coordinates or missing fields.

- Start with a reusable, country-aware manual address form. Distinguish public
  shop directions, private dispatch and customer-owned destinations in Phoenix.
  Decide launch countries, whether a dispatch base can also be public, access to
  unit/gate notes, and separate retention periods for search, saved addresses,
  receipts and booking history. Exclude employee home addresses entirely.
- Snapshot the approved service destination under the appointment's tenant at
  booking. A later edit or archive cannot rewrite it. For in-shop appointments
  decide whether historical directions are required. A customer address book
  need not block a first in-shop launch.
- Keep suggestion lookup optional behind the adapter above. On timeout, no
  match, rate limit or rejected suggestion, retain typed fields, allow correction
  and use the same server validation. Never assume confirmation grants storage
  rights to returned data. [Google Places policies](https://developers.google.com/maps/documentation/places/web-service/policies)
  restrict caching and require attribution, with a place-ID storage exception.
  [Mapbox Search Box](https://docs.mapbox.com/api/search/search-box/) returns
  temporary-use results. [Mapbox Geocoding](https://docs.mapbox.com/api/search/geocoding/)
  has a separate permanent-storage option subject to account eligibility.
  Before selecting a provider, test launch-country coverage, attribution, cost
  and retention rights for every stored field, including coordinates.

### Scheduling dependencies found in code

- [Availability](../backend/lib/scheduler_api/appointments/availability.ex)
  scopes rows by shop but constructs Denver dates and 09:00–18:00 boundaries,
  generates offsets 0 through 510 by 30, and reconstructs wall labels from 09:00.
  Sunday is closed. Day 90 is inclusive. Start must be in the future and the
  service plus buffer must fit by closing. Changing only the database timezone
  would leave these calculations inconsistent.
- [BookingPage](../frontend/src/pages/BookingPage.tsx) computes today, submission
  instants and confirmation in Denver. The [legacy appointment list](../backend/lib/scheduler_api_web/controllers/appointment_json.ex)
  reports Denver metadata. Calendar and dashboard already test shop-local days.
  Offboarding calls the availability converter, while authorization, the
  employment directory and compensation use Denver calendar dates separately.
  Decide the business employment calendar independently before moving shared
  date helpers. Do not silently change eligibility at midnight.
- Keep the 30-minute buffer fixed for launch. It appears in availability SQL,
  crew candidates, assignments and the [database exclusion](../backend/priv/repo/migrations/20261027025608_scope_appointment_overlap_to_shop.exs).
  Changing only one layer would disagree with shift coverage or stored history.
- Proposed Phoenix policy inputs are the resolved shop, effective weekly hours,
  closure exceptions, timezone, horizon, step, buffer, duration and trusted clock.
  Return UTC slot instants plus shop zone and unambiguous local labels. Skip
  nonexistent local times and distinguish repeated ones by offset. Recompute
  under the existing shop lock in [appointment creation](../backend/lib/scheduler_api/appointments.ex).
  Extend [availability tests](../backend/test/scheduler_api/availability_test.exs)
  for Phoenix versus Denver DST, New York midnight, both fall-back instants,
  opening/closing inclusion and day 90/91. Compare search, booking, crew
  coverage and calendar display against the same fixtures.

### Suggested launch order for review

1. **Decide the minimum.** One active shop with an approved public address,
   shop timezone and hours, contact/branding, and at least one explicitly
   selected, bookable in-shop offering with positive price and duration that
   fits an open window. A completed draft can contain only planned or mobile
   services, so successful review alone cannot qualify. Allow a solo operator.
   Decide whether unsupported parts block publication or require explicit
   exclusion at review. No implicit activation of planned offerings.
2. **Build manual shop capture and shared scheduling policy** before accepting
   public bookings. Defer provider autocomplete, saved customer addresses, mobile
   travel, invitations, add-ons and per-vehicle duration editing unless approved
   as launch requirements.
3. **Validate and apply a specific reviewed version.** The current schema has
   one draft per business, unique revision events and actor-scoped edit receipts.
   Keep an immutable reviewed snapshot and separate publication history, including
   superseded versions, applied key mappings and an active version pointer. A
   later edit needs a new review. Decide retention of private proposal fields.
   In one business-first transaction lock members, recheck session and Owner,
   compare completed revision and shop ownership, lock shop schedules in stable
   order before catalog rows, and validate against current constraints. Record
   audit, receipt and resulting IDs with the application. Serialize by business
   and reviewed version even across different request IDs. Same authorized
   request returns the recorded result, changed payload conflicts, and an
   audit or pricing error rolls back everything.
4. **Map tenant data explicitly.** Service and vehicle creation still choose
   the default business. Add scoped writes and deterministic positive vehicle
   ordering. Reuse the shop-scoped price changeset, composite foreign keys and
   unique shop/service/size index. For each offered category choose shop-specific
   cents or shared cents and the shop duration or shared service duration.
   Copy that duration to each vehicle row. Never change amounts or durations
   on historical appointments. Decide how to snapshot service/vehicle labels
   before renames because current list projections join live names.
5. **Expose only published versions.** The three public controllers call
   default wrappers resolving `magnum-detailing/default`. Replace those calls
   on future tenant routes with one fail-closed published business/shop resolver.
   Pass its shop to `Catalog.list_services_with_prices/1`, `Availability.get_for_shop/4`
   and `Appointments.create_appointment/2`. Enforce the active offering and version
   on all three, including under lock at submission. Unknown, archived or
   unpublished URLs must never fall through to the legacy route.
6. **Prove isolation through the entire lifecycle.** Extend the isolated
   [registration oracle](../backend/scripts/qa_e2e.exs) with reusable tenant
   sentinels, same shop slug in two tenants, distinct zones and an unpublished
   control. Keep today's no-live-rows check before publishing. Future assertions
   cover duplicate/racing publication, audit rollback, stale slots after an
   update and booking-to-crew history. Only the draft portion works today.

## Cohesive desktop and mobile experiences

1. **New Owner:** Platform → Create a business → Create account / Already have an
   account → verified Keycloak handoff → business + first location → named success
   → ordinary sign-in → Resume Setup. Explain why verification is needed; never
   collect passwords in React. Keep success until acknowledged, preserve safe
   form inputs on rejection, and distinguish expired verification from first visit.
2. **Setup wizard:** Your business → Locations → Your team → Services & pricing →
   Branding → Review & finish. Keep the persisted order until Phoenix supports a
   different transition sequence. A solo Owner can continue without a team. Empty
   services can be saved for later. Required branding fields and at least one
   service must pass server validation before completing the plan.
3. **Services:** one compact card per offering, named summary, duration and vehicle
   prices; Add service opens/focuses a new card. Show essentials first; disclose
   location/mode/status and per-shop overrides when needed. One expanded editor
   avoids hundreds of full forms. Keep Remove explicit and draft-only. Use exact
   cents, inline required/amount guidance, clear Save/Unsaved/Saved/Conflict states.
   Desktop may use two-column fields; mobile stacks everything without side-scroll.
   Support long names, keyboard focus after add/edit/remove and readable errors.
4. **Vehicle prices/duration:** name categories in the business's language. Today
   one draft duration applies across categories, with shop overrides. Later expose
   an optional per-category time override only after the draft/API contract is
   reviewed; never imply price changes automatically alter duration.
5. **Optional extras (future):** select a base service, then eligible optional extras
   showing additional price and **“Adds no booking time”** or **“Adds N minutes.”**
   Default no extras selected. Show the server-calculated total and occupied time;
   no frontend arithmetic may establish available capacity.
6. **Addresses (future):** Enter address → suggestions → explicit selection → editable
   structured address with unit/access notes and confirmation. Always offer Enter
   manually; support keyboard listbox navigation, no forced selection or map use.
   Provider failure must not lose input. Separate physical shop, dispatch origin,
   customer's saved address and this appointment's service destination. Ask for a
   service destination only when the supported service mode requires it.
7. **Review/Publish (future):** show draft-versus-applied differences, exact shops,
   catalog, unresolved blockers and public preview. Explicit Owner confirmation
   applies approved configuration and returns a publication receipt/booking link.
   Persist real accepted/applied/failed status, never simulated build timers. Saving,
   reviewing, applying and publishing must have distinct labels. Draft review can
   finish today; there must be no enabled Publish button until SaaS-8 exists.
8. **Shop Manager:** assigned-shop selector → Today → staffing-needed queue →
   appointment detail/team/Lead → staff schedule. Reuse existing calendar/crew
   operations and add shift UI separately; retain explicit unassignment blockers.
   No business-wide HR history, role management or management compensation.
9. **Employee mobile:** My day → own shift/location → assigned jobs, local times,
   crew/Lead and only approved customer/job fields. Clear empty/off-duty states,
   stale-access recovery and accessible compact controls. No invented clock-in,
   job completion or navigation workflow without domain support. No historical
   period data after rehire or background caching of private jobs.

Shared patterns: reuse Admin tokens, wizard shell, FieldHelp, native semantic
controls and scoped request cancellation. Do not duplicate editor draft state or
store private responses/tokens in browser storage. Current explicit Save remains;
future autosave must reuse revision/receipt handling and freeze identical uncertain
retries. Do not discard unsaved edits on ordinary authorized window focus.

## Proposed domain design — review before migrations

| Concern | Smallest safe direction | Constraints / unresolved decisions |
|---|---|---|
| Base catalog | Reuse services, vehicle_sizes and shop service_prices; add authorized tenant-explicit application functions instead of invoking default-tenant helpers. Map draft keys to persisted IDs. | Define catalog retirement/version behavior and active offering scope without deleting booked services or prices. Preserve positive base duration, exact cents, shop ownership and appointment snapshots. |
| Extras | Separate business-owned add-ons, base-service eligibility links and shop/category add-on offerings; appointment line-item snapshots retain selected extra name, price and additional time. | Composite tenant/shop FKs; unique eligible links; nonnegative **additional** minutes, positive aggregate base booking duration. Decide free extras, quantities, mutually exclusive extras, tax/currency and pricing caps. Do not insert zero-duration rows into existing service_prices or appointments. |
| Time | Server computes base vehicle/shop duration + sum of eligible extra added minutes, then the existing booking buffer **once**. | Snapshot composition and totals atomically; availability, booking, rescheduling and crew shift coverage must share one calculation/lock contract. Travel time is a separate future resource policy, never a zero-minute add-on workaround. |
| Customer identity | Add business-owned customers if CRM/address reuse is approved; optional customer_id on old/new appointments, retaining existing contact snapshots. | No cross-business deduplication, automatic email account linking or mandatory backfill of historic people. Decide explicit matching/consent, duplicate merge and retention policy first. |
| Customer addresses | customer_addresses(id,business_id,customer_id,label,address fields,country_code,optional coordinates,verification provenance,timestamps,archived_at). | Composite (customer_id,business_id) FK and suitable business/customer indexes; no cascading history deletion. Country-dependent required fields, unit/access notes, coordinate ranges and visibility require review. Do not assume global postal-code rules or US-only addresses. |
| Shop addresses | Business/shop-owned address/configuration record, distinct from customer and HR addresses. | Physical versus dispatch-only privacy, operating hours/timezone, address purpose and external publication projection must be explicit. Validate effective configuration before enabling booking. |
| Booking destination | Immutable appointment-owned structured service-address snapshot, with optional original saved-address reference. | Editing/archiving a saved address must not rewrite a historical appointment. Snapshot customer-approved text; reference lookup must match appointment business/customer. No provider identity/token in public responses. |
| Autocomplete | Provider adapter with suggest/resolve operations, normalized address DTO, manual fallback, bounded queries, debounce/abort and rate limits. | Provider selection/licensing/retention is **undecided**. Keep server keys secret, allowlist provider hosts, avoid arbitrary URL fetching, minimize query logging/PII, and never treat a suggestion as proof of serviceability or tenant authority. Mock provider contracts in PR tests; sandbox provider checks nightly only if approved. |
| Publication | Separate versioned configuration/application receipt and publication state; active/archived tenant status is not publication. Bind idempotency to business, actor, expected draft revision, payload and resulting IDs. | In business-first transaction recheck live Owner/session and draft validity, lock dependent rows in existing order, reconcile first-shop ID, map new keys uniquely, apply supported catalog/config and write audits/receipt atomically. Same retry returns receipt; changed request conflicts. Audit failure rolls back all database effects. |

SaaS-8 should initially publish only supported in-shop configurations. Resolve
`/book/:business_slug/:shop_slug` to persisted active **published** scope before
catalog/availability/creation; foreign prices and unknown/unpublished shops must
fail, never fall back to Magnum. Preserve existing public routes as explicit
compatibility routes. Unify real shop hours/timezone rules across availability and
creation before publishing other timezones. A publication snapshot must support
reviewed completed drafts without mutating old receipts; later edits need a new
configuration revision, not rewriting an already applied version. Keep invitation,
mail, assets and other external effects outside database transactions via a future
idempotent outbox where needed. Proposed staff never becomes grants by mass assignment.

Candidate names/fields for schema review: `add_ons`, `service_add_on_eligibilities`,
shop/category `add_on_prices`, and immutable `appointment_add_on_snapshots` (quantity,
name, unit/total cents, additional minutes and optional retained source ID).
Address fields should be explicit: address_line1/address_line2, locality,
administrative_area, postal_code, country_code, optional latitude/longitude and
bounded provenance/verification time. `appointment_address_snapshots` needs unique
appointment/purpose and tenant-consistent appointment ownership; its text remains
independent of the optional saved-address reference. These are proposals, not an
approved migration or a reason to backfill/link historical customer emails.

## Versioned fixtures and independent acceptance

Plan `detailing_business_v1` as a deterministic **test-only** builder, reusing
Accounts/Organizations/HR/Scheduling fixtures and the existing guarded auth runner.
Give every run a positive ownership marker and stable logical keys; derive dates
from an injected clock/shop timezone, not fixed calendar dates. Version semantics
when changing domain behavior rather than silently modifying expected totals.

Include tenants A/B with separate Owners plus one mixed-role/multi-business actor;
two shops (Denver and a UTC-crossover/DST case); custom services/descriptions and
2–3 vehicle categories with exact price/duration expectations; shared/local overrides;
active Detailers, a Shop Manager, a former/rehired employee with distinct periods,
multi-shop assignments, covering shifts, retained past jobs, zero/multiple crew and
an optional Lead. Include canceled and unstaffed appointments. Future fixture
versions add extras (0/+minutes) and customer/shop addresses only after those domains
exist; invalid drafts belong in validation cases, not invalid live database rows.
Address cases include missing unit, long/international text, invalid country-specific
fields, provider timeout and manual entry. No real email, person, payment or route.

| Layer | Required assertions / execution |
|---|---|
| Components | Add/edit/remove cards, stable keys, exact money, all field errors, category/reference repair, locked/pending/conflict states, save/resume/context clearing, keyboard/mobile; no mocks claimed as OIDC. Required PR. |
| Backend | Tenant and classification/period integrity, effective duration, overlap/buffers, snapshots, audits and rollback; independent-connection publish/booking/idempotency races when implemented. Required PR. |
| Direct API | Real isolated sessions, CSRF/origin, Owner/Manager/Shop Manager/Employee scope, bounded inputs/cursors, field exclusions, revisions/receipts and archived/unpublished denial. Never require browser execution order. Required PR. |
| Browser | Real UI and real Keycloak verification; visible named success, ordinary login, cards, saved reload, context switching, customer booking and crew behavior; independent DB oracles. Existing supported cases remain required PR; broader DST/provider/large-catalog permutations nightly. |

Future golden path: new disposable identity → verified creation **implemented** →
first-shop/location and services/pricing drafts **implemented** → apply/publish
**blocked: SaaS-8** → new tenant public booking **blocked: tenant resolver + real
shop scheduling policy** → explicit staff account linking/access, shop assignment
and covering shift **domain/APIs exist; invitation and shift UI incomplete** →
crew assignment **implemented** → Admin calendar **implemented** / employee mobile
verification **blocked: EMP-1** → independent DB assertions for tenant counts,
receipts/audits, snapshots, totals, retained history and unrelated tenant sentinels.
Never bridge missing publication with direct Repo fixture writes and call it full E2E.

Keep 2 anonymous workers, existing real-auth isolation and all seven PR prerequisites.
No optional fixture skips, broad retries or weakening the required gate. Fixtures
clean only positively owned isolated data; retained-history deletion restrictions
remain in product behavior. Real test realms/partitions are never development seeds.

## Ordered milestones and proposed commits

| Order / milestone | Dependencies and affected areas | Acceptance and proposed commit |
|---|---|---|
| 1 DEV-1 — local commands implemented | Existing launcher/preflight/backup, compose auth stack, mise, app DB and frontend scripts. Document opt-in first initialization separately from daily startup; no automatic dev migrations/resets. | Cold disposable setup + existing-volume restart/readiness/port-conflict tests, SMTP and registration parity. `chore(dev): add safe Magnum lifecycle shell commands` |
| 2 UX-D — cards implemented | Existing CatalogEditor and protected draft API; no new schema. Repeatable compact cards, essentials, advanced disclosure, focus, inline guidance and save/resume. | Component, unchanged catalog/backend HTTP contracts, isolated real-auth card save/reload and narrow layouts; public booking regression. `feat(onboarding): simplify service creation with repeatable cards` |
| 3 UX-E — implemented locally | Uses UX-D, the existing signup proof and Owner draft transitions. No schema or API change. | New/existing Owner, verification recovery, wizard/back/resume/conflicts, no duplicate first shop and no false publication. `feat(onboarding): redesign signup and business setup experience` |
| 4 DATA-1 | Reviewed customer/shop/address/snapshot model and provider/privacy decision; additive migrations reviewed separately. | Tenant FKs, historical immutability, invalid/international addresses, provider failures, manual/keyboard/mobile flow. `feat(addresses): add tenant-owned addresses and booking snapshots` then `feat(addresses): add autocomplete with manual fallback` |
| 5 SaaS-8 | UX-E, tenant-explicit catalog/config writes, safe shop hours/timezone policy, public tenant resolver, reviewed publication model; DATA-1 where destination required. Split apply, routing and publish gate into reviewable slices. | Atomic audit rollback, same/different-key retries, concurrent publish, changed drafts, unpublished/cross-tenant booking denial, no history rewrites. `feat(onboarding): apply reviewed configuration transactionally` then `feat(booking): resolve published tenant shops` |
| 6 OPS-1 | Existing calendar/crew/shift APIs, capabilities and applied shop settings. New schedule UI, daily staffing queue; no implicit Business Manager scheduling. | Assigned-shop versus foreign-shop denial, shifts/coverage/buffers, multi-crew/Lead conflicts, mobile and live revocation. `feat(operations): add assigned-shop daily scheduling workspace` |
| 7 EMP-1 | Explicit linked eligible current employment, existing own APIs; reviewed minimal customer/job projection. No implicit invitations or role restoration. | Mobile own-day/work, period isolation after rehire, privacy, revocation and no management controls. `feat(employee): add current-period mobile work workspace` |
| 8 QA-6 | Versioned supported-domain fixtures; SaaS-8/OPS-1/EMP-1 for the entire golden path. Can begin fixture consolidation earlier. | Independent API/browser suites, real-Keycloak + DB oracle, owned cleanup, concurrent/DST/address variants, PR/nightly cost measured. `test(e2e): cover a versioned full-business lifecycle` |
| 9 AI-1 | Stable manual workflows/validators, explicit approved-action schema, versioning and QA-6 safety evidence. Existing deterministic guide remains honest. | Untrusted proposals, Owner approval, stale revisions, no autonomous grants/live writes, provider outage and bounded privacy/retention tests. `feat(onboarding): propose validated setup changes through the concierge` |

Separate catalog/add-on review should precede any optional-extra UI or booking
calculation changes; recommended `feat(catalog): model optional extras with explicit
added time` only after schema/price/tax/quantity policy approval. A full publishable
mobile business is a further milestone, not an implication of selecting Mobile.

Open decisions: first publish minimums/branding defaults, completed-draft revisioning,
catalog retirement and per-category draft durations, practical catalog limits and
partial drafts/pagination, add-on stacking/price policy, address provider/countries/
retention/serviceability, staff invitation/explicit linking, and employee job/contact
projection. No schema migration should be generated before those designs are reviewed.

## First-slice implementation and verification

Implemented only the existing draft editor: compact cards, explicit Add/Edit/Remove,
stable service keys, name focus management, associated required/price/duration
guidance, vehicle prices and progressive disclosure of existing offering/shop
overrides. Parent save/revision/retry/authorization behavior and backend validators
are unchanged. Optional generic suggestion remains editable draft text. Native
disabled fieldsets preserve pending/conflict/completed locks. No new dependency,
backend/API, schema, scheduling rule or live service application was introduced.

Actual local results for this slice:

| Check | Executed result |
|---|---|
| Full components, including Admin/focus/HR/calendar/signup | 148 passed across 18 files; 3 new card/validation/bounds cases |
| Frontend lint, production build, E2E TypeScript | Passed |
| Backend `onboarding_catalog_test.exs` + onboarding controller tests | 9 passed on `scheduler_api_test`; includes exact prices/positive durations, retry/revision, nonpublication, auth/tenant boundaries |
| Independent direct API suite | 12 passed |
| Anonymous browser/booking regression | 20 passed with existing two-worker runner |
| Real-Keycloak catalog + complete wizard specs | 2 passed, 1 worker; actual Owner login, two services, add/remove/edit/focus, field rejection, shop overrides, save/reload, window-focus preservation, draft review/finish and existing DB nonapplication oracle |
| Diff and local documentation links | Passed |

Real-auth runs used owned disposable realms/identities/fixtures and separate test
partitions at 4002/5174. Preflight found free ports and existing auth containers
requiring no recreation. Runner cleanup passed and ports were released. The
focused two-spec run does **not** replace the full 42-case authentication suite or
its unfiltered final fixture-outcome verifier; those were not rerun for this slice.
No owner's personal account/session or development tenant was used.

Actual screenshot archive (all fictional fixture content):

`/Users/TravisBigelow/projects/Magnum-Screenshots/7a-5a-catalog/2026-12-12T01-53-44.128Z-32aab0dc/`

- `services-1440.png`, `services-1024.png`, `services-768.png`,
  `services-390.png`, `services-320.png`: cards/editor and existing advanced options.
- `validation.png`: rejected missing category price; `review-1440.png` and
  `review-320.png`: saved proposals and explicit nonpublication.

Desktop and 390/320 captures were visually inspected; all five widths passed real
browser document-overflow assertions. Compact actions wrap; closed cards retain
summaries. Expanded override editing and existing wizard/guide text remain vertically
long on mobile. The accessible Edit/Remove names were corrected after a component
test caught missing word separation; selectors/assertions were not weakened.
Original captures remain in `/private/tmp/magnum-catalog-onboarding/`; the standard
optional archive reporter copied the eight intentional PNGs to the directory above.

No development records, migrations, user-owned processes, CI gates, commits, pushes
or merges were changed/performed. Recommended initial commit remains
`feat(onboarding): simplify service creation with repeatable cards`.
