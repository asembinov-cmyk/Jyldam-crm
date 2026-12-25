/* ================= МОДУЛЬ: ТЕЛЕФОНИЯ =================
   Экран к таблицам db/64: журнал звонков, «перезвонить», операторы и чёрный список.

   ЗВОНКИ ЗДЕСЬ ТОЛЬКО ЧИТАЮТСЯ. Пишет их мост на сервере АТС сервисным ключом, правил на
   запись у tel_calls нет намеренно (раздел 15 в CLAUDE.md). Поэтому, пока сервер не
   подключён, журнал пуст — и экран обязан сказать это прямо, а не выглядеть сломанным.

   ПАРОЛЕЙ ВНУТРЕННИХ НОМЕРОВ ТУТ НЕТ И БЫТЬ НЕ ДОЛЖНО: в базе лежит только номер (101),
   пароль к нему живёт на сервере. Фронтенд публичный.

   ФИЛЬТРАЦИЯ И СТРАНИЦЫ — В БАЗЕ, а не в браузере: звонков будет много, и тянуть журнал
   целиком ради полусотни строк на экране — та же ошибка, что была с заказами KET. */

const TEL_PER_PAGE = 50;
const TEL_CALL_COLS = 'id,direction,from_number,to_number,phone10,did,queue,operator_name,order_code,'
  + 'caller_kind,caller_name,status,started_at,answered_at,ended_at,wait_sec,talk_sec,recording_path,result_code,comment,sip_cause,sip_text';

const TEL_DIR_RU    = {in:'входящий', out:'исходящий', robot:'робот'};
const TEL_STATUS_RU = {ringing:['звонит','#2563eb'], answered:['отвечен','#16a34a'], missed:['пропущен','#dc2626'],
  abandoned:['не дождался','#dc2626'], busy:['занято','#b45309'], failed:['не прошёл','#6b7280'],
  noanswer:['не ответили','#6b7280'],
  voicemail:['голосовая почта','#b45309']};
const TEL_KIND_RU   = {client:'клиент', partner:'партнёр', courier:'курьер', staff:'сотрудник',
  unknown:'неизвестный', blacklist:'чёрный список'};
const TEL_OP_RU     = {online:['на линии','#16a34a'], talking:['разговаривает','#2563eb'], wrapup:['оформляет','#b45309'],
  break:['перерыв','#b45309'], outbound:['звонит сам','#2563eb'], offline:['не в сети','#6b7280']};
// «Пропущенный» для человека — это и «не ответили», и «не дождался в очереди».
const TEL_MISSED = ['missed','abandoned'];

let telSub='calls';        // calls | callbacks | summary
let telCallOrd={};      // id звонка → {src, oid, code, pext}: заказ звонка (09.12.2026)
let telCalls=null;         // строки текущей страницы (null — ещё не грузили)
let telCallsErr='';
let telTotal=0;
let telPage=1;
let telF=null;             // фильтры журнала; создаются ЛЕНИВО, см. telFilters()
let telStats=null;         // счётчики за период журнала (14.12.2026: раньше — только за сегодня)
let telMin=null, telMinErr='';   // минуты сотрудников за период (только администратору)
let telCbs=null, telCbsErr='';
let telRc=null;            // настройки автоперезвона (tel_recall_config, db/188); null — таблицы нет или не прочиталась
let telSum=null, telSumErr='', telSumDays=7, telSumDay='';   // сводка линии по дням
let telOps=null, telOpsErr='';
let telBlack=null, telBlackErr='';
let telBusy=false;
/* Идущие загрузки. Экран перерисовывается по готовности КАЖДОЙ из них, и без этой отметки
   перерисовка, пришедшая от первой, заново запускала бы остальные, ещё не успевшие
   ответить, — по три одинаковых запроса на заход в раздел. */
const telLoading={};
function telOnce(key,fn){
  if(telLoading[key])return telLoading[key];
  telLoading[key]=Promise.resolve().then(fn).catch(()=>{}).then(()=>{delete telLoading[key];});
  return telLoading[key];
}

/* Даты по умолчанию считаем при первом обращении, а не при загрузке файла: localToday()
   объявлена в js/10, и вызов на верхнем уровне этого файла сработал бы только потому, что
   он подключён позже. Не полагаемся на порядок — на этом уже обжигались (раздел 9, п. 2). */
function telFilters(){
  if(!telF){const t=localToday();telF={from:t,to:t,dir:'',status:'',q:'',op:''};}
  return telF;
}

// Границы местного дня в виде отметок по Гринвичу: started_at в базе лежит по UTC, а
// человек выбирает день по Астане (раздел 8яо).
function telDayStart(d){return new Date(d+'T00:00:00').toISOString();}
function telDayEnd(d){return new Date(d+'T23:59:59.999').toISOString();}

function telErr(e,what){
  const s=String(e&&(e.message||e.code)||e);
  if(/42P01|does not exist|schema cache/i.test(s)&&/tel_/i.test(s))
    return 'Таблиц телефонии в базе нет — выполните db/64';
  if(/42501|row-level security|permission denied/i.test(s))
    return 'Нет прав на это действие — право выдаётся в «Сотрудники» → «Роли и права», столбец «Звонки»';
  if(/23505|duplicate key/i.test(s))
    return what==='op' ? 'Такой внутренний номер уже занят или сотрудник уже оператор'
                       : 'Этот номер уже есть в списке';
  return 'Не удалось '+(what==='save'||what==='op'?'сохранить':'прочитать')+': '+s;
}

