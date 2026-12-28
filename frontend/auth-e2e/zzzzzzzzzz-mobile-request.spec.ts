import { openAssignedJob } from '../test-support/page-objects/DetailerWorkPage'
import { authFixturePath, readAuthUsers, runAuthFixture } from '../test-support/utils/auth-fixtures'
import { readMobileRequestsForPrice } from '../test-support/utils/mobile-requests'
import { readFileSync } from 'node:fs'
import { test, expect } from '../ci/test'
import { AdminPage } from '../test-support/page-objects/AdminPage'
import { ContactPage } from '../test-support/page-objects/ContactPage'

const path = authFixturePath()
const users = readAuthUsers()

test('guest mobile request reports ZIP errors and persists only the accepted submission', async ({ page, browser, request }, info) => {
  try {
    runAuthFixture('qa_prepare_booking')
    const data = JSON.parse(readFileSync(path + '.qa-booking', 'utf8'))
    const checkout = `/contact?service=${data.service_id}&size=${data.vehicle_size_id}`
    const manager = await browser.newPage()
    try {
      const admin = new AdminPage(manager)
      await admin.login(users.find(user => user.kind === 'golden_owner')!)
      async function openSettings() {
        await admin.business.selectOption(String(data.business_id))
        await admin.navigation.getByRole('button', { name: 'Business settings' }).click()
        return manager.getByRole('region', { name: 'Mobile booking settings' })
      }
      let settings = await openSettings()
      await expect(settings.getByText('Off', { exact: true })).toBeVisible()
      await settings.getByLabel('Enable Come to me').check()
      await settings.getByRole('checkbox', { name: new RegExp(data.service_name) }).check()
      await settings.getByLabel('US ZIP codes').fill('02108, 02108')
      await settings.getByRole('button', { name: 'Save mobile booking settings' }).click()
      await expect(settings.getByText('Mobile booking settings saved.')).toBeVisible()
      await manager.reload()
      settings = await openSettings()
      await expect(settings.getByText('On', { exact: true })).toBeVisible()
      await expect(settings.getByLabel('US ZIP codes')).toHaveValue('02108')
      await expect(settings.getByRole('checkbox', { name: new RegExp(data.service_name) })).toBeChecked()
      await settings.screenshot({ path: info.outputPath('mobile-booking-settings-on.png') })
      const offerIds = async () => (await (await request.get('/api/mobile-service-offers')).json()).service_price_ids
      expect(await offerIds()).toEqual([data.price_id])
      const guestRequest = {
        service_price_id: data.price_id, customer_first_name: 'River', customer_last_name: 'Guest',
        customer_email: 'river@example.invalid', customer_phone: '303-555-0100',
        vehicle_make: 'QA', vehicle_model: 'Preview', destination_address: {
          country_code: 'US', address_line1: '42 Fictional Way', city: 'Boston', region: 'MA', postal_code: '02108',
        },
      }
      expect((await request.post('/api/mobile-service-requests', { data: { ...guestRequest, service_price_id: data.price_id + 1 } })).status()).toBe(422)

      await page.goto(checkout)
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

      for (const [zip, message] of [['2108', 'Enter a valid ZIP code.'], ['90210', 'outside the shop’s mobile service area']]) {
        await contact.mobileZip.fill(zip)
        const rejected = page.waitForResponse(r => r.url().endsWith('/api/mobile-service-requests'))
        await contact.sendMobileRequest.click()
        expect((await rejected).status()).toBe(422)
        await expect(contact.alert.filter({ hasText: message })).toBeVisible()
        await expect(contact.field('Street address')).toHaveValue('42 Fictional Way')
        expect(await readMobileRequestsForPrice(manager.request, data.business_id, data.price_id)).toEqual([])
      }

      await contact.mobileZip.fill('02108-1234')
      await contact.sendMobileRequest.click()
      await expect(contact.mobileRequestReceived).toBeVisible()
      await expect(page.getByText(/shop will contact you to confirm/)).toBeVisible()
      expect(await readMobileRequestsForPrice(manager.request, data.business_id, data.price_id)).toMatchObject([{
        customer_email: 'river@example.invalid',
        destination_address: { country_code: 'US', address_line1: '42 Fictional Way', city: 'Boston', region: 'MA', postal_code: '02108-1234' },
        arrival_instructions: 'Use the side gate.',
      }])
      await settings.getByLabel('Enable Come to me').uncheck()
      await settings.getByRole('button', { name: 'Save mobile booking settings' }).click()
      await expect(settings.getByText('Off', { exact: true })).toBeVisible()
      await settings.screenshot({ path: info.outputPath('mobile-booking-settings-off.png') })
      expect(await offerIds()).toEqual([])
      expect((await request.post('/api/mobile-service-requests', { data: guestRequest })).status()).toBe(422)
      const reloadedOffers = page.waitForResponse(response => response.url().endsWith('/api/mobile-service-offers'))
      await page.reload()
      expect((await (await reloadedOffers).json()).service_price_ids).toEqual([])
      await expect(contact.mobileService).toHaveCount(0)
      await admin.openCalendar()
      await manager.getByRole('button', { name: 'Review mobile requests' }).click()
      await expect(manager.getByRole('heading', { name: 'River Guest' })).toBeVisible()
      await admin.logout()
      await expect(manager.getByText(/Signed out of Magnum/)).toBeVisible()
    } finally { await manager.close() }
  } finally { runAuthFixture('qa_cleanup_booking') }
})

