
/* ================= МОДУЛЬ: ПОЛЬЗОВАТЕЛИ И РОЛИ ================= */
const MODULES=[
  ['dashboard','Статистика'],
  ['pickups','Заявки на забор'],
  ['orders','Jyldam'],
  ['baraholka','Jyldam Almaty Baraholka'],
  ['whatsapp','WhatsApp СЗК'],
  ['greenapi','WhatsApp Ассистент приёма заявок'],
  ['telephony','Звонки'],
  ['sales','Отдел продаж'],
  ['filling','Заполнение'],
  ['ket_orders','Fullfilment'],
  ['courier','Курьерская доставка'],
  ['mail','Почтовая доставка'],
  ['intercity','Отправки межгород'],
  ['cash','Склад'],
  ['sorting','Сортировка'],
  ['finance','Движение денежных средств'],
  ['settlements','Взаиморасчёты с отправителями Jyldam'],
  ['calc','Калькуляция'],
  ['partners','Партнёры'],
  ['history','История изменений'],
  ['notify','Центр контроля'],
  ['directories','Настройки (справочники)'],
  ['users','Сотрудники'],
];
const ACTIONS=[['view','Просмотр'],['create','Создание'],['edit','Редактирование'],['delete','Удаление']];
let usersSub='staff'; // staff | depts | roles

function roleName(id){const r=S.roles.find(x=>x.id===id);return r?r.name:'—';}

