/* Взаиморасчёты барахолки. Обычный модуль «Взаиморасчёты» эти заказы не берёт.
   Вид страницы тот же, что у основного блока: сводка, касса Kaspi, таблица плательщиков
   с фильтром, раскрытием и кнопкой «Выставить счёт».

   Счёт уходит только через второго кассира Kaspi (действие bar_bill). Первый кассир
   отсюда не вызывается. Оплата такого счёта не меняет статус оплаты самого заказа:
   это долг партнёра, а не оплата получателя.

   В списке только заказы с галочкой «Оплачено отправителем». Заказы, которые
   оплачивает получатель, сюда не попадают. Сумма — тариф из карточки партнёра
   (почта или курьер, размер S/M/L и перевес). Если в заказе уже записана цена
   больше нуля, она остаётся: это тот же тариф, уже перенесённый в реестр. */
let barSetFrom = "";
let barSetTo = "";
let barSetCache = null;
let barSetGen = 0;
let barSetLoadKey = "";
let barSetBusy = false;
const barSetOpen = new Set();
const barSetKaspi = {};
const barSetWa = {};
let barSetView = "all";       // вкладка таблицы: all | open | invoiced | paid | nokaspi | notariff
let barSetDocsOpen = false;   // раскрыт ли список счетов Kaspi
const BAR_VIEWS = [
  ["all", "Все"],
  ["open", "К выставлению"],
  ["invoiced", "Счета"],
  ["paid", "Оплачено"],
];
const BAR_FIND = {
  labels: ["Партнёр", "Заказ", "Сумма", "Телефон"],
  text: ["who", "codes", "amount", "kaspi", "whatsapp"],
  picks: [],
  dates: [],
};

function barSetEsc(s) {
  return typeof stEsc === "function" ? stEsc(s) : (typeof esc === "function" ? esc(s) : String(s ?? ""));
}
function barSetMoney(n) {
  return typeof stMoney === "function" ? stMoney(n) : ((Number(n) || 0).toLocaleString("ru-RU") + " ₸");
}
function barSetKey(name) {
  return String(name || "").trim().toLowerCase().replace(/ё/g, "е").replace(/\s+/g, " ");
}
function barSetDay(o) {
  if (o && o.pickup_date) return String(o.pickup_date).slice(0, 10);
  const t = Date.parse(o && o.created_at);
  if (!Number.isFinite(t)) return "";
  return new Date(t + 5 * 3600 * 1000).toISOString().slice(0, 10);
}
function barSetDayLabel(ymd) {
  if (typeof stDay === "function") return stDay(ymd);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ""));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "—";
}
function barSetPhone10(raw) {
  let d = String(raw || "").replace(/\D/g, "");
  if (d.length === 11 && (d[0] === "7" || d[0] === "8")) d = d.slice(1);
  return /^7\d{9}$/.test(d) ? d : "";
}
function barSetCatalog(partners) {
  const byId = new Map();
  const byName = new Map();
  (partners || []).forEach((p) => {
    if (!p || !p.is_baraholka) return;
    if (p.id) byId.set(p.id, p);
    const key = barSetKey(p.name);
    if (key && !byName.has(key)) byName.set(key, p);
  });
  return { byId, byName };
}
function barSetWho(order, cat) {
  const linked = order && order.partner_id && cat.byId.get(order.partner_id);
  if (linked && linked.name) return { name: String(linked.name), id: linked.id || "", phone: linked.phone || "" };
  const named = cat.byName.get(barSetKey(order && order.sender));
  if (named && named.name) return { name: String(named.name), id: named.id || "", phone: named.phone || "" };
  const sender = String((order && order.sender) || "").trim();
  return { name: sender || "Партнёр не указан", id: "", phone: "" };
}
function barSetDeliveryName(id) {
  if (!id) return "";
  if (typeof deliveryName === "function") return deliveryName(id) || "";
  const hit = ((typeof S !== "undefined" && S.delivery) || []).find((d) => d.id === id);
  return (hit && hit.name) || "";
}
function barSetPayLabel(cadence, partnerId) {
  if (!partnerId) return "—";
  return cadence === "monthly" ? "Раз в месяц" : "Каждый день";
}
function barSetRecorded(order) {
  const raw = order && order.order_sum_orig;
  const amount = raw == null || raw === "" ? 0 : Number(raw);
  return Number.isFinite(amount) && amount > 0 ? Math.round(amount) : 0;
}
function barSetPrice(order, partner) {
  const kept = barSetRecorded(order);
  if (kept) return { amount: kept, missing: false, fromCard: false };
  let tariff = null;
  if (partner && typeof orderTariffPrice === "function") {
    const price = orderTariffPrice(partner, Object.assign({ calc_group: "baraholka" }, order || {}));
    if (price != null && Number.isFinite(+price)) tariff = Math.max(0, Math.round(+price));
  }
  if (tariff != null) return { amount: tariff, missing: false, fromCard: tariff > 0 };
  return { amount: 0, missing: true, fromCard: false };
}
function barSetLatest(invoices) {
  const map = new Map();
  (invoices || []).forEach((inv) => {
    if (!inv || !inv.order_id) return;
    const prev = map.get(inv.order_id);
    if (!prev || String(inv.created_at || "") > String(prev.created_at || "")) map.set(inv.order_id, inv);
  });
  return map;
}
function barSetOrderState(inv) {
  if (!inv) return "open";
  if (inv.status === "paid") return "paid";
  if (inv.status === "pending") return "invoiced";
  return "open";
}
function barSetStateLabel(row) {
  if (row.missing) return "Нет тарифа";
  if (!(row.amount > 0)) return "Тариф 0";
  if (row.state === "paid") return "Оплачено";
  if (row.state === "invoiced") return "Выставлен счёт";
  return "К выплате";
}
function barSetRows(orders, partners, invoices, terms) {
  const cat = barSetCatalog(partners);
  const latest = barSetLatest(invoices);
  const book = terms || {};
  return (orders || []).filter((o) => o && o.paid_by_sender).map((o) => {
    const who = barSetWho(o, cat);
    const partner = who.id ? cat.byId.get(who.id) : null;
    const line = barSetPrice(o, partner);
    const term = (who.id && book[who.id]) || {};
    const inv = latest.get(o.id) || null;
    const state = barSetOrderState(inv);
    return {
      id: o.id,
      code: o.code || "",
      track: o.track || "",
      client: o.client || "",
      who: who.name,
      partnerId: who.id || "",
      phone: who.phone || "",
      kaspi: term.kaspi_phone || who.phone || "",
      whatsapp: term.whatsapp || "",
      cadence: term.cadence || "",
      deliveryId: o.delivery_id || "",
      day: barSetDay(o),
      amount: line.amount,
      orig: barSetRecorded(o),
      missing: line.missing,
      fromCard: line.fromCard,
      state,
      invoice: inv,
    };
  });
}
function barSetGroups(rows) {
  const map = new Map();
  (rows || []).forEach((row) => {
    let g = map.get(row.who);
    if (!g) {
      g = { key: row.who, who: row.who, partnerId: "", phone: "", kaspi: "", whatsapp: "", cadence: "", deliveries: [], orders: [], days: [] };
      map.set(row.who, g);
    }
    if (!g.partnerId && row.partnerId) g.partnerId = row.partnerId;
    if (!g.phone && row.phone) g.phone = row.phone;
    if (!g.kaspi && row.kaspi) g.kaspi = row.kaspi;
    if (!g.whatsapp && row.whatsapp) g.whatsapp = row.whatsapp;
    if (!g.cadence && row.cadence) g.cadence = row.cadence;
    if (row.deliveryId && !g.deliveries.includes(row.deliveryId)) g.deliveries.push(row.deliveryId);
    g.orders.push(row);
    if (row.day) g.days.push(row.day);
  });
  return [...map.values()].map((g) => {
    g.days.sort();
    const debt = g.orders;
    const labels = [...new Set(debt.map(barSetStateLabel))];
    const state = labels.length === 1 ? labels[0] : "Разные";
    const open = debt.filter((o) => o.state === "open" && !o.missing && o.amount > 0);
    const pending = debt.filter((o) => o.state === "invoiced");
    const paid = debt.filter((o) => o.state === "paid");
    const amountNum = debt.reduce((s, o) => s + (o.missing ? 0 : o.amount), 0);
    return {
      raw: g,
      key: g.key,
      who: g.who,
      partnerId: g.partnerId,
      pay: barSetPayLabel(g.cadence, g.partnerId),
      delivery: g.deliveries.map(barSetDeliveryName).filter(Boolean).join(", ") || "—",
      kaspi: g.partnerId && barSetKaspi[g.partnerId] != null ? barSetKaspi[g.partnerId] : barSetPhone10(g.kaspi || g.phone),
      whatsapp: g.partnerId && barSetWa[g.partnerId] != null ? barSetWa[g.partnerId] : (g.whatsapp || ""),
      codes: g.orders.map((o) => o.code).join(" "),
      count: debt.length,
      amount: String(amountNum),
      amountNum,
      openSum: open.reduce((s, o) => s + o.amount, 0),
      pendingSum: pending.reduce((s, o) => s + (Number(o.invoice && o.invoice.amount) || o.amount), 0),
      paidSum: paid.reduce((s, o) => s + (Number(o.invoice && o.invoice.amount) || o.amount), 0),
      state,
      day: g.days[0] || "",
      dayLabel: !g.days.length ? "—" : (g.days[0] === g.days[g.days.length - 1] ? barSetDayLabel(g.days[0]) : `${barSetDayLabel(g.days[0])} — ${barSetDayLabel(g.days[g.days.length - 1])}`),
      open,
      pendingIds: [...new Set(pending.map((o) => o.invoice && o.invoice.kaspi_id).filter(Boolean))],
      paidAt: paid.map((o) => o.invoice && o.invoice.paid_at).filter(Boolean).sort().slice(-1)[0] || "",
      invoicedAt: pending.map((o) => o.invoice && o.invoice.created_at).filter(Boolean).sort()[0] || "",
    };
  }).sort((a, b) => (b.amountNum - a.amountNum) || a.who.localeCompare(b.who, "ru"));
}
function barSetBills(invoices, kassa) {
  const map = new Map();
  (invoices || []).filter((inv) => inv && !inv.test && (inv.status === "pending" || inv.status === "paid")).forEach((inv) => {
    const id = String(inv.kaspi_id || inv.id);
    let bill = map.get(id);
    if (!bill) {
      bill = { kaspi_id: inv.kaspi_id || "", phone10: inv.phone10 || "", amount: 0, status: inv.status, created_at: inv.created_at || "", paid_at: inv.paid_at || "", codes: [], kassa };
      map.set(id, bill);
    }
    bill.amount += Number(inv.amount) || 0;
    if (inv.order_code) bill.codes.push(String(inv.order_code));
    if (inv.status === "pending") bill.status = "pending";
    if (String(inv.created_at || "") < String(bill.created_at || "9999")) bill.created_at = inv.created_at;
    if (inv.paid_at && String(inv.paid_at) > String(bill.paid_at || "")) bill.paid_at = inv.paid_at;
  });
  return [...map.values()];
}

