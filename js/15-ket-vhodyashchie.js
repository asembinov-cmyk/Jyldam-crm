

/* ============ ЧАСТЬ 3 — ЗАКАЗЫ ИЗ KET (входящие) ============ */
// сравнение технических названий (ket_sku) без учёта регистра и лишних пробелов
function normKetSku(s){return String(s||'').trim().toLowerCase();}
// у одного товара может быть НЕСКОЛЬКО тех-названий KET (разные листинги одного и того же товара) —
// храним их в одном текстовом поле ket_sku через запятую/точку с запятой/перенос строки
function productKetSkuList(p){
  return String((p&&p.ket_sku)||'').split(/[,;\n]+/).map(s=>s.trim()).filter(Boolean);
}
// добавляет новый код к уже сохранённым у товара кодам, без дублей и без потери старых значений
function mergeKetSku(existing,newCode){
  if(!newCode)return existing||'';
  const list=productKetSkuList({ket_sku:existing});
  const norm=normKetSku(newCode);
  if(list.some(c=>normKetSku(c)===norm))return existing||''; // такой код уже есть
  list.push(newCode.trim());
  return list.join(', ');
}
// автоматическая привязка ещё не привязанных позиций заказов КЕТ к товарам —
// по совпадению технического названия (ket_sku), который прописан в карточке товара.
// Нужна, потому что первичная привязка на сервере срабатывает только в момент прихода заказа;
// если тех-название прописали в товар ПОЗЖЕ — старые заказы сами не обновятся без этого прохода.
// пачками по N параллельно — быстрее, чем строго по одному, но не создаёт сотен запросов одновременно
async function runInBatches(list,batchSize,worker){
  for(let i=0;i<list.length;i+=batchSize){
    await Promise.all(list.slice(i,i+batchSize).map(worker));
  }
}
// ТОЧЕЧНАЯ привязка ЧЕРЕЗ БАЗУ — единственно надёжная.
//
// ЗАЧЕМ ИМЕННО ТАК. Прежняя версия искала позиции в S.inbound_items, то есть только среди
// заказов, загруженных в память ЭТОЙ вкладки. А «Заказы партнёров» грузятся лениво: по
// умолчанию только сегодняшние. Отсюда и жалоба «прописал тех.названия, а заказам не
// присвоилось»: если модуль KET в этой вкладке не открывали — в памяти пусто и привязывать
// не к чему; если открывали — привязывались только свежие заказы, старые не трогались
// никогда. Молча: сообщение показывалось лишь когда привязалось хоть что-то.
//
// Теперь ищем в базе по самим тех-названиям, независимо от того, что загружено на экране.
// Заодно отпала необходимость тянуть ради привязки всю историю (36 тысяч заказов).
//
// Регистр не важен: сравниваем через ilike, значения берём в кавычки — в кодах встречаются
// дефисы и подчёркивания, а запятая и скобки ломали бы синтаксис запроса.
// С 04.12.2026 ПРИВЯЗЫВАЕТ БАЗА, А НЕ БРАУЗЕР — функция inb_match_codes (db/119).
// Одно и то же тех название у разных партнёров означает РАЗНЫЕ товары («765» у Advertex — Уротрепан,
// у Vector — лента от протечек), поэтому товар ищется по паре «номер партнёра у KET + тех название»:
// номер приходит в заказе (staff_id), у партнёра CPA трафика он записан в карточке. Правило одно на
// приём заказов (receive-order) и на CRM и живёт в базе — inb_product_for. productId оставлен в
// подписи ради прежних вызовов: какой товар получит позиция, решает правило, а не вызывающий.
async function matchInboundItemsForCodes(productId,ketSkuCodes){
  if(!ketSkuCodes||!ketSkuCodes.length)return 0;
  const codes=[...new Set(ketSkuCodes.map(c=>String(c||'').trim()).filter(Boolean))];
  if(!codes.length)return 0;
  let matched=0;
  try{
    for(let i=0;i<codes.length;i+=300){
      const {data,error}=await sb.rpc('inb_match_codes',{p_codes:codes.slice(i,i+300)});
      if(error){console.error('match: привязка по базе',error);
        if(typeof toast==='function')toast('Привязка к заказам не выполнена: '+(typeof dbErrText==='function'?dbErrText(error):(error.message||'ошибка')),6000);
        return matched;}
      const d=data||{};
      matched+=+d.matched||0;
      // подтягиваем и локальные копии, если эти позиции и заказы сейчас на экране
      (d.items||[]).forEach(r=>{const it=(S.inbound_items||[]).find(x=>x.id===r.id);
        if(it){it.product_id=r.product_id;it.matched=true;}});
      (d.orders||[]).forEach(id=>{const o=(S.inbound_orders||[]).find(x=>x.id===id);if(o)o.match_status='matched';});
    }
  }catch(e){console.error('matchInboundItemsForCodes',e);}
  return matched;
}
// Проставляем заказам «привязан», если у них не осталось ни одной непривязанной позиции.
// Тоже по базе: заказ мог быть загружен не в этой вкладке.
async function refreshInboundMatchStatus(orderIds){
  for(let i=0;i<orderIds.length;i+=200){
    const part=orderIds.slice(i,i+200);
    const {data,error}=await sb.from('inbound_order_items')
      .select('inbound_order_id,product_id,matched').in('inbound_order_id',part);
    if(error){console.error('match: сверка заказов',error);return;}
    const bad=new Set();   // заказы, где ещё осталось непривязанное
    (data||[]).forEach(r=>{if(!r.matched||!r.product_id)bad.add(r.inbound_order_id);});
    const done=part.filter(id=>!bad.has(id));
    if(!done.length)continue;
    const {error:uErr}=await sb.from('inbound_orders').update({match_status:'matched'}).in('id',done);
    if(uErr){console.error('match: отметка заказов',uErr);return;}
    done.forEach(id=>{const o=(S.inbound_orders||[]).find(x=>x.id===id);if(o)o.match_status='matched';});
  }
}
// СТАРАЯ версия той же привязки — по памяти вкладки. Оставлена только для полного прохода
// autoMatchInboundItems, который вызывается после явной полной загрузки истории.
async function matchInboundItemsInMemory(productId,ketSkuCodes){
  // по памяти вкладки больше не привязываем: товар выбирает правило базы (см. matchInboundItemsForCodes)
  return matchInboundItemsForCodes(productId,ketSkuCodes);
}
async function autoMatchInboundItems(){
  if(!S.inbound_items||!S.inbound_items.length)return 0;
  let matchedCount=0;
  // Непривязанные позиции отдаём базе списком тех названий: товар она выбирает по паре
  // «номер партнёра + название» (inb_match_codes). Раньше здесь шло сопоставление по одному
  // названию в памяти вкладки — оно и привязывало позиции к товару чужого партнёра.
  const codes=[...new Set(S.inbound_items.filter(it=>!(it.matched&&it.product_id)&&it.ket_sku).map(it=>String(it.ket_sku).trim()).filter(Boolean))];
  if(codes.length)matchedCount=await matchInboundItemsForCodes(null,codes);
  // сверяем ВСЕ заказы (не только тронутые в этом запуске) — иначе если позиции привязались, а флажок
  // заказа по какой-то причине не обновился раньше, это расхождение никогда само не исправится.
  // Группируем позиции по заказу ОДИН раз (O(items)) вместо повторного полного скана на каждый заказ
  // (O(orders × items) — именно это раньше подвешивало вкладку при большом числе заказов).
  const itemsByOrder=new Map();
  S.inbound_items.forEach(it=>{
    if(!itemsByOrder.has(it.inbound_order_id))itemsByOrder.set(it.inbound_order_id,[]);
    itemsByOrder.get(it.inbound_order_id).push(it);
  });
  const ordersToFlip=(S.inbound_orders||[]).filter(order=>{
    if(order.match_status==='matched')return false;
    const its=itemsByOrder.get(order.id);
    return its&&its.length>0&&!its.some(x=>!x.matched||!x.product_id);
  });
  await runInBatches(ordersToFlip,20,async order=>{
    const upd=await dbUpdate('inbound_orders',order.id,{match_status:'matched'});
    if(upd)Object.assign(order,upd);
  });
  return matchedCount;
}
let _inboundFullHistory=false; // false = грузим только последние N дней (быстро), true = вся история (по запросу)
const INBOUND_DEFAULT_DAYS=60;
function inboundSinceISO(){const d=new Date();d.setDate(d.getDate()-INBOUND_DEFAULT_DAYS);return d.toISOString();}
// по умолчанию модуль показывает только СЕГОДНЯШНИЕ заказы — тянуть сразу всё смысла нет, это и
// была основная нагрузка. «Все даты» (или явный выбор дат в фильтре) переключает на прежнее
// поведение (последние 60 дней / полная история). Обе границы — по местному дню, как и остальная
// система (localToday()).
// С 05.12.2026 (вечер) ПО УМОЛЧАНИЮ ДАТА ДОБАВЛЕНИЯ НЕ ВЫБРАНА (просьба владельца: «при открытии СРА по
// умолчанию не выбирай дату добавления»): раздел открывается со всеми заказами, свежие сверху, страницами
// с сервера (_inbAddAny). Утром того же дня по умолчанию стояли «вчера и сегодня», до этого — «сегодня».
// _inboundTodayOnly («вчера и сегодня» одним флагом) больше нигде не включается; «Сегодня» и «Вчера и сегодня»
// из окна периода — обычные диапазоны dateFrom / dateTo.
let _inboundTodayOnly=false;
// «Добавлен: любая дата» — заказы за все даты добавления, постранично с сервера (без полной загрузки истории)
let _inbAddAny=false;
/* ПО УМОЛЧАНИЮ — ЗАКАЗЫ ЗА ПОСЛЕДНИЕ 30 ДНЕЙ (07.12.2026, просьба владельца: «по умолчанию за месяц, а не за всё
   время»). Дата добавления не выбрана и «Любая дата» не нажата — берём заказы с INB_DEF_DAYS дней назад по сегодня;
   окно «скользит» вместе с днём. «Любая дата» в окне периода (_inbAddAny) показывает всё время. Правила «за все
   даты» при фильтре по курьеру, статусам KET, дате доставки и при поиске — прежние. */
const INB_DEF_DAYS=30;
function inbAddMonthOn(){return !_inbAddAny&&!_inboundTodayOnly&&!inbFilter.dateFrom&&!inbFilter.dateTo;}
/* С 07.12.2026 (вечер) период по умолчанию — ТЕКУЩИЙ КАЛЕНДАРНЫЙ МЕСЯЦ, с 1-го числа (просьба владельца: «показывай
   заказы только по месяцам»), а не последние 30 дней. Прошлый месяц — кнопка «Добавлен» → «Прошлый месяц». */
const INB_MONTHS_RU=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
function inbMonthName(){return INB_MONTHS_RU[(+localToday().slice(5,7)||1)-1];}
function inbMonthStartDay(){return localToday().slice(0,8)+'01';}
function inbMonthStartISO(){return new Date(inbMonthStartDay()+'T00:00:00').toISOString();}
/* Подпись кнопки даты в фильтре CPA: «Сегодня», «04.12 — 10.12», «04.12.2026», «любая» (04.12.2026) */
function inbDrFmt(d){if(!d)return '';const [y,m,dd]=d.split('-');return dd+'.'+m+(y!==localToday().slice(0,4)?'.'+y:'');}
function inbDrText(f,t){
  if(!f&&!t)return '';
  const td=localToday(),yd=localDaysAgo(1),tm=localDaysAgo(-1);
  if(f&&f===t)return f===td?'Сегодня':f===yd?'Вчера':f===tm?'Завтра':inbDrFmt(f);
  if(f&&t)return inbDrFmt(f)+' — '+inbDrFmt(t);
  return f?'с '+inbDrFmt(f):'по '+inbDrFmt(t);
}
function inbDrValue(k){
  if(k==='add'){const t=inbDrText(inbFilter.dateFrom,inbFilter.dateTo);
    return {name:'Добавлен',on:!!t||_inboundTodayOnly,text:t||(_inboundTodayOnly?'Вчера и сегодня':_inbAddAny?'любая':inbMonthName()),title:'Дата добавления заказа'};}
  const f=k==='del'?inbFilter.delFrom:inbFilter.payFrom,to=k==='del'?inbFilter.delTo:inbFilter.payTo,t=inbDrText(f,to);
  return {name:k==='del'?'Доставка':'Оплата',on:!!t,text:t||'любая',title:k==='del'?'Дата доставки':'Дата оплаты'};
}
function inboundTodayStartISO(){return new Date(localToday()+'T00:00:00').toISOString();}
function inboundYdayStartISO(){return new Date(localDaysAgo(1)+'T00:00:00').toISOString();}
// подпись главного числа в шапке — по тому периоду, который реально запрошен
function inbHeroLabel(){
  const b=inboundQueryDateBounds(),tm=inboundTomorrowStartISO();
  if(b.lt===tm&&b.gte===inboundTodayStartISO())return 'Заказов сегодня';
  if(b.lt===tm&&b.gte===inboundYdayStartISO())return 'Заказов за вчера и сегодня';
  if(!b.gte&&!b.lt&&!inboundHasActiveFilters())return 'Всего заказов';
  if(inbAddMonthOn()&&b.gte&&!b.lt&&!inboundHasActiveFilters())return 'Заказов за '+inbMonthName();
  // выбрана только дата оплаты — это деньги, пришедшие за период
  if((inbFilter.payFrom||inbFilter.payTo)&&!inbFilter.dateFrom&&!inbFilter.dateTo){const dm=d=>d?d.slice(8,10)+'.'+d.slice(5,7):'';
    return 'Оплачено заказов '+(inbFilter.payFrom&&inbFilter.payFrom===inbFilter.payTo?'за '+dm(inbFilter.payFrom):(inbFilter.payFrom?'с '+dm(inbFilter.payFrom):'')+(inbFilter.payTo?' по '+dm(inbFilter.payTo):''));}
  return 'Заказов по фильтру';
}
function inboundTomorrowStartISO(){const d=new Date(localToday()+'T00:00:00');d.setDate(d.getDate()+1);return d.toISOString();}
// есть ли активный поиск/фильтр — при них нужен полный набор данных, постраничная подгрузка отключается
function inboundHasActiveFilters(){return !!(inbFilter.q||inbFilter.partner||inbFilter.delivery||inbFilter.status||inbFilter.callStatus||inbFilter.statusKz||inbFilter.orderStatus||inbFilter.orderStatusPost||inbFilter.dateFrom||inbFilter.dateTo||inbFilter.delFrom||inbFilter.delTo||inbFilter.payFrom||inbFilter.payTo||inbFilter.courierStatus||String(inbFilter.courierNo||'').trim()||inbPartnerExtList().length||(inbFilter.cities&&inbFilter.cities.length)||(inbFilter.ketTypes&&inbFilter.ketTypes.length)||(inbFilter.admins&&inbFilter.admins.length)||inbXPicked('check').length||inbXPicked('control').length||inbPostPicked().length||inbPostIpPicked().length||inbDistrictPicked().length||!!inbFilter.kps);}
// если активен ТОЛЬКО диапазон дат (без остальных фильтров) — можно обойтись быстрым серверным
// запросом по этому диапазону, не выкачивая всю историю целиком. Остальные фильтры (поиск,
// партнёр, статусы) требуют полной загрузки для локального сопоставления.
function inboundOnlyDateFilterActive(){
  return !!(inbFilter.dateFrom||inbFilter.dateTo)
    &&!(inbFilter.q||inbFilter.partner||inbFilter.delivery||inbFilter.status||inbFilter.callStatus||inbFilter.statusKz);
}
// границы для серверного запроса created_at — явный диапазон дат из фильтра, иначе «сегодня»,
// иначе последние N дней / вся история
/* ---- ФИЛЬТРАЦИЯ НА СТОРОНЕ БАЗЫ ----
   Раньше любой фильтр включал полную загрузку: 36 тысяч заказов и 87 тысяч позиций,
   десятки мегабайт в память, только чтобы отобрать полсотни строк в браузере.
   Теперь то, что выражается запросом, считает база, и качается одна страница.
   Всё, что запросом не выражается (партнёр — он вычисляется через состав заказа,
   склад, звонки, переведённые на русский статусы), по-прежнему требует полной
   загрузки. Лучше честно подождать, чем показать неполный список. */
// фильтр по колонке → поле в базе. Поля, которых тут нет, запросом не выражаются.
const INB_SERVER_COL={
  client:['client'], phone:['phone'], city:['city'], index:['index'], address:['address'],
  logistics_operator:['logistics_operator'], sender_ip:['sender_ip'], kz_code:['kz_code'], logist_admin:['logist_admin'], comment:['comment'],
  code:['code'], courier_no:['courier_no'], ket_delivery:['ket_delivery'], partner_ext_id:['partner_ext_id'],
  external_id:['external_id','source'],   // в интерфейсе это одна колонка из двух полей
};
// колонки, где в заказе лежит id из справочника: набранное в фильтре колонки ищем среди
// названий справочника и спрашиваем базу по их id (район города и три статуса, db/93)
const INB_ID_COLS={
  district:['district_id',()=>districtsOf('cpa','')],
  courier_status:['courier_status_id',()=>extraStatusList('courier')],
  check_status:['check_status_id',()=>extraStatusList('check')],
  control_status:['control_status_id',()=>extraStatusList('control')],
};
/* ПОИСК ПО ЗАГОЛОВКУ КОЛОНКИ С ЧИСЛОМ ИЛИ ДАТОЙ СЧИТАЕТ БАЗА (08.12.2026). Раньше такого поля не было в карте выше,
   и любой текст в заголовке «Сумма», «Дата добавления», «Дата оплаты» включал полную загрузку всей истории
   (сто тысяч заказов) — раздел вставал на минуты. Сумма ищется точным числом, дата — днём. */
const INB_NUM_COLS={amount:1,total:1};
const INB_DAY_COLS={created_at:'created_at',packed_at:'packed_at',sent_city:'sent_to_city_at',pay_date:'pay_date'};
// колонки, по которым поиска в заголовке нет: значение считается в браузере, база по нему не отберёт
const INB_NOFILTER_COLS={goods:1,kaspi:1,weight:1,calls_total:1,call:1,call_hist:1};
/* «ЗВОНКОВ СЕГОДНЯ» И «ЗВОНКОВ АДМИН» — ФИЛЬТР В ЗАГОЛОВКЕ СЧИТАЕТ БАЗА (21.12.2026, просьба владельца). У inbound_orders
   «вычисляемые поля» calls_today_n / calls_admin_today_n (db/206, db/245: счётчик по номеру tel_phone_stats, основной +
   доп. номер). «Звонков админ» с 26.12.2026 — за сегодня (слово владельца), поэтому и фильтр по сегодняшнему числу.
   В поле фильтра — число: «0» — не звонили, «2» — ровно два, «2+» — два и больше, «1-3» — от одного до трёх, «<3» — меньше трёх. */
