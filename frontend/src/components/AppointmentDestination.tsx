import { useEffect, useState } from 'react'
import { formatAddress, isAddress } from '../utils/address'
import type { Address } from '../utils/address'

type Destination = { destination_address: Address | null; arrival_instructions: string | null }

export default function AppointmentDestination({ businessId, appointmentId }: {
  businessId: number; appointmentId: number
}) {
  const path = `/api/admin/businesses/${businessId}/appointments/${appointmentId}/destination`
  return <DestinationRead key={path} path={path} />
}

function DestinationRead({ path }: { path: string }) {
  const [destination, setDestination] = useState<Destination | null>(null)
  const [status, setStatus] = useState('Loading service destination…')
  useEffect(() => {
    let request: AbortController
    async function load() {
      request?.abort()
      const controller = new AbortController()
      request = controller
      setDestination(null)
      setStatus('Loading service destination…')
      try {
        const response = await fetch(path, { cache: 'no-store', signal: controller.signal })
        if (controller.signal.aborted) return
        if (response.status === 401 || response.status === 403) {
          setStatus(response.status === 401 ? 'Sign in to view this job.' : 'Destination access is unavailable.')
          return
        }
        if (!response.ok) throw new Error('Destination unavailable')
        const { data } = await response.json() as { data: Destination }
        if (controller.signal.aborted) return
        if (!data || !(data.destination_address === null || isAddress(data.destination_address)) ||
          !(data.arrival_instructions === null || typeof data.arrival_instructions === 'string')) throw new Error('Invalid destination')
        setDestination(data)
        setStatus('')
      } catch {
        if (!controller.signal.aborted) setStatus('The service destination could not be loaded.')
      }
    }
    function restored(event: PageTransitionEvent) { if (event.persisted) void load() }
    void load()
    window.addEventListener('focus', load)
    window.addEventListener('pageshow', restored)
    return () => {
      request?.abort()
      window.removeEventListener('focus', load)
      window.removeEventListener('pageshow', restored)
    }
  }, [path])

  if (status) return <p role="status">{status}</p>
  if (!destination?.destination_address) return null
  return (
    <section aria-label="Service destination" className="appointment-destination">
      <h4>Service destination</h4>
      <p>{formatAddress(destination.destination_address)}</p>
      {destination.arrival_instructions && <><h5>Arrival instructions</h5><p>{destination.arrival_instructions}</p></>}
    </section>
  )
}