function barSetMonthStart(ymd) {
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd || "") ? ymd.slice(0, 8) + "01" : ymd;
}
function barSetInitPeriod() {
  if (barSetFrom && barSetTo) return;
  const today = typeof localToday === "function" ? localToday() : new Date().toISOString().slice(0, 10);
  barSetFrom = barSetMonthStart(today);
  barSetTo = today;
}
function barSetCard(title, value) {
  return typeof stCard === "function"
    ? stCard(title, value)
    : `<div class="stat"><div class="stat-body"><div class="k">${barSetEsc(title)}</div><div class="v">${value}</div></div></div>`;
}
function barSetCanIssue() {
  return typeof stCanIssue === "function" ? stCanIssue() : ((typeof isAdmin === "function" && isAdmin()) || (typeof can === "function" && can("settlements", "edit")));
}
function barSetKassaName(row) {
  const kassas = (typeof S !== "undefined" && S.finance_kassa) || [];
  if (row && row.kassa_id) {
    const named = kassas.find((k) => k.id === row.kassa_id);
    if (named && named.name) return named.name;
  }
  const title = String((row && row.title) || "").trim();
  return title || "Второй кассир";
}
function barSetPartnerField(partnerId, kind, value) {
  if (!partnerId) return "—";
  if (!barSetCanIssue()) return barSetEsc(value || "—");
  const mark = kind === "wa" ? "data-barwa" : "data-barkaspi";
  const title = kind === "wa" ? "WhatsApp" : "Номер для счёта";
  return `<input class="st-partner-field" ${mark}="${barSetEsc(partnerId)}" data-stsaved="${barSetEsc(value || "")}" value="${barSetEsc(value || "")}" inputmode="tel" autocomplete="off" placeholder="${title}" title="${title}" style="width:132px;padding:4px 8px">`;
}
function barSetWaCell(g) {
  const field = barSetPartnerField(g.partnerId, "wa", g.whatsapp);
  if (field === "—") return "—";
  const btn = typeof stWaChatBtn === "function" ? stWaChatBtn(g.whatsapp) : "";
  return field + btn;
}
/* НОВЫЙ ВИД (30.11.2026) — тот же, что у «Взаиморасчётов»: цепочка денег, вкладки по
   состоянию и одна таблица. Классы .wh3-* и .st2-* общие. Загрузка, счета и отмена не менялись. */
function barSetPlural(n, one, few, many) {
  return typeof stPlural === "function" ? stPlural(n, one, few, many) : many;
}
function barSetBadge(kind, text, sub) {
  return `<span class="st2-badge ${kind}">${barSetEsc(text)}</span>${sub ? `<div class="st2-sub">${barSetEsc(sub)}</div>` : ""}`;
}
function barSetNeedsKaspi(g) {
  return g.open.length > 0 && !barSetPhone10(g.kaspi);
}
function barSetInView(g, view) {
  const orders = (g.raw && g.raw.orders) || [];
  if (view === "open") return g.open.length > 0;
  if (view === "invoiced") return orders.some((o) => o.state === "invoiced");
  if (view === "paid") return orders.some((o) => o.state === "paid");
  if (view === "nokaspi") return barSetNeedsKaspi(g);
  if (view === "notariff") return orders.some((o) => o.missing);
  return true;
}
function barSetWhoCell(g) {
  const name = g.partnerId
    ? `<button class="st2-name" type="button" data-barpartner="${barSetEsc(g.partnerId)}" title="Открыть карточку партнёра">${barSetEsc(g.who)}</button>`
    : `<span class="st2-name">${barSetEsc(g.who)}</span>`;
  const sub = g.partnerId ? "Партнёр" + (g.pay !== "—" ? " · " + g.pay.toLowerCase() : "") : "нет карточки партнёра";
  return `<div>${name}<div class="st2-sub">${barSetEsc(sub)}</div></div>`;
}
function barSetKaspiCell(g) {
  const kaspi = barSetPartnerField(g.partnerId, "kaspi", g.kaspi);
  const wa = barSetWaCell(g);
  if (kaspi === "—" && wa === "—") return `<span class="st2-sub">—</span>`;
  return `<div><div class="st2-kaspi${barSetNeedsKaspi(g) ? " miss" : ""}">${kaspi}</div>${wa === "—" ? "" : `<div class="st2-wa">${wa}</div>`}</div>`;
}
function barSetIssueCell(g) {
  if (!barSetCanIssue() || !g.open.length) return "";
  return `<button class="wh3-btn sm primary" type="button" data-barissue="${barSetEsc(g.key)}">Выставить счёт</button>`;
}
function barSetStateCell(g) {
  const mark = typeof stStateMark === "function";
  if (g.state === "Оплачено") return mark ? stStateMark("paid", g.paidAt) : barSetBadge("ok", g.state);
  if (g.state === "Выставлен счёт") return mark ? stStateMark("invoiced", g.invoicedAt) : barSetBadge("wait", "В счёте");
  if (g.state === "К выплате") return barSetNeedsKaspi(g) ? barSetBadge("need", "К выплате", "нужен номер Kaspi") : barSetBadge("ready", "Готов к счёту");
  if (g.state === "Нет тарифа") return barSetBadge("need", "Нет тарифа", "укажите тариф в карточке партнёра");
  if (g.state === "Тариф 0") return barSetBadge("mute", "Тариф 0");
  const orders = (g.raw && g.raw.orders) || [];
  const n = (test) => orders.filter(test).length;
  const parts = [
    [g.open.length, "к выплате"],
    [n((o) => o.state === "invoiced"), "в счёте"],
    [n((o) => o.state === "paid"), "оплачено"],
    [n((o) => o.missing), "без тарифа"],
  ].filter((p) => p[0]).map((p) => `${p[0]} ${p[1]}`);
  return barSetBadge("mute", "Разные", parts.join(" · "));
}
function barSetCancelCell(g) {
  if (!barSetCanIssue()) return "";
  return g.pendingIds.map((id) => `<button class="wh3-btn sm" type="button" data-barcancel="${barSetEsc(id)}">Отменить счёт</button>`).join("");
}
/* ИСПРАВЛЕНИЕ СУММЫ (01.12.2026, просьба владельца: «то же, что во взаиморасчётах»).
   У Барахолки сумма долга — это цена, записанная В ЗАКАЗЕ (orders.order_sum_orig): по ней
   сервер выставляет счёт второй кассы Kaspi (bar_bill) и её же считает Калькуляция. Сервер
   по размеру пакета здесь ничего не пересчитывает, поэтому ручная сумма держится у любого
   заказа, в том числе с пакетом M и L, и отдельной отметки не нужно.
   Править можно, пока по заказу нет счёта (ни неоплаченного, ни оплаченного): у счёта своя
   сумма, и правка заказа её уже не изменит. Кнопка — у того, кто выставляет счета. */
