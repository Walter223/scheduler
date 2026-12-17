# Protected scheduling APIs — 4F-3

Prefix `B=/api/admin/businesses/:business_id`, `S=B/shops/:shop_id`,
`T=S/appointments/:appointment_id/team`. Every route uses current opaque browser
sessions and no-store responses. Writes additionally use the existing session-bound
CSRF, exact Origin/controlled Referer checks and bounded private JSON parser.

| Method/path | Operation / allowed body |
|---|---|
| GET `S/appointments` | Upcoming pending/confirmed shop appointments; existing appointment JSON/meta contract |
| GET `T/candidates` | Appointment-specific eligible Detailer choices; bounded pages, minimal identity/period/assignment/name projection |
| GET `T` | Active team and per-member `is_lead`; cursor pagination does not limit crew size |
| GET `S/shifts` | Authorized shop shift history, including staff display names |
| GET `S/shift-detailers` | Minimal active Detailer assignments with effective dates for the selected shop. Uses the scheduling grant and a shop-bound cursor. |
| GET `S/employees/:employee_id/periods/:period_id/shifts` | Authorized employee-period shift history at this shop |
| GET `B/me/shifts` | Only linked actor's eligible period/assignment shifts |
| GET `B/me/work` | Only linked Detailer's eligible current-period jobs |
| POST `S/shifts` | employee_id, period_id, assignment_id, starts_at, ends_at |
| POST `S/shifts/week` | assignment_id, Monday week date, and 1–7 changed days with their observed active shift IDs |
| POST `S/shifts/:shift_id/cancel` | Empty object |
| POST `S/shifts/:shift_id/reschedule` | starts_at, ends_at |
| POST `T` | Add one member: employee_id, period_id, assignment_id |
| POST `T/:job_id/remove` | Empty object; remove only this member |
| POST `T/:job_id/lead` | Empty object; explicitly designate/transfer lead |
| POST `T/clear-lead` | Empty object; do not remove any member |

Management requires the existing complete same-business/same-shop grant:
`appointments_read`, `schedule_manage` or `jobs_assign` as appropriate. Business
Owners cover their business; Shop Managers only granted shops. Business Managers
and Employees gain no management authority. Own reads use the existing separate
own-shift/assigned-job policy and verified linked employment, not request actor IDs.
Archived tenants, revoked grants and account ineligibility remain fail-closed.

`employee_id` is stable identity; `period_id` is the exact employment row;
`assignment_id` identifies its employment/shop relationship; `job_id` is the team
membership row. Persisted business/shop/period relationships are resolved before
domain calls. Employee-period management reads require a retained assignment at
that shop. A forged path or body never supplies authorization. Internal DTO field
`employment_id` in responses means **period ID**, never stable employee identity.
No contacts, compensation, sessions or audit schemas are added to projections.

Apart from appointments, success responses wrap existing explicit domain DTOs/pages
in `{"data": ...}`. Shift pages retain `shifts`, team/own-work pages `assignments`,
`has_more` and `next_cursor`. UTC timestamps remain ISO strings; shifts retain their
validated timezone. Only public appointment-list projections include their existing
customer/catalog fields, behind appointment-read permission.

Reads accept `limit` 1..100/default 50 and `cursor`; shift reads also accept `from`
and `until` explicit UTC/offset instants. These are domain cursor positions, not
authority or snapshots; SQL business/shop/period filters precede ordering, limit and
projection even when a cursor originated elsewhere. Unknown query/body fields,
client status/ownership overrides and naive shift times are rejected. Appointment
sorting, status/time filters and pagination match the existing admin contract.

Writes delegate to WorkSchedules and JobAssignments, with domain rechecks,
transactions, audits, half-open employee overlap, individual covering shifts and
appointment buffer unchanged. No direct Repo mutation is used by HTTP adapters.
Cancel/reschedule with active jobs returns conflict until explicit unassignment.
Lead transfer is atomic, removal never promotes another member, and duplicate
member requests never replace unrelated members. Legacy single-assignee APIs are
not exposed/reinterpreted; their `:ambiguous_team` safeguard remains intact.

Admin → Staff schedules lists shifts that overlap the selected shop-local date.
The Add shift form uses one date for both times and asks for an unambiguous
time during a daylight-saving transition. Managers can open this view for the
appointment's shop and date from an empty crew picker, then return to the calendar
after saving. Crew eligibility still requires one active shift covering the
appointment and its 30-minute buffer. Adding crew leaves appointment status intact.

The Weekly roster saves one selected Detailer at a time. Each changed day
contains `date`, `expected` (active shift IDs observed for that day), and
`starts_at` / `ends_at` (shop-local ISO timestamps with an explicit UTC
offset, or both null for Off). The server validates the offset against the
shop timezone and applies the entire edit in one transaction. A stale or
blocked day returns its date and leaves the week's shifts unchanged. Exact
retries that already match the saved hours succeed without inserting new
shifts. An empty Off day creates no row. Success includes the active shifts
for each submitted day as committed in the transaction, so the next
autosave can use those exact IDs for stale-write checks.

