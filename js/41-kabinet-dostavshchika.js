/* КАБИНЕТ КУРЬЕРА-ДОСТАВЩИКА — вкладка `mydelivery` (просьба владельца 03.12.2026: «аккаунт
   курьера-доставщика, как у заборщика: заказы его, а сверху общее кол-во заказов, процент
   выкупа по определённым статусам, общая касса налички / Kaspi Pay и его ЗП; снизу заказы»).

   ЧЬИ ЗАКАЗЫ. Заказы «CPA трафика» (inbound_orders), которым в поле «Номер курьера» вписан
   номера этого курьера (profiles.courier_no). Номер сравнивается как ЧИСЛО: «001», «01» и «1» —
   один курьер (inb_courier_num в базе).

   ЧТО В СПИСКЕ (с 03.12.2026 кнопок периода нет — их убрал владелец; db/108). Все заказы
   курьера, которые ещё НЕ ЗАКРЫТЫ, плюс закрытые СЕГОДНЯ. Закрывает заказ статус курьера с
   отметкой «Заказ закрыт» (extra_statuses.closed); «сегодня» — рабочий день с 04:00 по Астане,
   считается по времени, когда поставлен статус (inbound_orders.courier_status_at), а не по дате
   доставки: у большинства заказов её нет. Касса, выкуп и зарплата наверху — за сегодня.
   Назначенный курьеру заказ сам встаёт в статус «УТОЧНИТЬ» (триггер inb_courier_auto).

   КУРЬЕР ТАБЛИЦУ ЗАКАЗОВ НЕ ЧИТАЕТ: всё отдаёт функция базы courier_cab (только его заказы и
   итоги), статус курьера ставит courier_cab_set_status — она проверяет, что заказ его, и не
   даёт менять статус позавчерашних заказов (по статусу считается зарплата). db/107.

   ИТОГИ СЧИТАЕТ БАЗА по признакам статуса курьера («Настройки» → «Статус курьера»):
   • «Считать выкупом» (extra_statuses.buyout) — процент выкупа = выкуп ÷ все заказы периода;
   • «Касса» (pay_kind: наличные / Kaspi Pay) — сумма заказа идёт в эту кассу;
   • зарплата — ставка из «Зарплаты курьера» за этот статус в городе курьера (город из карточки
     сотрудника; если его нет среди «Курьерских городов» — по городу заказа).

   Администратор и сотрудник с доступом к «CPA трафику» открывают кабинет любого курьера —
   список «№ · имя» сверху.

   ВИД — по макету владельца от 03.12.2026 (стили .dc2-* в css/app.css): описание экранов — у
   блока «ВИД КАБИНЕТА ПО МАКЕТУ» ниже. */
let dcab=null,dcabErr='',dcabBusy=false,dcabKey='',dcabAt=0,dcabTimer=null;
let dcabF={view:'all',q:'',courier:null,day:'today'};
/* «СЕГОДНЯ» И «ДРУГИЕ ДНИ» (05.12.2026). Вопрос владельца: «почему у курьера заказов 102, а в KET 69».
   KET показывает курьеру заказы с датой доставки на сегодня, а кабинет показывал все незакрытые —
   и завтрашние, и просроченные без итогового статуса. Теперь по умолчанию — только сегодняшние:
   дата доставки сегодня ИЛИ итоговый статус поставлен сегодня (такой заказ уже в кассе и зарплате
   дня, какой бы ни была его дата). Остальные незакрытые — под переключателем «Другие дни».
   Счётчики в шапке («Заказов», «готово N из M», процент выкупа) и «Итоги дня» считаются по
   сегодняшним. Поиск ищет по всем заказам курьера, не только по выбранному дню. */
/* «ДРУГИЕ ДНИ» УБРАНЫ (решение владельца 05.12.2026, через час после появления: «пусть будет только
   этот день»). В кабинете — только заказы на сегодня; заказы на будущие даты, просроченные и без
   даты курьер не видит вовсе, в том числе поиском. Офис видит их в общих списках заказов.
   Переключатель оставлен в коде за этим флагом; вернуть — true. */
const DCAB_OTHER_DAYS=false;
/* НАЛИЧНЫЕ И KASPI PAY В ПЛАШКЕ — КНОПКИ (05.12.2026): нажатие показывает заказы, из которых
   сложилась сумма, — те, которым СЕГОДНЯ поставлен статус с кассой «наличные» / «Kaspi Pay»
   (то же правило, что у суммы в courier_cab). Повторное нажатие возвращает весь список. */
function dcabPayRows(all,kind){return (all||[]).filter(o=>{if(!o.today)return false;const s=dcabSt(o.status_id);return !!(s&&s.pay_kind===kind);});}
const DCAB_PAY_VIEW={'pay:cash':'Наличные','pay:kaspi':'Kaspi Pay'};
/* «ЗАКАЗЫ НА ЗАВТРА» (06.12.2026) — кнопка в синей плашке с числом заказов, нажатие показывает их.
   На завтра = незакрытые заказы с датой доставки на завтра ПЛЮС сегодняшние и просроченные заказы в
   статусе с отметкой «Завтра снова курьеру» (ПЕРЕНОС): ночью, в 04:05, робот courier_carry_over
   вернёт их курьеру на новый день со статусом «УТОЧНИТЬ». */
function dcabTomorrowYmd(){
  if(!dcab||!dcab.today)return '';
  const d=new Date(dcab.today+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);
  return d.toISOString().slice(0,10);
}
function dcabTomorrowRows(all){
  const tm=dcabTomorrowYmd();if(!tm)return [];
  return (all||[]).filter(o=>{
    if(o.closed)return false;
    if(o.day===tm)return true;
    const s=dcabSt(o.status_id);
    return !!(s&&s.next_day&&(!o.day||o.day<=dcab.today));
  });
}
function dcabIsToday(o){return !!(dcab&&o&&((o.day&&o.day===dcab.today)||(o.closed&&o.today)));}
function dcabDayRows(all,day){const t=(day||dcabF.day)!=='other';return (all||[]).filter(o=>dcabIsToday(o)===t);}

let dcabCouriers=null;
let dcabSub='orders';            // у офиса: 'orders' | 'report'
function dcabSubSwitch(cur){
  return `<div class="dcab-sub"><button class="btn ghost sm${cur==='orders'?' active':''}" data-dcabsub="orders">Заказы</button><button class="btn ghost sm${cur==='report'?' active':''}" data-dcabsub="report">Отчёт</button></div>`;
}
const DCAB_FRESH_MS=45000;

function dcabIsCourier(){return typeof isCourierBase==='function'&&isCourierBase()&&typeof isOrderDeliverer==='function'&&isOrderDeliverer();}
function dcabIsOffice(){return typeof isStaff==='function'&&isStaff()&&(isAdmin()||canMod('ket_orders'));}
function dcabCanOpen(){return dcabIsCourier()||dcabIsOffice();}
const dcabMoney=n=>Math.round(+n||0).toLocaleString('ru-RU')+' ₸';

function dcabQueryKey(){return dcabIsOffice()?(dcabF.courier||''):'me';}

/* ЗАГРУЗКА НЕ ДОЛЖНА ЗАВИСАТЬ. Приложение на телефоне уходит в фон на время звонка и 2ГИС, и
   запрос, начатый перед этим, может не ответить никогда: прежний флаг «идёт загрузка» тогда
   оставался навсегда, и кабинет переставал обновляться до перезапуска. Теперь у запроса предел
   DCAB_LOAD_MAX_MS, у каждой загрузки свой номер (ответ устаревшей не рисуется), а просьба
   перечитать, пришедшая во время загрузки, выполняется сразу после неё. */
const DCAB_LOAD_MAX_MS=12000;
let dcabGen=0,dcabBusyAt=0,dcabAgain=false;
async function dcabLoad(force){
  if(dcabBusy&&Date.now()-dcabBusyAt<DCAB_LOAD_MAX_MS+2000){if(force)dcabAgain=true;return;}
  const key=dcabQueryKey();
  if(dcabIsOffice()&&!dcabF.courier){dcab=null;dcabKey=key;return;}
  if(!force&&dcab&&dcabKey===key&&Date.now()-dcabAt<DCAB_FRESH_MS)return;
  const gen=++dcabGen;
  dcabBusy=true;dcabBusyAt=Date.now();dcabErr='';dcabAgain=false;
  const ctl=typeof AbortController==='function'?new AbortController():null;
  const tm=setTimeout(()=>{try{if(ctl)ctl.abort();}catch(e){}},DCAB_LOAD_MAX_MS);
  try{
    let q=sb.rpc('courier_cab',{p_from:null,p_to:null,p_courier_no:dcabIsOffice()?(+dcabF.courier||null):null});
    if(ctl&&q&&typeof q.abortSignal==='function')q=q.abortSignal(ctl.signal);
    const {data,error}=await q;
    if(gen!==dcabGen)return;                      // пока ждали, началась более свежая загрузка
    if(error)throw error;
    if(key!==dcabQueryKey())dcabAgain=true;       // пока грузили, выбрали другого курьера
    else{dcab=data||null;dcabKey=key;dcabAt=Date.now();dcabKpLoad();}
  }catch(e){
    if(gen!==dcabGen)return;
    dcabErr=/abort/i.test(String(e&&(e.name||e.message)||''))?'нет ответа от сервера':dbErrText(e);
    if(dcabKey!==key){dcab=null;dcabKey=key;}
  }finally{clearTimeout(tm);}
  dcabBusy=false;
  if(dcabAgain){dcabAgain=false;return dcabLoad(true);}
  if(S.tab==='mydelivery')dcabDraw(true);
}
// вернулись в приложение (после звонка, 2ГИС, блокировки экрана) — сразу перечитываем заказы
document.addEventListener('visibilitychange',()=>{
  if(document.hidden||S.tab!=='mydelivery'||!dcabCanOpen())return;
  if(Date.now()-dcabAt>15000)dcabLoad(true);
});
async function dcabLoadCouriers(){
  try{const {data,error}=await sb.rpc('jyldam_courier_numbers');if(error)throw error;dcabCouriers=data||[];}
  catch(e){dcabCouriers=[];}
  if(dcabCouriers.length&&!dcabF.courier)dcabF.courier=String(dcabCouriers[0].no);
}

function renderCourierCab(){
  const main=$('main');if(!main)return;
  // офис в «Кабинете доставщика» переключает «Заказы / Отчёт»; у курьера отчёт — отдельный пункт меню
  if(dcabIsOffice()&&dcabSub==='report'){drepRender();return;}
  if(!dcabCanOpen()){
    main.innerHTML=`<div class="panel"><div class="empty">Кабинет доставщика открывается курьеру по заказам, у которого в карточке сотрудника есть номер курьера.</div></div>`;
    return;
  }
  // один таймер на всё время: раз в полторы минуты подтягиваем свежее, пока раздел открыт и человек ничего не выбирает
  if(!dcabTimer)dcabTimer=setInterval(()=>{
    if(S.tab!=='mydelivery'){if(dcabOv||dcabSheet)dcabOvClose();return;}
    if(document.hidden||dcabSheet)return;
    const a=document.activeElement;if(a&&a.matches&&a.matches('#dcabQ,#dcabShQ'))return;
    dcabLoad(true);
  },DCAB_FRESH_MS);
  dcabAlarmStart();
  dcabDraw();
  if(dcabIsOffice()&&dcabCouriers===null){dcabLoadCouriers().then(()=>{if(S.tab==='mydelivery'){dcabDraw(true);dcabLoad();}});return;}
  dcabLoad();
}

/* РУЧНОЙ ПОРЯДОК ЗАКАЗОВ — ПЕРЕТАСКИВАНИЕМ, КАК У ЗАБОРЩИКА (просьба владельца 03.12.2026: «не
   стрелками, а как у заборщика: зажимал на заказ и мог менять местами»). Первая версия была со
   стрелками ↑ ↓ и прожила час.

   Жестов два, как в заявках заборщика (js/10): за ручку «⠿» карточка берётся сразу (и мышью на
   компьютере), за саму карточку — после удержания DCAB_HOLD_MS; сдвиг пальца раньше — это
   прокрутка списка. Карточка отрывается (position:fixed) и едет под пальцем, на её месте остаётся
   гнездо той же высоты; у края экрана список подкручивается сам.

   Порядок хранится в браузере курьера (по номеру курьера), на другом устройстве он свой. Зелёные
   и закрытые заказы всё равно стоят в конце: после отпускания список перерисовывается, и карточка,
   перенесённая в чужую часть, возвращается к своим. */
const dcabBottom=o=>!!(o.closed||o.tone==='green');
function dcabOrderKey(){return 'dcabOrder:'+((dcab&&dcab.courier_no)||'');}
function dcabOrderGet(){try{const v=JSON.parse(localStorage.getItem(dcabOrderKey())||'[]');return Array.isArray(v)?v:[];}catch(e){return [];}}
/* ПОРЯДОК СПИСКА (просьба владельца 08.12.2026: «группируй статусы, чтобы все вместе рядом, и по времени, что стояли»).
   Заказы идут группами по статусу курьера — в том же порядке, что плитки над списком; внутри статуса сначала заказы
   со временем («ОЖИДАЕТ 15:30», «ПЕРЕЗВОНИТЬ 16:00») от раннего к позднему, за ними остальные в порядке, который курьер
   выставил перетаскиванием. Зелёные и закрытые по-прежнему в конце — тоже по статусам. */
function dcabStRanks(){
  const list=(S.extraStatuses||[]).filter(s=>s.kind==='courier');
  const up=s=>String(s.name||'').trim().toUpperCase();
  const m=new Map();let n=0;
  DCAB_ST_TILES.forEach(([nm])=>{const s=list.find(x=>up(x)===nm);if(s&&!m.has(s.id))m.set(s.id,n++);});
  list.forEach(s=>{if(!m.has(s.id))m.set(s.id,n++);});
  return m;
}
const dcabTimeKey=o=>{const x=/^(\d\d):(\d\d)$/.exec(String((o&&o.ctime)||''));return x?(+x[1])*60+(+x[2]):9999;};
function dcabSorted(all){
  const saved=dcabOrderGet();
  const idx=new Map(saved.map((id,i)=>[id,i]));
  const rk=dcabStRanks();
  const rank=o=>o.status_id?(rk.has(o.status_id)?rk.get(o.status_id):9998):9999;   // «без статуса» — последней группой, как плитка
  return (all||[]).map((o,i)=>({o,i})).sort((a,b)=>(dcabBottom(a.o)-dcabBottom(b.o))
    ||(rank(a.o)-rank(b.o))
    ||(dcabTimeKey(a.o)-dcabTimeKey(b.o))
    ||((idx.has(a.o.id)?idx.get(a.o.id):1e6+a.i)-(idx.has(b.o.id)?idx.get(b.o.id):1e6+b.i))).map(x=>x.o);
}
// Сохранить порядок по тому, как карточки стоят на экране. При поиске или отборе на экране только
// часть заказов — их новый порядок раскладываем по тем же местам полного списка.
function dcabOrderSaveFromDom(box){
  const vis=[...box.querySelectorAll('.dcab-card')].map(c=>c.dataset.dcabid);
  const full=dcabSorted((dcab&&dcab.orders)||[]).map(o=>o.id);
  const set=new Set(vis);
  const slots=full.map((id,i)=>set.has(id)?i:-1).filter(i=>i>=0);
  vis.forEach((id,k)=>{if(slots[k]!=null)full[slots[k]]=id;});
  try{localStorage.setItem(dcabOrderKey(),JSON.stringify(full.slice(0,600)));}catch(e){}
}
const DCAB_HOLD_MS=320,DCAB_MOVE_CANCEL=10,DCAB_EDGE=90,DCAB_SCROLL_STEP=12;
let _dcabDrag=null;
function dcabBindDrag(box){
  if(!box||box._dcabDragBound)return;box._dcabDragBound=true;
  let hold=null,startX=0,startY=0,cand=null,autoTimer=null,lastX=0,lastY=0;
  const interactive=t=>!!(t&&t.closest&&t.closest('button,select,input,textarea,a'));
  const cardOf=t=>(t&&t.closest)?t.closest('.dcab-card'):null;
  const stop=()=>{if(hold){clearTimeout(hold);hold=null;}if(autoTimer){clearInterval(autoTimer);autoTimer=null;}cand=null;};
  const unstyle=card=>{card.style.position=card.style.left=card.style.top=card.style.width=card.style.zIndex='';card.classList.remove('dcab-drag');box.classList.remove('dcab-dragging');};
  const abort=()=>{stop();if(!_dcabDrag)return;const {card,ph}=_dcabDrag;_dcabDrag=null;if(ph)ph.remove();unstyle(card);const mm=$('main');if(mm)mm._dcabHtml=null;};
  const moveOver=(x,y)=>{
    const d=_dcabDrag;if(!d)return;
    lastX=x;lastY=y;
    d.card.style.top=(y-d.grabDY)+'px';d.card.style.left=(x-d.grabDX)+'px';
    const over=cardOf(document.elementFromPoint(x,y));
    if(!over||over===d.card||over.parentNode!==box)return;
    const r=over.getBoundingClientRect();
    // на компьютере карточки стоят в несколько колонок — там решает половина по ширине
    const cols=r.width<box.clientWidth*0.75;
    const before=cols?(x<r.left+r.width/2):(y<r.top+r.height/2);
    box.insertBefore(d.ph,before?over:over.nextSibling);
  };
  const autoScroll=()=>{
    if(!_dcabDrag)return;
    if(!document.body.contains(_dcabDrag.card)){abort();return;}
    const dir=lastY<DCAB_EDGE?-1:(lastY>window.innerHeight-DCAB_EDGE?1:0);
    if(!dir)return;
    window.scrollBy(0,dir*DCAB_SCROLL_STEP);moveOver(lastX,lastY);
  };
  const begin=(card,gx,gy)=>{
    const r=card.getBoundingClientRect();
    const ph=document.createElement('div');ph.className='dcab-ph';ph.style.height=r.height+'px';
    box.insertBefore(ph,card);
    card.style.position='fixed';card.style.left=r.left+'px';card.style.top=r.top+'px';card.style.width=r.width+'px';card.style.zIndex='9000';
    _dcabDrag={card,ph,grabDX:(gx==null?r.width/2:gx-r.left),grabDY:(gy==null?r.height/2:gy-r.top)};
    card.classList.add('dcab-drag');box.classList.add('dcab-dragging');
    if(navigator.vibrate){try{navigator.vibrate(25);}catch(e){}}
    autoTimer=setInterval(autoScroll,16);
  };
  const finish=()=>{
    stop();
    if(!_dcabDrag)return;
    if(!document.body.contains(_dcabDrag.card)){abort();return;}
    const {card,ph}=_dcabDrag;_dcabDrag=null;{const mm=$('main');if(mm)mm._dcabHtml=null;}
    if(ph&&ph.parentNode===box)box.insertBefore(card,ph);
    if(ph)ph.remove();
    unstyle(card);
    dcabOrderSaveFromDom(box);
    dcabDraw(true);          // зелёные и закрытые возвращаются в конец — список сразу показывает правду
  };
  box.addEventListener('touchstart',e=>{
    if(e.touches.length!==1)return;
    const t=e.touches[0];const card=cardOf(e.target);if(!card)return;
    startX=lastX=t.clientX;startY=lastY=t.clientY;
    if(e.target.closest('.dcab-grip')){begin(card,t.clientX,t.clientY);return;}
    if(interactive(e.target))return;
    cand=card;
    hold=setTimeout(()=>{hold=null;if(cand)begin(cand,startX,startY);},DCAB_HOLD_MS);
  },{passive:true});
  // passive:false обязателен: пока карточка поднята, прокрутку страницы надо отменять
  box.addEventListener('touchmove',e=>{
    const t=e.touches[0];if(!t)return;
    if(_dcabDrag){e.preventDefault();moveOver(t.clientX,t.clientY);return;}
    if(hold&&(Math.abs(t.clientY-startY)>DCAB_MOVE_CANCEL||Math.abs(t.clientX-startX)>DCAB_MOVE_CANCEL)){clearTimeout(hold);hold=null;cand=null;}
  },{passive:false});
  box.addEventListener('touchend',finish);
  box.addEventListener('touchcancel',finish);
  // мышью — только за ручку: удержание на компьютере мешало бы выделять текст
  box.addEventListener('mousedown',e=>{
    if(e.button!==0||!e.target.closest('.dcab-grip'))return;
    const card=cardOf(e.target);if(!card)return;
    e.preventDefault();begin(card,e.clientX,e.clientY);
    const mm=ev=>moveOver(ev.clientX,ev.clientY);
    const mu=()=>{document.removeEventListener('mousemove',mm);document.removeEventListener('mouseup',mu);finish();};
    document.addEventListener('mousemove',mm);document.addEventListener('mouseup',mu);
  });
}
/* ОТБОРЫ НАД СПИСКОМ — ПЛИТКА НА КАЖДЫЙ СТАТУС (просьба владельца 05.12.2026: «все статусы выведи, „Другие" не держи»).
   Четыре рабочих статуса — «Уточнить», «Выехал», «Ожидает», «НД» — стоят всегда, даже с нулём; остальные статусы
   курьера появляются плиткой, только когда у курьера есть заказы с ними (в справочнике их больше сорока), в порядке
   справочника. Заказы без статуса — плитка «Без статуса». Закреплённые ищутся ПО НАЗВАНИЮ: переименуют — плитка
   станет обычной. Повторное нажатие на выбранную плитку возвращает «Все». */
