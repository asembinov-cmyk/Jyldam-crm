/* ================= МОДУЛЬ: СПРАВОЧНИКИ ================= */
const canEditDir=()=>can('directories','create')||can('directories','edit');
/* ПРАВА НА СПРАВОЧНИК — ПО УМОЛЧАНИЮ «Справочники», НО У СТРАНИЦЫ МОГУТ БЫТЬ СВОИ.
   Жалоба владельца 22.10.2026: «почему у кого есть доступ к партнёрам, не может их
   создать». Потому что «＋ Добавить» и кнопки в строке висели на праве «Справочники», а
   роли выдан отдельный модуль «Партнёры»: страницу он открывал, а менять ничего не давал.
   Теперь страница объявляет, какой модуль спрашивать (`dirRight`), а право «Справочники»
   работает как и раньше — администратору и тем, у кого оно есть, доступно всё. */
let dirRight='directories';
const dirCan=act=>can(dirRight,act)||can('directories',act);
const dirCanEdit=()=>dirCan('create')||dirCan('edit');

// Справочников девятнадцать, и одной лентой наверху они давно перестали читаться:
// строка переносилась на три ряда, и найти нужное было быстрее поиском по странице.
// Теперь — боковой список по разделам. Названия убраны из подписей там, где раздел
// и так о них говорит: в «Финансах» это «Кассы», а не «Финансы · Кассы».
const SET_ICO={
  pin:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 21s7-5.4 7-11a7 7 0 10-14 0c0 5.6 7 11 7 11z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.5" stroke="currentColor" stroke-width="1.7"/></svg>',
  grid:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M3 9h18M9 21V9" stroke="currentColor" stroke-width="1.7"/></svg>',
  truck:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 7a1 1 0 011-1h9v10H4a1 1 0 01-1-1V7z" stroke="currentColor" stroke-width="1.7"/><path d="M13 10h4l3 3v3h-7v-6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7.5" cy="18" r="1.8" stroke="currentColor" stroke-width="1.7"/><circle cx="16.5" cy="18" r="1.8" stroke="currentColor" stroke-width="1.7"/></svg>',
  user:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.5" stroke="currentColor" stroke-width="1.7"/><path d="M5 20c0-3.3 3.1-5.5 7-5.5s7 2.2 7 5.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  users:'<svg viewBox="0 0 24 24" fill="none"><circle cx="9" cy="8" r="3.2" stroke="currentColor" stroke-width="1.7"/><path d="M3 20c0-3.1 2.7-5.2 6-5.2s6 2.1 6 5.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M16 5.2a3.2 3.2 0 010 6.1M17 14.9c2.4.5 4 2.3 4 5.1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  check:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/><path d="M8.2 12.3l2.6 2.6 5-5.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bag:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="7" width="18" height="13" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M9 7V5.5A2.5 2.5 0 0111.5 3h1A2.5 2.5 0 0115 5.5V7" stroke="currentColor" stroke-width="1.7"/></svg>',
  box:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 3l8 4v10l-8 4-8-4V7l8-4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M4 7l8 4 8-4M12 11v10" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  house:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 10.5L12 4l8 6.5V20a1 1 0 01-1 1H5a1 1 0 01-1-1v-9.5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  card:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M3 10h18" stroke="currentColor" stroke-width="1.7"/><path d="M7 15h3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  out:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 9h13l-3-3M20 15H7l3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  env:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M3.5 7l8.5 6 8.5-6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  label:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="6" width="18" height="12" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M7 10v4M10 10v4M13 10v4M17 10v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  code:'<svg viewBox="0 0 24 24" fill="none"><path d="M9 7l-5 5 5 5M15 7l5 5-5 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const SET_GROUPS=[
  ['География',[['cities','Города','pin'],['districts','Районы заборов','grid'],['districts_ff','Районы Fullfilment','grid'],['courier_cities','Курьерские города','truck']]],
  ['Люди',[['couriers','Курьеры (заборщики)','user'],['order_couriers','Курьеры по заказам','user'],
           ['sales','Менеджеры продаж','users'],['processors','Менеджеры-обработчики','users'],
           // кто, когда и откуда заходил в CRM — js/40-vhody.js, только администратору
           ['logins','Входы сотрудников','users']]],
  // «Операторы» и «Чёрный список» перенесены сюда из раздела «Звонки» (бывшая «Телефония») 07.12.2026;
  // права у них — по модулю telephony, группу видит тот, кому открыт раздел «Звонки» (setGroups)
  ['Звонки',[['tel_ops','Операторы','users'],['tel_black','Чёрный список','user']]],
  // Отдельного пункта «Статусы Барахолки» больше нет: с 22.10.2026 в Барахолке видны ВСЕ
  // статусы (просьба владельца), и такой список слово в слово повторял бы общий.
  ['Статусы и типы',[['statuses','Статус забора','check'],['order_statuses_courier','Статус заказа JYLDAM','check'],...(INB_ORDER_STATUS_ON?[['order_statuses_cpa','Статус заказа СРА к/с','check']]:[]),
                     ['order_statuses','Статус заказа — общие','check'],['xst_courier','Статус курьера','check'],['xst_check','Статус проверки','check'],['xst_control','Статус контроля','check'],
                     ['ket_send','Статус отправки (KET)','check'],['ket_kz','Статус посылки (KET)','check'],['ket_push','Обмен с KET','check'],
                     ['delivery','Тип доставки','bag']]],
  ['Партнёры и склады',[['post_ips','ИП для Почты','box'],['warehouses','Склады отправки','house']]],
  // Категории расходов и приходов и партнёры финансов с 30.11.2026 живут в самом модуле
  // «Финансы» → «Справочник категорий и партнёров» (js/05). Кассы остались здесь.
  ['Финансы',[ // кассы с 05.12.2026 — в «Движении денежных средств» → справочник (js/05)
              // напоминания об оплатах в Телеграм — js/27-platezhi.js, только администратору
              ['pay','Платежи и подписки','card'],['kaspi','Kaspi Pay','card'],
              // ставки курьеру за статус по городам — js/38-zarplata-kurera.js
              ['courier_pay','Зарплата курьера','card']]],
  ['Казпочта',[['maillabel','Бланк Казпочты','env'],['blanks','Бланки заранее','label']]],
  // РАССЫЛКА ЖИВЁТ ЗДЕСЬ, А АВТООТВЕТ — В МОДУЛЕ «WhatsApp» (решение владельца
  // 05.11.2026). Делит их не прихоть, а то, как ими пользуются: шаблоны кнопок, очередь
  // и отчёт настраивают один раз, а автоответ — про те же диалоги, что и переписка,
  // и стоп-кран к нему должен быть под рукой у того, кто в ней сидит.
  ['Оповещения',[['wa','Рассылка WhatsApp','env'],['robot','Робот-обзвон','user']]],
  ['Разработка',[['apidocs','Документация','code']]],
];
const SET_TEL_GROUP='Звонки';
// что из «Настроек» видно вошедшему: сами «Настройки» — по праву «Справочники»; группа «Звонки» внутри них —
// ещё и по праву на раздел «Звонки». Одного права на звонки для «Настроек» мало (решение владельца 07.12.2026).
function setGroups(){
  const dir=canMod('settings'),tel=canMod('telephony');
  return SET_GROUPS.filter(([g])=>dir&&(g!==SET_TEL_GROUP||tel));
}
const setAllItems=()=>setGroups().flatMap(([g,items])=>items.map(it=>[...it,g]));
function setClosedGet(){try{const v=JSON.parse(localStorage.getItem('setClosed')||'[]');return Array.isArray(v)?v:[];}catch(e){return [];}}
function renderSettings(){
  dirRight='directories';          // в «Настройках» права как были — по справочникам
  // пункт «Статусы Барахолки» убран 22.10.2026 — в адресе мог остаться он
  if(S.dir==='order_statuses_bar')S.dir='order_statuses';
  // пункт «Статус заказа Почта» убран 01.12.2026: почтовые статусы стоят в списках JYLDAM и СРА
  if(S.dir==='order_statuses_post')S.dir='order_statuses_courier';
  const all=setAllItems();
  if(!all.some(it=>it[0]===S.dir))S.dir=all.length?all[0][0]:'cities'; // в адресе мог остаться справочник, которого уже нет или который этому сотруднику не виден
  const groups=setGroups();
  // РАЗДЕЛЫ СВОРАЧИВАЮТСЯ (просьба владельца 23.11.2026): пунктов стало два с лишним десятка,
  // и список не помещался на экран. Что свёрнуто, помнит браузер. Раздел с ОТКРЫТЫМ сейчас
  // пунктом при отрисовке всегда развёрнут — иначе человек не видел бы, где он находится.
  const closedSet=setClosedGet();
  const side=groups.map(([title,items])=>{
    const closed=closedSet.includes(title)&&!items.some(it=>it[0]===S.dir);
    return `
    <div class="set-group${closed?' closed':''}">
      <button type="button" class="set-group-title" data-setgrp="${esc(title)}" title="Свернуть или развернуть раздел"><span>${esc(title)}</span><span class="set-chev">▾</span></button>
      <div class="set-group-items">${items.map(([k,label,ico])=>`<button class="set-item${S.dir===k?' active':''}" data-dir="${k}">
        ${SET_ICO[ico]||''}<span>${esc(label)}</span></button>`).join('')}</div>
    </div>`;}).join('');
  $('main').innerHTML=`
    <div class="page-head"><div><h1>Настройки</h1><p>${canEditDir()?'Базовые данные системы':'Просмотр настроек (редактирование — у администратора)'}</p></div></div>
    <div class="set-wrap">
      <select class="set-mobile" id="setPick">${groups.map(([title,items])=>
        `<optgroup label="${esc(title)}">${items.map(([k,label])=>
          `<option value="${k}" ${S.dir===k?'selected':''}>${esc(label)}</option>`).join('')}</optgroup>`).join('')}</select>
      <aside class="set-side">${side}</aside>
      <div id="dirContent"></div>
    </div>`;
  $('main').querySelectorAll('[data-dir]').forEach(b=>b.onclick=()=>{S.dir=b.dataset.dir;saveNav();renderSettings();});
  // сворачивание — только класс на разделе: перерисовывать страницу незачем, это сбило бы
  // открытый справочник и набранное в его полях
  $('main').querySelectorAll('[data-setgrp]').forEach(b=>b.onclick=()=>{
    const g=b.closest('.set-group'),t=b.dataset.setgrp;
    const nowClosed=!g.classList.contains('closed');
    g.classList.toggle('closed',nowClosed);
    const cur=setClosedGet().filter(x=>x!==t);if(nowClosed)cur.push(t);
    try{localStorage.setItem('setClosed',JSON.stringify(cur));}catch(e){}
  });
  if($('setPick'))$('setPick').onchange=e=>{S.dir=e.target.value;saveNav();renderSettings();};
  const map={partners:dirPartners,cities:dirCities,districts:()=>dirDistricts('pickup'),districts_ff:()=>dirDistricts('cpa'),couriers:dirCouriers,
    order_couriers:dirOrderCouriers,sales:dirSales,processors:dirProcessors,statuses:dirStatuses,order_statuses:()=>dirOrderStatuses(''),
    order_statuses_courier:()=>dirOrderStatuses('courier'),order_statuses_cpa:()=>dirOrderStatuses('cpa'),order_statuses_post:()=>dirOrderStatuses('post'),
    ket_push:()=>renderKetPush(),ket_send:()=>dirKetStatuses('send_status'),ket_kz:()=>dirKetStatuses('status_kz'),xst_courier:()=>dirExtraStatuses('courier'),xst_check:()=>dirExtraStatuses('check'),xst_control:()=>dirExtraStatuses('control'),
    delivery:dirDelivery,courier_cities:dirCourierCities,post_ips:dirPostIp,warehouses:dirWarehouses,
    fin_kassa:dirFinanceKassa,fin_categories:dirFinanceCategories,fin_income_categories:dirFinanceIncomeCategories,fin_partners:dirFinancePartners,
    maillabel:dirMailLabel,blanks:renderBlanks,apidocs:renderApiDocsSettings,pay:renderPayReminders,kaspi:renderKaspiSettings,robot:renderRobotSettings,courier_pay:()=>renderCourierPay(),logins:()=>renderLoginEvents(),
    // ТОЛЬКО часть 'rest': автоответ рисует модуль «WhatsApp», и показывать его в двух
    // местах нельзя — два стоп-крана у одной машины это способ нажать не тот.
    wa:()=>renderWaSettings('dirContent','rest'),
    tel_ops:()=>renderTelOpsSettings(),tel_black:()=>renderTelBlackSettings()};
  (map[S.dir]||dirCities)();
}
// вкладка «Документация API» в Настройках — две ссылки на документацию по интеграциям,
// раньше «Документация API КЕТ» была отдельным пунктом бокового меню (ссылка на api-docs.html)
// Настройки бланка Казпочты. Раньше эти строки были впечатаны в PDF-шаблон, и чтобы
// сменить ИП, адрес или договор, приходилось пересобирать файл. Теперь они здесь.
const MAIL_LABEL_FIELDS=[
  ['sender','От кого','ТОО, ИП — кто отправитель'],
  ['from_addr','Откуда','адрес отправителя одной строкой'],
  ['support','Номер тех. поддержки','строка целиком, как должна печататься'],
  ['index_code','Индекс','почтовый индекс отправителя'],
  ['contract','Договор','номер и дата договора с Казпочтой'],
  ['payment_code','Код платежа','число справа вверху бланка'],
];
async function dirMailLabel(){
  const can=canEditDir();
  $('dirContent').innerHTML='<div class="panel"><div class="loading">Загружаем настройки…</div></div>';
  const cfg=await loadMailLabelSettings(true);
  $('dirContent').innerHTML=`<div class="panel">
    <div class="panel-head"><h2>Бланк Казпочты</h2></div>
    <div style="padding:4px 16px 18px">
      <p class="hint" style="margin-bottom:14px">Эти строки печатаются на бланке «5 нысан — форма 5»
        в блоке отправителя. Менять можно в любой момент — новые бланки сразу печатаются с новыми данными,
        уже напечатанные не меняются.</p>
      ${MAIL_LABEL_FIELDS.map(([k,label,hint])=>`
        <div class="field" style="margin-bottom:12px">
          <label>${esc(label)}</label>
          <input id="ml_${k}" value="${esc(cfg[k]||'')}" ${can?'':'disabled'}>
          <span class="hint" style="font-size:12px">${esc(hint)}</span>
        </div>`).join('')}
      ${can?'<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px">'+
        '<button class="btn primary" id="mlSave">Сохранить</button>'+
        '<button class="btn ghost" id="mlPreview">👁 Посмотреть образец</button>'+
        '<button class="btn ghost" id="mlReset">Вернуть прежние</button></div>'
        :'<p class="hint">Изменять может тот, кому разрешено редактировать справочники.</p>'}
    </div></div>`;
  if(!can)return;
  const read=()=>{const r={};MAIL_LABEL_FIELDS.forEach(([k])=>r[k]=val('ml_'+k).trim());return r;};
  $('mlSave').onclick=async()=>{
    const b=$('mlSave');b.disabled=true;b.textContent='Сохраняем…';
    const ok=await saveMailLabelSettings(read());
    b.disabled=false;b.textContent='Сохранить';
    if(ok){toast('Сохранено');logAction('update','directories',{entity_label:'Бланк Казпочты'});}
  };
  $('mlReset').onclick=()=>{
    if(!confirm('Вернуть значения, которые были на старом бланке?'))return;
    MAIL_LABEL_FIELDS.forEach(([k])=>{const el=$('ml_'+k);if(el)el.value=MAIL_LABEL_DEFAULTS[k]||'';});
    toast('Значения возвращены — не забудьте сохранить');
  };
  // образец печатается с ТЕМ, ЧТО СЕЙЧАС В ПОЛЯХ, даже если ещё не сохранено —
  // чтобы можно было посмотреть, как ляжет текст, прежде чем сохранять
  $('mlPreview').onclick=async()=>{
    const b=$('mlPreview');b.disabled=true;b.textContent='Готовим…';
    try{
      const saved=_mailLabelSettings;
      _mailLabelSettings=Object.assign({},MAIL_LABEL_DEFAULTS,read());
      const bytes=await generateMailLabelsPdf([{client:'Образец Клиент Клиентович',address:'обл., район, посёлок, улица, дом',phone:'7010000000',amount:2000}]);
      _mailLabelSettings=saved;
      await openOrDownloadPdf(bytes,'Образец_бланка.pdf');
    }catch(e){console.error('preview',e);toast('Не удалось сделать образец');}
    b.disabled=false;b.textContent='👁 Посмотреть образец';
  };
}

function renderApiDocsSettings(){
  $('dirContent').innerHTML=`
    <div class="panel">
      <div class="panel-head"><h2>Документация</h2></div>
      <div style="display:flex;flex-direction:column;gap:10px;padding:4px 16px 18px">
        <button class="btn ghost" id="docsStatusBtn" style="justify-content:flex-start">📄 Статусы заказов — три набора, кто и когда их ставит</button>
        <button class="btn ghost" id="docsKetBtn" style="justify-content:flex-start">📄 Интеграция с KET — приём заказов «Fullfilment» и отправка наших заказов</button>
        <button class="btn ghost" id="docsPartnerBtn" style="justify-content:flex-start">📄 API «Заказы» — партнёр доставки присылает заказы сам</button>
        <a class="btn ghost" href="api-jyldam.html" target="_blank" rel="noopener" style="justify-content:flex-start;text-decoration:none">🔗 Страница для партнёра Jyldam — заказы курьером и почтой, статусы (можно отправить ссылкой)</a>
        <a class="btn ghost" href="api-docs.html" target="_blank" rel="noopener" style="justify-content:flex-start;text-decoration:none">🔗 Страница для партнёра Fullfilment — отправка заказов и получение статусов (можно отправить ссылкой)</a>
        <div class="hint">Тексты сверены с кодом функций на сервере. Списки статусов читаются из справочника, поэтому всегда актуальны.</div>
      </div>
    </div>`;
  if($('docsStatusBtn'))$('docsStatusBtn').onclick=()=>statusDocsModal();
  if($('docsKetBtn'))$('docsKetBtn').onclick=()=>ketDocsModal();
  if($('docsPartnerBtn'))$('docsPartnerBtn').onclick=()=>partnerApiDocsModal();
}
// отдельная страница «Партнёры» (вынесена из справочников в боковое меню)
let partnersTab='delivery'; // delivery | baraholka | cpa. Партнёры CPA трафика (они же партнёры склада) — вкладка «CPA трафик», список рисует js/35
function renderPartnersPage(){
  /* НА СТРАНИЦЕ ПАРТНЁРОВ СПРАШИВАЕМ МОДУЛЬ «Партнёры»: её и открывают по нему
     (`canMod('partners')` в меню), значит и правка должна идти по нему же. */
  dirRight='partners';
  /* ВКЛАДКА БАРАХОЛКИ — ТОЛЬКО ПО ПРАВУ НА МОДУЛЬ (просьба владельца 22.10.2026: «чтобы
     барахолочных партнёров видели только те, кому я даю доступ по Барахолке»). Если право
     отобрали, пока человек стоял на этой вкладке, он вернётся на «Партнёров доставки» —
     иначе остался бы смотреть закрытый раздел до перезагрузки (та же механика, что с
     подвкладкой Барахолки в «Статистике», раздел 5f). */
  const barOnly=typeof partnersBarOnly==='function'&&partnersBarOnly();
  const barTab=baraholkaReady()&&canMod('baraholka');
  /* ВКЛАДКА «CPA ТРАФИК» — партнёры CPA трафика, они же партнёры склада (warehouse_partners).
     С 30.11 по 02.12.2026 список жил в «Склад» → «Настройки», и владелец его там не нашёл.
     Видна тому, у кого открыт «CPA трафик» или «Склад» (и администратору). */
  const cpaTab=typeof wmsPartnersPanel==='function'&&(isAdmin()||canMod('ket_orders')||canMod('cash'));
  if(barOnly&&partnersTab!=='churn')partnersTab='baraholka';
  else if(partnersTab==='baraholka'&&!barTab)partnersTab='delivery';
  if(partnersTab==='cpa'&&!cpaTab)partnersTab='delivery';
  if(!['delivery','baraholka','cpa','churn'].includes(partnersTab))partnersTab='delivery';
  const churnTab=typeof renderPartnersChurn==='function';
  $('main').innerHTML=`
    <div class="page-head"><div><h1>${barOnly?'Партнёры Jyldam Almaty Baraholka':'Партнёры'}</h1><p>${barOnly?'Партнёры Jyldam Almaty Baraholka.':`Партнёры доставки${barTab?', Jyldam Almaty Baraholka':''}${cpaTab?' и Fullfilment':''} — каждый список на своей вкладке.`}</p></div></div>
    ${(barTab||cpaTab||churnTab)?`<div class="subtabs">
      ${!barOnly?`<button data-ptab="delivery" class="${partnersTab==='delivery'?'active':''}">🚚 Партнёры доставки</button>`:`<button data-ptab="baraholka" class="${partnersTab==='baraholka'?'active':''}">🏷 Jyldam Almaty Baraholka</button>`}
      ${barTab&&!barOnly?`<button data-ptab="baraholka" class="${partnersTab==='baraholka'?'active':''}">🏷 Jyldam Almaty Baraholka</button>`:''}
      ${cpaTab&&!barOnly?`<button data-ptab="cpa" class="${partnersTab==='cpa'?'active':''}">📦 Fullfilment</button>`:''}
      ${churnTab?`<button data-ptab="churn" class="${partnersTab==='churn'?'active':''}">📉 Ушедшие</button>`:''}
    </div>`:''}
    ${partnersTab!=='cpa'&&partnersTab!=='churn'?ptCntBarHtml():''}
    <div id="dirContent"></div>`;
  if(partnersTab!=='cpa'&&partnersTab!=='churn')ptCntBind();
  $('main').querySelectorAll('[data-ptab]').forEach(b=>b.onclick=()=>{partnersTab=b.dataset.ptab;renderPartnersPage();});
  if(partnersTab==='delivery')dirPartners();
  else if(partnersTab==='baraholka'&&(barTab||barOnly))dirPartners(true);
  else if(partnersTab==='churn'&&churnTab)renderPartnersChurn();
  else if(partnersTab==='cpa'&&cpaTab){const box=$('dirContent');box.innerHTML=wmsPartnersPanel();wmsPartnersBind(box);}
}

function dirShell(title,count,onAdd,tableHtml){
  $('dirContent').innerHTML=`<div class="panel"><div class="panel-head"><h2>${esc(title)}</h2><span class="count">${count}</span>
    ${dirCan('create')?`<button class="btn primary sm" id="dirAdd" style="margin-left:auto">＋ Добавить</button>`:''}</div>${tableHtml}</div>`;
  if($('dirAdd'))$('dirAdd').onclick=onAdd;
}
function dirActions(id){
  const e=dirCan('edit'),d=dirCan('delete');
  if(!e&&!d)return '';
  return `<div class="row-actions">${e?`<button class="btn sm ghost" data-e="${id}">Изм.</button>`:''}${d?`<button class="btn sm danger" data-d="${id}">✕</button>`:''}</div>`;
}
const DIR_ARCHIVE_TABLES=['finance_kassa','finance_partners','finance_categories','finance_income_categories'];
function bindDir(table,arrKey,modalFn,deps){
  const wrap=$('dirContent');
  wrap.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>modalFn(b.dataset.e));
  wrap.querySelectorAll('[data-d]').forEach(b=>b.onclick=async()=>{
    const arr=S[arrKey];const item=arr.find(x=>x.id===b.dataset.d);const label=item.name||item.fio||'запись';
    // справочники денег: «✕» не удаляет, а скрывает — иначе старые проводки потеряли бы кассу/партнёра/категорию (05.12.2026)
    if(DIR_ARCHIVE_TABLES.includes(table)){
      if(!confirm(`Скрыть «${label}»?\n\nИз справочника, выбора в новой проводке и фильтров пропадёт, в старых проводках останется. Вернуть можно внизу справочника — «Скрытые».`))return;
      const u=await dbUpdate(table,b.dataset.d,{archived:true});if(u){Object.assign(item,{archived:true});toast('Скрыто');render();}
      return;
    }
    if(!confirm(`Удалить «${label}»?`))return;
    if(await dbDelete(table,b.dataset.d)){S[arrKey]=arr.filter(x=>x.id!==b.dataset.d);toast('Удалено');render();}
  });
}

