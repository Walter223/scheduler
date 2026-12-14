import { useId } from 'react'
import { addressFromFields, addressLimits, countries, postalRules, regionLabel } from '../utils/address'
import type { Address, AddressField, CountryCode } from '../utils/address'
import './address-fields.css'

type Props = {
  legend: string
  hint: string
  value: Address
  onChange: (address: Address) => void
  error: (field: AddressField) => string | undefined
}

export default function AddressFields({ legend, hint, value, onChange, error }: Props) {
  const id = useId()
  const country = value.country_code
  const postal = postalRules[country]
  function changeCountry(next: CountryCode) {
    if ((value.district || value.municipality) && next !== 'MX' &&
      !window.confirm('Changing country clears the Mexico-only district and municipality. Continue?')) return
    onChange(addressFromFields({ ...value, country_code: next }))
  }
  function field(key: AddressField, label: string, optional = false) {
    const fieldId = id + key
    const problem = error(key)
    const isPostal = key === 'postal_code'
    const message = problem || (isPostal ? 'Example • ' + postal.example : undefined)
    return <div className={'address-' + key}>
      <label htmlFor={fieldId}>{label}{optional && ' (optional)'}</label>
      <input id={fieldId} type="text" autoComplete="off" value={value[key] ?? ''}
        inputMode={isPostal && country === 'MX' ? 'numeric' : 'text'}
        maxLength={addressLimits[key]} aria-required={!optional}
        aria-invalid={!!problem} aria-describedby={message ? fieldId + '-message' : undefined}
        onChange={event => onChange(addressFromFields({ ...value, [key]: event.target.value }))} />
      {message && <small id={fieldId + '-message'} role={problem ? 'alert' : undefined}>{message}</small>}
    </div>
  }
  return <fieldset className="address-fields" aria-describedby={id + 'hint'}>
    <legend>{legend}</legend>
    <p id={id + 'hint'}>{hint}</p>
    <div className="address-grid">
      <div className="address-country">
        <label htmlFor={id + 'country'}>Country</label>
        <select id={id + 'country'} value={country} autoComplete="off" aria-required="true"
          onChange={e => changeCountry(e.target.value as CountryCode)}>
          {Object.entries(countries).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </div>
      {field('address_line1', 'Street address')}
      {field('address_line2', 'Unit, suite or floor', true)}
      {country === 'MX' && <>
        {field('district', 'District or colonia', true)}
        {field('municipality', 'Municipality or borough')}
      </>}
      {field('city', 'City or town')}
      {field('region', regionLabel(country))}
      {field('postal_code', postal.label)}
    </div>
  </fieldset>
}