const BAR_FIX_MAX = 400;
function barSetFixable(row) {
  return !!(barSetCanIssue() && row && row.id && row.state === "open");
}
function barSetRowAmountCell(row) {
  const sum = row.missing ? "—" : barSetMoney(row.amount);
  if (!barSetFixable(row)) return sum;
  return `<span class="st-sum">${sum}<button class="st-fix" type="button" data-barfix="${barSetEsc(row.id)}" title="Исправить сумму" aria-label="Исправить сумму">✎</button></span>`;
}
function barSetGroupAmountCell(g) {
  const sum = barSetMoney(g.amountNum);
  if (!(g.raw.orders || []).some(barSetFixable)) return sum;
  return `<span class="st-sum">${sum}<button class="st-fix" type="button" data-barfixgroup="${barSetEsc(g.key)}" title="Исправить суммы по заказам" aria-label="Исправить суммы по заказам">✎</button></span>`;
}
let barSetFixBusy = false;
async function barSetFixAmount(opts) {
  if (barSetFixBusy) return;
  const model = barSetCache;
  if (!model) return;
  const all = barSetRows(model.orders, model.partners, model.invoices, model.terms);
  let rows = [];
  if (opts && opts.group != null) rows = all.filter((r) => r.who === opts.group && barSetFixable(r));
  else if (opts && opts.id) rows = all.filter((r) => r.id === opts.id && barSetFixable(r));
  if (!rows.length) {
    if (typeof toast === "function") toast("Сумму можно менять, пока по заказу нет счёта. Если счёт выставлен — сначала отмените его.");
    return;
  }
  rows.sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")) || String(a.code).localeCompare(String(b.code)));
  const hidden = Math.max(0, rows.length - BAR_FIX_MAX);
  rows = rows.slice(0, BAR_FIX_MAX);
  const one = rows.length === 1 && !hidden ? rows[0] : null;
  const who = rows[0].who || "Партнёр";
  const shown = (r) => (r.missing ? "" : String(r.amount));
  const cur = (r) => (r.missing ? "нет тарифа" : `сейчас ${barSetMoney(r.amount)}${r.orig ? "" : " по тарифу партнёра"}`);
  let body;
  if (one) {
    body = `<div style="font-size:14px;margin-bottom:12px"><b>${barSetEsc(one.code || "Заказ")}</b> · ${barSetEsc(who)}<br><span style="color:var(--muted)">${barSetEsc(one.client || "")}${one.client ? " · " : ""}${barSetEsc(cur(one))}</span></div>
      <div class="field"><label>Новая сумма (₸)</label><input data-barfixsum="${barSetEsc(one.id)}" type="number" inputmode="numeric" min="1" step="1" value="${shown(one)}" autocomplete="off"></div>`;
  } else {
    const total = rows.reduce((a, r) => a + (r.missing ? 0 : r.amount), 0);
    body = `<div style="font-size:14px;margin-bottom:12px"><b>${barSetEsc(who)}</b> · ${rows.length} ${barSetPlural(rows.length, "заказ", "заказа", "заказов")} без счёта<br><span style="color:var(--muted)">Сейчас всего: ${barSetMoney(total)}</span></div>
      ${hidden ? `<div class="hint" style="color:var(--rust);margin-bottom:10px">Показаны ${BAR_FIX_MAX} самых свежих заказов, ещё ${hidden} не поместились — сузьте период и откройте окно ещё раз.</div>` : ""}
      <div class="st-fixall"><input id="bar_fix_all" type="number" inputmode="numeric" min="1" step="1" placeholder="Одна сумма всем" autocomplete="off"><button class="wh3-btn sm" type="button" id="bar_fix_all_btn">Поставить всем</button></div>
      <div class="st-fixlist">${rows.map((r) => `<div class="st-fixrow"><div class="st-fixwho"><b>${barSetEsc(r.code || "Заказ")}</b><span>${barSetEsc(barSetDayLabel(r.day))} · ${barSetEsc(cur(r))}</span></div>
        <input data-barfixsum="${barSetEsc(r.id)}" type="number" inputmode="numeric" min="1" step="1" value="${shown(r)}" placeholder="сумма" autocomplete="off" aria-label="Новая сумма по заказу ${barSetEsc(r.code || "")}"></div>`).join("")}</div>
      <div class="st-fixtotal">Станет всего: <b id="bar_fix_total">${barSetMoney(total)}</b></div>`;
  }
  body += `<div class="field"><label>Причина (необязательно)</label><input id="bar_fix_why" maxlength="200" autocomplete="off" placeholder="например: договорились о скидке"></div>
    <div class="hint">Сумма запишется в заказ: по ней уйдёт счёт Kaspi, её показывает карточка заказа и считает Калькуляция. По тарифу партнёра она больше не пересчитывается. Кто и когда исправил, видно в «Истории изменений».</div>`;
  const ov = showModal(one ? "Исправить сумму" : "Исправить суммы", body, async () => {
    const changed = [];
    for (const r of rows) {
      const inp = ov.querySelector(`[data-barfixsum="${r.id}"]`);
      const raw = String((inp && inp.value) || "").replace(",", ".").trim();
      if (raw === shown(r)) continue;                       // это поле не трогали
      const fee = Math.round(Number(raw));
      if (raw === "" || !Number.isFinite(fee) || fee <= 0) { toast(`${r.code || "Заказ"}: сумма должна быть числом больше нуля`); return false; }
      changed.push({ row: r, fee });
    }
    if (!changed.length) { toast(one ? "Сумма не изменилась" : "Суммы не изменились"); return; }
    barSetFixBusy = true;
    try {
      // пока окно было открыто, по заказу могли выставить счёт из другой вкладки
      const ids = changed.map((c) => c.row.id);
      const taken = new Set();
      for (let i = 0; i < ids.length; i += 80) {
        const q = await sb.from("kaspi_invoices").select("order_id").in("order_id", ids.slice(i, i + 80)).in("status", ["pending", "paid"]);
        if (q.error) { toast("Не удалось проверить счета — проверьте связь и повторите"); return false; }
        (q.data || []).forEach((x) => taken.add(x.order_id));
      }
      const todo = changed.filter((c) => !taken.has(c.row.id));
      const byFee = new Map();
      todo.forEach((c) => { const k = String(c.fee); if (!byFee.has(k)) byFee.set(k, []); byFee.get(k).push(c.row.id); });
      const written = new Set();
      for (const [fee, list] of byFee) {
        for (let i = 0; i < list.length; i += 80) {
          const q = await sb.from("orders").update({ order_sum_orig: Number(fee) }).in("id", list.slice(i, i + 80))
            .eq("paid_by_sender", true).eq("calc_group", "baraholka").select("id");
          if (q.error) { console.error("bar fix", q.error); continue; }
          (q.data || []).forEach((x) => written.add(x.id));
        }
      }
      const done = todo.filter((c) => written.has(c.row.id));
      done.forEach((c) => {
        [model.orders, (typeof S !== "undefined" && S.orders) || []].forEach((arr) => {
          const o = (arr || []).find((x) => x && x.id === c.row.id);
          if (o) o.order_sum_orig = c.fee;
        });
      });
      const why = String(($("bar_fix_why") || {}).value || "").trim().slice(0, 200);
      if (done.length && typeof logAction === "function") {
        if (done.length === 1) {
          const c = done[0];
          logAction("update", "orders", {
            entity_id: c.row.id,
            entity_label: `${c.row.code || "Заказ"} · взаиморасчёты барахолки: сумма`,
            changes: [{ field: "order_sum_orig", label: "Сумма долга", old: c.row.missing ? "—" : barSetMoney(c.row.amount), new: barSetMoney(c.fee) }],
            meta: { source: "bar-settlements", partner: who, reason: why || null },
          });
        } else {
          logAction("update", "orders", {
            entity_label: `взаиморасчёты барахолки: исправлены суммы — ${done.length} · ${who}`,
            meta: { source: "bar-settlements", partner: who, reason: why || null, count: done.length,
              orders: done.slice(0, 100).map((c) => ({ order: c.row.code, old: c.row.missing ? null : c.row.amount, new: c.fee })) },
          });
        }
      }
      const failed = todo.length - done.length;
      if (taken.size || failed) {
        const parts = [];
        if (done.length) parts.push(`Исправлено и записано в заказ: ${done.length}.`);
        if (taken.size) parts.push(`Не изменено: ${taken.size} — по этим заказам уже есть счёт. Сначала отмените его.`);
        if (failed) parts.push(`<b style="color:var(--rust)">Не записалось: ${failed}.</b> Проверьте связь и повторите.`);
        showInfo("Исправление сумм", `<div style="font-size:14px;line-height:1.5">${parts.join("<br><br>")}</div>`);
      } else {
        toast(done.length === 1 ? `Сумма исправлена и записана в заказ: ${barSetMoney(done[0].fee)}` : `Суммы исправлены и записаны в заказы: ${done.length}`);
      }
      if (taken.size) { barSetCache = null; renderBarSettlements(); } else barSetPaint();
    } finally {
      barSetFixBusy = false;
    }
  });
  const totalEl = ov && ov.querySelector("#bar_fix_total");
  const recount = () => {
    if (!totalEl) return;
    let sum = 0;
    ov.querySelectorAll("[data-barfixsum]").forEach((inp) => { const n = Math.round(Number(String(inp.value || "").replace(",", "."))); if (Number.isFinite(n) && n > 0) sum += n; });
    totalEl.textContent = barSetMoney(sum);
  };
  if (ov) ov.querySelectorAll("[data-barfixsum]").forEach((inp) => inp.addEventListener("input", recount));
  const allBtn = ov && ov.querySelector("#bar_fix_all_btn");
  if (allBtn) allBtn.onclick = () => {
    const v = Math.round(Number(String((ov.querySelector("#bar_fix_all") || {}).value || "").replace(",", ".")));
    if (!Number.isFinite(v) || v <= 0) { toast("Введите сумму больше нуля"); return; }
    ov.querySelectorAll("[data-barfixsum]").forEach((inp) => { inp.value = String(v); });
    recount();
  };
}
function barSetOrderTable(orders) {
  const body = (orders || []).map((row) => {
    const mark = row.state === "paid" && typeof stStateMark === "function"
      ? stStateMark("paid", row.invoice && row.invoice.paid_at)
      : row.state === "invoiced" && typeof stStateMark === "function"
        ? stStateMark("invoiced", row.invoice && row.invoice.created_at)
        : row.missing ? barSetBadge("need", "Нет тарифа")
          : !(row.amount > 0) ? barSetBadge("mute", "Тариф 0")
            : barSetBadge("ready", "К выплате");
    const code = row.id
      ? `<button class="st2-code" type="button" data-barorder="${barSetEsc(row.id)}" title="Открыть карточку заказа">${barSetEsc(row.code || "Заказ")}</button>`
      : `<span class="st2-code">${barSetEsc(row.code || "—")}</span>`;
    return `<tr><td data-label="Заказ">${code}</td><td data-label="Клиент">${barSetEsc(row.client || "—")}</td><td data-label="Период">${barSetEsc(barSetDayLabel(row.day))}</td><td data-label="Тариф" class="st2-money">${barSetRowAmountCell(row)}</td><td data-label="Состояние"><div>${mark}</div></td></tr>`;
  }).join("");
  return `<table class="resp-table st2-table nested"><thead><tr><th>Заказ</th><th>Клиент</th><th>Период</th><th>Тариф</th><th>Состояние</th></tr></thead><tbody>${body}</tbody></table>`;
}
// 03.12.2026. Номер WhatsApp заблокировали и только что разблокировали.
// Расшифровку по выставленному счёту не отправляем. Сам счёт выставляется как раньше.
const BAR_NOTICE_PAUSED = true;
function barSetKaspiBlock(bills, kassaName) {
  const phone = (v) => (typeof phoneDisplay === "function" ? phoneDisplay(v) : (v ? "+7" + v : "—"));
  const when = (v) => (v && typeof fmtDateTime === "function" ? fmtDateTime(v) : barSetDayLabel(String(v || "").slice(0, 10)));
  const view = (bills || []).map((i) => ({
    raw: i,
    order: i.codes.join(" "),
    phone: phone(i.phone10),
    amount: `${i.amount} ${barSetMoney(i.amount)}`,
    amountNum: Number(i.amount) || 0,
    status: typeof stState === "function" ? stState(i.status) : (i.status === "paid" ? "Оплачено" : "Ждёт оплаты"),
    kassa: i.kassa || "Второй кассир",
    issued: String(i.created_at || "").slice(0, 10),
    paid: String(i.paid_at || "").slice(0, 10),
  }));
  const canSend = barSetCanIssue() && !BAR_NOTICE_PAUSED;
  const scope = "barset-kaspi";
  const spec = typeof ST_KASPI_FIND !== "undefined" ? ST_KASPI_FIND : { labels: ["Заказ"], text: ["order"], picks: [], dates: [] };
  const rows = typeof stSortRows === "function" ? stSortRows(typeof stSlice === "function" ? stSlice(view, spec, scope).shown : view, scope) : view;
  const sum = rows.reduce((s, i) => s + i.amountNum, 0);
  const find = typeof stFindBar === "function" ? stFindBar(scope, spec, view) : "";
  const note = typeof stPageNote === "function" ? stPageNote(rows.length, view.length) : "";
  const head = typeof stNumHead === "function" ? stNumHead() : "<th>№</th>";
  const th = typeof stTh === "function"
    ? `${stTh(scope, "order", "Заказ")}${stTh(scope, "phone", "Телефон")}${stTh(scope, "amountNum", "Сумма")}${stTh(scope, "status", "Статус")}${stTh(scope, "issued", "Выставлен")}${stTh(scope, "paid", "Оплачен")}`
    : "<th>Заказ</th><th>Телефон</th><th>Сумма</th><th>Статус</th><th>Выставлен</th><th>Оплачен</th>";
  const body = rows.length
    ? `<table class="resp-table"><thead><tr>${head}${th}${canSend ? "<th>WhatsApp</th>" : ""}</tr></thead><tbody>${rows.map((i, n) => `<tr>${typeof stNumCell === "function" ? stNumCell(n) : `<td>${n + 1}</td>`}<td>${barSetEsc(i.order || "—")}</td><td>${barSetEsc(i.phone)}</td><td>${barSetMoney(i.raw.amount)}</td><td>${barSetEsc(i.status)}</td><td>${barSetEsc(when(i.raw.created_at))}</td><td>${barSetEsc(i.raw.paid_at ? when(i.raw.paid_at) : "—")}</td>${canSend ? `<td>${i.raw.kaspi_id ? `<button class="wh3-btn sm" type="button" data-barnotice="${barSetEsc(i.raw.kaspi_id)}" title="Отправить партнёру в WhatsApp список заказов этого счёта">📨 Расшифровка</button>` : ""}</td>` : ""}</tr>`).join("")}</tbody></table>`
    : (typeof stMiss === "function" ? stMiss(view.length, `<div class="empty"><div class="big">Счетов ещё нет</div></div>`) : `<div class="empty"><div class="big">Счетов ещё нет</div></div>`);
  const name = (view[0] && view[0].kassa) || kassaName || "Второй кассир";
  return `<div class="panel" style="padding:14px;margin-bottom:14px"><h3 style="margin:0 0 8px">${barSetEsc("Касса " + name)}</h3>
    <p style="color:var(--muted);font-size:13px;margin-top:0">Удалённые счета Kaspi Pay. ${rows.length} на ${barSetMoney(sum)}. Счета барахолки выставляет эта касса.</p>
    ${find}${note}${body}</div>`;
}

