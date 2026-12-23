/* ============================================================
   32. KASPI PAY — УДАЛЁННЫЙ СЧЁТ ИЗ КАРТОЧКИ ЗАКАЗА (24.11.2026)

   Просьба владельца: менеджер выставляет счёт на номер клиента, клиент платит в
   приложении Kaspi, заказ сам становится оплаченным.

   Всё, что ходит в Kaspi и пишет счета, делает Edge Function `kaspi-pay`; здесь только
   экран. Таблицы — kaspi_settings и kaspi_invoices, поля оплаты заказа — pay_method,
   pay_status ('invoiced' | 'paid' | пусто), paid_at (db/72).

   Боевой шлюз: привязка кассира через OTP (порт pykaspi в Edge Function). Тестовый
   режим по-прежнему создаёт фиктивный счёт и даёт «Симулировать оплату».

   Имена здесь — с приставкой `kaspi`: все скрипты делят одну глобальную область.
   ============================================================ */

let kaspiCfg;               // первый кассир (id = 1); null — таблицы нет
let kaspiRows;              // все кассиры; undefined — ещё не грузили
let kaspiWait=null;         // {phone,at,settings_id} — счёт сразу после сохранения карточки
let kaspiTimer=null;        // опрос открытого счёта, пока карточка на экране

const kaspiMoney=n=>Math.round(n||0).toLocaleString('ru-RU')+' ₸';
const kaspiPhoneOk=v=>/^7\d{9}$/.test(v||'');
const kaspiUsable=c=>!!(c&&c.enabled&&String(c.cashier_phone||'').trim());
const kaspiReady=c=>kaspiUsable(c)&&(!!c.test_mode||(c.bind_state==='bound'&&!String(c.bind_warning||'').trim()));
// Кассы курьеров-доставщиков (for_couriers, 08.12.2026) менеджеру в карточке заказа не предлагаются.
const kaspiChoices=()=>(kaspiRows||[]).filter(c=>kaspiReady(c)&&!c.for_couriers);
const kaspiOn=()=>kaspiChoices().length>0;
const kaspiBound=()=>!!(kaspiCfg&&kaspiCfg.bind_state==='bound');
const kaspiLiveOk=()=>kaspiChoices().length>0;
const KASPI_COLS='id,cashier_phone,enabled,test_mode,updated_at,updated_by_name';
const KASPI_BIND='bind_state,bind_error,bind_warning,session_checked_at';
const KASPI_EXTRA='title,kassa_id,for_couriers,courier_city_ids,courier_rest,courier_profile_id';

function kaspiTitle(c){
  const t=String(c&&c.title||'').trim();
  if(t)return t;
  return Number(c&&c.id)===1?'ИП Зонова Наталья':'Новый кассир';
}

async function kaspiSettingsList(){
  let q=await sb.from('kaspi_settings').select(KASPI_COLS+','+KASPI_BIND+','+KASPI_EXTRA).order('id');
  if(q.error) q=await sb.from('kaspi_settings').select(KASPI_COLS+','+KASPI_BIND+',title,kassa_id').order('id');
  if(q.error) q=await sb.from('kaspi_settings').select(KASPI_COLS+','+KASPI_BIND).order('id');
  if(q.error) q=await sb.from('kaspi_settings').select(KASPI_COLS).eq('id',1).maybeSingle();
  return q;
}

async function kaspiCfgLoad(force){
  if(kaspiRows!==undefined&&!force)return kaspiCfg;
  try{
    const q=await kaspiSettingsList();
    if(q.error)throw q.error;
    const data=Array.isArray(q.data)?q.data:(q.data?[q.data]:[]);
    kaspiRows=data.length?data:null;
    kaspiCfg=(data.find(r=>Number(r.id)===1)||data[0]||null);
  }catch(e){kaspiRows=null;kaspiCfg=null;}
  return kaspiCfg;
}

/* Блок встаёт под полем «Сумма заказа». Вызывается из orderModal (js/11). */
async function kaspiAttach(o,ro,bar){
  kaspiWait=null;
  if(kaspiTimer){clearInterval(kaspiTimer);kaspiTimer=null;}
  // В Барахолке блока нет вовсе (просьба владельца 28.11.2026): счёт клиенту там не выставляют,
  // а лишний блок с полем номера мешал заполнять и сохранять карточку.
  if(bar)return;
  const sum=$('o_sum'), f=sum&&sum.closest('.field');
  if(!f||!isStaff())return;
  const box=document.createElement('div');
  box.className='field full kaspi-box';box.id='kaspiBox';
  /* Блок стоит ВНИЗУ карточки, под «Историей» (просьба владельца 28.11.2026): под суммой он
     раздвигал поля, которые заполняют. У нового заказа истории ещё нет — тогда в конец той же
     колонки, где сумма. */
  const hist=$('o_hist'), anchor=hist&&hist.closest('.field');
  if(anchor)anchor.insertAdjacentElement('afterend',box);
  else f.parentElement.appendChild(box);
  box.innerHTML='<span class="hint">Kaspi Pay: проверяем…</span>';
  await kaspiCfgLoad();
  if(kaspiCfg===null){box.remove();return;}
  let inv=null;
  if(o&&o.id){
    try{
      const {data}=await sb.from('kaspi_invoices').select('*').eq('order_id',o.id).order('created_at',{ascending:false}).limit(1);
      inv=(data||[])[0]||null;
    }catch(e){inv=null;}
  }
  if(!document.body.contains(box))return;
  /* БЛОКА «ОПЛАТА KASPI» В КАРТОЧКЕ JYLDAM БОЛЬШЕ НЕТ (вопрос владельца 23.12.2026: «нужна вообще? если нет — убери»).
     За всё время из карточки выставили 2 счёта (последний 25.11): счета идут из кабинета курьера и из Барахолки.
     Блок остаётся только у заказа, по которому счёт из карточки УЖЕ есть (открытый держит сумму, оплаченный виден). */
  if(!inv){box.remove();return;}
  kaspiDraw(box,o,inv,ro);
}

