/* Fulfillment-склад. Остатки меняет только сервер. Городской учёт в соседних вкладках не трогаем. */
let wmsSub='overview';
let wmsPage=0;
const WMS_NAV=[
  ['overview','Обзор'],['balances','Остатки'],['receipts','Приходы'],['pick','Сборка'],
  ['returns','Возвраты'],['adjust','Корректировки'],['inventory','Инвентаризация'],
  ['transfer','Перемещения'],['partner','Возврат партнёру'],['journal','Журнал'],
  ['reports','Отчёты'],['settings','Справочники']
];
const WMS_STATUS={
  new:'Новый',short:'Недостаточно товара',reserved:'Ожидает сборки',picking:'В сборке',
  picked:'Собран',shipped:'Отгружен',awaiting_return:'Ожидает возврата',delivered:'Выкуплен',
  returned:'Возврат принят',cancelled:'Отменён',draft:'Черновик',posted:'Проведён',
  reversed:'Сторнирован',pending:'Ждёт согласования',sent:'В пути',partial:'Частично принято',
  received:'Принято',requested:'Заявка'
};
function wmsLabel(s){return WMS_STATUS[s]||s||'—';}
function wmsCanPost(){return isAdmin()||can('wms','edit')||can('cash','edit');}

async function wmsCall(fn,args){
  const {data,error}=await sb.rpc(fn,args||{});
  if(error){
    const msg=String(error.message||error);
    if(/could not find the function|schema cache|wms_/i.test(msg)&&/PGRST|function/i.test(msg)){
      throw new Error('Складской учёт на сервере ещё не включён. Нужна миграция schema/pending/wms.sql.');
    }
    throw new Error(msg.replace(/^wms:\s*/,''));
  }
  return data;
}

function renderWms(){
  const box=$('whContent');if(!box)return;
  box.innerHTML=`<div class="wms-nav">${WMS_NAV.map(([k,l])=>`<button type="button" data-wms="${k}" class="${wmsSub===k?'on':''}">${l}</button>`).join('')}</div><div id="wmsBody"><div class="empty">Загрузка…</div></div>`;
  box.querySelectorAll('[data-wms]').forEach(b=>b.onclick=()=>{wmsSub=b.dataset.wms;wmsPage=0;renderWms();});
  const body=$('wmsBody');
  const draw={overview:wmsOverview,balances:wmsBalances,receipts:wmsReceipts,pick:wmsPick,returns:wmsReturns,
    adjust:wmsAdjust,inventory:wmsInventory,transfer:wmsTransfer,partner:wmsPartnerReturn,journal:wmsJournal,
    reports:wmsReports,settings:wmsSettings}[wmsSub];
  if(draw)draw(body).catch(e=>{body.innerHTML=`<div class="panel"><div class="empty"><div class="big">Склад</div>${esc(e.message)}</div></div>`;});
}

function wmsOpts(list,idKey,label){
  return (list||[]).map(x=>`<option value="${esc(x[idKey])}">${esc(label(x))}</option>`).join('');
}
function wmsWhSel(id){return `<select id="${id}"><option value="">Склад</option>${wmsOpts(S.warehouses,'id',w=>w.name+(w.city?' · '+w.city:''))}</select>`;}
function wmsPaSel(id){return `<select id="${id}"><option value="">Партнёр склада</option>${wmsOpts(S.warehouse_partners,'id',w=>w.name)}</select>`;}
function wmsProdSel(){
  return `<select class="wms-prod"><option value="">Товар</option>${(S.products||[]).map(p=>`<option value="${p.id}" data-partner="${p.partner_id||''}">${esc(p.name)}${p.sku?' · '+esc(p.sku):''}</option>`).join('')}</select>`;
}
function wmsReadLines(box){
  return [...box.querySelectorAll('[data-wmsline]')].map(tr=>{
    const o={product_id:tr.querySelector('.wms-prod').value};
    tr.querySelectorAll('[data-k]').forEach(inp=>{o[inp.dataset.k]=inp.value;});
    return o;
  }).filter(x=>x.product_id);
}
function wmsLineTable(box, cols){
  const head=cols.map(c=>`<th>${c[1]}</th>`).join('');
  box.insertAdjacentHTML('beforeend',`<table class="wms-lines"><thead><tr><th>Товар</th>${head}<th></th></tr></thead><tbody></tbody></table><button type="button" class="btn ghost sm" id="wmsAddLine">＋ Позиция</button>`);
  const tb=box.querySelector('tbody');
  const add=()=>{
    const tr=document.createElement('tr');tr.dataset.wmsline='1';
    tr.innerHTML=`<td>${wmsProdSel()}</td>${cols.map(c=>`<td><input data-k="${c[0]}" type="${c[2]||'number'}" min="0" value="${c[3]||0}" style="width:80px"></td>`).join('')}<td><button type="button" class="btn ghost sm">✕</button></td>`;
    tr.querySelector('button').onclick=()=>tr.remove();
    tb.appendChild(tr);
  };
  $('wmsAddLine').onclick=add;add();
  const scan=document.createElement('input');
  scan.className='search wms-scan';scan.placeholder='Сканер: штрихкод и Enter';
  box.prepend(scan);
  scan.addEventListener('keydown',e=>{
    if(e.key!=='Enter')return;
    e.preventDefault();
    const code=scan.value.trim();if(!code)return;
    const p=(S.products||[]).find(x=>x.barcode===code||x.sku===code);
    scan.value='';
    if(!p){toast('Товар с таким кодом не найден');return;}
    let tr=[...tb.querySelectorAll('tr')].find(r=>!r.querySelector('.wms-prod').value);
    if(!tr){add();tr=tb.lastChild;}
    tr.querySelector('.wms-prod').value=p.id;
    const q=tr.querySelector('[data-k="qty"],[data-k="good_qty"]');
    if(q)q.value=String((parseInt(q.value,10)||0)+1);
    scan.focus();
  });
}

