/* ================= РАССЫЛКА WhatsApp ПО ЗАКАЗАМ (19.10.2026) =================
   Просьба владельца: «рассылка ватсап сейчас в KET, может сами её к нам подключим».
   Шлём получателям два вида уведомлений — «трек и как забрать» по почтовым и
   «когда привезёт курьер» по курьерским, — кнопкой по заказам, отмеченным галочками.

   ПОЧЕМУ ТОЛЬКО ШАБЛОНЫ, А НЕ СВОБОДНЫЙ ТЕКСТ. WhatsApp разрешает произвольное
   сообщение только тому, кто написал нам сам за последние 24 часа (иначе Meta
   отвечает 131047 — «окно закрыто»). Получатель посылки нам не пишет никогда,
   поэтому любое наше уведомление — это шаблон, заранее одобренный Meta: текст
   фиксирован, меняются лишь подстановки {{1}}, {{2}}…

   ПОЭТОМУ ЖЕ ШАБЛОНЫ НЕ ЗАШИТЫ В КОД, А ЧИТАЮТСЯ ИЗ KELESU. Их правят и заводят в
   Meta Business Suite, и список в коде разошёлся бы с действительностью на первой же
   правке. Разметка параметров строится по ответу Kelesu: сколько в шаблоне {{N}} —
   столько строк и будет.

   КЛЮЧ ЛЕЖИТ В СЕКРЕТЕ Edge Function `kelesu-waba`, а не здесь: репозиторий
   публичный (раздел 9a), а по ключу Kelesu можно рассылать от нашего имени. */

const WA_CHUNK = 50;        // заказов за один вызов функции: дальше упираемся в её время
// В ОЧЕРЕДЬ кладём крупнее: это обычная запись без пауз, и 1594 строки встают за секунды.
// Ограничивает только размер запроса — у каждой строки внутри лежат подстановки шаблона.
const WA_QUEUE_CHUNK = 500;
let waTemplates = null;     // список шаблонов канала Jyldam; грузится раз за сеанс
let waTemplatesCpa = null;  // шаблоны канала QP Express (Fullfilment) — у него свой номер
let waCfgCh = 'main';       // «Настройки → Рассылка»: какой номер настраиваем
/* КАНАЛ ПО РАЗДЕЛУ (16.12.2026, слово владельца: «с Jyldam фулфилмент уходить не должен,
   это обязательно»). У Fullfilment свой номер WhatsApp — QP Express, в Kelesu отдельный
   канал со своими шаблонами. Привязка кнопки для него — строка wa_buttons «<кнопка>_cpa»;
   её нет — рассылка Fullfilment не уходит вовсе, к шаблону Jyldam она не откатывается.
   Канал выбирает сервер (kelesu-waba, chFor) по разделу строки — браузер его не задаёт. */
const waIsCpa = sec => sec === 'cpa';
const waCfgKeyFor = (key, sec) => waIsCpa(sec) ? key + '_cpa' : key;
let waSpecCache = {};       // подсказки по шаблону: что значит каждый {{N}}

/* Поля заказа, которые можно подставить в параметр шаблона. Берём их теми же
   функциями, что и остальная CRM (`orderSum`, `courierCityName`), — иначе в
   сообщении клиенту стояло бы одно число, а в гриде другое. */
const WA_FIELDS = [
  ['client',  'ФИО получателя',        o => o.client || ''],
  ['code',    'Номер заказа',          o => o.code || ''],
  ['track',   'Трек-номер',            o => o.track || ''],
  ['index',   'Индекс',                o => o.index || ''],
  ['city',    'Город назначения',      o => waCityOf(o)],
  ['address', 'Адрес получателя',      o => o.address || ''],
  ['sum',     'Сумма к оплате',        o => { const s = orderSum(o); return s ? String(Math.round(s)) : ''; }],
  ['deliver', 'Дата доставки',         o => o.deliver_date ? fmtDate(o.deliver_date) : ''],
  ['courier', 'Курьер — имя',          o => waCourier(o).fio],
  ['cphone',  'Курьер — телефон',      o => waCourier(o).phone],
  ['sender',  'Отправитель (партнёр)', o => (typeof orderPartnerLabel === 'function' ? orderPartnerLabel(o) : (o.sender || ''))],
];
const waFieldFn = key => (WA_FIELDS.find(f => f[0] === key) || [,, () => ''])[2];

/* ЧТО ПОДСТАВИТЬ В {{N}} — УГАДЫВАЕМ ПО ТЕКСТУ ВОКРУГ ПОДСТАНОВКИ. Шаблон пишет
   человек, и слово рядом почти всегда называет само поле: «Трек-номер: {{2}}»,
   «по индексу {{3}}», «Телефон курьера: {{4}}». Без этого пять выпадающих списков
   приходится выставлять руками на каждую рассылку, а ошибка в них уходит клиенту.

   Берём ближайшее совпадение, а не первое по списку: в «{{1}}, здравствуйте! Курьер
   привезёт…» есть и «здравствуйте», и «курьер», и по порядку в списке победил бы
   курьер — то есть в приветствие подставилось бы его имя.

   Это ДОГАДКА, и она не обязана быть верной: ровно поэтому под таблицей стоит
   предпросмотр по первому заказу — ошибку видно глазами до отправки. */
const WA_GUESS = [
  [/трек|шпи|tracker|track|бақылау/i, 'track'], // tracker — подстановка внутри ссылки «#tracker/{{N}}»
  [/индекс/i,                        'index'],
  [/город/i,                         'city'],
  [/адрес/i,                         'address'],
  [/телефон курьера|курьер[а-я]*[ :\u2014-]*\+?\d|номер курьера/i, 'cphone'],
  [/курьер/i,                        'courier'],
  [/сумм|оплат|₸|тенге|стоимост/i,   'sum'],
  [/дат|привез|числа|срок/i,         'deliver'], // без «доставк»: «Адрес доставки» — это адрес
  [/здравствуйте|добрый|уважаем|фио|получател|\bимя\b|сәлеметсіз|қайырлы|құрметті|клиент/i, 'client'],
  [/заказ|№/i,                       'code'],   // без «номер»: «Трек-номер» иначе уходит сюда
  [/отправител|магазин|партн/i,      'sender'],
];
// Текст вокруг {{N}} (или [[N]] — в таком виде его отдаёт Kelesu в `spec`).
function waCtx(text, n){
  const t = String(text || '');
  const i = t.search(new RegExp('[\\[{]{2}' + n + '[\\]}]{2}'));
  return i < 0 ? '' : t.slice(Math.max(0, i - 34), i + 40);
}
function waGuessField(ctx, n){
  const t = String(ctx || '');
  const mark = new RegExp('[\\[{]{2}' + Number(n) + '[\\]}]{2}');
  const i = t.search(mark);
  const left  = i < 0 ? '' : t.slice(Math.max(0, i - 30), i);
  const right = i < 0 ? t : t.slice(i).replace(mark, '').slice(0, 30);
  // Слева смотрим ВСЕГДА и только потом справа: поле называют перед подстановкой
  // («Адрес доставки: {{3}}»), а справа уже начинается следующая фраза — по ней
  // в адрес подставлялась дата из соседнего предложения.
  const nearest = (txt, fromRight) => {
    let best = null, bestD = 1e9;
    WA_GUESS.forEach(([re, key]) => {
      const m = txt.match(re); if (!m) return;
      const d = fromRight ? (txt.length - (m.index + m[0].length)) : m.index;
      if (d < bestD) { bestD = d; best = key; }
    });
    return best;
  };
  return nearest(left, true) || nearest(right, false) || (Number(n) === 1 ? 'client' : 'code');
}

function waCityOf(o){
  if (o && o._city != null) return o._city;   // заказ CPA: город приходит текстом
  if (typeof isCourierDelivery === 'function' && isCourierDelivery(o.delivery_id))
    return o.courier_city_id ? courierCityName(o.courier_city_id) : '';
  return o.city_id ? cityName(o.city_id) : '';
}
function waCourier(o){
  const c = (S.order_couriers || []).find(x => x.id === o.order_courier_id);
  return { fio: (c && c.fio) || '', phone: (c && c.phone) || '' };
}

/* Номер в том виде, в каком его ждёт Meta: 11 цифр, без плюса. Те же правила, что при
   загрузке реестра, — иначе один клиент оказался бы в двух видах. Пусто = слать некуда. */
function waPhone(v){
  let d = String(v == null ? '' : v).replace(/\D+/g, '');
  if (d.length === 10) d = '7' + d;
  if (d.length === 11 && d[0] === '8') d = '7' + d.slice(1);
  return (d.length === 11 && d[0] === '7') ? d : '';
}

/* ЗНАЧЕНИЕ ПАРАМЕТРА ЧИСТИМ ОБЯЗАТЕЛЬНО. Meta отклоняет параметр с переводом строки,
   табуляцией и с четырьмя пробелами подряд — а адреса у нас приходят из чужих реестров
   ровно такими. Отказ приходит на КАЖДОЕ сообщение, то есть рассылка молча ложится
   целиком, и видно это только в журнале. */
function waParam(v){
  const s = String(v == null ? '' : v).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  // Пустой параметр Meta тоже не принимает. Прочерк честнее: сразу видно, что в заказе
  // поля не было, а не что сообщение «просто не дошло».
  return s || '—';
}

/* ---------- кнопка в строке фильтров ---------- */
// Счётчик живёт ВНЕ таблицы и о галочках сам не знает: его дёргает updateKetAllChk,
// как и кнопку удаления. Любой новый путь, меняющий ketSelected без перерисовки,
// обязан позвать и эту функцию (раздел 8e).
function updateWaSelBtn(n){
  if (n == null) n = (typeof ketSelCount === 'function') ? ketSelCount() : ketSelected.size;
  // Пунктов в меню столько, сколько строк в WA_BUTTONS, — подписываем каждый по его ключу.
  document.querySelectorAll('[data-wabtn]').forEach(b => {
    const label = (typeof waBtnLabel === 'function') ? waBtnLabel(b.dataset.wabtn) : b.textContent;
    b.textContent = n ? `${label} (${n})` : label;
    b.disabled = !n;
  });
}

async function waSendFromSelection(){
  const list = ketSelRows();
  if (!list.length) { toast('Сначала отметьте заказы галочками'); return; }
  await waSendModal(list);
}

/* ---------- список шаблонов ---------- */
async function waLoadTemplates(force, sec){
  const cpa = waIsCpa(sec);
  const have = cpa ? waTemplatesCpa : waTemplates;
  if (have && !force) return have;
  const r = await callEdge('kelesu-waba', cpa ? { action: 'templates', section: 'cpa' } : { action: 'templates' });
  if (!r || r.error) { if (cpa) waTemplatesCpa = null; else waTemplates = null; return { error: (r && r.error) || 'не удалось получить список шаблонов' }; }
  const list = r.templates || [];
  list._key = r.key || ''; list._channel = r.channel || '';
  if (cpa) waTemplatesCpa = list; else waTemplates = list;
  return list;
}
async function waLoadSpec(name, sec){
  const ck = (waIsCpa(sec) ? 'cpa:' : '') + name;
  if (waSpecCache[ck]) return waSpecCache[ck];
  const r = await callEdge('kelesu-waba', waIsCpa(sec) ? { action: 'spec', name, section: 'cpa' } : { action: 'spec', name });
  waSpecCache[ck] = (r && r.spec) ? r.spec : null;
  return waSpecCache[ck];
}

