// Only a local CLI option may opt into handling a non-practice market.
export function isFinalMarket(args,run){
  return typeof run==='string'&&run.length>0&&args.run_id===run&&
    typeof args.client_name==='string'&&!!args.client_name.trim()&&args.client_name!=='Verified Delivery Sandbox'&&
    typeof args.goal?.measure==='string'&&!!args.goal.measure.trim()&&args.goal.measure!=='Practice pass.'&&
    args.owner_brief_id==='owner-brief'&&Array.isArray(args.products)&&args.products.includes('product-a')&&
    args.products.every(p=>['product-a','product-b'].includes(p))
}