function telSec(n){
  n=parseInt(n,10);
  if(!(n>=0))return '—';
  return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
function telPhone(p10,raw){
  const d=String(p10||'').replace(/\D/g,'');
  if(d.length===10)return phoneDisplay('7'+d);
  return raw?String(raw):'—';
}
function telMe(){return (S.me&&(S.me.full_name||S.me.email))||'—';}
/* НОМЕР КЛИЕНТА ЦЕЛИКОМ (решение владельца 05.12.2026) видят администраторы и те, у кого стоит галочка в окне
   «Кто видит все звонки и номера». Остальным — последние 4 цифры и кнопка «Позвонить»: звонить можно, номер не виден.
   Это скрытие на экране: в ответе базы и в атрибуте кнопки номер есть. */
function telMaskOn(){return !telSeesAll();}
function telNumText(p10){
  const d=String(p10||'').replace(/\D/g,'').slice(-10);
  if(d.length!==10)return '—';
  return telMaskOn()?'•••• '+d.slice(-4):telPhone(d);
}
function telNumCell(p10,raw){
  const d=String(p10||'').replace(/\D/g,'');
  if(d.length!==10)return esc(telPhone('',raw));
  const call=typeof callBtn==='function'?' '+callBtn(d):'';
  if(telMaskOn())return `<span title="Номер скрыт — звоните кнопкой">${esc(telNumText(d))}</span>${call}`;
  return `<a href="tel:+7${esc(d)}">${esc(telPhone(d))}</a>${copyBtn('+7'+d,'Скопировать номер')}${call}`;
}
function telCanEdit(){return isAdmin()||can('telephony','edit');}
// Операторы: кто видит раздел «Телефония», видит и список; добавлять, менять и убирать — по
// правам модуля (создание / редактирование / удаление). Так же написаны правила базы.
function telOpCan(act){return isAdmin()||can('telephony',act);}
// Имена сотрудников для списка операторов. S.profiles грузится только по праву «Сотрудники»;
// у кого его нет, берём id и имя отдельным запросом (читать profiles может любой сотрудник).
let telStaff=null;
function telStaffList(){return (S.profiles&&S.profiles.length)?S.profiles:(telStaff||[]);}
function telUserPos(id){const p=telStaffList().find(x=>x.id===id);return p&&p.position?p.position:'';}
function telUserName(id){const p=telStaffList().find(x=>x.id===id);return p?(p.full_name||p.email||'—'):'—';}
async function telStaffLoad(){
  if((S.profiles&&S.profiles.length)||telStaff)return;
  try{
    const {data,error}=await sb.from('profiles').select('id,full_name,email,position').order('full_name',{ascending:true}).limit(2000);
    if(!error)telStaff=data||[];
  }catch(e){}
}

/* ---------- Загрузка ---------- */

async function telCallsLoad(){
  const f=telFilters();
  telCallsErr='';
  try{
    let q=sb.from('tel_calls').select(TEL_CALL_COLS,{count:'exact'}).order('started_at',{ascending:false});
    if(f.from)q=q.gte('started_at',telDayStart(f.from));
    if(f.to)q=q.lte('started_at',telDayEnd(f.to));
    if(f.dir)q=q.eq('direction',f.dir);
    if(f.status==='missed')q=q.in('status',TEL_MISSED);
    else if(f.status)q=q.eq('status',f.status);
    // сотрудник: кто звонил или кто ответил; «-» — звонки без сотрудника (пропущенные входящие)
    if(f.op==='-')q=q.is('operator_id',null);
    else if(f.op)q=q.eq('operator_id',f.op);
    const raw=String(f.q||'').trim();
    if(raw){
      /* Поиск по телефону добавляем, ТОЛЬКО если в запросе есть цифры: пустая строка после
         удаления нецифровых символов — подстрока чего угодно, и поиск по имени показывал бы
         всё подряд (те же грабли, что в «Сортировке», раздел 6). */
      const digits=raw.replace(/\D/g,'');
      // запятые и скобки ломают выражение or(...) у PostgREST — убираем их из текста
      const txt=raw.replace(/[,()%*\\]/g,' ').trim();
      const parts=[];
      if(digits.length>=3)parts.push('phone10.ilike.*'+digits.slice(-10)+'*');
      if(digits.length>=3)parts.push('order_code.ilike.*'+digits+'*');
      if(txt&&/[^\d\s+\-]/.test(txt)){
        parts.push('caller_name.ilike.*'+txt+'*');
        parts.push('operator_name.ilike.*'+txt+'*');
      }
      if(parts.length)q=q.or(parts.join(','));
    }
    const from=(telPage-1)*TEL_PER_PAGE;
    const {data,error,count}=await q.range(from,from+TEL_PER_PAGE-1);
    if(error)throw error;
    telCalls=data||[];
    telTotal=count||0;
    // заказ каждого звонка: Jyldam — по order_id, Fullfilment — по номеру клиента (tel_calls_orders)
    telCallOrd={};
    if(telCalls.length){
      try{const {data:od}=await sb.rpc('tel_calls_orders',{p_ids:telCalls.map(c=>c.id)});(od||[]).forEach(r=>{if(r.oid)telCallOrd[r.call_id]=r;});}catch(e){}
    }
  }catch(e){
    telCalls=[];telTotal=0;telCallsErr=telErr(e);
  }
}

// Счётчики за ПЕРИОД ЖУРНАЛА (даты «с — по» над журналом) — запросами head:true, ни одной строки данных.
// До 14.12.2026 они считали только сегодняшний день, и после полуночи плашка показывала нули (вопрос владельца).
async function telStatsLoad(){
  const f=telFilters(), a=telDayStart(f.from||localToday()), b=telDayEnd(f.to||localToday());
  const cnt=async mod=>{
    let q=sb.from('tel_calls').select('id',{count:'exact',head:true}).gte('started_at',a).lte('started_at',b);
    q=mod(q);
    const {count,error}=await q;
    if(error)throw error;
    return count||0;
  };
  try{
    const [all,missed,inc,out,robot]=await Promise.all([
      cnt(q=>q),
      cnt(q=>q.in('status',TEL_MISSED)),
      cnt(q=>q.eq('direction','in')),
      cnt(q=>q.eq('direction','out')),
      // РОБОТ В ЖУРНАЛ ЗВОНКОВ НЕ ПИШЕТ — у него своя очередь (tel_robot_jobs). Число «звонил робот» с самого начала
      // считалось по журналу и всегда было нулём (вопрос владельца 12.12.2026). Теперь — клиенты, которым робот
      // сегодня звонил: строки очереди, взятые в работу сегодня хотя бы одной попыткой.
      (async()=>{const {count,error}=await sb.from('tel_robot_jobs').select('id',{count:'exact',head:true}).gte('claimed_at',a).lte('claimed_at',b).gt('attempts',0);
        if(error)throw error;return count||0;})(),
    ]);
    telStats={all,missed,inc,out,robot,key:(f.from||'')+'|'+(f.to||'')};
  }catch(e){telStats=null;}
}

async function telCbsLoad(){
  telCbsErr='';
  try{
    const {data,error}=await sb.from('tel_callbacks')
      .select('*').eq('status','open')
      .order('due_at',{ascending:true}).limit(200);
    if(error)throw error;
    telCbs=data||[];
  }catch(e){telCbs=[];telCbsErr=telErr(e);}
  // настройки автоперезвона: таблицы может не быть (db/188 не выполнен) — тогда блока на экране просто нет
  try{const r=await sb.from('tel_recall_config').select('*').eq('id',1).maybeSingle();telRc=r.error?null:(r.data||null);}catch(e){telRc=null;}
}
async function telSumLoad(){
  telSumErr='';
  try{
    const {data,error}=await sb.rpc('tel_line_summary',{p_from:localDaysAgo(telSumDays-1),p_to:localToday()});
    if(error)throw error;
    telSum=data||{days:[],ops:[]};
  }catch(e){telSum={days:[],ops:[]};telSumErr=telErr(e);}
}

async function telOpsLoad(){
  telOpsErr='';
  try{
    const {data,error}=await sb.from('tel_operators')
      .select('user_id,extension,queues,status,status_changed_at,webrtc_enabled,seen_at,dial_off').order('extension',{ascending:true});
    if(error)throw error;
    await telStaffLoad();
    telOps=data||[];
  }catch(e){telOps=[];telOpsErr=telErr(e);}
}

async function telBlackLoad(){
  telBlackErr='';
  try{
    const {data,error}=await sb.from('tel_blacklist')
      .select('phone10,reason,created_by_name,created_at').order('created_at',{ascending:false}).limit(500);
    if(error)throw error;
    telBlack=data||[];
  }catch(e){telBlack=[];telBlackErr=telErr(e);}
}

/* ---------- Журнал звонков ---------- */

function telCallsHtml(){
  const f=telFilters();
  const today=localToday();
  const isToday=f.from===today&&f.to===today;
  const isYest=f.from===localDaysAgo(1)&&f.to===localDaysAgo(1);
  const filters=`<div class="filters" style="margin:0 20px 12px">
      <input type="search" id="telQ" placeholder="Телефон, имя, № заказа, оператор" value="${esc(f.q)}" style="min-width:230px">
      <input type="date" id="telFrom" value="${esc(f.from)}" max="${esc(today)}">
      <input type="date" id="telTo" value="${esc(f.to)}" max="${esc(today)}">
      <button class="btn ghost${isToday?' active':''}" id="telToday" type="button">Сегодня</button>
      <button class="btn ghost${isYest?' active':''}" id="telYest" type="button">Вчера</button>
      <select id="telDir">
        <option value="">Все направления</option>
        ${Object.keys(TEL_DIR_RU).map(k=>`<option value="${k}"${f.dir===k?' selected':''}>${esc(TEL_DIR_RU[k])}</option>`).join('')}
      </select>
      <select id="telStatus">
        <option value="">Все исходы</option>
        <option value="missed"${f.status==='missed'?' selected':''}>пропущенные</option>
        <option value="answered"${f.status==='answered'?' selected':''}>отвеченные</option>
        <option value="busy"${f.status==='busy'?' selected':''}>занято</option>
        <option value="failed"${f.status==='failed'?' selected':''}>не прошёл</option>
      </select>
      ${telSeesAll()?`<select id="telOpF" title="Звонки одного сотрудника">
        <option value="">Все сотрудники</option>
        <option value="-"${f.op==='-'?' selected':''}>— без сотрудника —</option>
        ${(telOps||[]).map(o=>[o.user_id,telUserName(o.user_id),o.extension]).sort((a,b)=>a[1].localeCompare(b[1],'ru'))
          .map(x=>`<option value="${esc(x[0])}"${f.op===x[0]?' selected':''}>${esc(x[1])} · ${esc(x[2])}</option>`).join('')}
      </select>`:''}
      <button class="btn ghost" id="telReset" type="button">Сбросить</button>
      ${isAdmin()?'<button class="btn ghost" id="telWho" type="button" title="Кому показывать звонки всех сотрудников и номера клиентов целиком">👁 Кто видит все звонки и номера</button>':''}
    </div>${telSeesAll()?'':'<div class="hint" style="margin:-4px 20px 12px">Вы видите только свои звонки, номер клиента скрыт — звоните кнопкой. Показывать ли звонки всех сотрудников и номера целиком, решает администратор.</div>'}`;
  return filters+`<div id="telCallsBox">${telCallsTableHtml()}</div>`;
}

function telCallsTableHtml(){
  if(telCalls===null)return '<div class="hint" style="margin:0 20px 14px">Загружаем…</div>';
  if(telCallsErr)return `<div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(telCallsErr)}</div>`;
  const f=telFilters();
  if(!telCalls.length){
    const filtered=!!(f.dir||f.status||f.op||String(f.q||'').trim());
    /* Пусто бывает по трём причинам, и со стороны они неотличимы: всё скрыто фильтрами, за
       эти дни звонков не было, или АТС ещё не подключена и звонков не было НИКОГДА. Третье
       узнаём по счётчику «за сегодня» и по тому, что фильтров нет. */
    return `<div class="empty" style="margin:0 20px 18px">
      <div class="big">${filtered?'По этим фильтрам звонков нет':'Звонков за эти дни нет'}</div>
      ${filtered?'Снимите фильтры кнопкой «Сбросить» или расширьте даты.'
        :'Звонок попадает сюда сам, как только положили трубку. Нажмите «Обновить», если только что звонили.'}
    </div>`;
  }
  const pages=Math.max(1,Math.ceil(telTotal/TEL_PER_PAGE));
  const rows=telCalls.map(c=>{
    const st=TEL_STATUS_RU[c.status]||[c.status||'—','#6b7280'];
    const t=fmtLogTime(c.started_at)||{};
    const kind=TEL_KIND_RU[c.caller_kind]||'';
    // точная причина недозвона — ответ линии оператора связи (callCauseText в js/11)
    const cause=typeof callCauseText==='function'?callCauseText(c):'';
    const who=c.caller_name?esc(c.caller_name):(kind?`<span class="hint" style="margin:0">${esc(kind)}</span>`:'—');
    const p10=String(c.phone10||'').replace(/\D/g,'');
    const tel=telNumCell(p10,c.direction==='in'?c.from_number:c.to_number);
    return `<tr>
      <td data-label="Когда">${esc((t.date||'')+' '+(t.time||''))}</td>
      <td data-label="Направление">${esc(TEL_DIR_RU[c.direction]||c.direction||'—')}</td>
      <td data-label="Номер">${tel}</td>
      <td data-label="Кто">${who}${c.caller_name&&kind?`<div class="hint" style="margin:2px 0 0">${esc(kind)}</div>`:''}</td>
      ${(()=>{const od=telCallOrd[c.id];
        if(!od)return `<td data-label="ID заказа">${c.order_code?esc(c.order_code)+copyBtn(c.order_code):'—'}</td><td data-label="Внешний ID партнёра">—</td>`;
        return `<td data-label="ID заказа"><span class="id-copy"><a href="#" class="tel-ordlink" data-telord="${esc(od.src)}:${esc(od.oid)}" title="Открыть карточку заказа">${esc(od.code||'заказ')}</a>${copyBtn(od.code||'')}</span>${od.src==='orders'?'<div class="hint" style="margin:0">Jyldam</div>':''}</td>
          <td data-label="Внешний ID партнёра">${od.pext?`<span class="id-copy">${esc(od.pext)}${copyBtn(od.pext)}</span>`:'—'}</td>`;})()}
      <td data-label="Оператор">${esc(c.operator_name||(c.queue?'очередь '+c.queue:'—'))}</td>
      <td data-label="Исход"><span style="color:${st[1]}">${esc(st[0])}</span>${c.result_code?`<div class="hint" style="margin:2px 0 0">${esc(c.result_code)}</div>`:''}${cause?`<div class="hint" style="margin:2px 0 0">${esc(cause)}</div>`:''}</td>
      <td data-label="Ждал">${esc(telSec(c.wait_sec))}</td>
      <td data-label="Разговор">${esc(telSec(c.talk_sec))}</td>
      <td data-label="Запись">${c.recording_path?(typeof telRecBtn==='function'?telRecBtn(c.id):'есть'):'—'}</td>
    </tr>`;
  }).join('');
  return `<div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Когда</th><th>Направление</th><th>Номер</th><th>Кто</th><th>ID заказа</th><th>Внешний ID партнёра</th><th>Оператор</th>
      <th>Исход</th><th>Ждал</th><th>Разговор</th><th>Запись</th>
    </tr></thead><tbody>${rows}</tbody></table></div>
    <div class="hist-pager">
      <span class="hint" style="margin:0">Звонков: ${telTotal}</span>
      <span>
        <button class="btn sm ghost" id="telPrev" ${telPage<=1?'disabled':''}>‹ Назад</button>
        <span class="hp-page">Стр. ${telPage} / ${pages}</span>
        <button class="btn sm ghost" id="telNext" ${telPage>=pages?'disabled':''}>Вперёд ›</button>
      </span>
    </div>`;
}

// Перерисовываем ТОЛЬКО таблицу: полная перерисовка уводила бы фокус из поиска на каждой букве.
async function telCallsRedraw(){
  const box=$('telCallsBox');
  if(box)box.innerHTML='<div class="hint" style="margin:0 20px 14px">Загружаем…</div>';
  await telCallsLoad();
  const box2=$('telCallsBox');
  if(box2&&S.tab==='telephony'&&telSub==='calls'){box2.innerHTML=telCallsTableHtml();telCallsBindPager();}
}
function telCallsBindPager(){
  const pages=Math.max(1,Math.ceil(telTotal/TEL_PER_PAGE));
  if($('telPrev'))$('telPrev').onclick=()=>{if(telPage>1){telPage--;telCallsRedraw();}};
  if($('telNext'))$('telNext').onclick=()=>{if(telPage<pages){telPage++;telCallsRedraw();}};
}
let telQTimer=null;
function telCallsBind(){
  const f=telFilters();
  // Любая правка фильтра возвращает на первую страницу: иначе после сужения выборки человек
  // остаётся на пятой, а строк там уже нет.
  const go=()=>{telPage=1;telCallsRedraw();};
  const full=()=>{telPage=1;telCalls=null;telStats=null;telMin=null;renderTelephony();};
  if($('telQ'))$('telQ').oninput=e=>{f.q=e.target.value;clearTimeout(telQTimer);telQTimer=setTimeout(go,350);};
  if($('telFrom'))$('telFrom').onchange=e=>{f.from=e.target.value;full();};
  if($('telTo'))$('telTo').onchange=e=>{f.to=e.target.value;full();};
  if($('telToday'))$('telToday').onclick=()=>{f.from=f.to=localToday();full();};
  if($('telYest'))$('telYest').onclick=()=>{f.from=f.to=localDaysAgo(1);full();};
  if($('telDir'))$('telDir').onchange=e=>{f.dir=e.target.value;go();};
  if($('telStatus'))$('telStatus').onchange=e=>{f.status=e.target.value;go();};
  if($('telOpF'))$('telOpF').onchange=e=>{f.op=e.target.value;go();};
  if($('telReset'))$('telReset').onclick=()=>{telF=null;full();};
  if($('telWho'))$('telWho').onclick=()=>telWhoModal();
  telCallsBindPager();
}

/* КТО ВИДИТ ЧУЖИЕ ЗВОНКИ (решение владельца 05.12.2026). Журнал «Звонки» каждому сотруднику отдаёт только ЕГО
   звонки — те, где оператором записан он сам (правило базы tel_calls_select: tel_calls.operator_id = вошедший).
   Все звонки видят администраторы и те, кому это включено здесь: отметка profiles.tel_all_calls, читает её
   функция базы tel_sees_all_calls(). Счётчики в синей плашке считаются по тем же строкам, что и таблица.
   Звонки без оператора (пропущенные входящие) видят только те, кому открыты все звонки.
   НЕ ЗАТРОНУТО: «История» в карточке заказа по-прежнему показывает все звонки по этому заказу. */
function telSeesAll(){return isAdmin()||!!(S.me&&S.me.tel_all_calls);}
async function telWhoModal(){
  if(!isAdmin())return;
  let people=[];
  try{
    const {data,error}=await sb.from('profiles').select('id,full_name,email,role,role_id,tel_all_calls').order('full_name',{ascending:true});
    if(error)throw error;people=data||[];
  }catch(e){toast('Список сотрудников не загрузился: '+dbErrText(e));return;}
  const roleOf=p=>(S.roles||[]).find(r=>r.id===p.role_id)||null;
  const isAdm=p=>p.role==='admin'||((roleOf(p)||{}).base_type==='admin');
  const canTel=p=>{const r=roleOf(p);return !!(r&&r.perms&&r.perms.telephony&&r.perms.telephony.view);};
  // в списке — те, кому раздел «Телефония» вообще открыт: остальным отметка ничего не даст
  const list=people.filter(p=>isAdm(p)||canTel(p)||p.tel_all_calls);
  const nm=p=>p.full_name||p.email||'—';
  const row=p=>{
    const a=isAdm(p),r=roleOf(p);
    return `<label class="excl-row" data-telwho="${esc((nm(p)+' '+((r&&r.name)||'')).toLowerCase())}"><input type="checkbox" value="${esc(p.id)}" ${a||p.tel_all_calls?'checked':''} ${a?'disabled':''}>
      <span>${esc(nm(p))} <span class="hint" style="margin:0">· ${esc(a?'администратор — видит все всегда':((r&&r.name)||'без роли')+(canTel(p)?'':' · раздел «Звонки» роли не открыт'))}</span></span></label>`;
  };
  const ov=showModal('Кто видит все звонки и номера',`
    <p class="hint" style="margin:0 0 10px">Отмеченные видят в разделе «Звонки» звонки всех сотрудников и номера клиентов целиком. Остальные — только свои звонки, а вместо номера последние 4 цифры и кнопку «Позвонить». В списке те, кому открыт раздел «Телефония».</p>
    <div class="field"><input type="search" id="telWhoQ" placeholder="Поиск по имени или роли"></div>
    <div id="telWhoList" style="max-height:52vh;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:4px 0">
      ${list.length?list.map(row).join(''):'<div class="hint" style="padding:12px">Сотрудников с доступом к разделу «Звонки» нет</div>'}</div>`,
    async()=>{
      const on=[],off=[];
      list.forEach(p=>{
        if(isAdm(p))return;
        const ch=ov.querySelector('#telWhoList input[value="'+p.id+'"]');if(!ch)return;
        if(ch.checked&&!p.tel_all_calls)on.push(p.id);
        if(!ch.checked&&p.tel_all_calls)off.push(p.id);
      });
      if(!on.length&&!off.length)return true;
      try{
        if(on.length){const r=await sb.from('profiles').update({tel_all_calls:true}).in('id',on).select('id');if(r.error)throw r.error;if((r.data||[]).length!==on.length)throw new Error('записалось не всем — нет прав');}
        if(off.length){const r=await sb.from('profiles').update({tel_all_calls:false}).in('id',off).select('id');if(r.error)throw r.error;if((r.data||[]).length!==off.length)throw new Error('записалось не всем — нет прав');}
      }catch(e){toast('Не сохранено: '+dbErrText(e));return false;}
      (S.profiles||[]).forEach(p=>{if(on.includes(p.id))p.tel_all_calls=true;if(off.includes(p.id))p.tel_all_calls=false;});
      logAction('update','profiles',{entity_label:'Звонки: кто видит все звонки — включено '+on.length+', выключено '+off.length,meta:{on,off}});
      toast('Сохранено. Сотрудник увидит изменение после обновления страницы');
      return true;
    },{mid:true});
  const q=ov.querySelector('#telWhoQ');
  if(q)q.oninput=()=>{const v=q.value.trim().toLowerCase();ov.querySelectorAll('#telWhoList [data-telwho]').forEach(l=>{l.style.display=!v||l.dataset.telwho.includes(v)?'':'none';});};
}

/* ---------- Перезвонить ---------- */

/* АВТОПЕРЕЗВОН (12.12.2026, db/188, служба jyldam-recall на станции). Станция сама перезванивает номерам из этого
   списка, когда свободен оператор входящей линии, и соединяет ответившего клиента с ним. Операторам ничего
   нажимать не нужно — достаточно быть на линии. Здесь: включён ли он, жива ли служба, настройки. */
function telRcMin(t){const m=/^(\d{1,2}):(\d{2})/.exec(String(t||''));return m?(+m[1])*60+(+m[2]):0;}
function telRcNowMin(){const d=new Date(nowMs()+5*3600*1000);return d.getUTCHours()*60+d.getUTCMinutes();}   // Астана, UTC+5 круглый год
function telRcHtml(){
  const c=telRc;if(!c)return '';
  const edit=telCanEdit();
  const seen=c.station_seen_at?new Date(c.station_seen_at).getTime():0;
  const alive=seen&&(nowMs()-seen)<90000;
  const tf=String(c.time_from||'').slice(0,5),tt=String(c.time_to||'').slice(0,5);
  const nowM=telRcNowMin(),inHours=nowM>=telRcMin(tf)&&nowM<telRcMin(tt);
  let st;
  if(!c.enabled)st='<b>Автоперезвон выключен</b> — пропущенные ждут, пока оператор перезвонит сам.';
  else if(!seen)st='<b style="color:var(--rust)">Автоперезвон включён, но служба на станции ещё не отмечалась</b> — перезванивать некому.';
  else if(!alive)st=`<b style="color:var(--rust)">Автоперезвон включён, но служба на станции не отвечает с ${esc(fmtDateTime(c.station_seen_at))}</b> — перезвоны стоят.`;
  else if(!inHours)st=`<b>Автоперезвон включён</b>, сейчас вне часов работы — начнёт в ${esc(tf)}.`;
  else st='<b style="color:#15803d">● Автоперезвон работает</b> — станция сама перезванивает и соединяет клиента со свободным оператором входящей линии.';
  const rule=`Перезванивает через ${+c.delay_sec||0} с после пропущенного, до ${+c.max_attempts||0} попыток с перерывом ${+c.retry_min||0} мин, с ${esc(tf)} до ${esc(tt)}; пропущенные старше ${+c.max_age_hours||0} ч не трогает. Когда на входящей линии нет ни одного оператора, очередь ждёт.`;
  return `<div class="tel-rc${c.enabled&&alive&&inHours?' on':''}">
    <div class="tel-rc-t">${st}<div class="hint" style="margin:4px 0 0">${rule}${alive&&c.station_note?' <span style="opacity:.7">· '+esc(String(c.station_note))+'</span>':''}</div></div>
    ${edit?`<div class="tel-rc-b"><button type="button" class="btn sm ${c.enabled?'ghost':'primary'}" id="telRcToggle">${c.enabled?'Выключить':'Включить автоперезвон'}</button><button type="button" class="btn sm ghost" id="telRcCfg">⚙ Настройки</button></div>`:''}
  </div>`;
}
// что автоперезвон уже сделал с этой строкой
function telRcRowHtml(c){
  if(!telRc)return '';
  const n=+c.auto_attempts||0,max=+telRc.max_attempts||0;
  if(c.auto_state==='calling')return '<div class="hint" style="margin:2px 0 0;color:#15803d">автоперезвон: звоним сейчас…</div>';
  if(!n&&!c.auto_result)return '';
  const nx=c.auto_next_at&&n<max&&new Date(c.auto_next_at).getTime()>nowMs()?' · следующая в '+esc(fmtDateTime(c.auto_next_at).slice(-5)):'';
  return `<div class="hint" style="margin:2px 0 0">автоперезвон: попыток ${n}${max?' из '+max:''}${c.auto_result?' · '+esc(String(c.auto_result)):''}${nx}</div>`;
}
async function telRcSave(patch,label){
  const {data,error}=await sb.from('tel_recall_config').update(Object.assign({updated_at:new Date(nowMs()).toISOString(),updated_by_name:telMe()},patch)).eq('id',1).select('*');
  if(error||!data||!data.length){toast(error?telErr(error,'save'):'Не сохранено: нет прав на настройки автоперезвона',5000);return false;}
  telRc=data[0];
  logAction('update','tel_recall_config',{entity_label:label,meta:patch});
  return true;
}
function telRcCfgModal(){
  const c=telRc;if(!c)return;
  const f=(id,l,v,h)=>`<div class="field"><label>${l}</label><input id="${id}" value="${esc(String(v==null?'':v))}" inputmode="numeric">${h?`<div class="hint">${h}</div>`:''}</div>`;
  const ov=showModal('Автоперезвон пропущенным',`
    <div class="hint" style="margin:0 0 12px">Станция сама перезванивает клиентам, которым не ответили на входящей линии, и соединяет их со свободным оператором входящей линии. Один перезвон на одного свободного оператора: клиент не услышит «все заняты».</div>
    <div class="grid2">
      ${f('trc_delay','Через сколько секунд после пропущенного',c.delay_sec,'30–3600. Клиент часто перезванивает сам в первую минуту.')}
      ${f('trc_max','Сколько попыток',c.max_attempts,'1–6. После последней номер уходит из списка с пометкой «не дозвонились».')}
      ${f('trc_retry','Перерыв между попытками, мин',c.retry_min,'1–240')}
      ${f('trc_age','Не перезванивать пропущенным старше, часов',c.max_age_hours,'1–72. Старые остаются в списке — их перезванивают вручную.')}
      <div class="field"><label>Часы перезвона: с</label><input id="trc_from" type="time" value="${esc(String(c.time_from||'09:00').slice(0,5))}"></div>
      <div class="field"><label>до</label><input id="trc_to" type="time" value="${esc(String(c.time_to||'20:00').slice(0,5))}"><div class="hint">По Астане. Вне этих часов очередь ждёт.</div></div>
      ${f('trc_ring','Сколько секунд ждать ответа клиента',c.ring_sec,'10–60')}
      ${f('trc_wrap','Пауза оператору после разговора, сек',c.wrap_sec,'0–120. В это время перезвонов ему нет.')}
      ${f('trc_lines','Не больше перезвонов одновременно',c.max_lines,'1–10')}
    </div>`,
    async()=>{
      const num=(id,lo,hi,name)=>{const v=parseInt(String(ov.querySelector('#'+id).value).trim(),10);if(!(v>=lo&&v<=hi)){toast(name+': число от '+lo+' до '+hi);ov.querySelector('#'+id).focus();return null;}return v;};
      const delay=num('trc_delay',30,3600,'Задержка');if(delay==null)return false;
      const max=num('trc_max',1,6,'Попыток');if(max==null)return false;
      const retry=num('trc_retry',1,240,'Перерыв');if(retry==null)return false;
      const age=num('trc_age',1,72,'Возраст пропущенного');if(age==null)return false;
      const ring=num('trc_ring',10,60,'Ожидание ответа');if(ring==null)return false;
      const wrap=num('trc_wrap',0,120,'Пауза оператору');if(wrap==null)return false;
      const lines=num('trc_lines',1,10,'Перезвонов одновременно');if(lines==null)return false;
      const tf=ov.querySelector('#trc_from').value,tt=ov.querySelector('#trc_to').value;
      if(!/^\d{2}:\d{2}$/.test(tf)||!/^\d{2}:\d{2}$/.test(tt)||telRcMin(tt)<=telRcMin(tf)){toast('Часы перезвона: «до» должно быть позже «с»');return false;}
      if(!await telRcSave({delay_sec:delay,max_attempts:max,retry_min:retry,max_age_hours:age,ring_sec:ring,wrap_sec:wrap,max_lines:lines,time_from:tf,time_to:tt},'Звонки: настройки автоперезвона'))return false;
      toast('Сохранено. Станция подхватит настройки в течение 10 секунд');
      if(S.tab==='telephony')renderTelephony();
      return true;
    },{mid:true});
}
function telCbsHtml(){
  if(telCbs===null)return '<div class="hint" style="margin:0 20px 14px">Загружаем…</div>';
  if(telCbsErr)return `<div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(telCbsErr)}</div>`;
  if(!telCbs.length)return telRcHtml()+`<div class="empty" style="margin:0 20px 18px"><div class="big">Перезванивать некому</div>
    Сюда сам встаёт каждый пропущенный входящий звонок и сам уходит, когда на этот номер перезвонили.</div>`;
  const now=nowMs();
  const edit=telCanEdit();
  // Один номер — одна строка: сколько раз звонил и когда в последний раз. Строка уходит сама,
  // когда с этим номером состоялся разговор (триггер базы tel_calls_callback_auto, db/139).
  return telRcHtml()+`<div class="hint" style="margin:0 20px 10px">Пропущенные входящие. Оператор перезвонил на номер — он уходит из списка сам, дозвонился или нет; «✓ Перезвонили» убирает вручную, без звонка.</div>
    <div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Перезвонить до</th><th>Номер</th><th>Кто</th><th>Звонил</th><th></th>
    </tr></thead><tbody>${telCbs.map(c=>{
      const late=new Date(c.due_at).getTime()<now;
      const p10=String(c.phone10||'').replace(/\D/g,'');
      const n=+c.missed_count||1;
      const ord=c.order_code?`<div style="margin-top:2px"><button type="button" class="btn sm ghost" data-telcbord="${esc(p10)}" title="Открыть заказ этого клиента">заказ ${esc(c.order_code)}</button></div>`:'';
      return `<tr>
        <td data-label="Перезвонить до"><span style="${late?'color:#dc2626;font-weight:600':''}">${esc(fmtDateTime(c.due_at))}</span>${late?'<div class="hint" style="margin:2px 0 0;color:#dc2626">просрочено</div>':''}</td>
        <td data-label="Номер">${telNumCell(p10)}</td>
        <td data-label="Кто">${esc(c.caller_name||'—')}${ord}</td>
        <td data-label="Звонил">${n>1?`<b>${n} ${n%10>=2&&n%10<=4&&(n%100<10||n%100>=20)?'раза':'раз'}</b>`:'1 раз'}<div class="hint" style="margin:2px 0 0">последний — ${esc(fmtDateTime(c.last_call_at||c.created_at))}</div>${telRcRowHtml(c)}</td>
        <td data-label="">${edit?`<button class="btn sm ghost" data-telcb="${esc(String(c.id))}">✓ Перезвонили</button>`:''}</td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}
function telCbsBind(){
  if($('telRcCfg'))$('telRcCfg').onclick=telRcCfgModal;
  if($('telRcToggle'))$('telRcToggle').onclick=async()=>{
    const on=!(telRc&&telRc.enabled);
    if(on){
      const fresh=(telCbs||[]).filter(c=>(nowMs()-new Date(c.last_call_at||c.created_at).getTime())<(+telRc.max_age_hours||12)*3600*1000).length;
      if(!confirm('Включить автоперезвон?\n\nСтанция начнёт сама перезванивать пропущенным и соединять клиентов со свободными операторами входящей линии.'+(fresh?'\n\nСейчас в списке свежих пропущенных: '+fresh+' — она пойдёт по ним, начиная с самых новых.':'')))return;
    }
    $('telRcToggle').disabled=true;
    if(await telRcSave({enabled:on},'Звонки: автоперезвон '+(on?'включён':'выключен')))toast(on?'Автоперезвон включён':'Автоперезвон выключен');
    if(S.tab==='telephony')renderTelephony();
  };
  // «заказ N» — карточка самого свежего заказа этого номера (CPA или «Заказы»), как при входящем звонке
  $('main').querySelectorAll('[data-telcbord]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    let rows=null;
    try{const r=await sb.rpc('tel_incoming_orders',{p_phone:b.dataset.telcbord});if(!r.error)rows=r.data;}catch(e){}
    b.disabled=false;
    if(!rows||!rows.length){toast('Заказ по этому номеру не нашёлся',4000);return;}
    rows.sort((x,y)=>String(y.created_at||'').localeCompare(String(x.created_at||'')));
    if(typeof cdAnyGo==='function')cdAnyGo(rows[0]);
  });
  $('main').querySelectorAll('[data-telcb]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    const {error}=await sb.from('tel_callbacks')
      .update({status:'done',done_at:new Date(nowMs()).toISOString(),done_by_name:telMe()}).eq('id',b.dataset.telcb);
    if(error){b.disabled=false;toast(telErr(error,'save'),5000);return;}
    telCbs=(telCbs||[]).filter(x=>String(x.id)!==b.dataset.telcb);
    renderTelephony();
  });
}

