import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import MyDay from '../src/components/MyDay'

afterEach(cleanup)

const page = (assignments: object[]) => Response.json({ data: { assignments, has_more: false, next_cursor: null } })

test('an accessible business with no assignments shows the empty day', async () => {
  const fetcher = vi.fn().mockResolvedValue(page([]))
  vi.stubGlobal('fetch', fetcher)
  render(<MemoryRouter><MyDay businessId={2} /></MemoryRouter>)
  expect(screen.getByRole('status').textContent).toContain('Loading')
  await screen.findByText('No jobs are assigned to you today.')
  expect(fetcher.mock.calls[0][0]).toBe('/api/admin/businesses/2/me/work?day=today&limit=100')
})

test('switching workspace discards an earlier job response and shows the new access denial', async () => {
  let complete!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn((url: string) => url.includes('/2/me/work')
    ? new Promise<Response>(resolve => { complete = resolve })
    : Promise.resolve(new Response(null, { status: 403 }))))
  const view = render(<MemoryRouter><MyDay key={2} businessId={2} /></MemoryRouter>)
  view.rerender(<MemoryRouter><MyDay key={3} businessId={3} /></MemoryRouter>)
  await screen.findByRole('alert')
  await act(async () => complete(page([{ id: 7, appointment_id: 8, starts_at: '2026-12-19T17:00:00Z', timezone: 'America/Denver', service_name: 'Old job', mobile: true }])))
  expect(screen.getByRole('alert').textContent).toContain('don’t have access')
  expect(screen.queryByText('Old job')).toBeNull()
})
