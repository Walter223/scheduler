import { useId, useRef, useState, useEffect } from 'react'
import type { CatalogDraft, ServiceDraft } from './CatalogEditor'

type Props = {
  catalog: CatalogDraft
  services: ServiceDraft[]
  showErrors?: boolean
  onChange: (catalog: CatalogDraft, services: ServiceDraft[]) => void
}

export default function VehicleCategories({catalog, services, showErrors, onChange}: Props) {
  const id = useId()
  const rows = catalog.vehicle_categories
  const [confirm, setConfirm] = useState<string | null>(null)
  const [touched, setTouched] = useState<string[]>([])
  const nextFocus = useRef<string | null>(null)
  const inputId = (key: string) => id + '-' + key
  const addId = id + '-add'
  useEffect(() => {
    if (nextFocus.current) document.getElementById(nextFocus.current)?.focus()
    nextFocus.current = null
  }, [rows, confirm])
  function update(next: typeof rows, changed = services) {
    onChange({...catalog, vehicle_categories:next}, changed)
  }
  function remove(index: number) {
    const key = rows[index].key
    const remaining = rows.filter(row => row.key !== key)
    const keep = (price: {category_key:string}) => price.category_key !== key
    nextFocus.current = remaining.length ? inputId(remaining[Math.min(index, remaining.length-1)].key) : addId
    setConfirm(null)
    update(remaining, services.map(service => ({
      ...service, prices:service.prices.filter(keep),
      overrides:service.overrides.map(shop => ({...shop, prices:shop.prices.filter(keep)})),
    })))
  }
  return <fieldset className="catalog-categories">
    <legend>Vehicle categories</legend>
    <p>Use names your customers recognize. Each service needs a price for every category.</p>
    <div className="catalog-category-grid">
      {rows.map(({key,name}, index) => {
        const field = inputId(key)
        const duplicate = rows.some(other => other.key !== key && other.name.trim().toLowerCase() === name.trim().toLowerCase())
        const error = !name.trim() ? 'Enter a category name.'
          : name.trim() !== name ? 'Remove spaces at the beginning or end.'
          : new TextEncoder().encode(name).length > 255 ? 'Shorten this category name.'
          : duplicate ? 'Choose a different name for each category.' : ''
        const invalid = !!error && (showErrors || touched.includes(key) || (duplicate && !!name.trim()))
        const removing = confirm === key
        const count = services.reduce((n,s) => n + Number(s.prices.some(p=>p.category_key===key))
          + s.overrides.filter(shop=>shop.prices.some(p=>p.category_key===key)).length, 0)
        return <div className="setup-category" key={key}>
          <label htmlFor={field}>Category {index+1} name</label>
          <input id={field} maxLength={255} required value={name} aria-invalid={invalid}
            aria-describedby={invalid ? field+'-error' : undefined}
            onBlur={()=>setTouched(current=>current.includes(key) ? current : [...current,key])}
            onChange={e=>update(rows.map(v=>v.key===key ? {...v,name:e.target.value} : v))} />
          {invalid && <small id={field+'-error'} className="catalog-field-error">{error}</small>}
          {removing ? <>
            <p id={field+'-impact'} aria-live="polite">Removing {name || 'this category'} also clears {count} draft {count===1?'price':'prices'}, including any shop overrides for this category.</p>
            <div className="catalog-card-actions">
              <button type="button" className="admin-button" id={field+'-cancel'} aria-describedby={field+'-impact'} onClick={()=>{
                nextFocus.current=field+'-remove'
                setConfirm(null)
              }}>Keep category</button>
              <button type="button" className="admin-button admin-button--danger" aria-describedby={field+'-impact'}
                onClick={()=>remove(index)}>Remove and clear prices</button>
            </div>
          </> : <button type="button" className="admin-button admin-button--sm" id={field+'-remove'}
            aria-label={`Remove category ${name || index+1}`} onClick={()=>{
              if (!count) return remove(index)
              nextFocus.current=field+'-cancel'
              setConfirm(key)
            }}>Remove category</button>}
        </div>
      })}
    </div>
    <button type="button" id={addId} className="admin-button admin-button--sm" disabled={rows.length >= 20} onClick={()=>{
      const key = `category-${crypto.randomUUID()}`
      setConfirm(null)
      nextFocus.current=inputId(key)
      update([...rows,{key,name:''}])
    }}>Add vehicle category</button>
    {rows.length >= 20 && <p>All 20 supported vehicle categories are in use.</p>}
  </fieldset>
}
