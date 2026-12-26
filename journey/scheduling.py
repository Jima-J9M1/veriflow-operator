"""Optional sandbox workflow for a single approved rescheduling request."""
import json
from desk import utc_slot, encode, digest
from runtime import Runtime
from sales import Cycle
from holdout import Market

REQUEST='That time is unavailable. Could you confirm another future time in UTC?'

class SchedulingRuntime(Runtime):
    def slot_conflict(self,job):
        k=job['account']
        slot=utc_slot(job['slot'])
        if (not slot or slot[0]<=self.day or self.day>=self.owner['days']
                or self.read('retry/'+k) or self.read('approved_questions',{}).get('reschedule')!=REQUEST):
            return super().slot_conflict(job)
        # Called in the same transaction that closes the rejected calendar intent.
        self.write('retry/'+k,job)
        self.log('slot-conflict',account=k,slot=job['slot'],reason='Slot unavailable, asking for another time')
        self.stage(k,'question',scope_id='reschedule',text=REQUEST,rev=job['rev'],rejected=job['slot'])

    def current(self,k,a):
        old=self.read('retry/'+k)
        terms=self.read('terms')
        return bool(old and terms and a.get('quoted')==terms and old['rev']==terms['revision']
                    and a.get('fit')=='fit' and a.get('signer')==a.get('person')==old['person']
                    and a.get('allowed') and not a.get('review') and not a.get('booked')
                    and self.day>=a.get('quiet',0) and not self.read('paused'))

    def question_due(self,job,a):
        if job['scope_id']!='reschedule':return super().question_due(job,a)
        return self.current(job['account'],a)

    def permitted(self,job,a):
        if job['action']=='calendar' and self.read('retry/'+job['account']):
            if not self.current(job['account'],a) or job.get('scope_id')!='replacement':
                self.log('blocked',account=job['account'],action='calendar',reason='Replacement no longer authorized')
                return False
        return super().permitted(job,a)

    def confirm_alternative(self,rid,reply):
        """Only the trusted calendar adapter supplies this typed acknowledgement."""
        raw=self.external.execute('SELECT body FROM receipts WHERE id=?',(rid,)).fetchone()
        if not raw:raise ValueError('Missing question receipt')
        request=json.loads(raw[0])
        k=request['account']
        if request['action']!='question' or request.get('scope_id')!='reschedule':
            raise ValueError('Wrong receipt')
        with self.db:
            key='alternative/'+rid
            if self.read(key):
                if self.read(key)!=digest(reply):raise ValueError('Conflicting calendar response')
                return
            self.write(key,digest(reply))
            a=self.read(k)
            slot=utc_slot(reply['slot']) if isinstance(reply,dict) and isinstance(reply.get('slot'),str) else None
            if not (slot and self.current(k,a) and self.day<slot[0]<=self.owner['days']
                    and slot!=utc_slot(request['rejected']) and request['rev']==a['quoted']['revision']
                    and reply.get('accepted') is True and reply.get('actor')==request['person']==a['signer']
                    and type(reply.get('budget')) is int and reply['budget']>=a['quoted']['cents']):
                self.log('handoff',account=k,reason='No valid replacement slot acceptance')
                return
            self.log('replacement-accepted',account=k,slot=reply['slot'],actor=reply['actor'])
            self.stage(k,'calendar',scope_id='replacement',slot=reply['slot'],rev=request['rev'])

class SchedulingCycle(Cycle):
    def open(self):
        self.d=SchedulingRuntime(self.work,self.product,self.gateway)
        if not self.d.read('schedule-policy'):
            with self.d.db:
                self.d.write('approved_questions',dict(self.d.read('approved_questions'),reschedule=REQUEST))
                self.d.write('schedule-policy',True)
                self.d.log('owner-templates',approved=['reschedule'],source='local owner fixture')

class SchedulingMarket(Market):
    def alternative(self,k,day,rejected):
        # Simulated signer offers the same time on the following day. No diary access.
        d,h,m=utc_slot(rejected)
        return dict(actor=k+'-buyer',accepted=True,slot=f'Day {d+1} {h:02}:{m:02} UTC',budget=65000)
