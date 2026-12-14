import {useId,useRef,useEffect,useLayoutEffect} from 'react'
import type {TimezoneCatalog} from './useTimezones'
import TimezonePicker from './TimezonePicker'
import './location-editor.css'
import type {Lookup} from './PlaceSearch'
import AddressFields from './AddressFields'
import { legacyAddressOnly } from './locationDraft'
import type {Location,Defaults,Mobile,LocationErrors} from './locationDraft'
export type {Location,Defaults,Mobile,LocationErrors} from './locationDraft'
export default function LocationEditor({lookup,locations,defaults,shops,disabled,errors,onChange,onDefaults,catalog,referencedBy}:{lookup?:Lookup;locations:Location[];defaults:Defaults;shops:{id:number;name:string;timezone:string}[];disabled:boolean;errors:LocationErrors;onChange:(l:Location[])=>void;onDefaults:(d:Defaults)=>void;catalog:TimezoneCatalog;referencedBy?:(key:string)=>string}){
 const id=useId(),root=useRef<HTMLDivElement>(null)
 const focusAdded=useRef(false)
 useLayoutEffect(()=>{
  if(!focusAdded.current)return
  focusAdded.current=false
  document.getElementById(id+'-shop-'+(locations.length-1))?.focus()
 },[id,locations.length])
 useEffect(()=>{
  if(!Object.keys(errors).length)return
  const first=root.current?.querySelector<HTMLElement>('[aria-invalid=true]')
  const details=first?.closest('details')
  if(details)details.open=true
  first?.focus()
 },[errors])
 const update=(i:number,l:Location)=>onChange(locations.map((old,n)=>n===i?l:old))
 return <div ref={root} className="location-editor"><header><h3>Where will you serve customers?</h3><p>These choices do not change live shops or enable mobile booking.</p></header>
 {errors.server&&<p role="alert" className="location-error">{errors.server}</p>}
 {locations.map((l,i)=>{
  const model=l.operating_model||defaults.operating_model||'in_shop',mobile={...defaults.mobile,...l.mobile}
  const changeMobile=(m:Mobile)=>update(i,{...l,mobile:m})
  const references=!l.existing_shop_id && referencedBy?.(l.key)
  const error=(field:string)=>errors[`${l.key}-${field}`]
  const note=(field:string)=>error(field)?<p id={`${id}-${i}-${field}`} className="location-error" role="alert">{error(field)}</p>:null
  return <fieldset disabled={disabled} key={l.key} aria-label={`Location ${i+1}`}><legend>{i===0?'Your first location':`Location ${i+1}`}{l.existing_shop_id?' · Existing shop':' · Proposed location'}</legend>
   <label>Location name<input id={id+'-shop-'+i} maxLength={255} value={l.name} placeholder="For example, North Studio" aria-invalid={!!error('name')} aria-describedby={error('name')?`${id}-${i}-name`:undefined} onChange={e=>update(i,{...l,name:e.target.value})}/></label>{note('name')}
   <fieldset className="location-modes"><legend>How will customers receive services?</legend>{[['in_shop','At our shop','Customers bring their vehicle to you.'],['mobile','We travel to customers','Plan the areas your mobile team serves.'],['both','Both','Offer in-shop service and plan mobile work.']].map(([value,title,description])=><label key={value} data-selected={model===value}><input type="radio" name={`${id}-${i}-model`} value={value} checked={model===value} onChange={()=>update(i,{...l,operating_model:value})}/><span><strong>{title}</strong><small>{description}</small></span></label>)}</fieldset>{note('operating_model')}
   {l.address && <div className="previous-address">
     <strong>Original address</strong>
     <p>{l.address}</p>
     <small>This earlier entry has no assigned purpose. It stays private.</small>
     {legacyAddressOnly(l) && <button type="button" className="admin-button" onClick={() => update(i, {
       ...l, [model === 'mobile' ? 'dispatch_address' : 'shop_address']: { country_code: 'US' }
     })}>Enter structured addresses</button>}
     {note('address')}
   </div>}
   {!legacyAddressOnly(l) && (['shop_address', 'dispatch_address'] as const).map(purpose => {
     const shop = purpose === 'shop_address'
     const active = shop ? model !== 'mobile' : model !== 'in_shop'
     const value = l[purpose]
     if (!active && !value) return null
     const legend = shop ? 'Shop address' : 'Private dispatch base'
     const fields = <AddressFields lookup={active ? lookup : undefined} key={purpose} legend={legend}
       hint={shop ? 'Where customers bring their vehicle. This draft is unpublished.' : 'Private location for mobile planning. Never shown to customers.'}
       value={value ?? { country_code: 'US' }}
       error={field => error(purpose + '.' + field)}
       onChange={address => update(i, { ...l, [purpose]: address })} />
     return active ? fields : <details key={purpose}><summary>{legend} · kept for later</summary>{fields}</details>
   })}
   <div className="location-fields"><div><TimezonePicker helpText="Search by city or region. This choice stays in your plan." label="Location timezone" value={l.timezone??defaults.timezone??''} error={error('timezone')} catalog={catalog} onChange={timezone=>update(i,{...l,timezone})} />
    {defaults.timezone && l.timezone !== undefined && <button type="button" className="admin-button" onClick={()=>{
      const next={...l}
      delete next.timezone
      update(i,next)
    }}>Use shared timezone</button>}
    {defaults.timezone && l.timezone === undefined && <small>Uses your shared timezone.</small>}</div></div>
   {(model!=='in_shop'||Object.keys(l.mobile||{}).length>0)&&<details className="location-mobile" open={model!=='in_shop'}><summary>Mobile service planning{model==='in_shop'?' · saved for later':''}</summary><h4>Plan your mobile service area</h4><p>Planning only: travel-aware availability and public mobile booking are not enabled.</p><label>Cities or service areas (one per line)<textarea rows={2} value={(mobile.service_areas||[]).join('\n')} aria-invalid={!!error('areas')} onChange={e=>changeMobile({...mobile,service_areas:e.target.value.split('\n')})}/></label>{note('areas')}<div className="location-fields"><div><label>Where does your team start?<select aria-invalid={!!error('dispatch')} value={mobile.dispatch_source||''} onChange={e=>{const m={...mobile,dispatch_source:e.target.value};if(e.target.value!=='location_key')delete m.dispatch_location_key;changeMobile(m)}}><option value="">Choose starting point</option><option value="this_location">This location</option><option value="location_key">Another planned location</option></select></label>{mobile.dispatch_source==='location_key'&&<label>Starting location<select value={mobile.dispatch_location_key||''} onChange={e=>changeMobile({...mobile,dispatch_location_key:e.target.value})}><option value="">Choose location</option>{locations.map(x=><option key={x.key} value={x.key}>{x.name}</option>)}</select></label>}{note('dispatch')}</div><div><label>Extra travel time (minutes)<input type="number" aria-invalid={!!error('buffer')} min={0} max={240} value={mobile.travel_buffer_minutes??''} onChange={e=>{const m={...mobile};if(e.target.value==='')delete m.travel_buffer_minutes;else m.travel_buffer_minutes=Number(e.target.value);changeMobile(m)}}/></label><small>Proposed travel allowance, from 0 to 240 minutes. Not used by booking yet.</small>{note('buffer')}</div></div></details>}
   {references && <p className="location-hint">Before removing this location, update {references}.</p>}
   {!l.existing_shop_id&&<button disabled={!!references} className="admin-button" onClick={()=>onChange(locations.filter((_,n)=>n!==i))}>Remove planned location {l.name||i+1}</button>}
  </fieldset>
 })}
 <button className="admin-button" disabled={disabled||locations.length>=20} onClick={()=>{
   focusAdded.current=true
   onChange([...locations,{key:`new-${crypto.randomUUID()}`,name:'',...(defaults.timezone?{}:{timezone:catalog.suggested}),...(defaults.operating_model?{}:{operating_model:'in_shop'})}])
 }}>Add another planned location</button>
 <details><summary>Shared settings & existing shops</summary><p>Existing inherited values are preserved. Choose a local value above to override it.</p><fieldset disabled={disabled}>
 <TimezonePicker catalog={catalog} label="Shared timezone" error={errors.sharedZone} optional value={defaults.timezone||''} helpText="Applies to locations that use the shared setting." onChange={timezone=>{
   const next={...defaults}
   if(timezone)next.timezone=timezone
   else delete next.timezone
   onDefaults(next)
 }}/>
 </fieldset><label>Shared service mode<select disabled={disabled} value={defaults.operating_model||''} onChange={e=>{const d={...defaults};if(e.target.value)d.operating_model=e.target.value;else delete d.operating_model;onDefaults(d)}}><option value="">No shared mode</option><option value="in_shop">At our shop</option><option value="mobile">We travel to customers</option><option value="both">Both</option></select></label>{shops.filter(s=>!locations.some(l=>l.existing_shop_id===s.id)).map(s=><button key={s.id} disabled={disabled} className="admin-button" onClick={()=>onChange([...locations,{key:`shop-${s.id}`,existing_shop_id:s.id,name:s.name,timezone:s.timezone,operating_model:'in_shop'}])}>Plan setup for {s.name}</button>)}</details>
 </div>
}
