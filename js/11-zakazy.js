/* ================= МОДУЛЬ: ЗАКАЗЫ ================= */
let of={q:'',status:'',statusPost:'',pickStatus:'',cstatus:'',cno:'',ksend:'',kkz:'',kpost:'',kps:'',xcheck:'',xcontrol:'',size:'',delivery:'',partnerQ:'',partners:'',sales:'',processor:'',creator:'',missing:'',pickFrom:'',pickTo:'',delFrom:'',delTo:'',createFrom:'',createTo:'',payFrom:'',payTo:'',pickupCity:'',destCity:'',paidBySender:'',payer:'',postip:''};
let ordersDateInit=false; // по умолчанию ставим фильтр даты создания = сегодня (один раз)
let ordersPage=1; // текущая страница пагинации
let ordersSort={col:'',dir:1}; // сортировка грида «Заказы заборов»: sender | courier
/* КНОПКИ «ОТПРАВИТЬ В KET» В JYLDAM И БАРАХОЛКЕ УБРАНЫ (слово владельца 23.12.2026: «убирай кнопку отправить в KET в
   Жылдаме и Барахолке, пока только принимаем заказы — партнёры переходят к нам»). Нет ни в карточке заказа, ни в
   «Действии», ни в шапке Барахолки. У уже отправленного заказа в карточке остаётся отметка и «Что ушло». Код отправки
   (sendOrderToKet, окно плана) не тронут — вернуть кнопки можно этим флагом. */
const KET_SEND_BTN=false;
/* ФИЛЬТР — НАЖАТИЕМ НА НАЗВАНИЕ СТОЛБЦА (просьба владельца 23.12.2026: «слишком много фильтров»): «Размер пакета»,
   «Статус оплаты Pay», «Статус проверки» и «Статус контроля» ушли из панели фильтров в заголовки своих столбцов.
   Нажатие открывает то же окно галочек (ordersPickDefs); включённый фильтр подсвечивает заголовок. Сортировки по этим
   столбцам больше нет. На телефоне заголовков таблицы не видно — там кнопки остались в панели. Текст заголовка не
   меняем: по нему помнится порядок столбцов (ordersApplyColOrder), значок рисует CSS. */
const ORDERS_TH_FLT=['size','kps','xcheck','xcontrol'];
function ordersThFltOn(k){
  if(!ORDERS_TH_FLT.includes(k)||isMobileView())return false;
  try{if(viewPrefs('orders').hide.includes(k))return false;}catch(e){}   // фильтр скрыт сотруднику — в заголовке его тоже нет
  return true;
}
function ordersThFltHtml(k,label){
  const d=ordersPickDefs()[k],n=d?ofPicked(d.f).length:0;
  return `<th class="fin-th th-flt${n?' on':''}" data-oflt="${k}" title="Нажмите — фильтр по столбцу${n?'. Сейчас выбрано: '+n:''}">${label}</th>`;
}
function ordersThFltOpen(k,th){
  const d=ordersPickDefs()[k];if(!d||typeof inbPickPop!=='function')return;
  const list=d.list(),pk=ofPicked(d.f);
  pk.forEach(id=>{if(!list.some(x=>x.id===id))list.push({id,name:'(нет в списке)'});});
  inbPickPop(th,{list,picked:pk,width:d.width,placeholder:'Поиск: '+String(d.t).toLowerCase()+'…',
    hint:d.hint||'Отметьте одно или несколько значений',
    apply:ids=>ordersPickApply(d.f,null,ids,()=>'',false)});
}
let ordersPerPage=50; // заказов на страницу (можно менять снизу)
const ORDERS_PAGE_SIZES=[50,100,200,500,1000,1500,2000,2500];
const ketSelected=new Set(); // id выбранных заказов (живёт между страницами)
let ketSelectAll=false; // отмечены ли «все на всех страницах"

function visibleOrders(){
  if(isCourier()){const ids=myOrderCourierIds();return S.orders.filter(o=>ids.includes(o.order_courier_id));}
  return S.orders;
}
/* ЗАКАЗ ИЗ ЧАТА WHATSAPP (db/75, 26.11.2026). Данные получателя партнёр прислал текстом, и
   ассистент завёл заказ сам: бумажного бланка у такого заказа нет, фотографировать нечего.
   Поэтому «без фото» он не считается — ни в счётчике, ни в фильтре, ни в обязательной
   проверке при сохранении заявки, — и пакетная загрузка фото в него не кладёт: иначе фото
   чужого бланка село бы на уже заполненный заказ. */
function orderFromChat(o){return !!(o&&o.ai_created);}
// Заказу Барахолки с трек-номером фото не нужно: с 09.12.2026 курьер создаёт их сканированием штрих-кода (js/53)
function orderNeedsPhoto(o){return !pickupPhotos(o).length&&!orderFromChat(o)&&!(typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o)&&String(o.track||'').trim());}
/* ЗАКАЗ ИЗ ЧАТА, ПОСЫЛКУ ПО КОТОРОМУ СКЛАД ЕЩЁ НЕ ПРИНЯЛ (db/88, 02.12.2026). Партнёр заводит
   заказ сообщением, а посылку курьеру может и не отдать. Пока склад её не принял, заказ не
   уходит ни в KET (метода обновления там нет — убрать его потом нечем), ни в рассылку
   получателю: тот получил бы трек посылки, которой у нас нет. */
function orderChatNotAccepted(o){return !!(o&&o.ai_created&&!o.sorted_at);}
const CHAT_NOT_ACCEPTED_WHY='заказ из чата: склад ещё не принял посылку';
/* К КАКОМУ ДНЮ ОТНОСИТСЯ ЗАКАЗ В ГРИДЕ. Обычный заказ — день, когда его завели. Заказ из
   чата заводят ЗАРАНЕЕ: партнёр пишет вечером, а заберут посылку завтра, вместе с завтрашней
   заявкой. По дню создания он стоял бы в сегодняшнем списке, хотя сегодня с ним делать нечего
   (жалоба владельца 26.11.2026: «заявка на завтра, а заказ создался на сегодня»). Поэтому у
   него день забора — как и в «Сортировке» (`sortingOrderDay`). Колонка «Создан» по-прежнему
   показывает настоящее время создания. */
function orderGridDay(o){
  if(orderFromChat(o)&&o.pickup_date)return String(o.pickup_date).slice(0,10);
  return localDay(o.created_at);
}
// Заказ из чата создаётся сразу, даже если партнёр прислал не всё: ассистент спрашивает
// недостающее и дописывает заказ. Пока данных нет, отметки filled_at у него тоже нет.
function orderChatTag(o){
  if(!orderFromChat(o))return '';
  return o.filled_at
    ?'<span class="chat-tag" title="Партнёр прислал данные получателя сообщением в WhatsApp — фото бланка не нужно">из чата</span>'
    :'<span class="chat-tag wait" title="Заказ из чата WhatsApp: партнёр прислал не все данные, ассистент их запросил">из чата · ждёт данных</span>';
}
/* ЗАКАЗ ИЗ ЧАТА КУРЬЕР ПРИНИМАЕТ КНОПКОЙ, А НЕ ФОТО (решение владельца 01.12.2026).
   Данные такого заказа уже есть — партнёр прислал их сообщением, — поэтому снимок накладной
   ему не нужен, а поле для фото только провоцировало ошибку: курьер раскладывал снимки
   посылок по заказам подряд, и фото садилось не на тот заказ (2210460, пара 6313192 /
   7680767). Теперь в списке заказов заявки у заказа из чата фото не добавляется вовсе:
   там получатель, ID и кнопка «Принял посылку». Отметка — orders.picked_at / picked_by_name.
   Пока колонок нет в загруженных заказах (вкладка открыта до правки), кнопки нет. */
function orderPickReady(o){return !!o&&Object.prototype.hasOwnProperty.call(o,'picked_at');}
function pomChatBlock(o,canEdit){
  // фото, которые успели добавить раньше, остаются видны — но только на просмотр
  const old=pickupPhotos(o).length?`<div class="pom-photos" data-pomphotos="${o.id}" data-pomro="1">${photoBlockHtml(o,false)}</div>`:'';
  /* 22.12.2026 (слово владельца): заказ из чата заборщик принимает ТОЛЬКО по ID с пакета — поле «ID с пакета» вверху
     окна (pomPickById). Кнопки «Принял» в списке больше нет: её нажимали, не глядя на пакет. Не отдал партнёр
     пакет — «🚫 Не отдали»: без одной из двух отметок заявку не закрыть «Забрал посылки» (js/10). */
  const how=`<div class="pom-chatnote">Заказ из чата — фото не нужно. Возьмите пакет, найдите на нём ID <b>${esc(o.code)}</b> и введите его в поле «ID с пакета» вверху. Нет такого пакета — нажмите «Не отдали».</div>`;
  if(!orderPickReady(o))return old+how;
  if(o.picked_at)return old+`<div class="pom-picked"><span>✓ Посылка принята по ID · <b>${esc(o.picked_by_name||'—')}</b> · ${esc(fmtDateTime(o.picked_at))}</span>${canEdit?`<button type="button" class="btn sm ghost" data-pomunpick="${o.id}">Отменить</button>`:''}</div>`;
  if(o.pick_missed_at)return old+`<div class="pom-picked wait"><span>🚫 Партнёр не отдал пакет · <b>${esc(o.pick_missed_by||'—')}</b> · ${esc(fmtDateTime(o.pick_missed_at))}</span>${canEdit?`<button type="button" class="btn sm ghost" data-pomunmiss="${o.id}">Отменить</button>`:''}</div>`;
  return old+how+(canEdit
    ?`<button type="button" class="btn sm ghost" data-pommiss="${o.id}">🚫 Не отдали</button>`
    :'<div class="pom-picked wait"><span>Курьер ещё не отметил посылку</span></div>');
}
/* ПРИЁМ ПО ID С ПАКЕТА (22.12.2026). Возвращает {kind:'ok'|'warn'|'bad', text} и при успехе пишет отметку в заказ.
   ID этой заявки — принят; уже принят — «второй пакет с тем же номером?»; другая заявка ЭТОГО ЖЕ магазина —
   спрашиваем и переносим заказ сюда; чужой магазин или нет такого ID — пакет не брать. */
async function pomPickById(p,raw){
  const code=String(raw||'').replace(/\D/g,'');
  if(code.length<5)return {kind:'bad',text:'Введите ID с пакета полностью — 7 цифр'};
  let o=(S.orders||[]).find(x=>String(x.code||'')===code);
  if(!o){
    try{const {data}=await sb.from('orders').select('*').eq('code',code).limit(1);
      if(data&&data[0]){o=data[0];if(typeof histMerge==='function')histMerge('orders',[o]);o=(S.orders||[]).find(x=>x.id===data[0].id)||o;}}catch(e){}
  }
  if(!o)return {kind:'bad',text:`Заказа с ID ${code} нет. Пакет не брать — пусть партнёр оформит заказ в чате и напишет на пакете полученный ID.`};
  const meName=(S.me&&(S.me.full_name||S.me.email))||'';
  const now=new Date(nowMs()).toISOString();
  const who=[o.client,o.phone?phoneDisplay(o.phone):''].filter(Boolean).join(' · ');
  if(o.pickup_id===p.id){
    if(o.picked_at)return {kind:'warn',text:`ID ${code} уже принят (${o.picked_by_name||'—'}, ${fmtDateTime(o.picked_at)}). Второй пакет с тем же номером? Не берите его без проверки — спросите партнёра.`};
    const u=await dbUpdate('orders',o.id,{picked_at:now,picked_by_name:meName,pick_missed_at:null,pick_missed_by:null});
    if(!u)return {kind:'bad',text:'Отметка не сохранилась — проверьте связь и введите ID ещё раз'};
    Object.assign(o,u);
    return {kind:'ok',text:`✓ ${code} принят · ${who||'получатель не указан'}`};
  }
  const samePartner=(o.partner_id&&p.partner_id)?o.partner_id===p.partner_id:normName(o.sender||'')===normName(p.name||'');
  if(!samePartner)return {kind:'bad',text:`ID ${code} — заказ другого магазина («${o.sender||'—'}»). Этот пакет не брать.`};
  if(o.sorted_at||o.picked_at)return {kind:'warn',text:`ID ${code} уже ${o.sorted_at?'принят складом':'принят курьером'}. Второй пакет с тем же номером? Не брать без проверки.`};
  if(!confirm(`ID ${code} (${who||'—'}) — заказ этого магазина из другой заявки (забор ${fmtDate(o.pickup_date)}).\n\nПринять его в эту заявку?`))return {kind:'warn',text:`ID ${code} не принят`};
  const u=await dbUpdate('orders',o.id,{pickup_id:p.id,pickup_date:p.pickup_date,picked_at:now,picked_by_name:meName,pick_missed_at:null,pick_missed_by:null});
  if(!u)return {kind:'bad',text:'Отметка не сохранилась — проверьте связь и введите ID ещё раз'};
  Object.assign(o,u);
  return {kind:'ok',text:`✓ ${code} принят и перенесён в эту заявку · ${who||'—'}`};
}
/* СТАТУСЫ В ГРИДЕ — ОТДЕЛЬНОЙ КОЛОНКОЙ НА КАЖДЫЙ НАБОР (просьба владельца 01.12.2026:
   «статусы, которые мы создали, в гриде каждый отдельно сделай»). В общем гриде вместо одной
   колонки «Статус» со списком из двух групп — «Статус JYLDAM к/с» и «Статус Почта», и два
   фильтра. Поле в заказе по-прежнему ОДНО (status_id): у курьерского заказа статус стоит в
   первой колонке, у почтового — во второй, чужая колонка показывает прочерк. У заказа без
   типа доставки выбрать можно в любой из двух. В «Курьерской», «Почтовой» и Барахолке
   колонка одна — своего набора. Пока в базе нет наборов (db/85), всё как раньше. */
/* ТРИ КОЛОНКИ (просьба владельца, вечер 01.12.2026: «статус заказа, статус заборщика, статус
   почты в гриде раздели на разные столбцы»):
     «Статус заказа»     — набор JYLDAM к/с, статус самого заказа (status_id);
     «Статус заборщика»  — статус ЗАЯВКИ НА ЗАБОР этого заказа (pickups.status_id, справочник
                           «Статус забора»: новый, в пути, забрал посылки, отмена). Это не поле
                           заказа, поэтому здесь он только показывается — меняет его заборщик
                           в своей заявке, и относится он ко всем заказам заявки сразу;
     «Статус почты»      — набор «Почта» (тот же status_id у почтового заказа).
   В Барахолке заявок на забор нет — там колонки заборщика нет. */
/* С ВЕЧЕРА 01.12.2026 КОЛОНКА СТАТУСА ЗАКАЗА ОДНА (просьба владельца: «статус почты соедини со
   статусом заказа JYLDAM, чтобы двигались под одним; статус почты не нужен»). В ней у
   курьерского заказа — статусы набора JYLDAM к/с, у почтового — набора «Почта»; отдельной
   колонки и фильтра «Статус почты» больше нет. Рядом остаётся «Статус заборщика». */
const ORDER_STATUS_COL_LABEL={'':'Статус заказа JYLDAM',courier:'Статус заказа JYLDAM',pickup:'Статус заборщика',post:'Статус заказа JYLDAM'};
function ordersStatusColLabel(c){
  if(c==='pickup')return ORDER_STATUS_COL_LABEL.pickup;
  if(c==='cstatus')return EXTRA_STATUS_KINDS.courier;
  if(c==='cno')return 'Курьер';
  if(c==='xcheck')return EXTRA_STATUS_KINDS.check;
  if(c==='xcontrol')return EXTRA_STATUS_KINDS.control;
  if(c==='chist')return 'История звонка';
  if(c==='kps')return 'Статус оплаты Pay';
  if(c==='ksend')return 'Статус отправки';
  if(c==='kkz')return 'Статус посылки';
  if(c==='kpost')return 'Статус почты';
  return ordersMode==='baraholka'?'Статус заказа':ORDER_STATUS_COL_LABEL[''];
}
// набор статусов раздела для ФИЛЬТРА: «Курьерская» — JYLDAM к/с, «Почтовая» — «Почта», общий грид — оба
function ordersStatusFilterKind(){return ordersMode==='courier'?'courier':(ordersMode==='mail'?'post':'');}
// все колонки статусов раздела по порядку, вместе с колонкой заборщика
function ordersStatusColsAll(){
  const cols=ordersStatusCols();
  if(ordersMode==='baraholka'){const b=orderKetStatusReady()?cols.concat(['ksend']):cols;return isStaff()?b.concat(['kps']):b;}   // «Статус отправки» в Барахолке — 10.12.2026
  const i=cols.indexOf('post');
  const out=i<0?cols.concat(['pickup']):cols.slice(0,i).concat(['pickup'],cols.slice(i));
  // «Статус курьера» (02.12.2026, db/93) — последней из колонок статусов; в Барахолке её нет
  // «Статус отправки» и «Статус посылки» KET (05.12.2026): заказ уходит в KET под нашим аккаунтом, а его статусы
  // оттуда забирает синхронизация (orders.ket_send_status / ket_status_kz). Только показ; в Барахолке их нет
  // «Статус почты» (07.12.2026, db/154): что почта сделала с отправлением по данным KET (orders.post_status) —
  // только показ; в «Курьерской» его нет
  const out2=orderKetStatusReady()?out.concat((orderPostStatusReady()&&ordersMode!=='courier')?['ksend','kkz','kpost']:['ksend','kkz']):out;
  const o2=orderCourierStatusReady()?out2.concat(['cstatus']):out2;
  // «Курьер» (05.12.2026, db/136) — курьер-доставщик заказа, как в «CPA трафике»; в Барахолке его нет
  const o3=orderCourierNoReady()?o2.concat(['cno']):o2;
  // «Статус проверки» и «Статус контроля» (08.12.2026, db/164) — как в Fullfilment; «История звонка» — кнопка «Просмотр»
  const o4=orderXStatusReady()?o3.concat(['xcheck','xcontrol']):o3;
  // «Kaspi Pay» (08.12.2026) — последний счёт Kaspi по заказу (из карточки менеджера или кабинета курьера), js/32
  return isStaff()?o4.concat(['kps','chist']):o4;
}
/* КУРЬЕР-ДОСТАВЩИК В «ЗАКАЗАХ» (просьба владельца 05.12.2026: «в заказы добавь номер курьера, такую же логику
   как СРА, чтобы она могла присваивать заказы на этих курьеров через действие»). В заказ пишется НОМЕР курьера
   (orders.courier_no — тот же profiles.courier_no, что в inbound_orders), на экране — имя. Назначенный заказ
   появляется у курьера в «Моих доставках» (courier_cab видит и orders), статус курьера база ставит «УТОЧНИТЬ»
   (триггер orders_courier_auto — та же функция, что у CPA). Список курьеров и подписи — общие с CPA
   (inbCourierSelectOptions / inbCourierLabel / inbCourierKey в js/37). Назначают: ячейка грида, фильтр,
   «Действие» → «Назначить курьера». Это НЕ «Курьер по заказам» из карточки (order_courier_id) — тот список
   другой (order_couriers) и к кабинету доставщика отношения не имеет. */
/* СТАТУСЫ KET У НАШИХ ЗАКАЗОВ (просьба владельца 05.12.2026: «статусы и номер курьера забрать к нам, статус посылки и
   статус отправки добавь — как в CPA»). Заказы «Заказов» уходят в KET под аккаунтами Jyldam «Астана» и «Алматы»; скрипт
   на сервере KET (tools/ket-sync.py, run_orders) раз в пять минут читает по номеру KET (orders.ket_id) статус отправки,
   статус посылки, статус курьера и номер курьера и пишет их в заказ (ket_sync_orders_apply). В заказе статусы лежат
   КОДАМИ KET, как в CPA; слова — ketSendLabel / ketKzLabel (js/15). У нас они не меняются. */
/* ДАТЫ В ФИЛЬТРЕ «ЗАКАЗОВ» — КНОПКАМИ, КАК В FULLFILMENT (просьба владельца 05.12.2026): «Добавлен · Забор · Доставка ·
   Оплата», по нажатию — то же окно периодов (inbDateRangePop). Вместо шести полей дат и кнопок «Сегодня · Вчера ·
   Все даты»: эти периоды стоят в окне. id кнопок прежние (ofpickfrom, ofdelfrom) — по ним фильтр скрывается сотруднику. */
const ORDERS_DR={add:{name:'Добавлен',title:'Дата создания заказа',f:['createFrom','createTo'],id:'ofcreatefrom',pop:'oadd'},
  pick:{name:'Забор',title:'Дата забора',f:['pickFrom','pickTo'],id:'ofpickfrom',pop:'del'},
  del:{name:'Доставка',title:'Дата доставки',f:['delFrom','delTo'],id:'ofdelfrom',pop:'del'},
  pay:{name:'Оплата',title:'Дата оплаты',f:['payFrom','payTo'],id:'ofpayfrom',pop:'pay'}};
function ordersDrKinds(){return ordersMode==='baraholka'?['add','pay']:['add','pick','del','pay'];}
function ordersDrValue(k){const F=ORDERS_DR[k],t=typeof inbDrText==='function'?inbDrText(of[F.f[0]],of[F.f[1]]):[of[F.f[0]],of[F.f[1]]].filter(Boolean).join(' — ');
  return {name:F.name,title:F.title,id:F.id,on:!!t,text:t||'любая'};}
/* «НА ДОСТАВКЕ СЕГОДНЯ» — тот же отбор, что в Fullfilment (просьба владельца 05.12.2026): курьерские заказы,
   «Статус отправки» KET — «Отправлен», «Статус посылки» — «На доставку», дата доставки — сегодня. Дата СОЗДАНИЯ
   при этом снимается: заказ, который везут сегодня, создан раньше. Галочка горит, пока стоят ровно эти фильтры. */
const ORD_OT_SEND='0',ORD_OT_KZ='2';
function ordersCourierDeliveryId(){const d=(S.delivery||[]).find(x=>/курьер/i.test(x.name||''));return d?d.id:'';}
function ordersOnTodayCan(){if(ordersMode&&ordersMode!=='courier')return false;if(!orderKetStatusReady())return false;
  const h=typeof viewPrefs==='function'?viewPrefs('orders').hide:new Set();return !h.has('ksend')&&!h.has('kkz');}
function ordersOnDeliveryToday(){const t=localToday();
  return String(of.ksend||'')===ORD_OT_SEND&&String(of.kkz||'')===ORD_OT_KZ&&of.delFrom===t&&of.delTo===t&&!of.createFrom&&!of.createTo
    &&(ordersMode==='courier'||!ordersCourierDeliveryId()||of.delivery===ordersCourierDeliveryId());}
function ordersOnTodaySet(on){const t=localToday();
  if(on){of.ksend=ORD_OT_SEND;of.kkz=ORD_OT_KZ;of.delFrom=t;of.delTo=t;of.createFrom='';of.createTo='';of.pickFrom='';of.pickTo='';
    if(!ordersMode)of.delivery=ordersCourierDeliveryId();}
  else{of.ksend='';of.kkz='';of.delFrom='';of.delTo='';if(!ordersMode)of.delivery='';of.createFrom=t;of.createTo=t;}
  ketSelected.clear();ketSelectAll=false;renderOrders(ordersMode);}
/* «СТАТУС ПРОВЕРКИ» И «СТАТУС КОНТРОЛЯ» В «ЗАКАЗАХ» JYLDAM (просьба владельца 08.12.2026: «с теми же функциями,
   как на фулфилменте», db/164). Поля orders.check_status_id / control_status_id, справочник тот же (extra_statuses).
   Пустое поле — «В работе»; ночью в 04:00 оба сбрасываются (контроль «Утверждено» у оплаченного заказа остаётся);
   смена статуса курьера возвращает контроль в «В работе»; правка сотрудника уходит в KET (orders_ket_push). */
function orderXStatusReady(){return (S.orders||[]).some(o=>o&&Object.prototype.hasOwnProperty.call(o,'check_status_id'));}
function orderXCell(kind,o){
  const label=EXTRA_STATUS_KINDS[kind],id=extraStatusEff(kind,o)||'';
  const s=extraStatusObj(id)||{};
  const badge=`<span class="status-badge" style="${extraStatusStyle(s)}">${id?esc(s.name||'—'):'— нет —'}</span>`;
  if(!(isStaff()&&canOrder('edit'))||(kind==='control'&&!controlStatusCan()))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell"${kind==='control'&&isStaff()?` title="${CONTROL_LOCK_HINT}"`:''}>${badge}</div></td>`;
  return `<td data-label="${label}" class="td-xstatus"><div class="status-cell olz" data-olz="x" data-oid="${o.id}" data-xkind="${kind}" onclick="event.stopPropagation()" title="${label}: изменить">${badge}</div></td>`;
}
/* «ИСТОРИЯ ЗВОНКА» В «ЗАКАЗАХ» JYLDAM (просьба владельца 08.12.2026: «как в фулфилменте»). Кнопка «Просмотр» в строке:
   все звонки клиенту заказа по журналу станции (tel_calls_for_order_all — по номеру клиента, без ограничения по дате
   заказа) с записями, прозвон за сегодня и боковая карточка заказа. Истории смены статусов у заказов Jyldam нет —
   показываем нынешний статус курьера и когда он поставлен. */
function orderCallHistCell(o){
  return `<td data-label="История звонка" class="td-chist" onclick="event.stopPropagation()">${o.phone?`<button type="button" class="btn sm ghost" data-ochist="${o.id}">Просмотр</button>`:'—'}</td>`;
}
async function ordersCallHistModal(o){
  if(!o)return;
  const sideRow=(k,v)=>`<div class="inb-chs-row"><span>${k}</span><b>${v}</b></div>`;
  const city=isCourierDelivery(o.delivery_id)?courierCityName(o.courier_city_id):(o.city_id?cityName(o.city_id):'');
  const sum=orderSum(o);
  const xs=id=>{const s=extraStatusObj(id);return s?`<span class="status-badge ro" style="${extraStatusStyle(s)}">${esc(s.name||'—')}</span>`:'<span class="muted">— нет —</span>';};
  showInfo('История звонков',`<div class="inb-ch-grid">
    <div class="inb-ch-main">
      <div class="inb-ch-top"><span>${o.phone?esc(phoneDisplay(o.phone)):'номера нет'}</span></div>
      <div class="ohist inb-ch" id="ordCH">${ohistRow('📞','Звонки','загружаем…')}</div>
    </div>
    <aside class="inb-ch-side">
      <h4>Заказ</h4>
      ${sideRow('ID заказа',o.code?`<span class="id-copy"><span class="idc-t">${esc(o.code)}</span>${copyBtn(o.code,'Скопировать ID заказа')}</span>`:'—')}
      ${sideRow('Трек-код',o.track?`<span class="id-copy"><span class="idc-t">${esc(o.track)}</span>${copyBtn(o.track,'Скопировать трек-код')}</span>`:'—')}
      ${sideRow('ФИО',esc(o.client||'—'))}
      ${sideRow('Адрес',esc(o.address||'—'))}
      ${sideRow('Цена',esc(Math.round(sum||0).toLocaleString('ru-RU')+' ₸')+(o.paid_by_sender?' <span class="muted" style="font-size:12px;font-weight:400">· оплачено отправителем</span>':''))}
      ${sideRow('Город',esc(city||'—'))}
      ${sideRow('Отправитель',esc(o.sender||'—'))}
      ${sideRow('Тип доставки',esc(o.delivery_id?deliveryName(o.delivery_id):'—'))}
      ${sideRow('Прозвон сегодня','<span id="ordCHToday">…</span>')}
      ${typeof inbCallCourierHtml==='function'?sideRow('Курьер',inbCallCourierHtml(o.courier_no)):''}
    </aside></div>`,{mid:true});
  const box=$('ordCH');
  let calls=null;
  let robot=[];
  try{const [c,rb]=await Promise.all([sb.rpc('tel_calls_for_order_all',{p_id:o.id}),robotCallsGet('orders',o.id)]);calls=c.error?null:(c.data||[]);robot=rb;}catch(e){}
  if(!box||!box.isConnected)return;      // окно успели закрыть
  const rows=[];
  const st=(calls!==null&&typeof inbCallTodayStats==='function')?inbCallTodayStats(o,calls):null;
  if(st){
    rows.push('<h4 class="inbc-h">Прозвон за сегодня</h4>');
    rows.push(st.total
      ?ohistRow('📊','Звонков клиенту',`<b>${st.total}</b> · дозвон ${st.ok}`,st.by.map(x=>`${esc(x.name)} — <b>${x.n}</b>`).join(' · '))
      :ohistRow('📊','Звонков клиенту','0','сегодня этому клиенту не звонили'));
  }
  rows.push(`<h4 class="inbc-h">Звонки клиенту${calls&&calls.length?' · '+calls.length:''}${robot.length?' · робот '+robot.length:''}</h4>`);
  rows.push(calls===null&&!robot.length?ohistRow('📞','Звонки','—','журнал звонков недоступен')
    :((calls||[]).length||robot.length?orderCallsRows({_calls:calls||[],_callsAsked:true,_robot:robot}):ohistRow('📞','Звонки','—','этому клиенту через станцию не звонили')));
  rows.push('<h4 class="inbc-h">Статусы сейчас</h4>');
  rows.push(ohistRow('🚚',EXTRA_STATUS_KINDS.courier,xs(o.courier_status_id),o.courier_status_id&&o.courier_status_at?'поставлен '+esc(extraStatusAtText(o.courier_status_at)):''));
  if(orderXStatusReady()){
    rows.push(ohistRow('🔎',EXTRA_STATUS_KINDS.check,xs(extraStatusEff('check',o))));
    rows.push(ohistRow('✅',EXTRA_STATUS_KINDS.control,xs(extraStatusEff('control',o))));
  }
  box.innerHTML=rows.join('');
  const td=$('ordCHToday');if(td)td.innerHTML=st?`<b>${st.total}</b>${st.total?` <span class="muted" style="font-weight:400">(дозвон ${st.ok})</span>`:''}`:'—';
}
function orderKetStatusReady(){return (S.orders||[]).some(o=>o&&Object.prototype.hasOwnProperty.call(o,'ket_send_status'));}
function orderPostStatusReady(){return (S.orders||[]).some(o=>o&&Object.prototype.hasOwnProperty.call(o,'post_status'));}
function orderPostStatusHtml(o){
  const t=o&&o.post_status?String(o.post_status).trim():'';
  if(!t)return '';
  const at=o.post_status_at&&typeof extraStatusAtText==='function'?extraStatusAtText(o.post_status_at):'';
  return `<span class="inb-ps${/возврат/i.test(t)?' ret':''}">${esc(t)}</span>${at?`<div class="xst-at">${esc(at)}</div>`:''}`;
}
function orderPostStatusCell(o){
  const h=orderPostStatusHtml(o);
  return `<td data-label="Статус почты" class="td-xstatus${h?'':' st-na'}">${h||'—'}</td>`;
}
function orderKetStatusText(o,kind){
  const v=o?(kind==='send'?o.ket_send_status:o.ket_status_kz):null;
  if(v==null||v==='')return '';
  const f=kind==='send'?(typeof ketSendLabel==='function'?ketSendLabel:null):(typeof ketKzLabel==='function'?ketKzLabel:null);
  return f?f(v):String(v);
}
/* СТАТУС ОТПРАВКИ И СТАТУС ПОСЫЛКИ ЗАКАЗА JYLDAM МЕНЯЮТСЯ В ЯЧЕЙКЕ (06.12.2026, жалоба администраторов логистики:
   «его надо через KET менять — долгий процесс»). Только у заказа, который синхронизация уже видела в KET
   (ket_send_status заполнен): правка уходит туда обратной передачей (триггер orders_ket_push) в течение минуты.
   Список ленивый, как у курьера (ordersCourierBind). */
/* С 07.12.2026 СТАТУСЫ СТАВЯТСЯ И ДО ОТПРАВКИ ЗАКАЗА В KET (жалоба администратора логистики: «пока заказы в KET не
   загрузятся, не могу поставить „отправлен", доставку, дату»). Проставленное заранее уходит в KET само, в момент
   когда заказ получает номер KET (триггер базы orders_ket_first_push, db/145). */
function orderKetCanEdit(o){return canOrder('edit')&&isStaff()&&!!o&&!(typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o));}
// Барахолка: «Статус отправки» ведём сами (в KET не уходит) — меняет тот, у кого правка заказов Барахолки
function orderBarSendCanEdit(o){return !!o&&typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o)&&isStaff()&&canOrder('edit',true);}
function orderInKet(o){return !!o&&String(o.ket_id||'').trim()!=='';}
function orderKetBadge(o,kind){
  const t=orderKetStatusText(o,kind);
  return t?`<span class="status-badge ro" style="background:transparent;border-color:var(--line)">${esc(t)}</span>`:'<span class="status-badge ro" style="background:transparent;border-color:var(--line);color:var(--muted)">— нет —</span>';
}
function orderKetStatusCell(o,kind){
  const t=orderKetStatusText(o,kind),label=kind==='send'?'Статус отправки':'Статус посылки';
  if(orderKetCanEdit(o)||(kind==='send'&&orderBarSendCanEdit(o)))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell okst-lz" data-okst="${o.id}" data-okk="${kind}" onclick="event.stopPropagation()" title="${label}: изменить (${isBaraholkaOrder(o)?'ведётся в CRM, в KET не уходит':orderInKet(o)?'уйдёт и в KET':'заказ ещё не в KET — статус уйдёт туда вместе с заказом'})">${orderKetBadge(o,kind)}</div></td>`;
  return `<td data-label="${label}" class="td-xstatus${t?'':' st-na'}">${t?orderKetBadge(o,kind):'—'}</td>`;
}
function orderKetOptions(kind,cur){
  const d=typeof ketDict==='function'?ketDict(kind==='send'?'send_status':'status_kz',cur):{};
  return (cur===''||cur==null?'<option value="">— нет —</option>':'')+Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}" ${String(cur)===c?'selected':''}>${esc(d[c])}</option>`).join('');
}
function ordersKetMake(c){
  if(!c||c.querySelector('select'))return c?c.querySelector('select'):null;
  const o=(S.orders||[]).find(x=>x.id===c.dataset.okst);if(!o)return null;
  const kind=c.dataset.okk==='send'?'send':'kz';
  const sel=document.createElement('select');sel.className='status-overlay';
  sel.innerHTML=orderKetOptions(kind,kind==='send'?o.ket_send_status:o.ket_status_kz);
  sel.onchange=()=>orderKetStatusSet(sel,o,kind);
  c.appendChild(sel);return sel;
}
async function orderKetStatusSet(sel,o,kind){
  const field=kind==='send'?'ket_send_status':'ket_status_kz',label=kind==='send'?'Статус отправки':'Статус посылки';
  const old=o[field]==null?'':String(o[field]),next=String(sel.value||'');
  if(next===old||next==='')return;
  const nm=c=>c===''?'—':(kind==='send'?ketSendLabel(c):ketKzLabel(c));
  sel.disabled=true;let r=null,err='';
  try{r=await sb.from('orders').update({[field]:next}).eq('id',o.id).select('id,ket_send_status,ket_status_kz');}
  catch(e){err=dbErrText(e);}
  sel.disabled=false;
  const row=r&&!r.error&&(r.data||[])[0];
  if(!row){toast(label+': не сохранено — '+(err||(r&&r.error?dbErrText(r.error):'нет прав или заказ удалён')),6000);sel.value=old;return;}
  Object.assign(o,row);
  const b=sel.parentElement.querySelector('.status-badge');if(b)b.outerHTML=orderKetBadge(o,kind);
  const _tr=sel.closest('tr');if(_tr){_tr.classList.toggle('order-row-paid',orderRowPaid(o));_tr.classList.toggle('order-row-ref',orderRowRef(o));}
  logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),changes:[{field,label,old:nm(old),new:nm(next)}]});
  toast(label+': '+nm(next)+(isBaraholkaOrder(o)?'':' · уйдёт и в KET'));
}
/* «ИЗМЕНИТЬ СТАТУС» ОТМЕЧЕННЫМ ЗАКАЗАМ (06.12.2026): статус отправки, статус посылки или статус курьера — одним
   запросом на двести заказов. Статусы KET ставятся только заказам, которые уже есть в KET; статус курьера из
   набора «ОПЛ Общие» у сотрудника без права не трогается (то же правило держит база). */
function ordersBulkStatusModal(){
  const rows=ketSelRows();
  if(!rows.length){toast('Сначала отметьте заказы галочками');return;}
  const inKet=rows.filter(o=>orderInKet(o)).length;
  const kinds=[];
  if(orderKetStatusReady())kinds.push(['kz','Статус посылки'],['send','Статус отправки']);
  if(orderCourierStatusReady())kinds.push(['courier','Статус курьера']);
  if(orderXStatusReady()){kinds.push(['check',EXTRA_STATUS_KINDS.check]);if(controlStatusCan())kinds.push(['control',EXTRA_STATUS_KINDS.control]);}
  if(!kinds.length){toast('Статусы ещё не загрузились — обновите страницу');return;}
  const opts=w=>(w==='courier'||w==='check'||w==='control')?extraStatusOptions(w,'','— выберите статус —'):('<option value="">— выберите статус —</option>'+orderKetOptions(w,'x').replace(/ selected/g,''));
  const ov=showModal('Изменить статус',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${rows.length}</b>, из них уже в KET: <b>${inKet}</b>.</p>
    <div class="field"><label>Какой статус меняем</label><select id="ordBsWhat">${kinds.map(k=>`<option value="${k[0]}">${k[1]}</option>`).join('')}</select></div>
    <div class="field"><label>Новый статус</label><select id="ordBsVal">${opts(kinds[0][0])}</select>
      <div class="hint" id="ordBsHint" style="margin:6px 0 0"></div></div>`,
    ()=>ordersBulkStatusApply(rows),{mid:true});
  const what=ov.querySelector('#ordBsWhat'),val=ov.querySelector('#ordBsVal'),hint=ov.querySelector('#ordBsHint');
  const paint=()=>{hint.textContent=(what.value==='check'||what.value==='control')?'Статус встанет всем отмеченным заказам; у заказов, которые уже в KET, он уйдёт и туда. Ночью в 04:00 статусы проверки и контроля возвращаются в «В работе» (контроль «Утверждено» у оплаченных заказов остаётся).':what.value==='courier'?'Статус встанет всем отмеченным заказам и уйдёт в KET. Заказы со статусом «ОПЛ…» меняет только администратор и администратор логистики.'
    :'Статус встанет всем отмеченным заказам. У заказов, которые уже в KET ('+inKet+'), он уйдёт туда в течение минуты; у остальных — вместе с заказом, когда его отправят в KET.';};
  what.onchange=()=>{val.innerHTML=opts(what.value);paint();};paint();
}
async function ordersBulkStatusApply(rows){
  const what=$('ordBsWhat').value,v=String($('ordBsVal').value||'');
  if(!v){toast('Выберите статус');return false;}
  const isX=what==='check'||what==='control';
  const isKet=what==='send'||what==='kz',field=what==='send'?'ket_send_status':what==='kz'?'ket_status_kz':isX?EXTRA_STATUS_FIELD[what]:'courier_status_id';
  const label=what==='send'?'Статус отправки':what==='kz'?'Статус посылки':isX?EXTRA_STATUS_KINDS[what]:'Статус курьера';
  const val=isX?extraStatusNorm(what,v):v;      // «В работе» хранится пустым
  const name=isKet?(what==='send'?ketSendLabel(v):ketKzLabel(v)):extraStatusName(v);
  const lockIds=(what==='courier'&&!courierStatusUnlockerOrders())?(S.extraStatuses||[]).filter(s=>s.kind==='courier'&&s.opl_common).map(s=>s.id):[];
  const ids=rows.filter(o=>isX?((o[field]||null)!==val):(String(o[field]==null?'':o[field])!==v)).map(o=>o.id);
  if(!ids.length){toast('У всех отмеченных заказов этот статус уже стоит');return false;}
  let done=0,fail='';const got=new Map();
  for(let i=0;i<ids.length;i+=200){
    let q=sb.from('orders').update({[field]:val}).in('id',ids.slice(i,i+200));
    if(lockIds.length)q=q.or('courier_status_id.is.null,courier_status_id.not.in.('+lockIds.join(',')+')');
    let r;
    try{r=await q.select('id,ket_send_status,ket_status_kz,courier_status_id,courier_status_at,courier_time,deliver_date'+(orderXStatusReady()?',check_status_id,control_status_id':''));}
    catch(e){fail=dbErrText(e);break;}
    if(r.error){fail=dbErrText(r.error);break;}
    (r.data||[]).forEach(x=>got.set(x.id,x));
    done+=(r.data||[]).length;
  }
  (S.orders||[]).forEach(o=>{const x=got.get(o.id);if(x)Object.assign(o,x);});
  if(done)logAction('status','orders',{entity_label:`Заказы: ${label.toLowerCase()} «${name}» — заказов ${done}`,meta:{count:done,what}});
  if(done){ketSelected.clear();ketSelectAll=false;}
  drawOrders();try{updateSelBtns();}catch(e){}
  if(fail){showInfo('Статус изменён не всем',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
  const skipped=ids.length-done;
  toast(done?`${label} «${name}»: ${done}`+(skipped>0?` · не изменено ${skipped} (${what==='courier'?'статус «ОПЛ…» меняет только администратор или администратор логистики, ':''}заказ удалён или нет прав)`:''):'Ни один заказ не изменён — '+(isKet?'отмеченных заказов ещё нет в KET':isX?'нет прав или заказ удалён':'нет прав или статус закрыт для изменения'),skipped>0||!done?7000:undefined);
  return true;
}
/* «МАССОВЫЕ ИЗМЕНЕНИЯ» (просьба администратора логистики Jyldam 07.12.2026): отмеченным заказам одним окном ставятся
   статус отправки, статус посылки, дата доставки, курьер и статус курьера — что выбрано, то и меняется, остальное
   не трогается. Одним запросом на двести заказов. Заказ не обязан быть в KET: проставленное заранее уйдёт туда
   вместе с заказом (db/145). Доставленные заказы (статус курьера «ОПЛ…») у сотрудника без права пропускаются —
   их статус курьера и дату держит база. */
async function ordersBulkEditModal(){
  const rows=ketSelRows();
  if(!rows.length){toast('Сначала отметьте заказы галочками');return;}
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  const cour=rows.filter(o=>o.delivery_id&&isCourierDelivery(o.delivery_id)).length;
  const inKet=rows.filter(o=>orderInKet(o)).length;
  const td=localToday(),tm=localDaysAgo(-1);
  const ketOpts=w=>'<option value="">— не менять —</option>'+orderKetOptions(w,'x').replace(/ selected/g,'');
  const keep='— не менять —';
  showModal('Массовые изменения',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${rows.length}</b>, из них курьерских: <b>${cour}</b>, уже в KET: <b>${inKet}</b>. Меняется только то, что вы выберете.</p>
    <div class="grid2">
      ${orderKetStatusReady()?`<div class="field"><label>Статус отправки</label><select id="obeSend">${ketOpts('send')}</select></div>
      <div class="field"><label>Статус посылки</label><select id="obeKz">${ketOpts('kz')}</select></div>`:''}
      <div class="field"><label>Назначить дату доставки</label><input type="date" id="obeDate" value="">
        <div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn sm ghost" data-obedate="${esc(td)}">Сегодня</button><button type="button" class="btn sm ghost" data-obedate="${esc(tm)}">Завтра</button><button type="button" class="btn sm ghost" data-obedate="">Не менять</button></div></div>
      ${(orderCourierNoReady()&&typeof inbCourierSelectOptions==='function')?`<div class="field"><label>Назначить курьера</label>${selSearchHtml('obeCno')}<select id="obeCno">${inbCourierSelectOptions('',keep)}</select></div>`:''}
      ${orderCourierStatusReady()?`<div class="field"><label>Статус курьера</label><select id="obeCst">${extraStatusOptions('courier','',keep)}</select></div>`:''}
    </div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0 10px"><input type="checkbox" id="obeCourOnly" ${(cour&&ordersMode!=='mail')?'checked':''}> только курьерским заказам</label>
    <div class="hint">У заказов, которые уже в KET, изменения уйдут туда в течение минуты. У остальных — сами, как только заказ отправят в KET. Статус посылки «На доставку» ставит статус курьера «УТОЧНИТЬ», если статус курьера не выбран здесь.</div>`,
    ()=>ordersBulkEditApply(rows),{mid:true});
  document.querySelectorAll('[data-obedate]').forEach(b=>b.onclick=()=>{const i=$('obeDate');if(i)i.value=b.dataset.obedate;});
}
async function ordersBulkEditApply(rows){
  const g=id=>{const e=$(id);return e?String(e.value||'').trim():'';};
  const patch={},parts=[];
  if(g('obeSend')){patch.ket_send_status=g('obeSend');parts.push('статус отправки «'+ketSendLabel(g('obeSend'))+'»');}
  if(g('obeKz')){patch.ket_status_kz=g('obeKz');parts.push('статус посылки «'+ketKzLabel(g('obeKz'))+'»');}
  const d=g('obeDate');
  if(d){if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){toast('Дата доставки указана неверно');return false;}patch.deliver_date=d;parts.push('дата доставки '+fmtDate(d));}
  if(g('obeCno')){patch.courier_no=g('obeCno');parts.push('курьер «'+orderCourierText(g('obeCno'))+'»');}
  if(g('obeCst')){patch.courier_status_id=g('obeCst');parts.push('статус курьера «'+extraStatusName(g('obeCst'))+'»');}
  if(!parts.length){toast('Выберите, что изменить');return false;}
  const courOnly=$('obeCourOnly')&&$('obeCourOnly').checked;
  // доставленный заказ: статус курьера и дату меняют только администратор и администратор логистики
  const guard=('deliver_date' in patch)||('courier_status_id' in patch);
  let pool=rows.filter(o=>!courOnly||(o.delivery_id&&isCourierDelivery(o.delivery_id)));
  // (12.12.2026) кого пропускаем — называем поимённо: раньше почтовые и заказы без типа доставки выпадали молча
  const skipType=rows.filter(o=>!pool.includes(o));
  const skipDone=guard?pool.filter(o=>(('deliver_date' in patch)?courierStatusLockedId(o.courier_status_id):courierStatusFrozen(o))):[];
  // у оплаченного заказа («ОПЛ…») дата доставки — день, когда его доставили: массово её не меняет никто (08.12.2026)
  const frozenOf=o=>('deliver_date' in patch)?courierStatusLockedId(o.courier_status_id):courierStatusFrozen(o);
  const frozen=guard?pool.filter(frozenOf).length:0;
  if(guard)pool=pool.filter(o=>!frozenOf(o));
  const ids=pool.map(o=>o.id);
  if(!ids.length){toast(frozen?(('deliver_date' in patch)?'Отмеченные заказы уже доставлены («ОПЛ…») — дата доставки у них массово не меняется':'Отмеченные заказы уже доставлены — их меняет только администратор или администратор логистики'):(courOnly?'Среди отмеченных нет курьерских заказов':'Нет заказов для изменения'),6000);return false;}
  let done=0,fail='';const got=new Map();
  for(let i=0;i<ids.length;i+=200){
    let r;
    try{r=await sb.from('orders').update(patch).in('id',ids.slice(i,i+200)).select('id,ket_send_status,ket_status_kz,deliver_date,courier_no,courier_status_id,courier_status_at,courier_time'+(orderXStatusReady()?',check_status_id,control_status_id':''));}
    catch(e){fail=dbErrText(e);break;}
    if(r.error){fail=dbErrText(r.error);break;}
    (r.data||[]).forEach(x=>got.set(x.id,x));
    done+=(r.data||[]).length;
  }
  (S.orders||[]).forEach(o=>{const x=got.get(o.id);if(x)Object.assign(o,x);});
  if(done)logAction('update','orders',{entity_label:`Массовые изменения: ${parts.join(', ')} — заказов ${done}`,meta:{count:done,patch}});
  // отметки снимаем: иначе следующее массовое действие захватило бы и эти заказы
  if(done){ketSelected.clear();ketSelectAll=false;}
  drawOrders();try{updateSelBtns();}catch(e){}
  // дату просили, а в ответе базы она другая (правило базы её не приняло) — тоже называем
  const dateOff=d?pool.filter(o=>{const x=got.get(o.id);return x&&String(x.deliver_date||'').slice(0,10)!==d;}):[];
  const noRow=pool.filter(o=>!got.has(o.id));
  if(!fail&&(skipType.length||skipDone.length||dateOff.length||noRow.length)){
    const codes=a=>a.slice(0,40).map(o=>esc(o.code||'—')).join(', ')+(a.length>40?' … и ещё '+(a.length-40):'');
    const blk=(t,a)=>a.length?`<div style="margin-top:10px"><b>${t}: ${a.length}</b><div style="font-size:12.5px;color:var(--muted);margin-top:3px;word-break:break-word">${codes(a)}</div></div>`:'';
    showInfo('Массовые изменения — изменено '+done+' из '+rows.length,
      `<div class="hint">${esc(parts.join(', '))}.</div>`
      +blk('Не курьерские — пропущены (стояла галочка «только курьерским заказам»)',skipType)
      +blk(('deliver_date' in patch)?'Доставлены («ОПЛ…») — дата доставки у них массово не меняется':'Доставлены («ОПЛ…») — меняет администратор или администратор логистики',skipDone)
      +blk('Дата не встала — база оставила другую',dateOff)
      +blk('Не изменены — нет прав или заказ удалён',noRow));
    return true;
  }
  if(fail){showInfo('Изменено не всем',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
  toast(done?`Изменено заказов: ${done} — ${parts.join(', ')}`+(frozen?` · пропущено доставленных: ${frozen}`:'')+(done<ids.length?` · не изменено ${ids.length-done} (нет прав или заказ удалён)`:''):'Ни один заказ не изменён',7000);
  return true;
}
/* ФИЛЬТРЫ «КАК В FULLFILMENT» (просьба владельца 07.12.2026: «всё, что делали со статусами и фильтрами по статусам
   в Fullfilment, — такие же фильтры, к примеру „ОПЛ Общие", сделай в Jyldam»). «Статус курьера», «Курьер»,
   «Статус отправки» и «Статус посылки» — кнопки с тем же окном, что в Fullfilment (inbPickPop, js/37): поиск,
   галочки, можно отметить несколько; у статуса курьера — наборы «ОПЛ Общие» и «Невыкуп курьера» одной кнопкой,
   у курьера — города слева и число заказов. Значения лежат в of.cstatus / cno / ksend / kkz ЧЕРЕЗ ЗАПЯТУЮ
   (пустая строка по-прежнему значит «фильтра нет» — сброс, запоминание и скрытие фильтра сотруднику работают
   как раньше). Отбор считается в памяти, поэтому числа в окне курьера — тоже из памяти. */
function ofPicked(f){return String(of[f]||'').split(',').map(x=>x.trim()).filter(Boolean);}
function ordersCstPicked(){
  const a=ofPicked('cstatus');
  if(!a.includes('-nobuy'))return a;       // прежнее значение одиночного списка — набор «Невыкуп курьера»
  const nb=extraStatusList('courier').filter(s=>s.nobuy).map(s=>s.id);
  return [...new Set(a.filter(x=>x!=='-nobuy').concat(nb))];
}
function ordersCstPresets(){return typeof inbCourierStPresets==='function'?inbCourierStPresets():[];}
function ordersCstPickLabel(){
  const ids=ordersCstPicked();
  if(!ids.length)return 'Статус курьера: все';
  const same=ordersCstPresets().find(g=>ids.length===g.ids.length&&g.ids.every(id=>ids.includes(id)));
  if(same)return 'Статус курьера: '+same.label+' ('+same.ids.length+')';
  const names=ids.map(id=>id==='-none'?'без статуса':((extraStatusObj(id)||{}).name||'')).filter(Boolean);
  return names.length===1?'Статус курьера: '+names[0]:'Статус курьера: '+ids.length+(names.length?' — '+names.join(', '):'');
}
function ordersCnoPickLabel(){
  const cp=ofPicked('cno');
  if(!cp.length)return 'Курьер: все';
  const names=cp.map(k=>k==='-'?'не назначен':orderCourierText(k));
  return cp.length===1?'Курьер: '+names[0]:'Курьеры: '+cp.length+' — '+names.join(', ');
}
function ordersKetPickLabel(kind){
  const t=kind==='send'?'Статус отправки':'Статус посылки',pk=ofPicked(kind==='send'?'ksend':'kkz');
  if(!pk.length)return t+': все';
  const d=typeof ketDict==='function'?ketDict(kind==='send'?'send_status':'status_kz'):{};
  const lab=c=>c==='-none'?'нет статуса':(typeof (kind==='send'?ketSendLabel:ketKzLabel)==='function'?((kind==='send'?ketSendLabel:ketKzLabel)(c)||d[c]||c):(d[c]||c));
  const names=pk.map(lab);
  return pk.length===1?t+': '+names[0]:t+': '+pk.length+' — '+names.join(', ');
}
// после выбора в окне: значение, подпись на кнопке, список
function ordersPickApply(field,btn,ids,label,full){
  of[field]=ids.join(',');
  if(btn&&document.body.contains(btn)){btn.textContent=label();btn.classList.toggle('on',ids.length>0);}
  if(full){drawOrdersResetFull();return;}     // панель рисуется заново вместе с подписями кнопок
  drawOrdersReset();
  // галочка «На доставке сегодня» горит, только пока стоят ровно её фильтры
  const ot=$('ofontoday');if(ot&&typeof ordersOnDeliveryToday==='function'){const on=ordersOnDeliveryToday();ot.checked=on;const lb=ot.closest('label');if(lb)lb.classList.toggle('on',on);}
}
function ordersCstPop(btn){
  if(typeof inbPickPop!=='function')return;
  const list=extraStatusList('courier').map(s=>({id:s.id,name:s.name||'—'}));
  list.push({id:'-none',name:'без статуса курьера',html:'<i>— без статуса курьера —</i>'});
  inbPickPop(btn,{list,picked:ordersCstPicked(),placeholder:'Поиск по статусам курьера…',presets:ordersCstPresets(),
    hint:'Отметьте один или несколько статусов — покажутся заказы с любым из них',
    apply:ids=>ordersPickApply('cstatus',btn,ids,ordersCstPickLabel)});
}
function ordersKetPop(btn,kind){
  if(typeof inbPickPop!=='function')return;
  const f=kind==='send'?'ksend':'kkz',pk=ofPicked(f);
  const d=typeof ketDict==='function'?ketDict(kind==='send'?'send_status':'status_kz'):{};
  const list=Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>({id:c,name:d[c]}));
  pk.forEach(c=>{if(c!=='-none'&&!list.some(x=>x.id===c))list.push({id:c,name:c});});   // статус, удалённый из наших списков, но стоящий в фильтре
  list.push({id:'-none',name:'нет статуса KET',html:'<i>— нет статуса KET —</i>'});
  inbPickPop(btn,{list,picked:pk,placeholder:kind==='send'?'Поиск по «Статусу отправки»…':'Поиск по «Статусу посылки»…',
    hint:'Названия — как в панели KET. Отметьте один или несколько',
    apply:ids=>ordersPickApply(f,btn,ids,()=>ordersKetPickLabel(kind))});
}
async function ordersCnoPop(btn){
  if(typeof inbPickPop!=='function')return;
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  const dir=typeof _inbCourierDir!=='undefined'?_inbCourierDir:[];
  const list=[...dir].sort((a,b)=>(Number(a.no)||0)-(Number(b.no)||0))
    .map(c=>({id:String(c.no),name:(c.name||('№ '+c.no))+' · № '+c.no+(c.city?' · '+c.city:''),group:c.city||'-',
      html:`${esc(c.name||('№ '+c.no))} · № ${esc(c.no)} <span class="inb-pp-city">· ${esc(c.city||'город не указан')}</span>`}));
  const cc={};list.forEach(x=>{cc[x.group]=(cc[x.group]||0)+1;});
  const top=['Астана','Алматы'],ord=k=>top.indexOf(k)<0?9:top.indexOf(k);
  const cities=Object.keys(cc).filter(k=>k!=='-').sort((a,b)=>ord(a)-ord(b)||a.localeCompare(b,'ru'));
  const groups=[{key:'',label:'Все города',count:list.length},...cities.map(k=>({key:k,label:k,count:cc[k]})),...(cc['-']?[{key:'-',label:'Город не указан',count:cc['-']}]:[])];
  const key=v=>typeof inbCourierKey==='function'?inbCourierKey(v):String(v||'').trim();
  const pk=ofPicked('cno').map(k=>k==='-'?k:key(k));
  pk.forEach(k=>{if(k!=='-'&&!list.some(x=>x.id===k))list.push({id:k,name:'№ '+k});});
  list.push({id:'-',name:'курьер не назначен',html:'<i>— курьер не назначен —</i>'});
  // число заказов у курьера — по списку с остальными фильтрами, но без самого фильтра «Курьер»
  const counts=()=>{const keep=of.cno;of.cno='';let rows=[];try{rows=filteredOrders();}finally{of.cno=keep;}
    const map={};rows.forEach(o=>{const n=String(o.courier_no||'').trim(),k=n?key(n):'-';map[k]=(map[k]||0)+1;});
    return Promise.resolve({map,filtered:true});};
  inbPickPop(btn,{list,groups,width:440,counts,countLabel:'Курьеров с заказами',picked:pk,placeholder:'Поиск по курьерам…',
    hint:'Отметьте одного или нескольких курьеров — над списком появится их касса',
    empty:'Курьеров нет — номер курьера задаётся в карточке сотрудника',
    apply:ids=>ordersPickApply('cno',btn,ids,ordersCnoPickLabel)});
}
function orderKetFilterOptions(kind){
  const d=typeof ketDict==='function'?ketDict(kind==='send'?'send_status':'status_kz',kind==='send'?of.ksend:of.kkz):{};
  const cur=kind==='send'?of.ksend:of.kkz;
  return `<option value="">${kind==='send'?'Статус отправки':'Статус посылки'}: все</option><option value="-none" ${cur==='-none'?'selected':''}>— нет статуса KET —</option>`
    +Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}" ${String(cur)===c?'selected':''}>${esc(d[c])}</option>`).join('');
}
function orderCourierNoReady(){return (S.orders||[]).some(o=>o&&Object.prototype.hasOwnProperty.call(o,'courier_no'));}
function orderCourierText(no){const n=String(no||'').trim();if(!n)return '';return typeof inbCourierLabel==='function'?inbCourierLabel(n):('№ '+n);}
function orderCourierBadge(no){const t=orderCourierText(no);
  return `<span class="status-badge" style="color:${t?'inherit':'var(--muted)'};background:transparent;border-color:var(--line)">${t?esc(t):'— не назначен —'}</span>`;}
function orderCourierNoCell(o){
  const edit=canOrder('edit')&&isStaff()&&typeof inbCourierSelectOptions==='function';
  // список в ячейке ЛЕНИВЫЙ: создаётся при наведении или касании (ordersCourierBind) — иначе на большой
  // странице в разметке лежали бы тысячи пунктов, как было в CPA
  return `<td data-label="Курьер" class="td-xstatus"><div class="status-cell${edit?' ocno-lz':''}" ${edit?`data-ocno="${o.id}" onclick="event.stopPropagation()" title="Курьер-доставщик: назначить"`:''}>${orderCourierBadge(o.courier_no)}</div></td>`;
}
function ordersCourierMake(c){
  if(!c||c.querySelector('select'))return c?c.querySelector('select'):null;
  const o=(S.orders||[]).find(x=>x.id===c.dataset.ocno);if(!o)return null;
  const sel=document.createElement('select');sel.className='status-overlay';
  sel.innerHTML=inbCourierSelectOptions(o.courier_no);
  sel.onchange=()=>orderCourierNoSet(sel,o);
  c.appendChild(sel);return sel;
}
function ordersCourierBind(el){
  ordersCourierDirEnsure();
  if(!el||el._cnoBound)return;el._cnoBound=true;
  const make=e=>{const t=e.target&&e.target.closest?e.target:null;if(!t)return;
    const c=t.closest('.ocno-lz');if(c)ordersCourierMake(c);
    const k=t.closest('.okst-lz');if(k)ordersKetMake(k);
    const z=t.closest('.olz');if(z)ordersLzMake(z);};
  el.addEventListener('pointerover',make,{passive:true});
  el.addEventListener('touchstart',make,{passive:true});
  el.addEventListener('click',e=>{const c=e.target.closest&&e.target.closest('.ocno-lz'),k=e.target.closest&&e.target.closest('.okst-lz'),z=e.target.closest&&e.target.closest('.olz');
    if((!c&&!k&&!z)||e.target.tagName==='SELECT'||e.target.tagName==='OPTION')return;
    const sel=c?ordersCourierMake(c):k?ordersKetMake(k):ordersLzMake(z);if(!sel)return;
    try{if(typeof sel.showPicker==='function')sel.showPicker();else sel.focus();}catch(_){try{sel.focus();}catch(__){}}});
}
// имена курьеров грузит общая с CPA функция (раз в пять минут); когда пришли — дописываем их в уже нарисованное
let _ordCnoAsked=0;
function ordersCourierDirEnsure(){
  if(typeof inbCourierDirLoad!=='function'||Date.now()-_ordCnoAsked<300000)return;
  _ordCnoAsked=Date.now();
  Promise.resolve(inbCourierDirLoad()).then(()=>{
    document.querySelectorAll('#orderTable .ocno-lz').forEach(c=>{
      const o=(S.orders||[]).find(x=>x.id===c.dataset.ocno);if(!o)return;
      const b=c.querySelector('.status-badge');if(b)b.outerHTML=orderCourierBadge(o.courier_no);
      const sl=c.querySelector('select');if(sl)sl.innerHTML=inbCourierSelectOptions(o.courier_no);});
    const f=$('ofcno');if(f)f.textContent=ordersCnoPickLabel();
  }).catch(()=>{});
}
function ordersCourierFilterOptions(){
  const cur=of.cno==='-'?'':of.cno;
  return `<option value="">Курьер: все</option><option value="-" ${of.cno==='-'?'selected':''}>— курьер не назначен —</option>`
    +(typeof inbCourierSelectOptions==='function'?inbCourierSelectOptions(cur,'').replace(/^<option value="">[^<]*<\/option>/,''):'');
}
async function orderCourierNoSet(sel,o){
  const key=v=>typeof inbCourierKey==='function'?inbCourierKey(v):String(v||'').trim();
  const old=String(o.courier_no||'').trim(),next=String(sel.value||'').trim();
  if(key(old)===key(next))return;
  sel.disabled=true;let r=null,err='';
  try{r=await sb.from('orders').update({courier_no:next||null}).eq('id',o.id).select('id,courier_no,courier_status_id,courier_status_at');}
  catch(e){err=dbErrText(e);}
  sel.disabled=false;
  const row=r&&!r.error&&(r.data||[])[0];
  if(!row){toast('Курьер: не сохранено — '+(err||(r&&r.error?dbErrText(r.error):'нет прав или заказ удалён')),6000);sel.value=old;return;}
  Object.assign(o,row);
  logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),
    changes:[{field:'courier_no',label:'Курьер',old:orderCourierText(old)||'—',new:orderCourierText(next)||'—'}]});
  toast(next?('Заказ назначен курьеру: '+orderCourierText(next)):'Курьер снят');
  drawOrders();       // статус курьера в строке сменила база («УТОЧНИТЬ») — перерисовываем таблицу
}
/* «НАЗНАЧИТЬ КУРЬЕРА» отмеченным заказам — одним запросом на двести заказов. По умолчанию только курьерским:
   доставщик возит курьерскую доставку, почтовый заказ в его кабинете был бы ошибкой. */
/* МАССОВАЯ СМЕНА ДАТЫ ДОСТАВКИ (просьба владельца 05.12.2026): «Действие» → «Изменить дату доставки» — отмеченным
   заказам, по умолчанию только курьерским (у почтовых даты доставки нет). Одним запросом на двести заказов.
   Заказ, отправленный в KET: новая дата уходит и туда — обратной передачей (триггер базы orders_ket_push,
   06.12.2026), как у Fullfilment; окно называет, сколько таких заказов. */
function ordersDeliveryDateModal(){
  const rows=ketSelRows();
  if(!rows.length){toast('Сначала отметьте заказы галочками');return;}
  const cour=rows.filter(o=>o.delivery_id&&isCourierDelivery(o.delivery_id)).length;
  const inKet=rows.filter(o=>String(o.ket_id||'').trim()&&['0','6'].includes(String(o.ket_send_status==null?'':o.ket_send_status))).length;
  const td=localToday(),tm=localDaysAgo(-1);
  showModal('Изменить дату доставки',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${rows.length}</b>, из них курьерских: <b>${cour}</b>.</p>
    <div class="field"><label>Новая дата доставки</label><input type="date" id="ordDelDate" value="${esc(tm)}"></div>
    <div style="display:flex;gap:8px;margin:-4px 0 10px"><button type="button" class="btn sm ghost" data-oddset="${esc(td)}">Сегодня</button><button type="button" class="btn sm ghost" data-oddset="${esc(tm)}">Завтра</button><button type="button" class="btn sm ghost" data-oddset="${esc(localDaysAgo(-2))}">Послезавтра</button></div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:10px">
      <input type="checkbox" id="ordDelCourOnly" checked> только курьерским заказам</label>
    ${inKet?`<div class="hint">Отмеченных заказов, которые сейчас в работе в KET: <b>${inKet}</b>. Новая дата уйдёт и в KET — в течение пары минут.</div>`:''}`,
    async()=>{
      const d=String($('ordDelDate').value||'').trim();
      if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){toast('Выберите дату');return false;}
      const courOnly=$('ordDelCourOnly').checked;
      // доставленный заказ (статус курьера из набора «ОПЛ Общие») двигает только администратор и администратор логистики
      // (08.12.2026) у оплаченного заказа дата доставки — день, когда его доставили: массово её не меняет никто
      const frozen=rows.filter(o=>courierStatusLockedId(o.courier_status_id)).length;
      const ids=rows.filter(o=>(!courOnly||(o.delivery_id&&isCourierDelivery(o.delivery_id)))&&!courierStatusLockedId(o.courier_status_id)&&String(o.deliver_date||'').slice(0,10)!==d).map(o=>o.id);
      if(!ids.length&&frozen){toast('Отмеченные заказы уже доставлены («ОПЛ…») — дата доставки у них равна дню доставки и массово не меняется',6000);return false;}
      if(!ids.length){toast(courOnly&&!cour?'Среди отмеченных нет курьерских заказов':'У отмеченных заказов эта дата уже стоит');return false;}
      let done=0,fail='';
      const got=new Set();
      for(let i=0;i<ids.length;i+=200){
        let r;
        try{r=await sb.from('orders').update({deliver_date:d}).in('id',ids.slice(i,i+200)).select('id');}
        catch(e){fail=dbErrText(e);break;}
        if(r.error){fail=dbErrText(r.error);break;}
        (r.data||[]).forEach(x=>got.add(x.id));
        done+=(r.data||[]).length;
      }
      (S.orders||[]).forEach(o=>{if(got.has(o.id))o.deliver_date=d;});
      if(done)logAction('update','orders',{entity_label:`Дата доставки ${fmtDate(d)} — заказов ${done}`,meta:{count:done,deliver_date:d}});
      if(done){ketSelected.clear();ketSelectAll=false;}
      drawOrders();try{updateSelBtns();}catch(e){}
      const skipT=courOnly?rows.filter(o=>!(o.delivery_id&&isCourierDelivery(o.delivery_id))).length:0;
      if(fail){showInfo('Дата изменена не всем',`<div class="hint">Изменено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`Дата доставки ${fmtDate(d)} — заказов: ${done}`+(skipT?` · не курьерских пропущено: ${skipT}`:'')+(frozen?` · пропущено доставленных («ОПЛ…»): ${frozen}`:'')+(done<ids.length?` · не изменено ${ids.length-done} (нет прав или заказ удалён)`:''):'Ни один заказ не изменён');
      return true;
    },{mid:true});
  document.querySelectorAll('[data-oddset]').forEach(b=>b.onclick=()=>{const i=$('ordDelDate');if(i)i.value=b.dataset.oddset;});
}
async function ordersAssignCourierModal(){
  const rows=ketSelRows();
  if(!rows.length){toast('Сначала отметьте заказы галочками');return;}
  if(typeof inbCourierSelectOptions!=='function'){toast('Список курьеров не загрузился — обновите страницу');return;}
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  const cour=rows.filter(o=>o.delivery_id&&isCourierDelivery(o.delivery_id)).length;
  showModal('Назначить курьера',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${rows.length}</b>, из них курьерских: <b>${cour}</b>.</p>
    <div class="field"><label>Курьер-доставщик</label><select id="ordCnoSel">${inbCourierSelectOptions('','— снять курьера —')}</select></div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:10px">
      <input type="checkbox" id="ordCnoCourOnly" checked> только курьерским заказам</label>
    <div class="hint">Заказ появится у курьера в приложении, в «Моих доставках», со статусом курьера «УТОЧНИТЬ». Прежний курьер у отмеченных заказов заменяется. В списке — курьеры-доставщики с номером курьера из «Сотрудников».</div>`,
    async()=>{
      const no=String($('ordCnoSel').value||'').trim();
      const courOnly=$('ordCnoCourOnly').checked;
      const ids=rows.filter(o=>!courOnly||(o.delivery_id&&isCourierDelivery(o.delivery_id))).map(o=>o.id);
      if(!ids.length){toast('Среди отмеченных нет курьерских заказов');return false;}
      if(!no&&!confirm('Снять курьера у отмеченных заказов ('+ids.length+')?'))return false;
      let done=0,fail='';
      const got=new Map();
      for(let i=0;i<ids.length;i+=200){
        let r;
        try{r=await sb.from('orders').update({courier_no:no||null}).in('id',ids.slice(i,i+200)).select('id,courier_no,courier_status_id,courier_status_at');}
        catch(e){fail=dbErrText(e);break;}
        if(r.error){fail=dbErrText(r.error);break;}
        (r.data||[]).forEach(x=>got.set(x.id,x));
        done+=(r.data||[]).length;
      }
      (S.orders||[]).forEach(o=>{const x=got.get(o.id);if(x)Object.assign(o,x);});
      if(done)logAction('update','orders',{entity_label:`Курьер «${no?orderCourierText(no):'снят'}» — заказов ${done}`,meta:{count:done,courier_no:no||null}});
      if(done){ketSelected.clear();ketSelectAll=false;}
      drawOrders();try{updateSelBtns();}catch(e){}
      if(fail){showInfo('Назначено не всем',`<div class="hint">Назначено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?(no?`Курьеру ${orderCourierText(no)} назначено заказов: ${done}`:`Курьер снят: ${done}`)+(done<ids.length?` · не изменено ${ids.length-done} (нет прав или заказ удалён)`:''):'Ни один заказ не изменён — нет прав или заказы удалены',6000);
      return true;
    },{mid:true});
}
// колонка orders.courier_status_id есть в загруженных заказах (или заказов в памяти ещё нет)
function orderCourierStatusReady(){
  const a=S.orders||[];
  return !a.length||a.some(o=>o&&Object.prototype.hasOwnProperty.call(o,'courier_status_id'));
}
function orderPickupStatusId(o,pkMap){
  if(!o||!o.pickup_id)return '';
  const p=pkMap?pkMap.get(o.pickup_id):(S.pickups||[]).find(x=>x.id===o.pickup_id);
  return p?(p.status_id||''):'';
}
function orderPickupStatusCell(o,pkMap){
  const label=ORDER_STATUS_COL_LABEL.pickup;
  if(!o.pickup_id)return `<td data-label="${label}" class="td-pstatus st-na" title="Заказ создан не из заявки на забор">—</td>`;
  const p=pkMap?pkMap.get(o.pickup_id):(S.pickups||[]).find(x=>x.id===o.pickup_id);
  if(!p)return `<td data-label="${label}" class="td-pstatus st-na" title="Заявка этого заказа не загружена — она старше списка заявок в памяти">—</td>`;
  const st=(p.status_id&&statusObj(p.status_id))||{};
  return `<td data-label="${label}" class="td-pstatus"><span class="status-badge ro" style="${orderStatusBadgeStyle(st)}" title="Статус заявки на забор. Меняется в заявке">${p.status_id?esc(st.name||'—'):'— нет —'}</span></td>`;
}
function ordersStatusCols(){return [''];}
// фильтр статуса один (of.status): выбранное НАЗВАНИЕ отбирает заказы с этим статусом из
// любого набора раздела — «Новый» ловит и курьерский «Новый», и почтовый
function ordersStatusFilterIds(){
  const out=[];
  ofPicked('status').forEach(id=>orderStatusFilterIds(id,ordersMode==='baraholka',ordersStatusFilterKind()).forEach(x=>{if(!out.includes(x))out.push(x);}));
  return out;
}
/* РАССЫЛКИ ПРИ НЕСКОЛЬКИХ СТАТУСАХ В ФИЛЬТРЕ. Кнопки рассылки ограничены статусом, чтобы их не перепутали
   (раздел 12). Статусов в фильтре теперь может быть несколько: если среди них есть статус со «своей» рассылкой,
   а отмечен не он один — клиентских рассылок в меню нет вовсе (в списке вперемешку заказы разных статусов). */
function ordersWaMixed(){
  if(typeof waBtnKeysForStatus!=='function')return false;
  const pk=ofPicked('status');
  return pk.length>1&&ordersStatusFilterIds().some(id=>waBtnKeysForStatus(id));
}
function ordersWaBtnOk(key){
  if(typeof waBtnAllowed!=='function')return true;
  if(ordersWaMixed())return typeof waBtnKind==='function'&&waBtnKind(key)!=='order';
  return waBtnAllowed(key,ordersWaStatusId());
}
// статус, по которому ограничиваются кнопки рассылки WhatsApp (раздел 12)
function ordersWaStatusId(){
  const act=ordersStatusFilterIds();
  if(typeof waBtnKeysForStatus!=='function')return act[0]||'';
  return act.find(id=>waBtnKeysForStatus(id))||'';
}
function orderStatusBadgeStyle(so){return `color:${so.color||'var(--muted)'};background:${so.color?(so.color+'1a'):'transparent'};border-color:${so.color||'var(--line)'}`;}
function orderStatusCells(o,cols,barGrid,pkMap){
  const own=orderStatusCellList(o,cols,barGrid);
  return ordersStatusColsAll().map(c=>c==='pickup'?orderPickupStatusCell(o,pkMap)
    :c==='cstatus'?orderCourierStCell(o)
    :c==='cno'?orderCourierNoCell(o)
    :c==='xcheck'?orderXCell('check',o):c==='xcontrol'?orderXCell('control',o):c==='chist'?orderCallHistCell(o):c==='kps'?kpsCell('orders',o)
    :c==='ksend'?orderKetStatusCell(o,'send'):c==='kkz'?orderKetStatusCell(o,'kz'):c==='kpost'?orderPostStatusCell(o)
    :(own[cols.indexOf(c)]||'')).join('');
}
/* ЛЕНИВЫЕ СПИСКИ СТАТУСОВ В ГРИДЕ «ЗАКАЗОВ» (16.12.2026, видео «СРМ подвисает» от руководителя отдела почты).
   В каждой строке было четыре списка — статус заказа, статус курьера (47 пунктов), проверки, контроля: на странице
   в 1 000 строк это около 70 тысяч элементов, и каждая смена фильтра строила их заново — страница вставала на
   несколько секунд. Теперь в ячейке только значок, а список создаётся при наведении, касании или нажатии
   (ordersLzMake; обработчики — ordersCourierBind), как в Fullfilment (inb-lz). */
function orderCourierStCell(o){
  const kind='courier',label=EXTRA_STATUS_KINDS[kind],id=o[EXTRA_STATUS_FIELD[kind]]||'';
  const s=extraStatusObj(id)||{};
  const badge=`<span class="status-badge" style="${extraStatusStyle(s)}">${id?esc(s.name||'—'):'— нет —'}</span>`;
  const at=extraStatusAtHtml(kind,o);
  if(!canOrder('edit'))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell">${badge}</div>${at}</td>`;
  if(courierStatusFrozen(o))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell" title="${COURIER_ST_LOCK_HINT}">${badge}</div>${at}</td>`;
  return `<td data-label="${label}" class="td-xstatus"><div class="status-cell olz" data-olz="x" data-oid="${o.id}" data-xkind="${kind}" onclick="event.stopPropagation()" title="${label}: изменить">${badge}</div>${at}</td>`;
}
function ordersLzMake(c){
  if(!c)return null;
  let sel=c.querySelector('select');if(sel)return sel;
  const o=(S.orders||[]).find(x=>x.id===c.dataset.oid);if(!o)return null;
  sel=document.createElement('select');sel.className='status-overlay';
  if(c.dataset.olz==='o'){
    sel.dataset.ostatus=o.id;
    sel.innerHTML=orderStatusOptions(c.dataset.oval||'',{bar:c.dataset.obar==='1',kind:c.dataset.okind||orderStatusKindOf(o)});
    sel.onchange=()=>ordersOStatusChange(sel);
  }else{
    const k=c.dataset.xkind;
    sel.dataset.ocstatus=o.id;sel.dataset.xkind=k;sel.title=(EXTRA_STATUS_KINDS[k]||'Статус')+': изменить';
    sel.innerHTML=extraStatusOptions(k,k==='courier'?(o[EXTRA_STATUS_FIELD[k]]||''):(extraStatusEff(k,o)||''));
    sel.onchange=()=>ordersXStatusChange(sel);
  }
  c.appendChild(sel);return sel;
}
// статус курьера, проверки, контроля (js/01-yadro.js, extraStatusSet)
async function ordersXStatusChange(sel){
  const o=S.orders.find(x=>x.id===sel.dataset.ocstatus);if(!o)return;
  const was=[o.control_status_id||null,String(o.deliver_date||'')];
  await extraStatusSet(sel,'orders',o,orderLabel(o));
  // смена статуса курьера: база возвращает контроль в «В работе», а у «ОПЛ…» ставит дату доставки = день доставки
  if(sel.dataset.xkind==='courier'&&((o.control_status_id||null)!==was[0]||String(o.deliver_date||'')!==was[1]))drawOrders();
}
async function ordersOStatusChange(sel){
  const o=S.orders.find(x=>x.id===sel.dataset.ostatus);if(!o)return;
  const oldS=o.status_id;
  const u=await dbUpdate('orders',o.id,{status_id:sel.value||null});
  if(u){o.status_id=u.status_id;
    logAction('status','orders',{entity_id:o.id,entity_label:orderLabel(o),changes:[{field:'status_id',label:'Статус',old:logFieldValue('status_id',oldS),new:logFieldValue('status_id',o.status_id)}]});
    const so=orderStatusObj(o.status_id)||{};
    const b=sel.parentElement&&sel.parentElement.querySelector('.status-badge');
    if(b){b.textContent=o.status_id?(so.name||'—'):'— нет —';b.style.color=so.color||'var(--muted)';b.style.background=so.color?(so.color+'1a'):'transparent';b.style.borderColor=so.color||'var(--line)';}
    if(sel.parentElement)sel.parentElement.dataset.oval=o.status_id||'';
    toast('Статус обновлён');}
  else sel.value=oldS||'';
}
function orderStatusCellList(o,cols,barGrid){
  const so=orderStatusObj(o.status_id)||{};
  const ok=barGrid?'post':orderStatusKindOf(o);
  // «своя» колонка статуса: по типу доставки заказа, а у заказа без типа — по набору статуса
  const home=cols.length>1?(ok||statusKind(so)||cols[0]):cols[0];
  return cols.map(c=>{
    const label=ordersStatusColLabel(c);
    if(cols.length>1&&ok&&c!==ok)return `<td data-label="${label}" class="td-ostatus st-na">—</td>`;
    const mine=c===home&&!!o.status_id;
    const st=mine?so:{};
    // список статусов создаётся при наведении или касании (ordersLzMake) — не строим 1 000 списков на страницу (16.12.2026)
    return `<td data-label="${label}" class="td-ostatus"><div class="status-cell olz" data-olz="o" data-oid="${o.id}" data-oval="${esc(mine?o.status_id:'')}" data-obar="${barGrid?1:''}" data-okind="${esc(c||orderStatusKindOf(o)||'')}" onclick="event.stopPropagation()">
        <span class="status-badge" style="${orderStatusBadgeStyle(st)}">${mine?esc(so.name||'—'):'— нет —'}</span>
      </div></td>`;
  });
}
/* СТАТУСЫ В КАРТОЧКЕ ЗАКАЗА (просьба владельца 01.12.2026: «все эти статусы в гриде выведи в
   карточке заказа внизу»). Те же, что колонками в гриде: «Статус заказа JYLDAM» и «Статус
   заборщика» (статус заявки на забор). Блок только показывает: статус заказа меняется
   полем «Статус заказа JYLDAM» выше, статус заборщика — в заявке. В Барахолке заявок
   нет — там одна строка. */
function orderCardStatusesInner(d,statusId,deliveryId,bar){
  // Строк две: статус заказа (один, из набора по типу доставки) и статус заборщика.
  // Отдельной строки «Статус почты» нет с вечера 01.12.2026 — см. ORDER_STATUS_COL_LABEL.
  const row=(label,html)=>`<div class="ocst-row"><span class="ocst-k">${label}</span><span class="ocst-v">${html}</span></div>`;
  const own=statusId?orderStatusBadge(statusId):'<span class="ocst-na">— нет —</span>';
  if(bar)return row('Статус заказа',own);
  let pk='<span class="ocst-na" title="Заказ создан не из заявки на забор">—</span>';
  if(d&&d.pickup_id){
    const p=(S.pickups||[]).find(x=>x.id===d.pickup_id);
    pk=!p?'<span class="ocst-na" title="Заявка этого заказа не загружена — она старше списка заявок в памяти">—</span>'
      :(p.status_id?statusBadge(p.status_id):'<span class="ocst-na">— нет —</span>');
  }
  const cs=d&&d.courier_status_id?extraStatusObj(d.courier_status_id):null;
  const csHtml=cs?`<span class="status-badge ro" style="${extraStatusStyle(cs)}">${esc(cs.name||'—')}</span>`:'<span class="ocst-na">— нет —</span>';
  // курьер-доставщик (orders.courier_no): только показ — назначают в гриде или через «Действие»
  const cnoHtml=orderCourierNoReady()?row('Курьер',d&&d.courier_no?esc(orderCourierText(d.courier_no)):'<span class="ocst-na">— не назначен —</span>'):'';
  // статусы KET (только показ): заказ ушёл в KET под нашим аккаунтом, статусы приходят оттуда
  const ketRow=k=>{const t=orderKetStatusText(d,k);return t?esc(t):'<span class="ocst-na">— нет —</span>';};
  const ketHtml=(orderKetStatusReady()&&d&&String(d.ket_id||'').trim())?row('Статус отправки (KET)',ketRow('send'))+row('Статус посылки (KET)',ketRow('kz'))+(d.post_status?row('Статус почты (KET)',orderPostStatusHtml(d)):''):'';
  // статус проверки и статус контроля (08.12.2026): только показ — меняются в гриде
  const xRow=k=>{const s=extraStatusObj(extraStatusEff(k,d));return s?`<span class="status-badge ro" style="${extraStatusStyle(s)}">${esc(s.name||'—')}</span>`:'<span class="ocst-na">— нет —</span>';};
  const xHtml=orderXStatusReady()?row(EXTRA_STATUS_KINDS.check,xRow('check'))+row(EXTRA_STATUS_KINDS.control,xRow('control')):'';
  return row(ORDER_STATUS_COL_LABEL[''],own)+row(ORDER_STATUS_COL_LABEL.pickup,pk)+ketHtml+row(EXTRA_STATUS_KINDS.courier,csHtml)+xHtml+cnoHtml;
}
function orderCardStatusesHtml(d,bar){
  if(!d||!d.id)return '';
  return `<div class="field full" id="o_statuses_field"><label>Статусы</label><div class="ocst" id="o_statuses">${orderCardStatusesInner(d,d.status_id,d.delivery_id,bar)}</div></div>`;
}
function genOrderCode(){
  const ex=new Set(S.orders.map(o=>o.code));let c;
  do{c=String(Math.floor(1000000+Math.random()*9000000));}while(ex.has(c));
  return c;
}
// сколько заказов уже создано по этой заявке
function ordersCountForPickup(pickupId){return S.orders.filter(o=>o.pickup_id===pickupId).length;}
// Создаёт недостающие заказы-заготовки по заявке, подтягивая данные магазина-партнёра
const _creatingOrders={}; // защита от параллельного создания заказов по одной заявке
// «Физ лицо Астана» / «Физ лицо Алматы» — это не магазины, а конкретные клиенты (у каждого свой,
// всегда один и тот же адрес). Проверка по названию, без учёта регистра и лишних пробелов.
// строго «тариф явно поставлен в 0» — не путать с «тариф вообще не заполнен» (null/пусто).
// Важно: +null===0 в JS истинно, поэтому нельзя было просто сравнивать +v===0 напрямую — это
// ловило заодно и всех партнёров с незаполненным тарифом (а таких большинство), а не только тех,
// у кого реально стоит 0. Именно это раньше приводило к тому, что «Оплачено отправителем»
// проставлялось почти всем заказам подряд.
function isExplicitZero(v){return v!=null&&v!==''&&+v===0;}
// «Физ лицо Астана» / «Физ лицо Алматы» — проверка по самому названию (строкой), не только по
// объекту партнёра — пригодится там, где имя вводится текстом (например, в заявке на забор),
// не обязательно выбрано из справочника партнёров
/* ═══════════ «ГОТОВ К ОТПРАВКЕ»: склад принял и вес проставлен ═══════════
   Просьба владельца 07.11.2026: «нажал — и выйдут только они, и я смело в KET скину
   и бланки кидать». Беда была в том, что из-за пары недоделанных заказов нельзя было
   отправить пачку целиком, а пока ждёшь — партнёры грузят новые.

   «Исключить партнёров» эту задачу не решает, и владелец объяснил почему: партнёр
   отгружает и днём, и вечером — исключив его, потеряешь и утренние, уже готовые заказы.
   Значит отбирать надо по ГОТОВНОСТИ заказа, а не по тому, чей он.

   УСЛОВИЯ РОВНО ДВА, те самые, что он назвал: склад отметил приёмку и есть вес.
   Ни трека, ни типа доставки сюда НЕ добавлено намеренно: скрытое третье условие молча
   убрало бы из списка заказы, которые человек ждёт увидеть. Курьерские отсеиваются и
   так — их не взвешивают (раздел 6b), и веса у них не бывает. */
function isOrderReadyForKet(o){
  if(!o||!o.sorted_at)return false;
  const w=parseFloat(o.weight);
  return !isNaN(w)&&w>0;
}

function isFizlicoName(name){
  const n=(name||'').trim().toLowerCase().replace(/["«»‘’'']/g,'').replace(/\s+/g,' ').trim();
  return n==='физ лицо астана'||n==='физ лицо алматы';
}
function isFizlicoPartner(partner){
  return isFizlicoName(partner&&partner.name);
}
// Строки будущих заказов по заявке. Вынесено отдельно: их собирают и автосоздание по
// плановому количеству, и ручное добавление «ещё N штук», и создание из фото.
function buildPickupOrderRows(p,count){
  const pickupId=p.id;
  // ищем партнёра по имени из заявки, чтобы подтянуть его данные
  // Заявка от партнёра по QR уже знает своего партнёра точно; у заявки, заведённой
  // сотрудником, partner_id не ставится (это признак QR) — там ищем по названию.
  const partner=(p.partner_id&&(S.partners||[]).find(x=>x.id===p.partner_id))||findPartnerByNameLoose(p.name);
  // тип доставки по умолчанию — курьерский, если есть такой тип
  const courierDelivery=S.delivery.find(x=>/курьер/i.test(x.name));
  const baseStatus=defaultOrderStatusId();
  // по умолчанию всем автосозданным заказам сразу проставляем размер S (самый частый случай) и
  // сумму по тарифу партнёра — курьеру останется вручную поменять только исключения (M/L), а не
  // выбирать размер для каждого заказа с нуля
  const defaultSizes=packageSizesFor(partner);
  /* ЗАЯВКА БАРАХОЛКИ — ЗАКАЗЫ СРАЗУ ПОЧТОВЫЕ (просьба владельца 04.12.2026). Барахолка вся почтовая,
     а в её карточке заказа тип доставки скрыт: заказ, созданный курьерским, поменять было нечем, и цена
     у него стояла курьерская. Партнёр Барахолки — по галочке в карточке партнёра (как calc_group ниже). */
  const barPartner=!!(partner&&partner.is_baraholka&&typeof baraholkaReady==='function'&&baraholkaReady());
  const mailDelivery=barPartner?S.delivery.find(x=>/почт/i.test(x.name)):null;
  const rowDelivery=mailDelivery||courierDelivery;
  const defaultCost=mailDelivery?defaultSizes.S.mail:(courierDelivery?defaultSizes.S.courier:defaultSizes.S.mail);
  // «Оплачено отправителем» в карточке партнёра (partners.sender_pays): заказ сразу с отметкой,
  // получателю 0, цена доставки — долгом партнёра (см. partnerSenderPays в js/01)
  const spay=partnerSenderPays(partner);
  const zeroCour=!!(partner&&isExplicitZero(mailDelivery?partner.tariff_post:partner.tariff_courier));   // у Барахолки — почтовый тариф
  const rows=[];
  for(let i=0;i<count;i++){
    rows.push({
      code:genOrderCode(),
      pickup_id:pickupId,
      partner_id:partner?partner.id:null,
      sender:partner?partner.name:(p.name||''),
      pickup_date:p.pickup_date||null,
      phone:'', // телефон клиента-получателя заполняется вручную, не телефон магазина
      // для «Физ лицо Астана» / «Физ лицо Алматы» — это не магазины, а конкретные клиенты.
      // В самой заявке для них два разных адреса: «Адрес» (откуда забрали — идёт в
      // fizlico_pickup_address) и «Адрес доставки» (куда везём — идёт в обычный address).
      // Для обычных партнёров всё как раньше — адрес доставки клиента заполняется вручную.
      address:isFizlicoName(p.name)?(p.delivery_address||''):'',
      fizlico_pickup_address:isFizlicoName(p.name)?(p.address||(partner&&partner.address)||''):null,
      client:'',weight:null,qty:1,
      delivery_id:rowDelivery?rowDelivery.id:null,
      courier_city_id:null,
      /* ГОРОД ЗАБОРА — ИЗ ЗАЯВКИ, И ТОЛЬКО ПОТОМ ИЗ КАРТОЧКИ ПАРТНЁРА (20.10.2026).
         Было наоборот — партнёр главнее, — и это уводило посылки на чужой склад. Живой
         случай: заявка алматинская (алматинский курьер её и забрал — список курьеров в
         заявке фильтруется по её городу), а у партнёра в карточке стояла Астана, и все
         заказы по этой заявке попадали в «Сортировку» АСТАНЫ. Кладовщик Астаны искал
         посылки, которых у него физически нет, а алматинский их не видел вовсе.

         `pickup_city_id` означает «где посылку ЗАБРАЛИ», и ближе всех к правде именно
         заявка: по её городу выбран курьер, который поехал и забрал. Карточка партнёра
         остаётся запасным вариантом — для заявок без города и для кабинета партнёра
         (js/08), где заявки как таковой нет вовсе.

         Правка действует только на НОВЫЕ заказы: у созданных город записан в самом
         заказе. Разбор уже созданных — `db/41`, и он меняет не только склад: по этому
         же полю Калькуляция берёт городские ставки, а «Межгород» — маршрут. */
      pickup_city_id:(p.city_id||null)||(partner?partner.city_id||null:null),
      status_id:baseStatus,
      sales_id:partner?partner.sales_id:(p.sales_id||null),
      processor_id:partner?partner.processor_id:(p.processor_id||null),
      size:'S', // по умолчанию — сотрудник/курьер меняет вручную, только если посылка реально M или L
      cost:spay?0:defaultCost, order_sum:spay?0:defaultCost,
      // эти заказы всегда курьерские (курьер забирает у партнёра) — если у партнёра именно
      // курьерский тариф стоит ровно 0, он оплачивает эту доставку сам отдельно, не через сумму
      // заказа — сразу помечаем «Оплачено отправителем». Почтовый тариф тут ни при чём — заказ
      // не почтовый. order_sum_orig подтягиваем из карточки партнёра (условная сумма при прямой
      // оплате) — иначе Калькуляции неоткуда взять «условную выручку» по этим заказам.
      paid_by_sender:zeroCour||spay,
      order_sum_orig:(zeroCour&&partner.direct_pay_amount!=null)?partner.direct_pay_amount:((spay&&defaultCost>0)?defaultCost:null),
      ...(spay?{sender_pay_via:'partner_self'}:{}),
      index:'',track:'',pay_date:null,post_ip_id:null,order_courier_id:null,
      // Раздел калькуляции запоминаем в момент создания, а не смотрим на партнёра
      // каждый раз: партнёра могут перевести в Барахолку и обратно, и тогда прибыль
      // за прошлые месяцы пересчиталась бы задним числом молча.
      ...(typeof baraholkaReady==='function'&&baraholkaReady()
        ? {calc_group:(partner&&partner.is_baraholka)?'baraholka':null} : {})
    });
  }
  return rows;
}
// Вставка готовых строк. Supabase/PostgREST спокойно принимает несколько тысяч строк за раз,
// но на всякий случай (лимиты размера запроса, таймауты на слабом интернете) режем на пачки
// по 200 штук — для 500 заказов это всего 3 запроса вместо пятисот.
/* ПАЧКА, ОТКЛОНЁННАЯ ИЗ-ЗА ОДНОЙ СТРОКИ, ПЕРЕЗАЛИВАЕТСЯ ПОШТУЧНО (21.10.2026).

   С запретом дубля трека в базе (`db/42`) это перестало быть редкостью: одна строка с
   повтором отклоняла ВЕСЬ `insert` на 200 заказов, а `break` бросал и остаток файла. То
   есть из-за одного трека реестр на 500 строк мог не загрузиться почти целиком.

   Поэтому на ошибке пачки заходим по одной строке: плохие отсеются поимённо, хорошие
   запишутся. Двести запросов — цена, которую платим только когда что-то не так; в обычном
   проходе остаётся один запрос на пачку. Загрузка реестра сама покажет, какие строки
   отклонила база (`impResultModal`), поэтому молчать здесь можно — но не про общий сбой. */
async function insertOrderRows(rows){
  // кто завёл — и у реестровых заказов тоже: по этому полю фильтруется грид Барахолки
  if(typeof stampCreatedBy==='function')rows.forEach(r=>stampCreatedBy(r));
  const made=[];
  const CHUNK=200;
  let hardFail='';
  for(let i=0;i<rows.length;i+=CHUNK){
    const chunk=rows.slice(i,i+CHUNK);
    const {data:inserted,error}=await sb.from('orders').insert(chunk).select();
    if(!error){
      if(inserted){inserted.forEach(u=>rowPut(S.orders,u));made.push(...inserted);}
      continue;
    }
    console.error('bulk insert orders',error);
    // Пачку отклонили целиком — пробуем по одной, чтобы не потерять остальные строки.
    let rejected=0;
    for(const row of chunk){
      const {data:one,error:e1}=await sb.from('orders').insert(row).select();
      if(e1){rejected++;console.error('insert order',e1);hardFail=hardFail||(dbErrText?dbErrText(e1):(e1.message||''));continue;}
      if(one&&one[0]){rowPut(S.orders,one[0]);made.push(one[0]);}
    }
    if(rejected)toast(`База отклонила строк: ${rejected} — остальные созданы`,6000);
  }
  // Про саму причину говорим один раз и текстом базы: «дубль трека» там уже по-русски.
  if(hardFail)toast(hardFail,8000);
  return made;
}
// Сколько заказов по этой заявке РЕАЛЬНО есть — считаем прямо из базы, а не из памяти
// вкладки: по той же заявке заказы могли создавать в другой вкладке или другим сотрудником.
// Заодно синхронизируем локальный кэш этими строками, чтобы список в интерфейсе не отставал.
async function freshOrdersCount(pickupId){
  const freshRows=await dbListWhere('orders','pickup_id',pickupId);
  if(!freshRows)return ordersCountForPickup(pickupId); // запрос не удался — считаем по памяти
  freshRows.forEach(r=>{const i=S.orders.findIndex(x=>x.id===r.id);if(i>=0)S.orders[i]=r;else S.orders.unshift(r);});
  return freshRows.length;
}
// АВТОСОЗДАНИЕ по плановому количеству из заявки: доводим число заказов до p.orders.
// Вызывается при открытии заявки и после правки количества.
async function createOrdersFromPickup(pickupId,opts){
  opts=opts||{};
  const p=S.pickups.find(x=>x.id===pickupId);if(!p)return;
  // если по этой заявке уже идёт создание — не запускаем второй раз (защита от двойного клика/гонки в этой же вкладке)
  if(_creatingOrders[pickupId]){if(!opts.silent)toast('Заказы уже создаются…');return;}
  const want=Math.max(0,parseInt(p.orders||'0',10)||0);
  if(!want){if(!opts.silent)toast('Укажите количество заказов');return;}
  _creatingOrders[pickupId]=true;
  try{
    const have=await freshOrdersCount(pickupId);
    const need=want-have;
    if(need<=0){if(!opts.silent)toast(have?`Уже создано ${have} заказ(ов) по заявке`:'Нечего создавать');return;}
    const created=(await insertOrderRows(buildPickupOrderRows(p,need))).length;
    if(created&&!opts.silent)toast(`Создано заказов: ${created}`);
    return created;
  }finally{
    delete _creatingOrders[pickupId]; // снимаем блокировку в любом случае
  }
}
// ДОБАВИТЬ ещё N заказов к заявке.
//
// Считаем от ФАКТА, а не от планового числа в заявке. Раньше кнопка «Создать ещё заказ»
// просто увеличивала план на единицу, а создание сравнивало план с фактом и делало разницу.
// Стоило факту обогнать план — а это обычное дело, когда партнёр досыпает заказы и число в
// заявке правят задним числом, — и кнопка молча не делала НИЧЕГО, столько раз подряд, на
// сколько план отстал. Проверено: при плане 2 и пяти заказах первые три нажатия уходили
// впустую, без единого сообщения.
//
// Плановое число после добавления подтягиваем до факта, чтобы «Создано N из M» сходилось.
async function addOrdersToPickup(pickupId,count){
  const p=S.pickups.find(x=>x.id===pickupId);if(!p)return [];
  count=Math.max(0,parseInt(count,10)||0);
  if(!count)return [];
  if(_creatingOrders[pickupId]){toast('Заказы уже создаются…');return [];}
  _creatingOrders[pickupId]=true;
  try{
    const have=await freshOrdersCount(pickupId);
    const made=await insertOrderRows(buildPickupOrderRows(p,count));
    if(made.length){
      const u=await dbUpdate('pickups',pickupId,{orders:have+made.length});
      if(u)Object.assign(p,u);
    }
    return made;
  }finally{
    delete _creatingOrders[pickupId];
  }
}
// Окошко «сколько заказов добавить». Вводится ДОБАВКА, а не общее число: складывать в уме
// с тем, что уже создано, больше не нужно — на этом и спотыкались.
function askAddOrdersCount(onOk){
  const ov=showModal('Сколько заказов добавить?',`
    <div class="field">
      <label>Количество</label>
      <input id="pom_add_count" type="text" inputmode="numeric" value="1"
             style="font-size:26px;padding:14px;text-align:center;font-weight:700">
      <span class="hint">Добавится к тем, что уже созданы. Общее число считать не нужно.</span>
    </div>`,async()=>{
      const el=ov.querySelector('#pom_add_count');
      const n=parseInt(String(el.value||'').replace(/\D/g,''),10)||0;
      if(n<1){toast('Укажите количество — хотя бы 1');return false;}
      if(n>100&&!confirm(`Создать сразу ${n} заказов?`))return false;
      await onOk(n);
    },{mid:true});
  const sv=ov.querySelector('[data-save]');if(sv)sv.textContent='Создать';
  const el=ov.querySelector('#pom_add_count');
  if(el){el.oninput=()=>{const c=el.value.replace(/\D/g,'').slice(0,4);if(c!==el.value)el.value=c;};
         setTimeout(()=>{el.focus();el.select();},60);}
  return ov;
}

// Окно: список заказов, созданных по заявке, с возможностью прикрепить фото к каждому
async function pickupOrdersModal(pickupId){
  const p=S.pickups.find(x=>x.id===pickupId);if(!p)return;
  const canEditPhoto=can('orders','edit')||isCourier()||(typeof barManagerOwnPickup==='function'&&barManagerOwnPickup(p));
  // ЗАЯВКА БАРАХОЛКИ (09.12.2026): заказы создаются сканированием штрих-кода посылок, а не болванками
  // по плановому числу — пустых заказов при открытии не создаём (js/53, barPickupScanModal)
  const isBarP=typeof barPickupIsBar==='function'&&barPickupIsBar(p);
  // АВТОСОЗДАНИЕ: при открытии формируем недостающие заказы по количеству из заявки
  const want=parseInt(p.orders||'0',10)||0;
  const have=ordersCountForPickup(pickupId);
  if(want>have&&!isBarP){await createOrdersFromPickup(pickupId,{silent:true});}
  // при большом числе заказов (сотни) рисовать все карточки сразу — тяжело и тормозит прокрутку,
  // особенно на телефоне у курьера. Показываем порциями, следующая подгружается сама при подходе
  // к концу списка — курьер просто листает как обычно, без лишних кнопок «показать ещё».
  const POM_BATCH=40;
  let pomVisible=POM_BATCH;
  let pomOnlyNoPhoto=false; // фильтр «показать только заказы без фото» — помогает найти те, что не попали при пакетной загрузке
  const renderBody=()=>{
    const fullList=S.orders.filter(o=>o.pickup_id===pickupId);
    const noPhotoCount=fullList.filter(orderNeedsPhoto).length;
    const list=pomOnlyNoPhoto?fullList.filter(orderNeedsPhoto):fullList;
    const wantNow=parseInt(p.orders||'0',10)||0;
    const shown=Math.min(pomVisible,list.length);
    const head=`<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px;flex-wrap:wrap">
      <div style="color:var(--muted);font-size:14px">Создано <b>${fullList.length}</b>${wantNow?` из ${wantNow}`:''} заказ(ов) по магазину «${esc(p.name)}»${pomOnlyNoPhoto?` · без фото: ${shown}`:(list.length>shown?` · показано ${shown}`:'')}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${noPhotoCount?`<button type="button" class="btn sm ${pomOnlyNoPhoto?'':'ghost'}" id="pom_toggle_nophoto">${pomOnlyNoPhoto?'✕ Показать все':`🔍 Без фото (${noPhotoCount})`}</button>`:''}
        ${isBarP&&canEditPhoto?`<button type="button" class="btn sm primary" id="pom_bar_scan">📷 Сканировать посылки</button>`:''}
        ${canEditPhoto&&!isBarP?`<label class="btn sm ghost" style="cursor:pointer">📷 Загрузить фото пачкой<input type="file" accept="image/*" multiple id="pom_bulk_photo" style="display:none"></label>`:''}
        ${canEditPhoto&&!isBarP?`<label class="btn sm ghost" style="cursor:pointer" title="Сколько снимков — столько заказов">🖼️ Заказы из фото<input type="file" accept="image/*" multiple id="pom_photo_orders" style="display:none"></label>`:''}
        ${isBarP?'':`<button class="btn sm primary" id="pom_create">＋ Добавить заказы</button>`}
        <button type="button" class="btn sm primary" id="pom_save_top">💾 Сохранить</button>
      </div>
    </div>
    ${fullList.some(orderFromChat)?`<div class="pom-chatnote" style="margin:10px 0 0">В заявке есть заказы <b>из чата</b> (${fullList.filter(orderFromChat).length}). На их пакетах написан ID — такие посылки <b>фотографировать не нужно</b>: найдите заказ с этим ID ниже и нажмите <b>«Принял посылку»</b>. Фото делайте только посылкам с бумажной накладной.</div>`:''}
    ${canEditPhoto&&fullList.some(orderFromChat)?`<div class="pom-scan pom-pickid" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:10px">
      <input id="pom_pick_id" inputmode="numeric" autocomplete="off" placeholder="ID с пакета (заказ из чата)" style="flex:1 1 200px;font-size:20px;padding:12px;font-weight:700;letter-spacing:1px">
      <button type="button" class="btn primary" id="pom_pick_go">✓ Принять</button>
      <div id="pom_pick_msg" style="flex-basis:100%;font-size:14px;font-weight:600"></div></div>`:''}
    ${list.some(o=>o.track)?`<div class="pom-scan"><input id="pom_scan_input" placeholder="📷 Отсканируйте штрих-код посылки, чтобы найти её заказ…" autocomplete="off"></div>`:''}`;
    if(!list.length)return head+(isBarP?`<div class="empty"><div class="big">Заказов пока нет</div>Нажмите «📷 Сканировать посылки» и отсканируйте штрих-код трек-номера на каждой посылке — заказ создастся сам.</div>`:`<div class="empty"><div class="big">Заказов пока нет</div>Нажмите «Добавить заказы» или «Заказы из фото».</div>`);
    const cards=list.slice(0,shown).map((o,i)=>`<div class="pom-order" data-pomcard="${o.id}" data-pomtrack="${esc((o.track||'').toLowerCase())}" data-pomcode="${esc((o.code||'').toLowerCase())}">
      <div class="pom-head"><b>Заказ #${esc(o.code)}</b>${orderChatTag(o)}<span class="pom-st">${statusBadge(o.status_id)}</span></div>
      ${orderFromChat(o)&&(o.client||o.phone)?`<div class="pom-track">👤 ${esc([o.client,o.phone?phoneDisplay(o.phone):''].filter(Boolean).join(' · '))}</div>`:''}
      ${orderGoodsText(o)?`<div class="pom-goods"><span>Состав</span>${orderGoodsHtml(o)}</div>`:''}
      ${o.track?`<div class="pom-track">📦 Штрих-код посылки: <b>${esc(o.track)}</b></div>`:''}
      ${orderFromChat(o)?pomChatBlock(o,canEditPhoto):`<div class="pom-photos" data-pomphotos="${o.id}">${photoBlockHtml(o,canEditPhoto)}</div>`}
      ${(isStaff()||isCourier())?`
      <div class="pom-sumrow"><span>Размер пакета</span><select class="pom-sum" data-pomsize="${o.id}" style="width:auto">
        <option value="S" ${(!o.size||o.size==='S')?'selected':''}>S (по умолчанию)</option>
        <option value="M" ${o.size==='M'?'selected':''}>M — средний</option>
        <option value="L" ${o.size==='L'?'selected':''}>L — большой</option>
      </select></div>
      <div class="pom-sumrow"><span>Сумма заказа (₸)</span><input type="number" min="0" class="pom-sum" data-pomsum="${o.id}" value="${esc(orderFaceSumInput(o))}" placeholder="—" ${o.paid_by_sender?'disabled':''}></div>
      `:''}
      ${(isStaff()||isCourier())?`
      <label class="pom-paid pom-paidorder"><input type="checkbox" data-pompaid="${o.id}" ${o.paid_by_sender?'checked':''}> Оплачено отправителем <span class="pom-paidhint">(получатель не платит, во взаиморасчётах — тариф партнёра)</span></label>
      ${typeof settlementsPickupExtra==='function'?settlementsPickupExtra(o):''}
      `:''}
    </div>`).join('');
    // «датчик» внизу — как только докручивают почти до него, сама подгружается следующая порция
    const sentinel=shown<list.length?`<div id="pom_sentinel" style="padding:18px;text-align:center;color:var(--muted);font-size:13px">Загружаем ещё заказы…</div>`:'';
    return head+`<div class="pom-list">${cards}</div>${sentinel}`;
  };
  showInfo(`Заказы заявки · ${p.name||''}`,renderBody(),{closeLabel:'Сохранить',beforeClose:()=>{
    // фото обязательно: проверяем, что у каждого заказа есть хотя бы одно фото
    let list=S.orders.filter(o=>o.pickup_id===pickupId);
    // Барахолка: пустые заказы без трек-номера (остались от прежних болванок) — предлагаем удалить
    if(isBarP){
      const empty=list.filter(o=>typeof barPickupBlank==='function'&&barPickupBlank(o));
      if(empty.length){
        if(!confirm(`Пустых заказов без трек-номера: ${empty.length}.\n\nПосылки в заявке создаются сканированием, пустые заказы не нужны. Удалить их?`)){toast('Отсканируйте посылки или удалите пустые заказы');return false;}
        empty.forEach(o=>{dbDelete('orders',o.id);const j=S.orders.findIndex(x=>x.id===o.id);if(j>=0)S.orders.splice(j,1);});
        list=list.filter(o=>!empty.includes(o));
      }
    }
    const noPhoto=list.filter(orderNeedsPhoto);
    if(noPhoto.length){toast(`Добавьте фото к заказам (${noPhoto.length} без фото)`);return false;}
    // Заказы из чата курьер отмечает кнопкой «Принял». Не блокируем: посылку по такому
    // заказу партнёр мог и не отдать — но молча оставить без отметки тоже нельзя.
    const notPicked=list.filter(o=>orderFromChat(o)&&orderPickReady(o)&&!o.picked_at&&!o.pick_missed_at);
    if(notPicked.length&&isCourier()&&!confirm(`Без отметки заказы из чата: ${notPicked.map(o=>'#'+o.code).join(', ')}.\n\nПо каждому: введите ID с пакета или нажмите «Не отдали». Без этого заявку не закрыть «Забрал посылки».\n\nВсё равно закрыть окно?`))return false;
    // размер пакета тоже обязателен — курьер должен указать его на месте, глядя на посылку
    const noSize=list.filter(o=>!o.size);
    if(noSize.length){toast(`Выберите размер пакета у каждого заказа (не указан у ${noSize.length})`);return false;}
    const ov=document.querySelector('.overlay:last-child');
    const missingPay=list.filter(o=>{
      const chk=ov&&ov.querySelector(`[data-pompaid="${o.id}"]`);
      const paid=chk?chk.checked:!!o.paid_by_sender;
      if(!paid)return false;
      const choice=ov&&ov.querySelector(`input[name="stpay-${o.id}"]:checked`);
      if(choice){o._payChoice=choice.value;o.sender_pay_via=choice.value;return false;}
      return !(o.sender_pay_via||o._payChoice);
    });
    if(missingPay.length){
      const first=missingPay[0];
      let card=ov&&ov.querySelector(`[data-pomcard="${first.id}"]`);
      if(!card&&ov){
        pomOnlyNoPhoto=false;
        const full=S.orders.filter(o=>o.pickup_id===pickupId);
        const idx=full.findIndex(o=>o.id===first.id);
        if(idx>=pomVisible)pomVisible=idx+1;
        const body=ov.querySelector('.modal-body');
        if(body){body.innerHTML=renderBody();if(typeof bindPom==='function')bindPom();}
        card=ov.querySelector(`[data-pomcard="${first.id}"]`);
      }
      if(ov){
        ov.querySelectorAll('.pom-needpay').forEach(c=>c.classList.remove('pom-needpay'));
        missingPay.forEach(o=>{
          const el=ov.querySelector(`[data-pomcard="${o.id}"]`);
          if(el)el.classList.add('pom-needpay');
        });
      }
      if(card)card.scrollIntoView({behavior:'smooth',block:'center'});
      const code=first.code||'';
      toast(missingPay.length===1
        ?`Заказ #${code}: стоит «Оплачено отправителем». Выберите, кто платит — партнёр по своим условиям или курьер получил на Kaspi Gold.`
        :`У ${missingPay.length} заказов стоит «Оплачено отправителем», но не выбрано, кто платит. Первый: #${code}.`);
      return false;
    }
    return true;
  }});
  drawPickups(); // обновляем счётчик в карточке заявки сразу после автосоздания
  // навешиваем обработчики (после вставки в DOM)
  let bindPom=()=>{};
  setTimeout(()=>{
    const wrap=document.querySelector('.overlay:last-child');if(!wrap)return;
    // прячем нижнюю кнопку «Сохранить» — теперь она продублирована наверху, рядом с остальными
    // кнопками, чтобы не листать длинную ленту заказов до самого низа
    const bottomFoot=wrap.querySelector('.modal-foot');if(bottomFoot)bottomFoot.style.display='none';
    const bind=()=>{
      bindPom=bind;
      if(typeof settlementsBindPickup==='function')settlementsBindPickup(wrap);
      // верхняя кнопка «Сохранить» — просто нажимает исходную (скрытую) кнопку внизу, чтобы
      // сработала та же самая проверка (фото + размер пакета у каждого заказа), без дублирования логики
      const saveTop=wrap.querySelector('#pom_save_top');
      if(saveTop)saveTop.onclick=()=>{const dc=wrap.querySelector('[data-close]');if(dc)dc.click();};
      // сканер: ищем карточку по трек-коду (в первую очередь) или по коду заказа, подсвечиваем и прокручиваем к ней
      const scanInp=wrap.querySelector('#pom_scan_input');
      if(scanInp){
        scanInp.oninput=()=>{
          const q=scanInp.value.trim().toLowerCase();
          if(!q)return;
          let card=wrap.querySelector(`[data-pomtrack="${q}"]`)||wrap.querySelector(`[data-pomcode="${q}"]`);
          if(!card){
            // нужного заказа может не быть среди уже отрисованных (список подгружается порциями) —
            // ищем по всем данным и, если нашли, подгружаем достаточно карточек, чтобы её показать
            const full=S.orders.filter(o=>o.pickup_id===pickupId);
            const idx=full.findIndex(o=>(o.track||'').toLowerCase()===q||(o.code||'').toLowerCase()===q);
            if(idx>=0&&idx>=pomVisible){
              pomVisible=idx+1+POM_BATCH;
              const body=wrap.querySelector('.modal-body');
              if(body){body.innerHTML=renderBody();bind();}
              card=wrap.querySelector(`[data-pomtrack="${q}"]`)||wrap.querySelector(`[data-pomcode="${q}"]`);
            }
          }
          if(card){
            wrap.querySelectorAll('.pom-found').forEach(c=>c.classList.remove('pom-found'));
            card.classList.add('pom-found');
            card.scrollIntoView({behavior:'smooth',block:'center'});
            scanInp.value='';
          }
        };
      }
      // подгрузка следующей порции карточек при прокрутке вниз — для больших заявок (сотни заказов)
      const sentinelEl=wrap.querySelector('#pom_sentinel');
      if(sentinelEl){
        const io=new IntersectionObserver(entries=>{
          if(entries.some(e=>e.isIntersecting)){
            io.disconnect();
            pomVisible+=POM_BATCH;
            const body=wrap.querySelector('.modal-body');
            if(body){body.innerHTML=renderBody();bind();}
          }
        },{root:null,rootMargin:'500px'}); // начинаем подгружать чуть заранее, чтобы не было паузы при прокрутке
        io.observe(sentinelEl);
      }
      wrap.querySelectorAll('[data-pomphotos]').forEach(box=>{
        const o=S.orders.find(x=>x.id===box.dataset.pomphotos);if(!o)return;
        const ce=box.dataset.pomro?false:canEditPhoto;
        const redraw=()=>{box.innerHTML=photoBlockHtml(o,ce);bindPhotoBlock(box,o,redraw,'orders');};
        bindPhotoBlock(box,o,redraw,'orders');
      });
      // ПРИЁМ ПО ID С ПАКЕТА (22.12.2026)
      const pickInp=wrap.querySelector('#pom_pick_id'),pickGo=wrap.querySelector('#pom_pick_go');
      if(pickInp&&pickGo){
        const run=async()=>{
          if(pickGo.disabled)return;pickGo.disabled=true;
          const r=await pomPickById(p,pickInp.value);
          const body=wrap.querySelector('.modal-body');
          if(r.kind==='ok'&&body){const y=body.scrollTop;body.innerHTML=renderBody();bind();body.scrollTop=y;}
          const m=wrap.querySelector('#pom_pick_msg'),inp2=wrap.querySelector('#pom_pick_id');
          if(m){m.textContent=r.text;m.style.color=r.kind==='ok'?'var(--green,#16995d)':r.kind==='warn'?'#b26a00':'var(--rust,#b3261e)';}
          if(inp2){inp2.value='';inp2.focus();}
          const g2=wrap.querySelector('#pom_pick_go');if(g2)g2.disabled=false;
          if(r.kind!=='ok'&&navigator.vibrate)try{navigator.vibrate(300);}catch(e){}
        };
        pickGo.onclick=run;
        pickInp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();run();}};
      }
      // «Не отдали» / отмена отметки
      wrap.querySelectorAll('[data-pommiss],[data-pomunmiss]').forEach(btn=>btn.onclick=async()=>{
        const miss=!!btn.dataset.pommiss;
        const o=S.orders.find(x=>x.id===(btn.dataset.pommiss||btn.dataset.pomunmiss));if(!o)return;
        if(miss&&!confirm(`Партнёр не отдал пакет по заказу #${o.code}?\n\nЗаказ останется у партнёра — ассистент спросит его, передаст ли он посылку со следующим забором.`))return;
        btn.disabled=true;
        const meName=(S.me&&(S.me.full_name||S.me.email))||'';
        const u=await dbUpdate('orders',o.id,miss?{pick_missed_at:new Date(nowMs()).toISOString(),pick_missed_by:meName}:{pick_missed_at:null,pick_missed_by:null});
        if(!u){btn.disabled=false;toast('Отметка не сохранилась — проверьте связь');return;}
        Object.assign(o,u);
        const body=wrap.querySelector('.modal-body');
        if(body){const y=body.scrollTop;body.innerHTML=renderBody();bind();body.scrollTop=y;}
      });
      // «Принял посылку» у заказа из чата — вместо фото
      wrap.querySelectorAll('[data-pompick],[data-pomunpick]').forEach(btn=>btn.onclick=async()=>{
        const take=!!btn.dataset.pompick;
        const o=S.orders.find(x=>x.id===(btn.dataset.pompick||btn.dataset.pomunpick));if(!o)return;
        if(!take&&!confirm(`Снять отметку «принял» у заказа #${o.code}?`))return;
        btn.disabled=true;
        const meName=(S.me&&(S.me.full_name||S.me.email))||'';
        const u=await dbUpdate('orders',o.id,take?{picked_at:new Date(nowMs()).toISOString(),picked_by_name:meName}:{picked_at:null,picked_by_name:null});
        if(!u){btn.disabled=false;toast('Отметка не сохранилась — проверьте связь и нажмите ещё раз');return;}
        Object.assign(o,u);
        toast(take?`Посылка заказа #${o.code} принята`:'Отметка снята');
        const body=wrap.querySelector('.modal-body');
        if(body){const y=body.scrollTop;body.innerHTML=renderBody();bind();body.scrollTop=y;}
      });
      // галочка «Оплачено отправителем»
      // галочка «Оплачено отправителем» — обнуляет сумму (исходная запоминается), снятие — возврат
      wrap.querySelectorAll('[data-pompaid]').forEach(chk=>{
        chk.onchange=async()=>{
          const o=S.orders.find(x=>x.id===chk.dataset.pompaid);if(!o)return;
          const v=chk.checked;const beforeSum=o.order_sum;
          try{
            let patch;
            if(v){
              // запоминаем исходную сумму и обнуляем — если сумма уже 0 (например, тариф партнёра
              // и так 0), пытаемся подтянуть условную сумму из карточки партнёра, чтобы не потерять
              // её для Калькуляции
              let orig=(o.order_sum!=null?+o.order_sum:0);
              if(!orig&&o.order_sum_orig!=null&&o.order_sum_orig!=='')orig=+o.order_sum_orig;
              if(!orig){
                const pt=(S.partners||[]).find(x=>x.id===o.partner_id);
                const price=pt&&typeof orderTariffPrice==='function'?orderTariffPrice(pt,o):null;
                if(price!=null)orig=price;
                else if(pt&&pt.direct_pay_amount!=null)orig=pt.direct_pay_amount;
              }
              patch={paid_by_sender:true,order_sum_orig:orig,order_sum:0,cost:0};
            }else{
              // возвращаем исходную сумму
              const back=(o.order_sum_orig!=null?o.order_sum_orig:0);
              patch={paid_by_sender:false,order_sum:back,cost:back,order_sum_orig:null,sender_pay_via:null};
              o._payChoice='';
            }
            const saved=await dbUpdate('orders',o.id,patch);
            if(!saved){chk.checked=!v;toast('Не удалось сохранить — попробуйте ещё раз');return;}
            Object.assign(o,saved);
            if(v){
              const radio=wrap.querySelector(`input[name="stpay-${o.id}"]:checked`);
              if(radio){o.sender_pay_via=radio.value;o._payChoice=radio.value;}
              if(typeof settlementsNoteSenderPay==='function'){
                try{await settlementsNoteSenderPay(o);}catch(err){console.error('settlements',err);}
              }
            }
            await logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),changes:[
              {field:'paid_by_sender',label:FIELD_LABEL.paid_by_sender,old:v?'нет':'да',new:v?'да':'нет'},
              {field:'order_sum',label:FIELD_LABEL.order_sum,old:beforeSum!=null?String(beforeSum):'—',new:String(o.order_sum)},
            ]});
            toast(v?'Оплачено отправителем · во взаиморасчётах тариф партнёра':'Снято · сумма возвращена');
            const sumInp=wrap.querySelector(`[data-pomsum="${o.id}"]`);
            if(sumInp){sumInp.value=orderFaceSumInput(o);sumInp.disabled=!!o.paid_by_sender;}
            if(!v)wrap.querySelectorAll(`input[name="stpay-${o.id}"]`).forEach(r=>{r.checked=false;});
            renderDashboardIfActive();
          }catch(e){chk.checked=!v;toast('Не удалось сохранить');}
        };
      });
      // выбор размера пакета — сразу сохраняем размер и подставляем/сохраняем сумму по типу доставки заказа
      wrap.querySelectorAll('[data-pomsize]').forEach(sel=>{
        sel.onchange=async()=>{
          const o=S.orders.find(x=>x.id===sel.dataset.pomsize);if(!o)return;
          const size=sel.value||null;
          const patch={size};
          if(size){
            const pt=(o.partner_id&&S.partners.find(x=>x.id===o.partner_id))||(o.sender&&S.partners.find(x=>(x.name||'').trim().toLowerCase()===o.sender.trim().toLowerCase()));
            const sizes=packageSizesFor(pt);
            if(sizes[size]&&!o.paid_by_sender){
              const courier=isCourierDelivery(o.delivery_id);
              const amount=sizes[size][courier?'courier':'mail']+weightSurcharge(o.weight,courier,isBaraholkaOrder(o));
              patch.order_sum=amount;patch.cost=amount;
            }
          }
          const before=o.order_sum;
          const saved=await dbUpdate('orders',o.id,patch);
          if(!saved){toast('Не удалось сохранить размер');return;}
          Object.assign(o,saved);
          await logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),changes:[
            {field:'size',label:'Размер пакета',old:'—',new:size||'—'},
          ]});
          const sumInp=wrap.querySelector(`[data-pomsum="${o.id}"]`);
          if(sumInp&&patch.order_sum!=null)sumInp.value=patch.order_sum;
          toast(before!==o.order_sum?`Сумма обновлена: ${o.order_sum} ₸`:'Размер сохранён');
        };
      });
      // поле суммы заказа (ручное изменение — главнее авто)
      wrap.querySelectorAll('[data-pomsum]').forEach(inp=>{
        const commit=async()=>{
          const o=S.orders.find(x=>x.id===inp.dataset.pomsum);if(!o)return;
          if(o.paid_by_sender)return; // если оплачено отправителем — сумма зафиксирована в 0
          const raw=inp.value.trim();
          const v=raw===''?null:Math.max(0,parseFloat(raw)||0);
          if(o.order_sum===v)return;
          const before=o.order_sum;
          try{
            await dbUpdate('orders',o.id,{order_sum:v,cost:v});o.order_sum=v;o.cost=v;
            await logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),
              changes:[{field:'order_sum',label:FIELD_LABEL.order_sum,old:before!=null?String(before):'—',new:v!=null?String(v):'—'}]});
            toast('Сумма сохранена');
            renderDashboardIfActive();
          }catch(e){toast('Не удалось сохранить сумму');}
        };
        inp.onblur=commit;inp.onkeydown=e=>{if(e.key==='Enter')inp.blur();};
      });
      // «Загрузить фото пачкой» — распределяет выбранные файлы по заказам, у которых ещё нет
      // ни одной фотографии (по порядку: первое фото → первый пустой заказ, и т.д.). Если фото
      // больше, чем пустых заказов — лишние просто не распределяются, об этом скажет тост.
      // Грузим НЕБОЛЬШИМИ ПАЧКАМИ ПАРАЛЛЕЛЬНО (не по одному подряд) — иначе на 100+ фото это
      // реально занимает несколько минут и выглядит как зависание без какого-либо прогресса.
      const toggleNoPhoto=wrap.querySelector('#pom_toggle_nophoto');
      if(toggleNoPhoto)toggleNoPhoto.onclick=()=>{
        pomOnlyNoPhoto=!pomOnlyNoPhoto;pomVisible=POM_BATCH;
        const body=wrap.querySelector('.modal-body');if(body){body.innerHTML=renderBody();bind();}
      };
      const bulkInp=wrap.querySelector('#pom_bulk_photo');
      const bulkLabel=bulkInp?bulkInp.closest('label'):null;
      if(bulkInp)bulkInp.onchange=async e=>{
        const files=pickedPhotoFiles(bulkInp);if(!files.length){bulkInp.value='';return;}
        const currentList=S.orders.filter(o=>o.pickup_id===pickupId);
        const emptyOrders=currentList.filter(orderNeedsPhoto);
        if(!emptyOrders.length){toast('У всех заказов уже есть хотя бы одно фото');bulkInp.value='';return;}
        const n=Math.min(files.length,emptyOrders.length);
        const pairs=[];for(let i=0;i<n;i++)pairs.push({order:emptyOrders[i],file:files[i]});
        let done=0,bulkTracks=0;
        const failed=[];const okPairs=[];
        const setProgress=()=>{if(bulkLabel)bulkLabel.childNodes[0].textContent=`⏳ Загружено ${done}/${n}…`;};
        if(bulkLabel){bulkLabel.style.pointerEvents='none';bulkLabel.childNodes[0].textContent=`⏳ Загружено 0/${n}…`;}
        const one=async({order,file})=>{
          const r=await uploadPhoto('order/'+order.id,file);
          if(!r)return false;
          const arr=pickupPhotos(order).concat([r]);
          const u=await dbUpdate('orders',order.id,{photos:arr});
          if(!u)return false;
          Object.assign(order,u);
          // трек со штрих-кода читаем ПОСЛЕ всех загрузок (barTracksAfterUpload), здесь только запоминаем
          okPairs.push({order,file});
          return true;
        };
        // На телефоне грузим по два, а не по пять. Safari распаковывает каждое фото в
        // память целиком, и на пятёрке снимков с камеры он после первых десятков просто
        // перестаёт справляться: по одному грузится, пачкой — «сначала работало, потом нет».
        const BATCH=isMobileView()?2:5;
        for(let i=0;i<pairs.length;i+=BATCH){
          const chunk=pairs.slice(i,i+BATCH);
          const res=await Promise.all(chunk.map(async p=>{
            const good=await one(p);
            done++;setProgress();
            return good?null:p;
          }));
          res.forEach(p=>{if(p)failed.push(p);});
          // Пауза между пачками — Safari успевает освободить память после распаковки.
          if(BATCH<5&&i+BATCH<pairs.length)await new Promise(r=>setTimeout(r,250));
        }
        // Не вышедшие пробуем ещё раз по одному: часть отказов — это нехватка памяти
        // в момент пика, а поодиночке те же фото проходят.
        if(failed.length){
          if(bulkLabel)bulkLabel.childNodes[0].textContent=`⏳ Повтор ${failed.length}…`;
          const again=[...failed];failed.length=0;
          for(const p of again){
            if(!await one(p))failed.push(p);
            await new Promise(r=>setTimeout(r,150));
          }
        }
        bulkInp.value='';
        // Барахолка: треки со штрих-кодов — уже после загрузки, по одному (js/09)
        if(okPairs.length&&typeof barTracksAfterUpload==='function')
          bulkTracks=await barTracksAfterUpload(okPairs,(i,k)=>{if(bulkLabel)bulkLabel.childNodes[0].textContent=`⏳ Читаем трек-номера ${i}/${k}…`;});
        if(bulkLabel){bulkLabel.style.pointerEvents='';bulkLabel.childNodes[0].textContent='📷 Загрузить фото пачкой';}
        const leftover=files.length-n;
        toast(`Загружено фото: ${n-failed.length}`
          +(bulkTracks?` · трек-номеров прочитано со штрих-кода: ${bulkTracks}`:'')
          +(failed.length?` · не вышло ${failed.length} — попробуйте их ещё раз`:'')
          +(leftover?` · ещё ${leftover} не распределено (пустых заказов не хватило) — добавьте вручную`:''),
          failed.length?6000:3000);
        const body=wrap.querySelector('.modal-body');if(body){body.innerHTML=renderBody();bind();}
      };
      // Барахолка: «Сканировать посылки» — окно сканера (js/53); после него список перерисовывается
      const bsc=wrap.querySelector('#pom_bar_scan');
      if(bsc)bsc.onclick=()=>barPickupScanModal(pickupId,()=>{const body=wrap.querySelector('.modal-body');if(body){body.innerHTML=renderBody();bind();}drawPickups();});
      // «Добавить заказы» — спрашиваем сколько и создаём ровно столько же новых
      const cb=wrap.querySelector('#pom_create');
      if(cb)cb.onclick=()=>askAddOrdersCount(async(n)=>{
        cb.disabled=true;cb.textContent='Создаём…';
        const made=await addOrdersToPickup(pickupId,n);
        cb.disabled=false;cb.textContent='＋ Добавить заказы';
        if(made.length)toast(`Добавлено заказов: ${made.length}`);
        const body=wrap.querySelector('.modal-body');if(body){body.innerHTML=renderBody();bind();}
        drawPickups(); // счётчик в карточке заявки обновляется автоматом
      });
      // «Заказы из фото» — сколько снимков выбрали, столько заказов и создаём, каждому свой
      // снимок. Раньше это были два отдельных шага: сначала создать нужное число заказов,
      // потом раздать им фото пачкой — и если фото оказывалось больше, чем пустых заказов,
      // лишние оставались нераспределёнными. Здесь такого разъезда быть не может.
      const po=wrap.querySelector('#pom_photo_orders');
      if(po)po.onchange=async()=>{
        const files=pickedPhotoFiles(po);
        po.value='';
        if(!files.length)return;
        if(!confirm(`Создать ${files.length} заказ(ов) и прикрепить к ним ${files.length} фото?`))return;
        const label=po.closest('label');const origLabel=label?label.textContent:'';
        // Сначала сжимаем ВСЕ фото, и только потом создаём заказы. В приложении iPhone
        // страницу на распаковке снимков с камеры iOS выгружает из памяти (15.12.2026:
        // заказы создались, фото — нет, остались 12 пустых). Если страница упадёт здесь,
        // заказов ещё нет и чистить нечего.
        const small=[];
        for(let i=0;i<files.length;i++){
          if(label)label.textContent=`Готовим фото ${i+1}/${files.length}…`;
          small.push(await compressImage(files[i]));
          await new Promise(r=>setTimeout(r,60));
        }
        files.length=0;files.push(...small);
        if(label)label.textContent='Создаём…';
        const made=await addOrdersToPickup(pickupId,files.length);
        if(!made.length){if(label)label.textContent=origLabel;toast('Не удалось создать заказы');return;}
        // фото цепляем по порядку: первый снимок — первому созданному заказу
        let okPh=0,madeTracks=0;const madePairs=[];
        for(let i=0;i<made.length;i++){
          if(label)label.textContent=`Фото ${i+1}/${made.length}…`;
          const r=await uploadPhoto('order/'+made[i].id,files[i]);
          if(!r)continue;
          const u=await dbUpdate('orders',made[i].id,{photos:[r]});
          if(u){Object.assign(made[i],u);const j=S.orders.findIndex(x=>x.id===made[i].id);if(j>=0)Object.assign(S.orders[j],u);okPh++;
            madePairs.push({order:made[i],file:files[i]});}
        }
        if(madePairs.length&&typeof barTracksAfterUpload==='function')
          madeTracks=await barTracksAfterUpload(madePairs,(i,k)=>{if(label)label.textContent=`Трек-номера ${i}/${k}…`;});
        if(label)label.textContent=origLabel;
        toast((okPh===made.length?`Создано заказов с фото: ${okPh}`:`Заказов ${made.length}, фото прикреплено ${okPh}`)+(madeTracks?` · трек-номеров со штрих-кода: ${madeTracks}`:''),madeTracks?4500:undefined);
        const body=wrap.querySelector('.modal-body');if(body){body.innerHTML=renderBody();bind();}
        drawPickups();
      };
    };
    bind();
  },30);
}
let ordersMode=''; // ''=все, 'courier', 'mail', 'today', 'baraholka'
/* РЕЖИМ «ДУБЛЬ» — грид показывает только повторы трек-кода (js/14-poisk-dublei.js, просьба
   владельца 19.10.2026: «пусть они просто в гриде появляются списком отдельно, окно не
   надо»). Набор заказов считает база за ВСЕ даты, здесь лежат только их id. */
let ordersDupIds=null, ordersDupGroups=0, ordersDupMode='';
let _lastOrdersMode=null;   // раздел, в котором грид рисовался в прошлый раз
// Режим грида задаётся ВКЛАДКОЙ, а не только аргументом renderOrders.
//
// Грабли, из-за которых «Барахолка» выкидывала в «Заказы заборов» на любом действии:
// перерисовок у грида много — сохранение карточки, удаление, отправка в KET, массовые
// операции, загрузка из Excel, — и часть из них звала renderOrders() БЕЗ аргумента.
// А `ordersMode=mode||''` на пустом аргументе означало «режим по умолчанию», то есть
// «Заказы заборов». Экран оставался тот же (вкладка не менялась), но содержимое
// подменялось на чужое, и выглядело это как перескок в другой раздел.
//
// Поэтому пустой вызов берёт режим из S.tab, а не обнуляет его. Незнакомая вкладка
// (карточку открывают и из «Заполнения») оставляет режим как был.
const ORDERS_TAB_MODE={orders:'',baraholka:'baraholka',courier:'courier',mail:'mail',today:'today'};
function ordersModeForTab(){
  const m=ORDERS_TAB_MODE[S.tab];
  return m===undefined?ordersMode:m;
}
// Сколько фильтров сейчас реально что-то ограничивают — показываем числом на кнопке,
// иначе свёрнутые фильтры легко забыть и потом не понять, почему список короткий.
function activeOrdersFilterCount(){
  let n=0;
  // createFrom/createTo не считаем: это фильтр дня, он стоит по умолчанию на сегодня и
  // переключается отдельными кнопками «Сегодня» / «Все даты» — на виду и без того.
  ['status','pickStatus','cstatus','cno','ksend','kkz','kpost','kps','xcheck','xcontrol','size','delivery','partners','sales','creator','processor','missing','pickupCity','destCity',
   'paidBySender','payer','postip'].forEach(k=>{if(of[k])n++;});
  if(of.q)n++;
  if(of.pickFrom||of.pickTo||of.delFrom||of.delTo||of.payFrom||of.payTo)n++;
  return n;
}
function applyOrdersFiltersToggle(){
  const btn=$('ofFiltersToggle'),body=$('ofFiltersBody');
  if(!btn||!body)return;
  let open=window.innerWidth>760;      // на компьютере развёрнуты, на телефоне свёрнуты
  try{const v=localStorage.getItem('ordersFiltersOpen');if(v!=null)open=v==='1';}catch(e){}
  body.classList.toggle('open',open);
  btn.classList.toggle('active',open);
  const n=activeOrdersFilterCount();
  btn.textContent=n?`Фильтры · ${n} ${open?'▴':'▾'}`:`Фильтры ${open?'▴':'▾'}`;
  btn.classList.toggle('has-active',!!n);
}
// Кнопки над названием: Заказы, Барахолка и CPA трафик. Рисуем только те, на которые
// есть право, и только когда их больше одной — иначе переключать нечего.
function ordersViewSwitch(bar){
  const items=[];
  // «Все заказы» — первой (просьба владельца 05.12.2026, js/48)
  if(typeof ordersAllCan==='function'&&ordersAllCan())items.push(['orders_all','Все заказы']);
  if(canMod('orders'))items.push(['orders','Jyldam']);
  if(canMod('baraholka'))items.push(['baraholka','Jyldam Almaty Baraholka']);
  if(canMod('ket_orders'))items.push(['ket_orders','Fullfilment']);
  if(items.filter(x=>x[0]!=='orders_all').length<2)return '';
  const on=S.tab==='orders_all'?'orders_all':S.tab==='ket_orders'?'ket_orders':(bar||S.tab==='baraholka')?'baraholka':(!ordersMode&&S.tab!=='ket_orders'?'orders':'');
  return `<div class="orders-views">${items.map(([k,label])=>
    `<button type="button" data-ordersview="${k}" class="${on===k?'on':''}">${label}</button>`).join('')}</div>`;
}
function openOrdersSection(which){
  const next=which==='orders_all'?'orders_all':which==='baraholka'?'baraholka':which==='ket_orders'?'ket_orders':'orders';
  if(next==='orders_all'&&!(typeof ordersAllCan==='function'&&ordersAllCan()))return;
  if(S.tab===next)return;
  if(next==='baraholka'&&!canMod('baraholka'))return;
  if(next==='ket_orders'&&!canMod('ket_orders'))return;
  if(next==='orders'&&!canMod('orders'))return;
  S.tab=next;
  saveNav();
  writeTabUrl(S.tab);
  buildNav();
  render();
}
function renderOrders(mode){
  ordersMode=mode===undefined?ordersModeForTab():(mode||'');
  // Дубли считаются ПО РАЗДЕЛУ, и набор одного раздела в другом показывать нельзя: в гриде
  // «Заказов заборов» барахолочные заказы не показываются вовсе, и список выглядел бы пустым.
  if(ordersDupIds&&ordersDupMode!==ordersMode){ordersDupIds=null;ordersDupGroups=0;}
  /* СМЕНА РАЗДЕЛА ТОЖЕ СБРАСЫВАЕТ ВЫБОР — по той же причине, что и смена фильтра
     (22.10.2026). Отметить всё в Барахолке, перейти в «Заказы заборов» и нажать рассылку
     было бы худшим случаем: заказов этих на экране нет, но по id они находятся, и платные
     сообщения ушли бы по чужой ветке. */
  if(_lastOrdersMode!==null&&_lastOrdersMode!==ordersMode){
    ketSelected.clear();ketSelectAll=false;
  }
  _lastOrdersMode=ordersMode;
  // по умолчанию показываем заказы, созданные СЕГОДНЯ (до первой ручной правки дат)
  // localToday(), а не UTC: раньше здесь стояла дата по Гринвичу, и с полуночи до 5–6 утра
  // по Казахстану раздел открывался на ВЧЕРАШНЕМ дне — список выглядел пустым.
  ordersStateRestore();      // фильтры сотрудника после обновления страницы — как он их оставил
  if(!ordersDateInit){const t=localToday();of.createFrom=t;of.createTo=t;ordersDateInit=true;}
  ordersHiddenClear();
  const list=ordersDateScopedList();
  const totalCost=list.reduce((s,o)=>s+orderSum(o),0);
  const titles={'':'Jyldam',courier:'Курьерская доставка',mail:'Почтовая доставка',today:'Заказы сегодня',
    baraholka:'Jyldam Almaty Baraholka'};
  const subs={'':'Отправления: курьерская и почтовая доставка',courier:'Заказы с курьерской доставкой',
    mail:'Заказы с почтовой доставкой',today:'Заказы, созданные сегодня'};
  let dayNote='';
  if(of.createFrom&&of.createFrom===of.createTo){const t=localToday();dayNote=of.createFrom===t?'за сегодня':('за '+fmtDate(of.createFrom));}
  else if(of.createFrom||of.createTo){dayNote='за период';}
  /* Какой день выбран — видно по кнопке, а не только по двум полям дат. Вся эта
     история и началась с того, что по экрану не понять, какие даты стоят
     (раздел 8яо). «Вчера» считается от времени СЕРВЕРА, как и «Сегодня». */
  const dayToday=localToday(), dayYday=localDaysAgo(1);
  const oneDay=of.createFrom&&of.createFrom===of.createTo;
  const isToday=oneDay&&of.createFrom===dayToday, isYday=oneDay&&of.createFrom===dayYday;
  // Барахолка: своя кнопка загрузки вместо «Создать заказ» — заказы сюда попадают только
  // реестром. Кнопка «Загрузить из Excel» ЖИВЁТ ТОЛЬКО ЗДЕСЬ: пока она стояла в «Заказах
  // заборов», реестровые заказы наливали в общий список, и из этого выросла вся мешанина.
  const bar=ordersMode==='baraholka';
  /* В БАРАХОЛКЕ НЕТ ФИЛЬТРОВ ПО ЗАБОРУ И ДОСТАВКЕ (просьба владельца 22.10.2026): забора
     как события у этой ветки нет вовсе — дата здесь означает день реестра, а доставка
     почтовая, и даты доставки у неё не бывает (колонку убрали ещё 21.10).
     ПРЯЧЕМ — ЗНАЧИТ И СНИМАЕМ: оставленный в памяти фильтр продолжал бы отсекать заказы,
     а поля, которым его видно, на экране больше нет — вышел бы пустой список без всякого
     объяснения. */
  if(bar&&(of.pickFrom||of.pickTo||of.delFrom||of.delTo)){   // дата оплаты в Барахолке есть (10.12.2026)
    of.pickFrom='';of.pickTo='';of.delFrom='';of.delTo='';
  }
  const head=isCourier()?'Мои заказы':(titles[ordersMode]||'Заказы');
  const ordersViewLead=ordersViewSwitch(bar);
  // У Барахолки подписи под заголовком нет вовсе (просьба владельца 02.10.2026): что это
  // за раздел, видно по названию, а про «не попадают в заказы заборов» достаточно один раз
  // прочитать. Склеиваем через filter+join, иначе при пустой подписи остался бы висячий
  // разделитель «· за период».
  const subText=isCourier()?'Отправления: курьерская и почтовая доставка'
    :(bar?'':[subs[ordersMode]||'',dayNote].filter(Boolean).join(' · '));
  // Шапка — общая `moduleHead` (js/01-yadro.js), такая же в «Заявках на забор»:
  // главное число — сумма доставки, остальные справа. В «Курьерской» и «Почтовой» разбивки
  // по типу доставки нет: там он один и тот же у всех строк, цифра была бы бессмысленной.
  const oneType=ordersMode==='courier'||ordersMode==='mail';
  /* «МЕНЕДЖЕР» В БАРАХОЛКЕ — ЭТО КТО ЗАВЁЛ ЗАКАЗ, а не менеджер по продажам (просьба
     владельца 21.10.2026). Список собирается ИЗ САМИХ ЗАКАЗОВ раздела, а не из справочника
     сотрудников: тот грузится только по праву «Сотрудники», которого у менеджера Барахолки
     нет — тот же приём, что у фильтра заборщиков в «Сортировке». Рядом с именем стоит число
     заказов: по одному имени непонятно, почему человек в списке. */
  const barScope=bar?ordersScopedList():[];
  const barCreatorCount=n=>barScope.filter(o=>(o.created_by_name||'').trim()===n).length;
  const barCreators=bar?Array.from(new Set(barScope.map(o=>(o.created_by_name||'').trim()).filter(Boolean)))
    .sort((a,b)=>a.localeCompare(b,'ru')):[];
  const barNoCreator=bar&&barScope.some(o=>!(o.created_by_name||'').trim());
  // В JYLDAM «Выгрузить Excel», «Загрузить из Excel» и «Отправить в KET» живут в меню «Действие», а не в шапке
  // (просьба владельца 07.12.2026). В Барахолке и у курьера («Мои заказы») кнопки остались в шапке.
  const actMove=!bar&&isStaff();
  $('main').innerHTML=`
    ${moduleHead({title:head,sub:subText,lead:ordersViewLead,
      actions:`${(canMod('orders')||bar)&&!actMove?'<button class="btn btn-excel" id="exportXlsx">⬇ Выгрузить Excel</button>':''}${(bar&&canMod('baraholka'))?'<button class="btn primary" id="importXlsx" title="Создать заказы из реестра Казпочты">⬆ Загрузить из Excel</button>':''}${(KET_SEND_BTN&&canOrder('create')&&isStaff()&&!actMove)?'<button class="btn ghost" id="ketSendSel">↑ Отправить в KET</button>':''}${(isStaff()&&ordersMode==='mail')?'<button class="btn ghost" id="printMailLabels">🖨 Печать бланков</button>':''}${(canOrder('create',bar)&&bar)?'<button class="btn primary" id="barNewOrder" title="Отсканировать ШПИ и завести заказ">＋ Создать заказ</button>':''}${(can('orders','create')&&!bar)?'<button class="btn primary" id="newOrder">＋ Создать заказ</button>':''}`,
      /* «СУММА ДОСТАВКИ» В JYLDAM — ТОЛЬКО АДМИНИСТРАТОРУ (решение владельца 07.12.2026: «убери для всех, кто сидит в
         модуле Jyldam, кроме роли администратор»). Остальным в плашке главное число — сколько заказов. В Барахолке
         плашка прежняя — про неё не просили. */
      /* СИНЕЙ ПЛАШКИ В JYLDAM НЕТ ВОВСЕ (решение владельца 07.12.2026, вечер: «уберём эту синюю полностью»):
         деньги дня показывают карточки кассы под шапкой (ordersKassaPaint). В Барахолке плашка прежняя. */
      // В Барахолке синей плашки тоже нет (10.12.2026): вместо неё карточки кассы над списком (barKassaPaint)
      hero:null,
      stats:false?[
        {v:`${list.length}<small> / ${ordersWithPhone(list)}</small>`,k:'всего · сохранено'},
        oneType?null:{v:list.filter(o=>isCourierDelivery(o.delivery_id)).length,k:'курьерских'},
        oneType?null:{v:list.filter(o=>o.delivery_id&&!isCourierDelivery(o.delivery_id)).length,k:'почтовых'},
      ]:[]})}
    <div id="ordersKassa"></div>
    <div id="ordersCst"></div>
    <div class="panel">
      <div class="panel-head"><h2>Список заказов</h2><span class="count" id="ordersCount">${list.length}</span></div>
      <div class="filters of-filters">
        <div class="of-top">
        <input class="search" id="ofq" placeholder="Поиск: ID, трек, клиент…" value="${esc(of.q)}">
        <button type="button" class="btn ghost sm filters-toggle" id="ofFiltersToggle">Фильтры ▾</button>
        ${isStaff()?'<button type="button" class="filters-btn" id="ordersExclPartners" title="Снять галочки с заказов выбранных партнёров">⊘ Исключить партнёров</button>':''}
        ${(isStaff()||canOrder('delete'))?`<span class="act-wrap"><button type="button" class="filters-btn" id="ordersActBtn" title="Что сделать с отмеченными заказами">⚙︎ Действие ▾</button>
          <span class="act-menu" id="ordersActMenu" style="display:none">
            ${(actMove&&canMod('orders'))?'<button type="button" class="act-item" id="exportXlsx" title="Отмеченные заказы, а без отметок — весь список по фильтрам">⬇ Выгрузить Excel</button>':''}
            ${(actMove&&!ordersMode&&canOrder('create'))?'<button type="button" class="act-item" id="importXlsxPick" title="Создать заказы из файла: ФИО, адрес, телефон, индекс, тип доставки, оплачено отправителем">⬆ Загрузить из Excel</button>':''}
            ${(KET_SEND_BTN&&actMove&&canOrder('create'))?'<button type="button" class="act-item" id="ketSendSel" title="Отмеченные заказы, а без отметок — по фильтру «Город забора»">↑ Отправить в KET</button>':''}
            ${isStaff()&&typeof WA_BUTTONS!=='undefined'?WA_BUTTONS
              .filter(b=>ordersWaBtnOk(b[0]))
              .map(b=>`<button type="button" class="act-item" data-wabtn="${esc(b[0])}">${esc(b[1])}</button>`).join(''):''}
            ${(isStaff()&&ordersWaMixed())
              ?`<span class="act-note">в фильтре несколько статусов — рассылки клиентам скрыты, чтобы не перепутать; оставьте один статус</span>`
              :(isStaff()&&typeof waBtnKeysForStatus==='function'&&waBtnKeysForStatus(ordersWaStatusId()))
              ?`<span class="act-note">по фильтру статуса доступна одна рассылка — чтобы не перепутать</span>`:''}
            ${isStaff()?'<button type="button" class="act-item" id="ordersCopyIds" title="ID отмеченных заказов — в буфер, каждый с новой строки">📋 Скопировать ID заказов</button>':''}
            ${(canOrder('create')&&isStaff())?'<button type="button" class="act-item" id="kazpostAssignSel">📮 Присвоить трек-номер</button>':''}
            ${(canOrder('edit')&&isStaff()&&typeof trackClearRun==='function')?'<button type="button" class="act-item" id="ordersTrackClear" title="Стирает трек у отмеченных заказов, чтобы присвоить новый">🧹 Обнулить ШПИ</button>':''}
            ${(canOrder('edit')&&isStaff())?'<button type="button" class="act-item" id="ordersAssignIp">🏷 Присвоить ИП</button>':''}
            ${(typeof finPostCan==='function'&&finPostCan()&&isStaff())?'<button type="button" class="act-item" id="ordersFinPost" title="Только администратор. Оплаченные заказы — в «Движение денежных средств»: курьерские со статусом курьера «ОПЛ…», почтовые со статусом отправки «Оплачен», в Барахолке — «Успешно вручено адресату». Отмеченные галочками, а без отметок — весь список по фильтрам">🏦 Провести в «Движение денежных средств»</button>':''}
            ${(canOrder('edit')&&isStaff()&&!bar&&orderCourierNoReady())?'<button type="button" class="act-item" id="ordersAssignCourier">🚚 Назначить курьера</button>':''}
            ${(canOrder('edit')&&isStaff()&&!bar)?'<button type="button" class="act-item" id="ordersBulkEdit">🧰 Массовые изменения</button>':''}
            ${(canOrder('edit')&&isStaff()&&!bar)?'<button type="button" class="act-item" id="ordersBulkStatus">🔁 Изменить статус</button>':''}
            ${(canOrder('edit')&&isStaff()&&!bar)?'<button type="button" class="act-item" id="ordersDelDate">📅 Изменить дату доставки</button>':''}
            ${(isStaff()&&!bar&&typeof kpRegOpen==='function')?'<button type="button" class="act-item" id="ordersKpReg">📄 Реестр Казпочты по ИП</button>':''}
            ${(isStaff()&&typeof payregPick==='function'&&canOrder('edit'))?'<button type="button" class="act-item" id="ordersPayreg" title="Реестр платежей Казпочты (код 5652): по треку ставит «Оплачен», дату оплаты и ИИН покупателя, сверяет суммы">📥 Загрузить реестр платежей</button>':''}
            ${(isStaff()&&typeof postBreakdownOpen==='function')?'<button type="button" class="act-item" id="ordersPostBr" title="Как в KET: сумма оплаченных почтовых заказов по каждому ИП и партнёру. Отмеченные, а без отметок — весь список по фильтрам">🧾 Расшифровка почты</button>':''}
            ${(typeof robotCanQueue==='function'&&robotCanQueue())?'<button type="button" class="act-item" id="ordersRobot">🤖 Робот-обзвон</button>':''}
            ${(isStaff()&&(bar||!ordersMode))?'<button type="button" class="act-item" id="ordersTrackDup">🔁 Дубль — повторы трек-кода</button>':''}
            ${canOrder('delete')?'<button type="button" class="act-item act-danger" id="ordersDelSel">🗑 Удалить выделенные</button>':''}
          </span></span>`:''}
        </div>
        <div class="filters-body" id="ofFiltersBody">
        <div class="of-grid">
        ${ordersStatusColsAll().map(c=>c==='pickup'
          ?ordersPickBtn('pickStatus')
          :c==='ksend'
          ?`<button type="button" id="ofksend" class="of-pick${ofPicked('ksend').length?' on':''}" title="Статус отправки в KET: можно отметить несколько">${esc(ordersKetPickLabel('send'))}</button>`
          :c==='kkz'
          ?`<button type="button" id="ofkkz" class="of-pick${ofPicked('kkz').length?' on':''}" title="Статус посылки в KET: можно отметить несколько">${esc(ordersKetPickLabel('kz'))}</button>`
          :c==='kpost'
          ?ordersPickBtn('kpost')
          :(c==='xcheck'||c==='xcontrol'||c==='kps')?(ordersThFltOn(c)?'':ordersPickBtn(c)):c==='chist'?''
          :c==='cno'
          ?`<button type="button" id="ofcno" class="of-pick${ofPicked('cno').length?' on':''}" title="Курьер-доставщик: можно отметить нескольких">${esc(ordersCnoPickLabel())}</button>`
          :c==='cstatus'
          ?`<button type="button" id="ofcstatus" class="of-pick${ordersCstPicked().length?' on':''}" title="Статус курьера: можно отметить несколько; наборы «ОПЛ Общие» и «Невыкуп курьера» — одной кнопкой">${esc(ordersCstPickLabel())}</button>`
          :ordersPickBtn('status')).join('')}
        ${ordersMode?'':ordersPickBtn('delivery')}
        ${isStaff()?ordersPickBtn('partner'):''}
        ${bar?'':ordersPickBtn('pickupCity')}
        ${bar?'':ordersPickBtn('destCity')}
        ${(bar||ordersThFltOn('size'))?'':ordersPickBtn('size')}
        ${bar?ordersPickBtn('creator'):ordersPickBtn('sales')}
        ${ordersPickBtn('missing')}
        ${ordersPickBtn('paid')}
        ${ordersPickBtn('payer')}
        ${(isStaff()&&ordersMode!=='courier')?ordersPickBtn('postip'):''}
        <button type="button" class="of-resetall" id="ofresetall" title="Снять все фильтры и показать сегодняшние заказы">✕ Сбросить все фильтры</button>
        </div>
        <div class="inb-dr-row of-dr-row">${ordersDrKinds().map(k=>{const v=ordersDrValue(k);
          return `<button type="button" class="inb-dr${v.on?' on':''}" id="${v.id}" data-odr="${k}" title="${esc(v.title)}"><span class="inb-dr-ic" aria-hidden="true"></span><span class="inb-dr-k">${esc(v.name)}</span><span class="inb-dr-v">${esc(v.text)}</span>${v.on?'<span class="inb-dr-x" data-odrx="'+k+'" title="Снять">×</span>':''}</button>`;}).join('')}
          <div class="of-dr-foot">${ordersOnTodayCan()?`<label class="inb-ontoday of-ontoday${ordersOnDeliveryToday()?' on':''}" title="Курьерские · статус отправки «Отправлен» · статус посылки «На доставку» · дата доставки сегодня"><input type="checkbox" id="ofontoday" ${ordersOnDeliveryToday()?'checked':''}> На доставке сегодня</label>`:''}
          <button class="btn ghost sm" id="ofreset" title="Снять все фильтры и показать сегодняшние заказы">× Сбросить</button></div>
        </div>
        </div>
      </div>
      <div id="orderTable"></div>
    </div>`;
  ordersHiddenDom();
  document.querySelectorAll('[data-ordersview]').forEach(b=>{
    b.onclick=()=>openOrdersSection(b.dataset.ordersview);
  });
  if($('newOrder'))$('newOrder').onclick=()=>orderModal();
  /* В Барахолке «Создать заказ» ведёт не прямо в карточку, а в окно сканера: заказы здесь
     заводят с бланка, и первым делом читают ШПИ (просьба владельца 21.10.2026). */
  if($('barNewOrder'))$('barNewOrder').onclick=()=>{
    if(typeof barCreateOrderModal==='function')barCreateOrderModal();
    else toast('Модуль загрузки ещё не готов — обновите страницу');
  };
  if($('exportXlsx'))$('exportXlsx').onclick=()=>exportOrdersToExcel();
  // массовая печать бланков «5 нысан - форма 5» по выбранным почтовым заказам
  if($('printMailLabels'))$('printMailLabels').onclick=async()=>{
    let list;
    if(ketSelCount()){list=ketSelRows();}
    else{list=filteredOrders();}
    if(!list.length){toast('Нет заказов для печати');return;}
    const btn=$('printMailLabels');const origLabel=btn.textContent;btn.disabled=true;btn.textContent='Готовим PDF…';
    try{await printMailLabelsPdf(list);}
    catch(e){console.error(e);toast('Не удалось сформировать бланки: '+(e&&e.message||e));}
    finally{btn.disabled=false;btn.textContent=origLabel;}
  };
  /* Меню «Действие» — по просьбе владельца 19.10.2026: две кнопки над таблицей он попросил
     убрать внутрь одного пункта. Меню рисуется ФИКСИРОВАННЫМ и по координатам кнопки: строка
     фильтров сама прокручивается вбок, и абсолютное меню обрезалось бы её краем — те же
     грабли, что с меню строки в «Сотрудниках» (раздел 8i). */
  const actBtn=$('ordersActBtn'), actMenu=$('ordersActMenu');
  if(actBtn&&actMenu){
    const place=()=>actMenuPlace(actBtn,actMenu);   // js/01: меню не выходит за края окна
    const close=()=>{actMenu.style.display='none';actBtn.classList.remove('active');};
    actBtn.onclick=e=>{
      e.stopPropagation();
      if(actMenu.style.display==='flex'){close();return;}
      place();actMenu.style.display='flex';actBtn.classList.add('active');
    };
    // Закрывается щелчком мимо, прокруткой и сменой размера окна: фиксированное меню иначе
    // осталось бы висеть на прежнем месте экрана, когда список уехал.
    document.addEventListener('click',ev=>{if(!actMenu.contains(ev.target)&&ev.target!==actBtn)close();});
    // любой пункт меню его закрывает (выгрузка, загрузка и отправка в KET переехали сюда из шапки)
    actMenu.addEventListener('click',ev=>{if(ev.target.closest('.act-item'))close();});
    window.addEventListener('scroll',close,{passive:true});
    window.addEventListener('resize',close);
  }
  /* WhatsApp-оповещения: шаблон и подстановки закреплены в Настройках, окно не открывается —
     только подтверждение «отправить N?» (js/21-whatsapp.js). Обработчик ОДИН на все кнопки
     и берёт ключ из самой кнопки: их столько, сколько строк в WA_BUTTONS, и новая должна
     заработать без правок здесь. */
  // Робот-обзвон: отмеченные заказы встают в очередь звонков (js/28-robot.js)
  if($('ordersRobot'))$('ordersRobot').onclick=()=>{if(actMenu)actMenu.style.display='none';robotQueueSelection();};
  document.querySelectorAll('[data-wabtn]').forEach(b=>{
    b.onclick=()=>{
      if(actMenu)actMenu.style.display='none';
      if(typeof waNotifySelection==='function')waNotifySelection(b.dataset.wabtn);
    };
  });
  /* «Дубль» — повторы трек-кода ЗА ВСЕ ДАТЫ, по разделу текущего грида. Галочки ему не
     нужны: ищет запросом к базе, а не по отмеченным и не по памяти вкладки — там после входа
     лежат только сегодняшние заказы. Результат показывает САМ ГРИД, окна нет (просьба
     владельца). Поиск — в js/14-poisk-dublei.js, там же объяснено, почему он отдельно от
     блока «Возможные дубли» и почему считается по разделам. */
  if($('ordersTrackDup'))$('ordersTrackDup').onclick=()=>{
    if(actMenu)actMenu.style.display='none';
    if(typeof trackDupShowInGrid==='function')trackDupShowInGrid();
  };
  // удаление отмеченных галочками заказов
  if($('ordersDelSel'))$('ordersDelSel').onclick=async()=>{
    const ids=ketSelIds();
    if(!ids.length){toast('Сначала отметьте заказы галочками');return;}
    // Заказ, уже уехавший в коробке, удалять опаснее прочих: в отправке останется его id,
    // и стоимость коробки продолжит делиться с учётом несуществующего заказа. Предупреждаем,
    // но не запрещаем — бывает, что удалить нужно именно такой.
    const inShip=(S.shipments||[]).reduce((n,sh)=>n+((sh.order_ids||[]).filter(x=>ids.includes(x)).length),0);
    const warn=inShip?`\n\n${inShip} из них уже в отправках межгород — пересоберите эти коробки после удаления, иначе доля за заказ в них посчитается неверно.`:'';
    if(!confirm(`Удалить отмеченные заказы (${ids.length} шт.)?\n\nПолная копия каждого попадёт в «Центр контроля» → «Корзина» и будет храниться 30 дней.${warn}`))return;
    const btn=$('ordersDelSel');btn.disabled=true;
    let ok=0,fail=0,n=0;
    for(const id of ids){
      const o=S.orders.find(x=>x.id===id);if(!o){ketSelected.delete(id);continue;}
      btn.textContent=`Удаляем… ${++n} из ${ids.length}`;
      // dbDelete сам кладёт снимок строки в deleted_items — только через него, иначе
      // восстанавливать будет нечего (см. CLAUDE.md про корзину).
      const done=await dbDelete('orders',id);
      if(done){await logAction('delete','orders',{entity_id:id,entity_label:orderLabel(o)});S.orders=S.orders.filter(x=>x.id!==id);ok++;}
      else fail++;
      ketSelected.delete(id);
    }
    ketSelectAll=false;
    toast(fail?`Удалено ${ok}, не удалось ${fail} — проверьте права на удаление`:`Удалено заказов: ${ok}`,6000);
    renderOrders(ordersMode);
  };
  if($('ordersCopyIds'))$('ordersCopyIds').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersCopyIds();};
  if($('ordersAssignIp'))$('ordersAssignIp').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersAssignIpModal();};
  if($('ordersAssignCourier'))$('ordersAssignCourier').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersAssignCourierModal();};
  if($('ordersDelDate'))$('ordersDelDate').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersDeliveryDateModal();};
  if($('ordersBulkStatus'))$('ordersBulkStatus').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersBulkStatusModal();};
  if($('ordersBulkEdit'))$('ordersBulkEdit').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersBulkEditModal();};
  if($('ordersFinPost'))$('ordersFinPost').onclick=()=>{if(actMenu)actMenu.style.display='none';finPostFromOrders();};
  if($('ordersTrackClear'))$('ordersTrackClear').onclick=()=>{if(actMenu)actMenu.style.display='none';const ids=ketSelIds();trackClearRun([{src:'orders',ids}],async()=>{(S.orders||[]).forEach(o=>{if(ids.includes(o.id)){o.track=null;o.track_src=null;o.label_printed_at=null;}});drawOrders();});};
  if($('ordersKpReg'))$('ordersKpReg').onclick=()=>{if(actMenu)actMenu.style.display='none';ordersKpRegistry();};
  if($('ordersPayreg'))$('ordersPayreg').onclick=()=>{if(actMenu)actMenu.style.display='none';payregPick(ordersMode==='baraholka'?'Jyldam Almaty Baraholka':'Jyldam');};
  if($('ordersPostBr'))$('ordersPostBr').onclick=()=>{if(actMenu)actMenu.style.display='none';const sel=ketSelRows();postBreakdownOpen([],(sel.length?sel:filteredOrders()).map(o=>o.id),ordersMode==='baraholka'?'Jyldam Almaty Baraholka':'Jyldam');};
  if($('kazpostAssignSel'))$('kazpostAssignSel').onclick=async()=>{
    if(actMenu){actMenu.style.display='none';if(actBtn)actBtn.classList.remove('active');}   // кнопка теперь в меню «Действие»
    let list,source;
    if(ketSelCount()){
      list=ketSelRows();
      source='отмеченные';
    }else if(of.pickupCity){
      list=filteredOrders();
      source='по фильтру «Город забора: '+ofPicked('pickupCity').map(cityName).join(', ')+'»';
    }else{
      toast('Отметьте галочками заказы или выберите фильтр «Город забора»');return;
    }
    // только почтовые — курьерские трек-номер у Казпочты не запрашивают
    const skippedCourier=list.filter(o=>isCourierDelivery(o.delivery_id)).length;
    list=list.filter(o=>!isCourierDelivery(o.delivery_id));
    if(!list.length){toast(skippedCourier?'В выборке только курьерские заказы — трек-номер для них не нужен':'Нет заказов для присвоения трек-номера');return;}
    // СВОЙ ТРЕК QE — заказам заборов (js/01-yadro.js, TRACK_OWN_QE). Барахолка идёт ниже, по-старому.
    if(TRACK_OWN_QE&&ordersMode!=='baraholka'){
      const bar=list.filter(o=>isBaraholkaOrder(o)).length;
      const has=list.filter(o=>!isBaraholkaOrder(o)&&o.track).length;
      const take=list.filter(o=>!isBaraholkaOrder(o)&&!o.track);
      if(!take.length){toast(has?'У всех выбранных заказов трек-номер уже есть — существующий не заменяется':'Нет заказов для присвоения трек-номера');return;}
      let q=`Присвоить трек-номер заказам: ${take.length} (${source})?`;
      if(has)q+=`\n(у ${has} трек уже есть — они пропущены, существующий трек не заменяется)`;
      if(skippedCourier)q+=`\n(${skippedCourier} курьерских пропущено — им трек-номер не нужен)`;
      if(bar)q+=`\n(${bar} заказов Барахолки пропущено)`;
      if(!confirm(q))return;
      const bb=$('kazpostAssignSel');bb.disabled=true;const lbl=bb.textContent;
      let ok=0;const errs=[],noIdx=[];const map=new Map(take.map(o=>[o.id,o]));
      for(let i=0;i<take.length;i+=200){
        bb.textContent=`Присваиваем… ${Math.min(i+200,take.length)}/${take.length}`;
        const part=take.slice(i,i+200);
        const r=await callTrackIssue(part.map(o=>o.id));
        if(!r.success){part.forEach(o=>errs.push(`${o.code||o.id}: ${r.error}`));continue;}
        r.results.forEach(x=>{
          const o=map.get(x.order_id);const code=o?(o.code||o.id):x.order_id;
          if(x.success){if(o)o.track=x.barcode;ok++;if(x.warning)noIdx.push(code);}
          else errs.push(`${code}: ${x.error||'ошибка'}`);
        });
      }
      bb.disabled=false;bb.textContent=lbl;
      toast(`Трек-номер присвоен: ${ok}${errs.length?(', не присвоен: '+errs.length):''}${noIdx.length?(', без индекса: '+noIdx.length):''}`,6000);
      if(errs.length)alert('Трек-номер не присвоен:\n\n'+errs.slice(0,60).join('\n')+(errs.length>60?`\n… и ещё ${errs.length-60}`:''));
      if(noIdx.length)alert('Трек-номер присвоен, но у этих заказов не заполнен индекс получателя — впишите его:\n\n'+noIdx.join(', '));
      ketSelected.clear();ketSelectAll=false;
      renderOrders();
      return;
    }
    const already=list.filter(o=>o.track).length;
    let msg=`Получить трек-номер у Казпочты для заказов: ${list.length} (${source})?`;
    if(skippedCourier)msg+=`\n(${skippedCourier} курьерских заказов из выборки пропущено — им трек-номер не нужен)`;
    if(already)msg+=`\n(у ${already} уже есть трек-код — будет заменён на новый)`;
    if(!confirm(msg))return;
    const b=$('kazpostAssignSel');b.disabled=true;const origLabel=b.textContent;
    // Заказы уходят пачками: один вызов функции на KAZPOST_CHUNK заказов. Внутри
    // функции они обрабатываются по два сразу, а самих вызовов держим KAZPOST_CHUNKS
    // штук одновременно — итого к Казпочте те же ~8 запросов, что и раньше, но проверка
    // входа и запуск функции теперь один раз на восемь заказов, а не на каждый.
    //
    // Пачки идут очередью, а не группами: освободилось место — сразу уходит следующая.
    // Раньше заказы шли группами по 5 и каждая группа ждала самый медленный ответ:
    // четыре пришли за секунду, пятый думает десять, и всё это время четыре места
    // простаивают. У Казпочты ответы очень неровные, так что простой был постоянным.
    const KAZPOST_CHUNK=8;    // заказов в одном вызове функции
    const KAZPOST_CHUNKS=4;   // одновременных вызовов
    let ok=0,fail=0,done=0,asIp=0;const errs=[];const noIndex=[];   // трек выдан, но индекс получателя пуст
    const ipWarn=[];   // трек выдан, но почта не записала ИП отправителем или не приняла его реквизиты
    const byId=new Map(list.map(o=>[o.id,o]));
    const applyResult=(r)=>{
      const o=byId.get(r&&r.order_id);
      const code=o?(o.code||o.id):(r&&r.order_id)||'?';
      if(r&&r.success){
        if(o)o.track=r.barcode;
        ok++;
        // предупреждений теперь три вида (нет индекса; у ИП нет ИИН; реквизиты ИП не приняты) — разбираем по тексту
        if(r.warning&&/индекс получателя/i.test(r.warning))noIndex.push(code);
        if(r.sender&&r.sender!=='ТОО')asIp++;
        if(r.warning&&/Реквизиты ИП почте не переданы|нет ИИН/i.test(r.warning))ipWarn.push(`${code}: ${r.warning.replace(/Трек выдан, но индекс[^.]*\.[^.]*\.\s*/,'')}`);
      }else{
        fail++;errs.push(`${code}: ${(r&&r.error)||'неизвестная ошибка'}`);
      }
      done++;
    };
    // запасной путь: пока новая версия функции не выложена, она не знает про order_ids —
    // тогда шлём заказы по одному, как раньше, чтобы присвоение не встало совсем
    let batchWorks=true;
    const chunks=[];
    for(let i=0;i<list.length;i+=KAZPOST_CHUNK)chunks.push(list.slice(i,i+KAZPOST_CHUNK));
    let cursor=0;
    const worker=async()=>{
      while(true){
        const i=cursor++;
        if(i>=chunks.length)return;
        const chunk=chunks[i];
        let results=null;
        if(batchWorks){
          const r=await callKazpostGetBarcodeBatch(chunk.map(o=>o.id));
          if(r&&Array.isArray(r.results))results=r.results;
          else batchWorks=false;   // старая версия функции — дальше по одному
        }
        if(!results){
          results=[];
          for(const o of chunk){
            try{
              const one=await callKazpostGetBarcode(o.id);
              results.push(Object.assign({order_id:o.id},one||{success:false,error:'нет ответа'}));
            }catch(e){results.push({order_id:o.id,success:false,error:String(e&&e.message||e)});}
          }
        }
        results.forEach(applyResult);
        b.textContent=`Получаем… ${done}/${list.length}`;
      }
    };
    await Promise.all(Array.from({length:Math.min(KAZPOST_CHUNKS,chunks.length)},worker));
    b.disabled=false;b.textContent=origLabel;
    toast(`Трек-номер присвоен: ${ok}${asIp?(' · отправителем ИП: '+asIp):''}${fail?(', с ошибкой: '+fail):''}${noIndex.length?(', без индекса: '+noIndex.length):''}`);
    if(ipWarn.length)alert('Трек-номер выдан, но с ИП отправителя не всё в порядке:\n\n'+ipWarn.join('\n'));
    if(errs.length)alert('Не удалось получить трек-номер:\n\n'+errs.join('\n'));
    // Про такие заказы надо сказать отдельно: трек есть, но по индексу Казпочта
    // маршрутизирует посылку, и без него она может уехать не туда.
    if(noIndex.length)alert('Трек-номер выдан, но у этих заказов не заполнен индекс получателя.\nПо индексу Казпочта определяет маршрут — впишите его, иначе посылка может уехать не туда:\n\n'+noIndex.join('\n'));
    ketSelected.clear();ketSelectAll=false;
    renderOrders();
  };
  if($('ketSendSel'))$('ketSendSel').onclick=async()=>{
    let list, source;
    if(ketSelCount()){
      // 1) приоритет — отмеченные галочками заказы
      list=ketSelRows();
      source='отмеченные';
    }else if(of.pickupCity){
      // 2) ничего не отмечено, но включён фильтр «Город забора» — шлём все заказы по фильтру
      list=filteredOrders();
      source='по фильтру «Город забора: '+ofPicked('pickupCity').map(cityName).join(', ')+'»';
    }else{
      toast('Отметьте галочками заказы или выберите фильтр «Город забора»');return;
    }
    if(!list.length){toast('Нет заказов для отправки');return;}
    const b=$('ketSendSel');b.disabled=true;const origLabel=b.textContent;
    if(b.classList.contains('act-item'))toast('Сверяем, какие заказы уже отправлены в KET…');   // кнопка в закрытом меню — надписи на ней не видно
    // Сверяемся с базой, ПОТОМ спрашиваем: «уже отправлен» — это и есть то число,
    // по которому человек решает, слать ли повторно, а в памяти вкладки оно устаревает.
    b.textContent='Сверяем…';
    const synced=await ketRefreshSentFlags(list);
    b.textContent=origLabel;
    const all=list;
    // Окно, а не confirm: решений три, и одно из них создаёт у KET второй заказ.
    list=await ketSendPlanModal(all,source,synced);
    if(!list||!list.length){b.disabled=false;return;}
    const skipped=all.length-list.length;
    // отправка одного заказа → {ok, why, retry}
    const sendOne=async(o)=>{
      // по ЦИФРАМ, а не по длине строки — см. ketPhoneProblem в js/02-ket.js
      const phProblem=ketPhoneProblem(o.phone);
      if(phProblem)return {ok:false,why:phProblem,retry:false};
      if(orderChatNotAccepted(o))return {ok:false,why:CHAT_NOT_ACCEPTED_WHY,retry:false};
      try{
        const payload=orderToKet(o);
        // Аккаунт = пара uid+secret = МЕНЕДЖЕР, под которым заказ появится у KET.
        // Барахолка уходит под своего (раздел 5f), и это надо видеть в итоге отправки:
        // «заказ не пришёл» чаще всего означает «пришёл, но в другой аккаунт».
        const acc=ketAccountForOrder(o);
        const r=await callKet({action:'send',account:acc,order:payload});
        rememberKetExchange(o,payload,r,acc);
        const result=(r&&r.ket&&r.ket.result)||{};
        const ketId=ketOrderId(result);
        // «success TRUE» с нулевым id — заказ НЕ создан (разбор 19.10.2026). Считаем это
        // неудачей: иначе в итоге стоит «отправлено 40», а у KET нет ни одного.
        if(!r.error&&(result.success||'').toUpperCase()==='TRUE'&&!ketId)
          return {ok:false,why:'KET принял запрос, но заказа не создал (id 0)'
            +(result.message?' · '+result.message:'')
            +(String(payload.price||'0')==='0'?' · у нас цена 0':''),retry:false};
        if(!r.error&&(result.success||'').toUpperCase()==='TRUE'){
          const u=await dbUpdate('orders',o.id,{ket_id:ketId,ket_synced_at:new Date().toISOString()});
          if(u)Object.assign(o,u);
          logAction('ket','orders',{entity_id:o.id,entity_label:orderLabel(o),meta:{ket_id:ketId}});
          return {ok:true,sentAs:ketSentAs(acc,r)};
        }
        const reason=r.error||result.message||(r&&r.raw)||(r&&JSON.stringify(r.ket))||'неизвестно';
        return {ok:false,why:String(reason),retry:true};
      }catch(e){return {ok:false,why:String(e&&e.message||e),retry:true};}
    };
    const BATCH=10; // отправляем по 10 заказов параллельно
    let ok=0;let failed=[];
    // Чем прокси РЕАЛЬНО отправил — по каждой пачке, с подсчётом. В одиночной отправке это
    // пишется в сообщении об успехе, а здесь не писалось вовсе: после «отправлено 40»
    // узнать, к какому менеджеру они ушли, было негде, а метода обновления у KET нет.
    const sentAs={};
    const runBatches=async(orders)=>{
      for(let i=0;i<orders.length;i+=BATCH){
        const chunk=orders.slice(i,i+BATCH);
        b.textContent=`Отправка… ${Math.min(i+BATCH,orders.length)}/${orders.length}`;
        const results=await Promise.all(chunk.map(o=>sendOne(o).then(res=>({o,res}))));
        results.forEach(({o,res})=>{
          if(res.ok){ok++;if(res.sentAs)sentAs[res.sentAs]=(sentAs[res.sentAs]||0)+1;}
          else failed.push({o,why:res.why,retry:res.retry});
        });
      }
    };
    await runBatches(list);
    // Автоповтор неудачных, одна попытка. Берём только те, где повтор имеет смысл:
    // у «id 0» и «нет телефона» ответ не изменится, а каждая попытка — заказ в чужой
    // системе без метода обновления.
    const retryList=failed.filter(f=>f.retry).map(f=>f.o);
    if(retryList.length){
      failed=failed.filter(f=>!f.retry);
      b.textContent=`Повтор ${retryList.length}…`;
      await runBatches(retryList);
    }
    b.disabled=false;b.textContent=origLabel;
    // Аккаунтов в одной отправке может быть несколько: Барахолка идёт под своим менеджером,
    // алматинские заказы — под алматинским. Поэтому перечисляем все, с числами.
    const accLines=Object.entries(sentAs).map(([k,n])=>`${k} — ${n}`);
    ketSelected.clear();ketSelectAll=false;
    renderOrders();
    // Итог — ОКНО, а не тост с alert-ом: сюда попадает и перечень не ушедших заказов
    // (его просили отдельно), и предупреждение о чужом аккаунте KET, которое нельзя
    // пролистать мимо. Рисуем ПОСЛЕ renderOrders, иначе перерисовка снесёт окно.
    ketSendResultModal({ok,failed,skipped,accLines});
  };
  // поиск ждёт 0,3 с после последней буквы: перерисовка списка на каждую букву тормозила (09.12.2026)
  $('ofq').oninput=e=>{of.q=e.target.value;clearTimeout(window._ofqT);window._ofqT=setTimeout(drawOrdersReset,300);};
  if($('ofFiltersToggle'))$('ofFiltersToggle').onclick=()=>{
    const b=$('ofFiltersBody');if(!b)return;
    const open=!b.classList.contains('open');
    b.classList.toggle('open',open);
    $('ofFiltersToggle').classList.toggle('active',open);
    try{localStorage.setItem('ordersFiltersOpen',open?'1':'0');}catch(e){}
    applyOrdersFiltersToggle();   // стрелка на кнопке должна смотреть в нужную сторону
  };
  applyOrdersFiltersToggle();
  // статус перерисовывает панель целиком: от него зависит набор кнопок в «Действии»
  // все фильтры-списки — кнопки с окном галочек (07.12.2026): статус перерисовывает панель целиком —
  // от него зависит набор кнопок рассылки в «Действии»
  Object.entries(ordersPickDefs()).forEach(([k,d])=>{const b=$(d.id);if(b&&b.tagName==='BUTTON')b.onclick=e=>ordersPickOpen(k,e.currentTarget);});
  if($('ofstatuspost'))$('ofstatuspost').onchange=e=>{of.statusPost=e.target.value;drawOrdersResetFull();};
  if($('ofcstatus'))$('ofcstatus').onclick=e=>ordersCstPop(e.currentTarget);
  if($('ofcno'))$('ofcno').onclick=e=>ordersCnoPop(e.currentTarget);
  if($('ofksend'))$('ofksend').onclick=e=>ordersKetPop(e.currentTarget,'send');
  if($('ofkkz'))$('ofkkz').onclick=e=>ordersKetPop(e.currentTarget,'kz');
  if($('ofcreatefrom'))$('ofcreatefrom').onchange=e=>{of.createFrom=e.target.value;renderOrders(ordersMode);};
  if($('ofcreateto'))$('ofcreateto').onchange=e=>{of.createTo=e.target.value;renderOrders(ordersMode);};
  if($('ofpickfrom'))$('ofpickfrom').onchange=e=>{of.pickFrom=e.target.value;drawOrdersReset();};
  if($('ofpickto'))$('ofpickto').onchange=e=>{of.pickTo=e.target.value;drawOrdersReset();};
  if($('ofdelfrom'))$('ofdelfrom').onchange=e=>{of.delFrom=e.target.value;drawOrdersReset();};
  if($('ofdelto'))$('ofdelto').onchange=e=>{of.delTo=e.target.value;drawOrdersReset();};
  if($('oftoday'))$('oftoday').onclick=()=>{const t=localToday();of.createFrom=t;of.createTo=t;renderOrders(ordersMode);};
  // «Вчера» ставит ОБЕ границы на вчерашний день — как «Сегодня», только на день назад.
  // Период «вчера–сегодня» собирается двумя полями дат, отдельной кнопки для него нет.
  if($('ofyday'))$('ofyday').onclick=()=>{const y=localDaysAgo(1);of.createFrom=y;of.createTo=y;renderOrders(ordersMode);};
  if($('ofontoday'))$('ofontoday').onchange=e=>ordersOnTodaySet(e.target.checked);
  // кнопки дат — как в Fullfilment: окно с готовыми периодами и своим «с — по» (inbDateRangePop, js/37)
  $('main').querySelectorAll('[data-odrx]').forEach(x=>x.onclick=e=>{e.stopPropagation();const F=ORDERS_DR[x.dataset.odrx];if(!F)return;
    of[F.f[0]]='';of[F.f[1]]='';renderOrders(ordersMode);});
  $('main').querySelectorAll('[data-odr]').forEach(b=>b.onclick=e=>{e.stopPropagation();if(typeof inbDateRangePop!=='function')return;
    const F=ORDERS_DR[b.dataset.odr];if(!F)return;
    inbDateRangePop(b,{kind:F.pop,from:of[F.f[0]],to:of[F.f[1]],onApply:(from,to)=>{of[F.f[0]]=from||'';of[F.f[1]]=to||'';
      /* (09.12.2026) выбрали дату оплаты, доставки или забора — «Добавлен: сегодня» по умолчанию снимаем, как в Fullfilment:
         заказ, оплаченный вчера, создан раньше, и с двумя датами сразу список был почти пуст */
      if(F.pop!=='add'&&(from||to)){const t=localToday();if(of.createFrom===t&&of.createTo===t){of.createFrom='';of.createTo='';}}
      renderOrders(ordersMode);}});});
  if($('ofdateclear'))$('ofdateclear').onclick=()=>{of.pickFrom='';of.pickTo='';of.delFrom='';of.delTo='';of.createFrom='';of.createTo='';renderOrders(ordersMode);};
  // «Сброс» — снять ВСЕ фильтры и вернуться к обычному виду: сегодняшние заказы, ничего
  // больше не отобрано. Полезно, когда после десятка правок фильтров непонятно, почему
  // список короткий: одно нажатие вместо обхода всех полей по очереди.
  // «✕ Сброс» в ряду дат и «✕ Сбросить все фильтры» в сетке — одно и то же действие
  ['ofreset','ofresetall'].forEach(id=>{if($(id))$(id).onclick=()=>{
    const t=localToday();
    Object.keys(of).forEach(k=>{of[k]='';});
    of.createFrom=t;of.createTo=t;
    ketSelected.clear();ketSelectAll=false;
    renderOrders(ordersMode);
  };});
  const impBtn=$('importXlsx');
  if(impBtn)impBtn.onclick=()=>importOrdersFromExcel();
  // Заказы заборов: свой файл и свой разбор (js/17) — не путать с реестром Барахолки выше.
  const impPickBtn=$('importXlsxPick');
  if(impPickBtn)impPickBtn.onclick=()=>importPickupOrdersFromExcel();
  const exclBtn=$('ordersExclPartners');
  if(exclBtn)exclBtn.onclick=()=>ordersExcludePartnersModal();

  drawOrders();
}
// число заказов с заполненным телефоном клиента
// Как партнёр подписан у заказа. Своё поле бывает пустым у заказов, созданных
// пачкой из заявки, — тогда берём имя отправителя, как в самом гриде.
function orderPartnerLabel(o){
  if(o.partner_id){const n=partnerName(o.partner_id);if(n&&n!=='—')return n;}
  return (o.sender||'').trim()||'— без партнёра —';
}

// «Кроме них»: отметили галочкой всё, а потом убираем из выбора партнёров, которые
// в эту отправку не идут. Удобнее, чем снимать галочки по одной на сотне строк.
function ordersExcludePartnersModal(){
  const rows=filteredOrders().filter(o=>ketSelected.has(o.id));
  if(!rows.length){toast('Сначала отметьте заказы');return;}
  const by={};
  rows.forEach(o=>{const n=orderPartnerLabel(o);by[n]=(by[n]||0)+1;});
  // По алфавиту (просьба владельца 02.10.2026): нужного партнёра ищут глазами по названию,
  // а порядок «у кого больше заказов» менялся от выборки к выборке, и список каждый раз
  // приходилось перечитывать заново.
  const names=Object.keys(by).sort((a,b)=>a.localeCompare(b,'ru'));
  showModal('Исключить партнёров из выбора',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 10px">
      Отмечено заказов: <b>${rows.length}</b>. Отметьте партнёров, чьи заказы не нужны —
      с них галочки снимутся.</p>
    <input id="exclSearch" placeholder="Поиск партнёра" style="width:100%;margin-bottom:10px">
    <div id="exclList" style="max-height:46vh;overflow:auto">
      ${names.map(n=>`<label class="excl-row"><input type="checkbox" data-excl="${esc(n)}"><span>${esc(n)}</span><b>${by[n]}</b></label>`).join('')}
    </div>`,
    ()=>{
      const picked=[...document.querySelectorAll('[data-excl]')].filter(c=>c.checked).map(c=>c.dataset.excl);
      if(!picked.length){toast('Ни один партнёр не отмечен');return false;}
      let removed=0;
      rows.forEach(o=>{if(picked.includes(orderPartnerLabel(o))){ketSelected.delete(o.id);removed++;}});
      // «выбраны все» больше не действует: иначе при перелистывании снятые вернутся
      ketSelectAll=false;
      toast(`Снято ${removed} · осталось отмечено ${ketSelCount()}`);
      drawOrders();
      return true;
    },{mid:true});
  const sr=$('exclSearch');
  if(sr)sr.oninput=()=>{
    const q=sr.value.trim().toLowerCase();
    document.querySelectorAll('#exclList .excl-row').forEach(el=>{
      el.style.display=el.textContent.toLowerCase().includes(q)?'':'none';
    });
  };
}
/* ── ПЕРЕСТАНОВКА КОЛОНОК В ГРИДЕ ЗАКАЗОВ ──
   Порядок колонок у каждого свой: кладовщику важен вес, менеджеру — телефон.
   Заголовок можно перетащить мышью, порядок запоминается в этом браузере.

   Сделано перестановкой готовых ячеек, а не переписыванием разметки таблицы:
   колонок полтора десятка, часть появляется и исчезает в зависимости от режима
   и прав, и таблица собирается одной строкой шаблона. Раскладывать её на модель
   колонок ради перетаскивания — большая правка в самом нагруженном месте.

   Крайние колонки не двигаются: слева номер строки и галочка выбора, справа кнопки действий.
   Их перенос в середину только ломал бы строку. */
const ORDERS_COL_ORDER_KEY='jyldam-orders-col-order';
function ordersColOrderLoad(){
  // Колонку статуса дважды переименовывали (01.12.2026). Порядок столбцов хранится по
  // заголовкам, и у тех, кто двигал столбцы, она под новым именем уехала бы в конец.
  const ren={'Статус JYLDAM к/с':'Статус заказа JYLDAM','Статус заказа':'Статус заказа JYLDAM','Статус Почта':'Статус почты'};
  // Порядок у каждого сотрудника свой (userPref, js/01-yadro.js). Своего ещё нет — берётся прежний
  // общий порядок из этого браузера, чтобы привычный вид не пропал.
  try{
    let v=typeof userPref==='function'?userPref('ordersColOrder'):undefined;
    if(v===undefined)v=JSON.parse(localStorage.getItem(ORDERS_COL_ORDER_KEY)||'[]');
    return Array.isArray(v)?v.map(k=>ren[k]||k):[];
  }catch(e){return [];}
}
function ordersColOrderSave(arr){
  if(typeof userPrefSet==='function')userPrefSet('ordersColOrder',arr);
  else{try{localStorage.setItem(ORDERS_COL_ORDER_KEY,JSON.stringify(arr));}catch(e){}}
}
// Подвижный диапазон — всё между номером строки, галочкой и колонкой действий.
function ordersMovableRange(table){
  const ths=[...table.querySelectorAll('thead th')];
  let from=0,to=ths.length-1;
  while(from<=to){
    const t=ths[from].textContent.trim();
    if(t===''||t==='№')from++;
    else break;
  }
  if(ths[to]&&!ths[to].textContent.trim())to=to-1;   // кнопки действий
  return {from,to,ths};
}
function ordersApplyColOrder(table){
  const saved=ordersColOrderLoad(); if(!saved.length)return;
  // Новая колонка «Курьер заборщик» у тех, кто уже двигал столбцы, встаёт сразу
  // за «Отправитель», а не в конец: её просили рядом с отправителем.
  const {from,to,ths}=ordersMovableRange(table);
  const keys=ths.slice(from,to+1).map(th=>th.textContent.trim());
  const order=saved.slice();
  if(keys.includes('Состав')&&!order.includes('Состав')){
    const at=order.indexOf('Отправитель');
    if(at>=0)order.splice(at+1,0,'Состав');
  }
  if(keys.includes('Курьер заборщик')&&!order.includes('Курьер заборщик')){
    const at=order.indexOf('Отправитель');
    if(at>=0)order.splice(at+1,0,'Курьер заборщик');
  }
  // Порядок берём из сохранённого; колонки, которых там нет (появились позже или
  // видны только в другом режиме), остаются на своих местах в конце.
  const idx=k=>{const i=order.indexOf(k);return i<0?1e6:i;};
  const target=keys.map((k,i)=>({k,i})).sort((a,b)=>idx(a.k)-idx(b.k)||a.i-b.i).map(x=>x.i);
  if(target.every((v,i)=>v===i))return; // уже в нужном порядке
  table.querySelectorAll('tr').forEach(tr=>{
    const cells=[...tr.children];
    if(cells.length!==ths.length)return; // строка «ничего не найдено» с colspan
    // Собираем во фрагмент и вставляем один раз: если вставлять ячейки по очереди
    // перед одним и тем же местом, порядок получается обратным.
    const anchor=cells[to]?cells[to].nextSibling:null;
    const frag=document.createDocumentFragment();
    target.forEach(i=>frag.appendChild(cells[from+i]));
    tr.insertBefore(frag,anchor);
  });
}
function ordersBindColDrag(table){
  const {from,to}=ordersMovableRange(table);
  const ths=[...table.querySelectorAll('thead th')];
  let dragKey=null;
  ths.slice(from,to+1).forEach(th=>{
    th.draggable=true;
    th.classList.add('col-move');
    th.title=th.dataset.oflt?'Нажмите — фильтр по столбцу. Потяните, чтобы переставить колонку':th.dataset.osort?'Сортировать. Потяните, чтобы переставить колонку':'Потяните, чтобы переставить колонку';
    th.ondragstart=e=>{dragKey=th.textContent.trim();e.dataTransfer.effectAllowed='move';
      try{e.dataTransfer.setData('text/plain',dragKey);}catch(_e){}};
    th.ondragover=e=>{e.preventDefault();th.classList.add('col-over');};
    th.ondragleave=()=>th.classList.remove('col-over');
    th.ondrop=e=>{
      e.preventDefault();th.classList.remove('col-over');
      const dropKey=th.textContent.trim();
      if(!dragKey||dragKey===dropKey)return;
      // Пересобираем порядок от того, что видно сейчас: сохранённый список мог
      // остаться с другого режима, где набор колонок другой.
      const cur=[...table.querySelectorAll('thead th')].slice(from,to+1).map(x=>x.textContent.trim());
      const saved=ordersColOrderLoad();
      const rest=saved.filter(k=>!cur.includes(k));   // колонки других режимов не теряем
      const next=cur.filter(k=>k!==dragKey);
      next.splice(next.indexOf(dropKey),0,dragKey);
      ordersColOrderSave([...next,...rest]);
      drawOrders();
    };
    th.ondragend=()=>{dragKey=null;table.querySelectorAll('.col-over').forEach(x=>x.classList.remove('col-over'));};
  });
}

function ordersWithPhone(list){return list.filter(o=>(o.phone||'').toString().replace(/\D/g,'').length>=10).length;}
// список заказов с учётом режима вкладки (курьер/почта/сегодня)
function ordersScopedList(){
  let list=visibleOrders();
  // БАРАХОЛКА — ОТДЕЛЬНАЯ ВЕТКА. В своём модуле только она, во всех остальных режимах
  // («Заказы заборов», «Курьерская», «Почтовая», «Сегодня») её нет вовсе: это решение
  // владельца 02.10.2026, а не фильтр по вкусу. Один и тот же признак и включает её
  // здесь, и исключает там — иначе состав модуля и состав исключений разошлись бы.
  list=ordersMode==='baraholka'?barOnlyOrders(list):mainOrders(list);
  if(ordersMode==='courier')list=list.filter(o=>isCourierDelivery(o.delivery_id));
  else if(ordersMode==='mail')list=list.filter(o=>o.delivery_id&&!isCourierDelivery(o.delivery_id));
  else if(ordersMode==='today'){const t=localToday();list=list.filter(o=>orderGridDay(o)===t||(o.pickup_date||'').slice(0,10)===t);}
  // сотруднику открыты не все статусы — остальных заказов в его гриде нет (viewPrefs, js/01-yadro.js)
  const vp=viewPrefs('orders');
  if(vp.st)list=list.filter(o=>vp.st.has(o.status_id||'none'));
  return list;
}
/* ФИЛЬТРЫ, СКРЫТЫЕ СОТРУДНИКУ (карточка сотрудника → «Что видит…»). Скрытый фильтр ещё и
   СБРАСЫВАЕТСЯ: оставленное в памяти значение продолжало бы отсекать заказы, а поля, которым
   его видно, на экране уже нет. [ключ, id элементов, поля состояния of] */
const ORDERS_HIDE_MAP={postip:[['ofpostip'],['postip']],status:[['ofstatus'],['status']],pickStatus:[['ofpickstatus'],['pickStatus']],cstatus:[['ofcstatus'],['cstatus']],cno:[['ofcno'],['cno']],ksend:[['ofksend'],['ksend']],kkz:[['ofkkz'],['kkz']],
  xcheck:[['ofxcheck'],['xcheck']],xcontrol:[['ofxcontrol'],['xcontrol']],size:[['ofsize'],['size']],
  delivery:[['ofdelivery'],['delivery']],partner:[['ofpartner'],['partnerQ','partners']],pickupCity:[['ofpickupcity'],['pickupCity']],
  destCity:[['ofdestcity'],['destCity']],manager:[['ofsales','ofcreator'],['sales','creator']],missing:[['ofmissing'],['missing']],
  paid:[['ofpaid'],['paidBySender']],payer:[['ofpayer'],['payer']],pickDates:[['ofpickfrom'],['pickFrom','pickTo']],delDates:[['ofdelfrom'],['delFrom','delTo']],payDates:[['ofpayfrom'],['payFrom','payTo']]};
function ordersHiddenClear(){viewPrefs('orders').hide.forEach(k=>{const m=ORDERS_HIDE_MAP[k];if(m)m[1].forEach(f=>{of[f]='';});});}
function ordersHiddenDom(){
  viewPrefs('orders').hide.forEach(k=>{const m=ORDERS_HIDE_MAP[k];if(!m)return;
    m[0].forEach(id=>{const el=$(id);if(!el)return;const box=el.closest('.fdate-grp')||el;box.style.display='none';});});
}
// список с учётом режима вкладки И фильтра по дате создания (для статистики вверху)
/* ПОИСК ИЩЕТ ЗА ВСЕ ДАТЫ ДОБАВЛЕНИЯ (10.12.2026, как в Fullfilment): при «Добавлен: сегодня» по умолчанию
   заказ, созданный вчера, поиском не находился. Даты, выбранные руками, главнее. */
/* ПОИСК СПИСКОМ (15.12.2026, видео владельца: в «Заказы» Jyldam вставили столбец трек-номеров из реестра почты —
   0 заказов, хотя в Fullfilment такой поиск работает). Два и больше значений, в каждом есть цифра (ID заказа, номер KET,
   трек), — ищем ТОЧНО по каждому: ID, номер KET, трек (без регистра), телефон (последние 10 цифр). Заказы, которых нет
   в памяти, дочитываются из базы по треку, ID и номеру KET (ordersListFetch), над списком — сколько не найдено. */
function ordersListTerms(){
  const s=String(of.q||'').trim();if(s.length<6)return null;
  const w=s.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);
  if(w.length<2||!w.every(x=>/\d/.test(x)))return null;
  // телефон, набранный с пробелами («8 701 123 45 67»), — одно значение, его ищет обычный поиск
  if(/^[\d\s()+\-]+$/.test(s)&&w.some(x=>x.replace(/\D/g,'').length<6))return null;
  return [...new Set(w.map(x=>x.toUpperCase()))];
}
function orderListKeys(o){
  const k=[String(o.code||'').trim(),String(o.ket_id||'').trim(),String(o.track||'').replace(/\s/g,'').toUpperCase()];
  const ph=String(o.phone||'').replace(/\D/g,'');if(ph.length>=10)k.push(ph.slice(-10));
  return k.filter(Boolean);
}
const _ordListDone=new Set();let _ordListBusy=false;
async function ordersListFetch(terms){
  const key=terms.join(' ');if(_ordListDone.has(key)||_ordListBusy)return;
  const have=new Set();(S.orders||[]).forEach(o=>orderListKeys(o).forEach(k=>have.add(k)));
  const miss=terms.filter(t=>!have.has(t)&&!have.has(t.replace(/\D/g,'').slice(-10)));
  _ordListDone.add(key);if(!miss.length)return;
  const tracks=miss.filter(t=>/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(t)),nums=miss.filter(t=>/^\d{5,9}$/.test(t));
  _ordListBusy=true;let added=0;
  try{
    const jobs=[];
    for(let i=0;i<tracks.length;i+=150)jobs.push(['track',tracks.slice(i,i+150)]);
    for(let i=0;i<nums.length;i+=150){jobs.push(['code',nums.slice(i,i+150)]);jobs.push(['ket_id',nums.slice(i,i+150)]);}
    for(let i=0;i<jobs.length;i+=4){
      const rs=await Promise.all(jobs.slice(i,i+4).map(([col,v])=>sb.from('orders').select('*').in(col,v).limit(1000)));
      for(const r of rs){if(r.error)throw r.error;if(r.data&&r.data.length){const m=typeof histMerge==='function'?histMerge('orders',r.data):mergeRows(S.orders,r.data);added+=(m&&m.added)||0;}}
    }
  }catch(e){_ordListDone.delete(key);console.warn('ordersListFetch',e);toast('Не удалось дочитать заказы из базы: '+(typeof dbErrText==='function'?dbErrText(e):(e&&e.message||e)),6000);}
  finally{_ordListBusy=false;}
  if(added&&$('orderTable'))drawOrders();
}
function ordersListNote(){
  const lt=ordersListTerms();const el=$('orderTable');if(!lt||!el)return;
  const found=new Set();filteredOrders().forEach(o=>orderListKeys(o).forEach(k=>found.add(k)));
  const miss=lt.filter(t=>!found.has(t)&&!found.has(t.replace(/\D/g,'').slice(-10)));
  el.insertAdjacentHTML('afterbegin',`<div class="hint hist-note">Поиск по списку: значений <b>${lt.length}</b> · найдено заказов <b>${lt.length-miss.length}</b>${miss.length?` · не найдено <b style="color:var(--rust)">${miss.length}</b> <button type="button" class="btn sm ghost" id="ordListMiss">показать</button>`:''}${_ordListBusy?' · ищем в базе…':''}</div>`);
  const b=$('ordListMiss');if(b)b.onclick=()=>showInfo('Не найдено',`<div class="hint" style="margin-bottom:6px">Этих значений нет среди заказов с учётом выбранных фильтров (раздел, тип доставки, статусы).</div><textarea readonly style="width:100%;height:240px;font:13px/1.4 ui-monospace,Menlo,monospace">${esc(miss.join('\n'))}</textarea>`);
  ordersListFetch(lt);
}
function ordersSearchAllDates(){
  if(String(of.q||'').replace(/\s/g,'').length<3)return false;
  const t=localToday();return (!of.createFrom&&!of.createTo)||(of.createFrom===t&&of.createTo===t);
}
function ordersDateScopedList(){
  return ordersScopedList().filter(o=>{
    if(ordersSearchAllDates())return true;
    // МЕСТНАЯ дата, а не срез строки: `created_at` в UTC, и заказ, заведённый
    // до 05:00 по Астане, попадал во вчерашний день — фильтр «23.10–23.10»
    // подтягивал заказы 24-го, хотя в колонке стояло 24-е (жалоба 24.10.2026).
    const cd=orderGridDay(o);
    if(of.createFrom&&(!cd||cd<of.createFrom))return false;
    if(of.createTo&&(!cd||cd>of.createTo))return false;
    return true;
  });
}
// Кто оплачивает доставку. «Получатель» — галочка «Оплачено отправителем» снята.
// Два других варианта — радиокнопки, которые появляются, когда галочка стоит.
function orderMatchesPayer(o,payer){
  if(!payer)return true;
  if(payer==='recipient')return !o.paid_by_sender;
  return !!o.paid_by_sender&&(o.sender_pay_via||o._payChoice||'')===payer;
}
/* одно условие фильтра «Заполненность»: подходит ли заказ. «Готовы: склад + вес» спрашивает ЗАПОЛНЕННОЕ, остальные —
   пустое поле; «Нет индекса» и «Нет веса» — только у почтовых (у курьерских индекса нет, и их не взвешивают);
   ноль в весе считается «веса нет»; «Не принятые складом» — нет отметки «Сортировки». */
function orderMissingMatch(o,m){
  if(m==='ready')return isOrderReadyForKet(o);
  if(m==='index')return !isCourierDelivery(o.delivery_id)&&(o.index||'').toString().trim()==='';
  if(m==='weight'){if(isCourierDelivery(o.delivery_id))return false;const w=parseFloat(o.weight);return !( !isNaN(w)&&w>0 );}
  if(m==='unsorted')return !o.sorted_at;
  return (o[m]||'').toString().trim()==='';
}
/* ВСЕ ФИЛЬТРЫ-СПИСКИ «ЗАКАЗОВ» — КНОПКИ С ОКНОМ ГАЛОЧЕК (просьба владельца 07.12.2026 со снимком окна «Статус
   курьера»: «и в принципе все фильтры сделай так — с выборкой нескольких»). Описание фильтра — одна строка в
   ordersPickDefs: id кнопки (прежний id списка — по нему фильтр скрывается сотруднику), поле в `of`, название и
   список значений. Значения лежат в `of` через запятую; пустая строка — фильтра нет. Окно — общее inbPickPop. */
function ordersPickDefs(){
  const bar=ordersMode==='baraholka';
  return {
    status:{id:'ofstatus',f:'status',t:ordersStatusColLabel(''),full:true,
      hint:'Отметьте один или несколько. Одноимённые статусы курьерских и почтовых заказов отбираются вместе',
      list:()=>orderStatusFilterList(bar,ordersStatusFilterKind(),null).map(x=>({id:x.id,name:x.name||'—'}))},
    pickStatus:{id:'ofpickstatus',f:'pickStatus',t:'Статус заборщика',hint:'Статус заявки на забор, из которой заказ',
      list:()=>(S.statuses||[]).map(x=>({id:x.id,name:x.name||'—'}))},
    delivery:{id:'ofdelivery',f:'delivery',t:'Тип доставки',all:'Все типы доставки',
      list:()=>(S.delivery||[]).map(x=>({id:x.id,name:x.name||'—'}))},
    partner:{id:'ofpartner',f:'partners',t:'Партнёр',many:'Партнёры',width:380,hint:'Отметьте одного или нескольких партнёров. Поиск сужает список, «Выбрать все» отмечает найденных',
      list:()=>[...(S.partners||[])].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru')).map(x=>({id:x.id,name:x.name||'—'}))},
    pickupCity:{id:'ofpickupcity',f:'pickupCity',t:'Город забора',hint:'Город, откуда забрали заказ',
      list:()=>(S.cities||[]).filter(c=>/алмат|астан|нур-?султан/i.test(c.name||'')).map(x=>({id:x.id,name:x.name||'—'}))},
    destCity:{id:'ofdestcity',f:'destCity',t:'Город получения',hint:'Город, куда уходит заказ',
      list:()=>(S.courier_cities||[]).map(x=>({id:x.id,name:x.name||'—'}))},
    sales:{id:'ofsales',f:'sales',t:'Менеджер',hint:'Менеджер по продажам',
      list:()=>(S.sales||[]).map(x=>({id:x.id,name:x.fio||'—'}))},
    // «Менеджер» в Барахолке — кто завёл заказ; список собирается из самих заказов раздела
    creator:{id:'ofcreator',f:'creator',t:'Менеджер',hint:'Кто завёл заказ',
      list:()=>{const sc=ordersScopedList(),cnt={};let none=0;
        sc.forEach(o=>{const n=(o.created_by_name||'').trim();if(n)cnt[n]=(cnt[n]||0)+1;else none++;});
        const l=Object.keys(cnt).sort((a,b)=>a.localeCompare(b,'ru')).map(n=>({id:n,name:n,n:cnt[n]}));
        if(none)l.push({id:'-',name:'не записан',html:'<i>— не записан —</i>',n:none});
        return l;}},
    missing:{id:'ofmissing',f:'missing',t:'Заполненность',hint:'Покажутся заказы, у которых выполнено любое из отмеченных условий',
      list:()=>[{id:'ready',name:'✅ Готовы: склад + вес'},{id:'client',name:'Нет ФИО клиента'},{id:'phone',name:'Нет телефона'},
        {id:'track',name:'Нет трек-кода'},{id:'index',name:'Нет индекса'},{id:'weight',name:'Нет веса'},{id:'unsorted',name:'Не принятые складом'}]},
    // «Статус почты» из KET: варианты собираются из самих заказов раздела
    // статус оплаты Pay — последний счёт Kaspi по заказу (js/32, kaspi_inv_status_all), 08.12.2026
    kps:{id:'ofkps',f:'kps',t:'Статус оплаты Pay',hint:'Статус последнего счёта Kaspi Pay по заказу',
      list:()=>(typeof KPS_FILTER!=='undefined'?KPS_FILTER:[]).map(([id,name])=>({id,name}))},
    kpost:{id:'ofkpost',f:'kpost',t:'Статус почты',hint:'Что почта сделала с отправлением — по данным KET',
      list:()=>{const sc=ordersScopedList(),cnt={};let none=0;
        sc.forEach(o=>{const n=String(o.post_status||'').trim();if(n)cnt[n]=(cnt[n]||0)+1;else none++;});
        const l=Object.keys(cnt).sort((a,b)=>a.localeCompare(b,'ru')).map(n=>({id:n,name:n,n:cnt[n]}));
        if(none)l.push({id:'-',name:'нет статуса почты',html:'<i>— нет статуса почты —</i>',n:none});
        return l;}},
    // статус проверки и статус контроля (08.12.2026): пустое поле заказа — «В работе»
    xcheck:{id:'ofxcheck',f:'xcheck',t:EXTRA_STATUS_KINDS.check,hint:'Отметьте один или несколько статусов проверки. «В работе» — и заказы без статуса',
      list:()=>ordersXPickList('check')},
    xcontrol:{id:'ofxcontrol',f:'xcontrol',t:EXTRA_STATUS_KINDS.control,hint:'Отметьте один или несколько статусов контроля. «В работе» — и заказы без статуса',
      list:()=>ordersXPickList('control')},
    // размер пакета заказа (S / M / L)
    size:{id:'ofsize',f:'size',t:'Размер пакета',all:'Размер пакета: все',
      list:()=>{const sc=ordersScopedList(),cnt={};let none=0;
        sc.forEach(o=>{const n=String(o.size||'').trim().toUpperCase();if(n)cnt[n]=(cnt[n]||0)+1;else none++;});
        const l=['S','M','L'].concat(Object.keys(cnt).filter(k=>!['S','M','L'].includes(k)).sort()).map(n=>({id:n,name:n,n:cnt[n]||0}));
        l.push({id:'-',name:'не указан',html:'<i>— не указан —</i>',n:none});
        return l;}},
    paid:{id:'ofpaid',f:'paidBySender',t:'Оплата',
      list:()=>[{id:'yes',name:'Оплачено отправителем'},{id:'no',name:'Не оплачено отправителем'}]},
    // «ИП для Почты» (09.12.2026): ИП заказа — из отправителя KET или выбранный у нас; «-» — не указан
    postip:{id:'ofpostip',f:'postip',t:'ИП для Почты',width:340,hint:'Отметьте один или несколько ИП. Число — заказов раздела в памяти',
      list:()=>{const sc=ordersScopedList(),cnt={};let none=0;
        sc.forEach(o=>{if(o.post_ip_id)cnt[o.post_ip_id]=(cnt[o.post_ip_id]||0)+1;else none++;});
        const l=[...(S.post_ips||[])].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru')).map(x=>({id:x.id,name:x.name||'—',n:cnt[x.id]||0}));
        l.push({id:'-',name:'ИП не указан',html:'<i>— ИП не указан —</i>',n:none});
        return l;}},
    payer:{id:'ofpayer',f:'payer',t:'Кто оплачивает',
      list:()=>[{id:'partner_self',name:'Платит партнёр по своим условиям'},{id:'pickup_gold',name:'Курьер получил на свой Kaspi Gold'},{id:'recipient',name:'Получатель'}]}
  };
}
function ordersXPickList(kind){
  const l=extraStatusList(kind).map(s=>({id:s.id,name:s.name||'—'}));
  if(!extraStatusDefaultId(kind))l.push({id:'-none',name:'без статуса',html:'<i>— без статуса —</i>'});
  return l;
}
function ordersPickLabel(k){
  const d=ordersPickDefs()[k];if(!d)return '';
  const pk=ofPicked(d.f);
  if(!pk.length)return d.all||(d.t+': все');
  const m=new Map(d.list().map(x=>[x.id,x.name]));
  const names=pk.map(id=>m.get(id)||'').filter(Boolean);
  return pk.length===1?d.t+': '+(names[0]||'выбрано'):(d.many||d.t)+': '+pk.length+(names.length?' — '+names.join(', '):'');
}
function ordersPickBtn(k){
  const d=ordersPickDefs()[k];if(!d)return '';
  return `<button type="button" id="${d.id}" class="of-pick${ofPicked(d.f).length?' on':''}" title="${esc(d.t)}: можно отметить несколько">${esc(ordersPickLabel(k))}</button>`;
}
function ordersPickOpen(k,btn){
  const d=ordersPickDefs()[k];if(!d||typeof inbPickPop!=='function')return;
  const list=d.list(),pk=ofPicked(d.f);
  pk.forEach(id=>{if(!list.some(x=>x.id===id))list.push({id,name:'(нет в списке)'});});   // значение из прежнего сохранённого фильтра
  inbPickPop(btn,{list,picked:pk,width:d.width,placeholder:'Поиск: '+String(d.t).toLowerCase()+'…',
    hint:d.hint||'Отметьте одно или несколько значений',
    apply:ids=>ordersPickApply(d.f,btn,ids,()=>ordersPickLabel(k),d.full)});
}
let _ordUnsortedHidden=0;   // сколько непринятых складом скрыто последним filteredOrders (22.12.2026)
function ordersUnsortedNote(){
  const el=$('orderTable');if(!el||!(of.delFrom||of.delTo))return;
  if(!_ordUnsortedHidden&&!of.showUnsorted)return;
  el.insertAdjacentHTML('afterbegin',`<div class="hint hist-note">${of.showUnsorted
    ?'Показаны и курьерские заказы, которые склад ещё <b>не принял</b>.'
    :`Скрыто курьерских заказов, которые склад ещё <b>не принял</b>: <b>${_ordUnsortedHidden}</b> — посылки у нас нет, на доставку они не идут.`}
    <button type="button" class="btn sm ghost" id="ordUnsortedTgl">${of.showUnsorted?'Скрыть их':'Показать'}</button></div>`);
  const b=$('ordUnsortedTgl');if(b)b.onclick=()=>{of.showUnsorted=!of.showUnsorted;drawOrders();};
}
function filteredOrders(){
  /* РЕЖИМ «ДУБЛЬ» ОТМЕНЯЕТ ОСТАЛЬНЫЕ ФИЛЬТРЫ, и это не небрежность. Дубли найдены за ВСЕ
     даты, а фильтр дат в гриде по умолчанию стоит на сегодня — он скрыл бы почти все
     найденные строки, и кнопка выглядела бы сломанной. Раздел при этом сохраняется
     (`ordersScopedList`): в «Заказах заборов» барахолочных строк не будет и здесь.
     Сортируем по треку — тогда заказы одной группы стоят в списке рядом. */
  if(ordersDupIds){
    return ordersScopedList().filter(o=>ordersDupIds.has(o.id))
      .sort((a,b)=>ordersSort.col?ordersCompare(a,b)
        :(String(a.track||'').localeCompare(String(b.track||''))
        ||String(a.code||'').localeCompare(String(b.code||''))));
  }
  const lTerms=ordersListTerms(),lSet=lTerms?new Set(lTerms):null;
  _ordUnsortedHidden=0;
  // пробелы сводим к одному и в запросе, и в данных (22.12.2026: ФИО, записанное с двумя пробелами подряд, не находилось запросом с одним)
  const q=lTerms?'':of.q.toLowerCase().replace(/\s+/g,' ').trim();
  // название партнёра — из таблицы, а не перебором справочника на каждый заказ (09.12.2026: поиск по 14 тыс. заказов тормозил)
  const pnMap=q?new Map((S.partners||[]).map(p=>[p.id,p.name||''])):null;
  const stAct=ordersStatusFilterIds();
  const pickSt=ordersMode==='baraholka'?[]:ofPicked('pickStatus');
  const pkMapF=pickSt.length?new Map((S.pickups||[]).map(p=>[p.id,p])):null;
  // остальные фильтры-списки — тоже по несколько значений (07.12.2026)
  const fDel=ordersMode?[]:ofPicked('delivery'),fPar=ofPicked('partners'),fMiss=ofPicked('missing');
  const fPCity=ofPicked('pickupCity'),fDCity=ofPicked('destCity'),fSales=ofPicked('sales'),fCreator=ofPicked('creator');
  const fPaid=ofPicked('paidBySender'),fPayer=ofPicked('payer');
  const fPip=ordersMode==='courier'?[]:ofPicked('postip');   // ИП для Почты; «-» — не указан
  // партнёр: по привязке заказа, а если её нет — по названию, которое показано в гриде (у заказов из заявки partner_id часто пуст)
  const parNames=fPar.length?new Set((S.partners||[]).filter(p=>fPar.includes(p.id)).map(p=>normName(p.name))):null;
  // статус курьера, курьер и статусы KET — по несколько значений (07.12.2026, как в Fullfilment)
  const bar0=ordersMode==='baraholka';
  const cSt=bar0?[]:ordersCstPicked();        // id статусов курьера; «-none» — без статуса
  const cNo=bar0?[]:ofPicked('cno');          // номера курьеров; «-» — не назначен
  const cnoKey=v=>typeof inbCourierKey==='function'?inbCourierKey(v):String(v||'').trim();
  const cNoK=cNo.map(cnoKey);
  const kSend=ofPicked('ksend'),kKz=bar0?[]:ofPicked('kkz');   // коды KET; «-none» — статуса нет
  const kPost=(bar0||ordersMode==='courier')?[]:ofPicked('kpost');     // названия статуса почты; «-» — нет
  const xChk=bar0?[]:ofPicked('xcheck'),xCtl=bar0?[]:ofPicked('xcontrol');   // статус проверки / контроля; пусто = «В работе»
  const fSize=bar0?[]:ofPicked('size');       // размер пакета; «-» — не указан
  const fKps=ofPicked('kps');                 // статус оплаты Pay; карта статусов — js/32
  if(fKps.length&&typeof kpsAllReady==='function'&&!kpsAllReady('orders'))kpsAllLoad('orders').then(ok=>{if(ok&&$('orderTable'))drawOrders();});
  return ordersDateScopedList().filter(o=>{
    if(stAct.length&&!stAct.includes(o.status_id))return false;
    if(pickSt.length&&!pickSt.includes(orderPickupStatusId(o,pkMapF)))return false;
    if(cSt.length&&!(o.courier_status_id?cSt.includes(o.courier_status_id):cSt.includes('-none')))return false;
    if(cNo.length){const _n=String(o.courier_no||'').trim();if(!(_n?cNoK.includes(cnoKey(_n)):cNo.includes('-')))return false;}
    if(kSend.length){const _v=o.ket_send_status==null?'':String(o.ket_send_status);if(!(_v===''?kSend.includes('-none'):kSend.includes(_v)))return false;}
    if(kKz.length){const _v=o.ket_status_kz==null?'':String(o.ket_status_kz);if(!(_v===''?kKz.includes('-none'):kKz.includes(_v)))return false;}
    if(kPost.length){const _v=String(o.post_status||'').trim();if(!(_v===''?kPost.includes('-'):kPost.includes(_v)))return false;}
    if(xChk.length&&!xChk.includes(extraStatusEff('check',o)||'-none'))return false;
    if(xCtl.length&&!xCtl.includes(extraStatusEff('control',o)||'-none'))return false;
    if(fKps.length&&!fKps.includes(kpsStatusOf('orders',o.id)||'none'))return false;
    if(fSize.length){const _z=String(o.size||'').trim().toUpperCase();if(!(_z?fSize.includes(_z):fSize.includes('-')))return false;}
    if(fDel.length&&!fDel.includes(o.delivery_id))return false;
    // Партнёр: по части названия, без учёта регистра. Сверяем с тем же названием,
    // что показано в гриде (своё поле заказа, а если пусто — отправитель): у заказов,
    // созданных пачкой из заявки, partner_id часто не заполнен.
    if(fPar.length&&!(fPar.includes(o.partner_id)||parNames.has(normName(orderPartnerLabel(o)))))return false;
    // диапазон даты забора
    const pd=(o.pickup_date||'').slice(0,10);
    if(of.pickFrom&&(!pd||pd<of.pickFrom))return false;
    if(of.pickTo&&(!pd||pd>of.pickTo))return false;
    // диапазон даты доставки
    const dd=(o.deliver_date||'').slice(0,10);
    if(!carryDayHit(o,of.delFrom,of.delTo)){
      if(of.delFrom&&(!dd||dd<of.delFrom))return false;
      if(of.delTo&&(!dd||dd>of.delTo))return false;}
    // 22.12.2026 (слово владельца, жалоба Жаннат): курьерский заказ, который склад ещё НЕ принял, при отборе по дате
    // доставки не показывается — посылки у нас нет, хотя дата и статус курьера на нём стоят. Над таблицей — сколько
    // скрыто и кнопка «Показать» (ordersUnsortedNote). Принял склад — заказ сразу появляется.
    if((of.delFrom||of.delTo)&&!of.showUnsorted&&!o.sorted_at&&!o.picked_at&&isCourierDelivery(o.delivery_id)){_ordUnsortedHidden++;return false;}
    // диапазон даты оплаты (в Барахолке кнопки нет — и отбора нет)
    if(of.payFrom||of.payTo){const py=String(o.pay_date||'').slice(0,10);
      if(of.payFrom&&(!py||py<of.payFrom))return false;
      if(of.payTo&&(!py||py>of.payTo))return false;}
    // фильтр незаполненных полей: показать заказы, где выбранное поле пустое
    // заполненность: заказ подходит, если выполнено ЛЮБОЕ из отмеченных условий (orderMissingMatch)
    if(fMiss.length&&!fMiss.some(m=>orderMissingMatch(o,m)))return false;
    if(fPCity.length&&!fPCity.includes(o.pickup_city_id))return false;
    if(fDCity.length&&!fDCity.includes(o.courier_city_id))return false;
    if(fSales.length&&!fSales.includes(o.sales_id))return false;
    // «— не записан —» — значение «-»
    if(fCreator.length){const cb=(o.created_by_name||'').trim();if(!(cb?fCreator.includes(cb):fCreator.includes('-')))return false;}
    // оплата отправителем: отмечены оба варианта — это все заказы
    if(fPaid.length===1&&(fPaid[0]==='yes')!==!!o.paid_by_sender)return false;
    // «Кто оплачивает»: любой из отмеченных вариантов
    if(fPayer.length&&!fPayer.some(x=>orderMatchesPayer(o,x)))return false;
    if(fPip.length&&!fPip.includes(o.post_ip_id||'-'))return false;
    if(lSet&&!orderListKeys(o).some(k=>lSet.has(k)))return false;
    if(q){
      const hay=[o.code,o.track,o.client,phoneDisplay(o.phone),o.phone,o.sender,o.address,o.index,(o.partner_id&&pnMap.get(o.partner_id))||''].join(' ').toLowerCase().replace(/\s+/g,' ');
      // поиск по телефону — устойчивый к формату ввода (с +7/8 впереди, с пробелами/скобками или просто цифрами)
      const qDigits=q.replace(/\D/g,'');
      const phoneDigits=(o.phone||'').replace(/\D/g,'');
      const qDigitsNorm=(qDigits.length===11&&(qDigits[0]==='7'||qDigits[0]==='8'))?qDigits.slice(1):qDigits;
      const matchByPhone=qDigitsNorm.length>=5&&phoneDigits.includes(qDigitsNorm);
      if(!hay.includes(q)&&!matchByPhone)return false;
    }
    return true;
  }).sort(ordersCompare);
}
// Курьер, который забирает заказ: он назначен на карточку забора, не на сам заказ.
function orderPickupCourierName(o){
  if(!o||!o.pickup_id||typeof S==='undefined')return '';
  const p=(S.pickups||[]).find(x=>x.id===o.pickup_id);
  if(!p||!p.courier_id)return '';
  return ((S.couriers||[]).find(c=>c.id===p.courier_id)||{}).fio||'';
}
function ordersCompare(a,b){
  const byText=(left,right)=>{
    const emptyL=!left, emptyR=!right;
    if(emptyL!==emptyR)return emptyL?1:-1;
    return ordersSort.dir*String(left).localeCompare(String(right),'ru',{sensitivity:'base',numeric:true});
  };
  /* СОРТИРОВКА ПО ЛЮБОМУ ЗАГОЛОВКУ (просьба владельца 07.12.2026: «в Jyldam и фулфилменте при нажатии на колонку
     чтобы от а до я»). Раньше сортировались только «Отправитель» и «Курьер заборщик». Нажатие на заголовок:
     А→Я, второе — Я→А, третье — как было (свежие сверху). Пустые значения всегда в конце. */
  const col=ordersSort.col;
  if(col){
    const v=ordersSortVal(a,col),w=ordersSortVal(b,col);
    let c;
    if(typeof v==='number'||typeof w==='number'){
      const ev=(v==null||v===''),ew=(w==null||w==='');
      c=ev!==ew?(ev?1:-1):(ev?0:ordersSort.dir*(v-w));
    }else c=byText(v||'',w||'');
    if(c)return c;
  }
  return (b.created_at||'').localeCompare(a.created_at||'');
}
// значение заказа для сортировки по колонке грида
// название «ИП для Почты» заказа — колонка грида Барахолки (08.12.2026)
function orderPostIpName(o){const ip=o&&o.post_ip_id?(S.post_ips||[]).find(x=>x.id===o.post_ip_id):null;return ip?String(ip.name||''):'';}
function ordersSortVal(o,col){
  const xs=id=>{const s=id&&(S.extraStatuses||[]).find(x=>x.id===id);return s?String(s.name||''):'';};
  switch(col){
    case 'sender':return o.sender||'';
    case 'postip':return orderPostIpName(o);
    case 'courier':return orderPickupCourierName(o);
    case 'id':return String(o.code||'');
    case 'pickdate':return String(o.pickup_date||'');
    case 'deldate':return String(o.deliver_date||'');
    case 'paydate':return String(o.pay_date||'').slice(0,10);
    case 'client':return o.client||'';
    case 'phone':return String(o.phone||'').replace(/\D/g,'').slice(-10);
    case 'weight':{const n=parseFloat(o.weight);return isNaN(n)||!n?null:n;}
    case 'delivery':return o.delivery_id?String(deliveryName(o.delivery_id)||''):'';
    case 'city':return isCourierDelivery(o.delivery_id)?String(courierCityName(o.courier_city_id)||''):'';
    case 'address':return o.address||'';
    case 'sum':{const n=+orderSum(o);return isNaN(n)?null:n;}
    case 'payer':{const t=senderPayCell(o).replace(/<[^>]*>/g,'');return t==='—'?'':t;}
    case 'track':return String(o.track||'');
    case 'st':{const s=o.status_id&&orderStatusObj(o.status_id);return s?String(s.name||''):'';}
    case 'pickup':{const p=o.pickup_id&&(S.pickups||[]).find(x=>x.id===o.pickup_id);const s=p&&p.status_id&&statusObj(p.status_id);return s?String(s.name||''):'';}
    case 'ksend':return o.ket_send_status==null||o.ket_send_status===''?'':String(ketSendLabel(o.ket_send_status));
    case 'kkz':return o.ket_status_kz==null||o.ket_status_kz===''?'':String(ketKzLabel(o.ket_status_kz));
    case 'kpost':return String(o.post_status||'');
    case 'cstatus':return xs(o.courier_status_id);
    case 'xcheck':return xs(extraStatusEff('check',o));
    case 'xcontrol':return xs(extraStatusEff('control',o));
    case 'size':{const r={S:1,M:2,L:3}[String(o.size||'').toUpperCase()];return r||null;}      // S → M → L, без размера — в конце
    case 'cno':return typeof inbCourierName==='function'?inbCourierName(o.courier_no):String(o.courier_no||'');
  }
  return '';
}
let editingOrderId=null; // id заказа в режиме строчного редактирования

// выгрузка отфильтрованных заказов в Excel (колонки как в гриде)

// печать бланков «5 нысан - форма 5» для почтовых заказов — генерируется прямо в браузере (pdf-lib),
// одним PDF со всеми выбранными заказами подряд. Шаблон встроен как base64 (см. MAIL_LABEL_TEMPLATE_B64 выше).
let _mailLabelAssets=null;
// подгружаем скрипт динамически (один раз) — используется для pdf-lib/fontkit, которые нужны только
// при печати бланков/накладных, поэтому не должны тормозить обычную загрузку сайта каждый раз
function loadScriptOnce(src){
  return new Promise((resolve,reject)=>{
    if(document.querySelector(`script[src="${src}"]`)){resolve();return;}
    const s=document.createElement('script');
    s.src=src;s.onload=()=>resolve();s.onerror=()=>reject(new Error('Не удалось загрузить '+src));
    document.head.appendChild(s);
  });
}
async function ensurePdfLib(){
  if(window.PDFLib&&window.fontkit)return;
  await Promise.all([
    loadScriptOnce('https://unpkg.com/pdf-lib@1.17.1/dist/pdf-lib.min.js'),
    loadScriptOnce('https://unpkg.com/@pdf-lib/fontkit@1.1.1/dist/fontkit.umd.min.js'),
  ]);
}
/* ---- НАСТРОЙКИ БЛАНКА КАЗПОЧТЫ ----
   Раньше данные отправителя были ВПЕЧАТАНЫ в PDF-шаблон: сменить ИП, адрес или номер
   договора можно было только заменой файла. Теперь шаблон чистый (assets/mail-label-blank.pdf,
   получен из исходного удалением этих надписей), а значения рисуются отсюда.
   Значения по умолчанию — ровно те, что стояли в старом бланке: если таблицы ещё нет или
   она недоступна, бланк напечатается как раньше, а не пустым. */
const MAIL_LABEL_DEFAULTS={
  sender:'ТОО QP Service (ИП Ахитова Гульшарат)',
  from_addr:'г.Астана, Филиал “ИЛЦ ЮГ”, улица А185, здание 13',
  support:'Номер тех. поддержки:+7 (705) 927-57-07',
  index_code:'010009',
  contract:'Договор № 10004943-2024-191272 25.01.2024 г',
  payment_code:'5652',
};
let _mailLabelSettings=null;
// Поля, которые можно задать у конкретного ИП (справочник «ИП для Почты»).
// Так же устроено у KET: там таблица «Настройки отправителей», и при выборе ИП
// данные бланка меняются. У нас выбор ИП уже есть — в карточке почтового заказа.
/* Сумма прописью для бланка: «2000 (две тысячи тенге 00 тиын)».
   Тысячи и единицы — женского рода («одна тысяча», «две тысячи»), как принято
   в денежных суммах. Тиын всегда две цифры. */
const _NUM_0_19_F=['ноль','одна','две','три','четыре','пять','шесть','семь','восемь','девять','десять',
  'одиннадцать','двенадцать','тринадцать','четырнадцать','пятнадцать','шестнадцать','семнадцать','восемнадцать','девятнадцать'];
const _NUM_0_19_M=_NUM_0_19_F.slice();_NUM_0_19_M[1]='один';_NUM_0_19_M[2]='два';
const _NUM_TENS=['','','двадцать','тридцать','сорок','пятьдесят','шестьдесят','семьдесят','восемьдесят','девяносто'];
const _NUM_HUNDREDS=['','сто','двести','триста','четыреста','пятьсот','шестьсот','семьсот','восемьсот','девятьсот'];
function _numTriad(n,fem){
  const words=[];
  const h=Math.floor(n/100), t=Math.floor((n%100)/10), u=n%10;
  if(h)words.push(_NUM_HUNDREDS[h]);
  if(t>1){words.push(_NUM_TENS[t]);if(u)words.push((fem?_NUM_0_19_F:_NUM_0_19_M)[u]);}
  else if(t===1)words.push(_NUM_0_19_M[10+u]);
  else if(u)words.push((fem?_NUM_0_19_F:_NUM_0_19_M)[u]);
  return words.join(' ');
}
// правильное окончание: 1 тысяча, 2-4 тысячи, 5-20 тысяч
function _plural(n,one,few,many){
  const n10=n%10,n100=n%100;
  if(n10===1&&n100!==11)return one;
  if(n10>=2&&n10<=4&&(n100<12||n100>14))return few;
  return many;
}
function amountInWords(sum){
  const total=Math.max(0,Math.round((+sum||0)*100));
  const tenge=Math.floor(total/100), tiyn=total%100;
  const parts=[];
  const mil=Math.floor(tenge/1000000), th=Math.floor((tenge%1000000)/1000), rest=tenge%1000;
  if(mil){parts.push(_numTriad(mil,false),_plural(mil,'миллион','миллиона','миллионов'));}
  if(th){parts.push(_numTriad(th,true),_plural(th,'тысяча','тысячи','тысяч'));}
  if(rest)parts.push(_numTriad(rest,false));
  if(!parts.length)parts.push('ноль');
  return `${parts.join(' ')} тенге ${String(tiyn).padStart(2,'0')} тиын`;
}
// как на бланке: число, затем прописью в скобках
function amountForLabel(sum){
  const t=Math.round(+sum||0);
  return `${t.toLocaleString('ru-RU')} (${amountInWords(sum)})`;
}

const MAIL_LABEL_KEYS=['sender','from_addr','support','index_code','contract','payment_code'];
// данные бланка для одного заказа: сначала поля выбранного ИП, чего нет — общие настройки
function mailLabelCfgFor(order,common){
  const ip=(order&&order.post_ip_id)?(S.post_ips||[]).find(x=>x.id===order.post_ip_id):null;
  const out=Object.assign({},common);
  if(ip){
    // «приставка» + название ИП складываются в строку «От кого», как в KET
    // вид как на бланке KET (сверено с его живым бланком 05.12.2026): «ТОО QP Service (ИП Бэтмен)»
    const lpf=(ip.label_prefix||'').trim(),lnm=(ip.name||'').trim();
    const sender=lpf&&lnm?`${lpf} (${lnm})`:(lpf||lnm);
    if(sender)out.sender=sender;
    MAIL_LABEL_KEYS.forEach(k=>{if(k!=='sender'&&ip[k]!=null&&String(ip[k]).trim())out[k]=String(ip[k]).trim();});
  }
  return out;
}
async function loadMailLabelSettings(force){
  if(_mailLabelSettings&&!force)return _mailLabelSettings;
  try{
    const {data}=await sb.from('mail_label_settings').select('*').eq('id','default').maybeSingle();
    _mailLabelSettings=Object.assign({},MAIL_LABEL_DEFAULTS,data||{});
  }catch(e){
    console.error('loadMailLabelSettings',e);
    _mailLabelSettings=Object.assign({},MAIL_LABEL_DEFAULTS);
  }
  return _mailLabelSettings;
}
async function saveMailLabelSettings(row){
  const {error}=await sb.from('mail_label_settings').upsert(Object.assign({id:'default'},row));
  if(error){console.error('saveMailLabelSettings',error);toast('Ошибка: '+error.message);return false;}
  _mailLabelSettings=null;   // перечитаем при следующей печати
  return true;
}

async function loadMailLabelAssets(){
  if(_mailLabelAssets)return _mailLabelAssets;
  await ensurePdfLib();
  // бланк лежит отдельным файлом и качается только при печати — раньше он был вшит сюда
  // строкой base64 на 158 КБ и грузился у всех при каждом открытии сайта
  // Чистый бланк: без впечатанных данных отправителя — их рисуем из настроек.
  // Исходный assets/mail-label-template.pdf оставлен рядом как образец «как было».
  const templateBytes=new Uint8Array(await fetch('assets/mail-label-blank.pdf?v=53c2b074').then(r=>r.arrayBuffer()));
  const [regularBytes,boldBytes]=await Promise.all([
    fetch('https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf/ttf/DejaVuSans.ttf').then(r=>r.arrayBuffer()),
    fetch('https://cdn.jsdelivr.net/npm/dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf').then(r=>r.arrayBuffer()),
  ]);
  _mailLabelAssets={templateBytes,regularBytes,boldBytes};
  return _mailLabelAssets;
}
// вписывает текст в ограниченную ширину — если не влезает целиком, уменьшает размер шрифта (не обрезает текст)
function drawFitText(page,text,x,y,maxWidth,font,size){
  if(!text)return;
  let s=size;
  while(s>6&&font.widthOfTextAtSize(text,s)>maxWidth)s-=0.5;
  page.drawText(text,{x,y,size:s,font});
}
// перенос длинного текста на несколько строк (по словам), друг под другом — вместо сжатия в одну строку.
// yTop — Y самой верхней строки, дальше идём вниз. Если после maxLines текст не влез — последняя строка
// сжимается по ширине (drawFitText), чтобы уж точно не выехать за пределы поля.
function drawWrappedText(page,text,x,yTop,maxWidth,font,size,lineHeight,maxLines){
  if(!text)return;
  const words=String(text).split(/\s+/).filter(Boolean);
  const lines=[];
  let cur='',i=0;
  while(i<words.length&&lines.length<maxLines-1){
    const test=cur?cur+' '+words[i]:words[i];
    if(font.widthOfTextAtSize(test,size)<=maxWidth){cur=test;i++;}
    else if(cur){lines.push(cur);cur='';}
    else{cur=words[i];i++;} // одно слово шире maxWidth — всё равно кладём, drawFitText сожмёт при отрисовке
  }
  if(cur)lines.push(cur);
  // все оставшиеся (не поместившиеся) слова — в последнюю строку целиком, она сожмётся по ширине при отрисовке
  const rest=words.slice(i).join(' ');
  if(rest)lines.push(lines.length?lines.pop()+' '+rest:rest);
  lines.slice(0,maxLines).forEach((line,idx)=>{
    const y=yTop-idx*lineHeight;
    if(idx===lines.length-1)drawFitText(page,line,x,y,maxWidth,font,size);
    else page.drawText(line,{x,y,size,font});
  });
}
// общая генерация PDF со бланками — принимает уже нормализованный список {client,address,phone,amount}
// Штрих-код номера ШПИ картинкой для вставки в PDF. Рисуем настоящий Code128 — тот же,
// что печатает сама Казпочта, — библиотекой JsBarcode, она уже подключена в index.html и
// используется для кодов заказов. Самодельные «полоски по цифрам» сканером не читаются.
// Кэшируем: в одной печати часто десятки бланков, и каждый раз рисовать заново незачем.
const _barcodePngCache=new Map();
function barcodePngBytes(code,height){
  const h=height||60;
  const key=code+'|'+h;
  if(_barcodePngCache.has(key))return _barcodePngCache.get(key);
  if(!window.JsBarcode)return null;
  try{
    const cv=document.createElement('canvas');
    JsBarcode(cv,code,{format:'CODE128',width:2,height:h,displayValue:false,margin:0});
    const dataUrl=cv.toDataURL('image/png');
    const bin=atob(dataUrl.split(',')[1]);
    const bytes=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);
    _barcodePngCache.set(key,bytes);
    return bytes;
  }catch(e){console.error('штрих-код',e);return null;}
}
// штрих-код на бланке — 58×30 мм, тот же размер, что и на этикетке 100×150:
// так просил владелец, и в миллиметрах это и проверяется
const A4_BC_W=58*72/25.4, A4_BC_H=30*72/25.4;
// Товар на бланке: первая строка стоит правее подписи «Товар:» и короче остальных. Раскладываем по словам в заданные
// ширины строк; не поместилось — пробуем шрифт помельче, а если и так не влезло, последняя строка кончается «…»
// (сжимать весь хвост в одну строку нельзя — выходит нечитаемо мелко).
// (17.12.2026) Число строк — сколько влезает до «Кімге»: чем мельче шрифт, тем больше строк (widths — ширины строк,
// последняя повторяется; room — высота от первой строки до последней, пт).
function mailLabelGoodsLines(text,font,sizes,widths,room){
  const words=String(text||'').split(' ').filter(Boolean);
  const wBase=widths;
  for(let si=0;si<sizes.length;si++){
    const size=sizes[si],lines=[];let i=0;
    const lh=room?size+1.1:10.5, n=room?Math.floor(room/lh+1e-6)+1:wBase.length;
    widths=[];for(let k=0;k<n;k++)widths.push(wBase[Math.min(k,wBase.length-1)]);
    for(let li=0;li<widths.length&&i<words.length;li++){
      let line='';
      for(;i<words.length;i++){const t=line?line+' '+words[i]:words[i];if(line&&font.widthOfTextAtSize(t,size)>widths[li])break;line=t;}
      lines.push(line);
    }
    if(i>=words.length)return {size,lines,lh};
    if(si===sizes.length-1){
      let last=lines[lines.length-1]+' …';const w=widths[lines.length-1];
      while(last.length>2&&font.widthOfTextAtSize(last,size)>w){const t=last.replace(/\s*…$/,''),k=t.lastIndexOf(' ');last=(k>0?t.slice(0,k):t.slice(0,-2)).replace(/[\s,]+$/,'')+' …';}
      lines[lines.length-1]=last;return {size,lines,lh};
    }
  }
  return {size:sizes[0],lines:[]};
}
async function generateMailLabelsPdf(items,opts){
  if(typeof kpFillAddr==='function')await kpFillAddr(items);
  await ensurePdfLib();
  if(!window.PDFLib){toast('Библиотека PDF не загрузилась — проверьте интернет и обновите страницу');return null;}
  const {PDFDocument,rgb}=PDFLib;
  const assets=await loadMailLabelAssets();
  const templateDoc=await PDFDocument.load(assets.templateBytes);
  const outDoc=await PDFDocument.create();
  outDoc.registerFontkit(window.fontkit);
  const common=await loadMailLabelSettings();   // общие данные отправителя
  const font=await outDoc.embedFont(assets.regularBytes,{subset:true});
  const fontBold=await outDoc.embedFont(assets.boldBytes,{subset:true});
  for(const it of items){
    const [page]=await outDoc.copyPages(templateDoc,[0]);
    outDoc.addPage(page);
    const {height:h}=page.getSize();
    const yOf=top=>h-top;
    // 1) данные отправителя: у выбранного в заказе ИП, иначе общие настройки.
    const cfg=mailLabelCfgFor(it.order,common);
    // Закрашивать больше нечего: в чистом шаблоне этих строк нет.
    drawFitText(page,cfg.sender||'',96,yOf(156),248,font,12);   // до x≈344: правее начинается подпись правой колонки
    drawFitText(page,cfg.from_addr||'',96,yOf(190),340,font,12);
    drawFitText(page,cfg.support||'',96,yOf(204),340,font,12);
    drawFitText(page,cfg.index_code||'',196,yOf(220),120,font,11);
    drawFitText(page,cfg.contract||'',65,yOf(351),330,font,11);
    // «КОД ПЛАТЕЖА» и сам код — в исходном бланке это была одна строка
    page.drawText('КОД ПЛАТЕЖА',{x:264,y:yOf(126),size:16,font:fontBold});
    drawFitText(page,cfg.payment_code||'',480,yOf(126),90,fontBold,16);
    // 2) ОБЕ суммы — объявленной ценности и наложенного платежа — это одна и та же сумма
    // заказа, прописью: «2000 (две тысячи тенге 00 тиын)». В шаблоне обе строки были
    // напечатаны как «0 (ноль тенге 00 тиын)» — закрашиваем их и пишем свою.
    // Закрашивать не нужно: обе строки «0 (ноль тенге 00 тиын)» убраны из чистого шаблона
    // вместе с данными отправителя — иначе старый текст остаётся в файле под белым
    // прямоугольником и вылезает при копировании текста из PDF.
    // Правее x=666 стоит «теңге» из самого бланка — под него не залезаем.
    const sumText=amountForLabel(it.amount);
    // сумма и номер ШПИ — обычным шрифтом (просьба владельца 15.12.2026: жирный расплывается на термопринтере)
    drawFitText(page,sumText,470,yOf(142),193,font,10);
    drawFitText(page,sumText,470,yOf(167.5),193,font,10);
    // 3) Кому — линия поля: x 454–665, ширина ~200пт (не 360!)
    drawFitText(page,it.client||'',458,yOf(388),195,font,10);
    // 4) Куда — та же узкая ширина, обязательно переносим на несколько строк
    drawWrappedText(page,it.address||'',458,yOf(439),195,font,9.5,11,3);
    // 5) телефон (после "+") — та же колонка
    drawFitText(page,(it.phone||'').replace(/^\+/,''),468,yOf(477),175,font,10);
    // 6) индекс ПОЛУЧАТЕЛЯ (внизу справа) — из карточки заказа, а не из настроек отправителя
    drawFitText(page,it.index||'',560,yOf(507),100,font,11);
    // 6а) ТОВАР ЗАКАЗА — как в карточке («Название ×2, …»), между штрих-кодом и «Кому» (просьба владельца 08.12.2026)
    // (26.12.2026) На этикетке 100×150 для сканера (bcRaster) это место занимает сам штрих-код — раньше он закрывал
    // первые строки товара. Там товар пишется двумя строками НАД кодом (см. ниже, после белых полей).
    const goodsTop=!!(opts&&opts.bcRaster)&&!!String(it.track||'').trim();
    {const g=String(it.goods||'').replace(/\s+/g,' ').trim();
      if(g&&!goodsTop){page.drawText('Товар:',{x:404,y:yOf(327),size:9,font:fontBold});
        // место — от 327 до 363 пт сверху (ниже стоит «Кімге / Кому»)
        const gl=mailLabelGoodsLines(g,font,[9,8,7.5,7,6.5,6],[255,291],36);
        gl.lines.forEach((ln,k)=>drawFitText(page,ln,k?404:440,yOf(327+k*gl.lh),k?291:255,font,gl.size));}}
    // 7) НОМЕР ШПИ и штрих-код — правая колонка, вокруг поля «№ ШПИ».
    // Координаты сняты из самого шаблона, а не на глаз: подпись «№ ШПИ» стоит на 511/219,
    // подписи штамп-квадрата — на 273 и 283. Номер ставим над подписью, код — под штампом,
    // ровно как на бланке, который печатает KET.
    const trackText=String(it.track||'').trim();
    if(trackText){
      // НОМЕР СТОИТ НА ЛИНЕЙКЕ, А НЕ ПЕРЕЧЁРКНУТ ЕЮ. Линейка поля «№ ШПИ» лежит на
      // 208.5 пт от верха (замерено по отрисованному бланку, не на глаз), а база текста
      // стояла на 211 — то есть линия проходила сквозь нижнюю треть цифр. База 206.5
      // ставит номер ровно над линией с зазором в 2 пт.
      drawFitText(page,trackText,470,yOf(206.5),195,font,11);
      const png=barcodePngBytes(trackText,140);   // выше обычного: код стал крупным
      if(png){
        try{
          const img=await outDoc.embedPng(png);
          // КВАДРАТ «оттиск ПШ места приема» УБРАН (просьба владельца 21.10.2026), и на
          // его месте стоит штрих-код 58×30 мм. Закрашиваем квадрат вместе с его двумя
          // подписями: без самого квадрата они повисли бы ни при чём. Рамка бланка на
          // x≈699 не затрагивается — иначе в ней осталась бы дыра.
          page.drawRectangle({x:512,y:yOf(292),width:128,height:72,color:rgb(1,1,1)});
          // на этикетке 100×150 бланк ужат в 0,61 — код 58 мм выходил 35 мм; там он во всю колонку (232 пт, ~50 мм на этикетке)
          // ЭТИКЕТКА 100×150 ДЛЯ СКАНЕРА (bcRaster), 26.12.2026 — код ШИРЕ: на почте код 58 мм (полоса 3 точки) не
          // читали. Место — 415×84 пт A4: от x=282 до рамки, от 254 до 338 пт сверху; на этикетке это 89×18 мм,
          // полоса 4 точки (0,5 мм), сам код 78 мм, пустые поля по 5,5 мм (mailBcOverlay, js/04). Границы сняты с
          // отрисованного бланка: левее x=300 в строке 238–246 стоит «тенге», ниже 342 — текст договора (до x≈340),
          // выше 222 — подпись «№ ШПИ». Шире некуда.
          // opts.bcW — ширина кода на листе, пт (лист A4 из двух бланков: 208 пт → 52 мм после ужатия в 0,707).
          const rs=!!(opts&&opts.bcRaster);
          const bw=rs?415:(opts&&opts.bcW)?opts.bcW:(opts&&opts.wideBc)?232:A4_BC_W,bh=rs?84:A4_BC_H;
          // по центру правой колонки (она идёт от 455 до 699)
          const bx=rs?697-bw:455+(244-bw)/2,by=rs?yOf(338):yOf(226)-bh;
          // ТИХОЕ ПОЛЕ: по краям штрих-кода сканеру нужна пустая полоса (без неё код не читается)
          page.drawRectangle(rs?{x:bx,y:by,width:bw,height:bh,color:rgb(1,1,1)}:{x:Math.max(457,bx-12),y:by,width:Math.min(697,bx+bw+12)-Math.max(457,bx-12),height:bh,color:rgb(1,1,1)});
          if(opts&&opts.bcRaster){
            // этикетка для термопринтера: код рисуется уже по точкам принтера (pdfRasterize → mailBcOverlay),
            // иначе при переводе в картинку полоски выходят неровными и сканер код не видит
            (opts.bcRaster[outDoc.getPageCount()-1]=opts.bcRaster[outDoc.getPageCount()-1]||[]).push({code:trackText,ax0:bx,ax1:bx+bw,ay0:by,ay1:by+bh});
          }else{
            page.drawImage(img,{x:bx,y:by,width:bw,height:bh});
          }
        }catch(e){console.error('вставка штрих-кода',e);}
      }
    }
    // товар на этикетке для сканера — две строки над штрих-кодом (между подписью «№ ШПИ» и кодом), во всю ширину места
    if(goodsTop){const g=String(it.goods||'').replace(/\s+/g,' ').trim();
      if(g){page.drawText('Товар:',{x:304,y:yOf(237),size:9,font:fontBold});
        const gl=mailLabelGoodsLines(g,font,[9,8,7.5,7,6.5,6],[355,391],10.5);
        gl.lines.forEach((ln,k)=>drawFitText(page,ln,k?304:340,yOf(237+k*gl.lh),k?391:355,font,gl.size));}}
  }
  return await outDoc.save();
}
async function openOrDownloadPdf(bytes,filename){
  const blob=new Blob([bytes],{type:'application/pdf'});
  const url=URL.createObjectURL(blob);
  const win=window.open(url,'_blank');
  if(!win){ // всплывающие окна заблокированы браузером — скачиваем файлом вместо открытия вкладки
    const a=document.createElement('a');a.href=url;a.download=filename;a.click();
  }
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
// данные заказа для бланка — одно место, из него берут и массовая печать, и «Сортировка»
function mailLabelItems(orders){
  return orders.map(o=>({
    order:o,   // нужен, чтобы взять данные выбранного ИП
    track:o.track||o.kz_code||'',
    order:{post_ip_id:o.post_ip_id||null},   // данные отправителя на бланке — по ИП заказа
    client:o.client,address:o.address,index:o.index||'',
    // Пустой телефон не форматируем: phoneDisplay('') возвращает одинокий «+».
    // На бланк он и раньше не попадал (drawFitText пустое не рисует, да и «+» там
    // напечатан самой формой Казпочты), а вот в списке «Сортировки» показывался.
    phone:(String(o.phone||'').replace(/\D/g,'')
      ?(typeof phoneDisplay==='function'?phoneDisplay(o.phone):o.phone):''),
    amount:orderSum(o),
    weight:o.weight,   // на этикетке 100×150 есть поле «Вес»
    goods:typeof orderGoodsText==='function'?(orderGoodsText(o)||''):'',   // состав заказа, если он есть
  }));
}
// ================= ЭТИКЕТКА 100×150 ММ ДЛЯ ТЕРМОПРИНТЕРА =================
// Своя разметка, а НЕ повёрнутый A4 (как было до 21.10.2026). Причина — просьба
// владельца: «бланк почты сделай в таком формате, штрих-код 58×30, кому, ну и главное
// данные пусть сверху полей стоят верно, не съезжающие». Прежний способ брал готовый
// A4-бланк и клал его на этикетку с масштабом 0.608 и поворотом: поля формы при этом
// обрезались, подписи оставались от A4, а значения стояли по координатам, снятым с
// того бланка, — то есть «съезжали» относительно полей тем сильнее, чем длиннее текст.
//
// ГЛАВНОЕ В НОВОЙ РАЗМЕТКЕ: позиции не зашиты числами, а считаются КУРСОРОМ сверху
// вниз. Каждое поле возвращает Y, на котором закончилось, и следующее начинается от
// него. Поэтому длинный адрес не наезжает на соседнее поле, а подпись и значение не
// могут разойтись: они рисуются из одной точки.
const LABEL_W=283.464567, LABEL_H=425.19685;   // 100×150 мм в пунктах
const LBL_MM=72/25.4;                          // миллиметр в пунктах
const LBL_BC_W=58*LBL_MM, LBL_BC_H=30*LBL_MM;  // штрих-код 58×30 мм — размер задал владелец
const LBL_M=10;                                // поля этикетки
function lblRule(page,rgb,x,y,w){
  page.drawLine({start:{x,y},end:{x:x+w,y},thickness:0.6,color:rgb(0.72,0.72,0.72)});
}
function lblCap(page,font,rgb,x,y,t){
  page.drawText(t,{x,y,size:6.5,font,color:rgb(0.42,0.42,0.42)});
}
// одно поле: подпись сверху, значение под ней, линия под значением.
// Высота поля ПОСТОЯННА (lines строк), даже если текст короче, — тогда соседние поля
// стоят на своих местах у всех заказов подряд, а не пляшут от длины адреса.
function lblField(page,fonts,rgb,x,y,w,caption,value,opts){
  opts=opts||{};
  const size=opts.size||10, lines=opts.lines||1, lineH=opts.lineH||(size+2.5);
  const f=opts.bold?fonts.bold:fonts.reg;
  lblCap(page,fonts.reg,rgb,x,y,caption);
  const vTop=y-size-2;
  if(lines>1)drawWrappedText(page,value||'',x,vTop,w,f,size,lineH,lines);
  else drawFitText(page,value||'',x,vTop,w,f,size);
  const bottom=vTop-(lines-1)*lineH-3;
  lblRule(page,rgb,x,bottom,w);
  return bottom-9;
}
async function generateThermalLabelsPdf(items){
  await ensurePdfLib();
  if(!window.PDFLib){toast('Библиотека PDF не загрузилась — проверьте интернет и обновите страницу');return null;}
  const {PDFDocument,rgb}=PDFLib;
  const assets=await loadMailLabelAssets();   // нужны шрифты с кириллицей
  const out=await PDFDocument.create();
  out.registerFontkit(window.fontkit);
  const fonts={
    reg:await out.embedFont(assets.regularBytes,{subset:true}),
    bold:await out.embedFont(assets.boldBytes,{subset:true}),
  };
  const common=await loadMailLabelSettings();
  const X=LBL_M, CW=LABEL_W-LBL_M*2, half=(CW-10)/2;
  for(const it of items){
    const page=out.addPage([LABEL_W,LABEL_H]);
    const cfg=mailLabelCfgFor(it.order,common);
    let y=LABEL_H-LBL_M-7;
    // шапка: слева форма, справа код платежа
    lblCap(page,fonts.reg,rgb,X,y,'АДРЕСНЫЙ ЯРЛЫК · форма 5');
    const pay=String(cfg.payment_code||'').trim();
    if(pay){
      const t='КОД ПЛАТЕЖА '+pay;
      page.drawText(t,{x:X+CW-fonts.bold.widthOfTextAtSize(t,10),y:y-1.5,size:10,font:fonts.bold});
    }
    y-=12;
    // штрих-код 58×30 мм и номер ШПИ под ним — то, что читает почта
    const track=String(it.track||'').trim();
    if(track){
      const png=barcodePngBytes(track,140);   // выше обычного: тут код крупный
      if(png){
        try{
          const img=await out.embedPng(png);
          page.drawImage(img,{x:(LABEL_W-LBL_BC_W)/2,y:y-LBL_BC_H,width:LBL_BC_W,height:LBL_BC_H});
        }catch(e){console.error('штрих-код на этикетке',e);}
      }
      y-=LBL_BC_H+12;
      page.drawText(track,{x:(LABEL_W-fonts.bold.widthOfTextAtSize(track,13))/2,y,size:13,font:fonts.bold});
      y-=6;
      lblRule(page,rgb,X,y,CW);
      y-=12;
    }
    // ПОЛУЧАТЕЛЬ — он здесь главный, поэтому крупнее всего и сразу под кодом
    y=lblField(page,fonts,rgb,X,y,CW,'Кімге / КОМУ',it.client||'',{size:12,bold:true});
    y=lblField(page,fonts,rgb,X,y,CW,'Қайда / КУДА',it.address||'',{size:9.5,lines:3,lineH:11});
    const yPhone=lblField(page,fonts,rgb,X,y,half,'Телефон',it.phone||'',{size:10});
    const yIndex=lblField(page,fonts,rgb,X+half+10,y,half,'Индекс',it.index||'',{size:11,bold:true});
    y=Math.min(yPhone,yIndex)-2;
    // ОТПРАВИТЕЛЬ — из настроек бланка (или полей выбранного ИП), как и на A4
    y=lblField(page,fonts,rgb,X,y,CW,'Кімнен / ОТ КОГО',cfg.sender||'',{size:9});
    y=lblField(page,fonts,rgb,X,y,CW,'Қайдан / ОТКУДА',
      [cfg.from_addr,cfg.index_code?('индекс '+cfg.index_code):''].filter(Boolean).join(', '),
      {size:8.5,lines:2,lineH:10});
    // обе денежные строки — одна и та же сумма заказа прописью, как на A4
    const sum=amountForLabel(it.amount);
    y=lblField(page,fonts,rgb,X,y,CW,'Сумма объявленной ценности',sum,{size:8});
    y=lblField(page,fonts,rgb,X,y,CW,'Сумма наложенного платежа',sum,{size:8});
    const yW=lblField(page,fonts,rgb,X,y,half,'Салмағы / Вес, кг',it.weight?fmtWeight(it.weight):'',{size:9});
    const supp=String(cfg.support||'').replace(/^[^:]*:\s*/,'');
    const yS=lblField(page,fonts,rgb,X+half+10,y,half,'Тех. поддержка',supp,{size:9});
    y=Math.min(yW,yS);
    // договор и предупреждение — всегда у нижнего края, не зависят от длины адреса
    drawFitText(page,cfg.contract||'',X,LBL_M+14,CW,fonts.reg,7.5);
    const warn='НЕЛЬЗЯ ВСКРЫВАТЬ ДО ОПЛАТЫ Н/П';
    page.drawText(warn,{x:(LABEL_W-fonts.bold.widthOfTextAtSize(warn,9))/2,y:LBL_M+2,size:9,font:fonts.bold});
  }
  return await out.save();
}
// A4, ПОВЁРНУТЫЙ НА ЭТИКЕТКУ 100×150 — это и есть формат 'label' (с 21.10.2026 снова
// он: на почте ждут форму 5, а термопринтер должен печатать её один в один). Числа сняты
// из образца владельца: масштаб 0.608..., сдвиг -9.75/-32.42, поворот 90°. Замерено по
// готовой странице: 100.0×150.0 мм, содержимое с полями 3.2–3.4 мм, печатное не обрезано.
const LABEL_SCALE=0.60834861;
const LABEL_DX=-9.7529932, LABEL_DY=-32.4233243;
async function a4LabelsToThermal(a4Bytes){
  await ensurePdfLib();
  if(!window.PDFLib)return null;
  const {PDFDocument,degrees}=PDFLib;
  const src=await PDFDocument.load(a4Bytes);
  const out=await PDFDocument.create();
  const pages=src.getPages().map((_,i)=>i);
  const embedded=await out.embedPages(src.getPages());
  for(const i of pages){
    const page=out.addPage([LABEL_W,LABEL_H]);
    // drawPage у pdf-lib сначала сдвигает, потом поворачивает, потом масштабирует,
    // поэтому сдвиг образца (он в повёрнутой системе) переносится в x/y так:
    page.drawPage(embedded[i],{
      x:LABEL_W-LABEL_DY, y:LABEL_DX,
      xScale:LABEL_SCALE, yScale:LABEL_SCALE, rotate:degrees(90),
    });
  }
  return await out.save();
}
// бланки для «своих» заказов (Заказы → Почтовая доставка)
// fmt: 'a4' (по умолчанию) или 'label' — этикетка 100×150 для термопринтера
async function printMailLabelsPdf(orders,fmt){
  const items=mailLabelItems(orders);
  /* ФОРМАТЫ ПЕЧАТИ:
       'a4' (по умолчанию) — бланк Казпочты, лист A4 альбомный;
       'label'             — ТОТ ЖЕ бланк, но страницей 100×150 мм: термопринтер
                             печатает его один в один, без «подогнать по размеру»;
       'label-own'         — своя компактная разметка (generateThermalLabelsPdf).
     По умолчанию для этикетки берём именно бланк Казпочты: на почте ждут форму 5,
     и все правки по ней (квадрат, штрих-код 58×30, номер на линии) живут в одном
     месте — в A4. Своя разметка оставлена рядом: она крупнее и читается лучше,
     включается одним словом. */
  if(fmt==='label-own'){
    const own=await generateThermalLabelsPdf(items);
    if(own){await openOrDownloadPdf(own,'Бланки_100x150.pdf');toast(`Готово: бланков ${orders.length}`);return;}
    toast('Не удалось собрать этикетки — печатаю бланк');
  }
  let bytes=await generateMailLabelsPdf(items,fmt==='label'?{wideBc:true}:null);
  if(!bytes)return;
  if(fmt==='label'){
    const conv=await a4LabelsToThermal(bytes);
    if(!conv)toast('Не удалось перевести в 100×150 — печатаю A4');
    else bytes=conv;
  }
  await openOrDownloadPdf(bytes,fmt==='label'?'Бланки_100x150.pdf':'Бланки_почта.pdf');
  toast(`Готово: бланков ${orders.length}`);
}

// ==================== ЛИСТ A4 ИЗ ДВУХ БЛАНКОВ ====================
// Раньше два бланка на листе получали вручную: в диалоге печати выставляли A5 и
// «2 страницы на листе». Для автоматической печати из «Сортировки» диалога нет,
// поэтому лист собираем сами.
//
// Бланк — A4 альбомный (841.89×595.28). Уменьшенный в 0.7071 раза он становится
// A5 альбомным, и два таких ровно укладываются в A4 книжный. Масштаб считаем из
// размеров самой страницы, а не числом: если шаблон когда-нибудь заменят на
// другой формат, лист всё равно соберётся правильно.
async function composeTwoUpPdf(singleBytes){
  const {PDFDocument,rgb}=PDFLib;
  const src=await PDFDocument.load(singleBytes);
  const out=await PDFDocument.create();
  const embedded=await out.embedPdf(src,src.getPageIndices());
  const A4W=595.276,A4H=841.89,HALF=A4H/2;
  for(let i=0;i<embedded.length;i+=2){
    const page=out.addPage([A4W,A4H]);
    for(let k=0;k<2;k++){
      const em=embedded[i+k];if(!em)break;
      const sc=Math.min(A4W/em.width,HALF/em.height);
      page.drawPage(em,{
        x:(A4W-em.width*sc)/2,
        y:(k===0?HALF:0)+(HALF-em.height*sc)/2,   // первый бланк сверху, второй снизу
        xScale:sc,yScale:sc,
      });
    }
    // линия реза — лист режут пополам, на глаз середину не поймать
    page.drawLine({start:{x:0,y:HALF},end:{x:A4W,y:HALF},thickness:0.5,color:rgb(0.7,0.7,0.7),dashArray:[5,5]});
  }
  return await out.save();
}
// готовый лист (или несколько) по списку заказов — по два бланка на лист
async function buildMailLabelSheet(orders){
  // (26.12.2026) бланк на листе ужат в 0,707 — код 58 мм выходил 41 мм (полоса 0,26 мм). Рисуем его 208 пт:
  // на листе это 52 мм, полоса 0,33 мм, пустые поля по 4,5 мм.
  const single=await generateMailLabelsPdf(mailLabelItems(orders),{bcW:208});
  if(!single)return null;
  return await composeTwoUpPdf(single);
}
// Печать без новой вкладки: PDF кладём в невидимый iframe и печатаем оттуда.
// Именно здесь Chrome, запущенный с ключом --kiosk-printing, печатает молча,
// без диалога — ради этого всё и затевалось.
// В Safari печать PDF из iframe работает не всегда, поэтому рядом в «Сортировке»
// оставлена кнопка «Открыть PDF» — запасной путь через обычную вкладку.
function printPdfBytes(bytes){
  return new Promise(resolve=>{
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    const fr=document.createElement('iframe');
    fr.style.cssText='position:fixed;right:0;bottom:0;width:1px;height:1px;border:0;opacity:0';
    fr.onload=()=>{
      let ok=true;
      try{fr.contentWindow.focus();fr.contentWindow.print();}
      catch(e){ok=false;console.error('печать бланка',e);}
      // окно печати держит iframe, убирать сразу нельзя — чистим с запасом
      setTimeout(()=>{URL.revokeObjectURL(url);fr.remove();},120000);
      resolve(ok);
    };
    fr.onerror=()=>{URL.revokeObjectURL(url);fr.remove();resolve(false);};
    fr.src=url;
    document.body.appendChild(fr);
  });
}
// бланки для входящих заказов КЕТ (Заказы → Заказы КЕТ)
// позиции бланка для заказов Fullfilment — их же берёт архив «Реестр Казпочты по ИП» (js/45)
function inboundMailLabelItems(orders){
  return orders.map(o=>({
    track:o.track||o.kz_code||'',
    order:{post_ip_id:o.post_ip_id||null},   // данные отправителя на бланке — по ИП заказа
    client:o.client,address:o.address,index:o.index||'',
    phone:typeof inbPhoneOut==='function'?inbPhoneOut(o.phone,o):'',      // не администратору — последние 4 цифры, как на бланке KET
    amount:inbTotalSum(o)||0,                // «Сумма итого» — её платит получатель
    goods:(typeof inbGoodsText==='function'?inbGoodsText(o):'')||String(o.offer||'').trim(),   // товар — как в карточке заказа
  }));
}
async function printInboundMailLabelsPdf(orders){
  const items=inboundMailLabelItems(orders);
  const bytes=await generateMailLabelsPdf(items);
  if(!bytes)return;
  await openOrDownloadPdf(bytes,'Бланки_KET_почта.pdf');
  toast(`Готово: бланков ${orders.length}`);
}

// товарная накладная для курьерских заказов КЕТ — рисуем с нуля (не поверх шаблона), формат A5-подобный,
// одна накладная на страницу. Правки по запросу: после товара — магазин/партнёр (не «КС-3»), без номера
// курьера, шапка — «Jyldam Logistics».
async function generateWaybillsPdf(items){
  await ensurePdfLib();
  if(!window.PDFLib){toast('Библиотека PDF не загрузилась — проверьте интернет и обновите страницу');return null;}
  const {PDFDocument,rgb}=PDFLib;
  const assets=await loadMailLabelAssets(); // тот же кэш шрифтов с кириллицей, шаблон бланка тут не нужен
  const outDoc=await PDFDocument.create();
  outDoc.registerFontkit(window.fontkit);
  const font=await outDoc.embedFont(assets.regularBytes,{subset:true});
  const fontBold=await outDoc.embedFont(assets.boldBytes,{subset:true});
  const W=420,H=595; // примерно A5
  const BC_W=164.4,BC_H=113.4; // 58×40мм в pt (1мм = 2.8346pt) — размер штрихкода сверху, как просили
  for(const it of items){
    const page=outDoc.addPage([W,H]);
    let y=H-24;
    const line=(dy)=>{y-=dy;};
    // штрихкод заказа сверху, 58×40мм, по центру — рисуем полосками по символам штрих-кода заказа (orderNo)
    const bcX=(W-BC_W)/2;
    const code=String(it.orderNo||'');
    const barCount=Math.max(code.length,1);
    const gap=1.2;
    const barW=(BC_W-gap*(barCount-1))/barCount;
    let bx=bcX;
    for(let i=0;i<barCount;i++){
      const ch=code.charCodeAt(i%code.length)||48;
      const w=barW*(0.5+((ch%5)/5)*0.5); // ширина полоски "пляшет" по символу — визуально как штрихкод
      page.drawRectangle({x:bx,y:y-BC_H,width:w,height:BC_H,color:rgb(0,0,0)});
      bx+=barW+gap;
    }
    line(BC_H+18);
    // номер по центру под штрихкодом
    {const tw=fontBold.widthOfTextAtSize(code,11);page.drawText(code,{x:(W-tw)/2,y,size:11,font:fontBold});}
    line(24);
    // шапка
    page.drawText('Jyldam Logistics',{x:32,y,size:18,font:fontBold});
    line(30);
    page.drawLine({start:{x:32,y:y+6},end:{x:W-32,y:y+6},thickness:0.7,color:rgb(.7,.7,.7)});
    line(20);
    page.drawText(`Товарная накладная № ${it.orderNo}`,{x:32,y,size:12,font:fontBold});
    line(24);
    page.drawText('Курьерская служба',{x:32,y,size:9,font,color:rgb(.45,.45,.45)});
    drawFitText(page,'Jyldam Logistics',180,y,W-32-180,fontBold,10);
    line(18);
    page.drawText('Покупатель',{x:32,y,size:9,font,color:rgb(.45,.45,.45)});
    drawFitText(page,it.client||'—',180,y,W-32-180,font,10);
    line(18);
    page.drawText('Телефон',{x:32,y,size:9,font,color:rgb(.45,.45,.45)});
    drawFitText(page,it.phone||'—',180,y,W-32-180,font,10);
    line(18);
    page.drawText('Адрес',{x:32,y,size:9,font,color:rgb(.45,.45,.45)});
    drawWrappedText(page,it.address||'—',180,y,W-32-180,font,9.5,12,3);
    // оцениваем, на сколько строк перенёсся адрес (максимум 3), чтобы правильно сдвинуть таблицу ниже
    const addrLines=Math.min(3,Math.max(1,Math.ceil((it.address||'').length/40)));
    line(10+addrLines*12);
    // таблица товаров
    const tableTop=y;
    page.drawRectangle({x:32,y:tableTop-20,width:W-64,height:20,color:rgb(.94,.94,.94)});
    page.drawText('№ заказа',{x:36,y:tableTop-14,size:8.5,font:fontBold});
    page.drawText(`Товар (${it.shop||'—'})`,{x:110,y:tableTop-14,size:8.5,font:fontBold});
    page.drawText('Сумма',{x:W-90,y:tableTop-14,size:8.5,font:fontBold});
    let ty=tableTop-34;
    page.drawText(it.orderNo,{x:36,y:ty,size:9,font});
    const compLines=(it.composition&&it.composition.length?it.composition:['—']);
    compLines.forEach((cl,idx)=>{
      drawFitText(page,cl,110,ty-idx*13,W-90-110-8,font,8.5);
    });
    page.drawText(it.amountText||'0 тг.',{x:W-90,y:ty,size:9,font});
    const tableBottom=ty-Math.max(1,compLines.length)*13-6;
    page.drawRectangle({x:32,y:tableBottom,width:W-64,height:tableTop-tableBottom,borderColor:rgb(.75,.75,.75),borderWidth:0.7});
    y=tableBottom-30;
    page.drawText('Отпустил _____________________',{x:32,y,size:9,font});
    page.drawText('Получил _____________________',{x:W/2+10,y,size:9,font});
  }
  return await outDoc.save();
}
/* КУРЬЕРСКИЙ БЛАНК CPA — «Товарная накладная QP Express» по образцу владельца (05.12.2026, js/47-nakladnaya-qp.js).
   Прежняя накладная (generateWaybillsPdf выше) оставлена в коде, но из CPA больше не вызывается. */
// данные накладных QP Express по заказам Fullfilment (их берут печать накладных и архив курьерской доставки, js/45)
async function inboundWaybillItems(orders){
  if(typeof inbEnsureItems==='function')await inbEnsureItems(orders);   // состав заказов не с этой страницы
  refreshInboundLookups();
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  return orders.map(o=>{
    const lines=inboundItemsFor(o.id).map(it=>{
      const p=it.product_id?(S.products||[]).find(x=>x.id===it.product_id):null;
      return {name:p?p.name:(it.ket_sku||'?'),qty:it.qty};
    });
    const shop=inboundOrderShopLabel(o);
    // ссылка на сертификат — из карточки партнёра CPA (первого, у кого она заполнена)
    const pids=typeof inboundOrderShopIds==='function'?inboundOrderShopIds(o):[];
    const cert=pids.map(id=>(S.warehouse_partners||[]).find(x=>x.id===id)).filter(x=>x&&String(x.cert_url||'').trim())[0];
    const dd=typeof inbDeliveryDay==='function'?inbDeliveryDay(o):'';
    return {
      no:o.code||'',orderNo:o.external_id||String(o.id).slice(0,8),
      created:o.created_at?fmtDateTime(o.created_at):'',
      city:o.ket_delivery||o.city||'',
      courier:String(o.courier_no||'').trim(),
      client:o.client||'',note:o.comment||'',
      shop:(shop==='—'||shop==='ещё не привязан')?'':shop,
      lines,amount:inbTotalSum(o)||0,
      delivDate:dd?fmtDate(dd):'',
      certUrl:cert?String(cert.cert_url).trim():'',
    };
  });
}
async function printInboundWaybillsPdf(orders){
  const items=await inboundWaybillItems(orders);
  const bytes=await generateQpWaybillsPdf(items);
  if(!bytes)return;
  await openOrDownloadPdf(bytes,'Накладные_QP_Express.pdf');
  toast(`Готово: накладных ${orders.length}`);
}

// ===== РЕЕСТР КАЗПОЧТЫ: выгрузка Барахолки (21.10.2026) =====
// В Барахолке выгрузка — НЕ колонки грида, а готовый реестр Казпочты: тот самый файл,
// который и так ходит между нами и почтой. Строки 1-7 — шапка, строка 8 — названия
// столбцов, данные с 9-й. Шапка ПОСТОЯННАЯ (просьба владельца: «шапка с 1-8 должна
// быть всегда одинаковая везде»), столбцы — ровно те одиннадцать, что есть в файле;
// ничего сверх них из заказа не тянем. Значения сверены с «Кенжехан2 9р115 21.10.26».
const BAR_REG = {
  napravlenie:1,            // Направление
  vid:3,                    // Вид РПО
  ctg:3,                    // Категория РПО
  sender:'ТОО QP Service (ИП Бэтмен)', // Отправитель
  region:1,                 // Регион назначения
  ops:'010000',             // Индекс ОПС места приема — строкой, ведущий ноль
  dea:'10004943-2024-191272', // Номер договора
  deaDate:'25.01.2024',     // Дата договора
  kontragent:'279900.000856', // Контрагент
  bin:'190140026589',       // БИН
  manager:'75747498',       // колонка «Менеджер» — одна и та же во всех строках реестра
  qty:1,                    // колонка «К-во» — в реестре единица у каждой строки
};
// ширина столбцов по САМОМУ СОДЕРЖИМОМУ, а не числом на глаз: у заказов адрес бывает
// и в сорок знаков, и в сто, и подбирать ширину руками значит каждый раз растягивать
// столбцы в Excel. Считаем по всем строкам листа, включая шапку.
function xlsxAutoCols(aoa,min,max){
  const w=[];
  (aoa||[]).forEach(r=>(r||[]).forEach((v,i)=>{
    const len=String(v==null?'':v).length;
    if(!(w[i]>=len))w[i]=len;
  }));
  return w.map(n=>({wch:Math.min(max||60,Math.max(min||6,(n||0)+2))}));
}
const BAR_REG_COLS=['№ п.п','ФИО','Индекс','Адрес','ШПИ','Вес','Сумма объявленной ценности','Сумма нал. Платежа','К-во','Телефон','Менеджер'];
// телефон в реестре записан с восьмёрки: 87762980260, а у нас лежит 77762980260
function barRegPhone(ph){
  const d=String(ph||'').replace(/\D/g,'');
  if(d.length<10)return '';
  return '8'+d.slice(-10);
}
// сумма для реестра: у партнёров с тарифом 0 в самом заказе ноль, а настоящая цена
// доставки лежит в условной выручке (раздел 5f) — в реестр Казпочты должна уйти ОНА,
// иначе наложенный платёж уедет нулевым. То же правило, что при отправке в KET.
function barRegSum(o){
  return Number(orderSum(o))||Number(o.order_sum_orig)||'';
}
/* КНИГА РЕЕСТРА ОТДЕЛЬНО ОТ СКАЧИВАНИЯ: ту же самую книгу берёт рассылка «Реестр
   партнёра» (js/21-whatsapp.js) — она складывает файл в хранилище и шлёт партнёру ссылку.
   Разойдись они, партнёр получал бы один файл, а склад выгружал другой. */
function barRegistryWorkbook(rows,opts){
  /* `noHead` — реестр БЕЗ шапки, только таблица (просьба владельца 22.10.2026: «когда
     партнёру отправляем реестр по рассылке, верхнюю шапку им не отправляй»). В шапке
     лежат НАШИ реквизиты — номер договора, БИН, контрагент, отправитель, — и партнёру
     они ни к чему. Складская выгрузка шапку сохраняет: это документ для Казпочты. */
  const noHead=!!(opts&&opts.noHead);
  /* ТУ ЖЕ КНИГУ собирает «Реестр Казпочты по ИП» (js/45-reestr-pochty.js, 05.12.2026) — формат у почты один.
     Его отличия передаются опциями и на реестр Барахолки не влияют:
       reg       — поля шапки поверх BAR_REG (отправитель с ИП, категория РПО, индекс ОПС);
       noManager — без колонки «Менеджер»;  noTotal — без строки «итог» в конце;
       map может вернуть и manager — номер менеджера KET для своей строки;
       map       — как из строки достать поля (у заказов CPA трек лежит в kz_code, вес считается по товарам). */
  const R=Object.assign({},BAR_REG,(opts&&opts.reg)||{});
  const noMgr=!!(opts&&opts.noManager);
  const cols=noMgr?BAR_REG_COLS.filter(c=>c!=='Менеджер'):BAR_REG_COLS.slice();
  const get=(opts&&opts.map)||(o=>({client:o.client,index:o.index,address:o.address,track:o.track,weight:parseWeight(o.weight),sum:barRegSum(o),phone:o.phone}));
  // Индекс и ШПИ — СТРОКАМИ: у индекса бывает ведущий ноль (021500), числом он
  // превратился бы в 21500 — ровно та беда, которую при загрузке реестра чиним обратно.
  // числа шапки (направление, вид, категория, регион, всего РПО) — ТЕКСТОМ: в Excel они встают по левому краю,
  // как название отправителя (просьба владельца 08.12.2026); в реестре самого KET все ячейки тоже текст
  const T=v=>v==null?'':String(v);
  const aoa=noHead?[cols.slice()]:[
    ['Направление',T(R.napravlenie),'','','Номер договора',R.dea],
    ['Вид РПО',T(R.vid),'','','Дата договора',R.deaDate],
    ['Категория РПО',T(R.ctg),'','','Контрагент',R.kontragent],
    ['Отправитель',R.sender,'','','БИН',R.bin],
    ['Регион назначения',T(R.region)],
    ['Индекс ОПС места приема',T(R.ops)],
    ['Всего РПО',T(rows.length)],
    cols.slice(),
  ];
  let total=0;
  rows.forEach((o,i)=>{
    const r=get(o);
    const w=r.weight;
    const sum=r.sum;
    if(sum)total+=Number(sum)||0;
    const line=[
      i+1,
      r.client||'',
      String(r.index||''),
      r.address||'',
      String(r.track||''),
      w||'',
      sum,
      sum,
      R.qty,
      r.phoneText!=null?r.phoneText:barRegPhone(r.phone),
    ];
    if(!noMgr)line.push(r.manager!=null?r.manager:R.manager);
    aoa.push(line);
  });
  // строка «итог» — как в присланном реестре: подпись в колонке объявленной ценности,
  // сумма в колонке наложенного платежа
  // noTotal — без неё: в реестре, который KET отдаёт почте, строки «итог» нет (js/45)
  if(!(opts&&opts.noTotal)){
    aoa.push([]);
    aoa.push(['','','','','','','итог',total]);
  }
  /* РЕКВИЗИТЫ ОТПРАВИТЕЛЯ (ИП) — блоком ПОСЛЕ заказов (07.12.2026): почта просит реквизиты ИП по отправлениям,
     а в шапке реестра их нет. Шапка и таблица остаются как в образце почты строка в строку; блок идёт через
     пустую строку в конце, как раньше шла строка «итог». Значения — СТРОКАМИ (ИИН бывает с ведущим нулём).
     opts.bank — [[подпись, значение], …]; собирает kpRegBank (js/45). В реестр партнёру (noHead) не идёт. */
  const bank=(!noHead&&opts&&Array.isArray(opts.bank))?opts.bank.filter(x=>x&&String(x[1]==null?'':x[1]).trim()):[];
  if(bank.length){
    aoa.push([]);
    aoa.push(['Реквизиты отправителя']);
    bank.forEach(x=>aoa.push([String(x[0]),String(x[1]).trim()]));
  }
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols']=xlsxAutoCols(aoa,7,60);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'srirmam'); // имя листа как в реестре
  return wb;
}
/* ДВА РЕЕСТРА ПО КАТЕГОРИИ РПО (правило владельца 05.12.2026): категория 4 — заказы с наложенным платежом
   (сумма заказа больше нуля), категория 3 — заказы «по нулю». В одном файле они идти не должны. В реестре
   «по нулю» обе суммы — ноль: цена доставки из order_sum_orig туда НЕ подставляется, иначе почта взяла бы
   её с получателя, хотя платит отправитель. Реестр партнёру в WhatsApp (js/21) этим не затронут. */
async function exportBaraholkaRegistry(rows){
  const paid=rows.filter(o=>Number(orderSum(o))>0),zero=rows.filter(o=>!(Number(orderSum(o))>0));
  // реквизиты ИП, названного в шапке реестра Барахолки («ТОО QP Service (ИП Бэтмен)»), — из справочника «ИП для Почты»
  const barBank=typeof kpRegBankBySender==='function'?kpRegBankBySender(BAR_REG.sender):null;
  const wbPaid=paid.length?barRegistryWorkbook(paid,{reg:{ctg:4}}):null;
  const wbZero=zero.length?barRegistryWorkbook(zero,{reg:{ctg:3},
    map:o=>({client:o.client,index:o.index,address:o.address,track:o.track,weight:parseWeight(o.weight),sum:0,phone:o.phone})}):null;
  /* ТОЛЬКО РЕЕСТР (просьба владельца 10.12.2026: «пусть скачивается реестр именно для Барахолки»).
     С 08.12 здесь качался архив с бланками и упаковочным листом — теперь только файлы реестра (кат. 4 и кат. 3),
     листы оформлены для печати (шрифт 10, строка 13, альбомная, 1 × 6) помощником xlsPrintBytes из js/45. */
  if(typeof xlsPrintBytes==='function'&&typeof kpDownloadBytes==='function'){
    const tm=typeof kpTime==='function'?kpTime():new Date().toTimeString().slice(0,8).replace(/:/g,'-'),stamp=localToday()+'_'+tm;   // время в имени: Excel не открывает две книги с одним именем
    const XLS='application/vnd.ms-excel';
    if(wbPaid)kpDownloadBytes(xlsPrintBytes(wbPaid),`Реестр_Барахолка_кат4_${stamp}_${paid.length}.xls`,XLS);
    if(wbZero){
      if(wbPaid)await new Promise(r=>setTimeout(r,450));   // браузеры глотают загрузки, идущие вплотную
      kpDownloadBytes(xlsPrintBytes(wbZero),`Реестр_Барахолка_кат3_${stamp}_${zero.length}.xls`,XLS);
    }
    toast(paid.length&&zero.length?`Выгружено два реестра: с наложенным платежом (кат. 4) — ${paid.length}, по нулю (кат. 3) — ${zero.length}`
      :`Выгружено в реестр заказов: ${rows.length} · категория ${paid.length?4:3}`,6000);
    return;
  }
  if(wbPaid)XLSX.writeFile(wbPaid,`Реестр_Барахолка_кат4_${localToday()}.xls`,{bookType:'biff8'});
  if(wbZero){
    if(wbPaid)await new Promise(r=>setTimeout(r,450));   // браузеры глотают загрузки, идущие вплотную
    XLSX.writeFile(wbZero,`Реестр_Барахолка_кат3_${localToday()}.xls`,{bookType:'biff8'});
  }
  toast(paid.length&&zero.length?`Выгружено два реестра: с наложенным платежом (кат. 4) — ${paid.length}, по нулю (кат. 3) — ${zero.length}`
    :`Выгружено в реестр заказов: ${rows.length} · категория ${paid.length?4:3}`,6000);
}

/* ДОГРУЗИТЬ ЗАКАЗЫ ЗА ОКНО ДАТ ПРЯМО ИЗ БАЗЫ (24.10.2026).

   Зачем: грид рисует из `S.orders`, а это СНИМОК на момент загрузки вкладки плюс то,
   что донёс Realtime. Заказы, заведённые позже кем-то другим, в памяти могут не
   появиться вовсе — вкладка в фоне, сеть мигнула (раздел 8r). На экране это незаметно:
   список просто короче, чем на самом деле.

   Поймано на живом случае: менеджер выбрал 23–24 число, выгрузил реестр, и в файл не
   попали заказы, заведённые после 12:08 — то есть после того, как открылась его вкладка.
   Для реестра, который уходит в Казпочту и партнёру, это хуже всего: недостача видна
   только на почте.

   `S._heavyLoaded` здесь НЕ помогает и проверять его нельзя: он означает «вся история
   подъехала», а не «данные свежие». Поэтому запрашиваем всегда.

   Границы считаем по МЕСТНОМУ времени: `new Date('2026-10-23T00:00:00')` без Z
   разбирается как местная полночь, а в базе `created_at` лежит по Гринвичу — тот самый
   сдвиг, из-за которого фильтр «Создан» подтягивал соседний день (раздел 8яо). */
async function ordersRefreshCreatedRange(from,to){
  if(!from&&!to)return 0;
  const gte=new Date((from||to)+'T00:00:00').toISOString();
  const lte=new Date((to||from)+'T23:59:59.999').toISOString();
  if(!S.orders)S.orders=[];
  const byId=new Map(S.orders.map(o=>[String(o.id),o]));
  let added=0;
  for(let page=0;page<20;page++){   // 20 000 строк — в окне на несколько дней больше не бывает
    const {data,error}=await sb.from('orders').select('*')
      .gte('created_at',gte).lte('created_at',lte)
      .order('created_at',{ascending:false}).range(page*1000,page*1000+999);
    if(error){console.error('orders range',error);return -1;}
    const rows=data||[];
    rows.forEach(r=>{
      const k=String(r.id), had=byId.get(k);
      if(had)Object.assign(had,r);            // заодно освежаем статусы — их мог сменить робот
      else{S.orders.push(r);byId.set(k,r);added++;}
    });
    if(rows.length<1000)break;
  }
  return added;
}

async function exportOrdersToExcel(){
  if(!window.XLSX){toast('Библиотека Excel ещё загружается, попробуйте снова');return;}
  // Барахолка выгружается реестром Казпочты, а не колонками грида — и ПЕРЕД выгрузкой
  // список сверяется с базой, иначе в реестр попадёт только то, что знает вкладка.
  if(ordersMode==='baraholka'){
    toast('Сверяю список с базой…',1500);
    const added=await ordersRefreshCreatedRange(of.createFrom,of.createTo);
    const fresh=filteredOrders();
    if(!fresh.length){toast('Нет заказов для выгрузки');return;}
    await exportBaraholkaRegistry(fresh);
    if(added>0){
      toast(`В список добавилось ${added} — их завели, пока вкладка была открыта`,7000);
      renderOrders(ordersMode);
    }else if(added<0){
      toast('Не удалось свериться с базой — в реестре только то, что видно на экране',8000);
    }
    return;
  }
  const rows=filteredOrders(); // те же данные и фильтры, что в гриде
  if(!rows.length){toast('Нет заказов для выгрузки');return;}
  const staff=isStaff();
  // заголовки колонок — как в таблице
  const data=rows.map(o=>{
    const city=isCourierDelivery(o.delivery_id)?courierCityName(o.courier_city_id):(o.city_id?cityName(o.city_id):'');
    const row={
      'ID':o.code||'',
      'Дата забора':o.pickup_date?fmtDate(o.pickup_date):'',
      'Дата доставки':o.deliver_date?fmtDate(o.deliver_date):'',
      'Дата оплаты':o.pay_date?fmtDate(o.pay_date):'',
      'Отправитель':o.sender||'',
      'Состав':orderGoodsText(o),
      ...(!ordersMode?{'Курьер заборщик':orderPickupCourierName(o)||''}:{}),
      'ФИО клиента':o.client||'',
      'Телефон':o.phone?phoneDisplay(o.phone):'',
      'Вес (кг)':fmtWeight(o.weight),
      'Размер пакета':o.size?((PACKAGE_SIZES[o.size]||{}).label||o.size):'',
      'Тип доставки':o.delivery_id?deliveryName(o.delivery_id):'',
      'Город':city||'',
      'Адрес':o.address||'',
      'Откуда забрали (физ. лицо)':o.fizlico_pickup_address||'',
      'Статус':o.status_id?((orderStatusObj(o.status_id)||{}).name||''):'',
      'Статус курьера':extraStatusName(o.courier_status_id),
      ...(orderXStatusReady()&&ordersMode!=='baraholka'?{'Статус проверки':extraStatusName(extraStatusEff('check',o)),'Статус контроля':extraStatusName(extraStatusEff('control',o))}:{}),
      'Курьер':orderCourierText(o.courier_no),
      'Статус отправки (KET)':orderKetStatusText(o,'send'),
      'Статус посылки (KET)':orderKetStatusText(o,'kz'),
      'Статус почты (KET)':o.post_status||'',
      'Трек-код':o.track||'',
      'Индекс':o.index||'',
      'Партнёр':o.partner_id?partnerName(o.partner_id):'',
      'Оплачено отправителем':o.paid_by_sender?'да':'нет',
    };
    // У заказа «Оплачено отправителем» в сумме заказа стоит 0 (получатель не платит), а цена
    // доставки лежит в order_sum_orig. В реестр пишем её (просьба владельца 03.12.2026):
    // иначе у таких заказов колонка пустая, и по файлу не видно, сколько должен партнёр.
    // Кто платит, видно по соседней колонке «Оплачено отправителем».
    if(staff)row['Стоимость (₸)']=orderSum(o)||(o.paid_by_sender?(+o.order_sum_orig||0):0)||'';
    return row;
  });
  const ws=XLSX.utils.json_to_sheet(data);
  // ширины колонок — по содержимому
  const cols=Object.keys(data[0]||{});
  ws['!cols']=xlsxAutoCols([cols].concat(data.map(r=>cols.map(c=>r[c]))),8,60);
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Заказы');
  // имя файла с датой и режимом
  const modeName=ordersMode==='courier'?'курьерская':ordersMode==='mail'?'почтовая':ordersMode==='today'?'сегодня':'все';
  const today=localToday();
  XLSX.writeFile(wb,`Заказы_${modeName}_${today}.xlsx`);
  toast(`Выгружено заказов: ${rows.length}`);
}
// выгрузка заказов КЕТ в Excel — принимает уже готовый список (с учётом выбора галочкой/фильтра)
async function exportInboundToExcel(rows){
  if(!window.XLSX){toast('Библиотека Excel ещё загружается, попробуйте снова');return;}
  if(!rows.length){toast('Нет заказов для выгрузки');return;}
  // «Товар» и «Вес» считаются по позициям заказа — у заказов не с этой страницы их надо дочитать
  const itemsOk=typeof inbEnsureItems==='function'?await inbEnsureItems(rows):true;
  refreshInboundLookups();
  // почтовые заказы партнёров с открытым номером (js/37: CPA_PHONE_OPEN_WP) — колонка «Телефон» есть и не у администратора,
  // заполнена только у таких заказов (23.12.2026)
  const phOpen=o=>typeof inbPhoneOpenFor==='function'&&inbPhoneOpenFor(o);
  const phAny=!isAdmin()&&rows.some(phOpen);
  const data=rows.map(o=>({
    'Внутренний ID':o.code||'',
    'Внешний ID партнёра':o.partner_ext_id||'',
    'Клиент':o.client||'',
    // номер клиента в CPA видит только администратор (04.12.2026) — и в файл он идёт только ему
    ...(isAdmin()?{'Телефон':o.phone?phoneDisplay(o.phone):''}:(phAny?{'Телефон':(o.phone&&phOpen(o))?phoneDisplay(o.phone):''}:{})),
    'Индекс':typeof inbIdx==='function'?inbIdx(o):(o.index?String(o.index):''),
    'Трек-номер':o.kz_code||'',
    'Город':o.city||'',
    'Район города':typeof inbDistrictName==='function'?inbDistrictName(o):'',
    'Адрес':o.address||'',
    'Тип доставки':inboundDeliveryLabel(o),
    'Дата доставки':(typeof inbDeliveryDay==='function'&&inbDeliveryDay(o))?fmtDate(inbDeliveryDay(o)):'',
    'ИП':typeof inbIpName==='function'?inbIpName(o):(o.sender_ip||''),
    'Дата оплаты':o.pay_date?fmtDate(o.pay_date):'',
    'Комментарий':o.comment||'',
    'Админ логистики':o.logist_admin||'',
    'Статус курьера':extraStatusName(o.courier_status_id),
    'Номер курьера':o.courier_no||'',
    'Статус проверки':extraStatusName(extraStatusEff('check',o)),
    'Статус контроля':extraStatusName(extraStatusEff('control',o)),
    'Отправлен в нас. пункт получателя':o.sent_to_city_at?fmtDateTime(o.sent_to_city_at):'',
    'Магазин':inboundOrderShopLabel(o),
    'Товар':typeof inbGoodsText==='function'?inbGoodsText(o):'',
    'Вес, кг':typeof inbWeightKg==='function'?inbWeightKg(o):'',
    'Сумма':o.price!=null?o.price:'',
    'Сумма итого':o.total_price!=null?o.total_price:(o.price!=null?o.price:''),
    'Статус отправки':ketSendLabel(o.send_status),
    'Статус посылки':ketKzLabel(o.status_kz),
    'Дата «Упакован»':o.packed_at?fmtDateTime(o.packed_at):'',
    'Статус почты':o.post_status||'',
    'Звонковый статус':o.call_status!=null?ketCallLabel(o.call_status):'',
    'Привязка товара':o.match_status==='matched'?'привязан':'не привязан',
    'Склад списан':o.stock_written?'да':'нет',
    'Дата добавления':o.created_at?fmtDateTime(o.created_at):'',
  }));
  /* СОСТАВ КОЛОНОК ЗАВИСИТ ОТ ФИЛЬТРА «ТИП ДОСТАВКИ» (просьба владельца 02.12.2026). Реестр
     почтовых заказов уходит на почту, курьерских — курьерам, и служебные колонки там не нужны.
     Без фильтра типа доставки выгружается всё. «Источник» убран из выгрузки совсем.
     «Индекс» и «Вес» нужны почтовому реестру, в курьерском их нет; «Товар» есть всегда. */
  const DROP_SERVICE=['ИП','Дата оплаты','Комментарий','Админ логистики','Статус курьера','Номер курьера','Статус проверки',
    'Статус контроля','Отправлен в нас. пункт получателя','Статус почты','Звонковый статус','Привязка товара','Склад списан'];
  const dtype=(typeof inbFilter!=='undefined'&&inbFilter.delivery)||'';
  const drop=dtype==='mail'?['Город','Район города'].concat(DROP_SERVICE):dtype==='courier'?['Индекс','Трек-номер','Вес, кг'].concat(DROP_SERVICE):[];
  if(drop.length)data.forEach(r=>drop.forEach(k=>{delete r[k];}));
  const ws=XLSX.utils.json_to_sheet(data);
  const cols=Object.keys(data[0]||{});
  ws['!cols']=cols.map(c=>({wch:c==='Адрес'||c==='Товар'?28:(c==='Клиент'||c==='Магазин'?20:14)}));
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Заказы КЕТ');
  const today=localToday();
  XLSX.writeFile(wb,`Заказы_KET_${today}.xlsx`);
  toast(`Выгружено заказов: ${rows.length}`+(itemsOk?'':' · состав части заказов прочитать не удалось — «Товар» и «Вес» у них пустые'),itemsOk?undefined:6000);
}
/* Полоса над таблицей в режиме «Дубль». Без неё человек видит в гриде полсотни строк за
   чужие даты и не понимает, почему фильтры на них не действуют. Рисуется в самом гриде, а не
   в шапке: грид перерисовывается чаще, и полоса обязана исчезать вместе с режимом. */
function ordersDupBarHtml(n){
  if(!ordersDupIds)return '';
  return `<div class="dup-bar">🔁 <b>Дубли трек-кода</b> · заказов ${n} в ${ordersDupGroups} `
    +`${ordersDupGroups===1?'группе':'группах'} · ${ordersMode==='baraholka'?'Jyldam Almaty Baraholka':'Jyldam'}`
    +` · показаны за все даты, остальные фильтры сейчас не действуют`
    +`<button type="button" class="btn sm ghost" id="ordersDupOff">✕ Показать все заказы</button></div>`;
}
function bindOrdersDupOff(){
  const b=$('ordersDupOff');
  if(b)b.onclick=()=>{ordersDupIds=null;ordersDupGroups=0;renderOrders();};
}
function senderPayCell(o){
  if(!o||!o.paid_by_sender)return '—';
  const v=o.sender_pay_via||o._payChoice||'';
  if(v==='partner_self')return 'Партнёр, свои условия';
  if(v==='pickup_gold')return 'Kaspi Gold курьера';
  return '<span style="color:var(--rust)">не выбрано</span>';
}
/* ФИЛЬТРЫ «ЗАКАЗОВ» ПЕРЕЖИВАЮТ ОБНОВЛЕНИЕ СТРАНИЦЫ (просьба владельца 07.12.2026: «сделай так же в заказах
   Jyldam», вслед за Fullfilment — inbStateSave в js/15). Все фильтры грида (`of`) и размер страницы
   запоминаются в браузере отдельно на каждого сотрудника (localStorage, ключ с id сотрудника) и возвращаются
   при первом открытии грида после загрузки страницы. Объект `of` один на «Заказы», «Курьерскую», «Почтовую»
   и Барахолку — так же и запоминается. Правила те же, что в Fullfilment:
   · живут ORDERS_STATE_TTL_MS (12 часов); старше — грид открывается как обычно, с заказами за сегодня;
   · наступил другой день — даты возвращаются к умолчанию («Добавлен» — сегодня, остальные пустые);
   · «Сбросить» запоминается тоже; фильтр, скрытый сотруднику, не возвращается (ordersHiddenClear в renderOrders);
   · отмеченные галочками заказы, номер страницы и режим «Дубль» не возвращаются.
   Сохраняется при каждой отрисовке грида, если состояние изменилось, и при уходе со страницы — но только
   после того, как грид в этой загрузке страницы открывали. */
const ORDERS_STATE_TTL_MS=12*3600*1000;
const ORDERS_STATE_DATES=['pickFrom','pickTo','delFrom','delTo','createFrom','createTo','payFrom','payTo'];
let _ordersStateReady=false,_ordersStateLast='';
function ordersStateKey(){return S.me&&S.me.id?'ordersFilters:'+S.me.id:'';}
function ordersStateSave(force){
  if(!_ordersStateReady)return;
  if(typeof isAdmin==='function'&&isAdmin())return;   // администратору фильтры не запоминаются
  const k=ordersStateKey();if(!k)return;
  try{
    const f={};
    Object.keys(of).forEach(x=>{const v=of[x];f[x]=typeof v==='string'?v:(v==null?'':String(v));});
    if(f.q&&f.q.length>200)f.q='';
    const body=JSON.stringify({f,pp:ordersPerPage,day:localToday()});
    if(!force&&body===_ordersStateLast)return;
    _ordersStateLast=body;
    localStorage.setItem(k,JSON.stringify({at:Date.now(),day:localToday(),f,pp:ordersPerPage}));
  }catch(e){}
}
function ordersStateRestore(){
  if(_ordersStateReady)return false;
  _ordersStateReady=true;
  const k=ordersStateKey();if(!k)return false;
  let st=null;
  try{st=JSON.parse(localStorage.getItem(k)||'null');}catch(e){st=null;}
  if(!st||typeof st!=='object'||!st.f||typeof st.f!=='object')return false;
  const age=Date.now()-Number(st.at||0);
  if(!(age>=0&&age<ORDERS_STATE_TTL_MS)){try{localStorage.removeItem(k);}catch(e){}return false;}
  Object.keys(of).forEach(x=>{if(typeof st.f[x]==='string')of[x]=st.f[x];});
  if(st.day!==localToday()){
    const t=localToday();
    ORDERS_STATE_DATES.forEach(x=>{of[x]='';});
    of.createFrom=t;of.createTo=t;
  }
  ordersDateInit=true;       // даты уже выставлены — умолчание «сегодня» поверх них не ставится
  if(ORDERS_PAGE_SIZES.includes(st.pp))ordersPerPage=st.pp;
  ordersPage=1;
  return true;
}
window.addEventListener('pagehide',()=>{try{ordersStateSave(true);}catch(e){}});
// Администратор: каждый вход в Jyldam — все фильтры сняты, «Добавлен: сегодня»; фильтры не запоминаются
function ordersAdminDefaults(){
  if(typeof isAdmin!=='function'||!isAdmin())return;
  const t=localToday();
  Object.keys(of).forEach(k=>{of[k]='';});
  of.createFrom=t;of.createTo=t;
  _ordersStateReady=true;ordersDateInit=true;ordersPage=1;
  if(typeof ketSelected!=='undefined'){ketSelected.clear();ketSelectAll=false;}
}
/* КАССА КУРЬЕРА НАД СПИСКОМ (просьба владельца 07.12.2026: «в Jyldam так же, когда фильтруешь по курьеру, показывай
   инфу сверху, как в Fullfilment»). Когда в фильтре «Курьер» выбран курьер, над списком стоят те же карточки, что в
   шапке Fullfilment: касса выкупа, наличные, Kaspi Pay, без кассы и ЗП курьера — по заказам, которые сейчас в списке
   (со всеми фильтрами). Правила те же (функции из js/37): выкуп — статус курьера с отметкой «ОПЛ Общие» или
   «Считать выкупом»; вид кассы — из статуса, у «нал/безнал» — по вписанной курьером наличной части; ЗП — ставки
   «Зарплаты курьера» по статусу заказа, город — из карточки курьера, иначе «Город (курьерская)» заказа.
   Сумма заказа — сумма к оплате получателем (orderSum; у «оплачено отправителем» ноль). */
function ordersKassaOn(){
  return ordersMode!=='baraholka'&&isStaff()&&typeof inbPaidSt==='function'&&typeof orderCourierNoReady==='function'&&orderCourierNoReady();
}
function ordersKassaRate(o){
  if(typeof _inbRates==='undefined'||!_inbRates.map||!o.courier_status_id)return 0;
  const ck=inbCourierKey(o.courier_no);if(!ck)return 0;
  const cu=_inbCourierDir.find(c=>String(c.no)===ck);
  const city=inbCourierCityId(cu&&cu.city)||o.courier_city_id||'';
  return city?(_inbRates.map.get(o.courier_status_id+'|'+city)||0):0;
}
/* БЕЗ ФИЛЬТРОВ — КАРТИНА ДНЯ (жалоба владельца 07.12.2026: «нажимаю „Сбросить" — касса ничего не показывает,
   нет общей картины за сегодня»). После сброса в списке заказы, ДОБАВЛЕННЫЕ сегодня, — их ещё не доставляли,
   и касса по списку всегда ноль. Поэтому, когда фильтров нет (стоит только «Добавлен: сегодня»), карточки
   считаются не по списку, а по заказам раздела, которым статус курьера поставлен СЕГОДНЯ (рабочий день с 04:00,
   как в кабинете доставщика) — когда бы заказ ни добавили. Стоит любой фильтр — касса по списку, как раньше.
   Считается по заказам в памяти вкладки (окно истории — 7 дней, HIST_DAYS). */
function ordersKassaDayView(){
  if(activeOrdersFilterCount())return false;
  const t=localToday();
  return of.createFrom===t&&of.createTo===t;
}
function ordersKassaDayRows(){
  const st=typeof inbWorkDayStartMs==='function'?inbWorkDayStartMs():new Date(localToday()+'T00:00:00').getTime();
  // и почтовые, оплаченные сегодня («Статус отправки: Оплачен», дата оплаты — сегодня), просьба владельца 09.12.2026
  const today=localToday();
  const isMail=o=>{const d=(S.delivery||[]).find(x=>x.id===o.delivery_id);return !!d&&/почт/i.test(String(d.name||''));};
  return ordersScopedList().filter(o=>{
    if(String(o.ket_send_status==null?'':o.ket_send_status).trim()==='5'&&String(o.pay_date||'').slice(0,10)===today&&isMail(o))return true;
    if(!o.courier_status_id||!o.courier_status_at)return false;
    const t=new Date(o.courier_status_at).getTime();return !isNaN(t)&&t>=st;
  });
}
/* «ПО СТАТУСАМ КУРЬЕРА» В JYLDAM (09.12.2026, просьба владельца «сделай так же в Jyldam»): та же полоса, что под
   партнёрами Fullfilment (inbCstStripHtml), при «На доставке сегодня». Числа — по заказам списка БЕЗ фильтра статуса
   курьера (в памяти), нажатие ставит или снимает статус в фильтре «Статус курьера» (of.cstatus). */
function ordersCstPaint(){
  const el=$('ordersCst');if(!el)return;
  if(ordersMode==='baraholka'||typeof inbCstStripHtml!=='function'||!(typeof ordersOnDeliveryToday==='function'&&ordersOnDeliveryToday())){el.innerHTML='';return;}
  let base;const keep=of.cstatus;
  try{of.cstatus='';base=filteredOrders();}finally{of.cstatus=keep;}
  const m=new Map();base.forEach(o=>{const k=o.courier_status_id||'';m.set(k,(m.get(k)||0)+1);});
  const rows=[];rows.cst=[...m.entries()];
  el.innerHTML=inbCstStripHtml(rows,{pick:ordersCstPicked(),id:'ordCstStrip',force:true});
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-inbcst]');if(!b||!b.closest('#ordCstStrip'))return;
  e.preventDefault();e.stopPropagation();
  const id=b.getAttribute('data-inbcst')||'';
  let pk=ordersCstPicked();
  if(!id)pk=[];else if(pk.includes(id))pk=pk.filter(x=>x!==id);else pk.push(id);
  ordersPickApply('cstatus',$('ofcstatus'),pk,ordersCstPickLabel);
},true);
/* БАРАХОЛКА: КАРТОЧКИ НАД СПИСКОМ вместо синей плашки (просьба владельца 10.12.2026: «вверху так же, как в других
   модулях: сумма выкупа…»). Считается по заказам списка со всеми фильтрами. Выкуп — «Статус отправки: Оплачен»
   (его ставит «Успешно вручено адресату»), сумма — сумма заказа (у «оплачено отправителем» — 0). */
function barKassaPaint(rows,el){
  rows=rows||[];
  const num=n=>Math.round(+n||0).toLocaleString('ru-RU'),pc=(a,b)=>b>0?Math.round(a/b*100):0;
  const paid=o=>String(o.ket_send_status==null?'':o.ket_send_status).trim()==='5';
  const stName=o=>{const st=(S.orderStatuses||[]).find(x=>x.id===o.status_id);return st?String(st.name||''):'';};
  const wait=o=>!paid(o)&&/ожида/i.test(stName(o));
  let t=0,p=0,w=0,pn=0,wn=0;
  rows.forEach(o=>{const tt=+orderSum(o)||0;t+=tt;if(paid(o)){p+=tt;pn++;}else if(wait(o)){w+=tt;wn++;}});
  const road=Math.max(0,t-p-w),rn=Math.max(0,rows.length-pn-wn);
  const cards=[['ks-t','Касса выкупа','₸',p,pc(p,t),'от суммы',`оплачено ${num(pn)} заказов`,'Заказы со «Статусом отправки» «Оплачен» — вручены адресату'],
    ['ks-m','Ждут в отделении','✉',w,pc(w,t),'от суммы',`${num(wn)} заказов`,'Статус «Ожидает получателя в пункте выдачи»'],
    ['ks-k','В пути и не отправлены','→',road,pc(road,t),'от суммы',`${num(rn)} заказов`,'Остальные заказы списка: ещё не вручены и не ждут в отделении'],
    ['ks-c','Сумма заказов','Σ',t,100,'',`${num(rows.length)} заказов`,'Сумма заказов в списке с учётом всех фильтров']];
  el.innerHTML=`<div class="ord-kassa-h">Касса по списку · заказов: ${num(rows.length)} · на сумму ${num(t)} ₸</div>
    <div class="inbtop ord-kassa ord-nv ord-main" style="--n:${cards.length}">
      <div class="inbtop-main" title="Заказы в списке с учётом всех фильтров">
        <div class="inbtop-k">Заказов по фильтру</div>
        <div class="inbtop-sub">оплачено ${num(pn)} · выкуп ${pc(pn,rows.length)}%</div>
        <div class="inbtop-row"><b>${num(rows.length)}</b></div>
      </div>${cards.map(x=>`<div class="inbtop-card ${x[0]}" title="${esc(x[7])}">
      <div class="inbtop-h"><i class="inbtop-ic">${x[2]}</i><span>${x[1]}</span></div>
      <div class="inbtop-val"><b>${num(x[3])}</b><em>₸</em></div>
      <div class="inbtop-bar"><i style="width:${Math.min(100,x[4])}%"></i></div>
      <div class="inbtop-pct">${x[5]?x[4]+'% '+x[5]+' · ':''}${x[6]}</div>
    </div>`).join('')}</div>`;
}
function ordersKassaPaint(rows){
  const el=$('ordersKassa');if(!el)return;
  if(ordersMode==='baraholka'){if(isStaff())barKassaPaint(rows,el);else if(el.innerHTML)el.innerHTML='';return;}
  const dayView=ordersKassaOn()&&ordersKassaDayView();
  if(dayView)rows=ordersKassaDayRows();
  /* КОГДА ПОКАЗЫВАЕМ (жалоба владельца 07.12.2026: «отфильтровался по городу и „На доставке сегодня", а кассы
     нет»): не только при выбранном курьере, а всегда, когда в списке есть заказы, назначенные курьеру или со
     статусом курьера. В списке одни новые заказы без курьера — блока нет, показывать там нечего. */
  const pickedC=ofPicked('cno').filter(x=>x!=='-');
  // ПОЧТОВЫЙ ЗАКАЗ ОПЛАЧЕН — «Статус отправки: Оплачен» (08.12.2026): статуса курьера у него нет
  const isMail=o=>{const d=(S.delivery||[]).find(x=>x.id===o.delivery_id);return !!d&&/почт/i.test(String(d.name||''));};
  const mailPaid=o=>String(o.ket_send_status==null?'':o.ket_send_status).trim()==='5'&&isMail(o);
  const sendPaidOn=(()=>{const pk=ofPicked('ksend');return pk.length===1&&pk[0]==='5';})();
  const inList=new Set();let anyC=false;
  (rows||[]).forEach(o=>{const n=String(o.courier_no||'').trim();if(n){inList.add(inbCourierKey(n));anyC=true;}else if(o.courier_status_id)anyC=true;});
  const anyM=sendPaidOn||(rows||[]).some(mailPaid);
  if(!ordersKassaOn()||(!dayView&&!pickedC.length&&!anyC&&!anyM)){if(el.innerHTML)el.innerHTML='';return;}
  let t=0,c=0,k=0,p=0,z=0,m=0;
  (rows||[]).forEach(o=>{
    const tt=+orderSum(o)||0,pk=inbPayKindOf(o.courier_status_id),ck=inbCashKaspi(o,tt);
    t+=tt;c+=ck[0];k+=ck[1];z+=ordersKassaRate(o);
    if(pk||inbPaidSt(o.courier_status_id))p+=tt;
    else if(mailPaid(o)){p+=tt;m+=tt;}
  });
  const zpCan=typeof _inbRates!=='undefined'&&!_inbRates.denied,zpReady=zpCan&&inbRatesReady();
  // ставки ещё не загружены — догружаем и перерисовываем карточки один раз
  if(zpCan&&!zpReady)inbRatesLoad().then(ok=>{if($('ordersKassa')&&(ok||_inbRates.denied))ordersKassaPaint(filteredOrders());});
  const paidN=(rows||[]).filter(o=>inbPayKindOf(o.courier_status_id)||inbPaidSt(o.courier_status_id)||mailPaid(o)).length;   // сбой сети — не повторяем по кругу
  const pc=(a,b)=>b>0?Math.round(a/b*100):0,num=n=>Math.round(+n||0).toLocaleString('ru-RU');
  const cards=[['ks-t','Касса выкупа','₸',p,pc(p,t),'от суммы','Сумма оплаченных заказов: курьерские — с оплаченным статусом курьера (отметки «ОПЛ Общие» и «Считать выкупом»), почтовые — со «Статусом отправки» «Оплачен»'],
    ['ks-c','Наличные','₸',c,pc(c,p),'кассы','Статусы курьера с кассой «наличные» и наличная часть «нал/безнал»'],
    ['ks-k','Kaspi Pay','K',k,pc(k,p),'кассы','Статусы курьера с кассой «Kaspi Pay» и безналичная часть «нал/безнал»'],
    ['ks-m','Почта','✉',m,pc(m,p),'кассы','Почтовые заказы со «Статусом отправки» «Оплачен»'],
    ['ks-o','Без кассы','—',Math.max(0,p-c-k-m),pc(Math.max(0,p-c-k-m),p),'кассы','Выкуп со статусом, у которого вид кассы не задан: «нал/безнал», где курьер не вписал, сколько наличными']]
    .filter(x=>x[0]!=='ks-o'||x[3]>0);      // «Без кассы» — только когда там есть деньги (07.12.2026); «Почта» — всегда (09.12.2026)
  if(zpCan)cards.push(['ks-z','ЗП курьера','₸',zpReady?z:null,pc(z,p),'от кассы','Сумма ставок из «Зарплаты курьера» по статусам курьера заказов списка (город — из карточки курьера)']);
  // чья касса: выбранные в фильтре курьеры, а без выбора — курьеры, чьи заказы попали в список
  const whoL=(pickedC.length?pickedC:[...inList]).map(x=>typeof inbCourierLabel==='function'?inbCourierLabel(x):('№ '+x));
  const who=whoL.length>3?whoL.slice(0,3).join(', ')+' и ещё '+(whoL.length-3):whoL.join(', ');
  // «на доставке сегодня N · выкуп X %» — когда выбран фильтр статуса курьера: те же фильтры без него (07.12.2026)
  let baseLine='';
  const onTd=typeof ordersOnDeliveryToday==='function'&&ordersOnDeliveryToday();
  const cstOn=(typeof ordersCstPicked==='function'?ordersCstPicked():ofPicked('cstatus')).length>0;
  // без фильтра статуса курьера, но с «На доставке сегодня» — база это сам список (вопрос владельца 07.12.2026)
  if(!dayView&&(cstOn||onTd)){
    let base=rows||[];
    if(cstOn){const keep=of.cstatus;try{of.cstatus='';base=filteredOrders();}finally{of.cstatus=keep;}}
    baseLine=`<div class="inbtop-sub inbtop-base">${esc(oaBaseText(cstOn?(rows||[]).length:paidN,base.length,onTd))}</div>`;
  }else if(!dayView&&sendPaidOn){
    // отбор «Статус отправки: Оплачен»: те же фильтры без него — и доля оплаченных
    let base=rows||[];
    const keep=of.ksend;try{of.ksend='';base=filteredOrders();}finally{of.ksend=keep;}
    const pcb=base.length?Math.round((rows||[]).length*100/base.length):0;
    baseLine=`<div class="inbtop-sub inbtop-base">без фильтра статуса отправки ${num(base.length)} · оплачено ${pcb}%</div>`;
  }
  // первым блоком — сколько заказов оплачено (как синяя карточка в Fullfilment), просьба владельца 07.12.2026
  const dkOf=o=>{const d=(S.delivery||[]).find(x=>x.id===o.delivery_id);const n=d?String(d.name||''):'';return /почт/i.test(n)?'m':/курьер/i.test(n)?'c':'';};
  const paidRows=(rows||[]).filter(o=>inbPayKindOf(o.courier_status_id)||inbPaidSt(o.courier_status_id));
  const allN=(rows||[]).length,acN=(rows||[]).filter(o=>dkOf(o)==='c').length,amN=(rows||[]).filter(o=>dkOf(o)==='m').length;
  /* КАК В FULLFILMENT (поправка владельца 07.12.2026): синяя карточка — число заказов по фильтру, а не оплаченных.
     Выбрали «ОПЛ Общие» — в ней оплаченные; строка ниже — «на доставке сегодня N · выкуп X%». */
  const mainCard=`<div class="inbtop-main" title="Заказы в списке с учётом всех фильтров">
      <div class="inbtop-k">${dayView?'Заказов со статусом сегодня':'Заказов по фильтру'}</div>
      <div class="inbtop-sub">курьерских ${num(acN)} · почтовых ${num(amN)}</div>
      <div class="inbtop-row"><b>${num(allN)}</b></div>
      ${baseLine}
    </div>`;
  el.innerHTML=`<div class="ord-kassa-h">${dayView
      ?`<b>Сегодня</b> · по статусам курьера, поставленным с 04:00, и почтовым, оплаченным сегодня · курьеров: ${num(inList.size)} · заказов со статусом: ${num((rows||[]).length)}, из них оплачено: ${num(paidN)} · на сумму ${num(t)} ₸`
      :`${whoL.length?(whoL.length>1?'Курьеры':'Курьер')+' <b>'+esc(who)+'</b> · ':'Касса по списку · '}заказов в списке: ${num((rows||[]).length)} · на сумму ${num(t)} ₸`}</div>
    <div class="inbtop ord-kassa ord-nv ord-main${zpCan?' has-zp':''}" style="--n:${cards.length}">${mainCard}${cards.map(x=>`<div class="inbtop-card ${x[0]}" title="${esc(x[6])}">
      <div class="inbtop-h"><i class="inbtop-ic">${x[2]}</i><span>${x[1]}</span></div>
      <div class="inbtop-val"><b>${x[3]==null?'…':num(x[3])}</b><em>₸</em></div>
      <div class="inbtop-bar"><i style="width:${x[3]==null?0:Math.min(100,x[4])}%"></i></div>
      <div class="inbtop-pct">${x[3]==null?'считаем…':x[4]+'% '+x[5]}</div>
    </div>`).join('')}</div>`;
}
function drawOrders(){
  // (12.12.2026) один заказ двумя строками в гриде: в памяти оказались две копии. Убираем перед отрисовкой.
  try{const dd=rowsDedup(S.orders);if(dd)console.warn('orders: убрано дублей в памяти',dd);}catch(e){}
  ordersStateSave();
  const el=$('orderTable');const allRows=filteredOrders();
  ordersKassaPaint(allRows);try{ordersCstPaint();}catch(e){console.warn('ordersCst',e);}
  // счётчик у «Список заказов» = число с учётом ВСЕХ фильтров (вкл. тип доставки, поиск)
  const cntEl=$('ordersCount');if(cntEl)cntEl.textContent=allRows.length;
  removeOrdersPager(); // убрать старую плавающую панель, если была
  if(!allRows.length){
    el.innerHTML=ordersDupBarHtml(0)
      +`<div class="empty"><div class="big">Заказов нет</div>${isStaff()?'Нажмите «Создать заказ».':'Вам пока не назначены заказы.'}</div>`;
    bindOrdersDupOff();return;
  }
  if(isCourier()){drawCourierOrderCards(el,allRows);return;}
  const staff=isStaff();
  const mobile=isMobileView();
  // ── ПАГИНАЦИЯ: десктоп — постранично; мобила — «Показать ещё» ──
  let rows,startIdx,totalPages;
  if(mobile){
    if(ordersMobileLimit>allRows.length)ordersMobileLimit=Math.max(MOBILE_STEP,allRows.length);
    rows=allRows.slice(0,ordersMobileLimit);
    startIdx=0;totalPages=1;
  }else{
    totalPages=Math.max(1,Math.ceil(allRows.length/ordersPerPage));
    if(ordersPage>totalPages)ordersPage=totalPages;
    if(ordersPage<1)ordersPage=1;
    startIdx=(ordersPage-1)*ordersPerPage;
    rows=allRows.slice(startIdx,startIdx+ordersPerPage);
  }
  // если включён режим «выбраны все» — добавляем id текущей страницы в выбор
  if(ketSelectAll)allRows.forEach(o=>ketSelected.add(o.id));
  // В Барахолке колонки «Фото» нет: заказы приходят готовым реестром, бланк никто не
  // фотографирует — столбец был бы пустым на всю страницу.
  // С 04.12.2026 колонка есть и в Барахолке: у заказов из её заявок на забор фото накладной снимает заборщик.
  const noPhoto=false;
  /* В БАРАХОЛКЕ НЕТ КОЛОНОК «Дата доставки» и «Город» (просьба владельца 21.10.2026):
     доставка там почтовая и даты доставки у неё не бывает, а город — всегда Алматы и
     ставится заготовкой, то есть обе колонки показывали бы прочерк во всех строках. */
  const barGrid=ordersMode==='baraholka';
  // «Комментарий» — у сотрудников, кроме Барахолки (24.12.2026): пишут админы, курьер видит в кабинете
  const cmtCol=staff&&!barGrid,cmtEd=cmtCol&&canOrder('edit');
  const pickupCourierCol=!ordersMode;
  const stCols=ordersStatusCols();
  const pkMap=new Map((S.pickups||[]).map(p=>[p.id,p]));
  const sortCls=col=>'fin-th fin-sortable'+(ordersSort.col===col?(ordersSort.dir===1?' fin-sort-asc':' fin-sort-desc'):'');
  el.innerHTML=ordersDupBarHtml(allRows.length)+`<div class="table-scroll"><table class="resp-table resp-collapse orders-tbl"><thead><tr>
    <th class="ord-n">№</th>${staff?'<th style="width:34px"><input type="checkbox" id="ketChkAll" title="Выбрать все"></th>':''}${noPhoto?'':'<th>Фото</th>'}<th class="${sortCls('id')}" data-osort="id">ID</th><th class="${sortCls('pickdate')}" data-osort="pickdate">Дата забора</th>${barGrid?'':`<th class="${sortCls('deldate')}" data-osort="deldate">Дата доставки</th>`}<th class="${sortCls('paydate')}" data-osort="paydate">Дата оплаты</th><th class="${sortCls('sender')}" data-osort="sender">Отправитель</th>${barGrid?'':'<th>Состав</th>'}${pickupCourierCol?`<th class="${sortCls('courier')}" data-osort="courier">Курьер заборщик</th>`:''}<th class="${sortCls('client')}" data-osort="client">ФИО клиента</th><th class="${sortCls('phone')}" data-osort="phone">Телефон</th><th class="${sortCls('weight')}" data-osort="weight">Вес</th>${barGrid?'':(ordersThFltOn('size')?ordersThFltHtml('size','Размер пакета'):`<th class="${sortCls('size')}" data-osort="size">Размер пакета</th>`)}
    <th class="${sortCls('delivery')}" data-osort="delivery">Тип доставки</th>${(ordersMode!=='mail'&&!barGrid)?`<th class="${sortCls('city')}" data-osort="city">Город</th>`:''}<th class="${sortCls('address')}" data-osort="address">Адрес</th>${cmtCol?'<th>Комментарий</th>':''}${staff?`<th class="${sortCls('sum')}" data-osort="sum">Стоимость</th><th class="${sortCls('payer')}" data-osort="payer">Кто платит</th>`:''}<th class="${sortCls('track')}" data-osort="track">Трек-код</th>${(barGrid||(staff&&ordersMode!=='courier'))?`<th class="${sortCls('postip')}" data-osort="postip">ИП для Почты</th>`:''}
    ${ordersStatusColsAll().map(c=>ordersThFltOn(c)?ordersThFltHtml(c,ordersStatusColLabel(c)):(c==='chist'||c==='kps')?`<th>${ordersStatusColLabel(c)}</th>`:`<th class="${sortCls(c||'st')}" data-osort="${c||'st'}">${ordersStatusColLabel(c)}</th>`).join('')}<th></th></tr></thead>
    <tbody>${rows.map((o,i)=>{
      const ph=pickupPhotos(o);
      const photoCell=ph.length
        ? `<img data-ph="${esc(photoPath(ph[0]))}" data-oviewphoto="${esc(photoPath(ph[0]))}" loading="lazy" decoding="async" style="width:38px;height:38px;object-fit:cover;border-radius:7px;cursor:pointer;border:1px solid var(--line)" title="Фото: ${ph.length}">${ph.length>1?`<span style="font-size:11px;color:var(--muted);margin-left:3px">×${ph.length}</span>`:''}`
        : (orderChatTag(o)||'<span style="color:var(--line)">—</span>');
      // ЗЕЛЁНАЯ СТРОКА — статус курьера с зелёной отметкой (все «ОПЛ…»), как в «CPA трафике» (просьба владельца 05.12.2026)
      const _ocs=o.courier_status_id&&(S.extraStatuses||[]).find(x=>x.id===o.courier_status_id);
      return `<tr data-orow="${o.id}" style="cursor:pointer" class="${o.via_integration?'order-row-api':''}${_ocs&&_ocs.tone==='green'?' order-row-done':''}${orderRowPaid(o)?' order-row-paid':''}${orderRowRef(o)?' order-row-ref':''}" title="${o.via_integration?'Пришёл от партнёра напрямую через API-интеграцию':''}">
      <td data-label="№" class="ord-n">${startIdx+i+1}</td>
      ${staff?`<td data-label="" onclick="event.stopPropagation()"><input type="checkbox" class="ketChk" data-ketchk="${o.id}" ${ketSelected.has(o.id)?'checked':''} ${o.ket_id?'title="Уже отправлен в KET"':''}></td>`:''}
      ${noPhoto?'':`<td data-label="Фото">${photoCell}</td>`}
      <td data-label="ID"><strong style="font-family:'Fraunces',serif">${esc(o.code)}</strong>${copyBtn(o.code)}${o.ket_id?`<span class="ket-badge" title="Отправлен в KET${o.ket_id?' · ID '+esc(o.ket_id):''}">KET ✓</span>`:''}</td>
      <td data-label="Дата забора">${esc(fmtDate(o.pickup_date))}${o.created_at?(()=>{
        // время создания показываем всегда: по нему видно, когда заказ реально завели.
        // Если создан не в день забора — дату тоже, иначе одно время вводит в заблуждение.
        const t=fmtDateTime(o.created_at);
        // Сравниваем МЕСТНЫЕ даты, а не строку created_at: она в UTC, и заказ,
        // заведённый ночью, выглядел созданным в другой день, чем показан рядом.
        const same=t.slice(0,10)===fmtDate(o.pickup_date);
        return `<small class="cell-time">создан ${esc(same?t.slice(-5):t)}</small>`;
      })():''}</td>
      ${barGrid?'':`<td data-label="Дата доставки">${o.deliver_date?esc(fmtDate(o.deliver_date)):'—'}${carryNoteHtml(o)}</td>`}<td data-label="Дата оплаты">${o.pay_date?esc(fmtDate(o.pay_date)):'—'}</td>
      <td data-label="Отправитель">${esc(o.sender)||'—'}</td>${barGrid?'':`<td data-label="Состав" class="${orderGoodsText(o)?'has-goods':''}">${orderGoodsText(o)?`<span class="order-goods">${esc(orderGoodsText(o))}</span>`:'—'}</td>`}${pickupCourierCol?`<td data-label="Курьер заборщик">${esc(orderPickupCourierName(o)||'—')}</td>`:''}<td data-label="ФИО клиента">${esc(o.client)||'—'}</td>
      <td data-label="Телефон">${o.phone?phoneLink(o.phone)+ordersCallBtn(o):'—'}</td>
      <td data-label="Вес">${o.weight?esc(fmtWeight(o.weight))+' кг':'—'}</td>${barGrid?'':`<td data-label="Размер пакета" class="td-size${o.size?'':' st-na'}">${o.size?`<span class="size-chip">${esc(String(o.size).toUpperCase())}</span>`:'—'}</td>`}
      <td data-label="Тип доставки">${o.delivery_id?esc(deliveryName(o.delivery_id)):'—'}</td>
      ${(ordersMode!=='mail'&&!barGrid)?`<td data-label="Город">${isCourierDelivery(o.delivery_id)?esc(courierCityName(o.courier_city_id)):(o.city_id?esc(cityName(o.city_id)):'—')}</td>`:''}
      <td data-label="Адрес">${esc(o.address)||'—'}</td>${cmtCol?ordersCmtCellHtml(o,cmtEd):''}
      ${staff?`<td data-label="Стоимость">${orderSumCellHtml(o)}</td><td data-label="Кто платит">${senderPayCell(o)}</td>`:''}
      <td data-label="Трек-код">${o.track?esc(o.track)+copyBtn(o.track):'—'}${
        (o.ket_last_error&&!(o.ket_id&&String(o.ket_id)!=='0'))
          ? `<small class="cell-time" style="color:var(--rust)" title="${esc(o.ket_last_error)}">KET: ${esc(String(o.ket_last_error).slice(0,60))}</small>`
          : ''}</td>${(barGrid||(staff&&ordersMode!=='courier'))?`<td data-label="ИП для Почты">${esc(orderPostIpName(o))||'—'}</td>`:''}
      ${orderStatusCells(o,stCols,barGrid,pkMap)}
      <td data-label="" class="cell-actions"><div class="row-actions">
        ${canOrder('delete')?`<button class="btn sm danger" data-odel="${o.id}">Удалить</button>`:''}
      </div></td></tr>`;
    }).join('')}</tbody></table></div>`;
  const _tbl=el.querySelector('table');
  if(_tbl){ordersApplyColOrder(_tbl);ordersBindColDrag(_tbl);}
  el.querySelectorAll('[data-osort]').forEach(th=>th.onclick=e=>{
    e.stopPropagation();
    const col=th.dataset.osort;
    // А→Я, второе нажатие — Я→А, третье — как было
    if(ordersSort.col!==col){ordersSort.col=col;ordersSort.dir=1;}
    else if(ordersSort.dir===1)ordersSort.dir=-1;
    else{ordersSort.col='';ordersSort.dir=1;}
    ordersPage=1;ordersMobileLimit=MOBILE_STEP;
    drawOrders();
  });
  el.querySelectorAll('[data-oflt]').forEach(th=>th.onclick=e=>{e.stopPropagation();ordersThFltOpen(th.dataset.oflt,th);});
  el.querySelectorAll('[data-oviewphoto]').forEach(im=>im.onclick=e=>{e.stopPropagation();viewPhoto(im.dataset.oviewphoto);});
  el.querySelectorAll('[data-oedit]').forEach(b=>b.onclick=()=>orderModal(b.dataset.oedit));
  // комментарий пишется прямо в ячейке (как в Fullfilment); stopPropagation — чтобы тап не сворачивал строку на телефоне
  el.querySelectorAll('[data-ocmt]').forEach(td=>td.onclick=e=>{
    e.stopPropagation();if(e.target.tagName==='TEXTAREA')return;
    const co=S.orders.find(x=>x.id===td.dataset.ocmt);if(co)ordersCmtEdit(td,co);
  });
  el.querySelectorAll('[data-oview]').forEach(b=>b.onclick=()=>orderModal(b.dataset.oview,true));
  // мобила: тап по строке сворачивает/разворачивает карточку заказа
  el.querySelectorAll('[data-orow]').forEach(tr=>tr.onclick=e=>{
    if(!isMobileView())return;
    if(e.target.closest('button,select,input,a,img,.row-actions,.status-cell'))return;
    tr.classList.toggle('open');
  });
  el.querySelectorAll('[data-odel]').forEach(b=>b.onclick=()=>delOrder(b.dataset.odel));
  el.querySelectorAll('[data-obc]').forEach(b=>b.onclick=()=>showBarcode(b.dataset.obc));
  // двойной клик по строке открывает заказ: на редактирование, если есть право, иначе просмотр
  el.querySelectorAll('[data-orow]').forEach(tr=>tr.ondblclick=e=>{
    if(e.target.closest('button,select,input,a,textarea,.ord-cmt'))return;
    orderModal(tr.dataset.orow,!canOrder('edit'));
  });
  ordersCourierBind(el);     // курьер-доставщик: ленивый список в ячейке
  if(typeof kpsLoad==='function')kpsLoad('orders',el);   // статус счёта Kaspi — js/32
  // статус курьера — свой справочник и своё поле заказа (js/01-yadro.js, extraStatusSet)
  // статус проверки и статус контроля — те же списки (data-xkind), то же сохранение
  // списки статусов в ячейках — ленивые, обработчики вешает ordersLzMake (16.12.2026)
  el.querySelectorAll('[data-ochist]').forEach(b=>b.onclick=e=>{e.stopPropagation();ordersCallHistModal(S.orders.find(x=>x.id===b.dataset.ochist));});
  // статус обзвона клиента (Недозвон / Прозвонен / Изменен)
  // отдельные чекбоксы строк — обновляют множество выбранных
  el.querySelectorAll('.ketChk').forEach(c=>c.onchange=()=>{
    const id=c.dataset.ketchk;
    if(c.checked)ketSelected.add(id);else{ketSelected.delete(id);ketSelectAll=false;}
    updateKetAllChk(allRows);
  });
  // чекбокс «выбрать все» — отмечает ВСЕ заказы во всех страницах (по текущему фильтру)
  const chkAll=$('ketChkAll');
  if(chkAll)chkAll.onchange=e=>{
    if(e.target.checked){ketSelectAll=true;allRows.forEach(o=>ketSelected.add(o.id));}
    else{ketSelectAll=false;allRows.forEach(o=>ketSelected.delete(o.id));}
    el.querySelectorAll('.ketChk').forEach(c=>c.checked=e.target.checked);
    // Кнопки над таблицей живут ВНЕ неё и о галочках сами не знают. Отметки строк их
    // обновляют (через updateKetAllChk), а этот путь — «выбрать все» — не обновлял:
    // заказы отмечены, а кнопка серая и не нажимается. На это жаловались дважды —
    // 28.09 про «Удалить выделенные» и 19.10 про «WhatsApp», — поэтому теперь обе
    // кнопки обновляет ОДНА функция, и третья присоединится к ней сама.
    updateKetAllChk(allRows);
  };
  updateKetAllChk(allRows);
  bindOrdersDupOff();
  if(mobile){
    if(rows.length<allRows.length){
      const more=document.createElement('button');
      more.className='btn ghost show-more';
      more.textContent=`Показать ещё (${allRows.length-rows.length})`;
      more.onclick=()=>{ordersMobileLimit+=MOBILE_STEP;drawOrders();};
      el.appendChild(more);
    }
    el.insertAdjacentHTML('beforeend',`<div class="list-count">Показано ${rows.length} из ${allRows.length}</div>`);
  }else{
    renderOrdersPager(allRows.length,totalPages,startIdx,rows.length);
    ordersPinHScroll();
  }
}
/* Нижняя полоса прокрутки грида закреплена у края экрана. У таблицы она рисуется
   после последней строки, и на странице из десятков заказов её не видно, пока не
   долистаешь до конца. Полоса повторяет горизонтальную прокрутку таблицы и стоит
   на месте, пока сам грид на экране. */
function ordersClearHScroll(){
  const bar=$('ordersHScroll');
  if(bar)bar.remove();
  if(ordersHScrollRO){ordersHScrollRO.disconnect();ordersHScrollRO=null;}
  document.body.classList.remove('orders-hscroll-on');
}
let ordersHScrollRO=null;
function ordersSyncHScroll(){
  const bar=$('ordersHScroll');
  const sc=document.querySelector('#orderTable .table-scroll');
  if(!bar||!sc||!sc.isConnected){if(bar)ordersClearHScroll();return;}
  const sw=sc.scrollWidth,cw=sc.clientWidth;
  const r=sc.getBoundingClientRect();
  const onScreen=r.bottom>48&&r.top<window.innerHeight-4;
  const need=sw>cw+2&&onScreen&&!document.body.classList.contains('modal-open');
  bar.hidden=!need;
  document.body.classList.toggle('orders-hscroll-on',need);
  if(!need)return;
  bar.style.left=Math.round(r.left)+'px';
  bar.style.width=Math.round(Math.max(0,r.width))+'px';
  const thumb=bar.firstElementChild;
  if(!thumb)return;
  const track=bar.clientWidth;
  const tw=Math.max(36,Math.min(track,Math.round(track*cw/sw)));
  const max=Math.max(0,track-tw);
  const span=Math.max(1,sw-cw);
  const x=Math.round(Math.max(0,Math.min(max,sc.scrollLeft/span*max)));
  thumb.style.width=tw+'px';
  thumb.style.transform='translateX('+x+'px)';
}
function ordersPinHScroll(){
  ordersClearHScroll();
  if(typeof isMobileView==='function'&&isMobileView())return;
  const sc=document.querySelector('#orderTable .table-scroll');
  if(!sc)return;
  const bar=document.createElement('div');
  bar.id='ordersHScroll';
  bar.className='orders-hscroll';
  bar.hidden=true;
  bar.title='Прокрутка грида вбок';
  const thumb=document.createElement('div');
  thumb.className='orders-hscroll-thumb';
  bar.appendChild(thumb);
  document.body.appendChild(bar);
  const jump=clientX=>{
    const track=bar.clientWidth,tw=thumb.offsetWidth;
    const max=Math.max(1,track-tw);
    const span=Math.max(1,sc.scrollWidth-sc.clientWidth);
    const x=clientX-bar.getBoundingClientRect().left-tw/2;
    sc.scrollLeft=Math.max(0,Math.min(span,x/max*span));
    ordersSyncHScroll();
  };
  thumb.addEventListener('pointerdown',e=>{
    if(e.button!=null&&e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    thumb.setPointerCapture(e.pointerId);
    const startX=e.clientX,startLeft=sc.scrollLeft;
    const move=ev=>{
      const track=bar.clientWidth,tw=thumb.offsetWidth;
      const max=Math.max(1,track-tw);
      const span=sc.scrollWidth-sc.clientWidth;
      sc.scrollLeft=startLeft+(ev.clientX-startX)/max*span;
      ordersSyncHScroll();
    };
    const up=()=>{thumb.removeEventListener('pointermove',move);thumb.removeEventListener('pointerup',up);};
    thumb.addEventListener('pointermove',move);
    thumb.addEventListener('pointerup',up);
  });
  bar.addEventListener('pointerdown',e=>{if(e.target===thumb)return;jump(e.clientX);});
  sc.addEventListener('scroll',()=>ordersSyncHScroll(),{passive:true});
  if(window.ResizeObserver){
    ordersHScrollRO=new ResizeObserver(()=>ordersSyncHScroll());
    ordersHScrollRO.observe(sc);
    if(sc.firstElementChild)ordersHScrollRO.observe(sc.firstElementChild);
  }
  if(!ordersPinHScroll.bound){
    ordersPinHScroll.bound=true;
    window.addEventListener('scroll',ordersSyncHScroll,{passive:true});
    window.addEventListener('resize',ordersSyncHScroll);
  }
  requestAnimationFrame(ordersSyncHScroll);
}
// сброс пагинации на первую страницу (при смене фильтров/поиска)
// Любая смена фильтра проходит через эту функцию — здесь же обновляем подпись на кнопке
// «Фильтры», иначе счётчик включённых фильтров отставал бы от самих фильтров.
/* ВЫБОР ПЕРЕЖИВАЕТ СМЕНУ ФИЛЬТРА, НО ДЕЙСТВИЯ ИДУТ ТОЛЬКО ПО ВИДИМЫМ ОТМЕЧЕННЫМ (30.11.2026).
   Жалоба владельца: «выбираешь все заказы, ставишь фильтр „нет телефона", убираешь с них
   галочки, возвращаешься — галочки слетели». С 22.10.2026 любая правка фильтра стирала
   выбор целиком: тогда выбор оставался в памяти, и «⚙ Действие» (в том числе ПЛАТНАЯ
   рассылка) работало по заказам, которых на экране уже нет.
   Обе жалобы закрывает одно правило: отмеченные id остаются в памяти, а всё, что считает
   и делает по галочкам, берёт только отмеченные заказы ИЗ ТЕКУЩЕГО СПИСКА — ketSelRows().
   Отметил всё в одном статусе и переключил на другой — на экране галочек нет, счётчик 0,
   действовать не по чему; вернулся — галочки на месте. Режим «выбраны все» при смене
   фильтра снимается: иначе в выбор сами добавлялись бы заказы нового фильтра.
   НОВОЕ ДЕЙСТВИЕ ПО ГАЛОЧКАМ — берите ketSelRows() / ketSelIds(), а не ketSelected напрямую. */
/* «СКОПИРОВАТЬ ID ЗАКАЗОВ» (просьба владельца 07.12.2026): ID (code) отмеченных заказов — в буфер, каждый с новой
   строки, в порядке списка. Берутся только отмеченные заказы ИЗ ТЕКУЩЕГО списка (ketSelRows). */
async function ordersCopyIds(){
  const rows=ketSelRows();
  if(!rows.length){toast('Отметьте заказы галочками');return;}
  const ids=rows.map(o=>String(o.code==null?'':o.code).trim()).filter(Boolean);
  if(!ids.length){toast('У отмеченных заказов нет ID');return;}
  const text=ids.join('\n');
  const clip=typeof inbClipWrite==='function'?inbClipWrite:async t=>{try{await navigator.clipboard.writeText(t);return true;}catch(e){return false;}};
  if(await clip(text)){toast(`Скопировано ID заказов: ${ids.length}`,4000);return;}
  showModal('ID заказов',`<div class="hint" style="margin-bottom:8px">Отмечено заказов: ${rows.length}. Браузер не дал скопировать сам — нажмите «Скопировать».</div>
    <textarea readonly style="width:100%;height:260px;font:13px/1.4 ui-monospace,Menlo,monospace">${esc(text)}</textarea>`,
    async()=>{const ok=await clip(text);toast(ok?`Скопировано ID заказов: ${ids.length}`:'Не удалось скопировать — выделите текст и скопируйте вручную',5000);return ok;},
    {saveLabel:'Скопировать',mid:true});
}
function ketSelRows(){return ketSelected.size?filteredOrders().filter(o=>ketSelected.has(o.id)):[];}
function ketSelIds(){return ketSelRows().map(o=>o.id);}
function ketSelCount(){return ketSelRows().length;}
/* СБРОС С ПЕРЕРИСОВКОЙ ПАНЕЛИ — для фильтров, от которых зависит сама панель. Обычный
   `drawOrdersReset` перерисовывает ТОЛЬКО таблицу (`#orderTable`), а меню «⚙ Действие»
   живёт в строке фильтров: от статуса зависит, какие кнопки рассылки в нём остаются
   (раздел 12). Жалоба владельца 22.10.2026: «поменял статус на „ожидает в пункте выдачи",
   а в действии не появилось „Прибыл заказ"» — меню оставалось от прежнего статуса. */
function drawOrdersResetFull(){
  ordersPage=1;ordersMobileLimit=MOBILE_STEP;
  ketSelectAll=false;
  renderOrders(ordersMode);
}
function drawOrdersReset(){
  ordersPage=1;ordersMobileLimit=MOBILE_STEP;
  ketSelectAll=false;
  drawOrders();applyOrdersFiltersToggle();
  if(typeof updateSelBtns==='function')updateSelBtns();
}
// синхронизирует чекбокс «выбрать все»: отмечен, если выбраны все заказы текущего фильтра
function updateKetAllChk(allRows){
  const chk=$('ketChkAll');if(!chk)return;
  const total=allRows.length;
  const selected=allRows.filter(o=>ketSelected.has(o.id)).length;
  chk.checked=total>0&&selected===total;
  chk.indeterminate=selected>0&&selected<total;
  updateSelBtns();
}
// Все кнопки, которые зависят от галочек, обновляются ОТСЮДА и только отсюда. Добавляете
// такую кнопку — дописывайте её здесь, а не по местам: иначе она будет серой ровно на том
// пути, который забыли (а забывают всегда «выбрать все»).
function updateSelBtns(){
  const n=ketSelCount();   // один проход по списку на все кнопки
  updateDelSelBtn(n);
  if(typeof updateWaSelBtn==='function')updateWaSelBtn(n);
  const a=$('ordersActBtn');
  if(a){
    a.textContent=n?`⚙ Действие (${n}) ▾`:'⚙ Действие ▾';
    a.classList.toggle('is-armed',!!n);}
}
// Счётчик на кнопке «Удалить выделенные». Галочки меняются без перерисовки страницы,
// поэтому число на кнопке обновляем отдельно — иначе оно отставало бы от выбора.
function updateDelSelBtn(n){
  const b=$('ordersDelSel');if(!b)return;
  if(n==null)n=ketSelCount();
  b.textContent=n?`🗑 Удалить выделенные (${n})`:'🗑 Удалить выделенные';
  b.disabled=!n;
  b.classList.toggle('is-armed',!!n);
}
/* ПАНЕЛЬ СТРАНИЦ У ЗАКАЗОВ СТОИТ НАВЕРХУ ГРИДА (19.10.2026).
   Просьба владельца со скриншотом: «из-за пагинации не видно, что там написано — может, её
   куда-нибудь сверху грида, где ФИО, телефон, туда переместить». Плавающая панель
   прикреплена к низу экрана и на длинном списке закрывала последние строки: отступ снизу
   спасает только когда список доскроллен до конца, а в середине прокрутки она висит прямо
   поверх строк.

   ОСТАЛЬНЫЕ МОДУЛИ НЕ ТРОГАЕМ: класс `.orders-pager` общий, им же пользуются «Сортировка»,
   «Заявки», «Склад» и «Заказы партнёров». Поэтому место меняет только грид заказов —
   отдельным классом `op-top`, а общий вид панели остаётся прежним.

   И ПОЭТОМУ ЖЕ здесь больше не нужен `has-pager`: он освобождал место снизу под плавающую
   панель, а статической панели освобождать нечего — остался бы пустой подвал в сотню
   пикселей. */
function removeOrdersPager(){const ex=$('ordersPager');if(ex)ex.remove();const m=$('main');if(m&&!$('pickupsPager')&&!$('inboundPager')&&!$('whProdPager'))m.classList.remove('has-pager');if(typeof ordersClearHScroll==='function')ordersClearHScroll();}
function renderOrdersPager(total,totalPages,startIdx,shownCount){
  removeOrdersPager();
  if(!total)return;
  // ПАНЕЛЬ ЕСТЬ И ПРИ ОДНОЙ СТРАНИЦЕ (02.12.2026): она стоит над таблицей и ничего не
  // закрывает, а без неё выбранный размер страницы (например, 2000) было нечем вернуть.
  const from=startIdx+1, to=startIdx+shownCount;
  const bar=document.createElement('div');
  bar.id='ordersPager';bar.className='orders-pager op-top';
  bar.innerHTML=`
    <button class="op-btn" id="opRefreshBtn" title="Подтянуть свежие данные">🔄</button>
    <div class="op-info">Показаны <b>${from}–${to}</b> из <b>${total}</b></div>
    <div class="op-perpage">
      <span>На странице:</span>
      <div class="op-pp-wrap">
        <button class="op-btn op-pp-btn" id="opPerPageBtn">${ordersPerPage} ▾</button>
        <div class="op-pp-menu" id="opPerPageMenu" style="display:none">
          ${ORDERS_PAGE_SIZES.map(s=>`<button class="op-pp-item ${s===ordersPerPage?'active':''}" data-pp="${s}">${s}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="op-nav">
      <button class="op-btn" data-opage="first" ${ordersPage<=1?'disabled':''} title="В начало">«</button>
      <button class="op-btn" data-opage="prev" ${ordersPage<=1?'disabled':''}>‹ Назад</button>
      <span class="op-page">Стр. ${ordersPage} / ${totalPages}</span>
      <button class="op-btn" data-opage="next" ${ordersPage>=totalPages?'disabled':''}>Вперёд ›</button>
      <button class="op-btn" data-opage="last" ${ordersPage>=totalPages?'disabled':''} title="В конец">»</button>
    </div>`;
  // Наверх грида, над шапкой таблицы. Если контейнера вдруг нет (чужой вызов, другой
  // экран) — ведём себя как раньше и вешаем на страницу: пусть лучше висит снизу, чем
  // пропадёт совсем.
  const host=$('orderTable');
  if(host)host.insertBefore(bar,host.firstChild);
  else{bar.classList.remove('op-top');document.body.appendChild(bar);
    const m=$('main');if(m)m.classList.add('has-pager');}
  const opRefreshBtn=bar.querySelector('#opRefreshBtn');
  if(opRefreshBtn)opRefreshBtn.onclick=async()=>{
    opRefreshBtn.disabled=true;opRefreshBtn.textContent='…';
    // То же, что в заявках: заказы грузит не refreshForTab, а сверка с базой.
    try{await rtManualRefresh();await refreshForTab(S.tab);drawOrders();toast('Обновлено');}
    finally{if(opRefreshBtn){opRefreshBtn.disabled=false;opRefreshBtn.textContent='🔄';}}
  };
  // выбор количества на странице
  const ppBtn=bar.querySelector('#opPerPageBtn'), ppMenu=bar.querySelector('#opPerPageMenu');
  if(ppBtn)ppBtn.onclick=e=>{e.stopPropagation();ppMenu.style.display=ppMenu.style.display==='none'?'flex':'none';};
  bar.querySelectorAll('[data-pp]').forEach(b=>b.onclick=()=>{
    ordersPerPage=parseInt(b.dataset.pp,10)||50;ordersPage=1;drawOrders();
    const t=$('orderTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
  });
  // закрытие меню при клике вне
  document.addEventListener('click',function closePP(ev){
    if(ppMenu&&!ppMenu.contains(ev.target)&&ev.target!==ppBtn){ppMenu.style.display='none';}
  },{once:true});
  bar.querySelectorAll('[data-opage]').forEach(b=>b.onclick=()=>{
    const a=b.dataset.opage;
    if(a==='first')ordersPage=1;
    else if(a==='prev')ordersPage=Math.max(1,ordersPage-1);
    else if(a==='next')ordersPage=Math.min(totalPages,ordersPage+1);
    else if(a==='last')ordersPage=totalPages;
    drawOrders();
    // прокрутка к началу таблицы при смене страницы
    const t=$('orderTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
  });
}
/* Компактные карточки заказов для курьера: свёрнуто — ID/ФИО/телефон/адрес/сумма/статус, по тапу разворачивается остальное */
function drawCourierOrderCards(el,rows){
  const shiftBar=typeof settlementsShiftBar==='function'?settlementsShiftBar():'';
  el.innerHTML=shiftBar+`<div class="cour-cards">${rows.map(o=>{
    const ph=phoneStored(o.phone);
    // у «оплачено отправителем» курьер с получателя не берёт ничего — показываем 0, а не цену доставки
    const sum=o.paid_by_sender?'0 ₸':(orderSum(o)?orderSum(o).toLocaleString('ru-RU')+' ₸':'—');
    const city=isCourierDelivery(o.delivery_id)?courierCityName(o.courier_city_id):'';
    return `<div class="cour-card" data-card="${o.id}">
      <div class="cc-head" data-toggle="${o.id}">
        <div class="cc-main">
          <div class="cc-top"><span class="cc-id">${esc(o.code)}</span></div>
          <div class="cc-client">${esc(o.client)||'Без имени'}</div>
          <div class="cc-addr">${city?`<strong>${esc(city)}</strong> · `:''}${esc(o.address)||'адрес не указан'}</div>${orderGoodsText(o)?`<div class="cc-goods"><span>Состав</span>${orderGoodsHtml(o)}</div>`:''}
          ${ph?`<div class="cc-phone">${phoneLink(o.phone)}${typeof cbBtn==='function'?cbBtn('order',o.id):''}</div>`:''}
        </div>
        <div class="cc-right">
          <div class="cc-sum">${esc(sum)}<small>${o.paid_by_sender?'оплачено отправителем':'сумма'}</small></div>
          <span class="cc-chev">▾</span>
        </div>
      </div>
      <div class="cc-statusrow">
        <select class="status-pick" data-ostatus="${o.id}" style="border-color:${(orderStatusObj(o.status_id)||{}).color||'var(--line)'}">${orderStatusOptions(o.status_id,{bar:isBaraholkaOrder(o),kind:orderStatusKindOf(o)})}</select>
      </div>
      <div class="cc-body">
        <div class="cc-row"><span class="lbl">Дата забора</span><span class="vl">${esc(fmtDate(o.pickup_date))}</span></div>
        <div class="cc-row"><span class="lbl">Отправитель</span><span class="vl">${esc(o.sender)||'—'}</span></div>
        ${o.paid_by_sender?`<div class="cc-row"><span class="lbl">Кто платит</span><span class="vl">${senderPayCell(o)}</span></div>`:''}
        <div class="cc-row"><span class="lbl">Тип доставки</span><span class="vl">${o.delivery_id?esc(deliveryName(o.delivery_id)):'—'}</span></div>
        <div class="cc-row"><span class="lbl">Вес</span><span class="vl">${o.weight?esc(fmtWeight(o.weight))+' кг':'—'}</span></div>
        <div class="cc-row"><span class="lbl">Кол-во товаров</span><span class="vl">${esc(orderGoodsQty(o)||o.qty||0)}</span></div>
        <div class="cc-row"><span class="lbl">Индекс</span><span class="vl">${esc(o.index)||'—'}</span></div>
        <div class="cc-row"><span class="lbl">Трек-код</span><span class="vl">${esc(o.track)||'—'}</span></div>
        <div class="cc-actions">
          <button class="btn sm ghost" data-oview="${o.id}">Открыть</button>
          ${typeof settlementsDeliveryPay==='function'?settlementsDeliveryPay(o):''}
        </div>
      </div>
    </div>`;}).join('')}</div>`;
  // тап по шапке — разворачивает/сворачивает (но не по ссылке-телефону)
  el.querySelectorAll('[data-toggle]').forEach(h=>h.onclick=e=>{
    if(e.target.closest('a'))return; // не сворачивать при клике на телефон
    h.closest('.cour-card').classList.toggle('open');
  });
  el.querySelectorAll('[data-oview]').forEach(b=>b.onclick=e=>{e.stopPropagation();orderModal(b.dataset.oview,true);});
  el.querySelectorAll('[data-obc]').forEach(b=>b.onclick=e=>{e.stopPropagation();showBarcode(b.dataset.obc);});
  el.querySelectorAll('[data-ostatus]').forEach(sel=>{
    sel.onclick=e=>e.stopPropagation(); // выбор статуса не сворачивает карточку
    sel.onchange=async()=>{const o=S.orders.find(x=>x.id===sel.dataset.ostatus);if(!o)return;
      const oldS=o.status_id;
      const u=await dbUpdate('orders',o.id,{status_id:sel.value||null});
      if(u){o.status_id=u.status_id;sel.style.borderColor=(orderStatusObj(u.status_id)||{}).color||'var(--line)';
        logAction('status','orders',{entity_id:o.id,entity_label:orderLabel(o),changes:[{field:'status_id',label:'Статус',old:logFieldValue('status_id',oldS),new:logFieldValue('status_id',o.status_id)}]});
        toast('Статус обновлён');}};
  });
}
function renderBarcode(svgEl,code){if(!svgEl||!code)return;try{if(window.JsBarcode)JsBarcode(svgEl,code,{format:'CODE128',width:2,height:70,displayValue:true,fontSize:16,margin:6});}catch(e){console.error(e);}}
function showBarcode(id){const o=S.orders.find(x=>x.id===id);if(!o)return;
  showInfo(`Штрих-код · заказ ${esc(o.code)}`,`<div style="text-align:center;padding:10px 0"><svg id="bcView"></svg><div style="margin-top:10px;color:var(--muted);font-size:13px">${esc(o.client||'')} ${o.track?('· трек '+esc(o.track)):''}</div></div>`);
  setTimeout(()=>renderBarcode($('bcView'),o.code),60);}
async function delOrder(id){const o=S.orders.find(x=>x.id===id);if(!confirm(`Удалить заказ ${o?.code||''}?`))return;
  if(await dbDelete('orders',id)){await logAction('delete','orders',{entity_id:id,entity_label:orderLabel(o)});S.orders=S.orders.filter(x=>x.id!==id);toast('Заказ удалён');renderOrders();}}
// расценки по размеру пакета (S/M/L) — раздельно для почтовой и курьерской доставки.
// S — тариф, который записан в карточке партнёра. M и L — свои суммы в той же карточке.
// Пока отдельных сумм нет, M и L считаются надбавкой, как раньше: почта +500 и +1500,
// курьер +2000 и +4000 (priceNorm, js/01-yadro.js).
// «Неприкосновенный» партнёр любой размер считает по тарифу S.
const PACKAGE_SIZE_LABELS={S:'S — малый',M:'M — средний',L:'L — большой'};
function packageSizeAmount(partner,key,base,surchargeKey){
  if(isExplicitNum(partner&&partner[key]))return +partner[key];
  return base+priceNorm(surchargeKey);
}
/* СТАНДАРТНЫЙ ТАРИФ — когда в карточке партнёра тариф не заполнен (решение владельца
   30.11.2026: почта 2000, курьер 3000). Раньше почта по умолчанию была 1500, а цена для
   «Оплачено отправителем» при пустом тарифе не считалась вовсе: менеджер менял доставку на
   почтовую, а во взаиморасчётах оставались курьерские 3000 (заказ 7907248). Те же числа стоят
   значениями по умолчанию у колонок partners.tariff_post / tariff_courier (db/78) и в
   functions/green-assistant (sizeAmount) — меняете здесь, поменяйте там. */
const STD_TARIFF_POST=2000, STD_TARIFF_COURIER=3000;
function packageSizesFor(partner){
  const baseCourier=isExplicitNum(partner&&partner.tariff_courier)?+partner.tariff_courier:STD_TARIFF_COURIER;
  const baseMail=isExplicitNum(partner&&partner.tariff_post)?+partner.tariff_post:STD_TARIFF_POST;
  if(partner&&partner.is_protected){
    return {
      S:{label:PACKAGE_SIZE_LABELS.S,courier:baseCourier,mail:baseMail},
      M:{label:PACKAGE_SIZE_LABELS.M,courier:baseCourier,mail:baseMail},
      L:{label:PACKAGE_SIZE_LABELS.L,courier:baseCourier,mail:baseMail},
    };
  }
  return {
    S:{label:PACKAGE_SIZE_LABELS.S,courier:baseCourier,mail:baseMail},
    M:{label:PACKAGE_SIZE_LABELS.M,courier:packageSizeAmount(partner,'tariff_courier_m',baseCourier,'size_courier_m'),mail:packageSizeAmount(partner,'tariff_post_m',baseMail,'size_mail_m')},
    L:{label:PACKAGE_SIZE_LABELS.L,courier:packageSizeAmount(partner,'tariff_courier_l',baseCourier,'size_courier_l'),mail:packageSizeAmount(partner,'tariff_post_l',baseMail,'size_mail_l')},
  };
}
// Надбавка за перевес у ПОЧТОВЫХ заказов: всё тяжелее порога считается по ставке за
// каждый НАЧАТЫЙ килограмм сверх. При пороге 2 кг и ставке 100: 2,000 — без надбавки,
// 2,1 → +100, 3,1 → +200. Начатый, а не полный: посылка в 2,1 кг занимает у почты место
// как трёхкилограммовая. У курьерских заказов надбавки нет — там цена по размеру пакета.
// Порог и ставка правятся в «Калькуляции» → «Размеры пакетов и перевес».
//
// У БАРАХОЛКИ НАДБАВКИ НЕТ ВОВСЕ (третий аргумент, решение владельца 10.10.2026).
// Два дня у неё была своя пара ставок, и владелец их убрал: «в барахолке убери функцию,
// которая делала надбавку за вес». Признак берём у ЗАКАЗА (isBaraholkaOrder), а не у
// режима грида: карточку открывают и из «Заполнения», и из поиска.
//
// Возвращать ноль ЗДЕСЬ, а не вырезать вызовы, — чтобы правило жило в одном месте:
// карточка, «Сортировка» и список «Заполнения» считают надбавку этой же функцией, и
// порознь они разошлись бы.
function weightSurcharge(weight, isCourier, bar){
  if(isCourier) return 0;                      // у курьерских надбавки нет вовсе
  /* У БАРАХОЛКИ СВОЯ ПАРА СТАВОК (21.10.2026, возвращено по просьбе владельца). Пара
     читается ЦЕЛИКОМ — обе ставки из одного набора: смешивать «порог из Барахолки, цену
     из заборов» нельзя, именно на этом обожглись 10.10, когда пустая цена подхватывалась
     из соседнего раздела и ноль в пороге начислял надбавку на каждую посылку. */
  const free=priceNorm(bar?'bar_weight_free_kg':'weight_free_kg');
  const fee =priceNorm(bar?'bar_weight_step_fee':'weight_step_fee');
  const w = parseFloat(weight);
  if(isNaN(w) || !fee || w <= free) return 0;  // цена 0 — значит «не начислять»
  return Math.ceil(w - free) * fee;
}
// Пересчёт суммы заказа при смене веса — для мест, где вес вводят ОТДЕЛЬНО от карточки
// («Сортировка»: кладовщик взвесил посылку). Возвращает поля для записи или null.
//
// Считаем РАЗНИЦУ надбавок, а не цену заново. Так сохраняется сумма, выставленная
// вручную: заказ за 2500 при перевесе станет 2700, а не упадёт до тарифной цены.
// Пересчитать «от размера пакета» здесь нельзя — кладовщик не занимается ценой и не
// должен случайно стереть то, что поставил менеджер.
function repriceForWeight(order, newWeight){
  if(!order) return null;
  if(isCourierDelivery(order.delivery_id)) return null; // у курьерских надбавки нет
  const bar = isBaraholkaOrder(order);
  /* «ОПЛАЧЕНО ОТПРАВИТЕЛЕМ» У БАРАХОЛКИ (23.12.2026, просьба владельца). Получателю — ноль, и его не трогаем,
     а долг партнёра во взаиморасчётах — цена доставки в order_sum_orig. С 03.12 заказы создаются сразу с
     отметкой и ценой по тарифу, вес появляется позже — и перевес в долг не попадал. Теперь попадает.
     Заказы заборов (не Барахолка) с отметкой остаются как были: сумма намеренно 0. */
  if(order.paid_by_sender){
    if(!bar || order.order_sum_orig==null || order.order_sum_orig==='') return null;
    const dp = weightSurcharge(newWeight, false, true) - weightSurcharge(order.weight, false, true);
    return dp ? {order_sum_orig: Math.max(0, (+order.order_sum_orig || 0) + dp)} : null;
  }
  const delta = weightSurcharge(newWeight, false, bar) - weightSurcharge(order.weight, false, bar);
  if(!delta) return null;
  const sum = Math.max(0, (orderSum(order) || 0) + delta);
  return {order_sum: sum, cost: sum};
}
function isExplicitNum(v){return v!=null&&v!==''&&!isNaN(+v);}
// Цена заказа по тарифу партнёра: размер S — сам тариф, M и L — с надбавкой,
// у почты ещё перевес. Пустой тариф не подменяем базовой ценой: тогда нечего переносить.
// Цена по выбранному типу доставки. Пустой тариф не подменяем базовой ценой.
function deliveryTariffPrice(partner, deliveryId, size, weight, bar){
  if(!partner)return null;
  const courier=typeof isCourierDelivery==='function'&&isCourierDelivery(deliveryId);
  // тариф в карточке пуст — считаем по стандартному (packageSizesFor), а не «цены нет»
  const sizes=packageSizesFor(partner);
  const key=size&&sizes[size]?size:'S';
  return (courier?sizes[key].courier:sizes[key].mail)+weightSurcharge(weight,courier,!!bar);
}
function orderTariffPrice(partner, order){
  if(!partner||!order)return null;
  const courier=typeof isCourierDelivery==='function'&&isCourierDelivery(order.delivery_id);
  const sizes=packageSizesFor(partner);
  const size=order.size&&sizes[order.size]?order.size:'S';
  const base=courier?sizes[size].courier:sizes[size].mail;
  const bar=typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(order);
  return base+weightSurcharge(order.weight,courier,bar);
}
// Сумма, которую видит человек. «Оплачено отправителем» обнуляет order_sum:
// получатель ничего не платит. Тариф из карточки партнёра при этом лежит в
// order_sum_orig — его же берут взаиморасчёты. В карточке и в гриде показываем его,
// а не ноль.
function orderFaceSum(o){
  if(!o)return 0;
  if(o.paid_by_sender&&o.order_sum_orig!=null&&o.order_sum_orig!==''){
    const n=+o.order_sum_orig;
    if(!isNaN(n))return n;
  }
  return orderSum(o);
}
/* С 07.12.2026 У ЗАКАЗА «ОПЛАЧЕНО ОТПРАВИТЕЛЕМ» НА ЭКРАНЕ СТОИТ 0 ₸, а цена доставки — подписью рядом
   (просьба владельца: «в гриде должно быть как у курьера»). До этого грид и поле суммы показывали цену
   доставки из order_sum_orig — заказ выглядел «с суммой», хотя получатель не платит, а в KET и курьеру
   уходит ноль. В базе ничего не менялось: order_sum = 0, цена доставки по-прежнему в order_sum_orig
   (долг партнёра во взаиморасчётах, выручка в Калькуляции, колонка «Стоимость» в выгрузке Excel). */
function orderFaceSumInput(o){
  if(!o)return '';
  if(o.paid_by_sender)return '0';
  if(o.order_sum!=null&&o.order_sum!=='')return o.order_sum;
  return '';
}
// подпись под нулём: сколько стоит доставка и кто её платит
function orderPaidNoteText(price){
  const n=+price;
  return (n>0?'доставка '+Math.round(n).toLocaleString('ru-RU')+' ₸ — ':'')+'платит отправитель';
}
// ячейка «Стоимость» в гриде
/* КОММЕНТАРИЙ К ЗАКАЗУ JYLDAM В ТАБЛИЦЕ (24.12.2026, слово владельца «верни комментарий в заказы жылдам»).
   Пишут админы, курьер видит текст на заказе в своём кабинете (courier_cab отдаёт поле comment, js/41).
   Правка как в Fullfilment (inbCommentEdit, js/37): нажали на ячейку — поле; Enter или уход из поля
   сохраняет, Shift+Enter — новая строка, Escape — отмена. В KET комментарий не уходит. */
function ordersCmtInner(o){
  const t=String(o.comment||'').trim();
  return `<span class="inb-cmt-t${t?'':' is-empty'}">${esc(t||'написать…')}</span>`;
}
function ordersCmtCellHtml(o,ed){
  const t=String(o.comment||'').trim();
  return ed?`<td data-label="Комментарий" class="ord-cmt" data-ocmt="${o.id}" title="${esc(t||'Нажмите, чтобы написать комментарий — его увидит курьер')}">${ordersCmtInner(o)}</td>`
    :`<td data-label="Комментарий" class="ord-cmt ro" title="${esc(t)}">${t?`<span class="inb-cmt-t">${esc(t)}</span>`:'—'}</td>`;
}
function ordersCmtPaint(td,o){
  const t=String(o.comment||'').trim();
  td.title=t||'Нажмите, чтобы написать комментарий — его увидит курьер';
  td.innerHTML=ordersCmtInner(o);
}
function ordersCmtEdit(td,o){
  if(td.querySelector('textarea'))return;
  const ta=document.createElement('textarea');
  ta.className='inb-cmt-in';ta.rows=2;ta.maxLength=500;ta.value=o.comment||'';
  td.innerHTML='';td.appendChild(ta);ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length);
  let done=false;
  const finish=async save=>{
    if(done)return;done=true;
    const next=String(ta.value||'').trim(),old=String(o.comment||'').trim();
    if(!save||next===old){ordersCmtPaint(td,o);return;}
    ta.disabled=true;
    const u=await dbUpdate('orders',o.id,{comment:next||null});
    if(!u){if(td.isConnected)ordersCmtPaint(td,o);return;}
    o.comment=u.comment;
    logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),
      changes:[{field:'comment',label:'Комментарий',old:old||'—',new:next||'—'}]});
    if(td.isConnected)ordersCmtPaint(td,o);
    toast(next?'Комментарий сохранён — курьер увидит его на заказе':'Комментарий убран');
  };
  ta.onkeydown=e=>{
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();finish(true);}
    else if(e.key==='Escape'){e.preventDefault();finish(false);}
    e.stopPropagation();
  };
  ta.onblur=()=>finish(true);
  ta.onclick=e=>e.stopPropagation();
}
function orderSumCellHtml(o){
  if(o&&o.paid_by_sender)return '0 ₸<span class="sum-sub">'+esc(orderPaidNoteText(orderRememberedPrice(o)))+'</span>';
  const n=orderSum(o);
  return n?esc(n.toLocaleString('ru-RU'))+' ₸':'—';
}
function orderRememberedPrice(order){
  if(order.paid_by_sender)return order.order_sum_orig==null||order.order_sum_orig===''?0:+order.order_sum_orig;
  return order.order_sum==null||order.order_sum===''?0:+order.order_sum;
}
// Тариф в карточке партнёра могли заполнить после создания заказов. Переносим новую
// цену на те заказы, которые всё ещё стоят по старому тарифу, в том числе по нулю.
// Свою вручную поставленную сумму не затираем. У «Оплачено отправителем» сумма заказа
// остаётся 0, меняется запомненная цена — её же видит сводка.
async function applyPartnerTariffToOrders(partner, oldTariff){
  if(!partner||!partner.id||typeof sb==='undefined')return 0;
  const previous=Object.assign({},partner,oldTariff||{});
  const rows=[];
  for(let from=0;;from+=1000){
    const {data,error}=await sb.from('orders').select('id,delivery_id,size,weight,order_sum,order_sum_orig,paid_by_sender,calc_group').eq('partner_id',partner.id).range(from,from+999);
    if(error)throw error;
    if(!data||!data.length)break;
    rows.push(...data);
    if(data.length<1000)break;
  }
  const groups=new Map();
  const fees=[];
  for(const o of rows){
    const courier=typeof isCourierDelivery==='function'&&isCourierDelivery(o.delivery_id);
    const oldBaseRaw=courier?previous.tariff_courier:previous.tariff_post;
    const oldBase=isExplicitNum(oldBaseRaw)?+oldBaseRaw:null;
    if(oldBase==null)continue;
    const oldPrice=orderTariffPrice(previous,o);
    const nextPrice=orderTariffPrice(partner,o);
    if(oldPrice==null||nextPrice==null)continue;
    const current=orderRememberedPrice(o);
    const sameAsOld=current===oldPrice||(oldBase===0&&current===0);
    if(!sameAsOld||current===nextPrice)continue;
    const key=(o.paid_by_sender?'p:':'o:')+nextPrice;
    if(!groups.has(key))groups.set(key,{paid:!!o.paid_by_sender,price:nextPrice,ids:[]});
    groups.get(key).ids.push(o.id);
    if(o.paid_by_sender)fees.push({order_id:o.id,fee:nextPrice});
  }
  let n=0;
  for(const g of groups.values()){
    for(let i=0;i<g.ids.length;i+=200){
      const ids=g.ids.slice(i,i+200);
      const patch=g.paid?{order_sum_orig:g.price}:{order_sum:g.price,cost:g.price};
      const {error}=await sb.from('orders').update(patch).in('id',ids);
      if(error)throw error;
      n+=ids.length;
      if(typeof S!=='undefined'&&Array.isArray(S.orders)){
        const set=new Set(ids);
        S.orders.forEach(x=>{if(set.has(x.id))Object.assign(x,patch);});
      }
    }
  }
  if(fees.length&&typeof callEdge==='function'){
    for(let i=0;i<fees.length;i+=200){
      const res=await callEdge('settlements',{action:'fees_set',orders:fees.slice(i,i+200)});
      if(res&&res.error)console.error('fees_set',res.error);
    }
    if(typeof settlementsModel!=='undefined')settlementsModel=null;
  }
  return n;
}
// вариант без привязки к партнёру — на случай, если партнёр ещё не определён/не выбран (базовые значения)
const PACKAGE_SIZES=packageSizesFor(null);
// СМЕНА ПАРТНЁРА СРАЗУ У СПИСКА ЗАКАЗОВ — по номерам, вставленным списком.
//
// Заказы физ. лиц регулярно оказываются заказами обычного партнёра: их завели под
// «Физ лицо Алматы/Астана», а потом выясняется, чьи они. Руками это сорок открытых
// карточек, поэтому здесь: вставил номера — увидел, что изменится — применил.
//
// ЖИВЁТ В «ЦЕНТРЕ КОНТРОЛЯ» И ТОЛЬКО У АДМИНИСТРАТОРА (решение владельца 30.09.2026).
// Сначала кнопка стояла в строке фильтров «Заказов заборов» — то есть была доступна
// любому с правом на редактирование заказов, включая курьеров. Инструмент правит
// партнёра сразу у десятков заказов, а партнёр определяет и выручку, и раздел учёта:
// такому месту в общей строке фильтров не место. Вызов — из renderNotify (js/03),
// под isAdmin().
//
// Ищем ЗАПРОСОМ К БАЗЕ, а не по S.orders: в памяти вкладки лежат только сегодняшние
// заказы, а списки приносят за неделю (те же грабли, что в поиске «Заполнения»).
async function setPartnerBulkModal(){
  const partners=[...(S.partners||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  showModal('Сменить партнёра у списка заказов',`
    <div class="field full"><label>Номера заказов</label>
      <textarea id="spCodes" rows="6" placeholder="По одному в строке или через запятую"></textarea>
      <span class="hint">Повторы в списке не страшны — один заказ правится один раз.</span></div>
    <div class="field full"><label>Новый партнёр</label>
      <select id="spPartner"><option value="">— выберите —</option>${partners.map(p=>
        `<option value="${p.id}">${esc(p.name||'без названия')}</option>`).join('')}</select></div>
    <div class="field full">
      <label><input type="checkbox" id="spFollow"> Заодно проставить менеджера и обработчика из карточки нового партнёра</label>
      <span class="hint">По умолчанию ВЫКЛЮЧЕНО, и это важно: менеджер и обработчик участвуют
        в расчёте зарплат, и правка задним числом меняет уже посчитанные деньги за месяц.
        Сумма заказа и надбавка менеджера не пересчитываются никогда — они сняты по тарифу
        того партнёра, при котором заказ создавался.</span></div>
    <div class="field full"><button class="btn" id="spCheck">Проверить список</button></div>
    <div id="spResult"></div>`,null,{readonly:true,closeLabel:'Закрыть',wide:true});

  const ov=[...document.querySelectorAll('.overlay')].pop();
  if(!ov)return;
  const box=()=>ov.querySelector('#spResult');
  let found=[];
  ov.querySelector('#spCheck').onclick=async()=>{
    const codes=[...new Set(String(ov.querySelector('#spCodes').value||'')
      .split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean))];
    const pid=ov.querySelector('#spPartner').value;
    if(!codes.length){toast('Вставьте номера заказов');return;}
    if(!pid){toast('Выберите нового партнёра');return;}
    const pt=(S.partners||[]).find(x=>x.id===pid);
    box().innerHTML='<p class="calc-note">Ищем заказы…</p>';
    // Пачками по 100: список номеров уходит в один запрос через in(...), а адрес запроса
    // не резиновый — на длинном списке он бы просто не собрался.
    let rows=[];
    for(let i=0;i<codes.length;i+=100){
      const {data,error}=await sb.from('orders')
        .select('id,code,sender,partner_id,sales_id,processor_id,pickup_date')
        .in('code',codes.slice(i,i+100));
      if(error){box().innerHTML='<p class="calc-note">Ошибка: '+esc(error.message)+'</p>';return;}
      rows=rows.concat(data||[]);
    }
    found=rows;
    const missing=codes.filter(c=>!rows.some(r=>String(r.code)===c));
    const already=rows.filter(r=>r.partner_id===pid).length;
    box().innerHTML=`
      <p class="calc-note">Найдено заказов: <b>${rows.length}</b> из ${codes.length}.
        ${missing.length?`Не найдено: <b>${missing.length}</b> — ${esc(missing.slice(0,15).join(', '))}${missing.length>15?' …':''}.`:''}
        ${already?`Уже с этим партнёром: ${already} — их не трогаем.`:''}</p>
      ${rows.length?`<div class="table-scroll"><table class="calc-courier-tbl"><thead><tr>
        <th>Заказ</th><th>Забор</th><th>Было</th><th>Станет</th></tr></thead><tbody>
        ${rows.slice(0,200).map(r=>`<tr><td>${esc(r.code||'')}</td>
          <td>${esc(String(r.pickup_date||'').slice(0,10))}</td>
          <td>${esc(r.sender||partnerName(r.partner_id)||'—')}</td>
          <td><b>${esc(pt?pt.name:'')}</b></td></tr>`).join('')}
      </tbody></table></div>${rows.length>200?`<p class="calc-note">Показаны первые 200, применится ко всем ${rows.length}.</p>`:''}
      <div class="field full" style="margin-top:12px"><button class="btn primary" id="spApply">Применить${
        (()=>{const n=rows.filter(r=>r.partner_id!==pid).length;
          // На кнопке — число, которое РЕАЛЬНО изменится: заказы, уже сидящие на этом
          // партнёре, мы не трогаем, и обещать их в счёте было бы враньём.
          return n===rows.length?` к ${n} заказам`:` к ${n} заказам из ${rows.length}`;})()
      }</button></div>`
      :''}`;
    const ab=ov.querySelector('#spApply');
    if(ab)ab.onclick=async()=>{
      const todo=found.filter(r=>r.partner_id!==pid);
      if(!todo.length){toast('Менять нечего');return;}
      if(!confirm(`Сменить партнёра на «${pt.name}» у ${todo.length} заказ(ов)?`))return;
      ab.disabled=true;
      // Пишем пачками мимо dbUpdate: он делает по два обращения на заказ плюс запись
      // в журнал на каждое — на сорока заказах это сотня запросов подряд (те же грабли,
      // что в разборе межгорода и в проставлении обработчика).
      const row={partner_id:pid,sender:pt.name||''};
      if(ov.querySelector('#spFollow').checked){
        row.sales_id=pt.sales_id||null;row.processor_id=pt.processor_id||null;
      }
      let done=0;
      for(let i=0;i<todo.length;i+=100){
        const chunk=todo.slice(i,i+100);
        ab.textContent=`Применяем… ${done} из ${todo.length}`;
        const {error}=await sb.from('orders').update(row).in('id',chunk.map(r=>r.id));
        if(error){toast('Ошибка: '+error.message);ab.disabled=false;return;}
        chunk.forEach(r=>{const o=(S.orders||[]).find(x=>x.id===r.id);if(o)Object.assign(o,row);});
        done+=chunk.length;
      }
      await logAction('update','orders',{entity_label:`смена партнёра на «${pt.name}»`,
        changes:[{field:'partner_id',label:'Партнёр',old:'разные',new:pt.name||''}],
        meta:{count:done}});
      toast(`Партнёр сменён у ${done} заказов`,6000);
      const x=ov.querySelector('.x');if(x)x.click();
      renderOrders(ordersMode);
    };
  };
}

/* ---------- ИСТОРИЯ ЗАКАЗА В КАРТОЧКЕ ---------- */
// Три события, которые спрашивают чаще всего: кто завёл заказ, кто его заполнил и кто
// принял товар на складе. Отметки о заполнении и приёмке лежат прямо в заказе
// (`filled_*`, `sorted_*`), а вот «кто завёл» нигде не хранится — его приходится искать
// в журнале действий, поэтому блок догружается после открытия карточки.
//
// Окно поиска реестра: запись об импорте пишется ПОСЛЕ создания заказов, то есть позже
// их `created_at`. Берём от минуты до события и до пятнадцати после — загрузка сотни
// заказов занимает секунды, а в полчаса уже может уложиться соседний файл.
const OHIST_IMPORT_BEFORE_MS=60*1000;
const OHIST_IMPORT_AFTER_MS=15*60*1000;
function ohistRow(ico,k,v,note){
  return `<div class="ohist-row"><span class="ohist-ic">${ico}</span>
    <span class="ohist-k">${k}</span>
    <span class="ohist-v">${v}${note?`<small>${note}</small>`:''}</span></div>`;
}
// дата и время (21.12.2026, просьба владельца: «сюда время выведи во сколько что было»)
function ohistWhen(t){return t?esc(typeof fmtDateTime==='function'?fmtDateTime(t):fmtDate(t)):'';}
function orderHistoryInner(o){
  const rows=[];
  /* В КАРТОЧКЕ БАРАХОЛКИ ИСТОРИЯ — ТОЛЬКО СТРОКА «СОЗДАН» (просьба владельца 21.10.2026).
     Остальные две там пусты по устройству ветки: «Заполнен» этим заказам проставляется в
     момент создания (данные уже есть), а на склад их не привозят вовсе, и «Принят на
     складе» всегда показывал бы «ещё не принят». */
  const onlyCreated=typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o);
  // 1. Кто завёл заказ
  const cr=o._histCreate,imp=o._histImport;
  // Имя завёдшего заказ с 21.10.2026 пишется в сам заказ (`created_by_name`, db/44) —
  // тогда строка видна сразу, без похода в журнал. У заказов до этого поля пусто, и
  // имя по-прежнему достаётся из журнала (ниже).
  if((o.created_by_name||'').trim())rows.push(ohistRow('＋','Создан',
    `<b>${esc(o.created_by_name)}</b> · ${ohistWhen(o.created_at)}`));
  else if(cr)rows.push(ohistRow('＋','Создан',`<b>${esc(cr.user_name||'—')}</b> · ${ohistWhen(cr.created_at)}`));
  else if(imp)rows.push(ohistRow('⬆','Загружен',
    `<b>${esc(imp.user_name||'—')}</b> · ${ohistWhen(o.created_at)}`,
    `реестр «${esc(imp.entity_label||'Excel')}»`));
  else if(o.pickup_id)rows.push(ohistRow('＋','Создан',ohistWhen(o.created_at),'по заявке на забор, пачкой'));
  else if(o._histLoaded)rows.push(ohistRow('＋','Создан',ohistWhen(o.created_at),'кто — не записано'));
  else rows.push(ohistRow('＋','Создан',ohistWhen(o.created_at),'ищем в журнале…'));
  if(onlyCreated)return rows.join('')+orderCallsRows(o);
  // 2. Кто заполнил. Настоящая отметка — из модуля «Заполнение»; у заказов до её появления
  //    имя восстанавливается по журналу правок, и это подписано отдельно (раздел 8c).
  // У заказов из реестра отметка о заполнении ставится при создании, и имени в ней нет:
  // ФИО, адрес и телефон пришли готовыми, менеджеру там делать нечего (раздел 5f).
  // Писать «—» в таком случае значило бы намекать на потерянные данные.
  if(o.filled_at&&o.filled_by_name)rows.push(ohistRow('✎','Заполнен',
    `<b>${esc(o.filled_by_name)}</b> · ${ohistWhen(o.filled_at)}`));
  else if(o.filled_at)rows.push(ohistRow('✎','Заполнен',ohistWhen(o.filled_at),
    o._histImport?'данные пришли готовыми в реестре':'имя не записано'));
  else if(o._histFill)rows.push(ohistRow('✎','Заполнен',
    `<b>${esc(o._histFill.user_name||'—')}</b> · ${ohistWhen(o._histFill.created_at)}`,'по журналу правок'));
  else if(o._histLoaded)rows.push(ohistRow('✎','Заполнен','—','отметки нет'));
  // У заказа из чата вместо фото — отметка курьера «принял посылку»
  if(orderFromChat(o)&&orderPickReady(o)){
    if(o.picked_at)rows.push(ohistRow('🤝','Курьер принял посылку',`<b>${esc(o.picked_by_name||'—')}</b> · ${ohistWhen(o.picked_at)}`));
    else rows.push(ohistRow('🤝','Курьер принял посылку','—','ещё не отмечено'));
  }
  // 3. Кто принял на складе («Сортировка»)
  if(o.sorted_at)rows.push(ohistRow('📦','Принят на складе',
    `<b>${esc(o.sorted_by_name||'—')}</b> · ${ohistWhen(o.sorted_at)}`));
  else rows.push(ohistRow('📦','Принят на складе','—','ещё не принят'));
  // 4. Курьеры. Заборщик назначается на ЗАЯВКУ, а не на заказ (раздел 6), поэтому идём через неё.
  const pk=o.pickup_id?(S.pickups||[]).find(x=>x.id===o.pickup_id):null;
  const pc=pk&&pk.courier_id?(S.couriers||[]).find(x=>x.id===pk.courier_id):null;
  // время — когда заявке поставили «Забрал посылки» (status_at); иначе только дата забора
  const pkTaken=pk&&pk.status_at&&/забрал/i.test(String(((S.statuses||[]).find(x=>x.id===pk.status_id)||{}).name||''));
  if(pc)rows.push(ohistRow('🚚','Забрал курьер',`<b>${esc(pc.fio||pc.name||'—')}</b>${pkTaken?' · '+ohistWhen(pk.status_at):(pk.pickup_date?' · '+esc(fmtDate(pk.pickup_date)):'')}`));
  else if(o.pickup_id)rows.push(ohistRow('🚚','Забрал курьер','—',pk?'курьер в заявке не назначен':'заявка не загружена'));
  const dc=o.order_courier_id?(S.order_couriers||[]).find(x=>x.id===o.order_courier_id):null;
  if(dc)rows.push(ohistRow('🛵','Курьер доставки',`<b>${esc(dc.fio||dc.name||'—')}</b>${o.deliver_date?' · '+esc(fmtDate(o.deliver_date)):''}`));
  if(o.ket_id)rows.push(ohistRow('↗','Отправлен в KET',`№ ${esc(o.ket_id)}${o.ket_synced_at?' · '+ohistWhen(o.ket_synced_at):''}`));
  return rows.join('')+orderCallsRows(o);
}
/* ЗВОНКИ ПО ЗАКАЗУ — из журнала станции (tel_calls, db/77): кто звонил, когда, сколько
   говорили, и запись разговора. Читает функция базы tel_calls_for_order: курьеру она не
   отдаёт ничего — в записях чужие разговоры с клиентом. */
const OCALL_DIR={in:'входящий',out:'исходящий'};
const OCALL_STATUS={answered:'',missed:'пропущен',noanswer:'не ответили',busy:'занято',failed:'не прошёл'};
/* ТОЧНАЯ ПРИЧИНА НЕДОЗВОНА (08.12.2026) — что ответила линия оператора связи на наш вызов:
   tel_calls.sip_cause / sip_text, их пишет станция (jy-log → мост → tel_call_report). У отменённого
   вызова это последний ответ сети до отмены: 180 — телефон звонил, 183 — шли гудки или сообщение сети.
   Показываем только у исходящих без разговора: у входящего это ответ телефона оператора, а не сети. */
const CALL_SIP_RU={
  100:'сеть не успела начать вызов',
  180:'телефон абонента звонил, трубку не взяли',
  183:'шли гудки или сообщение сети, ответа не было',
  403:'оператор связи не пропустил вызов',
  404:'номер не существует',
  408:'сеть не дождалась ответа абонента',
  410:'номер больше не обслуживается',
  480:'абонент недоступен — телефон выключен или вне сети',
  484:'номер набран не полностью',
  486:'линия ответила «занято» — абонент разговаривает или сбросил вызов',
  487:'вызов отменён до ответа',
  488:'не согласован звук с оператором связи',
  500:'сбой у оператора связи',
  502:'сбой у оператора связи',
  503:'сеть оператора связи недоступна или перегружена',
  504:'оператор связи не ответил вовремя',
  600:'абонент занят',
  603:'абонент отклонил вызов',
  604:'номер не существует',
  606:'не согласован звук с оператором связи'
};
function callCauseText(c){
  if(!c||c.status==='answered'||c.direction==='in')return '';
  const code=+c.sip_cause||0;
  if(!code||code===200)return '';
  const t=CALL_SIP_RU[code];
  return t?t+' (SIP '+code+')':'ответ линии: '+String(c.sip_text||('SIP '+code));
}
function ocallDur(s){s=Math.max(0,+s||0);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
function orderCallsRows(o){
  if(o._calls===undefined)return o._callsAsked?ohistRow('📞','Звонки','загружаем…'):'';
  if(o._calls===null&&!(o._robot&&o._robot.length))return ohistRow('📞','Звонки','—','журнал звонков недоступен');
  /* ЗВОНКИ РОБОТА (17.12.2026, просьба владельца): робот в tel_calls не пишется — его задания читает
     tel_robot_calls_for и они встают в тот же список по времени (строки с 🤖). */
  const _list=[...(o._calls||[]),...(o._robot||[]).map(r=>Object.assign({},r,{_robot:true}))]
    .sort((a,b)=>String(b.started_at||'').localeCompare(String(a.started_at||'')));
  if(!_list.length)return ohistRow('📞','Звонки','—','по этому заказу не звонили');
  /* ЗВОНКИ РАЗДЕЛЕНЫ ПО ДНЯМ (просьба владельца 10.12.2026): перед звонками нового дня — отступ и строка с датой,
     иначе вчерашний разговор сливался с сегодняшними. День — местный (localDay). */
  const today=typeof localToday==='function'?localToday():'',yday=typeof localDaysAgo==='function'?localDaysAgo(1):'';
  let lastDay=null;
  return _list.map(c=>{
    const day=typeof localDay==='function'?localDay(c.started_at):String(c.started_at||'').slice(0,10);
    let sep='';
    if(day!==lastDay){const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(day||'');
      sep=`<div class="ocall-day${lastDay===null?' first':''}">${m?m[3]+'.'+m[2]+'.'+m[1]:'дата не указана'}${day===today?' · сегодня':day===yday?' · вчера':''}</div>`;lastDay=day;}
    if(c._robot)return sep+robotCallRow(c);
    const who=c.operator_name?`<b>${esc(c.operator_name)}</b>`:(c.direction==='in'?'<b>клиент</b>':'<b>—</b>');
    const st=OCALL_STATUS[c.status];
    const parts=[who,esc(fmtDateTime(c.started_at)),OCALL_DIR[c.direction]||''];
    if(c.status==='answered')parts.push(ocallDur(c.talk_sec));
    const note=[c.kind==='callback'?'через станцию, с мобильного':c.kind==='through'?'курьер через номер компании':c.kind==='tocourier'?'клиент перезвонил — звонок переведён курьеру':'',st||'',callCauseText(c)].filter(Boolean).join(' · ');
    const rec=c.has_rec&&typeof telRecBtn==='function'?`<div class="ocall-rec">${telRecBtn(c.id)}</div>`:(c.status==='answered'?'<small>записи нет</small>':'');
    const html=ohistRow('📞',c.direction==='in'?'Звонил клиент':'Звонок клиенту',parts.filter(Boolean).join(' · ')+rec,note);
    // состоявшийся разговор — зелёной строкой (просьба владельца 07.12.2026): среди недозвонов его было не найти
    return sep+(c.status==='answered'?html.replace('class="ohist-row"','class="ohist-row ocall-ok"'):html);
  }).join('');
}
const ROBOT_RES_RU={heard:'взял трубку, дослушал сообщение',noanswer:'не ответил',nokey:'взял трубку, кнопку не нажал',skip:'не звонил',busy:'занято'};
function robotCallRow(c){
  const got=c.result==='heard'||c.result==='key'||Number(c.talk_sec)>0;
  const res=c.result==='key'?'нажал '+(c.digit||'кнопку'):(ROBOT_RES_RU[c.result]||(c.status==='pending'?'ждёт следующей попытки':c.status==='calling'?'звонит сейчас':(c.result||'')));
  const parts=[c.script_name?`<b>${esc(c.script_name)}</b>`:'<b>робот</b>',esc(fmtDateTime(c.started_at))];
  if(Number(c.talk_sec)>0)parts.push(ocallDur(c.talk_sec));
  const note=[res,c.result==='skip'&&c.last_error?c.last_error:'',(+c.attempts||0)>1?'попыток '+c.attempts:'',c.status==='pending'&&c.result?'будет ещё попытка':''].filter(Boolean).join(' · ');
  const html=ohistRow('🤖','Робот звонил',parts.join(' · '),esc(note));
  return got?html.replace('class="ohist-row"','class="ohist-row ocall-ok"'):html;
}
async function robotCallsGet(src,id){
  try{const r=await sb.rpc('tel_robot_calls_for',{p_src:src,p_id:id});return r.error?[]:(r.data||[]);}catch(e){return [];}
}
async function orderCallsLoad(o){
  if(!o||!o.id||o._callsAsked)return;
  o._callsAsked=true;
  const box=$('o_hist');if(box)box.innerHTML=orderHistoryInner(o);
  try{
    const [{data,error},rb]=await Promise.all([sb.rpc('tel_calls_for_order',{p_order:o.id}),robotCallsGet('orders',o.id)]);
    o._calls=error?null:(data||[]);o._robot=rb;
  }catch(e){o._calls=null;}
  const b2=$('o_hist');if(b2)b2.innerHTML=orderHistoryInner(o);
}
function orderHistoryBind(o){
  const t=$('o_hist_toggle'),box=$('o_hist');
  if(!t||!box)return;
  t.onclick=()=>{
    const open=box.hidden;
    box.hidden=!open;
    t.setAttribute('aria-expanded',open?'true':'false');
    t.classList.toggle('open',open);
    if(open)orderCallsLoad(o);
  };
}
function orderHistoryHtml(o){
  if(!o||!o.id)return '';
  /* ИСТОРИЯ РАСКРЫВАЕТСЯ ПО НАЖАТИЮ (просьба владельца 28.11.2026) и при открытии карточки
     всегда свёрнута: в ней теперь и курьеры, и звонки с записями — в развёрнутом виде она
     отодвигала бы поля, которые заполняют. Звонки подгружаются при первом раскрытии. */
  return `<div class="field full ohist-wrap">
    <button type="button" class="ohist-toggle" id="o_hist_toggle" aria-expanded="false"><span>История заказа</span><span class="ohist-chev">▸</span></button>
    <div class="ohist" id="o_hist" hidden>${orderHistoryInner(o)}</div></div>`;
}
// Догружает то, чего нет в самом заказе. Два запроса максимум, и только при открытии
// карточки: журнал большой, держать его в памяти вкладки незачем.
async function orderHistoryLoad(o){
  try{
    const {data,error}=await sb.from('activity_log')
      .select('user_name,created_at,action,entity_label,changes')
      .eq('entity','orders').eq('entity_id',String(o.id))
      .order('created_at',{ascending:true}).limit(50);
    if(error)throw error;
    const rows=data||[];
    o._histCreate=rows.find(r=>r.action==='create')||null;
    if(!o.filled_at){
      o._histFill=rows.find(r=>Array.isArray(r.changes)&&r.changes.some(c=>
          c&&c.field==='client'&&!String(c.old||'').trim()&&String(c.new||'').trim()))
        ||rows.find(r=>r.action==='update')||null;
    }
    // Заказы из реестра создаются пачкой, записи на каждый нет — ищем саму загрузку
    // по времени. Это сопоставление, а не точная ссылка, поэтому в строке прямо написано,
    // какой файл имеется в виду.
    if(!o._histCreate&&o.created_at){
      const t=new Date(o.created_at).getTime();
      const {data:imp}=await sb.from('activity_log')
        .select('user_name,created_at,entity_label')
        .eq('entity','orders').eq('action','import')
        .gte('created_at',new Date(t-OHIST_IMPORT_BEFORE_MS).toISOString())
        .lte('created_at',new Date(t+OHIST_IMPORT_AFTER_MS).toISOString())
        .order('created_at',{ascending:true}).limit(1);
      if(imp&&imp.length)o._histImport=imp[0];
    }
  }catch(e){console.error('orderHistoryLoad',e);} // журнал мог быть закрыт правами — не беда
  o._histLoaded=true;
  const box=$('o_hist');if(box)box.innerHTML=orderHistoryInner(o);
}

/* ЗАГОТОВКА ДЛЯ НОВОГО ЗАКАЗА (21.10.2026). Ставит её сканер Барахолки
   (`barCreateOrderModal` в js/17-import-excel.js): трек со сканера, почтовый тип, партнёр,
   сумма по его тарифу. Карточка при этом обычная — отдельной формы под сканер нет и не
   нужно, иначе два экрана заказа разошлись бы на первой же правке.

   ЧТО СДЕЛАТЬ ПОСЛЕ СОХРАНЕНИЯ, передаётся В САМОЙ ЗАГОТОВКЕ (`_afterSave`), а не
   отдельной глобальной переменной. Разница важная: глобальная осталась бы висеть, если
   карточку закрыли не сохранив, и следующий созданный заказ — хоть из «Заказов заборов» —
   молча напечатал бы чужой бланк. Внутри заготовки она живёт ровно одну карточку. */
let orderPrefill=null;
/* ---------- НОВЫЙ ВИД КАРТОЧКИ ЗАКАЗА JYLDAM (23.12.2026, макет владельца) ----------
   Только раскладка: карточка рисуется прежней разметкой (orderModal), а здесь её поля ПЕРЕНОСЯТСЯ в блоки трёх
   колонок. Сами поля, их id и обработчики не пересоздаются — сохранение, тариф, трек, фото и история работают как были.
   Барахолки это не касается: её карточка остаётся прежней. Блока KET в карточке Jyldam нет (в KET больше не шлём). */
function jyStTone(t){
  t=String(t||'').trim().toLowerCase().replace(/ё/g,'е');
  if(!t||/^[—\-]/.test(t))return '';
  if(/отказ|отмен|возврат|невыкуп|не забрал|брак/.test(t))return 'red';
  if(/забрал|доставлен|оплач|опл |выдан|вручен|принят/.test(t))return 'green';
  if(/на отправку|в пути|в работе|ожида|перенос/.test(t))return 'amber';
  if(/нов|свеж|отправлен|сортир|на складе/.test(t))return 'blue';
  return 'grey';
}
/* ---------- ФОТО — ГЛАВНОЕ В КАРТОЧКЕ (23.12.2026, жалоба заполняльщиц: «фото маленькое, всё время увеличивать и двигать») ----------
   jyCardFit: карточка с фото занимает экран по высоте, левая колонка (фото) стоит на месте и равна по высоте видимой
   части окна — форма справа прокручивается отдельно, фото при этом не уезжает. Высоту считаем сами (--jy-bh): у окна
   шапка и подвал разной высоты, а над колонками бывает строка таймера.
   jyPhotoView: окно просмотра. Фото открывается ПО ШИРИНЕ окна (а не целиком, как раньше) — текст бланка сразу крупный.
   Колесо мыши двигает фото вверх-вниз, как страницу; Ctrl+колесо, щипок и кнопки «−/+» меняют масштаб; мышью фото
   таскают; щелчок — прежний круг увеличений. Выбранный масштаб запоминается на этом компьютере и ставится у следующего
   заказа: бланки одинаковые, и подбирать увеличение на каждом заказе незачем. */
function jyCardFit(md,body,cols){
  md.classList.add('jy-tall');
  const fit=()=>{
    if(!md.isConnected)return;
    const off=cols.getBoundingClientRect().top-body.getBoundingClientRect().top+body.scrollTop;
    md.style.setProperty('--jy-bh',Math.max(240,Math.round(body.clientHeight-off-10))+'px');
  };
  fit();setTimeout(fit,60);setTimeout(fit,600);
  if(typeof ResizeObserver==='function'){const ro=new ResizeObserver(fit);ro.observe(body);const h=md.querySelector('.modal-head');if(h)ro.observe(h);}
  else window.addEventListener('resize',fit);
}
const JY_PV_KEY='jy_pv_zoom';
function jyPhotoView(pc){
  const wrap=pc.querySelector('.obig-wrap'),img=pc.querySelector('#obigMain');if(!wrap||!img)return;
  pc.classList.add('jy-pv');
  {const b=pc.closest('.jy-photo');if(b)b.classList.add('jy-pvb');}
  img.draggable=false;
  let s=1,cx=0,cy=0,rot=0,nw=0,nh=0,W=0,H=0,ready=false,lastBase=0,userK=null,saveT=null;
  try{const v=parseFloat(localStorage.getItem(JY_PV_KEY));if(v>1&&v<=5)userK=v;}catch(e){}
  const wide=()=>window.matchMedia('(min-width:901px)').matches;
  const bw=()=>rot%180?nh:nw,bh=()=>rot%180?nw:nh;
  const fitW=()=>W/bw(),fitAll=()=>Math.min(W/bw(),H/bh());
  const base=()=>wide()?fitW():fitAll();           // на телефоне — целиком, чтобы страница листалась пальцем
  const minS=()=>Math.min(fitAll(),fitW()),maxS=()=>Math.max(fitW()*6,3);
  const clamp=()=>{
    const mx=Math.max(0,(bw()*s-W)/2),my=Math.max(0,(bh()*s-H)/2);
    cx=Math.max(-mx,Math.min(mx,cx));cy=Math.max(-my,Math.min(my,cy));
  };
  const draw=()=>{
    img.style.transform=`translate(-50%,-50%) translate(${cx.toFixed(1)}px,${cy.toFixed(1)}px) scale(${s.toFixed(4)}) rotate(${rot}deg)`;
    // фото целиком в окне — палец листает страницу; увеличено — жест наш
    wrap.classList.toggle('jy-fit',bw()*s<=W+1&&bh()*s<=H+1);
  };
  const measure=()=>{
    const w=wrap.clientWidth,h=wrap.clientHeight;if(!w||!h||!nw||!nh)return;
    const k=(ready&&lastBase)?s/lastBase:null;
    W=w;H=h;lastBase=base();
    if(k==null){s=lastBase*((wide()&&userK)||1);cx=0;cy=0;}else s=lastBase*k;
    s=Math.max(minS(),Math.min(maxS(),s));
    ready=true;clamp();draw();
  };
  const onLoad=()=>{if(!img.naturalWidth)return;nw=img.naturalWidth;nh=img.naturalHeight;rot=0;ready=false;measure();};
  img.addEventListener('load',onLoad);
  if(img.complete&&img.naturalWidth)onLoad();
  if(typeof ResizeObserver==='function')new ResizeObserver(measure).observe(wrap);
  const save=()=>{
    clearTimeout(saveT);
    saveT=setTimeout(()=>{
      if(!ready||!wide())return;
      const k=Math.round(s/base()*100)/100;userK=(k>1.04&&k<=5)?k:null;
      try{if(userK)localStorage.setItem(JY_PV_KEY,String(userK));else localStorage.removeItem(JY_PV_KEY);}catch(e){}
    },250);
  };
  // масштаб вокруг точки (px,py — от центра окна): то, что под курсором, остаётся под курсором
  const zoomAt=(f,px,py)=>{
    if(!ready)return;
    const ns=Math.max(minS(),Math.min(maxS(),s*f));f=ns/s;if(Math.abs(f-1)<1e-4)return;
    cx=px-(px-cx)*f;cy=py-(py-cy)*f;s=ns;clamp();draw();save();
  };
  const rel=e=>{const r=wrap.getBoundingClientRect();return {x:e.clientX-r.left-r.width/2,y:e.clientY-r.top-r.height/2};};
  const rotBy=d=>{
    if(!ready)return;
    const k=s/lastBase;rot=((rot+d)%360+360)%360;lastBase=base();s=Math.max(minS(),Math.min(maxS(),lastBase*k));cx=0;cy=0;clamp();draw();
  };
  const fitToggle=()=>{
    if(!ready)return;
    const atBase=Math.abs(s/base()-1)<0.02;
    s=(atBase&&wide())?fitAll():base();cx=0;cy=0;clamp();draw();
    userK=null;clearTimeout(saveT);try{localStorage.removeItem(JY_PV_KEY);}catch(e){}
  };

  /* кнопки поверх фото: к «повернуть» добавляются масштаб, «вписать» и «на весь экран» */
  const bar=pc.querySelector('.obig-rotate');
  if(bar&&!bar.querySelector('.jy-pvz')){
    const mkb=(txt,ttl,fn,cls)=>{const b=document.createElement('button');b.type='button';b.className='btn sm jy-pvz'+(cls?' '+cls:'');b.textContent=txt;b.title=ttl;
      b.onclick=e=>{e.stopPropagation();fn();};return b;};
    const bL=bar.querySelector('#orotL'),bR=bar.querySelector('#orotR');
    bar.insertBefore(mkb('−','Уменьшить',()=>zoomAt(1/1.25,0,0)),bar.firstChild);
    bar.insertBefore(mkb('+','Увеличить',()=>zoomAt(1.25,0,0)),bL||null);
    bar.insertBefore(mkb('⤢','Вписать: по ширине окна / фото целиком. Сбрасывает запомненный масштаб',fitToggle),bL||null);
    if(bL){bL.textContent='↺';bL.title='Повернуть влево';bL.onclick=e=>{e.stopPropagation();rotBy(-90);};}
    if(bR){bR.textContent='↻';bR.title='Повернуть вправо';bR.onclick=e=>{e.stopPropagation();rotBy(90);};}
    bar.appendChild(mkb('🔍','Открыть фото на весь экран',()=>{
      if(img.dataset.oviewphoto&&typeof viewPhoto==='function')viewPhoto(img.dataset.oviewphoto);},'jy-pvfull'));
  }
  // «Распознать» и «Фото от другого заказа» — в тот же ряд под фото, а не двумя высокими кнопками на всю ширину
  if(bar){const ai=pc.querySelector('#oAiRecognize'),sw=pc.querySelector('#oPhotoSwap');
    if(ai){ai.title=ai.textContent.trim();ai.textContent='🤖 Распознать';bar.appendChild(ai);}
    if(sw){bar.appendChild(sw);}}
  wrap.title='Колесо — вверх и вниз · Ctrl + колесо или кнопки − / + — масштаб · мышью фото можно двигать';

  /* мышь и палец */
  const pts=new Map();let drag=null,pinch=null,moved=false;
  wrap.addEventListener('pointerdown',e=>{
    if(e.button||!ready)return;
    pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size===1){drag={x:e.clientX,y:e.clientY,cx,cy};moved=false;}
    else if(pts.size===2){const [a,b]=[...pts.values()];pinch={d:Math.hypot(a.x-b.x,a.y-b.y)||1,s};drag=null;moved=true;}
    try{wrap.setPointerCapture(e.pointerId);}catch(_){}
    if(e.pointerType==='mouse')e.preventDefault();
  });
  wrap.addEventListener('pointermove',e=>{
    if(!pts.has(e.pointerId))return;
    pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pinch&&pts.size>=2){
      const [a,b]=[...pts.values()],d=Math.hypot(a.x-b.x,a.y-b.y)||1;
      const m=rel({clientX:(a.x+b.x)/2,clientY:(a.y+b.y)/2});
      zoomAt(pinch.s*d/pinch.d/s,m.x,m.y);return;
    }
    if(!drag)return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(Math.abs(dx)>4||Math.abs(dy)>4){moved=true;wrap.classList.add('jy-drag');}
    if(!moved)return;
    cx=drag.cx+dx;cy=drag.cy+dy;clamp();draw();
  });
  const up=e=>{
    if(!pts.has(e.pointerId))return;
    pts.delete(e.pointerId);
    if(pts.size)return;
    wrap.classList.remove('jy-drag');
    const click=!moved&&e.type==='pointerup'&&drag;
    drag=null;pinch=null;
    if(!click)return;
    // щелчок: по ширине → крупнее → ещё крупнее → обратно (как раньше, только вокруг места щелчка)
    const k=s/base(),p=rel(e);
    if(k>=2.3){s=base();cx=0;cy=0;clamp();draw();save();}
    else zoomAt((k<1.3?1.7:2.8)*base()/s,p.x,p.y);
  };
  wrap.addEventListener('pointerup',up);
  wrap.addEventListener('pointercancel',up);
  wrap.addEventListener('wheel',e=>{
    if(!ready)return;
    const u=e.deltaMode===1?32:(e.deltaMode===2?H:1);
    if(e.ctrlKey||e.metaKey){
      e.preventDefault();
      const p=rel(e),dy=Math.max(-60,Math.min(60,e.deltaY*u));
      zoomAt(Math.exp(-dy*0.0045),p.x,p.y);return;
    }
    const overY=bh()*s>H+1,overX=bw()*s>W+1;
    if(!overY&&!overX)return;                      // фото целиком в окне — пусть листается сама карточка
    e.preventDefault();
    let dx=e.deltaX*u,dy=e.deltaY*u;
    if(e.shiftKey||!overY){dx=dx||dy;dy=0;}
    cx-=dx;cy-=dy;clamp();draw();
  },{passive:false});
}
function jyCardDress(c){
  const o=c.o,d=c.d,ro=c.ro,code=c.code;
  const first=document.getElementById('o_client');if(!first||typeof CPA_ICO==='undefined')return;
  const md=first.closest('.modal');if(!md)return;
  const body=md.querySelector('.modal-body'),split=body&&body.querySelector('.order-split');if(!split)return;
  const q=id=>md.querySelector('#'+id);
  const F=id=>{const el=q(id);return el?el.closest('.field'):null;};
  const mk=(tag,cls,html)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(html!=null)e.innerHTML=html;return e;};
  const put=(box,...els)=>{els.forEach(e=>{if(e)box.appendChild(e);});return box;};
  const blk=(ico,ttl,cls)=>mk('section','cpa-blk'+(cls?' '+cls:''),`<header><span class="cpa-ico">${CPA_ICO[ico]||''}</span><h4>${ttl}</h4></header>`);
  const pair=(a,b)=>(a&&b)?put(mk('div','cpa-g2'),a,b):(a||b);
  md.classList.add('cpa-card','jy-card');

  /* --- левая колонка: фото и переписка --- */
  const c1=mk('div','jy-col jy-c1'),c2=mk('div','jy-col jy-c2'),c3=mk('div','jy-col jy-c3');
  const ph=q('o_photos');
  if(ph){
    const b=blk('photo','Фото заказа','jy-photo');
    const open=mk('button','jy-hbtn','🔍 Открыть');open.type='button';open.title='Открыть фото на весь экран';
    open.onclick=()=>{const m=md.querySelector('#obigMain');
      if(m&&m.dataset.oviewphoto&&typeof viewPhoto==='function')viewPhoto(m.dataset.oviewphoto);else toast('Фото заказа нет');};
    b.querySelector('header').appendChild(open);
    if(ph.querySelector('#obigMain'))b.classList.add('jy-pvb');
    put(c1,put(b,ph));
  }
  // переписка: есть фото — она справа, внизу формы, и вся высота левой колонки остаётся фото (24.12.2026); нет фото — слева
  let bChat=null;
  const hasPhoto=!!(ph&&ph.querySelector('#obigMain'));
  const chatBox=q('o_chat_box'),chatF=chatBox&&chatBox.closest('.field');
  if(chatF){
    const b=blk('chat','WhatsApp','jy-wa');
    const sync=q('o_chat_sync');if(sync){sync.className='jy-hbtn';sync.style.marginLeft='';b.querySelector('header').appendChild(sync);}
    const sm=chatF.querySelector('small');if(sm){sm.className='cpa-note';sm.removeAttribute('style');chatF.appendChild(sm);}
    chatF.removeAttribute('style');
    put(b,chatF);
    if(hasPhoto)bChat=b;else put(c1,b);
  }

  /* --- средняя колонка: получатель, доставка и оплата, состав --- */
  const bRec=blk('user','Получатель');
  const fPhone=F('o_phone');
  if(fPhone){const cb=fPhone.querySelector('.call-btn'),w=fPhone.querySelector('.phone-wrap');if(cb&&w)w.appendChild(cb);}
  const fIdx=F('o_index');let idxHint=null;
  if(fIdx){
    idxHint=fIdx.querySelector('.hint');
    const lb=fIdx.querySelector('label');if(lb)lb.insertAdjacentHTML('beforeend',' <i class="jy-chip">6 цифр</i>');
  }
  put(bRec,F('o_client'),fPhone,fIdx,F('o_address'),F('o_comment'));
  if(idxHint){idxHint.className='cpa-note mail-only';if(fIdx.style.display==='none')idxHint.style.display='none';bRec.appendChild(idxHint);}

  const bDel=blk('send','Доставка и оплата','jy-del');
  const fDel=F('o_delivery'),fSize=F('o_size'),fSum=F('o_sum'),fW=F('o_weight');
  const segFor=(f,id)=>{const s=q(id);if(!f||!s)return;s.classList.add('jy-hid');s.insertAdjacentElement('afterend',mk('div','jy-seg'+(id==='o_size'?' jy-seg-size':'')));f.querySelector('.jy-seg').dataset.segfor=id;};
  segFor(fDel,'o_delivery');segFor(fSize,'o_size');
  const calc=mk('div','jy-calc');calc.hidden=true;
  const wHint=q('o_weight_hint');
  // «Оплачено отправителем» и подсказка к сумме жили внутри поля суммы — в новой карточке стоят отдельно, под расчётом
  let paidBox=null,sumHint=null;
  if(fSum){
    sumHint=fSum.querySelector('.hint');
    const lab=fSum.querySelector('label.o-paidorder'),via=q('o_payvia');
    if(lab){paidBox=mk('div','jy-paid');put(paidBox,lab,via);}
  }
  put(bDel,fDel,q('cityField'),F('o_deliver'),fSize,pair(fW,fSum),calc);
  if(wHint){wHint.className='cpa-note';bDel.appendChild(wHint);}
  put(bDel,paidBox);
  if(sumHint){sumHint.className='cpa-note';bDel.appendChild(sumHint);}

  const fGoods=q('o_goods_field');
  const bGoods=fGoods?put(blk('box','Состав','jy-goods'),fGoods):null;
  put(c2,bRec,bDel,bGoods);

  /* --- правая колонка: забор, почта, статусы, история --- */
  const bPick=blk('inbox','Забор');
  const fPc=F('o_pickupcity');
  if(fPc){const sp=fPc.querySelector('label span');if(sp){fPc.querySelector('label').title=sp.textContent.replace(/[()]/g,'').trim();sp.remove();}}
  put(bPick,F('o_sender'),q('fizlicoPickupAddrField'),pair(fPc,F('o_pickup')));

  const bPost=blk('plane','Почта','jy-post');
  const fTr=F('o_track');
  if(fTr){const w=q('o_track').parentElement;if(w&&w!==fTr){w.removeAttribute('style');w.className='cpa-track';}q('o_track').removeAttribute('style');q('o_track').placeholder='не присвоен';}
  put(bPost,fTr,pair(F('o_ip'),F('o_pay')));

  const bSt=blk('tag','Статусы','jy-st');
  const fSt=F('o_status');if(fSt)fSt.classList.add('jy-stmain');
  put(bSt,fSt,q('o_statuses_field'));

  const hist=q('o_hist'),fHist=hist&&hist.closest('.field');
  let bHist=null;
  if(fHist){
    bHist=mk('section','cpa-blk jy-histblk');put(bHist,fHist);
    const t=q('o_hist_toggle');if(t)t.insertAdjacentHTML('afterbegin',`<span class="cpa-ico">${CPA_ICO.clock}</span>`);
  }
  put(c3,bPick,bPost,bSt,bChat,bHist,q('kaspiBox'));

  /* --- всё, что в блоки не попало, не теряем: уходит в «Прочее» (поле без id — это «ID заказа», он теперь в шапке) --- */
  const rest=[...split.querySelectorAll('.oform-col .field')].filter(f=>f.querySelector('[id]')||f.id);
  if(rest.some(f=>f.style.display!=='none')){const b=blk('note','Прочее');rest.forEach(f=>b.appendChild(f));c2.appendChild(b);}
  const cols=mk('div','jy-cols'+(c1.children.length?'':' jy-nophoto'));
  put(cols,c1.children.length?c1:null,c2,c3);
  body.insertBefore(cols,split);
  split.hidden=true;split.style.display='none';
  if(!c1.children.length)md.classList.add('jy-narrow');
  else jyCardFit(md,body,cols);

  /* --- шапка и подвал --- */
  const head=md.querySelector('.modal-head'),h3=head&&head.querySelector('h3');
  if(h3){
    h3.innerHTML=`${o&&o.id?'Заказ':'Новый заказ'} <span class="cpa-mono">${esc(code)}</span> ${copyBtn(code)}`;
    h3.insertAdjacentHTML('beforebegin','<div class="cpa-eyebrow">Jyldam · заказ</div>');
    h3.insertAdjacentHTML('afterend','<div class="cpa-pills" id="o_pills"></div>');
    head.insertAdjacentHTML('beforeend','<div class="cpa-ids" id="o_strip"></div>');
  }
  const foot=md.querySelector('.modal-foot');
  if(foot){
    const p0=(o&&typeof pickupPhotos==='function'?pickupPhotos(o):[])[0];
    const info=p0&&p0.by?`Загрузил: ${esc(p0.by)}${p0.at?' · '+esc(fmtDate(p0.at)):''}`
      :(o&&o.created_at?`Создан: ${esc(typeof fmtDateTime==='function'?fmtDateTime(o.created_at):fmtDate(o.created_at))}`:'');
    if(info)foot.insertAdjacentHTML('afterbegin',`<div class="cpa-footinfo">${CPA_ICO.clock}<span>${info}</span></div>`);
  }

  /* --- то, что зависит от значений полей: метки шапки, полоса, переключатели, расчёт. Пересчитывается при правке
         и раз в полсекунды (сумму, трек и статус карточка меняет и сама — без событий), лишний раз не перерисовывает --- */
  const money=v=>{const n=parseFloat(String(v).replace(',','.'));return isFinite(n)?n.toLocaleString('ru-RU')+' ₸':'—';};
  const optText=id=>{const s=q(id);return s&&s.value&&s.selectedOptions[0]?s.selectedOptions[0].text.trim():'';};
  let last=null;
  const sync=()=>{
    const g=id=>{const e=q(id);return e?String(e.value||''):'';};
    const dl=g('o_delivery'),size=g('o_size'),courier=!!dl&&isCourierDelivery(dl);
    const paid=q('o_paidorder'),isPaid=!!(paid&&paid.checked);
    const pkRow=[...md.querySelectorAll('#o_statuses .ocst-row')].find(r=>(r.querySelector('.ocst-k')||{}).textContent===ORDER_STATUS_COL_LABEL.pickup);
    const pkV=pkRow&&pkRow.querySelector('.ocst-v');
    let pkText=pkV&&!pkV.querySelector('.ocst-na')?pkV.textContent.trim():'';if(/^[—\-]/.test(pkText))pkText='';
    const sizeSel=q('o_size'),delSel=q('o_delivery');
    const bad=(delSel&&delSel.style.borderColor?'d':'')+(sizeSel&&sizeSel.style.borderColor?'s':'');
    const sig=[g('o_status'),optText('o_status'),dl,size,g('o_sender'),g('o_pickupcity'),g('o_pickup'),g('o_track'),g('o_sum'),g('o_weight'),g('o_city'),isPaid,pkText,
      sizeSel?sizeSel.options.length:0,delSel?delSel.options.length:0,bad].join('|');
    if(sig===last)return;last=sig;
    // метки в шапке
    const pill=(t,ttl,tone)=>t?`<span class="cpa-pill" data-tone="${tone||jyStTone(t)||'grey'}" title="${esc(ttl)}"><i></i>${esc(t)}</span>`:'';
    const pills=q('o_pills');
    if(pills)pills.innerHTML=pill(optText('o_status'),'Статус заказа JYLDAM',jyStTone(optText('o_status'))||'blue')+pill(pkText,'Статус заборщика')
      +(dl?`<span class="cpa-pill" data-tone="plain" title="Тип доставки и размер пакета">${CPA_ICO.pin}${courier?'Курьерская':'Почтовая'}${size?' · '+esc(size):''}</span>`:'');
    // полоса под заголовком
    const strip=q('o_strip');
    if(strip){
      const sender=g('o_sender').trim(),track=g('o_track').trim(),pd=g('o_pickup');
      const nil='<b class="nil">—</b>';
      strip.innerHTML=`<div><span>Отправитель</span><p>${sender?`<em class="cpa-ava">${esc(sender[0].toUpperCase())}</em><b title="${esc(sender)}">${esc(sender)}</b>`:nil}</p></div>
        <div><span>Забор</span><p>${optText('o_pickupcity')?`<b>${esc(optText('o_pickupcity'))}</b>`:nil}${pd?`<i>· ${esc(fmtDate(pd))}</i>`:''}</p></div>
        ${courier?`<div><span>Город доставки</span><p>${optText('o_city')?`<b>${esc(optText('o_city'))}</b>`:nil}</p></div>`
          :`<div><span>Трек Казпочты</span><p>${track?`<b class="cpa-mono">${esc(track)}</b>${copyBtn(track)}`:'<b class="nil">не присвоен</b>'}</p></div>`}
        <div><span>К оплате получателем</span><p><b class="jy-pay">${isPaid?'0 ₸':money(g('o_sum'))}</b>${isPaid?'<i>· оплатил отправитель</i>':''}</p></div>`;
    }
    // переключатели вместо списков «Тип доставки» и «Размер пакета» — нажатие ставит значение в тот же список
    const sizes=packageSizesFor(typeof c.partner==='function'?c.partner():null);
    md.querySelectorAll('.jy-seg').forEach(seg=>{
      const s=q(seg.dataset.segfor);if(!s)return;
      const isSize=seg.dataset.segfor==='o_size';
      const wasBad=seg.classList.contains('bad'),isBad=!!s.style.borderColor;
      seg.classList.toggle('bad',isBad);
      if(isBad&&!wasBad){try{seg.scrollIntoView({block:'center',behavior:'smooth'});}catch(e){}}   // сам список спрятан — к месту ошибки подводим переключатель
      seg.innerHTML=[...s.options].filter(x=>x.value).map(x=>{
        const cfg=isSize?sizes[x.value]:null;
        const price=cfg?(courier?cfg.courier:cfg.mail):null;
        return `<button type="button" data-segv="${esc(x.value)}" class="${x.value===s.value?'on':''}" ${s.disabled?'disabled':''}><b>${esc(isSize?x.text.replace(' — ',' · '):x.text)}</b>${price!=null?`<small>${esc(money(price))}</small>`:''}</button>`;
      }).join('');
    });
    // расчёт суммы: тариф по размеру + надбавка за вес — теми же функциями, что считает сама карточка
    const cfg=size&&sizes[size],base=cfg?(courier?cfg.courier:cfg.mail):null;
    if(dl&&base!=null){
      const extra=weightSurcharge(parseWeight(g('o_weight')),courier,false)||0;
      calc.hidden=false;
      calc.innerHTML=`<span>Тариф ${esc(size)} <b>${esc(money(base))}</b>${extra?` + перевес <b>${esc(money(extra))}</b>`:''}</span><strong>= ${esc(money(base+extra))}</strong>`;
    }else{calc.hidden=true;calc.innerHTML='';}
    const pt=bPost.querySelector('h4');if(pt)pt.textContent=courier?'Оплата':'Почта';
  };
  md.addEventListener('click',e=>{
    const b=e.target.closest('[data-segv]');if(!b||b.disabled)return;
    const s=q(b.closest('.jy-seg').dataset.segfor);if(!s||s.disabled)return;
    s.style.borderColor='';s.value=b.dataset.segv;
    s.dispatchEvent(new Event('change',{bubbles:true}));
    sync();
  });
  md.addEventListener('input',()=>sync());
  md.addEventListener('change',()=>sync());
  sync();
  const tick=setInterval(()=>{if(!document.body.contains(md)){clearInterval(tick);return;}sync();},500);
}
function orderModal(id,readonly){
  // карточку можно открыть и САМИМ ЗАКАЗОМ (объектом) — только на просмотр: так её открывает входящий звонок
  // оператору, у которого нет раздела «Заказы» (cdJyOpen, js/44). В S.orders такой заказ не кладём.
  const byRow=!!(id&&typeof id==='object');
  let paidWDelta=0;   // Барахолка, «Оплачено отправителем»: на сколько смена веса в этой карточке изменила цену доставки
  const o=byRow?id:(id?S.orders.find(x=>x.id===id):null);
  if(byRow){id=o.id;readonly=true;}
  const today=localToday();
  const code=o?o.code:genOrderCode();
  const d=o||{code,sender:'',partner_id:'',pickup_date:today,weight:'',client:'',phone:'',courier_city_id:'',pickup_city_id:'',address:'',qty:'',status_id:defaultOrderStatusId(),delivery_id:'',index:'',track:'',sales_id:'',processor_id:'',cost:'',pay_date:'',post_ip_id:'',order_courier_id:''};
  // Заготовка — только для НОВОГО заказа и только один раз: дальше карточка обычная.
  let afterSave=null;
  if(!o&&orderPrefill){
    afterSave=orderPrefill._afterSave||null;
    delete orderPrefill._afterSave;          // в базу это поле уходить не должно
    Object.assign(d,orderPrefill);
    orderPrefill=null;
  }
  // размеры пакетов — сразу по партнёру из поля «Отправитель», если он уже известен (для первичной
  // отрисовки формы; при смене отправителя/типа доставки дальше пересчитывается через findPartner())
  const _initPartner=d.sender?S.partners.find(pp=>(pp.name||'').trim().toLowerCase()===d.sender.trim().toLowerCase()):null;
  // Партнёр заказа — по id, а если его нет, по имени отправителя из поля. Нужен и при
  // отрисовке (размеры/тариф), и при сохранении (раздел калькуляции, надбавка менеджера),
  // поэтому объявлен на уровне всей карточки: ниже такой же поиск жил внутри блока
  // `if(!ro)`, и сохранение падало на нём с ReferenceError.
  const cardPartner=()=>{
    if(d.partner_id){const p=S.partners.find(x=>x.id===d.partner_id);if(p)return p;}
    const name=(($('o_sender')&&$('o_sender').value)||d.sender||'').trim().toLowerCase().replace(/\s+/g,' ');
    if(!name)return null;
    return S.partners.find(x=>(x.name||'').trim().toLowerCase().replace(/\s+/g,' ')===name)||null;
  };
  /* ПРИВЯЗКА ЗАКАЗА К КАРТОЧКЕ ПАРТНЁРА (30.11.2026). Карточка писала только название
     отправителя, а orders.partner_id получали лишь заказы из заявки. Заказ, заведённый кнопкой
     «Создать заказ», оставался без привязки: взаиморасчёты не могли открыть по нему долг
     («плательщик не определён»), а смена менеджера в карточке партнёра его не касалась.
     Привязываем, только когда название в поле совпало РОВНО с одним партнёром: при двух
     одноимённых карточках выбирать за человека нельзя. */
  const senderPartnerId=(name)=>{
    const key=v=>String(v||'').trim().toLowerCase().replace(/ё/g,'е').replace(/[«»“”„']/g,'"').replace(/\s+/g,' ');
    const k=key(name);if(!k)return null;
    const hit=(S.partners||[]).filter(x=>key(x.name)===k);
    return hit.length===1?hit[0].id:null;
  };
  const _initSizes=packageSizesFor(_initPartner);
  // Менеджер «Заполнения» правит ровно тот заказ, который сам взял в работу, — и
  // только пока захват живой. Общего права на «Заказы заборов» у него нет, и
  // выдавать его ради этого не надо: тогда он получил бы доступ ко всем заказам.
  // Без этой проверки карточка открывалась заблокированной и заполнить её было нельзя.
  const myClaimed=!!(o&&S.me&&o.claimed_by===S.me.id&&typeof fillClaimAlive==='function'&&fillClaimAlive(o)
    &&typeof canMod==='function'&&canMod('filling'));
  // Раздел карточки нужен ПРЯМО ЗДЕСЬ: у менеджера Барахолки прав на заказы заборов нет,
  // и без этого его карточка открывалась бы только на просмотр (см. canOrder).
  const cardBar=isBaraholkaOrder(o)||isBaraholkaOrder(d);
  // новый заказ Барахолки: «ИП для Почты» по умолчанию (то же ставит база — триггер orders_bar_post_ip)
  if(!o&&cardBar&&!d.post_ip_id){const _bip=(S.post_ips||[]).find(x=>x.bar_default);if(_bip)d.post_ip_id=_bip.id;}
  const ro=readonly||!(canOrder('edit',cardBar)||myClaimed);const dis=ro?'disabled':'';
  // Сохранение карточки держим в переменной: им пользуется не только кнопка «Сохранить»,
  // но и «Получить трек» с «Отправить в KET». И трек, и отправка читают заказ на сервере
  // ИЗ БАЗЫ, поэтому перед ними карточку надо сохранить — иначе всё, что человек только
  // что набрал, для них не существует.
  let saveOrderCard=null;
  // У заказов Барахолки фото бланка не бывает вовсе — их заводят реестром из Excel.
  // Пустая колонка под фото забирала половину ширины карточки, поэтому без фото карточка
  // становится одноколоночной: форма во всю ширину, KET и переписка под ней (класс
  // nophoto, правила в CSS рядом с мобильными — там та же перестановка).
  /* ПРИЗНАК БАРАХОЛКИ У НОВОГО ЗАКАЗА БЕРЁТСЯ ИЗ ЗАГОТОВКИ (21.10.2026). `calc_group`
     проставляется только при СОХРАНЕНИИ (от партнёра), поэтому у свежей карточки со
     сканера его ещё нет — и карточка открывалась с пустой колонкой под фото, хотя фото у
     этих заказов не бывает вовсе. Сканер кладёт признак прямо в заготовку, и дальше по
     нему прячутся и остальные поля (ниже). */
  // С 04.12.2026: у заказа Барахолки из заявки на забор фото есть — тогда карточка обычная, с фото слева.
  const cardNoPhoto=cardBar&&!(o&&typeof pickupPhotos==='function'&&pickupPhotos(o).length);
  /* ЧЕГО В КАРТОЧКЕ БАРАХОЛКИ НЕТ (просьба владельца 21.10.2026, со скриншотом):
     город забора — там всегда Алматы и ставится сам; размер пакета — надбавок за размер у
     этой ветки нет; тип доставки — она вся почтовая;
     дата оплаты — внутри карточки не нужна.
     «ИП для Почты» с 08.12.2026 в карточке Барахолки ВИДЕН (просьба владельца): новому заказу
     ставится ИП по умолчанию (post_ips.bar_default — ИП Бэтмен), то же правило стоит в базе.

     ПРЯЧЕМ СТИЛЕМ, А НЕ ВЫРЕЗАЕМ ИЗ РАЗМЕТКИ: сохранение читает эти поля по id
     (`val('o_delivery')` и прочие), и без них карточка перестала бы сохраняться вовсе —
     тип доставки там ещё и обязателен. Значения при этом уходят те, что подставила
     заготовка: почтовая доставка, город и сумма партнёра. */
  const barHide=cardBar?' style="display:none"':'';
  showModal(id?('Заказ '+code):('Новый заказ '+code),`
    <div class="order-split${cardNoPhoto?' nophoto':''}">
      <div class="ophoto-col">
        ${cardNoPhoto?'':orderBigPhotoHtml(o,!ro)}
        ${(o&&o.id&&!ro&&cardBar&&(KET_SEND_BTN||o.ket_id))?`<div class="field full" style="margin-top:14px"><label>KET</label>
          <div style="border:1px solid var(--line);border-radius:10px;padding:12px;background:var(--card)">
            ${o.ket_id?`<div style="margin-bottom:8px"><span class="ket-badge" style="font-size:12px;padding:3px 10px">✓ Отправлен в KET</span><div style="font-size:12px;color:var(--muted);margin-top:6px">ID <strong>${esc(o.ket_id)}</strong>${o.ket_track?(' · трек '+esc(o.ket_track)):''}${o.ket_synced_at?(' · '+esc(fmtDate(o.ket_synced_at))):''}</div></div>`:'<div style="font-size:13px;color:var(--muted);margin-bottom:8px">Ещё не отправлен в KET</div>'}
            ${KET_SEND_BTN?`<button type="button" class="btn sm ${o.ket_id?'ghost':''}" data-ketsend="${o.id}">${o.ket_id?'Отправить повторно':'Отправить в KET'}</button>`:''}
            <button type="button" class="btn ghost sm" data-ketinfo="${o.id}" style="${KET_SEND_BTN?'margin-left:6px':''}" title="Что именно ушло в KET и что он ответил">🔍 Что ушло</button>
          </div></div>`:''}
        ${(o&&o.id&&o.phone)?`<div class="field full" style="margin-top:14px"><label>💬 Переписка с получателем (WhatsApp) <button type="button" class="btn ghost sm" id="o_chat_sync" style="margin-left:8px">🔄 Загрузить историю</button></label>
          <small style="color:var(--muted);font-size:12px">Новые сообщения приходят сами; старую переписку (до подключения) нужно подтянуть кнопкой выше — один раз</small>
          <div id="o_chat_box" style="border:1px solid var(--line);border-radius:10px;max-height:260px;overflow-y:auto;padding:10px;background:#fafafa;display:flex;flex-direction:column;margin-top:6px">
            <div class="hint">Загрузка…</div>
          </div>
          <!-- Поле ответа убрано 02.10.2026: переписку здесь читают, а пишут получателю
               из самого WhatsApp. Загрузка истории и чтение остались. -->
        </div>`:''}
      </div>
      <div class="oform-col">
    <div class="grid2">
      <div class="field"><label>ID заказа ${copyBtn(code)}</label><input value="${esc(code)}" readonly style="font-family:'Fraunces',serif;font-weight:900;letter-spacing:1px"></div>
      <div class="field"><label>Дата забора</label><input type="date" id="o_pickup" value="${esc(d.pickup_date||'')}" ${dis}></div>
      <div class="field"><label>Отправитель</label><input id="o_sender" list="partnersList" autocomplete="off" value="${esc(d.sender)}" ${dis}><datalist id="partnersList">${S.partners.map(p=>`<option value="${esc(p.name)}"></option>`).join('')}</datalist></div>
      <div class="field"${barHide}><label>Город забора <span style="color:var(--muted);font-weight:400;font-size:11px">(откуда забрали)</span></label><select id="o_pickupcity" ${dis}><option value="">—</option>${S.cities.map(c=>`<option value="${c.id}" ${d.pickup_city_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field full" id="fizlicoPickupAddrField" style="${(_initPartner&&isFizlicoPartner(_initPartner))?'':'display:none'}"><label>Адрес откуда забрали (физ. лицо)</label><input id="o_fizlico_pickup_addr" value="${esc(d.fizlico_pickup_address||'')}" placeholder="реальный адрес, где забрали посылку у этого клиента" ${dis}></div>
      <div class="field"><label>ФИО клиента${cardBar?' *':''}</label><input id="o_client" value="${esc(d.client)}" ${dis}></div>
      <div class="field"><label class="lbl-call">Телефон клиента <span style="color:var(--rust)">*</span>${typeof callBtn==='function'?callBtn(d.phone,o&&o.id||'','o_phone'):''}</label><input id="o_phone" inputmode="numeric" ${dis}></div>
      <div class="field mail-only" style="${isCourierDelivery(d.delivery_id)?'display:none':''}"><label>Индекс${cardBar?' *':''}</label><input id="o_index" inputmode="numeric" maxlength="7" placeholder="010010" value="${esc(d.index)}" ${dis}><span class="hint">Ровно 6 цифр. По нему Казпочта выдаёт трек и маршрутизирует посылку, он же печатается на бланке. Новый индекс вида Z05P5C8 переведётся в индекс отделения сам.</span><div id="o_index_info" class="idx-info"></div></div>
      <div class="field"><label>Сумма заказа (₸)</label><input type="number" min="0" id="o_sum" value="${esc(orderFaceSumInput(d))}" ${dis} ${d.paid_by_sender?'disabled':''}><div id="o_sum_note" class="sum-note" style="${d.paid_by_sender?'':'display:none'}">${d.paid_by_sender?esc(orderPaidNoteText(orderRememberedPrice(d))):''}</div><span class="hint">Подставляется из размера пакета или тарифа партнёра по типу доставки. Можно изменить вручную. Если стоит «Оплачено отправителем», здесь 0: получатель не платит, а цена доставки (она подписана под полем) уходит во взаиморасчёты.</span>${isStaff()?`<label class="o-paidorder"><input type="checkbox" id="o_paidorder" ${d.paid_by_sender?'checked':''} ${dis}> Оплачено отправителем <span style="font-weight:400;color:var(--muted);font-size:12px">(получатель не платит, во взаиморасчётах — тариф партнёра)</span></label>
        <div id="o_payvia" style="margin-top:8px;${d.paid_by_sender?'':'display:none'}">
          <label class="o-paidorder"><input type="radio" name="o_payvia" value="partner_self" ${d.sender_pay_via==='partner_self'?'checked':''} ${dis}> Платит партнёр по своим условиям</label>
          <label class="o-paidorder"><input type="radio" name="o_payvia" value="pickup_gold" ${d.sender_pay_via==='pickup_gold'?'checked':''} ${dis}> Курьер получил на свой Kaspi Gold</label>
        </div>`:''}</div>
      <div class="field"${barHide}><label>Размер пакета</label><select id="o_size" style="width:100%" ${dis}>${Object.entries(_initSizes).map(([k,v])=>`<option value="${k}" ${d.size===k?'selected':''}>${esc(v.label)}</option>`).join('')}</select><span class="hint" id="o_size_hint">Почта ${_initSizes.S.mail}/${_initSizes.M.mail}/${_initSizes.L.mail} · Курьер ${_initSizes.S.courier}/${_initSizes.M.courier}/${_initSizes.L.courier} ₸ (S/M/L)${_initPartner?(_initPartner.is_protected?' — 🔒 неприкосновенный, фиксированная цена по тарифу '+esc(_initPartner.name):' — по тарифу '+esc(_initPartner.name)):' — базовые значения (партнёр ещё не определён)'}. Сумма подставится автоматически по типу доставки.</span></div>
      <!-- ТИП ДОСТАВКИ. Пустой пункт «—» показывается ТОЛЬКО пока тип не выбран (просьба
           владельца 10.10.2026: «пусть будет только курьерская и почтовая»). У заказа с
           выбранным типом он не нужен вовсе — выбрать «ничего» там нельзя, сохранение
           всё равно потребует тип.
           А вот у НОВОГО заказа пустой пункт обязателен: без него список молча покажет
           первый вариант, и заказ сохранится почтовым, хотя тип никто не выбирал. Тип
           тянет за собой всё остальное — город, сумму, трек у Казпочты, видимость на
           складе, — и молча решать его за человека нельзя. -->
      <div class="field"${barHide}><label>Тип доставки <span style="color:var(--rust)">*</span></label><select id="o_delivery" ${dis}>${d.delivery_id?'':'<option value="">—</option>'}${S.delivery.filter(x=>/курьер|почт/i.test(x.name||'')).map(x=>`<option value="${x.id}" ${d.delivery_id===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div class="field" id="cityField" style="${isCourierDelivery(d.delivery_id)?'':'display:none'}"><label>Город (курьерская) <span style="color:var(--rust)">*</span></label><select id="o_city" ${dis}><option value="">—</option>${S.courier_cities.map(c=>`<option value="${c.id}" ${d.courier_city_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
      <!-- Адрес у Барахолки — в ДВЕ строки (просьба владельца 21.10.2026: «адрес слишком
           маленький, увеличь эту строку»). В компактной карточке поле живёт в колонке шириной
           около 330 px, и адрес вроде «Караганды обл. Каркаралы ауд. Теректи ауылы» в одну
           строку просто не виден — приходилось возить курсором. Поле то же самое (id
           o_address), меняется только тип: сохранение читает его через val(), а подсказка по
           индексу пишет в .value — оба работают с textarea без правок. У обычных заказов
           оставлен input: там колонка вдвое шире, а перенос строки в адресе не нужен. -->
      <div class="field full"><label>Адрес получателя</label>${cardBar
        ? `<textarea id="o_address" rows="2" style="resize:vertical;min-height:62px" ${dis}>${esc(d.address)}</textarea>`
        : `<textarea id="o_address" rows="2" ${dis}>${esc(d.address)}</textarea>`}<div id="o_addr_info" class="idx-info"></div></div>
      ${cardBar?'':`<div class="field full"><label>Комментарий <span style="font-weight:400;color:var(--muted)">— видит курьер на заказе</span></label><textarea id="o_comment" rows="2" maxlength="500" placeholder="Например: позвонить за час, код домофона, оставить у соседей" style="resize:vertical" ${dis}>${esc((o&&o.comment)||d.comment||'')}</textarea></div>`}
      <div class="field"><label>${cardBar?'Статус заказа':'Статус заказа JYLDAM'}</label><select id="o_status" ${dis}>${orderStatusOptions(d.status_id,{bar:cardBar,kind:orderStatusKindOf(d),empty:'—'})}</select></div>
      <div class="field"><label>Вес (кг)${cardBar?' *':''}</label><input type="text" inputmode="decimal" id="o_weight" value="${esc(fmtWeight(d.weight))}" placeholder="0,000" ${dis}><span class="hint" id="o_weight_hint">Три знака после запятой — как на весах. Недостающие нули система допишет сама: 1,3 → 1,300.</span></div>
      <div class="field mail-only" style="${isCourierDelivery(d.delivery_id)?'display:none':''}"><label>Трек-код</label>
        <div style="display:flex;gap:8px">
          <input id="o_track" value="${esc(d.track)}" ${dis} style="flex:1">
          ${(o&&o.id&&!ro)?`<button type="button" class="btn ghost sm" id="o_kazpost_btn" style="white-space:nowrap">📮 Получить трек</button>`:''}
        </div>
        ${String(d.track||'').trim()?`<a class="inbc-postlink" href="https://post.kz/services/postal/${encodeURIComponent(String(d.track).trim().toUpperCase())}" target="_blank" rel="noopener">📮 Отследить на post.kz</a>`:''}
      </div>
      <div class="field"${barHide}><label>Дата оплаты</label><input type="date" id="o_pay" value="${esc(d.pay_date||'')}" ${dis}></div>
      <div class="field courier-only" style="${isCourierDelivery(d.delivery_id)?'':'display:none'}"><label>Дата доставки</label><input type="date" id="o_deliver" min="${localToday()}" value="${esc(d.deliver_date||'')}" ${dis}></div>
      <div class="field full mail-only" style="${isCourierDelivery(d.delivery_id)?'display:none':''}"><label>ИП для Почты</label><select id="o_ip" ${dis}><option value="">—</option>${S.post_ips.map(s=>`<option value="${s.id}" ${d.post_ip_id===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select></div>
      ${orderCardStatusesHtml(o,cardBar)}
      ${orderHistoryHtml(o)}
      ${(o&&o.id)?`<div class="field full" id="o_goods_field"><label>Состав</label><div id="o_goods">${orderGoodsText(o)?`<span class="order-goods">${esc(orderGoodsText(o))}</span>`:'Загрузка состава…'}</div>${ro?'':'<button type="button" class="btn ghost sm" id="o_goods_edit" style="margin-top:8px">Принять товары</button>'}</div>`:''}
    </div>
      </div>
    </div>`,
    ro?null:(saveOrderCard=async()=>{
      // телефон клиента обязателен
      const phoneDigits=phoneVal('o_phone');
      if(!phoneDigits||phoneDigits.length<10){toast('Укажите номер телефона клиента');const pf=$('o_phone');if(pf){pf.focus();pf.style.borderColor='var(--rust)';}return false;}
      // тип доставки обязателен — без него заказ не считается обработанным (например, для
      // «Сортировки» на складе) и непонятно, какой набор полей (курьер/почта) заполнять
      if(!val('o_delivery')){toast('Выберите тип доставки');const df=$('o_delivery');if(df){df.focus();df.style.borderColor='var(--rust)';}return false;}
      // вес: принимаем и «1,3», и «1.3»; в базу кладём число, округлённое до грамма
      const weightVal=parseWeight(val('o_weight'));
      /* В БАРАХОЛКЕ ВЕС ОБЯЗАТЕЛЕН (просьба владельца 21.10.2026). ФИО и индекс и так
         требовались (проверки ниже), а вес — нет: пустое поле давало ноль и проходило.
         А без веса не посчитать надбавку за перевес и нечего передать в KET полем
         actual_weight — дослать его потом нечем (раздел 6b). В остальных разделах вес
         по-прежнему необязателен: там заказ заводят до взвешивания. */
      if(cardBar&&!val('o_weight').trim()){
        toast('Укажите вес — например 1,300');
        const wf=$('o_weight');if(wf){wf.focus();wf.style.borderColor='var(--rust)';}
        return false;
      }
      if(isNaN(weightVal)){
        toast('Вес указан неверно — например 1,300');
        const wf=$('o_weight');if(wf){wf.focus();wf.style.borderColor='var(--rust)';}
        return false;
      }
      // ФИО получателя обязательно: без него заказ не считается обработанным (та же проверка
      // стоит в «Сортировке» — orderIsProcessed), и на бланк Казпочты печатать нечего.
      if(!val('o_client').trim()){
        toast('Укажите ФИО клиента');
        const cf=$('o_client');if(cf){cf.focus();cf.style.borderColor='var(--rust)';}
        return false;
      }
      /* ГОРОД ОБЯЗАТЕЛЕН У КУРЬЕРСКИХ (просьба владельца 24.10.2026) — это ровно
         та же пара, что индекс у почтовых: у каждого типа доставки своё поле
         назначения, и без него заказ недоделан.

         Почему это не мелочь: по `courier_city_id` «Сортировка» показывает
         кладовщику, куда класть посылку (orderDestCityId), «Межгород» строит
         маршрут и делит доли коробок, а Калькуляция берёт городские ставки.
         Без города заказ проходил сохранение насквозь и всплывал уже на складе —
         посылка есть, а куда её везти, не знает никто.

         Барахолки это не касается: она вся почтовая, и ветка не срабатывает. */
      if(isCourierDelivery(val('o_delivery'))&&!val('o_city')){
        toast('Выберите город (курьерская)');
        const gf=$('o_city');if(gf){gf.focus();gf.style.borderColor='var(--rust)';}
        return false;
      }
      // Индекс обязателен для ПОЧТОВЫХ заказов: по нему Казпочта выдаёт трек и маршрутизирует
      // посылку, он же печатается на бланке. У курьерских индекса нет вовсе — там поле скрыто,
      // и требовать его было бы бессмыслицей.
      if(!isCourierDelivery(val('o_delivery'))&&!val('o_index').trim()){
        toast('Укажите индекс получателя — 6 цифр');
        const inf=$('o_index');if(inf){inf.focus();inf.style.borderColor='var(--rust)';}
        return false;
      }
      // Индекс: либо пусто, либо ровно 6 цифр. Ошибаются тут часто — со справочных сайтов
      // копируют вместе с внутренним кодом страницы вроде «Z00E7C2», и заказ уходит с
      // мусором в индексе. Всплывает это поздно и дважды: Казпочта отказывается выдавать
      // трек, а на бланке печатается неверный индекс получателя.
      const idxVal=val('o_index').trim();
      if(idxVal&&!/^\d{6}$/.test(idxVal)){
        toast('Индекс должен быть ровно из 6 цифр — например 010010');
        const inf=$('o_index');if(inf){inf.focus();inf.style.borderColor='var(--rust)';}
        return false;
      }
      // ТРЕК — ОДИН НА ОДНУ ПОСЫЛКУ.
      //
      // Два заказа с одним треком — это две посылки, которые Казпочта считает одной:
      // статус, доставка и претензия достанутся одной из них, а вторая исчезнет из
      // отслеживания. Причин задвоения хватает: ручной ввод с бланка, копирование
      // строки из реестра, повторный запрос трека до сохранения карточки.
      //
      // Проверяем ЗАПРОСОМ К БАЗЕ, а не по S.orders: в памяти вкладки после входа лежат
      // только сегодняшние заказы, а трек мог уйти на вчерашний. В базе стоит ещё и
      // уникальный индекс (db/20) — он ловит все остальные пути, включая кабинет
      // партнёра и загрузку из Excel; здесь же просто понятное сообщение заранее.
      const trackVal=val('o_track').trim();
      // НОВЫЙ ЗАКАЗ БАРАХОЛКИ — трек строго по виду (две буквы, 9 цифр, KZ): его могли поправить
      // в карточке уже после сканера. У существующих заказов проверки нет — там треки из реестров.
      if(cardBar&&!id&&typeof barTrackProblem==='function'){
        const bad=barTrackProblem(typeof impTrackKey==='function'?impTrackKey(trackVal):trackVal.toUpperCase());
        if(bad){
          toast('Трек-номер неверный: '+bad+'. '+(typeof BAR_TRACK_HINT!=='undefined'?BAR_TRACK_HINT:''),7000);
          const tf=$('o_track');if(tf){tf.focus();tf.style.borderColor='var(--rust)';}
          return false;
        }
      }
      if(trackVal){
        let q=sb.from('orders').select('id,code').eq('track',trackVal).limit(1);
        if(id)q=q.neq('id',id);
        const {data:dup,error:dupErr}=await q;
        if(dupErr)console.error('track dup check',dupErr);
        if(dup&&dup.length){
          toast(`Этот трек уже стоит у заказа № ${dup[0].code||''} — один трек на одну посылку`,8000);
          const tf=$('o_track');if(tf){tf.focus();tf.style.borderColor='var(--rust)';}
          return false;
        }
      }
      const row={code,sender:val('o_sender').trim(),pickup_date:val('o_pickup')||null,
        weight:weightVal,client:val('o_client').trim(),phone:phoneDigits,
        courier_city_id:isCourierDelivery(val('o_delivery'))?(val('o_city')||null):null,address:val('o_address').trim(),
        fizlico_pickup_address:$('o_fizlico_pickup_addr')?val('o_fizlico_pickup_addr').trim()||null:null,
        pickup_city_id:val('o_pickupcity')||null,
        // «Город (почтовая)» убран из карточки 28.09.2026 по просьбе владельца.
        // Поле в базе осталось: у старых заказов там данные, и затирать их нечем — просто не
        // трогаем. Город почтового заказа теперь нигде не заполняется, и в «Сортировке» он
        // будет пустым; если понадобится, поле возвращается одной строкой разметки.
        ...(o&&o.city_id!=null?{}:{city_id:null}),
        // «Комментарий» убирали вместе с городом и вернули 24.12.2026 (слово владельца): его пишут админы,
        // курьер видит на заказе в своём кабинете. Пишем, только если текст меняли в этой карточке, —
        // иначе карточка, открытая давно, затёрла бы комментарий, написанный тем временем из таблицы.
        ...(()=>{const ce=$('o_comment');if(!ce)return {};
          const nv=String(ce.value||'').trim()||null,ov=String((o&&o.comment)||'').trim()||null;
          return nv===ov?{}:{comment:nv};})(),
        order_sum:(val('o_sum')!==''?parseFloat(val('o_sum')):null),
        status_id:val('o_status')||null,delivery_id:val('o_delivery')||null,
        index:val('o_index').trim(),track:val('o_track').trim(),sales_id:d.sales_id||null,processor_id:d.processor_id||null,
        cost:(val('o_sum')!==''?parseFloat(val('o_sum')):0),pay_date:val('o_pay')||null,deliver_date:val('o_deliver')||null,post_ip_id:val('o_ip')||null,
        size:val('o_size')||null,
        // поле «Курьер по заказам» убрано из карточки 23.12.2026 (слово владельца: справочник устарел, курьера
        // назначают по номеру сотрудника). У старых заказов прежнее значение сохраняем, новым оно не ставится.
        order_courier_id:(o&&o.order_courier_id)||null};
      // Название не совпало ни с одним партнёром — привязку не трогаем: у заказа из заявки она
      // могла быть проставлена раньше.
      {const pid=senderPartnerId(row.sender);if(pid&&pid!==((o&&o.partner_id)||null))row.partner_id=pid;}
      // Новый заказ получает раздел от партнёра; у существующего не трогаем —
      // он мог быть выставлен вручную или создан, когда партнёр был другим.
      if(!id&&typeof baraholkaReady==='function'&&baraholkaReady()){
        const pt=cardPartner();
        row.calc_group=(pt&&pt.is_baraholka)?'baraholka':null;
      }
      // Надбавку менеджера запоминаем в заказе, иначе подъём тарифа партнёру
      // пересчитал бы прошлые месяцы задним числом. Берём снимок при сохранении, а
      // не при создании «болванки»: та рождается курьерской, а тип выбирают позже,
      // и снимок ушёл бы от курьерского тарифа вместо почтового.
      if(typeof salesMarginReady==='function'&&salesMarginReady()
         &&(!o||o.sales_margin==null)&&row.sales_id&&row.delivery_id){
        row.sales_margin=salesMarginFor(Object.assign({},row,{partner_id:(cardPartner()||{}).id}),
          (row.pickup_date||localToday()).slice(0,7));
      }
      // галочка «Оплачено отправителем»: сумма→0 (исходная запоминается), снятие — возврат.
      // Смена типа доставки берёт цену нового тарифа. Прежняя запомненная сумма не остаётся.
      const deliveryChanged=!!(o&&String(o.delivery_id||'')!==String(row.delivery_id||''));
      // Ручная сумма из «Взаиморасчётов» (orders.fee_manual) держится, пока заказ тот же.
      // Сменили размер пакета или тип доставки — цена снова по тарифу, и отметку снимаем:
      // иначе сервер взаиморасчётов продолжал бы обходить этот заказ с устаревшей суммой.
      if(o&&o.fee_manual===true&&(deliveryChanged||String(o.size||'S').toUpperCase()!==String(row.size||'S').toUpperCase()))row.fee_manual=false;
      // Партнёр по названию отправителя не нашёлся (заявку переименовали, карточку удалили) —
      // цену нового типа доставки берём по СТАНДАРТНОМУ тарифу, а не оставляем прежнюю: иначе у
      // почтового заказа «Оплачено отправителем» в долге оставалась курьерская цена заготовки.
      const nextPrice=deliveryChanged?deliveryTariffPrice(cardPartner()||{},row.delivery_id,row.size,val('o_weight'),typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(Object.assign({},o||{},{delivery_id:row.delivery_id}))):null;
      /* ОТМЕТКУ «ОПЛАЧЕНО ОТПРАВИТЕЛЕМ» МОГЛИ ПОСТАВИТЬ, ПОКА КАРТОЧКА БЫЛА ОТКРЫТА (03.12.2026).
         Живой случай: заборщик поставил галочку в заявке (в заказе 0, долг партнёра во
         взаиморасчётах), а через 50 секунд менеджер сохранил карточку этого заказа, открытую ДО
         того. Галочка в его форме стояла снятой, и сохранение сняло отметку: в заказе снова
         сумма к оплате получателем, а долг партнёра остался — деньги взялись бы дважды.
         Теперь, если человек галочку САМ не трогал, перед записью спрашиваем базу и берём то,
         что стоит там сейчас. Тронул — пишется то, что он выбрал. */
      let paidForced=null;
      if(o&&id&&$('o_paidorder')){
        const pc=$('o_paidorder');
        if(pc.checked===(pc.dataset.openpaid==='1')){
          try{
            const {data:fr}=await sb.from('orders').select('paid_by_sender,order_sum_orig,sender_pay_via,order_sum,cost').eq('id',id).maybeSingle();
            if(fr&&!!fr.paid_by_sender!==pc.checked){Object.assign(o,fr);paidForced=!!fr.paid_by_sender;}
          }catch(e){console.warn('paid_by_sender check',e);}
        }
      }
      if($('o_paidorder')){
        const paidNow=paidForced!=null?paidForced:$('o_paidorder').checked;
        if(paidNow){
          // Получателю в базу пишется 0. Тариф, который видно в поле, уже лежит в
          // dataset.prevsum: при открытии карточки это order_sum_orig, при включении
          // галочки — тариф партнёра. Само поле при сохранении не читаем.
          const prevSum=$('o_paidorder').dataset.prevsum;
          /* Запоминаем при первом включении. У НОВОГО заказа, открытого с готовой
             отметкой (сканер Барахолки у партнёра с тарифом 0), `prevsum` взяться неоткуда:
             галочку никто не переключал. Тогда берём условную выручку из заготовки —
             иначе заказ ушёл бы в Калькуляцию с нулевой выручкой, то есть чистым убытком. */
          if(nextPrice!=null)row.order_sum_orig=nextPrice;
          else if(!o||!o.paid_by_sender){
            const fromPrefill=(!o&&d.order_sum_orig!=null)?d.order_sum_orig:null;
            row.order_sum_orig=(prevSum!=null&&prevSum!=='')?(parseFloat(prevSum)||0)
              :(fromPrefill!=null?fromPrefill:0);
          }
          else{row.order_sum_orig=(o.order_sum_orig!=null&&o.order_sum_orig!=='')?Math.max(0,(+o.order_sum_orig||0)+paidWDelta):0;}
          row.paid_by_sender=true;row.order_sum=0;row.cost=0;
          const viaEl=document.querySelector('input[name="o_payvia"]:checked');
          if(paidForced){
            // отметку поставил другой человек — кто платит, он выбрал там же; в форме этого выбора нет
            if(viaEl)row.sender_pay_via=viaEl.value;
            else if(o.sender_pay_via)row.sender_pay_via=o.sender_pay_via;
            toast('Пока карточка была открыта, заказу поставили «Оплачено отправителем» — отметка сохранена',6000);
          }else{
          if(!viaEl){
            const box=$('o_payvia');if(box)box.style.display='';
            toast('Выберите, кто платит: партнёр по своим условиям или курьер получил на Kaspi Gold');
            return false;
          }
          row.sender_pay_via=viaEl.value;
          }
        }else{
          // если сняли галочку, а сумму вручную не меняли — вернём исходную
          if(paidForced===false){
            // отметку сняли, пока карточка была открыта: в форме сумма стоит нулём — берём ту, что в базе
            row.order_sum=o.order_sum;row.cost=(o.cost!=null?o.cost:o.order_sum);
            toast('Пока карточка была открыта, с заказа сняли «Оплачено отправителем» — сумма оставлена как в заказе',6000);
          }
          if(o&&o.paid_by_sender){const back=(o.order_sum_orig!=null?o.order_sum_orig:0);
            if(val('o_sum')===''||parseFloat(val('o_sum'))===0){row.order_sum=back;row.cost=back;}}
          row.paid_by_sender=false;row.order_sum_orig=null;row.sender_pay_via=null;
          if(nextPrice!=null){row.order_sum=nextPrice;row.cost=nextPrice;}
        }
      }
      // Отметка «кто заполнил» для раздела «Забивка». Ставится один раз — в момент,
      // когда заказ впервые становится обработанным (есть ФИО и тип доставки), и
      // снимает захват: работа сделана, держать заказ за собой больше незачем.
      // Поля пишем только если они есть в базе (см. fillReady), иначе на проекте,
      // где db/11 ещё не выполнен, сохранение заказа падало бы целиком.
      if(typeof fillReady==='function'&&fillReady()){
        const nowProcessed=!!(row.client&&row.client.trim())&&!!row.delivery_id;
        if(nowProcessed&&(!o||!o.filled_at)){
          row.filled_at=new Date().toISOString();
          row.filled_by=(S.me&&S.me.id)||null;
          row.filled_by_name=(S.me&&(S.me.full_name||S.me.email))||'';
        }
        // claimed_* НЕ трогаем: claimed_at — это момент, когда человек взял заказ, и
        // от него считается время работы. Раньше оно тут обнулялось вместе с захватом,
        // и в статистике среднее время всегда выходило пустым. Держать заказ занятым
        // это не заставляет: заполненный заказ в очередь всё равно не попадает.
      }
      let saved=null;
      if(id){const before=Object.assign({},o);const u=await dbUpdate('orders',id,row);if(!u)return false;Object.assign(o,u);
        saved=o;
        await logAction('update','orders',{entity_id:o.id,entity_label:orderLabel(o),changes:buildChanges(before,o)});}
      else{
        // ── проверка на возможный дубль (только при создании нового заказа) ──
        const dupWarn=await checkOrderDuplicate(row.phone,row.client);
        if(dupWarn){
          const proceed=await confirmDuplicate(dupWarn);
          // пишем факт попытки в историю независимо от решения
          logAction('dup_check','orders',{entity_label:orderLabel(row),meta:{matched:dupWarn.matchedCode,manager:dupWarn.managerName,decision:proceed?'created':'cancelled'}});
          if(!proceed)return false; // менеджер передумал — не создаём
        }
        const u=await dbInsert('orders',row);if(!u)return false;rowPut(S.orders,u);
        saved=u;
        await logAction('create','orders',{entity_id:u.id,entity_label:orderLabel(u)});}
      toast(id?'Заказ сохранён':'Заказ создан');
      /* Печать бланка и прочее «после сохранения» — ПОСЛЕ успешной записи и в try/catch:
         заказ уже создан, и падение печати не должно выглядеть как несохранённая карточка. */
      if(afterSave){
        try{ await afterSave(saved||o); }
        catch(e){ console.error('afterSave', e); toast('Заказ создан, но следующий шаг не выполнился: '+(e&&e.message||e),7000); }
      }
      // Счёт Kaspi — только ПОСЛЕ успешной записи заказа (js/32): оплаченного счёта без заказа быть не должно.
      if(typeof kaspiAfterSave==='function'){try{await kaspiAfterSave(saved||o);}catch(e){console.error('kaspi',e);}}
      if(typeof settlementsNoteSenderPay==='function'){try{await settlementsNoteSenderPay(saved||o);}catch(e){console.error('settlements',e);}}
      // из «Забивки» карточку открывают там же — renderOrders() увёл бы менеджера
      // на другой экран после каждого сохранённого заказа
      if(S.tab==='filling'&&typeof renderFilling==='function')renderFilling();else renderOrders();
      return true;
    /* ОКНО У БАРАХОЛКИ УЖЕ (просьба владельца 21.10.2026: «сделай её как-то удобнее, не
       такую большую широкую»). Широкое окно в 1240 px нужно было ради колонки с фото;
       без фото и без пяти скрытых полей оно просто растягивало четыре поля на весь экран. */
    }),{readonly:ro,wide:!cardNoPhoto,mid:cardNoPhoto});
  /* ДВЕ КОЛОНКИ В КАРТОЧКЕ БАРАХОЛКИ: слева то, что надо заполнить (ФИО, телефон, индекс,
     адрес, вес), справа — то, что подставилось само. Просьба владельца со скриншотом.

     РАСКЛАДЫВАЕМ УЖЕ ГОТОВУЮ РАЗМЕТКУ, а не пишем вторую. Поля в карточке идут одной
     сеткой в порядке «по смыслу», и переставлять их в самой разметке значило бы менять
     порядок и для обычных заказов — то есть чинить одно, ломая другое. Здесь же просто
     переносим узлы: те же поля, те же id, те же обработчики.

     Порядок внутри колонок задаём СПИСКОМ, а не исходным: менеджер идёт сверху вниз —
     ФИО, телефон, индекс, адрес, вес, — и это важнее, чем прежняя группировка. */
  if(cardBar){
    const grid=document.querySelector('.overlay .oform-col .grid2');
    if(grid){
      const FILL=['o_client','o_phone','o_index','o_address','o_weight'];
      const left=document.createElement('div'), right=document.createElement('div');
      left.className='bar-col';right.className='bar-col';
      const fieldOf=id=>{const el=document.getElementById(id);return el?el.closest('.field'):null;};
      const taken=new Set();
      FILL.forEach(id=>{const f=fieldOf(id);if(f){left.appendChild(f);taken.add(f);}});
      [...grid.children].forEach(el=>{if(!taken.has(el)&&el!==left&&el!==right)right.appendChild(el);});
      grid.appendChild(left);grid.appendChild(right);
      grid.classList.add('bar-split');
    }
  }
  attachPhone('o_phone',d.phone);
  if(o&&o.id)acceptNutriloraGoods(o);
  if(typeof kaspiAttach==='function')kaspiAttach(o,ro,cardBar);   // счёт Kaspi Pay — js/32
  // «Состав» стоит сразу под «Историей» (просьба владельца 01.12.2026). Блок Kaspi встаёт
  // после истории сам (js/32) и оказался бы между ними — возвращаем состав на место.
  {const gf=$('o_goods_field'),hf=$('o_hist')&&$('o_hist').closest('.field');if(gf&&hf)hf.insertAdjacentElement('afterend',gf);}
  // Пока менеджер правит карточку, захват заказа в «Заполнении» продлевается: иначе
  // через десять минут работы заказ возвращается в общую очередь и достаётся соседу.
  // Слушаем сам модальный блок — он же и умрёт вместе с карточкой, снимать нечего.
  if(o&&o.id&&typeof fillTouchClaim==='function'){
    const box=document.querySelector('.modal-body');
    if(box){
      const touch=()=>fillTouchClaim(o.id);
      box.addEventListener('input',touch);
      box.addEventListener('change',touch);
    }
  }
  // кнопка «Отправить в KET»
  if(o&&o.id){const kb=document.querySelector(`[data-ketsend="${o.id}"]`);if(kb)kb.onclick=async()=>{
    kb.disabled=true;
    // Тоже сначала сохраняем: в KET уходит то, что лежит в заказе, а не то, что набрано
    // в открытой карточке. Метода обновления у KET нет — уйдёт неполный заказ, и
    // исправить его там будет нечем.
    const origText=kb.textContent;
    if(saveOrderCard){
      kb.textContent='Сохраняем…';
      const saved=await saveOrderCard();
      if(saved===false){kb.disabled=false;kb.textContent=origText;return;}
      kb.textContent=origText;
    }
    const ok=await sendOrderToKet(o);
    kb.disabled=false;
    // обновляем пометку прямо в открытой карточке
    if(ok){const box=kb.parentElement;if(box){box.querySelector('div').outerHTML=`<div style="margin-bottom:8px"><span class="ket-badge" style="font-size:12px;padding:3px 10px">✓ Отправлен в KET</span><div style="font-size:12px;color:var(--muted);margin-top:6px">ID <strong>${esc(o.ket_id||'')}</strong>${o.ket_synced_at?(' · '+esc(fmtDate(o.ket_synced_at))):''}</div></div>`;kb.textContent='Отправить повторно';kb.classList.add('ghost');}}
  };}
  if(o&&o.id){const ki=document.querySelector(`[data-ketinfo="${o.id}"]`);if(ki)ki.onclick=()=>ketExchangeInfo(o.id);}
  // переписка с получателем заказа (WhatsApp через Kelesu) — по телефону ИМЕННО этого заказа,
  // не партнёра — у разных заказов одного партнёра получатели разные
  if(o&&o.id&&o.phone&&$('o_chat_box')){
    loadPhoneChat(o.phone,'o_chat_box');
    const oChatSyncBtn=$('o_chat_sync');
    if(oChatSyncBtn)oChatSyncBtn.onclick=async()=>{
      oChatSyncBtn.disabled=true;oChatSyncBtn.textContent='⏳ Загружаем…';
      try{
        const res=await callKelesuSyncHistory({phone:o.phone});
        if(res&&res.success){
          if(res.chat_found)toast(`Загружено сообщений: ${res.imported}`);
          else toast('В Kelesu не нашлось чата с этим номером');
          await loadPhoneChat(o.phone,'o_chat_box');
        }else{toast('Не удалось загрузить историю: '+(res&&res.error||'ошибка'));}
      }catch(e){toast('Не удалось загрузить историю');}
      finally{oChatSyncBtn.disabled=false;oChatSyncBtn.textContent='🔄 Загрузить историю';}
    };
  }
  // Индекс — только цифры. Со справочных сайтов его копируют вместе с внутренним
  // кодом страницы («Z00E7C2»), и буквы попадали в заказ незаметно.
  const oIndexEl=$('o_index');
  if(oIndexEl)oIndexEl.oninput=()=>{
    if(typeof kpIndexTyped==='function'&&kpIndexTyped(oIndexEl,$('o_index_info')))return;   // новый индекс вида Z05P5C8
    const cleaned=oIndexEl.value.replace(/\D/g,'').slice(0,6);
    if(cleaned!==oIndexEl.value)oIndexEl.value=cleaned;
    oIndexEl.style.borderColor='';
    kpIndexHint(cleaned);          // что это за отделение — сразу под полем
  };
  // Карточку открыли заново — забываем, что подставляли в прошлой: иначе адрес, вписанный
  // автоматом в соседнем заказе, здесь сочли бы «нашим» и затёрли.
  if(typeof _kpAutoAddr!=='undefined')_kpAutoAddr='';
  if(typeof _kpAutoIndex!=='undefined')_kpAutoIndex='';
  if(typeof _kpPickedIndex!=='undefined')_kpPickedIndex='';
  if(oIndexEl&&oIndexEl.value)kpIndexHint(oIndexEl.value);   // и при открытии карточки
  /* ОБРАТНАЯ СТОРОНА: вписали адрес — предложим индекс (просьба владельца 19.10.2026,
     раздел 6f). Ждём 400 мс после последней буквы: адрес набирают посимвольно, а на каждой
     букве перебирать полторы тысячи названий незачем. Рисует подсказку `kpAddrHint`
     в `#o_addr_info`, подставляет индекс только в ПУСТОЕ поле или в свою же подстановку. */
  const oAddrEl=$('o_address');
  if(oAddrEl&&typeof kpAddrHint==='function'){
    let addrT=null;
    oAddrEl.addEventListener('input',()=>{
      clearTimeout(addrT);
      addrT=setTimeout(()=>kpAddrHint(oAddrEl.value),400);
    });
    // И при открытии карточки: заказ из реестра приходит с адресом, но бывает без индекса.
    if(oAddrEl.value&&oIndexEl&&!oIndexEl.value)kpAddrHint(oAddrEl.value);
  }
  if($('o_kazpost_btn'))$('o_kazpost_btn').onclick=async()=>{
    const btn=$('o_kazpost_btn');btn.disabled=true;btn.textContent='⏳ Получаем…';
    try{
      // Сначала сохраняем карточку. Трек запрашивает сервер, а он читает заказ из базы —
      // индекс, адрес и вес, набранные минуту назад, для него не существуют, пока не
      // сохранены. Раньше из-за этого приходилось сохранять, закрывать заказ и открывать
      // заново, и только потом жать эту кнопку.
      if(saveOrderCard){
        btn.textContent='⏳ Сохраняем…';
        const saved=await saveOrderCard();
        if(saved===false){btn.disabled=false;btn.textContent='📮 Получить трек';return;}
        btn.textContent='⏳ Получаем…';
      }
      // Заказам заборов трек выдаёт база (свой QE), к Казпочте не ходим — см. TRACK_OWN_QE.
      if(TRACK_OWN_QE&&!isBaraholkaOrder(o)){
        const tr=await callTrackIssue([o.id]);
        const x=tr.success?(tr.results[0]||{success:false,error:'нет ответа'}):tr;
        if(x.success){
          o.track=x.barcode;const te=$('o_track');if(te)te.value=x.barcode;
          toast('Трек-номер присвоен: '+x.barcode,7000);
          if(x.warning)toast('Трек присвоен, но '+x.warning,7000);
        }else toast('Трек-номер не присвоен: '+(x.error||'ошибка'),9000);
        btn.disabled=false;btn.textContent='📮 Получить трек';
        return;
      }
      const res=await callKazpostGetBarcode(o.id);
      // ЛОГИРУЕМ ДО РАЗВЕТВЛЕНИЯ. Сначала эти две строки стояли внутри ветки успеха — и при
      // ОШИБКЕ в консоли оставался только красный «502» от fetch, то есть ровно в том случае,
      // когда разбираться и нужно, смотреть было нечего. Отправленный запрос функция отдаёт
      // и в отказе: по нему сверяют состав полей с эталоном Казпочты, а ключ в этом тексте
      // вырезан на её стороне — для сверки есть отпечаток. Префикс номера Казпочта выбирает
      // сама, и когда он меняется (QS → AP → AT), по одному номеру причину не понять.
      if(res&&res.debug_sent_request){
        console.log('Казпочта → отправили:',res.debug_sent_request);
        // И ТАБЛИЦЕЙ, поле за полем. Консоль Safari обрезает длинную строку, а XML целиком
        // из неё ещё и неудобно копировать — сверять состав полей с эталоном Казпочты по
        // такому «хвосту с многоточием» нельзя. Таблицу видно целиком и хватает скриншота.
        try{
          const src=res.debug_sent_request;
          const rows=[];
          const re=/<sch:(\w+)\s*\/>|<sch:(\w+)>([^<]*)<\/sch:\2>/g;
          let m;while((m=re.exec(src))!==null){
            rows.push(m[1]?{поле:m[1],значение:'(пусто)'}:{поле:m[2],значение:m[3]});
          }
          if(rows.length&&console.table)console.table(rows);
        }catch(e){console.warn('разбор запроса для таблицы',e);}
      }
      if(res&&res.debug_raw_response)console.log('Казпочта ← ответ целиком:',res.debug_raw_response);
      if(res&&res.success){
        o.track=res.barcode;
        const trackEl=$('o_track');if(trackEl)trackEl.value=res.barcode;
        // Контур и КЛЮЧ пишем рядом с номером. Диапазон номеров Казпочта привязывает
        // к ключу, то есть префикс (QS или AP) определяется им, а какой ключ выложен в
        // секретах — из CRM не видно. От ключа показываем только начало, шесть знаков.
        // sender — кем записан отправитель у почты (ИП заказа или ТОО), bank — приняты ли следом банковские
        // реквизиты ИП (с 08.12.2026 регистрация идёт от имени ИП заказа, если он выбран)
        toast(`Трек-номер получен: ${res.barcode}`
          +(res.sender?` · отправитель у почты: ${res.sender}`:'')
          +(res.bank==='приняты'?' · реквизиты ИП приняты':'')
          +(res.contour?` · контур ${res.contour}`:'')
          +(res.key?` · ключ ${res.key}`:''),9000);
        // трек могли выдать и без индекса получателя — но по индексу Казпочта
        // маршрутизирует посылку, поэтому такое молча пропускать нельзя
        if(res.warning)toast(res.warning,7000);
      }else{
        // В ОТКАЗЕ контур важен не меньше, чем в успехе: у контуров разные базы и разное
        // расписание обслуживания. 28.09.2026 в 02:00 `postratesws` лежал с ORA-01033, а
        // `postratesprod` в ту же минуту отвечал нормально — по сообщению без контура
        // отличить «Казпочта недоступна» от «недоступен ТОТ контур, куда мы стучимся»
        // невозможно, и это ровно то, из-за чего казалось, что «ночью треки не выдаются».
        toast('Не удалось получить трек-номер: '+(res&&res.error||'ошибка')
          +(res&&res.contour?` · контур ${res.contour}`:'')
          +(res&&res.key?` · ключ ${res.key}`:''),9000);}
    }catch(e){toast('Не удалось получить трек-номер');}
    finally{btn.disabled=false;btn.textContent='📮 Получить трек';}
  };
  if(o&&o.id){
    const bindBig=()=>{
      const pc=$('o_photos');if(!pc)return;
      bindPhotoBlock(pc,o,redrawOPhotos,'orders'); // добавление/удаление через стандартные data-атрибуты
      // клик по миниатюре — меняем крупное фото
      pc.querySelectorAll('[data-obigthumb]').forEach(t=>t.onclick=e=>{
        e.stopPropagation();
        const main=pc.querySelector('#obigMain');
        if(main){
          // в data-атрибутах теперь путь в хранилище, а не постоянная ссылка:
          // снимаем отметку «уже подставлено» и просим подставить свежую временную
          main.setAttribute('data-ph',t.dataset.obigthumb);
          main.removeAttribute('data-ph-done');
          main.removeAttribute('src');
          main.dataset.oviewphoto=t.dataset.obigthumb;
          hydratePhotos(pc);
        }
        const byEl=pc.querySelector('#obigBy');
        if(byEl)byEl.innerHTML=t.dataset.obigby||'';
        pc.querySelectorAll('[data-obigthumb]').forEach(x=>x.classList.remove('active'));
        t.classList.add('active');
      });
      // зум фото прямо в окне: клик циклически увеличивает (1x → 2x → 3.5x → 1x), можно перетаскивать
      const main=pc.querySelector('#obigMain');
      // карточка Jyldam (23.12.2026): фото смотрят в большом окне jyPhotoView; у Барахолки — прежний зум по клику
      if(main&&!cardBar&&typeof jyPhotoView==='function'){jyPhotoView(pc);}
      else if(main){
        let zoom=1, panX=0, panY=0, rot=0, dragging=false, moved=false, sx=0, sy=0, spx=0, spy=0;
        const apply=()=>{
          main.style.transform=`scale(${zoom}) translate(${panX}px,${panY}px) rotate(${rot}deg)`;
          main.style.cursor=zoom>1?'grab':'zoom-in';
          // пока фото увеличено — забираем жест себе (иначе палец скроллит модалку, а не двигает фото)
          main.style.touchAction=zoom>1?'none':'pan-y';
        };
        const rotBy=d=>{rot=(rot+d)%360;apply();};
        const bL=pc.querySelector('#orotL'), bR=pc.querySelector('#orotR');
        if(bL)bL.onclick=e=>{e.stopPropagation();rotBy(-90);};
        if(bR)bR.onclick=e=>{e.stopPropagation();rotBy(90);};
        main.onclick=e=>{
          e.stopPropagation();
          if(moved){moved=false;return;} // если двигали — не менять зум
          zoom = zoom>=3.5 ? 1 : (zoom>=2 ? 3.5 : 2);
          if(zoom===1){panX=0;panY=0;}
          apply();
        };
        main.onmousedown=e=>{
          if(zoom<=1)return;
          dragging=true;moved=false;sx=e.clientX;sy=e.clientY;spx=panX;spy=panY;
          main.style.cursor='grabbing';e.preventDefault();
        };
        main.onmousemove=e=>{
          if(!dragging)return;
          panX=spx+(e.clientX-sx)/zoom;panY=spy+(e.clientY-sy)/zoom;
          if(Math.abs(e.clientX-sx)>3||Math.abs(e.clientY-sy)>3)moved=true;
          apply();
        };
        main.onmouseup=()=>{if(dragging){dragging=false;main.style.cursor='grab';}};
        main.onmouseleave=()=>{if(dragging){dragging=false;main.style.cursor='grab';}};
        // ── то же самое пальцем (мобильные): без этого свайп по увеличенному фото просто скроллил модалку ──
        main.addEventListener('touchstart',e=>{
          if(zoom<=1)return; // не увеличено — пусть страница/модалка скроллится как обычно
          const t=e.touches[0];if(!t)return;
          dragging=true;moved=false;sx=t.clientX;sy=t.clientY;spx=panX;spy=panY;
        },{passive:true});
        main.addEventListener('touchmove',e=>{
          if(!dragging)return;
          const t=e.touches[0];if(!t)return;
          panX=spx+(t.clientX-sx)/zoom;panY=spy+(t.clientY-sy)/zoom;
          if(Math.abs(t.clientX-sx)>3||Math.abs(t.clientY-sy)>3)moved=true;
          apply();
          e.preventDefault(); // блокируем скролл модалки, пока таскаем увеличенное фото
        },{passive:false});
        main.addEventListener('touchend',()=>{dragging=false;});
        main.addEventListener('touchcancel',()=>{dragging=false;});
      }
      // ИИ-распознавание данных получателя с фото
      const aiBtn=pc.querySelector('#oAiRecognize');
      if(aiBtn)aiBtn.onclick=e=>{e.stopPropagation();aiRecognizeFromPhoto(o);};
      const swBtn=pc.querySelector('#oPhotoSwap');
      if(swBtn)swBtn.onclick=e=>{e.stopPropagation();orderPhotoSwapModal(o,()=>redrawOPhotos());};
    };
    const redrawOPhotos=()=>{const pc=$('o_photos');if(!pc)return;pc.innerHTML=orderBigPhotoInner(o,!ro);bindBig();};
    bindBig();
    orderHistoryLoad(o); // «кто завёл заказ» лежит в журнале, а не в самом заказе
    orderHistoryBind(o);  // история свёрнута; звонки и записи грузятся при раскрытии
  }
  if(!ro){
    const fillCouriers=cityId=>{
      const sel=$('o_ocourier');if(!sel)return;
      const cur=sel.value;
      const opts=S.order_couriers.filter(c=>!cityId||c.courier_city_id===cityId);
      sel.innerHTML='<option value="">—</option>'+opts.map(c=>`<option value="${c.id}">${esc(c.fio)}</option>`).join('');
      if(opts.find(c=>c.id===cur))sel.value=cur; // сохранить выбор, если курьер из этого города
    };
    // сумма заказа тянется от тарифа партнёра (пока её не правили вручную)
    // если сумма уже была — считаем её «введённой вручную» только если размер пакета НЕ выбран.
    // Если размер выбран (значит сумму подставил именно он) — при смене типа доставки сумма должна
    // пересчитываться automatически и дальше, а не «замирать» на старом значении.
    let sumTouched=(d.order_sum!=null&&d.order_sum!==''&&!d.size);
    const findPartner=cardPartner; // см. объявление выше
    let _spayOpening=true;      // идут вызовы applyTariff при открытии карточки
    const applyTariff=(skipSum)=>{
      // если у партнёра тариф ИМЕННО ПО ЭТОМУ ТИПУ ДОСТАВКИ (курьер или почта — какой сейчас выбран
      // у заказа) стоит ровно 0 — эту доставку он оплачивает сам отдельно, не через сумму заказа —
      // сразу ставим «Оплачено отправителем» (если ещё не отмечено вручную). Другой тариф (не
      // относящийся к этому заказу) на это никак не влияет — раньше ошибочно проверялись оба сразу.
      const ptForPaid=findPartner();
      const courierForPaid=isCourierDelivery($('o_delivery').value);
      const relevantTariff=courierForPaid?ptForPaid&&ptForPaid.tariff_courier:ptForPaid&&ptForPaid.tariff_post;
      if(ptForPaid&&paidChk&&!paidChk.checked&&isExplicitZero(relevantTariff)){
        paidChk.checked=true;paidChk.onchange();
      }
      // «Оплачено отправителем» в карточке партнёра (partners.sender_pays): у НОВОГО заказа и при
      // смене отправителя отметка встаёт сама, плательщик — партнёр. При простом открытии
      // существующего заказа не трогаем: отметку с него могли снять намеренно.
      if(ptForPaid&&paidChk&&!paidChk.disabled&&!paidChk.checked&&partnerSenderPays(ptForPaid)&&!cardBar&&(!id||!_spayOpening)){
        paidChk.checked=true;paidChk.onchange();
        if(!document.querySelector('input[name="o_payvia"]:checked')){
          const r=document.querySelector('input[name="o_payvia"][value="partner_self"]');if(r)r.checked=true;
        }
      }
      // «Физ лицо Астана» / «Физ лицо Алматы» — это конкретные клиенты. Адрес из карточки партнёра
      // (их обычный, зарегистрированный адрес) подставляем как ЗАГОТОВКУ в «Адрес откуда забрали» —
      // сотрудник может поправить вручную, если реально забрали в другом месте (только если поле
      // ещё пустое — не затираем то, что уже ввели руками)
      const fizlicoAddrEl=$('o_fizlico_pickup_addr');
      if(ptForPaid&&isFizlicoPartner(ptForPaid)&&fizlicoAddrEl&&!fizlicoAddrEl.value.trim()){
        fizlicoAddrEl.value=ptForPaid.address||'';
      }
      // показываем поле «Адрес откуда забрали (физ. лицо)» только для этих двух партнёров —
      // у обычных партнёров реальный адрес забора и так известен из их карточки, а тут он
      // каждый раз разный (реальный клиент), поэтому вводится отдельно, вручную
      const fizlicoField=$('fizlicoPickupAddrField');
      if(fizlicoField)fizlicoField.style.display=(ptForPaid&&isFizlicoPartner(ptForPaid))?'':'none';
      /* СОХРАНЁННУЮ СУММУ ПРИ ОТКРЫТИИ КАРТОЧКИ НЕ ТРОГАЕМ (24.10.2026).
         `skipSum` ставится только у двух вызовов при открытии — у заказа, где сумма
         уже записана. На явные действия (сменили размер пакета, тип доставки,
         отправителя) пересчёт работает как раньше.

         Что было: `sumTouched` выключался, как только у заказа выбран размер пакета
         (`&& !d.size` в его объявлении), и при ОТКРЫТИИ карточки сумма молча
         пересчитывалась от тарифа. Поймано на живом заказе 7809431: в базе 80 004 ₸
         (в сумму вписали индекс), а карточка показывала 2 000 — тариф размера S.
         То есть сотрудник, который просто открыл карточку и нажал «Сохранить»,
         ничего не трогая, менял деньги в заказе, и в журнале это выглядело обычной
         правкой. А ещё опечатку было не видно: поле показывало правдоподобное число,
         тогда как в грид, в Калькуляцию и в KET уходило настоящее. */
      if(sumTouched||skipSum)return; // не перезаписываем введённую вручную сумму
      // если выбран размер пакета — считаем по нему, это приоритетнее общего тарифа партнёра
      const sizeEl=$('o_size');
      if(sizeEl&&sizeEl.value&&PACKAGE_SIZES[sizeEl.value]){applySize();return;}
      const pt=findPartner();if(!pt)return;
      const courier=isCourierDelivery($('o_delivery').value);
      const t=courier?pt.tariff_courier:pt.tariff_post;
      const sumEl=$('o_sum');
      if(sumEl&&t!=null&&t!==''){sumEl.value=t;}
    };
    // сумма по размеру пакета (S/M/L) — сразу по типу доставки. Выбор размера — явное действие
    // сотрудника, поэтому подставляем сумму даже если до этого что-то уже было в поле вручную,
    // но саму сумму «ручной правкой» не считаем — если сменится тип доставки, пересчитается снова.
    // сумма по размеру пакета (S/M/L) — сразу по типу доставки и ТАРИФУ КОНКРЕТНОГО ПАРТНЁРА
    // (не общая цена на всех: размер S = собственный тариф партнёра, M/L считаются от него).
    // Выбор размера — явное действие сотрудника, поэтому подставляем сумму даже если до этого
    // что-то уже было в поле вручную, но саму сумму «ручной правкой» не считаем — если сменится
    // тип доставки, пересчитается снова.
    // Подпись под весом: видно, откуда взялась надбавка, иначе сумма меняется молча.
    const updateWeightHint=()=>{
      const wh=$('o_weight_hint');if(!wh)return;
      const extra=weightSurcharge(parseWeight(val('o_weight')),isCourierDelivery(val('o_delivery')),isBaraholkaOrder(d));
      // Ставки в подписи — ТОГО ЖЕ набора, по которому посчитана надбавка: у Барахолки своя
      // пара (`bar_weight_*`), и общая подпись называла бы чужие числа.
      const _bw=isBaraholkaOrder(d);
      const _fee=priceNorm(_bw?'bar_weight_step_fee':'weight_step_fee');
      const _free=priceNorm(_bw?'bar_weight_free_kg':'weight_free_kg');
      wh.textContent=extra
        ? `Перевес: +${extra} ₸ — по ${_fee} ₸ за каждый начатый кг свыше ${String(_free).replace('.',',')} кг`
        : 'Три знака после запятой — как на весах. Недостающие нули система допишет сама: 1,3 → 1,300.';
    };
    const applySize=()=>{
      const sizeEl=$('o_size');if(!sizeEl||!sizeEl.value)return;
      const sizes=packageSizesFor(findPartner());
      const cfg=sizes[sizeEl.value];if(!cfg)return;
      const courier=isCourierDelivery($('o_delivery').value);
      const sumEl=$('o_sum');
      // Выбор размера — явное действие: цена считается заново, от тарифа, и вес
      // учитывается тут же, иначе надбавка потерялась бы при смене размера.
      const extra=weightSurcharge(parseWeight(val('o_weight')),courier,isBaraholkaOrder(d));
      if(sumEl&&!sumEl.disabled){sumEl.value=(courier?cfg.courier:cfg.mail)+extra;sumTouched=false;}
      updateWeightHint();
      // подпись под списком тоже обновляем — числа могли смениться вместе с партнёром
      const hintEl=$('o_size_hint');
      if(hintEl){
        const pt=findPartner();
        hintEl.textContent=`Почта ${sizes.S.mail}/${sizes.M.mail}/${sizes.L.mail} · Курьер ${sizes.S.courier}/${sizes.M.courier}/${sizes.L.courier} ₸ (S/M/L)${pt?(pt.is_protected?' — 🔒 неприкосновенный, фиксированная цена по тарифу '+pt.name:' — по тарифу '+pt.name):' — базовые значения (партнёр ещё не определён)'}. Сумма подставится автоматически по типу доставки.`;
      }
    };
    const sumEl=$('o_sum');if(sumEl)sumEl.oninput=()=>{sumTouched=true;};
    const sizeEl=$('o_size');if(sizeEl)sizeEl.onchange=()=>{applySize();};
    // Смена веса меняет сумму на РАЗНИЦУ надбавок, а не пересчитывает цену заново:
    // иначе сумма, выставленная вручную (скажем, 2500), при взвешивании падала бы до
    // тарифной. Так же считает «Сортировка» — правило на вес должно быть одно.
    let lastWeight=parseWeight(fmtWeight(d.weight));
    const wEl=$('o_weight');
    if(wEl)wEl.onchange=()=>{
      const courier=isCourierDelivery(val('o_delivery'));
      const newW=parseWeight(val('o_weight'));
      const bar=isBaraholkaOrder(d);
      const delta=weightSurcharge(newW,courier,bar)-weightSurcharge(lastWeight,courier,bar);
      lastWeight=newW;
      const sumEl=$('o_sum');
      if(delta&&sumEl&&!sumEl.disabled){
        sumEl.value=Math.max(0,(parseFloat(sumEl.value)||0)+delta);
        sumTouched=true; // цена уже учитывает вес — смена партнёра не должна её затереть
      }
      // Барахолка, «Оплачено отправителем»: поле суммы заблокировано (получателю ноль), а цена доставки —
      // долг партнёра — лежит в prevsum. Перевес идёт в неё (23.12.2026, см. repriceForWeight).
      else if(delta&&bar){
        const pc=$('o_paidorder');
        if(pc&&pc.checked){
          pc.dataset.prevsum=String(Math.max(0,(parseFloat(pc.dataset.prevsum)||0)+delta));
          paidWDelta+=delta;
          if(pc._sumNote)pc._sumNote();
        }
      }
      updateWeightHint();
    };
    updateWeightHint(); // у уже сохранённого заказа надбавка видна сразу, сумму при этом не трогаем
    // галочка «Оплачен заказ»: обнуляет поле суммы и блокирует его (исходная вернётся при снятии)
    const paidChk=$('o_paidorder');
    if(paidChk){
      // как стояла галочка при открытии: по этому сохранение понимает, трогал ли её человек
      paidChk.dataset.openpaid=d.paid_by_sender?'1':'';
      paidChk.dataset.prevsum=d.paid_by_sender
        ?String(d.order_sum_orig!=null&&d.order_sum_orig!==''?d.order_sum_orig:(d.order_sum!=null?d.order_sum:''))
        :(d.order_sum!=null&&d.order_sum!==''?String(d.order_sum):'');
      // подпись под полем суммы: «доставка N ₸ — платит отправитель» (цена — та, что запомнена в prevsum)
      const sumNote=()=>{
        const n=$('o_sum_note');if(!n)return;
        if(paidChk.checked){n.textContent=orderPaidNoteText(parseFloat(paidChk.dataset.prevsum)||0);n.style.display='';}
        else{n.textContent='';n.style.display='none';}
      };
      paidChk._sumNote=sumNote;
      paidChk.onchange=()=>{
        const se=$('o_sum');if(!se)return;
        if(paidChk.checked){
          // Ноль в ячейке листа — не «доставка бесплатная». Получатель не платит,
          // а во взаиморасчёты идёт тариф из карточки партнёра. Поле его и показывает.
          if(!se.value.trim()||parseFloat(se.value)===0){
            const price=deliveryTariffPrice(findPartner(),val('o_delivery'),($('o_size')||{}).value,val('o_weight'),typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(d));
            if(price!=null)se.value=price;
            else{const pt=findPartner();if(pt&&pt.direct_pay_amount!=null)se.value=pt.direct_pay_amount;}
          }
          // цена доставки запомнена, а в поле — ноль: столько платит получатель
          paidChk.dataset.prevsum=se.value;se.value='0';se.disabled=true;sumTouched=true;
          const box=$('o_payvia');if(box)box.style.display='';
        }
        else{se.disabled=false;se.value=paidChk.dataset.prevsum||'';sumTouched=(se.value!=='');
          const box=$('o_payvia');if(box)box.style.display='none';}
        sumNote();
      };
    }
    // показать/скрыть поля, относящиеся только к почтовой/только к курьерской доставке
    const toggleMailFields=()=>{
      const courier=isCourierDelivery($('o_delivery').value);
      document.querySelectorAll('.mail-only').forEach(el=>el.style.display=courier?'none':'');
      document.querySelectorAll('.courier-only').forEach(el=>el.style.display=courier?'':'none');
      // «ИП для Почты» с 08.12.2026 виден и в карточке Барахолки (просьба владельца) — отдельно не прячем
    };
    const applyDeliveryPrice=()=>{
      const price=deliveryTariffPrice(findPartner()||(($('o_paidorder')&&$('o_paidorder').checked)?{}:null),$('o_delivery').value,($('o_size')||{}).value,val('o_weight'),typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(d));
      if(price==null)return;
      const paid=$('o_paidorder');
      const sumEl=$('o_sum');
      if(paid&&paid.checked){
        paid.dataset.prevsum=String(price);
        if(sumEl){sumEl.value='0';sumEl.disabled=true;sumEl.title='Запомненная цена: '+price+' ₸';}
        if(paid._sumNote)paid._sumNote();
        return;
      }
      if(sumEl){sumEl.value=price;sumTouched=false;sumEl.title='';}
    };
    // блок «Статусы» внизу карточки показывает то, что выбрано сейчас, а не только сохранённое
    const cardStatusesRedraw=()=>{const b=$('o_statuses');if(b)b.innerHTML=orderCardStatusesInner(o,val('o_status'),val('o_delivery'),cardBar);};
    if($('o_status'))$('o_status').addEventListener('change',cardStatusesRedraw);
    const ds=$('o_delivery');ds.onchange=()=>{
      const f=$('cityField');
      if(isCourierDelivery(ds.value))f.style.display='';else{f.style.display='none';if($('o_city')){$('o_city').value='';fillCouriers('');}}
      toggleMailFields();applyDeliveryPrice();
      // у курьерской и почтовой доставки свои наборы статусов — список пересобирается под тип;
      // уже выбранный статус не теряется: чужой для нового типа остаётся отдельным пунктом
      const stSel=$('o_status');
      if(stSel)stSel.innerHTML=orderStatusOptions(stSel.value,{bar:cardBar,kind:orderStatusKindOf({delivery_id:ds.value}),empty:'—'});
      cardStatusesRedraw();
    };
    const cityEl=$('o_city');if(cityEl)cityEl.onchange=()=>fillCouriers(cityEl.value);
    // при изменении отправителя — подтянуть данные партнёра
    const ss=$('o_sender');if(ss){
      const pullPartner=()=>{
        const name=ss.value.trim().toLowerCase().replace(/\s+/g,' ');
        const pt=S.partners.find(x=>(x.name||'').trim().toLowerCase().replace(/\s+/g,' ')===name);
        if(pt){if(pt.sales_id&&$('o_sales'))$('o_sales').value=pt.sales_id;if(pt.processor_id&&$('o_proc'))$('o_proc').value=pt.processor_id;
          // город забора подставляем из города партнёра (если поле ещё пустое)
          if(pt.city_id&&$('o_pickupcity')&&!$('o_pickupcity').value)$('o_pickupcity').value=pt.city_id;}
        applyTariff();
      };
      ss.onchange=pullPartner;
      ss.oninput=pullPartner; // выбор из выпадающей подсказки
    }
    // сразу при открытии карточки — не только при изменении полей — чтобы автоподстановка
    // (адрес физ.лица, «Оплачено отправителем» и т.п.) сработала и для УЖЕ существующих заказов,
    // не только при ручном перевыборе отправителя
    const _hasSum=(d.order_sum!=null&&d.order_sum!=='');
    applyTariff(_hasSum);
    setTimeout(()=>{applyTariff(_hasSum);_spayOpening=false;},0); // первичная подстановка суммы из тарифа при открытии
  }
  // Счётчик «сколько осталось на этот заказ» — в шапке карточки. Вся механика в
  // модуле «Заполнение» (js/16), здесь только вызов: человек заполняет заказ именно
  // отсюда, а список в это время не видит. Для чужого и уже заполненного не рисуется.
  // новый вид карточки Jyldam: поля переносятся в блоки (см. jyCardDress); у Барахолки карточка прежняя
  if(!cardBar)jyCardDress({o,d,ro,code,partner:cardPartner});
  if(typeof fillAttachCardTimer==='function')fillAttachCardTimer(d);
}

/* Состав Nutrilora — фраза после «Nutrilora №N. » до точки. Старые комментарии с «Нутрилора» тоже читаются. Имена остаются как в заявке. */
const nutriloraGoodsLock = {};

function nutriloraPartsFromOrder(o) {
  const raw = String(o && o.comment || '');
  const fold = s => String(s || '').replace(/ё/g, 'е').replace(/Ё/g, 'Е');
  const folded = fold(raw);
  const head = folded.match(/(?:нутрилора|nutrilora)\s*№\s*\d+\.\s*/i);
  if (!head) return [];
  const from = head.index + head[0].length;
  const tail = raw.slice(from);
  const tailFold = folded.slice(from);
  const dot = tailFold.indexOf('.');
  const rest = (dot >= 0 ? tail.slice(0, dot) : tail).trim();
  if (!rest) return [];
  const lines = [];
  const add = (name, qty) => {
    const q = Math.max(1, parseInt(qty, 10) || 1);
    const hit = lines.find(x => x.name === name);
    if (hit) hit.qty += q;
    else lines.push({name, qty: q});
  };
  rest.split(',').forEach(piece => {
    let item = piece.replace(/[\u00a0\u202f]/g, ' ').trim();
    if (!item) return;
    let qty = 1;
    const qm = item.match(/^(.*\S)\s*[×x]\s*(\d+)\s*$/i);
    if (qm) {
      item = qm[1].trim();
      qty = Math.max(1, parseInt(qm[2], 10) || 1);
    }
    if (!item) return;
    add(item, qty);
  });
  return lines;
}
function orderGoodsLines(o){
  if(!o)return [];
  const code=String(o.code||'');
  const stored=code?(S.wh_order_items||[]).filter(it=>String(it.order_code)===code).map(it=>{
    const p=(S.products||[]).find(x=>x.id===it.product_id);
    const name=p&&String(p.name||'').trim();
    return name?{name,qty:parseInt(it.qty,10)||1}:null;
  }).filter(Boolean):[];
  if(stored.length)return stored;
  return nutriloraPartsFromOrder(o);
}
/* КОЛИЧЕСТВО ВИДНО ВСЕГДА (жалоба владельца 02.12.2026: «в приложении в составе заказа не
   видно количество товара»). Раньше «×N» дописывалось только при количестве больше одного,
   и одна штука читалась как «количество не указано». В блоках, где состав стоит отдельной
   плашкой (карточка курьера, список заказов заявки, окно «Сортировки»), позиции идут
   строками с количеством справа и итогом — orderGoodsHtml. */
/* ЗВОНОК ИЗ ГРИДА «ЗАКАЗОВ» — КАК В FULLFILMENT (просьба владельца 07.12.2026: «сделай так же в заказах Jyldam»).
   Рядом с номером в колонке «Телефон» — кнопка звонка телефоном CRM (у сотрудника, которому звонки подключены).
   · звонок пошёл — открывается окошко заказа: ФИО, адрес, отправитель, состав, сумма (ordersCallCard);
   · в окошке «Следующий клиент» — звонок клиенту из строки ниже в списке, как он сейчас на экране;
   · кнопка остаётся тёмной у заказов, по которым сегодня уже звонили (общая отметка с Fullfilment —
     inbCalledHas / inbCalledAdd в js/37, хранится в браузере сотрудника на день).
   Звонок привязывается к заказу (data-callorder) и попадает в его «Историю». Курьеру кнопка в таблице не
   рисуется — у него свои карточки. */
/* РОЗОВАЯ СТРОКА — «Статус отправки» переведён в «Оплачен» (просьба владельца 08.12.2026). Код KET «Оплачен» — 5.
   Розовый сильнее зелёного («ОПЛ…» у курьера): видно, какие доставленные заказы уже закрыты оплатой. */
function orderRowPaid(o){return !!o&&ordersMode!=='baraholka'&&String(o.ket_send_status==null?'':o.ket_send_status)==='5';}
function orderRowRef(o){return !!o&&ordersMode!=='baraholka'&&String(o.ket_send_status==null?'':o.ket_send_status)==='4';}
function ordersCallBtn(o){
  if(!isStaff()||typeof callAvailable!=='function'||!callAvailable())return '';
  const d=typeof phoneStored==='function'?phoneStored(String(o.phone||'')):'';
  if(!d)return '';
  const was=typeof inbCalledHas==='function'&&inbCalledHas(o.id)?' called':'';
  return ` <button type="button" class="call-btn inb-call ord-call${was}" data-call="${esc(d)}" data-callorder="${o.id}" data-callord="${o.id}" title="Позвонить клиенту${was?' · сегодня уже звонили':''}">${typeof SF_ICON!=='undefined'?SF_ICON:'☎'}</button>`;
}
// следующий клиент: заказ из строки ниже на экране, у которого записан номер
function ordersCallNextOf(o){
  const ids=[...document.querySelectorAll('#orderTable [data-orow]')].map(tr=>tr.dataset.orow);
  const i=ids.indexOf(o.id);
  if(i<0)return null;
  for(let j=i+1;j<ids.length;j++){
    const x=(S.orders||[]).find(r=>r.id===ids[j]);
    if(x&&phoneStored(String(x.phone||'')))return x;
  }
  return null;
}
function ordersCallRowMark(id){
  document.querySelectorAll('#orderTable tr.ord-calling').forEach(tr=>tr.classList.remove('ord-calling'));
  const tr=[...document.querySelectorAll('#orderTable [data-orow]')].find(t=>t.dataset.orow===id);
  if(!tr)return;
  tr.classList.add('ord-calling');
  try{tr.scrollIntoView({block:'nearest'});}catch(e){}
}
function ordersCallCard(ref){
  const o=(ref&&typeof ref==='object')?ref:(S.orders||[]).find(x=>x.id===ref);
  if(!o)return;
  const row=(k,v,cls)=>`<div class="inb-chs-row${cls?' '+cls:''}"><span>${k}</span><b>${v}</b></div>`;
  const city=isCourierDelivery(o.delivery_id)?courierCityName(o.courier_city_id):(o.city_id?cityName(o.city_id):'');
  const addr=[city,o.address].filter(Boolean).join(', ');
  const goods=orderGoodsHtml(o);
  const sum=orderSum(o);
  const ov=showInfo('Звонок клиенту'+(o.code?' · заказ '+o.code:''),`<div class="inb-cc">
      ${row('ФИО',esc(o.client||'—'))}
      ${typeof inbCallCourierHtml==='function'?row('Курьер',inbCallCourierHtml(o.courier_no)):''}
      ${row('Адрес',esc(addr||'—'))}
      ${row('Отправитель',esc(o.sender||'—'))}
      ${goods?row('Товар заказа',`<div class="ord-cc-goods">${goods}</div>`):''}
      ${row('Тип доставки',esc(o.delivery_id?deliveryName(o.delivery_id):'—'))}
      ${row('Сумма',esc(Math.round(sum||0).toLocaleString('ru-RU')+' ₸')+(o.paid_by_sender?' <span class="muted" style="font-size:12px;font-weight:400">· оплачено отправителем</span>':''),'inb-cc-total')}
      <div class="inb-cc-foot"><button type="button" class="btn" id="ordCcOpen">Открыть заказ</button>
        <button type="button" class="btn primary" id="inbCcNext"></button></div>
    </div>`,{mid:true});
  const closeMe=()=>{if(ov&&ov.remove)ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();};
  const ob=$('ordCcOpen');
  if(ob)ob.onclick=()=>{closeMe();orderModal(o.id);};
  ordersCallRowMark(o.id);
  if(typeof inbCalledAdd==='function')inbCalledAdd(o.id);
  const nb=$('inbCcNext');
  if(nb){
    const nx=ordersCallNextOf(o);
    nb.innerHTML=nx?`Следующий клиент → <span class="inb-cc-nx">${esc(nx.client||('заказ '+(nx.code||'')))}</span>`:'Следующего клиента на странице нет';
    nb.disabled=!nx;
    nb.onclick=async()=>{
      const next=ordersCallNextOf(o);
      if(!next){toast('Ниже на странице клиентов с номером нет — перейдите на следующую страницу');nb.disabled=true;return;}
      const live=typeof sfSession!=='undefined'&&sfSession;
      if(live&&typeof sfCall!=='undefined'&&sfCall==='talk'&&!confirm('Разговор ещё идёт. Завершить его и позвонить следующему клиенту?'))return;
      nb.disabled=true;
      if(live&&typeof sfHangup==='function'){
        sfHangup();
        for(let i=0;i<30&&typeof sfSession!=='undefined'&&sfSession;i++)await new Promise(r=>setTimeout(r,100));
      }
      const fb=document.createElement('button');fb.dataset.call=phoneStored(String(next.phone||''));fb.dataset.callorder=next.id;
      let r='';
      try{r=await callFromCard(fb);}catch(e){r='';}
      if(r==='dial'){closeMe();ordersCallCard(next);}
      else if(nb.isConnected)nb.disabled=false;
    };
  }
}
function orderGoodsText(o){
  return orderGoodsLines(o).map(it=>it.name+' ×'+(parseInt(it.qty,10)||1)).join(', ');
}
function orderGoodsQty(o){
  return orderGoodsLines(o).reduce((s,it)=>s+(parseInt(it.qty,10)||1),0);
}
function orderGoodsHtml(o){
  const lines=orderGoodsLines(o);
  if(!lines.length)return '';
  const total=lines.reduce((s,it)=>s+(parseInt(it.qty,10)||1),0);
  return lines.map(it=>`<div class="og-line"><span>${esc(it.name)}</span><b>× ${parseInt(it.qty,10)||1}</b></div>`).join('')
    +`<div class="og-total"><span>Всего товаров</span><b>${total} шт.</b></div>`;
}

async function ensureWarehouseProduct(name) {
  const have = (S.products || []).find(p => String(p.name || '').trim().toLowerCase() === name.toLowerCase());
  if (have) return have;
  const {data, error} = await sb.from('products').select('id,name,partner_id,barcode,sku,category,stock,ket_sku').ilike('name', name).limit(1);
  if (error) throw error;
  if (data && data[0]) {
    if (!S.products) S.products = [];
    S.products.push(data[0]);
    return data[0];
  }
  const saved = await dbInsert('products', {name, stock: {}});
  if (!saved) throw new Error('не удалось создать товар');
  if (!S.products) S.products = [];
  S.products.unshift(saved);
  return saved;
}

function nutriloraLineSig(list) {
  return list.map(x => String(x.name || '').trim() + '\n' + (parseInt(x.qty, 10) || 1)).sort().join('\n');
}
async function nutriloraProductById(id) {
  let p = (S.products || []).find(x => x.id === id);
  if (p) return p;
  const {data, error} = await sb.from('products').select('id,name').eq('id', id).maybeSingle();
  if (error) throw error;
  if (data) {
    if (!S.products) S.products = [];
    S.products.push(data);
  }
  return data;
}
function paintNutriloraGoods(box, lines) {
  box.classList.remove('hint');
  if (!lines.length) {
    box.textContent = 'Состав не указан';
    return;
  }
  box.innerHTML = `<ul style="margin:0;padding-left:18px">${lines.map(l => `<li>${esc(l.name)} ×${l.qty || 1}</li>`).join('')}</ul>`;
}
function rememberNutriloraItems(code, rows) {
  if (!S.wh_order_items) S.wh_order_items = [];
  S.wh_order_items = S.wh_order_items.filter(it => String(it.order_code) !== code);
  rows.forEach(r => S.wh_order_items.push(r));
}
async function acceptNutriloraGoodsNow(order, opts) {
  const box = document.getElementById('o_goods');
  if (!box || !order) return false;
  const code = String(order.code || '');
  const parts = nutriloraPartsFromOrder(order);
  const keep = !!(opts && opts.keep);
  const mayWrite = typeof canOrder === 'function' && canOrder('edit', typeof isBaraholkaOrder === 'function' && isBaraholkaOrder(order));
  paintNutriloraGoods(box, parts.length ? parts : orderGoodsLines(order));
  let ok = true;
  try {
    const {data, error} = await sb.from('wh_order_items').select('id,product_id,qty').eq('order_code', code);
    if (error) throw error;
    let rows = data || [];
    if (mayWrite && !keep && parts.length) {
      const named = [];
      for (const row of rows) {
        const p = await nutriloraProductById(row.product_id);
        named.push({name: p && p.name || '', qty: row.qty || 1});
      }
      const same = named.length === parts.length && nutriloraLineSig(named) === nutriloraLineSig(parts);
      if (!same) {
        for (const row of rows) {
          const removed = await dbDelete('wh_order_items', row.id);
          if (!removed) throw new Error('не удалось убрать прежний состав');
        }
        rows = [];
        for (const part of parts) {
          const product = await ensureWarehouseProduct(part.name);
          const saved = await dbInsert('wh_order_items', {order_code: code, product_id: product.id, qty: part.qty});
          if (!saved) throw new Error('не удалось записать состав');
          rows.push(saved);
        }
      }
    }
    rememberNutriloraItems(code, rows);
    const lines = [];
    for (const row of rows) {
      const p = await nutriloraProductById(row.product_id);
      if (p && p.name) lines.push({name: p.name, qty: row.qty || 1});
    }
    paintNutriloraGoods(box, lines.length ? lines : parts);
  } catch (e) {
    ok = parts.length > 0;
    if (!parts.length) {
      box.classList.remove('hint');
      box.textContent = 'Не удалось принять товары: ' + String(e && e.message || e);
    } else console.error('nutrilora goods', e);
  }
  const btn = document.getElementById('o_goods_edit');
  if (btn) btn.onclick = async () => {
    const ready = await acceptNutriloraGoods(order);
    if (!ready || typeof orderItemsModal !== 'function') return;
    orderItemsModal(code, order, {stay: true, onSaved: () => acceptNutriloraGoods(order, {keep: true})});
  };
  return ok;
}
async function acceptNutriloraGoods(order, opts) {
  const code = String(order && order.code || '');
  const prev = nutriloraGoodsLock[code] || Promise.resolve();
  const job = prev.catch(() => {}).then(() => acceptNutriloraGoodsNow(order, opts));
  nutriloraGoodsLock[code] = job;
  return job;
}
/* «ПРИСВОИТЬ ИП» ОТМЕЧЕННЫМ ЗАКАЗАМ (просьба владельца 02.12.2026) — пункт меню «Действие».
   ИП — поле «ИП для Почты» заказа (orders.post_ip_id): по нему печатается бланк Казпочты.
   По умолчанию ставится только почтовым заказам. Запись — по двести заказов одним запросом
   мимо dbUpdate (он делает по два обращения на заказ), в журнал — одна запись с числом. */
function ordersAssignIpModal(){
  const rows=ketSelRows();
  if(!rows.length){toast('Сначала отметьте заказы галочками');return;}
  const ips=S.post_ips||[];
  if(!ips.length){showInfo('ИП не заведены','<div class="hint">В справочнике нет ни одного ИП. Заведите его: «Настройки» → «ИП для Почты».</div>');return;}
  const mail=rows.filter(o=>o.delivery_id&&!isCourierDelivery(o.delivery_id)).length;
  showModal('Присвоить ИП',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${rows.length}</b>, из них почтовых: <b>${mail}</b>.</p>
    <div class="field"><label>ИП</label><select id="ordIpSel"><option value="">— выберите —</option>
      ${ips.map(x=>`<option value="${x.id}">${esc(x.name||'—')}</option>`).join('')}
      <option value="-">— снять ИП —</option></select></div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin-bottom:10px">
      <input type="checkbox" id="ordIpMailOnly" checked> только почтовым заказам</label>
    <div class="hint">ИП — это «ИП для Почты» в карточке заказа: его данные печатаются на бланке Казпочты. Прежний ИП у отмеченных заказов заменяется.</div>`,
    async()=>{
      const v=$('ordIpSel').value;
      if(!v){toast('Выберите ИП');return false;}
      const ip=v==='-'?null:ips.find(x=>x.id===v);
      const mailOnly=$('ordIpMailOnly').checked;
      const ids=rows.filter(o=>!mailOnly||(o.delivery_id&&!isCourierDelivery(o.delivery_id))).map(o=>o.id);
      if(!ids.length){toast('Среди отмеченных нет почтовых заказов');return false;}
      let done=0,fail='';
      const changed=new Set();
      for(let i=0;i<ids.length;i+=200){
        let r;
        try{r=await sb.from('orders').update({post_ip_id:ip?ip.id:null}).in('id',ids.slice(i,i+200)).select('id');}
        catch(e){fail=dbErrText(e);break;}
        if(r.error){fail=dbErrText(r.error);break;}
        (r.data||[]).forEach(x=>changed.add(x.id));
        done+=(r.data||[]).length;
      }
      (S.orders||[]).forEach(o=>{if(changed.has(o.id))o.post_ip_id=ip?ip.id:null;});
      if(done)logAction('update','orders',{entity_label:`ИП для Почты «${ip?ip.name:'снят'}» — заказов ${done}`,meta:{count:done,post_ip_id:ip?ip.id:null}});
      drawOrders();
      if(fail){showInfo('ИП присвоен не всем',`<div class="hint">Присвоено: <b>${done}</b> из ${ids.length}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
      toast(done?`ИП ${ip?'присвоен':'снят'}: ${done}`+(done<ids.length?` · не изменено ${ids.length-done} (нет прав или заказ удалён)`:''):'Ни один заказ не изменён — нет прав или заказы удалены');
      return true;
    },{mid:true});
}
