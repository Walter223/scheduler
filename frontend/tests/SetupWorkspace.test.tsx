import { afterEach, test, expect, vi } from 'vitest'
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import SetupWorkspace from '../src/components/SetupWorkspace'
const draft = {schema_version:1,revision:0,state:'provisioning_complete',proposal:{locations:[],defaults:{},employees:[],services:[],branding:{}},applied:{shops:[{id:1,name:'Main',timezone:'America/Denver'}]}}
afterEach(()=>{cleanup();vi.unstubAllGlobals()})
test('loads existing shop without duplicating it and leaves planned areas honest',async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({data:draft})))
  render(<SetupWorkspace businessId={1}/>);await screen.findByText('Saved setup loaded.')
  fireEvent.click(screen.getByRole('button',{name:'Configure Main'}))
  expect((screen.getByRole('button',{name:'Configure Main'}) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(screen.getByRole('button',{name:'Locations'}))
  expect(screen.getByLabelText('Location name')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Branding'}))
  expect(screen.getByLabelText('Business display name')).toBeTruthy()
})
for (const status of [401,403]) test(`denied ${status} clears private draft`,async()=>{
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(null,{status})))
  render(<SetupWorkspace businessId={1}/>);await screen.findByText(/Setup access is unavailable/)
  expect(screen.queryByText('Main')).toBeNull()
})
test('revision conflict requires explicit reload',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts?:RequestInit)=>url==='/api/me'?Response.json({authenticated:true,csrf_token:'masked'}):opts?.method?new Response(null,{status:409}):Response.json({data:draft})))
  render(<SetupWorkspace businessId={1}/>);await screen.findByText('Saved setup loaded.')
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}))
  await screen.findByText(/Another save changed/)
  expect((screen.getByRole('button',{name:'Save draft'}) as HTMLButtonElement).disabled).toBe(true)
})
test('uncertain save retries exact request without editing',async()=>{
  const bodies:string[]=[]
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts?:RequestInit)=>{
    if(url==='/api/me')return Response.json({authenticated:true,csrf_token:'masked'})
    if(opts?.method){bodies.push(String(opts.body));throw Error('network')}
    return Response.json({data:draft})
  }))
  render(<SetupWorkspace businessId={1}/>);await screen.findByText('Saved setup loaded.')
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}))
  fireEvent.click(await screen.findByRole('button',{name:'Retry identical save'}))
  await waitFor(()=>expect(bodies.length).toBe(2));expect(bodies[0]).toBe(bodies[1])
})
test('business switch rejects late response',async()=>{
  let resolve!:(r:Response)=>void
  vi.stubGlobal('fetch',vi.fn((url:string)=>url.includes('/1/')?new Promise<Response>(r=>{resolve=r}):Promise.resolve(Response.json({data:{...draft,applied:{shops:[]}}}))))
  const view=render(<SetupWorkspace businessId={1}/>);view.rerender(<SetupWorkspace businessId={2}/> )
  await screen.findByText('Saved setup loaded.');resolve(Response.json({data:draft}))
  await waitFor(()=>expect(screen.queryByRole('button',{name:'Configure Main'})).toBeNull())
})
test('Services saves only catalog proposals and resumes the server response',async()=>{
  let stored = draft as unknown as Record<string, unknown>
  let body = ''
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts?:RequestInit)=>{
    if(url==='/api/me')return Response.json({authenticated:true,csrf_token:'masked'})
    if(opts?.method){body=String(opts.body);const request=JSON.parse(body);stored={...stored,revision:1,proposal:request.proposal};return Response.json({data:stored})}
    return Response.json({data:stored})
  }))
  const view=render(<SetupWorkspace businessId={1}/>);await screen.findByText('Saved setup loaded.')
  fireEvent.click(screen.getByRole('button',{name:'Services & pricing'}))
  expect(screen.getByText(/Configuration is deferred/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Add vehicle category'}))
  fireEvent.change(screen.getByLabelText('Category 1 name'),{target:{value:'Custom car'}})
  fireEvent.click(screen.getByText('Need a starting point?'))
  fireEvent.click(screen.getByRole('button',{name:'Use exterior-care suggestion'}))
  fireEvent.change(screen.getByLabelText('Custom car price (USD)'),{target:{value:'105.25'}})
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}))
  await screen.findByText('Saved to this business.')
  expect(JSON.parse(body).proposal.services[0].prices[0].price_cents).toBe(10525)
  view.unmount();render(<SetupWorkspace businessId={1}/>);await screen.findByText('Saved setup loaded.')
  fireEvent.click(screen.getByRole('button',{name:'Services & pricing'}))
  expect(screen.getByLabelText('Custom car price (USD)')).toHaveProperty('value','105.25')
})

