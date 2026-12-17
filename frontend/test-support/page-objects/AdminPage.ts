import type { Page } from '@playwright/test'
import { adminNavigation, adminSection } from '../utils/admin-navigation'
import { submitKeycloakLogin } from '../utils/session'

export class AdminPage {
  readonly page: Page
  constructor(page: Page) { this.page = page }
  get heading() { return this.page.getByRole('heading', { name: 'Magnum Command Center' }) }
  get signIn() { return this.page.getByRole('link', { name: 'Staff sign in' }) }
  get signOut() { return this.page.getByRole('button', { name: 'Sign out', exact: true }) }
  get resumeSetup() { return this.page.getByRole('link', { name: 'Resume Setup', exact: true }) }
  get retrySignIn() { return this.page.getByRole('link', { name: 'Try signing in again' }) }

  /** Open the Admin workspace. */
  async goto() { await this.page.goto('/admin') }

  get account() { return this.page.getByRole('region', { name: 'Account', exact: true }) }
  get business() { return this.page.getByLabel('Business', { exact: true }) }
  get shop() { return this.page.getByLabel('Shop', { exact: true }) }
  get employees() { return this.page.getByRole('region', { name: 'Employee directory', exact: true }) }
  get roster() { return this.page.getByRole('region', { name: 'Current shop roster' }) }
  /** Open the employee directory through the Admin sidebar. */
  async openEmployees() { await adminSection(this.page, 'Employees and HR').click() }
  get crew() { return this.page.getByRole('region', { name: 'Appointment crew', exact: true }) }
  get calendar() { return this.page.getByRole('region', { name: 'Appointment calendar', exact: true }) }
  /** Open the appointment calendar through the Admin sidebar. */
  async openCalendar() { await adminSection(this.page, 'Appointments and calendar').click() }
  get dashboard() { return this.page.getByRole('region', { name: 'Operational dashboard' }) }
  get navigation() { return adminNavigation(this.page) }
  /** Sign in through the real Keycloak flow using a disposable identity. */
  async login(identity: { username: string; password: string }) {
    await this.goto()
    await this.signIn.click()
    await submitKeycloakLogin(this.page, identity)
  }
  /** Close open HR overlays and sign out of the current local session. */
  async logout() {
    const form = this.page.locator('dialog.employee-hr-dialog[open]')
    if (await form.count()) await form.getByRole('button', {name:'Cancel', exact:true}).click()
    const drawer = this.page.locator('dialog.employee-drawer[open]')
    if (await drawer.count()) await drawer.getByRole('button', {name:/^Close (profile|contact)$/}).click()
    await this.signOut.click()
  }
}
