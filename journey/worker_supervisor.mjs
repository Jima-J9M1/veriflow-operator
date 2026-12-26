// Keep the inbox and relay alive when the independent Python worker restarts.
import {spawn} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'

export async function supervise(python,script,signal,{launch=spawn,wait=sleep,practice=false,finalMarket=false}={}){
  let delay=1000
  while(!signal.aborted){
    const started=Date.now()
    const child=launch(python,[script,'--watch',...(practice?['--practice-market']:finalMarket?['--market-final']:[])],{stdio:'inherit',env:{PATH:process.env.PATH}})
    const stop=()=>child.kill()
    signal.addEventListener('abort',stop,{once:true})
    await new Promise(resolve=>child.once('error',resolve).once('exit',resolve))
    signal.removeEventListener('abort',stop)
    if(signal.aborted)return
    if(Date.now()-started>=60000)delay=1000
    console.error('LangGraph worker exited. Restart in',delay,'ms')
    try{await wait(delay,undefined,{signal})}catch(e){if(!signal.aborted)throw e}
    delay=Math.min(delay*2,30000)
  }
}
