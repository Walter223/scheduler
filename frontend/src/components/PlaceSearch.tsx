import {useEffect, useRef, useState} from 'react'
import type {Address, CountryCode} from '../utils/address'

export type Lookup = {path: string; denied: () => void}
type Prediction = {label: string; selection: string}

export default function PlaceSearch({lookup, country, onApply}: {
  lookup: Lookup; country: CountryCode; onApply: (address: Address) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [rows, setRows] = useState<Prediction[]>([])
  const [message, setMessage] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const current = useRef<AbortController | null>(null)
  const session = useRef('')
  const trigger = useRef<HTMLButtonElement>(null)
  function cancel() {
    clearTimeout(timer.current)
    current.current?.abort()
  }
  useEffect(() => cancel, [])
  function close() {
    cancel()
    session.current = ''
    setOpen(false)
    setQuery('')
    setRows([])
    setMessage('')
    requestAnimationFrame(() => trigger.current?.focus())
  }
  async function request(body: {input: string} | {selection: string}, signal: AbortSignal, token: string) {
    const status = await fetch('/api/me', {signal, cache:'no-store'})
    if (signal.aborted) return
    if (status.status === 401 || status.status === 403) return lookup.denied()
    if (!status.ok) throw Error()
    const me = await status.json()
    if (signal.aborted) return
    if (!me.authenticated) return lookup.denied()
    if (!me.csrf_token) throw Error()
    const response = await fetch(lookup.path, {method:'POST', signal, cache:'no-store',
      headers:{'Content-Type':'application/json','x-csrf-token':me.csrf_token},
      body:JSON.stringify({...body,country,session:token})})
    if (signal.aborted) return
    if ([401,403].includes(response.status)) return lookup.denied()
    if (!response.ok) throw Error()
    return (await response.json()).data
  }
  function search(text: string) {
    cancel()
    setQuery(text)
    setRows([])
    setMessage('')
    if (text.trim().length < 3) return
    const controller = new AbortController()
    current.current = controller
    session.current ||= crypto.randomUUID()
    setMessage('Searching…')
    timer.current = setTimeout(async () => {
      try {
        const results = await request({input:text.trim()},controller.signal,session.current)
        if (controller.signal.aborted || !results) return
        setRows(results)
        setMessage(results.length ? 'Choose your address below.' : 'No matches. Enter the address manually.')
      } catch {
        if (!controller.signal.aborted) setMessage('Search unavailable. Enter the address manually or try again.')
      }
    },300)
  }
  async function select(selection: string) {
    cancel()
    const controller = new AbortController()
    current.current = controller
    setRows([])
    setMessage('Loading address…')
    try {
      const token = session.current
      session.current = ''
      const address = await request({selection},controller.signal,token)
      if (controller.signal.aborted || !address) return
      if (address.country_code !== country) throw Error()
      close()
      onApply(address)
    } catch {
      if (!controller.signal.aborted) {
        session.current = ''
        setMessage('Address unavailable. Enter it manually or search again.')
      }
    }
  }
  return <div className="places-search" onKeyDown={e => {
    if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() }
  }}>
    <button type="button" className="admin-button" ref={trigger} aria-expanded={open}
      onClick={() => open ? close() : setOpen(true)}>{open ? 'Close address search' : 'Search with Google Maps'}</button>
    {open && <div className="places-results">
      <p>Search text is sent to Google. Choose the street address you already know for this location, then review the fields before saving.</p>
      <label>Search street addresses<input autoFocus autoComplete="off" maxLength={120} value={query} onChange={e => search(e.target.value)} /></label>
      <small role="status">{message}</small>
      {rows.length > 0 && <ul aria-label="Address suggestions">{rows.map(row =>
        <li key={row.selection}><button type="button" className="admin-button" onClick={() => select(row.selection)}>{row.label}</button></li>)}</ul>}
      <img src="/google-maps-attribution.png" className="places-attribution" alt="Google Maps" />
    </div>}
  </div>
}
