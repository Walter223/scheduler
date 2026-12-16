import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test, expect } from '../ci/test'
import { AdminPage } from './pages/AdminPage'
import { ContactPage } from '../e2e/pages/ContactPage'

const path = process.env.BFF_E2E_FIXTURE!
const { users } = JSON.parse(readFileSync(path, 'utf8'))
const identity = (kind: string) => users.find((user: { kind: string }) => user.kind === kind)
function fixture(action: string) {
  execFileSync('mix', ['run', '--no-start', 'scripts/auth_e2e.exs', action], {
    cwd: '../backend', env: process.env, stdio: 'pipe', timeout: 120_000,
  })
}

test('guest mobile request reports ZIP errors and persists only the accepted submission', async ({ page, browser }) => {
  try {
    fixture('qa_prepare_booking')
    fixture('book2_enable_mobile')
    const data = JSON.parse(readFileSync(path + '.qa-booking', 'utf8'))
    await page.goto(`/contact?service=${data.service_id}&size=${data.vehicle_size_id}`)
    await page.getByRole('radio', { name: 'Come to me' }).check()
    await new ContactPage(page).fillCustomer({
      'First Name': 'River', 'Last Name': 'Guest', Email: 'river@example.invalid',
      Phone: '303-555-0100', Make: 'QA', Model: 'Preview',
    })
    await page.getByLabel('Street address', { exact: true }).fill('42 Fictional Way')
    await page.getByLabel('City or town').fill('Boston')
    await page.getByLabel('State or territory').fill('MA')
    await page.getByLabel('Arrival instructions (optional)').fill('Use the side gate.')

    const manager = await browser.newPage()
    try {
      const admin = new AdminPage(manager)
      await admin.login(identity('golden_owner'))
      await expect(manager.getByText('Signed in as E2E', { exact: true })).toBeVisible()
      const review = `/api/admin/businesses/${data.business_id}/mobile-service-requests`
      async function rows() {
        const response = await manager.request.get(review)
        expect(response.ok()).toBe(true)
        return (await response.json()).data.requests.filter((row: { service_price_id: number }) =>
          row.service_price_id === data.price_id)
      }
      for (const [zip, message] of [['2108', 'Enter a valid ZIP code.'], ['90210', 'outside the shop’s mobile service area']]) {
        await page.getByLabel('ZIP code').fill(zip)
        const rejected = page.waitForResponse(r => r.url().endsWith('/api/mobile-service-requests'))
        await page.getByRole('button', { name: 'Send mobile request' }).click()
        expect((await rejected).status()).toBe(422)
        await expect(page.getByRole('alert').filter({ hasText: message })).toBeVisible()
        await expect(page.getByLabel('Street address', { exact: true })).toHaveValue('42 Fictional Way')
        expect(await rows()).toEqual([])
      }

      await page.getByLabel('ZIP code').fill('02108')
      await page.getByRole('button', { name: 'Send mobile request' }).click()
      await expect(page.getByRole('heading', { name: 'Mobile request received' })).toBeVisible()
      await expect(page.getByText(/shop will contact you to confirm/)).toBeVisible()
      expect(await rows()).toMatchObject([{
        customer_email: 'river@example.invalid',
        destination_address: { country_code: 'US', address_line1: '42 Fictional Way', city: 'Boston', region: 'MA', postal_code: '02108' },
        arrival_instructions: 'Use the side gate.',
      }])
      await admin.logout()
      await expect(manager.getByText(/Signed out of Magnum/)).toBeVisible()
    } finally { await manager.close() }
  } finally { fixture('qa_cleanup_booking') }
})

test('assigned Detailer opens a confirmed mobile job directly', async ({ page }) => {
  fixture('book2_prepare_mobile_job')
  const data = JSON.parse(readFileSync(path + '.qa-booking.work', 'utf8'))
  const admin = new AdminPage(page)
  await admin.login(identity('active'))
  await expect(page.getByText('Signed in as E2E', { exact: true })).toBeVisible()
  const destination = page.waitForResponse(r => r.url().endsWith(`/appointments/${data.appointment_id}/destination`))
  await page.goto(`/work/${data.business_id}/${data.appointment_id}`)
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
