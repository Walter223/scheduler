import type { APIRequestContext, BrowserContext, Page } from '@playwright/test'

type LoginIdentity = { username: string; password: string }

/** Submit the real Keycloak form after a sign-in redirect. */
export async function submitKeycloakLogin(page: Page, identity: LoginIdentity) {
  await keycloakUsername(page).fill(identity.username)
  await keycloakPassword(page).fill(identity.password)
  await keycloakSignIn(page).click()
}

/** Locate the username or email field on the shared Keycloak form. */
export const keycloakUsername = (page: Page) => page.getByRole('textbox', { name: /email|username/i })

/** Locate the password field on the shared Keycloak form. */
export const keycloakPassword = (page: Page) => page.getByLabel('Password', { exact: true })

/** Locate the submit button on the shared Keycloak form. */
export const keycloakSignIn = (page: Page) => page.getByRole('button', { name: /sign in/i })

/** Read the app session through the caller's existing cookie jar. */
export function getCurrentSession(client: APIRequestContext) {
  return client.get('/api/me')
}

/** Read the isolated app cookies for assertions about login and logout. */
export function getAppCookies(context: BrowserContext) {
  return context.cookies('http://localhost:5174')
}
