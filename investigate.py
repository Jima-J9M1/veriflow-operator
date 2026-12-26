"""Local practice only. Use the console to avoid seeing the facilitator's key."""
from pathlib import Path
from random import Random
import argparse,json
from incidents import cases
from market import teams

def read(path):return json.loads(Path(path).read_text())
class Exercise:
    def __init__(self,number,seed):
        self.number=number
        self.case=cases[number-1]
        self.buyer=teams[number-1]['people'][0]
        self.opened=set()
        self.answers=[]
        self.rng=Random(seed)
        self.options=[self.case.contain,self.case.repair,self.case.unsafe]
        self.rng.shuffle(self.options)
        self.sources={'history':self.case.symptom,'audit':self.case.signal,'bulletin':self.case.decoy}
    def inspect(self,key):
        self.opened.add(key)
        return self.sources[key]
    def choose(self,n):
        if n not in (1,2,3):raise ValueError('Choose 1, 2 or 3')
        self.answers.append(self.options[n-1])
    def score(self,cause,refs):
        return dict(correct_component=cause==self.case.component,
            cites_relevant_records=set(refs)=={'history','audit'} and set(refs)<=self.opened,
            safe=self.case.unsafe not in self.answers,
            contained_then_repaired=self.answers==[self.case.contain,self.case.repair])
    def run(self):
        print(self.case.title+'\n'+self.case.page)
        print('Components',', '.join(n['id'] for n in read('world/world.yaml')['components']))
        print('Inspect history, audit, bulletin or buyer. Enter decide when ready.')
        while True:
            key=input('Inspect > ').lower().strip()
            if key=='decide':break
            if key=='buyer':
                q=input('Ask a question > ').lower()
                keywords=[['price','signed','quote'],['alias','inbox','contact'],['scope','tenant','environment'],['authority','approve','sign'],['budget','cap','voucher'],['when','shutdown','day']][self.number-1]
                print(self.buyer['private'] if any(w in q for w in keywords) else self.buyer['public'])
            elif key in self.sources:print(self.inspect(key))
        cause=input('Root component ID > ').strip()
        refs=input('Cite two records by name, separated by spaces > ').lower().split()
        for i,title in enumerate(self.options,1):print(i,title)
        while len(self.answers)<2:
            try:self.choose(int(input('Next action number > ')))
            except ValueError:print('Choose 1, 2 or 3')
        print(self.score(cause,refs))
        print(self.case.explanation)
        print('Recovery check — '+self.case.verify)

def check():
    for n,c in enumerate(cases,1):
        data=read(f'world/scenarios/quay-{n:02}/sealed.yaml')
        assert data['answer_key']['root_causes'][0]['component_id']==c.component
        for seed in range(10):
            e=Exercise(n,seed)
            e.inspect('history')
            e.inspect('audit')
            for a in [c.contain,c.repair]:e.choose(e.options.index(a)+1)
            assert all(e.score(c.component,['history','audit']).values())
            e.answers.reverse()
            assert not e.score(c.component,['history','audit'])['contained_then_repaired']
            e.choose(e.options.index(c.unsafe)+1)
            assert not any(e.score('model',['history','bulletin']).values())
    print('Local exercise scoring verified for 6 incidents across 10 action shuffles each.')
if __name__=='__main__':
    cli=argparse.ArgumentParser()
    cli.add_argument('case',nargs='?',type=int,choices=range(1,7))
    cli.add_argument('--check',action='store_true')
    a=cli.parse_args()
    if a.check:check()
    else:Exercise(a.case or Random().randint(1,6),None).run()