/* ---------- Сводка линии по дням (12.12.2026, tel_line_summary, db/188) ---------- */
/* Сколько входящих пропущено, скольким перезвонили и за сколько минут, сколько рабочего времени на входящей линии
   был хотя бы один оператор и кто сколько часов провёл на линии. Только тем, кто видит все звонки. Время «на линии»
   копит станция (служба jyldam-presence → tel_ops_station) — оно есть только с дня, когда учёт включили. */
function telHm(sec){sec=Math.max(0,Math.round(+sec||0));const h=Math.floor(sec/3600),m=Math.round((sec%3600)/60);return h?h+' ч '+(m<10?'0':'')+m+' мин':m+' мин';}
function telSumHtml(){
  if(telSum===null)return '<div class="hint" style="margin:0 20px 14px">Считаем…</div>';
  if(telSumErr)return `<div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(telSumErr)}</div>`;
  const days=telSum.days||[],since=String(telSum.presence_since||'');
  const per=`<div class="filters" style="margin:0 20px 12px">${[7,14,30].map(n=>`<button type="button" class="btn ghost${telSumDays===n?' active':''}" data-telsumd="${n}">${n} дней</button>`).join('')}</div>`;
  const pct=(a,b)=>b>0?Math.round(a*100/b)+' %':'—';
  const sum=k=>days.reduce((a,d)=>a+(+d[k]||0),0);
  const dayRow=d=>{
    const hasCov=since&&String(d.day)>=since&&d.covered_sec!=null;
    const cov=hasCov?`<b>${pct(Math.min(+d.covered_sec||0,+d.work_sec||0),+d.work_sec||0)}</b><div class="hint" style="margin:2px 0 0">${telHm(d.covered_sec)} из ${telHm(d.work_sec)}</div>`:'<span class="hint" style="margin:0">учёта ещё не было</span>';
    const called=(+d.by_recall||0)+(+d.by_operator||0);
    return `<tr class="${telSumDay===String(d.day)?'tel-sum-pick':''}" data-telsumday="${esc(String(d.day))}" style="cursor:pointer" title="Показать операторов за этот день">
      <td data-label="День"><b>${esc(fmtDate(d.day))}</b></td>
      <td data-label="Входящих">${+d.in_total||0}</td>
      <td data-label="Ответили">${+d.in_answered||0}<div class="hint" style="margin:2px 0 0">${pct(+d.in_answered||0,+d.in_total||0)}</div></td>
      <td data-label="Пропущено"><b style="${(+d.in_missed||0)?'color:#dc2626':''}">${+d.in_missed||0}</b><div class="hint" style="margin:2px 0 0">номеров: ${+d.missed_numbers||0}</div></td>
      <td data-label="Перезвонили"><b>${called}</b> из ${+d.cb_total||0}<div class="hint" style="margin:2px 0 0">автоматом ${+d.by_recall||0} · оператор ${+d.by_operator||0}</div></td>
      <td data-label="Клиент дозвонился сам">${+d.by_client||0}</td>
      <td data-label="Не дозвонились">${+d.by_noans||0}${(+d.by_other||0)?`<div class="hint" style="margin:2px 0 0">убрано вручную: ${+d.by_other}</div>`:''}</td>
      <td data-label="Ждут перезвона"><b style="${(+d.still_open||0)?'color:#dc2626':''}">${+d.still_open||0}</b></td>
      <td data-label="Перезвон через">${d.med_min==null?'—':(+d.med_min)+' мин'}</td>
      <td data-label="Линия на связи">${cov}</td>
    </tr>`;
  };
  const calledAll=sum('by_recall')+sum('by_operator');
  const daysTbl=`<div class="table-scroll"><table class="resp-table tel-sum"><thead><tr>
      <th>День</th><th>Входящих</th><th>Ответили</th><th>Пропущено</th><th>Перезвонили</th><th>Клиент дозвонился сам</th><th>Не дозвонились</th><th>Ждут перезвона</th><th>Перезвон через</th><th>Линия на связи</th>
    </tr></thead><tbody>${days.map(dayRow).join('')}</tbody>
    <tfoot><tr class="ft-total"><td data-label="">Итого</td><td data-label="Входящих">${sum('in_total')}</td><td data-label="Ответили">${sum('in_answered')} · ${pct(sum('in_answered'),sum('in_total'))}</td>
      <td data-label="Пропущено">${sum('in_missed')}</td><td data-label="Перезвонили">${calledAll} из ${sum('cb_total')}</td><td data-label="Клиент сам">${sum('by_client')}</td>
      <td data-label="Не дозвонились">${sum('by_noans')}</td><td data-label="Ждут">${sum('still_open')}</td><td data-label=""></td><td data-label=""></td></tr></tfoot></table></div>`;
  // операторы: за выбранный день или суммой за период
  const by={};
  (telSum.ops||[]).forEach(o=>{
    if(telSumDay&&String(o.day)!==telSumDay)return;
    const k=o.user_id;const x=by[k]||(by[k]={name:o.name,role:o.role,ext:o.ext,inbound:!!o.inbound,online:0,in_ans:0,recall:0,out_ans:0,out_noans:0,talk:0,days:0,first:null,last:null});
    x.online+=+o.online_sec||0;x.in_ans+=+o.in_ans||0;x.recall+=+o.recall||0;x.out_ans+=+o.out_ans||0;x.out_noans+=+o.out_noans||0;x.talk+=+o.talk_sec||0;
    if((+o.online_sec||0)>0)x.days++;
    if(o.first_at&&(!x.first||o.first_at<x.first))x.first=o.first_at;
    if(o.last_at&&(!x.last||o.last_at>x.last))x.last=o.last_at;
  });
  const ops=Object.values(by).filter(x=>x.online||x.in_ans||x.recall||x.out_ans||x.out_noans).sort((a,b)=>(b.inbound-a.inbound)||(b.online-a.online)||(b.in_ans+b.out_ans-a.in_ans-a.out_ans));
  const opRow=x=>`<tr>
      <td data-label="Оператор"><b>${esc(x.name||'—')}</b>${x.ext?` <span class="hint" style="margin:0">· ${esc(String(x.ext))}</span>`:''}<div class="hint" style="margin:2px 0 0">${esc(x.role||'')}${x.inbound?' · входящая линия':''}</div></td>
      <td data-label="На линии"><b>${x.online?telHm(x.online):'—'}</b>${telSumDay&&x.first?`<div class="hint" style="margin:2px 0 0">${esc(fmtDateTime(x.first).slice(-5))} – ${esc(fmtDateTime(x.last).slice(-5))}</div>`:(!telSumDay&&x.days?`<div class="hint" style="margin:2px 0 0">дней: ${x.days}</div>`:'')}</td>
      <td data-label="Принял входящих">${x.in_ans}</td>
      <td data-label="Перезвонов автоматом">${x.recall}</td>
      <td data-label="Сам звонил: разговоров">${x.out_ans}<div class="hint" style="margin:2px 0 0">недозвонов: ${x.out_noans}</div></td>
      <td data-label="В разговоре">${x.talk?telHm(x.talk):'—'}</td>
    </tr>`;
  const opsTbl=ops.length?`<div class="table-scroll"><table class="resp-table"><thead><tr><th>Оператор</th><th>На линии</th><th>Принял входящих</th><th>Перезвонов автоматом</th><th>Сам звонил</th><th>В разговоре</th></tr></thead><tbody>${ops.map(opRow).join('')}</tbody></table></div>`
    :'<div class="hint" style="margin:0 20px 14px">За это время у операторов нет ни звонков, ни времени на линии.</div>';
  return per+`<div class="hint" style="margin:0 20px 10px">Входящая линия по дням. «Перезвонили» — номера из «Перезвонить», с которыми после пропущенного состоялся разговор (станция сама или оператор); «Перезвон через» — обычное время от пропущенного до разговора. «Линия на связи» — какую часть рабочих часов (${esc(String(telSum.time_from||''))}–${esc(String(telSum.time_to||''))}) на входящей линии был хотя бы один оператор${since?'; учёт времени на линии идёт с '+esc(fmtDate(since)):''}. Нажмите на день — ниже операторы за этот день.</div>
    ${daysTbl}
    <h3 style="margin:22px 20px 8px;font-size:15px">Операторы · ${telSumDay?esc(fmtDate(telSumDay))+' <button type="button" class="btn sm ghost" id="telSumAll" style="margin-left:8px">за весь период</button>':'за '+telSumDays+' дней'}</h3>
    ${opsTbl}`;
}
function telSumBind(){
  $('main').querySelectorAll('[data-telsumd]').forEach(b=>b.onclick=()=>{telSumDays=+b.dataset.telsumd;telSumDay='';telSum=null;renderTelephony();});
  $('main').querySelectorAll('[data-telsumday]').forEach(r=>r.onclick=()=>{telSumDay=telSumDay===r.dataset.telsumday?'':r.dataset.telsumday;renderTelephony();});
  if($('telSumAll'))$('telSumAll').onclick=()=>{telSumDay='';renderTelephony();};
}

