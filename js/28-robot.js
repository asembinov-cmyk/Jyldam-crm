/* ================= РОБОТ-ОБЗВОН: СЦЕНАРИИ, ОЧЕРЕДЬ, ИТОГИ =================
   Просьба владельца 23.11.2026: «робот, который будет автоматом звонить сам по заказам,
   которым мы дадим соответствующий статус или закинем их в список», а «что будет говорить
   робот — в настройки».

   ЗДЕСЬ ТОЛЬКО НАСТРОЙКА И ПРОСМОТР. Звонит служба на сервере телефонии (ats/robot): берёт
   звонки из tel_robot_jobs, озвучивает текст сценария бесплатным синтезатором, набирает,
   ждёт кнопку и пишет итог. Браузер в этом не участвует — робот работает и тогда, когда CRM
   никто не открывал.

   КАК ЗАКАЗ ПОПАДАЕТ К РОБОТУ — двумя путями:
     · сам, когда получил статус, выбранный в сценарии («автозапуск»), — это делает база;
     · руками: отметили заказы в гриде → «⚙ Действие» → «🤖 Робот-обзвон».

   ПОДСТАНОВКИ {дата} {сумма} {номер}. Числа и даты робот произносит СЛОВАМИ («одна тысяча
   пятьсот», «двадцать четвёртого ноября»). Если в заказе нет того, что стоит в тексте, робот
   не звонит вовсе и пишет причину: фраза с дырой хуже молчания.

   «ПОСЛУШАТЬ» озвучивает текст тем же кодом, что и настоящий звонок (мост → speech.js),
   подставив пример: сумму 1500 и завтрашнюю дату.

   БЕЗ ЛИНИИ ОПЕРАТОРА СВЯЗИ робот наружу не звонит — экран это прямо говорит. */

const ROBOT_LANG={ru:'только русский',kz:'только казахский','ru+kz':'русский, потом казахский','kz+ru':'казахский, потом русский'};
const ROBOT_RESULT={key:'нажал кнопку',nokey:'взял трубку, ничего не нажал',noanswer:'не берёт трубку',busy:'занято',
  error:'сбой',skip:'не звонили'};
const ROBOT_STATUS={pending:'ждёт',calling:'звоним',done:'ответил',failed:'не получилось',cancelled:'отменён'};
const ROBOT_BRIDGE='https://ats.jyldam-crm.kz';
/* Fullfilment (11.12.2026): сценарий с src='cpa' звонит по заказам «CPA трафика». Отбор для
   автозапуска — auto_filter: тип доставки, статусы отправки и посылки KET; кнопка может поставить
   статус посылки, дату доставки «завтра» и «Оператор Робот Логист». Правило — tel_robot_cpa_apply. */
const ROBOT_SRC={orders:'Jyldam (Заказы)',cpa:'Fullfilment'};
const ROBOT_SEND={'0':'Отправлен','6':'На отправку'};
const ROBOT_KZ={'17':'Свежий','0':'Обработка','2':'На доставку','1':'Отложенная доставка','7':'Хранение','11':'Груз в дороге','5':'Заберёт'};
let robotWa=null;
let robotCfg=null,robotScripts=null,robotJobs=null,robotCounts=null,robotErr='';

const robotCanEdit=()=>isAdmin()||can('telephony','edit');
const robotCanQueue=()=>isStaff()&&(isAdmin()||can('telephony','create')||can('telephony','edit'));
function robotPhone10(v){
  const d=String(v||'').replace(/\D/g,'');
  if(d.length===10)return d;
  if(d.length===11&&(d[0]==='7'||d[0]==='8'))return d.slice(1);
  return '';                                   // длиннее — номер с добавочным, не набираем
}
// Было S.order_statuses — такого массива нет (статусы лежат в S.orderStatuses), и списки
// статусов в настройках робота стояли пустыми. Робот звонит по заказам доставки, поэтому
// набора «СРА к/с» здесь нет; одноимённые статусы подписаны набором.
const robotStatusList=()=>(S.orderStatuses||[]).filter(s=>statusKind(s)!=='cpa');
const robotStatusLabel=s=>(s.name||'')+(statusKind(s)?' · '+statusKindLabel(statusKind(s)):'');
const robotStatusName=id=>{const s=(S.orderStatuses||[]).find(x=>x.id===id);return s?robotStatusLabel(s):'';};
function robotStatusOpts(sel,emptyLabel){
  return `<option value="">${esc(emptyLabel)}</option>`+orderStatusesSorted(robotStatusList())
    .sort((a,b)=>statusKind(a).localeCompare(statusKind(b)))
    .map(s=>`<option value="${s.id}" ${s.id===sel?'selected':''}>${esc(robotStatusLabel(s))}</option>`).join('');
}

async function robotLoad(){
  robotErr='';
  const c=await sb.from('tel_robot_config').select('*').eq('id',1).maybeSingle();
  if(c.error){robotErr=(typeof dbErrText==='function')?dbErrText(c.error):String(c.error.message||c.error);robotCfg=null;return;}
  robotCfg=c.data;
  const s=await sb.from('tel_robot_scripts').select('*').order('created_at',{ascending:true});
  robotScripts=s.error?[]:(s.data||[]);
  const j=await sb.from('tel_robot_jobs').select('id,script_id,src,order_code,phone10,status,result,digit,attempts,last_error,created_at,finished_at,next_try_at,created_by_name')
    .order('created_at',{ascending:false}).limit(100);
  robotJobs=j.error?[]:(j.data||[]);
  const w=await sb.from('wa_auto_config').select('*').eq('id',1).maybeSingle();
  robotWa=w.error?null:(w.data||null);
  // счётчики — запросами head:true, ни одной строки данных
  const day=new Date(localToday()+'T00:00:00').toISOString();
  const cnt=async f=>{const q=f(sb.from('tel_robot_jobs').select('id',{count:'exact',head:true}));const r=await q;return r.error?null:(r.count||0);};
  const [pending,calling,answered,failed]=await Promise.all([
    cnt(q=>q.eq('status','pending')),cnt(q=>q.eq('status','calling')),
    cnt(q=>q.eq('status','done').gte('finished_at',day)),cnt(q=>q.eq('status','failed').gte('finished_at',day))]);
  robotCounts={pending,calling,answered,failed};
}

async function renderRobotSettings(){
  const box=$('dirContent');if(!box)return;
  if(!(isAdmin()||canMod('telephony'))){
    box.innerHTML='<div class="panel"><div class="empty">Раздел доступен тем, кому выдано право «Звонки».</div></div>';return;
  }
  box.innerHTML='<div class="panel"><div class="empty">Загружаем…</div></div>';
  await robotLoad();
  if(S.dir!=='robot'||!$('dirContent'))return;
  robotDraw();
}