function barSetMarkup() {
  const model = barSetCache || { orders: [], partners: [], invoices: [], terms: {}, kassa: "Второй кассир", error: "" };
  const groups = barSetGroups(barSetRows(model.orders, model.partners, model.invoices, model.terms));
  const spec = BAR_FIND;
  const bag = typeof stFindBag === "function" ? stFindBag("barset") : {};
  const found = typeof stSlice === "function" ? stSlice(groups, spec, "barset").shown : groups;
  if (!BAR_VIEWS.some((v) => v[0] === barSetView) && barSetView !== "nokaspi" && barSetView !== "notariff") barSetView = "all";
  const inView = found.filter((g) => barSetInView(g, barSetView));
  const shown = typeof stSortRows === "function" ? stSortRows(inView, "barset") : inView;
  const openSum = groups.reduce((s, g) => s + g.openSum, 0);
  const pendingSum = groups.reduce((s, g) => s + g.pendingSum, 0);
  const paidSum = groups.reduce((s, g) => s + g.paidSum, 0);
  const noKaspi = groups.filter(barSetNeedsKaspi).length;
  const noTariff = groups.reduce((n, g) => n + ((g.raw && g.raw.orders) || []).filter((o) => o.missing).length, 0);
  const today = typeof localToday === "function" ? localToday() : new Date().toISOString().slice(0, 10);
  const yest = typeof localDaysAgo === "function" ? localDaysAgo(1) : "";
  const span = barSetFrom === today && barSetTo === today ? "today"
    : (yest && barSetFrom === yest && barSetTo === yest) ? "yesterday"
      : (barSetFrom === barSetMonthStart(today) && barSetTo === today) ? "month" : "";
  const step = (cls, view, label, sum, note) =>
    `<button type="button" class="st2-step ${cls}${barSetView === view ? " on" : ""}" data-barview="${view}"><span>${label}</span><b>${barSetMoney(sum)}</b><small>${note}</small></button>`;
  const arrow = `<i class="st2-arrow" aria-hidden="true">→</i>`;
  const flow = `<div class="st2-flow">${step("ready", "open", "К выплате", openSum, "Выставить счета →")}${arrow}${step("", "invoiced", "Уже в счетах", pendingSum, "ждём оплату в Kaspi")}${arrow}${step("paid", "paid", "Оплачено", paidSum, "за выбранный период")}</div>`;
  const chip = (view, label, value, cls, tail) =>
    `<button type="button" data-barview="${view}" class="${value ? cls : ""}${barSetView === view ? " active" : ""}">${label}: <b>${value}</b>${value && tail ? tail : ""}</button>`;
  const att = `<div class="st2-att">${chip("nokaspi", "Без номера Kaspi", noKaspi, "warn", " — заполнить")}${chip("notariff", "Заказы без тарифа", noTariff, "warn", " — указать в карточке партнёра")}</div>`;
  const tabs = BAR_VIEWS.map(([k, label]) =>
    `<button type="button" data-barview="${k}" class="${barSetView === k ? "active" : ""}">${label} <em>${found.filter((g) => barSetInView(g, k)).length}</em></button>`).join("");
  const seg = [["today", "Сегодня"], ["yesterday", "Вчера"], ["month", "Этот месяц"]].map(([k, label]) =>
    `<button type="button" data-barjump="${k}" class="${span === k ? "active" : ""}">${label}</button>`).join("");
  const dirty = !!(bag.q || barSetView !== "all" || span !== "month");
  const bar = `<div class="st2-filters">
      <label class="st2-search"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input data-stscope="barset" data-stk="q" value="${barSetEsc(bag.q || "")}" placeholder="Партнёр, заказ, сумма, телефон" autocomplete="off"></label>
      <div class="wh3-seg st2-seg">${seg}</div>
      <div class="st2-dates"><input type="date" data-bar="from" value="${barSetEsc(barSetFrom)}" title="Период с" aria-label="Период с"><span>–</span><input type="date" data-bar="to" value="${barSetEsc(barSetTo)}" title="Период по" aria-label="Период по"></div>
      ${dirty ? `<button class="wh3-btn sm" type="button" id="barSetReset" title="Снять поиск и вкладку, вернуть период на этот месяц">✕ Сбросить</button>` : ""}
    </div>`;
  const th = (key, label) => (typeof stTh === "function" ? stTh("barset", key, label) : `<th>${label}</th>`);
  let table;
  if (model.error) table = `<div class="wh3-empty"><b>Список не загрузился</b>${barSetEsc(model.error)}</div>`;
  else if (!shown.length) {
    table = groups.length
      ? `<div class="wh3-empty"><b>Ничего не найдено</b>По этим условиям записей нет — смените вкладку или снимите поиск.</div>`
      : `<div class="wh3-empty"><b>За этот период заказов барахолки нет</b>Выберите другие даты.</div>`;
  } else {
    table = `<table class="resp-table st2-table"><thead><tr>${th("count", "Заказы")}${th("who", "Кто оплачивает долг")}<th>Номер Kaspi</th>${th("day", "Период")}${th("amountNum", "Сумма")}${th("state", "Состояние")}<th></th></tr></thead><tbody>${shown.map((g) => {
      const open = barSetOpen.has(g.key);
      const row = `<tr class="st-grow${open ? " open" : ""}" data-bargroup="${barSetEsc(g.key)}" title="Показать заказы"><td data-label="Заказы"><div><span class="st2-code"><span class="st-gmark">${open ? "▼" : "▶"}</span>${g.count} ${barSetPlural(g.count, "заказ", "заказа", "заказов")}</span><div class="st2-sub">${barSetEsc(g.delivery === "—" ? "показать заказы" : g.delivery)}</div></div></td><td data-label="Кто оплачивает долг">${barSetWhoCell(g)}</td><td data-label="Номер Kaspi">${barSetKaspiCell(g)}</td><td data-label="Период">${barSetEsc(g.dayLabel)}</td><td data-label="Сумма" class="st2-money">${barSetGroupAmountCell(g)}</td><td data-label="Состояние"><div>${barSetStateCell(g)}</div></td><td data-label="" class="st2-act">${barSetIssueCell(g)}${barSetCancelCell(g)}</td></tr>`;
      return open ? row + `<tr class="st-gbody"><td colspan="7" data-label="">${barSetOrderTable(g.raw.orders)}</td></tr>` : row;
    }).join("")}</tbody></table>`;
  }
  const total = shown.reduce((s, g) => s + g.amountNum, 0);
  const orderCount = shown.reduce((s, g) => s + g.count, 0);
  const foot = shown.length && !model.error
    ? `<div class="st2-foot"><span>Итого по фильтру: <b>${barSetMoney(total)}</b></span><span>${shown.length} ${barSetPlural(shown.length, "партнёр", "партнёра", "партнёров")} · ${orderCount} ${barSetPlural(orderCount, "заказ", "заказа", "заказов")}</span></div>` : "";
  const bills = barSetBills(model.invoices, model.kassa);
  const docs = model.error ? "" : `<details class="st2-docs" id="barSetDocs" ${barSetDocsOpen ? "open" : ""}><summary>Удалённые счета Kaspi Pay: ${bills.length} · касса ${barSetEsc(model.kassa || "Второй кассир")}</summary>
      <div class="st2-docs-body">${barSetKaspiBlock(bills, model.kassa)}</div></details>`;
  return `<div class="wh3 st2">${typeof stModuleTabs === "function" ? stModuleTabs() : ""}
    <div class="wh3-head"><div><h1 class="wh3-title">Взаиморасчёты Jyldam Almaty Baraholka</h1>
      <div class="st2-mode"><span class="st2-dot live"></span><span>Только заказы, которые оплачивает партнёр · сумма — тариф из его карточки · счёт уходит со второй кассы Kaspi</span></div></div>
      <div class="wh3-head-r"><button class="wh3-btn" id="barSetExcel" type="button" title="Реестр: партнёр и под ним заказы, за которые долг">⬇ Реестр Excel</button><button class="wh3-btn" id="barSetReload" type="button">⟳ Обновить</button></div></div>
    ${flow}${att}
    <div class="wh3-card st2-main" id="barSetMain">
      <div class="wh3-tabs st2-tabs">${tabs}</div>
      ${bar}
      <div class="table-scroll">${table}</div>
      ${foot}${docs}
    </div></div>`;
}

