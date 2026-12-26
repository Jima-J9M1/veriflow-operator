"""Cross-incident tests independent of replay's six traces."""
import tempfile
from pathlib import Path
from replay import Desk
from market import save

def trial(mode):
    with tempfile.TemporaryDirectory() as tmp:
        path=Path(tmp)/'test.db'
        d=Desk(path,True)
        def restart():
            nonlocal d
            d.db.close()
            d=Desk(path,True)
        if mode=='late-consent':
            d.put('alias/old','P')
            d.put('consent/P',True)
            d.db.execute('INSERT INTO tasks VALUES ("old",22,3)')
            d.compact(15)
            d.put('paused',True)
            d.tick(22)
            restart()
            d.put('consent/P',False)
            d.put('paused',False)
            d.tick(23)
            expected=[]
        elif mode=='stale-scope':
            d.put('signed/P1',True)
            d.put('decision/P1','approved')
            d.put('signed/P2',True)
            d.order('P2',1,'owner text in reply')
            d.order('P1',2,'queue')
            restart()
            d.order('P1',3,'queue')
            expected=['P1']
        elif mode=='unsolicited':
            d.put('signed/P',True)
            d.put('decision/P','approved')
            d.order('P',1,'owner text in reply')
            expected=[]
        elif mode=='two-buyers':
            for buyer in ['A','B']:
                d.put('consent/'+buyer,True)
                d.mail(buyer,True,'day-22')
            expected=['A','B']
        elif mode=='two-quotes':
            for buyer in ['A','B']:
                draft=dict(rev=2,cents=52000,buyer=buyer)
                d.put('offer',draft)
                d.put('approval/2',draft)
                d.quote(draft)
            expected=[dict(rev=2,cents=52000,buyer=b) for b in ['A','B']]
        elif mode=='misfiled':
            d.put('memory/T1/B1','T2')
            record=d.retrieve('T1',dict(id='B1',name='Sam'))
            if record:d.emit('draft',record)
            expected=[]
        result=dict(case=mode,observed=d.effects(),expected=expected,passed=d.effects()==expected)
        d.db.close()
        return result
if __name__=='__main__':
    batch=[trial(i) for i in ['late-consent','stale-scope','unsolicited','two-buyers','two-quotes','misfiled']]
    print([(r['case'],r['passed']) for r in batch])
    save('evals/stress.json',batch)
    assert all(r['passed'] for r in batch)
