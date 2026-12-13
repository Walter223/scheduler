import {afterEach, test, expect, vi} from 'vitest'
import {cleanup, fireEvent, render, screen} from '@testing-library/react'
import {useState} from 'react'
import TimezonePicker from '../src/components/TimezonePicker'
import {useTimezones} from '../src/components/useTimezones'

afterEach(()=>{cleanup();vi.unstubAllGlobals()})
function Picker({initial}:{initial?:string}) {
  const [zone,setZone] = useState(initial)
  const catalog=useTimezones(true)
  return <TimezonePicker catalog={catalog} value={zone??catalog.suggested} onChange={setZone} />
}
const zones=['Asia/Tokyo','America/New_York','America/Phoenix','America/Denver','America/Los_Angeles']
test('retry preserves a saved zone, opening shows all zones, and regional search works by keyboard',async()=>{
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(new Response(null,{status:503}))
    .mockResolvedValueOnce(Response.json({timezones:zones})))
  render(<Picker initial="America/Denver"/>)
  const input=screen.getByRole('combobox')
  fireEvent.click(await screen.findByRole('button',{name:'Retry timezones'}))
  await screen.findByText(/Search by city/)
  expect(input).toHaveProperty('value','America/Denver')
  fireEvent.focus(input)
  expect(screen.getAllByRole('option')).toHaveLength(zones.length)
  fireEvent.change(input,{target:{value:'pacific'}})
  fireEvent.keyDown(input,{key:'ArrowDown'})
  fireEvent.keyDown(input,{key:'Enter'})
  expect(input).toHaveProperty('value','America/Los_Angeles')
  fireEvent.click(input)
  fireEvent.click(screen.getByRole('option',{name:/Tokyo/}))
  expect(input).toHaveProperty('value','Asia/Tokyo')
  fireEvent.click(input)
  fireEvent.change(input,{target:{value:'new y'}})
  fireEvent.keyDown(input,{key:'Escape'})
  expect(input).toHaveProperty('value','Asia/Tokyo')
  expect(screen.queryByRole('listbox')).toBeNull()
})
test('only supported local zones are suggested for new configurations',async()=>{
  const local=Intl.DateTimeFormat().resolvedOptions().timeZone
  vi.stubGlobal('fetch',vi.fn().mockResolvedValueOnce(Response.json({timezones:[local]}))
    .mockResolvedValueOnce(Response.json({timezones:zones.filter(zone=>zone!==local)})))
  render(<Picker/>)
  await screen.findByDisplayValue(local)
  cleanup()
  render(<Picker/>)
  await screen.findByText(/Search by city/)
  expect(screen.getByRole('combobox')).toHaveProperty('value','')
})
