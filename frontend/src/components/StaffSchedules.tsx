import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import WeeklyRoster from './WeeklyRoster'
import { shopDate, shopDayBounds, shopInstant } from './staffScheduleTime'

import { ScheduleError, readSchedule } from './scheduleApi'
import type { Detailer, ShiftPage } from './scheduleApi'

type Errors = { detailer?: string; start?: string; end?: string; save?: string }

function DailyShifts({ businessId, shop, selectedDate, onDate }: {
  businessId: number; shop: { id: number; name: string; timezone: string }; selectedDate: string; onDate: (date: string) => void
}) {
  const { timezone } = shop
  const date = selectedDate || shopDate(new Date(), timezone)
  const base = `/api/admin/businesses/${businessId}/shops/${shop.id}`
  const [page, setPage] = useState<ShiftPage | null>(null)
  const [detailers, setDetailers] = useState<Detailer[]>([])
  const [cursor, setCursor] = useState('')
  const [revision, setRevision] = useState(0)
  const [loadError, setLoadError] = useState('')
  const [denied, setDenied] = useState('')
  const lifetime = useRef<AbortController | null>(null)
  const submission = useRef(false)
  const [editing, setEditing] = useState(false)
  const [choice, setChoice] = useState('')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  const [message, setMessage] = useState('')

  useEffect(() => {
    const abort = new AbortController()
    lifetime.current = abort
    return () => abort.abort()
  }, [base])

  useEffect(() => {
    if (denied) return
    const abort = new AbortController()
    const { signal } = abort
    async function load() {
      setPage(null)
      setLoadError('')
      try {
        const [from, until] = shopDayBounds(date, timezone)
        const params = new URLSearchParams({ from, until, limit: '50', ...(cursor ? { cursor } : {}) })
        const result = await readSchedule<ShiftPage>(`${base}/shifts?${params}`, signal)
        if (!signal.aborted) setPage(result)
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof ScheduleError && [401, 403].includes(error.status)) {
          setDenied(error.status === 401 ? 'Your session has expired. Sign in again.' : 'You no longer have access to this schedule.')
          setDetailers([])
        } else setLoadError('Shifts could not be loaded. Try again.')
      }
    }
    void load()
    return () => abort.abort()
  }, [base, date, timezone, cursor, revision, denied])

  const [choicesLoading, setChoicesLoading] = useState(false)
  useEffect(() => {
    if (!editing || denied) return
    const abort = new AbortController()
    async function loadChoices() {
      setChoicesLoading(true)
      try {
        const all: Detailer[] = []
        let next: string | null = null
        do {
          const query = next ? '?cursor=' + encodeURIComponent(next) : ''
          const result: { detailers: Detailer[]; next_cursor: string | null } =
            await readSchedule(`${base}/shift-detailers${query}`, abort.signal)
          if (result.next_cursor && result.next_cursor === next) throw new Error('Invalid cursor')
          all.push(...result.detailers)
          next = result.next_cursor
        } while (next && !abort.signal.aborted)
        if (!abort.signal.aborted) setDetailers(all)
      } catch (error) {
        if (abort.signal.aborted) return
        if (error instanceof ScheduleError && [401, 403].includes(error.status)) {
          setDenied(error.status === 401 ? 'Your session has expired. Sign in again.' : 'You no longer have access to this schedule.')
          setPage(null)
          setDetailers([])
        } else setErrors({ save: 'Detailers could not be loaded. Cancel and reopen the form to try again.' })
      } finally {
        if (!abort.signal.aborted) setChoicesLoading(false)
      }
    }
    void loadChoices()
    return () => abort.abort()
  }, [base, editing, denied])

  const eligible = detailers.filter(person => person.starts_on <= date && (!person.ends_on || person.ends_on >= date))
  const format = new Intl.DateTimeFormat('en-US', { timeZone: timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })
  async function save(event: FormEvent) {
    event.preventDefault()
    const signal = lifetime.current?.signal
    if (submission.current || !signal || signal.aborted) return
    const person = eligible.find(item => String(item.assignment_id) === choice)
    const startsAt = start && shopInstant(date, start, timezone)
    const endsAt = end && shopInstant(date, end, timezone)
    const invalid: Errors = {}
    if (!person) invalid.detailer = 'Choose a Detailer assigned to this shop on this date.'
    if (!startsAt) invalid.start = start ? 'Choose a time outside the skipped or repeated clock-change hour.' : 'Enter a start time.'
    if (!endsAt) invalid.end = end ? 'Choose a time outside the skipped or repeated clock-change hour.' : 'Enter an end time.'
    if (startsAt && endsAt && startsAt >= endsAt) invalid.end = 'End time must be after start time on the selected date.'
    if (!person || !startsAt || !endsAt || Object.keys(invalid).length) { setErrors(invalid); return }
    submission.current = true
    setBusy(true)
    setMessage('')
    setErrors({})
    try {
      const me = await fetch('/api/me', { signal, cache: 'no-store' })
      if (!me.ok) throw new ScheduleError(me.status)
      const session = await me.json() as { authenticated?: boolean; csrf_token?: string }
      if (!session.authenticated || !session.csrf_token) throw new ScheduleError(401)
      const response = await fetch(`${base}/shifts`, {
        signal, method: 'POST', headers: { 'content-type': 'application/json', 'x-csrf-token': session.csrf_token },
        body: JSON.stringify({ employee_id: person.employee_id, period_id: person.period_id, assignment_id: person.assignment_id, starts_at: startsAt, ends_at: endsAt }),
      })
      if (!response.ok) throw new ScheduleError(response.status, (await response.json().catch(() => ({}))).error)
      if (signal.aborted) return
      setEditing(false)
      setPage(null)
      setCursor('')
      setRevision(value => value + 1)
      setMessage('Shift saved. Return to Appointments and calendar to assign covered work.')
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof ScheduleError) {
        if ([401, 403].includes(error.status)) {
          setPage(null)
          setDetailers([])
          setDenied(error.status === 401 ? 'Your session has expired. Sign in again.' : 'Schedule access was denied. Refresh access before trying again.')
          return
        }
        if (error.code === 'overlap') { setErrors({ end: 'This shift overlaps another shift for this Detailer.' }); return }
        if (error.code === 'ineligible_assignment') { setErrors({ detailer: 'This assignment is no longer eligible for those hours. Check the assignment dates.' }); return }
        if (error.status === 422) { setErrors({ save: 'The shift details are invalid. Check the selected Detailer and times.' }); return }
      }
      setErrors({ save: 'The shift could not be confirmed. Check the shift list before retrying.' })
    } finally {
      submission.current = false
      if (!signal.aborted) setBusy(false)
    }
  }

  if (denied) return <p role="alert">{denied}</p>
  return <section aria-label="Shop shifts" className="appointment-calendar staff-schedules">
    <div className="calendar-toolbar">
      <div className="calendar-filters"><label>Shift date<input type="date" value={date} disabled={busy} onChange={e => {
        if (!e.target.value) return
        setCursor('')
        setChoice('')
        setErrors({})
        setMessage('')
        setPage(null)
        onDate(e.target.value)
      }} /></label></div>
      <button className="secondary-button" disabled={busy} onClick={() => setRevision(value => value + 1)}>Refresh shifts</button>
      <button type="button" className="admin-button" disabled={editing || busy} onClick={() => {
        setEditing(true); setDetailers([]); setChoice(''); setStart(''); setEnd(''); setMessage(''); setErrors({})
      }}>Add shift</button>
    </div>
    <p>{shop.name} · {timezone}</p>
    {message && <p role="status">{message}</p>}
    {editing && <form aria-label="Add shift" className="appointment-detail" noValidate onSubmit={save}>
      <h3>Add shift</h3>
      <p>Enter start and end times on the selected date in {timezone}.</p>
      {choicesLoading && <p role="status">Loading Detailers…</p>}
      <div className="shift-fields">
        <div><label>Detailer<select autoComplete="off" disabled={busy || choicesLoading} value={choice} onChange={e => setChoice(e.target.value)} aria-invalid={!!errors.detailer} aria-describedby={errors.detailer ? 'shift-detailer-error' : undefined}>
          <option value="">Choose a Detailer</option>
          {eligible.map(person => <option key={person.assignment_id} value={person.assignment_id}>{person.first_name} {person.last_name}</option>)}
        </select></label>{errors.detailer && <p id="shift-detailer-error" role="alert">{errors.detailer}</p>}</div>
        <div><label>Shift start<input type="time" disabled={busy} value={start} onChange={e => setStart(e.target.value)} aria-invalid={!!errors.start} aria-describedby={errors.start ? 'shift-start-error' : undefined} /></label>{errors.start && <p id="shift-start-error" role="alert">{errors.start}</p>}</div>
        <div><label>Shift end<input type="time" disabled={busy} value={end} onChange={e => setEnd(e.target.value)} aria-invalid={!!errors.end} aria-describedby={errors.end ? 'shift-end-error' : undefined} /></label>{errors.end && <p id="shift-end-error" role="alert">{errors.end}</p>}</div>
      </div>
      {!choicesLoading && !eligible.length && !errors.save && <p>No active Detailers are assigned to this shop on this date.</p>}
      {errors.save && <p role="alert">{errors.save}</p>}
      <div className="crew-member-actions">
        <button className="admin-button" disabled={busy || choicesLoading || !eligible.length}>{busy ? 'Saving shift…' : 'Save shift'}</button>
        <button type="button" className="secondary-button" disabled={busy} onClick={() => setEditing(false)}>Cancel</button>
      </div>
    </form>}
    {loadError ? <p role="alert">{loadError}</p> : !page ? <p role="status">Loading shifts…</p> : <>
      {page.shifts.length === 0 ? <p>No shifts for this date.</p> : <ul className="crew-roster" aria-label="Scheduled shifts">
        {page.shifts.map(shift => <li key={shift.id}><strong>{shift.first_name} {shift.last_name}</strong>
          <span><time dateTime={shift.starts_at}>{format.format(new Date(shift.starts_at))}</time> – <time dateTime={shift.ends_at}>{format.format(new Date(shift.ends_at))}</time> · {shift.status}</span></li>)}
      </ul>}
      {(cursor || page.next_cursor) && <nav aria-label="Shift pages">
        <button className="secondary-button" disabled={!cursor} onClick={() => { setPage(null); setCursor('') }}>First page</button>
        <button className="secondary-button" disabled={!page.next_cursor} onClick={() => { setPage(null); setCursor(page.next_cursor ?? '') }}>Next page</button>
      </nav>}
    </>}
  </section>
}

export default function StaffSchedules(props: Parameters<typeof DailyShifts>[0]) {
  const [weekly, setWeekly] = useState(false)
  return <>
    <nav aria-label="Staff schedule views" className="crew-member-actions">
      <button className="secondary-button" aria-pressed={!weekly} onClick={() => { if (!weekly || window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))) setWeekly(false) }}>Day shifts</button>
      <button className="secondary-button" aria-pressed={weekly} onClick={() => setWeekly(true)}>Weekly roster</button>
    </nav>
    {weekly ? <WeeklyRoster {...props} /> : <DailyShifts {...props} />}
  </>
}
