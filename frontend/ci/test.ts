import {test as base} from '@playwright/test'
import {mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
export * from '@playwright/test'
export const test=base.extend<{safeCIDiagnostics:void}>({
 safeCIDiagnostics:[async({page},use,info)=>{
  if(!process.env.MAGNUM_CI_REPORT_DIR){await use();return}
  const events:{method:string;path:string;status:number}[]=[]
  page.on('response',r=>{
   const url=new URL(r.url())
   if(['http://localhost:5174','http://127.0.0.1:5174'].includes(url.origin))events.push({method:r.request().method(),path:url.pathname,status:r.status()})
  })
  await use()
  if(info.status!==info.expectedStatus){
   const folder=process.env.MAGNUM_CI_REPORT_DIR!
   mkdirSync(folder,{recursive:true})
   const id=`${info.testId.replace(/[^a-zA-Z0-9-]/g,'').slice(0,100)}-${info.retry}`
   writeFileSync(join(folder,`${id}-network.json`),JSON.stringify(events,null,2))
   // No Keycloak credential/verification screens, DOM dumps, cookies, raw traces or videos.
   if(['http://localhost:5174','http://127.0.0.1:5174'].includes(new URL(page.url()).origin)){
    try{await page.screenshot({path:join(folder,`${id}-failure.png`),fullPage:true,mask:[page.locator('input,textarea')]})}
    catch{writeFileSync(join(folder,`${id}-screenshot-unavailable.json`),'{}')}
   }
  }
 },{auto:true}],
})
