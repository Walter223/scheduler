import { test, expect } from '../ci/test'
import { AdminPage } from '../test-support/page-objects/AdminPage'
import { readAuthUsers } from '../test-support/utils/auth-fixtures'
import { getAppCookies } from '../test-support/utils/session'
const users = readAuthUsers()

test('active verified staff can log in, receive session-bound CSRF, and log out locally', async ({ page, context }) => {
  const admin = new AdminPage(page)
  await page.goto('/')
  await expect(admin.signIn).toHaveCount(0)
  await admin.login(users.find(user => user.kind === 'active')!)
  await expect(page.getByText('Signed in as E2E', { exact: true })).toBeVisible()
  const cookies = await getAppCookies(context)
  const session = cookies.find((cookie) => cookie.name === 'magnum_session_dev')
  expect(Boolean(session?.httpOnly && session.sameSite === 'Lax' && session.path === '/')).toBe(true)
  expect(cookies.some((cookie) => cookie.name === 'magnum_login_dev')).toBe(false)
  await admin.signOut.click()
  await expect(page.getByRole('status')).toContainText('Signed out of Magnum')
  expect((await getAppCookies(context)).some((cookie) => cookie.name === 'magnum_session_dev')).toBe(false)

})

test('unknown verified identity remains pending and never receives a Magnum session', async ({ page, context }) => {
  const admin = new AdminPage(page)
  await page.goto('/')
  await expect(admin.signIn).toHaveCount(0)
  await admin.login(users.find(user => user.kind === 'pending')!)
  await expect(page.getByRole('status')).toHaveText('Your Magnum account is not available for sign-in. Contact your administrator.')
  expect((await getAppCookies(context)).some((cookie) => cookie.name === 'magnum_session_dev')).toBe(false)

})