/* ---------- окно рассылки ---------- */
async function waSendModal(orders){
  const ov = showModal('Рассылка WhatsApp', '<div class="hint">Загружаем шаблоны…</div>', null,
    { wide: true, readonly: true, closeLabel: 'Закрыть' });
  const box = ov.querySelector('.modal-body');
  const tpls = await waLoadTemplates();
  if (!tpls || tpls.error) {
    box.innerHTML = `<div class="hint" style="color:var(--rust)">${esc((tpls && tpls.error) || 'ошибка')}</div>
      <p class="hint">Проверьте, что выложена функция <b>kelesu-waba</b> и заданы секреты
      <b>KELESU_API_KEY</b> и <b>KELESU_CHANNEL_ID</b>.</p>`;
    return;
  }
  const approved = tpls.filter(t => t.status === 'APPROVED');
  if (!approved.length) {
    box.innerHTML = `<div class="empty"><div class="big">Нет одобренных шаблонов</div>
      <p>В канале ${esc(String(tpls.length))} шаблон(ов), но ни один не со статусом APPROVED.
      Отправить можно только одобренный Meta — заведите шаблон в Meta Business Suite и дождитесь модерации.</p></div>`;
    return;
  }

  // Получателей считаем сразу: заказ без телефона отправить нельзя, и человек должен
  // увидеть это ДО отправки, а не в отчёте «не ушло 12 из 40».
  const rows = orders.map(o => ({ o, phone: waPhone(o.phone) }));
  const ok = rows.filter(r => r.phone), bad = rows.filter(r => !r.phone);

  const fieldOpts = sel => WA_FIELDS.map(f =>
    `<option value="${f[0]}" ${sel === f[0] ? 'selected' : ''}>${esc(f[1])}</option>`).join('');

  box.innerHTML = `
    <div class="field">
      <label>Шаблон <small class="cell-time">только одобренные Meta</small></label>
      <select id="waTpl">${approved.map(t =>
        `<option value="${esc(t.name)}">${esc(t.name)}${t.language ? ' · ' + esc(t.language) : ''}</option>`).join('')}</select>
    </div>
    <div id="waTplBox"></div>
    <div class="panel" style="margin-top:10px">
      <h3 style="margin:0 0 6px">Кому уйдёт</h3>
      <div class="hint">Отмечено заказов: <b>${rows.length}</b> · отправим <b>${ok.length}</b>${
        bad.length ? ` · <span style="color:var(--rust)">без телефона: ${bad.length}</span>` : ''}</div>
      ${bad.length ? `<div class="hint" style="color:var(--rust)">Без номера не отправить:
        ${bad.slice(0, 12).map(r => esc(r.o.code || '—')).join(', ')}${bad.length > 12 ? ' и ещё ' + (bad.length - 12) : ''}</div>` : ''}
      <div id="waPrev" class="hint" style="margin-top:8px"></div>
    </div>
    <div style="display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap">
      <button class="btn primary" id="waGo" ${ok.length ? '' : 'disabled'}>Отправить ${ok.length}</button>
      <span id="waProg" class="hint"></span>
    </div>`;

  const drawTpl = async () => {
    const name = $('waTpl').value;
    const t = approved.find(x => x.name === name);
    const spec = await waLoadSpec(name);
    const ctx = (spec && spec.body && spec.body.placeholders) || [];
    // Контекст берём из `spec`, а если его нет — выкраиваем из самого текста шаблона:
    // одного без другого достаточно, и подсказка не должна пропадать из-за того, что
    // отдельный запрос за `spec` не прошёл.
    const ctxOf = n => {
      const c = ctx.find(p => Number(p.index) === n);
      return (c && c.context) ? String(c.context) : waCtx(t.body_text, n);
    };
    const hint = n => { const c = ctxOf(n); return c ? `<small class="cell-time">${esc(c)}</small>` : ''; };
    const n = t.body_params;
    const media = ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(t.header_format);
    $('waTplBox').innerHTML = `
      <div class="panel" style="margin:8px 0">
        <div class="hint" style="white-space:pre-wrap">${esc(t.body_text || '(в шаблоне нет текста)')}</div>
        ${t.footer_text ? `<div class="hint" style="opacity:.7">${esc(t.footer_text)}</div>` : ''}
      </div>
      ${media ? `<div class="field"><label>Картинка/файл в шапке шаблона — прямая ссылка</label>
        <input id="waHead" placeholder="https://…" ${t.header_format === 'DOCUMENT' ? '' : ''}>
        <div class="hint">У этого шаблона шапка типа ${esc(t.header_format)} — без ссылки Meta вернёт ошибку 132000.</div></div>` : ''}
      ${t.header_format === 'TEXT' && t.header_params ? `<div class="field"><label>Текст в шапке шаблона</label>
        <select class="wa-map" data-wa="h1">${fieldOpts(waGuessField(waCtx(t.header_text, 1), 1))}</select></div>` : ''}
      ${n ? `<table class="resp-table"><thead><tr><th>Параметр</th><th>Что подставить</th></tr></thead><tbody>${
        Array.from({ length: n }, (_, i) => i + 1).map(k => `<tr class="open">
          <td data-label="Параметр"><b>{{${k}}}</b> ${hint(k)}</td>
          <td data-label="Что подставить"><select class="wa-map" data-wa="${k}">${
            fieldOpts(waGuessField(ctxOf(k), k))}</select></td>
        </tr>`).join('')}</tbody></table>`
        : '<div class="hint">У шаблона нет подстановок — уйдёт как есть.</div>'}`;
    ov.querySelectorAll('.wa-map').forEach(s => s.onchange = drawPrev);
    drawPrev();
  };

  // Предпросмотр по ПЕРВОМУ заказу: текст клиенту нельзя увидеть иначе никак, а ошибка
  // в подстановке («город» вместо «трека») заметна только глазами.
  const drawPrev = () => {
    const t = approved.find(x => x.name === $('waTpl').value);
    const first = ok[0] && ok[0].o;
    if (!t || !first) { $('waPrev').innerHTML = ''; return; }
    let text = t.body_text || '';
    const empties = [];
    ov.querySelectorAll('.wa-map').forEach(s => {
      const k = s.dataset.wa; if (k === 'h1') return;
      const v = waParam(waFieldFn(s.value)(first));
      if (v === '—') empties.push(s.options[s.selectedIndex].text);
      text = text.split('{{' + k + '}}').join(v);
    });
    $('waPrev').innerHTML = `<b>Как увидит ${esc(first.client || first.code || 'клиент')}:</b>
      <div style="white-space:pre-wrap;margin-top:4px">${esc(text)}</div>
      ${empties.length ? `<div style="color:var(--rust);margin-top:4px">В этом заказе пусто: ${esc(empties.join(', '))}
        — уйдёт прочерк. Проверьте, тот ли шаблон.</div>` : ''}`;
  };

  $('waTpl').onchange = drawTpl;
  await drawTpl();

  $('waGo').onclick = async () => {
    const t = approved.find(x => x.name === $('waTpl').value);
    const head = $('waHead') ? $('waHead').value.trim() : '';
    const media = ['IMAGE', 'VIDEO', 'DOCUMENT'].includes(t.header_format);
    if (media && !/^https?:\/\//i.test(head)) { toast('У шаблона шапка с файлом — нужна прямая ссылка'); return; }
    // Отправка клиентам — действие наружу, необратимое и ПЛАТНОЕ: Meta берёт за каждое
    // шаблонное сообщение. На большой пачке это уже деньги, а отметить «все» в гриде —
    // одно движение (у владельца в списке Барахолки их полторы тысячи), поэтому на
    // большой рассылке говорим об этом прямо в подтверждении.
    const many = ok.length >= 50;
    if (!confirm(`Отправить «${t.name}» ${ok.length} получателям?\n\n`
      + `Сообщение уйдёт клиентам сразу, отозвать его нельзя.\n`
      + (many ? `\nЭто ${ok.length} ПЛАТНЫХ сообщений: Meta берёт за каждое шаблонное.\n`
                + `Проверьте, что отмечены именно те заказы.\n` : ''))) return;

    const maps = [...ov.querySelectorAll('.wa-map')].map(s => ({ k: s.dataset.wa, f: s.value }));
    const build = o => {
      const comps = [];
      if (media) comps.push({ type: 'header', parameters: [{ type: t.header_format.toLowerCase(),
        [t.header_format.toLowerCase()]: t.header_format === 'DOCUMENT' ? { link: head, filename: 'Jyldam.pdf' } : { link: head } }] });
      const h = maps.find(m => m.k === 'h1');
      if (h) comps.push({ type: 'header', parameters: [{ type: 'text', text: waParam(waFieldFn(h.f)(o)) }] });
      const bodyParams = maps.filter(m => m.k !== 'h1')
        .sort((a, b) => Number(a.k) - Number(b.k))
        .map(m => ({ type: 'text', text: waParam(waFieldFn(m.f)(o)) }));
      if (bodyParams.length) comps.push({ type: 'body', parameters: bodyParams });
      return comps;
    };

    const btn = $('waGo'); btn.disabled = true;
    const all = [];
    // Шлём пачками: у функции есть предел по времени, а между сообщениями стоит пауза
    // (лимит Kelesu — 100 запросов в минуту на ключ). Заодно виден ход рассылки.
    for (let i = 0; i < ok.length; i += WA_CHUNK) {
      const part = ok.slice(i, i + WA_CHUNK);
      $('waProg').textContent = `Отправляю: ${i + 1}–${Math.min(i + part.length, ok.length)} из ${ok.length}…`;
      const r = await callEdge('kelesu-waba', {
        action: 'send', template: t.name,
        items: part.map(x => ({ order_id: x.o.id, code: x.o.code, phone: x.phone, components: build(x.o) })),
      });
      if (!r || r.error) { all.push({ code: '', ok: false, error: (r && r.error) || 'ошибка вызова' }); break; }
      all.push(...(r.results || []));
      if (r.logError) console.warn('wa_sends', r.logError);
    }
    btn.disabled = false; $('waProg').textContent = '';
    ov.remove(); syncModalOpenClass();
    waResultModal(all, bad);
  };
}

/* ---------- что ушло, а что нет ---------- */
// Перечень группируем ПО ПРИЧИНЕ, как в загрузке реестра: «не ушло 12» без объяснения
// невозможно ни исправить, ни объяснить партнёру.
function waResultModal(results, noPhone){
  const sent = results.filter(r => r.ok);
  const fail = results.filter(r => !r.ok);
  const byErr = {};
  fail.forEach(r => { const k = r.error || 'без объяснения'; (byErr[k] = byErr[k] || []).push(r.code || '—'); });
  const plain = [
    `Отправлено: ${sent.length}`,
    fail.length ? `Не ушло: ${fail.length}` : '',
    ...Object.entries(byErr).map(([k, v]) => `• ${k}: ${v.join(', ')}`),
    (noPhone && noPhone.length) ? `• без телефона: ${noPhone.map(r => r.o.code || '—').join(', ')}` : '',
  ].filter(Boolean).join('\n');

  showInfo('Рассылка WhatsApp', `
    <div class="stats stats-2">
      <div class="stat"><div class="k">Отправлено</div><div class="v">${sent.length}</div></div>
      <div class="stat"><div class="k">Не ушло</div><div class="v">${fail.length + ((noPhone || []).length)}</div></div>
    </div>
    ${Object.keys(byErr).length ? `<div class="panel" style="margin-top:10px"><h3 style="margin:0 0 6px">Почему не ушло</h3>
      ${Object.entries(byErr).map(([k, v]) => `<div class="hint"><b>${esc(k)}</b><br>${esc(v.join(', '))}</div>`).join('')}
      <div class="hint" style="opacity:.75;margin-top:6px">132000 — не совпало число параметров шаблона ·
        131047 — окно 24 часа закрыто, нужен шаблон · 429 — упёрлись в лимит, повторите позже</div></div>` : ''}
    ${(noPhone && noPhone.length) ? `<div class="panel" style="margin-top:10px"><h3 style="margin:0 0 6px">Без телефона</h3>
      <div class="hint">${esc(noPhone.map(r => r.o.code || '—').join(', '))}</div></div>` : ''}
    <button class="btn sm ghost" id="waCopy" style="margin-top:10px">📋 Скопировать список</button>`,
    { wide: true });
  const c = $('waCopy');
  if (c) c.onclick = () => { copyText(plain); toast('Список скопирован'); };
}

/* ================= КНОПКА «WhatsApp ОПОВЕЩЕНИЕ»: БЕЗ ОКНА (19.10.2026) =================
   Просьба владельца: «при нажатии кнопки ватсап-оповещение надо, чтобы вот так было на
   автомате — это окно можно не открывать, просто пусть всплывает „отправить 1 смс? да или
   отмена"; шаблон закрепить; выборку шаблона, какой отправлять по какой кнопке, перемести
   в настройки».

   ПОЭТОМУ ЗДЕСЬ ДВА РАЗНЫХ ПУТИ, И ПУТАТЬ ИХ НЕ НАДО:
     • `waSendModal` — окно с выбором шаблона и предпросмотром. Осталось: им настраивают и
       им же шлют что-то разовое;
     • `waNotifySelection` — кнопка в гриде. Ничего не спрашивает, кроме «отправить N?»:
       шаблон и подстановки взяты из настроек (`wa_buttons`).

   ЗАЧЕМ ВООБЩЕ ПОДТВЕРЖДЕНИЕ, РАЗ ПРОСИЛИ «НА АВТОМАТЕ». Сообщение уходит клиенту сразу,
   отозвать его нечем, и оно платное. Один вопрос «да/отмена» — это и есть просьба владельца
   дословно, он сам его и назвал. */
/* КНОПКИ ЗАДАНЫ СПИСКОМ, А НЕ ПО ОДНОЙ (19.10.2026). Владелец попросил добавить к первой
   ещё «Прибыл заказ» и «Курьерское оповещение» — и так будет дальше: у него пять
   одобренных шаблонов на разные события. Поэтому кнопка — это строка здесь, и всё
   остальное (пункт меню, счётчик, вкладка в настройках, отправка) берётся из неё.
   НОВАЯ КНОПКА = СТРОКА В ЭТОМ СПИСКЕ, больше нигде ничего дописывать не нужно.

   Ключ (`notify`, `arrived`, `courier`) — это ключ строки в таблице `wa_buttons`, и
   МЕНЯТЬ ЕГО НЕЛЬЗЯ: по нему хранится выбранный шаблон. Переименовать подпись можно
   свободно, ключ — нет. */
/* Третий элемент строки — ВИД кнопки: 'order' (по умолчанию) шлёт по сообщению на ЗАКАЗ
   получателю, 'partner' — одно сообщение ПАРТНЁРУ на весь его список за день. Это разные
   адресаты и разные подстановки, поэтому вид задан прямо здесь, а не угадывается по ключу. */
const WA_BUTTONS=[
  ['notify',  '💬 WhatsApp оповещение'],
  ['arrived', '📦 Прибыл заказ'],
  ['courier', '🚚 Курьерское оповещение'],
  ['registry','📋 Реестр партнёра','partner'],
];
const waBtnLabel=key=>((WA_BUTTONS.find(b=>b[0]===key)||[,key])[1]);
const waBtnKind=key=>((WA_BUTTONS.find(b=>b[0]===key)||[])[2]||'order');

/* ЧТОБЫ НЕ ПЕРЕПУТАТЬ РАССЫЛКИ (просьба владельца 22.10.2026): «при выборе статуса
   „Ожидает получателя в пункте выдачи" давай нажать только „Прибыл заказ", а в статусе
   „Получено от отправителя" — только „WhatsApp оповещение"».
   Статус узнаём ПО НАЗВАНИЮ, а не по id: справочник ведут руками, id там свои (тот же
   приём, что в подборе статусов у робота Казпочты).
   Фильтр не выбран или статус не из списка — не ограничиваем: запрещать то, про что
   уговора не было, значит ломать работу на ровном месте. Кнопка-реестр под правило не
   попадает вовсе — она уходит партнёру, а не клиенту, и перепутать её не с чем. */
const WA_STATUS_BTN=[
  [/ожида[а-я]*\s+(получател|вручен)|в\s+пункте\s+выдачи/i, 'arrived'],
  [/получено\s+от\s+отправител/i,                            'notify'],
];
function waBtnKeysForStatus(statusId){
  if(!statusId)return null;
  const st=(S.orderStatuses||[]).find(x=>x.id===statusId);
  const name=String((st&&st.name)||'');
  for(const [re,key] of WA_STATUS_BTN)if(re.test(name))return [key];
  return null;
}
// видно ли кнопку при текущем фильтре статуса
function waBtnAllowed(key,statusId){
  const allow=waBtnKeysForStatus(statusId);
  if(!allow)return true;
  if(waBtnKind(key)!=='order')return true;   // реестр партнёра не ограничиваем
  return allow.includes(key);
}

/* ПОДСТАНОВКИ РЕЕСТРА — ПО ПАРТНЁРУ, А НЕ ПО ЗАКАЗУ. Поля заказа (ФИО, адрес, трек) здесь
   бессмысленны: сообщение одно на весь список. Отсюда свой набор. */
const WA_REG_FIELDS=[
  ['partner', 'Партнёр — название',     g=>g.name||''],
  ['count',   'Сколько заказов',        g=>String(g.orders.length)],
  ['codes',   'Номера заказов списком', g=>waRegList(g.orders.map(o=>o.code))],
  ['tracks',  'Трек-коды списком',      g=>waRegList(g.orders.map(o=>o.track))],
  ['date',    'Дата реестра',           g=>fmtDate(g.date)],
  ['sum',     'Сумма заказов',          g=>{const t=g.orders.reduce((a,o)=>a+(orderSum(o)||0),0);return t?String(Math.round(t)):'';}],
  ['weight',  'Общий вес, кг',          g=>{const t=g.orders.reduce((a,o)=>a+(parseWeight(o.weight)||0),0);return t?fmtWeight(Math.round(t*1000)/1000):'';}],
  // Ссылка на САМ ФАЙЛ реестра: собирается той же книгой, что выгрузка в Барахолке
  // (`barRegistryWorkbook`), кладётся в хранилище и подставляется адресом. Значение
  // появляется ДО сборки подстановок — см. waRegFiles ниже.
  ['xlsx',    'Excel-реестр — ссылка',  g=>g.fileUrl||''],
];
const waRegFieldFn=key=>(WA_REG_FIELDS.find(f=>f[0]===key)||[,,()=>''])[2];
/* ФАЙЛ РЕЕСТРА В ХРАНИЛИЩЕ (21.10.2026). Просьба владельца: «тут надо, чтобы эксель-реестр
   можно было выбрать» — то есть в шаблоне нужен не список номеров, а ссылка на сам файл.
   WhatsApp в параметр шаблона кладёт только текст, поэтому отправляем именно ссылку.
   Файл — ТА ЖЕ книга, что выгружает кнопка «Выгрузить Excel» в Барахолке: иначе партнёр
   получал бы один реестр, а склад выгружал другой.
   Лежит в бакете Supabase Storage (db/47). Бакет публичный: ссылка уходит в WhatsApp, и
   закрытая требовала бы входа — партнёр в CRM не входит. Поэтому в имени файла стоит
   случайный хвост: подобрать чужой реестр перебором нельзя. */
const WA_REG_BUCKET='wa-registries';
const WA_TRANSLIT={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'zh',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',
  н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'c',ч:'ch',ш:'sh',щ:'sch',ъ:'',ы:'y',ь:'',
  э:'e',ю:'yu',я:'ya',ә:'a',ғ:'g',қ:'q',ң:'n',ө:'o',ұ:'u',ү:'u',һ:'h',і:'i'};
function waTranslit(t){
  const out=String(t||'').toLowerCase().split('').map(ch=>WA_TRANSLIT[ch]!==undefined?WA_TRANSLIT[ch]:ch).join('');
  return (out.replace(/[^a-z0-9.-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,40))||'partner';
}
async function waRegFiles(groups){
  if(!window.XLSX)return {error:'Библиотека Excel ещё загружается — попробуйте снова'};
  if(typeof barRegistryWorkbook!=='function')return {error:'Сборка реестра недоступна'};
  const day=localToday();
  for(const g of groups){
    try{
      // БЕЗ ШАПКИ: в ней наши реквизиты — договор, БИН, контрагент, — и партнёру они
      // ни к чему (просьба владельца 22.10.2026). Складская выгрузка шапку сохраняет.
      const wb=barRegistryWorkbook(g.orders,{noHead:true});
      const bytes=XLSX.write(wb,{type:'array',bookType:'biff8'});
      // ИМЯ ФАЙЛА — ЛАТИНИЦЕЙ: кириллица в адресе ссылки превращается в проценты
      // (%D0%98%D0%9F…), и партнёру в WhatsApp прилетает нечитаемая строка.
      const safe=waTranslit(g.name||'partner');
      // ХВОСТ ИМЕНИ — ЕДИНСТВЕННАЯ ЗАЩИТА ФАЙЛА: бакет публичный, и кто знает имя, тот скачает.
      // Поэтому он длинный и из криптостойкого генератора, а не восемь знаков Math.random
      // (тот предсказуем). Правила доступа к самому бакету — db/66, блок 1.
      const rnd=(typeof genPartnerCode==='function')?genPartnerCode(20):Math.random().toString(36).slice(2,12)+Math.random().toString(36).slice(2,12);
      const path=`${day}/${safe}-${rnd}.xls`;
      const up=await sb.storage.from(WA_REG_BUCKET).upload(path,new Blob([bytes],{type:'application/vnd.ms-excel'}),
        {contentType:'application/vnd.ms-excel',upsert:true});
      if(up.error)return {error:(up.error.message||String(up.error))};
      const {data}=sb.storage.from(WA_REG_BUCKET).getPublicUrl(path);
      if(!data||!data.publicUrl)return {error:'не получить ссылку на файл'};
      g.fileUrl=data.publicUrl;
    }catch(e){return {error:String(e&&e.message||e)};}
  }
  waRegCleanup();          // не ждём: уборка старого на отправку влиять не должна
  return {ok:true};
}
/* РЕЕСТРЫ НЕ ЛЕЖАТ ВЕЧНО. В файле ФИО, адреса и телефоны клиентов партнёра, а ссылка на
   него не гаснет сама. Поэтому при каждой рассылке реестров убираем папки старше
   WA_REG_KEEP_DAYS: партнёр открывает реестр в тот же день, через две недели он не нужен.
   Работает только после db/66 (блок 1) — он даёт право на удаление; без него Storage на
   remove отвечает пустым списком, и ничего не происходит. Раз за сеанс, не больше десяти
   папок за раз: это попутная уборка, а не работа. */
const WA_REG_KEEP_DAYS=14;
let _waRegCleaned=false;
async function waRegCleanup(){
  if(_waRegCleaned)return; _waRegCleaned=true;
  try{
    if(typeof localDaysAgo!=='function')return;
    const edge=localDaysAgo(WA_REG_KEEP_DAYS);
    const {data:dirs,error}=await sb.storage.from(WA_REG_BUCKET).list('',{limit:300,sortBy:{column:'name',order:'asc'}});
    if(error||!Array.isArray(dirs))return;
    // папка дня — запись без id с именем-датой; всё остальное не трогаем
    const old=dirs.filter(d=>d&&!d.id&&/^\d{4}-\d{2}-\d{2}$/.test(d.name)&&d.name<edge).slice(0,10);
    for(const d of old){
      const {data:files}=await sb.storage.from(WA_REG_BUCKET).list(d.name,{limit:1000});
      const paths=(files||[]).filter(f=>f&&f.id).map(f=>d.name+'/'+f.name);
      if(paths.length)await sb.storage.from(WA_REG_BUCKET).remove(paths);
    }
  }catch(e){console.warn('waRegCleanup',e);}
}
/* СПИСОК НОМЕРОВ — ОДНОЙ СТРОКОЙ И С ОГРАНИЧЕНИЕМ. Параметр шаблона у Meta не может
   содержать переводов строки (их чистит waParam), поэтому номера идут через запятую. И
   длина ограничена: в параметр больше ~1024 знаков не влезает, а полторы сотни номеров —
   это вдвое больше, поэтому лишние сворачиваются в «и ещё N». */
const WA_REG_MAX_CHARS=700;
function waRegList(arr){
  const list=(arr||[]).map(v=>String(v||'').trim()).filter(Boolean);
  if(!list.length)return '';
  const out=[];let len=0;
  for(const v of list){
    if(len+v.length+2>WA_REG_MAX_CHARS)break;
    out.push(v);len+=v.length+2;
  }
  const rest=list.length-out.length;
  return out.join(', ')+(rest?` и ещё ${rest}`:'');
}
let _waCfg=null;                  // настройки кнопок: {ключ:{template,params}}

async function waCfgLoad(force){
  if(_waCfg&&!force)return _waCfg;
  // Спрашиваем таблицу НАПРЯМУЮ, а не через dbList: тот на отсутствующую таблицу отвечает
  // пустым массивом, и «db/34 не выполнен» было бы не отличить от «не настроено».
  const {data,error}=await sb.from('wa_buttons').select('*');
  if(error){_waCfg=null;return null;}
  _waCfg={};(data||[]).forEach(r=>{_waCfg[r.key]={template:r.template||'',params:r.params||null};});
  return _waCfg;
}
async function waCfgSave(key,template,params){
  const row={key,template:template||null,params:params||null,
    updated_at:new Date().toISOString(),updated_by:(S.me&&(S.me.full_name||S.me.email))||''};
  const {error}=await sb.from('wa_buttons').upsert(row,{onConflict:'key'});
  if(error){toast(dbErrText?dbErrText(error):(error.message||'не удалось сохранить'));return false;}
  if(_waCfg)_waCfg[key]={template:row.template||'',params:row.params||null};
  return true;
}

// Собрать components по закреплённым настройкам. Чего в настройках нет — угадываем по
// тексту шаблона, как в окне: так закрепление не разваливается от нового параметра.
function waComponentsFor(t,o,params){
  const n=t.body_params||0;
  const bodyParams=[];
  for(let k=1;k<=n;k++){
    const key=(params&&params[k])||(params&&params[String(k)])
      ||waGuessField(waCtx(t.body_text,k),k);
    bodyParams.push({type:'text',text:waParam(waFieldFn(key)(o))});
  }
  const comps=[];
  if(bodyParams.length)comps.push({type:'body',parameters:bodyParams});
  return comps;
}

// «1 сообщение · 2 сообщения · 5 сообщений» — вопрос читают бегло, и «2 сообщений» в нём
// спотыкает глаз ровно там, где надо подумать.
function waPlural(n){
  const d=n%10, dd=n%100;
  if(d===1&&dd!==11)return 'сообщение';
  if(d>=2&&d<=4&&(dd<12||dd>14))return 'сообщения';
  return 'сообщений';
}
/* ПОЧЕМУ ОТКАЗ — ОКНОМ, А НЕ ТОСТОМ (19.10.2026). Владелец отметил заказы, нажал кнопку и
   получил «тишину»: отказ уходил тостом — полоска внизу на 2,2 секунды, под плавающей
   панелью страниц, в гриде на полторы тысячи строк. Со стороны это неотличимо от «кнопка
   не работает», а причина каждый раз РАЗНАЯ и требует разных действий — выложить функцию,
   выполнить SQL, выбрать шаблон. Поэтому здесь окно с конкретным шагом.
   Правило раздела 12: молчаливая кнопка в рассылке клиентам недопустима. */
function waBlockModal(title,html){
  if(typeof showInfo==='function')showInfo('💬 '+title,`<div class="hint" style="line-height:1.6">${html}</div>`);
  else alert(title);
}
/* ПРОВЕРКИ «ЧТО ВООБЩЕ МОЖНО ОТПРАВИТЬ» — ОДНИ НА ВСЕ КНОПКИ: привязан ли шаблон,
   получен ли список у Kelesu, не переименован ли шаблон, одобрен ли он у Meta. Каждая
   причина требует СВОЕГО действия, поэтому показывается окном с конкретным шагом, а не
   тостом (раздел 12). Возвращает {t,pin} либо null — причина уже на экране. */
async function waResolveForButton(key,label,sec){
  const cpa=waIsCpa(sec);
  const cfg=await waCfgLoad();
  if(cfg===null){
    waBlockModal('Раздел ещё не включён',
      `Нет таблицы настроек <b>wa_buttons</b> — она хранит, какой шаблон уходит по какой кнопке.
       <br><br>Выполните <b>db/34-WHATSAPP-рассылка.sql</b>, <b>блок 3</b>, и обновите страницу.`);
    return null;
  }
  const pin=cfg[key];
  if(cpa&&(!pin||!pin.template)){
    waBlockModal('Шаблон QP Express не выбран',
      `Заказы Fullfilment уходят только с номера <b>QP Express</b>, его шаблонами. Для кнопки
       «${esc(label)}» шаблон QP Express не выбран, поэтому отправлять нечего — с номера Jyldam
       Fullfilment не уходит.
       <br><br>Откройте <b>WhatsApp → Рассылка</b>, переключатель «Номер» → <b>QP Express</b>,
       нажмите чип «${esc(label)}», выберите шаблон и сохраните.`);
    return null;
  }
  if(!pin||!pin.template){
    waBlockModal('Шаблон не выбран',
      `Для кнопки «${esc(label)}» не выбран шаблон WhatsApp, поэтому отправлять нечего.
       <br><br>Откройте <b>Настройки → Оповещения WhatsApp</b>, нажмите чип «${esc(label)}»,
       выберите шаблон и сохраните.`);
    return null;
  }
  const tpls=await waLoadTemplates(false,sec);
  if(!tpls||tpls.error){
    waBlockModal('Шаблоны не получены',
      `Не удалось спросить список шаблонов у Kelesu:<br><br><b>${esc((tpls&&tpls.error)||'ошибка')}</b>
       <br><br>Проверьте, что функция <b>kelesu-waba</b> выложена в Supabase и у неё заданы секреты
       <b>KELESU_API_KEY</b> и <b>KELESU_CHANNEL_ID</b>. После правки секретов функцию нужно
       выложить заново — они читаются при запуске.`);
    return null;
  }
  const t=tpls.find(x=>x.name===pin.template);
  if(!t){
    waBlockModal('Шаблона больше нет',
      `Шаблон <b>${esc(pin.template)}</b> ${cpa?'в канале QP Express':'у Kelesu'} не найден — его переименовали или удалили.
       <br><br>Выберите другой в <b>Настройки → Оповещения WhatsApp</b>.`);
    return null;
  }
  if(t.status!=='APPROVED'){
    waBlockModal('Шаблон не одобрен Meta',
      `У шаблона <b>${esc(t.name)}</b> статус <b>${esc(t.status||'—')}</b>. Отправлять можно только
       одобренные — это ограничение Meta, а не Kelesu.`);
    return null;
  }
  return {t,pin};
}

/* ================= РЕЕСТР ПАРТНЁРА (21.10.2026) =================
   Просьба владельца: «в Барахолке в „Действие" добавь „Реестр партнёра": нажал — и
   партнёру уходит реестр его заказов за сегодняшний день».

   ОДНО СООБЩЕНИЕ НА ПАРТНЁРА, А НЕ НА ЗАКАЗ, и уходит оно НА НОМЕР ИЗ КАРТОЧКИ ПАРТНЁРА
   (`partners.phone`), а не получателю: получателю реестр чужих посылок ни к чему.
   Поэтому у кнопки свой вид ('partner'), свои подстановки (WA_REG_FIELDS) и своя проверка
   повторов — по номеру и дню, а не по заказу: заказов в сообщении много, и привязать его
   к одному из них было бы неправдой. */
async function waRegistrySelection(key){
  const label=waBtnLabel(key);
  const list=ketSelRows();
  if(!list.length){
    waBlockModal('Заказы не отмечены',
      'Отметьте галочками заказы партнёров — реестр собирается по отмеченным.'
      +'<br><br>Обычно это «выбрать все» при фильтре «Создан: сегодня».');
    return;
  }
  const got=await waResolveForButton(key,label);
  if(!got)return;
  const {t,pin}=got;

  /* ГРУППИРУЕМ ПО ПАРТНЁРУ. Партнёр берётся полем заказа, а если пусто — по названию
     отправителя (`findPartnerByNameLoose`): у заказов, созданных пачкой, `partner_id`
     часто не заполнен — то же правило, что в Калькуляции (раздел 5b). */
  const groups=new Map();
  const noPartner=[];
  list.forEach(o=>{
    const p=(o.partner_id?(S.partners||[]).find(x=>x.id===o.partner_id):null)
      ||(typeof findPartnerByNameLoose==='function'?findPartnerByNameLoose(o.sender):null);
    if(!p){noPartner.push(o);return;}
    if(!groups.has(p.id))groups.set(p.id,{id:p.id,name:p.name||'',phone:waPhone(p.phone),orders:[],date:localToday()});
    groups.get(p.id).orders.push(o);
  });
  const all=[...groups.values()];
  const ok=all.filter(g=>g.phone);
  const noPhone=all.filter(g=>!g.phone);
  if(!ok.length){
    waBlockModal('Некому отправлять',
      `Среди отмеченных заказов партнёров с телефоном не нашлось.`
      +(noPhone.length?`<br><br>Без телефона в карточке: ${noPhone.map(g=>esc(g.name)).join(', ')}.`
        +'<br>Телефон правится в <b>Настройках → Партнёры</b>.':'')
      +(noPartner.length?`<br><br>Заказов, у которых партнёр не определился: ${noPartner.length}.`:''));
    return;
  }
  // Кому этот реестр сегодня уже уходил — не шлём второй раз: сообщения платные.
  const seen=await waRegAlreadySent(ok.map(g=>g.phone),t.name);
  if(seen.error){
    waBlockModal('Журнал не прочитан',
      `Не удалось проверить, кому реестр уже уходил: ${esc(seen.error)}`
      +'<br><br>Без этой проверки отправлять опасно — повтор оплачивается заново.');
    return;
  }
  const again=ok.filter(g=>seen.done.has(g.phone));
  let send=ok.filter(g=>!seen.done.has(g.phone));
  let force=false;                       // явный повтор — см. waRepeatChoice
  if(again.length){
    const pick=await waRepeatChoice({label,fresh:send.length,again:again.length,
      who:'партнёр',whoAgain:'партнёра',
      extra:['Счёт идёт по партнёрам: одно сообщение — один реестр за сегодня.',
        noPhone.length?`Без телефона в карточке: ${noPhone.length}.`:'',
        noPartner.length?`Заказов без партнёра: ${noPartner.length}.`:''].filter(Boolean).join(' ')});
    if(!pick)return;
    if(pick==='all'){send=send.concat(again);force=true;}
    else if(!send.length)return;
  }
  const orders=send.reduce((a,g)=>a+g.orders.length,0);
  if(!again.length){
    const msg=`${label}\n\nОтправить реестр ${send.length} ${send.length===1?'партнёру':'партнёрам'}`
      +` (${orders} ${orders===1?'заказ':'заказов'})?`
      +(noPhone.length?`\n\nБез телефона в карточке: ${noPhone.length}`:'')
      +(noPartner.length?`\n\nЗаказов без партнёра: ${noPartner.length}`:'')
      +`\n\nЭто ${send.length} ПЛАТНЫХ ${waPlural(send.length)} — Meta берёт за каждое.`;
    if(!confirm(msg))return;
  }

  /* Если хоть один параметр шаблона — ссылка на файл, сначала собираем и выкладываем
     файлы. Делаем это ПОСЛЕ подтверждения: зря гонять выгрузку, если человек отменил. */
  const needFile=Object.values(pin.params||{}).some(v=>v==='xlsx');
  if(needFile){
    waProgress(`📋 Собираю реестры: ${send.length}…`);
    const made=await waRegFiles(send);
    waProgress('');
    if(made.error){
      waBlockModal('Реестр не выложился',
        `Файл реестра не удалось положить в хранилище:<br><br><b>${esc(made.error)}</b>`
        +`<br><br>Если это «Bucket not found» — выполните <b>db/47</b>: он заводит бакет`
        +` <b>${esc(WA_REG_BUCKET)}</b> в Supabase Storage.`
        +'<br><br>Без файла сообщение не отправляю: в шаблоне стоит ссылка, и партнёр получил бы прочерк.');
      return;
    }
  }
  const items=send.map(g=>({
    order_id:null,                 // сообщение не про один заказ, а про список
    code:g.name,                   // в журнале видно, какому партнёру ушло
    phone:g.phone, button:key,
    section:g.orders.some(o=>typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o))?'baraholka':'main',
    components:waRegComponents(t,g,pin.params),
  }));
  const r=await callEdge('kelesu-waba',{action:'enqueue',template:t.name,button:key,
    ...(force?{force:true}:{}),items});
  if(!r||r.error){
    waBlockModal('Не удалось поставить в очередь',`${esc((r&&r.error)||'ошибка вызова')}`
      +'<br><br>Если это «relation wa_queue does not exist» — выполните <b>db/37</b>,'
      +' а расписание включает <b>db/38</b>.');
    return;
  }
  callEdge('kelesu-waba',{action:'drain'}).catch(()=>{});
  const oldFn=force&&!r.forced;
  if(force&&r.queued&&typeof logAction==='function')
    logAction('wa_resend','partners',{entity_label:label,meta:{template:t.name,queued:r.queued,repeated:again.length}});
  waBlockModal('Реестр поставлен в очередь',
    `В очередь: <b>${r.queued||0}</b> ${waPlural(r.queued||0)} — по одному на партнёра.`
    +(r.skipped?`<br>Пропущено (${force&&!oldFn?'уже стоят в очереди':'уже уходило'}): ${r.skipped}.`:'')
    +(oldFn?`<br><br><b style="color:var(--rust)">${WA_OLD_FN_HINT}</b>`:'')
    +`<br><br>Заказов в реестрах: ${orders}.`
    +'<br><br><b>Вкладку можно закрыть</b> — дальше шлёт сервер.'
    +'<br>Что ушло, видно в <b>Настройки → Оповещения WhatsApp</b>.');
}
// подстановки реестра: ключи берём из настроек кнопки, значения — из группы партнёра
function waRegComponents(t,g,params){
  const n=t.body_params||0;
  const ps=[];
  for(let k=1;k<=n;k++){
    const key=(params&&(params[k]||params[String(k)]))||'';
    ps.push({type:'text',text:waParam(waRegFieldFn(key)(g))});
  }
  return ps.length?[{type:'body',parameters:ps}]:[];
}
/* Повторы у реестра считаются ПО НОМЕРУ И ДНЮ. По заказу нельзя: заказов в сообщении
   много, и привязка к одному из них была бы неправдой — а в журнале у таких строк
   `order_id` пуст по той же причине. */
async function waRegAlreadySent(phones,template){
  const done=new Set();
  const dayStart=new Date();dayStart.setHours(0,0,0,0);
  try{
    const {data,error}=await sb.from('wa_sends').select('phone,status,created_at')
      .eq('template',template).is('order_id',null)
      .gte('created_at',dayStart.toISOString());
    if(error)return {error:dbErrText?dbErrText(error):(error.message||'ошибка запроса')};
    (data||[]).forEach(r=>{if(r.phone&&r.status!=='failed')done.add(String(r.phone));});
  }catch(e){return {error:String(e&&e.message||e)};}
  return {done};
}

/* Кому из заказов БЕЗ ссылки на orders (CPA трафик) этот шаблон уже уходил — по номеру заказа,
   который лежит в журнале. Сервер такие сообщения не задваивает только в пределах дня. */
async function waCodeAlreadySent(codes,template,section){
  const done=new Set();
  let last='';
  const list=[...new Set(codes.filter(Boolean))];
  for(let i=0;i<list.length;i+=100){
    const {data,error}=await sb.from('wa_sends').select('order_code,status,created_at')
      .eq('template',template).eq('section',section).is('order_id',null).in('order_code',list.slice(i,i+100));
    if(error)return {error:dbErrText?dbErrText(error):(error.message||'ошибка запроса')};
    (data||[]).forEach(r=>{if(r.order_code&&r.status!=='failed'){
      done.add(String(r.order_code));
      if(r.created_at&&r.created_at>last)last=r.created_at;
    }});
  }
  return {done,last};
}
/* src — рассылка не из грида «Заказов»: {rows, section}. Строки — готовые «заказы» с теми же
   полями, что читают подстановки (client, code, track, phone…), но без записи в orders:
   в очередь они уходят без order_id, с номером заказа в code. Так шлёт «CPA трафик». */
async function waNotifySelection(key,src,opt){
  key=key||WA_BUTTONS[0][0];
  // кнопка-реестр шлёт партнёрам, а не получателям — у неё своя ветка
  if(waBtnKind(key)==='partner'&&!src)return waRegistrySelection(key);
  const sec=src?src.section:'';
  if(waIsCpa(sec)&&waBtnKind(key)==='partner'){
    waBlockModal('Нет для Fullfilment','Реестр партнёра есть только у Барахолки.');return;
  }
  /* СВОЙ ШАБЛОН ДЛЯ ЗАКАЗОВ JYLDAM (15.12.2026, слово владельца «только для Jyldam»):
     строка wa_buttons с ключом «<кнопка>_main» — шаблон и подстановки для заказов Jyldam;
     Барахолка остаётся на строке самой кнопки. Смешанный выбор уходит двумя рассылками. */
  if(!src&&!opt){
    const cfg=await waCfgLoad();
    const mk=key+'_main';
    if(cfg&&cfg[mk]&&cfg[mk].template){
      const all=ketSelRows();
      const isB=o=>typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o);
      const m=all.filter(o=>!isB(o)), b=all.filter(isB);
      if(m.length&&b.length)await waNotifySelection(key,null,{rows:b});
      /* (17.12.2026) «WhatsApp оповещение» у Jyldam — ПОЧТОВЫЙ шаблон («передана на почтовую
         доставку, трек …»). Курьерским заказам он уходил с треком «—»: они получают курьерский
         шаблон (кнопка «Курьерское оповещение»), а почтовые без трека не получают ничего. */
      if(m.length&&key==='notify'){
        const kd=o=>typeof orderStatusKindOf==='function'?orderStatusKindOf(o):'';
        const cour=m.filter(o=>kd(o)==='courier');
        const post=m.filter(o=>kd(o)!=='courier'&&String(o.track||'').trim());
        const skip=m.length-cour.length-post.length;
        if(skip)toast(`Без трек-номера (не курьерские) — не уйдут: ${skip}`);
        if(cour.length&&post.length)await waNotifySelection('courier',null,{rows:cour,tag:'Jyldam · курьерские'});
        if(post.length)return waNotifySelection(key,null,{rows:post,cfgKey:mk,tag:'Jyldam · почтовые'});
        if(cour.length)return waNotifySelection('courier',null,{rows:cour,tag:'Jyldam · курьерские'});
        return;
      }
      if(m.length)return waNotifySelection(key,null,{rows:m,cfgKey:mk,tag:'Jyldam'});
    }
  }
  const label=waBtnLabel(key)+(opt&&opt.tag?' · '+opt.tag:'');
  const list=src?(src.rows||[]):((opt&&opt.rows)||ketSelRows());
  const kid=r=>src?String(r.o.code||''):r.o.id;
  if(!list.length){
    waBlockModal('Заказы не отмечены',
      `Отметьте заказы галочками в первой колонке — рассылка идёт только по отмеченным.`
      +(ketSelected.size?`<br><br>В памяти отмечено ${ketSelected.size}, но в текущем списке их нет: рассылка идёт только по отмеченным заказам, которые сейчас видны в гриде. Смените фильтр или отметьте заказы заново.`:''));
    return;
  }
  const got=await waResolveForButton(waIsCpa(sec)?waCfgKeyFor(key,sec):((opt&&opt.cfgKey)||key),
    label+(waIsCpa(sec)?' · QP Express':''),sec);
  if(!got)return;                       // причина уже показана окном
  const {t,pin}=got;

  // Заказы из чата, посылку по которым склад не принял, получателю не шлём: партнёр мог её
  // не отдать, и человек получил бы трек посылки, которой у нас нет (db/88).
  const held=src?[]:list.filter(orderChatNotAccepted);
  const rows=list.filter(o=>!orderChatNotAccepted(o)).map(o=>({o,phone:waPhone(o.phone)}));
  let ok=rows.filter(r=>r.phone);
  const bad=rows.filter(r=>!r.phone);
  const heldNote=held.length?`Заказы из чата, которые склад ещё не принял, не уйдут: ${held.length}.`:'';
  if(!ok.length){
    waBlockModal('Не на что отправлять',
      held.length&&!rows.length
        ?`Все отмеченные заказы (${list.length}) заведены партнёрами в чате, и склад посылки по ним ещё не принял. Рассылка получателю уйдёт после приёмки.`
        :`Среди отмеченных заказов (${list.length}) нет ни одного с телефоном получателя.`+(heldNote?'<br><br>'+heldNote:''));
    return;
  }
  // Кому этот шаблон уже уходил — пропускаем: сообщения платные, а повторное нажатие после
  // оборвавшейся рассылки иначе оплатило бы всё заново.
  const seen=src?await waCodeAlreadySent(ok.map(kid),t.name,src.section):await waAlreadySent(ok.map(r=>r.o.id),t.name);
  if(seen.error){waBlockModal('Журнал не прочитан',
    `Не удалось проверить, кому уже слали: ${esc(seen.error)}<br><br>Без этой проверки отправлять`
    +' опасно — повтор оплачивается заново. Попробуйте ещё раз.');return;}
  let again=ok.filter(r=>seen.done.has(kid(r)));
  ok=ok.filter(r=>!seen.done.has(kid(r)));
  /* force — человек ЯВНО выбрал повтор. Тогда сервер не сверяется с журналом отправленного
     (но стоящее в очереди прямо сейчас всё равно не задвоит). */
  let force=false;
  if(again.length){
    // Кому-то уже уходило — вместо «да/нет» окно с выбором: только новым или всем с повтором.
    const pick=await waRepeatChoice({label,fresh:ok.length,again:again.length,last:seen.last,
      extra:[`Шаблон: <b>${esc(t.name)}</b>.`,
        bad.length?`Без телефона и не уйдут: ${bad.length}.`:'',heldNote,
        'Шлёт сервер — вкладку можно закрыть сразу после постановки в очередь.'].filter(Boolean).join(' ')});
    if(!pick)return;
    if(pick==='all'){ok=ok.concat(again);force=true;}
    else if(!ok.length)return;         // «только новым», а новых нет — слать нечего
  }else{
    // Вот то самое «отправить 1 смс? да или отмена». Про платность говорим от полусотни:
    // отметить «все» — одно движение, а в Барахолке их полторы тысячи.
    const msg=`${label}\n\nОтправить ${ok.length} ${waPlural(ok.length)} в WhatsApp?`
      +(bad.length?`\n\nБез телефона и не уйдут: ${bad.length}`:'')
      +(heldNote?'\n\n'+heldNote:'')
      +(ok.length>=50?`\n\nЭто ${ok.length} ПЛАТНЫХ сообщений — Meta берёт за каждое.`
        +`\n\nШлёт сервер, примерно ${waEta(ok.length)}. Вкладку можно закрыть сразу после`
        +' постановки в очередь — отправка от неё больше не зависит.':'');
    if(!confirm(msg))return;
  }
  const repeated=force?again.length:0;

  /* ОТПРАВЛЯЕТ СЕРВЕР, А НЕ ЭТА ВКЛАДКА (19.10.2026, очередь — db/37, db/38).
     Просьба владельца после разбора «1594 отправили — ушло 251»: «сделай отправку на
     сервере через очередь». Здесь теперь только постановка в очередь: пачки по 500 строк,
     без пауз — это обычная запись, секунды. Дальше шлёт планировщик, раз в минуту по
     60 сообщений, и вкладку можно закрыть. */
  let queued=0, skipped=force?0:again.length, failEnq='', oldFn=false;
  for(let i=0;i<ok.length;i+=WA_QUEUE_CHUNK){
    const part=ok.slice(i,i+WA_QUEUE_CHUNK);
    waProgress(`💬 Ставим в очередь: ${i} из ${ok.length}…`);
    const r=await callEdge('kelesu-waba',{action:'enqueue',template:t.name,button:key,
      ...(force?{force:true}:{}),
      items:part.map(x=>({order_id:src?null:x.o.id,code:x.o.code,phone:x.phone,
        // Раздел пишем ПО ЗАКАЗУ, а не по гриду: в отчёте (db/36) разбивка именно по нему,
        // а смешанная выборка иначе легла бы в один раздел целиком.
        section:src?src.section:((typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(x.o))?'baraholka':'main'),
        button:key,
        components:waComponentsFor(t,x.o,pin.params)}))});
    if(!r||r.error){failEnq=(r&&r.error)||'ошибка вызова';break;}
    queued+=r.queued||0; skipped+=r.skipped||0;
    if(force&&!r.forced)oldFn=true;
  }
  waProgress('');
  // Повтор — платное действие по чужой просьбе «ещё раз»: оставляем след, кто и сколько.
  if(force&&queued&&typeof logAction==='function')
    logAction('wa_resend','orders',{entity_label:label,meta:{template:t.name,queued,repeated}});
  if(failEnq&&!queued){
    waBlockModal('Не удалось поставить в очередь',`${esc(failEnq)}`
      +'<br><br>Если это «relation wa_queue does not exist» — выполните <b>db/37</b>,'
      +' а расписание включает <b>db/38</b>.');
    return;
  }
  /* Первую пачку толкаем сразу, не дожидаясь планировщика: при отправке на десяток
     заказов ждать минуту незачем, да и видно сразу, работает ли связка. Ответа НЕ ждём —
     проход идёт до 45 секунд, а человеку держать вкладку ради него уже не нужно. */
  callEdge('kelesu-waba',{action:'drain'}).catch(()=>{});
  waBlockModal('Поставлено в очередь',
    `В очередь: <b>${queued}</b> ${waPlural(queued)}.`
    +(force&&!oldFn?`<br>Из них повторно: до ${repeated}.`:'')
    +(skipped?`<br>Пропущено (${force&&!oldFn?'уже стоят в очереди':'уже уходило'}): ${skipped}.`:'')
    +(oldFn?`<br><br><b style="color:var(--rust)">${WA_OLD_FN_HINT}</b>`:'')
    +(bad.length?`<br>Без телефона: ${bad.length}.`:'')
    +(heldNote?'<br>'+heldNote:'')
    +(failEnq?`<br><br><b style="color:var(--rust)">Часть не встала в очередь:</b> ${esc(failEnq)}`:'')
    +'<br><br><b>Вкладку можно закрыть</b> — дальше шлёт сервер, примерно по 60 сообщений'
    +` в минуту, то есть около ${waEta(queued)}.`
    +'<br><br>Сколько осталось и что ушло — в <b>Настройки → Оповещения WhatsApp</b>.'
    +' Если очередь стоит на месте, значит не выполнено <b>db/38</b> (расписание).');
}

