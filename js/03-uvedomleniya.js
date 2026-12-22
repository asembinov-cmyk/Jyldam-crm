
/* ================= МОДУЛЬ: УВЕДОМЛЕНИЯ (лента активности) ================= */
// правила отображения событий: иконка, важность, текст
const NOTIFY_RULES={
  create:{icon:'➕',level:'info',verb:'создал'},
  update:{icon:'✏️',level:'info',verb:'изменил'},
  delete:{icon:'🗑',level:'warn',verb:'удалил'},
  status:{icon:'🔄',level:'info',verb:'сменил статус'},
  ket:   {icon:'📤',level:'ok',  verb:'отправил в KET'},
  login: {icon:'🔑',level:'muted',verb:'вошёл в систему'},
  logout:{icon:'🚪',level:'muted',verb:'вышел'},
};
// категория события (для фильтров)
function notifyCategory(a){
  const e=a.entity||'';
  if(e==='orders')return 'orders';
  if(e==='pickups')return 'pickups';
  if(e==='profiles'||e==='roles'||e==='auth')return 'staff';
  if(['couriers','order_couriers','sales_managers','processors','partners','cities','districts','statuses','order_statuses','delivery_types','courier_cities','post_ips','warehouses'].includes(e))return 'dict';
  if(e==='shipments')return 'intercity';
  return 'other';
}
let nf={cat:'',action:'',mine:false};
let _nfEventsOpen=false; // блок «Важные события» свёрнут по умолчанию

// ── СБОР ЗАДАЧ И ПРОБЛЕМ (то, что требует действия) ──
function notifyIssues(){
  // Барахолка — отдельная ветка: заказы приходят готовым реестром, менеджер их не
  // заполняет и склад не сортирует. Их «проблемы» забивали бы список чужой работой.
  const orders=mainOrders();const pickups=S.pickups||[];
  const today=localToday();
  const issues=[];
  const isMine=o=>{ // для курьера — только его заказы/заявки
    if(!isCourier())return true;
    const me=(S.me&&S.me.id);
    return o.courier_id===me||o.order_courier_id===me;
  };
  // ── ЗАКАЗЫ: незаполненные поля
  const noPhone=orders.filter(o=>!o.phone&&isMine(o));
  const noClient=orders.filter(o=>!o.client&&isMine(o));
  const noSum=orders.filter(o=>(!o.order_sum||parseFloat(o.order_sum)===0)&&!o.paid_by_sender&&isMine(o));
  if(isStaff()){
    if(noPhone.length)issues.push({lvl:'crit',ico:'📵',title:`${noPhone.length} заказов без телефона`,desc:'Без телефона нельзя доставить и отправить в KET',act:'orders',filter:{missing:'phone'}});
    if(noClient.length)issues.push({lvl:'warn',ico:'👤',title:`${noClient.length} заказов без ФИО клиента`,desc:'Заполните получателя',act:'orders',filter:{missing:'client'}});
    if(noSum.length)issues.push({lvl:'info',ico:'₸',title:`${noSum.length} заказов без суммы`,desc:'Проверьте стоимость доставки',act:'orders'});
  }
  // ── ЗАЯВКИ: без курьера
  const noCourier=pickups.filter(p=>!p.courier_id&&(p.pickup_date||'').slice(0,10)>=today);
  if(isStaff()&&noCourier.length)issues.push({lvl:'crit',ico:'🚚',title:`${noCourier.length} заявок без курьера`,desc:'Назначьте заборщика на сегодня/будущее',act:'pickups'});
  // ── ЗАЯВКИ курьеру: его заявки на сегодня
  if(isCourier()){
    const me=(S.me&&S.me.id);
    const mine=pickups.filter(p=>p.courier_id===me&&(p.pickup_date||'').slice(0,10)===today);
    const notDone=mine.filter(p=>{const st=statusObj(p.status_id);return !st||!/забрал|завершен|выполн/i.test(st.name||'');});
    if(notDone.length)issues.push({lvl:'crit',ico:'📋',title:`У вас ${notDone.length} заявок на сегодня`,desc:'Не забудьте забрать посылки',act:'pickups'});
    const noPhotos=(S.orders||[]).filter(o=>o.order_courier_id===me&&!(Array.isArray(o.photos)&&o.photos.length));
    if(noPhotos.length)issues.push({lvl:'warn',ico:'📷',title:`${noPhotos.length} ваших заказов без фото`,desc:'Добавьте фото бланка',act:'orders'});
  }
  return issues;
}

// ── СВОДКА ДНЯ (для руководителя/персонала) ──
// ── НЕОБЫЧНЫЕ СОБЫТИЯ (аномалии, а не вся лента) ──
function notifyHighlights(){
  const orders=mainOrders();const out=[];
  const today=localToday();
  const dayCount=d=>orders.filter(o=>(o.pickup_date||o.created_at||'').slice(0,10)===d).length;
  // считаем заказы по дням за последние 30 дней
  const days=[];
  for(let i=0;i<30;i++){const d=new Date();d.setDate(d.getDate()-i);days.push(d.toISOString().slice(0,10));}
  const counts=days.map(dayCount).filter(n=>n>0);
  const tCount=dayCount(today);
  if(counts.length>3){
    const max=Math.max(...counts.slice(1)); // максимум без сегодня
    const avg=Math.round(counts.slice(1).reduce((a,b)=>a+b,0)/(counts.length-1));
    if(tCount>max&&tCount>0)out.push({ico:'🏆',lvl:'ok',title:`Сегодня рекорд: ${tCount} заказов`,desc:`Прошлый максимум — ${max}`});
    else if(avg&&tCount>0&&tCount<avg*0.6)out.push({ico:'📉',lvl:'warn',title:`Сегодня заказов меньше обычного: ${tCount}`,desc:`Средний день — ${avg} заказов`});
    else if(avg&&tCount>avg*1.4)out.push({ico:'📈',lvl:'ok',title:`Сегодня заказов больше обычного: ${tCount}`,desc:`Средний день — ${avg} заказов`});
  }
  // новые партнёры (появились за последние 7 дней)
  const weekAgo=(()=>{const d=new Date();d.setDate(d.getDate()-7);return d.toISOString().slice(0,10);})();
  const newPartners=(S.partners||[]).filter(p=>(p.created_at||'').slice(0,10)>=weekAgo);
  newPartners.slice(0,3).forEach(p=>out.push({ico:'🤝',lvl:'ok',title:`Новый партнёр: ${p.name||''}`,desc:'Подключён за последнюю неделю'}));
  // партнёры, которые давно не давали заказов (были активны, но 14+ дней тишина)
  const pickupById={};(S.pickups||[]).forEach(p=>{pickupById[p.id]=p;});
  const lastOrderByPartner={};
  orders.forEach(o=>{
    let pid=o.partner_id;
    if(!pid&&o.pickup_id&&pickupById[o.pickup_id])pid=pickupById[o.pickup_id].partner_id;
    if(!pid)return;
    const d=(o.pickup_date||o.created_at||'').slice(0,10);
    if(!lastOrderByPartner[pid]||d>lastOrderByPartner[pid])lastOrderByPartner[pid]=d;
  });
  const twoWeeks=(()=>{const d=new Date();d.setDate(d.getDate()-14);return d.toISOString().slice(0,10);})();
  const sleeping=Object.entries(lastOrderByPartner).filter(([pid,d])=>d<twoWeeks).slice(0,3);
  sleeping.forEach(([pid,d])=>out.push({ico:'😴',lvl:'warn',title:`Партнёр «${partnerName(pid)}» молчит`,desc:`Последний заказ — ${fmtDate(d)}`}));
  return out;
}

// важные события (сырые) — для сворачиваемого блока
function notifyEvents(){
  const log=S.activityLog||[];
  return log.filter(a=>['create','delete','ket'].includes(a.action)).slice(0,20);
}

// ── ИИ-ИНСАЙТЫ: выводы и рекомендации по данным ──
let _aiInsights=null,_aiInsightsLoading=false;
async function loadAiInsights(){
  if(_aiInsightsLoading)return;
  _aiInsightsLoading=true;
  const box=$('nfAiBox');
  if(box)box.innerHTML='<div class="nf-ai-load">🤖 Анализирую данные…</div>';
  try{
    const summary=aiBuildDataSummary();
    const system='Ты — аналитик логистической компании. Найди 3-5 ВАЖНЫХ наблюдений для руководителя: аномалии, падения, риски, возможности. Для каждого — конкретная рекомендация.\nВерни ТОЛЬКО валидный JSON-массив, без markdown и пояснений:\n[{"icon":"📉","title":"краткий вывод","action":"что сделать"}]\nСтрого: title не длиннее 80 символов, action не длиннее 60 символов, максимум 5 элементов. По-русски. Только выводы из данных, не выдумывай.';
    const prompt=`Данные компании (JSON):\n${JSON.stringify(summary)}\n\nНайди важные наблюдения и дай рекомендации.`;
    const r=await callAI({system,prompt,model:'claude-sonnet-5',max_tokens:2000});
    if(r.error)throw new Error(r.error);
    let txt=(r.text||'').trim();
    txt=txt.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'').trim();
    let arr=null;
    // 1) пробуем разобрать как есть
    try{arr=JSON.parse(txt);}catch(e){
      // 2) вырезаем массив из текста
      const m=txt.match(/\[[\s\S]*\]/);
      if(m){try{arr=JSON.parse(m[0]);}catch(e2){}}
      // 3) спасаем обрезанный ответ: собираем целые объекты
      if(!arr){
        const objs=[];const re=/\{[^{}]*"title"[^{}]*\}/g;let mm;
        while((mm=re.exec(txt))!==null){try{objs.push(JSON.parse(mm[0]));}catch(e3){}}
        if(objs.length)arr=objs;
      }
    }
    if(Array.isArray(arr)&&arr.length){
      _aiInsights=arr.filter(x=>x&&x.title).slice(0,6);
    }else if(txt){
      _aiInsights=[{icon:'💡',title:'Анализ ИИ',action:txt.slice(0,600)}];
    }else{
      _aiInsights=[{icon:'ℹ️',title:'Нет выводов',action:'ИИ не нашёл значимых наблюдений'}];
    }
  }catch(e){
    _aiInsights=[{icon:'⚠️',title:'Не удалось получить выводы',action:String(e&&e.message||e).slice(0,140)}];
  }
  _aiInsightsLoading=false;
  renderNotify();
}

