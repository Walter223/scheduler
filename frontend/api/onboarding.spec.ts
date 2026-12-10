import {randomUUID} from 'node:crypto'
import {test,expect} from './fixtures'

test('Owner begins, saves and resumes a private onboarding draft without applying records',async({client,identity})=>{
  const {csrf_token}=await (await client.get('/api/me')).json()
  const path=`/api/admin/businesses/${identity.business_id}/onboarding`
  const headers={'x-csrf-token':csrf_token}
  const created=await client.post(path,{headers,data:{}})
  expect(created.status()).toBe(200)
  const {data:draft}=await created.json()
  const update={revision:draft.revision,request_id:randomUUID(),state:'locations',proposal:draft.proposal}
  const savedResponse=await client.put(path,{headers,data:update})
  expect(savedResponse.status()).toBe(200)
  const {data:saved}=await savedResponse.json()
  const retry=await client.put(path,{headers,data:update})
  expect(retry.status()).toBe(200)
  expect((await retry.json()).data).toEqual(saved)
  const resumed=await client.get(path)
  expect(resumed.status()).toBe(200)
  expect((await resumed.json()).data).toEqual(saved)
  expect(saved.state).toBe('locations');expect(saved.revision).toBe(1)
  expect(saved.readiness.published).toBe(false)
  expect(resumed.headers()['cache-control']).toBe('no-store')
})
