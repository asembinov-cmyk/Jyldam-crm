/* ВКЛАДКА «ВСЕ ЗАКАЗЫ» (05.12.2026): Jyldam, Jyldam Almaty Baraholka и Fullfilment одним списком.
   Список собирает база — orders_all_list (db/141), страницами, свежие сверху; раздел, на который у
   сотрудника нет права «просмотр», в список не попадает. Здесь только просмотр и поиск: правят заказ
   в его карточке (двойной щелчок по строке) или в гриде своего раздела. */
const OA_SEC={jy:'Jyldam',bar:'Jyldam Almaty Baraholka',cpa:'Fullfilment'};
let oaF={q:'',section:'',delivery:'',from:'',to:''},oaPage=1,oaPer=50,oaData=null,oaLoading=null,oaInit=false,oaSeq=0;
function ordersAllCan(){
  if(typeof isStaff==='function'&&!isStaff())return false;
  return ['orders','baraholka','ket_orders'].filter(k=>canMod(k)).length>=2;
}
function oaKey(){return JSON.stringify([oaF,oaPage,oaPer]);}
function oaLoad(){
  const key=oaKey();
  if(oaLoading&&oaLoading.key===key)return oaLoading.p;
  const seq=++oaSeq;
  const p=sb.rpc('orders_all_list',{p:{q:oaF.q,section:oaF.section,delivery:oaF.delivery,from:oaF.from,to:oaF.to,limit:oaPer,offset:(oaPage-1)*oaPer}})
    .then(({data,error})=>{if(seq!==oaSeq)return;oaData=error?{key,error:dbErrText(error)}:{key,rows:(data&&data.rows)||[],counts:(data&&data.counts)||{}};})
    .catch(e=>{if(seq===oaSeq)oaData={key,error:dbErrText(e)};})
    .finally(()=>{if(oaLoading&&oaLoading.key===key)oaLoading=null;if(S.tab==='orders_all')renderOrdersAll();});
  oaLoading={key,p};return p;
}
function oaStatus(r){
  if(r.st){const s=(S.orderStatuses||[]).find(x=>x.id===r.st);if(s)return s.name;}
  return '';
}
function oaCity(r){
  if(r.ctext)return r.ctext;
  if(r.ccity){const c=(S.courier_cities||[]).find(x=>x.id===r.ccity);if(c)return c.name;}
  if(r.pcity){const c=(S.cities||[]).find(x=>x.id===r.pcity);if(c)return c.name;}
  return '';
}
function oaPhone(r){
  if(!r.phone)return '—';
  if(r.sec==='cpa'&&typeof inbPhoneOut==='function')return esc(inbPhoneOut(r.phone));
  return esc(typeof phoneDisplay==='function'?phoneDisplay(r.phone):r.phone);
}
function oaDay(v){if(!v)return '—';const d=String(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?d.slice(8,10)+'.'+d.slice(5,7)+'.'+d.slice(0,4):esc(v);}
function oaRowHtml(r,i){
  const st=oaStatus(r),cst=r.cst&&typeof extraStatusName==='function'?extraStatusName(r.cst):'';
  const ks=r.ks!=null&&r.ks!==''&&typeof ketSendLabel==='function'?ketSendLabel(r.ks):'';
  const kz=r.kz!=null&&r.kz!==''&&typeof ketKzLabel==='function'?ketKzLabel(r.kz):'';
  const cour=r.courier_no&&typeof inbCourierLabel==='function'?inbCourierLabel(r.courier_no):(r.courier_no?'№ '+r.courier_no:'');
  const ct=(typeof fmtLogTime==='function'?fmtLogTime(r.created_at):null)||{};
  return `<tr class="oa-row oa-${r.sec}" data-oaid="${esc(r.id)}" data-oasec="${esc(r.sec)}">
    <td data-label="№">${(oaPage-1)*oaPer+i+1}</td>
    <td data-label="Раздел"><span class="oa-sec oa-sec-${r.sec}">${esc(OA_SEC[r.sec]||r.sec)}</span></td>
    <td data-label="ID"><span class="id-copy"><strong>${esc(r.code||'—')}</strong>${r.code&&typeof copyBtn==='function'?copyBtn(r.code):''}</span>${r.ext?`<small class="cell-time">внешний ${esc(r.ext)}</small>`:''}</td>
    <td data-label="Создан">${oaDay(r.created_at)}${ct.time?`<small class="cell-time">${esc(ct.time)}</small>`:''}</td>
    <td data-label="Доставка">${oaDay(r.dday)}</td>
    <td data-label="Отправитель">${esc(r.who||'—')}</td>
    <td data-label="Клиент">${esc(r.client||'—')}</td>
    <td data-label="Телефон">${oaPhone(r)}</td>
    <td data-label="Город">${esc(oaCity(r)||'—')}</td>
    <td data-label="Тип доставки">${r.dk==='mail'?'Почтовая':r.dk==='courier'?'Курьерская':'—'}</td>
    <td data-label="Статус заказа">${esc(st||'—')}</td>
    <td data-label="Статус отправки">${esc(ks||'—')}</td>
    <td data-label="Статус посылки">${esc(kz||'—')}</td>
    <td data-label="Статус курьера">${esc(cst||'—')}</td>
    <td data-label="Курьер">${esc(cour||'—')}</td>
    <td data-label="Сумма">${r.paid?'<span class="wh-cat">оплачено отправителем</span>':(r.amount!=null?Math.round(r.amount).toLocaleString('ru-RU')+' ₸':'—')}</td>
    <td data-label="Трек">${r.track?`<span class="id-copy">${esc(r.track)}${typeof copyBtn==='function'?copyBtn(r.track):''}</span>`:'—'}</td>
  </tr>`;
}
async function oaOpen(id,sec){
  if(sec==='cpa'){
    const {data,error}=await sb.from('inbound_orders').select('*').eq('id',id).maybeSingle();
    if(error||!data){toast('Не удалось открыть заказ'+(error?': '+dbErrText(error):''));return;}
    if(!(S.inbound_items||[]).some(x=>x.inbound_order_id===id)){
      const it=await sb.from('inbound_order_items').select('*').eq('inbound_order_id',id);
      if(!it.error&&it.data){S.inbound_items=(S.inbound_items||[]).concat(it.data);}
    }
    inbCardModal(data);
  }else orderModal(id);
}
function renderOrdersAll(){
  if(!ordersAllCan()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  if(!oaInit){oaInit=true;oaF.from=localToday();oaF.to=localToday();}
  if(!oaData||oaData.key!==oaKey())oaLoad();
  const d=oaData&&oaData.key===oaKey()?oaData:null;
  const cnt=(d&&d.counts)||{};
  const total=['jy','bar','cpa'].reduce((a,k)=>a+(+cnt[k]||0),0);
  const shown=oaF.section?(+cnt[oaF.section]||0):total;
  const pages=Math.max(1,Math.ceil(shown/oaPer));
  const td=localToday(),yd=localDaysAgo(1),w7=localDaysAgo(6);
  const per=(f,t)=>oaF.from===f&&oaF.to===t;
  const secBtns=[['','Все разделы',total],...['jy','bar','cpa'].filter(k=>(k==='jy'&&canMod('orders'))||(k==='bar'&&canMod('baraholka'))||(k==='cpa'&&canMod('ket_orders'))).map(k=>[k,OA_SEC[k],+cnt[k]||0])];
  const prevQ=document.activeElement&&document.activeElement.id==='oaQ'?{s:document.activeElement.selectionStart}:null;
  $('main').innerHTML=`<div class="page-head">${ordersViewSwitch(false)}<div><h1>Все заказы</h1><p>Jyldam, Jyldam Almaty Baraholka и Fullfilment одним списком · двойной щелчок по строке открывает карточку</p></div></div>
  <div class="panel oa-panel">
    <div class="oa-filters">
      <input id="oaQ" type="text" placeholder="Поиск: ID, внешний ID, трек, клиент, телефон…" value="${esc(oaF.q)}">
      <select id="oaDk"><option value="">Все типы доставки</option><option value="courier" ${oaF.delivery==='courier'?'selected':''}>Курьерская</option><option value="mail" ${oaF.delivery==='mail'?'selected':''}>Почтовая</option></select>
    </div>
    <div class="oa-secs">${secBtns.map(([k,l,n])=>`<button type="button" class="oa-chip ${oaF.section===k?'on':''}" data-oasec2="${k}">${esc(l)} <i>${d?n.toLocaleString('ru-RU'):'…'}</i></button>`).join('')}</div>
    <div class="oa-dates">
      <span class="oa-dl">Добавлен:</span>
      <button type="button" class="oa-chip ${per(td,td)?'on':''}" data-oaper="today">Сегодня</button>
      <button type="button" class="oa-chip ${per(yd,yd)?'on':''}" data-oaper="yday">Вчера</button>
      <button type="button" class="oa-chip ${per(w7,td)?'on':''}" data-oaper="7">7 дней</button>
      <button type="button" class="oa-chip ${!oaF.from&&!oaF.to?'on':''}" data-oaper="all">Все даты</button>
      <input type="date" id="oaFrom" value="${esc(oaF.from)}"> — <input type="date" id="oaTo" value="${esc(oaF.to)}">
      <button type="button" class="btn sm ghost" id="oaReset">× Сбросить</button>
      <button type="button" class="btn sm ghost" id="oaRefresh">⟳ Обновить</button>
    </div>
    <div class="oa-pager">
      <span>${d?(shown?`Показаны ${((oaPage-1)*oaPer+1).toLocaleString('ru-RU')}–${Math.min(oaPage*oaPer,shown).toLocaleString('ru-RU')} из ${shown.toLocaleString('ru-RU')}`:'Заказов нет'):'Загружаем…'}</span>
      <span class="oa-pg"><button class="btn sm ghost" id="oaPrev" ${oaPage<=1?'disabled':''}>‹ Назад</button> Стр. ${oaPage} / ${pages} <button class="btn sm ghost" id="oaNext" ${oaPage>=pages?'disabled':''}>Вперёд ›</button>
      <select id="oaPer">${[50,100,200,500].map(n=>`<option ${n===oaPer?'selected':''}>${n}</option>`).join('')}</select></span>
    </div>
    <div class="table-scroll"><table class="resp-table oa-table"><thead><tr><th>№</th><th>Раздел</th><th>ID</th><th>Создан</th><th>Доставка</th><th>Отправитель</th><th>Клиент</th><th>Телефон</th><th>Город</th><th>Тип доставки</th><th>Статус заказа</th><th>Статус отправки</th><th>Статус посылки</th><th>Статус курьера</th><th>Курьер</th><th>Сумма</th><th>Трек</th></tr></thead>
    <tbody>${!d?'<tr><td colspan="17" class="hint" style="padding:16px">Загружаем заказы…</td></tr>':d.error?`<tr><td colspan="17" style="padding:16px;color:var(--rust)">Не удалось загрузить: ${esc(d.error)} <button class="btn sm ghost" id="oaRetry">Повторить</button></td></tr>`:(d.rows.length?d.rows.map(oaRowHtml).join(''):'<tr><td colspan="17" class="hint" style="padding:16px">По фильтру заказов нет</td></tr>')}</tbody></table></div>
  </div>`;
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
  const go=()=>{oaPage=1;renderOrdersAll();};
  const q=$('oaQ');
  if(prevQ){q.focus();try{q.setSelectionRange(prevQ.s,prevQ.s);}catch(e){}}
  let qt=null;q.oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>{oaF.q=q.value.trim();go();},400);};
  q.onkeydown=ev=>{if(ev.key==='Enter'){clearTimeout(qt);oaF.q=q.value.trim();go();}};
  $('oaDk').onchange=e=>{oaF.delivery=e.target.value;go();};
  document.querySelectorAll('[data-oasec2]').forEach(b=>b.onclick=()=>{oaF.section=b.dataset.oasec2;go();});
  document.querySelectorAll('[data-oaper]').forEach(b=>b.onclick=()=>{const k=b.dataset.oaper;
    if(k==='today'){oaF.from=td;oaF.to=td;}else if(k==='yday'){oaF.from=yd;oaF.to=yd;}else if(k==='7'){oaF.from=w7;oaF.to=td;}else{oaF.from='';oaF.to='';}go();});
  $('oaFrom').onchange=e=>{oaF.from=e.target.value;if(oaF.from&&oaF.to&&oaF.to<oaF.from)oaF.to=oaF.from;go();};
  $('oaTo').onchange=e=>{oaF.to=e.target.value;go();};
  $('oaReset').onclick=()=>{oaF={q:'',section:'',delivery:'',from:td,to:td};go();};
  $('oaRefresh').onclick=()=>{oaData=null;oaLoad();};
  if($('oaRetry'))$('oaRetry').onclick=()=>{oaData=null;oaLoad();};
  if($('oaPrev'))$('oaPrev').onclick=()=>{oaPage=Math.max(1,oaPage-1);renderOrdersAll();};
  if($('oaNext'))$('oaNext').onclick=()=>{oaPage=Math.min(pages,oaPage+1);renderOrdersAll();};
  $('oaPer').onchange=e=>{oaPer=+e.target.value||50;go();};
  // двойной щелчок по строке — карточка заказа (на телефоне двойное касание)
  let last={id:null,t:0};
  document.querySelectorAll('.oa-row').forEach(tr=>{
    tr.ondblclick=()=>oaOpen(tr.dataset.oaid,tr.dataset.oasec);
    tr.addEventListener('click',ev=>{if(ev.target.closest('button,a'))return;const now=Date.now();
      if(last.id===tr.dataset.oaid&&now-last.t<450&&!window.matchMedia('(hover:hover)').matches)oaOpen(tr.dataset.oaid,tr.dataset.oasec);
      last={id:tr.dataset.oaid,t:now};});
  });
}
