import { openAssignedJob } from '../test-support/page-objects/DetailerWorkPage'
import { authFixturePath, readAuthUsers, runAuthFixture } from '../test-support/utils/auth-fixtures'
import { readMobileRequestsForPrice } from '../test-support/utils/mobile-requests'
import { readFileSync } from 'node:fs'
import { test, expect } from '../ci/test'
import { AdminPage } from '../test-support/page-objects/AdminPage'
import { ContactPage } from '../test-support/page-objects/ContactPage'

const path = authFixturePath()
const users = readAuthUsers()

test('guest mobile request reports ZIP errors and persists only the accepted submission', async ({ page, browser }) => {
  try {
    runAuthFixture('qa_prepare_booking')
    runAuthFixture('book2_enable_mobile')
    const data = JSON.parse(readFileSync(path + '.qa-booking', 'utf8'))
    await page.goto(`/contact?service=${data.service_id}&size=${data.vehicle_size_id}`)
    const contact = new ContactPage(page)
    await contact.mobileService.check()
    await contact.fillCustomer({
      'First Name': 'River', 'Last Name': 'Guest', Email: 'river@example.invalid',
      Phone: '303-555-0100', Make: 'QA', Model: 'Preview',
    })
    await contact.field('Street address').fill('42 Fictional Way')
    await contact.mobileCity.fill('Boston')
    await contact.mobileRegion.fill('MA')
    await contact.arrivalInstructions.fill('Use the side gate.')

    const manager = await browser.newPage()
    try {
      const admin = new AdminPage(manager)
      await admin.login(users.find(user => user.kind === 'golden_owner')!)
      await expect(manager.getByText('Signed in as E2E', { exact: true })).toBeVisible()
      for (const [zip, message] of [['2108', 'Enter a valid ZIP code.'], ['90210', 'outside the shop’s mobile service area']]) {
        await contact.mobileZip.fill(zip)
        const rejected = page.waitForResponse(r => r.url().endsWith('/api/mobile-service-requests'))
        await contact.sendMobileRequest.click()
        expect((await rejected).status()).toBe(422)
        await expect(contact.alert.filter({ hasText: message })).toBeVisible()
        await expect(contact.field('Street address')).toHaveValue('42 Fictional Way')
        expect(await readMobileRequestsForPrice(manager.request, data.business_id, data.price_id)).toEqual([])
      }

      await contact.mobileZip.fill('02108')
      await contact.sendMobileRequest.click()
      await expect(contact.mobileRequestReceived).toBeVisible()
      await expect(page.getByText(/shop will contact you to confirm/)).toBeVisible()
      expect(await readMobileRequestsForPrice(manager.request, data.business_id, data.price_id)).toMatchObject([{
        customer_email: 'river@example.invalid',
        destination_address: { country_code: 'US', address_line1: '42 Fictional Way', city: 'Boston', region: 'MA', postal_code: '02108' },
        arrival_instructions: 'Use the side gate.',
      }])
      await admin.logout()
      await expect(manager.getByText(/Signed out of Magnum/)).toBeVisible()
    } finally { await manager.close() }
  } finally { runAuthFixture('qa_cleanup_booking') }
})

test('assigned Detailer opens a confirmed mobile job directly', async ({ page }) => {
  runAuthFixture('book2_prepare_mobile_job')
  const data = JSON.parse(readFileSync(path + '.qa-booking.work', 'utf8'))
  const admin = new AdminPage(page)
  await admin.login(users.find(user => user.kind === 'active')!)
  await expect(page.getByText('Signed in as E2E', { exact: true })).toBeVisible()
  const destination = page.waitForResponse(r => r.url().endsWith(`/appointments/${data.appointment_id}/destination`))
  await openAssignedJob(page, data.business_id, data.appointment_id)
  const response = await destination
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ data: {
    destination_address: { address_line1: '42 Fictional Way', postal_code: '02108' },
    arrival_instructions: 'Use the side gate.',
  } })
  await expect(page.getByText('42 Fictional Way, Boston, MA, 02108, United States', { exact: true })).toBeVisible()
  await expect(page.getByText('Use the side gate.', { exact: true })).toBeVisible()
  await admin.logout()
  await expect(page.getByText(/Signed out of Magnum/)).toBeVisible()
})

test.setTimeout(120_000)
