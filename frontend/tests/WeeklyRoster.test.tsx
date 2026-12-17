import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import WeeklyRoster from '../src/components/WeeklyRoster'

const person = {
  assignment_id: 10, employee_id: 1, period_id: 1, first_name: 'Demo', last_name: 'Detailer',
  starts_on: '2026-12-01', ends_on: null,
}
const monday = '2026-12-21'

function setup() {
  const writes: { body: { days: { date: string; expected: number[]; starts_at: string | null; ends_at: string | null }[] }; finish: (response: Response) => void }[] = []
  vi.stubGlobal('fetch', vi.fn((path: string, options?: RequestInit) => {
    if (path === '/api/me') return Promise.resolve(Response.json({ authenticated: true, csrf_token: 'fixture' }))
    if (path.endsWith('/shifts/week')) {
      return new Promise<Response>(finish => writes.push({ body: JSON.parse(String(options?.body)), finish }))
    }
    return Promise.resolve(Response.json({ data: path.includes('/shift-detailers')
      ? { detailers: [person], next_cursor: null } : { shifts: [], next_cursor: null } }))
  }))
  const onDate = vi.fn()
  render(<WeeklyRoster businessId={1} shop={{ id: 2, name: 'Test shop', timezone: 'America/Denver' }} selectedDate={monday} onDate={onDate} />)
  return { writes, onDate }
}

function answer(write: ReturnType<typeof setup>['writes'][number], id: number) {
  const { date, starts_at, ends_at } = write.body.days[0]
  write.finish(Response.json({ data: { saved: true, days: [{ date, shifts: starts_at ? [{
    id, assignment_id: 10, status: 'active', starts_at, ends_at,
  }] : [] }] } }))
}

afterEach(cleanup)

test('queues a newer time edit while saving and uses the exact committed IDs on the next write', async () => {
  const { writes, onDate } = setup()
  const cell = within(await screen.findByRole('group', { name: /^Mon,/ }))
  fireEvent.click(cell.getByRole('button', { name: 'Set hours' }))
  fireEvent.change(cell.getByLabelText(/start$/), { target: { value: '09:00' } })
  expect(writes).toHaveLength(0)
  fireEvent.change(cell.getByLabelText(/end$/), { target: { value: '10:00' } })
  await waitFor(() => expect(writes).toHaveLength(1), { timeout: 1800 })
  fireEvent.change(cell.getByLabelText(/end$/), { target: { value: '11:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
  expect(onDate).not.toHaveBeenCalled()
  expect(window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))).toBe(false)
  await act(async () => answer(writes[0], 41))
  expect((cell.getByLabelText(/end$/) as HTMLInputElement).value).toBe('11:00')
  await waitFor(() => expect(writes).toHaveLength(2), { timeout: 1800 })
  expect(writes[1].body.days[0]).toMatchObject({ expected: [41], ends_at: '2026-12-21T11:00:00-07:00' })
  await act(async () => answer(writes[1], 42))
  await screen.findByText('Saved', { exact: true })
  fireEvent.click(screen.getByRole('button', { name: 'Next week' }))
  expect(onDate).toHaveBeenCalledWith('2026-12-28')
})

test('a failed response preserves pending Off and retries the identical request', async () => {
  const { writes } = setup()
  const cell = within(await screen.findByRole('group', { name: /^Mon,/ }))
  fireEvent.click(cell.getByRole('button', { name: /^Off$/ }))
  await waitFor(() => expect(writes).toHaveLength(1), { timeout: 1800 })
  await act(async () => writes[0].finish(Response.json({ error: 'operation_unavailable' }, { status: 503 })))
  expect(cell.getByText(/Off ·/)).toBeTruthy()
  expect(window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(writes).toHaveLength(2))
  expect(writes[1].body).toEqual(writes[0].body)
  await act(async () => answer(writes[1], 0))
  await screen.findByText('Saved', { exact: true })
})
