/* ==================== СКЛАД: УЧЁТ ОСТАТКОВ (регистр, db/81) ====================
   Остаток меняет только сервер и только документом: приход, резерв, сборка, передача в
   доставку, выкуп, возврат, корректировка, инвентаризация, перемещение, возврат партнёру.
   Браузер складские таблицы не читает и не пишет вовсе — только вызывает функции wms_*,
   а те сами проверяют право «Склад» и привязку сотрудника к складу.

   Прежний учёт (products.stock, wh_moves, wh_reservations) этим модулем заменён: вкладки
   «Товары» и «Сборка» остались на своих местах, но числа берут отсюда. */

let wmsWh='';                 // выбранный склад (id)
let wmsOff='';                // учёт на сервере не включён — текст причины
let wmsStockMap=null;         // product_id → {a,r,p,c,d,t,w} по выбранному складу
let wmsStockFor='';           // для какого склада загружена карта
let wmsStockAt=0;
let wmsStockBusy=false;
let wmsDocSub='adjust';       // подвкладка «Документов»
let wmsOrdFilter='work';      // фильтр списка заказов
const wmsCache={};            // ключ → {data, at, busy, err}
const WMS_ZERO={a:0,r:0,p:0,c:0,d:0,t:0,w:0};

const WMS_STATUS={
  new:'Новый',short:'Не хватает товара',reserved:'Ждёт сборки',picking:'В сборке',picked:'Собран',
  shipped:'В доставке',awaiting_return:'Ждёт возврата',delivered:'Выкуплен',returned:'Возврат принят',
  cancelled:'Отменён',draft:'Черновик',posted:'Проведён',reversed:'Сторнирован',pending:'Ждёт согласования',
  approved:'Согласован',rejected:'Отклонён',counting:'Идёт пересчёт',sent:'В пути',partial:'Принято частично',
  received:'Принято',requested:'Заявка',accepted:'Принята',expected:'Ожидается',receiving:'Приёмка'
};
const WMS_STATUS_CLS={
  short:'err',cancelled:'out',reversed:'out',rejected:'err',new:'low',pending:'low',counting:'low',draft:'low',
  reserved:'low',picked:'ok',shipped:'ok',awaiting_return:'low',delivered:'ok',returned:'ok',posted:'ok',
  sent:'low',partial:'low',received:'ok'
};
const WMS_BUCKET={available:'Доступно',reserved:'Резерв',picked:'Собрано',in_delivery:'В доставке',
  awaiting_return:'Ждёт возврата',checking:'На проверке',defect:'Брак',in_transfer:'В пути между складами'};
const WMS_OP={receipt:'Приход',reserve:'Резерв',unreserve:'Снятие резерва',pick:'Сборка',unpick:'Разукомплектация',
  ship:'Передача в доставку',deliver:'Выкуп',await_return:'Отказ клиента',return_good:'Возврат годный',
  return_defect:'Возврат в брак',return_check:'Возврат на проверку',adjust_plus:'Корректировка +',
  adjust_minus:'Корректировка −',inventory:'Инвентаризация',transfer_send:'Перемещение: отправка',
  transfer_receive:'Перемещение: приёмка',partner_return:'Возврат партнёру',reversal:'Сторно'};

function wmsLabel(s){return WMS_STATUS[s]||s||'—';}
function wmsBadge(s){return `<span class="wh2-badge wh2-badge--${WMS_STATUS_CLS[s]||'low'}">${esc(wmsLabel(s))}</span>`;}
function wmsCan(act){
  if(typeof isAdmin==='function'&&isAdmin())return true;
  if(act==='post')act='edit';
  if(act==='approve'||act==='reverse')act='delete';
  return typeof can==='function'&&can('cash',act);
}
function wmsKey(){return 'k'+Date.now().toString(36)+Math.random().toString(36).slice(2,12);}
function wmsNum(v){const n=parseInt(v,10);return Number.isFinite(n)?n:0;}
function wmsWhen(ts){return ts?(typeof fmtDateTime==='function'?fmtDateTime(ts):String(ts).slice(0,16)):'—';}
function wmsProd(id){return (S.products||[]).find(p=>p.id===id)||null;}
function wmsWhName(id){const w=(S.warehouses||[]).find(x=>x.id===id);return w?w.name:'—';}

/* Вызов серверной функции. Текст отказа сервер пишет по-русски с приставкой «wms:». */
async function wmsCall(fn,args){
  const {data,error}=await sb.rpc(fn,args||{});
  if(error){
    const msg=String(error.message||error);
    if(error.code==='PGRST202'||/could not find the function|schema cache/i.test(msg)){
      wmsOff='Складской учёт на сервере не включён: нужно выполнить db/81.';
      throw new Error(wmsOff);
    }
    if(error.code==='42501'&&/permission denied/i.test(msg))throw new Error('Нет доступа. Обновите страницу и войдите заново.');
    if(error.code==='23505')throw new Error('Такой документ уже создан — обновите список.');
    if(error.code==='23503')throw new Error('Запись используется в складских документах, удалить её нельзя.');
    throw new Error(msg.replace(/^wms:\s*/,''));
  }
  return data;
}

/* ---------- выбранный склад ---------- */
/* СКЛАД ТОЛЬКО СВОЕГО ГОРОДА (решение владельца 08.12.2026: «гор. админы и склады должны видеть товары и склад
   только своего города»). Городскому администратору и складским ролям (в названии роли «склад» или «кладовщ»)
   доступны только склады городов из их карточки («Города городского администратора» и «Город»); склад
   сопоставляется с городом по названию. ГЛАВНОЕ ПРАВИЛО — В БАЗЕ: wms_my_warehouses() и wms_warehouse_allowed()
   (db/163) — остатки, документы и журнал чужого склада функции не отдают вовсе. Здесь то же правило повторено,
   чтобы не показывать в выборе склады, по которым база ответит пусто. Меняете правило — в обоих местах. */
function wmsScoped(){
  if(typeof isAdmin==='function'&&isAdmin())return false;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id)),n=String((r&&r.name)||'');
  // руководитель («Руководитель Склада») видит все склады — решение владельца 08.12.2026
  return /^\s*городской\s+администратор/i.test(n)||(/(склад|кладовщ)/i.test(n)&&!/^\s*руководитель/i.test(n));
}
function wmsScopeIds(){
  if(!wmsScoped())return null;
  const nm=v=>String(v||'').trim().toLowerCase();
  const ids=new Set([...((S.me&&S.me.admin_city_ids)||[]),S.me&&S.me.city_id].filter(Boolean));
  const names=(S.cities||[]).filter(c=>ids.has(c.id)).map(c=>nm(c.name)).filter(Boolean);
  return (S.warehouses||[]).filter(w=>{const wn=nm(w.name),wc=nm(w.city);return names.some(n=>wn===n||wn.includes(n)||wc===n);}).map(w=>w.id);
}
function wmsWhList(){const sc=wmsScopeIds();return (S.warehouses||[]).filter(w=>w.active!==false&&(!sc||sc.includes(w.id)));}
function wmsInitWarehouse(){
  const list=wmsWhList();
  if(!wmsWh){try{wmsWh=localStorage.getItem('wmsWh')||'';}catch(e){}}
  if(!list.some(w=>w.id===wmsWh))wmsWh=list.length?list[0].id:'';
  wmsSyncCity();
}
function wmsSetWarehouse(id){
  wmsWh=id||'';
  try{localStorage.setItem('wmsWh',wmsWh);}catch(e){}
  wmsSyncCity();
}
// Сборка сверяет город заказа с «городом склада» — берём его из карточки склада.
function wmsSyncCity(){
  const w=(S.warehouses||[]).find(x=>x.id===wmsWh);
  if(w&&typeof normalizeWhCity==='function')whCity=normalizeWhCity(w.city||w.name)||w.city||w.name||whCity;
}
function wmsWhOptions(){
  const list=wmsWhList();
  if(!list.length)return '<option value="">— складов нет —</option>';
  return list.map(w=>`<option value="${esc(w.id)}" ${w.id===wmsWh?'selected':''}>${esc(w.name)}${w.city&&w.city!==w.name?' · '+esc(w.city):''}</option>`).join('');
}

/* ---------- остатки для списка товаров ---------- */
function wmsRow(productId){return (wmsStockMap&&wmsStockFor===wmsWh&&wmsStockMap.get(productId))||WMS_ZERO;}
async function wmsLoadStock(){
  if(wmsStockBusy)return;
  wmsStockBusy=true;
  const wh=wmsWh;
  try{
    const rows=await wmsCall('wms_stock_all',{p_warehouse:wh||null});
    const m=new Map();
    (rows||[]).forEach(r=>m.set(r.id,r));
    wmsStockMap=m;wmsStockFor=wh;wmsOff='';
  }catch(e){
    wmsStockMap=new Map();wmsStockFor=wh;
    if(!wmsOff)wmsOff=e.message||'Остатки не загрузились';
  }finally{wmsStockAt=Date.now();wmsStockBusy=false;}
}
function wmsStockDirty(){wmsStockAt=0;}
/* Рисует раздел, которому нужны остатки. Экран склада перерисовывается на каждое изменение
   заказов (Realtime), поэтому остатки не перечитываются чаще раза в минуту, а идущая
   загрузка не начинается заново. */
function wmsWithStock(draw){
  const fresh=wmsStockMap&&wmsStockFor===wmsWh&&Date.now()-wmsStockAt<60000;
  if(wmsStockMap&&wmsStockFor===wmsWh)draw();
  else{const box=$('whContent');if(box)box.innerHTML='<div class="panel"><div class="empty">Загружаем остатки…</div></div>';}
  if(fresh||wmsStockBusy)return;
  const tab=whSub;
  wmsLoadStock().then(()=>{if(S.tab==='cash'&&whSub===tab&&$('whContent'))renderCash();});
}
function wmsOffBanner(){
  return wmsOff?`<div class="wh2-banner warn" style="margin-bottom:12px"><div class="wh2-banner-ic">⚠️</div><div><b>Остатки не показаны</b><span>${esc(wmsOff)}</span></div></div>`:'';
}

/* ---------- данные раздела с памятью ---------- */
function wmsData(key,loader,ttl){
  const c=wmsCache[key]||(wmsCache[key]={at:0});
  const stale=!c.at||Date.now()-c.at>(ttl||30000);
  if(stale&&!c.busy){
    c.busy=true;
    loader().then(d=>{c.data=d;c.err='';},e=>{c.err=e.message||String(e);})
      .finally(()=>{c.at=Date.now();c.busy=false;wmsRepaint();});
  }
  return c;
}
function wmsInvalidate(){Object.keys(wmsCache).forEach(k=>{wmsCache[k].at=0;});wmsStockDirty();}
function wmsRepaint(){
  if(S.tab!=='cash'||!$('whContent'))return;
  // Фоновая загрузка закончилась — перерисовываем на месте: курсор и набранное в поле не теряются.
  const a=document.activeElement, keep=a&&a.id&&a.closest&&a.closest('#main')&&/^(INPUT|TEXTAREA)$/.test(a.tagName);
  const id=keep?a.id:'', v=keep?a.value:'', pos=keep?a.selectionStart:0;
  renderCash();
  if(!id)return;
  const el=$(id);
  if(el){el.value=v;el.focus();try{el.setSelectionRange(pos,pos);}catch(e){}}
}
/* Числа склада для шапки, вкладок и обзора — один запрос на все. */
function wmsDashData(){
  return wmsData('dash:'+wmsWh,async()=>({d:await wmsCall('wms_dashboard',{p_warehouse:wmsWh||null}),
    alerts:await wmsCall('wms_list',{p_kind:'alerts',p_status:null,p_limit:6}),
    moves:((await wmsCall('wms_journal',{p_warehouse:wmsWh||null,p_partner:null,p_product:null,p_op:null,p_from:null,p_to:null,p_limit:7,p_offset:0}))||{}).rows||[]}));
}
function wmsDash(){if(!wmsWh)return null;const c=wmsDashData();return c.data?c.data.d:null;}
// Сколько заказов в очереди на сборку: по загруженной очереди, а пока её нет — по счётчику обзора.
function wmsQueueCount(dash){
  const q=wmsCache['queue:'+wmsWh];
  if(q&&q.data)return q.data.filter(o=>o.warehouse_id===wmsWh).length;
  return dash?dash.to_pick||0:null;
}
// «1 товар, 2 товара, 5 товаров»
function wmsPl(n,one,few,many){
  n=Math.abs(n||0)%100;const d=n%10;
  return n>10&&n<20?many:d===1?one:d>=2&&d<=4?few:many;
}
const WMS_PHYS=['available','reserved','picked','checking','defect'];
// Знак движения относительно остатка на складе: пришло, ушло или переложили внутри.
function wmsMoveSign(m){
  const to=WMS_PHYS.includes(m.to_bucket), from=WMS_PHYS.includes(m.from_bucket);
  return to&&!from?'+':from&&!to?'−':'';
}
function wmsAfter(){wmsInvalidate();if(S.tab==='cash')renderCash();}
function wmsWait(c,title){
  if(c.err&&!c.data)return `<div class="panel"><div class="empty"><div class="big">${esc(title||'Склад')}</div>${esc(c.err)}<div style="margin-top:12px"><button class="btn ghost" id="wmsRetry">Повторить</button></div></div></div>`;
  return '<div class="panel"><div class="empty">Загружаем…</div></div>';
}
function wmsBindRetry(){const b=$('wmsRetry');if(b)b.onclick=()=>{wmsInvalidate();renderCash();};}

/* ---------- маршрут вкладок ---------- */
function wmsRender(sub){
  const box=$('whContent');if(!box)return;
  if(!wmsWh){box.innerHTML='<div class="panel"><div class="empty"><div class="big">Нет склада</div>Заведите склад во вкладке «Настройки».</div></div>';if(sub!=='settings')return;}
  const map={overview:wmsOverview,receipts:wmsReceipts,wmsorders:wmsOrders,intake:wmsReturns,docs:wmsDocs,
    journal:wmsJournal,reports:wmsReports,settings:wmsSettings};
  (map[sub]||wmsOverview)(box);
  wmsBindRetry();
}