/* ---------- вкладка «Оповещения» в Настройках ---------- */
/* ОДНА ВКЛАДКА НА ВСЕ КНОПКИ (19.10.2026). Просьба владельца: «в настройках сделай, чтобы
   можно было выбрать, на какую кнопку шаблон привязываешь». Кнопки перечислены чипами
   наверху, под ними — шаблон и подстановки выбранной. По вкладке на кнопку делать нельзя:
   кнопок будет пять, а список справочников и так на девятнадцать пунктов (раздел 8a).

   Шаблоны и настройки читаются ОДИН раз за открытие вкладки, переключение чипа только
   перерисовывает панель: иначе каждое нажатие ходило бы к Kelesu, а там лимит 100 запросов
   в минуту на ключ. */
let waCfgBtn = WA_BUTTONS[0][0];
/* ── УПРАВЛЕНИЕ АВТООТВЕТОМ КЛИЕНТАМ (05.11.2026) ───────────────────────────
   Выключатель лежит в базе (`wa_ai_settings`), и сначала трогать его можно было
   ТОЛЬКО запросом в SQL-редакторе Supabase. Для стоп-крана у робота, который
   говорит живым клиентам, это недопустимо — вынесено сюда.

   ПАНЕЛЬ РИСУЕТСЯ ПЕРВОЙ И НЕЗАВИСИМО от шаблонов и очереди. Ниже по функции
   два досрочных выхода (нет таблицы настроек рассылки, не получены шаблоны у
   Kelesu), и при любом из них стоп-кран пропал бы ровно тогда, когда что-то
   уже сломалось. */