const DCAB_ST_TILES=[['УТОЧНИТЬ','Уточнить'],['ВЫЕХАЛ','Выехал'],['ОЖИДАЕТ','Ожидает'],['ПЕРЕЗВОНИТЬ','Перезвонить'],['НД','НД']];
function dcabStatusTiles(all){
  const list=(S.extraStatuses||[]).filter(s=>s.kind==='courier');
  const cnt=new Map();let none=0;
  (all||[]).forEach(o=>{if(o.status_id)cnt.set(o.status_id,(cnt.get(o.status_id)||0)+1);else none++;});
  const up=s=>String(s.name||'').trim().toUpperCase();
  const out=[],seen=new Set();
  // закреплённые идут первыми, но только когда у курьера есть заказы с таким статусом (просьба владельца 05.12.2026: нули не показывать)
  DCAB_ST_TILES.forEach(([nm,label])=>{const s=list.find(x=>up(x)===nm);if(s&&cnt.get(s.id)){out.push({id:s.id,label,n:cnt.get(s.id)});seen.add(s.id);}});
  list.forEach(s=>{if(!seen.has(s.id)&&cnt.get(s.id)){out.push({id:s.id,label:String(s.name||'').trim(),n:cnt.get(s.id)});seen.add(s.id);}});
  if(none)out.push({id:'-',label:'Без статуса',n:none});
  return out;
}
function dcabRows(){
  const all=dcabSorted((dcab&&dcab.orders)||[]);
  const st=id=>(S.extraStatuses||[]).find(s=>s.id===id);
  const q=dcabF.q.trim().toLowerCase();
  let rows=dcabF.view==='tomorrow'?dcabTomorrowRows(all):(q&&DCAB_OTHER_DAYS)?all:dcabDayRows(all);   // «на завтра» — свой набор; при включённых «Других днях» поиск идёт по всем заказам
  if(dcabF.view==='open')rows=rows.filter(o=>!o.closed);
  else if(DCAB_PAY_VIEW[dcabF.view])rows=dcabPayRows(rows,dcabF.view.slice(4));
  else if(dcabF.view==='buyout')rows=rows.filter(o=>{const s=st(o.status_id);return !!(s&&s.buyout);});
  else if(dcabF.view==='other')rows=rows.filter(o=>{const s=st(o.status_id);return !(s&&s.buyout);});
  else if(String(dcabF.view).startsWith('st:')){const sid=dcabF.view.slice(3);rows=rows.filter(o=>sid==='-'?!o.status_id:o.status_id===sid);}
  if(q){
    const qd=q.replace(/\D/g,'');
    rows=rows.filter(o=>String(o.code||'').includes(q)||String(o.client||'').toLowerCase().includes(q)
      ||String(o.address||'').toLowerCase().includes(q)||(qd.length>=3&&(String(o.phone||'').replace(/\D/g,'').includes(qd)||String(o.phone2||'').replace(/\D/g,'').includes(qd))));
  }
  return rows;
}
/* ===== ВИД КАБИНЕТА ПО МАКЕТУ ВЛАДЕЛЬЦА (03.12.2026) =====
   Четыре экрана:
   1) список — шапка с «Закончил работу · готово N из M», синяя плашка, отборы, карточки;
   2) экран заказа — по ДВОЙНОМУ нажатию на карточку: клиент, адрес, состав, внизу «Другой
      статус» и «Выкуп»;
   3) выбор статуса — лист с крупными кнопками вместо маленького списка. Статусы — ВСЕ из
      справочника «Статус курьера» (их ведёт владелец), цвет точки — цвет статуса. «Выкуп»
      открывает только статусы с отметкой «Считать выкупом»: каким способом оплатили, решает
      курьер — от этого зависит касса;
   4) «Итоги дня» — открывается кнопкой «Закончил работу»: сколько сдать, что осталось без
      итогового статуса, «Завершить день».
   Экраны 2 и 4 — слой #dcabOv поверх списка (список под ним не трогается, прокрутка остаётся),
   лист статусов — #dcabSheet. Оба живут в <body> и убираются, когда человек ушёл из раздела. */