test('load failure offers retry only, and Begin setup requires a confirmed missing draft', async () => {
  let resolve!: (response: Response) => void
  vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise<Response>(done => {resolve = done}))
    .mockResolvedValueOnce(new Response(null,{status:404})))
  render(<SetupWorkspace businessId={1} />)
  expect(screen.getByRole('status').textContent).toContain('Loading')
  expect(screen.queryByRole('button')).toBeNull()
  resolve(new Response(null,{status:503}))
  await screen.findByText(/could not be loaded/)
  expect(screen.queryByRole('button',{name:'Begin setup'})).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Retry loading'}))
  await screen.findByRole('button',{name:'Begin setup'})
})

test('solo step advances once, stays locked during save, and retries the same checkpoint after interruption', async () => {
  const staff = {...draft,state:'employees',revision:2,proposal:{...draft.proposal,
    locations:[{key:'main',existing_shop_id:1,name:'Main',address:'1 Main',operating_model:'in_shop',timezone:'America/Denver'}]}}
  const bodies: string[] = []
  let interrupt!: () => void
  vi.stubGlobal('fetch',vi.fn(async (url:string, opts?:RequestInit) => {
    if (url === '/api/me') return Response.json({authenticated:true,csrf_token:'masked'})
    if (opts?.method === 'PUT') {
      bodies.push(String(opts.body))
      if (bodies.length === 1) return new Promise<Response>((_,reject)=>{interrupt=()=>reject(Error('offline'))})
      return Response.json({data:{...staff,revision:3,state:'services_pricing'}})
    }
    return Response.json({data:staff})
  }))
  render(<SetupWorkspace businessId={1}/>)
  const advance = await screen.findByRole('button',{name:'Continue without a team'})
  fireEvent.click(advance)
  fireEvent.click(advance)
  await waitFor(() => expect(bodies).toHaveLength(1))
  expect(advance).toHaveProperty('disabled',true)
  expect(screen.getByRole('button',{name:'Review & finish'})).toHaveProperty('disabled',true)
  interrupt()
  fireEvent.click(await screen.findByRole('button',{name:'Retry identical save'}))
  await screen.findByText('Skipped · no team planned')
  expect(bodies).toHaveLength(2)
  expect(bodies[1]).toBe(bodies[0])
  expect(JSON.parse(bodies[0])).toMatchObject({state:'services_pricing',revision:2,proposal:{employees:[]}})
  expect(JSON.parse(bodies[0]).proposal.locations).toEqual(staff.proposal.locations)
  expect(document.activeElement).toBe(screen.getByRole('region',{name:'Services & pricing'}))
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50')
})

test('unsaved edits survive step navigation and a rejected session clears the whole plan', async () => {
  vi.stubGlobal('fetch',vi.fn(async (url:string) => url === '/api/me'
    ? new Response(null,{status:401}) : Response.json({data:{...draft,state:'locations'}})))
  render(<SetupWorkspace businessId={1}/>)
  const address = await screen.findByLabelText('Street address')
  fireEvent.change(address,{target:{value:'Unsaved Fictional Road'}})
  fireEvent.click(screen.getByRole('button',{name:'Review & finish'}))
  expect(screen.getByText(/Unsaved Fictional Road/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Edit locations'}))
  expect(screen.getByLabelText('Street address')).toHaveProperty('value','Unsaved Fictional Road')
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}))
  await screen.findByText(/Setup access is no longer available/)
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(screen.queryByDisplayValue('Unsaved Fictional Road')).toBeNull()
  expect(screen.queryByRole('button',{name:'Begin setup'})).toBeNull()
})

test('draft navigation preserves unsaved names, excludes unfinished locations and guards linked removals',async()=>{
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/timezones')
    ? Response.json({timezones:['America/Denver','America/Phoenix']}) : Response.json({data:draft})))
  render(<SetupWorkspace businessId={1}/>)
  await screen.findByText('Saved setup loaded.')
  const leave=()=>window.dispatchEvent(new Event('beforeunload',{cancelable:true}))
  const click=(name:string)=>fireEvent.click(screen.getByRole('button',{name}))
  expect(leave()).toBe(true)
  click('Locations')
  click('Add another planned location')
  click('Your team')
  click('Add proposed employee')
  fireEvent.change(screen.getByLabelText('Full name'),{target:{value:'Alex Sample'}})
  expect(screen.queryByLabelText('New location')).toBeNull()
  expect(screen.getByText(/Finish a location/)).toBeTruthy()
  click('Go to Locations')
  const change=(label:string,value:string)=>fireEvent.change(screen.getAllByLabelText(label)[1],{target:{value}})
  change('Location name','East')
  change('Street address','2 Fictional Way')
  change('City or town','Phoenix')
  change('State or territory','AZ')
  change('ZIP code','85004')
  change('Location timezone','America/Phoenix')
  click('Your team')
  fireEvent.click(screen.getByLabelText('East'))
  click('Go to Locations')
  change('Location name','Renamed')
  expect(screen.getByRole('button',{name:'Remove planned location Renamed'})).toHaveProperty('disabled',true)
  fireEvent.focus(window)
  click('Your team')
  expect(screen.getByLabelText('Full name')).toHaveProperty('value','Alex Sample')
  const assigned = within(screen.getByRole('group',{name:'Proposed shop assignments'})).getByLabelText('Renamed')
  expect(assigned).toHaveProperty('checked',true)
  fireEvent.click(screen.getByText(/Management & account access/))
  const manage = within(screen.getByRole('group',{name:'Shop management responsibility'})).getByLabelText('Renamed')
  fireEvent.click(manage)
  expect(assigned).toHaveProperty('disabled',true)
  fireEvent.click(manage)
  expect(assigned).toHaveProperty('disabled',false)
  expect(leave()).toBe(false)
  fireEvent.click(assigned)
  click('Go to Locations')
  click('Remove planned location Renamed')
  click('Your team')
  expect(screen.queryByLabelText('Renamed')).toBeNull()
})

