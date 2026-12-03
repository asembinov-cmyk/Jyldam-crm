/* КАБИНЕТ КУРЬЕРА-ДОСТАВЩИКА — вкладка `mydelivery` (просьба владельца 03.12.2026: «аккаунт
   курьера-доставщика, как у заборщика: заказы его, а сверху общее кол-во заказов, процент
   выкупа по определённым статусам, общая касса налички / Kaspi Pay и его ЗП; снизу заказы»).

   ЧЬИ ЗАКАЗЫ. Заказы «CPA трафика» (inbound_orders), которым в поле «Номер курьера» вписан
   номер этого курьера (profiles.courier_no). Заказ попадает в день по ДАТЕ ДОСТАВКИ; заказ без
   даты доставки виден в «Сегодня», с датой в будущем — в «Предстоящих». Номер курьера
   сравнивается как ЧИСЛО: «001», «01» и «1» — один курьер (inb_courier_num в базе).

   КУРЬЕР ТАБЛИЦУ ЗАКАЗОВ НЕ ЧИТАЕТ: всё отдаёт функция базы courier_cab (только его заказы и
   итоги), статус курьера ставит courier_cab_set_status — она проверяет, что заказ его, и не
   даёт менять статус позавчерашних заказов (по статусу считается зарплата). db/107.

   ИТОГИ СЧИТАЕТ БАЗА по признакам статуса курьера («Настройки» → «Статус курьера»):
   • «Считать выкупом» (extra_statuses.buyout) — процент выкупа = выкуп ÷ все заказы периода;
   • «Касса» (pay_kind: наличные / Kaspi Pay) — сумма заказа идёт в эту кассу;
   • зарплата — ставка из «Зарплаты курьера» за этот статус в городе курьера (город из карточки
     сотрудника; если его нет среди «Курьерских городов» — по городу заказа).

   Администратор и сотрудник с доступом к «CPA трафику» открывают кабинет любого курьера —
   список «№ · имя» сверху. */
let dcab=null,dcabErr='',dcabBusy=false,dcabKey='',dcabAt=0,dcabTimer=null;
let dcabF={period:'today',view:'all',q:'',courier:null};
let dcabCouriers=null;
const DCAB_FRESH_MS=90000;

function dcabIsCourier(){return typeof isCourierBase==='function'&&isCourierBase()&&!!S.me&&S.me.courier_no!=null;}
function dcabIsOffice(){return typeof isStaff==='function'&&isStaff()&&(isAdmin()||canMod('ket_orders'));}
function dcabCanOpen(){return dcabIsCourier()||dcabIsOffice();}
const dcabMoney=n=>Math.round(+n||0).toLocaleString('ru-RU')+' ₸';

function dcabRange(){
  const today=localToday();
  if(dcabF.period==='yesterday'){const y=localDaysAgo(1);return [y,y];}
  // предстоящие: заказы с датой доставки с завтрашнего дня (на 60 дней вперёд)
  if(dcabF.period==='next')return [localDaysAgo(-1),localDaysAgo(-60)];
  if(dcabF.period==='week')return [localDaysAgo(6),today];
  if(dcabF.period==='month')return [today.slice(0,8)+'01',today];
  return [today,today];
}
const DCAB_PERIODS=[['today','Сегодня'],['next','Предстоящие'],['yesterday','Вчера'],['week','7 дней'],['month','Месяц']];
function dcabQueryKey(){const r=dcabRange();return r[0]+'|'+r[1]+'|'+(dcabIsOffice()?(dcabF.courier||''):'me');}

async function dcabLoad(force){
  if(dcabBusy)return;
  const key=dcabQueryKey();
  if(dcabIsOffice()&&!dcabF.courier){dcab=null;dcabKey=key;return;}
  if(!force&&dcab&&dcabKey===key&&Date.now()-dcabAt<DCAB_FRESH_MS)return;
  dcabBusy=true;dcabErr='';
  const r=dcabRange();
  try{
    const {data,error}=await sb.rpc('courier_cab',{p_from:r[0],p_to:r[1],p_courier_no:dcabIsOffice()?(+dcabF.courier||null):null});
    if(error)throw error;
    if(key!==dcabQueryKey()){dcabBusy=false;return dcabLoad(true);}       // пока грузили, сменили период или курьера
    dcab=data||null;dcabKey=key;dcabAt=Date.now();
  }catch(e){dcabErr=dbErrText(e);if(dcabKey!==key){dcab=null;dcabKey=key;}}
  dcabBusy=false;
  if(S.tab==='mydelivery')dcabDraw(true);
}
async function dcabLoadCouriers(){
  try{const {data,error}=await sb.rpc('jyldam_courier_numbers');if(error)throw error;dcabCouriers=data||[];}
  catch(e){dcabCouriers=[];}
  if(dcabCouriers.length&&!dcabF.courier)dcabF.courier=String(dcabCouriers[0].no);
}

