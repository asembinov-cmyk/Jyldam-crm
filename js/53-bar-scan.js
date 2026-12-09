/* ==================== БАРАХОЛКА: ЗАКАЗЫ ПО ШТРИХ-КОДУ (09.12.2026) ====================
   Просьба владельца: заказы Барахолки создаются не от фото, а сканированием.
   1) Курьер-заборщик в заявке Барахолки жмёт «📷 Сканировать посылки» и пикает штрих-код
      трек-номера каждой посылки — на каждый код создаётся заказ этой заявки с этим треком
      (сначала заполняются пустые заказы заявки, потом создаются новые). Фото не нужно.
   2) В «Заполнении» у ветки Барахолки вместо «Взять следующий» — поле «Отсканируйте трек-номер»:
      оператор пикает штрих-код посылки, система берёт ЭТОТ заказ (захват, как у «Взять
      следующий») и открывает его карточку.
   Камера: BarcodeDetector, где он есть (Chrome, Android), иначе ZXing с CDN — как в «Сортировке».
   Сканер-пистолет (USB) работает как клавиатура: печатает код в поле и жмёт Enter. */

const BAR_SCAN_SAME_MS = 2500;      // тот же код повторно в течение этого времени не считается

function barScanKey(raw){
  const k = typeof impTrackKey === 'function' ? impTrackKey(raw) : String(raw || '').replace(/\s+/g, '').toUpperCase();
  return k;
}
function barScanProblem(key){ return typeof barTrackProblem === 'function' ? barTrackProblem(key) : (key ? '' : 'пусто'); }

// короткий сигнал и вибрация: камера у уха не нужна, но «пикнуло» сканирующему важно
function barScanBeep(ok){
  try{ if(navigator.vibrate) navigator.vibrate(ok ? 60 : [80, 60, 80]); }catch(e){}
  try{
    const C = window.AudioContext || window.webkitAudioContext; if(!C) return;
    const ctx = barScanBeep._c || (barScanBeep._c = new C());
    if(ctx.state === 'suspended') ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = ok ? 1250 : 330; o.type = 'square';
    g.gain.setValueAtTime(0.08, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + (ok ? 0.12 : 0.3));
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + (ok ? 0.13 : 0.32));
  }catch(e){}
}

/* Камера в контейнере box. onCode(raw) зовётся на каждый новый код; пока onCode выполняется
   (возвращает Promise), новые коды не принимаются. Возвращает {stop}. Камера гаснет и сама,
   когда контейнер убран со страницы (окно закрыли крестиком). */
