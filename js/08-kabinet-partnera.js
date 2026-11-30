
/* ================= КАБИНЕТ ПАРТНЁРА (вход по QR-ссылке ?p=НОМЕР) ================= */
// логотип кабинета партнёра — одна копия на файл; раньше та же картинка на 20 КБ
// была вставлена четырьмя копиями подряд, это 61 КБ лишнего веса у каждого открытия
const PCAB_LOGO_SRC='data:image/png;base64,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';
// (переменная _partnerQR объявлена в начале скрипта)
// единое окно партнёра в базу — через Edge Function partner-cabinet
async function callPartnerCabinet(action,payload){
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/partner-cabinet`,{
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':SUPABASE_ANON,'Authorization':'Bearer '+SUPABASE_ANON},
      body:JSON.stringify(Object.assign({action,qr_code:_partnerQR},payload||{})),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok)return {error:out.error||('Ошибка '+res.status)};
    return out;
  }catch(e){return {error:String(e&&e.message||e)};}
}
async function openPartnerCabinet(code){
  hideSplash();
  _partnerQR=String(code||'').trim();
  const r=await callPartnerCabinet('init');
  if(r.error||!r.partner){
    document.body.innerHTML=`<div class="pcab-err">Кабинет не найден.<br><small>Проверьте ссылку или QR-код.</small></div>`;
    return;
  }
  // справочники из ответа функции
  const d=r.dirs||{};
  S.delivery=d.delivery_types||[];S.statuses=d.statuses||[];S.orderStatuses=d.order_statuses||[];
  S.courier_cities=d.courier_cities||[];S.cities=d.cities||[];
  renderPartnerCabinet(r.partner);
}

async function loadPartnerDirs(){
  // справочники уже загружены в openPartnerCabinet через init; оставлено для совместимости
  return (S.delivery||[]).length>0;
}

function renderPartnerCabinet(partner){
  S.__partner=partner;
  if(!partner.__pf)partner.__pf={from:'',to:''};
  if(!partner.__tab)partner.__tab='home';
  document.body.innerHTML=`
  <div class="pcab" id="pcabRoot">
    <div class="pcab-view" id="pcabView"></div>
  </div>
  <nav class="pcab-nav" id="pcabNav">
    <button class="pcab-nav-btn" data-ptab="home"><span class="pn-ic">🏠</span><span>Главная</span></button>
    <button class="pcab-nav-btn" data-ptab="orders"><span class="pn-ic">📦</span><span>Заказы</span></button>
    <button class="pcab-nav-btn" data-ptab="pickups"><span class="pn-ic">🚚</span><span>Заборы</span></button>
    <button class="pcab-nav-btn" data-ptab="stock"><span class="pn-ic">📦</span><span>Склад</span></button>
    <button class="pcab-nav-btn" data-ptab="profile"><span class="pn-ic">👤</span><span>Профиль</span></button>
  </nav>
  <a class="wa-fab" href="https://wa.me/77072109898" target="_blank" rel="noopener" aria-label="Служба поддержки WhatsApp">
    <svg viewBox="0 0 32 32" width="26" height="26" fill="#fff"><path d="M16 3C9.4 3 4 8.4 4 15c0 2.1.6 4.2 1.6 6L4 29l8.2-1.6c1.7.9 3.6 1.4 5.6 1.4h.2c6.6 0 12-5.4 12-12S22.6 3 16 3zm0 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-4.3.8.8-4.2-.3-.4C5.9 18.6 5.4 16.8 5.4 15 5.4 9.2 10.2 4.4 16 4.4S26.6 9.2 26.6 15 21.8 24.8 16 24.8zm5.9-7.4c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.2-1.4-.5-2.6-1.6-1-.9-1.6-1.9-1.8-2.3-.2-.3 0-.5.1-.7.1-.1.3-.3.4-.5.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5 0-.1-.7-1.7-1-2.3-.3-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.2.2 2.1 3.3 5.2 4.6.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.9-.8 2.1-1.5.3-.7.3-1.4.2-1.5-.1-.2-.3-.2-.6-.4z"/></svg>
    <span>Служба поддержки</span>
  </a>`;
  // навигация по вкладкам
  document.querySelectorAll('[data-ptab]').forEach(b=>{
    b.classList.toggle('active',b.dataset.ptab===partner.__tab);
    b.onclick=()=>{partner.__tab=b.dataset.ptab;renderPartnerTab(partner);
      document.querySelectorAll('[data-ptab]').forEach(x=>x.classList.toggle('active',x.dataset.ptab===partner.__tab));};
  });
  renderPartnerTab(partner);
}

// отрисовка активной вкладки кабинета партнёра
function renderPartnerTab(partner){
  const v=$('pcabView');if(!v)return;
  const tab=partner.__tab||'home';
  if(tab==='home')return renderPTabHome(partner);
  if(tab==='orders')return renderPTabOrders(partner);
  if(tab==='pickups')return renderPTabPickups(partner);
  if(tab==='profile')return renderPTabProfile(partner);
  if(tab==='stock')return renderPTabStock(partner);
}

function renderPTabStock(partner){
  const v=$('pcabView');
  v.innerHTML=`<div class="pcab-hist"><div class="pcab-hist-h">Мои товары на складе</div><div id="pcabStock" class="pcab-list"><div class="pcab-empty">Загрузка…</div></div></div>`;
  callPartnerCabinet('wms_stock').then(r=>{
    const box=$('pcabStock');if(!box)return;
    const rows=(r&&r.rows)||[];
    if(r&&r.error){box.innerHTML=`<div class="pcab-empty">${esc(r.error)}</div>`;return;}
    if(!rows.length){box.innerHTML='<div class="pcab-empty">На складе пока нет ваших товаров</div>';return;}
    box.innerHTML=rows.map(x=>`<div class="pcab-ord"><div class="pcab-ord-h"><b>${esc(x.name||'—')}</b><span>${esc(x.warehouse||'')}</span></div><div class="pcab-ord-sub">Доступно ${x.available||0} · резерв ${x.reserved||0} · в доставке ${x.in_delivery||0} · ждёт возврата ${x.awaiting_return||0} · брак ${x.defect||0}</div></div>`).join('');
  }).catch(e=>{const box=$('pcabStock');if(box)box.innerHTML=`<div class="pcab-empty">${esc(e.message||'Не удалось загрузить')}</div>`;});
}

// ── Вкладка ГЛАВНАЯ ──
function renderPTabHome(partner){
  const v=$('pcabView');
  const hour=new Date().getHours();
  const greet=hour<6?'Доброй ночи':hour<12?'Доброе утро':hour<18?'Добрый день':'Добрый вечер';
  const firstName=(partner.name||'').split(' ')[0]||partner.name||'';
  v.innerHTML=`
    <div class="pcab-top">
      <div class="pcab-brand">
        <img class="pcab-logo-img" src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
        <div><div class="pcab-store">${esc(partner.name)}</div><div class="pcab-sub">Кабинет партнёра · Jyldam Logistics</div></div>
      </div>
    </div>
    <div class="pcab-hello"><div class="ph-greet">${esc(greet)}, ${esc(firstName)} 👋</div><div class="ph-sub" id="phStats">Загрузка…</div></div>
    <button class="pcab-call" id="pcabCall">📦 Вызвать курьера</button>
    <div class="pcab-info">
      <div class="pcab-row"><span>📍 Адрес</span><b>${esc(partner.address||'—')}</b></div>
      <div class="pcab-row"><span>📞 Телефон</span><b>${partner.phone?esc(phoneDisplay(partner.phone)):'—'}</b></div>
    </div>`;
  $('pcabCall').onclick=()=>partnerCallCourier(partner);
  loadPartnerHomeStats(partner);
}
async function loadPartnerHomeStats(partner){
  const el=$('phStats');if(!el)return;
  try{
    const r=await callPartnerCabinet('home_stats');
    const n=r&&!r.error?(r.today_count||0):0;
    el.textContent=`Сегодня отправлений: ${n}`;
  }catch(e){el.textContent='';}
}

// ── Вкладка ЗАКАЗЫ ──
function renderPTabOrders(partner){
  const v=$('pcabView');
  v.innerHTML=`
    <div class="pcab-hist">
      <div class="pcab-hist-h">Мои заказы</div>
      <div class="pcab-filters">
        <input class="pcab-search" id="pcabq" placeholder="Поиск: №, клиент, трек…">
        <div class="pcab-dates">
          <label>С даты<input type="date" id="pcabFrom" value="${esc(partner.__pf.from)}"></label>
          <label>По дату<input type="date" id="pcabTo" value="${esc(partner.__pf.to)}"></label>
          <button class="pcab-clear" id="pcabClear">Сброс</button>
        </div>
      </div>
      <div id="pcabList" class="pcab-list"><div class="pcab-empty">Загрузка…</div></div>
    </div>`;
  const reload=()=>loadPartnerOrders(partner);
  $('pcabq').oninput=reload;
  $('pcabFrom').onchange=e=>{partner.__pf.from=e.target.value;reload();};
  $('pcabTo').onchange=e=>{partner.__pf.to=e.target.value;reload();};
  $('pcabClear').onclick=()=>{partner.__pf={from:'',to:''};renderPTabOrders(partner);};
  loadPartnerOrders(partner);
}

// ── Вкладка ЗАБОРЫ ──
function renderPTabPickups(partner){
  const v=$('pcabView');
  v.innerHTML=`
    <div class="pcab-hist">
      <div class="pcab-hist-h">Мои заборы</div>
      <button class="pcab-call sm" id="pcabCall2">📦 Вызвать курьера</button>
      <div id="pcabPickList" class="pcab-list"><div class="pcab-empty">Загрузка…</div></div>
    </div>`;
  $('pcabCall2').onclick=()=>partnerCallCourier(partner);
  loadPartnerPickups(partner);
}
async function loadPartnerPickups(partner){
  const box=$('pcabPickList');if(!box)return;
  let rows=[];
  try{
    const r=await callPartnerCabinet('pickups');
    rows=(r&&!r.error)?(r.pickups||[]):[];
  }catch(e){console.error(e);}
  if(!rows.length){box.innerHTML='<div class="pcab-empty">Заборов пока нет</div>';return;}
  box.innerHTML=rows.map(p=>{
    const st=p.status_id?(statusObj(p.status_id)||{}).name:'';
    const collected=p.status_id&&isCollectedStatus(p.status_id);
    return `<div class="pcab-ord">
      <div class="pcab-ord-h"><b>${esc(fmtDate(p.pickup_date))}</b><span class="pcab-ord-date">${p.orders||0} зак.</span></div>
      <div class="pcab-ord-sub">${esc(p.address||partner.address||'—')}</div>
      <div class="pcab-ord-meta">${st?`<span class="pcab-tag ${collected?'lock':''}">${collected?'✅ ':''}${esc(st)}</span>`:''}</div>
    </div>`;
  }).join('');
}

// ── Вкладка ПРОФИЛЬ (QR) ──
function renderPTabProfile(partner){
  const v=$('pcabView');
  const link=location.origin+location.pathname+'?p='+encodeURIComponent(partner.qr_code||'');
  v.innerHTML=`
    <div class="pcab-top">
      <div class="pcab-brand">
        <img class="pcab-logo-img" src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
        <div><div class="pcab-store">${esc(partner.name)}</div><div class="pcab-sub">Профиль партнёра</div></div>
      </div>
    </div>
    <div class="pcab-info">
      <div class="pcab-row"><span>📍 Адрес</span><b>${esc(partner.address||'—')}</b></div>
      <div class="pcab-row"><span>📞 Телефон</span><b>${partner.phone?esc(phoneDisplay(partner.phone)):'—'}</b></div>
      ${partner.qr_code?`<div class="pcab-row"><span>Код партнёра</span><b>${esc(partner.qr_code)}</b></div>`:''}
    </div>
    <div class="pcab-qr-card">
      <div class="pcab-qr-h">Мой QR-код</div>
      <div class="pcab-qr-sub">Покажите курьеру или сохраните для входа в кабинет</div>
      <div class="pcab-qr-box"><img id="pcabQrImg" alt="QR партнёра" width="220" height="220"></div>
      <button class="pcab-clear" id="pcabCopyLink">Скопировать ссылку</button>
    </div>`;
  const img=$('pcabQrImg');
  // QR рисуем локально. Раньше картинку заказывали у api.qrserver.com, передавая ссылку
  // с кодом доступа прямо в адресе запроса — то есть пароль партнёра уходил третьей
  // стороне и оставался у неё в логах.
  if(img)renderQrInto(img,link,220);
  const cp=$('pcabCopyLink');
  if(cp)cp.onclick=()=>{navigator.clipboard&&navigator.clipboard.writeText(link).then(()=>toast('Ссылка скопирована')).catch(()=>toast('Не удалось скопировать'));};
}

// загрузка и отрисовка заказов партнёра с фильтром по дате создания и дате забора
async function loadPartnerOrders(partner){
  const box=$('pcabList');if(!box)return;
  let rows=[];
  try{
    const r=await callPartnerCabinet('orders');
    rows=(r&&!r.error)?(r.orders||[]):[];
  }catch(e){console.error(e);}
  partner.__orders=rows;
  drawPartnerOrders(partner);
}
function drawPartnerOrders(partner){
  const box=$('pcabList');if(!box)return;
  const pf=partner.__pf||{from:'',to:''};
  const q=(($('pcabq')&&$('pcabq').value)||'').toLowerCase().trim();
  let rows=(partner.__orders||[]).filter(o=>{
    const cd=(o.created_at||'').slice(0,10);
    const pd=(o.pickup_date||'').slice(0,10);
    // фильтр по дате: показываем, если ХОТЬ ОДНА из дат (создания или забора) попадает в диапазон
    if(pf.from){ if(!((cd&&cd>=pf.from)||(pd&&pd>=pf.from)))return false; }
    if(pf.to){ if(!((cd&&cd<=pf.to)||(pd&&pd<=pf.to)))return false; }
    if(q){
      const hay=[o.code,o.client,o.track,o.address,o.city_text,phoneDisplay(o.phone)].join(' ').toLowerCase();
      if(!hay.includes(q))return false;
    }
    return true;
  });
  if(!rows.length){box.innerHTML='<div class="pcab-empty">Заказов нет</div>';return;}
  box.innerHTML=rows.map(o=>{
    const collected=partnerOrderCollected(o);
    const dtype=o.delivery_id?deliveryName(o.delivery_id):'не выбран';
    const st=o.status_id?(orderStatusObj(o.status_id)||{}).name:'';
    return `<div class="pcab-ord ${collected?'locked':''}" data-ord="${o.id}">
      <div class="pcab-ord-h">
        <b>#${esc(o.code)}</b>
        <span class="pcab-ord-date">${esc(fmtDate(o.created_at))}</span>
      </div>
      <div class="pcab-ord-sub">${esc(o.client||'без клиента')}${o.phone?(' · '+esc(phoneDisplay(o.phone))):''}</div>
      <div class="pcab-ord-meta">
        <span class="pcab-tag">${esc(dtype)}</span>
        ${o.track?`<span class="pcab-tag">трек: ${esc(o.track)}</span>`:''}
        ${st?`<span class="pcab-tag">${esc(st)}</span>`:''}
        ${collected?'<span class="pcab-tag lock">🔒 забран</span>':''}
      </div>
    </div>`;
  }).join('');
  // двойной тап / одиночный тап — открыть заказ
  box.querySelectorAll('[data-ord]').forEach(card=>{
    const open=()=>partnerEditOrder(partner,card.dataset.ord);
    card.ondblclick=open;
    let lastTap=0;
    card.onclick=()=>{const now=Date.now();if(now-lastTap<400){open();}lastTap=now;};
  });
}

// считаем заказ «забранным» (нельзя редактировать), если его статус или статус заявки завершающий
function partnerOrderCollected(o){
  if(o.status_id&&isCollectedOrderStatus(o.status_id))return true;
  return false;
}
function isCollectedOrderStatus(id){const s=orderStatusObj(id);if(!s)return false;return /забра|забро|собра|вруч|доставлен|выдан/i.test(s.name||'');}

// вызвать курьера: спросить количество, создать ОДНУ заявку + N заказов, открыть заполнение
async function partnerCallCourier(partner){
  const n=prompt('Сколько заказов нужно забрать?','1');
  if(n===null)return;
  const cnt=Math.max(1,parseInt(n,10)||1);
  const btn=$('pcabCall');if(btn){btn.disabled=true;btn.textContent='Создаём…';}
  try{
    // до 12:00 — заявка на сегодня, после 12:00 — на завтра (курьер уже не успеет сегодня)
    const nowLocal=new Date();
    const afterNoon=nowLocal.getHours()>=12;
    if(afterNoon)nowLocal.setDate(nowLocal.getDate()+1);
    const tzOff=nowLocal.getTimezoneOffset();
    const today=new Date(nowLocal.getTime()-tzOff*60000).toISOString().slice(0,10);
    // эта заявка всегда курьерская (кнопка «Вызвать курьера» в кабинете) — если у партнёра именно
    // курьерский тариф стоит ровно 0, он оплачивает эту доставку сам отдельно, не через сумму
    // заказа. Почтовый тариф тут ни при чём — заявка не почтовая.
    const zeroTariffs=isExplicitZero(partner.tariff_courier);
    // строим заготовки заказов на клиенте (без pickup_id — его проставит функция)
    const orderRows=[];
    for(let i=0;i<cnt;i++){
      orderRows.push({
        code:String(Math.floor(1000000+Math.random()*9000000)),
        sender:partner.name,pickup_date:today,
        delivery_id:defaultCourierDeliveryId(),
        pickup_city_id:partner.city_id||null,
        sales_id:partner.sales_id||null,processor_id:partner.processor_id||null,
        order_sum:zeroTariffs?0:(partner.tariff_courier||null),cost:zeroTariffs?0:(partner.tariff_courier||0),
        paid_by_sender:zeroTariffs,
        order_sum_orig:(zeroTariffs&&partner.direct_pay_amount!=null)?partner.direct_pay_amount:null,
        created_at:new Date().toISOString(),
      });
    }
    // доп. поля заявки (если новую придётся создать)
    const pickup_extra={
      district_id:partner.district_id||null,
      sales_id:partner.sales_id||null,processor_id:partner.processor_id||null,
      created_at:new Date().toISOString(),
    };
    const r=await callPartnerCabinet('call_courier',{orders:orderRows,pickup_extra,pickup_date:today});
    if(r.error)throw new Error(r.error);
    if(btn){btn.disabled=false;btn.textContent='📦 Вызвать курьера';}
    const tomorrow=(r.courier_tomorrow!=null)?r.courier_tomorrow:afterNoon; // сервер точнее (не зависит от часов браузера)
    alert(tomorrow
      ? '✅ Заявка создана!\n\nСейчас после 12:00 — курьер заберёт посылки ЗАВТРА.'
      : '✅ Заявка создана!\n\nСейчас до 12:00 — курьер заберёт посылки СЕГОДНЯ.');
    partnerFillOrders(partner,r.orders||[]);
  }catch(e){
    if(btn){btn.disabled=false;btn.textContent='📦 Вызвать курьера';}
    alert('Не удалось создать: '+(e&&e.message||e));
  }
}
// (счётчик заявки пересчитывается внутри функции call_courier)
async function syncPickupOrdersCount(pickupId){/* больше не нужно на клиенте */}

// общий HTML полей одного заказа (используется и при создании, и при редактировании)
// первый курьерский / первый почтовый тип из справочника
function defaultCourierDeliveryId(){const d=(S.delivery||[]).find(x=>/курьер/i.test(x.name||''));return d?d.id:null;}
function defaultMailDeliveryId(){const d=(S.delivery||[]).find(x=>!/курьер/i.test(x.name||''));return d?d.id:null;}

function courierCitiesSorted(){return (S.courier_cities||[]).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
function partnerOrderFieldsHtml(o,i){
  // почтовый, если у заказа выбран не-курьерский тип доставки
  const isMail=o.delivery_id?!isCourierDelivery(o.delivery_id):false;
  return `<div class="pfill-card" data-ord="${o.id}">
    <div class="pfill-h">${i!=null?('Заказ '+(i+1)+' · '):''}#${esc(o.code)}
      <button type="button" class="pfill-print" data-printlbl="${o.id}">🖨 Этикетка на пакет</button></div>
    <div class="pfill-note">Распечатайте и приклейте на пакет ДО того, как отдадите его курьеру — это единственный способ отличить одинаковые запечатанные пакеты друг от друга.</div>
    <label class="pfill-l">Штрих-код (если на пакете уже есть свой — отсканируйте)</label>
    <div class="pfill-track">
      <input id="trk_${o.id}" value="${esc(o.track||'')}" placeholder="Необязательно, если клеите нашу этикетку">
      <button type="button" class="pfill-scan" data-scan="${o.id}">📷 Скан</button>
    </div>
    <label class="pfill-l">Тип доставки</label>
    <div class="pfill-delivery">
      <label class="pfill-check"><input type="checkbox" id="cour_chk_${o.id}" data-courchk="${o.id}" ${!isMail?'checked':''}> 🚚 Курьерская доставка</label>
      <label class="pfill-check"><input type="checkbox" id="mail_${o.id}" data-mailchk="${o.id}" ${isMail?'checked':''}> ✉️ Почтовая доставка</label>
    </div>
    <div class="pfill-cour" id="cour_${o.id}" style="${isMail?'display:none':''}">
      <div class="pfill-cour-h">🚚 Курьерская доставка по городам:</div>
      <div class="pfill-cour-list">${courierCitiesSorted().map(c=>esc(c.name)).join(' · ')||'список городов пуст'}</div>
      <div class="pfill-cour-note">В эти города мы доставляем курьерской службой. Остальные направления — отметьте «Почтовая доставка».</div>
    </div>
    <label class="pfill-l">Комментарий</label>
    <textarea id="cmt_${o.id}" class="pfill-area" placeholder="Укажите: ФИО · Город · Адрес · Номер телефона" rows="5">${esc(o.comment||'')}</textarea>
    <div class="pfill-hint">Можно скопировать данные из переписки (например, WhatsApp) и вставить сюда. Обязательно указать: ФИО получателя, город, адрес, номер телефона.</div>
  </div>`;
}
// две взаимоисключающие галочки: курьерская / почтовая. Источник правды — «Почтовая»
function partnerToggleMail(oid){
  const mail=$('mail_'+oid);const cour=$('cour_chk_'+oid);const box=$('cour_'+oid);
  if(!mail)return;
  if(cour)cour.checked=!mail.checked; // курьерская = противоположность почтовой
  if(box)box.style.display=mail.checked?'none':'';
}
// клик по «Курьерская» — снимает «Почтовая» и наоборот
function partnerToggleCourier(oid){
  const mail=$('mail_'+oid);const cour=$('cour_chk_'+oid);
  if(mail&&cour)mail.checked=!cour.checked;
  partnerToggleMail(oid);
}
// печать этикетки заказа для партнёра — код заказа крупно + штрихкод-полоски, наклеить на пакет ДО отдачи курьеру.
// Это и есть тот самый идентификатор, по которому курьер потом отличит одинаковые запечатанные пакеты друг от друга.
function printPartnerOrderLabel(o,partner){
  if(!o)return;
  const code=String(o.code||'');
  const bars=code.split('').map(d=>{const w=(2.3+(parseInt(d,10)%3)*1.5).toFixed(2);return `<span style="display:inline-block;width:${w}mm;height:100%;background:#000;margin-right:0.4mm"></span>`;}).join('');
  const body=`
    <div class="wh-label" id="whLabelPrint" style="height:44mm">
      <div class="wh-label-name">${esc(partner&&partner.name||'')}</div>
      <div class="wh-label-bars">${bars}</div>
      <div class="wh-label-code" style="font-size:5.5mm">${esc(code)}</div>
      <div class="wh-label-sku">Заказ · наклеить на пакет</div>
    </div>
    <div class="hint" style="text-align:center;margin-top:8px">Размер этикетки: 58×40 мм. Приклейте на пакет ДО передачи курьеру — курьер отличает одинаковые пакеты именно по этому коду.</div>
    <div style="text-align:center;margin-top:10px"><button class="btn primary" onclick="window.print()">🖨 Печать</button></div>`;
  showInfo(`Этикетка заказа #${esc(code)}`,body);
}
// собрать значения полей одного заказа для сохранения
// разбирает свободный текст «ФИО · Город · Адрес · Телефон», который вводит партнёр, на отдельные
// поля — иначе они оставались пустыми в самом заказе (а печатаются на бланках/накладных именно из них,
// не из комментария)
function parsePartnerComment(text){
  text=(text||'').trim();
  if(!text)return{client:'',phone:'',address:''};
  // телефон — ищем похожую на казахстанский номер последовательность цифр
  const phoneMatch=text.match(/(?:\+?7|8)?[\s\-\(]*\d{3}[\s\-\)]*\d{3}[\s\-]*\d{2}[\s\-]*\d{2}/);
  let phone='';
  if(phoneMatch){
    phone=phoneMatch[0].replace(/\D/g,'');
    if(phone.length===11)phone=phone.slice(1); // убираем код страны 7/8, оставляем 10 цифр
  }
  const rest=phoneMatch?text.replace(phoneMatch[0],' '):text;
  // делим на куски по типичным разделителям, которые просим использовать в подсказке (· , ; перенос строки)
  const parts=rest.split(/[·\n,;]+/).map(s=>s.trim()).filter(Boolean);
  // ФИО — первый кусок, где есть буквы и он не похож на «г. .../ул. .../мкр ...»
  let client='';
  const nameIdx=parts.findIndex(p=>/[A-Za-zА-Яа-яЁё]{2,}/.test(p)&&!/^(г\.|город|ул\.|улица|мкр|дом|кв\.|пос\.)/i.test(p));
  if(nameIdx>=0){client=parts[nameIdx];parts.splice(nameIdx,1);}
  const address=parts.join(', ');
  return{client,phone,address};
}
function partnerCollectFields(o){
  const isMail=!!(($('mail_'+o.id)||{}).checked);
  const delivery_id=isMail?defaultMailDeliveryId():defaultCourierDeliveryId();
  const comment=(($('cmt_'+o.id)||{}).value||'').trim();
  const parsed=parsePartnerComment(comment);
  return {
    delivery_id:delivery_id,
    track:(($('trk_'+o.id)||{}).value||'').trim(),
    comment:comment,
    client:parsed.client||o.client||'',
    phone:parsed.phone||o.phone||'',
    address:parsed.address||o.address||'',
  };
}

