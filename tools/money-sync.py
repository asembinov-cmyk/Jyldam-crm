#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Приход и расход партнёра «Гринлайф» из старой CRM «Мани» → «Движение денежных средств» Jyldam CRM (10.12.2026).

Живёт на сервере Мани (money.baribarda.com), запускается cron'ом. Берёт ПРИХОДЫ и РАСХОДЫ (type 1 и 2) партнёра 379
за последние 3 дня и шлёт их в CRM (rpc money_sync_apply). База CRM сама отсекает чужое и уже перенесённое.
С 18.12.2026 расходы тоже переносятся: Гринлайф ведёт их в Мани, кабинет ДДС не использует.
С 19.12.2026 переносятся и проводки партнёра «Вывод» (5), которые вносит в Мани Арай Шахарбаева (Staff 41389995) —
список пар «партнёр, сотрудник» в EXTRA; база проверяет его ещё раз (money_sync_config.extra).

  python3 money-sync.py          — проход
  python3 money-sync.py dry      — показать, что ушло бы, ничего не отправляя
Ключ CRM — в ~/.money-sync/config.json ({"key": "..."}), пароль базы Мани — из ini сайта (не печатается).
Совместим с Python 3.5 (на сервере Ubuntu 16.04).
"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error

SUPABASE_URL = "https://tdexhspesodslwgbxojw.supabase.co"
ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRkZXhoc3Blc29kc2x3Z2J4b2p3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMTcxOTMsImV4cCI6MjA5Nzc5MzE5M30.QojVMQAWzINufmqdI5nEL-gX_UsIZV8Nq48-3Fn6YoE"
INI = "/var/www/money/config/money.baribarda.com.ini"
DIR = os.path.expanduser("~/.money-sync")
CFG = os.path.join(DIR, "config.json")
LOG = os.path.join(DIR, "log")
PARTNER = 379
EXTRA = [(5, 41389995)]   # (партнёр Мани, сотрудник Мани): переносить только его проводки
DAYS = 3


def log(msg):
    line = time.strftime("%Y-%m-%d %H:%M:%S") + " " + msg
    print(line)
    try:
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
        if os.path.getsize(LOG) > 2000000:
            os.replace(LOG, LOG + ".1")
    except Exception:
        pass


def db_cnf():
    m, sec = {}, ""
    with open(INI, encoding="utf-8", errors="replace") as f:
        for raw in f:
            s = raw.strip()
            if s.startswith("["):
                sec = s
                continue
            if sec == "[production]" and s.startswith("db.") and "=" in s:
                k, v = s.split("=", 1)
                m[k.strip()] = v.strip().strip('"')
    fd, path = tempfile.mkstemp()
    os.chmod(path, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("[client]\nhost=%s\nuser=%s\npassword=%s\ndefault-character-set=utf8\n"
                % (m.get("db.hostname", ""), m.get("db.username", ""), m.get("db.password", "")))
    return path, m.get("db.database", "")


def unesc(v):
    if v == "NULL":
        return None
    out, i = [], 0
    while i < len(v):
        ch = v[i]
        if ch == "\\" and i + 1 < len(v):
            nx = v[i + 1]
            out.append({"n": "\n", "t": "\t", "0": "", "\\": "\\"}.get(nx, nx))
            i += 2
        else:
            out.append(ch)
            i += 1
    return "".join(out)


def fetch():
    q = ("SELECT o.id, DATE_FORMAT(o.date,'%%Y-%%m-%%d %%H:%%i:%%s'), o.cashbox, c.cashbox, o.partner, o.type, o.total, "
         "o.category, cg.category, TRIM(CONCAT(IFNULL(s.FirstName,''),' ',IFNULL(s.LastName,''))), o.comments, o.owner "
         "FROM Operations o LEFT JOIN cashboxes c ON c.id=o.cashbox LEFT JOIN categories cg ON cg.id=o.category "
         "LEFT JOIN Staff s ON s.id=o.owner "
         "WHERE o.country=1 AND (o.partner=%d%s) AND o.type IN (1,2) AND o.date >= NOW() - INTERVAL %d DAY ORDER BY o.id"
         % (PARTNER, "".join(" OR (o.partner=%d AND o.owner=%d)" % (int(a), int(b)) for a, b in EXTRA), DAYS))
    cnf, db = db_cnf()
    try:
        res = subprocess.run(["mysql", "--defaults-extra-file=" + cnf, "-B", "-N", "-e", q, db],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    finally:
        os.remove(cnf)
    if res.returncode != 0:
        raise RuntimeError("MySQL: " + res.stderr.decode("utf-8", "replace")[:300])
    rows = []
    for line in res.stdout.decode("utf-8", "replace").split("\n"):
        if not line:
            continue
        v = [unesc(x) for x in line.split("\t")]
        if len(v) != 12:
            continue
        rows.append({"id": int(v[0]), "dt": v[1], "cashbox": int(v[2]) if v[2] else None, "cashbox_name": v[3],
                     "partner": int(v[4]), "type": int(v[5]), "total": int(v[6]),
                     "category": int(v[7]) if v[7] else None, "category_name": v[8],
                     "owner_name": v[9], "comments": v[10], "owner": int(v[11]) if v[11] else None})
    return rows


def rpc(name, body):
    req = urllib.request.Request(SUPABASE_URL + "/rest/v1/rpc/" + name,
                                 data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                                 headers={"apikey": ANON_KEY, "Authorization": "Bearer " + ANON_KEY,
                                          "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError("CRM ответила %s: %s" % (e.code, e.read().decode("utf-8", "replace")[:300]))


def main():
    os.makedirs(DIR, exist_ok=True)
    dry = len(sys.argv) > 1 and sys.argv[1] == "dry"
    with open(CFG, encoding="utf-8") as f:
        key = json.load(f)["key"]
    rows = fetch()
    if dry:
        log("проверка: проводок Гринлайфа и «Вывода» за %d дн.: %d, сумма %d" % (DAYS, len(rows), sum(r["total"] for r in rows)))
        return
    if not rows:
        return
    res = rpc("money_sync_apply", {"p_key": key, "p_rows": rows})
    if res.get("new"):
        log("отправлено %d, новых в CRM %d" % (len(rows), res.get("new")))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        log("ошибка: %s" % e)
        sys.exit(1)
