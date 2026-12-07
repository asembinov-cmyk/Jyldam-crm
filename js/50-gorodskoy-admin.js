/* ============================================================
   «КУРЬЕРЫ ГОРОДА» — экран городского администратора (07.12.2026)
   ============================================================
   Просьба владельца: роль «Городской администратор Fulfillment» — сотрудник закреплён за городами
   и видит всех курьеров этих городов (Fullfilment и Jyldam вместе): касса выкупа, касса по
   партнёрам, сколько выкупа и невыкупа и какие это заказы, зарплата курьеров за месяц.
   Отдельного модуля в «Ролях и правах» нет: раздел открыт по РОЛИ (название начинается с
   «Городской администратор»), администратору и руководителю отдела. Только просмотр.

   Города администратора — profiles.admin_city_ids (карточка сотрудника, ставит администратор);
   город курьера — из его карточки. Ограничение стоит в базе: city_couriers / city_courier (db/149)
   сами решают, чьи курьеры видны, браузер только рисует.

   День заказа — рабочий день (с 04:00), в который поставлен НЫНЕШНИЙ статус курьера, как в отчёте
   самого курьера. «На сегодня / висят» — состояние прямо сейчас, от периода не зависит.

   Экран переживает повторный render(): данные лежат в gcab / gcabDet, перечитываются при смене
   периода, по кнопке и когда им больше GCAB_FRESH_MS. */
const GCAB_FRESH_MS=60000;
const GCAB_MONTHS=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
let gcab=null,gcabErr='',gcabBusy=false,gcabKey='',gcabAt=0,gcabGen=0;
let gcabDet=null,gcabDetErr='',gcabDetBusy=false,gcabDetKey='',gcabDetAt=0,gcabDetGen=0;
let gcabF={mode:'period',preset:'today',from:'',to:'',month:'',city:'',q:'',sort:'',dir:-1,cur:null,tab:'open'};

function gcabRoleName(){const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));return String((r&&r.name)||'').trim();}
function gcabCityAdmin(){return /^городской\s+администратор/i.test(gcabRoleName());}
function gcabCan(){
  if(typeof isCourierBase==='function'&&isCourierBase())return false;
  // только городскому администратору (решение владельца 07.12.2026: «другим никому это не надо») —
  // ни администратору, ни руководителю отдела экран не показывается
  return gcabCityAdmin();
}
// Где экран открыт: сам по себе (городской администратор — пункта в меню нет, это его единственный экран)
// или вкладкой «Курьеры города» внутри Fullfilment (администратор и руководитель отдела).
function gcabInFull(){return S.tab==='ket_orders'&&typeof inbSub!=='undefined'&&inbSub==='gc';}
function gcabOn(){return S.tab==='citycab'||gcabInFull();}
function gcabLead(){
  if(!gcabInFull())return '';
  return `<div class="page-head">${typeof ordersViewSwitch==='function'?ordersViewSwitch(false):''}<div><h1>Fullfilment</h1></div></div>${typeof inbSubTabsHtml==='function'?inbSubTabsHtml():''}`;
}
function gcabLeadBind(){
  if(!gcabInFull())return;
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
}
const gcMoney=n=>Math.round(+n||0).toLocaleString('ru-RU')+' ₸';
const gcNum=n=>Math.round(+n||0).toLocaleString('ru-RU');
function gcMonthNow(){return localToday().slice(0,7);}
function gcMonthShift(ym,d){const [y,m]=ym.split('-').map(Number);const x=new Date(Date.UTC(y,m-1+d,1));return x.getUTCFullYear()+'-'+String(x.getUTCMonth()+1).padStart(2,'0');}
function gcMonthEnd(ym){const [y,m]=ym.split('-').map(Number);return new Date(Date.UTC(y,m,0)).toISOString().slice(0,10);}

// период запроса: [с, по] — дни рабочие
function gcabRange(){
  const t=localToday();
  if(gcabF.mode==='month'){const ym=gcabF.month||gcMonthNow();const e=gcMonthEnd(ym);return [ym+'-01',e>t?t:e];}
  const p=gcabF.preset;
  if(p==='yesterday'){const y=localDaysAgo(1);return [y,y];}
  if(p==='week')return [localDaysAgo(6),t];
  if(p==='month')return [t.slice(0,8)+'01',t];
  if(p==='custom'){const a=gcabF.from||t,b=gcabF.to||a;return a<=b?[a,b]:[b,a];}
  return [t,t];
}
function gcabPeriodText(){
  if(gcabF.mode==='month'){const [y,m]=(gcabF.month||gcMonthNow()).split('-').map(Number);return GCAB_MONTHS[m-1]+' '+y;}
  const [a,b]=gcabRange();
  if(gcabF.preset==='today')return 'сегодня';
  if(gcabF.preset==='yesterday')return 'вчера';
  return a===b?fmtDate(a):fmtDate(a).slice(0,5)+' — '+fmtDate(b);
}