const INB_CALLS_COLS={calls_today:'calls_today_n',calls_admin:'calls_admin_today_n'};
function inbCallsCond(v){
  const t=String(v==null?'':v).replace(/\s/g,'');if(!t)return null;let m;
  if((m=/^(\d+)$/.exec(t)))return {min:+m[1],max:+m[1]};
  if((m=/^(\d+)\+$/.exec(t))||(m=/^>=(\d+)$/.exec(t))||(m=/^от(\d+)$/i.exec(t)))return {min:+m[1],max:null};
  if((m=/^>(\d+)$/.exec(t)))return {min:+m[1]+1,max:null};
  if((m=/^<=(\d+)$/.exec(t))||(m=/^до(\d+)$/i.exec(t)))return {min:null,max:+m[1]};
  if((m=/^<(\d+)$/.exec(t)))return +m[1]>0?{min:null,max:+m[1]-1}:null;
  if((m=/^(\d+)[-–](\d+)$/.exec(t)))return {min:Math.min(+m[1],+m[2]),max:Math.max(+m[1],+m[2])};
  return null;
}
function inbCallsHit(cond,n){return (cond.min==null||n>=cond.min)&&(cond.max==null||n<=cond.max);}
function inbNumLike(v){const t=String(v==null?'':v).replace(/[\s\u00a0₸]/g,'').replace(',','.');if(!t||!/^\d+(\.\d+)?$/.test(t))return null;return +t;}
// «08.12.2026», «08.12» (год — текущий) или «2026-12-08» → «2026-12-08»; иначе пусто
function inbDayLike(v){
  const t=String(v||'').trim();let m=/^(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?$/.exec(t);
  if(m)return (m[3]||String(new Date(typeof nowMs==='function'?nowMs():Date.now()).getFullYear()))+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0');
  m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(t);return m?t:'';
}
// РАЙОНЫ в фильтре (inbFilter.districts): массив id районов; '-none' — район не указан (08.12.2026)
function inbDistrictPicked(){const v=inbFilter.districts;return Array.isArray(v)?v:[];}
// «—», «-» или «нет» в фильтре номера курьера — заказы, которым курьер ещё не назначен
function inbCourierNoIsEmptyMark(v){return /^(-|—|нет)$/i.test(String(v||'').trim());}
/* ПАРТНЁР — ТОЖЕ ЗАПРОСОМ К БАЗЕ (02.12.2026). Партнёр заказа CPA — магазин склада, которому
   принадлежит привязанный товар из состава. Раньше выбор партнёра включал полную загрузку: вкладка
   выкачивала всю историю (сто тысяч заказов и двести тысяч позиций), хотя фильтр стоял «Сегодня»,
   а «Сброс», нажатый во время этой загрузки, её не отменял — она доезжала позже и подменяла список.
   Теперь условие уходит в запрос вложенным отбором: заказ → позиции (привязанные) → товар → партнёр.
   Для этого в select обязан стоять сам вложенный ресурс (inbSel), иначе PostgREST отвечает PGRST108. */
// null — отбора по партнёру нет; массив id — выбранный партнёр и/или партнёры, чьё название
// подходит под поиск в заголовке колонки «Партнёр»
/* ФИЛЬТРЫ «ПАРТНЁР» И «СТАТУС КУРЬЕРА» — НЕСКОЛЬКО ЗНАЧЕНИЙ (просьба владельца 04.12.2026): окно с галочками,
   как у «Статуса отправки». В inbFilter.partner и inbFilter.courierStatus лежат id ЧЕРЕЗ ЗАПЯТУЮ (у статуса
   курьера «-none» — заказы без статуса); пустая строка по-прежнему значит «фильтра нет». */
function inbPartnerPicked(){return String(inbFilter.partner||'').split(',').map(x=>x.trim()).filter(Boolean);}
// «Статус проверки» и «Статус контроля»: выборка галочками по нажатию на заголовок колонки (06.12.2026).
// В inbFilter.xcheck / xcontrol — массив id статусов; '-none' — без статуса (когда «В работе» в справочнике нет).
function inbXPicked(kind){const v=inbFilter['x'+kind];return Array.isArray(v)?v:[];}
// «Статус почты» (post_status): в inbFilter.postStatus — массив названий; '-none' — статуса почты нет
function inbPostPicked(){const v=inbFilter.postStatus;return Array.isArray(v)?v:[];}
// «ИП для Почты» (09.12.2026): в inbFilter.postIps — массив id ИП; '-none' — ИП не указан
function inbPostIpPicked(){const v=inbFilter.postIps;return Array.isArray(v)?v:[];}
function inbCourierStPicked(){return String(inbFilter.courierStatus||'').split(',').map(x=>x.trim()).filter(Boolean);}
/* ПОИСК ИЩЕТ ПО ВСЕМ ДАТАМ (04.12.2026): набрали от трёх знаков — заказы за всё время, а не только сегодняшние.
   Поэтому кнопки «Все даты» больше нет: она выкачивала в браузер всю историю (сто тысяч заказов), а нужна была
   как раз затем, чтобы найти старый заказ. Заданные руками даты «Добавлен: с — по» главнее. */
function inbSearchAllDates(){return String(inbFilter.q||'').replace(/\s/g,'').length>=3;}
/* (24.12.2026) ПОКА ЧЕЛОВЕК ПЕЧАТАЕТ, ПОИСК НЕ ЗАПУСКАЕТСЯ ПО КОРОТКОМУ КУСКУ ЦИФР.
   Поиск шёл на каждую набранную цифру: по 3–4 цифрам телефона база находила тысячи заказов за все
   даты и отдавала их страницами, пока человек ещё набирал номер. Запросы по полному номеру из-за
   этого шли по 3–7 секунд, а подсчёт обрывался по времени — на экране «поиск завис и ничего не нашёл».
   Строка только из цифр (и знаков телефона), в которой цифр меньше шести, во время набора не ищется;
   Enter или уход из поля ищут как раньше — короткий ID по-прежнему находится. Когда весь список уже
   в памяти (отбор идёт на экране, базу не спрашиваем), ничего не придерживаем. */
const INB_Q_MIN_DIGITS=6;
function inbQHold(v){
  if(S.inbound_full_loaded)return false;
  const s=String(v||'').trim();
  if(!s||/[^\d\s+()\-]/.test(s))return false;
  return s.replace(/\D/g,'').length<INB_Q_MIN_DIGITS;
}
function inbPartnerFilterIds(){
  let ids=null;
  {const pk=inbPartnerPicked();if(pk.length)ids=pk;}
  const sv=(inbColFilters.shop||'').toLowerCase().trim();
  if(sv){
    const m=(S.warehouse_partners||[]).filter(p=>(p.name||'').toLowerCase().includes(sv)).map(p=>p.id);
    ids=ids?ids.filter(x=>m.includes(x)):m;
  }
  return ids;
}
const INB_PARTNER_EMBED='inbound_order_items!inner(id,products!inner(partner_id))';
function inbSel(base){const ids=inbPartnerFilterIds();return (ids&&ids.length)?base+','+INB_PARTNER_EMBED:base;}
/* ЗАКАЗЫ ИДУТ ГРУППАМИ ПО СТАТУСУ КУРЬЕРА (07.12.2026, просьба владельца: «чтобы не в разброс»). Когда список
   отобран по курьеру, по статусу курьера или по дате доставки, строки сортируются по НАЗВАНИЮ статуса курьера,
   внутри статуса — свежие сверху; заказы без статуса — в конце. По алфавиту семьи статусов встают рядом сами:
   «ВЫЕЗД…/ВЫЕХАЛ», «НД», «ОД…», «ОЖИДАЕТ», «ОПЛ…» (дальние и располовиненные внутри), «ОТКАЗ…», «ПЕРЕНОС…».
   Без этих фильтров порядок прежний — свежие сверху. В запросе это сортировка по вложенному ресурсу
   (статус курьера по своему внешнему ключу: ссылок на extra_statuses у заказа три). */
const INB_CST_EMBED='cst:extra_statuses!inbound_orders_courier_status_id_fkey(name)';
// с 07.12.2026 (вечер) — ВСЕГДА, без фильтров (решение владельца; первая версия группировала только при отборе
// по курьеру, статусу курьера или дате доставки). Заказы без статуса курьера (в том числе все почтовые) — в конце.
function inbGroupByCst(){return true;}
/* С 07.12.2026 (вечер) ПЕРВЫМ ИДЁТ КУРЬЕР, А–Я (просьба владельца: «столбец курьер чтобы от а до я сверху вниз, чтобы
   группировала»): заказы одного курьера стоят вместе, внутри курьера — по статусу курьера, внутри статуса — свежие
   сверху; заказы без курьера — в конце. В заказе лежит НОМЕР курьера текстом, имя — в «Сотрудниках», поэтому
   сортировка идёт по связи courier_profile (функция базы: заказ → карточка сотрудника с этим номером курьера). */
const INB_CUR_EMBED='cur:courier_profile(full_name)';
/* СОРТИРОВКА ПО НАЖАТИЮ НА ЗАГОЛОВОК (просьба владельца 07.12.2026, поздний вечер: «при нажатии на колонку чтобы
   фильтровалось от а до я»; порядок «сначала курьер», поставленный днём, разбросал статусы — он отменён).
   Без выбранной сортировки заказы снова идут группами по статусу курьера, внутри статуса — свежие сверху.
   Стрелка в заголовке: первое нажатие — А→Я, второе — Я→А, третье — как было. Считает база (в памяти одна страница):
   у обычной колонки это её поле, у статусов и курьера — название из связанной таблицы (вложенный ресурс).
   «Статус отправки» и «Статус посылки» лежат кодами KET — сортируются по коду: одинаковые статусы встают рядом,
   но порядок не алфавитный. Выбор помнится вместе с фильтрами сотрудника. */
let inbSort={key:'',dir:1};
const INB_SORT={
  code:{col:'code'},external_id:{col:'external_id'},partner_ext_id:{col:'partner_ext_id'},created_at:{col:'created_at'},
  date_delivery:{col:'date_delivery'},pay_date:{col:'pay_date'},client:{col:'client'},index:{col:'index'},address:{col:'address'},
  amount:{col:'price'},total:{col:'total_price'},comment:{col:'comment'},delivery:{col:'delivery_eff'},
  ket_delivery:{col:'ket_delivery'},logist_admin:{col:'logist_admin'},logistics_operator:{col:'logistics_operator'},
  send_status:{col:'send_status'},status_kz:{col:'status_kz'},post_status:{col:'post_status'},sent_city:{col:'sent_to_city_at'},
  sender_ip:{col:'sender_ip'},kz_code:{col:'kz_code'},packed_at:{col:'packed_at'},
  courier_status:{emb:INB_CST_EMBED,ord:'cst(name)'},
  courier_no:{emb:INB_CUR_EMBED,ord:'cur(full_name)'},
  check_status:{emb:'chk:extra_statuses!inbound_orders_check_status_id_fkey(name)',ord:'chk(name)'},
  control_status:{emb:'ctl:extra_statuses!inbound_orders_control_status_id_fkey(name)',ord:'ctl(name)'},
  district:{emb:'dst:districts!inbound_orders_district_id_fkey(name)',ord:'dst(name)'},
  // «Товар» (24.12.2026, просьба владельца — как во «Всех заказах»): состав заказа А→Я, заказы без состава — в конце.
  // Считает база: связь goods_line → представление inbound_goods_sort (db/237), текст тот же, что в ячейке.
  goods:{emb:'gs:goods_line(goods)',ord:'gs(goods)'},
};
function inbSortOn(){return !!(inbSort&&inbSort.key&&INB_SORT[inbSort.key]);}
function inbSortBtn(key){
  if(!INB_SORT[key])return '';
  const on=inbSort.key===key;
  // «Район города» (09.12.2026): второе нажатие — сначала заказы БЕЗ района, дальше А→Я
  if(key==='district')return `<span class="inb-sort${on?' on':''}" data-inbsort="${key}" title="${on?(inbSort.dir===1?'Районы А→Я. Нажмите — сначала заказы без района':'Сначала заказы без района. Нажмите — вернуть как было'):'Сортировать районы А→Я'}">${on?(inbSort.dir===1?'▲':'∅'):'⇅'}</span>`;
  return `<span class="inb-sort${on?' on':''}" data-inbsort="${key}" title="${on?(inbSort.dir===1?'Отсортировано А→Я. Нажмите — Я→А':'Отсортировано Я→А. Нажмите — вернуть как было'):'Сортировать А→Я'}">${on?(inbSort.dir===1?'▲':'▼'):'⇅'}</span>`;
}
function inbSortToggle(key){
  if(!INB_SORT[key])return;
  if(inbSort.key!==key)inbSort={key,dir:1};
  else if(inbSort.dir===1)inbSort={key,dir:-1};
  else inbSort={key:'',dir:1};
}
function inbSelSorted(base){
  const emb=[INB_CST_EMBED];
  const x=inbSortOn()?INB_SORT[inbSort.key]:null;
  if(x&&x.emb&&!emb.includes(x.emb))emb.push(x.emb);
  return inbSel(base)+','+emb.join(',');
}
function inbOrderQ(q){
  if(inbSortOn()){
    const x=INB_SORT[inbSort.key];
    if(inbSort.key==='district'&&inbSort.dir===-1)q=q.order(x.ord,{ascending:true,nullsFirst:true});   // без района — вверху
    else q=q.order(x.ord||x.col,{ascending:inbSort.dir===1,nullsFirst:false});
    // внутри курьера заказы стоят по статусу курьера
    if(inbSort.key==='courier_no')q=q.order('cst(name)',{ascending:true,nullsFirst:false});
  }else q=q.order('cst(name)',{ascending:true,nullsFirst:false});
  return q.order('created_at',{ascending:false}).order('id',{ascending:false});
}
// то же в памяти (вся история загружена или поиск списком)
function inbCstName(o){const s=o&&o.courier_status_id&&typeof extraStatusList==='function'?extraStatusList('courier').find(x=>x.id===o.courier_status_id):null;return s?String(s.name||''):'';}
function inbSortVal(o,key){
  if(key==='amount')return o.price==null||o.price===''?null:+o.price;
  if(key==='total')return o.total_price!=null&&o.total_price!==''?+o.total_price:(o.price!=null&&o.price!==''?+o.price:null);
  if(key==='created_at'||key==='pay_date')return o[key]||'';
  if(key==='sent_city')return o.sent_to_city_at||'';
  if(key==='date_delivery'){const d=String(o.date_delivery||'');return /^0000/.test(d)?'':d;}
  if(key==='courier_no')return typeof inbCourierName==='function'?inbCourierName(o.courier_no):String(o.courier_no||'');
  const col=INB_COLUMNS.find(c=>c.key===key);
  const v=col&&col.text?String(col.text(o)||''):'';
  return v==='—'?'':v;
}
function inbCstCmp(a,b){
  const byCst=()=>{const x=inbCstName(a),y=inbCstName(b);
    if(x!==y){if(!x)return 1;if(!y)return -1;return x.localeCompare(y,'ru');}return 0;};
  if(inbSortOn()){
    const k=inbSort.key,x=inbSortVal(a,k),y=inbSortVal(b,k);
    const ex=(x==null||x===''),ey=(y==null||y==='');
    const dstEmpty=k==='district'&&inbSort.dir===-1;   // район, второе нажатие: без района — вверху, дальше А→Я
    if(ex!==ey)return (ex?1:-1)*(dstEmpty?-1:1);  // пустые — в конце (кроме района во втором нажатии)
    if(!ex){
      const c=(typeof x==='number'&&typeof y==='number')?x-y:String(x).localeCompare(String(y),'ru',{numeric:true,sensitivity:'base'});
      if(c)return (dstEmpty?1:inbSort.dir)*c;
    }
    if(k==='courier_no'){const c=byCst();if(c)return c;}
  }else{const c=byCst();if(c)return c;}
  return (b.created_at||'').localeCompare(a.created_at||'');
}
// Номер «поколения» загрузки. Каждая смена фильтра, «Сброс», «Сегодня» и «Все даты» его увеличивают;
// ответ, пришедший от более раннего запроса, в память не кладётся. Без этого долгая загрузка,
// начатая до сброса, доезжала после него и показывала не то, что выбрано на экране.
let _inbLoadGen=0;
function inboundNeedsFullLoad(){
  for(const key in inbColFilters){
    if(key==='jy_status'||key==='jy_status_post'||key==='date_delivery'||INB_ID_COLS[key]||INB_NUM_COLS[key]||INB_DAY_COLS[key]||INB_CALLS_COLS[key])continue;   // статус — запросом по id, дата доставки — своим условием (ниже)
    // поиск в колонке «Партнёр»: название нашлось среди партнёров склада — отбирает база.
    // Не нашлось («ещё не привязан» и прочее) — по-старому, полной загрузкой.
    if(key==='shop'){const sv=(inbColFilters.shop||'').trim();
      if(!sv||inbFilter.partner||(inbPartnerFilterIds()||[]).length)continue;
      return true;}
    if((inbColFilters[key]||'').trim()&&!INB_SERVER_COL[key])return true;
  }
  return false;
}
// экранируем то, что PostgREST разбирает как разделители внутри or(...)
function inbEsc(v){return String(v).replace(/[(),*]/g,' ').trim();}
// накладываем на запрос всё, что можно посчитать в базе
/* (12.12.2026) СОТРУДНИКУ МОГУТ БЫТЬ ОТКРЫТЫ ТОЛЬКО КУРЬЕРСКИЕ (или только почтовые) ЗАКАЗЫ —
   карточка сотрудника → «Что видит» → Fullfilment → «Какие заказы видит» (view_prefs.cpa.dk).
   Правило держится на одном поле: фильтр «Тип доставки» у такого сотрудника всегда равен
   разрешённому типу и с экрана не меняется. Через него идут страница, счётчики, касса, карточки
   партнёров, «выбрать все» и отбор найденного поиском — отдельно ограничивать их не нужно.
   Это ограничение экрана, как и остальное в «Что видит»: правила базы прежние. */
function inbDkLock(){try{return viewPrefs('cpa').dk||'';}catch(e){return '';}}
function inbDkEnforce(){const l=inbDkLock();if(l&&inbFilter.delivery!==l)inbFilter.delivery=l;return l;}
function inboundApplyServerFilters(q){
  inbDkEnforce();
  // статусы, открытые сотруднику: остальных заказов для него в разделе нет (viewPrefs, js/01-yadro.js)
  {const vp=viewPrefs('cpa');
    if(vp.st){
      const ids=[...vp.st].filter(x=>x!=='none');
      if(vp.st.has('none'))q=ids.length?q.or('order_status_id.is.null,order_status_id.in.('+ids.join(',')+')'):q.is('order_status_id',null);
      else q=q.in('order_status_id',ids);
    }}
  const b=inboundQueryDateBounds();
  if(b.gte)q=q.gte('created_at',b.gte);
  if(b.lt)q=q.lt('created_at',b.lt);
  // партнёр: заказ, у которого есть привязанная позиция с товаром этого партнёра (select — через inbSel)
  {const pids=inbPartnerFilterIds();
    if(pids&&pids.length)q=q.eq('inbound_order_items.matched',true).in('inbound_order_items.products.partner_id',pids);
    else if(pids)q=q.eq('id','00000000-0000-0000-0000-000000000000');   // выбранный партнёр не подходит под поиск в колонке
  }
  {const a=inbKetPicked('status');if(a.length===1)q=q.eq('send_status',a[0]);else if(a.length>1)q=q.in('send_status',a);}
  if(inbFilter.callStatus)q=q.eq('call_status',inbFilter.callStatus);
  {const a=inbKetPicked('statusKz');if(a.length===1)q=q.eq('status_kz',a[0]);else if(a.length>1)q=q.in('status_kz',a);}
  // города, отмеченные в списке фильтра колонки «Город» (как записаны в базе, все варианты регистра)
  if(inbFilter.cities&&inbFilter.cities.length&&typeof inbCityVariantList==='function')q=q.in('city',inbCityVariantList());
  // типы доставки KET, отмеченные в списке фильтра колонки «Город доставки» (js/37)
  if(inbFilter.ketTypes&&inbFilter.ketTypes.length&&typeof inbKetTypeVariantList==='function')q=q.in('ket_delivery',inbKetTypeVariantList());
  // дата оплаты — наша колонка pay_date (db/92), настоящая дата
  if(inbFilter.payFrom)q=q.gte('pay_date',inbFilter.payFrom);
  if(inbFilter.payTo)q=q.lte('pay_date',inbFilter.payTo);
  // дата доставки лежит строкой «ГГГГ-ММ-ДД ЧЧ:ММ:СС» — границы сравниваются как строки
  // заказы, которые робот перенёс с этого дня на следующий (carry_days, db/157), тоже входят в отбор
  {const lt=inbFilter.delTo?(()=>{const d=new Date(inbFilter.delTo+'T00:00:00');d.setDate(d.getDate()+1);
      return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');})():'';
    const days=carryDayList(inbFilter.delFrom,inbFilter.delTo);
    if(days.length)q=q.or('and('+[inbFilter.delFrom?'date_delivery.gte.'+inbFilter.delFrom:'',lt?'date_delivery.lt.'+lt:''].filter(Boolean).join(',')+'),carry_days.ov."{'+days.join(',')+'}"');
    else{if(inbFilter.delFrom)q=q.gte('date_delivery',inbFilter.delFrom);if(lt)q=q.lt('date_delivery',lt);}}
  // фильтр по колонке «Дата доставки»: набранное «03.12.2026» переводим в вид базы
  {const dv=inbEsc(typeof inbDateLike==='function'?inbDateLike(inbColFilters.date_delivery||''):'');if(dv)q=q.ilike('date_delivery','%'+dv+'%');}
  {const st=inbOrderStatusIds();
    if(st.length===1)q=q.eq('order_status_id',st[0]);else if(st.length>1)q=q.in('order_status_id',st);}
  // фильтр по колонке «Статус заказа»: набранное ищем среди названий наших статусов и
  // спрашиваем базу по их id — иначе пришлось бы качать всю историю ради одного слова
  [['jy_status','']].forEach(([key])=>{
    const sv=(inbColFilters[key]||'').toLowerCase().trim();
    if(!sv)return;
    const ids=(S.orderStatuses||[]).filter(s=>(statusKind(s)==='cpa'||statusKind(s)==='post')&&(s.name||'').toLowerCase().includes(sv)).map(s=>s.id);
    q=q.in('order_status_id',ids.length?ids:['00000000-0000-0000-0000-000000000000']);
  });
  Object.keys(INB_ID_COLS).forEach(key=>{
    const sv=(inbColFilters[key]||'').toLowerCase().trim();
    if(!sv)return;
    const [col,list]=INB_ID_COLS[key];
    const ids=list().filter(s=>(s.name||'').toLowerCase().includes(sv)).map(s=>s.id);
    // у статусов проверки и контроля пустое поле — это «В работе» (extraStatusDefaultId)
    const xk=key==='check_status'?'check':key==='control_status'?'control':'';
    const def=xk&&typeof extraStatusDefaultId==='function'?extraStatusDefaultId(xk):null;
    if(def&&ids.includes(def))q=q.or(`${col}.is.null,${col}.in.(${ids.join(',')})`);
    else q=q.in(col,ids.length?ids:['00000000-0000-0000-0000-000000000000']);
  });
  // район города — галочки в заголовке колонки
  {const pk=inbDistrictPicked();
    if(pk.length){const ids=pk.filter(x=>x!=='-none'),none=pk.includes('-none');
      if(none&&ids.length)q=q.or('district_id.is.null,district_id.in.('+ids.join(',')+')');
      else if(none)q=q.is('district_id',null);
      else q=q.in('district_id',ids);}}
  // сумма и сумма итого — точное число; у заказа без итога «Сумма итого» равна «Сумме»
  {const n=inbNumLike(inbColFilters.amount);if(n!=null)q=q.eq('price',n);}
  // «Звонков сегодня» / «Звонков админ» — по вычисляемым полям базы (db/206)
  Object.keys(INB_CALLS_COLS).forEach(key=>{
    const c=inbCallsCond(inbColFilters[key]);if(!c)return;
    const f=INB_CALLS_COLS[key];
    if(c.min!=null&&c.max!=null&&c.min===c.max)q=q.eq(f,c.min);
    else{if(c.min!=null)q=q.gte(f,c.min);if(c.max!=null)q=q.lte(f,c.max);}
  });
  {const n=inbNumLike(inbColFilters.total);if(n!=null)q=q.or(`total_price.eq.${n},and(total_price.is.null,price.eq.${n})`);}
  // даты в заголовке колонки — день целиком (по местному времени)
  Object.keys(INB_DAY_COLS).forEach(key=>{
    const d=inbDayLike(inbColFilters[key]);if(!d)return;
    const col=INB_DAY_COLS[key];
    if(key==='pay_date'){q=q.eq(col,d);return;}
    const a0=new Date(d+'T00:00:00'),b0=new Date(a0);b0.setDate(b0.getDate()+1);
    q=q.gte(col,a0.toISOString()).lt(col,b0.toISOString());
  });
  // статусы проверки и контроля — галочки в заголовке колонки; пустое поле заказа — это «В работе»
  ['check','control'].forEach(kind=>{
    const pk=inbXPicked(kind);if(!pk.length)return;
    const col=kind+'_status_id',def=typeof extraStatusDefaultId==='function'?extraStatusDefaultId(kind):null;
    const ids=pk.filter(x=>x!=='-none'),none=pk.includes('-none')||(!!def&&ids.includes(def));
    if(none&&ids.length)q=q.or(col+'.is.null,'+col+'.in.('+ids.join(',')+')');
    else if(none)q=q.is(col,null);
    else q=q.in(col,ids);
  });
  // «ИП для Почты» — галочки в заголовке колонки «Отправитель ИП» и кнопкой над таблицей
  {const pk=inbPostIpPicked();
    if(pk.length){
      const ids=pk.filter(x=>x!=='-none'),none=pk.includes('-none');
      if(none&&ids.length)q=q.or('post_ip_id.is.null,post_ip_id.in.('+ids.join(',')+')');
      else if(none)q=q.is('post_ip_id',null);
      else q=q.in('post_ip_id',ids);
    }
  }
  // «Статус почты» — галочки в заголовке колонки
  {const pk=inbPostPicked();
    if(pk.length){
      const names=pk.filter(x=>x!=='-none').map(x=>'"'+String(x).replace(/["\\]/g,'')+'"'),none=pk.includes('-none');
      if(none&&names.length)q=q.or('post_status.is.null,post_status.in.('+names.join(',')+')');
      else if(none)q=q.is('post_status',null);
      else q=q.in('post_status',pk);
    }}
  // статус оплаты Pay (счёт Kaspi) — js/32, карта статусов загружена до запроса
  if(typeof inbKpsPicked==='function'){const kp=inbKpsPicked();if(kp.length)q=kpsServerQ(q,kp);}
  // статус курьера и номер курьера — фильтры над таблицей (db/93)
  {const cs=inbCourierStPicked();
    if(cs.length){
      const ids=cs.filter(x=>x!=='-none'),none=cs.includes('-none');
      if(none&&ids.length)q=q.or('courier_status_id.is.null,courier_status_id.in.('+ids.join(',')+')');
      else if(none)q=q.is('courier_status_id',null);
      else if(ids.length===1)q=q.eq('courier_status_id',ids[0]);
      else q=q.in('courier_status_id',ids);
    }}
  {const cp=inbCourierNoPicked();
    if(cp.length){
      // номер сравниваем как число: «1», «01» и «001» — один курьер
      const vs=[];cp.filter(x=>x!=='-').forEach(k=>{(/^\d+$/.test(k)&&k.length<4?[k,k.padStart(2,'0'),k.padStart(3,'0')]:[k]).forEach(v=>{if(!vs.includes(v))vs.push(v);});});
      const none=cp.includes('-'),qv=v=>/^[\w.-]+$/.test(v)?v:'"'+v.replace(/"/g,'')+'"';
      if(none&&vs.length)q=q.or('courier_no.is.null,courier_no.in.('+vs.map(qv).join(',')+')');
      else if(none)q=q.is('courier_no',null);
      else if(vs.length===1)q=q.eq('courier_no',vs[0]);
      else q=q.in('courier_no',vs);
    }}
  // админ логистики (inbound_orders.logist_admin, имя текстом) — можно несколько; «-» — не назначен (05.12.2026)
  {const ad=inbFilter.admins||[];
    if(ad.length){
      const vs=ad.filter(x=>x!=='-'),none=ad.includes('-'),qv=v=>'"'+String(v).replace(/["\\]/g,'')+'"';
      if(none&&vs.length)q=q.or('logist_admin.is.null,logist_admin.in.('+vs.map(qv).join(',')+')');
      else if(none)q=q.is('logist_admin',null);
      else q=q.in('logist_admin',vs);
    }}
  // внешний ID партнёра — точное совпадение, можно списком (05.12.2026)
  {const pe=inbPartnerExtList();if(pe.length===1)q=q.eq('partner_ext_id',pe[0]);else if(pe.length)q=q.in('partner_ext_id',pe);}
  // тип доставки: курьерская — индекса нет, почтовая — индекс заполнен
  if(inbFilter.delivery==='courier'||inbFilter.delivery==='mail')q=inbDeliveryQ(q,inbFilter.delivery);
  // фильтры по колонкам — вхождение подстроки без учёта регистра
  for(const key in inbColFilters){
    const val=inbEsc(inbColFilters[key]||'');
    const cols=INB_SERVER_COL[key];
    if(!val||!cols)continue;
    if(cols.length===1)q=q.ilike(cols[0],'%'+val+'%');
    else q=q.or(cols.map(c=>`${c}.ilike.%${val}%`).join(','));
  }
  // общий поиск: несколько значений через пробел/запятую — подходит совпавший с любым.
  // Телефон в базе хранится цифрами, поэтому для запроса с цифрами ищем ещё и по ним:
  // иначе вставленный '+7 701 234 56 78' не нашёл бы ничего.
  const qs=(inbFilter.q||'').trim();
  // длинный список значений ищет отдельная функция базы (inbBulkSearch в js/37-cpa.js): в адрес он не помещается
  if(qs&&!(typeof inbBulkTermsOf==='function'&&inbBulkTermsOf(qs))){
    let terms=qs.split(/[\s,;]+/).filter(Boolean).map(inbEsc).filter(Boolean);
    // (12.12.2026) Кусок короче трёх знаков («+7», «ул», «д») индекс поиска взять не может — из-за него
    // база перебирала все заказы (до 8 секунд и обрыв по времени). Если в строке есть куски длиннее,
    // короткие не ищем: «+7 701 234 56 78» по-прежнему находится по цифрам номера целиком (ниже).
    {const long=terms.filter(t=>t.length>=3);if(long.length)terms=long;}
    const parts=[];
    for(const t of terms){
      parts.push(`code.ilike.%${t}%`,`external_id.ilike.%${t}%`,`client.ilike.%${t}%`,`phone.ilike.%${t}%`,`kz_code.ilike.%${t}%`,`partner_ext_id.ilike.%${t}%`);
      const digits=t.replace(/\D/g,'');
      if(digits.length>=4)parts.push(`phone.ilike.%${digits}%`);
    }
    // Отдельно — цифры ВСЕЙ строки целиком. Иначе вставленный '+7 701 234 56 78'
    // распадается на куски по пробелам и по телефону не находится. Раньше это
    // спасалось тем, что поиск шёл ещё и по отформатированному телефону.
    const allDigits=qs.replace(/\D/g,'');
    if(allDigits.length>=6){
      const tail=allDigits.slice(-10);      // в базе телефон хранится без кода страны
      parts.push(`phone.ilike.%${tail}%`);
    }
    if(parts.length)q=q.or(parts.join(','));
  }
  return q;
}

// Фильтр изменился. Если его умеет посчитать база — перезапрашиваем первую страницу
// и счётчики (несколько килобайт). Если нет (партнёр, склад, звонки) — грузим всё
// целиком, как раньше: лучше подождать, чем показать неполный список.
let _inbRedrawSeq=0,_inbQTimer=null;      // перерисовка по фильтрам: номер последней и таймер поиска
async function inboundApplyFilterChange(){
  inbDkEnforce();
  const gen=++_inbLoadGen;     // прежние загрузки с этого момента устарели
  inbPage=1;
  inbSelectAll=false;
  /* 09.12.2026: смена фильтра снимает отметки. Иначе отмеченные заказы прежнего отбора (город Костанай)
     уходили в реестр и массовые действия вместе с новым (Кокшетау), хотя на экране их уже не было. */
  inbSelected.clear();
  inbStateSave();              // фильтры переживают обновление страницы
  // ПОИСК ПО СПИСКУ (больше пятнадцати значений в строке поиска): заказы находит база и
  // кладёт в память; остальные фильтры дальше отбирают уже среди найденного
  const bulk=typeof inbBulkTermsOf==='function'?inbBulkTermsOf(inbFilter.q):null;
  if(bulk){await inbBulkSearch(bulk);return;}
  // вышли из поиска по списку: в памяти лежит найденное, а не «вся история» — читаем заново
  if(typeof inbBulkOn==='function'&&inbBulkOn()){inbBulkLeave();_inboundPageCache.clear();}
  if(S.inbound_full_loaded)return;          // всё уже в памяти — отберём локально
  if(inboundNeedsFullLoad()){
    toast('Загружаем весь список для фильтра…');
    try{await loadInbound({full:true});}catch(e){}
    return;
  }
  _inboundPageCache.clear();                // страницы считались по прежним условиям
  try{
    const [,pg]=await Promise.all([loadInboundCounts(gen),loadInboundPage(1)]);
    if(gen!==_inbLoadGen)return;            // пока грузили, фильтр сменили ещё раз — этот ответ уже не нужен
    S.inbound_orders=pg.orders;S.inbound_items=pg.items;
  }catch(e){console.error('inboundApplyFilterChange',e);}
}
/* ФИЛЬТР «СТАТУС ЗАКАЗА СРА к/с» — НЕСКОЛЬКО СТАТУСОВ И ВСЕ ДАТЫ (просьба владельца 04.12.2026).
   В inbFilter.orderStatus лежат id выбранных статусов через запятую (по одному на название; пустая
   строка — фильтра нет, поэтому прежние проверки «выбран ли статус» и сброс работают как раньше).
   Выбран хотя бы один — заказы показываются ЗА ВСЕ ДАТЫ добавления (inboundQueryDateBounds):
   спрашивают «что сейчас в этом статусе», а не «что добавили сегодня». Даты, заданные руками, главнее. */
function inbOrderStatusPicked(){if(!INB_ORDER_STATUS_ON)return [];return String(inbFilter.orderStatus||'').split(',').map(x=>x.trim()).filter(Boolean);}
// все id статусов с выбранными названиями: у курьерского и почтового набора названия повторяются
function inbOrderStatusIds(){const out=new Set();inbOrderStatusPicked().forEach(id=>orderStatusFilterIds(id,false,'',{spa:true}).forEach(x=>out.add(x)));return [...out];}
// СТАТУСЫ KET в фильтрах («Статус отправки» — inbFilter.status, «Статус посылки» — inbFilter.statusKz):
// коды KET через запятую, как и у статуса заказа; выбран хотя бы один — заказы за все даты
function inbKetPicked(k){return String(inbFilter[k]||'').split(',').map(x=>x.trim()).filter(Boolean);}
// ВНЕШНИЙ ID ПАРТНЁРА в фильтре (inbFilter.partnerExt): значения через пробел, запятую или с новой
// строки, точное совпадение, заказы за все даты — ID ищут, не зная, когда пришёл заказ
function inbPartnerExtList(){return [...new Set(String(inbFilter.partnerExt||'').split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean))].slice(0,500);}
// КУРЬЕРЫ в фильтре (inbFilter.courierNo): номера через запятую, «-» — курьер не назначен; можно несколько (05.12.2026)
function inbCourierNoPicked(){return [...new Set(String(inbFilter.courierNo||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=>inbCourierNoIsEmptyMark(x)?'-':inbCourierKey(x)))];}
// «НА ДОСТАВКЕ СЕГОДНЯ» (просьба владельца 05.12.2026) — галочка ставит набор фильтров: курьерские,
// статус отправки «Отправлен» (код 0), статус посылки «На доставку» (код 2), дата доставки — сегодня.
// Галочка горит, пока стоят ровно эти фильтры; сняли — четыре фильтра снимаются.
const INB_OT_SEND='0',INB_OT_KZ='2';
function inbOnDeliveryToday(){const t=localToday();return inbFilter.delivery==='courier'&&String(inbFilter.status||'')===INB_OT_SEND&&String(inbFilter.statusKz||'')===INB_OT_KZ&&inbFilter.delFrom===t&&inbFilter.delTo===t;}
function inbCourierNoAllDates(){return inbCourierNoPicked().some(x=>x!=='-');}
function inboundQueryDateBounds(){
  if(inbFilter.dateFrom||inbFilter.dateTo){
    const gte=inbFilter.dateFrom?new Date(inbFilter.dateFrom+'T00:00:00').toISOString():null;
    const lt=inbFilter.dateTo?(()=>{const d=new Date(inbFilter.dateTo+'T00:00:00');d.setDate(d.getDate()+1);return d.toISOString();})():null;
    return {gte,lt};
  }
  // выбрана дата ДОСТАВКИ, а дата добавления не задана — ищем по всем заказам: иначе
  // «доставка завтра» показывала бы только то, что добавили сегодня
  if(inbFilter.delFrom||inbFilter.delTo||inbFilter.payFrom||inbFilter.payTo)return {gte:null,lt:null};
  // назван номер курьера — показываем все его заказы, а не только добавленные сегодня
  if(inbCourierNoAllDates())return {gte:null,lt:null};
  if(inbPartnerExtList().length)return {gte:null,lt:null};
  // поиск — по всем датам
  if(inbSearchAllDates())return {gte:null,lt:null};
  // выбран статус заказа — показываем все заказы в этом статусе, а не только добавленные сегодня
  if(inbOrderStatusPicked().length)return {gte:null,lt:null};
  // то же для статусов KET («Статус отправки», «Статус посылки»): в панели KET такой отбор идёт по всем заказам
  if(inbKetPicked('status').length||inbKetPicked('statusKz').length)return {gte:null,lt:null};
  if(_inbAddAny)return {gte:null,lt:null};
  if(_inboundTodayOnly)return {gte:inboundYdayStartISO(),lt:inboundTomorrowStartISO()};   // по умолчанию — вчера и сегодня
  if(!_inboundFullHistory)return {gte:inbMonthStartISO(),lt:null};   // по умолчанию — последние 30 дней
  return {gte:null,lt:null};
}
let _inboundCounts={total:0,courier:0,mail:0,unmatched:0}; // точные счётчики с сервера (для карточек статистики и пагинации в быстром режиме)
let _inboundPageCache=new Map(); // page → {orders,items}, чтобы не перезапрашивать уже открытую страницу
async function loadInboundCounts(gen){
  if(inbFilter.kps&&typeof kpsAllLoad==='function')await kpsAllLoad('cpa');
  // счётчики считаем по тем же условиям, что и сам список — иначе «Всего» не сойдётся
  const build=()=>inboundApplyServerFilters(sb.from('inbound_orders').select(inbSel('id'),{count:'exact',head:true}));
  try{
    const lock=inbDkLock();
    if(lock){   // открыт один тип доставки: весь отбор и есть этот тип, двух лишних запросов не делаем
      const tot=await build();
      if(gen!=null&&gen!==_inbLoadGen)return;
      const n=tot.count||0;
      _inboundCounts={total:n,courier:lock==='courier'?n:0,mail:lock==='mail'?n:0};
      return;
    }
    const [tot,cou,mai]=await Promise.all([build(),inbDeliveryQ(build(),'courier'),inbDeliveryQ(build(),'mail')]);
    if(gen!=null&&gen!==_inbLoadGen)return;      // ответ устаревшего запроса
    _inboundCounts={total:tot.count||0,courier:cou.count||0,mail:mai.count||0};
  }catch(e){console.error('loadInboundCounts',e);}
}
// отдельный лёгкий счётчик «всего в системе за всё время», не завязан на текущий режим/фильтр —
// запускается один раз при открытии модуля, показывается в уголке для общей картины
let _inboundAllTimeTotal=null;
async function loadInboundAllTimeTotal(){
  try{
    const {count}=await sb.from('inbound_orders').select('id',{count:'exact',head:true});
    _inboundAllTimeTotal=count||0;
  }catch(e){console.error('loadInboundAllTimeTotal',e);}
}
// быстрая загрузка ОДНОЙ страницы прямо с сервера (без выкачивания всей таблицы) — то, что открывает
// модуль почти мгновенно, даже когда заказов уже многие тысячи. Теперь используется и когда
// активен ТОЛЬКО фильтр по дате — не нужно из-за него выкачивать всю историю целиком.
async function loadInboundPage(page){
  if(_inboundPageCache.has(page))return _inboundPageCache.get(page);
  if(inbFilter.kps&&typeof kpsAllLoad==='function')await kpsAllLoad('cpa');
  const gen=_inbLoadGen;
  const from=(page-1)*inbPerPage,to=from+inbPerPage-1;
  try{
    // База отдаёт не больше 1000 строк за запрос: страницу в 2000 заказов берём кусками по тысяче,
    // иначе вторая тысяча молча не приходила, а следующая страница начиналась с 2001-го заказа.
    // Второй ключ сортировки (id) — чтобы строки с одним временем не терялись на стыке кусков.
    const CH=1000,parts=[];
    for(let a=from;a<=to;a+=CH)parts.push([a,Math.min(a+CH-1,to)]);
    const res=await Promise.all(parts.map(([a,b])=>inboundApplyServerFilters(   // даты, статусы, поиск — считает база
      inbOrderQ(sb.from('inbound_orders').select(inbSelSorted('*'))).range(a,b))));
    let orders=[];
    for(const r of res){if(r.error)throw r.error;orders=orders.concat(r.data||[]);}
    // вложенные позиции нужны были только для отбора по партнёру, статус курьера — для порядка: в строке заказа им не место
    orders.forEach(o=>{delete o.inbound_order_items;delete o.cst;delete o.cur;delete o.chk;delete o.ctl;delete o.dst;});
    const ids=orders.map(o=>o.id);
    // состав — пачками по 200 заказов: длинный список id не помещается в адрес запроса
    let items=[];
    const packs=[];
    for(let i=0;i<ids.length;i+=200)packs.push(ids.slice(i,i+200));
    for(let i=0;i<packs.length;i+=6){
      const rs=await Promise.all(packs.slice(i,i+6).map(p=>sb.from('inbound_order_items').select('*').in('inbound_order_id',p)));
      rs.forEach(r=>{if(!r.error)items=items.concat(r.data||[]);});
    }
    const pg={orders:orders||[],items};
    if(gen===_inbLoadGen)_inboundPageCache.set(page,pg);   // страницу, посчитанную по прежним фильтрам, не запоминаем
    return pg;
  }catch(e){console.error('loadInboundPage',e);
    // запрос оборвался (например, не уложился во время) — пустой список без объяснения выглядел бы как «заказов нет»
    if(gen===_inbLoadGen&&typeof toast==='function')toast('Не удалось загрузить заказы: '+(/timeout|57014/i.test(String(e&&(e.code||'')+' '+(e&&e.message||'')))?'запрос не уложился во время — сузьте поиск или фильтры':(typeof dbErrText==='function'?dbErrText(e):String(e&&e.message||e))),7000);
    return {orders:[],items:[]};}
}
// переход на страницу — если весь список ещё не загружен целиком и фильтров нет, подгружаем ровно
// нужную страницу с сервера; если уже есть полный набор (или включён поиск/фильтр) — просто нарезаем locally
async function gotoInboundPage(page){
  inbPage=Math.max(1,page);
  // Страница берётся с сервера всегда, когда грид в быстром режиме. Раньше — только без фильтров
  // или с одним фильтром дат: при фильтре по статусу вторая страница показывала те же строки.
  if(!S.inbound_full_loaded&&!inboundNeedsFullLoad()&&!(typeof inbBulkOn==='function'&&inbBulkOn())){
    const pg=await loadInboundPage(inbPage);
    S.inbound_orders=pg.orders;S.inbound_items=pg.items;
    // привязка тут больше не запускается — она либо уже произошла при сохранении товара
    // (см. matchInboundItemsForCodes), либо подхватится фоновой подстраховкой полной загрузки
  }
  drawInboundOrders();
  const t=$('inboundTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
}
async function loadInbound(opts){
  opts=opts||{};
  const full=opts.full!=null?opts.full:_inboundFullHistory;
  _inboundFullHistory=full;
  const gen=_inbLoadGen;
  try{
    const gteOpt=full?{}:{gte:{col:'created_at',val:inboundSinceISO()}};
    const [orders,partners]=await Promise.all([
      dbList('inbound_orders',Object.assign({order:'created_at',asc:false},gteOpt)),
      dbList('inbound_partners',{order:'partner_name'}).catch(()=>[]),
    ]);
    S.inbound_partners=partners||[];
    // позиции состава тянем ПО ID уже отфильтрованных заказов, а не по собственной дате — у самих
    // позиций нет поля created_at, и раньше сюда ошибочно применялся тот же date-фильтр, что и для
    // заказов — запрос падал и тихо возвращал пусто (отсюда «Непривязанные коды» показывали пустоту)
    const ids=(orders||[]).map(o=>o.id);
    let items=[];
    if(ids.length){
      const CHUNK=500;      // пачками — чтобы не упереться в лимит размера IN-списка на больших объёмах
      const PARALLEL=6;     // ...но сами пачки шлём по 6 одновременно: браузер держит ~6 соединений
      // Раньше здесь был последовательный цикл с await внутри: на 36 тысячах заказов это
      // 73 запроса строго один за другим, то есть десятки секунд ожидания на ровном месте.
      const chunks=[];
      for(let i=0;i<ids.length;i+=CHUNK)chunks.push(ids.slice(i,i+CHUNK));
      for(let i=0;i<chunks.length;i+=PARALLEL){
        const batch=chunks.slice(i,i+PARALLEL);
        const results=await Promise.all(batch.map(chunkIds=>
          sb.from('inbound_order_items').select('*').in('inbound_order_id',chunkIds)
        ));
        for(const {data,error} of results){
          if(error){console.error('loadInbound items chunk',error);continue;}
          if(data)items=items.concat(data);
        }
      }
    }
    // пока качали, нажали «Сброс» или сменили фильтр — эта загрузка уже не нужна, память не трогаем
    if(gen!==_inbLoadGen)return false;
    S.inbound_orders=orders||[];
    S.inbound_items=items;
    S.inbound_full_loaded=true;
    _inboundPageCache.clear();
    // автопривязка товаров может быть ДОЛГОЙ, если накопилось много позиций (сотни/тысячи —
    // каждая требует отдельного запроса на сохранение). При простом открытии вкладки это не должно
    // блокировать сам заход в модуль — запускаем в фоне, не дожидаясь. Дожидаемся только там, где
    // результат реально нужен сразу (после импорта/привязки товара, в «Непривязанных кодах»).
    if(opts.skipMatch){autoMatchInboundItems().catch(e=>console.error('autoMatch bg',e));}
    else{await autoMatchInboundItems();}
    return true;
  }catch(e){
    if(gen!==_inbLoadGen)return false;
    S.inbound_orders=[];S.inbound_items=[];S.inbound_partners=[];S.inbound_full_loaded=false;
    return false;
  }
}
// «звонковый» статус (statuses) — новое измерение, которого раньше не было в вебхуке KET.
// Ожидаем, что придёт под каким-то полем в inbound_orders — уточнить у бэкенда точное имя поля,
// когда его реально начнут присылать (см. пометку внизу файла/чат).
const KET_CALL_STATUS={
  '0':'Новая','1':'Подтверждён','2':'Отменён','3':'Перезвонить','4':'Недозвон','5':'Брак',
  '6':'Уже получил заказ','7':'Чёрный список','8':'Заказано у конкурентов',
  '10':'Недозвон (ночь)','11':'Предварительно подтверждён',
};
const KET_SEND_STATUS={
  '0':'Отправлен','4':'Отказ','5':'Оплачен','6':'На отправку','7':'Отклонено',
  '8':'Архив АБЦ','9':'Оплачена ТС (отказ)','10':'Полная предоплата','11':'Частичная предоплата',
};
const KET_STATUS_KZ={
  '0':'Обработка','1':'Отложенная доставка','2':'На доставку','4':'Упакован на почте','5':'Заберёт',
  '6':'Упакован','7':'Хранение','8':'Упакован принят','9':'Обратная доставка отправлена','10':'Груз вручён',
  '11':'Груз в дороге','13':'Получен','14':'Нет товара','15':'Располовинен','16':'Проверен','17':'Свежий',
  '18':'Автоответчик','19':'Перезвонить','20':'Сделать замену','21':'Возврат денег','22':'На контроль',
  '23':'Упакован добавочный','24':'Частичный возврат','25':'Оплачена транспортировка','26':'Нет товара (свежий)',
  '27':'Возврат на складе','28':'Дожим партнёрами','29':'Вручить подарок','30':'Получит почтой',
  '40':'В работе у робота','41':'Отправить на Тастамат','42':'Передан в Тастамат','43':'Забронирован в Тастамат',
  '44':'Вложена в Тастамат','45':'Выкуп из Тастамата','46':'Невыкуп из Тастамата','47':'Не вложена (Тастамат)',
  '48':'Ожидает счёт',
};
// статус почтового возврата — новое поле, ещё нет в базе. Ожидаем 2 значения от бэкенда/KET
// (см. пометку про SQL/уточнение поля ниже, тот же принцип, что и с call_status/calls_total).
const KET_RETURN_STATUS={'0':'Принятие на почте','1':'Возврат по системе'};
function ketReturnLabel(s){return s==null||s===''?'—':(KET_RETURN_STATUS[String(s)]||String(s));}
function ketCallLabel(s){return s==null||s===''?'—':(KET_CALL_STATUS[String(s)]||('код '+s));}
/* СТАТУСЫ KET, УДАЛЁННЫЕ У НАС (просьба владельца 05.12.2026: «дай возможность удалять статусы у нас»).
   Полный список статусов задаёт KET — он в словарях выше. Удалить статус «у нас» значит убрать его из наших
   СПИСКОВ: фильтры «Статус отправки» / «Статус посылки», выбор в ячейке грида, сценарии обзвона, «Итог звонка».
   Таблица ket_status_hidden (вид send|kz + код). Название статуса при этом остаётся известным: заказ, у которого
   он стоит (или которому его пришлёт KET), показывает его как раньше. Вернуть — в «Настройках», внизу списка.
   Списки для выбора берите через ketDict(поле), подписи — через ketSendLabel / ketKzLabel. */
function ketHiddenSet(field){const h=S.ketHidden||{};return (field==='send_status'?h.send:h.kz)||new Set();}
function ketDict(field,keep){
  const d=field==='send_status'?KET_SEND_STATUS:KET_STATUS_KZ,h=ketHiddenSet(field),out={};
  Object.keys(d).forEach(c=>{if(!h.has(c)||(keep!=null&&String(keep)===c))out[c]=d[c];});
  return out;
}
let _ketHiddenAt=0,_ketHiddenBusy=null;
async function ketHiddenLoad(force){
  if(!force&&S.ketHidden&&Date.now()-_ketHiddenAt<300000)return S.ketHidden;
  if(_ketHiddenBusy)return _ketHiddenBusy;
  _ketHiddenBusy=(async()=>{
    try{
      const {data,error}=await sb.from('ket_status_hidden').select('kind,code');
      if(error)throw error;
      const h={send:new Set(),kz:new Set()};
      (data||[]).forEach(r=>{(r.kind==='send'?h.send:h.kz).add(String(r.code));});
      S.ketHidden=h;_ketHiddenAt=Date.now();
    }catch(e){if(!S.ketHidden)S.ketHidden={send:new Set(),kz:new Set()};}   // таблицы нет или сеть — списки полные, как раньше
    _ketHiddenBusy=null;return S.ketHidden;
  })();
  return _ketHiddenBusy;
}
function ketSendLabel(s){return s==null||s===''?'—':(KET_SEND_STATUS[String(s)]||('код '+s));}
function ketKzLabel(s){return s==null||s===''?'—':(KET_STATUS_KZ[String(s)]||('код '+s));}
/* ЛОГИСТУ РАЗДЕЛ ОТКРЫВАЕТСЯ С ЕГО РАБОЧЕЙ ОЧЕРЕДЬЮ (просьба владельца 05.12.2026: «сделай так же для логистов в СРА»).
   В панели KET раздел «Доставка» у логиста при открытии показывает отправленные курьерские заказы в «Обработке»
   (handlers/get_menu_delivery.php на их сервере). У нас то же ставится ФИЛЬТРАМИ ПО УМОЛЧАНИЮ при первом открытии
   раздела: «Статус отправки» = «Отправлен», «Статус посылки» = «Обработка», тип доставки — курьерская.
   Это умолчание, а не ограничение: фильтры видны на экране и снимаются, «× Сбросить» показывает все заказы;
   после обновления страницы умолчание ставится снова. Логист — роль, название которой начинается с
   «Оператор логистики» или «Администратор логистики» (переименуют роль — умолчание пропадёт). Статуса «Рекавери обработка» в нашем словаре нет. */
let _inbRoleDefDone=false;
function inbIsLogist(){
  if(isAdmin())return false;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  // только оператор логистики. Администратору логистики умолчание убрано 07.12.2026 (просьба владельца):
  // ему раздел открывается без фильтров — либо с теми, что он сам оставил (inbStateRestore).
  return !!r&&/^оператор\s+логистики/i.test(String(r.name||'').trim());
}
/* ФИЛЬТРЫ FULLFILMENT ПЕРЕЖИВАЮТ ОБНОВЛЕНИЕ СТРАНИЦЫ (просьба владельца 07.12.2026: «обновляют — и всё слетает»).
   Выставленные фильтры, поиск, отбор в заголовках колонок и размер страницы запоминаются в браузере
   ОТДЕЛЬНО НА КАЖДОГО СОТРУДНИКА (localStorage, ключ с id сотрудника) и возвращаются при первом открытии
   раздела после загрузки страницы. В базу не пишутся: это состояние экрана, а не настройка (userPref — для
   порядка и ширины колонок). Правила:
   · живут INB_STATE_TTL_MS (12 часов — рабочая смена); старше — раздел открывается как обычно
     (логисту — с его рабочей очередью, inbRoleDefaults);
   · наступил другой день — даты (добавлен, доставка, оплата) не возвращаются: «сегодня» вчерашнего дня
     показало бы вчерашние заказы; остальные фильтры остаются;
   · поиск по списку (больше 15 значений) и отбор по колонке, которому нужна полная загрузка истории,
     не возвращаются: первое же открытие раздела качало бы всю историю;
   · «× Сбросить» запоминается тоже — после него обновление страницы фильтры не возвращает;
   · фильтр, скрытый сотруднику в его карточке («Что видит»), не возвращается (inbHiddenClear).
   Сохраняется при каждой смене фильтра (inboundApplyFilterChange) и при уходе со страницы (pagehide) —
   но только после того, как раздел в этой загрузке страницы открывали: иначе пустое состояние затёрло бы
   сохранённое. */
const INB_STATE_TTL_MS=12*3600*1000;
const INB_STATE_ARR=['cities','admins','ketTypes','xcontrol','xcheck','postStatus','postIps','districts'];
const INB_STATE_STR=['q','partner','delivery','status','callStatus','statusKz','orderStatus','orderStatusPost','dateFrom','dateTo','delFrom','delTo','payFrom','payTo','courierStatus','courierNo','partnerExt','kps'];
const INB_STATE_DATES=['dateFrom','dateTo','delFrom','delTo','payFrom','payTo'];
let _inbStateReady=false;
function inbStateKey(){return S.me&&S.me.id?'inbFilters:'+S.me.id:'';}
function inbStateSave(){
  if(!_inbStateReady)return;
  if(typeof isAdmin==='function'&&isAdmin())return;   // администратору фильтры не запоминаются
  const k=inbStateKey();if(!k)return;
  try{
    const f={};
    INB_STATE_STR.forEach(x=>{f[x]=String(inbFilter[x]==null?'':inbFilter[x]);});
    INB_STATE_ARR.forEach(x=>{f[x]=Array.isArray(inbFilter[x])?inbFilter[x].map(String):[];});
    if(f.q.length>200||(typeof inbBulkTermsOf==='function'&&inbBulkTermsOf(f.q)))f.q='';
    const col={};Object.keys(inbColFilters||{}).forEach(c=>{const v=inbColFilters[c];if(typeof v==='string'&&v.trim())col[c]=v;});
    localStorage.setItem(k,JSON.stringify({at:Date.now(),day:localToday(),f,col,pp:inbPerPage,any:!!_inbAddAny,sort:inbSortOn()?{key:inbSort.key,dir:inbSort.dir}:null}));
  }catch(e){}
}
function inbStateRestore(){
  if(_inbStateReady)return false;
  _inbStateReady=true;
  const k=inbStateKey();if(!k)return false;
  let st=null;
  try{st=JSON.parse(localStorage.getItem(k)||'null');}catch(e){st=null;}
  if(!st||typeof st!=='object'||!st.f||typeof st.f!=='object')return false;
  const age=Date.now()-Number(st.at||0);
  if(!(age>=0&&age<INB_STATE_TTL_MS)){try{localStorage.removeItem(k);}catch(e){}return false;}
  INB_STATE_STR.forEach(x=>{if(typeof st.f[x]==='string')inbFilter[x]=st.f[x];});
  INB_STATE_ARR.forEach(x=>{if(Array.isArray(st.f[x]))inbFilter[x]=st.f[x].filter(v=>typeof v==='string');});
  if(st.day!==localToday())INB_STATE_DATES.forEach(x=>{inbFilter[x]='';});
  if(st.sort&&typeof st.sort==='object'&&INB_SORT[st.sort.key])inbSort={key:st.sort.key,dir:st.sort.dir===-1?-1:1};
  if(typeof inbBulkTermsOf==='function'&&inbBulkTermsOf(inbFilter.q))inbFilter.q='';
  _inboundTodayOnly=false;
  _inbAddAny=st.any===true&&!(inbFilter.dateFrom||inbFilter.dateTo);   // «Любая дата» — только если её выбрали сами; иначе последние 30 дней
  // отбор в заголовках колонок: только существующие колонки и только то, что считает база
  const cols=new Set(INB_COLUMNS.map(c=>c.key)),all={};
  if(st.col&&typeof st.col==='object')Object.keys(st.col).forEach(c=>{if(cols.has(c)&&typeof st.col[c]==='string'&&st.col[c].trim())all[c]=st.col[c];});
  const ok={};
  Object.keys(all).forEach(c=>{inbColFilters={[c]:all[c]};let heavy=true;try{heavy=inboundNeedsFullLoad();}catch(e){}if(!heavy)ok[c]=all[c];});
  inbColFilters=ok;
  if(typeof ORDERS_PAGE_SIZES!=='undefined'&&ORDERS_PAGE_SIZES.includes(st.pp))inbPerPage=st.pp;
  if(typeof inbHiddenClear==='function')inbHiddenClear();
  inbPage=1;
  _inbRoleDefDone=true;      // умолчание логиста поверх возвращённых фильтров не ставится
  return true;
}
window.addEventListener('pagehide',()=>{try{inbStateSave();}catch(e){}});
// Администратор: каждый вход в Fullfilment — все фильтры сняты, «Добавлен: сегодня»; фильтры не запоминаются
function inbAdminDefaults(){
  if(typeof isAdmin!=='function'||!isAdmin())return;
  const t=localToday();
  inbFilter={q:'',partner:'',delivery:'',status:'',callStatus:'',statusKz:'',orderStatus:'',orderStatusPost:'',dateFrom:t,dateTo:t,delFrom:'',delTo:'',payFrom:'',payTo:'',courierStatus:'',courierNo:'',partnerExt:'',kps:''};
  INB_STATE_ARR.forEach(x=>{inbFilter[x]=[];});
  inbSort={key:'',dir:1};
  inbColFilters={};inbPage=1;inbSelectAll=false;
  if(typeof inbSelected!=='undefined')inbSelected.clear();
  if(typeof inbBulkLeave==='function')inbBulkLeave();
  _inbStateReady=true;_inbRoleDefDone=true;
  ++_inbLoadGen;
  _inboundTodayOnly=false;_inbAddAny=false;_inboundFullHistory=false;S.inbound_full_loaded=false;_inboundPageCache.clear();
  S.inbound_orders=null;S.inbound_items=null;   // перечитать страницу с новыми фильтрами
}
function inbRoleDefaults(){
  if(_inbRoleDefDone)return;_inbRoleDefDone=true;
  if(!inbIsLogist())return;
  inbFilter.status='0';        // «Статус отправки»: Отправлен
  inbFilter.statusKz='0';      // «Статус посылки»: Обработка
  inbFilter.delivery='courier';
  if(typeof inbHiddenClear==='function')inbHiddenClear();   // фильтр, скрытый этому сотруднику, не должен отбирать молча
}
let _inbFirstLoad=null;   // идущая первая загрузка раздела
async function renderInboundOrders(){
  if(!isAdmin()&&!canMod('ket_orders')){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  if(!inbStateRestore())inbRoleDefaults();   // фильтры сотрудника после обновления страницы — как он их оставил
  // открытие модуля: по умолчанию показываем только СЕГОДНЯШНИЕ заказы — тянуть больше смысла нет
  // (это и было основной нагрузкой). Более широкий набор подгружается только когда реально нужен —
  // при поиске/фильтре (см. redraw() ниже) или по явному нажатию «Все даты».
  if(!S.inbound_orders){
    /* ПЕРВАЯ ЗАГРУЗКА — ОДНА (12.12.2026). При входе раздел рисуют дважды подряд (сама отрисовка и повтор после
       обновления счётчиков), и оба вызова, не найдя заказов в памяти, качали страницу и состав заново, а потом
       каждый рисовал список. На странице в 500 заказов это два скачивания по мегабайту и четыре перерисовки —
       на слабом ноутбуке страница в это время не отвечала на нажатия. Второй вызов теперь ждёт первый. */
    $('main').innerHTML=`<div class="page-head">${typeof ordersViewSwitch==='function'?ordersViewSwitch(false):''}<div><h1>Fullfilment</h1><p>Входящие заказы, полученные от KET и партнёров</p></div></div><div class="panel"><div class="empty"><div class="big">Загрузка…</div></div></div>`;
    document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
    if(_inbFirstLoad)return _inbFirstLoad;
    _inbFirstLoad=(async()=>{
    try{
      if(!S.inbound_partners)S.inbound_partners=await dbList('inbound_partners',{order:'partner_name'}).catch(()=>[]);
      await loadInboundCounts();
      const pg=await loadInboundPage(1);
      S.inbound_orders=pg.orders;S.inbound_items=pg.items;
      // раньше здесь всегда гонялась полная привязка — теперь основная привязка происходит
      // точечно при сохранении товара (см. matchInboundItemsForCodes), а тут уже не нужна на
      // каждый заход
    }catch(e){S.inbound_orders=[];S.inbound_items=[];}
    })();
    try{await _inbFirstLoad;}finally{_inbFirstLoad=null;}
    // пока грузили, человек мог уйти в другой раздел — чужой экран списком не затираем
    if(S.tab==='ket_orders')drawInboundOrders();
    // «всего в системе за всё время» больше нигде не показывается — отдельный счётчик и перерисовка ради него убраны
    return;
  }
  drawInboundOrders();
}
function inboundItemsFor(orderId){
  // используем общий справочник «позиции по заказу», если он уже построен для текущей отрисовки —
  // иначе (редкие разовые вызовы, например открытие карточки одного заказа) строим на лету
  // заказ, открытый мимо списка (звонок, поиск), в готовом справочнике отсутствует — тогда ищем напрямую
  if(_inboundLookups&&_inboundLookups.itemsByOrder.has(orderId))return _inboundLookups.itemsByOrder.get(orderId)||[];
  return (S.inbound_items||[]).filter(it=>it.inbound_order_id===orderId);
}
function inboundPartnerName(id){return ((S.inbound_partners||[]).find(p=>p.id===id)||{}).partner_name||'—';}
// быстрые справочники для определения партнёра заказа — строятся ОДИН РАЗ перед показом/фильтрацией
// таблицы, а не заново перебором всех позиций/товаров под КАЖДУЮ строку (раньше именно это и было
// причиной тормозов: на каждую строку — полный перебор тысяч позиций и тысяч товаров)
let _inboundLookups=null;
function refreshInboundLookups(){
  const itemsByOrder=new Map();
  (S.inbound_items||[]).forEach(it=>{
    let arr=itemsByOrder.get(it.inbound_order_id);
    if(!arr){arr=[];itemsByOrder.set(it.inbound_order_id,arr);}
    arr.push(it);
  });
  const productById=new Map();
  (S.products||[]).forEach(p=>productById.set(p.id,p));
  _inboundLookups={itemsByOrder,productById};
}
// магазин (партнёр склада), которому принадлежит заказ КЕТ — определяем через привязанные товары
// (в самом заказе от KET магазин не передаётся, только состав по кодам ket_sku)
function inboundOrderShopIds(o){
  const ids=new Set();
  const productById=_inboundLookups?_inboundLookups.productById:null;
  inboundItemsFor(o.id).forEach(it=>{
    if(!it.matched||!it.product_id)return;
    const p=productById?productById.get(it.product_id):(S.products||[]).find(x=>x.id===it.product_id);
    if(p&&p.partner_id)ids.add(p.partner_id);
  });
  return [...ids];
}
function inboundOrderShopLabel(o){
  const ids=inboundOrderShopIds(o);
  if(!ids.length)return inboundItemsFor(o.id).length?'ещё не привязан':'—';
  return ids.map(whPartnerName).join(', ');
}
// тип доставки входящего заказа KET: явного поля нет, определяем по признаку —
// если указан почтовый индекс, считаем почтовой доставкой, иначе курьерской
/* ТИП ДОСТАВКИ ЗАКАЗА CPA. Раньше — только по индексу (есть индекс — почтовая). С 02.12.2026
   тип можно выбрать в карточке (inbound_orders.delivery_kind, db/95): отправитель присылает
   индекс и курьерским заказам, и они считались почтовыми. Пусто — по-прежнему по индексу. */
// ТИП ДОСТАВКИ CPA (04.12.2026): выбранный в карточке → тип из KET (ket_delivery: «Почта» или курьерский город KET) → есть трек — почта,
// иначе курьерская. Индекс больше не решает: KET ставит его и курьерским. В базе то же правило — inb_delivery_of(),
// колонка delivery_eff (генерируемая); по ней и идут запросы.
// KET присылает курьерским заказам индекс «0» — на экране и в файлах это пусто (14.12.2026); в базе значение как есть
function inbIdx(o){const v=String((o&&o.index)||'').trim();return /^0*$/.test(v)?'':v;}
function inbAutoType(o){const k=String((o&&o.ket_delivery)||'').trim();if(k&&k!=='0')return (k==='32'||/^(почт|pocht)/i.test(k))?'mail':'courier';return String((o&&o.kz_code)||'').trim()?'mail':'courier';}
function inboundDeliveryType(o){const k=o&&o.delivery_kind;if(k==='mail'||k==='courier')return k;return inbAutoType(o);}
// то же правило для запроса к базе
function inbDeliveryQ(q,type){
  return q.eq('delivery_eff',type==='mail'?'mail':'courier');
}
function inboundDeliveryLabel(o){return inboundDeliveryType(o)==='mail'?'Почтовая':'Курьерская';}
let inbFilter={q:'',partner:'',delivery:'',status:'',callStatus:'',statusKz:'',orderStatus:'',orderStatusPost:'',dateFrom:'',dateTo:'',delFrom:'',delTo:'',payFrom:'',payTo:'',courierStatus:'',courierNo:'',partnerExt:'',kps:'',cities:[],admins:[]};
let inbPage=1;      // текущая страница пагинации заказов КЕТ
let inbPerPage=50;  // заказов КЕТ на страницу
const inbSelected=new Set(); // id выбранных заказов КЕТ (для массовых действий, живёт между страницами)
let inbSelectAll=false;      // отмечены ли «все на всех страницах»
function filteredInbound(){
  inbDkEnforce();
  refreshInboundLookups();
  const q=inbFilter.q.toLowerCase().trim();
  const vpSt=viewPrefs('cpa').st;      // статусы, открытые сотруднику (карточка сотрудника)
  return (S.inbound_orders||[]).filter(o=>{
    if(vpSt&&!vpSt.has(o.order_status_id||'none'))return false;
    if(inbFilter.partner){const pk=inbPartnerPicked(),sh=inboundOrderShopIds(o);if(!pk.some(x=>sh.includes(x)))return false;}
    if(inbFilter.delivery&&inboundDeliveryType(o)!==inbFilter.delivery)return false;
    if(inbFilter.status&&!inbKetPicked('status').includes(String(o.send_status==null?'':o.send_status)))return false;
    if(inbFilter.callStatus&&String(o.call_status||'')!==inbFilter.callStatus)return false;
    if(inbFilter.statusKz&&!inbKetPicked('statusKz').includes(String(o.status_kz==null?'':o.status_kz)))return false;
    if(INB_ORDER_STATUS_ON&&inbFilter.orderStatus&&!inbOrderStatusIds().includes(o.order_status_id))return false;
    const cd=(o.created_at||'').slice(0,10);
    if(inbFilter.dateFrom&&(!cd||cd<inbFilter.dateFrom))return false;
    if(inbFilter.dateTo&&(!cd||cd>inbFilter.dateTo))return false;
    if(inbFilter.cities&&inbFilter.cities.length&&!inbFilter.cities.includes(String(o.city||'').trim().toLowerCase()))return false;
    if(inbFilter.ketTypes&&inbFilter.ketTypes.length&&!inbFilter.ketTypes.includes(String(o.ket_delivery||'').trim().toUpperCase()))return false;
    if(inbFilter.courierStatus&&!inbCourierStPicked().includes(o.courier_status_id||'-none'))return false;
    {const kp=typeof inbKpsPicked==='function'?inbKpsPicked():[];if(kp.length&&!kp.includes(kpsStatusOf('cpa',o.id)||'none'))return false;}
    for(const kind of ['check','control']){const pk=inbXPicked(kind);if(pk.length&&!pk.includes(extraStatusEff(kind,o)||'-none'))return false;}
    {const pk=inbPostPicked();if(pk.length&&!pk.includes(o.post_status||'-none'))return false;}
    {const pk=inbPostIpPicked();if(pk.length&&!pk.includes(o.post_ip_id||'-none'))return false;}
    {const pk=inbDistrictPicked();if(pk.length&&!pk.includes(o.district_id||'-none'))return false;}
    {const cp=inbCourierNoPicked();
      if(cp.length){const v=String(o.courier_no||'').trim();
        if(!(v?cp.includes(inbCourierKey(v)):cp.includes('-')))return false;}}
    {const ad=inbFilter.admins||[];if(ad.length){const v=String(o.logist_admin||'').trim();if(!(v?ad.includes(v):ad.includes('-')))return false;}}
    {const pe=inbPartnerExtList();if(pe.length&&!pe.includes(String(o.partner_ext_id||'').trim()))return false;}
    if(inbFilter.payFrom&&(!o.pay_date||String(o.pay_date).slice(0,10)<inbFilter.payFrom))return false;
    if(inbFilter.payTo&&(!o.pay_date||String(o.pay_date).slice(0,10)>inbFilter.payTo))return false;
    if(inbFilter.delFrom||inbFilter.delTo){
      const dd=typeof inbDeliveryDay==='function'?inbDeliveryDay(o):'';
      if(!carryDayHit(o,inbFilter.delFrom,inbFilter.delTo)){
        if(inbFilter.delFrom&&(!dd||dd<inbFilter.delFrom))return false;
        if(inbFilter.delTo&&(!dd||dd>inbFilter.delTo))return false;}
    }
    // фильтры по отдельным колонкам (клик на заголовок столбца)
    for(const key in inbColFilters){
      const val=(inbColFilters[key]||'').toLowerCase().trim();
      if(!val)continue;
      const col=INB_COLUMNS.find(c=>c.key===key);if(!col)continue;
      if(INB_CALLS_COLS[key]){
        const cond=inbCallsCond(val),cs=typeof inbCallsOf==='function'?inbCallsOf(o):null;
        if(cond&&cs&&!inbCallsHit(cond,key==='calls_today'?cs.today:cs.adminToday))return false;
        continue;
      }
      if(!col.text(o).toLowerCase().includes(val))return false;
    }
    // при поиске по списку в памяти лежит уже найденное базой — второй раз не отбираем
    if(q&&!(typeof inbBulkOn==='function'&&inbBulkOn())){
      // те же поля, что ищет база (inboundApplyServerFilters): иначе база находила заказ по внешнему ID партнёра или доп. номеру, а экран его тут же отбрасывал (10.12.2026)
      const hay=[o.code,o.external_id,o.client,o.phone,phoneDisplay(o.phone),String(o.phone||'').replace(/\D/g,''),o.phone2,String(o.phone2||'').replace(/\D/g,''),o.kz_code,o.partner_ext_id].join(' ').toLowerCase();
      // можно вставить сразу много ID — через пробел, запятую, точку с запятой или с новой строки;
      // подходит заказ, совпавший хотя бы с одним из вставленных значений
      const terms=q.split(/[\s,;]+/).filter(Boolean);
      const qd=q.replace(/\D/g,'');   // телефон, набранный с пробелами, — цифрами целиком
      if(!terms.some(t=>hay.includes(t))&&!(qd.length>=6&&hay.includes(qd.slice(-10))))return false;
    }
    return true;
  }).sort(inbGroupByCst()?inbCstCmp:(a,b)=>(b.created_at||'').localeCompare(a.created_at||''));
}
// таблица кодов справочника для документации (переиспользует те же константы, что и сам код —
// значит расхождений между документацией и реальными справочниками быть не может)
function ketDocsStatusTable(dict){
  return `<table class="resp-table" style="margin:8px 0"><thead><tr><th style="width:60px">Код</th><th>Значение</th></tr></thead><tbody>
    ${Object.entries(dict).map(([code,label])=>`<tr><td><code>${esc(code)}</code></td><td>${esc(label)}</td></tr>`).join('')}
  </tbody></table>`;
}
// диагностика: показать, каких именно тех.кодов не хватает среди товаров, и сколько заказов на них висит —
// вместо того чтобы просто показывать общую цифру «N заказов не привязано»
// ── НЕПРИВЯЗАННЫЕ КОДЫ ──
// Коды KET, под которыми приходит товар, но на складе такого товара нет. Пока код не
// привязан, заказ нельзя собрать: состав берётся из позиций, а они не знают, что списывать.
//
// Было: окно сначала выкачивало ВСЮ историю KET (36 тысяч заказов и 87 тысяч позиций),
// потом показывало список кодов и подпись «заведите товар в Складе». То есть минуту ждёшь,
// а потом уходишь в другой раздел и ищешь там руками.
//
// Стало: один запрос по непривязанным позициям (их тысячи, а не десятки тысяч) и действия
// прямо в строке — создать товар с этим кодом или привязать код к существующему. Привязка
// идёт через `matchInboundItemsForCodes`, то есть ПО БАЗЕ, а не по тому, что загружено
// в эту вкладку.
const UNMATCHED_PAGE=1000;
const UNMATCHED_MAX_PAGES=20;   // 20 тысяч позиций — дальше список всё равно нечитаем
async function loadUnmatchedItems(){
  const rows=[];
  for(let page=0;page<UNMATCHED_MAX_PAGES;page++){
    const from=page*UNMATCHED_PAGE;
    const {data,error}=await sb.from('inbound_order_items')
      .select('id,inbound_order_id,ket_sku,qty')
      .is('product_id',null)
      .range(from,from+UNMATCHED_PAGE-1);
    if(error){console.error('непривязанные позиции',error);return {rows,error:true};}
    rows.push(...(data||[]));
    if(!data||data.length<UNMATCHED_PAGE)return {rows,more:false};
  }
  return {rows,more:true};
}
function unmatchedGroups(items){
  const by=new Map();
  items.forEach(it=>{
    const code=(it.ket_sku||'').trim();
    const key=normKetSku(code)||'(пусто)';
    if(!by.has(key))by.set(key,{code:code||'(пусто)',orders:new Set(),qty:0});
    const g=by.get(key);
    g.orders.add(it.inbound_order_id);g.qty+=(it.qty||1);
  });
  return [...by.values()].sort((a,b)=>b.orders.size-a.orders.size||b.qty-a.qty);
}
// Позиции, у которых товар УЖЕ выбран, но отметки «привязан» нет. Сборка их считает
// непривязанными и не даёт собрать заказ, а в списке кодов их не видно: привязывать нечего,
// товар и так известен. Поэтому считаем отдельно и чиним одной кнопкой.
async function loadHalfMatched(){
  try{
    const {data,error}=await sb.from('inbound_order_items').select('id')
      .not('product_id','is',null).or('matched.is.false,matched.is.null').limit(1000);
    if(error){console.error('позиции без отметки',error);return [];}
    return (data||[]).map(r=>r.id);
  }catch(e){console.error('позиции без отметки',e);return [];}
}
async function inboundUnmatchedModal(){
  toast('Смотрим непривязанные позиции…');
  const res=await loadUnmatchedItems();
  if(res.error){toast('Не удалось прочитать позиции заказов');return;}
  const halfIds=await loadHalfMatched();
  const rows=unmatchedGroups(res.rows);
  const halfHtml=halfIds.length?`<div class="hint" style="color:var(--rust);margin-bottom:10px">
    Позиций, где товар выбран, но нет отметки «привязан»: <b>${halfIds.length}</b>. Сборка
    считает такие заказы непривязанными. <button type="button" class="btn sm" id="unmFixHalf">Проставить отметку</button></div>`:'';
  const bindHalf=()=>{
    const fx=$('unmFixHalf');
    if(!fx)return;
    fx.onclick=async()=>{
      fx.disabled=true;fx.textContent='Проставляем…';
      let done=0;
      for(let i=0;i<halfIds.length;i+=200){
        const part=halfIds.slice(i,i+200);
        const {error}=await sb.from('inbound_order_items').update({matched:true}).in('id',part);
        if(error){toast('Не удалось проставить отметку');break;}
        done+=part.length;
      }
      toast(`Отметка проставлена у позиций: ${done}`,4000);
      fx.textContent='Готово';
    };
  };
  if(!rows.length){
    showInfo('Непривязанные коды',halfHtml+'<div class="empty">Все позиции по заказам КЕТ привязаны к товарам. 🎉</div>');
    bindHalf();return;
  }
  const totalOrders=new Set(res.rows.map(it=>it.inbound_order_id)).size;
  const prods=[...(S.products||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  const parts=(S.warehouse_partners||[]).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));
  const body=halfHtml+`
    <div class="hint" style="margin-bottom:10px">
      Заказов с непривязанными позициями: <b>${totalOrders}</b> · кодов без товара: <b>${rows.length}</b>.
      ${res.more?'<br><span style="color:var(--rust)">Показаны не все: позиций больше '+(UNMATCHED_PAGE*UNMATCHED_MAX_PAGES).toLocaleString('ru-RU')+'.</span>':''}
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <button type="button" class="btn ghost sm" id="unmCopy">📋 Скопировать коды</button>
      <span class="hint" style="margin-left:auto">Партнёр для новых товаров:</span>
      <select id="unmPartner" style="min-width:180px"><option value="">— не указан —</option>
        ${parts.map(pt=>`<option value="${pt.id}">${esc(pt.name)}</option>`).join('')}</select>
    </div>
    <datalist id="unmProdList">${prods.map(p=>`<option value="${esc(p.name)}"></option>`).join('')}</datalist>
    <div class="table-scroll" style="max-height:58vh;overflow-y:auto"><table class="resp-table"><thead><tr>
      <th>Код KET</th><th>Заказов</th><th>Штук</th><th>Товар на складе</th><th></th>
    </tr></thead><tbody id="unmBody">
    ${rows.map((r,i)=>{
      // Позиция без кода вообще: привязывать нечего — товар ищется именно по коду.
      // Показываем её, чтобы было видно, что заказ собрать не дадут, но кнопки не рисуем:
      // нажать было бы можно, а сработать не могло бы.
      const noCode=r.code==='(пусто)';
      return `<tr data-unmrow="${i}">
      <td data-label="Код KET"><code>${esc(r.code)}</code></td>
      <td data-label="Заказов">${r.orders.size}</td>
      <td data-label="Штук">${r.qty}</td>
      <td data-label="Товар на складе">${noCode
        ?'<span class="hint">у позиции нет кода KET — привязать не к чему, вопрос к KET</span>'
        :`<input list="unmProdList" data-unmname="${i}" placeholder="название товара" style="width:100%;min-width:200px">`}</td>
      <td data-label="" class="cell-actions"><div class="row-actions">${noCode?'':
        `<button type="button" class="btn sm" data-unmbind="${i}">Привязать</button>
        <button type="button" class="btn sm ghost" data-unmnew="${i}">Создать товар</button>`}
      </div></td>
    </tr>`;}).join('')}
    </tbody></table></div>
    <div class="hint" style="margin-top:10px">
      <b>Привязать</b> — добавит код существующему товару (выберите его в поле слева).
      <b>Создать товар</b> — заведёт новый товар с этим названием и кодом.
      В обоих случаях все заказы с этим кодом привяжутся сразу, включая старые.
    </div>`;
  showInfo('Непривязанные коды',body,{wide:true});
  const nameOf=i=>{const el=document.querySelector(`[data-unmname="${i}"]`);return el?el.value.trim():'';};
  const dropRow=i=>{const tr=document.querySelector(`[data-unmrow="${i}"]`);if(tr)tr.remove();};
  // привязка кода к уже существующему товару
  document.querySelectorAll('[data-unmbind]').forEach(btn=>btn.onclick=async()=>{
    const i=btn.dataset.unmbind,r=rows[i],nm=nameOf(i);
    if(!nm){toast('Впишите название товара или выберите из списка');return;}
    const prod=(S.products||[]).find(p=>(p.name||'').trim().toLowerCase()===nm.toLowerCase());
    if(!prod){toast('Такого товара нет — нажмите «Создать товар»');return;}
    btn.disabled=true;
    const merged=mergeKetSku(prod.ket_sku||'',r.code);
    const upd=await dbUpdate('products',prod.id,{ket_sku:merged});
    if(!upd){toast('Не удалось сохранить код у товара');btn.disabled=false;return;}
    Object.assign(prod,upd);
    const n=await matchInboundItemsForCodes(prod.id,[r.code]);
    toast(`Код ${r.code} → «${prod.name}» · привязано позиций: ${n}`,4000);
    dropRow(i);
  });
  // новый товар сразу с этим кодом
  document.querySelectorAll('[data-unmnew]').forEach(btn=>btn.onclick=async()=>{
    const i=btn.dataset.unmnew,r=rows[i],nm=nameOf(i);
    if(!nm){toast('Впишите название товара — под ним он появится на складе');return;}
    btn.disabled=true;
    const payload={name:nm,partner_id:($('unmPartner')&&$('unmPartner').value)||null,
      barcode:genBarcode(),sku:null,category:null,stock:{},ket_sku:r.code};
    const saved=await dbInsert('products',payload);
    if(!saved){toast('Не удалось создать товар');btn.disabled=false;return;}
    if(!S.products)S.products=[];S.products.unshift(saved);
    const n=await matchInboundItemsForCodes(saved.id,[r.code]);
    toast(`Товар «${nm}» создан · привязано позиций: ${n}`,4000);
    dropRow(i);
  });
  // список кодов — чтобы отправить его в KET и получить названия
  if($('unmCopy'))$('unmCopy').onclick=()=>copyText(rows.filter(r=>r.code!=='(пусто)').map(r=>r.code).join('\n'));
  bindHalf();
}
/* ДОКУМЕНТАЦИЯ В «НАСТРОЙКАХ» (переписана 01.12.2026 по просьбе владельца: «проверь нашу
   документацию, актуальная ли она, все статусы, что мы добавили, — добавь что надо»).
   Прежние тексты были от августа 2026 и описывали состояние «кода функций у нас нет»; с тех
   пор исходники receive-order и receive-order-direct прочитаны, появились наборы статусов,
   свои трек-номера, автоотправка Барахолки и складской учёт.
   СПИСКИ СТАТУСОВ НЕ ВПИСАНЫ ТЕКСТОМ, а читаются из справочника (S.orderStatuses) в момент
   открытия: добавили или переименовали статус в «Настройках» — документация уже верна.
   Меняете поведение интеграции — поправьте и текст здесь, и дату DOCS_ASOF. */
const DOCS_ASOF='8 декабря 2026';
const docsPre=t=>`<pre style="background:#f5f5f7;padding:10px;border-radius:8px;font-size:12px;overflow-x:auto;white-space:pre-wrap">${esc(t)}</pre>`;
const docsTable=(head,rows)=>`<div class="table-scroll"><table class="resp-table" style="margin:8px 0"><thead><tr>${head.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map((c,i)=>`<td data-label="${esc(head[i]||'')}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
// наши статусы одного набора — из справочника, в порядке поля «Порядок»
function docsOurStatusTable(kind){
  const list=orderStatusesSorted(S.orderStatuses||[]).filter(s=>statusKind(s)===kind);
  if(!list.length)return `<p class="hint">В этом наборе статусов пока нет.</p>`;
  return docsTable(['№','Статус','Где виден'],list.map((s,i)=>[
    String(i+1),
    `<span class="status-badge" style="display:inline-block;color:${esc(s.color||'var(--ink)')};border-color:${esc(s.color||'var(--line)')}">${esc(s.name||'')}</span>`,
    (typeof statusSection==='function'&&statusSection(s)==='baraholka')?'только в Барахолке':'везде, где есть этот набор']));
}
function statusDocsModal(){
  const ready=statusKindReady();
  const body=`
  <div style="max-height:70vh;overflow-y:auto;line-height:1.55">
    <p class="hint">Актуально на ${DOCS_ASOF}. Списки ниже читаются из справочника в момент открытия — они всегда совпадают с тем, что стоит в «Настройках».</p>

    <h3 class="calc-h">1. Три набора и общие статусы</h3>
    <p>У заказа <b>один</b> статус, но выбирается он из набора, который зависит от раздела и типа доставки.</p>
    ${docsTable(['Набор','У каких заказов','Где выбирается'],[
      ['<b>JYLDAM к/с</b>','курьерские заказы доставки','«Заказы», «Курьерская доставка»'],
      ['<b>СРА к/с</b>','курьерские заказы «СРА трафика»','«СРА трафик»'],
      ['<b>Почта</b>','почтовые заказы и вся Барахолка','«Заказы», «Почтовая доставка», Барахолка, «СРА трафик»'],
      ['<b>Общие</b>','любые заказы доставки','«Заказы» — в обоих списках; в «СРА трафике» их нет']])}
    <p>Названия в наборах повторяются («Новый», «Отказ», «Доставлен», «На доставку») — это <b>разные</b> статусы, у каждого свой набор.</p>
    ${ready?'':'<p class="hint" style="color:var(--rust)">В базе ещё нет наборов статусов — показан общий список.</p>'}

    <h3 class="calc-h">2. Статус заказа JYLDAM к/с</h3>
    ${docsOurStatusTable('courier')}

    <h3 class="calc-h">3. Статус заказа СРА к/с</h3>
    ${INB_ORDER_STATUS_ON?docsOurStatusTable('cpa'):'<p>С 04.12.2026 в «Fullfilment» этого статуса на экране нет: там остались статусы KET — «Статус отправки» и «Статус посылки», их меняют прямо в ячейке.</p>'}

    <h3 class="calc-h">4. Статус заказа Почта</h3>
    ${docsOurStatusTable('post')}

    <h3 class="calc-h">5. Общие статусы</h3>
    ${docsOurStatusTable('')}

    <h3 class="calc-h">6. Где статусы видны и как меняются</h3>
    <p><b>В гриде «Заказов»</b> статус заказа стоит в ОДНОЙ колонке — «Статус заказа JYLDAM»: у курьерского заказа в ней статусы набора JYLDAM к/с, у почтового — набора «Почта». Отдельной колонки «Статус почты» нет. Статус меняется прямо в строке. В фильтре над таблицей наборы слиты в один список, одноимённые статусы («Новый», «Отказ») стоят в нём один раз и отбирают и курьерские, и почтовые заказы.</p>
    <p><b>«Статус заборщика»</b> — соседняя колонка: это статус заявки на забор, из которой заказ (справочник «Статус забора»: новая, в пути, забрал посылки, отменена). Его ставит заборщик в своей заявке, он один на все заказы заявки, поэтому в гриде заказов он только показывается. У заказа, созданного не из заявки, и у заказов Барахолки его нет.</p>
    ${INB_ORDER_STATUS_ON?`<p><b>В «Fullfilment»</b> так же: одна колонка «Статус заказа СРА к/с» — у курьерского заказа статусы набора СРА к/с, у почтового — набора «Почта».</p>`:'<p><b>В «Fullfilment»</b> своего статуса заказа нет — только «Статус отправки» и «Статус посылки» (статусы KET), статус курьера, проверки и контроля.</p>'}
    <p><b>В карточке заказа</b> список статусов подстраивается под тип доставки. Пока тип не выбран, показаны оба набора.</p>
    ${INB_ORDER_STATUS_ON?`<p><b>В «Fullfilment»</b> наш статус стоит рядом со статусами KET и от них не зависит: статусы KET присылает KET, наш ставит сотрудник с правом «Fullfilment → редактирование».</p>`:''}
    <p><b>Новый статус</b> добавляется в «Настройках» → «Статусы и типы». ${INB_ORDER_STATUS_ON?'Списков три: «Статус заказа JYLDAM» (статусы курьерских заказов «Заказов» и почтовые), «Статус заказа СРА к/с» (статусы курьерских заказов «Fullfilment» и те же почтовые) и «общие». Отдельного списка «Почта» нет: почтовый статус — одна строка, видная в обоих списках.':'Списков два: «Статус заказа JYLDAM» (статусы курьерских заказов «Заказов» и почтовые) и «общие». Отдельного списка «Почта» нет.'} В карточке статуса поле «Для каких заказов» задаёт, каким заказам он предлагается; место в списке задаёт «Порядок».</p>

    <h3 class="calc-h">7. Что ставится автоматически</h3>
    <p><b>«Новый» ставится сам</b> в двух случаях. Заборщик поставил заявке статус «Забрал посылки» — её заказы получают «Новый»: курьерские из набора JYLDAM к/с, почтовые из набора «Почта». Заказ пришёл по интеграции — «Новый» стоит сразу при создании. Ставится он только поверх начального статуса (пусто или «Получено от отправителя»); статус, выбранный дальше по списку, не трогается. Вернуть заказ из «Нового» в «Получено от отправителя» нельзя. Сменили тип доставки — «Новый» переходит в набор нового типа.</p>
    <p>Остальное ставится руками, кроме почтовой цепочки. Её двигает робот Казпочты — он раз в два часа (с 9:00 до 20:00) спрашивает Казпочту по трек-номеру:</p>
    ${docsTable(['Что ответила Казпочта','Статус в CRM','Что ещё'],[
      ['трек известен (любое событие)','«Принято почтовое отправление для отправки»','пока только у заказов Барахолки — у статуса стоит пометка «Скрыть в „Заказах"»'],
      ['«Ожидает вручения»','«Ожидает получателя в пункте выдачи»','клиенту уходит сообщение WhatsApp «Прибыл заказ»'],
      ['«Выдан»','«Успешно вручено адресату»','заказ больше не опрашивается']])}
    <p>Робот двигает статус только вперёд. Статус не из почтовой цепочки («Отказ», «Возврат» и подобные) он считает поставленным вручную и такой заказ больше не трогает.</p>
    <p>Новый заказ получает общий статус «Получено от отправителя». Остальные статусы из таблицы владельца (упаковка 1/2/3, передача складу и прочие) пока ставятся только вручную.</p>

    <h3 class="calc-h">8. От каких статусов зависят рассылки</h3>
    ${docsTable(['Фильтр статуса в гриде','Какая рассылка доступна в «Действие»'],[
      ['«Получено от отправителя»','только «WhatsApp оповещение»'],
      ['«Ожидает получателя в пункте выдачи»','только «Прибыл заказ»'],
      ['любой другой или не выбран','все рассылки']])}
    <p>Статус узнаётся по <b>названию</b>. Если эти два статуса переименовать, ограничение рассылок и робот Казпочты перестанут их находить.</p>
    <p>Робот-обзвон может запускаться по смене статуса — какой статус запускает какой сценарий, задаётся в «Настройках» → «Робот-обзвон».</p>

    <h3 class="calc-h">9. Чего нет</h3>
    <p>Партнёр по API статус заказа не получает: ни приём заказов «СРА трафика», ни партнёрский API статусы наружу не отдают. Автоматики по упаковке и распределению почтовых заказов между ИП нет.</p>
  </div>`;
  showInfo('Документация: статусы заказов',body,{wide:true});
}
function partnerApiDocsModal(){
  const body=`
  <div style="max-height:70vh;overflow-y:auto;line-height:1.55">
    <p class="hint">Актуально на 15 декабря 2026. Функция <code>receive-order-direct</code> версии 2026-12-15.1, логика заказа — в базе (<code>jy_api_orders_create</code>, <code>jy_api_orders_get</code>, db/192).</p>
    <p><a class="btn ghost" href="api-jyldam.html" target="_blank" rel="noopener" style="text-decoration:none">🔗 Открыть страницу для партнёра — её можно отправить ссылкой</a></p>

    <h3 class="calc-h">1. Что умеет</h3>
    <p>Магазин-партнёр Jyldam по своему токену присылает заказы — <b>курьерские и почтовые</b>, по одному или пачкой до 50 (до 1000 в день) — и забирает статусы своих заказов по номерам или за период (действие <code>status</code> или GET на тот же адрес).</p>
    ${docsPre('POST https://tdexhspesodslwgbxojw.supabase.co/functions/v1/receive-order-direct\nContent-Type: application/json\nX-Api-Token: ВАШ_ТОКЕН')}
    <p>Токен выдаётся в карточке партнёра → «Приём заказов по API» → «Выдать токен». В базе хранится только sha256, сам токен показывается один раз.</p>

    <h3 class="calc-h">2. Что делает сервер с заказом</h3>
    ${docsTable(['Что','Как'],[
      ['тип доставки','<code>delivery</code> courier / post; без него: есть индекс — почта, иначе курьер'],
      ['город (курьер)','по «Курьерским городам» с приведением названия (казахское написание, «г.», регистр) и синонимам; города с отметкой «без заказов» не принимаются'],
      ['заявка на забор','открытая заявка магазина на ближайший день, нет — новая: до 12:00 по Астане на сегодня, позже на завтра; курьер — из карточки партнёра'],
      ['цена','тариф партнёра по типу доставки и размеру S/M/L (<code>pa_size_amount</code>); тариф 0 и <code>payer: sender</code> — «Оплачено отправителем»'],
      ['почта','трек QE5 сразу (<code>jyldam_track_issue_core</code>)'],
      ['повтор','тот же <code>external_id</code> у того же партнёра — прежний заказ, <code>duplicate: true</code>'],
      ['отметки','<code>via_integration</code> (голубая строка в гриде), «из чата: API партнёра» — в «Заполнение» не идёт, в журнал действий — запись на вызов']])}

    <h3 class="calc-h">3. Совместимость</h3>
    <p>Прежний формат (один заказ объектом) работает как раньше, ответ содержит прежние <code>order_id</code>, <code>order_code</code>, <code>pickup_id</code>. Изменилось: «сегодня» теперь по Астане; город ищется мягче; появились почта, пачка и статусы.</p>

    <h3 class="calc-h">4. Ограничения</h3>
    <p>— Изменить или отменить заказ через API нельзя — через менеджера.<br>
    — Состав и цена товара не передаются.<br>
    — На ${DOCS_ASOF} токен выдан одному партнёру; заказов через API за декабрь — один.</p>
  </div>`;
  showInfo('Документация: API «Заказы Jyldam» (партнёрская интеграция)',body,{wide:true});
}
function ketDocsModal(){
  const body=`
  <div style="max-height:70vh;overflow-y:auto;line-height:1.55">
    <p class="hint">Актуально на ${DOCS_ASOF}. Сверено с кодом функций на сервере. Связь с KET идёт в две стороны: KET присылает нам заказы («СРА трафик»), мы отправляем KET свои заказы доставки.</p>

    <h3 class="calc-h">А. KET → CRM: приём заказов («СРА трафик»)</h3>

    <h4 style="margin:14px 0 4px">1. Общая схема</h4>
    <p>Заказы принимает функция <code>receive-order</code>. Формат запроса и ответа совпадает с форматом самого KET. Заказ ложится в две таблицы: <code>inbound_orders</code> (заказ) и <code>inbound_order_items</code> (состав). За последние 30 дней так приходит около 35 тысяч заказов, все от KET.</p>
    <p>Страница с описанием протокола для отправителя — кнопка «Страница для партнёра» на этой вкладке (её можно отправить партнёру ссылкой).</p>
    <p><b>Прямой партнёр Fullfilment (с 8 декабря 2026).</b> Партнёр склада может слать заказы сам, без KET, той же функцией <code>receive-order</code>, и забирать статусы функцией <code>get-orders</code> (по образцу <code>get_orders.php</code> у KET; партнёр видит только свои заказы). Ключ выдаёт администратор: «Партнёры» → «Fullfilment» → карточка партнёра → «Приём заказов по API» → «Выдать ключ». Ключ показывается один раз, в базе лежит только его отпечаток. Для такого партнёра: <code>order_id</code> обязателен; тип доставки — поле <code>delivery</code> (<code>courier</code> / <code>post</code>) или по городу; товар ищется только среди товаров этого партнёра; новый заказ встаёт «На отправку» / «Свежий», статусы дальше ведём мы; изменить заказ повторной отправкой можно, пока он «На отправку». В KET такие заказы не уходят.</p>

    <h4 style="margin:14px 0 4px">2. Авторизация</h4>
    <p>Ключ отправителя приходит полем <code>secret</code> или заголовком <code>X-Api-Token</code>. В базе (<code>inbound_partners</code>) лежит только отпечаток ключа; отправитель должен быть активен. Неверный ключ — ответ <code>Incorrect hash</code>.</p>

    <h4 style="margin:14px 0 4px">3. Поля запроса</h4>
    ${docsTable(['Поле','Обязательно','Куда пишется'],[
      ['<code>phone</code>','да','телефон клиента'],
      ['<code>offer</code>','да','состав заказа: «тех.название - количество», через запятую'],
      ['<code>country</code>','да','код страны (kz)'],
      ['<code>order_id</code>','желательно','номер заказа у отправителя (<code>external_id</code>) — по нему заказ обновляется, а не задваивается'],
      ['<code>name</code>','нет','ФИО клиента'],
      ['<code>addr</code>, <code>city</code>, <code>index</code>','нет','адрес, город, почтовый индекс'],
      ['<code>price</code>, <code>total_price</code>','нет','стоимость; итог не указан — берётся price'],
      ['<code>status</code>','нет','«звонковый» статус KET (<code>call_status</code>)'],
      ['<code>send_status</code>, <code>status_kz</code>','нет','статус отправки и статус посылки KET'],
      ['<code>kz_code</code>','нет','трек-номер'],
      ['<code>date_delivery</code>','нет','желаемая дата доставки']])}
    <p>Запрос сохраняется целиком в поле <code>raw</code> — <b>без ключа отправителя</b> (с 24.11.2026).</p>
    <p>Повторный запрос с тем же <code>order_id</code> заказ <b>обновляет</b>: так KET присылает изменившиеся статусы и трек. Состав при этом пересобирается заново.</p>

    <h4 style="margin:14px 0 4px">4. Магазин заказа</h4>
    <p>Магазин (партнёр склада) в заказе KET не передаётся. Он определяется по товарам: позиция состава → товар → партнёр товара. Пока ни одна позиция не привязана к товару — «ещё не привязан».</p>

    <h4 style="margin:14px 0 4px">5. Тип доставки</h4>
    <p>Отдельного поля нет. Есть почтовый индекс — заказ почтовый, нет — курьерский.</p>

    <h4 style="margin:14px 0 4px">6. Статусы</h4>
    <p>У заказа «СРА трафика» <b>три статуса KET</b> — они не связаны между собой, их присылает KET — и отдельно <b>наш статус заказа</b>, который ставит сотрудник.</p>
    <p><b>6.1. «Звонковый» статус KET</b> — <code>call_status</code></p>
    ${ketDocsStatusTable(KET_CALL_STATUS)}
    <p><b>6.2. Статус отправки KET</b> — <code>send_status</code></p>
    ${ketDocsStatusTable(KET_SEND_STATUS)}
    <p><b>6.3. Статус посылки KET</b> — <code>status_kz</code></p>
    ${ketDocsStatusTable(KET_STATUS_KZ)}
    ${INB_ORDER_STATUS_ON?`<p><b>6.4. Наш статус заказа</b> — у курьерских набор «СРА к/с», у почтовых — «Почта». В гриде это две колонки и два фильтра; статус меняется прямо в строке (право «Fullfilment → редактирование»). Полные списки — в документе «Статусы заказов». В KET наш статус не передаётся.</p>
    <p style="margin-top:8px"><b>Статус заказа СРА к/с:</b></p>
    ${docsOurStatusTable('cpa')}`:'<p><b>6.4. Статусы KET меняются у нас</b> — «Статус отправки» и «Статус посылки» можно сменить прямо в ячейке грида (право «Fullfilment → редактирование»). В KET правка не уходит; когда заказ изменится в KET, синхронизация привезёт его значение. Своего статуса заказа в разделе нет.</p>'}

    <h4 style="margin:14px 0 4px">7. Привязка товаров</h4>
    <p>KET присылает только техническое название товара. У товара на складе в поле «Тех. название KET» может стоять несколько названий через запятую. Сопоставление идёт без учёта регистра и среди всех названий товара; товар берётся, только если название есть <b>ровно у одного</b> товара. С 4 декабря 2026 товар ищется по паре <b>«номер партнёра у KET + тех название»</b>: одно и то же название у разных партнёров означает разные товары. Номер приходит в заказе (поле staff_id), у партнёра он записан в «Партнёры» → «Fullfilment» → «Номер партнёра у KET». Если номер записан за партнёром, заказу подбираются только его товары; если номер ни за кем не записан — сначала товары партнёров без номера, затем все. Привязаны все позиции — заказ «привязан», иначе «требует привязки».</p>
    <p>Привязать недостающее можно тремя способами: «СРА трафик» → «Непривязанные коды» (привязать к товару или создать товар), «Склад» → импорт тех. названий, либо сканером при сборке — сборщик пикает штрих-код товара, и название привязывается к нему.</p>

    <h4 style="margin:14px 0 4px">8. Сборка и склад</h4>
    <p>Заказ KET собирается в «Склад» → «Сборка» по номеру заказа. При завершении сборки товар списывается с остатка склада одним документом; если товара не хватает, сборка не проводится и называет, чего нет. Заказ с непривязанной позицией собрать нельзя, пока её не привяжут.</p>

    <h4 style="margin:14px 0 4px">9. Обновление на экране</h4>
    <p>Новые заказы и изменения приходят в открытый раздел сами, без обновления страницы. Список грузится страницами; поиск, даты, статусы и тип доставки считает база. Фильтр по магазину и по складу требует загрузки всей истории и работает дольше.</p>

    <h3 class="calc-h">Б. CRM → KET: отправка наших заказов</h3>

    <h4 style="margin:14px 0 4px">10. Как отправляется</h4>
    <p>Заказ уходит в KET кнопкой в карточке или пачкой: «Действие» → «Отправить в KET». Запрос идёт через нашу функцию <code>ket-proxy</code> (ключи KET лежат только на сервере). У KET <b>нет способа изменить уже созданный заказ</b>: что ушло, то у них и останется. Повторная отправка создаёт второй заказ, а не исправляет первый — поэтому перед отправкой CRM сверяет с базой, какие заказы уже уходили.</p>

    <h4 style="margin:14px 0 4px">11. Под каким аккаунтом KET уходит заказ</h4>
    ${docsTable(['Заказ','Аккаунт'],[
      ['Барахолка (любой город)','<code>baraholka</code>'],
      ['город забора — Алматы','<code>almaty</code>'],
      ['все остальные','<code>astana</code>']])}
    <p>В сообщении об отправке CRM пишет, каким аккаунтом заказ реально ушёл.</p>

    <h4 style="margin:14px 0 4px">12. Что передаётся</h4>
    ${docsTable(['Что','Как'],[
      ['номер заказа','наш номер — по нему KET узнаёт повтор'],
      ['телефон','11 цифр, с семёрки; номер с лишними или недостающими цифрами не отправляется'],
      ['трек-номер','двумя полями сразу — <code>kz_code</code> и <code>barcode</code>; передаётся только в момент создания'],
      ['вес','<code>actual_weight</code>, килограммы, только если вес указан'],
      ['цена','сумма из заказа. Ноль уходит нулём'],
      ['город и индекс','курьерским — код города KET и город забора; почтовым — индекс']])}
    <p><b>Порядок важен:</b> сначала приёмка на складе и вес, потом трек-номер, потом отправка в KET. Трек, присвоенный после отправки, дослать нечем.</p>

    <h4 style="margin:14px 0 4px">13. Автоотправка Барахолки</h4>
    <p>Заказы Барахолки уходят в KET сами, раз в 30 минут: только с трек-номером, только с ненулевой ценой, только созданные с 29.10.2026, не больше трёх попыток на заказ. Причина отказа видна в гриде под трек-кодом.</p>

    <h4 style="margin:14px 0 4px">14. Ответ «заказ не создан» (id 0)</h4>
    <p>KET отвечает «принято», но заказа не создаёт в трёх случаях:</p>
    ${docsTable(['Причина','Что делать'],[
      ['цена заказа — 0','KET такой заказ не создаёт; вопрос к менеджеру KET'],
      ['этот номер заказа KET уже знает','заказ у них уже есть — отметку «отправлен» можно проставить по журналу'],
      ['заказ удалили и создали заново с тем же треком','у KET лежит прежний заказ со старыми данными; исправляется только через менеджера KET']])}
    <p>Такие заказы CRM не считает отправленными и повторно не шлёт.</p>

    <h4 style="margin:14px 0 4px">15. Трек-номера</h4>
    <p>Почтовым заказам доставки трек присваивает CRM из своей серии QE (кнопка «Присвоить трек-номер»), только заказам без трека. Барахолке трек выдаёт Казпочта. KET получает уже готовый трек вместе с заказом.</p>

    <h3 class="calc-h">В. Известные ограничения</h3>
    <p>— Наш статус заказа и приёмка на складе в KET не передаются, статус доставки от KET приходит только их собственными кодами.<br>
    — Обновить или отменить заказ в KET из CRM нельзя.<br>
    — Вечерняя сверка невыкупа с курьерами не автоматизирована.</p>
  </div>`;
  showInfo('Документация: интеграция с KET',body,{wide:true});
}
// описание колонок грида «Заказы партнёров» — по одному месту для порядка/фильтра/перетаскивания колонок
/* СКОЛЬКО ПЛАТИТ КЛИЕНТ ПО ЗАКАЗУ CPA — «Сумма итого» (total_price, после скидки), а без неё «Сумма» (price).
   Решение владельца 05.12.2026: касса курьера, реестр почты, бланк, накладная и рассылка считают по итогу.
   Новое место с деньгами заказа CPA — через эту функцию, а не o.price напрямую. */
function inbTotalSum(o){
  if(!o)return null;
  const t=o.total_price,p=o.price;
  if(t!=null&&t!==''&&isFinite(+t))return +t;
  return p!=null&&p!==''&&isFinite(+p)?+p:null;
}
function inbPackedCell(o){
  const t=o.packed_at?(fmtLogTime(o.packed_at)||{}):null;
  return `<td data-label="Дата «Упакован»" data-col="packed_at">${o.packed_at?esc(t.date||'')+`<small class="cell-time">${esc(String(t.time||'').slice(0,5))}</small>`:'—'}</td>`;
}
const INB_COLUMNS=[
  // Внутренний ID — наш номер заказа CPA (db/89): у разных партнёров внешние номера могут совпасть
  {key:'code',label:'Внутренний ID',text:o=>o.code||'',
    cell:o=>`<td data-label="Внутренний ID"><span class="id-copy"><strong>${esc(o.code||'—')}</strong>${o.code&&typeof copyBtn==='function'?copyBtn(o.code,'Скопировать внутренний ID'):''}</span></td>`},
  // колонки «Внешний ID» (номер заказа у KET) в гриде нет с 12.12.2026 (просьба владельца): остались наш внутренний ID
  // и внешний ID партнёра. Поиск по номеру KET работает, как раньше.
  // внешний ID заказа у самого партнёра (staff_order.ext_id KET) — привозит ket-sync.py, db: partner_ext_id
  {key:'partner_ext_id',label:'Внешний ID партнёра',text:o=>o.partner_ext_id||'',
    cell:o=>`<td data-label="Внешний ID партнёра"><span class="id-copy"><strong>${esc(o.partner_ext_id||'—')}</strong>${o.partner_ext_id&&typeof copyBtn==='function'?copyBtn(o.partner_ext_id,'Скопировать внешний ID партнёра'):''}</span></td>`},
  {key:'created_at',label:'Дата добавления',text:o=>fmtDate(o.created_at),
    cell:o=>`<td data-label="Дата добавления">${esc(fmtDate(o.created_at))}${o.created_at?`<small class="cell-time">${esc((fmtLogTime(o.created_at)||{}).time||'')}</small>`:''}</td>`},
  {key:'date_delivery',label:'Дата доставки',text:o=>{const d=typeof inbDeliveryDay==='function'?inbDeliveryDay(o):'';return d?fmtDate(d):'';},
    cell:o=>{const d=typeof inbDeliveryDay==='function'?inbDeliveryDay(o):'';return `<td data-label="Дата доставки">${d?esc(fmtDate(d)):'—'}${carryNoteHtml(o)}</td>`;}},
  {key:'pay_date',label:'Дата оплаты',text:o=>o.pay_date?fmtDate(o.pay_date):'',
    cell:o=>`<td data-label="Дата оплаты">${o.pay_date?esc(fmtDate(o.pay_date)):'—'}</td>`},
  {key:'client',label:'Клиент',text:o=>o.client||'',cell:o=>`<td data-label="Клиент">${esc(o.client||'—')}</td>`},
  // колонки «Телефон» в гриде нет (просьба владельца 04.12.2026): номер скрыт, звонят кнопкой «Звонок»
  // Звонок клиенту из грида — тем же телефоном CRM, что кнопка в карточке (js/24-softfon.js)
  {key:'call',label:'Звонок',text:()=>'',
    cell:o=>{const d=typeof phoneStored==='function'?phoneStored(String(o.phone||'')):'';
      const d2=typeof phoneStored==='function'?phoneStored(String(o.phone2||'')):'';
      const ico=typeof SF_ICON!=='undefined'?SF_ICON:'☎';
      // есть доп. номер — кнопка сначала спрашивает, на какой звонить (inbCallPick в js/37-cpa.js)
      // кнопка остаётся тёмной у заказов, по которым сегодня уже звонили из грида (inbCalledHas в js/37-cpa.js)
      const was=typeof inbCalledHas==='function'&&inbCalledHas(o.id)?' called':'';
      if((d&&d2)||((d||d2)&&typeof inbPhoneSeeFor==='function'&&inbPhoneSeeFor(o)))return `<td data-label="Звонок"><button type="button" class="call-btn inb-call${d&&d2?' inb-call2':''}${was}" data-inbcallpick="${o.id}" title="Позвонить: основной или доп. номер${was?' · сегодня уже звонили':''}">${ico}${d&&d2?'<sup>2</sup>':''}</button></td>`;
      return `<td data-label="Звонок" onclick="event.stopPropagation()">${(d||d2)?`<button type="button" class="call-btn inb-call${was}" data-call="${esc(d||d2)}" data-callorder="" data-callinb="${o.id}" title="Позвонить клиенту${was?' · сегодня уже звонили':''}">${ico}</button>`:'—'}</td>`;}},
  // колонки «Город» в гриде нет с 04.12.2026 (просьба владельца): город доставки показывает колонка ket_delivery («Город доставки»)
  // Район города — справочник «Районы» (inbound_orders.district_id, db/93), меняется прямо в гриде
  {key:'district',label:'Район города',text:o=>typeof inbDistrictName==='function'?inbDistrictName(o):'',
    cell:o=>typeof inbDistrictCell==='function'?inbDistrictCell(o):'<td data-label="Район города">—</td>'},
  // «Адрес» — рядом с районом (просьба владельца 08.12.2026): до трёх строк, целиком — во всплывающей подписи
  {key:'address',label:'Адрес',text:o=>o.address||'',cell:o=>`<td data-label="Адрес" class="td-addr" title="${esc(o.address||'')}">${o.address?`<span class="inb-addr">${esc(o.address)}</span>`:'—'}</td>`},
  {key:'index',label:'Индекс',text:o=>inbIdx(o),cell:o=>`<td data-label="Индекс">${inbIdx(o)?esc(inbIdx(o)):(inboundDeliveryType(o)==='mail'?'<b style="color:#C0392B">нет индекса</b>':'—')}</td>`},
  // ВЕС считается по составу заказа: вес товара из его карточки на складе × количество (inbWeightKg, js/37) — тот же
  // расчёт, что в выгрузке Excel. До 04.12.2026 ячейка читала поле o.weight, которого у заказа CPA нет вовсе, и всегда
  // показывала прочерк. Пусто — у позиции нет привязанного товара или у товара не заполнен вес.
  {key:'weight',label:'Вес',text:o=>{const w=typeof inbWeightKg==='function'?inbWeightKg(o):'';return w===''?'':String(w);},
    cell:o=>{const w=typeof inbWeightKg==='function'?inbWeightKg(o):'';return `<td data-label="Вес">${w===''?'—':esc(fmtWeight(w))+' кг'}</td>`;}},
  {key:'amount',label:'Сумма',text:o=>{const a=o.price!=null?o.price:o.total_price;return a!=null?String(a):'';},
    cell:o=>{const a=o.price!=null?o.price:o.total_price;return `<td data-label="Сумма">${a!=null?Math.round(+a).toLocaleString('ru-RU'):'—'}</td>`;}},
  // «Сумма итого» — total_price отправителя: сумма заказа после скидки, её и платит клиент. Чаще равна «Сумме»;
  // где отличается, число выделено (просьба владельца 05.12.2026)
  {key:'total',label:'Сумма итого',text:o=>{const a=o.total_price!=null?o.total_price:o.price;return a!=null?String(a):'';},
    cell:o=>{const a=o.total_price!=null?o.total_price:o.price;const d=a!=null&&o.price!=null&&+a!==+o.price;
      return `<td data-label="Сумма итого"${d?` title="Сумма ${Math.round(+o.price).toLocaleString('ru-RU')} ₸, итого ${Math.round(+a).toLocaleString('ru-RU')} ₸"`:''}>${a!=null?(d?'<b class="sum-diff">':'')+Math.round(+a).toLocaleString('ru-RU')+(d?'</b>':''):'—'}</td>`;}},
  // комментарий пишется прямо в ячейке (07.12.2026): нажали — поле, Enter или уход из поля сохраняет (inbCommentEdit, js/37)
  {key:'comment',label:'Комментарий',text:o=>o.comment||'',cell:o=>{
    const ed=typeof inbCanEdit==='function'&&inbCanEdit();
    return ed?`<td data-label="Комментарий" class="inb-cmt" data-inbcmt="${o.id}" title="${esc(o.comment||'Нажмите, чтобы написать комментарий')}"><span class="inb-cmt-t${o.comment?'':' is-empty'}">${esc(o.comment||'написать…')}</span></td>`
      :`<td data-label="Комментарий" title="${esc(o.comment||'')}">${esc(o.comment||'—')}</td>`;}},
  {key:'delivery',label:'Тип доставки',text:o=>inboundDeliveryLabel(o),
    cell:o=>`<td data-label="Тип доставки"><span class="pill ${inboundDeliveryType(o)==='mail'?'gold':'moss'}">${esc(inboundDeliveryLabel(o))}</span></td>`},
  // тип доставки как прислал KET (ket_delivery: «Почта» или код курьерского города) — ket-sync, db/125
  {key:'ket_delivery',label:'Город доставки',text:o=>o.ket_delivery||'',cell:o=>`<td data-label="Город доставки">${esc(o.ket_delivery||'—')}</td>`},
  {key:'shop',label:'Партнёр',text:o=>inboundOrderShopLabel(o),cell:o=>`<td data-label="Партнёр">${esc(inboundOrderShopLabel(o))}</td>`},
  // «Товар» — состав заказа из карточек товаров склада (просьба владельца 16.12.2026): «Название ×2, …»,
  // у непривязанной позиции — тех. название; до трёх строк, целиком — во всплывающей подписи
  {key:'goods',label:'Товар',text:o=>typeof inbGoodsText==='function'?inbGoodsText(o):'',
    cell:o=>{const g=typeof inbGoodsText==='function'?inbGoodsText(o):'';return `<td data-label="Товар" class="td-addr" title="${esc(g)}">${g?`<span class="inb-addr">${esc(g)}</span>`:'—'}</td>`;}},
  // Админ логистики — наше поле (db/91): отправитель его не присылает, ставится в карточке и через «Действие»
  {key:'logist_admin',label:'Админ логистики',text:o=>o.logist_admin||'',cell:o=>typeof inbLogiCell==='function'?inbLogiCell('admin',o):`<td data-label="Админ логистики">${esc(o.logist_admin||'—')}</td>`},
  // НАШ статус заказа (01.12.2026): у курьерских — набор «СРА к/с», у почтовых — «Почта».
  // Статусы KET рядом остаются как есть — их присылает KET, этот ставим мы.
  // С 01.12.2026 (вечер) — ДВЕ колонки, по одной на набор: у курьерского заказа статус стоит
  // в «Статус СРА к/с», у почтового — в «Статус Почта», чужая колонка показывает прочерк.
  // С вечера 01.12.2026 колонка ОДНА: у курьерского заказа в ней статусы набора «СРА к/с»,
  // у почтового — набора «Почта». Отдельной колонки «Статус Почта» больше нет.
  // СТАТУСЫ KET ПОД ТЕМИ ЖЕ НАЗВАНИЯМИ, ЧТО В ПАНЕЛИ KET (просьба владельца 04.12.2026, «чтобы не путались»):
  // «Статус отправки» (send_status) и «Статус посылки» (status_kz). Их ставит KET (привозит ket-sync), и их же
  // можно поменять у нас в ячейке (inbKetCell, js/37); наш статус — колонка «Статус заказа СРА к/с» рядом.
  // Нажатие на заголовок — список с галочками.
  {key:'send_status',label:'Статус отправки',text:o=>o.send_status==null||o.send_status===''?'':ketSendLabel(o.send_status),
    cell:o=>typeof inbKetCell==='function'?inbKetCell('send_status',o):`<td data-label="Статус отправки">${esc(ketSendLabel(o.send_status))}</td>`},
  {key:'status_kz',label:'Статус посылки',text:o=>o.status_kz==null||o.status_kz===''?'':ketKzLabel(o.status_kz),
    cell:o=>typeof inbKetCell==='function'?inbKetCell('status_kz',o):`<td data-label="Статус посылки">${esc(ketKzLabel(o.status_kz))}</td>`},
  // «Дата «Упакован»» (просьба владельца 16.12.2026): когда заказу поставили «Статус посылки: Упакован» (код 6) —
  // кто бы ни поставил, у нас или в KET. Ставит база (триггер inb_packed_stamp, колонка packed_at); прошлые заказы —
  // по «Истории» заказа с 03.12.2026. Поставили «Упакован» снова — дата новая; ушёл дальше — дата остаётся.
  {key:'packed_at',label:'Дата «Упакован»',text:o=>o.packed_at?fmtDateTime(o.packed_at):'',cell:o=>inbPackedCell(o)},
  // «Статус почты» (07.12.2026) — что почта сделала с отправлением по данным KET (staff_order.status_mail_reset):
  // «Принятие на почте», «Возврат по системе», «Принятие на складе». Привозит ket-sync (post_status, post_status_at);
  // только показ. Нажатие на заголовок — список с галочками (inbPostStatusPop, js/37).
  {key:'post_status',label:'Статус почты',text:o=>o.post_status||'',
    cell:o=>`<td data-label="Статус почты">${o.post_status?`<span class="inb-ps${/возврат/i.test(o.post_status)?' ret':''}">${esc(o.post_status)}</span>${o.post_status_at&&typeof extraStatusAtText==='function'?`<div class="xst-at">${esc(extraStatusAtText(o.post_status_at))}</div>`:''}`:'—'}</td>`},
  // наш «Статус заказа СРА к/с» с экрана убран 04.12.2026 (INB_ORDER_STATUS_ON, js/01)
  ...(INB_ORDER_STATUS_ON?[{key:'jy_status',label:'Статус заказа СРА к/с',text:o=>inbOrderStatusName(o),cell:o=>inbOrderStatusCell(o)}]:[]),
  // Статусы курьера, проверки и контроля — наши справочники (extra_statuses, db/93), меняются в гриде.
  // Номер курьера — кому заказ отдан в доставку (inbound_orders.courier_no).
  {key:'courier_status',label:'Статус курьера',text:o=>extraStatusName(o.courier_status_id),cell:o=>typeof inbXCell==='function'?inbXCell('courier',o):extraStatusCell('courier',o,'data-inbx',false)},
  {key:'courier_no',label:'Курьер',text:o=>typeof inbCourierLabel==='function'?inbCourierLabel(o.courier_no):(o.courier_no||''),
    cell:o=>typeof inbCourierNoCell==='function'?inbCourierNoCell(o):`<td data-label="Номер курьера">${esc(o.courier_no||'—')}</td>`},
  {key:'check_status',label:'Статус проверки',text:o=>extraStatusName(extraStatusEff('check',o)),cell:o=>typeof inbXCell==='function'?inbXCell('check',o):extraStatusCell('check',o,'data-inbx',false)},
  {key:'control_status',label:'Статус контроля',text:o=>extraStatusName(extraStatusEff('control',o)),cell:o=>typeof inbXCell==='function'?inbXCell('control',o):extraStatusCell('control',o,'data-inbx',false)},
  // когда заказу поставили статус «Отправлен в нас пункт получателя» — время пишет база (db/92)
  {key:'sent_city',label:'Отправлен в нас. пункт получателя',text:o=>o.sent_to_city_at?fmtDateTime(o.sent_to_city_at):'',
    cell:o=>`<td data-label="Отправлен в нас. пункт получателя">${o.sent_to_city_at?esc(fmtDateTime(o.sent_to_city_at)):'—'}</td>`},
  // сколько раз МЫ звонили этому клиенту — по журналу станции (tel_call_counts, db/95), а не из данных отправителя
  {key:'calls_total',label:'Всего звонков',text:o=>typeof inbCallsText==='function'?inbCallsText(o,'total'):'',
    cell:o=>typeof inbCallsCell==='function'?inbCallsCell(o,'total'):'<td data-label="Всего звонков">—</td>'},
  {key:'calls_today',label:'Звонков сегодня',text:o=>typeof inbCallsText==='function'?inbCallsText(o,'today'):'',
    cell:o=>typeof inbCallsCell==='function'?inbCallsCell(o,'today'):'<td data-label="Звонков сегодня">—</td>'},
  // сколько раз СЕГОДНЯ звонили администраторы логистики Fullfilment (12.12.2026; с 26.12.2026 — за день; tel_call_counts2)
  {key:'calls_admin',label:'Звонков админ сегодня',text:o=>typeof inbCallsText==='function'?inbCallsText(o,'admin'):'',
    cell:o=>typeof inbCallsCell==='function'?inbCallsCell(o,'admin'):'<td data-label="Звонков админ сегодня">—</td>'},
  // все звонки клиенту и статус курьера за сегодня — окно по кнопке (inbCallHistModal в js/37-cpa.js)
  // последний счёт Kaspi Pay по заказу (кабинет курьера) — js/32-kaspi.js, kpsCell/kpsLoad (08.12.2026)
  {key:'kaspi',label:'Статус оплаты Pay',text:o=>typeof kpsText==='function'?kpsText('cpa',o):'',
    cell:o=>typeof kpsCell==='function'?kpsCell('cpa',o):'<td data-label="Статус оплаты Pay">—</td>'},
  {key:'call_hist',label:'История звонка',text:()=>'',
    cell:o=>`<td data-label="История звонка"><button type="button" class="btn sm ghost inb-chbtn" data-inbcallhist="${o.id}">Просмотр</button></td>`},
  {key:'logistics_operator',label:'Оператор логистики',text:o=>o.logistics_operator||'',cell:o=>typeof inbLogiCell==='function'?inbLogiCell('operator',o):`<td data-label="Оператор логистики">${esc(o.logistics_operator||'—')}</td>`},
  {key:'sender_ip',label:'Отправитель ИП',text:o=>typeof inbIpName==='function'?inbIpName(o):(o.sender_ip||''),cell:o=>`<td data-label="Отправитель ИП">${esc((typeof inbIpName==='function'?inbIpName(o):o.sender_ip)||'—')}</td>`},
  {key:'kz_code',label:'Трек номер',text:o=>o.kz_code||'',
    cell:o=>`<td data-label="Трек номер">${o.kz_code?`<span class="id-copy"><span class="idc-t">${esc(o.kz_code)}</span>${typeof copyBtn==='function'?copyBtn(o.kz_code,'Скопировать трек-номер'):''}</span>`:'—'}</td>`},
];
// порядок колонок — можно перетаскивать мышкой, запоминаем в браузере
/* ПОРЯДОК И ШИРИНА КОЛОНОК — У КАЖДОГО СОТРУДНИКА СВОИ (userPref, js/01-yadro.js). До входа стоит
   порядок по умолчанию; после входа inbColsSync один раз берёт настройки аккаунта, а если их ещё
   нет — прежний общий порядок из этого браузера (inbColOrder_v2), чтобы привычный вид не пропал. */
function inbColOrderNorm(saved){
  if(!Array.isArray(saved)||!saved.length)return INB_COLUMNS.map(c=>c.key);
  saved=saved.slice();
  // колонку убрали из грида — выбрасываем её из сохранённого порядка, а порядок человеку оставляем
  for(let i=saved.length-1;i>=0;i--)if(!INB_COLUMNS.some(c=>c.key===saved[i]))saved.splice(i,1);
  // появилась новая колонка — ставим её после её соседа слева, а свой порядок человеку оставляем
  INB_COLUMNS.forEach((c,i)=>{if(saved.includes(c.key))return;
    const prev=i?saved.indexOf(INB_COLUMNS[i-1].key):-1;saved.splice(prev+1,0,c.key);});
  return saved;
}
let inbColOrder=INB_COLUMNS.map(c=>c.key);
let _inbColsFor=null;
function inbColsSync(){
  const stamp=((S.me&&S.me.id)||'')+':'+(typeof userPrefsLoaded==='function'&&userPrefsLoaded()?1:0);
  if(_inbColsFor===stamp)return;
  _inbColsFor=stamp;
  const old=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
  let o=typeof userPref==='function'?userPref('inbColOrder'):undefined;
  if(o===undefined)o=old('inbColOrder_v2');
  inbColOrder=inbColOrderNorm(o);
  let w=typeof userPref==='function'?userPref('inbColWidths'):undefined;
  if(w===undefined)w=old('inbColWidths');
  inbColWidths=(w&&typeof w==='object'&&!Array.isArray(w))?w:{};
}
/* Наш статус заказа в «СРА трафике» — колонка inbound_orders.order_status_id (db/85). */
function inbStatusKind(o){return inboundDeliveryType(o)==='mail'?'post':'cpa';}
function inbStatusReady(){return (S.inbound_orders||[]).some(o=>o&&Object.prototype.hasOwnProperty.call(o,'order_status_id'));}
function inbStatusCanEdit(){return isAdmin()||can('ket_orders','edit');}
function inbOrderStatusName(o){const s=o&&o.order_status_id?orderStatusObj(o.order_status_id):null;return s?(s.name||''):'';}
function inbStatusBadgeStyle(so){return `color:${so.color||'var(--muted)'};background:${so.color?(so.color+'1a'):'transparent'};border-color:${so.color||'var(--line)'}`;}
function inbOrderStatusCell(o,col){
  const label='Статус заказа СРА к/с';
  const so=(o.order_status_id&&orderStatusObj(o.order_status_id))||{};
  const badge=`<span class="status-badge" style="${inbStatusBadgeStyle(so)}">${o.order_status_id?esc(so.name||'—'):'— нет —'}</span>`;
  if(!inbStatusReady()||!inbStatusCanEdit())return `<td data-label="${label}"><div class="status-cell">${badge}</div></td>`;
  // список статусов создаётся при наведении на ячейку (inbLazyMake в js/37-cpa.js): со списком
  // в каждой ячейке страница на 2000 строк не открывалась
  return `<td data-label="${label}"><div class="status-cell inb-lz" data-lz="st" title="Изменить статус заказа">${badge}</div></td>`;
}
async function inbSetOrderStatus(sel){
  const o=(S.inbound_orders||[]).find(x=>x.id===sel.dataset.inbstatus);if(!o)return;
  const old=o.order_status_id||null,next=sel.value||null;
  if(old===next)return;
  sel.disabled=true;
  let ok=false,stamp;
  // .select — чтобы отличить запись от молчаливого отказа правила доступа (пустой ответ)
  try{const r=await sb.from('inbound_orders').update({order_status_id:next}).eq('id',o.id).select('id,sent_to_city_at');
    ok=!r.error&&(r.data||[]).length>0;if(ok)stamp=r.data[0].sent_to_city_at;if(r.error)console.error('inb status',r.error);}catch(e){console.error('inb status',e);}
  sel.disabled=false;
  if(!ok){sel.value=old||'';toast('Статус не сохранён — проверьте связь и попробуйте ещё раз');return;}
  o.order_status_id=next;
  if(stamp!==undefined&&stamp!==o.sent_to_city_at){
    o.sent_to_city_at=stamp;
    const tr=sel.closest('tr'),cell=tr&&tr.querySelector('[data-label="Отправлен в нас. пункт получателя"]');
    if(cell)cell.textContent=stamp?fmtDateTime(stamp):'—';
  }
  const so=(next&&orderStatusObj(next))||{};
  logAction('status','inbound_orders',{entity_id:o.id,entity_label:'Заказ СРА '+(o.external_id||''),
    changes:[{field:'order_status_id',label:'Статус заказа',old:(orderStatusObj(old)||{}).name||'—',new:so.name||'—'}]});
  const badge=sel.parentElement.querySelector('.status-badge');
  if(badge){badge.textContent=next?(so.name||'—'):'— нет —';badge.style.cssText=inbStatusBadgeStyle(so);}
  toast('Статус обновлён');
}
function inbColumnsInOrder(){inbColsSync();return inbColOrder.map(k=>INB_COLUMNS.find(c=>c.key===k)).filter(Boolean);}
// ширины столбцов — можно тянуть за правый край мышкой, запоминаем в браузере
const INB_COL_DEFAULT_WIDTHS={address:250,send_status:150,status_kz:170,post_status:170,call_hist:130,district:152,courier_status:170,check_status:170,control_status:170,courier_no:130,pay_date:116,call:72,comment:200,sent_city:190,code:124,external_id:124,partner_ext_id:140,created_at:132,date_delivery:116,client:224,phone:156,city:112,index:96,
  weight:90,amount:110,total:120,delivery:130,ket_delivery:150,shop:170,goods:240,packed_at:132,ket_status:170,return_status:170,calls_total:110,
  calls_today:120,calls_admin:150,logistics_operator:170,logist_admin:170,sender_ip:150,kz_code:150,stock:110,jy_status:180,jy_status_post:180};
let inbColWidths={};
function inbColWidth(key){return inbColWidths[key]||INB_COL_DEFAULT_WIDTHS[key]||140;}
// фильтр по клику на конкретную колонку — {key: текст фильтра}
let inbColFilters={};
function inboundColFiltersActive(){return Object.values(inbColFilters).some(v=>v);}
// текущая открытая функция закрытия попапа (если есть) — единый трекер на весь модуль. Раньше при
// открытии второго фильтра (на другом столбце) первый лишь удалялся из DOM через querySelectorAll,
// но его обработчик на document НЕ снимался и продолжал висеть — на любой следующий клик где угодно
// он срабатывал и перерисовывал весь грид заново (отсюда «кидает в начало» и «поиск работает раз»).
let _inbColFilterClose=null;
// всплывающий фильтр по конкретной колонке — открывается по клику на заголовок столбца.
// Крепится прямо к самому заголовку (position:relative на th + position:absolute на попап) —
// не «улетает» в угол экрана, как было раньше с фиксированными координатами.
function openInboundColFilter(th,key){
  if(_inbColFilterClose){_inbColFilterClose();_inbColFilterClose=null;}
  document.querySelectorAll('.inb-col-filter-pop').forEach(p=>p.remove());
  // «Город» — список городов с галочками и поиск: js/37-cpa.js
  if(key==='city'&&typeof inbCityFilterPop==='function'){inbCityFilterPop(th);return;}
  // «Город доставки» (тип доставки KET) — такой же список с галочками
  // «Тип доставки» — тоже список с галочками: курьерская / почтовая с числом заказов (js/37)
  if(key==='delivery'&&inbDkLock()){toast(inbDkLock()==='courier'?'Вам открыты только курьерские заказы':'Вам открыты только почтовые заказы',3500);return;}
  if(key==='delivery'&&typeof inbDeliveryFilterPop==='function'){inbDeliveryFilterPop(th);return;}
  // «Статус отправки» и «Статус посылки» (статусы KET) — тот же список с галочками, что у кнопок над таблицей
  if((key==='send_status'||key==='status_kz')&&typeof inbKetStatusPop==='function'){inbKetStatusPop(th,key==='send_status'?'status':'statusKz');return;}
  if(key==='ket_delivery'&&typeof inbKetTypeFilterPop==='function'){inbKetTypeFilterPop(th);return;}
  // «Статус проверки» и «Статус контроля» — список статусов с галочками (js/37)
  if((key==='check_status'||key==='control_status')&&typeof inbXStatusPop==='function'){inbXStatusPop(th,key==='check_status'?'check':'control');return;}
  if(key==='post_status'&&typeof inbPostStatusPop==='function'){inbPostStatusPop(th);return;}
  if(key==='sender_ip'&&typeof inbPostIpPop==='function'){inbPostIpPop(th);return;}
  // «Район города» — список районов с галочками (08.12.2026)
  if(key==='district'&&typeof inbDistrictFilterPop==='function'){inbDistrictFilterPop(th);return;}
  // «Партнёр», «Статус курьера», «Курьер», «Админ логистики» — те же окна с галочками, что у кнопок над таблицей
  if(key==='shop'&&typeof inbPartnerPop==='function'){inbPartnerPop(th);return;}
  if(key==='courier_status'&&typeof inbCourierStPop==='function'){inbCourierStPop(th);return;}
  if(key==='courier_no'&&typeof inbCourierNoPop==='function'){inbCourierNoPop(th);return;}
  if(key==='logist_admin'&&typeof inbAdminFilterPop==='function'){inbAdminFilterPop(th);return;}
  // значение колонки считается в браузере — поиска по ней нет (раньше он включал загрузку всей истории)
  if(INB_NOFILTER_COLS[key]){toast('По этой колонке поиска нет — отберите заказы фильтрами над таблицей');return;}
  const col=INB_COLUMNS.find(c=>c.key===key);
  const pop=document.createElement('div');
  pop.className='inb-col-filter-pop';
  if(key==='delivery'){
    // «Тип доставки» — не свободный текст, а выбор из двух вариантов (тот же фильтр, что и в строке фильтров сверху)
    pop.innerHTML=`<div class="inb-col-filter-box">
      <select id="inbColFilterSelect">
        <option value="">Все</option>
        <option value="courier" ${inbFilter.delivery==='courier'?'selected':''}>Курьерская</option>
        <option value="mail" ${inbFilter.delivery==='mail'?'selected':''}>Почтовая</option>
      </select>
    </div>`;
    th.appendChild(pop);
    const sel=pop.querySelector('#inbColFilterSelect');
    sel.focus();
    const applyDelivery=async(val)=>{
      inbFilter.delivery=val;
      await inboundApplyFilterChange();
      drawInboundOrders();
    };
    // единая функция закрытия — вызывается ЛЮБЫМ способом (выбор варианта, клик мимо), всегда
    // снимает и попап, и обработчик на document. Раньше отдельные пути закрытия не всегда снимали
    // обработчик, из-за чего он «зависал» и мешал следующему открытию фильтра.
    let closed=false;
    const close=(apply)=>{
      if(closed)return;closed=true;
      pop.remove();
      document.removeEventListener('click',onDocClick,{capture:true});
      if(_inbColFilterClose===close)_inbColFilterClose=null;
      if(apply)applyDelivery(sel.value);
    };
    function onDocClick(ev){if(!pop.contains(ev.target)&&ev.target!==th)close(true);}
    sel.onchange=()=>close(true);
    document.addEventListener('click',onDocClick,{capture:true});
    _inbColFilterClose=close;
    return;
  }
  pop.innerHTML=`<div class="inb-col-filter-box">
    <input type="text" id="inbColFilterInput" placeholder="${INB_CALLS_COLS[key]?'Число: 0, 2, 2+ (и больше), 1-3':INB_NUM_COLS[key]?'Точная сумма, например 12900':INB_DAY_COLS[key]?'День, например 08.12.2026':'Поиск по «'+esc(col?col.label:'')+'»…'}" value="${esc(inbColFilters[key]||'')}">
    ${inbColFilters[key]?'<button type="button" class="btn sm ghost" id="inbColFilterClear">✕</button>':''}
  </div>`;
  th.appendChild(pop);
  const inp=pop.querySelector('#inbColFilterInput');
  inp.focus();inp.select();
  const apply=async(val)=>{
    // число и день проверяем сразу: непонятный текст база не отберёт
    if(val&&INB_NUM_COLS[key]){const n=inbNumLike(val);if(n==null){toast('Впишите сумму числом, например 12900');return;}val=String(n);}
    if(val&&INB_CALLS_COLS[key]&&!inbCallsCond(val)){toast('Впишите число звонков: 0 — не звонили, 2 — ровно два, 2+ — два и больше, 1-3 — от одного до трёх',6000);return;}
    if(val&&INB_DAY_COLS[key]){const d=inbDayLike(val);if(!d){toast('Впишите день, например 08.12.2026');return;}val=d.slice(8,10)+'.'+d.slice(5,7)+'.'+d.slice(0,4);}
    inbColFilters[key]=val;
    if(!val)delete inbColFilters[key];
    await inboundApplyFilterChange();
    drawInboundOrders();
  };
  // единая функция закрытия — Escape/Enter/крестик/клик мимо все идут через неё, обработчик на
  // document всегда корректно снимается, не остаётся «висеть» до следующего клика
  let closed=false;
  const close=(doApply)=>{
    if(closed)return;closed=true;
    pop.remove();
    document.removeEventListener('click',onDocClick,{capture:true});
    if(_inbColFilterClose===close)_inbColFilterClose=null;
    if(doApply)apply(inp.value.trim());
  };
  function onDocClick(ev){if(!pop.contains(ev.target)&&ev.target!==th)close(true);}
  inp.onkeydown=e=>{if(e.key==='Enter')close(true);if(e.key==='Escape')close(false);};
  const clearBtn=pop.querySelector('#inbColFilterClear');
  if(clearBtn)clearBtn.onclick=()=>{inp.value='';close(true);};
  document.addEventListener('click',onDocClick,{capture:true});
  _inbColFilterClose=close;
}
/* СТРОКА ГРИДА — ОТДЕЛЬНОЙ ФУНКЦИЕЙ (12.12.2026). Жалоба: у администратора логистики «всё зависло» — на странице
   500 заказов, и любое изменение любого из них (курьер поставил статус, пришла синхронизация) перерисовывало
   ВЕСЬ список: 500 строк × 37 колонок, на слабом ноутбуке это секунды, в которые страница не отвечает на
   нажатия. Теперь изменился один заказ — перерисовывается одна его строка (inbRtRowPatch, зовёт applyRealtime
   в js/02). ctx — то, что знает отрисовка списка: есть ли галочки, право удаления, порядок колонок, строки отбора. */
let _inbRowCtx=null,_inbPatchT=0;
function inbRowHtml(o,ctx){
  // пустые ячейки («—») помечаются data-e — в сетке они серые; «⋯» в конце строки открывает
  // меню строки (открыть заказ, удалить) — inbRowMenu в js/37-cpa.js
  // статус курьера с зелёной отметкой (ОПЛ…, ВЫЕЗД ДВАЖДЫ…) — заказ доставлен: строка зелёная целиком
  const _cs=o.courier_status_id&&(S.extraStatuses||[]).find(x=>x.id===o.courier_status_id);
  return `<tr data-inbrow="${o.id}" class="${inbSelected.has(o.id)?'is-sel':''}${_inbOpenRows.has(o.id)?' inb-open':''}${_cs&&_cs.tone==='green'?' inb-done':''}${String(o.send_status==null?'':o.send_status)==='5'?' inb-paid':''}${String(o.send_status==null?'':o.send_status)==='4'?' inb-ref':''}" style="cursor:pointer">
          ${ctx.selOn?`<td class="inb-chk" onclick="event.stopPropagation()"><input type="checkbox" class="inbChk" data-inbchk="${o.id}" ${inbSelected.has(o.id)?'checked':''}></td>`:''}
          ${ctx.cols.map(c=>c.cell(o)).join('').replace(/>—<\/td>/g,' data-e="1">—</td>')}
          <td data-label="" class="cell-actions inb-rowact"><button type="button" class="inb-more" data-inbmore="${o.id}" data-candel="${ctx.admin?1:''}" title="Действия с заказом">⋯</button></td>
          <td data-label="" class="inb-mini">${inbIsPhone()?inbMiniHtml(o):''}</td>
        </tr>`;
}
/* ТАБЛИЦА КУСКАМИ (12.12.2026, вторая жалоба «у администратора логистики зависает»). На странице 500 строк × 36
   колонок — 50 тысяч элементов. Сервер отвечал быстро, а браузер на слабом ноутбуке после каждой отрисовки 5–6 секунд
   раскладывал и рисовал ВСЕ строки, включая те, что далеко за экраном, и потом ещё несколько раз — после каждой
   дорисовки (счётчики звонков, статус оплаты, имена курьеров). В это время страница не отвечала на нажатия.
   Теперь строки лежат кусками по INB_CHUNK: каждый кусок — своя таблица с теми же ширинами колонок в обёртке
   .inb-ck (content-visibility:auto, css/app.css). Кусок за экраном браузер не раскладывает и не рисует, пока до
   него не докрутили; все строки при этом в документе — поиск по странице, «Следующий клиент», галочки работают.
   Высота невидимого куска — оценка (число строк × высота строки) либо то, что кусок занимал при прошлой отрисовке
   той же страницы: иначе после перерисовки список уезжал бы под рукой. На телефоне (карточки) — один кусок, как раньше. */
const INB_CHUNK=50;
let _inbCkMem={key:'',n:[]};
function inbTableW(selOn){return (selOn?48:0)+inbColumnsInOrder().reduce((s,c)=>s+(+inbColWidth(c.key)||0),0)+72;}
try{window.matchMedia('(max-width:760px)').addEventListener('change',()=>{
  // перешли границу «телефон / компьютер»: шапка-карточка строки и нарезка кусками у них разные
  try{if(S.tab==='ket_orders'&&$('inboundTable')&&(typeof inbSub==='undefined'||inbSub==='orders'))drawInboundOrders();}catch(e){}
});}catch(e){}
/* КОМПАКТНАЯ КАРТОЧКА ЗАКАЗА НА ТЕЛЕФОНЕ (просьба владельца 12.12.2026). На узком экране строка таблицы — карточка,
   и в ней стояли все 36 полей заказа подряд: один заказ занимал три экрана. Теперь свёрнутая карточка — только
   главное (номер, сумма, клиент, город и дата доставки, курьер, статусы, «Позвонить» и «Открыть»), а нажатие
   раскрывает все поля, где их можно менять. Ячейка .inb-mini на компьютере скрыта (css), в строке стоит ПОСЛЕДНЕЙ,
   чтобы не сдвигать остальные; на телефоне поднимается наверх через order. Какие карточки раскрыты, помнит
   _inbOpenRows — перерисовка списка их не сворачивает. */
const _inbOpenRows=new Set();
const inbIsPhone=()=>{try{return window.matchMedia('(max-width:760px)').matches;}catch(e){return false;}};
function inbMiniHtml(o){
  const money=v=>Math.round(+v).toLocaleString('ru-RU')+' ₸';
  const tot=o.total_price!=null?o.total_price:o.price;
  const mail=inboundDeliveryType(o)==='mail';
  const dd=typeof inbDeliveryDay==='function'?inbDeliveryDay(o):'';
  const cour=typeof inbCourierLabel==='function'?inbCourierLabel(o.courier_no):(o.courier_no||'');
  const cs=o.courier_status_id&&typeof extraStatusObj==='function'?extraStatusObj(o.courier_status_id):null;
  const sub=[mail?(inbIdx(o)?'индекс '+inbIdx(o):''):(o.city||o.ket_delivery||''),dd?'доставка '+fmtDate(dd):'',cour?'курьер '+cour:''].filter(Boolean);
  const chips=[];
  if(o.send_status!=null&&o.send_status!=='')chips.push(`<span class="inm-chip">${esc(ketSendLabel(o.send_status))}</span>`);
  if(o.status_kz!=null&&o.status_kz!=='')chips.push(`<span class="inm-chip">${esc(ketKzLabel(o.status_kz))}</span>`);
  if(cs)chips.push(`<span class="status-badge" style="${typeof extraStatusStyle==='function'?extraStatusStyle(cs):''}">${esc(cs.name||'')}</span>`);
  // кнопка звонка — та же, что в колонке «Звонок» (один номер звонит сразу, два — спрашивает, на какой)
  const callCol=INB_COLUMNS.find(c=>c.key==='call');
  const call=callCol?callCol.cell(o).replace(/^<td[^>]*>/,'').replace(/<\/td>$/,'').replace(/^—$/,''):'';
  return `<div class="inm-top"><b class="inm-id">${esc(o.code||'—')}</b><span class="pill ${mail?'gold':'moss'}">${esc(inboundDeliveryLabel(o))}</span><span class="inm-sum">${tot!=null?money(tot):'—'}</span></div>
    <div class="inm-name">${esc(o.client||'—')}</div>
    ${sub.length?`<div class="inm-sub">${esc(sub.join(' · '))}</div>`:''}
    ${o.partner_ext_id?`<div class="inm-sub">внешний ID партнёра ${esc(o.partner_ext_id)}</div>`:''}
    ${chips.length?`<div class="inm-chips">${chips.join('')}</div>`:''}
    <div class="inm-act">${call}<button type="button" class="btn sm ghost inm-open" data-inmopen="${o.id}">Открыть</button><button type="button" class="btn sm ghost inm-more" data-inmmore="${o.id}"><span class="inm-more-a">Все поля ▾</span><span class="inm-more-b">Свернуть ▴</span></button></div>`;
}
function inbMiniRefresh(tr){
  const o=(S.inbound_orders||[]).find(x=>x.id===tr.dataset.inbrow),td=tr.querySelector('td.inb-mini');
  if(o&&td)td.innerHTML=inbMiniHtml(o);
}
function inbRowBind(tr,ctx){
  // двойной клик по строке — открыть карточку заказа (одиночный клик по кнопкам/чекбоксу не мешает)
  tr.ondblclick=e=>{
    if(e.target.closest('button,input,select,textarea,a,.inb-lz,.inb-cmt'))return;
    inboundOrderModal(tr.dataset.inbrow);
  };
  // телефон: «Все поля» раскрывает и сворачивает карточку, «Открыть» — карточку заказа; после правки поля в
  // раскрытой карточке её шапка (статусы, курьер, сумма) перечитывается из памяти
  tr.onclick=e=>{
    const t=e.target;if(!t||!t.closest)return;
    if(t.closest('[data-inmopen]')){e.stopPropagation();inboundOrderModal(tr.dataset.inbrow);return;}
    const more=t.closest('[data-inmmore]');
    const mini=t.closest('td.inb-mini');
    if(!more&&!(mini&&inbIsPhone()&&!t.closest('button,a,input,select,textarea')))return;
    const id=tr.dataset.inbrow,open=!tr.classList.contains('inb-open');
    tr.classList.toggle('inb-open',open);
    if(open)_inbOpenRows.add(id);else{_inbOpenRows.delete(id);inbMiniRefresh(tr);}
  };
  tr.addEventListener('change',()=>{if(inbIsPhone())setTimeout(()=>{if(tr.isConnected)inbMiniRefresh(tr);},700);});
  const c=ctx.selOn?tr.querySelector('.inbChk'):null;
  if(c)c.onchange=()=>{
    const id=c.dataset.inbchk;
    if(c.checked)inbSelected.add(id);else{inbSelected.delete(id);inbSelectAll=false;}
    const trSel=c.closest('tr');if(trSel)trSel.classList.toggle('is-sel',c.checked);   // подсветка выбранной строки
    updateInbAllChk(ctx.rows);
    if(typeof inbUpdateActBtn==='function')inbUpdateActBtn();
  };
}
// заказ на странице изменил кто-то другой — перерисовываем только его строку. true — строка обновлена (или её
// сейчас правят и трогать нельзя), false — строки на экране нет или что-то не так: тогда список рисуется целиком, как раньше
function inbRtRowPatch(id){
  try{
    const ctx=_inbRowCtx,box=$('inboundTable');
    if(!ctx||!box||S.tab!=='ket_orders'||(typeof inbSub!=='undefined'&&inbSub!=='orders'))return false;
    const o=(S.inbound_orders||[]).find(x=>x.id===id);if(!o)return false;
    let tr=null;
    for(const x of box.querySelectorAll('tr[data-inbrow]'))if(x.dataset.inbrow===String(id)){tr=x;break;}
    if(!tr)return false;
    // человек сейчас работает в этой строке (открыт список статуса, пишет комментарий) — не трогаем:
    // в памяти заказ уже свежий, строка обновится при следующей отрисовке
    const ae=document.activeElement;
    if(ae&&ae!==document.body&&tr.contains(ae))return true;
    const tb=document.createElement('tbody');tb.innerHTML=inbRowHtml(o,ctx);
    const nt=tb.firstElementChild;if(!nt)return false;
    if(tr.classList.contains('inb-calling'))nt.classList.add('inb-calling');   // по этому заказу сейчас звонят
    tr.replaceWith(nt);inbRowBind(nt,ctx);
    // счётчики звонков и статус оплаты Pay в новой строке — из памяти; одним проходом на пачку изменений
    clearTimeout(_inbPatchT);
    _inbPatchT=setTimeout(()=>{try{
      if(S.tab!=='ket_orders')return;
      if(typeof inbCallsLoad==='function')inbCallsLoad();
      if(typeof kpsLoad==='function')kpsLoad('cpa',$('inboundTable'));
    }catch(e){}},600);
    return true;
  }catch(e){console.error('inbRtRowPatch',e);return false;}
}
function drawInboundOrders(){
  if(typeof inbSub!=='undefined'&&inbSub==='cityadm'&&typeof inbCityAdminsRender==='function'){inbCityAdminsRender();return;}
  // вкладка «Операторы»: кто на линии и предиктивный обзвон (07.12.2026) — только тем, кому открыт обзвон
  if(typeof inbSub!=='undefined'&&inbSub==='gc'){if(typeof gcabCan==='function'&&gcabCan()){renderCityCab();return;}inbSub='orders';}
  if(typeof inbSub!=='undefined'&&inbSub==='ops'){if(typeof inbOpsCan==='function'&&inbOpsCan()){inbOpsRender();return;}inbSub='orders';}
  inbColsSync();     // свой порядок и ширина колонок сотрудника
  inbDkEnforce();    // открыт один тип доставки — фильтр «Тип доставки» всегда равен ему
  // если попап фильтра по столбцу ещё «числится» открытым (например, перерисовка вызвана не через
  // штатное закрытие попапа) — сначала аккуратно закрываем его, чтобы не остался висеть обработчик
  // на document, который иначе будет мешать следующему открытию/закрытию
  // окно фильтра с галочками (sticky) перерисовку переживает: отметили статус — отбор применился, окно открыто,
  // можно отмечать дальше (жалоба владельца 07.12.2026: «нажимаешь одну — он закрывает фильтр»)
  if(_inbColFilterClose&&!_inbColFilterClose.sticky){const c=_inbColFilterClose;_inbColFilterClose=null;try{c(false);}catch(e){}}
  /* ПЕРЕРИСОВКА НЕ СБРАСЫВАЕТ ПРОКРУТКУ (жалоба владельца 02.12.2026: «ищешь по столбцу или
     меняешь его ширину — кидает в начало»). Грид рисуется заново целиком, и таблица
     возвращалась к первому столбцу, а страница — наверх. Запоминаем оба положения до
     отрисовки и возвращаем после; если раздел только открыли, запоминать нечего. */
  const _keepBox=$('inboundTable');
  const _keepX=_keepBox?_keepBox.scrollLeft:0,_keepY=_keepBox?window.scrollY:-1;
  // высоты кусков таблицы до перерисовки — чтобы та же страница после неё заняла ровно то же место
  const _ckOldH=_keepBox?[..._keepBox.querySelectorAll('.inb-ck')].map(e=>e.offsetHeight):[];
  if(typeof inbHiddenClear==='function')inbHiddenClear();      // фильтры, скрытые сотруднику, заодно сбрасываются
  refreshInboundLookups();
  const anyFilter=inboundHasActiveFilters()||inboundColFiltersActive();
  // если единственный активный фильтр — диапазон дат (без остальных полей, без фильтров по
  // столбцу) — можно оставаться в быстром постраничном режиме, сервер сам применит эти границы
  const dateOnlyFilter=inboundOnlyDateFilterActive()&&!inboundColFiltersActive();
  // Быстрый постраничный режим держится теперь не на «фильтров нет» и не только на диапазоне
  // дат: почти всё, что вводит пользователь, умеет посчитать база. Полная загрузка нужна лишь
  // для того, что запросом не выразить (см. inboundNeedsFullLoad).
  const bulkOn=typeof inbBulkOn==='function'&&inbBulkOn();
  const lazy=!S.inbound_full_loaded&&!inboundNeedsFullLoad()&&!bulkOn;
  const list=S.inbound_orders||[]; // в быстром режиме — только текущая страница; иначе — весь (отфильтрованный по дате) набор
  const allRows=lazy?list:filteredInbound();
  const totalCount=lazy?_inboundCounts.total:allRows.length;
  const courierCount=lazy?_inboundCounts.courier:allRows.filter(o=>inboundDeliveryType(o)==='courier').length;
  const mailCount=lazy?_inboundCounts.mail:allRows.filter(o=>inboundDeliveryType(o)==='mail').length;
  // пагинация — как в «Заказах» и «Заявках на забор»
  const totalPages=Math.max(1,Math.ceil(totalCount/inbPerPage));
  if(inbPage>totalPages)inbPage=totalPages;
  if(inbPage<1)inbPage=1;
  const startIdx=(inbPage-1)*inbPerPage;
  const rows=lazy?allRows:allRows.slice(startIdx,startIdx+inbPerPage); // в быстром режиме страница уже готова с сервера
  const admin=isAdmin()||can('ket_orders','delete');
  // галочки нужны и для рассылки с присвоением ИП, а не только для удаления
  const selOn=typeof inbCanSelect==='function'?inbCanSelect():admin;
  if(inbSelectAll)allRows.forEach(o=>inbSelected.add(o.id));
  const colCount=inbColumnsInOrder().length+1+(selOn?1:0);
  // всё, что нужно одной строке: по нему же строка перерисовывается отдельно, когда заказ изменил кто-то другой (inbRtRowPatch)
  const _rowCtx=_inbRowCtx={selOn,admin,cols:inbColumnsInOrder(),rows:allRows,page:rows};
  // строки — кусками по INB_CHUNK (см. выше); на телефоне один кусок
  const _phone=inbIsPhone();
  const _cks=[];
  if(_phone||rows.length<=INB_CHUNK)_cks.push(rows);else for(let i=0;i<rows.length;i+=INB_CHUNK)_cks.push(rows.slice(i,i+INB_CHUNK));
  const _ckKey=[inbPage,inbPerPage,_phone?'m':'d',rows.length].join('|');
  const _ckSame=_inbCkMem.key===_ckKey;
  const _ckH=i=>{
    const n=_cks[i].length;
    if(_ckSame&&_inbCkMem.n[i]===n&&_ckOldH[i]>0)return _ckOldH[i];
    return n*60+(i===0?52:0);
  };
  _inbCkMem={key:_ckKey,n:_cks.map(p=>p.length)};
  const _cg=`<colgroup>${selOn?'<col style="width:48px">':''}${inbColumnsInOrder().map(c=>`<col style="width:${inbColWidth(c.key)}px">`).join('')}<col style="width:72px"></colgroup>`;
  // итоги «Сумма» и «Сумма итого» под таблицей — по странице и по всему отбору (inbTotalsHtml, js/37)
  const _sum=typeof inbTotalsHtml==='function'?inbTotalsHtml(rows,allRows,lazy,totalCount,selOn):{foot:'',bar:'',need:false};
  // касса выкупа: отобраны оплаченные статусы курьера — суммы стоят в синей плашке, строк итогов под таблицей нет
  const _ks=!bulkOn&&typeof inbKassaOn==='function'&&inbKassaOn();
  if(_ks){_sum.foot='';_sum.bar='';}
  $('main').innerHTML=`
    ${typeof inbTopHtml==='function'?inbTopHtml({label:bulkOn?'Найдено по списку':inbHeroLabel(),total:totalCount||0,shown:rows.length,
        courier:courierCount||0,mail:mailCount||0,sum:_sum}):moduleHead({title:'Fullfilment',
      lead:typeof ordersViewSwitch==='function'?ordersViewSwitch(false):'',
      // выгрузка в Excel, накладные и бланки с 02.12.2026 — в меню «⚙ Действие» (inbActHtml, js/37-cpa.js)
      actions:'',
      // Главное число — сегодняшние заказы: раздел смотрят по ходу дня. «Всего в системе»
      // убрано по просьбе владельца 02.12.2026.
      hero:{k:bulkOn?'Найдено по списку':inbHeroLabel(),v:(totalCount||0).toLocaleString('ru-RU')},
      stats:_ks?inbKassaStats(_sum):[{v:(courierCount||0).toLocaleString('ru-RU'),k:'курьерских'},
        {v:(mailCount||0).toLocaleString('ru-RU'),k:'почтовых'}]})}
    ${typeof inbSubTabsHtml==='function'?inbSubTabsHtml():''}
    <div class="panel inb2">
      <div class="panel-head"><h2>Список заказов</h2><span class="count">${anyFilter?(allRows.length+' / '+totalCount):totalCount}</span>
        </div>
        ${bulkOn&&typeof inbBulkBarHtml==='function'?inbBulkBarHtml():''}
        ${(lazy&&!inbFilter.dateFrom&&!inbFilter.dateTo&&(inbFilter.delFrom||inbFilter.delTo||inbFilter.payFrom||inbFilter.payTo))?'<div class="hint" style="margin:0 20px 8px;color:var(--muted)">Показаны заказы с выбранной датой доставки или оплаты — дата добавления любая</div>'
          :(lazy&&!bulkOn&&!inbFilter.dateFrom&&!inbFilter.dateTo&&inbSearchAllDates())?'<div class="hint" style="margin:0 20px 8px;color:var(--muted)">Поиск идёт по заказам за все даты. Нужен период — задайте «Добавлен: с — по»</div>'
          :(lazy&&!inbFilter.dateFrom&&!inbFilter.dateTo&&inbPartnerExtList().length)?'<div class="hint" style="margin:0 20px 8px;color:var(--muted)">Поиск по внешнему ID партнёра идёт по заказам за все даты</div>'
          :(lazy&&!inbFilter.dateFrom&&!inbFilter.dateTo&&inbCourierNoAllDates())?'<div class="hint" style="margin:0 20px 8px;color:var(--muted)">Показаны все заказы выбранных курьеров — дата добавления любая</div>'
          :(lazy&&!inbFilter.dateFrom&&!inbFilter.dateTo&&(inbOrderStatusPicked().length||inbKetPicked('status').length||inbKetPicked('statusKz').length))?'<div class="hint" style="margin:0 20px 8px;color:var(--muted)">Показаны заказы с выбранным статусом за все даты — дата добавления любая. Нужен период — задайте «Добавлен: с — по»</div>':''}
      ${/* ФИЛЬТРЫ ПО СЕТКЕ (макет владельца 02.12.2026): строка поиска с кнопками, пять равных
          ячеек, три равные группы дат, ряд быстрых кнопок. Только вёрстка — id полей и обработчики
          прежние. Стили — .inb2 / .inbf в конце css/app.css. */''}
      ${/* «Предиктивный обзвон» и полоса операторов переехали на вкладку «Операторы» (inbOpsRender, js/37); здесь осталась только полоса паузы самого оператора обзвона */''}
      ${typeof cdOpBarHtml==='function'?cdOpBarHtml():''}
      ${typeof inbPartBarHtml==='function'?inbPartBarHtml():''}
      <div class="inbf">
      <div class="inbf-top">
        <input class="search" id="inbq" placeholder="Поиск: ID, трек, ФИО, телефон… можно списком через пробел или запятую, хоть тысячу" value="${esc(inbFilter.q)}">
        ${typeof inbActHtml==='function'?inbActHtml():''}
      </div>
      <div class="hint" id="inbqHint" style="display:none;margin:-10px 0 -4px">Наберите от ${INB_Q_MIN_DIGITS} цифр или нажмите Enter — тогда начнётся поиск.</div>
      <div class="inbf-grid">
        <button type="button" id="inbpartner" class="inbf-pick${inbPartnerPicked().length?' on':''}" title="Партнёр: можно отметить нескольких">${esc(typeof inbPartnerLabel==='function'?inbPartnerLabel():'Все партнёры')}</button>
        <select id="inbdelivery"><option value="">Все типы доставки</option>
          <option value="courier" ${inbFilter.delivery==='courier'?'selected':''}>Курьерская</option>
          <option value="mail" ${inbFilter.delivery==='mail'?'selected':''}>Почтовая</option></select>
${INB_ORDER_STATUS_ON?`<button type="button" id="inborderstatus" class="inbf-pick${inbOrderStatusPicked().length?' on':''}" title="Наш статус заказа: курьерские и почтовые вместе. Можно отметить несколько; заказы показываются за все даты">${esc(typeof inbOrderStatusLabel==='function'?inbOrderStatusLabel():'Статус заказа СРА к/с: все')}</button>`:''}
        <button type="button" id="inbsendstatus" class="inbf-pick${inbKetPicked('status').length?' on':''}" title="Статус отправки — тот же, что в панели KET. Можно отметить несколько; заказы показываются за все даты">${esc(typeof inbKetStatusLabel==='function'?inbKetStatusLabel('status'):'Статус отправки: все')}</button>
        <button type="button" id="inbkzstatus" class="inbf-pick${inbKetPicked('statusKz').length?' on':''}" title="Статус посылки — тот же, что в панели KET. Можно отметить несколько; заказы показываются за все даты">${esc(typeof inbKetStatusLabel==='function'?inbKetStatusLabel('statusKz'):'Статус посылки: все')}</button>
        <button type="button" id="inbketcity" class="inbf-pick${((inbFilter.ketTypes||[]).length||inbColFilters.ket_delivery)?' on':''}" title="Город доставки (тип доставки KET): можно отметить несколько">${esc(typeof inbKetCityLabel==='function'?inbKetCityLabel():'Город доставки: все')}</button>
        <button type="button" id="inbcourierstatus" class="inbf-pick${inbCourierStPicked().length?' on':''}" title="Статус курьера (справочник в «Настройках»): можно отметить несколько">${esc(typeof inbCourierStLabel==='function'?inbCourierStLabel():'Статус курьера: все')}</button>
        <button type="button" id="inbcourierno" class="inbf-pick${inbCourierNoPicked().length?' on':''}" title="Курьеры: можно отметить несколько — покажутся все их заказы за любые даты">${esc(typeof inbCourierNoLabel==='function'?inbCourierNoLabel():'Курьер: все')}</button>
        <button type="button" id="inbkps" class="inbf-pick${inbFilter.kps?' on':''}" title="Статус оплаты Pay — последний счёт Kaspi по заказу: можно отметить несколько">${esc(typeof kpsFilterLabel==='function'?kpsFilterLabel(inbKpsPicked()):'Статус оплаты Pay: все')}</button>
        <button type="button" id="inbpostip" class="inbf-pick${inbPostIpPicked().length?' on':''}" title="ИП для Почты (отправитель): можно отметить несколько, есть «ИП не указан»">${esc(typeof inbPostIpLabel==='function'?inbPostIpLabel():'ИП для Почты: все')}</button>
        <button type="button" id="inbadmin" class="inbf-pick${(inbFilter.admins||[]).length?' on':''}" title="Админ логистики: можно отметить несколько">${esc(typeof inbAdminFilterLabel==='function'?inbAdminFilterLabel():'Админ логистики: все')}</button>
        <input id="inbpartnerext" class="inb-fpe${inbPartnerExtList().length?' on':''}" placeholder="Внешний ID партнёра" title="Внешний ID заказа у партнёра: можно несколько через пробел или запятую. Ищет по всем датам, применяется по Enter" value="${esc(inbFilter.partnerExt||'')}">
      </div>
      <div class="inb-dr-row">${['add','del','pay'].map(k=>{const v=inbDrValue(k);
        return `<button type="button" class="inb-dr${v.on?' on':''}" data-dr="${k}" title="${esc(v.title)}"><span class="inb-dr-ic" aria-hidden="true"></span><span class="inb-dr-k">${esc(v.name)}</span><span class="inb-dr-v">${esc(v.text)}</span>${v.on&&k!=='add'?'<span class="inb-dr-x" data-drx="'+k+'" title="Снять">×</span>':''}</button>`;}).join('')}
        <label class="inb-ontoday${inbOnDeliveryToday()?' on':''}" title="Курьерские · статус отправки «Отправлен» · статус посылки «На доставку» · дата доставки сегодня"><input type="checkbox" id="inbontoday" ${inbOnDeliveryToday()?'checked':''}> На доставке сегодня</label>
        <button class="btn ghost sm" id="inbclear" title="Снять все фильтры и показать все заказы">× Сбросить</button>
      </div>
      </div>
      ${/* ТАБЛИЦА С ПОЛНОЙ СЕТКОЙ (макет, вариант A). Обёртка нужна ради скруглённой рамки и тени
          справа — подсказки, что таблица прокручивается вбок; сам прокручиваемый блок прежний. */''}
      <div class="inb2-tablewrap" id="inbTableWrap">
      <div class="table-scroll" id="inboundTable"><div class="inb-chunks" style="--inb-w:${inbTableW(selOn)}px"><div class="inb-ck" style="contain-intrinsic-block-size:auto ${_ckH(0)}px"><table class="resp-table inb-table">${_cg}<thead><tr>
        ${selOn?'<th class="inb-chk" style="width:48px"><input type="checkbox" id="inbChkAll" title="Выбрать все"></th>':''}
        ${inbColumnsInOrder().map(c=>{const active=c.key==='delivery'?!!inbFilter.delivery:c.key==='city'?!!(inbColFilters.city||(inbFilter.cities||[]).length):c.key==='send_status'?!!inbFilter.status:c.key==='status_kz'?!!inbFilter.statusKz:c.key==='ket_delivery'?!!(inbColFilters.ket_delivery||(inbFilter.ketTypes||[]).length):c.key==='check_status'?!!(inbColFilters.check_status||inbXPicked('check').length):c.key==='control_status'?!!(inbColFilters.control_status||inbXPicked('control').length):c.key==='post_status'?!!inbPostPicked().length:c.key==='sender_ip'?!!inbPostIpPicked().length:c.key==='district'?!!(inbColFilters.district||inbDistrictPicked().length):c.key==='shop'?!!(inbColFilters.shop||inbFilter.partner):c.key==='courier_status'?!!(inbColFilters.courier_status||inbFilter.courierStatus):c.key==='courier_no'?!!(inbColFilters.courier_no||String(inbFilter.courierNo||'').trim()):c.key==='logist_admin'?!!(inbColFilters.logist_admin||(inbFilter.admins||[]).length):!!inbColFilters[c.key];
          return `<th draggable="true" class="inb-th ${active?'inb-th-filtered':''}" data-colkey="${c.key}" title="Перетащите, чтобы переставить · нажмите, чтобы найти по столбцу · стрелки — сортировка">${esc(c.label)}${active?' 🔎':''}${inbSortBtn(c.key)}<span class="inb-col-resize" data-inbresize="${c.key}"></span></th>`;}).join('')}
        <th></th>
      </tr></thead><tbody>
      ${rows.length?_cks[0].map(o=>inbRowHtml(o,_rowCtx)).join(''):`<tr><td colspan="${colCount}"><div class="empty"><div class="big">${list.length?'Ничего не найдено':'Пока нет заказов из KET'}</div>${list.length?'Измените фильтры.':'Заказы появятся здесь, когда KET начнёт их присылать.'}</div></td></tr>`}
      </tbody>${_cks.length<2?_sum.foot:''}</table></div>${_cks.slice(1).map((part,j)=>`<div class="inb-ck" style="contain-intrinsic-block-size:auto ${_ckH(j+1)}px"><table class="resp-table inb-table">${_cg}<tbody>${part.map(o=>inbRowHtml(o,_rowCtx)).join('')}</tbody>${j===_cks.length-2?_sum.foot:''}</table></div>`).join('')}</div></div>${_sum.bar}
      </div>
    </div>`;
  $('main').querySelectorAll('[data-inbdel]').forEach(b=>b.onclick=()=>delInboundOrder(b.dataset.inbdel));
  // двойной клик по строке — открыть карточку заказа (одиночный клик по кнопкам/чекбоксу не мешает)
  $('main').querySelectorAll('[data-inbstatus]').forEach(sel=>sel.onchange=()=>inbSetOrderStatus(sel));
  // район, статусы курьера / проверки / контроля, номер курьера — js/37-cpa.js
  if(typeof inbBindCells==='function')inbBindCells();
  if(typeof cdBind==='function')cdBind();
  if(typeof inbHiddenDom==='function')inbHiddenDom();
  if(inbDkLock()&&$('inbdelivery'))$('inbdelivery').style.display='none';   // тип доставки задан карточкой сотрудника
  if(typeof inbCallsLoad==='function')inbCallsLoad();
  if(typeof kpsLoad==='function')kpsLoad('cpa',$('inboundTable'));
  if(_sum.need&&typeof inbSumsLoad==='function')inbSumsLoad(totalCount);
  ketHiddenLoad();
  // двойной клик по строке и галочка — inbRowBind (он же привязывает строку, перерисованную отдельно)
  $('main').querySelectorAll('[data-inbrow]').forEach(tr=>inbRowBind(tr,_rowCtx));
  if(selOn){
    const chkAll=$('inbChkAll');
    if(chkAll)chkAll.onchange=async e=>{
      /* «ВЫБРАТЬ ВСЕ» — ЭТО ВСЕ ЗАКАЗЫ ПО ОТБОРУ, А НЕ СТРАНИЦА (просьба владельца 05.12.2026). В быстром
         режиме в памяти лежит одна страница, поэтому номера остальных заказов дочитываются из базы тем же
         фильтром (inbSelectAllPages, js/37). Снятие галочки снимает все отметки, на всех страницах. */
      if(e.target.checked){
        if(lazy&&totalCount>allRows.length&&typeof inbSelectAllPages==='function'){
          chkAll.disabled=true;
          await inbSelectAllPages(totalCount);
        }else{inbSelectAll=true;allRows.forEach(o=>inbSelected.add(o.id));}
      }else{inbSelectAll=false;inbSelected.clear();}
      drawInboundOrders();
    };
    updateInbAllChk(allRows);
  }
  // «Исключить партнёров» и меню «Действие» — js/37-cpa.js
  if(typeof inbBindActions==='function')inbBindActions();
  // объявлена ЗДЕСЬ, а не внутри блока ниже: её зовёт и окно периода «Добавлен» дальше по функции. Объявленная
  // через const внутри блока, она там была не видна — выбор «Сегодня» в окне падал с ошибкой и фильтр оставался прежним
  let goToday=null;
  {
  // список, с которым работают массовые действия: приоритет — отмеченные галочкой, иначе — весь текущий фильтр
  // отмеченные на других страницах дочитываются из базы (inbSelectedRowsFull, js/37) — выгрузка и печать
  // идут по ВСЕМ отмеченным, а не только по тем, что на экране
  const inboundActionList=async()=>{
    if(!inbSelected.size)return filteredInbound();
    const here=allRows.filter(o=>inbSelected.has(o.id));
    if(here.length>=inbSelected.size||typeof inbSelectedRowsFull!=='function')return here;
    try{return await inbSelectedRowsFull();}
    catch(e){toast('Не удалось прочитать отмеченные заказы с других страниц — берём только те, что на экране',6000);return here;}
  };
  if($('inbPrintLabels'))$('inbPrintLabels').onclick=async()=>{
    const mailOnly=(await inboundActionList()).filter(o=>inboundDeliveryType(o)==='mail');
    if(!mailOnly.length){toast(inbSelected.size?'Среди отмеченных нет почтовых заказов':'Нет почтовых заказов по текущим фильтрам');return;}
    // кнопка теперь в меню «Действие»: меню закрываем, а ход показываем тостом — надписи на кнопке не видно
    if(typeof inbActClose==='function')inbActClose();
    toast(`Готовим бланки: ${mailOnly.length}…`,4000);
    const btn=$('inbPrintLabels');const origLabel=btn.textContent;btn.disabled=true;btn.textContent='Готовим PDF…';
    try{await printInboundMailLabelsPdf(mailOnly);}
    catch(e){console.error(e);toast('Не удалось сформировать бланки: '+(e&&e.message||e));}
    finally{btn.disabled=false;btn.textContent=origLabel;}
  };
  goToday=async()=>{
    const btn=$('inbToday');if(btn)btn.disabled=true;
    // «Сегодня» и «Все даты» выходят из поиска по списку: он искал по всем датам и своим набором
    if(typeof inbBulkOn==='function'&&inbBulkOn()){inbBulkLeave();inbFilter.q='';}
    const gen=++_inbLoadGen;
    _inboundTodayOnly=false;_inbAddAny=false;S.inbound_full_loaded=false;_inboundPageCache.clear();   // вид по умолчанию: последние 30 дней
    inbFilter.dateFrom='';inbFilter.dateTo='';inbPage=1;
    try{const [,pg]=await Promise.all([loadInboundCounts(gen),loadInboundPage(1)]);
      if(gen===_inbLoadGen){S.inbound_orders=pg.orders;S.inbound_items=pg.items;}}
    catch(e){}
    finally{if(btn)btn.disabled=false;drawInboundOrders();}
  };
  if($('inbToday'))$('inbToday').onclick=goToday;
  if($('inbAllDates'))$('inbAllDates').onclick=async()=>{
    const btn=$('inbAllDates');btn.disabled=true;btn.textContent='Загружаем всю историю…';
    _inboundTodayOnly=false;
    if(typeof inbBulkOn==='function'&&inbBulkOn()){inbBulkLeave();inbFilter.q='';}
    ++_inbLoadGen;
    try{const ok=await loadInbound({full:true});inbPage=1;drawInboundOrders();if(ok)toast('Загружена вся история');}
    finally{if(btn){btn.disabled=false;btn.textContent='Все даты';}}
  };
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
  if($('inbUnmatched'))$('inbUnmatched').onclick=async()=>{
    const btn=$('inbUnmatched');
    const origText=btn.textContent;
    btn.disabled=true;btn.textContent='⏳ Проверяем…';
    try{await inboundUnmatchedModal();}
    finally{if(btn){btn.disabled=false;btn.textContent=origText;}}
  };
  if($('inbExportXlsx'))$('inbExportXlsx').onclick=async()=>{if(typeof inbActClose==='function')inbActClose();exportInboundToExcel(await inboundActionList());};
  // «Выгрузка реестра курьерской доставки» (08.12.2026): архив-папка — накладные, реестр заказов, реестр товара (js/45)
  if($('inbCourierReg'))$('inbCourierReg').onclick=async()=>{if(typeof inbActClose==='function')inbActClose();inbCourierRegistry(await inboundActionList());};
  // «Упаковочный лист» отдельным файлом (15.12.2026, js/45)
  if($('inbActPack'))$('inbActPack').onclick=async()=>{if(typeof inbActClose==='function')inbActClose();inbPackListDownload(await inboundActionList());};
  // «Провести в „Движение денежных средств“» (08.12.2026, js/51) — только администратор
  if($('inbActFin'))$('inbActFin').onclick=()=>{if(typeof inbActClose==='function')inbActClose();finPostFromInbound(inboundActionList);};
  if($('inbPrintWaybills'))$('inbPrintWaybills').onclick=async()=>{
    const courierOnly=(await inboundActionList()).filter(o=>inboundDeliveryType(o)==='courier');
    if(!courierOnly.length){toast(inbSelected.size?'Среди отмеченных нет курьерских заказов':'Нет курьерских заказов по текущим фильтрам');return;}
    if(typeof inbActClose==='function')inbActClose();
    toast(`Готовим накладные: ${courierOnly.length}…`,4000);
    const btn=$('inbPrintWaybills');const origLabel=btn.textContent;btn.disabled=true;btn.textContent='Готовим PDF…';
    try{await printInboundWaybillsPdf(courierOnly);}
    catch(e){console.error(e);toast('Не удалось сформировать накладные: '+(e&&e.message||e));}
    finally{btn.disabled=false;btn.textContent=origLabel;}
  };
  }
  renderInboundPager(totalCount,totalPages,startIdx,rows.length);
  // полоса прокрутки вбок у нижнего края окна — js/37-cpa.js
  {const tb=$('inboundTable');if(tb&&_keepX)tb.scrollLeft=_keepX;
    if(_keepY>=0&&Math.abs(window.scrollY-_keepY)>1)window.scrollTo(0,_keepY);}
  if(typeof inbHScrollSetup==='function')inbHScrollSetup();
  /* ПОИСК «ПИСАЛ НЕКОРРЕКТНО» (жалоба владельца 03.12.2026). Раздел перерисовывался на КАЖДУЮ
     букву, причём после ответа базы: к этому времени человек успевал набрать ещё две-три, а
     курсор возвращался туда, где стоял в момент первой, — буквы вставали в середину слова.
     Теперь: (1) ждём 350 мс тишины после последней буквы; (2) рисует только ПОСЛЕДНИЙ запрос —
     устаревший ответ экран не трогает; (3) место курсора берётся прямо перед отрисовкой. */
  const redraw=async()=>{
    const seq=++_inbRedrawSeq;
    await inboundApplyFilterChange();
    if(seq!==_inbRedrawSeq)return;
    const active=document.activeElement;const fid=active&&active.id;
    const a=active&&active.selectionStart,b=active&&active.selectionEnd;
    drawInboundOrders();
    if(fid){const el=$(fid);if(el){el.focus();try{el.setSelectionRange(a,b==null?a:b);}catch(e){}}}
  };
  if($('inbq')){
    // короткий кусок цифр во время набора не ищем (inbQHold); подсказка под строкой говорит, чего ждём
    const qHint=on=>{const h=$('inbqHint');if(h)h.style.display=on?'':'none';};
    $('inbq').oninput=e=>{clearTimeout(_inbQTimer);const v=e.target.value;
      if(inbQHold(v)){qHint(v!==inbFilter.q);return;}
      qHint(false);inbFilter.q=v;_inbQTimer=setTimeout(redraw,350);};
    $('inbq').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(_inbQTimer);qHint(false);inbFilter.q=e.target.value;redraw();}};
    // ушли из поля с набранным, но не искавшимся значением — ищем: иначе следующая перерисовка молча стёрла бы набранное
    $('inbq').onchange=e=>{if(e.target.value!==inbFilter.q){clearTimeout(_inbQTimer);qHint(false);inbFilter.q=e.target.value;redraw();}};
  }
  // Столбец из Excel вставляется в строку поиска без переносов — значения слиплись бы, а ФИО
  // с пробелами нельзя было бы отличить друг от друга. Переносы строк заменяем запятыми.
  if($('inbq'))$('inbq').onpaste=e=>{
    const txt=(e.clipboardData||window.clipboardData).getData('text')||'';
    if(!/[\r\n]/.test(txt))return;
    e.preventDefault();
    const el=e.target,ins=txt.split(/[\r\n]+/).map(s=>s.trim()).filter(Boolean).join(', ');
    const a=el.selectionStart!=null?el.selectionStart:el.value.length,b=el.selectionEnd!=null?el.selectionEnd:a;
    el.value=el.value.slice(0,a)+ins+el.value.slice(b);
    clearTimeout(_inbQTimer);inbFilter.q=el.value;redraw();
  };
  if($('inbpartner'))$('inbpartner').onclick=e=>{e.stopPropagation();if(typeof inbPartnerPop==='function')inbPartnerPop(e.currentTarget);};
  if($('inbdelivery'))$('inbdelivery').onchange=e=>{inbFilter.delivery=e.target.value;redraw();};
  if($('inborderstatus'))$('inborderstatus').onclick=e=>{e.stopPropagation();if(typeof inbOrderStatusPop==='function')inbOrderStatusPop(e.currentTarget);};
  if($('inbsendstatus'))$('inbsendstatus').onclick=e=>{e.stopPropagation();if(typeof inbKetStatusPop==='function')inbKetStatusPop(e.currentTarget,'status');};
  if($('inbkzstatus'))$('inbkzstatus').onclick=e=>{e.stopPropagation();if(typeof inbKetStatusPop==='function')inbKetStatusPop(e.currentTarget,'statusKz');};
  if($('inborderstatuspost'))$('inborderstatuspost').onchange=e=>{inbFilter.orderStatusPost=e.target.value;redraw();};
  if($('inbcourierstatus'))$('inbcourierstatus').onclick=e=>{e.stopPropagation();if(typeof inbCourierStPop==='function')inbCourierStPop(e.currentTarget);};
  // номер курьера — по Enter или уходу из поля, а не на каждую цифру: каждое изменение это запрос к базе
  if($('inbketcity'))$('inbketcity').onclick=e=>{e.stopPropagation();if(typeof inbKetTypeFilterPop==='function')inbKetTypeFilterPop(e.currentTarget);};
  if($('inbadmin'))$('inbadmin').onclick=e=>{e.stopPropagation();if(typeof inbAdminFilterPop==='function')inbAdminFilterPop(e.currentTarget);};
  if($('inbpostip'))$('inbpostip').onclick=e=>{e.stopPropagation();if(typeof inbPostIpPop==='function')inbPostIpPop(e.currentTarget);};
  if($('inbkps'))$('inbkps').onclick=e=>{e.stopPropagation();if(typeof inbKpsPop==='function')inbKpsPop(e.currentTarget);};
  if($('inbcourierno'))$('inbcourierno').onclick=e=>{e.stopPropagation();if(typeof inbCourierNoPop==='function')inbCourierNoPop(e.currentTarget);};
  if($('inbpartnerext')){const pe=$('inbpartnerext');
    pe.onpaste=()=>setTimeout(()=>{pe.value=pe.value.replace(/[\r\n\t]+/g,' ');},0);
    pe.onchange=e=>{const v=e.target.value.trim();if(v===String(inbFilter.partnerExt||''))return;inbFilter.partnerExt=v;redraw();};
    pe.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();pe.blur();}};}
  if($('inbdatefrom'))$('inbdatefrom').onchange=e=>{inbFilter.dateFrom=e.target.value;_inboundTodayOnly=false;_inbAddAny=false;redraw();};
  if($('inbdateto'))$('inbdateto').onchange=e=>{inbFilter.dateTo=e.target.value;_inboundTodayOnly=false;_inbAddAny=false;redraw();};
  if($('inbdelfrom'))$('inbdelfrom').onchange=e=>{inbFilter.delFrom=e.target.value;redraw();};
  if($('inbdelto'))$('inbdelto').onchange=e=>{inbFilter.delTo=e.target.value;redraw();};
  // «или день» — один день: ставит обе границы своей даты; пустое значение снимает отбор
  if($('inbdateday'))$('inbdateday').onchange=e=>{const d=e.target.value||'';inbFilter.dateFrom=d;inbFilter.dateTo=d;_inboundTodayOnly=false;_inbAddAny=false;redraw();};
  if($('inbdelday'))$('inbdelday').onchange=e=>{const d=e.target.value||'';inbFilter.delFrom=d;inbFilter.delTo=d;redraw();};
  if($('inbpayday'))$('inbpayday').onchange=e=>{const d=e.target.value||'';inbFilter.payFrom=d;inbFilter.payTo=d;redraw();};
  if($('inbpayfrom'))$('inbpayfrom').onchange=e=>{inbFilter.payFrom=e.target.value;redraw();};
  if($('inbpayto'))$('inbpayto').onchange=e=>{inbFilter.payTo=e.target.value;redraw();};
  // кнопки дат: окно с готовыми периодами и своим «с — по» (inbDateRangePop в js/37)
  $('main').querySelectorAll('[data-drx]').forEach(x=>x.onclick=e=>{e.stopPropagation();const k=x.dataset.drx;
    if(k==='del'){inbFilter.delFrom='';inbFilter.delTo='';}else if(k==='pay'){inbFilter.payFrom='';inbFilter.payTo='';}redraw();});
  $('main').querySelectorAll('[data-dr]').forEach(b=>b.onclick=e=>{e.stopPropagation();if(typeof inbDateRangePop!=='function')return;
    const k=b.dataset.dr,F={add:['dateFrom','dateTo'],del:['delFrom','delTo'],pay:['payFrom','payTo']}[k];
    inbDateRangePop(b,{kind:k,from:inbFilter[F[0]],to:inbFilter[F[1]],todayOnly:k==='add'&&_inboundTodayOnly&&!_inbAddAny&&!inbFilter.dateFrom&&!inbFilter.dateTo,anyOn:k==='add'&&_inbAddAny&&!inbFilter.dateFrom&&!inbFilter.dateTo,defOn:k==='add'&&inbAddMonthOn(),
      onApply:(from,to,preset)=>{
        inbFilter[F[0]]=from||'';inbFilter[F[1]]=to||'';
        // дата добавления не задана (выбрали «Любая дата» или очистили свой период) — все заказы, постранично
        if(k==='add'){_inboundTodayOnly=false;_inbAddAny=!from&&!to;}
        redraw();}});});
  // «Вчера» — заказы, добавленные вчера
  if($('inbYday'))$('inbYday').onclick=()=>{const d=localDaysAgo(1);inbFilter.dateFrom=d;inbFilter.dateTo=d;_inboundTodayOnly=false;_inbAddAny=false;redraw();};
  // «Доставка сегодня / завтра» — по дате доставки; повторное нажатие снимает
  $('main').querySelectorAll('[data-inbdelday]').forEach(b=>b.onclick=()=>{
    const d=b.dataset.inbdelday,on=inbFilter.delFrom===d&&inbFilter.delTo===d;
    inbFilter.delFrom=on?'':d;inbFilter.delTo=on?'':d;redraw();});
  // «Сброс» — снять всё и вернуться к сегодняшним заказам (как «✕ Сброс» в «Заказах»).
  // Данные перечитываются: в быстром режиме в памяти лежит страница, отобранная прежними фильтрами.
  if($('inbontoday'))$('inbontoday').onchange=e=>{
    if(e.target.checked){const t=localToday();Object.assign(inbFilter,{delivery:'courier',status:INB_OT_SEND,statusKz:INB_OT_KZ,delFrom:t,delTo:t});}
    else Object.assign(inbFilter,{delivery:'',status:'',statusKz:'',delFrom:'',delTo:''});
    redraw();};
  if($('inbclear'))$('inbclear').onclick=async()=>{
    inbFilter={q:'',partner:'',delivery:'',status:'',callStatus:'',statusKz:'',orderStatus:'',orderStatusPost:'',dateFrom:'',dateTo:'',delFrom:'',delTo:'',payFrom:'',payTo:'',courierStatus:'',courierNo:'',partnerExt:'',kps:'',cities:[],admins:[]};
    inbColFilters={};inbPage=1;inbSelectAll=false;
    if(typeof inbBulkLeave==='function')inbBulkLeave();
    // всё, что ещё грузится по прежним фильтрам, с этого момента устарело и в память не попадёт
    const gen=++_inbLoadGen;
    _inboundTodayOnly=false;_inbAddAny=false;_inboundFullHistory=false;S.inbound_full_loaded=false;_inboundPageCache.clear();
    inbStateSave();                         // сброс тоже запоминается: после обновления страницы фильтров нет
    drawInboundOrders();                    // фильтры на экране снимаются сразу, список — как только придёт
    try{const [,pg]=await Promise.all([loadInboundCounts(gen),loadInboundPage(1)]);
      if(gen!==_inbLoadGen)return;
      S.inbound_orders=pg.orders;S.inbound_items=pg.items;}catch(e){}
    drawInboundOrders();
  };
  // перетаскивание заголовков столбцов мышкой — меняет порядок колонок, запоминается в браузере
  let _inbDragKey=null,_inbDidDrag=false;
  $('main').querySelectorAll('.inb-th').forEach(th=>{
    th.ondragstart=e=>{
      // если тянут именно за ручку изменения ширины — это не перетаскивание столбца
      if(e.target.classList.contains('inb-col-resize')){e.preventDefault();return;}
      _inbDragKey=th.dataset.colkey;_inbDidDrag=false;e.dataTransfer.effectAllowed='move';th.classList.add('inb-th-dragging');
    };
    th.ondragend=()=>{th.classList.remove('inb-th-dragging');$('main').querySelectorAll('.inb-th').forEach(x=>x.classList.remove('inb-th-over'));};
    th.ondragover=e=>{e.preventDefault();if(th.dataset.colkey!==_inbDragKey)th.classList.add('inb-th-over');};
    th.ondragleave=()=>th.classList.remove('inb-th-over');
    th.ondrop=e=>{
      e.preventDefault();th.classList.remove('inb-th-over');
      const toKey=th.dataset.colkey;
      if(!_inbDragKey||_inbDragKey===toKey)return;
      _inbDidDrag=true;
      const from=inbColOrder.indexOf(_inbDragKey),to=inbColOrder.indexOf(toKey);
      if(from<0||to<0)return;
      inbColOrder.splice(from,1);inbColOrder.splice(to,0,_inbDragKey);
      userPrefSet('inbColOrder',inbColOrder);
      drawInboundOrders();
    };
    // стрелка в заголовке — сортировка по столбцу: А→Я, Я→А, как было
    const sortEl=th.querySelector('.inb-sort');
    if(sortEl)sortEl.onclick=async ev=>{
      ev.stopPropagation();
      inbSortToggle(sortEl.dataset.inbsort);
      await inboundApplyFilterChange();          // в быстром режиме страницу в новом порядке отдаёт база
      drawInboundOrders();
    };
    // клик по заголовку (не после перетаскивания) — фильтр по этому столбцу
    th.onclick=()=>{
      if(_inbDidDrag){_inbDidDrag=false;return;}
      // у этих колонок поиска по столбцу нет: даты отбираются фильтром над таблицей
      if(['call','call_hist','kaspi','pay_date','sent_city'].includes(th.dataset.colkey))return;
      openInboundColFilter(th,th.dataset.colkey);
    };
    // ручка изменения ширины — тянем мышкой вправо/влево, как в Excel
    const handle=th.querySelector('.inb-col-resize');
    if(handle)handle.onmousedown=ev=>{
      ev.preventDefault();ev.stopPropagation();
      const key=handle.dataset.inbresize;
      const startX=ev.clientX;const startW=inbColWidth(key);
      handle.classList.add('inb-resizing');
      const onMove=mv=>{
        const w=Math.max(70,startW+(mv.clientX-startX));
        inbColWidths[key]=w;
        // таблица лежит кусками (INB_CHUNK) — ширина столбца меняется во всех сразу
        const idx=inbColumnsInOrder().findIndex(c=>c.key===key);
        const offset=selOn?1:0; // если есть чекбокс-колонка — сдвиг на 1
        document.querySelectorAll('#inboundTable table.inb-table').forEach(table=>{
          const cg=table.querySelector('colgroup'),col=cg&&cg.children[idx+offset];
          if(col)col.style.width=w+'px';
        });
        const cks=document.querySelector('#inboundTable .inb-chunks');
        if(cks)cks.style.setProperty('--inb-w',inbTableW(selOn)+'px');
      };
      const onUp=()=>{
        handle.classList.remove('inb-resizing');
        document.removeEventListener('mousemove',onMove);
        document.removeEventListener('mouseup',onUp);
        userPrefSet('inbColWidths',inbColWidths);
      };
      document.addEventListener('mousemove',onMove);
      document.addEventListener('mouseup',onUp);
    };
  });
}
// плавающая панель пагинации для «Заказы КЕТ» (тот же вид, что у заказов/заявок)
function removeInboundPager(){const ex=$('inboundPager');if(ex)ex.remove();
  if(typeof inbHScrollUpdate==='function')setTimeout(inbHScrollUpdate,0);   // ушли из раздела — полосу прокрутки убрать
  const m=$('main');if(m&&!$('ordersPager')&&!$('pickupsPager')&&!$('whProdPager'))m.classList.remove('has-pager');}
function renderInboundPager(total,totalPages,startIdx,shownCount){
  removeInboundPager();
  // ПАНЕЛЬ ЕСТЬ ВСЕГДА (жалоба владельца 02.12.2026: «выбрал 2000 на странице — она исчезла»).
  // Раньше при одной странице она не рисовалась: плавающая у низа экрана, она закрывала
  // короткий список. Теперь она стоит над таблицей и ничего не закрывает, а без неё
  // выбранный размер страницы было нечем вернуть.
  const from=total?startIdx+1:0, to=startIdx+shownCount;
  const bar=document.createElement('div');
  bar.id='inboundPager';bar.className='orders-pager';
  bar.innerHTML=`
    <button class="op-btn" id="inbFloatRefreshBtn" title="Подтянуть свежие данные">🔄</button>
    <div class="op-info">${total?`Показаны <b>${from}–${to}</b> из <b>${total}</b>`:'Заказов нет'}</div>
    <div class="op-perpage">
      <span>На странице:</span>
      <div class="op-pp-wrap">
        <button class="op-btn op-pp-btn" id="inbPerPageBtn">${inbPerPage} ▾</button>
        <div class="op-pp-menu" id="inbPerPageMenu" style="display:none">
          ${ORDERS_PAGE_SIZES.map(s=>`<button class="op-pp-item ${s===inbPerPage?'active':''}" data-inbpp="${s}">${s}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="op-nav">
      <button class="op-btn" data-inbpage="first" ${inbPage<=1?'disabled':''} title="В начало">«</button>
      <button class="op-btn" data-inbpage="prev" ${inbPage<=1?'disabled':''}>‹ Назад</button>
      <span class="op-page">Стр. ${inbPage} / ${totalPages}</span>
      <button class="op-btn" data-inbpage="next" ${inbPage>=totalPages?'disabled':''}>Вперёд ›</button>
      <button class="op-btn" data-inbpage="last" ${inbPage>=totalPages?'disabled':''} title="В конец">»</button>
    </div>`;
  /* НА КОМПЬЮТЕРЕ ПАНЕЛЬ СТОИТ НАД ТАБЛИЦЕЙ (жалоба владельца 02.12.2026: «пагинация закрывает,
     не вижу, что написано»). Плавающая у низа экрана, она висела поверх строк и уведомлений —
     как было в «Заказах» (там её тоже перенесли наверх, класс op-top). Внутрь #inboundTable
     ставить нельзя: он прокручивается вбок, и панель уезжала бы вместе с колонками. */
  const tblBox=$('inboundTable');
  if(tblBox&&!(typeof isMobileView==='function'&&isMobileView())){bar.classList.add('op-top','inb-pager-top');(tblBox.closest('.inb2-tablewrap')||tblBox).before(bar);}
  else pagerMount(bar,tblBox);   // на телефоне — под таблицей, см. pagerMount в js/05
  const inbFloatRefreshBtn=bar.querySelector('#inbFloatRefreshBtn');
  if(inbFloatRefreshBtn)inbFloatRefreshBtn.onclick=async()=>{
    inbFloatRefreshBtn.disabled=true;inbFloatRefreshBtn.textContent='…';
    /* 09.12.2026: «Обновить» на панели страниц перечитывает только строки грида (текущую страницу),
       а не всю историю: шапка, карточки партнёров и фильтры остаются как есть. */
    try{
      /* 09.12.2026: на экране результат поиска по номеру (точный поиск) — повторяем сам поиск. Раньше кнопка
         уходила в loadInbound() и выкачивала все заказы за 60 дней (около 47 тысяч) — у тех, кто ищет по номеру
         и жмёт «Обновить», раздел вставал на десятки секунд. */
      if(typeof inbBulkOn==='function'&&inbBulkOn()){
        const terms=_inbBulk.terms;_inbBulk=null;
        await inbBulkSearch(terms);
      }else if(!S.inbound_full_loaded&&!inboundNeedsFullLoad()){
        _inboundPageCache.clear();
        const pg=await loadInboundPage(inbPage);
        S.inbound_orders=pg.orders;S.inbound_items=pg.items;
      }else await loadInbound();
      drawInboundOrders();toast('Грид обновлён');
    }
    finally{if(inbFloatRefreshBtn){inbFloatRefreshBtn.disabled=false;inbFloatRefreshBtn.textContent='🔄';}}
  };
  const ppBtn=bar.querySelector('#inbPerPageBtn'), ppMenu=bar.querySelector('#inbPerPageMenu');
  if(ppBtn)ppBtn.onclick=e=>{e.stopPropagation();ppMenu.style.display=ppMenu.style.display==='none'?'flex':'none';};
  bar.querySelectorAll('[data-inbpp]').forEach(b=>b.onclick=async()=>{
    inbPerPage=parseInt(b.dataset.inbpp,10)||50;
    inbStateSave();
    _inboundPageCache.clear(); // размер страницы поменялся — старый кэш страниц больше не годится
    await gotoInboundPage(1);
  });
  document.addEventListener('click',function closeInbPP(ev){
    if(ppMenu&&!ppMenu.contains(ev.target)&&ev.target!==ppBtn){ppMenu.style.display='none';}
  },{once:true});
  bar.querySelectorAll('[data-inbpage]').forEach(b=>b.onclick=async()=>{
    const a=b.dataset.inbpage;
    let target=inbPage;
    if(a==='first')target=1;
    else if(a==='prev')target=Math.max(1,inbPage-1);
    else if(a==='next')target=Math.min(totalPages,inbPage+1);
    else if(a==='last')target=totalPages;
    await gotoInboundPage(target);
  });
}
// удаление заказа КЕТ — доступно только администратору
// синхронизирует чекбокс «выбрать все» в шапке таблицы с фактическим выбором на текущей странице/фильтре
function updateInbAllChk(allRows){
  const chk=$('inbChkAll');if(!chk)return;
  const total=allRows.length;
  const selected=allRows.filter(o=>inbSelected.has(o.id)).length;
  chk.checked=total>0&&selected===total;
  chk.indeterminate=selected>0&&selected<total;
}
async function delInboundOrder(id){
  if(!isAdmin()&&!can('ket_orders','delete')){toast('Нет прав на удаление заказов партнёров');return;}
  const o=(S.inbound_orders||[]).find(x=>x.id===id);if(!o)return;
  if(!confirm(`Удалить заказ КЕТ «${o.external_id||''}»?\n\nЭто действие нельзя отменить. Остатки на складе (если уже списаны) затронуты не будут.`))return;
  const items=inboundItemsFor(id);
  for(const it of items){await dbDelete('inbound_order_items',it.id).catch(()=>{});}
  const ok=await dbDelete('inbound_orders',id);
  if(!ok){toast('Не удалось удалить заказ');return;}
  S.inbound_items=(S.inbound_items||[]).filter(it=>it.inbound_order_id!==id);
  S.inbound_orders=(S.inbound_orders||[]).filter(x=>x.id!==id);
  inbSelected.delete(id);
  logAction('delete','inbound_orders',{entity_id:id,entity_label:o.external_id||id});
  toast('Заказ КЕТ удалён');
  drawInboundOrders();
}
// массовое удаление отмеченных галочками заказов КЕТ — нужно право на удаление в модуле «Заказы партнёров»
async function delInboundOrdersBulk(){
  if(!isAdmin()&&!can('ket_orders','delete'))return;
  const ids=[...inbSelected];
  if(!ids.length)return;
  if(!confirm(`Удалить выбранные заказы КЕТ (${ids.length} шт.)?\n\nЭто действие нельзя отменить.`))return;
  let ok=0,fail=0;
  for(const id of ids){
    const o=(S.inbound_orders||[]).find(x=>x.id===id);if(!o)continue;
    const items=inboundItemsFor(id);
    for(const it of items){await dbDelete('inbound_order_items',it.id).catch(()=>{});}
    const done=await dbDelete('inbound_orders',id);
    if(done){
      S.inbound_items=(S.inbound_items||[]).filter(it=>it.inbound_order_id!==id);
      S.inbound_orders=(S.inbound_orders||[]).filter(x=>x.id!==id);
      logAction('delete','inbound_orders',{entity_id:id,entity_label:o.external_id||id});
      ok++;
    }else fail++;
  }
  inbSelected.clear();inbSelectAll=false;
  toast(`Удалено заказов: ${ok}${fail?(', с ошибкой: '+fail):''}`);
  drawInboundOrders();
}
// Карточка заказа CPA — с правкой, статусами и товарами: inbCardModal в js/37-cpa.js
function inboundOrderModal(id){return inbCardModal(id);}
function inboundMatchModal(id){
  const o=(S.inbound_orders||[]).find(x=>x.id===id);if(!o)return;
  const items=inboundItemsFor(id).filter(it=>!it.matched);
  const products=[...(S.products||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  const rows=items.map((it)=>`<div class="oi-row" data-mrow="${it.id}">
    <div style="flex:0 0 auto;min-width:120px"><b>${esc(it.ket_sku||'?')}</b> ×${it.qty}</div>
    <select class="oi-product" data-mprod="${it.id}"><option value="">— выберите товар склада —</option>
      ${products.map(p=>`<option value="${p.id}">${esc(p.name)}${p.ket_sku?(' ['+esc(p.ket_sku)+']'):''}</option>`).join('')}</select>
  </div>`).join('');
  const body=`<div class="hint" style="margin-bottom:10px">Сопоставьте коды KET с товарами склада. Код <b>ket_sku</b> добавится к товару (старые тех-названия не потеряются) — следующие заказы с любым из сохранённых кодов привяжутся автоматически.</div>${rows||'<div class="wh-cat">Все позиции уже привязаны.</div>'}`;
  showModal('Привязка товаров — '+esc(o.external_id||''),body,async()=>{
    let done=0;
    for(const it of items){
      const sel=document.querySelector(`[data-mprod="${it.id}"]`);
      const productId=sel?sel.value:'';
      if(!productId)continue;
      await dbUpdate('inbound_order_items',it.id,{product_id:productId,matched:true});
      const prod=(S.products||[]).find(p=>p.id===productId);
      if(prod&&it.ket_sku){
        const merged=mergeKetSku(prod.ket_sku,it.ket_sku);
        if(merged!==(prod.ket_sku||'')){await dbUpdate('products',productId,{ket_sku:merged});prod.ket_sku=merged;}
      }
      done++;
    }
    if(!done){toast('Ничего не выбрано');return false;}
    await loadInbound({full:true});
    const stillUnmatched=inboundItemsFor(id).some(it=>!it.matched);
    await dbUpdate('inbound_orders',id,{match_status:stillUnmatched?'unmatched':'matched'});
    await loadInbound({full:true});
    toast(`Привязано позиций: ${done}`);
    drawInboundOrders();
    return true;
  },{wide:true});
}