const dcSvg=d=>'<svg class="dc2-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+d+'</svg>';
const DC={
  phone:dcSvg('<path d="M21.5 16.6v2.9a2 2 0 0 1-2.2 2 19.3 19.3 0 0 1-8.4-3 19 19 0 0 1-5.9-5.9 19.3 19.3 0 0 1-3-8.5A2 2 0 0 1 4 2h2.9a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.7a2 2 0 0 1-.5 2.1L7.9 9.8a16 16 0 0 0 6.3 6.3l1.3-1.2a2 2 0 0 1 2.1-.5c.8.3 1.7.6 2.7.7a2 2 0 0 1 1.2 1.5z"/>'),
  map:dcSvg('<path d="M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4z"/><path d="M9 4v13.5M15 6.5V20"/>'),
  pin:dcSvg('<path d="M12 21.5s7-6.2 7-11.8a7 7 0 0 0-14 0c0 5.6 7 11.8 7 11.8z"/><circle cx="12" cy="9.6" r="2.4"/>'),
  down:dcSvg('<path d="m6 9 6 6 6-6"/>'),
  check:dcSvg('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  back:dcSvg('<path d="m15 5-7 7 7 7"/>'),
  search:dcSvg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>'),
  wa:dcSvg('<path d="M20.5 11.7a8.3 8.3 0 0 1-12.3 7.3L3.5 20.5 5 16a8.3 8.3 0 1 1 15.5-4.3z"/>'),
  warn:dcSvg('<path d="M12 4 2.5 20h19L12 4z"/><path d="M12 10v4.5M12 17.3v.2"/>'),
  note:dcSvg('<path d="M20.5 12a8 8 0 0 1-11.8 7l-4.2 1.2L5.7 16A8 8 0 1 1 20.5 12z"/><path d="M8.6 10.6h6.8M8.6 13.6h4.4"/>'),
  clock:dcSvg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
};
const dcabSt=id=>(S.extraStatuses||[]).find(s=>s.id===id)||null;
const dcabColor=s=>(s&&/^#[0-9a-f]{3,8}$/i.test(String(s.color||'')))?s.color:'#8a94a6';
const dcabOrderOf=id=>((dcab&&dcab.orders)||[]).find(o=>o.id===id)||null;
/* АДРЕС В КАРТОЧКЕ — ТОЛЬКО АДРЕС ЗАКАЗА (07.12.2026, просьба владельца). Раньше впереди дописывались город и
   район заказа, а сам адрес часто приходит от отправителя с «шапкой»: «100009, Карагандинская область, город
   Караганда, …» — на карточке выходило три раза одно и то же. dcabAddr срезает с НАЧАЛА адреса индекс,
   «Казахстан», область и город; район и всё остальное остаются. Если после этого ничего не осталось —
   показываем адрес как есть. В 2ГИС уходит тот же очищенный адрес, без города (dcabPlaceGis). */
function dcabAddr(o){
  const src=String(o&&o.address||'').replace(/[\u200b\u00a0]/g,' ').replace(/\s+/g,' ').trim();
  if(!src)return '';
  const city=String(o.city||'').trim();
  const rx=x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const L='а-яёәғқңөұүһі';
  const rules=[
    /^\d{6}(?!\d)[\s,;]*/,
    /^(республика\s+)?казахстан[\s,;]+/i,
    new RegExp('^['+L+'\\-]+(\\s+['+L+'\\-]+)?\\s+(область|обл\\.?)[\\s,;]+','i'),
    new RegExp('^(город|г\\.?)\\s+[^,;]{2,30}[,;]\\s*','i'),
  ];
  if(city)rules.push(new RegExp('^((город|г\\.?)\\s*)?'+rx(city)+'(?!['+L+'a-z])[\\s,;]+','i'));
  let s=src;
  for(let n=0;n<10;n++){
    const was=s;
    rules.forEach(r=>{s=s.replace(r,'');});
    if(s===was)break;
  }
  s=s.trim();
  return s.length>=3?s:src;
}
function dcabPlace(o){return dcabAddr(o);}
function dcabPlaceGis(o){return dcabAddr(o);}   // в 2ГИС — тоже только адрес, без города (решение владельца 07.12.2026)
function dcabShortName(n){const w=String(n||'').trim().split(/\s+/).filter(Boolean);return w.length>1?w[0]+' '+w[1][0].toUpperCase()+'.':(w[0]||'');}
function dcabStName(o){const s=dcabSt(o.status_id);return s?(s.name||'—'):(o.status_id?'статус удалён':'Без статуса');}
// дату доставки пишем, только когда она не сегодняшняя; у большинства заказов её нет вовсе
function dcabWhen(o){return [o.day&&o.day!==(dcab&&dcab.today)?fmtDate(o.day):'',o.time||''].filter(Boolean).join(' ');}
function dcabPl(n,f){n=Math.abs(+n||0);const a=n%10,b=n%100;return (a===1&&b!==11)?f[0]:(a>=2&&a<=4&&(b<12||b>14))?f[1]:f[2];}
/* НОМЕР КЛИЕНТА КУРЬЕРУ НЕ ПОКАЗЫВАЕТСЯ, ЗВОНИТ ОН «ЧЕРЕЗ НОМЕР КОМПАНИИ» (решения владельца
   03.12.2026). База отдаёт курьеру только «номер есть / нет». Кнопка «Позвонить» — это ССЫЛКА
   tel: на номер КОМПАНИИ:
     1) касание открывает набор номера самим телефоном (ссылка, а не код страницы);
     2) в ту же секунду кабинет зовёт мост (/api/call/through): он проверяет, что заказ назначен
        этому курьеру, и кладёт в базу станции запись «мобильный курьера → кого набрать» — на две
        минуты и на один звонок;
     3) станция по номеру звонящего находит запись и сразу набирает клиента.
   Клиент видит номер компании, номер клиента в браузер курьера не попадает, разговор пишется.

   ПОЧЕМУ ССЫЛКА, А НЕ location.href ПОСЛЕ ОТВЕТА МОСТА. Первая версия ждала ответ моста и потом
   открывала tel: из кода. Safari на iPhone такой набор «не по касанию» пропускает один раз, а
   дальше блокирует («сайту запрещено автоматически начинать звонок») — владелец нажал пять раз,
   до станции дошёл один звонок, страница «залагала». Запрос мосту успевает раньше звонка: набор
   и соединение занимают секунды, запрос — доли секунды.

   Никаких надписей с номером на экране нет (просьба владельца); номер станции курьер видит
   только в окне набора самого телефона. Звонить нужно С ТОГО МОБИЛЬНОГО, что стоит в карточке сотрудника: станция узнаёт
   курьера по номеру. Офису в этом же кабинете номера клиентов видны. */
const DCAB_DIAL_DEFAULT='+77719384630';
function dcabDial(){return (typeof window.cbDial==='string'&&window.cbDial)||DCAB_DIAL_DEFAULT;}
// кнопки звонка: курьеру — ссылка на номер компании (номер клиента ему не отдаётся), офису — сам номер
function dcabCallBtns(o,pri){
  const cls='dc2-btn'+(pri?' pri':'');
  // заказ партнёра, которому не звоним (no_call из courier_cab; сейчас Vector, 15.12.2026)
  if(o.no_call)return `<span class="dc2-btn off" title="Клиентам этого партнёра не звоним">${DC.phone} Не звонить</span>`;
  if(dcabIsOffice()){
    const one=(p,t,c)=>{const d=phoneStored(p);return d?`<a class="${c}" href="tel:+7${d}">${DC.phone} ${esc(t||phoneDisplay(p))}</a>`:'';};
    return (one(o.phone,'',cls)||`<span class="dc2-btn off">${DC.phone} Нет телефона</span>`)+(pri?one(o.phone2,'Доп. номер','dc2-btn'):'');
  }
  // курьеру включены «Звонки через приложение» — звонок идёт через интернет, см. dcabVoipCall
  const b=dcabVoip()
    ?(w,t,c)=>`<button type="button" class="${c}" data-dcabvoip="${o.id}:${w}">${DC.phone} ${t}</button>`
    :(w,t,c)=>`<a class="${c} dcab-call" href="tel:${dcabDial()}" data-dcabcall="${o.id}:${w}">${DC.phone} ${t}</a>`;
  return (o.has_phone?b(1,'Позвонить',cls):`<span class="dc2-btn off">${DC.phone} Нет телефона</span>`)+(pri&&o.has_phone2?b(2,'Доп. номер','dc2-btn'):'');
}
/* ДОП. НОМЕР НА КАРТОЧКЕ (просьба владельца 14.12.2026): у заказа есть второй номер — «Позвонить» открывает
   лист «Основной номер / Доп. номер». Кнопки в листе — те же, что на экране заказа (dcabCallBtns с pri),
   их обрабатывают те же dcabVoipCall / dcabCall. Номера курьеру по-прежнему не показываются. */
function dcabHas2(o){return dcabIsOffice()?!!phoneStored(o.phone2):!!o.has_phone2;}
function dcabCardCallBtns(o){
  if(o.no_call||!dcabHas2(o))return dcabCallBtns(o);
  const main=dcabIsOffice()?!!phoneStored(o.phone):!!o.has_phone;
  if(!main)return dcabCallBtns(o,true);   // основного нет — «Нет телефона» и сразу «Доп. номер»
  return `<button type="button" class="dc2-btn" data-dcabcallpick="${o.id}">${DC.phone} Позвонить ▾</button>`;
}
function dcabCallPickOpen(id){
  const o=dcabOrderOf(id);if(!o)return;
  dcabSheet={id,mode:'callpick',q:''};
  let el=$('dcabSheet');if(el)el.remove();
  el=document.createElement('div');el.id='dcabSheet';el.className='dc2-sh';document.body.appendChild(el);
  dcabLock();
  el.addEventListener('touchmove',e=>{if(e.target===el)e.preventDefault();},{passive:false});
  const btns=dcabCallBtns(o,true).replace('Позвонить</','Основной номер</');
  el.innerHTML=`<div class="dc2-shp" role="dialog" aria-label="На какой номер звонить">
    <div class="dc2-shh"><div class="dc2-grab"></div><h3>Куда звонить · заказ #${esc(o.code||'')}</h3>
      <p>${esc(o.client||'')}${o.client?' · ':''}у заказа два номера</p></div>
    <div class="dc2-tm dc2-cpks">${btns}</div>
    <div class="dc2-shf"><button type="button" data-dcsh="close">Отмена</button></div>
  </div>`;
  el.addEventListener('click',e=>{
    const t=e.target;
    if(t===el||t.closest('[data-dcsh="close"]')){dcabSheetClose();return;}
    const voip=t.closest('[data-dcabvoip]');if(voip){dcabSheetClose();dcabVoipCall(voip);return;}
    const call=t.closest('[data-dcabcall]');if(call){dcabCall(call);setTimeout(dcabSheetClose,300);return;}   // ссылку не отменяем: набор открывает телефон
    if(t.closest('a[href^="tel:"]'))setTimeout(dcabSheetClose,300);
  });
}
// касание уже открыло набор номера; здесь только говорим станции, кого набрать этому курьеру
async function dcabCall(btn){
  const [id,w]=String(btn.dataset.dcabcall||'').split(':');
  if(!id)return;
  try{
    const {data:sess}=await sb.auth.getSession();
    const token=sess&&sess.session?sess.session.access_token:'';
    const r=await fetch(SF_BRIDGE+'/api/call/through',{method:'POST',keepalive:true,
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({inbound_id:id,which:+w===2?2:1})});
    const j=await r.json().catch(()=>({}));
    // молчим, когда всё хорошо; говорим только если станция клиента НЕ наберёт
    if(!r.ok||!j.ok)toast('Не звоните — звонок не подготовлен: '+((j&&j.message)||'попробуйте ещё раз'),8000);
  }catch(e){toast('Не звоните — нет связи с сервером телефонии',6000);}
}
// рабочий день курьер закрыл кнопкой «Завершить день» на экране итогов (courier_shifts, db/109)
function dcabFinished(){return !!(dcab&&dcab.shift&&dcab.shift.finished_at);}
async function dcabFinish(finish){
  let why='';
  try{
    const {data,error}=await sb.rpc('courier_cab_finish',{p_finish:!!finish,p_courier_no:dcabIsOffice()?(+dcabF.courier||null):null});
    if(error)why=dbErrText(error);else if(!data||!data.ok)why='Не получилось — попробуйте ещё раз';
  }catch(e){why=dbErrText(e);}
  toast(why||(finish?'Работа на сегодня закончена':'Смена снова открыта'),why?5000:2500);
  if(!why&&finish)dcabOvClose();
  await dcabLoad(true);
}
// статус на карточке: кнопка во всю ширину, открывает лист выбора
function dcabStBtn(o){
  const lock=!o.can_edit||(dcabFinished()&&!dcabIsOffice());
  return `<button type="button" class="dc2-st" data-dcabpick="${o.id}" ${lock?'disabled':''} style="--c:${dcabColor(dcabSt(o.status_id))}"><i></i><b>${esc(dcabStName(o))}</b>${o.ctime?`<em>${DC.clock}${esc(o.ctime)}</em>`:''}${dcabSplitText(o)?`<em>${esc(dcabSplitText(o))}</em>`:''}${lock?'':DC.down}</button>`;
}
/* КОММЕНТАРИЙ КУРЬЕРА (просьба владельца 05.12.2026) — чтобы карточка не росла: рядом со статусом маленькая кнопка,
   а сам текст — одной строкой с многоточием и только когда он есть. Пишется в лист снизу (dcabNoteOpen). */
function dcabNoteLine(o){return o.note?`<button type="button" class="dc2-note" data-dcabnote="${o.id}" title="Изменить комментарий">${DC.note}<span>${esc(o.note)}</span></button>`:'';}
function dcabNoteBtn(o){return `<button type="button" class="dc2-nbtn${o.note?' has':''}" data-dcabnote="${o.id}" title="${o.note?'Изменить комментарий':'Добавить комментарий'}" aria-label="Комментарий">${DC.note}</button>`;}
function dcabCard(o){
  const place=dcabPlace(o),when=dcabWhen(o);
  // цвет полосы — по отметке статуса «Цвет в кабинете» (extra_statuses.tone): зелёный — сделано, красный — отказ / нет товара
  const tone=o.tone==='green'||o.tone==='red'?' tone-'+o.tone:'';
  const flash=dcabFlash.id===o.id&&Date.now()<dcabFlash.until?' dc2-flash':'';
  return `<div class="dcab-card dc2-card${tone}${flash}" data-dcabid="${o.id}">
    <div class="dc2-ctop">
      <span class="dcab-grip" title="Потяните, чтобы переставить">⠿</span>
      <span class="dc2-code">#${esc(o.code||'')}${typeof copyBtn==='function'?copyBtn(o.code):''}</span>
      <span class="dc2-amt"><b>${dcabMoney(o.amount)}</b><small>ЗП ${dcabMoney(o.rate||0)}</small></span>
    </div>
    <div class="dc2-name">${esc(o.client||'Без имени')}</div>
    <div class="dc2-addr${place?'':' none'}">${DC.pin}<span>${esc(place||'адрес не указан')}</span></div>
    ${o.goods?`<div class="dc2-goods"><b>Состав:</b> ${esc(o.goods)}</div>`:''}
    ${when||o.comment?`<div class="dc2-meta">${when?`<span>🗓 доставка ${esc(when)}</span>`:''}${o.comment?`<span>💬 ${esc(o.comment)}</span>`:''}</div>`:''}
    <div class="dc2-acts">${dcabCardCallBtns(o)}<button type="button" class="dc2-btn" data-gis="${esc(dcabPlaceGis(o))}" ${place?'':'disabled'}>${DC.map} Маршрут</button></div>
    ${dcabKpRow(o)}
    ${dcabNoteLine(o)}
    <div class="dc2-strow">${dcabStBtn(o)}${dcabNoteBtn(o)}</div>
    ${o.can_edit?'':'<div class="dc2-lock">Статус поставлен — изменить его может только администратор или администратор логистики</div>'}
  </div>`;
}
function dcabListHtml(rows,total){
  // заголовок перед каждой группой статуса — когда групп в списке больше одной
  const gk=o=>(dcabBottom(o)?'b':'a')+':'+(o.status_id||'-');
  const groups=new Map();rows.forEach(o=>groups.set(gk(o),(groups.get(gk(o))||0)+1));
  let last=null;
  const item=o=>{const k=gk(o);let h='';
    if(groups.size>1&&k!==last){last=k;
      h=`<div class="dc2-grp" style="--c:${dcabColor(dcabSt(o.status_id))}"><i></i><b>${esc(dcabStName(o))}</b><span>${groups.get(k)}</span></div>`;}
    return h+dcabCard(o);};
  return rows.length?rows.map(item).join('')
    :`<div class="dc2-empty">${total?'По этому отбору заказов нет.':'Заказов в работе нет. Заказ появляется здесь, когда ему в «CPA трафике» вписан ваш номер курьера.'}</div>`;
}

let dcabDrawT=0,dcabTouchOn=false,dcabScrollAt=0;
window.addEventListener('touchstart',()=>{dcabTouchOn=true;},{passive:true,capture:true});
window.addEventListener('touchend',()=>{dcabTouchOn=false;},{passive:true,capture:true});
window.addEventListener('touchcancel',()=>{dcabTouchOn=false;},{passive:true,capture:true});
window.addEventListener('scroll',()=>{dcabScrollAt=Date.now();},{passive:true});
function dcabScrolling(){return S.tab==='mydelivery'&&!_dcabDrag&&(dcabTouchOn||Date.now()-dcabScrollAt<500);}
function dcabDraw(force){
  const main=$('main');if(!main||S.tab!=='mydelivery')return;
  if(_dcabDrag)return;                                 // карточку несут пальцем — список не трогаем
  if(dcabIsOffice()&&dcabSub==='report')return;        // у офиса открыт «Отчёт» — список заказов не рисуем поверх
  // человек печатает в поиске — фоновая перерисовка подождёт
  if(!force){const a=document.activeElement;if(a&&a.matches&&a.matches('#dcabQ'))return;}
  const office=dcabIsOffice();
  const ready=!!(dcab&&!dcab.error);
  const sum=(dcab&&dcab.summary)||{total:0,buyout:0,cash:0,kaspi:0,salary:0,with_status:0,no_rate:0,open:0};
  // «Заказов», процент выкупа и «готово N из M» — по сегодняшним заказам (см. dcabIsToday)
  const allToday=ready?dcabDayRows(dcab.orders||[],'today'):[];
  const nTotal=allToday.length;
  const pct=nTotal?Math.min(100,Math.round(sum.buyout*100/nTotal)):0;
  const done=allToday.filter(o=>o.closed).length;
  const who=ready?[`№ ${dcab.courier_no}`,office?dcab.name:dcabShortName(dcab.name),dcab.city].filter(Boolean).join(' · '):'';
  const cSel=office?`<select id="dcabCourier">${(dcabCouriers||[]).map(c=>
    `<option value="${c.no}" ${String(dcabF.courier)===String(c.no)?'selected':''}>№ ${c.no} · ${esc(c.name||'')}</option>`).join('')||'<option value="">курьеров с номером нет</option>'}</select>`:'';
  const top=`<div class="dc2-top">
      <div class="dc2-ttl"><h1>${office?'Кабинет доставщика':'Мои доставки'}</h1>${who?`<p>${esc(who)}</p>`:''}</div>
      ${office?`<div class="dc2-office">${cSel}${dcabSubSwitch('orders')}</div>`:''}
      ${ready&&!office?`<button type="button" class="dc2-take" id="dcabTake" title="Отсканируйте наклейку коробки или накладную заказа">📦 Принять по штрих-коду</button>`:''}
      ${ready&&!office&&!dcabFinished()?`<button type="button" class="dc2-fin" id="dcabFinish">${DC.check}<span><b>Закончил работу</b><small>готово ${done} из ${nTotal}</small></span></button>`:''}
    </div>
    <div class="dc2-hero">
      <div class="dc2-hrow">
        <div title="Заказы на сегодня: дата доставки сегодня или итоговый статус поставлен сегодня"><span>Заказов</span><b>${nTotal}</b></div>
        <div title="Заказы, которым сегодня поставлен статус с отметкой «Считать выкупом», от заказов на сегодня"><span>Выкуп</span><b>${pct}<small>%</small></b></div>
        <div title="Сумма ставок за статусы, поставленные сегодня"><span>Зарплата</span><b>${dcabMoney(sum.salary)}</b></div>
      </div>
      <div class="dc2-hfoot">${ready
        ?`<button type="button" class="${dcabF.view==='pay:cash'?'on':''}" data-dcabv="pay:cash" title="Показать заказы, оплаченные наличными сегодня">Наличные <b>${dcabMoney(sum.cash)}</b></button><button type="button" class="${dcabF.view==='pay:kaspi'?'on':''}" data-dcabv="pay:kaspi" title="Показать заказы, оплаченные через Kaspi Pay сегодня">Kaspi Pay <b>${dcabMoney(sum.kaspi)}</b></button>`
        :`<span>Наличные <b>${dcabMoney(sum.cash)}</b></span><span>Kaspi Pay <b>${dcabMoney(sum.kaspi)}</b></span>`}${(+sum.refund||0)>0?`<span class="dc2-refund" title="Возвраты денег клиентам, сделанные сегодня (статус «СДЕЛАН ВОЗВРАТ ДЕНЕГ»). К сдаче наличными: ${dcabMoney((+sum.cash||0)-(+sum.refund||0))}"><b>− ${dcabMoney(sum.refund)}</b><span>возврат денег клиенту сделан</span></span>`:''}</div>
    </div>`;
  let body='';
  if(dcabErr&&!dcab)body=`<div class="panel"><div class="empty" style="color:var(--rust)">Не удалось загрузить заказы: ${esc(dcabErr)}<br><br><button class="btn" id="dcabRetry">Повторить</button></div></div>`;
  else if(office&&!dcabF.courier)body=`<div class="panel"><div class="empty">${dcabCouriers===null?'Загружаем курьеров…':'Нет курьеров с номером. Номер курьера ставится в карточке сотрудника — курьеру по заказам.'}</div></div>`;
  else if(!dcab)body='<div class="panel"><div class="empty">Загружаем заказы…</div></div>';
  else if(dcab.error==='no_number')body='<div class="panel"><div class="empty">В вашей карточке сотрудника нет номера курьера. Попросите администратора проставить его в разделе «Сотрудники».</div></div>';
  else if(dcab.error)body='<div class="panel"><div class="empty">Нет доступа к кабинету доставщика.</div></div>';
  else{
    const every=dcab.orders||[];
    const nOther=DCAB_OTHER_DAYS?dcabDayRows(every,'other').length:0;
    if(dcabF.day==='other'&&!nOther)dcabF.day='today';
    const all=dcabDayRows(every);
    const dayBtn=(k,t,n)=>`<button type="button" class="${dcabF.day===k?'on':''}" data-dcabday="${k}">${t} <i>${n}</i></button>`;
    // переключатель виден, только когда есть заказы не на сегодня
    const days=nOther?`<div class="dc2-days">${dayBtn('today','Сегодня',dcabDayRows(every,'today').length)}${dayBtn('other','Другие дни',nOther)}</div>`:'';
    const stTiles=dcabStatusTiles(all);
    if(!['all','open','pay:cash','pay:kaspi','tomorrow'].includes(dcabF.view)&&!stTiles.some(t=>'st:'+t.id===dcabF.view))dcabF.view='all';
    const nBuy=all.filter(o=>{const s=dcabSt(o.status_id);return !!(s&&s.buyout);}).length;
    const nOpen=all.filter(o=>!o.closed).length;
    const chip=(k,t,n)=>`<button type="button" class="dc2-tile${dcabF.view===k?' active':''}" data-dcabv="${k}" title="${t}"><b>${n}</b><span>${t}</span></button>`;
    const notes=[];
    if(!dcab.city_ok)notes.push('Город курьера не найден среди «Курьерских городов» — ставка зарплаты берётся по городу заказа.');
    const sh=dcab.shift,ft=(sh&&sh.totals)||{};
    const finBar=sh&&sh.finished_at?`<div class="dc2-done">
        <div><b>✅ Работа закончена в ${esc(fmtDateTime(sh.finished_at).slice(-5))}</b>
          <span>наличные ${dcabMoney(ft.cash)} · Kaspi Pay ${dcabMoney(ft.kaspi)} · зарплата ${dcabMoney(ft.salary)}</span></div>
        <button class="btn ghost sm" id="dcabReopen">${office?'Открыть смену':'Продолжить работу'}</button></div>`:'';
    body=`<div id="dcabBody">
      ${finBar}
      ${notes.length?`<div class="dcab-note">${notes.map(esc).join('<br>')}</div>`:''}
      ${days}
      <div class="dc2-flt">${chip('all','Все',all.length)}${stTiles.map(t=>chip('st:'+t.id,esc(t.label),t.n)).join('')}</div>
      ${dcabF.view==='open'?`<div class="dc2-chips"><button type="button" class="dc2-chip active" data-dcabv="all">Без итогового статуса <i>${nOpen}</i> ✕</button></div>`:''}
      ${dcabF.view==='tomorrow'?`<div class="dc2-chips"><button type="button" class="dc2-chip active" data-dcabv="all">Заказы на завтра <i>${dcabTomorrowRows(every).length}</i> ✕</button></div>`:''}
      ${DCAB_PAY_VIEW[dcabF.view]?`<div class="dc2-chips"><button type="button" class="dc2-chip active" data-dcabv="all">${DCAB_PAY_VIEW[dcabF.view]}: оплачено сегодня <i>${dcabPayRows(all,dcabF.view.slice(4)).length}</i> ✕</button></div>`:''}
      <label class="dc2-search">${DC.search}<input type="search" id="dcabQ" placeholder="${office?'ID, имя, телефон, адрес':'ID, имя или адрес'}" value="${esc(dcabF.q)}"></label>
      <div class="dcab-list">${dcabListHtml(dcabRows(),all.length)}</div>
    </div>`;
  }
  /* ЭКРАН НЕ ДЁРГАЕТСЯ (жалоба владельца 10.12.2026 со снимком из приложения): перерисовка шла каждые
     полминуты-минуту (свежие заказы, проверка счёта Kaspi) — и во время прокрутки пальцем откатывала экран
     туда, где он был в момент перерисовки. Теперь: ничего не изменилось — не перерисовываем вовсе; палец
     на экране или страница ещё едет по инерции — перерисовка ждёт. */
  const html=`<div class="dc2">${top}${dcabVoipDownHtml()}${body}</div>`;
  if(main._dcabHtml===html&&main.firstElementChild&&main.firstElementChild.classList.contains('dc2')){dcabOvRender();return;}
  if(dcabScrolling()){clearTimeout(dcabDrawT);dcabDrawT=setTimeout(()=>dcabDraw(force),400);return;}
  const keepY=window.scrollY;
  main.innerHTML=html;main._dcabHtml=html;
  {const ic=$('dcabIceCheck');if(ic)ic.onclick=async()=>{
    ic.disabled=true;ic.textContent='Проверяем…';
    const r=typeof sfIceProbe==='function'?await sfIceProbe('кнопка'):null;
    if(dcabVoipDown()){toast(r&&r.ok?'Проверим ещё раз через несколько минут — пока звоните обычным звонком':'Пока не работает. Закройте приложение полностью и откройте заново или перезагрузите телефон',6000);ic.disabled=false;ic.textContent='Проверить';}
  };}
  if(dcabLockY==null&&window.scrollY!==keepY)window.scrollTo(0,keepY);
  main.querySelectorAll('[data-dcabv]').forEach(b=>b.onclick=()=>{const v=b.dataset.dcabv,was=dcabF.view;dcabF.view=(v!=='all'&&dcabF.view===v)?'all':v;dcabDraw(true);
    // пункт меню «Заказы на завтра» подсвечен, пока стоит этот отбор
    if((was==='tomorrow')!==(dcabF.view==='tomorrow')&&typeof buildNav==='function')buildNav();});
  main.querySelectorAll('[data-dcabday]').forEach(b=>b.onclick=()=>{if(dcabF.day===b.dataset.dcabday)return;dcabF.day=b.dataset.dcabday;dcabF.view='all';dcabDraw(true);});
  if($('dcabRetry'))$('dcabRetry').onclick=()=>dcabLoad(true);
  main.querySelectorAll('[data-dcabsub]').forEach(b=>b.onclick=()=>{dcabSub=b.dataset.dcabsub;dcabOvClose();renderCourierCab();});
  if($('dcabFinish'))$('dcabFinish').onclick=()=>dcabOvOpen({kind:'sum'});
  if($('dcabTake'))$('dcabTake').onclick=()=>{if(typeof dcabTakeOpen==='function')dcabTakeOpen();};
  if($('dcabReopen'))$('dcabReopen').onclick=()=>dcabFinish(false);
  if($('dcabCourier'))$('dcabCourier').onchange=e=>{dcabF.courier=e.target.value;dcab=null;dcabOvClose();dcabDraw(true);dcabLoad(true);};
  const q=$('dcabQ'),list=main.querySelector('.dcab-list');
  if(q)q.oninput=()=>{dcabF.q=q.value;main._dcabHtml=null;if(list)list.innerHTML=dcabListHtml(dcabRows(),(dcabF.q.trim()&&DCAB_OTHER_DAYS)?((dcab&&dcab.orders)||[]).length:dcabDayRows((dcab&&dcab.orders)||[]).length);};
  dcabBindList(list);
  dcabOvRender();
}
/* Обработчики списка — ОДИН раз на контейнер: карточки внутри перерисовываются при поиске.
   ДВОЙНОЕ НАЖАТИЕ на карточку открывает экран заказа (просьба владельца). Считаем сами: два
   нажатия на одну карточку за DCAB_DBL_MS — событие dblclick на iPhone не приходит. */
const DCAB_DBL_MS=450;
let dcabTap={id:'',at:0};
function dcabBindList(list){
  if(!list)return;
  dcabBindDrag(list);
  if(list._dcabBound)return;list._dcabBound=true;
  list.addEventListener('click',e=>{
    const t=e.target;
    const cpk=t.closest('[data-dcabcallpick]');if(cpk){dcabCallPickOpen(cpk.dataset.dcabcallpick);return;}
    const voip=t.closest('[data-dcabvoip]');if(voip){dcabVoipCall(voip);return;}
    const call=t.closest('[data-dcabcall]');if(call){dcabCall(call);return;}           // ссылку не отменяем: набор открывает сам телефон
    const kp=t.closest('[data-dcabkp]');if(kp){dcabKpAct(kp);return;}
    const gis=t.closest('[data-gis]');if(gis){e.preventDefault();if(gis.dataset.gis)open2gis(gis.dataset.gis);return;}
    const pick=t.closest('[data-dcabpick]');if(pick){dcabSheetOpen(pick.dataset.dcabpick,'all');return;}
    const nt=t.closest('[data-dcabnote]');if(nt){dcabNoteOpen(nt.dataset.dcabnote);return;}
    if(t.closest('button,a,input,select,textarea,.dcab-grip'))return;
    const card=t.closest('.dcab-card');if(!card)return;
    const id=card.dataset.dcabid,now=Date.now();
    if(dcabTap.id===id&&now-dcabTap.at<DCAB_DBL_MS){dcabTap={id:'',at:0};dcabOvOpen({kind:'order',id});}
    else dcabTap={id,at:now};
  });
}

/* ПРОКРУТКА СТРАНИЦЫ ПОД СЛОЕМ. На iPhone `overflow:hidden` у body страницу не держит: палец на
   листе статусов прокручивал список ПОД ним, и после выбора статуса на экране оказывались другие
   заказы — со старыми статусами. Со стороны это выглядело как «статус не сохранился» (жалоба
   владельца 03.12.2026; найдено в симуляторе). Поэтому страницу закрепляем по-настоящему:
   body становится position:fixed со сдвигом на текущую прокрутку, а при закрытии возвращается. */
let dcabLockY=null;
function dcabLock(){
  if(dcabLockY!=null)return;
  dcabLockY=window.scrollY||0;
  const b=document.body;
  b.style.position='fixed';b.style.top=(-dcabLockY)+'px';b.style.left='0';b.style.right='0';b.style.width='100%';
  b.classList.add('dc2-lock');
}
function dcabUnlock(){
  if(dcabLockY==null)return;
  const y=dcabLockY;dcabLockY=null;
  const b=document.body;
  b.style.position=b.style.top=b.style.left=b.style.right=b.style.width='';
  b.classList.remove('dc2-lock');
  window.scrollTo(0,y);
}
/* ---------- слой поверх списка: экран заказа и «Итоги дня» ---------- */
let dcabOv=null;                 // {kind:'order',id} | {kind:'sum'}
let dcabSumOk=false;             // галочка «Наличные пересчитаны»
function dcabOvClose(){
  dcabOv=null;dcabSheetClose();
  const el=$('dcabOv');if(el)el.remove();
  if(!dcabCallOn)dcabUnlock();
}
function dcabOvOpen(v){dcabOv=v;if(v.kind==='sum')dcabSumOk=false;dcabOvRender();}
function dcabOvRender(){
  if(!dcabOv)return;
  if(S.tab!=='mydelivery'||!dcab||dcab.error){dcabOvClose();return;}
  const o=dcabOv.kind==='order'?dcabOrderOf(dcabOv.id):null;
  if(dcabOv.kind==='order'&&!o){dcabOvClose();return;}        // заказ ушёл из списка (передали другому курьеру)
  let el=$('dcabOv');
  if(!el){
    el=document.createElement('div');el.id='dcabOv';el.className='dc2-ov';document.body.appendChild(el);
    el.addEventListener('click',e=>{
      const t=e.target;
      if(t===el||t.closest('[data-dcov="back"]')){dcabOvClose();return;}
      const voip=t.closest('[data-dcabvoip]');if(voip){dcabVoipCall(voip);return;}
      const call=t.closest('[data-dcabcall]');if(call){dcabCall(call);return;}
      const kp=t.closest('[data-dcabkp]');if(kp){dcabKpAct(kp);return;}
      const gis=t.closest('[data-gis]');if(gis){e.preventDefault();if(gis.dataset.gis)open2gis(gis.dataset.gis);return;}
      const pick=t.closest('[data-dcabpick]');if(pick){dcabSheetOpen(pick.dataset.dcabpick,pick.dataset.mode||'all');return;}
      const nt=t.closest('[data-dcabnote]');if(nt){dcabNoteOpen(nt.dataset.dcabnote);return;}
      if(t.closest('[data-dcov="finish"]')){const b=t.closest('[data-dcov="finish"]');if(b.disabled)return;b.disabled=true;dcabFinish(true);return;}
      if(t.closest('[data-dcov="showopen"]')){dcabF.view='open';dcabF.day='today';dcabF.q='';dcabOvClose();dcabDraw(true);window.scrollTo(0,0);}
    });
    el.addEventListener('change',e=>{
      if(e.target&&e.target.id==='dcabSumOk'){dcabSumOk=!!e.target.checked;const b=el.querySelector('[data-dcov="finish"]');if(b)b.disabled=!dcabSumOk;}
    });
  }
  dcabLock();
  const sc=el.querySelector('.dc2-ovb'),keep=sc?sc.scrollTop:0;
  el.innerHTML=o?dcabOrderHtml(o):dcabSumHtml();
  const sc2=el.querySelector('.dc2-ovb');if(sc2&&keep)sc2.scrollTop=keep;
}
function dcabOrderHtml(o){
  const office=dcabIsOffice(),place=dcabPlace(o),when=dcabWhen(o);
  const fin=dcabFinished()&&!office;
  const items=Array.isArray(o.items)&&o.items.length?o.items:null;
  const wa=office&&phoneStored(o.phone)?`<a class="dc2-btn" href="https://wa.me/7${phoneStored(o.phone)}" target="_blank" rel="noopener">${DC.wa} WhatsApp</a>`:'';
  const foot=fin?'<div class="dc2-locknote">Вы закончили работу на сегодня. Чтобы менять статусы, нажмите «Продолжить работу» в списке.</div>'
    :!o.can_edit?'<div class="dc2-locknote">Заказ отмечен доставленным — изменить статус может только администратор или администратор логистики.</div>'
    :`<button type="button" class="dc2-btn" data-dcabpick="${o.id}" data-mode="other">Другой статус ${DC.down}</button>
      <button type="button" class="dc2-go" data-dcabpick="${o.id}" data-mode="buyout">${DC.check} Выкуп</button>`;
  return `<div class="dc2-ovp" role="dialog" aria-label="Заказ ${esc(o.code||'')}">
    <div class="dc2-ovh"><button type="button" class="dc2-back" data-dcov="back" aria-label="Назад">${DC.back}</button><b>Заказ #${esc(o.code||'')}</b>${typeof copyBtn==='function'?copyBtn(o.code):''}</div>
    <div class="dc2-ovb">
      <div class="dc2-orow"><span class="dc2-pill" style="--c:${dcabColor(dcabSt(o.status_id))}"><i></i>${esc(dcabStName(o))}${o.ctime?' · '+esc(o.ctime):''}${dcabSplitText(o)?' · '+esc(dcabSplitText(o)):''}</span>
        <span class="dc2-big">${dcabMoney(o.amount)}<small>ЗП ${dcabMoney(o.rate||0)}</small></span></div>
      <div class="dc2-box"><div class="dc2-lbl">Клиент</div><div class="dc2-oname">${esc(o.client||'Без имени')}</div>
        <div class="dc2-acts">${dcabCallBtns(o,true)}${wa}</div>${dcabKpRow(o)}</div>
      <div class="dc2-box"><div class="dc2-lbl">Адрес</div>
        <div class="dc2-addr full${place?'':' none'}">${DC.pin}<span>${esc(place||'адрес не указан')}</span></div>
        ${when?`<div class="dc2-meta"><span>🗓 доставка ${esc(when)}</span></div>`:''}
        <button type="button" class="dc2-btn wide" data-gis="${esc(dcabPlaceGis(o))}" ${place?'':'disabled'}>${DC.map} Построить маршрут</button></div>
      ${o.comment?`<div class="dc2-box"><div class="dc2-lbl">Комментарий</div><div style="font-size:15px;overflow-wrap:anywhere">${esc(o.comment)}</div></div>`:''}
      <div class="dc2-box"><div class="dc2-lbl">Комментарий курьера</div>
        ${o.note?`<div style="font-size:15px;overflow-wrap:anywhere">${esc(o.note)}</div>`:''}
        <button type="button" class="dc2-btn wide" data-dcabnote="${o.id}">${DC.note} ${o.note?'Изменить комментарий':'Добавить комментарий'}</button></div>
      <div class="dc2-box" style="gap:0"><div class="dc2-lbl" style="margin-bottom:10px">Состав заказа</div>
        ${items?items.map(i=>`<div class="dc2-item"><span>${esc(i.name||'товар')}</span><b>×${+i.qty||1}</b></div>`).join('')
          :`<div class="dc2-item${o.goods?'':' none'}"><span>${esc(o.goods||'состав не указан')}</span></div>`}</div>
    </div>
    <div class="dc2-ovf">${foot}</div>
  </div>`;
}
function dcabSumHtml(){
  const sum=(dcab&&dcab.summary)||{},all=dcabDayRows((dcab&&dcab.orders)||[],'today');   // итоги — по заказам на сегодня
  const total=all.length,buy=Math.min(+sum.buyout||0,total),pct=total?Math.round(buy*100/total):0;
  const open=all.filter(o=>!o.closed),by=new Map();
  open.forEach(o=>{const n=dcabStName(o);by.set(n,(by.get(n)||0)+1);});
  const names=[...by.entries()].sort((a,b)=>b[1]-a[1]);
  const n=open.length,left=dcabPl(n,['остался','остались','осталось']);
  const warn=!n?'':names.length===1
    ?`${n} ${dcabPl(n,['заказ','заказа','заказов'])} ${left} в статусе «${names[0][0]}».`
    :`${n} ${dcabPl(n,['заказ','заказа','заказов'])} ${left} без итогового статуса: ${names.slice(0,4).map(([k,c])=>k+' — '+c).join(', ')}${names.length>4?' и другие':''}.`;
  const day=dcab.today?new Date(dcab.today+'T00:00:00').toLocaleDateString('ru-RU',{day:'numeric',month:'long'}):'';
  const who=[`№ ${dcab.courier_no}`,dcab.name,dcab.city,day].filter(Boolean).join(' · ');
  const needCash=(+sum.cash||0)>0;
  if(!needCash)dcabSumOk=true;
  const notes=[];
  return `<div class="dc2-ovp" role="dialog" aria-label="Итоги дня">
    <div class="dc2-ovh"><button type="button" class="dc2-back" data-dcov="back" aria-label="Назад">${DC.back}</button><b>Итоги дня</b></div>
    <div class="dc2-ovb">
      <div class="dc2-ovsub">${esc(who)}</div>
      <div class="dc2-tiles">
        <div class="dc2-tile"><b>${total}</b><span>${dcabPl(total,['заказ','заказа','заказов'])}</span></div>
        <div class="dc2-tile g"><b>${buy}</b><span>выкуп · ${pct}%</span></div>
        <div class="dc2-tile"><b>${Math.max(0,total-buy)}</b><span>другие статусы</span></div>
      </div>
      ${warn?`<div class="dc2-warn">${DC.warn}<div>${esc(warn)} Поставьте итоговый статус перед завершением.<button type="button" data-dcov="showopen">Показать заказы</button></div></div>`:''}
      <div class="dc2-box" style="gap:0"><div class="dc2-lbl" style="margin-bottom:10px">Касса</div>
        ${(+sum.refund||0)>0?`<div class="dc2-kline"><span>Наличные по заказам<small>собрано сегодня</small></span><b>${dcabMoney(sum.cash)}</b></div>
        <div class="dc2-kline"><span>Возврат денег клиентам<small>${+sum.refund_n||0} ${dcabPl(+sum.refund_n||0,['заказ','заказа','заказов'])} · выдано из наличных</small></span><b style="color:#B42318">−${dcabMoney(sum.refund)}</b></div>`:''}
        <div class="dc2-kline"><span>Сдать наличными<small>в кассу компании</small></span><b>${dcabMoney((+sum.cash||0)-(+sum.refund||0))}</b></div>
        <div class="dc2-kline"><span>Kaspi Pay<small>поступает на счёт</small></span><b>${dcabMoney(sum.kaspi)}</b></div>
        <div class="dc2-kline g"><span>Ваша зарплата<small>за сегодня</small></span><b>${dcabMoney(sum.salary)}</b></div>
      </div>
      ${notes.length?`<div class="dcab-note" style="margin:0">${notes.map(esc).join('<br>')}</div>`:''}
      ${needCash?`<label class="dc2-check"><input type="checkbox" id="dcabSumOk" ${dcabSumOk?'checked':''}> Наличные пересчитаны</label>`:''}
    </div>
    <div class="dc2-ovf"><button type="button" class="dc2-go" data-dcov="finish" ${dcabSumOk?'':'disabled'}>${DC.check} Завершить день</button></div>
  </div>`;
}

/* ---------- ЗВОНОК ИЗ ПРИЛОЖЕНИЯ ЧЕРЕЗ ИНТЕРНЕТ ----------
   Курьеру с галочкой «Звонки через приложение» (profiles.app_calls) кнопка «Позвонить» набирает
   не номер компании с сим-карты, а заказ через телефон CRM (sfDialOrder в js/24): разговор идёт
   через интернет и нашу станцию, клиент видит номер компании, номер клиента в телефон не
   попадает. Экран звонка — слой #dcabCall; за состоянием звонка он следит через window.sfHook
   (его зовёт sfRender при каждой смене состояния). Остальные курьеры звонят по-прежнему. */
DC.spk=dcSvg('<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>');
DC.dev=dcSvg('<path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4.5" height="7" rx="1.6"/><rect x="16.5" y="13" width="4.5" height="7" rx="1.6"/>');
DC.mic=dcSvg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>');
DC.micoff=dcSvg('<path d="M15 10V6a3 3 0 0 0-5.7-1.3M9 9v2a3 3 0 0 0 4.6 2.5M5.5 11a6.5 6.5 0 0 0 10.3 5.3M18.5 11c0 .8-.1 1.5-.4 2.2M12 17.5V21M4 4l16 16"/>');
DC.hang=dcSvg('<path d="M3.5 14.5c5-4.6 12-4.6 17 0l-1.9 2.6a1.3 1.3 0 0 1-1.6.4l-2.6-1.2a1.3 1.3 0 0 1-.7-1.4l.3-1.6a8.6 8.6 0 0 0-4 0l.3 1.6a1.3 1.3 0 0 1-.7 1.4L7 17.5a1.3 1.3 0 0 1-1.6-.4L3.5 14.5z"/>');
/* СВЕРНУТЬ РАЗГОВОР (просьба владельца 03.12.2026). Кнопка «Свернуть» убирает экран звонка и
   оставляет наверху маленькую плашку «● Имя · 0:45»: кабинетом можно пользоваться дальше — менять
   статусы, смотреть заказ, строить маршрут. Нажатие на плашку возвращает экран звонка. Из самого
   приложения тоже можно выйти (2ГИС, другие программы): в сборке 1.2 разговор продолжается в фоне. */
/* ЗАПАСНАЯ КНОПКА «ПОЗВОНИТЬ ОБЫЧНЫМ ЗВОНКОМ» ВЫКЛЮЧЕНА (решение владельца 05.12.2026, после
   того как интернет-звонок заработал через свой STUN: «обычный звонок убери, пусть звонят
   через CRM»). Код кнопки оставлен; вернуть — true. */
const DCAB_CALL_FALLBACK=false;
let dcabCallOn=false,dcabCallInfo=null,dcabCallCloseT=null,dcabCallMin=false,dcabCallPick=false,dcabVoipWait=false;
const DCAB_ROUTE_RU={receiver:'в трубке',speaker:'на громкой связи',bluetooth:'в гарнитуре',headphones:'в наушниках'};
const DCAB_SINK_RU={receiver:'Телефон (трубка)',speaker:'Громкая связь',bluetooth:'Гарнитура',headphones:'Наушники'};
/* (12.12.2026) Интернет-звонок на этом телефоне сейчас не работает (телефон не выдаёт сетевые адреса —
   отметка sfIceBad в js/24): «Позвонить» рисуется ссылкой обычного звонка через номер компании, как у
   курьеров без галочки «Звонки через приложение». Отметку ставит сорвавшийся звонок, снимает проба. */
function dcabVoipDown(){return typeof sfIceBad==='function'&&sfIceBad();}
function dcabVoip(){return !dcabIsOffice()&&!!(S.me&&S.me.app_calls)&&typeof sfDialOrder==='function'&&!dcabVoipDown();}
// хвост своего номера из карточки сотрудника: станция узнаёт курьера по номеру, с которого он звонит
function dcabMyTail(){const d=String((S.me&&S.me.phone)||'').replace(/\D/g,'');return d.length>=10?'…'+d.slice(-4):'';}
function dcabSimHint(){const t=dcabMyTail();return 'Звоните с сим-карты, номер которой записан в вашей карточке сотрудника'+(t?' ('+t+')':'')+' — по нему станция узнаёт вас и соединяет с клиентом.';}
// полоса над списком, пока отметка стоит
function dcabVoipDownHtml(){
  if(dcabIsOffice()||!(S.me&&S.me.app_calls)||!dcabVoipDown())return '';
  return `<div class="dc2-voipdown"><div><b>Звонок через интернет на этом телефоне сейчас не работает.</b> Кнопка «Позвонить» звонит обычным звонком через номер компании. ${esc(dcabSimHint())}<small>Обычно помогает: полностью закрыть приложение и открыть заново, либо перезагрузить телефон.</small></div><button type="button" id="dcabIceCheck">Проверить</button></div>`;
}
window.sfIceHook=function(bad){
  if(dcabIsOffice())return;
  toast(bad?'Звонок через интернет сейчас не работает — «Позвонить» звонит обычным звонком через номер компании':'Звонок через интернет снова работает',bad?7000:3500);
  if(S.tab==='mydelivery')dcabDraw(true);
};
function dcabVoipCall(btn){
  const [id,w]=String(btn.dataset.dcabvoip||'').split(':');
  if(!id)return;
  if(dcabCallOn){if(dcabCallMin)dcabCallRestore();return;}
  if(sfState!=='online'){
    /* Телефон приложения ещё не на линии (только что вернулись в приложение, связь оборвалась).
       Раньше здесь был только совет «попробуйте через пару секунд», и курьер жал кнопку впустую.
       Теперь ждём линию сами до восьми секунд и звоним, как только она появилась; не появилась —
       говорим причину и предлагаем обычный звонок через номер компании. */
    if(dcabVoipWait)return;
    if(typeof sfDiag==='function')sfDiag('noline',{state:sfState,err:String(sfErr||'').slice(0,80)});
    if(sfState!=='connecting')sfGoOnline();
    toast('Подключаем телефон…',2500);
    dcabVoipWait=true;
    const t0=Date.now();
    const tick=()=>{
      if(sfState==='online'){dcabVoipWait=false;dcabVoipCall(btn);return;}
      if(Date.now()-t0>8000||(sfState==='error'&&Date.now()-t0>2500)){
        dcabVoipWait=false;
        if(typeof sfDiag==='function')sfDiag('nolinefail',{state:sfState,err:String(sfErr||'').slice(0,80)});
        dcabCallInfo={name:'Клиент',code:'',id,w:+w===2?2:1,failed:true,ended:'Нет связи с телефонией'+(sfErr?': '+sfErr:'')+'. Проверьте интернет и позвоните ещё раз.'};
        const o2=dcabOrderOf(id);if(o2){dcabCallInfo.name=o2.client||'Клиент';dcabCallInfo.code=o2.code||'';}
        clearTimeout(dcabCallCloseT);
        dcabCallOn=true;dcabCallMin=false;dcabLock();dcabCallRender();
        dcabCallCloseT=setTimeout(dcabCallClose,DCAB_CALL_FALLBACK?20000:8000);
        return;
      }
      setTimeout(tick,300);
    };
    setTimeout(tick,300);
    return;
  }
  if(sfSession){toast('Звонок уже идёт');return;}
  const o=dcabOrderOf(id);
  dcabCallInfo={name:(o&&o.client)||'Клиент',code:(o&&o.code)||'',ended:'',id,w:+w===2?2:1,failed:false};
  if(!sfDialOrder(id,w,dcabCallInfo.name)){toast('Не удалось начать звонок — попробуйте ещё раз',4000);dcabCallInfo=null;return;}
  clearTimeout(dcabCallCloseT);
  dcabCallOn=true;dcabCallMin=false;dcabLock();dcabCallRender();
}
function dcabCallClose(){
  clearTimeout(dcabCallCloseT);
  dcabCallOn=false;dcabCallMin=false;dcabCallInfo=null;
  dcabGuardOff();
  const el=$('dcabCall');if(el)el.remove();
  const mini=$('dcabCallMini');if(mini)mini.remove();
  if(!dcabOv&&!dcabSheet)dcabUnlock();
}
function dcabCallMinimize(){
  if(!dcabCallOn||!sfCall)return;
  dcabCallMin=true;
  const el=$('dcabCall');if(el)el.remove();
  if(!dcabOv&&!dcabSheet)dcabUnlock();
  dcabCallRender();
}
function dcabCallRestore(){
  if(!dcabCallOn)return;
  dcabCallMin=false;
  const mini=$('dcabCallMini');if(mini)mini.remove();
  dcabLock();dcabCallRender();
}
/* ЗАЩИТА ОТ СЛУЧАЙНЫХ НАЖАТИЙ ВО ВРЕМЯ РАЗГОВОРА (08.12.2026). Экран во время звонка теперь не гаснет
   (sfWakeOn в js/24), а датчика приближения у страницы нет: телефон у уха — щека жмёт «Завершить» или
   «Микрофон». Поэтому через несколько секунд разговора без касаний экран закрывается тёмной заслонкой;
   открыть кнопки — два быстрых нажатия. В сборке приложения с датчиком приближения заслонки нет. */
const DCAB_GUARD_MS=5000;
let dcabGuardT=null,dcabGuardTap=0;
function dcabGuardEl(){
  let g=$('dcabGuard');
  if(!g){
    g=document.createElement('div');g.id='dcabGuard';g.className='dc2-call-guard';
    g.innerHTML='<div><b>Идёт разговор</b><span>Экран закрыт от случайных нажатий.<br>Нажмите дважды, чтобы открыть кнопки.</span></div>';
    const tap=e=>{
      e.preventDefault();e.stopPropagation();
      const now=Date.now();
      if(now-dcabGuardTap<450){dcabGuardTap=0;dcabGuardHide();dcabGuardArm();}else dcabGuardTap=now;
    };
    g.addEventListener('pointerdown',tap);
    g.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
    document.body.appendChild(g);
  }
  return g;
}
function dcabGuardHide(){const g=$('dcabGuard');if(g)g.classList.remove('on');}
function dcabGuardOff(){clearTimeout(dcabGuardT);dcabGuardT=null;const g=$('dcabGuard');if(g)g.remove();}
function dcabGuardArm(){
  clearTimeout(dcabGuardT);
  dcabGuardT=setTimeout(()=>{
    if(sfCall==='talk'&&dcabCallOn&&!dcabCallMin&&!sfNativeCalls&&!dcabCallPick)dcabGuardEl().classList.add('on');
  },DCAB_GUARD_MS);
}
function dcabCallRender(){
  if(!dcabCallOn||!dcabCallInfo)return;
  const talk=sfCall==='talk',live=!!sfCall;
  // заслонка — только в разговоре, на полном экране звонка и без датчика приближения
  if(talk&&!dcabCallMin&&!sfNativeCalls){if(!dcabGuardT&&!($('dcabGuard')&&$('dcabGuard').classList.contains('on')))dcabGuardArm();}
  else dcabGuardOff();
  // свёрнут: только плашка наверху
  if(dcabCallMin){
    let m=$('dcabCallMini');
    if(!m){
      m=document.createElement('button');m.type='button';m.id='dcabCallMini';m.className='dc2-callmini';document.body.appendChild(m);
      m.addEventListener('click',dcabCallRestore);
    }
    m.innerHTML=`<i></i><b>${esc(dcabShortName(dcabCallInfo.name)||'Клиент')}</b><span>${talk?`<span id="sfDur">${sfDur()}</span>`:(sfProg?'вызов…':'соединяем…')}</span>`;
    return;
  }
  let el=$('dcabCall');
  if(!el){
    el=document.createElement('div');el.id='dcabCall';el.className='dc2-call';document.body.appendChild(el);
    el.addEventListener('click',e=>{
      // запасной путь: обычный звонок через номер компании. Ссылку не отменяем — набор открывает
      // сам телефон; здесь говорим станции, кого набрать, и убираем зависший интернет-звонок.
      const fb=e.target.closest('[data-dcabcall]');
      if(fb){
        if(typeof sfDiag==='function')sfDiag('fallback',{stuck:sfStuck||'',live:!!sfSession});
        dcabCall(fb);
        if(sfSession){try{sfHangup();}catch(x){}}
        clearTimeout(dcabCallCloseT);dcabCallCloseT=setTimeout(dcabCallClose,600);
        return;
      }
      if(sfCall==='talk')dcabGuardArm();   // любое нажатие на экране звонка отодвигает заслонку
      const b=e.target.closest('[data-dccall]');if(!b)return;
      const a=b.dataset.dccall;
      if(a==='end'){if(sfSession)sfHangup();else dcabCallClose();}
      else if(a==='mute')sfToggleMute();
      else if(a==='spk')sfToggleSpeaker();
      else if(a==='pick'){if(sfSinkWeb){dcabCallPick=!dcabCallPick;dcabCallRender();}else sfPickRoute();}
      else if(a.indexOf('sink:')===0){dcabCallPick=false;sfSinkPick(a.slice(5));dcabCallRender();}
      else if(a==='min')dcabCallMinimize();
      else if(a==='micask')dcabMicAsk();
    });
    el.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
  }
  const st=talk?`<span id="sfDur">${sfDur()}</span>`:live?(sfProg?'Идёт вызов…':'Соединяем…'):esc(dcabCallInfo.ended||'Звонок завершён');
  const routeOn=talk&&(sfSinkWeb||sfNativeCalls);
  // подпись — куда звук идёт на самом деле (отчёт приложения), кнопка — что выбрано
  const rk=sfRoute?(sfRoute.real||sfRoute.kind):'';
  const where=routeOn&&sfRoute?(DCAB_ROUTE_RU[rk]?`<div class="dc2-call-route">Звук ${DCAB_ROUTE_RU[rk]}</div>`
    :(sfRoute.label?`<div class="dc2-call-route">Звук: ${esc(sfRoute.label)}</div>`:'')):'';
  if(!talk||!sfSinkWeb)dcabCallPick=false;
  /* ЗВОНОК НЕ УХОДИТ (сторож sfWatchCall в js/24): говорим, что именно мешает, и даём запасную
     кнопку — обычный звонок через номер компании (тот же путь, что у курьеров без галочки
     «Звонки через приложение»). Та же кнопка остаётся на экране, когда звонок сорвался. */
  const stuck=live&&!talk&&typeof sfStuck==='string'&&sfStuck;
  const warn=stuck==='mic'?'Телефон не даёт микрофон. Если на экране вопрос про микрофон — нажмите «Разрешить». Если вопроса нет: Настройки телефона → Jyldam (или Safari / Chrome) → Микрофон → включить, потом позвоните ещё раз.'
    :stuck==='ice'?'Телефон не может начать интернет-звонок: он не выдаёт сетевые адреса. Интернет при этом может работать. Нажмите «Позвонить обычным звонком» — звонок пойдёт с вашей сим-карты через номер компании. '+dcabSimHint()
    :stuck==='net'?'Станция не отвечает — связь с телефонией оборвалась. Нажмите «Завершить» и позвоните ещё раз или позвоните обычным звонком.'
    :stuck==='slow'?'Станция набирает клиента, оператор связи пока не отвечает — так бывает, когда телефон клиента выключен или вне сети. Подождите или завершите звонок.':'';
  // звонок сорвался из-за микрофона — на экране шаги, как его разрешить, и кнопка проверки (08.12.2026)
  const micHelp=!live&&dcabCallInfo.mic?dcabMicHelpHtml(dcabCallInfo.micTried):'';
  /* (12.12.2026) Запасная кнопка возвращена ТОЛЬКО для случая, когда приложение позвонить не может
     вовсе: вызов не ушёл с телефона ('ice') или станция не ответила ('net'). По журналу 12.12 у
     одного курьера так не ушла ни одна из четырёх попыток за день, у другого — девять подряд.
     При занято, недозвоне и долгом наборе ('slow') кнопки по-прежнему нет. */
  const fbOn=!!dcabCallInfo.id&&((stuck==='ice'||stuck==='net')||(DCAB_CALL_FALLBACK&&(!!stuck||(!live&&dcabCallInfo.failed))));
  const fb=fbOn?`<a class="dc2-call-fb" href="tel:${dcabDial()}" data-dcabcall="${dcabCallInfo.id}:${dcabCallInfo.w||1}">${DC.phone} Позвонить обычным звонком</a>`:'';
  // список устройств вывода, как их называет сам телефон
  const pick=dcabCallPick?`<div class="dc2-call-pick">${sfSinks.map((d,i)=>`<button type="button" data-dccall="sink:${i}" class="${sfRoute&&sfRoute.label===d.label&&sfRoute.kind===d.kind?'on':''}">${esc(d.label||DCAB_SINK_RU[d.kind]||'Устройство '+(i+1))}</button>`).join('')}</div>`:'';
  el.innerHTML=`${live?`<button type="button" class="dc2-call-min" data-dccall="min" aria-label="Свернуть">${DC.down}<span>Свернуть</span></button>`:''}
    <div class="dc2-call-top">
      <div class="dc2-call-ava">${DC.phone}</div>
      <h2>${esc(dcabCallInfo.name)}</h2>
      <p>${dcabCallInfo.code?'Заказ #'+esc(dcabCallInfo.code):''}</p>
      <div class="dc2-call-st${live?'':' end'}">${stuck==='slow'?'Набираем клиента…':st}</div>
      ${where}
      ${pick}
      ${warn?`<div class="dc2-call-warn">${warn}</div>`:''}
      ${micHelp}
      ${fb}
      ${live&&!sfNativeCalls&&!warn?'<div class="dc2-call-hint">Не сворачивайте приложение и не нажимайте кнопку блокировки — разговор прервётся. Экран сам не погаснет.</div>':''}
    </div>
    <div class="dc2-call-btns">
      ${talk?`<button type="button" class="dc2-cbtn${sfMuted?' on':''}" data-dccall="mute"><i>${sfMuted?DC.micoff:DC.mic}</i>${sfMuted?'Микрофон выключен':'Микрофон'}</button>`:''}
      ${routeOn?`<button type="button" class="dc2-cbtn${sfRoute&&sfRoute.speaker?' on':''}" data-dccall="spk"><i>${DC.spk}</i>${sfRoute&&sfRoute.speaker?'Громкая связь':'Динамик'}</button>`:''}
      ${talk&&(sfSinkWeb||(sfNativeCalls&&sfNativeInfo.picker))?`<button type="button" class="dc2-cbtn${dcabCallPick?' on':''}" data-dccall="pick"><i>${DC.dev}</i>Устройство</button>`:''}
      <button type="button" class="dc2-cbtn end" data-dccall="end"><i>${DC.hang}</i>${live?'Завершить':'Закрыть'}</button>
    </div>`;
}
/* МИКРОФОН ЗАПРЕЩЁН (жалоба владельца 08.12.2026, снимок с телефона курьера: «браузер не дал доступ к
   микрофону», двадцать попыток подряд). Сайт сам включить микрофон не может — это делает человек в
   настройках. Поэтому экран не закрывается, на нём шаги для ЕГО телефона (Chrome на Android, Safari
   или приложение на iPhone) и кнопка «Проверить микрофон»: она спрашивает микрофон ещё раз — если
   вопрос просто закрыли, браузер задаст его снова; разрешили — звонок набирается сам. */
function dcabMicDevice(){
  const ua=navigator.userAgent||'';
  if(/JyldamApp/i.test(ua))return /Android/i.test(ua)?'appand':'app';
  if(/Android/i.test(ua))return 'android';
  if(/iPhone|iPad|iPod/i.test(ua))return 'ios';
  return 'pc';
}
function dcabMicHelpHtml(tried){
  const steps={
    android:['Нажмите значок слева от адреса сайта — вверху экрана','«Разрешения» → «Микрофон» → «Разрешить»','Нажмите «Проверить микрофон» ниже'],
    ios:['Нажмите «аА» слева от адреса сайта','«Настройки веб-сайта» → «Микрофон» → «Разрешить»','Нажмите «Проверить микрофон» ниже'],
    appand:['Откройте «Настройки» телефона → «Приложения» → Jyldam','«Разрешения» → «Микрофон» → «Разрешить»','Вернитесь сюда и нажмите «Проверить микрофон»'],
    app:['Откройте «Настройки» телефона → Jyldam','Включите «Микрофон»','Вернитесь сюда и нажмите «Проверить микрофон»'],
    pc:['Нажмите значок слева от адреса сайта','«Микрофон» → «Разрешить»','Нажмите «Проверить микрофон» ниже'],
  };
  const extra={
    android:'Нет такого пункта? Настройки телефона → Приложения → Chrome → Разрешения → Микрофон → «Разрешить».',
    ios:'Не помогло? Настройки телефона → Приложения → Safari → Микрофон → «Разрешить».',
    app:'',pc:'',
  };
  const d=dcabMicDevice();
  return `<div class="dc2-call-help">
      <b>Как разрешить микрофон</b>
      <ol>${steps[d].map(s=>`<li>${s}</li>`).join('')}</ol>
      ${extra[d]?`<small>${extra[d]}</small>`:''}
      ${tried?'<em>Микрофон всё ещё запрещён — сделайте шаги выше и нажмите ещё раз.</em>':''}
      <button type="button" class="dc2-call-fb" data-dccall="micask">${DC.mic} Проверить микрофон</button>
    </div>`;
}
let dcabMicBusy=false;
async function dcabMicAsk(){
  if(dcabMicBusy||!dcabCallInfo)return;
  dcabMicBusy=true;
  let ok=false,err='';
  try{const s=await navigator.mediaDevices.getUserMedia({audio:true});s.getTracks().forEach(t=>{try{t.stop();}catch(x){}});ok=true;}
  catch(e){err=String((e&&(e.name||e.message))||e||'').slice(0,60);}
  dcabMicBusy=false;
  if(typeof sfDiag==='function')sfDiag('micask',{ok,err,dev:dcabMicDevice()});
  if(!dcabCallInfo)return;
  if(ok){
    const id=dcabCallInfo.id,w=dcabCallInfo.w||1;
    dcabCallClose();
    toast('Микрофон разрешён — звоним',2500);
    if(id)dcabVoipCall({dataset:{dcabvoip:id+':'+w}});
  }else{dcabCallInfo.micTried=true;dcabCallRender();}
}
// зовёт телефон CRM при каждой смене состояния звонка
window.sfHook=function(){
  if(!dcabCallOn||!dcabCallInfo)return;
  if(!sfCall&&!sfSession){
    if(!dcabCallInfo.ended){
      dcabCallInfo.ended=sfNote||'Звонок завершён';
      // сорвался не по нашей кнопке «Завершить» — экран держим дольше и оставляем запасной звонок
      dcabCallInfo.failed=!!sfNote&&!/отменён/.test(sfNote);
      dcabCallInfo.mic=/микрофон/i.test(sfNote||'');
      if(dcabCallMin&&!dcabCallInfo.failed){toast(dcabCallInfo.ended,sfNote?5000:2500);dcabCallClose();return;}   // свёрнут — плашку убираем, итог тостом
      if(dcabCallMin){dcabCallMin=false;const mini=$('dcabCallMini');if(mini)mini.remove();dcabLock();}
      dcabCallRender();
      clearTimeout(dcabCallCloseT);
      if(!dcabCallInfo.mic)dcabCallCloseT=setTimeout(dcabCallClose,dcabCallInfo.failed?(DCAB_CALL_FALLBACK?20000:8000):sfNote?4000:1300);   // с подсказкой про микрофон экран ждёт «Закрыть»
    }
    return;
  }
  dcabCallRender();
};

/* ---------- выбор статуса: лист с крупными кнопками ---------- */
let dcabSheet=null;              // {id, mode:'all'|'buyout'|'other', q}
function dcabSheetClose(){dcabSheet=null;const el=$('dcabSheet');if(el)el.remove();if(!dcabOv&&!dcabCallOn)dcabUnlock();}
function dcabSheetStatuses(){
  let list=extraStatusList('courier');
  if(dcabSheet.mode==='buyout'){const b=list.filter(s=>s.buyout);if(b.length)list=b;}
  else if(dcabSheet.mode==='other')list=list.filter(s=>!s.buyout);
  const q=String(dcabSheet.q||'').trim().toLowerCase();
  return q?list.filter(s=>String(s.name||'').toLowerCase().includes(q)):list;
}
const DCAB_PAY_RU={cash:'наличные',kaspi:'Kaspi Pay'};
function dcabSheetListHtml(o){
  const list=dcabSheetStatuses();
  return list.map(s=>{const cur=s.id===o.status_id;
    return `<button type="button" class="dc2-opt${cur?' cur':''}" data-dcabset="${s.id}" style="--c:${dcabColor(s)}"><i></i><span>${esc(s.name||'—')}</span>${s.buyout&&DCAB_PAY_RU[s.pay_kind]?`<small>${DCAB_PAY_RU[s.pay_kind]}</small>`:''}${cur?DC.check:''}</button>`;
  }).join('')||'<div class="dc2-empty">Такого статуса нет.</div>';
}
function dcabSheetOpen(id,mode){
  const o=dcabOrderOf(id);if(!o)return;
  const office=dcabIsOffice();
  if(dcabFinished()&&!office){toast(DCAB_ERR.finished,5000);return;}
  if(!o.can_edit){toast(office?DCAB_ERR.done_office:DCAB_ERR.done,5000);return;}
  dcabSheet={id,mode:mode||'all',q:''};
  let el=$('dcabSheet');if(el)el.remove();
  el=document.createElement('div');el.id='dcabSheet';el.className='dc2-sh';document.body.appendChild(el);
  dcabLock();
  // палец по затемнению вокруг листа ничего не прокручивает
  el.addEventListener('touchmove',e=>{if(e.target===el)e.preventDefault();},{passive:false});
  const many=dcabSheetStatuses().length>8;
  el.innerHTML=`<div class="dc2-shp" role="dialog" aria-label="Статус заказа">
    <div class="dc2-shh"><div class="dc2-grab"></div>
      <h3>${dcabSheet.mode==='buyout'?'Выкуп · заказ':'Статус заказа'} #${esc(o.code||'')}</h3>
      <p>${esc([o.client,dcabMoney(o.amount)].filter(Boolean).join(' · '))}${dcabSheet.mode==='buyout'?'<br>Выберите, как оплатил клиент.':''}</p>
      ${many?'<input type="search" class="dc2-shq" id="dcabShQ" placeholder="Найти статус" autocomplete="off">':''}
    </div>
    <div class="dc2-shl">${dcabSheetListHtml(o)}</div>
    <div class="dc2-shf">${office&&o.status_id?'<button type="button" class="rm" data-dcabset="">Снять статус</button>':''}<button type="button" data-dcsh="close">Отмена</button></div>
  </div>`;
  el.addEventListener('click',e=>{
    const t=e.target;
    if(t===el||t.closest('[data-dcsh="close"]')){dcabSheetClose();return;}
    const tq=t.closest('[data-dctmq]');if(tq){const i=el.querySelector('#dcabTm');if(i)i.value=tq.dataset.dctmq;
      el.querySelectorAll('[data-dctmq]').forEach(x=>x.classList.toggle('on',x===tq));return;}
    const tb=t.closest('[data-dctm]');
    if(tb&&dcabSheet&&dcabSheet.st){const i=el.querySelector('#dcabTm'),v=tb.dataset.dctm==='ok'?String(i&&i.value||'').slice(0,5):'';
      if(tb.dataset.dctm==='ok'&&!/^\d\d:\d\d$/.test(v)){toast('Выберите время');return;}
      dcabApplyStatus(id,dcabSheet.st,v||null);return;}
    const cb=t.closest('[data-dccash]');
    if(cb&&dcabSheet&&dcabSheet.st){
      const i=el.querySelector('#dcabCash'),oo=dcabOrderOf(id),raw=String(i&&i.value||'').replace(/[^0-9.,]/g,'').replace(',','.');
      const c=Math.round(parseFloat(raw));
      if(raw===''||isNaN(c)||c<0){toast('Впишите, сколько клиент отдал наличными');return;}
      if(oo&&c>(+oo.amount||0)){toast('Наличными не может быть больше суммы заказа');return;}
      dcabApplyStatus(id,dcabSheet.st,null,c);return;}
    const b=t.closest('[data-dcabset]');
    if(b){const v=b.dataset.dcabset||null,st=v&&dcabSt(v);
      if(st&&st.ask_split){dcabCashStep(el,id,v);return;}    // «ОПЛ нал/безнал» — сначала спросим, сколько наличными
      if(st&&st.ask_time){dcabTimeStep(el,id,v);return;}     // «ОЖИДАЕТ», «ПЕРЕЗВОНИТЬ» — сначала спросим время
      dcabApplyStatus(id,v);}
  });
  const q=$('dcabShQ');
  if(q)q.oninput=()=>{if(!dcabSheet)return;dcabSheet.q=q.value;const l=el.querySelector('.dc2-shl');const cur=dcabOrderOf(id);if(l&&cur)l.innerHTML=dcabSheetListHtml(cur);};
  // текущий статус — в поле зрения
  const cur=el.querySelector('.dc2-opt.cur');if(cur&&cur.scrollIntoView)cur.scrollIntoView({block:'center'});
}
/* ВРЕМЯ К СТАТУСУ (просьба владельца 05.12.2026): у статусов с отметкой «Спрашивать время» (extra_statuses.ask_time —
   «ОЖИДАЕТ», «ПЕРЕЗВОНИТЬ») после выбора лист спрашивает время: быстрые кнопки от текущего часа и своё время.
   «Без времени» ставит статус как раньше. Время видно на кнопке статуса у курьера и под статусом курьера в гридах офиса. */
function dcabTimeStep(el,id,v){
  const o=dcabOrderOf(id);if(!o||!dcabSheet)return;
  dcabSheet.st=v;
  const st=dcabSt(v)||{},now=new Date(typeof nowMs==='function'?nowMs():Date.now());
  const p=n=>String(n).padStart(2,'0');
  const at=min=>{const d=new Date(now.getTime()+min*60000);d.setMinutes(Math.ceil(d.getMinutes()/5)*5,0,0);return p(d.getHours())+':'+p(d.getMinutes());};
  const quick=[[30,'через 30 мин'],[60,'через час'],[120,'через 2 часа'],[180,'через 3 часа']].map(([m,l])=>[at(m),l]);
  const cur=o.status_id===v&&/^\d\d:\d\d$/.test(String(o.ctime||''))?o.ctime:quick[1][0];
  el.innerHTML=`<div class="dc2-shp" role="dialog" aria-label="Время">
    <div class="dc2-shh"><div class="dc2-grab"></div>
      <h3>«${esc(st.name||'статус')}» — на какое время?</h3>
      <p>${esc([o.client,'заказ #'+(o.code||'')].filter(Boolean).join(' · '))}</p></div>
    <div class="dc2-tm">
      <div class="dc2-tmq">${quick.map(([t,l])=>`<button type="button" data-dctmq="${t}" class="${t===cur?'on':''}"><b>${t}</b><span>${l}</span></button>`).join('')}</div>
      <label class="dc2-tmi"><span>Своё время</span><input type="time" id="dcabTm" value="${esc(cur)}" step="300"></label>
    </div>
    <div class="dc2-shf"><button type="button" class="go" data-dctm="ok">Сохранить</button><button type="button" data-dcsh="close">Отмена</button></div>
  </div>`;
  const i=el.querySelector('#dcabTm');
  if(i)i.oninput=()=>el.querySelectorAll('[data-dctmq]').forEach(x=>x.classList.toggle('on',x.dataset.dctmq===i.value));
}
/* НАЛИЧНЫЕ И KASPI PAY В ОДНОМ ЗАКАЗЕ (07.12.2026, вопрос владельца: «когда курьер ставит нал/безнал — он пишет,
   сколько нал и сколько безнал?»). Не писал: вся сумма такого заказа шла в «Без кассы». У статуса с отметкой
   «Спрашивать, сколько наличными» (extra_statuses.ask_split — «ОПЛ нал/безнал PAY») лист после выбора спрашивает
   наличную часть; остальное считается Kaspi Pay. Без суммы такой статус не ставится. */
function dcabCashStep(el,id,v){
  const o=dcabOrderOf(id);if(!o||!dcabSheet)return;
  dcabSheet.st=v;
  const st=dcabSt(v)||{},amt=+o.amount||0;
  const cur=o.status_id===v&&o.cash!=null?String(Math.round(+o.cash)):'';
  el.innerHTML=`<div class="dc2-shp" role="dialog" aria-label="Наличные и Kaspi Pay">
    <div class="dc2-shh"><div class="dc2-grab"></div>
      <h3>«${esc(st.name||'статус')}» — сколько наличными?</h3>
      <p>${esc([o.client,'заказ #'+(o.code||'')].filter(Boolean).join(' · '))} · сумма ${esc(dcabMoney(amt))}</p></div>
    <div class="dc2-tm">
      <label class="dc2-tmi"><span>Наличными, ₸</span><input type="text" inputmode="numeric" id="dcabCash" value="${esc(cur)}" placeholder="0" autocomplete="off"></label>
      <div class="dc2-cashrest" id="dcabCashRest"></div>
    </div>
    <div class="dc2-shf"><button type="button" class="go" data-dccash="ok">Сохранить</button><button type="button" data-dcsh="close">Отмена</button></div>
  </div>`;
  const i=el.querySelector('#dcabCash'),r=el.querySelector('#dcabCashRest');
  const paint=()=>{
    const raw=String(i.value||'').replace(/[^0-9.,]/g,'').replace(',','.'),c=Math.round(parseFloat(raw));
    if(raw===''||isNaN(c)){r.textContent='Остальное запишется как Kaspi Pay';r.classList.remove('bad');return;}
    if(c>amt){r.textContent='Больше суммы заказа ('+dcabMoney(amt)+')';r.classList.add('bad');return;}
    r.classList.remove('bad');r.textContent='Kaspi Pay: '+dcabMoney(amt-c);
  };
  i.oninput=paint;paint();
  setTimeout(()=>{try{i.focus();}catch(e){}},60);
}
// «нал 10 000 · Kaspi 22 000» — подпись у заказа со смешанной оплатой
function dcabSplitText(o){
  if(!o||o.cash==null||!o.split)return '';
  const c=Math.max(0,Math.min(+o.cash||0,+o.amount||0));
  return 'нал '+dcabMoney(c)+' · Kaspi '+dcabMoney((+o.amount||0)-c);
}
/* лист комментария курьера: поле и «Сохранить»; пустой текст стирает комментарий */
function dcabNoteOpen(id){
  const o=dcabOrderOf(id);if(!o)return;
  dcabSheet={id,mode:'note',q:''};
  let el=$('dcabSheet');if(el)el.remove();
  el=document.createElement('div');el.id='dcabSheet';el.className='dc2-sh';document.body.appendChild(el);
  dcabLock();
  el.addEventListener('touchmove',e=>{if(e.target===el)e.preventDefault();},{passive:false});
  el.innerHTML=`<div class="dc2-shp" role="dialog" aria-label="Комментарий">
    <div class="dc2-shh"><div class="dc2-grab"></div><h3>Комментарий · заказ #${esc(o.code||'')}</h3>
      <p>${esc(o.client||'')}${o.client?' · ':''}его увидит офис</p></div>
    <div class="dc2-tm"><textarea id="dcabNoteTx" class="dc2-ntx" maxlength="500" rows="4" placeholder="Например: просил привезти после 18:00, код домофона 45">${esc(o.note||'')}</textarea></div>
    <div class="dc2-shf"><button type="button" class="go" data-dcnote="ok">Сохранить</button>${o.note?'<button type="button" class="rm" data-dcnote="rm">Удалить комментарий</button>':''}<button type="button" data-dcsh="close">Отмена</button></div>
  </div>`;
  el.addEventListener('click',e=>{
    const t=e.target;
    if(t===el||t.closest('[data-dcsh="close"]')){dcabSheetClose();return;}
    const b=t.closest('[data-dcnote]');if(!b)return;
    const tx=el.querySelector('#dcabNoteTx');
    dcabNoteSave(id,b.dataset.dcnote==='rm'?'':String(tx&&tx.value||''));
  });
  const tx=el.querySelector('#dcabNoteTx');if(tx&&!o.note)setTimeout(()=>{try{tx.focus();}catch(e){}},60);
}
let dcabNoteBusy=false;
async function dcabNoteSave(id,text){
  if(dcabNoteBusy)return;
  const o=dcabOrderOf(id),val=String(text||'').replace(/\s+/g,' ').trim().slice(0,500);
  if(o&&String(o.note||'')===val){dcabSheetClose();return;}
  dcabNoteBusy=true;dcabSheetClose();
  const prev=o?o.note:null;
  if(o){o.note=val||null;dcabDraw(true);}
  let why='';
  try{const {data,error}=await sb.rpc('courier_cab_set_note',{p_id:id,p_note:val});
    if(error)why=dbErrText(error);else if(!data||!data.ok)why=DCAB_ERR[data&&data.error]||'Комментарий не сохранён';}
  catch(e){why=dbErrText(e);}
  dcabNoteBusy=false;
  if(why){if(o){o.note=prev;dcabDraw(true);}toast(why,6000);}
  else toast(val?'Комментарий сохранён':'Комментарий удалён');
}
const DCAB_ERR={done:'Заказ уже отмечен доставленным — изменить статус может только администратор или администратор логистики',done_office:'Статус «ОПЛ…» уже поставлен — изменить его может только администратор или администратор логистики',finished:'Вы закончили работу на сегодня — нажмите «Продолжить работу», чтобы менять статусы',not_yours:'Этот заказ назначен не вам',locked:'Заказ закрыт в прошлые дни — изменить его статус может только офис',
  bad_status:'Такого статуса курьера нет — обновите страницу',not_found:'Заказ не найден',not_yours:'Этот заказ назначен другому курьеру',auth:'Вход потерян — обновите страницу и войдите заново'};
// статус, после которого курьер заказ сам больше не меняет: выкуп или «зелёный» (то же правило в базе)
function dcabLockingStatus(id){const s=dcabSt(id);return !!(s&&(s.buyout||s.tone==='green'||s.opl_common));}
/* СТАТУС МЕНЯЕТСЯ НА ЭКРАНЕ СРАЗУ, сервер — следом. Карточка получает новый статус в памяти и
   перерисовывается в ту же секунду (с короткой подсветкой), запись в базу идёт после; не
   записалось — прежний статус возвращается, и причина названа. Итоги наверху (касса, выкуп,
   зарплата) приходят с сервера следующей загрузкой, через долю секунды. */
const DCAB_ST_MAX_MS=12000;
let dcabStBusy=false,dcabStBusyAt=0;
let dcabFlash={id:'',until:0};
async function dcabApplyStatus(id,v,ctm,cash){
  if(dcabStBusy&&Date.now()-dcabStBusyAt<DCAB_ST_MAX_MS+2000)return;
  const o=dcabOrderOf(id);
  ctm=v&&/^\d\d:\d\d$/.test(String(ctm||''))?ctm:null;
  cash=(v&&cash!=null&&!isNaN(+cash)&&+cash>=0)?Math.round(+cash):null;
  if(o&&(o.status_id||null)===(v||null)&&(o.ctime||null)===ctm&&(o.cash==null?null:Math.round(+o.cash))===cash){dcabSheetClose();return;}
  if(v&&!dcabIsOffice()&&dcabLockingStatus(v)){
    if(!confirm(`Поставить статус «${extraStatusName(v)}»?\n\nПосле этого изменить статус этого заказа сможет только администратор или администратор логистики.`))return;
  }
  dcabStBusy=true;dcabStBusyAt=Date.now();dcabSheetClose();
  const prev=o?{status_id:o.status_id,closed:o.closed,tone:o.tone,can_edit:o.can_edit,rate:o.rate,today:o.today,ctime:o.ctime,cash:o.cash,split:o.split}:null;
  if(o){
    const st=dcabSt(v);
    o.status_id=v||null;o.ctime=ctm;o.cash=cash;o.split=!!(st&&st.ask_split);o.closed=!!(st&&st.closed);o.tone=st?(st.tone||null):null;o.today=!!v;
    o.rate=v&&dcab&&dcab.rates&&dcab.rates[v]!=null?+dcab.rates[v]:null;
    if(!dcabIsOffice())o.can_edit=!(st&&(st.buyout||st.tone==='green'||st.opl_common));
    else o.can_edit=!(st&&st.opl_common)||(o.src==='orders'?courierStatusUnlockerOrders():courierStatusUnlockerCpa());
    dcabFlash={id,until:Date.now()+2600};
    dcabDraw(true);
  }
  let why='';
  const ctl=typeof AbortController==='function'?new AbortController():null;
  const tm=setTimeout(()=>{try{if(ctl)ctl.abort();}catch(e){}},DCAB_ST_MAX_MS);
  try{
    let q=sb.rpc('courier_cab_set_status',cash!=null?{p_id:id,p_status:v,p_time:ctm,p_cash:cash}:{p_id:id,p_status:v,p_time:ctm});
    if(ctl&&q&&typeof q.abortSignal==='function')q=q.abortSignal(ctl.signal);
    const {data,error}=await q;
    if(error)why=dbErrText(error);
    else if(!data||!data.ok)why=DCAB_ERR[data&&data.error]||'Статус не сохранён';
  }catch(e){why=/abort/i.test(String(e&&(e.name||e.message)||''))?'Нет связи — статус не сохранён, попробуйте ещё раз':dbErrText(e);}
  finally{clearTimeout(tm);}
  dcabStBusy=false;
  if(why){
    if(o&&prev){Object.assign(o,prev);dcabFlash={id:'',until:0};dcabDraw(true);}
    toast(why,6000);
  }else toast(v?'Статус сохранён':'Статус снят');
  await dcabLoad(true);
}
// Escape закрывает лист, затем экран
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;
  if(dcabSheet)dcabSheetClose();else if(dcabOv)dcabOvClose();
});

