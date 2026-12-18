import time


def init(c):
    c.executescript("""CREATE TABLE IF NOT EXISTS samples(t INTEGER,node TEXT,cpu REAL,ram REAL,disk REAL,rx INTEGER,tx INTEGER,ms REAL,PRIMARY KEY(t,node));
    CREATE TABLE IF NOT EXISTS events(t INTEGER,node TEXT,issue TEXT,state TEXT);
    CREATE TABLE IF NOT EXISTS flags(node TEXT,issue TEXT,since INTEGER,level TEXT,PRIMARY KEY(node,issue));""")


def issues(d, hot):
    if not d:
        return {"Tidak terjangkau": "critical"}
    bad = {k: "critical" for k, v in d["services"].items() if v != "active"}
    if d["ram"] > 85:
        bad["RAM tersedia < 15%"] = "warning"
    if d["disk"] > 85:
        bad["Disk penuh"] = "critical" if d["disk"] > 95 else "warning"
    if hot:
        bad["CPU > 85% selama 5 menit"] = "warning"
    return bad


def record(c, t, node, d):
    c.execute(
        "insert or replace into samples values(?,?,?,?,?,?,?,?)",
        [t, node] + [d.get(k) for k in ("cpu", "ram", "disk", "rx", "tx", "ms")],
    )
    recent = c.execute(
        "select t,cpu from samples where node=? and t>=? order by t desc",
        (node, t - 360),
    ).fetchall()
    hot = False
    for index, (stamp, value) in enumerate(recent):
        if (
            value is None
            or value <= 85
            or (index and recent[index - 1][0] - stamp > 60)
        ):
            break
        if stamp <= t - 300:
            hot = True
            break
    old = {
        k: v
        for k, v in c.execute("select issue,level from flags where node=?", (node,))
    }
    now = issues(d, hot)
    if not d:
        now.update(old)
    msgs = []
    for k in old.keys() | now.keys():
        if old.get(k) == now.get(k):
            continue
        level = now.get(k, "recovered")
        c.execute("insert into events values(?,?,?,?)", (t, node, k, level))
        c.execute("delete from flags where node=? and issue=?", (node, k))
        if k in now:
            c.execute("insert into flags values(?,?,?,?)", (node, k, t, level))
        msgs.append(f"{node} · {k} · {level}")
    return msgs


def history(c, h):
    first = c.execute("select min(t) from samples").fetchone()[0] or time.time()
    step = max(30, int(min(time.time() - first, h * 3600) / 360))
    return list(
        c.execute(
            "select min(t),node,round(avg(cpu),1),round(avg(ram),1),round(avg(disk),1),round(avg(rx)),round(avg(tx)),round(avg(ms),1) from samples where t>=? group by t/?,node order by min(t)",
            (int(time.time()) - 3600 * h, step),
        )
    )
