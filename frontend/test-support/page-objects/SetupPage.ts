import type { Locator, Page } from '@playwright/test'

/** Locate the Setup workspace, with the same optional exact match used by the test. */
export const setupWorkspace = (page: Page, exact?: true) => page.getByRole('region', { name: 'Business setup', exact })

/** Locate a wizard action or step by exact accessible name. */
export const setupButton = (setup: Locator, name: string) => setup.getByRole('button', { name, exact: true })

/** Locate a wizard field by exact label. */
export const setupField = (setup: Locator, name: string) => setup.getByLabel(name, { exact: true })

/** Locate a wizard group by exact accessible name. */
export const setupGroup = (setup: Locator, name: string) => setup.getByRole('group', { name, exact: true })

/** Locate the wizard's progress bar. */
export const setupProgress = (page: Page) => page.getByRole('progressbar')