let waAiCfg=null;          // null — не грузили или таблицы нет
let waAiErr='';
let waAiStats=null;        // {answered, flagged, failed} за сегодня

async function waAiLoad(){
  waAiErr='';
  try{
    const {data,error}=await sb.from('wa_ai_settings').select('enabled,dry,updated_at').limit(1);
    if(error)throw error;
    waAiCfg=(data&&data[0])||null;
    if(!waAiCfg)waAiErr='Строки настроек нет — выполните db/58, блок 2';
  }catch(e){
    waAiCfg=null;
    waAiErr=/wa_ai_settings|does not exist|42P01/i.test(String(e&&(e.message||e.code)||e))
      ? 'Автоответ ещё не включён — выполните db/58, блоки 1 и 2'
      : 'Не удалось прочитать настройки: '+String(e&&e.message||e);
  }
  // Счётчики за сегодня — три запроса БЕЗ строк данных (head:true).
  try{
    const since=new Date(localToday()+'T00:00:00').toISOString();
    const one=async st=>{
      const {count}=await sb.from('kelesu_messages').select('id',{count:'exact',head:true})
        .eq('ai_status',st).gte('ai_handled_at',since);
      return count||0;
    };
    waAiStats={answered:await one('answered'),flagged:await one('flagged'),failed:await one('failed')};
  }catch(e){waAiStats=null;}
}