function robotWorkerLine(){
  const c=robotCfg||{};
  if(!c.worker_seen_at)return '<span style="color:var(--rust)">служба на сервере ещё ни разу не выходила на связь</span>';
  const ago=Math.round((nowMs()-new Date(c.worker_seen_at).getTime())/1000);
  const note=String(c.worker_note||'');
  if(ago>90)return `<span style="color:var(--rust)">служба на сервере молчит ${ago>3600?Math.round(ago/3600)+' ч':Math.round(ago/60)+' мин'} — робот не звонит</span>`;
  return `служба на сервере на связи${note?' · '+esc(note.replace(/^v[\d.\-]+ · /,'')):''}`;
}

function robotDraw(){
  const box=$('dirContent');if(!box)return;
  if(!robotCfg){
    box.innerHTML=`<div class="panel"><div class="empty">Не удалось открыть настройки робота: ${esc(robotErr||'таблицы не найдены')}</div></div>`;return;
  }
  const c=robotCfg,edit=robotCanEdit();
  const noLine=/линии нет/.test(String(c.worker_note||''));
  const scriptName=id=>{const s=(robotScripts||[]).find(x=>x.id===id);return s?s.name:'—';};
  const scripts=(robotScripts||[]).map(s=>`<tr data-rsid="${s.id}" style="cursor:pointer" class="${s.active?'':'pay-off'}">
      <td data-label="Сценарий"><strong>${esc(s.name)}</strong><div class="hint" style="margin:2px 0 0">${esc(ROBOT_SRC[s.src||'orders']||'')}</div></td>
      <td data-label="Язык">${esc(ROBOT_LANG[s.lang]||s.lang)}${(s.audio&&(s.audio.ru||s.audio.kz))?'<div class="hint" style="margin:2px 0 0">🎙 своя запись</div>':''}</td>
      <td data-label="Кнопки">${(Array.isArray(s.keys)?s.keys:[]).map(k=>`<b>${esc(k.digit)}</b> — ${esc(k.label||'')}`).join('<br>')||'без кнопок — только сообщает'}</td>
      <td data-label="Автозапуск">${(s.src==='cpa'||(s.auto_filter&&Object.keys(s.auto_filter).length))?robotCpaFilterText(s.auto_filter,s.src):s.trigger_status_id?('по статусу «'+esc(robotStatusName(s.trigger_status_id)||'статус удалён')+'»'):'только вручную'}</td>
      <td data-label="Часы">${s.hour_from}:00–${s.hour_to}:${String(s.minute_to||0).padStart(2,'0')}</td>
      <td data-label="Состояние">${s.active?'включён':'<span class="hint" style="margin:0">выключен</span>'}</td>
    </tr>`).join('');
  const jobs=(robotJobs||[]).map(j=>{
    const res=j.status==='done'?(j.result==='heard'?'выслушал сообщение':`нажал <b>${esc(j.digit||'')}</b>`)
      :j.status==='failed'?esc(ROBOT_RESULT[j.result]||j.result||'не получилось')+(j.last_error&&j.result==='skip'?': '+esc(j.last_error):'')
      :j.status==='pending'&&j.result?`повтор после «${esc(ROBOT_RESULT[j.result]||j.result)}»`:esc(ROBOT_STATUS[j.status]||j.status);
    return `<tr><td data-label="Когда">${esc(fmtDateTime(j.finished_at||j.created_at))}</td>
      <td data-label="Заказ">${esc(j.order_code||'—')}${j.src==='cpa'?' <span class="hint" style="margin:0">Fullfilment</span>':''}</td>
      <td data-label="Сценарий">${esc(scriptName(j.script_id))}</td>
      <td data-label="Итог">${res}</td>
      <td data-label="Попыток">${j.attempts}</td>
      <td data-label="Откуда">${esc(j.created_by_name||'')}</td></tr>`;}).join('');
  const n=robotCounts||{};
  const num=v=>v==null?'—':v;
  box.innerHTML=`
    <div class="panel" style="margin-bottom:14px">
      <div class="panel-head" style="flex-wrap:wrap"><h3 style="margin:0;flex:1">Робот-обзвон</h3>
        ${edit?`<button class="btn ${c.enabled?'ghost':'primary'} sm" id="robToggle">${c.enabled?'⏸ Остановить робота':'▶ Включить робота'}</button>`:''}</div>
      <div style="padding:14px 20px">
        <div style="font-size:15px;margin-bottom:6px">${c.enabled?'<b style="color:var(--moss)">Робот включён</b> — звонит по очереди в часы, заданные в сценарии.':'<b>Робот выключен</b> — в очередь заказы встают, но звонков нет.'}</div>
        <div class="hint" style="margin:0 0 8px">${robotWorkerLine()}</div>
        ${noLine?'<div style="padding:10px 12px;border-radius:10px;background:#fdf1ee;color:var(--rust);font-size:14px;margin-bottom:8px"><b>Линия оператора связи не подключена.</b> Сценарии можно писать и слушать, но наружу робот звонить не будет, пока не подключим линию.</div>':''}
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <label style="font-size:14px">Одновременных звонков:</label>
          <input id="robPar" inputmode="numeric" value="${esc(String(c.max_parallel||5))}" style="width:70px" ${edit?'':'disabled'}>
          ${edit?'<button class="btn ghost sm" id="robParSave">Сохранить</button>':''}
          <span class="hint" style="margin:0">каждый звонок робота занимает один канал линии</span>
        </div>
      </div>
    </div>
    <div class="panel" style="margin-bottom:14px">
      <div class="panel-head" style="flex-wrap:wrap"><h3 style="margin:0;flex:1">WhatsApp: «посылка поступила в отделение» — Fullfilment</h3>
        ${robotWa&&isAdmin()?`<button class="btn ${robotWa.cpa_post_arrived?'ghost':'primary'} sm" id="robWaToggle">${robotWa.cpa_post_arrived?'⏸ Выключить':'▶ Включить'}</button>`:''}</div>
      <div style="padding:12px 20px;font-size:14px">${robotWa?(robotWa.cpa_post_arrived?'<b style="color:var(--moss)">Включено</b> — ':'<b>Выключено</b> — когда включите, ')
        +'почтовому заказу Fullfilment, который стал «Хранение», уходит WhatsApp тем же шаблоном, что кнопка «📦 Прибыл заказ» (Настройки → Рассылка WhatsApp), со ссылкой на отслеживание. Один раз на заказ; без трека и без номера — не уходит.'
        :'<span class="hint" style="margin:0">настройка не найдена</span>'}</div>
    </div>
    <div class="panel" style="margin-bottom:14px">
      <div class="panel-head" style="flex-wrap:wrap"><h3 style="margin:0;flex:1">WhatsApp: «посылка передана на курьерскую доставку» — Jyldam</h3>
        ${robotWa&&('courier_notify' in robotWa)&&isAdmin()?`<button class="btn ${robotWa.courier_notify?'ghost':'primary'} sm" id="robWaCurToggle">${robotWa.courier_notify?'⏸ Выключить':'▶ Включить'}</button>`:''}</div>
      <div style="padding:12px 20px;font-size:14px">${robotWa&&('courier_notify' in robotWa)?(robotWa.courier_notify?'<b style="color:var(--moss)">Включено</b> — ':'<b>Выключено</b> — когда включите, ')
        +'курьерскому заказу Jyldam (не Барахолка), который склад отсортировал, уходит WhatsApp тем же шаблоном, что кнопка «🚚 Курьерское оповещение» в «Действии» (Настройки → Рассылка WhatsApp). Один раз на заказ, с 9:00 до 21:00; закрытым заказам и заказам без номера не уходит. Ручная рассылка тем же шаблоном заказ не задвоит.'
        :'<span class="hint" style="margin:0">настройка не найдена</span>'}</div>
    </div>
    <div class="panel" style="margin-bottom:14px">
      <div class="panel-head"><h3 style="margin:0;flex:1">Сценарии — что говорит робот</h3>
        ${edit?'<button class="btn primary sm" id="robAdd">＋ Сценарий</button>':''}</div>
      <div class="table-scroll"><table class="resp-table">
        <thead><tr><th>Сценарий</th><th>Язык</th><th>Кнопки</th><th>Автозапуск</th><th>Часы</th><th>Состояние</th></tr></thead>
        <tbody>${scripts||'<tr><td colspan="6"><div class="empty">Сценариев нет.</div></td></tr>'}</tbody></table></div>
    </div>
    <div class="panel">
      <div class="panel-head" style="flex-wrap:wrap"><h3 style="margin:0;flex:1">Очередь и итоги</h3>
        <button class="btn ghost sm" id="robReload">🔄 Обновить</button>
        ${edit&&n.pending?`<button class="btn ghost sm" id="robCancel" style="color:var(--rust)">Отменить ожидающие (${n.pending})</button>`:''}</div>
      <div style="padding:12px 20px;display:flex;gap:18px;flex-wrap:wrap;font-size:14px">
        <span>ждут звонка: <b>${num(n.pending)}</b></span><span>звоним сейчас: <b>${num(n.calling)}</b></span>
        <span>ответили сегодня: <b>${num(n.answered)}</b></span><span>не получилось сегодня: <b>${num(n.failed)}</b></span></div>
      <div class="table-scroll"><table class="resp-table">
        <thead><tr><th>Когда</th><th>Заказ</th><th>Сценарий</th><th>Итог</th><th>Попыток</th><th>Откуда</th></tr></thead>
        <tbody>${jobs||'<tr><td colspan="6"><div class="empty">Звонков ещё не было. Отметьте заказы в гриде и выберите «⚙ Действие → 🤖 Робот-обзвон» или задайте автозапуск по статусу в сценарии.</div></td></tr>'}</tbody></table></div>
      <p class="hint" style="margin:10px 20px 14px">Показаны последние 100 звонков. Итог по каждому заказу также пишется в «Историю изменений».</p>
    </div>`;
  const re=async()=>{await robotLoad();robotDraw();};
  if($('robReload'))$('robReload').onclick=re;
  if($('robAdd'))$('robAdd').onclick=()=>robotScriptModal(null);
  box.querySelectorAll('[data-rsid]').forEach(tr=>tr.onclick=()=>robotScriptModal(tr.dataset.rsid));
  if($('robToggle'))$('robToggle').onclick=async()=>{
    const on=!c.enabled;
    if(on&&!confirm('Включить робота?\n\nОн начнёт звонить клиентам из очереди — в часы, заданные в сценариях. Звонки идут с номера компании.'))return;
    const {error}=await sb.from('tel_robot_config').update({enabled:on,updated_at:new Date(nowMs()).toISOString()}).eq('id',1);
    if(error){toast('Не сохранилось: '+error.message,6000);return;}
    logAction('update','tel_robot_config',{entity_label:on?'робот-обзвон включён':'робот-обзвон остановлен'});
    toast(on?'Робот включён':'Робот остановлен');re();
  };
  if($('robWaToggle'))$('robWaToggle').onclick=async()=>{
    const on=!robotWa.cpa_post_arrived;
    if(on&&!confirm('Включить WhatsApp «посылка поступила в отделение» для почтовых заказов Fullfilment?\n\nСообщения платные и уходят клиентам сами, когда заказ становится «Хранение».'))return;
    const {error}=await sb.from('wa_auto_config').update({cpa_post_arrived:on,updated_at:new Date(nowMs()).toISOString()}).eq('id',1);
    if(error){toast('Не сохранилось: '+error.message,6000);return;}
    logAction('update','wa_auto_config',{entity_label:on?'WhatsApp «в отделении» для Fullfilment включён':'WhatsApp «в отделении» для Fullfilment выключен'});
    toast(on?'Включено':'Выключено');re();
  };
  if($('robWaCurToggle'))$('robWaCurToggle').onclick=async()=>{
    const on=!robotWa.courier_notify;
    if(on&&!confirm('Включить WhatsApp «посылка передана на курьерскую доставку» для курьерских заказов Jyldam?\n\nСообщения платные и уходят клиентам автоматически, когда склад отсортировал заказ.'))return;
    const {error}=await sb.from('wa_auto_config').update({courier_notify:on,updated_at:new Date(nowMs()).toISOString()}).eq('id',1);
    if(error){toast('Не сохранилось: '+error.message,6000);return;}
    logAction('update','wa_auto_config',{entity_label:on?'WhatsApp «курьерская доставка» для Jyldam включён':'WhatsApp «курьерская доставка» для Jyldam выключен'});
    toast(on?'Включено':'Выключено');re();
  };
  if($('robParSave'))$('robParSave').onclick=async()=>{
    const v=parseInt(val('robPar'),10);
    if(!(v>=1&&v<=30)){toast('От 1 до 30');return;}
    const {error}=await sb.from('tel_robot_config').update({max_parallel:v,updated_at:new Date(nowMs()).toISOString()}).eq('id',1);
    toast(error?('Не сохранилось: '+error.message):'Сохранено');if(!error)re();
  };
  if($('robCancel'))$('robCancel').onclick=async()=>{
    if(!confirm(`Отменить ${n.pending} ожидающих звонков? Робот по ним звонить не будет.`))return;
    const {error}=await sb.from('tel_robot_jobs').update({status:'cancelled',finished_at:new Date(nowMs()).toISOString()}).eq('status','pending');
    toast(error?('Не получилось: '+error.message):'Очередь отменена');re();
  };
}