function kaspiDraw(box,o,inv,ro){
  if(kaspiTimer){clearInterval(kaspiTimer);kaspiTimer=null;}
  const sumEl=$('o_sum'), paidChk=$('o_paidorder');
  if(inv&&inv.status==='paid'){
    box.innerHTML=`<label>Оплата Kaspi</label><div class="kaspi-paid">✅ Оплачено ${kaspiMoney(inv.amount)} с +7${esc(inv.phone10)}${inv.test?' <span class="hint">(тестовый счёт)</span>':''}</div>`;
    if(sumEl)sumEl.disabled=true;
    return;
  }
  if(inv&&inv.status==='pending'){
    if(sumEl)sumEl.disabled=true;
    if(paidChk)paidChk.disabled=true;
    box.innerHTML=`<label>Оплата Kaspi</label>
      <div class="kaspi-wait">Счёт на ${kaspiMoney(inv.amount)} отправлен на +7${esc(inv.phone10)}. Ждём оплату в Kaspi${inv.test?' <span class="hint">(тестовый счёт — в Kaspi не уходил)</span>':''}</div>
      ${ro?'':`<div class="kaspi-row">
        <button type="button" class="btn ghost" id="kaspiCheck">Проверить оплату</button>
        <button type="button" class="btn ghost" id="kaspiCancel">Отменить счёт</button>
        ${inv.test?'<button type="button" class="btn ghost" id="kaspiSim">Симулировать оплату</button>':''}
      </div>`}
      <span class="hint">Пока счёт открыт, сумму заказа менять нельзя: она должна совпасть со счётом.</span>`;
    const act=async(action,btn,okText)=>{
      if(btn)btn.disabled=true;
      const r=await callEdge('kaspi-pay',{action,invoice_id:inv.id});
      if(!document.body.contains(box))return;
      if(!r||r.error||!r.invoice){if(btn)btn.disabled=false;toast(kaspiErr(r),7000);return;}
      if(r.invoice.status!==inv.status){
        kaspiApplyToOrder(o,r.invoice);
        if(okText)toast(okText);
        if(r.invoice.status!=='paid'){if(sumEl&&!ro)sumEl.disabled=!!(paidChk&&paidChk.checked);if(paidChk&&!ro)paidChk.disabled=false;}
        kaspiDraw(box,o,r.invoice.status==='pending'||r.invoice.status==='paid'?r.invoice:null,ro);
      }else{if(btn)btn.disabled=false;if(action==='check')toast('Оплаты пока нет');}
    };
    const ck=$('kaspiCheck');if(ck)ck.onclick=()=>act('check',ck,'');
    const cn=$('kaspiCancel');if(cn)cn.onclick=()=>{if(confirm('Отменить счёт в Kaspi?'))act('cancel',cn,'Счёт отменён');};
    const sm=$('kaspiSim');if(sm)sm.onclick=()=>act('simulate',sm,'Оплата симулирована');
    kaspiTimer=setInterval(()=>{
      if(!document.body.contains(box)){clearInterval(kaspiTimer);kaspiTimer=null;return;}
      act('check',null,'');
    },15000);
    return;
  }
  if(ro){box.remove();return;}
  const choices=kaspiChoices();
  if(!choices.length){
    const enabled=(kaspiRows||[]).filter(kaspiUsable);
    const sample=enabled[0]||kaspiCfg||{};
    const why=!enabled.length?'Кассир Kaspi не привязан или приём выключен.':
      (sample.bind_warning?('Сессия Kaspi неактивна: '+sample.bind_warning):'Боевой режим: сначала привяжите кассира через OTP.');
    box.innerHTML=`<label>Оплата Kaspi</label><span class="hint">${esc(why)}${isAdmin()?' <a href="#" id="kaspiToSet">Открыть настройки</a>':''}</span>`;
    const a=$('kaspiToSet');
    if(a)a.onclick=e=>{e.preventDefault();const x=box.closest('.overlay');if(x){const b=x.querySelector('.x');if(b)b.click();}S.tab='settings';S.dir='kaspi';render();};
    return;
  }
  const ph0=(typeof phoneStored==='function'?phoneStored(($('o_phone')||{}).value||(o&&o.phone)||''):'');
  const pick=choices.length>1?`<div class="field" style="margin:8px 0 0"><label>Кассир</label><select id="kaspiCashierPick">${choices.map(c=>`<option value="${Number(c.id)}">${esc(kaspiTitle(c))}${c.test_mode?' · тест':''}</option>`).join('')}</select></div>`:'';
  box.innerHTML=`<label>Оплата Kaspi <span class="hint" id="kaspiModeHint"></span></label>
    ${pick}
    <div class="kaspi-ready" id="kaspiReady"></div>
    <div class="kaspi-row">
      <div class="kaspi-phone"><span>+7</span><input type="tel" inputmode="numeric" id="kaspiPhone" maxlength="10" placeholder="7XXXXXXXXX" value="${esc(ph0)}" title="Номер Kaspi клиента"></div>
      <button type="button" class="btn kaspi-btn" id="kaspiSend" disabled>Выставить счёт</button>
    </div>
    <span class="hint">Номер Kaspi клиента — 10 цифр после +7. Счёт уходит на сумму заказа. По кнопке заказ сначала сохраняется, и только потом отправляется счёт.</span>`;
  const phEl=$('kaspiPhone'), btn=$('kaspiSend'), ready=$('kaspiReady'), mode=$('kaspiModeHint');
  const chosen=()=>{
    const el=$('kaspiCashierPick');
    const id=el?Number(el.value):Number(choices[0].id);
    return choices.find(c=>Number(c.id)===id)||choices[0];
  };
  const amount=()=>Math.round(parseFloat((sumEl&&sumEl.value)||'0')||0);
  const upd=()=>{
    const a=amount(), ok=kaspiPhoneOk(phEl.value), c=chosen();
    if(mode)mode.textContent=c&&c.test_mode?'· тестовый режим':'';
    ready.textContent=a>0?'Всё готово: счёт можно отправить клиенту на оплату':'Укажите сумму заказа, чтобы отправить счёт на оплату';
    btn.textContent=a>0?`Выставить счёт на ${kaspiMoney(a)}`:'Выставить счёт';
    btn.disabled=!(a>0&&ok);
    phEl.style.borderColor=phEl.value&&!ok?'var(--rust)':'';
  };
  phEl.oninput=()=>{phEl.value=phEl.value.replace(/\D/g,'').slice(0,10);upd();};
  const pickEl=$('kaspiCashierPick');if(pickEl)pickEl.onchange=upd;
  if(sumEl)sumEl.addEventListener('input',upd);
  if(paidChk)paidChk.addEventListener('change',()=>setTimeout(upd,0));
  const watch=setInterval(()=>{if(!document.body.contains(box)){clearInterval(watch);return;}if(document.activeElement!==phEl)upd();},800);
  upd();
  btn.onclick=()=>{
    const a=amount(), phone=phEl.value;
    if(!(a>0)||!kaspiPhoneOk(phone))return;
    if(!confirm(`Заказ сохранится, и на номер +7${phone} уйдёт счёт Kaspi на ${kaspiMoney(a)}. Продолжить?`))return;
    const ov=box.closest('.overlay'), sv=ov&&ov.querySelector('[data-save]');
    if(!sv){toast('Не нашли кнопку сохранения карточки');return;}
    kaspiWait={phone,at:Date.now(),settings_id:Number(chosen().id)||1};
    sv.click();
    const t=setInterval(()=>{if(!document.body.contains(sv)||!sv.disabled){clearInterval(t);kaspiWait=null;}},300);
  };
}