let notifyTrashCollapsed=true; // корзина свёрнута при открытии раздела — в ней сотни записей
// и они оттесняют вниз выводы и важные изменения. Разворачивается кликом по заголовку,
// выбор держится до перезагрузки страницы.
/* ================= ОБЪЁМЫ ПАРТНЁРОВ ПО ГОРОДАМ ================= */
// Сколько заказов даёт каждый партнёр в каждом городе за месяц: всего, в среднем в день,
// максимум за день и разбивка курьерские/почтовые. Просьба владельца 05.10.2026.
//
// МЕСЯЦ СЧИТАЕТСЯ ПО ДАТЕ ЗАБОРА, а при её отсутствии по дате создания — ровно как в
// Калькуляции (`ordersInOrderMonth`). Иначе два экрана про одни и те же заказы показывали
// бы разные числа, и выяснять, какое верное, пришлось бы руками.
//
// «В среднем в день» делится на ДНИ С ЗАКАЗАМИ, а не на календарные дни месяца: партнёр,
// который возит раз в неделю, иначе выглядел бы мелким, хотя в свой день привозит полсотни
// (те же грабли уже разбирали в сводке для ИИ-помощника, раздел 8p).
let nfVolMonth='';      // YYYY-MM; пусто — самый свежий месяц с заказами
let nfVolQ='';          // поиск по партнёру и городу
let nfVolCity='';       // фильтр города забора; '' — все, '-' — город не указан
let nfVolBar=false;     // считать ли Барахолку
const NF_VOL_LIMIT=300; // строк на экране — дальше таблица нечитаема, сужайте поиском
// Город партнёра для этой сводки: где ЗАБРАЛИ посылку. Если у заказа города нет —
// берём город из карточки партнёра, иначе половина строк была бы «не указан».
function nfVolCityId(o){
  if(o.pickup_city_id)return o.pickup_city_id;
  if(o.partner_id){const p=(S.partners||[]).find(x=>x.id===o.partner_id);if(p&&p.city_id)return p.city_id;}
  return '';
}
const nfVolMonthOf=o=>(o.pickup_date||o.created_at||'').slice(0,7);
function nfVolOrders(){
  const list=nfVolBar?(S.orders||[]):mainOrders();
  return list;
}
// Месяцы, по которым вообще есть заказы — новые сверху
function nfVolMonths(){
  const set=new Set();
  nfVolOrders().forEach(o=>{const m=nfVolMonthOf(o);if(m)set.add(m);});
  return [...set].sort((a,b)=>b.localeCompare(a));
}
function nfVolRows(month){
  const by={};
  nfVolOrders().forEach(o=>{
    if(nfVolMonthOf(o)!==month)return;
    const partner=orderPartnerLabel(o);
    const cityId=nfVolCityId(o);
    const key=partner+'|'+cityId;
    if(!by[key])by[key]={key,partner,cityId,total:0,courier:0,mail:0,noType:0,byDay:{}};
    const g=by[key];
    g.total++;
    if(!o.delivery_id)g.noType++;
    else if(isCourierDelivery(o.delivery_id))g.courier++;
    else g.mail++;
    const d=(o.pickup_date||o.created_at||'').slice(0,10);
    if(d)g.byDay[d]=(g.byDay[d]||0)+1;
  });
  const rows=Object.values(by).map(g=>{
    const days=Object.keys(g.byDay).length;
    const max=days?Math.max(...Object.values(g.byDay)):0;
    return {...g,days,max,avg:days?g.total/days:0};
  });
  rows.sort((a,b)=>b.total-a.total||a.partner.localeCompare(b.partner,'ru'));
  return rows;
}
function nfVolFiltered(rows){
  const q=nfVolQ.trim().toLowerCase();
  return rows.filter(r=>{
    // '-' — это «город не указан»: пустую строку в <option value> отличить от «все города»
    // нельзя, а строки без города спрашивают отдельно — по ним не видно, откуда возят.
    if(nfVolCity==='-'&&r.cityId)return false;
    if(nfVolCity&&nfVolCity!=='-'&&r.cityId!==nfVolCity)return false;
    if(!q)return true;
    return (r.partner||'').toLowerCase().includes(q)
      ||(cityName(r.cityId)||'').toLowerCase().includes(q);
  });
}
// Города, по которым в этом месяце реально есть заказы — показывать весь справочник
// незачем, половина городов в заборах не участвует вовсе.
function nfVolCities(rows){
  const ids=[...new Set(rows.map(r=>r.cityId))];
  const named=ids.filter(Boolean).sort((a,b)=>(cityName(a)||'').localeCompare(cityName(b)||'','ru'));
  return {named,hasEmpty:ids.some(x=>!x)};
}
const nfVolMonthLabel=m=>{
  if(!m)return '';
  const names=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
  return names[parseInt(m.slice(5,7),10)-1]+' '+m.slice(0,4);
};
function partnerVolumePanelHtml(){
  const months=nfVolMonths();
  if(!nfVolMonth||!months.includes(nfVolMonth))nfVolMonth=months[0]||localToday().slice(0,7);
  const all=nfVolRows(nfVolMonth);
  const rows=nfVolFiltered(all);
  const shown=rows.slice(0,NF_VOL_LIMIT);
  // Итоги считаем по ВИДИМЫМ строкам, а не по всему месяцу: выбрали город — в итоге
  // должен стоять этот город, иначе строка «Итого» спорит с таблицей над ней.
  const sum=k=>rows.reduce((s,r)=>s+r[k],0);
  const cities=nfVolCities(all);
  // Партнёров считаем ПО ИМЕНАМ, а не по строкам: один партнёр возит из двух городов и
  // даёт две строки — иначе «партнёров» было бы больше, чем их есть на самом деле.
  const partnersCnt=new Set(rows.map(r=>r.partner)).size;
  const scopeLabel=nfVolCity?(nfVolCity==='-'?'город не указан':cityName(nfVolCity)):'все города';
  // Пока полная история не подъехала, в памяти только сегодняшние заказы — и таблица
  // показала бы один день вместо месяца. Честнее сказать это, чем нарисовать неверное.
  const loading=histPanelLoading('month',nfVolMonth);
  return `
    <div class="panel" style="margin-bottom:18px">
      <div class="panel-head"><h2>📦 Партнёры по городам</h2><span class="count">${rows.length}</span></div>
      <div class="hint" style="margin:0 20px 10px;color:var(--muted)">
        Сколько заказов даёт партнёр в каждом городе забора. Месяц считается по дате забора,
        а если её нет — по дате создания, как в Калькуляции. «В среднем» — по дням, когда
        заказы реально были.</div>
      ${loading?'<div class="loading" style="padding:30px">'+esc(histPanelText('month',nfVolMonth))+'</div>':`
      <div class="nf-vol-sum">
        <div class="nfv-i"><span>Партнёров</span><b>${partnersCnt}</b></div>
        <div class="nfv-i"><span>Заказов</span><b>${sum('total')}</b></div>
        <div class="nfv-i"><span>Курьерских</span><b>${sum('courier')}</b></div>
        <div class="nfv-i"><span>Почтовых</span><b>${sum('mail')}</b></div>
        ${sum('noType')?`<div class="nfv-i"><span>Без типа</span><b>${sum('noType')}</b></div>`:''}
        <div class="nfv-i nfv-scope"><span>${esc(nfVolMonthLabel(nfVolMonth))}</span><b>${esc(scopeLabel)}</b></div>
      </div>
      <div class="filters" style="padding:0 20px 14px">
        <select id="nfVolMonth">${months.map(m=>`<option value="${m}" ${nfVolMonth===m?'selected':''}>${esc(nfVolMonthLabel(m))}</option>`).join('')}</select>
        <select id="nfVolCity"><option value="">Город забора: все</option>
          ${cities.named.map(id=>`<option value="${id}" ${nfVolCity===id?'selected':''}>${esc(cityName(id))}</option>`).join('')}
          ${cities.hasEmpty?`<option value="-" ${nfVolCity==='-'?'selected':''}>— город не указан —</option>`:''}
        </select>
        <input class="search" id="nfVolQ" placeholder="Поиск: партнёр или город" value="${esc(nfVolQ)}">
        <label style="display:flex;align-items:center;gap:8px;white-space:nowrap;font-size:14px;cursor:pointer"><input type="checkbox" id="nfVolBar" ${nfVolBar?'checked':''} style="width:18px;height:18px;flex:none;min-width:0"><span>Считать Барахолку</span></label>
        <button class="btn btn-excel sm" id="nfVolExcel">⬇ Выгрузить Excel</button>
      </div>
      <div class="table-scroll" style="max-height:60vh;overflow-y:auto"><table class="resp-table"><thead><tr>
        <th style="width:44px">№</th><th>Партнёр</th><th>Город забора</th><th>Заказов</th><th>В среднем в день</th>
        <th>Макс за день</th><th>Дней</th><th>Курьерских</th><th>Почтовых</th>
      </tr></thead><tbody>
      ${shown.length?shown.map((r,i)=>`<tr>
        <td data-label="№" style="color:var(--muted)">${i+1}</td>
        <td data-label="Партнёр">${esc(r.partner)}</td>
        <td data-label="Город забора">${esc(cityName(r.cityId)||'— не указан —')}</td>
        <td data-label="Заказов"><a href="#" data-nfvolday="${esc(r.key)}"><b>${r.total}</b></a></td>
        <td data-label="В среднем в день">${r.avg.toFixed(1).replace('.',',')}</td>
        <td data-label="Макс за день">${r.max}</td>
        <td data-label="Дней">${r.days}</td>
        <td data-label="Курьерских">${r.courier}</td>
        <td data-label="Почтовых">${r.mail}${r.noType?`<small class="cell-time">+${r.noType} без типа</small>`:''}</td>
      </tr>`).join(''):`<tr><td colspan="9"><div class="empty" style="padding:24px"><div class="big">Ничего не найдено</div>${all.length?'Сузился поиск — очистите поле.':'За '+esc(nfVolMonthLabel(nfVolMonth))+' заказов нет.'}</div></td></tr>`}
      </tbody>${all.length?`<tfoot><tr>
        <td></td><td><b>Итого за ${esc(nfVolMonthLabel(nfVolMonth))}</b></td><td>${nfVolCity?esc(nfVolCity==='-'?'город не указан':cityName(nfVolCity)):rows.length+' строк'}</td>
        <td><b>${sum('total')}</b></td><td>—</td><td>—</td><td>—</td>
        <td><b>${sum('courier')}</b></td><td><b>${sum('mail')}</b></td>
      </tr></tfoot>`:''}</table></div>
      ${rows.length>NF_VOL_LIMIT?`<div class="hint" style="margin:10px 20px 14px;color:var(--rust)">
        Показаны первые ${NF_VOL_LIMIT} строк из ${rows.length} — сузьте поиском или выгрузите в Excel.</div>`:''}
      `}
    </div>`;
}
function bindPartnerVolumePanel(){
  const re=()=>{render();};
  if($('nfVolMonth'))$('nfVolMonth').onchange=e=>{nfVolMonth=e.target.value;re();};
  if($('nfVolCity'))$('nfVolCity').onchange=e=>{nfVolCity=e.target.value;re();};
  if($('nfVolBar'))$('nfVolBar').onchange=e=>{nfVolBar=e.target.checked;re();};
  if($('nfVolQ')){
    // перерисовываем только эту таблицу, иначе фокус уходит из поля на каждой букве
    $('nfVolQ').oninput=e=>{nfVolQ=e.target.value;nfVolRedraw();};
  }
  if($('nfVolExcel'))$('nfVolExcel').onclick=()=>nfVolExcel();
  $('main').querySelectorAll('[data-nfvolday]').forEach(a=>a.onclick=ev=>{
    ev.preventDefault();nfVolDayModal(a.dataset.nfvolday);
  });
}
// Перерисовка только панели: полный render() сбрасывал бы фокус в поле поиска.
function nfVolRedraw(){
  const panels=[...$('main').querySelectorAll('.panel')];
  const panel=panels.find(p=>{const h=p.querySelector('.panel-head h2');return h&&h.textContent.indexOf('Партнёры по городам')>=0;});
  if(!panel)return;
  const tmp=document.createElement('div');
  tmp.innerHTML=partnerVolumePanelHtml();
  panel.replaceWith(tmp.firstElementChild);
  bindPartnerVolumePanel();
  const inp=$('nfVolQ');
  if(inp){inp.focus();inp.setSelectionRange(inp.value.length,inp.value.length);}
}
// Разбивка по дням для одной пары «партнёр + город» — ответ на «сколько даёт ежедневно»
function nfVolDayModal(key){
  const row=nfVolRows(nfVolMonth).find(r=>r.key===key);
  if(!row){toast('Строка не найдена');return;}
  const days=Object.entries(row.byDay).sort((a,b)=>a[0].localeCompare(b[0]));
  showInfo(`${esc(row.partner)} · ${esc(cityName(row.cityId)||'город не указан')}`,`
    <div class="hint" style="margin-bottom:10px">${esc(nfVolMonthLabel(nfVolMonth))} · заказов ${row.total} ·
      в среднем ${row.avg.toFixed(1).replace('.',',')} в день · максимум ${row.max}</div>
    <div class="table-scroll" style="max-height:52vh;overflow-y:auto"><table class="resp-table"><thead><tr>
      <th>День</th><th>Заказов</th></tr></thead><tbody>
      ${days.map(([d,n])=>`<tr><td data-label="День">${esc(fmtDate(d))}</td><td data-label="Заказов">${n}</td></tr>`).join('')}
    </tbody></table></div>`,{wide:true});
}
function nfVolExcel(){
  const rows=nfVolFiltered(nfVolRows(nfVolMonth));
  if(!rows.length){toast('Нечего выгружать');return;}
  const data=rows.map((r,i)=>({
    '№':i+1,'Партнёр':r.partner,'Город забора':cityName(r.cityId)||'',
    'Заказов':r.total,'В среднем в день':Math.round(r.avg*10)/10,'Макс за день':r.max,
    'Дней с заказами':r.days,'Курьерских':r.courier,'Почтовых':r.mail,'Без типа доставки':r.noType,
  }));
  const ws=XLSX.utils.json_to_sheet(data);
  ws['!cols']=[{wch:5},{wch:30},{wch:18},{wch:10},{wch:16},{wch:12},{wch:14},{wch:12},{wch:11},{wch:16}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Партнёры');
  XLSX.writeFile(wb,`Партнёры_по_городам_${nfVolMonth}.xlsx`);
  toast(`Выгружено строк: ${rows.length}`);
}

/* ================= КЛАДОВЩИКИ: ПРИЁМКА НА СКЛАДЕ =================
   Просьба владельца 27.10.2026: «в Центре контроля добавь информацию — кладовщики
   сколько заказов приняли по дню и по месяцу, разбивку по каждому кладовщику и городу».

   Сделано по образцу соседней панели «Партнёры по городам» (раздел 8яг): те же месяц,
   поиск, «Итого» по видимым строкам, разбивка по дням по нажатию на число и выгрузка.
   Второй подход к одному и тому же разошёлся бы с первым на первой же правке.

   ЧТО СЧИТАЕМ ПРИЁМКОЙ: отметку склада `sorted_at` + `sorted_by_name` — их ставит
   «Сортировка» (раздел 6), когда кладовщик подтвердил «✅ Принял». Другого следа
   приёмки в системе нет.

   МЕСЯЦ И ДЕНЬ — ПО ДАТЕ ПРИЁМКИ, а не создания заказа: вопрос ровно про работу склада.
   Посылку, заведённую вчера, могли принять сегодня — и это сегодняшний труд.

   ДАТУ БЕРЁМ МЕСТНУЮ (`localDay`): `sorted_at` лежит по Гринвичу, а склад работает по
   Астане. Без этого всё, принятое до 05:00, уезжало бы во вчерашний день — ровно та
   беда, что была у фильтра «Создан» (раздел 8яо).

   ГОРОД — ЭТО СКЛАД, А НЕ НАЗНАЧЕНИЕ. Берём `sortingCityId(o)`, то есть город ЗАБОРА с
   одной особенностью: Талдыкорган приравнен к Алматы, потому что своего склада там нет
   и посылки физически привозят в Алматы. Тот же расчёт, по которому кладовщик видит
   свои заказы в «Сортировке», — иначе панель показывала бы одно, а его экран другое.

   БАРАХОЛКИ ЗДЕСЬ НЕТ (`mainOrders`): её посылки на склад не привозят вовсе, отметки
   приёмки у них не бывает, и строки были бы пустыми. */
let nfWhMonth='';   // YYYY-MM; пусто — самый свежий месяц с приёмкой
let nfWhQ='';       // поиск по кладовщику и городу
let nfWhCity='';    // фильтр склада; '' — все, '-' — склад не определён
const NF_WH_LIMIT=300;
const NF_WH_NONAME='— имя не записано —';
const nfWhDay=o=>(typeof localDay==='function'?localDay(o.sorted_at):String(o.sorted_at||'').slice(0,10));
function nfWhAccepted(){
  return mainOrders().filter(o=>o.sorted_at);
}
function nfWhMonths(){
  const set=new Set();
  nfWhAccepted().forEach(o=>{const d=nfWhDay(o);if(d)set.add(d.slice(0,7));});
  return [...set].sort((a,b)=>b.localeCompare(a));
}
function nfWhRows(month){
  const by={};
  nfWhAccepted().forEach(o=>{
    const day=nfWhDay(o);
    if(!day||day.slice(0,7)!==month)return;
    const who=(o.sorted_by_name||'').trim()||NF_WH_NONAME;
    const cityId=(typeof sortingCityId==='function'?sortingCityId(o):o.pickup_city_id)||'';
    const key=who+'|'+cityId;
    if(!by[key])by[key]={key,who,cityId,total:0,courier:0,mail:0,byDay:{}};
    const g=by[key];
    g.total++;
    if(o.delivery_id&&isCourierDelivery(o.delivery_id))g.courier++;
    else if(o.delivery_id)g.mail++;
    g.byDay[day]=(g.byDay[day]||0)+1;
  });
  const rows=Object.values(by).map(g=>{
    const days=Object.keys(g.byDay).length;
    const max=days?Math.max(...Object.values(g.byDay)):0;
    return {...g,days,max,avg:days?g.total/days:0,today:g.byDay[localToday()]||0};
  });
  rows.sort((a,b)=>b.total-a.total||a.who.localeCompare(b.who,'ru'));
  return rows;
}
function nfWhFiltered(rows){
  const q=nfWhQ.trim().toLowerCase();
  return rows.filter(r=>{
    if(nfWhCity==='-'&&r.cityId)return false;
    if(nfWhCity&&nfWhCity!=='-'&&r.cityId!==nfWhCity)return false;
    if(!q)return true;
    return (r.who||'').toLowerCase().includes(q)||(cityName(r.cityId)||'').toLowerCase().includes(q);
  });
}
function warehouseAcceptPanelHtml(){
  const months=nfWhMonths();
  if(!nfWhMonth||!months.includes(nfWhMonth))nfWhMonth=months[0]||localToday().slice(0,7);
  const all=nfWhRows(nfWhMonth);
  const rows=nfWhFiltered(all);
  const shown=rows.slice(0,NF_WH_LIMIT);
  const sum=k=>rows.reduce((s,r)=>s+r[k],0);
  const ids=[...new Set(all.map(r=>r.cityId))];
  const named=ids.filter(Boolean).sort((a,b)=>(cityName(a)||'').localeCompare(cityName(b)||'','ru'));
  const hasEmpty=ids.some(x=>!x);
  // Колонка «Сегодня» имеет смысл только в текущем месяце: в прошлом там были бы нули
  // во всех строках, а пустая колонка читается как поломка.
  const cur=nfWhMonth===localToday().slice(0,7);
  const peopleCnt=new Set(rows.map(r=>r.who)).size;
  const scopeLabel=nfWhCity?(nfWhCity==='-'?'склад не определён':cityName(nfWhCity)):'все склады';
  const loading=histPanelLoading('sorted',nfWhMonth);
  const cols=cur?9:8;
  return `
    <div class="panel" style="margin-bottom:18px">
      <div class="panel-head"><h2>🏷 Кладовщики — приёмка на складе</h2><span class="count">${rows.length}</span></div>
      <div class="hint" style="margin:0 20px 10px;color:var(--muted)">
        Сколько заказов принял каждый кладовщик, по складам. Месяц и дни считаются по дате
        ПРИЁМКИ, а не создания заказа. Склад — город забора; Талдыкорган относится к Алматы,
        как в «Сортировке». «В среднем» — по дням, когда приёмка реально была.
        Нажмите на число, чтобы увидеть разбивку по дням.</div>
      ${loading?'<div class="loading" style="padding:30px">'+esc(histPanelText('sorted',nfWhMonth))+'</div>':`
      <div class="nf-vol-sum">
        <div class="nfv-i"><span>Кладовщиков</span><b>${peopleCnt}</b></div>
        <div class="nfv-i"><span>Принято</span><b>${sum('total')}</b></div>
        ${cur?`<div class="nfv-i"><span>Сегодня</span><b>${sum('today')}</b></div>`:''}
        <div class="nfv-i"><span>Курьерских</span><b>${sum('courier')}</b></div>
        <div class="nfv-i"><span>Почтовых</span><b>${sum('mail')}</b></div>
        <div class="nfv-i nfv-scope"><span>${esc(nfVolMonthLabel(nfWhMonth))}</span><b>${esc(scopeLabel)}</b></div>
      </div>
      <div class="filters" style="padding:0 20px 14px">
        <select id="nfWhMonth">${months.map(m=>`<option value="${m}" ${nfWhMonth===m?'selected':''}>${esc(nfVolMonthLabel(m))}</option>`).join('')}</select>
        <select id="nfWhCity"><option value="">Склад: все</option>
          ${named.map(id=>`<option value="${id}" ${nfWhCity===id?'selected':''}>${esc(cityName(id))}</option>`).join('')}
          ${hasEmpty?`<option value="-" ${nfWhCity==='-'?'selected':''}>— склад не определён —</option>`:''}
        </select>
        <input class="search" id="nfWhQ" placeholder="Поиск: кладовщик или склад" value="${esc(nfWhQ)}">
        <button class="btn btn-excel sm" id="nfWhExcel">⬇ Выгрузить Excel</button>
      </div>
      <div class="table-scroll" style="max-height:60vh;overflow-y:auto"><table class="resp-table"><thead><tr>
        <th style="width:44px">№</th><th>Кладовщик</th><th>Склад</th><th>Принято</th>
        ${cur?'<th>Сегодня</th>':''}<th>В среднем в день</th><th>Макс за день</th><th>Дней</th><th>Курьерских · почтовых</th>
      </tr></thead><tbody>
      ${shown.length?shown.map((r,i)=>`<tr>
        <td data-label="№" style="color:var(--muted)">${i+1}</td>
        <td data-label="Кладовщик">${esc(r.who)}</td>
        <td data-label="Склад">${esc(cityName(r.cityId)||'— не определён —')}</td>
        <td data-label="Принято"><a href="#" data-nfwhday="${esc(r.key)}"><b>${r.total}</b></a></td>
        ${cur?`<td data-label="Сегодня">${r.today||'—'}</td>`:''}
        <td data-label="В среднем в день">${r.avg.toFixed(1).replace('.',',')}</td>
        <td data-label="Макс за день">${r.max}</td>
        <td data-label="Дней">${r.days}</td>
        <td data-label="Курьерских · почтовых">${r.courier} · ${r.mail}</td>
      </tr>`).join(''):`<tr><td colspan="${cols}"><div class="empty" style="padding:24px"><div class="big">Ничего не найдено</div>${all.length?'Сузился поиск — очистите поле.':'За '+esc(nfVolMonthLabel(nfWhMonth))+' приёмки не было.'}</div></td></tr>`}
      </tbody>${all.length?`<tfoot><tr>
        <td></td><td><b>Итого за ${esc(nfVolMonthLabel(nfWhMonth))}</b></td>
        <td>${nfWhCity?esc(nfWhCity==='-'?'склад не определён':cityName(nfWhCity)):rows.length+' строк'}</td>
        <td><b>${sum('total')}</b></td>${cur?`<td><b>${sum('today')}</b></td>`:''}
        <td>—</td><td>—</td><td>—</td><td><b>${sum('courier')} · ${sum('mail')}</b></td>
      </tr></tfoot>`:''}</table></div>
      ${rows.length>NF_WH_LIMIT?`<div class="hint" style="margin:10px 20px 14px;color:var(--rust)">
        Показаны первые ${NF_WH_LIMIT} строк из ${rows.length} — сузьте поиском или выгрузите в Excel.</div>`:''}
      `}
    </div>`;
}
function bindWarehouseAcceptPanel(){
  const re=()=>{render();};
  if($('nfWhMonth'))$('nfWhMonth').onchange=e=>{nfWhMonth=e.target.value;re();};
  if($('nfWhCity'))$('nfWhCity').onchange=e=>{nfWhCity=e.target.value;re();};
  // поиск перерисовывает ТОЛЬКО свою панель — иначе фокус уходит из поля на каждой букве
  if($('nfWhQ'))$('nfWhQ').oninput=e=>{nfWhQ=e.target.value;nfWhRedraw();};
  if($('nfWhExcel'))$('nfWhExcel').onclick=()=>nfWhExcel();
  $('main').querySelectorAll('[data-nfwhday]').forEach(a=>a.onclick=ev=>{
    ev.preventDefault();nfWhDayModal(a.dataset.nfwhday);
  });
}
function nfWhRedraw(){
  const panels=[...$('main').querySelectorAll('.panel')];
  const panel=panels.find(p=>{const h=p.querySelector('.panel-head h2');return h&&h.textContent.indexOf('Кладовщики')>=0;});
  if(!panel)return;
  const tmp=document.createElement('div');
  tmp.innerHTML=warehouseAcceptPanelHtml();
  panel.replaceWith(tmp.firstElementChild);
  bindWarehouseAcceptPanel();
  const inp=$('nfWhQ');
  if(inp){inp.focus();inp.setSelectionRange(inp.value.length,inp.value.length);}
}
// Разбивка по дням для одного кладовщика на одном складе — это и есть «по дню»
function nfWhDayModal(key){
  const row=nfWhRows(nfWhMonth).find(r=>r.key===key);
  if(!row){toast('Строка не найдена');return;}
  const days=Object.entries(row.byDay).sort((a,b)=>a[0].localeCompare(b[0]));
  showInfo(`${esc(row.who)} · ${esc(cityName(row.cityId)||'склад не определён')}`,`
    <div class="hint" style="margin-bottom:10px">${esc(nfVolMonthLabel(nfWhMonth))} · принято ${row.total} ·
      в среднем ${row.avg.toFixed(1).replace('.',',')} в день · максимум ${row.max}</div>
    <div class="table-scroll" style="max-height:52vh;overflow-y:auto"><table class="resp-table"><thead><tr>
      <th>День</th><th>Принято</th></tr></thead><tbody>
      ${days.map(([d,n])=>`<tr><td data-label="День">${esc(fmtDate(d))}</td><td data-label="Принято">${n}</td></tr>`).join('')}
    </tbody></table></div>`,{wide:true});
}
function nfWhExcel(){
  const rows=nfWhFiltered(nfWhRows(nfWhMonth));
  if(!rows.length){toast('Нечего выгружать');return;}
  const data=rows.map((r,i)=>({
    '№':i+1,'Кладовщик':r.who,'Склад':cityName(r.cityId)||'',
    'Принято':r.total,'Сегодня':r.today,'В среднем в день':Math.round(r.avg*10)/10,
    'Макс за день':r.max,'Дней с приёмкой':r.days,'Курьерских':r.courier,'Почтовых':r.mail,
  }));
  const ws=XLSX.utils.json_to_sheet(data);
  ws['!cols']=[{wch:5},{wch:28},{wch:16},{wch:10},{wch:10},{wch:16},{wch:12},{wch:16},{wch:12},{wch:11}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Кладовщики');
  XLSX.writeFile(wb,`Кладовщики_приёмка_${nfWhMonth}.xlsx`);
  toast(`Выгружено строк: ${rows.length}`);
}
/* ── ВОПРОСЫ КЛИЕНТОВ БЕЗ ОТВЕТА (05.11.2026) ───────────────────────────────
   Робот автоответа отвечает только по скрипту, а всё остальное МОЛЧА оставляет
   человеку (решение владельца). Метка без экрана, на котором её видно, —
   бесполезна: менеджеру пришлось бы открывать карточки по одной. Здесь он видит
   список и уходит отвечать в сам WhatsApp.

   Грузим ЛЕНИВО и только по заходу в раздел: переписка растёт с каждым
   сообщением, и держать её в памяти вкладки незачем. */
let nfWaRows=null;      // null — ещё не грузили, [] — грузили и пусто
let nfWaCfg=null;       // состояние робота из wa_ai_settings
let nfWaErr='';         // текст беды, если таблицы или колонок ещё нет
/* Панель при входе в раздел всегда свёрнута (просьба владельца 11.11.2026): она длинная и
   отодвигала остальной «Центр контроля» вниз. Сколько человек ждёт — видно числом в
   шапке и в свёрнутом виде. Состояние живёт в памяти вкладки, а сбрасывает его роутер
   по смене вкладки, а не сам раздел: перерисовка тут случается и от Realtime, и панель
   закрывалась бы под руками (та же механика, что у таблиц «Статистики»). */
let nfWaOpen=false;
let nfHoOpen=false;   // «Не переданы партнёром» — при заходе в раздел свёрнута (просьба владельца 11.12.2026)
const NF_WA_LIMIT=50;      // людей на экране
const NF_WA_FETCH=400;     // строк из базы: у одного человека их бывает десяток

async function nfWaLoad(){
  nfWaErr='';
  try{
    const {data,error}=await sb.from('kelesu_messages')
      .select('id,phone_norm,body_text,created_at,ai_intent,ai_note')
      .eq('direction','inbound').eq('ai_status','flagged')
      .order('created_at',{ascending:false}).limit(NF_WA_FETCH);
    if(error)throw error;
    nfWaRows=data||[];
  }catch(e){
    nfWaRows=[];
    // 42703 — такой колонки нет: db/58 ещё не выполнен. Это не поломка, а «ещё не
    // включено», и говорить надо именно так, с именем файла.
    nfWaErr=/42703|ai_status|does not exist/i.test(String(e&&(e.message||e.code)||e))
      ? 'Автоответ ещё не включён — выполните db/58, блок 1'
      : 'Не удалось прочитать переписку: '+String(e&&e.message||e);
  }
  try{
    const {data}=await sb.from('wa_ai_settings').select('enabled,dry').limit(1);
    nfWaCfg=(data&&data[0])||null;
  }catch(e){nfWaCfg=null;}
}

/* ОДИН ЧЕЛОВЕК — ОДНА СТРОКА. Робот метит ВСЮ пачку сообщений человека (иначе
   непрочитанные реплики достались бы ему вторым ответом), поэтому один
   раздражённый клиент даёт в таблице одиннадцать строк с одним номером, а
   «Решено» убирало бы их по одной. Группируем по номеру: вопрос показываем по
   САМОЙ СВЕЖЕЙ реплике — список отсортирован по убыванию даты, значит первая
   встреченная и есть последняя по времени. */
function nfWaGroups(){
  const by=new Map();
  (nfWaRows||[]).forEach(m=>{
    // У сообщения без номера своя строка: сцеплять такие между собой нельзя.
    const key=String(m.phone_norm||'')||('id:'+m.id);
    let g=by.get(key);
    if(!g){g={ph:String(m.phone_norm||''),ids:[],last:m};by.set(key,g);}
    g.ids.push(String(m.id));
  });
  return [...by.values()].slice(0,NF_WA_LIMIT);
}

function nfWaStateText(){
  if(!nfWaCfg)return 'состояние неизвестно — нет таблицы настроек (db/58, блок 2)';
  if(!nfWaCfg.enabled)return 'робот выключен — клиентам ничего не уходит';
  if(nfWaCfg.dry)return 'робот только показывает, что ответил бы, и ничего не отправляет';
  return 'робот отвечает клиентам по скрипту';
}

function nfWaHtml(){
  if(nfWaRows===null)return '<div class="hint" style="margin:0 20px 14px">Загружаем…</div>';
  if(nfWaErr)return `<div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(nfWaErr)}</div>`;
  const head=`<div class="hint" style="margin:0 20px 12px;color:var(--muted)">${esc(nfWaStateText())}<br>Включение и остановка — <b>Настройки → Оповещения WhatsApp</b>.</div>`;
  const groups=nfWaGroups();
  if(!groups.length)return head+'<div class="empty" style="padding:28px"><div class="big">Пусто</div>Все вопросы клиентов разобраны.</div>';
  return head+groups.map(g=>{
    const m=g.last,ph=g.ph;
    const t=(fmtLogTime(m.created_at)||{});
    const more=g.ids.length>1?` · реплик в разговоре: ${g.ids.length}`:'';
    return `<div class="nf-issue">
      <div class="nf-i-ico">💬</div>
      <div class="nf-i-body">
        <div class="nf-i-title">${esc(m.body_text||'—')}</div>
        <div class="nf-i-desc">${esc(phoneDisplay('7'+ph))} · ${esc((t.date||'')+' '+(t.time||''))}${more}${m.ai_note?' · '+esc(m.ai_note):''}</div>
      </div>
      ${ph?`<a class="btn sm primary" target="_blank" rel="noopener" href="https://wa.me/7${esc(ph)}">Ответить</a>`:''}
      <button class="btn sm ghost" data-wadone="${esc(g.ids.join(','))}">✓ Решено</button>
    </div>`;
  }).join('');
}

function nfWaRedraw(){
  const box=$('nfWaBox');if(box)box.innerHTML=nfWaHtml();
  // Число в шапке — единственное, что видно у свёрнутой панели, поэтому обновляем его
  // вместе со списком: иначе оно осталось бы пустым с первой отрисовки, когда данные
  // ещё не пришли.
  const c=$('nfWaCnt');if(c)c.textContent=nfWaRows?nfWaGroups().length:'';
}

/* ТРИ ПАНЕЛИ ВЫКЛЮЧЕНЫ (просьба владельца 24.11.2026: «выводы ИИ, корзина, вопросы клиентов
   без ответа — убрать, не нужно»). Код оставлен за флагами: вернуть панель — одно слово.
   Корзина при этом РАБОТАЕТ как раньше: dbDelete по-прежнему кладёт снимок удалённого в
   deleted_items, пропал только экран со списком и кнопкой «Восстановить». Вопросы клиентов
   остались в модуле «WhatsApp» (фильтр «Ждут ответа»). */
const NF_SHOW_TRASH=false, NF_SHOW_WA=false, NF_SHOW_AI=false;
/* НЕ ПЕРЕДАНЫ ПАРТНЁРОМ (db/88, 02.12.2026). Заказ заведён партнёром в чате WhatsApp, курьер
   забор сделал («Забрал посылки»), день забора прошёл, а склад посылку не принял — значит,
   партнёр её не отдал. Утром в 10:00 ассистент сам спрашивает партнёра; здесь видно, по каким
   заказам спросили и что осталось человеку. Список считает база (chat_handover_list), а не
   память вкладки: заказ мог быть заведён две недели назад. Рисуется ТОЛЬКО своя панель. */
let nfHoRows=null, nfHoAt=0, nfHoBusy=false, nfHoErr='';
const NF_HO_TTL=60000, NF_HO_SILENT_H=48;
async function nfHoLoad(force){
  if(nfHoBusy)return false;
  if(!force&&nfHoRows&&nowMs()-nfHoAt<NF_HO_TTL)return false;
  nfHoBusy=true;
  try{
    const {data,error}=await sb.rpc('chat_handover_list');
    if(error)throw error;
    nfHoRows=data||[];nfHoErr='';
  }catch(e){nfHoErr=String(e&&e.message||e);if(!nfHoRows)nfHoRows=[];}
  nfHoAt=nowMs();nfHoBusy=false;
  return true;
}
// что с заказом сейчас: текст и признак «без менеджера не решится»
function nfHoState(r){
  const ket=r.in_ket?' · уже в KET':'';
  if(r.picked)return {bad:true,text:'курьер отметил «принял посылку», а склад её не принял — нужен менеджер'+ket};
  if(r.state==='manager')return {bad:true,text:'нужен менеджер'+(r.note?' · '+r.note:'')+ket};
  if(r.state==='asked'){
    const h=r.asked_at?(nowMs()-Date.parse(r.asked_at))/3600000:0;
    if(h>NF_HO_SILENT_H)return {bad:true,text:'партнёр молчит с '+fmtDateTime(r.asked_at)+' — нужен менеджер'+ket};
    return {bad:false,text:'спросили партнёра '+fmtDateTime(r.asked_at)+(r.asks>1?' · повторно':'')+ket};
  }
  if(r.state==='new')return {bad:false,text:'партнёра спросим в 10:00'+ket};
  return {bad:false,text:(r.note||r.state||'')+ket};
}
function handoverPanelHtml(){
  const rows=nfHoRows||[];
  const bad=rows.filter(r=>nfHoState(r).bad).length;
  const shops=new Set(rows.map(r=>r.sender||'')).size;
  const noFn=/chat_handover_list|schema cache|PGRST202/i.test(nfHoErr);
  return `
    <div class="panel dash-fold${nfHoOpen?' open':''}" id="nfHoPanel" style="margin-bottom:18px">
      <button type="button" class="panel-head dash-fold-head" data-nffold="ho"><h2>📭 Не переданы партнёром</h2><span class="count"${bad?' style="color:var(--rust)"':''}>${nfHoRows===null?'':rows.length+(bad?' · менеджер: '+bad:'')}</span><i class="dash-fold-ar">▾</i></button>
      <div class="dash-fold-body">
      <div class="hint" style="margin:0 20px 10px;color:var(--muted)">
        Заказы из чата WhatsApp: курьер забор сделал, а склад посылку не принял. Утром в 10:00 ассистент
        сам спрашивает партнёра: «отправлю» — заказ переходит в следующую заявку, «отмените» — удаляется.
        Красным — то, что без менеджера не решится. Пока склад не принял посылку, такой заказ не уходит
        ни в KET, ни в рассылку получателю.</div>
      ${nfHoRows===null?'<div class="loading" style="padding:24px">Загружаем…</div>'
      :nfHoErr?`<div class="hint" style="margin:0 20px 16px;color:var(--rust)">${noFn?'Список ещё не включён — выполните db/88.':'Не удалось прочитать список: '+esc(nfHoErr)}</div>`
      :!rows.length?'<div class="empty" style="padding:22px"><div class="big">Все посылки дошли</div>По заказам из чата, забранным за последние две недели, склад принял всё.</div>'
      :`<div class="nf-vol-sum">
        <div class="nfv-i"><span>Заказов</span><b>${rows.length}</b></div>
        <div class="nfv-i"><span>Магазинов</span><b>${shops}</b></div>
        <div class="nfv-i"><span>Нужен менеджер</span><b${bad?' style="color:var(--rust)"':''}>${bad}</b></div>
      </div>
      <div class="table-scroll" style="max-height:60vh;overflow-y:auto"><table class="resp-table"><thead><tr>
        <th>Магазин</th><th>ID заказа</th><th>Получатель</th><th>Забор</th><th>Что с ним</th><th></th>
      </tr></thead><tbody>
      ${rows.map(r=>{const st=nfHoState(r);return `<tr>
        <td data-label="Магазин">${esc(r.sender||'—')}</td>
        <td data-label="ID заказа"><a href="#" data-nfhoopen="${esc(r.order_id)}"><b>${esc(r.code||'')}</b></a>${r.track?`<div class="hint" style="margin:0">${esc(r.track)}</div>`:''}</td>
        <td data-label="Получатель">${esc(r.client||'—')}</td>
        <td data-label="Забор">${esc(fmtDate(r.pickup_date))}</td>
        <td data-label="Что с ним"${st.bad?' style="color:var(--rust);font-weight:600"':''}>${esc(st.text)}</td>
        <td data-label=""><button class="btn sm ghost" data-nfhoclose="${esc(r.order_id)}" data-code="${esc(r.code||'')}">Закрыть вопрос</button></td>
      </tr>`;}).join('')}
      </tbody></table></div>`}
      </div>
    </div>`;
}
function nfHoRedraw(){
  const old=$('nfHoPanel');
  if(!old||S.tab!=='notify')return;
  const tmp=document.createElement('div');
  tmp.innerHTML=handoverPanelHtml();
  old.replaceWith(tmp.firstElementChild);
  bindHandoverPanel();
}
function bindHandoverPanel(){
  const box=$('nfHoPanel');
  if(!box)return;
  const fold=box.querySelector('[data-nffold="ho"]');
  if(fold)fold.onclick=()=>{nfHoOpen=!nfHoOpen;box.classList.toggle('open',nfHoOpen);};
  box.querySelectorAll('[data-nfhoopen]').forEach(a=>a.onclick=ev=>{ev.preventDefault();orderModal(a.dataset.nfhoopen);});
  box.querySelectorAll('[data-nfhoclose]').forEach(b=>b.onclick=async()=>{
    if(!confirm(`Закрыть вопрос по заказу ${b.dataset.code}?\n\nЗаказ уйдёт из этого списка, партнёра по нему больше спрашивать не будем. Сам заказ не меняется: если посылки нет — удалите его в карточке.`))return;
    b.disabled=true;
    try{
      const {error}=await sb.rpc('chat_handover_close',{p_order:b.dataset.nfhoclose});
      if(error)throw error;
      nfHoRows=(nfHoRows||[]).filter(r=>String(r.order_id)!==String(b.dataset.nfhoclose));
      nfHoRedraw();toast('Вопрос закрыт');
    }catch(e){b.disabled=false;toast('Не удалось закрыть: '+dbErrText(e));}
  });
}
function renderNotify(){
  if(!isStaff()&&!isCourier()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  const trash=S.deletedItems||[];
  $('main').innerHTML=`
    <div class="page-head"><div><h1>Центр контроля</h1><p>Не переданные посылки, объёмы партнёров, приёмка склада и возможные дубли</p></div>
      <div class="head-actions"><button class="btn ghost" id="nfReload">⟳ Обновить</button></div>
    </div>

    ${NF_SHOW_TRASH?`
    <div class="panel" style="margin-bottom:18px">
      <div class="panel-head" data-trashtoggle style="cursor:pointer"><h2>🗑 Корзина</h2><span class="count">${trash.length}</span><span style="margin-left:auto;font-size:12px;color:var(--muted)">${notifyTrashCollapsed?'▸ развернуть':'▾ свернуть'}</span></div>
      ${notifyTrashCollapsed?'':`
      <div class="hint" style="margin:0 20px 12px;color:var(--muted)">Здесь хранится всё удалённое (заказы, заявки, сотрудники и т.д.) — 30 дней, потом чистится само. Если что-то удалили по ошибке — можно восстановить.</div>
      ${trash.length?trash.map(it=>`
        <div class="nf-issue">
          <div class="nf-i-ico">🗑</div>
          <div class="nf-i-body">
            <div class="nf-i-title">${esc(it.entity_label||it.record_id||'')} <span class="wh-cat">(${esc(ENTITY_LABEL[it.table_name]||it.table_name)})</span></div>
            <div class="nf-i-desc">Удалено ${it.deleted_at?esc(fmtDateTime(it.deleted_at)):''}${it.deleted_by?' · '+esc(it.deleted_by):''}</div>
          </div>
          <button class="btn sm primary" data-restore="${it.id}">↩ Восстановить</button>
        </div>`).join(''):'<div class="empty" style="padding:28px"><div class="big">Пусто</div>За последние 30 дней ничего не удаляли.</div>'}`}
    </div>`:''}

    ${NF_SHOW_WA&&isStaff()?`
    <div class="panel dash-fold${nfWaOpen?' open':''}" style="margin-bottom:18px">
      <button type="button" class="panel-head dash-fold-head" data-nffold="wa">
        <h2>💬 Вопросы клиентов без ответа</h2>
        <span class="count" id="nfWaCnt">${nfWaRows?nfWaGroups().length:''}</span>
        <i class="dash-fold-ar">▾</i></button>
      <div class="dash-fold-body"><div id="nfWaBox">${nfWaHtml()}</div></div>
    </div>`:''}

    ${NF_SHOW_AI&&isStaff()?`
    <div class="panel nf-ai-panel" style="margin-bottom:18px">
      <div class="panel-head"><h2>💡 Выводы ИИ</h2>
        <button class="btn ai-btn sm" id="nfAiRun" style="margin-left:auto">${_aiInsights?'Обновить анализ':'Проанализировать'}</button>
      </div>
      <div id="nfAiBox">
        ${_aiInsights?_aiInsights.map(x=>`
          <div class="nf-ai-item">
            <div class="nf-ai-ico">${esc(x.icon||'💡')}</div>
            <div class="nf-ai-body">
              <div class="nf-ai-title">${esc(x.title||'')}</div>
              ${x.action?`<div class="nf-ai-act">→ ${esc(x.action)}</div>`:''}
            </div>
          </div>`).join(''):'<div class="nf-ai-empty">ИИ проанализирует данные и найдёт важные тенденции: падение заказов у партнёров, аномалии, риски. Нажмите «Проанализировать».</div>'}
      </div>
    </div>`:''}

    ${isStaff()?handoverPanelHtml():''}

    ${isAdmin()?`
    <div class="panel" style="margin-bottom:18px">
      <div class="panel-head"><h2>🏷 Сменить партнёра у списка заказов</h2></div>
      <div class="hint" style="margin:0 20px 14px;color:var(--muted)">Заказы завели под «Физ лицо»,
        а оказались партнёрскими — вставьте их номера списком и выберите нового партнёра.
        Партнёр определяет выручку и раздел учёта, поэтому инструмент доступен только
        администратору.</div>
      <div style="padding:0 20px 18px"><button class="btn" id="nfSetPartner">Открыть</button></div>
    </div>`:''}

    ${isStaff()?partnerVolumePanelHtml():''}
    ${isStaff()?warehouseAcceptPanelHtml():''}

    ${isStaff()?duplicatesPanelHtml():''}
    ${!isStaff()?'<div class="empty"><div class="big">Здесь пока пусто</div>Для вашей роли в этом разделе ничего нет.</div>':''}`;
  if($('nfSetPartner'))$('nfSetPartner').onclick=()=>setPartnerBulkModal();
  if($('nfAiRun'))$('nfAiRun').onclick=()=>loadAiInsights();
  bindDuplicatesPanel();
  if(isStaff()){bindHandoverPanel();nfHoLoad().then(done=>{if(done)nfHoRedraw();}).catch(()=>{});}
  if(isStaff())bindPartnerVolumePanel();
  if(isStaff())bindWarehouseAcceptPanel();
  // переходы по клику на задачу
  $('main').querySelectorAll('[data-nfgo]').forEach(el=>el.onclick=()=>{
    const tab=el.dataset.nfgo;
    S.tab=tab;saveNav();buildNav();render();
    refreshForTab(tab).then(()=>{if(S.tab===tab)render();}).catch(()=>{});
  });
  if($('nfReload'))$('nfReload').onclick=async()=>{
    await loadActivityLog();
    await nfHoLoad(true);
    try{S.deletedItems=await dbList('deleted_items',{order:'deleted_at',asc:false});}catch(e){}
    renderNotify();toast('Обновлено');
  };
  $('main').querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>restoreDeletedItem(b.dataset.restore));
  const trashToggle=$('main').querySelector('[data-trashtoggle]');
  if(trashToggle)trashToggle.onclick=()=>{notifyTrashCollapsed=!notifyTrashCollapsed;renderNotify();};

  // Вопросы клиентов: грузим один раз за заход в раздел и рисуем ТОЛЬКО свою
  // панель (nfWaRedraw), а не весь экран — иначе перерисовка собьёт работу
  // с остальными панелями раздела.
  if(NF_SHOW_WA&&isStaff()&&nfWaRows===null)nfWaLoad().then(nfWaRedraw).catch(()=>{});
  const waFold=$('main').querySelector('[data-nffold="wa"]');
  if(waFold)waFold.onclick=()=>{nfWaOpen=!nfWaOpen;waFold.closest('.dash-fold').classList.toggle('open',nfWaOpen);};
  $('main').querySelectorAll('[data-wadone]').forEach(b=>b.onclick=async()=>{
    // Разбирают РАЗГОВОР, а не одну реплику: снимаем все сообщения человека,
    // иначе его номер остался бы в списке ещё десять раз.
    const ids=String(b.dataset.wadone||'').split(',').filter(Boolean);
    if(!ids.length)return;
    b.disabled=true;
    try{
      // Метим разобранным мимо dbUpdate: это служебная отметка, и в истории
      // изменений ей делать нечего — там утонули бы правки заказов.
      const {error}=await sb.from('kelesu_messages').update({ai_status:'done'}).in('id',ids);
      if(error)throw error;
      nfWaRows=(nfWaRows||[]).filter(m=>!ids.includes(String(m.id)));
      nfWaRedraw();
    }catch(e){b.disabled=false;toast('Не удалось отметить: '+String(e&&e.message||e));}
  });
}

function renderHistory(){
  if(!isStaff()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа к этому разделу</div></div>';return;}
  const all=S.activityLog||[];
  const users=[...new Set(all.map(r=>r.user_name).filter(Boolean))].sort();
  $('main').innerHTML=`
    ${(()=>{
      // Главное число — записей в журнале, рядом за сегодня, людей и объектов: по ним сразу
      // видно, живой ли журнал и кто в нём есть, не листая таблицу.
      const today=localToday();
      const todayCnt=all.filter(r=>(r.created_at||'').slice(0,10)===today).length;
      const ents=new Set(all.map(r=>r.entity).filter(Boolean));
      return moduleHead({title:'История изменений',sub:'Журнал всех действий пользователей в системе',
        actions:'<button class="btn ghost" id="histReload">↻ Обновить</button>',
        hero:{k:'Записей в журнале',v:all.length.toLocaleString('ru-RU')},
        stats:[{v:todayCnt.toLocaleString('ru-RU'),k:'за сегодня'},
          {v:users.length,k:'сотрудников'},{v:ents.size,k:'типов объектов'}]});
    })()}
    <div class="panel">
      <div class="panel-head"><h2>Журнал действий</h2><span class="count" id="histCount">0</span></div>
      <div class="filters">
        <input class="search" id="hfq" placeholder="Поиск: объект, пользователь, поле…" value="${esc(hf.q)}">
        <select id="hfaction"><option value="">Все действия</option>${Object.entries(ACTION_LABEL).map(([k,l])=>`<option value="${k}" ${hf.action===k?'selected':''}>${l}</option>`).join('')}</select>
        <select id="hfentity"><option value="">Все объекты</option>${Object.entries(ENTITY_LABEL).map(([k,l])=>`<option value="${k}" ${hf.entity===k?'selected':''}>${l}</option>`).join('')}</select>
        <select id="hfuser"><option value="">Все пользователи</option>${users.map(u=>`<option value="${esc(u)}" ${hf.user===u?'selected':''}>${esc(u)}</option>`).join('')}</select>
      </div>
      <div class="filters filters-dates">
        <span class="fdate-lbl">Период:</span>
        <input type="date" id="hffrom" value="${esc(hf.from)}" title="С даты">
        <input type="date" id="hfto" value="${esc(hf.to)}" title="По дату">
        <button class="btn sm ghost" id="hfAll" title="Показать за всё время">Все дни</button>
        <button class="btn sm" id="hfclear">Сбросить</button>
      </div>
      <div id="histTable"></div>
    </div>`;
  $('histReload').onclick=async()=>{$('histTable').innerHTML='<div class="loading">Обновляем…</div>';await loadActivityLog();renderHistory();};
  // фильтры читают журнал из базы (loadActivityLog), а не режут уже загруженные 1000 записей
  let _hfSeq=0;
  const hDraw=async()=>{histPage=1;const my=++_hfSeq;const t=$('histTable');if(t)t.innerHTML='<div class="loading">Ищем в журнале…</div>';
    await loadActivityLog();if(my!==_hfSeq)return;drawHistory();};
  let _hfT=null;
  $('hfq').oninput=e=>{hf.q=e.target.value;clearTimeout(_hfT);_hfT=setTimeout(hDraw,450);};
  $('hfaction').onchange=e=>{hf.action=e.target.value;hDraw();};
  $('hfentity').onchange=e=>{hf.entity=e.target.value;hDraw();};
  $('hfuser').onchange=e=>{hf.user=e.target.value;hDraw();};
  $('hffrom').onchange=e=>{hf.from=e.target.value;hDraw();};
  $('hfto').onchange=e=>{hf.to=e.target.value;hDraw();};
  $('hfclear').onclick=async()=>{hf={q:'',action:'',entity:'',user:'',from:_todayStr,to:_todayStr};histPage=1;await loadActivityLog();renderHistory();};
  if($('hfAll'))$('hfAll').onclick=async()=>{hf.from='';hf.to='';histPage=1;await loadActivityLog();renderHistory();};
  drawHistory();
}
function filteredHistory(){
  const q=hf.q.toLowerCase().trim();
  const qIds=typeof histLogIds==='function'?new Set(histLogIds()):new Set();
  return (S.activityLog||[]).filter(r=>{
    if(hf.action&&r.action!==hf.action)return false;
    if(hf.entity&&r.entity!==hf.entity)return false;
    if(hf.user&&r.user_name!==hf.user)return false;
    // день по Астане, как в запросе к базе; поиск при периоде по умолчанию — за все дни
    const d=r.created_at?localDay(r.created_at):'';
    if(!histLogSearchAll()){
      if(hf.from&&(!d||d<hf.from))return false;
      if(hf.to&&(!d||d>hf.to))return false;
    }
    if(q){
      const chg=(r.changes||[]).map(c=>`${c.label} ${c.old} ${c.new}`).join(' ');
      const hay=[r.user_name,ENTITY_LABEL[r.entity]||r.entity,r.entity_label,ACTION_LABEL[r.action]||r.action,chg].join(' ').toLowerCase();
      if(!hay.includes(q)&&!qIds.has(String(r.entity_id||'')))return false;
    }
    return true;
  });
}
function changesHtml(r){
  if(r.action==='ket')return '<span style="color:var(--muted);font-size:12px">Отправлен в KET'+(r.meta&&r.meta.ket_id?(' · ID '+esc(r.meta.ket_id)):'')+'</span>';
  if(!r.changes||!r.changes.length)return '<span style="color:var(--muted)">—</span>';
  return `<div class="log-changes">${r.changes.map(c=>`<div class="log-chg"><span class="f">${esc(c.label)}:</span> <span class="old">${esc(c.old)}</span><span class="arr">→</span><span class="new">${esc(c.new)}</span></div>`).join('')}</div>`;
}
function drawHistory(){
  const el=$('histTable');const rows=filteredHistory();
  const cnt=$('histCount');if(cnt)cnt.textContent=rows.length;
  if(!rows.length){el.innerHTML='<div class="empty"><div class="big">Записей нет</div>Измените фильтры или период — по умолчанию показан сегодняшний день.</div>';return;}
  // пагинация
  const pages=Math.max(1,Math.ceil(rows.length/HIST_PER_PAGE));
  if(histPage>pages)histPage=pages;
  const from=(histPage-1)*HIST_PER_PAGE;
  const pageRows=rows.slice(from,from+HIST_PER_PAGE);
  el.innerHTML=`<div class="table-scroll"><table class="resp-table"><thead><tr>
    <th>Дата и время</th><th>Пользователь</th><th>Действие</th><th>Объект</th><th>Что изменилось</th></tr></thead>
    <tbody>${pageRows.map(r=>{
      const t=fmtLogTime(r.created_at);
      const ent=ENTITY_LABEL[r.entity]||r.entity;
      const lbl=r.entity_label?(' '+r.entity_label):'';
      return `<tr>
        <td data-label="Дата и время"><div class="log-when"><b>${t.date}</b>${t.time}</div></td>
        <td data-label="Пользователь"><span class="log-user">${esc(logActorName(r))}</span></td>
        <td data-label="Действие"><span class="log-act ${esc(r.action)}">${esc(ACTION_LABEL[r.action]||r.action)}</span></td>
        <td data-label="Объект">${esc(ent)}${lbl?`<strong>${esc(lbl)}</strong>`:''}</td>
        <td data-label="Что изменилось">${changesHtml(r)}</td>
      </tr>`;
    }).join('')}</tbody></table></div>
    ${pages>1?`<div class="hist-pager">
      <span class="hp-info">Показаны ${from+1}–${Math.min(from+HIST_PER_PAGE,rows.length)} из ${rows.length}</span>
      <div class="hp-btns">
        <button class="btn sm ghost" id="hpPrev" ${histPage<=1?'disabled':''}>‹ Назад</button>
        <span class="hp-page">Стр. ${histPage} / ${pages}</span>
        <button class="btn sm ghost" id="hpNext" ${histPage>=pages?'disabled':''}>Вперёд ›</button>
      </div>
    </div>`:''}`;
  if($('hpPrev'))$('hpPrev').onclick=()=>{if(histPage>1){histPage--;drawHistory();}};
  if($('hpNext'))$('hpNext').onclick=()=>{if(histPage<pages){histPage++;drawHistory();}};
}

/* ---------- РОУТЕР ---------- */
let _lastTab='';
function render(){
  // «Заказы на завтра» у доставщика — не вкладка, а отбор в кабинете (ссылка ?tab=mytomorrow из меню, js/02)
  if(S.tab==='mytomorrow'&&typeof navTabPick==='function')S.tab=navTabPick('mytomorrow');
  if(S.tab==='citytomorrow'&&typeof navTabPick==='function')S.tab=navTabPick('citytomorrow');
  if(typeof sfSyncTab==='function')sfSyncTab();   // кнопка телефона — только в «Телефонии» (js/24)
  if(typeof removeOrdersPager==='function')removeOrdersPager(); // снять плавающую панель пагинации
  if(typeof removePickupsPager==='function')removePickupsPager();
  if(typeof removeInboundPager==='function')removeInboundPager();
  if(typeof removeWhProductsPager==='function')removeWhProductsPager();
  if(typeof removeSortListPager==='function')removeSortListPager();
  // Печать бланков в «Сортировке» при каждом заходе свёрнута: внутри самого раздела
  // сворачивать нельзя — перерисовка там случается от фото и от Realtime, и панель
  // закрывалась бы под руками. Стоит ДО цепочки if/else ниже, чтобы её не разорвать.
  if(S.tab==='sorting'&&_lastTab!=='sorting'&&typeof sortPrintOpen!=='undefined')sortPrintOpen=false;
  // «Вопросы клиентов без ответа» в Центре контроля — то же правило: при заходе свёрнута.
  if(S.tab==='notify'&&_lastTab!=='notify'){nfWaOpen=false;nfHoOpen=false;}
  // «Финансы» при каждом входе открываются с датой «с» = сегодня (просьба владельца 05.12.2026)
  // Администратору Jyldam и Fullfilment при каждом входе (и после обновления страницы) открываются с «Оплата: сегодня»,
  // сохранённые фильтры ему не возвращаются (просьба владельца 10.12.2026)
  if(S.tab==='orders'&&_lastTab!=='orders'&&typeof ordersAdminDefaults==='function')ordersAdminDefaults();
  if(S.tab==='ket_orders'&&_lastTab!=='ket_orders'&&typeof inbAdminDefaults==='function')inbAdminDefaults();
  if(S.tab==='finance'&&_lastTab!=='finance'&&typeof finFilter==='object'&&typeof localToday==='function'){finFilter.dateFrom=localToday();finFilter.dateTo='';if(typeof finPage!=='undefined')finPage=1;}
  /* Канал и сверку переписки снимаем ТОЛЬКО когда человек ушёл ИЗ модуля, а не на каждой
     перерисовке. render() зовёт каждое событие Realtime по заказам, и прежняя версия
     (снять здесь, завести в renderWhatsapp) сбрасывала отсчёт раньше, чем он доходил до
     конца: свежие сообщения не подтягивались вообще. */
  if(_lastTab==='whatsapp'&&S.tab!=='whatsapp'){
    if(typeof waModStopPoll==='function')waModStopPoll();
    if(typeof waModRtStop==='function')waModRtStop();
  }
  // То же правило для модуля Green API (js/30): таймер, канал и опрос QR-кода снимаем
  // только при уходе из него.
  if(_lastTab==='greenapi'&&S.tab!=='greenapi'){
    if(typeof gaStopPoll==='function')gaStopPoll();
    if(typeof gaRtStop==='function')gaRtStop();
  }
  if(_lastTab==='settlements'&&S.tab!=='settlements'&&typeof stStopPayWatch==='function')stStopPayWatch();
  if(S.tab==='dashboard'){
    // Таблицы по дням при входе всегда свёрнуты: они длинные, и из-за них не видно
    // карточек наверху. Раскрывает их человек сам, и только на время этого захода.
    if(typeof dashOpen==='object'&&_lastTab!=='dashboard'){dashOpen.days=false;dashOpen.pickers=false;}
    renderDashboard();
  }
  else if(S.tab==='pickups')renderPickups();
  else if(S.tab==='orders')renderOrders();
  else if(S.tab==='baraholka')renderOrders('baraholka');
  else if(S.tab==='ket_orders')renderInboundOrders();
  else if(S.tab==='orders_all')renderOrdersAll();
  else if(S.tab==='courier')renderOrders('courier');
  else if(S.tab==='mail')renderOrders('mail');
  else if(S.tab==='today')renderOrders('today');
  else if(S.tab==='partners')renderPartnersPage();
  else if(S.tab==='settings')renderSettings();
  else if(S.tab==='users')renderUsers();
  else if(S.tab==='mydept'){if(typeof renderMyDept==='function')renderMyDept();}
  else if(S.tab==='history')renderHistory();
  else if(S.tab==='notify')renderNotify();
  else if(S.tab==='cash')renderCash();
  else if(S.tab==='sorting')renderSorting();
  else if(S.tab==='filling')renderFilling();
  else if(S.tab==='finance')renderFinance();
  else if(S.tab==='settlements'||S.tab==='barsettlements'){
    if(S.tab==='barsettlements'){S.tab='settlements';if(typeof settlementsPane!=='undefined')settlementsPane='bar';}
    renderSettlements();
  }
  else if(S.tab==='calc')renderCalc();
  else if(S.tab==='profit')renderProfit();
  else if(S.tab==='perf')renderPerf();
  else if(S.tab==='intercity')renderIntercity();
  else if(S.tab==='whatsapp')renderWhatsapp();
  else if(S.tab==='greenapi')renderGreen();
  else if(S.tab==='telephony')renderTelephony();
  else if(S.tab==='mydelivery')renderCourierCab();
  else if(S.tab==='myreport')renderCourierReport();
  else if(S.tab==='citycab')renderCityCab();
  else if(S.tab==='sales')renderSalesDesk();
  _lastTab=S.tab;
}