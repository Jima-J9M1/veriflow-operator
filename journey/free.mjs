// Sandbox only. Adapted from the Week 2 adapter. The caller passes one scoped JSON prompt.
import {readFileSync} from "node:fs";
import {parseEnv} from "node:util";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const base=resolve(process.argv[2]);
const {nvidiaFree,freeRouter}=await import(pathToFileURL(resolve(base,"dist/workflow/portable.js")));
const file=parseEnv(readFileSync(resolve(base,".env"),"utf8"));
const router=process.argv[3]==="openrouter";
const role=process.argv[4];
if(!["builder","examiner"].includes(role))throw Error("Unknown model role");
const {keys,models}=router?freeRouter(file):nvidiaFree({
  NVIDIA_FREE_BUILDER_KEY:file.NVIDIA_FREE_BUILDER_KEY??file.NVIDIA_FREE_FREE_API,
  NVIDIA_FREE_EXAMINER_KEY:file.NVIDIA_FREE_EXAMINER_KEY??file.NVIDEIA_FREE_API_2,
  HARNESS_BUILDER_MODEL:"nvidia/nemotron-3.5-lightning-30b-a3b",
  HARNESS_EXAMINER_MODEL:"poolside/laguna-xs-2.1",OPENROUTER_PAID_KEY:file.OPENROUTER_PAID_KEY
});
if(keys[role]===file.OPENROUTER_PAID_KEY?.trim())throw Error("Paid credential forbidden");
const model=models[role];
const messages=JSON.parse(readFileSync(0,"utf8"));
const url=router?"https://openrouter.ai/api/v1/chat/completions":"https://integrate.api.nvidia.com/v1/chat/completions";
try{
  const response=await fetch(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(35000),
    headers:{"Content-Type":"application/json",Authorization:"Bearer "+keys[role]},
    body:JSON.stringify({model,messages,temperature:0,max_tokens:220,stream:false,
      ...(model.includes("nemotron")?{chat_template_kwargs:{enable_thinking:false}}:{}),
      ...(router?{provider:{max_price:{prompt:0,completion:0,request:0}},plugins:[]}:{}),
      response_format:{type:"json_object"}})});
  if(!response.ok)throw Error("HTTP "+response.status);
  const data=await response.json();
  if((data.usage?.cost??0)!==0||data.model!==model)throw Error("Provider mismatch");
  console.log(JSON.stringify({model,input:data.usage?.prompt_tokens,output:data.usage?.completion_tokens,
    cost:data.usage?.cost??null,answer:data.choices[0].message.content}));
}catch(err){
  console.log(JSON.stringify({model,error:/^HTTP \d+$/.test(err.message)?err.message:"Provider failure"}));
}
