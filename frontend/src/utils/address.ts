export const countries = { US: 'United States', CA: 'Canada', MX: 'Mexico' }
export type CountryCode = keyof typeof countries
export const addressLimits = {
  address_line1: 200, address_line2: 200, city: 120, region: 120,
  district: 120, municipality: 120, postal_code: 10,
}
export type AddressField = keyof typeof addressLimits
export type Address = { country_code: CountryCode } & Partial<Record<AddressField, string>>
export type AddressErrors = Partial<Record<AddressField, string>>

export const postalRules = {
  US: { label: 'ZIP code', example: '02108 or 02108-1234', pattern: /^[0-9]{5}(-[0-9]{4})?$/ },
  CA: { label: 'Postal code', example: 'H2X 1Y4', pattern: /^[ABCEGHJ-NPRSTVXY][0-9][ABCEGHJ-NPRSTV-Z] ?[0-9][ABCEGHJ-NPRSTV-Z][0-9]$/i },
  MX: { label: 'Postal code', example: '01000', pattern: /^[0-9]{5}$/ },
}

export function regionLabel(country: CountryCode) {
  return country === 'CA' ? 'Province or territory' : country === 'MX' ? 'State or federal entity' : 'State or territory'
}

// Manual edits and future explicitly accepted suggestions share this allowlist.
// Never copy provider metadata or fields from a different address purpose.
export function addressFromFields(fields: Address): Address {
  const address: Address = { country_code: fields.country_code }
  for (const key of Object.keys(addressLimits) as AddressField[]) {
    if (fields.country_code !== 'MX' && (key === 'district' || key === 'municipality')) continue
    const value = fields[key]
    if (typeof value === 'string' && value !== '') address[key] = value
  }
  return address
}

export function addressErrors(address: Address, complete: boolean): AddressErrors {
  const errors: AddressErrors = {}
  const country = address.country_code
  const postal = postalRules[country]
  if (complete) {
    if (!address.address_line1) errors.address_line1 = 'Enter the street address.'
    if (!address.city) errors.city = 'Enter the city or town.'
    if (!address.region) errors.region = 'Enter the ' + regionLabel(country).toLowerCase() + '.'
    if (country === 'MX' && !address.municipality) errors.municipality = 'Enter the municipality or borough.'
  }
  if ((complete || address.postal_code) && !postal.pattern.test(address.postal_code ?? '')) {
    errors.postal_code = 'Enter a valid ' + postal.label + ', e.g. ' + postal.example + '.'
  }
  for (const field of Object.keys(addressLimits) as AddressField[]) {
    const value = address[field]
    if (value === undefined) continue
    if (!value.trim() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)) errors[field] = 'Use one line of text.'
    else if (Array.from(value).length > addressLimits[field]) errors[field] = 'Please shorten this field.'
  }
  return errors
}

export function formatAddress(address: Address) {
  const { address_line1, address_line2, district, municipality, city, region, postal_code, country_code } = address
  return [address_line1, address_line2, district, municipality, city, region, postal_code, countries[country_code]].filter(Boolean).join(', ')
}

export function isAddress(value: unknown): value is Address {
  if (!value || typeof value !== 'object' || !('country_code' in value)) return false
  if (typeof value.country_code !== 'string' || !Object.hasOwn(countries, value.country_code)) return false
  if (!Object.values(value).every(field => typeof field === 'string')) return false
  const address = value as Address
  return Object.keys(addressFromFields(address)).length === Object.keys(address).length &&
    !Object.keys(addressErrors(address, true)).length
}