/* ---- Универсальный построитель справочника с фильтром по каждой графе ---- */
// состояние фильтров по справочникам: { arrKey: { colKey: value } }
const dirFilters={};
const dirSortState={};
function dirGrid(cfg){
  // cfg: {title, arrKey, table, modalFn, cols:[{key,label,text(row),cell(row)?,filter:'text'|'select',options(rows)?}], emptyText, filterRows?}
  // filterRows — отбор ДО фильтров пользователя: одна таблица показывается на двух
  // вкладках (обычные партнёры и Барахолка), и значения выпадающих фильтров должны
  // считаться уже по своей половине, иначе в списке городов будут чужие города.
  const arr=cfg.filterRows?cfg.filterRows(S[cfg.arrKey]||[]):(S[cfg.arrKey]||[]);
  // filterKey — свой набор фильтров, когда одна таблица показана несколькими списками
  // (наборы статусов заказа): иначе набранное в одном списке осталось бы в соседнем.
  const fkey=cfg.filterKey||cfg.arrKey;
  if(!dirFilters[fkey])dirFilters[fkey]={};
  const f=dirFilters[fkey];
  // если выбранное значение select-фильтра больше не доступно с учётом других фильтров — сбрасываем
  cfg.cols.forEach(c=>{
    if(c.filter!=='select'||!f[c.key])return;
    const base=arr.filter(row=>cfg.cols.every(oc=>{
      if(oc.key===c.key)return true;
      const ov=f[oc.key];if(!ov)return true;
      const t=(oc.text?oc.text(row):'')+'';
      if(oc.filter==='select')return t===ov;
      return t.toLowerCase().includes(ov.toLowerCase());
    }));
    const vals=new Set(base.map(r=>c.text?c.text(r):'').filter(Boolean));
    if(!vals.has(f[c.key]))f[c.key]='';
  });
  // применяем фильтры
  const filtered=arr.filter(row=>cfg.cols.every(c=>{
    const fv=f[c.key];if(!fv)return true;
    const cellText=(c.text?c.text(row):'')+'';
    if(c.filter==='select')return cellText===fv; // для select сравниваем по тексту значения
    return cellText.toLowerCase().includes(fv.toLowerCase());
  }));
  if(cfg.sort)filtered.sort(cfg.sort);
  // c.sortNum(row) — колонку можно сортировать нажатием на заголовок (05.12.2026, «Проводок с 2026» в кассах):
  // по убыванию → по возрастанию → как было
  const sk=dirSortState[fkey];const sc=sk&&cfg.cols.find(c=>c.key===sk.key&&c.sortNum);
  if(sc)filtered.sort((a,b)=>(sc.sortNum(a)-sc.sortNum(b))*(sk.dir==='asc'?1:-1));
  // строка фильтров
  // cfg.rowNum — колонка с номером строки слева (просьба владельца 30.11.2026, грид партнёров).
  // Номер считается по ВИДИМОМУ списку, большее число сверху: в полном списке из 200
  // первая строка — 200, после фильтра из 40 — 40. Снизу всегда 1.
  const numTh=cfg.rowNum?'<th class="dir-num">№</th>':'', numFilterTh=cfg.rowNum?'<th></th>':'';
  const filterRow=`<tr class="filter-row">${numFilterTh}${cfg.cols.map(c=>{
    if(c.filter==='select'){
      // опции строим из строк, прошедших фильтры ОСТАЛЬНЫХ колонок,
      // чтобы, например, при выбранном городе показывались только его районы
      const base=arr.filter(row=>cfg.cols.every(oc=>{
        if(oc.key===c.key)return true; // свой фильтр не учитываем
        const ov=f[oc.key];if(!ov)return true;
        const t=(oc.text?oc.text(row):'')+'';
        if(oc.filter==='select')return t===ov;
        return t.toLowerCase().includes(ov.toLowerCase());
      }));
      const vals=[...new Set(base.map(r=>c.text?c.text(r):'').filter(Boolean))].sort();
      // если выбранного значения больше нет среди доступных — сбрасываем
      if(f[c.key]&&!vals.includes(f[c.key]))f[c.key]='';
      return `<th><select class="dir-filter" data-fk="${c.key}"><option value="">Все</option>${vals.map(v=>`<option value="${esc(v)}" ${f[c.key]===v?'selected':''}>${esc(v)}</option>`).join('')}</select></th>`;
    }
    if(c.filter==='none')return `<th></th>`;
    return `<th><input class="dir-filter" data-fk="${c.key}" placeholder="фильтр…" value="${esc(f[c.key]||'')}"></th>`;
  }).join('')}<th></th></tr>`;
  const head=`<tr>${numTh}${cfg.cols.map(c=>c.sortNum?`<th data-dirsort="${c.key}" style="cursor:pointer;user-select:none" title="Сортировать">${esc(c.label)} ${sc&&sc.key===c.key?(sk.dir==='asc'?'↑':'↓'):'<span style="opacity:.35">↕</span>'}</th>`:`<th>${esc(c.label)}</th>`).join('')}<th></th></tr>`;
  const body=filtered.length?filtered.map((row,i)=>`<tr data-dirrow="${row.id}" style="cursor:pointer">${cfg.rowNum?`<td class="dir-num">${filtered.length-i}</td>`:''}${cfg.cols.map(c=>`<td>${c.cell?c.cell(row):esc(c.text?c.text(row):'')||'—'}</td>`).join('')}<td>${dirActions(row.id)}</td></tr>`).join('')
    :`<tr><td colspan="${cfg.cols.length+1+(cfg.rowNum?1:0)}" style="text-align:center;color:var(--muted);padding:30px">Ничего не найдено</td></tr>`;
  // c.total(rows) — итог колонки по ВИДИМЫМ строкам, строкой под таблицей (05.12.2026, «Аренда за ИП» в кассах)
  const foot=cfg.cols.some(c=>c.total)&&filtered.length?`<tfoot><tr class="dir-total">${cfg.rowNum?'<td></td>':''}${cfg.cols.map((c,i)=>`<td>${c.total?c.total(filtered):(i===0?'<strong>Итого</strong>':'')}</td>`).join('')}<td></td></tr></tfoot>`:'';
  const table=arr.length?`<div class="table-scroll"><table><thead>${head}${filterRow}</thead><tbody>${body}</tbody>${foot}</table></div>`
    :`<div class="empty"><div class="big">${esc(cfg.emptyText||'Список пуст')}</div></div>`;
  // счётчик: при активном фильтре показываем «найдено / всего», иначе просто всего
  const anyFilter=cfg.cols.some(c=>f[c.key]);
  const countLabel=anyFilter?`${filtered.length} / ${arr.length}`:String(arr.length);
  dirShell(cfg.title,countLabel,()=>cfg.modalFn(),table);
  // привязки
  bindDir(cfg.table,cfg.arrKey,cfg.modalFn);
  if(DIR_ARCHIVE_TABLES.includes(cfg.table))dirArchivedBlock(cfg);
  // двойной клик по строке открывает карточку (кроме кликов по кнопкам действий)
  $('dirContent').querySelectorAll('[data-dirrow]').forEach(tr=>tr.ondblclick=e=>{
    if(e.target.closest('button,a,select,input'))return;
    if(dirCanEdit())cfg.modalFn(tr.dataset.dirrow);
  });
  $('dirContent').querySelectorAll('.dir-filter').forEach(el=>{
    const ev=el.tagName==='SELECT'?'onchange':'oninput';
    el[ev]=()=>{f[el.dataset.fk]=el.value;redrawDirGrid(cfg);};
  });
  $('dirContent').querySelectorAll('[data-dirsort]').forEach(th=>th.onclick=()=>{
    const k=th.dataset.dirsort,cur=dirSortState[fkey];
    dirSortState[fkey]=!cur||cur.key!==k?{key:k,dir:'desc'}:(cur.dir==='desc'?{key:k,dir:'asc'}:null);
    dirGrid(cfg);
  });
  // cfg.after — привязки самого справочника; зовётся и при перерисовке от фильтров
  if(cfg.after)cfg.after();
}
function redrawDirGrid(cfg){
  // перерисовываем только тело+фильтры, сохраняя фокус — проще целиком, но вернём фокус
  const active=document.activeElement;const fk=active&&active.dataset?active.dataset.fk:null;const pos=active&&active.selectionStart;
  dirGrid(cfg);
  if(fk){const el=$('dirContent').querySelector(`.dir-filter[data-fk="${fk}"]`);if(el){el.focus();try{el.setSelectionRange(pos,pos);}catch(e){}}}
}

