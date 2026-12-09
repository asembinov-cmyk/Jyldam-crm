/* ============================================================
   БУДИЛЬНИК ПО ЗАКАЗУ — ОФИС (09.12.2026)
   ============================================================
   Просьба владельца: «заказу нужно перезвонить, а курьер по человеческому фактору не прозвонил; или клиент ждёт в
   определённое время, а курьер не успевает — будильник: либо курьер, либо админ перезванивает и говорит, что время
   чуть-чуть переносится».

   Время будильника — время к статусу курьера «ОЖИДАЕТ» / «ПЕРЕЗВОНИТЬ» (orders.courier_time, inbound_orders.courier_time).
   Ставит курьер в кабинете (теперь обязательно) или офис здесь — окно courierTimeModal (функция базы courier_time_set).
   В назначенное время будильник звенит у курьера (js/41 и push), а через 10 минут без изменений — здесь:
   плавающая кнопка «⏰ N» у администратора, администратора логистики, руководителя отдела и городского администратора
   (свои города). Список отдаёт база — courier_alarms_late(), отметку «перезвонили» — courier_alarm_resolve().
   Будильник уходит сам, когда статус курьера или время сменили. */
const ALARM_POLL_MS=60000;
let alarmList=[],alarmT=null,alarmOpen=false,alarmSeen=new Set(),alarmBusy=false;

function courierTimeCan(src){
  if(typeof isCourierBase==='function'&&isCourierBase())return false;
  if(typeof isAdmin==='function'&&isAdmin())return true;
  return src==='cpa'?(typeof can==='function'&&can('ket_orders','edit')):(typeof can==='function'&&can('orders','edit'));
}
function courierAlarmLate(row){
  const m=/^(\d\d):(\d\d)$/.exec(String((row&&row.courier_time)||''));if(!m||!row.courier_status_at)return false;
  const ws=typeof inbWorkDayStartMs==='function'?inbWorkDayStartMs():0;
  if(new Date(row.courier_status_at).getTime()<ws)return false;
  const now=new Date(typeof nowMs==='function'?nowMs():Date.now());
  return now.getHours()*60+now.getMinutes()>(+m[1])*60+(+m[2]);
}
// окно «Время будильника»: быстрые кнопки от текущего часа и своё время
function courierTimeModal(src,rowOrId,cur,onDone,code){
  const row=typeof rowOrId==='object'?rowOrId:null,id=row?row.id:rowOrId;
  cur=cur||(row&&row.courier_time)||'';
  const p=n=>String(n).padStart(2,'0');
  const now=new Date(typeof nowMs==='function'?nowMs():Date.now());
  const at=min=>{const d=new Date(now.getTime()+min*60000);d.setMinutes(Math.ceil(d.getMinutes()/5)*5,0,0);return p(d.getHours())+':'+p(d.getMinutes());};
  const quick=[[15,'через 15 мин'],[30,'через 30 мин'],[60,'через час'],[120,'через 2 часа']].map(([m,l])=>[at(m),l]);
  const ov=showModal('Время будильника'+((code||(row&&(row.code||row.external_id)))?' · заказ '+(code||row.code||row.external_id):''),`
    <div class="hint" style="margin-bottom:10px">Когда звонить клиенту или когда он ждёт курьера. В это время будильник зазвонит у курьера, а если через 10 минут ничего не изменится — у администратора.</div>
    <div class="ctm-q">${quick.map(([t,l])=>`<button type="button" class="btn ghost" data-ctmq="${t}"><b>${t}</b><span>${l}</span></button>`).join('')}</div>
    <div class="field" style="margin-top:10px"><label>Своё время</label><input type="time" id="ctm_v" step="300" value="${esc(cur||quick[2][0])}"></div>`,
    async()=>{
      const v=String($('ctm_v').value||'').slice(0,5);
      if(!/^\d\d:\d\d$/.test(v)){toast('Выберите время');return false;}
      let r;try{r=await sb.rpc('courier_time_set',{p_src:src,p_id:id,p_time:v});}catch(e){r={error:e};}
      const d=r&&r.data;
      if(!r||r.error||!d||!d.ok){
        const er=d&&d.error;
        toast(er==='no_time_status'?'У заказа сейчас статус курьера без времени — сначала поставьте «ОЖИДАЕТ» или «ПЕРЕЗВОНИТЬ»':er==='forbidden'?'Нет прав менять этот заказ':'Время не сохранено'+(r&&r.error?': '+dbErrText(r.error):''));
        return false;}
      const mem=(src==='cpa'?S.inbound_orders:S.orders)||[],o=row||mem.find(x=>x.id===id);
      if(o)o.courier_time=v;
      if(row){const m=mem.find(x=>x.id===id);if(m&&m!==row)m.courier_time=v;}
      logAction('update',src==='cpa'?'inbound_orders':'orders',{entity_id:id,entity_label:'Заказ '+(code||(o&&(o.code||o.external_id))||'')+': будильник на '+v});
      toast('Будильник на '+v);
      if(onDone)try{onDone(v);}catch(e){}
      alarmLoad(true);
      return true;
    });
  ov.querySelectorAll('[data-ctmq]').forEach(b=>b.onclick=()=>{$('ctm_v').value=b.dataset.ctmq;});
  return ov;
}
document.addEventListener('click',e=>{
  const btn=e.target.closest&&e.target.closest('[data-ctimeset]');
  if(!btn)return;
  e.stopPropagation();e.preventDefault();
  const pp=String(btn.dataset.ctimeset||'').split(':'),src=pp[0],id=pp.slice(1).join(':');
  if(!id)return;
  const td=btn.closest('td');
  courierTimeModal(src,id,btn.dataset.ctime,()=>{
    const mem=(src==='cpa'?S.inbound_orders:S.orders)||[],o=mem.find(x=>x.id===id);
    if(o&&td&&document.body.contains(td)&&typeof extraStatusSubRefresh==='function')extraStatusSubRefresh(td,o);
    else if(S.tab==='orders_all'&&typeof oaReload==='function')oaReload();
  },btn.dataset.code);
},true);

