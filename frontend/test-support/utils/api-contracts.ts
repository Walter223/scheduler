import { readFile } from 'node:fs/promises'
import { expect } from '../../ci/test'
import type { Service } from '../../src/types/booking'

/** Read the invocation-owned catalog without allocating dates or launching a browser. */
export async function catalogServices() {
  const path = process.env.MAGNUM_E2E_MANIFEST
  if (!path) throw new Error('Missing invocation-owned E2E manifest')
  const { services } = JSON.parse(await readFile(path, 'utf8')) as { services: Service[] }
  return services
}

/** Calculate a date relative to today's Denver date, independent of the host timezone. */
export function dateAfter(days: number) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Denver',
    year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  const date = new Date(`${today}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date
}
/** Format the supplied fixture date as YYYY-MM-DD. */
export const isoDate = (date: Date) => date.toISOString().slice(0, 10)

/** Verify a 401 excludes customer and pagination data and cannot be cached. */
export function expectPrivateDenial(status: number, headers: Record<string, string>, body: unknown) {
  expect(status).toBe(401)
  expect(headers['cache-control']).toBe('no-store')
  // Exact equality rules out customer fields, appointment arrays and pagination leaks.
  expect(body).toEqual({ error: 'authentication_required' })
}
