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

## Future Google Places boundary

[AddressFields](../frontend/src/components/AddressFields.tsx) is controlled.
Keep the manual path available when lookup is disabled, unavailable, cancelled
or inconclusive. A future adapter can suggest and resolve a user-selected result
outside this component, map permitted components to the [address value](../frontend/src/utils/address.ts),
pass them through `addressFromFields` and let the user review and correct the
result before saving through the same APIs. Keep the unit unless explicitly
replaced. Bind results to the original tenant, location and purpose and discard
late results. Never include provider payloads, IDs, keys, coordinates or session
tokens in address writes. Review provider terms, retention and attribution
before enabling storage. No third-party lookup is enabled or planned for HR.