// экран заполнения сразу нескольких новых заказов
function partnerFillOrders(partner,orders){
  document.body.innerHTML=`
  <div class="pcab">
    <div class="pcab-top"><div class="pcab-brand">
      <img class="pcab-logo-img" src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
      <div><div class="pcab-store">${esc(partner.name)}</div><div class="pcab-sub">Заполните ${orders.length} заказ(ов)</div></div>
    </div></div>
    <div id="pfill" class="pcab-list"></div>
    <button class="pcab-call" id="pfillDone">Готово</button>
    <button class="pcab-call pcab-ghost" id="pfillBack">← В кабинет</button>
  </div>
  <div id="scanOverlay" class="scan-ov" style="display:none">
    <div class="scan-box"><div id="scanReader"></div>
      <button class="pcab-call pcab-ghost" id="scanCancel" style="margin-top:12px">Отмена</button>
    </div>
  </div>`;
  const wrap=$('pfill');
  const renderCards=()=>{
    const warn=(S.delivery||[]).length?'':`<div class="pcab-lockmsg" style="background:#fdf3d6;border-color:#e3cf9c;color:#8a5a12">Типы доставки не загрузились. <button type="button" id="reloadDirs" style="margin-left:6px;border:none;background:var(--rust);color:#fff;border-radius:8px;padding:4px 10px;font-weight:600">Загрузить ещё раз</button></div>`;
    wrap.innerHTML=warn+orders.map((o,i)=>partnerOrderFieldsHtml(o,i)).join('');
    wrap.querySelectorAll('[data-mailchk]').forEach(c=>c.onchange=()=>partnerToggleMail(c.dataset.mailchk));
    wrap.querySelectorAll('[data-courchk]').forEach(c=>c.onchange=()=>partnerToggleCourier(c.dataset.courchk));
    wrap.querySelectorAll('[data-scan]').forEach(b=>{
      b.onclick=()=>startScan(code=>{const inp=$('trk_'+b.dataset.scan);if(inp)inp.value=code;});
    });
    wrap.querySelectorAll('[data-printlbl]').forEach(b=>{
      b.onclick=()=>printPartnerOrderLabel(orders.find(x=>x.id===b.dataset.printlbl),partner);
    });
    const rb=$('reloadDirs');
    if(rb)rb.onclick=async()=>{rb.textContent='Загрузка…';rb.disabled=true;await loadPartnerDirs();renderCards();};
  };
  renderCards();
  $('scanCancel').onclick=stopScan;
  $('pfillBack').onclick=()=>renderPartnerCabinet(partner);
  $('pfillDone').onclick=async()=>{
    const btn=$('pfillDone');btn.disabled=true;btn.textContent='Сохраняем…';
    try{
      for(const o of orders){
        const r=await callPartnerCabinet('update_order',{order_id:o.id,fields:partnerCollectFields(o)});
        if(r.error)throw new Error(r.error);
      }
      alert('Заказы сохранены! Курьер заберёт посылки.');
      renderPartnerCabinet(partner);
    }catch(e){
      btn.disabled=false;btn.textContent='Готово';
      alert('Ошибка сохранения: '+(e&&e.message||e));
    }
  };
}

