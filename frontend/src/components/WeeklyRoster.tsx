import { useEffect, useRef, useState } from 'react'
import { readSchedule, ScheduleError } from './scheduleApi'
import type { Detailer, Shift, ShiftPage } from './scheduleApi'
import { addShopDays, shopClock, shopDate, shopDayBounds, shopOffsetInstant, weekStart } from './staffScheduleTime'

type Hours = { start: string; end: string }
type Edits = Record<string, Hours | null>
const activeOn = (person: Detailer, date: string) => person.starts_on <= date && (!person.ends_on || person.ends_on >= date)
const errors: Record<string, string> = {
  stale_schedule: 'Saved shifts changed since you opened this week. Reload it before editing again.',
  assigned_jobs: 'This shift covers assigned jobs. Remove those crew assignments first.',
  overlap: 'The hours overlap another shift for this Detailer.',
  ineligible_assignment: 'The shop assignment is no longer eligible for these hours.',
  invalid_input: 'Enter valid shop-local hours outside any skipped or repeated clock-change hour.',
  overnight_shift: 'Review this overnight shift in the day schedule.',
  split_shift: 'Keep split shifts or explicitly mark the whole day Off.',
}

async function fetchPages<T, Item>(path: string, signal: AbortSignal, rows: (page: T) => Item[]) {
  const all: Item[] = []
  const seen = new Set<string>()
  let cursor: string | null = null
  do {
    const url: string = cursor ? path + (path.includes('?') ? '&' : '?') + 'cursor=' + encodeURIComponent(cursor) : path
    const page: T & { next_cursor: string | null } = await readSchedule(url, signal)
    all.push(...rows(page))
    cursor = page.next_cursor
    if (cursor && seen.has(cursor)) throw new Error('Repeated cursor')
    if (cursor) seen.add(cursor)
  } while (cursor)
  return all
}

