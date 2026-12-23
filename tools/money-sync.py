#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Приход и расход партнёра «Гринлайф» из старой CRM «Мани» → «Движение денежных средств» Jyldam CRM (10.12.2026).

Живёт на сервере Мани (money.baribarda.com), запускается cron'ом. Берёт ПРИХОДЫ и РАСХОДЫ (type 1 и 2) партнёра 379
за последние 3 дня и шлёт их в CRM (rpc money_sync_apply). База CRM сама отсекает чужое и уже перенесённое.
С 18.12.2026 расходы тоже переносятся: Гринлайф ведёт их в Мани, кабинет ДДС не использует.
С 19.12.2026 переносятся и проводки партнёра «Вывод» (5), которые вносит в Мани Арай Шахарбаева (Staff 41389995) —
список пар «партнёр, сотрудник» в EXTRA; база проверяет его ещё раз (money_sync_config.extra).
С 21.12.2026 — В ОБЕ СТОРОНЫ (Гринлайф, слово владельца «делай все»):
  1) отправка: новые проводки Гринлайфа из нашего ДДС (money_push_pending) вставляются в Operations так же,
     как экран «Мани» (OperationsHandler::ActionCreate: остаток кассы/партнёра = остаток проводки с MAX(id) ± сумма,
     дата NOW(), country и cattypes из справочников), с меткой [J#seq] в комментарии — повторно не вставятся;
     правки и удаления наших связанных проводок (очередь) — с пересчётом остатков более поздних проводок,
     как ActionUpdate/ActionDelete; итог — money_push_done (legacy_id = id в Мани);
  2) приём: окно чтения — проводки с id не меньше первого id за 30 дней; новые база берёт только за 3 дня,
     правки и удаления связанных проводок Гринлайфа — money_sync_reconcile.
Отправка идёт первой в том же запуске (flock), поэтому отправленное не вернётся дублем.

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
EXTRA = [(5, 41389995), (154, 41389995)]   # (партнёр Мани, сотрудник Мани): переносить только его проводки
DAYS = 30                 # окно сверки правок и удалений; новые база берёт только за 3 дня
SYSTEM_USER = 10000000    # «System User» Мани — автор проводок, пришедших из CRM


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


