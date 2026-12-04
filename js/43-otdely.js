/* =====================================================================
   ОТДЕЛЫ (04.12.2026) — справочник в «Сотрудниках» и привязка сотрудников.
   =====================================================================
   Просьба владельца: «в сотрудниках добавь справочник отделов, сотрудников крепить по
   отделам, и в прибыли чтобы группировалось по отделам».

   Справочник — таблица departments (db/123), сотрудник крепится полем profiles.department_id.
   Читает справочник любой сотрудник, меняет только администратор (так и в базе).
   По отделам группируются «Зарплаты» в «Прибыли» (js/42).

   Список грузится лениво — при первом заходе в «Сотрудники» или «Прибыль»: остальным
   разделам он не нужен, и в общую загрузку при входе его класть незачем. */

let deptList=null;      // строки справочника; null — ещё не грузили
let deptErr='';         // отказ базы (таблицы нет — db/123 не выполнен)
let deptBusy=false;

// поле department_id у сотрудников есть — значит колонку в базе завели
function deptReady(){return !deptErr&&(S.profiles||[]).some(p=>p&&Object.prototype.hasOwnProperty.call(p,'department_id'));}
function deptAll(){return deptList||[];}
function deptName(id){const d=deptAll().find(x=>x.id===id);return d?d.name:'';}
function deptOf(profileId){const p=(S.profiles||[]).find(x=>x.id===profileId);return p&&p.department_id&&deptAll().some(d=>d.id===p.department_id)?p.department_id:'';}
/* СОТРУДНИК В НЕСКОЛЬКИХ ОТДЕЛАХ (просьба владельца 04.12.2026, вечер). У человека бывает несколько
   должностей, и они могут быть в разных отделах. department_id — отдел ОСНОВНОЙ должности и отдел
   «по умолчанию» для остальных; profiles.dept_by_position — исключения: {должность: id отдела}
   или '-' (эта должность без отдела). Должность без записи идёт в отдел основной. */
function deptPosReady(){return (S.profiles||[]).some(p=>p&&Object.prototype.hasOwnProperty.call(p,'dept_by_position'));}
// должности сотрудника: основная первой, затем дополнительные; нет ни одной — одна пустая
function deptPositions(p){const out=[];const add=v=>{v=String(v||'').trim();if(v&&!out.includes(v))out.push(v);};
  if(p){add(p.position);(Array.isArray(p.extra_positions)?p.extra_positions:[]).forEach(add);}
  return out.length?out:[''];}
// отдел конкретной должности сотрудника ('' — без отдела)
function deptOfPos(profileId,pos){const p=(S.profiles||[]).find(x=>x.id===profileId);if(!p)return '';
  const main=deptOf(profileId),pp=String(pos||'').trim();
  if(!pp||pp===String(p.position||'').trim())return main;
  const v=p.dept_by_position&&typeof p.dept_by_position==='object'?p.dept_by_position[pp]:null;
  if(v==='-')return '';
  return v&&deptAll().some(d=>d.id===v)?v:main;}
/* ОКЛАД В ОДНОМ ОТДЕЛЕ, ПРОЦЕНТЫ В ДРУГОМ (просьба владельца 04.12.2026, поздний вечер). У должности может быть
   отдельный отдел для «процентов» — всего, что в записи ЗП сверх оклада (тариф за заказы, CPA заказы, разница).
   profiles.pct_dept_by_position: {должность: id отдела}; записи нет — проценты там же, где оклад. */
function deptPctReady(){return (S.profiles||[]).some(p=>p&&Object.prototype.hasOwnProperty.call(p,'pct_dept_by_position'));}
// отдел процентов должности, если он задан и ОТЛИЧАЕТСЯ от отдела оклада; иначе ''
function deptPctOfPos(profileId,pos){const p=(S.profiles||[]).find(x=>x.id===profileId);if(!p)return '';
  const m=p.pct_dept_by_position&&typeof p.pct_dept_by_position==='object'?p.pct_dept_by_position:null;if(!m)return '';
  const v=m[String(pos||'').trim()];
  return v&&deptAll().some(d=>d.id===v)&&v!==deptOfPos(profileId,pos)?v:'';}
