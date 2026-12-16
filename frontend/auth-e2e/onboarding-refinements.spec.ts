import { fillAddress } from './pages/address'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { mkdirSync, readFileSync } from 'node:fs'
import { test, expect } from '../ci/test'
import { AdminPage } from './pages/AdminPage'

const {users} = JSON.parse(readFileSync(process.env.BFF_E2E_FIXTURE!, 'utf8'))

test('Owner can correct a private multi-location plan and safely cancel a business switch', async ({page}) => {
  test.setTimeout(120_000)
  const archive = join(process.env.MAGNUM_SCREENSHOT_ARCHIVE || (!process.env.CI
    ? join(homedir(),'projects','Magnum-Screenshots') : test.info().outputDir),
    'ux-e1-onboarding', new Date().toISOString().replaceAll(':','-'))
  mkdirSync(archive, {recursive:true})
  async function capture(stage: string) {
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
  const admin = new AdminPage(page)
  await admin.login(users.find((user:{kind:string})=>user.kind==='multi_owner'))
  await page.getByRole('link',{name:'Resume Setup'}).click()
  const setup = page.getByRole('region',{name:'Business setup'})
  const button = (name:string) => setup.getByRole('button',{name,exact:true})
  const group = (name:string) => setup.getByRole('group',{name,exact:true})
  await expect(setup.getByRole('status')).toHaveText(/Begin setup to save|Saved setup loaded/)
  if (await button('Begin setup').isVisible()) await button('Begin setup').click()
  await button('Locations').click()
  const first = group('Location 1')
  const zone = first.getByRole('combobox',{name:'Location timezone'})
  await expect(zone).toHaveValue('America/Denver')
  await zone.click()
  for (const city of ['New York','Los Angeles','Phoenix','Tokyo']) {
    await expect(setup.getByRole('option',{name:new RegExp(city)}).first()).toBeVisible()
  }
  await capture('01-zones')
  await zone.press('Escape')
  await first.getByLabel('Location name').fill('Harbor')
  await fillAddress(first, '101 Fictional Avenue')
  await button('Add another planned location').click()
  const second = group('Location 2')
  await expect(second.getByLabel('Location name')).toBeFocused()
  await button('Your team').click()
  await button('Add proposed employee').click()
  const person = group('Staff proposal 1')
  await person.getByLabel('Full name').fill('Jay Sample')
  const assignments = person.getByRole('group',{name:'Proposed shop assignments'})
  await expect(assignments.getByRole('checkbox')).toHaveCount(1)
  await button('Go to Locations').click()
  await second.getByLabel('Location name').fill('Mountain')
  await fillAddress(second, '102 Fictional Avenue')
  await second.getByRole('combobox',{name:'Location timezone'}).fill('America/Phoenix')
  await button('Your team').click()
  await expect(person.getByLabel('Full name')).toHaveValue('Jay Sample')
  await person.getByLabel('Work email').fill('jay@example.invalid')
  await person.getByLabel('Employment classification').selectOption('shop_manager')
  await assignments.getByLabel('Mountain').check()
  await assignments.getByLabel('Harbor').check()
  await button('Go to Locations').click()
  await second.getByLabel('Location name').fill('Canyon')
  await expect(button('Remove planned location Canyon')).toBeDisabled()
  await button('Your team').click()
  await expect(assignments.getByLabel('Canyon')).toBeChecked()
  await button('Add proposed employee').click()
  const other = group('Staff proposal 2')
  await other.getByLabel('Full name').fill('Alex Example')
  await other.getByLabel('Work email').fill('alex@example.invalid')
  await other.getByLabel('Employment classification').selectOption('detailer')
  await other.getByRole('group',{name:'Proposed shop assignments'}).getByLabel('Harbor').check()
  await capture('02-team')

  await button('Services & pricing').click()
  const sizes = ['Sedan','SUV','Crew cab pickup']
  for (const [index,name] of sizes.entries()) {
    await button('Add vehicle category').click()
    const input = setup.getByLabel('Category '+(index+1)+' name')
    await expect(input).toBeFocused()
    await input.fill(name)
  }
  await capture('03-categories')
  const names = ['Exterior renewal','Interior reset','Polish and glaze','Full detail',
    'Protective ceramic coating with extended paint preparation and wheel treatment']
  for (const [i,name] of names.entries()) {
    await button('Add service').click()
    const card=group('Service proposal '+(i+1))
    await card.getByLabel('Service name').fill(name)
    await card.getByLabel('Description').fill('Wash, dry and inspect all surfaces. '.repeat(i===4?15:1).trim())
    await card.getByLabel('Estimated duration (minutes)').fill(String(60+i*30))
    await card.getByLabel('Harbor',{exact:true}).check()
    for(const [j,size] of sizes.entries()) {
      await card.getByLabel(size+' price (USD)').fill(['145','145.5','145.50'][j])
    }
  }
  const card=group('Service proposal 5')
  await card.getByText('Offering and service options').click()
  await card.getByText('Shop-specific pricing and duration').click()
  await card.getByLabel('Customize Harbor').check()
  await card.getByLabel('Duration override (minutes)').fill('210')
  await card.getByLabel('Override SUV price').check()
  await card.getByRole('group',{name:'Override category prices'}).getByLabel('SUV price (USD)').fill('175.50')
  await capture('04-advanced')
  await button('Remove category SUV').click()
  await expect(button('Keep category')).toBeFocused()
  await expect(setup.getByText(/clears 6 draft prices/)).toBeVisible()
  await capture('05-removal')
  await button('Keep category').click()
  await setup.getByLabel('Category 2 name').fill('Sport utility')
  await expect(card.getByRole('group',{name:'Shared category prices'}).getByLabel('Sport utility price (USD)')).toHaveValue('145.5')
  await expect(card.getByRole('group',{name:'Override category prices'}).getByLabel('Sport utility price (USD)')).toHaveValue('175.50')
  const price = card.getByLabel('Sedan price (USD)')
  await price.fill('145.555')
  const refused = page.waitForResponse(r=>r.url().endsWith('/onboarding') && r.request().method()==='PUT')
  await button('Save draft').click()
  expect((await refused).status()).toBe(422)
  await expect(price).toBeFocused()
  await expect(price).toHaveValue('145.555')
  await expect(setup.getByRole('status')).toContainText('Draft not saved')
  await capture('06-rejected-save')
  await price.fill('145.50')
  await button('Remove category Sport utility').click()
  await button('Remove and clear prices').click()
  await expect(card.getByLabel('Sedan price (USD)')).toHaveValue('145.50')
  await expect(card.getByLabel('Sport utility price (USD)')).toHaveCount(0)
  await capture('07-after-removal')

  const business=page.getByRole('combobox',{name:'Business',exact:true})
  const original=await business.inputValue()
  const target=await business.locator('option:not(:checked)').first().getAttribute('value')
  expect(target).toBeTruthy()
  const revalidated=page.waitForResponse(r=>r.url().endsWith('/api/admin/context'))
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
  expect((await revalidated).ok()).toBe(true)
  await expect(price).toHaveValue('145.50')
  for(const proceed of [false,true]) {
    const prompt=page.waitForEvent('dialog').then(async dialog=>{
      expect(dialog.type()).toBe('beforeunload')
      if (proceed) await dialog.accept()
      else await dialog.dismiss()
    })
    await Promise.all([prompt,business.selectOption(target!)])
    if(!proceed) {
      await expect(business).toHaveValue(original)
      await expect(price).toHaveValue('145.50')
    }
  }
  await expect(page).toHaveURL('/setup/'+target)
  await expect(button('Begin setup')).toBeVisible()
  await expect(page.getByText('Jay Sample')).toHaveCount(0)
  await admin.logout()
})