function kaspiErr(r){
  const m=String((r&&r.error)||'Kaspi не ответил');
  return m.replace(/^Unauthorized:\s*/,'Нет доступа: ');
}

function kaspiApplyToOrder(o,inv){
  if(!o||!inv)return;
  if(inv.status==='paid'){o.pay_status='paid';o.pay_method='Kaspi, удалённый счёт';o.paid_at=inv.paid_at;}
  else if(inv.status==='pending'){o.pay_status='invoiced';o.pay_method='Kaspi, удалённый счёт';}
  else o.pay_status=null;
}

async function kaspiAfterSave(saved){
  const w=kaspiWait;kaspiWait=null;
  if(!w||!saved||!saved.id||Date.now()-w.at>120000)return;
  const r=await callEdge('kaspi-pay',{action:'create',order_id:saved.id,phone:w.phone,settings_id:w.settings_id||1});
  if(r&&r.ok&&r.invoice){
    kaspiApplyToOrder(saved,r.invoice);
    toast(`Счёт Kaspi на ${kaspiMoney(r.invoice.amount)} отправлен на +7${r.invoice.phone10}`,5000);
  }else toast('Заказ сохранён, но счёт Kaspi не выставлен: '+kaspiErr(r),9000);
  setTimeout(()=>{if(typeof orderModal==='function')orderModal(saved.id);},250);
}

/* Касса курьера-доставщика — по городу из его карточки сотрудника (08.12.2026). То же правило в базе:
   kaspi_cashier_for_city(город). Город отмечен у кассы — она; иначе касса «остальные города». */
function kaspiCashierOfCity(cityId){
  const list=(kaspiRows||[]).filter(c=>c.for_couriers&&!c.courier_profile_id);
  return (cityId&&list.find(c=>(c.courier_city_ids||[]).includes(cityId)))||list.find(c=>c.courier_rest)||null;
}
function kaspiCouriersOf(c){
  return ((typeof S!=='undefined'&&S.profiles)||[]).filter(p=>p&&p.courier_no!=null&&p.courier_no!==''&&!kaspiOwnTerm(p.id)&&(kaspiCashierOfCity(p.city_id)||{}).id===c.id)
    .sort((a,b)=>String(a.full_name||'').localeCompare(String(b.full_name||''),'ru'));
}
function kaspiCourierBlock(c,dis){
  const id=Number(c.id), sel=new Set(c.courier_city_ids||[]);
  const cities=[...((typeof S!=='undefined'&&S.cities)||[])].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru'));
  const cs=kaspiCouriersOf(c);
  const names=cs.slice(0,12).map(p=>esc(p.full_name||'—')).join(', ')+(cs.length>12?' и ещё '+(cs.length-12):'');
  return `<div class="field"><label>Курьеры каких городов выставляют счета через эту кассу</label>
      <div id="kaspiCities_${id}" style="display:flex;flex-wrap:wrap;gap:6px 14px;margin:4px 0 8px">
        ${cities.map(x=>`<label style="display:inline-flex;gap:6px;align-items:center;font-weight:400"><input type="checkbox" value="${esc(x.id)}"${sel.has(x.id)?' checked':''}${dis} style="width:auto;min-width:0"> ${esc(x.name||'')}</label>`).join('')||'<span class="hint">Список городов не загружен</span>'}
      </div>
      <label style="display:flex;gap:8px;align-items:center;font-weight:400"><input type="checkbox" id="kaspiRest_${id}"${c.courier_rest?' checked':''}${dis} style="width:auto;min-width:0"> Остальные города <span class="hint">— все, которых нет у других касс, и курьеры без города в карточке</span></label>
      <div class="hint" style="margin-top:8px">Город курьера берётся из его карточки сотрудника. ${(S.profiles||[]).length?`Сейчас курьеров у этой кассы: <b>${cs.length}</b>${cs.length?' — '+names:''}.`:''}</div>
    </div>`;
}

/* СВОЙ ТЕРМИНАЛ У КУРЬЕРА (08.12.2026, просьба владельца: «каждому курьеру в карточку сотрудника воткни терминал
   Kaspi, такой же как в модуле Kaspi Pay»). Это строка kaspi_settings с courier_profile_id — та же касса, что в
   «Настройках»: ИП, номер кассира, OTP, тест, «Принимать платежи». Счёт курьера идёт через неё, когда она включена
   и кассир привязан (kaspi_cashier_for_courier в базе), иначе — через кассу по городу, как раньше. Создаёт строку
   функция kaspi_courier_terminal_create (только администратор). */
