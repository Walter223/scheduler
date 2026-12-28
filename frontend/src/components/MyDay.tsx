import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

type Job = {
  id: number
  appointment_id: number
  starts_at: string
  service_name: string
  shop_name: string
  timezone: string
  mobile: boolean
}
type State = { status: 'loading' } | { status: 'denied' } | { status: 'error' } | { status: 'ready'; jobs: Job[] }

export default function MyDay({ businessId }: { businessId: number }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let current: AbortController
    async function load() {
      current?.abort()
      const controller = new AbortController()
      current = controller
      const { signal } = controller
      setState({ status: 'loading' })
      try {
        const jobs: Job[] = []
        let cursor: string | null = null
        do {
          const query = new URLSearchParams({ day: 'today', limit: '100' })
          if (cursor) query.set('cursor', cursor)
          const response = await fetch(`/api/admin/businesses/${businessId}/me/work?${query}`, { signal, cache: 'no-store' })
          if (signal.aborted) return
          if (response.status === 401 || response.status === 403) {
            setState({ status: 'denied' })
            return
          }
          if (!response.ok) throw new Error('work unavailable')
          const { data } = await response.json() as { data: { assignments: Job[]; has_more: boolean; next_cursor: string | null } }
          if (!Array.isArray(data.assignments) || (data.has_more && (!data.next_cursor || data.next_cursor === cursor))) throw new Error('invalid work page')
          jobs.push(...data.assignments)
          cursor = data.has_more ? data.next_cursor : null
        } while (cursor && !signal.aborted)
        if (!signal.aborted) setState({ status: 'ready', jobs })
      } catch {
        if (!signal.aborted) setState({ status: 'error' })
      }
    }
    function restored(event: PageTransitionEvent) { if (event.persisted) void load() }
    void load()
    window.addEventListener('focus', load)
    window.addEventListener('pageshow', restored)
    return () => {
      current?.abort()
      window.removeEventListener('focus', load)
      window.removeEventListener('pageshow', restored)
    }
  }, [businessId, revision])

  if (state.status === 'loading') return <p role="status">Loading today’s jobs…</p>
  if (state.status === 'denied') return <p role="alert">You don’t have access to assigned work for this business.</p>
  if (state.status === 'error') return <>
    <p role="alert">Today’s jobs could not be loaded.</p>
    <button type="button" className="secondary-button" onClick={() => setRevision(value => value + 1)}>Retry loading jobs</button>
  </>
  if (!state.jobs.length) return <p>No jobs are assigned to you today.</p>

  return <ol className="calendar-list" aria-label="Today’s jobs">
    {state.jobs.map(job => <li key={job.id} className="calendar-entry">
      <Link className="calendar-open" to={`/work/${businessId}/${job.appointment_id}`}>
        <span className="calendar-time"><time dateTime={job.starts_at}>
          {new Intl.DateTimeFormat('en-US', { timeZone: job.timezone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(new Date(job.starts_at))}
        </time></span>
        <span className="calendar-summary"><strong>{job.service_name}</strong><span>{job.shop_name}</span></span>
        <span className="calendar-status">{job.mobile ? 'Mobile' : 'In-shop'}</span>
      </Link>
    </li>)}
  </ol>
}
