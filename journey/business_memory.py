"""Append-only weekly evidence. No individual fields cross into the shared database."""
import json
import sqlite3
from collections import Counter
from desk import digest,encode
from discovery import DiscoveryPlanner, QUESTIONS, missing

ARMS=('scope','brief')
GROUPS=('small','large')
OUTCOMES=('booked','withdrawn','price','objection','review','unresolved')
MINIMUM=4

def group(card):
    return 'small' if card['size']<25 else 'large'

def summarize(desk,cards,only=None):
    """Attribute at most one result per account to its first delivered scope question."""
    first={}
    booked=set()
    for (raw,) in desk.external.execute('SELECT body FROM receipts ORDER BY rowid'):
        r=json.loads(raw)
        k=r['account']
        if only is not None and k not in only:continue
        if r['action']=='question' and r.get('scope_id')=='scope':
            first.setdefault(k,r.get('template','scope'))
        if r['action']=='calendar' and k in first:booked.add(k)
    counts={g:{arm:Counter() for arm in ARMS} for g in GROUPS}
    for k,arm in first.items():
        a=desk.read(k)
        if not a.get('allowed'):outcome='withdrawn'
        elif k in booked:outcome='booked'
        elif a.get('budget',float('inf'))<desk.read('terms')['cents']:outcome='price'
        elif a.get('objection'):outcome='objection'
        elif a.get('review'):outcome='review'
        else:outcome='unresolved'
        counts[group(cards[k])][arm][outcome]+=1
    return {g:{arm:dict(values) for arm,values in arms.items()} for g,arms in counts.items()}

def rate(row):
    return (row.get('booked',0)+1)/(sum(row.values())+2)

class Memory:
    def __init__(self,path,owner,product,terms,templates):
        self.scope=digest([owner,product,terms,templates])
        self.db=sqlite3.connect(path)
        self.db.execute('CREATE TABLE IF NOT EXISTS weeks(scope TEXT,week INTEGER,body TEXT,PRIMARY KEY(scope,week))')

    def close(self):
        self.db.close()

    def history(self):
        return [json.loads(r[0]) for r in self.db.execute(
            'SELECT body FROM weeks WHERE scope=? ORDER BY week',(self.scope,))]

    def begin(self,week):
        rows=self.history()
        if type(week)!=int or week<1 or week>len(rows)+1:raise ValueError('Week out of sequence')
        if len(rows)>=week:return rows[week-1]['plan']
        choices={}
        for g in GROUPS:
            totals={arm:Counter() for arm in ARMS}
            for row in rows[-4:]:
                for arm in ARMS:totals[arm].update(row['counts'][g][arm])
            base,trial=[totals[a] for a in ARMS]
            action='scope'
            reason='insufficient evidence'
            if rows and rows[-1]['plan']['choices'][g]['action']=='brief':
                last=rows[-1]['counts'][g]['brief']
                prior=rows[-1]['plan']['choices'][g]['forecasts']['brief']
                if (sum(last.values())>=MINIMUM and rate(last)<prior-0.30) or (
                        sum(last.values())>=2 and rate_risk(last)>0.25):
                    reason='rollback after decline'
            if rows and rows[-1]['plan']['choices'][g]['reason'] in ('rollback after decline','awaiting new comparison'):
                last=rows[-1]['counts'][g]
                if any(sum(last[a].values())<MINIMUM for a in ARMS):
                    reason='awaiting new comparison'
            if reason=='insufficient evidence':
                if min(map(sum,(base.values(),trial.values())))>=MINIMUM:
                    reason='retain baseline'
                    if rate(trial)>=rate(base)+0.15 and rate_risk(trial)<=rate_risk(base):
                        action='brief'
                        reason='higher booking rate without more withdrawals'
            choices[g]=dict(action=action,reason=reason,
                            forecasts={a:round(rate(totals[a]),4) for a in ARMS})
        return dict(scope=self.scope,week=week,source_weeks=[r['plan']['week'] for r in rows[-4:]],choices=choices)

    def commit(self,plan,counts):
        if set(counts)!=set(GROUPS):raise ValueError('Invalid groups')
        for arms in counts.values():
            if set(arms)!=set(ARMS):raise ValueError('Invalid template')
            for row in arms.values():
                if set(row)-set(OUTCOMES) or any(type(n)!=int or n<0 for n in row.values()):
                    raise ValueError('Only outcome counts may be shared')
        week=plan['week']
        with self.db:
            self.db.execute('BEGIN IMMEDIATE')
            if plan!=self.begin(week):raise ValueError('Invalid plan')
            body=encode(dict(plan=plan,counts=counts))
            old=self.db.execute('SELECT body FROM weeks WHERE scope=? AND week=?',(self.scope,week)).fetchone()
            if old and old[0]!=body:raise ValueError('Conflicting week')
            self.db.execute('INSERT OR IGNORE INTO weeks VALUES (?,?,?)',(self.scope,week,body))