async function gcabLoad(force){
  const [a,b]=gcabRange();const key=a+'|'+b;
  if(gcabBusy&&gcabKey===key)return;
  if(!force&&gcab&&gcabKey===key&&Date.now()-gcabAt<GCAB_FRESH_MS)return;
  const gen=++gcabGen;gcabBusy=true;gcabErr='';
  if(gcabKey!==key)gcab=null;
  gcabKey=key;
  try{
    const {data,error}=await sb.rpc('city_couriers',{p_from:a,p_to:b});
    if(gen!==gcabGen)return;
    if(error)throw error;
    gcab=data||null;gcabAt=Date.now();
  }catch(e){if(gen!==gcabGen)return;gcabErr=dbErrText(e);gcab=null;}
  gcabBusy=false;
  if(gcabOn())gcabDraw();
}
async function gcabDetLoad(force){
  if(!gcabF.cur)return;
  const [a,b]=gcabRange();const key=gcabF.cur+'|'+a+'|'+b;
  if(gcabDetBusy&&gcabDetKey===key)return;
  if(!force&&gcabDet&&gcabDetKey===key&&Date.now()-gcabDetAt<GCAB_FRESH_MS)return;
  const gen=++gcabDetGen;gcabDetBusy=true;gcabDetErr='';
  if(gcabDetKey!==key)gcabDet=null;
  gcabDetKey=key;
  try{
    const {data,error}=await sb.rpc('city_courier',{p_no:+gcabF.cur,p_from:a,p_to:b});
    if(gen!==gcabDetGen)return;
    if(error)throw error;
    gcabDet=data||null;gcabDetAt=Date.now();
  }catch(e){if(gen!==gcabDetGen)return;gcabDetErr=dbErrText(e);gcabDet=null;}
  gcabDetBusy=false;
  if(gcabOn())gcabDraw();
}

function renderCityCab(){
  const main=$('main');if(!main)return;
  if(!gcabCan()){main.innerHTML='<div class="panel"><div class="empty">Раздел открыт городскому администратору, администратору и руководителю отдела.</div></div>';return;}
  if(!gcabF.month)gcabF.month=gcMonthNow();
  gcabDraw();
  gcabLoad();
  if(gcabF.cur)gcabDetLoad();
}

// «Сегодня»: курьер без единого заказа на сегодня в список не идёт (просьба владельца 07.12.2026)
function gcabTodayOnly(){return gcabF.mode!=='month'&&gcabF.preset==='today';}
function gcabBase(){
  const all=(gcab&&gcab.couriers)||[];
  return gcabTodayOnly()?all.filter(r=>(+r.today_total||0)>0):all;
}
function gcabRows(){
  let rows=gcabBase().slice();
  if(gcabF.city)rows=rows.filter(r=>gcabF.city==='-'?!r.city_id:r.city_id===gcabF.city);
  const q=gcabF.q.trim().toLowerCase().replace(/ё/g,'е');
  if(q)rows=rows.filter(r=>(String(r.name||'')+' '+r.no+' '+(r.city||'')).toLowerCase().replace(/ё/g,'е').includes(q));
  const k=gcabF.sort;
  if(k)rows.sort((x,y)=>{
    const a=k==='name'?String(x.name||''):k==='pct'?(x.closed?x.buyout/x.closed:-1):(+x[k]||0);
    const b=k==='name'?String(y.name||''):k==='pct'?(y.closed?y.buyout/y.closed:-1):(+y[k]||0);
    return (typeof a==='string'?a.localeCompare(b,'ru'):a-b)*gcabF.dir;});
  else{
    /* по умолчанию — по объёму заказов, больше сверху: в «Сегодня» — заказы на сегодня, иначе — закрытые за период */
    const vol=r=>gcabF.mode!=='month'&&gcabTodayOnly()?(+r.today_total||0):(+r.closed||0);
    rows.sort((x,y)=>(vol(y)-vol(x))||((+y.today_total||0)-(+x.today_total||0))||((+y.closed||0)-(+x.closed||0))||String(x.name||'').localeCompare(String(y.name||''),'ru'));
  }
  return rows;
}
const gcSum=(rows,k)=>rows.reduce((a,r)=>a+(+r[k]||0),0);
const gcPct=(b,c)=>c?Math.round(b*100/c)+'%':'—';