// экран редактирования ОДНОГО существующего заказа (по тапу из списка)
function partnerEditOrder(partner,orderId){
  const o=(partner.__orders||[]).find(x=>x.id===orderId);
  if(!o)return;
  const collected=partnerOrderCollected(o);
  document.body.innerHTML=`
  <div class="pcab">
    <div class="pcab-top"><div class="pcab-brand">
      <img class="pcab-logo-img" src="${PCAB_LOGO_SRC}" alt="Jyldam Logistics">
      <div><div class="pcab-store">${esc(partner.name)}</div><div class="pcab-sub">${collected?'Просмотр заказа':'Редактирование заказа'} #${esc(o.code)}</div></div>
    </div></div>
    ${collected?'<div class="pcab-lockmsg">🔒 Курьер уже забрал этот заказ — редактирование недоступно.</div>':''}
    <div id="pfill" class="pcab-list"></div>
    ${collected?'':'<button class="pcab-call" id="peditSave">Сохранить</button>'}
    <button class="pcab-call pcab-ghost" id="peditBack">← К списку</button>
  </div>
  <div id="scanOverlay" class="scan-ov" style="display:none">
    <div class="scan-box"><div id="scanReader"></div>
      <button class="pcab-call pcab-ghost" id="scanCancel" style="margin-top:12px">Отмена</button>
    </div>
  </div>`;
  $('pfill').innerHTML=partnerOrderFieldsHtml(o,null);
  // печать этикетки доступна всегда, даже после того, как курьер забрал заказ
  $('pfill').querySelectorAll('[data-printlbl]').forEach(b=>{b.onclick=()=>printPartnerOrderLabel(o,partner);});
  // если забран — блокируем все поля
  if(collected){
    $('pfill').querySelectorAll('input,select,button.pfill-scan').forEach(el=>el.disabled=true);
  }else{
    $('pfill').querySelectorAll('[data-mailchk]').forEach(c=>c.onchange=()=>partnerToggleMail(c.dataset.mailchk));
    $('pfill').querySelectorAll('[data-courchk]').forEach(c=>c.onchange=()=>partnerToggleCourier(c.dataset.courchk));
    $('pfill').querySelectorAll('[data-scan]').forEach(b=>{
      b.onclick=()=>startScan(code=>{const inp=$('trk_'+b.dataset.scan);if(inp)inp.value=code;});
    });
  }
  if($('scanCancel'))$('scanCancel').onclick=stopScan;
  $('peditBack').onclick=()=>renderPartnerCabinet(partner);
  if($('peditSave'))$('peditSave').onclick=async()=>{
    const btn=$('peditSave');btn.disabled=true;btn.textContent='Сохраняем…';
    try{
      const upd=partnerCollectFields(o);
      const r=await callPartnerCabinet('update_order',{order_id:o.id,fields:upd});
      if(r.error)throw new Error(r.error);
      if(r.order)Object.assign(o,r.order);
      alert('Заказ сохранён.');
      renderPartnerCabinet(partner);
    }catch(e){
      btn.disabled=false;btn.textContent='Сохранить';
      alert('Ошибка сохранения: '+(e&&e.message||e));
    }
  };
}


let _scanner=null;
function startScan(onResult){
  const ov=$('scanOverlay');if(!ov)return;
  ov.style.display='flex';
  if(typeof Html5Qrcode==='undefined'){alert('Сканер не загрузился, введите трек вручную');ov.style.display='none';return;}
  _scanner=new Html5Qrcode('scanReader');
  _scanner.start({facingMode:'environment'},{fps:10,qrbox:{width:250,height:150}},
    decoded=>{onResult(decoded);stopScan();},
    ()=>{}
  ).catch(e=>{alert('Не удалось открыть камеру: '+e);ov.style.display='none';});
}
function stopScan(){
  const ov=$('scanOverlay');
  if(_scanner){_scanner.stop().then(()=>{_scanner.clear();_scanner=null;}).catch(()=>{_scanner=null;});}
  if(ov)ov.style.display='none';
}