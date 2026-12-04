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
  const rows=deptAll(), none=(S.profiles||[]).filter(p=>deptsOfProfile(p.id).every(x=>!x)).length;
  box.innerHTML=`
    <div class="panel">
      <div class="panel-head"><h2>Отделы</h2><span class="count">${rows.length}</span>
        <button class="btn primary sm" id="deptAdd" style="margin-left:auto">＋ Добавить отдел</button></div>
      <p class="staff-hint">Отдел выбирается в карточке сотрудника или здесь — кнопкой «Сотрудники» в строке отдела можно отметить сразу нескольких. Сотрудник с несколькими должностями может числиться в разных отделах: у каждой его должности своя строка. По отделам группируются зарплаты в разделе «Прибыль».</p>
      <div class="table-scroll"><table class="resp-table"><thead><tr>
        <th class="dir-num">№</th><th>Отдел</th><th>Сотрудников</th><th>Кто в отделе</th><th></th></tr></thead><tbody>
      ${rows.length?rows.map((d,i)=>{const staff=(S.profiles||[]).filter(p=>deptInDept(p.id,d.id)).map(p=>{const ps=deptPositions(p);
          // у сотрудника из нескольких отделов называем, чем он здесь: должностью и/или только окладом / только процентами
          const mine=ps.map(x=>[x,deptShareOf(p.id,x,d.id)]).filter(x=>x[1]);
          const note=mine.map(([x,sh])=>[(mine.length<ps.length||ps.length>1)?x:'',sh==='base'?'оклад':sh==='pct'?'проценты':''].filter(Boolean).join(' · ')).filter(Boolean).join(', ');
          return (p.full_name||p.email||'—')+(note?' ('+note+')':'');}).sort((a,b)=>a.localeCompare(b,'ru'));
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