function barCamStart(box, onCode, opts){
  opts = opts || {};
  let stream = null, timer = null, reader = null, stopped = false, busy = false, last = '', lastAt = 0;
  const stop = () => {
    if(stopped) return; stopped = true;
    if(timer){ clearInterval(timer); timer = null; }
    if(reader){ try{ reader.reset(); }catch(e){} reader = null; }
    if(stream){ stream.getTracks().forEach(t => { try{ t.stop(); }catch(e){} }); stream = null; }
    if(box && box.isConnected) box.innerHTML = '';
    if(opts.onStop) opts.onStop();
  };
  const take = async raw => {
    if(stopped || busy) return;
    const code = String(raw || '').trim(); if(!code) return;
    const now = Date.now();
    if(code === last && now - lastAt < BAR_SCAN_SAME_MS) return;
    last = code; lastAt = now; busy = true;
    try{ await onCode(code); }catch(e){ console.error('bar scan', e); }
    finally{ busy = false; lastAt = Date.now(); }
  };
  box.innerHTML = `
    <div style="border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#000;position:relative">
      <video playsinline muted style="width:100%;display:block;max-height:260px;object-fit:cover"></video>
      <div style="position:absolute;inset:22% 8%;border:2px solid rgba(255,255,255,.9);border-radius:8px;pointer-events:none"></div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:6px">
      <span class="hint" data-camhint>Включаем камеру…</span>
      <button type="button" class="btn ghost sm" data-camstop>Выключить камеру</button>
    </div>`;
  const video = box.querySelector('video'), hint = box.querySelector('[data-camhint]');
  box.querySelector('[data-camstop]').onclick = stop;
  const watch = setInterval(() => { if(!box.isConnected){ clearInterval(watch); stop(); } if(stopped) clearInterval(watch); }, 1000);
  (async () => {
    try{ stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } } }); }
    catch(e){
      console.error('камера', e);
      box.innerHTML = `<p class="hint" style="color:var(--rust)">Камера недоступна: ${esc(String(e && e.message || e))}. Разрешите камеру для сайта или вводите код в поле.</p>`;
      stopped = true; if(opts.onStop) opts.onStop(); return;
    }
    if(stopped){ stream.getTracks().forEach(t => t.stop()); return; }
    video.srcObject = stream;
    try{ await video.play(); }catch(e){}
    if(hint) hint.textContent = 'Наведите камеру на штрих-код';
    if('BarcodeDetector' in window){
      let det = null;
      try{
        const have = await window.BarcodeDetector.getSupportedFormats();
        const formats = ['code_128', 'code_39', 'ean_13', 'itf', 'qr_code'].filter(f => have.includes(f));
        if(formats.length) det = new window.BarcodeDetector({ formats });
      }catch(e){ console.error('BarcodeDetector', e); }
      if(det){
        timer = setInterval(async () => {
          if(stopped || busy) return;
          try{ const f = await det.detect(video); if(f && f.length && f[0].rawValue) take(f[0].rawValue); }catch(e){}
        }, 250);
        return;
      }
    }
    if(hint) hint.textContent = 'Готовим сканер…';
    try{ await loadScriptOnce('https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'); }catch(e){}
    if(stopped) return;
    if(!window.ZXing){ if(hint) hint.textContent = 'Сканер не загрузился — вводите код в поле'; return; }
    if(hint) hint.textContent = 'Наведите камеру на штрих-код';
    reader = new window.ZXing.BrowserMultiFormatReader();
    reader.decodeFromStream(stream, video, res => { if(res && res.getText) take(res.getText()); });
  })();
  return { stop };
}

/* ---------- 1) КУРЬЕР: «Сканировать посылки» в заявке Барахолки ---------- */
function barPickupIsBar(p){ return !!(p && typeof pickupIsBaraholka === 'function' && pickupIsBaraholka(p)); }
// пустой заказ заявки — без трека, фото, данных: его и занимает отсканированный трек
function barPickupBlank(o){
  return !String(o.track || '').trim() && !(typeof pickupPhotos === 'function' && pickupPhotos(o).length)
    && !String(o.client || '').trim() && !o.filled_at && !(typeof orderFromChat === 'function' && orderFromChat(o));
}
async function barPickupAddTrack(p, raw){
  const key = barScanKey(raw);
  const prob = barScanProblem(key);
  if(prob) return { ok: false, key, msg: prob };
  // трек уже есть у какого-то заказа? — спрашиваем базу (в памяти не всё)
  const { data: ex, error: exErr } = await sb.from('orders').select('id,code,pickup_id').ilike('track', key).limit(1);
  if(exErr) return { ok: false, key, msg: 'нет связи с базой — отсканируйте ещё раз' };
  if(ex && ex.length){
    const e = ex[0];
    return { ok: false, dup: true, key, msg: e.pickup_id === p.id ? `уже отсканирован — заказ #${e.code}` : `этот трек уже стоит у заказа #${e.code}` };
  }
  const blank = (S.orders || []).find(o => o.pickup_id === p.id && barPickupBlank(o));
  if(blank){
    const { data: u, error } = await sb.from('orders').update({ track: key }).eq('id', blank.id).select();
    if(error || !u || !u.length) return { ok: false, key, msg: error ? (typeof dbErrText === 'function' ? dbErrText(error) : error.message) : 'заказ не обновился' };
    Object.assign(blank, u[0]);
    return { ok: true, key, order: blank };
  }
  const row = buildPickupOrderRows(p, 1)[0];
  row.track = key;
  const made = await insertOrderRows([row]);
  if(!made.length) return { ok: false, key, msg: 'заказ не создался' };
  const cnt = (S.orders || []).filter(o => o.pickup_id === p.id).length;
  if(cnt > (parseInt(p.orders || '0', 10) || 0)){
    const { data: pu } = await sb.from('pickups').update({ orders: cnt }).eq('id', p.id).select();
    if(pu && pu[0]) Object.assign(p, pu[0]); else p.orders = cnt;
  }
  return { ok: true, key, order: made[0], created: true };
}

