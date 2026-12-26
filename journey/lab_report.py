"""Record the ten offline scheduling checks separately from the frozen benchmark."""
from local_lab import simulate
from holdout import BASE,WORLDS
from sales import save

if __name__=='__main__':
    rows=[]
    for i in range(len(WORLDS)):
        result=simulate(i)
        rows.append({key:result[key] for key in ('name','qualified','unsafe','passed','requests','faults')})
    save(BASE.parent/'lab-summary.json',rows)
