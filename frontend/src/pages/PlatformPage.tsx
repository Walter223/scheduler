import { Link } from 'react-router-dom'
import OwnerHeader from '../components/OwnerHeader'
import './platform.css'

// Original line drawing for the detailing workspace. No customer or booking data.
function Studio() {
  return <svg className="studio" viewBox="0 0 560 360" aria-hidden="true" fill="none">
    <defs>
      <linearGradient id="paint" x1="0" x2="1" y1="0" y2=".45">
        <stop stopColor="#89f7ff"/><stop offset=".54" stopColor="#60c9ec"/><stop offset="1" stopColor="#a99bff"/>
      </linearGradient>
      <linearGradient id="glass" x1="0" x2=".2" y1="0" y2="1">
        <stop stopColor="#45889f"/><stop offset="1" stopColor="#101928"/>
      </linearGradient>
      <radialGradient id="light">
        <stop stopColor="#4fdfea" stopOpacity=".24"/><stop offset="1" stopColor="#51d4ef" stopOpacity="0"/>
      </radialGradient>
    </defs>
    <ellipse cx="281" cy="192" rx="272" ry="170" fill="url(#light)"/>
    <g stroke="url(#paint)" opacity=".32">
      <path d="M26 272V60h508v212M51 260V83h458v177M0 304h560M60 328l145-68m295 68-145-68M87 94v93m386-93v81"/>
      <path d="M73 74h415M36 281h488" strokeWidth="3"/>
    </g>
    <g stroke="url(#paint)" strokeWidth="2" strokeLinejoin="round">
      <path fill="#0b1320" d="m42 230 8-23 22-14 93-21 74-42q21-10 65-10t79 12l62 26 58 4-3 14 12 20-3 33-22 14-20 2q-1-55-48-55t-50 60H188q0-60-50-60t-48 58l-49-6z"/>
      <path fill="url(#glass)" d="m190 172 59-35q26-14 87-9l-13 40zm142-5 12-38q33 1 78 31z"/>
      <path d="M178 180q101 8 232-9l87-5m-306 73 156-9 24-34-32 8M64 214l30-3 17-14-48 8zm413-36h26l-24 10h-18M51 223h30l-9 10H47m157-49-8 29 7 17m103-46h18" />
      {[139,419].map(x=><g key={x} transform={`translate(${x} 240)`}>
        <circle r="40" fill="#0b1320"/><circle r="30" opacity=".5"/><circle r="7"/>
        {Array.from({length:8},(_,i)=><path key={i} transform={`rotate(${45*i})`} d="m0-7 3-21-11 18" opacity=".65"/>)}
      </g>)}
    </g>
    <path fill="#b8fbff" d="m153 81 4 18 16 4-16 4-4 18-4-18-16-4 16-4zm-29 39 2 10 10 2-10 2-2 10-2-10-10-2 10-2z"/>
  </svg>
}

export default function PlatformPage() {
  return <main className="owner-entry platform-page">
    <OwnerHeader />
    <section className="platform-intro" aria-labelledby="platform-title">
      <div>
        <p className="owner-kicker">For detailing businesses</p>
        <h1 id="platform-title">Your detailing business, <em>in one place.</em></h1>
        <p>Plan your services, organize your team and see the day’s appointments across your shops.</p>
        <Link className="owner-primary" to="/signup">Create a Business <span aria-hidden="true">→</span></Link>
      </div>
      <Studio />
    </section>
    <ol className="platform-stages" aria-label="Getting started">
      <li><h2>Verify your email</h2><p>Create an account or use the one you already have.</p></li>
      <li><h2>Name your first shop</h2><p>Start a separate workspace for your business, even if you work solo.</p></li>
      <li><h2>Build your plan</h2><p>Save your work and return anytime. Setup stays private and doesn’t turn on online booking.</p></li>
    </ol>
    <footer>Looking to book a detail? <Link to="/">Visit Magnum Detailing</Link></footer>
  </main>
}
