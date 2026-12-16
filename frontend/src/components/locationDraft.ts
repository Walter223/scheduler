import type { Address } from '../utils/address'
import { addressErrors } from '../utils/address'
export type Mobile = {service_areas?:string[];dispatch_source?:string;dispatch_location_key?:string;travel_buffer_minutes?:number}
export type Location = {key:string;existing_shop_id?:number;name:string;address?:string;shop_address?:Address;dispatch_address?:Address;timezone?:string;operating_model?:string;mobile?:Mobile}
export type Defaults = {timezone?:string;operating_model?:string;mobile?:Mobile}
export type LocationErrors = Record<string,string>
export function legacyAddressOnly(location: Location) {
  return !!location.address && !location.shop_address && !location.dispatch_address
}

export function locationErrors(locations:Location[],defaults:Defaults,zones:string[],complete:boolean):LocationErrors{
 const errors:LocationErrors={}
 if(defaults.timezone && zones.length && !zones.includes(defaults.timezone)) {
  errors.sharedZone='Choose a supported shared timezone or clear this optional setting.'
 }
 for(const l of locations){
  const zone=l.timezone??defaults.timezone??'',model=l.operating_model||defaults.operating_model
  const mobile={...defaults.mobile,...l.mobile}
  const put=(field:string,message:string)=>{errors[`${l.key}-${field}`]=message}
  if(!l.name.trim())put('name','Give this location a name.')
  else if(new TextEncoder().encode(l.name).length>255)put('name','Shorten this location name.')
  if(l.address && (!l.address.trim() || new TextEncoder().encode(l.address).length>1000))put('address','Enter a valid, shorter address.')
  if(!zone || zones.length>0&&!zones.includes(zone))put('timezone','Choose a supported timezone from the suggestions.')
  if(!['in_shop','mobile','both'].includes(model||''))put('operating_model','Choose how customers receive services.')
  if (!legacyAddressOnly(l)) {
    for (const purpose of ['shop_address', 'dispatch_address'] as const) {
      const needed = purpose === 'shop_address' ? model !== 'mobile' : model !== 'in_shop'
      const problems = addressErrors(l[purpose] ?? { country_code: 'US' }, complete && needed)
      for (const [field, message] of Object.entries(problems)) put(purpose + '.' + field, message)
    }
  }
  if(model!=='in_shop'){
   if(complete&&!mobile.service_areas?.length)put('areas','Add at least one city or service area.')
   if(mobile.service_areas?.some(s=>!s.trim()||new TextEncoder().encode(s).length>200)|| (mobile.service_areas?.length||0)>20)put('areas','Use up to 20 areas, each no more than 200 bytes.')
   if(complete&&!['this_location','location_key'].includes(mobile.dispatch_source||''))put('dispatch','Choose where your mobile team starts.')
   if(mobile.dispatch_source==='location_key'&&!locations.some(x=>x.key===mobile.dispatch_location_key))put('dispatch','Choose an available starting location.')
   if((complete||mobile.travel_buffer_minutes!==undefined)&&(!Number.isInteger(mobile.travel_buffer_minutes)||mobile.travel_buffer_minutes!<0||mobile.travel_buffer_minutes!>240))put('buffer','Enter whole minutes from 0 to 240.')
  }
 }
 return errors
}

export function cleanLocationInputs<T extends {locations:Location[];defaults:Defaults}>(proposal:T):T {
 const clean=(mobile:Mobile):Mobile=>({...mobile,...(mobile.service_areas?{service_areas:mobile.service_areas.map(s=>s.trim()).filter(Boolean)}:{})})
 return {...proposal,defaults:{...proposal.defaults,...(proposal.defaults.mobile?{mobile:clean(proposal.defaults.mobile)}:{})},locations:proposal.locations.map(l=>({...l,...(l.mobile?{mobile:clean(l.mobile)}:{})}))}
}

// Calculate against the full list so mobile dispatch references resolve by key.
export function assignableLocations(locations:Location[], defaults:Defaults, zones:string[], shops:{id:number}[]) {
  const errors = locationErrors(locations, defaults, zones, true)
  const incomplete = new Set(Object.keys(errors).map(key=>key.slice(0,key.lastIndexOf('-'))))
  return locations.filter(location => {
    if (!location.key || (location.existing_shop_id !== undefined && !shops.some(s=>s.id===location.existing_shop_id))) return false
    return !incomplete.has(location.key)
  })
}
