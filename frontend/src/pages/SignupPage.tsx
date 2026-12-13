import { useEffect, useRef, useState } from 'react'
import OwnerHeader from '../components/OwnerHeader'
import './platform.css'
import './signup.css'
import FieldHelp from '../components/FieldHelp'
import { useTimezones } from '../components/useTimezones'
import TimezonePicker from '../components/TimezonePicker'

type Details = { business: { name: string; slug: string }; shop: { name: string; slug: string; timezone: string } }
const empty: Details = { business: { name: '', slug: '' }, shop: { name: '', slug: 'main', timezone: '' } }
function identifier(name:string){return name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,255).replace(/-$/,'')}
const messages: Record<number, string> = {
  403: 'Verification expired or could not be confirmed. Start verification again.',
  409: 'That booking website address is taken or the details changed. Try a different address or restart verification.',
  422: 'Check the names, web addresses and shop timezone, then try again.',
  429: 'Too many attempts. Please wait before trying again. New business creation is limited to one per day.',
  503: 'Signup is temporarily unavailable. Please try again later.',
}
export default function SignupPage() {
  const [phase, setPhase] = useState<'loading' | 'verify' | 'form' | 'review' | 'uncertain' | 'success'>('loading')
  const [details, setDetails] = useState<Details>(empty)
  const [created, setCreated] = useState<{business_id:number;shop_id:number;business_name:string}|null>(null)
  const [csrf, setCSRF] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const title = useRef<HTMLHeadingElement>(null)
  const form = useRef<HTMLFormElement>(null)
  const catalog = useTimezones(phase === 'form' || phase === 'review' || phase === 'uncertain')
  const {zones} = catalog
  const [zoneEdited, setZoneEdited] = useState(false)
  const [checked, setChecked] = useState(false)
  const businessEdited = useRef(false), shopEdited = useRef(false)
  const failedAttempt = useRef(new URLSearchParams(window.location.search).has('auth_error'))
  const pending = useRef(false)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    const controller = new AbortController()
    const failed = failedAttempt.current
    const url = new URL(window.location.href)
    url.searchParams.delete('auth_error')
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash)
    fetch('/auth/signup', { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (response.status === 403) {
        if (!controller.signal.aborted) {
          setPhase('verify')
          setMessage(failed ? 'Verification was canceled or could not be completed. Choose an account option below to try again.' : '')
        }
        return
      }
      if (!response.ok) throw new Error('proof unavailable')
      const body = await response.json()
      if (body.completed === true && Number.isInteger(body.data?.business_id) && Number.isInteger(body.data?.shop_id) && typeof body.data?.business_name === 'string') { if(!controller.signal.aborted){setCreated(body.data);setPhase('success')}return }
      if (typeof body.csrf_token !== 'string') throw new Error('invalid proof')
      if (!controller.signal.aborted) { setCSRF(body.csrf_token); setPhase('form') }
    }).catch(() => {
      if (!controller.signal.aborted) {
        setPhase('verify')
        setMessage(failed ? 'Verification was canceled or could not be completed. Please try again.' : 'Signup verification could not be checked. Check your connection and try an account option again.')
      }
    })
    return () => { alive.current = false; controller.abort() }
  }, [])

  useEffect(() => {
    if (phase !== 'loading') title.current?.focus()
  }, [phase])

  async function verify(register = false) {
    if (pending.current) return
    pending.current = true; setBusy(true); setMessage('')
    try {
      const response = await fetch('/auth/signup/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(register ? {mode:'register'} : {}) })
      if (!alive.current) return
      if (!response.ok) { setMessage(messages[response.status] || 'Verification could not start. Please try again.'); return }
      const body = await response.json()
      const destination = new URL(body.redirect_to)
      if (!['http:', 'https:'].includes(destination.protocol)) throw new Error('invalid redirect')
      if (alive.current) window.location.assign(destination.href)
    } catch { if (alive.current) setMessage('Verification could not start. Please try again.') }
    finally { pending.current = false; if (alive.current) setBusy(false) }
  }
  async function submit() {
    if (pending.current) return
    pending.current = true; setBusy(true); setMessage('')
    try {
      const response = await fetch('/auth/signup/business', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-csrf-token': csrf }, body: JSON.stringify(details), redirect: 'error' })
      if (!alive.current) return
      if (!response.ok) {
        setMessage(messages[response.status] || 'The request could not be completed. Please try again.')
        setPhase(response.status === 403 ? 'verify' : 'form')
        return
      }
      const body = await response.json()
      if (!Number.isInteger(body.data?.business_id) || !Number.isInteger(body.data?.shop_id) || typeof body.data?.business_name !== 'string') throw new Error('unconfirmed')
      if (!alive.current) return
      setCreated(body.data); setCSRF(''); setPhase('success')
    } catch {
      if (alive.current) { setPhase('uncertain'); setMessage('We could not confirm the result. Retry the same request safely before starting another signup.') }
    } finally { pending.current = false; if (alive.current) setBusy(false) }
  }
  const validAddress = /^[a-z0-9]+(-[a-z0-9]+)*$/
  const addressHint = 'Use lowercase letters or numbers with single hyphens between words.'
  const { business } = details
  const shop = zoneEdited ? details.shop : {...details.shop, timezone:catalog.suggested}
  const errors = {
    business: !business.name.trim() && 'Enter your business name.',
    businessUrl: !validAddress.test(business.slug) && addressHint,
    shop: !shop.name.trim() && 'Enter a name for your first shop.',
    shopUrl: !validAddress.test(shop.slug) && addressHint,
    timezone: (!shop.timezone.trim() || (zones.length > 0 && !zones.includes(shop.timezone))) && 'Choose a shop timezone from the suggestions.',
  }
  function field(id: keyof typeof errors) {
    return {
      id, required: true, maxLength: 255,
      'aria-invalid': checked && !!errors[id],
      'aria-describedby': checked && errors[id] ? id + '-error' : undefined,
    }
  }
  function feedback(id: keyof typeof errors) {
    return checked && errors[id] && <small className="field-error" id={id + '-error'}>{errors[id]}</small>
  }
  function review() {
    setChecked(true)
    setMessage('')
    if (Object.values(errors).some(Boolean)) {
      // Focus after React has attached the field descriptions.
      requestAnimationFrame(() => form.current?.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus())
      return
    }
    // Freeze the exact reviewed identifier, including a suggested zone.
    setZoneEdited(true)
    setDetails({business, shop})
    setPhase('review')
  }

  const headings = {
    loading: 'Create a business', verify: 'Let’s set up your business', form: 'Tell us about your business',
    review: 'Check your details', uncertain: 'Check your request', success: 'Your business is ready',
  }
  const progress = phase === 'success' ? 3 : phase === 'form' ? 1 : phase === 'review' || phase === 'uncertain' ? 2 : 0
  return <main className="owner-entry signup-page">
    <OwnerHeader signingUp />
    <section className="signup-panel" aria-labelledby="signup-title">
      <ol className="signup-progress" aria-label="Create a business">
        {['Account', 'Business', 'Confirm'].map((label, i) =>
          <li key={label} aria-current={i === progress ? 'step' : undefined} data-done={i < progress}>
            <span aria-hidden="true">{i < progress ? '✓' : i + 1}</span>{label}
          </li>)}
      </ol>
      <h1 tabIndex={-1} ref={title} id="signup-title">{headings[phase]}</h1>
      {message && <p role="alert" className="signup-message">{message}</p>}
      {phase === 'loading' && <p role="status">Checking signup verification…</p>}
      {phase === 'verify' && <>
        <p>Start with the account you’ll use as the Owner. After you verify your email, return here to name your business and first shop.</p>
        <div className="account-choices" aria-busy={busy}>
          <button className="owner-primary" disabled={busy} onClick={() => verify(true)}>Create an account <span aria-hidden="true">→</span></button>
          <button disabled={busy} onClick={() => verify()}>I already have an account</button>
        </div>
        <p className="signup-footnote" role="status">{busy ? 'Connecting securely…' : 'Keycloak handles your password. Signing in here won’t create a business or change one you already own.'}</p>
      </>}
      {phase === 'form' && <form ref={form} noValidate onSubmit={event => { event.preventDefault(); review() }}>
        <p>We suggest web addresses from the names you enter. Edit them if you like. Your booking site will stay offline.</p>
        <fieldset><legend>Your business</legend>
          <div className="signup-pair">
            <div><label htmlFor="business">Business name</label>
              <input {...field('business')} autoComplete="organization" placeholder="Summit Auto Detail" value={business.name}
                onChange={e => setDetails({ ...details, business: { ...business, name: e.target.value, ...(!businessEdited.current ? {slug: identifier(e.target.value)} : {}) } })} />
              {feedback('business')}
            </div>
            <div>
              <div className="signup-field-heading"><label htmlFor="businessUrl">Booking website address</label>
                <FieldHelp label="Booking website address">This reserves an identifier for your future booking site. {addressHint} It won’t publish the site or claim another business.</FieldHelp>
              </div>
              <input {...field('businessUrl')} autoCapitalize="none" spellCheck={false} placeholder="summit-auto-detail" value={business.slug}
                onChange={e => { businessEdited.current = true; setMessage(''); setDetails({ ...details, business: { ...business, slug: e.target.value } }) }} />
              {feedback('businessUrl')}
            </div>
          </div>
        </fieldset>
        <fieldset><legend>First location</legend>
          <div className="signup-pair">
            <div><label htmlFor="shop">Shop name</label>
              <input {...field('shop')} placeholder="Downtown" value={shop.name}
                onChange={e => setDetails({ ...details, shop: { ...shop, name: e.target.value, ...(!shopEdited.current ? {slug: identifier(e.target.value)} : {}) } })} />
              {feedback('shop')}
            </div>
            <div>
              <div className="signup-field-heading"><label htmlFor="shopUrl">Shop web address</label>
                <FieldHelp label="Shop web address">A short name for this location within your business. For example, downtown or north-shop. {addressHint}</FieldHelp>
              </div>
              <input {...field('shopUrl')} autoCapitalize="none" spellCheck={false} placeholder="downtown" value={shop.slug}
                onChange={e => { shopEdited.current = true; setDetails({ ...details, shop: { ...shop, slug: e.target.value } }) }} />
              {feedback('shopUrl')}
            </div>
          </div>
          <TimezonePicker value={shop.timezone} error={checked && errors.timezone || undefined} catalog={catalog}
            onChange={timezone => { setZoneEdited(true); setDetails({...details, shop: {...shop, timezone}}) }} />
        </fieldset>
        <button className="owner-primary" type="submit">Review business <span aria-hidden="true">→</span></button>
      </form>}
      {(phase === 'review' || phase === 'uncertain') && <>
        <dl>
          <dt>Business</dt><dd>{business.name}</dd>
          <dt>Booking website address</dt><dd>{business.slug}</dd>
          <dt>First shop</dt><dd>{shop.name}</dd>
          <dt>Shop web address</dt><dd>{shop.slug}</dd>
          <dt>Timezone</dt><dd>{shop.timezone}</dd>
        </dl>
        <p>You’ll be the Owner of a separate workspace. No other business data will be copied. Online booking stays off.</p>
        <div className="signup-actions">
          {phase === 'review' && <button disabled={busy} onClick={() => setPhase('form')}>Edit details</button>}
          <button className="owner-primary" disabled={busy} onClick={submit}>{busy ? 'Creating…' : phase === 'uncertain' ? 'Retry same request' : 'Create business'}</button>
        </div>
      </>}
      {phase === 'success' && <div role="status">
        <p><strong>{created?.business_name}</strong> and its first shop have been created. You’re the Owner.</p>
        <p>Sign in, choose this business and select <strong>Resume Setup</strong> to plan services, your team and branding. Online booking is still off.</p>
        <a className="owner-primary" href="/auth/login">Sign in to Magnum <span aria-hidden="true">→</span></a>
      </div>}
    </section>
  </main>
}