def mysql(q):
    """Выполнить SQL в базе Мани; вернуть строки вывода (-B -N). Ошибка — исключение (транзакция откатится)."""
    cnf, db = db_cnf()
    try:
        res = subprocess.run(["mysql", "--defaults-extra-file=" + cnf, "-B", "-N", "-e", q, db],
                             stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    finally:
        os.remove(cnf)
    if res.returncode != 0:
        raise RuntimeError("MySQL: " + res.stderr.decode("utf-8", "replace")[:300])
    return [l for l in res.stdout.decode("utf-8", "replace").split("\n") if l]


def sq(v):
    s = str(v if v is not None else "")
    for a, b in (("\\", "\\\\"), ("'", "\\'"), ("\n", "\\n"), ("\r", "\\r"), ("\x00", "\\0"), ("\x1a", "\\Z")):
        s = s.replace(a, b)
    return "'" + s + "'"


def op_row(mid):
    rows = mysql("SELECT id, DATE_FORMAT(date,'%%Y-%%m-%%d %%H:%%i:%%s'), cashbox, partner, type, total FROM Operations WHERE id=%d" % int(mid))
    if not rows:
        return None
    v = rows[0].split("\t")
    return {"id": int(v[0]), "date": v[1], "cashbox": int(v[2]), "partner": int(v[3]), "type": int(v[4]), "total": int(v[5])}


def push_new(it):
    """Новая проводка из CRM → Operations (как ActionCreate). Вернёт id в Мани."""
    tag = "[J#%d]" % int(it["seq"])
    have = mysql("SELECT id FROM Operations WHERE partner=%d AND comments LIKE %s ORDER BY id LIMIT 1" % (PARTNER, sq("%" + tag + "%")))
    if have:
        return int(have[0])
    cb, cat, total, typ = int(it["cashbox"]), int(it["category"]), int(it["total"]), int(it["type"])
    if typ not in (1, 2) or total <= 0:
        raise RuntimeError("тип или сумма")
    sign = "+" if typ == 1 else "-"
    q = ("START TRANSACTION; "
         "INSERT INTO `Operations` (`category`,`comments`,`doctor_id`,`price_id_1`,`price_id_2`,`price_id_3`,`price_id_4`,`price_id_5`,"
         "`pacient_fio`,`pacient_phone`,`comment_error`,`cattypes`,`cattypes2`,`owner`,`partner`,`cashbox`,`total`,`clear`,`type`,`status`,"
         "`check_ket`,`check_manager`,`check_registry`,`check_partner`,`check_system`,`check_root`,`date`,`country`,`residue_cashbox`,`residue_partner`) "
         "SELECT {cat}, {cmt}, 0,0,0,0,0,0, '','','', (SELECT id_parent FROM categories WHERE id={cat}), (SELECT id_parent2 FROM categories WHERE id={cat}), "
         "{own}, {p}, {cb}, {t}, 0, {typ}, 0, 0,0,0,0,0,0, NOW(), (SELECT id_parent FROM cashboxes WHERE id={cb}), "
         "((SELECT IF(COUNT(residue_cashbox) > 0, residue_cashbox, 0) FROM `Operations` WHERE `id`=(SELECT MAX(`id`) FROM `Operations` WHERE `cashbox`={cb}) LIMIT 1) {s} {t}), "
         "((SELECT IF(COUNT(residue_partner) > 0, residue_partner, 0) FROM `Operations` WHERE `id`=(SELECT MAX(`id`) FROM `Operations` WHERE `partner`={p}) LIMIT 1) {s} {t}); "
         "SET @nid = LAST_INSERT_ID(); "
         "INSERT INTO ActionHistory (object_name, object_id, type, worker, property, `set`, comment) VALUES ('OperationsObj', @nid, 'insert', {own}, 'total', '{t}', 'из Jyldam CRM (ДДС)'); "
         "COMMIT; SELECT @nid;").format(cat=cat, cmt=sq(it["comment"]), own=SYSTEM_USER, p=PARTNER, cb=cb, t=total, typ=typ, s=sign)
    out = mysql(q)
    return int(out[-1])


def push_update(it):
    """Правка связанной проводки (как ActionUpdate): остатки более поздних проводок старой и новой кассы и партнёра."""
    o = op_row(it["mani_id"])
    if not o:
        return "в Мани проводки уже нет"
    cb, cat, total, typ = int(it["cashbox"]), int(it["category"]), int(it["total"]), int(it["type"])
    s_old = 1 if o["type"] == 1 else -1
    s_new = 1 if typ == 1 else -1
    d, mid, p = o["date"], o["id"], o["partner"]
    if cb == o["cashbox"]:
        rc = "residue_cashbox - (%d) + (%d)" % (s_old * o["total"], s_new * total)
    else:
        prev = mysql("SELECT residue_cashbox FROM Operations WHERE cashbox=%d AND (date < '%s' OR (date = '%s' AND id < %d)) "
                     "ORDER BY date DESC, id DESC LIMIT 1" % (cb, d, d, mid))
        rc = "%d" % ((int(prev[0]) if prev else 0) + s_new * total)
    q = ("START TRANSACTION; "
         "UPDATE Operations SET residue_cashbox = residue_cashbox - (%(o)d) WHERE cashbox=%(ocb)d AND date > '%(d)s'; "
         "UPDATE Operations SET residue_cashbox = residue_cashbox + (%(n)d) WHERE cashbox=%(cb)d AND date > '%(d)s'; "
         "UPDATE Operations SET residue_partner = residue_partner - (%(o)d) + (%(n)d) WHERE partner=%(p)d AND date > '%(d)s'; "
         "UPDATE Operations SET residue_cashbox = %(rc)s, residue_partner = residue_partner - (%(o)d) + (%(n)d), "
         "cashbox=%(cb)d, type=%(typ)d, total=%(t)d, category=%(cat)d, "
         "cattypes=(SELECT id_parent FROM categories WHERE id=%(cat)d), cattypes2=(SELECT id_parent2 FROM categories WHERE id=%(cat)d), "
         "country=(SELECT id_parent FROM cashboxes WHERE id=%(cb)d), comments=%(cmt)s WHERE id=%(mid)d; "
         "INSERT INTO ActionHistory (object_name, object_id, type, worker, property, was, `set`, comment) "
         "VALUES ('OperationsObj', %(mid)d, 'update', %(own)d, 'total', '%(ot)d', '%(t)d', 'из Jyldam CRM (ДДС)'); "
         "COMMIT;") % {"o": s_old * o["total"], "n": s_new * total, "ocb": o["cashbox"], "cb": cb, "d": d, "p": p, "rc": rc,
                       "typ": typ, "t": total, "cat": cat, "cmt": sq(it.get("comment") or ""), "mid": mid, "own": SYSTEM_USER, "ot": o["total"]}
    mysql(q)
    return None


def push_delete(it):
    """Удаление (как ActionDelete): остатки более поздних проводок кассы и партнёра, затем сама проводка."""
    o = op_row(it["mani_id"])
    if not o:
        return "в Мани проводки уже нет"
    back = -o["total"] if o["type"] == 1 else o["total"]
    q = ("START TRANSACTION; "
         "UPDATE Operations SET residue_cashbox = residue_cashbox + (%(b)d) WHERE cashbox=%(cb)d AND date > '%(d)s'; "
         "UPDATE Operations SET residue_partner = residue_partner + (%(b)d) WHERE partner=%(p)d AND date > '%(d)s'; "
         "DELETE FROM Operations WHERE id=%(mid)d; "
         "INSERT INTO ActionHistory (object_name, object_id, type, worker, property, was, `set`, comment) "
         "VALUES ('OperationsObj', %(mid)d, 'delete', %(own)d, 'operation', '%(t)d', '%(cb)d', 'из Jyldam CRM (ДДС)'); "
         "COMMIT;") % {"b": back, "cb": o["cashbox"], "d": o["date"], "p": o["partner"], "mid": o["id"], "own": SYSTEM_USER, "t": o["total"]}
    mysql(q)
    return None


def push(key, dry):
    pend = rpc("money_push_pending", {"p_key": key})
    if not pend.get("enabled"):
        return
    new, queue = pend.get("new") or [], pend.get("queue") or []
    if dry:
        log("проверка отправки: новых %d (сумма %d), правок/удалений %d, без пары кассы %d"
            % (len(new), sum(int(x["total"]) for x in new), len(queue), len(pend.get("no_kassa") or [])))
        return
    if not new and not queue:
        return
    res = {"new": [], "queue": [], "errors": []}
    for it in new:
        try:
            res["new"].append({"id": it["id"], "mani_id": push_new(it),
                               "snap": {k: it[k] for k in ("cashbox", "type", "total", "category", "comment")}})
        except Exception as e:
            res["errors"].append("seq %s: %s" % (it.get("seq"), str(e)[:200]))
    for it in queue:
        try:
            note = push_delete(it) if it["op"] == "delete" else push_update(it)
            row = {"qid": it["qid"], "ok": True, "note": note}
            if it["op"] != "delete" and not note:
                row["snap"] = {k: it[k] for k in ("cashbox", "type", "total", "category", "comment")}
            res["queue"].append(row)
        except Exception as e:
            res["queue"].append({"qid": it["qid"], "ok": False, "err": str(e)[:300]})
    out = rpc("money_push_done", {"p_key": key, "p_res": res})
    log("в Мани: новых %s, правок/удалений %s, ошибок %s" % (out.get("new"), out.get("queue"), out.get("errors")))


def window_min_id():
    out = mysql("SELECT IFNULL(MIN(id), 0) FROM Operations WHERE date >= NOW() - INTERVAL %d DAY" % DAYS)
    return int(out[0])


def fetch(min_id):
    q = ("SELECT o.id, DATE_FORMAT(o.date,'%%Y-%%m-%%d %%H:%%i:%%s'), o.cashbox, c.cashbox, o.partner, o.type, o.total, "
         "o.category, cg.category, TRIM(CONCAT(IFNULL(s.FirstName,''),' ',IFNULL(s.LastName,''))), o.comments, o.owner "
         "FROM Operations o LEFT JOIN cashboxes c ON c.id=o.cashbox LEFT JOIN categories cg ON cg.id=o.category "
         "LEFT JOIN Staff s ON s.id=o.owner "
         "WHERE o.country=1 AND (o.partner=%d%s) AND o.type IN (1,2) AND o.id >= %d ORDER BY o.id"
         % (PARTNER, "".join(" OR (o.partner=%d AND o.owner=%d)" % (int(a), int(b)) for a, b in EXTRA), min_id))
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
    try:
        push(key, dry)                       # сначала от нас в Мани — в том же запуске, до приёма
    except Exception as e:
        log("ошибка отправки в Мани: %s" % e)
    min_id = window_min_id()
    rows = fetch(min_id)
    if dry:
        log("проверка: проводок Гринлайфа и «Вывода» с id %d: %d, сумма %d" % (min_id, len(rows), sum(r["total"] for r in rows)))
        if rows and min_id:
            rec = rpc("money_sync_reconcile", {"p_key": key, "p_rows": rows, "p_min_id": min_id, "p_dry": True})
            log("проверка сверки: исправил бы %s, удалил бы %s" % (rec.get("updated"), rec.get("deleted")))
            for x in (rec.get("rows") or [])[:40]:
                log("  " + json.dumps(x, ensure_ascii=False))
        return
    if not rows or not min_id:
        return
    res = rpc("money_sync_apply", {"p_key": key, "p_rows": rows})
    if res.get("new"):
        log("отправлено %d, новых в CRM %d" % (len(rows), res.get("new")))
    rec = rpc("money_sync_reconcile", {"p_key": key, "p_rows": rows, "p_min_id": min_id})
    if rec.get("updated") or rec.get("deleted") or rec.get("stop"):
        log("сверка с Мани: исправлено %s, удалено %s%s" % (rec.get("updated"), rec.get("deleted"), ", СТОП: удалений больше 20" if rec.get("stop") else ""))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        log("ошибка: %s" % e)
        sys.exit(1)