const kaspiOwnTerm=pid=>(kaspiRows||[]).find(c=>c.courier_profile_id&&c.courier_profile_id===pid)||null;
const kaspiOwnWorks=c=>!!(c&&c.enabled&&(c.bind_state==='bound'||c.test_mode));
let _kStaffU=null;
async function kaspiStaffTerminal(u){
  _kStaffU=u;const box=$('u_kterm');if(!box)return;
  await kaspiCfgLoad(true);
  if(!$('u_kterm')||_kStaffU!==u)return;
  if(!kaspiRows){box.innerHTML='<div class="hint">Касс Kaspi Pay в базе нет.</div>';return;}
  const c=kaspiOwnTerm(u.id), city=kaspiCashierOfCity(u.city_id);
  const cityTxt=city?`кассу по городу «${esc(kaspiTitle(city))}» (№ ${city.id})`:'кассу по городу — но она не назначена';
  if(!c){
    box.innerHTML=`<div class="hint" style="margin-bottom:8px">Своего терминала нет — счета этого курьера идут через ${cityTxt}.</div>
      <button class="btn ghost" type="button" id="u_ktermNew">＋ Создать терминал курьера</button>`;
    $('u_ktermNew').onclick=async()=>{
      const b=$('u_ktermNew');b.disabled=true;
      const {error}=await sb.rpc('kaspi_courier_terminal_create',{p_profile:u.id});
      if(error){b.disabled=false;toast('Не создан: '+dbErrText(error),7000);return;}
      toast('Терминал создан — впишите ИП и номер кассира, привяжите кодом из SMS и включите «Принимать платежи»',7000);
      kaspiStaffTerminal(u);};
    return;
  }
  box.innerHTML=`<div class="hint" style="margin-bottom:8px">${kaspiOwnWorks(c)?'<b style="color:#166534">Счета курьера идут через этот терминал.</b>':`Терминал пока не работает (нужны привязка кассира и «Принимать платежи») — счета идут через ${cityTxt}.`}</div>`+kaspiCard(c);
  kaspiBindCard(c);
}
function kaspiRedraw(){
  if($('u_kterm')&&_kStaffU)kaspiStaffTerminal(_kStaffU);
  if(typeof S!=='undefined'&&S.dir==='kaspi'&&$('dirContent')&&$('dirContent').querySelector('[data-kaspi-card]'))renderKaspiSettings();
}

function kaspiBindLabel(c){
  const st=c.bind_state||'not_bound';
  if(st==='bound')return 'Привязан';
  if(st==='otp_pending')return 'Ожидает OTP';
  if(st==='error')return 'Ошибка';
  return 'Не привязан';
}

function kaspiKassaOptions(c){
  const list=((typeof S!=='undefined'&&S.finance_kassa)||[]).filter(k=>k&&k.kassa_type==='cashless');
  const cur=c.kassa_id||'';
  const opts=['<option value="">Не менять кассу</option>'];
  list.forEach(k=>opts.push(`<option value="${esc(k.id)}"${k.id===cur?' selected':''}>${esc(k.name||'')}</option>`));
  if(cur&&!list.some(k=>k.id===cur))opts.push(`<option value="${esc(cur)}" selected>Текущая касса</option>`);
  return opts.join('');
}

function kaspiCard(c){
  const id=Number(c.id)||1;
  // Терминал курьера правят ещё администратор логистики и руководитель отдела Fulfillment (kaspi_term_admin в базе, проверка в kaspi-pay).
  const adm=isAdmin()||(!!c.courier_profile_id&&typeof kaspiTermAdmin==='function'&&kaspiTermAdmin()), dis=adm?'':' disabled';
  const st=c.bind_state||'not_bound';
  const cour=!!c.for_couriers;
  const own=c.courier_profile_id?((S.profiles||[]).find(p=>p.id===c.courier_profile_id)||{full_name:'курьер'}):null;
  const warn=String(c.bind_warning||'').trim();
  const err=String(c.bind_error||'').trim();
  const banner=warn
    ?`<div class="hint" style="margin:10px 0;padding:10px 12px;border-radius:10px;background:#fef2f2;color:#991b1b"><b>Сессия неактивна.</b> ${esc(warn)}</div>`
    :(st==='bound'
      ?`<div class="hint" style="margin:10px 0;padding:10px 12px;border-radius:10px;background:#f0fdf4;color:#166534"><b>Кассир привязан.</b> ${c.session_checked_at?'Последняя проверка: '+esc(String(c.session_checked_at).replace('T',' ').slice(0,19)):'Сессию можно проверить кнопкой «Тест».'}</div>`
      :'');
  return `<div class="panel" style="padding:18px;max-width:640px" id="${id===1?'partner-kaspi-gateway':'kaspi-card-'+id}" data-kaspi-card="${id}">
    <h3 style="margin:0 0 6px">Kaspi Pay — ${own?'терминал курьера '+esc(own.full_name||''):cour?'касса курьеров-доставщиков':'удалённый счёт'} <span class="hint" style="font-weight:400">· касса № ${id}</span></h3>
    <p class="hint" style="margin:0 0 14px">${own?'Свой терминал курьера: его счета Kaspi идут через эту кассу, когда кассир привязан и стоит «Принимать платежи». Иначе — через кассу по городу.':cour?'Касса для счетов, которые выставляют курьеры-доставщики. В карточке заказа у менеджеров она не предлагается. Впишите ИП и номер кассира, привяжите его кодом из SMS и включите «Принимать платежи».':(id===1?'В карточке заказа появляется кнопка «Выставить счёт»: счёт уходит на номер клиента, после оплаты заказ сам становится оплаченным.':'Второй кассир, другой ИП. Привязка первого кассира отсюда не меняется. Счета взаиморасчётов барахолки идут через этого кассира. Обычные взаиморасчёты остаются на первом.')}</p>
    ${banner}
    ${err&&st!=='bound'?`<div class="hint" style="margin:0 0 10px;color:#9a3412">${esc(err)}</div>`:''}
    <div class="field"><label>ИП</label>
      <input id="kaspiTitle_${id}" value="${esc(c.title||'')}" placeholder="Название ИП"${dis}></div>
    <div class="field"><label>Безналичная касса</label>
      <select id="kaspiKassa_${id}"${dis}>${kaspiKassaOptions(c)}</select>
      <span class="hint">Пустой выбор оставляет уже привязанную кассу.</span></div>
    <div class="field"><label>Номер кассира Kaspi Pay</label>
      <input type="tel" id="kaspiCashier_${id}" value="${esc(c.cashier_phone||'')}" placeholder="+7 7XX XXX XX XX"${dis}></div>
    <label style="display:flex;gap:8px;align-items:center;margin:12px 0"><input type="checkbox" id="kaspiEnabled_${id}"${c.enabled?' checked':''}${dis}> Принимать платежи</label>
    <label style="display:flex;gap:8px;align-items:center;margin:12px 0"><input type="checkbox" id="kaspiTest_${id}"${c.test_mode?' checked':''}${dis}> Тестовый режим <span class="hint">— в Kaspi не ходит: создаёт фиктивный счёт и даёт кнопку «Симулировать оплату»</span></label>
    ${id>2&&'for_couriers' in c&&!own?`<label style="display:flex;gap:8px;align-items:center;margin:12px 0"><input type="checkbox" id="kaspiCour_${id}"${cour?' checked':''}${dis}> Касса курьеров-доставщиков <span class="hint">— менеджерам в карточке заказа не предлагается</span></label>`:''}
    ${cour&&!own&&'courier_city_ids' in c?kaspiCourierBlock(c,dis):''}
    <div class="field" style="margin-top:14px"><label>Статус привязки</label>
      <div><b>${esc(kaspiBindLabel(c))}</b> <span class="hint">(${esc(st)})</span></div></div>
    ${adm?`<div class="kaspi-row" style="margin-top:12px;flex-wrap:wrap;gap:8px">
      <button class="btn primary" id="kaspiSave_${id}" type="button">Сохранить</button>
      <button class="btn ghost" id="kaspiOtpStart_${id}" type="button">Отправить OTP</button>
      <input type="text" id="kaspiOtpCode_${id}" placeholder="код из SMS" maxlength="8" style="width:110px;padding:8px 10px;border:1px solid #ddd;border-radius:8px">
      <button class="btn ghost" id="kaspiOtpConfirm_${id}" type="button">Подтвердить OTP</button>
      <button class="btn ghost" id="kaspiTestBtn_${id}" type="button">Тест подключения</button>
      <button class="btn ghost" id="kaspiUnbind_${id}" type="button">Отвязать</button>
    </div>
    <p class="hint" style="margin:12px 0 0">Для боя: кассир в Kaspi Business на <b>отдельном</b> номере (не полный аккаунт Kaspi), снять тестовый режим, привязать OTP. Секрет <code>KASPI_SESSION_KEY</code> должен быть задан в Edge Functions.</p>`
    :'<div class="hint">Менять настройки может только администратор.</div>'}
  </div>`;
}