function renderCourierCab(){
  const main=$('main');if(!main)return;
  if(!dcabCanOpen()){
    main.innerHTML=`<div class="panel"><div class="empty">Кабинет доставщика открывается курьеру по заказам, у которого в карточке сотрудника есть номер курьера.</div></div>`;
    return;
  }
  // один таймер на всё время: раз в полторы минуты подтягиваем свежее, пока раздел открыт и человек ничего не выбирает
  if(!dcabTimer)dcabTimer=setInterval(()=>{
    if(S.tab!=='mydelivery'||document.hidden)return;
    const a=document.activeElement;if(a&&a.closest&&a.closest('#dcabBody'))return;
    dcabLoad(true);
  },DCAB_FRESH_MS);
  dcabDraw();
  if(dcabIsOffice()&&dcabCouriers===null){dcabLoadCouriers().then(()=>{if(S.tab==='mydelivery'){dcabDraw(true);dcabLoad();}});return;}
  dcabLoad();
}

function dcabRows(){
  const all=(dcab&&dcab.orders)||[];
  const st=id=>(S.extraStatuses||[]).find(s=>s.id===id);
  let rows=all;
  if(dcabF.view==='new')rows=rows.filter(o=>!o.status_id);
  else if(dcabF.view==='buyout')rows=rows.filter(o=>{const s=st(o.status_id);return !!(s&&s.buyout);});
  else if(dcabF.view==='other')rows=rows.filter(o=>{const s=st(o.status_id);return !!o.status_id&&!(s&&s.buyout);});
  const q=dcabF.q.trim().toLowerCase();
  if(q){
    const qd=q.replace(/\D/g,'');
    rows=rows.filter(o=>String(o.code||'').includes(q)||String(o.client||'').toLowerCase().includes(q)
      ||String(o.address||'').toLowerCase().includes(q)||(qd.length>=3&&(String(o.phone||'').replace(/\D/g,'').includes(qd)||String(o.phone2||'').replace(/\D/g,'').includes(qd))));
  }
  return rows;
}
function dcabStatusOptions(sel){
  const list=extraStatusList('courier');
  const has=list.some(s=>s.id===sel);
  return `<option value="">— статус не выбран —</option>`
    +list.map(s=>`<option value="${s.id}" ${s.id===sel?'selected':''}>${esc(s.name||'')}</option>`).join('')
    +(sel&&!has?`<option value="${esc(sel)}" selected>${esc(extraStatusName(sel)||'статус удалён')}</option>`:'');
}
function dcabPhone(p){
  const d=phoneStored(p);if(!d)return '';
  return `<a class="dcab-phone" href="tel:+7${d}">${esc(phoneDisplay(p))}</a>`;
}
/* НОМЕР КЛИЕНТА КУРЬЕРУ НЕ ПОКАЗЫВАЕТСЯ (решение владельца 03.12.2026). База отдаёт курьеру
   только «номер есть / нет», а звонит он кнопкой через станцию: та набирает мобильный курьера
   из его карточки сотрудника и соединяет с клиентом — клиент видит номер компании. Сам номер
   мост берёт у базы своим ключом (courier_call_target), в браузер курьера он не попадает.
   Офису в этом же кабинете номера видны, как в «CPA трафике». */