function wmsCards(d){
  const items=[
    ['physical','На складе','balances'],['available','Доступно','balances'],['reserved','Резерв','pick'],
    ['picked','Собрано','pick'],['in_delivery','В доставке','pick'],['awaiting_return','Ждёт возврата','returns'],
    ['checking','На проверке','returns'],['defect','Брак','balances'],['to_pick','К сборке','pick'],
    ['picked_today','Собрано сегодня','pick'],['shipped_today','Отгружено сегодня','pick'],
    ['returns_due','Возвраты','returns'],['low','Мало на остатке','balances']
  ];
  return `<div class="wms-cards">${items.map(([k,l,go])=>`<button type="button" data-go="${go}"><span>${l}</span><b>${d[k]??0}</b></button>`).join('')}</div>`;
}

async function wmsOverview(body){
  const d=await wmsCall('wms_dashboard',{p_warehouse:null});
  const alerts=await wmsCall('wms_list',{p_kind:'alerts',p_status:null,p_limit:8});
  body.innerHTML=`${wmsCards(d||{})}<div class="panel"><div class="panel-head"><h2>События</h2></div><div style="padding:12px">${(alerts||[]).map(a=>`<div>${esc(a.message)}</div>`).join('')||'<div class="hint">Новых событий нет</div>'}</div></div>`;
  body.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{wmsSub=b.dataset.go;renderWms();});
}

async function wmsBalances(body){
  body.innerHTML=`<div class="filters">${wmsWhSel('wmsWh')}${wmsPaSel('wmsPa')}<input class="search" id="wmsQ" placeholder="Название, артикул, штрихкод"><select id="wmsFilter"><option value="all">Все</option><option value="stock">Есть остаток</option><option value="zero">Нулевой</option><option value="low">Мало</option><option value="defect">Есть брак</option></select><button class="btn ghost sm" id="wmsGo">Показать</button><button class="btn ghost sm" id="wmsCsv">Excel</button></div><div id="wmsTable"></div>`;
  const load=async()=>{
    const data=await wmsCall('wms_balances',{p_warehouse:$('wmsWh').value||null,p_partner:$('wmsPa').value||null,p_q:$('wmsQ').value||null,p_filter:$('wmsFilter').value,p_limit:50,p_offset:wmsPage*50});
    const rows=data.rows||[];
    $('wmsTable').innerHTML=`<table class="wms-lines"><thead><tr><th>Товар</th><th>Артикул</th><th>Партнёр</th><th>Склад</th><th>Факт</th><th>Доступно</th><th>Резерв</th><th>Собрано</th><th>В доставке</th><th>Ждёт возврата</th><th>Проверка</th><th>Брак</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.sku||'')}</td><td>${esc(r.partner||'')}</td><td>${esc(r.warehouse||'')}</td><td>${r.physical}</td><td>${r.available}</td><td>${r.reserved}</td><td>${r.picked}</td><td>${r.in_delivery}</td><td>${r.awaiting_return}</td><td>${r.checking}</td><td>${r.defect}</td></tr>`).join('')||'<tr><td colspan="12">Нет строк</td></tr>'}</tbody></table><div class="hint">${data.total||0} строк <button type="button" class="btn ghost sm" id="wmsPrev">←</button> <button type="button" class="btn ghost sm" id="wmsNext">→</button></div>`;
    $('wmsPrev').onclick=()=>{if(wmsPage){wmsPage--;load();}};
    $('wmsNext').onclick=()=>{wmsPage++;load();};
    $('wmsCsv').onclick=()=>wmsDownload('ostatki.csv',rows);
  };
  $('wmsGo').onclick=()=>{wmsPage=0;load().catch(e=>toast(e.message));};
  load().catch(e=>{body.innerHTML=`<div class="empty">${esc(e.message)}</div>`;});
}
function wmsDownload(name,rows){
  if(!rows.length){toast('Нечего выгружать');return;}
  const keys=Object.keys(rows[0]);
  const csv=[keys.join(',')].concat(rows.map(r=>keys.map(k=>`"${String(r[k]??'').replace(/"/g,'""')}"`).join(','))).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'}));a.download=name;a.click();
}

