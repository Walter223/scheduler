import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'

type Settings = {
  shop_name: string
  enabled: boolean
  price_ids: number[]
  zip_codes: string[]
  options: { id: number; service: string; vehicle: string; price_cents: number }[]
}

export default function MobileBookingSettings({ businessId }: { businessId: number }) {
  const [saved, setSaved] = useState<Settings | null>(null)
  const [enabled, setEnabled] = useState(false)
  const [prices, setPrices] = useState<number[]>([])
  const [zips, setZips] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [revision, setRevision] = useState(0)
  const request = useRef<AbortController | null>(null)
  const url = `/api/admin/businesses/${businessId}/mobile-booking-settings`

  function apply(data: Settings) {
    setSaved(data)
    setEnabled(data.enabled)
    setPrices(data.price_ids)
    setZips(data.zip_codes.join('\n'))
  }

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const response = await fetch(url, { signal: controller.signal, cache: 'no-store' })
        if (!response.ok) throw new Error(response.status === 403
          ? 'Mobile booking settings are available only to owners of the public checkout shop.'
          : 'Mobile booking settings could not be loaded.')
        const { data } = await response.json()
        if (!controller.signal.aborted) apply(data)
      } catch (reason) {
        if (!controller.signal.aborted) setErrors({ settings: reason instanceof Error ? reason.message : 'Could not load settings.' })
      }
    }
    void load()
    return () => { controller.abort(); request.current?.abort() }
  }, [url, revision])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (request.current) return
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setBusy(true)
    setErrors({})
    setMessage('')
    try {
      const me = await fetch('/api/me', { signal, cache: 'no-store' })
      const session = await me.json()
      if (!me.ok || !session.authenticated || typeof session.csrf_token !== 'string') {
        setSaved(null)
        setErrors({ settings: 'Sign in again to change mobile booking settings.' })
        return
      }
      const response = await fetch(url, {
        method: 'PUT', signal,
        headers: { 'content-type': 'application/json', 'x-csrf-token': session.csrf_token },
        body: JSON.stringify({ enabled, price_ids: prices, zip_codes: zips.split(/[\s,]+/).filter(Boolean) }),
      })
      const body = await response.json()
      if (signal.aborted) return
      if (response.ok) {
        apply(body.data)
        setMessage('Mobile booking settings saved.')
      } else if (response.status === 422 && body.errors) {
        setErrors(body.errors)
      } else if ([401, 403].includes(response.status)) {
        setSaved(null)
        setErrors({ settings: 'Access to mobile booking settings is unavailable.' })
      } else {
        throw new Error()
      }
    } catch {
      if (!signal.aborted) setErrors({ settings: 'Settings could not be saved. Try again.' })
    } finally {
      request.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  return <section aria-label="Mobile booking settings" className="appointment-destination">
    <h3>Mobile booking settings</h3>
    {errors.settings && <p role="alert">{errors.settings}</p>}
    {message && <p role="status">{message}</p>}
    {!saved ? errors.settings
      ? <button type="button" className="secondary-button" onClick={() => { setErrors({}); setRevision(v => v + 1) }}>Retry loading settings</button>
      : <p role="status">Loading mobile booking settings…</p>
      : <>
        <p><strong>{saved.shop_name}</strong> · Come to me is <strong>{saved.enabled ? 'On' : 'Off'}</strong></p>
        <form className="mobile-request-decision" onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>Public checkout</legend>
            <label><span><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} /> Enable Come to me</span></label>
          </fieldset>
          <fieldset disabled={busy} aria-describedby={errors.price_ids ? 'mobile-price-error' : undefined}>
            <legend>Eligible service and vehicle combinations</legend>
            {saved.options.length === 0 && <p>No combinations are available for this shop.</p>}
            {saved.options.map(option => <label key={option.id}><span>
              <input type="checkbox" checked={prices.includes(option.id)} onChange={e => {
                setPrices(current => e.target.checked ? [...current, option.id] : current.filter(id => id !== option.id))
              }} /> {option.service} · {option.vehicle} · {(option.price_cents / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}
            </span></label>)}
            {errors.price_ids && <p id="mobile-price-error" role="alert">{errors.price_ids}</p>}
          </fieldset>
          <label>US ZIP codes
            <textarea value={zips} disabled={busy} rows={4} aria-invalid={!!errors.zip_codes} aria-describedby="mobile-zip-help" onChange={e => setZips(e.target.value)} />
          </label>
          <p id="mobile-zip-help">{errors.zip_codes || 'Use five digits per ZIP, separated by commas or new lines.'}</p>
          {errors.zip_codes && <span role="alert" className="setup-sr">{errors.zip_codes}</span>}
          <div><button className="admin-button" disabled={busy}>{busy ? 'Saving…' : 'Save mobile booking settings'}</button></div>
        </form>
      </>}
  </section>
}
