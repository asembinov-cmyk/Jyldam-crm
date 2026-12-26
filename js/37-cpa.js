/* CPA ТРАФИК: ДЕЙСТВИЯ НАД ОТМЕЧЕННЫМИ ЗАКАЗАМИ И КАРТОЧКА С ПРАВКОЙ (02.12.2026).
   Просьба владельца: «в СРА трафике нужны фильтры такие же, как у заказов: исключить
   партнёров, „Действие" с рассылкой, дата доставки, внутренний ID, массовое присвоение ИП,
   редактирование пришедшего заказа, статусы и товары внутри карточки».

   Грид, загрузка и серверные фильтры остались в js/15-ket-vhodyashchie.js; здесь — то, что
   работает с ОТМЕЧЕННЫМИ заказами, и карточка. Колонки базы — db/89.

   ГЛАВНОЕ ПРО ПРАВКУ: отправитель (KET) присылает один и тот же заказ много раз, при каждой
   смене статуса, и раньше перезаписывал строку целиком. Поэтому карточка пишет, ЧТО ИМЕННО
   правили руками, в inbound_orders.edited_fields, а functions/receive-order эти поля при
   обновлении не трогает. Меняете список полей здесь — поменяйте KEEP_EDITED в функции. */
const INB_KEEP_FIELDS=['client','phone','address','city','index','price','total_price','kz_code','date_delivery','comment'];
const INB_SEL_COLS='id,code,external_id,source,client,phone,address,city,index,price,total_price,date_delivery,kz_code,post_ip_id,sender_ip,order_status_id,created_at,pay_date,comment,logist_admin,logistics_operator,delivery_kind,ket_delivery,phone2,sent_to_city_at,district_id,courier_status_id,check_status_id,control_status_id,courier_no,partner_ext_id,post_status,post_status_at,carry_days,packed_at,sid:raw->>staff_id';
/* Карточка заказа открывается ЦЕЛИКОМ (25.12.2026). Короткий список INB_SEL_COLS — для рассылок: в нём нет
   «Статуса отправки», «Статуса посылки», списка правок и отметки склада. Карточка из звонка обзвона и журнала
   звонков читалась по нему и показывала оба статуса пустыми; оператор заполнял их заново и затирал «Оплачен». */
const INB_CARD_COLS='*,sid:raw->>staff_id';
function inbCanEdit(){return isAdmin()||can('ket_orders','edit');}
function inbCanDelete(){return isAdmin()||can('ket_orders','delete');}
// галочки нужны и тому, кто рассылает или присваивает ИП, а не только тому, кто удаляет
function inbCanSelect(){return inbCanEdit()||inbCanDelete();}
function inbIpName(o){
  if(o&&o.post_ip_id){const x=(S.post_ips||[]).find(p=>p.id===o.post_ip_id);if(x)return x.name||'';}
  return (o&&o.sender_ip)||'';
}
// дата доставки приходит строкой «ГГГГ-ММ-ДД ЧЧ:ММ:СС»; день — первые десять знаков
// «0000-00-00» отправитель присылает вместо пустой даты — считаем её пустой (в гриде это тире, а не «00.00.0000»)
function inbDeliveryDay(o){const v=String((o&&o.date_delivery)||'').trim();return (/^\d{4}-\d{2}-\d{2}/.test(v)&&!/^0000/.test(v))?v.slice(0,10):'';}
// «03.12.2026» или «03.12» из фильтра по колонке → кусок строки базы («2026-12-03», «-12-03»)
function inbDateLike(v){
  const m=/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/.exec(String(v||'').trim());
  if(!m)return String(v||'').trim();
  const d=m[1].padStart(2,'0'),mo=m[2].padStart(2,'0');
  return m[3]?`${m[3]}-${mo}-${d}`:`-${mo}-${d}`;
}

/* ОТМЕЧЕННЫЕ ЗАКАЗЫ. В быстром режиме в памяти лежит одна страница, а галочки живут между
   страницами — недостающие строки дочитываем из базы по id. Колонки названы поимённо:
   в `raw` лежит весь запрос отправителя, тянуть его ради рассылки незачем. */
async function inbSelectedRows(){
  const ids=[...inbSelected];
  const mem=new Map((S.inbound_orders||[]).map(o=>[o.id,o]));
  const out=ids.map(id=>mem.get(id)).filter(Boolean);
  const miss=ids.filter(id=>!mem.has(id));
  for(let i=0;i<miss.length;i+=200){
    const {data,error}=await sb.from('inbound_orders').select(INB_SEL_COLS).in('id',miss.slice(i,i+200));
    if(error)throw error;
    (data||[]).forEach(o=>out.push(o));
  }
  return out;
}

/* «ВЫБРАТЬ ВСЕ» ПО ВСЕМ СТРАНИЦАМ (05.12.2026). Галочка в шапке таблицы в быстром режиме видела только
   страницу. Теперь номера всех заказов по текущему отбору читаются из базы тем же фильтром, что список
   (inboundApplyServerFilters), кусками по тысяче. Больше INB_SELALL_MAX не отмечаем: массовые действия
   идут запросами по двести заказов, и сто тысяч отмеченных — это сотни запросов подряд. */
const INB_SELALL_MAX=20000;
let _inbSelAllBusy=false;
async function inbSelectAllPages(total){
  if(_inbSelAllBusy)return false;
  _inbSelAllBusy=true;
  const gen=_inbLoadGen,want=Math.min(+total||0,INB_SELALL_MAX);
  toast(`Отмечаем все заказы по отбору: ${want.toLocaleString('ru-RU')}…`,15000);
  try{
    const parts=[];
    for(let a=0;a<want;a+=1000)parts.push([a,Math.min(a+999,want-1)]);
    const ids=[];
    for(let i=0;i<parts.length;i+=6){
      const rs=await Promise.all(parts.slice(i,i+6).map(([a,b])=>inboundApplyServerFilters(
        inbOrderQ(sb.from('inbound_orders').select(inbSelSorted('id'))).range(a,b))));
      for(const r of rs){if(r.error)throw r.error;(r.data||[]).forEach(o=>ids.push(o.id));}
    }
    if(gen!==_inbLoadGen){toast('Фильтр изменился — отметьте заново');return false;}   // пока читали, отбор сменили
    ids.forEach(id=>inbSelected.add(id));
    inbSelectAll=true;
    toast(total>INB_SELALL_MAX
      ?`Отмечены первые ${ids.length.toLocaleString('ru-RU')} из ${(+total).toLocaleString('ru-RU')} — больше за раз не отмечаем, сузьте фильтр`
      :`Отмечено заказов на всех страницах: ${ids.length.toLocaleString('ru-RU')}`,total>INB_SELALL_MAX?8000:3500);
    return true;
  }catch(e){
    console.error('inbSelectAllPages',e);
    toast('Не удалось отметить все заказы: '+(typeof dbErrText==='function'?dbErrText(e):((e&&e.message)||e))+'. Отмечена только эта страница.',7000);
    (S.inbound_orders||[]).forEach(o=>inbSelected.add(o.id));
    return false;
  }finally{_inbSelAllBusy=false;}
}
/* Отмеченные заказы ЦЕЛИКОМ — для выгрузки в Excel и печати: им нужны все поля заказа, а не короткий
   список INB_SEL_COLS. Недостающие (с других страниц) читаются по двести, по четыре запроса разом;
   порядок — как в списке, свежие сверху. */
async function inbSelectedRowsFull(){
  const ids=[...inbSelected];
  const mem=new Map((S.inbound_orders||[]).map(o=>[o.id,o]));
  const out=ids.map(id=>mem.get(id)).filter(Boolean);
  const miss=ids.filter(id=>!mem.has(id));
  if(miss.length>400)toast(`Читаем отмеченные заказы: ${ids.length.toLocaleString('ru-RU')}…`,20000);
  const packs=[];
  for(let i=0;i<miss.length;i+=200)packs.push(miss.slice(i,i+200));
  for(let i=0;i<packs.length;i+=4){
    const rs=await Promise.all(packs.slice(i,i+4).map(p=>sb.from('inbound_orders').select('*').in('id',p)));
    for(const r of rs){if(r.error)throw r.error;(r.data||[]).forEach(o=>{delete o.raw;out.push(o);});}
  }
  out.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))||String(b.id).localeCompare(String(a.id)));
  return out;
}

/* ---------- «Исключить партнёров» и «Действие» ---------- */
/* ВЫГРУЗКА В EXCEL, НАКЛАДНЫЕ И БЛАНКИ — ТОЖЕ В ЭТОМ МЕНЮ (просьба владельца 02.12.2026; раньше
   три кнопки стояли в шапке раздела). Поэтому меню «Действие» теперь есть у ВСЕХ, кому открыт раздел:
   выгрузка и печать прав на правку не требуют. Они работают по отмеченным заказам, а без отметок —
   по всему отобранному списку (inboundActionList в js/15); остальные пункты — только по отмеченным
   и только тому, у кого есть право. Обработчики трёх пунктов привязаны по id в js/15. */
function inbActHtml(){
  const sel=inbCanSelect();
  const wa=(inbCanEdit()&&typeof WA_BUTTONS!=='undefined')
    ?WA_BUTTONS.filter(b=>typeof waBtnKind!=='function'||waBtnKind(b[0])!=='partner'):[];
  return `${sel?'<button type="button" class="filters-btn" id="inbExclPartners" title="Снять галочки с заказов выбранных партнёров">⊘ Исключить партнёров</button>':''}
    <span class="act-wrap"><button type="button" class="filters-btn" id="inbActBtn" title="Выгрузка, печать и действия с отмеченными заказами">⚙︎ Действие ▾</button>
      <span class="act-menu" id="inbActMenu" style="display:none">
        <button type="button" class="act-item" id="inbExportXlsx">⬇ Выгрузить Excel</button>
        <button type="button" class="act-item" id="inbActNobuy" title="Заказы со статусом курьера из набора «Невыкуп курьера»: отмеченные галочками, а без отметок — все по текущим фильтрам. С товаром, без телефона клиента">📄 Реестр невыкупленных заказов</button>
        ${typeof inbCourierRegistry==='function'?'<button type="button" class="act-item" id="inbCourierReg" title="Один архив-папка по курьерским заказам: накладные QP Express, реестр заказов и реестр товара. Отмеченные галочками, а без отметок — все по текущим фильтрам">🚚 Выгрузка реестра курьерской доставки</button>':''}
        ${typeof inbPackListDownload==='function'?'<button type="button" class="act-item" id="inbActPack" title="Один файл Excel: партнёр, товар и количество по всем отмеченным заказам, а без отметок — по всем заказам текущего фильтра">📦 Упаковочный лист</button>':''}
        <span class="act-note">Выгрузка — по отмеченным заказам, а без отметок — по всему списку.</span>
        ${sel?'<button type="button" class="act-item" id="inbActCopyExt" title="Внутренние ID всех отмеченных заказов — в буфер, каждый с новой строки">📋 Скопировать внутренние ID</button>':''}
        ${wa.map(b=>`<button type="button" class="act-item" data-inbwa="${esc(b[0])}">${esc(b[1])}</button>`).join('')}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActTrack">📮 Присвоить трек-номер</button>':''}
        ${inbCanEdit()&&typeof trackClearRun==='function'?'<button type="button" class="act-item" id="inbActTrackClear" title="Стирает трек у отмеченных заказов, чтобы присвоить новый">🧹 Обнулить ШПИ</button>':''}
        ${typeof sumLogCan==='function'&&sumLogCan()?'<button type="button" class="act-item" id="inbActSumLog" title="Только администратор: кто, когда и на сколько менял сумму заказов">📒 Журнал изменений сумм</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActIp">🏷 Присвоить ИП</button>':''}
        ${typeof kpRegOpen==='function'?'<button type="button" class="act-item" id="inbActKpReg">📄 Реестр Казпочты по ИП</button>':''}
        ${(typeof payregPick==='function'&&inbCanEdit())?'<button type="button" class="act-item" id="inbActPayreg" title="Реестр платежей Казпочты (код 5652): по треку ставит «Оплачен», дату оплаты и ИИН покупателя, сверяет суммы">📥 Загрузить реестр платежей</button>':''}
        ${typeof postBreakdownOpen==='function'?'<button type="button" class="act-item" id="inbActPostBr" title="Как в KET: сумма оплаченных почтовых заказов по каждому ИП и партнёру. Отмеченные, а без отметок — все по фильтру">🧾 Расшифровка почты</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActAdmin">👤 Назначить админа логистики</button>':''}
        ${inbCanEdit()&&!inbIsOperLogist()?'<button type="button" class="act-item" id="inbActOper">🧑‍💼 Назначить оператора логистики</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActBulkEdit">🧰 Массовые изменения</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActStatus">🔁 Изменить статус</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActCourier">🚚 Назначить номер курьера</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActDelDate">📅 Изменить дату доставки</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActPay">💰 Проставить дату оплаты</button>':''}
        ${(typeof robotQueueCpa==='function'&&typeof robotCanQueue==='function'&&robotCanQueue())?'<button type="button" class="act-item" id="inbActRobot" title="Поставить отмеченные заказы в очередь робота-обзвона (сценарии Fullfilment)">🤖 Робот-обзвон</button>':''}
        ${(typeof finPostCan==='function'&&finPostCan())?'<button type="button" class="act-item" id="inbActFin" title="Только администратор. Оплаченные заказы — в «Движение денежных средств»: почтовые со статусом отправки «Оплачен» и курьерские со статусом курьера «ОПЛ…». Отмеченные галочками, а без отметок — все по фильтрам">🏦 Провести в «Движение денежных средств»</button>':''}
        ${inbCanDelete()?'<button type="button" class="act-item act-danger" id="inbActDel">🗑 Удалить выделенные</button>':''}
      </span></span>`;
}
/* «СКОПИРОВАТЬ ВНЕШНИЕ ID ПАРТНЁРА» (07.12.2026): внешние ID партнёра всех отмеченных заказов (со всех страниц)
   уходят в буфер, каждый с новой строки — так они вставляются столбцом в Excel и списком в поиск партнёра.
   Заказы без внешнего ID пропускаются. Если заказы пришлось дочитывать из базы, браузер
   (Safari) может не дать положить в буфер без нового нажатия — тогда список показывается окном с кнопкой. */
async function inbClipWrite(t){
  try{await navigator.clipboard.writeText(t);return true;}catch(e){}
  try{const ta=document.createElement('textarea');ta.value=t;ta.setAttribute('readonly','');
    ta.style.cssText='position:fixed;top:0;left:0;opacity:0';document.body.appendChild(ta);ta.select();
    const ok=document.execCommand('copy');ta.remove();return !!ok;}catch(e){return false;}
}
async function inbCopyPartnerExt(){
  // с 07.12.2026 копируется ВНУТРЕННИЙ ID заказа (code), а не внешний ID партнёра — просьба владельца
  if(!inbSelected.size){toast('Отметьте заказы галочками');return;}
  let rows;
  try{rows=await inbSelectedRows();}catch(e){toast('Не удалось прочитать отмеченные заказы: '+dbErrText(e),6000);return;}
  const ids=rows.map(o=>String(o.code==null?'':o.code).trim()).filter(Boolean);
  if(!ids.length){toast('У отмеченных заказов нет внутреннего ID');return;}
  const text=ids.join('\n');
  if(await inbClipWrite(text)){toast(`Скопировано внутренних ID: ${ids.length}`,5000);return;}
  showModal('Внутренние ID заказов',`<div class="hint" style="margin-bottom:8px">Отмечено заказов: ${rows.length}. Браузер не дал скопировать сам — нажмите «Скопировать».</div>
    <textarea id="inbExtCopyTa" readonly style="width:100%;height:260px;font:13px/1.4 ui-monospace,Menlo,monospace">${esc(text)}</textarea>`,
    async()=>{const ok=await inbClipWrite(text);toast(ok?`Скопировано внутренних ID: ${ids.length}`:'Не удалось скопировать — выделите текст и скопируйте вручную',5000);return ok;},
    {saveLabel:'Скопировать',mid:true});
}
// число отмеченных на кнопке: галочки меняются без перерисовки страницы
function inbUpdateActBtn(){
  const a=$('inbActBtn');if(!a)return;
  const n=inbSelected.size;
  a.textContent=n?`⚙ Действие (${n}) ▾`:'⚙ Действие ▾';
  a.classList.toggle('is-armed',!!n);
}
function inbActClose(){const m=$('inbActMenu'),b=$('inbActBtn');if(m)m.style.display='none';if(b)b.classList.remove('active');}
let _inbActDocBound=false;
function inbBindActions(){
  const actBtn=$('inbActBtn'),actMenu=$('inbActMenu');
  if(actBtn&&actMenu){
    actBtn.onclick=e=>{
      e.stopPropagation();
      if(actMenu.style.display==='flex'){inbActClose();return;}
      // меню фиксированное, по координатам кнопки: строка фильтров прокручивается вбок
      actMenuPlace(actBtn,actMenu);actBtn.classList.add('active');   // js/01: не выходит за края окна
    };
    // слушатели на документ — ОДИН раз: грид перерисовывается постоянно, они бы копились
    if(!_inbActDocBound){
      _inbActDocBound=true;
      document.addEventListener('click',ev=>{const m=$('inbActMenu');if(m&&!m.contains(ev.target)&&ev.target!==$('inbActBtn'))inbActClose();});
      window.addEventListener('scroll',inbActClose,{passive:true});
      window.addEventListener('resize',inbActClose);
    }
  }
  document.querySelectorAll('[data-inbwa]').forEach(b=>b.onclick=()=>{inbActClose();inbWaNotify(b.dataset.inbwa);});
  if($('inbActTrack'))$('inbActTrack').onclick=()=>{inbActClose();inbTrackSelected();};
  if($('inbActTrackClear'))$('inbActTrackClear').onclick=()=>{inbActClose();trackClearRun([{src:'cpa',ids:[...inbSelected]}],async()=>{
    (S.inbound_orders||[]).forEach(o=>{if(inbSelected.has(o.id))o.kz_code=null;});drawInboundOrders();});};
  if($('inbActSumLog'))$('inbActSumLog').onclick=()=>{inbActClose();sumLogModal();};
  if($('inbActRobot'))$('inbActRobot').onclick=()=>{inbActClose();robotQueueCpa();};
  if($('inbActIp'))$('inbActIp').onclick=()=>{inbActClose();inbAssignIpModal();};
  if($('inbActKpReg'))$('inbActKpReg').onclick=()=>{inbActClose();inbKpRegistry();};
  if($('inbActPayreg'))$('inbActPayreg').onclick=()=>{inbActClose();payregPick('Fullfilment');};
  if($('inbActPostBr'))$('inbActPostBr').onclick=async()=>{inbActClose();let ids;try{ids=await inbIdsByFilter();}catch(e){toast('Не удалось собрать заказы: '+(typeof dbErrText==='function'?dbErrText(e):e),7000);return;}postBreakdownOpen(ids,[],'Fullfilment');};
  if($('inbActAdmin'))$('inbActAdmin').onclick=()=>{inbActClose();inbAssignAdminModal();};
  if($('inbActOper'))$('inbActOper').onclick=()=>{inbActClose();inbAssignAdminModal('operator');};
  if($('inbActStatus'))$('inbActStatus').onclick=()=>{inbActClose();inbBulkStatusModal();};
  if($('inbActBulkEdit'))$('inbActBulkEdit').onclick=()=>{inbActClose();inbBulkEditModal();};
  if($('inbActCourier'))$('inbActCourier').onclick=()=>{inbActClose();inbAssignCourierModal();};
  if($('inbActDelDate'))$('inbActDelDate').onclick=()=>{inbActClose();inbDeliveryDateModal();};
  if($('inbActNobuy'))$('inbActNobuy').onclick=()=>{inbActClose();inbNobuyRegistry();};
  if($('inbActCopyExt'))$('inbActCopyExt').onclick=()=>{inbActClose();inbCopyPartnerExt();};
  if($('inbActPay'))$('inbActPay').onclick=()=>{inbActClose();inbPayDateModal();};
  if($('inbActDel'))$('inbActDel').onclick=()=>{inbActClose();
    if(!inbSelected.size){toast('Сначала отметьте заказы галочками');return;}
    delInboundOrdersBulk();};
  if($('inbExclPartners'))$('inbExclPartners').onclick=()=>inbExcludePartnersModal();
  inbUpdateActBtn();
}

/* «ИСКЛЮЧИТЬ ПАРТНЁРОВ» — то же действие, что в «Заказах»: отметили всё, потом сняли галочки
   с заказов партнёров, которым это не нужно. Партнёр заказа CPA — магазин склада, он
   определяется по привязанным товарам, поэтому работает по заказам, которые сейчас в памяти. */
function inbExcludePartnersModal(){
  refreshInboundLookups();
  const rows=(S.inbound_orders||[]).filter(o=>inbSelected.has(o.id));
  if(!rows.length){toast('Сначала отметьте заказы галочками — партнёры исключаются из отмеченных');return;}
  const by={};
  rows.forEach(o=>{const n=inboundOrderShopLabel(o);by[n]=(by[n]||0)+1;});
  const names=Object.keys(by).sort((a,b)=>a.localeCompare(b,'ru'));
  const away=inbSelected.size-rows.length;
  showModal('Исключить партнёров из выбора',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 10px">
      Отмечено заказов: <b>${rows.length}</b>. Отметьте партнёров, чьи заказы не нужны —
      с них галочки снимутся.${away>0?` Ещё ${away} отмечено на других страницах — их партнёр здесь не виден.`:''}</p>
    <input id="inbExclSearch" placeholder="Поиск партнёра" style="width:100%;margin-bottom:10px">
    <div id="inbExclList" style="max-height:46vh;overflow:auto">
      ${names.map(n=>`<label class="excl-row"><input type="checkbox" data-inbexcl="${esc(n)}"><span>${esc(n)}</span><b>${by[n]}</b></label>`).join('')}
    </div>`,
    ()=>{
      const picked=[...document.querySelectorAll('[data-inbexcl]')].filter(c=>c.checked).map(c=>c.dataset.inbexcl);
      if(!picked.length){toast('Ни один партнёр не отмечен');return false;}
      let removed=0;
      rows.forEach(o=>{if(picked.includes(inboundOrderShopLabel(o))){inbSelected.delete(o.id);removed++;}});
      inbSelectAll=false;     // иначе при перерисовке снятые вернулись бы
      toast(`Снято ${removed} · осталось отмечено ${inbSelected.size}`);
      drawInboundOrders();
      return true;
    },{mid:true});
  const sr=$('inbExclSearch');
  if(sr)sr.oninput=()=>{
    const q=sr.value.trim().toLowerCase();
    document.querySelectorAll('#inbExclList .excl-row').forEach(el=>{el.style.display=el.textContent.toLowerCase().includes(q)?'':'none';});
  };
}

/* РАССЫЛКА WHATSAPP ПО ЗАКАЗАМ CPA. Шаблон и подстановки — те же, что у кнопок в «Заказах»
   (Настройки → Рассылка WhatsApp). Очередь и журнал рассылки ссылаются на таблицу orders,
   поэтому заказ CPA уходит БЕЗ ссылки на заказ, с внутренним ID в поле номера: сервер такие
   сообщения не задваивает по номеру телефона в пределах дня, а повтор в другие дни ловит
   проверка по внутреннему ID в браузере (waCodeAlreadySent). */
async function inbWaNotify(key){
  if(typeof waNotifySelection!=='function'){toast('Рассылка ещё не загрузилась — обновите страницу');return;}
  if(!inbSelected.size){waBlockModal('Заказы не отмечены','Отметьте заказы галочками в первой колонке — рассылка идёт только по отмеченным.');return;}
  let rows;
  try{rows=await inbSelectedRows();}
  catch(e){waBlockModal('Заказы не прочитаны','Не удалось прочитать отмеченные заказы: '+esc(dbErrText(e)));return;}
  return waNotifySelection(key,{rows:inbWaRows(rows),section:'cpa'});
}
// заказы Fullfilment в том виде, в каком их читают подстановки рассылки (js/21); ими же шлют «Все заказы» (js/48)
function inbWaRows(rows){
  refreshInboundLookups();
  const shop=o=>{const s=inboundOrderShopLabel(o);return (s==='—'||s==='ещё не привязан')?'':s;};
  return rows.map(o=>{
    const sum=inbTotalSum(o);                // в сообщение клиенту идёт «Сумма итого»
    return {id:null,_inb:o.id,code:String(o.code||o.external_id||''),client:o.client||'',phone:o.phone||'',
      track:o.kz_code||'',index:inbIdx(o),address:o.address||'',deliver_date:inbDeliveryDay(o),
      order_sum:sum,cost:sum,sender:shop(o),_city:o.city||''};
  });
}

/* МАССОВОЕ ПРИСВОЕНИЕ ИП. ИП — из справочника «ИП для Почты»; в заказ пишется и ссылка
   (post_ip_id), и название (sender_ip — колонка «Отправитель ИП», по ней ищет фильтр).
   Одним запросом на двести заказов, мимо dbUpdate: в журнал идёт одна запись с числом. */
function inbAssignIpModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  const ips=S.post_ips||[];
  if(!ips.length){showInfo('ИП не заведены','<div class="hint">В справочнике нет ни одного ИП. Заведите его: «Настройки» → «ИП для Почты».</div>');return;}
  showModal('Присвоить ИП',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>ИП</label><select id="inbIpSel"><option value="">— выберите —</option>
      ${ips.map(x=>`<option value="${x.id}">${esc(x.name||'—')}</option>`).join('')}
      <option value="-">— снять ИП —</option></select></div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:10px">
      <input type="checkbox" id="inbIpMailOnly" checked> только почтовым заказам (с индексом)</label>
    <div class="hint">ИП показывается в колонке «Отправитель ИП» и в карточке заказа. Прежний ИП у отмеченных заказов заменяется. Вместе с ИП почтовым заказам без трека сразу выдаётся трек-номер.</div>`,
    async()=>{
      const v=$('inbIpSel').value;
      if(!v){toast('Выберите ИП');return false;}
      const ip=v==='-'?null:ips.find(x=>x.id===v);
      const mailOnly=$('inbIpMailOnly').checked;
      const patch={post_ip_id:ip?ip.id:null,sender_ip:ip?(ip.name||null):null};
      let done=0,fail='';
      const changed=new Set();
      for(let i=0;i<ids.length;i+=200){
        let q=sb.from('inbound_orders').update(patch).in('id',ids.slice(i,i+200));
        if(mailOnly)q=inbDeliveryQ(q,'mail');
        const {data,error}=await q.select('id');
        if(error){fail=dbErrText(error);break;}
        (data||[]).forEach(r=>changed.add(r.id));
        done+=(data||[]).length;
      }
      (S.inbound_orders||[]).forEach(o=>{if(changed.has(o.id))Object.assign(o,patch);});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: ИП «${ip?ip.name:'снят'}» — заказов ${done}`,meta:{count:done,post_ip_id:ip?ip.id:null}});
      /* ВМЕСТЕ С ИП — ТРЕК-НОМЕР (просьба владельца 02.12.2026): заказам, получившим ИП, сразу
         выдаётся свой трек. Правила выдачи прежние (inbIssueTracks): только почтовым с индексом
         и только тем, у кого трека ещё нет; остальные молча пропускаются. */
      let tracks=0,trackErr='';
      if(ip&&changed.size){
        toast('ИП присвоен, выдаём трек-номера…');
        const tr=await inbIssueTracks([...changed]);
        tracks=(tr.results||[]).filter(x=>x.success).length;
        trackErr=tr.error||'';
      }
      drawInboundOrders();
      if(trackErr&&!fail){showInfo('ИП присвоен, трек выдан не всем',`<div class="hint">ИП присвоен: <b>${done}</b>.<br>Трек-номер выдан: <b>${tracks}</b>.<br>Дальше база ответила отказом: ${esc(trackErr)}</div>`);return true;}
      if(fail){showInfo('ИП присвоен не всем',`<div class="hint">Присвоено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`ИП ${ip?'присвоен':'снят'}: ${done}`+(ip?` · трек-номер выдан: ${tracks}`:'')+(done<ids.length?` · не затронуто ${ids.length-done}`:''):'Ни один заказ не изменён'+(mailOnly?' — среди отмеченных нет почтовых':''));
      return true;
    },{mid:true});
}

/* СВОЙ ТРЕК-НОМЕР ЗАКАЗУ CPA (db/90). Номер выдаёт база из того же счётчика QE5, что и
   заказам доставки (раздел 21): только почтовым (с индексом) и только тем, у кого трека
   ещё нет — существующий не заменяется. Трек сразу помечается исправленным вручную
   (edited_fields), иначе отправитель при следующем обновлении заказа его бы стёр. */
async function inbIssueTracks(ids){
  const res=[];
  for(let i=0;i<ids.length;i+=200){
    const {data,error}=await sb.rpc('jyldam_track_issue_inbound',{p_ids:ids.slice(i,i+200)});
    if(error)return {error:dbErrText(error),results:res};
    (Array.isArray(data)?data:[]).forEach(r=>res.push(r));
  }
  const byId=new Map(res.filter(r=>r.success&&r.barcode).map(r=>[r.order_id,r.barcode]));
  (S.inbound_orders||[]).forEach(o=>{
    const t=byId.get(o.id);if(!t)return;
    o.kz_code=t;
    o.edited_fields=[...new Set([...(Array.isArray(o.edited_fields)?o.edited_fields:[]),'kz_code'])];
    o.edited_at=new Date(nowMs()).toISOString();o.edited_by_name=(S.me&&S.me.full_name)||'';
  });
  return {results:res};
}
async function inbTrackSelected(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  if(!confirm(`Присвоить трек-номер отмеченным заказам (${ids.length})?\n\nНомер получат только почтовые заказы без трека. Существующий трек не заменяется.`))return;
  toast('Присваиваем трек-номера…');
  const r=await inbIssueTracks(ids);
  const ok=(r.results||[]).filter(x=>x.success);
  const bad=(r.results||[]).filter(x=>!x.success);
  drawInboundOrders();
  const by={};
  bad.forEach(x=>{const k=x.error||'не выдан';by[k]=(by[k]||0)+1;});
  const warn=ok.filter(x=>x.warning).length;
  showInfo('Трек-номера',`<div class="hint" style="line-height:1.7">
    Присвоено: <b>${ok.length}</b> из ${ids.length}.
    ${Object.keys(by).length?'<br><br>Не присвоено:<br>'+Object.keys(by).map(k=>`• ${esc(k)} — ${by[k]}`).join('<br>'):''}
    ${warn?`<br><br>У ${warn} из них индекс получателя не из шести цифр — проверьте.`:''}
    ${r.error?`<br><br><b style="color:var(--rust)">Остановлено:</b> ${esc(r.error)}`:''}
  </div>`);
}

/* ---------- карточка заказа CPA ---------- */
const INB_FIELD_RU={courier_time:'Время к статусу курьера',courier_note:'Комментарий курьера',items:'Товары',delivery_kind:'Тип доставки',phone2:'Доп. номер',district_id:'Район города',courier_no:'Номер курьера',logist_admin:'Админ логистики',logistics_operator:'Оператор логистики',pay_date:'Дата оплаты',comment:'Комментарий',client:'Клиент',phone:'Телефон',address:'Адрес',city:'Город',index:'Индекс',price:'Сумма',
  total_price:'Сумма итого',kz_code:'Трек-номер',date_delivery:'Дата доставки',post_ip_id:'ИП',order_status_id:'Статус заказа'};
/* ТЕЛЕФОН КЛИЕНТА В КАРТОЧКЕ CPA СКРЫТ (просьба владельца 04.12.2026). Видна полоса «скрыт»; кнопка
   «Показать» есть только у администратора и превращает её в обычное поле (его можно править). Само поле
   с номером в карточке есть всегда (скрытое), поэтому кнопка «Позвонить» звонит на номер из карточки,
   даже когда он не показан. Остальным номер не виден и не правится. */
/* НОМЕР КЛИЕНТА В ФАЙЛАХ И ОКНАХ CPA — ЦЕЛИКОМ ТОЛЬКО АДМИНИСТРАТОРУ (жалоба владельца 05.12.2026: в выгрузке Excel
   номер скачивался у всех, хотя в гриде и карточке он скрыт). Остальным — последние 4 цифры: ровно так номер стоит
   в реестре и на бланке, которые выгружает сам KET. Новое место, куда попадает номер клиента CPA, — через эту функцию. */
/* ВРЕМЕННО (15.12.2026, линия Beeline не работает): номер клиента целиком видят и администраторы логистики —
   звонят клиентам со своих телефонов. Вернуть как было — CPA_PHONE_OPEN = false. */
const CPA_PHONE_OPEN=false;
function inbPhoneSee(){return (typeof isAdmin==='function'&&isAdmin())||(CPA_PHONE_OPEN&&typeof courierStatusUnlocker==='function'&&courierStatusUnlocker());}
/* ПАРТНЁРЫ, У КОТОРЫХ НОМЕР КЛИЕНТА В ПОЧТОВЫХ ЗАКАЗАХ НЕ СКРЫТ (слово владельца 23.12.2026): Vector — почта через
   ИП Mariway, клиентам этого партнёра мы не звоним (no_calls), номер нужен целиком на бланке, в реестре и в карточке.
   Только почтовые заказы и только партнёры из списка (id партнёра склада); курьерские заказы — как у всех.
   Партнёр заказа — по номеру у KET (sid = raw.staff_id, приходит со списком), без него — по товарам состава. */
const CPA_PHONE_OPEN_WP=['703748a2-e5bc-48bc-baa5-215cee22ac49'];
function inbPhoneOpenName(name){
  const n=String(name||'').trim();
  return !!n&&(S.warehouse_partners||[]).some(w=>CPA_PHONE_OPEN_WP.includes(w.id)&&String(w.name||'').trim()===n);
}
function inbPhoneOpenFor(o){
  if(!o||!CPA_PHONE_OPEN_WP.length)return false;
  if((o.delivery_eff?o.delivery_eff:(typeof inboundDeliveryType==='function'?inboundDeliveryType(o):''))!=='mail')return false;
  const sid=String(o.sid||o._kpStaff||'').trim();
  if(sid)return (S.warehouse_partners||[]).some(w=>CPA_PHONE_OPEN_WP.includes(w.id)&&String(w.ket_staff_ids||'').split(/[^0-9]+/).includes(sid));
  return typeof inboundOrderShopIds==='function'&&inboundOrderShopIds(o).some(id=>CPA_PHONE_OPEN_WP.includes(id));
}
function inbPhoneSeeFor(o){return inbPhoneSee()||inbPhoneOpenFor(o);}
// второй параметр — заказ (или true/false, когда вызывающий уже знает ответ): открытый заказ отдаёт номер целиком
function inbPhoneOut(v,o){
  const d=String(v||'').replace(/\D/g,'');
  if(!d)return '';
  if(inbPhoneSee()||o===true||(o&&typeof o==='object'&&inbPhoneOpenFor(o)))return typeof phoneDisplay==='function'?phoneDisplay(v):String(v);
  return d.slice(-4);
}
/* НОМЕРА НЕТ — ПОЛЕ ОТКРЫТО ВСЕМ, КТО ПРАВИТ ЗАКАЗ (07.12.2026): скрывать нечего, а администратор логистики
   иначе не мог вписать доп. номер — вместо поля стояло «нет номера · скрыт» без кнопки. Записанный номер
   по-прежнему скрыт, «Показать» — только администратору. Доп. номер не-администратор может ЗАМЕНИТЬ
   («✎ Заменить»): прежний ему не показывается; оставил поле пустым — прежний номер остаётся (data-keep). */
function inbPhoneField(id,v,ph,dis,swap,open){
  const has=!!String(v||'').trim();
  const adm=inbPhoneSee();
  // open — заказ с открытым номером (inbPhoneOpenFor): обычное поле, как у администратора после «Показать»
  if(has&&open)return `<input type="text" inputmode="tel" id="${id}" value="${esc(v||'')}" placeholder="${esc(ph||'')}" ${dis?'disabled':''}>`;
  if(!has)return `<input type="text" inputmode="tel" id="${id}" value="" placeholder="${esc(ph||'')}" ${dis?'disabled':''}>`;
  return `<input type="hidden" id="${id}" value="${esc(v||'')}" data-ph="${esc(ph)}" data-dis="${dis?'1':''}">
    <div class="inb-phmask" data-phfor="${id}"><span>•••• •••• •• <i>скрыт</i></span>${adm?`<button type="button" class="btn sm ghost" data-phshow="${id}">👁 Показать</button>`:(swap&&!dis?`<button type="button" class="btn sm ghost" data-phswap="${id}">✎ Заменить</button>`:'')}</div>`;
}
function inbPhoneBind(){
  document.querySelectorAll('[data-phshow]').forEach(b=>b.onclick=()=>{
    const id=b.dataset.phshow,inp=$(id),mask=document.querySelector('[data-phfor="'+id+'"]');if(!inp)return;
    inp.type='text';inp.setAttribute('inputmode','tel');inp.placeholder=inp.dataset.ph||'';if(inp.dataset.dis)inp.disabled=true;
    if(mask)mask.remove();inp.focus();
  });
  document.querySelectorAll('[data-phswap]').forEach(b=>b.onclick=()=>{
    const id=b.dataset.phswap,inp=$(id),mask=document.querySelector('[data-phfor="'+id+'"]');if(!inp)return;
    inp.dataset.keep=inp.value;inp.value='';
    inp.type='text';inp.setAttribute('inputmode','tel');inp.placeholder='новый номер (пусто — останется прежний)';
    if(mask)mask.remove();inp.focus();
  });
}
/* ---------- НОВЫЙ ВИД КАРТОЧКИ ЗАКАЗА CPA (23.12.2026): значки блоков, цвет точки статуса, метки шапки, фильтр истории ---------- */
const CPA_SVG=d=>`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CPA_ICO={
  user:CPA_SVG('<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.9-3.6 3.9-5.6 7.5-5.6s6.6 2 7.5 5.6"/>'),
  pin:CPA_SVG('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'),
  box:CPA_SVG('<path d="M3.5 7.5 12 3l8.5 4.500v9L12 21l-8.5-4.500z"/><path d="M3.5 7.5 12 12l8.5-4.500M12 12v9"/>'),
  note:CPA_SVG('<path d="M5 5.500h14v10H10l-5 4z"/>'),
  money:CPA_SVG('<rect x="3" y="6" width="18" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/>'),
  send:CPA_SVG('<path d="M3 8.500h11v8H3zM14 11h3.500l3 3v2.500H14z"/><circle cx="7" cy="18" r="1.7"/><circle cx="17.5" cy="18" r="1.7"/>'),
  flag:CPA_SVG('<path d="M5 21V4M5 5h11l-2 3.5 2 3.500H5"/>'),
  clock:CPA_SVG('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.500V12l3 2"/>'),
  photo:CPA_SVG('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 4.5-4 3.5 3 3-2.5 5 4"/>'),
  chat:CPA_SVG('<path d="M12 3.5a8.5 8.5 0 0 0-7.3 12.8L3.5 20.500l4.400-1.100A8.500 8.500 0 1 0 12 3.500z"/><path d="M9 9.500c0 3 2.500 5.500 5.500 5.500"/>'),
  inbox:CPA_SVG('<rect x="4" y="4" width="16" height="16" rx="2.5"/><path d="M4 9.500h16M10 13h4"/>'),
  plane:CPA_SVG('<path d="M20.500 3.500 3.500 10.500l6.500 2.500 2.500 6.500z"/><path d="m10 13 4.500-4.500"/>'),
  tag:CPA_SVG('<path d="M3.500 12.500V4.500h8l8.500 8.500-8 8z"/><circle cx="8" cy="9" r="1.400"/>'),
  trash:CPA_SVG('<path d="M4.5 7h15M9.5 7V4.500h5V7M6.5 7l.800 12.500h9.400L17.5 7M10 11v5M14 11v5"/>')
};
// цвет точки статуса — по его названию (макет владельца): «На отправку» жёлтая, «Свежий»/«Отправлен» синяя,
// «Оплачен» и «ОПЛ…» зелёная, «Отказ» красная, остальные серые; пустое — без точки
function cpaStTone(t){
  t=String(t||'').trim().toLowerCase().replace(/ё/g,'е');
  if(!t||/^[—\-]/.test(t))return '';
  if(t.startsWith('на отправку'))return 'amber';
  if(t==='свежий'||t.startsWith('отправлен'))return 'blue';
  if(t.startsWith('опл'))return 'green';
  if(t.startsWith('отказ'))return 'red';
  return 'grey';
}
/* точки у статусов, серый цвет пустых списков и метки в шапке; перекрашивается при любой смене списка в карточке.
   Только отображение: значения по-прежнему читает и пишет inbCardSave. */
function cpaCardDress(ov,o,ro){
  const optText=s=>((s&&s.selectedOptions&&s.selectedOptions[0])||{}).text||'';
  const paint=()=>{
    ov.querySelectorAll('.cpa-sel').forEach(w=>{
      const s=w.querySelector('select'),b=w.querySelector('b');
      const txt=s?optText(s):(b?b.textContent:'');
      const empty=s?s.value==='':(!String(txt).trim()||/^\s*[—\-]/.test(txt));
      w.dataset.tone=empty?'':cpaStTone(txt);w.classList.toggle('is-nil',empty);
    });
    ov.querySelectorAll('.cpa-blk .field select').forEach(s=>s.classList.toggle('cpa-empty',s.value===''));
    const pills=ov.querySelector('#ic_pills');if(!pills)return;
    const val=(id,fb)=>{const s=ov.querySelector('#'+id);return s?optText(s):fb;};
    const pill=(t,ttl)=>{t=String(t||'').trim();if(!t||/^[—\-]/.test(t))return '';
      return `<span class="cpa-pill" data-tone="${cpaStTone(t)||'grey'}" title="${esc(ttl)}"><i></i>${esc(t)}</span>`;};
    const dk=ov.querySelector('#ic_dkind');
    pills.innerHTML=pill(val('ic_ksend_status',ketSendLabel(o.send_status)),'Статус отправки')
      +pill(val('ic_kstatus_kz',ketKzLabel(o.status_kz)),'Статус посылки')
      +(dk?`<span class="cpa-pill" data-tone="plain" title="Тип доставки">${CPA_ICO.pin}${dk.value==='mail'?'Почтовая':'Курьерская'}</span>`:'');
  };
  paint();
  ov.addEventListener('change',e=>{if(e.target&&e.target.tagName==='SELECT')paint();});
}
/* история в новой карточке: «кто · когда» уходит в правую колонку строки, строки помечаются (звонок / статус / прочее)
   для переключателя «Всё / Звонки / Статусы» — он только прячет уже загруженные строки, запросов не делает.
   В подвал — кто и когда добавил заказ (из строки «Заказ добавлен»). */
function cpaHistDress(ov){
  const hb=ov.querySelector('#ic_hist'),seg=ov.querySelector('#ic_hist_seg');if(!hb)return;
  let nCall=0,nSt=0;
  hb.querySelectorAll('.ocall-day').forEach(d=>{d.dataset.hk='call';});
  hb.querySelectorAll('.ohist-row').forEach(r=>{
    const ic=(r.querySelector('.ohist-ic')||{}).textContent||'',k=String((r.querySelector('.ohist-k')||{}).textContent||'').trim();
    const hk=/📞|🤖/.test(ic)?'call':/^Статус/i.test(k)?'st':'ch';
    r.dataset.hk=hk;if(hk==='call')nCall++;else if(hk==='st')nSt++;
    const v=r.querySelector('.ohist-v'),sm=v&&[...v.children].find(x=>x.tagName==='SMALL');
    if(k==='Заказ добавлен'){
      const f=ov.querySelector('#ic_footadd'),t=v?[...v.childNodes].filter(n=>n!==sm).map(n=>n.textContent).join('').trim():'';
      if(f&&t&&!/^—/.test(t))f.textContent='Добавлен: '+t;
    }
    if(sm&&sm.textContent.length<=70){sm.classList.add('ohist-who');r.appendChild(sm);}
  });
  if(!seg)return;
  const bc=seg.querySelector('[data-hf="call"]'),bs=seg.querySelector('[data-hf="st"]');
  if(bc)bc.hidden=!nCall||!(nSt||hb.querySelector('[data-hk="ch"]'));
  if(bs)bs.hidden=!nSt;
  const apply=f=>{
    seg.querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.hf===f));
    hb.querySelectorAll('[data-hk]').forEach(el=>{el.style.display=(f==='all'||el.dataset.hk===f)?'':'none';});
  };
  seg.querySelectorAll('button').forEach(b=>b.onclick=()=>apply(b.dataset.hf));
  apply('all');
}
function inbCardModal(id){
  if(!_inbLogiAt){inbLogiLoad().then(()=>inbCardModal(id));return;}   // список админов и операторов логистики — до открытия карточки
  // карточку можно открыть и САМИМ ЗАКАЗОМ (объектом): так её открывает звонок обзвона, когда заказа нет
  // в памяти раздела (cdIncoming, js/44). Класть такой заказ в S.inbound_orders нельзя — пустой массив там
  // означает «раздел ещё не открывали».
  const o=(id&&typeof id==='object')?id:(S.inbound_orders||[]).find(x=>x.id===id);if(!o)return;
  const ro=!inbCanEdit();
  const dis=ro?'disabled':'';
  const items=inboundItemsFor(o.id);
  const sum=o.price!=null?o.price:o.total_price;
  const total=o.total_price!=null?o.total_price:sum;      // «Сумма итого» — после скидки; пусто у отправителя — равна сумме
  const kept=Array.isArray(o.edited_fields)?o.edited_fields:[];
  const prodName=it=>{const p=it.product_id?(S.products||[]).find(x=>x.id===it.product_id):null;return p?(p.name||''):'';};
  // состав правится, пока склад не списал товар; рабочая копия позиций живёт до закрытия карточки
  const itemsEdit=!ro&&!o.stock_written;
  _inbCardItems=itemsEdit?items.map(it=>({id:it.id,ket_sku:it.ket_sku||'',product_id:it.product_id||null,qty:+it.qty||1,qty0:+it.qty||1,matched:!!it.matched})):null;
  if(itemsEdit)_inbProdLabels=inbProdLabelMap();
  /* НОВАЯ РАСКЛАДКА КАРТОЧКИ (23.12.2026, макет владельца «карточка заказа CPA»): шапка с метками статусов и полосой ID,
     две колонки блоков, история на всю ширину, подвал. Менялась ТОЛЬКО вёрстка: id полей, что в них подставляется,
     обработчики и сохранение (inbCardSave читает поля по id) — прежние. Все стили — под классом .cpa-card (css/app.css),
     другие окна CRM они не задевают. Значки блоков — CPA_ICO. */
  const stTile=(k,v,cls)=>`<div class="cpa-tile${cls?' '+cls:''}"><span>${esc(k)}</span><b${v==='—'?' class="nil"':''}>${v}</b></div>`;
  const blk=(ico,ttl,extra,inner,cls)=>`<section class="cpa-blk${cls?' '+cls:''}"><header><span class="cpa-ico">${CPA_ICO[ico]||''}</span><h4>${ttl}</h4>${extra||''}</header>${inner}</section>`;
  const stLine=(lbl,ctl)=>`<div class="cpa-stline"><span>${esc(lbl)}</span>${ctl}</div>`;
  const stSel=sel=>`<span class="cpa-sel"><i class="cpa-dot"></i>${sel}</span>`;
  const stRo=(txt,attr)=>`<span class="cpa-sel ro"><i class="cpa-dot"></i><b${attr||''}>${esc(txt||'— нет —')}</b></span>`;
  // строки статусов: отправки, посылки (KET), затем заказа (если включён), проверки, контроля, курьера
  const ketLine=f=>{
    // статусы KET меняются и в карточке (как в ячейке грида) — тому, у кого «редактирование»; пустого пункта нет
    const lbl=f==='send_status'?'Статус отправки':'Статус посылки',cur=o[f]==null?'':String(o[f]);
    if(ro)return stLine(lbl,stRo(f==='send_status'?ketSendLabel(o[f]):ketKzLabel(o[f])));
    const d=ketDict(f,cur);
    return stLine(lbl,stSel(`<select id="ic_k${f}">${cur===''?'<option value="">— нет —</option>':''}${cur!==''&&!(cur in d)?`<option value="${esc(cur)}" selected>${esc(cur)}</option>`:''}${Object.keys(d).map(c=>`<option value="${esc(c)}"${c===cur?' selected':''}>${esc(d[c])}</option>`).join('')}</select>`));
  };
  const xLine=k=>stLine(EXTRA_STATUS_KINDS[k],(ro||(k==='courier'&&courierStatusFrozen(o,true)&&!courierStatusOplOnly(o,true))||(k==='control'&&!controlStatusCan()))
    ?stRo(extraStatusName(extraStatusEff(k,o)),(!ro&&k==='courier')?` title="${COURIER_ST_LOCK_HINT_CPA}"`:(!ro&&k==='control')?` title="${CONTROL_LOCK_HINT}"`:'')
    :stSel(`<select id="ic_x${k}"${k==='courier'&&courierStatusOplOnly(o,true)?` title="${COURIER_ST_OPL_HINT}"`:''}>${extraStatusOptions(k,extraStatusEff(k,o)||'',null,k==='courier'&&courierStatusOplOnly(o,true))}</select>`));
  const xOrder=['check','control','courier'].filter(k=>k in EXTRA_STATUS_KINDS).concat(Object.keys(EXTRA_STATUS_KINDS).filter(k=>!['check','control','courier'].includes(k)));
  const phWrap=(inner,call)=>`<div class="cpa-ph">${inner}${call||''}</div>`;
  const body=`
    ${kept.length?`<div class="inbc-kept">✎ Исправлено вручную: <b>${esc(kept.map(f=>INB_FIELD_RU[f]||f).join(', '))}</b>${o.edited_by_name?' · '+esc(o.edited_by_name):''}${o.edited_at?' · '+esc(fmtDateTime(o.edited_at)):''}.
      Эти поля отправитель больше не перезаписывает.${ro?'':' <a href="#" id="ic_reset">Вернуть данные отправителя</a>'}</div>`:''}
    <div class="cpa-cols">
     <div class="cpa-col">
      ${blk('user','Получатель','',`
        <div class="field"><label>Клиент</label><input id="ic_client" value="${esc(o.client||'')}" ${dis}></div>
        <div class="cpa-g2">
          <div class="field"><label>Телефон</label>${phWrap(inbPhoneField('ic_phone',o.phone,'',dis,false,inbPhoneOpenFor(o)),typeof callBtn==='function'?callBtn(o.phone,'','ic_phone'):'')}</div>
          <div class="field"><label>Доп. номер</label>${phWrap(inbPhoneField('ic_phone2',o.phone2,'второй номер клиента',dis,true,inbPhoneOpenFor(o)),typeof callBtn==='function'?callBtn(o.phone2,'','ic_phone2'):'')}</div>
        </div>`)}
      ${blk('pin','Доставка','',`
        <div class="cpa-g3">
          <div class="field"><label>Тип доставки</label><select id="ic_dkind" ${dis}>
            <option value="courier" ${inboundDeliveryType(o)==='courier'?'selected':''}>Курьерская</option>
            <option value="mail" ${inboundDeliveryType(o)==='mail'?'selected':''}>Почтовая</option></select></div>
          <div class="field"><label>Индекс</label><input id="ic_index" inputmode="numeric" maxlength="7" title="6 цифр; новый индекс вида Z05P5C8 переведётся в индекс отделения сам" value="${esc(o.index||'')}" ${dis}></div>
          <div class="field"><label>Район города</label><select id="ic_district" ${dis}>${inbDistrictOptions(o.district_id,o.city)}</select></div>
        </div>
        <div class="field"><label>Город</label>
          <select id="ic_city_sel" ${dis} style="display:none"></select>
          <input id="ic_city" value="${esc(o.city||'')}" ${dis}></div>
        <div class="field"><label>Адрес</label><textarea id="ic_address" rows="2" ${dis}>${esc(o.address||'')}</textarea></div>`)}
      ${blk('box','Товары',`<span class="inbc-match">${o.match_status==='matched'
          ?'<span class="cpa-tag ok">✓ привязаны</span>'
          :`<span class="cpa-tag warn">⚠ требуют привязки</span>${ro?'':' <button type="button" class="btn sm" id="ic_match">Привязать</button>'}`}</span>`,
        `${itemsEdit?`<div class="inbc-items" id="ic_items">${inbItemsEditorInner()}</div>
          <div class="inbc-additem"><input id="ic_additem" list="inbProdList" placeholder="Добавить товар — начните вводить название" autocomplete="off">
            <datalist id="inbProdList">${[..._inbProdLabels.keys()].map(n=>`<option value="${esc(n)}">`).join('')}</datalist>
            <button type="button" class="btn sm" id="ic_addbtn">＋ Добавить</button></div>
          <div class="hint cpa-note">Количество и состав можно править: после сохранения отправитель этот состав больше не перезаписывает.</div>`
        :`${(!ro&&o.stock_written)?'<div class="hint cpa-note" style="margin:0 0 10px">Склад уже списал товар по этому заказу — состав не правится.</div>':''}
        <div class="inbc-items">
          ${items.length?items.map(it=>`<div class="inbc-item"><div><b>${esc(prodName(it)||it.ket_sku||'?')}</b>${prodName(it)?`<i>${esc(it.ket_sku||'')}</i>`:''}
            ${it.matched?'':'<em>товар не найден на складе</em>'}</div><span>× ${esc(it.qty)}</span></div>`).join('')
            :'<div class="wh-cat">Состав не разобран</div>'}
          ${items.length>1?`<div class="inbc-item inbc-total"><div>Всего товаров</div><span>${items.reduce((s,it)=>s+(+it.qty||0),0)} шт.</span></div>`:''}
        </div>`}`,'cpa-goods')}
      ${blk('note','Комментарий','',`<div class="field inbc-comment"><textarea id="ic_comment" rows="2" aria-label="Комментарий" ${dis}>${esc(o.comment||'')}</textarea></div>`)}
     </div>
     <div class="cpa-col">
      ${blk('money','Сумма','',`
        <div class="cpa-g2">
          <div class="field"><label>Сумма, ₸</label><input id="ic_price" inputmode="decimal" value="${sum!=null?esc(String(+sum)):''}" ${dis||(inbSumCanEdit(o)?'':'disabled')}></div>
          <div class="field"><label>Сумма итого, ₸</label><div class="cpa-total"><input id="ic_total" inputmode="decimal" value="${total!=null?esc(String(+total)):''}" ${dis||(inbSumCanEdit(o)?'':'disabled')}><i>к оплате</i></div></div>
        </div>
        <span class="hint cpa-note">${inbSumCanEdit(o)?'Сколько платит клиент — с учётом скидки. Пусто — как «Сумма».':'Сумму меняют администратор, «Статус Проверки» и руководитель отдела Fulfillment.'}</span>`)}
      ${blk('send','Отправка','',`
        <div class="field"><label>Трек-номер</label>
          <div class="cpa-track"><input id="ic_track" value="${esc(o.kz_code||'')}" placeholder="не присвоен" ${dis}>
            ${!ro&&!String(o.kz_code||'').trim()?'<button type="button" class="btn sm" id="ic_trackbtn" title="Присвоить трек-номер">📮 Присвоить</button>':''}</div>
          ${String(o.kz_code||'').trim()?`<a class="inbc-postlink" href="https://post.kz/services/postal/${encodeURIComponent(String(o.kz_code).trim().toUpperCase())}" target="_blank" rel="noopener">📮 Отследить на post.kz</a>`:''}
          ${(o.raw&&o.raw.kz_code&&String(o.raw.kz_code).trim()&&String(o.raw.kz_code).trim()!==String(o.kz_code||'').trim())?`<div class="hint" style="margin:4px 0 0">отправитель прислал другой трек: ${esc(String(o.raw.kz_code).trim())}</div>`:''}</div>
        <div class="cpa-g2">
          <div class="field"><label>ИП</label><select id="ic_ip" ${dis}><option value="">— не выбран —</option>
            ${(S.post_ips||[]).map(x=>`<option value="${x.id}" ${o.post_ip_id===x.id?'selected':''}>${esc(x.name||'—')}</option>`).join('')}</select>
            ${!o.post_ip_id&&o.sender_ip?`<div class="hint" style="margin:4px 0 0">от отправителя: ${esc(o.sender_ip)}</div>`:''}</div>
          <div class="field"><label>Курьер</label><select id="ic_cno" ${dis}>${inbCourierSelectOptions(o.courier_no)}</select></div>
        </div>
        <div class="cpa-g2">
          <div class="field"><label>Админ логистики</label><select id="ic_admin" ${dis}>${inbLogiOptions('admin',o.logist_admin)}</select></div>
          <div class="field"><label>Оператор логистики</label><select id="ic_oper" ${dis}>${inbLogiOptions('operator',o.logistics_operator)}</select>${!dis&&inbIsOperLogist()&&S.me&&S.me.full_name&&String(o.logistics_operator||'').trim().toLowerCase()!==String(S.me.full_name).trim().toLowerCase()?`<button type="button" class="btn ghost" id="ic_take" style="margin-top:6px">✋ Взять на себя</button>`:''}</div>
        </div>
        <div class="field"><label>Дата доставки</label><input type="date" id="ic_ddate" value="${esc(inbDeliveryDay(o))}" ${dis}></div>`)}
      ${blk('flag','Статусы','',`
        <div class="cpa-sub">Заказ</div>
        <div class="cpa-stlist">
          ${ketLine('send_status')}${ketLine('status_kz')}
          ${INB_ORDER_STATUS_ON?stLine('Статус заказа СРА к/с',(!ro&&inbStatusReady())
            ?stSel(`<select id="ic_status">${orderStatusOptions(o.order_status_id,{spa:true,kind:''})}</select>`)
            :stRo(inbOrderStatusName(o))):''}
          ${xOrder.map(xLine).join('')}
        </div>
        <div class="cpa-sub">Сводка</div>
        <div class="cpa-tiles">
          ${stTile('Статус KET · звонок',o.call_status!=null?esc(ketCallLabel(o.call_status)):'—')}
          ${stTile('Статус почты',o.post_status?esc(o.post_status)+(o.post_status_at?' · '+esc(fmtDateTime(o.post_status_at)):''):'—')}
          ${stTile('Звонков клиенту','всего '+(o.calls_total!=null?esc(o.calls_total):'—')+' · сегодня '+(o.calls_today!=null?esc(o.calls_today):'—'))}
          ${stTile('Склад',o.stock_written?('списан '+esc(fmtDate(o.stock_written_at))):'не списан',o.stock_written?'':'warn')}
          ${stTile('Отправлен в нас. пункт получателя',o.sent_to_city_at?esc(fmtDateTime(o.sent_to_city_at)):'—','wide')}
        </div>`,'cpa-status')}
     </div>
    </div>
    <section class="cpa-blk cpa-histblk ohist-wrap inbc-hist">
      <header><span class="cpa-ico">${CPA_ICO.clock}</span>
        <button type="button" class="ohist-toggle" id="ic_hist_toggle" aria-expanded="false"><span>История заказа и звонки</span><span class="ohist-chev">▸</span></button>
        <div class="cpa-seg" id="ic_hist_seg"><button type="button" class="on" data-hf="all">Всё</button><button type="button" data-hf="call">Звонки</button><button type="button" data-hf="st">Статусы</button></div>
      </header>
      <div class="ohist" id="ic_hist" hidden></div></section>`;
  const title='Заказ CPA '+(o.code||o.external_id||'');
  const ov=ro?showInfo(title,body,{wide:true}):showModal(title,body,()=>inbCardSave(o),{wide:true});
  // шапка и подвал новой карточки: окно то же (showModal), в его шапку дописаны метки и полоса ID
  const md=ov.querySelector('.modal');
  if(md){
    md.classList.add('cpa-card');
    const hd=md.querySelector('.modal-head'),h3=hd&&hd.querySelector('h3');
    const created=o.created_at?String(fmtDateTime(o.created_at)):'';
    const cSp=created.indexOf(' '),shop=String(inboundOrderShopLabel(o)||'');
    if(h3){
      h3.innerHTML=`Заказ CPA <span class="cpa-mono">${esc(o.code||o.external_id||'')}</span>`;
      h3.insertAdjacentHTML('beforebegin','<div class="cpa-eyebrow">Фулфилмент · заказ CPA</div>');
      h3.insertAdjacentHTML('afterend','<div class="cpa-pills" id="ic_pills"></div>');
    }
    if(hd)hd.insertAdjacentHTML('beforeend',`<div class="cpa-ids">
      <div><span>Внутренний ID</span><p><b class="cpa-mono">${esc(o.code||'—')}</b>${o.code&&typeof copyBtn==='function'?copyBtn(o.code,'Скопировать внутренний ID'):''}</p></div>
      <div><span>Внешний ID партнёра</span><p><b class="cpa-mono">${esc(o.partner_ext_id||'—')}</b>${o.partner_ext_id&&typeof copyBtn==='function'?copyBtn(String(o.partner_ext_id),'Скопировать внешний ID партнёра'):''}</p></div>
      <div><span>Дата добавления</span><p><b>${created?esc(cSp>0?created.slice(0,cSp):created):'—'}</b>${cSp>0?`<i>${esc(created.slice(cSp+1))}</i>`:''}</p></div>
      <div><span>Партнёр</span><p>${shop.trim()?`<em class="cpa-ava">${esc(shop.trim()[0].toUpperCase())}</em>`:''}<b>${esc(shop||'—')}</b></p></div>
    </div>`);
    const ft=md.querySelector('.modal-foot');
    if(ft)ft.insertAdjacentHTML('afterbegin',`<div class="cpa-footinfo">${CPA_ICO.clock}<span id="ic_footadd">Добавлен: ${created?esc(created):'—'}${o.source?' · '+esc(o.source):''}</span></div>`);
    if(ft&&inbDosylCan(o)){
      ft.querySelector('.cpa-footinfo').insertAdjacentHTML('afterend','<button type="button" class="btn ghost" id="ic_dosyl" title="Новый заказ этому же клиенту: телефон и адрес скопируются">📦 Досылка</button>');
      ft.querySelector('#ic_dosyl').onclick=()=>inbDosylModal(o,()=>{ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();});
    }
    cpaCardDress(ov,o,ro);
  }
  inbPhoneBind();
  // «Итог звонка» убран 09.12.2026: заказ закрывается в очереди обзвона при «Сохранить» (inbDialClose)
  // тип доставки: пока его не выбрали руками, он следует за индексом (есть индекс — почтовая)
  const idx=ov.querySelector('#ic_index'),dk=ov.querySelector('#ic_dkind');
  let dkTouched=!!o.delivery_kind;
  // новый индекс Казпочты (Z05P5C8) — переводим в 6 цифр отделения (kpIndexTyped в js/01)
  if(idx&&typeof kpIndexTyped==='function')idx.addEventListener('input',()=>kpIndexTyped(idx,null));
  /* ГОРОД ПРИ КУРЬЕРСКОЙ ДОСТАВКЕ — ИЗ СПИСКА (просьба владельца 02.12.2026). Курьерам заказ
     раздают по городу, а отправитель пишет его как попало («Алматы», «ALMATA», пусто). При типе
     «Курьерская» вместо текстового поля — список «Курьерских городов» из «Настроек»; значение
     по-прежнему лежит в поле ic_city, его и читает сохранение. Город отправителя, которого
     в справочнике нет, остаётся в списке отдельным пунктом — молча его не теряем. */
  const cityInp=ov.querySelector('#ic_city'),citySel=ov.querySelector('#ic_city_sel');
  const syncCity=()=>{
    if(!cityInp||!citySel||!dk)return;
    const courier=dk.value==='courier';
    citySel.style.display=courier?'':'none';cityInp.style.display=courier?'none':'';
    if(!courier)return;
    const cur=String(cityInp.value||'').trim();
    const names=(S.courier_cities||[]).map(c=>String(c.name||'').trim()).filter(Boolean).sort((a,b)=>a.localeCompare(b,'ru'));
    const hit=names.find(n=>n.toLowerCase()===cur.toLowerCase());
    citySel.innerHTML='<option value="">— выберите город —</option>'
      +(cur&&!hit?`<option value="${esc(cur)}" selected>${esc(cur)} — как прислал отправитель</option>`:'')
      +names.map(n=>`<option value="${esc(n)}" ${n===hit?'selected':''}>${esc(n)}</option>`).join('');
  };
  if(citySel)citySel.onchange=()=>{cityInp.value=citySel.value;};
  if(dk)dk.onchange=()=>{dkTouched=true;syncCity();};
  // индекс тип доставки больше не меняет: KET ставит индекс и курьерским заказам (04.12.2026)
  syncCity();
  // имя курьера под полем номера
  const cnoInp=ov.querySelector('#ic_cno'),cnoName=ov.querySelector('#ic_cno_name');
  void cnoInp,cnoName;
  inbItemsBind(ov);
  // «Взять на себя» (16.12.2026): оператор логистики вписывает себя оператором заказа — запишется по «Сохранить»;
  // база это пропускает (inb_logist_own), даже если заказ был закреплён за другим оператором
  if($('ic_take'))$('ic_take').onclick=()=>{const sel=$('ic_oper'),me=String(S.me.full_name).trim();if(!sel)return;
    if(![...sel.options].some(x=>x.value===me))sel.insertAdjacentHTML('beforeend',`<option value="${esc(me)}">${esc(me)}</option>`);
    sel.value=me;$('ic_take').textContent='✓ Будет закреплён за вами — нажмите «Сохранить»';$('ic_take').disabled=true;};
  const tb=ov.querySelector('#ic_trackbtn');
  if(tb)tb.onclick=async()=>{
    // номер выдаёт база по СОХРАНЁННОМУ заказу: индекс, набранный в форме, она ещё не видит
    if(String(idx.value||'').trim()!==String(o.index||'').trim()){toast('Сначала сохраните заказ — индекс изменён');return;}
    if(!String(o.index||'').trim()){toast('Трек выдаётся только почтовым заказам — заполните индекс и сохраните');return;}
    tb.disabled=true;
    const r=await inbIssueTracks([o.id]);
    const x=(r.results||[])[0];
    if(x&&x.success){
      const f=ov.querySelector('#ic_track');if(f)f.value=x.barcode;
      tb.remove();toast('Трек-номер присвоен: '+x.barcode);
      if(S.tab==='ket_orders')drawInboundOrders();
    }else{tb.disabled=false;toast('Трек не присвоен: '+((x&&x.error)||r.error||'нет ответа'));}
  };
  // история и звонки — по нажатию: два запроса к базе, при открытии карточки они не нужны
  const ht=ov.querySelector('#ic_hist_toggle'),hb=ov.querySelector('#ic_hist');
  if(ht&&hb)ht.onclick=()=>{
    const open=hb.hidden;
    hb.hidden=!open;ht.setAttribute('aria-expanded',open?'true':'false');ht.classList.toggle('open',open);
    if(open)inbHistoryLoad(o,hb).then(()=>cpaHistDress(ov));
  };
  // в новой карточке история раскрыта сразу (макет владельца 23.12.2026); свернуть можно тем же заголовком
  if(ht&&hb)ht.onclick();
  const mb=ov.querySelector('#ic_match');
  if(mb)mb.onclick=()=>{ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();inboundMatchModal(id);};
  const rs=ov.querySelector('#ic_reset');
  if(rs)rs.onclick=async ev=>{ev.preventDefault();if(await inbCardReset(o)){ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();inbCardModal(id);}};
}
/* ЗАКАЗ ЗАКРЫВАЕТСЯ В ОЧЕРЕДИ ОБЗВОНА ПРИ «СОХРАНИТЬ» (09.12.2026, решение владельца): блок «Итог звонка»
   из карточки убран, его работу делает сохранение. Функция базы cpa_dial_close закрывает строки очереди этого
   заказа (состояние done, итог — нынешний статус посылки и дата доставки) и только у тех, кому открыт обзвон
   (руководитель, администратор, оператор обзвона); остальным — ноль, без ошибки. Сбой сохранению не мешает. */
async function inbDialClose(o){
  if(!o||!o.id)return 0;
  if(!((typeof cdCan==='function'&&cdCan())||(typeof cdIsOperator==='function'&&cdIsOperator())||(typeof inbIsLogist==='function'&&inbIsLogist())))return 0;
  try{const {data,error}=await sb.rpc('cpa_dial_close',{p_inbound:o.id});if(error)return 0;return (data&&data.queue_closed)||0;}catch(e){return 0;}
}
/* ДОСЫЛКА (24.12.2026, просьба отдела почты: «нужно создать заказ Адвертекс и отправить клиенту 1–2 упаковки»).
   Кнопки «Создать заказ» в Fullfilment нет: заказы присылают партнёры. Досылка создаётся из карточки прежнего заказа:
   клиент, телефон, адрес, индекс и тип доставки копируются из базы, поэтому номер показывать не нужно — он остаётся
   скрытым. Новый заказ числится за партнёром (source и inbound_partner_id его прямого подключения), в KET не уходит.
   external_id — D<наш ID>-<номер досылки>; ИП, трек и дату доставки ставят как любому новому заказу.
   Партнёры — только из списка: у остальных статусы уходят в их системы по номеру заказа, а досылки там нет. */
const INB_DOSYL_STAFF=['99906877'];   // Advertex
function inbDosylStaff(o){return String((o&&(o.sid||String(o.source||'').replace(/^api-/,'')))||'').trim();}
function inbDosylCan(o){return !!(o&&o.id)&&(isAdmin()||can('ket_orders','create'))&&INB_DOSYL_STAFF.includes(inbDosylStaff(o));}
async function inbDosylModal(o,closeCard){
  const staff=inbDosylStaff(o);
  const [ro,rp,ri]=await Promise.all([
    sb.from('inbound_orders').select('id,code,external_id,partner_ext_id,client,phone,phone2,address,city,index,ket_delivery,delivery_kind,delivery_eff,district_id').eq('id',o.id).single(),
    sb.from('inbound_partners').select('id,partner_name,source_code,warehouse_partner_id').eq('staff_no',staff).eq('is_active',true).maybeSingle(),
    sb.from('inbound_order_items').select('ket_sku,product_id,qty').eq('inbound_order_id',o.id)]);
  const src=ro.data,partner=rp.data;
  if(ro.error||rp.error||ri.error||!src||!partner){toast('Не удалось открыть досылку: '+dbErrText(ro.error||rp.error||ri.error||{message:'партнёр не найден'}));return;}
  const rw=await sb.from('products').select('id,name,ket_sku').eq('partner_id',partner.warehouse_partner_id).order('name');
  if(rw.error){toast('Не удалось загрузить товары: '+dbErrText(rw.error));return;}
  const prods=(rw.data||[]).filter(p=>productKetSkuList(p).length);
  const label=p=>`${p.name} · ${productKetSkuList(p)[0]}`;
  const items=(ri.data||[]).map(it=>({ket_sku:it.ket_sku,product_id:it.product_id,name:(prods.find(p=>p.id===it.product_id)||{}).name||it.ket_sku,was:+it.qty||1}));
  const mail=src.delivery_eff==='mail';
  showModal('Досылка клиенту · '+partner.partner_name,`
    <div class="hint" style="margin-bottom:12px">Новый заказ по заказу <b>${esc(src.code||'')}</b>. Телефон, адрес и доставка скопируются.<br>
      <b>${esc(src.client||'—')}</b> · ${mail?'почта, '+esc(src.index||'без индекса'):'курьер, '+esc(src.city||'')} · ${esc(src.address||'адреса нет')}</div>
    <div class="field full"><label>Что отправить (0 — не отправлять)</label>
      ${items.map((it,i)=>`<div class="inbc-item"><div><b>${esc(it.name)}</b><i>в заказе было: ${it.was}</i></div><input type="number" min="0" max="999" inputmode="numeric" value="0" data-dsq="${i}" style="width:84px"></div>`).join('')}</div>
    <div class="field full"><label>Другой товар партнёра</label><div style="display:flex;gap:8px">
      <input id="ds_prod" list="ds_list" placeholder="начните вводить название" style="flex:1"><input id="ds_qty" type="number" min="1" max="999" inputmode="numeric" value="1" style="width:84px"></div>
      <datalist id="ds_list">${prods.map(p=>`<option value="${esc(label(p))}"></option>`).join('')}</datalist></div>
    <div class="field"><label>К оплате получателем, ₸</label><input id="ds_sum" inputmode="numeric" value="0"></div>
    <div class="field full"><label>Комментарий</label><input id="ds_note" maxlength="300" value="${esc('Досылка к заказу '+(src.code||''))}"></div>`,async()=>{
    const list=[];
    const add=(sku,pid,qty)=>{const ex=list.find(x=>x.ket_sku===sku);if(ex)ex.qty+=qty;else list.push({ket_sku:sku,product_id:pid||null,qty,matched:!!pid});};
    for(const el of document.querySelectorAll('[data-dsq]')){
      const n=Number(el.value||0);
      if(!Number.isInteger(n)||n<0||n>999){toast('Количество — целое число от 0 до 999');return false;}
      if(n)add(items[+el.dataset.dsq].ket_sku,items[+el.dataset.dsq].product_id,n);
    }
    const nm=$('ds_prod').value.trim();
    if(nm){
      const p=prods.find(x=>label(x)===nm),n=Number($('ds_qty').value);
      if(!p){toast('Выберите товар из подсказки');return false;}
      if(!Number.isInteger(n)||n<1||n>999){toast('Количество — целое число от 1 до 999');return false;}
      add(productKetSkuList(p)[0],p.id,n);
    }
    if(!list.length){toast('Укажите, что отправить');return false;}
    const sum=Number(String($('ds_sum').value||'0').replace(/\s/g,'').replace(',','.'));
    if(!Number.isFinite(sum)||sum<0){toast('Сумма — число, не меньше нуля');return false;}
    // номер досылки — следующий по этому заказу; одинаковый номер база не примет (source + external_id)
    const prev=await sb.from('inbound_orders').select('external_id').eq('source',partner.source_code).like('external_id','D'+src.code+'-%');
    if(prev.error){toast(dbErrText(prev.error));return false;}
    const no=(prev.data||[]).reduce((m,x)=>Math.max(m,+String(x.external_id).split('-').pop()||0),0)+1;
    const row=await dbInsert('inbound_orders',{external_id:`D${src.code}-${no}`,partner_ext_id:`${src.partner_ext_id||src.external_id}-D${no}`,
      source:partner.source_code,inbound_partner_id:partner.id,client:src.client,phone:src.phone,phone2:src.phone2,address:src.address,city:src.city,index:src.index,
      ket_delivery:src.ket_delivery,delivery_kind:src.delivery_kind||(mail?'mail':'courier'),district_id:mail?null:src.district_id,
      price:sum,total_price:sum,offer:list.map(x=>`${x.ket_sku} - ${x.qty}`).join(', '),status:'1',call_status:1,send_status:'6',status_kz:'17',
      match_status:list.every(x=>x.matched)?'matched':'unmatched',comment:$('ds_note').value.trim()||null,raw:{staff_id:staff,dosyl_of:src.code}});
    if(!row)return false;
    const ins=await sb.from('inbound_order_items').insert(list.map(x=>({inbound_order_id:row.id,...x})));
    if(ins.error){
      const del=await sb.from('inbound_orders').delete().eq('id',row.id);
      toast(del.error?`Заказ ${row.code} создан без товаров — добавьте их в карточке`:'Досылка не создана: '+dbErrText(ins.error),7000);
      return !!del.error;
    }
    toast('Создан заказ '+row.code+' — найдите его по номеру, чтобы присвоить '+(mail?'ИП и трек':'дату и курьера'),8000);
    if(typeof closeCard==='function')closeCard();
    if(S.tab==='ket_orders'&&typeof drawInboundOrders==='function')drawInboundOrders();
  },{saveLabel:'Создать заказ'});
}
async function inbCardSave(o){
  const g=id=>{const el=$(id);return el?String(el.value||'').trim():'';};
  const client=g('ic_client'),city=g('ic_city'),address=g('ic_address'),track=g('ic_track'),ipId=g('ic_ip');
  let phone=g('ic_phone').replace(/\D/g,'');
  if(phone.length===10)phone='7'+phone;
  if(phone.length===11&&phone[0]==='8')phone='7'+phone.slice(1);
  if(phone.length!==11||phone[0]!=='7'){toast('Телефон: нужно 11 цифр, с семёрки');return false;}
  const index=g('ic_index');
  if(index&&!/^\d{6}$/.test(index)){toast('Индекс — шесть цифр (или пусто, если доставка курьерская)');return false;}
  const priceRaw=g('ic_price').replace(/\s/g,'').replace(',','.');
  const price=priceRaw===''?null:Number(priceRaw);
  if(price!=null&&(!Number.isFinite(price)||price<0)){toast('Сумма — число, не меньше нуля');return false;}
  const dday=g('ic_ddate');
  const sumOld=o.price!=null?+o.price:(o.total_price!=null?+o.total_price:null);
  // «Сумма итого»: пустое поле — «как сумма»
  const totalOld=o.total_price!=null?+o.total_price:null;
  const totalShown=totalOld!=null?totalOld:sumOld;                 // что стояло в поле при открытии
  const totalRaw=$('ic_total')?g('ic_total').replace(/\s/g,'').replace(',','.'):null;
  let total=totalRaw==null?totalShown:(totalRaw===''?price:Number(totalRaw));
  if(total!=null&&(!Number.isFinite(total)||total<0)){toast('Сумма итого — число, не меньше нуля');return false;}
  // доп. номер: пусто или полный номер
  let phone2=g('ic_phone2').replace(/\D/g,'');
  // «Заменить» нажали, а новый номер не вписали — остаётся прежний
  if(!phone2&&$('ic_phone2')&&$('ic_phone2').dataset.keep)phone2=String($('ic_phone2').dataset.keep).replace(/\D/g,'');
  if(phone2){
    if(phone2.length===10)phone2='7'+phone2;
    if(phone2.length===11&&phone2[0]==='8')phone2='7'+phone2.slice(1);
    if(phone2.length!==11||phone2[0]!=='7'){toast('Доп. номер: нужно 11 цифр, с семёрки (или оставьте пустым)');return false;}
  }
  // тип доставки: выбранный в карточке; если он совпал с тем, что даёт индекс, — отдельно не храним
  const dkSel=$('ic_dkind')?$('ic_dkind').value:'';
  if(dkSel==='mail'&&!index){toast('Почтовому заказу нужен индекс — шесть цифр');return false;}
  const dkNext=dkSel?(dkSel===inbAutoType(o)?null:dkSel):(o.delivery_kind||null);
  // состав заказа; товар, набранный в поле, но не добавленный кнопкой, добавляется сам
  const addTyped=$('ic_additem');
  if(addTyped&&String(addTyped.value||'').trim()&&typeof window._inbAddTyped==='function'&&!window._inbAddTyped())return false;
  const itemsLive=_inbCardItems?_inbCardItems.filter(x=>!x._del):null;
  const itemsDirty=!!_inbCardItems&&_inbCardItems.some(x=>x._del?!x._new:(x._new||x.qty!==x.qty0));
  if(itemsDirty&&!itemsLive.length){toast('В заказе должен остаться хотя бы один товар');return false;}
  const next={client:client||null,phone,city:city||null,address:address||null,index:index||null,
    kz_code:track||null,date_delivery:dday?dday+' 00:00:00':null,comment:g('ic_comment')||null};
  const patch={},changes=[];
  const show=v=>v==null||v===''?'—':String(v);
  Object.keys(next).forEach(k=>{
    const old=k==='date_delivery'?(inbDeliveryDay(o)?inbDeliveryDay(o)+' 00:00:00':null):(o[k]==null||o[k]===''?null:String(o[k]));
    if(old===next[k])return;
    patch[k]=next[k];
    changes.push({field:k,label:INB_FIELD_RU[k],old:k==='date_delivery'?show(inbDeliveryDay(o)&&fmtDate(inbDeliveryDay(o))):show(o[k]),new:k==='date_delivery'?show(dday&&fmtDate(dday)):show(next[k])});
  });
  if(price!==sumOld){patch.price=price;
    changes.push({field:'price',label:'Сумма',old:show(sumOld),new:show(price)});}
  // ИТОГ: вписали сами — пишем его. Не трогали, а он шёл вровень с суммой — идёт за суммой, как раньше;
  // итог со скидкой (отличался от суммы) правка суммы не затирает.
  if(total!==totalShown){
    if(total!==totalOld){patch.total_price=total;changes.push({field:'total_price',label:'Сумма итого',old:show(totalShown),new:show(total)});}
  }else if(price!==sumOld&&(totalOld==null||totalOld===sumOld)){patch.total_price=price;}
  // что из исправленного отправитель больше не должен перезаписывать
  const keep=new Set(Array.isArray(o.edited_fields)?o.edited_fields:[]);
  Object.keys(patch).forEach(k=>{if(INB_KEEP_FIELDS.includes(k))keep.add(k);});
  let edited=Object.keys(patch).length>0;
  if($('ic_phone2')&&(phone2||null)!==(o.phone2||null)){
    patch.phone2=phone2||null;
    changes.push({field:'phone2',label:'Доп. номер',old:show(o.phone2),new:show(phone2)});
  }
  if($('ic_dkind')&&dkNext!==(o.delivery_kind||null)){
    patch.delivery_kind=dkNext;
    const ru=k=>k==='mail'?'Почтовая':k==='courier'?'Курьерская':'по индексу';
    changes.push({field:'delivery_kind',label:'Тип доставки',old:ru(o.delivery_kind),new:ru(dkNext)});
  }
  if(itemsDirty){
    // отправитель при каждом обновлении заказа пересоздаёт состав; отметка "items" это отключает (receive-order)
    keep.add('items');edited=true;
    const ms=itemsLive.every(x=>x.matched&&x.product_id)?'matched':'unmatched';
    if(ms!==o.match_status)patch.match_status=ms;
    const txt=l=>l.map(x=>(inbItemName(x)||'?')+' × '+x.qty).join(', ');
    changes.push({field:'items',label:'Товары',old:txt(_inbCardItems.filter(x=>!x._new).map(x=>({...x,qty:x.qty0}))),new:txt(itemsLive)});
  }
  if((o.post_ip_id||'')!==ipId){
    const ip=(S.post_ips||[]).find(x=>x.id===ipId)||null;
    patch.post_ip_id=ip?ip.id:null;patch.sender_ip=ip?(ip.name||null):null;
    changes.push({field:'post_ip_id',label:'ИП',old:show(inbIpName(o)),new:show(ip&&ip.name)});
  }
  const pay=g('ic_pay')||null;
  if($('ic_pay')&&pay!==(String(o.pay_date||'').slice(0,10)||null)){
    patch.pay_date=pay;
    changes.push({field:'pay_date',label:'Дата оплаты',old:show(o.pay_date&&fmtDate(o.pay_date)),new:show(pay&&fmtDate(pay))});
  }
  const adm=g('ic_admin');
  if($('ic_admin')&&adm!==String(o.logist_admin||'').trim()){
    patch.logist_admin=adm||null;
    changes.push({field:'logist_admin',label:'Админ логистики',old:show(o.logist_admin),new:show(adm)});
  }
  const dsel=$('ic_district');
  if(dsel&&(dsel.value||null)!==(o.district_id||null)){
    const dn=id=>{const d=(S.districts||[]).find(x=>x.id===id);return d?(d.name||''):'';};
    patch.district_id=dsel.value||null;
    changes.push({field:'district_id',label:'Район города',old:show(dn(o.district_id)),new:show(dn(dsel.value))});
  }
  const cno=g('ic_cno');
  if($('ic_cno')&&inbCourierKey(cno)!==inbCourierKey(o.courier_no)){
    patch.courier_no=cno||null;
    changes.push({field:'courier_no',label:'Курьер',old:show(inbCourierLabel(o.courier_no)),new:show(inbCourierLabel(cno))});
  }
  Object.keys(EXTRA_STATUS_KINDS).forEach(k=>{
    const el=$('ic_x'+k),fld=EXTRA_STATUS_FIELD[k];
    if(!el)return;
    const nv=extraStatusNorm(k,el.value||null);        // «В работе» у проверки и контроля хранится пустым
    if(nv===(o[fld]||null))return;
    patch[fld]=nv;
    changes.push({field:fld,label:EXTRA_STATUS_KINDS[k],old:show(extraStatusName(extraStatusEff(k,o))),new:show(extraStatusName(nv||extraStatusDefaultId(k)))});
  });
  ['send_status','status_kz'].forEach(f=>{
    const el=$('ic_k'+f);if(!el||el.value==='')return;
    if(o[f]===undefined)return;                         // статус в карточку не загружен — вслепую не пишем (25.12.2026)
    const cur=o[f]==null?'':String(o[f]);
    if(el.value===cur)return;
    const nm=c=>c===''?'':(f==='send_status'?ketSendLabel(c):ketKzLabel(c));
    patch[f]=el.value;
    changes.push({field:f,label:f==='send_status'?'Статус отправки':'Статус посылки',old:show(nm(cur)),new:show(nm(el.value))});
  });
  const oper=g('ic_oper');
  if($('ic_oper')&&oper!==String(o.logistics_operator||'').trim()){
    patch.logistics_operator=oper||null;
    changes.push({field:'logistics_operator',label:'Оператор логистики',old:show(o.logistics_operator),new:show(oper)});
  }
  const st=$('ic_status');
  if(st&&(st.value||null)!==(o.order_status_id||null)){
    patch.order_status_id=st.value||null;
    changes.push({field:'order_status_id',label:'Статус заказа',old:show(inbOrderStatusName(o)),new:show((orderStatusObj(st.value)||{}).name)});
  }
  if(!changes.length){const qc=await inbDialClose(o);toast(qc?'Изменений нет · заказ закрыт в очереди обзвона':'Изменений нет');return true;}
  if(edited){patch.edited_fields=[...keep];patch.edited_at=new Date(nowMs()).toISOString();patch.edited_by_name=(S.me&&S.me.full_name)||'';}
  // .select — чтобы отличить запись от молчаливого отказа правила доступа (пустой ответ)
  let res;
  try{res=await sb.from('inbound_orders').update(patch).eq('id',o.id).select('id,sent_to_city_at,courier_status_id,courier_status_at,courier_time,logistics_operator,total_price');}
  catch(e){toast('Не сохранено: '+dbErrText(e));return false;}
  if(res.error||!(res.data||[]).length){toast('Не сохранено: '+(res.error?dbErrText(res.error):'нет прав или заказ удалён'));return false;}
  // время «отправлен в нас. пункт получателя» ставит база при смене статуса — берём её значение
  if(res.data[0].sent_to_city_at!==undefined)patch.sent_to_city_at=res.data[0].sent_to_city_at;
  // статус курьера и оператора логистики тоже могла поставить база («На доставку» → «УТОЧНИТЬ», закрепление заказа)
  ['courier_status_id','courier_status_at','courier_time','logistics_operator','total_price'].forEach(k=>{if(res.data[0][k]!==undefined)patch[k]=res.data[0][k];});
  Object.assign(o,patch);
  if(itemsDirty){
    const err=await inbItemsSave(o);
    if(err){toast('Заказ сохранён, но состав записан не полностью: '+err,7000);if(S.tab==='ket_orders')drawInboundOrders();return false;}
  }
  logAction('update','inbound_orders',{entity_id:o.id,entity_label:'Заказ CPA '+(o.code||o.external_id||''),changes});
  const qc=await inbDialClose(o);
  toast(qc?'Заказ сохранён · закрыт в очереди обзвона':'Заказ сохранён');
  if(S.tab==='ket_orders')drawInboundOrders();
  return true;
}
/* «Вернуть данные отправителя»: правки снимаются, поля берутся из последнего запроса
   отправителя (raw), и он снова может их обновлять. */
async function inbCardReset(o){
  if(!confirm('Вернуть данные, которые прислал отправитель?\n\nВаши правки клиента, телефона, адреса, суммы, трека и даты доставки будут заменены, и отправитель снова сможет их обновлять.'))return false;
  let raw=o.raw;
  if(!raw||typeof raw!=='object'){
    try{const r=await sb.from('inbound_orders').select('raw').eq('id',o.id).maybeSingle();raw=(r.data&&r.data.raw)||null;}catch(e){raw=null;}
  }
  if(!raw||typeof raw!=='object'){toast('Исходные данные отправителя не найдены');return false;}
  const s=v=>{const t=String(v==null?'':v).trim();return t||null;};
  const num=v=>v!=null&&v!==''&&Number.isFinite(Number(v))?Number(v):null;
  const price=num(raw.price);
  const patch={client:s(raw.name||raw.fio),phone:s(raw.phone),address:s(raw.addr),city:s(raw.city),index:s(raw.index),
    price,total_price:num(raw.total_price)!=null?num(raw.total_price):price,kz_code:s(raw.kz_code),date_delivery:s(raw.date_delivery),
    edited_fields:null,edited_at:null,edited_by_name:null};
  if(!patch.phone){toast('В данных отправителя нет телефона — возврат отменён');return false;}
  let res;
  try{res=await sb.from('inbound_orders').update(patch).eq('id',o.id).select('id');}
  catch(e){toast('Не удалось: '+dbErrText(e));return false;}
  if(res.error||!(res.data||[]).length){toast('Не удалось: '+(res.error?dbErrText(res.error):'нет прав'));return false;}
  Object.assign(o,patch);
  logAction('update','inbound_orders',{entity_id:o.id,entity_label:'Заказ CPA '+(o.code||o.external_id||'')+' · возвращены данные отправителя'});
  toast('Данные отправителя возвращены');
  if(S.tab==='ket_orders')drawInboundOrders();
  return true;
}

/* ---------- админ и оператор логистики — из ролей (04.12.2026) ----------
   Просьба владельца: «админ логистики» в CPA — сотрудники роли «Администратор логистики СРА трафик»,
   «оператор логистики» — роли «Оператор Логистики СРА трафика». Список отдаёт функция базы
   cpa_logistics_staff (db/129: только имя и вид, любому сотруднику); в заказ пишется имя текстом,
   как и раньше. Имя, уже стоящее у заказа, но не из роли, остаётся в списке отдельным пунктом. */
let _inbLogi=[],_inbLogiAt=0,_inbLogiBusy=null;
function inbLogiLoad(){
  if(Date.now()-_inbLogiAt<300000)return Promise.resolve(_inbLogi);
  if(_inbLogiBusy)return _inbLogiBusy;
  _inbLogiBusy=sb.rpc('cpa_logistics_staff').then(({data,error})=>{
    if(!error){_inbLogi=(data||[]).map(r=>({name:String(r.name||'').trim(),kind:r.kind})).filter(r=>r.name);_inbLogiAt=Date.now();}
    _inbLogiBusy=null;return _inbLogi;},()=>{_inbLogiBusy=null;return _inbLogi;});
  return _inbLogiBusy;
}
function inbLogiNames(kind){return [...new Set(_inbLogi.filter(r=>r.kind===kind).map(r=>r.name))].sort((a,b)=>a.localeCompare(b,'ru'));}
function inbLogiOptions(kind,cur){
  cur=String(cur||'').trim();
  const names=inbLogiNames(kind);
  return `<option value="">— нет —</option>`
    +(cur&&!names.includes(cur)?`<option value="${esc(cur)}" selected>${esc(cur)} (не из роли)</option>`:'')
    +names.map(n=>`<option value="${esc(n)}" ${n===cur?'selected':''}>${esc(n)}</option>`).join('');
}
const INB_LOGI_FIELD={admin:'logist_admin',operator:'logistics_operator'};
const INB_LOGI_LABEL={admin:'Админ логистики',operator:'Оператор логистики'};
function inbLogiCell(kind,o){
  const f=INB_LOGI_FIELD[kind],label=INB_LOGI_LABEL[kind],v=String(o[f]||'').trim();
  if(!inbCanEdit())return `<td data-label="${label}">${esc(v||'—')}</td>`;
  return `<td data-label="${label}"><div class="status-cell inb-lz" data-lz="l:${kind}" title="${label}: выбрать"><span class="inb-cellval${v?'':' is-empty'}">${v?esc(v):'— нет —'}</span></div></td>`;
}
async function inbLogiChange(sel,o,kind){
  const f=INB_LOGI_FIELD[kind],label=INB_LOGI_LABEL[kind];
  const old=String(o[f]||'').trim(),next=sel.value||'';
  if(old===next)return;
  sel.disabled=true;
  const ok=await inbSaveField(o,f,next||null,label,old,next);
  sel.disabled=false;
  if(!ok){sel.value=old;return;}
  const v=sel.parentElement.querySelector('.inb-cellval');
  if(v){v.textContent=next||'— нет —';v.classList.toggle('is-empty',!next);}
  toast(label+(next?': '+next:' снят'));
}

/* ---------- фильтр «Админ логистики»: несколько админов (05.12.2026) ---------- */
function inbAdminFilterLabel(){
  const a=inbFilter.admins||[];
  if(!a.length)return 'Админ логистики: все';
  const names=a.map(x=>x==='-'?'не назначен':x);
  return a.length===1?'Админ: '+names[0]:'Админы: '+a.length+' — '+names.join(', ');
}
async function inbAdminFilterPop(btn){
  await inbLogiLoad();
  const set=new Set(inbLogiNames('admin'));
  (S.inbound_orders||[]).forEach(o=>{const n=String(o.logist_admin||'').trim();if(n)set.add(n);});
  (inbFilter.admins||[]).forEach(n=>{if(n!=='-')set.add(n);});
  const roleNames=new Set(inbLogiNames('admin'));
  const list=[...set].sort((a,b)=>a.localeCompare(b,'ru')).map(n=>({id:n,name:n,html:esc(n)+(roleNames.has(n)?'':' <span class="inb-pp-city">· не из роли</span>')}));
  list.push({id:'-',name:'админ не назначен',html:'<i>— админ не назначен —</i>'});
  inbPickPop(btn,{list,picked:inbFilter.admins||[],placeholder:'Поиск по админам…',
    hint:'Отметьте одного или нескольких админов логистики — покажутся их заказы',
    apply:async ids=>{inbFilter.admins=ids;await inboundApplyFilterChange();drawInboundOrders();}});
}

/* ---------- админ логистики ---------- */
/* Колонка НАША (inbound_orders.logist_admin, db/91): отправитель такого поля не присылает.
   Это тот, кто у нас отвечает за заказ; имя пишется текстом. Подсказки — сотрудники (если их
   список загружен) и имена, уже стоящие у заказов на экране. */
function inbAdminNames(){
  const out=new Set();
  (S.inbound_orders||[]).forEach(o=>{const n=String(o.logist_admin||'').trim();if(n)out.add(n);});
  (S.profiles||[]).forEach(p=>{const n=String(p.full_name||'').trim();if(n&&p.role!=='courier')out.add(n);});
  return [...out].sort((a,b)=>a.localeCompare(b,'ru'));
}
/* «Назначить оператора логистики» (16.12.2026, просьба владельца для руководителя отдела): тот же список,
   что «Админ логистики», но поле logistics_operator. Операторам пункт не показывается — им база разрешает
   вписать только себя (inb_logist_own); перебить заказ на себя оператор может в карточке («Взять на себя»). */
function inbIsOperLogist(){
  if(isAdmin())return false;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  return !!r&&/^оператор\s+логист/i.test(String(r.name||''));
}
function inbAssignAdminModal(kind){
  kind=kind==='operator'?'operator':'admin';
  const F=INB_LOGI_FIELD[kind],L=INB_LOGI_LABEL[kind];
  if(!_inbLogiAt){inbLogiLoad().then(()=>inbAssignAdminModal(kind));return;}
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  showModal('Назначить '+(kind==='admin'?'админа':'оператора')+' логистики',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>${L}</label><select id="inbAdminName">${inbLogiOptions(kind,'')}</select></div>
    <div class="hint">${kind==='admin'?'Список — сотрудники роли «Администратор логистики».':'Список — сотрудники роли «Оператор логистики». Заказ перейдёт к выбранному оператору, даже если был закреплён за другим.'} «— нет —» снимает его у отмеченных заказов.</div>`,
    async()=>{
      const name=String($('inbAdminName').value||'').trim();
      if(!name&&!confirm('Снять «'+L+'» у отмеченных заказов?'))return false;
      let done=0,fail='';
      const changed=new Set();
      for(let i=0;i<ids.length;i+=200){
        const {data,error}=await sb.from('inbound_orders').update({[F]:name||null}).in('id',ids.slice(i,i+200)).select('id');
        if(error){fail=dbErrText(error);break;}
        (data||[]).forEach(r=>changed.add(r.id));
        done+=(data||[]).length;
      }
      (S.inbound_orders||[]).forEach(o=>{if(changed.has(o.id))o[F]=name||null;});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: ${L.toLowerCase()} «${name||'снят'}» — заказов ${done}`,meta:{count:done}});
      drawInboundOrders();
      if(fail){showInfo('Назначено не всем',`<div class="hint">Назначено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`${L} ${name?'назначен':'снят'}: ${done}`:'Ни один заказ не изменён');
      return true;
    },{mid:true});
}

/* ГАЛОЧКА ПРИМЕНЯЕТСЯ САМА (просьба владельца 04.12.2026: «не нажимая „Применить"»). Во всех окнах фильтров
   с галочками: отметили или сняли — через 350 мс отбор применяется, окно остаётся открытым, можно отмечать
   дальше. Кнопка «Применить» стала «Готово» (закрывает; если отбор ещё не ушёл — применяет и закрывает).
   Поиск по тексту в окне по-прежнему по Enter. */
function inbPopAuto(pop,apply,close){
  try{close.sticky=true;}catch(_){}   // перерисовка списка такое окно не закрывает (drawInboundOrders)
  const ok=pop.querySelector('.inb-city-foot .primary');
  let t=0,pending=false;
  if(ok){ok.textContent='Готово';ok.onclick=()=>{if(pending){clearTimeout(t);pending=false;apply();}else close();};}
  // «Выбрать все / Снять все»: действует на строки, видимые в списке (с учётом поиска)
  const list=pop.querySelector('.inb-city-list');
  if(list&&!pop.querySelector('.inb-allbar')){
    const bar=document.createElement('div');bar.className='inb-allbar';
    bar.innerHTML='<button type="button" class="btn sm ghost" data-inball="1">Выбрать все</button><button type="button" class="btn sm ghost" data-inball="0">Снять все</button>';
    list.parentNode.insertBefore(bar,list);
    bar.onclick=e=>{
      const b=e.target.closest('[data-inball]');if(!b)return;
      const on=b.dataset.inball==='1';let changed=null;
      list.querySelectorAll('input[type=checkbox]').forEach(ch=>{
        if(ch.disabled||ch.checked===on)return;
        ch.checked=on;if(typeof ch.onchange==='function')ch.onchange();changed=ch;
      });
      if(changed)changed.dispatchEvent(new Event('change',{bubbles:true}));
    };
  }
  pop.addEventListener('change',e=>{
    if(!e.target||e.target.type!=='checkbox')return;
    clearTimeout(t);pending=true;
    t=setTimeout(()=>{pending=false;window._inbPopQuiet=Date.now()+2500;apply(true);},350);
  });
}

/* ---------- фильтр «Город»: список городов с галочками и поиск ---------- */
/* Город у заказа CPA приходит текстом, как его написал отправитель («Алматы», «ALMATA»,
   «почта»), поэтому список собирает база по заказам выбранного периода (inb_city_list,
   db/91), без учёта регистра. Отметили города — отбор по ним; ничего не отметили и набрали
   текст — прежний поиск по части названия. Окно рисуется поверх страницы (fixed): внутри
   таблицы длинный список обрезался бы её краем. */
const _inbCityVariants=new Map();     // ключ (нижний регистр) → как город записан в базе
let _inbCityCache={key:'',list:null};
function inbCityVariantList(){
  return (inbFilter.cities||[]).flatMap(k=>_inbCityVariants.get(k)||[k]);
}
async function inbCityLoad(){
  const b=inboundQueryDateBounds();
  const key=JSON.stringify(b);
  if(_inbCityCache.key===key&&_inbCityCache.list)return _inbCityCache.list;
  const {data,error}=await sb.rpc('inb_city_list',{p_gte:b.gte||null,p_lt:b.lt||null});
  if(error)throw error;
  const list=(data||[]).map(r=>({key:String(r.key),label:String(r.label||r.key),n:+r.n||0,variants:Array.isArray(r.variants)?r.variants:[]}))
    .filter(c=>!inbKetIsKg(c.key));
  list.forEach(c=>_inbCityVariants.set(c.key,c.variants.length?c.variants:[c.label]));
  _inbCityCache={key,list};
  return list;
}
/* Окна фильтров CPA при прокрутке страницы раньше закрывались — жалоба владельца 05.12.2026
   («двигаю — пропадает»): колесо, дошедшее до конца списка, прокручивает страницу. Теперь окно
   остаётся открытым и едет вместе с кнопкой, а список прокрутку странице не отдаёт (CSS). */
function inbPopFollow(pop,anchor){
  const t0=anchor&&anchor.getBoundingClientRect?anchor.getBoundingClientRect().top:0;
  return ()=>{
    // после перерисовки раздела кнопка фильтра уже другая — находим её заново по id
    if(anchor&&!anchor.isConnected&&anchor.id)anchor=document.getElementById(anchor.id)||anchor;
    if(!anchor||!anchor.isConnected)return;
    const dy=anchor.getBoundingClientRect().top-t0;
    pop.style.transform=dy?`translateY(${Math.round(dy)}px)`:'';
  };
}
function inbCityFilterPop(th){
  const pop=document.createElement('div');
  pop.className='inb-city-pop';
  const r=th.getBoundingClientRect();
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-316))+'px';
  // места под заголовком мало — открываем вверх; высоту списка подгоняем под свободное место
  const below=window.innerHeight-r.bottom-12,above=r.top-12;
  const up=below<300&&above>below;
  if(up)pop.style.bottom=(window.innerHeight-r.top+4)+'px';else pop.style.top=(r.bottom+4)+'px';
  pop.style.maxHeight=Math.max(220,(up?r.top:window.innerHeight-r.bottom)-14)+'px'; // окно не уходит за край экрана, лишнее ужимает список (05.12.2026)
  const listMax=Math.max(120,Math.min(340,(up?above:below)-150));
  pop.innerHTML=`<input type="text" id="inbCityQ" placeholder="Поиск по «Город»…" value="${esc(inbColFilters.city||'')}">
    <div class="inb-city-hint">Отметьте города — или наберите часть названия и нажмите Enter</div>
    <div class="inb-city-list" id="inbCityList"><div class="hint" style="padding:10px">Загружаем города…</div></div>
    <div class="inb-city-foot"><button type="button" class="btn sm primary" id="inbCityApply">Применить</button>
      <button type="button" class="btn sm ghost" id="inbCityClear">Сбросить</button></div>`;
  document.body.appendChild(pop);
  const inp=pop.querySelector('#inbCityQ'),box=pop.querySelector('#inbCityList');
  box.style.maxHeight=listMax+'px';
  const picked=new Set(inbFilter.cities||[]);
  let list=[],fail='';
  const draw=()=>{
    const q=inp.value.trim().toLowerCase();
    const shown=list.filter(c=>!q||picked.has(c.key)||c.key.includes(q)||c.label.toLowerCase().includes(q));
    box.innerHTML=fail?`<div class="hint" style="padding:10px;color:var(--rust)">${esc(fail)}</div>`
      :shown.length?shown.map(c=>`<label class="excl-row"><input type="checkbox" data-city="${esc(c.key)}" ${picked.has(c.key)?'checked':''}><span>${esc(c.label)}</span><b>${c.n}</b></label>`).join('')
      :`<div class="hint" style="padding:10px">${list.length?'В списке такого города нет — нажмите Enter, поищем по части названия':'За выбранный период городов нет'}</div>`;
    box.querySelectorAll('[data-city]').forEach(ch=>ch.onchange=()=>{if(ch.checked)picked.add(ch.dataset.city);else picked.delete(ch.dataset.city);});
  };
  let closed=false;
  const _scr=inbPopFollow(pop,th);   // прокрутка страницы окно не закрывает — оно едет за кнопкой (05.12.2026)
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',_scr);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=async(keep)=>{
    if(picked.size){inbFilter.cities=[...picked];delete inbColFilters.city;}
    else{inbFilter.cities=[];const t=inp.value.trim();if(t)inbColFilters.city=t;else delete inbColFilters.city;}
    if(keep!==true)close();
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==th)close();}
  inp.oninput=draw;
  inp.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  pop.querySelector('#inbCityApply').onclick=apply;
  pop.querySelector('#inbCityClear').onclick=()=>{picked.clear();inp.value='';apply();};
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',_scr,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inbPopAuto(pop,apply,close);
  inp.focus();inp.select();
  inbCityLoad().then(l=>{list=l;if(!closed)draw();}).catch(e=>{fail='Список городов не загрузился: '+dbErrText(e)+'. Поиск по названию работает.';if(!closed)draw();});
}

/* ---------- фильтр «Город доставки» (тип доставки KET): тот же список с галочками, что был у «Города» ---------- */
/* Колонка называлась «Тип доставки KET»; 04.12.2026 владелец переименовал её в «Город доставки»,
   а прежнюю колонку «Город» убрал из грида. */
/* Просьба владельца 04.12.2026. Тип KET — «Почта» или код курьерского города (ALMATA, ASTANA-KURER…);
   список собирает база по заказам выбранного периода (inb_ket_delivery_list): тип, наш город рядом
   и число заказов. Отметили типы — отбор по ним (в запрос уходят все варианты записи); ничего не
   отметили и набрали текст — поиск по части названия, как у остальных столбцов. */
const _inbKetVariants=new Map();      // ключ (ВЕРХНИЙ регистр) → как тип записан в базе
let _inbKetCache={key:'',list:null};
function inbKetTypeVariantList(){
  return (inbFilter.ketTypes||[]).flatMap(k=>_inbKetVariants.get(k)||[k]);
}
/* Киргизские направления KET («БИШКЕК КУРЬЕР», «ОШ КУРЬЕР», «СУЗАК ПОЧТА»…) в фильтр «Город доставки»
   не выводим — просьба владельца 05.12.2026. Признак: кириллица и окончание « КУРЬЕР» / « ПОЧТА»;
   казахстанские коды KET латиницей, а наша «Почта» — одно слово. Заказы при этом не скрываются. */
function inbKetIsKg(k){k=String(k||'').trim().toUpperCase();return /[А-ЯЁ]/.test(k)&&/\s(КУРЬЕР|ПОЧТА)$/.test(k);}
/* Стоят другие фильтры — число заказов у города считается С НИМИ (просьба владельца 05.12.2026):
   по запросу-счётчику на город теми же условиями, что у списка, но без самого «Города доставки».
   Город, у которого по фильтрам заказов нет, в списке не показывается (кроме отмеченных). */
function inbKetOtherFilters(){
  const kt=inbFilter.ketTypes,kc=inbColFilters.ket_delivery;
  inbFilter.ketTypes=[];delete inbColFilters.ket_delivery;
  try{return inboundHasActiveFilters()||Object.keys(inbColFilters).some(k=>String(inbColFilters[k]||'').trim());}
  finally{inbFilter.ketTypes=kt;if(kc!=null)inbColFilters.ket_delivery=kc;}
}
async function inbKetCountFiltered(list){
  const kt=inbFilter.ketTypes,kc=inbColFilters.ket_delivery;
  let qs;
  inbFilter.ketTypes=[];delete inbColFilters.ket_delivery;
  try{
    qs=list.map(c=>()=>inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}))
      .in('ket_delivery',c.variants.length?c.variants:[c.label]));
    qs=qs.map(f=>f());                 // запросы собраны сейчас — с фильтрами без «Города доставки»
  }finally{inbFilter.ketTypes=kt;if(kc!=null)inbColFilters.ket_delivery=kc;}
  const out=[];
  for(let i=0;i<qs.length;i+=6){
    const res=await Promise.all(qs.slice(i,i+6));
    res.forEach((r,j)=>{if(r.error)throw r.error;out[i+j]=r.count||0;});
  }
  return list.map((c,i)=>({...c,n:out[i]})).sort((a,b)=>b.n-a.n||a.key.localeCompare(b.key));
}
async function inbKetTypeLoad(){
  const b=inboundQueryDateBounds();
  const other=inbKetOtherFilters();
  const key=JSON.stringify([b,other?[{...inbFilter,ketTypes:[]},{...inbColFilters,ket_delivery:''}]:0]);
  if(_inbKetCache.key===key&&_inbKetCache.list)return _inbKetCache.list;
  const {data,error}=await sb.rpc('inb_ket_delivery_list',{p_gte:b.gte||null,p_lt:b.lt||null});
  if(error)throw error;
  let list=(data||[]).map(r=>({key:String(r.key),label:String(r.label||r.key),n:+r.n||0,variants:Array.isArray(r.variants)?r.variants:[]}))
    .filter(c=>!inbKetIsKg(c.key));
  list.forEach(c=>_inbKetVariants.set(c.key,c.variants.length?c.variants:[c.label]));
  if(other){
    const picked=new Set(inbFilter.ketTypes||[]);
    list=(await inbKetCountFiltered(list)).filter(c=>c.n>0||picked.has(c.key));
    list.filtered=true;
  }
  // по алфавиту, а не по числу заказов (просьба владельца 09.12.2026)
  const filt=list.filtered;
  list=list.slice().sort((a,b)=>a.label.localeCompare(b.label,'ru',{sensitivity:'base'})||a.key.localeCompare(b.key));
  if(filt)list.filtered=true;
  _inbKetCache={key,list};
  return list;
}
function inbKetCityLabel(){
  const k=inbFilter.ketTypes||[];
  if(!k.length)return inbColFilters.ket_delivery?'Город доставки: «'+inbColFilters.ket_delivery+'»':'Город доставки: все';
  const lab=x=>{const c=(_inbKetCache.list||[]).find(c=>c.key===x);return c?c.label:x;};
  return k.length===1?'Город доставки: '+lab(k[0]):'Город доставки: '+k.length;
}
function inbKetTypeFilterPop(th){
  const pop=document.createElement('div');
  pop.className='inb-city-pop inb-pp-wide';
  const r=th.getBoundingClientRect();
  // шире и выше прежнего: название города не обрезается, список — по содержимому, до края экрана
  const pw=Math.min(440,window.innerWidth-16);pop.style.width=pw+'px';
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-pw-16))+'px';
  const below=window.innerHeight-r.bottom-12,above=r.top-12;
  const up=below<300&&above>below;
  if(up)pop.style.bottom=(window.innerHeight-r.top+4)+'px';else pop.style.top=(r.bottom+4)+'px';
  pop.style.maxHeight=Math.max(220,(up?r.top:window.innerHeight-r.bottom)-14)+'px'; // окно не уходит за край экрана, лишнее ужимает список (05.12.2026)
  const listMax=Math.max(160,(up?above:below)-200);
  pop.innerHTML=`<input type="text" id="inbKetQ" placeholder="Поиск по «Город доставки»…" value="${esc(inbColFilters.ket_delivery||'')}">
    <div class="inb-city-hint">Отметьте города — или наберите часть названия и нажмите Enter</div>
    <div class="inb-city-total" id="inbKetTotal"></div>
    <div class="inb-city-list" id="inbKetList"><div class="hint" style="padding:10px">Загружаем города доставки…</div></div>
    <div class="inb-city-foot"><button type="button" class="btn sm primary" id="inbKetApply">Применить</button>
      <button type="button" class="btn sm ghost" id="inbKetClear">Сбросить</button></div>`;
  document.body.appendChild(pop);
  const inp=pop.querySelector('#inbKetQ'),box=pop.querySelector('#inbKetList');
  box.style.maxHeight=listMax+'px';
  const picked=new Set(inbFilter.ketTypes||[]);
  let list=[],fail='';
  const draw=()=>{
    const q=inp.value.trim().toLowerCase();
    const shown=list.filter(c=>!q||picked.has(c.key)||c.key.toLowerCase().includes(q)||c.label.toLowerCase().includes(q));
    box.innerHTML=fail?`<div class="hint" style="padding:10px;color:var(--rust)">${esc(fail)}</div>`
      :shown.length?shown.map((c,i)=>`<label class="excl-row"><input type="checkbox" data-ket="${esc(c.key)}" ${picked.has(c.key)?'checked':''}><span><i class="inb-city-no">${i+1}.</i> ${esc(c.label)}</span><b>${c.n}</b></label>`).join('')
      :`<div class="hint" style="padding:10px">${list.length?'В списке такого города нет — нажмите Enter, поищем по части названия':'За выбранный период город доставки (тип доставки KET) ни у одного заказа не указан'}</div>`;
    const tot=pop.querySelector('#inbKetTotal');
    if(tot)tot.innerHTML=fail||!list.length?'':`Городов: <b>${list.length}</b>${shown.length!==list.length?` · найдено ${shown.length}`:''} · заказов: <b>${list.reduce((a,c)=>a+c.n,0)}</b>${list.filtered?' <span>— с учётом выбранных фильтров</span>':''}`;
    box.querySelectorAll('[data-ket]').forEach(ch=>ch.onchange=()=>{if(ch.checked)picked.add(ch.dataset.ket);else picked.delete(ch.dataset.ket);});
  };
  let closed=false;
  const _scr=inbPopFollow(pop,th);   // прокрутка страницы окно не закрывает — оно едет за кнопкой (05.12.2026)
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',_scr);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=async(keep)=>{
    if(picked.size){inbFilter.ketTypes=[...picked];delete inbColFilters.ket_delivery;}
    else{inbFilter.ketTypes=[];const t=inp.value.trim();if(t)inbColFilters.ket_delivery=t;else delete inbColFilters.ket_delivery;}
    if(keep!==true)close();
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==th)close();}
  inp.oninput=draw;
  inp.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  pop.querySelector('#inbKetApply').onclick=apply;
  pop.querySelector('#inbKetClear').onclick=()=>{picked.clear();inp.value='';apply();};
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',_scr,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inbPopAuto(pop,apply,close);
  inp.focus();inp.select();
  inbKetTypeLoad().then(l=>{list=l;if(!closed)draw();}).catch(e=>{fail='Список городов доставки не загрузился: '+dbErrText(e)+'. Поиск по названию работает.';if(!closed)draw();});
}

/* ---------- фильтр «Тип доставки»: курьерская / почтовая — тем же окном с галочками ---------- */
/* Просьба владельца 04.12.2026. Раньше по заголовку открывался выпадающий список внутри самого
   заголовка. Теперь то же окно, что у «Города доставки»: две строки с числом заказов за выбранный
   период (два запроса-счётчика без строк). Отмечена одна — отбор по ней; обе или ни одной — все.
   Значение то же, что у списка «тип доставки» над таблицей: inbFilter.delivery. */
function inbDeliveryFilterPop(th){
  const pop=document.createElement('div');
  pop.className='inb-city-pop';
  const r=th.getBoundingClientRect();
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-316))+'px';
  const below=window.innerHeight-r.bottom-12,above=r.top-12;
  if(below<220&&above>below)pop.style.bottom=(window.innerHeight-r.top+4)+'px';else pop.style.top=(r.bottom+4)+'px';
  const OPTS=[['courier','Курьерская'],['mail','Почтовая']];
  const picked=new Set(inbFilter.delivery?[inbFilter.delivery]:[]);
  const cnt={};
  pop.innerHTML=`<div class="inb-city-hint" style="margin-top:0">Отметьте тип доставки. Оба или ни одного — все заказы</div>
    <div class="inb-city-list" id="inbDlvList"></div>
    <div class="inb-city-foot"><button type="button" class="btn sm primary" id="inbDlvApply">Применить</button>
      <button type="button" class="btn sm ghost" id="inbDlvClear">Сбросить</button></div>`;
  document.body.appendChild(pop);
  const box=pop.querySelector('#inbDlvList');
  const draw=()=>{
    box.innerHTML=OPTS.map(([k,l])=>`<label class="excl-row"><input type="checkbox" data-dlv="${k}" ${picked.has(k)?'checked':''}><span>${l}</span><b>${cnt[k]==null?'…':cnt[k]}</b></label>`).join('');
    box.querySelectorAll('[data-dlv]').forEach(ch=>ch.onchange=()=>{if(ch.checked)picked.add(ch.dataset.dlv);else picked.delete(ch.dataset.dlv);});
  };
  let closed=false;
  const _scr=inbPopFollow(pop,th);   // прокрутка страницы окно не закрывает — оно едет за кнопкой (05.12.2026)
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',_scr);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=async(keep)=>{
    inbFilter.delivery=picked.size===1?[...picked][0]:'';
    if(keep!==true)close();
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==th)close();}
  pop.querySelector('#inbDlvApply').onclick=apply;
  pop.querySelector('#inbDlvClear').onclick=()=>{picked.clear();apply();};
  pop.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',_scr,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inbPopAuto(pop,apply,close);
  draw();
  // числа — за тот же период, что и список заказов; не посчитались — в строке остаётся «…»
  const b=inboundQueryDateBounds();
  OPTS.forEach(([k])=>{let q=sb.from('inbound_orders').select('id',{count:'exact',head:true}).eq('delivery_eff',k);
    if(b.gte)q=q.gte('created_at',b.gte);if(b.lt)q=q.lt('created_at',b.lt);
    q.then(({count,error})=>{if(error||closed)return;cnt[k]=count||0;draw();},()=>{});});
}

/* ---------- фильтр «Статус заказа СРА к/с»: несколько статусов разом ---------- */
/* Кнопка над таблицей открывает то же окно с галочками, что у «Города доставки»: поиск и список статусов
   раздела (одноимённые статусы курьерского и почтового набора стоят одной строкой). Отмечено несколько —
   заказы с любым из них. Выбранное лежит в inbFilter.orderStatus (id через запятую), см. js/15. */
function inbOrderStatusLabel(){
  const ids=inbOrderStatusPicked();
  if(!ids.length)return 'Статус заказа СРА к/с: все';
  const names=ids.map(id=>((S.orderStatuses||[]).find(x=>x.id===id)||{}).name||'').filter(Boolean);
  return names.length===1?'Статус: '+names[0]:'Статусы заказа: '+ids.length+(names.length?' — '+names.join(', '):'');
}
function inbOrderStatusPop(btn){
  if(_inbColFilterClose){_inbColFilterClose();_inbColFilterClose=null;}
  const pop=document.createElement('div');
  pop.className='inb-city-pop';
  const r=btn.getBoundingClientRect();
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-316))+'px';
  const below=window.innerHeight-r.bottom-12,above=r.top-12;
  const up=below<300&&above>below;
  if(up)pop.style.bottom=(window.innerHeight-r.top+4)+'px';else pop.style.top=(r.bottom+4)+'px';
  pop.style.maxHeight=Math.max(220,(up?r.top:window.innerHeight-r.bottom)-14)+'px'; // окно не уходит за край экрана, лишнее ужимает список (05.12.2026)
  const listMax=Math.max(120,Math.min(340,(up?above:below)-150));
  const list=orderStatusFilterList(false,'',{spa:true});
  // выбранное приводим к строкам списка по НАЗВАНИЮ: в фильтре мог лежать id одноимённого статуса другого набора
  const keyOf=id=>{const st=(S.orderStatuses||[]).find(x=>x.id===id);return st?statusNameKey(st):'';};
  const pickedKeys=new Set(inbOrderStatusPicked().map(keyOf).filter(Boolean));
  const picked=new Set(list.filter(x=>pickedKeys.has(statusNameKey(x))).map(x=>x.id));
  pop.innerHTML=`<input type="text" id="inbOstQ" placeholder="Поиск по статусам…">
    <div class="inb-city-hint">Отметьте один или несколько статусов. Заказы покажутся за все даты</div>
    <div class="inb-city-list" id="inbOstList"></div>
    <div class="inb-city-foot"><button type="button" class="btn sm primary" id="inbOstApply">Применить</button>
      <button type="button" class="btn sm ghost" id="inbOstClear">Сбросить</button></div>`;
  document.body.appendChild(pop);
  const inp=pop.querySelector('#inbOstQ'),box=pop.querySelector('#inbOstList');
  box.style.maxHeight=listMax+'px';
  const draw=()=>{
    const q=inp.value.trim().toLowerCase();
    const shown=list.filter(x=>!q||picked.has(x.id)||String(x.name||'').toLowerCase().includes(q));
    box.innerHTML=shown.length?shown.map(x=>`<label class="excl-row"><input type="checkbox" data-ost="${esc(x.id)}" ${picked.has(x.id)?'checked':''}><span>${esc(x.name||'—')}</span></label>`).join('')
      :`<div class="hint" style="padding:10px">${list.length?'Такого статуса нет':'Статусов нет — заведите их в «Настройках»'}</div>`;
    box.querySelectorAll('[data-ost]').forEach(ch=>ch.onchange=()=>{if(ch.checked)picked.add(ch.dataset.ost);else picked.delete(ch.dataset.ost);});
  };
  let closed=false;
  const _scr=inbPopFollow(pop,btn);   // прокрутка страницы окно не закрывает — оно едет за кнопкой (05.12.2026)
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',_scr);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=async(keep)=>{
    inbFilter.orderStatus=list.filter(x=>picked.has(x.id)).map(x=>x.id).join(',');
    if(keep!==true)close();
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==btn)close();}
  inp.oninput=draw;
  inp.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  pop.querySelector('#inbOstApply').onclick=apply;
  pop.querySelector('#inbOstClear').onclick=()=>{picked.clear();inp.value='';apply();};
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',_scr,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inbPopAuto(pop,apply,close);
  draw();inp.focus();
}

/* ---------- общее окно с галочками для фильтров над таблицей ---------- */
/* inbPickPop(якорь, {list:[{id,name,sub}], picked:[id], placeholder, hint, empty, apply(ids)}) — поиск и список
   с галочками, «Применить» и «Сбросить». Им пользуются «Партнёр» и «Статус курьера»; окна статусов выше
   написаны раньше и устроены так же. */
function inbPickPop(anchor,o){
  if(_inbColFilterClose){_inbColFilterClose();_inbColFilterClose=null;}
  const pop=document.createElement('div');
  pop.className='inb-city-pop';
  const r=anchor.getBoundingClientRect();
  // окно шире обычного, если строки длинные (курьер · номер · город); на узком экране — по ширине экрана
  const groups=o.groups||null;
  /* ОКНО С ГРУППАМИ (курьеры по городам) — В ДВЕ КОЛОНКИ (жалоба владельца 07.12.2026: «окошко с курьерами не
     видно»): группы слева столбиком со своей прокруткой, справа поиск и список. Раньше кнопки городов стояли
     НАД списком в четыре ряда, и на невысоком окне от списка оставалось две строки, а «Готово» уходило за край.
     На узком экране (уже 720 px) — по-прежнему в столбик. */
  const two=!!groups&&window.innerWidth>=720;
  const pw=Math.min((o.width||300)+(two?190:0),window.innerWidth-16);
  if(o.width||two){pop.style.width=pw+'px';pop.classList.add('inb-pp-wide');}
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-pw-16))+'px';
  /* ВЫСОТА: под кнопкой места хватает — окно под ней; не хватает — окно занимает экран по высоте и
     встаёт у нижнего края (кнопку может перекрыть). Лишнюю высоту ужимает только список. */
  const vh=window.innerHeight,want=Math.min(vh-16,two?600:560);
  const below=vh-r.bottom-12;
  const top=below>=Math.min(want,460)?r.bottom+4:Math.max(8,vh-8-want);
  pop.style.top=top+'px';
  pop.style.maxHeight=(vh-top-8)+'px';
  const list=o.list||[],picked=new Set(o.picked||[]);
  let grp='',srt='';
  const grpHtml=groups?`<div class="inb-pp-groups${two?' inb-pp-side':''}">${groups.map(g=>`<button type="button" class="inb-pp-grp${g.key===''?' on':''}" data-ppg="${esc(g.key)}"><span>${esc(g.label)}</span>${g.count!=null?` <i>${g.count}</i>`:''}</button>`).join('')}</div>`:'';
  pop.innerHTML=`${two?`<div class="inb-pp-two">${grpHtml}<div class="inb-pp-main">`:grpHtml}
    ${(o.presets&&o.presets.length)?`<div class="inb-pp-groups inb-pp-presets">${o.presets.map((g,i)=>`<button type="button" class="inb-pp-grp" data-ppp="${i}" title="${esc(g.title||'')}">${esc(g.label)} <i>${g.ids.length}</i></button>`).join('')}</div>`:''}
    <input type="text" class="inb-pp-q" placeholder="${esc(o.placeholder||'Поиск…')}">
    <div class="inb-city-hint">${esc(o.hint||'Отметьте одно или несколько')}</div>
    ${o.counts?'<div class="inb-city-total inb-pp-total">Считаем заказы…</div><div class="inb-pp-sort">Сортировать: <button type="button" class="inb-pp-grp on" data-pps="">по списку</button><button type="button" class="inb-pp-grp" data-pps="desc" title="Сначала курьеры, у кого заказов больше">больше ↓</button><button type="button" class="inb-pp-grp" data-pps="asc" title="Сначала курьеры, у кого заказов меньше">меньше ↑</button></div>':''}
    <div class="inb-city-list"></div>
    <div class="inb-city-foot"><button type="button" class="btn sm primary" data-pp="ok">Применить</button>
      <button type="button" class="btn sm ghost" data-pp="clear">Сбросить</button></div>${two?'</div></div>':''}`;
  document.body.appendChild(pop);
  const inp=pop.querySelector('.inb-pp-q'),box=pop.querySelector('.inb-city-list');
  box.style.maxHeight='none';     // высоту списка задаёт окно (flex), а не число
  const norm=v=>String(v||'').toLowerCase().replace(/ё/g,'е');
  const draw=()=>{
    const q=norm(inp.value.trim());
    let shown=list.filter(x=>(!grp||x.group===grp||picked.has(x.id))&&(!q||picked.has(x.id)||norm(x.name).includes(q)));
    // сортировка по числу заказов (просьба владельца 05.12.2026); при равенстве — прежний порядок
    if(srt)shown=shown.map((x,i)=>[x,i]).sort((A,B)=>((srt==='desc'?(B[0].n||0)-(A[0].n||0):(A[0].n||0)-(B[0].n||0)))||A[1]-B[1]).map(z=>z[0]);
    box.innerHTML=shown.length?shown.map(x=>`<label class="excl-row"><input type="checkbox" data-ppid="${esc(x.id)}" ${picked.has(x.id)?'checked':''}><span>${x.html||esc(x.name||'—')}</span>${x.n!=null?`<b class="${x.n?'':'inb-pp-zero'}">${x.n}</b>`:''}</label>`).join('')
      :`<div class="hint" style="padding:10px">${esc(list.length?'Ничего не найдено':(o.empty||'Список пуст'))}</div>`;
    box.querySelectorAll('[data-ppid]').forEach(ch=>ch.onchange=()=>{if(ch.checked)picked.add(ch.dataset.ppid);else picked.delete(ch.dataset.ppid);paintPresets();});
    paintPresets();
  };
  // кнопка-набор (например «Невыкуп курьера»): горит, когда отмечены все её статусы
  const presets=o.presets||[];
  function paintPresets(){pop.querySelectorAll('[data-ppp]').forEach(b=>{const g=presets[+b.dataset.ppp];b.classList.toggle('on',!!g&&g.ids.length>0&&g.ids.every(id=>picked.has(id)));});}
  let closed=false;
  const _scr=inbPopFollow(pop,anchor);   // прокрутка страницы окно не закрывает — оно едет за кнопкой (05.12.2026)
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',_scr);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=(keep)=>{const ids=list.filter(x=>picked.has(x.id)).map(x=>x.id);if(keep!==true)close();o.apply(ids);};
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==anchor)close();}
  inp.oninput=draw;
  inp.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  pop.querySelector('[data-pp="ok"]').onclick=apply;
  pop.querySelector('[data-pp="clear"]').onclick=()=>{picked.clear();inp.value='';apply();};
  pop.querySelectorAll('[data-pps]').forEach(b=>b.onclick=()=>{srt=b.dataset.pps;pop.querySelectorAll('[data-pps]').forEach(x=>x.classList.toggle('on',x===b));draw();});
  // нажатие на набор отмечает все его строки разом; повторное — снимает их
  pop.querySelectorAll('[data-ppp]').forEach(b=>b.onclick=()=>{
    const g=presets[+b.dataset.ppp];if(!g||!g.ids.length)return;
    const all=g.ids.every(id=>picked.has(id));
    g.ids.forEach(id=>{if(all)picked.delete(id);else picked.add(id);});
    draw();
    const ch=box.querySelector('input[type=checkbox]');
    if(ch)ch.dispatchEvent(new Event('change',{bubbles:true}));else apply(true);   // применяется само, как галочки
  });
  pop.querySelectorAll('[data-ppg]').forEach(b=>b.onclick=()=>{grp=b.dataset.ppg;pop.querySelectorAll('[data-ppg]').forEach(x=>x.classList.toggle('on',x===b));draw();});
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',_scr,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inbPopAuto(pop,apply,close);
  draw();inp.focus();
  if(o.counts)o.counts().then(m=>{
    if(closed)return;
    list.forEach(x=>{x.n=m.map[x.id]!=null?m.map[x.id]:0;});
    const t=pop.querySelector('.inb-pp-total');
    if(t)t.innerHTML=`${esc(o.countLabel||'Строк')}: <b>${list.filter(x=>x.n>0).length}</b> · заказов: <b>${list.reduce((a,x)=>a+(x.n||0),0)}</b>${m.filtered?' <span>— с учётом выбранных фильтров</span>':''}`;
    draw();
  }).catch(e=>{const t=pop.querySelector('.inb-pp-total');if(t)t.textContent='Число заказов не посчиталось: '+dbErrText(e);});
}
/* ---------- фильтр «Партнёр»: несколько партнёров ---------- */
function inbPartnerLabel(){
  const ids=inbPartnerPicked();
  if(!ids.length)return 'Все партнёры';
  const names=ids.map(id=>((S.warehouse_partners||[]).find(p=>p.id===id)||{}).name||'').filter(Boolean);
  return names.length===1?'Партнёр: '+names[0]:'Партнёры: '+ids.length+(names.length?' — '+names.join(', '):'');
}
function inbPartnerPop(btn){
  const list=[...(S.warehouse_partners||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru')).map(p=>({id:p.id,name:p.name||'—'}));
  inbPickPop(btn,{list,picked:inbPartnerPicked(),placeholder:'Поиск по партнёрам…',
    hint:'Отметьте одного или нескольких партнёров — покажутся заказы любого из них',
    empty:'Партнёров нет — заведите их в «Партнёры» → «CPA трафик»',
    apply:async ids=>{inbFilter.partner=ids.join(',');await inboundApplyFilterChange();drawInboundOrders();}});
}
/* ---------- фильтр «Статус курьера»: несколько статусов ---------- */
function inbCourierStLabel(){
  const ids=inbCourierStPicked();
  if(!ids.length)return 'Статус курьера: все';
  const same=inbCourierStPresets().find(g=>ids.length===g.ids.length&&g.ids.every(id=>ids.includes(id)));
  if(same)return 'Статус курьера: '+same.label+' ('+same.ids.length+')';
  const names=ids.map(id=>id==='-none'?'без статуса':((extraStatusObj(id)||{}).name||'')).filter(Boolean);
  return names.length===1?'Статус курьера: '+names[0]:'Статус курьера: '+ids.length+(names.length?' — '+names.join(', '):'');
}
function inbCourierStPop(btn){
  const list=extraStatusList('courier').map(s=>({id:s.id,name:s.name||'—'}));
  list.push({id:'-none',name:'без статуса курьера',html:'<i>— без статуса курьера —</i>'});
  inbPickPop(btn,{list,picked:inbCourierStPicked(),placeholder:'Поиск по статусам курьера…',
    presets:inbCourierStPresets(),
    hint:'Отметьте один или несколько статусов — покажутся заказы с любым из них',
    apply:async ids=>{inbFilter.courierStatus=ids.join(',');await inboundApplyFilterChange();drawInboundOrders();}});
}

/* ---------- «Статус проверки» и «Статус контроля»: выборка по нажатию на заголовок колонки (06.12.2026) ----------
   То же окно с галочками, что у «Статуса курьера». Пустое поле у заказа — это «В работе» (extraStatusDefaultId),
   поэтому строка «В работе» находит и заказы, где статус не ставили; если такого статуса в справочнике нет —
   в списке есть «без статуса». Выбор лежит в inbFilter.xcheck / xcontrol, отбор считает база. */
function inbXStatusPop(th,kind){
  const title=EXTRA_STATUS_KINDS[kind]||'Статус';
  const def=extraStatusDefaultId(kind);
  const list=extraStatusList(kind).map(s=>({id:s.id,name:s.name||'—'}));
  if(!def)list.push({id:'-none',name:'без статуса',html:'<i>— без статуса —</i>'});
  inbPickPop(th,{list,picked:inbXPicked(kind),placeholder:'Поиск: '+title.toLowerCase()+'…',
    hint:'Отметьте один или несколько статусов — покажутся заказы с любым из них'+(def?'. «'+(extraStatusName(def)||'В работе')+'» — это и заказы, где статус ещё не ставили':''),
    apply:async ids=>{
      inbFilter['x'+kind]=ids.slice();
      delete inbColFilters[kind+'_status'];   // прежний поиск по тексту в этой колонке больше не действует
      await inboundApplyFilterChange();drawInboundOrders();
    }});
}

/* ---------- «Район города»: выборка по нажатию на заголовок колонки (просьба владельца 08.12.2026) ----------
   То же окно с галочками: города слева, районы справа, у каждого района — число заказов с учётом остальных фильтров.
   Выбор лежит в inbFilter.districts (id районов, '-none' — район не указан), отбирает база. */
function inbDistrictFilterPop(th){
  const cityOf=d=>{const c=(S.cities||[]).find(x=>x.id===d.city_id);return c?(c.name||'—'):'Город не указан';};
  const list=districtsOf('cpa','').map(d=>({id:d.id,name:(d.name||'—')+' · '+cityOf(d),group:cityOf(d),
      html:`${esc(d.name||'—')} <span class="inb-pp-city">· ${esc(cityOf(d))}</span>`}))
    .sort((a,b)=>a.group.localeCompare(b.group,'ru')||a.name.localeCompare(b.name,'ru'));
  const cc={};list.forEach(x=>{cc[x.group]=(cc[x.group]||0)+1;});
  const top=['Астана','Алматы'],ord=k=>top.indexOf(k)<0?9:top.indexOf(k);
  const cities=Object.keys(cc).sort((a,b)=>ord(a)-ord(b)||a.localeCompare(b,'ru'));
  const groups=cities.length>1?[{key:'',label:'Все города',count:list.length},...cities.map(k=>({key:k,label:k,count:cc[k]}))]:null;
  list.push({id:'-none',name:'район не указан',html:'<i>— район не указан —</i>'});
  inbPickPop(th,{list,groups,width:380,counts:()=>inbDistrictCounts(list),countLabel:'Районов с заказами',picked:inbDistrictPicked(),placeholder:'Поиск по районам…',
    hint:'Отметьте один или несколько районов — покажутся заказы любого из них',
    empty:'Районов нет — заведите их в «Настройках» → «Районы»',
    apply:async ids=>{
      inbFilter.districts=ids.slice();
      delete inbColFilters.district;          // прежний поиск по тексту в этой колонке больше не действует
      await inboundApplyFilterChange();drawInboundOrders();
    }});
}
// сколько заказов в каждом районе — с учётом остальных фильтров, но без самого фильтра района
async function inbDistrictCounts(list){
  const sv=inbFilter.districts,svc=inbColFilters.district;let qs;
  inbFilter.districts=[];delete inbColFilters.district;
  const filtered=inboundHasActiveFilters()||Object.keys(inbColFilters).some(k=>String(inbColFilters[k]||'').trim());
  try{
    qs=list.map(x=>{
      const q=inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}));
      return x.id==='-none'?q.is('district_id',null):q.eq('district_id',x.id);
    });
  }finally{inbFilter.districts=sv;if(svc!=null)inbColFilters.district=svc;}
  const map={};
  for(let i=0;i<qs.length;i+=4){
    const res=await Promise.all(qs.slice(i,i+4));
    res.forEach((r,j)=>{if(r.error)throw r.error;map[list[i+j].id]=r.count||0;});
  }
  return {map,filtered};
}

/* «ИП ДЛЯ ПОЧТЫ» (09.12.2026, просьба владельца): окно с галочками по нажатию на заголовок «Отправитель ИП» и кнопкой
   над таблицей. Все ИП справочника «ИП для Почты» и строка «ИП не указан»; у каждого — заказов с учётом остальных фильтров. */
function inbPostIpLabel(){
  const pk=inbPostIpPicked();if(!pk.length)return 'ИП для Почты: все';
  if(pk.length===1){if(pk[0]==='-none')return 'ИП для Почты: не указан';const ip=(S.post_ips||[]).find(x=>x.id===pk[0]);return 'ИП: '+((ip&&ip.name)||'—');}
  return 'ИП для Почты: '+pk.length;
}
async function inbPostIpCounts(list){
  const sv=inbFilter.postIps;let qs;
  inbFilter.postIps=[];
  const filtered=inboundHasActiveFilters()||Object.keys(inbColFilters).some(k=>String(inbColFilters[k]||'').trim());
  try{
    qs=list.map(x=>{
      const q=inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}));
      return x.id==='-none'?q.is('post_ip_id',null):q.eq('post_ip_id',x.id);
    });
  }finally{inbFilter.postIps=sv;}
  const map={};
  for(let i=0;i<qs.length;i+=4){
    const res=await Promise.all(qs.slice(i,i+4));
    res.forEach((r,j)=>{if(r.error)throw r.error;map[list[i+j].id]=r.count||0;});
  }
  return {map,filtered};
}
function inbPostIpPop(th){
  const list=[...(S.post_ips||[])].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru')).map(x=>({id:x.id,name:x.name||'—'}));
  list.unshift({id:'-none',name:'ИП не указан',html:'<i>— ИП не указан —</i>'});
  inbPickPop(th,{list,width:360,counts:()=>inbPostIpCounts(list),countLabel:'ИП с заказами',picked:inbPostIpPicked(),placeholder:'Поиск: ИП…',
    hint:'ИП приходит из отправителя KET (или выбран у нас). Отметьте один или несколько; «ИП не указан» — заказы без ИП',
    apply:async ids=>{inbFilter.postIps=ids.slice();await inboundApplyFilterChange();drawInboundOrders();}});
}

/* «Статус почты» (post_status из KET) — список с галочками по нажатию на заголовок колонки. Значений три,
   их задаёт KET; если придёт новое, оно видно в гриде, а в список попадёт после добавления сюда. */
const INB_POST_STATUSES=['Принятие на почте','Возврат по системе','Принятие на складе'];
function inbPostStatusPop(th){
  const list=INB_POST_STATUSES.map(n=>({id:n,name:n}));
  inbPostPicked().forEach(n=>{if(n!=='-none'&&!INB_POST_STATUSES.includes(n))list.push({id:n,name:n});});
  list.push({id:'-none',name:'нет статуса почты',html:'<i>— нет статуса почты —</i>'});
  inbPickPop(th,{list,picked:inbPostPicked(),placeholder:'Поиск: статус почты…',
    hint:'Статус почты приходит из KET: принято ли отправление на почте, вернулось ли. Отметьте один или несколько',
    apply:async ids=>{inbFilter.postStatus=ids.slice();await inboundApplyFilterChange();drawInboundOrders();}});
}

/* ---------- «НЕВЫКУП КУРЬЕРА» И «РЕЕСТР НЕВЫКУПЛЕННЫХ ЗАКАЗОВ» (05.12.2026) ----------
   Просьба владельца: набор статусов курьера «невыкуп» (НД, ОД, ОД оплатить, ОТКАЗ, ОТКАЗ проплатить,
   ОПЛ располовинен, ОПЛ дальний располовинен, ВЫЕЗД ДВАЖДЫ РАСПОЛ, ПЕРЕНОС, ПЕРЕНОС ОПЛАТИТЬ) — одной
   кнопкой в фильтре и реестром в «Действии». Какие статусы входят в набор, решает отметка
   extra_statuses.nobuy («Невыкуп курьера» в карточке статуса курьера), а не список в коде.
   РЕЕСТР: отмечены заказы галочками — берутся отмеченные; не отмечены — ВСЕ заказы по текущим
   фильтрам, со всех страниц. В файл идут только заказы со статусом из набора. Телефона клиента в
   реестре нет вовсе (и у администратора); товар обязателен — не прочитался состав, реестр не
   формируется. */
function inbNobuyIds(){return extraStatusList('courier').filter(s=>s.nobuy).map(s=>s.id);}
/* «ОПЛ ОБЩИЕ» (06.12.2026) — второй набор статусов курьера одной кнопкой в фильтре: все оплаченные
   (ОПЛ…, ВЫЕЗД ДВАЖДЫ…) по списку владельца. Набор — отметка extra_statuses.opl_common («ОПЛ Общие»
   в карточке статуса курьера), а не список в коде. */
function inbOplCommonIds(){return extraStatusList('courier').filter(s=>s.opl_common).map(s=>s.id);}
// наборы для окна фильтра и подписи на кнопке
function inbCourierStPresets(){
  const out=[];
  const op=inbOplCommonIds();if(op.length)out.push({label:'ОПЛ Общие',ids:op,title:'Отметить все статусы с отметкой «ОПЛ Общие» (она ставится в карточке статуса в «Настройках»)'});
  if(op.length){const no=extraStatusList('courier').filter(s=>!s.opl_common).map(s=>s.id).concat('-none');
    out.push({label:'Не оплаченные',ids:no,title:'Отметить все статусы курьера, КРОМЕ «ОПЛ Общие», и заказы без статуса курьера'});}
  const nb=inbNobuyIds();if(nb.length)out.push({label:'Невыкуп курьера',ids:nb,title:'Отметить все статусы с отметкой «Невыкуп курьера» (она ставится в карточке статуса в «Настройках»)'});
  return out;
}
const INB_NOBUY_MAX=20000;
async function inbNobuyRows(){
  const ids=inbNobuyIds(),set=new Set(ids);
  if(inbSelected.size){
    const rows=await inbSelectedRowsFull();
    return {rows:rows.filter(o=>set.has(o.courier_status_id)),from:'sel',of:rows.length};
  }
  const lazy=!S.inbound_full_loaded&&!inboundNeedsFullLoad()&&!(typeof inbBulkOn==='function'&&inbBulkOn());
  if(!lazy){const all=filteredInbound();return {rows:all.filter(o=>set.has(o.courier_status_id)),from:'filter',of:all.length};}
  const out=[];
  for(let a=0;a<INB_NOBUY_MAX;a+=1000){
    const r=await inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('*')).in('courier_status_id',ids)
      .order('created_at',{ascending:false}).order('id',{ascending:false}).range(a,a+999));
    if(r.error)throw r.error;
    (r.data||[]).forEach(o=>{delete o.raw;delete o.inbound_order_items;out.push(o);});
    if(!r.data||r.data.length<1000)break;
  }
  return {rows:out,from:'filter',of:null};
}
let _inbNobuyBusy=false;
async function inbNobuyRegistry(){
  if(_inbNobuyBusy)return;
  if(!window.XLSX){toast('Библиотека Excel ещё загружается, попробуйте снова');return;}
  if(!inbNobuyIds().length){waBlockModal('Набор «Невыкуп курьера» пуст','Ни у одного статуса курьера не стоит отметка «Невыкуп курьера». Она ставится в «Настройках» → «Статус курьера» → карточка статуса. Если отметки там нет вовсе — обновите страницу.');return;}
  _inbNobuyBusy=true;
  toast('Собираем реестр невыкупленных заказов…',20000);
  try{
    let got;
    try{got=await inbNobuyRows();}catch(e){toast('Не удалось прочитать заказы: '+dbErrText(e),7000);return;}
    const rows=got.rows;
    if(!rows.length){
      waBlockModal('Невыкупленных заказов нет',got.from==='sel'
        ?`Среди отмеченных заказов (${got.of}) нет ни одного со статусом курьера из набора «Невыкуп курьера».`
        :'По текущим фильтрам нет заказов со статусом курьера из набора «Невыкуп курьера». Проверьте даты и остальные фильтры.');
      return;
    }
    // товар обязателен: без состава реестр не делаем
    const itemsOk=await inbEnsureItems(rows);
    if(!itemsOk){waBlockModal('Реестр не сформирован','Не удалось прочитать состав заказов, а без товара реестр не нужен. Попробуйте ещё раз через минуту.');return;}
    refreshInboundLookups();
    try{await inbCourierDirLoad();}catch(e){}
    const L=typeof _inboundLookups!=='undefined'&&_inboundLookups?_inboundLookups.productById:null;
    const prod=id=>id?(L?L.get(id):(S.products||[]).find(x=>x.id===id)):null;
    const cour=o=>String(o.courier_no||'').trim()?inbCourierLabel(o.courier_no):'курьер не назначен';
    const sorted=[...rows].sort((a,b)=>cour(a).localeCompare(cour(b),'ru')
      ||extraStatusName(a.courier_status_id).localeCompare(extraStatusName(b.courier_status_id),'ru')
      ||String(b.created_at||'').localeCompare(String(a.created_at||'')));
    const head=['№','Курьер','Статус курьера','Статус поставлен','Внутренний ID','Внешний ID партнёра','Партнёр','Клиент','Город доставки','Адрес','Товар','Кол-во товаров','Сумма итого','Дата доставки','Дата добавления','Комментарий курьера','Комментарий'];
    const aoa=[head];let noGoods=0,sum=0;
    const goods=new Map(),byC=new Map();
    sorted.forEach((o,i)=>{
      const items=inboundItemsFor(o.id);
      let txt=inbGoodsText(o),qty=items.reduce((a,it)=>a+(+it.qty||1),0);
      if(!txt){txt=String(o.offer||'').trim();if(!txt){txt='товар не указан';noGoods++;}}
      const shop=inboundOrderShopLabel(o)||'';
      items.forEach(it=>{
        const p=prod(it.product_id),nm=(p&&p.name)||it.ket_sku||'?',k=nm+'|'+shop;
        const g=goods.get(k)||{name:nm,shop,qty:0,orders:new Set()};
        g.qty+=(+it.qty||1);g.orders.add(o.id);goods.set(k,g);
      });
      const amt=+inbTotalSum(o)||0;sum+=amt;
      const c=cour(o),bc=byC.get(c)||{n:0,sum:0,qty:0};bc.n++;bc.sum+=amt;bc.qty+=qty;byC.set(c,bc);
      const dd=inbDeliveryDay(o);
      aoa.push([i+1,c,extraStatusName(o.courier_status_id),o.courier_status_at?fmtDateTime(o.courier_status_at):'',
        o.code||'',o.partner_ext_id||'',shop,o.client||'',o.city||o.ket_delivery||'',o.address||'',txt,qty||'',amt||'',
        dd?fmtDate(dd):'',o.created_at?fmtDateTime(o.created_at):'',o.courier_note||'',o.comment||'']);
    });
    aoa.push([]);aoa.push(['','','','','','','','','','','Итого заказов: '+sorted.length,'',sum]);
    const wb=XLSX.utils.book_new();
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(aoa,6,60);
    XLSX.utils.book_append_sheet(wb,ws,'Невыкуп');
    // свод по товарам — что должно вернуться на склад
    const ga=[['Товар','Партнёр','Кол-во','Заказов']];
    [...goods.values()].sort((a,b)=>b.qty-a.qty||a.name.localeCompare(b.name,'ru')).forEach(g=>ga.push([g.name,g.shop,g.qty,g.orders.size]));
    const wg=XLSX.utils.aoa_to_sheet(ga);if(typeof xlsxAutoCols==='function')wg['!cols']=xlsxAutoCols(ga,8,60);
    XLSX.utils.book_append_sheet(wb,wg,'Товары');
    const ca=[['Курьер','Заказов','Товаров','Сумма итого']];
    [...byC.entries()].sort((a,b)=>b[1].n-a[1].n).forEach(([k,v])=>ca.push([k,v.n,v.qty,v.sum]));
    const wc=XLSX.utils.aoa_to_sheet(ca);if(typeof xlsxAutoCols==='function')wc['!cols']=xlsxAutoCols(ca,8,50);
    XLSX.utils.book_append_sheet(wb,wc,'По курьерам');
    XLSX.writeFile(wb,`Реестр_невыкуп_${localToday()}.xlsx`);
    const skipped=got.from==='sel'&&got.of>rows.length?` · из отмеченных ${got.of} остальные не в наборе «Невыкуп»`:'';
    toast(`Реестр невыкупленных: ${sorted.length} ${sorted.length>=INB_NOBUY_MAX?'(предел — сузьте фильтр) ':''}${got.from==='sel'?'из отмеченных':'по текущим фильтрам'}${skipped}${noGoods?` · без товара в заказе: ${noGoods}`:''}`,7000);
    logAction('export','inbound_orders',{entity_label:'Реестр невыкупленных заказов: '+sorted.length,meta:{count:sorted.length,from:got.from}});
  }finally{_inbNobuyBusy=false;}
}

/* ---------- фильтр «Курьер»: несколько курьеров (05.12.2026) ---------- */
function inbCourierNoLabel(){
  const cp=inbCourierNoPicked();
  if(!cp.length)return 'Курьер: все';
  const names=cp.map(k=>k==='-'?'не назначен':inbCourierLabel(k));
  return cp.length===1?'Курьер: '+names[0]:'Курьеры: '+cp.length+' — '+names.join(', ');
}
async function inbCourierNoPop(btn){
  await inbCourierDirLoad();
  const list=[..._inbCourierDir].sort((a,b)=>(Number(a.no)||0)-(Number(b.no)||0))
    .map(c=>({id:String(c.no),name:(c.name||('№ '+c.no))+' · № '+c.no+(c.city?' · '+c.city:''),group:c.city||'-',
      html:`${esc(c.name||('№ '+c.no))} · № ${esc(c.no)} <span class="inb-pp-city">· ${esc(c.city||'город не указан')}</span>`}));
  // города прикрепления курьеров (город в карточке сотрудника) — кнопками над списком; Астана и Алматы первыми
  const cc={};list.forEach(x=>{cc[x.group]=(cc[x.group]||0)+1;});
  const top=['Астана','Алматы'],ord=k=>top.indexOf(k)<0?9:top.indexOf(k);
  const cities=Object.keys(cc).filter(k=>k!=='-').sort((a,b)=>ord(a)-ord(b)||a.localeCompare(b,'ru'));
  const groups=[{key:'',label:'Все города',count:list.length},...cities.map(k=>({key:k,label:k,count:cc[k]})),...(cc['-']?[{key:'-',label:'Город не указан',count:cc['-']}]:[])];
  inbCourierNoPicked().forEach(k=>{if(k!=='-'&&!list.some(x=>x.id===k))list.push({id:k,name:'№ '+k});});
  list.push({id:'-',name:'курьер не назначен',html:'<i>— курьер не назначен —</i>'});
  inbPickPop(btn,{list,groups,width:440,counts:()=>inbCourierCounts(list),countLabel:'Курьеров с заказами',picked:inbCourierNoPicked(),placeholder:'Поиск по курьерам…',
    hint:'Отметьте одного или нескольких курьеров — покажутся их заказы за любые даты',
    empty:'Курьеров нет — номер курьера задаётся в карточке сотрудника',
    apply:async ids=>{inbFilter.courierNo=ids.join(',');await inboundApplyFilterChange();drawInboundOrders();}});
}

/* Сколько заказов у каждого курьера — С УЧЁТОМ остальных выбранных фильтров (просьба владельца 05.12.2026):
   запрос-счётчик на курьера теми же условиями, что у списка, но без самого фильтра «Курьер». */
async function inbCourierCounts(list){
  const cn=inbFilter.courierNo;let qs;
  inbFilter.courierNo='';
  const filtered=inboundHasActiveFilters()||Object.keys(inbColFilters).some(k=>String(inbColFilters[k]||'').trim());
  try{
    qs=list.map(x=>{
      const q=inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}));
      if(x.id==='-')return q.is('courier_no',null);
      const k=x.id,vs=/^\d+$/.test(k)&&k.length<4?[...new Set([k,k.padStart(2,'0'),k.padStart(3,'0')])]:[k];
      return q.in('courier_no',vs);
    });
  }finally{inbFilter.courierNo=cn;}
  const map={};
  for(let i=0;i<qs.length;i+=6){
    const res=await Promise.all(qs.slice(i,i+6));
    res.forEach((r,j)=>{if(r.error)throw r.error;map[list[i+j].id]=r.count||0;});
  }
  return {map,filtered};
}

/* ---------- фильтры «Статус отправки» и «Статус посылки» — статусы KET под их же названиями ---------- */
/* Просьба владельца 04.12.2026: «наименование столбцов „Статус отправки", „Статус посылки" сделать так же в CPA,
   чтобы мы не путались». Это статусы, которые ставит KET (send_status, status_kz; у нас хранятся кодами,
   словари KET_SEND_STATUS / KET_STATUS_KZ в js/15). Окно то же, что у статуса заказа: поиск и галочки,
   можно несколько; выбранные коды лежат в inbFilter.status / inbFilter.statusKz через запятую. */
// списки для выбора — без статусов, удалённых у нас в «Настройках» (ketDict в js/15); подпись уже выбранного
// удалённого статуса остаётся (ketSendLabel / ketKzLabel)
function inbKetStatusDict(which){
  const field=which==='status'?'send_status':'status_kz',d=ketDict(field);
  inbKetPicked(which).forEach(c=>{if(!d[c])d[c]=field==='send_status'?ketSendLabel(c):ketKzLabel(c);});
  return d;
}
function inbKetStatusTitle(which){return which==='status'?'Статус отправки':'Статус посылки';}
function inbKetStatusLabel(which){
  const codes=inbKetPicked(which),d=inbKetStatusDict(which),t=inbKetStatusTitle(which);
  if(!codes.length)return t+': все';
  const names=codes.map(c=>d[c]||('код '+c));
  return names.length===1?t+': '+names[0]:t+': '+names.length+' — '+names.join(', ');
}
function inbKetStatusPop(anchor,which){
  if(_inbColFilterClose){_inbColFilterClose();_inbColFilterClose=null;}
  const pop=document.createElement('div');
  pop.className='inb-city-pop';
  const r=anchor.getBoundingClientRect();
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-316))+'px';
  const below=window.innerHeight-r.bottom-12,above=r.top-12;
  const up=below<300&&above>below;
  if(up)pop.style.bottom=(window.innerHeight-r.top+4)+'px';else pop.style.top=(r.bottom+4)+'px';
  pop.style.maxHeight=Math.max(220,(up?r.top:window.innerHeight-r.bottom)-14)+'px'; // окно не уходит за край экрана, лишнее ужимает список (05.12.2026)
  const listMax=Math.max(120,Math.min(340,(up?above:below)-150));
  const d=inbKetStatusDict(which),t=inbKetStatusTitle(which);
  const list=Object.keys(d).map(c=>({id:c,name:d[c]}));
  const picked=new Set(inbKetPicked(which));
  pop.innerHTML=`<input type="text" id="inbKsQ" placeholder="Поиск по «${esc(t)}»…">
    <div class="inb-city-hint">Названия — как в панели KET. Отметьте один или несколько; заказы покажутся за все даты</div>
    <div class="inb-city-list" id="inbKsList"></div>
    <div class="inb-city-foot"><button type="button" class="btn sm primary" id="inbKsApply">Применить</button>
      <button type="button" class="btn sm ghost" id="inbKsClear">Сбросить</button></div>`;
  document.body.appendChild(pop);
  const inp=pop.querySelector('#inbKsQ'),box=pop.querySelector('#inbKsList');
  box.style.maxHeight=listMax+'px';
  const draw=()=>{
    const q=inp.value.trim().toLowerCase();
    const shown=list.filter(x=>!q||picked.has(x.id)||x.name.toLowerCase().includes(q));
    box.innerHTML=shown.length?shown.map(x=>`<label class="excl-row"><input type="checkbox" data-ks="${esc(x.id)}" ${picked.has(x.id)?'checked':''}><span>${esc(x.name)}</span></label>`).join('')
      :'<div class="hint" style="padding:10px">Такого статуса нет</div>';
    box.querySelectorAll('[data-ks]').forEach(ch=>ch.onchange=()=>{if(ch.checked)picked.add(ch.dataset.ks);else picked.delete(ch.dataset.ks);});
  };
  let closed=false;
  const _scr=inbPopFollow(pop,anchor);   // прокрутка страницы окно не закрывает — оно едет за кнопкой (05.12.2026)
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',_scr);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=async(keep)=>{
    inbFilter[which]=list.filter(x=>picked.has(x.id)).map(x=>x.id).join(',');
    if(keep!==true)close();
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==anchor)close();}
  inp.oninput=draw;
  inp.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  pop.querySelector('#inbKsApply').onclick=apply;
  pop.querySelector('#inbKsClear').onclick=()=>{picked.clear();inp.value='';apply();};
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',_scr,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inbPopAuto(pop,apply,close);
  draw();inp.focus();
}

/* ---------- окно выбора дат в фильтре CPA (04.12.2026) ----------
   Просьба владельца: «даты сделай аккуратней, как в лучших CRM». Вместо шести полей даты —
   три кнопки (Добавлен · Доставка · Оплата), окно: слева готовые периоды, справа своё «с — по».
   Готовый период применяется сразу; своё — кнопкой «Применить» или Enter. */
function inbDateRangePop(anchor,o){
  if(_inbColFilterClose){_inbColFilterClose();_inbColFilterClose=null;}
  const td=localToday(),ago=n=>localDaysAgo(n),ms=td.slice(0,8)+'01';
  const pm=new Date(+td.slice(0,4),+td.slice(5,7)-2,1),pmS=pm.getFullYear()+'-'+String(pm.getMonth()+1).padStart(2,'0')+'-01';
  const pmE=new Date(+td.slice(0,4),+td.slice(5,7)-1,0),pmES=pmE.getFullYear()+'-'+String(pmE.getMonth()+1).padStart(2,'0')+'-'+String(pmE.getDate()).padStart(2,'0');
  // у даты добавления первым стоит период по умолчанию — «Вчера и сегодня» (05.12.2026)
  const P=[];
  if(o.kind==='add')P.push({k:'def',l:'Вчера и сегодня',f:ago(1),t:td});   // по умолчанию у «Добавлен» — «Последние 30 дней» (defOn)
  P.push({k:'today',l:'Сегодня',f:td,t:td});
  if(o.kind==='del')P.push({k:'tomorrow',l:'Завтра',f:ago(-1),t:ago(-1)});
  P.push({k:'yday',l:'Вчера',f:ago(1),t:ago(1)},{k:'7',l:'Последние 7 дней',f:ago(6),t:td},{k:'30',l:'Последние 30 дней',f:ago(29),t:td},
    {k:'month',l:'Этот месяц',f:ms,t:td},{k:'pmonth',l:'Прошлый месяц',f:pmS,t:pmES});
  if(o.kind==='del')P.push({k:'next7',l:'Следующие 7 дней',f:td,t:ago(-6)});
  P.push({k:'any',l:'Любая дата',f:'',t:''});
  const cur=o.todayOnly?'def':o.anyOn?'any':o.defOn?'month':((P.find(p=>p.f===(o.from||'')&&p.t===(o.to||'')&&!(p.k==='any'&&o.kind==='add'))||{}).k||'');
  // в полях «с — по» показываем период, который сейчас на экране: у периода по умолчанию это вчера и сегодня
  const f0=o.todayOnly?ago(1):o.defOn?ms:(o.from||''),t0=(o.todayOnly||o.defOn)?td:(o.to||'');
  const pop=document.createElement('div');pop.className='inb-dr-pop';
  pop.innerHTML=`<div class="inb-dr-pre">${P.map(p=>`<button type="button" data-pre="${p.k}" class="${p.k===cur?'on':''}">${esc(p.l)}</button>`).join('')}</div>
    <div class="inb-dr-own"><div class="inb-dr-h">Свой период</div>
      <label>С <input type="date" id="inbDrF" value="${esc(f0)}"></label>
      <label>По <input type="date" id="inbDrT" value="${esc(t0)}"></label>
      <div class="inb-dr-hint">Один день — одинаковые даты «с» и «по»</div>
      <div class="inb-dr-foot"><button type="button" class="btn sm primary" id="inbDrOk">Применить</button>
        <button type="button" class="btn sm ghost" id="inbDrNo">Отмена</button></div></div>`;
  document.body.appendChild(pop);
  const r=anchor.getBoundingClientRect(),W=Math.min(460,window.innerWidth-16);pop.style.width=W+'px';
  pop.style.left=Math.max(8,Math.min(r.left,window.innerWidth-W-8))+'px';
  const h=pop.offsetHeight;
  if(window.innerHeight-r.bottom-8<h&&r.top>h)pop.style.top=(r.top-h-6)+'px';else pop.style.top=(r.bottom+6)+'px';
  const F=pop.querySelector('#inbDrF'),T=pop.querySelector('#inbDrT');
  // Выбрали «с» — «по» встаёт на СЕГОДНЯ, а не на выбранный день (просьба владельца 05.12.2026): начало периода
  // обычно значит «с этого дня по сейчас». Не трогаем «по», которое человек в этом окне уже выбрал сам;
  // день «с» в будущем (дата доставки) — «по» равно ему.
  let tTouched=false;
  F.onchange=()=>{if(!F.value)return;
    if(!tTouched||!T.value)T.value=F.value<=td?td:F.value;
    else if(T.value<F.value)T.value=F.value;};
  T.onchange=()=>{tTouched=true;if(T.value&&F.value&&T.value<F.value)F.value=T.value;};
  let closed=false;
  const close=()=>{if(closed)return;closed=true;pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});window.removeEventListener('resize',close);document.removeEventListener('keydown',onKey);
    if(_inbColFilterClose===close)_inbColFilterClose=null;};
  const done=(f,t,k)=>{close();o.onApply(f,t,k);};
  function onDoc(ev){if(!pop.contains(ev.target)&&!anchor.contains(ev.target))close();}
  function onKey(e){if(e.key==='Escape')close();if(e.key==='Enter'&&pop.contains(document.activeElement)&&document.activeElement.type==='date')pop.querySelector('#inbDrOk').click();}
  pop.querySelectorAll('[data-pre]').forEach(b=>b.onclick=()=>{const p=P.find(x=>x.k===b.dataset.pre);done(p.f,p.t,p.k);});
  pop.querySelector('#inbDrOk').onclick=()=>done(F.value,T.value,'own');
  pop.querySelector('#inbDrNo').onclick=close;
  setTimeout(()=>{document.addEventListener('click',onDoc,{capture:true});window.addEventListener('resize',close);document.addEventListener('keydown',onKey);},0);
  _inbColFilterClose=close;
}

/* ---------- полоса прокрутки вбок, всегда под рукой ---------- */
/* Таблица CPA шире экрана, а её собственная полоса прокрутки — в самом низу списка: чтобы
   сдвинуть колонки, приходилось листать страницу до конца. Пока низ таблицы за краем экрана,
   у нижнего края окна висит вторая полоса, связанная с таблицей в обе стороны. Сделана
   отдельным закреплённым элементом: панель обрезает содержимое (overflow:hidden), и
   «прилипающая» полоса внутри неё не работает. На телефоне таблица — карточки, полосы нет. */
/* КТО ВЕДЁТ ПРОКРУТКУ. Таблица и полоса повторяют друг друга, и событие прокрутки приходит
   ПОЗЖЕ записи scrollLeft. Первая версия ставила флаг на время самой записи — он снимался
   раньше события, полоса принимала чужое движение за своё и возвращала таблицу на прежнее
   место: при прокрутке вбок экран дёргался (жалоба владельца 02.12.2026; замер — 20 откатов
   назад за 40 кадров). Теперь помним, кто двигался последним: пока едет таблица, полоса
   только следует за ней, и наоборот. */
const INB_HS_GAP=160;
let _inbHsBound=false,_inbHsTblAt=0,_inbHsBarAt=0;
/* «Все заказы» пользуются той же полосой и тенью (15.12.2026): таблица и рамка — по вкладке. */
function inbHsSc(){return S.tab==='orders_all'?$('oaTable'):S.tab==='ket_orders'?$('inboundTable'):null;}
function inbHsWrap(){return S.tab==='orders_all'?$('oaTableWrap'):$('inbTableWrap');}
function inbHScrollUpdate(){
  inbShadowUpdate();
  const bar=$('inbHScroll');
  const sc=inbHsSc();
  if(!sc||window.innerWidth<=760){if(bar)bar.style.display='none';return;}
  const r=sc.getBoundingClientRect();
  const pager=$('inboundPager');
  const floor=(pager&&pager.style.display!=='none'&&getComputedStyle(pager).position==='fixed')?pager.getBoundingClientRect().top-6:window.innerHeight;
  const need=sc.scrollWidth>sc.clientWidth+2&&r.top<floor-60&&r.bottom>floor;
  if(!need){if(bar)bar.style.display='none';return;}
  let b=bar;
  if(!b){
    b=document.createElement('div');b.id='inbHScroll';b.innerHTML='<div></div>';
    document.body.appendChild(b);
    // полоса двигает таблицу, только когда тянут её саму: событие, пришедшее вслед за
    // прокруткой таблицы, пропускаем — иначе полоса отбрасывала таблицу назад (см. выше)
    b.addEventListener('scroll',()=>{
      if(performance.now()-_inbHsTblAt<INB_HS_GAP)return;
      const t=inbHsSc();if(!t)return;
      _inbHsBarAt=performance.now();
      if(Math.abs(t.scrollLeft-b.scrollLeft)>=1)t.scrollLeft=b.scrollLeft;
    },{passive:true});
  }
  b.style.display='block';
  b.style.left=r.left+'px';b.style.width=r.width+'px';
  b.style.top=(floor-18)+'px';
  b.firstChild.style.width=sc.scrollWidth+'px';
  if(performance.now()-_inbHsBarAt>=INB_HS_GAP&&Math.abs(b.scrollLeft-sc.scrollLeft)>=1){_inbHsTblAt=performance.now();b.scrollLeft=sc.scrollLeft;}
}
// пересчёт места полосы — не чаще раза за кадр: он меряет раскладку, а событий прокрутки сотни
let _inbHsRaf=0;
function inbHScrollUpdateSoon(){
  if(_inbHsRaf)return;
  _inbHsRaf=requestAnimationFrame(()=>{_inbHsRaf=0;inbHScrollUpdate();});
}
/* ТЕНЬ У ПРАВОГО КРАЯ ТАБЛИЦЫ — подсказка, что колонки продолжаются за краем экрана. Класс more-r
   стоит на обёртке, пока таблицу есть куда прокручивать вправо. */
function inbShadowUpdate(){
  const sc=inbHsSc(),w=inbHsWrap();
  if(!sc||!w)return;
  w.classList.toggle('more-r',sc.scrollWidth-sc.clientWidth-sc.scrollLeft>2);
  w.classList.toggle('more-l',sc.scrollLeft>2);
}
/* МЕНЮ СТРОКИ («⋯» в последней колонке): открыть заказ и удалить. Раньше в строке стояла кнопка
   «Удалить» шириной в полторы сотни пикселей; по макету колонка действий — 72 px. Меню одно на
   страницу, фиксированное по координатам кнопки: таблица прокручивается вбок и обрезала бы его. */
let _inbRowMenuBound=false;
function inbRowMenuClose(){const m=$('inbRowMenu');if(m)m.remove();}
function inbRowMenu(btn){
  const id=btn.dataset.inbmore,was=$('inbRowMenu');
  if(was){const same=was.dataset.for===id;was.remove();if(same)return;}
  const m=document.createElement('div');m.id='inbRowMenu';m.className='act-menu inb-rowmenu';m.dataset.for=id;
  m.innerHTML=`<button type="button" class="act-item" data-rm="open">📄 Открыть заказ</button>
    ${btn.dataset.candel?'<button type="button" class="act-item act-danger" data-rm="del">🗑 Удалить заказ</button>':''}`;
  document.body.appendChild(m);
  const r=btn.getBoundingClientRect(),mw=m.offsetWidth||200,mh=m.offsetHeight||90;
  m.style.left=Math.max(8,Math.min(r.right-mw,window.innerWidth-mw-8))+'px';
  m.style.top=(r.bottom+mh+8>window.innerHeight?Math.max(8,r.top-mh-6):r.bottom+6)+'px';
  m.querySelectorAll('[data-rm]').forEach(b=>b.onclick=e=>{
    e.stopPropagation();inbRowMenuClose();
    if(b.dataset.rm==='open')inboundOrderModal(id);else delInboundOrder(id);
  });
  if(!_inbRowMenuBound){
    _inbRowMenuBound=true;
    document.addEventListener('click',ev=>{const mm=$('inbRowMenu');if(mm&&!mm.contains(ev.target)&&!(ev.target.closest&&ev.target.closest('[data-inbmore]')))inbRowMenuClose();});
    window.addEventListener('scroll',inbRowMenuClose,{passive:true});
    window.addEventListener('resize',inbRowMenuClose);
  }
}
function inbHScrollSetup(){
  const sc=inbHsSc();
  if(sc)sc.addEventListener('scroll',inbShadowUpdate,{passive:true});
  inbShadowUpdate();
  if(sc)sc.addEventListener('scroll',()=>{
    // таблицу сейчас ведёт полоса — обратно в полосу не пишем
    if(performance.now()-_inbHsBarAt<INB_HS_GAP)return;
    const b=$('inbHScroll');if(!b||b.style.display==='none')return;
    _inbHsTblAt=performance.now();
    if(Math.abs(b.scrollLeft-sc.scrollLeft)>=1)b.scrollLeft=sc.scrollLeft;
  },{passive:true});
  if(!_inbHsBound){
    _inbHsBound=true;
    window.addEventListener('scroll',inbHScrollUpdateSoon,{passive:true});
    window.addEventListener('resize',inbHScrollUpdateSoon);
  }
  inbHScrollUpdate();
}

/* ---------- дата оплаты пачкой ---------- */
/* МАССОВАЯ СМЕНА ДАТЫ ДОСТАВКИ (просьба владельца 05.12.2026): «Действие» → «Изменить дату доставки» — отмеченным заказам.
   Пишет функция базы inb_bulk_delivery_date: она же заносит date_delivery в edited_fields (отправитель дату не
   перезапишет) и сохраняет время суток, если оно стояло. Правка сотрудника уходит в KET обратной передачей. */
function inbDeliveryDateModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  const td=localToday(),tm=localDaysAgo(-1);
  showModal('Изменить дату доставки',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>Новая дата доставки</label><input type="date" id="inbDelDate" value="${esc(tm)}"></div>
    <div style="display:flex;gap:8px;margin:-4px 0 10px"><button type="button" class="btn sm ghost" data-ddset="${esc(td)}">Сегодня</button><button type="button" class="btn sm ghost" data-ddset="${esc(tm)}">Завтра</button><button type="button" class="btn sm ghost" data-ddset="${esc(localDaysAgo(-2))}">Послезавтра</button></div>
    <div class="hint">Дата изменится у всех отмеченных заказов и уйдёт в KET. Заказы, у которых уже стоит эта дата, не трогаются.</div>`,
    async()=>{
      const d=String($('inbDelDate').value||'').trim();
      if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){toast('Выберите дату');return false;}
      let done=0,fail='';
      for(let i=0;i<ids.length;i+=500){
        let r;try{r=await sb.rpc('inb_bulk_delivery_date',{p_ids:ids.slice(i,i+500),p_date:d});}catch(e){fail=dbErrText(e);break;}
        if(r.error){fail=dbErrText(r.error);break;}
        done+=(+r.data||0);
      }
      const set=new Set(ids);
      if(!fail)(S.inbound_orders||[]).forEach(o=>{if(set.has(o.id)){const tt=String(o.date_delivery||'').slice(11,19);o.date_delivery=d+' '+(/^\d\d:\d\d:\d\d$/.test(tt)?tt:'00:00:00');
        o.edited_fields=[...new Set([...(o.edited_fields||[]),'date_delivery'])];}});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: дата доставки ${fmtDate(d)} — заказов ${done}`,meta:{count:done,date_delivery:d}});
      if(typeof _inboundPageCache!=='undefined'&&_inboundPageCache.clear)_inboundPageCache.clear();
      if(fail){drawInboundOrders();showInfo('Дата изменена не всем',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      // в быстром режиме страница отобрана по прежней дате — перечитываем, чтобы список совпал с фильтром
      if(typeof inboundApplyFilterChange==='function'&&!S.inbound_full_loaded){try{await inboundApplyFilterChange();}catch(e){}}
      drawInboundOrders();
      toast(done?`Дата доставки ${fmtDate(d)} — заказов: ${done}`+(done<ids.length?` · у ${ids.length-done} она уже стояла`+(inbIsLogist()?' или заказ закреплён за другим оператором':''):''):'У отмеченных заказов эта дата уже стоит');
      return true;
    },{mid:true});
  document.querySelectorAll('[data-ddset]').forEach(b=>b.onclick=()=>{const i=$('inbDelDate');if(i)i.value=b.dataset.ddset;});
}

/* ИТОГИ СУММ ПОД ТАБЛИЦЕЙ FULLFILMENT (просьба владельца 05.12.2026): «Сумма» и «Сумма итого» — по странице и по
   всему отбору. По странице считается сразу. По отбору в быстром режиме (в памяти одна страница) — отдельным чтением
   двух колонок страницами по 1000; больше INB_SUM_MAX заказов не читаем — просим сузить фильтр. Итог помнится минуту. */
const INB_SUM_MAX=30000,INB_SUM_TTL=60000;
let _inbSum={key:'',at:0,a:0,t:0,c:0,k:0,p:0,n:0,busy:''};
/* КАССА ВЫКУПА В СИНЕЙ ПЛАШКЕ (07.12.2026, просьба владельца). Когда в фильтре «Статус курьера» отмечены только
   оплаченные статусы (набор «ОПЛ Общие» или его часть; отметка opl_common либо buyout), вместо «курьерских /
   почтовых» в плашке стоят: касса выкупа («Сумма итого» всех отобранных заказов), наличные, Kaspi Pay и «без кассы»
   (статусы с выкупом без вида кассы: карта партнёра, нал/безнал). Вид кассы — pay_kind статуса курьера, то же
   правило, что у кассы в кабинете доставщика. Период задают фильтры (например «На доставке сегодня»). Строки
   «Итого на странице / по отбору» под таблицей в этом режиме не рисуются — числа стоят наверху. */
function inbKassaOn(){
  const pk=inbCourierStPicked();if(!pk.length)return false;
  const m=new Map((S.extraStatuses||[]).map(s=>[s.id,s]));
  return pk.every(id=>{const s=m.get(id);return !!(s&&(s.opl_common||s.buyout));});
}
let _inbPkMap=null,_inbPkSrc=null,_inbPaidSet=null,_inbPaidSrc=null;
// «выкуп»: статус курьера с отметкой «ОПЛ Общие» или «Считать выкупом»
function inbPaidSt(id){
  if(_inbPaidSrc!==S.extraStatuses){_inbPaidSrc=S.extraStatuses;_inbPaidSet=new Set((S.extraStatuses||[]).filter(s=>s.opl_common||s.buyout).map(s=>s.id));}
  return !!id&&_inbPaidSet.has(id);
}
/* ПОЧТОВЫЙ ЗАКАЗ ОПЛАЧЕН — ЭТО «СТАТУС ОТПРАВКИ: ОПЛАЧЕН» (просьба владельца 08.12.2026: «статус отправки оплачен —
   это ОПЛ»). Статуса курьера у почтового заказа не бывает, поэтому в кассу выкупа он шёл нулём: фильтр «Почтовая +
   Оплачен» показывал пустые карточки. Теперь такой заказ считается выкупом, его сумма — отдельной карточкой «Почта». */
const INB_MAIL_PAID_SEND='5';
function inbMailPaid(o){
  if(!o||String(o.send_status==null?'':o.send_status).trim()!==INB_MAIL_PAID_SEND)return false;
  return (o.delivery_eff?o.delivery_eff:(typeof inboundDeliveryType==='function'?inboundDeliveryType(o):''))==='mail';
}
function inbPayKindOf(id){
  if(_inbPkSrc!==S.extraStatuses){_inbPkSrc=S.extraStatuses;_inbPkMap=new Map((S.extraStatuses||[]).map(s=>[s.id,s.pay_kind||'']));}
  return id?(_inbPkMap.get(id)||''):'';
}
function inbKassaStats(sum){
  const all=sum&&sum.all,note=sum&&sum.note;
  const v=(tag,n)=>`<span data-inbsum="${tag}">${note?'—':all?inbSumFmt(n):'…'}</span>`;
  const ttl=note?'Больше '+INB_SUM_MAX.toLocaleString('ru-RU')+' заказов — сузьте фильтр':'';
  return [
    {v:v('ks-t',all?all.t:0),k:'касса выкупа',title:ttl||'«Сумма итого» всех заказов по отбору'},
    {v:v('ks-c',all?all.c:0),k:'наличные',title:ttl||'Статусы курьера с кассой «наличные»'},
    {v:v('ks-k',all?all.k:0),k:'Kaspi Pay',title:ttl||'Статусы курьера с кассой «Kaspi Pay»'},
    {v:v('ks-o',all?all.t-all.c-all.k:0),k:'без кассы',title:ttl||'Статусы с выкупом, у которых вид кассы не задан: карта партнёра, нал/безнал и другие'},
  ];
}
const inbSumA=o=>+(o.price!=null?o.price:o.total_price)||0, inbSumT=o=>+(o.total_price!=null?o.total_price:o.price)||0;
const inbSumFmt=n=>Math.round(+n||0).toLocaleString('ru-RU')+' ₸';
/* наличная и Kaspi-часть заказа: по виду кассы статуса курьера, а у статуса «нал/безнал» (ask_split) — по сумме,
   которую вписал курьер (courier_cash): она идёт в наличные, остаток — в Kaspi Pay. Не вписал — «без кассы». */
function inbCashKaspi(o,tt){
  const pk=inbPayKindOf(o.courier_status_id);
  if(pk==='cash')return [tt,0];
  if(pk==='kaspi')return [0,tt];
  if(o.courier_cash!=null&&o.courier_cash!==''){
    const st=(S.extraStatuses||[]).find(x=>x.id===o.courier_status_id);
    if(st&&st.ask_split){const c=Math.max(0,Math.min(+o.courier_cash||0,tt));return [c,tt-c];}
  }
  return [0,0];
}
/* «ЗП КУРЬЕРА» В ШАПКЕ (просьба владельца 07.12.2026: «когда админ фильтруется по курьеру и ОПЛ Общие — сверху
   сколько у него общей кассы, нал, пей и ЗП»). Карточка появляется, когда в фильтре выбран курьер. ЗП — сумма ставок
   из «Зарплаты курьера» (courier_pay_rates) по статусу курьера каждого заказа отбора; город ставки — как в кабинете
   доставщика: город из карточки курьера, а если его нет среди «Курьерских городов» — город заказа. Ставки отдаёт
   функция базы courier_pay_rates_list (офису с доступом к разделу); пока они не загружены, в карточке «…». */
let _inbRates={at:0,map:null,busy:null,denied:false};
function inbZpOn(){return typeof inbCourierNoPicked==='function'&&inbCourierNoPicked().some(x=>x!=='-')&&!_inbRates.denied;}
function inbRatesReady(){return !!_inbRates.map&&Date.now()-_inbRates.at<600000;}
function inbRatesLoad(){
  if(inbRatesReady())return Promise.resolve(true);
  if(_inbRates.busy)return _inbRates.busy;
  _inbRates.busy=(async()=>{
    try{
      if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
      const {data,error}=await sb.rpc('courier_pay_rates_list');
      if(error)return false;                       // сбой сети — не «нет прав»: карточка не пропадает навсегда
      if(!Array.isArray(data)){_inbRates.denied=true;return false;}
      const m=new Map();data.forEach(r=>{if(r&&r.s&&r.c&&r.a!=null)m.set(r.s+'|'+r.c,+r.a||0);});
      _inbRates.map=m;_inbRates.at=Date.now();return true;
    }catch(e){return false;}
    finally{_inbRates.busy=null;}
  })();
  return _inbRates.busy;
}
function inbCourierCityId(name){
  const n=String(name||'').trim().toLowerCase();if(!n)return '';
  const c=(S.courier_cities||[]).find(x=>String(x.name||'').trim().toLowerCase()===n);
  return c?c.id:'';
}
function inbRateOf(o){
  if(!_inbRates.map||!o||!o.courier_status_id)return 0;
  const ck=inbCourierKey(o.courier_no);if(!ck)return 0;
  const cu=_inbCourierDir.find(c=>String(c.no)===ck);
  const city=inbCourierCityId(cu&&cu.city)||inbCourierCityId(o.city);
  return city?(_inbRates.map.get(o.courier_status_id+'|'+city)||0):0;
}
function inbSumOf(rows){let a=0,t=0,c=0,k=0,p=0,z=0,m=0,q=0;(rows||[]).forEach(o=>{const tt=inbSumT(o),pk=inbPayKindOf(o.courier_status_id),ck=inbCashKaspi(o,tt);a+=inbSumA(o);t+=tt;c+=ck[0];k+=ck[1];z+=inbRateOf(o);if(pk||inbPaidSt(o.courier_status_id)){p+=tt;q++;}else if(inbMailPaid(o)){p+=tt;m+=tt;q++;}});return {a,t,c,k,p,z,m,q,n:(rows||[]).length};}
function inbSumKey(total){return [typeof _inbLoadGen!=='undefined'?_inbLoadGen:0,total,JSON.stringify(inbFilter),JSON.stringify(inbColFilters||{})].join('|');}
// строки tfoot и полоса для телефона; all=null — итог по отбору ещё считается (заполнит inbSumsLoad)
function inbTotalsHtml(rows,allRows,lazy,totalCount,selOn){
  const cols=inbColumnsInOrder(),pg=inbSumOf(rows);
  let all=null,note='';
  if(!lazy)all=inbSumOf(allRows);
  else if(totalCount<=rows.length)all={a:pg.a,t:pg.t,c:pg.c,k:pg.k,p:pg.p,z:pg.z,m:pg.m,q:pg.q,n:pg.n};
  else if(totalCount>INB_SUM_MAX)note='больше '+INB_SUM_MAX.toLocaleString('ru-RU')+' заказов — сузьте фильтр';
  else if(_inbSum.key===inbSumKey(totalCount)&&Date.now()-_inbSum.at<INB_SUM_TTL)all={a:_inbSum.a,t:_inbSum.t,c:_inbSum.c||0,k:_inbSum.k||0,p:_inbSum.p||0,z:_inbSum.z||0,m:_inbSum.m||0,q:_inbSum.q||0,n:_inbSum.n};
  const ia=cols.findIndex(c=>c.key==='amount'),it=cols.findIndex(c=>c.key==='total');
  const first=Math.min(ia<0?1e9:ia,it<0?1e9:it);
  const line=(label,sm,cls,tag,dash)=>{
    if(first===1e9)return '';
    let h=`<tr class="inb-sum ${cls}"><td colspan="${(selOn?1:0)+first}" class="inb-sum-l">${label}</td>`;
    for(let i=first;i<cols.length;i++){const k=cols[i].key;
      h+=k==='amount'?(dash?'<td>—</td>':`<td data-inbsum="${tag}-a">${sm?inbSumFmt(sm.a):'…'}</td>`):k==='total'?(dash?'<td>—</td>':`<td data-inbsum="${tag}-t">${sm?inbSumFmt(sm.t):'…'}</td>`):'<td></td>';}
    return h+'<td></td></tr>';};
  const allLabel=note?`Итого по отбору · ${totalCount.toLocaleString('ru-RU')} заказов <span class="inb-sum-note">(${esc(note)})</span>`
    :`Итого по отбору · <span data-inbsum="all-n">${(all?all.n:totalCount).toLocaleString('ru-RU')}</span> заказов`;
  const foot=rows.length?`<tfoot>${line(`Итого на странице · ${pg.n}`,pg,'pg','pg')}${note?line(allLabel,null,'all note','all',true):line(allLabel,all,'all','all')}</tfoot>`:'';
  const bar=rows.length?`<div class="inb-sumbar"><div><span>На странице · ${pg.n}</span><b>Сумма ${inbSumFmt(pg.a)}</b><b>Итого ${inbSumFmt(pg.t)}</b></div>
    <div><span>По отбору · ${totalCount.toLocaleString('ru-RU')}</span>${note?`<i>${esc(note)}</i>`:`<b>Сумма <span data-inbsum="all-a">${all?inbSumFmt(all.a):'…'}</span></b><b>Итого <span data-inbsum="all-t">${all?inbSumFmt(all.t):'…'}</span></b>`}</div></div>`:'';
  return {foot,bar,need:lazy&&!all&&!note&&rows.length>0,all,note};
}
function inbSumPaint(sm){
  document.querySelectorAll('[data-inbsum="all-a"]').forEach(e=>{e.textContent=inbSumFmt(sm.a);});
  document.querySelectorAll('[data-inbsum="all-t"]').forEach(e=>{e.textContent=inbSumFmt(sm.t);});
  document.querySelectorAll('[data-inbsum="all-n"]').forEach(e=>{e.textContent=sm.n.toLocaleString('ru-RU');});
  // карточки кассы наверху
  inbTopPaint(sm);
}
/* ШАПКА FULLFILMENT — КАРТОЧКИ (07.12.2026, макет владельца «вариант А»). Синяя карточка: сколько заказов по отбору и
   сколько показано на странице. Четыре белые: касса выкупа, наличные, Kaspi Pay, без кассы — с долей полоской.
   КАССА ВЫКУПА — «Сумма итого» заказов отбора со статусом курьера «выкуп» (отметка «ОПЛ Общие» или «Считать
   выкупом»); её доля — от суммы всех заказов отбора. Наличные и Kaspi Pay — по виду кассы статуса (pay_kind),
   «без кассы» — выкуп без вида кассы (карта партнёра, нал/безнал); их доли — от кассы выкупа. Считается по ВСЕМУ
   отбору (те же суммы, что «Итого по отбору»), видно всем, кому открыт раздел. */
function inbTopNum(n){return Math.round(+n||0).toLocaleString('ru-RU');}
function inbTopParts(sm){
  const p=+sm.p||0,c=+sm.c||0,k=+sm.k||0,m=+sm.m||0,o=Math.max(0,p-c-k-m),t=+sm.t||0;
  const pc=(x,of)=>of>0?Math.round(x/of*100):0;
  // порядок и число строк — как у карточек в inbTopHtml
  const out=[['ks-t',p,pc(p,t),'от суммы'],['ks-c',c,pc(c,p),'кассы'],['ks-k',k,pc(k,p),'кассы'],['ks-m',m,pc(m,p),'кассы'],['ks-o',o,pc(o,p),'кассы']];
  if(inbZpOn())out.push(['ks-z',+sm.z||0,pc(+sm.z||0,p),'от кассы']);
  return out;
}
/* ОБЩИЙ ВЫКУП В СИНЕЙ КАРТОЧКЕ (08.12.2026, просьба владельца): доля оплаченных заказов среди всех заказов отбора —
   курьерские с оплаченным статусом курьера, почтовые со «Статусом отправки: Оплачен» (то же правило, что у кассы). */
function inbBuyText(sm){
  if(!sm||sm.q==null)return 'выкуп …';
  const n=+sm.n||0,q=+sm.q||0;
  return 'выкуп '+(n>0?Math.round(q*100/n):0)+'% · оплачено '+q.toLocaleString('ru-RU')+' из '+n.toLocaleString('ru-RU');
}
function inbTopPaint(sm){
  document.querySelectorAll('[data-inbbuy]').forEach(e=>{e.textContent=inbBuyText(sm);});
  inbTopParts(sm).forEach(([tag,v,pct,of])=>{
    document.querySelectorAll('[data-inbsum="'+tag+'"]').forEach(e=>{e.textContent=inbTopNum(v);});
    document.querySelectorAll('[data-inbbar="'+tag+'"]').forEach(e=>{e.style.width=Math.min(100,pct)+'%';});
    document.querySelectorAll('[data-inbpct="'+tag+'"]').forEach(e=>{e.textContent=pct+'% '+of;});
    // «Без кассы» показываем, только когда там есть деньги (просьба владельца 07.12.2026)
    // и «Почта» — только когда среди отобранных есть оплаченные почтовые заказы
    if(tag==='ks-o')document.querySelectorAll('.inbtop-nv .inbtop-card.'+tag).forEach(e=>{e.hidden=!(v>0);});
  });
  document.querySelectorAll('.inbtop-nv').forEach(w=>{w.style.setProperty('--n',w.querySelectorAll('.inbtop-card:not([hidden])').length);});
}
/* ПЕРВАЯ КАРТОЧКА: «НА ДОСТАВКЕ СЕГОДНЯ N · ВЫКУП X %» (просьба владельца 07.12.2026). Когда выбран фильтр «Статус
   курьера» (например «ОПЛ Общие»), синяя карточка показывает заказы в этих статусах; рядом — сколько заказов по тем же
   фильтрам БЕЗ статуса курьера (при «На доставке сегодня» это и есть «на доставке сегодня») и доля отобранных. */
function oaBaseText(n,base,onToday){
  if(base==null)return (onToday?'на доставке сегодня':'без фильтра статуса курьера')+' … · выкуп …';
  const pc=base>0?Math.round(n*100/base):0;
  return (onToday?'на доставке сегодня ':'без фильтра статуса курьера ')+(+base).toLocaleString('ru-RU')+' · выкуп '+pc+'%';
}
let _inbBase={key:'',n:null,busy:''};
function inbBaseKey(){return JSON.stringify([inbFilter,typeof inbColFilters!=='undefined'?inbColFilters:null,typeof _inbAddAny!=='undefined'?_inbAddAny:null]);}
// Почтовый отбор «Статус отправки: Оплачен» (без статуса курьера): та же строка, только база — те же фильтры
// без статуса отправки, а доля — оплаченные почтовые
function inbBaseSendMode(){
  if(inbCourierStPicked().length)return false;
  const pk=typeof inbKetPicked==='function'?inbKetPicked('status'):[];
  return pk.length===1&&pk[0]===INB_MAIL_PAID_SEND&&inbFilter.delivery!=='courier';
}
function inbBaseSendText(n,base){
  if(base==null)return 'без фильтра статуса отправки … · оплачено …';
  const pc=base>0?Math.round(n*100/base):0;
  return 'без фильтра статуса отправки '+(+base).toLocaleString('ru-RU')+' · оплачено '+pc+'%';
}
function inbBaseLineHtml(total){
  const send=inbBaseSendMode();
  if(!inbCourierStPicked().length&&!send)return '';
  const key=inbBaseKey(),on=inboundOnToday();
  if(_inbBase.key!==key){_inbBase.n=null;inbBaseLoad(key);}
  const bn=_inbBase.key===key?_inbBase.n:null;
  return `<div class="inbtop-sub inbtop-base" data-inbbase="${esc(String(total||0))}"${send?' data-inbbasesend="1"':''}>${esc(send?inbBaseSendText(total||0,bn):oaBaseText(total||0,bn,on))}</div>`;
}
function inboundOnToday(){return typeof inbOnDeliveryToday==='function'&&inbOnDeliveryToday();}
async function inbBaseLoad(key){
  if(_inbBase.busy===key)return;
  _inbBase.busy=key;
  const keep=inbFilter.courierStatus,keepSend=inbFilter.status,send=inbBaseSendMode();
  let q;
  try{
    inbFilter.courierStatus='';
    // статус отправки не снимаем, а заменяем на «любой»: пока он выбран, список идёт за все даты — база должна быть за те же
    if(send&&typeof KET_SEND_STATUS!=='undefined')inbFilter.status=Object.keys(KET_SEND_STATUS).join(',');
    q=inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}));
  }
  finally{inbFilter.courierStatus=keep;inbFilter.status=keepSend;}
  try{
    const r=await q;if(r.error)throw r.error;
    if(key!==inbBaseKey())return;
    _inbBase={key,n:r.count||0,busy:''};
    document.querySelectorAll('[data-inbbase]').forEach(e=>{e.textContent=e.dataset.inbbasesend?inbBaseSendText(+e.dataset.inbbase||0,_inbBase.n):oaBaseText(+e.dataset.inbbase||0,_inbBase.n,inboundOnToday());});
  }catch(e){console.error('inbBaseLoad',e);if(_inbBase.busy===key)_inbBase.busy='';}
}
/* ВОЗВРАТ ДЕНЕГ КЛИЕНТАМ В ШАПКЕ (08.12.2026, просьба владельца: «если есть возврат — пусть выводит сверху „сделан возврат“
   и сумму»). Возвраты, сделанные СЕГОДНЯ (рабочий день с 04:00; статус курьера «СДЕЛАН ВОЗВРАТ ДЕНЕГ»), отдаёт база —
   order_refunds_today. В списке «На доставке сегодня» таких заказов нет (у них «Оплачен · Возврат денег»), поэтому
   карточка считается не по отбору, а отдельно; выбран курьер в фильтре — только его возвраты. Нет возвратов — карточки нет. */
let _inbRef={at:0,rows:null,busy:false};
function inbRefundSum(){
  const rows=_inbRef.rows||[];
  const pk=typeof inbCourierNoPicked==='function'?inbCourierNoPicked().filter(x=>x!=='-').map(x=>+x):[];
  const list=pk.length?rows.filter(r=>pk.includes(+r.no)):rows;
  return {n:list.length,sum:list.reduce((a,r)=>a+(+r.sum||0),0)};
}
function inbRefundText(n){const d=n%10,h=n%100;return 'сегодня · '+n+' '+(d===1&&h!==11?'заказ':(d>=2&&d<=4&&(h<12||h>14)?'заказа':'заказов'));}
function inbRefundPaint(){
  const x=inbRefundSum();
  document.querySelectorAll('.inbtop-card.ks-r').forEach(e=>{
    e.hidden=!(x.sum>0);
    const b=e.querySelector('[data-inbref]');if(b)b.textContent='\u2212 '+inbTopNum(x.sum);
    const p=e.querySelector('[data-inbrefn]');if(p)p.textContent=inbRefundText(x.n);
  });
  document.querySelectorAll('.inbtop-nv').forEach(w=>{w.style.setProperty('--n',w.querySelectorAll('.inbtop-card:not([hidden])').length);});
}
function inbRefundLoad(){
  if(_inbRef.busy||(_inbRef.rows&&Date.now()-_inbRef.at<60000))return;
  _inbRef.busy=true;
  Promise.resolve(sb.rpc('order_refunds_today',{p_src:'cpa'})).then(r=>{
    _inbRef={at:Date.now(),rows:(r&&!r.error&&Array.isArray(r.data))?r.data:(_inbRef.rows||[]),busy:false};
    inbRefundPaint();
  }).catch(e=>{console.warn('order_refunds_today',e);_inbRef.busy=false;_inbRef.at=Date.now();if(!_inbRef.rows)_inbRef.rows=[];});
}
function inbRefundCardHtml(){
  inbRefundLoad();
  const x=inbRefundSum();
  return `<div class="inbtop-card ks-r"${x.sum>0?'':' hidden'} title="Возвраты денег клиентам, сделанные сегодня (статус курьера «СДЕЛАН ВОЗВРАТ ДЕНЕГ»). Выбран курьер в фильтре — только его возвраты. Эта сумма вычитается из наличных курьера к сдаче, а ночью проводится расходом в «Движении денежных средств»">
      <div class="inbtop-h"><i class="inbtop-ic">\u21A9</i><span>Сделан возврат</span></div>
      <div class="inbtop-val"><b data-inbref>\u2212 ${inbTopNum(x.sum)}</b><em>₸</em></div>
      <div class="inbtop-bar"><i style="width:100%"></i></div>
      <div class="inbtop-pct" data-inbrefn>${inbRefundText(x.n)}</div>
    </div>`;
}
function inbTopHtml(o){
  const sum=o.sum||{},all=sum.all,note=sum.note;
  const parts=all?inbTopParts(all):null;
  const cards=[['ks-t','Касса выкупа','₸','«Сумма итого» оплаченных заказов отбора: курьерские — с оплаченным статусом курьера (отметки «ОПЛ Общие» и «Считать выкупом»), почтовые — со «Статусом отправки» «Оплачен»'],
    ['ks-c','Наличные','₸','Статусы курьера с кассой «наличные»'],
    ['ks-k','Kaspi Pay','K','Статусы курьера с кассой «Kaspi Pay»'],
    ['ks-m','Почта','✉','Почтовые заказы со «Статусом отправки» «Оплачен» — оплата через почту'],
    ['ks-o','Без кассы','—','Выкуп со статусом, у которого вид кассы не задан: «нал/безнал», где курьер не вписал, сколько наличными. Заказы «карта партнёр» идут с суммой 0 и сюда не входят']];
  const zp=inbZpOn();
  if(zp){
    cards.push(['ks-z','ЗП курьера','₸','Сумма ставок из «Зарплаты курьера» по статусам курьера заказов отбора (город — из карточки курьера)']);
    // ставки ещё не загружены — догружаем и перерисовываем раздел один раз
    if(!inbRatesReady())inbRatesLoad().then(ok=>{if(ok&&S.tab==='ket_orders'&&document.querySelector('.inbtop')){_inbSum.key='';drawInboundOrders();}});
  }
  /* «БЕЗ КАССЫ» — ТОЛЬКО КОГДА ТАМ ЕСТЬ ДЕНЬГИ (просьба владельца 07.12.2026: «убери вообще, если что-то непонятное —
     только тогда втыкай»). Карточка остаётся в разметке скрытой и появляется, когда сумма больше нуля
     (заказ «нал/безнал» без вписанных наличных); число колонок сетки — переменная --n. */
  const partOf=tag=>parts?parts.find(x=>x[0]===tag):null;
  const oShow=!note&&!!partOf('ks-o')&&partOf('ks-o')[1]>0;
  const mShow=true;     // «Почта» видна всегда (просьба владельца 09.12.2026)
  const hid=tag=>(tag==='ks-o'&&!oShow)||(tag==='ks-m'&&!mShow);
  const refCard=inbRefundCardHtml();
  const nCards=cards.filter(c=>!hid(c[0])).length+(inbRefundSum().sum>0?1:0);
  const card=(c,i)=>{
    const pr=parts&&(c[0]!=='ks-z'||inbRatesReady())?partOf(c[0]):null;
    return `<div class="inbtop-card ${c[0]}"${hid(c[0])?' hidden':''} title="${esc(note?'Больше '+INB_SUM_MAX.toLocaleString('ru-RU')+' заказов — сузьте фильтр':c[3])}">
      <div class="inbtop-h"><i class="inbtop-ic">${c[2]}</i><span>${c[1]}</span></div>
      <div class="inbtop-val"><b data-inbsum="${c[0]}">${note?'—':pr?inbTopNum(pr[1]):'…'}</b><em>₸</em></div>
      <div class="inbtop-bar"><i data-inbbar="${c[0]}" style="width:${pr?Math.min(100,pr[2]):0}%"></i></div>
      <div class="inbtop-pct" data-inbpct="${c[0]}">${note?'сузьте фильтр':pr?pr[2]+'% '+pr[3]:'считаем…'}</div>
    </div>`;};
  return `<div class="inbtop-head">${typeof ordersViewSwitch==='function'?ordersViewSwitch(false):''}<h1>Fullfilment</h1></div>
    <div class="inbtop inbtop-nv${zp?' has-zp':''}" style="--n:${nCards}">
      <div class="inbtop-main">
        <div class="inbtop-k">${esc(o.label||'Заказов')}</div>
        <div class="inbtop-sub">курьерских ${inbTopNum(o.courier)} · почтовых ${inbTopNum(o.mail)}</div>
        <div class="inbtop-row"><b>${inbTopNum(o.total)}</b></div>
        ${inbBaseLineHtml(o.total)||(note?'':`<div class="inbtop-sub inbtop-base" data-inbbuy title="Доля оплаченных заказов среди всех заказов отбора">${esc(inbBuyText(all))}</div>`)}
      </div>
      ${cards.map(card).join('')}${refCard}
    </div>`;
}
async function inbSumsLoad(totalCount){
  const key=inbSumKey(totalCount);
  if(_inbSum.busy===key)return;
  _inbSum.busy=key;
  try{
    const CH=1000,parts=[];
    for(let a=0;a<totalCount;a+=CH)parts.push([a,Math.min(a+CH-1,totalCount-1)]);
    let sa=0,st=0,sc=0,sk=0,sp=0,sz=0,sm=0,sq=0,n=0;
    if(inbZpOn())await inbRatesLoad();            // ставки для карточки «ЗП курьера»
    for(let i=0;i<parts.length;i+=6){
      const rs=await Promise.all(parts.slice(i,i+6).map(([a,b])=>inboundApplyServerFilters(
        sb.from('inbound_orders').select(inbSel('price,total_price,courier_status_id,courier_cash,courier_no,city,send_status,delivery_eff')).order('created_at',{ascending:false}).order('id',{ascending:false}).range(a,b))));
      for(const r of rs){if(r.error)throw r.error;(r.data||[]).forEach(o=>{const tt=inbSumT(o),pk=inbPayKindOf(o.courier_status_id),ck=inbCashKaspi(o,tt);sa+=inbSumA(o);st+=tt;sc+=ck[0];sk+=ck[1];sz+=inbRateOf(o);if(pk||inbPaidSt(o.courier_status_id)){sp+=tt;sq++;}else if(inbMailPaid(o)){sp+=tt;sm+=tt;sq++;}n++;});}
      if(key!==inbSumKey(totalCount))return;         // пока считали, фильтр сменили
    }
    _inbSum={key,at:Date.now(),a:sa,t:st,c:sc,k:sk,p:sp,z:sz,m:sm,q:sq,n,busy:''};
    inbSumPaint(_inbSum);
  }catch(e){console.error('inbSumsLoad',e);
    document.querySelectorAll('[data-inbsum="all-a"],[data-inbsum="all-t"],[data-inbsum^="ks-"]').forEach(el=>{el.textContent='не посчиталось';});}
  finally{if(_inbSum.busy===key)_inbSum.busy='';}
}

/* Дата оплаты — наша колонка (inbound_orders.pay_date, db/92): отправитель её не присылает.
   Ставится в карточке или сразу отмеченным заказам; пустая дата снимает отметку. */
function inbPayDateModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  showModal('Проставить дату оплаты',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>Дата оплаты</label><input type="date" id="inbPayDate" value="${esc(localToday())}"></div>
    <div class="hint">Очистите дату, чтобы снять отметку об оплате у отмеченных заказов.</div>`,
    async()=>{
      const d=String($('inbPayDate').value||'').trim();
      if(!d&&!confirm('Снять дату оплаты у отмеченных заказов?'))return false;
      let done=0,fail='';
      const changed=new Set();
      for(let i=0;i<ids.length;i+=200){
        const {data,error}=await sb.from('inbound_orders').update({pay_date:d||null}).in('id',ids.slice(i,i+200)).select('id');
        if(error){fail=dbErrText(error);break;}
        (data||[]).forEach(r=>changed.add(r.id));
        done+=(data||[]).length;
      }
      (S.inbound_orders||[]).forEach(o=>{if(changed.has(o.id))o.pay_date=d||null;});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: дата оплаты ${d?fmtDate(d):'снята'} — заказов ${done}`,meta:{count:done,pay_date:d||null}});
      drawInboundOrders();
      if(fail){showInfo('Проставлено не всем',`<div class="hint">Проставлено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`Дата оплаты ${d?'проставлена':'снята'}: ${done}`:'Ни один заказ не изменён');
      return true;
    },{mid:true});
}

/* ---------- район города, статусы курьера / проверки / контроля, номер курьера ---------- */
/* Просьба владельца 02.12.2026. Колонки НАШИ (db/93): отправитель их не присылает и при
   обновлении заказа не трогает. Район — справочник «Районы» из «Настроек», три статуса —
   справочник extra_statuses (помощники в js/01-yadro.js), номер курьера — текст: кому заказ
   отдан в доставку. Всё меняется прямо в гриде; номер курьера ещё и пачкой через «Действие». */
function inbDistrictName(o){
  const d=o&&o.district_id?(S.districts||[]).find(x=>x.id===o.district_id):null;
  return d?(d.name||''):'';
}
// районы группами по городам; группа города самого заказа — первой
function inbDistrictOptions(selId,cityText){
  const by={};
  districtsOf('cpa','',selId).forEach(d=>{
    const c=(S.cities||[]).find(x=>x.id===d.city_id);
    const k=c?(c.name||'—'):'Город не указан';
    (by[k]=by[k]||[]).push(d);
  });
  const ct=String(cityText||'').trim().toLowerCase();
  const names=Object.keys(by).sort((a,b)=>{
    const am=ct&&a.toLowerCase()===ct?0:1,bm=ct&&b.toLowerCase()===ct?0:1;
    return am-bm||a.localeCompare(b,'ru');
  });
  return '<option value="">— нет —</option>'+names.map(n=>`<optgroup label="${esc(n)}">${
    by[n].slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru'))
      .map(d=>`<option value="${d.id}" ${d.id===selId?'selected':''}>${esc(d.name||'—')}</option>`).join('')}</optgroup>`).join('');
}
/* ЯЧЕЙКИ СО СПИСКОМ — «ЛЕНИВЫЕ» (02.12.2026). Сначала в каждой ячейке района и статусов
   лежал свой <select> со всеми пунктами. На странице в 2000 строк это 10 000 списков и
   81 000 пунктов, 221 тысяча элементов на странице — сайт вставал (жалоба владельца).
   Теперь в ячейке только значок, а список создаётся в момент, когда на ячейку навели мышь
   или коснулись её (inbLazyMake): человек нажимает уже на настоящий список. Обработчики —
   по одному на таблицу, а не по одному на ячейку (inbBindCells). */
function inbDistrictCell(o){
  const label='Район города',name=inbDistrictName(o);
  if(!inbCanEdit())return `<td data-label="${label}">${name?esc(name):'—'}</td>`;
  return `<td data-label="${label}"><div class="status-cell inb-lz" data-lz="d" title="Изменить район города"><span class="inb-cellval${name?'':' is-empty'}">${name?esc(name):'— нет —'}</span></div></td>`;
}
// статус курьера / проверки / контроля
function inbXCell(kind,o){
  const label=EXTRA_STATUS_KINDS[kind],id=extraStatusEff(kind,o)||'';   // пустые «проверка» и «контроль» — «В работе»
  const st=extraStatusObj(id)||{};
  const badge=`<span class="status-badge" style="${extraStatusStyle(st)}">${id?esc(st.name||'—'):'— нет —'}</span>`;
  const at=typeof extraStatusAtHtml==='function'?extraStatusAtHtml(kind,o):'';   // когда поставлен статус курьера
  // статус из набора «ОПЛ Общие» меняют только администратор и администратор логистики (правило в базе)
  if(kind==='courier'&&inbCanEdit()&&courierStatusOplOnly(o,true))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell inb-lz" data-lz="x:${kind}" title="${COURIER_ST_OPL_HINT}">${badge}</div>${at}</td>`;
  if(kind==='courier'&&inbCanEdit()&&courierStatusFrozen(o,true))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell" title="${COURIER_ST_LOCK_HINT_CPA}">${badge}</div>${at}</td>`;
  if(kind==='control'&&inbCanEdit()&&!controlStatusCan())return `<td data-label="${label}" class="td-xstatus"><div class="status-cell" title="${CONTROL_LOCK_HINT}">${badge}</div>${at}</td>`;
  if(!inbCanEdit())return `<td data-label="${label}" class="td-xstatus"><div class="status-cell">${badge}</div>${at}</td>`;
  return `<td data-label="${label}" class="td-xstatus"><div class="status-cell inb-lz" data-lz="x:${kind}" title="${label}: изменить">${badge}</div>${at}</td>`;
}
// создаёт список в ячейке (один раз) и возвращает его
function inbLazyMake(cell){
  let sel=cell.querySelector('select');
  if(sel)return sel;
  const tr=cell.closest('[data-inbrow]');
  const o=tr&&(S.inbound_orders||[]).find(x=>x.id===tr.dataset.inbrow);
  if(!o)return null;
  const lz=cell.dataset.lz||'';
  sel=document.createElement('select');sel.className='status-overlay';
  if(lz==='st'){
    sel.dataset.inbstatus=o.id;sel.title='Изменить статус заказа';
    // оба набора («СРА к/с» и «Почта»): статус можно поставить любой, каким бы ни был тип доставки
    sel.innerHTML=orderStatusOptions(o.order_status_id,{spa:true,kind:''});
    sel.onchange=()=>inbSetOrderStatus(sel);
  }else if(lz==='d'){
    sel.title='Изменить район города';
    sel.innerHTML=inbDistrictOptions(o.district_id,o.city);
    sel.onchange=()=>inbDistrictChange(sel,o);
  }else if(lz.indexOf('x:')===0){
    const kind=lz.slice(2);
    sel.dataset.xkind=kind;sel.title=EXTRA_STATUS_KINDS[kind]+': изменить';
    sel.innerHTML=extraStatusOptions(kind,extraStatusEff(kind,o)||'',null,kind==='courier'&&courierStatusOplOnly(o,true));
    sel.onchange=()=>extraStatusSet(sel,'inbound_orders',o,'Заказ CPA '+(o.code||o.external_id||''));
  }else if(lz.indexOf('l:')===0){
    const kind=lz.slice(2);
    sel.title=INB_LOGI_LABEL[kind]+': выбрать';
    sel.innerHTML=inbLogiOptions(kind,o[INB_LOGI_FIELD[kind]]);
    sel.onchange=()=>inbLogiChange(sel,o,kind);
  }else if(lz==='c'){
    sel.title='Курьер: выбрать';
    sel.innerHTML=inbCourierSelectOptions(o.courier_no);
    sel.onchange=()=>inbCourierCellChange(sel,o);
  }else if(lz.indexOf('k:')===0){
    // статусы KET («Статус отправки», «Статус посылки»): пустого пункта нет — стереть статус нельзя, только сменить
    const field=lz.slice(2);
    const cur=o[field]==null?'':String(o[field]);
    const d=ketDict(field,cur);                  // без удалённых у нас; текущий статус заказа в списке остаётся
    sel.title=(field==='send_status'?'Статус отправки':'Статус посылки')+': изменить';
    sel.innerHTML=(cur===''||!d[cur]?`<option value="${esc(cur)}" selected>${cur===''?'— нет —':'код '+esc(cur)}</option>`:'')
      +Object.keys(d).map(c=>`<option value="${esc(c)}" ${c===cur?'selected':''}>${esc(d[c])}</option>`).join('');
    sel.onchange=()=>inbKetCellChange(sel,o,field);
  }else return null;
  cell.appendChild(sel);
  return sel;
}
/* СТАТУСЫ KET МОЖНО МЕНЯТЬ В ЯЧЕЙКЕ (просьба владельца 04.12.2026): «Статус отправки» и «Статус посылки».
   Это правка У НАС — в KET она не уходит (метода обновления у KET нет), и синхронизация вернёт значение KET,
   когда заказ в KET в следующий раз изменится («кто прав — последнее изменение», как у статуса курьера).
   Сменили «Статус отправки» — наш «Статус заказа» встаёт сам по таблице ket_send_order_map (триггер базы
   inbound_orders_send_manual, db/127): ответ запроса приносит новый статус заказа и время «отправлен в нас. пункт». */
function inbKetCell(field,o){
  const label=field==='send_status'?'Статус отправки':'Статус посылки';
  const v=o[field]==null?'':String(o[field]);
  const txt=field==='send_status'?ketSendLabel(o[field]):ketKzLabel(o[field]);
  if(!inbCanEdit())return `<td data-label="${label}">${esc(txt)}</td>`;
  return `<td data-label="${label}"><div class="status-cell inb-lz" data-lz="k:${field}" title="${label}: изменить"><span class="inb-cellval${v===''?' is-empty':''}">${v===''?'— нет —':esc(txt)}</span></div></td>`;
}
/* Статус курьера заказа сменила БАЗА (07.12.2026: заказ поставили «На доставку» или перенесли ему дату доставки —
   все статусы, кроме оплаченных, становятся «УТОЧНИТЬ»): кладём новое значение в строку и перерисовываем её ячейку. */
function inbCourierStApply(o,row,tr){
  o.courier_status_id=row.courier_status_id||null;
  if('courier_status_at' in row)o.courier_status_at=row.courier_status_at;
  if('courier_time' in row)o.courier_time=row.courier_time;
  const lz=tr&&tr.querySelector('.inb-lz[data-lz="x:courier"]');
  const td=lz&&lz.closest('td');
  if(td)td.outerHTML=inbXCell('courier',o);
}
/* «Сумму итого» сменила БАЗА (07.12.2026: статус курьера «карта партнёр» ставит ей 0, снятие статуса возвращает
   прежнюю): кладём значение в строку, перерисовываем ячейку и просим пересчитать карточки шапки. */
/* КТО МЕНЯЕТ СУММУ ЗАКАЗА FULLFILMENT (решение владельца 07.12.2026): администратор, роль «Статус Проверки…» и
   руководитель отдела Fulfillment. Остальным поля «Сумма» и «Сумма итого» в карточке закрыты. Главное правило —
   в базе (триггер inbound_orders_amount_guard, inb_sum_can_edit): отказ получит и прямой запрос. Сумму по-прежнему
   меняют сами правило «карта партнёр → 0», синхронизация с KET и приём заказов — у них нет вошедшего сотрудника. */
function inbSumCanEdit(o){
  if(isAdmin())return true;
  // 15.12.2026: отметка «Менять сумму почтовых заказов» в карточке сотрудника — только почтовые (то же проверяет база)
  if(o&&S.me&&S.me.cpa_sum_mail&&typeof inboundDeliveryType==='function'&&inboundDeliveryType(o)==='mail')return true;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  const n=String((r&&r.name)||'').trim();
  return /^статус\s+проверки/i.test(n)||/^руководитель\s+отдела\s+(к\/с|ful+fil+ment)/i.test(n);
}
function inbTotalApply(o,tot,tr){
  const was=o.total_price==null?null:+o.total_price,now=tot==null?null:+tot;
  if(was===now)return;
  o.total_price=tot;
  const col=(typeof INB_COLUMNS!=='undefined'?INB_COLUMNS:[]).find(c=>c.key==='total');
  const td=tr&&[...tr.children].find(x=>x.getAttribute&&x.getAttribute('data-label')==='Сумма итого');
  if(td&&col)td.outerHTML=col.cell(o);
  _inbSum.key='';
}
async function inbKetCellChange(sel,o,field){
  const old=o[field]==null?'':String(o[field]),next=sel.value;
  if(next===old||next==='')return;
  const label=field==='send_status'?'Статус отправки':'Статус посылки';
  const nm=c=>c===''?'—':(field==='send_status'?ketSendLabel(c):ketKzLabel(c));
  sel.disabled=true;
  let row=null,err='';
  // .select — чтобы отличить запись от молчаливого отказа правила доступа и забрать статус заказа, который поставила база
  try{const r=await sb.from('inbound_orders').update({[field]:next}).eq('id',o.id).select('id,send_status,status_kz,order_status_id,sent_to_city_at,logistics_operator,courier_status_id,courier_status_at,courier_time,packed_at');
    if(r.error)err=dbErrText(r.error);else row=(r.data||[])[0]||null;}
  catch(e){err=dbErrText(e);}
  sel.disabled=false;
  if(!row){sel.value=old;toast(label+': не сохранено'+(err?' — '+err:' — нет прав или заказ удалён'));return;}
  const oldSt=o.order_status_id||null;
  o[field]=row[field]==null?next:row[field];
  // «На доставку» + дата доставки закрепляет заказ за оператором логистики (триггер inb_logist_own)
  if('logistics_operator' in row&&row.logistics_operator!==o.logistics_operator){o.logistics_operator=row.logistics_operator;
    const oc=sel.closest('tr')&&sel.closest('tr').querySelector('td[data-col="logistics_operator"]');if(oc)oc.textContent=row.logistics_operator||'—';}
  // «Упакован» ставит дату упаковки (триггер inb_packed_stamp, 16.12.2026) — показываем сразу
  if('packed_at' in row&&row.packed_at!==o.packed_at){o.packed_at=row.packed_at;
    const pc=sel.closest('tr')&&sel.closest('tr').querySelector('td[data-col="packed_at"]');if(pc)pc.outerHTML=inbPackedCell(o);}
  const v=sel.parentElement.querySelector('.inb-cellval');
  if(v){v.textContent=nm(String(o[field]));v.classList.remove('is-empty');}
  const changes=[{field,label,old:nm(old),new:nm(String(o[field]))}];
  const tr=sel.closest('tr');
  // розовая строка — «Статус отправки: Оплачен» (08.12.2026)
  if(tr){tr.classList.toggle('inb-paid',String(o.send_status==null?'':o.send_status)==='5');tr.classList.toggle('inb-ref',String(o.send_status==null?'':o.send_status)==='4');}
  // «На доставку» ставит статус курьера «УТОЧНИТЬ» (правило базы delivery_utochnit_auto) — показываем сразу
  if('courier_status_id' in row&&(row.courier_status_id||null)!==(o.courier_status_id||null))inbCourierStApply(o,row,tr);
  // база могла сменить наш статус заказа — показываем его в соседней ячейке без перерисовки таблицы
  if((row.order_status_id||null)!==oldSt){
    o.order_status_id=row.order_status_id||null;
    const so=(o.order_status_id&&orderStatusObj(o.order_status_id))||{};
    const cell=tr&&tr.querySelector('[data-label="Статус заказа СРА к/с"]');
    const badge=cell&&cell.querySelector('.status-badge');
    if(badge){badge.textContent=o.order_status_id?(so.name||'—'):'— нет —';if(typeof inbStatusBadgeStyle==='function')badge.style.cssText=inbStatusBadgeStyle(so);}
    const os=cell&&cell.querySelector('select');if(os)os.remove();     // список соберётся заново с новым выбранным
    if(INB_ORDER_STATUS_ON)changes.push({field:'order_status_id',label:'Статус заказа',old:(orderStatusObj(oldSt)||{}).name||'—',new:so.name||'—'});
  }
  if(row.sent_to_city_at!==undefined&&row.sent_to_city_at!==o.sent_to_city_at){
    o.sent_to_city_at=row.sent_to_city_at;
    const c2=tr&&tr.querySelector('[data-label="Отправлен в нас. пункт получателя"]');
    if(c2)c2.textContent=o.sent_to_city_at?fmtDateTime(o.sent_to_city_at):'—';
  }
  logAction('update','inbound_orders',{entity_id:o.id,entity_label:'Заказ CPA '+(o.code||o.external_id||''),changes});
  toast(label+' обновлён'+(INB_ORDER_STATUS_ON&&changes.length>1?' · статус заказа: '+changes[1].new:''));
}
async function inbDistrictChange(sel,o){
  const old=o.district_id||null,next=sel.value||null;
  if(old===next)return;
  const oldName=inbDistrictName(o);
  const nd=(S.districts||[]).find(x=>x.id===next);
  sel.disabled=true;
  const ok=await inbSaveField(o,'district_id',next,'Район города',oldName,nd?nd.name:'');
  sel.disabled=false;
  if(!ok){sel.value=old||'';return;}
  const v=sel.parentElement.querySelector('.inb-cellval');
  if(v){v.textContent=nd?(nd.name||'—'):'— нет —';v.classList.toggle('is-empty',!nd);}
  toast('Район города обновлён');
}
function inbCourierNoCell(o){
  const label='Курьер',txt=inbCourierLabel(o.courier_no);
  if(!inbCanEdit())return `<td data-label="${label}">${txt?esc(txt):'—'}</td>`;
  return `<td data-label="${label}"><div class="status-cell inb-lz" data-lz="c" title="Выбрать курьера"><span class="inb-cellval${txt?'':' is-empty'}">${txt?esc(txt):'— не назначен —'}</span></div></td>`;
}
/* НОМЕРА КУРЬЕРОВ ПО ЗАКАЗАМ — из карточек сотрудников (profiles.courier_no, db/96). Список
   сотрудников читает только тот, у кого право «Сотрудники», поэтому номера с именами отдаёт
   отдельная функция базы; спрашиваем её раз в пять минут. */
let _inbCourierDir=[],_inbCourierDirAt=0,_inbCourierDirBusy=false;
// номер сравниваем как число: «001» и «1» — один курьер (так же считает кабинет доставщика, db/107)
// номер без ведущих нулей: «001» → «1»
function inbCourierKey(no){const n=String(no||'').trim();return /^\d{1,7}$/.test(n)?String(parseInt(n,10)):n;}
// что показывать вместо номера: имя курьера, а неизвестный номер — «№ N»
// «Курьер» в окне звонка и в «Истории звонков»: номер курьера и имя («№ 12 · Имя»); не назначен — так и пишем
function inbCallCourierHtml(no){
  const n=String(no||'').trim();
  if(!n)return '<span class="muted">не назначен</span>';
  const nm=inbCourierName(n);
  return esc('№ '+(/^\d{1,7}$/.test(n)?String(parseInt(n,10)):n)+(nm?' · '+nm:''));
}
function inbCourierLabel(no){const n=String(no||'').trim();if(!n)return '';return inbCourierName(n)||('№ '+n);}
// список курьеров для выбора: значение — номер, подпись — имя. Номер заказа, которого нет в «Сотрудниках», остаётся пунктом
function inbCourierSelectOptions(cur,emptyText){
  const ck=inbCourierKey(cur);
  const list=[..._inbCourierDir].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru'));
  let h=`<option value="">${esc(emptyText||'— не назначен —')}</option>`;
  if(ck&&!list.some(c=>String(c.no)===ck))h+=`<option value="${esc(String(cur).trim())}" selected>№ ${esc(String(cur).trim())}</option>`;
  h+=list.map(c=>`<option value="${esc(String(c.no))}" ${String(c.no)===ck?'selected':''}>${esc((c.name?c.name+' · ':'')+'№ '+c.no+(c.city?' · '+c.city:''))}</option>`).join('');
  return h;
}
// поиск в списке <select> (19.12.2026): поле над списком сужает пункты по тексту; выбранный и пустой пункт остаются
function selFilter(id,q){
  const sel=$(id);if(!sel)return;
  if(!sel._all)sel._all=[...sel.options].map(o=>({v:o.value,t:o.textContent}));
  const cur=sel.value,n=s=>String(s||'').toLowerCase().replace(/ё/g,'е');
  const ws=n(q).split(/\s+/).filter(Boolean);
  const keep=sel._all.filter(o=>!o.v||o.v===cur||ws.every(w=>n(o.t).includes(w)));
  sel.innerHTML=keep.map(o=>`<option value="${esc(o.v)}"${o.v===cur?' selected':''}>${esc(o.t)}</option>`).join('');
  const hit=keep.filter(o=>o.v);if(ws.length&&hit.length===1&&!cur){sel.value=hit[0].v;}
}
function selSearchHtml(id,ph){return `<input type="search" placeholder="${esc(ph||'Поиск курьера: имя, номер, город')}" oninput="selFilter('${id}',this.value)" style="width:100%;margin-bottom:6px">`;}
function inbCourierName(no){const n=String(no||'').trim();if(!n)return '';const k=/^\d{1,7}$/.test(n)?String(parseInt(n,10)):n;const c=_inbCourierDir.find(x=>String(x.no)===k);return c?c.name:'';}
// подсказки при вводе: номера курьеров и номера, уже стоящие у заказов в памяти
function inbCourierNos(){
  const out=new Set(_inbCourierDir.map(c=>String(c.no)));
  (S.inbound_orders||[]).forEach(o=>{const n=String(o.courier_no||'').trim();if(n)out.add(n);});
  return [...out].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
}
function inbCourierOptions(){return inbCourierNos().map(n=>`<option value="${esc(n)}">${esc(inbCourierName(n))}</option>`).join('');}
// общий список подсказок для полей номера курьера в гриде (один на страницу, а не по одному на строку)
function inbCourierFilterOptions(){
  const cur=String(inbFilter.courierNo||'').trim();
  const emp=inbCourierNoIsEmptyMark(cur);
  return `<option value="">Курьер: все</option><option value="-" ${emp?'selected':''}>— курьер не назначен —</option>`
    +inbCourierSelectOptions(emp?'':cur,'').replace(/^<option value="">[^<]*<\/option>/,'');
}
function inbCourierDatalist(){
  let dl=$('inbCnoAll');
  if(!dl){dl=document.createElement('datalist');dl.id='inbCnoAll';document.body.appendChild(dl);}
  dl.innerHTML=inbCourierOptions();
}
async function inbCourierDirLoad(){
  if(_inbCourierDirBusy||Date.now()-_inbCourierDirAt<300000){inbCourierDatalist();return;}
  _inbCourierDirBusy=true;
  try{
    const {data,error}=await sb.rpc('jyldam_courier_numbers');
    if(!error){_inbCourierDir=(data||[]).map(r=>({no:r.no,name:r.name||'',city:r.city||''}));_inbCourierDirAt=Date.now();}
  }catch(e){}
  _inbCourierDirBusy=false;
  inbCourierDatalist();
  // имена курьеров — подсказкой у уже нарисованных полей
  const _byId=new Map((S.inbound_orders||[]).map(x=>[x.id,x]));
  document.querySelectorAll('#inboundTable [data-inbrow] .inb-lz[data-lz="c"]').forEach(c=>{
    const tr=c.closest('[data-inbrow]'),o=_byId.get(tr.dataset.inbrow);
    const v=c.querySelector('.inb-cellval');if(o&&v&&o.courier_no)v.textContent=inbCourierLabel(o.courier_no);
    const sl=c.querySelector('select');if(sl&&o)sl.innerHTML=inbCourierSelectOptions(o.courier_no);});
  const f=$('inbcourierno');if(f&&f.tagName==='SELECT')f.innerHTML=inbCourierFilterOptions();else if(f)f.textContent=inbCourierNoLabel();
}
// запись одного поля заказа из ячейки грида; .select отличает запись от молчаливого отказа правила доступа
async function inbSaveField(o,field,next,label,oldText,newText){
  let ok=false,err='';
  try{const r=await sb.from('inbound_orders').update({[field]:next}).eq('id',o.id).select('id');
    ok=!r.error&&(r.data||[]).length>0;if(r.error)err=dbErrText(r.error);}
  catch(e){err=dbErrText(e);}
  if(!ok){toast(label+': не сохранено'+(err?' — '+err:' — нет прав или заказ удалён'));return false;}
  o[field]=next;
  logAction('update','inbound_orders',{entity_id:o.id,entity_label:'Заказ CPA '+(o.code||o.external_id||''),
    changes:[{field,label,old:oldText||'—',new:newText||'—'}]});
  return true;
}
function inbBindCells(){
  const box=$('inboundTable');if(!box)return;
  inbCourierDirLoad();
  inbLogiLoad();
  const row=id=>(S.inbound_orders||[]).find(x=>x.id===id);
  // список в ячейке появляется раньше нажатия: при наведении мыши или касании
  const make=e=>{const c=e.target&&e.target.closest&&e.target.closest('.inb-lz');if(c)inbLazyMake(c);};
  box.addEventListener('pointerover',make,{passive:true});
  box.addEventListener('touchstart',make,{passive:true});
  // запасной путь: нажали, а списка под пальцем ещё не было — создаём и открываем сами
  box.addEventListener('click',e=>{
    const pick=e.target.closest&&e.target.closest('[data-inbcallpick]');
    if(pick){e.stopPropagation();const po=row(pick.dataset.inbcallpick);if(po)inbCallPick(po);return;}
    const more=e.target.closest&&e.target.closest('[data-inbmore]');
    if(more){e.stopPropagation();inbRowMenu(more);return;}
    const ch=e.target.closest&&e.target.closest('[data-inbcallhist]');
    if(ch){e.stopPropagation();const co=row(ch.dataset.inbcallhist);if(co)inbCallHistModal(co);return;}
    const cm=e.target.closest&&e.target.closest('[data-inbcmt]');
    if(cm){if(e.target.tagName!=='TEXTAREA'){const mo=row(cm.dataset.inbcmt);if(mo)inbCommentEdit(cm,mo);}return;}
    const c=e.target.closest&&e.target.closest('.inb-lz');
    if(!c||e.target.tagName==='SELECT'||e.target.tagName==='OPTION')return;
    const sel=inbLazyMake(c);if(!sel)return;
    try{if(typeof sel.showPicker==='function')sel.showPicker();else sel.focus();}catch(_){try{sel.focus();}catch(__){}}
  });
}
/* КОММЕНТАРИЙ ПИШЕТСЯ ПРЯМО В ЯЧЕЙКЕ ГРИДА (просьба владельца 07.12.2026). Нажали на ячейку — поле; Enter или уход
   из поля сохраняет, Shift+Enter — новая строка, Escape — отмена. Вместе с текстом пишется отметка «исправлено у нас»
   (edited_fields), иначе отправитель при следующем обновлении заказа комментарий стёр бы; в KET правка уходит
   обратной передачей, как из карточки. */
function inbCommentPaint(td,o){
  td.title=o.comment||'Нажмите, чтобы написать комментарий';
  td.innerHTML=`<span class="inb-cmt-t${o.comment?'':' is-empty'}">${esc(o.comment||'написать…')}</span>`;
}
function inbCommentEdit(td,o){
  if(td.querySelector('textarea'))return;
  const ta=document.createElement('textarea');
  ta.className='inb-cmt-in';ta.rows=2;ta.maxLength=500;ta.value=o.comment||'';
  td.innerHTML='';td.appendChild(ta);ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);
  let done=false;
  const finish=async save=>{
    if(done)return;done=true;
    const next=String(ta.value||'').replace(/\s+$/,'').trim(),old=String(o.comment||'').trim();
    if(!save||next===old){inbCommentPaint(td,o);return;}
    ta.disabled=true;
    const keep=[...new Set([...(Array.isArray(o.edited_fields)?o.edited_fields:[]),'comment'])];
    const patch={comment:next||null,edited_fields:keep,edited_at:new Date(nowMs()).toISOString(),edited_by_name:(S.me&&S.me.full_name)||''};
    let ok=false,err='';
    try{const r=await sb.from('inbound_orders').update(patch).eq('id',o.id).select('id');
      ok=!r.error&&(r.data||[]).length>0;if(r.error)err=dbErrText(r.error);}
    catch(e){err=dbErrText(e);}
    if(!ok){toast('Комментарий не сохранён'+(err?' — '+err:' — нет прав или заказ удалён'));inbCommentPaint(td,o);return;}
    Object.assign(o,patch);
    if(td.isConnected)inbCommentPaint(td,o);
    logAction('update','inbound_orders',{entity_id:o.id,entity_label:'Заказ CPA '+(o.code||o.external_id||''),
      changes:[{field:'comment',label:'Комментарий',old:old||'—',new:next||'—'}]});
    toast(next?'Комментарий сохранён':'Комментарий убран');
  };
  ta.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finish(true);}
    else if(e.key==='Escape'){e.preventDefault();finish(false);}
    e.stopPropagation();
  };
  ta.onblur=()=>finish(true);
  ta.onclick=e=>e.stopPropagation();
}
// курьер в ячейке грида: в заказ пишется номер, на экране — имя
async function inbCourierCellChange(sel,o){
  const old=String(o.courier_no||'').trim(),next=String(sel.value||'').trim();
  if(inbCourierKey(old)===inbCourierKey(next))return;
  sel.disabled=true;
  const ok=await inbSaveField(o,'courier_no',next||null,'Курьер',inbCourierLabel(old),inbCourierLabel(next));
  sel.disabled=false;
  if(!ok){sel.value=old;return;}
  const v=sel.parentElement.querySelector('.inb-cellval'),t=inbCourierLabel(next);
  if(v){v.textContent=t||'— не назначен —';v.classList.toggle('is-empty',!t);}
  toast(next?('Заказ назначен курьеру: '+t):'Курьер снят');
}
/* «НАЗНАЧИТЬ НОМЕР КУРЬЕРА» отмеченным заказам — одним запросом на двести заказов. */
/* «Назначить номер курьера» (09.12.2026, просьба владельца): вместо выпадающего списка — список курьеров
   как в фильтре грида: поиск, города слева кнопками, галочка; в строке имя, номер курьера и город.
   Отмечается один курьер (галочка другого снимает прежнюю); «— снять курьера —» — отдельной строкой. */
async function inbAssignCourierModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  const dir=[...(_inbCourierDir||[])].sort((a,b)=>(Number(a.no)||0)-(Number(b.no)||0));
  const cc={};dir.forEach(c=>{const k=c.city||'-';cc[k]=(cc[k]||0)+1;});
  const top=['Астана','Алматы'],ord=k=>top.indexOf(k)<0?9:top.indexOf(k);
  const cities=Object.keys(cc).filter(k=>k!=='-').sort((a,b)=>ord(a)-ord(b)||a.localeCompare(b,'ru'));
  let pick=null, city='', q='';
  const norm=t=>String(t||'').toLowerCase().replace(/ё/g,'е');
  const listHtml=()=>{
    const ws=norm(q).split(/\s+/).filter(Boolean);
    const rows=dir.filter(c=>(!city||(c.city||'-')===city)&&ws.every(w=>norm((c.name||'')+' '+c.no+' '+(c.city||'')).includes(w)));
    return `<label class="acn-row acn-off${pick===''?' on':''}"><input type="checkbox" data-acn="" ${pick===''?'checked':''}><i>— снять курьера —</i></label>`
      +(rows.length?rows.map(c=>`<label class="acn-row${pick===String(c.no)?' on':''}"><input type="checkbox" data-acn="${esc(String(c.no))}" ${pick===String(c.no)?'checked':''}>
        <b>${esc(c.name||('№ '+c.no))}</b><span class="acn-no">№ ${esc(String(c.no))}</span><span class="acn-city">${esc(c.city||'город не указан')}</span></label>`).join('')
        :'<div class="hint" style="padding:10px">Никого не нашлось</div>');
  };
  const chips=()=>[['','Все города',dir.length],...cities.map(k=>[k,k,cc[k]]),...(cc['-']?[['-','Город не указан',cc['-']]]:[])]
    .map(([k,l,n])=>`<button type="button" class="acn-chip${city===k?' on':''}" data-acncity="${esc(k)}">${esc(l)} <span>${n}</span></button>`).join('');
  const ov=showModal('Назначить номер курьера',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 10px">Отмечено заказов: <b>${ids.length}</b>. Отметьте курьера галочкой.</p>
    <div class="acn">
      <div class="acn-side" id="acnSide">${chips()}</div>
      <div class="acn-main">
        <input id="acnQ" placeholder="Поиск: имя, номер курьера, город…" autocomplete="off">
        <div class="acn-pick" id="acnPick">Курьер не выбран</div>
        <div class="acn-list" id="acnList">${listHtml()}</div>
      </div>
    </div>`,
    async()=>{
      if(pick===null){toast('Отметьте курьера или «— снять курьера —»');return false;}
      const no=String(pick||'').trim();
      if(!no&&!confirm('Снять курьера у отмеченных заказов?'))return false;
      let done=0,fail='';
      const changed=new Set();
      for(let i=0;i<ids.length;i+=200){
        const {data,error}=await sb.from('inbound_orders').update({courier_no:no||null}).in('id',ids.slice(i,i+200)).select('id');
        if(error){fail=dbErrText(error);break;}
        (data||[]).forEach(r=>changed.add(r.id));
        done+=(data||[]).length;
      }
      (S.inbound_orders||[]).forEach(o=>{if(changed.has(o.id))o.courier_no=no||null;});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: номер курьера «${no||'снят'}» — заказов ${done}`,meta:{count:done,courier_no:no||null}});
      drawInboundOrders();
      if(fail){showInfo('Назначено не всем',`<div class="hint">Назначено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?(no?`Курьеру ${inbCourierLabel(no)} назначено заказов: ${done}`:`Курьер снят: ${done}`):'Ни один заказ не изменён');
      return true;
    },{mid:true});
  const w=(ov&&ov.querySelector)?ov:document;
  const redraw=()=>{w.querySelector('#acnList').innerHTML=listHtml();
    const c=pick?dir.find(x=>String(x.no)===pick):null;
    w.querySelector('#acnPick').innerHTML=pick===null?'Курьер не выбран':(pick===''?'<b>Снять курьера</b> у отмеченных заказов':`Выбран: <b>${esc(c?c.name:'№ '+pick)}</b> · № ${esc(pick)}${c&&c.city?' · '+esc(c.city):''}`);};
  w.querySelector('#acnQ').oninput=e=>{q=e.target.value;redraw();};
  w.querySelector('#acnSide').onclick=e=>{const b=e.target.closest('[data-acncity]');if(!b)return;city=b.dataset.acncity;w.querySelector('#acnSide').innerHTML=chips();redraw();};
  w.querySelector('#acnList').onchange=e=>{const i=e.target.closest('[data-acn]');if(!i)return;pick=i.checked?i.dataset.acn:null;redraw();};
  setTimeout(()=>{const i=w.querySelector('#acnQ');if(i)i.focus();},50);
}

/* ---------- «Изменить статус» отмеченным заказам ---------- */
/* Просьба владельца 02.12.2026: «выбрал статус „В работе", вышли 30 заказов — массово
   перенести их в другой статус». Меняется один из четырёх статусов: заказа (СРА к/с),
   курьера, проверки, контроля.

   СТАТУС ЗАКАЗА ЗАВИСИТ ОТ ТИПА ДОСТАВКИ: у курьерского заказа набор «СРА к/с», у почтового —
   «Почта», и это разные строки справочника, даже когда называются одинаково. Поэтому
   выбранное НАЗВАНИЕ ставится каждому заказу статусом ЕГО набора; если в наборе заказа
   такого названия нет, заказ пропускается и число пропущенных называется в итоге. */
function inbBulkStatusOptions(what){
  if(what==='order')return orderStatusOptions('',{spa:true,kind:'',empty:'— выберите статус —'})+'<option value="-none">— снять статус —</option>';
  // статусы KET (06.12.2026): «Статус посылки» и «Статус отправки» — стереть их нельзя, только сменить
  if(what==='ksend'||what==='kkz'){const d=ketDict(what==='ksend'?'send_status':'status_kz');
    return '<option value="">— выберите статус —</option>'+Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}">${esc(d[c])}</option>`).join('');}
  return extraStatusOptions(what,'','— выберите статус —')+'<option value="-none">— снять статус —</option>';
}
/* «МАССОВЫЕ ИЗМЕНЕНИЯ» В FULLFILMENT (просьба владельца 07.12.2026, список администратора логистики): отмеченным
   заказам одним окном — статус отправки, статус посылки, курьер и дата доставки. Меняется только выбранное.
   Статусы и курьер пишутся одним запросом на двести заказов; дата — функцией базы inb_bulk_delivery_date (она же
   отмечает дату «исправлено у нас» и сохраняет время суток). Всё уходит в KET обратной передачей. Правила прежние:
   оператор логистики не трогает статус посылки и дату заказов, закреплённых за другим оператором; дату
   доставленного заказа («ОПЛ…») меняют только администратор и администратор логистики — такие заказы пропускаются. */
async function inbBulkEditModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  const keep='— не менять —';
  const kopts=f=>{const d=typeof ketDict==='function'?ketDict(f):{};
    return `<option value="">${keep}</option>`+Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}">${esc(d[c])}</option>`).join('');};
  const td=localToday(),tm=localDaysAgo(-1);
  showModal('Массовые изменения',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>. Меняется только то, что вы выберете.</p>
    <div class="grid2">
      <div class="field"><label>Статус отправки</label><select id="ibeSend">${kopts('send_status')}</select></div>
      <div class="field"><label>Статус посылки</label><select id="ibeKz">${kopts('status_kz')}</select></div>
      <div class="field"><label>Назначить курьера</label>${selSearchHtml('ibeCno')}<select id="ibeCno">${inbCourierSelectOptions('',keep)}</select></div>
      <div class="field"><label>Назначить дату доставки</label><input type="date" id="ibeDate" value="">
        <div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn sm ghost" data-ibedate="${esc(td)}">Сегодня</button><button type="button" class="btn sm ghost" data-ibedate="${esc(tm)}">Завтра</button><button type="button" class="btn sm ghost" data-ibedate="">Не менять</button></div></div>
    </div>
    <div class="hint">Изменения уйдут и в KET — в течение минуты. Статус посылки «На доставку» и перенос даты ставят статус курьера «УТОЧНИТЬ» (кроме оплаченных заказов).</div>`,
    ()=>inbBulkEditApply(ids),{mid:true});
  document.querySelectorAll('[data-ibedate]').forEach(b=>b.onclick=()=>{const i=$('ibeDate');if(i)i.value=b.dataset.ibedate;});
}
async function inbBulkEditApply(ids){
  const g=id=>{const e=$(id);return e?String(e.value||'').trim():'';};
  const patch={},parts=[];
  if(g('ibeSend')){patch.send_status=g('ibeSend');parts.push('статус отправки «'+ketSendLabel(g('ibeSend'))+'»');}
  if(g('ibeKz')){patch.status_kz=g('ibeKz');parts.push('статус посылки «'+ketKzLabel(g('ibeKz'))+'»');}
  if(g('ibeCno')){patch.courier_no=g('ibeCno');parts.push('курьер «'+(typeof inbCourierLabel==='function'?inbCourierLabel(g('ibeCno')):g('ibeCno'))+'»');}
  const d=g('ibeDate');
  if(d&&!/^\d{4}-\d{2}-\d{2}$/.test(d)){toast('Дата доставки указана неверно');return false;}
  if(d)parts.push('дата доставки '+fmtDate(d));
  if(!parts.length){toast('Выберите, что изменить');return false;}
  const myOp=(typeof inbIsLogist==='function'&&inbIsLogist()&&!(S.me&&S.me.logist_free))?String((S.me&&(S.me.full_name||S.me.email))||'').trim():'';
  let done=0,dated=0,fail='';const changed=new Map();
  if(Object.keys(patch).length){
    for(let i=0;i<ids.length;i+=200){
      let q=sb.from('inbound_orders').update(patch).in('id',ids.slice(i,i+200));
      // оператор логистики: статус посылки чужих (закреплённых за другим оператором) заказов не трогаем
      if(patch.status_kz&&myOp)q=q.or('logistics_operator.is.null,logistics_operator.eq."",logistics_operator.eq."'+myOp.replace(/"/g,'')+'",status_kz.eq.0');
      let r;
      try{r=await q.select('id,send_status,status_kz,courier_no,order_status_id,sent_to_city_at,logistics_operator,courier_status_id,courier_status_at,courier_time,control_status_id');}
      catch(e){fail=dbErrText(e);break;}
      if(r.error){fail=dbErrText(r.error);break;}
      (r.data||[]).forEach(x=>changed.set(x.id,x));
      done+=(r.data||[]).length;
    }
  }
  if(d&&!fail){
    for(let i=0;i<ids.length;i+=500){
      let r;try{r=await sb.rpc('inb_bulk_delivery_date',{p_ids:ids.slice(i,i+500),p_date:d});}catch(e){fail=dbErrText(e);break;}
      if(r.error){fail=dbErrText(r.error);break;}
      dated+=(+r.data||0);
    }
    /* (12.12.2026) Что база записала на самом деле — читаем и кладём в память. Иначе в списке, найденном
       поиском по номеру (в памяти найденное, заново оно не читается), статусы и курьер обновлялись, а дата
       оставалась прежней — и выглядело так, будто «дата не ставится», хотя в базе она стояла. */
    for(let i=0;i<ids.length&&i<4000;i+=200){
      try{
        const r=await sb.from('inbound_orders').select('id,date_delivery,carry_days,edited_fields,status_kz,courier_status_id,courier_status_at,courier_time,control_status_id,logistics_operator').in('id',ids.slice(i,i+200));
        if(!r.error)(r.data||[]).forEach(x=>changed.set(x.id,Object.assign(changed.get(x.id)||{},x)));
      }catch(e){}
    }
  }
  (S.inbound_orders||[]).forEach(o=>{const x=changed.get(o.id);if(x)Object.assign(o,x);});
  const total=Math.max(done,dated);
  if(total)logAction('update','inbound_orders',{entity_label:`CPA: массовые изменения — ${parts.join(', ')} — заказов ${total}`,meta:{count:total,patch,date_delivery:d||null}});
  if(total){inbSelected.clear();inbSelectAll=false;}
  if(typeof _inboundPageCache!=='undefined'&&_inboundPageCache.clear)_inboundPageCache.clear();
  // страница отобрана по прежним статусам и дате — перечитываем, чтобы список совпал с фильтрами
  if(total&&typeof inboundApplyFilterChange==='function'&&!S.inbound_full_loaded){try{await inboundApplyFilterChange();}catch(e){}}
  else if(d&&dated){const set=new Set(ids);(S.inbound_orders||[]).forEach(o=>{if(set.has(o.id)&&!(typeof courierStatusFrozen==='function'&&courierStatusFrozen(o,true)&&!courierStatusUnlocker())){const tt=String(o.date_delivery||'').slice(11,19);o.date_delivery=d+' '+(/^\d\d:\d\d:\d\d$/.test(tt)?tt:'00:00:00');}});}
  drawInboundOrders();
  if(fail){showInfo('Изменено не всем',`<div class="hint">Статусы и курьер изменены у <b>${done}</b>, дата — у <b>${dated}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
  const bits=[];
  if(Object.keys(patch).length)bits.push('статусы и курьер — заказов: '+done+(done<ids.length?' (не изменено '+(ids.length-done)+(patch.status_kz&&myOp?': заказ закреплён за другим оператором, удалён или нет прав':': заказ удалён или нет прав')+')':''));
  if(d)bits.push('дата доставки '+fmtDate(d)+' — заказов: '+dated+(dated<ids.length?' (у остальных она уже стояла, заказ доставлен'+(myOp?' или закреплён за другим оператором':'')+')':''));
  // (12.12.2026) дату просили, а встала не у всех — называем, у каких заказов и почему
  if(d&&dated<ids.length){
    let miss=null;try{miss=await inbDateMissed(ids,d);}catch(e){miss=null;}
    if(miss&&miss.length){
      const grp={};miss.forEach(m=>{(grp[m.why]=grp[m.why]||[]).push(m.code);});
      const blk=Object.keys(grp).map(w=>`<div style="margin-top:10px"><b>${esc(w)}: ${grp[w].length}</b><div style="font-size:12.5px;color:var(--muted);margin-top:3px;word-break:break-word">${grp[w].slice(0,40).map(esc).join(', ')}${grp[w].length>40?' … и ещё '+(grp[w].length-40):''}</div></div>`).join('');
      showInfo('Дата доставки встала не у всех',`<div class="hint">${esc(bits.join(' · '))}</div>${blk}`);
      return true;
    }
  }
  toast(total?'Изменено: '+bits.join(' · '):'Ни один заказ не изменён',8000);
  return true;
}
/* У каких из заказов дата доставки НЕ равна d — и почему база её не поставила (правила inb_bulk_delivery_date). */
async function inbDateMissed(ids,d){
  const out=[];
  for(let i=0;i<ids.length&&i<4000;i+=200){
    const {data,error}=await sb.from('inbound_orders').select('id,code,date_delivery,courier_status_id,logistics_operator,status_kz').in('id',ids.slice(i,i+200));
    if(error)throw error;
    (data||[]).forEach(o=>{
      if(String(o.date_delivery||'').slice(0,10)===d)return;
      const st=(S.extraStatuses||[]).find(x=>x.id===o.courier_status_id);
      const why=st&&st.opl_common?'Доставлены («ОПЛ…») — дату меняют в карточке заказа'
        :(String(o.logistics_operator||'').trim()&&String(o.status_kz)!=='0')?'Закреплены за оператором логистики и не в «Обработке»'
        :'Дата не поставлена — нет прав или заказ изменился';
      out.push({code:o.code||'—',why});
    });
  }
  return out;
}
function inbBulkStatusModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  const ov=showModal('Изменить статус',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>Какой статус меняем</label><select id="inbBsWhat">
      ${INB_ORDER_STATUS_ON?'<option value="order">Статус заказа СРА к/с</option>':''}
      ${Object.keys(EXTRA_STATUS_KINDS).filter(k=>k!=='control'||controlStatusCan()).map(k=>`<option value="${k}">${EXTRA_STATUS_KINDS[k]}</option>`).join('')}
      <option value="kkz">Статус посылки</option><option value="ksend">Статус отправки</option></select></div>
    <div class="field"><label>Новый статус</label><select id="inbBsVal">${inbBulkStatusOptions(INB_ORDER_STATUS_ON?'order':Object.keys(EXTRA_STATUS_KINDS)[0])}</select>
      <div class="hint" id="inbBsHint" style="margin:6px 0 0"></div></div>`,
    ()=>inbBulkStatusApply(ids),{mid:true});
  const what=ov.querySelector('#inbBsWhat'),valSel=ov.querySelector('#inbBsVal'),hint=ov.querySelector('#inbBsHint');
  const paint=()=>{
    if(what.value==='ksend'||what.value==='kkz'){hint.textContent='Статус встанет всем отмеченным заказам и уйдёт в KET в течение минуты.';return;}
    if(what.value!=='order'){hint.textContent='';return;}
    const st=(S.orderStatuses||[]).find(x=>x.id===valSel.value);
    if(!st){hint.textContent='';return;}
    const tw=inbBulkTwin(st);
    hint.textContent=(tw.cpa&&tw.post)?'Статус с таким названием есть в обоих наборах — каждому заказу встанет статус его набора.'
      :'Статус встанет всем отмеченным заказам — и курьерским, и почтовым.';
  };
  what.onchange=()=>{valSel.innerHTML=inbBulkStatusOptions(what.value);paint();};
  valSel.onchange=paint;paint();
}
// статус с тем же названием в наборах «СРА к/с» и «Почта»
function inbBulkTwin(st){
  const key=statusNameKey(st),out={cpa:null,post:null};
  (S.orderStatuses||[]).forEach(x=>{const k=statusKind(x);if((k==='cpa'||k==='post')&&statusNameKey(x)===key&&!out[k])out[k]=x;});
  const own=statusKind(st);if(own==='cpa'||own==='post')out[own]=st;
  return out;
}
async function inbBulkStatusApply(ids){
  const what=$('inbBsWhat').value,v=$('inbBsVal').value;
  if(!v){toast('Выберите статус');return false;}
  const clear=v==='-none';
  // что и каким заказам пишем: [{patch, type}] — type: 'courier' | 'mail' | '' (всем)
  let jobs=[],name='';
  if(what==='order'){
    if(clear){jobs=[{patch:{order_status_id:null},type:''}];name='снят';}
    else{
      const st=(S.orderStatuses||[]).find(x=>x.id===v);if(!st){toast('Статус не найден');return false;}
      name=st.name||'';
      // одноимённый статус есть в обоих наборах — каждому заказу свой; иначе выбранный ставится всем
      const tw=inbBulkTwin(st),forC=tw.cpa||st,forM=tw.post||st;
      jobs=forC.id===forM.id?[{patch:{order_status_id:st.id},type:''}]
        :[{patch:{order_status_id:forC.id},type:'courier'},{patch:{order_status_id:forM.id},type:'mail'}];
    }
  }else if(what==='ksend'||what==='kkz'){
    if(clear)return false;
    jobs=[{patch:{[what==='ksend'?'send_status':'status_kz']:v},type:''}];
    name=what==='ksend'?ketSendLabel(v):ketKzLabel(v);
  }else{
    const field=EXTRA_STATUS_FIELD[what];
    jobs=[{patch:{[field]:clear?null:extraStatusNorm(what,v)},type:''}];
    name=clear?'снят':extraStatusName(v);
  }
  const label=what==='order'?'Статус заказа':what==='ksend'?'Статус отправки':what==='kkz'?'Статус посылки':EXTRA_STATUS_KINDS[what];
  // БЕЗ ВОПРОСА «ОК / Отменить» (просьба владельца 02.12.2026): статус уже выбран в окне,
  // и вернуть прежний можно тем же действием.
  let done=0,fail='';
  const changed=new Map();
  /* Статус курьера из набора «ОПЛ Общие» меняют только администратор и администратор логистики: остальным
     такие заказы из запроса исключаются, иначе база отказала бы всей пачке из-за одного заказа. */
  const lockIds=(what==='courier'&&!courierStatusUnlockerCpa()&&!(courierStatusUnlocker()&&!clear&&courierStatusLockedId(v)))?(S.extraStatuses||[]).filter(s=>s.kind==='courier'&&s.opl_common).map(s=>s.id):[];
  const myOp=(typeof inbIsLogist==='function'&&inbIsLogist()&&!(S.me&&S.me.logist_free))?String((S.me&&(S.me.full_name||S.me.email))||'').trim():'';
  outer:
  for(const job of jobs){
    for(let i=0;i<ids.length;i+=200){
      let q=sb.from('inbound_orders').update(job.patch).in('id',ids.slice(i,i+200));
      if(job.type)q=inbDeliveryQ(q,job.type);
      if(lockIds.length)q=q.or('courier_status_id.is.null,courier_status_id.not.in.('+lockIds.join(',')+')');
      /* Оператор логистики не трогает статус посылки чужих заказов (закреплённых за другим оператором):
         иначе база (inb_logist_own) отказала бы всей пачке из-за одного заказа. */
      if(what==='kkz'&&myOp)q=q.or('logistics_operator.is.null,logistics_operator.eq."",logistics_operator.eq."'+myOp.replace(/"/g,'')+'",status_kz.eq.0');
      const {data,error}=await q.select('id,sent_to_city_at,logistics_operator,courier_status_id,courier_status_at,courier_time,total_price');
      if(error){fail=dbErrText(error);break outer;}
      // статус курьера берём из ответа: «На доставку» ставит «УТОЧНИТЬ» правилом базы
      (data||[]).forEach(r=>changed.set(r.id,{...job.patch,sent_to_city_at:r.sent_to_city_at,logistics_operator:r.logistics_operator,
        courier_status_id:r.courier_status_id,courier_status_at:r.courier_status_at,courier_time:r.courier_time,total_price:r.total_price}));
      done+=(data||[]).length;
    }
  }
  (S.inbound_orders||[]).forEach(o=>{const p=changed.get(o.id);if(p)Object.assign(o,p);});
  if(done)logAction('status','inbound_orders',{entity_label:`CPA: ${label.toLowerCase()} «${name}» — заказов ${done}`,meta:{count:done,what}});
  if(done){inbSelected.clear();inbSelectAll=false;}
  /* СТРАНИЦА НЕ ПЕРЕЧИТЫВАЕТСЯ — результат виден сразу. В быстром режиме из неё убираются
     заказы, которые после смены статуса вышли из фильтра по статусу (иначе под фильтром
     «В работе» остались бы заказы с новым статусом), а счётчики в шапке обновляются следом. */
  if(done&&!S.inbound_full_loaded&&!inbBulkOn()){
    const actO=what==='order'?inbOrderStatusIds():[];
    const cs=what==='courier'?inbCourierStPicked():[];
    const ks=what==='ksend'?inbKetPicked('status'):what==='kkz'?inbKetPicked('statusKz'):[];
    if(actO.length||cs.length||ks.length)S.inbound_orders=(S.inbound_orders||[]).filter(o=>{
      if(!changed.has(o.id))return true;
      if(actO.length)return actO.includes(o.order_status_id);
      if(ks.length)return ks.map(String).includes(String(what==='ksend'?o.send_status:o.status_kz));
      return cs.includes(o.courier_status_id||'-none');
    });
    _inboundPageCache.clear();
    const was=_inboundCounts.total;
    loadInboundCounts().then(()=>{if(S.tab==='ket_orders'&&_inboundCounts.total!==was&&!document.querySelector('.modal'))drawInboundOrders();}).catch(()=>{});
  }
  drawInboundOrders();
  const skipped=ids.length-done;
  if(fail){showInfo('Статус изменён не всем',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
  toast(done?`${label} «${name}»: ${done}`+(skipped>0?` · не изменено ${skipped} (${lockIds.length?'статус «ОПЛ…» меняют только администратор, «Статус Проверки» и руководитель отдела; ':''}${what==='kkz'&&myOp?'заказ закреплён за другим оператором логистики; ':''}заказ удалён или нет прав)`:''):'Ни один заказ не изменён — нет прав или заказы удалены',skipped>0?6000:undefined);
  return true;
}

/* ---------- история заказа и звонки в карточке ---------- */
/* Просьба владельца 02.12.2026: «внутри анкеты добавь всю историю заказа — кто что делал,
   разговор послушать». ИСТОРИЮ ПИШЕТ БАЗА (триггер на inbound_orders, db/94), а не браузер:
   в неё попадают правка в ячейке, карточка, массовые действия и обновления от отправителя.
   Записывается с 02.12.2026 — у более старых изменений следа нет. Читается функцией
   inb_order_history. Звонки — по номеру клиента (tel_calls_for_inbound): заказ CPA не заказ
   доставки, станция звонок к нему не привязывает; запись слушается тем же плеером, что в
   «Заказах» (telRecBtn). */
const INB_HIST_RU={item_add:'Товар добавлен',item_del:'Товар убран',item_qty:'Количество товара',order_status_id:'Статус заказа',courier_status_id:'Статус курьера',check_status_id:'Статус проверки',
  control_status_id:'Статус контроля',send_status:'Статус отправки',status_kz:'Статус посылки',
  call_status:'Статус KET · звонок',return_status:'Статус почт. возврата',ket_push:'Передано в KET'};
const INB_HIST_ICO={order_status_id:'🔁',courier_status_id:'🚚',check_status_id:'✔',control_status_id:'👁',courier_no:'🚚',
  district_id:'📍',kz_code:'📮',pay_date:'💰',post_ip_id:'🏷',send_status:'↗',status_kz:'↗',call_status:'↗',return_status:'↩',ket_push:'⇄'};
function inbHistVal(field,v){
  // пустые «проверка» и «контроль» — это «В работе» (в 04:00 их очищает ночной сброс)
  if((v==null||v==='')&&(field==='check_status_id'||field==='control_status_id'))return 'В работе';
  if(v==null||v==='')return '—';
  try{
    if(field==='send_status')return ketSendLabel(v);
    if(field==='status_kz')return ketKzLabel(v);
    if(field==='call_status')return ketCallLabel(v);
    if(field==='return_status')return ketReturnLabel(v);
    if(field==='pay_date'||field==='date_delivery')return fmtDate(v);
    if(field==='delivery_kind')return v==='mail'?'Почтовая':v==='courier'?'Курьерская':String(v);
    if(field==='phone'||field==='phone2')return typeof phoneDisplay==='function'?phoneDisplay(v):String(v);
    if(field==='price'){const n=Number(v);return Number.isFinite(n)?Math.round(n).toLocaleString('ru-RU')+' ₸':String(v);}
  }catch(e){}
  return String(v);
}
function inbHistoryHtml(o,events,calls){
  const rows=[];
  // звонки — тем же видом, что в карточке заказа доставки
  rows.push(calls===null&&!(o._robot||[]).length?ohistRow('📞','Звонки','—','журнал звонков недоступен')
    :(typeof orderCallsRows==='function'?orderCallsRows({_calls:calls||[],_callsAsked:true,_robot:o._robot||[]}):''));
  if(events===null)rows.push(ohistRow('🕓','Изменения','—','история недоступна'));
  else{
    let created=false;
    events.forEach(e=>{
      const who=`<b>${esc(e.actor||'—')}</b> · ${esc(fmtDateTime(e.at))}`;
      if(e.field==='created'){created=true;rows.push(ohistRow('＋','Заказ добавлен',who));return;}
      if(e.field==='order_status_id'&&!INB_ORDER_STATUS_ON)return;     // статуса заказа в разделе нет — и строк о нём тоже
      const label=INB_HIST_RU[e.field]||INB_FIELD_RU[e.field]||e.field;
      // обратная передача в KET (db/137): одной строкой, без «было → стало»
      if(e.field==='ket_push'){rows.push(ohistRow(INB_HIST_ICO.ket_push,esc(label),esc(e.new_val||''),who));return;}
      rows.push(ohistRow(INB_HIST_ICO[e.field]||'✎',esc(label),
        `${esc(inbHistVal(e.field,e.old_val))} → <b>${esc(inbHistVal(e.field,e.new_val))}</b>`,who));
    });
    if(!created)rows.push(ohistRow('＋','Заказ добавлен',`${o.created_at?esc(fmtDateTime(o.created_at)):'—'}${o.source?' · '+esc(o.source):''}`,
      'кто и что менял, записывается со 2 декабря 2026 — более ранних изменений в истории нет'));
  }
  return rows.join('');
}
async function inbHistoryLoad(o,box){
  if(!o||!box)return;
  box.innerHTML=ohistRow('🕓','История','загружаем…');
  let events=null,calls=null;
  try{
    const [h,c,rb]=await Promise.all([sb.rpc('inb_order_history',{p_id:o.id}),sb.rpc('tel_calls_for_inbound',{p_id:o.id}),robotCallsGet('cpa',o.id)]);
    o._robot=rb;
    events=h.error?null:(h.data||[]);
    calls=c.error?null:(c.data||[]);
  }catch(e){}
  if(!box.isConnected)return;     // карточку успели закрыть
  box.innerHTML=inbHistoryHtml(o,events,calls);
}

/* ---------- сколько раз звонили клиенту: колонки «Всего звонков» и «Звонков сегодня» ---------- */
/* Просьба владельца 02.12.2026. Считается по журналу НАШЕЙ станции (tel_calls): исходящие
   звонки на основной и дополнительный номер клиента, всего и за сегодня (сутки по Астане).
   Раньше колонки показывали поля отправителя, которые он не заполняет. Числа приходят одним
   запросом на страницу (tel_call_counts, db/95) уже после отрисовки и вписываются в ячейки
   на месте; минуту помнятся, чтобы перерисовка не спрашивала базу заново. */
const _inbCalls=new Map();          // последние 10 цифр номера → {total,today,admin,adminToday,at}
const INB_CALLS_TTL=60000;
let _inbCallsBusy=false;
function inbPhone10(v){const d=String(v||'').replace(/\D/g,'');return d.length>=10?d.slice(-10):'';}
function inbCallsOf(o){
  const ps=[...new Set([inbPhone10(o.phone),inbPhone10(o.phone2)].filter(Boolean))];
  if(!ps.length)return {total:0,today:0,admin:0,adminToday:0};
  let t=0,d=0,a=0,ad=0;
  for(const p of ps){const c=_inbCalls.get(p);if(!c)return null;t+=c.total;d+=c.today;a+=c.admin||0;ad+=c.adminToday||0;}
  return {total:t,today:d,admin:a,adminToday:ad};
}
function inbCallsText(o,kind){const c=inbCallsOf(o),k=kind==='admin'?'adminToday':kind;return c&&c[k]?String(c[k]):'';}
/* «Звонков админ сегодня»: сколько раз клиенту СЕГОДНЯ звонили администраторы логистики Fullfilment. Считает база
   (tel_call_counts2) по роли звонившего. С 26.12.2026 (слово владельца: «чтобы обновлялся каждый день») колонка
   показывает число за сегодняшние сутки по Астане и каждый день начинается с нуля; раньше стояло число за всё
   время, а сегодняшнее — мелко под ним. Сколько звонили всего — в подсказке при наведении. */
function inbCallsInner(c,kind){
  if(kind==='admin'){
    const tip=c.admin?' title="За всё время: '+c.admin+'"':'';
    return c.adminToday?'<b'+tip+'>'+c.adminToday+'</b>':'<span'+tip+'>—</span>';
  }
  if(!c[kind])return '—';
  return '<b>'+c[kind]+'</b>';
}
function inbCallsCell(o,kind){
  const label=kind==='today'?'Звонков сегодня':kind==='admin'?'Звонков админ сегодня':'Всего звонков';
  const c=inbCallsOf(o);
  return `<td data-label="${label}" data-inbcalls="${kind}">${c?inbCallsInner(c,kind):'…'}</td>`;
}
async function inbCallsLoad(){
  const box=$('inboundTable');if(!box||_inbCallsBusy)return;
  const trs=[...box.querySelectorAll('[data-inbrow]')];
  if(!trs.length)return;
  const byId=new Map((S.inbound_orders||[]).map(o=>[o.id,o]));
  const now=Date.now(),need=new Set();
  trs.forEach(tr=>{const o=byId.get(tr.dataset.inbrow);if(!o)return;
    [inbPhone10(o.phone),inbPhone10(o.phone2)].forEach(p=>{if(!p)return;const c=_inbCalls.get(p);if(!c||now-c.at>INB_CALLS_TTL)need.add(p);});});
  if(need.size){
    _inbCallsBusy=true;
    const list=[...need];
    try{
      for(let i=0;i<list.length;i+=1000){
        const part=list.slice(i,i+1000);
        let {data,error}=await sb.rpc('tel_call_counts2',{p_phones:part});
        // прежняя функция — если новой в базе нет: без счёта звонков админов
        if(error&&/PGRST202|tel_call_counts2/i.test(String(error.code||'')+' '+String(error.message||''))){const r0=await sb.rpc('tel_call_counts',{p_phones:part});data=r0.data;error=r0.error;}
        if(error)throw error;
        part.forEach(p=>_inbCalls.set(p,{total:0,today:0,admin:0,adminToday:0,at:now}));
        (data||[]).forEach(r=>_inbCalls.set(r.phone10,{total:+r.total||0,today:+r.today||0,admin:+r.admin||0,adminToday:+r.admin_today||0,at:now}));
      }
    }catch(e){
      // журнал звонков недоступен — показываем прочерк, а не вечное «…»
      list.forEach(p=>{if(!_inbCalls.has(p))_inbCalls.set(p,{total:0,today:0,admin:0,adminToday:0,at:now});});
    }finally{_inbCallsBusy=false;}
  }
  const cur=$('inboundTable');if(!cur)return;
  cur.querySelectorAll('[data-inbrow]').forEach(tr=>{
    const o=byId.get(tr.dataset.inbrow);if(!o)return;
    const c=inbCallsOf(o);if(!c)return;
    tr.querySelectorAll('[data-inbcalls]').forEach(td=>{td.innerHTML=inbCallsInner(c,td.dataset.inbcalls);});
  });
}
/* ВЫБОР НОМЕРА ПРИ ЗВОНКЕ ИЗ ГРИДА: у клиента записан доп. номер — спрашиваем, на какой звонить. */
function inbCallPick(o){
  const nums=[['Основной',o.phone],['Доп. номер',o.phone2]].filter(x=>inbPhone10(x[1]));
  const ov=showInfo('На какой номер звонить',`<div class="inbc-callpick">${nums.map((x,i)=>
    `<button type="button" class="btn ${i?'':'primary'}" data-inbpicknum="${esc(inbPhone10(x[1]))}"><span>${esc(x[0])}</span>${inbPhoneSeeFor(o)?`<b>${esc(typeof phoneDisplay==='function'?phoneDisplay(x[1]):x[1])}</b>`:''}</button>`).join('')}</div>${inbPhoneSeeFor(o)?`<div class="inbc-teldial"><div class="muted">Позвонить со своего телефона:</div>${nums.map(x=>`<a class="btn ghost" href="tel:+7${esc(inbPhone10(x[1]))}">📱 ${esc(x[0])}: ${esc(typeof phoneDisplay==='function'?phoneDisplay(x[1]):x[1])}</a>`).join('')}</div>`:''}`,{mid:true});
  ov.querySelectorAll('[data-inbpicknum]').forEach(b=>b.onclick=()=>{
    const num=b.dataset.inbpicknum;
    ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();
    // звоним тем же путём, что кнопка в карточке (callFromCard в js/24-softfon.js)
    const fb=document.createElement('button');fb.dataset.call=num;fb.dataset.callorder='';
    if(typeof callFromCard==='function')Promise.resolve(callFromCard(fb)).then(r=>{if(r==='dial')inbCallCard(o);}).catch(()=>{});
  });
}
/* Следующий клиент по списку: заказ из строки НИЖЕ на экране (порядок — как в таблице сейчас), у которого
   записан номер. Строки текущего заказа на странице уже нет (список перерисовался по фильтру) — следующего нет. */
function inbCallNextOf(o){
  const ids=[...document.querySelectorAll('#inboundTable [data-inbrow]')].map(tr=>tr.dataset.inbrow);
  const i=ids.indexOf(o.id);
  if(i<0)return null;
  for(let j=i+1;j<ids.length;j++){
    const x=(S.inbound_orders||[]).find(r=>r.id===ids[j]);
    if(x&&(inbPhone10(x.phone)||inbPhone10(x.phone2)))return x;
  }
  return null;
}
/* КНОПКА «ПОЗВОНИТЬ» ОСТАЁТСЯ ТЁМНОЙ ПОСЛЕ ЗВОНКА (просьба владельца 07.12.2026): видно, кому уже звонили.
   Отметка ставится, когда звонок действительно пошёл (inbCallCard), и хранится в браузере сотрудника НА ДЕНЬ
   (localStorage, ключ с id сотрудника и датой) — обновление страницы её не стирает, назавтра список чистый.
   Это отметка «я нажимал», а не журнал станции: звонки коллег и звонки с другого компьютера она не показывает
   (их считает колонка «Звонков сегодня»). */
let _inbCalled=null,_inbCalledKey='';
function inbCalledSet(){
  const k=(S.me&&S.me.id)?'inbCalled:'+S.me.id+':'+localToday():'';
  if(_inbCalled&&_inbCalledKey===k)return _inbCalled;
  _inbCalledKey=k;_inbCalled=new Set();
  if(!k)return _inbCalled;
  try{
    (JSON.parse(localStorage.getItem(k)||'[]')||[]).forEach(x=>{if(typeof x==='string')_inbCalled.add(x);});
    // вчерашние отметки этого сотрудника больше не нужны
    const pre='inbCalled:'+S.me.id+':';
    for(let i=localStorage.length-1;i>=0;i--){const n=localStorage.key(i);if(n&&n.indexOf(pre)===0&&n!==k)localStorage.removeItem(n);}
  }catch(e){}
  return _inbCalled;
}
function inbCalledHas(id){return inbCalledSet().has(id);}
function inbCalledAdd(id){
  const s=inbCalledSet();
  if(!id||s.has(id))return;
  s.add(id);
  try{if(_inbCalledKey)localStorage.setItem(_inbCalledKey,JSON.stringify([...s].slice(-3000)));}catch(e){}
  document.querySelectorAll('#inboundTable [data-inbrow]').forEach(tr=>{
    if(tr.dataset.inbrow!==id)return;
    const b=tr.querySelector('.call-btn.inb-call');if(b){b.classList.add('called');if(b.title.indexOf('уже звонили')<0)b.title+=' · сегодня уже звонили';}
  });
  // та же отметка у кнопки в гриде «Заказов» (ordersCallBtn в js/11-zakazy.js)
  document.querySelectorAll('#orderTable .ord-call').forEach(b=>{
    if(b.dataset.callord!==id)return;
    b.classList.add('called');if(b.title.indexOf('уже звонили')<0)b.title+=' · сегодня уже звонили';
  });
}
// строка заказа, по которому сейчас звоним, подсвечена в таблице и подведена в видимую часть
function inbCallRowMark(id){
  document.querySelectorAll('#inboundTable tr.inb-calling').forEach(tr=>tr.classList.remove('inb-calling'));
  const tr=[...document.querySelectorAll('#inboundTable [data-inbrow]')].find(t=>t.dataset.inbrow===id);
  if(!tr)return;
  tr.classList.add('inb-calling');
  try{tr.scrollIntoView({block:'nearest'});}catch(e){}
}
/* ОКОШКО ЗАКАЗА ПРИ ЗВОНКЕ ИЗ ГРИДА (просьба владельца 07.12.2026): нажали «Позвонить» в строке —
   вместе с набором открывается короткая карточка: ФИО, адрес, товар заказа, сумма и итог, чтобы
   говорить с клиентом, не открывая заказ. Открывается, только когда звонок действительно пошёл
   (оператор на линии). Номера клиента в окошке нет. Состав берётся из загруженной страницы, а если
   его там нет — дочитывается. Принимает заказ или его id. */
function inbCallCard(ref){
  const o=(ref&&typeof ref==='object')?ref:(S.inbound_orders||[]).find(x=>x.id===ref);
  if(!o)return;
  const money=v=>(v!=null&&v!==''&&isFinite(+v))?Math.round(+v).toLocaleString('ru-RU')+' ₸':'—';
  const goods=()=>{
    const L=typeof _inboundLookups!=='undefined'&&_inboundLookups?_inboundLookups.productById:null;
    const items=inboundItemsFor(o.id);
    if(!items.length)return o.offer?esc(String(o.offer)):'';
    return items.map(it=>{
      const p=it.product_id?(L?L.get(it.product_id):(S.products||[]).find(x=>x.id===it.product_id)):null;
      return `<div class="inb-cc-item"><span>${esc((p&&p.name)||it.ket_sku||'?')}</span><b>×${it.qty||1}</b></div>`;
    }).join('');
  };
  const total=inbTotalSum(o);
  const diff=total!=null&&o.price!=null&&o.price!==''&&isFinite(+o.price)&&Math.round(+o.price)!==Math.round(total);
  const row=(k,v,cls)=>`<div class="inb-chs-row${cls?' '+cls:''}"><span>${k}</span><b>${v}</b></div>`;
  const idv=o.code||o.external_id||'';
  const g=goods();
  const ov=showInfo('Звонок клиенту'+(idv?' · заказ '+idv:''),`<div class="inb-cc">
      ${row('ФИО',esc(o.client||'—'))}
      ${row('Курьер',inbCallCourierHtml(o.courier_no))}
      ${row('Адрес',esc([o.city,o.address].filter(Boolean).join(', ')||'—'))}
      ${row('Товар заказа',`<div id="inbCcGoods">${g||'<span class="muted">загружаем…</span>'}</div>`)}
      ${row('Сумма',esc(money(o.price)))}
      ${row('Итог',esc(money(total)),'inb-cc-total'+(diff?' diff':''))}
      <div class="inb-cc-foot"><button type="button" class="btn" id="inbCcOpen">Открыть заказ</button>
        <button type="button" class="btn primary" id="inbCcNext"></button></div>
    </div>`,{mid:true});
  const closeMe=()=>{if(ov&&ov.remove)ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();};
  const ob=$('inbCcOpen');
  if(ob)ob.onclick=()=>{closeMe();inbCardModal(o);};
  inbCallRowMark(o.id);
  inbCalledAdd(o.id);          // кнопка «Позвонить» в строке остаётся тёмной
  /* «СЛЕДУЮЩИЙ КЛИЕНТ» (просьба владельца 07.12.2026): звонок идёт клиенту из следующей строки списка —
     той, что ниже на экране, с номером телефона. Идущий звонок перед этим завершается; если разговор ещё
     идёт — сначала вопрос. Окошко сменяется на следующий заказ, только когда звонок действительно пошёл. */
  const nb=$('inbCcNext');
  if(nb){
    const nx=inbCallNextOf(o);
    nb.innerHTML=nx?`Следующий клиент → <span class="inb-cc-nx">${esc(nx.client||('заказ '+(nx.code||nx.external_id||'')))}</span>`:'Следующего клиента на странице нет';
    nb.disabled=!nx;
    nb.onclick=async()=>{
      const next=inbCallNextOf(o);      // список мог перерисоваться, пока шёл разговор
      if(!next){toast('Ниже на странице клиентов с номером нет — перейдите на следующую страницу');nb.disabled=true;return;}
      const live=typeof sfSession!=='undefined'&&sfSession;
      if(live&&typeof sfCall!=='undefined'&&sfCall==='talk'&&!confirm('Разговор ещё идёт. Завершить его и позвонить следующему клиенту?'))return;
      nb.disabled=true;
      if(live&&typeof sfHangup==='function'){
        sfHangup();
        for(let i=0;i<30&&typeof sfSession!=='undefined'&&sfSession;i++)await new Promise(r=>setTimeout(r,100));   // ждём, пока линия освободится
      }
      const num=inbPhone10(next.phone)||inbPhone10(next.phone2);
      const fb=document.createElement('button');fb.dataset.call=num;fb.dataset.callorder='';
      let r='';
      try{r=await callFromCard(fb);}catch(e){r='';}
      if(r==='dial'){closeMe();inbCallCard(next);}
      else if(nb.isConnected)nb.disabled=false;
    };
  }
  if(!g&&typeof inbEnsureItems==='function'){
    inbEnsureItems([o]).then(()=>{const box=$('inbCcGoods');if(box&&box.isConnected)box.innerHTML=goods()||'<span class="muted">состав не указан</span>';})
      .catch(()=>{const box=$('inbCcGoods');if(box&&box.isConnected)box.innerHTML='<span class="muted">состав не загрузился</span>';});
  }
}

/* ---------- правка состава заказа в карточке ---------- */
/* Просьба владельца 02.12.2026: «партнёр просит добавить или уменьшить товаров». Меняются
   количество и сами позиции; записывается вместе с карточкой, по кнопке «Сохранить».
   Отправитель при каждом обновлении заказа пересоздаёт состав из своего запроса — поэтому
   правка ставит заказу отметку "items" в edited_fields, и receive-order (версия 2026-12-02.3)
   состав такого заказа больше не трогает. «Вернуть данные отправителя» отметку снимает.
   Править нельзя, когда склад уже списал товар по заказу (stock_written). */
let _inbCardItems=null;             // рабочая копия позиций открытой карточки; null — править нельзя
let _inbProdLabels=new Map();       // подпись в списке товаров → товар
function inbProdLabelMap(){
  const cnt=new Map(),m=new Map();
  (S.products||[]).forEach(p=>{const n=String(p.name||'').trim();if(n)cnt.set(n,(cnt.get(n)||0)+1);});
  (S.products||[]).forEach(p=>{
    const n=String(p.name||'').trim();if(!n)return;
    // одноимённые товары разных партнёров различаем штрих-кодом или названием KET
    const label=cnt.get(n)>1?n+' · '+(p.barcode||(typeof productKetSkuList==='function'&&productKetSkuList(p)[0])||String(p.id).slice(0,6)):n;
    if(!m.has(label))m.set(label,p);
  });
  return m;
}
// товар по набранному названию: подпись из списка, иначе то же без учёта регистра, «ё» и лишних
// пробелов, иначе единственный товар с таким названием (16.12.2026: «Точилка для свёрл» не находилась)
function inbProdNorm(v){return String(v||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();}
function inbProdFind(label){
  let p=_inbProdLabels.get(label);if(p)return p;
  const n=inbProdNorm(label);if(!n)return null;
  let hit=[..._inbProdLabels.entries()].filter(([k])=>inbProdNorm(k)===n);
  if(hit.length===1)return hit[0][1];
  const byName=(S.products||[]).filter(x=>inbProdNorm(x.name)===n);
  return byName.length===1?byName[0]:null;
}
function inbItemName(it){const p=it.product_id?(S.products||[]).find(x=>x.id===it.product_id):null;return p?(p.name||''):(it.ket_sku||'');}
function inbItemsEditorInner(){
  const list=(_inbCardItems||[]).map((it,i)=>({it,i})).filter(x=>!x.it._del);
  if(!list.length)return '<div class="wh-cat">В заказе нет товаров — добавьте хотя бы один</div>';
  return list.map(({it,i})=>{
    const p=it.product_id?(S.products||[]).find(x=>x.id===it.product_id):null;
    return `<div class="inbc-item" data-iti="${i}"><div><b>${esc((p&&p.name)||it.ket_sku||'?')}</b>${p&&it.ket_sku?`<i>${esc(it.ket_sku)}</i>`:''}${it.matched?'':'<em>товар не найден на складе</em>'}${it._new?'<em style="color:#1a7f37">добавлен</em>':''}</div>
      <span class="inbc-qty"><button type="button" data-itq="-1" title="Меньше">−</button><input type="number" min="1" max="999" inputmode="numeric" value="${it.qty}" data-itqty><button type="button" data-itq="1" title="Больше">+</button><button type="button" class="inbc-itdel" data-itdel title="Убрать товар из заказа">${CPA_ICO.trash}</button></span></div>`;
  }).join('')+`<div class="inbc-item inbc-total"><div>Всего товаров</div><span>${list.reduce((s,x)=>s+(+x.it.qty||0),0)} шт.</span></div>`;
}
function inbItemsBind(ov){
  const box=ov.querySelector('#ic_items');if(!box||!_inbCardItems)return;
  const redraw=()=>{box.innerHTML=inbItemsEditorInner();};
  const itemOf=el=>{const r=el.closest('[data-iti]');return r?_inbCardItems[+r.dataset.iti]:null;};
  box.addEventListener('click',e=>{
    const q=e.target.closest('[data-itq]'),d=e.target.closest('[data-itdel]');
    if(q){const it=itemOf(q);if(it){it.qty=Math.max(1,Math.min(999,(+it.qty||1)+(+q.dataset.itq)));redraw();}}
    else if(d){const it=itemOf(d);if(it){it._del=true;redraw();}}
  });
  box.addEventListener('change',e=>{
    if(e.target.dataset.itqty===undefined)return;
    const it=itemOf(e.target);if(!it)return;
    const n=parseInt(e.target.value,10);
    it.qty=Number.isFinite(n)?Math.max(1,Math.min(999,n)):it.qty;redraw();
  });
  const addInp=ov.querySelector('#ic_additem'),addBtn=ov.querySelector('#ic_addbtn');
  const add=()=>{
    const label=String(addInp.value||'').trim();if(!label){addInp.focus();return false;}
    const p=inbProdFind(label);
    if(!p){toast('Товар «'+label+'» не найден — начните вводить название и нажмите на подсказку');addInp.focus();return false;}
    const ex=_inbCardItems.find(x=>!x._del&&x.product_id===p.id);
    if(ex)ex.qty=Math.min(999,(+ex.qty||1)+1);
    else _inbCardItems.push({id:null,_new:true,product_id:p.id,ket_sku:(typeof productKetSkuList==='function'&&productKetSkuList(p)[0])||p.name||'',qty:1,qty0:0,matched:true});
    addInp.value='';redraw();return true;
  };
  window._inbAddTyped=add;   // «Сохранить» добавляет товар, набранный в поле, но не добавленный кнопкой (16.12.2026)
  if(addBtn)addBtn.onclick=add;
  if(addInp)addInp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();add();}};
}
// запись состава; возвращает текст ошибки или ''
async function inbItemsSave(o){
  const items=_inbCardItems||[];
  const del=items.filter(x=>x._del&&x.id).map(x=>x.id);
  const upd=items.filter(x=>!x._del&&x.id&&x.qty!==x.qty0);
  const ins=items.filter(x=>!x._del&&x._new);
  try{
    if(del.length){const r=await sb.from('inbound_order_items').delete().in('id',del);if(r.error)throw r.error;
      S.inbound_items=(S.inbound_items||[]).filter(it=>!del.includes(it.id));}
    for(const x of upd){
      const r=await sb.from('inbound_order_items').update({qty:x.qty}).eq('id',x.id).select('id');
      if(r.error)throw r.error;
      const m=(S.inbound_items||[]).find(it=>it.id===x.id);if(m)m.qty=x.qty;
    }
    if(ins.length){
      const r=await sb.from('inbound_order_items').insert(ins.map(x=>({inbound_order_id:o.id,ket_sku:x.ket_sku,product_id:x.product_id,qty:x.qty,matched:true}))).select('*');
      if(r.error)throw r.error;
      S.inbound_items=(S.inbound_items||[]).concat(r.data||[]);
    }
  }catch(e){return dbErrText(e);}
  return '';
}

/* ---------- поиск по списку: больше тысячи ID, треков или ФИО разом ---------- */
/* Просьба владельца 02.12.2026. Обычный поиск собирает условие в АДРЕСЕ запроса — тысяча
   значений туда не помещается. Когда в строке поиска больше INB_BULK_MIN значений, список
   уходит в базу телом запроса (inb_bulk_search, db/97), она возвращает id заказов, а строки
   читаются по ним пачками. Совпадение ТОЧНОЕ и по ВСЕМ датам: внутренний ID, внешний ID,
   трек, ФИО целиком, телефон. Найденное лежит в S.inbound_orders, а флаг _inbBulk говорит
   гриду, что это не «страница с сервера» и не «вся история»: фильтры над таблицей дальше
   отбирают среди найденного. Выход — очистить поиск, «Сегодня», «Все даты» или «Сброс». */
// С 07.12.2026 — от ДВУХ значений (было «больше 15»). Обычный поиск ищет каждое значение по части в семи
// колонках (ilike) и с 04.12 идёт по всем датам: на пяти-десяти вставленных номерах запрос не укладывался во
// время, база его обрывала (ответ 500), и на экране было пусто — «поиск не находит заказы». Список из двух и
// более значений ищется точным совпадением через inb_bulk_search — это доли секунды.
const INB_BULK_MIN=1;
let _inbBulk=null;                  // {key,terms,found,missing,error}
let _inbBulkSeq=0;
function inbBulkOn(){return !!_inbBulk;}
function inbBulkLeave(){_inbBulk=null;_inbBulkSeq++;S.inbound_full_loaded=false;}
/* Разбор строки поиска на значения. Запятая, точка с запятой и перенос строки делят всегда.
   Пробел делит кусок, только если в каждом его слове есть цифра (ID, треки, телефоны):
   «Иванов Иван Петрович» остаётся одним значением, «10200001 10200002» — двумя. */
function inbBulkTermsOf(q){
  const s=String(q||'').trim();
  if(s.length<INB_BULK_MIN*2)return null;
  // телефон, набранный с пробелами («8 701 123 45 67»), — одно значение, а не список: его ищет обычный поиск
  if(/^[\d\s()+\-]+$/.test(s)){const d=s.replace(/\D/g,'');
    if(d.length>=10&&d.length<=12&&s.split(/\s+/).some(w=>w.replace(/\D/g,'').length<6))return null;}
  const out=[];
  s.split(/[,;\n\r\t]+/).forEach(piece=>{
    const p=piece.trim();if(!p)return;
    const words=p.split(/\s+/);
    if(words.length>1&&words.every(w=>/\d/.test(w)))words.forEach(w=>out.push(w));else out.push(p);
  });
  const uniq=[...new Set(out)];
  /* (09.12.2026) один ПОЛНЫЙ номер — наш внутренний ID (8 цифр), номер KET (7 цифр) или трек — тоже ищется точно:
     обычный поиск по части номера в восьми колонках по всем датам шёл 3–7 секунд на каждый счётчик, и у тех,
     кто весь день ищет заказы по номеру, раздел «лагал». Часть номера (короче) по-прежнему ищется по части. */
  if(uniq.length===1&&(/^\d{7,8}$/.test(uniq[0])||/^[A-Za-z]{2}\d{9}[A-Za-z]{2}$/.test(uniq[0])))return uniq;
  return uniq.length>INB_BULK_MIN?uniq:null;
}
async function inbBulkSearch(terms){
  const key=terms.join('\u0001');
  if(_inbBulk&&_inbBulk.key===key)return;            // тот же список — найденное уже в памяти
  const seq=++_inbBulkSeq;
  const state={key,terms,found:0,missing:[],error:''};
  S.inbound_full_loaded=false;
  try{
    const {data,error}=await sb.rpc('inb_bulk_search',{p_terms:terms});
    if(error)throw error;
    const ids=Array.isArray(data)?data:[];
    let rows=[];
    const packs=[];
    for(let i=0;i<ids.length;i+=200)packs.push(ids.slice(i,i+200));
    for(let i=0;i<packs.length;i+=6){
      const rs=await Promise.all(packs.slice(i,i+6).map(p=>sb.from('inbound_orders').select('*').in('id',p)));
      for(const r of rs){if(r.error)throw r.error;rows=rows.concat(r.data||[]);}
    }
    let items=[];
    for(let i=0;i<packs.length;i+=6){
      const rs=await Promise.all(packs.slice(i,i+6).map(p=>sb.from('inbound_order_items').select('*').in('inbound_order_id',p)));
      rs.forEach(r=>{if(!r.error)items=items.concat(r.data||[]);});
    }
    if(seq!==_inbBulkSeq)return;                      // пока искали, поиск изменили
    rows.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
    S.inbound_orders=rows;S.inbound_items=items;
    // какие значения из списка не нашлись — чтобы их можно было показать и скопировать
    const has=new Set();
    rows.forEach(o=>{
      [o.code,o.external_id,o.partner_ext_id].forEach(v=>{if(v)has.add(String(v).trim());});
      if(o.kz_code)has.add('t:'+String(o.kz_code).trim().toUpperCase());
      if(o.client)has.add('n:'+String(o.client).trim().toLowerCase());
      const p=inbPhone10(o.phone);if(p)has.add('p:'+p);
    });
    state.missing=terms.filter(t=>{
      if(has.has(t)||has.has('t:'+t.toUpperCase())||has.has('n:'+t.toLowerCase()))return false;
      const d=t.replace(/\D/g,'');
      return !(d.length>=10&&d.length<=12&&!/[A-Za-zА-Яа-яЁё]/.test(t)&&has.has('p:'+d.slice(-10)));
    });
    state.found=rows.length;
  }catch(e){
    if(seq!==_inbBulkSeq)return;
    state.error=dbErrText(e);S.inbound_orders=[];S.inbound_items=[];
  }
  _inbBulk=state;
}
// строка над фильтрами: что нашлось по списку и чего не нашлось
function inbBulkBarHtml(){
  const b=_inbBulk;if(!b)return '';
  if(b.error)return `<div class="inb-bulkbar bad">Поиск по списку не выполнен: ${esc(b.error)}</div>`;
  return `<div class="inb-bulkbar">Поиск по списку: значений <b>${b.terms.length}</b> · найдено заказов <b>${b.found}</b>${b.found>=5000?' (показаны первые 5000)':''} · по всем датам`
    +(b.missing.length?` · не найдено <b>${b.missing.length}</b> <button type="button" class="btn sm ghost" id="inbBulkMissing">показать</button>`:' · найдены все')+`</div>`;
}
document.addEventListener('click',e=>{
  if(!(e.target&&e.target.id==='inbBulkMissing')||!_inbBulk)return;
  const list=_inbBulk.missing;
  const ov=showInfo('Не найдено: '+list.length,`<div class="hint" style="margin:0 0 8px">Этих значений нет среди внутренних и внешних ID, трек-номеров, ФИО и телефонов. Поиск по списку ищет точное совпадение.</div>
    <textarea readonly rows="12" style="width:100%;font:inherit;font-size:13px">${esc(list.join('\n'))}</textarea>
    <div style="margin-top:10px"><button type="button" class="btn sm" id="inbBulkCopy">📋 Скопировать список</button></div>`,{mid:true});
  const cb=ov.querySelector('#inbBulkCopy');
  if(cb)cb.onclick=()=>{if(typeof copyText==='function')copyText(list.join('\n'));toast('Скопировано: '+list.length);};
});

/* ---------- фильтры, скрытые сотруднику (карточка сотрудника → «Что видит…») ---------- */
/* Скрытый фильтр ещё и сбрасывается: оставленное значение продолжало бы отсекать заказы, а
   поля, которым его видно, на экране нет. [ключ: id элементов, поля состояния inbFilter] */
const INB_HIDE_MAP={postIp:[['inbpostip'],['postIps']],partner:[['inbpartner'],['partner']],delivery:[['inbdelivery'],['delivery']],orderStatus:[['inborderstatus'],['orderStatus']],sendStatus:[['inbsendstatus'],['status']],kzStatus:[['inbkzstatus'],['statusKz']],
  courierStatus:[['inbcourierstatus'],['courierStatus']],courierNo:[['inbcourierno'],['courierNo']],admin:[['inbadmin'],['admins']],ketCity:[['inbketcity'],['ketTypes']],partnerExt:[['inbpartnerext'],['partnerExt']],
  addDates:[['inbdatefrom','inbYday'],['dateFrom','dateTo']],delDates:[['inbdelfrom','inbDelToday','inbDelTomorrow'],['delFrom','delTo']],
  payDates:[['inbpayfrom'],['payFrom','payTo']]};
function inbHiddenClear(){viewPrefs('cpa').hide.forEach(k=>{const m=INB_HIDE_MAP[k];if(m)m[1].forEach(f=>{inbFilter[f]=Array.isArray(inbFilter[f])?[]:'';});});}
function inbHiddenDom(){
  viewPrefs('cpa').hide.forEach(k=>{const m=INB_HIDE_MAP[k];if(!m)return;
    m[0].forEach(id=>{const el=$(id);if(!el)return;const box=el.closest('.fdate-grp')||el;box.style.display='none';});});
}

/* РЕЕСТР CPA: «Товар» и «Вес» (просьба владельца 02.12.2026). Состав — названия товаров склада с
   количеством (у непривязанной позиции — тех название отправителя). Вес заказа — сумма по позициям
   «вес штуки × количество», в КИЛОГРАММАХ; вес штуки — фактический из карточки товара, а если его
   нет — габаритный. Хоть у одной позиции веса нет или товар не привязан — ячейка пустая: неполная
   сумма выглядела бы как настоящий вес. */
function inbGoodsText(o){
  const L=typeof _inboundLookups!=='undefined'&&_inboundLookups?_inboundLookups.productById:null;
  return inboundItemsFor(o.id).map(it=>{
    const p=it.product_id?(L?L.get(it.product_id):(S.products||[]).find(x=>x.id===it.product_id)):null;
    return ((p&&p.name)||it.ket_sku||'?')+' ×'+(it.qty||1);
  }).join(', ');
}
function inbWeightKg(o){
  const items=inboundItemsFor(o.id);
  if(!items.length)return '';
  const L=typeof _inboundLookups!=='undefined'&&_inboundLookups?_inboundLookups.productById:null;
  let sum=0;
  for(const it of items){
    const p=it.product_id?(L?L.get(it.product_id):(S.products||[]).find(x=>x.id===it.product_id)):null;
    const g=productWeightG(p);
    if(g==null)return '';
    sum+=g*(it.qty||1);
  }
  return Math.round(sum)/1000;
}
// Позиции заказов, которых нет в памяти (заказ отмечен на другой странице), дочитываются перед выгрузкой.
async function inbEnsureItems(rows){
  const have=new Set((S.inbound_items||[]).map(it=>it.inbound_order_id));
  const need=rows.map(o=>o.id).filter(id=>!have.has(id));
  if(!need.length)return true;
  const seen=new Set((S.inbound_items||[]).map(it=>it.id));
  try{
    for(let i=0;i<need.length;i+=200){
      const {data,error}=await sb.from('inbound_order_items').select('*').in('inbound_order_id',need.slice(i,i+200));
      if(error)throw error;
      (data||[]).forEach(it=>{if(!seen.has(it.id)){seen.add(it.id);(S.inbound_items=S.inbound_items||[]).push(it);}});
    }
    return true;
  }catch(e){console.warn('inbEnsureItems',e);return false;}
}

/* «ИСТОРИЯ ЗВОНКА» — кнопка «Просмотр» в строке грида (просьба владельца 02.12.2026). В окне:
   ВСЕ звонки клиенту по журналу нашей станции (оба номера, без ограничения по дате заказа —
   tel_calls_for_inbound_all, db/100) с записями разговоров, а под ними статус курьера ЗА СЕГОДНЯ:
   кто и когда его менял с 04:00 по Астане (история заказа, inb_order_history). Сутки начинаются
   в 04:00 — в это же время ночной сброс возвращает статусы проверки и контроля в «В работе». */
function inbWorkDayStartMs(){
  const now=typeof nowMs==='function'?nowMs():Date.now();
  const a=new Date(now+5*3600000);                       // «стенные» часы Астаны в UTC-полях
  let start=Date.UTC(a.getUTCFullYear(),a.getUTCMonth(),a.getUTCDate(),4)-5*3600000;
  if(now<start)start-=86400000;
  return start;
}
/* ПРОЗВОН ЗА СЕГОДНЯ (просьба владельца 07.12.2026: «в истории звонка выведи кол-во прозвона админа за сегодня»).
   Считаем ИСХОДЯЩИЕ звонки клиенту заказа за сегодняшний день (по Астане) из того же списка, что показан в окне:
   сколько сделал админ логистики заказа, сколько всего и кто сколько. Дозвон — разговор состоялся. */
function inbCallTodayStats(o,calls){
  const key=v=>String(v||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
  const today=localToday(),adm=key(o&&o.logist_admin);
  const st={total:0,ok:0,admin:0,adminOk:0,by:[]};const m=new Map();
  (calls||[]).forEach(c=>{
    if(c.direction==='in'||!c.started_at||localDay(c.started_at)!==today)return;
    const got=c.status==='answered'||Number(c.talk_sec)>0;
    const nm=String(c.operator_name||'').trim()||'— не записан —';
    st.total++;if(got)st.ok++;
    if(adm&&key(nm)===adm){st.admin++;if(got)st.adminOk++;}
    const x=m.get(key(nm))||{name:nm,n:0,ok:0};x.n++;if(got)x.ok++;m.set(key(nm),x);
  });
  st.by=[...m.values()].sort((a,b)=>b.n-a.n);
  return st;
}
function inbCallTodaySide(o,st){
  if(!st)return '—';
  const a=o&&o.logist_admin?`<b>${st.admin}</b>${st.admin?` <span class="muted" style="font-weight:400">(дозвон ${st.adminOk})</span>`:''}`:'<span class="muted" style="font-weight:400">админ не назначен</span>';
  return `${a}<div class="muted" style="font-weight:400;font-size:12px">всего звонков клиенту сегодня: ${st.total}</div>`;
}
function inbCallHistHtml(o,calls,events){
  const rows=[];
  if(calls!==null){
    const st=inbCallTodayStats(o,calls);
    rows.push('<h4 class="inbc-h">Прозвон за сегодня</h4>');
    rows.push(st.total
      ?ohistRow('📊','Звонков клиенту',`<b>${st.total}</b> · дозвон ${st.ok}`,st.by.map(x=>`${esc(x.name)} — <b>${x.n}</b>`).join(' · '))
      :ohistRow('📊','Звонков клиенту','0','сегодня этому клиенту не звонили'));
    if(o.logist_admin)rows.push(ohistRow('👤','Админ логистики',`<b>${st.admin}</b>${st.admin?` · дозвон ${st.adminOk}`:''}`,esc(o.logist_admin)));
  }
  const robot=o._robot||[];
  rows.push(`<h4 class="inbc-h">Звонки клиенту${calls&&calls.length?' · '+calls.length:''}${robot.length?' · робот '+robot.length:''}</h4>`);
  rows.push(calls===null&&!robot.length?ohistRow('📞','Звонки','—','журнал звонков недоступен')
    :((calls||[]).length||robot.length?orderCallsRows({_calls:calls||[],_callsAsked:true,_robot:robot}):ohistRow('📞','Звонки','—','этому клиенту через станцию не звонили')));
  rows.push('<h4 class="inbc-h">Статус курьера за сегодня</h4>');
  const cur=extraStatusObj(o.courier_status_id);
  const curBadge=cur?`<span class="status-badge ro" style="${extraStatusStyle(cur)}">${esc(cur.name||'—')}</span>`:'— нет —';
  if(events===null)rows.push(ohistRow('🚚','Сейчас',curBadge,'история изменений недоступна'));
  else{
    const from=inbWorkDayStartMs();
    const today=events.filter(e=>e.field==='courier_status_id'&&new Date(e.at).getTime()>=from)
      .sort((a,b)=>new Date(b.at)-new Date(a.at));
    if(!today.length)rows.push(ohistRow('🚚','Сейчас',curBadge,cur?'сегодня статус курьера не меняли — он поставлен раньше':'сегодня статус курьера не ставили'));
    else{
      rows.push(ohistRow('🚚','Сейчас',curBadge));
      today.forEach(e=>rows.push(ohistRow('🔁',esc(fmtDateTime(e.at)),
        `${esc(inbHistVal(e.field,e.old_val))} → <b>${esc(inbHistVal(e.field,e.new_val))}</b>`,`<b>${esc(e.actor||'—')}</b>`)));
    }
  }
  return rows.join('');
}
async function inbCallHistModal(o){
  const phones=inbPhoneSeeFor(o)?[o.phone,o.phone2].filter(Boolean).map(p=>typeof phoneDisplay==='function'?phoneDisplay(p):String(p)).join(' · ')
    :((o.phone||o.phone2)?'номер клиента скрыт':'');
  // СПРАВА — БОКОВАЯ КАРТОЧКА ЗАКАЗА (просьба владельца 02.12.2026): ID, ФИО, адрес, цена, город —
  // чтобы, слушая звонок, не открывать заказ отдельно. На телефоне она встаёт над звонками.
  const price=inbTotalSum(o)!=null?Math.round(inbTotalSum(o)).toLocaleString('ru-RU')+' ₸':'—';   // «Сумма итого»
  const idv=o.code||o.external_id||'';
  const sideRow=(k,v)=>`<div class="inb-chs-row"><span>${k}</span><b>${v}</b></div>`;
  showInfo('История звонков',`<div class="inb-ch-grid">
    <div class="inb-ch-main">
      <div class="inb-ch-top"><span>${esc(phones||'номера нет')}</span></div>
      <div class="ohist inb-ch" id="inbCH">${ohistRow('📞','Звонки','загружаем…')}</div>
    </div>
    <aside class="inb-ch-side">
      <h4>Заказ</h4>
      ${sideRow('ID заказа',idv?`<span class="id-copy"><span class="idc-t">${esc(idv)}</span>${typeof copyBtn==='function'?copyBtn(idv,'Скопировать ID заказа'):''}</span>`:'—')}
      ${sideRow('Внешний ID партнёра',o.partner_ext_id?`<span class="id-copy"><span class="idc-t">${esc(o.partner_ext_id)}</span>${typeof copyBtn==='function'?copyBtn(String(o.partner_ext_id),'Скопировать внешний ID партнёра'):''}</span>`:'—')}
      ${sideRow('ФИО',esc(o.client||'—'))}
      ${sideRow('Адрес',esc(o.address||'—'))}
      ${sideRow('Цена',esc(price))}
      ${sideRow('Город',esc(o.city||'—'))}
      ${sideRow('Админ логистики',o.logist_admin?esc(o.logist_admin):'<span class="muted">не назначен</span>')}
      ${sideRow('Прозвон админа сегодня','<span id="inbCHAdm">…</span>')}
      ${sideRow('Курьер',inbCallCourierHtml(o.courier_no))}
    </aside></div>`,{mid:true});
  const box=$('inbCH');
  let calls=null,events=null;
  try{
    const [c,h,rb]=await Promise.all([sb.rpc('tel_calls_for_inbound_all',{p_id:o.id}),sb.rpc('inb_order_history',{p_id:o.id}),robotCallsGet('cpa',o.id)]);
    o._robot=rb;
    calls=c.error?null:(c.data||[]);
    events=h.error?null:(h.data||[]);
  }catch(e){}
  if(!box||!box.isConnected)return;      // окно успели закрыть
  box.innerHTML=inbCallHistHtml(o,calls,events);
  const adm=$('inbCHAdm');if(adm)adm.innerHTML=calls===null?'—':inbCallTodaySide(o,inbCallTodayStats(o,calls));
}

/* РАЗБИВКА ПО ПАРТНЁРАМ над фильтрами (просьба владельца 04.12.2026).
   Считает база (inb_partner_breakdown): заказы за период по ДАТЕ ДОБАВЛЕНИЯ — тот же, что
   у списка (inboundQueryDateBounds); остальные фильтры на разбивку не действуют.
   Партнёр — по номеру у KET (raw.staff_id), а без него по товару в составе, как в «Прибыли».
   Нажатие на партнёра ставит фильтр «Партнёр», повторное — снимает. */
let inbPartBar={key:null,rows:null,at:0,busy:false,err:''};
/* «Оплачено» на плашках партнёров — заказы с этими СТАТУСАМИ КУРЬЕРА (список владельца 06.12.2026).
   Сравнение по названию без учёта регистра и пробелов; статус, которого нет в справочнике, пропускается. */
const INB_PAID_COURIER=['ОПЛ','ОПЛ PAY','ОПЛ Дальний','ВЫЕЗД ДВАЖДЫ','ОПЛ нал/безнал PAY','ОПЛ PAY удаленно',
  'ОПЛ дальний располовинен','ОПЛ располовинен','ОПЛ располовинен PAY','ВЫЕЗД ДВАЖДЫ PAY','ВЫЕЗД ДВАЖДЫ РАСПОЛ',
  'ОПЛ КАРТА ПАРТНЕР','ОПЛ КАРТА РАСПОЛ ПАРТНЕР','ОПЛ дальний располовинен PAY','ВЫЕЗД ДВАЖДЫ карта партнер',
  'ОПЛ карта партнер дальний','ОПЛ PAY удаленно дальний','ОПЛ PAY удаленно дальний распол','ОПЛ PAY удаленно распол',
  'ОПЛ PAY удаленно дважды','ОПЛ PAY удаленно дважды распол','ОПЛ дальний PAY','ВЫЕЗД ДВАЖДЫ располовинен PAY'];
function inbPaidNorm(s){return String(s||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();}
function inbPaidCourierIds(){const set=new Set(INB_PAID_COURIER.map(inbPaidNorm));return extraStatusList('courier').filter(s=>set.has(inbPaidNorm(s.name))).map(s=>s.id);}
function inbPartBarKey(){const b=inboundQueryDateBounds();const k=(b.gte||'')+'|'+(b.lt||'');const o=inbPartBarOther();return o?k+'|'+o:k;}
/* С 05.12.2026 разбивка считается С УЧЁТОМ остальных фильтров страницы (просьба владельца): статусы, тип
   доставки, курьер, город, даты доставки и оплаты и т. д. Фильтр «Партнёр» не действует — плашки нужны,
   чтобы выбирать партнёров. Без других фильтров — прежний быстрый счёт базой (inb_partner_breakdown);
   с ними — запросы-счётчики на партнёра теми же условиями, что у списка (inboundApplyServerFilters):
   номер у KET записан за партнёром — заказ его; номер ни за кем не записан — по товару в составе.
   «Партнёр не определён» = всего по фильтрам минус сумма партнёров. */
function inbPartBarOther(){
  const sv={p:inbFilter.partner,df:inbFilter.dateFrom,dt:inbFilter.dateTo,sh:inbColFilters.shop};
  inbFilter.partner='';inbFilter.dateFrom='';inbFilter.dateTo='';delete inbColFilters.shop;
  try{
    const on=inboundHasActiveFilters()||Object.keys(inbColFilters).some(k=>String(inbColFilters[k]||'').trim());
    return on?JSON.stringify([{...inbFilter},{...inbColFilters}]):'';
  }finally{inbFilter.partner=sv.p;inbFilter.dateFrom=sv.df;inbFilter.dateTo=sv.dt;if(sv.sh!=null)inbColFilters.shop=sv.sh;}
}
let _inbPbBase={key:null,rows:null};
/* КАРТОЧКИ ПАРТНЁРОВ СЧИТАЮТСЯ ОДНИМ ПРОХОДОМ ПО ЗАКАЗАМ (08.12.2026, жалоба владельца: «когда фильтруешь по столбцам,
   грид лагает»). Раньше после КАЖДОЙ смены фильтра уходило до восьми запросов-счётчиков на партнёра — больше сотни
   запросов, по шесть разом; они занимали все соединения браузера, и следующая страница или следующий фильтр ждали
   в очереди. Теперь: один счётчик «сколько заказов по отбору» и чтение четырёх коротких полей кусками по тысяче
   (по четыре запроса разом — два соединения остаются списку). Партнёр заказа — по номеру у KET (raw.staff_id): так
   определяются все заказы (проверено за 40 дней); номер ни за кем не записан — «Партнёр не определён».
   Больше INB_PB_ROWS_MAX заказов в отборе — прежний путь счётчиками. */
const INB_PB_ROWS_MAX=40000;
async function inbPartBarByRows(){
  const k0=inbPartBar.key;
  // 09.12.2026: читаем БЕЗ фильтра статуса курьера — полоса «По статусам курьера» показывает все статусы и по
  // нажатию отбирает; карточки партнёров считаются только по заказам, прошедшим этот фильтр (cstOk ниже)
  const cstPick=typeof inbCourierStPicked==='function'?inbCourierStPicked():[];
  const cstOk=id=>!cstPick.length||(id?cstPick.includes(id):cstPick.includes('-none'));
  const noPartner=f=>{const sv={p:inbFilter.partner,sh:inbColFilters.shop,cs:inbFilter.courierStatus};inbFilter.partner='';delete inbColFilters.shop;inbFilter.courierStatus='';
    try{return f();}finally{inbFilter.partner=sv.p;inbFilter.courierStatus=sv.cs;if(sv.sh!=null)inbColFilters.shop=sv.sh;}};
  const c=await noPartner(()=>inboundApplyServerFilters(sb.from('inbound_orders').select('id',{count:'exact',head:true})));
  if(c.error)throw c.error;
  const total=c.count||0;
  if(total>INB_PB_ROWS_MAX)return null;
  let shown=0;
  const byStaff=new Map();
  (S.warehouse_partners||[]).forEach(w=>String(w.ket_staff_ids||'').split(/[^0-9]+/).filter(Boolean).forEach(n=>{if(!byStaff.has(n))byStaff.set(n,w.id);}));
  const paid=new Set(inbPaidCourierIds());
  const acc=new Map();const get=id=>{if(!acc.has(id))acc.set(id,{t:0,m:0,p:0});return acc.get(id);};
  const cst=new Map();   // статус курьера → число заказов (полоса «по статусам курьера», 09.12.2026)
  const CH=1000,parts=[];
  for(let a=0;a<total;a+=CH)parts.push([a,Math.min(a+CH-1,total-1)]);
  for(let i=0;i<parts.length;i+=4){
    if(inbPartBar.key!==k0)return [];          // фильтр сменили — дальше считать незачем
    const rs=await Promise.all(parts.slice(i,i+4).map(([a,b])=>noPartner(()=>inboundApplyServerFilters(
      sb.from('inbound_orders').select('sid:raw->>staff_id,delivery_eff,courier_status_id,send_status')).order('created_at',{ascending:false}).order('id',{ascending:false}).range(a,b))));
    for(const r of rs){if(r.error)throw r.error;(r.data||[]).forEach(o=>{
      {const sk=o.courier_status_id||'';cst.set(sk,(cst.get(sk)||0)+1);}
      if(!cstOk(o.courier_status_id))return;
      shown++;
      const x=get(byStaff.get(String(o.sid||''))||''),mail=o.delivery_eff==='mail';
      x.t++;if(mail)x.m++;
      if(paid.has(o.courier_status_id)||(mail&&String(o.send_status)===INB_MAIL_PAID_SEND))x.p++;
    });}
  }
  const wp=new Map((S.warehouse_partners||[]).map(x=>[x.id,x]));
  const rows=[...acc.entries()].map(([id,a])=>({partner_id:id||null,name:id?((wp.get(id)||{}).name||'—'):null,total:a.t,courier:a.t-a.m,mail:a.m,paid:a.p}));
  // выбранный в фильтре партнёр остаётся на экране и с нулём — иначе с него не снять отбор
  inbPartnerPicked().forEach(id=>{if(!rows.some(r=>r.partner_id===id)&&wp.has(id))rows.push({partner_id:id,name:wp.get(id).name||'—',total:0,courier:0,mail:0,paid:0});});
  rows.sort((a,b)=>(a.partner_id?0:1)-(b.partner_id?0:1)||b.total-a.total);
  rows.filtered=true;
  rows.cst=[...cst.entries()];
  return rows;
}
async function inbPartBarFiltered(baseKey){
  {const fast=await inbPartBarByRows();if(fast)return fast;}
  if(_inbPbBase.key!==baseKey||!_inbPbBase.rows){
    const [gte,lt]=baseKey.split('|');
    const {data,error}=await sb.rpc('inb_partner_breakdown',{p_from:gte||null,p_to:lt||null});
    if(error)throw error;
    _inbPbBase={key:baseKey,rows:data||[]};
  }
  const parts=_inbPbBase.rows.filter(r=>r.partner_id);
  const wp=new Map((S.warehouse_partners||[]).map(x=>[x.id,x]));
  const nums=id=>String((wp.get(id)||{}).ket_staff_ids||'').split(/[^0-9]+/).filter(Boolean);
  const allNums=[...new Set((S.warehouse_partners||[]).flatMap(x=>nums(x.id)))];
  const dl=inbFilter.delivery;   // тип доставки выбран — почта считается без отдельного запроса
  const sv={p:inbFilter.partner,sh:inbColFilters.shop};
  const jobs=[];   // {i, kind:'t'|'m', q}
  inbFilter.partner='';delete inbColFilters.shop;
  try{
    const base=()=>inboundApplyServerFilters(sb.from('inbound_orders').select('id',{count:'exact',head:true}));
    const prod=(pid)=>{inbFilter.partner=pid;try{let q=inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}));
      if(allNums.length)q=q.not('raw->>staff_id','in','('+allNums.join(',')+')');return q;}finally{inbFilter.partner='';}};
    // 'p' — оплаченные среди отобранных (статусы курьера из INB_PAID_COURIER): от них процент на плашке
    const paidIds=inbPaidCourierIds();
    const add=(i,mk)=>{jobs.push({i,k:'t',q:mk()});if(!dl)jobs.push({i,k:'m',q:mk().eq('delivery_eff','mail')});if(paidIds.length)jobs.push({i,k:'p',q:mk().in('courier_status_id',paidIds)});
      // почтовые: оплачен = «Статус отправки: Оплачен» (08.12.2026). Отдельным счётчиком, а не через or= — так условие не спорит с фильтрами
      if(dl!=='courier')jobs.push({i,k:'p',q:mk().eq('delivery_eff','mail').eq('send_status',INB_MAIL_PAID_SEND)});};
    add(-1,base);
    parts.forEach((r,i)=>{
      const ns=nums(r.partner_id);
      if(ns.length)add(i,()=>base().in('raw->>staff_id',ns));
      add(i,()=>prod(r.partner_id));
    });
  }finally{inbFilter.partner=sv.p;if(sv.sh!=null)inbColFilters.shop=sv.sh;}
  const acc=new Map();const get=i=>{if(!acc.has(i))acc.set(i,{t:0,m:0,p:0});return acc.get(i);};
  for(let j=0;j<jobs.length;j+=6){
    const res=await Promise.all(jobs.slice(j,j+6).map(x=>x.q));
    res.forEach((r,n)=>{if(r.error)throw r.error;const x=jobs[j+n];get(x.i)[x.k]+=r.count||0;});
  }
  const mailOf=a=>dl?(dl==='mail'?a.t:0):a.m;
  const rows=parts.map((r,i)=>{const a=get(i),m=mailOf(a);return {partner_id:r.partner_id,name:r.name,total:a.t,courier:a.t-m,mail:m,paid:a.p};})
    .filter(r=>r.total>0||inbPartnerPicked().includes(r.partner_id));
  const all=get(-1),allM=mailOf(all);
  const st=rows.reduce((s,r)=>s+r.total,0),sm=rows.reduce((s,r)=>s+r.mail,0),sp=rows.reduce((s,r)=>s+r.paid,0);
  if(all.t-st>0)rows.push({partner_id:null,name:null,total:all.t-st,courier:Math.max(0,(all.t-st)-Math.max(0,allM-sm)),mail:Math.max(0,allM-sm),paid:Math.max(0,all.p-sp)});
  rows.sort((a,b)=>(a.partner_id?0:1)-(b.partner_id?0:1)||b.total-a.total);
  rows.filtered=true;
  return rows;
}
function inbPartBarPeriod(){
  const f=inbFilter.dateFrom,t=inbFilter.dateTo,d=s=>s?s.split('-').reverse().join('.'):'';
  if(f||t)return f&&t&&f===t?'за '+d(f):'добавлены '+(f?'с '+d(f)+' ':'')+(t?'по '+d(t):'');
  const b=inboundQueryDateBounds();
  if(!b.gte&&!b.lt)return 'за всё время';
  if(b.gte&&b.lt)return 'за сегодня';
  return 'с '+new Date(b.gte).toLocaleDateString('ru-RU');
}
function inbPartBarInner(){
  const st=inbPartBar;
  if(st.err)return `<div class="inbpb-head"><b>Партнёры</b><span>${esc(inbPartBarPeriod())}</span></div><div class="inbpb-note">Не удалось посчитать: ${esc(st.err)}</div>`;
  if(!st.rows)return `<div class="inbpb-head"><b>Партнёры</b><span>${esc(inbPartBarPeriod())}</span></div><div class="inbpb-note">Считаем…</div>`;
  const tot=st.rows.reduce((a,r)=>a+Number(r.total||0),0);
  const n=v=>Number(v||0).toLocaleString('ru-RU');
  /* КАРТОЧКИ ПАРТНЁРОВ ПО МАКЕТУ ВЛАДЕЛЬЦА (07.12.2026): кружок с первой буквой, название, крупное число заказов,
     «Оплата» с процентом и полоской, внизу три ячейки — курьер, почта, оплачено. Цвет карточки — по доле оплаты:
     от 70 % зелёный, ниже — оранжевый, ноль — красный. Нажатие по-прежнему ставит и снимает фильтр «Партнёр». */
  const plural=v=>{const x=Math.abs(v)%100,y=x%10;return x>10&&x<20?'заказов':y===1?'заказ':(y>=2&&y<=4)?'заказа':'заказов';};
  const chips=st.rows.map(r=>{
    const on=r.partner_id&&inbPartnerPicked().includes(r.partner_id);
    const total=Number(r.total||0),paid=Number(r.paid||0),pct=total?Math.round(100*paid/total):0;
    const tone=pct>=70?'g':pct>0?'o':'r';
    const name=r.name||'Партнёр не определён';
    const ava=(String(name).trim().match(/[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі0-9]/)||['?'])[0].toUpperCase();
    return `<button type="button" class="inbpb-card t-${tone}${on?' on':''}${r.partner_id?'':' nop'}" ${r.partner_id?`data-inbpb="${esc(r.partner_id)}" title="Показать заказы партнёра (повторное нажатие снимает)"`:'disabled title="Партнёр не определён: номер у KET не записан ни у одного партнёра и товар не привязан"'}>
      <span class="inbpb-top"><i class="inbpb-ava">${esc(ava)}</i><span class="inbpb-name">${esc(name)}</span></span>
      <span class="inbpb-num"><b>${n(total)}</b><em>${plural(total)}</em></span>
      <span class="inbpb-pay"><span>Оплата</span><em>${pct}%</em></span>
      <span class="inbpb-bar"><i style="width:${Math.min(100,pct)}%"></i></span>
      <span class="inbpb-cells"><span><b>${n(r.courier)}</b><em>курьер</em></span>${inbFilter.delivery==='courier'?'':`<span><b>${n(r.mail)}</b><em>почта</em></span>`}<span><b>${n(paid)}</b><em>оплачено</em></span></span>
    </button>`;}).join('');
  return `<div class="inbpb-head"><b>Партнёры</b><span>${esc(inbPartBarPeriod())}${st.rows.filtered?' · с учётом фильтров':''} · всего ${n(tot)} · % — доля оплаченных${inbFilter.partner?' · <a href="#" data-inbpb="">снять фильтр партнёра</a>':''}</span></div>
    <div class="inbpb-row">${chips||'<div class="inbpb-note">Заказов за период нет</div>'}</div>${inbCstStripHtml(st.rows)}`;
}
/* ПО СТАТУСАМ КУРЬЕРА (09.12.2026, просьба владельца): при галочке «На доставке сегодня» под карточками партнёров —
   сколько заказов в каждом статусе курьера, по всем партнёрам (УТОЧНИТЬ — 40, ВЫЕХАЛ — 12, …). Считается тем же
   чтением, что карточки (inbPartBarByRows). Порядок — как в справочнике, «без статуса» последним. */
function inbCstStripHtml(rows,opt){
  opt=opt||{};
  if(!rows||!rows.cst||!rows.cst.length||!(opt.force||(typeof inbOnDeliveryToday==='function'&&inbOnDeliveryToday())))return '';
  /* 09.12.2026: статус — кнопка-фильтр «Статус курьера» (несколько можно, повторное нажатие снимает).
     Числа считаются без этого фильтра, поэтому видны все статусы, а выбранные подсвечены. */
  const m=new Map(rows.cst),n=v=>Number(v||0).toLocaleString('ru-RU');
  const pick=new Set(opt.pick||(typeof inbCourierStPicked==='function'?inbCourierStPicked():[]));
  const all=typeof extraStatusList==='function'?extraStatusList('courier'):[];
  const items=all.filter(x=>m.get(x.id)).map(x=>({id:x.id,name:x.name,c:m.get(x.id),col:x.color||''}));
  [...m.keys()].forEach(k=>{if(k&&!all.some(x=>x.id===k))items.push({id:k,name:'статус удалён',c:m.get(k),col:''});});
  if(m.get(''))items.push({id:'-none',name:'без статуса',c:m.get(''),col:'',none:true});
  const tot=items.reduce((a,x)=>a+x.c,0);
  const selN=items.filter(x=>pick.has(x.id)).reduce((a,x)=>a+x.c,0);
  return `<div class="inbcst" id="${opt.id||'inbCstStrip'}"><div class="inbcst-h"><b>По статусам курьера</b><span>на доставке сегодня · всего ${n(tot)}${pick.size?` · выбрано ${n(selN)} · <a href="#" data-inbcst="">показать все</a>`:' · нажмите на статус, чтобы отобрать заказы'}</span></div>
    <div class="inbcst-row">${items.map(x=>{const p=tot?Math.round(x.c*100/tot):0,on=pick.has(x.id);
      return `<button type="button" class="inbcst-chip${x.none?' none':''}${on?' on':''}${pick.size&&!on?' dim':''}" data-inbcst="${esc(x.id)}"${x.col?` style="--c:${esc(x.col)}"`:''} title="${esc(x.name)}: ${n(x.c)} — ${on?'снять отбор':'показать только эти заказы'}"><span class="inbcst-top"><i></i><em>${esc(x.name)}</em></span><span class="inbcst-num"><b>${n(x.c)}</b><small>${p}%</small></span><span class="inbcst-bar"><s style="width:${Math.max(p,2)}%"></s></span></button>`;}).join('')}</div></div>`;
}
document.addEventListener('click',async e=>{
  const el=e.target.closest&&e.target.closest('[data-inbcst]');if(!el||!el.closest('#inbCstStrip'))return;
  e.preventDefault();e.stopPropagation();
  const id=el.getAttribute('data-inbcst')||'';
  let pk=inbCourierStPicked();
  if(!id)pk=[];else if(pk.includes(id))pk=pk.filter(x=>x!==id);else pk.push(id);
  inbFilter.courierStatus=pk.join(',');
  const btn=document.getElementById('inbcourierstatus');
  if(btn&&typeof inbCourierStLabel==='function'){btn.textContent=inbCourierStLabel();btn.classList.toggle('on',pk.length>0);}
  document.querySelectorAll('#inbCstStrip .inbcst-chip').forEach(c=>{const on=pk.includes(c.getAttribute('data-inbcst'));c.classList.toggle('on',on);c.classList.toggle('dim',pk.length>0&&!on);});
  if(typeof toast==='function')toast(pk.length?'Отбираем заказы по статусу курьера…':'Отбор по статусу курьера снят');
  try{await inboundApplyFilterChange();}catch(err){console.error('inbCst',err);}
  if(S.tab==='ket_orders')drawInboundOrders();
},true);
// КТО ВИДИТ РАЗБИВКУ (решение владельца 05.12.2026): администратор и роль «Руководитель отдела К/С…» —
// остальным она не нужна. То же правило стоит в базе (inb_partner_breakdown → cpa_dial_can()).
function inbPartBarCan(){
  if(isAdmin())return true;
  const r=S.me&&S.me.role_id&&(S.roles||[]).find(x=>x.id===S.me.role_id);
  // с 07.12.2026 — и роли «Статус Проверки…» и «Администратор логистики…» (просьба владельца)
  return !!(r&&/^(руководитель отдела (к\/с|ful+fil+ment)|статус\s+проверки|администратор\s+логистики)/i.test(String(r.name||'').trim()));
}
function inbPartBarHtml(){
  if(!inbPartBarCan())return '';
  if(typeof inbBulkOn==='function'&&inbBulkOn())return '';
  if(typeof inbSearchAllDates==='function'&&inbSearchAllDates()&&!inbFilter.dateFrom&&!inbFilter.dateTo)return '';
  const k=inbPartBarKey();
  // за всё время (дата не выбрана — так раздел открывается с 05.12.2026) разбивка считается несколько секунд:
  // перечитываем её раз в десять минут, а не раз в минуту
  if(inbPartBar.key!==k||Date.now()-inbPartBar.at>(k==='|'?600000:60000))inbPartBarLoad(k);
  return `<div class="inbpb" id="inbPartBar">${inbPartBarInner()}</div>`;
}
async function inbPartBarLoad(k){
  if(inbPartBar.busy===k)return;
  const fresh=inbPartBar.key!==k;
  inbPartBar.busy=k;if(fresh){inbPartBar.key=k;inbPartBar.rows=null;inbPartBar.err='';}
  const [gte,lt]=k.split('|');
  try{
    let rows;
    // всегда счётчиками: процент на плашке — оплаченные среди отобранных, а их inb_partner_breakdown не считает
    rows=await inbPartBarFiltered(gte+'|'+lt);
    if(inbPartBar.key!==k)return;
    inbPartBar.rows=rows;inbPartBar.err='';
  }catch(e){if(inbPartBar.key===k){inbPartBar.err=(e&&e.message)||String(e);}}
  finally{if(inbPartBar.busy===k)inbPartBar.busy=false;inbPartBar.at=Date.now();}
  const box=document.getElementById('inbPartBar');
  if(box&&inbPartBar.key===k)box.innerHTML=inbPartBarInner();
}
// Нажатие на плашку партнёра — фильтр «Партнёр» напрямую, без выпадающего списка: плашка сразу
// подсвечивается, пока база отбирает заказы — тост; потом список перерисовывается.
document.addEventListener('click',async e=>{
  const el=e.target.closest&&e.target.closest('[data-inbpb]');if(!el||!el.closest('#inbPartBar'))return;
  e.preventDefault();e.stopPropagation();
  const id=el.getAttribute('data-inbpb')||'';
  // плашка добавляет партнёра к отбору, повторное нажатие убирает; «снять фильтр» (пустой id) снимает всех
  let pk=inbPartnerPicked();
  if(!id)pk=[];else if(pk.includes(id))pk=pk.filter(x=>x!==id);else pk.push(id);
  const v=pk.join(',');
  inbFilter.partner=v;
  const sel=document.getElementById('inbpartner');
  if(sel){sel.textContent=inbPartnerLabel();sel.classList.toggle('on',pk.length>0);}
  document.querySelectorAll('#inbPartBar .inbpb-chip').forEach(c=>c.classList.toggle('on',pk.includes(c.getAttribute('data-inbpb'))));
  if(typeof toast==='function')toast(v?(pk.length>1?'Отбираем заказы партнёров: '+pk.length+'…':'Отбираем заказы партнёра…'):'Фильтр партнёра снят');
  try{await inboundApplyFilterChange();}catch(err){console.error('inbPartBar',err);}
  if(S.tab==='ket_orders')drawInboundOrders();
},true);

/* ---------- «Города админов логистики» (просьба владельца 05.12.2026) ---------- */
/* Вкладка Fullfilment: курьерским городам назначается админ логистики (таблица cpa_city_admins, db/139).
   Каждое утро в 08:00 по Астане база сама ставит этого админа заказам «Отправлен» + «На доставку» с датой
   доставки сегодня (cpa_assign_city_admins_core, задание cpa-city-admins); кнопка «Присвоить сейчас» —
   то же самое по нажатию. Город заказа сравнивается с названием курьерского города (его ставит код KET). */
let inbSub='orders',_inbCityAdm=null,_inbCityAdmErr='';
function inbSubTabsHtml(){
  return `<div class="subtabs inb-subtabs">
    <button type="button" class="${inbSub==='orders'?'active':''}" onclick="inbSubGo('orders')">Заказы</button>
    <button type="button" class="${inbSub==='cityadm'?'active':''}" onclick="inbSubGo('cityadm')">Города админов логистики</button>
    ${inbOpsCan()?`<button type="button" class="${inbSub==='ops'?'active':''}" onclick="inbSubGo('ops')">Операторы</button>`:''}
    ${(typeof gcabCan==='function'&&gcabCan())?`<button type="button" class="${inbSub==='gc'?'active':''}" onclick="inbSubGo('gc')">Курьеры города</button>`:''}</div>`;
}
/* ВКЛАДКА «ОПЕРАТОРЫ» (просьба владельца 07.12.2026: «операторы обзвона, входящая линия и предиктивный обзвон
   выведи в отдельную вкладку возле „Города админов логистики"»). Раньше оба блока стояли над фильтрами заказов и
   отодвигали список вниз. Содержимое прежнее и рисуется теми же функциями из js/44: полоса «кто на линии»
   (cdLiveBarHtml, обновляется сама раз в 20 секунд) и «Предиктивный обзвон» (cdPanelHtml) — здесь он сразу раскрыт.
   Видят вкладку те же, кому открыт обзвон (cdCan: администратор и руководитель отдела). Полоса паузы самого
   оператора обзвона (cdOpBarHtml) осталась над списком заказов — она нужна ему во время работы с заказами. */
function inbOpsCan(){return typeof cdCan==='function'&&cdCan()&&typeof cdLiveBarHtml==='function'&&typeof cdPanelHtml==='function';}
let _inbOpsOpened=false;
function inbOpsRender(){
  if(!_inbOpsOpened){_inbOpsOpened=true;try{if(typeof cdOpen!=='undefined'&&!cdOpen){cdOpen=true;if(typeof cdScen!=='undefined'&&!cdScen&&typeof cdLoad==='function')cdLoad();}}catch(e){}}
  const head=`<div class="page-head">${typeof ordersViewSwitch==='function'?ordersViewSwitch(false):''}<div><h1>Fullfilment</h1></div></div>${inbSubTabsHtml()}`;
  $('main').innerHTML=head+`<div class="panel inb-ops"><div class="panel-head"><h2>Операторы</h2></div>
    <div class="inb-ops-body">${cdLiveBarHtml()}${cdPanelHtml()}</div></div>`;
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
  if(typeof cdBind==='function')cdBind();
}
function inbSubGo(k){if(inbSub===k)return;inbSub=k;if(k==='orders'&&!S.inbound_orders)renderInboundOrders();else drawInboundOrders();}
async function inbCityAdmLoad(){
  const {data,error}=await sb.from('cpa_city_admins').select('courier_city_id,admin_name,updated_at,updated_by');
  if(error){_inbCityAdmErr=dbErrText(error);_inbCityAdm={};return;}
  _inbCityAdmErr='';_inbCityAdm={};(data||[]).forEach(r=>{_inbCityAdm[r.courier_city_id]=r;});
}
async function inbCityAdminsRender(){
  const canEdit=isAdmin()||can('ket_orders','edit');
  const head=`<div class="page-head">${typeof ordersViewSwitch==='function'?ordersViewSwitch(false):''}<div><h1>Fullfilment</h1></div></div>${inbSubTabsHtml()}`;
  if(!_inbCityAdm){
    $('main').innerHTML=head+'<div class="panel"><div class="empty"><div class="big">Загружаем…</div></div></div>';
    document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
    await Promise.all([inbCityAdmLoad(),inbLogiLoad()]);
    if(S.tab!=='ket_orders'||inbSub!=='cityadm')return;
  }
  const names=inbLogiNames('admin');
  const cities=[...(S.courier_cities||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  const opts=cur=>`<option value="">— не назначен —</option>`
    +(cur&&!names.includes(cur)?`<option value="${esc(cur)}" selected>${esc(cur)} (не из роли)</option>`:'')
    +names.map(n=>`<option value="${esc(n)}" ${n===cur?'selected':''}>${esc(n)}</option>`).join('');
  const set=cities.filter(c=>(_inbCityAdm[c.id]||{}).admin_name).length;
  $('main').innerHTML=head+`<div class="panel">
    <div class="panel-head"><h2>Города админов логистики</h2><span class="count">${set} / ${cities.length}</span></div>
    <div class="hint" style="margin:0 0 12px">Каждое утро в 08:00 заказам со статусом отправки «Отправлен», статусом посылки «На доставку» и датой доставки сегодня ставится админ логистики их города из этого списка. Админ, поставленный заказу иначе, при этом заменяется.</div>
    ${_inbCityAdmErr?`<div class="hint" style="color:#c0392b;margin-bottom:10px">Не удалось загрузить: ${esc(_inbCityAdmErr)}</div>`:''}
    ${canEdit?`<div style="margin-bottom:12px"><button class="btn sm primary" id="inbCaNow">Присвоить сейчас</button> <span class="wh-cat">то же, что делается утром, — по сегодняшним заказам «На доставку»</span></div>`:''}
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>Курьерский город</th><th>Админ логистики</th><th>Изменено</th></tr></thead><tbody>
    ${cities.map(c=>{const r=_inbCityAdm[c.id]||{};return `<tr>
      <td data-label="Город"><strong>${esc(c.name)}</strong></td>
      <td data-label="Админ логистики">${canEdit?`<select data-caid="${esc(c.id)}">${opts(r.admin_name||'')}</select>`:esc(r.admin_name||'—')}</td>
      <td data-label="Изменено"><span class="wh-cat">${r.updated_at?esc(fmtDateTime(r.updated_at))+(r.updated_by?' · '+esc(r.updated_by):''):'—'}</span></td></tr>`;}).join('')}
    </tbody></table></div></div>`;
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
  $('main').querySelectorAll('[data-caid]').forEach(sel=>sel.onchange=async()=>{
    const id=sel.dataset.caid,name=sel.value||null,who=(S.me&&(S.me.full_name||S.me.email))||'';
    sel.disabled=true;
    const {error}=await sb.from('cpa_city_admins').upsert({courier_city_id:id,admin_name:name,updated_at:new Date(nowMs()).toISOString(),updated_by:who},{onConflict:'courier_city_id'});
    sel.disabled=false;
    if(error){toast('Не сохранено: '+dbErrText(error));sel.value=(_inbCityAdm[id]||{}).admin_name||'';return;}
    _inbCityAdm[id]={courier_city_id:id,admin_name:name,updated_at:new Date(nowMs()).toISOString(),updated_by:who};
    const cn=((S.courier_cities||[]).find(c=>c.id===id)||{}).name||'';
    logAction('update','cpa_city_admins',{entity_id:id,entity_label:'Админ логистики города '+cn,changes:[{field:'admin_name',label:'Админ логистики',old:'',new:name||'—'}]});
    toast(cn+': '+(name||'админ снят'));inbCityAdminsRender();
  });
  if($('inbCaNow'))$('inbCaNow').onclick=async()=>{
    const b=$('inbCaNow');b.disabled=true;b.textContent='Присваиваем…';
    const {data,error}=await sb.rpc('cpa_assign_city_admins');
    b.disabled=false;b.textContent='Присвоить сейчас';
    if(error){toast('Не удалось: '+dbErrText(error));return;}
    toast(data?`Админ поставлен ${data} заказам`:'Менять нечего — у сегодняшних заказов «На доставку» админы уже стоят');
  };
}
