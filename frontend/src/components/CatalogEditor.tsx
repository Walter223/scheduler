import { useEffect, useId, useRef, useState } from 'react'
import type { RefObject } from 'react'
import './catalog-editor.css'

export type CatalogDraft = {version: number; currency: string; vehicle_categories: {key: string; name: string}[]}
type Price = {category_key: string; price_cents: number | string}
type Override = {location_key: string; prices: Price[]; duration_minutes?: number; delivery_mode?: string; status?: string}
export type ServiceDraft = {
  version: number; key: string; name: string; description: string; duration_minutes: number
  status: string; delivery_mode: string; location_keys: string[]; prices: Price[]; overrides: Override[]
}
type Location = {key: string; name: string}

function MoneyField({label, cents, onChange, showErrors}: {showErrors?: boolean; label: string; cents: number | string | undefined; onChange: (cents: number | string)=>void}) {
  const id = useId()
  const [blurred, setTouched] = useState(false)
  const touched = blurred || !!showErrors
  const [text, setText] = useState(typeof cents === 'number' ? `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}` : cents || '')
  const invalid = typeof cents !== 'number' || !Number.isInteger(cents) || cents <= 0 || cents > 100_000_000
  return <div><label htmlFor={id}>{label}</label><input id={id} inputMode="decimal" required placeholder="0.00" value={text} aria-invalid={touched && invalid} aria-describedby={touched && invalid ? `${id}-error` : undefined} onBlur={()=>setTouched(true)} onChange={event => {
    const value = event.target.value
    setText(value)
    // Parse decimal text into exact integer cents; never round floating point money.
    if (/^\d{1,7}(\.\d{0,2})?$/.test(value)) {
      const [whole, fraction = ''] = value.split('.')
      onChange(Number(whole) * 100 + Number(fraction.padEnd(2, '0')))
    } else onChange(value)
  }} />{touched && invalid && <p id={`${id}-error`} className="catalog-field-error">Enter a price greater than $0, up to $1,000,000, with at most two decimal places.</p>}</div>
}

function ServiceBasics({service, onChange, nameRef, showErrors}: {showErrors?: boolean; service: ServiceDraft; onChange: (service: ServiceDraft)=>void; nameRef?: RefObject<HTMLInputElement | null>}) {
  const id = useId()
  const [touched, setTouched] = useState<string[]>([])
  const errors = {
    name: service.name.trim() ? '' : 'Enter a service name.',
    description: service.description.trim() ? '' : 'Describe what is included in this service.',
    duration: Number.isInteger(service.duration_minutes) && service.duration_minutes >= 1 && service.duration_minutes <= 1440 ? '' : 'Enter a whole number from 1 to 1,440 minutes.',
  }
  const invalid = (field: keyof typeof errors) => (showErrors || touched.includes(field)) && !!errors[field]
  const blur = (field: string) => setTouched(current=>current.includes(field) ? current : [...current, field])
  return <div className="catalog-basics">
    <div><label htmlFor={`${id}-name`}>Service name</label><input ref={nameRef} id={`${id}-name`} required maxLength={255} value={service.name} aria-invalid={invalid('name')} aria-describedby={invalid('name') ? `${id}-name-error` : undefined} onBlur={()=>blur('name')} onChange={e=>onChange({...service, name: e.target.value})} />{invalid('name') && <p id={`${id}-name-error`} className="catalog-field-error">{errors.name}</p>}</div>
    <div><label htmlFor={`${id}-duration`}>Estimated duration (minutes)</label><input id={`${id}-duration`} type="number" required min={1} max={1440} step={1} value={service.duration_minutes || ''} aria-invalid={invalid('duration')} aria-describedby={invalid('duration') ? `${id}-duration-error` : `${id}-duration-hint`} onBlur={()=>blur('duration')} onChange={e=>onChange({...service, duration_minutes: Number(e.target.value)})} /><small id={`${id}-duration-hint`}>Applies to every vehicle category unless customized for a shop.</small>{invalid('duration') && <p id={`${id}-duration-error`} className="catalog-field-error">{errors.duration}</p>}</div>
    <div className="catalog-description"><label htmlFor={`${id}-description`}>Description</label><textarea id={`${id}-description`} required maxLength={2000} value={service.description} aria-invalid={invalid('description')} aria-describedby={invalid('description') ? `${id}-description-error` : undefined} onBlur={()=>blur('description')} onChange={e=>onChange({...service, description: e.target.value})} />{invalid('description') && <p id={`${id}-description-error`} className="catalog-field-error">{errors.description}</p>}</div>
  </div>
}

