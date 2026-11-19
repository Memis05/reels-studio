import json
import sys
import time

from . import db
from .jobs import log

def execute(jid):
    with db.tx() as conn:
        row=conn.execute("SELECT * FROM jobs WHERE id=? AND status='running'",(jid,)).fetchone()
        if not row: return
        pid,kind,args=row["project"],row["kind"],json.loads(row["args"])
    try:
        if kind in {"transcribe","compare","download"}:
            from .speech import perform
        elif kind=="analysis":
            from .analysis import perform
        elif kind in {"preview","render"}:
            from .render import perform
        else:
            raise ValueError("Nepoznat tip posla.")
        records=perform(jid,pid,kind,args)
        with db.tx(True) as conn:
            if not conn.execute("UPDATE jobs SET status='done',progress=1,ended=? WHERE id=? AND status='running'",(time.time(),jid)).rowcount:
                return
            for category,item in records:
                db.put(conn,pid,category,item)
    except Exception as exc:
        with db.tx(True) as conn:
            conn.execute("UPDATE jobs SET status='error',ended=?,log=log || ? WHERE id=? AND status='running'",(time.time(),"\n"+str(exc)[:1800],jid))

if __name__=="__main__":
    execute(sys.argv[1])