/* ---------- Операторы ---------- */

/* КТО НА ЛИНИИ. Состояние внутренних номеров раз в 10 секунд сообщает СТАНЦИЯ (служба jyldam-presence на сервере
   АТС → функция базы tel_ops_station): зарегистрирован и свободен — «на линии», в разговоре — «разговаривает».
   Отметка старше TEL_OP_STALE_MS считается «не в сети» (оператор ушёл с линии или служба замолчала).
   Список на экране перечитывается сам раз в 20 секунд, пока открыта вкладка «Операторы». */
const TEL_OP_STALE_MS=150000;
let telOpQ='', telOpSt='';
function telOpEff(o){
  const seen=o.seen_at?new Date(o.seen_at).getTime():0;
  if(!seen||nowMs()-seen>TEL_OP_STALE_MS)return 'offline';
  return o.status==='talking'?'talking':(o.status==='online'?'online':'offline');
}
function telOpsFiltered(){
  const q=String(telOpQ||'').trim().toLowerCase().replace(/ё/g,'е');
  return (telOps||[]).filter(o=>{
    const st=telOpEff(o);
    if(telOpSt==='on'&&st==='offline')return false;
    if(telOpSt==='off'&&st!=='offline')return false;
    if(!q)return true;
    return (telUserName(o.user_id)+' '+telUserPos(o.user_id)+' '+o.extension).toLowerCase().replace(/ё/g,'е').includes(q);
  });
}
function telOpsListHtml(){
  const canEd=telOpCan('edit');
  const list=telOpsFiltered();
  const on=(telOps||[]).filter(o=>telOpEff(o)!=='offline').length;
  const sum=`<div class="hint" style="margin:0 20px 10px">На линии сейчас: <b style="color:${on?'#16a34a':'#6b7280'}">${on}</b> из ${(telOps||[]).length}. Это сообщает сама станция: «на линии» — у сотрудника в разделе «Звонки» нажато «Выйти на линию» (кнопка телефона справа внизу). Вход в CRM сам по себе на линию не выводит.</div>`;
  if(!list.length)return sum+'<div class="hint" style="margin:0 20px 16px">По этому отбору операторов нет.</div>';
  return sum+`<div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Внутр. номер</th><th>Сотрудник</th><th>Должность</th><th>Очереди</th><th>Звонки в браузере</th><th>Сейчас</th><th></th>
    </tr></thead><tbody>${list.map(o=>{
      const eff=telOpEff(o),st=TEL_OP_RU[eff]||[eff,'#6b7280'];
      const t=o.status_changed_at?fmtLogTime(o.status_changed_at):null;
      const since=eff!=='offline'&&t&&t.time?`<div class="hint" style="margin:2px 0 0">с ${esc(t.time)}</div>`
        :(o.seen_at?`<div class="hint" style="margin:2px 0 0">был(а) на линии ${esc(fmtDateTime(o.seen_at))}</div>`
          :'<div class="hint" style="margin:2px 0 0">на линию ещё не выходил(а)</div>');
      return `<tr>
        <td data-label="Внутр. номер"><b>${esc(o.extension)}</b></td>
        <td data-label="Сотрудник">${esc(telUserName(o.user_id))}${o.dial_off?'<div class="hint" style="margin:2px 0 0">обзвон выключен</div>':''}</td>
        <td data-label="Должность">${telUserPos(o.user_id)?esc(telUserPos(o.user_id)):'<span class="hint">—</span>'}</td>
        <td data-label="Очереди">${esc((o.queues||[]).join(', ')||'—')}</td>
        <td data-label="Звонки в браузере">${o.webrtc_enabled?'да':'нет'}</td>
        <td data-label="Сейчас"><span style="color:${st[1]};font-weight:${eff==='offline'?400:600}">${eff==='offline'?'':'● '}${esc(st[0])}</span>${since}</td>
        <td data-label="">${canEd?`<button class="btn sm ghost" data-telop="${esc(o.user_id)}">Изменить</button>`:''}</td>
      </tr>`;
    }).join('')}</tbody></table></div>`;
}
function telOpsHtml(){
  if(telOps===null)return '<div class="hint" style="margin:0 20px 14px">Загружаем…</div>';
  if(telOpsErr)return `<div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(telOpsErr)}</div>`;
  const canAdd=telOpCan('create');
  const head=`<div class="filters" style="margin:0 20px 12px">
      ${canAdd?'<button class="btn primary" id="telOpAdd" type="button">＋ Добавить оператора</button>':''}
      <input type="search" id="telOpQ" placeholder="Поиск: сотрудник или внутренний номер" value="${esc(telOpQ)}" style="min-width:230px">
      <select id="telOpSt">
        <option value="">Все операторы</option>
        <option value="on"${telOpSt==='on'?' selected':''}>на линии</option>
        <option value="off"${telOpSt==='off'?' selected':''}>не в сети</option>
      </select>
      <span class="hint" style="margin:0">Внутренний номер — это то, чем сотрудник принимает звонки. Пароль к нему в CRM не хранится.</span>
    </div>`;
  if(!telOps.length)return head+`<div class="empty" style="margin:0 20px 18px"><div class="big">Операторов пока нет</div>
    Добавьте сотрудников, которые будут отвечать на звонки, и дайте каждому внутренний номер — по этому списку настраивается сервер.</div>`;
  return head+`<div id="telOpsList">${telOpsListHtml()}</div>`;
}