/* ОТЧЁТ КУРЬЕРА-ДОСТАВЩИКА — вкладка `myreport` у курьера и «Отчёт» в «Кабинете доставщика» у
   офиса (просьба владельца 03.12.2026: «за каждый день ЗП, потом за месяц сколько вышло, сколько
   заказов доставил, общее кол-во по дням… по дню, понедельно, чтобы он мог отслеживать»).

   Считает база (courier_report, db/110) по НЫНЕШНЕМУ статусу курьера у заказа и по рабочему дню,
   когда он поставлен (с 04:00 по Астане): закрыто, доставлено (выкуп), отказы, касса наличные и
   Kaspi Pay, зарплата. Заказ, статус которого потом изменили, переходит в день последней смены.
   Недели — с понедельника по воскресенье, складываются здесь из дней. */
let drep=null,drepErr='',drepBusy=false,drepMonth='',drepKey='';
const DREP_MONTHS=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
function drepMonthNow(){return localToday().slice(0,7);}
function drepShift(ym,d){const [y,m]=ym.split('-').map(Number);const x=new Date(Date.UTC(y,m-1+d,1));return x.getUTCFullYear()+'-'+String(x.getUTCMonth()+1).padStart(2,'0');}
function drepQueryKey(){return (drepMonth||drepMonthNow())+'|'+(dcabIsOffice()?(dcabF.courier||''):'me');}
async function drepLoad(force){
  if(drepBusy)return;
  const key=drepQueryKey();
  if(dcabIsOffice()&&!dcabF.courier){drep=null;drepKey=key;return;}
  if(!force&&drep&&drepKey===key)return;
  drepBusy=true;drepErr='';
  try{
    const {data,error}=await sb.rpc('courier_report',{p_month:(drepMonth||drepMonthNow())+'-01',p_courier_no:dcabIsOffice()?(+dcabF.courier||null):null});
    if(error)throw error;
    if(key!==drepQueryKey()){drepBusy=false;return drepLoad(true);}
    drep=data||null;drepKey=key;
  }catch(e){drepErr=dbErrText(e);drep=null;drepKey=key;}
  drepBusy=false;
  if(S.tab==='myreport'||(S.tab==='mydelivery'&&dcabSub==='report'))drepDraw();
}
function renderCourierReport(){
  const main=$('main');if(!main)return;
  if(!dcabCanOpen()){main.innerHTML='<div class="panel"><div class="empty">Отчёт открывается курьеру по заказам, у которого в карточке сотрудника есть номер курьера.</div></div>';return;}
  drepRender();
}
function drepRender(){
  if(!drepMonth)drepMonth=drepMonthNow();
  drepDraw();
  if(dcabIsOffice()&&dcabCouriers===null){dcabLoadCouriers().then(()=>{drepDraw();drepLoad();});return;}
  drepLoad();
}
function drepWeekStart(day){        // понедельник недели, в которую входит день
  const d=new Date(day+'T00:00:00Z');const wd=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-wd);return d.toISOString().slice(0,10);
}
function drepDraw(){
  const main=$('main');if(!main)return;
  if(!(S.tab==='myreport'||(S.tab==='mydelivery'&&dcabSub==='report')))return;
  const office=dcabIsOffice();
  const ym=drepMonth||drepMonthNow();
  const [yy,mm]=ym.split('-').map(Number);
  const days=(drep&&drep.days)||[];
  const tot=days.reduce((a,d)=>{['closed','delivered','refused','cash','kaspi','salary'].forEach(k=>a[k]+=(+d[k]||0));return a;},{closed:0,delivered:0,refused:0,cash:0,kaspi:0,salary:0});
  const pct=tot.closed?Math.round(tot.delivered*100/tot.closed):0;
  const who=drep&&!drep.error?[`№ ${drep.courier_no}`,drep.name,drep.city].filter(Boolean).join(' · '):'';
  const cSel=office?`<select id="dcabCourier" style="max-width:260px">${(dcabCouriers||[]).map(c=>
    `<option value="${c.no}" ${String(dcabF.courier)===String(c.no)?'selected':''}>№ ${c.no} · ${esc(c.name||'')}</option>`).join('')||'<option value="">курьеров с номером нет</option>'}</select>`:'';
  const nav=`<div class="dcab-rep-nav"><button class="btn ghost sm" id="drepPrev">‹</button><b>${DREP_MONTHS[mm-1]} ${yy}</b><button class="btn ghost sm" id="drepNext" ${ym>=drepMonthNow()?'disabled':''}>›</button></div>`;
  const head=moduleHead({
    title:office?'Кабинет доставщика':'Отчёт',
    sub:esc(who),
    actions:cSel+(office?dcabSubSwitch('report'):'')+nav,
    hero:{k:'Зарплата · '+DREP_MONTHS[mm-1],v:dcabMoney(tot.salary)},
    stats:[
      {v:String(tot.delivered),k:'доставлено'},
      {v:String(tot.refused),k:'отказов'},
      {v:pct+'<small>%</small>',k:`выкуп · ${tot.delivered} из ${tot.closed}`,title:'Доставлено от закрытых заказов за месяц'},
      {v:dcabMoney(tot.cash+tot.kaspi),k:'касса всего',title:`Наличные ${dcabMoney(tot.cash)} · Kaspi Pay ${dcabMoney(tot.kaspi)}`},
    ]});
  let body='';
  if(drepErr)body=`<div class="panel"><div class="empty" style="color:var(--rust)">Не удалось загрузить отчёт: ${esc(drepErr)}<br><br><button class="btn" id="drepRetry">Повторить</button></div></div>`;
  else if(office&&!dcabF.courier)body=`<div class="panel"><div class="empty">${dcabCouriers===null?'Загружаем курьеров…':'Нет курьеров с номером.'}</div></div>`;
  else if(!drep)body='<div class="panel"><div class="empty">Загружаем отчёт…</div></div>';
  else if(drep.error==='no_number')body='<div class="panel"><div class="empty">В вашей карточке сотрудника нет номера курьера.</div></div>';
  else if(drep.error)body='<div class="panel"><div class="empty">Нет доступа к отчёту.</div></div>';
  else{
    const row=(label,d,cls)=>`<tr class="${cls||''}"><td data-label="${label[0]}">${label[1]}</td>
      <td data-label="Закрыто заказов">${d.closed}</td><td data-label="Доставлено">${d.delivered}</td><td data-label="Отказов">${d.refused}</td>
      <td data-label="Наличные">${dcabMoney(d.cash)}</td><td data-label="Kaspi Pay">${dcabMoney(d.kaspi)}</td>
      <td data-label="Зарплата"><b>${dcabMoney(d.salary)}</b></td>${label[2]!=null?`<td data-label="Закончил работу">${label[2]}</td>`:''}</tr>`;
    const dayRows=days.slice().reverse().map(d=>row(['День',esc(fmtDate(d.day)),d.finished_at?esc(fmtDateTime(d.finished_at).slice(-5)):'—'],d,d.day===drep.today?'today':'')).join('');
    const weeks=new Map();
    days.forEach(d=>{const w=drepWeekStart(d.day);const a=weeks.get(w)||{closed:0,delivered:0,refused:0,cash:0,kaspi:0,salary:0};
      ['closed','delivered','refused','cash','kaspi','salary'].forEach(k=>a[k]+=(+d[k]||0));weeks.set(w,a);});
    const weekRows=[...weeks.entries()].sort((a,b)=>a[0]<b[0]?1:-1).map(([w,a])=>{
      const e=new Date(w+'T00:00:00Z');e.setUTCDate(e.getUTCDate()+6);
      return row(['Неделя',esc(fmtDate(w).slice(0,5)+' – '+fmtDate(e.toISOString().slice(0,10)).slice(0,5)),null],a);}).join('');
    const th=last=>`<thead><tr><th>${last?'День':'Неделя'}</th><th>Закрыто заказов</th><th>Доставлено</th><th>Отказов</th><th>Наличные</th><th>Kaspi Pay</th><th>Зарплата</th>${last?'<th>Закончил работу</th>':''}</tr></thead>`;
    body=days.length?`
      <div class="panel"><div class="panel-head"><h2>По дням</h2><span class="count">${days.length}</span></div>
        <div class="table-scroll"><table class="resp-table dcab-rep">${th(true)}<tbody>${dayRows}</tbody>
          <tfoot><tr class="ft-total"><td data-label="Итого">Итого за месяц</td><td data-label="Закрыто заказов">${tot.closed}</td><td data-label="Доставлено">${tot.delivered}</td><td data-label="Отказов">${tot.refused}</td><td data-label="Наличные">${dcabMoney(tot.cash)}</td><td data-label="Kaspi Pay">${dcabMoney(tot.kaspi)}</td><td data-label="Зарплата">${dcabMoney(tot.salary)}</td><td></td></tr></tfoot></table></div></div>
      <div class="panel" style="margin-top:14px"><div class="panel-head"><h2>По неделям</h2><span class="count">${weeks.size}</span></div>
        <div class="table-scroll"><table class="resp-table dcab-rep">${th(false)}<tbody>${weekRows}</tbody></table></div></div>
      <div class="hint" style="padding:10px 4px">День — рабочий, с 04:00. Заказ считается в том дне, когда ему поставили нынешний статус. Учёт ведётся с 03.12.2026.</div>`
      :`<div class="panel"><div class="empty">За ${DREP_MONTHS[mm-1]} ${yy} закрытых заказов нет.</div></div>`;
  }
  main.innerHTML=`<div class="dcab-head">${head}</div>`+body;
  main.querySelectorAll('[data-dcabsub]').forEach(b=>b.onclick=()=>{dcabSub=b.dataset.dcabsub;renderCourierCab();});
  if($('drepPrev'))$('drepPrev').onclick=()=>{drepMonth=drepShift(ym,-1);drep=null;drepDraw();drepLoad(true);};
  if($('drepNext'))$('drepNext').onclick=()=>{if(ym>=drepMonthNow())return;drepMonth=drepShift(ym,1);drep=null;drepDraw();drepLoad(true);};
  if($('drepRetry'))$('drepRetry').onclick=()=>drepLoad(true);
  if($('dcabCourier'))$('dcabCourier').onchange=e=>{dcabF.courier=e.target.value;drep=null;dcab=null;drepDraw();drepLoad(true);};
}

