import { readFileSync } from 'node:fs'
import { expect, test } from '../ci/test'
import { AdminPage } from '../test-support/page-objects/AdminPage'
import { authFixturePath, readAuthUsers, runAuthFixture } from '../test-support/utils/auth-fixtures'

test('autosave copied roster hours and Off, then staff the covered appointment', async ({ page }) => {
  runAuthFixture('ops2_prepare_week')
  const fixture = JSON.parse(readFileSync(authFixturePath() + '.ops-week', 'utf8'))
  const { business_id, shop_id, appointment_id, date, status, starts_at, ends_at } = fixture
  const admin = new AdminPage(page)
  await admin.login(readAuthUsers().find(user => user.kind === 'owner')!)
  await admin.business.selectOption(String(business_id))
  await admin.shop.selectOption(String(shop_id))
  await admin.openCalendar()
  await admin.calendar.getByLabel('Calendar date', { exact: true }).fill(date)
  const appointment = admin.calendar.getByRole('button', { name: /View Acceptance service.*11:00 AM/ })
  await appointment.click()
  await expect(admin.crew.getByText(/30-minute buffer/)).toBeVisible()
  await admin.crew.getByRole('button', { name: 'Open Staff schedules' }).click()
  await page.getByRole('button', { name: 'Weekly roster' }).click()
  const roster = page.getByRole('region', { name: 'Weekly roster' })
  await roster.getByRole('combobox', { name: 'Roster Detailer' }).selectOption({ label: 'Weekly Fixture' })
  const sunday = roster.getByRole('group', { name: /^Sun,/ })
  await expect(sunday.getByText('No saved shift')).toBeVisible()
  const shop = `/api/admin/businesses/${business_id}/shops/${shop_id}`
  async function shifts() {
    const result = await page.request.get(`${shop}/shifts`, { params: { from: starts_at, until: ends_at } })
    expect(result.ok()).toBe(true)
    return (await result.json()).data.shifts
  }
  expect(await shifts()).toEqual([])
  await sunday.getByRole('button', { name: 'Off', exact: true }).click()
  await expect(roster.getByText('Saved', { exact: true })).toBeVisible()
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await roster.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  const copied = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/shifts/week'))
  await roster.getByRole('button', { name: 'Copy previous week' }).click()
  await expect(roster.getByText(/1 day\(s\) copied/)).toBeVisible()
  expect((await copied).status()).toBe(200)
  await expect(roster.getByText('Saved', { exact: true })).toBeVisible()
  expect(await shifts()).toMatchObject([{ first_name: 'Weekly', starts_at, ends_at }])
  await expect(sunday.getByText('No saved shift')).toBeVisible()

  const shiftDay = roster.getByRole('group').filter({ has: page.getByLabel(/ end$/) })
  await shiftDay.getByLabel(/ end$/).fill('13:00')
  await expect(roster.getByText('Saved', { exact: true })).toBeVisible()
  const updated = await shifts()
  expect(updated.filter((shift: { status: string }) => shift.status === 'active')).toHaveLength(1)
  expect(updated.find((shift: { status: string }) => shift.status === 'active').starts_at).toBe(starts_at)

  await shiftDay.getByRole('button', { name: 'Copy hours' }).click()
  const picker = page.getByRole('dialog', { name: 'Copy hours' })
  await expect(picker.getByRole('checkbox', { name: /Sun.*Marked Off/ })).toBeDisabled()
  expect(await picker.evaluate(node => {
    const bounds = node.getBoundingClientRect()
    return bounds.left >= 0 && bounds.right <= innerWidth && node.scrollWidth <= node.clientWidth
  })).toBe(true)
  await picker.getByRole('checkbox').filter({ visible: true }).and(picker.locator(':enabled')).first().check()
  const copySaved = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/shifts/week'))
  await picker.getByRole('button', { name: 'Apply hours' }).click()
  expect((await copySaved).status()).toBe(200)
  await expect(roster.getByText('Saved', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Return to calendar' }).click()
  await appointment.click()
  await admin.crew.getByRole('combobox', { name: 'Eligible Detailer' }).selectOption({ label: 'Weekly Fixture' })
  await admin.crew.getByRole('button', { name: 'Add Detailer' }).click()
  await expect(admin.crew.getByRole('list', { name: 'Assigned Detailers' })).toContainText('Weekly Fixture')
  const team = await page.request.get(`${shop}/appointments/${appointment_id}/team`)
  expect(team.ok()).toBe(true)
  expect((await team.json()).data.assignments).toMatchObject([{ first_name: 'Weekly', last_name: 'Fixture' }])
  const calendar = await page.request.get(`/api/admin/businesses/${business_id}/calendar`, { params: { shop_id, date, days: 1 } })
  expect(calendar.ok()).toBe(true)
  expect((await calendar.json()).data.appointments).toContainEqual(expect.objectContaining({ id: appointment_id, crew_size: 1, status }))
  await admin.logout()
  await expect(page.getByText(/Signed out of Magnum/)).toBeVisible()
})
