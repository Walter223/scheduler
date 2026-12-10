import {test,expect,origin,control,verifySignup} from './fixtures'

test('signup metadata rejects absent proof, preserves repeated bound reads and expires safely',async({request,proofClient,identity})=>{
  for(let i=0;i<2;i++){
    const missing=await request.get('/auth/signup')
    expect(missing.status()).toBe(403)
    expect(await missing.json()).toEqual({error:'signup_verification_required'})
    const valid=await proofClient.get('/auth/signup')
    expect(valid.status()).toBe(200)
    expect(typeof (await valid.json()).csrf_token).toBe('string')
  }
  await control(identity,'expire_proof')
  expect((await proofClient.get('/auth/signup')).status()).toBe(403)
})

test('signup contracts reject missing proof, CSRF, origin, invalid timezone and conflicting replay',async({request,client,proofClient,identity})=>{
  const data={business:{name:'API created business',slug:`qa-api-${identity.key}-created`},shop:{name:'Initial API shop',slug:'main',timezone:'America/Denver'}}
  expect((await request.post('/auth/signup/business',{headers:{Origin:origin},data})).status()).toBe(403)
  const status=await proofClient.get('/auth/signup')
  expect(status.status()).toBe(200)
  const {csrf_token}=await status.json()
  const headers={'x-csrf-token':csrf_token}
  expect((await proofClient.post('/auth/signup/business',{headers:{Origin:'https://evil.invalid'},data})).status()).toBe(403)
  expect((await proofClient.post('/auth/signup/business',{data})).status()).toBe(403)
  expect((await proofClient.post('/auth/signup/business?bad=query',{headers,data})).status()).toBe(422)
  expect((await proofClient.post('/auth/signup/business',{headers,data:{...data,shop:{...data.shop,timezone:'Invalid/Zone'}}})).status()).toBe(422)
  const created=await proofClient.post('/auth/signup/business',{headers,data})
  expect(created.status()).toBe(200)
  const result=(await created.json()).data
  const retries=await Promise.all([proofClient.post('/auth/signup/business',{headers,data}),proofClient.post('/auth/signup/business',{headers,data})])
  for(const retry of retries){expect(retry.status()).toBe(200);expect((await retry.json()).data).toEqual(result)}
  expect((await proofClient.post('/auth/signup/business',{headers,data:{...data,business:{...data.business,name:'Changed retry'}}})).status()).toBe(409)
  expect(await verifySignup(identity)).toEqual({verified:true})
  const context=await (await client.get('/api/admin/context')).json()
  expect(context.businesses.map((b:{id:number})=>b.id).sort()).toEqual([identity.business_id,result.business_id].sort())
  await control(identity,'expire_proof')
  expect((await proofClient.get('/auth/signup')).status()).toBe(403)
})

test.describe('pending verified identity',()=>{
  test.use({role:'pending'})
  test('successful authorized signup activates only its identity and never issues a normal session',async({client,proofClient,identity})=>{
    expect(await (await client.get('/api/me')).json()).toEqual({authenticated:false,user:null,csrf_token:null})
    const {csrf_token}=await (await proofClient.get('/auth/signup')).json()
    const created=await proofClient.post('/auth/signup/business',{headers:{'x-csrf-token':csrf_token},data:{business:{name:'Pending API business',slug:`qa-api-${identity.key}-created`},shop:{name:'Initial shop',slug:'main',timezone:'America/Denver'}}})
    expect(created.status()).toBe(200)
    expect(await verifySignup(identity)).toEqual({verified:true})
    expect(await (await proofClient.get('/api/me')).json()).toEqual({authenticated:false,user:null,csrf_token:null})
  })
})