// Кусочек «своя запись»: скрытое поле с номером записи на сервере + кнопки. Подпись и видимость
// кнопок расставляет robotRecPaint — один раз на окно, а не в каждом месте по-своему.
function robotRecBox(attr,value,label){
  return `<span class="rob-recbox">${label?`<span>${esc(label)}</span>`:''}<input type="hidden" ${attr} data-rec value="${esc(value||'')}">
    <button type="button" class="btn ghost sm" data-recup></button><span class="rob-recinfo"></span>
    <button type="button" class="btn ghost sm" data-recdel title="Убрать запись — робот снова будет читать текст">✕ убрать</button></span>`;
}
function robotRecPaint(root){
  root.querySelectorAll('.rob-recbox').forEach(b=>{
    const has=!!b.querySelector('[data-rec]').value;
    b.querySelector('[data-recup]').textContent=has?'🎙 Заменить запись':'🎙 Загрузить свою запись';
    b.querySelector('.rob-recinfo').textContent=has?(b.dataset.secs?`своя запись, ${b.dataset.secs} с`:'своя запись загружена'):'';
    b.querySelector('[data-recdel]').style.display=has?'':'none';
  });
}
// Выбрать файл и отдать его мосту: тот приведёт запись к виду, который понимает станция.
function robotRecUpload(box){
  const inp=document.createElement('input');inp.type='file';inp.accept='audio/*,.m4a,.mp3,.wav,.ogg,.aac';
  inp.onchange=async()=>{
    const f=inp.files&&inp.files[0];if(!f)return;
    if(f.size>8*1024*1024){toast('Файл больше 8 МБ — запишите фразу короче',5000);return;}
    const btn=box.querySelector('[data-recup]');btn.disabled=true;btn.textContent='Загружаю…';
    try{
      const {data:sess}=await sb.auth.getSession();
      const token=sess&&sess.session?sess.session.access_token:'';
      const r=await fetch(ROBOT_BRIDGE+'/api/robot/upload',{method:'POST',headers:{'Content-Type':'application/octet-stream',Authorization:'Bearer '+token},body:f});
      const j=await r.json().catch(()=>({}));
      if(!r.ok||!j.ok){toast((j&&j.message)||('Запись не принята ('+r.status+')'),6000);return;}
      box.querySelector('[data-rec]').value=j.id;box.dataset.secs=String(j.seconds);
      toast(`Запись загружена — ${j.seconds} с. Не забудьте сохранить сценарий.`,5000);
    }catch(e){toast('Нет связи с сервером телефонии',5000);}
    finally{btn.disabled=false;robotRecPaint(box.parentNode||document);}
  };
  inp.click();
}