async function waAiSet(patch,btn){
  if(!isAdmin()){toast('Менять автоответ может только администратор');return;}
  if(btn)btn.disabled=true;
  try{
    const {error}=await sb.from('wa_ai_settings').update({...patch,updated_at:new Date().toISOString()}).eq('id',1);
    if(error)throw error;
    await waAiLoad();waAiRender();
    toast(patch.enabled===false?'Автоответ остановлен':'Сохранено');
  }catch(e){
    if(btn)btn.disabled=false;
    toast('Не удалось сохранить: '+String(e&&e.message||e));
  }
}

function waAiRender(){
  const box=$('waAiBox');if(!box)return;
  const st=waAiStats;
  const nums=st?`<div class="hint" style="margin:0 20px 12px;color:var(--muted)">За сегодня: ответил ${st.answered} · ушло человеку ${st.flagged} · не отправилось ${st.failed}</div>`:'';
  if(!waAiCfg){
    box.innerHTML=`<div class="panel" style="margin-bottom:18px">
      <div class="panel-head"><h2>🤖 Автоответ клиентам</h2></div>
      <div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(waAiErr||'Загружаем…')}</div>
    </div>`;
    return;
  }
  const on=!!waAiCfg.enabled, dry=!!waAiCfg.dry;
  // Три состояния, и путать их нельзя: выключен / считает, но молчит / говорит клиентам.
  const state=!on?['⏸ Выключен','клиентам ничего не уходит','var(--muted)']
    :dry?['👀 Только показывает','разбирает вопросы, но не отправляет','var(--rust)']
    :['🟢 Отвечает клиентам','сообщения уходят живым клиентам по скрипту','#1b7f3b'];
  box.innerHTML=`<div class="panel" style="margin-bottom:18px">
    <div class="panel-head"><h2>🤖 Автоответ клиентам</h2>
      <span class="count" style="color:${state[2]}">${esc(state[0])}</span></div>
    <div class="hint" style="margin:0 20px 10px;color:var(--muted)">${esc(state[1])}</div>
    ${nums}
    ${isAdmin()?`<div style="display:flex;gap:8px;flex-wrap:wrap;margin:0 20px 16px">
      ${on&&!dry?`<button class="btn sm" id="waAiStop" style="background:var(--rust);color:#fff">⛔ Остановить немедленно</button>`:''}
      ${!on?`<button class="btn sm primary" id="waAiOn">Включить</button>`:''}
      ${on?`<button class="btn sm ghost" id="waAiDry">${dry?'Начать отправлять по-настоящему':'Перевести в «только показывать»'}</button>`:''}
      ${on&&dry?`<button class="btn sm ghost" id="waAiOff">Выключить совсем</button>`:''}
    </div>`:`<div class="hint" style="margin:0 20px 16px;color:var(--muted)">Включает и останавливает администратор.</div>`}
  </div>`;
  const b=id=>$(id);
  if(b('waAiStop'))b('waAiStop').onclick=()=>waAiSet({enabled:false},b('waAiStop'));
  if(b('waAiOff'))b('waAiOff').onclick=()=>waAiSet({enabled:false},b('waAiOff'));
  // Включаем ВСЕГДА сначала в режиме «только показывает»: сообщение клиенту
  // отозвать нечем, поэтому первым шагом «сразу говори» быть не может.
  if(b('waAiOn'))b('waAiOn').onclick=()=>waAiSet({enabled:true,dry:true},b('waAiOn'));
  if(b('waAiDry'))b('waAiDry').onclick=()=>{
    if(!dry){waAiSet({dry:true},b('waAiDry'));return;}
    if(!confirm('Робот начнёт отправлять ответы ЖИВЫМ клиентам.\n\nОтозвать отправленное сообщение нечем. Продолжить?'))return;
    waAiSet({dry:false},b('waAiDry'));
  };
}

/* ═══════════ СКРИПТЫ РОБОТА: «пишут такие слова — отвечай так» ═══════════
   Просьба владельца 06.11.2026: «в автоответе сделай шаблон к роботу — если пишут
   такие вот слова, отвечай вот так, скрипты я сам пропишу».

   Правила лежат в `wa_ai_rules` (db/61) и проверяются ПЕРЕД встроенным разбором.
   Текст пишет владелец, код только выполняет.

   ⚠️ СОВПАДЕНИЕ СЧИТАЕТСЯ ДВАЖДЫ — здесь и в functions/wa-autoreply. Второй копии
   быть не хотелось, но робот работает без открытой вкладки, а проверка фразы нужна
   в браузере: иначе владелец узнавал бы об ошибке в скрипте по ответам клиентам.
   Правила совпадения ровно два, они ниже — МЕНЯЕТЕ ЗДЕСЬ, ПОМЕНЯЙТЕ И ТАМ. */

/* Слово ищется С НАЧАЛА СЛОВА: «оплат» ловит «оплата» и «оплатить», но не «неоплата».
   Так же устроен встроенный разбор, и для человека это предсказуемее, чем поиск
   подстроки где угодно («ок» иначе совпадал бы с «документ»). */
function waRuleWords(kw){
  return String(kw||'').split(/[,;\n]+/).map(w=>w.trim().toLowerCase()).filter(Boolean);
}
function waRuleNorm(t){
  return ' '+String(t||'').toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu,' ').replace(/\s+/g,' ').trim()+' ';
}
function waRuleHit(rule,text){
  const t=waRuleNorm(text);
  return waRuleWords(rule&&rule.keywords).find(w=>t.includes(' '+w))||'';
}

/* КОПИЯ списка «только человеку» из functions/wa-autoreply. Нужна не для отбора —
   отбирает функция, — а чтобы в редакторе было видно: это правило на претензию,
   и по умолчанию оно не сработает. */
const WA_STOP_WORDS=['почему','зачем','неге','қайтар','болдырмау','шағым','ауыстыр',
  'отмен','верн','возврат','жалоб','претенз','обман','сломан','брак','поменя','измен',
  'перенес','счет','счёт','реквизит','договор','накладн','акт','суд'];
function waStopHit(text){
  const t=waRuleNorm(text);
  return WA_STOP_WORDS.find(w=>t.includes(' '+w))||'';
}

/* Поля заказа, которые можно подставить в ответ. Имён БОЛЬШЕ НЕ ДОБАВЛЯТЬ в одном
   месте: список продублирован в функции, и забытое имя уйдёт клиенту как «{имя}».
   `{имя}` получателя здесь намеренно нет — пишет нам не обязательно он сам
   (родственник, курьер магазина), и обращение к чужому человеку по имени хуже. */
const WA_RULE_VARS=[['{номер}','номер заказа'],['{трек}','трек Казпочты'],
  ['{статус}','статус у Казпочты'],['{отделение}','отделение выдачи'],
  ['{хранение}','сколько дней хранится'],['{дата}','дата доставки'],
  ['{сумма}','сумма к оплате'],['{адрес}','адрес'],['{индекс}','индекс']];
function waRuleVarsIn(text){
  return WA_RULE_VARS.map(v=>v[0]).filter(v=>String(text||'').includes(v));
}

let waRules=null, waRulesErr='', waRulesSql=false;

async function waRulesLoad(){
  waRulesErr='';waRulesSql=false;
  try{
    const {data,error}=await sb.from('wa_ai_rules')
      .select('id,enabled,sort,title,keywords,reply_ru,reply_kz,over_stop')
      .order('sort',{ascending:true}).limit(200);
    if(error)throw error;
    waRules=data||[];
  }catch(e){
    waRules=[];
    waRulesSql=/wa_ai_rules|does not exist|42P01/i.test(String((e&&(e.message||e.code))||e));
    waRulesErr=waRulesSql?'Таблицы скриптов ещё нет — выполните db/61, блок 1. Пока её нет, робот отвечает встроенным скриптом.'
      :String((e&&e.message)||e);
  }
}

function waRuleModal(r){
  const isNew=!r;
  const d=r||{enabled:true,sort:(waRules||[]).length?Math.max(...waRules.map(x=>x.sort||0))+10:10,
    title:'',keywords:'',reply_ru:'',reply_kz:'',over_stop:false};
  const vars=WA_RULE_VARS.map(v=>`<code class="wa-var">${esc(v[0])}</code> — ${esc(v[1])}`).join(' · ');
  showModal(isNew?'Новое правило робота':'Правило робота',`
    <div class="field"><label>О чём правило (видно только своим)</label>
      <input id="wrTitle" value="${esc(d.title||'')}" placeholder="Например: спрашивают график работы"></div>
    <div class="field"><label>Слова клиента — через запятую или с новой строки *</label>
      <textarea id="wrKw" rows="3" placeholder="режим, график, во сколько работаете, жұмыс">${esc(d.keywords||'')}</textarea>
      <div class="hint">Слово ищется с начала слова: «оплат» поймает «оплата» и «оплатить», но не «неоплата». Регистр и знаки препинания не важны.<br>
        <b>Фраза ищется целиком, слово в слово:</b> «во сколько работаете» НЕ поймает «во сколько вы работаете».
        Поэтому надёжнее одно-два слова («график», «режим», «работаете»), чем целая фраза. Проверьте внизу страницы.</div></div>
    <div class="field"><label>Ответ по-русски *</label>
      <textarea id="wrRu" rows="4" placeholder="Мы работаем с 9:00 до 18:00, без выходных.">${esc(d.reply_ru||'')}</textarea></div>
    <div class="field"><label>Ответ по-казахски</label>
      <textarea id="wrKz" rows="4" placeholder="Пусто — казахоязычному клиенту ответим по-русски">${esc(d.reply_kz||'')}</textarea></div>
    <div class="hint" style="margin:-4px 0 12px">Можно подставить поля заказа: ${vars}.<br>
      Если у заказа такого поля нет — робот НЕ отвечает вовсе и отдаёт вопрос человеку: ответ с пустотой хуже молчания.
      Текст без подстановок уходит и тогда, когда заказ по телефону не нашёлся.</div>
    <div class="field"><label>Порядок</label><input id="wrSort" type="number" value="${esc(String(d.sort||10))}">
      <div class="hint">Правила проверяются по возрастанию, побеждает первое совпавшее.</div></div>
    <label class="wa-chk"><input type="checkbox" id="wrOn"${d.enabled?' checked':''}> правило включено</label>
    <label class="wa-chk"><input type="checkbox" id="wrStop"${d.over_stop?' checked':''}> отвечать, даже если в сообщении есть слова для человека</label>
    <div class="hint" style="color:var(--rust)">Без этой галочки сообщение со словами «почему», «возврат», «жалоба», «счёт», «суд» и подобными уходит человеку, даже если правило совпало. Это претензии, и автоответ на них дороже молчания.</div>
  `,async()=>{
    const kw=val('wrKw').trim(), ru=val('wrRu').trim();
    if(!kw){toast('Без слов клиента правило не сработает');return false;}
    if(!ru){toast('Нужен хотя бы русский ответ');return false;}
    const row={enabled:$('wrOn').checked,sort:Number(val('wrSort'))||10,title:val('wrTitle').trim(),
      keywords:kw,reply_ru:ru,reply_kz:val('wrKz').trim()||null,over_stop:$('wrStop').checked,
      updated_at:new Date().toISOString()};
    try{
      if(isNew){const {error}=await sb.from('wa_ai_rules').insert(row);if(error)throw error;}
      else{const {error}=await sb.from('wa_ai_rules').update(row).eq('id',r.id);if(error)throw error;}
      await waRulesLoad();waRulesRender();
      toast(isNew?'Правило добавлено':'Правило сохранено');
    }catch(e){toast(dbErrText(e));return false;}
  },{mid:true});
}

/* ПРОВЕРКА ФРАЗЫ — не украшение. Скрипты пишет человек, а ошибка в слове меняет то,
   что увидят тысячи клиентов; увидеть это иначе можно только по их ответам. */
function waRuleTestRun(){
  const box=$('waRuleTestOut');if(!box)return;
  const t=val('waRuleTestIn').trim();
  if(!t){box.innerHTML='';return;}
  const stop=waStopHit(t);
  const list=(waRules||[]).filter(r=>r.enabled).slice().sort((a,b)=>(a.sort||0)-(b.sort||0)||a.id-b.id);
  let hitRule=null,hitWord='';
  for(const r of list){const w=waRuleHit(r,t);if(w){hitRule=r;hitWord=w;break;}}
  if(!hitRule){
    box.innerHTML=`<div class="hint">Ни одно правило не совпало — вопрос уйдёт встроенному скрипту робота${stop?` (а в сообщении есть слово «${esc(stop)}» — он отдаст его человеку)`:''}.</div>
      <div class="hint">Ждали совпадения? Фраза в правиле ищется целиком, слово в слово: «во сколько работаете» не поймает «во сколько вы работаете». Разбейте её на отдельные слова.</div>`;
    return;
  }
  if(stop&&!hitRule.over_stop){
    box.innerHTML=`<div class="hint" style="color:var(--rust)">Правило «${esc(hitRule.title||hitWord)}» совпало по слову «${esc(hitWord)}», но в сообщении есть «${esc(stop)}» — робот промолчит и отдаст вопрос человеку.<br>Чтобы он всё-таки отвечал, включите в правиле галочку «отвечать, даже если есть слова для человека».</div>`;
    return;
  }
  const vars=waRuleVarsIn(hitRule.reply_ru);
  box.innerHTML=`<div class="hint" style="color:#16a34a">Сработает правило «${esc(hitRule.title||'без названия')}» по слову «${esc(hitWord)}».</div>
    <div class="wa-test-txt">${esc(hitRule.reply_ru)}</div>
    ${vars.length?`<div class="hint">Подставятся поля: ${vars.map(v=>esc(v)).join(', ')}. Если у заказа их нет — робот промолчит и отдаст вопрос человеку.</div>`:''}
    ${hitRule.reply_kz?'<div class="hint">Казахоязычному клиенту уйдёт казахский вариант.</div>'
      :'<div class="hint">Казахского варианта нет — казахоязычному клиенту уйдёт этот же русский текст.</div>'}`;
}

