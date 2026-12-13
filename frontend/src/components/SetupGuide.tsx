import {useEffect, useRef, useState, useEffectEvent} from 'react'

type Guide = {
  revision: number
  history: {action:string; topic:string; revision:number}[]
  pending?: {topic:string; proposal:Record<string,unknown>}
}
const topics: Record<string, string[]> = {
  locations:['locations','defaults'], staff:['employees'], services:['services','catalog'], branding:['branding'],
}
type GuideProps = {
  disabled?: boolean
  revision?: number
  onBusy?: (v:boolean)=>void
  onDenied?: ()=>void
  businessId: number
  proposal: Record<string,unknown>
  onRevision: (revision:number)=>void
  onApproved: ()=>void
}

function section(topic:string, proposal:GuideProps['proposal']) {
  return Object.fromEntries(topics[topic].filter(k => k in proposal).map(k => [k, proposal[k]]))
}

export default function SetupGuide({businessId, proposal, revision, onRevision, onApproved, onDenied, onBusy, disabled}:GuideProps) {
  const [guide,setGuide] = useState<Guide|null>(null)
  const [topic,setTopic] = useState('locations')
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [uncertain,setUncertain] = useState(false)
  const request = useRef<string|null>(null)
  const pending = useRef(false)
  const path = `/api/admin/businesses/${businessId}/onboarding/guide`
  const deny = useEffectEvent(()=>onDenied?.())
  const lifetime = useRef<AbortController|null>(null)
  useEffect(()=>{
    const controller = new AbortController()
    lifetime.current = controller
    request.current = null
    const {signal} = controller
    async function load() {
      try {
        const response = await fetch(path,{cache:'no-store',signal})
        if (signal.aborted) return
        if (response.status===401 || response.status===403) return deny()
        if (!response.ok) throw Error()
        const {data} = await response.json()
        if (signal.aborted) return
        if (!Array.isArray(data?.history) || !Number.isInteger(data?.revision)) throw Error()
        if (revision !== undefined && revision !== data.revision) {
          setError('The plan changed. Reload setup before reviewing changes.')
          return
        }
        setGuide(data)
      } catch {
        if (!signal.aborted) setError('Guided setup could not load. Reload to retry.')
      }
    }
    void load()
    return () => controller.abort()
  },[path,revision])

  async function send(action:'propose'|'approve'|'discard') {
    if (disabled || pending.current || !guide) return
    pending.current = true
    onBusy?.(true)
    setBusy(true)
    setError('')
    const signal = lifetime.current!.signal
    request.current ||= JSON.stringify({
      action, topic:guide.pending?.topic || topic,
      proposal:action==='propose' ? section(topic,proposal) : null,
      revision:guide.revision, request_id:crypto.randomUUID(),
    })
    try {
      const session = await fetch('/api/me',{cache:'no-store',signal})
      if (signal.aborted) return
      if (session.status===401 || session.status===403) return onDenied?.()
      if (!session.ok) throw Error()
      const me = await session.json()
      if (signal.aborted) return
      if (!me.authenticated || !me.csrf_token) return onDenied?.()
      const response = await fetch(path,{
        method:'POST', signal, headers:{'Content-Type':'application/json','x-csrf-token':me.csrf_token},
        body:request.current,
      })
      if (signal.aborted) return
      if (response.status===401 || response.status===403) return onDenied?.()
      if (response.status>=500) throw Error()
      if (!response.ok) {
        request.current=null
        setUncertain(false)
        if (response.status===409) {
          setGuide(null)
          setError('The plan changed. Reload setup and review again.')
        } else setError('Check the fields in this section before proposing again.')
        return
      }
      const {data}=await response.json()
      if (signal.aborted) return
      const approved = JSON.parse(request.current).action==='approve'
      request.current=null
      setUncertain(false)
      setGuide(data)
      // A receipt replay can return a newer revision saved by another Owner.
      if (approved || data.revision !== guide.revision+1) onApproved()
      else onRevision(data.revision)
    } catch {
      if (!signal.aborted) {
        setUncertain(true)
        setError('We couldn’t confirm this change. Retry the same request.')
      }
    } finally {
      pending.current=false
      if (!signal.aborted) {
        onBusy?.(false)
        setBusy(false)
      }
    }
  }
  const locked=disabled || busy || uncertain
  return <section aria-label="Guided setup assistant">
    <p>Choose a section to review the edits you entered above. Approving replaces that part of the saved draft and reloads the plan. Save changes to other sections first. Never enter passwords or private account details.</p>
    {error && <p role="alert">{error}</p>}
    {guide && <>
      <ol aria-label="Conversation history">{guide.history.map((h,i)=>
        <li key={i}>You: {h.action} {h.topic} · revision {h.revision}</li>)}</ol>
      <p>Which part of your plan would you like to check?</p>
      <label>Setup topic<select disabled={locked || !!guide.pending} value={guide.pending?.topic || topic} onChange={e=>setTopic(e.target.value)}>
        {Object.keys(topics).map(t=><option key={t}>{t}</option>)}
      </select></label>
      {guide.pending ? <>
        <h4>Proposed {guide.pending.topic} changes — not saved to the onboarding proposal</h4>
        <pre className="guide-proposal">{JSON.stringify(section(guide.pending.topic,guide.pending.proposal),null,2)}</pre>
        <button className="admin-button" disabled={locked} onClick={()=>send('approve')}>Approve proposed changes</button>
        <button className="admin-button" disabled={locked} onClick={()=>send('discard')}>Discard proposal</button>
      </> : <button className="admin-button" disabled={locked} onClick={()=>send('propose')}>Propose current editor changes</button>}
      {uncertain && !busy && <button className="admin-button" disabled={disabled} onClick={()=>send('propose')}>Retry identical guide request</button>}
    </>}
  </section>
}