function dcabCallBtns(o){
  const b=(w,t)=>`<button type="button" class="btn sm dcab-call" data-dcabcall="${o.id}:${w}">📞 ${t}</button>`;
  return (o.has_phone?b(1,'Позвонить'):'<span class="dcab-addr none">телефон не указан</span>')+(o.has_phone2?b(2,'Доп. номер'):'');
}
async function dcabCall(btn){
  const [id,w]=String(btn.dataset.dcabcall||'').split(':');
  if(!id||btn.disabled)return;
  btn.disabled=true;const was=btn.textContent;btn.textContent='Соединяем…';
  // 8 секунд — столько же держит мост: двойное нажатие не должно поднять два звонка клиенту
  setTimeout(()=>{btn.disabled=false;btn.textContent=was;},8000);
  try{
    const {data:sess}=await sb.auth.getSession();
    const token=sess&&sess.session?sess.session.access_token:'';
    const r=await fetch(SF_BRIDGE+'/api/call/callback',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({inbound_id:id,which:+w===2?2:1})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||!j.ok){toast((j&&j.message)||'Не получилось позвонить — попробуйте ещё раз',7000);return;}
    toast(j.message||'Сейчас вам позвонит станция — возьмите трубку, и она соединит с клиентом',7000);
  }catch(e){toast('Нет связи с сервером телефонии',5000);}
}
function dcabCard(o){
  const s=(S.extraStatuses||[]).find(x=>x.id===o.status_id);
  const place=[o.city,o.district,o.address].filter(x=>x&&String(x).trim()).join(', ');
  const map=place?`https://2gis.kz/search/${encodeURIComponent(place)}`:'';
  const multi=dcabF.period==='week'||dcabF.period==='month'||dcabF.period==='next';
  const when=[multi&&o.day?fmtDate(o.day):'',o.time||''].filter(Boolean).join(' ')||(o.day?'':'без даты доставки');
  return `<div class="dcab-card${o.status_id?' has-st':''}${s&&s.buyout?' is-buy':''}" data-dcabid="${o.id}">
    <div class="dcab-top">
      <span class="dcab-code">#${esc(o.code||'')}${typeof copyBtn==='function'?copyBtn(o.code):''}</span>
      ${when?`<span class="dcab-when">${esc(when)}</span>`:''}
      <span class="dcab-sum">${dcabMoney(o.amount)}</span>
    </div>
    <div class="dcab-client">${esc(o.client||'Без имени')}</div>
    <div class="dcab-phones">${dcabIsOffice()?(dcabPhone(o.phone)+(o.phone2?dcabPhone(o.phone2):'')):dcabCallBtns(o)}</div>
    ${place?`<a class="dcab-addr" href="${esc(map)}" target="_blank" rel="noopener">📍 ${esc(place)}</a>`:'<div class="dcab-addr none">адрес не указан</div>'}
    ${o.goods?`<div class="dcab-goods"><b>Состав:</b> ${esc(o.goods)}</div>`:''}
    ${o.comment?`<div class="dcab-comment">💬 ${esc(o.comment)}</div>`:''}
    <div class="dcab-stline">
      <select class="dcab-st" data-dcabst="${o.id}" ${o.can_edit?'':'disabled'} style="${s?extraStatusStyle(s):''}">${dcabStatusOptions(o.status_id)}</select>
      ${o.status_id?`<span class="dcab-rate">${o.rate!=null?'ЗП: '+dcabMoney(o.rate):'ставка не задана'}</span>`:''}
    </div>
    ${o.can_edit?'':'<div class="dcab-lock">Статус прошлых дней меняет офис</div>'}
  </div>`;
}