function waRulesRender(){
  const box=$('waRulesBox');if(!box)return;
  const canEdit=(typeof isAdmin==='function'&&isAdmin())||can('whatsapp','edit');
  if(waRules===null){box.innerHTML='<div class="panel" style="margin-bottom:18px"><div class="panel-head"><h2>📜 Скрипты робота</h2></div><div class="hint" style="margin:0 20px 14px">Загружаем…</div></div>';return;}
  const rows=waRules.length?waRules.map(r=>{
    const kw=waRuleWords(r.keywords);
    return `<tr${r.enabled?'':' style="opacity:.5"'}>
      <td data-label="Правило"><b>${esc(r.title||'без названия')}</b>${r.enabled?'':' <span class="wam-tag">выключено</span>'}${r.over_stop?' <span class="wam-tag warn">отвечает на претензии</span>':''}</td>
      <td data-label="Слова">${kw.slice(0,6).map(w=>`<code class="wa-var">${esc(w)}</code>`).join(' ')}${kw.length>6?' и ещё '+(kw.length-6):''}</td>
      <td data-label="Ответ">${esc(String(r.reply_ru||'').slice(0,90))}${String(r.reply_ru||'').length>90?'…':''}${r.reply_kz?'':' <span class="hint" style="display:inline">(только по-русски)</span>'}</td>
      <td data-label="Порядок">${esc(String(r.sort||0))}</td>
      ${canEdit?`<td data-label=""><button class="btn sm ghost" data-wre="${r.id}">Изменить</button>
        <button class="btn sm ghost" data-wrd="${r.id}">Удалить</button></td>`:''}
    </tr>`;
  }).join(''):`<tr><td colspan="${canEdit?5:4}" class="hint">Правил пока нет — робот отвечает встроенным скриптом (где посылка, трек, когда доставят, сколько платить, где забрать, спасибо).</td></tr>`;
  box.innerHTML=`<div class="panel" style="margin-bottom:18px">
    <div class="panel-head"><h2>📜 Скрипты робота</h2><span class="count">${waRules.length}</span>
      ${canEdit&&!waRulesSql?'<button class="btn sm primary" id="waRuleAdd" style="margin-left:auto">＋ Правило</button>':''}</div>
    <div class="hint" style="margin:0 20px 10px">Пишут такие слова — робот отвечает так. Проверяются ПЕРЕД встроенным скриптом, по порядку; побеждает первое совпавшее.</div>
    ${waRulesErr?`<div class="hint" style="margin:0 20px 12px;color:var(--rust)">${esc(waRulesErr)}</div>`:''}
    <div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Правило</th><th>Слова клиента</th><th>Ответ</th><th>Порядок</th>${canEdit?'<th></th>':''}
    </tr></thead><tbody>${rows}</tbody></table></div>
    <div class="wa-test">
      <label>🔎 Проверить фразу — что ответит робот</label>
      <div style="display:flex;gap:8px"><input id="waRuleTestIn" placeholder="Например: во сколько вы работаете">
        <button class="btn sm ghost" id="waRuleTestBtn">Проверить</button></div>
      <div id="waRuleTestOut"></div>
    </div>
  </div>`;
  const add=$('waRuleAdd');if(add)add.onclick=()=>waRuleModal(null);
  box.querySelectorAll('[data-wre]').forEach(b=>b.onclick=()=>{
    const r=(waRules||[]).find(x=>String(x.id)===b.dataset.wre);if(r)waRuleModal(r);
  });
  box.querySelectorAll('[data-wrd]').forEach(b=>b.onclick=async()=>{
    const r=(waRules||[]).find(x=>String(x.id)===b.dataset.wrd);if(!r)return;
    if(!confirm(`Удалить правило «${r.title||'без названия'}»?\n\nРобот перестанет отвечать на эти слова по скрипту.`))return;
    try{
      const {error}=await sb.from('wa_ai_rules').delete().eq('id',r.id);
      if(error)throw error;
      await waRulesLoad();waRulesRender();toast('Правило удалено');
    }catch(e){toast(dbErrText(e));}
  });
  const tb=$('waRuleTestBtn');if(tb)tb.onclick=waRuleTestRun;
  const ti=$('waRuleTestIn');if(ti)ti.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();waRuleTestRun();}};
}

/* ═══════════ БЫСТРЫЕ ОТВЕТЫ менеджера ═══════════
   Кнопки над полем ответа в диалоге. Они НИЧЕГО НЕ ОТПРАВЛЯЮТ — только подставляют
   текст в поле, дальше его правит и отправляет человек. */

let waQr=null, waQrErr='';

async function waQrLoad(){
  waQrErr='';
  try{
    const {data,error}=await sb.from('wa_quick_replies').select('id,enabled,sort,label,body')
      .order('sort',{ascending:true}).limit(100);
    if(error)throw error;
    waQr=data||[];
  }catch(e){
    waQr=[];
    waQrErr=/wa_quick_replies|does not exist|42P01/i.test(String((e&&(e.message||e.code))||e))
      ? 'Таблицы быстрых ответов ещё нет — выполните db/61, блок 2.'
      : String((e&&e.message)||e);
  }
}

function waQrModal(q){
  const isNew=!q;
  const d=q||{enabled:true,sort:(waQr||[]).length?Math.max(...waQr.map(x=>x.sort||0))+10:10,label:'',body:''};
  showModal(isNew?'Новая кнопка быстрого ответа':'Быстрый ответ',`
    <div class="field"><label>Подпись на кнопке *</label>
      <input id="wqLabel" value="${esc(d.label||'')}" placeholder="Посылка в пути"></div>
    <div class="field"><label>Текст, который подставится в поле *</label>
      <textarea id="wqBody" rows="4" placeholder="Ваша посылка в пути. Как только она придёт в отделение, мы напишем.">${esc(d.body||'')}</textarea>
      <div class="hint">Кнопка только подставляет текст — отправку по-прежнему нажимает менеджер, и перед отправкой текст можно поправить.</div></div>
    <div class="field"><label>Порядок</label><input id="wqSort" type="number" value="${esc(String(d.sort||10))}"></div>
    <label class="wa-chk"><input type="checkbox" id="wqOn"${d.enabled?' checked':''}> показывать кнопку</label>
  `,async()=>{
    const label=val('wqLabel').trim(), body=val('wqBody').trim();
    if(!label||!body){toast('Нужны и подпись, и текст');return false;}
    const row={enabled:$('wqOn').checked,sort:Number(val('wqSort'))||10,label,body,
      updated_at:new Date().toISOString()};
    try{
      if(isNew){const {error}=await sb.from('wa_quick_replies').insert(row);if(error)throw error;}
      else{const {error}=await sb.from('wa_quick_replies').update(row).eq('id',q.id);if(error)throw error;}
      await waQrLoad();waQrRender();toast('Сохранено');
    }catch(e){toast(dbErrText(e));return false;}
  },{mid:true});
}

function waQrRender(){
  const box=$('waQrBox');if(!box)return;
  const canEdit=(typeof isAdmin==='function'&&isAdmin())||can('whatsapp','edit');
  if(waQr===null){box.innerHTML='';return;}
  const rows=waQr.length?waQr.map(q=>`<tr${q.enabled?'':' style="opacity:.5"'}>
      <td data-label="Кнопка"><b>${esc(q.label||'')}</b>${q.enabled?'':' <span class="wam-tag">скрыта</span>'}</td>
      <td data-label="Текст">${esc(String(q.body||'').slice(0,110))}${String(q.body||'').length>110?'…':''}</td>
      <td data-label="Порядок">${esc(String(q.sort||0))}</td>
      ${canEdit?`<td data-label=""><button class="btn sm ghost" data-wqe="${q.id}">Изменить</button>
        <button class="btn sm ghost" data-wqd="${q.id}">Удалить</button></td>`:''}
    </tr>`).join(''):`<tr><td colspan="${canEdit?4:3}" class="hint">Кнопок нет — менеджер печатает ответ руками.</td></tr>`;
  box.innerHTML=`<div class="panel" style="margin-bottom:18px">
    <div class="panel-head"><h2>⚡ Быстрые ответы</h2><span class="count">${waQr.length}</span>
      ${canEdit&&!waQrErr?'<button class="btn sm primary" id="waQrAdd" style="margin-left:auto">＋ Кнопка</button>':''}</div>
    <div class="hint" style="margin:0 20px 10px">Кнопки над полем ответа в диалоге. Нажал — текст подставился в поле; отправку нажимает человек.</div>
    ${waQrErr?`<div class="hint" style="margin:0 20px 12px;color:var(--rust)">${esc(waQrErr)}</div>`:''}
    <div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Кнопка</th><th>Текст</th><th>Порядок</th>${canEdit?'<th></th>':''}
    </tr></thead><tbody>${rows}</tbody></table></div>
  </div>`;
  const add=$('waQrAdd');if(add)add.onclick=()=>waQrModal(null);
  box.querySelectorAll('[data-wqe]').forEach(b=>b.onclick=()=>{
    const q=(waQr||[]).find(x=>String(x.id)===b.dataset.wqe);if(q)waQrModal(q);
  });
  box.querySelectorAll('[data-wqd]').forEach(b=>b.onclick=async()=>{
    const q=(waQr||[]).find(x=>String(x.id)===b.dataset.wqd);if(!q)return;
    if(!confirm(`Удалить кнопку «${q.label}»?`))return;
    try{
      const {error}=await sb.from('wa_quick_replies').delete().eq('id',q.id);
      if(error)throw error;
      await waQrLoad();waQrRender();toast('Удалено');
    }catch(e){toast(dbErrText(e));}
  });
}

/* Рисует настройки WhatsApp в ЛЮБОЙ контейнер и ЛЮБОЙ частью: с 05.11.2026 автоответ и
   рассылка живут вкладками модуля «WhatsApp», а не в «Настройках». Разделять функцию на
   две было бы хуже: панели связаны одной загрузкой шаблонов и одним набором состояний,
   и две копии разошлись бы на первой же правке.
     boxId — куда рисовать (по умолчанию «Настройки»)
     only  — 'ai' только автоответ, 'rest' только рассылка, пусто — всё вместе */