test('Owner confirms a guest mobile request and opens its saved calendar appointment', async ({ page, request }, info) => {
  try {
    runAuthFixture('qa_prepare_booking')
    runAuthFixture('book2_enable_mobile')
    const fixture = JSON.parse(readFileSync(path + '.qa-booking', 'utf8'))
    const destination = { address_line1: '42 Fictional Way', city: 'Boston', region: 'MA', postal_code: '02108', country_code: 'US' }
    const instructions = 'Use the side gate.'
    const guest = await request.post('/api/mobile-service-requests', { data: {
      service_price_id: fixture.price_id, customer_first_name: 'Casey', customer_last_name: 'Guest',
      customer_email: 'casey@example.invalid', customer_phone: '303-555-0100', vehicle_make: 'QA', vehicle_model: 'Preview',
      destination_address: destination, arrival_instructions: instructions,
    } })
    expect(guest.status()).toBe(201)
    expect(await guest.json()).toEqual({ received: true })

    const admin = new AdminPage(page)
    await admin.login(users.find(user => user.kind === 'golden_owner')!)
    await admin.business.selectOption(String(fixture.business_id))
    const calendar = `/api/admin/businesses/${fixture.business_id}/calendar`
    const calendarQuery = new URLSearchParams({ date: fixture.date, shop_id: String(fixture.shop_id) })
    const readCalendar = async () => {
      const response = await page.request.get(`${calendar}?${calendarQuery}`)
      expect(response.ok()).toBe(true)
      return (await response.json()).data.appointments.filter((a: { service_name: string }) => a.service_name === fixture.service_name)
    }
    expect(await readCalendar()).toEqual([])

    await admin.openCalendar()
    const inbox = page.getByRole('region', { name: 'Mobile requests' })
    await inbox.getByRole('button', { name: 'Review mobile requests' }).click()
    const card = inbox.getByRole('listitem').filter({ has: page.getByRole('heading', { name: 'Casey Guest' }) })
    await expect(card.getByText('Pending', { exact: true })).toBeVisible()
    await card.getByRole('button', { name: 'Respond to request' }).click()
    await card.getByLabel('Appointment date').fill(fixture.date)
    const time = card.getByLabel('Available time')
    await time.selectOption({ index: 1 })
    const startsAt = await time.inputValue()
    await card.screenshot({ path: info.outputPath('mobile-request-decision.png') })
    await card.getByRole('button', { name: 'Confirm request' }).click()
    await expect(card.getByText('Confirmed', { exact: true })).toBeVisible()

    const savedRequests = await readMobileRequestsForPrice(page.request, fixture.business_id, fixture.price_id)
    expect(savedRequests).toHaveLength(1)
    const appointmentId = savedRequests[0].appointment_id
    expect(appointmentId).toBeGreaterThan(0)
    expect(await readCalendar()).toMatchObject([{ id: appointmentId, starts_at: startsAt, status: 'confirmed', shop_id: fixture.shop_id, crew_size: 0 }])
    const saved = await page.request.get(`/api/admin/businesses/${fixture.business_id}/appointments/${appointmentId}/destination`)
    expect(saved.ok()).toBe(true)
    expect(await saved.json()).toEqual({ data: { destination_address: destination, arrival_instructions: instructions } })

    await card.getByRole('button', { name: 'View appointment in calendar' }).click()
    const detail = page.getByRole('region', { name: 'Appointment details' })
    await expect(detail.getByText('42 Fictional Way, Boston, MA, 02108, United States', { exact: true })).toBeVisible()
    await expect(detail.getByText(instructions, { exact: true })).toBeVisible()
    await detail.screenshot({ path: info.outputPath('confirmed-mobile-appointment.png') })
    await admin.logout()
  } finally { runAuthFixture('qa_cleanup_booking') }
})

test('Detailer finds today’s assigned mobile job and unassigned work stays private', async ({ page }, info) => {
  runAuthFixture('book2_prepare_mobile_job')
  const data = JSON.parse(readFileSync(path + '.qa-booking.work', 'utf8'))
  const admin = new AdminPage(page)
  await admin.login(users.find(user => user.kind === 'active')!)
  await expect(page.getByText('Signed in as E2E', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'My Day' })).toBeVisible()
  const jobs = page.getByRole('list', { name: 'Today’s jobs' })
  const job = jobs.getByRole('link', { name: /Acceptance service.*Mobile/ })
  await expect(job).toHaveAttribute('href', `/work/${data.business_id}/${data.appointment_id}`)
  await expect(jobs.getByRole('link')).toHaveCount(1)
  await page.screenshot({ path: info.outputPath('my-day-desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(jobs).toBeVisible()
  await page.screenshot({ path: info.outputPath('my-day-mobile.png') })
  const destination = page.waitForResponse(r => r.url().endsWith(`/appointments/${data.appointment_id}/destination`))
  await job.click()
  const response = await destination
  expect(response.status()).toBe(200)
  expect(await response.json()).toMatchObject({ data: {
    destination_address: { address_line1: '42 Fictional Way', postal_code: '02108' },
    arrival_instructions: 'Use the side gate.',
  } })
  await expect(page.getByText('42 Fictional Way, Boston, MA, 02108, United States', { exact: true })).toBeVisible()
  await expect(page.getByText('Use the side gate.', { exact: true })).toBeVisible()
  const denied = page.waitForResponse(r => r.url().endsWith(`/appointments/${data.unassigned_id}/destination`))
  await openAssignedJob(page, data.business_id, data.unassigned_id)
  expect((await denied).status()).toBe(403)
  await expect(page.getByText('Destination access is unavailable.')).toBeVisible()
  await admin.logout()
  await expect(page.getByText(/Signed out of Magnum/)).toBeVisible()
})

test.setTimeout(120_000)
