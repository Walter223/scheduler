import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import AssignedJobPage from '../src/pages/AssignedJobPage'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test('an assigned detailer sees the job destination and loses it after access is revoked', async () => {
  let allowed = true
  const fetcher = vi.fn(async (url: string) => {
    if (url === '/api/me') return Response.json({ authenticated: true, user: { first_name: 'Avery', email: 'worker@example.invalid' }, csrf_token: 'fixture' })
    expect(url).toBe('/api/admin/businesses/2/appointments/3/destination')
    return allowed ? Response.json({ data: { destination_address: {
      country_code: 'CA', address_line1: '19 Fictional Lane', city: 'Montréal', region: 'QC', postal_code: 'H2X 1Y4',
    }, arrival_instructions: null } }) : new Response(null, { status: 403 })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<MemoryRouter initialEntries={['/work/2/3']}><Routes><Route path="/work/:businessId/:appointmentId" element={<AssignedJobPage />} /></Routes></MemoryRouter>)
  expect(await screen.findByText('19 Fictional Lane, Montréal, QC, H2X 1Y4, Canada')).toBeTruthy()
  allowed = false
  fireEvent.focus(window)
  expect(await screen.findByText('Destination access is unavailable.')).toBeTruthy()
  expect(screen.queryByRole('region', { name: 'Service destination' })).toBeNull()
})