Valid hours and Off autosave after a short pause. The editor keeps changes
made during a save and writes them afterward. Failed saves keep the local
edits. Retry replays the same batch when the outcome could not be confirmed.
Copy previous week fills empty days before autosave. It preserves existing hours and
edits, and reports split, overnight, assignment and clock-change exceptions.
Untouched shifts are never rewritten. Off can cancel all shifts on an
explicitly edited day, subject to the existing assigned-job guard.
Overnight shifts are displayed and left intact by the weekly editor.

Status codes: 201 for shift/member creation, otherwise 200 success; 401 invalid
session; generic 403 unauthorized/mismatched references; 422 invalid input;
409 domain conflicts (overlap, missing coverage, ineligible assignment/Detailer,
assigned_jobs, closed/duplicate/no-member/no-lead/unchanged states); generic 503
`operation_unavailable` for audit/database failures. Domain errors roll back as
before; raw exceptions, payloads and credentials are not returned/logged.

## Verification and unsupported operations

HTTP tests cover cookie/session and CSRF rejection, role differences, separate and
same-human Owners, cross-shop/tenant spoofing, teams/leads, coverage/overlap,
terminated/management-classified workers, scheduling blockers, period-aware own
reads, pagination/allowlists and audit failure. Independent-connection HTTP races
reuse the owned concurrency fixture to prove simultaneous additions/lead changes
and duplicate conflicts preserve two members and one lead without deadlocks.

Remaining gaps: real Keycloak/browser flows; HTTP own-work reads after explicit
new-period grants beyond effective start (covered at domain level); simultaneous
HTTP shift rescheduling/offboarding/last-Owner combinations. Existing domain
independent-connection race suites remain intact. No test security bypass exists.

No admin appointment creation, customer cancellation/rescheduling, automatic team
reassignment, booking capacity change, frontend or Google Calendar is implemented.
Those require separately designed authorized domain workflows. Public booking,
existing locks/exclusion constraints and historical records remain unchanged.

```sh
mix test test/scheduler_api_web/controllers/scheduling_controller_test.exs test/scheduler_api/job_assignment_concurrency_test.exs test/scheduler_api_web/controllers/admin_appointment_security_test.exs
mix precommit
```

5D-1 adds a separate [bounded calendar read](CALENDAR_API.md) for local day/week
windows, all existing statuses and complete crew metadata. The existing upcoming
appointment endpoint, response shape, booking and staffing workflows are unchanged.

5D-2 adds [Admin crew management](CREW_MANAGEMENT_UI.md), reusing the existing
team mutations and adding only scoped candidate reads and team display names.

### Mobile service destination

`GET /api/admin/businesses/:business_id/appointments/:appointment_id/destination`
returns `data.destination_address` and `data.arrival_instructions` for a single
job. Both values are null for existing and in-shop appointments. The endpoint
requires a live session. Its query allows a current Owner or Shop Manager with
appointment access to that shop, or a Detailer with a live own-work grant and an
active assignment on the pending or confirmed appointment. Unknown and
out-of-scope references return 403. Responses use `Cache-Control: no-store`.
Calendar and work lists keep their existing projections.

The Admin calendar detail panel uses this endpoint. Detailers with a signed-in
Magnum session can open `/work/:businessId/:appointmentId` using the business and
appointment IDs from their assigned-work response.

The internal `Appointments.create_mobile_appointment/4` operation captures a
complete manual structured address and optional arrival instructions of up to
500 characters at creation. A trusted caller must establish mobile eligibility
before using it. The write uses the existing catalog, slot and overlap checks.
The snapshot belongs to the appointment and has no saved-address reference.
Guest booking remains in-shop and rejects mobile destination fields. This
operation does not supply public mobile availability or travel-aware scheduling.

### Guest mobile service requests

The public checkout continues to resolve Magnum's existing default public shop.
A trusted operator can enable mobile requests for that shop by setting its
`mobile_request_policy` to `{"prices":[123],"US":["02108"]}` with eligible service
price IDs and explicit five-digit ZIP codes. Existing shops default to a null
policy. No configuration endpoint is exposed. ZIP+4 is checked against its
five-digit base. This is an initial US-only coverage policy.

`GET /api/mobile-service-offers` returns eligible price IDs.
`POST /api/mobile-service-requests` saves contact, vehicle and a structured
destination with optional arrival instructions. The receipt only acknowledges
submission. The request neither creates an appointment nor reserves a slot.
The shop contacts the guest to confirm service and arrange timing.

Owners and Shop Managers can review requests in the calendar workspace.
`GET /api/admin/businesses/:business_id/mobile-service-requests` bounds results
to 50 rows per page, accepts a `before` cursor, and applies the current persisted
appointment management grant and shop scope before projection.
