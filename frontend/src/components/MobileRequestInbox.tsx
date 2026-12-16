import { useEffect, useState } from 'react'
import { formatAddress, isAddress } from '../utils/address'
import type { Address } from '../utils/address'

type Request = {
  id: number; customer_first_name: string; customer_last_name: string; customer_email: string;
  customer_phone: string; vehicle_make: string; vehicle_model: string; service_price_id: number;
  destination_address: Address; arrival_instructions: string | null; service_name: string; shop_name: string
}
type Page = { requests: Request[]; next_before: number | null }

export default function MobileRequestInbox({ businessId }: { businessId: number }) {
  const [open, setOpen] = useState(false)
  const [before, setBefore] = useState<number | null>(null)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<Page | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    let request: AbortController
    async function load() {
      request?.abort()
      const controller = new AbortController()
      request = controller
      setError('')
      setResult(null)
      try {
        const response = await fetch(`/api/admin/businesses/${businessId}/mobile-service-requests${before ? `?before=${before}` : ''}`,
          { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ?
          'Mobile request access is unavailable.' : 'Mobile requests could not be loaded.')
        const { data } = await response.json() as { data: Page }
        if (!Array.isArray(data?.requests) || !data.requests.every(row => isAddress(row.destination_address))) {
          throw new Error('Mobile requests could not be read.')
        }
        if (!controller.signal.aborted) setResult(data)
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Mobile requests could not be loaded.')
      }
    }
    void load()
    function restored(event: PageTransitionEvent) { if (event.persisted) void load() }
    window.addEventListener('focus', load)
    window.addEventListener('pageshow', restored)
    return () => {
      request?.abort()
      window.removeEventListener('focus', load)
      window.removeEventListener('pageshow', restored)
    }
  }, [before, businessId, open, revision])

  return <section aria-label="Mobile requests" className="appointment-destination">
    <button type="button" className="secondary-button" aria-expanded={open} onClick={() => {
      setResult(null); setError(''); setBefore(null); setOpen(!open)
    }}>{open ? 'Close mobile requests' : 'Review mobile requests'}</button>
    {open && <>
      <h3>Mobile service requests</h3>
      <p>Contact the guest to confirm service and arrange a time.</p>
      <button type="button" className="secondary-button" onClick={() => setRevision(v => v + 1)}>Refresh requests</button>
      {error ? <p role="alert">{error}</p> : !result ? <p role="status">Loading mobile requests…</p> :
        result.requests.length === 0 ? <p>No mobile requests on this page.</p> : <ul>{result.requests.map(row => <li key={row.id}>
          <h4>{row.customer_first_name} {row.customer_last_name}</h4>
          <p>{row.service_name} · {row.shop_name} · {row.vehicle_make} {row.vehicle_model}</p>
          <p>{row.customer_email} · {row.customer_phone}</p>
          <p>{formatAddress(row.destination_address)}</p>
          {row.arrival_instructions && <p>{row.arrival_instructions}</p>}
        </li>)}</ul>}
      <button type="button" className="secondary-button" disabled={!before} onClick={() => setBefore(null)}>Newest requests</button>
      <button type="button" className="secondary-button" disabled={!result?.next_before} onClick={() => setBefore(result?.next_before ?? null)}>Older requests</button>
    </>}
  </section>
}
