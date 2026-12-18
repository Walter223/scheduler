import { useEffect, useRef, useState } from 'react'
import { formatAddress, isAddress } from '../utils/address'
import type { Address } from '../utils/address'

type Request = {
  id: number; customer_first_name: string; customer_last_name: string; customer_email: string;
  customer_phone: string; vehicle_make: string; vehicle_model: string; service_price_id: number;
  destination_address: Address; arrival_instructions: string | null; service_name: string; shop_name: string
  shop_id: number; shop_timezone: string; status: 'pending' | 'confirmed' | 'declined'
  appointment_id: number | null; starts_at: string | null
}
type Page = { requests: Request[]; next_before: number | null }
type Decision = Pick<Request, 'status' | 'appointment_id' | 'starts_at'>
export type MobileAppointmentLink = { id: number; shopId: number; startsAt: string; timezone: string }
const labels = { pending: 'Pending', confirmed: 'Confirmed', declined: 'Declined' }
const errors: Record<string, string> = {
  slot_unavailable: 'That time is no longer available. The request is still pending. Choose another time.',
  decision_conflict: 'This request was already decided. Review its current status.',
  past_date: 'Choose today or a future date.',
  outside_booking_window: 'Choose a date within the booking window.',
  closed_sunday: 'The booking schedule is closed on Sundays.',
}