/* Число заказов партнёра за период — колонка «Заказов» и фильтр «Заказы созданы с — по» над гридом
   (просьба владельца 08.12.2026). Считает база (`partner_order_counts`: по partner_id, а без него —
   по названию отправителя), день по Астане. По умолчанию — с 1-го числа месяца по сегодня. */
const ptCnt={from:'',to:'',map:null,key:'',busy:false};
function ptCntOf(p){return (ptCnt.map&&ptCnt.map[p.id])||0;}
function ptCntBarHtml(){
  if(!ptCnt.from){ptCnt.to=localToday();ptCnt.from=ptCnt.to.slice(0,8)+'01';}
  // своя разметка (.ptcnt в конце css/app.css), а не общий .filters: на телефоне поля и кнопки вставали столбиком
  // разной ширины по центру (жалоба владельца 12.12.2026). Теперь: подпись, две даты в ряд, две равные кнопки.
  return `<div class="ptcnt">
    <span class="ptcnt-lbl">Заказы созданы</span>
    <div class="ptcnt-dates"><span>с</span><input type="date" id="ptCntFrom" value="${esc(ptCnt.from)}">
      <span>по</span><input type="date" id="ptCntTo" value="${esc(ptCnt.to)}"></div>
    <div class="ptcnt-btns"><button type="button" class="btn ghost sm" id="ptCntToday">Сегодня</button>
      <button type="button" class="btn ghost sm" id="ptCntMonth">Этот месяц</button></div>
    <span id="ptCntNote" class="ptcnt-note"></span></div>`;
}
function ptCntBind(){
  const go=()=>{const f=$('ptCntFrom').value,t=$('ptCntTo').value;
    if(!f||!t){toast('Укажите обе даты');return;}
    if(f>t){toast('Дата «с» позже даты «по»');return;}
    ptCnt.from=f;ptCnt.to=t;ptCntLoad(true);};
  $('ptCntFrom').onchange=go;$('ptCntTo').onchange=go;
  $('ptCntToday').onclick=()=>{$('ptCntFrom').value=$('ptCntTo').value=localToday();go();};
  $('ptCntMonth').onclick=()=>{const t=localToday();$('ptCntFrom').value=t.slice(0,8)+'01';$('ptCntTo').value=t;go();};
  ptCntLoad(false);
}
async function ptCntLoad(force){
  const key=ptCnt.from+'|'+ptCnt.to;
  if(!force&&ptCnt.map&&ptCnt.key===key){ptCntNote();return;}
  if(ptCnt.busy===key)return;
  ptCnt.busy=key;ptCnt.map=null;
  if($('ptCntNote'))$('ptCntNote').textContent='считаем…';
  const {data,error}=await sb.rpc('partner_order_counts',{p_from:ptCnt.from,p_to:ptCnt.to});
  if(ptCnt.busy!==key)return;
  ptCnt.busy=false;
  if(error){console.error('partner_order_counts',error);if($('ptCntNote'))$('ptCntNote').textContent='не удалось посчитать: '+error.message;return;}
  const m={};(data||[]).forEach(r=>{m[r.partner_id]=+r.n||0;});
  ptCnt.map=m;ptCnt.key=key;
  if(S.tab==='partners'&&partnersTab!=='cpa'&&partnersTab!=='churn'&&$('dirContent'))dirPartners(partnersTab==='baraholka'||(typeof partnersBarOnly==='function'&&partnersBarOnly()));
  ptCntNote();
}
function ptCntNote(){if($('ptCntNote'))$('ptCntNote').textContent='— столбец «Заказов» в таблице';}