function robotCpaFilterText(f,src){
  f=f||{};
  const p=[];
  if(f.delivery)p.push(f.delivery==='mail'?'почтовые':'курьерские');
  if((f.send_status||[]).length)p.push('отправка: '+f.send_status.map(c=>ROBOT_SEND[c]||c).join(', '));
  if((f.status_kz||[]).length)p.push('посылка: '+f.status_kz.map(c=>ROBOT_KZ[c]||c).join(', '));
  return (f.auto?(f.once?'сам, один звонок на заказ: ':'сам, раз в 10 мин: '):(src==='orders'?'вручную из «Заказов» · ':'вручную из Fullfilment · '))+(p.join(' · ')||'все заказы');
}
function robotKeyRow(k){
  k=k||{digit:'',label:'',status_id:'',say_ru:'',say_kz:'',rec_ru:'',rec_kz:''};
  const kzOpts=['<option value="">статус посылки не менять</option>'].concat(Object.keys(ROBOT_KZ).map(c=>`<option value="${c}" ${String(k.kz_set||'')===c?'selected':''}>статус посылки → ${ROBOT_KZ[c]}</option>`)).join('');
  return `<div class="rob-key">
      <select data-rk="digit" title="Кнопка">${['1','2','3','4','5','6','7','8','9','0'].map(d=>`<option ${d===String(k.digit)?'selected':''}>${d}</option>`).join('')}</select>
      <input data-rk="label" placeholder="что это значит — например: подтвердил" value="${esc(k.label||'')}">
      <select data-rk="status_id" class="rob-ord" title="Статус заказа после нажатия">${robotStatusOpts(k.status_id||'','статус заказа не менять')}</select>
      <select data-rk="kz_set" class="rob-ff" title="Статус посылки после нажатия">${kzOpts}</select>
      <input data-rk="say_ru" placeholder="что сказать в ответ по-русски" value="${esc(k.say_ru||'')}">
      <input data-rk="say_kz" placeholder="…и по-казахски (если нужен)" value="${esc(k.say_kz||'')}">
      <button type="button" class="btn ghost sm" data-rkdel title="Убрать кнопку">✕</button>
      <div class="rob-key-rec rob-ff"><label><input type="checkbox" data-rk="deliv_tomorrow" ${k.deliv_tomorrow?'checked':''}> дата доставки — завтра</label>
        <label class="rob-cpa"><input type="checkbox" data-rk="robot_operator" ${k.robot_operator?'checked':''}> оператор логистики — «Оператор Робот Логист»</label></div>
      <div class="rob-key-rec">ответ своей записью: ${robotRecBox('data-rk="rec_ru"',k.rec_ru,'по-русски')} ${robotRecBox('data-rk="rec_kz"',k.rec_kz,'по-казахски')}</div>
    </div>`;
}

