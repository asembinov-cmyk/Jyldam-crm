/* ===== ПРЕДИКТИВНЫЙ ОБЗВОН ЗАКАЗОВ CPA — сценарии и очередь (04.12.2026) =====
   Просьба владельца: «в заказах CPA трафик создать очередь на предиктивный обзвон; доступ у админа и
   Руководителя отдела КС; параметры заказов, которые надо обзванивать, выставлять вручную и сохранять
   сценарий». Блок стоит над фильтрами CPA трафика.

   Сценарий — сохранённые параметры (cpa_dial_scenarios.params, db/130). «Сформировать очередь» зовёт
   функцию базы cpa_dial_build: она отбирает заказы (cpa_dial_match — до 5000, только с номером из 10+ цифр)
   и кладёт в cpa_dial_queue тех, кого там ещё нет. Сам обзвон делает станция — этим файлом не запускается.
   Доступ: cpa_dial_can() в базе (администратор или роль «Руководитель отдела К/С…»), на экране — cdCan(). */

let cdOpen=false,cdScen=null,cdStats={},cdBusy=false,cdErr='';
function cdCan(){
  if(typeof isAdmin==='function'&&isAdmin())return true;
  const r=S.me&&S.me.role_id&&(S.roles||[]).find(x=>x.id===S.me.role_id);
  return !!(r&&/^руководитель отдела (к\/с|ful+fil+ment)/i.test(String(r.name||'').trim()));
}
const CD_DELIV_DAY={'':'любая',today:'сегодня',tomorrow:'завтра',today_tomorrow:'сегодня и завтра',overdue:'просрочена',none:'не указана'};
const CD_STATE={pending:'ждёт звонка',calling:'звоним',answered:'дозвонились',done:'готово',no_answer:'не ответил',busy:'занято',failed:'ошибка',skipped:'пропущен'};

function cdPanelHtml(){
  if(!cdCan())return '';
  const n=(cdScen||[]).length;
  return `<div class="cd-panel${cdOpen?' open':''}" id="cdPanel">
    <button type="button" class="cd-head" id="cdToggle"><span class="cd-ic">📞</span><b>Предиктивный обзвон</b>
      <span class="cd-sub">${cdScen?`сценариев: ${n}`:'сценарии и очередь'}</span><span class="cd-arr">${cdOpen?'▴':'▾'}</span></button>
    <div class="cd-body" id="cdBody">${cdOpen?cdBodyHtml():''}</div></div>`;
}
function cdBodyHtml(){
  if(cdErr)return `<div class="cd-empty" style="color:var(--rust)">${esc(cdErr)}</div>`;
  if(!cdScen)return '<div class="cd-empty">Загружаем сценарии…</div>';
  const st=id=>cdStats[id]||{};
  const sum=(id,ks)=>ks.reduce((a,k)=>a+(st(id)[k]||0),0);
  return `<div class="cd-top"><span class="cd-note">Сценарий — сохранённые условия: какие заказы обзванивать. «Сформировать очередь» добавляет подходящие заказы, которых в очереди ещё нет.</span>
      <button type="button" class="btn sm ghost" id="cdCfg">⚙ Настройки набора</button><button type="button" class="btn primary sm" id="cdNew">＋ Новый сценарий</button></div>
    ${cdScen.length?`<div class="table-scroll"><table class="cd-table"><thead><tr><th>Сценарий</th><th>Условия</th><th>Очередь</th><th></th></tr></thead><tbody>
    ${cdScen.map(s=>`<tr data-cdrow="${s.id}"><td><b>${esc(s.name)}</b>${s.active?'':' <span class="cd-off">выключен</span>'}${s.comment?`<div class="cd-mut">${esc(s.comment)}</div>`:''}
        <div class="cd-mut">${s.built_at?'очередь собрана '+esc(fmtDateTime(s.built_at)):'очередь ещё не собиралась'}</div></td>
      <td class="cd-par">${esc(cdParamsText(s.params||{}))}</td>
      <td class="cd-cnt"><div>ждут звонка <b>${sum(s.id,['pending','calling'])}</b></div><div>дозвонились <b>${sum(s.id,['answered','done'])}</b></div><div>не дозвонились <b>${sum(s.id,['no_answer','busy','failed'])}</b></div></td>
      <td class="cd-act"><button type="button" class="btn sm" data-cdbuild="${s.id}">⟳ Сформировать</button>
        <button type="button" class="btn sm ghost" data-cdqueue="${s.id}">Очередь</button>
        <button type="button" class="btn sm ghost" data-cdedit="${s.id}" title="Изменить сценарий">✎</button>
        <button type="button" class="btn sm danger" data-cddel="${s.id}" title="Удалить сценарий и его очередь">✕</button></td></tr>`).join('')}
    </tbody></table></div>`:'<div class="cd-empty">Сценариев пока нет — нажмите «Новый сценарий»</div>'}`;
}
// словами — что выбрано в сценарии
function cdParamsText(p){
  const out=[];
  if(p.delivery)out.push(p.delivery==='courier'?'курьерская':'почтовая');
  if(p.added_from||p.added_to){const f=d=>d?d.split('-').reverse().join('.'):'…';out.push('добавлен '+(p.added_from===p.added_to?f(p.added_from):f(p.added_from)+' — '+f(p.added_to)));}
  else if(+p.added_days>0)out.push('добавлен за '+p.added_days+' дн.');
  if(p.deliv_day)out.push('доставка: '+(CD_DELIV_DAY[p.deliv_day]||p.deliv_day));
  const nm=(arr,f)=>(arr||[]).map(f).filter(Boolean);
  if((p.order_status_names||[]).length)out.push('статус заказа: '+p.order_status_names.join(', '));
  const cs=nm(p.courier_status,id=>id==='-none'?'без статуса':(extraStatusObj(id)||{}).name);
  if(cs.length)out.push('статус курьера: '+cs.join(', '));
  const ss=nm(p.send_status,c=>KET_SEND_STATUS[c]||c);if(ss.length)out.push('статус отправки: '+ss.join(', '));
  const kz=nm(p.status_kz,c=>KET_STATUS_KZ[c]||c);if(kz.length)out.push('статус посылки: '+kz.join(', '));
  const pt=nm(p.partners,id=>((S.warehouse_partners||[]).find(x=>x.id===id)||{}).name);if(pt.length)out.push('партнёры: '+pt.join(', '));
  if((p.ket_delivery||[]).length)out.push('город доставки: '+p.ket_delivery.join(', '));
  out.push('попыток '+(p.max_attempts||3)+', повтор через '+cdRetryText(p)+', '+(p.hours_from||'09:00')+'–'+(p.hours_to||'20:00'));
  return out.join(' · ');
}
async function cdLoad(){
  if(cdBusy)return;cdBusy=true;cdErr='';
  try{
    const [a,b]=await Promise.all([
      sb.from('cpa_dial_scenarios').select('*').order('created_at',{ascending:true}),
      sb.rpc('cpa_dial_stats')]);
    if(a.error)throw a.error;
    cdScen=a.data||[];cdStats={};
    (b.data||[]).forEach(r=>{(cdStats[r.scenario_id]=cdStats[r.scenario_id]||{})[r.state]=r.n;});
  }catch(e){cdErr='Сценарии не загрузились: '+dbErrText(e);}
  cdBusy=false;cdRedraw();
}
/* ПАУЗА ОБЗВОНА ДЛЯ ОПЕРАТОРА (05.12.2026). Вопрос логиста: «как закрыть онлайн-звонок, чтобы позвонить клиенту
   на доставке». Пока обзвон включён, станция шлёт оператору звонок за звонком, и набрать клиента самому некогда.
   Полоса над списком «CPA трафика» видна только операторам обзвона (роль из «Настроек набора»): «⏸ Пауза» — станция
   перестаёт давать звонки этому оператору (не дольше 30 минут, потом пауза снимается сама), сам он остаётся на
   линии и звонит кнопкой «Звонок» в строке заказа. Служба набора перечитывает список операторов раз в 10 секунд.
   База: tel_operators.dial_pause_until, функции cpa_dial_pause / cpa_dial_my_state. */
