import type { Page } from '@playwright/test'

/** Open the assigned job directly, using the business and appointment references. */
export function openAssignedJob(page: Page, businessId: number, appointmentId: number) {
  return page.goto(`/work/${businessId}/${appointmentId}`)
}
