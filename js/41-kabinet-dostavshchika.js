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
   список «№ · имя» сверху. */
let dcab=null,dcabErr='',dcabBusy=false,dcabKey='',dcabAt=0,dcabTimer=null;
let dcabF={view:'all',q:'',courier:null};
let dcabCouriers=null;
let dcabSub='orders';            // у офиса: 'orders' | 'report'
function dcabSubSwitch(cur){
  return `<div class="dcab-sub"><button class="btn ghost sm${cur==='orders'?' active':''}" data-dcabsub="orders">Заказы</button><button class="btn ghost sm${cur==='report'?' active':''}" data-dcabsub="report">Отчёт</button></div>`;
}
const DCAB_FRESH_MS=90000;

function dcabIsCourier(){return typeof isCourierBase==='function'&&isCourierBase()&&!!S.me&&S.me.courier_no!=null;}
function dcabIsOffice(){return typeof isStaff==='function'&&isStaff()&&(isAdmin()||canMod('ket_orders'));}
function dcabCanOpen(){return dcabIsCourier()||dcabIsOffice();}
const dcabMoney=n=>Math.round(+n||0).toLocaleString('ru-RU')+' ₸';

function dcabQueryKey(){return dcabIsOffice()?(dcabF.courier||''):'me';}

async function dcabLoad(force){
  if(dcabBusy)return;
  const key=dcabQueryKey();
  if(dcabIsOffice()&&!dcabF.courier){dcab=null;dcabKey=key;return;}
  if(!force&&dcab&&dcabKey===key&&Date.now()-dcabAt<DCAB_FRESH_MS)return;
  dcabBusy=true;dcabErr='';
  try{
    const {data,error}=await sb.rpc('courier_cab',{p_from:null,p_to:null,p_courier_no:dcabIsOffice()?(+dcabF.courier||null):null});
    if(error)throw error;
    if(key!==dcabQueryKey()){dcabBusy=false;return dcabLoad(true);}       // пока грузили, выбрали другого курьера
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
  // офис в «Кабинете доставщика» переключает «Заказы / Отчёт»; у курьера отчёт — отдельный пункт меню
  if(dcabIsOffice()&&dcabSub==='report'){drepRender();return;}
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
function dcabSorted(all){
  const saved=dcabOrderGet();if(!saved.length)return all;
  const idx=new Map(saved.map((id,i)=>[id,i]));
  return all.map((o,i)=>({o,i})).sort((a,b)=>(dcabBottom(a.o)-dcabBottom(b.o))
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
  const abort=()=>{stop();if(!_dcabDrag)return;const {card,ph}=_dcabDrag;_dcabDrag=null;if(ph)ph.remove();unstyle(card);};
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
    const {card,ph}=_dcabDrag;_dcabDrag=null;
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
function dcabRows(){
  const all=dcabSorted((dcab&&dcab.orders)||[]);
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

   Никаких надписей с номером на экране нет (просьба владельца). Чтобы и телефон вместо цифр
   показывал имя, номер станции сохраняют в контакты — файл assets/jyldam-klient.vcf, ссылка внизу
   списка. Звонить нужно С ТОГО МОБИЛЬНОГО, что стоит в карточке сотрудника: станция узнаёт
   курьера по номеру. Офису в этом же кабинете номера клиентов видны. */
const DCAB_DIAL_DEFAULT='+77719384630';
function dcabDial(){return (typeof window.cbDial==='string'&&window.cbDial)||DCAB_DIAL_DEFAULT;}
function dcabCallBtns(o){
  const b=(w,t)=>`<a class="btn sm dcab-call" href="tel:${dcabDial()}" data-dcabcall="${o.id}:${w}">📞 ${t}</a>`;
  return (o.has_phone?b(1,'Позвонить'):'<span class="dcab-addr none">телефон не указан</span>')+(o.has_phone2?b(2,'Доп. номер'):'');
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
// рабочий день курьер закрыл кнопкой «Закончил работу» (courier_shifts, db/109)
function dcabFinished(){return !!(dcab&&dcab.shift&&dcab.shift.finished_at);}
async function dcabFinish(finish){
  const sum=(dcab&&dcab.summary)||{};
  if(finish){
    if(!confirm(`Закончить работу на сегодня?\n\nКасса наличные: ${dcabMoney(sum.cash)}\nKaspi Pay: ${dcabMoney(sum.kaspi)}\nЗарплата: ${dcabMoney(sum.salary)}\nЗаказов в работе осталось: ${sum.open!=null?sum.open:'—'}\n\nПосле этого статусы заказов менять нельзя, пока не нажмёте «Продолжить работу».`))return;
  }
  let why='';
  try{
    const {data,error}=await sb.rpc('courier_cab_finish',{p_finish:!!finish,p_courier_no:dcabIsOffice()?(+dcabF.courier||null):null});
    if(error)why=dbErrText(error);else if(!data||!data.ok)why='Не получилось — попробуйте ещё раз';
  }catch(e){why=dbErrText(e);}
  toast(why||(finish?'Работа на сегодня закончена':'Смена снова открыта'),why?5000:2500);
  await dcabLoad(true);
}
function dcabCard(o){
  const s=(S.extraStatuses||[]).find(x=>x.id===o.status_id);
  const place=[o.city,o.district,o.address].filter(x=>x&&String(x).trim()).join(', ');
  // дату доставки пишем, только когда она не сегодняшняя; у большинства заказов её нет вовсе
  const when=[o.day&&o.day!==(dcab&&dcab.today)?fmtDate(o.day):'',o.time||''].filter(Boolean).join(' ');
  // цвет карточки — по отметке статуса «Цвет в кабинете» (extra_statuses.tone): зелёный — сделано, красный — отказ / нет товара
  const tone=o.tone==='green'||o.tone==='red'?' tone-'+o.tone:'';
  const fin=dcabFinished()&&!dcabIsOffice();
  return `<div class="dcab-card${o.status_id?' has-st':''}${s&&s.buyout?' is-buy':''}${tone}" data-dcabid="${o.id}">
    <div class="dcab-top">
      <span class="dcab-code">#${esc(o.code||'')}${typeof copyBtn==='function'?copyBtn(o.code):''}</span>
      ${when?`<span class="dcab-when">${esc(when)}</span>`:''}
      <span class="dcab-sum">${dcabMoney(o.amount)}</span>
      <span class="dcab-grip" title="Потяните, чтобы переставить">⠿</span>
    </div>
    <div class="dcab-client">${esc(o.client||'Без имени')}</div>
    <div class="dcab-phones">${dcabIsOffice()?(dcabPhone(o.phone)+(o.phone2?dcabPhone(o.phone2):'')):dcabCallBtns(o)}</div>
    ${place?`<a class="dcab-addr" role="button" tabindex="0" data-gis="${esc(place)}">📍 ${esc(place)}</a>`:'<div class="dcab-addr none">адрес не указан</div>'}
    ${o.goods?`<div class="dcab-goods"><b>Состав:</b> ${esc(o.goods)}</div>`:''}
    ${o.comment?`<div class="dcab-comment">💬 ${esc(o.comment)}</div>`:''}
    <div class="dcab-stline">
      <select class="dcab-st" data-dcabst="${o.id}" ${o.can_edit&&!fin?'':'disabled'} style="${s?extraStatusStyle(s):''}">${dcabStatusOptions(o.status_id)}</select>
      ${o.status_id&&o.today&&o.rate!=null?`<span class="dcab-rate">ЗП: ${dcabMoney(o.rate)}</span>`:''}
    </div>
    ${o.can_edit?'':'<div class="dcab-lock">Статус поставлен — изменить его может только офис</div>'}
  </div>`;
}

function dcabDraw(force){
  const main=$('main');if(!main||S.tab!=='mydelivery')return;
  if(_dcabDrag)return;                                 // карточку несут пальцем — список не трогаем
  if(dcabIsOffice()&&dcabSub==='report')return;        // у офиса открыт «Отчёт» — список заказов не рисуем поверх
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
    // «Закончил работу» — над статистикой: курьер закрывает свой рабочий день, итоги запоминаются
    actions:cSel+(office?dcabSubSwitch('orders'):'')+((dcab&&!dcab.error&&!dcabFinished()&&!office)?'<button class="btn dcab-finish" id="dcabFinish">✅ Закончил работу</button>':''),
    hero:{k:'Заказов',v:String(sum.total)},
    stats:[
      {v:pct+'<small>%</small>',k:`выкуп · ${sum.buyout} из ${sum.total}`,title:'Заказы, которым сегодня поставлен статус с отметкой «Считать выкупом», от всех заказов в списке'},
      {v:dcabMoney(sum.cash),k:'касса наличные',title:'По статусам, поставленным сегодня'},
      {v:dcabMoney(sum.kaspi),k:'Kaspi Pay',title:'По статусам, поставленным сегодня'},
      {v:dcabMoney(sum.salary),k:'зарплата',title:'Сумма ставок за статусы, поставленные сегодня'},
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
    if(sum.no_rate)notes.push(`Закрытых сегодня заказов, для статуса которых не задана ставка: ${sum.no_rate} — в зарплату они не вошли.`);
    const sh=dcab.shift,ft=(sh&&sh.totals)||{};
    const finBar=sh&&sh.finished_at?`<div class="dcab-done">
        <div><b>✅ Работа закончена в ${esc(fmtDateTime(sh.finished_at).slice(-5))}</b>
          <span>наличные ${dcabMoney(ft.cash)} · Kaspi Pay ${dcabMoney(ft.kaspi)} · зарплата ${dcabMoney(ft.salary)}</span></div>
        <button class="btn ghost sm" id="dcabReopen">${office?'Открыть смену':'Продолжить работу'}</button></div>`:'';
    body=`<div id="dcabBody">
      ${finBar}
      ${notes.length?`<div class="dcab-note">${notes.map(esc).join('<br>')}</div>`:''}
      <div class="dcab-filters">
        ${chip('all','Все',all.length)}${chip('new','Без статуса',nNew)}${chip('buyout','Выкуп',nBuy)}${chip('other','Другие статусы',all.length-nNew-nBuy)}
        <input type="search" id="dcabQ" placeholder="${office?'ID, имя, телефон, адрес':'ID, имя или адрес'}" value="${esc(dcabF.q)}">
      </div>
      ${rows.length?`<div class="dcab-list">${rows.map(dcabCard).join('')}</div>`
        :`<div class="panel"><div class="empty">${all.length?'По этому отбору заказов нет.':'Заказов в работе нет. Заказ появляется здесь, когда ему в «CPA трафике» вписан ваш номер курьера.'}</div></div>`}
      ${!office&&rows.length?`<a class="dcab-vcf" href="assets/jyldam-klient.vcf">📇 Сохранить контакт «Клиент Jyldam» — тогда при звонке вместо номера будет имя</a>`:''}
    </div>`;
  }
  const keepY=window.scrollY;
  main.innerHTML=`<div class="dcab-head">${head}</div>`+body;
  if(force)window.scrollTo(0,keepY);
  main.querySelectorAll('[data-dcabv]').forEach(b=>b.onclick=()=>{dcabF.view=b.dataset.dcabv;dcabDraw(true);});
  if($('dcabRetry'))$('dcabRetry').onclick=()=>dcabLoad(true);
  main.querySelectorAll('[data-dcabsub]').forEach(b=>b.onclick=()=>{dcabSub=b.dataset.dcabsub;renderCourierCab();});
  if($('dcabFinish'))$('dcabFinish').onclick=()=>dcabFinish(true);
  if($('dcabReopen'))$('dcabReopen').onclick=()=>dcabFinish(false);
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
  dcabBindDrag(document.querySelector('#dcabBody .dcab-list'));
  // адрес открывает приложение 2ГИС — той же функцией, что у заборщика (open2gis в js/02)
  document.querySelectorAll('#dcabBody [data-gis]').forEach(a=>a.onclick=e=>{e.preventDefault();e.stopPropagation();open2gis(a.dataset.gis);});
}
const DCAB_ERR={done:'Заказ уже отмечен доставленным — изменить статус может только офис',finished:'Вы закончили работу на сегодня — нажмите «Продолжить работу», чтобы менять статусы',not_yours:'Этот заказ назначен другому курьеру',locked:'Статус прошлых дней меняет только офис',
  bad_status:'Такого статуса курьера нет — обновите страницу',not_found:'Заказ не найден',auth:'Вход потерян — обновите страницу и войдите заново'};
// статус, после которого курьер заказ сам больше не меняет: выкуп или «зелёный» (то же правило в базе)
function dcabLockingStatus(id){const s=(S.extraStatuses||[]).find(x=>x.id===id);return !!(s&&(s.buyout||s.tone==='green'));}
async function dcabSetStatus(sel){
  const id=sel.dataset.dcabst,v=sel.value||null;
  if(v&&!dcabIsOffice()&&dcabLockingStatus(v)){
    const o=((dcab&&dcab.orders)||[]).find(x=>x.id===id);
    if(!confirm(`Поставить статус «${extraStatusName(v)}»?\n\nПосле этого изменить статус этого заказа сможет только офис.`)){sel.value=(o&&o.status_id)||'';return;}
  }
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