const CD_PAUSE_MIN=30;
let cdOp={state:null,at:0,busy:false,timer:null};
function cdOpPausedUntil(){
  const s=cdOp.state,t=s&&s.paused_until?new Date(s.paused_until).getTime():0;
  return t>nowMs()?t:0;
}
function cdOpBarInner(){
  const s=cdOp.state;
  if(!s||!s.operator||!s.enabled||!s.has_ext)return '';
  const until=cdOpPausedUntil();
  if(until){
    const hm=new Date(until).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
    return `<span class="cd-opdot off"></span><b>Обзвон на паузе до ${esc(hm)}</b>
      <span class="cd-sub">звонки обзвона к вам не идут. Звоните клиенту кнопкой «Звонок» в строке заказа.</span>
      <button type="button" class="btn primary" id="cdOpResume">▶ Принимать обзвон</button>`;
  }
  return `<span class="cd-opdot on"></span><b>Обзвон включён</b>
    <span class="cd-sub">звонки приходят сами, пока вы на линии. Нужно позвонить клиенту самому — поставьте паузу.</span>
    <button type="button" class="btn" id="cdOpPause">⏸ Пауза</button>`;
}
function cdOpBarHtml(){
  // не оператору обзвона базу больше не спрашиваем; оператору — не чаще раза в полминуты
  const known=cdOp.state&&cdOp.state.operator===false;
  if(!known&&!cdOp.busy&&Date.now()-cdOp.at>30000)cdOpLoad();
  const inner=cdOpBarInner();
  return `<div class="cd-opbar" id="cdOpBar"${inner?'':' hidden'}>${inner}</div>`;
}
async function cdOpLoad(){
  cdOp.busy=true;
  try{const r=await sb.rpc('cpa_dial_my_state');if(!r.error&&r.data)cdOp.state=r.data;}catch(e){}
  cdOp.busy=false;cdOp.at=Date.now();
  cdOpRedraw();
}
function cdOpRedraw(){
  const b=$('cdOpBar');
  if(b){const inner=cdOpBarInner();b.hidden=!inner;b.innerHTML=inner;cdOpBind();}
  // пауза кончается сама — в этот момент полоса должна вернуться к «Обзвон включён»
  clearTimeout(cdOp.timer);
  const until=cdOpPausedUntil();
  if(until)cdOp.timer=setTimeout(cdOpRedraw,Math.max(1000,until-nowMs()+500));
}
function cdOpBind(){
  if($('cdOpPause'))$('cdOpPause').onclick=()=>cdOpSet(true);
  if($('cdOpResume'))$('cdOpResume').onclick=()=>cdOpSet(false);
}
async function cdOpSet(on){
  const btn=$(on?'cdOpPause':'cdOpResume');if(btn)btn.disabled=true;
  let d=null,err='';
  try{const r=await sb.rpc('cpa_dial_pause',{p_on:!!on,p_minutes:CD_PAUSE_MIN});if(r.error)err=dbErrText(r.error);else d=r.data;}catch(e){err=dbErrText(e);}
  if(!d){if(btn)btn.disabled=false;toast('Не получилось: '+(err||'нет ответа'),5000);return;}
  if(d.has_ext===false){toast('Вас нет в «Настройки» → «Операторы» — звонки обзвона к вам и так не идут',6000);return;}
  cdOp.state=Object.assign({},cdOp.state||{},{operator:true,has_ext:true,paused_until:d.paused_until||null});
  cdOpRedraw();
  toast(on?'Пауза включена. В течение 10 секунд звонки обзвона перестанут приходить':'Обзвон снова включён — звонки пойдут в течение 10 секунд',5000);
}

function cdRedraw(){
  const p=$('cdPanel');if(!p)return;
  p.outerHTML=cdPanelHtml();cdBind();
}
function cdBind(){
  cdOpBind();
  const p=$('cdPanel');if(!p)return;
  $('cdToggle').onclick=()=>{cdOpen=!cdOpen;cdRedraw();if(cdOpen&&!cdScen)cdLoad();};
  if($('cdNew'))$('cdNew').onclick=()=>cdModal(null);
  if($('cdCfg'))$('cdCfg').onclick=()=>cdConfigModal();
  p.querySelectorAll('[data-cdedit]').forEach(b=>b.onclick=()=>cdModal(b.dataset.cdedit));
  p.querySelectorAll('[data-cdbuild]').forEach(b=>b.onclick=()=>cdBuild(b.dataset.cdbuild,b));
  p.querySelectorAll('[data-cdqueue]').forEach(b=>b.onclick=()=>cdQueueModal(b.dataset.cdqueue));
  p.querySelectorAll('[data-cddel]').forEach(b=>b.onclick=()=>cdDelete(b.dataset.cddel));
  if(cdOpen&&!cdScen&&!cdBusy&&!cdErr)cdLoad();
}

