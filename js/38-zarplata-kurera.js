/* ЗАРПЛАТА КУРЬЕРА — «Настройки» → «Финансы» → «Зарплата курьера» (просьба владельца 02.12.2026,
   образец — таблица «ЗП» в панели KET). Сетка ставок: строки — города из «Курьерских городов»,
   столбцы — статусы из справочника «Статус курьера», в ячейке — сколько платим курьеру за
   проставленный статус в этом городе. Статус курьера заводят в «Настройках» → «Статус курьера»,
   и каждый новый статус сам становится столбцом.

   Таблица базы — courier_pay_rates (db/102): строка на пару «город + статус». Читает тот, у кого
   «Справочники → просмотр», пишет — «Справочники → редактирование».

   ЭТО ТОЛЬКО СТАВКИ. Начисления по ним (сколько курьер заработал за день) пока никто не считает.

   Пустая ячейка — ставка не задана (в базе amount = null); ноль — «за этот статус не платим». */
let cpayRates=null;            // Map «город|статус» → сумма из базы; null — ещё не читали или не прочиталось
let cpayErr='';
const cpayDraft=new Map();     // несохранённые правки: «город|статус» → то, что набрано в поле
const cpayKey=(c,s)=>c+'|'+s;

async function cpayLoad(){
  cpayErr='';
  try{
    const m=new Map();
    for(let from=0;;from+=1000){
      const {data,error}=await sb.from('courier_pay_rates').select('city_id,status_id,amount')
        .order('city_id').order('status_id').range(from,from+999);
      if(error)throw error;
      (data||[]).forEach(r=>m.set(cpayKey(r.city_id,r.status_id),r.amount));
      if(!data||data.length<1000)break;
    }
    cpayRates=m;
  }catch(e){cpayRates=null;cpayErr=dbErrText(e);}
}
async function renderCourierPay(){
  const box=$('dirContent');if(!box)return;
  box.innerHTML='<div class="panel"><div class="empty">Загружаем ставки…</div></div>';
  await cpayLoad();
  if(S.dir!=='courier_pay'||!$('dirContent'))return;     // пока грузили, человек ушёл в другой пункт
  cpayDraw();
}
// что стоит в базе, строкой для поля
function cpayDbText(k){const v=cpayRates?cpayRates.get(k):null;return v==null?'':String(+v);}
function cpayShown(k){return cpayDraft.has(k)?cpayDraft.get(k):cpayDbText(k);}
// набранное → число | null (пусто) | NaN (не число)
function cpayParse(v){const n=numLoose(v);return n==null?null:((isNaN(n)||n<0)?NaN:n);}
// правка считается правкой, только если значение реально отличается от базы
function cpayPut(k,raw){
  const a=cpayParse(raw),b=cpayParse(cpayDbText(k));
  if(a===b||(a!=null&&b!=null&&!isNaN(a)&&a===b))cpayDraft.delete(k);
  else cpayDraft.set(k,String(raw).trim());
}
function cpaySaveLabel(){
  const b=$('cpaySave');if(!b)return;
  b.disabled=!cpayDraft.size;
  b.textContent=cpayDraft.size?`Сохранить (${cpayDraft.size})`:'Сохранить';
  const r=$('cpayReset');if(r)r.style.display=cpayDraft.size?'':'none';
}
function cpayDraw(){
  const box=$('dirContent');if(!box)return;
  if(cpayRates===null){
    box.innerHTML=`<div class="panel"><div class="empty">Не удалось прочитать ставки${cpayErr?': '+esc(cpayErr):''}.<br><br>
      <button class="btn" id="cpayRetry">Повторить</button></div></div>`;
    $('cpayRetry').onclick=()=>renderCourierPay();
    return;
  }
  const canEdit=canEditDir();
  // после сохранения таблица рисуется заново — место прокрутки оставляем прежним
  const oldWrap=box.querySelector('.cpay-wrap'),keepX=oldWrap?oldWrap.scrollLeft:0,keepY=oldWrap?oldWrap.scrollTop:0;
  const cities=(S.courier_cities||[]).slice().sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru'));
  const sts=extraStatusList('courier');
  const dis=canEdit?'':'disabled';
  const stHead=sts.map(s=>`<th><span class="status-badge ro" style="${extraStatusStyle(s)}">${esc(s.name||'—')}</span></th>`).join('');
  const allRow=(canEdit&&sts.length&&cities.length)?`<tr class="cpay-all"><td class="cpay-city">Всем городам ↓</td>${sts.map(s=>
    `<td><input inputmode="decimal" data-cpayall="${s.id}" placeholder="всем" title="Впишите сумму и нажмите Enter — она встанет во все города этого столбца"></td>`).join('')}</tr>`:'';
  const body=cities.map(c=>`<tr><td class="cpay-city">${esc(c.name||'—')}</td>${sts.map(s=>{
    const k=cpayKey(c.id,s.id);
    return `<td><input inputmode="decimal" data-cpay="${k}" value="${esc(cpayShown(k))}" placeholder="—" class="${cpayDraft.has(k)?'changed':''}" ${dis}></td>`;}).join('')}</tr>`).join('');
  box.innerHTML=`<div class="panel">
    <div class="panel-head"><h2>Зарплата курьера</h2><span class="count">${cities.length}</span>
      ${canEdit&&sts.length?`<span style="margin-left:auto;display:flex;gap:8px"><button class="btn ghost sm" id="cpayReset" style="display:none">Отменить правки</button><button class="btn primary sm" id="cpaySave" disabled>Сохранить</button></span>`:''}</div>
    <div class="hint" style="padding:10px 16px 0"><b>Статусы из набора «ОПЛ Общие» в зарплату идут всегда:</b> если у такого статуса в городе ставка пустая или 0, курьеру считается ставка статуса «ОПЛ» этого города. Вписанная ставка больше нуля главнее.</div>
    <div class="hint" style="padding:10px 16px 0">Сколько платим курьеру за проставленный статус, в тенге. Строки — «Курьерские города», столбцы — справочник «Статус курьера»: новый статус сам появится здесь столбцом. Пустая ячейка — ставка не задана, ноль — за этот статус не платим.</div>
    ${sts.length?'':`<div class="cpay-note">Статусы курьера ещё не заведены, поэтому столбцов со ставками пока нет. Добавьте их в «Настройках» → «Статус курьера» — и вернитесь сюда.
      <button class="btn sm" id="cpayGoSt" style="margin-left:8px">Открыть «Статус курьера»</button></div>`}
    ${cities.length?`<div class="cpay-wrap"><table class="cpay-table"><thead><tr><th class="cpay-city">Город</th>${stHead}</tr></thead>
      <tbody>${allRow}${body}</tbody></table></div>`
      :'<div class="empty">Городов нет: добавьте их в «Настройках» → «Курьерские города».</div>'}
  </div>`;
  if($('cpayGoSt'))$('cpayGoSt').onclick=()=>{S.dir='xst_courier';renderSettings();};
  cpayScrollBind(box.querySelector('.cpay-wrap'),keepX,keepY);
  if(!canEdit)return;
  box.querySelectorAll('[data-cpay]').forEach(inp=>{
    inp.oninput=()=>{cpayPut(inp.dataset.cpay,inp.value);inp.classList.toggle('changed',cpayDraft.has(inp.dataset.cpay));cpaySaveLabel();};
  });
  // «Всем городам»: сумма встаёт во весь столбец по Enter или при уходе из поля
  box.querySelectorAll('[data-cpayall]').forEach(inp=>{
    const apply=()=>{
      const raw=inp.value.trim();if(raw==='')return;
      if(isNaN(cpayParse(raw))){toast('Сумма — число, например 500');return;}
      box.querySelectorAll('[data-cpay]').forEach(c=>{
        if(c.dataset.cpay.split('|')[1]!==inp.dataset.cpayall)return;
        c.value=raw;cpayPut(c.dataset.cpay,raw);c.classList.toggle('changed',cpayDraft.has(c.dataset.cpay));
      });
      inp.value='';cpaySaveLabel();
    };
    inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();apply();}};
    inp.onchange=apply;
  });
  if($('cpayReset'))$('cpayReset').onclick=()=>{cpayDraft.clear();cpayDraw();};
  if($('cpaySave'))$('cpaySave').onclick=cpaySave;
  cpaySaveLabel();
}
async function cpaySave(){
  if(!cpayDraft.size)return;
  const rows=[];
  for(const [k,raw] of cpayDraft){
    const n=cpayParse(raw);
    if(isNaN(n)){
      toast('Сумма — число, например 500');
      const el=document.querySelector(`[data-cpay="${k}"]`);if(el)el.focus();
      return;
    }
    const [city_id,status_id]=k.split('|');
    rows.push({city_id,status_id,amount:n,updated_at:new Date(typeof nowMs==='function'?nowMs():Date.now()).toISOString(),updated_by:(S.me&&S.me.id)||null});
  }
  const btn=$('cpaySave');if(btn){btn.disabled=true;btn.textContent='Сохраняем…';}
  let err='',saved=0;
  try{
    for(let i=0;i<rows.length;i+=500){
      const r=await sb.from('courier_pay_rates').upsert(rows.slice(i,i+500),{onConflict:'city_id,status_id'}).select('city_id');
      if(r.error)throw r.error;
      saved+=(r.data||[]).length;
    }
  }catch(e){err=dbErrText(e);}
  if(err||saved<rows.length){
    toast('Ставки не сохранены'+(err?': '+err:' — нет прав на запись'),5000);
    cpaySaveLabel();
    return;
  }
  rows.forEach(r=>cpayRates.set(cpayKey(r.city_id,r.status_id),r.amount));
  cpayDraft.clear();
  logAction('update','courier_pay_rates',{entity_label:`Зарплата курьера: изменено ставок — ${rows.length}`});
  toast(`Ставки сохранены: ${rows.length}`);
  cpayDraw();
}