export default function CatalogEditor({catalog, services, locations, disabled, onChange, showErrors}: {
  showErrors?: boolean
  catalog: CatalogDraft; services: ServiceDraft[]; locations: Location[]; disabled: boolean
  onChange: (catalog: CatalogDraft, services: ServiceDraft[])=>void
}) {
  const id = useId()
  const [expanded, setExpanded] = useState<string | null>(services[0]?.key ?? null)
  const nameRef = useRef<HTMLInputElement>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const focusNext = useRef(false)
  useEffect(()=>{
    if (focusNext.current) {
      const target = expanded ? nameRef.current : addRef.current
      target?.focus()
      focusNext.current = false
    }
  }, [expanded, services.length])
  function change(index: number, service: ServiceDraft) { onChange(catalog, services.map((s, i)=>i === index ? service : s)) }
  function add(suggestion = false) {
    const key = `service-${crypto.randomUUID()}`
    focusNext.current = true
    setExpanded(key)
    onChange(catalog, [...services, {version: 2, key, name: suggestion ? 'Exterior care' : '', description: suggestion ? 'Exterior wash and finish' : '', duration_minutes: 60, status: 'planned', delivery_mode: 'in_shop', location_keys: [], prices: [], overrides: []}])
  }
  function remove(index: number) {
    const remaining = services.filter((_, i)=>i !== index)
    focusNext.current = true
    if (expanded === services[index].key) {
      setExpanded(remaining[index]?.key ?? remaining[index - 1]?.key ?? null)
    }
    onChange(catalog, remaining)
  }
  function prices(label: string, value: Price[], update: (prices: Price[])=>void, override = false) {
    return <fieldset className="catalog-prices"><legend>{label}</legend>{catalog.vehicle_categories.length === 0 && <p>Add a vehicle category above to enter prices.</p>}<div className="catalog-price-grid">{catalog.vehicle_categories.map(category => {
      const current = value.find(p=>p.category_key === category.key)
      return <div key={category.key} className="setup-price-row">
        {override && <label><input type="checkbox" checked={!!current} onChange={e=>update(e.target.checked ? [...value, {category_key: category.key, price_cents: ''}] : value.filter(p=>p.category_key !== category.key))} />Override {category.name || 'unnamed category'} price</label>}
        {(!override || current) && <MoneyField showErrors={showErrors} label={`${category.name || 'Unnamed category'} price (USD)`} cents={current?.price_cents} onChange={price_cents=>update([...value.filter(p=>p.category_key !== category.key), {category_key: category.key, price_cents}])} />}
      </div>
    })}</div>{value.some(p=>!catalog.vehicle_categories.some(c=>c.key === p.category_key)) && <p role="alert">Prices reference a removed category. <button type="button" className="admin-button" onClick={()=>update(value.filter(p=>catalog.vehicle_categories.some(c=>c.key === p.category_key)))}>Clear unavailable category prices</button></p>}</fieldset>
  }
  return <fieldset className="setup-catalog" disabled={disabled}><legend>Services &amp; Pricing proposals</legend>
    <div className="catalog-intro"><div><h3>What services will you offer?</h3><p>Start with your vehicle categories, then add a card for each service. Save your draft below to return later.</p></div><span className="catalog-draft-badge">Draft only · Unpublished</span></div>
    <p className="catalog-hint">Prices stay private. Mobile services can be planned here but can’t be booked yet.</p>
    <fieldset className="catalog-categories"><legend>Vehicle categories</legend><p>Use names your customers recognize. Each service needs a positive USD price for every category.</p>
      <div className="catalog-category-grid">{catalog.vehicle_categories.map((c, i)=><div className="setup-category" key={c.key}><label>Category {i + 1} name<input maxLength={255} value={c.name} onChange={e=>onChange({...catalog, vehicle_categories: catalog.vehicle_categories.map(v=>v.key === c.key ? {...v, name: e.target.value} : v)}, services)} /></label><button type="button" className="admin-button admin-button--sm" onClick={()=>onChange({...catalog, vehicle_categories: catalog.vehicle_categories.filter(v=>v.key !== c.key)}, services)}>Remove category {c.name || i + 1}</button></div>)}</div>
      <button type="button" className="admin-button admin-button--sm" disabled={catalog.vehicle_categories.length >= 20} onClick={()=>onChange({...catalog, vehicle_categories: [...catalog.vehicle_categories, {key: `category-${crypto.randomUUID()}`, name: ''}]}, services)}>Add vehicle category</button>
      {catalog.vehicle_categories.length >= 20 && <p>All 20 supported vehicle categories are in use.</p>}
    </fieldset>
    <div className="catalog-list-heading"><h4>Your proposed services <span>({services.length})</span></h4><button ref={addRef} type="button" className="admin-button" disabled={services.length >= 100} onClick={()=>add()}>Add service</button></div>
    {services.length === 0 && <div className="catalog-empty"><strong>Your service list starts here.</strong><p>No services proposed. Configuration is deferred and is not complete. You can save and return later.</p></div>}
    <div className="catalog-service-list">{services.map((s, i)=>{
      const open = expanded === s.key
      const panel = `${id}-${s.key}`
      return <fieldset key={s.key} className="catalog-service-card" aria-label={`Service proposal ${i + 1}`}>
        <legend>Service {i + 1}</legend>
        <div className="catalog-service-heading"><div><h4>{s.name || 'New service'}</h4><p>{s.duration_minutes > 0 ? `${s.duration_minutes} min` : 'Duration needed'} · {s.prices.filter(p=>typeof p.price_cents === 'number' && p.price_cents > 0 && catalog.vehicle_categories.some(c=>c.key === p.category_key)).length}/{catalog.vehicle_categories.length} vehicle prices · {s.location_keys.length} location{s.location_keys.length === 1 ? '' : 's'}</p></div><div className="catalog-card-actions"><button type="button" className="admin-button admin-button--sm" aria-label={`${open ? 'Close editor' : 'Edit'} ${s.name || `service ${i + 1}`}`} aria-expanded={open} aria-controls={panel} onClick={()=>{focusNext.current = !open; setExpanded(open ? null : s.key)}}>{open ? 'Close editor' : 'Edit'}</button><button type="button" className="admin-button admin-button--sm" aria-label={`Remove proposed service ${s.name || i + 1}`} onClick={()=>remove(i)}>Remove</button></div></div>
        <div id={panel} hidden={!open} className="catalog-service-body">
          <ServiceBasics showErrors={showErrors} service={s} nameRef={open ? nameRef : undefined} onChange={next=>change(i, next)} />
          {prices('Shared category prices', s.prices, value=>change(i, {...s, prices: value}))}
          <fieldset><legend>Proposed shop availability</legend><p>Select where you plan to offer this service.</p>{showErrors && !s.location_keys.length && <p className="catalog-field-error">Choose at least one location.</p>}<div className="catalog-location-options">{locations.map(l=><label key={l.key}><input type="checkbox" checked={s.location_keys.includes(l.key)} onChange={e=>change(i, {...s, location_keys: e.target.checked ? [...s.location_keys, l.key] : s.location_keys.filter(k=>k !== l.key)})} />{l.name || l.key}</label>)}</div>{s.location_keys.filter(k=>!locations.some(l=>l.key === k)).map(k=><p key={k} role="alert">Unavailable location: {k}. <button type="button" className="admin-button" onClick={()=>change(i, {...s, location_keys: s.location_keys.filter(v=>v !== k)})}>Clear unavailable service location</button></p>)}</fieldset>
          <details className="catalog-disclosure"><summary>Offering and service options</summary><div className="setup-grid"><label>Offering status<select value={s.status} onChange={e=>change(i, {...s, status: e.target.value})}><option value="planned">Planned offering</option><option value="active">Intended active offering (draft only)</option></select></label><label>Delivery mode<select value={s.delivery_mode} onChange={e=>change(i, {...s, delivery_mode: e.target.value})}><option value="in_shop">At the shop</option><option value="mobile">At the customer's address (not bookable yet)</option><option value="both">Both (mobile not bookable yet)</option></select></label></div></details>
          <details className="catalog-disclosure"><summary>Shop-specific pricing and duration</summary><p>Leave these settings unchanged to use the shared prices, duration and service options.</p>{locations.filter(l=>s.location_keys.includes(l.key)).map(l=>{
            const local = s.overrides.find(o=>o.location_key === l.key)
            function update(next: Override) { change(i, {...s, overrides: s.overrides.map(o=>o.location_key === l.key ? next : o)}) }
            return <fieldset key={l.key}><legend>{l.name || l.key}</legend><label><input type="checkbox" checked={!!local} onChange={e=>change(i, {...s, overrides: e.target.checked ? [...s.overrides, {location_key: l.key, prices: []}] : s.overrides.filter(o=>o.location_key !== l.key)})} />Customize {l.name || l.key}</label>{local && <><div className="setup-grid"><label>Duration override (minutes)<input type="number" min={1} max={1440} step={1} placeholder="Inherit shared duration" value={local.duration_minutes ?? ''} onChange={e=>{const next = {...local}; if (e.target.value) next.duration_minutes = Number(e.target.value); else delete next.duration_minutes; update(next)}} /></label><label>Delivery override<select value={local.delivery_mode || ''} onChange={e=>{const next = {...local}; if (e.target.value) next.delivery_mode = e.target.value; else delete next.delivery_mode; update(next)}}><option value="">Inherit shared mode</option><option value="in_shop">In-shop</option><option value="mobile">Mobile</option><option value="both">Both</option></select></label><label>Offering override<select value={local.status || ''} onChange={e=>{const next = {...local}; if (e.target.value) next.status = e.target.value; else delete next.status; update(next)}}><option value="">Inherit shared status</option><option value="planned">Planned</option><option value="active">Intended active (draft only)</option></select></label></div>{prices('Override category prices', local.prices, value=>update({...local, prices: value}), true)}</>}</fieldset>
          })}{s.overrides.filter(o=>!s.location_keys.includes(o.location_key) || !locations.some(l=>l.key === o.location_key)).map(o=><p key={o.location_key} role="alert">Override references an unavailable shop. <button type="button" className="admin-button" onClick={()=>change(i, {...s, overrides: s.overrides.filter(v=>v.location_key !== o.location_key)})}>Clear unavailable shop override</button></p>)}</details>
        </div>
      </fieldset>
    })}</div>
    {services.length >= 100 && <p>The current draft supports up to 100 services. Edit an existing card or remove an unused proposal before adding another.</p>}
    <details className="catalog-disclosure"><summary>Need a starting point?</summary><p>Use a generic, editable suggestion. This never copies another business's catalog.</p><button type="button" className="admin-button admin-button--sm" disabled={services.length >= 100} onClick={()=>add(true)}>Use exterior-care suggestion</button></details>
    <p className="catalog-hint">Save validates the complete draft. Reviewing or saving does not publish your catalog.</p>
  </fieldset>
}