// все отделы сотрудника по его должностям, включая отделы процентов (без повторов; '' — есть должность без отдела)
function deptsOfProfile(profileId){const p=(S.profiles||[]).find(x=>x.id===profileId);if(!p)return [''];
  const out=new Set();deptPositions(p).forEach(pos=>{out.add(deptOfPos(profileId,pos));const c=deptPctOfPos(profileId,pos);if(c)out.add(c);});
  return [...out];}
// что из ЗП должности относится к отделу: 'all' — всё, 'base' — только оклад, 'pct' — только проценты, '' — ничего
function deptShareOf(profileId,pos,id){const m=deptOfPos(profileId,pos),c=deptPctOfPos(profileId,pos);
  return m===id?(c?'base':'all'):(c===id?'pct':'');}
function deptInDept(profileId,id){return deptsOfProfile(profileId).includes(id);}
function deptCount(id){return (S.profiles||[]).filter(p=>deptInDept(p.id,id)).length;}

// Загрузка справочника. Спрашиваем базу напрямую, а не через dbList: тот на отсутствующую
// таблицу отвечает пустым массивом, и «таблицы нет» было бы не отличить от «отделов нет».
async function deptLoad(force){
  if(deptBusy||(deptList!==null&&!force))return;
  deptBusy=true;
  const {data,error}=await sb.from('departments').select('*').order('sort',{ascending:true}).order('name',{ascending:true});
  deptBusy=false;
  deptErr=error?(error.message||'ошибка'):'';
  deptList=error?[]:(data||[]);
  // перерисовываем раздел, который ждал список
  if(S.tab==='users'&&typeof renderUsers==='function')renderUsers();
  else if(S.tab==='profit'&&typeof renderProfit==='function')renderProfit();
}
function deptEnsure(){if(deptList===null&&!deptBusy)deptLoad();}

// <option>-ы для карточки сотрудника и фильтров
function deptOptions(sel,emptyLabel){
  return `<option value="">${esc(emptyLabel||'— без отдела —')}</option>`+deptAll().map(d=>`<option value="${esc(d.id)}" ${sel===d.id?'selected':''}>${esc(d.name)}</option>`).join('');
}

