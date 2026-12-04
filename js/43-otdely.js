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
function deptCount(id){return (S.profiles||[]).filter(p=>(p.department_id||'')===id).length;}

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
  const rows=deptAll(), none=(S.profiles||[]).filter(p=>!deptOf(p.id)).length;
  box.innerHTML=`
    <div class="panel">
      <div class="panel-head"><h2>Отделы</h2><span class="count">${rows.length}</span>
        <button class="btn primary sm" id="deptAdd" style="margin-left:auto">＋ Добавить отдел</button></div>
      <p class="staff-hint">Отдел выбирается в карточке сотрудника или здесь — кнопкой «Сотрудники» в строке отдела можно отметить сразу нескольких. По отделам группируются зарплаты в разделе «Прибыль».</p>
      <div class="table-scroll"><table class="resp-table"><thead><tr>
        <th class="dir-num">№</th><th>Отдел</th><th>Сотрудников</th><th>Кто в отделе</th><th></th></tr></thead><tbody>
      ${rows.length?rows.map((d,i)=>{const staff=(S.profiles||[]).filter(p=>p.department_id===d.id).map(p=>p.full_name||p.email||'—').sort((a,b)=>a.localeCompare(b,'ru'));
        return `<tr data-deptrow="${esc(d.id)}">
          <td class="dir-num" data-label="№">${i+1}</td>
          <td data-label="Отдел"><b>${esc(d.name)}</b></td>
          <td data-label="Сотрудников">${staff.length}</td>
          <td data-label="Кто в отделе" class="muted" style="font-size:12px">${staff.length?esc(staff.slice(0,6).join(', '))+(staff.length>6?' и ещё '+(staff.length-6):''):'—'}</td>
          <td data-label="" style="white-space:nowrap;text-align:right">
            <button class="btn ghost sm" data-deptstaff="${esc(d.id)}">Сотрудники</button>
            <button class="btn ghost sm" data-deptedit="${esc(d.id)}">Изменить</button>
            <button class="btn ghost sm" data-deptdel="${esc(d.id)}" style="color:#c0392b">Удалить</button></td></tr>`;}).join('')
        :`<tr><td colspan="5" style="text-align:center;color:var(--muted);padding:26px">Отделов пока нет — нажмите «＋ Добавить отдел».</td></tr>`}
      </tbody></table></div>
      ${rows.length?`<p class="muted" style="font-size:12px;margin:10px 0 0">Без отдела: ${none} из ${(S.profiles||[]).length} сотр.</p>`:''}
    </div>`;
  $('deptAdd').onclick=()=>deptModal();
  box.querySelectorAll('[data-deptedit]').forEach(b=>b.onclick=()=>deptModal(b.dataset.deptedit));
  box.querySelectorAll('[data-deptstaff]').forEach(b=>b.onclick=()=>deptStaffModal(b.dataset.deptstaff));
  box.querySelectorAll('[data-deptdel]').forEach(b=>b.onclick=()=>deptDelete(b.dataset.deptdel));
  box.querySelectorAll('[data-deptrow]').forEach(tr=>{if(typeof bindDoubleTap==='function')bindDoubleTap(tr,()=>deptStaffModal(tr.dataset.deptrow));});
}

// название и порядок отдела
function deptModal(id){
  const d=id?deptAll().find(x=>x.id===id):null;
  showModal(d?'Отдел':'Новый отдел',`
    <div class="grid2">
      <div class="field"><label>Название отдела *</label><input id="dp_name" value="${esc(d?d.name:'')}" placeholder="Напр. Отдел логистики"></div>
      <div class="field"><label>Порядок в списке</label><input id="dp_sort" inputmode="numeric" value="${d?esc(d.sort||0):(deptAll().length+1)*10}"><span class="hint">Меньшее число — выше в списке и в «Прибыли».</span></div>
    </div>`,
    async()=>{
      const name=val('dp_name').trim();
      if(!name){toast('Впишите название отдела');return false;}
      const key=name.toLowerCase();
      if(deptAll().some(x=>x.id!==id&&String(x.name||'').trim().toLowerCase()===key)){toast('Отдел с таким названием уже есть');return false;}
      const sort=parseInt(String(val('dp_sort')).replace(/\D/g,''),10)||0;
      const q=d?sb.from('departments').update({name,sort}).eq('id',id).select().single():sb.from('departments').insert({name,sort}).select().single();
      const {data,error}=await q;
      if(error){toast('Не сохранилось: '+dbErrText(error));return false;}
      if(d)Object.assign(d,data);else deptList.push(data);
      deptList.sort((a,b)=>(a.sort||0)-(b.sort||0)||String(a.name).localeCompare(String(b.name),'ru'));
      logAction&&logAction(d?'update':'create','departments',{entity_id:data.id,entity_label:name});
      toast('Сохранено');renderUsers();return true;});
}