// Страницы читаются разом, а не одна за другой: первая приносит общее число строк,
// остальные идут пачкой. Второй ключ сортировки (id) обязателен: у заказов одного реестра
// дата одна, и без него на границе страниц строки и теряются, и задваиваются.
const BAR_SET_ORDER_COLS = "id,code,client,sender,partner_id,pickup_date,created_at,order_sum_orig,paid_by_sender,delivery_id,size,weight,track";
async function barSetRead(apply) {
  const page = (from, counted) => {
    const q = sb.from("orders").select(BAR_SET_ORDER_COLS, counted ? { count: "exact" } : undefined).eq("calc_group", "baraholka").eq("paid_by_sender", true);
    return apply(q).order("id").range(from, from + 999);
  };
  const take = (res) => {
    if (res.error) throw new Error(res.error.message || "Заказы барахолки не прочитались");
    return res.data || [];
  };
  const first = await page(0, true);
  const rows = take(first).slice();
  if (rows.length < 1000) return rows;
  if (first.count == null) {
    for (let from = 1000; ; from += 1000) {
      const chunk = take(await page(from, false));
      rows.push(...chunk);
      if (chunk.length < 1000) break;
    }
    return rows;
  }
  const starts = [];
  for (let from = 1000; from < Number(first.count); from += 1000) starts.push(from);
  for (let i = 0; i < starts.length; i += 6) {
    const got = await Promise.all(starts.slice(i, i + 6).map((from) => page(from, false)));
    for (const res of got) rows.push(...take(res));
  }
  return rows;
}
async function barSetFetch(from, to) {
  if (typeof sb === "undefined" || !sb) throw new Error("Нет соединения с базой");
  const [dated, loose] = await Promise.all([
    barSetRead((q) => q.gte("pickup_date", from).lte("pickup_date", to).order("pickup_date", { ascending: false })),
    barSetRead((q) => q.is("pickup_date", null).gte("created_at", from + "T00:00:00+05:00").lte("created_at", to + "T23:59:59+05:00")),
  ]);
  const seen = new Set();
  return dated.concat(loose).filter((row) => {
    if (!row || !row.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}
async function barSetPartners() {
  if (typeof sb === "undefined" || !sb) return [];
  try {
    const res = await sb.from("partners").select("id,name,is_baraholka,phone,is_protected,tariff_post,tariff_courier,tariff_post_m,tariff_courier_m,tariff_post_l,tariff_courier_l").eq("is_baraholka", true);
    if (!res.error && res.data) return res.data;
    const again = await sb.from("partners").select("id,name,is_baraholka").eq("is_baraholka", true);
    if (!again.error && again.data) return again.data;
  } catch (e) { /* имя останется как в заказе */ }
  return (typeof S !== "undefined" && S.partners) || [];
}
// Счета читаются по отметке «барахолка» одним проходом, а нужные отбираются на месте.
// Раньше они запрашивались пачками по 80 заказов — на месяц это 71 запрос подряд.
// Счёт не бывает старше своего заказа, поэтому нижняя граница — самый ранний заказ
// на экране (с запасом в сутки).
async function barSetInvoices(orders) {
  if (typeof sb === "undefined" || !sb) return [];
  const ids = new Set();
  let since = 0;
  for (const o of orders || []) {
    if (!o || !o.id) continue;
    ids.add(o.id);
    const at = Date.parse(o.created_at || "");
    if (at && (!since || at < since)) since = at;
  }
  if (!ids.size) return [];
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = sb.from("kaspi_invoices").select("id,order_id,order_code,phone10,amount,status,kaspi_id,note,test,created_at,paid_at,settings_id").eq("note", "baraholka");
    if (since) q = q.gte("created_at", new Date(since - 86400000).toISOString());
    const res = await q.order("created_at").order("id").range(from, from + 999);
    if (res.error) throw new Error(res.error.message || "Счета барахолки не прочитались");
    const chunk = res.data || [];
    for (const row of chunk) if (row && ids.has(row.order_id)) out.push(row);
    if (chunk.length < 1000) break;
  }
  return out;
}
async function barSetCashier() {
  if (typeof sb === "undefined" || !sb) return null;
  try {
    const res = await sb.from("kaspi_settings").select("id,title,kassa_id").eq("id", 2).maybeSingle();
    if (!res.error) return res.data || null;
  } catch (e) { /* имя кассы останется общим */ }
  return null;
}

/* РЕЕСТР (01.12.2026, просьба владельца: «пусть качает реестр — партнёр и снизу, за какие
   заказы»). Раньше кнопка отдавала одну строку на партнёра, и по файлу было не понять, из
   чего сложилась сумма. Теперь: строка партнёра с итогом, под ней его заказы — номер, трек,
   получатель, дата, доставка, сумма, состояние, — «Итого по партнёру», и так по каждому.
   Второй лист — прежний свод по партнёрам.
   В файл идёт ТО, ЧТО НА ЭКРАНЕ: тот же поиск и та же вкладка. На вкладке «К выставлению»
   под партнёром только заказы без счёта, на «Счетах» — только выставленные, на «Оплачено» —
   оплаченные; на «Все» — все заказы периода с пометкой состояния. */
function barSetShownGroups() {
  const model = barSetCache || { orders: [], partners: [], invoices: [], terms: {} };
  const groups = barSetGroups(barSetRows(model.orders, model.partners, model.invoices, model.terms));
  const found = typeof stSlice === "function" ? stSlice(groups, BAR_FIND, "barset").shown : groups;
  const inView = found.filter((g) => barSetInView(g, barSetView));
  return typeof stSortRows === "function" ? stSortRows(inView, "barset") : inView;
}
function barSetRegOrders(g) {
  const list = ((g.raw && g.raw.orders) || []).filter((o) => {
    if (barSetView === "open") return o.state === "open" && !o.missing && o.amount > 0;
    if (barSetView === "invoiced") return o.state === "invoiced";
    if (barSetView === "paid") return o.state === "paid";
    return true;
  });
  return list.slice().sort((x, y) => String(x.day || "").localeCompare(String(y.day || "")) || String(x.code).localeCompare(String(y.code)));
}
// сумма по заказу: у выставленного и оплаченного — сумма счёта, у остальных — цена заказа
function barSetRegAmount(o) {
  if ((o.state === "invoiced" || o.state === "paid") && o.invoice && Number(o.invoice.amount) > 0) return Number(o.invoice.amount);
  return o.missing ? 0 : (Number(o.amount) || 0);
}
function barSetRegistryRows() {
  const groups = barSetShownGroups();
  const viewName = (BAR_VIEWS.find((v) => v[0] === barSetView) || [])[1] || "Все";
  const aoa = [
    ["Взаиморасчёты Jyldam Almaty Baraholka — реестр"],
    ["Период", `${barSetDayLabel(barSetFrom)} — ${barSetDayLabel(barSetTo)}`, "", "Вкладка", viewName],
    [],
  ];
  const sum = [["Партнёр", "Номер Kaspi", "Заказов", "Сумма", "К выплате", "В счёте", "Оплачено", "Состояние"]];
  let total = 0, count = 0, partners = 0;
  groups.forEach((g) => {
    const orders = barSetRegOrders(g);
    if (!orders.length) return;
    partners += 1;
    const amount = orders.reduce((a, o) => a + barSetRegAmount(o), 0);
    total += amount; count += orders.length;
    aoa.push([`Партнёр: ${g.who}`, "", "", `${orders.length} ${barSetPlural(orders.length, "заказ", "заказа", "заказов")}`, g.pay || "", "", amount]);
    aoa.push(["№", "Номер заказа", "Трек-код", "Получатель", "Дата", "Доставка", "Сумма, ₸", "Состояние"]);
    orders.forEach((o, i) => aoa.push([i + 1, o.code || "", o.track || "", o.client || "", barSetDayLabel(o.day), barSetDeliveryName(o.deliveryId) || "", barSetRegAmount(o), barSetStateLabel(o)]));
    aoa.push(["", "", "", "", "", "Итого по партнёру", amount, ""]);
    aoa.push([]);
    sum.push([g.who, g.kaspi ? "+7" + g.kaspi : "", g.count, g.amountNum, g.openSum, g.pendingSum, g.paidSum, g.state]);
  });
  aoa.push(["", "", "", "", "", `ИТОГО · партнёров ${partners} · заказов ${count}`, total, ""]);
  return { aoa, sum, partners, count, total };
}
function barSetRegistry() {
  const model = barSetCache;
  if (!model || model.error) { if (typeof toast === "function") toast("Список ещё не загрузился"); return; }
  const data = barSetRegistryRows();
  if (!data.count) { if (typeof toast === "function") toast("По этим условиям заказов нет — смените вкладку, период или поиск"); return; }
  const name = `reestr-baraholka_${barSetFrom}_${barSetTo}`;
  if (typeof XLSX === "undefined") {
    // библиотека Excel грузится в фоне; пока её нет — тот же реестр текстом с разделителем
    const csv = data.aoa.map((r) => r.map((v) => String(v == null ? "" : v).replace(/;/g, ",")).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = name + ".csv";
    a.click();
    return;
  }
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(data.aoa);
  const cols = (aoa) => (typeof xlsxAutoCols === "function" ? xlsxAutoCols(aoa.filter((r) => r.length > 2 && !/^Партнёр: /.test(String(r[0]))), 6, 46) : undefined);
  const w = cols(data.aoa);
  if (w) ws["!cols"] = w;
  XLSX.utils.book_append_sheet(wb, ws, "Реестр");
  const ws2 = XLSX.utils.aoa_to_sheet(data.sum);
  const w2 = typeof xlsxAutoCols === "function" ? xlsxAutoCols(data.sum, 8, 46) : null;
  if (w2) ws2["!cols"] = w2;
  XLSX.utils.book_append_sheet(wb, ws2, "Свод");
  XLSX.writeFile(wb, name + ".xlsx");
  if (typeof toast === "function") toast(`Реестр: партнёров ${data.partners}, заказов ${data.count}, на ${barSetMoney(data.total)}`);
}

function barSetPaint(focus) {
  const main = $("main");
  if (!main || !barSetOnScreen()) return;
  const pos = focus && typeof focus.selectionStart === "number" ? focus.selectionStart : null;
  const barKey = focus && focus.dataset ? focus.dataset.bar : "";
  const scope = focus && focus.dataset ? focus.dataset.stscope : "";
  const stk = focus && focus.dataset ? focus.dataset.stk : "";
  const phoneKey = focus && focus.dataset ? focus.dataset.barphone : "";
  main.innerHTML = barSetMarkup();
  barSetBind(main);
  const next = phoneKey
    ? main.querySelector(`[data-barphone="${CSS.escape(phoneKey)}"]`)
    : barKey
      ? main.querySelector(`[data-bar="${barKey}"]`)
      : (scope && stk ? main.querySelector(`[data-stscope="${scope}"][data-stk="${stk}"]`) : null);
  if (!next) return;
  next.focus();
  if (pos != null) try { next.setSelectionRange(pos, pos); } catch (e) {}
}
function barSetJump(kind) {
  const today = typeof localToday === "function" ? localToday() : new Date().toISOString().slice(0, 10);
  if (kind === "today") { barSetFrom = today; barSetTo = today; }
  else if (kind === "yesterday") {
    const y = typeof localDaysAgo === "function" ? localDaysAgo(1) : today;
    barSetFrom = y; barSetTo = y;
  } else {
    barSetFrom = barSetMonthStart(today);
    barSetTo = today;
  }
  barSetCache = null;
  renderBarSettlements();
}
function barSetFindInput(el) {
  if (typeof stFindBag !== "function") return;
  const bag = stFindBag(el.dataset.stscope || "barset");
  bag[el.dataset.stk] = el.value;
  barSetPaint(el);
}
function barSetSort(scope, col) {
  if (typeof stSortBag !== "function") return;
  const bag = stSortBag(scope);
  if (bag.col === col) bag.dir = bag.dir === 1 ? -1 : 1;
  else { bag.col = col; bag.dir = 1; }
  barSetPaint();
}
function barSetPartnerIds(orders, partners) {
  const cat = barSetCatalog(partners);
  return [...new Set((orders || []).map((o) => (o && o.partner_id) || barSetWho(o, cat).id).filter(Boolean))];
}
async function barSetTerms(ids) {
  const out = {};
  const uniq = [...new Set((ids || []).filter(Boolean))];
  if (!uniq.length) return out;
  // Условия всех партнёров — одним запросом к базе (settlement_terms_list). Раньше на
  // каждого партнёра уходил отдельный вызов сервера взаиморасчётов, а тот на любой вызов
  // читает весь учёт: полсотни партнёров означали полсотни таких чтений разом.
  if (typeof sb !== "undefined" && sb && typeof sb.rpc === "function") {
    try {
      const res = await sb.rpc("settlement_terms_list", { p_ids: uniq });
      if (!res.error) {
        for (const row of res.data || []) if (row && row.partner_id) out[row.partner_id] = row;
        return out;
      }
    } catch (e) { /* ниже запасной путь */ }
  }
  if (typeof callEdge !== "function") return out;
  for (let i = 0; i < uniq.length; i += 4) {
    await Promise.all(uniq.slice(i, i + 4).map(async (id) => {
      const res = await callEdge("settlements", { action: "terms_get", partner_id: id });
      if (res && !res.error) out[id] = res.terms || {};
    }));
  }
  return out;
}
async function barSetSaveField(inp, kind) {
  if (!inp) return;
  const id = inp.dataset.barkaspi || inp.dataset.barwa;
  if (!id) return;
  const raw = String(inp.value || "").trim();
  const phone = raw ? barSetPhone10(inp.value) : "";
  if (raw && !phone) {
    inp.value = inp.dataset.stsaved || "";
    if (typeof toast === "function") toast("Нужен номер Казахстана: 7XXXXXXXXX");
    return;
  }
  const prev = inp.dataset.stsaved ? (barSetPhone10(inp.dataset.stsaved) || inp.dataset.stsaved) : "";
  if (phone === prev) { inp.value = phone; return; }
  const body = { action: "terms_fields", partner_id: id };
  if (kind === "wa") body.whatsapp = phone;
  else body.kaspi_phone = phone;
  const res = await callEdge("settlements", body);
  if (!res || res.error || res.success === false) {
    inp.value = inp.dataset.stsaved || "";
    if (kind === "wa") barSetWa[id] = inp.value;
    else barSetKaspi[id] = inp.value;
    if (typeof toast === "function") toast((res && (res.error || res.message)) || "Номер не записался");
    return;
  }
  const saved = kind === "wa" ? (res.whatsapp || phone) : (res.kaspi_phone || phone);
  inp.value = saved;
  inp.dataset.stsaved = saved;
  if (kind === "wa") barSetWa[id] = saved;
  else barSetKaspi[id] = saved;
  if (barSetCache) {
    barSetCache.terms = barSetCache.terms || {};
    const row = barSetCache.terms[id] || (barSetCache.terms[id] = {});
    if (kind === "wa") row.whatsapp = saved;
    else row.kaspi_phone = saved;
  }
  if (typeof toast === "function") toast(kind === "wa" ? "WhatsApp записан" : "Номер для счёта записан");
}
async function barSetOpenPartner(id) {
  if (!id) return;
  if (typeof S !== "undefined" && !((S.partners || []).some((p) => p.id === id)) && typeof sb !== "undefined" && sb) {
    try {
      const res = await sb.from("partners").select("*").eq("id", id).maybeSingle();
      if (res && res.data) {
        S.partners = S.partners || [];
        S.partners.push(res.data);
      }
    } catch (e) { /* карточка откроется, если партнёр уже есть в справочнике */ }
  }
  if (typeof settlementsOpenPartner === "function") settlementsOpenPartner(id);
  else if (typeof partnerModal === "function") partnerModal(id);
  else if (typeof toast === "function") toast("Карточка партнёра не найдена");
}
async function barSetSaveTariffs(orders) {
  const due = (orders || []).filter((o) => o && o.fromCard && o.id && o.amount > 0);
  if (!due.length) return;
  if (typeof sb === "undefined" || !sb) throw new Error("Нет соединения с базой");
  const byAmount = new Map();
  due.forEach((o) => {
    const key = String(o.amount);
    if (!byAmount.has(key)) byAmount.set(key, []);
    byAmount.get(key).push(o.id);
  });
  for (const [amount, ids] of byAmount) {
    for (let i = 0; i < ids.length; i += 80) {
      const chunk = ids.slice(i, i + 80);
      const res = await sb.from("orders").update({ order_sum_orig: Number(amount) }).in("id", chunk).eq("paid_by_sender", true).eq("calc_group", "baraholka");
      if (res.error) throw new Error(res.error.message || "Тариф не записался в заказ");
    }
  }
}
/* В ОДНОМ СЧЁТЕ ВТОРОЙ КАССЫ — НЕ БОЛЬШЕ 80 ЗАКАЗОВ (предел сервера kaspi-pay, действие
   bar_bill). У партнёра с долгом больше восьмидесяти заказов кнопка отвечала «В одном счёте
   от 1 до 80 заказов барахолки», и выставить ему счёт было нельзя вовсе (жалоба владельца
   02.12.2026: 120 заказов). Теперь такой долг CRM делит сама: счета уходят по очереди, по
   80 заказов, последний — остаток. О числе счетов и суммах сказано в подтверждении ДО
   отправки. Встал один из счетов — следующие не уходят, а окно говорит, сколько уже ушло. */
const BAR_BILL_MAX = 80;
function barSetBillParts(open) {
  const parts = [];
  for (let i = 0; i < open.length; i += BAR_BILL_MAX) parts.push(open.slice(i, i + BAR_BILL_MAX));
  return parts;
}
async function barSetIssue(key) {
  if (barSetBusy) return;
  const model = barSetCache || { orders: [], partners: [], invoices: [] };
  const group = barSetGroups(barSetRows(model.orders, model.partners, model.invoices, model.terms)).find((g) => g.key === key);
  if (!group || !group.open.length) { if (typeof toast === "function") toast("Нет заказов для счёта"); return; }
  const input = group.partnerId ? document.querySelector(`[data-barkaspi="${CSS.escape(group.partnerId)}"]`) : null;
  const phone = barSetPhone10(input ? input.value : group.kaspi);
  if (!phone) { if (typeof toast === "function") toast("Номер для счёта: 10 цифр, начинается с 7"); return; }
  const sum = group.open.reduce((s, o) => s + o.amount, 0);
  const parts = barSetBillParts(group.open);
  const partSum = (list) => list.reduce((s, o) => s + o.amount, 0);
  const ask = parts.length === 1
    ? `На номер +7${phone} уйдёт счёт барахолки на ${barSetMoney(sum)} через вторую кассу Kaspi. Продолжить?`
    : `У партнёра ${group.open.length} заказов, а в одном счёте Kaspi помещается не больше ${BAR_BILL_MAX}.\n\n`
      + `На номер +7${phone} уйдёт счетов: ${parts.length}, всего на ${barSetMoney(sum)}:\n`
      + parts.map((list, i) => `  ${i + 1}. ${list.length} зак. — ${barSetMoney(partSum(list))}`).join("\n")
      + `\n\nПартнёр оплачивает каждый счёт отдельно. Продолжить?`;
  if (!confirm(ask)) return;
  barSetBusy = true;
  const done = [];
  let failed = "";
  try {
    await barSetSaveTariffs(group.open);
    for (let i = 0; i < parts.length; i++) {
      if (parts.length > 1 && typeof toast === "function") toast(`Выставляю счёт ${i + 1} из ${parts.length}…`);
      let r = null;
      try { r = await callEdge("kaspi-pay", { action: "bar_bill", order_ids: parts[i].map((o) => o.id), phone }); }
      catch (e) { r = { error: (e && e.message) || "нет связи с кассой" }; }
      const err = (r && (r.error || (r.success === false ? r.error : ""))) || "";
      if (err || !r || !r.ok) { failed = err || "Kaspi не выставил счёт"; break; }
      done.push(r);
    }
  } catch (e) {
    failed = (e && e.message) || "Тариф не записался в заказ";
  } finally {
    barSetBusy = false;
  }
  if (done.length) {
    barSetCache = null;
    renderBarSettlements();
    // Расшифровка в WhatsApp остановлена (BAR_NOTICE_PAUSED): номер только что разблокировали.
  }
  const doneSum = done.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  if (!failed) {
    if (typeof toast === "function") toast(done.length > 1 ? `Выставлено счетов: ${done.length}, на ${barSetMoney(doneSum)}` : `Счёт на ${barSetMoney(doneSum)} выставлен`);
    return;
  }
  if (!done.length || typeof showModal !== "function") { if (typeof toast === "function") toast(failed); return; }
  showModal("Выставлены не все счета", `<div class="hint">Счетов ушло: <b>${done.length} из ${parts.length}</b>, на ${barSetEsc(barSetMoney(doneSum))}. Остальные заказы остались в «К выставлению».</div>
    <p style="margin:12px 0 0"><b>Причина остановки:</b> ${barSetEsc(failed)}</p>
    <p style="margin:12px 0 0;color:var(--muted);font-size:13px">Нажмите «Выставить счёт» у партнёра ещё раз — уйдут только оставшиеся заказы.</p>`, null, { readonly: true });
}
/* РАСШИФРОВКА СЧЁТА В WHATSAPP (01.12.2026). Жалоба владельца: «добавили номер WhatsApp,
   выставили счёт, а отчёт по заказам на номер не ушёл». Не уходил никому: счёт барахолки
   выставляет вторая касса Kaspi (kaspi-pay), а расшифровку по обычным счетам шлёт сервер
   взаиморасчётов — у барахолки этого шага не было вовсе. Теперь после счёта CRM зовёт
   действие bar_notice сервера settlements: тот читает счёт и шлёт партнёру период, сумму
   и список заказов. Номер берёт сервер — WhatsApp из условий партнёра, а если его нет,
   номер, на который ушёл счёт; из браузера номер не передаётся.
   Сервер шлёт одну расшифровку на счёт; повтор — только кнопкой в списке счетов (force).
   Отказ счёт не трогает: он уже выставлен, и об этом сказано в сообщении. */
async function barSetNotice(kaspiId, force) {
  if (BAR_NOTICE_PAUSED) { if (typeof toast === "function") toast("Отправка расшифровки пока остановлена"); return; }
  if (!kaspiId || typeof callEdge !== "function") return;
  const say = (t) => { if (typeof toast === "function") toast(t); };
  let r = null;
  try { r = await callEdge("settlements", { action: "bar_notice", kaspi_id: String(kaspiId), force: force === true }); }
  catch (e) { r = { error: (e && e.message) || "нет связи" }; }
  if (r && r.ok && r.sent) {
    say(`Расшифровка счёта ушла в WhatsApp +7${r.phone}${r.from_terms ? "" : " — номер WhatsApp у партнёра не записан, взят номер счёта"}`);
    return;
  }
  if (r && r.ok && r.skipped) { say("Расшифровка не отправлена: " + r.skipped); return; }
  const why = (r && r.error) || "сервер не ответил";
  if (typeof showModal === "function") {
    showModal("Расшифровка в WhatsApp не ушла", `<div class="hint">Счёт в Kaspi <b>выставлен</b>, но список заказов партнёру в WhatsApp не отправлен.</div>
      <p style="margin:12px 0 0"><b>Причина:</b> ${barSetEsc(why)}</p>
      <p style="margin:12px 0 0;color:var(--muted);font-size:13px">Отправить ещё раз можно кнопкой «📨 Расшифровка» в списке «Удалённые счета Kaspi Pay» внизу раздела.</p>`, null, { readonly: true });
  } else say("Расшифровка в WhatsApp не ушла: " + why);
}
async function barSetCancel(kaspiId) {
  if (barSetBusy || !kaspiId) return;
  if (!confirm("Отменить неоплаченный счёт барахолки?")) return;
  barSetBusy = true;
  try {
    /* 04.12.2026. Отмену делает сервер взаиморасчётов (bar_cancel), а не kaspi-pay: тот счёт старше
       суток отменить не мог — Kaspi его уже не знает и отвечает отказом. Сервер сначала спрашивает
       у Kaspi состояние: оплачен — отмечает оплату; действует — отменяет в Kaspi; счёта там уже
       нет — закрывает у нас, и заказы снова «к выставлению». */
    const r = await callEdge("settlements", { action: "bar_cancel", kaspi_id: kaspiId });
    const err = (r && r.error) || "";
    if (err || !r || !r.ok) {
      const why = err || "Сервер взаиморасчётов не ответил";
      if (typeof showModal === "function") showModal("Счёт не отменён", `<p style="margin:0">${barSetEsc(why)}</p>`, null, { readonly: true });
      else if (typeof toast === "function") toast(why, 6000);
      return;
    }
    if (typeof toast === "function") {
      toast(r.paid ? "Счёт уже оплачен в Kaspi — оплата отмечена, отмена не нужна"
        : r.expired ? "Счёт закрыт: в Kaspi он истёк. Заказы снова к выставлению"
        : "Счёт отменён", 5000);
    }
    barSetCache = null;
    renderBarSettlements();
  } finally {
    barSetBusy = false;
  }
}
function barSetOnScreen() {
  return typeof S !== "undefined" && (S.tab === "barsettlements" || (S.tab === "settlements" && typeof settlementsPane !== "undefined" && settlementsPane === "bar"));
}
function barSetBind(root) {
  if (typeof stBindModuleTabs === "function") stBindModuleTabs(root);
  root.querySelectorAll("[data-stscope]").forEach((el) => {
    const run = () => barSetFindInput(el);
    if (el.tagName === "SELECT" || el.type === "date") el.onchange = run;
    else el.oninput = run;
  });
  root.querySelectorAll("[data-stdayjump]").forEach((btn) => {
    btn.onclick = () => {
      if (typeof stFindBag !== "function") return;
      const bag = stFindBag(btn.dataset.stscope || "barset");
      const key = btn.dataset.stkey || "";
      bag[key + "_from"] = btn.dataset.stdayjump || "";
      bag[key + "_to"] = btn.dataset.stdayjump || "";
      barSetPaint();
    };
  });
  root.querySelectorAll("[data-stsort]").forEach((th) => {
    th.onclick = () => {
      const scope = th.dataset.stsort || "";
      if (scope.indexOf("barset") !== 0) return;
      barSetSort(scope, th.dataset.stcol);
    };
  });
  root.querySelectorAll("[data-barkaspi],[data-barwa]").forEach((el) => {
    el.onclick = (e) => e.stopPropagation();
    el.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } };
    el.oninput = () => {
      const id = el.dataset.barkaspi || el.dataset.barwa;
      if (!id) return;
      if (el.dataset.barkaspi) barSetKaspi[id] = el.value;
      else barSetWa[id] = el.value;
    };
    el.onchange = () => barSetSaveField(el, el.dataset.barwa ? "wa" : "kaspi");
  });
  root.querySelectorAll("[data-barpartner]").forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); barSetOpenPartner(btn.dataset.barpartner); };
  });
  root.querySelectorAll("[data-stwachat]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const cell = btn.closest("td");
      const inp = cell && cell.querySelector("[data-barwa]");
      if (typeof stOpenWaChat === "function") stOpenWaChat(inp ? inp.value : btn.dataset.stwachat);
    };
  });
  root.querySelectorAll("[data-bargroup]").forEach((tr) => {
    tr.onclick = (e) => {
      if (e.target.closest("button,input,a,select")) return;
      const key = tr.dataset.bargroup;
      if (barSetOpen.has(key)) barSetOpen.delete(key);
      else barSetOpen.add(key);
      barSetPaint();
    };
  });
  root.querySelectorAll("[data-barissue]").forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); barSetIssue(btn.dataset.barissue); };
  });
  root.querySelectorAll("[data-barnotice]").forEach((btn) => {
    btn.onclick = async (e) => {
      e.stopPropagation();
      if (!confirm("Отправить партнёру в WhatsApp расшифровку этого счёта — список заказов с суммами?\n\nЕсли она уже уходила, партнёр получит её второй раз.")) return;
      btn.disabled = true;
      try { await barSetNotice(btn.dataset.barnotice, true); } finally { btn.disabled = false; }
    };
  });
  root.querySelectorAll("[data-barcancel]").forEach((btn) => {
    btn.onclick = (e) => { e.stopPropagation(); barSetCancel(btn.dataset.barcancel); };
  });
  root.querySelectorAll("[data-barfix]").forEach((btn) => {
    btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); barSetFixAmount({ id: btn.dataset.barfix }); };
  });
  root.querySelectorAll("[data-barfixgroup]").forEach((btn) => {
    btn.onclick = (e) => { e.preventDefault(); e.stopPropagation(); barSetFixAmount({ group: btn.dataset.barfixgroup }); };
  });
  root.querySelectorAll("[data-barorder]").forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.barorder;
      if (typeof settlementsOpenOrder === "function") settlementsOpenOrder(id);
      else if (typeof orderModal === "function") orderModal(id);
      else if (typeof toast === "function") toast("Карточка заказа недоступна");
    };
  });
  root.querySelectorAll('input[type="date"][data-bar]').forEach((el) => {
    el.onchange = () => {
      if (el.dataset.bar === "from") barSetFrom = el.value;
      if (el.dataset.bar === "to") barSetTo = el.value;
      if (barSetFrom && barSetTo && barSetFrom > barSetTo) {
        const swap = barSetFrom;
        barSetFrom = barSetTo;
        barSetTo = swap;
      }
      barSetCache = null;
      renderBarSettlements();
    };
  });
  root.querySelectorAll("[data-barjump]").forEach((btn) => { btn.onclick = () => barSetJump(btn.dataset.barjump); });
  root.querySelectorAll("[data-streset]").forEach((b) => b.onclick = () => {
    if (typeof stClearFind === "function") stClearFind(b.dataset.streset || "barset");
    barSetPaint();
  });
  root.querySelectorAll("[data-barview]").forEach((btn) => {
    btn.onclick = () => {
      const next = btn.dataset.barview || "all";
      barSetView = barSetView === next && next !== "all" && !btn.closest(".st2-tabs") ? "all" : next;
      barSetPaint();
    };
  });
  const docs = root.querySelector("#barSetDocs");
  if (docs) docs.ontoggle = () => { barSetDocsOpen = docs.open; };
  const reset = root.querySelector("#barSetReset");
  if (reset) reset.onclick = () => {
    if (typeof stClearFind === "function") stClearFind("barset");
    barSetView = "all";
    const today = typeof localToday === "function" ? localToday() : new Date().toISOString().slice(0, 10);
    if (barSetFrom === barSetMonthStart(today) && barSetTo === today) barSetPaint();
    else barSetJump("month");
  };
  const excel = root.querySelector("#barSetExcel");
  if (excel) excel.onclick = () => barSetRegistry();
  const reload = root.querySelector("#barSetReload");
  if (reload) reload.onclick = () => { barSetCache = null; renderBarSettlements(); };
}