/* Партнёры */
// Барахолка — это те же партнёры, отмеченные галочкой, а не отдельная таблица:
// заказ ссылается на партнёра из общего справочника, и вторая таблица заставила бы
// тянуть вторую связь через всю систему.
function dirPartners(onlyBar){
  const bar=p=>!!p.is_baraholka;
  dirGrid({rowNum:true,title:onlyBar?'Партнёры Jyldam Almaty Baraholka':'Справочник партнёров',arrKey:'partners',table:'partners',modalFn:partnerModal,
    filterRows:rows=>rows.filter(p=>onlyBar?bar(p):!bar(p)),
    emptyText:onlyBar?'Пока нет партнёров Барахолки — поставьте галочку в карточке партнёра':'Список партнёров пуст',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[
      {key:'name',label:'Наименование',filter:'text',text:p=>p.name||'',cell:p=>`<strong>${esc(p.name)}</strong>`},
      {key:'city',label:'Город',filter:'select',text:p=>cityName(p.city_id),cell:p=>cityPill(p.city_id)},
      {key:'district',label:'Район',filter:'select',text:p=>p.district_id?districtName(p.district_id):'',cell:p=>p.district_id?`<span class="pill moss">${esc(districtName(p.district_id))}</span>`:'—'},
      {key:'address',label:'Адрес',filter:'text',text:p=>p.address||''},
      {key:'sales',label:'Менеджер продаж',filter:'select',text:p=>p.sales_id?salesName(p.sales_id):''},
      {key:'proc',label:'Обработчик',filter:'select',text:p=>p.processor_id?processorName(p.processor_id):''},
      // Курьер, который обычно ездит к партнёру (db/71). Его же назначает ИИ-ассистент WhatsApp.
      ...(partnerCourierReady()?[{key:'courier',label:'Курьер',filter:'select',
        text:p=>p.courier_id?courierName(p.courier_id):''}]:[]),
      {key:'tpost',label:'S почта',filter:'select',text:p=>p.tariff_post!=null&&p.tariff_post!==''?(+p.tariff_post).toLocaleString('ru-RU')+' ₸':''},
      // число заказов партнёра за период фильтра над гридом (просьба владельца 08.12.2026)
      {key:'ocnt',label:'Заказов',filter:'none',sortNum:p=>ptCntOf(p),
        text:p=>String(ptCntOf(p)),
        cell:p=>ptCnt.map?`<strong>${ptCntOf(p).toLocaleString('ru-RU')}</strong>`:'<span style="color:var(--muted)">…</span>',
        total:rows=>ptCnt.map?`<strong>${rows.reduce((a,p)=>a+ptCntOf(p),0).toLocaleString('ru-RU')}</strong>`:''},
      {key:'tcour',label:'S курьер',filter:'select',text:p=>p.tariff_courier!=null&&p.tariff_courier!==''?(+p.tariff_courier).toLocaleString('ru-RU')+' ₸':''},
      // видно сразу, у кого доля менеджера зафиксирована, а у кого считается разницей
      ...(dailyPickupReady()?[{key:'daily',label:'Ежедн. забор',filter:'select',
        text:p=>p.daily_pickup?'каждый день':'—'}]:[]),
      ...(chatOrdersReady()?[{key:'chat',label:'Заказы через чат',filter:'select',
        text:p=>p.chat_orders?'принимаются':'—'}]:[]),
      ...(senderPaysReady()?[{key:'spay',label:'Оплачено отправителем',filter:'select',
        text:p=>p.sender_pays?'да':'—'}]:[]),
      ...(salesFixedReady()?[{key:'smpost',label:'Доля · почта',filter:'select',
        text:p=>p.sales_margin_fixed!=null&&p.sales_margin_fixed!==''?(+p.sales_margin_fixed).toLocaleString('ru-RU')+' ₸':'по разнице'}]:[]),
      // Колонки и поля «Доля · курьер» НЕТ (просьба владельца 24.11.2026): по политике надбавки
      // по курьеру нет вовсе, и поле только путало. Сама колонка в базе осталась, см. сохранение.
    ]});
}
// Пересчёт снимка доли менеджера в уже созданных заказах партнёра. Отдельной функцией
// и с вопросом: деньги уже посчитаны, и менять их молча нельзя.
//
// ТОЛЬКО ТЕКУЩИЙ МЕСЯЦ — требование владельца от 01.10.2026: «старые за прошлые месяцы
// не менять, считать с октября». Прошлые месяцы закрыты и по ним выплачено, а заказы
// текущего месяца, созданные ДО того как поле заполнили, иначе остались бы со старым
// снимком — и месяц посчитался бы наполовину по-старому.
//
// Поставили число — пишем его в заказы партнёра ЗА ЭТОТ МЕСЯЦ, где указан менеджер.
// Очистили поле — СТИРАЕМ снимок, и доля снова считается на лету разницей с базовым
// тарифом: записать «правильное» число пачкой нельзя, оно у каждого заказа своё
// (тип доставки и базовый тариф того месяца).
//
// Берутся только заказы с partner_id — у созданных пачкой из заявки он часто пуст
// (там партнёр определяется по названию отправителя), и до них это не дотянется.
async function syncPartnerSalesMargin(partnerId,sides){
  // ТОЛЬКО ТЕКУЩИЙ МЕСЯЦ. Месяц берётся по дате забора, а если её нет — по дате создания:
  // ровно так определяет период сама Калькуляция (ordersInOrderMonth).
  const from=localToday().slice(0,7)+'-01';
  const monthCond=`pickup_date.gte.${from},and(pickup_date.is.null,created_at.gte.${from})`;
  // Типы доставки перечисляем СПИСКОМ id, а не отрицанием: заказ без типа доставки не
  // должен попасть ни в ту, ни в другую пачку — снимок ему проставят при сохранении
  // карточки, когда тип наконец выберут.
  const typeIds=cour=>(S.delivery||[]).filter(d=>cour===/курьер/i.test(d.name||'')).map(d=>d.id);
  // «5 заказов почтовых» читается как подстрочник — склоняем и число, и прилагательное
  const skl=(n,forms)=>{const a=n%10,b=n%100;
    return forms[(a===1&&b!==11)?0:(a>=2&&a<=4&&(b<12||b>14))?1:2];};
  const mon=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'][+from.slice(5,7)-1];
  // считаем ПЕРЕД вопросом: обещать пересчёт там, где считать нечего, незачем
  const plan=[];
  for(const s of sides){
    const ids=typeIds(s.courier);
    if(!ids.length)continue;
    const {count}=await sb.from('orders').select('id',{count:'exact',head:true})
      .eq('partner_id',partnerId).not('sales_id','is',null).or(monthCond).in('delivery_id',ids);
    if(count)plan.push(Object.assign({},s,{count}));
  }
  if(!plan.length)return '';
  const what=s=>s.val==null||s.val===''
    ? 'вернуть расчёт по разнице с базовым тарифом'
    : `проставить ${(+s.val).toLocaleString('ru-RU')} ₸`;
  if(!confirm(`За ${mon} у партнёра `+plan.map(s=>`${s.count} ${skl(s.count,s.noun)}`).join(' и ')
    +` с указанным менеджером.\n\n`
    +plan.map(s=>`По ${s.label}: ${what(s)}`).join('\n')+`\n\n`
    +`Прошлые месяцы не трогаем. Откажетесь — новые значения подействуют только на заказы, созданные дальше.`))return '';
  let done=0,err='';
  for(const s of plan){
    const setTo=s.val==null||s.val===''?null:+s.val;
    const {data,error}=await sb.from('orders').update({sales_margin:setTo})
      .eq('partner_id',partnerId).not('sales_id','is',null).or(monthCond)
      .in('delivery_id',typeIds(s.courier)).select('id');
    if(error){console.error('sync sales margin',error);err=' (но долю в заказах обновить не удалось: '+error.message+')';continue;}
    const ids=new Set((data||[]).map(x=>x.id));
    (S.orders||[]).forEach(o=>{if(ids.has(o.id))o.sales_margin=setTo;});
    done+=(data||[]).length;
  }
  if(err)return err;
  return ` · доля менеджера пересчитана в ${done} ${skl(done,['заказе','заказах','заказах'])} за ${mon}`;
}
// ДОЛЯ МЕНЕДЖЕРА У НОВОГО ПАРТНЁРА — ПОЛИТИКА 02.11.2026: «на почтовых заказах у всех
// менеджеров 110, на курьерских надбавки нет». `db/56` проставил это существующим
// партнёрам разом, но у НОВОГО карточка открывалась с пустыми полями, а пустое поле
// уходит в базу как null — и его почтовые заказы молча несли бы ноль (так и вышло у
// трёх заказов 02.11.2026). Значение по умолчанию в самой базе тут не спасает:
// сохранение шлёт null ЯВНО, и default не применяется.
//
// Это ПОДСТАВКА В ФОРМУ, а не второй источник суммы: человек видит числа в полях и
// может их изменить, а считается по-прежнему то, что записано у партнёра.
const SALES_MARGIN_NEW_POST=110;   // почтовая доля у нового партнёра
const SALES_MARGIN_NEW_COUR=0;     // курьерская — надбавки нет
function partnerModal(id){
  const p=id?S.partners.find(x=>x.id===id):{name:'',city_id:'',district_id:'',address:'',phone:'',sales_id:'',processor_id:'',tariff_post:'',tariff_courier:'',
    sales_margin_fixed:SALES_MARGIN_NEW_POST,sales_margin_courier:SALES_MARGIN_NEW_COUR,
    chat_orders:true}; // приём заказов сообщением включён всем партнёрам (решение владельца 27.11.2026) — новому тоже
  const dOpts=cid=>districtsOf('pickup',cid,p.district_id);
  // «Физ лицо Алматы» и «Физ лицо Астана» — не магазины, а разовые клиенты: адрес и район
  // у каждого заказа свои (для этого в карточке заказа есть отдельное поле
  // «Адрес откуда забрали»). Держать их в карточке партнёра нечем — она одна на всех.
  // А карточка не сохранялась без адреса и района, и из-за этого у этих двух партнёров
  // нельзя было задать даже обработчика: форма упиралась в поля, которых у них не бывает.
  const fizCard=isFizlicoName(p.name);
  /* Курьеры — того же города, что партнёр, как в карточке заявки (cOpts в js/10). Уже
     выбранный остаётся в списке, даже если он из другого города: молча выбросить его
     значило бы стереть поле при первом же сохранении. У «Физ лицо» поля нет вовсе:
     это общая карточка разовых отправителей, адреса каждый раз разные. */
  const pCourierOpts=(cid,cur)=>{
    const list=(S.couriers||[]).filter(c=>!cid||!c.city_id||c.city_id===cid||c.id===cur);
    return '<option value="">— не назначен —</option>'+list.map(c=>`<option value="${c.id}" ${cur===c.id?'selected':''}>${esc(c.fio||'')}${cid&&c.city_id&&c.city_id!==cid?' (другой город)':''}</option>`).join('');
  };
  const star=need=>need?' <span style="color:var(--rust)">*</span>':'';
  const fizHint='<span class="hint">У физ. лица адрес свой в каждом заказе — здесь можно оставить пустым</span>';
  showModal(id?'Партнёр':'Новый партнёр',`
    <div class="field"><label>Наименование <span style="color:var(--rust)">*</span></label><input id="p_name" value="${esc(p.name)}"></div>
    <div class="field"><label>Город <span style="color:var(--rust)">*</span></label><select id="p_city"><option value="">—</option>${S.cities.map(c=>`<option value="${c.id}" ${p.city_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Район${star(!fizCard)}</label><select id="p_district"><option value="">—</option>${dOpts(p.city_id).map(d=>`<option value="${d.id}" ${p.district_id===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}</select>${fizCard?fizHint:''}</div>
    <div class="field"><label>Адрес${star(!fizCard)}</label><input id="p_addr" value="${esc(p.address)}">${fizCard?fizHint:''}</div>
    <div class="field"><label>Телефон${star(!fizCard)}</label><input id="p_phone" inputmode="numeric">${fizCard?fizHint:''}</div>
    ${partnerExtraPhonesReady()&&!fizCard?`<div class="field"><label>Дополнительные номера</label><input id="p_xphones" inputmode="tel" value="${esc(parseExtraPhones(p.extra_phones).list.map(d=>'+7'+d).join(', '))}" placeholder="+77071234567, +77019876543"><span class="hint">Другие номера этого магазина — продавца, второго телефона. Через запятую. По ним ассистент WhatsApp узнаёт магазин и не заводит его второй раз.</span></div>`:''}
    <div class="field"><label>Менеджер по продажам <span style="color:var(--rust)">*</span></label><select id="p_sales"><option value="">—</option>${S.sales.map(s=>`<option value="${s.id}" ${p.sales_id===s.id?'selected':''}>${esc(s.fio)}</option>`).join('')}</select></div>
    <div class="field"><label>Обработчик <span style="color:var(--rust)">*</span></label><select id="p_proc"><option value="">—</option>${S.processors.map(s=>`<option value="${s.id}" ${p.processor_id===s.id?'selected':''}>${esc(s.fio)}</option>`).join('')}</select></div>
    ${partnerCourierReady()&&!fizCard?`<div class="field"><label>Курьер</label><select id="p_courier">${pCourierOpts(p.city_id,p.courier_id)}</select>
      <small style="color:var(--muted);font-size:12px">Кто обычно ездит к партнёру на забор. Сначала заполнено по заявкам за 90 дней — курьер, назначавшийся чаще всех. Его же ставит ИИ-ассистент WhatsApp, когда сам заводит заявку.</small></div>`:''}
    <div class="field full"><label>Тариф по размеру пакета</label>
      <div class="grid2">
        <div class="field"><label>S · почтовая (₸) <span style="color:var(--rust)">*</span></label><input type="number" min="0" id="p_tpost" value="${esc(p.tariff_post)}" placeholder="0"></div>
        <div class="field"><label>S · курьерская (₸) <span style="color:var(--rust)">*</span></label><input type="number" min="0" id="p_tcour" value="${esc(p.tariff_courier)}" placeholder="0"></div>
        <div class="field"><label>M · почтовая (₸) <span style="color:var(--rust)">*</span></label><input type="number" min="0" id="p_tpost_m" value="${esc(isExplicitNum(p.tariff_post_m)?p.tariff_post_m:2500)}"></div>
        <div class="field"><label>M · курьерская (₸) <span style="color:var(--rust)">*</span></label><input type="number" min="0" id="p_tcour_m" value="${esc(isExplicitNum(p.tariff_courier_m)?p.tariff_courier_m:5000)}"></div>
        <div class="field"><label>L · почтовая (₸) <span style="color:var(--rust)">*</span></label><input type="number" min="0" id="p_tpost_l" value="${esc(isExplicitNum(p.tariff_post_l)?p.tariff_post_l:3000)}"></div>
        <div class="field"><label>L · курьерская (₸) <span style="color:var(--rust)">*</span></label><input type="number" min="0" id="p_tcour_l" value="${esc(isExplicitNum(p.tariff_courier_l)?p.tariff_courier_l:7000)}"></div>
      </div>
      <small style="color:var(--muted);font-size:12px;display:block;margin:-6px 0 12px">S — тариф, который уже был в карточке. Сводка берёт S, M или L по размеру, который стоит в карточке заказа.</small>
    </div>
    ${salesFixedReady()?`<div class="grid2">
      <div class="field"><label>Доля менеджера · почта (₸)</label>
        <input type="number" min="0" id="p_smargin" value="${esc(p.sales_margin_fixed)}" placeholder="по разнице с базовым"></div>
    </div>
    <small style="color:var(--muted);font-size:12px;display:block;margin:-6px 0 12px">Сколько с ОДНОГО почтового заказа идёт менеджеру по продажам. По курьерским надбавки нет.
      Пусто — считается как раньше, разницей между тарифом партнёра и базовым тарифом компании.
      Заполнено — ровно эта сумма, остаток остаётся прибылью компании: тариф 2000 и доля 110 означают, что 200 ₸ компания держит себе.
      Поле нужно и партнёрам с тарифом 0, которые платят раз в месяц по счёту: по ним разница не насчитает ничего никогда.</small>`:''}
    ${typeof settlementsPartnerExtra==='function'?settlementsPartnerExtra(p):''}
    ${baraholkaReady()?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="p_bar" ${p.is_baraholka?'checked':''}> Jyldam Almaty Baraholka <span class="pom-paidhint">(заказы считаются по своим нормативам; на уже созданные не влияет)</span></label>`:''}
    ${senderPaysReady()?`<label class="pom-paid" id="p_spay_w" style="margin-top:4px"><input type="checkbox" id="p_spay" ${p.sender_pays?'checked':''}> Оплачено отправителем <span class="pom-paidhint">(новые заказы этого партнёра сразу получают эту отметку: получателю и в KET уходит сумма 0, а цена доставки по тарифу записывается долгом партнёра во взаиморасчёты и идёт в Калькуляцию; на уже созданные заказы не влияет)</span></label>`:''}
    <label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="p_protected" ${p.is_protected?'checked':''}> Неприкосновенный <span class="pom-paidhint">(любой размер пакета — по тарифу выше, без надбавок S/M/L)</span></label>
    ${dailyPickupReady()?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="p_daily" ${p.daily_pickup?'checked':''}> Ежедневный забор <span class="pom-paidhint">(каждое утро в 07:00 на этот магазин сама создаётся заявка на забор — без курьера и без заказов, курьера назначает менеджер)</span></label>`:''}
    ${chatOrdersReady()&&!fizCard&&!p.is_baraholka?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="p_chat" ${p.chat_orders?'checked':''}> Заказы через чат <span class="pom-paidhint">(партнёр присылает данные получателя сообщением в WhatsApp, ассистент сам заводит заказ и отвечает номером для пакета; работает, когда в «WhatsApp Ассистент» → «ИИ ассистент» включён приём заказов; номер партнёра — поле «Телефон» выше)</span></label>`:''}
    <div class="field"><label>Условная сумма заказа при прямой оплате (₸)</label><input type="number" min="0" id="p_direct_pay" value="${esc(p.direct_pay_amount)}" placeholder="например 3000"><small style="color:var(--muted);font-size:12px">Для партнёров с тарифом 0 (платят за доставку сами, напрямую, минуя сумму заказа). Эта сумма подставится в «Калькуляцию» как условная выручка, чтобы такие заказы не выглядели чистым убытком.</small></div>
    <div class="field"><label>Доступ в кабинет партнёра</label>
      <input id="p_qr" value="${esc(p.qr_code||'')}" readonly placeholder="код ещё не выдан"
        style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;letter-spacing:.02em">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:8px">
        <button type="button" class="btn ghost sm" id="p_gen_qr">🔐 ${p.qr_code?'Сменить код':'Выдать код'}</button>
        <button type="button" class="btn ghost sm" id="p_copy_qr">📋 Скопировать ссылку</button>
        <button type="button" class="btn ghost sm" id="p_show_qr">🔳 Показать QR</button>
      </div>
      <small style="color:var(--muted);font-size:12px">Ссылка с этим кодом пускает в кабинет <b>без пароля</b> — отправляйте её только самому партнёру. Смена кода сразу ломает старую ссылку.</small>
      <div id="p_qr_box" style="margin-top:10px"></div>
    </div>
    ${id?`<div class="field"><label>Приём заказов по API</label>
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span class="wh-cat">${p.api_token_hash?'✅ токен настроен':'токен не выдан'}</span>
        <button type="button" class="btn ghost sm" id="p_gen_token">🔑 ${p.api_token_hash?'Перевыпустить токен':'Выдать токен'}</button>
      </div>
      <small style="color:var(--muted);font-size:12px">Партнёр сможет присылать готовые заказы напрямую через API — они автоматически попадут в «Заказы» с заявкой на забор, выделены другим цветом. Перевыпуск токена отзывает старый — если у партнёра уже настроена интеграция, старый токен перестанет работать.</small>
      <div id="p_token_reveal"></div>
    </div>`:''}
    ${id?`<div class="field" id="p_shopacc"></div>`:''}`,
    async()=>{
      // проверка обязательных полей (кроме QR-кода)
      // Имя берём из ПОЛЯ, а не из p: партнёра могли только что переименовать в физ. лицо
      // или обратно, и проверка должна идти по тому, что сохраняется.
      const fiz=isFizlicoName(val('p_name'));
      const req=[
        ['p_name','Укажите наименование',()=>val('p_name').trim()],
        ['p_city','Выберите город',()=>val('p_city')],
        // Телефон здесь той же природы, что адрес: у «физ лица» он свой в каждом заказе,
        // а в карточке партнёра используется только для показа в кабинете партнёра.
        ...(fiz?[]:[
          ['p_district','Выберите район',()=>val('p_district')],
          ['p_addr','Укажите адрес',()=>val('p_addr').trim()],
          ['p_phone','Укажите телефон',()=>phoneVal('p_phone').length>=10],
        ]),
        ['p_sales','Выберите менеджера по продажам',()=>val('p_sales')],
        ['p_proc','Выберите обработчика',()=>val('p_proc')],
        ['p_tpost','Укажите тариф S почтовой доставки',()=>val('p_tpost')!==''],
        ['p_tcour','Укажите тариф S курьерской доставки',()=>val('p_tcour')!==''],
        ['p_tpost_m','Укажите тариф M почтовой доставки',()=>val('p_tpost_m')!==''],
        ['p_tcour_m','Укажите тариф M курьерской доставки',()=>val('p_tcour_m')!==''],
        ['p_tpost_l','Укажите тариф L почтовой доставки',()=>val('p_tpost_l')!==''],
        ['p_tcour_l','Укажите тариф L курьерской доставки',()=>val('p_tcour_l')!==''],
      ];
      for(const [fid,msg,ok] of req){
        if(!ok()){toast(msg);const el=$(fid);if(el){el.focus();el.style.borderColor='var(--rust)';}return false;}
      }
      const name=val('p_name').trim();
      // Дополнительные номера: каждый — казахстанский, и ни один не занят другим партнёром.
      // Номер у двух магазинов сразу — и ассистент не поймёт, от кого заявка.
      let xPhones=null;
      if($('p_xphones')){
        const px=parseExtraPhones(val('p_xphones'));
        const stop=msg=>{toast(msg);const el=$('p_xphones');el.focus();el.style.borderColor='var(--rust)';return false;};
        if(px.bad.length)return stop('Не похоже на номер: '+px.bad.slice(0,3).join(', ')+'. Нужен номер вида +77071234567');
        const main=phoneVal('p_phone').replace(/\D/g,'').slice(-10);
        xPhones=px.list.filter(d=>d!==main);
        for(const d of [main,...xPhones].filter(Boolean)){
          const other=(S.partners||[]).find(x=>x.id!==id&&partnerPhones10(x).includes(d));
          // основной телефон у двух карточек встречался и раньше — за него не останавливаем
          if(other&&d!==main)return stop('Номер +7'+d+' уже записан у партнёра «'+(other.name||'')+'». Один номер — один магазин.');
        }
      }
      const row={name,city_id:val('p_city')||null,district_id:val('p_district')||null,address:val('p_addr').trim(),phone:phoneVal('p_phone'),sales_id:val('p_sales')||null,processor_id:val('p_proc')||null,
        tariff_post:val('p_tpost')!==''?parseFloat(val('p_tpost')):null,tariff_courier:val('p_tcour')!==''?parseFloat(val('p_tcour')):null,
        tariff_post_m:val('p_tpost_m')!==''?parseFloat(val('p_tpost_m')):null,tariff_courier_m:val('p_tcour_m')!==''?parseFloat(val('p_tcour_m')):null,
        tariff_post_l:val('p_tpost_l')!==''?parseFloat(val('p_tpost_l')):null,tariff_courier_l:val('p_tcour_l')!==''?parseFloat(val('p_tcour_l')):null,
        qr_code:val('p_qr').trim()||null,
        direct_pay_amount:val('p_direct_pay')!==''?parseFloat(val('p_direct_pay')):null,
        is_protected:!!($('p_protected')&&$('p_protected').checked),
        ...($('p_bar')?{is_baraholka:!!$('p_bar').checked}:{}),
        // галочка имеет смысл только у партнёра Барахолки: сняли «Барахолку» — снимается и она
        ...($('p_spay')?{sender_pays:!!$('p_spay').checked}:{}),
        ...($('p_daily')?{daily_pickup:!!$('p_daily').checked}:{}),
        ...($('p_chat')?{chat_orders:!!$('p_chat').checked}:{}),
        ...($('p_courier')?{courier_id:val('p_courier')||null}:{}),
        ...(xPhones?{extra_phones:xPhones.join(', ')||null}:{}),
        // поля шлём, только когда колонки в базе есть: иначе PostgREST отклонит ВЕСЬ
        // запрос, и карточка перестанет сохраняться вместе со всеми остальными полями
        ...($('p_smargin')?{sales_margin_fixed:val('p_smargin')!==''?parseFloat(val('p_smargin')):null}:{}),
        // Курьерской доли в карточке нет. НОВОМУ партнёру пишем ноль явно: пустое значение
        // означало бы «считай по разнице с базовым», а по политике надбавки по курьеру нет.
        // У существующего поле не трогаем вовсе — что стоит в базе, то и остаётся.
        ...(!id&&salesCourierReady()?{sales_margin_courier:SALES_MARGIN_NEW_COUR}:{})};
      let syncMsg='';
      if(id){
        const before=S.partners.find(x=>x.id===id);
        const normT=v=>v==null||v===''?'':String(+v);
        const oldPost=before?before.tariff_post:null;
        const oldCourier=before?before.tariff_courier:null;
        const oldSize={
          tariff_post:oldPost,tariff_courier:oldCourier,
          tariff_post_m:before?before.tariff_post_m:null,tariff_courier_m:before?before.tariff_courier_m:null,
          tariff_post_l:before?before.tariff_post_l:null,tariff_courier_l:before?before.tariff_courier_l:null,
        };
        const tariffChanged=!!(before&&['tariff_post','tariff_courier','tariff_post_m','tariff_courier_m','tariff_post_l','tariff_courier_l']
          .some(k=>normT(oldSize[k])!==normT(row[k])));
        const salesChanged=before&&before.sales_id!==row.sales_id;
        const procChanged=before&&before.processor_id!==row.processor_id;
        const norm=v=>v==null||v===''?'':String(+v);
        const changedSides=[
          {key:'sales_margin_fixed',  courier:false,label:'почте',
           noun:['почтовый заказ','почтовых заказа','почтовых заказов']},
          {key:'sales_margin_courier',courier:true, label:'курьеру',
           noun:['курьерский заказ','курьерских заказа','курьерских заказов']},
        ].filter(x=>before&&(x.key in row)&&norm(before[x.key])!==norm(row[x.key]));
        const u=await dbUpdate('partners',id,row);if(!u)return false;Object.assign(before,u);
        if(tariffChanged&&typeof applyPartnerTariffToOrders==='function'){
          try{
            const n=await applyPartnerTariffToOrders(before,oldSize);
            if(n)syncMsg+=` · тариф применён к ${n} ранее созданным заказам`;
          }catch(e){console.error('partner tariff orders',e);syncMsg+=' · тариф в старые заказы не перенёсся';}
        }
        // ДОЛЮ МЕНЕДЖЕРА В УЖЕ СОЗДАННЫХ ЗАКАЗАХ спрашиваем отдельно и только при явном
        // согласии: она записана снимком в самом заказе (иначе подъём тарифа пересчитал бы
        // прошлые месяцы), и правка задним числом меняет уже посчитанную зарплату.
        if(changedSides.length)syncMsg+=await syncPartnerSalesMargin(id,changedSides.map(x=>
          Object.assign({},x,{val:row[x.key]})));
        // менеджер/обработчик у партнёра сменился — подтягиваем это же на ВСЕ уже существующие
        // заказы этого партнёра, а не только на новые (иначе старые заказы «зависают» на прежнем
        // менеджере навсегда, и это приходится чинить руками)
        if(salesChanged||procChanged){
          const patch={};
          if(salesChanged)patch.sales_id=row.sales_id;
          if(procChanged)patch.processor_id=row.processor_id;
          const {data:updated,error}=await sb.from('orders').update(patch).eq('partner_id',id).select('id');
          if(error){console.error('sync orders manager',error);syncMsg=' (но не удалось обновить менеджера в заказах: '+error.message+')';}
          else if(updated&&updated.length){
            const idsSet=new Set(updated.map(x=>x.id));
            S.orders.forEach(o=>{if(idsSet.has(o.id))Object.assign(o,patch);});
            syncMsg=` · обновлён менеджер в ${updated.length} существующих заказах`;
          }
        }
      }
      else{const u=await dbInsert('partners',row);if(!u)return false;S.partners.push(u);}
      if($('st_p_kaspi')&&typeof settlementsSavePartnerTerms==='function'){
        const tres=await settlementsSavePartnerTerms(id);
        if(!tres||tres.error){toast((tres&&tres.error)||'Номер Kaspi не записался');return false;}
      }
      toast('Сохранено'+syncMsg);
      // Карточку открыли из сводки взаиморасчётов: сохранение не уводит в модуль «Партнёры».
      if(typeof S!=='undefined'&&S.tab==='settlements'&&typeof renderSettlements==='function'){
        settlementsModel=null;
        renderSettlements();
      }else renderPartnersPage();
      return true;});
  attachPhone('p_phone',p.phone);
  const cs=$('p_city');cs.onchange=()=>{$('p_district').innerHTML='<option value="">—</option>'+dOpts(cs.value).map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join('');
    const pc=$('p_courier');if(pc)pc.innerHTML=pCourierOpts(cs.value,pc.value);};
  // ---- доступ в кабинет партнёра ----
  const qrInp=$('p_qr');
  // новому партнёру код выдаём сразу, чтобы менеджер не забыл этот шаг
  if(qrInp&&!id&&!qrInp.value.trim())qrInp.value=genPartnerCode();
  const qrBox=$('p_qr_box');
  const paintQr=()=>{
    const code=qrInp?qrInp.value.trim():'';
    if(!qrBox)return;
    if(!code){qrBox.innerHTML='';return;}
    qrBox.dataset.shown='1';
    qrBox.innerHTML='<div style="background:#fff;border:1px solid var(--line);border-radius:12px;padding:12px;display:inline-block">'+
      '<img id="p_qr_img" width="200" height="200" alt="QR партнёра"></div>';
    renderQrInto($('p_qr_img'),partnerCabinetLink(code),200);
  };
  if(typeof settlementsBindPartner==='function')settlementsBindPartner(p);
  const genQr=$('p_gen_qr');
  if(genQr)genQr.onclick=()=>{
    if(qrInp.value.trim()&&!confirm('Старая ссылка партнёра перестанет работать сразу после сохранения. Сменить код?'))return;
    qrInp.value=genPartnerCode();
    genQr.textContent='🔐 Сменить код';
    toast('Код создан. Сохраните карточку и отправьте партнёру новую ссылку');
    if(qrBox&&qrBox.dataset.shown)paintQr();
  };
  const copyQr=$('p_copy_qr');
  if(copyQr)copyQr.onclick=async()=>{
    const code=qrInp.value.trim();
    if(!code){toast('Сначала выдайте код');return;}
    const link=partnerCabinetLink(code);
    try{await navigator.clipboard.writeText(link);toast('Ссылка скопирована');}
    catch(e){prompt('Скопируйте ссылку для партнёра:',link);}   // запасной путь, если буфер недоступен
  };
  const showQr=$('p_show_qr');
  if(showQr)showQr.onclick=()=>{
    if(!qrInp.value.trim()){toast('Сначала выдайте код');return;}
    paintQr();
  };
  if(id)partnerShopAccLoad(id);
  const genBtn=$('p_gen_token');
  if(genBtn)genBtn.onclick=async()=>{
    if(p.api_token_hash&&!confirm('Старый токен перестанет работать, если у партнёра уже настроена интеграция. Продолжить?'))return;
    genBtn.disabled=true;genBtn.textContent='Генерируем…';
    // случайный токен — 32 байта в hex; хешируем тем же способом (sha256), что и на сервере,
    // сохраняем только хеш — сам токен нигде не хранится, показываем один раз
    const bytes=crypto.getRandomValues(new Uint8Array(32));
    const token=Array.from(bytes).map(b=>b.toString(16).padStart(2,'0')).join('');
    const hashBuf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
    const hash=Array.from(new Uint8Array(hashBuf)).map(b=>b.toString(16).padStart(2,'0')).join('');
    const u=await dbUpdate('partners',id,{api_token_hash:hash});
    genBtn.disabled=false;genBtn.textContent='🔑 Перевыпустить токен';
    if(!u){toast('Не удалось сохранить токен');return;}
    Object.assign(p,u);
    const reveal=$('p_token_reveal');
    if(reveal)reveal.innerHTML=`<div class="hint" style="margin-top:8px;border-color:var(--rust)">
      <b>Новый токен (покажется только сейчас, потом нигде не сохранён):</b><br>
      <code style="user-select:all;word-break:break-all;font-size:13px">${esc(token)}</code><br>
      <small style="color:var(--muted)">Отдайте это партнёру вместе со ссылкой на описание: <a href="api-jyldam.html" target="_blank" rel="noopener">${esc(location.origin)}/api-jyldam.html</a></small>
    </div>`;
    toast('Токен выдан');
  };
}
/* Города */
function dirCities(){
  dirGrid({title:'Справочник городов',arrKey:'cities',table:'cities',modalFn:cityModal,emptyText:'Нет городов',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[
      {key:'name',label:'Город',filter:'text',text:c=>c.name||'',cell:c=>`<strong>${esc(c.name)}</strong>`},
      {key:'distr',label:'Районов',filter:'none',text:c=>String(S.districts.filter(d=>d.city_id===c.id).length)},
      {key:'cour',label:'Курьеров',filter:'none',text:c=>String(S.couriers.filter(k=>k.city_id===c.id).length)},
    ]});
}
function cityModal(id){const c=id?S.cities.find(x=>x.id===id):{name:''};
  showModal(id?'Город':'Новый город',`<div class="field"><label>Название города</label><input id="c_name" value="${esc(c.name)}"></div>`,
    async()=>{const name=val('c_name').trim();if(!name){toast('Укажите название');return false;}
      if(id){const u=await dbUpdate('cities',id,{name});if(!u)return false;Object.assign(S.cities.find(x=>x.id===id),u);}
      else{const u=await dbInsert('cities',{name});if(!u)return false;S.cities.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* Районы */
function dirDistricts(kind){
  kind=kind==='cpa'?'cpa':'pickup';
  dirGrid({title:kind==='pickup'?'Районы заборов':'Районы Fullfilment',arrKey:'districts',table:'districts',filterKey:'districts_'+kind,
    modalFn:id=>districtModal(id,kind),emptyText:'Нет районов',
    filterRows:rows=>rows.filter(d=>kind==='pickup'?d.kind==='pickup':d.kind!=='pickup'),
    sort:(a,b)=>cityName(a.city_id).localeCompare(cityName(b.city_id))||(a.name||'').localeCompare(b.name||''),
    cols:[
      {key:'name',label:'Район',filter:'text',text:d=>d.name||'',cell:d=>`<strong>${esc(d.name)}</strong>`},
      {key:'city',label:'Город',filter:'select',text:d=>cityName(d.city_id),cell:d=>`<span class="pill gold">${esc(cityName(d.city_id))}</span>`},
    ]});
}
function districtModal(id,kind){const d=id?S.districts.find(x=>x.id===id):{name:'',city_id:'',kind:kind||'pickup'};
  const k=d.kind==='pickup'?'pickup':(d.kind||kind||'pickup');
  if(!S.cities.length){toast('Сначала добавьте город');return;}
  showModal(id?'Район':'Новый район',`
    <div class="field"><label>Название района</label><input id="d_name" value="${esc(d.name)}"></div>
    <div class="field"><label>Город</label><select id="d_city"><option value="">—</option>${S.cities.map(c=>`<option value="${c.id}" ${d.city_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Вид района</label><select id="d_kind"><option value="pickup" ${k==='pickup'?'selected':''}>Район заборов — заявки, партнёры, заборщики</option><option value="cpa" ${k!=='pickup'?'selected':''}>Район Fullfilment — заказы Fullfilment</option></select></div>`,
    async()=>{const name=val('d_name').trim();if(!name){toast('Укажите название');return false;}if(!val('d_city')){toast('Выберите город');return false;}
      const row={name,city_id:val('d_city'),kind:val('d_kind')==='cpa'?'cpa':'pickup'};
      if(id){const u=await dbUpdate('districts',id,row);if(!u)return false;Object.assign(S.districts.find(x=>x.id===id),u);}
      else{const u=await dbInsert('districts',row);if(!u)return false;S.districts.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* Курьеры-заборщики */
function dirCouriers(){
  dirGrid({title:'Справочник курьеров (заборщики)',arrKey:'couriers',table:'couriers',modalFn:courierModal,emptyText:'Нет курьеров',
    sort:(a,b)=>(a.fio||'').localeCompare(b.fio||''),
    cols:[
      {key:'fio',label:'ФИО',filter:'text',text:c=>c.fio||'',cell:c=>`<strong>${esc(c.fio)}</strong>`},
      {key:'city',label:'Город',filter:'select',text:c=>cityName(c.city_id),cell:c=>`<span class="pill gold">${esc(cityName(c.city_id))}</span>`},
      {key:'district',label:'Район',filter:'select',text:c=>c.district_id?districtName(c.district_id):'',cell:c=>c.district_id?`<span class="pill moss">${esc(districtName(c.district_id))}</span>`:'—'},
      {key:'phone',label:'Номер',filter:'text',text:c=>phoneDisplay(c.phone),cell:c=>phoneLink(c.phone)},
      {key:'iddoc',label:'Уд. личности',filter:'text',text:c=>c.id_doc||''},
      {key:'acc',label:'Аккаунт',filter:'select',text:c=>c.account_id?accountEmail(c.account_id):''},
    ]});
}
async function courierModal(id){
  const c=id?S.couriers.find(x=>x.id===id):{fio:'',city_id:'',district_id:'',phone:'',id_doc:'',account_id:''};
  const kaspi=id&&typeof settlementsKaspiPhone==='function'?await settlementsKaspiPhone('pickup_courier',id):'';
  if(!S.cities.length){toast('Сначала добавьте город');return;}
  const dOpts=cid=>districtsOf('pickup',cid,c.district_id);
  showModal(id?'Курьер':'Новый курьер',`
    <div class="field"><label>ФИО</label><input id="k_fio" value="${esc(c.fio)}"></div>
    <div class="field"><label>Город</label><select id="k_city"><option value="">—</option>${S.cities.map(ct=>`<option value="${ct.id}" ${c.city_id===ct.id?'selected':''}>${esc(ct.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Район</label><select id="k_district"><option value="">—</option>${dOpts(c.city_id).map(d=>`<option value="${d.id}" ${c.district_id===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Номер телефона</label><input id="k_phone" inputmode="numeric"></div>
    <div class="field"><label>Номер для удалённых счетов Kaspi</label><input id="k_kaspi" inputmode="numeric"><span class="hint">Не номер входа и не WhatsApp. Пустое поле не стирает уже сохранённый номер. Меняют сотрудники с правом взаиморасчётов.</span></div>
    <div class="field"><label>Данные уд. личности</label><textarea id="k_id" rows="2">${esc(c.id_doc)}</textarea></div>
    ${courierAccountField('k_account',c.account_id,'pickup')}`,
    async()=>{const fio=val('k_fio').trim();if(!fio){toast('Укажите ФИО');return false;}if(!val('k_city')){toast('Выберите город');return false;}
      const row={fio,city_id:val('k_city'),district_id:val('k_district')||null,phone:phoneVal('k_phone'),id_doc:val('k_id').trim(),account_id:val('k_account')||null};
      let savedId=id;
      if(id){const u=await dbUpdate('couriers',id,row);if(!u)return false;Object.assign(S.couriers.find(x=>x.id===id),u);}
      else{const u=await dbInsert('couriers',row);if(!u)return false;S.couriers.push(u);savedId=u.id;}
      if(typeof settlementsSaveKaspi==='function'&&phoneVal('k_kaspi')){
        const ph=await settlementsSaveKaspi('pickup_courier',savedId,phoneVal('k_kaspi'));
        if(ph&&ph.error){toast(ph.error);return false;}
      }
      toast('Сохранено');renderSettings();return true;});
  attachPhone('k_phone',c.phone);
  attachPhone('k_kaspi',kaspi);
  const cs=$('k_city');cs.onchange=()=>{$('k_district').innerHTML='<option value="">—</option>'+dOpts(cs.value).map(d=>`<option value="${d.id}">${esc(d.name)}</option>`).join('');};
}
/* Курьеры по заказам */
function dirOrderCouriers(){
  dirGrid({title:'Справочник курьеров по заказам',arrKey:'order_couriers',table:'order_couriers',modalFn:orderCourierModal,emptyText:'Нет курьеров по заказам',
    sort:(a,b)=>(a.fio||'').localeCompare(b.fio||''),
    cols:[
      {key:'fio',label:'ФИО',filter:'text',text:c=>c.fio||'',cell:c=>`<strong>${esc(c.fio)}</strong>`},
      {key:'ccity',label:'Курьерский город',filter:'select',text:c=>courierCityName(c.courier_city_id),cell:c=>`<span class="pill gold">${esc(courierCityName(c.courier_city_id))}</span>`},
      {key:'phone',label:'Номер',filter:'text',text:c=>phoneDisplay(c.phone),cell:c=>phoneLink(c.phone)},
      {key:'iddoc',label:'Уд. личности',filter:'text',text:c=>c.id_doc||''},
      {key:'acc',label:'Аккаунт',filter:'select',text:c=>c.account_id?accountEmail(c.account_id):''},
    ]});
}
async function orderCourierModal(id){
  const c=id?S.order_couriers.find(x=>x.id===id):{fio:'',courier_city_id:'',phone:'',id_doc:'',account_id:''};
  const kaspi=id&&typeof settlementsKaspiPhone==='function'?await settlementsKaspiPhone('delivery_courier',id):'';
  if(!S.courier_cities.length){toast('Сначала добавьте курьерский город');return;}
  showModal(id?'Курьер по заказам':'Новый курьер по заказам',`
    <div class="field"><label>ФИО</label><input id="oc_fio" value="${esc(c.fio)}"></div>
    <div class="field"><label>Курьерский город</label><select id="oc_city"><option value="">—</option>${S.courier_cities.map(ct=>`<option value="${ct.id}" ${c.courier_city_id===ct.id?'selected':''}>${esc(ct.name)}</option>`).join('')}</select></div>
    <div class="field"><label>Номер телефона</label><input id="oc_phone" inputmode="numeric"></div>
    <div class="field"><label>Номер для удалённых счетов Kaspi</label><input id="oc_kaspi" inputmode="numeric"><span class="hint">Не номер входа и не WhatsApp. Пустое поле не стирает уже сохранённый номер.</span></div>
    <div class="field"><label>Данные уд. личности</label><textarea id="oc_id" rows="2">${esc(c.id_doc)}</textarea></div>
    ${courierAccountField('oc_account',c.account_id,'order')}`,
    async()=>{const fio=val('oc_fio').trim();if(!fio){toast('Укажите ФИО');return false;}if(!val('oc_city')){toast('Выберите курьерский город');return false;}
      const row={fio,courier_city_id:val('oc_city'),phone:phoneVal('oc_phone'),id_doc:val('oc_id').trim(),account_id:val('oc_account')||null};
      let savedId=id;
      if(id){const u=await dbUpdate('order_couriers',id,row);if(!u)return false;Object.assign(S.order_couriers.find(x=>x.id===id),u);}
      else{const u=await dbInsert('order_couriers',row);if(!u)return false;S.order_couriers.push(u);savedId=u.id;}
      if(typeof settlementsSaveKaspi==='function'&&phoneVal('oc_kaspi')){
        const ph=await settlementsSaveKaspi('delivery_courier',savedId,phoneVal('oc_kaspi'));
        if(ph&&ph.error){toast(ph.error);return false;}
      }
      toast('Сохранено');renderSettings();return true;});
  attachPhone('oc_phone',c.phone);
  attachPhone('oc_kaspi',kaspi);
}
// поле привязки аккаунта (список профилей-курьеров), доступно только админу
function accountEmail(accId){const p=S.profiles.find(x=>x.id===accId);return p?(p.email||p.full_name||'аккаунт'):'аккаунт';}
function userNameById(id){const p=(S.profiles||[]).find(x=>x.id===id);return p?(p.full_name||p.email||'—'):'—';}
// является ли профиль курьером (по старому полю role или по базовому типу роли)
function isCourierProfile(p){
  if(p.role==='courier')return true;
  if(p.role_id){const r=S.roles.find(x=>x.id===p.role_id);if(r&&r.base_type==='courier')return true;}
  return false;
}
// courierAccountField(fieldId,current,kind): kind — 'pickup' (заборщик) | 'order' (по заказам)
function courierAccountField(fieldId,current,kind){
  if(!isAdmin())return '';
  let all=S.profiles.filter(isCourierProfile);
  // профили нужного типа курьера; те, у кого тип не задан (старые) — показываем во второй группе
  const match=all.filter(p=>p.courier_kind===kind);
  const unset=all.filter(p=>!p.courier_kind);
  // если привязан профиль другого типа — всё равно включим его, чтобы выбор не потерялся
  const cur=current?all.find(p=>p.id===current):null;
  // Заборщиком может работать и доставщик: привязали его аккаунт к карточке заборщика — у него в меню
  // появляются «Мои заборы» рядом с «Моими доставками» (courierAlsoPickup в js/02).
  const dual=kind==='pickup'?all.filter(p=>p.courier_kind==='order'):[];
  let list=[...match,...unset,...dual];
  if(cur&&!list.find(p=>p.id===cur.id))list.unshift(cur);
  const kindLabel=p=>p.courier_kind==='pickup'?'заборщик':p.courier_kind==='order'?(kind==='pickup'?'доставщик — будет работать и заборщиком':'по заказам'):(p.position||'тип не задан');
  const optLabel=p=>esc((p.full_name||p.email||'аккаунт')+' · '+kindLabel(p));
  const noteEmpty=kind==='pickup'?'Нет нужного? Создайте пользователя с ролью «Курьер» и типом «Курьер заборщик» во вкладке «Пользователи». Доставщика тоже можно привязать: у него в меню появятся и «Мои доставки», и «Мои заборы».'
                                  :'Нет нужного? Создайте пользователя с ролью «Курьер» и типом «Курьер доставщик» во вкладке «Пользователи».';
  return `<div class="field"><label>Привязанный аккаунт (логин курьера)</label>
    <select id="${fieldId}"><option value="">— не привязан —</option>${list.map(p=>`<option value="${p.id}" ${current===p.id?'selected':''}>${optLabel(p)}</option>`).join('')}</select>
    <span class="hint">${noteEmpty}</span></div>`;
}
/* Менеджеры */
function managerCols(sales){return [
  {key:'fio',label:'ФИО',filter:'text',text:m=>m.fio||'',cell:m=>`<strong>${esc(m.fio)}</strong>`},
  {key:'phone',label:'Номер телефона',filter:'text',text:m=>phoneDisplay(m.phone),cell:m=>phoneLink(m.phone)},
  // Колонка только у менеджеров ПО ПРОДАЖАМ: у обработчиков надбавки нет вовсе, и
  // колонки `no_margin` в их таблице тоже нет. Видно, у кого начисление выключено,
  // не открывая карточек — как «Доля менеджера» в списке партнёров.
  ...((sales&&salesNoMarginReady())?[{key:'nomg',label:'Надбавка',filter:'select',
    text:m=>m.no_margin?'не начисляется':'начисляется'}]:[]),
];}
function dirSales(){dirGrid({title:'Менеджеры по продажам',arrKey:'sales',table:'sales_managers',modalFn:id=>managerModal('sales','sales_managers',id),emptyText:'Список пуст',sort:(a,b)=>(a.fio||'').localeCompare(b.fio||''),cols:managerCols(true)});}
function dirProcessors(){dirGrid({title:'Менеджеры-обработчики',arrKey:'processors',table:'processors',modalFn:id=>managerModal('processors','processors',id),emptyText:'Список пуст',sort:(a,b)=>(a.fio||'').localeCompare(b.fio||''),cols:managerCols()});}
function managerModal(arrKey,table,id){
  const m=id?S[arrKey].find(x=>x.id===id):{fio:'',phone:''};
  // ОКНО ОДНО НА ДВА СПРАВОЧНИКА — менеджеров по продажам и обработчиков. Поэтому
  // отметка показывается только у продаж: у обработчиков надбавки нет, а колонки
  // `no_margin` в их таблице нет вовсе, и поле в запросе отклонило бы ВЕСЬ update.
  const noMg=table==='sales_managers'&&salesNoMarginReady();
  showModal(id?'Изменить':'Новая запись',`
    <div class="field"><label>ФИО</label><input id="mg_fio" value="${esc(m.fio)}"></div>
    <div class="field"><label>Номер телефона</label><input id="mg_phone" inputmode="numeric"></div>
    ${noMg?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="mg_nomargin" ${m.no_margin?'checked':''}> Надбавка с заказов НЕ начисляется <span class="pom-paidhint">(сумма доли берётся из карточки партнёра; с этой отметкой по заказам этого менеджера надбавка не считается вовсе — ни по почте, ни по курьеру. На уже созданные заказы не действует: там доля записана снимком)</span></label>`:''}`,
    async()=>{const fio=val('mg_fio').trim();if(!fio){toast('Укажите ФИО');return false;}
      const row={fio,phone:phoneVal('mg_phone'),...(noMg?{no_margin:!!$('mg_nomargin').checked}:{})};
      if(id){const u=await dbUpdate(table,id,row);if(!u)return false;Object.assign(S[arrKey].find(x=>x.id===id),u);}
      else{const u=await dbInsert(table,row);if(!u)return false;S[arrKey].push(u);}
      toast('Сохранено');renderSettings();return true;});
  attachPhone('mg_phone',m.phone);
}
/* Статусы */
function dirStatuses(){
  dirGrid({title:'Статусы забора',arrKey:'statuses',table:'statuses',modalFn:statusModal,emptyText:'Нет статусов',
    cols:[
      {key:'name',label:'Статус',filter:'text',text:s=>s.name||'',cell:s=>statusBadge(s.id)},
      {key:'pk',label:'Заявок',filter:'none',text:s=>String(S.pickups.filter(p=>p.status_id===s.id).length)},
    ]});
}
function statusModal(id){const s=id?S.statuses.find(x=>x.id===id):{name:'',color:'#c08a2d'};
  showModal(id?'Статус забора':'Новый статус забора',`
    <div class="field"><label>Название статуса</label><input id="s_name" value="${esc(s.name)}"></div>
    <div class="field"><label>Цвет метки</label><input type="color" id="s_color" value="${esc(s.color||'#c08a2d')}" style="height:44px;padding:4px;cursor:pointer"></div>`,
    async()=>{const name=val('s_name').trim();if(!name){toast('Укажите название');return false;}
      const row={name,color:val('s_color')||'#c08a2d'};
      if(id){const u=await dbUpdate('statuses',id,row);if(!u)return false;Object.assign(S.statuses.find(x=>x.id===id),u);}
      else{const u=await dbInsert('statuses',row);if(!u)return false;S.statuses.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* Статус заказа (отдельный справочник) */
/* РАЗДЕЛ У СТАТУСА — ОДНОСТОРОННИЙ (22.10.2026): в Барахолке видны ВСЕ статусы, а
   пометка прячет статус только в «Заказах заборов». Поэтому и вариантов в карточке два,
   а не три; прежнее значение 'main' равнозначно пустому. */
const STATUS_SECTIONS=[['','Виден везде'],['baraholka','Скрыть в «Заказах»']];
const statusSectionLabel=st=>statusSection(st)==='baraholka'?'не видно в «Заказах»':'везде';
/* НАБОРЫ СТАТУСОВ (01.12.2026): один справочник показан четырьмя списками — «JYLDAM к/с»,
   «СРА к/с», «Почта» и «общие». Набор — колонка kind, место в списке — sort. Новый статус
   создаётся в том наборе, из списка которого нажали «Добавить». */
let dirStatusKind='';
/* С ВЕЧЕРА 01.12.2026 ПОЧТОВЫЕ СТАТУСЫ СТОЯТ В СПИСКАХ JYLDAM И СРА (просьба владельца: «в
   справочнике тоже объедини статусы почты в JYLDAM и СРА»). Отдельного списка «Почта» нет:
   список JYLDAM показывает статусы курьерских заказов «Заказов» и почтовые, список СРА —
   статусы курьерских заказов «CPA трафика» и те же почтовые. Почтовый статус — одна и та
   же строка в обоих списках. Колонка kind в базе осталась: по ней статус предлагается
   заказу своего типа доставки, на неё опираются робот Казпочты и автомат «Новый». */
const dirStatusFor=s=>statusKind(s)==='post'?'почтовые':(statusKind(s)?'курьерские':'любые');
function dirOrderStatuses(kind){
  const ready=statusKindReady();
  const k=dirStatusKind=ready?(kind==='post'?'courier':(kind||'')):'';
  const merged=k==='courier'||k==='cpa';                 // в списке два набора: свой и «Почта»
  const secCol=statusSectionReady()&&k!=='cpa';          // пометка «скрыть в Заказах» к СРА не относится
  const count=s=>k==='cpa'?(S.inbound_orders||[]).filter(o=>o.order_status_id===s.id).length:S.orders.filter(o=>o.status_id===s.id).length;
  const title=!ready?'Статусы заказа':('Статусы заказа · '+(k==='courier'?'JYLDAM':k==='cpa'?'СРА к/с':'общие'));
  dirGrid({title,arrKey:'orderStatuses',table:'order_statuses',
    filterKey:'orderStatuses:'+k,
    // сначала статусы курьерских заказов по порядку, потом почтовых
    filterRows:rows=>!ready?rows:orderStatusesSorted(rows.filter(s=>statusKind(s)===k||(merged&&statusKind(s)==='post')))
      .map((s,i)=>({s,i})).sort((x,y)=>(statusKind(x.s)==='post'?1:0)-(statusKind(y.s)==='post'?1:0)||x.i-y.i).map(x=>x.s),
    modalFn:id=>orderStatusModal(id),
    emptyText:k?'Статусов пока нет':'Общих статусов нет',
    cols:[
      {key:'name',label:'Статус',filter:'text',text:s=>s.name||'',cell:s=>orderStatusBadge(s.id)},
      ...(merged?[{key:'for',label:'Для заказов',filter:'select',text:s=>dirStatusFor(s),
        cell:s=>`<span class="pill ${statusKind(s)==='post'?'moss':''}">${esc(dirStatusFor(s))}</span>`}]:[]),
      ...(ready?[{key:'sort',label:'Порядок',filter:'none',text:s=>s.sort==null?'':String(s.sort)}]:[]),
      ...(secCol?[{key:'sec',label:'Раздел',filter:'select',text:s=>statusSectionLabel(s),
        cell:s=>`<span class="pill ${statusSection(s)==='baraholka'?'moss':''}">${esc(statusSectionLabel(s))}</span>`}]:[]),
      {key:'or',label:k==='cpa'?'Заказов СРА (в загруженных)':'Заказов',filter:'none',text:s=>String(count(s))},
      ...(secCol?[{key:'orbar',label:'из них Барахолки',filter:'none',
        text:s=>String(S.orders.filter(o=>o.status_id===s.id&&isBaraholkaOrder(o)).length)}]:[]),
    ]});
}
function orderStatusModal(id){
  const ready=statusKindReady();
  const s=id?S.orderStatuses.find(x=>x.id===id):{name:'',color:'#3a7d44',section:'',kind:dirStatusKind||''};
  // 'main' из прежнего замысла равнозначно «виден везде» — показываем его пустым пунктом
  const curSec=statusSection(s)==='baraholka'?'baraholka':'';
  const curKind=statusKind(s);
  // новому статусу — место в конце своего набора
  const nextSort=()=>{const xs=(S.orderStatuses||[]).filter(x=>statusKind(x)===curKind&&x.sort!=null).map(x=>+x.sort||0);return xs.length?Math.max(...xs)+10:10;};
  showModal(id?'Статус заказа':'Новый статус заказа',`
    <div class="field"><label>Название статуса</label><input id="os_name" value="${esc(s.name)}"></div>
    ${ready?`<div class="field"><label>Для каких заказов</label><select id="os_kind">${[['courier','Курьерские — в «Jyldam»'],['cpa','Курьерские — в «Fullfilment» (СРА)'],['post','Почтовые — в «Jyldam», «Jyldam Almaty Baraholka» и «Fullfilment»'],['','Любые — у курьерских и почтовых в «Заказах»']].map(([v,t])=>
      `<option value="${v}" ${curKind===v?'selected':''}>${esc(t)}</option>`).join('')}</select>
      <span class="hint">Статус предлагается заказу своего типа доставки. Почтовый статус один на «Заказы» и «Fullfilment» — он виден в обоих списках справочника.</span></div>
    <div class="field"><label>Порядок в списке</label><input id="os_sort" type="number" inputmode="numeric" step="1" value="${s.sort!=null?esc(s.sort):(id?'':nextSort())}">
      <span class="hint">Меньше число — выше в списке. Удобно идти через десять: 10, 20, 30 — тогда новый статус можно вставить между.</span></div>`:''}
    <div class="field"><label>Цвет метки</label><input type="color" id="os_color" value="${esc(s.color||'#3a7d44')}" style="height:44px;padding:4px;cursor:pointer"></div>
    ${statusSectionReady()?`<div class="field"><label>Где предлагать</label><select id="os_section">${STATUS_SECTIONS.map(([v,t])=>
      `<option value="${v}" ${curSec===v?'selected':''}>${esc(t)}</option>`).join('')}</select>
      <span class="hint">Действует на наборы «Почта» и «общие»: в Барахолке они видны всегда, а пометка прячет статус в «Заказах». Робот Казпочты ставит статус по тому же правилу.</span></div>`:''}`,
    async()=>{const name=val('os_name').trim();if(!name){toast('Укажите название');return false;}
      // поля шлём, только когда колонки есть: иначе PostgREST отклонит весь запрос
      const sortRaw=$('os_sort')?String(val('os_sort')).trim():'';
      const row={name,color:val('os_color')||'#3a7d44',
        ...(statusSectionReady()&&$('os_section')?{section:val('os_section')||null}:{}),
        ...(ready&&$('os_kind')?{kind:val('os_kind')||null,sort:sortRaw===''||isNaN(parseInt(sortRaw,10))?null:parseInt(sortRaw,10)}:{})};
      if(id){const u=await dbUpdate('order_statuses',id,row);if(!u)return false;Object.assign(S.orderStatuses.find(x=>x.id===id),u);}
      else{const u=await dbInsert('order_statuses',row);if(!u)return false;S.orderStatuses.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* СТАТУС КУРЬЕРА, СТАТУС ПРОВЕРКИ, СТАТУС КОНТРОЛЯ (02.12.2026, db/93). Одна таблица
   extra_statuses, три списка — по колонке kind. Статус курьера ставится заказу в «Заказах» и
   в «CPA трафике», статусы проверки и контроля — заказу CPA. Помощники — в js/01-yadro.js. */
let dirExtraKind='courier';
/* «Статус отправки» и «Статус посылки» — статусы KET (просьба владельца 04.12.2026: «выведи в настройках
   со своими статусами»). Список ведёт KET, у нас он в словарях KET_SEND_STATUS / KET_STATUS_KZ (js/15),
   поэтому названия здесь не правятся. С 05.12.2026 статус можно УДАЛИТЬ У НАС — убрать из наших списков
   (ket_status_hidden; ketDict в js/15) — и вернуть обратно. Колонки с числом заказов нет: она считала только
   загруженную страницу CPA и вводила в заблуждение. */
async function dirKetStatuses(field){
  const d=field==='send_status'?KET_SEND_STATUS:KET_STATUS_KZ,title=field==='send_status'?'Статус отправки (KET)':'Статус посылки (KET)';
  const kind=field==='send_status'?'send':'kz';
  const box=$('dirContent');
  if(!S.ketHidden)box.innerHTML=`<div class="panel"><div class="panel-head"><h2>${esc(title)}</h2></div><div class="hint" style="margin:14px 20px">Загружаем…</div></div>`;
  await ketHiddenLoad(true);
  if(S.dir!==(field==='send_status'?'ket_send':'ket_kz')||!$('dirContent'))return;   // пока грузили, открыли другой пункт
  const hid=ketHiddenSet(field);
  const canDel=isAdmin()||can('directories','edit');
  const codes=Object.keys(d).sort((a,b)=>(+a)-(+b));
  const live=codes.filter(c=>!hid.has(c)),gone=codes.filter(c=>hid.has(c));
  $('dirContent').innerHTML=`<div class="panel"><div class="panel-head"><h2>${esc(title)}</h2><span class="count">${live.length}</span></div>
    <div class="hint" style="margin:10px 20px 12px;font-size:12.5px;color:var(--muted)">Статусы ставит KET и присылает синхронизация; в «Fullfilment» их можно сменить в ячейке.
      ${canDel?'«Удалить» убирает статус из НАШИХ списков — фильтров, выбора в ячейке и сценариев обзвона. Заказ, у которого он уже стоит или которому его пришлёт KET, показывает его как раньше.':''}${field==='send_status'?' Смена статуса отправки ставит «Статус заказа СРА к/с» по своей таблице соответствий.':''}</div>
    <div class="table-scroll"><table class="dir-ket"><thead><tr><th style="width:80px">Код</th><th>Статус</th>${canDel?'<th style="width:120px"></th>':''}</tr></thead>
    <tbody>${live.length?live.map(c=>`<tr><td>${esc(c)}</td><td><b>${esc(d[c])}</b></td>${canDel?`<td style="text-align:right"><button type="button" class="btn sm danger" data-kethide="${esc(c)}">Удалить</button></td>`:''}</tr>`).join('')
      :`<tr><td colspan="${canDel?3:2}"><div class="hint" style="padding:14px">Все статусы удалены из наших списков</div></td></tr>`}</tbody></table></div>
    ${gone.length?`<details style="margin:12px 20px 16px"><summary style="cursor:pointer;font-size:13px;color:var(--muted)">Удалённые у нас — ${gone.length}</summary>
      <div class="table-scroll" style="margin-top:8px"><table class="dir-ket"><tbody>${gone.map(c=>`<tr><td style="width:80px">${esc(c)}</td><td>${esc(d[c])}</td>${canDel?`<td style="width:120px;text-align:right"><button type="button" class="btn sm ghost" data-ketshow="${esc(c)}">Вернуть</button></td>`:''}</tr>`).join('')}</tbody></table></div></details>`:''}
    </div>`;
  const again=()=>dirKetStatuses(field);
  $('dirContent').querySelectorAll('[data-kethide]').forEach(b=>b.onclick=async()=>{
    const c=b.dataset.kethide;
    if(!confirm('Удалить статус «'+d[c]+'» из наших списков?\n\nОн пропадёт из фильтров, выбора в ячейке и сценариев обзвона. Заказы, у которых он стоит, его сохранят. Вернуть можно здесь же, внизу списка.'))return;
    b.disabled=true;
    const r=await sb.from('ket_status_hidden').upsert({kind,code:c,hidden_by_name:(S.me&&(S.me.full_name||S.me.email))||null}).select('code');
    if(r.error||!(r.data||[]).length){b.disabled=false;toast('Не удалено: '+(r.error?dbErrText(r.error):'нет прав'));return;}
    logAction('delete','ket_status_hidden',{entity_label:title+': «'+d[c]+'» убран из наших списков',meta:{kind,code:c}});
    toast('Статус убран из наших списков');again();
  });
  $('dirContent').querySelectorAll('[data-ketshow]').forEach(b=>b.onclick=async()=>{
    const c=b.dataset.ketshow;b.disabled=true;
    const r=await sb.from('ket_status_hidden').delete().eq('kind',kind).eq('code',c).select('code');
    if(r.error||!(r.data||[]).length){b.disabled=false;toast('Не возвращено: '+(r.error?dbErrText(r.error):'нет прав'));return;}
    logAction('update','ket_status_hidden',{entity_label:title+': «'+d[c]+'» возвращён в наши списки',meta:{kind,code:c}});
    toast('Статус возвращён');again();
  });
}
function dirExtraStatuses(kind){
  dirExtraKind=kind;
  const field=EXTRA_STATUS_FIELD[kind];
  // сколько заказов с этим статусом — по тому, что сейчас загружено в память
  const cnt=s=>(kind==='courier'?(S.orders||[]).filter(o=>o.courier_status_id===s.id).length:0)
    +(S.inbound_orders||[]).filter(o=>o[field]===s.id).length;
  dirGrid({title:EXTRA_STATUS_KINDS[kind],arrKey:'extraStatuses',table:'extra_statuses',filterKey:'extraStatuses:'+kind,
    filterRows:()=>extraStatusList(kind),
    modalFn:id=>extraStatusModal(id),
    emptyText:'Статусов пока нет — нажмите «Добавить»',
    cols:[
      {key:'name',label:'Статус',filter:'text',text:s=>s.name||'',
        cell:s=>`<span class="status-badge ro" style="${extraStatusStyle(s)}">${esc(s.name||'—')}</span>`},
      {key:'sort',label:'Порядок',filter:'none',text:s=>s.sort==null?'':String(s.sort)},
      // признаки для кабинета доставщика (js/41, db/107) — только у статусов курьера
      ...(kind==='courier'&&extraPayReady()?[
        {key:'buyout',label:'Выкуп',filter:'none',text:s=>s.buyout?'да':'—'},
        {key:'pay',label:'Касса',filter:'none',text:s=>s.pay_kind==='cash'?'наличные':s.pay_kind==='kaspi'?'Kaspi Pay':'—'},
        {key:'closed',label:'Закрыт',filter:'none',text:s=>s.closed?'да':'—'},
        {key:'tone',label:'Цвет',filter:'none',text:s=>s.tone==='green'?'зелёный':s.tone==='red'?'красный':'—'},
        // db/111: клиент перезванивает на номер компании — станция отдаёт звонок курьеру заказа
        ...((S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'call_courier'))?[
          {key:'route',label:'Звонок',filter:'none',text:s=>s.call_courier?'курьеру':'на линию'}]:[])]:[]),
      {key:'cnt',label:'Заказов',filter:'none',text:s=>String(cnt(s))},
    ]});
}
// колонки «выкуп» и «касса» у статусов курьера (db/107) — поля шлём, только когда они есть в базе
function extraPayReady(){return (S.extraStatuses||[]).some(s=>Object.prototype.hasOwnProperty.call(s,'buyout'));}
function extraStatusModal(id){
  const s=id?(S.extraStatuses||[]).find(x=>x.id===id):{name:'',color:'#3a7d44',kind:dirExtraKind};
  if(!s)return;
  const kind=s.kind||dirExtraKind;
  const nextSort=()=>{const xs=extraStatusList(kind).map(x=>+x.sort||0);return xs.length?Math.max(...xs)+10:10;};
  showModal((id?'':'Новый: ')+EXTRA_STATUS_KINDS[kind].toLowerCase(),`
    <div class="field"><label>Название статуса</label><input id="xs_name" value="${esc(s.name||'')}"></div>
    <div class="field"><label>Порядок в списке</label><input id="xs_sort" type="number" inputmode="numeric" step="1" value="${s.sort!=null?esc(s.sort):nextSort()}">
      <span class="hint">Меньше число — выше в списке.</span></div>
    <div class="field"><label>Цвет метки</label><input type="color" id="xs_color" value="${esc(s.color||'#3a7d44')}" style="height:44px;padding:4px;cursor:pointer"></div>
    ${kind==='courier'&&extraPayReady()?`
    <label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_buyout" ${s.buyout?'checked':''}> Считать выкупом <span class="pom-paidhint">(заказ с этим статусом идёт в процент выкупа в кабинете доставщика)</span></label>
    <div class="field"><label>Касса</label><select id="xs_pay">
      <option value="">— сумма заказа в кассу не идёт —</option>
      <option value="cash" ${s.pay_kind==='cash'?'selected':''}>Наличные</option>
      <option value="kaspi" ${s.pay_kind==='kaspi'?'selected':''}>Kaspi Pay</option></select>
      <span class="hint">В какую кассу курьера идёт сумма заказа с этим статусом.</span></div>
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'tone'))?`<div class="field"><label>Цвет карточки в кабинете доставщика</label><select id="xs_tone">
      <option value="">— обычная —</option>
      <option value="green" ${s.tone==='green'?'selected':''}>Зелёная — уходит в конец списка</option>
      <option value="red" ${s.tone==='red'?'selected':''}>Красная</option></select></div>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'refund'))?`<div class="field"><label>Возврат денег клиенту</label><select id="xs_refund">
      <option value="">— нет —</option>
      <option value="todo" ${s.refund==='todo'?'selected':''}>Нужно сделать возврат — заказ перестаёт считаться выкупом</option>
      <option value="done" ${s.refund==='done'?'selected':''}>Возврат сделан — сумма вычитается из выкупа в «Движении денежных средств»</option></select>
      <span class="hint">Статус посылки «Возврат денег» у оплаченного заказа сам ставит статус «нужно сделать возврат».</span></div>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'ask_time'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_asktime" ${s.ask_time?'checked':''}> Спрашивать время <span class="pom-paidhint">(курьер, выбирая этот статус, указывает время — к которому ждёт клиент или когда перезвонить; оно видно в списке заказов под статусом курьера)</span></label>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'zero_sum'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_zerosum" ${s.zero_sum?'checked':''}> Сумма заказа становится 0 <span class="pom-paidhint">(клиент заплатил партнёру картой: при этом статусе «Сумма итого» заказа Fullfilment сразу становится 0, при снятии статуса возвращается прежняя)</span></label>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'ask_split'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_asksplit" ${s.ask_split?'checked':''}> Спрашивать, сколько наличными <span class="pom-paidhint">(смешанная оплата: курьер, выбирая этот статус, вписывает наличную часть — она идёт в кассу «Наличные», остаток суммы заказа — в «Kaspi Pay»)</span></label>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'next_day'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_nextday" ${s.next_day?'checked':''}> Завтра снова курьеру <span class="pom-paidhint">(заказ с этим статусом ночью, в 04:05, возвращается тому же курьеру на новый день со статусом «УТОЧНИТЬ»; у курьера он заранее виден в «Заказах на завтра»)</span></label>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'opl_common'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_oplc" ${s.opl_common?'checked':''}> ОПЛ Общие <span class="pom-paidhint">(статус входит в набор «ОПЛ Общие»: кнопка в фильтре статуса курьера в Fullfilment отмечает все такие статусы разом)</span></label>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'nobuy'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_nobuy" ${s.nobuy?'checked':''}> Невыкуп курьера <span class="pom-paidhint">(статус входит в набор «Невыкуп курьера»: кнопка в фильтре статуса курьера и «Реестр невыкупленных заказов» в «Действии»)</span></label>`:''}
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'cab_hidden'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_cabhide" ${s.cab_hidden?'checked':''}> Не показывать в кабинете доставщика <span class="pom-paidhint">(заказ с этим статусом у курьера в «Моих доставках» не виден; в общем списке заказов он остаётся)</span></label>`:''}
    <label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_closed" ${s.closed?'checked':''}> Заказ закрыт <span class="pom-paidhint">(с этим статусом заказ на следующий день уходит из списка курьера; с остальными остаётся у него в работе)</span></label>
    ${(S.extraStatuses||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'call_courier'))?`<label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="xs_route" ${(s.id?s.call_courier:true)?'checked':''}> Звонок клиента — курьеру <span class="pom-paidhint">(клиент звонит на номер компании: пока его последний заказ в этом статусе, звонок идёт курьеру заказа на мобильный; не ответил — операторам входящей линии. Галочка снята — звонок сразу на входящую линию; так стоит у статусов «ОПЛ…»)</span></label>`:''}`:''}`,
    async()=>{
      const name=val('xs_name').trim();if(!name){toast('Укажите название');return false;}
      if(extraStatusList(kind).some(x=>x.id!==id&&String(x.name||'').trim().toLowerCase()===name.toLowerCase())){toast('Такой статус в этом списке уже есть');return false;}
      const sr=parseInt(String(val('xs_sort')).trim(),10);
      const row={name,color:val('xs_color')||'#3a7d44',sort:isNaN(sr)?0:sr,kind};
      if($('xs_buyout')){row.buyout=!!$('xs_buyout').checked;row.pay_kind=val('xs_pay')||null;}
      if($('xs_closed'))row.closed=!!$('xs_closed').checked;
      if($('xs_tone'))row.tone=val('xs_tone')||null;
      if($('xs_route'))row.call_courier=!!$('xs_route').checked;
      if($('xs_cabhide'))row.cab_hidden=!!$('xs_cabhide').checked;
      if($('xs_asktime'))row.ask_time=!!$('xs_asktime').checked;
      if($('xs_asksplit'))row.ask_split=!!$('xs_asksplit').checked;
      if($('xs_zerosum'))row.zero_sum=!!$('xs_zerosum').checked;
      if($('xs_refund'))row.refund=val('xs_refund')||null;
      if($('xs_nobuy'))row.nobuy=!!$('xs_nobuy').checked;
      if($('xs_oplc'))row.opl_common=!!$('xs_oplc').checked;
      if($('xs_nextday'))row.next_day=!!$('xs_nextday').checked;
      if(id){const u=await dbUpdate('extra_statuses',id,row);if(!u)return false;Object.assign(S.extraStatuses.find(x=>x.id===id),u);}
      else{const u=await dbInsert('extra_statuses',row);if(!u)return false;(S.extraStatuses=S.extraStatuses||[]).push(u);}
      toast('Сохранено');renderSettings();return true;});
}
/* Тип доставки */
function dirDelivery(){
  dirGrid({title:'Типы доставки',arrKey:'delivery',table:'delivery_types',modalFn:deliveryModal,emptyText:'Нет типов',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Тип доставки',filter:'text',text:d=>d.name||'',cell:d=>`<strong>${esc(d.name)}</strong>`}]});
}
function deliveryModal(id){const d=id?S.delivery.find(x=>x.id===id):{name:''};
  showModal(id?'Тип доставки':'Новый тип',`<div class="field"><label>Наименование</label><input id="dl_name" value="${esc(d.name)}"></div>`,
    async()=>{const name=val('dl_name').trim();if(!name){toast('Укажите наименование');return false;}
      if(id){const u=await dbUpdate('delivery_types',id,{name});if(!u)return false;Object.assign(S.delivery.find(x=>x.id===id),u);}
      else{const u=await dbInsert('delivery_types',{name});if(!u)return false;S.delivery.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* Курьерские города */
function dirCourierCities(){
  dirGrid({title:'Курьерские города',arrKey:'courier_cities',table:'courier_cities',modalFn:courierCityModal,emptyText:'Нет городов',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Город',filter:'text',text:c=>c.name||'',cell:c=>`<strong>${esc(c.name)}</strong>`}]});
}
function courierCityModal(id){const c=id?S.courier_cities.find(x=>x.id===id):{name:''};
  showModal(id?'Курьерский город':'Новый город',`<div class="field"><label>Название города</label><input id="cc_name" value="${esc(c.name)}"></div>`,
    async()=>{const name=val('cc_name').trim();if(!name){toast('Укажите название');return false;}
      if(id){const u=await dbUpdate('courier_cities',id,{name});if(!u)return false;Object.assign(S.courier_cities.find(x=>x.id===id),u);}
      else{const u=await dbInsert('courier_cities',{name});if(!u)return false;S.courier_cities.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* ИП для Почты */
/* ИП для Почты. Набор полей повторяет «Настройки отправителей» в кабинете KET —
   чтобы данные отправителя лежали в одном месте и не приходилось лазить к ним.
   На бланк Казпочты попадают только поля из POST_IP_LABEL_FIELDS (см. MAIL_LABEL_KEYS
   в 11-zakazy.js); остальные — справочные: реквизиты и контакты. */
const POST_IP_LABEL_FIELDS=[
  ['label_prefix','Приставка','печатается перед названием ИП: «ТОО QP Service»'],
  ['from_addr','Адрес','пусто — возьмётся общий адрес из «Бланка Казпочты»'],
  ['support','Текст с номером тех. поддержки','строка целиком, как печатать на бланке'],
  ['contract','Номер договора',''],
  ['payment_code','Код платежа',''],
  ['index_code','Индекс',''],
];
const POST_IP_EXTRA_FIELDS=[
  ['inn','ИНН',''],
  ['iik','ИИК',''],
  ['bank_name','Название банка',''],
  ['bik','БИКС',''],
  ['kbe','КБе','код бенефициара; у ИП — 19'],
  ['support_phone','Телефон тех. поддержки','только номер, без текста'],
  ['manager','Менеджер',''],
  ['manager_contacts','Менеджер (контакты на бланке)',''],
];
// Баланс НЕ вводится руками: ИП связывается с безналичной кассой из «Финансов»,
// и остаток берётся оттуда — той же функцией, что показывает его в самом модуле.
// Если у сотрудника нет доступа к финансам, проводки ему не приходят и остаток
// показывать нечестно — пишем «—», а не ноль.
function postIpBalanceHtml(ip){
  if(!ip||!ip.kassa_id)return '<span class="wh-cat">касса не выбрана</span>';
  if(typeof can==='function'&&!can('finance','view'))return '<span class="wh-cat">нет доступа</span>';
  if(typeof currentKassaBalance!=='function')return '—';
  if(!S.finBal&&typeof finBalLoad==='function'){finBalLoad().then(()=>{if($('dirContent')&&typeof dirPostIp==='function'&&S.dir==='post_ips')dirPostIp();});return '…';}
  const v=currentKassaBalance(ip.kassa_id);
  return `<span style="font-weight:600">${Math.round(v).toLocaleString('ru-RU')} ₸</span>`;
}
function postIpKassaName(id){
  const k=(S.finance_kassa||[]).find(x=>x.id===id);
  return k?k.name:'';
}
function dirPostIp(){
  const col=(k,label)=>({key:k,label,filter:'text',text:c=>c[k]==null?'':String(c[k])});
  dirGrid({title:'ИП для Почты',arrKey:'post_ips',table:'post_ips',modalFn:postIpModal,emptyText:'Нет записей',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[
      col('label_prefix','Приставка'),
      {key:'name',label:'Название',filter:'text',text:c=>c.name||'',cell:c=>`<strong>${esc(c.name)}</strong>`},
      col('from_addr','Адрес'),
      col('support','Текст с номером тех. поддержки'),
      col('contract','Номер договора'),
      col('payment_code','Код'),
      col('index_code','Индекс'),
      col('inn','ИНН'),
      col('iik','ИИК'),
      col('bank_name','Название банка'),
      col('bik','БИКС'),
      col('support_phone','Телефон тех. поддержки'),
      {key:'kassa',label:'Безналичная касса',filter:'select',text:c=>postIpKassaName(c.kassa_id)},
      {key:'balance',label:'Баланс',text:c=>'',cell:c=>`<td data-label="Баланс">${postIpBalanceHtml(c)}</td>`},
      col('manager','Менеджер'),
      col('manager_contacts','Менеджер (контакты на бланке)'),
    ]});
}
function postIpModal(id){
  const c=id?S.post_ips.find(x=>x.id===id):{name:''};
  const fld=([k,label,hint])=>`
    <div class="field" style="margin-bottom:10px"><label>${esc(label)}</label>
      <input id="ip_${k}" value="${esc(c[k]==null?'':String(c[k]))}">
      ${hint?`<span class="hint" style="font-size:12px">${esc(hint)}</span>`:''}</div>`;
  // в выбор попадают только безналичные кассы — кассы городов к ИП отношения не имеют
  const kassas=(S.finance_kassa||[]).filter(k=>k.kassa_type==='cashless')
    .sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  showModal(id?'ИП для Почты':'Новый ИП',
    `<div class="field"><label>Название <span style="color:var(--rust)">*</span></label>
       <input id="ip_name" value="${esc(c.name||'')}"></div>
     <p class="hint" style="margin:10px 0 8px">Печатается на бланке Казпочты. Пустое поле берётся
       из общих настроек (Настройки → «Бланк Казпочты»), так что заполняйте только то, что у этого ИП своё.</p>
     ${POST_IP_LABEL_FIELDS.map(fld).join('')}
     <p class="hint" style="margin:14px 0 8px">Реквизиты и контакты — на бланк не печатаются. ИИН, ИИК, банк, БИК и КБе
       идут блоком «Реквизиты отправителя» в конце реестра Казпочты и уходят почте как реквизиты ИП.</p>
     ${POST_IP_EXTRA_FIELDS.map(fld).join('')}
     <div class="field"><label>Безналичная касса (Финансы)</label>
       <select id="ip_kassa">
         <option value="">— не связана —</option>
         ${kassas.map(k=>`<option value="${k.id}" ${c.kassa_id===k.id?'selected':''}>${esc(k.name)}</option>`).join('')}
       </select>
       <span class="hint" style="font-size:12px">Баланс не вводится руками — он берётся из этой кассы.
         Сейчас: ${postIpBalanceHtml(c)}</span></div>`,
    async()=>{
      const name=val('ip_name').trim();
      if(!name){toast('Укажите название');return false;}
      const row={name,kassa_id:val('ip_kassa')||null};
      [...POST_IP_LABEL_FIELDS,...POST_IP_EXTRA_FIELDS].forEach(([k])=>{row[k]=val('ip_'+k).trim()||null;});
      if(id){const u=await dbUpdate('post_ips',id,row);if(!u)return false;Object.assign(S.post_ips.find(x=>x.id===id),u);}
      else{const u=await dbInsert('post_ips',row);if(!u)return false;S.post_ips.push(u);}
      dirPostIp();return true;
    });
}

/* Склады отправки (для модуля Отправки межгород) */
function dirWarehouses(){
  dirGrid({title:'Склады отправки',arrKey:'warehouses',table:'warehouses',modalFn:warehouseModal,emptyText:'Нет складов',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Склад',filter:'text',text:c=>c.name||'',cell:c=>`<strong>${esc(c.name)}</strong>`}]});
}
function warehouseModal(id){const c=id?S.warehouses.find(x=>x.id===id):{name:''};
  showModal(id?'Склад отправки':'Новый склад',`<div class="field"><label>Название склада</label><input id="wh_name" value="${esc(c.name)}" placeholder="Напр. Астана, Алматы"></div>`,
    async()=>{const name=val('wh_name').trim();if(!name){toast('Укажите название');return false;}
      if(id){const u=await dbUpdate('warehouses',id,{name});if(!u)return false;Object.assign(S.warehouses.find(x=>x.id===id),u);}
      else{const u=await dbInsert('warehouses',{name});if(!u)return false;S.warehouses.push(u);}
      toast('Сохранено');renderSettings();return true;});}
/* Скрытые записи справочников денег: список и «Вернуть» (05.12.2026) */
let dirArchOpen={};
function dirArchivedBlock(cfg){
  const box=$('dirContent');if(!box)return;
  const rows=(S[cfg.arrKey]||[]).filter(x=>x.archived).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  if(!rows.length)return;
  const can=typeof canEditDir==='function'?canEditDir():true;const open=!!dirArchOpen[cfg.arrKey];
  const el=document.createElement('div');el.className='panel';el.style.cssText='margin-top:14px;padding:12px 16px';
  el.innerHTML=`<button type="button" class="btn ghost sm" data-archtoggle>${open?'▾':'▸'} Скрытые — ${rows.length}</button>
    ${open?`<div style="margin-top:10px">${rows.map(r=>`<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:7px 0;border-top:1px solid var(--line)"><span style="color:var(--muted)">${esc(r.name||'—')}</span>${can?`<button class="btn sm" data-unarch="${esc(r.id)}">Вернуть</button>`:''}</div>`).join('')}</div>`:''}`;
  box.appendChild(el);
  el.querySelector('[data-archtoggle]').onclick=()=>{dirArchOpen[cfg.arrKey]=!open;render();};
  el.querySelectorAll('[data-unarch]').forEach(b=>b.onclick=async()=>{
    const it=(S[cfg.arrKey]||[]).find(x=>x.id===b.dataset.unarch);
    const u=await dbUpdate(cfg.table,b.dataset.unarch,{archived:false});if(u){if(it)it.archived=false;toast('Возвращено');render();}
  });
}

/* КАБИНЕТ МАГАЗИНА (db/184, 11.12.2026): входы магазина по телефону и паролю (track.html → «Вызвать курьера» →
   «Магазин-партнёр»). Номер, уже записанный у партнёра, входит только после подтверждения здесь. */
/* ВХОД ПО QR-КОДУ (db/190, 15.12.2026): ссылка track.html?k=КЛЮЧ открывает кабинет без пароля — только вызов курьера
   и создание заказов. «Посылки» и «Финансы» открываются паролем магазина один раз на телефоне. В базе — только отпечаток ключа,
   сам ключ показывается один раз при выдаче. Перевыпуск отключает прежний QR и закрывает входы по нему. */
async function partnerShopQrLoad(pid,mayEdit){
  const box=$('p_shopqr');if(!box)return;
  let inf=null;
  try{const r=await sb.rpc('pa_qr_info',{p_partner:pid});if(r.error)throw r.error;inf=r.data||{};}catch(e){box.innerHTML='';return;}
  const q=inf.qr;
  box.innerHTML=`<label>Вход по QR-коду</label><div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:4px">`
    +(q?`<span class="wh-cat">✅ QR выдан</span><small style="color:var(--muted)">${esc(fmtDateTime(q.created_at))}${q.by?' · '+esc(q.by):''} · ключ ${esc(q.hint||'')}… · входов сейчас: ${inf.sessions||0}</small>`
       :`<small style="color:var(--muted);font-size:12px">QR не выдан. По QR магазин без пароля вызывает курьера и создаёт заказы; «Посылки» и «Финансы» — после пароля.</small>`)
    +(mayEdit?` <button type="button" class="btn sm" id="pqrGo">${q?'Перевыпустить QR':'Выдать QR'}</button>`
      +(q?` <button type="button" class="btn ghost sm" id="pqrOff">Отключить QR</button>`:'')
      +` <button type="button" class="btn ghost sm" id="pqrPw">🔑 Пароль для «Посылок» и «Финансов»</button>`:'')
    +`</div><small style="color:var(--muted);font-size:12px;display:block;margin-top:4px">${inf.has_pass?'Пароль задан — подходит и пароль входа по телефону.':'Пароль для «Посылок» и «Финансов» не задан'+(q?' — задайте, иначе магазин увидит только вызов курьера и создание заказов.':'.')}</small><div id="pqrShow"></div>`;
  if(!mayEdit)return;
  $('pqrGo').onclick=async()=>{
    if(q&&!confirm('Выдать новый QR? Прежний перестанет работать, входы по нему закроются.'))return;
    const key=btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
    const hb=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
    const hash=Array.from(new Uint8Array(hb),x=>x.toString(16).padStart(2,'0')).join('');
    $('pqrGo').disabled=true;
    const r=await sb.rpc('pa_qr_set',{p_partner:pid,p_hash:hash,p_hint:key.slice(0,4)});
    if(r.error||(r.data&&r.data.error)){toast('Не удалось: '+((r.error&&r.error.message)||r.data.error));$('pqrGo').disabled=false;return;}
    const url=location.origin+'/track.html?k='+key;
    const name=(S.partners||[]).find(x=>x.id===pid)?.name||'';
    await partnerShopQrLoad(pid,mayEdit);
    const sh=$('pqrShow');if(!sh)return;
    sh.innerHTML=`<div style="margin-top:8px;padding:12px;border:1px solid var(--line);border-radius:12px;display:flex;gap:14px;align-items:center;flex-wrap:wrap">
      <img id="pqrImg" alt="QR-код входа" style="width:180px;height:180px;image-rendering:pixelated;background:#fff">
      <div style="flex:1;min-width:200px"><b>QR-код показывается один раз</b><small style="display:block;color:var(--muted);margin:4px 0 8px">Распечатайте или перешлите магазину. Кто отсканирует — войдёт в кабинет этого магазина без пароля.</small>
      <button type="button" class="btn sm" id="pqrPrint">🖨 Печать</button> <button type="button" class="btn ghost sm" id="pqrCopy">Скопировать ссылку</button></div></div>`;
    await renderQrInto($('pqrImg'),url,360);
    $('pqrCopy').onclick=()=>copyText(url);
    $('pqrPrint').onclick=()=>{
      const w=window.open('','_blank');if(!w){toast('Браузер не дал открыть окно печати');return;}
      w.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>QR-вход</title></head><body style="font-family:sans-serif;text-align:center;padding:30px">`
        +`<h2 style="margin:0 0 6px">Jyldam Logistics</h2><div style="font-size:18px;margin-bottom:14px">${esc(name)}</div>`
        +`<img src="${$('pqrImg').src}" style="width:320px;height:320px;image-rendering:pixelated"><p style="font-size:16px">Отсканируйте камерой телефона — откроется кабинет магазина:<br>вызов курьера и создание заказов.</p>`
        +`<script>onload=()=>{print()}<\/script></body></html>`);w.document.close();
    };
  };
  if($('pqrOff'))$('pqrOff').onclick=async()=>{
    if(!confirm('Отключить вход по QR? Входы по нему закроются.'))return;
    const r=await sb.rpc('pa_qr_off',{p_partner:pid});
    if(r.error||(r.data&&r.data.error)){toast('Не удалось: '+((r.error&&r.error.message)||r.data.error));return;}
    toast('QR отключён');partnerShopQrLoad(pid,mayEdit);
  };
  $('pqrPw').onclick=async()=>{
    const gen=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>'abcdefghjkmnpqrstuvwxyz23456789'[x%31]).join('');
    const pw=prompt('Пароль для «Посылок» и «Финансов» в кабинете магазина (не короче 6 знаков).\nМожно оставить придуманный:',gen);
    if(pw==null)return;
    if(pw.trim().length<6){toast('Пароль — не короче 6 знаков');return;}
    const r=await sb.rpc('pa_qr_password',{p_partner:pid,p_password:pw.trim()});
    if(r.error||(r.data&&r.data.error)){toast('Не удалось: '+((r.error&&r.error.message)||r.data.error));return;}
    alert('Пароль задан. Передайте магазину:\n\nПароль: '+pw.trim()+'\n\nЕго вводят один раз на телефоне в «Посылках» или «Финансах».');
    partnerShopQrLoad(pid,mayEdit);
  };
}
async function partnerShopAccLoad(pid){
  const box=$('p_shopacc');if(!box)return;
  let list=[];
  try{const r=await sb.rpc('pa_admin_list',{p_partner:pid});if(r.error)throw r.error;list=r.data||[];}catch(e){box.innerHTML='';return;}
  const mayEdit=isAdmin()||can('partners','edit')||can('directories','edit');
  const ST={pending:'⏳ ждёт подтверждения',active:'✅ вход открыт',off:'⛔ вход отключён'};
  box.innerHTML=`<label>Кабинет магазина (вход по телефону)</label>`+(list.length?list.map(a=>`<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px">
      <b>+7 ${esc(a.phone.slice(0,3)+' '+a.phone.slice(3,6)+' '+a.phone.slice(6,8)+' '+a.phone.slice(8))}</b>
      <span class="wh-cat">${ST[a.status]||esc(a.status)}</span>
      <small style="color:var(--muted)">${a.is_new?'магазин зарегистрировался сам':'вход в эту карточку'} · ${esc(fmtDateTime(a.created_at))}${a.approved_by?' · подтвердил '+esc(a.approved_by):''}</small>
      ${mayEdit?(a.status!=='active'?`<button type="button" class="btn sm" data-paset="${a.id}" data-st="active">Открыть вход</button>`:`<button type="button" class="btn ghost sm" data-paset="${a.id}" data-st="off">Отключить</button>`)+` <button type="button" class="btn ghost sm" data-papw="${a.id}">🔑 Сменить пароль</button>`:''}
    </div>`).join(''):`<small style="color:var(--muted);font-size:12px">Входа нет. Магазин может зарегистрироваться сам: «Вызвать курьера» → «Магазин-партнёр» на экране входа в приложении.</small>`)
    +(list.some(a=>a.status==='pending')?`<small style="color:var(--muted);font-size:12px;display:block;margin-top:4px">Перед тем как открыть вход, убедитесь, что номер правда этого магазина: откроются его заказы с данными получателей.</small>`:'');
  if(!$('p_shopqr')){const q=document.createElement('div');q.id='p_shopqr';q.style.marginTop='10px';box.appendChild(q);}
  partnerShopQrLoad(pid,mayEdit);
  box.querySelectorAll('[data-papw]').forEach(b=>b.onclick=async()=>{
    const gen=Array.from(crypto.getRandomValues(new Uint8Array(8)),x=>'abcdefghjkmnpqrstuvwxyz23456789'[x%31]).join('');
    const pw=prompt('Новый пароль для кабинета магазина (не короче 6 знаков).\nМожно оставить придуманный:',gen);
    if(pw==null)return;
    if(pw.trim().length<6){toast('Пароль — не короче 6 знаков');return;}
    b.disabled=true;
    const r=await sb.rpc('pa_admin_password',{p_id:b.dataset.papw,p_password:pw.trim()});
    b.disabled=false;
    if(r.error||(r.data&&r.data.error)){toast('Не удалось: '+((r.error&&r.error.message)||r.data.error));return;}
    const ph=(list.find(a=>a.id===b.dataset.papw)||{}).phone||'';
    alert('Пароль изменён. Передайте магазину:\n\nАдрес: '+location.origin+'/track.html#courier → «Магазин-партнёр»\nНомер: +7'+ph+'\nПароль: '+pw.trim()+'\n\nОткрытые входы магазина закрыты — войти нужно заново.');
  });
  box.querySelectorAll('[data-paset]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    const r=await sb.rpc('pa_admin_set',{p_id:b.dataset.paset,p_status:b.dataset.st});
    if(r.error||(r.data&&r.data.error)){toast('Не удалось: '+((r.error&&r.error.message)||r.data.error));b.disabled=false;return;}
    toast(b.dataset.st==='active'?'Вход в кабинет магазина открыт':'Вход отключён');partnerShopAccLoad(pid);
  });
}