export default function MobileRequestInbox({ businessId, onOpenAppointment, onConfirmed }: {
  businessId: number
  onOpenAppointment: (appointment: MobileAppointmentLink, trigger: HTMLButtonElement) => void
  onConfirmed: () => void
}) {
  const [open, setOpen] = useState(false)
  const [before, setBefore] = useState<number | null>(null)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Page | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const request = useRef<AbortController | null>(null)
  const base = `/api/admin/businesses/${businessId}/mobile-service-requests`
  useEffect(() => {
    if (!open) return
    async function load() {
      request.current?.abort()
      const controller = new AbortController()
      request.current = controller
      setError('')
      try {
        const response = await fetch(`${base}${before ? `?before=${before}` : ''}`,
          { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ?
          'Mobile request access is unavailable.' : 'Mobile requests could not be loaded.')
        const { data } = await response.json() as { data: Page }
        if (!Array.isArray(data?.requests) || !data.requests.every(row => isAddress(row.destination_address) && Object.hasOwn(labels, row.status))) {
          throw new Error('Mobile requests could not be read.')
        }
        if (!controller.signal.aborted) setResult(data)
      } catch (reason) {
        if (!controller.signal.aborted) {
          setEditing(null)
          setResult(null)
          setError(reason instanceof Error ? reason.message : 'Mobile requests could not be loaded.')
        }
      }
    }
    void load()
    function restored(event: PageTransitionEvent) { if (event.persisted) void load() }
    window.addEventListener('focus', load)
    window.addEventListener('pageshow', restored)
    return () => {
      request.current?.abort()
      window.removeEventListener('focus', load)
      window.removeEventListener('pageshow', restored)
    }
  }, [base, before, open, revision])

  function refresh() {
    request.current?.abort()
    setRevision(v => v + 1)
  }

  function changePage(next: number | null) {
    setEditing(null)
    setNotice('')
    setResult(null)
    setBefore(next)
  }

  return <section aria-label="Mobile requests" className="appointment-destination">
    <button type="button" className="secondary-button" aria-expanded={open} onClick={() => {
      changePage(null); setError(''); setOpen(!open)
    }}>{open ? 'Close mobile requests' : 'Review mobile requests'}</button>
    {open && <>
      <h3>Mobile service requests</h3>
      <button type="button" className="secondary-button" onClick={() => { setNotice(''); refresh() }}>Refresh requests</button>
      {notice && <p role="status">{notice}</p>}
      {error ? <p role="alert">{error}</p> : !result ? <p role="status">Loading mobile requests…</p> :
        result.requests.length === 0 ? <p>No mobile requests on this page.</p> : <ul>{result.requests.map(row => <li key={row.id}>
          <h4>{row.customer_first_name} {row.customer_last_name}</h4>
          <span className="calendar-status" data-status={row.status}>{labels[row.status]}</span>
          <p>{row.service_name} · {row.shop_name} · {row.vehicle_make} {row.vehicle_model}</p>
          <p>{row.customer_email} · {row.customer_phone}</p>
          <p>{formatAddress(row.destination_address)}</p>
          {row.arrival_instructions && <p>{row.arrival_instructions}</p>}
          {row.status === 'pending' && (editing === row.id ? <RequestDecision endpoint={`${base}/${row.id}`}
            cancel={() => setEditing(null)}
            onDecided={decision => {
              request.current?.abort()
              setResult(page => page && { ...page, requests: page.requests.map(item => item.id === row.id ? { ...item, ...decision } : item) })
              setEditing(null)
              setNotice(decision.status === 'confirmed' ? 'Request confirmed.' : 'Request declined.')
              if (decision.status === 'confirmed') onConfirmed()
            }}
            onConflict={() => { setEditing(null); setNotice(errors.decision_conflict); refresh() }}
            onDenied={() => {
              request.current?.abort(); setResult(null); setEditing(null); setNotice(''); setError('Mobile request access is unavailable.')
            }} /> : <button type="button" className="secondary-button" onClick={() => { setNotice(''); setEditing(row.id) }}>Respond to request</button>)}
          {row.appointment_id && row.starts_at && <button type="button" className="secondary-button" onClick={event => {
            if (row.appointment_id && row.starts_at) onOpenAppointment({ id: row.appointment_id, shopId: row.shop_id, startsAt: row.starts_at, timezone: row.shop_timezone }, event.currentTarget)
          }}>View appointment in calendar</button>}
        </li>)}</ul>}
      <button type="button" className="secondary-button" disabled={!before} onClick={() => changePage(null)}>Newest requests</button>
      <button type="button" className="secondary-button" disabled={!result?.next_before} onClick={() => changePage(result?.next_before ?? null)}>Older requests</button>
    </>}
  </section>
}

function RequestDecision({ endpoint, cancel, onDecided, onConflict, onDenied }: {
  endpoint: string; cancel: () => void; onDecided: (decision: Decision) => void; onConflict: () => void; onDenied: () => void
}) {
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<{ starts: string[]; timezone: string } | null>(null)
  const [startsAt, setStartsAt] = useState('')
  const [availabilityError, setAvailabilityError] = useState('')
  const [decisionError, setDecisionError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const write = useRef<AbortController | null>(null)
  const callbacks = useRef({ onConflict, onDenied })
  useEffect(() => { callbacks.current = { onConflict, onDenied } }, [onConflict, onDenied])
  useEffect(() => () => write.current?.abort(), [])

  useEffect(() => {
    if (!date) return
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(`${endpoint}/availability?${new URLSearchParams({ date })}`, { signal: controller.signal, cache: 'no-store' })
        const body = await response.json()
        if (controller.signal.aborted) return
        if ([401, 403].includes(response.status)) { callbacks.current.onDenied(); return }
        if (body.error === 'decision_conflict') { callbacks.current.onConflict(); return }
        if (!response.ok) { setAvailabilityError(errors[body.error] ?? 'Available times could not be loaded.'); return }
        setSlots(body.data)
      } catch { if (!controller.signal.aborted) setAvailabilityError('Available times could not be loaded.') }
    }
    void load()
    return () => controller.abort()
  }, [date, endpoint, revision])

  async function decide(decision: 'confirm' | 'decline') {
    if (write.current || (decision === 'confirm' && !startsAt)) return
    const controller = new AbortController()
    write.current = controller
    const { signal } = controller
    setBusy(true)
    setDecisionError('')
    try {
      const me = await fetch('/api/me', { signal, cache: 'no-store' })
      const session = await me.json()
      if (signal.aborted) return
      if (!me.ok || !session.authenticated || typeof session.csrf_token !== 'string') { onDenied(); return }
      const response = await fetch(`${endpoint}/decision`, {
        method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-csrf-token': session.csrf_token },
        body: JSON.stringify(decision === 'confirm' ? { decision, starts_at: startsAt } : { decision }),
      })
      const body = await response.json()
      if (signal.aborted) return
      if ([401, 403].includes(response.status)) { onDenied(); return }
      if (body.error === 'decision_conflict') { onConflict(); return }
      if (body.error === 'slot_unavailable') {
        setDecisionError(errors.slot_unavailable); setStartsAt(''); setSlots(null); setAvailabilityError(''); setRevision(v => v + 1)
        return
      }
      if (!response.ok) throw new Error('decision failed')
      onDecided(body.data)
    } catch {
      if (!signal.aborted) setDecisionError('The decision could not be confirmed. Refresh the inbox or retry.')
    } finally {
      write.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  const time = (instant: string) => new Intl.DateTimeFormat('en-US', {
    timeZone: slots?.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  }).format(new Date(instant))

  return <form className="mobile-request-decision" onSubmit={event => { event.preventDefault(); void decide('confirm') }}>
    <label>Appointment date<input type="date" value={date} disabled={busy} onChange={event => {
      setDate(event.target.value); setStartsAt(''); setSlots(null); setAvailabilityError(''); setDecisionError('')
    }} /></label>
    {date && (availabilityError ? <p role="alert">{availabilityError}</p> : !slots ? <p role="status">Loading available times…</p> : slots.starts.length === 0 ? <p>No times are available on this date.</p> :
      <label>Available time<select value={startsAt} disabled={busy} onChange={event => setStartsAt(event.target.value)}>
        <option value="">Choose a time</option>
        {slots.starts.map(start => <option key={start} value={start}>{time(start)}</option>)}
      </select></label>)}
    {decisionError && <p role="alert">{decisionError}</p>}
    <div className="mobile-request-actions">
      <button type="submit" className="admin-button" disabled={busy || !startsAt}>Confirm request</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={() => void decide('decline')}>Decline request</button>
      <button type="button" className="secondary-button" disabled={busy} onClick={cancel}>Cancel</button>
    </div>
  </form>
}