test('unavailable session check keeps edits locked for retry, confirmed denial clears them',async()=>{
  let attempt=0
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url==='/api/me'
    ? new Response(null,{status:++attempt===1 ? 503 : 403}) : Response.json({data:draft})))
  render(<SetupWorkspace businessId={1}/>)
  await screen.findByText('Saved setup loaded.')
  fireEvent.click(screen.getByRole('button',{name:'Locations'}))
  fireEvent.change(screen.getByLabelText('Location name'),{target:{value:'Private name'}})
  fireEvent.click(screen.getByRole('button',{name:'Save draft'}))
  const retry=await screen.findByRole('button',{name:'Retry identical save'})
  expect(screen.getByLabelText('Location name')).toHaveProperty('value','Private name')
  fireEvent.click(retry)
  await screen.findByText(/Setup access is no longer available/)
  expect(screen.queryByDisplayValue('Private name')).toBeNull()
  expect(window.dispatchEvent(new Event('beforeunload',{cancelable:true}))).toBe(true)
})

test('empty services can be deferred, a rejected advance stays at Services with a clear next action',async()=>{
  const original={...draft,state:'services_pricing',revision:3,proposal:{...draft.proposal,
    locations:[{key:'main',existing_shop_id:1,name:'Main',address:'1 Main',operating_model:'in_shop',timezone:'America/Denver'}]}}
  const states:string[]=[]
  vi.stubGlobal('fetch',vi.fn(async(url:string,opts?:RequestInit)=>{
    if(url==='/api/me') return Response.json({authenticated:true,csrf_token:'masked'})
    if(url.endsWith('/timezones')) return Response.json({timezones:['America/Denver']})
    if(opts?.method==='PUT'){
      const request=JSON.parse(String(opts.body))
      states.push(request.state)
      if(request.state==='branding') return new Response(null,{status:422})
      return Response.json({data:{...original,revision:4}})
    }
    return Response.json({data:original})
  }))
  render(<SetupWorkspace businessId={1}/>)
  fireEvent.click(await screen.findByRole('button',{name:'Save draft'}))
  await screen.findByText('Saved to this business.')
  fireEvent.click(screen.getByRole('button',{name:'Save and continue'}))
  await screen.findByText(/Add at least one service to continue/)
  expect(screen.getByRole('button',{name:'Services & pricing'}).getAttribute('aria-current')).toBe('step')
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50')
  expect(states).toEqual(['services_pricing','branding'])
})

test('an incomplete address edited after reaching Team returns to the invalid field without losing the plan',async()=>{
  const staff = {...draft,state:'employees',revision:2,proposal:{...draft.proposal,
    locations:[{key:'main',existing_shop_id:1,name:'Main',address:'1 Main',operating_model:'in_shop',timezone:'America/Denver'}]}}
  const fetcher=vi.fn(async(url:string,opts?:RequestInit)=>{
    if(opts?.method) throw Error('No write expected')
    return url.endsWith('/timezones') ? Response.json({timezones:['America/Denver']}) : Response.json({data:staff})
  })
  vi.stubGlobal('fetch',fetcher)
  render(<SetupWorkspace businessId={1}/>)
  fireEvent.click(await screen.findByRole('button',{name:'Go to Locations'}))
  expect(screen.getByText('1 Main')).toBeTruthy()
  fireEvent.click(screen.getByRole('button',{name:'Enter structured addresses'}))
  expect(screen.getByLabelText('Street address')).toHaveProperty('value','')
  fireEvent.change(screen.getByLabelText('Street address'),{target:{value:'1 Main'}})
  fireEvent.change(screen.getByLabelText('Street address'),{target:{value:''}})
  fireEvent.click(screen.getByRole('button',{name:'Your team'}))
  fireEvent.click(screen.getByRole('button',{name:'Continue without a team'}))
  expect(screen.getByText('Enter the street address.')).toBeTruthy()
  expect(document.activeElement).toBe(screen.getByLabelText('Street address'))
  expect(fetcher.mock.calls.some(([,opts])=>opts?.method)).toBe(false)
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('33')
})
