import { Link } from 'react-router-dom'

export default function OwnerHeader({ signingUp = false }: { signingUp?: boolean }) {
  return <header className="owner-header">
    <Link className="owner-mark" to="/platform" aria-label="Magnum platform">
      <svg aria-hidden="true" width="36" height="28" viewBox="0 0 36 28" fill="currentColor">
        <path d="M0 25 8 3h5L5 25zm9 0 8-22h5l1 12L31 3h5l-8 22h-5l4-10-7 10h-2l-1-10-3 10z" />
      </svg>
      MAGNUM
    </Link>
    <Link to="/admin">{signingUp ? 'Sign in' : 'Sign In'} <span aria-hidden="true">↗</span></Link>
  </header>
}