/* ==================== ОБЗОР ==================== */
function wmsOverview(box){
  const c=wmsDashData();
  if(!c.data){box.innerHTML=wmsWait(c,'Обзор склада');return;}
  const d=c.data.d||{},al=c.data.alerts||[],mv=c.data.moves||[];
  const prods=S.products||[];
  const withStock=prods.filter(p=>productStock(p)>0).length;
  const zero=prods.length-withStock;
  const busy=(d.reserved||0)+(d.picked||0);
  const pct=d.physical?Math.round((d.available||0)/d.physical*100):0;
  const nf=n=>(n||0).toLocaleString('ru-RU');
  let pick=0;try{pick=typeof pickupsTodayActive==='function'?pickupsTodayActive():0;}catch(e){}
  const task=(dot,title,sub,n,go,label,primary)=>`<div class="wh3-task"><i class="wh3-dot ${n?dot:'z'}"></i>
    <div class="wh3-task-t"><b>${esc(title)}</b><span>${esc(sub)}</span></div><div class="wh3-task-n">${nf(n)}</div>
    <button class="wh3-btn ${primary&&n?'primary':''}" data-go="${go}">${esc(label)}</button></div>`;
  const ic={inn:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    box:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h16v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM3 4h18v4H3zM10 12h4"/></svg>',
    ret:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3"/></svg>',
    inv:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4h6v3H9zM7 5H5v15h14V5h-2M9 13l2 2 4-4"/></svg>'};
  const opCls=m=>m.op==='receipt'||/^adjust_plus|^return_good/.test(m.op)?'in':/^return|await_return/.test(m.op)?'ret':/pick|ship|reserve|deliver/.test(m.op)?'out':'';
  const showKet=canMod('ket_orders');
  if(showKet&&_whUnmatchedCount==null)loadWhUnmatchedCount().then(()=>{if(S.tab==='cash'&&whSub==='overview')wmsRender('overview');}).catch(()=>{});
  box.innerHTML=wmsOffBanner()+`
    <div class="wh3-stats">
      <div class="wh3-stat"><span>Товарных позиций</span><b>${nf(prods.length)}</b><small>из них с остатком — ${nf(withStock)}</small></div>
      <div class="wh3-stat"><span>Единиц на складе</span><b>${nf(d.physical)}</b><small>${esc(wmsWhName(wmsWh))}</small></div>
      <div class="wh3-stat"><span>Доступно к отгрузке</span><b class="g">${nf(d.available)}</b><small>${pct}% от остатка</small></div>
      <div class="wh3-stat"><span>В резерве и собрано</span><b>${nf(busy)}</b><small>в доставке — ${nf(d.in_delivery)}${(d.defect||0)+(d.checking||0)?' · брак и проверка — '+nf((d.defect||0)+(d.checking||0)):''}</small></div>
    </div>
    <div class="wh3-grid2">
      <div class="wh3-card">
        <div class="wh3-card-head"><h2>Задачи на сегодня</h2><small>собрано сегодня — ${nf(d.picked_today)} · передано — ${nf(d.shipped_today)}</small></div>
        ${task('','Собрать заказы','ждут сборки на складе',d.to_pick,'assembly','Начать сборку',true)}
        ${task('y','Принять возвраты','отказы, которые едут обратно',d.returns_due,'intake','Открыть')}
        ${task('y','Согласовать корректировки','списания, ожидающие проверки',d.pending_adjust,'docs','Открыть')}
        ${canMod('pickups')?task('b','Заявки на забор','от партнёров, на сегодня в работе',pick,'tab:pickups','Открыть'):''}
      </div>
      <div class="wh3-card">
        <div class="wh3-card-head"><h2>Быстрые действия</h2></div>
        <div class="wh3-quick">
          <button data-go="receipt">${ic.inn}<b>Приёмка</b><span>приход от партнёра</span></button>
          <button data-go="assembly">${ic.box}<b>Сборка</b><span>сканировать заказ</span></button>
          <button data-go="intake">${ic.ret}<b>Возврат</b><span>принять на склад</span></button>
          <button data-go="inventory">${ic.inv}<b>Инвентаризация</b><span>пересчитать остаток</span></button>
        </div>
      </div>
    </div>
    <div class="wh3-grid2 even">
      <div class="wh3-card">
        <div class="wh3-card-head"><h2>Требуют внимания</h2></div>
        ${showKet&&_whUnmatchedCount?`<div class="wh3-att warn"><div><b>${nf(_whUnmatchedCount)} ${wmsPl(_whUnmatchedCount,'заказ','заказа','заказов')} KET без привязки товаров</b><span>Их нельзя собрать, пока названия от KET не привязаны к товарам</span></div><button class="wh3-btn warn" data-go="unmatched">Привязать</button></div>`:''}
        ${al.filter(a=>a.kind==='short').slice(0,3).map(a=>`<div class="wh3-att warn"><div><b>${esc(a.message)}</b><span>${esc(wmsWhen(a.created_at))}</span></div><button class="wh3-btn" data-go="wmsorders:short">Открыть</button></div>`).join('')}
        ${d.low?`<div class="wh3-att"><div><b>${nf(d.low)} ${wmsPl(d.low,'товар','товара','товаров')} с малым остатком</b><span>Доступно меньше порога — пора заказывать поставку</span></div><button class="wh3-btn" data-go="products:low">Посмотреть</button></div>`:''}
        <div class="wh3-att"><div><b>${nf(zero)} ${wmsPl(zero,'позиция','позиции','позиций')} с нулевым остатком</b><span>На этом складе их сейчас нет</span></div><button class="wh3-btn" data-go="products:nostock">Посмотреть</button></div>
      </div>
      <div class="wh3-card">
        <div class="wh3-card-head"><h2>Последние движения</h2><button class="wh3-link" data-go="journal">Все движения →</button></div>
        ${mv.length?`<ul class="wh3-moves">${mv.map(m=>{const sg=wmsMoveSign(m);
          return `<li><i class="wh3-op ${opCls(m)}" style="font-style:normal">${esc(WMS_OP[m.op]||m.op)}</i><span>${esc(m.product||'—')}</span><time>${esc(wmsWhen(m.created_at))}</time><b class="${sg==='+'?'wh3-plus':sg==='−'?'wh3-minus':''}">${sg}${m.qty}</b></li>`;}).join('')}</ul>`
          :'<div class="wh3-empty"><b>Движений ещё нет</b>Остаток появляется приходом: кнопка «+ Приход» наверху.</div>'}
      </div>
    </div>`;
  box.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{
    const go=b.dataset.go;
    if(go==='receipt'){wmsReceiptForm();return;}
    if(go==='unmatched'){if(typeof inboundUnmatchedModal==='function')inboundUnmatchedModal();return;}
    if(go==='inventory'){whSub='docs';wmsDocSub='inventory';}
    else if(go==='assembly')whSub='assembly';
    else if(go.startsWith('tab:')){S.tab=go.slice(4);if(typeof render==='function')render();return;}
    else if(go.startsWith('products:')){whSub='products';whQuickFilter=go.slice(9);whProdPage=1;}
    else if(go.startsWith('wmsorders:')){whSub='wmsorders';wmsOrdFilter=go.slice(10);}
    else whSub=go;
    renderCash();
  });
}

/* ==================== СТРОКИ ДОКУМЕНТА: поиск товара и количества ====================
   cols: [[ключ, подпись, значение по умолчанию]]. opts.partner() — владелец товара, по
   которому сужается поиск; opts.rows — готовые строки (правка черновика). Возвращает
   {read()} — массив строк или null, если что-то не заполнено (сообщение уже показано). */
function wmsLines(host,cols,opts){
  opts=opts||{};
  host.innerHTML=`<div class="table-scroll"><table class="resp-table wms-lines"><thead><tr><th>Товар</th>${cols.map(c=>`<th>${esc(c[1])}</th>`).join('')}<th></th></tr></thead><tbody></tbody></table></div>
    <div class="wms-lines-foot"><button type="button" class="btn ghost sm" data-wmsadd>＋ Позиция</button><span class="hint">Сканер: пикните штрих-код в поле товара.</span></div>`;
  const tb=host.querySelector('tbody');
  const pool=()=>{const pa=opts.partner?opts.partner():'';return (S.products||[]).filter(p=>!pa||p.partner_id===pa);};
  const add=row=>{
    const tr=document.createElement('tr');
    const p=row&&row.product_id?wmsProd(row.product_id):null;
    tr.innerHTML=`<td class="wms-pick"><input type="text" class="wms-pick-inp" placeholder="Название, артикул или штрих-код" autocomplete="off" value="${p?esc(p.name):''}" data-pid="${p?esc(p.id):''}"><div class="wms-pick-sub"></div></td>
      ${cols.map(c=>`<td><input type="number" min="0" step="1" inputmode="numeric" class="wms-qty" data-k="${c[0]}" value="${row&&row[c[0]]!=null?esc(row[c[0]]):(c[2]!=null?c[2]:'')}"></td>`).join('')}
      <td><button type="button" class="btn ghost sm" data-wmsdel title="Убрать строку">✕</button></td>`;
    tb.appendChild(tr);
    tr.querySelector('[data-wmsdel]').onclick=()=>{tr.remove();if(!tb.children.length)add();};
    wmsBindPicker(tr.querySelector('.wms-pick-inp'),pool,picked=>{
      wmsPickSub(tr,picked);
      const q=tr.querySelector('.wms-qty');if(q&&picked){q.focus();q.select();}
    },()=>add());
    if(p)wmsPickSub(tr,p);
    return tr;
  };
  (opts.rows&&opts.rows.length?opts.rows:[null]).forEach(r=>add(r));
  host.querySelector('[data-wmsadd]').onclick=()=>{const tr=add();tr.querySelector('.wms-pick-inp').focus();};
  return {
    reset(){tb.innerHTML='';add();},
    read(){
      const out=[];
      for(const tr of tb.children){
        const inp=tr.querySelector('.wms-pick-inp');
        const pid=inp.dataset.pid||'';
        const vals={};let any=false;
        tr.querySelectorAll('.wms-qty').forEach(q=>{vals[q.dataset.k]=wmsNum(q.value);if(q.value!==''&&wmsNum(q.value)>0)any=true;});
        if(!pid&&!inp.value.trim()&&!any)continue;            // пустая строка
        if(!pid){toast('Выберите товар из списка: «'+inp.value.trim()+'»');inp.focus();return null;}
        out.push(Object.assign({product_id:pid},vals));
      }
      if(!out.length){toast('Добавьте хотя бы один товар');return null;}
      return out;
    }
  };
}
function wmsPickSub(tr,p){
  const sub=tr.querySelector('.wms-pick-sub');if(!sub)return;
  if(!p){sub.textContent='';return;}
  const r=wmsRow(p.id);
  sub.textContent=[p.sku?'арт. '+p.sku:'',p.barcode||'','доступно '+r.a+(r.d?' · брак '+r.d:'')].filter(Boolean).join(' · ');
}
/* Поиск товара. Список висит поверх страницы (position:fixed): внутри окна с прокруткой
   обычный выпадающий список обрезался бы его краем. */
function wmsBindPicker(inp,pool,onPick,onLast){
  let drop=null,list=[],hi=0;
  const close=()=>{if(drop){drop.remove();drop=null;}};
  const pick=p=>{inp.value=p?p.name:'';inp.dataset.pid=p?p.id:'';close();if(onPick)onPick(p);};
  const find=q=>{
    q=q.trim().toLowerCase();
    const all=pool();
    if(!q)return all.slice(0,30);
    const exact=all.filter(p=>(p.barcode||'')===q||(p.sku||'').toLowerCase()===q);
    if(exact.length===1)return exact;
    return all.filter(p=>(p.name||'').toLowerCase().includes(q)||(p.sku||'').toLowerCase().includes(q)
      ||(p.barcode||'').includes(q)||(p.ket_sku||'').toLowerCase().includes(q)).slice(0,30);
  };
  const paint=()=>{
    list=find(inp.value);hi=0;
    if(!drop){drop=document.createElement('div');drop.className='wms-drop';document.body.appendChild(drop);}
    const r=inp.getBoundingClientRect();
    const below=window.innerHeight-r.bottom;
    drop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-Math.max(r.width,280)-8))+'px';
    drop.style.width=Math.max(r.width,280)+'px';
    if(below<220&&r.top>below){drop.style.top='';drop.style.bottom=(window.innerHeight-r.top+4)+'px';}
    else{drop.style.bottom='';drop.style.top=(r.bottom+4)+'px';}
    drop.innerHTML=list.length?list.map((p,i)=>{const s=wmsRow(p.id);
      return `<div class="wms-drop-item${i===0?' hi':''}" data-i="${i}"><b>${esc(p.name)}</b><span>${esc([p.sku?'арт. '+p.sku:'',p.barcode||''].filter(Boolean).join(' · '))}${p.partner_id&&typeof whPartnerName==='function'?' · '+esc(whPartnerName(p.partner_id)):''} · доступно ${s.a}</span></div>`;}).join('')
      :'<div class="wms-drop-empty">Товар не найден</div>';
    drop.querySelectorAll('[data-i]').forEach(el=>{el.onmousedown=e=>{e.preventDefault();pick(list[+el.dataset.i]);};});
  };
  const setHi=i=>{
    if(!drop||!list.length)return;
    hi=(i+list.length)%list.length;
    drop.querySelectorAll('[data-i]').forEach((el,k)=>el.classList.toggle('hi',k===hi));
    const el=drop.querySelector('[data-i="'+hi+'"]');if(el)el.scrollIntoView({block:'nearest'});
  };
  inp.addEventListener('input',()=>{inp.dataset.pid='';if(onPick)onPick(null);paint();});
  inp.addEventListener('focus',()=>{if(!inp.dataset.pid)paint();});
  inp.addEventListener('blur',()=>setTimeout(close,150));
  inp.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){e.preventDefault();if(!drop)paint();else setHi(hi+1);return;}
    if(e.key==='ArrowUp'){e.preventDefault();setHi(hi-1);return;}
    if(e.key==='Escape'){close();return;}
    if(e.key==='Enter'){
      e.preventDefault();
      if(inp.dataset.pid){if(onLast)onLast();return;}
      const found=find(inp.value);
      if(found.length)pick(found[drop?hi:0]||found[0]);
      else toast('Товар с таким кодом не найден');
    }
  });
}

/* Окно документа. build(body) наполняет его и возвращает функцию отправки: она отдаёт true,
   когда документ записан. Кнопка на время записи гаснет — двойное нажатие не уходит дважды. */