function kaspiBindCard(c){
  const id=Number(c.id)||1;
  const st=c.bind_state||'not_bound';
  const sv=$('kaspiSave_'+id);
  // ЕДИНАЯ ЗАПИСЬ (09.12.2026): терминал курьера стоит внутри карточки сотрудника, и люди
  // жали нижнюю «Сохранить» карточки — галочка «Принимать платежи» не записывалась.
  // Теперь карточка сотрудника зовёт sv._save(), если поля терминала меняли (sv._dirty()).
  const kSnap=()=>JSON.stringify(['kaspiTitle_','kaspiCashier_','kaspiKassa_'].map(p=>String(($(p+id)||{}).value||''))
    .concat(['kaspiEnabled_','kaspiTest_','kaspiCour_'].map(p=>!!($(p+id)&&$(p+id).checked))));
  const kSnap0=kSnap();
  if(sv)sv._dirty=()=>kSnap()!==kSnap0;
  if(sv)sv.onclick=()=>sv._save();
  if(sv)sv._save=async()=>{
    sv.disabled=true;
    const row={title:String(($('kaspiTitle_'+id)||{}).value||'').trim(),
      cashier_phone:String(($('kaspiCashier_'+id)||{}).value||'').trim()||null,
      enabled:!!($('kaspiEnabled_'+id)&&$('kaspiEnabled_'+id).checked),
      test_mode:!!($('kaspiTest_'+id)&&$('kaspiTest_'+id).checked),
      updated_at:new Date().toISOString(),updated_by_name:(S.me&&(S.me.full_name||S.me.email))||''};
    const kassa=String(($('kaspiKassa_'+id)||{}).value||'');
    if(kassa)row.kassa_id=kassa;
    if($('kaspiCour_'+id))row.for_couriers=!!$('kaspiCour_'+id).checked;
    if($('kaspiCities_'+id)){
      // города и «остальные» — только у кассы курьеров; один город — одна касса, «остальные» — тоже одна
      const picked=[...$('kaspiCities_'+id).querySelectorAll('input:checked')].map(x=>x.value);
      const rest=!!($('kaspiRest_'+id)&&$('kaspiRest_'+id).checked);
      const others=(kaspiRows||[]).filter(x=>x.for_couriers&&Number(x.id)!==id);
      const clash=others.find(x=>(x.courier_city_ids||[]).some(v=>picked.includes(v)));
      if(clash){
        const cid=(clash.courier_city_ids||[]).find(v=>picked.includes(v));
        const cn=((S.cities||[]).find(x=>x.id===cid)||{}).name||'город';
        sv.disabled=false;toast(cn+' уже отмечен у кассы «'+kaspiTitle(clash)+'» — сначала снимите его там',6000);return false;}
      const restClash=rest&&others.find(x=>x.courier_rest);
      if(restClash){sv.disabled=false;toast('«Остальные города» уже стоят у кассы «'+kaspiTitle(restClash)+'» — такая касса может быть одна',6000);return false;}
      row.courier_city_ids=row.for_couriers===false?[]:picked;
      row.courier_rest=row.for_couriers===false?false:rest;
    }
    if(row.enabled&&!row.cashier_phone){sv.disabled=false;toast('Укажите номер кассира — без него приём не включить');return false;}
    if(row.enabled&&!row.test_mode&&st!=='bound'&&!confirm('Выключить тестовый режим без привязанного кассира?\n\nСначала лучше пройти OTP.')){sv.disabled=false;return false;}
    const {error}=await sb.from('kaspi_settings').update(row).eq('id',id);
    sv.disabled=false;
    if(error){toast('Не сохранено: '+dbErrText(error));return false;}
    toast('Сохранено');
    await kaspiCfgLoad(true);kaspiRedraw();return true;
  };
  const otpStart=$('kaspiOtpStart_'+id);
  if(otpStart)otpStart.onclick=async()=>{
    otpStart.disabled=true;
    const phone=String(($('kaspiCashier_'+id)||{}).value||c.cashier_phone||'');
    const r=await callEdge('kaspi-pay',{action:'bind_start',phone,settings_id:id});
    otpStart.disabled=false;
    if(!r||r.error){toast(kaspiErr(r),8000);await kaspiCfgLoad(true);kaspiRedraw();return;}
    toast(r.description||'Код отправлен в SMS',5000);
    await kaspiCfgLoad(true);kaspiRedraw();
  };
  const otpConfirm=$('kaspiOtpConfirm_'+id);
  if(otpConfirm)otpConfirm.onclick=async()=>{
    const otp=String(($('kaspiOtpCode_'+id)||{}).value||'').trim();
    if(!otp){toast('Введите код из SMS');return;}
    otpConfirm.disabled=true;
    const r=await callEdge('kaspi-pay',{action:'bind_confirm',otp,settings_id:id});
    otpConfirm.disabled=false;
    if(!r||r.error){toast(kaspiErr(r),8000);await kaspiCfgLoad(true);kaspiRedraw();return;}
    toast('Кассир привязан'+(r.org_name?': '+r.org_name:''),5000);
    await kaspiCfgLoad(true);kaspiRedraw();
  };
  const testBtn=$('kaspiTestBtn_'+id);
  if(testBtn)testBtn.onclick=async()=>{
    testBtn.disabled=true;
    const r=await callEdge('kaspi-pay',{action:'test',settings_id:id});
    testBtn.disabled=false;
    if(!r||r.error){toast(kaspiErr(r),8000);await kaspiCfgLoad(true);kaspiRedraw();return;}
    toast(r.message||'Сессия Kaspi активна',5000);
    await kaspiCfgLoad(true);kaspiRedraw();
  };
  const ub=$('kaspiUnbind_'+id);
  if(ub)ub.onclick=async()=>{
    if(!confirm('Сбросить сессию кассира «'+kaspiTitle(c)+'»? Для боя понадобится новый OTP.'))return;
    ub.disabled=true;
    const r=await callEdge('kaspi-pay',{action:'unbind',settings_id:id});
    ub.disabled=false;
    if(!r||r.error){toast(kaspiErr(r),8000);return;}
    toast('Сессия сброшена');
    await kaspiCfgLoad(true);kaspiRedraw();
  };
}

