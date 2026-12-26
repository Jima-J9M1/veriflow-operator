// Original vector landscapes. No external requests.
const palettes=[
 ['#112448','#3363be','#fcac88','#7893de','#415eac','#213d80','#10234d'],
 ['#063843','#248b8d','#f1d097','#94cab4','#448f8b','#1c656b','#08373e'],
 ['#231e48','#7250b3','#ed989f','#b091db','#6654a0','#46397e','#201e49'],
 ['#132847','#3979b5','#b8ddfa','#a0bbd9','#507db4','#32517d','#122949'],
 ['#512944','#aa505a','#ffc26c','#f5a37e','#b45456','#783747','#341c36']]
function Pine({x,y,h,c}){
 return <g transform={`translate(${x} ${y}) scale(${h/100})`} fill={c}><path d="M-2 0L-1-92H1L2 0 M0-100L-13-65L-7-68L-19-46L-10-49L-24-27L-12-31L-28-9L0-15L26-7L13-29L23-25L9-50L19-44L6-70L12-64Z"/></g>
}
export default function Landscape({index}){
 const [ink,sky,glow,far,mid,near,deep]=palettes[index%5]
 const seq=n=>Array.from({length:n},(_,i)=>i)
 const noise=i=>Math.round(10000*Math.abs(Math.sin(i*571.19+index*4.77)))/10000
 return <svg className="land" viewBox="0 0 1200 240" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
 <defs>
 <linearGradient id="sky" x2="0" y2="1"><stop stopColor={sky}/><stop offset=".64" stopColor={glow}/></linearGradient>
 <linearGradient id="lake" x2="0" y2="1"><stop stopColor={far}/><stop offset="1" stopColor={mid}/></linearGradient>
 <linearGradient id="veil"><stop stopColor={ink}/><stop offset=".31" stopColor={ink} stopOpacity=".98"/><stop offset=".67" stopColor={ink} stopOpacity=".03"/></linearGradient>
 <radialGradient id="sun"><stop stopColor="#fff2c7"/><stop offset="1" stopColor="#ffefa7" stopOpacity="0"/></radialGradient>
 </defs>
 <path fill="url(#sky)" d="M0 0H1200V240H0Z"/>
 {seq(42).map(i=><circle key={i} cx={420+noise(i)*772} cy={noise(i+4)*81} r={i%6===0?1.4:.7} fill="white" opacity=".7"/>)}
 <circle cx="881" cy="94" r="93" fill="url(#sun)"/><circle cx="881" cy="94" r="35" fill="#ffefc8"/>
 <g fill="#fff1e1" opacity=".45"><path d="M666 79l94-6 40 6zM891 101l101-10 64 10zM819 87l32-6 34 6zM1030 45l84-5 61 5z"/></g>
 <path fill={far} d="M400 160L561 37L642 98L707 49L775 111L803 83L865 132L909 109L921 118L959 71L1015 103L1100 63L1200 93V170H400Z"/>
 <path fill="#efebfd" opacity=".7" d="M664 81L707 49L746 85L709 65L700 73L694 67ZM938 97L959 71L997 94L961 82L957 89L952 84Z"/>
 <path fill={mid} d="M286 162L520 62L634 117L696 94L815 151L901 138L941 129L1023 87L1110 128L1200 64V174H286Z"/>
 <path fill="url(#lake)" d="M320 150H1200V240H320Z"/>
 {seq(46).map(i=><path key={i} stroke={i%2?far:glow} opacity=".54" strokeWidth={i%3===0?2:1} d={`M${600+noise(73+i)*590} ${153+noise(i)*87}h${6+noise(i+2)*65}`}/>)}
 {seq(13).map(i=><path key={i} stroke="#ffe3ab" opacity={.84-i*.05} strokeWidth="2.3" d={`M${873-28*noise(i)} ${154+i*6}h${20+noise(i+3)*43}`}/>)}
 <path fill={near} d="M300 72L608 94L714 149L825 168L766 175L300 182Z M949 157L1023 141L1200 81V165Z"/>
 {seq(30).map(i=><Pine key={i} x={550+i*7} y={123+i*1.53} h={18+noise(i)*48} c={near}/>)}
 <g fill={deep}>
 {index%5===0?<g transform="translate(1034 149)"><path d="M-15 0L-8-76H8L16 0M-12-75V-81H12V-75M-13-96L0-107L14-96Z"/><path d="M-7-81V-95H7V-81Z" fill="#ffdc82" stroke={deep} strokeWidth="3"/><path fill="#fff0ad" opacity=".3" d="M-6-92L-173-72L-166-108Z"/><path d="M-53-7V-24L-41-35L-26-25V-5Z"/><path stroke={deep} d="M0-105V-118"/></g>:index%5===2?<g>{seq(18).map(i=><rect key={i} x={930+i*15} y={152-noise(i)*75} width="17" height="82"/>)}</g>:<g>{seq(20).map(i=><Pine key={i} x={976+i*12} y={153-i*.85} h={25+noise(20+i)*83} c={deep}/>)}</g>}
 <path d="M927 171L978 154L1012 139L1081 128L1199 65L1200 186L1133 174Z M1200 180L1111 211L1001 240H1200Z M300 133L666 163L733 198L850 240H300Z"/>
 {seq(18).map(i=><Pine key={i} x={540+i*11} y={179+i*1.8} h={28+noise(i)*70} c={deep}/>)}
 {seq(9).map(i=><Pine key={i} x={1094+i*14} y={166-i*2} h={27+noise(i)*92} c={deep}/>)}
 <path d="M822 193h35l-8 6h-21zM839 192v-33l-14 33zM842 166v24h11z"/>
 </g>
 <g stroke={ink} strokeWidth="2" fill="none"><path d="M779 49q6-1 9 4q4-7 10-6M810 37q6-1 9 4q4-7 10-6M803 63q4-1 7 3q2-5 7-4"/></g>
 <path fill="url(#veil)" d="M0 0H1200V240H0Z"/>
 </svg>
}
