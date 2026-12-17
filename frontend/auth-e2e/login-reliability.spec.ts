import { controlAuthBackend, readAuthUsers } from '../test-support/utils/auth-fixtures'
import { AdminPage } from '../test-support/page-objects/AdminPage'
import { submitKeycloakLogin } from '../test-support/utils/session'
import { test, expect } from '../ci/test'
const users = readAuthUsers()
test('owned Phoenix outage preserves Admin and restart restores ordinary real Owner login',async({page})=>{
  test.setTimeout(120000)
  const admin = new AdminPage(page)
  await page.goto('/admin?auth_error=login_failed&business=1')
  await expect(admin.retrySignIn).toBeVisible()
  controlAuthBackend('stop')
  try {
    await admin.retrySignIn.click()
    await expect(page.getByText(/Magnum cannot reach its backend/)).toBeVisible()
    await expect(page).toHaveURL(/\/admin\?business=1$/)
  } finally {controlAuthBackend('start')}
  await admin.retrySignIn.click()
  const owner=users.find(u=>u.kind==='owner')!
  await submitKeycloakLogin(page, owner)
  await expect(page).toHaveURL(/\/admin$/)
  await expect(page.getByText('Signed in as E2E',{exact:true})).toBeVisible()
  await expect(admin.resumeSetup).toBeVisible()
  await admin.signOut.click()
})