/* ---------- Настройки → Kaspi Pay ----------
   (23.12.2026, жалоба владельца: «всё идёт вниз, некрасиво и непонятно».) Касс стало 45 — две для удалённых счетов,
   кассы курьеров по городам и свой терминал почти у каждого курьера, — а страница показывала каждую развёрнутой
   карточкой с формой. Теперь это список: сводка, отбор, три группы, у кассы — строка с состоянием; форма (та же
   kaspiCard) раскрывается по нажатию. Раскрытые кассы помним, чтобы после «Сохранить» и «Тест» они не схлопывались. */
const kaspiSetOpen=new Set();
let kaspiSetFlt='all',kaspiSetQ='';
const kaspiSetKind=c=>c.courier_profile_id?'own':c.for_couriers?'cour':'remote';
function kaspiSetState(c){   // [код, подпись, цвет]
  const st=c.bind_state||'not_bound';
  if(String(c.bind_warning||'').trim())return ['warn','Сессия неактивна','bad'];
  if(st==='bound')return ['ok','Кассир привязан','ok'];
  if(st==='otp_pending')return ['otp','Ждёт код из SMS','wait'];
  if(st==='error')return ['err','Ошибка привязки','bad'];
  return ['none','Не привязан','off'];
}
// требует внимания: сессия слетела, привязка не закончена или приём включён, а кассира нет
function kaspiSetAttention(c){const k=kaspiSetState(c)[0];return k==='warn'||k==='err'||k==='otp'||(!!c.enabled&&k!=='ok'&&!c.test_mode);}
function kaspiSetName(c){
  if(c.courier_profile_id){const u=(S.profiles||[]).find(p=>p.id===c.courier_profile_id);return (u&&u.full_name)||'Курьер';}
  return kaspiTitle(c);
}
function kaspiSetSub(c){
  const a=['касса № '+c.id];
  if(c.courier_profile_id&&String(c.title||'').trim())a.push(String(c.title).trim());
  if(c.cashier_phone)a.push('кассир '+String(c.cashier_phone).trim());
  if(c.for_couriers&&!c.courier_profile_id){
    const names=(c.courier_city_ids||[]).map(id=>((S.cities||[]).find(x=>x.id===id)||{}).name).filter(Boolean);
    if(c.courier_rest)names.push('остальные города');
    a.push(names.length?names.join(', '):'города не отмечены');
  }
  return a.join(' · ');
}
function kaspiSetRow(c){
  const id=Number(c.id),stt=kaspiSetState(c),open=kaspiSetOpen.has(id);
  const pay=c.test_mode?['Тестовый режим','wait']:c.enabled?['Принимает платежи','ok']:['Приём выключен','off'];
  return `<div class="kset-item${open?' open':''}" data-kset="${id}" data-kind="${kaspiSetKind(c)}" data-att="${kaspiSetAttention(c)?1:0}" data-q="${esc((kaspiSetName(c)+' '+kaspiSetSub(c)).toLowerCase())}">
    <button type="button" class="kset-row" data-kset-toggle="${id}">
      <span class="kset-dot ${stt[2]}"></span>
      <span class="kset-main"><b>${esc(kaspiSetName(c))}</b><small>${esc(kaspiSetSub(c))}</small></span>
      <span class="kset-badges"><span class="kset-b ${stt[2]}">${stt[1]}</span><span class="kset-b ${pay[1]}">${pay[0]}</span></span>
      <span class="kset-chev">›</span>
    </button>
    ${open?`<div class="kset-body">${kaspiCard(c)}</div>`:''}
  </div>`;
}
function kaspiSetApplyFilter(){
  const box=$('dirContent');if(!box)return;
  const q=kaspiSetQ.trim().toLowerCase();
  box.querySelectorAll('.kset-item').forEach(el=>{
    const ok=(kaspiSetFlt==='all'||(kaspiSetFlt==='att'?el.dataset.att==='1':el.dataset.kind===kaspiSetFlt))&&(!q||el.dataset.q.includes(q));
    el.style.display=ok?'':'none';
  });
  box.querySelectorAll('.kset-group').forEach(g=>{
    const n=[...g.querySelectorAll('.kset-item')].filter(el=>el.style.display!=='none').length;
    g.style.display=n?'':'none';
    const cnt=g.querySelector('.kset-gn');if(cnt)cnt.textContent=n;
  });
  box.querySelectorAll('[data-kset-flt]').forEach(b=>b.classList.toggle('on',b.dataset.ksetFlt===kaspiSetFlt));
  const em=$('ksetEmpty');if(em)em.style.display=box.querySelector('.kset-group:not([style*="none"])')?'none':'';
}
async function renderKaspiSettings(){
  const box=$('dirContent');if(!box)return;
  if(!kaspiRows&&kaspiCfg===undefined)box.innerHTML='<div class="panel"><div class="empty">Загружаем…</div></div>';
  const sc=document.scrollingElement,y=sc?sc.scrollTop:0;
  await kaspiCfgLoad(true);
  if(S.dir!=='kaspi'||!$('dirContent'))return;
  if(!kaspiRows){box.innerHTML='<div class="panel"><div class="empty">Раздел ещё не включён: в базе нет таблицы kaspi_settings (db/72).</div></div>';return;}
  const rows=[...kaspiRows].sort((a,b)=>(kaspiSetAttention(b)-kaspiSetAttention(a))||kaspiSetName(a).localeCompare(kaspiSetName(b),'ru'));
  const by=k=>rows.filter(c=>kaspiSetKind(c)===k);
  const nWork=rows.filter(c=>c.enabled&&kaspiSetState(c)[0]==='ok').length,nAtt=rows.filter(kaspiSetAttention).length,nOff=rows.filter(c=>!c.enabled).length;
  const GROUPS=[['remote','Удалённый счёт','Счета из карточки заказа — их выставляют менеджеры.'],
    ['cour','Кассы курьеров по городам','Через них идут счета курьеров-доставщиков, у которых нет своего терминала.'],
    ['own','Свои терминалы курьеров','Создаются в карточке сотрудника. Счёт курьера идёт через его терминал, когда кассир привязан и приём включён.']];
  const chip=(k,t,n)=>`<button type="button" class="kset-chip${kaspiSetFlt===k?' on':''}" data-kset-flt="${k}">${t}${n!=null?` <i>${n}</i>`:''}</button>`;
  box.innerHTML=`<div class="kset" data-kaspi-card="list">
    <div class="kset-tiles">
      <div class="kset-tile"><b>${rows.length}</b><span>касс всего</span></div>
      <div class="kset-tile ok"><b>${nWork}</b><span>работают</span></div>
      <div class="kset-tile ${nAtt?'bad':''}"><b>${nAtt}</b><span>требуют внимания</span></div>
      <div class="kset-tile"><b>${nOff}</b><span>приём выключен</span></div>
    </div>
    <div class="kset-bar">
      <div class="kset-chips">${chip('all','Все',rows.length)}${chip('att','Требуют внимания',nAtt)}${chip('remote','Удалённый счёт',by('remote').length)}${chip('cour','По городам',by('cour').length)}${chip('own','Терминалы курьеров',by('own').length)}</div>
      <input type="search" id="ksetQ" placeholder="Поиск: курьер, ИП, номер кассира, город" value="${esc(kaspiSetQ)}">
    </div>
    <div class="hint kset-help">Нажмите на кассу, чтобы открыть настройки: ИП, номер кассира, привязка кодом из SMS, «Тест подключения». «Сессия неактивна» — кассира нужно привязать заново.</div>
    ${GROUPS.map(([k,t,d])=>{const xs=by(k);return xs.length?`<div class="kset-group" data-kset-group="${k}">
      <div class="kset-gh"><b>${t}</b> <span class="kset-gn">${xs.length}</span><small>${d}</small></div>
      ${xs.map(kaspiSetRow).join('')}</div>`:'';}).join('')}
    <div class="panel" id="ksetEmpty" style="display:none"><div class="empty">По этому отбору касс нет.</div></div>
  </div>`;
  kaspiRows.filter(c=>kaspiSetOpen.has(Number(c.id))).forEach(kaspiBindCard);
  box.querySelectorAll('[data-kset-flt]').forEach(b=>b.onclick=()=>{kaspiSetFlt=b.dataset.ksetFlt;kaspiSetApplyFilter();});
  const qi=$('ksetQ');if(qi)qi.oninput=()=>{kaspiSetQ=qi.value;kaspiSetApplyFilter();};
  // раскрытие — на месте, без перерисовки списка: в соседних раскрытых кассах могут быть несохранённые правки
  box.querySelectorAll('[data-kset-toggle]').forEach(b=>b.onclick=()=>{
    const id=Number(b.dataset.ksetToggle),item=b.closest('.kset-item'),c=(kaspiRows||[]).find(x=>Number(x.id)===id);
    if(!item||!c)return;
    const body=item.querySelector('.kset-body');
    if(body){body.remove();item.classList.remove('open');kaspiSetOpen.delete(id);return;}
    item.insertAdjacentHTML('beforeend',`<div class="kset-body">${kaspiCard(c)}</div>`);
    item.classList.add('open');kaspiSetOpen.add(id);kaspiBindCard(c);
  });
  kaspiSetApplyFilter();
  if(sc)sc.scrollTop=y;
}