async function wmsReceipts(body){
  const list=await wmsCall('wms_list',{p_kind:'receipts',p_status:null,p_limit:20});
  body.innerHTML=`<div class="panel" style="padding:12px" id="wmsDoc"><h2>Приход</h2><div class="wms-form">${wmsPaSel('wmsPa')}${wmsWhSel('wmsWh')}<input id="wmsDocNo" placeholder="Накладная партнёра"><input id="wmsComment" placeholder="Комментарий"></div><div id="wmsLines"></div><button class="btn primary" id="wmsPost" ${wmsCanPost()?'':'disabled'}>Провести приход</button></div><table class="wms-lines"><thead><tr><th>Номер</th><th>Партнёр</th><th>Склад</th><th>Статус</th></tr></thead><tbody>${(list||[]).map(r=>`<tr><td>${esc(r.number)}</td><td>${esc(r.partner||'')}</td><td>${esc(r.warehouse||'')}</td><td>${esc(wmsLabel(r.status))}</td></tr>`).join('')}</tbody></table>`;
  wmsLineTable($('wmsLines'),[['declared_qty','Заявлено','number','0'],['good_qty','Годных','number','0'],['defect_qty','Брак','number','0']]);
  $('wmsPost').onclick=async()=>{
    try{
      const items=wmsReadLines($('wmsLines')).map(x=>({product_id:x.product_id,declared_qty:+x.declared_qty||0,good_qty:+x.good_qty||0,defect_qty:+x.defect_qty||0,accepted_qty:(+x.good_qty||0)+(+x.defect_qty||0)}));
      const res=await wmsCall('wms_save_receipt',{p:{partner_id:$('wmsPa').value,warehouse_id:$('wmsWh').value,partner_doc:$('wmsDocNo').value,comment:$('wmsComment').value,post:true,items}});
      toast('Приход '+res.number+' проведён');renderWms();
    }catch(e){toast(e.message);}
  };
}