/* ---- ВКЛАДКА «ОТДЕЛЫ» В «СОТРУДНИКАХ» ---- */
function renderDepts(){
  const box=$('usersContent');if(!box)return;
  if(deptList===null){box.innerHTML='<div class="loading" style="padding:30px">Загружаем отделы…</div>';deptEnsure();return;}
  if(deptErr){
    box.innerHTML=`<div class="panel"><div class="empty" style="padding:24px"><div class="big">Справочника отделов ещё нет</div>
      Нужно выполнить SQL db/123 в Supabase.
      <div class="muted" style="font-size:12px;margin-top:8px">Ответ базы: ${esc(deptErr)}</div>
      <div style="margin-top:12px"><button class="btn primary" id="deptRetry">Проверить снова</button></div></div></div>`;
    $('deptRetry').onclick=()=>deptLoad(true);return;
  }
  // администратор видит и правит все отделы; сотрудник, которому доверено назначать старшего
  // (departments.head_setter_id, db/135), — только свои отделы и одну кнопку «Назначить старшего»
  const adm=isAdmin();
  const rows=adm?deptAll():deptAll().filter(d=>d.head_setter_id===S.me.id), none=(S.profiles||[]).filter(p=>deptsOfProfile(p.id).every(x=>!x)).length;
  const pname=id=>{const h=id?(S.profiles||[]).find(x=>x.id===id):null;return h?(h.full_name||h.email||'—'):'';};
  box.innerHTML=`
    <div class="panel">
      <div class="panel-head"><h2>Отделы</h2><span class="count">${rows.length}</span>
        ${adm?'<button class="btn primary sm" id="deptAdd" style="margin-left:auto">＋ Добавить отдел</button>':''}</div>
      ${adm?'':'<p class="staff-hint">Вам доверено назначать старшего в этих отделах. Старший может задать новый пароль любому сотруднику своего отдела, кроме администраторов.</p>'}
      <p class="staff-hint" ${adm?'':'style="display:none"'}>Отдел выбирается в карточке сотрудника или здесь — кнопкой «Сотрудники» в строке отдела можно отметить сразу нескольких. Сотрудник с несколькими должностями может числиться в разных отделах: у каждой его должности своя строка. По отделам группируются зарплаты в разделе «Прибыль».</p>
      <div class="table-scroll"><table class="resp-table"><thead><tr>
        <th class="dir-num">№</th><th>Отдел</th><th>Старший</th><th>Сотрудников</th><th>Кто в отделе</th><th></th></tr></thead><tbody>
      ${rows.length?rows.map((d,i)=>{const staff=(S.profiles||[]).filter(p=>deptInDept(p.id,d.id)).map(p=>{const ps=deptPositions(p);
          // у сотрудника из нескольких отделов называем, чем он здесь: должностью и/или только окладом / только процентами
          const mine=ps.map(x=>[x,deptShareOf(p.id,x,d.id)]).filter(x=>x[1]);
          const note=mine.map(([x,sh])=>[(mine.length<ps.length||ps.length>1)?x:'',sh==='base'?'оклад':sh==='pct'?'проценты':''].filter(Boolean).join(' · ')).filter(Boolean).join(', ');
          return (p.full_name||p.email||'—')+(note?' ('+note+')':'');}).sort((a,b)=>a.localeCompare(b,'ru'));
        return `<tr data-deptrow="${esc(d.id)}">
          <td class="dir-num" data-label="№">${i+1}</td>
          <td data-label="Отдел"><b>${esc(d.name)}</b></td>
          <td data-label="Старший">${pname(d.head_id)?esc(pname(d.head_id)):'<span class="muted">— не назначен —</span>'}${adm&&pname(d.head_setter_id)?`<div class="muted" style="font-size:11.5px">назначает: ${esc(pname(d.head_setter_id))}</div>`:''}</td>
          <td data-label="Сотрудников">${staff.length}</td>
          <td data-label="Кто в отделе" class="muted" style="font-size:12px">${staff.length?esc(staff.slice(0,6).join(', '))+(staff.length>6?' и ещё '+(staff.length-6):''):'—'}</td>
          <td data-label="" style="white-space:nowrap;text-align:right">${adm?`
            <button class="btn ghost sm" data-deptstaff="${esc(d.id)}">Сотрудники</button>
            <button class="btn ghost sm" data-deptedit="${esc(d.id)}">Изменить</button>
            <button class="btn ghost sm" data-deptdel="${esc(d.id)}" style="color:#c0392b">Удалить</button>`
            :`<button class="btn primary sm" data-depthead="${esc(d.id)}">Назначить старшего</button>`}</td></tr>`;}).join('')
        :`<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:26px">${adm?'Отделов пока нет — нажмите «＋ Добавить отдел».':'Отделов, где вы назначаете старшего, нет.'}</td></tr>`}
      </tbody></table></div>
      ${adm&&rows.length?`<p class="muted" style="font-size:12px;margin:10px 0 0">Без отдела: ${none} из ${(S.profiles||[]).length} сотр.</p>`:''}
    </div>`;
  if($('deptAdd'))$('deptAdd').onclick=()=>deptModal();
  box.querySelectorAll('[data-depthead]').forEach(b=>b.onclick=()=>deptHeadModal(b.dataset.depthead));
  box.querySelectorAll('[data-deptedit]').forEach(b=>b.onclick=()=>deptModal(b.dataset.deptedit));
  box.querySelectorAll('[data-deptstaff]').forEach(b=>b.onclick=()=>deptStaffModal(b.dataset.deptstaff));
  box.querySelectorAll('[data-deptdel]').forEach(b=>b.onclick=()=>deptDelete(b.dataset.deptdel));
  box.querySelectorAll('[data-deptrow]').forEach(tr=>{if(typeof bindDoubleTap==='function')bindDoubleTap(tr,()=>adm?deptStaffModal(tr.dataset.deptrow):deptHeadModal(tr.dataset.deptrow));});
}

/* СТАРШИЙ ОТДЕЛА МЕНЯЕТ ПАРОЛИ СВОИМ СОТРУДНИКАМ (решение владельца 05.12.2026; db/134).
   Старшего назначает администратор в карточке отдела (departments.head_id). Право проверяет СЕРВЕР —
   Edge Function set-password спрашивает у базы dept_head_can_reset: сотрудник числится в отделе старшего,
   он не администратор и это не сам старший. Всё ниже — только экран.
     S.myHeadDepts   — отделы, где вошедший сотрудник старший (читается при входе, loadMe в js/02);
     «Мой отдел»     — пункт меню старшего (вкладка mydept): список его сотрудников и «Сменить пароль».
                       Нужен потому, что у старшего может не быть права «Сотрудники», а список сотрудников
                       (S.profiles) грузится только по нему. Список отдаёт функция базы dept_head_staff();
     «Сотрудники»    — если раздел старшему открыт, «Сменить пароль» появляется и там (deptHeadCanPass). */
async function deptHeadLoad(){
  S.myHeadDepts=[];
  try{
    if(!S.me||!S.me.id)return S.myHeadDepts;
    const {data,error}=await sb.from('departments').select('id,name').eq('head_id',S.me.id);
    if(!error&&data)S.myHeadDepts=data;      // колонки нет (db/134 не выполнен) — старших просто нет
  }catch(e){}
  return S.myHeadDepts;
}
function deptIsHead(){return !isAdmin()&&(S.myHeadDepts||[]).length>0;}
function deptHeadCanPass(u){
  if(!u||!S.me||u.id===S.me.id||!(S.myHeadDepts||[]).length)return false;
  if(u.role==='admin'||((S.roles||[]).find(r=>r.id===u.role_id)||{}).base_type==='admin')return false;
  return S.myHeadDepts.some(d=>deptInDept(u.id,d.id));
}
let myDeptRows=null,myDeptErr='',myDeptBusy=false;
async function myDeptLoad(){
  if(myDeptBusy)return;myDeptBusy=true;
  let data=null,error=null;
  try{const r=await sb.rpc('dept_head_staff');data=r.data;error=r.error;}catch(e){error=e;}
  myDeptBusy=false;
  myDeptErr=error?(typeof dbErrText==='function'?dbErrText(error):String(error.message||error)):'';
  myDeptRows=error?[]:(data||[]);
  if(S.tab==='mydept')renderMyDept();
}
function renderMyDept(){
  const main=$('main');if(!main)return;
  if(!deptIsHead()){main.innerHTML='<div class="empty"><div class="big">Нет доступа к этому разделу</div>Раздел открыт старшему отдела. Старшего назначает администратор: «Сотрудники» → «Отделы» → «Изменить».</div>';return;}
  const names=(S.myHeadDepts||[]).map(d=>d.name).join(', ');
  const headHtml=`<div class="page-head"><div><h1>Мой отдел</h1><p>${esc(names)} — вы старший. Здесь можно задать сотруднику новый пароль.</p></div>
      <button class="btn ghost sm" id="myDeptReload">⟳ Обновить</button></div>`;
  if(myDeptRows===null){main.innerHTML=headHtml+'<div class="loading" style="padding:30px">Загружаем сотрудников отдела…</div>';myDeptLoad();
    const b0=$('myDeptReload');if(b0)b0.disabled=true;return;}
  const rows=myDeptRows,many=(S.myHeadDepts||[]).length>1;
  const loginOf=u=>{
    if(u.phone)return phoneLink(u.phone);
    const m=String(u.email||'').match(/^(\d{10})@jyldam\.local$/);
    if(m)return phoneLink(m[1]);
    return u.email&&!/@jyldam\.local$/.test(u.email)?esc(u.email):'<span class="muted">входа нет</span>';
  };
  main.innerHTML=headHtml+`<div class="panel">
      <div class="panel-head"><h2>Сотрудники</h2><span class="count">${rows.length}</span></div>
      ${myDeptErr?`<div class="empty" style="padding:22px"><div class="big">Список не загрузился</div>${esc(myDeptErr)}</div>`:`
      <div class="table-scroll"><table class="resp-table"><thead><tr>
        <th class="dir-num">№</th><th>Сотрудник</th><th>Логин (телефон)</th><th>Должность</th>${many?'<th>Отдел</th>':''}<th></th></tr></thead><tbody>
      ${rows.length?rows.map((u,i)=>`<tr>
          <td class="dir-num" data-label="№">${i+1}</td>
          <td data-label="Сотрудник"><b>${esc(u.full_name||u.email||'—')}</b></td>
          <td data-label="Логин">${loginOf(u)}</td>
          <td data-label="Должность">${u.pos?esc(u.pos):'<span class="muted">—</span>'}</td>
          ${many?`<td data-label="Отдел">${esc(u.dept||'')}</td>`:''}
          <td data-label="" style="text-align:right;white-space:nowrap"><button class="btn ghost sm" data-mydpass="${esc(u.id)}">Сменить пароль</button></td></tr>`).join('')
        :`<tr><td colspan="${many?6:5}" style="text-align:center;color:var(--muted);padding:26px">В отделе пока нет сотрудников. Их добавляет администратор: «Сотрудники» → «Отделы».</td></tr>`}
      </tbody></table></div>
      <p class="muted" style="font-size:12px;margin:10px 20px 14px">Администраторов в списке нет — их пароли меняет только администратор. Старый пароль посмотреть нельзя: задайте новый и передайте его сотруднику.</p>`}
    </div>`;
  $('myDeptReload').onclick=()=>{myDeptRows=null;renderMyDept();};
  main.querySelectorAll('[data-mydpass]').forEach(b=>b.onclick=()=>{
    const u=rows.find(x=>x.id===b.dataset.mydpass);
    if(u&&typeof changePassModal==='function')changePassModal({id:u.id,full_name:u.full_name,phone:u.phone,email:u.email,_head:true});
  });
}

/* КТО НАЗНАЧАЕТ СТАРШЕГО (просьба владельца 05.12.2026; db/135). Справочник отделов правит только администратор,
   а старшего в отделе курьеров должен ставить руководитель, который с ними работает. В карточке отдела
   администратор выбирает такого сотрудника (departments.head_setter_id); ему в «Сотрудниках» открывается
   вкладка «Отделы» со СВОИМИ отделами и кнопкой «Назначить старшего». Пишет функция базы dept_set_head:
   доверенному она разрешает только сотрудника этого отдела (или снять старшего), остальное в отделе ему закрыто. */
function deptIsSetter(){return !!(S.me&&deptAll().some(d=>d.head_setter_id&&d.head_setter_id===S.me.id));}
function deptHeadModal(id){
  const d=deptAll().find(x=>x.id===id);if(!d)return;
  const ppl=(S.profiles||[]).filter(x=>deptInDept(x.id,d.id))
    .sort((x,y)=>String(x.full_name||x.email||'').localeCompare(String(y.full_name||y.email||''),'ru'));
  const cur=d.head_id?(S.profiles||[]).find(x=>x.id===d.head_id):null;
  showModal('Старший · '+esc(d.name),`
    <div class="grid2 ps-grid">
      <div class="field full"><label>Старший отдела</label>
        <select id="dh_head" style="min-width:0;width:100%"><option value="">— не назначен —</option>
          ${cur&&!ppl.includes(cur)?`<option value="${esc(cur.id)}" selected>${esc(cur.full_name||cur.email||'—')} (не из отдела)</option>`:''}
          ${ppl.map(x=>`<option value="${esc(x.id)}" ${d.head_id===x.id?'selected':''}>${esc(x.full_name||x.email||'—')}${x.position?' — '+esc(x.position):''}</option>`).join('')}
        </select>
        <span class="hint">В списке — сотрудники отдела (${ppl.length}). Старший сможет задать новый пароль любому из них, кроме администраторов: у него в меню появится раздел «Мой отдел» — после того как он обновит страницу.</span></div>
    </div>`,
    async()=>{
      const head=$('dh_head').value||null;
      if((d.head_id||null)===head)return true;
      const {data,error}=await sb.rpc('dept_set_head',{p_dept:d.id,p_head:head});
      if(error){toast('Не сохранилось: '+(error.code==='42501'?'нет права назначать старшего в этом отделе':dbErrText(error)),6000);return false;}
      const was=d.head_id;d.head_id=(data&&Object.prototype.hasOwnProperty.call(data,'head_id'))?data.head_id:head;
      const nm=x=>{const h=x?(S.profiles||[]).find(y=>y.id===x):null;return h?(h.full_name||h.email||'—'):'не назначен';};
      logAction&&logAction('update','departments',{entity_id:d.id,entity_label:d.name,changes:[{field:'head_id',label:'Старший отдела',old:nm(was),new:nm(d.head_id)}]});
      toast(d.head_id?'Старший назначен':'Старший снят');renderUsers();return true;});
}

// название и порядок отдела
function deptModal(id){
  const d=id?deptAll().find(x=>x.id===id):null;
  // СТАРШИЙ ОТДЕЛА (05.12.2026): может менять пароли сотрудникам своего отдела. Сначала в списке — сотрудники
  // самого отдела, ниже остальные: старшим обычно назначают своего, но правило этого не требует.
  const ppl=(S.profiles||[]).slice().sort((x,y)=>String(x.full_name||x.email||'').localeCompare(String(y.full_name||y.email||''),'ru'));
  const mine=d?ppl.filter(x=>deptInDept(x.id,d.id)):[],rest=ppl.filter(x=>!mine.includes(x));
  const hopt=x=>`<option value="${esc(x.id)}" ${d&&d.head_id===x.id?'selected':''}>${esc(x.full_name||x.email||'—')}${x.position?' — '+esc(x.position):''}</option>`;
  const sopt=x=>`<option value="${esc(x.id)}" ${d&&d.head_setter_id===x.id?'selected':''}>${esc(x.full_name||x.email||'—')}${x.position?' — '+esc(x.position):''}</option>`;
  showModal(d?'Отдел':'Новый отдел',`
    <div class="grid2 ps-grid">
      <div class="field"><label>Название отдела *</label><input id="dp_name" value="${esc(d?d.name:'')}" placeholder="Напр. Отдел логистики"></div>
      <div class="field"><label>Порядок в списке</label><input id="dp_sort" inputmode="numeric" value="${d?esc(d.sort||0):(deptAll().length+1)*10}"><span class="hint">Меньшее число — выше в списке и в «Прибыли».</span></div>
      <div class="field full"><label>Старший отдела</label>
        <select id="dp_head" style="min-width:0;width:100%"><option value="">— не назначен —</option>
          ${mine.length?`<optgroup label="Сотрудники отдела">${mine.map(hopt).join('')}</optgroup>`:''}
          ${rest.length?`<optgroup label="${mine.length?'Остальные сотрудники':'Сотрудники'}">${rest.map(hopt).join('')}</optgroup>`:''}
        </select>
        <span class="hint">Старший может задать новый пароль любому сотруднику своего отдела, кроме администраторов: у него в меню появляется раздел «Мой отдел». Действует после того, как он обновит страницу.</span></div>
      <div class="field full"><label>Кто назначает старшего</label>
        <select id="dp_setter" style="min-width:0;width:100%"><option value="">— только администратор —</option>${ppl.map(sopt).join('')}</select>
        <span class="hint">Этому сотруднику в «Сотрудниках» откроется вкладка «Отделы» с этим отделом и одной кнопкой — «Назначить старшего» (из сотрудников отдела). Название и состав отдела он не меняет. Ему нужен доступ к разделу «Сотрудники».</span></div>
    </div>`,
    async()=>{
      const name=val('dp_name').trim();
      if(!name){toast('Впишите название отдела');return false;}
      const key=name.toLowerCase();
      if(deptAll().some(x=>x.id!==id&&String(x.name||'').trim().toLowerCase()===key)){toast('Отдел с таким названием уже есть');return false;}
      const sort=parseInt(String(val('dp_sort')).replace(/\D/g,''),10)||0;
      const head_id=($('dp_head')&&$('dp_head').value)||null;
      const row={name,sort,head_id,head_setter_id:($('dp_setter')&&$('dp_setter').value)||null};
      const q=d?sb.from('departments').update(row).eq('id',id).select().single():sb.from('departments').insert(row).select().single();
      const {data,error}=await q;
      if(error){toast('Не сохранилось: '+dbErrText(error));return false;}
      if(d)Object.assign(d,data);else deptList.push(data);
      deptList.sort((a,b)=>(a.sort||0)-(b.sort||0)||String(a.name).localeCompare(String(b.name),'ru'));
      logAction&&logAction(d?'update':'create','departments',{entity_id:data.id,entity_label:name});
      toast('Сохранено');renderUsers();return true;});
}

// СОТРУДНИКИ ОТДЕЛА — список с галочками: отметили — в отделе, сняли — не в нём.
// По одному через карточки полсотни человек не разложить. У сотрудника с несколькими
// должностями СТРОКА НА КАЖДУЮ ДОЛЖНОСТЬ: одна его должность может быть здесь, другая — в другом отделе.
// У отмеченной строки справа выбор, ЧТО относится к отделу: вся ЗП, только оклад или только проценты —
// так человек числится в двух отделах, и его ЗП в «Прибыли» делится между ними.
function deptStaffModal(id){
  const d=deptAll().find(x=>x.id===id);if(!d)return;
  const all=[...(S.profiles||[])].sort((a,b)=>(a.full_name||a.email||'').localeCompare(b.full_name||b.email||'','ru'));
  const multi=deptPosReady(), pctOn=deptPctReady();
  // строки окна: {p, pos, main — основная должность, m — отдел оклада сейчас, c — отдел процентов сейчас, share — доля в этом отделе}
  const units=[];
  all.forEach(p=>{const ps=multi?deptPositions(p):[String(p.position||'').trim()];
    ps.forEach((pos,k)=>{const m=multi?deptOfPos(p.id,pos):deptOf(p.id),c=pctOn?deptPctOfPos(p.id,pos):'';
      units.push({p,pos,main:k===0,many:ps.length>1,m,c,share:m===id?(c?'base':'all'):(c===id?'pct':'')});});});
  const row=(u,i)=>{
    const now=[u.m&&u.m!==id?(u.c?'оклад: ':'')+deptName(u.m):'',u.c&&u.c!==id?'проценты: '+deptName(u.c):''].filter(Boolean).join(' · ');
    return `<div class="dp-row" data-dpname="${esc(((u.p.full_name||'')+' '+(u.pos||'')).toLowerCase())}">
      <label><input type="checkbox" data-dpchk="${i}" ${u.share?'checked':''}>
      <span><b>${esc(u.p.full_name||u.p.email||'—')}</b>${u.pos?` <span class="${u.many?'dp-pos':'muted'}">· ${esc(u.pos)}</span>`:''}${now?` <span class="dp-other">сейчас: ${esc(now)}</span>`:''}</span></label>
      ${pctOn?`<select data-dpshare="${i}" title="Что из зарплаты относится к этому отделу" ${u.share?'':'hidden'}>
        <option value="all" ${u.share==='all'?'selected':''}>вся ЗП</option>
        <option value="base" ${u.share==='base'?'selected':''}>только оклад</option>
        <option value="pct" ${u.share==='pct'?'selected':''}>только проценты</option></select>`:''}</div>`;};
  showModal('Сотрудники отдела «'+d.name+'»',`
    <div class="field"><input id="dp_q" class="search" placeholder="🔍 Поиск по ФИО или должности"></div>
    <div class="muted" id="dp_cnt" style="font-size:12px;margin:6px 0"></div>
    <div class="dp-list">${units.map(row).join('')||'<span class="muted">Сотрудников нет</span>'}</div>
    <span class="hint">${pctOn?'Справа от отмеченного сотрудника — что из его зарплаты относится к этому отделу. «Только проценты»: оклад остаётся в прежнем отделе, а тариф за заказы и разница считаются здесь — человек числится в обоих отделах. «Вся ЗП» переводит сотрудника сюда целиком. ':'Отмеченная строка переходит в этот отдел — в том числе из другого. '}У сотрудника с несколькими должностями строка на каждую должность.</span>`,
    async()=>{
      const chk=i=>{const c=document.querySelector('[data-dpchk="'+i+'"]');return !!(c&&c.checked);};
      const shr=i=>{const e=document.querySelector('[data-dpshare="'+i+'"]');return e?e.value:'all';};
      // по каждому сотруднику заново собираем, где оклад и где проценты каждой его должности, и из этого — поля карточки
      const byP=new Map();units.forEach((u,i)=>{if(!byP.has(u.p.id))byP.set(u.p.id,[]);byP.get(u.p.id).push({...u,want:chk(i)?shr(i):''});});
      const patches=[];let added=0,removed=0;
      byP.forEach(list=>{const p=list[0].p;
        list.forEach(u=>{
          if(u.want==='all'){u.m2=id;u.c2='';}
          else if(u.want==='base'){u.m2=id;u.c2=(u.c&&u.c!==id)?u.c:(u.m&&u.m!==id?u.m:'');}
          else if(u.want==='pct'){u.m2=u.m===id?'':u.m;u.c2=id;}
          else{u.m2=u.m===id?'':u.m;u.c2=u.c===id?'':u.c;}
          if(u.c2===u.m2)u.c2='';
          if(u.want&&!u.share)added++;else if(!u.want&&u.share)removed++;});
        const mainU=list.find(u=>u.main),newMain=mainU.m2||null;
        const map={},pmap={};
        list.forEach(u=>{if(!u.main&&u.m2!==(newMain||''))map[u.pos]=u.m2||'-';if(u.c2)pmap[u.pos]=u.c2;});
        const patch={};
        if(newMain!==(p.department_id||null))patch.department_id=newMain;
        if(multi&&JSON.stringify(map)!==JSON.stringify(p.dept_by_position||{}))patch.dept_by_position=map;
        if(pctOn&&JSON.stringify(pmap)!==JSON.stringify(p.pct_dept_by_position||{}))patch.pct_dept_by_position=pmap;
        // ничего по сути не поменялось (в карточке лежала лишняя запись) — не пишем
        const same=list.every(u=>u.m2===u.m&&u.c2===u.c);
        if(Object.keys(patch).length&&!same)patches.push({p,patch});});
      if(!patches.length)return true;
      // простые случаи (меняется только основной отдел) — двумя запросами на всех; остальные — по сотруднику
      const isSimple=x=>Object.keys(x.patch).length===1&&'department_id' in x.patch;
      const errs=[];
      for(const v of [id,null]){const list=patches.filter(x=>isSimple(x)&&x.patch.department_id===v);if(!list.length)continue;
        const {data,error}=await sb.from('profiles').update({department_id:v}).in('id',list.map(x=>x.p.id)).select('id');
        if(error){errs.push(dbErrText(error));continue;}
        const got=new Set((data||[]).map(x=>x.id));list.forEach(x=>{if(got.has(x.p.id))x.p.department_id=v;});
        if(got.size<list.length)errs.push('записалось '+got.size+' из '+list.length+' — на остальных нет прав');}
      for(const x of patches.filter(x=>!(isSimple(x)&&(x.patch.department_id===id||x.patch.department_id===null)))){
        const {data,error}=await sb.from('profiles').update(x.patch).eq('id',x.p.id).select('id');
        if(error){errs.push((x.p.full_name||'сотрудник')+': '+dbErrText(error));continue;}
        if(!(data||[]).length){errs.push((x.p.full_name||'сотрудник')+': нет прав');continue;}
        Object.assign(x.p,x.patch);}
      logAction&&logAction('update','departments',{entity_id:id,entity_label:d.name,meta:{added,removed,changed:patches.length}});
      if(errs.length){toast('Отдел «'+d.name+'»: '+errs[0]);renderUsers();return false;}
      toast('Отдел «'+d.name+'»: сохранено'+(added||removed?' · добавлено '+added+', снято '+removed:''));
      renderUsers();return true;},{mid:true});
  const cnt=()=>{const n=document.querySelectorAll('[data-dpchk]:checked').length;const el=$('dp_cnt');if(el)el.textContent='Отмечено: '+n+' из '+units.length+(units.length>all.length?' (строка на каждую должность)':'');};
  document.querySelectorAll('[data-dpchk]').forEach(c=>c.onchange=()=>{
    // отметили: кто уже числится в другом отделе — по умолчанию приходит сюда только процентами, оклад остаётся там
    const i=+c.dataset.dpchk,u=units[i],sel=document.querySelector('[data-dpshare="'+i+'"]');
    if(sel){sel.hidden=!c.checked;if(c.checked&&!u.share)sel.value=(u.m&&u.m!==id&&!u.many)?'pct':'all';}
    cnt();});
  cnt();
  const q=$('dp_q');if(q)q.oninput=()=>{const s=q.value.trim().toLowerCase();document.querySelectorAll('.dp-row').forEach(r=>{r.style.display=!s||r.dataset.dpname.includes(s)?'':'none';});};
}

async function deptDelete(id){
  const d=deptAll().find(x=>x.id===id);if(!d)return;
  const n=deptCount(id);
  if(!confirm('Удалить отдел «'+d.name+'»?'+(n?'\n\nВ нём '+n+' сотр. — они останутся без отдела, сами карточки не меняются.':'')))return;
  const {error}=await sb.from('departments').delete().eq('id',id);
  if(error){toast('Не удалилось: '+dbErrText(error));return;}
  deptList=deptList.filter(x=>x.id!==id);
  (S.profiles||[]).forEach(p=>{if(p.department_id===id)p.department_id=null;});   // исключения по должностям с этим отделом перестают действовать сами (deptOfPos)
  logAction&&logAction('delete','departments',{entity_id:id,entity_label:d.name,meta:{staff:n}});
  toast('Отдел удалён');renderUsers();
}