function robotScriptModal(id){
  const s0=id?(robotScripts||[]).find(x=>x.id===id):null;
  const s=s0||{name:'',src:'orders',auto_filter:null,text_ru:'',text_kz:'',lang:'ru',voice_ru:'irina',keys:[{digit:'1',label:'',status_id:'',say_ru:'',say_kz:''}],
    repeat_times:2,max_attempts:3,retry_minutes:60,hour_from:9,hour_to:20,trigger_status_id:null,noanswer_status_id:null,active:false};
  const ro=!robotCanEdit();
  const ov=showModal(s0?'Сценарий робота':'Новый сценарий',`<div class="rob-form">
    <div class="field"><label>Название <span style="color:var(--rust)">*</span></label><input id="rs_name" value="${esc(s.name||'')}" placeholder="например: Подтверждение доставки"></div>
    <div class="field" style="margin-top:10px"><label>По каким заказам звонит</label>
      <select id="rs_src">${Object.keys(ROBOT_SRC).map(k=>`<option value="${k}" ${k===(s.src||'orders')?'selected':''}>${ROBOT_SRC[k]}</option>`).join('')}</select></div>
    <div class="rob-ff" style="margin-top:10px;padding:10px 12px;border:1px solid var(--line);border-radius:10px">
      <div style="font-weight:600;margin-bottom:6px" id="rs_f_head">Какие заказы Fullfilment</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">
        <div class="field"><label>Тип доставки</label><select id="rs_f_dk">
          <option value="" ${!(s.auto_filter||{}).delivery?'selected':''}>любой</option>
          <option value="courier" ${(s.auto_filter||{}).delivery==='courier'?'selected':''}>курьерская</option>
          <option value="mail" ${(s.auto_filter||{}).delivery==='mail'?'selected':''}>почтовая</option></select></div>
        <div class="field"><label>Статус отправки</label><div>${Object.keys(ROBOT_SEND).map(c=>`<label style="display:block;font-size:14px"><input type="checkbox" data-rsf="send" value="${c}" ${((s.auto_filter||{}).send_status||[]).includes(c)?'checked':''}> ${ROBOT_SEND[c]}</label>`).join('')}</div></div>
        <div class="field"><label>Статус посылки</label><div>${Object.keys(ROBOT_KZ).map(c=>`<label style="display:block;font-size:14px"><input type="checkbox" data-rsf="kz" value="${c}" ${((s.auto_filter||{}).status_kz||[]).includes(c)?'checked':''}> ${ROBOT_KZ[c]}</label>`).join('')}</div></div>
      </div>
      <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="rs_f_auto" ${(s.auto_filter||{}).auto?'checked':''}> Звонить само: раз в 10 минут ставить в очередь все такие заказы (один звонок в сутки на заказ)</label>
      <label style="display:flex;gap:8px;align-items:center;margin-top:4px"><input type="checkbox" id="rs_f_once" ${(s.auto_filter||{}).once?'checked':''}> Звонить каждому заказу только один раз (не повторять на следующий день)</label>
      <div class="field" style="margin-top:6px;max-width:260px"><label>Брать заказы, добавленные за последние, дней</label><input id="rs_f_days" inputmode="numeric" value="${esc(String((s.auto_filter||{}).days||30))}"></div>
      <span class="hint" style="font-size:12px">Без галочки «звонить само» заказы ставят вручную: отметить в гриде → «⚙ Действие → 🤖 Робот-обзвон». У Jyldam отбор не обязателен: без статусов робот звонит только по заказам, поставленным вручную или по статусу заказа. Заказ, который пока ждал звонка, ушёл из отбора (логист уже поставил на доставку) — робот ему не звонит.</span>
    </div>
    <div class="field" style="margin-top:10px"><label>Что говорит робот — по-русски</label>
      <textarea id="rs_ru" rows="4">${esc(s.text_ru||'')}</textarea>
      ${robotRecBox('id="rs_rec_ru"',(s.audio||{}).ru,'')}</div>
    <div class="field" style="margin-top:10px"><label>…по-казахски</label>
      <textarea id="rs_kz" rows="4">${esc(s.text_kz||'')}</textarea>
      ${robotRecBox('id="rs_rec_kz"',(s.audio||{}).kz,'')}<br>
      <span class="hint" style="font-size:12px">Подстановки: <b>{дата}</b> — дата доставки словами, <b>{сумма}</b> — сумма заказа словами, <b>{номер}</b> — номер заказа по цифрам, <b>{отделение}</b> — адрес почтового отделения, где ждёт посылка (по отслеживанию Казпочты).
        Если в заказе нет того, что стоит в тексте, робот по нему не звонит и пишет причину.<br>
        <b>Своя запись главнее текста:</b> если она загружена, робот проигрывает её, а текст не читает. Сумму и дату запись назвать не может — в ней только то, что вы наговорили.</span></div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>На каком языке говорить</label>
        <select id="rs_lang">${Object.keys(ROBOT_LANG).map(k=>`<option value="${k}" ${k===s.lang?'selected':''}>${ROBOT_LANG[k]}</option>`).join('')}</select></div>
      <div class="field"><label>Голос</label>
        <select id="rs_voice"><option value="irina" ${!['ruslan','eleven'].includes(s.voice_ru)?'selected':''}>женский</option><option value="ruslan" ${s.voice_ru==='ruslan'?'selected':''}>мужской</option><option value="eleven" ${s.voice_ru==='eleven'?'selected':''}>ElevenLabs · Tatyana (как в записях)</option></select></div>
    </div>
    <div style="margin-top:10px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <button type="button" class="btn ghost sm" id="rs_listen">🔊 Послушать</button>
      <span class="hint" style="margin:0" id="rs_listen_note">озвучит текст с примером: сумма 1500, дата — завтра</span></div>

    <div class="field" style="margin-top:16px"><label>Кнопки, которые может нажать клиент</label>
      <div id="rs_keys">${(Array.isArray(s.keys)?s.keys:[]).map(robotKeyRow).join('')}</div>
      <button type="button" class="btn ghost sm" id="rs_keyadd" style="margin-top:6px">＋ Кнопка</button>
      <span class="hint" style="font-size:12px;display:block;margin-top:4px">Кнопок может не быть вовсе — тогда робот только сообщает (например, «посылка ждёт в отделении»): клиент дослушал или положил трубку — звонок закрыт.</span>
      <span class="hint" style="font-size:12px;display:block;margin-top:4px">Нажатая кнопка — это ответ клиента: звонок закрыт, итог записан в заказ. Если выбран статус, робот сам поставит его заказу.</span></div>

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-top:14px">
      <div class="field"><label>Повторить фразу, если молчит</label><input id="rs_rep" inputmode="numeric" value="${esc(String(s.repeat_times))}"><span class="hint" style="font-size:12px">раз, от 1 до 4</span></div>
      <div class="field"><label>Попыток дозвона</label><input id="rs_att" inputmode="numeric" value="${esc(String(s.max_attempts))}"></div>
      <div class="field"><label>Пауза между попытками</label><input id="rs_retry" inputmode="numeric" value="${esc(String(s.retry_minutes))}"><span class="hint" style="font-size:12px">минут</span></div>
      <div class="field"><label>Звонить с</label><input id="rs_h1" inputmode="numeric" value="${esc(String(s.hour_from))}"><span class="hint" style="font-size:12px">час, по Астане; в воскресенье робот не звонит</span></div>
      <div class="field"><label>…до</label><input id="rs_h2" value="${esc(String(s.hour_to)+(s.minute_to?':'+String(s.minute_to).padStart(2,'0'):''))}"><span class="hint" style="font-size:12px">час или ЧЧ:ММ, например 19:45</span></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:10px">
      <div class="field rob-ord"><label>Автозапуск: звонить, когда заказ получил статус</label>
        <select id="rs_trig">${robotStatusOpts(s.trigger_status_id||'','— только вручную —')}</select></div>
      <div class="field rob-ord"><label>Если так и не дозвонились — поставить статус</label>
        <select id="rs_noans">${robotStatusOpts(s.noanswer_status_id||'','статус не менять')}</select></div>
    </div>
    <label style="display:flex;gap:8px;align-items:center;margin-top:14px"><input type="checkbox" id="rs_active" ${s.active?'checked':''}> Сценарий включён</label>
    ${s0&&!ro?'<button type="button" class="btn ghost sm" id="rs_del" style="margin-top:14px;color:var(--rust)">Удалить сценарий</button>':''}</div>`,
    async()=>{
      const row=robotReadForm();
      if(row.error){toast(row.error,5000);return false;}
      const q=s0?sb.from('tel_robot_scripts').update(row.data).eq('id',s0.id):sb.from('tel_robot_scripts').insert(row.data);
      const {error}=await q;
      if(error){toast('Не сохранилось: '+((typeof dbErrText==='function')?dbErrText(error):error.message),6000);return false;}
      logAction(s0?'update':'create','tel_robot_scripts',{entity_label:'сценарий робота «'+row.data.name+'»'});
      await robotLoad();robotDraw();toast('Сохранено');
    },{wide:true,readonly:ro});
  const keysBox=ov.querySelector('#rs_keys');
  const srcPaint=()=>{const cpa=val('rs_src')==='cpa';
    ov.querySelectorAll('.rob-cpa').forEach(e=>e.style.display=cpa?'':'none');
    const fh=ov.querySelector('#rs_f_head');if(fh)fh.textContent=cpa?'Какие заказы Fullfilment':'Какие заказы Jyldam (статусы — как в KET)';
    ov.querySelectorAll('.rob-ord').forEach(e=>e.style.display=cpa?'none':'');};
  ov.querySelector('#rs_src').onchange=srcPaint;
  srcPaint();
  ov.querySelector('#rs_keyadd').onclick=()=>{keysBox.insertAdjacentHTML('beforeend',robotKeyRow(null));robotRecPaint(ov);srcPaint();};
  keysBox.addEventListener('click',e=>{const b=e.target.closest('[data-rkdel]');if(b)b.closest('.rob-key').remove();});
  ov.querySelector('#rs_listen').onclick=()=>robotListen(ov);
  robotRecPaint(ov);
  ov.addEventListener('click',e=>{
    const up=e.target.closest('[data-recup]'),del=e.target.closest('[data-recdel]');
    if(up){robotRecUpload(up.closest('.rob-recbox'));return;}
    if(del){const b=del.closest('.rob-recbox');b.querySelector('[data-rec]').value='';delete b.dataset.secs;robotRecPaint(ov);}
  });
  const del=ov.querySelector('#rs_del');
  if(del)del.onclick=async()=>{
    if(!confirm(`Удалить сценарий «${s0.name}»?\n\nВместе с ним удалятся его звонки из очереди и из списка итогов. В «Истории изменений» записи по заказам останутся.`))return;
    const {error}=await sb.from('tel_robot_scripts').delete().eq('id',s0.id);
    if(error){toast('Не удалилось: '+error.message,6000);return;}
    ov.remove();if(typeof syncModalOpenClass==='function')syncModalOpenClass();
    await robotLoad();robotDraw();toast('Удалено');
  };
}