async function wmsPick(body){
  const list=await wmsCall('wms_list',{p_kind:'orders',p_status:null,p_limit:40});
  body.innerHTML=`<div class="panel" style="padding:12px"><h2>Складской заказ</h2><p class="hint">Заказ доставки сам на остатки не встаёт. Здесь он подключается явно, и только если это fulfillment.</p><div class="wms-form">${wmsPaSel('wmsPa')}${wmsWhSel('wmsWh')}<input id="wmsCode" placeholder="Номер заказа"><input id="wmsOrderId" placeholder="id заказа доставки, если есть"></div><label class="pom-paid"><input type="checkbox" id="wmsFul" checked> Обслуживается складом</label><div id="wmsLines"></div><button class="btn primary" id="wmsMake">Создать и зарезервировать</button></div>
    <table class="wms-lines"><thead><tr><th>Заказ</th><th>Партнёр</th><th>Склад</th><th>Статус</th><th>Позиций</th><th></th></tr></thead><tbody id="wmsOrders">${(list||[]).map(o=>`<tr data-id="${o.id}"><td>${esc(o.code)}</td><td>${esc(o.partner||'')}</td><td>${esc(o.warehouse||'')}</td><td>${esc(wmsLabel(o.stock_status))}</td><td>${o.lines}</td><td class="wms-act"></td></tr>`).join('')}</tbody></table>`;
  wmsLineTable($('wmsLines'),[['qty','Количество','number','1']]);
  $('wmsMake').onclick=async()=>{
    try{
      const lines=wmsReadLines($('wmsLines')).map(x=>({product_id:x.product_id,qty:+x.qty||0}));
      const made=await wmsCall('wms_save_order',{p:{code:$('wmsCode').value,partner_id:$('wmsPa').value,warehouse_id:$('wmsWh').value,orders_id:$('wmsOrderId').value||null,fulfillment:$('wmsFul').checked,lines}});
      if($('wmsFul').checked){
        const res=await wmsCall('wms_reserve',{p_order:made.id});
        if(res.status==='short'){toast('Недостаточно товара');return renderWms();}
      }
      toast('Заказ '+made.code);renderWms();
    }catch(e){toast(e.message);}
  };
  body.querySelectorAll('#wmsOrders tr').forEach(tr=>{
    const id=tr.dataset.id;const cell=tr.querySelector('.wms-act');
    const btn=(t,fn)=>{const b=document.createElement('button');b.className='btn ghost sm';b.textContent=t;b.onclick=fn;cell.appendChild(b);};
    btn('Собрать',async()=>{try{await wmsCall('wms_pick_finish',{p_order:id});toast('Собран');renderWms();}catch(e){toast(e.message);}});
    btn('Курьеру',async()=>{try{await wmsCall('wms_ship',{p_order:id,p_courier:null});toast('Отгружен');renderWms();}catch(e){toast(e.message);}});
    btn('Выкуплен',async()=>{await wmsDeliver(id,true);});
    btn('Отказ',async()=>{await wmsDeliver(id,false);});
    btn('Снять',async()=>{try{await wmsCall('wms_release',{p_order:id});renderWms();}catch(e){toast(e.message);}});
  });
}
async function wmsDeliver(id,soldAll){
  try{
    const card=await wmsCall('wms_order_card',{p_id:id});
    const lines=(card.lines||[]).map(l=>{
      const left=(l.qty_shipped||0)-(l.qty_delivered||0)-(l.qty_awaiting||0);
      return {product_id:l.product_id,sold:soldAll?left:0,refused:soldAll?0:left};
    }).filter(l=>l.sold+l.refused>0);
    if(!lines.length){toast('В доставке ничего не осталось');return;}
    const res=await wmsCall('wms_deliver',{p_order:id,p_lines:lines});
    toast(wmsLabel(res.status));renderWms();
  }catch(e){toast(e.message);}
}

async function wmsReturns(body){
  const list=await wmsCall('wms_list',{p_kind:'orders',p_status:'awaiting_return',p_limit:40});
  body.innerHTML=`<table class="wms-lines"><thead><tr><th>Заказ</th><th>Партнёр</th><th>Склад</th><th></th></tr></thead><tbody>${(list||[]).map(o=>`<tr><td>${esc(o.code)}</td><td>${esc(o.partner||'')}</td><td>${esc(o.warehouse||'')}</td><td><button class="btn ghost sm" data-id="${o.id}">Принять годным</button></td></tr>`).join('')||'<tr><td colspan="4">Ожидающих возвратов нет</td></tr>'}</tbody></table>`;
  body.querySelectorAll('button[data-id]').forEach(b=>b.onclick=async()=>{
    try{
      const card=await wmsCall('wms_order_card',{p_id:b.dataset.id});
      const lines=(card.lines||[]).filter(l=>l.qty_awaiting>0).map(l=>({product_id:l.product_id,good:l.qty_awaiting,defect:0,check:0}));
      const res=await wmsCall('wms_receive_return',{p_order:b.dataset.id,p_lines:lines,p_comment:'приёмка со склада'});
      toast(wmsLabel(res.status));renderWms();
    }catch(e){toast(e.message);}
  });
}

async function wmsAdjust(body){
  const reasons=await wmsCall('wms_list',{p_kind:'reasons',p_status:null,p_limit:50});
  body.innerHTML=`<div class="panel" style="padding:12px"><h2>Корректировка</h2><div class="wms-form">${wmsPaSel('wmsPa')}${wmsWhSel('wmsWh')}<select id="wmsReason">${(reasons||[]).map(r=>`<option value="${r.id}">${esc(r.name)} · ${r.direction==='plus'?'плюс':'минус'}</option>`).join('')}</select><input id="wmsComment" placeholder="Комментарий"></div><div id="wmsLines"></div><button class="btn primary" id="wmsPost">Провести</button></div>`;
  wmsLineTable($('wmsLines'),[['qty','Количество','number','1']]);
  $('wmsPost').onclick=async()=>{
    try{
      const items=wmsReadLines($('wmsLines')).map(x=>({product_id:x.product_id,qty:+x.qty||0}));
      const res=await wmsCall('wms_save_adjustment',{p:{partner_id:$('wmsPa').value,warehouse_id:$('wmsWh').value,reason_id:$('wmsReason').value,comment:$('wmsComment').value,post:true,items}});
      toast(res.number+' · '+wmsLabel(res.status));renderWms();
    }catch(e){toast(e.message);}
  };
}

