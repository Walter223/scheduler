import { useEffect, useRef, useState } from 'react'
import './setup.css'
import OnboardingNavigation from './OnboardingNavigation'
import {onboardingStates, onboardingProgress, setupSteps, stepLabels} from './onboardingProgress'
import type {SetupStep} from './onboardingProgress'
import SetupGuide from './SetupGuide'
import BrandingEditor, {BrandingPreview} from './BrandingEditor'
import StaffEditor from './StaffEditor'
import CatalogEditor, { CatalogReview } from './CatalogEditor'
import type { CatalogDraft, ServiceDraft } from './CatalogEditor'
import type { StaffProposal } from './StaffEditor'
import LocationEditor from './LocationEditor'
import { formatAddress } from '../utils/address'
import { useTimezones } from './useTimezones'
import {assignableLocations,locationErrors,cleanLocationInputs,legacyAddressOnly} from './locationDraft'
import type {Location,Defaults,LocationErrors} from './LocationEditor'
type Proposal = { locations: Location[]; defaults: Defaults; employees: StaffProposal[]; services: ServiceDraft[]; catalog: CatalogDraft; branding: Record<string, unknown> }
type Draft = { address_lookup_enabled?: boolean; revision: number; schema_version: number; state: string; proposal: Proposal; applied: {shops: {id: number; name: string; timezone: string}[]} }
const states:readonly string[] = onboardingStates
// Legacy proposals are only adapted in memory. Missing description/shop scope must
// be explicitly completed; no catalog/domain record or stored receipt is rewritten.
function normalizeCatalog(proposal: Proposal, shops:Draft['applied']['shops']=[]): Proposal {
  if(proposal.locations.length===0&&shops[0])proposal={...proposal,locations:[{key:`shop-${shops[0].id}`,existing_shop_id:shops[0].id,name:shops[0].name,timezone:shops[0].timezone,operating_model:'in_shop'}]}
  if (proposal.catalog) return proposal
  const legacy = proposal.services as unknown as {name: string; duration_minutes: number; price_cents: number}[]
  return {...proposal, catalog: {version: 1, currency: 'USD', vehicle_categories: legacy.length ? [{key: 'legacy-standard', name: 'Standard'}] : []}, services: legacy.map((s, i)=>({version: 2, key: `legacy-service-${i}`, name: s.name, description: '', duration_minutes: s.duration_minutes, status: 'planned', delivery_mode: 'in_shop', location_keys: [], prices: [{category_key: 'legacy-standard', price_cents: s.price_cents}], overrides: []}))}
}
function locationReferences(proposal: Proposal, key: string) {
  const refs = []
  if (proposal.employees.some(p=>p.location_keys.includes(key) || p.responsibilities.shop_management_keys.includes(key)
    || p.access_roles.some(role=>role.location_keys.includes(key)))) refs.push('team assignments')
  if (proposal.services.some(s=>s.location_keys.includes(key) || s.overrides.some(o=>o.location_key===key))) refs.push('services')
  if (proposal.defaults.mobile?.dispatch_location_key === key ||
      proposal.locations.some(l=>l.key!==key && l.mobile?.dispatch_location_key===key)) refs.push('mobile dispatch')
  return refs.join(', ')
}

