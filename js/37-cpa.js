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
const INB_SEL_COLS='id,code,external_id,source,client,phone,address,city,index,price,total_price,date_delivery,kz_code,post_ip_id,sender_ip,order_status_id,created_at,pay_date,comment,logist_admin,logistics_operator,sent_to_city_at,district_id,courier_status_id,check_status_id,control_status_id,courier_no';
function inbCanEdit(){return isAdmin()||can('ket_orders','edit');}
function inbCanDelete(){return isAdmin()||can('ket_orders','delete');}
// галочки нужны и тому, кто рассылает или присваивает ИП, а не только тому, кто удаляет
function inbCanSelect(){return inbCanEdit()||inbCanDelete();}
function inbIpName(o){
  if(o&&o.post_ip_id){const x=(S.post_ips||[]).find(p=>p.id===o.post_ip_id);if(x)return x.name||'';}
  return (o&&o.sender_ip)||'';
}
// дата доставки приходит строкой «ГГГГ-ММ-ДД ЧЧ:ММ:СС»; день — первые десять знаков
function inbDeliveryDay(o){const v=String((o&&o.date_delivery)||'').trim();return /^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):'';}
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

/* ---------- «Исключить партнёров» и «Действие» ---------- */
function inbActHtml(){
  if(!inbCanSelect())return '';
  const wa=(inbCanEdit()&&typeof WA_BUTTONS!=='undefined')
    ?WA_BUTTONS.filter(b=>typeof waBtnKind!=='function'||waBtnKind(b[0])!=='partner'):[];
  return `<button type="button" class="filters-btn" id="inbExclPartners" title="Снять галочки с заказов выбранных партнёров">⊘ Исключить партнёров</button>
    <span class="act-wrap"><button type="button" class="filters-btn" id="inbActBtn" title="Что сделать с отмеченными заказами">⚙︎ Действие ▾</button>
      <span class="act-menu" id="inbActMenu" style="display:none">
        ${wa.map(b=>`<button type="button" class="act-item" data-inbwa="${esc(b[0])}">${esc(b[1])}</button>`).join('')}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActTrack">📮 Присвоить трек-номер</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActIp">🏷 Присвоить ИП</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActAdmin">👤 Назначить админа логистики</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActStatus">🔁 Изменить статус</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActCourier">🚚 Назначить номер курьера</button>':''}
        ${inbCanEdit()?'<button type="button" class="act-item" id="inbActPay">💰 Проставить дату оплаты</button>':''}
        ${inbCanDelete()?'<button type="button" class="act-item act-danger" id="inbActDel">🗑 Удалить выделенные</button>':''}
      </span></span>`;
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
      const r=actBtn.getBoundingClientRect();
      actMenu.style.position='fixed';
      actMenu.style.minWidth=Math.max(220,r.width)+'px';
      actMenu.style.left=Math.max(8,Math.min(r.left,window.innerWidth-240))+'px';
      actMenu.style.top=(r.bottom+6)+'px';
      actMenu.style.display='flex';actBtn.classList.add('active');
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
  if($('inbActIp'))$('inbActIp').onclick=()=>{inbActClose();inbAssignIpModal();};
  if($('inbActAdmin'))$('inbActAdmin').onclick=()=>{inbActClose();inbAssignAdminModal();};
  if($('inbActStatus'))$('inbActStatus').onclick=()=>{inbActClose();inbBulkStatusModal();};
  if($('inbActCourier'))$('inbActCourier').onclick=()=>{inbActClose();inbAssignCourierModal();};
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
  refreshInboundLookups();
  const shop=o=>{const s=inboundOrderShopLabel(o);return (s==='—'||s==='ещё не привязан')?'':s;};
  const list=rows.map(o=>{
    const sum=o.price!=null?o.price:o.total_price;
    return {id:null,_inb:o.id,code:String(o.code||o.external_id||''),client:o.client||'',phone:o.phone||'',
      track:o.kz_code||'',index:o.index||'',address:o.address||'',deliver_date:inbDeliveryDay(o),
      order_sum:sum,cost:sum,sender:shop(o),_city:o.city||''};
  });
  return waNotifySelection(key,{rows:list,section:'cpa'});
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
    <div class="hint">ИП показывается в колонке «Отправитель ИП» и в карточке заказа. Прежний ИП у отмеченных заказов заменяется.</div>`,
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
        if(mailOnly)q=q.not('index','is',null);
        const {data,error}=await q.select('id');
        if(error){fail=dbErrText(error);break;}
        (data||[]).forEach(r=>changed.add(r.id));
        done+=(data||[]).length;
      }
      (S.inbound_orders||[]).forEach(o=>{if(changed.has(o.id))Object.assign(o,patch);});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: ИП «${ip?ip.name:'снят'}» — заказов ${done}`,meta:{count:done,post_ip_id:ip?ip.id:null}});
      drawInboundOrders();
      if(fail){showInfo('ИП присвоен не всем',`<div class="hint">Присвоено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`ИП ${ip?'присвоен':'снят'}: ${done}`+(done<ids.length?` · не затронуто ${ids.length-done}`:''):'Ни один заказ не изменён'+(mailOnly?' — среди отмеченных нет почтовых':''));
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
const INB_FIELD_RU={district_id:'Район города',courier_no:'Номер курьера',logist_admin:'Админ логистики',logistics_operator:'Оператор логистики',pay_date:'Дата оплаты',comment:'Комментарий',client:'Клиент',phone:'Телефон',address:'Адрес',city:'Город',index:'Индекс',price:'Сумма',
  total_price:'Сумма (итого)',kz_code:'Трек-номер',date_delivery:'Дата доставки',post_ip_id:'ИП',order_status_id:'Статус заказа'};
function inbCardModal(id){
  const o=(S.inbound_orders||[]).find(x=>x.id===id);if(!o)return;
  const ro=!inbCanEdit();
  const dis=ro?'disabled':'';
  const items=inboundItemsFor(id);
  const sum=o.price!=null?o.price:o.total_price;
  const kept=Array.isArray(o.edited_fields)?o.edited_fields.filter(f=>f!=='total_price'):[];
  const prodName=it=>{const p=it.product_id?(S.products||[]).find(x=>x.id===it.product_id):null;return p?(p.name||''):'';};
  const stRow=(k,v)=>`<div class="inbc-st"><span>${esc(k)}</span><b>${v}</b></div>`;
  const body=`
    <div class="inbc-ids">
      <div><span>Внутренний ID</span><b>${esc(o.code||'—')}</b>${o.code&&typeof copyBtn==='function'?copyBtn(o.code,'Скопировать внутренний ID'):''}</div>
      <div><span>Внешний ID</span><b>${esc(o.external_id||'—')}</b>${o.external_id&&typeof copyBtn==='function'?copyBtn(o.external_id,'Скопировать внешний ID'):''}<i>${esc(o.source||'')}</i></div>
      <div><span>Дата добавления</span><b>${o.created_at?esc(fmtDateTime(o.created_at)):'—'}</b></div>
      <div><span>Партнёр</span><b>${esc(inboundOrderShopLabel(o))}</b></div>
    </div>
    <div class="grid2">
      <div class="field"><label>Клиент</label><input id="ic_client" value="${esc(o.client||'')}" ${dis}></div>
      <div class="field"><label>Телефон ${typeof callBtn==='function'?callBtn(o.phone,''):''}</label><input id="ic_phone" inputmode="tel" value="${esc(o.phone||'')}" ${dis}></div>
      <div class="field"><label>Город</label><input id="ic_city" value="${esc(o.city||'')}" ${dis}></div>
      <div class="field"><label>Индекс</label><input id="ic_index" inputmode="numeric" maxlength="6" value="${esc(o.index||'')}" ${dis}>
        <div class="hint" id="ic_dtype" style="margin:4px 0 0"></div></div>
      <div class="field"><label>Район города</label><select id="ic_district" ${dis}>${inbDistrictOptions(o.district_id,o.city)}</select></div>
      <div class="field"><label>Номер курьера</label><input id="ic_cno" maxlength="20" value="${esc(o.courier_no||'')}" list="inbCnoList" placeholder="не назначен" autocomplete="off" ${dis}>
        <datalist id="inbCnoList">${inbCourierNos().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="field full" style="grid-column:1/-1"><label>Адрес</label><textarea id="ic_address" rows="2" ${dis}>${esc(o.address||'')}</textarea></div>
      <div class="field"><label>Сумма, ₸</label><input id="ic_price" inputmode="decimal" value="${sum!=null?esc(String(+sum)):''}" ${dis}></div>
      <div class="field"><label>Дата доставки</label><input type="date" id="ic_ddate" value="${esc(inbDeliveryDay(o))}" ${dis}></div>
      <div class="field"><label>Дата оплаты</label><input type="date" id="ic_pay" value="${esc(String(o.pay_date||'').slice(0,10))}" ${dis}></div>
      <div class="field"><label>Трек-номер</label><input id="ic_track" value="${esc(o.kz_code||'')}" ${dis}>
        ${!ro&&!String(o.kz_code||'').trim()?'<button type="button" class="btn sm" id="ic_trackbtn" style="margin-top:6px;align-self:flex-start">📮 Присвоить трек-номер</button>':''}
        ${(o.raw&&o.raw.kz_code&&String(o.raw.kz_code).trim()&&String(o.raw.kz_code).trim()!==String(o.kz_code||'').trim())?`<div class="hint" style="margin:4px 0 0">отправитель прислал другой трек: ${esc(String(o.raw.kz_code).trim())}</div>`:''}</div>
      <div class="field"><label>ИП</label><select id="ic_ip" ${dis}><option value="">— не выбран —</option>
        ${(S.post_ips||[]).map(x=>`<option value="${x.id}" ${o.post_ip_id===x.id?'selected':''}>${esc(x.name||'—')}</option>`).join('')}</select>
        ${!o.post_ip_id&&o.sender_ip?`<div class="hint" style="margin:4px 0 0">от отправителя: ${esc(o.sender_ip)}</div>`:''}</div>
      <div class="field"><label>Админ логистики</label><input id="ic_admin" list="inbAdminList" value="${esc(o.logist_admin||'')}" ${dis}>
        <datalist id="inbAdminList">${inbAdminNames().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div>
      <div class="field"><label>Оператор логистики</label><input id="ic_oper" list="inbAdminList" value="${esc(o.logistics_operator||'')}" ${dis}></div>
      <div class="field full" style="grid-column:1/-1"><label>Комментарий</label><textarea id="ic_comment" rows="2" ${dis}>${esc(o.comment||'')}</textarea></div>
    </div>
    ${kept.length?`<div class="inbc-kept">✎ Исправлено вручную: <b>${esc(kept.map(f=>INB_FIELD_RU[f]||f).join(', '))}</b>${o.edited_by_name?' · '+esc(o.edited_by_name):''}${o.edited_at?' · '+esc(fmtDateTime(o.edited_at)):''}.
      Эти поля отправитель больше не перезаписывает.${ro?'':' <a href="#" id="ic_reset">Вернуть данные отправителя</a>'}</div>`:''}
    <h4 class="inbc-h">Статусы</h4>
    <div class="inbc-stgrid">
      <div class="inbc-st"><span>Статус заказа СРА к/с</span>${(!ro&&inbStatusReady())
        ?`<select id="ic_status">${orderStatusOptions(o.order_status_id,{spa:true,kind:inbStatusKind(o)})}</select>`
        :`<b>${esc(inbOrderStatusName(o)||'— нет —')}</b>`}</div>
      ${Object.keys(EXTRA_STATUS_KINDS).map(k=>`<div class="inbc-st"><span>${EXTRA_STATUS_KINDS[k]}</span>${ro
        ?`<b>${esc(extraStatusName(o[EXTRA_STATUS_FIELD[k]])||'— нет —')}</b>`
        :`<select id="ic_x${k}">${extraStatusOptions(k,o[EXTRA_STATUS_FIELD[k]]||'')}</select>`}</div>`).join('')}
      ${stRow('Отправлен в нас. пункт получателя',o.sent_to_city_at?esc(fmtDateTime(o.sent_to_city_at)):'—')}
      ${stRow('Статус KET · отправка',esc(ketSendLabel(o.send_status)))}
      ${stRow('Статус KET · посылка',esc(ketKzLabel(o.status_kz)))}
      ${stRow('Статус KET · звонок',o.call_status!=null?esc(ketCallLabel(o.call_status)):'—')}
      ${stRow('Статус почтового возврата',o.return_status!=null?esc(ketReturnLabel(o.return_status)):'—')}
      ${stRow('Звонков клиенту','всего '+(o.calls_total!=null?esc(o.calls_total):'—')+' · сегодня '+(o.calls_today!=null?esc(o.calls_today):'—'))}
      ${stRow('Склад',o.stock_written?('списан '+esc(fmtDate(o.stock_written_at))):'не списан')}
    </div>
    <h4 class="inbc-h">Товары <span class="inbc-match">${o.match_status==='matched'
      ?'<span style="color:#1a7f37">✓ привязаны</span>'
      :`<span style="color:var(--rust)">⚠ требуют привязки</span>${ro?'':' <button type="button" class="btn sm" id="ic_match">Привязать</button>'}`}</span></h4>
    <div class="inbc-items">
      ${items.length?items.map(it=>`<div class="inbc-item"><div><b>${esc(prodName(it)||it.ket_sku||'?')}</b>${prodName(it)?`<i>${esc(it.ket_sku||'')}</i>`:''}
        ${it.matched?'':'<em>товар не найден на складе</em>'}</div><span>× ${esc(it.qty)}</span></div>`).join('')
        :'<div class="wh-cat">Состав не разобран</div>'}
      ${items.length>1?`<div class="inbc-item inbc-total"><div>Всего товаров</div><span>${items.reduce((s,it)=>s+(+it.qty||0),0)} шт.</span></div>`:''}
    </div>
    <div class="ohist-wrap inbc-hist">
      <button type="button" class="ohist-toggle" id="ic_hist_toggle" aria-expanded="false"><span>История заказа и звонки</span><span class="ohist-chev">▸</span></button>
      <div class="ohist" id="ic_hist" hidden></div></div>`;
  const title='Заказ CPA '+(o.code||o.external_id||'');
  const ov=ro?showInfo(title,body,{wide:true}):showModal(title,body,()=>inbCardSave(o),{wide:true});
  // тип доставки у заказа CPA — по индексу: есть индекс — почтовая
  const idx=ov.querySelector('#ic_index'),dt=ov.querySelector('#ic_dtype');
  const showType=()=>{if(dt)dt.textContent='Тип доставки: '+(String(idx.value||'').trim()?'почтовая':'курьерская')+' — определяется по индексу';};
  if(idx){idx.oninput=showType;showType();}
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
      drawInboundOrders();
    }else{tb.disabled=false;toast('Трек не присвоен: '+((x&&x.error)||r.error||'нет ответа'));}
  };
  // история и звонки — по нажатию: два запроса к базе, при открытии карточки они не нужны
  const ht=ov.querySelector('#ic_hist_toggle'),hb=ov.querySelector('#ic_hist');
  if(ht&&hb)ht.onclick=()=>{
    const open=hb.hidden;
    hb.hidden=!open;ht.setAttribute('aria-expanded',open?'true':'false');ht.classList.toggle('open',open);
    if(open)inbHistoryLoad(o,hb);
  };
  const mb=ov.querySelector('#ic_match');
  if(mb)mb.onclick=()=>{ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();inboundMatchModal(id);};
  const rs=ov.querySelector('#ic_reset');
  if(rs)rs.onclick=async ev=>{ev.preventDefault();if(await inbCardReset(o)){ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();inbCardModal(id);}};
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
  if(price!==sumOld){patch.price=price;patch.total_price=price;
    changes.push({field:'price',label:'Сумма',old:show(sumOld),new:show(price)});}
  // что из исправленного отправитель больше не должен перезаписывать
  const keep=new Set(Array.isArray(o.edited_fields)?o.edited_fields:[]);
  Object.keys(patch).forEach(k=>{if(INB_KEEP_FIELDS.includes(k))keep.add(k);});
  const edited=Object.keys(patch).length>0;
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
  if($('ic_cno')&&cno!==String(o.courier_no||'').trim()){
    patch.courier_no=cno||null;
    changes.push({field:'courier_no',label:'Номер курьера',old:show(o.courier_no),new:show(cno)});
  }
  Object.keys(EXTRA_STATUS_KINDS).forEach(k=>{
    const el=$('ic_x'+k),fld=EXTRA_STATUS_FIELD[k];
    if(!el||(el.value||null)===(o[fld]||null))return;
    patch[fld]=el.value||null;
    changes.push({field:fld,label:EXTRA_STATUS_KINDS[k],old:show(extraStatusName(o[fld])),new:show(extraStatusName(el.value))});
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
  if(!changes.length){toast('Изменений нет');return true;}
  if(edited){patch.edited_fields=[...keep];patch.edited_at=new Date(nowMs()).toISOString();patch.edited_by_name=(S.me&&S.me.full_name)||'';}
  // .select — чтобы отличить запись от молчаливого отказа правила доступа (пустой ответ)
  let res;
  try{res=await sb.from('inbound_orders').update(patch).eq('id',o.id).select('id,sent_to_city_at');}
  catch(e){toast('Не сохранено: '+dbErrText(e));return false;}
  if(res.error||!(res.data||[]).length){toast('Не сохранено: '+(res.error?dbErrText(res.error):'нет прав или заказ удалён'));return false;}
  // время «отправлен в нас. пункт получателя» ставит база при смене статуса — берём её значение
  if(res.data[0].sent_to_city_at!==undefined)patch.sent_to_city_at=res.data[0].sent_to_city_at;
  Object.assign(o,patch);
  logAction('update','inbound_orders',{entity_id:o.id,entity_label:'Заказ CPA '+(o.code||o.external_id||''),changes});
  toast('Заказ сохранён');
  drawInboundOrders();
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
  drawInboundOrders();
  return true;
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
function inbAssignAdminModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  showModal('Назначить админа логистики',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>Админ логистики</label><input id="inbAdminName" list="inbAdminList2" placeholder="Имя сотрудника">
      <datalist id="inbAdminList2">${inbAdminNames().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div>
    <div class="hint">Оставьте поле пустым, чтобы снять админа у отмеченных заказов.</div>`,
    async()=>{
      const name=String($('inbAdminName').value||'').trim();
      if(!name&&!confirm('Снять админа логистики у отмеченных заказов?'))return false;
      let done=0,fail='';
      const changed=new Set();
      for(let i=0;i<ids.length;i+=200){
        const {data,error}=await sb.from('inbound_orders').update({logist_admin:name||null}).in('id',ids.slice(i,i+200)).select('id');
        if(error){fail=dbErrText(error);break;}
        (data||[]).forEach(r=>changed.add(r.id));
        done+=(data||[]).length;
      }
      (S.inbound_orders||[]).forEach(o=>{if(changed.has(o.id))o.logist_admin=name||null;});
      if(done)logAction('update','inbound_orders',{entity_label:`CPA: админ логистики «${name||'снят'}» — заказов ${done}`,meta:{count:done}});
      drawInboundOrders();
      if(fail){showInfo('Назначено не всем',`<div class="hint">Назначено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`Админ логистики ${name?'назначен':'снят'}: ${done}`:'Ни один заказ не изменён');
      return true;
    },{mid:true});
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
  const list=(data||[]).map(r=>({key:String(r.key),label:String(r.label||r.key),n:+r.n||0,variants:Array.isArray(r.variants)?r.variants:[]}));
  list.forEach(c=>_inbCityVariants.set(c.key,c.variants.length?c.variants:[c.label]));
  _inbCityCache={key,list};
  return list;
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
  const close=()=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDoc,{capture:true});
    window.removeEventListener('scroll',close);window.removeEventListener('resize',close);
    if(_inbColFilterClose===close)_inbColFilterClose=null;
  };
  const apply=async()=>{
    if(picked.size){inbFilter.cities=[...picked];delete inbColFilters.city;}
    else{inbFilter.cities=[];const t=inp.value.trim();if(t)inbColFilters.city=t;else delete inbColFilters.city;}
    close();
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  function onDoc(ev){if(!pop.contains(ev.target)&&ev.target!==th)close();}
  inp.oninput=draw;
  inp.onkeydown=e=>{if(e.key==='Enter')apply();if(e.key==='Escape')close();};
  pop.querySelector('#inbCityApply').onclick=apply;
  pop.querySelector('#inbCityClear').onclick=()=>{picked.clear();inp.value='';apply();};
  document.addEventListener('click',onDoc,{capture:true});
  window.addEventListener('scroll',close,{passive:true});window.addEventListener('resize',close);
  _inbColFilterClose=close;
  inp.focus();inp.select();
  inbCityLoad().then(l=>{list=l;if(!closed)draw();}).catch(e=>{fail='Список городов не загрузился: '+dbErrText(e)+'. Поиск по названию работает.';if(!closed)draw();});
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
function inbHScrollUpdate(){
  const bar=$('inbHScroll');
  const sc=$('inboundTable');
  if(!sc||S.tab!=='ket_orders'||window.innerWidth<=760){if(bar)bar.style.display='none';return;}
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
      const t=$('inboundTable');if(!t)return;
      _inbHsBarAt=performance.now();
      if(Math.abs(t.scrollLeft-b.scrollLeft)>=1)t.scrollLeft=b.scrollLeft;
    },{passive:true});
  }
  b.style.display='block';
  b.style.left=r.left+'px';b.style.width=r.width+'px';
  b.style.top=(floor-16)+'px';
  b.firstChild.style.width=sc.scrollWidth+'px';
  if(performance.now()-_inbHsBarAt>=INB_HS_GAP&&Math.abs(b.scrollLeft-sc.scrollLeft)>=1){_inbHsTblAt=performance.now();b.scrollLeft=sc.scrollLeft;}
}
// пересчёт места полосы — не чаще раза за кадр: он меряет раскладку, а событий прокрутки сотни
let _inbHsRaf=0;
function inbHScrollUpdateSoon(){
  if(_inbHsRaf)return;
  _inbHsRaf=requestAnimationFrame(()=>{_inbHsRaf=0;inbHScrollUpdate();});
}
function inbHScrollSetup(){
  const sc=$('inboundTable');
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
  (S.districts||[]).forEach(d=>{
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
  const label=EXTRA_STATUS_KINDS[kind],id=o[EXTRA_STATUS_FIELD[kind]]||'';
  const st=extraStatusObj(id)||{};
  const badge=`<span class="status-badge" style="${extraStatusStyle(st)}">${id?esc(st.name||'—'):'— нет —'}</span>`;
  if(!inbCanEdit())return `<td data-label="${label}" class="td-xstatus"><div class="status-cell">${badge}</div></td>`;
  return `<td data-label="${label}" class="td-xstatus"><div class="status-cell inb-lz" data-lz="x:${kind}" title="${label}: изменить">${badge}</div></td>`;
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
    sel.innerHTML=orderStatusOptions(o.order_status_id,{spa:true,kind:inbStatusKind(o)});
    sel.onchange=()=>inbSetOrderStatus(sel);
  }else if(lz==='d'){
    sel.title='Изменить район города';
    sel.innerHTML=inbDistrictOptions(o.district_id,o.city);
    sel.onchange=()=>inbDistrictChange(sel,o);
  }else if(lz.indexOf('x:')===0){
    const kind=lz.slice(2);
    sel.dataset.xkind=kind;sel.title=EXTRA_STATUS_KINDS[kind]+': изменить';
    sel.innerHTML=extraStatusOptions(kind,o[EXTRA_STATUS_FIELD[kind]]||'');
    sel.onchange=()=>extraStatusSet(sel,'inbound_orders',o,'Заказ CPA '+(o.code||o.external_id||''));
  }else return null;
  cell.appendChild(sel);
  return sel;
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
  const label='Номер курьера';
  if(!inbCanEdit())return `<td data-label="${label}">${esc(o.courier_no||'—')}</td>`;
  return `<td data-label="${label}" onclick="event.stopPropagation()"><input class="inb-cno" data-inbcno="${o.id}" value="${esc(o.courier_no||'')}" placeholder="—" maxlength="20" autocomplete="off" title="Номер курьера: впишите и нажмите Enter"></td>`;
}
// номера курьеров, уже стоящие у заказов в памяти, — подсказки при вводе
function inbCourierNos(){
  const out=new Set();
  (S.inbound_orders||[]).forEach(o=>{const n=String(o.courier_no||'').trim();if(n)out.add(n);});
  return [...out].sort((a,b)=>a.localeCompare(b,'ru',{numeric:true}));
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
  const row=id=>(S.inbound_orders||[]).find(x=>x.id===id);
  // список в ячейке появляется раньше нажатия: при наведении мыши или касании
  const make=e=>{const c=e.target&&e.target.closest&&e.target.closest('.inb-lz');if(c)inbLazyMake(c);};
  box.addEventListener('pointerover',make,{passive:true});
  box.addEventListener('touchstart',make,{passive:true});
  // запасной путь: нажали, а списка под пальцем ещё не было — создаём и открываем сами
  box.addEventListener('click',e=>{
    const c=e.target.closest&&e.target.closest('.inb-lz');
    if(!c||e.target.tagName==='SELECT'||e.target.tagName==='OPTION')return;
    const sel=inbLazyMake(c);if(!sel)return;
    try{if(typeof sel.showPicker==='function')sel.showPicker();else sel.focus();}catch(_){try{sel.focus();}catch(__){}}
  });
  // номер курьера: Enter сохраняет, Esc возвращает прежнее
  box.addEventListener('keydown',e=>{
    const inp=e.target;if(!inp||!inp.dataset||inp.dataset.inbcno===undefined)return;
    if(e.key==='Enter'){e.preventDefault();inp.blur();}
    else if(e.key==='Escape'){const o=row(inp.dataset.inbcno);inp.value=(o&&o.courier_no)||'';inp.blur();}
  });
  box.addEventListener('change',async e=>{
    const inp=e.target;if(!inp||!inp.dataset||inp.dataset.inbcno===undefined)return;
    const o=row(inp.dataset.inbcno);if(!o)return;
    const old=String(o.courier_no||'').trim(),next=String(inp.value||'').trim();
    if(old===next){inp.value=next;return;}
    inp.disabled=true;
    const ok=await inbSaveField(o,'courier_no',next||null,'Номер курьера',old,next);
    inp.disabled=false;
    if(!ok){inp.value=old;return;}
    inp.value=next;
    toast(next?('Заказ назначен курьеру № '+next):'Номер курьера снят');
  });
}
/* «НАЗНАЧИТЬ НОМЕР КУРЬЕРА» отмеченным заказам — одним запросом на двести заказов. */
function inbAssignCourierModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  showModal('Назначить номер курьера',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>Номер курьера</label><input id="inbCnoBulk" maxlength="20" list="inbCnoList2" placeholder="например, 12" autocomplete="off">
      <datalist id="inbCnoList2">${inbCourierNos().map(n=>`<option value="${esc(n)}">`).join('')}</datalist></div>
    <div class="hint">Оставьте поле пустым, чтобы снять курьера с отмеченных заказов.</div>`,
    async()=>{
      const no=String($('inbCnoBulk').value||'').trim();
      if(!no&&!confirm('Снять номер курьера у отмеченных заказов?'))return false;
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
      toast(done?(no?`Курьеру № ${no} назначено заказов: ${done}`:`Номер курьера снят: ${done}`):'Ни один заказ не изменён');
      return true;
    },{mid:true});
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
  return extraStatusOptions(what,'','— выберите статус —')+'<option value="-none">— снять статус —</option>';
}
function inbBulkStatusModal(){
  const ids=[...inbSelected];
  if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
  const ov=showModal('Изменить статус',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${ids.length}</b>.</p>
    <div class="field"><label>Какой статус меняем</label><select id="inbBsWhat">
      <option value="order">Статус заказа СРА к/с</option>
      ${Object.keys(EXTRA_STATUS_KINDS).map(k=>`<option value="${k}">${EXTRA_STATUS_KINDS[k]}</option>`).join('')}</select></div>
    <div class="field"><label>Новый статус</label><select id="inbBsVal">${inbBulkStatusOptions('order')}</select>
      <div class="hint" id="inbBsHint" style="margin:6px 0 0"></div></div>`,
    ()=>inbBulkStatusApply(ids),{mid:true});
  const what=ov.querySelector('#inbBsWhat'),valSel=ov.querySelector('#inbBsVal'),hint=ov.querySelector('#inbBsHint');
  const paint=()=>{
    if(what.value!=='order'){hint.textContent='';return;}
    const st=(S.orderStatuses||[]).find(x=>x.id===valSel.value);
    if(!st){hint.textContent='У курьерских заказов набор статусов «СРА к/с», у почтовых — «Почта».';return;}
    const tw=inbBulkTwin(st);
    hint.textContent=(tw.cpa&&tw.post)?'Статус с таким названием есть в обоих наборах — встанет и курьерским, и почтовым заказам.'
      :tw.cpa?'Этот статус из набора «СРА к/с»: встанет только курьерским заказам, почтовые будут пропущены.'
      :'Этот статус из набора «Почта»: встанет только почтовым заказам, курьерские будут пропущены.';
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
      const tw=inbBulkTwin(st);
      if(tw.cpa)jobs.push({patch:{order_status_id:tw.cpa.id},type:'courier'});
      if(tw.post)jobs.push({patch:{order_status_id:tw.post.id},type:'mail'});
      if(!jobs.length)jobs=[{patch:{order_status_id:st.id},type:''}];
    }
  }else{
    const field=EXTRA_STATUS_FIELD[what];
    jobs=[{patch:{[field]:clear?null:v},type:''}];
    name=clear?'снят':extraStatusName(v);
  }
  const label=what==='order'?'Статус заказа':EXTRA_STATUS_KINDS[what];
  if(!confirm(`${label}: «${name}» — заказам: ${ids.length}?`))return false;
  let done=0,fail='';
  const changed=new Map();
  outer:
  for(const job of jobs){
    for(let i=0;i<ids.length;i+=200){
      let q=sb.from('inbound_orders').update(job.patch).in('id',ids.slice(i,i+200));
      if(job.type==='courier')q=q.is('index',null);
      else if(job.type==='mail')q=q.not('index','is',null);
      const {data,error}=await q.select('id,sent_to_city_at');
      if(error){fail=dbErrText(error);break outer;}
      (data||[]).forEach(r=>changed.set(r.id,{...job.patch,sent_to_city_at:r.sent_to_city_at}));
      done+=(data||[]).length;
    }
  }
  (S.inbound_orders||[]).forEach(o=>{const p=changed.get(o.id);if(p)Object.assign(o,p);});
  if(done)logAction('status','inbound_orders',{entity_label:`CPA: ${label.toLowerCase()} «${name}» — заказов ${done}`,meta:{count:done,what}});
  const skipped=ids.length-done;
  // отмеченные заказы могли уйти из текущего отбора (фильтр по прежнему статусу) — выбор снимаем,
  // а в быстром режиме страницу перечитываем
  if(done){inbSelected.clear();inbSelectAll=false;}
  if(done&&!S.inbound_full_loaded){
    try{_inboundPageCache.clear();await loadInboundCounts();const pg=await loadInboundPage(inbPage);S.inbound_orders=pg.orders;S.inbound_items=pg.items;}catch(e){}
  }
  drawInboundOrders();
  if(fail){showInfo('Статус изменён не всем',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
  if(skipped>0&&!fail){showInfo('Статус изменён',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Пропущено: <b>${skipped}</b> — у этих заказов другой тип доставки, и статуса «${esc(name)}» в их наборе нет (либо заказ удалён).</div>`);return true;}
  toast(done?`${label} изменён: ${done}`:'Ни один заказ не изменён');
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
const INB_HIST_RU={order_status_id:'Статус заказа',courier_status_id:'Статус курьера',check_status_id:'Статус проверки',
  control_status_id:'Статус контроля',send_status:'Статус KET · отправка',status_kz:'Статус KET · посылка',
  call_status:'Статус KET · звонок',return_status:'Статус почт. возврата'};
const INB_HIST_ICO={order_status_id:'🔁',courier_status_id:'🚚',check_status_id:'✔',control_status_id:'👁',courier_no:'🚚',
  district_id:'📍',kz_code:'📮',pay_date:'💰',post_ip_id:'🏷',send_status:'↗',status_kz:'↗',call_status:'↗',return_status:'↩'};
function inbHistVal(field,v){
  if(v==null||v==='')return '—';
  try{
    if(field==='send_status')return ketSendLabel(v);
    if(field==='status_kz')return ketKzLabel(v);
    if(field==='call_status')return ketCallLabel(v);
    if(field==='return_status')return ketReturnLabel(v);
    if(field==='pay_date'||field==='date_delivery')return fmtDate(v);
    if(field==='price'){const n=Number(v);return Number.isFinite(n)?Math.round(n).toLocaleString('ru-RU')+' ₸':String(v);}
  }catch(e){}
  return String(v);
}
function inbHistoryHtml(o,events,calls){
  const rows=[];
  // звонки — тем же видом, что в карточке заказа доставки
  rows.push(calls===null?ohistRow('📞','Звонки','—','журнал звонков недоступен')
    :(typeof orderCallsRows==='function'?orderCallsRows({_calls:calls,_callsAsked:true}):''));
  if(events===null)rows.push(ohistRow('🕓','Изменения','—','история недоступна'));
  else{
    let created=false;
    events.forEach(e=>{
      const who=`<b>${esc(e.actor||'—')}</b> · ${esc(fmtDateTime(e.at))}`;
      if(e.field==='created'){created=true;rows.push(ohistRow('＋','Заказ добавлен',who));return;}
      const label=INB_HIST_RU[e.field]||INB_FIELD_RU[e.field]||e.field;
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
    const [h,c]=await Promise.all([sb.rpc('inb_order_history',{p_id:o.id}),sb.rpc('tel_calls_for_inbound',{p_id:o.id})]);
    events=h.error?null:(h.data||[]);
    calls=c.error?null:(c.data||[]);
  }catch(e){}
  if(!box.isConnected)return;     // карточку успели закрыть
  box.innerHTML=inbHistoryHtml(o,events,calls);
}