async function renderBarSettlements() {
  const main = $("main");
  if (!main) return;
  if (typeof S !== "undefined" && S.tab && S.tab !== "settlements" && S.tab !== "barsettlements") return;
  if (typeof S !== "undefined" && S.tab === "settlements" && typeof settlementsPane !== "undefined" && settlementsPane !== "bar") return;
  const allowed = typeof stBarAllowed === "function"
    ? stBarAllowed()
    : (typeof canMod !== "function" || (canMod("baraholka") && canMod("settlements")) || (typeof isAdmin === "function" && isAdmin()));
  if (!allowed) {
    main.innerHTML = '<div class="empty"><div class="big">Нет доступа к взаиморасчётам барахолки</div></div>';
    return;
  }
  barSetInitPeriod();
  let gen = ++barSetGen;
  const cached = barSetCache && barSetCache.from === barSetFrom && barSetCache.to === barSetTo;
  if (!cached) {
    main.innerHTML = '<div class="empty"><div class="big">Загружаем взаиморасчёты барахолки…</div></div>';
    // Страница перерисовывается на каждое изменение заказов (Realtime), то есть раз в
    // несколько секунд. Раньше каждая перерисовка начинала загрузку заново, а прежнюю
    // выбрасывала: список открывался, только когда выпадала тихая минута. Теперь идущая
    // загрузка того же периода доводится до конца и рисует список сама.
    const from = barSetFrom, to = barSetTo, key = from + "|" + to;
    if (barSetLoadKey === key) return;
    barSetLoadKey = key;
    let cache;
    try {
      const [orders, partners, cashier] = await Promise.all([barSetFetch(from, to), barSetPartners(), barSetCashier()]);
      const [invoices, terms] = await Promise.all([barSetInvoices(orders), barSetTerms(barSetPartnerIds(orders, partners))]);
      cache = { from, to, orders, partners, invoices, terms, kassa: barSetKassaName(cashier), error: "" };
    } catch (e) {
      cache = { from, to, orders: [], partners: [], invoices: [], terms: {}, kassa: "Второй кассир", error: (e && e.message) || "Список не загрузился" };
    }
    if (barSetLoadKey === key) barSetLoadKey = "";
    if (from !== barSetFrom || to !== barSetTo) return;   // период сменили, пока грузилось
    barSetCache = cache;
    gen = ++barSetGen;
  }
  if (!barSetOnScreen()) return;
  barSetPaint();
  const ids = ((barSetCache && barSetCache.orders) || []).map((o) => o.id).filter(Boolean);
  if (!ids.length || typeof callEdge !== "function") return;
  const synced = await callEdge("kaspi-pay", { action: "bar_sync", order_ids: ids.slice(0, 200) });
  if (gen !== barSetGen || !barSetOnScreen()) return;
  if (!synced || !synced.ok || !synced.checked) return;
  try {
    const invoices = await barSetInvoices(barSetCache && barSetCache.orders);
    if (gen !== barSetGen || !barSetCache) return;
    barSetCache.invoices = invoices;
    barSetPaint();
  } catch (e) { /* на экране остаётся уже показанный список */ }
}