/* СЧЁТ KASPI PAY ИЗ КАБИНЕТА КУРЬЕРА (просьба владельца 08.12.2026): под кнопками «Позвонить / Маршрут» —
   «Выставить счёт Kaspi Pay». Нажатие открывает лист с выбором: на номер из заказа (сам номер курьеру НЕ
   показывается — его берёт сервер по заказу) либо на другой номер, который курьер впишет. Сумма счёта —
   сумма заказа. Выставляет и проверяет счёт Edge Function courier-kaspi; касса — по городу курьера
   (kaspi_cashier_for_city). Счета лежат в courier_kaspi_invoices (db/167), в кабинет их отдаёт
   courier_kaspi_state. После оплаты статус курьера сам НЕ меняется — его ставит курьер. */
const DCAB_KP_FN='courier-kaspi';
const DCAB_KP_WATCH_MIN=20;         // сколько минут сами спрашиваем Kaspi о свежем счёте
let dcabKp={map:{},busy:false,term:null};   // term — есть ли у курьера свой рабочий терминал Kaspi (courier_kaspi_has_term)
let dcabKpBusy='',dcabKpT=null,dcabKpI=0;
const dcabKpOf=id=>dcabKp.map[id]||null;
function dcabKpFresh(){const lim=DCAB_KP_WATCH_MIN*60000;return Object.values(dcabKp.map).filter(k=>k&&k.status==='pending'&&Date.now()-Date.parse(k.created_at||0)<lim);}
function dcabKpRepaint(){if(S.tab==='mydelivery'&&!_dcabDrag&&!(dcabSheet&&dcabSheet.mode!=='kaspi'))dcabDraw(true);}
function dcabKpPut(inv,quiet){
  if(!inv||!inv.order_id)return;
  const was=dcabKpOf(inv.order_id);
  dcabKp.map[inv.order_id]=inv;
  if(inv.status==='paid'&&(!was||was.status!=='paid')&&!quiet){
    const o=dcabOrderOf(inv.order_id);
    toast('✅ Счёт Kaspi на '+dcabMoney(inv.amount)+(o?' по заказу #'+(o.code||''):'')+' оплачен',7000);
    try{if(navigator.vibrate)navigator.vibrate([60,60,120]);}catch(e){}
  }
}
async function dcabKpLoad(){
  if(dcabKp.busy)return;
  const key=dcabQueryKey();
  dcabKp.busy=true;
  try{
    const cno=dcabIsOffice()?(+dcabF.courier||null):null;
    const [st,tm]=await Promise.all([sb.rpc('courier_kaspi_state',{p_courier_no:cno}),sb.rpc('courier_kaspi_has_term',{p_courier_no:cno})]);
    const {data,error}=st;
    if(error)throw error;
    if(key!==dcabQueryKey())return;
    const term=tm&&!tm.error?!!tm.data:false;
    if(term!==dcabKp.term){dcabKp.term=term;dcabKpRepaint();}
    const was=JSON.stringify(dcabKp.map),first=!Object.keys(dcabKp.map).length,map={};
    const old=dcabKp.map;dcabKp.map={};
    (Array.isArray(data)?data:[]).forEach(i=>{if(i&&i.order_id){dcabKp.map[i.order_id]=old[i.order_id]||null;dcabKpPut(i,first||!old[i.order_id]);map[i.order_id]=i;}});
    dcabKp.map=map;
    if(was!==JSON.stringify(map))dcabKpRepaint();
    if(dcabKpFresh().length)dcabKpWatch();
  }catch(e){console.warn('courier_kaspi_state',e);}
  finally{dcabKp.busy=false;}
}
// пока есть свежий неоплаченный счёт и кабинет на экране — раз в 8 секунд спрашиваем Kaspi сами
function dcabKpWatch(){
  if(dcabKpT)return;
  dcabKpT=setInterval(async()=>{
    const fresh=dcabKpFresh();
    if(!fresh.length||S.tab!=='mydelivery'){clearInterval(dcabKpT);dcabKpT=null;return;}
    if(document.hidden||dcabKpBusy)return;
    await dcabKpCheck(fresh[(dcabKpI++)%fresh.length].order_id,true);
  },8000);
}
function dcabKpRow(o){
  const k=dcabKpOf(o.id),busy=dcabKpBusy===o.id?' disabled':'';
  const paidSum=k?(+k.paid_sum||0):0,rest=Math.max(0,(+o.amount||0)-paidSum);
  const paidNote=paidSum>0&&k&&k.status!=='paid'?` · уже оплачено Kaspi ${dcabMoney(paidSum)}`:'';
  if(k&&k.status==='pending')
    return `<div class="dc2-kp wait"><span><b>Счёт Kaspi на ${dcabMoney(k.amount)}</b> выставлен${k.own_phone?' на другой номер':''} — ждёт оплаты${paidNote}</span><button type="button" data-dcabkp="check:${o.id}"${busy}>Проверить</button><button type="button" class="rm" data-dcabkp="cancel:${o.id}"${busy}>Отменить</button></div>`;
  if(k&&k.status==='paid'){
    /* (09.12.2026) оплачена ЧАСТЬ суммы: остаток курьер берёт наличными или выставляет ещё один счёт */
    const part=rest>0&&(+o.amount>0);
    const more=part&&!o.closed&&dcabKp.term===true;
    return `<div class="dc2-kp paid">${DC.check}<span><b>Счёт Kaspi на ${dcabMoney(k.amount)} оплачен</b>${k.paid_at?' · '+esc(fmtDateTime(k.paid_at)):''}${part?`<br>оплачено Kaspi ${dcabMoney(paidSum)} из ${dcabMoney(o.amount)} · осталось <b>${dcabMoney(rest)}</b> — наличными или ещё одним счётом`:''}</span>${more?`<button type="button" data-dcabkp="open:${o.id}"${busy}>Счёт на остаток</button>`:''}</div>`;
  }
  /* счёт отменён / отклонён / истёк — показываем всегда, даже у закрытого заказа (вопрос владельца 08.12.2026:
     «почему не показан статус оплаты „отменён"»); у открытого заказа рядом — выставить заново */
  const KD={cancelled:'отменён',rejected:'отклонён клиентом или Kaspi',expired:'истёк — не оплачен за сутки'};
  /* кнопка счёта — только когда у курьера в карточке сотрудника есть свой привязанный и включённый терминал
     (просьба владельца 08.12.2026: «не от привязки к городу, а от наличия терминала в карточке») */
  const again=(+o.amount>0)&&!o.closed&&dcabKp.term===true;
  if(k&&KD[k.status])
    return `<div class="dc2-kp off"><span><b>Счёт Kaspi на ${dcabMoney(k.amount)}</b> ${KD[k.status]}${k.created_at?' · '+esc(fmtDateTime(k.created_at)):''}${paidNote}</span>${again?`<button type="button" data-dcabkp="open:${o.id}"${busy}>Выставить заново</button>`:''}</div>`;
  if(!again)return '';
  return `<button type="button" class="dc2-btn wide dc2-kpb" data-dcabkp="open:${o.id}"><i class="dc2-kpi">K</i> Выставить счёт Kaspi Pay</button>`;
}
function dcabKpAct(btn){
  const [act,id]=String(btn.dataset.dcabkp||'').split(':');
  if(!id||btn.disabled)return;
  if(act==='open')dcabKpOpen(id);
  else if(act==='check')dcabKpCheck(id,false);
  else if(act==='cancel')dcabKpCancel(id);
}
function dcabKpPhoneOk(v){let d=String(v||'').replace(/\D/g,'');if(d.length===11&&(d[0]==='7'||d[0]==='8'))d=d.slice(1);return d.length===10&&d[0]==='7'?d:'';}
function dcabKpOpen(id){
  const o=dcabOrderOf(id);if(!o)return;
  const hasPh=dcabIsOffice()?!!phoneStored(o.phone):(!!o.has_phone||!!o.no_call);
  const k0=dcabKpOf(id),paid0=k0?(+k0.paid_sum||0):0;
  const total=Math.max(0,(+o.amount||0)-paid0);   // сколько ещё можно выставить
  dcabSheet={id,mode:'kaspi',q:'',own:!hasPh,part:false};
  let el=$('dcabSheet');if(el)el.remove();
  el=document.createElement('div');el.id='dcabSheet';el.className='dc2-sh';document.body.appendChild(el);
  dcabLock();
  el.addEventListener('touchmove',e=>{if(e.target===el)e.preventDefault();},{passive:false});
  const money=dcabMoney(total);
  el.innerHTML=`<div class="dc2-shp" role="dialog" aria-label="Счёт Kaspi Pay">
    <div class="dc2-shh"><div class="dc2-grab"></div><h3>Счёт Kaspi Pay · заказ #${esc(o.code||'')}</h3>
      <p>${esc(o.client||'')}${o.client?' · ':''}${paid0>0?`оплачено Kaspi ${dcabMoney(paid0)} из ${dcabMoney(o.amount)}, осталось <b>${money}</b>`:`сумма заказа <b>${money}</b>`}</p></div>
    <div class="dc2-tm">
      <div class="dc2-kpo">
        <button type="button" data-dckp="order"${hasPh?'':' disabled'}><b>На номер из заказа</b><span>${hasPh?'номер клиента не показывается':'в заказе номера нет'}</span></button>
        <button type="button" data-dckp="own"><b>На другой номер</b><span>впишите номер Kaspi клиента</span></button>
      </div>
      <div class="dc2-kpo">
        <button type="button" data-dckp="all"><b>Вся сумма</b><span>${money}</span></button>
        <button type="button" data-dckp="part"><b>Часть суммы</b><span>остальное — наличными</span></button>
      </div>
      <label class="dc2-kpin" id="dcabKpAmIn"><span>Сумма счёта Kaspi, ₸</span><input id="dcabKpAm" type="text" inputmode="numeric" autocomplete="off" placeholder="например ${Math.round(total/2)}"><small id="dcabKpCash"></small></label>
      <label class="dc2-kpin" id="dcabKpIn"><span>Номер, на который выставить счёт</span><input id="dcabKpPh" type="tel" inputmode="tel" autocomplete="off" placeholder="8 7XX XXX XX XX" maxlength="18"></label>
      <div class="dc2-kperr" id="dcabKpErr" hidden></div>
    </div>
    <div class="dc2-shf"><button type="button" class="go" data-dckp="send" id="dcabKpGo">Выставить счёт на ${money}</button><button type="button" data-dcsh="close">Отмена</button></div>
  </div>`;
  const paint=()=>{
    const own=!!(dcabSheet&&dcabSheet.own);
    el.querySelector('[data-dckp="order"]').classList.toggle('on',!own);
    el.querySelector('[data-dckp="own"]').classList.toggle('on',own);
    el.querySelector('#dcabKpIn').hidden=!own;
    const part=!!(dcabSheet&&dcabSheet.part);
    el.querySelector('[data-dckp="all"]').classList.toggle('on',!part);
    el.querySelector('[data-dckp="part"]').classList.toggle('on',part);
    el.querySelector('#dcabKpAmIn').hidden=!part;
    const am=part?amOf():total,go=el.querySelector('#dcabKpGo'),cs=el.querySelector('#dcabKpCash');
    if(go&&!dcabKpBusy)go.textContent=am>0?'Выставить счёт на '+dcabMoney(am):'Впишите сумму счёта';
    if(cs)cs.textContent=part&&am>0&&am<total?'Наличными возьмите '+dcabMoney(total-am):'';
  };
  const amOf=()=>{const v=Math.round(+String(el.querySelector('#dcabKpAm').value||'').replace(/[^\d]/g,''));return v>0?v:0;};
  el.querySelector('#dcabKpAm').addEventListener('input',()=>paint());
  const err=msg=>{const b=el.querySelector('#dcabKpErr');b.textContent=msg||'';b.hidden=!msg;};
  paint();
  el.addEventListener('click',async e=>{
    const t=e.target;
    if(t===el||t.closest('[data-dcsh="close"]')){if(dcabKpBusy!==id)dcabSheetClose();return;}
    const b=t.closest('[data-dckp]');if(!b||b.disabled||!dcabSheet)return;
    const k=b.dataset.dckp;
    if(k==='order'||k==='own'){dcabSheet.own=k==='own';err('');paint();if(dcabSheet.own)setTimeout(()=>{try{el.querySelector('#dcabKpPh').focus();}catch(x){}},60);return;}
    if(k==='all'||k==='part'){dcabSheet.part=k==='part';err('');paint();if(dcabSheet.part)setTimeout(()=>{try{el.querySelector('#dcabKpAm').focus();}catch(x){}},60);return;}
    if(k!=='send'||dcabKpBusy)return;
    let phone=null;
    let amount=null;
    if(dcabSheet.part){amount=amOf();
      if(!amount){err('Впишите сумму счёта');return;}
      if(amount>total){err('Сумма больше, чем осталось оплатить ('+dcabMoney(total)+')');return;}}
    if(dcabSheet.own){phone=dcabKpPhoneOk(el.querySelector('#dcabKpPh').value);if(!phone){err('Номер неверный: нужен казахстанский мобильный, например 8 701 123 45 67');return;}}
    dcabKpBusy=id;b.disabled=true;const label=b.textContent;b.textContent='Выставляем счёт…';err('');
    let r;
    const body={action:'bill',order_id:id};if(phone)body.phone=phone;if(amount)body.amount=amount;
    try{r=await callEdge(DCAB_KP_FN,body);}catch(x){r={error:String(x&&x.message||x)};}
    dcabKpBusy='';
    if(r&&r.ok&&r.invoice){
      dcabKpPut(r.invoice,true);dcabSheetClose();dcabKpRepaint();dcabKpWatch();
      const cashPart=total-(+r.invoice.amount||0);
      toast('Счёт на '+dcabMoney(r.invoice.amount)+' выставлен — клиент увидит его в приложении Kaspi'+(cashPart>0?'. Наличными возьмите '+dcabMoney(cashPart):''),7000);
      return;
    }
    if(r&&r.pending){dcabSheetClose();toast(r.error||'Счёт уже выставлен',6000);dcabKpLoad();return;}
    b.disabled=false;b.textContent=label;
    if(r&&r.need_phone&&dcabSheet){dcabSheet.own=true;paint();}
    err((r&&r.error)||'Счёт не выставлен — попробуйте ещё раз');
  });
}
async function dcabKpCheck(id,quiet){
  if(dcabKpBusy)return;
  dcabKpBusy=id;if(!quiet)dcabKpRepaint();
  let r;
  try{r=await callEdge(DCAB_KP_FN,{action:'check',order_id:id});}catch(e){r={error:String(e&&e.message||e)};}
  dcabKpBusy='';
  const was=dcabKpOf(id);
  if(r&&r.ok){
    if(r.invoice)dcabKpPut(r.invoice,false);
    else if(was&&was.status==='pending')delete dcabKp.map[id];
    const st=r.invoice&&r.invoice.status;
    if(!quiet&&st==='pending')toast('Счёт пока не оплачен');
    if(st&&st!=='pending'&&st!=='paid')toast('Счёт Kaspi закрыт без оплаты'+(st==='cancelled'?' (отменён)':st==='expired'?' (истёк)':' (клиент отклонил)'),6000);
    if(!quiet||!was||!r.invoice||was.status!==r.invoice.status)dcabKpRepaint();
  }else{
    if(!quiet){toast((r&&r.error)||'Не удалось проверить счёт',6000);dcabKpRepaint();}
  }
}
async function dcabKpCancel(id){
  const k=dcabKpOf(id);if(!k||dcabKpBusy)return;
  if(!confirm('Отменить счёт Kaspi на '+dcabMoney(k.amount)+'?'))return;
  dcabKpBusy=id;dcabKpRepaint();
  let r;
  try{r=await callEdge(DCAB_KP_FN,{action:'cancel',order_id:id});}catch(e){r={error:String(e&&e.message||e)};}
  dcabKpBusy='';
  if(r&&r.ok){
    if(r.invoice)dcabKpPut(r.invoice,false);else delete dcabKp.map[id];
    if(r.cancelled)toast('Счёт отменён');
    else if(r.invoice&&r.invoice.status!=='paid'&&r.invoice.status!=='pending')toast('Счёт уже закрыт');
  }else toast((r&&r.error)||'Счёт не отменён',7000);
  dcabKpRepaint();
}


