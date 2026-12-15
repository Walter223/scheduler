import { useId, useLayoutEffect, useRef } from 'react'
export type StaffProposal = {
  version: number; key: string; name: string; email: string; classification: string; location_keys: string[]
  responsibilities: {business_management: boolean; shop_management_keys: string[]}
  access_roles: {role: string; location_keys: string[]}[]
}
type Location = {key: string; name: string}
export default function StaffEditor({staff, locations, disabled, onChange, showErrors, onLocations}: {onLocations?: () => void; showErrors?: boolean; staff: StaffProposal[]; locations: Location[]; disabled: boolean; onChange: (staff: StaffProposal[])=>void}) {
  const id = useId()
  const add = useRef<HTMLButtonElement>(null)
  const focusAdded = useRef(false)
  useLayoutEffect(() => {
    if (!focusAdded.current) return
    focusAdded.current = false
    document.getElementById(id + '-' + (staff.length - 1) + 'name')?.focus()
  }, [id, staff.length])
  function person(index: number, value: StaffProposal) {onChange(staff.map((p,i)=>i===index?value:p))}
  function choices(label: string, selected: string[], change: (keys:string[])=>void, allowed=locations, linked:string[]=[]) {
    return <fieldset><legend>{label}</legend>
      {!allowed.length && <small>{allowed===locations ? 'Finish a location before assigning people.' : 'Choose an assignment above first.'}</small>}
      {allowed.map(l=><label key={l.key}>
        <input type="checkbox" checked={selected.includes(l.key)} disabled={linked.includes(l.key)}
          onChange={e=>change(e.target.checked?[...selected,l.key]:selected.filter(k=>k!==l.key))}/>{l.name}
      </label>)}
      {linked.length>0 && <small>Clear the shop’s management responsibilities and access requests below before removing its assignment.</small>}
      {selected.filter(k=>!allowed.some(l=>l.key===k)).map(k=><p key={k} role="alert">
        This assignment is unavailable. Check Locations or clear the selection. <button className="admin-button" disabled={linked.includes(k)}
          aria-invalid="true" onClick={()=>change(selected.filter(v=>v!==k))}>Clear unavailable assignment</button>
      </p>)}
    </fieldset>
  }
  return <fieldset className="setup-staff" disabled={disabled}>
    <legend>Who works with you?</legend>
    <p>Plan who works at each shop. This won’t hire anyone, send invitations or give account access.</p>
    {onLocations && <p>Need another shop? <button className="admin-button" onClick={onLocations}>Go to Locations</button></p>}
    {staff.length === 0 && <div className="setup-empty"><strong>Working solo?</strong><p>Continue without a team, or add the people you plan to work with.</p></div>}
    {staff.map((p,i) => {
      const prefix = id + '-' + i
      const duplicate = staff.some((other,n) => i !== n && other.email.toLowerCase() === p.email.toLowerCase())
      const warnings = {
        name: !p.name.trim() && 'Enter a full name.',
        email: !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email) ? 'Enter a work email, including the domain.' : duplicate && 'This email is already on your team.',
        classification: !p.classification && 'Choose what this person does.',
      }
      function field(key: keyof typeof warnings) {
        const error = showErrors && warnings[key]
        return { id: prefix + key, 'aria-invalid': !!error, 'aria-describedby': error ? prefix + key + '-error' : undefined }
      }
      function note(key: keyof typeof warnings) {
        return showErrors && warnings[key] && <small className="field-error" id={prefix + key + '-error'}>{warnings[key]}</small>
      }
      return <fieldset key={p.key} aria-label={`Staff proposal ${i+1}`}>
        <legend>{p.name || `Person ${i+1}`}</legend>
        <div className="setup-grid">
          <div><label htmlFor={prefix+'name'}>Full name</label><input {...field('name')} maxLength={255} value={p.name} onChange={e=>person(i,{...p,name:e.target.value})}/>{note('name')}</div>
          <div><label htmlFor={prefix+'email'}>Work email</label><input {...field('email')} type="email" maxLength={254} value={p.email} onChange={e=>person(i,{...p,email:e.target.value})}/>{note('email')}</div>
          <div><label htmlFor={prefix+'classification'}>Employment classification</label>
            <select {...field('classification')} value={p.classification} onChange={e=>person(i,{...p,classification:e.target.value})}>
              <option value="">Choose a position</option>
              <option value="detailer">Detailer</option><option value="shop_manager">Shop Manager</option>
              <option value="business_manager">Business Manager</option><option value="business_owner">Business Owner</option>
            </select>{note('classification')}
          </div>
        </div>
    {choices('Proposed shop assignments',p.location_keys,keys=>person(i,{...p,location_keys:keys}),locations,
      [...p.responsibilities.shop_management_keys,...p.access_roles.flatMap(role=>role.location_keys)])}
    <details className="staff-access" open={p.responsibilities.shop_management_keys.some(k=>!locations.some(l=>l.key===k)) ||
      p.access_roles.some(r=>r.location_keys.some(k=>!locations.some(l=>l.key===k)) ||
        (showErrors && r.role!=='business_manager' && !r.location_keys.length)) || undefined}>
      <summary>Management &amp; account access{p.access_roles.length ? ` · ${p.access_roles.length} requested` : ' (optional)'}</summary>
      <p>A job title never grants permissions. Any access you request needs separate approval later.</p>
      <fieldset><legend>Intended management responsibilities</legend><label><input type="checkbox" checked={p.responsibilities.business_management} onChange={e=>person(i,{...p,responsibilities:{...p.responsibilities,business_management:e.target.checked}})}/>Business-wide HR / finance responsibility</label>{choices('Shop management responsibility',p.responsibilities.shop_management_keys,keys=>person(i,{...p,responsibilities:{...p.responsibilities,shop_management_keys:keys}}),locations.filter(l=>p.location_keys.includes(l.key)))}</fieldset>
    <fieldset><legend>Proposed application access (separate review required)</legend>{['employee','shop_manager','business_manager'].map(role=>{
      const grant=p.access_roles.find(r=>r.role===role)
      return <fieldset key={role}><legend>{role.replaceAll('_',' ')}</legend><label><input type="checkbox" checked={!!grant} onChange={e=>person(i,{...p,access_roles:e.target.checked?[...p.access_roles,{role,location_keys:[]}]:p.access_roles.filter(r=>r.role!==role)})}/>Request {role.replaceAll('_',' ')} access</label>{grant && role!=='business_manager' && showErrors && !grant.location_keys.length && <p className="field-error">Choose at least one assigned shop for this request.</p>}{grant && role!=='business_manager' && choices('Requested access shops',grant.location_keys,keys=>person(i,{...p,access_roles:p.access_roles.map(r=>r.role===role?{...r,location_keys:keys}:r)}),locations.filter(l=>p.location_keys.includes(l.key)))}{grant && role==='business_manager' && <p>This covers the business. Scheduling requires separate permission.</p>}</fieldset>
    })}</fieldset>
        </details>
        <button className="admin-button admin-button--quiet" onClick={() => {onChange(staff.filter((_,n)=>n!==i)); add.current?.focus()}}>Remove proposed employee {p.name || i+1}</button>
      </fieldset>
    })}
    <button className="admin-button" ref={add} disabled={staff.length >= 100} onClick={()=>{
      focusAdded.current = true
      onChange([...staff,{version:2,key:`staff-${crypto.randomUUID()}`,name:'',email:'',classification:'',location_keys:[],responsibilities:{business_management:false,shop_management_keys:[]},access_roles:[]}])}}>Add proposed employee</button>

  </fieldset>
}