export default function SetupWorkspace({ businessId }: { businessId: number }) {
  const [guideOpen, setGuideOpen] = useState(false)
  const [guideLoaded, setGuideLoaded] = useState(false)
  const [canBegin, setCanBegin] = useState(false)
  const [guideBusy, setGuideBusy] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const editor = useRef<HTMLDivElement>(null)
  const feedback = useRef<HTMLParagraphElement>(null)
  const focusStep = useRef(false)
  // Resume on entry. A conflict reload in this workspace keeps the section being reviewed.
  const resumedBusiness = useRef<number | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [tab, setTab] = useState<SetupStep>('Business')
  const [message, setMessage] = useState('Loading setup…')
  const [errors,setErrors]=useState<LocationErrors>({})
  const catalog = useTimezones(!!draft)
  const {zones} = catalog
  // During a catalog outage keep previously authorized identifiers usable for assignments.
  const knownZones = zones.length || !draft ? zones : [
    ...draft.applied.shops.map(shop=>shop.timezone),
    ...draft.proposal.locations.map(l=>l.timezone ?? draft.proposal.defaults.timezone ?? ''),
  ]
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [reload, setReload] = useState(0)
  const [conflict, setConflict] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const pending = useRef(false)
  const request = useRef<{body: string; advance: boolean} | null>(null)
  const lifetime = useRef<AbortController | null>(null)
  const path = `/api/admin/businesses/${businessId}/onboarding`
  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    request.current = null
    pending.current = false
    async function load() {
      setBusy(false); setGuideBusy(false); setCanBegin(false); setInvalid(false)
      setErrors({}); setDraft(null); setProposal(null); setMessage('Loading setup…'); setDirty(false); setConflict(false); setUncertain(false)
      try {
        const response = await fetch(path, {cache: 'no-store', signal: controller.signal})
        if (controller.signal.aborted) return
        if (response.status === 404) { setCanBegin(true); setMessage('Begin setup to save private proposals for this business.'); return }
        if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? 'Setup access is unavailable. Sign in again or refresh access.' : 'Setup could not be loaded. Retry when connected.')
        const {data} = await response.json()
        if (controller.signal.aborted) return
        if (data.schema_version !== 1 || !states.includes(data.state) || !Array.isArray(data.proposal?.locations) || !Array.isArray(data.applied?.shops)) throw Error('Unsupported setup response.')
        if (resumedBusiness.current !== businessId) setTab(onboardingProgress(data).active)
        resumedBusiness.current = businessId
        setDraft(data); setProposal(normalizeCatalog({...data.proposal, employees: data.proposal.employees.map((p: Partial<StaffProposal> & {intended_role?: string}, i: number) => ({version:2,key:p.key || `legacy-${i}`,name:p.name || '',email:p.email || '',classification:p.classification || '',location_keys:p.location_keys || [],responsibilities:p.responsibilities || {business_management:false,shop_management_keys:[]},access_roles:p.access_roles || (p.intended_role ? [{role:p.intended_role,location_keys:p.intended_role==='business_manager'?[]:p.location_keys || []}] : [])}))},data.applied.shops)); setDirty(false); setMessage('Saved setup loaded.')
      } catch (error) { if (!controller.signal.aborted) setMessage((error as Error).message) }
    }
    void load()
    return () => controller.abort()
  }, [path, reload, businessId])
  useEffect(() => {
    if (draft && focusStep.current) {
      editor.current?.focus()
      focusStep.current = false
    }
  }, [tab, draft])

  // This includes full-page business switches and the Admin return link.
  // Losing authorization must always unmount the plan without a prompt.
  useEffect(() => {
    if (!draft || !(dirty || busy || guideBusy || uncertain)) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [draft, dirty, busy, guideBusy, uncertain])

  useEffect(() => {
    if (!invalid || busy) return
    const first = editor.current?.querySelector<HTMLElement>('[aria-invalid=true]:not(:disabled)')
    if (!first) {
      feedback.current?.focus()
      return
    }
    const card = first.closest<HTMLElement>('.catalog-service-body[hidden]')
    if (card) {
      card.parentElement?.querySelector<HTMLButtonElement>('button[aria-expanded=false]')?.click()
    }
    for (let el = first.parentElement; el; el = el.parentElement) {
      if (el instanceof HTMLDetailsElement) el.open = true
    }
    const frame = requestAnimationFrame(() => { if (first.isConnected) first.focus() })
    return () => cancelAnimationFrame(frame)
  }, [invalid, busy])

  function select(step: SetupStep) {
    if (step === tab) editor.current?.focus()
    else focusStep.current = true
    setTab(step)
  }

  function edit(next: Proposal) {
    setProposal(next)
    setDirty(true)
    setMessage('Save before leaving this page.')
  }

  function denied() {
    resumedBusiness.current = null
    setGuideOpen(false)
    setGuideLoaded(false)
    setDirty(false)
    request.current = null
    setCanBegin(false)
    setDraft(null)
    setProposal(null)
    setUncertain(false)
    setMessage('Setup access is no longer available. Sign in again or refresh access.')
  }

  async function save(begin = false, advance = false) {
    if (pending.current || guideBusy || conflict || (begin && !canBegin)) return
    const signal = lifetime.current!.signal
    if (!request.current) {
      if (begin) request.current = {body: '{}', advance: true}
      else {
        if (!draft || !proposal || draft.state === 'completed') return
        const submitted = cleanLocationInputs(proposal)
        // Saving validates the entire proposal, including steps edited earlier.
        const state = advance ? onboardingProgress(draft).nextState : draft.state
        const requireLocations = advance && state !== draft.state && state !== 'locations'
        const issues = locationErrors(submitted.locations, submitted.defaults, zones, requireLocations)
        setErrors(issues)
        if (Object.keys(issues).length) {
          setMessage('Location details were not saved. Check the highlighted fields.')
          if (tab !== 'Locations') setTab('Locations')
          return
        }
        const eligible = assignableLocations(submitted.locations, submitted.defaults, knownZones, draft.applied.shops)
        if (submitted.employees.some(person=>person.location_keys.some(key=>!eligible.some(l=>l.key===key)))) {
          setMessage('Draft not saved. Complete the assigned locations or clear the unavailable assignments.')
          setInvalid(true)
          select('Staff')
          return
        }
        const confirm = advance && tab === 'Review' && (draft.state === 'review' || draft.state === 'ready_to_publish')
        const body = JSON.stringify({
          revision: draft.revision, request_id: crypto.randomUUID(), state, proposal: submitted,
          ...(confirm ? { confirm_review: true } : {}),
        })
        request.current = {body, advance}
      }
    }
    const attempt = request.current
    pending.current = true
    setBusy(true)
    setInvalid(false)
    setMessage('Saving…')
    try {
      const status = await fetch('/api/me', {cache: 'no-store', signal})
      if (signal.aborted) return
      if (status.status === 401 || status.status === 403) return denied()
      if (!status.ok) throw Error('Session check unavailable')
      const session = await status.json()
      if (signal.aborted) return
      if (session.authenticated === false) return denied()
      if (!session.authenticated || !session.csrf_token) throw Error('Session check unavailable')
      const response = await fetch(path, {
        method: begin ? 'POST' : 'PUT', signal, body: attempt.body,
        headers: {'Content-Type': 'application/json', 'x-csrf-token': session.csrf_token},
      })
      if (signal.aborted) return
      if (response.status === 401 || response.status === 403) return denied()
      if (response.status === 409) {
        setConflict(true)
        setUncertain(false)
        setMessage('Another save changed this draft. Reload the saved version before editing.')
        return
      }
      if (response.status >= 500) throw Error('Save unconfirmed')
      if (!response.ok) {
        request.current = null
        setUncertain(false)
        setInvalid(true)
        const hints: Record<SetupStep, string> = {
          Business: 'Check the first shop and any changes in other steps.',
          Locations: 'Check the location names, timezones and service areas.',
          Staff: 'Check each name, work email, classification and selected shop.',
          Services: proposal?.services.length ? 'Check category names, prices, duration and shop selections.'
            : 'Add at least one service to continue, or save your draft for later.',
          Branding: 'Check your display name, contact details, colors and style.',
          Review: 'Check locations, team details, service prices and branding before confirming.',
        }
        setMessage(response.status === 413 ? 'Draft not saved. Shorten your entries and try again.'
          : begin ? 'Could not begin setup. Check your connection and try again.'
          : 'Draft not saved. ' + hints[tab] + ' Saving checks all steps.')
        return
      }
      const {data} = await response.json()
      if (signal.aborted) return
      if (data.schema_version !== 1 || !states.includes(data.state)) throw Error('Unsupported setup response')
      const next = normalizeCatalog(data.proposal, data.applied.shops)
      if (attempt.advance) {
        focusStep.current = true
        setTab(onboardingProgress(data).active)
      }
      resumedBusiness.current = businessId
      setDraft(data)
      setProposal(next)
      setCanBegin(false)
      setDirty(false)
      setInvalid(false)
      setUncertain(false)
      request.current = null
      setMessage('Saved to this business.')
    } catch {
      if (!signal.aborted) {
        setUncertain(true)
        setMessage('We couldn’t confirm the save. Retry the same request before making changes.')
      }
    } finally {
      if (!signal.aborted) {
        pending.current = false
        setBusy(false)
      }
    }
  }

  const saving = busy || guideBusy
  const locked = saving || conflict || uncertain || draft?.state === 'completed'
  const status = <p ref={feedback} tabIndex={-1} role="status" className="setup-feedback"
    data-warning={invalid || conflict || uncertain || Object.keys(errors).length > 0}>{message}</p>
  if (!draft || !proposal) return <section className="setup-workspace setup-start" aria-label="Business setup">
    <span className="setup-kicker">Private workspace</span>
    <h2>{canBegin ? 'Make a plan for your business' : 'Business setup'}</h2>
    {canBegin && <p>We’ll start with your existing shop. You can plan locations, services and branding, with or without a team. Save a draft to pick up where you left off.</p>}
    {status}
    {canBegin && !conflict
      ? <button className="admin-button setup-primary" disabled={busy} onClick={() => save(true)}>{busy ? 'Starting…' : uncertain ? 'Retry identical save' : 'Begin setup'}</button>
      : message !== 'Loading setup…' && <button className="admin-button" onClick={() => setReload(v => v + 1)}>Retry loading</button>}
    {canBegin && <small>Private drafts don’t change live shops or turn on online booking.</small>}
  </section>

  const teamLocations = tab === 'Staff'
    ? assignableLocations(proposal.locations, proposal.defaults, knownZones, draft.applied.shops) : []
  const progress = onboardingProgress(draft)
  const current = progress.active === tab
  const action = draft.state === 'review' ? 'Confirm draft review'
    : draft.state === 'ready_to_publish' ? 'Finish setup review'
    : tab === 'Staff' && !proposal.employees.length ? 'Continue without a team' : 'Save and continue'
  return <section className="setup-workspace setup-layout" aria-label="Business setup">
    <OnboardingNavigation draft={draft} selected={tab} onSelect={select} disabled={saving || uncertain} />
    <div className="setup-column">
      <div className="setup-sheet" ref={editor} tabIndex={-1} role="region" aria-label={stepLabels[tab]} aria-busy={busy}>
        <div className="setup-sheet-header">
          <span className="setup-kicker">{setupSteps.indexOf(tab) + 1} / {setupSteps.length} · {stepLabels[tab]}</span>
          <span className="setup-badge" data-dirty={dirty}>{progress.finished ? 'Read only' : busy ? 'Saving…' : dirty ? 'Unsaved changes' : 'Private draft'}</span>
        </div>
        {tab === 'Business' && <>
          <h2>Your workspace is open</h2>
          <p>Check the shop you want to plan for. We’ll use its existing details and keep your edits private.</p>
          <ul className="setup-shop-list">{draft.applied.shops.map(shop => {
            const included = proposal.locations.some(l => l.existing_shop_id === shop.id)
            return <li key={shop.id}>
              <div><strong>{shop.name}</strong><small>{shop.timezone.replaceAll('_',' ')}</small></div>
              <button className="admin-button" aria-label={`Configure ${shop.name}`} disabled={locked || included}
                onClick={() => edit({...proposal, locations: [...proposal.locations, {
                  key: `shop-${shop.id}`, existing_shop_id: shop.id, name: shop.name, timezone: shop.timezone, operating_model: 'in_shop',
                }]})}>{included ? '✓ Included' : 'Include shop'}</button>
            </li>
          })}</ul>
          <p>You can add more locations in the next step. Saving won’t create a second shop.</p>
        </>}
        {tab === 'Locations' && <LocationEditor lookup={draft.address_lookup_enabled && !locked ? {path:path + '/address-lookup', denied} : undefined} locations={proposal.locations} defaults={proposal.defaults} shops={draft.applied.shops}
          disabled={locked} errors={errors} catalog={catalog} referencedBy={key=>locationReferences(proposal,key)}
          onChange={locations => { setErrors({}); edit({...proposal, locations}) }}
          onDefaults={defaults => { setErrors({}); edit({...proposal, defaults}) }} />}
        {tab === 'Staff' && <StaffEditor staff={proposal.employees} locations={teamLocations} disabled={locked}
          onLocations={() => select('Locations')}
          showErrors={invalid} onChange={employees => edit({...proposal, employees})} />}
        {tab === 'Services' && <CatalogEditor catalog={proposal.catalog} services={proposal.services}
          locations={proposal.locations} disabled={locked} showErrors={invalid}
          onChange={(catalog, services) => edit({...proposal, catalog, services})} />}
        {tab === 'Branding' && <BrandingEditor value={proposal.branding as Record<string,string>} disabled={locked}
          showErrors={invalid} onChange={branding => edit({...proposal, branding})} />}
        {tab === 'Review' && <SetupReview proposal={proposal} finished={progress.finished}
          confirmed={draft.state === 'ready_to_publish'} dirty={dirty} onSelect={select} locked={locked} />}
        <div className="setup-save" data-dirty={dirty}>
          {status}
          <div className="setup-actions">
            {tab !== 'Business' && <button className="admin-button admin-button--quiet" disabled={saving || uncertain}
              onClick={() => select(setupSteps[setupSteps.indexOf(tab) - 1])}>Back</button>}
            {conflict ? <>
              <button className="admin-button" disabled>Save draft</button>
              <button className="admin-button setup-primary" onClick={() => setReload(v => v + 1)}>Discard local edits and reload</button>
            </>
              : !progress.finished && <>
                <button className="admin-button" disabled={saving} onClick={() => save()}>{busy ? 'Saving…' : uncertain ? 'Retry identical save' : 'Save draft'}</button>
                {!uncertain && (current
                  ? <button className="admin-button setup-primary" disabled={locked} onClick={() => save(false, true)}>{action}</button>
                  : <button className="admin-button setup-primary" disabled={locked} onClick={() => select(progress.active)}>Continue setup: {stepLabels[progress.active]}</button>)}
              </>}
          </div>
        </div>
      </div>
      {!progress.finished && <details className="setup-helper" open={guideOpen} onToggle={event => {
        setGuideOpen(event.currentTarget.open)
        if (event.currentTarget.open) setGuideLoaded(true)
      }}>
        <summary>Guided setup assistant</summary>
        {(guideOpen || guideLoaded) && <SetupGuide key={draft.revision} revision={draft.revision} businessId={businessId} proposal={proposal as unknown as Record<string,unknown>}
          disabled={busy || conflict || uncertain} onBusy={setGuideBusy} onDenied={denied}
          onRevision={revision => setDraft(d => d ? {...d, revision} : d)} onApproved={() => setReload(v => v + 1)} />}
      </details>}
    </div>
  </section>
}

