import { useCallback, useEffect, useRef, useState } from 'react'
import SetupWorkspace from '../components/SetupWorkspace'
import AppointmentCalendar from '../components/AppointmentCalendar'
import MobileBookingSettings from '../components/MobileBookingSettings'
import EmployeeDirectory from '../components/EmployeeDirectory'
import OperationalDashboard from '../components/OperationalDashboard'
import MyDay from '../components/MyDay'
import StaffSchedules from '../components/StaffSchedules'
import SessionControls from '../components/SessionControls'

type Shop = { timezone?: string; id: number; name: string; capabilities: string[] }
type Business = { hr_shops?: { id: number; name: string }[]; id: number; name: string; capabilities: string[]; all_shops: string[]; shops: Shop[] }
const areas = [['my_day', 'My Day'], ['dashboard', 'Dashboard'], ['appointments', 'Appointments and calendar'], ['employees', 'Employees and HR'], ['schedules', 'Staff schedules'], ['compensation', 'Compensation'], ['access', 'Access management'], ['settings', 'Business settings']]

function validZone(value: unknown) {
  if (value === undefined) return true
  if (typeof value !== 'string') return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: value }); return true } catch { return false }
}

function validBusiness(value: unknown): value is Business {
  if (!value || typeof value !== 'object') return false
  const b = value as Business
  const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')
  return Number.isSafeInteger(b.id) && b.id > 0 && typeof b.name === 'string'
    && (b.hr_shops === undefined || (Array.isArray(b.hr_shops) && b.hr_shops.every(s => s && Number.isSafeInteger(s.id) && typeof s.name === 'string'))) && strings(b.capabilities) && strings(b.all_shops) && Array.isArray(b.shops)
    && b.shops.every(s => s && Number.isSafeInteger(s.id) && s.id > 0 && typeof s.name === 'string' && validZone(s.timezone) && strings(s.capabilities))
}