function gcabBarHtml(){
  const month=gcabF.mode==='month';
  const ym=gcabF.month||gcMonthNow();const [yy,mm]=ym.split('-').map(Number);
  const chip=(k,t)=>`<button type="button" class="gc-chip${gcabF.preset===k?' on':''}" data-gcp="${k}">${t}</button>`;
  const [a,b]=gcabRange();
  const period=month
    ?`<div class="gc-month"><button type="button" class="gc-chip" id="gcPrev" aria-label="Предыдущий месяц">‹</button><b>${GCAB_MONTHS[mm-1]} ${yy}</b><button type="button" class="gc-chip" id="gcNext" aria-label="Следующий месяц" ${ym>=gcMonthNow()?'disabled':''}>›</button></div>`
    :`<div class="gc-chips">${chip('today','Сегодня')}${chip('yesterday','Вчера')}${chip('month','Этот месяц')}${chip('custom','Свои даты')}</div>
      ${gcabF.preset==='custom'?`<div class="gc-dates"><input type="date" id="gcFrom" value="${esc(a)}" max="${localToday()}"><span>—</span><input type="date" id="gcTo" value="${esc(b)}" max="${localToday()}"></div>`:''}`;
  return `<div class="gc-bar">
    <div class="gc-seg"><button type="button" class="${month?'':'on'}" data-gcmode="period">За период</button><button type="button" class="${month?'on':''}" data-gcmode="month">ЗП за месяц</button></div>
    ${period}
    <button type="button" class="gc-chip gc-refresh" id="gcRefresh" title="Обновить">⟳</button>
  </div>`;
}
function gcabBarBind(root,redo){
  root.querySelectorAll('[data-gcmode]').forEach(b=>b.onclick=()=>{if(gcabF.mode===b.dataset.gcmode)return;gcabF.mode=b.dataset.gcmode;redo();});
  root.querySelectorAll('[data-gcp]').forEach(b=>b.onclick=()=>{
    gcabF.preset=b.dataset.gcp;
    if(gcabF.preset==='custom'&&!gcabF.from){gcabF.from=localDaysAgo(6);gcabF.to=localToday();}
    redo();});
  if($('gcFrom'))$('gcFrom').onchange=e=>{gcabF.from=e.target.value;redo();};
  if($('gcTo'))$('gcTo').onchange=e=>{gcabF.to=e.target.value;redo();};
  if($('gcPrev'))$('gcPrev').onclick=()=>{gcabF.month=gcMonthShift(gcabF.month||gcMonthNow(),-1);redo();};
  if($('gcNext'))$('gcNext').onclick=()=>{const ym=gcabF.month||gcMonthNow();if(ym>=gcMonthNow())return;gcabF.month=gcMonthShift(ym,1);redo();};
  if($('gcRefresh'))$('gcRefresh').onclick=()=>{gcabLoad(true);if(gcabF.cur)gcabDetLoad(true);};
}
const gcRedo=()=>{gcabDraw();gcabLoad();if(gcabF.cur)gcabDetLoad();};