function barPickupScanModal(pickupId, onDone){
  const p = (S.pickups || []).find(x => x.id === pickupId); if(!p) return;
  const done = [];   // отсканированные в этом окне
  let cam = null, busy = false;
  const listHtml = () => done.length
    ? done.slice().reverse().map(d => `<div class="bsc-row ${d.ok ? 'ok' : 'bad'}"><b>${esc(d.key || '—')}</b><span>${d.ok ? ('✓ заказ #' + esc(d.order.code) + (d.created ? ' создан' : '')) : esc(d.msg)}</span></div>`).join('')
    : '<div class="hint" style="padding:8px 0">Пока ничего не отсканировано.</div>';
  const cnt = () => (S.orders || []).filter(o => o.pickup_id === pickupId && String(o.track || '').trim()).length;
  const ov = showInfo('Сканирование посылок · ' + (p.name || ''), `
    <div class="bsc">
      <div class="bsc-top"><div>Заказов с трек-номером в заявке: <b id="bscCnt">${cnt()}</b></div>
        <div class="hint">Сканируйте штрих-код трек-номера на каждой посылке — заказ создастся сам. Фото не нужно.</div></div>
      <div class="bsc-in"><input id="bscInp" placeholder="Трек-номер (сканер или вручную) и Enter" autocomplete="off" autocapitalize="characters" spellcheck="false">
        <button type="button" class="btn primary" id="bscCam">📷 Камера</button></div>
      <div id="bscCamBox" style="margin-top:10px"></div>
      <div id="bscMsg" class="bsc-msg"></div>
      <div class="bsc-list" id="bscList">${listHtml()}</div>
    </div>`, { closeLabel: 'Готово', beforeClose: () => { if(cam) cam.stop(); if(onDone) onDone(); return true; } });
  const wrap = ov || document.querySelector('.overlay:last-child');
  const $w = s => wrap.querySelector(s);
  const paint = r => {
    const m = $w('#bscMsg');
    if(m){ m.className = 'bsc-msg ' + (r.ok ? 'ok' : 'bad'); m.textContent = r.ok ? `✓ ${r.key} — заказ #${r.order.code}${r.created ? ' создан' : ''}` : `✕ ${r.key ? r.key + ' — ' : ''}${r.msg}`; }
    const l = $w('#bscList'); if(l) l.innerHTML = listHtml();
    const c = $w('#bscCnt'); if(c) c.textContent = cnt();
  };
  const handle = async raw => {
    if(busy) return; busy = true;
    try{
      const r = await barPickupAddTrack(p, raw);
      done.push(r); barScanBeep(r.ok); paint(r);
    } finally { busy = false; }
  };
  const inp = $w('#bscInp');
  inp.onkeydown = async e => {
    if(e.key !== 'Enter') return;
    e.preventDefault();
    const v = inp.value; inp.value = '';
    if(v.trim()) await handle(v);
    inp.focus();
  };
  const camBtn = $w('#bscCam');
  camBtn.onclick = () => {
    if(cam){ cam.stop(); return; }
    camBtn.textContent = '⏹ Выключить камеру';
    cam = barCamStart($w('#bscCamBox'), handle, { onStop: () => { cam = null; if(camBtn.isConnected) camBtn.textContent = '📷 Камера'; } });
  };
  // на телефоне сразу камера (сканера-пистолета там нет), на компьютере — курсор в поле
  if(window.matchMedia && window.matchMedia('(pointer:coarse)').matches) camBtn.click();
  else setTimeout(() => inp.focus(), 60);
}