function SetupReview({proposal, confirmed, finished, dirty, onSelect, locked}: {
  proposal: Proposal; confirmed: boolean; finished: boolean; dirty: boolean; onSelect: (step: SetupStep) => void; locked: boolean
}) {
  const shop = (key?: string) => proposal.locations.find(l => l.key === key)?.name || 'Location missing'
  const count = (size: number, singular: string) => `${size} ${singular}${size === 1 ? '' : 's'}`
  const editLabels = { Locations: 'Edit locations', Staff: 'Edit team', Services: 'Edit services', Branding: 'Edit branding' }
  const modes: Record<string,string> = {in_shop: 'At the shop', mobile: 'Mobile', both: 'Shop and mobile'}
  return <div className="setup-review">
    <h2>{finished ? 'Your setup plan is saved' : confirmed ? 'Finish your review' : 'Check your plan'}</h2>
    <p>{finished ? 'This plan is now read-only.' : confirmed ? 'Finishing makes your plan read-only. Check your changes before you finish.' : 'Review your choices before confirming the draft.'} No invitations have been sent. Online booking stays off.</p>
    <p className="setup-summary">{count(proposal.locations.length, 'location')} · {count(proposal.employees.length, 'team member')} · {count(proposal.services.length, 'service')}</p>
    {dirty && <p>Includes unsaved changes.</p>}
    {(['Locations','Staff','Services','Branding'] as const).map(step => <section key={step}>
      <div className="setup-sheet-header"><h3>{stepLabels[step]}</h3>
        {!finished && <button disabled={locked} className="admin-button admin-button--sm" onClick={() => onSelect(step)}>{editLabels[step]}</button>}
      </div>
      {step === 'Locations' && proposal.locations.map(l => {
        const mobile = {...proposal.defaults.mobile, ...l.mobile}
        const mode = l.operating_model || proposal.defaults.operating_model
        return <article key={l.key}>
          <strong>{l.name}</strong>
          <p>{(l.timezone ?? proposal.defaults.timezone) || 'Timezone missing'} · {modes[mode || ''] || 'Choose how you work'}</p>
          {l.address && <p>Original address (private) · {l.address}</p>}
          {!legacyAddressOnly(l) && <>
            {mode !== 'mobile' && <p>Shop address · {l.shop_address ? formatAddress(l.shop_address) : 'Address missing'}</p>}
            {mode !== 'in_shop' && <p>Private dispatch base · {l.dispatch_address ? formatAddress(l.dispatch_address) : 'Address missing'}</p>}
          </>}
          {mode !== 'in_shop' && <p>Areas: {mobile.service_areas?.join(', ') || 'Not specified'} · Starts at {mobile.dispatch_source === 'this_location' ? l.name : shop(mobile.dispatch_location_key)} · Travel time: {mobile.travel_buffer_minutes ?? '—'} min</p>}
        </article>
      })}
      {step === 'Staff' && (!proposal.employees.length ? <p>No team planned.</p> : proposal.employees.map(p =>
        <article key={p.key}><strong>{p.name} · {p.classification.replaceAll('_',' ')}</strong>
          <p>{p.email} · {p.location_keys.map(shop).join(', ') || 'No shops assigned'}</p>
          <p>Management: {[...(p.responsibilities.business_management ? ['Business HR and finance'] : []), ...p.responsibilities.shop_management_keys.map(shop)].join(', ') || 'None'}</p>
          <p>Requested access: {p.access_roles.map(r => r.role.replaceAll('_',' ') + ' (' + (r.role === 'business_manager' ? 'business-wide' : r.location_keys.map(shop).join(', ')) + ')').join(', ') || 'None'}</p>
        </article>))}
      {step === 'Services' && <CatalogReview catalog={proposal.catalog} services={proposal.services} locations={proposal.locations} />}
      {step === 'Branding' && (proposal.branding.preset ? <BrandingPreview value={proposal.branding as Record<string,string>}/> : <p>Choose a style in Branding to preview your site.</p>)}
    </section>)}
    <p>These plans have not been applied to your live business.</p>
  </div>
}
