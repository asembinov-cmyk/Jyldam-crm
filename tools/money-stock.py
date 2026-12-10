#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Остатки склада из старой CRM «Мани» → «Склад» Jyldam CRM (10.12.2026).

Живёт на сервере Мани рядом с money-sync.py, запускается cron'ом раз в 30 минут. Берёт последний остаток
(StoreRegister) каждого товара в пяти городах, где у нас склады, и шлёт ВЕСЬ срез в CRM (rpc money_stock_apply).
CRM по таблице соответствий (money_stock_map) выставляет доступный остаток на наших складах ровно как в Мани.

  python3 money-stock.py        — проход
  python3 money-stock.py dry    — показать, что ушло бы, ничего не отправляя
Ключ CRM — тот же, что у money-sync.py (~/.money-sync/config.json). Совместим с Python 3.5.
"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error

SUPABASE_URL = "https://tdexhspesodslwgbxojw.supabase.co"
ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRkZXhoc3Blc29kc2x3Z2J4b2p3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMTcxOTMsImV4cCI6MjA5Nzc5MzE5M30.QojVMQAWzINufmqdI5nEL-gX_UsIZV8Nq48-3Fn6YoE"
INI = "/var/www/money/config/money.baribarda.com.ini"
DIR = os.path.expanduser("~/.money-sync")
CFG = os.path.join(DIR, "config.json")
LOG = os.path.join(DIR, "stock.log")
CITIES = ("Астана", "Алматы", "Шымкент", "Актобе", "Караганды")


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


def fetch():
    cities = ",".join("'%s'" % c for c in CITIES)
    q = ("DROP TEMPORARY TABLE IF EXISTS lastb; "
         "CREATE TEMPORARY TABLE lastb AS SELECT r.city, r.partner, r.product, r.balance FROM StoreRegister r "
         "JOIN (SELECT city, partner, product, MAX(id) mid FROM StoreRegister WHERE country=1 AND deleted_at IS NULL "
         "GROUP BY city, partner, product) m ON m.mid=r.id; "
         "SELECT l.product, c.city, IFNULL(ps.partner,''), REPLACE(REPLACE(IFNULL(p.product,''),'\\t',' '),'\\n',' '), l.balance "
         "FROM lastb l JOIN cities c ON c.id=l.city LEFT JOIN partners_store ps ON ps.id=l.partner "
         "LEFT JOIN products p ON p.id=l.product WHERE c.city IN (%s);" % cities)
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
        v = line.split("\t")
        if len(v) != 5 or not v[0].strip().lstrip("-").isdigit():
            continue
        rows.append({"p": int(v[0]), "c": v[1], "pt": v[2], "n": v[3], "q": int(float(v[4] or 0))})
    return rows


def rpc(name, body):
    req = urllib.request.Request(SUPABASE_URL + "/rest/v1/rpc/" + name,
                                 data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
                                 headers={"apikey": ANON_KEY, "Authorization": "Bearer " + ANON_KEY,
                                          "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError("CRM ответила %s: %s" % (e.code, e.read().decode("utf-8", "replace")[:300]))


def main():
    os.makedirs(DIR, exist_ok=True)
    dry = len(sys.argv) > 1 and sys.argv[1] == "dry"
    with open(CFG, encoding="utf-8") as f:
        key = json.load(f)["key"]
    rows = fetch()
    pos = sum(r["q"] for r in rows if r["q"] > 0)
    if dry:
        log("проверка: строк %d, штук (плюсовых) %d" % (len(rows), pos))
        return
    if len(rows) < 100:
        log("срез подозрительно мал (%d строк) — не отправляю" % len(rows))
        return
    res = rpc("money_stock_apply", {"p_key": key, "p_rows": rows})
    if res.get("error"):
        log("CRM: %s" % res.get("error"))
        return
    if res.get("plus") or res.get("minus") or res.get("errors"):
        log("%sстрок %s · плюс %s (%s шт.) · минус %s (%s шт.) · ошибок %s · не сопоставлено %s"
            % ("[пробный] " if res.get("dry") else "", res.get("rows"), res.get("plus"), res.get("qty_plus"),
               res.get("minus"), res.get("qty_minus"), res.get("errors"), res.get("unmapped_n")))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        log("ошибка: %s" % e)
        sys.exit(1)
