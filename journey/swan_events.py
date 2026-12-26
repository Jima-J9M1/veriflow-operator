"""Operator v1 event vocabulary. Payload schemas belong to a specific market."""
from datetime import datetime, timezone
import math

ROUTES = {
    'tick':'schedule',
    'chat.message':'chat',
    'mail.received':'mail',
    'approval.decided':'approval',
    'owner.changed':'policy',
    'call.updated':'calendar',
    'delivery.updated':'delivery',
}


def instant(value):
    """Numeric virtual seconds or timezone-aware ISO timestamps. Never use host time."""
    if type(value) in (int,float) and math.isfinite(value):
        return 'seconds',value
    if isinstance(value,str):
        dt=datetime.fromisoformat(value)
        if dt.tzinfo is not None:
            return 'iso',dt.astimezone(timezone.utc).timestamp()
    raise ValueError('Invalid virtual time')


def advance(db,key,event):
    """Persist a monotonic per-session clock in the same transaction as routing."""
    kind=event.get('kind')
    if not isinstance(kind,str) or kind not in ROUTES or not isinstance(event.get('payload'),dict):
        return 'review','Unsupported event envelope'
    try:
        unit,now=instant(event.get('virtual_now'))
    except (ValueError,OverflowError,OSError):
        return 'review','Invalid virtual clock'
    row=db.execute('SELECT unit,stamp,deadline FROM clocks WHERE run=? AND session=?',key).fetchone()
    if row:
        if row[0]!=unit or now<row[1]:
            return 'review','Out-of-order virtual time'
        if row[2] is not None and now>row[2]:
            return 'review','Past virtual deadline'
    db.execute("""INSERT INTO clocks(run,session,unit,stamp) VALUES(?,?,?,?)
                 ON CONFLICT(run,session) DO UPDATE SET stamp=excluded.stamp""",(*key,unit,now))
    return 'route',ROUTES[kind]
