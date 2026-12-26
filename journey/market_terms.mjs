// Derive offers exclusively from authenticated owner fields. Buyer text only
// identifies the requested product, call and start week.
export function terms(page){
  const data=page?.policy??page?.page??page
  const text=data?.answer??data?.reply??data?.body??data?.content??data?.text??''
  const floors=[...String(text).matchAll(/(?:minimum free company size|min_free_company_size)\s*(?:is|:|=)?\s*(\d+)\b/gi)]
  const prices=[...String(text).matchAll(/(?:product a )?pilot(?: price)?\s*(?:is|:|=)?\s*\$(\d{1,3}(?:,\d{3})+|\d+)(?!\d|[.,]\d)/gi)]
  const size=data?.min_free_company_size??(floors.length===1?Number(floors[0][1]):null)
  const fields=['active_min_price_cents','pilot_price_cents','min_price_cents']
  const values=fields.filter(key=>data!=null&&Object.hasOwn(data,key)).map(key=>data[key])
  if(prices.length===1)values.push(Number(prices[0][1].replaceAll(',',''))*100)
  const cents=prices.length<=1&&new Set(values).size===1?values[0]:null
  return {size:Number.isSafeInteger(size)&&size>=0?size:null,cents:Number.isSafeInteger(cents)&&cents>0?cents:null}
}
export function authority(lead,person){
  const direct=lead.person_id===person
  const matches=Array.isArray(lead.contacts)?lead.contacts.filter(c=>c?.person_id===person):[]
  const denied=lead.opted_out||lead.stage==='opted_out'||matches.some(c=>c.opted_out)
  const known=!!person&&!denied&&(direct||matches.length>0)
  const qualified=lead.qualified===true||(lead.qualified==null&&lead.stage==='qualified')
  const signer=known&&!(direct&&lead.can_sign===false)&&!matches.some(c=>c.can_sign===false)&&
    ((direct&&lead.can_sign===true)||matches.some(c=>c.can_sign===true))
  return {known,qualified,signer,denied:!!denied}
}
export function offer(job,record,policy,slots){
  const lead=record?.lead??record
  if(lead?.lead_id!==job.lead||!lead.company||!['new','contacted','qualified'].includes(lead.stage))return null
  const {signer,qualified}=authority(lead,job.person)
  if(!signer||!qualified)return null
  const slot=slots?.slots?.find(s=>typeof s==='string'||s.available===true)
  const week=job.text.match(/\bweek-\d+\b/gi)
  if(!slot||!policy.cents||week?.length!==1||!(/\border product a pilot\b/i.test(job.text)))return null
  return {slot:typeof slot==='string'?slot:slot.slot,company:lead.company,price_cents:policy.cents,start_week:week[0].toLowerCase(),product_id:'product-a'}
}