export default function WeeklyRoster({ businessId, shop, selectedDate, onDate }: {
  businessId: number; shop: { id: number; name: string; timezone: string }; selectedDate: string; onDate: (date: string) => void
}) {
  const { timezone } = shop
  const week = weekStart(selectedDate || shopDate(new Date(), timezone))
  const dates = Array.from({ length: 7 }, (_, i) => addShopDays(week, i))
  const base = `/api/admin/businesses/${businessId}/shops/${shop.id}`
  const [choice, setChoice] = useState('')
  const [loaded, setLoaded] = useState<{ week: string; shifts: Shift[]; detailers: Detailer[] } | null>(null)
  const [edits, setEdits] = useState<Edits>({})
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [denied, setDenied] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const dirty = Object.keys(edits).length > 0
  const data = loaded?.week === week ? loaded : null
  const people = data?.detailers.filter(person => dates.some(date => activeOn(person, date))) ?? []
  const person = people.find(item => String(item.assignment_id) === choice) ?? people[0]
  const name = person ? `${person.first_name} ${person.last_name}` : ''
  const dayName = (date: string) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T12:00:00Z'))

  async function shiftsFor(first: string, signal: AbortSignal) {
    const [from] = shopDayBounds(first, timezone)
    const [, until] = shopDayBounds(addShopDays(first, 6), timezone)
    const params = new URLSearchParams({ from, until, limit: '100' })
    return await fetchPages<ShiftPage, Shift>(`${base}/shifts?${params}`, signal, page => page.shifts)
  }

  useEffect(() => {
    const abort = new AbortController()
    async function load() {
      try {
        const [shifts, detailers] = await Promise.all([
          shiftsFor(week, abort.signal),
          fetchPages<{ detailers: Detailer[] }, Detailer>(`${base}/shift-detailers`, abort.signal, page => page.detailers),
        ])
        if (!abort.signal.aborted) setLoaded({ week, shifts, detailers })
      } catch (issue) {
        if (!abort.signal.aborted) fail(issue, 'Could not load the weekly roster.')
      }
    }
    void load()
    return () => { abort.abort(); operation.current?.abort() }
    // The request scope is the selected shop, timezone and week.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, week, timezone, reload])

  useEffect(() => {
    if (!dirty && !busy) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    const preventLeaving = (event: Event) => {
      if (busy || !window.confirm('Discard unsaved roster changes?')) event.preventDefault()
    }
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('magnum:leave-week', preventLeaving)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('magnum:leave-week', preventLeaving)
    }
  }, [busy, dirty])

  function fail(issue: unknown, fallback: string) {
    if (issue instanceof ScheduleError && [401, 403].includes(issue.status)) {
      setLoaded(null)
      setEdits({})
      setDenied(true)
      setError('Schedule access is unavailable. Sign in again or refresh access.')
    } else setError(fallback)
  }

  function resetDraft() {
    setEdits({})
    setReview(false)
    setError('')
    setNotice('')
  }

  function changeContext(change: () => void) {
    if (dirty && !window.confirm('Discard unsaved roster changes?')) return
    resetDraft()
    change()
  }

  function dayShifts(shifts: Shift[], date: string) {
    const [from, until] = shopDayBounds(date, timezone)
    return shifts.filter(shift => shift.status === 'active' && shift.assignment_id === person?.assignment_id &&
      Date.parse(shift.starts_at) < Date.parse(until) && Date.parse(shift.ends_at) > Date.parse(from))
  }

  function overnight(shift: Shift) {
    return shopDate(new Date(shift.starts_at), timezone) !== shopDate(new Date(shift.ends_at), timezone)
  }

  function initialHours(shifts: Shift[]): Hours {
    return shifts.length === 1
      ? { start: shopClock(shifts[0].starts_at, timezone), end: shopClock(shifts[0].ends_at, timezone) }
      : { start: '', end: '' }
  }

  async function copyPrevious() {
    if (!data || !person || operation.current) return
    const abort = new AbortController()
    operation.current = abort
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const previous = await shiftsFor(addShopDays(week, -7), abort.signal)
      if (abort.signal.aborted) return
      const next = { ...edits }
      const skipped: string[] = []
      for (const date of dates) {
        const source = dayShifts(previous, addShopDays(date, -7))
        if (!source.length) continue
        if (date in next || dayShifts(data.shifts, date).length) {
          skipped.push(`${dayName(date)} already has hours or a draft`)
        } else if (!activeOn(person, date) || source.length !== 1 || overnight(source[0])) {
          skipped.push(`${dayName(date)} has no effective assignment or has split/overnight source hours`)
        } else {
          const hours = initialHours(source)
          if (!shopOffsetInstant(date, hours.start, timezone) || !shopOffsetInstant(date, hours.end, timezone)) {
            skipped.push(`${dayName(date)} has hours affected by a clock change`)
          } else next[date] = hours
        }
      }
      const count = Object.keys(next).length - Object.keys(edits).length
      setEdits(next)
      setNotice(`${count} day(s) copied into the draft.${skipped.length ? ' Skipped: ' + skipped.join('; ') + '.' : ''}`)
    } catch (issue) {
      if (!abort.signal.aborted) fail(issue, 'Could not load the previous week.')
    } finally {
      operation.current = null
      if (!abort.signal.aborted) setBusy(false)
    }
  }

  async function save() {
    if (!data || !person || operation.current) return
    const days = []
    for (const [date, hours] of Object.entries(edits)) {
      const start = hours && hours.start && shopOffsetInstant(date, hours.start, timezone)
      const end = hours && hours.end && shopOffsetInstant(date, hours.end, timezone)
      if (hours && (!start || !end || Date.parse(start) >= Date.parse(end))) {
        setError(`${name} · ${dayName(date)}: Enter valid start and end times, with the end after the start.`)
        return
      }
      days.push({ date, expected: dayShifts(data.shifts, date).map(shift => shift.id), starts_at: start, ends_at: end })
    }

    const abort = new AbortController()
    operation.current = abort
    const { signal } = abort
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const session = await fetch('/api/me', { signal, cache: 'no-store' })
      if (!session.ok) throw new ScheduleError(session.status)
      const { csrf_token, authenticated } = await session.json()
      if (!authenticated || typeof csrf_token !== 'string') throw new ScheduleError(401)
      const response = await fetch(`${base}/shifts/week`, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrf_token },
        body: JSON.stringify({ week, assignment_id: person.assignment_id, days }),
      })
      if (signal.aborted) return
      if ([401, 403].includes(response.status)) throw new ScheduleError(response.status)
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        if (!signal.aborted) setError(`${name}${typeof result.date === 'string' ? ' · ' + dayName(result.date) : ''}: ${errors[result.error] ?? 'Could not save the week. Your draft is still here.'}`)
        return
      }
      setEdits({})
      setReview(false)
      setLoaded(null)
      setNotice('Weekly roster saved.')
      setReload(value => value + 1)
    } catch (issue) {
      if (!signal.aborted) fail(issue, 'The save could not be confirmed. Retry the same draft or reload the week to check.')
    } finally {
      operation.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  return <section aria-label="Weekly roster" className="weekly-roster">
    <p>{shop.name} · {timezone}</p>
    <nav aria-label="Roster weeks" className="crew-member-actions">
      <button className="secondary-button" disabled={busy || denied} onClick={() => changeContext(() => onDate(addShopDays(week, -7)))}>Previous week</button>
      <strong>{dayName(week)} – {dayName(dates[6])}</strong>
      <button className="secondary-button" disabled={busy || denied} onClick={() => changeContext(() => onDate(addShopDays(week, 7)))}>Next week</button>
    </nav>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {denied ? null : !data ? <p role="status">{error ? 'Use Reload week to try again.' : 'Loading weekly roster…'}</p> : <>
      {data.shifts.some(shift => shift.status === 'active') && <details>
        <summary>All saved shifts this week</summary>
        <ul className="crew-roster">{data.shifts.filter(shift => shift.status === 'active').map(shift =>
          <li key={shift.id}><strong>{shift.first_name} {shift.last_name}</strong>
            <span>{dayName(shopDate(new Date(shift.starts_at), timezone))} · {shopClock(shift.starts_at, timezone)}–{shopClock(shift.ends_at, timezone)}</span></li>)}</ul>
      </details>}
      <label>Roster Detailer<select value={person?.assignment_id ?? ''} disabled={busy || !people.length} onChange={e => {
        const value = e.target.value
        changeContext(() => setChoice(value))
      }}>{people.length ? people.map(item => <option key={item.assignment_id} value={item.assignment_id}>{item.first_name} {item.last_name}</option>) : <option value="">No eligible Detailers this week</option>}</select></label>
      <p>Each save applies the selected Detailer’s edited days together. Blank days have no shift.</p>
      {person && <div className="crew-member-actions">
        <button className="secondary-button" disabled={busy || review} onClick={() => void copyPrevious()}>Copy previous week</button>
        <span role="status">{dirty ? `${Object.keys(edits).length} unsaved day(s)` : 'No unsaved changes'}</span>
      </div>}
      {person && !review && <ol className="roster-days">
        {dates.map(date => {
          const shifts = dayShifts(data.shifts, date)
          const edit = edits[date]
          const complex = shifts.some(overnight)
          const label = dayName(date)
          return <li key={date}><fieldset disabled={busy || !activeOn(person, date) || complex}>
            <legend>{label}</legend>
            <p>{shifts.map(shift => `${shopClock(shift.starts_at, timezone)}–${shopClock(shift.ends_at, timezone)}`).join(', ') || 'No saved shift'}</p>
            {complex && <small>Overnight shift. View in Day shifts.</small>}
            {!activeOn(person, date) && <small>No effective assignment on this day.</small>}
            {edit && <div className="shift-fields">
              <label>Start<input type="time" aria-label={`${label} start`} value={edit.start} onChange={e => setEdits({ ...edits, [date]: { ...edit, start: e.target.value } })} /></label>
              <label>End<input type="time" aria-label={`${label} end`} value={edit.end} onChange={e => setEdits({ ...edits, [date]: { ...edit, end: e.target.value } })} /></label>
            </div>}
            {edit === null && <p>Off · draft</p>}
            <div className="crew-member-actions">
              {shifts.length < 2 && !edit && <button type="button" className="secondary-button" onClick={() => setEdits({ ...edits, [date]: initialHours(shifts) })}>Set hours</button>}
              {edit !== null && <button type="button" className="secondary-button" onClick={() => setEdits({ ...edits, [date]: null })}>Off</button>}
              {date in edits && <button type="button" className="secondary-button" onClick={() => {
                const next = { ...edits }
                delete next[date]
                setEdits(next)
              }}>Undo</button>}
            </div>
          </fieldset></li>
        })}
      </ol>}
      {review ? <section aria-label="Review roster changes"><h3>Review changes for {name}</h3>
        <ul>{Object.entries(edits).sort().map(([date, hours]) => {
          const count = dayShifts(data.shifts, date).length
          return <li key={date}>{dayName(date)} · {hours ? `${count ? 'Change to' : 'Add'} ${hours.start || '—'}–${hours.end || '—'}` : count ? `Cancel ${count} saved shift(s)` : 'Off'}</li>
        })}</ul>
        <div className="crew-member-actions">
          <button className="secondary-button" disabled={busy} onClick={() => setReview(false)}>Back to editing</button>
          <button className="admin-button" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save week'}</button>
        </div>
      </section> : <button className="admin-button" disabled={!dirty || busy} onClick={() => { setError(''); setReview(true) }}>Review week</button>}
    </>}
    {!denied && <button className="secondary-button" disabled={busy} onClick={() => changeContext(() => { setLoaded(null); setReload(value => value + 1) })}>Reload week</button>}
  </section>
}