/* ---------- окно сценария ---------- */
function cdChecks(name,list,picked){
  const set=new Set(picked||[]);
  const bar=list.length?`<span class="cd-allbar"><button type="button" class="btn ghost sm" data-cdall="${name}" data-v="1">Выбрать все</button><button type="button" class="btn ghost sm" data-cdall="${name}" data-v="0">Снять все</button></span>`:'';
  return bar+`<div class="cd-checks" data-cdname="${name}">${list.length?list.map(x=>`<label><input type="checkbox" value="${esc(x.id)}" ${set.has(x.id)?'checked':''}><span>${esc(x.name)}</span></label>`).join(''):'<span class="cd-mut">список пуст</span>'}</div>`;
}
function cdPicked(name){return [...document.querySelectorAll(`[data-cdname="${name}"] input:checked`)].map(i=>i.value);}
// статусы заказа CPA: «СРА к/с», «Почта» и общие — одной строкой на название (одноимённые разных наборов вместе)
function cdOrderStatusGroups(){
  const by=new Map();
  (S.orderStatuses||[]).filter(s=>['cpa','post',''].includes(s.kind||'')).forEach(s=>{
    const k=String(s.name||'').trim().toLowerCase();if(!k)return;
    if(!by.has(k))by.set(k,{id:k,name:String(s.name).trim(),ids:[],sort:+s.sort||0});
    by.get(k).ids.push(s.id);});
  return [...by.values()].sort((a,b)=>a.sort-b.sort||a.name.localeCompare(b.name,'ru'));
}
function cdModal(id){
  const s=id?(cdScen||[]).find(x=>x.id===id):{name:'',params:{},active:true};
  if(!s)return;
  const p=s.params||{};
  cdKeepDays=(!p.added_from&&!p.added_to&&+p.added_days>0)?+p.added_days:null;
  const og=cdOrderStatusGroups();
  const ogPicked=og.filter(g=>g.ids.some(x=>(p.order_status||[]).includes(x))).map(g=>g.id);
  const dict=d=>Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>({id:c,name:d[c]}));
  const parts=[...(S.warehouse_partners||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru')).map(x=>({id:x.id,name:x.name||'—'}));
  const cs=extraStatusList('courier').map(x=>({id:x.id,name:x.name||'—'}));cs.push({id:'-none',name:'— без статуса курьера —'});
  const ov=showModal(id?'Сценарий обзвона':'Новый сценарий обзвона',`
    <div class="grid2">
      <div class="field full" style="grid-column:1/-1"><label>Название сценария</label><input id="cd_name" value="${esc(s.name||'')}" placeholder="например: Курьерские — доставка завтра, не подтверждены"></div>
      <div class="field"><label>Тип доставки</label><select id="cd_dlv"><option value="">Все</option>
        <option value="courier" ${p.delivery==='courier'?'selected':''}>Курьерская</option><option value="mail" ${p.delivery==='mail'?'selected':''}>Почтовая</option></select></div>
      <div class="field"><label>Дата добавления</label><div class="cd-dr"><input id="cd_af" type="date" value="${p.added_from||''}"><span>—</span><input id="cd_at" type="date" value="${p.added_to||''}"></div><div class="cd-dr-btns">${CD_ADD_PRESETS.map(([k,t])=>`<button type="button" class="btn ghost sm" data-cdadd="${k}">${t}</button>`).join('')}</div>${!p.added_from&&!p.added_to&&+p.added_days>0?`<div class="muted" id="cd_oldd" style="font-size:12px">сейчас: за последние ${p.added_days} дн. — выберите даты, чтобы заменить</div>`:''}</div>
      <div class="field"><label>Дата доставки</label><select id="cd_dday">${Object.keys(CD_DELIV_DAY).map(k=>`<option value="${k}" ${(p.deliv_day||'')===k?'selected':''}>${CD_DELIV_DAY[k]}</option>`).join('')}</select></div>
      <div class="field"><label>Город доставки (код KET, через запятую)</label><input id="cd_kd" value="${esc((p.ket_delivery||[]).join(', '))}" placeholder="ALMATA, ASTANA-KURER — пусто: все"></div>
    </div>
    <div class="cd-sect"><b>Статус заказа СРА к/с</b>${cdChecks('os',og,ogPicked)}</div>
    <div class="cd-sect"><b>Статус курьера</b>${cdChecks('cs',cs,p.courier_status)}</div>
    <div class="cd-sect"><b>Статус отправки (KET)</b>${cdChecks('ss',dict(typeof ketDict==='function'?ketDict('send_status'):KET_SEND_STATUS),p.send_status)}</div>
    <div class="cd-sect"><b>Статус посылки (KET)</b>${cdChecks('kz',dict(typeof ketDict==='function'?ketDict('status_kz'):KET_STATUS_KZ),p.status_kz)}</div>
    <div class="cd-sect"><b>Партнёры</b>${cdChecks('pt',parts,p.partners)}</div>
    <div class="cd-hint">В каждом блоке: ничего не отмечено — подходит любое значение; отмечено несколько — любое из них.</div>
    <div class="grid2" style="margin-top:10px">
      <div class="field"><label>Попыток дозвона на заказ</label><input id="cd_att" type="number" min="1" max="10" value="${p.max_attempts||3}"></div>
      <div class="field"><label>Повторный звонок через</label><div style="display:flex;gap:8px"><input id="cd_retry" type="number" min="1" value="${cdRetryVal(p).v}" style="flex:1"><select id="cd_retry_u" style="width:110px"><option value="s"${cdRetryVal(p).u==='s'?' selected':''}>секунд</option><option value="m"${cdRetryVal(p).u==='m'?' selected':''}>минут</option></select></div></div>
      <div class="field"><label>Звонить с</label><input id="cd_hf" type="time" value="${esc(p.hours_from||'09:00')}"></div>
      <div class="field"><label>Звонить до</label><input id="cd_ht" type="time" value="${esc(p.hours_to||'20:00')}"></div>
      <div class="field full" style="grid-column:1/-1"><label>Комментарий</label><input id="cd_comment" value="${esc(s.comment||'')}" placeholder="что говорить, кому"></div>
      <label class="pom-paid" style="grid-column:1/-1"><input type="checkbox" id="cd_active" ${s.active!==false?'checked':''}> Сценарий включён</label>
    </div>
    <div class="cd-prev"><button type="button" class="btn sm" id="cd_count">Сколько заказов подходит</button><span id="cd_cnt" class="cd-mut"></span></div>`,
    async()=>{
      const name=val('cd_name').trim();if(!name){toast('Укажите название сценария');return false;}
      const params=cdReadParams(og);
      const row={name,params,comment:val('cd_comment').trim()||null,active:!!$('cd_active').checked,updated_at:new Date().toISOString()};
      let r;
      if(id)r=await sb.from('cpa_dial_scenarios').update(row).eq('id',id).select('id');
      else{row.created_by_name=(S.me&&(S.me.full_name||S.me.email))||null;r=await sb.from('cpa_dial_scenarios').insert(row).select('id');}
      if(r.error||!(r.data||[]).length){toast('Не сохранено: '+(r.error?dbErrText(r.error):'нет доступа'));return false;}
      logAction(id?'update':'create','cpa_dial_scenarios',{entity_id:r.data[0].id,entity_label:'Сценарий обзвона «'+name+'»'});
      toast('Сценарий сохранён');cdScen=null;cdLoad();return true;
    },{wide:true});
  const cnt=ov.querySelector('#cd_count');
  cnt.onclick=async()=>{
    cnt.disabled=true;$('cd_cnt').textContent='считаем…';
    const {data,error}=await sb.rpc('cpa_dial_preview',{p:cdReadParams(og)});
    cnt.disabled=false;
    $('cd_cnt').textContent=error?'не посчиталось: '+dbErrText(error):`подходит заказов: ${data}${data>=5000?' (в очередь за раз попадёт не больше 5000)':''}`;
  };
}
function cdReadParams(og){
  const num=(id,d)=>{const v=parseInt(String(val(id)).trim(),10);return isNaN(v)?d:v;};
  const osNames=cdPicked('os');
  const groups=og.filter(g=>osNames.includes(g.id));
  return {
    delivery:val('cd_dlv')||'',
    added_from:val('cd_af')||null,added_to:val('cd_at')||null,
    added_days:(!val('cd_af')&&!val('cd_at'))?(cdKeepDays||null):null,
    deliv_day:val('cd_dday')||'',
    ket_delivery:String(val('cd_kd')||'').split(/[,;\s]+/).map(x=>x.trim().toUpperCase()).filter(Boolean),
    order_status:groups.flatMap(g=>g.ids),order_status_names:groups.map(g=>g.name),
    courier_status:cdPicked('cs'),send_status:cdPicked('ss'),status_kz:cdPicked('kz'),partners:cdPicked('pt'),
    max_attempts:Math.max(1,num('cd_att',3)),...cdRetryRead(num('cd_retry',30),val('cd_retry_u')),
    hours_from:val('cd_hf')||'09:00',hours_to:val('cd_ht')||'20:00'};
}
/* Повторный звонок: в params — retry_sec (секунды, не меньше 10); retry_min оставлен для старых сценариев.
   Сервер (cpa_dial_report) берёт retry_sec, а без него retry_min × 60. */
function cdRetrySec(p){ const s=parseInt(p&&p.retry_sec,10); if(s>0) return Math.max(10,s); return Math.max(1,parseInt(p&&p.retry_min,10)||30)*60; }
function cdRetryVal(p){ const s=cdRetrySec(p); return (s%60===0&&s>=60)?{v:s/60,u:'m'}:{v:s,u:'s'}; }
function cdRetryText(p){ const r=cdRetryVal(p); return r.v+(r.u==='m'?' мин':' сек'); }
function cdRetryRead(n,u){ const sec=Math.max(10,Math.round((n>0?n:30)*(u==='m'?60:1))); return {retry_sec:sec,retry_min:Math.max(1,Math.ceil(sec/60))}; }
async function cdBuild(id,btn){
  const s=(cdScen||[]).find(x=>x.id===id);if(!s)return;
  const st=cdStats[id]||{},waiting=(st.pending||0)+(st.no_answer||0)+(st.busy||0)+(st.failed||0);
  let reset=false;
  if(waiting)reset=confirm(`В очереди «${s.name}» уже ${waiting} незавершённых звонков.\n\nОК — очистить их и собрать очередь заново по условиям сценария.\nОтмена — только добавить новые подходящие заказы.`);
  if(btn){btn.disabled=true;btn.textContent='Собираем…';}
  const {data,error}=await sb.rpc('cpa_dial_build',{p_scenario:id,p_reset:reset});
  if(btn){btn.disabled=false;btn.textContent='⟳ Сформировать';}
  if(error){toast('Очередь не сформирована: '+dbErrText(error));return;}
  logAction('update','cpa_dial_queue',{entity_label:`Очередь обзвона «${s.name}»: +${data.added}${data.removed?', убрано '+data.removed:''}`,meta:data});
  toast(`Очередь «${s.name}»: добавлено ${data.added}${data.removed?' · убрано прежних '+data.removed:''}`);
  cdScen=null;cdLoad();
}
async function cdDelete(id){
  const s=(cdScen||[]).find(x=>x.id===id);if(!s)return;
  if(!confirm(`Удалить сценарий «${s.name}» вместе с его очередью?`))return;
  const {error}=await sb.from('cpa_dial_scenarios').delete().eq('id',id);
  if(error){toast('Не удалено: '+dbErrText(error));return;}
  logAction('delete','cpa_dial_scenarios',{entity_id:id,entity_label:'Сценарий обзвона «'+s.name+'»'});
  cdScen=null;cdLoad();
}
async function cdQueueModal(id){
  const s=(cdScen||[]).find(x=>x.id===id);if(!s)return;
  const ov=showInfo('Очередь — '+s.name,'<div class="cd-empty">Загружаем…</div>',{wide:true});
  const {data,error}=await sb.from('cpa_dial_queue').select('id,state,attempts,next_at,last_at,result,operator_name,inbound_orders(code,external_id,client,city,ket_delivery,order_status_id)')
    .eq('scenario_id',id).order('created_at',{ascending:true}).limit(1000);
  const box=ov.querySelector('.modal-body')||ov;
  if(error){box.innerHTML=`<div class="cd-empty" style="color:var(--rust)">${esc(dbErrText(error))}</div>`;return;}
  const rows=data||[];
  box.innerHTML=rows.length?`<div class="cd-mut" style="margin-bottom:8px">Показано ${rows.length}${rows.length>=1000?' (первые 1000)':''}. Номера клиентов здесь не показываются — звонит станция.</div>
    <div class="table-scroll"><table class="cd-table"><thead><tr><th>№</th><th>Заказ</th><th>Клиент</th><th>Город</th><th>Статус заказа</th><th>Состояние</th><th>Попыток</th><th>Последний звонок</th><th>Итог</th></tr></thead><tbody>
    ${rows.map((q,i)=>{const o=q.inbound_orders||{};return `<tr><td>${i+1}</td><td>${esc(o.code||o.external_id||'—')}</td><td>${esc(o.client||'—')}</td><td>${esc(o.city||o.ket_delivery||'—')}</td>
      <td>${esc(((o.order_status_id&&orderStatusObj(o.order_status_id))||{}).name||'—')}</td><td><span class="cd-st cd-st-${q.state}">${esc(CD_STATE[q.state]||q.state)}</span></td>
      <td>${q.attempts||0}</td><td>${q.last_at?esc(fmtDateTime(q.last_at)):'—'}</td><td>${esc(q.result||'')}${q.operator_name?' · '+esc(q.operator_name):''}</td></tr>`;}).join('')}
    </tbody></table></div>`:'<div class="cd-empty">Очередь пуста — нажмите «Сформировать»</div>';
}

/* ---------- настройки набора (db/131) ----------
   Решения владельца 04.12.2026: соединённые звонки принимают сотрудники с ролью «Оператор входящий линии СРА
   трафик»; набор — по числу СВОБОДНЫХ операторов (кто в разговоре или заполняет итог, не считается).
   По умолчанию 2 номера на свободного оператора, не больше 8 линий разом, 20 секунд после разговора на итог,
   25 секунд ждём ответа клиента. Эти числа читает станция; сам набор станцией — следующий этап. */
/* ЗВОНОК ОБЗВОНА ПРИШЁЛ ОПЕРАТОРУ (зовёт телефон CRM, sfOnSession в js/24): клиент уже на линии, открываем
   карточку его заказа. Заказа может не быть в памяти раздела (оператор на другой странице списка или в другом
   разделе) — тогда он читается из базы и карточка открывается самим объектом, в S.inbound_orders не кладём.
   Если у оператора уже открыто окно (он дописывает итог прошлого звонка), его не закрываем: показываем
   полосу с кнопкой «Открыть заказ». */
let cdCallNow=null;     // {order, code, row} — заказ идущего звонка
async function cdIncoming(d){
  cdCallNow={order:d.order,code:d.code||'',row:null};
  const mine=cdCallNow;
  let o=(S.inbound_orders||[]).find(x=>x.id===d.order)||null;
  if(!o){
    try{
      const cols=typeof INB_CARD_COLS==='string'?INB_CARD_COLS:'*';   // карточке нужен заказ целиком
      const {data,error}=await sb.from('inbound_orders').select(cols).eq('id',d.order).maybeSingle();
      if(!error&&data)o=data;
    }catch(e){}
  }
  if(cdCallNow!==mine)return;            // пока читали, пришёл следующий звонок
  if(!o){toast('Звонок обзвона: заказ '+(d.code||'')+' не удалось открыть — найдите его поиском',7000);return;}
  mine.row=o;
  await cdTakeForMe(o);   // оператор логистики открыл анкету — заказ закрепляется за ним (09.12.2026)
  if(typeof inbEnsureItems==='function'){try{await inbEnsureItems([o]);}catch(e){}}
  if(cdCallNow!==mine)return;
  if(document.querySelector('.overlay .modal'))cdCallBar(mine);
  else cdCallOpen(mine);
}
function cdCallOpen(c){
  const b=document.getElementById('cdCallBar');if(b)b.remove();
  if(c&&c.kind==='orders'){cdJyOpen(c.order,c.code);return;}
  if(c&&c.row&&typeof inbCardModal==='function')inbCardModal(c.row);
}

/* ОБЫЧНЫЙ ВХОДЯЩИЙ (05.12.2026): заказ ищется по номеру звонящего — «CPA трафик» (основной и доп. номер)
   и «Заказы», функция базы tel_incoming_orders. Пока звонит — полоса «Звонит клиент · заказ N» с кнопкой;
   оператор взял трубку — карточка самого свежего заказа открывается сама (если не открыто другое окно).
   Номер звонящего — то, что прислала станция; короче 10 цифр (внутренний номер) не ищем. */
let cdAny=null;   // {sess, rows, list:[], open:false}
// rc — звонок автоперезвона ({n, at}: сколько раз клиент звонил и когда в последний раз): полоса показывается сразу,
// ещё до ответа базы, и остаётся даже когда заказ по номеру не нашёлся — оператор должен знать, что это перезвон.
async function cdIncomingAny(num,sess,rc){
  const p10=String(num||'').replace(/\D/g,'').slice(-10);
  cdAny=null;
  if(p10.length<10)return;
  const mine=cdAny={sess,rows:null,recall:rc||null};
  if(rc)cdAnyBar(mine);
  let data=null;
  try{const r=await sb.rpc('tel_incoming_orders',{p_phone:p10});if(!r.error)data=r.data;}catch(e){}
  if(cdAny!==mine)return;
  if(!data||!data.length){if(rc){mine.rows=[];cdAnyBar(mine);}return;}
  data.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  mine.rows=data;
  const st=typeof sfCall!=='undefined'?sfCall:'';
  if(st==='talk')cdAnyOpen(mine);else cdAnyBar(mine);
}
function cdOnTalk(sess){
  if(!cdAny||cdAny.sess!==sess||!cdAny.rows)return;   // ответ базы ещё не пришёл — откроем по приходу
  if(!cdAny.rows.length)return;                        // перезвон, а заказа по номеру нет — остаётся полоса
  cdAnyOpen(cdAny);
}
async function cdAnyOpen(c){
  if(c.opened)return;c.opened=true;
  if(document.querySelector('.overlay .modal')){cdAnyBar(c);return;}
  cdAnyGo(c.rows[0]);
}
/* ЗАКАЗ JYLDAM ПО ВХОДЯЩЕМУ ЗВОНКУ (23.12.2026). В памяти его может не быть: заказ старше загруженного периода
   или у оператора нет раздела «Заказы» (входящая линия Fullfilment — решение владельца: карточку показывать,
   только на просмотр). Раньше в этом случае открывалась пустая форма нового заказа либо ничего.
   Читаем из базы: с правом на «Заказы» — кладём в память и открываем как обычно, без права — на просмотр. */
async function cdJyOpen(id,code){
  if(typeof orderModal!=='function'||!id)return;
  if((S.orders||[]).some(x=>x.id===id)){orderModal(id);return;}
  let o=null;
  try{const {data,error}=await sb.from('orders').select('*').eq('id',id).maybeSingle();if(!error&&data)o=data;}catch(e){}
  if(!o){toast('Заказ '+(code||'')+' не удалось открыть — найдите его поиском',6000);return;}
  const bar=typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o);
  if(typeof canOrder==='function'&&canOrder('view',bar)&&typeof histMerge==='function'){histMerge('orders',[o]);orderModal(id);}
  else orderModal(o,true);
}
async function cdAnyGo(r){
  const b=document.getElementById('cdCallBar');if(b)b.remove();
  if(!r)return;
  if(r.kind==='orders'){cdJyOpen(r.id,r.code);return;}
  let o=(S.inbound_orders||[]).find(x=>x.id===r.id)||null;
  if(!o){
    try{const {data,error}=await sb.from('inbound_orders').select(typeof INB_CARD_COLS==='string'?INB_CARD_COLS:'*').eq('id',r.id).maybeSingle();if(!error&&data)o=data;}catch(e){}
  }
  if(!o){toast('Заказ '+(r.code||'')+' не удалось открыть — найдите его поиском',6000);return;}
  if(typeof inbEnsureItems==='function'){try{await inbEnsureItems([o]);}catch(e){}}
  if(typeof inbCardModal==='function')inbCardModal(o);
}
function cdAnyBar(c){
  let b=document.getElementById('cdCallBar');
  if(!b){b=document.createElement('div');b.id='cdCallBar';b.className='cd-callbar';document.body.appendChild(b);}
  const rows=(c.rows||[]).slice(0,4);
  const lbl=r=>(r.kind==='cpa'?'CPA ':'')+(r.code||'')+(r.client?' · '+r.client:'');
  const rc=c.recall;
  const rcN=rc?(+rc.n||1):0;
  const head=rc?`📞 <b>Перезвон</b>: клиент звонил ${rcN} ${rcN%10>=2&&rcN%10<=4&&(rcN%100<10||rcN%100>=20)?'раза':'раз'}${rc.at?', последний в '+esc(rc.at):''}, ему не ответили`:'📞 Звонит клиент';
  const tail=c.rows===null?(rc?' · ищем заказ…':''):!rows.length?' · заказ по номеру не найден':rows.length>1?' · заказов: '+c.rows.length:' · заказ <b>'+esc(rows[0].code||'')+'</b>'+(rows[0].client?' · '+esc(rows[0].client):'');
  b.innerHTML=`<span>${head}${tail}</span>
    ${rows.map((r,i)=>`<button type="button" class="btn sm ${i?'':'primary'}" data-cdany="${i}">${rows.length>1?esc(lbl(r)):'Открыть заказ'}</button>`).join('')}
    <button type="button" class="btn sm ghost" id="cdCallX">✕</button>`;
  b.querySelectorAll('[data-cdany]').forEach(x=>x.onclick=()=>{
    document.querySelectorAll('.overlay').forEach(o=>{const k=o.querySelector('.modal-head .x');if(k)k.click();else o.remove();});
    cdAnyGo(rows[+x.dataset.cdany]);
  });
  b.querySelector('#cdCallX').onclick=()=>b.remove();
}
function cdCallBar(c){
  let b=document.getElementById('cdCallBar');
  if(!b){b=document.createElement('div');b.id='cdCallBar';b.className='cd-callbar';document.body.appendChild(b);}
  const pext=c.row&&c.row.partner_ext_id?String(c.row.partner_ext_id):'';
  b.innerHTML=`<span>📞 Обзвон: клиент на линии · заказ <b>${esc(c.code||'')}</b>${pext?` <span class="cd-pext">· внешний ID партнёра <b>${esc(pext)}</b></span>`:''}</span>
    <button type="button" class="btn sm primary" id="cdCallGo">Открыть заказ</button><button type="button" class="btn sm ghost" id="cdCallX">✕</button>`;
  b.querySelector('#cdCallGo').onclick=()=>{
    // прежнее окно закрываем только по нажатию: в нём мог быть недописанный итог прошлого звонка
    document.querySelectorAll('.overlay').forEach(x=>{const c=x.querySelector('.modal-head .x');if(c)c.click();else x.remove();});
    cdCallOpen(c);
  };
  b.querySelector('#cdCallX').onclick=()=>b.remove();
}

