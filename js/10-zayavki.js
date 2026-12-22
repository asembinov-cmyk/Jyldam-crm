
/* ================= МОДУЛЬ: ЗАЯВКИ НА ЗАБОР ================= */
// локальная сегодняшняя дата YYYY-MM-DD (с учётом часового пояса, без сдвига в UTC)
// «Сегодня» — по времени СЕРВЕРА, а не по часам компьютера: сбитая дата на ноутбуке
// делала очередь «Заполнения» пустой, а статистику нулевой (см. syncServerTime).
function localToday(){const d=new Date(typeof nowMs==='function'?nowMs():Date.now());
  const off=d.getTimezoneOffset();return new Date(d.getTime()-off*60000).toISOString().slice(0,10);}
// дата N дней назад в том же виде (localDaysAgo(1) — вчера). Считается от ВРЕМЕНИ
// СЕРВЕРА, как и localToday: иначе сбитые часы ноутбука снова дали бы чужой день.
function localDaysAgo(n){
  const d=new Date((typeof nowMs==='function'?nowMs():Date.now())-(n||0)*86400000);
  const off=d.getTimezoneOffset();
  return new Date(d.getTime()-off*60000).toISOString().slice(0,10);
}
/* МЕСТНАЯ дата отметки времени (YYYY-MM-DD). Нужна там, где дату СРАВНИВАЮТ с тем,
   что человек видит на экране: `created_at` хранится по Гринвичу, а Казахстан +5,
   поэтому срез строки `created_at.slice(0,10)` у всего, что заведено до 05:00,
   показывает ВЧЕРАШНИЙ день. Ровно на этом поймали фильтр «Создан» в гриде заказов
   (24.10.2026): выставили 23.10–23.10, а в списке подтягивались заказы 24-го.

   Строку вида «2026-10-23» (дата забора, доставки) отдаём как есть: `new Date` разберёт
   её как полночь по Гринвичу, и в поясах западнее нуля она уехала бы на день назад. */
function localDay(ts){
  if(!ts)return '';
  const str=String(ts);
  if(!/[T ]\d\d:/.test(str))return str.slice(0,10);
  const d=new Date(str);
  if(isNaN(d))return str.slice(0,10);
  const p=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
}
// дата по умолчанию для новой заявки на забор: после 18:00 предлагаем уже завтрашний день
/* РАЗМЕР ПАКЕТА, который курьер завозит партнёру (просьба владельца 28.10.2026:
   «при создании заявки добавь, чтобы менеджер заявок могла указывать, какой пакет нужно
   занести S M L партнёру»). Лежит в самой ЗАЯВКЕ (`pickups.pack_size`, db/54), а не в
   заказе: пакеты везут В МАГАЗИН под будущие отправления, к конкретному заказу это
   отношения не имеет. Пусто — завозить не надо. */
const PACK_SIZES=['S','M','L'];
/* Размеров может быть НЕСКОЛЬКО (просьба владельца 25.11.2026): в pickups.pack_size они
   лежат одной строкой «S, M» — колонка текстовая, новой не нужно, а таблица, карточка
   курьера и журнал ассистента печатают её как есть. Порядок всегда S, M, L. */
function packSizeList(v){const t=String(v||'').toUpperCase();return PACK_SIZES.filter(s=>new RegExp('(^|[^A-Z])'+s+'([^A-Z]|$)').test(t));}

function defaultPickupDate(){
  const d=new Date();
  if(d.getHours()>=18)d.setDate(d.getDate()+1);
  const off=d.getTimezoneOffset();
  return new Date(d.getTime()-off*60000).toISOString().slice(0,10);
}
// Заявка Барахолки создаётся на сегодня в любой час. «После 18:00 — завтра»
// остаётся только у обычных заявок.
function pickupFormDate(){
  if(pf.bar||pickupBarOnly())return localToday();
  return defaultPickupDate();
}
let pf={q:'',city:'',courier:'',sales:'',processor:'',status:'',dateFrom:localToday(),dateTo:localToday(),qr:false,bar:false};
let pickupsPage=1; // текущая страница пагинации заявок
let pickupSort={col:'',dir:1}; // клик по «Заказов»: первый раз по возрастанию, повторный переворачивает
let pickupsPerPage=50; // заявок на страницу
// мобильный режим: вместо пагинации — «Показать ещё»
const isMobileView=()=>window.matchMedia('(max-width:760px)').matches;
const MOBILE_STEP=20; // сколько подгружать за раз на мобиле
let pickupsMobileLimit=MOBILE_STEP; // сколько заявок показано на мобиле
let ordersMobileLimit=MOBILE_STEP;  // сколько заказов показано на мобиле

function visiblePickups(){
  if(isCourier()){
    const ids=myPickupCourierIds();
    const today=localToday(); // локальная дата (как у остальных фильтров), а не UTC — иначе вечером/ночью могло разъезжаться
    return S.pickups.filter(p=>ids.includes(p.courier_id) && (p.pickup_date||'').slice(0,10)===today);
  }
  return S.pickups;
}
// Заказы внутри карточек, чей счётчик стоит над фильтром. Считаем те же строки,
// что и «Карточки забора», и раскладываем по городу карточки.
function pickupCityOrders(rows){
  let alma=0,asta=0,other=0;
  (rows||[]).forEach(p=>{
    const nm=(typeof cityName==='function'?cityName(p.city_id):'').toLowerCase();
    const n=+p.orders||0;
    if(/алмат/.test(nm))alma+=n;
    else if(/астан|нур-?султан|нур\s*султан/.test(nm))asta+=n;
    else other+=n;
  });
  return {alma,asta,other};
}
function pickupOrdersLabel(rows){
  const c=pickupCityOrders(rows);
  const fmt=n=>String(n).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0');
  let s=`заказов: Алматы ${fmt(c.alma)} · Астана ${fmt(c.asta)}`;
  if(c.other)s+=` · другие ${fmt(c.other)}`;
  return s;
}
/* Сотрудник Барахолки (есть раздел заказов Барахолки и нет общих «Заказов»):
   «Заявки на забор» для него — это вкладка Барахолки, чужие заявки не показываем. */
function pickupBarOnly(){
  if(isAdmin()||typeof canMod!=='function')return false;
  if(canMod('baraholka')&&canMod('pickups')&&!canMod('orders'))return true;
  // Оператор с галочкой Барахолки: обычные заказы у него есть, а заявки на забор — только Барахолки.
  return typeof worksBaraholka==='function'&&worksBaraholka()&&canMod('pickups')&&typeof roleGrants==='function'&&!roleGrants('pickups');
}
/* Заявку Барахолки создаёт её руководитель или сотрудник с галочкой Барахолки —
   в курьеры забора попадают только такие сотрудники и заборщик Мейрбек
   (+7 747 893 71 43). У остальных в списке весь справочник заборщиков. */
const BAR_PICKUP_PHONE='7478937143';
function barPickupAllowCourier(c){
  if(!c)return false;
  if(phoneStored(c.phone)===BAR_PICKUP_PHONE)return true;
  if(!c.account_id)return false;
  const p=(S.profiles||[]).find(x=>x.id===c.account_id);
  return !!(p&&p.works_baraholka);
}
function isBarManagerAccount(){return typeof worksBaraholka==='function'&&worksBaraholka();}
/* Сотрудник с галочкой Барахолки, которого назначили курьером этой заявки,
   фотографирует её заказы так же, как заборщик. */
