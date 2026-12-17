import { join } from 'node:path'
import type { Locator, Page } from '@playwright/test'
import { expect } from '../../ci/test'
import { captureRoot } from '../../ci/capture-root'
import { setupProgress } from '../page-objects/SetupPage'

/** Check Admin control bounds and save a screenshot at the requested width. */
export async function checkAdminWidth(page: Page, directory: string, width: number, name: string) {
  await page.setViewportSize({ width, height: 1000 })
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
  const logout = page.getByRole('button', { name: 'Sign out', exact: true })
  const bounds = await logout.boundingBox()
  expect(bounds!.width).toBeLessThan(160)
  expect(bounds!.height).toBeLessThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  const clipped = await page.locator('.admin-shell button:visible, .admin-shell input:visible, .admin-shell select:visible').evaluateAll(nodes => nodes.some(n => { const r=n.getBoundingClientRect(); return r.left < -1 || r.right > innerWidth+1 }))
  expect(clipped).toBe(false)
  await page.screenshot({ path: `${directory}/${name}-${width}.png`, fullPage: true, animations: 'disabled' })
}

/** Assert calendar controls fit and capture the selected calendar view. */
export async function captureCalendarLayout(page: Page, calendar: Locator, kind: string, name: string, width: number) {
  await page.setViewportSize({width,height:1000})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  const clipped=await calendar.locator('button:visible, input:visible, select:visible').evaluateAll(nodes=>nodes.some(n=>{const r=n.getBoundingClientRect();return r.left<0 || r.right>innerWidth+1}))
  expect(clipped).toBe(false)
  expect(await calendar.locator('.calendar-summary').evaluateAll(nodes=>nodes.every(n=>n.getBoundingClientRect().width>=110))).toBe(true)
  await page.screenshot({path:`${captureRoot}/magnum-calendar-ux/${kind === 'owner' ? '' : 'shop-manager-'}${name}-${width}.png`,fullPage:true,animations:'disabled'})
}

/** Assert the HR page and any open dialogs fit at the requested width and capture them. */
export async function captureEmployeeLayout(page: Page, name: string, width: number) {
  await page.setViewportSize({width,height:900})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  for (const dialog of await page.locator('dialog[open]').all()) expect(await dialog.evaluate(n=>n.scrollWidth<=n.clientWidth)).toBe(true)
  await page.screenshot({path:`${captureRoot}/magnum-hr-ux/${name}-${width}.png`,fullPage:false,animations:'disabled'})
}

/** Check Setup and editor overflow at three widths and save screenshots. */
export async function captureSetupLayout(page: Page, archive: string, stage: string) {
  for (const width of [1440,768,390]) {
    await page.setViewportSize({width,height:width===390 ? 844 : 1000})
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise<void>(resolve => requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())))
    })
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), stage+' '+width).toBe(true)
    expect(await page.locator('.setup-category, .catalog-service-card, .catalog-disclosure, .zone-options')
      .evaluateAll(elements=>elements.filter(el=>el.scrollWidth>el.clientWidth+1).length),stage).toBe(0)
    await page.screenshot({path:join(archive,stage+'-'+width+'.png'), fullPage:true, animations:'disabled'})
  }
}

/** Check and capture signup at three widths, then restore the original viewport. */
export async function captureRegistrationLayout(page: Page, archive: string, step: string) {
  const original=page.viewportSize()!
  for(const width of [1440,768,390]){
    await page.setViewportSize({width,height:width===390 ? 844 : 1000})
    await page.evaluate(async () => {
      await document.fonts.ready
      window.scrollTo({top:0,behavior:'instant'})
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    })
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),step).toBe(true)
    await page.screenshot({path:join(archive,`${step}-${width}.png`),fullPage:true,animations:'disabled'})
  }
  await page.setViewportSize(original)
}

/** Check the expected progress and capture the wizard and progress viewport. */
export async function captureSetupProgress(page: Page, folder: string, state: string, percent: number) {
 await expect(setupProgress(page)).toHaveAttribute('aria-valuenow',String(percent))
 for(const width of [1440,768,390]){
  await page.setViewportSize({width,height:1000})
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
  await page.screenshot({path:join(folder,`${state}-${width}-full.png`),fullPage:true})
  await setupProgress(page).scrollIntoViewIfNeeded()
  await page.screenshot({path:join(folder,`${state}-${width}-viewport.png`)})
 }
}

/** Check and capture the Locations step at desktop, tablet, and mobile widths. */
export async function captureLocationLayout(page: Page, folder: string, state: string) {
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: join(folder, `${state}-${width}.png`), fullPage: true })
  }
}
