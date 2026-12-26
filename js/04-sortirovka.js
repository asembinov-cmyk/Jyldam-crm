
/* ================= МОДУЛЬ: СОРТИРОВКА ================= */
// кладовщик фотографирует накладную посылки (штрих-кодов на них нет — только рукописный/печатный
// текст) → ИИ распознаёт ФИО/адрес/телефон получателя → ищем среди СЕГОДНЯШНИХ ещё не
// отсортированных заказов лучшее совпадение → показываем город крупно + тип доставки → кладовщик
// подтверждает («Принял») — заказ помечается отсортированным. Так склад может начинать сортировку
// по городам сразу по мере поступления заказов, не дожидаясь, пока все «забивальщики» закончат
// вносить данные, и без отдельного реестра-выгрузки в Excel.
let sortingDate=null; // выбранная дата для просмотра/сортировки — по умолчанию сегодня
let sortingListFilter='all'; // 'all'|'sorted'|'unsorted' — фильтр статуса в списке заказов
let sortingListDelivery=''; // ''|'courier'|'mail' — фильтр типа доставки в списке заказов
let sortingListCourier='';  // id курьера-заборщика; '' — все, '-' — заявки без курьера
// КТО ПРИВЁЗ ЗАКАЗ. В самом заказе этого нет: курьер назначается на ЗАЯВКУ на забор
// (`pickups.courier_id`), а заказ ссылается на заявку (`orders.pickup_id`). Поэтому идём
// через заявку. Не путать с `order_courier_id` — это курьер, который заказ РАЗВЕЗЁТ.
function sortingPickupCourierId(o){
  if(!o||!o.pickup_id)return '';
  const p=(S.pickups||[]).find(x=>x.id===o.pickup_id);
  return (p&&p.courier_id)||'';
}
// Список курьеров для фильтра собирается ИЗ ЗАКАЗОВ ЭТОГО ДНЯ, а не из справочника по городу
// сотрудника. Так «Астана видит астанинских, Алматы — алматинских» получается само: заказы
// кладовщику уже отфильтрованы по его складу (`sortingPool`/`cityFilter`).
//
// Фильтровать сам справочник по `couriers.city_id` было бы ошибкой: заказы, забранные в
// ТАЛДЫКОРГАНЕ, физически привозят на склад Алматы (`sortingCityId`), а у того курьера в
// карточке стоит Талдыкорган — он исчез бы из фильтра, хотя его заказы в списке есть.
/* СКОЛЬКО ЗАКАЗОВ ЗА НИМ — ПРЯМО В СПИСКЕ (19.10.2026). Вопрос владельца: «в Сортировке
   Астане почему-то попадается алматинский курьер, почему?». Код тут ни при чём — список
   собран из заказов, которые человек видит, — но по одному имени этого не объяснить. Число
   рядом отвечает сразу: курьер здесь потому, что за ним N заказов в этом списке, и его можно
   выбрать и посмотреть какие.

   ГОРОД В ИМЕНИ — ЭТО ПРОСТО ТЕКСТ. «Шакиров Еркегали (Алматы)» — так набрано поле ФИО в
   справочнике курьеров (видно по разнобою в скобках: «Асет ( Астана )», «Бабаев Ерлан
   ( Астана)»). К городу заказа он отношения не имеет, и фильтровать по нему нельзя. */
function sortingCourierOptions(dayOrders){
  const cnt={};
  (dayOrders||[]).forEach(o=>{const id=sortingPickupCourierId(o)||'-';cnt[id]=(cnt[id]||0)+1;});
  const ids=[...new Set((dayOrders||[]).map(sortingPickupCourierId))];
  // Выбранный курьер мог остаться с прошлого дня, а сегодня у него заказов нет. Тогда в
  // списке его нет, выбор не виден, а таблица пуста — выглядит как поломка. Сбрасываем.
  if(sortingListCourier&&sortingListCourier!=='-'&&!ids.includes(sortingListCourier))sortingListCourier='';
  if(sortingListCourier==='-'&&!ids.some(x=>!x))sortingListCourier='';
  const named=ids.filter(Boolean)
    .map(id=>({id,fio:courierName(id),n:cnt[id]||0}))
    .sort((a,b)=>(a.fio||'').localeCompare(b.fio||'','ru'));
  return {named,hasEmpty:ids.some(x=>!x),noneCount:cnt['-']||0,total:(dayOrders||[]).length};
}
// Панель печати бланков свёрнута при каждом заходе в раздел: нужна она не всем и не всегда,
// а занимает место над списком, ради которого в раздел и приходят. Состояние живёт в памяти
// вкладки — раскрыли на время, ушли и вернулись, снова свёрнуто (как таблицы в «Статистике»,
// раздел 8d). Сбрасывает его роутер по смене вкладки, а не сам раздел: внутри него
// перерисовка случается от фото и от Realtime, и там сворачивать нельзя — панель закрывалась
// бы прямо под руками.
let sortPrintOpen=false;
let sortingListSearch=''; // текст поиска по ФИО/телефону/номеру в списке заказов
let sortListPage=1; // текущая страница (компьютерная пагинация)
let sortListPerPage=50; // заказов на странице (компьютер)
let sortListMobileLimit=20; // сколько показано на мобиле («показать ещё») — то же число, что MOBILE_STEP (она объявлена ниже по файлу, поэтому не ссылаемся на неё здесь напрямую)
// применяет фильтр статуса и поиск к списку — используется и для подсчёта, и для построения страницы
function sortingListFiltered(processed){
  let rows=[...processed];
  if(sortingListFilter==='sorted')rows=rows.filter(o=>o.sorted_at);
  else if(sortingListFilter==='unsorted')rows=rows.filter(o=>!o.sorted_at);
  // Тип доставки: курьерская развозится по городу, почтовая уходит в Казпочту — на складе
  // это разные стопки, и список удобно сузить до одной.
  if(sortingListDelivery==='courier')rows=rows.filter(o=>isCourierDelivery(o.delivery_id));
  else if(sortingListDelivery==='mail')rows=rows.filter(o=>o.delivery_id&&!isCourierDelivery(o.delivery_id));
  // '-' — «курьер не назначен»: пустую строку в <option value> не отличить от «все курьеры»,
  // а такие заказы спрашивают отдельно — по ним не видно, кто привёз посылку.
  if(sortingListCourier==='-')rows=rows.filter(o=>!sortingPickupCourierId(o));
  else if(sortingListCourier)rows=rows.filter(o=>sortingPickupCourierId(o)===sortingListCourier);
  const q=sortingListSearch.trim().toLowerCase();
  if(q){
    const qDigits=q.replace(/\D/g,'');
    rows=rows.filter(o=>
      (o.client||'').toLowerCase().includes(q)
      ||(o.code||'').toLowerCase().includes(q)
      ||sortingDestText(o).toLowerCase().includes(q)   // по городу назначения тоже
      ||sortingGoodsText(o).toLowerCase().includes(q)  // и по товару из состава
      ||(qDigits&&(o.phone||'').includes(qDigits)) // цифры сравниваем только если в запросе реально есть цифры
    );
  }
  rows.sort((a,b)=>(a.client||'').localeCompare(b.client||''));
  return rows;
}
/* КУДА ОТПРАВИТЬ — В САМОМ СПИСКЕ (жалоба владельца 01.12.2026: «кладовщики не видят город,
   куда отправить»). Город назначения показывался только в окне после фото или ввода ID;
   в списке заказов его не было вовсе — а заказы из чата принимают именно по списку.
   Курьерский заказ — город из «Курьерских городов», почтовый — индекс (посылку ведёт он)
   и город, если указан. Пусто — так и пишем красным: класть такую посылку некуда. */
// Состав заказа (просьба владельца 01.12.2026: «в сортировке тоже добавь состав»). Считает
// его карточка заказа (js/11): позиции из wh_order_items, а если их нет — из комментария.
// Колонка видна, только когда хоть у одного заказа дня состав есть (класс has-goods на
// таблице): у обычных заказов заборов его не бывает, и столбец стоял бы пустым.
function sortingGoodsText(o){
  try{return typeof orderGoodsText==='function'?(orderGoodsText(o)||''):'';}catch(e){return '';}
}
function sortingDestText(o){
  if(isCourierDelivery(o.delivery_id)){const n=o.courier_city_id?courierCityName(o.courier_city_id):'';return n&&n!=='—'?n:'';}
  let city=o.city_id?(cityName(o.city_id)||''):'';if(city==='—')city='';
  const idx=String(o.index||'').trim();
  return [city,idx?('индекс '+idx):''].filter(Boolean).join(' · ');
}
function sortingDestHtml(o){
  const t=sortingDestText(o);
  if(t)return `<b class="sort-dest">${esc(t)}</b>`;
  return `<span class="sort-dest none">${isCourierDelivery(o.delivery_id)?'город не указан':'индекс не указан'}</span>`;
}
function sortingListRowHtml(o){
  const isS=!!o.sorted_at;
  const courier=isCourierDelivery(o.delivery_id);
  return `<tr class="open" data-sortrow="${o.id}" style="cursor:pointer;background:${isS?'rgba(46,125,50,0.12)':'rgba(192,57,43,0.10)'}">
    <td data-label="ФИО">${esc(o.client||'—')}</td>
    <td data-label="Телефон">${o.phone?phoneLink(o.phone):'—'}</td>
    <td data-label="Тип доставки">${courier?'🚚 Курьер':'📮 Почта'}</td>
    <td data-label="Куда">${sortingDestHtml(o)}</td>
    <td data-label="Адрес">${esc(o.address||'—')}</td>
    <td data-label="Состав" class="sort-goods-col${sortingGoodsText(o)?'':' none'}">${sortingGoodsText(o)?`<span class="order-goods">${esc(sortingGoodsText(o))}</span>`:'—'}</td>
    <td data-label="№ заказа" style="font-family:monospace">${esc(o.code||'')}</td>
    <td data-label="Курьер привёз">${(()=>{const cid=sortingPickupCourierId(o);
      return cid?`<span class="pill moss">${esc(courierName(cid))}</span>`
        :'<span style="color:var(--muted)">не назначен</span>';})()}</td>
    <td data-label="Кто принял">${isS
      ? `✅ Принят<small class="cell-time">${esc(o.sorted_by_name||'кто — не записано')}</small><small class="cell-time">${esc(fmtDateTime(o.sorted_at))}</small>`
      : '🔴 Не принят'}</td>
  </tr>`;
}
// перерисовывает только тело таблицы + пагинацию под ней (не всю страницу) — используется при
// вводе в поиск/смене фильтра/странице, чтобы курсор в поле поиска не сбрасывался
function renderSortListOnly(){
  const tbody=document.querySelector('#sortListTbody');if(!tbody)return;
  const myCity=S.me&&S.me.city_id;
  const cityFilter=o=>sortingCityId(o)===myCity;
  const dayOrders=mainOrders().filter(o=>sortingOrderDay(o)===sortingDate&&(!myCity||cityFilter(o)));
  const processed=dayOrders.filter(orderIsProcessed);
  const filtered=sortingListFiltered(processed);
  const mobile=isMobileView();
  let rows;
  if(mobile){
    rows=filtered.slice(0,sortListMobileLimit);
  }else{
    const totalPages=Math.max(1,Math.ceil(filtered.length/sortListPerPage));
    if(sortListPage>totalPages)sortListPage=totalPages;
    const startIdx=(sortListPage-1)*sortListPerPage;
    rows=filtered.slice(startIdx,startIdx+sortListPerPage);
  }
  tbody.innerHTML=rows.length?rows.map(sortingListRowHtml).join(''):'<tr><td colspan="9"><div class="empty" style="padding:20px">Заказов нет</div></td></tr>';
  const goodsTbl=tbody.closest('table');if(goodsTbl)goodsTbl.classList.toggle('has-goods',processed.some(o=>sortingGoodsText(o)));
  bindSortRowClicks();
  renderSortListFooter(filtered,mobile);
}
// подпись/пагинация под таблицей — компьютер: плавающая панель (как везде), мобиле: «показать ещё»
function renderSortListFooter(filtered,mobile){
  const old=$('sortListMoreWrap');if(old)old.remove();
  if(mobile){
    removeSortListPager();
    const shown=Math.min(sortListMobileLimit,filtered.length);
    const wrap=document.createElement('div');wrap.id='sortListMoreWrap';
    if(shown<filtered.length){
      wrap.innerHTML=`<button class="btn ghost show-more" id="sortListMoreBtn">Показать ещё (${filtered.length-shown})</button>
        <div class="list-count">Показано ${shown} из ${filtered.length}</div>`;
    }else{
      wrap.innerHTML=`<div class="list-count">Показано ${shown} из ${filtered.length}</div>`;
    }
    const tbl=document.querySelector('#sortListTbody');
    if(tbl)tbl.closest('.table-scroll').insertAdjacentElement('afterend',wrap);
    const moreBtn=$('sortListMoreBtn');
    if(moreBtn)moreBtn.onclick=()=>{sortListMobileLimit+=MOBILE_STEP;renderSortListOnly();};
  }else{
    const totalPages=Math.max(1,Math.ceil(filtered.length/sortListPerPage));
    const startIdx=(sortListPage-1)*sortListPerPage;
    const shownCount=Math.min(sortListPerPage,filtered.length-startIdx);
    renderSortListPager(filtered.length,totalPages,startIdx,Math.max(0,shownCount));
  }
}
function removeSortListPager(){const ex=$('sortListPager');if(ex)ex.remove();
  const m=$('main');if(m&&!$('ordersPager')&&!$('pickupsPager')&&!$('inboundPager')&&!$('whProdPager'))m.classList.remove('has-pager');}
