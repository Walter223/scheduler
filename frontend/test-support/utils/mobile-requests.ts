import type { APIRequestContext } from '@playwright/test'
import { expect } from '../../ci/test'

/** Read saved requests for the fixture price using an authenticated manager client. */
export async function readMobileRequestsForPrice(client: APIRequestContext, businessId: number, priceId: number) {
  const response = await client.get(`/api/admin/businesses/${businessId}/mobile-service-requests`)
  expect(response.ok()).toBe(true)
  return (await response.json()).data.requests.filter((row: { service_price_id: number }) =>
    row.service_price_id === priceId)
}