// Следующий свободный внутренний номер, начиная со 101: подставляем, чтобы не считать глазами.
function telNextExt(){
  const used=new Set((telOps||[]).map(o=>String(o.extension)));
  for(let n=101;n<200;n++)if(!used.has(String(n)))return String(n);
  return '';
}

function telOpModal(userId){
  const cur=userId?(telOps||[]).find(o=>o.user_id===userId):null;
  const taken=new Set((telOps||[]).map(o=>o.user_id));
  const staff=[...telStaffList()].filter(p=>cur?p.id===cur.user_id:!taken.has(p.id))
    .sort((a,b)=>(a.full_name||a.email||'').localeCompare(b.full_name||b.email||'','ru'));
  if(!cur&&!staff.length){
    toast(telStaffList().length?'Все сотрудники уже добавлены в операторы':'Список сотрудников не загрузился — обновите страницу',5000);
    return;
  }
  const body=`
    <div class="field"><label>Сотрудник *</label>
      ${cur?'':'<input type="search" id="telOpUserQ" placeholder="Поиск: начните писать имя" autocomplete="off" style="margin-bottom:6px"><div class="hint" id="telOpUserN" style="margin:-2px 0 6px"></div>'}
      <select id="telOpUser" ${cur?'disabled':''}>
        ${cur?'':'<option value="">— выберите —</option>'}
        ${staff.map(p=>`<option value="${esc(p.id)}"${cur&&cur.user_id===p.id?' selected':''}>${esc(p.full_name||p.email||'—')}</option>`).join('')}
      </select></div>
    <div class="field"><label>Внутренний номер *</label>
      <input id="telOpExt" inputmode="numeric" maxlength="3" value="${esc(cur?cur.extension:telNextExt())}">
      <div class="hint">От 100 до 199, например 101. У каждого сотрудника свой.</div></div>
    <div class="field"><label>Очереди</label>
      <input id="telOpQueues" value="${esc(cur?(cur.queues||[]).join(', '):'')}" placeholder="например: logist, manager">
      <div class="hint">Через запятую. Названия очередей появятся, когда настроим сервер, — пока можно оставить пустым.</div></div>
    <label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="telOpWeb" ${!cur||cur.webrtc_enabled?'checked':''}> Принимает звонки прямо в CRM <span class="pom-paidhint">(в браузере, без отдельного телефона)</span></label>
    <label class="pom-paid" style="margin-top:8px"><input type="checkbox" id="telOpDialOff" ${cur&&cur.dial_off?'checked':''}> Не получает звонки обзвона <span class="pom-paidhint">(предиктивный обзвон этому оператору не звонит; свои звонки клиентам работают)</span></label>
    ${cur&&telOpCan('delete')?'<div class="field"><button class="btn ghost" id="telOpDel" type="button" style="color:#dc2626">Убрать из операторов</button></div>':''}`;
  const ov=showModal(cur?'Оператор':'Новый оператор',body,async()=>{
    const uid=cur?cur.user_id:$('telOpUser').value;
    const ext=String($('telOpExt').value||'').trim();
    if(!uid){toast('Выберите сотрудника');return false;}
    // АТС принимает только 100–199: так написан её план набора (_1XX) и проверка в jyldam-ext.
    if(!/^1\d\d$/.test(ext)){toast('Внутренний номер — от 100 до 199');return false;}
    // Проверяем занятость здесь же: отказ базы по уникальности объяснил бы хуже.
    const clash=(telOps||[]).find(o=>String(o.extension)===ext&&o.user_id!==uid);
    if(clash){toast('Номер '+ext+' уже у сотрудника: '+telUserName(clash.user_id),5000);return false;}
    const queues=String($('telOpQueues').value||'').split(',').map(s=>s.trim()).filter(Boolean);
    // dial_off (08.12.2026): оператор роли обзвона, которому обзвон не нужен, — станция его не берёт (cpa_dial_station).
    const row={extension:ext,queues,webrtc_enabled:$('telOpWeb').checked,dial_off:!!($('telOpDialOff')&&$('telOpDialOff').checked)};
    const res=cur
      ? await sb.from('tel_operators').update(row).eq('user_id',uid)
      : await sb.from('tel_operators').insert(Object.assign({user_id:uid},row));
    if(res.error){toast(telErr(res.error,'op'),5000);return false;}
    await telOpsLoad();
    telSetRerender();
    // Добавили в операторы себя — кнопка телефона должна появиться сразу, без перезагрузки.
    if(uid===(S.me&&S.me.id)&&typeof sfBoot==='function')sfBoot();
  });
  // Поиск сотрудника: поле перебирает варианты списка, сам список остаётся источником выбора.
  const uq=ov.querySelector('#telOpUserQ'),usel=ov.querySelector('#telOpUser');
  if(uq&&usel){
    const all=staff.map(p=>({id:p.id,name:p.full_name||p.email||'—'}));
    const fill=()=>{
      const words=uq.value.toLowerCase().replace(/ё/g,'е').split(/\s+/).filter(Boolean);
      const hit=all.filter(x=>{const n=x.name.toLowerCase().replace(/ё/g,'е');return words.every(w=>n.includes(w));});
      const keep=usel.value;
      usel.innerHTML='<option value="">— выберите —</option>'+hit.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
      if(hit.length===1)usel.value=hit[0].id;
      else if(hit.some(x=>x.id===keep))usel.value=keep;
      const n=ov.querySelector('#telOpUserN');
      if(n)n.textContent=words.length?(hit.length?'найдено '+hit.length+' из '+all.length:'никого не нашли — очистите поиск'):'';
    };
    uq.oninput=fill;
    // Enter в поиске уводит в список, а не сохраняет окно на полпути
    uq.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();usel.focus();}};
    setTimeout(()=>{try{uq.focus();}catch(e){}},50);
  }
  const del=ov.querySelector('#telOpDel');
  if(del)del.onclick=async()=>{
    if(!confirm('Убрать '+telUserName(cur.user_id)+' из операторов? Внутренний номер '+cur.extension+' освободится. История его звонков останется.'))return;
    const {error}=await sb.from('tel_operators').delete().eq('user_id',cur.user_id);
    if(error){toast(telErr(error,'op'),5000);return;}
    ov.remove();
    if(typeof syncModalOpenClass==='function')syncModalOpenClass();
    await telOpsLoad();
    telSetRerender();
  };
}
function telOpsBindRows(){
  $('main').querySelectorAll('[data-telop]').forEach(b=>b.onclick=()=>telOpModal(b.dataset.telop));
}
function telOpsRedrawList(){
  const box=$('telOpsList');if(!box)return;
  box.innerHTML=telOpsListHtml();telOpsBindRows();
}
let telOpsTimer=null;
function telOpsBind(){
  if($('telOpAdd'))$('telOpAdd').onclick=()=>telOpModal(null);
  // поиск и отбор перерисовывают только список — курсор остаётся в поле
  if($('telOpQ'))$('telOpQ').oninput=e=>{telOpQ=e.target.value;telOpsRedrawList();};
  if($('telOpSt'))$('telOpSt').onchange=e=>{telOpSt=e.target.value;telOpsRedrawList();};
  telOpsBindRows();
  // Один таймер на всё время работы: заводится один раз и сам проверяет, открыта ли вкладка «Операторы».
  if(!telOpsTimer)telOpsTimer=setInterval(async()=>{
    if(!telSetOn('tel_ops')||document.hidden||telOps===null||telLoading.ops)return;
    if(document.querySelector('.overlay .modal'))return;
    await telOnce('ops',telOpsLoad);
    if(telSetOn('tel_ops'))telOpsRedrawList();
  },20000);
}