async function renderWaSettings(boxId,only){
  const box=$(boxId||'dirContent');if(!box)return;
  const wantAi=only!=='rest', wantRest=only!=='ai';
  box.innerHTML=(wantAi?'<div id="waAiBox"></div><div id="waRulesBox"></div><div id="waQrBox"></div>':'')
    +(wantRest?'<div id="waRest"><div class="loading" style="padding:40px">Загружаем шаблоны…</div></div>':'');
  if(wantAi){
    waAiRender();                                  // сразу, по тому что уже знаем
    waAiLoad().then(waAiRender).catch(()=>{});     // и освежаем, не задерживая остальное
    // Скрипты и быстрые ответы — своими контейнерами, чтобы переключатель робота мог
    // перерисовываться сам (waAiSet → waAiLoad → waAiRender) и не стирать их.
    waRulesRender();waQrRender();
    waRulesLoad().then(waRulesRender).catch(()=>{});
    waQrLoad().then(waQrRender).catch(()=>{});
  }
  if(!wantRest)return;
  const cfg=await waCfgLoad(true);
  const rest=$('waRest');if(!rest)return;          // ушли с вкладки, пока грузили
  if(cfg===null){
    rest.innerHTML=`<div class="empty"><div class="big">Рассылка ещё не включена</div>
      <p>Нет таблицы настроек. Выполните <b>db/34-WHATSAPP-рассылка.sql</b>, блок 3, и обновите страницу.</p></div>`;
    return;
  }
  const isCpaCh=waCfgCh==='cpa';
  // Свой номер у Fullfilment (QP Express): шаблоны своего канала, привязки — «<кнопка>_cpa».
  const ck=k=>isCpaCh?k+'_cpa':k;
  const chSwitch=`<div class="filters" style="padding:0;margin:0 0 10px;gap:8px;flex-wrap:wrap;align-items:center">
      <span class="hint" style="margin:0">Номер WhatsApp:</span>
      <button type="button" class="btn sm ${isCpaCh?'ghost':'primary'}" data-wacfgch="main">Jyldam · заказы Jyldam и Барахолки</button>
      <button type="button" class="btn sm ${isCpaCh?'primary':'ghost'}" data-wacfgch="cpa">QP Express · заказы Fullfilment</button></div>`;
  const bindCh=()=>rest.querySelectorAll('[data-wacfgch]').forEach(b=>{
    b.onclick=()=>{if(waCfgCh===b.dataset.wacfgch)return;waCfgCh=b.dataset.wacfgch;renderWaSettings(boxId,only);};
  });
  const tpls=await waLoadTemplates(true,isCpaCh?'cpa':'');
  if(!tpls||tpls.error){
    rest.innerHTML=chSwitch+`<div class="empty"><div class="big">Шаблоны не получены</div>
      <p>${esc((tpls&&tpls.error)||'ошибка')}</p>
      <p class="hint">Проверьте функцию <b>kelesu-waba</b> и секреты <b>KELESU_API_KEY</b>, <b>KELESU_CHANNEL_ID</b>.</p></div>`;
    bindCh();
    return;
  }
  const appr=tpls.filter(t=>t.status==='APPROVED');
  // У номера QP Express реестра партнёра нет — это кнопка Барахолки.
  const btns=WA_BUTTONS.filter(b=>!(isCpaCh&&waBtnKind(b[0])==='partner'));
  if(!btns.some(b=>b[0]===waCfgBtn))waCfgBtn=btns[0][0];

  // Чип показывает не только название кнопки, но и привязанный шаблон: главный вопрос здесь —
  // «что по какой кнопке уйдёт», и отвечать на него перебором чипов было бы странно.
  const chips=()=>btns.map(([key,label])=>{
    const t=(cfg[ck(key)]&&cfg[ck(key)].template)||'';
    // Кнопка — это flex-контейнер, и обычный <br> в ней не переносит: подпись и шаблон
    // должны быть ОТДЕЛЬНЫМИ элементами, иначе имя шаблона встаёт в ту же строку.
    return `<button type="button" class="btn sm ${key===waCfgBtn?'primary':'ghost'}" data-wacfgbtn="${esc(key)}"
      style="flex-direction:column;align-items:flex-start;gap:2px;line-height:1.25;height:auto;padding:8px 12px"><span>${esc(label)}</span
      ><small style="opacity:.8;font-weight:400">${t?esc(t):'шаблон не выбран'}</small></button>`;
  }).join('');

  // Две панели в разных контейнерах: чип переключают часто, а отчёт читает журнал за две
  // недели — перечитывать его на каждое нажатие чипа незачем.
  rest.innerHTML='<div id="waCfgPanel"></div><div id="waQueueBox"></div><div id="waRepBox"></div>';
  const drawBtn=()=>{
    const pin=cfg[ck(waCfgBtn)]||{template:'',params:null};
    // У НЕПРИВЯЗАННОЙ кнопки в списке стоит «— не выбран —», а не первый шаблон по порядку.
    // Иначе чип пишет «шаблон не выбран», а список показывает order_accepted — и человек
    // уходит с вкладки, считая, что привязка есть. Та же ловушка, что с пустым пунктом в
    // «Типе доставки» (раздел 6): пустой пункт нужен, пока выбор не сделан, и только тогда.
    const cur=appr.find(t=>t.name===pin.template)||null;
    $('waCfgPanel').innerHTML=`
      <div class="panel">
        <div class="panel-head"><h2>Оповещения в WhatsApp</h2></div>
        ${chSwitch}
        <p class="hint">${isCpaCh
          ?'Заказы <b>Fullfilment</b> уходят только с номера <b>QP Express</b> и только его шаблонами. Кнопка без шаблона QP Express по Fullfilment не шлёт ничего — с номера Jyldam Fullfilment не уходит.'
          :'Выберите кнопку из меню «⚙ Действие» в «Заказах» и «Барахолке», затем шаблон, который по ней уйдёт. Отправка идёт без окна — только с подтверждением «отправить N?».'}</p>
        <div class="filters" style="padding:0;margin:0 0 12px;gap:8px;flex-wrap:wrap">${chips()}</div>
        <div class="field"><label>Шаблон для «${esc(waBtnLabel(waCfgBtn))}»</label>
          <select id="waCfgTpl">${cur?'':'<option value="" selected>— шаблон не выбран —</option>'}${appr.map(t=>`<option value="${esc(t.name)}" ${cur&&cur.name===t.name?'selected':''}>${esc(t.name)}${t.language?' · '+esc(t.language):''}</option>`).join('')}</select>
          ${appr.length?'':'<div class="hint" style="color:var(--rust)">Нет одобренных шаблонов — заведите их в Meta Business Suite</div>'}
        </div>
        <div id="waCfgBody"></div>
        <div style="margin-top:12px">
          <button class="btn primary" id="waCfgSave">Сохранить</button>
          ${pin.template?'<button class="btn ghost" id="waCfgClear" style="margin-left:8px">Отвязать шаблон</button>':''}
        </div>
      </div>`;
    $('waCfgPanel').querySelectorAll('[data-wacfgbtn]').forEach(b=>{
      b.onclick=()=>{waCfgBtn=b.dataset.wacfgbtn;drawBtn();};
    });
    bindCh();
    const drawBody=()=>{
      const bodyBox=$('waCfgBody');if(!bodyBox)return;
      const t=appr.find(x=>x.name===$('waCfgTpl').value);
      if(!t){bodyBox.innerHTML='<div class="hint">Выберите шаблон — тогда покажем его текст и подстановки.</div>';return;}
      const n=t.body_params||0;
      /* У КНОПКИ-РЕЕСТРА СВОЙ НАБОР ПОЛЕЙ: сообщение одно на партнёра, и поля заказа
         (ФИО, адрес, трек) в нём бессмысленны. Угадывание по тексту здесь тоже не
         применяется — оно обучено на полях заказа и подставило бы, например, «трек»
         там, где нужен список номеров. Поэтому первый пункт пустой: выбрать должен человек. */
      const isReg=waBtnKind(waCfgBtn)==='partner';
      const fieldList=isReg?WA_REG_FIELDS:WA_FIELDS;
      const fieldOpts=sel=>(isReg?`<option value="" ${sel?'':'selected'}>— выберите —</option>`:'')
        +fieldList.map(f=>`<option value="${f[0]}" ${sel===f[0]?'selected':''}>${esc(f[1])}</option>`).join('');
      // Сохранённые подстановки берём только у СВОЕГО шаблона: выбрали в списке другой —
      // у него и параметры другие, и чужая раскладка подставила бы адрес в дату.
      const saved=(t.name===pin.template&&pin.params)?pin.params:null;
      bodyBox.innerHTML=`
        <div class="panel" style="margin:8px 0"><div class="hint" style="white-space:pre-wrap">${esc(t.body_text||'')}</div></div>
        ${isReg?`<div class="hint" style="margin:0 0 8px">Это кнопка-реестр: одно сообщение уходит <b>партнёру</b>
          на номер из его карточки, а не получателю. Подстановки — по партнёру и его заказам за день.
          Список номеров идёт одной строкой через запятую: переводы строки Meta в параметрах не допускает,
          а длинный список сворачивается в «и ещё N».</div>`:''}
        ${n?`<table class="resp-table"><thead><tr><th>Параметр</th><th>Что подставить</th></tr></thead><tbody>${
          Array.from({length:n},(_,i)=>i+1).map(k=>{
            const sel=(saved&&(saved[k]||saved[String(k)]))||(isReg?'':waGuessField(waCtx(t.body_text,k),k));
            const ctx=waCtx(t.body_text,k);
            return `<tr class="open"><td data-label="Параметр"><b>{{${k}}}</b>${ctx?`<small class="cell-time">${esc(ctx)}</small>`:''}</td>
              <td data-label="Что подставить"><select class="wa-cfg" data-k="${k}">${fieldOpts(sel)}</select></td></tr>`;
          }).join('')}</tbody></table>`
          :'<div class="hint">У шаблона нет подстановок — уйдёт как есть.</div>'}`;
    };
    if($('waCfgTpl'))$('waCfgTpl').onchange=drawBody;
    drawBody();
    if($('waCfgSave'))$('waCfgSave').onclick=async()=>{
      const t=appr.find(x=>x.name===$('waCfgTpl').value);
      if(!t){toast('Выберите шаблон');return;}
      const params={};
      $('waCfgPanel').querySelectorAll('.wa-cfg').forEach(s=>{params[s.dataset.k]=s.value;});
      const btn=$('waCfgSave');btn.disabled=true;
      const okSave=await waCfgSave(ck(waCfgBtn),t.name,params);
      btn.disabled=false;
      if(okSave){
        cfg[ck(waCfgBtn)]={template:t.name,params};
        toast(`«${waBtnLabel(waCfgBtn)}» будет слать шаблон ${t.name}`);
        drawBtn();   // чип этой кнопки должен сразу показать новый шаблон
      }
    };
    // Отвязать нужно по-настоящему: кнопку из меню убрать нельзя (она строкой в WA_BUTTONS),
    // а слать по ней старый шаблон после «я это больше не использую» — хуже, чем отказ.
    if($('waCfgClear'))$('waCfgClear').onclick=async()=>{
      if(!confirm(`Отвязать шаблон от «${waBtnLabel(waCfgBtn)}»?\n\nКнопка останется в меню, но будет писать, что шаблон не выбран.`))return;
      const btn=$('waCfgClear');btn.disabled=true;
      const okSave=await waCfgSave(ck(waCfgBtn),'',null);
      btn.disabled=false;
      if(okSave){cfg[ck(waCfgBtn)]={template:'',params:null};toast('Отвязано');drawBtn();}
    };
  };
  drawBtn();
  waQueueRender();
  waReportRender();
}

/* ================= ПАНЕЛЬ ОЧЕРЕДИ (19.10.2026) =================
   Очередь живёт на сервере (db/37), шлёт её планировщик (db/38). Значит в CRM обязательно
   должно быть видно, ЕДЕТ ЛИ ОНА: если расписание не выполнено, строки будут копиться молча,
   и «я отправил, а клиенты ничего не получили» выяснится через сутки.

   Поэтому здесь три числа — в очереди, отправлено, не ушло — и время последней отправки.
   Плюс кнопка «Отправить пачку сейчас»: ею же проверяется связка целиком, не дожидаясь
   следующей минуты. */
const WA_QUEUE_STALE_MIN=5;       // столько ждём, прежде чем сказать «очередь стоит»
async function waQueueRender(){
  const box=$('waQueueBox');if(!box)return;
  box.innerHTML='<div class="panel" style="margin-top:14px"><div class="loading" style="padding:20px">Смотрим очередь…</div></div>';
  const r=await callEdge('kelesu-waba',{action:'queue'});
  if(!$('waQueueBox'))return;
  if(!r||r.error){
    box.innerHTML=`<div class="panel" style="margin-top:14px"><div class="panel-head"><h2>Очередь отправки</h2></div>
      <div class="hint">Не удалось спросить очередь: ${esc((r&&r.error)||'нет ответа')}<br>
      Если это про <b>wa_queue</b> — выполните <b>db/37</b>, а расписание включает <b>db/38</b>.</div></div>`;
    return;
  }
  const q=r.queue||{};
  const left=(q.pending||0)+(q.sending||0);
  const lastMs=r.last_done?Date.parse(r.last_done):0;
  const minAgo=lastMs?Math.round((nowMs()-lastMs)/60000):null;
  // Очередь не пуста, а последняя отправка была давно (или её не было вовсе) — значит
  // планировщик не ходит. Это главное, что надо сказать вслух.
  const stale=left>0&&(minAgo===null||minAgo>WA_QUEUE_STALE_MIN);
  box.innerHTML=`<div class="panel" style="margin-top:14px">
    <div class="panel-head"><h2>Очередь отправки</h2><span class="count">${left}</span></div>
    <div class="stats stats-3">
      <div class="stat"><div class="k">Ждут отправки</div><div class="v">${left}</div></div>
      <div class="stat"><div class="k">Отправлено всего</div><div class="v">${q.sent||0}</div></div>
      <div class="stat"><div class="k">Не ушло всего</div><div class="v">${q.failed||0}</div></div>
    </div>
    <div class="hint" style="margin-top:8px">${r.last_done
      ? `Последняя отправка: ${esc(fmtDateTime?fmtDateTime(r.last_done):String(r.last_done).slice(0,16).replace('T',' '))}`
      : 'Отправок ещё не было'}</div>
    ${stale?`<div class="hint" style="margin-top:8px;color:var(--rust);line-height:1.6">
      <b>Очередь стоит.</b> В ней ${left}, а сервер ничего не отправлял
      ${minAgo===null?'ни разу':`${minAgo} мин`}. Причин три, и все на стороне Supabase:
      не выполнено <b>db/38</b> (расписание); у функции <b>kelesu-waba</b> не выключен
      «Verify JWT» — планировщик приходит без токена сотрудника, и платформа отрезает его
      раньше нашего кода; либо не задан секрет <b>REPORT_KEY</b> — без него проход не может
      позвать следующий, и очередь встаёт ровно на 60 сообщений.
      <br>Кнопка ниже проверяет всю связку за секунды.</div>`:''}
    <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap">
      <button class="btn sm" id="waDrainNow">▶️ Отправить пачку сейчас</button>
      <button class="btn sm ghost" id="waQueueReload">🔄 Обновить</button>
    </div>
    <div class="hint" style="margin-top:8px">Отправляет сервер — вкладку держать открытой не нужно.
      Пачка — до 60 сообщений, и проход сам зовёт следующий, пока очередь не опустеет
      (пауза между сообщениями обязательна: у Kelesu лимит 100 запросов в минуту, то есть
      около минуты на пачку).</div>
  </div>`;
  if($('waQueueReload'))$('waQueueReload').onclick=()=>waQueueRender();
  if($('waDrainNow'))$('waDrainNow').onclick=async()=>{
    const b=$('waDrainNow');b.disabled=true;b.textContent='Отправляем…';
    const d=await callEdge('kelesu-waba',{action:'drain'});
    b.disabled=false;b.textContent='▶️ Отправить пачку сейчас';
    if(!d||d.error)toast('Не получилось: '+((d&&d.error)||'нет ответа'),6000);
    else toast(d.drained?`Ушло ${d.sent||0}, не ушло ${d.failed||0}, осталось ${d.left??'?'}`:'Очередь пуста',6000);
    waQueueRender();waReportRender();
  };
}

/* ================= ОТЧЁТ ПО РАССЫЛКЕ (19.10.2026) =================
   Просьба владельца: «в настройках надо оповещение — сколько ушло, и чтобы такая разбивка:
   модуль Барахолка, WhatsApp оповещение, отправлено 1594, доставлено до клиента 1500,
   столько-то не доставлено по такой-то причине, и прямо как грид, каждый день чтобы
   сохраняло и показывало».

   СОХРАНЯТЬ ОТДЕЛЬНО НИЧЕГО НЕ НАДО, И ЗАДАНИЯ ПО РАСПИСАНИЮ ТОЖЕ: каждую отправку функция
   кладёт строкой в `wa_sends` (db/34), строки не удаляются, и грид считает по журналу на
   лету. Ежедневный снимок был бы вторым источником правды о том же самом — разойдутся, и
   будет не понять, какой верен.

   РАЗБИВКА ПО МОДУЛЮ ЖИВЁТ В САМОМ ЖУРНАЛЕ (`section`, `button` — db/36), а не считается
   join-ом к заказам: раздел известен в момент отправки, а заказ потом могут и удалить —
   счёт за рассылку при этом останется.

   ⚠️ «ДОСТАВЛЕНО» ПОКА НЕ ЗАПОЛНЯЕТСЯ, И ЭТО НЕ ОШИБКА ОТЧЁТА. `status` пишется на момент
   отправки: `sent` или `failed`. «Доставлено» и «прочитано» Meta присылает ПОЗЖЕ, событием
   `message.status`, и приходит оно на вебхук Kelesu — в функцию `kelesu-webhook`, исходника
   которой у нас нет (он только в панели Supabase). Что туда дописать — в конце `db/36`.
   Пока не дописано, в этих колонках стоит прочерк и сказано, почему: «нет данных» и «не
   доставлено» — разные вещи, и путать их в отчёте о платной рассылке нельзя. */
const WA_REP_PAGE=1000;
let waRepDays=14,waRepSec='';   // waRepSec: '' — все разделы, иначе main / baraholka / cpa
// Коды Meta, которые реально встречаются. Текст её ответа длинный и английский, а человеку
// нужно одно: можно ли что-то сделать.
const WA_ERR_HINT=[
  [/132000/, 'не совпало число параметров шаблона'],
  [/131047/, 'окно 24 часа закрыто — нужен шаблон'],
  [/131026/, 'номер не в WhatsApp или не принимает сообщения'],
  [/131049/, 'Meta придержала доставку (слишком часто этому номеру)'],
  [/\b429\b/, 'упёрлись в лимит — повторить позже'],
  [/131053|media/i, 'Meta не приняла вложение'],
];
function waErrLabel(e){
  const t=String(e||'').trim();
  if(!t)return 'без объяснения';
  for(const [re,msg] of WA_ERR_HINT)if(re.test(t))return msg;
  return t.length>70?t.slice(0,70)+'…':t;
}
const WA_SECTION_RU={baraholka:'Jyldam Almaty Baraholka',main:'Jyldam',cpa:'Fullfilment'};

/* ================= ПОВТОР НЕ ДОЛЖЕН СТОИТЬ ВТОРОЙ РАЗ (19.10.2026) =================
   Владелец отправил 1594, а в журнале оказался 251: рассылка оборвалась на шестой пачке.
   1594 сообщения по 700 мс — это 19 минут, и всё это время цикл живёт в ОТКРЫТОЙ вкладке;
   закрыли её, перешли в раздел с перезагрузкой, уснул ноутбук — отправка встала молча.

   Самое дорогое следствие было не в этом, а в том, что повторное нажатие слало бы всё
   заново, включая те 251: сообщения платные, а Meta на повтор не жалуется. Поэтому перед
   отправкой спрашиваем журнал, кому этот шаблон уже уходил, и таких пропускаем.

   СМОТРИМ ПО ПАРЕ «ЗАКАЗ + ШАБЛОН», а не по заказу: «Прибыл заказ» и «Курьерское
   оповещение» по одному заказу — это два разных уведомления, и второе не должно отмениться
   из-за первого. Отказавшиеся (`status='failed'`) не считаются отправленными — их как раз
   и надо повторить. */