/* ---------- плавающая кнопка с просроченными будильниками ---------- */
const ALARM_OFFICE_ON=false;
function alarmCanSee(){
  if(!ALARM_OFFICE_ON)return false;   // 09.12.2026: будильник только курьеру (слово владельца)
  if(typeof isCourierBase==='function'&&isCourierBase())return false;
  if(typeof isAdmin==='function'&&isAdmin())return true;
  if(typeof courierStatusUnlocker==='function'&&courierStatusUnlocker())return true;      // администратор логистики
  if(typeof gcabCityAdmin==='function'&&gcabCityAdmin())return true;                     // городской администратор
  if(typeof cdCan==='function'&&cdCan())return true;                                     // руководитель отдела
  return false;
}
function alarmKey(a){return a.src+':'+a.id+':'+a.ctime;}
async function alarmLoad(force){
  if(!alarmCanSee()||alarmBusy)return;
  if(!force&&document.hidden)return;
  alarmBusy=true;
  try{
    const {data,error}=await sb.rpc('courier_alarms_late');
    if(!error){
      const list=Array.isArray(data)?data:[];
      const fresh=list.filter(a=>!alarmSeen.has(alarmKey(a)));
      alarmList=list;
      if(fresh.length)alarmChime();
      fresh.forEach(a=>alarmSeen.add(alarmKey(a)));
      alarmPaint();
    }
  }catch(e){}
  alarmBusy=false;
}
function alarmChime(){
  try{const Ctx=window.AudioContext||window.webkitAudioContext;if(!Ctx)return;const ctx=new Ctx();
    [0,0.22,0.44].forEach((d,i)=>{const o=ctx.createOscillator(),g=ctx.createGain();o.frequency.value=[660,880,990][i];o.connect(g);g.connect(ctx.destination);
      g.gain.setValueAtTime(0.0001,ctx.currentTime+d);g.gain.exponentialRampToValueAtTime(0.3,ctx.currentTime+d+0.02);g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+d+0.2);
      o.start(ctx.currentTime+d);o.stop(ctx.currentTime+d+0.22);});
    setTimeout(()=>{try{ctx.close();}catch(e){}},1200);}catch(e){}
}
function alarmLateMin(a){const t=new Date(a.due_at).getTime();return Math.max(0,Math.round(((typeof nowMs==='function'?nowMs():Date.now())-t)/60000));}
function alarmPaint(){
  let el=document.getElementById('alarmFab');
  if(!alarmList.length){if(el)el.remove();alarmOpen=false;return;}
  if(!el){el=document.createElement('div');el.id='alarmFab';el.className='alarm-fab';document.body.appendChild(el);}
  const n=alarmList.length;
  el.innerHTML=`<button type="button" class="alarm-btn" data-alarmtog title="Будильники: курьер не отработал время">⏰ <b>${n}</b></button>
    ${alarmOpen?`<div class="alarm-pan" role="dialog" aria-label="Будильники">
      <div class="alarm-h"><b>Будильники · ${n}</b><span>курьер не отработал время больше 10 минут</span><button type="button" class="alarm-x" data-alarmtog aria-label="Закрыть">×</button></div>
      <div class="alarm-list">${alarmList.map(a=>`<div class="alarm-it">
        <div class="alarm-t"><b>⏰ ${esc(a.ctime)}</b> · ${esc(a.status||'')} <span class="alarm-late">просрочено ${alarmLateMin(a)} мин</span></div>
        <div class="alarm-s">Заказ #${esc(a.code||'')}${a.client?' · '+esc(a.client):''}${a.city?' · '+esc(a.city):''}</div>
        <div class="alarm-s">Курьер: ${esc(a.courier||('№ '+a.courier_no))}${a.logist_admin?' · админ: '+esc(a.logist_admin):''}</div>
        <div class="alarm-b"><button type="button" class="btn" data-alopen="${esc(alarmKey(a))}">Открыть заказ</button>
          <button type="button" class="btn ghost" data-almove="${esc(alarmKey(a))}">Перенести время</button>
          <button type="button" class="btn ghost" data-aldone="${esc(alarmKey(a))}">✓ Перезвонили</button></div>
      </div>`).join('')}</div></div>`:''}`;
  el.querySelectorAll('[data-alarmtog]').forEach(b=>b.onclick=()=>{alarmOpen=!alarmOpen;alarmPaint();});
  const byKey=k=>alarmList.find(a=>alarmKey(a)===k);
  el.querySelectorAll('[data-alopen]').forEach(b=>b.onclick=()=>alarmOpenOrder(byKey(b.dataset.alopen)));
  el.querySelectorAll('[data-almove]').forEach(b=>b.onclick=()=>{const a=byKey(b.dataset.almove);if(!a)return;
    if(!courierTimeCan(a.src)){toast('Нет прав менять этот заказ');return;}
    courierTimeModal(a.src,a.id,a.ctime,()=>alarmLoad(true),a.code);});
  el.querySelectorAll('[data-aldone]').forEach(b=>b.onclick=async()=>{const a=byKey(b.dataset.aldone);if(!a)return;
    b.disabled=true;
    const {error}=await sb.rpc('courier_alarm_resolve',{p_src:a.src,p_id:a.id,p_ctime:a.ctime});
    if(error){b.disabled=false;toast('Не сохранилось: '+dbErrText(error));return;}
    alarmList=alarmList.filter(x=>x!==a);alarmPaint();toast('Отмечено: перезвонили');});
}
async function alarmOpenOrder(a){
  if(!a)return;
  if(a.src==='orders'){if(typeof orderModal==='function')orderModal(a.id);return;}
  try{
    const {data,error}=await sb.from('inbound_orders').select('*').eq('id',a.id).maybeSingle();
    if(error||!data){toast('Заказ не найден');return;}
    if(typeof inbCardModal==='function')inbCardModal(data);
  }catch(e){toast('Не удалось открыть заказ');}
}
function alarmBoot(){
  if(alarmT)return;
  if(!alarmCanSee())return;
  alarmT=setInterval(()=>alarmLoad(false),ALARM_POLL_MS);
  setTimeout(()=>alarmLoad(true),5000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)alarmLoad(true);});
}