function renderSortListPager(total,totalPages,startIdx,shownCount){
  removeSortListPager();
  if(!total)return;
  // Если всё уместилось на одной странице, панель не нужна: листать нечего, а выбор
  // «сколько на странице» на коротком списке ничего не меняет. Зато панель висит
  // поверх содержимого: она прикреплена к низу экрана, и на списке из пяти строк
  // закрывала их целиком — это и было видно на складе.
  if(totalPages<=1)return;
  const from=startIdx+1, to=startIdx+shownCount;
  const bar=document.createElement('div');
  bar.id='sortListPager';bar.className='orders-pager';
  {const m=$('main');if(m)m.classList.add('has-pager');}
  bar.innerHTML=`
    <div class="op-info">Показаны <b>${from}–${to}</b> из <b>${total}</b></div>
    <div class="op-perpage">
      <span>На странице:</span>
      <div class="op-pp-wrap">
        <button class="op-btn op-pp-btn" id="slPerPageBtn">${sortListPerPage} ▾</button>
        <div class="op-pp-menu" id="slPerPageMenu" style="display:none">
          ${ORDERS_PAGE_SIZES.map(s=>`<button class="op-pp-item ${s===sortListPerPage?'active':''}" data-slpp="${s}">${s}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="op-nav">
      <button class="op-btn" data-slpage="first" ${sortListPage<=1?'disabled':''} title="В начало">«</button>
      <button class="op-btn" data-slpage="prev" ${sortListPage<=1?'disabled':''}>‹ Назад</button>
      <span class="op-page">Стр. ${sortListPage} / ${totalPages}</span>
      <button class="op-btn" data-slpage="next" ${sortListPage>=totalPages?'disabled':''}>Вперёд ›</button>
      <button class="op-btn" data-slpage="last" ${sortListPage>=totalPages?'disabled':''} title="В конец">»</button>
    </div>`;
  document.body.appendChild(bar);
  const ppBtn=bar.querySelector('#slPerPageBtn'), ppMenu=bar.querySelector('#slPerPageMenu');
  if(ppBtn)ppBtn.onclick=e=>{e.stopPropagation();ppMenu.style.display=ppMenu.style.display==='none'?'flex':'none';};
  bar.querySelectorAll('[data-slpp]').forEach(b=>b.onclick=()=>{
    sortListPerPage=parseInt(b.dataset.slpp,10)||50;sortListPage=1;renderSortListOnly();
  });
  bar.querySelectorAll('[data-slpage]').forEach(b=>b.onclick=()=>{
    const totalPagesNow=Math.max(1,Math.ceil(total/sortListPerPage));
    if(b.dataset.slpage==='first')sortListPage=1;
    else if(b.dataset.slpage==='prev')sortListPage=Math.max(1,sortListPage-1);
    else if(b.dataset.slpage==='next')sortListPage=Math.min(totalPagesNow,sortListPage+1);
    else if(b.dataset.slpage==='last')sortListPage=totalPagesNow;
    renderSortListOnly();
  });
}
function renderSorting(){
  if(!sortingDate)sortingDate=localToday();
  // если у сотрудника в карточке указан город («Упаковщик Алматы» и т.п.) — видит только заказы
  // в этот город; если город не указан (админ, общий доступ) — видит все города, как раньше
  const myCity=S.me&&S.me.city_id;
  const cityFilter=o=>sortingCityId(o)===myCity;
  const dayOrders=mainOrders().filter(o=>sortingOrderDay(o)===sortingDate&&(!myCity||cityFilter(o)));
  // «обработан» — менеджер уже внёс данные получателя И определился с типом доставки (курьер/почта).
  // Заказы, которые только созданы «пустышкой» по заявке (ждут забивки), кладовщику пока не нужны —
  // тип доставки во время забивки ещё может поменяться, показывать их рано.
  const processed=dayOrders.filter(orderIsProcessed);
  const total=processed.length;
  const notProcessed=dayOrders.length-total;
  const sorted=processed.filter(o=>o.sorted_at).length;
  const left=total-sorted;
  // (21.12.2026, просьба Мираса) «Курьерских»/«Почтовых» — только ПРИНЯТЫЕ складом; что ещё не приняли,
  // висит отдельно в «Не принято складом». Незаполненные менеджером (ждут забивки) — мелкой строкой под ним.
  const courierCnt=processed.filter(o=>o.sorted_at&&isCourierDelivery(o.delivery_id)).length;
  const mailCnt=sorted-courierCnt;
  const leftCour=processed.filter(o=>!o.sorted_at&&isCourierDelivery(o.delivery_id)).length;
  const isToday=sortingDate===localToday();
  const labelQueue=processed.filter(labelNeedsPrint);
  const labelNoIp=processed.filter(o=>labelWaitsIp(o)===true).length;
  const waybillQueue=processed.filter(waybillNeedsPrint);
  // для админа (город не задан) — разбивка по городам: сколько заказов в каждом, сколько принято
  // Разбивка по городам — только тем, у кого город не задан (админ, общий доступ):
  // кладовщик и так видит один свой склад, строка про чужой город ему не нужна.
  let cityRowsHtml='';
  if(!myCity){
    const byCity={};
    processed.forEach(o=>{
      const cid=sortingCityId(o);const nm=cid?cityName(cid):'Без города';
      if(!byCity[nm])byCity[nm]={total:0,sorted:0};
      byCity[nm].total++;if(o.sorted_at)byCity[nm].sorted++;
    });
    const entries=Object.entries(byCity).sort((a,b)=>b[1].total-a[1].total);
    cityRowsHtml=entries.length
      ? entries.map(([nm,c])=>`<div class="sc-row">
          <span class="sc-city">${esc(nm)}</span>
          <span class="sc-n" title="Заказов">${c.total}</span>
          <span class="sc-n sc-ok" title="Принято">${c.sorted}</span>
          <span class="sc-n sc-left" title="Осталось">${c.total-c.sorted}</span>
        </div>`).join('')
      : '<div class="sc-empty">За этот день заказов нет</div>';
  }

  $('main').innerHTML=`
    <div class="sort-hero">
      <div class="sh-left">
        <h1>Сортировка</h1>
        <p>Отсканируйте накладную — подскажем, в какой она город${myCity?` · склад ${esc(cityName(myCity))}`:''}</p>
        <label class="sh-scan">
          <svg viewBox="0 0 24 24" fill="none" width="20" height="20"><path d="M4 8V6a2 2 0 012-2h2M18 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M6 20H4a2 2 0 01-2-2v-2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><rect x="7" y="8" width="10" height="8" rx="1.5" stroke="currentColor" stroke-width="1.8"/></svg>
          Сканировать накладную
          <input type="file" accept="image/*" capture="environment" id="sortPhotoInput">
        </label>
        <div class="sh-code">
          <input id="sortCodeInput" type="text" inputmode="numeric" autocomplete="off" maxlength="9" placeholder="или ID с пакета — 7 цифр">
          <button type="button" class="btn" id="sortCodeGo">Найти</button>
        </div>
      </div>
      <div class="sh-nums">
        <div><b>${total}</b><span>заказов${isToday?' сегодня':''}</span></div>
        <div><b class="ok">${sorted}</b><span>принято</span></div>
        <div><b>${left}</b><span>осталось</span></div>
      </div>
    </div>
    <div id="sortResult"></div>
    <div class="sort-chips">
      <div class="sort-chip"><span>🚚 Курьерских</span><b>${courierCnt}</b></div>
      <div class="sort-chip"><span>📮 Почтовых</span><b>${mailCnt}</b></div>
      <div class="sort-chip" title="Курьерских ${leftCour}, почтовых ${left-leftCour}${notProcessed?` · ещё ${notProcessed} без данных (ждут забивки)`:''}"><span>Не принято складом${notProcessed?`<small style="display:block;font-size:12px">+${notProcessed} без данных</small>`:''}</span><b class="${left?'':'dim'}">${left}</b></div>
      <div class="sort-chip sort-chip-date">
        <span>Дата</span>
        <input type="date" id="sortDateFilter" value="${sortingDate}" max="${localToday()}">
        ${!isToday?'<button class="btn ghost sm" id="sortDateToday">Сегодня</button>':''}
      </div>
    </div>
    <div class="sort-two">
      ${cityRowsHtml?`<div class="sort-card sort-cities">
        <div class="sc-head"><h2>По городам</h2><span class="sc-legend">заказов · принято · осталось</span></div>
        ${cityRowsHtml}
      </div>`:''}
    ${labelPrintPanelHtml(labelQueue,isToday,waybillQueue,labelNoIp)}
    </div>
    <div class="panel" style="margin-top:18px">
      <div class="panel-head"><h2>Список заказов</h2><span class="count">${total}</span></div>
      <p class="hint" style="margin:0 20px 10px;color:var(--muted)">Двойное нажатие по заказу открывает карточку: вес, штрих-код, отметка о приёмке.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;padding:0 20px 14px;align-items:center">
        <select id="sortListStatusFilter" style="min-width:220px;padding:10px 14px;font-size:15px;border-radius:10px;border:1px solid var(--line);flex:1 1 220px">
          <option value="all" ${sortingListFilter==='all'?'selected':''}>Все статусы</option>
          <option value="sorted" ${sortingListFilter==='sorted'?'selected':''}>✅ Принятые</option>
          <option value="unsorted" ${sortingListFilter==='unsorted'?'selected':''}>🔴 Непринятые</option>
        </select>
        <select id="sortListDeliveryFilter" style="min-width:200px;padding:10px 14px;font-size:15px;border-radius:10px;border:1px solid var(--line);flex:1 1 200px">
          <option value="" ${sortingListDelivery===''?'selected':''}>Все типы доставки</option>
          <option value="courier" ${sortingListDelivery==='courier'?'selected':''}>🚚 Курьерская</option>
          <option value="mail" ${sortingListDelivery==='mail'?'selected':''}>📮 Почтовая</option>
        </select>
        ${(()=>{const co=sortingCourierOptions(dayOrders);
          if(!co.named.length&&!co.hasEmpty)return '';
          return `<select id="sortListCourierFilter" style="min-width:200px;padding:10px 14px;font-size:15px;border-radius:10px;border:1px solid var(--line);flex:1 1 200px">
            <option value="">Курьер: все — ${co.total}</option>
            ${co.named.map(c=>`<option value="${c.id}" ${sortingListCourier===c.id?'selected':''}>${esc(c.fio)} — ${c.n}</option>`).join('')}
            ${co.hasEmpty?`<option value="-" ${sortingListCourier==='-'?'selected':''}>— курьер не назначен — ${co.noneCount}</option>`:''}
          </select>`;})()}
        <input id="sortListSearch" placeholder="Поиск: ФИО, номер или город…" value="${esc(sortingListSearch)}" style="flex:2 1 260px;min-width:260px;padding:10px 14px;font-size:15px;border-radius:10px;border:1px solid var(--line)">
      </div>
      <div class="table-scroll"><table class="resp-table sorting-tbl"><thead><tr>
        <th>ФИО</th><th>Телефон</th><th>Тип доставки</th><th>Куда</th><th>Адрес</th><th class="sort-goods-col">Состав</th><th>№ заказа</th><th>Курьер привёз</th><th>Кто принял</th>
      </tr></thead><tbody id="sortListTbody"></tbody></table></div>
    </div>`;
  const inp=$('sortPhotoInput');
  if(inp)inp.onchange=async e=>{
    const file=(inp.files||[])[0];if(!file)return;
    await handleSortPhoto(file);
    inp.value='';
  };
  const codeInp=$('sortCodeInput'),codeGo=$('sortCodeGo');
  if(codeInp&&codeGo){
    codeGo.onclick=()=>sortByCode(codeInp.value);
    codeInp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();sortByCode(codeInp.value);}};
  }
  const dateInp=$('sortDateFilter');
  if(dateInp)dateInp.onchange=()=>{if(dateInp.value){sortingDate=dateInp.value;sortListPage=1;sortListMobileLimit=MOBILE_STEP;renderSorting();}};
  const todayBtn=$('sortDateToday');
  if(todayBtn)todayBtn.onclick=()=>{sortingDate=localToday();sortListPage=1;sortListMobileLimit=MOBILE_STEP;renderSorting();};
  const statusFilterEl=$('sortListStatusFilter');
  if(statusFilterEl)statusFilterEl.onchange=()=>{sortingListFilter=statusFilterEl.value;sortListPage=1;sortListMobileLimit=MOBILE_STEP;renderSortListOnly();};
  const delFilterEl=$('sortListDeliveryFilter');
  if(delFilterEl)delFilterEl.onchange=()=>{sortingListDelivery=delFilterEl.value;sortListPage=1;sortListMobileLimit=MOBILE_STEP;renderSortListOnly();};
  const courFilterEl=$('sortListCourierFilter');
  if(courFilterEl)courFilterEl.onchange=()=>{sortingListCourier=courFilterEl.value;sortListPage=1;sortListMobileLimit=MOBILE_STEP;renderSortListOnly();};
  const searchEl=$('sortListSearch');
  if(searchEl){
    searchEl.oninput=()=>{sortingListSearch=searchEl.value;sortListPage=1;sortListMobileLimit=MOBILE_STEP;renderSortListOnly();};
    // курсор остаётся в поле при вводе — перерисовываем только таблицу, не весь экран
  }
  bindLabelPrintPanel(labelQueue,isToday,waybillQueue);
  renderSortListOnly();
}
// Двойное нажатие по строке открывает ту же карточку, что и после сканирования:
// вес, штрих-код, «Принял» либо «Снять отметку» — и «Отмена», если передумали.
//
// Одиночный клик статус больше НЕ переключает. Раньше переключал, и это мешало
// двум вещам: по случайному касанию в списке заказ менял статус, а окно подтверждения
// от первого клика не давало дойти до второго — двойное нажатие было бы невозможно.
function bindSortRowClicks(){
  // Двойное касание считает общий помощник bindDoubleTap (js/01-yadro.js): штатный dblclick
  // Safari на айфоне для строк таблицы отдаёт ненадёжно, на этом уже обожглись.
  document.querySelectorAll('[data-sortrow]').forEach(tr=>bindDoubleTap(tr,()=>{
    if(document.querySelector('.overlay'))return;   // карточка уже открыта
    const o=(S.orders||[]).find(x=>x.id===tr.dataset.sortrow);if(!o)return;
    openSortOrderModal(o,{});
  }));
}
// «обработан» ли заказ менеджером — есть ФИО получателя и определён тип доставки (курьер/почта).
// Пока это не так — заказ существует (по заявке), но данные ещё забивают, показывать его
// кладовщику рано (тип доставки, а с ним и город, может ещё поменяться).
/* ДЕНЬ ЗАКАЗА НА СКЛАДЕ. Обычный заказ — день, когда его завели (как было всегда). Заказ из
   чата WhatsApp (db/75) заводят ЗАРАНЕЕ: партнёр пишет в 15:00, а курьер заберёт посылку
   завтра. По дню создания он висел бы сегодня «не принятым» и пропал бы из завтрашнего
   списка — поэтому у него день забора. */
function sortingOrderDay(o){
  if(typeof orderFromChat==='function'&&orderFromChat(o)&&o.pickup_date)return String(o.pickup_date).slice(0,10);
  /* (17.12.2026) заказ, который завели раньше, а забрали позже (дату забора перенесли), стоит в дне ЗАБОРА:
     иначе склад искал бы его в дне создания и не видел. Дата забора раньше создания не берётся. */
  const cd=typeof localDay==='function'?localDay(o.created_at):(o.created_at||'').slice(0,10);
  const pd=o.pickup_date?String(o.pickup_date).slice(0,10):'';
  return pd&&pd>cd?pd:cd;
}
/* НОМЕР С ПАКЕТА (26.11.2026). Партнёр, который присылает заказы сообщением, пишет номер
   заказа на пакете от руки — бланка на таком пакете нет, фотографировать нечего. Кладовщик
   вводит номер и получает ту же карточку, что после сканирования: город, тип доставки, ФИО.
   ФИО В КАРТОЧКЕ — ЭТО СВЕРКА: одна неверно переписанная цифра открыла бы чужой заказ.
   Ищем сначала в памяти, потом в базе: заказ на завтра завели вчера, и в памяти вкладки его
   может не быть. */
async function sortByCode(raw){
  const code=String(raw||'').replace(/\D/g,'');
  const box=$('sortResult');
  if(code.length!==7){toast('ID заказа — 7 цифр');return;}
  let o=(S.orders||[]).find(x=>String(x.code)===code);
  if(!o){
    try{
      const {data,error}=await sb.from('orders').select('*').eq('code',code).limit(1);
      if(error)throw error;
      if(data&&data[0]){o=data[0];if(!(S.orders||[]).some(x=>x.id===o.id))S.orders.push(o);}
    }catch(e){toast('Не удалось найти заказ: '+String((e&&e.message)||e));return;}
  }
  const msg=(big,text)=>{if(box)box.innerHTML=`<div class="empty" style="padding:20px"><div class="big">${esc(big)}</div><div style="margin-top:8px;color:var(--muted);font-size:14px">${esc(text)}</div></div>`;};
  if(!o){msg('Заказ '+code+' не найден','Проверьте цифры на пакете. Если номер написан неразборчиво — найдите заказ в списке ниже по ФИО или телефону.');return;}
  if(isBaraholkaOrder(o)){msg('Заказ '+code+' — из Барахолки','Такие посылки на склад не привозят. Проверьте цифры на пакете.');return;}
  if(!orderIsProcessed(o)){msg('Заказ '+code+' ещё не заполнен',orderFromChat(o)?'Партнёр прислал не все данные: нет получателя или типа доставки. Куда класть посылку, пока неизвестно — недостающее запрашивает ассистент WhatsApp, диалог виден в «WhatsApp Ассистент».':'В нём нет получателя или типа доставки — куда его класть, пока неизвестно.');return;}
  const myCity=S.me&&S.me.city_id;
  if(myCity&&sortingCityId(o)!==myCity)toast('Внимание: заказ числится за другим складом — '+cityName(sortingCityId(o)));
  if(box)box.innerHTML='';
  const inp=$('sortCodeInput');if(inp)inp.value='';
  openSortOrderModal(o,{});
}
function orderIsProcessed(o){return !!(o.client&&o.client.trim())&&!!o.delivery_id;}
// город назначения заказа — курьерский берёт из courier_city_id, почтовый из city_id
function orderDestCityId(o){return isCourierDelivery(o.delivery_id)?o.courier_city_id:o.city_id;}
// для «Сортировки» город кладовщика сверяется с городом ЗАБОРА заказа (pickup_city_id) — то есть
// в какой склад физически привезли посылку, а не куда она в итоге едет (это отдельно, для показа
// кладовщику, см. orderDestCityId выше). Талдыкорган считается «своим» для склада Алматы — заказы,
// забранные там, физически привозят на склад Алматы (нет отдельного склада в Талдыкоргане)
function sortingCityId(o){
  const cid=o.pickup_city_id;
  const cName=(cityName(cid)||'').toLowerCase();
  if(cName.includes('талдыкорган')){
    const almaty=(S.cities||[]).find(c=>(c.name||'').toLowerCase().includes('алматы')&&!(c.name||'').toLowerCase().includes('область'));
    if(almaty)return almaty.id;
  }
  return cid;
}
// заказы, которые сотрудник вообще может видеть в «Сортировке» — за выбранную дату, ещё не
// отсортированные, УЖЕ ОБРАБОТАННЫЕ менеджером, и (если у сотрудника задан город) только в его город
function sortingPool(){
  const day=sortingDate||localToday();
  const myCity=S.me&&S.me.city_id;
  // БАРАХОЛКИ ЗДЕСЬ НЕТ. Её заказы приходят готовым реестром Казпочты: посылки уже
  // сданы, курьер к партнёру не ездил, на склад они не привозились. Кладовщик искал их
  // по фото и не находил — физически их на складе нет.
  return mainOrders().filter(o=>sortingOrderDay(o)===day&&!o.sorted_at&&orderIsProcessed(o)&&(!myCity||sortingCityId(o)===myCity));
}
// необработанные (пустые) заказы за тот же день/город — чтобы отличить «правда нет такого заказа»
// от «заказ есть, просто ещё не забили» и показать кладовщику понятное сообщение вместо путаницы
function sortingUnprocessedCount(){
  const day=sortingDate||localToday();
  const myCity=S.me&&S.me.city_id;
  return mainOrders().filter(o=>sortingOrderDay(o)===day&&!orderIsProcessed(o)&&(!myCity||sortingCityId(o)===myCity)).length;
}
// сжимает фото перед отправкой на распознавание — полноразмерный снимок с телефона (часто
// несколько МБ) не нужен для чтения текста на бланке, а сильно замедляет и отправку, и саму
// работу ИИ. Уменьшаем до разумного размера и пережимаем в JPEG с хорошим, но не максимальным
// качеством — текст остаётся полностью читаемым, а объём падает в разы.
function resizeImageForAI(file,maxDim=1400,quality=0.75){
  return new Promise((resolve,reject)=>{
    const img=new Image();
    const url=URL.createObjectURL(file);
    img.onload=()=>{
      URL.revokeObjectURL(url);
      let w=img.width,h=img.height;
      if(w>maxDim||h>maxDim){
        if(w>h){h=Math.round(h*maxDim/w);w=maxDim;}else{w=Math.round(w*maxDim/h);h=maxDim;}
      }
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      canvas.getContext('2d').drawImage(img,0,0,w,h);
      const dataUrl=canvas.toDataURL('image/jpeg',quality);
      resolve(dataUrl.split(',')[1]);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Не удалось обработать изображение'));};
    img.src=url;
  });
}
async function handleSortPhoto(file){
  const resultEl=$('sortResult');if(!resultEl)return;
  resultEl.innerHTML='<div class="hint" style="text-align:center;padding:24px">⏳ Распознаём накладную…</div>';
  try{
    const b64=await resizeImageForAI(file);
    const media_type='image/jpeg'; // после сжатия всегда jpeg, независимо от исходного формата (heic/png/…)
    const system='Ты распознаёшь рукописные и печатные бланки посылок логистической компании (Казахстан). На фото есть поле ПОЛУЧАТЕЛЬ с ФИО, адресом и телефоном. Верни СТРОГО JSON без пояснений и markdown, формат: {"client":"ФИО получателя","address":"адрес получателя","phone":"телефон только цифры"}. Телефон верни как есть на бланке, только цифры без пробелов и скобок. Если поле не читается — пустая строка. Не выдумывай.';
    const prompt='Извлеки данные ПОЛУЧАТЕЛЯ (ФИО, адрес, телефон) с этого бланка. Верни только JSON.';
    const r=await callAI({system,prompt,image:{media_type,data:b64},model:'claude-sonnet-5',max_tokens:400});
    if(r.error){resultEl.innerHTML=`<div class="empty">Ошибка распознавания: ${esc(r.error)}<br><button class="btn ghost sm" id="sortRetryErr" style="margin-top:10px">🔄 Попробовать снова</button></div>`;const rb=$('sortRetryErr');if(rb)rb.onclick=()=>renderSorting();return;}
    let txt=(r.text||'').trim().replace(/^```json/i,'').replace(/```$/,'').trim();
    let data;try{data=JSON.parse(txt);}catch(e){resultEl.innerHTML='<div class="empty">Не удалось разобрать ответ ИИ. Попробуйте переснять чётче.<br><button class="btn ghost sm" id="sortRetryErr2" style="margin-top:10px">🔄 Попробовать снова</button></div>';const rb=$('sortRetryErr2');if(rb)rb.onclick=()=>renderSorting();return;}
    const matches=findSortMatches(data);
    renderSortResult(data,matches);
  }catch(e){resultEl.innerHTML=`<div class="empty">Ошибка: ${esc(String(e&&e.message||e))}</div>`;}
}
// ищем среди сегодняшних НЕотсортированных заказов (в своём городе, если он задан) совпадения
// по телефону/ФИО/адресу — возвращаем отсортированный по «похожести» список {order,score}
function findSortMatches(data){
  const pool=sortingPool();
  const phoneDigits=String(data.phone||'').replace(/\D/g,'').slice(-10);
  const nameNorm=String(data.client||'').toLowerCase().trim().replace(/\s+/g,' ');
  const addrNorm=String(data.address||'').toLowerCase().trim();
  const scored=pool.map(o=>{
    let score=0;
    const oPhone=String(o.phone||'').replace(/\D/g,'').slice(-10);
    if(phoneDigits&&oPhone&&oPhone===phoneDigits)score+=100; // телефон совпал — почти наверняка тот заказ
    const oName=(o.client||'').toLowerCase().trim().replace(/\s+/g,' ');
    if(nameNorm&&oName){
      if(oName===nameNorm)score+=60;
      else if(oName.includes(nameNorm)||nameNorm.includes(oName))score+=35;
      else{
        // частичное совпадение по отдельным словам (порядок ФИО на бланке может отличаться)
        const nWords=nameNorm.split(' ').filter(w=>w.length>2);
        const oWords=oName.split(' ').filter(w=>w.length>2);
        const common=nWords.filter(w=>oWords.includes(w)).length;
        if(common)score+=common*15;
      }
    }
    const oAddr=(o.address||'').toLowerCase().trim();
    if(addrNorm&&oAddr&&addrNorm.length>6&&oAddr.length>6){
      if(oAddr.includes(addrNorm.slice(0,12))||addrNorm.includes(oAddr.slice(0,12)))score+=15;
    }
    return {o,score};
  }).filter(x=>x.score>0).sort((a,b)=>b.score-a.score);
  return scored;
}
function renderSortResult(data,matches){
  const resultEl=$('sortResult');if(!resultEl)return;
  const best=matches[0];
  if(!best){
    const unprocessedCnt=sortingUnprocessedCount();
    resultEl.innerHTML=`<div class="empty" style="padding:20px">
      <div class="big">Заказ не найден</div>
      <div style="margin:10px 0;color:var(--muted);font-size:13px">Распознано: ${esc(data.client||'—')} · ${esc(data.address||'—')} · ${esc(data.phone||'—')}</div>
      ${unprocessedCnt?`<div style="margin:10px 0;padding:10px;background:var(--card);border-radius:10px;font-size:13px;color:var(--rust)">⏳ Заказ, возможно, есть, но ещё не обработан менеджером (сейчас необработанных: ${unprocessedCnt}). Попробуйте чуть позже.</div>`:''}
      <div style="display:flex;gap:8px;justify-content:center;margin-top:14px;flex-wrap:wrap">
        <button class="btn ghost sm" id="sortRetry">🔄 Переснять</button>
        <button class="btn ghost sm" id="sortManual">🔍 Искать вручную</button>
      </div>
    </div>`;
    bindSortResultButtons(data);
    return;
  }
  // Найденный заказ показываем окном: кроме города кладовщику надо вписать вес
  // и отсканировать штрих-код, а это уже форма, а не строчка под кнопкой.
  resultEl.innerHTML='';
  openSortOrderModal(best.o,{fromScan:true,confident:best.score>=80,data,matches});
}
function bindSortResultButtons(data){
  const retry=$('sortRetry');if(retry)retry.onclick=()=>renderSorting();
  const manual=$('sortManual');if(manual)manual.onclick=()=>renderSortManualPick(data,[]);
}
// ручной поиск/выбор — на случай, если ИИ не нашёл совпадение или нашёл не тот заказ
function renderSortManualPick(data,extraCandidates){
  const resultEl=$('sortResult');if(!resultEl)return;
  const pool=sortingPool();
  const renderList=(q)=>{
    const ql=q.trim().toLowerCase();
    let list=ql?pool.filter(o=>(o.client||'').toLowerCase().includes(ql)||(o.phone||'').includes(ql.replace(/\D/g,''))||(o.address||'').toLowerCase().includes(ql)):extraCandidates.map(x=>x.o);
    list=list.slice(0,20);
    if(!list.length)return `<div class="hint" style="padding:10px 0">${ql?'Ничего не найдено':'Начните вводить ФИО, телефон или адрес'}</div>`;
    return list.map(o=>{
      const courier=isCourierDelivery(o.delivery_id);
      const cty=courier?courierCityName(o.courier_city_id):cityName(o.city_id);
      return `<div class="sort-cand" data-sortpick="${o.id}" style="padding:10px;border:1px solid var(--line);border-radius:10px;margin-bottom:8px;cursor:pointer;text-align:left">
        <div style="font-weight:600">${esc(o.client||'—')} <span style="float:right;color:var(--muted);font-weight:400">${esc(cty||'')}</span></div>
        <div style="font-size:12px;color:var(--muted)">${esc(o.address||'—')} · ${esc(o.phone||'')}</div>
      </div>`;
    }).join('');
  };
  // Когда похожих не нашлось совсем, поле поиска открывается не пустым: подставляем
  // фамилию с фото. Пустой список и пустое поле выглядели как «ничего больше нет»,
  // хотя искать ещё есть где.
  const startQ=extraCandidates.length?'':String((data&&data.client)||'').trim().split(/\s+/)[0]||'';
  resultEl.innerHTML=`<div style="padding:10px 0">
    <input id="sortSearchInp" placeholder="ФИО, телефон или адрес…" value="${esc(startQ)}" style="width:100%;margin-bottom:10px">
    <div id="sortSearchList">${renderList(startQ)}</div>
    <button class="btn ghost sm" id="sortBackToPhoto" style="margin-top:8px">← Назад к фото</button>
  </div>`;
  const searchInp=$('sortSearchInp');
  if(searchInp)searchInp.oninput=()=>{const l=$('sortSearchList');if(l)l.innerHTML=renderList(searchInp.value);bindPickClicks();};
  const back=$('sortBackToPhoto');if(back)back.onclick=()=>renderSorting();
  const bindPickClicks=()=>{
    resultEl.querySelectorAll('[data-sortpick]').forEach(el=>{
      el.onclick=async()=>{
        const o=pool.find(x=>x.id===el.dataset.sortpick);if(!o)return;
        const meName=(S.me&&(S.me.full_name||S.me.email))||'';
        phonePrintPrep();
        const u=await dbUpdate('orders',o.id,{sorted_at:new Date().toISOString(),sorted_by_name:meName});
        if(u){Object.assign(o,u);const courier=isCourierDelivery(o.delivery_id);const cty=courier?courierCityName(o.courier_city_id):cityName(o.city_id);toast(`Отмечено: «${cty}» · ${o.client||''}`);renderSorting();phonePrintAfterAccept(o);}
        else{phoneWinDrop();toast('Не удалось сохранить');}
      };
    });
  };
  bindPickClicks();
}

// ==================== ПЕЧАТЬ ПОЧТОВЫХ БЛАНКОВ ИЗ «СОРТИРОВКИ» ====================
// Задача: кладовщик отсканировал накладную телефоном — и на складском принтере
// сам по себе выехал бланк, который остаётся наклеить.
//
// Телефон напрямую на складской принтер печатать не умеет, поэтому сканирование и
// печать разведены: телефон только отмечает заказ принятым, а бланк печатает тот
// компьютер, где включена «Автопечать» (галочка ниже) и открыт этот раздел.
// Галочка хранится в localStorage — она СВОЯ У КАЖДОГО УСТРОЙСТВА, чтобы телефон
// кладовщика не начал печатать заодно с компьютером.
//
// Молча, без диалога «куда печатать», печатает только Chrome, запущенный с ключом
// --kiosk-printing. В обычном браузере выйдет обычный диалог печати.
const LABEL_AUTOPRINT_KEY='jyldam_label_autoprint';
// С 14.12.2026 бланк печатается СРАЗУ после «Принял», пару не ждём (просьба владельца): кладовщик
// наклеивает бланк на ту посылку, что у него в руках. Два бланка, принятые в одну секунду, всё равно
// идут одним листом A4 — по половинке.
const LABEL_SINGLE_WAIT_MS=0;      // сколько ждать пару к одинокому бланку, прежде чем печатать его одного
let _labelSingleTimer=null;        // таймер этого ожидания
let _labelSingleSince=null;        // {id,at} — когда одинокий бланк появился впервые
let _labelPrintBusy=false;         // защита от повторного запуска, пока готовится лист
let _labelPrintPauseUntil=0;       // до какого момента не пробовать печатать после неудачи
let _lastLabelSheet=null;          // последний собранный лист — для «Перепечатать»

function labelAutoPrintOn(){
  try{return localStorage.getItem(LABEL_AUTOPRINT_KEY)==='1';}catch(e){return false;}
}
function setLabelAutoPrint(on){
  try{localStorage.setItem(LABEL_AUTOPRINT_KEY,on?'1':'0');}catch(e){}
}
// бланк нужен почтовому заказу, который уже приняли на складе и на который бланк ещё не печатали
// С 14.12.2026 — и только когда у заказа выбран «ИП для Почты»: строка «От кого» на бланке
// («ТОО QP Service (ИП …)»), договор и код платежа берутся из карточки ИП заказа. Без ИП бланк
// ждёт — его напечатает автопечать, как только ИП присвоят (придёт по Realtime).
function labelNeedsPrint(o){
  return labelWaitsIp(o)===false;
}
// null — бланк не нужен; true — нужен, но у заказа нет ИП; false — можно печатать
function labelWaitsIp(o){
  if(isCourierDelivery(o.delivery_id)||!o.sorted_at||o.label_printed_at)return null;
  // с 14.12.2026 ждёт и трек: без него на бланке нет штрих-кода (трек Jyldam выдаёт база по весу)
  return !o.post_ip_id||!String(o.track||'').trim();
}
function labelPrintPanelHtml(queue,isToday,wq,noIp){
  wq=wq||[];noIp=noIp||0;
  const auto=labelAutoPrintOn();
  const wauto=waybillAutoOn();
  const wready=waybillReady();
  // <details> вместо своей механики: сворачивание работает без обработчиков, а состояние
  // достаточно запомнить в переменной при переключении (см. sortPrintOpen).
  return `
    <details class="sort-card sort-print" id="sortPrintBox" ${sortPrintOpen?'open':''}>
      <summary class="sp-sum">
        <span class="sp-ic">🖨</span>
        <span class="sp-t">Печать бланков</span>
        <span class="sp-s">${(queue.length||wq.length)?[queue.length?`бланков ${queue.length}`:'',wq.length?`накладных ${wq.length}`:''].filter(Boolean).join(' · ')+' к печати':'нечего печатать'}</span>
        <span class="sp-ar">▾</span>
      </summary>
      <div class="sp-main">
        <button class="btn primary" id="labelPrintNow" ${queue.length?'':'disabled'}>Печатать все</button>
      </div>
      <label class="sp-auto">
        <input type="checkbox" id="labelAutoPrint" ${auto?'checked':''}>
        <span>Автопечать на этом устройстве</span>
      </label>
      <p class="sp-hint">Включайте только там, где подключён принтер. Бланк почтового заказа печатается
        сразу после «Принял», но только когда у заказа выбран «ИП для Почты» — его название, договор и код платежа идут на бланк.
        Если два заказа приняли в одну секунду, оба бланка идут на один лист A4 по половинке.</p>
      ${noIp?`<p class="sp-hint sp-warn">Ждут ИП или трек: ${noIp} — приняты складом, но нет «ИП для Почты» или трек-номера (их ставит система, когда вписан вес). Бланк напечатается сам, как только они появятся.</p>`:''}
      ${wready?`<div class="sp-main" style="margin-top:14px">
        <button class="btn primary" id="waybillPrintNow" ${wq.length?'':'disabled'}>Печатать накладные${wq.length?' ('+wq.length+')':''}</button>
      </div>
      <label class="sp-auto">
        <input type="checkbox" id="waybillAutoPrint" ${wauto?'checked':''}>
        <span>Курьерские накладные — автопечать на этом устройстве</span>
      </label>
      <p class="sp-hint">Курьерскому заказу по «Принял» печатается накладная QP Express со штрих-кодом номера заказа.</p>`:''}
${(auto||wauto)&&!phonePrintOn()&&/iPhone|iPad|Android/i.test(navigator.userAgent)?'      <p class="sp-hint sp-warn">На телефоне «Автопечать» не печатает: телефон не видит складской принтер, а бланки при этом отмечаются напечатанными. Снимите её и включите «Печать с этого телефона (Open Label)» ниже.</p>\r\n':''}      <label class="sp-auto">
        <input type="checkbox" id="phonePrint" ${phonePrintOn()?'checked':''}>
        <span>Печать с этого телефона (Open Label)</span>
      </label>
      <p class="sp-hint">Для термопринтера, подключённого к телефону: после «Принял» телефон готовит этикетку 100×150 мм
        (почте — бланк, курьерским — накладная) и одной кнопкой отдаёт её в приложение принтера.</p>
      <label class="sp-auto">
        <input type="checkbox" id="dlAfter" ${dlAfterOn()?'checked':''}>
        <span>Скачивать файл сразу после «Принял» (ноутбук)</span>
      </label>
      ${dlAfterOn()?`<div class="sp-more">Формат: <select id="dlFmt" style="min-height:34px"><option value="a4" ${dlFmt()==='a4'?'selected':''}>A4</option><option value="label" ${dlFmt()==='label'?'selected':''}>100×150 (термопринтер)</option></select></div>`:''}
      <p class="sp-hint">Нажали «Принял» — на этом устройстве сразу скачивается PDF: почтовому заказу бланк, курьерскому — накладная QP Express. Автопечать на этом устройстве при этом выключена.</p>
${_phoneLast?'      <div class="sp-more"><button class="btn ghost sm" id="phoneAgain">↻ Последняя этикетка в Open Label</button></div>\r\n':''}      ${!isToday?'<p class="sp-hint sp-warn">Выбран прошлый день — автопечать выключена, чтобы не напечатать старое. Кнопкой выше можно напечатать вручную.</p>':''}
      <div class="sp-more">
        <button class="btn ghost sm" id="labelOpenPdf" ${queue.length?'':'disabled'}>Открыть PDF</button>
        ${_lastLabelSheet?'<button class="btn ghost sm" id="labelReprint">↻ Перепечатать последний лист</button>':''}
        ${_lastWaybillSheet?'<button class="btn ghost sm" id="waybillReprint">↻ Перепечатать последние накладные</button>':''}
      </div>
    </details>`;
}
function bindLabelPrintPanel(queue,isToday,wq){
  wq=wq||[];
  // Запоминаем раскрытие на время этого захода: Realtime перерисовывает раздел, и без
  // этого панель схлопывалась бы под руками у того, кто её только что открыл.
  const box=$('sortPrintBox');
  if(box)box.ontoggle=()=>{sortPrintOpen=box.open;};
  const chk=$('labelAutoPrint');
  if(chk)chk.onchange=()=>{
    setLabelAutoPrint(chk.checked);
    toast(chk.checked?'Автопечать включена на этом устройстве':'Автопечать выключена');
    renderSorting();
  };
  const nowBtn=$('labelPrintNow');
  if(nowBtn)nowBtn.onclick=()=>printLabelsFor(queue,{open:false});
  const openBtn=$('labelOpenPdf');
  if(openBtn)openBtn.onclick=()=>printLabelsFor(queue,{open:true});
  const rep=$('labelReprint');
  if(rep)rep.onclick=async()=>{
    if(!_lastLabelSheet)return;
    await printPdfBytes(_lastLabelSheet);
  };
  const wchk=$('waybillAutoPrint');
  if(wchk)wchk.onchange=()=>{
    setWaybillAutoPrint(wchk.checked);
    toast(wchk.checked?'Автопечать накладных включена на этом устройстве':'Автопечать накладных выключена');
    renderSorting();
  };
  const wnow=$('waybillPrintNow');
  if(wnow)wnow.onclick=()=>printWaybillsFor(wq);
  const wrep=$('waybillReprint');
  if(wrep)wrep.onclick=async()=>{if(_lastWaybillSheet)await printPdfBytes(_lastWaybillSheet);};
  const dchk=$('dlAfter');
  if(dchk)dchk.onchange=()=>{setDlAfter(dchk.checked);if(dchk.checked){setLabelAutoPrint(false);setWaybillAutoPrint(false);setPhonePrint(false);}renderSorting();toast(dchk.checked?'После «Принял» файл будет скачиваться сразу':'Скачивание после «Принял» выключено');};
  const dfmt=$('dlFmt');if(dfmt)dfmt.onchange=()=>{try{localStorage.setItem('jyldam_dl_fmt',dfmt.value);}catch(e){}};
  const pchk=$('phonePrint');
  if(pchk)pchk.onchange=()=>{setPhonePrint(pchk.checked);if(pchk.checked){setLabelAutoPrint(false);setWaybillAutoPrint(false);setDlAfter(false);}renderSorting();toast(pchk.checked?'Печать с телефона включена: после «Принял» появится кнопка «Отправить в Open Label»':'Печать с телефона выключена');};
  const pag=$('phoneAgain');
  if(pag)pag.onclick=()=>{if(_phoneLast)phoneShareFile(_phoneLast.bytes,_phoneLast.name);};
  labelAutoPrintTick(queue,isToday);
  waybillAutoTick(wq,isToday);
}
// Решает, печатать ли прямо сейчас. Вызывается при каждой перерисовке раздела —
// в том числе когда заказ прилетел через Realtime от телефона кладовщика.
function labelAutoPrintTick(queue,isToday){
  if(_labelSingleTimer){clearTimeout(_labelSingleTimer);_labelSingleTimer=null;}
  if(!queue.length)_labelSingleSince=null;
  if(!isToday||!labelAutoPrintOn()||phonePrintOn()||dlAfterOn()||_labelPrintBusy||!queue.length)return;
  // Пауза после неудачной попытки. Без неё автопечать зацикливается: печать не
  // удалась → заказ остался в очереди → перерисовка → снова попытка, и так без
  // конца, десятки запросов в секунду. Ловилось на проверке.
  if(Date.now()<_labelPrintPauseUntil){
    _labelSingleTimer=setTimeout(()=>{_labelSingleTimer=null;renderSorting();},_labelPrintPauseUntil-Date.now()+200);
    return;
  }
  if(queue.length>=2){_labelSingleSince=null;printLabelsFor(queue,{open:false});return;}
  // Один бланк — ждём пару, чтобы не тратить лист на половину. Если за минуту никто
  // ничего не отсканировал, печатаем его одного: посылка не должна ждать.
  //
  // Отсчёт идёт от ПЕРВОГО появления этого бланка, а не от последней перерисовки.
  // Иначе ожидание не кончится никогда: раздел перерисовывается на каждое изменение
  // в базе (Realtime), и таймер сбрасывался бы снова и снова.
  const id=queue[0].id;
  if(!_labelSingleSince||_labelSingleSince.id!==id)_labelSingleSince={id,at:Date.now()};
  const left=Math.max(0,LABEL_SINGLE_WAIT_MS-(Date.now()-_labelSingleSince.at));
  _labelSingleTimer=setTimeout(()=>{
    _labelSingleTimer=null;
    const fresh=(S.orders||[]).filter(o=>o.id===id&&labelNeedsPrint(o));
    if(fresh.length)printLabelsFor(fresh,{open:false});
  },left);
}
// Занимаем заказы ДО печати: условие `is('label_printed_at',null)` не даст двум
// устройствам напечатать один бланк дважды — второму просто ничего не достанется.
async function claimLabels(orders){
  const meName=(S.me&&(S.me.full_name||S.me.email))||'';
  const stamp={label_printed_at:new Date().toISOString(),label_printed_by:meName};
  const claimed=[];
  for(const o of orders){
    const {data,error}=await sb.from('orders').update(stamp).eq('id',o.id).is('label_printed_at',null).select();
    if(error){
      console.error('отметка о печати бланка',error);
      // Ошибку возвращаем наружу: «не смогли» и «уже напечатано другим» — разные
      // вещи, и сообщать о них надо по-разному.
      return {claimed,error};
    }
    if(data&&data.length){Object.assign(o,data[0]);claimed.push(o);continue;}
    // Ничего не обновилось — бланк уже занят другим устройством. Обязательно
    // подтягиваем его отметку в память: иначе заказ останется в очереди и
    // следующая же перерисовка попытается напечатать его снова, и так без конца.
    const {data:cur}=await sb.from('orders').select('id,label_printed_at,label_printed_by').eq('id',o.id).single();
    if(cur)Object.assign(o,cur);
  }
  return {claimed,error:null};
}
const LABEL_PAUSE_AFTER_FAIL_MS=60000; // пауза перед следующей попыткой, если печать не удалась
async function printLabelsFor(orders,opts){
  if(_labelPrintBusy||!orders.length)return;
  _labelPrintBusy=true;
  let printed=false;
  const btn=$('labelPrintNow');const orig=btn?btn.textContent:'';
  if(btn){btn.disabled=true;btn.textContent='Готовим…';}
  try{
    const {claimed,error}=await claimLabels(orders);
    if(error){toast('Не удалось отметить бланки: '+error.message);return;}
    if(!claimed.length){toast('Бланки уже напечатаны на другом устройстве');return;}
    const ph=phonePrintOn();
    const bytes=ph?await phoneLabelsBytes(claimed):await buildMailLabelSheet(claimed);
    if(!bytes){
      // лист не собрался — снимаем отметку, иначе бланки потеряются молча
      await unclaimLabels(claimed);
      return;
    }
    if(ph){phoneShareSheet(bytes,`Бланки_${claimed.length}.pdf`,claimed.length===1?claimed[0]:null,'mail',claimed.length);printed=true;return;}
    _lastLabelSheet=bytes;
    if(opts&&opts.open)await openOrDownloadPdf(bytes,'Бланки_сортировка.pdf');
    else await printPdfBytes(bytes);
    printed=true;
    toast(`Бланков: ${claimed.length}`);
  }catch(e){
    console.error('печать бланков',e);
    toast('Ошибка печати: '+(e&&e.message||e));
  }finally{
    _labelPrintBusy=false;
    // Ничего не напечаталось — ждём минуту, прежде чем пробовать снова. Причина
    // обычно не проходит мгновенно (нет колонок в базе, нет сети), а без паузы
    // автопечать зациклится на перерисовках.
    _labelPrintPauseUntil=printed?0:Date.now()+LABEL_PAUSE_AFTER_FAIL_MS;
    if(btn){btn.disabled=false;btn.textContent=orig;}
    renderSorting();
  }
}
// ==================== КУРЬЕРСКАЯ НАКЛАДНАЯ ПО «ПРИНЯЛ» (14.12.2026) ====================
// Курьерскому заказу «Заказов» после «Принял» печатается накладная QP Express (js/47) — так же, как
// почтовому бланк: телефон кладовщика отмечает приёмку, печатает компьютер с галочкой автопечати.
// Отметка orders.waybill_printed_at занимается условием «пока пусто» — второе устройство тот же
// заказ не напечатает. Заказы, принятые до WAYBILL_SINCE, не печатаются: иначе первая же
// перерисовка отправила бы на принтер всё, что склад принял за день до появления правила.
const WAYBILL_AUTOPRINT_KEY='jyldam_waybill_autoprint';
const WAYBILL_SINCE=Date.parse('2026-12-14T13:45:00Z');
let _waybillBusy=false,_waybillPauseUntil=0,_lastWaybillSheet=null;
function waybillReady(){return (S.orders||[]).some(o=>o&&('waybill_printed_at' in o));}
function waybillAutoOn(){
  try{const v=localStorage.getItem(WAYBILL_AUTOPRINT_KEY);return v==null?labelAutoPrintOn():v==='1';}catch(e){return false;}
}
function setWaybillAutoPrint(on){try{localStorage.setItem(WAYBILL_AUTOPRINT_KEY,on?'1':'0');}catch(e){}}
function waybillNeedsPrint(o){
  if(!o||!('waybill_printed_at' in o)||o.waybill_printed_at||!o.sorted_at)return false;
  if(!isCourierDelivery(o.delivery_id))return false;
  return Date.parse(o.sorted_at)>=WAYBILL_SINCE;
}
function orderWaybillItems(orders){
  return orders.map(o=>({
    no:o.code||'',orderNo:o.code||'',
    created:o.created_at?fmtDateTime(o.created_at):'',
    city:o.courier_city_id?courierCityName(o.courier_city_id).replace(/^—$/,''):'',   // (26.12.2026) справочник курьерских городов, не почтовых
    courier:String(o.courier_no||'').trim(),
    client:o.client||'',note:o.comment||'',shop:o.sender||'',
    lines:(typeof orderGoodsLines==='function'?orderGoodsLines(o):[]).map(it=>({name:it.name,qty:parseInt(it.qty,10)||1})),
    amount:(typeof orderSum==='function'?orderSum(o):Number(o.order_sum||o.cost||0))||0,
    delivDate:o.deliver_date?fmtDate(o.deliver_date):'',
  }));
}
async function claimWaybills(orders){
  const meName=(S.me&&(S.me.full_name||S.me.email))||'';
  const stamp={waybill_printed_at:new Date().toISOString(),waybill_printed_by:meName};
  const claimed=[];
  for(const o of orders){
    const {data,error}=await sb.from('orders').update(stamp).eq('id',o.id).is('waybill_printed_at',null).select();
    if(error){console.error('отметка о печати накладной',error);return {claimed,error};}
    if(data&&data.length){Object.assign(o,data[0]);claimed.push(o);continue;}
    const {data:cur}=await sb.from('orders').select('id,waybill_printed_at,waybill_printed_by').eq('id',o.id).single();
    if(cur)Object.assign(o,cur);
  }
  return {claimed,error:null};
}
async function printWaybillsFor(orders){
  if(_waybillBusy||!orders.length)return;
  _waybillBusy=true;
  let printed=false;
  try{
    const {claimed,error}=await claimWaybills(orders);
    if(error){toast('Не удалось отметить накладные: '+error.message);return;}
    if(!claimed.length)return;
    const ph=phonePrintOn();
    // 22.12.2026: склад Алматы — только бланк Jyldam и только заказам из чата; остальные склады — QP Express (js/60)
    const cp=await courierPrintBytes(claimed,ph,qp=>ph?phoneWaybillsBytes(qp):generateQpWaybillsPdf(orderWaybillItems(qp)));
    let bytes=cp.bytes;
    if(!bytes&&!cp.fail){printed=true;toast('Курьерским заказам не из чата бланк не нужен — у партнёра свой');return;}
    if(!bytes){
      for(const o of claimed){
        const {data}=await sb.from('orders').update({waybill_printed_at:null,waybill_printed_by:null}).eq('id',o.id).select();
        if(data&&data[0])Object.assign(o,data[0]);
      }
      toast('Не удалось собрать накладные — заказы остались в очереди');
      return;
    }
    if(ph){phoneShareSheet(bytes,`Накладные_${claimed.length}.pdf`,claimed.length===1?claimed[0]:null,'courier',claimed.length);printed=true;return;}
    _lastWaybillSheet=bytes;
    await printPdfBytes(bytes);
    printed=true;
    toast(`Накладных: ${claimed.length}`);
  }catch(e){
    console.error('печать накладных',e);
    toast('Ошибка печати накладных: '+(e&&e.message||e));
  }finally{
    _waybillBusy=false;
    _waybillPauseUntil=printed?0:Date.now()+LABEL_PAUSE_AFTER_FAIL_MS;
    renderSorting();
  }
}
function waybillAutoTick(wq,isToday){
  if(!isToday||!waybillAutoOn()||phonePrintOn()||dlAfterOn()||_waybillBusy||!wq.length)return;
  if(Date.now()<_waybillPauseUntil)return;
  printWaybillsFor(wq);
}
// возврат в очередь, если лист так и не собрался
async function unclaimLabels(orders){
  for(const o of orders){
    const u=await dbUpdate('orders',o.id,{label_printed_at:null,label_printed_by:null});
    if(u)Object.assign(o,u);
  }
  toast('Не удалось собрать бланки — заказы остались в очереди');
}


// ==================== ОКНО НАЙДЕННОГО ЗАКАЗА ====================
// Раньше найденный заказ показывался строчкой под кнопкой сканирования. Теперь это
// окно: кроме города кладовщику надо взвесить посылку и отсканировать штрих-код,
// а вес и код — это уже форма, и её лучше держать отдельно от списка заказов.
//
// Вес уходит в orders.weight — то же поле, что в карточке заказа и в выгрузке;
// штрих-код в orders.track — то же поле, что и трек Казпочты, и именно оно
// уезжает в KET (см. раздел 6b в CLAUDE.md).
function openSortOrderModal(o,opts){
  opts=opts||{};
  const fromScan=!!opts.fromScan;                  // окно после сканирования или из списка
  const confident=opts.confident!==false;
  const matches=opts.matches||[];
  const others=fromScan?matches.slice(1,6):[];     // на кого ещё похоже распознанное фото
  /* ПОВТОРНОЕ СКАНИРОВАНИЕ (22.12.2026, жалоба Жаннат, заказы 3260196 и 8402277): партнёр пишет ID на пакете
     от руки и бывает пишет один номер на двух пакетах. Раньше второй пакет молча «принимался» ещё раз и уезжал в
     город первого заказа, а настоящий заказ висел «не поступил». Теперь — красное предупреждение и список
     заказов этого партнёра, которые ещё НЕ поступили на склад: кладовщик выбирает, чей это пакет. */
  const dupScan=fromScan&&!!o.sorted_at;
  const dupCands=dupScan?(S.orders||[]).filter(x=>x.id!==o.id&&!x.sorted_at
      &&(o.partner_id?x.partner_id===o.partner_id:(x.sender&&x.sender===o.sender))
      &&!/отмен/i.test(((S.orderStatuses||[]).find(s=>s.id===x.status_id)||{}).name||'')
      &&(Date.now()-new Date(x.created_at||0).getTime())<45*86400000)
    .sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))).slice(0,15):[];
  const courier=isCourierDelivery(o.delivery_id);
  const ctyId=courier?o.courier_city_id:o.city_id;
  // cityName для неизвестного города возвращает прочерк — здесь он не нужен:
  // строка с городом либо есть целиком, либо её нет совсем.
  // (26.12.2026) у курьерского заказа город лежит в справочнике курьерских городов — раньше искали в почтовом и получали прочерк
  const cty=ctyId?(courier?courierCityName(ctyId):cityName(ctyId)).replace(/^—$/,''):'';
  const deliveryType=courier?'🚚 Курьерская доставка':'📮 Почтовая доставка';
  const phone=typeof phoneDisplay==='function'?phoneDisplay(o.phone||''):(o.phone||'');
  // Вес и штрих-код спрашиваем только у почтовых: курьерские никуда не сдаются по
  // весу и трека у них нет — для них окно остаётся прежним, «город и Принял».
  const fields=courier?'':`
    <div style="border-top:1px solid var(--line);margin:14px 0 0;padding-top:14px">
      <div class="field">
        <label>Вес (кг)</label>
        <input id="sortWeight" type="text" inputmode="decimal"
               value="${esc(fmtWeight(o.weight))}" placeholder="0,000"
               style="font-size:22px;padding:14px;text-align:center;font-weight:700">
        <span class="hint">Взвесьте посылку и впишите вес — он попадёт в карточку заказа. Три знака после запятой, как на весах: 1,3 система сама запишет как 1,300.</span>
      </div>
      <div class="field" style="margin-top:12px">
        <label>Штрих-код</label>
        <div style="display:flex;gap:8px;align-items:stretch;flex-wrap:wrap">
          <input id="sortBarcode" value="${esc(o.track||'')}" placeholder="отсканируйте или введите" style="flex:1 1 180px;min-width:0;font-size:16px;padding:12px">
          <button type="button" class="btn ghost" id="sortScanBarcode" style="flex:1 1 150px;white-space:nowrap">📷 Сканировать</button>
        </div>
        <span class="hint">Тот же номер, что уходит в KET и служит треком.</span>
      </div>
      <div id="sortScanBox"></div>
    </div>`;
  // Похожие заказы показываем прямо в окне, а не прячем за кнопкой: когда ИИ
  // ошибся, человеку нужен не сам факт ошибки, а список, из которого он выберет
  // нужный заказ. Раньше до него надо было догадаться нажать «Это не тот заказ».
  const othersHtml=others.length?`
    <div style="border-top:1px solid var(--line);margin:14px 0 0;padding-top:12px;text-align:left">
      <div style="font-size:13px;color:var(--muted);margin-bottom:8px">Похоже ещё на ${others.length} ${others.length===1?'заказ':'заказа'} — нажмите, если нужен другой:</div>
      ${others.map(x=>{
        const c2=isCourierDelivery(x.o.delivery_id);
        const cty2=c2?courierCityName(x.o.courier_city_id):cityName(x.o.city_id);
        return `<div data-sortother="${x.o.id}" style="padding:9px 10px;border:1px solid var(--line);border-radius:10px;margin-bottom:6px;cursor:pointer">
          <div style="font-weight:600;font-size:14px">${esc(x.o.client||'—')} <span style="float:right;font-weight:400;color:var(--muted)">${esc(cty2||'')}</span></div>
          <div style="font-size:12px;color:var(--muted)">${esc(x.o.address||'—')}${x.o.phone?' · '+esc(phoneDisplay(x.o.phone)):''}</div>
        </div>`;
      }).join('')}
    </div>`:'';
  const dupHtml=dupScan?`
    <div style="border:2px solid var(--rust,#b3261e);background:rgba(179,38,30,.07);border-radius:12px;padding:12px 14px;margin-bottom:12px;text-align:left">
      <div style="font-size:17px;font-weight:800;color:var(--rust,#b3261e)">⚠️ Посылка с ID ${esc(o.code||'')} уже принята</div>
      <div style="font-size:13px;margin-top:4px">${esc(fmtDateTime(o.sorted_at))} · ${esc(o.sorted_by_name||'кто — не записано')}. Возможно, это <b>второй пакет с тем же номером</b> — партнёр мог написать один ID на двух пакетах. Сверьте получателя и содержимое.</div>
      ${dupCands.length?`<div style="font-size:13px;font-weight:700;margin:10px 0 6px">Заказы этого партнёра, которые ещё не поступили на склад — нажмите, если пакет для него:</div>
      ${dupCands.map(x=>{
        const c2=isCourierDelivery(x.delivery_id);
        const cty2=c2?courierCityName(x.courier_city_id):cityName(x.city_id);
        return `<div data-sortother="${x.id}" style="padding:8px 10px;border:1px solid var(--line);border-radius:10px;margin-bottom:6px;cursor:pointer;background:#fff">
          <div style="font-weight:600;font-size:14px">№ ${esc(x.code||'')} · ${esc(x.client||'—')} <span style="float:right;font-weight:400;color:var(--muted)">${esc(cty2&&cty2!=='—'?cty2:(c2?'':'почта'))}</span></div>
          <div style="font-size:12px;color:var(--muted)">оформлен ${esc(fmtDate?fmtDate(x.created_at):String(x.created_at||'').slice(0,10))}${x.address?' · '+esc(x.address):''}</div>
        </div>`;}).join('')}`:`<div style="font-size:12px;color:var(--muted);margin-top:8px">У этого партнёра нет других заказов, которые ещё не поступили на склад.</div>`}
    </div>`:'';
  // 22.12.2026: заказ из чата, который заборщик не принимал по ID с пакета (или отметил «Не отдали»), — жёлтая пометка
  const notPickedHtml=(fromScan&&!dupScan&&o.ai_created&&!o.picked_at&&Object.prototype.hasOwnProperty.call(o,'picked_at'))?`
    <div style="border:2px solid #e0a100;background:rgba(224,161,0,.10);border-radius:12px;padding:10px 12px;margin-bottom:12px;text-align:left;font-size:13px">
      <b>⚠️ Заборщик не принимал этот пакет по ID</b>${o.pick_missed_at?` — он отметил, что партнёр <b>не отдал</b> его (${esc(o.pick_missed_by||'—')})`:''}.
      Сверьте ID на пакете и получателя: возможно, пакет с ошибочным номером.</div>`:'';
  const body=`${dupHtml}${notPickedHtml}
    <div style="text-align:center">
      ${cty?`<div style="font-size:38px;font-weight:800;line-height:1.1;margin:0 0 6px">${esc(cty)}</div>`:''}
      <div style="font-size:14px;color:var(--muted);margin-bottom:8px">${deliveryType}</div>
      <div style="font-size:16px;font-weight:600">${esc(o.client||'—')}</div>
      <div style="font-size:14px;color:var(--muted)">${esc(o.address||'—')}</div>
      ${phone?`<div style="font-size:16px;font-weight:600;margin-top:6px;letter-spacing:.5px">${esc(phone)}</div>`:''}
      <div style="font-size:12px;color:var(--muted);margin-top:4px">Заказ № ${esc(o.code||'')}</div>
      ${sortingGoodsText(o)?`<div class="sort-goods-box"><span>Состав</span>${typeof orderGoodsHtml==='function'?orderGoodsHtml(o):esc(sortingGoodsText(o))}</div>`:''}
      ${o.sorted_at?`<div style="font-size:12px;color:var(--muted);margin-top:6px">Принял: <b>${esc(o.sorted_by_name||'не записано')}</b> · ${esc(fmtDateTime(o.sorted_at))}</div>`:''}
    </div>${fields}${othersHtml}`;
  const unmark=!fromScan&&!!o.sorted_at;           // из списка открыли уже принятый заказ
  const ov=showModal('Посылка',body,async()=>{
    const meName=(S.me&&(S.me.full_name||S.me.email))||'';
    // повторный скан: прежнее время и кто принял не затираются (вес и штрих-код сохранятся как обычно)
    const payload=unmark
      ? {sorted_at:null,sorted_by_name:null}
      : dupScan ? {sorted_at:o.sorted_at,sorted_by_name:o.sorted_by_name||null}
      : {sorted_at:new Date().toISOString(),sorted_by_name:meName};
    // Поле текстовое, а не числовое: у type="number" запятая считается ошибкой ввода,
    // значение молча становится пустым, и вес терялся бы при каждом «2,4».
    const wEl=ov.querySelector('#sortWeight');
    if(wEl){
      const w=parseWeight(wEl.value);
      if(isNaN(w)){toast('Вес указан неверно — например 2,400');return false;}
      if(w!=null){
        payload.weight=w;
        // Перевес удорожает почтовую посылку. Раньше вес сохранялся отсюда молча, и
        // сумма заказа оставалась прежней: в карточке надбавка появлялась, а в списке
        // заказов стояла старая цена.
        const re=(typeof repriceForWeight==='function')?repriceForWeight(o,w):null;
        if(re)Object.assign(payload,re);
      }
    }
    const bcEl=ov.querySelector('#sortBarcode');
    const bc=bcEl?(bcEl.value||'').trim():'';
    if(bc)payload.track=bc;
    if(!unmark)phonePrintPrep();
    const u=await dbUpdate('orders',o.id,payload);
    if(!u){phoneWinDrop();toast('Не удалось сохранить, попробуйте ещё раз');return false;}
    Object.assign(o,u);
    stopBarcodeScan();
    const priced=(payload.order_sum!=null)?` · сумма ${payload.order_sum} ₸ (перевес)`
      :(payload.order_sum_orig!=null)?` · доставка ${payload.order_sum_orig} ₸ (перевес, платит отправитель)`:'';
    toast(unmark?'Отметка снята' : `Отмечено: «${cty||'без города'}» · ${o.client||''}${priced}`);
    renderSorting();
    if(!unmark)phonePrintAfterAccept(o);
  },{mid:true});
  // «Заказ найден» — в шапку окна, рядом с заголовком: это про само окно, а не про
  // заказ, и сверху оно не отодвигает вниз данные клиента.
  if(fromScan){
    const h3=ov.querySelector('.modal-head h3');
    if(h3)h3.insertAdjacentHTML('afterend',
      `<span style="margin-left:10px;font-size:12px;white-space:nowrap;color:${dupScan||!confident?'var(--rust)':'var(--muted)'}">${dupScan?'⚠️ Уже принят — проверьте':confident?'✅ Заказ найден':'⚠️ Сверьте данные'}</span>`);
  }
  const saveBtn=ov.querySelector('[data-save]');
  if(saveBtn)saveBtn.textContent=unmark?'↩ Снять отметку':dupScan?'✅ Это тот же заказ':'✅ Принял';
  const cancelBtn=ov.querySelector('[data-cancel]');
  if(cancelBtn){
    if(fromScan){
      // выход к ручному поиску — на случай, если нужного заказа нет и среди похожих
      cancelBtn.textContent='✕ Это не тот заказ';
      cancelBtn.onclick=()=>{closeSortModal(ov);renderSortManualPick(opts.data||{},others);};
    }else{
      cancelBtn.textContent='Отмена';
      cancelBtn.onclick=()=>closeSortModal(ov);
    }
  }
  const xBtn=ov.querySelector('.x');
  if(xBtn)xBtn.addEventListener('click',stopBarcodeScan);
  const scanBtn=ov.querySelector('#sortScanBarcode');
  if(scanBtn)scanBtn.onclick=()=>startBarcodeScan(ov);
  // выбор другого заказа из списка похожих — открываем окно уже для него
  ov.querySelectorAll('[data-sortother]').forEach(el=>el.onclick=()=>{
    const other=(S.orders||[]).find(x=>x.id===el.dataset.sortother);if(!other)return;
    closeSortModal(ov);
    openSortOrderModal(other,{fromScan:true,confident:true,data:opts.data,matches:[{o:other}].concat(matches.filter(m=>m.o.id!==other.id))});
  });
  return ov;
}
// закрытие окна вручную: showModal прячет плавающую панель пагинации, её надо вернуть
function closeSortModal(ov){
  stopBarcodeScan();
  ov.remove();
  if(typeof syncModalOpenClass==='function')syncModalOpenClass();
  document.querySelectorAll('.orders-pager[data-hidden-by-modal]').forEach(p=>{p.style.display='';delete p.dataset.hiddenByModal;});
}

// ==================== СКАНЕР ШТРИХ-КОДА ====================
// Камера включается прямо в окне заказа и читает код живьём, без снимка: ИИ тут не
// нужен и был бы медленнее и дороже.
//
// Где есть BarcodeDetector (Chrome, Android) — берём его: он встроен в браузер,
// ничего качать не надо. Где нет (Safari, iPhone) — подгружаем ZXing с CDN, но
// только в момент нажатия кнопки, чтобы не тянуть библиотеку всем и всегда.
let _barcodeStream=null;   // поток камеры — его обязательно надо гасить, иначе камера останется включённой
let _barcodeTimer=null;
let _zxingReader=null;
function stopBarcodeScan(){
  if(_barcodeTimer){clearInterval(_barcodeTimer);_barcodeTimer=null;}
  if(_zxingReader){try{_zxingReader.reset();}catch(e){}_zxingReader=null;}
  if(_barcodeStream){_barcodeStream.getTracks().forEach(t=>t.stop());_barcodeStream=null;}
  const box=document.getElementById('sortScanBox');if(box)box.innerHTML='';
}
async function startBarcodeScan(ov){
  const box=ov.querySelector('#sortScanBox');if(!box)return;
  stopBarcodeScan();
  box.innerHTML=`
    <div style="margin-top:12px;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:#000;position:relative">
      <video id="sortScanVideo" playsinline muted style="width:100%;display:block;max-height:280px;object-fit:cover"></video>
      <div style="position:absolute;inset:18% 8%;border:2px solid rgba(255,255,255,.9);border-radius:8px;pointer-events:none"></div>
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px">
      <span class="hint" id="sortScanHint">Наведите камеру на штрих-код</span>
      <button type="button" class="btn ghost sm" id="sortScanStop">Отмена</button>
    </div>`;
  const stopBtn=box.querySelector('#sortScanStop');
  if(stopBtn)stopBtn.onclick=stopBarcodeScan;
  const video=box.querySelector('#sortScanVideo');
  const hint=box.querySelector('#sortScanHint');
  const done=code=>{
    const inp=ov.querySelector('#sortBarcode');
    if(inp)inp.value=code;
    stopBarcodeScan();
    toast('Штрих-код: '+code);
  };
  try{
    _barcodeStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}}});
  }catch(e){
    console.error('камера',e);
    box.innerHTML=`<p class="hint" style="color:var(--rust);margin-top:10px">Камера недоступна: ${esc(String(e&&e.message||e))}. Введите код вручную.</p>`;
    return;
  }
  video.srcObject=_barcodeStream;
  try{await video.play();}catch(e){}
  if(box)box.scrollIntoView({block:'nearest',behavior:'smooth'});
  if('BarcodeDetector' in window){
    // Список форматов у браузеров разный: чего он не умеет, того просить нельзя —
    // конструктор ругнётся, и сканер не откроется вовсе. Поэтому пересекаем свой
    // список с тем, что браузер объявляет сам.
    let det=null;
    try{
      const want=['code_128','code_39','ean_13','ean_8','itf','qr_code'];
      const have=await window.BarcodeDetector.getSupportedFormats();
      const formats=want.filter(f=>have.includes(f));
      if(formats.length)det=new window.BarcodeDetector({formats});
    }catch(e){console.error('BarcodeDetector',e);}
    if(det){
      _barcodeTimer=setInterval(async()=>{
        try{
          const found=await det.detect(video);
          if(found&&found.length&&found[0].rawValue)done(found[0].rawValue.trim());
        }catch(e){/* кадр не разобрался — просто ждём следующий */}
      },300);
      return;
    }
  }
  // запасной путь для Safari/iPhone
  if(hint)hint.textContent='Готовим сканер…';
  try{
    await loadScriptOnce('https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js');
  }catch(e){
    box.innerHTML='<p class="hint" style="color:var(--rust);margin-top:10px">Сканер не загрузился — проверьте интернет или введите код вручную.</p>';
    stopBarcodeScan();return;
  }
  if(!window.ZXing){
    box.innerHTML='<p class="hint" style="color:var(--rust);margin-top:10px">Сканер не загрузился — введите код вручную.</p>';
    stopBarcodeScan();return;
  }
  if(hint)hint.textContent='Наведите камеру на штрих-код';
  _zxingReader=new window.ZXing.BrowserMultiFormatReader();
  _zxingReader.decodeFromStream(_barcodeStream,video,(res,err)=>{
    if(res&&res.getText)done(String(res.getText()).trim());
  });
}

// ==================== ПЕЧАТЬ С ТЕЛЕФОНА ЧЕРЕЗ ПРИЛОЖЕНИЕ ПРИНТЕРА (14.12.2026) ====================
// Термопринтер подключён к телефону кладовщика, печатает его приложение (Open Label). Страница сама
// в чужое приложение файл отдать не может — только через «Поделиться». Поэтому: кладовщик нажал
// «Принял» → телефон занимает отметку печати (её больше не напечатает компьютер с автопечатью),
// собирает этикетку 100×150 мм и показывает одну кнопку «Отправить в Open Label» — она открывает
// «Поделиться» с готовым PDF, там выбирают Open Label. Почтовому — форма 5 (тот же бланк, что A4,
// повёрнутый на этикетку), курьерскому — накладная QP Express. Галочка — своя у каждого устройства.
const PHONE_PRINT_KEY='jyldam_phone_print';
let _phoneLast=null;   // {bytes,name} — последняя этикетка, для «↻ Ещё раз»
let _phonePngs=null;   // те же бланки картинками PNG — запасной путь, если приложение принтера не открывает PDF
function phonePrintOn(){try{return localStorage.getItem(PHONE_PRINT_KEY)==='1';}catch(e){return false;}}
function setPhonePrint(on){try{localStorage.setItem(PHONE_PRINT_KEY,on?'1':'0');}catch(e){}}
// накладная QP Express одного заказа → страница 100×150. Накладная занимает верхнюю половину A4
// (или весь лист, когда товаров много) — её и кладём на этикетку, повернув, чтобы было крупнее.
async function qpWaybillToThermal(a4Bytes,full){
  await ensurePdfLib();
  const {PDFDocument,degrees}=PDFLib;
  const src=await PDFDocument.load(a4Bytes);
  const out=await PDFDocument.create();
  const sp=src.getPages()[0];const W=sp.getWidth(),H=sp.getHeight();
  const box=full?{left:0,bottom:0,right:W,top:H}:{left:0,bottom:H/2,right:W,top:H};
  const em=await out.embedPage(sp,box);
  const bw=box.right-box.left,bh=box.top-box.bottom;
  const page=out.addPage([LABEL_W,LABEL_H]);
  if(full){
    const sc=Math.min(LABEL_W/bw,LABEL_H/bh);
    page.drawPage(em,{x:(LABEL_W-bw*sc)/2,y:(LABEL_H-bh*sc)/2,xScale:sc,yScale:sc});
  }else{
    // поворот на 90°: ширина половины ложится вдоль длинной стороны этикетки
    const sc=Math.min(LABEL_H/bw,LABEL_W/bh);
    page.drawPage(em,{x:(LABEL_W+bh*sc)/2,y:(LABEL_H-bw*sc)/2,xScale:sc,yScale:sc,rotate:degrees(90)});
  }
  return await out.save();
}
// пачка почтовых бланков → этикетки 100×150, по одной на заказ.
// Бланк собирается из шаблона Казпочты (вложенные формы, прозрачность) — такой PDF приложение
// принтера Open Label не открывает (накладные открывает). Поэтому бланк отдаём КАРТИНКОЙ:
// каждая этикетка отрисовывается в 203 точки на дюйм (родное разрешение термопринтера) и
// кладётся в простой PDF одной картинкой на страницу.
async function phoneLabelsBytes(orders){
  const bc=[];   // штрих-коды по страницам: рисуются уже по точкам принтера (mailBcOverlay)
  const a4=await generateMailLabelsPdf(mailLabelItems(orders),{wideBc:true,bcRaster:bc});
  const th=a4?await a4LabelsToThermal(a4):null;
  const pngs=[];_phonePngs=null;
  try{const r=th?await pdfRasterize(th,203,(cx,i,k)=>mailBcOverlay(cx,bc[i],k),pngs):null;if(r&&pngs.length)_phonePngs=pngs;return r;}
  catch(e){console.error('бланк картинкой',e);toast('Не удалось подготовить бланк: '+(e&&e.message||e));return null;}
}
let _pdfjsP=null;
function loadPdfJs(){
  if(window.pdfjsLib)return Promise.resolve(window.pdfjsLib);
  if(_pdfjsP)return _pdfjsP;
  const base='https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/';
  _pdfjsP=new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=base+'pdf.min.js';
    sc.onload=()=>{if(!window.pdfjsLib)return rej(new Error('pdf.js не загрузился'));window.pdfjsLib.GlobalWorkerOptions.workerSrc=base+'pdf.worker.min.js';res(window.pdfjsLib);};
    sc.onerror=()=>{_pdfjsP=null;rej(new Error('pdf.js не загрузился — проверьте интернет'));};document.head.appendChild(sc);});
  return _pdfjsP;
}
// ШТРИХ-КОД НА ЭТИКЕТКЕ — ПО ТОЧКАМ ПРИНТЕРА (15.12.2026: сканер не читал код с этикетки).
// Раньше код был картинкой внутри бланка; при переводе этикетки в картинку 203 dpi полоска
// в 2,2 точки выходила то в 2, то в 3 точки — ширины полос «плясали», и Code128 не читался.
// Теперь код рисуется прямо в готовую картинку: каждая полоса — ровно m точек (обычно 2),
// по краям — пустое поле. Место берётся из бланка A4 и переносится тем же поворотом и масштабом,
// что в a4LabelsToThermal.
function mailBcOverlay(cx,list,k){
  if(!list||!list.length||!window.JsBarcode)return;
  const s=LABEL_SCALE,x0=LABEL_W-LABEL_DY,y0=LABEL_DX;
  for(const b of list){
    try{
      // A4 (ax,ay) → этикетка (x0−s·ay, y0+s·ax) → картинка (lx·k, (LABEL_H−ly)·k)
      const left=Math.round((x0-s*b.ay1)*k),right=Math.round((x0-s*b.ay0)*k);
      const top=Math.round((LABEL_H-(y0+s*b.ax1))*k),bottom=Math.round((LABEL_H-(y0+s*b.ax0))*k);
      const len=bottom-top,thick=right-left;
      const cv=document.createElement('canvas');
      JsBarcode(cv,b.code,{format:'CODE128',width:1,height:1,displayValue:false,margin:0});
      const M=cv.width,row=cv.getContext('2d').getImageData(0,0,M,1).data;
      let m=Math.floor(len/(M+16));            // ширина модуля в точках, с полем 8 модулей с каждой стороны (с 26.12.2026 место 89 мм: код 78 мм → 4 точки)
      if(m<2&&Math.floor(len/(M+8))>=2)m=2;    // 2 точки важнее широкого поля
      if(m<1)m=1;
      const off=top+Math.floor((len-M*m)/2);
      cx.fillStyle='#fff';cx.fillRect(left,top,thick,len);
      cx.fillStyle='#000';
      for(let i=0;i<M;i++)if(row[i*4]<128)cx.fillRect(left,off+i*m,thick,m);
    }catch(e){console.error('штрих-код на этикетке',e);}
  }
}
async function pdfRasterize(bytes,dpi,over,pngs){
  const lib=await loadPdfJs();
  await ensurePdfLib();
  const {PDFDocument}=PDFLib;
  const src=await lib.getDocument({data:new Uint8Array(bytes).slice()}).promise;
  const out=await PDFDocument.create();
  const sc=(dpi||203)/72;
  for(let i=1;i<=src.numPages;i++){
    const pg=await src.getPage(i);
    const vp1=pg.getViewport({scale:1}),vp=pg.getViewport({scale:sc});
    const cv=document.createElement('canvas');cv.width=Math.round(vp.width);cv.height=Math.round(vp.height);
    const cx=cv.getContext('2d');cx.fillStyle='#fff';cx.fillRect(0,0,cv.width,cv.height);
    await pg.render({canvasContext:cx,viewport:vp}).promise;
    // термопринтер серое печатает точками — текст выходит бледным и «рваным».
    // Делаем картинку чисто чёрно-белой: штрих-код и мелкий текст печатаются чётко.
    const im=cx.getImageData(0,0,cv.width,cv.height),px=im.data;
    for(let k=0;k<px.length;k+=4){const v=(px[k]*299+px[k+1]*587+px[k+2]*114)/1000<185?0:255;px[k]=px[k+1]=px[k+2]=v;px[k+3]=255;}
    cx.putImageData(im,0,0);
    if(over)over(cx,i-1,sc);
    if(pngs){const pb=await new Promise(r=>cv.toBlob(r,'image/png'));if(pb)pngs.push(pb);}
    // САМЫЙ ПРОСТОЙ PDF (15.12.2026: Open Label на iPhone снова не открывал файл): картинка 1 бит
    // на точку, DeviceGray, без прозрачности (PNG из canvas всегда с альфа-каналом → маска SMask).
    const W=cv.width,H=cv.height,bpr=Math.ceil(W/8),bits=new Uint8Array(bpr*H).fill(255),d=cx.getImageData(0,0,W,H).data;
    for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(d[(y*W+x)*4]<128)bits[y*bpr+(x>>3)]&=~(128>>(x&7));
    const stream=out.context.flateStream(bits,{Type:'XObject',Subtype:'Image',Width:W,Height:H,ColorSpace:'DeviceGray',BitsPerComponent:1});
    const ref=out.context.register(stream);
    const page=out.addPage([vp1.width,vp1.height]);
    const nm=page.node.newXObject('Im',ref);
    page.pushOperators(PDFLib.pushGraphicsState(),PDFLib.concatTransformationMatrix(vp1.width,0,0,vp1.height,0,0),PDFLib.drawObject(nm),PDFLib.popGraphicsState());
    cv.width=cv.height=0;
  }
  return await out.save({useObjectStreams:false});
}
// пачка накладных: каждая накладная своей этикеткой (на A4 их по две — так не годится)
async function phoneWaybillsBytes(orders){
  await ensurePdfLib();
  const {PDFDocument}=PDFLib;
  const out=await PDFDocument.create();
  for(const it of orderWaybillItems(orders)){
    const n=Math.max(1,(it.lines||[]).length);
    const a4=await generateQpWaybillsPdf([it]);
    if(!a4)return null;
    const one=await PDFDocument.load(await qpWaybillToThermal(a4,n*9>(QPW.H/2-357)));
    const pg=await out.copyPages(one,one.getPageIndices());
    pg.forEach(p=>out.addPage(p));
  }
  return await out.save();
}
// iPhone в Safari: «Поделиться» с одним файлом не показывает Open Label (видео склада 14.12.2026),
// а «Поделиться» самого Safari с открытым PDF — показывает. Поэтому там PDF открывается вкладкой.
function phoneIosSafari(){const u=navigator.userAgent||'';return /iPhone|iPad|iPod/.test(u)&&!/JyldamApp/.test(u);}
async function phoneShareFile(bytes,name){
  if(phoneIosSafari()){
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    const w=window.open(url,'_blank');
    if(!w)location.href=url;
    setTimeout(()=>URL.revokeObjectURL(url),600000);
    return true;
  }
  const file=new File([bytes],name,{type:'application/pdf'});
  try{
    if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file]});return true;}
  }catch(e){if(e&&e.name==='AbortError')return false;console.error('поделиться этикеткой',e);toast('«Поделиться» не открылось ('+(e&&e.name||e)+') — открываю файл');}
  // нет «Поделиться» для файлов (часть браузеров) — скачиваем: в приложении Jyldam скачанный файл
  // сам открывает «Поделиться», в браузере его открывают из загрузок
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
  return true;
}
// запасной путь: бланки картинками PNG (по картинке на этикетку) — «Сохранить изображение» в Фото
// или сразу в приложение принтера, если оно принимает картинки
async function phoneShareImages(pngs,name){
  const base=String(name||'Бланк').replace(/\.pdf$/i,'');
  const files=pngs.map((b,i)=>new File([b],base+(pngs.length>1?'_'+(i+1):'')+'.png',{type:'image/png'}));
  try{
    if(navigator.canShare&&navigator.canShare({files})){await navigator.share({files});return true;}
  }catch(e){if(e&&e.name==='AbortError')return false;console.error('поделиться картинкой',e);}
  const url=URL.createObjectURL(files[0]);
  const w=window.open(url,'_blank');if(!w)location.href=url;
  setTimeout(()=>URL.revokeObjectURL(url),600000);
  if(files.length>1)toast('Открыта первая картинка из '+files.length);
  return true;
}
function phoneShareSheet(bytes,name,o,kind,count,sent){
  _phoneLast={bytes,name};
  const pngs=kind==='mail'?_phonePngs:null;
  count=count||1;
  const ov=document.createElement('div');
  ov.className='phprint-ov';
  ov.innerHTML=`<div class="phprint-box">
    <div class="phprint-t">${o?`${kind==='mail'?'Бланк почты':'Накладная'} готова · заказ ${esc(o.code||'')}`:`${kind==='mail'?'Бланков':'Накладных'} готово: ${count}`}</div>
    <div class="phprint-s">${o?esc(o.client||''):'одним файлом, по этикетке на заказ'}</div>
    ${sent?`<div class="phprint-h" style="font-weight:600;color:#1a7f3c">${sent==='tab'?'✓ Этикетка открыта в новой вкладке: там нажмите «Поделиться» (квадрат со стрелкой) → Open Label.':'✓ Файл скачан: в окне «Поделиться» выберите Open Label.'}</div>`:''}
    <button class="btn ${sent?'ghost':'primary'} phprint-go">${sent?'↻ Открыть ещё раз':'🖨 Отправить в Open Label'}</button>
    ${sent?'':`<div class="phprint-h">${phoneIosSafari()?'Откроется бланк — внизу нажмите «Поделиться» (квадрат со стрелкой) и выберите Open Label.':'Откроется «Поделиться» — выберите Open Label и напечатайте.'} Этикетка 100×150 мм.</div>`}
    ${pngs&&pngs.length?`<button class="btn ghost phprint-img">🖼 Если Open Label не открывает — отправить картинкой</button>
    <div class="phprint-h">Картинку можно сохранить в «Фото» (Сохранить изображение) и выбрать её в Open Label.</div>`:''}
    <button class="btn ghost phprint-x">Закрыть</button></div>`;
  document.body.appendChild(ov);
  const close=()=>ov.remove();
  ov.querySelector('.phprint-x').onclick=close;
  ov.querySelector('.phprint-go').onclick=async()=>{const ok=await phoneShareFile(bytes,name);if(ok)close();};
  const ib=ov.querySelector('.phprint-img');
  if(ib)ib.onclick=async()=>{const ok=await phoneShareImages(pngs,name);if(ok)close();};
}
/* «ПРИНЯЛ» — И ФАЙЛ СРАЗУ ОТКРЫВАЕТСЯ (15.12.2026, просьба владельца: на iPhone было
   слишком много нажатий). Safari открывает новую вкладку только прямо в нажатии, а этикетка
   собирается секунды — поэтому пустая вкладка открывается в самом «Принял» (phonePrintPrep,
   до первого await), а готовый PDF потом кладётся в неё. Не вышло (не готово, уже печатали) —
   вкладка закрывается. В приложении Jyldam и на Android файл сразу скачивается. */
let _phoneWin=null;
function phoneWinDrop(){try{if(_phoneWin&&!_phoneWin.closed)_phoneWin.close();}catch(e){}_phoneWin=null;}
function phonePrintPrep(){
  phoneWinDrop();
  if(!phonePrintOn()||!phoneIosSafari())return;
  let w=null;try{w=window.open('','_blank');}catch(e){}
  if(!w)return;
  try{w.document.write('<!DOCTYPE html><meta name="viewport" content="width=device-width"><title>Этикетка</title><body style="font:600 20px -apple-system,sans-serif;padding:60px 24px;text-align:center;color:#294397">Готовим этикетку…</body>');w.document.close();}catch(e){}
  _phoneWin=w;
}
function phoneDownload(bytes,name){
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
function phoneDeliver(bytes,name,o,kind){
  _phoneLast={bytes,name};
  const w=_phoneWin;_phoneWin=null;
  if(w&&!w.closed){
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));
    try{w.location.href=url;setTimeout(()=>URL.revokeObjectURL(url),600000);phoneShareSheet(bytes,name,o,kind,1,'tab');return;}
    catch(e){try{w.close();}catch(e2){}URL.revokeObjectURL(url);}
  }
  if(!phoneIosSafari()){phoneDownload(bytes,name);phoneShareSheet(bytes,name,o,kind,1,'dl');return;}
  phoneShareSheet(bytes,name,o,kind);
}
/* «ПРИНЯЛ» НА НОУТБУКЕ — ФАЙЛ СРАЗУ СКАЧИВАЕТСЯ (15.12.2026, просьба владельца). Галочка
   «Скачивать файл сразу после «Принял»» своя у каждого устройства (jyldam_dl_after_accept),
   формат — A4 или 100×150 (jyldam_dl_fmt). Отметка печати занимается так же, как у автопечати:
   второе устройство этот заказ не напечатает. Не собралось — отметка снимается. */
const DL_AFTER_KEY='jyldam_dl_after_accept';
function dlAfterOn(){try{return localStorage.getItem(DL_AFTER_KEY)==='1';}catch(e){return false;}}
function setDlAfter(on){try{localStorage.setItem(DL_AFTER_KEY,on?'1':'0');}catch(e){}}
function dlFmt(){try{return localStorage.getItem('jyldam_dl_fmt')==='label'?'label':'a4';}catch(e){return 'a4';}}
async function dlAfterAccept(o){
  try{
    const thermal=dlFmt()==='label';
    if(isCourierDelivery(o.delivery_id)){
      if(!('waybill_printed_at' in o)||o.waybill_printed_at)return;
      const {claimed,error}=await claimWaybills([o]);
      if(error){toast('Не удалось отметить накладную: '+error.message);return;}
      if(!claimed.length){toast('Накладную этого заказа уже печатали');return;}
      const cp=await courierPrintBytes(claimed,thermal,async qp=>{
        const it=orderWaybillItems(qp);
        let b=await generateQpWaybillsPdf(it);
        if(b&&thermal){const n=Math.max(1,(it[0].lines||[]).length);b=await qpWaybillToThermal(b,n*9>(QPW.H/2-357));}
        return b;
      });
      const bytes=cp.bytes;
      if(!bytes&&!cp.fail){toast('Заказ не из чата — бланк не нужен, у партнёра свой');return;}
      if(!bytes){await sb.from('orders').update({waybill_printed_at:null,waybill_printed_by:null}).eq('id',o.id);toast('Не удалось собрать накладную');return;}
      _lastWaybillSheet=bytes;
      phoneDownload(bytes,`Накладная_${o.code||''}.pdf`);
      toast('Накладная скачана · заказ '+(o.code||''));
      return;
    }
    let cur=null;
    for(let i=0;i<3;i++){
      const {data}=await sb.from('orders').select('*').eq('id',o.id).single();
      cur=data;if(cur&&cur.post_ip_id&&String(cur.track||'').trim())break;
      await new Promise(r=>setTimeout(r,1200));
    }
    if(cur)Object.assign(o,cur);
    if(o.label_printed_at)return;
    if(!o.post_ip_id||!String(o.track||'').trim()){
      toast('Бланк не готов: у заказа нет '+(!o.post_ip_id?'«ИП для Почты»':'трек-номера')+'. Впишите вес — система поставит их сама');
      return;
    }
    const {claimed,error}=await claimLabels([o]);
    if(error){toast('Не удалось отметить бланк: '+error.message);return;}
    if(!claimed.length){toast('Бланк этого заказа уже печатали');return;}
    const bytes=thermal?await phoneLabelsBytes(claimed):await buildMailLabelSheet(claimed);
    if(!bytes){await unclaimLabels(claimed);toast('Не удалось собрать бланк');return;}
    _lastLabelSheet=bytes;
    phoneDownload(bytes,`Бланк_${o.code||''}.pdf`);
    toast('Бланк скачан · заказ '+(o.code||''));
  }catch(e){
    console.error('скачивание после «Принял»',e);
    toast('Ошибка: '+(e&&e.message||e));
  }
}
// зовётся после удачного «Принял» на этом устройстве
async function phonePrintAfterAccept(o){
  if(!phonePrintOn()){phoneWinDrop();if(dlAfterOn()&&o&&o.sorted_at)return dlAfterAccept(o);return;}
  if(!o||!o.sorted_at){phoneWinDrop();return;}
  try{
    const courier=isCourierDelivery(o.delivery_id);
    if(courier){
      if(!('waybill_printed_at' in o)||o.waybill_printed_at){phoneWinDrop();return;}
      const {claimed,error}=await claimWaybills([o]);
      if(error){toast('Не удалось отметить накладную: '+error.message);phoneWinDrop();return;}
      if(!claimed.length){toast('Накладную этого заказа уже печатали');phoneWinDrop();return;}
      const cp=await courierPrintBytes(claimed,true,async qp=>{
        const it=orderWaybillItems(qp);
        const n=Math.max(1,(it[0].lines||[]).length);
        const full=n*9>(QPW.H/2-357);   // то же правило, что в generateQpWaybillsPdf: много товаров — накладная на весь лист
        const a4=await generateQpWaybillsPdf(it);
        return a4?await qpWaybillToThermal(a4,full):null;
      });
      if(!cp.bytes&&!cp.fail){toast('Заказ не из чата — бланк не нужен, у партнёра свой');phoneWinDrop();return;}
      if(!cp.bytes){await sb.from('orders').update({waybill_printed_at:null,waybill_printed_by:null}).eq('id',o.id);toast('Не удалось собрать накладную');phoneWinDrop();return;}
      const bytes=cp.bytes;
      phoneDeliver(bytes,`Накладная_${o.code||''}.pdf`,o,'courier');
      return;
    }
    // почтовому бланку нужны ИП и трек — их ставит база по весу, читаем заказ заново
    let cur=null;
    for(let i=0;i<3;i++){
      const {data}=await sb.from('orders').select('*').eq('id',o.id).single();
      cur=data;if(cur&&cur.post_ip_id&&String(cur.track||'').trim())break;
      await new Promise(r=>setTimeout(r,1200));
    }
    if(cur)Object.assign(o,cur);
    if(o.label_printed_at){phoneWinDrop();return;}
    if(!o.post_ip_id||!String(o.track||'').trim()){
      phoneWinDrop();
      toast('Бланк не готов: у заказа нет '+(!o.post_ip_id?'«ИП для Почты»':'трек-номера')+'. Впишите вес — система поставит их сама');
      return;
    }
    const {claimed,error}=await claimLabels([o]);
    if(error){toast('Не удалось отметить бланк: '+error.message);phoneWinDrop();return;}
    if(!claimed.length){toast('Бланк этого заказа уже печатали');phoneWinDrop();return;}
    const bytes=await phoneLabelsBytes(claimed);
    if(!bytes){await unclaimLabels(claimed);toast('Не удалось собрать бланк');phoneWinDrop();return;}
    phoneDeliver(bytes,`Бланк_${o.code||''}.pdf`,o,'mail');
  }catch(e){
    phoneWinDrop();
    console.error('печать с телефона',e);
    toast('Ошибка печати: '+(e&&e.message||e));
  }
}