async function cdConfigModal(){
  const [c,o]=await Promise.all([sb.from('cpa_dial_config').select('*').eq('id',1).maybeSingle(),sb.rpc('cpa_dial_operators')]);
  if(c.error){toast('Настройки не загрузились: '+dbErrText(c.error));return;}
  const cf=c.data||{ratio:2,max_lines:8,wrap_sec:20,ring_sec:25,operator_role:'Оператор входящий линии СРА трафик',enabled:false};
  const ops=o.data||[];
  // служба набора на сервере телефонии отмечается в базе раз в десять секунд (cpa_dial_station, db/132)
  const seen=cf.station_seen_at?new Date(cf.station_seen_at).getTime():0;
  const alive=seen&&(nowMs()-seen)<90000;
  const stHtml=!seen?'<span style="color:var(--rust)">Служба набора на станции ещё ни разу не отмечалась — набирать некому.</span>'
    :alive?`<span style="color:#15803d">● Служба набора на связи</span> <span class="cd-mut">${esc(cf.station_note||'')}</span>`
    :`<span style="color:var(--rust)">Служба набора не отвечает с ${esc(fmtDateTime(cf.station_seen_at))} — обзвон стоит.</span>`;
  showModal('Настройки предиктивного набора',`
    <div class="cd-sect" style="margin-top:0">
      <label class="cd-onoff"><input type="checkbox" id="cdc_on" ${cf.enabled?'checked':''}> <b>Обзвон включён</b> — станция набирает номера из очередей включённых сценариев</label>
      <div class="cd-hint" style="margin-top:6px">${stHtml}</div>
      <div class="cd-hint">Звонки идут настоящим клиентам с номера компании. Набор начинается, только когда на линии есть свободный оператор и в очереди есть заказы, в часы обзвона сценария.</div>
    </div>
    <div class="grid2">
      <div class="field"><label>Номеров на одного свободного оператора</label><input id="cdc_ratio" type="number" min="1" max="4" step="0.5" value="${cf.ratio}">
        <span class="hint">Свободный — на линии, не в разговоре и не заполняет итог. 2 — обычное начало; дозваниваются хуже — 2.5–3.</span></div>
      <div class="field"><label>Не больше линий одновременно</label><input id="cdc_max" type="number" min="1" max="40" value="${cf.max_lines}">
        <span class="hint">Линия Beeline — 50 разговоров на всю компанию, каждый звонок обзвона занимает одну.</span></div>
      <div class="field"><label>Секунд на итог после разговора</label><input id="cdc_wrap" type="number" min="0" max="300" value="${cf.wrap_sec}">
        <span class="hint">Оператор ставит статус посылки и дату доставки — в это время ему не звоним.</span></div>
      <div class="field"><label>Ждать ответа клиента, сек</label><input id="cdc_ring" type="number" min="10" max="60" value="${cf.ring_sec}"></div>
      <div class="field full" style="grid-column:1/-1"><label>Роль операторов, которые принимают звонки</label><input id="cdc_role" value="${esc(cf.operator_role||'')}"></div>
    </div>
    <div class="cd-sect"><b>Операторы этой роли</b>
      ${ops.length?`<table class="cd-table"><tbody>${ops.map(x=>`<tr><td>${esc(x.name)}</td><td>${x.extension?'внутр. номер '+esc(x.extension):'<span style="color:var(--rust)">нет в «Настройки» → «Операторы» — звонок принять не сможет</span>'}</td></tr>`).join('')}</tbody></table>`
        :'<div class="cd-mut">Сотрудников с такой ролью нет</div>'}</div>
    <div class="cd-hint">Пример при 4 операторах: заняты двое → свободны двое → набираем 4 номера; ответили двое — оба уходят операторам, остальные вызовы сбрасываются и встают в очередь на повтор.</div>`,
    async()=>{
      const n=(id,d)=>{const v=parseFloat(String(val(id)).replace(',','.'));return isNaN(v)?d:v;};
      const on=!!($('cdc_on')&&$('cdc_on').checked);
      if(on&&!cf.enabled&&!confirm('Включить обзвон?\n\nСтанция начнёт звонить настоящим клиентам из очередей включённых сценариев — как только на линии появится свободный оператор.'))return false;
      const row={id:1,enabled:on,ratio:Math.min(4,Math.max(1,n('cdc_ratio',2))),max_lines:Math.round(Math.min(40,Math.max(1,n('cdc_max',8)))),
        wrap_sec:Math.round(Math.min(300,Math.max(0,n('cdc_wrap',20)))),ring_sec:Math.round(Math.min(60,Math.max(10,n('cdc_ring',25)))),
        operator_role:val('cdc_role').trim()||'Оператор входящий линии СРА трафик',updated_at:new Date().toISOString()};
      const r=await sb.from('cpa_dial_config').upsert(row).select('id');
      if(r.error||!(r.data||[]).length){toast('Не сохранено: '+(r.error?dbErrText(r.error):'нет доступа'));return false;}
      logAction('update','cpa_dial_config',{entity_label:'Настройки предиктивного набора',meta:row});
      toast(on?'Настройки сохранены — обзвон включён':'Настройки сохранены — обзвон выключен');return true;
    },{mid:true});
}

