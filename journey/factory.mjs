// The Week 2 MCP server and its database are independent of the operator process.
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
const [dist,root,op]=process.argv.slice(2);
const req=JSON.parse(readFileSync(0,"utf8"));
const load=f=>import(pathToFileURL(join(dist,f+".js")).href);
Object.assign(process.env,{HARNESS_SHIFT:"1",HARNESS_SHIFT_PLAN:"1",HARNESS_WORKFLOW_MODE:"interview-v1",SIMHOURS_BUDGET_USD:"0"});
// No requests leave this process. Only simulate the world acknowledgement.
const url="https://simulation.invalid/mcp";
globalThis.fetch=async (input,options={})=>{
  assert.equal(String(input),url);
  if(options.method!=="POST")return new Response(null,{status:405});
  const {id,method,params}=JSON.parse(options.body);
  if(id===undefined)return new Response(null,{status:202});
  let result;
  if(method==="initialize") result={protocolVersion:params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:"local",version:"1"}};
  else {
    assert.equal(method,"tools/call");
    assert.equal(params.name,"mark_build_complete");
    result={content:[],structuredContent:{ok:true,data:{}}};
  }
  return Response.json({jsonrpc:"2.0",id,result});
};
const {RuntimeStore}=await load("storage"),{OrderStore}=await load("orders");
const {IdempotencyStore}=await load("idempotency"),{buildFrontDoorServer}=await load("frontDoor");
const {buildInProcessDispatcher}=await load("relay/dispatcher");
const db=new RuntimeStore(root);
const orders=new OrderStore(join(root,"orders.json"),undefined,undefined,db);
const server=buildFrontDoorServer({name:"practice",version:"1.0.0",repoUrl:"",harnesses:[],models:[]},
  new IdempotencyStore(join(root,"ids.json"),db),orders,{dataDir:root});
const dispatch=await buildInProcessDispatcher(server);
const dir=join(root,"shift");
const ids={run_id:req.run,order_id:req.id};
const status=()=>dispatch("order_status",ids);
let result;
if(op==="submit"){
  const plan=JSON.parse(readFileSync(new URL("./scope.json",import.meta.url)));
  const source=readFileSync(new URL("./pilot.mjs",import.meta.url));
  assert.equal(createHash("sha256").update(source).digest("hex"),plan.v1.sha256);
  assert.equal(req.scope,plan.v1.request);
  assert.equal(req.company,plan.client);
  mkdirSync(dir,{recursive:true});
  writeFileSync(join(dir,"plan.json"),JSON.stringify(plan));
  writeFileSync(join(dir,"v1.mjs"),source);
  const reply=await dispatch("submit_order",{...ids,kind:"new_product",client_name:req.company,request_text:req.scope,
    virtual_now:"2026-12-14T09:00:00Z",world:{mcp_url:url,factory_token:"simulation",app_token:"product",expires_at:"2099-01-01"}});
  assert.equal(reply.output?.accepted,true,JSON.stringify(reply));
  // Keep this short-lived server alive until its asynchronous release finishes.
  for(let n=0;n<300;n++){
    const current=(await status()).output;
    if(current.state==="live")break;
    if(current.state==="failed")throw Error(current.note);
    await delay(40);
  }
  result=reply.output;
}else if(op==="status"){
  const r=await status();
  if(r.output)result={state:r.output.state,commit:r.output.release?.commit_sha};
  else if(r.error?.message==="Unknown order_id: "+req.id && !orders.get(req.id,req.run))
    result={state:"absent"};
  else throw Error("Unconfirmed Factory status");
}else if(op==="verify"){
  const [job]=orders.all();
  assert.equal(orders.all().length,1);
  assert.equal(job.order_id,req.id);
  assert.equal(job.state,"live");
  const {restoreShift,shiftDelivery}=await load("workflow/shift");
  await restoreShift(job,root,db);
  for(const [i,sailing] of ["S1","S1","S2"].entries()){
    const r=await shiftDelivery(job,"boarding.ready",{booking:"B1",sailing},"now","attempt-"+i);
    assert.equal(r.status,"handled");
  }
  result={orders:orders.all().length,notices:readdirSync(join(dir,"notices")).length,events:3,release:job.release.commit_sha};
}else throw Error("Unknown command");
db.close();
console.log(JSON.stringify(result));
