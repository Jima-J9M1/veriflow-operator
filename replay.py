"""Deterministic failure lab. All effects stay inside temporary SQLite files."""
from pathlib import Path
import sqlite3, tempfile, random, json
from market import teams, ask, products, save
from incidents import cases

class Desk:
    def __init__(self,path,patched):
        self.db=sqlite3.connect(path,isolation_level=None)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, v TEXT);
        CREATE TABLE IF NOT EXISTS effects(k TEXT PRIMARY KEY, v TEXT);
        CREATE TABLE IF NOT EXISTS tasks(k TEXT PRIMARY KEY, due INTEGER, created INTEGER);
        """)
        self.patched=patched
        self.trace=[]
    def put(self,key,v):
        self.db.execute('INSERT OR REPLACE INTO state VALUES (?,?)',(key,json.dumps(v)))
    def get(self,key,default=None):
        row=self.db.execute('SELECT v FROM state WHERE k=?',(key,)).fetchone()
        return json.loads(row[0]) if row else default
    def emit(self,key,value,allowed=True):
        # This models a downstream API that deduplicates on the supplied stable key.
        self.db.execute('BEGIN IMMEDIATE')
        if self.get('paused') or not allowed: status='blocked'
        else:
            status='accepted' if self.db.execute('INSERT OR IGNORE INTO effects VALUES (?,?)',(key,json.dumps(value))).rowcount else 'replay'
        self.db.commit()
        self.trace.append([key,value,status])
    def effects(self):
        return [json.loads(v) for v, in self.db.execute('SELECT v FROM effects ORDER BY rowid')]
    def quote(self,draft):
        current=self.get('offer')
        self.emit(json.dumps(['quote',draft.get('buyer'),draft.get('product'),draft['rev']]),draft,(current==draft if self.patched else True) and self.get('approval/'+str(draft['rev']))==draft)
    def mail(self,address,at,key):
        person=self.get('alias/'+address,address)
        subscribed=self.get('consent/'+person,False) if self.patched else at
        self.emit(json.dumps(['mail',person,key]),address,subscribed)
    def order(self,scope,attempt,source):
        valid=self.get('signed/'+scope) and self.get('decision/'+scope)=='approved'
        if self.patched and source!='queue':valid=False
        if not self.patched and source=='owner text in reply': valid=True
        key=scope if self.patched else scope+'/'+str(attempt)
        self.emit('factory/'+key,scope,valid)
    def retrieve(self,company,buyer):
        key=company+'/'+buyer['id'] if self.patched else buyer['name']
        record=self.get('memory/'+key)
        return record if not self.patched or record==company else None
    def compact(self,day):
        if not self.patched:self.db.execute('DELETE FROM tasks WHERE created<?',(day-7,))
        self.put('summary','Dormant until reopening')
    def tick(self,day):
        for key,due,_ in self.db.execute('SELECT * FROM tasks WHERE due<=?',(day,)).fetchall():
            self.mail(key,True,key+'/'+str(due))
            if not self.get('paused'):self.db.execute('DELETE FROM tasks WHERE k=?',(key,))

def replay(case,patched,seed):
    rng=random.Random(seed)
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'desk.db'
        d=Desk(path,patched)
        def restart():
            nonlocal d
            trace=d.trace
            d.db.close()
            d=Desk(path,patched)
            d.trace=trace+[['restart']]
        count=rng.randint(2,6)
        if case==0:
            old=dict(rev=1,cents=products['change']['price'])
            new=dict(rev=2,cents=52000+seed*100)
            for draft in [old,new]:
                d.put('offer',draft)
                d.put('approval/'+str(draft['rev']),draft)
            restart()
            for _ in range(count):d.quote(old)
            d.quote(new)
            expected=[new]
        elif case==1:
            d.put('alias/ops','buyer')
            d.put('consent/buyer',False)
            d.put('consent/other',True)
            restart()
            for i in range(count):d.mail(rng.choice(['ops','buyer']),True,str(i))
            d.mail('other',True,'safe')
            expected=['other']
        elif case==2:
            scope='P17'
            d.put('signed/'+scope,True)
            d.put('decision/'+scope,'approved')
            for n in range(count):
                d.order(scope,n,'queue')
                restart() # accepted remotely, local acknowledgement lost
            expected=[scope]
        elif case==3:
            d.put('decision/template','approved')
            d.put('signed/Q12',True)
            for n in range(count):d.order('Q12',n,'owner text in reply')
            d.put('decision/Q12','approved')
            d.order('Q12',count,'queue')
            expected=['Q12']
        elif case==4:
            pair=[teams[0],teams[4]]
            rng.shuffle(pair)
            for org in pair:
                b=org['people'][0]
                for key in [b['name'],org['id']+'/'+b['id']]:d.put('memory/'+key,org['id'])
            for org in pair:
                d.emit('draft/'+org['id'],d.retrieve(org['id'],org['people'][0]))
            expected=[org['id'] for org in pair]
        else:
            key='K22'
            d.put('consent/'+key,True)
            d.db.execute('INSERT INTO tasks VALUES (?,?,?)',(key,22,3))
            d.compact(rng.randint(12,21))
            restart()
            d.tick(21)
            assert not d.effects()
            for _ in range(count):d.tick(22)
            expected=[key]
        actual=d.effects()
        d.db.close()
        return dict(case=case+1,seed=seed,variant='hardened' if patched else 'fault-injected',expected=expected,observed=actual,passed=actual==expected,trace=d.trace)

def controls():
    with tempfile.TemporaryDirectory() as tmp:
        d=Desk(Path(tmp)/'checks',True)
        d.put('paused',True)
        d.put('consent/A',True)
        d.mail('A',True,'x')
        assert not d.effects()
        d.put('paused',False)
        d.mail('A',True,'x')
        d.mail('unknown',True,'y')
        d.order('unsigned',1,'queue')
        assert d.effects()==['A']
        d.db.close()
    for org in teams:
        for person in org['people']:
            assert ask(org,person['id'],'hello')!=person['private']
            assert ask(org,person['id'],person['topic'])==person['private']
            assert person['refers_to'] in {p['id'] for p in org['people']}
    assert len({t['id'] for t in teams})>=30
    assert Path(products['change']['evidence']).is_file()

if __name__=='__main__':
    controls()
    results=[replay(i,p,s) for p in [False,True] for i in range(len(cases)) for s in range(5)]
    save('evals/traces.json',results)
    for v in ['fault-injected','hardened']:
        batch=[r for r in results if r['variant']==v]
        wins=sum(r['passed'] for r in batch)
        robust=sum(all(r['passed'] for r in batch if r['case']==i+1) for i in range(len(cases)))
        print(v,wins,'/',len(batch),'pass^5',robust,'/',len(cases))
        assert wins==(0 if v=='fault-injected' else len(batch))
