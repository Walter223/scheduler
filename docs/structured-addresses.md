# Structured North American addresses (DATA-1A)

## Ownership and storage

| Context | Current behavior |
|---|---|
| Business and signup | No business street-address field. The two website addresses are URL identifiers. Provisioning still creates one operational shop. |
| Operational shops | No active address column or shop-settings write path. The Owner's Setup plan can reference the existing shop by its tenant-checked ID. Saving the plan cannot change the shop. |
| Owner Setup and guide | Schema-v1 location proposals can carry independent `shop_address` and `dispatch_address` objects. The first is a proposed customer destination. The second is private. Both remain inside the authorized plan, its guide proposals and existing revision receipts. |
| Mobile operations | Dispatch source and optional location key still describe the planned starting point. The private base is local to the proposal. Selecting a different starting point neither copies addresses nor resolves a route. Coverage areas remain text. |
| HR | `employments.home_address_details` is optional and belongs to one business and period. Only authorized HR profile and period reads add it. Directory, roster, timeline, scheduling and public projections exclude it. The existing legacy contact projection is unchanged. Rehire starts empty. |
| Public booking, customers and appointments | Booking collects contact and vehicle data. No customer address book, appointment destination, geocoding, verification or publication was added. No booking or HR data supplies a location default. |

Migration `20261214023500_add_structured_home_address_to_employments` adds one nullable
JSONB object with a shape constraint. Apply it before deploying the new employment
schema. There is no backfill. Rolling the application back can leave the column in
place. Dropping it would lose newly saved data. Setup needs no schema migration.

## Manual entry contract

[Phoenix validation](../backend/lib/scheduler_api/address.ex) accepts only string keys
and bounded, nonblank single-line string values. Omit empty optional fields.
`country_code` is required, including on partial proposals. Use `address_line1`
and optional `address_line2` (200 characters each), `city` and `region`
(120 each). Regions accept local names and abbreviations. No geographic match
between a city, subdivision and postal code is asserted.

| Country | Additional fields and postal format |
|---|---|
| US | State or territory. [USPS ZIP or ZIP+4](https://faq.usps.com/articles/Knowledge/ZIP-Code-The-Basics), e.g. `02108` or `02108-1234`. |
| CA | Province or territory. [Canada Post format](https://www.canadapost-postescanada.ca/cpc/en/support/kb/sending/sending-faq/how-to-address-mail-and-parcels.page), e.g. `H2X 1Y4`. Mixed case and omitted space accepted. |
| MX | State or federal entity. Five digits, e.g. `01000`. For this form require `municipality` (municipio or alcaldía), allow optional `district` (colonia), 120 characters each. [Mexican postal addressing manual](https://www.gob.mx/cms/uploads/attachment/file/97468/Manual_de_asignaci_n_de_c_digos_postales_y_estandarizaci_n_de_domicilios_postales.pdf). |

Postal codes stay strings. Mexico-specific keys are rejected for other countries.
All supplied fields must pass validation even on partial saves. Completion and
HR writes require all nonoptional fields. Legacy `address` and `home_address`
remain independent text. No parsing, geocoding, country inference or automatic
promotion takes place. An unchanged legacy-only location keeps its previous
draft completion rules. Once structured entry begins, in-shop requires a shop
address, mobile requires a private base and both requires each independently.
Inactive purposes are retained inside the private plan. A future publication
gate must explicitly validate and project only the approved shop address.
Neither legacy text nor a dispatch base is a public fallback.

## Optional Google Places lookup in Owner Setup

Shop and private dispatch addresses each offer an explicit **Search with Google Maps** action when Phoenix enables lookup. The Owner selects a country first. Opening the search explains that Google receives the typed search text. Selecting a suggestion fills available street components and preserves the manually entered unit. Review and correct the fields, then use the existing draft Save action. Closing search, missing credentials, no result, rate limits and upstream outages all leave the manual fields usable. Employee HR addresses always use manual entry.

The session-authenticated, CSRF-protected Phoenix POST at `/api/admin/businesses/:business_id/onboarding/address-lookup` checks the current Owner permission. Autocomplete restricts results to streets and premises in the chosen country and requests only prediction ID and label. Details requests only address components and attribution information. A signed short-lived selection ties the ID to the business, actor, country and search session. Details with a different country or additional attribution requirements fall back to manual entry. The Google Maps logo is bundled from the official attribution assets. Search and selection are transient. Only the existing allowlisted address fields enter a draft.

### Deployment review before enabling

Google restricts storage of Places content. Its Autocomplete exception concerns a known street address that the end user could accurately have entered and selected for their specific transaction. It does not extend to the prediction list or general POI searches. Confirm whether your applicable agreement covers retained onboarding drafts, history and any subsequent reuse before enabling lookup. Publication and future reuse need a separate review. EEA billing addresses can have different terms. Provide publicly accessible terms and privacy disclosures covering Google, including transfer of private dispatch search text. Leave lookup disabled wherever these conditions are unresolved. [Places policies, address exception and attribution](https://developers.google.com/maps/documentation/places/web-service/policies)

1. In a dedicated Google Cloud project, enable billing and **Places API (New)**. Create a server key restricted to that API and the backend's known public egress IPs. Keep development and production credentials separate. Configure low Google Cloud quotas and billing alerts. Budget alerts alone do not cap charges. Review session pricing, including abandoned searches. [API security](https://developers.google.com/maps/api-security-best-practices) · [Session pricing](https://developers.google.com/maps/documentation/places/web-service/session-pricing)
2. After the retention review, inject `MAGNUM_PLACES_SERVER_KEY` via the Phoenix process's secret environment and set `MAGNUM_PLACES_SETUP_ENABLED=true` at startup. Keep secrets out of Vite, source files, shell history and client logs. Disable request-body, outgoing header and URL-query capture in proxies and APM. Magnum uses POST bodies for user input, suppresses controller parameter logging, sets bounded timeouts and limits lookups to 40 per actor and 400 total per minute per Phoenix node. Use provider quotas or a shared limit when scaling out.
3. For a separately authorized live check, use a disposable Owner and a known street address in each supported country. Confirm suggestions, keyboard selection, preservation of a unit and editable partial results. Save, reload and verify the appropriate shop or dispatch field. Verify HR has no search action. Check provider quota metrics and safe fallback with the feature off. Tests use an in-process fictional provider and require no Google credentials.
4. Autocomplete and Details use a fresh UUID per search session and the same project key; selecting or closing ends the browser session. Keep field masks restricted when extending this feature. [Autocomplete](https://developers.google.com/maps/documentation/places/web-service/place-autocomplete) · [Place Details](https://developers.google.com/maps/documentation/places/web-service/place-details) · [Session tokens](https://developers.google.com/maps/documentation/places/web-service/using-session-tokens)