/* СТАТУС СЧЁТА KASPI PAY В ГРИДАХ (просьба владельца 08.12.2026: «в заказах в гриде выведи информацию по статусу
   оплаты Kaspi — выставить счёт, счёт выставлен, оплачен»). Колонка «Kaspi Pay» в «Заказах» Jyldam (и Барахолке)
   и в Fullfilment. Берётся последний счёт по заказу из ОБЕИХ таблиц — kaspi_invoices (счёт из карточки заказа) и
   courier_kaspi_invoices (кабинет курьера); оплаченный главнее более свежего. Таблицу курьерских счетов браузер не
   читает — функция базы kaspi_inv_state(src, ids) отдаёт только статус, сумму, время и кто выставил, без номера.
   Грузится после отрисовки по строкам страницы, помнится минуту. */
const KPS_TTL=60000,_kps=new Map(),_kpsBusy={};
const KPS_ST={pending:['Счёт выставлен','#92400E','#FEF3C7'],paid:['Оплачен','#166534','#DCFCE7'],
  cancelled:['Счёт отменён','#475569','#F1F5F9'],rejected:['Отклонён / истёк','#991B1B','#FEE2E2'],expired:['Истёк','#991B1B','#FEE2E2']};
function kpsOf(src,o){const v=_kps.get(src+':'+o.id);return v&&Date.now()-v.at<KPS_TTL*5?v:null;}
function kpsText(src,o){const v=kpsOf(src,o);if(!v)return '';if(!v.status)return 'Не выставлен';
  return (KPS_ST[v.status]||[v.status])[0]+(v.amount?' · '+Math.round(v.amount)+' ₸':'');}
