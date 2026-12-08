import {execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {test,expect} from '../ci/test'
import {AdminPage} from './pages/AdminPage'
import {ServicesPage} from '../e2e/pages/ServicesPage'
import {ContactPage} from '../e2e/pages/ContactPage'
const path=process.env.BFF_E2E_FIXTURE!
const {users}=JSON.parse(readFileSync(path,'utf8'))
function fixture(action:string){execFileSync('mix',['run','--no-start','scripts/auth_e2e.exs',action],{cwd:'../backend',env:process.env,stdio:'pipe',timeout:120000})}
test('public booking persists once, removes capacity and appears only in its authorized Owner calendar',async({page,browser})=>{
 try{
  fixture('qa_prepare_booking')
  const data=JSON.parse(readFileSync(path+'.qa-booking','utf8'))
  const services=new ServicesPage(page),contact=new ContactPage(page)
  await services.goto();await services.selectDetail(data.service_name,data.vehicle_size);await services.bookDetail(data.service_name)
  await contact.dateInput.fill(data.date);await contact.timeSlot('9:00 AM').click()
  await contact.fillCustomer({'First Name':'QA','Last Name':'Booking',Email:'qa-booking@example.invalid',Phone:'303-555-0100',Make:'QA',Model:'Preview',Notes:'Disposable QA journey'})
  await contact.submitButton.click();await expect(contact.confirmationHeading).toBeVisible()
  fixture('qa_verify_booking') // Independent Repo read; no trust in the POST response.
  await page.goto(`/contact?service=${data.service_id}&size=${data.vehicle_size_id}`)
  const availability=page.waitForResponse(r=>r.url().includes('/api/availability?')&&new URL(r.url()).searchParams.get('date')===data.date)
  await contact.dateInput.fill(data.date);await availability
  await expect(contact.timeSlot('11:00 AM')).toBeVisible();await expect(contact.timeSlot('9:00 AM')).toHaveCount(0)
  const admin=new AdminPage(page)
  await admin.login(users.find((u:{kind:string})=>u.kind==='golden_owner'))
  await expect(page.getByText('Signed in as E2E',{exact:true})).toBeVisible()
  await admin.business.selectOption(String(data.business_id));await admin.openCalendar()
  await admin.calendar.getByLabel('Calendar date').fill(data.date)
  await admin.calendar.getByRole('button',{name:`View ${data.service_name} · 9:00 AM · ${data.shop_name}`,exact:true}).click()
  const detail=page.getByRole('region',{name:'Appointment details'})
  await expect(detail.getByText(`QA Preview · ${data.vehicle_size}`,{exact:true})).toBeVisible()
  await expect(detail.getByText('No Detailers assigned.',{exact:true})).toBeVisible()
  fixture('qa_verify_booking')
  await detail.getByRole('button',{name:'Close appointment'}).click();await admin.logout()
  const other=await browser.newContext()
  try{
   const otherPage=await other.newPage(),manager=new AdminPage(otherPage)
   await manager.login(users.find((u:{kind:string})=>u.kind==='manager'))
   await expect(otherPage.getByText('Signed in as E2E',{exact:true})).toBeVisible()
   await expect(manager.business.getByRole('option',{name:'Magnum Detailing',exact:true})).toHaveCount(0)
   await otherPage.goto(`/admin?business=${data.business_id}`)
   await expect(manager.business).not.toHaveValue(String(data.business_id))
   await expect(otherPage.getByText(data.service_name,{exact:true})).toHaveCount(0)
   const denied=await otherPage.request.get(`/api/admin/businesses/${data.business_id}/calendar?date=${data.date}&days=1&status=all&limit=50`)
   expect(denied.status()).toBe(403);expect(await denied.json()).toEqual({error:'forbidden'})
   await manager.logout()
  }finally{await other.close()}
 }finally{fixture('qa_cleanup_booking')}
})
test.setTimeout(120000)