async function wmsInventory(body){
  body.innerHTML=`<div class="panel" style="padding:12px"><h2>Инвентаризация</h2><label class="pom-paid"><input type="checkbox" id="wmsBlind" checked> Слепой пересчёт: учётное количество увидит сервер в момент проведения</label><div class="wms-form">${wmsPaSel('wmsPa')}${wmsWhSel('wmsWh')}</div><div id="wmsLines"></div><button class="btn primary" id="wmsPost">Провести пересчёт</button></div>`;
  wmsLineTable($('wmsLines'),[['actual_qty','Факт','number','0']]);
  $('wmsPost').onclick=async()=>{
    try{
      const items=wmsReadLines($('wmsLines')).map(x=>({product_id:x.product_id,actual_qty:+x.actual_qty||0,bucket:'available'}));
      const res=await wmsCall('wms_save_inventory',{p:{partner_id:$('wmsPa').value||null,warehouse_id:$('wmsWh').value,blind:$('wmsBlind').checked,post:true,items}});
      toast('Инвентаризация '+wmsLabel(res.status));renderWms();
    }catch(e){toast(e.message);}
  };
}

async function wmsTransfer(body){
  body.innerHTML=`<div class="panel" style="padding:12px"><h2>Перемещение</h2><div class="wms-form">${wmsPaSel('wmsPa')}<select id="wmsFrom"><option value="">Откуда</option>${wmsOpts(S.warehouses,'id',w=>w.name)}</select><select id="wmsTo"><option value="">Куда</option>${wmsOpts(S.warehouses,'id',w=>w.name)}</select></div><div id="wmsLines"></div><button class="btn primary" id="wmsSend">Отправить</button></div>`;
  wmsLineTable($('wmsLines'),[['qty','Количество','number','1']]);
  $('wmsSend').onclick=async()=>{
    try{
      const items=wmsReadLines($('wmsLines')).map(x=>({product_id:x.product_id,qty:+x.qty||0}));
      const made=await wmsCall('wms_save_transfer',{p:{partner_id:$('wmsPa').value,warehouse_from:$('wmsFrom').value,warehouse_to:$('wmsTo').value,items}});
      await wmsCall('wms_transfer_send',{p_id:made.id});
      const recv=await wmsCall('wms_transfer_receive',{p_id:made.id,p_lines:items});
      toast('Перемещение '+wmsLabel(recv.status));renderWms();
    }catch(e){toast(e.message);}
  };
}

async function wmsPartnerReturn(body){
  body.innerHTML=`<div class="panel" style="padding:12px"><h2>Возврат товаров партнёру</h2><div class="wms-form">${wmsPaSel('wmsPa')}${wmsWhSel('wmsWh')}<input id="wmsWho" placeholder="Кто принял"><input id="wmsWhy" placeholder="Причина"></div><div id="wmsLines"></div><button class="btn primary" id="wmsPost">Передать и списать</button></div>`;
  wmsLineTable($('wmsLines'),[['qty','Количество','number','1']]);
  $('wmsPost').onclick=async()=>{
    try{
      const items=wmsReadLines($('wmsLines')).map(x=>({product_id:x.product_id,qty:+x.qty||0}));
      const res=await wmsCall('wms_partner_return',{p:{partner_id:$('wmsPa').value,warehouse_id:$('wmsWh').value,receiver:$('wmsWho').value,reason:$('wmsWhy').value,items}});
      toast(res.number+' проведён');renderWms();
    }catch(e){toast(e.message);}
  };
}

