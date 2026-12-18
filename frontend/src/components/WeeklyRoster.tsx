import { useCallback, useEffect, useRef, useState } from 'react'
import { readSchedule, ScheduleError } from './scheduleApi'
import type { Detailer, Shift, ShiftPage } from './scheduleApi'
import { addShopDays, shopClock, shopDate, shopDayBounds, shopOffsetInstant, weekStart } from './staffScheduleTime'

type Hours = { start: string; end: string }
type Edits = Record<string, Hours | null>
type DayChange = { date: string; expected: number[]; starts_at: string | null; ends_at: string | null }
type Batch = { days: DayChange[]; edits: Edits; person: Detailer }
type SaveFailure = { message: string; uncertain?: Batch; stale?: boolean }
type SavedDay = { date: string; shifts: Omit<Shift, 'first_name' | 'last_name'>[] }
type CopySelection = { source: string; hours: Hours; targets: string[] }
const saveDelay = 650
const activeOn = (person: Detailer, date: string) => person.starts_on <= date && (!person.ends_on || person.ends_on >= date)

function validHours(date: string, hours: Hours, timezone: string) {
  const start = shopOffsetInstant(date, hours.start, timezone)
  const end = shopOffsetInstant(date, hours.end, timezone)
  return start && end && Date.parse(start) < Date.parse(end)
}
const errors: Record<string, string> = {
  stale_schedule: 'Saved shifts changed. Load current shifts, check your edits, then retry.',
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
  const [opened, setOpened] = useState<string[]>([])
  const [copySelection, setCopySelection] = useState<CopySelection | null>(null)
  const [offDays, setOffDays] = useState<Record<string, boolean>>({})
  const copyDialog = useRef<HTMLDialogElement>(null)
  const copyTrigger = useRef<HTMLButtonElement>(null)
  const [copying, setCopying] = useState(false)
  const [batch, setBatch] = useState<Batch | null>(null)
  const [saveFailure, setSaveFailure] = useState<SaveFailure | null>(null)
  const [saved, setSaved] = useState(false)
  const [reload, setReload] = useState(0)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [denied, setDenied] = useState(false)
  const operation = useRef<AbortController | null>(null)
  const dirty = Object.keys(edits).length > 0
  const pending = dirty || copying || !!batch
  const [navigationBlocked, setNavigationBlocked] = useState(false)
  const data = loaded?.week === week ? loaded : null
  const people = data?.detailers.filter(person => dates.some(date => activeOn(person, date))) ?? []
  const selected = people.find(item => String(item.assignment_id) === choice)
  const person = selected ?? (dirty && choice ? undefined : people[0])
  const offKey = (assignmentId: number, date: string) => `${base}:${assignmentId}:${date}`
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
    if (!pending) return
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    const preventLeaving = (event: Event) => {
      event.preventDefault()
      setNavigationBlocked(true)
    }
    window.addEventListener('beforeunload', beforeUnload)
    window.addEventListener('magnum:leave-week', preventLeaving)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      window.removeEventListener('magnum:leave-week', preventLeaving)
    }
  }, [pending])

  function fail(issue: unknown, fallback: string) {
    if (issue instanceof ScheduleError && [401, 403].includes(issue.status)) {
      setLoaded(null)
      setEdits({})
      setCopySelection(null)
      setOffDays({})
      setBatch(null)
      setSaveFailure(null)
      setDenied(true)
      setError('Schedule access is unavailable. Sign in again or refresh access.')
    } else setError(fallback)
  }

  function changeContext(change: () => void) {
    if (pending) { setNavigationBlocked(true); return }
    setOpened([])
    setError('')
    setNotice('')
    setSaved(false)
    setNavigationBlocked(false)
    change()
  }

  const dayShifts = useCallback((shifts: Shift[], date: string, assignmentId: number) => {
    const [from, until] = shopDayBounds(date, timezone)
    return shifts.filter(shift => shift.status === 'active' && shift.assignment_id === assignmentId &&
      Date.parse(shift.starts_at) < Date.parse(until) && Date.parse(shift.ends_at) > Date.parse(from))
  }, [timezone])

  function overnight(shift: Shift) {
    return shopDate(new Date(shift.starts_at), timezone) !== shopDate(new Date(shift.ends_at), timezone)
  }

  function initialHours(shifts: Shift[]): Hours {
    return shifts.length === 1
      ? { start: shopClock(shifts[0].starts_at, timezone), end: shopClock(shifts[0].ends_at, timezone) }
      : { start: '', end: '' }
  }

  async function copyPrevious() {
    if (!data || !person || copying || batch || saveFailure) return
    const abort = new AbortController()
    operation.current = abort
    setCopying(true)
    setError('')
    setNotice('')
    try {
      const previous = await shiftsFor(addShopDays(week, -7), abort.signal)
      if (abort.signal.aborted) return
      const next = { ...edits }
      const skipped: string[] = []
      for (const date of dates) {
        const source = dayShifts(previous, addShopDays(date, -7), person.assignment_id)
        if (!source.length) continue
        if (date in next || offDays[offKey(person.assignment_id, date)] || dayShifts(data.shifts, date, person.assignment_id).length) {
          skipped.push(`${dayName(date)} already has hours, Off, or a draft`)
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
      setChoice(String(person.assignment_id))
      setEdits(next)
      setOpened(current => [...new Set([...current, ...Object.keys(next).filter(date => next[date])])])
      setNotice(`${count} day(s) copied. You can edit the copied hours.${skipped.length ? ' Skipped: ' + skipped.join('; ') + '.' : ''}`)
    } catch (issue) {
      if (!abort.signal.aborted) fail(issue, 'Could not load the previous week.')
    } finally {
      operation.current = null
      if (!abort.signal.aborted) setCopying(false)
    }
  }

  useEffect(() => {
    if (!data || !person || copying || batch || saveFailure || denied) return
    const valid: Edits = {}
    const days: DayChange[] = []
    for (const [date, hours] of Object.entries(edits)) {
      const start = hours ? shopOffsetInstant(date, hours.start, timezone) : null
      const end = hours ? shopOffsetInstant(date, hours.end, timezone) : null
      if (hours && (!start || !end || Date.parse(start) >= Date.parse(end))) continue
      valid[date] = hours
      days.push({
        date, expected: dayShifts(data.shifts, date, person.assignment_id).map(shift => shift.id),
        starts_at: start, ends_at: end,
      })
    }
    if (!days.length) return
    const timer = window.setTimeout(() => setBatch({ days, edits: valid, person }), saveDelay)
    return () => window.clearTimeout(timer)
  }, [data, person, copying, batch, saveFailure, denied, edits, timezone, dayShifts])

  useEffect(() => {
    if (!batch) return
    const submitted = batch
    const abort = new AbortController()
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(15000)])
    const { days, person, edits: sentEdits } = submitted
    async function save() {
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
        if (abort.signal.aborted) return
        if ([401, 403].includes(response.status)) throw new ScheduleError(response.status)
        const result = await response.json()
        if (abort.signal.aborted) return
        if (!response.ok) {
          const message = `${person.first_name} ${person.last_name}${typeof result.date === 'string' ? ' · ' + dayName(result.date) : ''}: ${errors[result.error] ?? 'Could not confirm the save. Retry to check.'}`
          setSaveFailure({ message, uncertain: response.status >= 500 ? submitted : undefined, stale: result.error === 'stale_schedule' })
          return
        }

        const updated: SavedDay[] = result.data?.days
        if (!Array.isArray(updated) || updated.length !== days.length ||
            days.some(day => !updated.some(item => item.date === day.date && Array.isArray(item.shifts)))) throw new Error('Missing save result')

        setLoaded(current => {
          if (!current || current.week !== week) return current
          const replaced = new Set(updated.flatMap(day => dayShifts(current.shifts, day.date, person.assignment_id).map(shift => shift.id)))
          const shifts = updated.flatMap(day => day.shifts.map(shift => ({
            ...shift, first_name: person.first_name, last_name: person.last_name,
          })))
          return { ...current, shifts: [...current.shifts.filter(shift => !replaced.has(shift.id)), ...shifts] }
        })
        setEdits(current => Object.fromEntries(Object.entries(current).filter(([date, hours]) =>
          !(date in sentEdits) || sentEdits[date] !== hours)))
        setOffDays(current => {
          const next = { ...current }
          for (const day of days) {
            const key = `${base}:${person.assignment_id}:${day.date}`
            if (sentEdits[day.date] === null) next[key] = true
            else delete next[key]
          }
          return next
        })
        setSaved(true)
      } catch (issue) {
        if (abort.signal.aborted) return
        if (issue instanceof ScheduleError && [401, 403].includes(issue.status)) {
          fail(issue, '')
        } else setSaveFailure({ message: 'The save could not be confirmed. Retry to check the same changes safely.', uncertain: submitted })
      } finally {
        if (!abort.signal.aborted) setBatch(null)
      }
    }
    void save()
    return () => abort.abort()
  }, [base, week, batch, dayShifts])

  function retry() {
    if (saveFailure?.uncertain) setBatch(saveFailure.uncertain)
    setSaveFailure(null)
  }

  function changeHours(date: string, hours: Hours | null) {
    if (person) setChoice(String(person.assignment_id))
    setEdits(current => ({ ...current, [date]: hours }))
    setSaved(false)
  }

  useEffect(() => {
    if (copySelection && !copyDialog.current?.open) copyDialog.current?.showModal()
  }, [copySelection])

  function unavailable(date: string) {
    if (!data || !person || !copySelection) return 'Roster unavailable'
    if (date === copySelection.source) return 'Source day'
    if (offDays[offKey(person.assignment_id, date)] || edits[date] === null) return 'Marked Off'
    if (date in edits) return 'Unsaved edits'
    if (dayShifts(data.shifts, date, person.assignment_id).length) return 'Already has a shift'
    if (!activeOn(person, date)) return 'No effective assignment'
    if (!validHours(date, copySelection.hours, timezone)) return 'Hours unavailable due to a clock change'
    return ''
  }

  function applyCopy() {
    if (!person || !copySelection) return
    const targets = copySelection.targets.filter(date => !unavailable(date))
    if (!targets.length) return
    setChoice(String(person.assignment_id))
    setEdits(current => ({ ...current, ...Object.fromEntries(targets.map(date => [date, copySelection.hours])) }))
    setOpened(current => [...new Set([...current, ...targets])])
    setSaved(false)
    setNotice(`Hours copied to ${targets.length} selected days.`)
    copyDialog.current?.close()
  }

  return <section aria-label="Weekly roster" className="weekly-roster">
    <p>{shop.name} · {timezone}</p>
    <nav aria-label="Roster weeks" className="crew-member-actions">
      <button className="secondary-button" disabled={denied} onClick={() => changeContext(() => onDate(addShopDays(week, -7)))}>Previous week</button>
      <strong>{dayName(week)} – {dayName(dates[6])}</strong>
      <button className="secondary-button" disabled={denied} onClick={() => changeContext(() => onDate(addShopDays(week, 7)))}>Next week</button>
    </nav>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {saveFailure && <div role="alert">{saveFailure.message} {saveFailure.stale
      ? <button className="secondary-button" disabled={!data || !!error} onClick={() => { setLoaded(null); setError(''); setReload(value => value + 1); setSaveFailure({ message: 'Check your edits against the current shifts, then retry.' }) }}>Load current shifts</button>
      : <button className="secondary-button" disabled={!data || !person || !!batch} onClick={retry}>Retry</button>}</div>}
    {navigationBlocked && pending && <p role="status">{saveFailure
      ? 'The roster is still open so you can retry your changes.'
      : batch || copying ? 'Wait for the current roster changes to finish before switching.'
        : 'Wait for autosave or complete any unfinished hours before switching.'}</p>}
    {denied ? null : !data ? <p role="status">{error ? 'Use Reload week to try again.' : 'Loading weekly roster…'}</p> : <>
      {!person && dirty && <p role="alert">The selected Detailer is no longer eligible. <button className="secondary-button" disabled={!!batch} onClick={() => {
        setEdits({})
        setSaveFailure(null)
        setOpened([])
      }}>Discard unavailable edits</button></p>}
      <label>Roster Detailer<select value={person?.assignment_id ?? ''} disabled={!people.length} onChange={e => {
        const value = e.target.value
        changeContext(() => setChoice(value))
      }}>{people.length ? people.map(item => <option key={item.assignment_id} value={item.assignment_id}>{item.first_name} {item.last_name}</option>) : <option value="">No eligible Detailers this week</option>}</select></label>
      <p>Valid hours and days marked Off save automatically. Blank days have no shift.</p>
      {person && <div className="crew-member-actions">
        <button className="secondary-button" disabled={copying || !!batch || !!saveFailure} onClick={() => void copyPrevious()}>Copy previous week</button>
        <span role="status">{copying ? 'Copying…' : batch ? 'Saving…' : dirty ? 'Unsaved changes' : saved ? 'Saved' : 'No unsaved changes'}</span>
      </div>}
      {person && <ol className="roster-days">
        {dates.map(date => {
          const shifts = dayShifts(data.shifts, date, person.assignment_id)
          const edit = edits[date]
          const complex = shifts.some(overnight)
          const label = dayName(date)
          const hours = edit ?? initialHours(shifts)
          const editing = opened.includes(date) && edit !== null
          const first = edit && shopOffsetInstant(date, edit.start, timezone)
          const last = edit && shopOffsetInstant(date, edit.end, timezone)
          const invalid = edit && (!first || !last || Date.parse(first) >= Date.parse(last))
          return <li key={date}><fieldset disabled={copying || !activeOn(person, date) || complex}>
            <legend>{label}</legend>
            <p>{shifts.map(shift => `${shopClock(shift.starts_at, timezone)}–${shopClock(shift.ends_at, timezone)}`).join(', ') || 'No saved shift'}</p>
            {offDays[offKey(person.assignment_id, date)] && edit === undefined && !shifts.length && <p>Off</p>}
            {complex && <small>Overnight shift. View in Day shifts.</small>}
            {!activeOn(person, date) && <small>No effective assignment on this day.</small>}
            {editing && <div className="shift-fields">
              <label>Start<input type="time" aria-label={`${label} start`} value={hours.start} onChange={e => changeHours(date, { ...hours, start: e.target.value })} /></label>
              <label>End<input type="time" aria-label={`${label} end`} value={hours.end} onChange={e => changeHours(date, { ...hours, end: e.target.value })} /></label>
            </div>}
            {invalid && <p>Enter valid start and end times, with the end after the start.</p>}
            {edit === null && <p>Off · saving change</p>}
            <div className="crew-member-actions">
              {!complex && shifts.length < 2 && edit !== null && validHours(date, hours, timezone) &&
                <button type="button" className="secondary-button" onClick={event => {
                  copyTrigger.current = event.currentTarget
                  setCopySelection({ source: date, hours, targets: [] })
                }}>Copy hours</button>}
              {shifts.length < 2 && !editing && <button type="button" className="secondary-button" onClick={() => {
                setOpened(current => current.includes(date) ? current : [...current, date])
                if (edit === null) changeHours(date, initialHours(shifts))
              }}>Set hours</button>}
              {edit !== null && <button type="button" className="secondary-button" onClick={() => {
                setOpened(current => current.filter(day => day !== date))
                changeHours(date, null)
              }}>Off</button>}
              {date in edits && !batch && !saveFailure?.uncertain && <button type="button" className="secondary-button" onClick={() => {
                const next = { ...edits }
                delete next[date]
                setEdits(next)
                if (!Object.keys(next).length) setSaveFailure(null)
              }}>Undo</button>}
            </div>
          </fieldset></li>
        })}
      </ol>}
      {copySelection && <dialog ref={copyDialog} className="roster-copy-dialog" aria-labelledby="roster-copy-title" onClose={() => {
        setCopySelection(null)
        copyTrigger.current?.focus()
      }}>
        <h3 id="roster-copy-title">Copy hours</h3>
        <p>{dayName(copySelection.source)} · {copySelection.hours.start}–{copySelection.hours.end}</p>
        <fieldset>
          <legend>Target days</legend>
          {dates.map(date => {
            const reason = unavailable(date)
            return <label key={date}>
              <input type="checkbox" disabled={!!reason} checked={!reason && copySelection.targets.includes(date)} onChange={event => {
                const targets = event.target.checked ? [...copySelection.targets, date] : copySelection.targets.filter(day => day !== date)
                setCopySelection({ ...copySelection, targets })
              }} />
              <span>{dayName(date)}{reason && <small> · {reason}</small>}</span>
            </label>
          })}
        </fieldset>
        <div className="crew-member-actions">
          <button className="secondary-button" onClick={() => copyDialog.current?.close()}>Cancel</button>
          <button className="admin-button" disabled={!copySelection.targets.some(date => !unavailable(date))} onClick={applyCopy}>Apply hours</button>
        </div>
      </dialog>}
    </>}
    {!denied && <button className="secondary-button" disabled={!!batch || copying} onClick={() => {
      if (!data && error) {
        setError('')
        setReload(value => value + 1)
      } else changeContext(() => { setLoaded(null); setReload(value => value + 1) })
    }}>Reload week</button>}
  </section>
}