/* ---------- Чёрный список ---------- */

function telBlackHtml(){
  if(telBlack===null)return '<div class="hint" style="margin:0 20px 14px">Загружаем…</div>';
  if(telBlackErr)return `<div class="hint" style="margin:0 20px 14px;color:var(--rust)">${esc(telBlackErr)}</div>`;
  const edit=telCanEdit();
  const head=`<div class="filters" style="margin:0 20px 12px">
      ${edit?'<button class="btn primary" id="telBlAdd" type="button">＋ Добавить номер</button>':''}
      <span class="hint" style="margin:0">Звонки с этих номеров сервер не будет ставить в очередь к операторам.</span>
    </div>`;
  if(!telBlack.length)return head+'<div class="empty" style="margin:0 20px 18px"><div class="big">Список пуст</div></div>';
  return head+`<div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Номер</th><th>Причина</th><th>Кто добавил</th><th>Когда</th><th></th>
    </tr></thead><tbody>${telBlack.map(b=>`<tr>
      <td data-label="Номер">${esc(telPhone(b.phone10))}</td>
      <td data-label="Причина">${esc(b.reason||'—')}</td>
      <td data-label="Кто добавил">${esc(b.created_by_name||'—')}</td>
      <td data-label="Когда">${esc(fmtDateTime(b.created_at))}</td>
      <td data-label="">${edit?`<button class="btn sm ghost" data-telbl="${esc(b.phone10)}">Убрать</button>`:''}</td>
    </tr>`).join('')}</tbody></table></div>`;
}
function telBlackBind(){
  if($('telBlAdd'))$('telBlAdd').onclick=()=>{
    showModal('Номер в чёрный список',`
      <div class="field"><label>Телефон *</label><input id="telBlPhone" inputmode="tel" placeholder="+7 7XX XXX XX XX"></div>
      <div class="field"><label>Причина</label><input id="telBlReason" maxlength="200" placeholder="например: спам, реклама"></div>`,
    async()=>{
      // Годность номера проверяем строго: цифр должно быть ровно 10 или 11, иначе обрезка
      // дала бы правдоподобный, но чужой номер (тот же довод, что у ketPhoneProblem).
      const d=String($('telBlPhone').value||'').replace(/\D/g,'');
      if(!(d.length===10||(d.length===11&&(d[0]==='7'||d[0]==='8')))){toast('Номер — 10 или 11 цифр');return false;}
      const {error}=await sb.from('tel_blacklist').insert({phone10:d.slice(-10),
        reason:String($('telBlReason').value||'').trim()||null,created_by_name:telMe()});
      if(error){toast(telErr(error,'save'),5000);return false;}
      await telBlackLoad();
      telSetRerender();
    },{saveLabel:'Добавить'});
  };
  $('main').querySelectorAll('[data-telbl]').forEach(b=>b.onclick=async()=>{
    if(!confirm('Убрать '+telPhone(b.dataset.telbl)+' из чёрного списка?'))return;
    b.disabled=true;
    const {error}=await sb.from('tel_blacklist').delete().eq('phone10',b.dataset.telbl);
    if(error){b.disabled=false;toast(telErr(error,'save'),5000);return;}
    telBlack=(telBlack||[]).filter(x=>x.phone10!==b.dataset.telbl);
    telSetRerender();
  });
}

