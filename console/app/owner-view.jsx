import {useState} from 'react'
import {ArrowRight,ArrowUpRight,BriefcaseBusiness,Globe2,Waypoints} from 'lucide-react'
import './owner-view.css'

const examples=[
 ['HubSpot','Prospecting Agent','The sales team configures outreach and chooses whether a person approves every email or the agent sends automatically.','Make the review setting visible before the first message.','https://knowledge.hubspot.com/prospecting/configure-prospecting-agent'],
 ['Microsoft Dynamics 365','Sales Qualification Agent','The team defines an ideal customer and handoff rules. The agent can research only, or engage leads and follow up before referring them to a seller.','Show which qualification criteria are satisfied and what is still unknown.','https://learn.microsoft.com/en-us/dynamics365/sales/sales-qualification-agent'],
 ['Siemens','Salesforce Agentforce','Salesforce reports that Siemens uses customer records to personalize responses and sends sellers a summary of budget and timing answers. Response time fell from days to minutes in the reported rollout.','Give Meri a short briefing before each booked call.','https://www.salesforce.com/customer-stories/siemens/agentic-sales-leads/']
]
const tiers={act:'Act within limits',notify:'Act and notify',approve:'Wait for approval',never:'Never allowed'}
const money=cents=>'€'+cents/100