/* БУДИЛЬНИК ПО ЗАКАЗУ (09.12.2026, просьба владельца: «заказу нужно перезвонить, а курьер по человеческому фактору
   не прозвонил; или клиент ждёт в определённое время, а курьер не успевает»). У статусов «ОЖИДАЕТ» и «ПЕРЕЗВОНИТЬ»
   (отметка «Спрашивать время») время теперь обязательно. Когда оно приходит:
   — курьеру: здесь, в кабинете, окно на весь экран со звуком и вибрацией (и push-уведомление с сервера, если они
     у него включены — задание courier-alarm раз в минуту, функция courier_alarm_tick);
   — через 10 минут, если статус и время те же, — администратору логистики заказа и городскому администратору
     (js/52-budilnik.js и push).
   Проверка в кабинете — раз в 20 секунд, по уже загруженным заказам; один раз на заказ и время (память — в браузере). */
let dcabAlarmT=null,dcabAlarmCur=null,dcabAlarmAudio=null;
function dcabAlarmSeenKey(o){return 'dcabAlarm:'+localToday()+':'+o.id+':'+o.ctime;}
function dcabAlarmDue(){
  if(!dcab||!dcabIsCourier())return null;
  const now=new Date(typeof nowMs==='function'?nowMs():Date.now());
  const nowMin=now.getHours()*60+now.getMinutes();
  for(const o of (dcab.orders||[])){
    const st=dcabSt(o.status_id);if(!st||!st.ask_time||!o.today)continue;
    const m=/^(\d\d):(\d\d)$/.exec(String(o.ctime||''));if(!m)continue;
    const due=(+m[1])*60+(+m[2]);
    if(due>nowMin||nowMin-due>180)continue;
    try{if(localStorage.getItem(dcabAlarmSeenKey(o)))continue;}catch(e){}
    return o;
  }
  return null;
}
function dcabAlarmStart(){
  if(dcabAlarmT)return;
  dcabAlarmT=setInterval(()=>{if(!dcabAlarmCur){const o=dcabAlarmDue();if(o)dcabAlarmShow(o);}},20000);
  setTimeout(()=>{if(!dcabAlarmCur){const o=dcabAlarmDue();if(o)dcabAlarmShow(o);}},3000);
  setInterval(()=>{if(!document.hidden)dcabNoticeCheck();},20000);
  setTimeout(dcabNoticeCheck,1500);
}
/* ОФИС ПОСТАВИЛ ЗАКАЗУ «ОЖИДАЕТ» — ОПОВЕЩЕНИЕ КУРЬЕРУ (09.12.2026, просьба владельца: «админ логистики с НД ставит
   в ожидает — в курьерском аккаунте пусть появляется оповещение»). Записи кладёт база (триггер courier_notice_on_status
   на смену статуса курьера, когда его ставит не сам курьер) и шлёт push. Здесь — окно на весь экран со звуком,
   раз в 20 секунд спрашиваем courier_notices_my(); «Понятно» отмечает прочитанным (courier_notices_seen). */
