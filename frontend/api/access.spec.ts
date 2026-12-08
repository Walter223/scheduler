import {test,expect,control} from './fixtures'

test('session status, CSRF/origin rejection and logout preserve the private contract',async({client})=>{
  const response=await client.get('/api/me')
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toBe('no-store')
  const status=await response.json()
  expect(status.authenticated).toBe(true);expect(typeof status.csrf_token).toBe('string')
  expect((await client.post('/auth/logout')).status()).toBe(403)
  expect((await client.post('/auth/logout',{headers:{'x-csrf-token':status.csrf_token,Origin:'https://evil.invalid'}})).status()).toBe(403)
  expect((await client.post('/auth/logout',{headers:{'x-csrf-token':status.csrf_token}})).status()).toBe(200)
  expect(await (await client.get('/api/me')).json()).toEqual({authenticated:false,user:null,csrf_token:null})
})

test('ineligible persisted identity immediately loses session and signup proof access',async({client,proofClient,identity})=>{
  expect((await proofClient.get('/auth/signup')).status()).toBe(200)
  await control(identity,'suspend')
  expect((await proofClient.get('/auth/signup')).status()).toBe(403)
  expect((await client.get('/api/me')).status()).toBe(200)
  expect((await (await client.get('/api/me')).json()).authenticated).toBe(false)
})

test.describe('Business Manager',()=>{
  test.use({role:'business_manager'})
  test('membership revocation and operational calendar access are forbidden',async({client,identity})=>{
    const me=await (await client.get('/api/me')).json()
    const members=await client.get(`/api/admin/businesses/${identity.business_id}/memberships`)
    expect(members.status()).toBe(200)
    const target=(await members.json()).data.items[0]
    const revoke=await client.post(`/api/admin/businesses/${identity.business_id}/memberships/${target.id}/revoke`,{headers:{'x-csrf-token':me.csrf_token},data:{}})
    expect(revoke.status()).toBe(403)
    const denied=await client.get(`/api/admin/businesses/${identity.business_id}/calendar`,{params:{date:'2026-12-07',days:1,status:'all',limit:50}})
    expect(denied.status()).toBe(403);expect(await denied.json()).toEqual({error:'forbidden'})
  })
})

test('Owner cannot read another business through spoofed calendar or HR identifiers',async({client,identity})=>{
  for(const path of [`/api/admin/businesses/${identity.other_business_id}/calendar?date=2026-12-07&days=1&status=all&limit=50`,`/api/admin/businesses/${identity.other_business_id}/employees`]){
    const response=await client.get(path)
    expect(response.status()).toBe(403);expect(await response.json()).toEqual({error:'forbidden'})
  }
})