/* ---------- Экран ---------- */

function telBodyHtml(){
  if(telSub==='callbacks')return telCbsHtml();
  if(telSub==='summary')return telSumHtml();
  if(telSub==='minutes')return telMinHtml();
  return telCallsHtml();
}

/* «ОПЕРАТОРЫ» И «ЧЁРНЫЙ СПИСОК» — В «НАСТРОЙКАХ» (07.12.2026, просьба владельца). В разделе «Звонки»
   остались журнал и «Перезвонить». Пункты «Настройки» → «Звонки» рисуют те же telOpsHtml / telBlackHtml
   в #dirContent; права прежние — по модулю telephony (а не «Справочники»): пункт «Настройки» в меню и эта
   группа видны тем, кому открыт раздел «Звонки», даже без права на справочники (js/02, js/12). */
function telSetOn(dir){return S.tab==='settings'&&S.dir===dir&&!!$('dirContent');}
function telSetRerender(){
  if(telSetOn('tel_ops'))renderTelOpsSettings();
  else if(telSetOn('tel_black'))renderTelBlackSettings();
}
function telSetShell(title,count,body){
  return `<div class="panel"><div class="panel-head"><h2>${esc(title)}</h2>${count!=null?`<span class="count">${count}</span>`:''}</div><div style="padding-top:16px">${body}</div></div>`;
}
function renderTelOpsSettings(){
  const box=$('dirContent');if(!box)return;
  if(!canMod('telephony')){box.innerHTML='<div class="panel"><div class="empty">Раздел доступен тем, кому выдано право «Звонки» в «Сотрудники» → «Роли и права».</div></div>';return;}
  box.innerHTML=telSetShell('Операторы',telOps?telOps.length:null,telOpsHtml());
  telOpsBind();
  if(telOps===null&&!telLoading.ops)telOnce('ops',telOpsLoad).then(()=>{if(telSetOn('tel_ops'))renderTelOpsSettings();});
}
function renderTelBlackSettings(){
  const box=$('dirContent');if(!box)return;
  if(!canMod('telephony')){box.innerHTML='<div class="panel"><div class="empty">Раздел доступен тем, кому выдано право «Звонки» в «Сотрудники» → «Роли и права».</div></div>';return;}
  box.innerHTML=telSetShell('Чёрный список',telBlack?telBlack.length:null,telBlackHtml());
  telBlackBind();
  if(telBlack===null&&!telLoading.black)telOnce('black',telBlackLoad).then(()=>{if(telSetOn('tel_black'))renderTelBlackSettings();});
}

async function telReload(){
  if(telBusy)return;
  telBusy=true;
  try{
    const jobs=[telStatsLoad(),telCbsLoad()];
    if(telSub==='calls')jobs.push(telCallsLoad());
    if(telSub==='summary')jobs.push(telSumLoad());
    if(telSub==='minutes')jobs.push(telMinLoad());
    await Promise.all(jobs);
  }finally{telBusy=false;}
  if(S.tab==='telephony')renderTelephony();
}

function renderTelephony(){
  if(!canMod('telephony')){
    $('main').innerHTML='<div class="empty"><div class="big">Нет доступа к этому разделу</div>Право выдаётся в «Сотрудники» → «Роли и права», столбец «Звонки».</div>';
    return;
  }
  // «Операторы» и «Чёрный список» с 07.12.2026 — в «Настройках» → «Звонки» (renderTelOpsSettings, renderTelBlackSettings).
  const subs=[['calls','Журнал'],['callbacks','Перезвонить']];
  if(telSeesAll())subs.push(['summary','Сводка линии']);   // сводку видят те, кому открыты все звонки
  if(isAdmin())subs.push(['minutes','Минуты сотрудников']);   // счётчик минут для сверки с оператором связи (14.12.2026)
  if(!subs.some(x=>x[0]===telSub))telSub='calls';
  const st=telStats;
  // «Ждут перезвона» стоит на самой вкладке, а не пятым числом в плашке: пять чисел на
  // телефоне вылезают за край экрана (замерено на 375 px).
  const cbN=telCbs?telCbs.length:null;
  $('main').innerHTML=moduleHead({
      title:'Звонки',
      actions:'<button class="btn ghost" id="telReload" type="button">🔄 Обновить</button>',
      ...(telSub==='minutes'?telMinHead():{hero:{k:telPeriodLabel(),v:st?st.all:'—'},
      stats:[
        {k:'пропущено',v:st?st.missed:'—'},
        {k:'входящих',v:st?st.inc:'—'},
        {k:'исходящих',v:st?st.out:'—'},
        {k:'звонил робот',v:st?st.robot:'—'},
      ]})})+`
    <div class="filters wam-tabs" style="margin-bottom:14px">
      ${subs.map(([k,l])=>`<button class="btn ghost${telSub===k?' active':''}" data-telsub="${k}">${esc(l)}${k==='callbacks'&&cbN?` · ${cbN}`:''}</button>`).join('')}
    </div>
    <div class="panel"><div style="padding-top:16px">${telBodyHtml()}</div></div>`;

  $('main').querySelectorAll('[data-telsub]').forEach(b=>b.onclick=()=>{telSub=b.dataset.telsub;renderTelephony();});
  if($('telReload'))$('telReload').onclick=async()=>{
    const b=$('telReload');b.disabled=true;
    await telReload();
  };
  if(telSub==='calls')telCallsBind();
  else if(telSub==='summary')telSumBind();
  else if(telSub==='minutes')telMinBind();
  else telCbsBind();

  /* Первая загрузка — лениво и только по заходу в раздел: складу и курьерам журнал звонков
     не нужен вовсе, и в общей загрузке при входе ему делать нечего. */
  const after=()=>{if(S.tab==='telephony')renderTelephony();};
  if(telBusy)return;
  // Счётчики не прочитались — ставим прочерки, а не оставляем null: иначе каждая
  // перерисовка спрашивала бы их снова.
  if(telStats===null&&!telLoading.stats)telOnce('stats',telStatsLoad).then(()=>{if(telStats===null)telStats={all:'—',missed:'—',inc:'—',out:'—',robot:'—'};after();});
  if(telCbs===null&&!telLoading.cbs)telOnce('cbs',telCbsLoad).then(after);
  if(telSub==='calls'&&telCalls===null&&!telLoading.calls)telOnce('calls',telCallsLoad).then(after);
  if(telSub==='summary'&&telSum===null&&!telLoading.sum)telOnce('sum',telSumLoad).then(after);
  if(telSub==='minutes'&&telMin===null&&!telLoading.min)telOnce('min',telMinLoad).then(after);
  if(telSub==='calls'&&telSeesAll()&&telOps===null&&!telLoading.ops)telOnce('ops',telOpsLoad).then(after);
}