function renderUsers(){
  if(!can('users','view')){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа к этому разделу</div></div>';return;}
  // «Роли и права» — только администратору. Запись в roles в базе и так admin-only
  // (db/3), а вкладка показывалась любому с правом на сотрудников: он мог открыть
  // роль, выдать себе тип «Админ» и получить отказ уже при сохранении — экран есть,
  // толку нет. Заодно закрывается путь «поменяю себе роль через интерфейс».
  const rolesOk=isAdmin();
  if(usersSub==='roles'&&!rolesOk)usersSub='staff';
  // «Отделы» (js/43) — справочник ведёт администратор; список отделов нужен и таблице сотрудников
  // …и сотруднику, которому доверено назначать старшего в каком-то отделе (deptIsSetter): он видит только такие отделы
  const deptsOk=typeof renderDepts==='function'&&(isAdmin()||(typeof deptIsSetter==='function'&&deptIsSetter()));
  if(usersSub==='depts'&&!deptsOk)usersSub='staff';
  if(typeof deptEnsure==='function')deptEnsure();
  const head=usersSub==='roles'
    ? {h:'Роли и права',p:'Кто что видит и может менять — по модулям'}
    : usersSub==='depts' ? {h:'Отделы',p:'Справочник отделов и сотрудники в них'}
    : {h:'Сотрудники',p:'Сотрудники и роли с правами доступа'};
  $('main').innerHTML=`
    <div class="page-head"><div><h1>${head.h}</h1><p>${head.p}</p></div>
      <div class="seg">
        <button data-us="staff" class="${usersSub==='staff'?'active':''}">Сотрудники</button>
        ${deptsOk?`<button data-us="depts" class="${usersSub==='depts'?'active':''}">Отделы</button>`:''}
        ${rolesOk?`<button data-us="roles" class="${usersSub==='roles'?'active':''}">Роли и права</button>`:''}
      </div>
    </div>
    <div id="usersContent"></div>`;
  $('main').querySelectorAll('[data-us]').forEach(b=>b.onclick=()=>{usersSub=b.dataset.us;saveNav();renderUsers();});
  if(usersSub==='roles') renderRoles(); else if(usersSub==='depts') renderDepts(); else renderStaff();
}

/* ---- СОТРУДНИКИ ---- */
// q — один поиск вместо пяти отдельных фильтров: ищет сразу по ФИО, логину и должности.
// online — показать только тех, кто сейчас в системе (включается кликом по плашке).
let staffFilters={q:'',city:'',role:'',dept:'',zpresp:'',noresp:false,est:''};   // est: '' все, 'active' работает, 'fired' уволен
// сортировка таблицы по нажатию на заголовок (07.12.2026): {key, dir:1|-1}; key пусто — по ФИО
let staffSort={key:'',dir:1};   // zpresp: id ответственного по ЗП; noresp — только без ответственного
   // dept: id отдела, '-' — без отдела
// Группа роли — по ней и цвет плашки, и цвет кружка с инициалами. Курьеров двое
// разных: заборщик приезжает к партнёру, доставщик везёт получателю, и в списке на
// полсотни строк их полезно различать взглядом, а не вчитываясь в текст.
function staffRoleGroup(u){
  const base=(S.roles.find(r=>r.id===u.role_id)||{}).base_type||u.role||'';
  if(base==='admin')return 'admin';
  const nm=normName(u.role_id?roleName(u.role_id):(ROLE_LABEL[u.role]||u.role||''));
  if(base==='courier')return /забор/.test(nm)?'pickup':'courier';
  return 'staff';
}
const STAFF_AVA={admin:'#b06a28',pickup:'#2f7d54',courier:'#2546c9',staff:'#5b57c9',bad:'#c0392b'};

/* Сколько у курьера заказов «на доставке сегодня»: статус отправки KET «Отправлен», статус посылки
   «На доставку», дата доставки сегодня — Fullfilment и Jyldam вместе (функция базы courier_today_counts).
   Перечитывается не чаще раза в минуту; по готовности таблица перерисовывается. */
const STAFF_PAYPER={daily:'Ежедневно',week:'Еженедельно',half:'По полмесяца',month:'Раз в месяц'};
let staffToday={map:null,at:0,busy:false};
async function staffTodayLoad(){
  if(staffToday.busy)return;staffToday.busy=true;
  try{const[{data,error},pk]=await Promise.all([sb.rpc('courier_today_counts'),sb.rpc('courier_pickups_today')]);
    if(!pk.error){const pm={};(pk.data||[]).forEach(r=>{pm[r.profile_id]={n:r.cnt||0,done:r.collected||0};});staffToday.pick=pm;}
    if(!error){const m={};(data||[]).forEach(r=>{m[r.courier_no]={cpa:r.cpa||0,jy:r.jy||0};});staffToday.map=m;staffToday.at=Date.now();
      if(S.tab==='users'&&$('staffTable')&&!document.querySelector('#usersContent .st-more.open')){
        const act=document.activeElement,wasQ=act&&act.id==='stq',pos=wasQ?act.selectionStart:0;
        renderStaff();
        if(wasQ){const e2=$('stq');if(e2){e2.focus();try{e2.setSelectionRange(pos,pos);}catch(e){}}}}}
  }catch(e){}finally{staffToday.busy=false;}
}
// заборщик: тип курьера «заборщик», а при пустом типе — курьерская роль с «заборщ» в названии
function staffIsPicker(u){const r=S.roles.find(x=>x.id===u.role_id)||{};
  if(r.base_type!=='courier'&&u.role!=='courier')return false;
  return u.courier_kind?u.courier_kind==='pickup':courierKindByRole(r)==='pickup';}
function staffTodayChip(u){
  if(staffIsPicker(u)){if(!staffToday.pick)return'';
    const r=staffToday.pick[u.id]||{n:0,done:0};
    return `<span class="st-today${r.n?'':' zero'}" title="Заявок на забор на сегодня: ${r.n} · из них «забрал»: ${r.done}">📦 ${r.n}${r.n?` <small>(${r.done} забр.)</small>`:''}</span>`;}
  if(!u.courier_no)return'';
  const n=parseInt(String(u.courier_no).replace(/^0+/,''),10);
  if(!staffToday.map)return'';
  const r=staffToday.map[n]||{cpa:0,jy:0},t=r.cpa+r.jy;
  return `<span class="st-today${t?'':' zero'}" title="Сегодня на доставке (Отправлен · На доставку · дата доставки сегодня): Fullfilment ${r.cpa} · Jyldam ${r.jy}">🚚 ${t}</span>`;
}
function renderStaff(){
  if(Date.now()-staffToday.at>60000)staffTodayLoad();
  const f=staffFilters;
  const all=[...S.profiles].sort((a,b)=>(a.full_name||a.email||'').localeCompare(b.full_name||b.email||''));
  // Логин мог остаться ТОЛЬКО в адресе: поле «Телефон» в карточке пустое, а входит человек
  // именно по этому номеру (адрес входа — это `<10 цифр>@jyldam.local`). Раньше в колонке
  // стоял прочерк, и такой сотрудник не находился ни глазами, ни поиском — зато занять его
  // номер было нельзя, и заведение нового упиралось в «номер уже зарегистрирован».
  const loginOf=u=>{
    if(u.phone)return phoneDisplay(u.phone);
    const m=/^(\d{10})@jyldam\.local$/i.exec(String(u.email||''));
    if(m)return phoneDisplay(m[1]);
    return u.email||'';
  };
  const roleOf=u=>u.role_id?roleName(u.role_id):(ROLE_LABEL[u.role]||u.role||'');
  // Роль, названная именем самого сотрудника, — это не роль, а чья-то ошибка при
  // заведении: права тогда достаются одному человеку, и выдать их второму нечем.
  // Проверяем только имена из двух и более слов: у администратора имя и роль
  // совпадают буквально — «Администратор», и однословные совпадения дают ложную
  // тревогу. Фамилия с именем ролью быть не может.
  const roleLooksWrong=u=>{
    const r=normName(roleOf(u)), n=normName(u.full_name);
    return !!r && r===n && n.split(' ').length>=2;
  };
  const q=normName(f.q);
  // Отдельно — поиск ЦИФРАМИ. В строке телефон отформатирован («+7 (707) 962-80-21»), и
  // набранное подряд «7079628021» его не находило: человек есть, а поиск говорит «ничего».
  const qDigits=String(f.q||'').replace(/\D/g,'');
  // отделы показываем, когда справочник есть и в нём что-то заведено (js/43)
  const deptOn=typeof deptReady==='function'&&deptReady()&&deptAll().length>0;
  if(!deptOn||(f.dept&&f.dept!=='-'&&!deptAll().some(d=>d.id===f.dept)))f.dept='';
  // «Ответственный по ЗП» (profiles.salary_resp_id) — фильтр и галочка «без ответственного»
  const respOn=all.some(u=>Object.prototype.hasOwnProperty.call(u,'salary_resp_id'));
  if(!respOn){f.zpresp='';f.noresp=false;}
  const respCnt={};all.forEach(u=>{if(u.salary_resp_id)respCnt[u.salary_resp_id]=(respCnt[u.salary_resp_id]||0)+1;});
  const respVals=Object.keys(respCnt).map(id=>({id,name:userNameById(id)||'— удалён —',n:respCnt[id]})).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  if(f.zpresp&&!respCnt[f.zpresp])f.zpresp='';
  const noRespN=respOn?all.filter(u=>!u.salary_resp_id).length:0;
  // статус сотрудника (profiles.emp_status): работает / уволен
  const estOn=all.some(u=>Object.prototype.hasOwnProperty.call(u,'emp_status'));
  if(!estOn)f.est='';
  const estCnt={active:0,fired:0};all.forEach(u=>{estCnt[u.emp_status==='fired'?'fired':'active']++;});
  const rows=all.filter(u=>{
    if(f.est&&(u.emp_status==='fired'?'fired':'active')!==f.est)return false;
    if(f.noresp&&u.salary_resp_id)return false;
    if(f.zpresp&&u.salary_resp_id!==f.zpresp)return false;
    if(f.dept&&!(f.dept==='-'?deptsOfProfile(u.id).every(x=>!x):deptInDept(u.id,f.dept)))return false;
    if(f.city&&(u.city_id?cityName(u.city_id):'')!==f.city)return false;
    if(f.role&&roleOf(u)!==f.role)return false;
    if(!q)return true;
    // Один поиск по всей строке: искать телефон отдельным полем — лишнее движение,
    // а пять фильтров занимали в таблице целую строку.
    if(normName([u.full_name,loginOf(u),u.position,roleOf(u),deptOn?deptsOfProfile(u.id).map(deptName).join(' '):'',u.works_baraholka?'барахолка':''].join(' ')).includes(q))return true;
    // Четыре цифры — уже осмысленный кусок номера; меньше даёт шум на весь список.
    if(qDigits.length>=4){
      const d=String(u.phone||'').replace(/\D/g,'')+' '+String(u.email||'').replace(/\D/g,'');
      if(d.includes(qDigits))return true;
    }
    return false;
  });
  if(staffSort.key){
    const pay={daily:1,week:2,half:3,month:4};
    const keyOf=u=>{switch(staffSort.key){
      case 'name':return (u.full_name||u.email||'').toLowerCase();
      case 'login':return String(u.phone||loginOf(u)||'').replace(/\D/g,'');
      case 'city':return u.city_id?cityName(u.city_id).toLowerCase():'';
      case 'dept':return deptsOfProfile(u.id).filter(Boolean).map(deptName).join(', ').toLowerCase();
      case 'pos':return (u.position||'').toLowerCase();
      case 'pay':return pay[u.pay_period]||0;
      case 'today':{if(staffIsPicker(u))return (staffToday.pick&&staffToday.pick[u.id]||{n:0}).n;
        if(!u.courier_no||!staffToday.map)return -1;const r=staffToday.map[parseInt(String(u.courier_no).replace(/^0+/,''),10)]||{cpa:0,jy:0};return r.cpa+r.jy;}
      case 'role':return String(roleOf(u)||'').toLowerCase();
    }return '';};
    const emp=v=>v===''||v===0||v===-1;
    rows.sort((a,b)=>{const x=keyOf(a),y=keyOf(b);
      if(emp(x)!==emp(y))return emp(x)?1:-1;   // пустые всегда внизу
      const c=typeof x==='number'?x-y:String(x).localeCompare(String(y),'ru');
      return c*staffSort.dir;});
  }
  // Номер — по видимому списку, большее число сверху: в полном списке из 40 первая
  // строка — 40, после фильтра из 8 — 8. Снизу всегда 1. Порядок по фамилии не меняется.
  const sth=(k,t,tip)=>{const on=staffSort.key===k;return `<th class="st-sort${on?' on':''}" data-ssort="${k}" title="${tip?esc(tip)+' · ':''}Сортировать">${t}<i>${on?(staffSort.dir>0?'▲':'▼'):'⇅'}</i></th>`;};
  const cityVals=[...new Set(all.map(u=>u.city_id?cityName(u.city_id):'').filter(Boolean))].sort();
  const roleVals=[...new Set(all.map(roleOf).filter(Boolean))].sort();
  const anyF=f.q||f.city||f.role||f.dept||f.zpresp||f.noresp||f.est;

  $('usersContent').innerHTML=`
    <div class="panel staff-panel">
      <div class="panel-head staff-head">
        <span class="count">${anyF?rows.length+' / '+all.length:all.length}</span>
        <input id="stq" class="search" placeholder="Поиск: ФИО, телефон, должность…" value="${esc(f.q)}">
        <select id="stcity"><option value="">Город: все</option>${cityVals.map(v=>`<option value="${esc(v)}" ${f.city===v?'selected':''}>${esc(v)}</option>`).join('')}</select>
        <select id="strole"><option value="">Роль: все</option>${roleVals.map(v=>`<option value="${esc(v)}" ${f.role===v?'selected':''}>${esc(v)}</option>`).join('')}</select>
        ${deptOn?`<select id="stdept"><option value="">Отдел: все</option>${deptAll().map(d=>`<option value="${esc(d.id)}" ${f.dept===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}<option value="-" ${f.dept==='-'?'selected':''}>— без отдела —</option></select>`:''}
        ${respOn?`<select id="stzpresp" ${f.noresp?'disabled':''}><option value="">Ответственный по ЗП: все</option>${respVals.map(v=>`<option value="${esc(v.id)}" ${f.zpresp===v.id?'selected':''}>${esc(v.name)} — ${v.n}</option>`).join('')}</select>
        <label class="st-chk"><input type="checkbox" id="stnoresp" ${f.noresp?'checked':''}> Нет ответственного по ЗП <b>${noRespN}</b></label>`:''}
        ${estOn?`<select id="stest"><option value="">Статус: все</option><option value="active" ${f.est==='active'?'selected':''}>Работает — ${estCnt.active}</option><option value="fired" ${f.est==='fired'?'selected':''}>Уволен — ${estCnt.fired}</option></select>`:''}
        ${anyF?'<button class="btn ghost sm" id="streset">× Сброс</button>':''}
        ${can('users','create')?`<button class="btn primary sm" id="addStaff">＋ Добавить сотрудника</button>`:''}
      </div>
      <p class="staff-hint">«Добавить сотрудника» создаёт аккаунт с логином и паролем — сотрудник сразу сможет войти. Двойное нажатие по строке открывает карточку.</p>
      <div class="table-scroll" id="staffTable"><table class="resp-table staff-tbl st-v2${deptOn?' has-dept':''}"><thead>
        <tr><th class="dir-num">№</th>${sth('name','Сотрудник')}${sth('login','Логин (телефон)')}${sth('city','Город')}${deptOn?sth('dept','Отдел'):''}${sth('pos','Должность')}${sth('pay','Период ЗП')}${sth('today','Сегодня','Доставщик — заказы на доставке сегодня (Отправлен · На доставку · дата доставки сегодня, Fullfilment + Jyldam). Заборщик — заявки на забор на сегодня')}${sth('role','Роль')}<th></th></tr>
      </thead>
      <tbody>${rows.length?rows.map((u,i)=>{
        // пароль меняет администратор; обладатель «Сотрудники → редактирование» — только курьерам;
        // старший отдела — сотрудникам своего отдела (deptHeadCanPass, js/43). Право проверяет сервер (set-password)
        const canPass=(can('users','edit')&&(isAdmin()||(S.roles.find(r=>r.id===u.role_id)||{}).base_type==='courier'))
          ||(typeof deptHeadCanPass==='function'&&deptHeadCanPass(u));
        const canDel=can('users','delete')&&u.id!==S.me.id&&(isAdmin()||!(u.role==='admin'||(S.roles.find(r=>r.id===u.role_id)||{}).base_type==='admin'));
        const nm=u.full_name||u.email||'—';
        const grp=staffRoleGroup(u), bad=roleLooksWrong(u), none=!roleOf(u);
        return `<tr data-srow="${u.id}" class="st-row ${grp==='admin'?'st-admin':''} ${bad||none?'st-bad':''} ${u.emp_status==='fired'?'st-fired':''}">
        <td class="dir-num" data-label="№">${rows.length-i}</td>
        <td data-label="Сотрудник"><div class="st-who">
          <span class="ft-ava" style="background:${bad||none?STAFF_AVA.bad:STAFF_AVA[grp]}">${esc(fillInitials(nm))}</span>
          <b>${esc(nm)}</b>${u.emp_status==='fired'?`<span class="st-fired-chip" title="${u.fired_at?'Уволен '+esc(fmtDateTime(u.fired_at)):'Уволен'}">уволен</span>`:''}${u.courier_no?`<span class="st-cno" title="Номер курьера ${esc(u.courier_no)}, внутренний ${staffIntNo(u.courier_no)}">№ ${esc(u.courier_no)}</span>`:''}${isOnline(u.id)?'<i class="ft-dot" title="Сейчас в системе"></i>':''}
        </div></td>
        <td data-label="Логин">${u.phone?phoneLink(u.phone):(loginOf(u)?esc(loginOf(u)):'—')}</td>
        <td data-label="Город">${u.city_id?`<span class="st-city">${esc(cityName(u.city_id))}</span>`:'<span class="st-dim">—</span>'}</td>
        ${deptOn?`<td data-label="Отдел">${deptsOfProfile(u.id).filter(Boolean).length?esc(deptsOfProfile(u.id).filter(Boolean).map(deptName).join(', ')):'<span class="st-dim">—</span>'}</td>`:''}
        <td data-label="Должность">${u.position?esc(u.position):'<span class="st-dim">—</span>'}</td>
        <td data-label="Период ЗП">${STAFF_PAYPER[u.pay_period]?esc(STAFF_PAYPER[u.pay_period]):'<span class="st-dim">—</span>'}</td>
        <td data-label="Сегодня">${(u.courier_no||staffIsPicker(u))?(staffTodayChip(u)||'<span class="st-dim">…</span>'):'<span class="st-dim">—</span>'}</td>
        <td data-label="Роль">${none
          ? '<span class="st-role bad" title="Роль не выбрана — сотрудник не увидит ни одного раздела">⚠ не задана</span>'
          : `<span class="st-role ${bad?'bad':grp}" ${bad?'title="Роль названа именем сотрудника — похоже, её завели под одного человека по ошибке"':''}>${bad?'⚠ ':''}${esc(roleOf(u))}</span>`}${u.works_baraholka?' <span class="st-role pickup" title="Заявки на забор, заказы и партнёры Барахолки">Jyldam Almaty Baraholka</span>':''}</td>
        <td data-label="" class="cell-actions" onclick="event.stopPropagation()"><div class="st-more">
          <button class="st-more-btn" data-umore="${u.id}" title="Действия">⋯</button>
          <div class="st-menu">
            ${can('users','edit')?`<button data-uedit="${u.id}">Изменить</button>`:''}
            ${canPass?`<button data-upass="${u.id}">Сменить пароль</button>`:''}
            ${(isAdmin()&&u.id!==(S.me&&S.me.id))?`<button data-uas="${u.id}">👁 Войти как сотрудник</button>`:''}
            ${canDel?`<button class="danger" data-udel="${u.id}">Удалить сотрудника</button>`:''}
          </div></div></td></tr>`;}).join(''):`<tr><td colspan="${deptOn?10:9}" style="text-align:center;color:var(--muted);padding:26px">Ничего не найдено</td></tr>`}</tbody></table></div>
    </div>`;

  $('usersContent').querySelectorAll('[data-uedit]').forEach(b=>b.onclick=()=>{closeStaffMenus();staffModal(b.dataset.uedit);});
  $('usersContent').querySelectorAll('[data-upass]').forEach(b=>b.onclick=()=>{closeStaffMenus();changePassModal(b.dataset.upass);});
  $('usersContent').querySelectorAll('[data-uas]').forEach(b=>b.onclick=()=>{closeStaffMenus();if(typeof impLoginAs==='function')impLoginAs(b.dataset.uas);});
  $('usersContent').querySelectorAll('[data-udel]').forEach(b=>b.onclick=()=>{closeStaffMenus();delStaff(b.dataset.udel);});
  if($('addStaff'))$('addStaff').onclick=()=>createStaffModal();
  // Двойное нажатие по строке открывает карточку — как в «Сортировке». Одиночное не
  // годится: по строке кликают, чтобы выделить телефон.
  if(can('users','edit'))$('usersContent').querySelectorAll('[data-srow]').forEach(tr=>{
    bindDoubleTap(tr,()=>staffModal(tr.dataset.srow));
  });
  // Три кнопки в каждой строке заменены одним меню: в списке на полсотни человек
  // красная «Удалить» рядом с «Пароль» однажды сработает не по тому ряду.
  $('usersContent').querySelectorAll('[data-umore]').forEach(b=>b.onclick=e=>{
    e.stopPropagation();
    const box=b.parentElement, was=box.classList.contains('open');
    closeStaffMenus();
    if(!was){box.classList.add('open');placeStaffMenu(b,box.querySelector('.st-menu'));}
  });
  bindStaffMenuClose();

  const redraw=()=>{
    const act=document.activeElement, wasQ=act&&act.id==='stq', pos=wasQ?act.selectionStart:0;
    renderStaff();
    if(wasQ){const e2=$('stq');if(e2){e2.focus();try{e2.setSelectionRange(pos,pos);}catch(e){}}}
  };
  if($('stq'))$('stq').oninput=e=>{staffFilters.q=e.target.value;redraw();};
  if($('stcity'))$('stcity').onchange=e=>{staffFilters.city=e.target.value;renderStaff();};
  if($('stest'))$('stest').onchange=e=>{staffFilters.est=e.target.value;renderStaff();};
  if($('strole'))$('strole').onchange=e=>{staffFilters.role=e.target.value;renderStaff();};
  if($('stdept'))$('stdept').onchange=e=>{staffFilters.dept=e.target.value;renderStaff();};
  if($('stzpresp'))$('stzpresp').onchange=e=>{staffFilters.zpresp=e.target.value;renderStaff();};
  if($('stnoresp'))$('stnoresp').onchange=e=>{staffFilters.noresp=e.target.checked;if(e.target.checked)staffFilters.zpresp='';renderStaff();};
  if($('streset'))$('streset').onclick=()=>{staffFilters={q:'',city:'',role:'',dept:'',zpresp:'',noresp:false,est:''};renderStaff();};
  // заголовок: первое нажатие — по возрастанию, второе — по убыванию, третье — снова по ФИО
  document.querySelectorAll('#staffTable th[data-ssort]').forEach(th=>th.onclick=e=>{e.stopPropagation();const k=th.dataset.ssort;
    if(staffSort.key!==k)staffSort={key:k,dir:1};else if(staffSort.dir>0)staffSort.dir=-1;else staffSort={key:'',dir:1};
    renderStaff();});
}
// Меню строки открывается ПОВЕРХ страницы, а не внутри таблицы. У «.table-scroll»
// стоит overflow-x:auto, и по правилам CSS это делает прокручиваемой и вертикаль:
// обычное абсолютное меню у ПОСЛЕДНЕЙ строки срезалось нижним краем таблицы, и
// «Сменить пароль» было просто не достать. Видно это только когда строка одна или
// список отфильтрован до нескольких — оттого и не замечали.
function closeStaffMenus(){
  document.querySelectorAll('.st-more.open').forEach(x=>{
    x.classList.remove('open');
    const m=x.querySelector('.st-menu');
    if(m)m.removeAttribute('style');
  });
}
function placeStaffMenu(btn,menu){
  if(!menu)return;
  const r=btn.getBoundingClientRect();
  menu.style.position='fixed';
  menu.style.right='auto';
  menu.style.left='0px';                       // чтобы померить ширину на своём месте
  const w=menu.offsetWidth, h=menu.offsetHeight;
  menu.style.left=Math.max(8,Math.min(r.right-w,window.innerWidth-w-8))+'px';
  // Внизу не помещается — открываем вверх от кнопки.
  const down=r.bottom+4, up=r.top-4-h;
  menu.style.top=(down+h>window.innerHeight-8&&up>8?up:down)+'px';
}
// Меню висит поверх страницы, поэтому при прокрутке или щелчке мимо его надо
// убрать — иначе оно останется стоять на прежнем месте экрана. Слушатели вешаем
// ОДИН раз: renderStaff вызывается на каждый поиск, и они бы копились.
function bindStaffMenuClose(){
  if(window._stMenuBound)return;
  window._stMenuBound=true;
  document.addEventListener('click',closeStaffMenus);
  window.addEventListener('scroll',closeStaffMenus,true);
  window.addEventListener('resize',closeStaffMenus);
}
// НОМЕР УЖЕ ЗАНЯТ.
//
// Логин сотрудника — это его телефон, превращённый в адрес `<10 цифр>@jyldam.local`.
// Если такой уже зарегистрирован, Auth отвечает по-английски: «A user with this email
// address has already been registered». Из этого не понять ни чей это номер, ни что делать,
// а бывает два разных случая, и лечатся они по-разному.
const staffDigits10 = v => String(v || '').replace(/\D/g, '').slice(-10);
// Случай первый: номер у живого сотрудника — он есть в списке, надо просто его найти.
const staffWithPhone = phone => (S.profiles || []).find(p =>
  staffDigits10(p.phone) === phone || staffDigits10(p.email) === phone);
// Случай второй: карточки нет, а учётная запись входа осталась — от неполного удаления
// или от оборвавшегося создания (запись входа заводится первой). Снаружи номер выглядит
// свободным: в списке сотрудников его нет, а занять нельзя.
const staffPhoneTaken = err => /already.*(registered|exists)|already been registered/i.test(String(err || ''));
function staffTakenMessage(phone){
  const who = staffWithPhone(phone);
  if(who) return `Этот номер уже у сотрудника «${who.full_name || who.email || '—'}». Найдите его в списке — заводить второго с тем же номером нельзя, войти по нему сможет только один.`;
  return `Номер ${phoneDisplay(phone)} занят учётной записью входа, но карточки сотрудника с ним в списке нет.\n\n`
    + `Так остаётся, когда сотрудника удалили не полностью или создание оборвалось на полпути.\n\n`
    + (isAdmin()
        ? `Освободить: Supabase → Authentication → Users → найти ${phone}@jyldam.local → Delete user. После этого номер снова можно занять.`
        : `Передайте это администратору — освободить номер может только он.`);
}

// Тип курьера («заборщик» или «по заказам») живёт в карточке сотрудника, а не в роли —
// в справочнике курьеров по нему решают, куда этот аккаунт предлагать для привязки.
// Роль же названа человеком, и её название — единственное, что связывает одно с другим.
// Поэтому тип подставляем ПО НАЗВАНИЮ РОЛИ, а не оставляем «по заказам» по умолчанию:
// выбрали «Курьер Заборщик» — значит заборщик.
const COURIER_PICKUP_RE=/заборщ/i;
const courierKindByRole=r=>COURIER_PICKUP_RE.test((r&&r.name)||'')?'pickup':'order';

/* ЛИЧНЫЙ НОМЕР КУРЬЕРА — profiles.courier_no. Внутренний телефон в приложении — 2000 + этот
   номер. База ставит следующий свободный любому курьеру (и доставщику, и заборщику), когда
   номер пуст. Здесь номер показан и его можно поменять; занятый база не примет. Доставщику
   этот же номер вписывают заказу в «CPA трафике». */
function staffNextCourierNo(){return (S.profiles||[]).reduce((m,p)=>Math.max(m,+p.courier_no||0),0)+1;}
function staffIntNo(no){const n=+no;return n>0?2000+n:0;}
// '' — номер не задан (база поставит сама); число; null — введено не число
function staffCourierNoVal(id){const el=$(id);const v=el?String(el.value||'').trim():'';if(!v)return '';const n=parseInt(v,10);return /^\d{1,6}$/.test(v)&&n>0?n:null;}
function staffCourierNoBusy(no,selfId){return (S.profiles||[]).find(p=>p.id!==selfId&&+p.courier_no===+no)||null;}
/* ЧТО СОТРУДНИК ВИДИТ В «ЗАКАЗАХ» И «CPA ТРАФИКЕ» (02.12.2026, db/98) — блок в карточке
   сотрудника, только у администратора. Статусы: отмеченные — видит, ни один не отмечен —
   видит все. Фильтры: галочка снята — фильтр сотруднику не показывается. Как это действует,
   описано у viewPrefs в js/01-yadro.js. */
function staffViewPrefsReady(){return (S.profiles||[]).some(p=>p&&Object.prototype.hasOwnProperty.call(p,'view_prefs'));}
function staffViewPrefsHtml(u){
  if(!staffViewPrefsReady())return '';
  const vp=(u.view_prefs&&typeof u.view_prefs==='object')?u.view_prefs:{};
  const kindsOf={orders:['courier','post',''],cpa:['cpa','post']};
  const block=(mod,title)=>{
    const cur=vp[mod]||{},st=new Set(Array.isArray(cur.st)?cur.st:[]),hide=new Set(Array.isArray(cur.hide)?cur.hide:[]);
    const sts=orderStatusesSorted(S.orderStatuses||[]).filter(s=>kindsOf[mod].includes(statusKind(s)));
    const chk=(val,label,on,attr)=>`<label class="vp-chk"><input type="checkbox" ${attr}="${esc(val)}" ${on?'checked':''}><span>${label}</span></label>`;
    // в CPA статуса заказа на экране нет (INB_ORDER_STATUS_ON) — остаются только фильтры
    if(mod==='cpa'&&!INB_ORDER_STATUS_ON)return `<div class="vp-col" data-vpmod="${mod}"><h5>${title}</h5>
      <div class="vp-sub">Какие заказы видит <span style="font-weight:400;color:var(--muted)">(и во «Всех заказах»)</span></div>
      <select data-vpdk style="width:100%;margin-bottom:8px"><option value="">Все — курьерские и почтовые</option><option value="courier" ${cur.dk==='courier'?'selected':''}>Только курьерские</option><option value="mail" ${cur.dk==='mail'?'selected':''}>Только почтовые</option></select>
      <div class="vp-sub">Фильтры, которые показываются</div>
      <div class="vp-list">${VIEW_FILTERS[mod].map(([k,l])=>chk(k,esc(l),!hide.has(k),'data-vpf')).join('')}</div></div>`;
    return `<div class="vp-col" data-vpmod="${mod}"><h5>${title}</h5>
      <div class="vp-sub">Статусы, которые видит <button type="button" class="vp-link" data-vpall="1">отметить все</button> · <button type="button" class="vp-link" data-vpall="0">снять все</button></div>
      <div class="vp-list">${kindsOf[mod].map(k=>{const part=sts.filter(s=>statusKind(s)===k);if(!part.length)return '';
        return `<div class="vp-grp">${esc(statusKindLabel(k))}</div>`+part.map(s=>chk(s.id,esc(s.name||'—'),st.has(s.id),'data-vpst')).join('');}).join('')}
        ${chk('none','<i>без статуса</i>',st.has('none'),'data-vpst')}</div>
      <div class="vp-sub">Фильтры, которые показываются</div>
      <div class="vp-list">${VIEW_FILTERS[mod].map(([k,l])=>chk(k,esc(l),!hide.has(k),'data-vpf')).join('')}</div></div>`;
  };
  return `<details class="field full vp-box" id="u_vp"><summary>Что видит в «Jyldam» и «Fullfilment»</summary>
    <div class="hint" style="margin:8px 0">Статусы: отмеченные — сотрудник видит заказы только с ними и только их может ставить; ни один не отмечен — видит все. Фильтры: снимите галочку — фильтр ему не показывается. Администраторов настройка не касается. Сотруднику нужно обновить страницу.</div>
    <div class="vp-cols">${block('orders','Jyldam')}${block('cpa','Fullfilment')}</div></details>`;
}
function staffViewPrefsRead(){
  const out={};
  document.querySelectorAll('#u_vp [data-vpmod]').forEach(col=>{
    const st=[...col.querySelectorAll('[data-vpst]')].filter(c=>c.checked).map(c=>c.dataset.vpst);
    const all=col.querySelectorAll('[data-vpst]').length;
    const hide=[...col.querySelectorAll('[data-vpf]')].filter(c=>!c.checked).map(c=>c.dataset.vpf);
    // отмечены все или ни одного — ограничения нет
    const o={};if(st.length&&st.length<all)o.st=st;if(hide.length)o.hide=hide;
    const dkEl=col.querySelector('[data-vpdk]'),dk=dkEl?dkEl.value:'';
    if(dk==='courier'||dk==='mail')o.dk=dk;
    if(o.st||o.hide||o.dk)out[col.dataset.vpmod]=o;
  });
  return Object.keys(out).length?out:null;
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-vpall]');if(!b)return;
  const col=b.closest('[data-vpmod]');if(!col)return;
  col.querySelectorAll('[data-vpst]').forEach(c=>{c.checked=b.dataset.vpall==='1';});
});
function createStaffModal(){
  // Не-админ с правом «Сотрудники» заводит только КУРЬЕРОВ — заборщиков и доставщиков (05.12.2026;
  // раньше только заборщиков). Тип курьера он не выбирает — он берётся из названия роли.
  const roleOptions=isAdmin()?S.roles:S.roles.filter(r=>r.base_type==='courier');
  if(!isAdmin()&&!roleOptions.length){toast('Нет курьерских ролей — создайте их в «Роли и права»');return;}
  showModal('Новый сотрудник',`
    <div class="grid2">
      <div class="field"><label>ФИО</label><input id="n_name" placeholder="Фамилия Имя"></div>
      <div class="field"><label>Должность</label><input id="n_pos" list="staffPosDl" placeholder="Напр. Оператор">${staffPosDatalist()}</div>
      <div class="field"><label>Телефон (логин)</label><input id="n_phone" inputmode="numeric"></div>
      <div class="field"><label>Пароль</label><input id="n_pass" type="text" autocomplete="off" placeholder="мин. 6 символов"></div>
      <div class="field"><label>Роль</label><select id="n_role">${isAdmin()?'<option value="">— не назначена —</option>':''}${roleOptions.map(r=>`<option value="${r.id}">${esc(r.name)}</option>`).join('')}</select>
        ${!isAdmin()?'<span class="hint">Доступны только курьерские роли</span>':''}</div>
      <div class="field" id="n_kind_field" style="display:none"><label>Тип курьера</label><select id="n_kind"${isAdmin()?'':' disabled'}>
        <option value="pickup">Курьер заборщик</option>
        <option value="order">Курьер доставщик</option></select>
        <span class="hint">Определяет, в каком справочнике курьеров появится этот аккаунт для привязки.</span></div>
      <div class="field" id="n_cno_field" style="display:none"><label>Номер курьера</label><input id="n_cno" inputmode="numeric" maxlength="6" value="${staffNextCourierNo()}">
        <span class="hint" id="n_cno_hint"></span></div>
      <div class="field full" id="n_calls_field" style="display:none"><label class="pom-paid"><input type="checkbox" id="n_appcalls" checked> Звонки через приложение</label>
        <span class="hint">Стоит сразу и у доставщика, и у заборщика. Курьер звонит клиенту из приложения через интернет. Снимите, только если этому курьеру нужен звонок с сим-карты через номер компании.</span></div>
      <div class="field full"><label class="pom-paid"><input type="checkbox" id="n_bar"> Работает по заявкам на забор, заказам и партнёрам Барахолки</label></div>
      <div class="field full"><span class="hint">Сотрудник входит по номеру телефона и паролю. Пароль задаёте вы и передаёте ему.</span></div>
    </div>`,
    async()=>{
      const phone=phoneVal('n_phone'),pass=val('n_pass'),name=val('n_name').trim();
      if(phone.length!==10){toast('Телефон: ровно 10 цифр');return false;}
      if(!pass||pass.length<6){toast('Пароль минимум 6 символов');return false;}
      const roleId=val('n_role');
      const baseType=(S.roles.find(r=>r.id===roleId)||{}).base_type||'';
      if(!isAdmin()&&baseType!=='courier'){toast('Можно создавать только курьеров');return false;}
      // Проверяем до вызова функции: она заведёт запись входа и упадёт уже на ней,
      // и номер после такой попытки останется занятым.
      const busy=staffWithPhone(phone);
      if(busy){alert(staffTakenMessage(phone));return false;}
      const legacy=baseType==='admin'?'admin':baseType==='courier'?'courier':'manager';
      const roleRow=S.roles.find(r=>r.id===roleId)||null;
      // У не-админа поля выбора нет — тип берём из названия роли («заборщ» → заборщик, иначе доставщик).
      const courier_kind=baseType==='courier'?(isAdmin()?val('n_kind'):courierKindByRole(roleRow)):null;
      // номер — и доставщику, и заборщику; проверяем ДО создания, пока запись входа ещё не заведена
      const wantNo=baseType==='courier'&&isAdmin()?staffCourierNoVal('n_cno'):'';
      if(wantNo===null){toast('Номер курьера — целое число');return false;}
      if(wantNo){const hb=staffCourierNoBusy(wantNo,'');if(hb){toast('Номер '+wantNo+' уже у сотрудника «'+(hb.full_name||'—')+'»');return false;}}
      toast('Создаём сотрудника…');
      const out=await callCreateUser({phone,password:pass,full_name:name,
        position:val('n_pos').trim(),role_id:roleId||null,role:legacy,courier_kind});
      if(out.error){
        if(staffPhoneTaken(out.error)){alert(staffTakenMessage(phone));return false;}
        toast('Ошибка: '+out.error);return false;
      }
      await logAction('create','profiles',{entity_label:name||phone,meta:{phone}});
      S.profiles=await dbList('profiles',{order:'created_at',asc:true});
      // Карточку создаёт Edge Function, и тип курьера она может не записать — поле молча
      // остаётся пустым. Пустой тип и ведёт себя как «по заказам»: в справочнике заборщиков
      // такой аккаунт не предлагается, а в карточке показывается «Курьер по заказам».
      // Поэтому после создания проверяем и дописываем сами.
      const madeOf=()=>S.profiles.find(x=>staffDigits10(x.phone)===phone||staffDigits10(x.email)===phone);
      if(courier_kind){
        const made=madeOf();
        if(made&&made.courier_kind!==courier_kind){
          const fixed=await dbUpdate('profiles',made.id,{courier_kind});
          if(fixed)Object.assign(made,fixed);
        }
      }
      // Номер ставит база. Если её правило ещё не знает заборщика — дописываем сами.
      // Галочка «Звонки через приложение» у нового курьера включена, пока её не сняли.
      let madeNo='';
      if(baseType==='courier'){
        const made=madeOf();
        if(made){
          const patch={};
          const calls=!$('n_appcalls')||!!$('n_appcalls').checked;
          if(!!made.app_calls!==calls)patch.app_calls=calls;
          let no=wantNo;
          if(!no&&!made.courier_no)no=staffNextCourierNo();
          if(no&&+made.courier_no!==+no)patch.courier_no=no;
          if(Object.keys(patch).length){
            const fixed=await dbUpdate('profiles',made.id,patch);
            if(fixed)Object.assign(made,fixed);
          }
          if(made.courier_no)madeNo=' · номер курьера '+made.courier_no+' · внутренний '+staffIntNo(made.courier_no);
        }
      }
      if($('n_bar')&&$('n_bar').checked){
        const made=S.profiles.find(x=>staffDigits10(x.phone)===phone||staffDigits10(x.email)===phone);
        if(made){
          const fixed=await dbUpdate('profiles',made.id,{works_baraholka:true});
          if(fixed)Object.assign(made,fixed);
        }
      }
      toast('Сотрудник создан'+madeNo);renderUsers();return true;
    });
  attachPhone('n_phone','');
  // показываем «Тип курьера» только когда выбрана роль с базовым типом «Курьер»
  const nr=$('n_role');const toggleKind=()=>{
    const r=S.roles.find(x=>x.id===nr.value)||{};
    $('n_kind_field').style.display=(r.base_type==='courier'&&isAdmin())?'':'none';
    if(r.base_type==='courier'&&$('n_kind'))$('n_kind').value=courierKindByRole(r);
    toggleCno();
  };
  // номер и галочка звонка — у обоих типов курьера
  const paintCno=()=>{const h=$('n_cno_hint'),el=$('n_cno');if(!h||!el)return;
    const inn=staffIntNo(el.value);h.textContent=inn?('Подставлен следующий свободный. Внутренний номер телефона — '+inn+'.'):'Подставлен следующий свободный номер.';};
  const toggleCno=()=>{const r=S.roles.find(x=>x.id===nr.value)||{};
    const courier=r.base_type==='courier';
    if($('n_cno_field'))$('n_cno_field').style.display=(courier&&isAdmin())?'':'none';
    if($('n_calls_field'))$('n_calls_field').style.display=courier?'':'none';
    paintCno();};
  if($('n_cno'))$('n_cno').oninput=paintCno;
  if($('n_kind'))$('n_kind').onchange=toggleCno;
  nr.onchange=()=>{toggleKind();staffPosFromRole(nr,$('n_pos'));};toggleKind();
  staffPosFromRole(nr,$('n_pos'));   // роль уже выбрана при открытии (у не-админа пустого пункта нет)
}
/* ДОЛЖНОСТЬ ПОДСТАВЛЯЕТСЯ ПО РОЛИ (просьба владельца 04.12.2026): выбрали роль — в пустое поле
   «Должность» встаёт её название. Вписанное руками не трогаем: заменяется только пустое поле и
   то, что подставили мы сами в этом же окне (сменили роль ещё раз — должность идёт за ней).
   Роль — это доступ, должность — то, по чему считается ЗП; у большинства они называются одинаково. */
function staffPosFromRole(roleSel,posInp){
  if(!roleSel||!posInp)return;
  const r=(S.roles||[]).find(x=>x.id===roleSel.value);if(!r||!r.name)return;
  const cur=String(posInp.value||'').trim();
  if(cur!==''&&cur!==(posInp.dataset.auto||''))return;
  posInp.value=r.name;posInp.dataset.auto=r.name;
}
// модалка смены пароля сотрудника
// id — id сотрудника из S.profiles ИЛИ сам сотрудник объектом {id, full_name, phone, email, _head}:
// так окно открывает раздел «Мой отдел» старшего отдела (js/43), у которого списка S.profiles может не быть
function changePassModal(id){
  const u=(id&&typeof id==='object')?id:(S.profiles||[]).find(x=>x.id===id);if(!u)return;
  const targetIsCourier=((S.roles||[]).find(r=>r.id===u.role_id)||{}).base_type==='courier';
  const headOk=!!u._head||(typeof deptHeadCanPass==='function'&&deptHeadCanPass(u));
  if(!isAdmin()&&!targetIsCourier&&!headOk){toast('Менять пароль можно только курьерам и сотрудникам своего отдела');return;}
  // логин без поля «Телефон» живёт в адресе <10 цифр>@jyldam.local — показываем его номером, а не «(нет)»
  const mLogin=String(u.email||'').match(/^(\d{10})@jyldam\.local$/);
  const login=u.phone?phoneDisplay(u.phone):(mLogin?phoneDisplay(mLogin[1]):((u.email&&!u.email.endsWith('@jyldam.local'))?u.email:'(нет)'));
  showModal(`Пароль · ${esc(u.full_name||login)}`,`
    <div class="grid2">
      <div class="field full"><label>Логин (телефон)</label><input value="${esc(login)}" readonly></div>
      <div class="field full"><label>Новый пароль</label><input id="cp_pass" type="text" autocomplete="off" placeholder="мин. 6 символов"></div>
      <div class="field full"><span class="hint">Пароль нельзя «посмотреть» — он хранится в зашифрованном виде. Здесь можно задать новый и передать его сотруднику. Старый перестанет действовать.</span></div>
    </div>`,
    async()=>{
      const pass=val('cp_pass');
      if(!pass||pass.length<6){toast('Пароль минимум 6 символов');return false;}
      toast('Меняем пароль…');
      const out=await callSetPassword({user_id:u.id,password:pass});
      if(out.error){alert('Не удалось сменить пароль:\n\n'+out.error);return false;}
      await logAction('update','profiles',{entity_id:u.id,entity_label:u.full_name||login,changes:[{field:'password',label:'Пароль',old:'•••',new:'изменён'}]});
      toast('Пароль изменён');return true;
    });
}
async function delStaff(id){
  const u=S.profiles.find(x=>x.id===id);
  if(!confirm(`Удалить сотрудника «${u?.full_name||u?.email||''}»?\n\nБудут удалены и карточка, и учётная запись входа — номер телефона/email после этого можно будет использовать заново.`))return;
  toast('Удаляем сотрудника…');
  const out=await callDeleteUser({user_id:id});
  if(out.error){
    console.error('delete-user',out.error);
    // Записи входа и не было (карточку завели без неё) — удалять нечего, идём дальше молча.
    const missing=/not found|does not exist|no user|user_not_found/i.test(String(out.error));
    if(!missing){
      // А вот тут останавливаемся. Удалить карточку, когда запись входа осталась, — это
      // ровно то, из-за чего номер потом «занят», а сотрудника в списке нет: снаружи
      // невидимо, лечится только через Supabase. Лучше живая лишняя карточка.
      const phone=staffDigits10(u&&(u.phone||u.email));
      alert(`Не удалось удалить учётную запись входа:\n\n${out.error}\n\n`
        + `Карточку тоже не удаляем. Иначе номер остался бы занятым, а сотрудника в списке не было бы — `
        + `со стороны такой номер выглядит свободным, и занять его больше нельзя.\n\n`
        + (isAdmin()
            ? `Удалить вручную: Supabase → Authentication → Users → ${phone?phone+'@jyldam.local':'этот логин'} → Delete user, затем повторите удаление здесь.`
            : `Передайте администратору — удалить эту запись может только он.`));
      return;
    }
  }
  // Функция delete-user (с 05.12.2026) удаляет и вход, и карточку сама, сервисным ключом: карточка уходит каскадом
  // вместе с записью входа, и браузеру удалять уже нечего. Снимок в корзину кладёт тоже она.
  if(out&&out.success&&out.profile_deleted){
    S.profiles=S.profiles.filter(x=>x.id!==id);
    logAction('delete','profiles',{entity_id:id,entity_label:(u&&(u.full_name||u.email))||''});
    toast('Сотрудник удалён полностью');renderUsers();return;
  }
  if(await dbDelete('profiles',id)){S.profiles=S.profiles.filter(x=>x.id!==id);toast('Сотрудник удалён полностью');renderUsers();}
}
function staffKaspiHolder(profileId,courierKind){
  const linkedPickup=(S.couriers||[]).find(c=>c.account_id===profileId);
  const linkedOrder=(S.order_couriers||[]).find(c=>c.account_id===profileId);
  if(courierKind==='order'&&linkedOrder)return ['delivery_courier',linkedOrder.id];
  if(linkedPickup)return ['pickup_courier',linkedPickup.id];
  if(linkedOrder)return ['delivery_courier',linkedOrder.id];
  return null;
}
/* КАРТОЧКА ОТКРЫВАЕТСЯ СРАЗУ, номер Kaspi подставляется следом (жалоба владельца 03.12.2026:
   «нажимаю „Изменить" — открывается два окна»). Раньше карточка курьера ждала ответа сервера
   взаиморасчётов (номер Kaspi) ДО показа: несколько секунд на экране ничего не менялось, человек
   нажимал второй раз — и открывались две карточки. */
/* БЛОК «ЗП» СОТРУДНИКА (04.12.2026) — только администратору.
   С 04.12.2026 (вечер) блок живёт НЕ в карточке сотрудника, а в окне зарплаты «Прибыли»
   (profitSalModal, js/42): в «Сотрудниках» человека заводят и назначают должность и отдел,
   зарплату вписывают в «Прибыли» (просьба владельца). Разметку и логику окно берёт отсюда.
   Запись на месяц (staff_salary_months, db/118): сумма вручную ИЛИ тариф за заказ × заказов.
   Число заказов считает база (staff_month_orders): есть номер курьера — заказы CPA со статусом
   «выкуп» за месяц, иначе — заполненные им в «Заполнении». Число можно поправить руками.
   Месяц пишется кнопкой «Сохранить» окна (staffZpApi) — отдельной кнопки «Сохранить месяц» нет
   (просьба владельца 04.12.2026).
   Постоянный оклад (staff_salaries, db/117) — запасной: берётся, если месяц не заполнен. */
let staffZpApi=null;    // проверка и запись ЗП за месяц для кнопки «Сохранить» окна зарплаты; ставит staffZpBind
let zpManReady=null;   // есть ли колонка staff_salary_months.manual_fields (db/122)
const ZP_MONTHS_RU=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
function zpMonthName(m){const [y,mm]=String(m||'').split('-');return (ZP_MONTHS_RU[(+mm||1)-1]||'')+' '+y;}
function zpMonthList(){const t=localToday().slice(0,7);let [y,m]=t.split('-').map(Number);const out=[];
  m+=1;if(m>12){m=1;y++;}
  for(let i=0;i<14;i++){out.push(y+'-'+String(m).padStart(2,'0'));m--;if(m<1){m=12;y--;}}return out;}
function zpNum(v){const r=String(v??'').replace(/\s/g,'').replace(',','.');if(r==='')return null;const n=parseFloat(r);return isFinite(n)&&n>=0?n:NaN;}
function zpMoney(n){return Math.round(n||0).toLocaleString('ru-RU')+' ₸';}
// все должности, которые уже есть у сотрудников (основные и дополнительные), по алфавиту —
// для выпадающего списка «＋ Должность» и подсказок в поле «Должность»: одна и та же должность
// должна называться одинаково, иначе в «Прибыли» она распадается на две
function staffAllPositions(){const out=new Set();(S.profiles||[]).forEach(p=>{const a=String(p.position||'').trim();if(a)out.add(a);
  (Array.isArray(p.extra_positions)?p.extra_positions:[]).forEach(x=>{x=String(x||'').trim();if(x)out.add(x);});});
  return [...out].sort((a,b)=>a.localeCompare(b,'ru'));}
function staffPosDatalist(){return `<datalist id="staffPosDl">${staffAllPositions().map(x=>`<option value="${esc(x)}">`).join('')}</datalist>`;}
function staffPosList(v){return String(v||'').split(/[,;\n]/).map(x=>x.trim()).filter(Boolean).filter((x,i,a)=>a.indexOf(x)===i);}
const ZP_MODES=[['manual','Полученная ЗП вручную'],['per_order','Тариф за заказ'],['salary_rate','Оклад + тариф'],['salary_rate_diff','Оклад + тариф + разница'],['rate_diff','Тариф за заказ + разница'],['salary','Оклад']];
/* ОТКУДА БЕРЁТСЯ ОБЪЁМ ЗАКАЗОВ (db/126): '' — по сотруднику (его заказы, staff_month_orders),
   'manual' — число вписано руками, остальное — все заказы модуля за месяц (staff_month_volume).
   Источник хранится в записи (vol_src) и вместе с тарифами переходит на следующий месяц. */
const ZP_SRC=[['','по сотруднику — его заказы'],['zab','Заказы заборов — все'],['zab_c','Заказы заборов — курьерские'],['zab_p','Заказы заборов — почтовые'],['zab_c_paid','Заказы заборов — курьерские оплаченные (по дате оплаты)'],['zab_p_paid','Заказы заборов — почтовые оплаченные'],
  ['bar','Барахолка — все'],['orders_all','Заборы + Барахолка'],['cpa','Fullfilment — все'],['cpa_c','Fullfilment — курьерские'],['cpa_m','Fullfilment — почтовые'],['cpa_m_paid','Fullfilment — почтовые оплаченные'],['cpa_c_paid','Fullfilment — курьерские оплаченные (по дате оплаты)'],['cpa_c_opl','Fullfilment — курьерские ОПЛ (по дате доставки)'],['manual','вписать руками']];
function zpSrcName(v){const r=ZP_SRC.find(x=>x[0]===v);return r?r[1]:'';}
function zpSrcSelect(f){return `<select id="zp_src_${f}" title="Откуда брать объём заказов за месяц" style="margin-bottom:6px;font-size:13px">${ZP_SRC.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select>`;}
let zpSrcReady=null;   // есть ли колонка staff_salary_months.vol_src (db/126)
function zpHasRate(m){return m==='per_order'||m==='salary_rate'||m==='salary_rate_diff'||m==='rate_diff';}
function zpHasBase(m){return m==='salary_rate'||m==='salary_rate_diff'||m==='salary';}
function zpHasDiff(m){return m==='salary_rate_diff'||m==='rate_diff';}
// расшифровка записи ЗП одной строкой (карточка сотрудника и «Прибыль»)
function zpCalcText(r,sep){if(!r||r.mode==='manual'||!r.mode)return 'вручную';
  // итог по каждой части, без формулы: «оклад 400 000 ₸ + заказы 279 550 ₸ + разница 615 010 ₸»; нулевые части не пишем
  // у частей «за заказ» — сколько заказов (просьба владельца 13.12.2026)
  // и тариф за заказ: «заказы 279 550 ₸ (5 591 шт × 50 ₸)» (просьба владельца 13.12.2026)
  const out=[],add=(t,v,n,rt)=>{if(v)out.push(t+' '+zpMoney(v)+(n?' ('+Number(n).toLocaleString('ru-RU')+' шт'+(rt?' × '+zpMoney(rt):'')+')':''));};
  if(zpHasBase(r.mode))add('оклад',+r.base||0);
  if(r.rate!=null)add('заказы',(+r.rate||0)*(+r.orders||0),+r.orders||0,+r.rate||0);
  if(r.rate_cs!=null)add('CPA заказы',(+r.rate_cs||0)*(+r.orders_cs||0),+r.orders_cs||0,+r.rate_cs||0);
  if(zpHasDiff(r.mode))add('разница',r.rate_diff!=null?(+r.rate_diff||0)*(+r.orders_diff||0):(+r.diff||0),r.rate_diff!=null?(+r.orders_diff||0):0,r.rate_diff!=null?(+r.rate_diff||0):0);
  return out.join(sep||' + ')||'0 ₸';}
function staffZpHtml(opts){
  // месяц по умолчанию — тот, что смотрят в «Прибыли»: иначе ЗП за ноябрь легко записать в декабрь
  const cur=(opts&&opts.month)||localToday().slice(0,7);
  const months=zpMonthList();if(!months.includes(cur))months.push(cur);
  return `<div class="field full" id="u_zp" style="border:1px solid var(--line,#e3e6ee);border-radius:12px;padding:12px">
    <label style="font-size:15px">ЗП</label>
    <div class="grid2" style="margin-top:6px">
      <div class="field"><label>Должность</label><select id="zp_pos"></select>
        <span class="hint">ЗП записывается отдельно по каждой должности. Должности назначаются в «Сотрудниках».</span></div>
      <div class="field"><label>Месяц</label><select id="zp_month">${months.map(m=>`<option value="${m}" ${m===cur?'selected':''}>${zpMonthName(m)}</option>`).join('')}</select></div>
      <div class="field"><label>Как считать</label><select id="zp_mode">${ZP_MODES.map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></div>
      <div class="field" id="zp_f_base" style="display:none"><label>Оклад за месяц, ₸</label><input id="zp_base" inputmode="decimal" placeholder="0"></div>
      <div class="field" id="zp_f_amount"><label>Полученная ЗП за месяц, ₸</label><input id="zp_amount" inputmode="decimal" placeholder="0"></div>
      <div class="field" id="zp_f_rate" style="display:none"><label>Заказы · тариф за заказ, ₸</label><input id="zp_rate" inputmode="decimal" placeholder="0"></div>
      <div class="field" id="zp_f_orders" style="display:none"><label>Заказы · объём за месяц</label>
        ${zpSrcSelect('orders')}<input id="zp_orders" inputmode="numeric" placeholder="считаем…">
        <span class="hint" id="zp_count_hint"></span></div>
      <div class="field" id="zp_f_rate_cs" style="display:none"><label>CPA заказы · тариф за заказ, ₸</label><input id="zp_rate_cs" inputmode="decimal" placeholder="0"></div>
      <div class="field" id="zp_f_orders_cs" style="display:none"><label>CPA заказы · объём за месяц</label>
        ${zpSrcSelect('orders_cs')}<input id="zp_orders_cs" inputmode="numeric" placeholder="считаем…">
        <span class="hint" id="zp_count_hint_cs"></span></div>
      <div class="field" id="zp_f_diff" style="display:none"><label>Разница · тариф за заказ, ₸</label><input id="zp_rate_diff" inputmode="decimal" placeholder="0"></div>
      <div class="field" id="zp_f_diff_n" style="display:none"><label>Разница · объём за месяц</label>
        ${zpSrcSelect('orders_diff')}<input id="zp_orders_diff" inputmode="numeric" placeholder="считаем…">
        <span class="hint" id="zp_count_hint_diff"></span></div>
    </div>
    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-top:8px">
      <div>Итого по должности: <b id="zp_total">0 ₸</b> <span class="muted" id="zp_month_all"></span></div>
      <span class="hint" id="zp_state"></span>
    </div>
    <div id="zp_list" style="margin-top:10px"><span class="muted">Загружаем…</span></div>
    <div class="field" style="margin-top:10px"><label>Постоянный оклад, ₸ (если месяц не заполнен)</label><input id="u_salary" inputmode="decimal" placeholder="загружаем…" disabled><span class="hint">Берётся, когда за месяц запись не сделана. Пишется кнопкой «Сохранить».</span></div>
  </div>`;
}
function staffZpBind(pid,opts){
  let rows=[],loaded=false,dirty=false,shownM='',shownP='';   // shownM/shownP — чей месяц и должность сейчас в полях
  // объёмы заказов, которые можно вписать руками: поле → колонка записи
  const ZP_MAN=[['zp_orders','orders'],['zp_orders_cs','orders_cs'],['zp_orders_diff','orders_diff']];
  const cur=()=>$('zp_month').value, mode=()=>$('zp_mode').value, pos=()=>$('zp_pos').value;
  const recNow=()=>rows.find(x=>x.month===cur()&&(x.position||'')===pos());
  // должности для выбора: основная и дополнительные из карточки сотрудника
  // плюс должности, по которым за выбранный месяц уже есть запись
  const posOpts=()=>{const out=[];const add=v=>{v=String(v||'').trim();if(!out.includes(v))out.push(v);};
    const pr=(S.profiles||[]).find(x=>x.id===pid)||{};
    add(pr.position);(Array.isArray(pr.extra_positions)?pr.extra_positions:[]).forEach(add);
    rows.filter(r=>r.month===cur()).forEach(r=>add(r.position));
    return out;};
  const paintPos=()=>{const el=$('zp_pos');if(!el)return;const was=el.value;const list=posOpts();
    el.innerHTML=list.map(v=>`<option value="${esc(v)}">${esc(v||'— без должности —')}</option>`).join('');
    el.value=list.includes(was)?was:list[0];};
  const total=()=>{if(mode()==='manual'){const a=zpNum($('zp_amount').value);return isNaN(a)?NaN:(a||0);}
    const md=mode(),v=['zp_rate','zp_orders','zp_rate_cs','zp_orders_cs','zp_base','zp_rate_diff','zp_orders_diff'].map(k=>zpNum($(k).value));if(v.some(x=>isNaN(x)))return NaN;
    let t=zpHasRate(md)?(v[0]||0)*(v[1]||0)+(v[2]||0)*(v[3]||0):0;if(zpHasBase(md))t+=v[4]||0;if(zpHasDiff(md))t+=(v[5]||0)*(v[6]||0);
    return Math.round(t*100)/100;};
  const paintMode=()=>{const md=mode(),po=zpHasRate(md);$('zp_f_amount').style.display=md==='manual'?'':'none';
    ['zp_f_rate','zp_f_orders','zp_f_rate_cs','zp_f_orders_cs'].forEach(k=>$(k).style.display=po?'':'none');
    $('zp_f_base').style.display=zpHasBase(md)?'':'none';['zp_f_diff','zp_f_diff_n'].forEach(k=>$(k).style.display=zpHasDiff(md)?'':'none');paintTotal();zpAuto();};
  const paintTotal=()=>{const t=total();$('zp_total').textContent=isNaN(t)?'— проверьте числа':zpMoney(t);paintState();};
  // что записано и есть ли несохранённое: пишется нижней кнопкой «Сохранить» карточки
  const paintState=()=>{const el=$('zp_state');if(!el||!loaded)return;const r=recNow(),tpl=tplNow();const c=check();
    el.textContent=(r?'сохранено '+fmtDateTime(r.updated_at):tpl?'оклад и тарифы перенесены из записи за '+zpMonthName(tpl.month)+' — за этот месяц считается само, запись не сохранена':'за этот месяц по этой должности ещё не записано')+(c.need||c.error?' · изменено — запишется кнопкой «Сохранить» внизу':'');};
  /* Запись за месяц есть — показываем её. Нет — ПЕРЕНОС С ПРОШЛОГО МЕСЯЦА (db/126): способ расчёта, оклад,
     тарифы и источники объёма берутся из последней более ранней записи этой должности, а объём считается
     за выбранный месяц. В базу ничего не пишется, пока человек что-то не поменяет: «Прибыль» считает
     такой месяц сама, тем же правилом (staff_salary_month_rows). В будущие месяцы не переносим. */
  const tplNow=()=>{if(recNow()||cur()>localToday().slice(0,7))return null;
    return rows.filter(x=>x.month<cur()&&(x.position||'')===(pos()||'')).sort((a,b)=>b.month.localeCompare(a.month))[0]||null;};
  const fill=()=>{paintPos();const r=recNow(),tpl=tplNow(),src0=r||tpl;
    const mAll=rows.filter(x=>x.month===cur());
    $('zp_month_all').textContent=mAll.length>1?'· всего за месяц по '+mAll.length+' должн.: '+zpMoney(mAll.reduce((a,x)=>a+(+x.total||0),0)):'';
    const g=k=>src0&&src0[k]!=null?src0[k]:'';
    $('zp_mode').value=src0?src0.mode:'manual';
    $('zp_amount').value=g('amount');$('zp_rate').value=g('rate');$('zp_rate_cs').value=g('rate_cs');$('zp_base').value=g('base');$('zp_rate_diff').value=g('rate_diff');
    const mf=src0&&Array.isArray(src0.manual_fields)?src0.manual_fields:[],vs=src0&&src0.vol_src&&typeof src0.vol_src==='object'?src0.vol_src:{};
    ZP_MAN.forEach(([k,f])=>{const el=$(k),se=$('zp_src_'+f);
      const src=vs[f]&&ZP_SRC.some(x=>x[0]===vs[f])?vs[f]:(mf.includes(f)?'manual':'');
      if(se)se.value=src;
      // объём своей записи — как записан; у перенесённой считается заново, а вписанный руками (фиксированный) переходит как есть
      el.value=r&&r[f]!=null?r[f]:(tpl&&src==='manual'&&tpl[f]!=null?tpl[f]:'');
      if(src==='manual')el.dataset.man='1';else delete el.dataset.man;
      el.dataset.was=(!r&&tpl&&src==='manual'&&tpl[f]!=null)?zpMonthName(tpl.month):'';});
    ['zp_count_hint','zp_count_hint_cs','zp_count_hint_diff'].forEach(k=>$(k).textContent='');
    dirty=false;shownM=cur();shownP=pos()||'';paintMode();};
  const paintList=()=>{const el=$('zp_list');if(!el)return;
    if(!rows.length){el.innerHTML='<span class="muted">Записанных месяцев пока нет.</span>';return;}
    el.innerHTML=`<table class="resp-table" style="font-size:13px"><thead><tr><th>Месяц</th><th>Должность</th><th>Расчёт</th><th>Итого</th><th></th></tr></thead><tbody>${rows.map(r=>`<tr>
      <td data-label="Месяц"><a href="#" data-zpm="${esc(r.month)}" data-zpp="${esc(r.position||'')}">${esc(zpMonthName(r.month))}</a></td>
      <td data-label="Должность">${esc(r.position||'—')}</td>
      <td data-label="Расчёт">${esc(zpCalcText(r,' + ')).replace(/ \+ /g,'<br>')}</td>
      <td data-label="Итого"><b>${zpMoney(r.total)}</b></td>
      <td><button type="button" class="btn ghost" data-zpdel="${esc(r.id)}" style="color:#c0392b">Удалить</button></td></tr>`).join('')}</tbody></table>`;
    el.querySelectorAll('[data-zpm]').forEach(a=>a.onclick=e=>{e.preventDefault();$('zp_month').value=a.dataset.zpm;paintPos();$('zp_pos').value=a.dataset.zpp;go();});
    el.querySelectorAll('[data-zpdel]').forEach(b=>b.onclick=async()=>{const r=rows.find(x=>x.id===b.dataset.zpdel);if(!r)return;
      if(!confirm('Удалить ЗП за '+zpMonthName(r.month)+(r.position?' · '+r.position:'')+'?'))return;
      const {error}=await sb.from('staff_salary_months').delete().eq('id',r.id);
      if(error){toast(dbErrText(error));return;}
      rows=rows.filter(x=>x.id!==r.id);logAction&&logAction('delete','staff_salary_months',{entity_id:pid,entity_label:r.month,meta:{total:r.total}});
      paintList();fill();toast('Удалено');});};
  const load=async()=>{const {data,error}=await sb.from('staff_salary_months').select('*').eq('profile_id',pid).order('month',{ascending:false});
    // колонка manual_fields (db/122): пока её нет, поле в запись не шлём — иначе не сохранится весь месяц
    if(zpManReady===null){const t=await sb.from('staff_salary_months').select('manual_fields').limit(1);zpManReady=!t.error;}
    if(zpSrcReady===null){const t=await sb.from('staff_salary_months').select('vol_src').limit(1);zpSrcReady=!t.error;}
    if(!$('zp_list'))return;
    if(error){$('zp_list').innerHTML=`<span class="muted">Не загрузилось: ${esc(dbErrText(error))}</span>`;$('zp_state').textContent='ЗП за месяц сейчас не запишется';return;}
    rows=data||[];loaded=true;
    // за текущий месяц ничего нет — открываем последний записанный
    const cm=localToday().slice(0,7);
    if(!(opts&&opts.month)&&!rows.some(r=>r.month===cm)){const last=rows.find(r=>r.month<=cm);if(last&&[...$('zp_month').options].some(o=>o.value===last.month))$('zp_month').value=last.month;}
    paintList();fill();};
  $('zp_mode').onchange=()=>{dirty=true;paintMode();};
  ['zp_amount','zp_rate','zp_orders','zp_rate_cs','zp_orders_cs','zp_base','zp_rate_diff','zp_orders_diff'].forEach(k=>$(k).oninput=()=>{dirty=true;if(/^zp_orders/.test(k)&&String($(k).value).trim()!==''){$(k).dataset.man='1';$(k).dataset.was='';const se=$('zp_src_'+k.slice(3));if(se)se.value='manual';}paintTotal();});
  // стёрли объём и ушли из поля — отметка «вписано руками» снимается, подставляется посчитанное
  ZP_MAN.forEach(([k,f])=>$(k).onchange=()=>{if(String($(k).value).trim()===''){delete $(k).dataset.man;const se=$('zp_src_'+f);if(se&&se.value==='manual')se.value='';zpAuto();}});
  // сменили источник объёма: «вписать руками» — число остаётся и ждёт ввода, остальное — считается заново
  ZP_MAN.forEach(([k,f])=>{const se=$('zp_src_'+f);if(!se)return;se.onchange=()=>{dirty=true;
    if(se.value==='manual'){$(k).dataset.man='1';zpAuto();paintTotal();$(k).focus();}
    else{delete $(k).dataset.man;$(k).value='';zpAuto();paintTotal();}};});
  // объём заказов считается сам: пустое поле заполняется подсчётом за месяц (правка руками остаётся)
  const zpCnt={};
  const zpAuto=()=>{const md=mode();if(!zpHasRate(md))return;const m=cur();const sl=/привлек/i.test(pos()||'');
    [['zp_orders','zp_count_hint',sl?'sales':'all',zpHasRate(md)],['zp_orders_cs','zp_count_hint_cs',sl?'sales_cs':'cs',zpHasRate(md)],['zp_orders_diff','zp_count_hint_diff',sl?'sales_diff':'all',zpHasDiff(md)]].forEach(([inp,hid,kind,on])=>{
      if(!on)return;const el=$(inp),hint=$(hid);
      const se=$('zp_src_'+inp.slice(3)),src=se?se.value:'';
      if(src==='manual'){hint.textContent=String(el.value).trim()===''?'впишите объём за этот месяц':(el.dataset.was?'число вписано руками — перенесено из записи за '+el.dataset.was+'; за этот месяц другое — впишите его':'число вписано руками — оно и считается');return;}
      if(src){const key2=m+'|src:'+src;hint.textContent='считаем…';
        if(!zpCnt[key2])zpCnt[key2]=sb.rpc('staff_month_volume',{p_month:m,p_src:src}).then(({data,error})=>{if(error||data==null)throw error||new Error('нет ответа');return +data||0;});
        zpCnt[key2].then(n=>{if(cur()!==m||se.value!==src)return;hint.textContent='посчитано: '+zpSrcName(src)+' за '+zpMonthName(m);
          if(String(el.value).trim()!==String(n)){el.value=n;paintTotal();}},
          e=>{delete zpCnt[key2];if(cur()===m)hint.textContent='не удалось посчитать: '+dbErrText(e)+' — выберите «вписать руками»';});
        return;}
      const key=m+'|'+kind;
      const put=d=>{if(cur()!==m)return;if(d.basis==='sales_none'){hint.textContent='сотрудника нет в справочнике «Менеджеры по продажам» (по ФИО и телефону) — впишите руками';return;}hint.textContent=(d.basis==='sales'?'посчитано: заказы, где он стоит менеджером по продажам (месяц по дате забора)':d.basis==='sales_diff'?'посчитано: его почтовые заказы у партнёров с заполненной «Долей менеджера · почта»':d.basis==='sales_cpa'?'посчитано: заказы «Fullfilment» за месяц у партнёров CPA, где он указан привлекателем (Партнёры → Fullfilment)':d.basis==='logist_opl'?'посчитано: оплаченные курьерские заказы Fullfilment, где он «Админ» или «Оператор логистики», по ДАТЕ ОПЛАТЫ в этом месяце; его заказов с доставкой в месяце — '+(d.total||0)+', оплачено':d.basis==='logist'?'посчитано: заказы Fullfilment, где он «Админ логистики», с датой доставки в этом месяце (из них выкуплено '+(d.opl||0)+')':d.basis==='courier'?'посчитано: заказы CPA со статусом курьера «выкуп» за месяц':d.basis==='filled_cs'?'посчитано: курьерские заказы, заполненные сотрудником за месяц':'посчитано: все заказы, заполненные сотрудником за месяц')+' — '+d.orders;
        if(!el.dataset.man&&String(el.value).trim()!==String(d.orders)){const was=el.value.trim();el.value=d.orders;paintTotal();
          if(was!==''&&was!=='0')hint.textContent+=' · было сохранено '+was+' — новое число запишется кнопкой «Сохранить» внизу';}
        else if(el.dataset.man&&String(el.value).trim()!==String(d.orders))hint.textContent+=' · в поле число, вписанное руками, — оно и считается. Сотрите его, чтобы подставилось посчитанное';};
      hint.textContent='считаем…';
      if(!zpCnt[key])zpCnt[key]=sb.rpc('staff_month_orders',{p_profile:pid,p_month:m,p_kind:kind}).then(({data,error})=>{if(error||!data)throw error||new Error('нет ответа');return data;});
      zpCnt[key].then(put,e=>{delete zpCnt[key];if(cur()===m)hint.textContent='не удалось посчитать: '+dbErrText(e)+' — впишите руками';});});};
  // ЧТО БЫ ЗАПИСАЛОСЬ: строка с экрана, нужна ли запись и что мешает.
  // Запись есть — пишем, когда экран от неё отличается (в том числе подставленным подсчётом).
  // Записи нет — пишем, только если человек что-то вписал; пустое «вручную» — нечего писать.
  const check=(m0,p0)=>{
    if(!loaded)return {need:false};
    const m=m0||cur(),md=mode(),t=total(),ps=p0!=null?p0:(pos()||''),r=rows.find(x=>x.month===m&&(x.position||'')===ps);
    const row={profile_id:pid,month:m,position:ps,mode:md,total:t,
      amount:md==='manual'?(zpNum($('zp_amount').value)||0):null,
      rate:zpHasRate(md)&&zpNum($('zp_rate').value)!==null?zpNum($('zp_rate').value):null,
      orders:zpHasRate(md)&&zpNum($('zp_rate').value)!==null?Math.round(zpNum($('zp_orders').value)||0):null,
      rate_cs:zpHasRate(md)&&zpNum($('zp_rate_cs').value)!==null?zpNum($('zp_rate_cs').value):null,
      orders_cs:zpHasRate(md)&&zpNum($('zp_rate_cs').value)!==null?Math.round(zpNum($('zp_orders_cs').value)||0):null,
      base:zpHasBase(md)?(zpNum($('zp_base').value)||0):null,
      rate_diff:zpHasDiff(md)?(zpNum($('zp_rate_diff').value)||0):null,
      orders_diff:zpHasDiff(md)?Math.round(zpNum($('zp_orders_diff').value)||0):null,
      diff:zpHasDiff(md)?Math.round((zpNum($('zp_rate_diff').value)||0)*(zpNum($('zp_orders_diff').value)||0)*100)/100:null};
    // объём, вписанный руками, запоминается в записи: при следующем открытии подсчёт его не заменит
    if(zpManReady)row.manual_fields=ZP_MAN.filter(([k,f])=>$(k).dataset.man&&row[f]!=null).map(([,f])=>f);
    if(zpSrcReady){const vs={};ZP_MAN.forEach(([k,f])=>{const se=$('zp_src_'+f);if(se&&se.value&&se.value!=='manual'&&row[f]!=null)vs[f]=se.value;});row.vol_src=vs;}
    if(!r){
      if(!dirty)return {need:false};
      if(md==='manual'&&String($('zp_amount').value).trim()==='')return {need:false};
    }
    const what='ЗП за '+zpMonthName(m)+': ';
    if(isNaN(t))return {error:what+'проверьте числа — только цифры, не меньше нуля'};
    if(md==='manual'&&zpNum($('zp_amount').value)===null)return {error:what+'впишите полученную ЗП (или удалите запись месяца в списке ниже)'};
    if(md==='per_order'&&zpNum($('zp_rate').value)===null&&zpNum($('zp_rate_cs').value)===null)return {error:what+'впишите тариф за заказы или за CPA заказы'};
    if(zpHasBase(md)&&zpNum($('zp_base').value)===null)return {error:what+'впишите оклад'};
    if(r){
      const n=x=>x==null||x===''?null:+x, mf=x=>[...(x||[])].sort().join();
      const diff=r.mode!==row.mode||['amount','rate','orders','rate_cs','orders_cs','base','rate_diff','orders_diff','total'].some(f=>n(r[f])!==n(row[f]))
        ||(zpManReady&&mf(r.manual_fields)!==mf(row.manual_fields))
        ||(zpSrcReady&&ZP_MAN.some(([,f])=>((r.vol_src||{})[f]||'')!==((row.vol_src||{})[f]||'')));
      if(!diff)return {need:false};
    }
    return {need:true,row};};
  const save=async row=>{
    const m=row.month,ps=row.position,t=row.total;
    row.updated_at=new Date(nowMs()).toISOString();row.updated_by=(S.me&&S.me.id)||null;
    const {data,error}=await sb.from('staff_salary_months').upsert(row,{onConflict:'profile_id,month,position'}).select().single();
    if(error)return {error:dbErrText(error)};
    // должность, которой у сотрудника ещё нет, дописываем: иначе запись ЗП повиснет на должности без хозяина
    {const pr=(S.profiles||[]).find(x=>x.id===pid);
     if(pr&&ps&&ps!==(pr.position||'').trim()&&!(pr.extra_positions||[]).includes(ps)){
       const ex=[...(pr.extra_positions||[]),ps];const {error:pe}=await sb.from('profiles').update({extra_positions:ex}).eq('id',pid);
       if(!pe)pr.extra_positions=ex;}}
    rows=rows.filter(x=>!(x.month===m&&(x.position||'')===ps));rows.push(data);rows.sort((a,c)=>c.month.localeCompare(a.month)||(a.position||'').localeCompare(c.position||'','ru'));
    logAction&&logAction('update','staff_salary_months',{entity_id:pid,entity_label:zpMonthName(m)+(ps?' · '+ps:''),meta:{mode:row.mode,total:t,position:ps}});
    if(typeof profitSalMonthRows!=='undefined')profitSalMonthRows=null;
    // сотрудника с первой записью ЗП база сама ставит в «Зарплаты» «Прибыли» (db/124) — список там надо перечитать
    if(typeof profitSalaries!=='undefined'&&Array.isArray(profitSalaries)&&!profitSalaries.some(x=>x.profile_id===pid))profitSalaries=null;
    if($('zp_list')){paintList();fill();}
    return {note:'ЗП за '+zpMonthName(m)+(ps?' ('+ps+')':'')+': '+zpMoney(t)};};
  staffZpApi={check,save};
  // ПЕРЕШЛИ НА ДРУГОЙ МЕСЯЦ ИЛИ ДОЛЖНОСТЬ, не нажав «Сохранить»: вписанное руками предлагаем записать сразу —
  // нижняя кнопка пишет только то, что сейчас в полях. Подставленный подсчёт без правок руками не пишется.
  const go=async()=>{
    if(loaded&&dirty&&shownM){const c=check(shownM,shownP),nm=zpMonthName(shownM)+(shownP?' ('+shownP+')':'');
      if(c.need){if(confirm('Записать ЗП за '+nm+' — '+zpMoney(c.row.total)+'?\n\nОК — записать и перейти. «Отмена» — перейти без записи.')){
          const z=await save(c.row);toast(z.error?'Не записалось: '+z.error:z.note+' — записано');}}
      else if(c.error&&!confirm(c.error+'\n\nПерейти без записи?')){$('zp_month').value=shownM;paintPos();$('zp_pos').value=shownP;return;}}
    fill();};
  $('zp_month').onchange=go;$('zp_pos').onchange=go;
  paintMode();load();
}
// ПОСТОЯННЫЙ ОКЛАД (staff_salaries, db/117) — поле u_salary внутри блока ЗП
function staffSalaryLoad(pid){
  const el0=$('u_salary');if(!el0)return;el0.dataset.pid=pid;
  sb.from('staff_salaries').select('salary').eq('profile_id',pid).maybeSingle().then(({data,error})=>{
    const el=$('u_salary');if(!el||el.dataset.pid!==pid)return;
    if(error){el.placeholder='не загрузилось';return;}
    const v=data?(+data.salary||0):0;
    el.dataset.was=String(v);el.value=v?String(v):'';el.placeholder='0';el.disabled=false;
  }).catch(()=>{const el=$('u_salary');if(el&&el.dataset.pid===pid)el.placeholder='не загрузилось';});
}
// что в поле оклада: {} — писать нечего (не загрузилось или не меняли), {error}, {value,was}
function staffSalaryRead(){
  const el=$('u_salary');if(!el||el.disabled)return {};
  const raw=String(el.value||'').replace(/\s/g,'').replace(',','.');
  const v=raw===''?0:parseFloat(raw);
  if(!isFinite(v)||v<0)return {error:'Постоянный оклад — число не меньше нуля'};
  const was=+el.dataset.was||0;
  return v===was?{}:{value:v,was};
}
// запись оклада; возвращает текст ошибки или ''
async function staffSalaryWrite(pid,name,value,was){
  const {error}=await sb.from('staff_salaries').upsert({profile_id:pid,salary:value,updated_at:new Date(nowMs()).toISOString(),updated_by:(S.me&&S.me.id)||null});
  if(error)return dbErrText(error);
  const el=$('u_salary');if(el&&el.dataset.pid===pid)el.dataset.was=String(value);
  if(typeof profitSalaryMap!=='undefined'&&profitSalaryMap)profitSalaryMap[pid]=value;
  if(value>0&&typeof profitSalaries!=='undefined'&&Array.isArray(profitSalaries)&&!profitSalaries.some(x=>x.profile_id===pid))profitSalaries=null;
  logAction&&logAction('update','staff_salaries',{entity_id:pid,entity_label:name||'',meta:{was:was||0,now:value}});
  return '';
}
let staffZpKindRow=null;  // строка profit_salaries сотрудника, открытого в карточке
function staffModal(id){
  const u=S.profiles.find(x=>x.id===id);if(!u)return;
  /* курьера правит не только администратор: тот, у кого «Сотрудники → редактирование»
     (руководитель отдела К/С), меняет курьеру логин, номер курьера, номер в KET и звонки из приложения.
     База и update-user проверяют то же самое: только карточки курьеров. */
  const cOk=isAdmin()||(can('users','edit')&&(u.role==='courier'||((S.roles.find(r=>r.id===u.role_id)||{}).base_type==='courier')));
  const kindNow=u.courier_kind||courierKindByRole(S.roles.find(r=>r.id===u.role_id));
  const holderNow=staffKaspiHolder(id,kindNow);
  const kaspi='';
  showModal('Карточка сотрудника',`
    <div class="grid2 st-card">
      <div class="st-sec">Сотрудник</div>
      <div class="field"><label>ФИО</label><input id="u_name" value="${esc(u.full_name||'')}"></div>
      ${Object.prototype.hasOwnProperty.call(u,'emp_status')?`<div class="field"><label>Статус</label><select id="u_est" ${(isAdmin()||cOk)&&u.id!==(S.me&&S.me.id)?'':'disabled'}><option value="active" ${u.emp_status!=='fired'?'selected':''}>Работает</option><option value="fired" ${u.emp_status==='fired'?'selected':''}>Уволен</option></select>${u.emp_status==='fired'&&u.fired_at?`<span class="hint">Уволен ${esc(fmtDateTime(u.fired_at))}</span>`:''}<span class="hint">«Уволен» закрывает вход в CRM и в приложение; «Работает» — открывает снова.</span></div>`:''}
      <div class="field"><label>Город</label><select id="u_city"><option value="">—</option>${S.cities.map(c=>`<option value="${c.id}" ${u.city_id===c.id?'selected':''}>${esc(c.name)}</option>`).join('')}</select></div>
      <div class="st-sec">Вход в CRM</div>
      <div class="field"><label>Телефон для входа</label><input id="u_phone" inputmode="numeric"></div>
      <div class="field"><label>Email (логин)</label><input id="u_email" value="${esc(u.email||'')}"><span class="hint">Для входа по email. Если задан телефон — вход также по телефону.</span></div>
      <div class="st-sec">Должность и отдел</div>
      <div class="field"><label>Должность</label><input id="u_pos" list="staffPosDl" value="${esc(u.position||'')}">${staffPosDatalist()}</div>
      ${typeof deptReady==='function'&&deptReady()&&deptAll().length?`<div class="field"><label>Отдел</label><select id="u_dept" ${isAdmin()?'':'disabled'}>${deptOptions(deptOf(u.id))}</select>${isAdmin()?'':'<span class="hint">Отдел меняет администратор.</span>'}</div>`:''}
      ${typeof deptPctReady==='function'&&deptReady()&&deptAll().length&&deptPctReady()?deptPositions(u).map((ps,i)=>{
        const cur=deptPctOfPos(u.id,ps);
        return `<div class="field"><label>Проценты — в отдел${deptPositions(u).length>1?' · '+esc(ps):''}</label><select data-udeptpct="${esc(ps)}" data-udeptpctmain="${i===0?1:0}" ${isAdmin()?'':'disabled'}>
          <option value="">— туда же, где оклад —</option>${deptAll().map(d=>`<option value="${esc(d.id)}" ${cur===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}</select>${i===0?'<span class="hint">Оклад считается в отделе выше, а тариф за заказы и разница — в выбранном здесь. Сотрудник числится в обоих.</span>':''}</div>`;}).join(''):''}
      ${typeof deptPosReady==='function'&&deptReady()&&deptAll().length&&deptPosReady()&&deptPositions(u).length>1?deptPositions(u).slice(1).map((ps,i)=>{
        const raw=(u.dept_by_position||{})[ps];const cur=raw==='-'?'-':(raw&&deptAll().some(d=>d.id===raw)?raw:'');
        return `<div class="field"><label>Отдел · ${esc(ps)}</label><select data-udeptx="${esc(ps)}" ${isAdmin()?'':'disabled'}>
          <option value="">— как у основной должности —</option>${deptAll().map(d=>`<option value="${esc(d.id)}" ${cur===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}<option value="-" ${cur==='-'?'selected':''}>— без отдела —</option></select></div>`;}).join(''):''}
      ${isAdmin()||Object.prototype.hasOwnProperty.call(u,'extra_positions')?`<div class="field full"><label>Дополнительные должности</label><input type="hidden" id="u_pos2" value="${esc((u.extra_positions||[]).join(', '))}">
        <div id="u_pos2_box" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center"></div>
        <select id="u_newpos" hidden style="margin-top:6px;width:100%"></select>
        <span class="hint">Если сотрудник работает на нескольких должностях. Зарплата по каждой должности вписывается в разделе «Прибыль» → «Зарплаты».</span></div>`:''}
      ${Object.prototype.hasOwnProperty.call(u,'salary_resp_id')?`<div class="field full"><label>Ответственный по ЗП</label><input id="u_zpresp" autocomplete="off" placeholder="${isAdmin()?'Начните печатать фамилию…':'— не выбран —'}" value="${u.salary_resp_id?esc(userNameById(u.salary_resp_id)):''}" data-selid="${esc(u.salary_resp_id||'')}" ${isAdmin()?'':'disabled'}><span class="hint">${isAdmin()?'Выберите из списка сотрудников. Очистите поле — ответственного не будет.':'Ответственного меняет администратор.'}</span></div>`:''}
      ${Object.prototype.hasOwnProperty.call(u,'pay_period')?`<div class="field"><label>Расчётный период ЗП</label><select id="u_payper" ${isAdmin()?'':'disabled'}>${[['','— не задан —'],['daily','Ежедневно'],['week','Еженедельно'],['half','По полмесяца'],['month','Раз в месяц']].map(([v,l])=>`<option value="${v}" ${(u.pay_period||'')===v?'selected':''}>${l}</option>`).join('')}</select><span class="hint">По нему в «Движении денежных средств» подставляется сумма ЗП к выплате.</span></div>`:''}
      ${isAdmin()&&typeof staffZpHtml==='function'?`<div class="st-sec">Зарплата</div>
      <div class="field"><label>Тип расхода в «Прибыли»</label><select id="u_zpkind">${(typeof PROFIT_COST_KINDS!=='undefined'?PROFIT_COST_KINDS:[['common','Общий']]).map(([k,l])=>`<option value="${k}" ${k==='common'?'selected':''}>${l}</option>`).join('')}</select>
        <span class="hint">То же, что в «Прибыли» → «Зарплаты». ЗП можно менять и там, и здесь.</span></div>
      <div id="u_zpbox" style="grid-column:1/-1"></div>`:''}
      <div class="st-sec">Роль и доступ</div>
      <div class="field full"><label>Роль</label><select id="u_role">
        <option value="">— не назначена —</option>
        ${S.roles.map(r=>`<option value="${r.id}" ${u.role_id===r.id?'selected':''}>${esc(r.name)}</option>`).join('')}</select>
        <span class="hint">Для курьеров: назначьте роль с базовым типом «Курьер», затем привяжите этот аккаунт в справочнике курьеров.</span></div>
      <div class="field full" id="u_kind_field" style="display:none"><label>Тип курьера</label><select id="u_kind">
        ${(()=>{
          // Пустой тип раньше показывался как «Курьер по заказам», и первое же сохранение
          // карточки записывало заборщику чужой тип — он пропадал из своего справочника.
          // Теперь при пустом берём тип из названия роли.
          const k=u.courier_kind||courierKindByRole(S.roles.find(r=>r.id===u.role_id));
          return `<option value="pickup" ${k==='pickup'?'selected':''}>Курьер заборщик</option>
        <option value="order" ${k==='order'?'selected':''}>Курьер доставщик</option>`;
        })()}</select>
        <span class="hint">Определяет, в каком справочнике курьеров появится этот аккаунт для привязки.</span></div>
      ${(isAdmin()&&Object.prototype.hasOwnProperty.call(u,'ket_logist_ids')&&/логистик/i.test(String((S.roles.find(r=>r.id===u.role_id)||{}).name||'')))?`<div class="field"><label>Номер в KET (админ / оператор логистики)</label><input id="u_ketlog" placeholder="например 101 · несколько через запятую" value="${esc(u.ket_logist_ids||'')}">
        <span class="hint">Номер этого сотрудника в панели KET. По нему синхронизация подставляет его в «Админ логистики» и «Оператор логистики» заказов Fullfilment, которые ему присвоили в KET.</span></div>`:''}
      ${(isAdmin()&&Object.prototype.hasOwnProperty.call(u,'admin_city_ids'))?`<div class="field full" id="u_acity_field" style="display:none"><label>Города городского администратора</label>
        <div class="st-acity" id="u_acity">${S.cities.map(c=>`<label><input type="checkbox" value="${c.id}" ${(u.admin_city_ids||[]).includes(c.id)?'checked':''}> ${esc(c.name)}</label>`).join('')}</div>
        <span class="hint">Сотрудник с ролью «Городской администратор…» видит в разделе «Курьеры города» курьеров отмеченных городов (город курьера — из его карточки). Ничего не отмечено — раздел пуст.</span></div>`:''}
      <div class="field" id="u_cno_field" style="display:none"><label>Номер курьера</label><input id="u_cno" inputmode="numeric" maxlength="6" value="${u.courier_no?esc(u.courier_no):''}" ${cOk?'':'disabled'}>
        <span class="hint" id="u_cno_hint"></span>
        ${cOk&&Object.prototype.hasOwnProperty.call(u,'ket_courier_ids')?`<label style="margin-top:10px">Номер курьера в KET</label><input id="u_ketcno" placeholder="например 1212 · несколько через запятую" value="${esc(u.ket_courier_ids||'')}">
        <span class="hint">Номер этого курьера в панели KET. По нему синхронизация ставит наш номер курьера в заказы «Fullfilment», которые KET присвоил ему.</span>`:''}
        ${Object.prototype.hasOwnProperty.call(u,'courier_tariff')?`<label style="margin-top:10px">Тариф курьера, ₸</label><input id="u_ctariff" inputmode="decimal" placeholder="например 1000" value="${u.courier_tariff!=null?esc(u.courier_tariff):''}" ${cOk?'':'disabled'}>
        <span class="hint">Сколько курьер получает за заказ. Пока только хранится и в расчёты не входит.</span>`:''}
        ${cOk&&Object.prototype.hasOwnProperty.call(u,'app_calls')?`<label class="pom-paid" style="margin-top:10px"><input type="checkbox" id="u_appcalls" ${u.app_calls?'checked':''}> Звонки через приложение <span class="pom-paidhint">(курьер звонит клиенту из приложения через интернет, а не со своей сим-карты; без галочки — как раньше, через номер компании)</span></label>`:''}</div>
      <div class="field full"><label class="pom-paid"><input type="checkbox" id="u_bar" ${u.works_baraholka?'checked':''}> Работает по заявкам на забор, заказам и партнёрам Барахолки</label>
        <span class="hint">Открывает заявки на забор Барахолки, её заказы и её партнёров. Остальные с той же ролью эту галочку не получают.</span></div>
      ${isAdmin()&&Object.prototype.hasOwnProperty.call(u,'cpa_sum_mail')?`<div class="field full"><label class="pom-paid"><input type="checkbox" id="u_sum_mail" ${u.cpa_sum_mail?'checked':''}> Менять сумму почтовых заказов Fullfilment</label>
        <span class="hint">Только почтовые заказы. Каждое изменение суммы записывается: кто, когда, было, стало и на сколько — Fullfilment → «Действие» → «Журнал изменений сумм».</span></div>`:''}
      ${isAdmin()&&Object.prototype.hasOwnProperty.call(u,'logist_free')?`<div class="field full"><label class="pom-paid"><input type="checkbox" id="u_logist_free" ${u.logist_free?'checked':''}> Менять статус посылки и дату у заказов других операторов логистики</label>
        <span class="hint">Для оператора логистики: заказы, закреплённые за другим оператором, ему тоже открыты. Закрепление за прежним оператором при этом не меняется.</span></div>`:''}
      ${isAdmin()?staffViewPrefsHtml(u):''}
      ${holderNow?`<div class="st-sec" id="u_kaspi_sec">Взаиморасчёты: счёт курьеру</div>
      <div class="field full" id="u_kaspi_field"><label>Номер Kaspi курьера — на него приходит счёт, когда курьер сдаёт собранные деньги</label><input id="u_kaspi" inputmode="numeric" ${typeof stCanIssue==="function"&&stCanIssue()?"":"disabled"}><span class="hint">${typeof stCanIssue==="function"&&stCanIssue()?"":"Меняет только тот, у кого право «Взаиморасчёты → редактирование». "}Это не номер терминала Kaspi Pay (его кассир вписывается в блоке «Терминал Kaspi Pay курьера»), не телефон входа и не WhatsApp. Можно оставить пустым.</span></div>`:''}
      ${(isAdmin()||(typeof courierStatusUnlocker==='function'&&courierStatusUnlocker()))&&u.courier_no?`<div class="st-sec">Терминал Kaspi Pay курьера</div><div class="field full" id="u_kterm"><div class="hint">Загружаем…</div></div>`:''}
    </div>`,
    async()=>{
      const roleId=val('u_role');
      const baseType=(S.roles.find(r=>r.id===roleId)||{}).base_type||'';
      // синхронизируем старое текстовое поле role для серверного RLS (current_role_name)
      const legacy=baseType==='admin'?'admin':baseType==='courier'?'courier':'manager';
      const courier_kind=baseType==='courier'?val('u_kind'):null;
      const newPhone=phoneVal('u_phone');
      const newEmail=val('u_email').trim();
      // изменился ли логин (телефон или email)?
      const phoneChanged=newPhone!==(u.phone||'');
      const emailChanged=newEmail!==(u.email||'')&&newEmail!=='';
      if(phoneChanged||emailChanged){
        const tAdm=u.role==='admin'||((S.roles.find(r=>r.id===u.role_id)||{}).base_type==='admin');
        if(!isAdmin()&&!(can('users','edit')&&!tAdm&&id!==S.me?.id)){stTabShow('main');toast('Менять логин может только администратор (остальным сотрудникам — и тот, у кого право «Сотрудники → редактирование»)');return false;}
        toast('Обновляем данные входа…');
        const payload={user_id:id};
        if(phoneChanged&&newPhone)payload.phone=newPhone;
        if(emailChanged)payload.email=newEmail;
        const out=await callUpdateUser(payload);
        if(out.error){
          if(staffPhoneTaken(out.error)&&phoneChanged){stTabShow('main');alert(staffTakenMessage(newPhone));return false;}
          stTabShow('main');alert('Не удалось изменить логин:\n\n'+out.error);return false;
        }
        // подхватываем новый email из ответа
        if(out.email)u.email=out.email;
      }
      /* не администратор правит карточку НЕ курьера: база даёт ему только логин (его записал update-user),
         остальные поля этой карточки меняет администратор */
      if(!cOk){if(phoneChanged||emailChanged){u.phone=newPhone;toast('Номер для входа сохранён · остальные поля этой карточки меняет администратор');renderStaff&&renderStaff();return true;}
        stTabShow('main');toast('Эту карточку меняет администратор — здесь можно сменить только номер для входа');return false;}
      const row={full_name:val('u_name').trim(),phone:newPhone,city_id:val('u_city')||null,
        position:val('u_pos').trim(),...($('u_pos2')?{extra_positions:staffPosList($('u_pos2').value).filter(x=>x!==val('u_pos').trim())}:{}),role_id:roleId||null,role:legacy,courier_kind,
        works_baraholka:!!($('u_bar')&&$('u_bar').checked)};
      // номер курьера — у доставщика и у заборщика; пустое поле база заполнит следующим свободным
      if(baseType==='courier'&&cOk&&$('u_cno')){
        const no=staffCourierNoVal('u_cno');
        if(no===null){stTabShow('access');toast('Номер курьера — целое число');return false;}
        if(no){const hb=staffCourierNoBusy(no,id);if(hb){stTabShow('access');toast('Номер '+no+' уже у сотрудника «'+(hb.full_name||'—')+'»');return false;}}
        if((no||null)!==(u.courier_no||null))row.courier_no=no||null;
      }
      // звонки из приложения — и доставщику, и заборщику; меняет администратор
      if((isAdmin()||cOk)&&$('u_est')&&val('u_est')!==(u.emp_status||'active'))row.emp_status=val('u_est');
      if(isAdmin()&&$('u_dept'))row.department_id=val('u_dept')||null;
      if(isAdmin()&&$('u_zpresp')){const el=$('u_zpresp');const rid=el.value.trim()?(el.dataset.selid||''):'';
        if(el.value.trim()&&!rid){stTabShow('zp');toast('Ответственного по ЗП выберите из списка или очистите поле');return false;}
        row.salary_resp_id=rid||null;}
      if(isAdmin()&&$('u_payper'))row.pay_period=val('u_payper')||null;
      // отделы дополнительных должностей: пусто — «как у основной», запись не нужна
      if(isAdmin()&&$('u_dept')&&typeof deptPosReady==='function'&&deptPosReady()){
        const map=Object.assign({},u.dept_by_position&&typeof u.dept_by_position==='object'?u.dept_by_position:{});
        document.querySelectorAll('[data-udeptx]').forEach(el=>{if(el.value)map[el.dataset.udeptx]=el.value;else delete map[el.dataset.udeptx];});
        // должность убрали из карточки — её исключение больше не нужно
        const keep=new Set(row.extra_positions||u.extra_positions||[]);Object.keys(map).forEach(k=>{if(!keep.has(k))delete map[k];});
        if(JSON.stringify(map)!==JSON.stringify(u.dept_by_position||{}))row.dept_by_position=map;}
      // отдел для процентов по должностям: пусто — «туда же, где оклад», запись не нужна
      if(isAdmin()&&$('u_dept')&&typeof deptPctReady==='function'&&deptPctReady()&&document.querySelector('[data-udeptpct]')){
        const pmap={};
        document.querySelectorAll('[data-udeptpct]').forEach(el=>{if(!el.value)return;
          // основную должность могли переименовать в этой же карточке — ключом идёт новое название
          const key=el.dataset.udeptpctmain==='1'?val('u_pos').trim():el.dataset.udeptpct;
          if(el.dataset.udeptpctmain==='1'||(row.extra_positions||u.extra_positions||[]).includes(key))pmap[key]=el.value;});
        if(JSON.stringify(pmap)!==JSON.stringify(u.pct_dept_by_position||{}))row.pct_dept_by_position=pmap;}
      if(baseType==='courier'&&cOk&&$('u_ctariff')){const t=val('u_ctariff').replace(/\s/g,'').replace(',','.');
        if(t&&!(/^\d+(\.\d+)?$/.test(t))){stTabShow('access');toast('Тариф курьера — число');return false;}
        const tv=t?+t:null;if(tv!==(u.courier_tariff!=null?+u.courier_tariff:null))row.courier_tariff=tv;}
      if(cOk&&$('u_appcalls'))row.app_calls=baseType==='courier'&&!!$('u_appcalls').checked;
      if(isAdmin()&&$('u_sum_mail')&&!!$('u_sum_mail').checked!==!!u.cpa_sum_mail)row.cpa_sum_mail=!!$('u_sum_mail').checked;
      if(isAdmin()&&$('u_logist_free')&&!!$('u_logist_free').checked!==!!u.logist_free)row.logist_free=!!$('u_logist_free').checked;
      let ketBackfill=false;
      if(cOk&&$('u_ketcno')){const v=val('u_ketcno').split(/[\s,;]+/).filter(Boolean);
        if(v.some(x=>!/^\d{1,9}$/.test(x))){stTabShow('access');toast('Номер курьера в KET — числа через запятую');return false;}
        const j=v.join(', ')||null;
        if(j){const hb=(S.profiles||[]).find(p=>p.id!==id&&String(p.ket_courier_ids||'').split(/[\s,;]+/).some(x=>v.includes(x)));
          if(hb){stTabShow('access');toast('Номер KET уже у сотрудника «'+(hb.full_name||'—')+'»');return false;}}
        if(j!==(u.ket_courier_ids||null)){row.ket_courier_ids=j;ketBackfill=!!j;}}
      let ketLogBackfill=false;
      if(isAdmin()&&$('u_ketlog')){const v=val('u_ketlog').split(/[\s,;]+/).filter(Boolean);
        if(v.some(x=>!/^\d{1,9}$/.test(x))){stTabShow('access');toast('Номер в KET — числа через запятую');return false;}
        const j=v.join(', ')||null;
        if(j){const hb=(S.profiles||[]).find(p=>p.id!==id&&String(p.ket_logist_ids||'').split(/[\s,;]+/).some(x=>v.includes(x)));
          if(hb){stTabShow('access');toast('Этот номер KET уже у сотрудника «'+(hb.full_name||'—')+'»');return false;}}
        if(j!==(u.ket_logist_ids||null)){row.ket_logist_ids=j;ketLogBackfill=!!j;}}
      if(isAdmin()&&$('u_acity')){const ids=[...$('u_acity').querySelectorAll('input:checked')].map(x=>x.value);
        const was=(u.admin_city_ids||[]).slice().sort().join(','),now=ids.slice().sort().join(',');
        if(was!==now)row.admin_city_ids=ids.length?ids:null;}
      if(isAdmin()&&$('u_vp')&&staffViewPrefsReady())row.view_prefs=staffViewPrefsRead();
      /* ДОЛЖНОСТЬ УБРАЛИ ИЛИ ПЕРЕИМЕНОВАЛИ, а по ней записана ЗП (вписывается в «Прибыли»).
         Основную переименовали (новой у сотрудника раньше не было) — записи ЗП идут за ней.
         Должность убрали — её записи ЗП удаляются вместе с ней, после вопроса: иначе должность
         продолжала бы жить в «Прибыли» по этим записям. Таблицу читает только администратор. */
      const oldMain=String(u.position||'').trim();
      const oldPs=[oldMain,...(u.extra_positions||[])].filter(Boolean);
      const newPs=[row.position,...(row.extra_positions||u.extra_positions||[])].filter(Boolean);
      const gone=oldPs.filter(x=>!newPs.includes(x));
      let zpRename=null,zpDrop=[];
      if(isAdmin()&&gone.length){
        const {data:zr,error:ze}=await sb.from('staff_salary_months').select('id,month,position,total').eq('profile_id',id).in('position',gone);
        if(!ze&&(zr||[]).length){
          if(gone.includes(oldMain)&&row.position&&!oldPs.includes(row.position))zpRename=[oldMain,row.position];
          zpDrop=zr.filter(r=>!(zpRename&&r.position===zpRename[0]));
          if(zpDrop.length&&!confirm('У сотрудника убраны должности: '+[...new Set(zpDrop.map(r=>r.position))].join(', ')
            +'.\n\nПо ним записана зарплата: '+zpDrop.map(r=>zpMonthName(r.month)+' · '+r.position+' — '+zpMoney(r.total)).join('; ')
            +'.\n\nЭти записи удалятся вместе с должностью. Продолжить?'))return false;
          if(!(zr||[]).some(r=>zpRename&&r.position===zpRename[0]))zpRename=null;
        }
      }
      // ЗП (блок «Зарплата», 05.12.2026): числа проверяем ДО любой записи
      const zpChk=$('u_zpbox')&&staffZpApi?staffZpApi.check():null;
      if(zpChk&&zpChk.error){stTabShow('zp');toast(zpChk.error);return false;}
      const salChk=$('u_zpbox')?staffSalaryRead():{};
      if(salChk.error){stTabShow('zp');toast(salChk.error);return false;}
      const u2=await dbUpdate('profiles',id,row);if(!u2)return false;Object.assign(u,u2);
      // номер KET вписали — уже присланные заказы этого курьера без номера получают наш номер
      if(ketBackfill){try{const {data:nb,error:eb}=await sb.rpc('ket_courier_backfill',{p_profile:id});
        if(eb)throw eb;if(nb)toast('Номер курьера проставлен в '+nb+' заказ(ах) CPA');}catch(e){console.warn('ket_courier_backfill',e);}}
      // номер логиста KET вписали — заказы, где KET присвоил этот номер, получают его имя (если поле у нас пустое)
      if(ketLogBackfill){try{const {data:nl,error:el}=await sb.rpc('ket_logist_backfill',{p_profile:id});
        if(el)throw el;if(nl)toast('Сотрудник проставлен в '+nl+' заказ(ах) Fullfilment');}catch(e){console.warn('ket_logist_backfill',e);}}
      let zpNote='';
      if(zpRename){const {error:re}=await sb.from('staff_salary_months').update({position:zpRename[1]}).eq('profile_id',id).eq('position',zpRename[0]);
        if(re)toast('Карточка сохранена, но записи ЗП не переименовались: '+dbErrText(re));
        else zpNote='записи ЗП перешли на должность «'+zpRename[1]+'»';}
      if(zpDrop.length){const {error:de}=await sb.from('staff_salary_months').delete().in('id',zpDrop.map(r=>r.id));
        if(de)toast('Карточка сохранена, но записи ЗП убранной должности не удалились: '+dbErrText(de));
        else{zpNote=(zpNote?zpNote+', ':'')+'удалено записей ЗП: '+zpDrop.length;
          logAction&&logAction('delete','staff_salary_months',{entity_id:id,entity_label:row.full_name||u.full_name||'',meta:{positions_removed:[...new Set(zpDrop.map(r=>r.position))],records:zpDrop.length}});}}
      if((zpRename||zpDrop.length)&&typeof profitSalMonthRows!=='undefined')profitSalMonthRows=null;
      if($('u_zpbox')){
        const nm=row.full_name||u.full_name||'';
        const goneP=new Set(zpDrop.map(r=>r.position));
        if(zpChk&&zpChk.need&&zpRename&&zpChk.row.position===zpRename[0])zpChk.row.position=zpRename[1];
        const zpWrite=zpChk&&zpChk.need&&!goneP.has(zpChk.row.position);
        // тип расхода — строка profit_salaries: заводим ДО записи ЗП, иначе база заведёт её с «Общим»
        const kind=val('u_zpkind')||'common';
        const pr=staffZpKindRow;
        if(pr&&pr.kind!==kind){const r2=await dbUpdate('profit_salaries',pr.id,{kind});if(r2)Object.assign(pr,r2);}
        else if(!pr&&(zpWrite||(salChk.value>0)||kind!=='common')){
          const r2=await dbInsert('profit_salaries',{profile_id:id,kind,created_by:(S.me&&S.me.id)||null});
          if(r2){staffZpKindRow=r2;logAction&&logAction('create','profit_salaries',{entity_id:r2.id,entity_label:nm});}}
        if(salChk.value!==undefined){const e=await staffSalaryWrite(id,nm,salChk.value,salChk.was);
          if(e)toast('Карточка сохранена, но постоянный оклад не записался: '+e);else zpNote=(zpNote?zpNote+', ':'')+'оклад '+zpMoney(salChk.value);}
        if(zpWrite){const z=await staffZpApi.save(zpChk.row);
          if(z.error)toast('Карточка сохранена, но ЗП за месяц не записалась: '+z.error);else zpNote=(zpNote?zpNote+', ':'')+z.note;}
        if(typeof profitSalaries!=='undefined')profitSalaries=null;
        if(typeof profitSalMonthRows!=='undefined')profitSalMonthRows=null;
      }
      // номер взаиморасчётов шлём, только если его ИЗМЕНИЛИ и у человека есть право «Взаиморасчёты»:
      // поле приходит заполненным с сервера, и каждое сохранение карточки иначе пыталось бы записать его снова
      const kEl0=$('u_kaspi');
      const kaspiPhone=(kEl0&&!kEl0.disabled&&phoneVal('u_kaspi')!==(kEl0.dataset.loaded||''))?phoneVal('u_kaspi'):'';
      if(kaspiPhone&&typeof settlementsSaveKaspi==='function'){
        const holder=staffKaspiHolder(id,courier_kind);
        if(!holder&&baseType==='admin'){stTabShow('kaspi');toast('Номер Kaspi администратора сохраните в разделе «Взаиморасчёты с отправителями Jyldam»');return false;}
        // без карточки в справочнике курьеров номер взаиморасчётов записать некуда — карточку
        // сотрудника это не останавливает (поле в таком случае и не показывается)
        if(holder){const ph=await settlementsSaveKaspi(holder[0],holder[1],kaspiPhone);
          if(ph&&ph.error){stTabShow('kaspi');toast('Карточка сохранена, но номер Kaspi для взаиморасчётов не записан: '+ph.error);return false;}}
      }
      // терминал Kaspi Pay курьера: нижняя «Сохранить» карточки записывает и его поля (галочку
      // «Принимать платежи», кассира, ИП), если их меняли — раньше их сохраняла только своя кнопка блока
      const ktSave=$('u_kterm')&&$('u_kterm').querySelector('[id^="kaspiSave_"]');
      let ktNote='';
      if(ktSave&&ktSave._dirty&&ktSave._dirty()){
        if(!(await ktSave._save())){stTabShow('kaspi');toast('Карточка сохранена, но терминал Kaspi Pay не сохранён — причина выше');return false;}
        ktNote='терминал Kaspi Pay сохранён';}
      if(id===S.me.id){await loadMe({user:{id:S.me.id,email:S.me.email}});buildNav();}
      if(ktNote)zpNote=(zpNote?zpNote+', ':'')+ktNote;
      toast((kaspiPhone&&$('u_kaspi_field')?'Сохранено, номер Kaspi записан':'Сохранено')+(zpNote?' · '+zpNote:''));
      // карточку открывают и из «Прибыли» → «Зарплаты»: перерисовываем тот раздел, где человек стоит
      if(S.tab==='profit'&&typeof renderProfit==='function')renderProfit();else renderUsers();return true;});
  attachPhone('u_phone',u.phone);
  attachPhone('u_kaspi',kaspi);
  // блок «Зарплата» — тот же, что в «Прибыли» → «Зарплаты» (staffZpHtml / staffZpBind)
  staffZpKindRow=null;
  if($('u_zpbox')){
    const zm=(typeof profitSalMonth!=='undefined'&&profitSalMonth)||localToday().slice(0,7);
    staffZpApi=null;$('u_zpbox').innerHTML=staffZpHtml({month:zm});staffZpBind(id,{month:zm});staffSalaryLoad(id);
    sb.from('profit_salaries').select('*').eq('profile_id',id).maybeSingle().then(({data})=>{
      if(!data||!$('u_zpkind'))return;staffZpKindRow=data;$('u_zpkind').value=data.kind||'common';}).catch(()=>{});}
  // «Ответственный по ЗП» (05.12.2026): поле с поиском по сотрудникам (bindSearchDropdown из js/05)
  if($('u_zpresp')&&isAdmin()&&typeof bindSearchDropdown==='function'){
    bindSearchDropdown('u_zpresp',(S.profiles||[]).slice().sort((a,b)=>(a.full_name||'').localeCompare(b.full_name||'','ru'))
      .map(p=>({id:p.id,name:(p.full_name||p.email||'—')+(p.position?' — '+p.position:'')})),it=>{if(it)$('u_zpresp').value=userNameById(it.id);});}
  // ДОПОЛНИТЕЛЬНЫЕ ДОЛЖНОСТИ — плашками: «✕» убирает, «＋ Должность» открывает список должностей,
  // которые уже есть у сотрудников (одна и та же должность должна называться одинаково).
  // В базу уходит кнопкой «Сохранить» карточки.
  const paintPos2=()=>{const box=$('u_pos2_box'),inp=$('u_pos2');if(!box||!inp)return;
    box.innerHTML=staffPosList(inp.value).map(x=>`<span class="pill" style="display:inline-flex;align-items:center;gap:6px">${esc(x)}<button type="button" data-upos2del="${esc(x)}" title="Убрать должность" aria-label="Убрать должность" style="border:0;background:none;color:#c0392b;cursor:pointer;font-size:14px;line-height:1;padding:2px 4px">✕</button></span>`).join('')
      +`<button type="button" class="btn ghost" id="u_addpos" title="Добавить сотруднику ещё одну должность">＋ Должность</button>`;
    box.querySelectorAll('[data-upos2del]').forEach(b=>b.onclick=()=>{inp.value=staffPosList(inp.value).filter(x=>x!==b.dataset.upos2del).join(', ');paintPos2();});
    $('u_addpos').onclick=()=>{const sel=$('u_newpos');if(!sel)return;
      if(!sel.hidden){sel.hidden=true;return;}                      // повторное нажатие прячет список
      const have=new Set([val('u_pos').trim(),...staffPosList(inp.value)]);
      sel.innerHTML=`<option value="">— выберите должность —</option>${staffAllPositions().filter(x=>!have.has(x)).map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('')}<option value="__new">✎ Другая — вписать название…</option>`;
      sel.hidden=false;sel.focus();};};
  paintPos2();
  if($('u_newpos'))$('u_newpos').onchange=()=>{const sel=$('u_newpos'),inp=$('u_pos2');let v=sel.value;if(!v||!inp)return;
    if(v==='__new')v=String(prompt('Название новой должности')||'').trim();
    sel.hidden=true;sel.value='';if(!v)return;
    const l=staffPosList(inp.value);if(!l.includes(v)&&v!==val('u_pos').trim())l.push(v);inp.value=l.join(', ');paintPos2();};
  // номер Kaspi приходит с сервера взаиморасчётов уже в открытую карточку; если человек успел
  // начать вводить свой — не трогаем
  const kEl=$('u_kaspi');
  if($('u_kterm')&&typeof kaspiStaffTerminal==='function')kaspiStaffTerminal(u);
  if(kEl&&holderNow&&typeof settlementsKaspiPhone==='function'){
    kEl.dataset.forUser=id;kEl.setAttribute('placeholder','загружаем…');
    settlementsKaspiPhone(holderNow[0],holderNow[1]).then(k=>{
      const el=$('u_kaspi');
      if(!el||el.dataset.forUser!==id)return;
      el.setAttribute('placeholder','(___) ___-__-__');
      if(el.dataset.phone||!k)return;
      el.dataset.phone=phoneStored(k);el.value=el.dataset.phone?fmt10(el.dataset.phone):'';
      el.dataset.loaded=phoneVal('u_kaspi');
    }).catch(()=>{const el=$('u_kaspi');if(el&&el.dataset.forUser===id)el.setAttribute('placeholder','(___) ___-__-__');});
  }
  const paintUCno=()=>{const h=$('u_cno_hint'),el=$('u_cno');if(!h||!el)return;
    const inn=staffIntNo(String(el.value||'').trim());
    h.textContent=inn?('Внутренний номер телефона — '+inn+'. Доставщику этот же номер вписывают заказу в «Fullfilment». Пусто — база поставит следующий свободный.')
      :'Внутренний номер телефона — 2000 + номер курьера. Пусто — база поставит следующий свободный.';};
  const ur=$('u_role');const toggleUKind=()=>{const bt=(S.roles.find(r=>r.id===ur.value)||{}).base_type;
    $('u_kind_field').style.display=bt==='courier'?'':'none';
    if($('u_cno_field'))$('u_cno_field').style.display=bt==='courier'?'':'none';
    if($('u_acity_field'))$('u_acity_field').style.display=/^городской\s+администратор/i.test(String((S.roles.find(r=>r.id===ur.value)||{}).name||'').trim())?'':'none';
    paintUCno();};
  if($('u_cno'))$('u_cno').oninput=paintUCno;
  if($('u_kind'))$('u_kind').onchange=toggleUKind;
  ur.onchange=()=>{toggleUKind();staffPosFromRole(ur,$('u_pos'));};toggleUKind();
  staffCardTabs();
}
/* КАРТОЧКА СОТРУДНИКА — ВКЛАДКАМИ (просьба владельца 12.12.2026: «одна длинная карточка, каша»).
   Поля НЕ переписаны и не вырезаны: сохранение читает их по id, поэтому вкладка только прячет
   чужие поля классом st-off. Раздел (.st-sec) определяет вкладку всех полей под ним; исключения —
   «Ответственный по ЗП» и «Расчётный период ЗП» (стоят под «Должностью», а относятся к зарплате)
   и «Что видит» (своя вкладка). Вкладки без полей не показываются. Открытая вкладка помнится,
   пока открыта страница. При отказе сохранения карточка сама переходит на вкладку с ошибкой (stTabShow). */
const ST_TABS=[['main','Основное'],['job','Должность и отдел'],['zp','Зарплата'],['access','Роль и доступ'],['view','Что видит'],['kaspi','Kaspi Pay']];
const ST_SEC_TAB={'сотрудник':'main','вход в crm':'main','должность и отдел':'job','зарплата':'zp','роль и доступ':'access'};
let stTabLast='main';
function staffCardTabs(){
  const card=document.querySelector('.modal .st-card');if(!card||card.dataset.tabs)return;
  card.dataset.tabs='1';
  let cur='main';const secs={};
  [...card.children].forEach(el=>{
    if(el.classList.contains('st-sec')){
      const t=el.textContent.trim().toLowerCase();
      cur=ST_SEC_TAB[t]||(/kaspi|взаиморасч/i.test(t)?'kaspi':cur);
      el.dataset.sttab=cur;el.dataset.stsec='1';secs[cur]=(secs[cur]||0)+1;return;
    }
    let k=cur;
    if(el.id==='u_vp')k='view';
    else if(el.querySelector&&el.querySelector('#u_zpresp,#u_payper'))k='zp';
    el.dataset.sttab=k;
  });
  // заголовок раздела нужен только там, где на вкладке разделов несколько
  card.querySelectorAll('[data-stsec]').forEach(el=>{if((secs[el.dataset.sttab]||0)<2)el.dataset.sthead='0';});
  const has=k=>[...card.children].some(el=>el.dataset.sttab===k&&!el.dataset.stsec);
  const tabs=ST_TABS.filter(([k])=>has(k));
  const bar=document.createElement('div');bar.className='st-tabs';bar.id='stTabs';
  bar.innerHTML=tabs.map(([k,l])=>`<button type="button" data-sttabbtn="${k}">${l}</button>`).join('');
  card.parentNode.insertBefore(bar,card);
  bar.onclick=e=>{const b=e.target.closest('[data-sttabbtn]');if(b)stTabShow(b.dataset.sttabbtn);};
  stTabShow(tabs.some(([k])=>k===stTabLast)?stTabLast:'main');
}
function stTabShow(key){
  const card=document.querySelector('.modal .st-card'),bar=document.getElementById('stTabs');if(!card||!bar)return;
  if(!bar.querySelector(`[data-sttabbtn="${key}"]`))return;
  stTabLast=key;
  bar.querySelectorAll('[data-sttabbtn]').forEach(b=>b.classList.toggle('on',b.dataset.sttabbtn===key));
  [...card.children].forEach(el=>el.classList.toggle('st-off',el.dataset.sttab!==key||el.dataset.sthead==='0'));
  const vp=document.getElementById('u_vp');if(vp&&key==='view')vp.open=true;
  const m=card.closest('.modal-body')||card.parentNode;if(m&&m.scrollTop)m.scrollTop=0;
}

/* ---- РОЛИ И ПРАВА ---- */
// Уровень прав одним словом — по нему же красится квадрат в таблице.
// Текстовые «просмотр +СРУ» читались построчно: чтобы понять, кто что может,
// приходилось вчитываться в каждую ячейку. Цвет виден всей таблицей сразу.
function permLevel(p){
  if(!p||!p.view)return 'none';
  const extra=['create','edit','delete'].filter(a=>p[a]);
  if(!extra.length)return 'view';
  return extra.length===3?'full':'partial';
}
const PERM_LEVEL_LABEL={none:'нет доступа',view:'только просмотр',partial:'просмотр + частично',full:'полный доступ'};
// Короткие подписи столбцов: в матрице они стоят вертикально, и «Курьерская доставка»
// растянула бы шапку вдвое. Полное название всё равно видно в подсказке ячейки.
const MODULE_SHORT={pickups:'Заявки',orders:'Jyldam',ket_orders:'Fullfilment',courier:'Курьерская',
  mail:'Почтовая',intercity:'Межгород',cash:'Склад',notify:'Контроль',history:'История',
  directories:'Настройки',finance:'ДДС',greenapi:'Green API',sales:'Продажи'};
const moduleShort=(m,lbl)=>MODULE_SHORT[m]||lbl;
// Точный состав прав — в подсказке при наведении: в таблице он занимал бы место,
// а нужен редко.
function permTitle(p){
  if(!p||!p.view)return 'нет доступа';
  const named=[['create','создание'],['edit','редактирование'],['delete','удаление']]
    .filter(([a])=>p[a]).map(([,l])=>l);
  return named.length?'просмотр + '+named.join(' + '):'только просмотр';
}
function renderRoles(){
  const rows=[...S.roles].sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  const baseLabel={admin:'Админ',staff:'Персонал',courier:'Курьер'};
  const legend=['none','view','partial','full']
    .map(k=>`<span class="rl-leg"><i class="rl-sq rl-${k}"></i>${PERM_LEVEL_LABEL[k]}</span>`).join('');
  const types=['admin','staff','courier']
    .map(k=>`<span class="rl-leg"><i class="rl-dot rl-t-${k}"></i>${baseLabel[k]}</span>`).join('');
  $('usersContent').innerHTML=`
    <div class="rl-bar">
      <div class="rl-bar-l"><b>Уровень доступа:</b>${legend}</div>
      <div class="rl-bar-r"><b>Тип роли:</b>${types}</div>
    </div>
    <div class="panel">
      <div class="panel-head"><h2>Роли</h2><span class="count">${rows.length}</span>
        ${can('users','create')?`<button class="btn primary sm" id="addRole" style="margin-left:auto">＋ Добавить роль</button>`:''}</div>
      <p class="staff-hint">Двойное нажатие по строке открывает роль. Наведите на квадрат — покажет, что именно разрешено.</p>
      <div class="table-scroll rl-scroll"><table class="rl-tbl">
        <thead><tr><th class="rl-name-th">Роль</th>${MODULES.map(([m,lbl])=>
          `<th class="rl-mod-th" title="${esc(lbl)}"><span>${esc(moduleShort(m,lbl))}</span></th>`).join('')}</tr></thead>
        <tbody>${rows.map(r=>`<tr data-rrow="${r.id}">
          <td class="rl-name">
            <i class="rl-tape rl-t-${esc(r.base_type||'staff')}"></i>
            <b>${esc(r.name)}</b>
            <span class="rl-type rl-t-${esc(r.base_type||'staff')}">${esc(baseLabel[r.base_type]||r.base_type||'')}</span>
          </td>
          ${MODULES.map(([m,lbl])=>{
            const p=r.perms&&r.perms[m];
            return `<td class="rl-cell"><i class="rl-sq rl-${permLevel(p)}" title="${esc(lbl)}: ${esc(permTitle(p))}"></i></td>`;
          }).join('')}
        </tr>`).join('')}</tbody></table></div>
    </div>`;
  if($('addRole'))$('addRole').onclick=()=>roleModal();
  $('usersContent').querySelectorAll('[data-rrow]').forEach(tr=>{
    if(can('users','edit'))tr.ondblclick=()=>roleModal(tr.dataset.rrow);
  });
}
async function delRole(id){
  const r=S.roles.find(x=>x.id===id);
  const used=S.profiles.filter(p=>p.role_id===id).length;
  if(used){toast(`Роль используется у ${used} польз. Сначала смените им роль.`);return;}
  if(!confirm(`Удалить роль «${r?.name||''}»?`))return;
  if(await dbDelete('roles',id)){S.roles=S.roles.filter(x=>x.id!==id);toast('Роль удалена');renderUsers();}
}
function roleModal(id){
  const r=id?S.roles.find(x=>x.id===id):{name:'',base_type:'staff',perms:{}};
  const p=r.perms||{};
  const matrix=MODULES.map(([m,mlabel])=>{
    const mp=p[m]||{};
    return `<tr><td style="font-weight:600">${mlabel}</td>${ACTIONS.map(([a])=>`<td style="text-align:center"><input type="checkbox" data-perm="${m}.${a}" ${mp[a]?'checked':''}></td>`).join('')}</tr>`;
  }).join('');
  showModal(id?'Роль':'Новая роль',`
    <div class="field"><label>Название роли</label><input id="r_name" value="${esc(r.name)}" placeholder="Напр. Оператор склада"></div>
    <div class="field"><label>Базовый тип (для безопасности)</label>
      <select id="r_base">
        <option value="admin" ${r.base_type==='admin'?'selected':''}>Админ — полный доступ + управление</option>
        <option value="staff" ${r.base_type==='staff'?'selected':''}>Персонал — видит все данные в разрешённых модулях</option>
        <option value="courier" ${r.base_type==='courier'?'selected':''}>Курьер — видит только свои заявки/заказы</option>
      </select>
      <span class="hint">Базовый тип задаёт серверную защиту. «Курьер» автоматически ограничивает видимость только своими записями.</span></div>
    ${id&&can('users','delete')?`<div class="field" style="margin-top:2px">
      <button type="button" class="btn ghost sm" id="r_del" style="color:var(--rust)">Удалить роль</button>
      <span class="hint">Роль, назначенную кому-то из сотрудников, удалить нельзя — сначала смените им роль.</span></div>`:''}
    <div class="field"><label>Права по модулям</label>
      <table style="font-size:13px;width:100%;border-collapse:collapse"><thead><tr><th style="text-align:left"></th>${ACTIONS.map(([,al])=>`<th style="text-align:center;font-size:11px;text-transform:uppercase;color:var(--muted);padding:6px 4px">${al}</th>`).join('')}</tr></thead>
      <tbody>${matrix}</tbody></table></div>`,
    async()=>{
      const name=val('r_name').trim();if(!name){toast('Укажите название');return false;}
      const perms={};
      MODULES.forEach(([m])=>{perms[m]={};ACTIONS.forEach(([a])=>{const el=document.querySelector(`[data-perm="${m}.${a}"]`);perms[m][a]=!!(el&&el.checked);});});
      const row={name,base_type:val('r_base'),perms};
      if(id){const u=await dbUpdate('roles',id,row);if(!u)return false;Object.assign(S.roles.find(x=>x.id===id),u);}
      else{const u=await dbInsert('roles',row);if(!u)return false;S.roles.push(u);}
      // если изменили свою роль — пересчитать права
      if(id&&S.me.role_id===id)computeMyPerms();
      toast('Сохранено');renderUsers();return true;},{mid:true});
  // Кнопка удаления живёт в карточке: колонку действий из таблицы убрали, она занимала
  // место и мешала читать матрицу прав.
  if($('r_del'))$('r_del').onclick=()=>{
    const ov=document.querySelector('.overlay');if(ov)ov.remove();
    document.body.classList.remove('modal-open');
    delRole(id);
  };
}