async function wmsJournal(body){
  body.innerHTML=`<div class="filters"><input type="date" id="wmsFrom"><input type="date" id="wmsTo"><button class="btn ghost sm" id="wmsGo">Показать</button><button class="btn ghost sm" id="wmsCsv">Excel</button></div><div id="wmsTable"></div>`;
  const load=async()=>{
    const data=await wmsCall('wms_journal',{p_warehouse:null,p_partner:null,p_product:null,p_op:null,p_from:$('wmsFrom').value||null,p_to:$('wmsTo').value||null,p_limit:80,p_offset:0});
    const rows=data.rows||[];
    $('wmsTable').innerHTML=`<table class="wms-lines"><thead><tr><th>Когда</th><th>Операция</th><th>Товар</th><th>Откуда</th><th>Куда</th><th>Кол-во</th><th>Было</th><th>Стало</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(String(r.created_at||'').slice(0,16))}</td><td>${esc(r.op)}</td><td>${esc(r.product||'')}</td><td>${esc(r.from_bucket||'')}</td><td>${esc(r.to_bucket||'')}</td><td>${r.qty}</td><td>${r.balance_before??''}</td><td>${r.balance_after??''}</td></tr>`).join('')}</tbody></table>`;
    $('wmsCsv').onclick=()=>wmsDownload('zhurnal.csv',rows);
  };
  $('wmsGo').onclick=()=>load().catch(e=>toast(e.message));
  load().catch(e=>{body.innerHTML=`<div class="empty">${esc(e.message)}</div>`;});
}

async function wmsReports(body){
  const from=new Date();from.setDate(1);
  const iso=d=>d.toISOString().slice(0,10);
  body.innerHTML=`<div class="filters"><input type="date" id="wmsFrom" value="${iso(from)}"><input type="date" id="wmsTo" value="${iso(new Date())}">${wmsWhSel('wmsWh')}<button class="btn ghost sm" id="wmsGo">Оборотная ведомость</button><button class="btn ghost sm" id="wmsCsv">Excel</button></div><div id="wmsTable"></div>`;
  const load=async()=>{
    const rows=await wmsCall('wms_turnover',{p_from:$('wmsFrom').value,p_to:$('wmsTo').value,p_warehouse:$('wmsWh').value||null,p_partner:null})||[];
    $('wmsTable').innerHTML=`<table class="wms-lines"><thead><tr><th>Товар</th><th>Партнёр</th><th>Начало</th><th>Приход</th><th>Возврат</th><th>Плюс</th><th>Отгрузка</th><th>Минус</th><th>Ушло</th><th>Пришло</th><th>Партнёру</th><th>Конец</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.partner||'')}</td><td>${r.opening}</td><td>${r.receipts}</td><td>${r.returns}</td><td>${r.adjust_plus}</td><td>${r.shipments}</td><td>${r.adjust_minus}</td><td>${r.transfer_out}</td><td>${r.transfer_in}</td><td>${r.partner_returns}</td><td>${r.closing}</td></tr>`).join('')||'<tr><td colspan="12">Нет движений</td></tr>'}</tbody></table>`;
    $('wmsCsv').onclick=()=>wmsDownload('oborot.csv',rows);
  };
  $('wmsGo').onclick=()=>load().catch(e=>toast(e.message));
  load().catch(e=>{body.innerHTML=`<div class="empty">${esc(e.message)}</div>`;});
}

async function wmsSettings(body){
  const wh=await wmsCall('wms_list',{p_kind:'warehouses',p_status:null,p_limit:100});
  body.innerHTML=`<div class="panel" style="padding:12px"><h2>Склад</h2><div class="wms-form"><input id="wmsName" placeholder="Название"><input id="wmsCode" placeholder="Код"><input id="wmsCity" placeholder="Город"><input id="wmsAddr" placeholder="Адрес"><input id="wmsPhone" placeholder="Телефон"></div><button class="btn primary" id="wmsSave">Сохранить склад</button></div><table class="wms-lines"><thead><tr><th>Название</th><th>Код</th><th>Город</th><th>Адрес</th></tr></thead><tbody>${(wh||[]).map(w=>`<tr><td>${esc(w.name||'')}</td><td>${esc(w.code||'')}</td><td>${esc(w.city||'')}</td><td>${esc(w.address||'')}</td></tr>`).join('')}</tbody></table>`;
  $('wmsSave').onclick=async()=>{
    try{
      await wmsCall('wms_upsert_warehouse',{p:{name:$('wmsName').value,code:$('wmsCode').value,city:$('wmsCity').value,address:$('wmsAddr').value,phone:$('wmsPhone').value,active:true}});
      const fresh=await dbList('warehouses',{order:'name'}).catch(()=>[]);if(fresh)S.warehouses=fresh;
      toast('Склад сохранён');renderWms();
    }catch(e){toast(e.message);}
  };
}
