import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppointmentDestination from '../components/AppointmentDestination'
import SessionControls from '../components/SessionControls'

export default function AssignedJobPage() {
  const { businessId, appointmentId } = useParams()
  const [authenticated, setAuthenticated] = useState(false)
  const business = Number(businessId)
  const appointment = Number(appointmentId)
  const valid = [businessId, appointmentId].every(id => /^[1-9][0-9]*$/.test(id ?? '') && Number.isSafeInteger(Number(id)))

  return (
    <main className="admin-shell">
      <header className="admin-header">
        <h1>Job details</h1>
        <SessionControls onAuthenticationChange={setAuthenticated} />
      </header>
      <section className="admin-content" aria-label="Job details">
        {valid && authenticated && <Link to={`/admin?area=my-day&business=${business}`}>Back to My Day</Link>}
        {!valid ? <p>This job link is invalid.</p> :
          authenticated ? <AppointmentDestination businessId={business} appointmentId={appointment} /> :
            <p>Sign in to view the service destination.</p>}
      </section>
    </main>
  )
}