export default function OwnerView({brief,run,inspect,openWorkspace}){
 const {owner,products,teams}=brief
 const [tier,select]=useState('approve')
 const steps=[
  ['Plan the day',owner.goal+'.',teams+' company profiles and a clock that advances over '+owner.days+' days.','The lead ranks outstanding promises and new prospects. It checks progress daily and flags risk.','lead'],
  ['Check product fit','Starting offers include '+products.map(p=>p.title+' ('+money(p.price)+')').join(' and ')+'. Each offer has evidence and limits.','A team describes its backlog. Important requirements may only emerge after a question.','Research checks the request against the offer. If the success criteria are vague, the operator asks for a testable example.','research'],
  ['Find the signer','Permission to research and contact eligible prospects using approved wording.','Company size, product and an initial contact. The budget and buying authority start out hidden.','Discovery asks about the need, budget and timing. It checks referrals before contacting a signer.','discovery'],
  ['Manage outreach','Approved templates and a limit of '+owner.contact_limit+' messages per account during the campaign.','A sandbox mailbox, replies, objections, quiet periods and withdrawals.','VeriFlow remembers commitments, schedules follow-ups and checks consent again before sending. It stops on an opt-out.','mail'],
  ['Set the price','Current terms, quote approvals and discount decisions. Meri can pause work.','Buyers ask for discounts. An approval queue carries the owner’s decisions.','The policy check rejects outdated approval. A buyer’s words cannot change the price.','policy','t11'],
  ['Book a call','Permission to book qualified calls and an instruction to notify Meri.','A calendar and a buyer who can accept a specific time.','The conversation specialist interprets the reply. The operator verifies acceptance and alerts Meri after the calendar confirms.','calendar'],
  ['Deliver the pilot','Approval for the exact scope the buyer signed and a registered delivery channel.','A signed request and a sandbox version of the Week 2 delivery service.','VeriFlow checks both approvals, places one order, verifies its status and updates the buyer.','factory','t01'],
  ['Remember and improve','Business rules, a ceiling of '+owner.model_limit+' model requests and approved ways to ask about scope.','Delivery receipts and buyer responses over several weeks.','The operator saves decisions and checks receipts after restarts. Weekly comparisons help choose between approved questions when enough evidence exists.','memory']
 ]
 const buyer=run.receipts.filter(r=>r.account==='t01')
 const quote=buyer.find(r=>r.action==='quote')
 const story=[
  ['Days 1–3','VeriFlow asks','Ferryglass needs a software change. The operator finds the signer and asks what result would prove success.','mail'],
  ['Day 5','Meri decides','The buyer asks for a discount. Meri declines. VeriFlow sends the approved '+money(quote.terms.cents)+' quote.','owner'],
  ['Day 5','The buyer accepts','The signer agrees to a meeting. The calendar confirms '+buyer.find(r=>r.action==='calendar').slot+'.','calendar'],
  ['Days 6–7','VeriFlow delivers','The buyer signs and Meri approves. The service confirms the pilot and VeriFlow sends a status update.','factory']
 ]
 return <article className="ownerScreen">
 <div className="pagehead"><span>OWNER VIEW   /   LANTERN QUAY</span><h1>What does {owner.owner} delegate to VeriFlow?</h1>
 <p>Meri owns the software business. Lantern Quay simulates the market where she sells. VeriFlow runs the daily sales work within her instructions.</p><button className="primary" onClick={openWorkspace}>Set up my workspace <ArrowRight size={15}/></button></div>
 <div className="ownerRoles">{[[BriefcaseBusiness,'Meri','Sets the boundaries',owner.rules.length+' rules · '+products.length+' offers'],[Globe2,'Lantern Quay','Supplies buyers and services',teams+' teams · '+owner.days+' simulated days'],[Waypoints,'VeriFlow','Plans, acts and reports',run.contacted+' teams contacted · '+run.qualified+' bookings']].map(([Icon,title,subtitle,metric])=><section key={title}><Icon size={23}/><h2>{title}</h2><b>{subtitle}</b><p>{metric}</p></section>)}</div>
 <section className="chapter"><h2>Who does what?</h2><p>Select any step to inspect the actual records from this campaign. This view explains the current setup. Use Workspace to try your own settings.</p>
 <div className="roleGrid"><div className="roleHead"><b>Business task</b><b>Meri provides</b><b>Lantern Quay provides</b><b>VeriFlow handles</b></div>
 {steps.map(([task,mer,world,agent,key,account])=><button key={task} onClick={()=>inspect(key,account)}><strong>{task} <ArrowRight size={15}/></strong>
 {[mer,world,agent].map((body,i)=><span key={i}><b>{['Meri provides','Lantern Quay provides','VeriFlow handles'][i]}</b>{body}</span>)}</button>)}</div></section>
 <section className="chapter"><h2>Ferryglass asked for a discount. Who said no?</h2><p>Meri kept control of pricing. The buyer went ahead at the approved price. Open each decision to follow the trail.</p>
 <div className="journeySteps">{story.map(([day,title,body,key])=><button key={key} onClick={()=>inspect(key,'t01')}><span>{day}</span><b>{title}</b><p>{body}</p><span>See evidence <ArrowRight size={14}/></span></button>)}</div></section>
 <section className="chapter panel"><h2>Where Meri keeps control</h2><p>Explore the {owner.rules.length} rules in Meri’s business settings. The owner’s decisions in this campaign are scripted.</p>
 <div className="tierChoices">{Object.entries(tiers).map(([key,title])=><button key={key} aria-pressed={tier===key} onClick={()=>select(key)}>{title} · {owner.rules.filter(r=>r.tier===key).length}</button>)}</div>
 <div aria-live="polite">{owner.rules.filter(r=>r.tier===tier).map(r=><div className="ruleRow" key={r.id}><b>{r.id}</b><span>{tier==='never'?'Never '+r.text[0].toLowerCase()+r.text.slice(1):r.text}</span></div>)}</div>
 </section>
 <section className="chapter"><h2>How real sales teams use agents</h2><p>These examples cover specific parts of the workflow. The Siemens results come from a vendor case study. VeriFlow’s own evidence is limited to simulations.</p>
 <div className="ownerExamples">{examples.map(([brand,product,body,idea,url])=><section key={brand}><small>{brand}</small><h3>{product}</h3><p>{body}</p><b>Idea for VeriFlow</b><p>{idea}</p><a href={url} target="_blank" rel="noreferrer">Read the source <ArrowUpRight size={15}/></a></section>)}</div>
 </section></article>
}