function kpsHtml(src,o){
  const v=kpsOf(src,o);if(!v)return '<span class="muted">…</span>';
  if(!v.status)return '<span class="kps-badge kps-none">Не выставлен</span>';
  const st=KPS_ST[v.status]||[v.status,'#475569','#F1F5F9'];
  const t=v.status==='paid'&&v.paid_at?v.paid_at:v.created_at;
  const sub=[v.amount?Math.round(v.amount).toLocaleString('ru-RU')+' ₸':'',t?fmtDateTime(t):'',
    v.kind==='courier'?('курьер'+(v.by_name?' '+v.by_name:'')):'из карточки',v.test?'тест':'',v.cnt>1?'счетов: '+v.cnt:''].filter(Boolean).join(' · ');
  return `<span class="kps-badge" style="color:${st[1]};background:${st[2]}">${esc(st[0])}</span><div class="kps-sub">${esc(sub)}</div>`;
}
function kpsCell(src,o){return `<td data-label="Статус оплаты Pay" class="td-kps" data-kps="${src}:${o.id}">${kpsHtml(src,o)}</td>`;}
async function kpsLoad(src,root){
  if(!root||_kpsBusy[src])return;
  const cells=[...root.querySelectorAll('[data-kps^="'+src+':"]')];if(!cells.length)return;
  const now=Date.now(),need=[...new Set(cells.map(td=>td.dataset.kps.slice(src.length+1)))].filter(id=>{const v=_kps.get(src+':'+id);return !v||now-v.at>KPS_TTL;});
  if(need.length){
    _kpsBusy[src]=true;
    try{
      for(let i=0;i<need.length;i+=500){
        const part=need.slice(i,i+500);
        const {data,error}=await sb.rpc('kaspi_inv_state',{p_src:src,p_ids:part});
        if(error)throw error;
        part.forEach(id=>_kps.set(src+':'+id,{status:null,at:now}));
        (data||[]).forEach(r=>_kps.set(src+':'+r.order_id,{...r,amount:+r.amount||0,at:now}));
      }
    }catch(e){need.forEach(id=>{if(!_kps.has(src+':'+id))_kps.set(src+':'+id,{status:null,at:now});});}
    finally{_kpsBusy[src]=false;}
  }
  document.querySelectorAll('[data-kps^="'+src+':"]').forEach(td=>{const id=td.dataset.kps.slice(src.length+1);td.innerHTML=kpsHtml(src,{id});});
}

/* ФИЛЬТР «СТАТУС ОПЛАТЫ PAY» (просьба владельца 08.12.2026). Статус последнего счёта Kaspi по каждому заказу
   раздела отдаёт функция базы kaspi_inv_status_all(src) — только заказы, по которым счёт был (их сотни);
   у остальных статус «Не выставлен». Помним минуту. Значения фильтра: none, pending, paid, cancelled, rejected
   (rejected включает и истёкшие). Fullfilment — inbFilter.kps, «Заказы» Jyldam — of.kps, через запятую. */
const KPS_FILTER=[['none','Не выставлен'],['pending','Счёт выставлен'],['paid','Оплачен'],['cancelled','Счёт отменён'],['rejected','Отклонён / истёк']];
const _kpsAll={cpa:{map:null,at:0,busy:null},orders:{map:null,at:0,busy:null}};
function kpsAllReady(src){const x=_kpsAll[src];return !!(x&&x.map);}
function kpsAllLoad(src){
  const x=_kpsAll[src];if(!x)return Promise.resolve(false);
  if(x.map&&Date.now()-x.at<60000)return Promise.resolve(true);
  if(x.busy)return x.busy;
  x.busy=(async()=>{
    try{const {data,error}=await sb.rpc('kaspi_inv_status_all',{p_src:src});
      if(error||!Array.isArray(data))return false;
      const m=new Map();data.forEach(r=>{if(r&&r.order_id)m.set(r.order_id,r.status==='expired'?'rejected':(r.status||''));});
      x.map=m;x.at=Date.now();return true;}
    catch(e){return false;}finally{x.busy=null;}
  })();
  return x.busy;
}
function kpsStatusOf(src,id){const x=_kpsAll[src];if(!x||!x.map)return null;return x.map.get(id)||'none';}
function kpsFilterLabel(picked){
  if(!picked.length)return 'Статус оплаты Pay: все';
  const nm=picked.map(k=>(KPS_FILTER.find(x=>x[0]===k)||[k,k])[1]);
  return picked.length===1?'Статус оплаты Pay: '+nm[0]:'Статус оплаты Pay: '+picked.length+' — '+nm.join(', ');
}
// условие запроса для Fullfilment (карта уже загружена — kpsAllLoad зовут до запроса)
function kpsServerQ(q,picked){
  if(!picked.length)return q;
  const x=_kpsAll.cpa,m=x&&x.map?x.map:new Map();
  const ids=[...m.entries()].filter(([,s])=>picked.includes(s)).map(([id])=>id);
  const all=[...m.keys()];
  if(picked.includes('none')){
    if(!all.length)return q;
    return ids.length?q.or('id.in.('+ids.join(',')+'),id.not.in.('+all.join(',')+')'):q.not('id','in','('+all.join(',')+')');
  }
  return q.in('id',ids.length?ids:['00000000-0000-0000-0000-000000000000']);
}
function inbKpsPicked(){return String((typeof inbFilter!=='undefined'&&inbFilter.kps)||'').split(',').map(x=>x.trim()).filter(Boolean);}
async function inbKpsPop(btn){
  await kpsAllLoad('cpa');
  inbPickPop(btn,{list:KPS_FILTER.map(([id,name])=>({id,name})),picked:inbKpsPicked(),placeholder:'Поиск…',
    hint:'Статус последнего счёта Kaspi Pay по заказу. Можно отметить несколько',
    apply:async ids=>{inbFilter.kps=ids.join(',');await kpsAllLoad('cpa');await inboundApplyFilterChange();drawInboundOrders();}});
}