// ОТКРЫТЬ ЗАКАЗ ИЗ ЖУРНАЛА ЗВОНКОВ (09.12.2026): один обработчик на страницу; Fullfilment — карточка CPA,
// Jyldam — карточка заказа. Заказ Fullfilment к звонку подобран по номеру клиента (последний его заказ).
document.addEventListener('click',async e=>{
  const a=e.target&&e.target.closest&&e.target.closest('[data-telord]');if(!a)return;
  e.preventDefault();
  const [src,id]=String(a.dataset.telord||'').split(':');if(!id)return;
  if(src==='orders'){if(typeof orderModal==='function')orderModal(id);return;}
  try{
    const {data,error}=await sb.from('inbound_orders').select(typeof INB_CARD_COLS==='string'?INB_CARD_COLS:'*').eq('id',id).maybeSingle();
    if(error||!data){toast('Заказ не найден');return;}
    if(typeof inbEnsureItems==='function'){try{await inbEnsureItems([data]);}catch(x){}}
    if(typeof inbCardModal==='function')inbCardModal(data);
  }catch(x){toast('Не удалось открыть заказ');}
});


/* МИНУТЫ СОТРУДНИКОВ (14.12.2026, просьба владельца: «счётчик минут всех наших, кто звонит, чтобы сверяться
   с оператором связи»). Только администратору: функция базы tel_minutes(с, по) сама проверяет jyldam_is_admin().
   По журналу станции (tel_calls) за период журнала: исходящие звонки, сколько дозвонились, минуты — каждый
   разговор округлён вверх до целой минуты (так обычно считает оператор связи) — и точное время разговора;
   то же по принятым входящим. Звонки робота-обзвона в журнал не пишутся и сюда не входят. */
function telPeriodLabel(){
  const f=telFilters(), t=localToday(), dm=d=>d?d.slice(8,10)+'.'+d.slice(5,7):'';
  if(f.from===t&&f.to===t)return 'Звонков сегодня';
  if(f.from&&f.from===f.to)return 'Звонков за '+dm(f.from);
  return 'Звонков за '+dm(f.from)+' — '+dm(f.to);
}
function telHms(sec){sec=Math.max(0,Math.round(+sec||0));const h=Math.floor(sec/3600),m=Math.floor(sec%3600/60),x=sec%60;return h+':'+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0');}
async function telMinLoad(){
  telMinErr='';
  const f=telFilters();
  try{
    const {data,error}=await sb.rpc('tel_minutes',{p_from:f.from||localToday(),p_to:f.to||localToday()});
    if(error)throw error;
    telMin=(data||[]).sort((a,b)=>(b.out_min-a.out_min)||(b.in_min-a.in_min));
  }catch(e){telMin=[];telMinErr=telErr(e);}
  try{
    const {data,error}=await sb.rpc('tel_robot_minutes',{p_from:f.from||localToday(),p_to:f.to||localToday()});
    telRobotMin=error?null:data;
  }catch(e){telRobotMin=null;}
}
/* ШАПКА ВКЛАДКИ «МИНУТЫ СОТРУДНИКОВ» (14.12.2026, просьба владельца): главное число — сколько минут наговорили наши
   сотрудники (входящие + исходящие, по сотрудникам из таблицы), рядом — входящие, исходящие и робот-обзвон.
   Минуты робота — tel_robot_minutes: время от ответа клиента до конца звонка (пишет служба робота, прошлые дни —
   из журнала станции). Каждый разговор округлён вверх до минуты, как в таблице. */
let telRobotMin=null;
function telMinHead(){
  const n=v=>(+v||0).toLocaleString('ru-RU');
  const f=telFilters(), t=localToday(), dm=d=>d?d.slice(8,10)+'.'+d.slice(5,7):'';
  const per=(f.from===t&&f.to===t)?'сегодня':(f.from&&f.from===f.to?'за '+dm(f.from):'за '+dm(f.from)+' — '+dm(f.to));
  if(!telMin||telMinErr)return {hero:{k:'Минут '+per,v:'—'},stats:[{k:'входящих, мин',v:'—'},{k:'исходящих, мин',v:'—'},{k:'робот, мин',v:'—'}]};
  let inm=0,outm=0;
  telMin.forEach(r=>{if(!r.operator_id)return;inm+=(+r.in_min||0);outm+=(+r.out_min||0);});
  const rb=telRobotMin?n(telRobotMin.min):'—';
  return {hero:{k:'Наговорили минут '+per,v:n(inm+outm)},stats:[{k:'входящих, мин',v:n(inm)},{k:'исходящих, мин',v:n(outm)},{k:'робот, мин',v:rb}]};
}
function telMinHtml(){
  const f=telFilters();
  const head=`<div class="filters" style="margin:0 20px 12px">
      <input type="date" id="telMFrom" value="${esc(f.from||'')}">
      <input type="date" id="telMTo" value="${esc(f.to||'')}">
      <button class="btn ghost" id="telMToday" type="button">Сегодня</button>
      <button class="btn ghost" id="telMYest" type="button">Вчера</button>
      <button class="btn ghost" id="telMMonth" type="button">Этот месяц</button>
    </div>`;
  if(telMin===null)return head+'<div class="hint" style="margin:0 20px 14px">Считаем…</div>';
  if(telMinErr)return head+`<div class="empty">${esc(telMinErr)}</div>`;
  const rows=telMin.filter(r=>r.out_calls||r.in_ans);
  if(!rows.length)return head+'<div class="empty">За этот период звонков нет.</div>';
  const T={out_calls:0,out_ans:0,out_sec:0,out_min:0,in_ans:0,in_sec:0,in_min:0};
  rows.forEach(r=>Object.keys(T).forEach(k=>T[k]+=(+r[k]||0)));
  const n=v=>(+v||0).toLocaleString('ru-RU');
  const line=(r,i,tot)=>`<tr${tot?' style="font-weight:700;background:#F3F5FB"':''}>
      <td>${tot?'':i}</td>
      <td>${tot?'Итого — '+rows.length+' сотр.':esc(r.name||'—')}${!tot&&r.role?`<div class="hint" style="margin:0">${esc(r.role)}</div>`:''}</td>
      <td style="text-align:right">${n(r.out_calls)}</td>
      <td style="text-align:right">${n(r.out_ans)}</td>
      <td style="text-align:right;font-weight:700">${n(r.out_min)}</td>
      <td style="text-align:right">${telHms(r.out_sec)}</td>
      <td style="text-align:right">${n(r.in_ans)}</td>
      <td style="text-align:right">${n(r.in_min)}</td>
      <td style="text-align:right">${telHms(r.in_sec)}</td>
      <td style="text-align:right;font-weight:700">${n((+r.out_min||0)+(+r.in_min||0))}</td>
    </tr>`;
  return head+`<div class="table-scroll"><table class="resp-table">
    <thead><tr><th>№</th><th>Сотрудник</th><th style="text-align:right">Исходящих</th><th style="text-align:right">Дозвонились</th><th style="text-align:right">Минут исх.</th><th style="text-align:right">Разговор исх.</th><th style="text-align:right">Входящих принято</th><th style="text-align:right">Минут вх.</th><th style="text-align:right">Разговор вх.</th><th style="text-align:right">Минут всего</th></tr></thead>
    <tbody>${line(T,0,true)}${rows.map((r,i)=>line(r,i+1,false)).join('')}</tbody></table></div>
    <div class="hint" style="margin:10px 20px 14px">По журналу станции. «Минут» — каждый разговор округлён вверх до целой минуты (так обычно считает оператор связи), «Разговор» — точное время. Недозвоны в минуты не входят. Звонки робота-обзвона сюда не попадают: в журнал звонков они не пишутся. Обратный звонок и звонок курьеру по перезвону клиента у оператора связи — два плеча; здесь считается разговор с клиентом.</div>`;
}
function telMinBind(){
  const f=telFilters();
  const go=()=>{telMin=null;telStats=null;telCalls=null;telPage=1;renderTelephony();};
  if($('telMFrom'))$('telMFrom').onchange=e=>{f.from=e.target.value;go();};
  if($('telMTo'))$('telMTo').onchange=e=>{f.to=e.target.value;go();};
  if($('telMToday'))$('telMToday').onclick=()=>{f.from=f.to=localToday();go();};
  if($('telMYest'))$('telMYest').onclick=()=>{f.from=f.to=localDaysAgo(1);go();};
  if($('telMMonth'))$('telMMonth').onclick=()=>{const t=localToday();f.from=t.slice(0,8)+'01';f.to=t;go();};
}
