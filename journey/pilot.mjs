// Reviewed sandbox product. One boarding notice per sailing and booking.
import {mkdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {createHash} from "node:crypto";
export const mold={event:"boarding.ready",required:["sailing","booking"]};
function key(p){
  if(!mold.required.every(k=>typeof p?.[k]==="string"&&p[k].trim()))return null;
  return createHash("sha256").update(JSON.stringify([p.sailing,p.booking])).digest("hex");
}
export function start({dir}){
  const out=join(dir,"notices");
  mkdirSync(out,{recursive:true});
  return {async deliver(event,p){
    const id=key(p);
    if(event!==mold.event||!id)return {status:"rejected",summary:"Invalid boarding request"};
    try{writeFileSync(join(out,id),JSON.stringify(p),{flag:"wx"});}
    catch(e){if(e.code!=="EEXIST")throw e;}
    return {status:"handled",summary:id};
  }};
}
export async function test(){
  const p={booking:"B1",sailing:"S1"};
  return [
    {id:"duplicate",pass:key(p)===key({...p})},
    {id:"other-sailing",pass:key(p)!==key({...p,sailing:"S2"})},
    {id:"missing",pass:key({})===null}
  ];
}