export default function AdminPage({ setupBusinessId, initialBusinessId = 0, openMyDay = false }: { setupBusinessId?: number; initialBusinessId?: number; openMyDay?: boolean } = {}) {
  const dedicated = setupBusinessId !== undefined
  const [authenticated, setAuthenticated] = useState(false)
  const [businesses, setBusinesses] = useState<Business[]>([])
  const [businessId, setBusinessId] = useState(setupBusinessId ?? initialBusinessId)
  const [shopId, setShopId] = useState(0)
  const [scheduleDate, setScheduleDate] = useState('')
  const [area, setArea] = useState(openMyDay ? 'my_day' : 'dashboard')
  const [open, setOpen] = useState(false)
  const [state, setState] = useState('')
  const [revision, setRevision] = useState(0)
  const selection = useRef({ businessId, shopId, area })
  useEffect(() => { selection.current = { businessId, shopId, area } }, [businessId, shopId, area])

  const accountChanged = useCallback((value: boolean) => {
    setAuthenticated(value)
    if (!value) { setBusinesses([]); setBusinessId(0); setShopId(0); setArea('dashboard'); setScheduleDate(''); setState('') }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    if (!authenticated) return
    async function load() {
      setState('Checking authorized workspaces…')
      try {
        const response = await fetch('/api/admin/context', { signal: controller.signal, cache: 'no-store' })
        if (controller.signal.aborted) return
        if (response.status === 401 || response.status === 403) {
          setBusinesses([])
          setState('Access is unavailable. Please sign in again or contact your administrator.')
          return
        }
        if (!response.ok) throw new Error('unavailable')
        const data = await response.json() as { businesses: Business[] }
        if (!Array.isArray(data.businesses) || !data.businesses.every(validBusiness)) throw new Error('invalid context')
        if (controller.signal.aborted) return
        const previous = selection.current
        const selected = dedicated
          ? data.businesses.find(b => b.id === setupBusinessId && b.capabilities.includes('setup'))
          : data.businesses.find(b => b.id === previous.businessId) ?? data.businesses[0]
        const sameBusiness = selected?.id === previous.businessId
        const keepShop = sameBusiness && (selected?.shops.some(s => s.id === previous.shopId) || (previous.shopId === 0 && (!!selected?.all_shops.length || selected?.shops.length === 0)))
        const nextShopId = keepShop ? previous.shopId : selected?.shops[0]?.id ?? 0
        const selectedShop = selected?.shops.find(s => s.id === nextShopId)
        const capabilities = [...(selected?.capabilities ?? []), ...(selectedShop?.capabilities ?? [])]
        const allowed = areas.filter(([key]) => capabilities.includes(key) || (key === 'employees' && capabilities.includes('roster'))).map(([key]) => key)
        setBusinesses(current => JSON.stringify(current) === JSON.stringify(data.businesses) ? current : data.businesses)
        setBusinessId(selected?.id ?? 0)
        setShopId(nextShopId)
        if (!sameBusiness || !keepShop) setScheduleDate('')
        setArea(previous.area === 'my_day' && (openMyDay || allowed.includes('my_day')) ? 'my_day' : sameBusiness && keepShop && allowed.includes(previous.area) ? previous.area : allowed[0] ?? 'dashboard')
        setState(selected ? '' : 'No management workspaces are available. Contact your business administrator.')
      } catch {
        if (!controller.signal.aborted) { setBusinesses([]); setState('Workspaces are temporarily unavailable. Please retry.') }
      }
    }
    void load()
    const refresh = () => setRevision(v => v + 1)
    const pageShown = (event: PageTransitionEvent) => { if (event.persisted) refresh() }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', pageShown)
    return () => { controller.abort(); window.removeEventListener('focus', refresh); window.removeEventListener('pageshow', pageShown) }
  }, [authenticated, revision, dedicated, setupBusinessId, openMyDay])

  const business = authenticated ? businesses.find(b => b.id === businessId) : undefined
  const shop = business?.shops.find(s => s.id === shopId)
  const available = business ? Array.from(new Set([...business.capabilities, ...(shop?.capabilities ?? [])])) : []
  const openSchedules = useCallback((id: number, date: string) => {
    setShopId(id)
    setScheduleDate(date)
    setArea('schedules')
  }, [])
  const workspaceKey = `${businessId}:${shopId}:${[...available].sort().join(',')}`
  if (dedicated) return <main className="admin-shell platform-setup">
    <header className="admin-header"><div className="setup-title"><a href="/platform">MAGNUM</a><h1>Business Setup</h1></div><SessionControls onAuthenticationChange={accountChanged} /></header>
    <section className="admin-content" aria-label="Setup workspace">
      {state && <p role="status" className={business ? 'setup-sr' : undefined}>{state}</p>}
      {!authenticated && <p>Sign in to Magnum, then choose Resume Setup for your business.</p>}
      {business && business.capabilities.includes('setup') && <>
        <div className="setup-context">
          <label htmlFor="setup-business">Business</label>
          <select id="setup-business" value={business.id} onChange={e => {
            const next = Number(e.target.value)
            // Keep the current label if the browser's unsaved-changes prompt is cancelled.
            e.target.value = String(business.id)
            if (businesses.some(b=>b.id===next && b.capabilities.includes('setup'))) window.location.assign(`/setup/${next}`)
          }}>
            {businesses.filter(b => b.capabilities.includes('setup')).map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <a href={`/admin?business=${business.id}`}>Open management workspace</a>
        </div>
        <SetupWorkspace key={`setup:${business.id}`} businessId={business.id} />
      </>}
      {!business && <p><a href="/platform">Back to Magnum platform</a></p>}
    </section>
  </main>
  return (
    <main className="admin-shell">
      <a className="admin-skip-link" href="#admin-workspace">Skip to workspace</a>
      <header className="admin-header"><div className="admin-brand"><span className="admin-brand-mark" aria-hidden="true">M</span><div><h1>Magnum Command Center</h1><p title={business?.name}>{business?.name ?? 'Operations workspace'}</p></div></div><SessionControls onAuthenticationChange={accountChanged} /></header>
      {!authenticated ? <p>Sign in to view your authorized workspaces. Authentication alone grants no business access.</p> : <>
        <button className="secondary-button admin-menu-toggle" aria-expanded={open} aria-controls="admin-navigation" onClick={() => setOpen(!open)}>Menu</button>
        <div className="admin-layout">
          <aside id="admin-navigation" className={open ? 'admin-sidebar is-open' : 'admin-sidebar'}>
            <label htmlFor="admin-business">Business</label>
            <select id="admin-business" title={business?.name} value={businessId} onChange={e => {
              if (!window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))) return
              const selected = businesses.find(b => b.id === Number(e.target.value))
              if (selected) {
                const url = new URL(window.location.href)
                url.searchParams.set('business', String(selected.id))
                window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
              }
              setBusinessId(selected?.id ?? 0); setShopId(selected?.shops[0]?.id ?? 0); setScheduleDate(''); setArea(area === 'my_day' ? 'my_day' : 'dashboard'); setOpen(false)
            }}><option value={0} disabled>Select a business</option>{businesses.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            {business && business.shops.length > 0 && <><label htmlFor="admin-shop">Shop</label><select id="admin-shop" title={shop?.name ?? 'All Shops'} value={shopId} onChange={e => { if (!window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))) return; const id = Number(e.target.value); setShopId(id); setScheduleDate(''); if (!['schedules', 'my_day'].includes(area)) setArea('dashboard') }}>
              {business.all_shops.length > 0 && <option value={0}>All Shops</option>}
              {business.shops.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select></>}
            <nav aria-label="Admin areas">{areas.filter(([key]) => (available.includes(key) || (key === 'employees' && available.includes('roster')))).map(([key, name]) => <button key={key} aria-current={area === key ? 'page' : undefined} onClick={() => { if (key !== area && !window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))) return; setArea(key); setOpen(false) }} aria-description={['compensation', 'access'].includes(key) ? 'Planned section' : undefined}><span>{name}</span>{['compensation', 'access'].includes(key) && <span className="admin-planned" aria-hidden="true">Planned</span>}</button>)}</nav>
          </aside>
          <section id="admin-workspace" tabIndex={-1} className="admin-content" aria-label="Workspace">
            {state && <p role="status">{state}</p>}
            {state.startsWith('Access is unavailable') && <a href="/auth/login">Sign in again</a>}
            <button className="secondary-button admin-refresh" onClick={() => setRevision(v => v + 1)}>Refresh access</button>
            {business && <>{business.capabilities.includes('setup') && <p><a className="admin-button" href={`/setup/${business.id}`}>Resume Setup</a></p>}<p>Business: <strong>{business.name}</strong>{shop && <> · Shop: <strong>{shop.name}</strong></>}</p><h2>{areas.find(([key]) => key === area)?.[1]}</h2>{area === 'my_day' ? (business.capabilities.includes('my_day') ? <MyDay key={business.id} businessId={business.id} /> : <p role="alert">You don’t have access to assigned work for this business.</p>) : area === 'dashboard' ? (available.includes('appointments') && available.includes('schedules') ? <OperationalDashboard key={workspaceKey} businessId={business.id} shopId={shopId} /> : <p>Your workspace has no operational scheduling access. Choose a permitted management area.</p>) : area === 'appointments' ? <AppointmentCalendar key={workspaceKey} businessId={business.id} shopId={shopId} timezone={shop?.timezone ?? business.shops[0]?.timezone ?? 'America/Denver'} initialDate={scheduleDate} onOpenSchedules={openSchedules} /> : area === 'schedules' && available.includes('schedules') ? (
                shop?.timezone && shop.capabilities.includes('schedules') ?
                  <><StaffSchedules key={workspaceKey} businessId={business.id} shop={{ ...shop, timezone: shop.timezone }} selectedDate={scheduleDate} onDate={setScheduleDate} />
                    {available.includes('appointments') && <button className="secondary-button" onClick={() => { if (window.dispatchEvent(new Event('magnum:leave-week', { cancelable: true }))) setArea('appointments') }}>Return to calendar</button>}</>
                  : <p>Select a specific shop to manage its shifts.</p>
              ) : area === 'employees' ? <EmployeeDirectory key={workspaceKey} businessId={business.id} shopId={shopId} hr={business.capabilities.includes('employees')} canManage={business.capabilities.includes('hr_manage')} shops={business.hr_shops ?? []} /> : area === 'settings' ? <MobileBookingSettings key={business.id} businessId={business.id} /> : <p>This area is planned. Management screens are not available yet.</p>}</>}
          </section>
        </div>
      </>}
    </main>
  )
}
