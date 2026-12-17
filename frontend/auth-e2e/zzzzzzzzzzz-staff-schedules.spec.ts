import { readFileSync } from 'node:fs'
import { expect, test } from '../ci/test'
import { AdminPage } from '../test-support/page-objects/AdminPage'
import { authFixturePath, readAuthUsers, runAuthFixture } from '../test-support/utils/auth-fixtures'

test('a covering shop shift makes an assigned Detailer eligible without confirming the appointment', async ({ page }) => {
  runAuthFixture('ops1_prepare_shift')
  const fixture = JSON.parse(readFileSync(authFixturePath() + '.ops-shift', 'utf8'))
  const { business_id, shop_id, appointment_id, date, status, starts_at, ends_at } = fixture
  const admin = new AdminPage(page)
  await admin.login(readAuthUsers().find(user => user.kind === 'owner')!)
  await admin.business.selectOption(String(business_id))
  await admin.shop.selectOption(String(shop_id))

  await admin.openCalendar()
  await admin.calendar.getByLabel('Calendar date', { exact: true }).fill(date)
  const appointment = admin.calendar.getByRole('button', { name: /View Acceptance service.*9:00 AM/ })
  await appointment.click()
  const candidates = admin.crew.getByRole('combobox', { name: 'Eligible Detailer' })
  await expect(candidates).toBeVisible()
  await expect(candidates.getByRole('option', { name: 'Schedule Fixture' })).toHaveCount(0)
  await expect(admin.crew.getByText(/30-minute buffer/)).toBeVisible()

  await admin.crew.getByRole('button', { name: 'Open Staff schedules' }).click()
  await expect(page.getByLabel('Shift date')).toHaveValue(date)
  await expect(page.getByText('No shifts for this date.')).toBeVisible()
  await page.getByRole('button', { name: 'Add shift' }).click()
  const form = page.getByRole('form', { name: 'Add shift' })
  await form.getByRole('combobox', { name: 'Detailer' }).selectOption({ label: 'Schedule Fixture' })
  await form.getByLabel('Shift start').fill('09:00')
  await form.getByLabel('Shift end').fill('08:30')
  await form.getByRole('button', { name: 'Save shift' }).click()
  await expect(form.getByRole('alert')).toHaveText(/End time must be after start/)
  await form.getByLabel('Shift end').fill('10:30')
  const shiftResponse = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/shifts'))
  await form.getByRole('button', { name: 'Save shift' }).click()
  const saved = await shiftResponse
  expect(saved.status()).toBe(201)
  await expect(page.getByRole('list', { name: 'Scheduled shifts' })).toContainText('Schedule Fixture')
  const shiftList = await page.request.get(`/api/admin/businesses/${business_id}/shops/${shop_id}/shifts`, {
    params: { from: starts_at, until: ends_at },
  })
  expect(shiftList.status()).toBe(200)
  expect((await shiftList.json()).data.shifts).toMatchObject([{ starts_at, ends_at }])

  await page.getByRole('button', { name: 'Add shift' }).click()
  await form.getByRole('combobox', { name: 'Detailer' }).selectOption({ label: 'Schedule Fixture' })
  await form.getByLabel('Shift start').fill('10:00')
  await form.getByLabel('Shift end').fill('11:00')
  await form.getByRole('button', { name: 'Save shift' }).click()
  await expect(form.getByRole('alert')).toHaveText(/overlaps another shift/)
  await form.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('button', { name: 'Return to calendar' }).click()
  await expect(admin.calendar.getByLabel('Calendar date', { exact: true })).toHaveValue(date)
  await appointment.click()
  await candidates.selectOption({ label: 'Schedule Fixture' })
  await admin.crew.getByRole('button', { name: 'Add Detailer' }).click()
  await expect(admin.crew.getByRole('list', { name: 'Assigned Detailers' })).toContainText('Schedule Fixture')

  const base = `/api/admin/businesses/${business_id}`
  const team = await page.request.get(`${base}/shops/${shop_id}/appointments/${appointment_id}/team`)
  expect(team.status()).toBe(200)
  expect((await team.json()).data.assignments).toMatchObject([{ first_name: 'Schedule', last_name: 'Fixture' }])
  const calendar = await page.request.get(`${base}/calendar`, { params: { shop_id, date, days: 1 } })
  expect(calendar.status()).toBe(200)
  expect((await calendar.json()).data.appointments).toContainEqual(expect.objectContaining({ id: appointment_id, crew_size: 1, status }))
  await admin.logout()
  await expect(page.getByText(/Signed out of Magnum/)).toBeVisible()
})