/* ---------- «Итог звонка» в карточке заказа CPA ----------
   Решение владельца: по итогу разговора оператор ставит статус посылки и дату доставки. Блок появляется,
   когда заказ стоит в очереди обзвона (видят оператор обзвона и руководитель), а руководителю и админу —
   всегда. Пишет функция базы cpa_dial_result: статус посылки, дату доставки (она же помечается
   исправленной руками, чтобы KET её не затёр), строки очереди по заказу — «готово». */
async function cdCardAttach(ov,o){
  if(!ov||!o)return;
  let rows=[];
  try{const r=await sb.rpc('cpa_dial_for_order',{p_inbound:o.id});if(!r.error)rows=r.data||[];}catch(e){}
  if(!rows.length&&!cdCan())return;
  const body=ov.querySelector('.modal-body');if(!body||!document.body.contains(ov))return;
  let dd=typeof inbDeliveryDay==='function'?inbDeliveryDay(o):String(o.date_delivery||'').slice(0,10);
  if(dd&&dd<'2000')dd='';   // KET присылает 1970-01-01 вместо пустой даты
  const cur=o.status_kz==null?'':String(o.status_kz);
  const q=rows[0];
  const div=document.createElement('div');div.className='cd-card';
  div.innerHTML=`<div class="cd-card-h">📞 Итог звонка${q?` <span class="cd-mut">· очередь «${esc(q.scenario)}» · ${esc(CD_STATE[q.state]||q.state)}${q.attempts?' · попыток '+q.attempts:''}${q.result?' · '+esc(q.result):''}</span>`:''}</div>
    <div class="cd-card-g">
      <div class="field"><label>Статус посылки</label><select id="cdr_kz"><option value="">— не менять —</option>${(d=>Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}" ${c===cur?'selected':''}>${esc(d[c])}</option>`).join(''))(typeof ketDict==='function'?ketDict('status_kz',cur):KET_STATUS_KZ)}</select></div>
      <div class="field"><label>Дата доставки</label><input type="date" id="cdr_date" value="${esc(dd||'')}"></div>
      <div class="field" style="grid-column:1/-1"><label>Комментарий к звонку</label><input id="cdr_note" placeholder="необязательно"></div>
    </div>
    <button type="button" class="btn primary sm" id="cdr_save">Сохранить итог звонка</button>`;
  body.appendChild(div);
  div.querySelector('#cdr_save').onclick=async e=>{
    const b=e.currentTarget,kz=val('cdr_kz')||null,d=val('cdr_date')||null;
    const dChanged=d&&d!==(dd||'');
    if(!kz&&!dChanged){toast('Выберите статус посылки или дату доставки');return;}
    b.disabled=true;
    const {data,error}=await sb.rpc('cpa_dial_result',{p_inbound:o.id,p_status_kz:kz,p_date:dChanged?d:null,p_note:val('cdr_note').trim()||null});
    b.disabled=false;
    if(error){toast('Итог не сохранён: '+dbErrText(error));return;}
    if(kz)o.status_kz=kz;
    if(dChanged)o.date_delivery=d+' 00:00:00';
    // поле даты в самой карточке — тоже, иначе «Сохранить» карточки вернул бы прежнюю дату
    if(dChanged&&$('ic_ddate'))$('ic_ddate').value=d;
    toast('Итог звонка сохранён'+(data&&data.queue_closed?' · заказ закрыт в очереди':''));
    if(typeof drawInboundOrders==='function'&&S.tab==='ket_orders')drawInboundOrders();
  };
}

/* дата добавления в сценарии: «с — по» и быстрые периоды (день — по серверному «сегодня») */
const CD_ADD_PRESETS=[['today','Сегодня'],['yday','Вчера'],['d7','7 дней'],['d30','30 дней'],['month','Этот месяц'],['any','Любая']];
let cdKeepDays=null;
function cdAddPreset(k){
  const t=localToday(),ago=n=>localDaysAgo(n);let f='',to='';
  if(k==='today'){f=to=t;}else if(k==='yday'){f=to=ago(1);}else if(k==='d7'){f=ago(6);to=t;}
  else if(k==='d30'){f=ago(29);to=t;}else if(k==='month'){f=t.slice(0,8)+'01';to=t;}
  $('cd_af').value=f;$('cd_at').value=to;cdKeepDays=null;if($('cd_oldd'))$('cd_oldd').remove();
  ['cd_af','cd_at'].forEach(id=>$(id).dispatchEvent(new Event('change',{bubbles:true})));
}
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-cdadd]');if(b){e.preventDefault();cdAddPreset(b.dataset.cdadd);}});
document.addEventListener('change',e=>{if(e.target&&(e.target.id==='cd_af'||e.target.id==='cd_at')){cdKeepDays=null;if($('cd_oldd'))$('cd_oldd').remove();}});

/* «Выбрать все» / «Снять все» в блоках сценария обзвона */
document.addEventListener('click',e=>{const b=e.target.closest&&e.target.closest('[data-cdall]');if(!b)return;e.preventDefault();
  const on=b.dataset.v==='1';document.querySelectorAll(`[data-cdname="${b.dataset.cdall}"] input[type=checkbox]`).forEach(i=>{if(i.checked!==on){i.checked=on;i.dispatchEvent(new Event('change',{bubbles:true}));}});});

/* ===== Полоса «Операторы обзвона — кто на линии» (07.12.2026) =====
   Просьба владельца: руководителю сразу видеть, кто из операторов обзвона на линии, кто разговаривает,
   кто на паузе и кто выпал с линии (и когда). Видна тем, кому открыт обзвон (cdCan). Данные — функция
   базы cpa_dial_ops_live(): состояние станции из tel_operators (его пишет служба jyldam-presence раз
   в 10 секунд) и разговоры за сегодня по журналу звонков. Обновляется раз в 20 секунд, пока открыт CPA. */
const CD_LIVE_STALE_MS=150000;
let cdLive={rows:null,at:0,busy:false,timer:null};
function cdLiveState(r){
  if(!r.extension)return {k:'none',t:'не заведён в «Операторы»'};
  const seen=r.seen_at?new Date(r.seen_at).getTime():0;
  const hm=ms=>new Date(ms).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'});
  if(!seen||nowMs()-seen>CD_LIVE_STALE_MS||r.status==='offline'){
    if(!seen)return {k:'off',t:'на линию не выходил'};
    const d=new Date(seen),today=localDay(d.toISOString())===localToday();
    return {k:'off',t:'не на линии · был '+(today?'в ':'')+(today?hm(seen):d.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit'})+' '+hm(seen))};
  }
  const pu=(r.paused_until&&r.grp!=='inbound')?new Date(r.paused_until).getTime():0;
  if(r.status==='talking')return {k:'talk',t:'разговаривает'};
  if(pu>nowMs())return {k:'pause',t:'пауза до '+hm(pu)};
  return {k:'on',t:'на линии, ждёт звонка'};
}
function cdLiveGroup(title,rows,empty,money){
  if(!rows.length)return `<div class="cd-lvhead"><b>${title}</b><span class="cd-sub">${empty}</span></div>`;
  const st=rows.map(cdLiveState),on=st.filter(s=>s.k==='on'||s.k==='talk').length;
  const m0=n=>(n||0).toLocaleString('ru-RU');
  const chips=rows.map((r,i)=>{
    const s=st[i],min=Math.round((r.talk_today||0)/60);
    let extra='';
    if(money){
      const ord=r.orders_today||0,sum=r.sum_today||0,avg=ord?Math.round(sum/ord):0;
      extra=`<small>заказов ${ord} · сумма ${m0(sum)} ₸${ord?' · чек '+m0(avg)+' ₸':''}</small>`;
    }
    return `<div class="cd-lv ${s.k}" title="${esc(r.name)}${r.extension?' · внутр. '+esc(r.extension):''}">
      <span class="cd-lvdot"></span><div><b>${esc(r.name)}</b><span>${esc(s.t)}</span>
      <small>сегодня: разговоров ${r.calls_today||0} · ${min} мин</small>${extra}</div></div>`;
  }).join('');
  let tot='';
  if(money){
    const to=rows.reduce((a,r)=>a+(r.orders_today||0),0),ts=rows.reduce((a,r)=>a+(r.sum_today||0),0);
    if(to)tot=` · заказов ${to} · ${m0(ts)} ₸`;
  }
  return `<div class="cd-lvhead"><b>${title}</b><span class="cd-lvcnt ${on<rows.length?'bad':''}">принимают звонки ${on} из ${rows.length}${tot}</span></div><div class="cd-lvlist">${chips}</div>`;
}
/* Две группы: операторы обзвона (роль из «Настроек набора») и операторы входящей линии
   (роль «Оператор входящ…», tel_inbound_role_ok). Поле grp приходит из cpa_dial_ops_live. */
function cdLiveInner(){
  const rows=cdLive.rows;
  if(!rows)return '<span class="cd-sub">Загружаем операторов…</span>';
  const dial=rows.filter(r=>(r.grp||'dial')==='dial'),inb=rows.filter(r=>r.grp==='inbound');
  return cdLiveGroup('Операторы обзвона',dial,'в роли операторов обзвона нет сотрудников (⚙ Настройки набора)',true)
    +'<div class="cd-lvgap"></div>'
    +cdLiveGroup('Входящая линия',inb,'в роли «Оператор входящей линии» нет сотрудников')
    +'<div class="cd-sub" style="margin-top:6px">обновляется каждые 20 с</div>';
}
function cdLiveBarHtml(){
  if(!cdCan())return '';
  if(!cdLive.busy&&Date.now()-cdLive.at>15000)cdLiveLoad();
  cdLiveTick();
  return `<div class="cd-live" id="cdLive">${cdLiveInner()}</div>`;
}
async function cdLiveLoad(){
  cdLive.busy=true;
  try{const r=await sb.rpc('cpa_dial_ops_live');if(!r.error)cdLive.rows=r.data||[];}catch(e){}
  cdLive.busy=false;cdLive.at=Date.now();
  const b=$('cdLive');if(b)b.innerHTML=cdLiveInner();
}
function cdLiveTick(){
  if(cdLive.timer)return;
  cdLive.timer=setInterval(()=>{
    if(S.tab!=='ket_orders'||!$('cdLive')){clearInterval(cdLive.timer);cdLive.timer=null;return;}
    if(document.hidden||cdLive.busy)return;
    if(Date.now()-cdLive.at>=20000)cdLiveLoad();
  },5000);
}

/* ЗАКАЗ ОБЗВОНА — ОПЕРАТОРУ, КОТОРЫЙ ЕГО ОТКРЫЛ (09.12.2026): у оператора логистики пустое поле
   «Оператор логистики» сразу заполняется его ФИО. Запись — с условием «поле всё ещё пусто», чтобы не
   перебить того, кто успел раньше; правило базы inb_logist_own пускает только своё имя. Чужой
   заказ не трогаем — в карточке видно, за кем он. */
async function cdTakeForMe(o){
  try{
    if(!o||!o.id||!(typeof inbIsLogist==='function'&&inbIsLogist()))return;
    const me=String((S.me&&(S.me.full_name||S.me.email))||'').trim();if(!me)return;
    const cur=String(o.logistics_operator||'').trim();
    // 09.12.2026: заказ снова в «Обработке» (status_kz 0) свободен — его забирает тот, кому он попал
    const reopen=String(o.status_kz==null?'':o.status_kz)==='0';
    if(cur&&(!reopen||cur.toLowerCase()===me.toLowerCase()))return;
    const {data,error}=await sb.from('inbound_orders').update({logistics_operator:me}).eq('id',o.id)
      .or('logistics_operator.is.null,logistics_operator.eq."",status_kz.eq.0').select('id,logistics_operator');
    if(error){console.warn('обзвон: заказ не закреплён',error);return;}
    if(data&&data[0]){
      o.logistics_operator=data[0].logistics_operator;
      const m=(S.inbound_orders||[]).find(x=>x.id===o.id);if(m)m.logistics_operator=o.logistics_operator;
    }
  }catch(e){console.warn('обзвон: заказ не закреплён',e);}
}