function gcabDraw(){
  const main=$('main');if(!main||!gcabOn())return;
  if(gcabF.cur){gcabDetDraw();return;}
  const month=gcabF.mode==='month';
  const rows=gcabRows();
  const cities=(gcab&&gcab.cities)||[];
  const all=gcabBase();
  const hiddenN=((gcab&&gcab.couriers)||[]).length-all.length;
  const noCity=all.filter(r=>!r.city_id).length;
  const tot={buyout:gcSum(rows,'buyout'),nobuy:gcSum(rows,'nobuy'),closed:gcSum(rows,'closed'),kassa:gcSum(rows,'kassa'),cash:gcSum(rows,'cash'),kaspi:gcSum(rows,'kaspi'),
    salary:gcSum(rows,'salary'),on_today:gcSum(rows,'on_today'),today_total:gcSum(rows,'today_total'),hanging:gcSum(rows,'hanging'),nosplit:gcSum(rows,'nosplit')};
  const sub=gcab&&!gcab.error?(gcab.all?'все города':cities.map(c=>c.name).join(', ')||'города не назначены'):'';
  const head=moduleHead({
    title:'Курьеры города',sub:esc(sub),
    hero:{k:'Общая касса · '+gcabPeriodText(),v:gcMoney(tot.kassa)},
    stats:[
      {v:gcMoney(tot.cash),k:'наличные'},
      {v:gcMoney(tot.kaspi),k:'Kaspi Pay'},
      {v:String(tot.buyout),k:'выкуп · '+gcPct(tot.buyout,tot.closed),title:'Выкупленных заказов и доля от закрытых'},
      {v:String(tot.nobuy),k:'невыкуп, заказов'},
      {v:gcMoney(tot.salary),k:'ЗП курьеров'},
    ]});
  let body='';
  if(gcabErr)body=`<div class="empty" style="color:var(--rust)">Не удалось загрузить: ${esc(gcabErr)}<br><br><button class="btn" id="gcRetry">Повторить</button></div>`;
  else if(!gcab)body='<div class="empty">Загружаем курьеров…</div>';
  else if(gcab.error==='no_cities')body='<div class="empty">Вам ещё не назначены города. Их ставит администратор в вашей карточке сотрудника — поле «Города городского администратора».</div>';
  else if(gcab.error)body='<div class="empty">Нет доступа к разделу.</div>';
  else{
    const th=(k,t,tip)=>`<th class="gc-th${gcabF.sort===k?' on':''}" data-gcsort="${k}"${tip?` title="${tip}"`:''}>${t}${gcabF.sort===k?(gcabF.dir>0?' ↑':' ↓'):''}</th>`;
    const cityChips=(cities.length>1||noCity)?`<div class="gc-chips gc-cities"><button type="button" class="gc-chip${!gcabF.city?' on':''}" data-gccity="">Все города <i>${all.length}</i></button>${
      cities.map(c=>`<button type="button" class="gc-chip${gcabF.city===c.id?' on':''}" data-gccity="${c.id}">${esc(c.name)} <i>${all.filter(r=>r.city_id===c.id).length}</i></button>`).join('')}${
      noCity?`<button type="button" class="gc-chip${gcabF.city==='-'?' on':''}" data-gccity="-">Город не указан <i>${noCity}</i></button>`:''}</div>`:'';
    const tr=(r,i)=>{
      const who=`<b>${esc(r.name)}</b><span class="gc-sub">№ ${r.no}${r.city?' · '+esc(r.city):' · город не указан'}</span>`;
      const shift=r.finished_at?`<span class="gc-b ok">закончил ${esc(fmtDateTime(r.finished_at).slice(-5))}</span>`:'<span class="gc-b">в работе</span>';
      return month
        ?`<tr class="gc-row" data-gccur="${r.no}"><td data-label="№">${i+1}</td><td data-label="Курьер">${who}</td>
           <td data-label="Закрыто заказов">${r.closed}</td><td data-label="Выкуп">${r.buyout}</td><td data-label="Невыкуп">${r.nobuy}</td>
           <td data-label="% выкупа">${gcPct(r.buyout,r.closed)}</td><td data-label="Касса выкупа">${gcMoney(r.kassa)}</td>
           <td data-label="ЗП за месяц"><b>${gcMoney(r.salary)}</b>${r.rates_city?'':'<span class="gc-sub warn">города нет в «Зарплате курьера»</span>'}</td></tr>`
        :`<tr class="gc-row" data-gccur="${r.no}"><td data-label="№">${i+1}</td><td data-label="Курьер">${who}</td>
           <td data-label="На сегодня">${r.today_total?`<b>${r.today_total}</b>${r.on_today?`<span class="gc-sub">осталось ${r.on_today}</span>`:'<span class="gc-sub">все закрыты</span>'}`:'<span class="gc-mut">0</span>'}</td>
           <td data-label="Висят">${r.hanging?`<span class="gc-b bad">${r.hanging}</span>`:'<span class="gc-mut">0</span>'}</td>
           <td data-label="Выкуп"><b>${r.buyout}</b></td><td data-label="Невыкуп">${r.nobuy||'<span class="gc-mut">0</span>'}</td>
           <td data-label="% выкупа">${gcPct(r.buyout,r.closed)}</td>
           <td data-label="Касса выкупа"><b>${gcMoney(r.kassa)}</b></td>
           <td data-label="Наличные">${gcMoney(r.cash)}</td>
           <td data-label="Kaspi Pay">${gcMoney(r.kaspi)}${r.nosplit?`<span class="gc-sub warn">без разбивки: ${r.nosplit}</span>`:''}</td>
           <td data-label="ЗП">${gcMoney(r.salary)}</td><td data-label="Смена">${shift}</td></tr>`;};
    const thead=month
      ?`<tr><th>№</th>${th('name','Курьер')}${th('closed','Закрыто')}${th('buyout','Выкуп')}${th('nobuy','Невыкуп')}${th('pct','% выкупа')}${th('kassa','Касса выкупа')}${th('salary','ЗП за месяц')}</tr>`
      :`<tr><th>№</th>${th('name','Курьер')}${th('today_total','На сегодня','Все заказы курьера на сегодня: с датой доставки сегодня и закрытые сегодня. «Осталось» — без итогового статуса')}${th('hanging','Висят','Заказы без итогового статуса с прошедшей датой доставки или без даты — прямо сейчас')}${th('buyout','Выкуп')}${th('nobuy','Невыкуп')}${th('pct','% выкупа','Выкуп от закрытых заказов')}${th('kassa','Касса выкупа')}${th('cash','Наличные')}${th('kaspi','Kaspi Pay')}${th('salary','ЗП')}<th>Смена</th></tr>`;
    const tfoot=month
      ?`<tr class="ft-total"><td></td><td data-label="Итого">Итого · курьеров ${rows.length}</td><td data-label="Закрыто заказов">${tot.closed}</td><td data-label="Выкуп">${tot.buyout}</td><td data-label="Невыкуп">${tot.nobuy}</td><td data-label="% выкупа">${gcPct(tot.buyout,tot.closed)}</td><td data-label="Касса выкупа">${gcMoney(tot.kassa)}</td><td data-label="ЗП за месяц">${gcMoney(tot.salary)}</td></tr>`
      :`<tr class="ft-total"><td></td><td data-label="Итого">Итого · курьеров ${rows.length}</td><td data-label="На сегодня">${tot.today_total}</td><td data-label="Висят">${tot.hanging}</td><td data-label="Выкуп">${tot.buyout}</td><td data-label="Невыкуп">${tot.nobuy}</td><td data-label="% выкупа">${gcPct(tot.buyout,tot.closed)}</td><td data-label="Касса выкупа">${gcMoney(tot.kassa)}</td><td data-label="Наличные">${gcMoney(tot.cash)}</td><td data-label="Kaspi Pay">${gcMoney(tot.kaspi)}</td><td data-label="ЗП">${gcMoney(tot.salary)}</td><td></td></tr>`;
    body=`${cityChips}
      <div class="gc-find"><input id="gcQ" placeholder="Курьер, номер или город" value="${esc(gcabF.q)}" autocomplete="off"></div>
      ${rows.length?`<div class="table-scroll"><table class="resp-table gc-table"><thead>${thead}</thead><tbody id="gcBody">${rows.map(tr).join('')}</tbody><tfoot>${tfoot}</tfoot></table></div>`
        :`<div class="empty">${all.length?'По этому отбору курьеров нет.':hiddenN>0?'Сегодня ни у одного курьера нет заказов.':'В ваших городах нет курьеров с номером курьера. Город курьера ставится в его карточке сотрудника.'}</div>`}
      <div class="hint gc-hint">${month?'Зарплата — по ставкам «Зарплаты курьера» за нынешний статус заказа; заказ считается в том дне, когда ему поставили этот статус (рабочий день с 04:00). Нажмите на курьера — разбивка по дням.'
        :'«На сегодня» — все заказы курьера на сегодня (с датой доставки сегодня и закрытые сегодня), «Висят» — незакрытые с прошедшей датой. Остальное — по заказам, которым статус курьера поставлен в выбранный период (рабочий день с 04:00). Нажмите на курьера — его заказы, невыкуп и касса по партнёрам.'}${hiddenN>0?` Курьеров без заказов на сегодня не показано: ${hiddenN}.`:''}</div>`;
  }
  const keep=document.activeElement&&document.activeElement.id==='gcQ'?document.activeElement.selectionStart:null;
  const y=window.scrollY;
  main.innerHTML=`${gcabLead()}<div class="gc-head">${head}</div><div class="panel gc-panel">${gcabBarHtml()}${body}</div>`;
  gcabLeadBind();
  gcabBarBind(main,gcRedo);
  if($('gcRetry'))$('gcRetry').onclick=()=>gcabLoad(true);
  main.querySelectorAll('[data-gccity]').forEach(b=>b.onclick=()=>{gcabF.city=b.dataset.gccity;gcabDraw();});
  main.querySelectorAll('[data-gcsort]').forEach(h=>h.onclick=()=>{const k=h.dataset.gcsort;
    if(gcabF.sort===k){if(gcabF.flip){gcabF.sort='';gcabF.flip=false;}else{gcabF.dir=-gcabF.dir;gcabF.flip=true;}}
    else{gcabF.sort=k;gcabF.dir=k==='name'?1:-1;gcabF.flip=false;}
    gcabDraw();});
  main.querySelectorAll('[data-gccur]').forEach(r=>r.onclick=()=>{gcabF.cur=String(r.dataset.gccur);gcabF.tab=month?'days':'open';gcabDet=null;gcabDetKey='';window.scrollTo(0,0);gcabDraw();gcabDetLoad(true);});
  const q=$('gcQ');
  if(q){q.oninput=()=>{gcabF.q=q.value;gcabDraw();};
    if(keep!=null){q.focus();try{q.setSelectionRange(keep,keep);}catch(e){}}}
  if(keep!=null||y)window.scrollTo(0,y);
}

