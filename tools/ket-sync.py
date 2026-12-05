#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Статусы заказов KET -> «CPA трафик» Jyldam CRM (04.12.2026).

Ставится на СЕРВЕР KET (Debian, MariaDB, база coffee) и раз в 5 минут:
  1. спрашивает у CRM номера наших заказов KET (rpc ket_sync_ids);
  2. читает их статусы из coffee.staff_order по номеру заказа (id) — только чтение,
     отдельным пользователем MariaDB с правом SELECT на одну таблицу;
  3. отправляет в CRM только заказы, у которых что-то поменялось (rpc ket_sync_apply).

Команды:
  python3 ket-sync.py setup   — один раз: пользователь БД, ключ, расписание (нужен sudo)
  python3 ket-sync.py run     — один проход (его зовёт расписание)
  python3 ket-sync.py dry     — проход без отправки: сколько бы ушло
  python3 ket-sync.py full    — забыть, что уже отправлено, и отправить всё заново
Журнал: ~/.ket-sync/log
"""
import hashlib, json, os, secrets, subprocess, sys, time, urllib.request, urllib.error

SUPABASE_URL = "https://tdexhspesodslwgbxojw.supabase.co"
# Публичный (анонимный) ключ сайта — тот же, что в index.html, не секрет.
ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRkZXhoc3Blc29kc2x3Z2J4b2p3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMTcxOTMsImV4cCI6MjA5Nzc5MzE5M30.QojVMQAWzINufmqdI5nEL-gX_UsIZV8Nq48-3Fn6YoE"
DIR = os.path.expanduser("~/.ket-sync")
CFG = os.path.join(DIR, "config.json")
CNF = os.path.join(DIR, "my.cnf")
STATE = os.path.join(DIR, "state.json")
LOG = os.path.join(DIR, "log")
DB = "coffee"
DB_USER = "jyldam_sync"
CHUNK_DB = 1000      # номеров в одном SELECT ... WHERE id IN (...)
CHUNK_SEND = 500     # строк в одном запросе к CRM
MAX_SEND = 5000      # строк за один проход (первый прогон растянется на несколько проходов)
FIELDS = ["send_status", "status_kz", "status_cur", "status_check", "control_status", "stcur_date"]
# тип доставки KET (32 = почта); берётся, только если колонка есть в staff_order — иначе
# SELECT упал бы целиком и остановил бы перенос статусов (проверка has_col при запуске)
OPT_FIELDS = ["kz_delivery", "deliv_desc", "kz_curier", "ext_id"]
# deliv_desc - comment of delivery in KET -> our comment column (ket_sync_apply).
# LATE_FIELDS enter the row signature only when not empty: otherwise, after the script is updated,
# every order would look changed and all of them would be sent again.
LATE_FIELDS = ["deliv_desc", "kz_curier", "ext_id"]
# ext_id — внешний ID заказа у партнёра -> наш «Внешний ID партнёра» (partner_ext_id, 05.12.2026)
# kz_curier — номер курьера KET -> наш «Номер курьера» (ket_sync_apply, 05.12.2026)


def log(msg):
    os.makedirs(DIR, exist_ok=True)
    line = time.strftime("%Y-%m-%d %H:%M:%S") + "  " + msg
    print(line)
    try:
        if os.path.exists(LOG) and os.path.getsize(LOG) > 1000000:
            with open(LOG, "rb") as f:
                tail = f.read()[-200000:]
            with open(LOG, "wb") as f:
                f.write(tail)
        with open(LOG, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def rpc(name, body):
    req = urllib.request.Request(
        SUPABASE_URL + "/rest/v1/rpc/" + name,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"apikey": ANON_KEY, "Authorization": "Bearer " + ANON_KEY,
                 "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        raise RuntimeError("CRM ответила %s: %s" % (e.code, e.read().decode("utf-8", "replace")[:300]))


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def has_col(col):
    q = "SHOW COLUMNS FROM staff_order LIKE '%s'" % col
    res = subprocess.run(["mysql", "--defaults-extra-file=" + CNF, "-B", "-N", "-e", q, DB],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return res.returncode == 0 and bool(res.stdout.strip())


def db_rows(ids):
    """{id: {поле: значение}} из staff_order по списку номеров."""
    out = {}
    cols = ", ".join("IFNULL(%s,'')" % c for c in FIELDS)
    for i in range(0, len(ids), CHUNK_DB):
        part = [x for x in ids[i:i + CHUNK_DB] if x.isdigit()]
        if not part:
            continue
        q = "SELECT id, %s FROM staff_order WHERE id IN (%s)" % (cols, ",".join(part))
        res = subprocess.run(["mysql", "--defaults-extra-file=" + CNF, "-B", "-N", "-e", q, DB],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        if res.returncode != 0:
            raise RuntimeError("MariaDB: " + res.stderr.decode("utf-8", "replace")[:300])
        for line in res.stdout.decode("utf-8", "replace").split("\n"):
            if not line:
                continue
            v = line.split("\t")
            if len(v) != len(FIELDS) + 1:
                continue
            row = {"id": v[0]}
            for k, val in zip(FIELDS, v[1:]):
                val = val.replace("\\t", " ").replace("\\n", " ").strip()
                if val in ("0000-00-00 00:00:00", "NULL"):
                    val = ""
                row[k] = val
            out[v[0]] = row
        time.sleep(0.2)
    return out


def sig(row):
    s = "|".join(row.get(k, "") for k in FIELDS if k not in LATE_FIELDS)
    for k in LATE_FIELDS:
        if k in FIELDS and row.get(k):
            s += "|" + k + "=" + row[k]
    return s


def run(dry=False):
    cfg = load(CFG, None)
    if not cfg or not cfg.get("key"):
        log("нет ключа — сначала: python3 ket-sync.py setup")
        return 2
    for c in OPT_FIELDS:
        if c not in FIELDS and has_col(c):
            FIELDS.append(c)
    ids = rpc("ket_sync_ids", {"p_key": cfg["key"]})
    rows = db_rows([str(x) for x in ids])
    state = load(STATE, {})
    changed = [r for i, r in rows.items() if state.get(i) != sig(r)]
    # сначала самые свежие заказы (номер заказа KET растёт со временем)
    changed.sort(key=lambda r: int(r["id"]) if r["id"].isdigit() else 0, reverse=True)
    if dry:
        log("проверка: заказов у нас %d, найдено в KET %d, ушло бы %d" % (len(ids), len(rows), len(changed)))
        if "kz_curier" in FIELDS:
            cnt = {}
            for r in rows.values():
                v = r.get("kz_curier", "")
                cnt[v] = cnt.get(v, 0) + 1
            top = sorted(cnt.items(), key=lambda kv: -kv[1])[:25]
            log("номера курьеров KET: " + ", ".join("%s (%d)" % ((k or "пусто"), n) for k, n in top))
        return 0
    todo = changed[:MAX_SEND]
    upd = nf = 0
    unk = {}
    for i in range(0, len(todo), CHUNK_SEND):
        part = todo[i:i + CHUNK_SEND]
        res = rpc("ket_sync_apply", {"p_key": cfg["key"], "p_rows": part})
        upd += res.get("updated", 0)
        nf += res.get("not_found", 0)
        for k, n in (res.get("unknown") or {}).items():
            unk[k] = unk.get(k, 0) + n
        for r in part:
            state[r["id"]] = sig(r)
        save(STATE, state)
    msg = "заказов у нас %d, в KET найдено %d, изменилось %d, отправлено %d, обновлено в CRM %d" % (
        len(ids), len(rows), len(changed), len(todo), upd)
    if len(changed) > len(todo):
        msg += ", осталось на следующие проходы %d" % (len(changed) - len(todo))
    if unk:
        msg += "; неизвестные статусы: " + ", ".join("%s (%d)" % kv for kv in sorted(unk.items()))
    log(msg)
    return 0


def setup():
    os.makedirs(DIR, exist_ok=True)
    os.chmod(DIR, 0o700)
    cfg = load(CFG, {}) or {}
    if not cfg.get("key"):
        cfg["key"] = secrets.token_hex(24)
        save(CFG, cfg)
    pw = secrets.token_hex(16)
    sql = ("CREATE USER IF NOT EXISTS '{u}'@'localhost' IDENTIFIED BY '{p}'; "
           "ALTER USER '{u}'@'localhost' IDENTIFIED BY '{p}'; "
           "GRANT SELECT ON {db}.staff_order TO '{u}'@'localhost'; FLUSH PRIVILEGES;").format(u=DB_USER, p=pw, db=DB)
    print("Создаю пользователя БД {} (только чтение staff_order). sudo может спросить пароль azat.".format(DB_USER))
    res = subprocess.run(["sudo", "mysql", "-e", sql])
    if res.returncode != 0:
        print("Не получилось создать пользователя БД.")
        return 1
    with open(CNF, "w") as f:
        f.write("[client]\nuser=%s\npassword=%s\nhost=localhost\n" % (DB_USER, pw))
    os.chmod(CNF, 0o600)
    test = subprocess.run(["mysql", "--defaults-extra-file=" + CNF, "-B", "-N", "-e",
                           "SELECT COUNT(*) FROM staff_order WHERE id > 9500000", DB],
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if test.returncode != 0:
        print("Пользователь БД не читает staff_order: " + test.stderr.decode("utf-8", "replace"))
        return 1
    me = os.path.abspath(__file__)
    line = "*/5 * * * * /usr/bin/flock -n {d}/lock /usr/bin/python3 {s} run >/dev/null 2>&1".format(d=DIR, s=me)
    cur = subprocess.run(["crontab", "-l"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout.decode()
    keep = [l for l in cur.split("\n") if l.strip() and "ket-sync.py" not in l]
    subprocess.run(["crontab", "-"], input=("\n".join(keep + [line]) + "\n").encode())
    print("\nГотово: чтение базы работает, расписание — каждые 5 минут.")
    print("Пришлите в CRM эту строку (отпечаток ключа, сам ключ остаётся на сервере):\n")
    print("    " + hashlib.sha256(cfg["key"].encode()).hexdigest() + "\n")
    return 0


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    try:
        if cmd == "setup":
            sys.exit(setup())
        if cmd == "run":
            sys.exit(run())
        if cmd == "dry":
            sys.exit(run(dry=True))
        if cmd == "full":
            save(STATE, {})
            sys.exit(run())
        print(__doc__)
    except Exception as e:
        log("ошибка: %s" % e)
        sys.exit(1)