let dcabNoticeBusy=false,dcabNoticeOpen=false;
async function dcabNoticeCheck(){
  if(dcabNoticeBusy||dcabNoticeOpen||dcabAlarmCur||!dcab||!dcabIsCourier())return;
  dcabNoticeBusy=true;
  try{
    const {data,error}=await sb.rpc('courier_notices_my');
    if(!error&&Array.isArray(data)&&data.length)dcabNoticeShow(data);
  }catch(e){}
  finally{dcabNoticeBusy=false;}
}
function dcabNoticeShow(list){
  dcabNoticeOpen=true;
  let el=document.getElementById('dcabNotice');if(!el){el=document.createElement('div');el.id='dcabNotice';el.className='dc2-alarm';document.body.appendChild(el);}
  const one=list.length===1?list[0]:null;
  el.innerHTML=`<div class="dc2-alarm-in" role="alertdialog" aria-label="Оповещение">
    <div class="dc2-alarm-ico">🔔</div>
    <div class="dc2-alarm-t" style="font-size:21px">${one?esc(one.title):'Администратор изменил заказы: '+list.length}</div>
    <div class="dc2-alarm-s" style="text-align:left;max-height:46vh;overflow:auto">${list.map(n=>`${one?'':'<b>'+esc(n.title)+'</b><br>'}${esc(n.body||'')}`).join('<hr style="border:0;border-top:1px solid #E5E8EF;margin:8px 0">')}</div>
    <div class="dc2-alarm-b">
      ${one?'<button type="button" class="go" data-dnt="open">Открыть заказ</button>':''}
      <button type="button" data-dnt="ok"${one?'':' class="go"'}>Понятно</button>
    </div>
  </div>`;
  el.onclick=async e=>{
    const b=e.target.closest('[data-dnt]');if(!b)return;
    dcabAlarmSound(false);el.remove();dcabNoticeOpen=false;
    try{await sb.rpc('courier_notices_seen',{p_ids:list.map(n=>n.id)});}catch(x){}
    if(S.tab!=='mydelivery'){S.tab='mydelivery';if(typeof render==='function')render();}
    try{await dcabLoad(true);}catch(x){}
    if(b.dataset.dnt==='open'&&one&&typeof dcabOvOpen==='function')dcabOvOpen({kind:'order',id:one.order_id});
  };
  dcabAlarmSound(true);
  setTimeout(()=>{if(dcabNoticeOpen)dcabAlarmSound(false);},12000);
}
function dcabAlarmSound(on){
  try{
    if(!on){if(dcabAlarmAudio){clearInterval(dcabAlarmAudio.t);dcabAlarmAudio.ctx.close();dcabAlarmAudio=null;}return;}
    if(dcabAlarmAudio)return;
    const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;
    const ctx=new Ctx();let n=0;
    const beep=()=>{if(++n>40){dcabAlarmSound(false);return;}
      [0,0.25].forEach(d=>{const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=880;o.connect(g);g.connect(ctx.destination);
        g.gain.setValueAtTime(0.0001,ctx.currentTime+d);g.gain.exponentialRampToValueAtTime(0.4,ctx.currentTime+d+0.02);
        g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+d+0.18);o.start(ctx.currentTime+d);o.stop(ctx.currentTime+d+0.2);});
      try{navigator.vibrate&&navigator.vibrate([300,150,300]);}catch(e){}};
    beep();dcabAlarmAudio={ctx,t:setInterval(beep,1500)};
  }catch(e){}
}
function dcabAlarmClose(o){
  dcabAlarmSound(false);
  if(o){try{localStorage.setItem(dcabAlarmSeenKey(o),'1');}catch(e){}}
  const el=document.getElementById('dcabAlarm');if(el)el.remove();
  dcabAlarmCur=null;
}
function dcabAlarmShow(o){
  dcabAlarmCur=o;
  const st=dcabSt(o.status_id)||{};
  const what=/перезвон/i.test(st.name||'')?'Перезвоните клиенту':'Клиент ждёт';
  let el=document.getElementById('dcabAlarm');if(!el){el=document.createElement('div');el.id='dcabAlarm';el.className='dc2-alarm';document.body.appendChild(el);}
  el.innerHTML=`<div class="dc2-alarm-in" role="alertdialog" aria-label="Будильник">
    <div class="dc2-alarm-ico">⏰</div>
    <div class="dc2-alarm-t">${esc(o.ctime)} · ${esc(st.name||'')}</div>
    <div class="dc2-alarm-w">${esc(what)}</div>
    <div class="dc2-alarm-s">Заказ #${esc(o.code||'')}${o.client?' · '+esc(o.client):''}${o.address?'<br>'+esc(o.address):''}</div>
    <div class="dc2-alarm-b">
      <button type="button" class="go" data-dal="open">Открыть заказ</button>
      <button type="button" data-dal="move">Перенести время</button>
      <button type="button" data-dal="ok">Понятно</button>
    </div>
    <div class="dc2-alarm-h">Не успеваете — перенесите время, чтобы клиент не ждал. Через 10 минут без изменений будильник получит администратор.</div>
  </div>`;
  el.onclick=e=>{
    const b=e.target.closest('[data-dal]');if(!b)return;
    const a=b.dataset.dal;dcabAlarmClose(o);
    if(S.tab!=='mydelivery'){S.tab='mydelivery';if(typeof render==='function')render();}
    if(a==='open'&&typeof dcabOvOpen==='function')dcabOvOpen({kind:'order',id:o.id});
    if(a==='move'&&typeof dcabSheetOpen==='function')dcabSheetOpen(o.id);
  };
  dcabAlarmSound(true);
}