/* ---------- один курьер ---------- */
const GC_SRC={cpa:'Fullfilment',orders:'Jyldam'};
function gcStBadge(o){
  const c=/^#[0-9a-f]{3,8}$/i.test(String(o.color||''))?o.color:'#8a94a6';
  return `<span class="gc-st"><i style="background:${c}"></i>${esc(o.status||'без статуса')}</span>`;
}
function gcabDetDraw(){
  const main=$('main');if(!main)return;
  const d=gcabDet&&!gcabDet.error?gcabDet:null;
  const row=((gcab&&gcab.couriers)||[]).find(r=>String(r.no)===String(gcabF.cur))||null;
  const days=(d&&d.days)||[];
  const t={buyout:gcSum(days,'buyout'),nobuy:gcSum(days,'nobuy'),closed:gcSum(days,'closed'),kassa:gcSum(days,'kassa'),cash:gcSum(days,'cash'),kaspi:gcSum(days,'kaspi'),salary:gcSum(days,'salary'),nosplit:gcSum(days,'nosplit')};
  const name=d?d.name:(row?row.name:'Курьер');
  const head=moduleHead({
    title:esc(name),sub:esc(['№ '+gcabF.cur,d?d.city:(row&&row.city)].filter(Boolean).join(' · ')),
    actions:'<button type="button" class="btn ghost" id="gcBack">← К курьерам</button>',
    hero:{k:'Общая касса · '+gcabPeriodText(),v:d?gcMoney(t.kassa):'…'},
    stats:[
      {v:d?gcMoney(t.cash):'…',k:'наличные'},
      {v:d?gcMoney(t.kaspi):'…',k:'Kaspi Pay'},
      {v:d?String(t.buyout):'…',k:'выкуп, заказов'},
      {v:d?String(t.nobuy):'…',k:'невыкуп, заказов'},
      {v:d?gcMoney(t.salary):'…',k:'ЗП'},
    ]});
  const open=(d&&d.open)||[],nobuy=(d&&d.nobuy)||[];
  // по партнёрам делим только Fullfilment; Jyldam — одной общей строкой (просьба владельца 07.12.2026)
  const partners=(()=>{
    const src=(d&&d.partners)||[];
    const out=src.filter(p=>p.src!=='orders').map(p=>Object.assign({},p));
    const jy=src.filter(p=>p.src==='orders');
    if(jy.length)out.push({partner:'Jyldam — все заказы',src:'orders',orders:gcSum(jy,'orders'),buyout:gcSum(jy,'buyout'),nobuy:gcSum(jy,'nobuy'),kassa:gcSum(jy,'kassa')});
    return out.sort((a,b)=>(b.kassa-a.kassa)||(b.orders-a.orders));
  })();
  const hang=open.filter(o=>o.kind==='hanging').length;
  const tabs=[['open','На руках',open.length],['nobuy','Невыкуп',nobuy.length],['partners','По партнёрам',partners.length],['days','По дням',days.length]];
  let body='';
  if(gcabDetErr)body=`<div class="empty" style="color:var(--rust)">Не удалось загрузить: ${esc(gcabDetErr)}<br><br><button class="btn" id="gcRetry">Повторить</button></div>`;
  else if(!gcabDet)body='<div class="empty">Загружаем…</div>';
  else if(gcabDet.error)body='<div class="empty">Этот курьер не из ваших городов.</div>';
  else if(gcabF.tab==='open'){
    const KIND={today:['сегодня',''],hanging:['висит','bad'],future:['позже','']};
    body=open.length?`<div class="table-scroll"><table class="resp-table gc-table gc-wide"><thead><tr><th>ID</th><th>Доставка</th><th>Статус курьера</th><th>Клиент</th><th>Адрес</th><th>Товар / партнёр</th><th>Сумма</th></tr></thead><tbody>${
      open.map(o=>`<tr class="${o.kind==='hanging'?'gc-hang':''}"><td data-label="ID"><b>${esc(o.code||'')}</b><span class="gc-sub">${GC_SRC[o.src]||''}</span></td>
        <td data-label="Доставка">${o.day?esc(fmtDate(o.day)):'без даты'} <span class="gc-b ${KIND[o.kind][1]}">${KIND[o.kind][0]}</span></td>
        <td data-label="Статус курьера">${gcStBadge(o)}${o.note?`<span class="gc-sub">💬 ${esc(o.note)}</span>`:''}</td>
        <td data-label="Клиент">${esc(o.client||'—')}</td><td data-label="Адрес">${esc([o.city,o.address].filter(Boolean).join(', ')||'—')}</td>
        <td data-label="Товар / партнёр">${esc(o.goods||'—')}${o.partner?`<span class="gc-sub">${esc(o.partner)}</span>`:''}</td>
        <td data-label="Сумма">${gcMoney(o.amount)}</td></tr>`).join('')}</tbody></table></div>
      <div class="hint gc-hint">Заказы курьера без итогового статуса — прямо сейчас, от периода не зависят. ${hang?`Красным — «висят» (${hang}): дата доставки прошла или не указана.`:''}</div>`
      :'<div class="empty">У курьера нет заказов без итогового статуса.</div>';
  }else if(gcabF.tab==='nobuy'){
    body=nobuy.length?`<div class="gc-tools"><button type="button" class="btn ghost sm" id="gcNobuyXls">⬇ Выгрузить Excel</button><span class="hint">Невыкуп за ${esc(gcabPeriodText())}: ${nobuy.length} · на сумму ${gcMoney(gcSum(nobuy,'amount'))}</span></div>
      <div class="table-scroll"><table class="resp-table gc-table gc-wide"><thead><tr><th>ID</th><th>Статус курьера</th><th>Клиент</th><th>Адрес</th><th>Товар</th><th>Партнёр</th><th>Комментарий</th><th>Сумма</th></tr></thead><tbody>${
      nobuy.map(o=>`<tr><td data-label="ID"><b>${esc(o.code||'')}</b><span class="gc-sub">${GC_SRC[o.src]||''}</span></td>
        <td data-label="Статус курьера">${gcStBadge(o)}<span class="gc-sub">${esc(fmtDateTime(o.status_at))}${o.buyout?' · касса в выкупе':''}</span></td>
        <td data-label="Клиент">${esc(o.client||'—')}</td><td data-label="Адрес">${esc([o.city,o.address].filter(Boolean).join(', ')||'—')}</td>
        <td data-label="Товар">${esc(o.goods||'—')}</td><td data-label="Партнёр">${esc(o.partner||'—')}</td>
        <td data-label="Комментарий">${esc([o.note,o.comment].filter(Boolean).join(' · ')||'—')}</td>
        <td data-label="Сумма">${gcMoney(o.amount)}</td></tr>`).join('')}</tbody></table></div>`
      :`<div class="empty">За ${esc(gcabPeriodText())} невыкупа нет.</div>`;
  }else if(gcabF.tab==='partners'){
    const pt={orders:gcSum(partners,'orders'),buyout:gcSum(partners,'buyout'),nobuy:gcSum(partners,'nobuy'),kassa:gcSum(partners,'kassa')};
    body=partners.length?`<div class="table-scroll"><table class="resp-table gc-table"><thead><tr><th>№</th><th>Партнёр</th><th>Раздел</th><th>Заказов</th><th>Выкуп</th><th>Невыкуп</th><th>Касса выкупа</th><th>Доля кассы</th></tr></thead><tbody>${
      partners.map((p,i)=>`<tr><td data-label="№">${i+1}</td><td data-label="Партнёр"><b>${esc(p.partner||'Партнёр не определён')}</b></td><td data-label="Раздел">${GC_SRC[p.src]||''}</td>
        <td data-label="Заказов">${p.orders}</td><td data-label="Выкуп">${p.buyout}</td><td data-label="Невыкуп">${p.nobuy}</td>
        <td data-label="Касса выкупа"><b>${gcMoney(p.kassa)}</b></td><td data-label="Доля кассы">${pt.kassa?Math.round(p.kassa*100/pt.kassa)+'%':'—'}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="ft-total"><td></td><td data-label="Итого">Итого</td><td></td><td data-label="Заказов">${pt.orders}</td><td data-label="Выкуп">${pt.buyout}</td><td data-label="Невыкуп">${pt.nobuy}</td><td data-label="Касса выкупа">${gcMoney(pt.kassa)}</td><td></td></tr></tfoot></table></div>
      <div class="hint gc-hint">Заказы, которым статус курьера поставлен за ${esc(gcabPeriodText())}. По партнёрам разбит Fullfilment; заказы Jyldam идут одной строкой.</div>`
      :`<div class="empty">За ${esc(gcabPeriodText())} заказов со статусом курьера нет.</div>`;
  }else{
    body=days.length?`<div class="table-scroll"><table class="resp-table gc-table"><thead><tr><th>День</th><th>Закрыто</th><th>Выкуп</th><th>Невыкуп</th><th>Касса выкупа</th><th>Наличные</th><th>Kaspi Pay</th><th>ЗП</th><th>Закончил работу</th></tr></thead><tbody>${
      days.map(x=>`<tr class="${x.day===d.today?'gc-today':''}"><td data-label="День">${esc(fmtDate(x.day))}</td><td data-label="Закрыто">${x.closed}</td><td data-label="Выкуп">${x.buyout}</td><td data-label="Невыкуп">${x.nobuy}</td>
        <td data-label="Касса выкупа"><b>${gcMoney(x.kassa)}</b></td><td data-label="Наличные">${gcMoney(x.cash)}</td>
        <td data-label="Kaspi Pay">${gcMoney(x.kaspi)}${x.nosplit?`<span class="gc-sub warn">без разбивки: ${x.nosplit}</span>`:''}</td>
        <td data-label="ЗП"><b>${gcMoney(x.salary)}</b></td><td data-label="Закончил работу">${x.finished_at?esc(fmtDateTime(x.finished_at).slice(-5)):'—'}</td></tr>`).join('')}</tbody>
      <tfoot><tr class="ft-total"><td data-label="Итого">Итого</td><td data-label="Закрыто">${t.closed}</td><td data-label="Выкуп">${t.buyout}</td><td data-label="Невыкуп">${t.nobuy}</td><td data-label="Касса выкупа">${gcMoney(t.kassa)}</td><td data-label="Наличные">${gcMoney(t.cash)}</td><td data-label="Kaspi Pay">${gcMoney(t.kaspi)}</td><td data-label="ЗП">${gcMoney(t.salary)}</td><td></td></tr></tfoot></table></div>
      ${d.rates_city?'':'<div class="hint gc-hint" style="color:var(--rust)">Города курьера нет в «Зарплате курьера» — ставка берётся по городу заказа.</div>'}`
      :`<div class="empty">За ${esc(gcabPeriodText())} заказов со статусом курьера нет.</div>`;
  }
  const y=window.scrollY;
  main.innerHTML=`${gcabLead()}<div class="gc-head">${head}</div><div class="panel gc-panel">${gcabBarHtml()}
    <div class="gc-tabs">${tabs.map(x=>`<button type="button" class="${gcabF.tab===x[0]?'on':''}" data-gctab="${x[0]}">${x[1]}${d?` <i>${x[2]}</i>`:''}</button>`).join('')}</div>${body}</div>`;
  gcabLeadBind();
  gcabBarBind(main,gcRedo);
  $('gcBack').onclick=()=>{gcabF.cur=null;window.scrollTo(0,0);gcabDraw();gcabLoad();};
  if($('gcRetry'))$('gcRetry').onclick=()=>gcabDetLoad(true);
  main.querySelectorAll('[data-gctab]').forEach(b=>b.onclick=()=>{gcabF.tab=b.dataset.gctab;gcabDraw();});
  if($('gcNobuyXls'))$('gcNobuyXls').onclick=()=>gcabNobuyExcel();
  if(y)window.scrollTo(0,y);
}

// Невыкуп курьера — в Excel. Телефонов клиентов в файле нет: функция базы их не отдаёт.
function gcabNobuyExcel(){
  const d=gcabDet;if(!d||!(d.nobuy||[]).length)return;
  if(typeof XLSX==='undefined'){toast('Excel ещё загружается — нажмите ещё раз через пару секунд');return;}
  const rows=[['Курьер','№ курьера','ID заказа','Раздел','Статус курьера','Когда поставлен','Клиент','Город','Адрес','Товар','Партнёр','Комментарий курьера','Комментарий','Сумма']];
  d.nobuy.forEach(o=>rows.push([d.name,d.no,o.code||'',GC_SRC[o.src]||'',o.status||'',o.status_at?fmtDateTime(o.status_at):'',o.client||'',o.city||'',o.address||'',o.goods||'',o.partner||'',o.note||'',o.comment||'',+o.amount||0]));
  rows.push([]);rows.push(['Итого заказов',d.nobuy.length,'','','','','','','','','','','',gcSum(d.nobuy,'amount')]);
  const ws=XLSX.utils.aoa_to_sheet(rows);
  if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(rows);
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Невыкуп');
  const [a,b]=gcabRange();
  XLSX.writeFile(wb,`Невыкуп_курьер_${d.no}_${a}${a===b?'':'_'+b}.xlsx`);
  if(typeof logAction==='function')logAction('export','orders',{entity_label:`Невыкуп курьера № ${d.no} за ${gcabPeriodText()}: ${d.nobuy.length}`,meta:{courier_no:d.no,count:d.nobuy.length,from:a,to:b}});
}