export function CatalogReview({catalog, services, locations}: {catalog: CatalogDraft; services: ServiceDraft[]; locations: Location[]}) {
  const money = (cents: number | string) => typeof cents === 'number' ? new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format(cents / 100) : 'Price missing or invalid'
  const shop = (key: string) => locations.find(l=>l.key === key)?.name || `Missing ${key}`
  const category = (key: string) => catalog.vehicle_categories.find(c=>c.key === key)?.name || `Missing ${key}`
  return <section aria-label="Catalog review"><h4>Proposed catalog · USD</h4>{services.length === 0 ? <p>Services deferred — not complete.</p> : <ul>{services.map(s=><li key={s.key}><strong>{s.name || 'Service name missing'}</strong> · {s.status} (draft only) · {s.duration_minutes} minutes · {s.delivery_mode.replaceAll('_', ' ')}<p>{s.description || 'Description missing'}</p><p>Shops: {s.location_keys.map(shop).join(', ') || 'None selected'}</p><p>Shared prices: {s.prices.map(p=>`${category(p.category_key)}: ${money(p.price_cents)}`).join('; ') || 'Missing'}</p>{s.overrides.map(o=><p key={o.location_key}>{shop(o.location_key)} overrides: {o.duration_minutes ? `${o.duration_minutes} minutes; ` : ''}{o.delivery_mode || 'shared mode'}; {o.status || 'shared status'}; {o.prices.map(p=>`${category(p.category_key)}: ${money(p.price_cents)}`).join('; ') || 'shared prices'}</p>)}</li>)}</ul>}<p>Draft prices only. Mobile booking and catalog publication are unavailable.</p></section>
}
