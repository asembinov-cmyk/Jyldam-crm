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
  python3 ket-sync.py ordersdry — наши заказы, отправленные в KET: сколько статусов ушло бы в CRM (без отправки)
  python3 ket-sync.py push    — только обратная передача CRM -> KET (её зовёт расписание раз в минуту)
  python3 ket-sync.py pushdry — обратная передача CRM -> KET без записи: что было бы записано
  python3 ket-sync.py grant   — один раз: право записи нужных колонок staff_order (нужен sudo)
  python3 ket-sync.py revoke  — забрать право записи обратно (нужен sudo)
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
OPT_FIELDS = ["kz_delivery", "deliv_desc", "description", "kz_curier", "ext_id", "return_date", "price", "total_price", "date_total_price", "date_delivery", "kz_admin", "kz_operator",
              "kz_code", "status_mail_reset", "status_mail_reset_date"]
# ПОЧТА (07.12.2026): kz_code — трек-номер, status_mail_reset — «Статус почты» KET («Принятие на почте»,
# «Возврат по системе», «Принятие на складе») и его дата -> наши kz_code, post_status, post_status_at.
# В отпечаток строки трек и статус почты входят, только когда не пусты (LATE_FIELDS); дата — не входит вовсе.
NOSIG_FIELDS = ("status_mail_reset_date",)
# date_delivery (05.12.2026) — дату доставки логисты переносят в KET; в отпечаток строки она входит
# только у заказов в работе («Отправлен», «На отправку»), иначе после обновления «изменились» бы все заказы
# СУММЫ (05.12.2026): price и total_price из KET -> наши «Сумма» и «Сумма итого» (ket_sync_apply).
# В KET сумму итого меняют руками (скидка, оплата только доставки), а к нам она приходила лишь при
# повторной отправке заказа. В отпечаток строки суммы входят только у заказов в работе
# («Отправлен», «На отправку») и у тех, где KET отметил ручную смену итога (date_total_price):
# иначе после обновления скрипта «изменились» бы все заказы разом.
SUM_FIELDS = ["price", "total_price", "date_total_price"]
SUM_ACTIVE = ("Отправлен", "На отправку")
# deliv_desc - comment of delivery in KET -> our comment column (ket_sync_apply).
# LATE_FIELDS enter the row signature only when not empty: otherwise, after the script is updated,
# every order would look changed and all of them would be sent again.
LATE_FIELDS = ["deliv_desc", "description", "kz_curier", "ext_id", "return_date", "kz_admin", "kz_operator", "kz_code", "status_mail_reset"]
# kz_admin, kz_operator (06.12.2026) — админ и оператор логистики, которых заказу присвоили в KET (номера) ->
# наши «Админ логистики» и «Оператор логистики». Ноль у KET значит «не присвоен»: в отпечаток строки не идёт.
ZERO_EMPTY = ("kz_admin", "kz_operator")
# return_date — дата оплаты заказа в KET -> наша «Дата оплаты» (inbound_orders.pay_date, 05.12.2026)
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


def db_rows(ids, fields=None):
    """{id: {поле: значение}} из staff_order по списку номеров."""
    out = {}
    FIELDS = fields or globals()["FIELDS"]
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
                if k == "status_mail_reset" and val.lower() == "null":
                    val = ""
                row[k] = val
            out[v[0]] = row
        time.sleep(0.2)
    return out


def sig(row):
    s = "|".join(row.get(k, "") for k in FIELDS if k not in LATE_FIELDS and k not in SUM_FIELDS and k not in NOSIG_FIELDS and k != "date_delivery")
    for k in LATE_FIELDS:
        if k in FIELDS and row.get(k) and not (k in ZERO_EMPTY and row[k] in ("0", "NULL")):
            s += "|" + k + "=" + row[k]
    if "total_price" in FIELDS and (row.get("date_total_price") or row.get("send_status") in SUM_ACTIVE):
        s += "|sum=" + row.get("price", "") + ":" + row.get("total_price", "")
    if row.get("date_delivery") and row.get("send_status") in SUM_ACTIVE:
        s += "|dd=" + row["date_delivery"][:19]
    return s


# =====================================================================
# ОБРАТНАЯ ПЕРЕДАЧА: CRM -> KET (05.12.2026)
# То, что сотрудник поменял в «CPA трафике», CRM кладёт в очередь (ket_push_queue).
# Здесь очередь забирается и записывается в coffee.staff_order — оттуда KET отдаёт статусы партнёрам.
# Режим задаётся в CRM: off — ничего; test — только сверка, без записи; on — запись.
# Писать можно только после `ket-sync.py grant` (право UPDATE на нужные колонки).
# =====================================================================
PUSH_COLS = ["send_status", "status_kz", "status_cur", "status_check", "control_status", "kz_curier",
             "date_delivery", "deliv_desc", "kz_code", "price", "total_price", "return_date", "index", "offer", "iin"]
