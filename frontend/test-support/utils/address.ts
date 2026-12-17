import type { Locator } from '@playwright/test'

/** Fill the required address fields in a named group, using Denver fixture defaults. */
export async function fillAddress(
  parent: Locator, street: string, group = 'Shop address',
  city = 'Denver', region = 'CO', code = '80202',
) {
  const fields = parent.getByRole('group', { name: group, exact: true })
  await fields.getByLabel('Street address').fill(street)
  await fields.getByLabel('City or town').fill(city)
  await fields.getByLabel('State or territory').fill(region)
  await fields.getByLabel('ZIP code').fill(code)
}