// Форма сценария → строка для базы. Возвращает {data} или {error}.
function robotReadForm(){
  const name=val('rs_name').trim();
  if(!name)return {error:'Назовите сценарий'};
  const lang=val('rs_lang')||'ru';
  const text_ru=val('rs_ru').trim(),text_kz=val('rs_kz').trim();
  const audio={ru:val('rs_rec_ru')||'',kz:val('rs_rec_kz')||''};
  // текст не обязателен там, где есть своя запись: робот проиграет её
  if(/ru/.test(lang)&&!text_ru&&!audio.ru)return {error:'Напишите текст по-русски или загрузите запись — русский выбран в «языке»'};
  if(/kz/.test(lang)&&!text_kz&&!audio.kz)return {error:'Напишите текст по-казахски или загрузите запись — казахский выбран в «языке»'};
  const src=val('rs_src')==='cpa'?'cpa':'orders';
  const keys=[],seen=new Set();
  for(const el of document.querySelectorAll('#rs_keys .rob-key')){
    const g=k=>el.querySelector(`[data-rk="${k}"]`).value.trim();
    const digit=g('digit');
    if(seen.has(digit))return {error:`Кнопка ${digit} указана дважды`};
    seen.add(digit);
    if(!g('label'))return {error:`Напишите, что означает кнопка ${digit}`};
    const ck=k=>{const e=el.querySelector(`[data-rk="${k}"]`);return !!(e&&e.checked);};
    keys.push(src==='cpa'
      ?{digit,label:g('label'),kz_set:g('kz_set'),deliv_tomorrow:ck('deliv_tomorrow'),robot_operator:ck('robot_operator'),say_ru:g('say_ru'),say_kz:g('say_kz'),rec_ru:g('rec_ru'),rec_kz:g('rec_kz')}
      :{digit,label:g('label'),status_id:g('status_id'),kz_set:g('kz_set'),deliv_tomorrow:ck('deliv_tomorrow'),say_ru:g('say_ru'),say_kz:g('say_kz'),rec_ru:g('rec_ru'),rec_kz:g('rec_kz')});
  }
  let auto_filter=null;
  {
    const pick=k=>[...document.querySelectorAll(`[data-rsf="${k}"]:checked`)].map(e=>e.value);
    const days=parseInt(val('rs_f_days'),10);
    if(!(days>=1&&days<=120))return {error:'«За последние, дней»: от 1 до 120'};
    auto_filter={auto:$('rs_f_auto').checked,delivery:val('rs_f_dk')||'',send_status:pick('send'),status_kz:pick('kz'),days,once:!!($('rs_f_once')&&$('rs_f_once').checked)};
    if(auto_filter.auto&&!auto_filter.send_status.length&&!auto_filter.status_kz.length)return {error:'Для автозапуска выберите хотя бы один статус — иначе робот позвонит по всем заказам'};
    // у Jyldam отбор не обязателен: пустой — как раньше (по статусу заказа или вручную)
    if(src==='orders'&&!auto_filter.auto&&!auto_filter.delivery&&!auto_filter.send_status.length&&!auto_filter.status_kz.length)auto_filter=null;
  }
  const int=(id,min,max,label)=>{const v=parseInt(val(id),10);return (v>=min&&v<=max)?v:{bad:`${label}: от ${min} до ${max}`};};
  const rep=int('rs_rep',1,4,'Повторов фразы'),att=int('rs_att',1,10,'Попыток дозвона'),retry=int('rs_retry',5,1440,'Пауза между попытками'),
    h1=int('rs_h1',0,23,'«Звонить с»');
  const m2=/^\s*(\d{1,2})(?:[:.](\d{2}))?\s*$/.exec(val('rs_h2')||'');
  const h2=m2&&+m2[1]>=1&&+m2[1]<=24&&(!m2[2]||+m2[2]<60)&&!(+m2[1]===24&&+m2[2])?+m2[1]:{bad:'«Звонить до»: час от 1 до 24 или время ЧЧ:ММ'},
    mi2=m2&&m2[2]?+m2[2]:0;
  for(const v of [rep,att,retry,h1,h2])if(v&&v.bad)return {error:v.bad};
  if(h2*60+mi2<=h1*60)return {error:'«Звонить до» должно быть позже, чем «звонить с»'};
  return {data:{name,src,auto_filter,text_ru:text_ru||null,text_kz:text_kz||null,lang,voice_ru:['ruslan','eleven'].includes(val('rs_voice'))?val('rs_voice'):'irina',keys,audio,
    repeat_times:rep,max_attempts:att,retry_minutes:retry,hour_from:h1,hour_to:h2,minute_to:mi2,
    trigger_status_id:src==='cpa'?null:(val('rs_trig')||null),noanswer_status_id:src==='cpa'?null:(val('rs_noans')||null),
    active:$('rs_active').checked,updated_at:new Date(nowMs()).toISOString()}};
}