# ИИН ПОКУПАТЕЛЯ (19.12.2026): из реестра платежей Казпочты, загруженного в CRM. Пишется, только когда есть
# право UPDATE на колонку iin (ket-sync.py grant) — иначе строка ждёт, остальные поля заказа уходят как обычно.
# СОСТАВ (17.12.2026): состав заказа, исправленный в карточке CRM, — строка «тех. название - кол-во, …», как KET хранит её в offer.
# ИНДЕКС (14.12.2026): исправленный у нас индекс почтового заказа (только 6 цифр). `index` — слово MariaDB, отсюда кавычки в запросах.
# статусы: записываем ТОЛЬКО значения, которые в KET уже есть (в их написании), новых не выдумываем
PUSH_DICT = ["send_status", "status_kz", "status_cur", "status_check", "control_status"]
# return_date — дата оплаты: с 07.12.2026 её передаёт и сама CRM («Дата оплаты», проставленная сотрудником)
PUSH_EXTRA = ["delivery_date", "stcur_date"]   # даты, которые панель KET ставит сама при смене статуса
PUSH_LIMIT = 300
DICT = os.path.join(DIR, "dict.json")
# написание KET для статусов, которые могли не встретиться за последние полгода (api/doc.txt и панель)
KET_KNOWN = {
    "send_status": ["Отправлен", "Отказ", "Оплачен", "На отправку", "Полная предоплата", "Предоплата",
                    "Частичная предоплата", "Предоплата Распол"],
    "status_kz": ["Обработка", "Отложенная доставка", "На доставку", "Упакован на почте", "Заберет", "Упакован",
                  "Хранение", "Упакован принят", "Обратная доставка отправлена", "Груз вручен", "Груз в дороге",
                  "Получен", "Располовинен", "Нет товара", "Проверен", "Свежий", "Автоответчик", "Перезвонить",
                  "Сделать замену", "Возврат денег", "Рекавери обработка", "Упакован добавочный",
                  "Частичный возврат", "На контроль", "Вручить подарок", "Получит почтой"],
    "status_check": [], "control_status": ["на проверке", "утверждено"], "status_cur": [],
}


def norm(s):
    return " ".join((s or "").replace("ё", "е").replace("Ё", "Е").lower().split())


