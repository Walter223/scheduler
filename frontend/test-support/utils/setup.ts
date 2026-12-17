import type { Locator } from '@playwright/test'
import { expect } from '../../ci/test'
import { setupButton } from '../page-objects/SetupPage'

/** Save the current proposal and verify the expected wizard step becomes active. */
export async function saveAndExpectSetupStep(setup: Locator, step: string) {
  await setupButton(setup, 'Save and continue').click()
  await expect(setupButton(setup, step)).toHaveAttribute('aria-current', 'step')
}
