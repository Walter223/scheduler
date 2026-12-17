import type { Page } from '@playwright/test'

/** Locate the Admin sidebar, including when it is closed on mobile. */
export const adminNavigation = (page: Page) => page.getByRole('navigation', { name: 'Admin areas' })

/** Locate a sidebar button by its accessible section name. */
export const adminSection = (page: Page, name: string) => adminNavigation(page).getByRole('button', { name })