let robotAudio=null;
async function robotListen(ov){
  const btn=ov.querySelector('#rs_listen'),note=ov.querySelector('#rs_listen_note');
  if(robotAudio){try{robotAudio.pause();}catch(e){}robotAudio=null;}
  btn.disabled=true;note.textContent='озвучиваю…';
  try{
    const {data:sess}=await sb.auth.getSession();
    const token=sess&&sess.session?sess.session.access_token:'';
    const r=await fetch(ROBOT_BRIDGE+'/api/robot/preview',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({text_ru:val('rs_ru'),text_kz:val('rs_kz'),lang:val('rs_lang'),voice_ru:val('rs_voice'),
        audio:{ru:val('rs_rec_ru'),kz:val('rs_rec_kz')}})});
    if(!r.ok){const j=await r.json().catch(()=>({}));note.textContent=(j&&j.message)||('не получилось ('+r.status+')');return;}
    const url=URL.createObjectURL(await r.blob());
    robotAudio=new Audio(url);
    robotAudio.onended=()=>{URL.revokeObjectURL(url);note.textContent='озвучит текст с примером: сумма 1500, дата — завтра';};
    await robotAudio.play();
    note.textContent='▶ играет — так услышит клиент';
  }catch(e){note.textContent='нет связи с сервером телефонии';}
  finally{btn.disabled=false;}
}

/* ---------- постановка в очередь из грида заказов ---------- */
async function robotQueueSelection(){
  const ids=ketSelIds();
  if(!ids.length){showInfo('Робот-обзвон','<p>Не отмечено ни одного заказа. Поставьте галочки у заказов, которым робот должен позвонить.</p>');return;}
  const sc=await sb.from('tel_robot_scripts').select('id,name,active,text_ru,text_kz,lang,src').order('created_at',{ascending:true});
  if(sc.error){showInfo('Робот-обзвон',`<p>Не удалось прочитать сценарии: ${esc(sc.error.message||'')}</p><p class="hint">Нужно право «Звонки» в «Ролях и правах».</p>`);return;}
  const scripts=(sc.data||[]).filter(s=>s.active&&(s.src||'orders')==='orders');
  if(!scripts.length){showInfo('Робот-обзвон','<p>Нет включённых сценариев.</p><p class="hint">Откройте «Настройки → Робот-обзвон», напишите текст и поставьте галочку «Сценарий включён».</p>');return;}
  const orders=ids.map(id=>S.orders.find(o=>o.id===id)).filter(Boolean);
  const withPhone=orders.filter(o=>robotPhone10(o.phone));
  const body=()=>`
    <div class="field"><label>Сценарий</label>
      <select id="rq_script">${scripts.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
    <p style="margin:12px 0 4px;font-size:15px">Отмечено заказов: <b>${orders.length}</b> · с годным номером: <b>${withPhone.length}</b></p>
    ${orders.length-withPhone.length?`<p class="hint" style="margin:0">Без номера или с неверным номером — ${orders.length-withPhone.length}: по ним робот звонить не будет.</p>`:''}
    <p class="hint" style="margin:8px 0 0">Заказы, которые уже стоят в очереди этого сценария, второй раз не встанут. Робот звонит в часы, заданные в сценарии, и только когда он включён.</p>`;
  showModal('Робот-обзвон',body(),async()=>{
    const sid=val('rq_script');
    if(!withPhone.length){toast('Нет заказов с годным номером');return false;}
    // что уже в очереди этого сценария — спрашиваем базу, а не память вкладки
    const busy=new Set();
    for(let i=0;i<withPhone.length;i+=150){
      const r=await sb.from('tel_robot_jobs').select('order_id').eq('script_id',sid).in('status',['pending','calling']).in('order_id',withPhone.slice(i,i+150).map(o=>o.id));
      if(r.error){toast('Не удалось проверить очередь: '+r.error.message,6000);return false;}
      (r.data||[]).forEach(x=>busy.add(x.order_id));
    }
    const rows=withPhone.filter(o=>!busy.has(o.id)).map(o=>({script_id:sid,order_id:o.id,order_code:o.code,phone10:robotPhone10(o.phone),
      created_by:S.me&&S.me.id||null,created_by_name:S.me&&(S.me.full_name||S.me.email)||null}));
    if(!rows.length){toast('Все отмеченные заказы уже стоят в очереди этого сценария',5000);return;}
    for(let i=0;i<rows.length;i+=200){
      const {error}=await sb.from('tel_robot_jobs').insert(rows.slice(i,i+200));
      if(error){toast('Не встали в очередь: '+((typeof dbErrText==='function')?dbErrText(error):error.message),7000);return false;}
    }
    logAction('create','tel_robot_jobs',{entity_label:`в очередь робота: ${rows.length} заказ(ов)`,meta:{count:rows.length,script:sid}});
    toast(`В очередь робота: ${rows.length}`+(busy.size?` · уже стояли: ${busy.size}`:''),5000);
  },{mid:true,saveLabel:'Поставить в очередь'});
}

/* ---------- постановка в очередь из Fullfilment («⚙ Действие → 🤖 Робот-обзвон») ----------
   Отмеченные заказы — со всех страниц (inbSelected). Ставит база (tel_robot_queue_cpa): номер
   берётся из заказа, тот же заказ второй раз в очередь сценария не встаёт. */