function dcabDraw(force){
  const main=$('main');if(!main||S.tab!=='mydelivery')return;
  // человек выбирает статус или печатает в поиске — фоновая перерисовка подождёт
  if(!force){const a=document.activeElement;if(a&&a.closest&&a.closest('#dcabBody')&&$('dcabBody'))return;}
  const office=dcabIsOffice();
  const sum=(dcab&&dcab.summary)||{total:0,buyout:0,cash:0,kaspi:0,salary:0,with_status:0,no_rate:0};
  const pct=sum.total?Math.round(sum.buyout*100/sum.total):0;
  const who=dcab&&!dcab.error?[`№ ${dcab.courier_no}`,dcab.name,dcab.city].filter(Boolean).join(' · '):'';
  const cSel=office?`<select id="dcabCourier" style="max-width:260px">${(dcabCouriers||[]).map(c=>
    `<option value="${c.no}" ${String(dcabF.courier)===String(c.no)?'selected':''}>№ ${c.no} · ${esc(c.name||'')}</option>`).join('')||'<option value="">курьеров с номером нет</option>'}</select>`:'';
  const head=moduleHead({
    title:office?'Кабинет доставщика':'Мои доставки',
    sub:esc(who),
    actions:`${cSel}<div class="dcab-periods">${DCAB_PERIODS.map(([k,t])=>`<button class="btn ghost sm${dcabF.period===k?' active':''}" data-dcabp="${k}">${t}</button>`).join('')}
      <button class="btn ghost sm dcab-reload" id="dcabReload" title="Обновить">🔄</button></div>`,
    hero:{k:'Заказов · '+DCAB_PERIODS.find(p=>p[0]===dcabF.period)[1].toLowerCase(),v:String(sum.total)},
    stats:[
      {v:pct+'<small>%</small>',k:`выкуп · ${sum.buyout} из ${sum.total}`,title:'Заказы со статусом, отмеченным «Считать выкупом», от всех заказов периода'},
      {v:dcabMoney(sum.cash),k:'касса наличные'},
      {v:dcabMoney(sum.kaspi),k:'Kaspi Pay'},
      {v:dcabMoney(sum.salary),k:'зарплата',title:'Сумма ставок за проставленные статусы'},
    ]});
  let body='';
  if(dcabErr&&!dcab)body=`<div class="panel"><div class="empty" style="color:var(--rust)">Не удалось загрузить заказы: ${esc(dcabErr)}<br><br><button class="btn" id="dcabRetry">Повторить</button></div></div>`;
  else if(office&&!dcabF.courier)body=`<div class="panel"><div class="empty">${dcabCouriers===null?'Загружаем курьеров…':'Нет курьеров с номером. Номер курьера ставится в карточке сотрудника — курьеру по заказам.'}</div></div>`;
  else if(!dcab)body='<div class="panel"><div class="empty">Загружаем заказы…</div></div>';
  else if(dcab.error==='no_number')body='<div class="panel"><div class="empty">В вашей карточке сотрудника нет номера курьера. Попросите администратора проставить его в разделе «Сотрудники».</div></div>';
  else if(dcab.error)body='<div class="panel"><div class="empty">Нет доступа к кабинету доставщика.</div></div>';
  else{
    const all=dcab.orders||[];
    const st=id=>(S.extraStatuses||[]).find(s=>s.id===id);
    const nNew=all.filter(o=>!o.status_id).length;
    const nBuy=all.filter(o=>{const s=st(o.status_id);return !!(s&&s.buyout);}).length;
    const chip=(k,t,n)=>`<button class="btn ghost sm${dcabF.view===k?' active':''}" data-dcabv="${k}">${t} · ${n}</button>`;
    const rows=dcabRows();
    const notes=[];
    if(!dcab.city_ok)notes.push('Город курьера не найден среди «Курьерских городов» — ставка зарплаты берётся по городу заказа.');
    if(sum.no_rate)notes.push(`Заказов со статусом без ставки: ${sum.no_rate} — в зарплату они не вошли.`);
    body=`<div id="dcabBody">
      ${notes.length?`<div class="dcab-note">${notes.map(esc).join('<br>')}</div>`:''}
      <div class="dcab-filters">
        ${chip('all','Все',all.length)}${chip('new','Без статуса',nNew)}${chip('buyout','Выкуп',nBuy)}${chip('other','Другие статусы',all.length-nNew-nBuy)}
        <input type="search" id="dcabQ" placeholder="${office?'ID, имя, телефон, адрес':'ID, имя или адрес'}" value="${esc(dcabF.q)}">
      </div>
      ${rows.length?`<div class="dcab-list">${rows.map(dcabCard).join('')}</div>`
        :`<div class="panel"><div class="empty">${all.length?'По этому отбору заказов нет.':'За этот период заказов нет. Заказ появляется здесь, когда ему в «CPA трафике» вписан ваш номер курьера.'}</div></div>`}
    </div>`;
  }
  const keepY=window.scrollY;
  main.innerHTML=`<div class="dcab-head">${head}</div>`+body;
  if(force)window.scrollTo(0,keepY);
  main.querySelectorAll('[data-dcabp]').forEach(b=>b.onclick=()=>{dcabF.period=b.dataset.dcabp;dcabDraw(true);dcabLoad(true);});
  main.querySelectorAll('[data-dcabv]').forEach(b=>b.onclick=()=>{dcabF.view=b.dataset.dcabv;dcabDraw(true);});
  if($('dcabReload'))$('dcabReload').onclick=()=>dcabLoad(true);
  if($('dcabRetry'))$('dcabRetry').onclick=()=>dcabLoad(true);
  if($('dcabCourier'))$('dcabCourier').onchange=e=>{dcabF.courier=e.target.value;dcab=null;dcabDraw(true);dcabLoad(true);};
  const q=$('dcabQ');
  if(q)q.oninput=()=>{dcabF.q=q.value;const list=main.querySelector('.dcab-list');const rows=dcabRows();
    if(list)list.innerHTML=rows.map(dcabCard).join('')||'<div class="empty">Ничего не найдено.</div>';
    else dcabDraw(true);
    dcabBindStatuses();};
  dcabBindStatuses();
}
function dcabBindStatuses(){
  document.querySelectorAll('#dcabBody [data-dcabst]').forEach(sel=>sel.onchange=()=>dcabSetStatus(sel));
  document.querySelectorAll('#dcabBody [data-dcabcall]').forEach(btn=>btn.onclick=()=>dcabCall(btn));
}
const DCAB_ERR={not_yours:'Этот заказ назначен другому курьеру',locked:'Статус прошлых дней меняет только офис',
  bad_status:'Такого статуса курьера нет — обновите страницу',not_found:'Заказ не найден',auth:'Вход потерян — обновите страницу и войдите заново'};
async function dcabSetStatus(sel){
  const id=sel.dataset.dcabst,v=sel.value||null;
  sel.disabled=true;
  let why='';
  try{
    const {data,error}=await sb.rpc('courier_cab_set_status',{p_id:id,p_status:v});
    if(error)why=dbErrText(error);
    else if(!data||!data.ok)why=DCAB_ERR[data&&data.error]||'Статус не сохранён';
  }catch(e){why=dbErrText(e);}
  if(why)toast(why,5000);else toast(v?'Статус сохранён':'Статус снят');
  if(document.activeElement&&document.activeElement.blur)document.activeElement.blur();
  await dcabLoad(true);
}