function wmsForm(title,html,build,saveLabel){
  let submit=null,busy=false;
  const ov=showModal(title,html,async()=>{
    if(busy||!submit)return false;
    busy=true;
    try{
      const ok=await submit();
      if(ok)setTimeout(wmsAfter,0);
      return ok?true:false;
    }catch(e){toast(e.message||'Не удалось записать документ',4000);return false;}
    finally{busy=false;}
  },{wide:true,saveLabel:saveLabel||'Провести'});
  submit=build(ov.querySelector('.modal-body'));
  return ov;
}
function wmsPartnerSel(id,sel,any){
  const list=(S.warehouse_partners||[]).filter(p=>!p.archived||p.id===sel).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  return `<select id="${id}"><option value="">${any?'Все партнёры':'— партнёр склада —'}</option>${list.map(p=>`<option value="${esc(p.id)}" ${sel===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select>`;
}
function wmsHeadBar(title,count,btnId,btnLabel,can){
  return `<div class="panel-head"><h2>${esc(title)}</h2>${count!=null?`<span class="count">${count}</span>`:''}${can&&btnId?`<button class="btn primary sm" id="${btnId}" style="margin-left:auto">${esc(btnLabel)}</button>`:''}</div>`;
}
function wmsItemsTable(items,cols){
  return `<div class="table-scroll"><table class="resp-table"><thead><tr><th>Товар</th><th>Артикул</th>${cols.map(c=>`<th>${esc(c[1])}</th>`).join('')}</tr></thead><tbody>
    ${(items||[]).map(i=>`<tr><td data-label="Товар"><strong>${esc(i.name||'—')}</strong></td><td data-label="Артикул">${esc(i.sku||'—')}</td>${cols.map(c=>`<td data-label="${esc(c[1])}">${i[c[0]]==null?'—':esc(i[c[0]])}</td>`).join('')}</tr>`).join('')
      ||`<tr><td colspan="${cols.length+2}"><div class="empty">Строк нет</div></td></tr>`}
  </tbody></table></div>`;
}

/* ==================== ПРИХОД ==================== */
function wmsReceipts(box){
  const c=wmsData('receipts:'+wmsWh,()=>wmsCall('wms_list',{p_kind:'receipts',p_status:null,p_limit:100}));
  if(!c.data){box.innerHTML=wmsWait(c,'Приход');return;}
  const rows=(c.data||[]).filter(r=>r.warehouse_id===wmsWh);
  box.innerHTML=`<div class="panel">${wmsHeadBar('Приход товара',rows.length,'wmsNewReceipt','＋ Приход',wmsCan('create'))}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Номер</th><th>Дата</th><th>Партнёр</th><th>Количество</th><th>Статус</th></tr></thead><tbody>
    ${rows.map(r=>`<tr data-wmsdoc="${esc(r.id)}" style="cursor:pointer"><td data-label="Номер"><strong>${esc(r.number)}</strong></td><td data-label="Дата">${esc(wmsWhen(r.posted_at||r.created_at))}</td><td data-label="Партнёр">${esc(r.partner||'—')}</td><td data-label="Количество">${r.good||0}</td><td data-label="Статус">${wmsBadge(r.status)}</td></tr>`).join('')
      ||'<tr><td colspan="5"><div class="empty"><div class="big">Приходов ещё нет</div>Остаток на складе появляется только приходом.</div></td></tr>'}
    </tbody></table></div></div>`;
  if($('wmsNewReceipt'))$('wmsNewReceipt').onclick=()=>wmsReceiptForm();
  box.querySelectorAll('[data-wmsdoc]').forEach(tr=>tr.onclick=()=>wmsDocModal('receipt',tr.dataset.wmsdoc));
}
function wmsReceiptForm(presetProduct){
  if(!wmsCan('edit')){toast('Нет права проводить приход');return;}
  const pp=presetProduct?wmsProd(presetProduct):null;
  const key=wmsKey();
  wmsForm('Приход на склад «'+wmsWhName(wmsWh)+'»',`
    <div class="form-grid">
      <div class="field"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>${wmsPartnerSel('wr_partner',pp?pp.partner_id:'')}</div>
      <div class="field full"><label>Товары</label><div id="wr_lines"></div>
        <span class="hint">Количество встаёт в доступный остаток. Принимается только товар выбранного партнёра.</span></div>
    </div>`,root=>{
    const lines=wmsLines(root.querySelector('#wr_lines'),[['good_qty','Количество','']],
      {partner:()=>val('wr_partner'),rows:pp?[{product_id:pp.id}]:null});
    $('wr_partner').onchange=()=>lines.reset();
    return async()=>{
      const partner=val('wr_partner');
      if(!partner){toast('Выберите партнёра');return false;}
      const items=lines.read();if(!items)return false;
      if(items.some(i=>i.good_qty<=0)){toast('У каждой строки укажите количество');return false;}
      const res=await wmsCall('wms_save_receipt',{p:{client_key:key,partner_id:partner,warehouse_id:wmsWh,post:true,
        items:items.map(i=>({product_id:i.product_id,declared_qty:i.good_qty,accepted_qty:i.good_qty,good_qty:i.good_qty,defect_qty:0}))}});
      toast('Приход '+res.number+' проведён');
      return true;
    };
  },'Провести приход');
}

/* Карточка проведённого документа */
async function wmsDocModal(kind,id){
  let d;
  try{d=await wmsCall('wms_doc',{p_kind:kind,p_id:id});}catch(e){toast(e.message);return;}
  const head=rows=>`<div class="wms-doc-head">${rows.filter(r=>r[1]!=null&&r[1]!=='').map(r=>`<div><span>${esc(r[0])}</span><b>${r[2]?r[1]:esc(r[1])}</b></div>`).join('')}</div>`;
  let title='Документ',body='';
  if(kind==='receipt'){
    title='Приход '+d.number;
    body=head([['Статус',wmsBadge(d.status),1],['Партнёр',d.partner],['Склад',d.warehouse],['Проведён',wmsWhen(d.posted_at)]])
      +wmsItemsTable(d.items,[['good_qty','Количество']])
      +(d.status==='posted'&&wmsCan('reverse')?'<div style="margin-top:12px"><button class="btn ghost" id="wmsReverse" style="color:#c23b3b">Сторнировать приход</button> <span class="hint">Снимает принятое количество с остатка. Возможно, пока товар не разошёлся.</span></div>':'');
  }else if(kind==='adjustment'){
    title='Корректировка '+d.number;
    body=head([['Статус',wmsBadge(d.status),1],['Причина',d.reason+(d.direction==='plus'?' (+)':' (−)')],['Категория',WMS_BUCKET[d.bucket]||d.bucket],['Партнёр',d.partner],['Склад',d.warehouse],['Комментарий',d.comment]])
      +wmsItemsTable(d.items,[['qty','Количество'],['book_qty','Было в учёте']]);
  }else if(kind==='inventory'){
    title='Инвентаризация '+d.number;
    body=head([['Статус',wmsBadge(d.status),1],['Склад',d.warehouse],['Партнёр',d.partner||'все'],['Начата',wmsWhen(d.started_at)],['Проведена',wmsWhen(d.posted_at)]])
      +wmsItemsTable(d.items,[['actual_qty','Факт'],['book_qty','Было в учёте']]);
  }else if(kind==='transfer'){
    title='Перемещение '+d.number;
    body=head([['Статус',wmsBadge(d.status),1],['Откуда',d.from_name],['Куда',d.to_name],['Партнёр',d.partner],['Отправлено',wmsWhen(d.sent_at)],['Принято',wmsWhen(d.received_at)],['Комментарий',d.comment]])
      +wmsItemsTable(d.items,[['qty','Количество'],['sent_qty','Отправлено'],['received_qty','Принято']]);
  }else if(kind==='partner_return'){
    title='Возврат партнёру '+d.number;
    body=head([['Статус',wmsBadge(d.status),1],['Партнёр',d.partner],['Склад',d.warehouse],['Категория',WMS_BUCKET[d.bucket]||d.bucket],['Кто принял',d.receiver],['Причина',d.reason],['Комментарий',d.comment]])
      +wmsItemsTable(d.items,[['qty','Количество']]);
  }else if(kind==='return'){
    title='Возврат '+d.number;
    body=head([['Заказ',d.order_code],['Склад',d.warehouse],['Принят',wmsWhen(d.created_at)],['Комментарий',d.comment]])
      +wmsItemsTable(d.items,[['good_qty','Годных'],['defect_qty','Брак'],['check_qty','На проверку']]);
  }
  const ov=showInfo(title,body,{wide:true});
  const rv=ov.querySelector('#wmsReverse');
  if(rv)rv.onclick=async()=>{
    const why=prompt('Причина сторно прихода '+d.number+':');
    if(!why||!why.trim())return;
    rv.disabled=true;
    try{await wmsCall('wms_reverse_receipt',{p_id:id,p_reason:why.trim()});toast('Приход сторнирован');
      document.querySelectorAll('.overlay').forEach(o=>o.remove());if(typeof syncModalOpenClass==='function')syncModalOpenClass();wmsAfter();}
    catch(e){toast(e.message,4000);rv.disabled=false;}
  };
}

/* ==================== ЗАКАЗЫ ==================== */
const WMS_ORD_FILTERS=[['work','В работе','new,short,reserved,picking,picked'],['short','Не хватает','short'],
  ['shipped','В доставке','shipped'],['awaiting_return','Ждут возврата','awaiting_return'],
  ['closed','Закрытые','delivered,returned,cancelled'],['all','Все','']];
function wmsOrders(box){
  const f=WMS_ORD_FILTERS.find(x=>x[0]===wmsOrdFilter)||WMS_ORD_FILTERS[0];
  const c=wmsData('orders:'+wmsWh+':'+f[0],()=>wmsCall('wms_list',{p_kind:'orders',p_status:f[2]||null,p_limit:300}));
  const chips=`<div class="wh2-qf">${WMS_ORD_FILTERS.map(x=>`<button data-wmsof="${x[0]}" class="${x[0]===f[0]?'active':''}">${esc(x[1])}</button>`).join('')}</div>`;
  if(!c.data){box.innerHTML=chips+wmsWait(c,'Складские заказы');}
  else{
    const rows=(c.data||[]).filter(o=>o.warehouse_id===wmsWh);
    box.innerHTML=chips+`<div class="panel">${wmsHeadBar('Складские заказы',rows.length,'wmsNewOrder','＋ Заказ',wmsCan('create'))}
      <div class="table-scroll"><table class="resp-table"><thead><tr><th>Заказ</th><th>Партнёр</th><th>Позиций</th><th>Штук</th><th>Создан</th><th>Статус</th></tr></thead><tbody>
      ${rows.map(o=>`<tr data-wmsord="${esc(o.id)}" style="cursor:pointer"><td data-label="Заказ"><strong>${esc(o.code)}</strong>${o.inbound_id?' <span class="ket-badge" style="font-size:11px">KET</span>':''}</td><td data-label="Партнёр">${esc(o.partner||'разные')}</td><td data-label="Позиций">${o.lines}</td><td data-label="Штук">${o.units}</td><td data-label="Создан">${esc(wmsWhen(o.created_at))}</td><td data-label="Статус">${wmsBadge(o.stock_status)}</td></tr>`).join('')
        ||'<tr><td colspan="6"><div class="empty"><div class="big">Заказов нет</div>Заказ KET встаёт сюда при сборке. Свой заказ создаётся кнопкой «＋ Заказ».</div></td></tr>'}
      </tbody></table></div></div>`;
  }
  box.querySelectorAll('[data-wmsof]').forEach(b=>b.onclick=()=>{wmsOrdFilter=b.dataset.wmsof;renderCash();});
  if($('wmsNewOrder'))$('wmsNewOrder').onclick=()=>wmsOrderForm();
  box.querySelectorAll('[data-wmsord]').forEach(tr=>tr.onclick=()=>wmsOrderModal(tr.dataset.wmsord));
}
function wmsOrderForm(){
  const key=wmsKey();
  wmsForm('Складской заказ · «'+wmsWhName(wmsWh)+'»',`
    <div class="form-grid">
      <div class="field"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>${wmsPartnerSel('wo_partner','')}</div>
      <div class="field"><label>Номер заказа</label><input id="wo_code" placeholder="пусто — присвоится СЗ-…"></div>
      <div class="field full"><label>Комментарий</label><input id="wo_comment" placeholder="необязательно"></div>
      <div class="field full"><label>Товары</label><div id="wo_lines"></div>
        <span class="hint">После сохранения товар сразу резервируется. Если его не хватает — заказ останется со статусом «Не хватает товара», остаток не изменится.</span></div>
    </div>`,root=>{
    const lines=wmsLines(root.querySelector('#wo_lines'),[['qty','Количество','1']],{partner:()=>val('wo_partner')});
    $('wo_partner').onchange=()=>lines.reset();
    return async()=>{
      const partner=val('wo_partner');
      if(!partner){toast('Выберите партнёра');return false;}
      const items=lines.read();if(!items)return false;
      if(items.some(i=>i.qty<=0)){toast('Количество должно быть больше нуля');return false;}
      const made=await wmsCall('wms_save_order',{p:{client_key:key,code:val('wo_code').trim()||null,partner_id:partner,warehouse_id:wmsWh,
        comment:val('wo_comment').trim()||null,lines:items.map(i=>({product_id:i.product_id,qty:i.qty}))}});
      const res=await wmsCall('wms_reserve',{p_order:made.id});
      toast(res.status==='short'?'Заказ '+made.code+' создан, но товара не хватает':'Заказ '+made.code+' создан, товар зарезервирован',3500);
      return true;
    };
  },'Создать и зарезервировать');
}
async function wmsOrderModal(id){
  let o;
  try{o=await wmsCall('wms_order_card',{p_id:id});}catch(e){toast(e.message);return;}
  const st=o.stock_status,edit=wmsCan('edit');
  const out=l=>(l.qty_shipped||0)-(l.qty_delivered||0)-(l.qty_awaiting||0)-(l.qty_good||0)-(l.qty_defect||0)-(l.qty_check||0);
  const anyOut=(o.lines||[]).some(l=>out(l)>0);
  const short=(o.shortage||[]);
  const btn=(k,label,cls)=>`<button class="btn ${cls||'ghost'}" data-wmsact="${k}">${esc(label)}</button>`;
  const acts=[];
  if(edit){
    if(st==='new'||st==='short')acts.push(btn('reserve','Зарезервировать','primary'));
    if(st==='reserved'||st==='picking')acts.push(btn('pick','Собрать','primary'));
    if(st==='picked')acts.push(btn('ship','Передать в доставку','primary'),btn('unpick','Разукомплектовать'));
    if(st==='new'||st==='short'||st==='reserved')acts.push(btn('release','Отменить заказ'));
  }
  const body=`
    <div class="wms-doc-head">
      <div><span>Статус</span><b>${wmsBadge(st)}</b></div><div><span>Партнёр</span><b>${esc(o.partner||'разные')}</b></div>
      <div><span>Склад</span><b>${esc(o.warehouse)}</b></div><div><span>Создан</span><b>${esc(wmsWhen(o.created_at))}</b></div>
      ${o.shipped_at?`<div><span>Передан в доставку</span><b>${esc(wmsWhen(o.shipped_at))}</b></div>`:''}
      ${o.comment?`<div><span>Комментарий</span><b>${esc(o.comment)}</b></div>`:''}
    </div>
    ${st==='short'&&short.length?`<div class="wh2-banner warn" style="margin-bottom:12px"><div class="wh2-banner-ic">⚠️</div><div><b>Не хватает товара</b><span>${short.map(m=>{const p=wmsProd(m.product_id);return esc((p?p.name:'товар')+': нужно '+m.need+', доступно '+m.have);}).join(' · ')}</span></div></div>`:''}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Товар</th><th>Заказано</th><th>Доступно</th><th>Резерв</th><th>Собрано</th><th>В доставке</th><th>Выкуплено</th><th>Ждёт возврата</th><th>Возвращено</th>${edit&&anyOut?'<th>Выкуп</th><th>Отказ</th>':''}</tr></thead><tbody>
    ${(o.lines||[]).map(l=>`<tr data-pid="${esc(l.product_id)}"><td data-label="Товар"><strong>${esc(l.name)}</strong>${l.sku?`<div class="wh-cat">арт. ${esc(l.sku)}</div>`:''}</td>
      <td data-label="Заказано">${l.qty_ordered}</td><td data-label="Доступно">${l.available}</td><td data-label="Резерв">${l.qty_reserved}</td><td data-label="Собрано">${l.qty_picked}</td>
      <td data-label="В доставке">${out(l)}</td><td data-label="Выкуплено">${l.qty_delivered}</td><td data-label="Ждёт возврата">${l.qty_awaiting}</td>
      <td data-label="Возвращено">${(l.qty_good||0)+(l.qty_defect||0)+(l.qty_check||0)}${l.qty_defect?` <span class="wh-cat">брак ${l.qty_defect}</span>`:''}</td>
      ${edit&&anyOut?`<td data-label="Выкуп"><input type="number" min="0" max="${out(l)}" class="wms-qty" data-sold value="${out(l)}" ${out(l)?'':'disabled'}></td><td data-label="Отказ"><input type="number" min="0" max="${out(l)}" class="wms-qty" data-refused value="0" ${out(l)?'':'disabled'}></td>`:''}</tr>`).join('')}
    </tbody></table></div>
    ${edit&&anyOut?`<div class="wms-actbar"><button class="btn primary" data-wmsact="deliver">Провести выкуп и отказ</button><span class="hint">По умолчанию всё, что в доставке, считается выкупленным. Отказ переводит товар в «ждёт возврата» — принять его можно во вкладке «Возвраты».</span></div>`:''}
    ${acts.length?`<div class="wms-actbar">${acts.join('')}</div>`:''}`;
  const ov=showInfo('Заказ '+o.code,body,{wide:true});
  const closeAll=()=>{if(ov)ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();};
  ov.querySelectorAll('[data-wmsact]').forEach(b=>b.onclick=async()=>{
    const k=b.dataset.wmsact;
    if(k==='release'&&!confirm('Отменить заказ '+o.code+'? Резерв вернётся в доступный остаток.'))return;
    if(k==='unpick'&&!confirm('Разукомплектовать заказ '+o.code+'? Товар вернётся в доступный остаток, заказ будет отменён.'))return;
    ov.querySelectorAll('[data-wmsact]').forEach(x=>x.disabled=true);
    try{
      let res;
      if(k==='reserve')res=await wmsCall('wms_reserve',{p_order:id});
      else if(k==='pick')res=await wmsCall('wms_pick_finish',{p_order:id});
      else if(k==='ship')res=await wmsCall('wms_ship',{p_order:id,p_courier:null});
      else if(k==='unpick')res=await wmsCall('wms_unpick',{p_order:id});
      else if(k==='release')res=await wmsCall('wms_release',{p_order:id});
      else if(k==='deliver'){
        const lines=[...ov.querySelectorAll('tr[data-pid]')].map(tr=>({product_id:tr.dataset.pid,
          sold:wmsNum((tr.querySelector('[data-sold]')||{}).value),refused:wmsNum((tr.querySelector('[data-refused]')||{}).value)})).filter(l=>l.sold+l.refused>0);
        if(!lines.length){toast('Укажите, сколько выкуплено или отказано');ov.querySelectorAll('[data-wmsact]').forEach(x=>x.disabled=false);return;}
        res=await wmsCall('wms_deliver',{p_order:id,p_lines:lines});
      }
      toast(res&&res.status==='short'?'Товара не хватает':'Заказ '+o.code+': '+wmsLabel(res&&res.status).toLowerCase(),3000);
      closeAll();wmsAfter();
      if(res&&res.status==='short')wmsOrderModal(id);
    }catch(e){toast(e.message,4000);ov.querySelectorAll('[data-wmsact]').forEach(x=>x.disabled=false);}
  });
}

/* ==================== СБОРКА ====================
   Сканирование осталось прежним (js/05). Меняется только конец: вместо правки остатка в
   товаре — одно серверное действие. При нехватке товара остаток не двигается вовсе. */
async function wmsFinishAssembly(asm){
  if(!wmsWh){toast('Выберите склад');return false;}
  const btn=$('asmFinish');if(btn){btn.disabled=true;btn.textContent='Проводим…';}
  try{
    let res;
    if(asm.kind==='ket'&&asm.inboundId){
      res=await wmsCall('wms_assemble_inbound',{p_inbound:asm.inboundId,p_warehouse:wmsWh,p_ship:true,p_courier:null});
    }else if(asm.kind==='wms'&&asm.wmsId){
      res={ok:true,id:asm.wmsId,code:asm.code,status:asm.status};
      if(res.status==='new'||res.status==='short'){
        const r=await wmsCall('wms_reserve',{p_order:asm.wmsId});
        if(r.status==='short'){res={ok:false,status:'short',missing:(r.missing||[]).map(m=>Object.assign({name:(wmsProd(m.product_id)||{}).name},m))};}
        else res.status='reserved';
      }
      if(res.ok&&(res.status==='reserved'||res.status==='picking')){await wmsCall('wms_pick_finish',{p_order:asm.wmsId});res.status='picked';}
      if(res.ok&&res.status==='picked'){await wmsCall('wms_ship',{p_order:asm.wmsId,p_courier:null});res.status='shipped';}
    }else{
      const lines={};
      (asm.items||[]).forEach(it=>{if(it.product_id)lines[it.product_id]=(lines[it.product_id]||0)+(it.qty||1);});
      const made=await wmsCall('wms_save_order',{p:{client_key:'asm:'+wmsWh+':'+asm.code,code:asm.code,
        orders_id:(asm.order&&asm.order.id)||null,warehouse_id:wmsWh,
        lines:Object.keys(lines).map(id=>({product_id:id,qty:lines[id]}))}});
      res={ok:true,id:made.id,code:made.code,status:made.status};
      if(res.status==='new'||res.status==='short'){
        const r=await wmsCall('wms_reserve',{p_order:made.id});
        if(r.status==='short'){res={ok:false,status:'short',missing:(r.missing||[]).map(m=>Object.assign({name:(wmsProd(m.product_id)||{}).name},m))};}
        else res.status='reserved';
      }
      if(res.ok&&res.status==='reserved'){await wmsCall('wms_pick_finish',{p_order:made.id});res.status='picked';}
      if(res.ok&&res.status==='picked'){await wmsCall('wms_ship',{p_order:made.id,p_courier:null});res.status='shipped';}
    }
    wmsInvalidate();
    if(!res.ok&&res.status==='short'){
      showInfo('Не хватает товара',`<p>Заказ <b>${esc(asm.code)}</b> не собран, остаток не изменился.</p>
        <ul>${(res.missing||[]).map(m=>`<li><b>${esc(m.name||'товар')}</b>: нужно ${m.need}, доступно ${m.have}</li>`).join('')}</ul>
        <p class="hint">Оформите приход или корректировку и соберите заказ снова.</p>`);
      if(btn){btn.disabled=false;btn.textContent='Собрано, передать в доставку';}
      return false;
    }
    if(asm.kind==='ket'&&asm.inboundId){
      const inb=(S.inbound_orders||[]).find(x=>x.id===asm.inboundId);
      if(inb)Object.assign(inb,{stock_written:true,stock_written_at:new Date().toISOString()});
    }
    if(typeof logAction==='function')logAction('create','wms_orders',{entity_label:'Собран заказ '+asm.code});
    toast('Заказ '+asm.code+' собран и передан в доставку ✅',3000);
    return true;
  }catch(e){
    toast(e.message,4500);
    if(btn){btn.disabled=false;btn.textContent='Собрано, передать в доставку';}
    return false;
  }
}

// Открыть в сборке складской заказ из очереди.
async function wmsAsmOpen(id){
  try{
    const o=await wmsCall('wms_order_card',{p_id:id});
    _asmBind=null;
    _asmOrder={kind:'wms',assemblyType:'',wmsId:o.id,code:o.code,partner:o.partner||'',status:o.stock_status,rcpt:o.comment||'',
      items:(o.lines||[]).map(l=>({product_id:l.product_id,qty:l.qty_ordered,scanned:0,reserved:l.qty_reserved||0}))};
    drawAssembly();
    const f=$('asmOrderInput');if(f)f.focus();
  }catch(e){toast(e.message,4000);}
}

/* ==================== ВОЗВРАТЫ ==================== */
let wmsRetOrder=null;
function wmsReturns(box){
  const c=wmsData('returns:'+wmsWh,async()=>({wait:await wmsCall('wms_list',{p_kind:'orders',p_status:'awaiting_return',p_limit:100}),
    done:await wmsCall('wms_list',{p_kind:'returns',p_status:null,p_limit:30})}));
  const wait=((c.data&&c.data.wait)||[]).filter(o=>o.warehouse_id===wmsWh);
  const done=((c.data&&c.data.done)||[]).filter(r=>r.warehouse_id===wmsWh);
  box.innerHTML=`
    <div class="asm-scan">
      <div class="asm-scan-label">↩️ Приёмка возврата — отсканируйте штрих-код накладной или введите номер заказа</div>
      <div class="asm-scan-row"><input id="wmsRetCode" placeholder="Номер заказа…" autocomplete="off"><button class="btn primary" id="wmsRetOpen">Открыть</button></div>
      <div class="hint">Вернуть на склад можно то, что по этому заказу было передано в доставку и ещё не выкуплено.</div>
    </div>
    <div id="wmsRetBody"></div>
    ${!c.data?wmsWait(c,'Возвраты'):`
    <div class="panel"><div class="panel-head"><h2>Ждут возврата</h2><span class="count">${wait.length}</span></div>
      <div class="table-scroll"><table class="resp-table"><thead><tr><th>Заказ</th><th>Партнёр</th><th>Штук</th><th>Передан в доставку</th></tr></thead><tbody>
      ${wait.map(o=>`<tr data-wmsret="${esc(o.code)}" style="cursor:pointer"><td data-label="Заказ"><strong>${esc(o.code)}</strong></td><td data-label="Партнёр">${esc(o.partner||'разные')}</td><td data-label="Штук">${o.units}</td><td data-label="Передан">${esc(wmsWhen(o.shipped_at))}</td></tr>`).join('')||'<tr><td colspan="4"><div class="empty">Ожидающих возвратов нет</div></td></tr>'}
      </tbody></table></div></div>
    <div class="panel"><div class="panel-head"><h2>Последние возвраты</h2><span class="count">${done.length}</span></div>
      <div class="table-scroll"><table class="resp-table"><thead><tr><th>Номер</th><th>Заказ</th><th>Принят</th><th>Годных</th><th>Брак</th><th>На проверку</th></tr></thead><tbody>
      ${done.map(r=>`<tr data-wmsdoc="${esc(r.id)}" style="cursor:pointer"><td data-label="Номер"><strong>${esc(r.number)}</strong></td><td data-label="Заказ">${esc(r.order_code)}</td><td data-label="Принят">${esc(wmsWhen(r.created_at))}</td><td data-label="Годных">${r.good}</td><td data-label="Брак">${r.defect}</td><td data-label="На проверку">${r.checking}</td></tr>`).join('')||'<tr><td colspan="6"><div class="empty">Возвратов ещё не было</div></td></tr>'}
      </tbody></table></div></div>`}`;
  const open=async code=>{
    code=String(code||'').trim();if(!code)return;
    const body=$('wmsRetBody');
    body.innerHTML='<div class="panel"><div class="empty">Ищем заказ…</div></div>';
    try{wmsRetOrder=await wmsCall('wms_find_order',{p_code:code});}
    catch(e){body.innerHTML=`<div class="panel"><div class="empty">${esc(e.message)}</div></div>`;return;}
    if(!wmsRetOrder){body.innerHTML=`<div class="panel"><div class="empty"><div class="big">Заказ не найден</div>По заказу «${esc(code)}» склад ничего не отгружал — принять возврат не с чего.</div></div>`;return;}
    wmsReturnDraw();
  };
  const inp=$('wmsRetCode');
  if(inp){inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();open(inp.value);}};}
  if($('wmsRetOpen'))$('wmsRetOpen').onclick=()=>open(inp.value);
  box.querySelectorAll('[data-wmsret]').forEach(tr=>tr.onclick=()=>{inp.value=tr.dataset.wmsret;open(tr.dataset.wmsret);});
  box.querySelectorAll('[data-wmsdoc]').forEach(tr=>tr.onclick=()=>wmsDocModal('return',tr.dataset.wmsdoc));
  if(wmsRetOrder)wmsReturnDraw();
  else if(inp)setTimeout(()=>inp.focus(),30);
}
function wmsReturnDraw(){
  const body=$('wmsRetBody'),o=wmsRetOrder;if(!body||!o)return;
  const can=l=>(l.qty_shipped||0)-(l.qty_delivered||0)-(l.qty_good||0)-(l.qty_defect||0)-(l.qty_check||0);
  const ok=o.stock_status==='shipped'||o.stock_status==='awaiting_return';
  const lines=(o.lines||[]).filter(l=>can(l)>0);
  if(!ok||!lines.length){
    body.innerHTML=`<div class="panel"><div class="empty"><div class="big">Заказ ${esc(o.code)}: ${esc(wmsLabel(o.stock_status).toLowerCase())}</div>Возвращать по нему нечего.<div style="margin-top:10px"><button class="btn ghost sm" id="wmsRetClose">Закрыть</button></div></div></div>`;
    $('wmsRetClose').onclick=()=>{wmsRetOrder=null;body.innerHTML='';};
    return;
  }
  body.innerHTML=`<div class="panel"><div class="panel-head"><h2>Возврат заказа ${esc(o.code)}</h2>${wmsBadge(o.stock_status)}<button class="btn ghost sm" id="wmsRetClose" style="margin-left:auto">Отменить</button></div>
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Товар</th><th>Можно вернуть</th><th>Годный</th><th>Брак</th><th>На проверку</th></tr></thead><tbody>
    ${lines.map(l=>`<tr data-pid="${esc(l.product_id)}" data-max="${can(l)}"><td data-label="Товар"><strong>${esc(l.name)}</strong>${l.sku?`<div class="wh-cat">арт. ${esc(l.sku)}</div>`:''}</td><td data-label="Можно вернуть">${can(l)}</td>
      <td data-label="Годный"><input type="number" min="0" class="wms-qty" data-k="good" value="${can(l)}"></td><td data-label="Брак"><input type="number" min="0" class="wms-qty" data-k="defect" value="0"></td><td data-label="На проверку"><input type="number" min="0" class="wms-qty" data-k="check" value="0"></td></tr>`).join('')}
    </tbody></table></div>
    <div class="wms-actbar"><input id="wmsRetComment" placeholder="Комментарий" style="flex:1;min-width:160px"><button class="btn primary" id="wmsRetPost" ${wmsCan('edit')?'':'disabled'}>✅ Принять возврат</button></div></div>`;
  $('wmsRetClose').onclick=()=>{wmsRetOrder=null;body.innerHTML='';};
  // сканер: накладную пикнули — строки заполнены «всё годное», следующий Enter принимает возврат
  setTimeout(()=>{const pb=$('wmsRetPost');if(pb&&!pb.disabled)pb.focus();},50);
  $('wmsRetPost').onclick=async()=>{
    const out=[];
    for(const tr of body.querySelectorAll('tr[data-pid]')){
      const v=k=>wmsNum(tr.querySelector('[data-k="'+k+'"]').value);
      const sum=v('good')+v('defect')+v('check');
      if(sum>+tr.dataset.max){toast('По строке указано больше, чем можно вернуть');return;}
      if(sum>0)out.push({product_id:tr.dataset.pid,good:v('good'),defect:v('defect'),check:v('check')});
    }
    if(!out.length){toast('Укажите количество хотя бы по одной строке');return;}
    const btn=$('wmsRetPost');btn.disabled=true;btn.textContent='Принимаем…';
    try{
      await wmsCall('wms_return_order',{p_order:o.id,p_lines:out,p_comment:val('wmsRetComment').trim()||'приёмка возврата'});
      toast('Возврат по заказу '+o.code+' принят ✅',3000);
      wmsRetOrder=null;wmsAfter();
      setTimeout(()=>{const f=$('wmsRetCode');if(f){f.value='';f.focus();}},300);
    }catch(e){toast(e.message,4500);btn.disabled=false;btn.textContent='✅ Принять возврат';}
  };
}

/* ==================== ДОКУМЕНТЫ ==================== */
const WMS_DOCS=[['adjust','Корректировки'],['inventory','Инвентаризация'],['transfer','Перемещения'],['partner','Возврат партнёру']];
function wmsDocs(box){
  box.innerHTML=`<div class="wh2-qf">${WMS_DOCS.map(d=>`<button data-wmsdsub="${d[0]}" class="${wmsDocSub===d[0]?'active':''}">${esc(d[1])}</button>`).join('')}</div><div id="wmsDocBody"></div>`;
  box.querySelectorAll('[data-wmsdsub]').forEach(b=>b.onclick=()=>{wmsDocSub=b.dataset.wmsdsub;renderCash();});
  const body=$('wmsDocBody');
  ({adjust:wmsAdjust,inventory:wmsInventory,transfer:wmsTransfer,partner:wmsPartnerRet}[wmsDocSub]||wmsAdjust)(body);
}
function wmsReasons(){return wmsData('reasons',()=>wmsCall('wms_list',{p_kind:'reasons',p_status:null,p_limit:100}),600000);}

function wmsAdjust(box){
  const c=wmsData('adjust:'+wmsWh,()=>wmsCall('wms_list',{p_kind:'adjustments',p_status:null,p_limit:100}));
  wmsReasons();
  if(!c.data){box.innerHTML=wmsWait(c,'Корректировки');return;}
  const rows=(c.data||[]).filter(r=>r.warehouse_id===wmsWh);
  box.innerHTML=`<div class="panel">${wmsHeadBar('Корректировки остатка',rows.length,'wmsNewAdj','＋ Корректировка',wmsCan('create'))}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Номер</th><th>Дата</th><th>Партнёр</th><th>Причина</th><th>Категория</th><th>Штук</th><th>Статус</th><th></th></tr></thead><tbody>
    ${rows.map(r=>`<tr data-wmsdoc="${esc(r.id)}" style="cursor:pointer"><td data-label="Номер"><strong>${esc(r.number)}</strong></td><td data-label="Дата">${esc(wmsWhen(r.posted_at||r.created_at))}</td><td data-label="Партнёр">${esc(r.partner||'—')}</td>
      <td data-label="Причина">${esc(r.reason)}</td><td data-label="Категория">${esc(WMS_BUCKET[r.bucket]||r.bucket)}</td><td data-label="Штук" class="${r.direction==='plus'?'wh-op-in':'wh-op-out'}">${r.direction==='plus'?'+':'−'}${r.units}</td><td data-label="Статус">${wmsBadge(r.status)}</td>
      <td data-label="">${r.status==='pending'&&wmsCan('approve')?`<button class="btn sm primary" data-wmsapprove="${esc(r.id)}">Согласовать</button>`:''}</td></tr>`).join('')
      ||'<tr><td colspan="8"><div class="empty">Корректировок ещё не было</div></td></tr>'}
    </tbody></table></div></div>`;
  if($('wmsNewAdj'))$('wmsNewAdj').onclick=()=>wmsAdjustForm();
  box.querySelectorAll('[data-wmsdoc]').forEach(tr=>tr.onclick=e=>{if(e.target.closest('[data-wmsapprove]'))return;wmsDocModal('adjustment',tr.dataset.wmsdoc);});
  box.querySelectorAll('[data-wmsapprove]').forEach(b=>b.onclick=async()=>{
    if(!confirm('Согласовать и провести корректировку?'))return;
    b.disabled=true;
    try{await wmsCall('wms_approve_adjustment',{p_id:b.dataset.wmsapprove});toast('Корректировка проведена');wmsAfter();}
    catch(e){toast(e.message,4000);b.disabled=false;}
  });
}
function wmsAdjustForm(presetProduct,dir){
  const allReasons=(wmsCache.reasons&&wmsCache.reasons.data)||[];
  if(!allReasons.length){toast('Причины ещё загружаются — нажмите ещё раз');wmsReasons();return;}
  const reasons=dir?allReasons.filter(r=>r.direction===dir&&!/^inv_/.test(r.code)):allReasons;
  const pp=presetProduct?wmsProd(presetProduct):null;
  const key=wmsKey();
  wmsForm((dir==='minus'?'Списание':'Корректировка остатка')+' · «'+wmsWhName(wmsWh)+'»',`
    <div class="form-grid">
      <div class="field"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>${wmsPartnerSel('wa_partner',pp?pp.partner_id:'')}</div>
      <div class="field"><label>Причина <span style="color:var(--rust)">*</span></label>
        <select id="wa_reason">${reasons.map(r=>`<option value="${esc(r.id)}">${r.direction==='plus'?'＋':'−'} ${esc(r.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Категория остатка</label><select id="wa_bucket"></select></div>
      <div class="field"><label>Комментарий <span id="wa_cmreq" style="color:var(--rust)"></span></label><input id="wa_comment" placeholder="что случилось"></div>
      <div class="field full"><div id="wa_note" class="hint"></div></div>
      <div class="field full"><label>Товары</label><div id="wa_lines"></div></div>
    </div>`,root=>{
    const lines=wmsLines(root.querySelector('#wa_lines'),[['qty','Количество','']],{partner:()=>val('wa_partner'),rows:pp?[{product_id:pp.id}]:null});
    $('wa_partner').onchange=()=>lines.reset();
    const sync=()=>{
      const r=reasons.find(x=>x.id===val('wa_reason'))||{};
      $('wa_bucket').innerHTML=(r.buckets||['available']).map(b=>`<option value="${b}">${esc(WMS_BUCKET[b]||b)}</option>`).join('');
      $('wa_cmreq').textContent=r.needs_comment?'*':'';
      $('wa_note').textContent=(r.description||'')+(r.needs_approval&&!wmsCan('approve')?' · Эта причина требует согласования: документ уйдёт на проверку.':'');
    };
    $('wa_reason').onchange=sync;sync();
    return async()=>{
      const r=reasons.find(x=>x.id===val('wa_reason'))||{};
      if(!val('wa_partner')){toast('Выберите партнёра');return false;}
      if(r.needs_comment&&!val('wa_comment').trim()){toast('Для этой причины нужен комментарий');return false;}
      const items=lines.read();if(!items)return false;
      if(items.some(i=>i.qty<=0)){toast('Количество должно быть больше нуля');return false;}
      const res=await wmsCall('wms_save_adjustment',{p:{client_key:key,partner_id:val('wa_partner'),warehouse_id:wmsWh,reason_id:r.id,bucket:val('wa_bucket'),
        comment:val('wa_comment').trim()||null,post:true,items:items.map(i=>({product_id:i.product_id,qty:i.qty}))}});
      toast(res.status==='pending'?'Корректировка '+res.number+' ушла на согласование':'Корректировка '+res.number+' проведена',3500);
      return true;
    };
  });
}

function wmsInventory(box){
  const c=wmsData('inv:'+wmsWh,()=>wmsCall('wms_list',{p_kind:'inventories',p_status:null,p_limit:60}));
  if(!c.data){box.innerHTML=wmsWait(c,'Инвентаризация');return;}
  const rows=(c.data||[]).filter(r=>r.warehouse_id===wmsWh);
  box.innerHTML=`<div class="panel">${wmsHeadBar('Инвентаризация',rows.length,'wmsNewInv','＋ Пересчёт',wmsCan('edit'))}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Номер</th><th>Начата</th><th>Партнёр</th><th>Строк</th><th>Статус</th><th></th></tr></thead><tbody>
    ${rows.map(r=>`<tr data-wmsdoc="${esc(r.id)}" data-st="${esc(r.status)}" style="cursor:pointer"><td data-label="Номер"><strong>${esc(r.number)}</strong></td><td data-label="Начата">${esc(wmsWhen(r.started_at))}</td><td data-label="Партнёр">${esc(r.partner||'все')}</td><td data-label="Строк">${r.lines}</td><td data-label="Статус">${wmsBadge(r.status)}</td>
      <td data-label="">${r.status==='counting'&&wmsCan('edit')?`<div class="row-actions"><button class="btn sm ghost" data-wmsinvedit="${esc(r.id)}">Продолжить</button><button class="btn sm ghost" data-wmsinvcancel="${esc(r.id)}">Отменить</button></div>`:''}</td></tr>`).join('')
      ||'<tr><td colspan="6"><div class="empty">Пересчётов ещё не было</div></td></tr>'}
    </tbody></table></div>
    <div class="hint" style="padding:10px 16px">Пока пересчёт не проведён и не отменён, движения по его товарам заблокированы: резерв, сборка и корректировка по ним не пройдут.</div></div>`;
  if($('wmsNewInv'))$('wmsNewInv').onclick=()=>wmsInventoryForm();
  box.querySelectorAll('[data-wmsdoc]').forEach(tr=>tr.onclick=e=>{if(e.target.closest('button'))return;wmsDocModal('inventory',tr.dataset.wmsdoc);});
  box.querySelectorAll('[data-wmsinvedit]').forEach(b=>b.onclick=async()=>{
    try{wmsInventoryForm(await wmsCall('wms_doc',{p_kind:'inventory',p_id:b.dataset.wmsinvedit}));}catch(e){toast(e.message);}
  });
  box.querySelectorAll('[data-wmsinvcancel]').forEach(b=>b.onclick=async()=>{
    if(!confirm('Отменить пересчёт? Остаток не изменится, блокировка с товаров снимется.'))return;
    b.disabled=true;
    try{await wmsCall('wms_cancel_inventory',{p_id:b.dataset.wmsinvcancel});toast('Пересчёт отменён');wmsAfter();}
    catch(e){toast(e.message,4000);b.disabled=false;}
  });
}
function wmsInventoryForm(doc){
  const key=wmsKey();
  let post=true;
  wmsForm((doc?'Пересчёт '+doc.number:'Инвентаризация')+' · «'+wmsWhName(wmsWh)+'»',`
    <div class="form-grid">
      <div class="field"><label>Партнёр склада</label>${doc?`<input value="${esc(doc.partner||'все партнёры')}" disabled>`:wmsPartnerSel('wi_partner','',true)}</div>
      <div class="field"><label>&nbsp;</label><label class="pom-paid"><input type="checkbox" id="wi_blind" ${!doc||doc.blind?'checked':''} ${doc?'disabled':''}> Слепой пересчёт (учётное количество не показывается)</label></div>
      <div class="field full"><label>Что насчитали</label><div id="wi_lines"></div>
        <span class="hint">В «Факт» вносится, сколько годного товара реально лежит. Разницу с учётом система проведёт сама: излишек — плюсом, недостачу — минусом.</span></div>
      <div class="field full"><button type="button" class="btn ghost" id="wi_draft">Сохранить черновик</button> <span class="hint">Черновик блокирует движения по этим товарам до проведения или отмены.</span></div>
    </div>`,root=>{
    const lines=wmsLines(root.querySelector('#wi_lines'),[['actual_qty','Факт','']],
      {partner:()=>doc?(doc.partner_id||''):val('wi_partner'),rows:doc?(doc.items||[]).map(i=>({product_id:i.product_id,actual_qty:i.actual_qty})):null});
    if($('wi_partner'))$('wi_partner').onchange=()=>lines.reset();
    const send=async()=>{
      const items=lines.read();if(!items)return false;
      const res=await wmsCall('wms_save_inventory',{p:{id:doc?doc.id:null,client_key:doc?null:key,warehouse_id:wmsWh,partner_id:doc?doc.partner_id:(val('wi_partner')||null),
        blind:$('wi_blind').checked,post,items:items.map(i=>({product_id:i.product_id,actual_qty:i.actual_qty,bucket:'available'}))}});
      toast(post?'Инвентаризация проведена':'Черновик пересчёта '+(res.number||'')+' сохранён',3000);
      return true;
    };
    $('wi_draft').onclick=async()=>{
      post=false;
      try{if(await send()){document.querySelectorAll('.overlay').forEach(o=>o.remove());if(typeof syncModalOpenClass==='function')syncModalOpenClass();wmsAfter();}}
      catch(e){toast(e.message,4000);}
      finally{post=true;}
    };
    return send;
  },'Провести пересчёт');
}

function wmsTransfer(box){
  const c=wmsData('transfer:'+wmsWh,()=>wmsCall('wms_list',{p_kind:'transfers',p_status:null,p_limit:100}));
  if(!c.data){box.innerHTML=wmsWait(c,'Перемещения');return;}
  const rows=(c.data||[]).filter(r=>r.warehouse_from===wmsWh||r.warehouse_to===wmsWh);
  const others=(S.warehouses||[]).filter(w=>w.id!==wmsWh&&w.active!==false);
  box.innerHTML=`<div class="panel">${wmsHeadBar('Перемещения между складами',rows.length,'wmsNewXfer','＋ Перемещение',wmsCan('create')&&others.length>0)}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Номер</th><th>Откуда</th><th>Куда</th><th>Партнёр</th><th>Штук</th><th>Принято</th><th>Статус</th><th></th></tr></thead><tbody>
    ${rows.map(r=>`<tr data-wmsdoc="${esc(r.id)}" style="cursor:pointer"><td data-label="Номер"><strong>${esc(r.number)}</strong><div class="wh-cat">${esc(wmsWhen(r.sent_at||r.created_at))}</div></td><td data-label="Откуда">${esc(r.from_name)}</td><td data-label="Куда">${esc(r.to_name)}</td><td data-label="Партнёр">${esc(r.partner)}</td><td data-label="Штук">${r.units}</td><td data-label="Принято">${r.received}</td><td data-label="Статус">${wmsBadge(r.status)}</td>
      <td data-label="">${(r.status==='sent'||r.status==='partial')&&r.warehouse_to===wmsWh&&wmsCan('edit')?`<button class="btn sm primary" data-wmsrecv="${esc(r.id)}">Принять</button>`:''}</td></tr>`).join('')
      ||'<tr><td colspan="8"><div class="empty">Перемещений ещё не было</div></td></tr>'}
    </tbody></table></div>${others.length?'':'<div class="hint" style="padding:10px 16px">Перемещать некуда: в системе один склад.</div>'}</div>`;
  if($('wmsNewXfer'))$('wmsNewXfer').onclick=()=>wmsTransferForm(others);
  box.querySelectorAll('[data-wmsdoc]').forEach(tr=>tr.onclick=e=>{if(e.target.closest('button'))return;wmsDocModal('transfer',tr.dataset.wmsdoc);});
  box.querySelectorAll('[data-wmsrecv]').forEach(b=>b.onclick=()=>wmsTransferReceive(b.dataset.wmsrecv));
}
function wmsTransferForm(others,presetProduct){
  const key=wmsKey();
  const pp=presetProduct?wmsProd(presetProduct):null;
  wmsForm('Перемещение со склада «'+wmsWhName(wmsWh)+'»',`
    <div class="form-grid">
      <div class="field"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>${wmsPartnerSel('wt_partner',pp?pp.partner_id:'')}</div>
      <div class="field"><label>Куда <span style="color:var(--rust)">*</span></label><select id="wt_to">${others.map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('')}</select></div>
      <div class="field full"><label>Комментарий</label><input id="wt_comment" placeholder="машина, водитель, номер рейса"></div>
      <div class="field full"><label>Товары</label><div id="wt_lines"></div>
        <span class="hint">После отправки товар числится «в пути» и не входит в остаток ни одного склада, пока склад-получатель его не примет.</span></div>
    </div>`,root=>{
    const lines=wmsLines(root.querySelector('#wt_lines'),[['qty','Количество','']],{partner:()=>val('wt_partner'),rows:pp?[{product_id:pp.id}]:null});
    $('wt_partner').onchange=()=>lines.reset();
    return async()=>{
      if(!val('wt_partner')){toast('Выберите партнёра');return false;}
      const items=lines.read();if(!items)return false;
      if(items.some(i=>i.qty<=0)){toast('Количество должно быть больше нуля');return false;}
      const made=await wmsCall('wms_save_transfer',{p:{client_key:key,partner_id:val('wt_partner'),warehouse_from:wmsWh,warehouse_to:val('wt_to'),
        comment:val('wt_comment').trim()||null,items:items.map(i=>({product_id:i.product_id,qty:i.qty}))}});
      await wmsCall('wms_transfer_send',{p_id:made.id});
      toast('Перемещение '+made.number+' отправлено',3000);
      return true;
    };
  },'Отправить');
}
async function wmsTransferReceive(id){
  let d;
  try{d=await wmsCall('wms_doc',{p_kind:'transfer',p_id:id});}catch(e){toast(e.message);return;}
  const left=(d.items||[]).filter(i=>(i.sent_qty||0)-(i.received_qty||0)>0);
  wmsForm('Приёмка перемещения '+d.number,`
    <div class="wms-doc-head"><div><span>Откуда</span><b>${esc(d.from_name)}</b></div><div><span>Куда</span><b>${esc(d.to_name)}</b></div><div><span>Партнёр</span><b>${esc(d.partner)}</b></div></div>
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Товар</th><th>В пути</th><th>Принимаем</th></tr></thead><tbody>
    ${left.map(i=>`<tr data-pid="${esc(i.product_id)}" data-max="${i.sent_qty-i.received_qty}"><td data-label="Товар"><strong>${esc(i.name)}</strong></td><td data-label="В пути">${i.sent_qty-i.received_qty}</td><td data-label="Принимаем"><input type="number" min="0" class="wms-qty" value="${i.sent_qty-i.received_qty}"></td></tr>`).join('')}
    </tbody></table></div><div class="hint">Если приехало меньше — укажите фактическое количество: остаток останется «в пути».</div>`,root=>async()=>{
    const out=[];
    for(const tr of root.querySelectorAll('tr[data-pid]')){
      const q=wmsNum(tr.querySelector('input').value);
      if(q>+tr.dataset.max){toast('Нельзя принять больше, чем в пути');return false;}
      if(q>0)out.push({product_id:tr.dataset.pid,qty:q});
    }
    if(!out.length){toast('Укажите количество');return false;}
    const res=await wmsCall('wms_transfer_receive',{p_id:id,p_lines:out});
    toast('Перемещение '+d.number+': '+wmsLabel(res.status).toLowerCase(),3000);
    return true;
  },'Принять');
}

function wmsPartnerRet(box){
  const c=wmsData('pret:'+wmsWh,()=>wmsCall('wms_list',{p_kind:'partner_returns',p_status:null,p_limit:100}));
  if(!c.data){box.innerHTML=wmsWait(c,'Возврат партнёру');return;}
  const rows=(c.data||[]).filter(r=>r.warehouse_id===wmsWh);
  box.innerHTML=`<div class="panel">${wmsHeadBar('Возврат товара партнёру',rows.length,'wmsNewPret','＋ Возврат партнёру',wmsCan('edit'))}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Номер</th><th>Дата</th><th>Партнёр</th><th>Категория</th><th>Штук</th><th>Кто принял</th><th>Причина</th></tr></thead><tbody>
    ${rows.map(r=>`<tr data-wmsdoc="${esc(r.id)}" style="cursor:pointer"><td data-label="Номер"><strong>${esc(r.number)}</strong></td><td data-label="Дата">${esc(wmsWhen(r.posted_at||r.created_at))}</td><td data-label="Партнёр">${esc(r.partner)}</td><td data-label="Категория">${esc(WMS_BUCKET[r.bucket]||r.bucket)}</td><td data-label="Штук">${r.units}</td><td data-label="Кто принял">${esc(r.receiver||'—')}</td><td data-label="Причина">${esc(r.reason||'—')}</td></tr>`).join('')
      ||'<tr><td colspan="7"><div class="empty">Возвратов партнёру ещё не было</div></td></tr>'}
    </tbody></table></div></div>`;
  if($('wmsNewPret'))$('wmsNewPret').onclick=()=>wmsPartnerRetForm();
  box.querySelectorAll('[data-wmsdoc]').forEach(tr=>tr.onclick=()=>wmsDocModal('partner_return',tr.dataset.wmsdoc));
}
function wmsPartnerRetForm(){
  const key=wmsKey();
  wmsForm('Возврат товара партнёру · «'+wmsWhName(wmsWh)+'»',`
    <div class="form-grid">
      <div class="field"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>${wmsPartnerSel('wp_partner','')}</div>
      <div class="field"><label>Что отдаём</label><select id="wp_bucket"><option value="available">Годный товар</option><option value="defect">Брак</option><option value="checking">Товар на проверке</option></select></div>
      <div class="field"><label>Кто принял <span style="color:var(--rust)">*</span></label><input id="wp_who" placeholder="ФИО представителя"></div>
      <div class="field"><label>Причина</label><input id="wp_why" placeholder="забирает остаток, расторжение…"></div>
      <div class="field full"><label>Товары</label><div id="wp_lines"></div><span class="hint">Товар списывается с остатка сразу. Зарезервированный и собранный товар отдать нельзя.</span></div>
    </div>`,root=>{
    const lines=wmsLines(root.querySelector('#wp_lines'),[['qty','Количество','']],{partner:()=>val('wp_partner')});
    $('wp_partner').onchange=()=>lines.reset();
    return async()=>{
      if(!val('wp_partner')){toast('Выберите партнёра');return false;}
      if(!val('wp_who').trim()){toast('Укажите, кто принял товар');return false;}
      const items=lines.read();if(!items)return false;
      if(items.some(i=>i.qty<=0)){toast('Количество должно быть больше нуля');return false;}
      const res=await wmsCall('wms_partner_return',{p:{client_key:key,partner_id:val('wp_partner'),warehouse_id:wmsWh,bucket:val('wp_bucket'),
        receiver:val('wp_who').trim(),reason:val('wp_why').trim()||null,items:items.map(i=>({product_id:i.product_id,qty:i.qty}))}});
      toast('Возврат партнёру '+res.number+' проведён',3000);
      return true;
    };
  },'Отдать и списать');
}

/* ==================== ЖУРНАЛ ==================== */
let wmsJ={from:'',to:'',op:'',product:'',productName:'',limit:100};
function wmsJournalArgs(lim){
  return {p_warehouse:wmsWh||null,p_partner:null,p_product:wmsJ.product||null,p_op:wmsJ.op||null,p_from:wmsJ.from||null,p_to:wmsJ.to||null,p_limit:lim,p_offset:0};
}
function wmsJournal(box){
  const k='journal:'+wmsWh+':'+JSON.stringify(wmsJ);
  const c=wmsData(k,()=>wmsCall('wms_journal',wmsJournalArgs(Math.min(wmsJ.limit,200))));
  const rows=(c.data&&c.data.rows)||[];
  box.innerHTML=`<div class="filters">
      <input type="date" id="wj_from" value="${esc(wmsJ.from)}" title="с даты"><input type="date" id="wj_to" value="${esc(wmsJ.to)}" title="по дату">
      <select id="wj_op"><option value="">Все операции</option>${Object.keys(WMS_OP).map(o=>`<option value="${o}" ${wmsJ.op===o?'selected':''}>${esc(WMS_OP[o])}</option>`).join('')}</select>
      <input type="text" id="wj_prod" class="search" placeholder="Товар" value="${esc(wmsJ.productName)}" data-pid="${esc(wmsJ.product)}" autocomplete="off">
      <button class="btn ghost" id="wj_reset">✕ Сброс</button><button class="btn ghost" id="wj_xls">⬇ Excel</button>
    </div>
    ${!c.data?wmsWait(c,'Журнал движений'):`<div class="panel"><div class="panel-head"><h2>Журнал движений</h2><span class="count">${rows.length}</span></div>
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Когда</th><th>Операция</th><th>Товар</th><th>Откуда → куда</th><th>Кол-во</th><th>Было → стало</th><th>Причина / комментарий</th><th>Сотрудник</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td data-label="Когда">${esc(wmsWhen(r.created_at))}</td><td data-label="Операция">${esc(WMS_OP[r.op]||r.op)}</td><td data-label="Товар"><strong>${esc(r.product||'—')}</strong>${r.sku?`<div class="wh-cat">арт. ${esc(r.sku)}</div>`:''}</td>
      <td data-label="Откуда → куда">${esc(WMS_BUCKET[r.from_bucket]||'—')} → ${esc(WMS_BUCKET[r.to_bucket]||'—')}</td><td data-label="Кол-во"><b>${r.qty}</b></td>
      <td data-label="Было → стало">${r.balance_before!=null?r.balance_before:'—'} → ${r.balance_after!=null?r.balance_after:'—'}</td><td data-label="Причина">${esc([r.reason,r.comment].filter(Boolean).join(' · ')||'—')}</td><td data-label="Сотрудник">${esc(r.actor||'—')}</td></tr>`).join('')
      ||'<tr><td colspan="8"><div class="empty">Движений по этим условиям нет</div></td></tr>'}
    </tbody></table></div>
    ${rows.length>=wmsJ.limit&&wmsJ.limit<200?'<div style="padding:12px;text-align:center"><button class="btn ghost" id="wj_more">Показать ещё</button></div>':''}
    ${rows.length>=200?'<div class="hint" style="padding:10px 16px">Показаны последние 200 движений — сузьте период или выберите товар.</div>':''}</div>`}`;
  const set=()=>{wmsJ.from=val('wj_from');wmsJ.to=val('wj_to');wmsJ.op=val('wj_op');wmsJ.limit=100;renderCash();};
  ['wj_from','wj_to','wj_op'].forEach(id=>{if($(id))$(id).onchange=set;});
  if($('wj_prod'))wmsBindPicker($('wj_prod'),()=>S.products||[],p=>{
    if((p&&p.id)===wmsJ.product||(!p&&!wmsJ.product))return;
    if(!p&&$('wj_prod').value.trim())return;                // ещё печатают
    wmsJ.product=p?p.id:'';wmsJ.productName=p?p.name:'';wmsJ.limit=100;renderCash();
  });
  if($('wj_reset'))$('wj_reset').onclick=()=>{wmsJ={from:'',to:'',op:'',product:'',productName:'',limit:100};renderCash();};
  if($('wj_more'))$('wj_more').onclick=()=>{wmsJ.limit=200;renderCash();};
  if($('wj_xls'))$('wj_xls').onclick=()=>wmsExport('Журнал склада',rows.map(r=>({'Когда':wmsWhen(r.created_at),'Операция':WMS_OP[r.op]||r.op,'Товар':r.product,'Артикул':r.sku||'',
    'Откуда':WMS_BUCKET[r.from_bucket]||'','Куда':WMS_BUCKET[r.to_bucket]||'','Количество':r.qty,'Было':r.balance_before,'Стало':r.balance_after,'Причина':r.reason||'','Комментарий':r.comment||'','Сотрудник':r.actor||''})));
}
function wmsExport(name,rows){
  if(!rows.length){toast('Нечего выгружать');return;}
  const file=name+' '+(typeof localToday==='function'?localToday():'')+'.xlsx';
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё загружается — нажмите ещё раз');return;}
  const ws=XLSX.utils.json_to_sheet(rows),wb=XLSX.utils.book_new();
  if(typeof xlsxAutoCols==='function'){try{ws['!cols']=xlsxAutoCols(ws);}catch(e){}}
  XLSX.utils.book_append_sheet(wb,ws,'Лист1');
  XLSX.writeFile(wb,file);
}

/* ==================== ОТЧЁТЫ ==================== */
let wmsRep={from:'',to:''};
function wmsReports(box){
  if(!wmsRep.from){const t=typeof localToday==='function'?localToday():new Date().toISOString().slice(0,10);wmsRep={from:t.slice(0,8)+'01',to:t};}
  const c=wmsData('turn:'+wmsWh+':'+wmsRep.from+':'+wmsRep.to,()=>wmsCall('wms_turnover',{p_from:wmsRep.from,p_to:wmsRep.to,p_warehouse:wmsWh||null,p_partner:null}),60000);
  const rows=c.data||[];
  const sum=k=>rows.reduce((s,r)=>s+(+r[k]||0),0);
  box.innerHTML=`<div class="filters"><input type="date" id="wrp_from" value="${esc(wmsRep.from)}"><input type="date" id="wrp_to" value="${esc(wmsRep.to)}">
      <button class="btn ghost" id="wrp_xls">⬇ Excel</button><button class="btn ghost" id="wrp_check">🧮 Сверить регистр</button></div>
    <div id="wrp_checkBox"></div>
    ${!c.data?wmsWait(c,'Оборотная ведомость'):`<div class="panel"><div class="panel-head"><h2>Оборотная ведомость</h2><span class="count">${rows.length}</span></div>
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Товар</th><th>Партнёр</th><th>На начало</th><th>Приход</th><th>Возврат</th><th>Коррект. +</th><th>Отгрузка</th><th>Коррект. −</th><th>Ушло на склад</th><th>Пришло со склада</th><th>Партнёру</th><th>На конец</th></tr></thead><tbody>
    ${rows.map(r=>`<tr><td data-label="Товар"><strong>${esc(r.name)}</strong>${r.sku?`<div class="wh-cat">арт. ${esc(r.sku)}</div>`:''}</td><td data-label="Партнёр">${esc(r.partner||'—')}</td><td data-label="На начало">${r.opening}</td><td data-label="Приход">${r.receipts||''}</td><td data-label="Возврат">${r.returns||''}</td><td data-label="Коррект. +">${r.adjust_plus||''}</td><td data-label="Отгрузка">${r.shipments||''}</td><td data-label="Коррект. −">${r.adjust_minus||''}</td><td data-label="Ушло">${r.transfer_out||''}</td><td data-label="Пришло">${r.transfer_in||''}</td><td data-label="Партнёру">${r.partner_returns||''}</td><td data-label="На конец"><b>${r.closing}</b></td></tr>`).join('')
      ||'<tr><td colspan="12"><div class="empty">Движений за период нет</div></td></tr>'}
    ${rows.length?`<tr style="font-weight:700"><td>Итого</td><td></td><td>${sum('opening')}</td><td>${sum('receipts')}</td><td>${sum('returns')}</td><td>${sum('adjust_plus')}</td><td>${sum('shipments')}</td><td>${sum('adjust_minus')}</td><td>${sum('transfer_out')}</td><td>${sum('transfer_in')}</td><td>${sum('partner_returns')}</td><td>${sum('closing')}</td></tr>`:''}
    </tbody></table></div>
    <div class="hint" style="padding:10px 16px">Остаток — физически на складе: доступно, резерв, собрано, проверка и брак. Товар в доставке и в пути между складами в него не входит.</div></div>`}`;
  const set=()=>{wmsRep.from=val('wrp_from')||wmsRep.from;wmsRep.to=val('wrp_to')||wmsRep.to;renderCash();};
  if($('wrp_from'))$('wrp_from').onchange=set;
  if($('wrp_to'))$('wrp_to').onchange=set;
  if($('wrp_xls'))$('wrp_xls').onclick=()=>wmsExport('Оборотная ведомость',rows.map(r=>({'Товар':r.name,'Артикул':r.sku||'','Партнёр':r.partner||'','На начало':r.opening,'Приход':r.receipts,'Возврат':r.returns,'Корректировка +':r.adjust_plus,
    'Отгрузка':r.shipments,'Корректировка −':r.adjust_minus,'Ушло на склад':r.transfer_out,'Пришло со склада':r.transfer_in,'Возврат партнёру':r.partner_returns,'На конец':r.closing})));
  if($('wrp_check'))$('wrp_check').onclick=async()=>{
    const b=$('wrp_check'),out=$('wrp_checkBox');b.disabled=true;
    try{
      const r=await wmsCall('wms_reconcile',{});
      out.innerHTML=r.ok?'<div class="wh2-banner ok" style="margin-bottom:12px"><div class="wh2-banner-ic">✅</div><div><b>Регистр сошёлся</b><span>Остатки равны сумме всех движений.</span></div></div>'
        :`<div class="wh2-banner warn" style="margin-bottom:12px"><div class="wh2-banner-ic">⚠️</div><div><b>Расхождений: ${(r.problems||[]).length}</b><span>${(r.problems||[]).slice(0,10).map(p=>esc(((wmsProd(p.product_id)||{}).name||'товар')+' · '+(WMS_BUCKET[p.bucket]||p.bucket)+': в остатках '+p.balance+', по журналу '+p.ledger)).join(' · ')}</span></div></div>`;
    }catch(e){out.innerHTML=`<div class="hint">${esc(e.message)}</div>`;}
    finally{b.disabled=false;}
  };
}

/* ==================== НАСТРОЙКИ ==================== */
/* Набранное в калькуляторе веса живёт здесь: раздел перерисовывается (wmsRepaint), и без этого
   поля очищались бы под руками. */
let wmsCalcVals={l:'',w:'',h:''};
function wmsSettings(box){
  const c=wmsData('settings',async()=>({wh:await wmsCall('wms_list',{p_kind:'warehouses',p_status:null,p_limit:100}),
    set:await wmsCall('wms_list',{p_kind:'settings',p_status:null,p_limit:1}),reasons:await wmsCall('wms_list',{p_kind:'reasons',p_status:'all',p_limit:100})}),60000);
  if(!c.data){box.innerHTML=wmsWait(c,'Настройки склада');return;}
  const wh=c.data.wh||[],st=c.data.set||{},rs=c.data.reasons||[];
  const canEdit=wmsCan('edit'),canSet=wmsCan('approve');
  box.innerHTML=`
    <div class="panel">${wmsHeadBar('Склады',wh.length,'wmsNewWh','＋ Склад',canEdit)}
      <div class="table-scroll"><table class="resp-table"><thead><tr><th>Название</th><th>Код</th><th>Город</th><th>Адрес</th><th>Телефон</th><th>Работает</th><th></th></tr></thead><tbody>
      ${wh.map(w=>`<tr><td data-label="Название"><strong>${esc(w.name||'—')}</strong></td><td data-label="Код">${esc(w.code||'—')}</td><td data-label="Город">${esc(w.city||'—')}</td><td data-label="Адрес">${esc(w.address||'—')}</td><td data-label="Телефон">${esc(w.phone||'—')}</td><td data-label="Работает">${w.active===false?'нет':'да'}</td>
        <td data-label="">${canEdit?`<button class="btn sm ghost" data-wmswh="${esc(w.id)}">Изменить</button>`:''}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="hint" style="padding:10px 16px">Те же склады выбираются в «Отправках межгород». Склад, отмеченный «не работает», пропадает из выбора в «Складе», история по нему остаётся.</div></div>
    <div class="panel"><div class="hint" style="padding:12px 16px">Партнёры склада (магазины, чьи товары лежат на складе) с 02.12.2026 ведутся на странице <b>«Партнёры» → «Fullfilment»</b>: там их добавляют, меняют и удаляют.
      ${typeof canMod==='function'&&canMod('partners')?'<button class="btn sm" id="wmsGoPartners" style="margin-left:8px">Открыть</button>':''}</div></div>
    <div class="panel"><div class="panel-head"><h2>Пороги</h2></div>
      <div class="form-grid" style="padding:14px 16px">
        <div class="field"><label>Малый остаток, шт</label><input type="number" min="0" id="ws_low" value="${esc(st.low_stock)}" ${canSet?'':'disabled'}></div>
        <div class="field"><label>Ждать возврат, дней</label><input type="number" min="0" id="ws_ret" value="${esc(st.return_due_days)}" ${canSet?'':'disabled'}></div>
        ${canSet?'<div class="field"><label>&nbsp;</label><button class="btn primary" id="ws_save">Сохранить</button></div>':''}
      </div></div>
    <div class="panel"><div class="panel-head"><h2>Калькулятор веса</h2></div>
      <div class="form-grid" style="padding:14px 16px">
        <div class="field"><label>Длина, см</label><input id="wc_l" inputmode="decimal" value="${esc(wmsCalcVals.l)}"></div>
        <div class="field"><label>Ширина, см</label><input id="wc_w" inputmode="decimal" value="${esc(wmsCalcVals.w)}"></div>
        <div class="field"><label>Высота, см</label><input id="wc_h" inputmode="decimal" value="${esc(wmsCalcVals.h)}"></div>
        <div class="field"><label>Значение, гр</label><div class="vw-res" id="wc_res">—</div></div>
      </div>
      <div class="hint" style="padding:0 16px 14px">Габаритный вес: длина × ширина × высота ÷ 5 — это граммы (то же, что ÷ 5000 в килограммах). Пример: 6 × 6 × 2 = 14 г. Так же считается «Габаритный вес» в карточке товара.</div></div>
    <div class="panel"><div class="panel-head"><h2>Причины корректировок</h2><span class="count">${rs.length}</span></div>
      <div class="table-scroll"><table class="resp-table"><thead><tr><th>Причина</th><th>Направление</th><th>Категории</th><th>Комментарий</th><th>Согласование</th></tr></thead><tbody>
      ${rs.map(r=>`<tr><td data-label="Причина"><strong>${esc(r.name)}</strong><div class="wh-cat">${esc(r.description||'')}</div></td><td data-label="Направление">${r.direction==='plus'?'плюс':'минус'}</td><td data-label="Категории">${esc((r.buckets||[]).map(b=>WMS_BUCKET[b]||b).join(', '))}</td><td data-label="Комментарий">${r.needs_comment?'обязателен':'—'}</td><td data-label="Согласование">${r.needs_approval?'нужно':'—'}</td></tr>`).join('')}
      </tbody></table></div></div>`;
  const whForm=w=>{
    w=w||{};
    showModal(w.id?'Склад «'+w.name+'»':'Новый склад',`<div class="form-grid">
      <div class="field"><label>Название <span style="color:var(--rust)">*</span></label><input id="wh_name" value="${esc(w.name||'')}"></div>
      <div class="field"><label>Код</label><input id="wh_code" value="${esc(w.code||'')}" placeholder="AST"></div>
      <div class="field"><label>Город</label><input id="wh_city" value="${esc(w.city||'')}"></div>
      <div class="field"><label>Телефон</label><input id="wh_phone" value="${esc(w.phone||'')}" inputmode="tel"></div>
      <div class="field full"><label>Адрес</label><input id="wh_addr" value="${esc(w.address||'')}"></div>
      <div class="field full"><label class="pom-paid"><input type="checkbox" id="wh_active" ${w.active===false?'':'checked'}> Склад работает</label></div></div>`,async()=>{
      if(!val('wh_name').trim()){toast('Введите название');return false;}
      try{
        await wmsCall('wms_upsert_warehouse',{p:{id:w.id||null,name:val('wh_name').trim(),code:val('wh_code').trim(),city:val('wh_city').trim(),address:val('wh_addr').trim(),phone:val('wh_phone').trim(),active:$('wh_active').checked}});
        const fresh=await dbList('warehouses',{order:'name'}).catch(()=>null);if(fresh&&fresh.length)S.warehouses=fresh;
        toast('Склад сохранён');wmsAfter();return true;
      }catch(e){toast(e.message,4000);return false;}
    });
  };
  if($('wmsGoPartners'))$('wmsGoPartners').onclick=()=>{partnersTab='cpa';S.tab='partners';render();if(typeof buildNav==='function')buildNav({skipTabFix:true});};
  // калькулятор веса: считает на каждый ввод, страницу не перерисовывает
  const calcPaint=()=>{const r=$('wc_res');if(!r)return;
    const g=volWeightGrams(wmsCalcVals.l,wmsCalcVals.w,wmsCalcVals.h);
    r.textContent=g==null?'—':(fmtNum(g)+(g>=1000?' · '+String(g/1000).replace('.',',')+' кг':''));};
  ['l','w','h'].forEach(k=>{const el=$('wc_'+k);if(el)el.oninput=()=>{wmsCalcVals[k]=el.value;calcPaint();};});
  calcPaint();
  if($('wmsNewWh'))$('wmsNewWh').onclick=()=>whForm();
  box.querySelectorAll('[data-wmswh]').forEach(b=>b.onclick=()=>whForm(wh.find(w=>w.id===b.dataset.wmswh)));
  if($('ws_save'))$('ws_save').onclick=async()=>{
    try{await wmsCall('wms_save_settings',{p:{low_stock:wmsNum(val('ws_low')),return_due_days:wmsNum(val('ws_ret'))}});toast('Пороги сохранены');wmsAfter();}
    catch(e){toast(e.message,4000);}
  };
}

/* ПАРТНЁРЫ СКЛАДА — магазины, чьи товары лежат на складе (таблица warehouse_partners). До
   30.11.2026 список жил вкладкой на странице «Партнёры»; владелец попросил перенести его в
   «Склад» → «Настройки». Права теперь по модулю «Склад»: создание, редактирование, удаление. */
/* ПАРТНЁРЫ CPA ТРАФИКА С 02.12.2026 ЖИВУТ НА СТРАНИЦЕ «ПАРТНЁРЫ» → «CPA трафик» (просьба
   владельца: «где они спрятаны, где их удалять и добавлять — не нашёл»). Это тот же список
   warehouse_partners — магазины, чьи товары лежат на складе: по товару в составе определяется
   партнёр заказа в «CPA трафике». В «Склад» → «Настройки» осталась только ссылка сюда.
   Права: модуль «Склад» (как было) ИЛИ права страницы «Партнёры» (dirCan, js/12). */
function whPartnerCan(act){
  return wmsCan(act)||(S.tab==='partners'&&typeof dirCan==='function'&&dirCan(act));
}
// где сейчас показан список — там и перерисовываем
function whPartnersRerender(){
  if(S.tab==='partners'&&typeof renderPartnersPage==='function')renderPartnersPage();
  else if(S.tab==='cash')renderCash();
}
function wmsPartnersPanel(){
  // скрытые (не работают с нами) — внизу отдельной строкой «Скрытые: …», без строк в таблице (14.12.2026)
  const hid=(S.warehouse_partners||[]).filter(p=>p.archived);
  const arr=[...(S.warehouse_partners||[])].filter(p=>!p.archived).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  const goods={};(S.products||[]).forEach(p=>{if(p.partner_id)goods[p.partner_id]=(goods[p.partner_id]||0)+1;});
  const canEd=whPartnerCan('edit'),canDel=whPartnerCan('delete');
  return `<div class="panel">${wmsHeadBar('Партнёры CPA трафика',arr.length,'wmsNewPartner','＋ Партнёр',whPartnerCan('create'))}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Название</th>${whPartnerStaffReady()?'<th>Номер у KET</th>':''}${whPartnerSalesReady()?'<th>Привлекатель</th>':''}${whPartnerTariffReady()?'<th>Тариф курьер / почта</th>':''}${whPartnerPctReady()?'<th>Процент</th>':''}<th>Контакт</th><th>Телефон</th><th>Комментарий</th><th>Товаров</th><th></th></tr></thead><tbody>
    ${arr.length?arr.map(p=>`<tr>
      <td data-label="Название"><strong>${esc(p.name||'—')}</strong></td>
      ${whPartnerStaffReady()?`<td data-label="Номер у KET">${esc(p.ket_staff_ids||'—')}</td>`:''}
      ${whPartnerSalesReady()?`<td data-label="Привлекатель">${esc(((S.sales||[]).find(m=>m.id===p.sales_id)||{}).fio||'—')}</td>`:''}
      ${whPartnerTariffReady()?`<td data-label="Тариф курьер / почта">${p.tariff_courier!=null?p.tariff_courier:'—'} / ${p.tariff_post!=null?p.tariff_post:'—'}</td>`:''}
      ${whPartnerPctReady()?`<td data-label="Процент">${p.tariff_pct!=null?esc(String(p.tariff_pct))+' %':'—'}</td>`:''}
      <td data-label="Контакт">${esc(p.contact||'—')}</td>
      <td data-label="Телефон">${p.phone?(typeof phoneLink==='function'?phoneLink(p.phone):esc(p.phone)):'—'}</td>
      <td data-label="Комментарий">${esc(p.comment||'—')}</td>
      <td data-label="Товаров">${goods[p.id]||0}</td>
      <td data-label="" class="cell-actions">${canEd||canDel?`<div class="row-actions">
        ${canEd?`<button class="btn sm ghost" data-whpe="${esc(p.id)}">Изменить</button>`:''}
        ${canDel?`<button class="btn sm danger" data-whpd="${esc(p.id)}" title="Удалить">✕</button>`:''}
      </div>`:''}</td>
    </tr>`).join(''):`<tr><td colspan="12"><div class="empty"><div class="big">Партнёров CPA трафика нет</div>Добавьте магазины, чьи товары хранятся на складе.</div></td></tr>`}
    </tbody></table></div>
    ${hid.length?`<div class="hint" style="padding:10px 16px 0">Скрыты (с нами не работают, остатки из «Мани» не переносятся): ${hid.map(p=>esc(p.name||'—')).join(', ')}. Их заказы в истории остаются.</div>`:''}
    <div class="hint" style="padding:10px 16px">Это магазины, чьи товары лежат на складе. Партнёр выбирается в карточке товара и в приходе на склад; по товару в составе заказа определяется партнёр заказа в «CPA трафике» (колонка и фильтр «Партнёр»). Список отдельный от партнёров доставки и Барахолки. Партнёра, у которого есть товары, удалить нельзя — сначала переведите товары на другого.</div></div>`;
}
function wmsPartnersBind(box){
  if($('wmsNewPartner'))$('wmsNewPartner').onclick=()=>whPartnerModal();
  box.querySelectorAll('[data-whpe]').forEach(b=>b.onclick=()=>whPartnerModal(b.dataset.whpe));
  box.querySelectorAll('[data-whpd]').forEach(b=>b.onclick=async()=>{
    const p=(S.warehouse_partners||[]).find(x=>x.id===b.dataset.whpd);
    const n=(S.products||[]).filter(x=>x.partner_id===b.dataset.whpd).length;
    if(n){toast(`У партнёра ${n} ${wmsPl(n,'товар','товара','товаров')} — сначала переведите их на другого партнёра или удалите`,5000);return;}
    if(!confirm(`Удалить «${(p&&p.name)||'партнёра'}»?`))return;
    if(await dbDelete('warehouse_partners',b.dataset.whpd)){
      S.warehouse_partners=(S.warehouse_partners||[]).filter(x=>x.id!==b.dataset.whpd);
      toast('Удалено');whPartnersRerender();
    }
  });
}
// колонка warehouse_partners.ket_staff_ids (db/119) — есть ли она в загруженных партнёрах
function whPartnerSalesReady(){return (S.warehouse_partners||[]).some(x=>x&&('sales_id' in x));}
function whPartnerTariffReady(){return (S.warehouse_partners||[]).some(x=>x&&('tariff_courier' in x));}
function whPartnerPctReady(){return (S.warehouse_partners||[]).some(x=>x&&('tariff_pct' in x));}
function whPartnerCertReady(){return (S.warehouse_partners||[]).some(x=>x&&('cert_url' in x));}
function whPartnerStaffReady(){return (S.warehouse_partners||[]).some(x=>x&&('ket_staff_ids' in x));}
function whPartnerModal(id){
  const p=id?(S.warehouse_partners||[]).find(x=>x.id===id):null;const d=p||{};
  const body=`<div class="form-grid">
    <div class="field full"><label>Название <span style="color:var(--rust)">*</span></label><input id="whp_name" value="${esc(d.name||'')}" placeholder="Напр. Бутик Viterro"></div>
    <div class="field"><label>Контактное лицо</label><input id="whp_contact" value="${esc(d.contact||'')}"></div>
    <div class="field"><label>Телефон</label><input id="whp_phone" value="${esc(d.phone||'')}" inputmode="tel"></div>
    <div class="field full"><label>Комментарий</label><input id="whp_comment" value="${esc(d.comment||'')}"></div>
    ${whPartnerSalesReady()?`<div class="field full"><label>Менеджер по продажам (привлекатель)</label><select id="whp_sales"><option value="">— нет —</option>${(S.sales||[]).map(m=>`<option value="${esc(m.id)}" ${d.sales_id===m.id?'selected':''}>${esc(m.fio||'')}</option>`).join('')}</select><span class="hint">По нему в ЗП привлекателя считается «К/С · объём» — заказы этого партнёра в «CPA трафике».</span></div>`:''}
    ${whPartnerTariffReady()?`<div class="field"><label>Тариф · курьерская, ₸ за заказ</label><input id="whp_tc" inputmode="decimal" value="${d.tariff_courier!=null?esc(String(d.tariff_courier)):''}"></div>
    <div class="field"><label>Тариф · почтовая, ₸ за заказ</label><input id="whp_tp" inputmode="decimal" value="${d.tariff_post!=null?esc(String(d.tariff_post)):''}"><span class="hint">Сколько партнёр платит нам за заказ. По нему «Прибыль» считает сумму заказов CPA.</span></div>`:''}
    ${whPartnerPctReady()?`<div class="field"><label>Тариф · процент с оплаченных заказов, %</label><input id="whp_pct" inputmode="decimal" value="${d.tariff_pct!=null?esc(String(d.tariff_pct)):''}" placeholder="напр. 7"><span class="hint">Процент от суммы оплаченных заказов партнёра. Пока только хранится — в расчёты «Прибыли» не входит.</span></div>`:''}
    ${whPartnerCertReady()?`<div class="field full"><label>Ссылка на сертификат</label><input id="whp_cert" value="${esc(d.cert_url||'')}" inputmode="url" placeholder="https://…"><span class="hint">Печатается QR-кодом «Сертификат тут» на курьерской накладной заказов этого партнёра. Пусто — блока на накладной нет.</span></div>`:''}
    ${whPartnerStaffReady()?`<div class="field full"><label>Номер партнёра у KET</label><input id="whp_staff" value="${esc(d.ket_staff_ids||'')}" inputmode="numeric" placeholder="напр. 99906877"><span class="hint">Номер, под которым партнёр шлёт заказы в «CPA трафик» (staff_id). Если номеров несколько — через запятую. По паре «номер + тех название» заказу подбирается товар: одно и то же название у разных партнёров — разные товары. Пусто — товары партнёра подбираются только по названию.</span></div>`:''}
    ${id&&isAdmin()?`<div class="field full"><label>Приём заказов по API (прямая интеграция)</label><div id="whp_api_box" class="hint">Загружаем…</div></div>
    <div class="field full"><label>Кабинет партнёра — вход директора (видит всё и сам заводит своих сотрудников)</label><div id="whp_cab_box" class="hint">Загружаем…</div></div>`:''}
  </div>`;
  showModal(id?'Изменить партнёра CPA трафика':'Новый партнёр CPA трафика',body,async()=>{
    const name=val('whp_name').trim();if(!name){toast('Введите название');return false;}
    const payload={name,contact:val('whp_contact').trim()||null,phone:val('whp_phone').trim()||null,comment:val('whp_comment').trim()||null};
    if(whPartnerTariffReady()&&$('whp_tc')){
      const num=v=>{v=String(v||'').replace(/\s/g,'').replace(',','.');if(v==='')return null;const n=Number(v);return isFinite(n)&&n>=0?n:NaN;};
      const tc=num(val('whp_tc')),tp=num(val('whp_tp'));
      if(Number.isNaN(tc)||Number.isNaN(tp)){toast('Тариф — число в тенге');return false;}
      payload.tariff_courier=tc;payload.tariff_post=tp;
    }
    if(whPartnerPctReady()&&$('whp_pct')){
      const v=String(val('whp_pct')||'').replace(/\s/g,'').replace('%','').replace(',','.');
      const n=v===''?null:Number(v);
      if(n!==null&&!(isFinite(n)&&n>=0&&n<=100)){toast('Процент — число от 0 до 100');return false;}
      payload.tariff_pct=n;
    }
    if(whPartnerSalesReady()&&$('whp_sales'))payload.sales_id=val('whp_sales')||null;
    if(whPartnerCertReady()&&$('whp_cert')){
      const cu=val('whp_cert').trim();
      if(cu&&!/^https?:\/\/\S+$/i.test(cu)){toast('Ссылка на сертификат должна начинаться с http:// или https://');return false;}
      payload.cert_url=cu||null;
    }
    if(whPartnerStaffReady()&&$('whp_staff')){
      // только цифры, через запятую; номер, уже записанный у другого партнёра, не принимаем:
      // по нему заказы привязывались бы к товарам сразу двух партнёров, то есть ни к чьим
      const nums=[...new Set(val('whp_staff').split(/[^0-9]+/).filter(Boolean))];
      const clash=(S.warehouse_partners||[]).find(x=>x.id!==id&&String(x.ket_staff_ids||'').split(/[^0-9]+/).some(n=>n&&nums.includes(n)));
      if(clash){toast('Этот номер уже записан у партнёра «'+(clash.name||'')+'»',5000);return false;}
      payload.ket_staff_ids=nums.join(', ')||null;
    }
    let saved;
    if(id){saved=await dbUpdate('warehouse_partners',id,payload);if(saved){const i=S.warehouse_partners.findIndex(x=>x.id===id);if(i>=0)Object.assign(S.warehouse_partners[i],saved);}}
    else{saved=await dbInsert('warehouse_partners',payload);if(saved){if(!S.warehouse_partners)S.warehouse_partners=[];S.warehouse_partners.unshift(saved);}}
    if(!saved){toast('Не удалось сохранить');return false;}
    // логин и пароль кабинета, вписанные в карточке, сохраняет и нижняя «Сохранить»: иначе человек жмёт её,
    // видит «Изменено» и уверен, что вход создан (так и вышло 08.12.2026 — партнёру ушёл пароль, которого не было в базе)
    if(id&&isAdmin()&&$('whp_cab_login')){
      const cab=await whPartnerCabSave(id);
      if(cab===false){whPartnersRerender();return false;}
    }
    toast(id?'Изменено':'Добавлено');whPartnersRerender();return true;
  });
  if(id&&isAdmin()){whPartnerApiLoad(id);whPartnerCabLoad(id);}
}

/* ==================== КАБИНЕТ ПАРТНЁРА (Fullfilment, db/159, 08.12.2026) ====================
   ПАРТНЁРУ НЕЛЬЗЯ ЗАВОДИТЬ АККАУНТ В «СОТРУДНИКАХ»: любой такой вход читает и может менять заказы и товары
   ВСЕХ партнёров (правила таблиц inbound_orders и products открыты вошедшим). У партнёра свой вход —
   страница partner.html: логин и пароль проверяет функция fp-cabinet, она же отдаёт только его заказы и товары,
   только на просмотр. Здесь администратор задаёт логин и пароль; пароль в базе лежит хешем, посмотреть его нельзя. */
let whpCabInfo=null;   // что база знает о входе партнёра открытой карточки: {id, d}
async function whPartnerCabLoad(id){
  const box=$('whp_cab_box');if(!box)return;
  let d=null,err='';
  try{const r=await sb.rpc('fp_user_info',{p_partner:id});if(r.error)throw r.error;d=r.data;}
  catch(e){err=(typeof dbErrText==='function'?dbErrText(e):'')||String((e&&e.message)||e);}
  if(!$('whp_cab_box'))return;
  if(err){box.innerHTML='Не удалось прочитать: '+esc(err);return;}
  whpCabInfo={id,d};
  const dt=v=>v?esc(fmtDateTime(v)):'—';
  const url=location.origin+'/partner.html';
  let head;
  if(!d)head='Входа нет — партнёр в кабинет зайти не может.';
  else if(d.active)head=`<b style="color:#1F7A3A">Вход директора включён</b> · логин «${esc(d.login||'')}» · последний вход: ${dt(d.last_login_at)}${d.locked?' · <b style="color:var(--rust)">временно заблокирован за неверные пароли</b>':''}${d.staff?` · сотрудников партнёра: ${d.staff_active} из ${d.staff}`:''}`;
  else head=`<b style="color:var(--rust)">Вход отключён</b> · логин «${esc(d.login||'')}»`;
  box.innerHTML=head+`<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:8px">
      <input id="whp_cab_login" placeholder="логин (латиница, цифры)" autocapitalize="none" autocomplete="off" spellcheck="false" value="${esc(d&&d.login||'')}">
      <input id="whp_cab_pass" placeholder="${d?'новый пароль (пусто — прежний)':'пароль, от 8 знаков'}" autocomplete="new-password">
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button type="button" class="btn sm" id="whp_cab_save">${d?'Сохранить вход':'Создать вход'}</button>
      <button type="button" class="btn sm ghost" id="whp_cab_gen">Придумать пароль</button>
      ${d&&d.active?'<button type="button" class="btn sm ghost" id="whp_cab_off">Отключить вход</button>':''}
      <a class="btn sm ghost" href="partner.html" target="_blank" rel="noopener" style="text-decoration:none">Открыть кабинет</a>
    </div>
    <div style="margin-top:6px">Адрес для партнёра: <b>${esc(url)}</b>. Директор видит только свои заказы, товары и деньги и во вкладке «Сотрудники» сам заводит логины сотрудникам, отмечая разделы (заказы, товары, деньги). «Отключить вход» закрывает кабинет всем сотрудникам партнёра. Пароль не хранится в открытом виде — передайте его партнёру сразу; забыл — задайте новый.</div>`;
  $('whp_cab_gen').onclick=()=>{
    // без похожих знаков (0/O, 1/l/I): пароль диктуют и переписывают руками
    const abc='abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const b=new Uint8Array(12);crypto.getRandomValues(b);
    $('whp_cab_pass').value=Array.from(b).map(x=>abc[x%abc.length]).join('');
  };
  $('whp_cab_save').onclick=()=>whPartnerCabSave(id,true);
  if($('whp_cab_off'))$('whp_cab_off').onclick=async()=>{
    if(!confirm('Отключить кабинет партнёра? Войти не сможет ни директор, ни его сотрудники; открытые входы закроются сразу.'))return;
    const r=await sb.rpc('fp_user_off',{p_partner:id});
    if(r.error){toast('Не удалось: '+((typeof dbErrText==='function'&&dbErrText(r.error))||r.error.message),5000);return;}
    toast('Вход отключён');whPartnerCabLoad(id);
  };
}
// Сохранить вход. Зовут кнопка блока (explicit) и нижняя «Сохранить» карточки.
// Ответ: 'none' — в полях ничего нового, true — сохранено, false — не сохранено (причина показана).
async function whPartnerCabSave(id,explicit){
  if(!$('whp_cab_login'))return 'none';
  const d=whpCabInfo&&whpCabInfo.id===id?whpCabInfo.d:null;
  const login=val('whp_cab_login').trim().toLowerCase(),pass=val('whp_cab_pass');
  if(!explicit&&!pass&&login===String(d&&d.login||''))return 'none';
  if(!explicit&&!d&&!login&&!pass)return 'none';
  if(!/^[a-z0-9._@+-]{3,40}$/.test(login)){toast('Кабинет партнёра: логин — от 3 знаков, латинские буквы, цифры, точка, дефис',6000);return false;}
  if(!d&&!pass){toast('Кабинет партнёра: впишите пароль (от 8 знаков) или нажмите «Придумать пароль»',6000);return false;}
  if(pass&&pass.length<8){toast('Кабинет партнёра: пароль — не короче 8 знаков',5000);return false;}
  const btn=$('whp_cab_save');if(btn)btn.disabled=true;
  const r=await sb.rpc('fp_user_set',{p_partner:id,p_login:login,p_password:pass||''});
  if(btn)btn.disabled=false;
  if(r.error){toast('Вход в кабинет не сохранён: '+((typeof dbErrText==='function'&&dbErrText(r.error))||r.error.message),7000);return false;}
  if(pass)whPartnerCabShow(id,login,pass);else toast('Вход в кабинет сохранён');
  whPartnerCabLoad(id);
  return true;
}
// логин и пароль показываются ОДИН раз, сразу после сохранения — чтобы скопировать и передать партнёру
function whPartnerCabShow(id,login,pass){
  const p=(S.warehouse_partners||[]).find(x=>x.id===id)||{};
  const url=location.origin+'/partner.html';
  const text='Кабинет партнёра Jyldam Logistics\n'+url+'\nЛогин: '+login+'\nПароль: '+pass;
  const body=`<div style="line-height:1.55">
    <p><b>Пароль показан один раз.</b> Передайте партнёру «${esc(p.name||'')}» сейчас: в CRM он не хранится, посмотреть его потом нельзя — только задать новый.</p>
    <div class="field full"><label>Что отправить партнёру</label><textarea id="whp_cab_text" readonly rows="4" style="font-family:monospace;width:100%">${esc(text)}</textarea></div>
    <div style="margin-top:8px"><button type="button" class="btn sm" id="whp_cab_copy">Скопировать</button></div>
  </div>`;
  showInfo('Вход в кабинет партнёра',body,{wide:true});
  if($('whp_cab_copy'))$('whp_cab_copy').onclick=()=>{if(typeof copyText==='function')copyText(text);else{$('whp_cab_text').select();document.execCommand('copy');toast('Скопировано');}};
}

/* ==================== КЛЮЧ API ПАРТНЁРА (Fullfilment, db/158, 08.12.2026) ====================
   Партнёр склада шлёт заказы сам (функция receive-order) и забирает статусы (get-orders).
   КЛЮЧ РОЖДАЕТСЯ ЗДЕСЬ, В БРАУЗЕРЕ АДМИНИСТРАТОРА, И В БАЗУ НЕ УХОДИТ — туда идёт только его sha256.
   Поэтому показать ключ второй раз нельзя: потеряли — перевыпускают, прежний сразу перестаёт работать. */
const WHP_API_BASE='https://tdexhspesodslwgbxojw.supabase.co/functions/v1';
async function whPartnerApiLoad(id){
  const box=$('whp_api_box');if(!box)return;
  let d=null,err='';
  try{const r=await sb.rpc('inb_api_key_info',{p_partner:id});if(r.error)throw r.error;d=r.data;}
  catch(e){err=(typeof dbErrText==='function'?dbErrText(e):'')||String((e&&e.message)||e);}
  if(!$('whp_api_box'))return;
  if(err){box.innerHTML='Не удалось прочитать: '+esc(err);return;}
  const dt=v=>v?esc(fmtDateTime(v)):'—';
  let head;
  if(!d)head='Ключ не выдавался — заказы по API этот партнёр слать не может.';
  else if(d.active)head=`<b style="color:#1F7A3A">Ключ выдан</b> · начинается на «${esc(d.hint||'')}…» · ${dt(d.issued_at)}${d.issued_by?' · '+esc(d.issued_by):''}<br>Заказов по ключу: <b>${Number(d.orders)||0}</b>${d.last_order_at?' · последний '+dt(d.last_order_at):''}`;
  else head=`<b style="color:var(--rust)">Ключ отключён</b> — заказы по нему не принимаются. Пришло заказов: ${Number(d.orders)||0}`;
  box.innerHTML=head+`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
    <button type="button" class="btn sm" id="whp_api_new">${d?'Перевыпустить ключ':'Выдать ключ'}</button>
    ${d&&d.active?'<button type="button" class="btn sm ghost" id="whp_api_off">Отключить</button>':''}
    <a class="btn sm ghost" href="api-docs.html" target="_blank" rel="noopener" style="text-decoration:none">Документация для партнёра</a></div>`;
  $('whp_api_new').onclick=()=>whPartnerApiIssue(id,!!d);
  if($('whp_api_off'))$('whp_api_off').onclick=async()=>{
    if(!confirm('Отключить ключ? Заказы от партнёра перестанут приниматься, статусы по ключу он тоже не получит.'))return;
    const r=await sb.rpc('inb_api_key_off',{p_partner:id});
    if(r.error){toast('Не удалось: '+(dbErrText(r.error)||r.error.message),5000);return;}
    toast('Ключ отключён');whPartnerApiLoad(id);
  };
}
async function whPartnerApiIssue(id,again){
  const p=(S.warehouse_partners||[]).find(x=>x.id===id)||{};
  if(again&&!confirm('Перевыпустить ключ партнёра «'+(p.name||'')+'»?\n\nПрежний ключ перестанет работать сразу — партнёру нужно будет вписать новый.'))return;
  if(!(window.crypto&&crypto.subtle)){toast('Браузер не умеет выпускать ключ — откройте CRM по https',6000);return;}
  const bytes=new Uint8Array(24);crypto.getRandomValues(bytes);
  const key=Array.from(bytes).map(b=>b.toString(16).padStart(2,'0')).join('');
  const hb=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key));
  const hash=Array.from(new Uint8Array(hb)).map(b=>b.toString(16).padStart(2,'0')).join('');
  const r=await sb.rpc('inb_api_key_set',{p_partner:id,p_hash:hash,p_hint:key.slice(0,4)});
  if(r.error){toast('Ключ не выдан: '+(dbErrText(r.error)||r.error.message),6000);return;}
  if(r.data&&r.data.staff_no&&!String(p.ket_staff_ids||'').trim())p.ket_staff_ids=String(r.data.staff_no);
  whPartnerApiShow(p.name||'',key);
}
// ключ показывается ОДИН раз; тут же можно проверить, что сервер его принимает
function whPartnerApiShow(name,key){
  const body=`<div style="line-height:1.55">
    <p><b>Ключ показан один раз.</b> Скопируйте его и передайте партнёру сейчас: в CRM он не хранится, второй раз посмотреть его нельзя — только перевыпустить.</p>
    <div class="field full"><label>Ключ партнёра «${esc(name)}»</label>
      <div style="display:flex;gap:8px;align-items:center"><input id="whp_api_key" readonly value="${esc(key)}" style="font-family:monospace;flex:1;min-width:0"><button type="button" class="btn sm" id="whp_api_copy">Скопировать</button></div></div>
    <p style="margin-top:10px">Что передать партнёру вместе с ключом:</p>
    <p>— страница с описанием: <a href="api-docs.html" target="_blank" rel="noopener">${esc(location.origin)}/api-docs.html</a><br>
    — отправка заказа: <code>${WHP_API_BASE}/receive-order</code><br>
    — статусы заказов: <code>${WHP_API_BASE}/get-orders</code><br>
    — тех. названия его товаров — те, что вписаны в карточках товаров этого партнёра на складе.</p>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px"><button type="button" class="btn sm ghost" id="whp_api_test">Проверить ключ</button><span class="hint" id="whp_api_res"></span></div>
  </div>`;
  showInfo('Ключ API выдан',body,{wide:true});
  if($('whp_api_copy'))$('whp_api_copy').onclick=()=>{if(typeof copyText==='function')copyText(key);else{$('whp_api_key').select();document.execCommand('copy');toast('Скопировано');}};
  if($('whp_api_test'))$('whp_api_test').onclick=async()=>{
    const out=$('whp_api_res');out.textContent='Проверяем…';
    try{
      const res=await fetch(WHP_API_BASE+'/get-orders?limit=1',{headers:{'X-Api-Token':key}});
      const j=await res.json().catch(()=>null);
      const ok=j&&j.result&&j.result.success==='TRUE';
      out.textContent=ok?'Ключ работает: сервер его принял, заказов по нему — '+(Number(j.result.total)||0):'Сервер ключ не принял: '+((j&&j.result&&j.result.message)||('ответ '+res.status));
      out.style.color=ok?'#1F7A3A':'var(--rust)';
    }catch(e){out.textContent='Нет связи с сервером: '+((e&&e.message)||e);out.style.color='var(--rust)';}
  };
}

/* ==================== КАРТОЧКА ТОВАРА: остатки и движения ==================== */
async function wmsFillProductPanel(productId,tab,closePanel){
  if(tab==='info'){
    const box=$('pp_wms');if(!box)return;
    try{
      const rows=await wmsCall('wms_product_stock',{p_product:productId});
      if(!$('pp_wms'))return;
      box.innerHTML=`<div class="table-scroll"><table class="resp-table wh-prod-city-tbl"><thead><tr><th>Склад</th><th>Доступно</th><th>Резерв</th><th>Собрано</th><th>Брак</th><th>Проверка</th><th>В доставке</th><th>Ждёт возврата</th></tr></thead><tbody>
        ${(rows||[]).map(r=>`<tr><td data-label="Склад">${esc(r.warehouse)}</td><td data-label="Доступно"><b>${r.a}</b></td><td data-label="Резерв">${r.r}</td><td data-label="Собрано">${r.p}</td><td data-label="Брак">${r.d}</td><td data-label="Проверка">${r.c}</td><td data-label="В доставке">${r.t}</td><td data-label="Ждёт возврата">${r.w}</td></tr>`).join('')||'<tr><td colspan="8">Складов нет</td></tr>'}
        </tbody></table></div>
        <div class="wms-actbar">${wmsCan('edit')?'<button type="button" class="btn sm ghost" id="pp_receipt">＋ Приход</button><button type="button" class="btn sm ghost" id="pp_adjust">Корректировка</button>':''}
          <span class="hint">Остаток меняется только складским документом.</span></div>`;
      if($('pp_receipt'))$('pp_receipt').onclick=()=>{if(closePanel)closePanel();wmsReceiptForm(productId);};
      if($('pp_adjust'))$('pp_adjust').onclick=()=>{if(closePanel)closePanel();wmsReasons();setTimeout(()=>wmsAdjustForm(productId),wmsCache.reasons&&wmsCache.reasons.data?0:900);};
    }catch(e){if($('pp_wms'))box.innerHTML=`<div class="hint">${esc(e.message)}</div>`;}
    return;
  }
  const box=$('pp_wmsmoves');if(!box)return;
  try{
    const d=await wmsCall('wms_journal',{p_warehouse:null,p_partner:null,p_product:productId,p_op:null,p_from:null,p_to:null,p_limit:60,p_offset:0});
    if(!$('pp_wmsmoves'))return;
    const rows=(d&&d.rows)||[];
    box.innerHTML=rows.length?`<div class="table-scroll"><table class="resp-table"><thead><tr><th>Когда</th><th>Операция</th><th>Склад</th><th>Откуда → куда</th><th>Кол-во</th><th>Было → стало</th><th>Сотрудник</th></tr></thead><tbody>
      ${rows.map(r=>`<tr><td data-label="Когда">${esc(wmsWhen(r.created_at))}</td><td data-label="Операция">${esc(WMS_OP[r.op]||r.op)}</td><td data-label="Склад">${esc(r.warehouse||'—')}</td><td data-label="Откуда → куда">${esc(WMS_BUCKET[r.from_bucket]||'—')} → ${esc(WMS_BUCKET[r.to_bucket]||'—')}</td><td data-label="Кол-во"><b>${r.qty}</b></td><td data-label="Было → стало">${r.balance_before!=null?r.balance_before:'—'} → ${r.balance_after!=null?r.balance_after:'—'}</td><td data-label="Сотрудник">${esc(r.actor||'—')}</td></tr>`).join('')}
      </tbody></table></div>`:'<div class="empty">Движений по этому товару ещё нет</div>';
  }catch(e){if($('pp_wmsmoves'))box.innerHTML=`<div class="hint">${esc(e.message)}</div>`;}
}
