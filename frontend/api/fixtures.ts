import {test as base,expect} from '@playwright/test'
import type {APIRequestContext} from '@playwright/test'
import {randomUUID} from 'node:crypto'
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {fixtures} from '../e2e/runner'

type Identity={key:string;business_id:number;other_business_id:number;shop_id:number;token:string|null;proof:string;binding:string}
type Event={method:string;path:string;status:number}
export const origin='http://127.0.0.1:5174'
export const test=base.extend<{
  role:'business_owner'|'business_manager'|'pending'
  identity:Identity
  client:APIRequestContext
  proofClient:APIRequestContext
  events:Event[]
  diagnostics:void
}>({
  role:['business_owner',{option:true}],
  events:async({baseURL},run)=>{if(baseURL!==origin)throw Error('API tests require the owned origin');await run([])},
  request:async({playwright,events},run)=>{
    const context=await playwright.request.newContext({baseURL:origin})
    try{await run(record(context,events))}finally{await context.dispose()}
  },
  identity:async({role},run)=>{
    const {runId}=JSON.parse(readFileSync(process.env.MAGNUM_E2E_MANIFEST!,'utf8'))
    const key=randomUUID()
    try{await run(JSON.parse(await fixtures('api-prepare',runId,key,role)))}
    finally{await fixtures('api-cleanup',runId,key)}
  },
  client:async({playwright,identity,events},run)=>{
    const context=await playwright.request.newContext({baseURL:origin,extraHTTPHeaders:{Origin:origin},storageState:{cookies:identity.token?[cookie('magnum_session_dev',identity.token)]:[],origins:[]}})
    try{await run(record(context,events))}finally{await context.dispose()}
  },
  proofClient:async({playwright,identity,events},run)=>{
    const context=await playwright.request.newContext({baseURL:origin,extraHTTPHeaders:{Origin:origin},storageState:{cookies:[cookie('magnum_onboarding_dev',identity.proof),cookie('magnum_onboarding_binding_dev',identity.binding)],origins:[]}})
    try{await run(record(context,events))}finally{await context.dispose()}
  },
  diagnostics:[async({events},run,info)=>{
    await run()
    if(process.env.MAGNUM_CI_REPORT_DIR && info.status!==info.expectedStatus){
      mkdirSync(process.env.MAGNUM_CI_REPORT_DIR,{recursive:true})
      writeFileSync(join(process.env.MAGNUM_CI_REPORT_DIR,`${info.testId.replace(/[^a-zA-Z0-9-]/g,'')}-network.json`),JSON.stringify(events))
    }
  },{auto:true}],
})
function cookie(name:string,value:string){return {name,value,domain:'127.0.0.1',path:'/',expires:-1,httpOnly:true,secure:false,sameSite:'Lax' as const}}
function record(context:APIRequestContext,events:Event[]):APIRequestContext{
  return new Proxy(context,{get(target,key){
    const value=Reflect.get(target,key)
    if(typeof value!=='function')return value
    if(!['get','post','put','delete','patch','head'].includes(String(key)))return value.bind(target)
    return async(...args:unknown[])=>{
      const response=await value.apply(target,args)
      events.push({method:String(key).toUpperCase(),path:new URL(response.url()).pathname,status:response.status()})
      return response
    }
  }})
}
export async function control(identity:Identity,action:string){
  const {runId}=JSON.parse(readFileSync(process.env.MAGNUM_E2E_MANIFEST!,'utf8'))
  return JSON.parse(await fixtures('api-control',runId,identity.key,action))
}
export async function verifySignup(identity:Identity){
  const {runId}=JSON.parse(readFileSync(process.env.MAGNUM_E2E_MANIFEST!,'utf8'))
  return JSON.parse(await fixtures('api-verify-signup',runId,identity.key))
}
export {expect}