/* ПРОКРУТКА ТАБЛИЦЫ МЫШЬЮ (жалоба владельца 03.12.2026: «вправо не двигается у кого не ноутбук»).
   Ползунок теперь виден всегда (css), а ещё таблицу можно тянуть: зажали мышь на заголовке, названии
   города или между полями — и повели. В полях ввода перетаскивание не работает: там выделяют текст. */
function cpayScrollBind(wrap,x,y){
  if(!wrap)return;
  if(x)wrap.scrollLeft=x;
  if(y)wrap.scrollTop=y;
  let drag=null;
  wrap.addEventListener('mousedown',e=>{
    if(e.button!==0||e.target.closest('input,button,select,a'))return;
    // нажали на саму полосу прокрутки — ею и двигают, перетаскивание не начинаем
    const r=wrap.getBoundingClientRect();
    if(e.clientX>r.left+wrap.clientWidth||e.clientY>r.top+wrap.clientHeight)return;
    drag={x:e.clientX,y:e.clientY,sl:wrap.scrollLeft,st:wrap.scrollTop};
    wrap.classList.add('dragging');e.preventDefault();
  });
  const move=e=>{if(!drag)return;wrap.scrollLeft=drag.sl-(e.clientX-drag.x);wrap.scrollTop=drag.st-(e.clientY-drag.y);};
  const up=()=>{if(!drag)return;drag=null;wrap.classList.remove('dragging');};
  wrap.addEventListener('mousemove',move);
  wrap.addEventListener('mouseup',up);
  wrap.addEventListener('mouseleave',up);
}
