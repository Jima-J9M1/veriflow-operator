"""Change only the planner's daily task ceiling, with no model calls."""
import json
from campaign import run, Goal, BASE

comparison={}
for market in ('normal','slow'):
    comparison[market]={}
    for label,maximum in [('fixed',2),('adaptive',4)]:
        goal=Goal(maximum=maximum)
        result=run(slow=market=='slow',goal=goal)
        if not all(result['checks'].values()):raise RuntimeError(result['checks'])
        days=result['days']
        comparison[market][label]=dict(
            goal_day=next(p['day'] for p in days if p['end_booked']>=goal.target),
            confirmed=days[-1]['end_booked'],receipts=len(result['receipts']),
            daily_capacity=[p['capacity'] for p in days])
BASE.mkdir(exist_ok=True,parents=True)
(BASE/'comparison.json').write_text(json.dumps(comparison,indent=2)+'\n')
print('Capacity comparison', {m:[v['goal_day'] for v in rows.values()] for m,rows in comparison.items()})