async function waAlreadySent(ids,template){
  const done=new Set();
  let last='';                  // когда этот шаблон уходил в последний раз — для окна повтора
  for(let i=0;i<ids.length;i+=100){
    const part=ids.slice(i,i+100);
    const {data,error}=await sb.from('wa_sends').select('order_id,status,created_at')
      .eq('template',template).in('order_id',part);
    if(error)return {error:dbErrText?dbErrText(error):(error.message||'ошибка запроса')};
    (data||[]).forEach(r=>{if(r.order_id&&r.status!=='failed'){
      done.add(r.order_id);
      if(r.created_at&&r.created_at>last)last=r.created_at;
    }});
  }
  return {done,last};
}
/* ПОВТОР РАССЫЛКИ — ЯВНЫЙ ВЫБОР, А НЕ ОБХОД ЗАЩИТЫ (просьба владельца 11.11.2026: «бывает,
   что при рассылке у нас в Келесу не уходит из-за оплаты, поэтому дай кнопку повторно
   отправить — не так, что уже уходили и всё, а ещё отправить»).

   Почему защита вообще мешала: журнал считает сообщение отправленным, когда его ПРИНЯЛ
   Kelesu. Если у Kelesu кончились деньги, до клиента оно не доходит, а у нас стоит
   «отправлено» — и повторить было нечем, кроме другого шаблона.

   По умолчанию всё как раньше: основная кнопка шлёт только тем, кому не уходило. Повтор —
   вторая кнопка с числом ПЛАТНЫХ сообщений прямо на ней. Возвращает 'fresh', 'all' или
   null (отмена). Тот же приём, что окно отправки в KET (`ketSendPlanModal`). */
function waRepeatChoice(o){
  // o: {label, fresh, again, last, who, whoAgain, extra}
  const total=o.fresh+o.again;
  return new Promise(resolve=>{
    const ov=showInfo('💬 '+o.label,`
      <div class="panel" style="margin-bottom:12px"><div style="padding:14px 18px">
        <div style="margin-bottom:4px">Ещё не получали: <b>${o.fresh}</b></div>
        <div>Уже уходило: <b style="color:var(--rust)">${o.again}</b>${
          o.last?` <span style="color:var(--muted)">· последний раз ${esc(fmtDateTime(o.last))}</span>`:''}</div>
        <div class="hint" style="margin-top:10px;line-height:1.55">«Уже уходило» значит, что сообщение
          <b>принял Kelesu</b>. Дошло ли оно до ${esc(o.whoAgain||'клиента')} — журнал не знает: если у Kelesu
          не было оплаты, оно могло не уйти дальше.<br>
          Повтор — это ещё <b>${o.again}</b> платных ${waPlural(o.again)}. Если прошлые всё-таки дошли,
          ${esc(o.who||'клиент')} получит второе такое же.</div>
        ${o.extra?`<div class="hint" style="margin-top:10px">${o.extra}</div>`:''}
      </div></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn primary" id="waRepFresh"${o.fresh?'':' disabled'}>Отправить только новым (${o.fresh})</button>
        <button class="btn ghost" id="waRepAll">${o.fresh
          ?`Отправить всем ${total}, включая ${o.again} повторно`
          :`Отправить повторно (${o.again})`}</button>
      </div>`,{closeLabel:'Отмена',wide:true});
    let done=false;
    const onEsc=e=>{if(e.key==='Escape')finish(null);};
    function finish(v){
      if(done)return;done=true;
      document.removeEventListener('keydown',onEsc);
      if(document.body.contains(ov))closeTopModal();
      resolve(v);
    }
    document.addEventListener('keydown',onEsc);
    if($('waRepFresh'))$('waRepFresh').onclick=()=>finish('fresh');
    if($('waRepAll'))$('waRepAll').onclick=()=>finish('all');
    ov.querySelector('.x').addEventListener('click',()=>finish(null));
    const cl=ov.querySelector('[data-close]');
    if(cl)cl.addEventListener('click',()=>finish(null));
    ov.addEventListener('click',e=>{if(e.target===ov)finish(null);});
  });
}
/* Повтор сработает, только если выложена версия `kelesu-waba`, которая его понимает:
   старая молча пропустит всех «уже получавших», и со стороны это выглядело бы как
   «кнопка не работает». Новая отвечает полем `forced`. */
const WA_OLD_FN_HINT='Повтор не сработал: на сервере выложена прежняя версия функции'
  +' <b>kelesu-waba</b>, она про повтор не знает и пропустила всех, кому уже уходило.'
  +' Перевыложите функцию (версия 2026-11-11.1) и нажмите ещё раз.';
/* Полоса хода отправки. Тост живёт 2,2 секунды и внизу экрана — на девятнадцать минут
   работы этого мало, а человеку надо видеть, что процесс идёт и вкладку закрывать нельзя.
   Ровно по этой причине 1594 и оборвались незамеченными. */
function waProgress(txt){
  let el=$('waProg');
  if(!txt){if(el)el.remove();return;}
  if(!el){el=document.createElement('div');el.id='waProg';el.className='wa-prog';document.body.appendChild(el);}
  el.textContent=txt;
}
/* «23 минуты» понятнее, чем «1343 сообщения по 0,7 секунды». Считаем по темпу ОЧЕРЕДИ:
   планировщик берёт до 60 строк в минуту (пауза 700 мс обязательна — лимит Kelesu). */
const WA_PER_MIN=60;
function waEta(n){
  if(n<=WA_PER_MIN)return `${Math.max(5,Math.round(n*0.75))} сек`;
  const min=Math.ceil(n/WA_PER_MIN);
  return min<60?`${min} мин`:`${(min/60).toFixed(1)} ч`;
}
async function waReportLoad(days){
  const from=new Date(nowMs()-days*86400000).toISOString();
  const rows=[];
  for(let i=0;;i+=WA_REP_PAGE){
    const {data,error}=await sb.from('wa_sends')
      .select('created_at,section,button,template,status,error,order_id,order_code')
      .gte('created_at',from).order('created_at',{ascending:false})
      .range(i,i+WA_REP_PAGE-1);
    if(error)return {error:dbErrText?dbErrText(error):(error.message||'ошибка запроса')};
    rows.push(...(data||[]));
    if(!data||data.length<WA_REP_PAGE)break;
  }
  return {rows};
}
async function waReportRender(){
  const box=$('waRepBox');if(!box)return;
  box.innerHTML='<div class="panel" style="margin-top:14px"><div class="loading" style="padding:24px">Считаем по журналу рассылки…</div></div>';
  const res=await waReportLoad(waRepDays);
  if(!$('waRepBox'))return;                        // ушли с вкладки, пока считали
  const days=[7,14,30,90];
  const head=`<div class="panel-head"><h2>Что уходило — по дням</h2>
      <span class="count">${res.rows?res.rows.length:0}</span></div>
    <div class="filters" style="padding:0;margin:0 0 10px;gap:8px">
      ${days.map(d=>`<button type="button" class="btn sm ${d===waRepDays?'primary':'ghost'}" data-warepd="${d}">${d} дней</button>`).join('')}
      <button type="button" class="btn sm ghost" id="waRepReload">🔄 Обновить</button>
    </div>`;
  const wrap=inner=>{box.innerHTML=`<div class="panel" style="margin-top:14px">${head}${inner}</div>`;waReportBind();};
  if(res.error){
    wrap(`<div class="empty" style="padding:20px"><div class="big">Журнал не прочитан</div>
      <p>${esc(res.error)}</p>
      <p class="hint">Если таблицы нет — выполните <b>db/34</b>, а колонки разбивки добавляет <b>db/36</b>.</p></div>`);
    return;
  }
  const rows=res.rows;
  if(!rows.length){
    wrap(`<div class="empty" style="padding:20px"><div class="big">За этот период рассылок не было</div>
      <p class="hint">Журнал хранит каждую отправку — выберите период побольше.</p></div>`);
    return;
  }
  // Группируем по дню + разделу + кнопке: ровно та разбивка, которую просил владелец.
  /* ДОСЛАНО ПОЗЖЕ: отказ, после которого тому же заказу тем же шаблоном сообщение всё-таки ушло, —
     клиент его получил. Иначе «Не ушло» висит в таблице и после повтора (вопрос владельца 15.12.2026). */
  const okKey=new Set();
  rows.forEach(r=>{if(!(r.status==='failed'||r.error))okKey.add((r.order_id||r.order_code||'')+'|'+(r.template||''));});
  const secStat={};
  rows.forEach(r=>{const k=r.section||'?',x=secStat[k]||(secStat[k]={sent:0,fail:0,left:0});
    if(r.status==='failed'||r.error){x.fail++;if(!okKey.has((r.order_id||r.order_code||'')+'|'+(r.template||'')))x.left++;}else x.sent++;});
  const g={};
  rows.filter(r=>!waRepSec||(r.section||'?')===waRepSec).forEach(r=>{
    const day=typeof localDay==='function'?localDay(r.created_at):String(r.created_at||'').slice(0,10);
    const key=day+'|'+(r.section||'?')+'|'+(r.button||'?')+'|'+(r.template||'');
    const c=g[key]||(g[key]={day,section:r.section||'',button:r.button||'',template:r.template||'',
      sent:0,deliv:0,read:0,fail:0,left:0,err:{}});
    /* «ОТПРАВЛЕНО» — ЭТО ПРИНЯТЫЕ Meta, А НЕ ВСЕ ПОПЫТКИ. Сначала считались все подряд, и
       в строке выходило «отправлено 1608 · не ушло 14» — то есть четырнадцать штук были
       посчитаны дважды. Владелец и формулировал иначе: «отправлено 1594, доставлено 1500,
       столько-то не доставлено». Теперь столбцы складываются: принято + не ушло = попыток. */
    const failed=(r.status==='failed'||!!r.error);
    if(failed){c.fail++;const k=waErrLabel(r.error);c.err[k]=(c.err[k]||0)+1;
      if(!okKey.has((r.order_id||r.order_code||'')+'|'+(r.template||'')))c.left++;}
    else c.sent++;
    if(r.status==='read'){c.read++;c.deliv++;}
    else if(r.status==='delivered')c.deliv++;
  });
  const list=Object.values(g).sort((a,b)=>b.day.localeCompare(a.day)
    ||String(a.section).localeCompare(String(b.section))||String(a.button).localeCompare(String(b.button)));
  const tot=list.reduce((t,c)=>({sent:t.sent+c.sent,deliv:t.deliv+c.deliv,read:t.read+c.read,fail:t.fail+c.fail,left:t.left+c.left}),
    {sent:0,deliv:0,read:0,fail:0,left:0});
  const num=n=>n.toLocaleString('ru-RU');
  const secBadge=k=>`<span class="wa-sec wa-sec-${esc(k||'x')}">${esc(WA_SECTION_RU[k]||'не записан')}</span>`;
  const failCell=c=>!c.fail?'0':`<b style="color:${c.left?'var(--rust)':'inherit'}">${num(c.fail)}</b>`
    +(c.left<c.fail?`<div class="wh-cat" style="color:#2e7d32">дослано позже: ${num(c.fail-c.left)}</div>`:'')
    +(c.left?`<div class="wh-cat" style="color:var(--rust)">так и не ушло: ${num(c.left)}</div>`:'');
  const secCards=['main','baraholka','cpa'].map(k=>{const x=secStat[k]||{sent:0,fail:0,left:0};
    return `<button type="button" class="wa-seccard${waRepSec===k?' on':''}" data-wasec="${k}">${secBadge(k)}
      <div class="wa-sc-n">${num(x.sent)}</div><div class="wa-sc-l">отправлено</div>
      <div class="wa-sc-f">${x.left?`<b style="color:var(--rust)">не дошло: ${num(x.left)}</b>`:'всё дошло'}${x.fail>x.left?` · дослано: ${num(x.fail-x.left)}`:''}</div></button>`;}).join('');
  /* ПРОЧЕРК СЧИТАЕТСЯ ПО СТРОКЕ, А НЕ ПО ПЕРИОДУ. Сначала флаг был один на весь отчёт, и
     стоило одному дню получить статусы — у всех остальных вместо прочерка вставал «0», то
     есть «ничего не доставлено». А это разные вещи: пока вебхук не дописывает статус, у
     строки его нет вовсе. День, в который и правда не доставили ничего, от дня без данных
     отличить нечем — Meta события «не доставлено» не присылает вовсе (отказ приходит сразу
     и считается в «Не ушло»), поэтому прочерк здесь честнее нуля. */
  const noData=list.some(c=>!c.deliv&&!c.read);
  const cell=(n,on)=>on?`<b>${num(n)}</b>`:'<span class="wh-cat" title="Meta присылает статус доставки отдельным событием — см. примечание">—</span>';
  const body=list.map(c=>`<tr class="open">
      <td data-label="Дата">${esc(fmtDate(c.day))}</td>
      <td data-label="Раздел">${secBadge(c.section)}</td>
      <td data-label="Кнопка">${esc(c.button?(typeof waBtnLabel==='function'?waBtnLabel(c.button):c.button):'не записана')}</td>
      <td data-label="Шаблон"><span class="wh-cat">${esc(c.template||'—')}</span>${c.button==='arrived'&&c.section!=='baraholka'?'<div class="wh-cat" style="font-size:11px">общий шаблон «Прибыл заказ»</div>':''}</td>
      <td data-label="Отправлено"><b>${num(c.sent)}</b></td>
      <td data-label="Доставлено">${cell(c.deliv,c.deliv>0||c.read>0)}</td>
      <td data-label="Прочитано">${cell(c.read,c.deliv>0||c.read>0)}</td>
      <td data-label="Не ушло">${failCell(c)}</td>
      <td data-label="Почему не ушло">${Object.keys(c.err).length
        ? Object.entries(c.err).sort((a,b)=>b[1]-a[1]).map(([k,n])=>`<div class="wh-cat">${esc(k)} — ${num(n)}</div>`).join('')
        : '<span class="wh-cat">—</span>'}</td>
    </tr>`).join('');
  wrap(`<div class="wa-seccards">${secCards}${waRepSec?`<button type="button" class="btn sm ghost" data-wasec="">✕ Все разделы</button>`:''}</div>
    <div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Дата</th><th>Раздел</th><th>Кнопка</th><th>Шаблон</th><th>Отправлено</th>
      <th>Доставлено</th><th>Прочитано</th><th>Не ушло</th><th>Почему не ушло</th></tr></thead>
      <tbody>${body}<tr class="open" style="font-weight:700;background:var(--bg)">
        <td data-label="Дата">Итого</td><td data-label="Раздел">${waRepSec?secBadge(waRepSec)+' · ':''}за ${waRepDays} дней</td><td></td><td></td>
        <td data-label="Отправлено">${num(tot.sent)}</td>
        <td data-label="Доставлено">${cell(tot.deliv,tot.deliv>0)}</td>
        <td data-label="Прочитано">${cell(tot.read,tot.deliv>0)}</td>
        <td data-label="Не ушло">${failCell(tot)}</td><td></td></tr></tbody></table></div>
    ${!noData?'':`<div class="hint" style="margin-top:10px;line-height:1.6">
      <b>Про «Доставлено» и «Прочитано»:</b> прочерк означает «нет данных», а НЕ «не доставлено».
      Отправку подтвердила Meta, а статус доставки она присылает позже отдельным событием
      <b>message.status</b> — оно приходит на вебхук Kelesu, в функцию <b>kelesu-webhook</b>,
      и пока та не дописывает статус в журнал, взять его неоткуда. Что именно туда добавить —
      написано в конце <b>db/36</b>.</div>`}
    <div class="hint" style="margin-top:6px">Журнал хранит каждую отправку и не чистится — отдельного
      ежедневного сохранения не нужно, грид считает по нему за любой период.</div>`);
}
function waReportBind(){
  document.querySelectorAll('[data-warepd]').forEach(b=>{
    b.onclick=()=>{waRepDays=+b.dataset.warepd||14;waReportRender();};
  });
  if($('waRepReload'))$('waRepReload').onclick=()=>waReportRender();
  document.querySelectorAll('[data-wasec]').forEach(b=>{
    b.onclick=()=>{const k=b.dataset.wasec||'';waRepSec=(waRepSec===k?'':k);waReportRender();};
  });
}