def mysql(q):
    res = subprocess.run(["mysql", "--defaults-extra-file=" + CNF, "-B", "-N", "-e", q, DB],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    return res.returncode, res.stdout.decode("utf-8", "replace"), res.stderr.decode("utf-8", "replace")


def can_write():
    rc, out, _ = mysql("SHOW GRANTS")
    return rc == 0 and any("staff_order" in l and "UPDATE" in l for l in out.split("\n"))


# ОТПРАВИТЕЛЬ (ИП) — 14.12.2026. В KET отправитель заказа — строка в order_to_sender (одна на заказ: панель KET
# при отправке почты делает DELETE и INSERT). CRM кладёт в очередь поле sender со значением «название|ИИН»;
# KET-овского отправителя подбираем по названию, а нет — по ИИН; из нескольких — самого ходового.
IIN_OK = [False]
def can_write_iin():
    rc, out, _ = mysql("SHOW GRANTS")
    return rc == 0 and any("staff_order" in l and "UPDATE" in l and "`iin`" in l for l in out.split("\n"))


def can_write_sender():
    rc, out, _ = mysql("SHOW GRANTS")
    return rc == 0 and any("order_to_sender" in l and "INSERT" in l and "DELETE" in l for l in out.split("\n"))


def ket_senders():
    out = []
    rc, txt, err = mysql("SELECT id, IFNULL(HEX(sender_name),''), IFNULL(sender_inn,'') FROM sender")
    if rc != 0:
        raise RuntimeError("MariaDB: " + err[:200])
    for line in txt.split("\n"):
        v = line.split("\t")
        if len(v) != 3 or not v[0].isdigit():
            continue
        try:
            nm = bytes.fromhex(v[1]).decode("utf-8", "replace")
        except Exception:
            nm = ""
        out.append({"id": int(v[0]), "name": norm(nm), "inn": "".join(ch for ch in v[2] if ch.isdigit())})
    return out


_SND_USE = {}


def sender_pick(value, senders):
    """«название|ИИН» -> id отправителя KET или None."""
    name, _, inn = (value or "").partition("|")
    name, inn = norm(name), "".join(ch for ch in inn if ch.isdigit())
    cand = [x["id"] for x in senders if name and x["name"] == name]
    if not cand and inn:
        cand = [x["id"] for x in senders if x["inn"] == inn]
    if len(cand) <= 1:
        return cand[0] if cand else None
    key = ",".join(str(c) for c in sorted(cand))
    if key not in _SND_USE:
        rc, txt, _ = mysql("SELECT sender_id, COUNT(*) FROM order_to_sender WHERE sender_id IN (%s) "
                           "AND created_at > NOW() - INTERVAL 60 DAY GROUP BY sender_id" % key)
        use = {}
        for line in txt.split("\n"):
            v = line.split("\t")
            if len(v) == 2 and v[0].isdigit():
                use[int(v[0])] = int(v[1])
        _SND_USE[key] = max(cand, key=lambda c: (use.get(c, 0), c))
    return _SND_USE[key]


def ket_order_senders(ids):
    out = {}
    ids = [x for x in ids if x.isdigit()]
    for i in range(0, len(ids), 500):
        rc, txt, err = mysql("SELECT order_id, sender_id FROM order_to_sender WHERE order_id IN (%s)" % ",".join(ids[i:i + 500]))
        if rc != 0:
            raise RuntimeError("MariaDB: " + err[:200])
        for line in txt.split("\n"):
            v = line.split("\t")
            if len(v) == 2 and v[0].isdigit():
                out.setdefault(v[0], set()).add(int(v[1]))
    return out


def ket_dict():
    """{колонка: {нормализованное: как пишет KET}} — по значениям, которые реально стоят в staff_order."""
    d = load(DICT, {})
    if d.get("v") and d.get("at", 0) > time.time() - 12 * 3600:
        return d["v"]
    v = {}
    for c in PUSH_DICT:
        rc, out, err = mysql("SELECT IFNULL(HEX(%s),''), COUNT(*) FROM staff_order "
                             "WHERE date > NOW() - INTERVAL 180 DAY GROUP BY 1" % c)
        if rc != 0:
            raise RuntimeError("MariaDB: " + err[:200])
        best = {}
        for line in out.split("\n"):
            p = line.split("\t")
            if len(p) != 2:
                continue
            try:
                val = bytes.fromhex(p[0]).decode("utf-8", "replace").strip()
                n = int(p[1])
            except Exception:
                continue
            k = norm(val)
            if k and (k not in best or n > best[k][1]):
                best[k] = (val, n)
        m = dict((k, b[0]) for k, b in best.items())
        for val in KET_KNOWN.get(c, []):
            m.setdefault(norm(val), val)
        v[c] = m
    save(DICT, {"at": time.time(), "v": v})
    return v


def ket_current(ids):
    """{id: {колонка: текущее значение строкой}}; значения читаются через HEX — табы и переносы не мешают."""
    out = {}
    cols = ", ".join("IFNULL(HEX(CAST(`%s` AS CHAR CHARACTER SET utf8mb4)),'')" % c for c in PUSH_COLS)
    ids = [x for x in ids if x.isdigit()]
    for i in range(0, len(ids), 500):
        rc, txt, err = mysql("SELECT id, %s FROM staff_order WHERE id IN (%s)" % (cols, ",".join(ids[i:i + 500])))
        if rc != 0:
            raise RuntimeError("MariaDB: " + err[:200])
        for line in txt.split("\n"):
            v = line.split("\t")
            if len(v) != len(PUSH_COLS) + 1:
                continue
            row = {}
            for k, h in zip(PUSH_COLS, v[1:]):
                try:
                    row[k] = bytes.fromhex(h).decode("utf-8", "replace")
                except Exception:
                    row[k] = ""
            out[v[0]] = row
    return out


def sql_text(s, limit):
    s = "".join(ch for ch in (s or "") if ord(ch) <= 0xFFFF and ch not in "\r\n\t\x00")[:limit]   # колонки KET — utf8 (3 байта)
    if not s:
        return "''"
    return "CONVERT(0x%s USING utf8)" % s.encode("utf-8").hex()


def short(s):
    s = (s or "").strip()
    return s if len(s) <= 60 else s[:57] + "..."


def is_num(s):
    s = (s or "").strip()
    return bool(s) and s.replace(".", "", 1).isdigit()


def push_plan(field, value, cur, dic):
    """Что сделать с одним изменением. Возвращает (решение, sql-присваивания, текст):
       решение: 'same' | 'skip' | 'set'."""
    value = value if value is not None else ""
    now = (cur.get(field) or "").strip()
    if field in PUSH_DICT:
        if norm(value) == "":
            if field in ("send_status", "status_kz"):
                return "skip", [], "пустой статус не передаётся"
            if now == "":
                return "same", [], "в KET уже пусто"
            return "set", ["`%s` = ''" % field], "«%s» → пусто" % short(now)
        target = dic.get(field, {}).get(norm(value))
        if target is None:
            return "skip", [], "в KET нет статуса «%s»" % short(value)
        if norm(now) == norm(target):
            return "same", [], "в KET уже «%s»" % short(now)
        sets = ["`%s` = %s" % (field, sql_text(target, 45))]
        if field == "send_status" and norm(target) == "оплачен":
            sets.append("`return_date` = NOW()")          # как делает панель KET: дата оплаты
        if field == "send_status" and norm(target) == "отправлен":
            sets.append("`delivery_date` = NOW()")
        if field == "status_cur":
            sets.append("`stcur_date` = NOW()")
        return "set", sets, "«%s» → «%s»" % (short(now), short(target))
    if field == "kz_curier":
        if not value.isdigit() or int(value) > 65535:
            return "skip", [], "номер курьера KET не число"
        a = int(now) if now.isdigit() else 0
        if a == int(value):
            return "same", [], "в KET уже курьер %s" % a
        return "set", ["`kz_curier` = %d" % int(value)], "курьер %s → %s" % (a, int(value))
    if field == "date_delivery":
        v10 = value[:10]
        ok = len(value) == 19 and value[4] == "-" and value[7] == "-" and value[10] == " " and \
            value.replace("-", "").replace(":", "").replace(" ", "").isdigit()
        if not ok:
            return "skip", [], "дата доставки в неверном виде"
        a10 = now[:10] if now[:10] != "0000-00-00" else ""
        b10 = v10 if v10 != "0000-00-00" else ""
        if a10 == b10:
            return "same", [], "в KET уже %s" % (a10 or "без даты")
        return "set", ["`date_delivery` = '%s'" % value], "%s → %s" % (a10 or "без даты", b10 or "без даты")
    if field == "return_date":
        # «Дата оплаты», проставленная в CRM: в KET — полдень этого дня (время суток у нас не хранится)
        v = value.strip()
        ok = len(v) == 10 and v[4] == "-" and v[7] == "-" and v.replace("-", "").isdigit() and \
            "2020-01-01" <= v <= time.strftime("%Y-%m-%d", time.localtime(time.time() + 86400))
        if not ok:
            return "skip", [], "дата оплаты в неверном виде"
        a10 = now[:10] if now[:10] not in ("", "0000-00-00") else ""
        if a10 == v:
            return "same", [], "в KET уже дата оплаты %s" % v
        return "set", ["`return_date` = '%s 12:00:00'" % v], "дата оплаты %s → %s" % (a10 or "нет", v)
    if field == "deliv_desc":
        if now == value.strip():
            return "same", [], "в KET уже такой комментарий"
        return "set", ["`deliv_desc` = %s" % sql_text(value, 255)], "комментарий обновлён"
    if field == "index":
        v = value.strip()
        if not (len(v) == 6 and v.isdigit()) or v == "000000":
            return "skip", [], "индекс не из 6 цифр"
        if now.strip() == v:
            return "same", [], "в KET уже индекс %s" % v
        return "set", ["`index` = '%s'" % v], "индекс %s → %s" % (now.strip() or "пусто", v)
    if field == "kz_code":
        if now.upper() == value.strip().upper():
            return "same", [], "в KET уже «%s»" % short(now)
        return "set", ["`kz_code` = %s" % sql_text(value.strip(), 45)], "«%s» → «%s»" % (short(now), short(value))
    if field in ("price", "total_price"):
        if not is_num(value) or float(value) < 0:
            return "skip", [], "сумма не число"
        if is_num(now) and abs(float(now) - float(value)) < 0.005:
            return "same", [], "в KET уже %s" % now
        return "set", ["`%s` = %s" % (field, repr(float(value)))], "%s → %s" % (now or "пусто", value)
    if field == "iin":
        v = "".join(ch for ch in value if ch.isdigit())
        if len(v) != 12:
            return "skip", [], "ИИН не из 12 цифр"
        if now.strip() == v:
            return "same", [], "в KET уже этот ИИН"
        if not IIN_OK[0]:
            return "wait", [], "нет права записи в колонку iin — нужно выполнить ket-sync.py grant"
        return "set", ["`iin` = '%s'" % v], "ИИН записан"
    if field == "offer":
        v = ", ".join(x.strip() for x in value.split(",") if x.strip())
        if not v or " - " not in v:
            return "skip", [], "пустой состав не передаётся"
        if norm(now) == norm(v):
            return "same", [], "в KET уже такой состав"
        return "set", ["`offer` = %s" % sql_text(v, 530)], "состав «%s» → «%s»" % (short(now), short(v))
    return "skip", [], "поле не поддерживается"


def push(cfg, force_test=False, echo=False):
    res = rpc("ket_push_claim", {"p_key": cfg["key"], "p_limit": PUSH_LIMIT})
    mode, rows = res.get("mode", "off"), res.get("rows") or []
    if mode == "off" or not rows:
        return
    writable = can_write()
    IIN_OK[0] = can_write_iin()
    test = force_test or mode != "on"
    snd_rows = [r for r in rows if r["field"] == "sender"]
    rows = [r for r in rows if r["field"] != "sender"]
    snd_rep, snd_cnt = push_senders(snd_rows, test) if snd_rows else ([], {})
    dic = ket_dict()
    cur = ket_current(sorted(set(str(r["ext"]) for r in rows)))
    by = {}
    for r in rows:
        by.setdefault(str(r["ext"]), []).append(r)
    rep, cnt = list(snd_rep), {"ok": 0, "same": 0, "skip": 0, "test": 0, "err": 0, "rej": 0}
    for k, n in snd_cnt.items():
        cnt[k] = cnt.get(k, 0) + n
    rows = rows + snd_rows
    for ext, lst in by.items():
        if ext not in cur:
            for r in lst:
                rep.append({"id": r["id"], "result": "не передано: заказа нет в базе KET", "final": True})
                cnt["skip"] += 1
            continue
        sets, todo = [], []
        for r in lst:
            kind, s, text = push_plan(r["field"], r.get("value"), cur[ext], dic)
            if kind == "wait":
                rep.append({"id": r["id"], "result": "ждёт: " + text, "final": False})
                cnt["test"] += 1
                continue
            if kind == "same":
                rep.append({"id": r["id"], "result": "без изменений: " + text, "final": True})
                cnt["same"] += 1
            elif kind == "skip":
                rep.append({"id": r["id"], "result": "не передано: " + text, "final": True})
                cnt["skip"] += 1
            else:
                sets += s
                todo.append((r, text))
        if not todo:
            continue
        # дата оплаты пришла из CRM вместе со статусом «Оплачен» — оставляем её, а не «сейчас»
        # (в том числе когда в KET она уже стоит и строка даты вышла «без изменений»)
        if any(r["field"] == "return_date" and (r.get("value") or "").strip() for r in lst):
            sets = [x for x in sets if x != "`return_date` = NOW()"]
        if test or not writable:
            why = "проверка, запись выключена: " if test else "ждёт: у скрипта нет права записи в базу KET — "
            for r, text in todo:
                rep.append({"id": r["id"], "result": why + text, "final": False})
                cnt["test"] += 1
            continue
        rc, _, err = mysql("UPDATE staff_order SET %s WHERE id = %d LIMIT 1" % (", ".join(sets), int(ext)))
        # суммы перечитываем: база KET у части заказов запись принимает, а сумму оставляет прежней
        back = None
        if rc == 0 and any(r["field"] in ("price", "total_price") for r, _ in todo):
            try:
                back = ket_current([ext]).get(ext)
            except Exception:
                back = None
        for r, text in todo:
            if rc == 0 and back is not None and r["field"] in ("price", "total_price"):
                got = (back.get(r["field"]) or "").strip()
                if not (is_num(got) and is_num(str(r.get("value") or "")) and abs(float(got) - float(r["value"])) < 0.005):
                    rep.append({"id": r["id"], "final": True, "result":
                                "KET не принял: записали %s, а в базе KET осталось %s" % (r.get("value"), got or "пусто")})
                    cnt["rej"] += 1
                    continue
            if rc == 0:
                rep.append({"id": r["id"], "result": "передано: " + text, "final": True})
                cnt["ok"] += 1
            else:
                rep.append({"id": r["id"], "result": "ошибка записи в KET: " + err.strip()[:120], "final": False})
                cnt["err"] += 1
        time.sleep(0.05)
    if echo:
        for x in rep:
            print("  #%s  %s" % (x["id"], x["result"]))
    if force_test:
        # пробный прогон из командной строки ничего не отмечает: строки остаются в очереди
        log("обратно в KET (пробный прогон): строк %d — записал бы %d, без изменений %d, не передаётся %d" % (
            len(rows), cnt["test"], cnt["same"], cnt["skip"]))
        return
    note = {"at": time.strftime("%Y-%m-%d %H:%M:%S"), "writable": writable, "mode": mode, "rows": len(rows)}
    note.update(cnt)
    for i in range(0, len(rep), 500):
        rpc("ket_push_report", {"p_key": cfg["key"], "p_rows": rep[i:i + 500], "p_note": note})
    log("обратно в KET: строк %d — записано %d, без изменений %d, не передано %d, ждут %d, ошибок %d%s%s" % (
        len(rows), cnt["ok"], cnt["same"], cnt["skip"], cnt["test"], cnt["err"],
        (", KET не принял сумму: %d" % cnt["rej"]) if cnt["rej"] else "",
        "" if writable else " (права записи нет)"))


def push_senders(rows, test):
    """Отправитель заказа: DELETE + INSERT в order_to_sender — как это делает панель KET."""
    rep, cnt = [], {"ok": 0, "same": 0, "skip": 0, "test": 0, "err": 0}
    try:
        senders = ket_senders()
        cur = ket_order_senders(sorted(set(str(r["ext"]) for r in rows)))
    except Exception as e:
        for r in rows:
            rep.append({"id": r["id"], "result": "ошибка чтения KET: " + str(e)[:120], "final": False})
        cnt["err"] += len(rows)
        return rep, cnt
    writable = can_write_sender()
    names = dict((x["id"], x["name"]) for x in senders)
    for r in rows:
        ext = str(r["ext"])
        if not ext.isdigit():
            rep.append({"id": r["id"], "result": "не передано: нет номера заказа KET", "final": True}); cnt["skip"] += 1
            continue
        sid = sender_pick(r.get("value"), senders)
        ipn = (r.get("value") or "").partition("|")[0].strip()
        if sid is None:
            rep.append({"id": r["id"], "result": "не передано: в KET нет отправителя «%s»" % short(ipn), "final": True})
            cnt["skip"] += 1
            continue
        now = cur.get(ext, set())
        if now == {sid}:
            rep.append({"id": r["id"], "result": "без изменений: в KET уже «%s»" % short(ipn), "final": True})
            cnt["same"] += 1
            continue
        was = ", ".join(sorted(short(names.get(x, "№%s" % x)) for x in now)) or "пусто"
        text = "отправитель «%s» → «%s»" % (was, short(ipn))
        if test or not writable:
            why = "проверка, запись выключена: " if test else "ждёт: нет права записи отправителя в базу KET — "
            rep.append({"id": r["id"], "result": why + text, "final": False}); cnt["test"] += 1
            continue
        rc, _, err = mysql("START TRANSACTION; DELETE FROM order_to_sender WHERE order_id = %d; "
                           "INSERT INTO order_to_sender (order_id, sender_id) VALUES (%d, %d); COMMIT;" % (int(ext), int(ext), sid))
        if rc == 0:
            cur[ext] = {sid}
            rep.append({"id": r["id"], "result": "передано: " + text, "final": True}); cnt["ok"] += 1
        else:
            rep.append({"id": r["id"], "result": "ошибка записи в KET: " + err.strip()[:120], "final": False}); cnt["err"] += 1
        time.sleep(0.02)
    return rep, cnt


def grant(undo=False):
    cols = ", ".join("`%s`" % c for c in PUSH_COLS + PUSH_EXTRA)
    if undo:
        sql = ("REVOKE UPDATE (%s) ON %s.staff_order FROM '%s'@'localhost'; "
               "REVOKE INSERT, DELETE ON %s.order_to_sender FROM '%s'@'localhost'; FLUSH PRIVILEGES;") % (cols, DB, DB_USER, DB, DB_USER)
        print("Забираю право записи у пользователя БД %s. sudo может спросить пароль azat." % DB_USER)
    else:
        sql = ("GRANT UPDATE (%s) ON %s.staff_order TO '%s'@'localhost'; "
               "GRANT SELECT, INSERT, DELETE ON %s.order_to_sender TO '%s'@'localhost'; FLUSH PRIVILEGES;") % (cols, DB, DB_USER, DB, DB_USER)
        print("Даю пользователю БД %s право менять в staff_order ТОЛЬКО эти колонки:\n  %s\n"
              "Остальные колонки и таблицы остаются только для чтения. sudo может спросить пароль azat." % (
                  DB_USER, ", ".join(PUSH_COLS + PUSH_EXTRA)))
    res = subprocess.run(["sudo", "mysql", "-e", sql])
    if res.returncode != 0:
        print("Не получилось.")
        return 1
    print("Готово. Право записи сейчас: %s" % ("есть" if can_write() else "нет"))
    return 0


def run(dry=False):
    cfg = load(CFG, None)
    if not cfg or not cfg.get("key"):
        log("нет ключа — сначала: python3 ket-sync.py setup")
        return 2
    if not dry:
        # сначала отдаём в KET то, что поменяли у нас, потом забираем статусы KET; сбой передачи забору не мешает
        try:
            push(cfg)
        except Exception as e:
            log("обратно в KET: ошибка " + str(e)[:300])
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
    try:
        run_senders(cfg, [str(x) for x in ids])
    except Exception as e:
        log("отправители: ошибка " + str(e)[:300])
    try:
        run_orders(cfg)
    except Exception as e:
        log("заказы Jyldam: ошибка " + str(e)[:300])
    return 0


# =====================================================================
# ОТПРАВИТЕЛЬ (ИП) ЗАКАЗА — 09.12.2026. KET открыл таблицы sender (отправители, «Настройки отправителей»)
# и order_to_sender (какой заказ какому отправителю). По номерам наших заказов CPA берём последнего
# отправителя каждого заказа и отдаём в CRM (ket_sync_sender_apply): там отправитель по ИИН (иначе по названию)
# сопоставляется с «ИП для Почты» и ставится заказу (post_ip_id, sender_ip). Своё состояние — state-senders.json:
# уходят только заказы, у которых отправитель сменился.
# =====================================================================
SND_STATE = os.path.join(DIR, "state-senders.json")
SND_MAX_SEND = 5000


def ket_query(q):
    res = subprocess.run(["mysql", "--defaults-extra-file=" + CNF, "-B", "-N", "-e", q, DB],
                         stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if res.returncode != 0:
        raise RuntimeError("MariaDB: " + res.stderr.decode("utf-8", "replace")[:300])
    return [l.split("\t") for l in res.stdout.decode("utf-8", "replace").split("\n") if l]


def run_senders(cfg, ids, dry=False, fn="ket_sync_sender_apply", st_path=None, label="отправители"):
    st_path = st_path or SND_STATE
    senders = [{"id": int(v[0]), "inn": v[1], "name": v[2].replace("\\t", " ").strip()}
               for v in ket_query("SELECT id, IFNULL(sender_inn,''), IFNULL(sender_name,'') FROM sender") if len(v) == 3 and v[0].isdigit()]
    cur = {}
    dig = [x for x in ids if x.isdigit()]
    for i in range(0, len(dig), CHUNK_DB):
        part = dig[i:i + CHUNK_DB]
        for v in ket_query("SELECT order_id, sender_id FROM order_to_sender WHERE order_id IN (%s) ORDER BY order_id, created_at" % ",".join(part)):
            if len(v) == 2 and v[1].isdigit():
                cur[v[0]] = int(v[1])          # по created_at: последний отправитель заказа остаётся
        time.sleep(0.2)
    state = load(st_path, {})
    changed = [{"id": k, "s": s} for k, s in cur.items() if state.get(k) != s]
    changed.sort(key=lambda r: int(r["id"]), reverse=True)
    if dry:
        res = rpc(fn, {"p_key": cfg["key"], "p_senders": senders, "p_rows": changed[:1000], "p_dry": True})
        log(label + " (проверка): заказов с отправителем в KET %d, ушло бы %d; из первой тысячи сменилось бы ИП %s, не сопоставлены: %s" % (
            len(cur), len(changed), res.get("updated"), json.dumps(res.get("unknown") or {}, ensure_ascii=False)))
        return
    todo = changed[:SND_MAX_SEND]
    upd = 0
    unk = {}
    for i in range(0, len(todo), CHUNK_SEND):
        part = todo[i:i + CHUNK_SEND]
        res = rpc(fn, {"p_key": cfg["key"], "p_senders": senders, "p_rows": part})
        upd += res.get("updated", 0)
        for k, n in (res.get("unknown") or {}).items():
            unk[k] = unk.get(k, 0) + n
        for r in part:
            state[r["id"]] = r["s"]
        save(st_path, state)
    if todo or len(changed) > len(todo):
        msg = label + ": заказов с отправителем %d, изменилось %d, отправлено %d, ИП поставлен %d" % (len(cur), len(changed), len(todo), upd)
        if len(changed) > len(todo):
            msg += ", осталось %d" % (len(changed) - len(todo))
        if unk:
            msg += "; не сопоставлены с «ИП для Почты»: " + ", ".join("%s (%d)" % kv for kv in sorted(unk.items()))
        log(msg)


# =====================================================================
# НАШИ ЗАКАЗЫ, ОТПРАВЛЕННЫЕ В KET (аккаунты Jyldam «Астана» и «Алматы») — 05.12.2026.
# CRM отдаёт номера, под которыми KET принял наши заказы (orders.ket_id); по ним читаются статус отправки,
# статус посылки, статус курьера и номер курьера и уходят обратно в CRM, в раздел «Заказы».
# Своё состояние (state-orders.json), чтобы не путаться с заказами «CPA трафика».
# =====================================================================
ORD_FIELDS = ["staff_id", "send_status", "status_kz", "status_cur", "stcur_date", "kz_curier", "date_delivery",
              "kz_code", "status_mail_reset", "status_mail_reset_date", "status_check", "control_status", "return_date",
              "total_price", "date_total_price"]
# СУММА ЗАКАЗА (09.12.2026, решение владельца): total_price -> orders.order_sum / cost. Правило «кто прав» — в базе
# (ket_total_last). В отпечаток строки сумма входит, только когда KET отметил ручную правку суммы (date_total_price):
# иначе после обновления скрипта «изменились» бы все заказы.
ORD_SUM = ("total_price", "date_total_price")
# СТАТУС ПРОВЕРКИ И КОНТРОЛЯ заказов Jyldam (08.12.2026): status_check -> orders.check_status_id,
# control_status -> orders.control_status_id. В отпечаток строки входят, только когда не пусты
# (и контроль не «на проверке»): иначе после обновления скрипта «изменились» бы все заказы.
ORD_XST = ("status_check", "control_status")
# ТРЕК И «СТАТУС ПОЧТЫ» (07.12.2026): kz_code -> наш «Трек-код» (только когда у нас трека нет), status_mail_reset
# и его дата -> orders.post_status, post_status_at. В отпечаток строки трек и статус почты входят, только когда
# не пусты, дата — не входит: иначе после обновления скрипта «изменились» бы все заказы.
ORD_LATE = ("kz_code", "status_mail_reset", "return_date")
# return_date — дата оплаты KET -> orders.pay_date (09.12.2026, как у Fullfilment); в отпечаток — только когда не пуста
ORD_NOSIG = ("status_mail_reset_date",)
# date_delivery — дата доставки (её переносят в KET) -> наша «Дата доставки» (orders.deliver_date, 05.12.2026).
# В отпечаток строки входит только у заказов в работе: иначе после обновления скрипта «изменились» бы все заказы.
ORD_ACTIVE = ("Отправлен", "На отправку")
ORD_STATE = os.path.join(DIR, "state-orders.json")
ORD_MAX_SEND = 5000    # за проход (как у заказов CPA); каждая правка заказа уходит во все открытые вкладки CRM


def run_orders(cfg, dry=False):
    res = rpc("ket_sync_order_ids", {"p_key": cfg["key"]})
    ids = [str(x) for x in (res.get("ids") or [])]
    staff = set(str(x) for x in (res.get("staff") or []))
    if not ids:
        return
    rows = db_rows(ids, ORD_FIELDS)
    # только заказы, которые в KET числятся за нашими аккаунтами
    rows = dict((i, r) for i, r in rows.items() if not staff or r.get("staff_id") in staff)
    def sg(r):
        s = "|".join(r.get(k, "") for k in ORD_FIELDS
                     if k != "date_delivery" and k not in ORD_LATE and k not in ORD_NOSIG and k not in ORD_XST
                     and k not in ORD_SUM)
        if (r.get("date_total_price") or "")[:1] in ("1", "2"):
            s += "|tp=" + (r.get("total_price") or "") + "|dtp=" + r["date_total_price"]
        for k in ORD_LATE:
            if r.get(k):
                s += "|" + k + "=" + r[k]
        for k in ORD_XST:
            v = (r.get(k) or "").strip()
            if v and v.lower() != u"на проверке":
                s += "|" + k + "=" + v
        if r.get("date_delivery") and r.get("send_status") in ORD_ACTIVE:
            s += "|dd=" + r["date_delivery"][:10]
        return s
    state = load(ORD_STATE, {})
    changed = [r for i, r in rows.items() if state.get(i) != sg(r)]
    changed.sort(key=lambda r: int(r["id"]) if r["id"].isdigit() else 0, reverse=True)
    if dry:
        log("заказы Jyldam (проверка): номеров %d, найдено в KET под нашими аккаунтами %d, ушло бы %d" % (
            len(ids), len(rows), len(changed)))
        return
    todo = changed[:ORD_MAX_SEND]
    upd = 0
    unk = {}
    for i in range(0, len(todo), CHUNK_SEND):
        part = todo[i:i + CHUNK_SEND]
        r2 = rpc("ket_sync_orders_apply", {"p_key": cfg["key"], "p_rows": part})
        upd += r2.get("updated", 0)
        for k, n in (r2.get("unknown") or {}).items():
            unk[k] = unk.get(k, 0) + n
        for r in part:
            state[r["id"]] = sg(r)
        save(ORD_STATE, state)
    if todo or len(changed) > len(todo):
        msg = "заказы Jyldam: номеров %d, в KET %d, изменилось %d, отправлено %d, обновлено в CRM %d" % (
            len(ids), len(rows), len(changed), len(todo), upd)
        if len(changed) > len(todo):
            msg += ", осталось на следующие проходы %d" % (len(changed) - len(todo))
        if unk:
            msg += "; неизвестные: " + ", ".join("%s (%d)" % kv for kv in sorted(unk.items()))
        log(msg)
    # ОТПРАВИТЕЛЬ (ИП) заказов Jyldam (09.12.2026) — тем же способом, что у CPA: orders.post_ip_id
    try:
        run_senders(cfg, list(rows.keys()), dry=dry, fn="ket_sync_orders_sender_apply",
                    st_path=os.path.join(DIR, "state-senders-orders.json"), label="отправители Jyldam")
    except Exception as e:
        log("отправители Jyldam: ошибка " + str(e)[:300])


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
    # обратная передача CRM -> KET — раз в минуту и со своим замком: долгий забор статусов её не задерживает
    line += "\n* * * * * /usr/bin/flock -n {d}/push.lock /usr/bin/python3 {s} push >/dev/null 2>&1".format(d=DIR, s=me)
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
        if cmd == "sendersdry":
            c = load(CFG, None)
            run_senders(c, [str(x) for x in rpc("ket_sync_ids", {"p_key": c["key"]})], dry=True)
            sys.exit(0)
        if cmd == "ordersdry":
            c = load(CFG, None)
            run_orders(c, dry=True)
            sys.exit(0)
        if cmd == "push":
            c = load(CFG, None)
            if not c or not c.get("key"):
                sys.exit(2)
            push(c)
            sys.exit(0)
        if cmd == "pushdry":
            c = load(CFG, None)
            if not c or not c.get("key"):
                print("нет ключа — сначала: python3 ket-sync.py setup")
                sys.exit(2)
            push(c, force_test=True, echo=True)
            sys.exit(0)
        if cmd == "grant":
            sys.exit(grant())
        if cmd == "revoke":
            sys.exit(grant(undo=True))
        print(__doc__)
    except Exception as e:
        log("ошибка: %s" % e)
        sys.exit(1)