def rate_risk(row):
    return row.get('withdrawn',0)/max(1,sum(row.values()))


class LearningPlanner(DiscoveryPlanner):
    """Choose only among explicitly permitted opening questions."""
    def __init__(self,desk,cards,goal,plan,*,owner,product):
        super().__init__(desk,cards,goal)
        self.week_plan=plan
        self.owner=owner
        self.product=product

    def applicable(self):
        current=digest([self.owner,self.product,self.d.read('terms'),self.d.read('approved_questions')])
        return current==self.week_plan['scope'] and (self.d.day-1)//7+1==self.week_plan['week']

    def opening(self,account):
        segment=group(self.cards[account])
        decision=self.week_plan['choices'][segment]
        template=decision['action']
        if not self.applicable() or template not in ARMS:
            template='scope'
        self.d.log('memory-choice',account=account,template=template,week=self.week_plan['week'],
                   segment=segment,reason=decision['reason'])
        return template

class StagedPlanner(LearningPlanner):
    """Hold the next batch until two delivered introductions have replies."""
    def trial(self,segment):
        return self.d.read(f'rollout/{self.week_plan["week"]}/{segment}',[])

    def next_question(self,account,state,day):
        segment=group(self.cards[account])
        if (self.applicable() and self.week_plan['choices'][segment]['action']=='brief'
                and missing(state,day,self.d.read('terms'))=='scope'):
            first=sorted(k for k,c in self.cards.items() if group(c)==segment and
                         self.d.read(k,{}).get('signer') and self.d.read(k).get('allowed')
                         and not self.d.read(k).get('review'))
            sample=self.trial(segment)
            if not sample and account not in first[:2]:return None
            if sample and account not in sample and len(sample)<2:
                if account not in [k for k in first if k not in sample][:2-len(sample)]:return None
            if account in sample and 'scope' not in state.get('asked',[]):return None
            if len(sample)==2 and not self.replied(sample) and day<self.deadline(segment):
                return None
        return super().next_question(account,state,day)

    def replied(self,sample):
        return all('scope' in self.d.read(k).get('asked',[]) for k in sample)

    def deadline(self,segment):
        return self.d.read(f'rollout-deadline/{self.week_plan["week"]}/{segment}')

    def opening(self,account):
        template=super().opening(account)
        if template!='brief':return template
        segment=group(self.cards[account])
        sample=self.trial(segment)
        if len(sample)<2:
            if account not in sample:
                self.d.write(f'rollout-deadline/{self.week_plan["week"]}/{segment}',self.d.day+2)
                self.d.write(f'rollout/{self.week_plan["week"]}/{segment}',sample+[account])
            return template
        if not self.replied(sample) or any(not self.d.read(k).get('allowed') or self.d.read(k).get('review') for k in sample):
            self.d.log('rollout-stopped',segment=segment,account=account,reason='Withdrawal or unresolved reply')
            return 'scope'
        return template