// СОТРУДНИКИ ОТДЕЛА — список с галочками: отметили — в отделе, сняли — без отдела.
// По одному через карточки полсотни человек не разложить.
function deptStaffModal(id){
  const d=deptAll().find(x=>x.id===id);if(!d)return;
  const all=[...(S.profiles||[])].sort((a,b)=>(a.full_name||a.email||'').localeCompare(b.full_name||b.email||'','ru'));
  const row=p=>{const other=p.department_id&&p.department_id!==id?deptName(p.department_id):'';
    return `<label class="dp-row" data-dpname="${esc(((p.full_name||'')+' '+(p.position||'')).toLowerCase())}">
      <input type="checkbox" data-dpchk="${esc(p.id)}" ${p.department_id===id?'checked':''}>
      <span><b>${esc(p.full_name||p.email||'—')}</b>${p.position?` <span class="muted">· ${esc(p.position)}</span>`:''}${other?` <span class="dp-other">сейчас: ${esc(other)}</span>`:''}</span></label>`;};
  showModal('Сотрудники отдела «'+d.name+'»',`
    <div class="field"><input id="dp_q" class="search" placeholder="🔍 Поиск по ФИО или должности"></div>
    <div class="muted" id="dp_cnt" style="font-size:12px;margin:6px 0"></div>
    <div class="dp-list">${all.map(row).join('')||'<span class="muted">Сотрудников нет</span>'}</div>
    <span class="hint">Отмеченный сотрудник переходит в этот отдел — в том числе из другого. Снятая галочка оставляет сотрудника без отдела.</span>`,
    async()=>{
      const on=[],off=[];
      document.querySelectorAll('[data-dpchk]').forEach(c=>{const p=(S.profiles||[]).find(x=>x.id===c.dataset.dpchk);if(!p)return;
        if(c.checked&&p.department_id!==id)on.push(p);else if(!c.checked&&p.department_id===id)off.push(p);});
      if(!on.length&&!off.length)return true;
      // одним запросом на добавленных и одним на снятых, мимо dbUpdate: в журнал идёт одна запись
      const put=async(list,v)=>{if(!list.length)return null;
        const {data,error}=await sb.from('profiles').update({department_id:v}).in('id',list.map(p=>p.id)).select('id');
        if(error)return dbErrText(error);
        const got=new Set((data||[]).map(x=>x.id));list.forEach(p=>{if(got.has(p.id))p.department_id=v;});
        return got.size<list.length?'записалось '+got.size+' из '+list.length+' — на остальных нет прав':null;};
      const e1=await put(on,id),e2=await put(off,null);
      logAction&&logAction('update','departments',{entity_id:id,entity_label:d.name,meta:{added:on.length,removed:off.length}});
      if(e1||e2){toast('Отдел «'+d.name+'»: '+(e1||e2));renderUsers();return false;}
      toast('Отдел «'+d.name+'»: добавлено '+on.length+', снято '+off.length);
      renderUsers();return true;},{mid:true});
  const cnt=()=>{const n=document.querySelectorAll('[data-dpchk]:checked').length;const el=$('dp_cnt');if(el)el.textContent='Отмечено: '+n+' из '+all.length;};
  document.querySelectorAll('[data-dpchk]').forEach(c=>c.onchange=cnt);cnt();
  const q=$('dp_q');if(q)q.oninput=()=>{const s=q.value.trim().toLowerCase();document.querySelectorAll('.dp-row').forEach(r=>{r.style.display=!s||r.dataset.dpname.includes(s)?'':'none';});};
}

async function deptDelete(id){
  const d=deptAll().find(x=>x.id===id);if(!d)return;
  const n=deptCount(id);
  if(!confirm('Удалить отдел «'+d.name+'»?'+(n?'\n\nВ нём '+n+' сотр. — они останутся без отдела, сами карточки не меняются.':'')))return;
  const {error}=await sb.from('departments').delete().eq('id',id);
  if(error){toast('Не удалилось: '+dbErrText(error));return;}
  deptList=deptList.filter(x=>x.id!==id);
  (S.profiles||[]).forEach(p=>{if(p.department_id===id)p.department_id=null;});
  logAction&&logAction('delete','departments',{entity_id:id,entity_label:d.name,meta:{staff:n}});
  toast('Отдел удалён');renderUsers();
}