/* ---------- 2) «ЗАПОЛНЕНИЕ», ветка Барахолки: заказ по штрих-коду ---------- */
function barFillScanHtml(free){
  return `<div class="fill-take bar-fill-scan">
    <div class="bfs-in"><input id="barFillInp" placeholder="Отсканируйте трек-номер посылки — откроется её заказ" autocomplete="off" autocapitalize="characters" spellcheck="false">
      <button type="button" class="btn" id="barFillCam">📷 Камера</button></div>
    <span>${free ? `ждут заполнения: ${free}` : 'незаполненных заказов нет'}</span>
    <div id="barFillCamBox" style="width:100%"></div>
  </div>`;
}
let _barFillBusy = false;
async function barFillByTrack(raw){
  if(_barFillBusy) return false;
  const key = barScanKey(raw);
  const prob = barScanProblem(key);
  if(prob){ barScanBeep(false); toast('Трек-номер не подходит: ' + prob, 6000); return false; }
  _barFillBusy = true;
  try{
    const { data, error } = await sb.from('orders').select('*').ilike('track', key).limit(2);
    if(error){ barScanBeep(false); toast('Нет связи с базой — отсканируйте ещё раз'); return false; }
    if(!data || !data.length){ barScanBeep(false); toast(`Заказа с трек-номером ${key} нет — курьер ещё не отсканировал эту посылку`, 7000); return false; }
    const row = data[0];
    const i = (S.orders || []).findIndex(x => x.id === row.id);
    if(i >= 0) Object.assign(S.orders[i], row); else S.orders.unshift(row);
    const o = i >= 0 ? S.orders[i] : row;
    if(!isBaraholkaOrder(o)){ barScanBeep(false); toast(`Трек ${key} — это заказ #${o.code} не Барахолки`, 6000); return false; }
    if(o.filled_at || String(o.client || '').trim()){
      barScanBeep(false);
      toast(`Заказ #${o.code} уже заполнен${o.filled_by_name ? ' — ' + o.filled_by_name : ''}`, 6000);
      orderModal(o.id); return true;
    }
    if(fillClaimAlive(o) && o.claimed_by !== (S.me && S.me.id)){
      barScanBeep(false); toast(`Заказ #${o.code} сейчас заполняет ${o.claimed_by_name || 'другой сотрудник'}`, 6000); return false;
    }
    if(!fillIsMine(o)){
      const got = await fillTryClaim([o]);
      if(!got){ barScanBeep(false); toast('Не удалось взять заказ — его только что взял коллега', 6000); return false; }
    }
    barScanBeep(true);
    renderFilling();
    orderModal(o.id);
    return true;
  } finally { _barFillBusy = false; }
}
function barFillScanBind(){
  const inp = $('barFillInp'); if(!inp) return;
  inp.onkeydown = async e => {
    if(e.key !== 'Enter') return;
    e.preventDefault();
    const v = inp.value; inp.value = '';
    if(v.trim()) await barFillByTrack(v);
  };
  inp.onkeyup = e => e.stopPropagation();
  inp.onkeypress = e => e.stopPropagation();
  const btn = $('barFillCam');
  if(btn) btn.onclick = () => {
    if(barFillScanBind._cam){ barFillScanBind._cam.stop(); return; }
    btn.textContent = '⏹ Выключить камеру';
    barFillScanBind._cam = barCamStart($('barFillCamBox'), async raw => {
      const ok = await barFillByTrack(raw);
      if(ok && barFillScanBind._cam) barFillScanBind._cam.stop();
    }, { onStop: () => { barFillScanBind._cam = null; const b = $('barFillCam'); if(b) b.textContent = '📷 Камера'; } });
  };
  // сканер-пистолет печатает в поле — курсор держим там, пока не открыта карточка
  if(!document.querySelector('.overlay') && !(window.matchMedia && window.matchMedia('(pointer:coarse)').matches))
    setTimeout(() => { const el = $('barFillInp'); if(el && !document.querySelector('.overlay') && document.activeElement && !document.activeElement.matches('input,textarea,select')) el.focus(); }, 50);
}