function barManagerOwnPickup(p){
  return !!(p&&isBarManagerAccount()&&p.courier_id&&myPickupCourierIds().includes(p.courier_id));
}
function pickupCourierChoices(cid,keepId){
  const all=S.couriers||[];
  const list=pickupBarOnly()
    ?all.filter(c=>barPickupAllowCourier(c)||(keepId&&c.id===keepId))
    :all.filter(x=>!cid||x.city_id===cid||(keepId&&x.id===keepId));
  return list.slice().sort((a,b)=>(a.fio||'').localeCompare(b.fio||''));
}
let barCrewPromise=null;
function ensureBarPickupCrew(){
  if(!pickupBarOnly())return Promise.resolve();
  if(barCrewPromise)return barCrewPromise;
  barCrewPromise=(async()=>{
    try{
      if(!S.profiles||!S.profiles.length)S.profiles=await dbList('profiles',{order:'full_name'});
      if(!S.roles||!S.roles.length)S.roles=await dbList('roles',{order:'created_at',asc:true});
    }catch(e){return;}
    const managers=(S.profiles||[]).filter(p=>p&&p.works_baraholka);
    for(const m of managers){
      if((S.couriers||[]).some(c=>c.account_id===m.id))continue;
      const u=await dbInsert('couriers',{fio:m.full_name||'Барахолка',phone:m.phone||'',account_id:m.id});
      if(u)S.couriers.push(u);
    }
  })();
  return barCrewPromise;
}
function fillPickupCourierSelect(keepId){
  const sel=$('m_courier');if(!sel)return;
  const cid=$('m_city')?$('m_city').value:'';
  const keep=keepId||sel.value||'';
  sel.innerHTML='<option value="">— выберите курьера —</option>'+pickupCourierChoices(cid,keep).map(x=>`<option value="${x.id}" ${x.id===keep?'selected':''}>${esc(x.fio)}</option>`).join('');
}
function renderPickups(){
  if(pickupBarOnly())pf.bar=true;
  if(pickupBarOnly()&&!barCrewPromise){
    ensureBarPickupCrew().then(()=>{
      if($('pickupTable')||$('pkViewBar'))renderPickups();
    }).catch(()=>{});
  }
  if((!S.pickups||!S.pickups.length)&&S._heavyLoading&&!S._heavyLoaded){
    $('main').innerHTML='<div class="page-head"><div><h1>Заявки на забор</h1></div></div><div class="loading" style="padding:60px">Загружаем заявки…</div>';
    return;
  }
  pickupsPage=1; // при полной перерисовке начинаем с первой страницы
  const list=filteredPickups();
  const totalOrders=list.reduce((s,p)=>s+(+p.orders||0),0);
  const today=localToday();
  // «Собрано»: статус заявки содержит забран/собран/готов
  const collectedCount=list.filter(p=>isCollectedStatus(p.status_id)).length;
  const head=isCourier()?'Мои заборы':'Заявки на забор';
  $('main').innerHTML=`
    ${moduleHead({title:head,
      sub:pf.bar?'Заявки на забор от партнёров Барахолки':'Карточки забора посылок из магазинов-партнёров',
      // «Заявки Барахолки» — над названием, как переключатель разделов в заказах.
      // Курьеру чужие партнёры не показываем: у него и так только свои заборы на сегодня.
      lead:isCourier()?'':(pickupBarOnly()
        ?`<div class="orders-views"><button type="button" id="pkViewBar" class="on">Заявки Барахолки</button></div>`
        :`<div class="orders-views"><button type="button" id="pkViewAll" class="${pf.bar?'':'on'}">Заявки</button><button type="button" id="pkViewBar" class="${pf.bar?'on':''}">Заявки Барахолки</button></div>`),
      actions:`${(typeof Notification!=='undefined'&&Notification.permission==='default')?'<button class="btn ghost" id="pkNotifyEnable">🔔 Включить уведомления</button>':''}${(can('pickups','create')&&!isCourier())?`<button class="btn primary" id="newPickup">＋ Создать карточку забора</button>`:''}`,
      // Главное число — заказы: заявка это обещание «у меня N заказов», и объём работы
      // считается в них, а не в карточках.
      hero:{k:'Собрано заказов',v:totalOrders,id:'pkHeroOrders'},
      stats:[
        {v:`${collectedCount}<small> / ${list.length}</small>`,k:'заявок собрано',id:'pkCollected'},
        {v:list.filter(p=>p.pickup_date===today).length,k:'сегодня',id:'pkTodayStat'},
        isCourier()?null:{v:list.filter(p=>p.partner_id).length,k:'по QR',id:'pkQrStat',click:true,
          active:!!pf.qr,title:'Показать только заявки, пришедшие от партнёров'},
      ],
      foot:'<div class="mhero-foot"><div class="mhero-statuses" id="pkStatusBar"></div></div>'})}
    <div class="panel">
      <div class="panel-head pk-head"><h2>${pf.bar?'Заявки Барахолки':'Карточки забора'}</h2><span class="count" id="pickupsCount">${list.length}</span><span class="count pk-orders" id="pickupsOrders">${esc(pickupOrdersLabel(list))}</span></div>
      <div class="filters" id="pfFilters">
        <input class="search" id="pfq" placeholder="Поиск: наименование, адрес, номер…" value="${esc(pf.q)}">
        ${isStaff()?`<select id="pfcity"><option value="">Все города</option>${S.cities.filter(c=>/алмат|астан|нур-?султан/i.test(c.name||'')).map(c=>`<option value="${c.id}" ${pf.city===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select>`:''}
        ${isStaff()?`<select id="pfcourier"><option value="">Все курьеры</option>${pickupCourierChoices('').map(c=>`<option value="${c.id}" ${pf.courier===c.id?'selected':''}>${esc(c.fio)}</option>`).join('')}</select>`:''}
        <select id="pfstatus"><option value="">Все статусы</option>${isStaff()?`<option value="-nocourier" ${pf.status==='-nocourier'?'selected':''}>— курьер не назначен —</option>`:''}${S.statuses.map(s=>`<option value="${s.id}" ${pf.status===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select>
        ${isStaff()?`<span class="pf-dates"><label class="date-field"><span>Дата с</span><input type="date" id="pfdatefrom" value="${esc(pf.dateFrom)}"></label>
        <label class="date-field"><span>Дата по</span><input type="date" id="pfdateto" value="${esc(pf.dateTo)}"></label></span>
        <span class="pf-btns"><button class="btn sm ghost${(pf.dateFrom===today&&pf.dateTo===today)?' active':''}" id="pftoday" style="align-self:flex-end">Сегодня</button>
        <button class="btn sm ghost${(pf.dateFrom===localDaysAgo(-1)&&pf.dateTo===localDaysAgo(-1))?' active':''}" id="pftomorrow" style="align-self:flex-end">Завтра</button>
        <button class="btn ghost sm" id="pfdateclear" style="align-self:flex-end">Все даты</button></span>`:''}
      </div>
      <div id="pickupTable"></div>
    </div>`;
  if($('newPickup'))$('newPickup').onclick=()=>pickupModal();
  if($('pkViewAll'))$('pkViewAll').onclick=()=>{if(!pf.bar)return;pf.bar=false;pickupsPage=1;renderPickups();};
  if($('pkViewBar'))$('pkViewBar').onclick=()=>{if(pf.bar)return;pf.bar=true;pickupsPage=1;renderPickups();};
  if($('pkQrStat'))$('pkQrStat').onclick=()=>{pf.qr=!pf.qr;pickupsPage=1;renderPickups();};
  if($('pkRoute'))$('pkRoute').onclick=buildCourierRoute;
  if($('pkNotifyEnable'))$('pkNotifyEnable').onclick=async()=>{
    try{
      const perm=await Notification.requestPermission();
      if(perm==='granted'){toast('Уведомления включены — теперь будут приходить даже когда вкладка свёрнута');renderPickups();}
      else toast('Уведомления не разрешены в браузере');
    }catch(e){toast('Не удалось запросить разрешение');}
  };
  $('pfq').oninput=e=>{pf.q=e.target.value;drawPickupsReset();};
  if($('pfcity'))$('pfcity').onchange=e=>{pf.city=e.target.value;drawPickupsReset();};
  if($('pfcourier'))$('pfcourier').onchange=e=>{pf.courier=e.target.value;drawPickupsReset();};
  $('pfstatus').onchange=e=>{pf.status=e.target.value;drawPickupsReset();};
  if($('pfdatefrom'))$('pfdatefrom').onchange=e=>{pf.dateFrom=e.target.value;renderPickups();};
  if($('pfdateto'))$('pfdateto').onchange=e=>{pf.dateTo=e.target.value;renderPickups();};
  if($('pftoday'))$('pftoday').onclick=()=>{const t=localToday();pf.dateFrom=t;pf.dateTo=t;renderPickups();};
  /* «Завтра» — заявки на следующий день: их готовят с вечера (25.11.2026) */
  if($('pftomorrow'))$('pftomorrow').onclick=()=>{const t=localDaysAgo(-1);pf.dateFrom=t;pf.dateTo=t;pickupsPage=1;renderPickups();};
  if($('pfdateclear'))$('pfdateclear').onclick=()=>{pf.dateFrom='';pf.dateTo='';renderPickups();};
  drawPickups();
}
let _courierRouteOrder=null; // порядок id заявок по маршруту (ближайшая первая) или null, если не построен
let _courierRouteDist={}; // id заявки → расстояние в км от курьера (для показа на карточке)
// расстояние между двумя точками по прямой (формула гаверсинусов), в километрах
function haversineKm(lat1,lon1,lat2,lon2){
  const R=6371,toRad=x=>x*Math.PI/180;
  const dLat=toRad(lat2-lat1),dLon=toRad(lon2-lon1);
  const a=Math.sin(dLat/2)**2+Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}
// определяем координаты адреса через бесплатный геокодер OpenStreetMap (без ключей/оплаты) —
// используется только когда координат ещё нет и они запрашиваются заранее в базе
async function geocodeAddress(address,cityNm){
  const q=encodeURIComponent(`${address}, ${cityNm||''}, Казахстан`);
  const res=await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${q}`);
  const data=await res.json();
  if(data&&data[0])return {lat:parseFloat(data[0].lat),lng:parseFloat(data[0].lon)};
  return null;
}
async function buildCourierRoute(){
  const btn=$('pkRoute');
  if(!navigator.geolocation){toast('Геолокация не поддерживается этим браузером');return;}
  if(btn){btn.disabled=true;btn.textContent='📍 Определяем ваше местоположение…';}
  navigator.geolocation.getCurrentPosition(async pos=>{
    const myLat=pos.coords.latitude,myLng=pos.coords.longitude;
    const list=filteredPickups(); // текущий видимый список (уже без учёта старого маршрута)
    if(btn)btn.textContent='📍 Определяем адреса…';
    // на каждый адрес без координат — геокодируем по одному (уважаем лимит бесплатного сервиса)
    for(const p of list){
      if(p.lat!=null&&p.lng!=null)continue;
      if(!p.address){continue;}
      try{
        const coords=await geocodeAddress(p.address,cityName(p.city_id));
        if(coords){
          p.lat=coords.lat;p.lng=coords.lng;
          dbUpdate('pickups',p.id,{lat:coords.lat,lng:coords.lng}); // сохраняем в фоне, не ждём — в следующий раз геокодировать не придётся
        }
        await new Promise(r=>setTimeout(r,1100)); // не чаще 1 запроса в секунду — таковы правила бесплатного сервиса
      }catch(e){console.error('geocode',p.address,e);}
    }
    const withCoords=list.filter(p=>p.lat!=null&&p.lng!=null);
    const noCoords=list.filter(p=>p.lat==null||p.lng==null);
    withCoords.forEach(p=>{_courierRouteDist[p.id]=haversineKm(myLat,myLng,p.lat,p.lng);});
    withCoords.sort((a,b)=>_courierRouteDist[a.id]-_courierRouteDist[b.id]);
    _courierRouteOrder=[...withCoords.map(p=>p.id),...noCoords.map(p=>p.id)];
    if(btn){btn.disabled=false;btn.textContent='🧭 Построить маршрут';}
    if(noCoords.length)toast(`Маршрут построен · не удалось определить адрес у ${noCoords.length} заявок — они внизу списка`);
    else toast('Маршрут построен — заявки отсортированы по расстоянию от вас');
    renderPickups();
  },err=>{
    if(btn){btn.disabled=false;btn.textContent='🧭 Построить маршрут';}
    toast('Не удалось определить местоположение: '+(err&&err.message||'разрешите доступ к геолокации'));
  },{enableHighAccuracy:true,timeout:15000});
}
/* Партнёр Барахолки: карточка с is_baraholka, либо то же название на заявке.
   Набор названий собираем один раз на проход фильтра, а не на каждую строку. */
function pickupBarNameSet(){
  const set=new Set();
  (S.partners||[]).forEach(pt=>{if(pt&&pt.is_baraholka)set.add(pickupDayKey(pt.name));});
  return set;
}
function pickupIsBaraholka(p,names){
  if(!p)return false;
  if(p.partner_id){
    const pt=(S.partners||[]).find(x=>x.id===p.partner_id);
    if(pt&&pt.is_baraholka)return true;
  }
  const key=pickupDayKey(p.name);
  return !!key&&(names||pickupBarNameSet()).has(key);
}
function filteredPickups(opts){
  if(pickupBarOnly())pf.bar=true;
  const skipStatus=!!(opts&&opts.skipStatus);
  const q=pf.q.toLowerCase().trim();
  const barNames=(pf.bar||!isCourier())?pickupBarNameSet():null;
  const rows=visiblePickups().filter(p=>{
    if(pf.city&&p.city_id!==pf.city)return false;
    if(pf.courier&&p.courier_id!==pf.courier)return false;
    // «— курьер не назначен —» стоит в ТОМ ЖЕ списке, что статусы (просьба владельца
    // 30.10.2026: «добавь статус не назначенный курьер где все статусы»). Это не статус
    // из справочника, а условие по заявке, поэтому значение заведомо не может совпасть
    // с id статуса. Пустую строку сюда поставить нельзя — её не отличить от «все статусы»
    // (та же причина, что у «— курьер не назначен —» в «Сортировке», раздел 6).
    // Строка статусов в шапке считает БЕЗ этого фильтра: иначе выбранный статус
    // обнулил бы все остальные числа, и переключиться было бы не на что.
    if(!skipStatus){
      if(pf.status==='-nocourier'){ if(p.courier_id)return false; }
      else if(pf.status&&p.status_id!==pf.status)return false;
    }
    if(pf.qr&&!p.partner_id)return false;
    // «Заявки Барахолки»: партнёр с отметкой is_baraholka. У заявки менеджера и робота
    // partner_id пуст (он значит «пришла по QR»), поэтому сверяем и название — тем же
    // ключом, что и правило «одна заявка на партнёра в день».
    if(pf.bar&&!pickupIsBaraholka(p,barNames))return false;
    // Вкладка «Заявки» — без заборов Барахолки, у них своя вкладка (просьба владельца 09.12.2026).
    // Курьеру в «Моих заборах» видны все его заявки, Барахолки тоже.
    if(!pf.bar&&!isCourier()&&pickupIsBaraholka(p,barNames))return false;
    const pd=(p.pickup_date||'').slice(0,10);
    if(pf.dateFrom&&(!pd||pd<pf.dateFrom))return false;
    if(pf.dateTo&&(!pd||pd>pf.dateTo))return false;
    if(q){const hay=[p.name,phoneDisplay(p.phone),cityName(p.city_id),districtName(p.district_id),courierName(p.courier_id),p.address].join(' ').toLowerCase();if(!hay.includes(q))return false;}
    return true;
  });
  // ── ПОРЯДОК У КУРЬЕРА: СНАЧАЛА СТАТУС, ВНУТРИ СТАТУСА — СВОЙ ПОРЯДОК ──────────
  // Просьба владельца (19.10.2026): «отмена в самом низу, потом забрал посылки, потом
  // новая, а в самом верху в пути». Это РАЗБИВКА ПО ГРУППАМ, и она главнее ручного
  // порядка: иначе отменённая заявка, один раз перетащенная наверх, осталась бы там
  // навсегда — а просили ровно обратного, чтобы она уходила вниз сама.
  //
  // СЛЕДСТВИЕ, О КОТОРОМ ВЛАДЕЛЬЦУ СКАЗАНО: перетащить карточку из одной группы в
  // другую не получится — при следующей отрисовке она вернётся в свою. Внутри группы
  // ручной порядок работает полностью.
  if(isCourier()){
    const ord=(ccOrder()&&ccOrder().length)?ccOrder():null;
    // Внутри группы: сначала свой порядок, если он есть; иначе маршрут по близости;
    // иначе — как пришло (сортировка устойчивая, поэтому ноль сохраняет исходный ряд).
    const pos=p=>{
      if(ord){const i=ord.indexOf(p.id);return i===-1?1e6:i;}        // новые — в конец группы
      if(_courierRouteOrder){const i=_courierRouteOrder.indexOf(p.id);return i===-1?1e6:i;}
      return 0;
    };
    return rows.sort((a,b)=>{
      const ra=pickupStatusRank(a.status_id),rb=pickupStatusRank(b.status_id);
      if(ra!==rb)return ra-rb;
      return pos(a)-pos(b);
    });
  }
  return rows.sort((a,b)=>{
    if(pickupSort.col==='orders'){
      const d=(+a.orders||0)-(+b.orders||0);
      if(d)return pickupSort.dir*d;
    }
    // заявки от партнёра (пришли через кабинет) — всегда первыми, чтобы не пропустить и успеть назначить курьера
    const pa=a.partner_id?1:0,pb=b.partner_id?1:0;
    if(pa!==pb)return pb-pa;
    return (b.created_at||b.pickup_date||'').localeCompare(a.created_at||a.pickup_date||'');
  });
}
// Сколько заявок в каждом статусе забора. Считаем тот же срез, что и список
// (город, курьер, даты, поиск), но без фильтра по статусу: строка в шапке должна
// показывать расклад, а не схлопываться в один пункт, когда его уже выбрали.
function pickupStatusItems(rows){
  const counts={};
  let none=0;
  (rows||[]).forEach(p=>{
    if(p.status_id&&statusObj(p.status_id))counts[p.status_id]=(counts[p.status_id]||0)+1;
    else none++;
  });
  const items=(S.statuses||[]).map((s,i)=>({
    id:s.id,name:s.name||'—',
    color:/^#[0-9a-fA-F]{3,8}$/.test(s.color||'')?s.color:'#ffffff',
    n:counts[s.id]||0,rank:pickupStatusRank(s.id),i
  }));
  items.sort((a,b)=>a.rank-b.rank||a.i-b.i);
  if(none)items.push({id:'',name:'Без статуса',color:'#ffffff',n:none,plain:true});
  return items;
}
function pickupStatusBarHtml(items){
  return items.map(it=>{
    const inner=`<i style="background:${it.color}"></i><b>${it.n}</b><span>${esc(it.name)}</span>`;
    if(it.plain)return `<span class="mhero-st">${inner}</span>`;
    const on=pf.status===it.id?' on':'';
    return `<button type="button" class="mhero-st${on}" data-pkstat="${esc(it.id)}" title="Показать заявки со статусом «${esc(it.name)}»">${inner}</button>`;
  }).join('');
}
/* ЗАБОРЫ И СРЕДНЕЕ ЗАКАЗОВ НА ЗАБОР ПО АЛМАТЫ И АСТАНЕ (просьба владельца 09.12.2026) —
   в синей плашке после статусов. Считается по тому же списку, что таблица (все фильтры,
   включая статус); заказы — плановое/собранное число в заявке (`orders`). */
function pickupCityAvgHtml(rows){
  const c={alma:{n:0,o:0},asta:{n:0,o:0}};
  (rows||[]).forEach(p=>{
    const nm=(typeof cityName==='function'?cityName(p.city_id):'').toLowerCase();
    const k=/алмат/.test(nm)?'alma':(/астан|нур-?султан|нур\s*султан/.test(nm)?'asta':'');
    if(!k)return;c[k].n++;c[k].o+=(+p.orders||0);
  });
  const chip=(nm,x)=>{const avg=x.n?Math.round(x.o/x.n*10)/10:0;
    return `<span class="mhero-st mhero-city" title="${esc(nm)}: заборов ${x.n}, заказов ${x.o}"><b>${x.n}</b><span>${esc(nm)} · заборов · в среднем ${String(avg).replace('.',',')} заказов на забор</span></span>`;};
  // Заборы у частных лиц (карточки «Физ лицо Алматы/Астана») — по городу заявки (09.12.2026).
  const fz={alma:0,asta:0};
  (rows||[]).forEach(p=>{
    if(typeof isFizlicoName!=='function'||!isFizlicoName(p.name))return;
    const nm=((typeof cityName==='function'?cityName(p.city_id):'')+' '+(p.name||'')).toLowerCase();
    if(/алмат/.test(nm))fz.alma++;else if(/астан|нур-?султан/.test(nm))fz.asta++;
  });
  const fchip=(nm,n)=>`<span class="mhero-st mhero-city" title="Заборов у частных лиц (Физ лицо ${esc(nm)})"><b>${n}</b><span>Физ лицо · ${esc(nm)}</span></span>`;
  return `<span class="mhero-sep"></span>${chip('Алматы',c.alma)}${chip('Астана',c.asta)}<span class="mhero-sep"></span>${fchip('Алматы',fz.alma)}${fchip('Астана',fz.asta)}`;
}
function paintPickupHead(){
  const rows=filteredPickups();
  const set=(id,html)=>{const n=$(id);const b=n&&n.querySelector('b');if(b)b.innerHTML=html;};
  const today=localToday();
  const hv=$('pkHeroOrders');if(hv)hv.textContent=String(rows.reduce((s,p)=>s+(+p.orders||0),0));
  set('pkCollected',`${rows.filter(p=>isCollectedStatus(p.status_id)).length}<small> / ${rows.length}</small>`);
  set('pkTodayStat',String(rows.filter(p=>(p.pickup_date||'').slice(0,10)===today).length));
  const qr=$('pkQrStat');
  if(qr){const b=qr.querySelector('b');if(b)b.textContent=String(rows.filter(p=>p.partner_id).length);qr.classList.toggle('mhs-on',!!pf.qr);}
  const box=$('pkStatusBar');
  if(!box)return;
  box.innerHTML=pickupStatusBarHtml(pickupStatusItems(filteredPickups({skipStatus:true})))+pickupCityAvgHtml(rows);
  box.querySelectorAll('[data-pkstat]').forEach(btn=>btn.onclick=()=>{
    const id=btn.dataset.pkstat;
    pf.status=pf.status===id?'':id;
    pickupsPage=1;
    renderPickups();
  });
}
function drawPickups(){
  paintPickupHead();
  const el=$('pickupTable');const allRows=filteredPickups();
  // счётчик карточек и заказы в них — по тому же отфильтрованному списку
  {const cnt=$('pickupsCount');if(cnt)cnt.textContent=allRows.length;}
  {const ord=$('pickupsOrders');if(ord)ord.textContent=pickupOrdersLabel(allRows);}
  removePickupsPager();
  if(!allRows.length){el.innerHTML=`<div class="empty"><div class="big">${pf.bar?'Заявок Барахолки нет':'Пока нет карточек'}</div>${pf.bar?'За выбранные даты нет заявок на забор от партнёров с отметкой «Барахолка».':(isStaff()?'Нажмите «Создать карточку забора».':'Вам пока не назначены заборы.')}</div>`;return;}
  if(isCourier()){drawCourierPickupCards(el,allRows);return;}
  const staff=isStaff();
  const mobile=isMobileView();
  // ── ПАГИНАЦИЯ: десктоп — постранично; мобила — «Показать ещё» ──
  let rows,startIdx,totalPages;
  if(mobile){
    if(pickupsMobileLimit>allRows.length)pickupsMobileLimit=Math.max(MOBILE_STEP,allRows.length);
    rows=allRows.slice(0,pickupsMobileLimit);
    startIdx=0;totalPages=1;
  }else{
    totalPages=Math.max(1,Math.ceil(allRows.length/pickupsPerPage));
    if(pickupsPage>totalPages)pickupsPage=totalPages;
    if(pickupsPage<1)pickupsPage=1;
    startIdx=(pickupsPage-1)*pickupsPerPage;
    rows=allRows.slice(startIdx,startIdx+pickupsPerPage);
  }
  const ordersMark=pickupSort.col==='orders'?(pickupSort.dir===1?' ▲':' ▼'):'';
  el.innerHTML=`<div class="table-scroll"><table class="resp-table resp-collapse"><thead><tr>
    <th>Дата</th><th>Город</th><th>Наименование</th><th>Адрес</th><th>Номер</th><th>Район</th>
    ${staff?'<th>Курьер</th>':''}<th class="fin-th fin-sortable" data-psort="orders" title="Сортировать по количеству заказов">Заказов${ordersMark}</th><th>Статус</th><th></th></tr></thead>
    <tbody>${rows.map(p=>`<tr data-prow="${p.id}" style="cursor:pointer" class="${p.partner_id?'pickup-row-qr':''}" title="${p.partner_id?'Пришла от партнёра через кабинет (QR)':''}">
      <td data-label="Дата">${esc(fmtDate(p.pickup_date))}${p.created_at?`<small class="cell-time">создана ${esc(fmtDateTime(p.created_at))}</small>`:''}</td>
      <td data-label="Город">${cityPill(p.city_id)}</td>
      <td data-label="Наименование"><strong>${esc(p.name)}</strong>${(p.pack_size||p.auto_created||p.ai_created||p.client_created||p.shop_created)?`<small class="cell-time">${[p.pack_size?('📦 пакет '+esc(p.pack_size)):'',p.auto_created?'создана автоматом':'',p.ai_created?'🤖 создана ассистентом WhatsApp':'',p.client_created?'📱 вызов курьера клиентом':'',p.shop_created?'🏪 из кабинета магазина':''].filter(Boolean).join(' · ')}</small>`:''}</td>
      <td data-label="Адрес">${esc(p.address)||'—'}</td>
      <td data-label="Номер">${phoneLink(p.phone)}</td>
      <td data-label="Район">${esc(districtName(p.district_id))}</td>
      ${staff?`<td data-label="Курьер">${p.courier_id?`<span class="pill moss">${esc(courierName(p.courier_id))}</span>`:'<span style="color:var(--muted)">не назначен</span>'}</td>`:''}
      <td data-label="Заказов">${(can('pickups','edit')||isCourierBase())?`<input type="number" min="0" class="qty-edit" data-pqty="${p.id}" value="${p.orders?esc(p.orders):''}" placeholder="—">`:`<span class="qty">${esc(p.orders||0)}</span>`}</td>
      <td data-label="Статус"><select class="status-pick" data-pstatus="${p.id}" style="border-color:${(statusObj(p.status_id)||{}).color||'var(--line)'}">
        <option value="">— нет —</option>${S.statuses.map(s=>`<option value="${s.id}" ${p.status_id===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select>
        <div class="status-time">${p.status_at?('изм.: '+fmtDateTime(p.status_at)):''} ${(p.status_history&&p.status_history.length)?`· <button class="link-btn" data-phist="${p.id}">история</button>`:''}</div></td>
      <td data-label="" class="cell-actions"><div class="row-actions">
        ${(can('orders','create')||barManagerOwnPickup(p))?`<button class="btn sm primary" data-pgen="${p.id}">${can('orders','create')?'Заказы':'Заказы и фото'}${ordersCountForPickup(p.id)?` (${ordersCountForPickup(p.id)}/${p.orders||0})`:''}</button>`:''}
        ${can('pickups','edit')?`<button class="btn sm ghost" data-pedit="${p.id}">Изменить</button>`:`<button class="btn sm ghost" data-pview="${p.id}">Открыть</button>`}
        ${can('pickups','delete')?`<button class="btn sm danger" data-pdel="${p.id}">Удалить</button>`:''}
      </div></td></tr>`).join('')}</tbody></table></div>`;
  el.querySelectorAll('[data-psort]').forEach(th=>th.onclick=e=>{
    e.stopPropagation();
    const col=th.dataset.psort;
    if(pickupSort.col===col)pickupSort.dir=pickupSort.dir===1?-1:1;
    else{pickupSort.col=col;pickupSort.dir=1;}
    drawPickupsReset();
  });
  el.querySelectorAll('[data-pedit]').forEach(b=>b.onclick=()=>pickupModal(b.dataset.pedit));
  el.querySelectorAll('[data-pview]').forEach(b=>b.onclick=()=>pickupModal(b.dataset.pview,true));
  // мобила: тап по строке (не по кнопке/полю) сворачивает/разворачивает карточку
  el.querySelectorAll('[data-prow]').forEach(tr=>tr.onclick=e=>{
    if(!isMobileView())return;
    if(e.target.closest('button,select,input,a,.row-actions'))return;
    tr.classList.toggle('open');
  });
  // двойной клик по строке открывает заявку (как «Изменить», либо просмотр)
  el.querySelectorAll('[data-prow]').forEach(tr=>tr.ondblclick=e=>{
    if(e.target.closest('button,select,input,a'))return;
    pickupModal(tr.dataset.prow,!can('pickups','edit'));
  });
  el.querySelectorAll('[data-pdel]').forEach(b=>b.onclick=()=>delPickup(b.dataset.pdel));
  el.querySelectorAll('[data-pgen]').forEach(b=>b.onclick=()=>{
    const p=S.pickups.find(x=>x.id===b.dataset.pgen);if(!p)return;
    pickupOrdersModal(p.id);
  });
  el.querySelectorAll('[data-phist]').forEach(b=>b.onclick=()=>showPickupHistory(b.dataset.phist));
  el.querySelectorAll('[data-pstatus]').forEach(sel=>sel.onchange=()=>setPickupStatus(sel.dataset.pstatus,sel.value,sel));
  el.querySelectorAll('[data-pqty]').forEach(inp=>{
    const commit=async()=>{const p=S.pickups.find(x=>x.id===inp.dataset.pqty);if(!p)return;
      const v=Math.max(0,parseInt(inp.value||'0',10)||0);if(p.orders===v)return;
      await dbUpdate('pickups',p.id,{orders:v});p.orders=v;toast('Кол-во обновлено');};
    inp.onblur=commit;inp.onkeydown=e=>{if(e.key==='Enter')inp.blur();};
  });
  if(mobile){
    // кнопка «Показать ещё» под списком (не плавающая)
    if(rows.length<allRows.length){
      const more=document.createElement('button');
      more.className='btn ghost show-more';
      more.textContent=`Показать ещё (${allRows.length-rows.length})`;
      more.onclick=()=>{pickupsMobileLimit+=MOBILE_STEP;drawPickups();};
      el.appendChild(more);
    }
    el.insertAdjacentHTML('beforeend',`<div class="list-count">Показано ${rows.length} из ${allRows.length}</div>`);
  }else{
    renderPickupsPager(allRows.length,totalPages,startIdx,rows.length);
  }
}
// сброс пагинации заявок на первую страницу (при смене фильтров)
function drawPickupsReset(){pickupsPage=1;pickupsMobileLimit=MOBILE_STEP;drawPickups();}
// плавающая панель пагинации заявок
function removePickupsPager(){const ex=$('pickupsPager');if(ex)ex.remove();const m=$('main');if(m&&!$('ordersPager')&&!$('inboundPager')&&!$('whProdPager'))m.classList.remove('has-pager');}
function renderPickupsPager(total,totalPages,startIdx,shownCount){
  removePickupsPager();
  if(!total)return;
  // Если всё уместилось на одной странице, панель не нужна: листать нечего, а выбор
  // «сколько на странице» на коротком списке ничего не меняет. Зато панель висит
  // поверх содержимого: она прикреплена к низу экрана, и на списке из пяти строк
  // закрывала их целиком — это и было видно на складе.
  if(totalPages<=1)return;
  const from=startIdx+1, to=startIdx+shownCount;
  const bar=document.createElement('div');
  bar.id='pickupsPager';bar.className='orders-pager';
  {const m=$('main');if(m)m.classList.add('has-pager');}
  bar.innerHTML=`
    <button class="op-btn" id="ppRefreshBtn" title="Подтянуть свежие данные">🔄</button>
    <div class="op-info">Показаны <b>${from}–${to}</b> из <b>${total}</b></div>
    <div class="op-perpage">
      <span>На странице:</span>
      <div class="op-pp-wrap">
        <button class="op-btn op-pp-btn" id="ppPerPageBtn">${pickupsPerPage} ▾</button>
        <div class="op-pp-menu" id="ppPerPageMenu" style="display:none">
          ${ORDERS_PAGE_SIZES.map(s=>`<button class="op-pp-item ${s===pickupsPerPage?'active':''}" data-ppp="${s}">${s}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="op-nav">
      <button class="op-btn" data-ppage="first" ${pickupsPage<=1?'disabled':''} title="В начало">«</button>
      <button class="op-btn" data-ppage="prev" ${pickupsPage<=1?'disabled':''}>‹ Назад</button>
      <span class="op-page">Стр. ${pickupsPage} / ${totalPages}</span>
      <button class="op-btn" data-ppage="next" ${pickupsPage>=totalPages?'disabled':''}>Вперёд ›</button>
      <button class="op-btn" data-ppage="last" ${pickupsPage>=totalPages?'disabled':''} title="В конец">»</button>
    </div>`;
  document.body.appendChild(bar);
  const ppRefreshBtn=bar.querySelector('#ppRefreshBtn');
  if(ppRefreshBtn)ppRefreshBtn.onclick=async()=>{
    ppRefreshBtn.disabled=true;ppRefreshBtn.textContent='…';
    // Заявки доносит Realtime, а кнопка сверяется с базой: дельта плюс сверка окна.
    // refreshForTab заявок больше не грузит, и без этого вызова кнопка только
    // показывала бы «Обновлено», ничего не загрузив.
    try{await rtManualRefresh();await refreshForTab(S.tab);drawPickups();toast('Обновлено');}
    finally{if(ppRefreshBtn){ppRefreshBtn.disabled=false;ppRefreshBtn.textContent='🔄';}}
  };
  const ppBtn=bar.querySelector('#ppPerPageBtn'), ppMenu=bar.querySelector('#ppPerPageMenu');
  if(ppBtn)ppBtn.onclick=e=>{e.stopPropagation();ppMenu.style.display=ppMenu.style.display==='none'?'flex':'none';};
  bar.querySelectorAll('[data-ppp]').forEach(b=>b.onclick=()=>{
    pickupsPerPage=parseInt(b.dataset.ppp,10)||50;pickupsPage=1;drawPickups();
    const t=$('pickupTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
  });
  document.addEventListener('click',function closePPP(ev){
    if(ppMenu&&!ppMenu.contains(ev.target)&&ev.target!==ppBtn){ppMenu.style.display='none';}
  },{once:true});
  bar.querySelectorAll('[data-ppage]').forEach(b=>b.onclick=()=>{
    const a=b.dataset.ppage;
    if(a==='first')pickupsPage=1;
    else if(a==='prev')pickupsPage=Math.max(1,pickupsPage-1);
    else if(a==='next')pickupsPage=Math.min(totalPages,pickupsPage+1);
    else if(a==='last')pickupsPage=totalPages;
    drawPickups();
    const t=$('pickupTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
  });
}
/* Компактные карточки заявок на забор для курьера-заборщика: свёрнуто — наименование/адрес/телефон/статус */
function drawCourierPickupCards(el,rows){
  // Подписи про перетаскивание здесь НЕТ (просьба владельца 19.10.2026: «в курьерском
  // аккаунте убери эту информацию»). Жест остаётся, объяснять его на экране не надо —
  // курьеру показали руками. Сброс порядка тоже убран с экрана: ключ дневной, назавтра
  // список и порядок всё равно новые, а на сегодня есть `ccOrderReset()` в консоли.
  el.innerHTML=`<div class="cour-cards">${rows.map(p=>{
    const ph=phoneStored(p.phone);
    return `<div class="cour-card" data-card="${p.id}">
      <div class="cc-head" data-toggle="${p.id}">
        <div class="cc-main">
          <div class="cc-client">${esc(p.name)||'Без названия'}${_courierRouteDist[p.id]!=null?` <span class="cc-dist">📍 ${_courierRouteDist[p.id]<1?Math.round(_courierRouteDist[p.id]*1000)+' м':_courierRouteDist[p.id].toFixed(1)+' км'}</span>`:''}</div>
          <div class="cc-addr-row">${address2gis(p.address,cityName(p.city_id),p.name)}</div>
          ${ph?`<div class="cc-phone-row">${phoneLink(p.phone)}${typeof cbBtn==='function'?cbBtn('pickup',p.id):''}</div>`:''}
          ${(p.give_packets||p.give_invoices||p.pack_size)?`<div class="cc-give">${(p.give_packets||p.pack_size)?`<span class="cc-give-tag">📦 Пакеты для партнёра${p.pack_size?' · размер '+esc(p.pack_size):''}</span>`:''}${p.give_invoices?'<span class="cc-give-tag">📄 Накладные для партнёра</span>':''}</div>`:''}
        </div>
        <div class="cc-right"><span class="cc-grip" data-grip title="Потяните, чтобы переставить">⠿</span><span class="cc-chev">▾</span></div>
      </div>
      <div class="cc-statusrow">
        <select class="status-pick" data-pstatus="${p.id}" style="border-color:${(statusObj(p.status_id)||{}).color||'var(--line)'}">
          <option value="">— нет —</option>${S.statuses.map(s=>`<option value="${s.id}" ${p.status_id===s.id?'selected':''}>${esc(s.name)}</option>`).join('')}</select>
      </div>
      <div class="cc-body">
        ${!isCourier()?`<div class="cc-row"><span class="lbl">Дата</span><span class="vl">${esc(fmtDate(p.pickup_date))}${p.created_at?` · создана ${esc(fmtDateTime(p.created_at))}`:''}</span></div>
        <div class="cc-row"><span class="lbl">Город</span><span class="vl">${esc(cityName(p.city_id))}</span></div>
        <div class="cc-row"><span class="lbl">Район</span><span class="vl">${esc(districtName(p.district_id))}</span></div>`:''}
        <div class="cc-row"><span class="lbl">Собрано заказов</span><span class="vl"><input type="number" min="0" class="qty-edit" data-pqty="${p.id}" value="${p.orders?esc(p.orders):''}" placeholder="—"></span></div>
        ${(!isCourier()&&p.status_history&&p.status_history.length)?`<div class="cc-row"><span class="lbl">Статус изменён</span><span class="vl">${p.status_at?esc(fmtDateTime(p.status_at)):'—'} · <button class="link-btn" data-phist="${p.id}">история</button></span></div>`:''}
        <div class="cc-actions">
          <button class="btn sm primary" data-pgen="${p.id}">Заказы и фото${ordersCountForPickup(p.id)?` (${ordersCountForPickup(p.id)}/${p.orders||0})`:p.orders?` (0/${p.orders})`:''}</button>
          ${!isCourier()?`<button class="btn sm ghost" data-pview="${p.id}">Открыть</button>`:''}
        </div>
      </div>
    </div>`;}).join('')}</div>`;
  el.querySelectorAll('[data-toggle]').forEach(h=>h.onclick=e=>{
    if(e.target.closest('a'))return;
    // После перетаскивания палец отрывается над карточкой, и обычный тап раскрыл бы её
    // прямо в момент, когда человек только что закончил двигать. Поэтому короткое окно
    // после перетаскивания тапы не считаются (см. _ccJustDragged).
    if(e.target.closest('.cc-grip'))return;
    if(nowMs()-_ccJustDragged<400)return;
    h.closest('.cour-card').classList.toggle('open');
  });
  bindCourierCardDrag(el.querySelector('.cour-cards'));
  el.querySelectorAll('[data-gis]').forEach(a=>a.onclick=e=>{e.preventDefault();e.stopPropagation();open2gis(a.dataset.gis);});
  el.querySelectorAll('[data-pview]').forEach(b=>b.onclick=e=>{e.stopPropagation();pickupModal(b.dataset.pview,true);});
  el.querySelectorAll('[data-pgen]').forEach(b=>b.onclick=e=>{e.stopPropagation();
    const p=S.pickups.find(x=>x.id===b.dataset.pgen);if(!p)return;
    pickupOrdersModal(p.id);});
  el.querySelectorAll('[data-phist]').forEach(b=>b.onclick=e=>{e.stopPropagation();showPickupHistory(b.dataset.phist);});
  el.querySelectorAll('[data-pstatus]').forEach(sel=>{
    sel.onclick=e=>e.stopPropagation();
    sel.onchange=()=>{setPickupStatus(sel.dataset.pstatus,sel.value,sel);};
  });
  el.querySelectorAll('[data-pqty]').forEach(inp=>{
    inp.onclick=e=>e.stopPropagation();
    const commit=async()=>{const p=S.pickups.find(x=>x.id===inp.dataset.pqty);if(!p)return;
      const v=Math.max(0,parseInt(inp.value||'0',10)||0);if(p.orders===v)return;
      await dbUpdate('pickups',p.id,{orders:v});p.orders=v;toast('Кол-во обновлено');};
    inp.onblur=commit;inp.onkeydown=e=>{if(e.key==='Enter')inp.blur();};
  });
}
/* ============ ПОРЯДОК ЗАЯВОК У КУРЬЕРА: ЗАЖАЛ И ПОТАЩИЛ (19.10.2026) ============
   Просьба владельца: «в курьерском кабинете сделай возможность заявки менять местами —
   на заявку пальцем зажал и потащил вверх или вниз».

   ПОРЯДОК ЛЕЖИТ В localStorage, А НЕ В БАЗЕ. Список у курьера дневной (`visiblePickups`
   отдаёт только сегодняшние), телефон у него один, а колонка в базе означала бы ещё один
   SQL, без которого перетаскивание молча не работало бы вовсе. Ключ — свой на человека и
   на день; вчерашние ключи стираются при первом же сохранении, иначе они копились бы.

   ЖЕСТ ДВА РАЗНЫХ, И ЭТО НАМЕРЕННО. За ручку «⠿» карточка берётся сразу, за саму
   карточку — только после удержания (`CC_HOLD_MS`). Иначе перетаскивание отбирало бы у
   списка обычную прокрутку: пальцем по карточкам листают чаще, чем переставляют.

   КАРТОЧКА ОТРЫВАЕТСЯ ОТ МЕСТА И ЕДЕТ ПОД ПАЛЬЦЕМ (19.10.2026, просьба владельца:
   «будто карточка открывается от места вперёд и ты её пальцем несёшь куда надо»).
   Делается это тремя вещами сразу:

     • карточка переводится в `position:fixed` по своим же экранным координатам — то есть
       с места не прыгает, а дальше её `top` идёт за пальцем;
     • на её месте остаётся ГНЕЗДО (`.cc-ph`) той же высоты — иначе список схлопнулся бы
       под пальцем и целиться стало бы некуда;
     • `fixed` берётся намеренно, а не `transform`: пока палец у края, список
       подкручивается сам, и при `transform` карточка уезжала бы вместе с содержимым.
       Координаты `fixed` считаются от экрана, поэтому карточка остаётся под пальцем.

   ЗАПОМИНАЕМ, ЗА КАКОЕ МЕСТО ВЗЯЛИ (`grabDY`). Без этого карточка прыгает серединой к
   пальцу в момент захвата — выглядит как рывок и сбивает прицел.

   МЕСТО В СПИСКЕ ОПРЕДЕЛЯЕТ `elementFromPoint`, а не арифметика по серединам: карточки
   разной высоты — раскрытая втрое выше свёрнутой, — и считать пришлось бы по живым
   размерам на каждом движении. У летящей карточки выключены указатели
   (`pointer-events:none` в CSS), иначе под пальцем она находила бы саму себя. */
const CC_HOLD_MS=320;       // сколько держать палец на карточке, чтобы она поднялась
const CC_MOVE_CANCEL=10;    // сдвинулся раньше — это прокрутка, а не перетаскивание
const CC_EDGE=90;           // у края экрана список подкручивается сам
const CC_SCROLL_STEP=12;
let _ccDrag=null;           // идёт перетаскивание
let _ccJustDragged=0;       // когда закончили — чтобы тап не раскрыл карточку следом
let _ccOrder=null, _ccOrderKey='';
const ccKey=()=>'courPickupOrder:'+((S.me&&S.me.id)||'-')+':'+localToday();
// Читаем лениво и перечитываем при смене дня: ключ дневной, а вкладка может висеть сутки.
function ccOrder(){
  const k=ccKey();
  if(_ccOrderKey!==k){
    _ccOrderKey=k;
    try{const raw=localStorage.getItem(k);const v=raw?JSON.parse(raw):null;_ccOrder=Array.isArray(v)?v:null;}
    catch(e){_ccOrder=null;}
  }
  return _ccOrder;
}
function ccOrderSave(ids){
  _ccOrderKey=ccKey();_ccOrder=ids;
  try{
    localStorage.setItem(_ccOrderKey,JSON.stringify(ids));
    const pref='courPickupOrder:'+((S.me&&S.me.id)||'-')+':';
    for(let i=localStorage.length-1;i>=0;i--){
      const k=localStorage.key(i);
      if(k&&k.indexOf(pref)===0&&k!==_ccOrderKey)localStorage.removeItem(k);
    }
  }catch(e){}
}
function ccOrderClear(){_ccOrderKey=ccKey();_ccOrder=null;try{localStorage.removeItem(_ccOrderKey);}catch(e){}}
// Кнопки сброса на экране больше нет — вернуть порядок к обычному можно отсюда:
// `ccOrderReset()` в консоли браузера. Само собой он сбрасывается на следующий день.
window.ccOrderReset=()=>{ccOrderClear();if(typeof drawPickups==='function')drawPickups();toast('Порядок сброшен');};

function bindCourierCardDrag(box){
  if(!box)return;
  let hold=null, startY=0, startX=0, cand=null, autoTimer=null, lastX=0, lastY=0;
  // Кнопки, поля и ссылки внутри карточки живут своей жизнью: статус, количество, телефон,
  // 2ГИС. Удержание на них перетаскивание не начинает — иначе не выбрать статус.
  const interactive=t=>!!(t&&t.closest&&t.closest('button,select,input,textarea,a'));
  const cardOf=t=>(t&&t.closest)?t.closest('.cour-card'):null;

  const autoScroll=()=>{
    if(!_ccDrag)return;
    // Список мог перерисоваться прямо во время переноса — заявки приходят по Realtime, и
    // `drawPickups` пересоздаёт карточки. Тогда наша улетевшая карточка больше не на
    // странице: порядок с неё снимать нельзя (он от старых узлов), а таймер надо погасить,
    // иначе он крутится до перезагрузки вкладки.
    if(!document.body.contains(_ccDrag.card)){abort();return;}
    const dir=lastY<CC_EDGE?-1:(lastY>window.innerHeight-CC_EDGE?1:0);
    if(!dir)return;
    window.scrollBy(0,dir*CC_SCROLL_STEP);
    // Палец стоит у края и не двигается — `touchmove` больше не приходит, а содержимое
    // под ним едет. Поэтому гнездо переставляем сами, иначе оно замирало бы на месте,
    // пока список прокручивается.
    moveOver(lastX,lastY);
  };
  const begin=(card,grabY)=>{
    const r=card.getBoundingClientRect();
    // Гнездо — пустое место там, где карточка лежала. Ставим ДО того, как вынем её из
    // потока: иначе список успеет схлопнуться и всё под пальцем подпрыгнет.
    const ph=document.createElement('div');
    ph.className='cc-ph';ph.style.height=r.height+'px';
    box.insertBefore(ph,card);
    card.style.position='fixed';
    card.style.left=r.left+'px';
    card.style.width=r.width+'px';
    card.style.top=r.top+'px';
    card.style.zIndex='9000';
    _ccDrag={card,ph,grabDY:(grabY==null?r.height/2:grabY-r.top)};
    card.classList.add('cc-drag');
    box.classList.add('cc-dragging');
    // Короткая вибрация — единственный способ сказать «взял» на телефоне: пальцем
    // карточку не видно, она под ним.
    if(navigator.vibrate){try{navigator.vibrate(25);}catch(e){}}
    autoTimer=setInterval(autoScroll,16);
  };
  const moveOver=(x,y)=>{
    const d=_ccDrag;if(!d)return;
    lastX=x;lastY=y;
    d.card.style.top=(y-d.grabDY)+'px';
    const over=cardOf(document.elementFromPoint(x,y));
    if(!over||over===d.card||over.parentNode!==box)return;
    const r=over.getBoundingClientRect();
    // Двигаем ГНЕЗДО, а не саму карточку: карточка летит под пальцем, а список должен
    // показывать, куда она ляжет.
    box.insertBefore(d.ph, y<r.top+r.height/2?over:over.nextSibling);
  };
  // Бросить перенос, НИЧЕГО не сохраняя: применяется, когда карточки под нами не стало.
  const abort=()=>{
    if(hold){clearTimeout(hold);hold=null;}
    if(autoTimer){clearInterval(autoTimer);autoTimer=null;}
    cand=null;
    if(!_ccDrag)return;
    const {card,ph}=_ccDrag;_ccDrag=null;
    if(ph)ph.remove();
    card.style.position=card.style.left=card.style.top=card.style.width=card.style.zIndex='';
    card.classList.remove('cc-drag');
    box.classList.remove('cc-dragging');
  };
  const finish=()=>{
    if(hold){clearTimeout(hold);hold=null;}
    if(autoTimer){clearInterval(autoTimer);autoTimer=null;}
    cand=null;
    if(!_ccDrag)return;
    if(!document.body.contains(_ccDrag.card)){abort();return;}
    const {card,ph}=_ccDrag;_ccDrag=null;
    // Возвращаем карточку в поток ровно туда, где стоит гнездо.
    if(ph&&ph.parentNode===box)box.insertBefore(card,ph);
    if(ph)ph.remove();
    card.style.position=card.style.left=card.style.top=card.style.width=card.style.zIndex='';
    card.classList.remove('cc-drag');box.classList.remove('cc-dragging');
    _ccJustDragged=nowMs();
    const ids=[...box.querySelectorAll('.cour-card')].map(c=>c.dataset.card);
    ccOrderSave(ids);
    toast('Порядок сохранён — он держится до конца дня');
    // Перерисовываем: карточку могли перенести в чужую группу статусов, и список должен
    // сразу показать, как он теперь выглядит на самом деле. Без этого правда всплывала бы
    // только при следующей перерисовке — человек ушёл бы с экрана, уверенный в другом.
    drawPickups();
  };

  box.addEventListener('touchstart',e=>{
    if(e.touches.length!==1)return;
    const t=e.touches[0];const card=cardOf(e.target);
    if(!card)return;
    startX=t.clientX;startY=lastY=t.clientY;
    // За ручку берём сразу, за карточку — после удержания.
    lastX=t.clientX;
    if(e.target.closest('.cc-grip')){begin(card,t.clientY);return;}
    if(interactive(e.target))return;
    cand=card;
    // Берём за ту точку, где палец лежит сейчас: за время удержания он не сдвинулся
    // больше чем на CC_MOVE_CANCEL, иначе захват был бы отменён.
    hold=setTimeout(()=>{hold=null;if(cand)begin(cand,startY);},CC_HOLD_MS);
  },{passive:true});

  // passive:false обязателен: пока карточка поднята, прокрутку страницы надо ОТМЕНЯТЬ,
  // иначе список едет вместе с пальцем и попасть в нужное место невозможно.
  box.addEventListener('touchmove',e=>{
    const t=e.touches[0];if(!t)return;
    if(_ccDrag){e.preventDefault();moveOver(t.clientX,t.clientY);return;}
    // Палец поехал раньше, чем карточка поднялась — значит человек листает список.
    if(hold&&(Math.abs(t.clientY-startY)>CC_MOVE_CANCEL||Math.abs(t.clientX-startX)>CC_MOVE_CANCEL)){
      clearTimeout(hold);hold=null;cand=null;
    }
  },{passive:false});

  box.addEventListener('touchend',finish);
  box.addEventListener('touchcancel',finish);

  // Мышью — только за ручку: на компьютере у курьера те же карточки, и удержание там
  // ничего не даёт, зато мешало бы выделять текст.
  box.addEventListener('mousedown',e=>{
    if(e.button!==0||!e.target.closest('.cc-grip'))return;
    const card=cardOf(e.target);if(!card)return;
    e.preventDefault();begin(card,e.clientY);
    const mm=ev=>moveOver(ev.clientX,ev.clientY);
    const mu=()=>{document.removeEventListener('mousemove',mm);document.removeEventListener('mouseup',mu);finish();};
    document.addEventListener('mousemove',mm);document.addEventListener('mouseup',mu);
  });
}

function isPostponeStatus(id){
  const s=statusObj(id);
  return !!(s&&/перенос|перенес/i.test(s.name||''));
}
// Дата, которую предлагаем при переносе: следующий день после текущей даты забора.
// Если заявка уже на сегодня или раньше — предлагаем завтра, а не прошедший день.
function suggestPostponeDate(current){
  const today=localToday();
  const cur=String(current||'').slice(0,10);
  const base=(/^\d{4}-\d{2}-\d{2}$/.test(cur)&&cur>=today)?cur:today;
  const d=new Date(base+'T12:00:00');
  d.setDate(d.getDate()+1);
  const p=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}`;
}
async function setPickupStatus(id,statusId,sel){
  const p=S.pickups.find(x=>x.id===id);if(!p||p.status_id===statusId)return;
  /* 22.12.2026 (слово владельца): «Забрал посылки» — только когда по КАЖДОМУ заказу из чата есть отметка: принят по ID
     с пакета или «Не отдали» (js/11, окно заказов заявки). Иначе в CRM висят анкеты, которых никто не отдавал, и
     пакеты без заказа. Администратор может закрыть всё равно — с подтверждением. */
  const stName=((S.statuses||[]).find(s=>s.id===statusId)||{}).name||'';
  if(/забрал/i.test(stName)){
    const left=(S.orders||[]).filter(o=>o.pickup_id===p.id&&o.ai_created&&Object.prototype.hasOwnProperty.call(o,'picked_at')
      &&!o.picked_at&&!o.pick_missed_at&&!/отмен/i.test(((S.orderStatuses||[]).find(s=>s.id===o.status_id)||{}).name||''));
    if(left.length){
      const msg=`Нельзя поставить «${stName}»: без отметки заказы из чата — ${left.map(o=>'#'+o.code).join(', ')}.\n\nОткройте заказы заявки: по каждому введите ID с пакета или нажмите «Не отдали».`;
      if(typeof isAdmin==='function'&&isAdmin()){
        if(!confirm(msg+'\n\nВы администратор — поставить статус всё равно?')){if(sel)sel.value=p.status_id||'';return;}
      }else{
        alert(msg);if(sel)sel.value=p.status_id||'';
        if(typeof pickupOrdersModal==='function')pickupOrdersModal(p.id);
        return;
      }
    }
  }
  if(isPostponeStatus(statusId)){
    const suggested=suggestPostponeDate(p.pickup_date);
    const oldId=p.status_id||'';
    let saved=false;
    showModal('Перенос забора',
      `<div class="field"><label>Новая дата забора</label><input type="date" id="pp_date" value="${esc(suggested)}"><div class="hint">Эта дата запишется в заявку.</div></div>`,
      async()=>{
        const date=val('pp_date');
        if(!date){toast('Укажите дату нового забора');return false;}
        if(date===String(p.pickup_date||'').slice(0,10)){toast('Выберите другую дату — эта уже стоит в заявке');return false;}
        const ok=await commitPickupStatus(p,statusId,{pickup_date:date});
        if(ok)saved=true;
        return ok;
      },
      {saveLabel:'Перенести',onDismiss(){if(!saved&&sel)sel.value=oldId;}}
    );
    return;
  }
  await commitPickupStatus(p,statusId);
}
async function commitPickupStatus(p,statusId,extra){
  const at=new Date().toISOString();
  const hist=Array.isArray(p.status_history)?p.status_history.slice():[];
  hist.push(Object.assign({statusId,at},extra&&extra.pickup_date?{pickup_date:extra.pickup_date}:{}));
  const oldS=p.status_id;
  const oldDate=String(p.pickup_date||'').slice(0,10);
  const patch={status_id:statusId||null,status_at:at,status_history:hist};
  if(extra&&extra.pickup_date)patch.pickup_date=extra.pickup_date;
  const upd=await dbUpdate('pickups',p.id,patch);
  if(!upd)return false;
  Object.assign(p,upd);
  const changes=[{field:'status_id',label:'Статус',old:logFieldValue('status_id',oldS),new:logFieldValue('status_id',statusId)}];
  if(extra&&extra.pickup_date&&extra.pickup_date!==oldDate){
    changes.push({field:'pickup_date',label:'Дата забора',old:oldDate?fmtDate(oldDate):'—',new:fmtDate(extra.pickup_date)});
  }
  logAction('status','pickups',{entity_id:p.id,entity_label:pickupLabel(p),changes});
  toast(extra&&extra.pickup_date?`Заявка перенесена на ${fmtDate(extra.pickup_date)}`:'Статус обновлён');
  drawPickups();updateCollectedStat();
  return true;
}
// точечно обновляет число в плашке «заявок собрано» без полной перерисовки.
// Ищем по id, а не «первую плашку по порядку»: порядок меняется от правки вёрстки, и
// молча обновлялась бы чужая цифра.
function updateCollectedStat(){paintPickupHead();}

/* ---------- ФОТО ЗАЯВКИ: рендер блока и обработчики ---------- */
const pickupPhotos=p=>Array.isArray(p.photos)?p.photos:[];
// просмотр фото на весь экран
function viewPhoto(f){
  // f — путь в хранилище. Сначала пробуем ссылку из кеша: она уже есть, потому что
  // миниатюру только что показали, и тогда вкладка открывается прямо по клику —
  // если открыть её после ожидания, браузер посчитает это всплывающим окном и заблокирует.
  const ready=cachedPhotoUrl(f);
  if(ready){window.open(ready,'_blank','noopener,noreferrer');return;}
  signedPhotoUrl(f).then(u=>{
    if(u)window.open(u,'_blank','noopener,noreferrer');
    else toast('Не удалось открыть фото');
  });
}
// увеличение фото поверх текущего окна (без новой вкладки), закрытие по клику/Esc
function zoomPhoto(f){
  const ready=cachedPhotoUrl(f);
  if(!ready){signedPhotoUrl(f).then(u=>{if(u)_zoomPhotoWith(u);else toast('Не удалось открыть фото');});return;}
  _zoomPhotoWith(ready);
}
function _zoomPhotoWith(url){
  const ov=document.createElement('div');ov.className='photo-zoom-ov';
  ov.innerHTML=`<button class="pz-x" aria-label="Закрыть">×</button><img src="${esc(url)}" alt="">`;
  const close=()=>{ov.remove();document.removeEventListener('keydown',onKey);};
  const onKey=e=>{if(e.key==='Escape'){e.preventDefault();close();}};
  ov.addEventListener('click',e=>{e.stopPropagation();close();});
  document.addEventListener('keydown',onKey);
  document.body.appendChild(ov);
}
// HTML блока фото для заявки; canEdit — можно ли добавлять/удалять
function photoBlockHtml(p,canEdit){
  const ph=pickupPhotos(p);
  const thumbs=ph.map((f,i)=>`<div class="photo-thumb">
    <img data-ph="${esc(photoPath(f))}" data-pview-photo="${esc(photoPath(f))}" loading="lazy" decoding="async">
    ${canEdit?`<button class="del" data-pdelphoto="${p.id}" data-idx="${i}" title="Удалить">×</button>`:''}
  </div>`).join('');
  const adder=canEdit?`<label class="photo-add">📷 Снять фото
    <input type="file" accept="image/*" capture="environment" multiple data-paddphoto="${p.id}" style="display:none">
  </label><label class="photo-add">🖼️ Из галереи
    <input type="file" accept="image/*" multiple data-paddphoto="${p.id}" style="display:none">
  </label>`:'';
  const empty=(!ph.length&&!canEdit)?'<div class="photo-empty">Фотографий нет</div>':'';
  return `<div class="photo-grid">${thumbs}${adder}</div>${empty}`;
}
// блок фото самого заказа (редактируемый, если canEdit)
function orderPhotoFieldHtml(o,canEdit){
  if(!o||!o.id)return ''; // фото только у уже созданного заказа
  return `<div class="field full"><label>Фотографии заказа</label><div id="o_photos">${photoBlockHtml(o,canEdit)}</div></div>`;
}
// крупное превью фото для карточки заказа: большое первое фото + миниатюры + кнопки
function orderBigPhotoInner(o,canEdit){
  const ph=pickupPhotos(o);
  const big=ph.length
    ? `<div class="obig-wrap"><img class="obig-photo" id="obigMain" data-ph="${esc(photoPath(ph[0]))}" data-oviewphoto="${esc(photoPath(ph[0]))}" alt=""></div>`
    : `<div class="obig-empty">Фото заказа нет</div>`;
  // подпись: кто загрузил текущее (первое) фото
  const byLine=ph.length?`<div class="obig-by" id="obigBy">${photoByLabel(ph[0])}</div>`:'';
  const rotBtns=ph.length?`<div class="obig-rotate"><button type="button" class="btn sm" id="orotL">↺ Влево</button><button type="button" class="btn sm" id="orotR">↻ Вправо</button></div>`:'';
  const thumbs=ph.length>1?`<div class="obig-thumbs">${ph.map((f,i)=>`<img data-ph="${esc(photoPath(f))}" data-obigthumb="${esc(photoPath(f))}" data-obigby="${esc(photoByLabel(f))}" class="${i===0?'active':''}">`).join('')}</div>`:'';
  // В КАРТОЧКЕ ЗАКАЗА фото только смотрят: добавление («Снять фото»/«Из галереи») и
  // «Удалить это фото» убраны по просьбе владельца 02.10.2026 — фотографируют бланк в
  // карточке ЗАБОРА, а здесь эти кнопки лишь повторяли ту же возможность и мешали.
  // Загрузка фото в заявке (`photoBlockHtml`) не тронута — она там основная.
  // У заказа из чата данные прислал партнёр, а фото курьер добавил при заборе — и мог
  // ошибиться заказом. Распознавание с такого фото затёрло бы верные данные чужими,
  // поэтому кнопки здесь нет, а под фото сказано, чему верить.
  const chat=typeof orderFromChat==='function'&&orderFromChat(o);
  const aiBtn=(ph.length&&canEdit&&isStaff()&&!chat)?`<button type="button" class="btn ai-btn" id="oAiRecognize" style="margin-top:10px;width:100%">🤖 Распознать данные с фото</button><div class="ai-recog-note" id="oAiNote"></div>`:'';
  const chatNote=(chat&&ph.length)?`<div class="obig-chatnote">Заказ из чата: получателя и адрес прислал партнёр сообщением — верьте данным в карточке. Фото добавил курьер при заборе; если на нём другой получатель, снимок попал не в тот заказ, а данные заказа верные.</div>`:'';
  // Курьер положил снимок не в тот заказ — сотрудник меняет фото двух заказов местами.
  const swapBtn=(canEdit&&isStaff()&&o&&o.id)?`<button type="button" class="btn sm ghost" id="oPhotoSwap" style="margin-top:8px;width:100%" title="Фото от другой посылки: поменять фотографии двух заказов местами">⇄ Фото от другого заказа</button>`:'';
  return `<label>Фотографии заказа</label>${big}${byLine}${chatNote}${rotBtns}${thumbs}${aiBtn}${swapBtn}`;
}
// подпись «загрузил: имя · дата» для фото (только если есть автор)
function photoByLabel(f){
  if(!f||!f.by)return '<span style="color:var(--muted)">автор не указан</span>';
  const when=f.at?(' · '+fmtDate(f.at)):'';
  return `📷 Загрузил: <b>${esc(f.by)}</b>${esc(when)}`;
}
/* «ФОТО ОТ ДРУГОГО ЗАКАЗА» (01.12.2026). Курьер при заборе раскладывает снимки посылок по
   заказам заявки, и два снимка легко меняются местами: фото бумажной накладной садится на
   заказ из чата, а фото пакета с надписью «ID 6313192» — на пустой заказ, который потом
   приходит в «Заполнение», и заполнять его не с чего (жалобы владельца по 2210460 и по
   паре 6313192 / 7680767). Лечится обменом: фотографии двух заказов меняются местами,
   данные заказов не трогаются. Заказы той же заявки предлагаются списком — путают почти
   всегда внутри одной заявки; любой другой заказ можно назвать номером. */
async function orderPhotoSwapModal(o,after){
  if(!o||!o.id)return;
  const cols='id,code,client,phone,photos,ai_created,pickup_id';
  let sibs=[];
  if(o.pickup_id){
    try{const q=await sb.from('orders').select(cols).eq('pickup_id',o.pickup_id).neq('id',o.id).limit(200);
      if(!q.error)sibs=q.data||[];}catch(e){sibs=[];}
  }
  sibs.sort((a,b)=>String(a.code||'').localeCompare(String(b.code||'')));
  const line=x=>{const n=pickupPhotos(x).length;
    return `<label class="pswap-row"><input type="radio" name="pswap" value="${esc(x.id)}">
      <span><b>#${esc(x.code||'')}</b>${x.ai_created?' <span class="chat-tag">из чата</span>':''}
      <small>${esc([x.client,x.phone?phoneDisplay(x.phone):''].filter(Boolean).join(' · ')||'данных ещё нет')} · ${n?('фото: '+n):'без фото'}</small></span></label>`;};
  const body=`<div class="hint" style="margin-bottom:12px">Фото в заказе <b>#${esc(o.code||'')}</b> от другой посылки? Выберите заказ, с которым его перепутали: фотографии двух заказов <b>поменяются местами</b>. ФИО, телефон, адрес и суммы не меняются.</div>
    ${sibs.length?`<div class="field"><label>Заказы той же заявки</label><div class="pswap-list">${sibs.map(line).join('')}</div></div>`:''}
    <div class="field"><label>${sibs.length?'Или номер другого заказа':'Номер заказа, с которым перепутали'}</label><input id="pswap_code" inputmode="numeric" autocomplete="off" placeholder="например 6313192"></div>`;
  const ov=showModal('Фото от другого заказа',body,async()=>{
    const pick=ov.querySelector('input[name="pswap"]:checked');
    const code=String(val('pswap_code')||'').replace(/\D/g,'');
    if(!pick&&!code){toast('Выберите заказ или впишите его номер');return false;}
    let q;
    try{q=code?await sb.from('orders').select(cols).eq('code',code).limit(2):await sb.from('orders').select(cols).eq('id',pick.value).limit(1);}
    catch(e){q={error:e};}
    if(q.error){toast('Не удалось прочитать заказ — проверьте связь');return false;}
    const other=(q.data||[])[0];
    if(!other){toast('Заказ с таким номером не найден');return false;}
    if((q.data||[]).length>1){toast('С таким номером нашлось несколько заказов — выберите из списка');return false;}
    if(other.id===o.id){toast('Это тот же самый заказ');return false;}
    let mine;
    try{const m=await sb.from('orders').select(cols).eq('id',o.id).limit(1);mine=(m.data||[])[0];}catch(e){mine=null;}
    if(!mine){toast('Не удалось прочитать заказ — проверьте связь');return false;}
    const a=pickupPhotos(mine),b=pickupPhotos(other);
    if(!a.length&&!b.length){toast('Фото нет ни в одном из двух заказов — менять нечего');return false;}
    const put=async(id,photos)=>{try{const r=await sb.from('orders').update({photos}).eq('id',id).select('id');return !r.error&&(r.data||[]).length>0;}catch(e){return false;}};
    if(!await put(o.id,b)){toast('Фото не поменялись — проверьте связь и повторите');return false;}
    if(!await put(other.id,a)){
      await put(o.id,a);      // вторую запись не приняли — возвращаем первую как была
      toast('Фото не поменялись — проверьте связь и повторите');return false;
    }
    o.photos=b;
    (S.orders||[]).forEach(x=>{if(x.id===o.id)x.photos=b;if(x.id===other.id)x.photos=a;});
    logAction('update','orders',{entity_id:o.id,entity_label:`#${o.code||''} ⇄ #${other.code||''} · фото заказов поменяны местами`,
      meta:{source:'photo-swap',orders:[o.code,other.code],photos:[a.length,b.length]}});
    toast(`Фото заказов #${o.code||''} и #${other.code||''} поменяны местами`);
    if(typeof after==='function')after();
  },{saveLabel:'Поменять местами'});
}
function orderBigPhotoHtml(o,canEdit){
  if(!o||!o.id)return '';
  return `<div class="field full" id="o_photos">${orderBigPhotoInner(o,canEdit)}</div>`;
}
// универсальный блок фото для записи rec в таблице table (по умолчанию pickups)
function bindPhotoBlock(root,rec,redraw,table){
  table=table||'pickups';
  const prefix=(table==='orders'?'order/':'')+rec.id;
  root.querySelectorAll('[data-pview-photo]').forEach(im=>im.onclick=e=>{e.stopPropagation();viewPhoto(im.dataset.pviewPhoto);});
  root.querySelectorAll('[data-paddphoto]').forEach(inp=>inp.onchange=async e=>{
    e.stopPropagation();const files=pickedPhotoFiles(inp);if(!files.length){inp.value='';return;}
    /* ЗАКАЗ ИЗ ЧАТА (01.12.2026). Его данные прислал партнёр сообщением, фото ему не нужно.
       Курьер при заборе раскладывал снимки посылок по заказам заявки подряд, и фото одной
       посылки садилось на заказ другого получателя (заказ 2210460: в заказе Юлия, на фото
       накладная Гульнары). Данные при этом верные — чужое только фото, но по карточке это
       выглядит как «данные не те». Поэтому перед загрузкой называем получателя и просим
       сверить с посылкой; отказ ничего не загружает. */
    if(table==='orders'&&typeof orderFromChat==='function'&&orderFromChat(rec)){
      const who=[rec.client,rec.phone?phoneDisplay(rec.phone):''].filter(Boolean).join(', ')||'получатель не указан';
      if(!confirm(`Заказ #${rec.code||''} создан из чата — фото ему не нужно.\n\nПолучатель по заказу: ${who}.\n\nДобавляйте фото, только если на ЭТОЙ посылке именно этот получатель. Иначе снимок попадёт в чужой заказ.\n\nДобавить фото?`)){inp.value='';return;}
    }
    toast(`Загрузка фото (${files.length})…`);
    const arr=pickupPhotos(rec).slice();let ok=0,fail=0;const sent=[];
    for(const f of files){const r=await uploadPhoto(prefix,f);if(r){arr.push(r);ok++;sent.push(f);}else{fail++;}}
    inp.value='';
    if(!ok){toast(fail?'Не удалось загрузить фото':'Файлы не выбраны');return;}
    const u=await dbUpdate(table,rec.id,{photos:arr});
    if(u){Object.assign(rec,u);toast(fail?`Загружено ${ok}, ошибок ${fail}`:`Добавлено фото: ${ok}`);if(redraw)redraw();
      // Фото у ЗАКАЗА — это и есть «появилась работа» для «Заполнения» (fillNeedsWork
      // требует фото). Паузу между уведомлениями держит сервер, здесь просто сообщаем факт.
      if(table==='orders'&&ok&&typeof pushFillQueue==='function')pushFillQueue(ok);
      // Барахолка: трек сразу со штрих-кода загруженного фото (js/09)
      // читаем ПОСЛЕ сохранения фото и не дольше 15 с — загрузку это уже не держит
      if(table==='orders'&&ok&&typeof barTrackFromUpload==='function'){
        const tr=await Promise.race([barTrackFromUpload(rec,sent),new Promise(r=>setTimeout(()=>r(''),15000))]);
        if(tr){toast('Трек-номер '+(rec.track||'')+' прочитан со штрих-кода и вписан в заказ',4000);if(redraw)redraw();}
      }}
  });
  root.querySelectorAll('[data-pdelphoto]').forEach(btn=>btn.onclick=async e=>{
    e.stopPropagation();const idx=+btn.dataset.idx;const arr=pickupPhotos(rec).slice();const item=arr[idx];if(!item)return;
    if(!confirm('Удалить это фото?'))return;
    await deletePhoto(item.path);arr.splice(idx,1);
    const u=await dbUpdate(table,rec.id,{photos:arr});
    if(u){Object.assign(rec,u);toast('Фото удалено');if(redraw)redraw();}
  });
}

function showPickupHistory(id){
  const p=S.pickups.find(x=>x.id===id);if(!p)return;
  const hist=(p.status_history||[]).slice().reverse();
  const body=hist.length?`<ul class="hist">${hist.map(h=>{const s=statusObj(h.statusId);const c=s?s.color:'var(--muted)';const n=s?esc(s.name):'Статус снят';
    const moved=h.pickup_date?` · на ${esc(fmtDate(h.pickup_date))}`:'';
    return `<li><span class="dot" style="background:${c}"></span><div><div style="font-weight:600">${n}${moved}</div><div class="when">${fmtDateTime(h.at)}</div></div></li>`;}).join('')}</ul>`
    :`<div class="empty"><div class="big">История пуста</div></div>`;
  showInfo(`История статусов · ${esc(p.name)}`,body);
}
async function delPickup(id){
  const p=S.pickups.find(x=>x.id===id);
  if(!confirm(`Удалить карточку «${p?.name||''}»?`))return;
  if(await dbDelete('pickups',id)){await logAction('delete','pickups',{entity_id:id,entity_label:pickupLabel(p)});S.pickups=S.pickups.filter(x=>x.id!==id);toast('Удалено');renderPickups();}
}
// ── ЧЕРНОВИКИ карточки заявки (несохранённые данные не теряются при закрытии) ──
const pickupDrafts={}; // ключ: id заявки или 'new'
function pickupDraftKey(id){return id||'new';}
// собрать текущие значения формы заявки
function readPickupForm(){
  return {pickup_date:val('m_date'),city_id:val('m_city'),name:val('m_name'),address:val('m_address'),
    phone:phoneVal('m_phone'),district_id:val('m_district'),courier_id:val('m_courier'),
    give_packets:$('m_packets')?$('m_packets').checked:false,
    give_invoices:$('m_invoices')?$('m_invoices').checked:false,
    pack_size:$('m_pack')?val('m_pack'):'',
    sales_id:val('m_sales'),processor_id:val('m_proc')};
}
/* ГОРОД ЗАЯВКИ ПОПРАВИЛИ ПОСЛЕ СОЗДАНИЯ ЗАКАЗОВ (20.10.2026).

   Объяснение владельца, почему заказы оказывались на чужом складе: «менеджер заявок просто
   при создании заявки менял город, но в Сортировке он уходил неправильно». Половину этого
   закрыла правка в js/11 — город забора теперь берётся из заявки, а не из карточки партнёра.
   Но вторая половина оставалась: болванки создаются СРАЗУ по плановому количеству, и если
   город поправили уже после, у заказов остаётся прежний — то есть они так и лежат на чужом
   складе, молча.

   ПЕРЕНОСИМ ТОЛЬКО СПРОСИВ, и в вопросе названо всё, на что это влияет. `pickup_city_id` —
   не только склад: по нему Калькуляция берёт ГОРОДСКИЕ СТАВКИ, а «Межгород» строит маршрут
   и делит доли коробок. Молчаливый перенос двадцати заказов менял бы деньги месяца без
   ведома человека.

   Отдельно называем уже ПРИНЯТЫЕ складом: по ним отметка о приёмке останется от прежнего
   склада, и это нормально (кто принял — факт), но знать об этом человек должен заранее.

   Пишем ОДНИМ запросом по `pickup_id`, мимо `dbUpdate`: заказов у заявки бывает полсотни,
   а он делает по два обращения на заказ плюс запись в журнал на каждое. В журнал кладём
   одну запись с числом — как в смене партнёра (раздел 8q). */
async function pickupCitySyncOrders(p, oldCityId){
  if(!p||!p.id)return;
  const to=p.city_id||null;
  // Город стёрли — переносить некуда: пустой `pickup_city_id` просто спрячет заказы из
  // «Сортировки» у всех кладовщиков с городом. Лучше оставить как было.
  if(!to)return;
  let rows=null;
  try{
    const {data,error}=await sb.from('orders').select('id,code,sorted_at,pickup_city_id').eq('pickup_id',p.id);
    if(error)throw error;
    rows=data||[];
  }catch(e){
    console.error('city sync count',e);
    toast('Город заявки сохранён, но проверить её заказы не удалось — поправьте их вручную',7000);
    return;
  }
  const need=rows.filter(o=>o.pickup_city_id!==to);
  if(!need.length)return;                       // заказов нет или они уже в этом городе
  const sorted=need.filter(o=>o.sorted_at).length;
  const nm=cityName(to)||'—', was=cityName(oldCityId)||'не был указан';
  // «3 заказов» спотыкает глаз ровно там, где надо подумать, — как и в вопросе про рассылку.
  const d=need.length%10, dd=need.length%100;
  const word=(d===1&&dd!==11)?'заказ':((d>=2&&d<=4&&(dd<12||dd>14))?'заказа':'заказов');
  if(!confirm(`У этой заявки ${need.length} ${word} с прежним городом (${was}).\n\n`
    +`Перенести их на склад «${nm}»?\n\n`
    +`Это меняет, какой склад видит их в «Сортировке», а также городские ставки в Калькуляции `
    +`и подбор в «Отправках межгород».`
    +(sorted?`\n\n${sorted} из них склад уже принял — отметка о приёмке останется от прежнего склада.`:'')))return;
  try{
    const {error}=await sb.from('orders').update({pickup_city_id:to}).eq('pickup_id',p.id);
    if(error)throw error;
  }catch(e){
    console.error('city sync update',e);
    toast('Не удалось перенести заказы: '+(dbErrText?dbErrText(e):(e&&e.message||'ошибка')),7000);
    return;
  }
  // В памяти вкладки правим сами: Realtime догонит, но грид и «Сортировка» должны
  // показать новый склад сразу, иначе человек решит, что перенос не сработал.
  (S.orders||[]).forEach(o=>{if(o.pickup_id===p.id)o.pickup_city_id=to;});
  await logAction('update','orders',{entity_id:p.id,entity_label:pickupLabel(p),
    meta:{city_sync:true,to:nm,from:was,count:need.length}});
  toast(`Перенесено на склад «${nm}»: ${need.length}`,6000);
}

/* ═══════════ ОДНА ЗАЯВКА НА ПАРТНЁРА В ДЕНЬ (06.11.2026) ═══════════
   Просьба владельца. Партнёр отгружает раз в день, и вторая заявка на тот же день —
   это почти всегда недосмотр: заказы расходятся по двум карточкам, курьер едет
   дважды, а в «Сортировке» и счётчиках они выглядят как разные заборы.

   ПАРТНЁР ОПОЗНАЁТСЯ ПО НАЗВАНИЮ, а не по `partner_id`. Непустой `partner_id`
   означает «заявка пришла ОТ ПАРТНЁРА через кабинет по QR» — у заявок, заведённых
   менеджером и роботом, он пуст. Общее у всех трёх — только название, и по нему же
   ищет дубль ежедневный робот (db/54) и стоит индекс pickups_date_name_idx. */
const pickupDayKey=s=>String(s||'').trim().toLowerCase().replace(/\s+/g,' ');

/* Спрашиваем БАЗУ, а не S.pickups: заявку мог завести другой менеджер минуту назад,
   и Realtime донесёт это не всегда (вкладка в фоне, сеть мигнула). За день заявок
   десятки, поэтому берём весь день и сверяем ключ на месте — так ловятся и лишние
   пробелы, и другой регистр, чего eq по самому полю не поймал бы. */
async function pickupDayTwin(name,date,selfId){
  if(!name||!date)return null;
  /* «ФИЗ ЛИЦО АЛМАТЫ/АСТАНА» ИЗ ПРАВИЛА ИСКЛЮЧЕНЫ, и это не поблажка. Это не партнёр,
     а корзина для разовых отправителей: у каждой такой заявки СВОЙ человек и свой адрес
     забора (`fizlico_pickup_address`). По данным на 06.11.2026 у них по 3–9 заявок в
     день каждый день — для них это норма, и запрет просто остановил бы работу. */
  if(typeof isFizlicoName==='function'&&isFizlicoName(name))return null;
  try{
    const {data,error}=await sb.from('pickups')
      .select('id,name,pickup_date,orders,courier_id,status_id,partner_id,auto_created')
      .eq('pickup_date',date).limit(300);
    if(error)throw error;
    const key=pickupDayKey(name);
    return (data||[]).find(x=>String(x.id)!==String(selfId||'')&&pickupDayKey(x.name)===key)||null;
  }catch(e){
    // Спросить не смогли — НЕ мешаем работать. Настоящая защита стоит в базе (db/62),
    // а здесь задача объяснить по-человечески, пока человек ещё в карточке.
    console.warn('pickupDayTwin',e&&e.message);
    return null;
  }
}

function pickupDayWhen(d){
  if(d===localToday())return 'сегодня, '+fmtDate(d);
  if(d===localDaysAgo(-1))return 'завтра, '+fmtDate(d);
  if(d===localDaysAgo(1))return 'вчера, '+fmtDate(d);
  return fmtDate(d);
}

function pickupTwinText(t){
  const c=(S.couriers||[]).find(x=>x.id===t.courier_id);
  const st=(S.statuses||[]).find(x=>x.id===t.status_id);
  const bits=['заказов: '+(parseInt(t.orders||'0',10)||0)];
  if(c&&c.fio)bits.unshift('курьер: '+c.fio);
  if(st&&st.name)bits.push('статус: '+st.name);
  if(t.partner_id)bits.push('создана партнёром по QR');
  if(t.auto_created)bits.push('создана автоматом');
  if(t.ai_created)bits.push('создана ассистентом WhatsApp');
  if(t.client_created)bits.push('вызов курьера клиентом (приложение / сайт)');
  return 'Заявка на «'+(t.name||'')+'» на '+pickupDayWhen(t.pickup_date)+' уже есть.\n\n'
    +bits.join(' · ')+'\n\n'
    +'На одного партнёра в день создаётся одна заявка. Добавьте заказы в существующую '
    +'или выберите другую дату.';
}

/* Во вкладке «Барахолка» в карточке забора предлагаем только партнёров с пометкой.
   В остальных заявках список прежний — весь справочник. */
function pickupNamePartners(){
  const all=S.partners||[];
  if(pf.bar||pickupBarOnly()) return all.filter(pt=>pt&&pt.is_baraholka);
  return all;
}
function pickupPartnerOptionsHtml(){
  return pickupNamePartners().map(pt=>`<option value="${esc(pt.name)}">`).join('');
}
function pickupPartnerFromName(nm){
  const pool=pickupNamePartners();
  const k=normName(stripQuotes(nm));
  if(!k) return null;
  const exact=pool.find(p=>normName(stripQuotes(p.name))===k);
  if(exact) return exact;
  let best=null;
  pool.forEach(p=>{
    const pk=normName(stripQuotes(p.name));
    if(pk.length<NAME_PREFIX_MIN) return;
    if(k!==pk&&!k.startsWith(pk+' ')) return;
    if(!best||pk.length>normName(stripQuotes(best.name)).length) best=p;
  });
  return best;
}
function pickupModal(id,readonly){
  const p=id?S.pickups.find(x=>x.id===id):null;
  const today=pickupFormDate();
  const base=p||{pickup_date:today,city_id:'',name:'',address:'',phone:'',district_id:'',courier_id:'',orders:'',sales_id:'',processor_id:'',give_packets:false,give_invoices:false,pack_size:'',status_id:(S.statuses[0]?S.statuses[0].id:'')};
  const ro=readonly||!can("pickups","edit");
  // если есть несохранённый черновик для этой заявки — подставляем его (только при редактировании)
  const draft=!ro?pickupDrafts[pickupDraftKey(id)]:null;
  const d=draft?Object.assign({},base,draft):base;
  const hasDraft=!!draft;
  const dOpts=cid=>districtsOf('pickup',cid,d.district_id);
  const cOpts=(cid,keepId)=>pickupCourierChoices(cid,keepId);
  const dis=ro?'disabled':'';
  // Новая карточка на вкладке «Барахолка» без города и района: их там не заполняют.
  // Ниязу и менеджеру Барахолки курьер — только своя группа, остальным список не сужается по городу.
  const barNew=!id&&(pf.bar||pickupBarOnly());
  showModal(id?(ro?'Карточка забора':'Карточка забора'):'Новая карточка забора',`
    ${hasDraft?'<div style="background:#fdf3d6;border:1px solid #e3cf9c;color:#8a5a12;border-radius:10px;padding:9px 12px;margin-bottom:14px;font-size:13px">📝 Восстановлены несохранённые данные. Нажмите «Сохранить», чтобы записать их, или измените.</div>':''}
    <div class="grid2">
      <div class="field"><label>Дата</label><input type="date" id="m_date" value="${esc(d.pickup_date||'')}" ${dis}></div>
      ${barNew?'':`<div class="field"><label>Город</label><select id="m_city" ${dis}><option value="">—</option>${S.cities.map(c=>`<option value="${c.id}" ${d.city_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>`}
      <div class="field full"><label>Наименование (партнёр)</label><input id="m_name" list="plist" value="${esc(d.name)}" ${dis} autocomplete="off"><datalist id="plist">${pickupPartnerOptionsHtml()}</datalist></div>
      <div class="field full"><label>Адрес <span style="color:var(--muted);font-weight:400;font-size:11px">(откуда забираем)</span></label><input id="m_address" value="${esc(d.address)}" ${dis}></div>
      <div class="field full" id="m_delivery_addr_field" style="${isFizlicoName(d.name)?'':'display:none'}"><label>Адрес доставки <span style="color:var(--muted);font-weight:400;font-size:11px">(куда везём — подставится в заказы из этой заявки)</span></label><input id="m_delivery_addr" value="${esc(d.delivery_address||'')}" ${dis}></div>
      <div class="field"><label>Номер телефона</label><input id="m_phone" inputmode="numeric" ${dis}></div>
      ${barNew?'':`<div class="field"><label>Район</label><select id="m_district" ${dis}><option value="">—</option>${dOpts(d.city_id).map(x=>`<option value="${x.id}" ${d.district_id===x.id?'selected':''}>${esc(x.name)}</option>`).join('')}</select></div>`}
      <div class="field"><label>Курьер <span style="color:var(--rust)">*</span></label><select id="m_courier" ${dis}><option value="">— выберите курьера —</option>${cOpts(barNew?'':d.city_id,d.courier_id).map(x=>`<option value="${x.id}" ${d.courier_id===x.id?'selected':''}>${esc(x.fio)}</option>`).join('')}</select></div>
      <div class="field"><label>Менеджер по продажам</label><select id="m_sales" ${dis}><option value="">—</option>${S.sales.map(s=>`<option value="${s.id}" ${d.sales_id===s.id?'selected':''}>${esc(s.fio)}</option>`).join('')}</select></div>
      <div class="field"><label>Обработчик</label><select id="m_proc" ${dis}><option value="">—</option>${S.processors.map(s=>`<option value="${s.id}" ${d.processor_id===s.id?'selected':''}>${esc(s.fio)}</option>`).join('')}</select></div>
      <div class="field">
        <label style="margin-bottom:6px">Для партнёра</label>
        <label class="chk-line"><input type="checkbox" id="m_packets" ${d.give_packets?'checked':''} ${dis}> Пакеты для партнёра</label>
        <label class="chk-line"><input type="checkbox" id="m_invoices" ${d.give_invoices?'checked':''} ${dis}> Накладные для партнёра</label>
        ${packSizeReady()?`<input type="hidden" id="m_pack" value="${esc(packSizeList(d.pack_size).join(', '))}">
        <div class="pack-sizes"><span>Размеры пакетов:</span>${PACK_SIZES.map(s=>`<label class="chk-line"><input type="checkbox" class="m-packsz" data-sz="${s}" ${packSizeList(d.pack_size).includes(s)?'checked':''} ${dis}> ${s}</label>`).join('')}</div>`:''}
      </div>
    </div>`,
    ro?null:async()=>{
      const name=val('m_name').trim();if(!name){toast('Укажите наименование');return false;}
      if(!val('m_courier')){toast('Выберите курьера');const cf=$('m_courier');if(cf){cf.focus();cf.style.borderColor='var(--rust)';}return false;}
      /* ОДНА ЗАЯВКА НА ПАРТНЁРА В ДЕНЬ. У СУЩЕСТВУЮЩЕЙ заявки проверяем, только если
         имя или дату РЕАЛЬНО меняли: иначе пара дублей, которая уже накопилась в базе,
         сделала бы обе карточки несохраняемыми — и поправить их стало бы нечем.
         Та же осторожность, что в запрете дубля трека (db/42). */
      const pdate=val('m_date')||null;
      const keyChanged=!p||pickupDayKey(p.name)!==pickupDayKey(name)||(p.pickup_date||'')!==(pdate||'');
      if(keyChanged){
        const twin=await pickupDayTwin(name,pdate,id);
        if(twin){
          alert(pickupTwinText(twin));
          const df=$('m_date');if(df)df.style.borderColor='var(--rust)';
          return false;
        }
      }
      const prevStatus=p?(p.status_id||''):'';
      // статус: у новой заявки — «Новый»; у существующей — сохраняем текущий
      const newStatus=p?(p.status_id||defaultPickupStatusId()):defaultPickupStatusId();
      // У новой заявки Барахолки поля «Город» нет — берём город из карточки партнёра. Без него
      // заявка жила без города и её заказы считались над фильтром «другими» (09.12.2026).
      let cityId=$('m_city')?(val('m_city')||null):(p?(p.city_id||null):null);
      if(!cityId){const ptc=(typeof findPartnerByNameLoose==='function')?findPartnerByNameLoose(name):null;if(ptc&&ptc.city_id)cityId=ptc.city_id;}
      const row={pickup_date:val('m_date')||null,city_id:cityId,name,address:val('m_address').trim(),
        delivery_address:$('m_delivery_addr')?(val('m_delivery_addr').trim()||null):null,
        phone:phoneVal('m_phone'),district_id:val('m_district')||null,courier_id:val('m_courier')||null,
        orders:(p?(parseInt(p.orders||'0',10)||0):0),sales_id:val('m_sales')||null,processor_id:val('m_proc')||null,
        give_packets:$('m_packets')?$('m_packets').checked:false,
        ...($('m_pack')?{pack_size:val('m_pack')||null}:{}),
        give_invoices:$('m_invoices')?$('m_invoices').checked:false,
        status_id:newStatus||null};
      let hist=p&&Array.isArray(p.status_history)?p.status_history.slice():[];
      if(newStatus&&newStatus!==prevStatus){row.status_at=new Date().toISOString();hist.push({statusId:newStatus,at:row.status_at});}
      row.status_history=hist;
      if(id){const before=Object.assign({},p);const u=await dbUpdate('pickups',id,row);if(!u)return false;Object.assign(p,u);
        await logAction('update','pickups',{entity_id:p.id,entity_label:pickupLabel(p),changes:buildChanges(before,p)});
        // Город поправили у заявки — предлагаем перенести и её заказы (см. ниже).
        if(before.city_id!==row.city_id)await pickupCitySyncOrders(p,before.city_id);
        // Уведомление курьеру — только когда заявку НА НЕГО назначили: сохранение карточки
        // по другой причине не должно звенеть у него в телефоне (js/20-push.js).
        if(row.courier_id&&before.courier_id!==row.courier_id&&typeof pushPickupAssigned==='function')pushPickupAssigned(p);}
      else{const u=await dbInsert('pickups',row);if(!u)return false;S.pickups.unshift(u);
        await logAction('create','pickups',{entity_id:u.id,entity_label:pickupLabel(u)});
        if(u.courier_id&&typeof pushPickupAssigned==='function')pushPickupAssigned(u);
        // если заявка создалась на дату вне текущего фильтра (например, после 18:00 дата ушла на
        // завтра, а список сейчас показывает только сегодня) — расширяем фильтр, чтобы её сразу увидеть
        const ud=(u.pickup_date||'').slice(0,10);
        if(ud){
          if(pf.dateFrom&&ud<pf.dateFrom)pf.dateFrom=ud;
          if(pf.dateTo&&ud>pf.dateTo)pf.dateTo=ud;
        }
        if(pf.qr&&!u.partner_id)pf.qr=false; // иначе заявка сотрудника не попадёт под фильтр «только от партнёров»
      }
      delete pickupDrafts[pickupDraftKey(id)]; // сохранили — черновик больше не нужен
      toast(id?'Сохранено':'Карточка создана');renderPickups();return true;
    },{readonly:ro,clearBtn:ro?null:(ov)=>{
      // очистить все поля кроме даты
      ['m_name','m_address'].forEach(fid=>{const el=$(fid);if(el)el.value='';});
      ['m_city','m_district','m_courier','m_sales','m_proc','m_pack'].forEach(fid=>{const el=$(fid);if(el)el.value='';});
      document.querySelectorAll('.m-packsz').forEach(b=>b.checked=false);
      // телефон
      const ph=$('m_phone');if(ph){ph.value='';ph.dataset.phone='';}
      // сбросить подсветку обязательных полей
      const cf=$('m_courier');if(cf)cf.style.borderColor='';
      // очистить черновик
      delete pickupDrafts[pickupDraftKey(id)];
      const nameEl=$('m_name');if(nameEl)nameEl.focus();
      toast('Поля очищены');
    }});
  attachPhone('m_phone',d.phone);
  if(pickupBarOnly())ensureBarPickupCrew().then(()=>fillPickupCourierSelect(d.courier_id)).catch(()=>{});
  // если справочник партнёров ещё не успел прогрузиться на момент открытия формы (например, окно
  // открыли сразу после входа) — список поиска остался бы пустым и сам не обновился без перезагрузки
  // страницы. Подстраховка: подгружаем партнёров в фоне и обновляем список поиска на лету.
  if(!S.partners||!S.partners.length){
    dbList('partners',{order:'name'}).then(fresh=>{
      if(fresh&&fresh.length){
        S.partners=fresh;
        const dl=$('plist');if(dl)dl.innerHTML=pickupPartnerOptionsHtml();
      }
    }).catch(()=>{});
  }
  if(!ro){
    // автозапоминание: при любом изменении поля пишем черновик (не теряется при закрытии)
    const saveDraft=()=>{pickupDrafts[pickupDraftKey(id)]=readPickupForm();};
    ['m_date','m_city','m_name','m_address','m_phone','m_district','m_courier','m_sales','m_proc','m_pack','m_packets','m_invoices'].forEach(fid=>{
      const el=$(fid);if(el){el.addEventListener('input',saveDraft);el.addEventListener('change',saveDraft);}
    });
    // Размер пакета и галочка «Пакеты для партнёра» — об ОДНОМ И ТОМ ЖЕ, и расходиться
    // им нельзя: выбрали размер — значит пакеты нужны; сняли галочку — значит не нужны.
    // Иначе в карточке стояло бы «пакеты не нужны · размер M», а курьер вёз бы по второму.
    const packSel=$('m_pack'),packChk=$('m_packets');
    if(packSel&&packChk){
      const boxes=[...document.querySelectorAll('.m-packsz')];
      boxes.forEach(b=>b.addEventListener('change',()=>{packSel.value=boxes.filter(x=>x.checked).map(x=>x.dataset.sz).join(', ');packSel.dispatchEvent(new Event('change'));}));
      packSel.addEventListener('change',()=>{if(packSel.value&&!packChk.checked){packChk.checked=true;saveDraft();}});
      packChk.addEventListener('change',()=>{if(!packChk.checked&&packSel.value){packSel.value='';boxes.forEach(b=>b.checked=false);saveDraft();}});
    }
    const cs=$('m_city');
    if(cs)cs.onchange=()=>{const cid=cs.value;
      const dist=$('m_district');
      if(dist)dist.innerHTML='<option value="">—</option>'+dOpts(cid).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join('');
      const keep=$('m_courier').value;
      $('m_courier').innerHTML='<option value="">— выберите курьера —</option>'+cOpts(cid,keep).map(x=>`<option value="${x.id}" ${x.id===keep?'selected':''}>${esc(x.fio)}</option>`).join('');saveDraft();};
    $('m_name').onchange=e=>{const pt=(pf.bar||pickupBarOnly())?pickupPartnerFromName(e.target.value):findPartnerByNameLoose(e.target.value);if(pt){
      if(pt.address)$('m_address').value=pt.address;
      if(pt.phone){const el=$('m_phone');el.dataset.phone=phoneStored(pt.phone);el.value=fmt10(phoneStored(pt.phone));}
      if(cs&&pt.city_id){cs.value=pt.city_id;cs.onchange();}
      const dist=$('m_district');
      if(dist&&pt.district_id)dist.value=pt.district_id;
      if(pt.sales_id)$('m_sales').value=pt.sales_id;
      if(pt.processor_id)$('m_proc').value=pt.processor_id;}
      const deliveryField=$('m_delivery_addr_field');
      if(deliveryField)deliveryField.style.display=isFizlicoName(e.target.value)?'':'none';
      saveDraft();};
    $('m_name').addEventListener('input',e=>{
      const deliveryField=$('m_delivery_addr_field');
      if(deliveryField)deliveryField.style.display=isFizlicoName(e.target.value)?'':'none';
    });
    // на случай, если поле уже что-то содержит при открытии (существующая заявка) — проверяем сразу
    if($('m_delivery_addr_field'))$('m_delivery_addr_field').style.display=isFizlicoName(val('m_name'))?'':'none';
  }
}