async function robotQueueCpa(){
  const ids=[...((typeof inbSelected!=='undefined'&&inbSelected)||[])];
  if(!ids.length){showInfo('Робот-обзвон','<p>Не отмечено ни одного заказа. Поставьте галочки у заказов, которым робот должен позвонить.</p>');return;}
  const sc=await sb.from('tel_robot_scripts').select('id,name,active,src,auto_filter').eq('src','cpa').order('created_at',{ascending:true});
  if(sc.error){showInfo('Робот-обзвон',`<p>Не удалось прочитать сценарии: ${esc(sc.error.message||'')}</p><p class="hint">Нужно право «Звонки» в «Ролях и правах».</p>`);return;}
  const scripts=sc.data||[];
  if(!scripts.length){showInfo('Робот-обзвон','<p>Нет сценариев для Fullfilment.</p><p class="hint">«Настройки → Робот-обзвон» → сценарий с «По каким заказам звонит: Fullfilment».</p>');return;}
  showModal('Робот-обзвон',`
    <div class="field"><label>Сценарий</label>
      <select id="rqc_script">${scripts.map(s=>`<option value="${s.id}">${esc(s.name)}${s.active?'':' — выключен'}</option>`).join('')}</select></div>
    <p style="margin:12px 0 4px;font-size:15px">Отмечено заказов: <b>${ids.length}</b></p>
    <p class="hint" style="margin:8px 0 0">Заказы без годного номера и уже стоящие в очереди этого сценария не встанут. Звонит робот в часы сценария, только когда включены и робот, и сценарий. Если к звонку заказ уже не подходит под отбор сценария (например, логист поставил его на доставку), робот ему не звонит.</p>`,
  async()=>{
    const {data,error}=await sb.rpc('tel_robot_queue_cpa',{p_script:val('rqc_script'),p_ids:ids});
    if(error){toast('Не встали в очередь: '+((typeof dbErrText==='function')?dbErrText(error):error.message),7000);return false;}
    if(!data||!data.ok){toast((data&&data.error)||'Не встали в очередь',6000);return false;}
    toast(`В очередь робота: ${data.queued}`+(data.busy?` · уже стояли: ${data.busy}`:'')+(data.nophone?` · без номера: ${data.nophone}`:'')+(data.robot_on?'':' · робот сейчас выключен'),6000);
  },{mid:true,saveLabel:'Поставить в очередь'});
}

/* ---------- постановка в очередь из «Все заказы» (21.12.2026, просьба владельца) ----------
   Отмеченные заказы делятся по разделам: Fullfilment ставит база (tel_robot_queue_cpa, как выше),
   Jyldam и Барахолка — строки в tel_robot_jobs, как из грида «Заказов». Номер Jyldam-заказа
   берётся из базы: во «Всех заказах» строк нет в S.orders. Сценарий — свой у каждого раздела. */
async function robotQueueAll(cpaIds,ordIds){
  cpaIds=(cpaIds||[]).filter(Boolean);ordIds=(ordIds||[]).filter(Boolean);
  if(!cpaIds.length&&!ordIds.length){showInfo('Робот-обзвон','<p>Не отмечено ни одного заказа. Поставьте галочки у заказов, которым робот должен позвонить.</p>');return;}
  const sc=await sb.from('tel_robot_scripts').select('id,name,active,src').order('created_at',{ascending:true});
  if(sc.error){showInfo('Робот-обзвон',`<p>Не удалось прочитать сценарии: ${esc(sc.error.message||'')}</p><p class="hint">Нужно право «Звонки» в «Ролях и правах».</p>`);return;}
  const cpaSc=(sc.data||[]).filter(s=>s.src==='cpa'),ordSc=(sc.data||[]).filter(s=>s.active&&(s.src||'orders')==='orders');
  const noCpa=cpaIds.length&&!cpaSc.length,noOrd=ordIds.length&&!ordSc.length;
  if((noCpa||!cpaIds.length)&&(noOrd||!ordIds.length)){
    showInfo('Робот-обзвон',`<p>Нет сценария для ${noCpa&&noOrd?'Fullfilment и Jyldam':noCpa?'Fullfilment':'Jyldam'}.</p><p class="hint">«Настройки → Робот-обзвон»: сценарий с нужным «По каким заказам звонит», для Jyldam — включённый.</p>`);return;}
  const opts=list=>list.map(s=>`<option value="${s.id}">${esc(s.name)}${s.active?'':' — выключен'}</option>`).join('');
  const part=(key,label,n,list)=>!n?'':list.length
    ?`<div class="field"><label>${label} — отмечено <b>${n}</b>, сценарий</label><select id="${key}">${opts(list)}</select></div>`
    :`<p class="hint" style="margin:8px 0">${label} — отмечено ${n}: нет сценария, эти заказы не встанут.</p>`;
  showModal('Робот-обзвон',`
    ${part('rqa_cpa','Fullfilment',cpaIds.length,cpaSc)}
    ${part('rqa_ord','Jyldam',ordIds.length,ordSc)}
    <p class="hint" style="margin:8px 0 0">Заказы без годного номера и уже стоящие в очереди своего сценария не встанут. Звонит робот в часы сценария, только когда он включён.</p>`,
  async()=>{
    const msg=[];
    if(cpaIds.length&&cpaSc.length){
      const {data,error}=await sb.rpc('tel_robot_queue_cpa',{p_script:val('rqa_cpa'),p_ids:cpaIds});
      if(error){toast('Fullfilment не встали в очередь: '+((typeof dbErrText==='function')?dbErrText(error):error.message),7000);return false;}
      if(!data||!data.ok){toast((data&&data.error)||'Fullfilment не встали в очередь',6000);return false;}
      msg.push(`Fullfilment: ${data.queued}`+(data.busy?`, уже стояли ${data.busy}`:'')+(data.nophone?`, без номера ${data.nophone}`:'')+(data.robot_on?'':' (робот выключен)'));
    }
    if(ordIds.length&&ordSc.length){
      const sid=val('rqa_ord'),orders=[];
      for(let i=0;i<ordIds.length;i+=150){
        const r=await sb.from('orders').select('id,code,phone').in('id',ordIds.slice(i,i+150));
        if(r.error){toast('Не удалось прочитать заказы Jyldam: '+r.error.message,6000);return false;}
        orders.push(...(r.data||[]));
      }
      const withPhone=orders.filter(o=>robotPhone10(o.phone)),busy=new Set();
      for(let i=0;i<withPhone.length;i+=150){
        const r=await sb.from('tel_robot_jobs').select('order_id').eq('script_id',sid).in('status',['pending','calling']).in('order_id',withPhone.slice(i,i+150).map(o=>o.id));
        if(r.error){toast('Не удалось проверить очередь: '+r.error.message,6000);return false;}
        (r.data||[]).forEach(x=>busy.add(x.order_id));
      }
      const rows=withPhone.filter(o=>!busy.has(o.id)).map(o=>({script_id:sid,order_id:o.id,order_code:o.code,phone10:robotPhone10(o.phone),
        created_by:S.me&&S.me.id||null,created_by_name:S.me&&(S.me.full_name||S.me.email)||null}));
      for(let i=0;i<rows.length;i+=200){
        const {error}=await sb.from('tel_robot_jobs').insert(rows.slice(i,i+200));
        if(error){toast('Jyldam не встали в очередь: '+((typeof dbErrText==='function')?dbErrText(error):error.message),7000);return false;}
      }
      if(rows.length)logAction('create','tel_robot_jobs',{entity_label:`в очередь робота: ${rows.length} заказ(ов) (вкладка «Все заказы»)`,meta:{count:rows.length,script:sid}});
      const nop=ordIds.length-withPhone.length;
      msg.push(`Jyldam: ${rows.length}`+(busy.size?`, уже стояли ${busy.size}`:'')+(nop?`, без номера ${nop}`:''));
    }
    toast('В очередь робота — '+msg.join(' · '),7000);
  },{mid:true,saveLabel:'Поставить в очередь'});
}
