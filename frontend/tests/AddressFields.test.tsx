import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import AddressFields from '../src/components/AddressFields'
import { addressErrors, addressFromFields, formatAddress, isAddress } from '../src/utils/address'
import type { Address } from '../src/utils/address'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const mx: Address = { country_code: 'MX', city: 'México', region: 'CDMX', postal_code: '01000', address_line1: 'Calle Año Nuevo 4', district: 'San Ángel', municipality: 'Álvaro Obregón' }

test('only supported fields survive manual entry or a future accepted suggestion', () => {
  const extra = { ...mx, providerId: 'opaque', business_id: 2 }
  expect(addressFromFields(extra)).toEqual(mx)
  expect(isAddress(extra)).toBe(false)
  expect(isAddress(mx)).toBe(true)
  expect(formatAddress(mx)).toBe('Calle Año Nuevo 4, San Ángel, Álvaro Obregón, México, CDMX, 01000, Mexico')
  expect(addressErrors({ ...mx, municipality: undefined }, true)).toHaveProperty('municipality')
  expect(addressErrors({ country_code: 'CA' }, false)).toEqual({})
  for (const [country_code, valid, invalid] of [
    ['US', '02108-1111', '02108-1'], ['CA', 'h2x1y4', 'D4G 4S9'], ['MX', '01000', '1000'],
  ] as const) {
    expect(addressErrors({ country_code, postal_code: valid }, false)).toEqual({})
    expect(addressErrors({ country_code, postal_code: invalid }, false)).toHaveProperty('postal_code')
  }
})

test('changing country confirms loss of country-specific fields and keeps manual text', () => {
  function Form() {
    const [value, setValue] = useState(mx)
    return <AddressFields legend="Shop address" hint="Draft only" value={value} onChange={setValue} error={() => undefined} />
  }
  render(<Form/>)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  const change = () => fireEvent.change(screen.getByLabelText('Country'), { target: { value: 'US' } })
  change()
  expect(screen.getByLabelText('Country')).toHaveProperty('value', 'MX')
  expect(screen.getByLabelText('District or colonia (optional)')).toHaveProperty('value', 'San Ángel')
  change()
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(screen.queryByLabelText('Municipality or borough')).toBeNull()
  expect(screen.getByLabelText('Street address')).toHaveProperty('value', mx.address_line1)
  expect(screen.getByLabelText('ZIP code')).toHaveProperty('value', '01000')
  expect(screen.getByLabelText('Unit, suite or floor (optional)').getAttribute('aria-required')).toBe('false')
})
