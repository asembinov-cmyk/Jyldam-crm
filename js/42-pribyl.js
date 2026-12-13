/* ================= МОДУЛЬ: ПРИБЫЛЬ ================= */
// Только администратору (просьба владельца 04.12.2026). В «Ролях и правах» модуля нет
// намеренно: выдать его другой роли нельзя. Проверка — isAdmin() и в меню, и здесь,
// а в базе таблица закрыта правилом jyldam_is_admin() (db/116).
//
// Блок «Постоянные расходы»: название, сумма в месяц, тип (почта, к/с, общий, Барахолка)
// (с 04.12 ещё «Почта общий» — на почтовые заказы заборов и Барахолку вместе)
// и способ расчёта — фикс или «делится на объём заказов». Таблица profit_fixed_costs.
// В расчёт прибыли эти суммы пока ни во что не входят: «на заказ» здесь только показывается.

const PROFIT_COST_KINDS=[['post','Почта'],['courier','К/С'],['common','Общий'],['baraholka','Jyldam Almaty Baraholka'],['post_bar','Почта общий']];
const PROFIT_CALC_MODES=[['fixed','Фикс'],['per_order','Делится на объём заказов']];
let profitKindFilter='';   // '' — все типы
let profitVol=null;        // {post,courier,common,baraholka,post_bar} — заказов в текущем месяце; null — не считали
let profitVolBusy=false;
let profitCosts=null;      // строки таблицы; null — ещё не грузили
let profitCostsErr='';     // отказ базы: таблицы нет или нет прав
let profitCostsBusy=false;
let profitCostsAt=0;       // когда грузили: после отказа пробуем снова, не чаще раза в 5 секунд

function profitKindName(k){const r=PROFIT_COST_KINDS.find(x=>x[0]===k);return r?r[1]:'—';}
function profitModeName(m){return m==='per_order'?'÷ объём заказов':'Фикс';}
function profitMonthStartIso(){return new Date(localToday().slice(0,7)+'-01T00:00:00').toISOString();}

// Объём заказов текущего месяца (по дате создания) для расходов «делится на заказы».
// Почта / К/С — заказы заборов этого типа доставки, Общий — все заказы заборов, Барахолка — её заказы.
async function profitVolLoad(){
  if(profitVolBusy)return;
  profitVolBusy=true;
  const since=profitMonthStartIso();
  const ids=re=>(S.delivery||[]).filter(x=>re.test(x.name||'')).map(x=>x.id);
  const notBar=q=>q.or('calc_group.is.null,calc_group.neq.baraholka');
  const base=()=>sb.from('orders').select('id',{count:'exact',head:true}).gte('created_at',since);
  const cnt=async q=>{try{const {count,error}=await q;return error?null:(count||0);}catch(e){return null;}};
  const post=ids(/почт/i),cour=ids(/курьер/i);
  const [p,c,m,b]=await Promise.all([
    post.length?cnt(notBar(base().in('delivery_id',post))):Promise.resolve(0),
    cour.length?cnt(notBar(base().in('delivery_id',cour))):Promise.resolve(0),
    cnt(notBar(base())),
    cnt(base().eq('calc_group','baraholka')),
  ]);
  profitVol={post:p,courier:c,common:m,baraholka:b,post_bar:(p==null||b==null)?null:p+b};
  profitVolBusy=false;
  if(S.tab==='profit')renderProfit();
}

function profitPerOrderHtml(c){
  if(c.calc_mode!=='per_order')return '<span class="muted">—</span>';
  if(!profitVol)return '<span class="muted">считаем…</span>';
  const n=profitVol[c.kind];
  if(n==null)return '<span class="muted">не удалось посчитать</span>';
  if(!n)return '<span class="muted">заказов в месяце нет</span>';
  return `<b>${(Math.round((parseFloat(c.amount)||0)/n*100)/100).toLocaleString('ru-RU')} ₸</b> <span class="muted" style="font-size:12px">· ${n.toLocaleString('ru-RU')} зак.</span>`;
}

function profitMoney(n){return Math.round(n||0).toLocaleString('ru-RU')+' ₸';}

async function profitCostsLoad(){
  if(profitCostsBusy)return;
  profitCostsBusy=true;profitCostsAt=Date.now();
  try{
    const {data,error}=await sb.from('profit_fixed_costs').select('*').order('created_at',{ascending:true});
    if(error){profitCostsErr=error.message||'ошибка';profitCosts=[];}
    else{profitCostsErr='';profitCosts=data||[];}
  }catch(e){profitCostsErr=(e&&e.message)||'нет связи';profitCosts=[];}
  profitCostsBusy=false;
  if(S.tab==='profit')renderProfit();
}

function profitCostsHtml(){
  if(profitCosts===null)return '<div class="loading" style="padding:30px">Загружаем…</div>';
  if(profitCostsErr){
    const noTable=/profit_fixed_costs|does not exist|schema cache/i.test(profitCostsErr);
    return `<div class="empty" style="padding:24px"><div class="big">${noTable?'Таблицы постоянных расходов ещё нет':'Не удалось загрузить расходы'}</div>
      ${noTable?'Нужно выполнить SQL db/116 в Supabase.':esc(profitCostsErr)}
      <div class="muted" style="font-size:12px;margin-top:8px">Ответ базы: ${esc(profitCostsErr)}</div>
      <div style="margin-top:12px"><button class="btn primary" id="prRetry">Проверить снова</button></div></div>`;
  }
  if(!profitCosts.length)return '<p class="muted" style="padding:14px 0">Расходов пока нет — нажмите «＋ Создать расход».</p>';
  const tot={post:0,courier:0,common:0,baraholka:0,post_bar:0};let all=0;
  profitCosts.forEach(c=>{const a=parseFloat(c.amount)||0;all+=a;if(tot[c.kind]!=null)tot[c.kind]+=a;});
  const cntBy=k=>profitCosts.filter(c=>c.kind===k).length;
  const rows=profitKindFilter?profitCosts.filter(c=>c.kind===profitKindFilter):profitCosts;
  const chip=(k,l,n)=>`<button class="btn ${profitKindFilter===k?'primary':'ghost'}" data-prf="${k}">${l} · ${n}</button>`;
  const hasPer=rows.some(c=>c.calc_mode==='per_order');
  return `<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 12px">
      ${chip('','Все',profitCosts.length)}${PROFIT_COST_KINDS.map(([k,l])=>chip(k,l,cntBy(k))).join('')}
    </div>
    ${rows.length?`<div class="table-scroll"><table class="resp-table"><thead><tr>
      <th style="width:36px">№</th><th>Расход</th><th>Тип</th><th>Расчёт</th><th>Сумма в месяц</th><th>На заказ</th><th></th></tr></thead><tbody>
    ${rows.map((c,i)=>`<tr>
      <td data-label="№" class="muted">${i+1}</td>
      <td data-label="Расход">${esc(c.name||'—')}</td>
      <td data-label="Тип"><span class="pill">${esc(profitKindName(c.kind))}</span></td>
      <td data-label="Расчёт">${esc(profitModeName(c.calc_mode))}</td>
      <td data-label="Сумма в месяц" style="font-weight:600">${profitMoney(c.amount)}</td>
      <td data-label="На заказ">${profitPerOrderHtml(c)}</td>
      <td data-label="" style="white-space:nowrap"><button class="prf-ib" data-predit="${esc(c.id)}" title="Изменить">✎</button><button class="prf-ib prf-del" data-prdel="${esc(c.id)}" title="Удалить">✕</button></td>
    </tr>`).join('')}
    </tbody></table></div>`:'<p class="muted" style="padding:10px 0">Расходов этого типа нет.</p>'}
    ${hasPer?'<p class="muted" style="font-size:12px;margin:8px 0 0">«На заказ» — сумма в месяц ÷ заказы текущего месяца (по дате создания): Почта и К/С — заказы заборов этого типа доставки, Общий — все заказы заборов, Барахолка — её заказы, Почта общий — почтовые заказы заборов вместе с Барахолкой.</p>':''}
    <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:12px;font-size:14px">
      ${PROFIT_COST_KINDS.map(([k,l])=>`<div>${l}: <b>${profitMoney(tot[k])}</b></div>`).join('')}
      <div>Итого: <b>${profitMoney(all)}</b></div>
      ${profitKindFilter?`<div>По фильтру: <b>${profitMoney(rows.reduce((a,c)=>a+(parseFloat(c.amount)||0),0))}</b></div>`:''}
    </div>`;
}

function profitCostModal(id){
  const ed=id?(profitCosts||[]).find(x=>x.id===id):null;
  if(id&&!ed)return;
  const sel=(a,b)=>a===b?'selected':'';
  showModal(ed?'Изменить постоянный расход':'Новый постоянный расход',`
    <div class="field"><label>Название *</label><input id="pr_name" maxlength="120" placeholder="Например, аренда офиса" value="${ed?esc(ed.name||''):''}"></div>
    <div class="field"><label>Сумма в месяц, ₸ *</label><input id="pr_amount" inputmode="decimal" placeholder="0" value="${ed?esc(String(ed.amount??'')):''}"></div>
    <div class="field"><label>Тип *</label><select id="pr_kind">
      <option value="">— выберите —</option>
      ${PROFIT_COST_KINDS.map(([k,l])=>`<option value="${k}" ${sel(ed&&ed.kind,k)}>${l}</option>`).join('')}
    </select></div>
    <div class="field"><label>Расчёт *</label><select id="pr_mode">
      ${PROFIT_CALC_MODES.map(([k,l])=>`<option value="${k}" ${sel((ed&&ed.calc_mode)||'fixed',k)}>${l}</option>`).join('')}
    </select><div class="muted" style="font-size:12px;margin-top:4px">«Делится на объём заказов» — сумма в месяц делится на число заказов этого типа за месяц.</div></div>`,async()=>{
    const name=($('pr_name').value||'').trim();
    const amount=parseFloat(String($('pr_amount').value||'').replace(/\s/g,'').replace(',','.'));
    const kind=$('pr_kind').value;
    const calc_mode=$('pr_mode').value==='per_order'?'per_order':'fixed';
    if(!name){toast('Введите название расхода');return false;}
    if(!isFinite(amount)||amount<0){toast('Сумма — число не меньше нуля');return false;}
    if(!kind){toast('Выберите тип расхода');return false;}
    if(ed){
      const row=await dbUpdate('profit_fixed_costs',ed.id,{name,amount,kind,calc_mode,updated_at:new Date(nowMs()).toISOString()});
      if(!row)return false;
      const was=`${ed.name} · ${profitMoney(ed.amount)} · ${profitKindName(ed.kind)} · ${profitModeName(ed.calc_mode)}`;
      Object.assign(ed,row);
      logAction&&logAction('update','profit_fixed_costs',{entity_id:ed.id,entity_label:name,meta:{was}});
      toast('Расход изменён');
      renderProfit();
      return true;
    }
    const row=await dbInsert('profit_fixed_costs',{name,amount,kind,calc_mode,created_by:(S.me&&S.me.id)||null});
    if(!row)return false;
    (profitCosts=profitCosts||[]).push(row);
    logAction&&logAction('create','profit_fixed_costs',{entity_id:row.id,entity_label:name});
    toast('Расход добавлен');
    renderProfit();
    return true;
  },{saveLabel:ed?'Сохранить':'Создать'});
}

async function profitCostDelete(id){
  const c=(profitCosts||[]).find(x=>x.id===id);
  if(!c)return;
  if(!confirm(`Удалить расход «${c.name}» (${profitMoney(c.amount)})?`))return;
  const ok=await dbDelete('profit_fixed_costs',id);
  if(!ok)return;
  profitCosts=profitCosts.filter(x=>x.id!==id);
  logAction&&logAction('delete','profit_fixed_costs',{entity_id:id,entity_label:c.name});
  toast('Расход удалён');
  renderProfit();
}

/* ---------- Зарплаты (04.12.2026) ----------
   Строка блока — сотрудник и тип расхода (profit_salaries). Сумму в строке не храним: это запись
   ЗП за месяц (staff_salary_months) или постоянный оклад (staff_salaries). Вписываются они в окне
   зарплаты этого раздела (profitSalModal) — в карточке сотрудника блока ЗП больше нет. */
let profitSalaries=null, profitSalaryMap=null, profitSalErr='', profitSalBusy=false, profitSalAt=0;
let profitSalMonth='';
let profitSalPos='';        // фильтр должности: '' — все, '-' — без должности
let profitSalCity='';       // город внутри ВЫБРАННОЙ должности или отдела: '' — все, '-' — город не указан; без них не действует
let profitSalDept='';       // фильтр отдела: '' — все, id отдела, '-' — без отдела (js/43)
let profitSalQ='';
let profitSalSort={k:'',dir:1}; // сортировка по столбцу: '' — как добавляли          // поиск по ФИО или сумме        // ГГГГ-ММ, по умолчанию текущий
let profitSalMonthRows=null;  // {profile_id: запись staff_salary_months} за выбранный месяц; null — не грузили
let profitSalMonthBusy=false;
async function profitSalMonthLoad(){
  if(profitSalMonthBusy)return;profitSalMonthBusy=true;
  // месяц не выбран — открываем последний заполненный (не позже текущего): за текущий месяц
  // ЗП обычно ещё не записана, и блок показал бы «не указана» у всех
  if(!profitSalMonth){
    try{const cur=localToday().slice(0,7);
      const {data}=await sb.from('staff_salary_months').select('month').lte('month',cur).order('month',{ascending:false}).limit(1);
      profitSalMonth=(data&&data[0]&&data[0].month)||cur;}catch(e){profitSalMonth=localToday().slice(0,7);}
  }
  const m=profitSalMonth;
  /* ЗП за месяц отдаёт база (staff_salary_month_rows, db/126): записи месяца + ПЕРЕНЕСЁННЫЕ — у должности
     за этот месяц записи нет, и берётся последняя более ранняя (оклад, тарифы, источники объёма), а объём
     заказов посчитан за этот месяц. Функции ещё нет — читаем одни записи месяца, как раньше. */
  try{let list=null;
    const a=await sb.rpc('staff_salary_month_rows',{p_month:m});
    if(!a.error&&Array.isArray(a.data))list=a.data;
    else{const {data,error}=await sb.from('staff_salary_months').select('profile_id,position,mode,total,rate,orders,rate_cs,orders_cs,base,diff,rate_diff,orders_diff').eq('month',m);
      list=error?[]:(data||[]);}
    // у сотрудника на нескольких должностях записей за месяц несколько — по одной на должность
    profitSalMonthRows={};list.forEach(r=>(profitSalMonthRows[r.profile_id]=profitSalMonthRows[r.profile_id]||[]).push(r));}
  catch(e){profitSalMonthRows={};}
  profitSalMonthBusy=false;if(S.tab==='profit')renderProfit();
}

async function profitSalLoad(){
  if(profitSalBusy)return;
  profitSalBusy=true;profitSalAt=Date.now();
  try{
    const [a,b]=await Promise.all([
      sb.from('profit_salaries').select('*').order('created_at',{ascending:true}),
      sb.from('staff_salaries').select('profile_id,salary')]);
    const err=a.error||b.error;
    if(err){profitSalErr=err.message||'ошибка';profitSalaries=[];profitSalaryMap={};}
    else{profitSalErr='';profitSalaries=a.data||[];profitSalaryMap={};(b.data||[]).forEach(r=>profitSalaryMap[r.profile_id]=+r.salary||0);}
  }catch(e){profitSalErr=(e&&e.message)||'нет связи';profitSalaries=[];profitSalaryMap={};}
  profitSalBusy=false;
  if(S.tab==='profit')renderProfit();
}
function profitStaffName(id){const p=(S.profiles||[]).find(x=>x.id===id);return p?(p.full_name||p.email||'—'):'сотрудник удалён';}
function profitStaffPos(id){const p=(S.profiles||[]).find(x=>x.id===id);if(!p)return '';const r=(S.roles||[]).find(x=>x.id===p.role_id);return p.position||(r?r.name:'');}
// город сотрудника — из его карточки (profiles.city_id); '' — не указан
function profitStaffCityId(id){const p=(S.profiles||[]).find(x=>x.id===id);return p&&p.city_id?p.city_id:'';}
function profitCityName(cid){const c=(S.cities||[]).find(x=>x.id===cid);return c?c.name:'город удалён';}
// заборщик — сотрудник, у которого среди должностей есть «…заборщ…»; город в фильтре относится только к ним
function profitCityOk(r){return !profitSalCity||profitStaffCityId(r.profile_id)===(profitSalCity==='-'?'':profitSalCity);}
// ОТДЕЛЫ (js/43, db/123): отдел сотрудника — из его карточки; '' — без отдела или справочника ещё нет
function profitDeptOn(){return typeof deptReady==='function'&&deptReady()&&deptAll().length>0;}
function profitDeptOf(r){return profitDeptOn()?deptOf(r.profile_id):'';}
function profitDeptOk(r){return !profitSalDept||(profitDeptOf(r)||'-')===profitSalDept;}
// порядок отделов — как в справочнике, «Без отдела» последним
function profitDeptKeys(rows){const have=new Set(rows.map(profitDeptOf));const out=deptAll().map(d=>d.id).filter(id=>have.has(id));if(have.has(''))out.push('');return out;}
function profitDeptLabel(id){return id?deptName(id):'Без отдела';}
function profitDeptKeysOf(ids){const have=new Set(ids);const out=deptAll().map(d=>d.id).filter(id=>have.has(id));if(have.has(''))out.push('');return out;}
/* ЧЕЛОВЕК ДЕЛИТСЯ ПО ДОЛЖНОСТЯМ (просьба владельца 04.12.2026, вечер): у сотрудника с несколькими
   должностями в «Зарплатах» строка на каждую должность с её суммой за месяц, и каждая строка стоит в
   отделе СВОЕЙ должности (deptOfPos, js/43). Должность без суммы отдельной строки не получает: она
   дописывается к строке того же отдела, а если такой нет — даёт строку с нулём, чтобы человек был
   виден в этом отделе. Часть: {r — строка profit_salaries, dept, pos:[должности], sum, key — должность с суммой}. */
function profitParts(r){
  const id=r.profile_id, byPos=profitSalByPos(id), recs=profitSalRecs(id);
  const all=[...new Set([...profitStaffPositions(id),...Object.keys(byPos)])];if(!all.length)all.push('');
  const on=profitDeptOn();
  const dOf=p=>!on?'':(typeof deptOfPos==='function'?deptOfPos(id,p):deptOf(id));
  // ОКЛАД И ПРОЦЕНТЫ МОГУТ БЫТЬ В РАЗНЫХ ОТДЕЛАХ (deptPctOfPos, js/43): оклад должности остаётся в её отделе,
  // а всё сверх оклада (тариф за заказы, CPA заказы, разница) уходит строкой в отдел процентов.
  const pOf=p=>on&&typeof deptPctOfPos==='function'?deptPctOfPos(id,p):'';
  // сколько в сумме должности оклада: «вручную» и «оклад» — вся сумма, «оклад + тариф…» — поле оклада, чистый тариф — ноль
  const baseOf=p=>{const mine=recs.filter(x=>String(x.position||'').trim()===p);
    if(!mine.length)return byPos[p]||0;            // записей месяца нет — постоянный оклад
    return mine.reduce((a,x)=>{const t=+x.total||0;
      const b=(!x.mode||x.mode==='manual'||x.mode==='salary')?t:(typeof zpHasBase==='function'&&zpHasBase(x.mode)?Math.min(+x.base||0,t):0);
      return a+b;},0);};
  // куски: {pos, dept, sum, kind} — kind: '' обычная строка должности, 'base' только оклад, 'pct' только проценты
  const pieces=[];
  all.forEach(p=>{const total=byPos[p]||0,d=dOf(p),pd=pOf(p);
    if(!pd){pieces.push({pos:p,dept:d,sum:total,kind:''});return;}
    const b=Math.min(baseOf(p),total);
    pieces.push({pos:p,dept:d,sum:b,kind:'base'});pieces.push({pos:p,dept:pd,sum:total-b,kind:'pct'});});
  const parts=[];
  pieces.filter(x=>x.sum>0).forEach(x=>parts.push({r,dept:x.dept,pos:[x.pos],sum:x.sum,key:x.pos,kind:x.kind}));
  // кусок без суммы отдельной строки не получает: дописывается к строке того же отдела, а если её нет — даёт строку с нулём
  pieces.filter(x=>!(x.sum>0)).forEach(x=>{const ex=parts.find(y=>y.dept===x.dept);
    if(ex){if(!ex.pos.includes(x.pos))ex.pos.push(x.pos);}else parts.push({r,dept:x.dept,pos:[x.pos],sum:0,key:null,kind:x.kind});});
  return parts;
}
function profitPartsAll(){return profitSalList().flatMap(profitParts);}
/* СТРОКИ «ЗАРПЛАТ» = добавленные кнопкой + все, у кого ЗП записана в карточке (04.12.2026).
   Сотрудник с записью ЗП за выбранный месяц (staff_salary_months) или постоянным окладом
   (staff_salaries) показывается, даже если его не добавляли в блок: строка «из карточки»
   (id 'v:'+профиль, тип «Общий»). «Изменить» у такой строки заводит её в profit_salaries. */
function profitSalList(){
  const base=profitSalaries||[];
  const have=new Set(base.map(r=>r.profile_id));
  const extra=[];const seen=new Set();
  const addP=pid=>{if(!pid||have.has(pid)||seen.has(pid))return;seen.add(pid);
    if(!(S.profiles||[]).some(p=>p.id===pid))return;
    extra.push({id:'v:'+pid,profile_id:pid,kind:'common',_virt:true});};
  Object.keys(profitSalMonthRows||{}).forEach(pid=>{if((profitSalMonthRows[pid]||[]).some(r=>+r.total))addP(pid);});
  Object.keys(profitSalaryMap||{}).forEach(pid=>{if(+profitSalaryMap[pid])addP(pid);});
  return base.concat(extra);
}

// откуда сумма этой строки: запись месяца по её должности, а без записей — постоянный оклад
function profitPartSrc(x){const id=x.r.profile_id,rs=profitSalRecs(id);
  const one=r=>(r.mode==='manual'||!r.mode?'вручную за месяц':(typeof zpCalcText==='function'?zpCalcText(r):'тариф'))+profitRecTail(r);
  if(!rs.length)return x.sum?'постоянный оклад':'';
  const pk=x.key!=null?x.key:String((x.pos&&x.pos[0])||'').trim();const mine=rs.filter(r=>String(r.position||'').trim()===pk);
  // строка «только оклад» называет оклад, «только проценты» — расшифровку записи без оклада
  if(x.kind==='base')return mine.length?'оклад'+profitRecTail(mine[0]):'';
  if(x.kind==='pct')return mine.map(r=>one(Object.assign({},r,{base:0}))).join('; ');
  return mine.map(one).join('; ');}
// приписка к расшифровке записи: перенесена ли она с прошлого месяца и чего в ней не хватает
function profitRecTail(r){if(!r)return '';
  return (r.virtual?' · заказы за этот месяц, ставки из записи за '+(typeof zpMonthName==='function'?zpMonthName(r.carried_from):r.carried_from):'')
    +((r.manual_carried||[]).length?' · объём вписан руками, как в прошлой записи':'')
    +((r.need_volume||[]).length?' · объём за месяц не посчитался — нажмите ✎':'');}
function profitOkladOf(id){return profitSalaryMap&&profitSalaryMap[id]!=null?profitSalaryMap[id]:0;}
// ЗП за выбранный месяц: запись месяца из карточки, а если её нет — постоянный оклад
function profitSalRecs(id){return (profitSalMonthRows&&profitSalMonthRows[id])||[];}
function profitSalOf(id){const rs=profitSalRecs(id);return rs.length?rs.reduce((a,r)=>a+(+r.total||0),0):profitOkladOf(id);}
function profitSalSrc(id){const rs=profitSalRecs(id);
  const one=r=>(r.mode==='manual'||!r.mode?'вручную за месяц':(typeof zpCalcText==='function'?zpCalcText(r):'тариф'))+profitRecTail(r);
  if(rs.length===1)return one(rs[0]);
  if(rs.length)return rs.map(r=>(r.position||'без должности')+': '+profitMoney(r.total)).join('; ');
  return profitOkladOf(id)?'постоянный оклад':'';}
// все должности сотрудника: основная, дополнительные из карточки и те, по которым есть ЗП за месяц
function profitStaffPositions(id){const out=[];const add=v=>{v=String(v||'').trim();if(v&&!out.includes(v))out.push(v);};
  add(profitStaffPos(id));const p=(S.profiles||[]).find(x=>x.id===id);(p&&p.extra_positions||[]).forEach(add);
  profitSalRecs(id).forEach(r=>add(r.position));return out;}
function profitStaffPosText(id){return profitStaffPositions(id).join(', ');}
// сумма по каждой должности сотрудника за месяц: по записям месяца, а без них — оклад на основную
function profitSalByPos(id){const rs=profitSalRecs(id);const m={};
  if(rs.length)rs.forEach(r=>{const k=String(r.position||'').trim();m[k]=(m[k]||0)+(+r.total||0);});
  else m[profitStaffPos(id)||'']=profitOkladOf(id);
  return m;}

/* Карточки по должностям над блоками (просьба владельца 04.12.2026): должность, сколько
   сотрудников и сумма ЗП за месяц, выбранный в «Зарплатах». Нажатие — фильтр «Зарплат». */
function profitPosCardsHtml(){
  if(!profitSalaries||!profitSalList().length||profitSalErr)return '';
  const parts=profitPartsAll();
  // должности набора строк: {должность: {n — сколько человек, s — сумма}}; сумма строки относится к её должности с суммой
  const byPosOf=list=>{const g={};
    list.forEach(x=>x.pos.forEach(p=>{(g[p]=g[p]||{n:0,s:0});g[p].n++;if(p===x.key||(x.key===null&&p===x.pos[0]))g[p].s+=x.sum;}));
    return Object.entries(g).sort((a,b)=>b[1].s-a[1].s||a[0].localeCompare(b[0],'ru'));};
  const card=(p,v,dk)=>{const k=p||'-';const on=profitSalPos===k&&(dk===null||profitSalDept===dk);
    return `<button class="prf-pos-card${on?' on':''}" data-prpos="${esc(k)}"${dk===null?'':` data-prposdept="${esc(dk)}"`} title="Показать в «Зарплатах»">
    <span class="prf-pos-name">${esc(p||'Без должности')}</span>
    <b>${profitMoney(v.s)}</b><span class="muted">${v.n} сотр.</span></button>`;};
  // ПЕРВАЯ КАРТОЧКА — «Всего зарплат» по всему модулю (просьба владельца 04.12.2026); нажатие снимает фильтры
  const allSum=parts.reduce((a,x)=>a+x.sum,0),allPeople=new Set(parts.map(x=>x.r.profile_id)).size;
  const total=`<button class="prf-pos-card prf-dept-card prf-total-card${!profitSalDept&&!profitSalPos?' on':''}" data-prall="1" title="Показать всех в «Зарплатах»">
    <span class="prf-pos-name">Всего зарплат</span>
    <b>${profitMoney(allSum)}</b><span class="muted">${allPeople} сотр.</span></button>`;
  if(!profitDeptOn())return `<div class="prf-pos">${total}${byPosOf(parts).map(([p,v])=>card(p,v,null)).join('')}</div>`;
  // ПО ОТДЕЛАМ: одна карточка на отдел — без разбивки по должностям (просьба владельца 04.12.2026)
  // порядок — по сумме ЗП на убывание (просьба владельца 04.12.2026); «Без отдела» всегда последней.
  // Сотрудник с должностями в разных отделах входит в каждый своей частью ЗП (profitParts).
  const dsum=id=>parts.filter(x=>x.dept===id).reduce((a,x)=>a+x.sum,0);
  const dkeys=profitDeptKeysOf(parts.map(x=>x.dept)).sort((a,b)=>(!a)-(!b)||dsum(b)-dsum(a));
  return `<div class="prf-pos">${total}${dkeys.map(id=>{const dk=id||'-';
    const people=new Set(parts.filter(x=>x.dept===id).map(x=>x.r.profile_id)).size;
    return `<button class="prf-pos-card prf-dept-card${profitSalDept===dk?' on':''}" data-prdept="${esc(dk)}" title="Показать отдел в «Зарплатах»">
      <span class="prf-pos-name">${esc(profitDeptLabel(id))}</span>
      <b>${profitMoney(dsum(id))}</b><span class="muted">${people} сотр.</span></button>`;}).join('')}</div>`;
}

function profitSalHtml(){
  if(profitSalaries===null)return '<div class="loading" style="padding:30px">Загружаем…</div>';
  if(profitSalErr){
    const noTable=/profit_salaries|staff_salaries|does not exist|schema cache/i.test(profitSalErr);
    return `<div class="empty" style="padding:24px"><div class="big">${noTable?'Таблиц зарплат ещё нет':'Не удалось загрузить зарплаты'}</div>
      ${noTable?'Нужно выполнить SQL db/117 в Supabase.':''}
      <div class="muted" style="font-size:12px;margin-top:8px">Ответ базы: ${esc(profitSalErr)}</div>
      <div style="margin-top:12px"><button class="btn primary" id="prSalRetry">Проверить снова</button></div></div>`;
  }
  if(!profitSalList().length)return '<p class="muted" style="padding:14px 0">Зарплат пока нет — нажмите «＋ Добавить зарплату» и выберите сотрудника.</p>';
  const tot={post:0,courier:0,common:0,baraholka:0,post_bar:0};let all=0;
  profitSalList().forEach(r=>{const a=profitSalOf(r.profile_id);all+=a;if(tot[r.kind]!=null)tot[r.kind]+=a;});
  // фильтр по должности и поиск по ФИО или сумме (просьба владельца 04.12.2026)
  // СТРОКИ ТАБЛИЦЫ — ЧАСТИ: сотрудник с несколькими должностями даёт строку на должность (profitParts)
  const partsAll=profitPartsAll();
  const posList=[...new Set(partsAll.flatMap(x=>x.pos))].sort((a,b)=>(!a)-(!b)||a.localeCompare(b,'ru'));
  if(profitSalPos&&!posList.includes(profitSalPos==='-'?'':profitSalPos))profitSalPos='';
  const q=profitSalQ.trim().toLowerCase(),qd=q.replace(/\D/g,'');
  const deptOn=profitDeptOn();
  if(profitSalDept&&(!deptOn||(profitSalDept!=='-'&&!deptAll().some(d=>d.id===profitSalDept))))profitSalDept='';
  const inDept=partsAll.filter(x=>!profitSalDept||(x.dept||'-')===profitSalDept);   // строки выбранного отдела (или все)
  const people=list=>new Set(list.map(x=>x.r.profile_id)).size;
  const selPos=profitSalPos?(profitSalPos==='-'?'':profitSalPos):null;
  // ряд городов: выбрана должность — по её сотрудникам; выбран только отдел — по сотрудникам отдела
  const cityParts=selPos!==null?inDept.filter(x=>x.pos.includes(selPos)):profitSalDept?inDept:[];
  const posRows=[...new Set(cityParts.map(x=>x.r))];
  const cityLabel=selPos!==null?(selPos||'Без должности'):profitDeptLabel(profitSalDept==='-'?'':profitSalDept);
  const cityRank=c=>!c?9:/^астана/i.test(profitCityName(c))?0:/^алматы/i.test(profitCityName(c))?1:2;
  const cityIds=[...new Set(posRows.map(r=>profitStaffCityId(r.profile_id)))].sort((a,b)=>cityRank(a)-cityRank(b)||profitCityName(a).localeCompare(profitCityName(b),'ru'));
  if(profitSalCity&&!cityIds.includes(profitSalCity==='-'?'':profitSalCity))profitSalCity='';
  const rows=inDept.filter(x=>{
    if(!profitCityOk(x.r))return false;
    if(selPos!==null&&!x.pos.includes(selPos))return false;
    if(!q)return true;
    if(profitStaffName(x.r.profile_id).toLowerCase().includes(q))return true;
    return !!qd&&/^[\d\s]+$/.test(q)&&String(Math.round(x.sum)).includes(qd);
  });
  if(profitSalSort.k){
    const val={name:x=>profitStaffName(x.r.profile_id),pos:x=>x.pos.join(', '),kind:x=>profitKindName(x.r.kind),
      sum:x=>x.sum,src:x=>profitPartSrc(x)||''}[profitSalSort.k];
    rows.sort((a,b)=>{const x=val(a),y=val(b);return profitSalSort.dir*(typeof x==='number'?x-y:String(x).localeCompare(String(y),'ru'));});
  }
  // группировка по отделам: строки идут блоками в порядке справочника, внутри блока — выбранная сортировка
  if(deptOn){const ord=new Map(profitDeptKeysOf(rows.map(x=>x.dept)).map((k,i)=>[k,i]));rows.sort((a,b)=>ord.get(a.dept)-ord.get(b.dept));}
  const filtered=rows.length!==partsAll.length;
  const cityChip=(v,l,n)=>`<button class="btn ${profitSalCity===v?'primary':'ghost'}" data-prcity="${esc(v)}">${esc(l)} · ${n}</button>`;
  // ряд нужен, только когда у должности есть хоть один сотрудник с городом
  const cityHtml=cityIds.some(Boolean)?`<div class="prf-cities"><span class="muted">${esc(cityLabel)}:</span>${cityChip('','Все города',posRows.length)}${cityIds.map(c=>cityChip(c||'-',c?profitCityName(c):'Город не указан',posRows.filter(r=>profitStaffCityId(r.profile_id)===c).length)).join('')}</div>`:'';
  const filtersHtml=cityHtml+`<div class="filters prf-filters">
      <input id="prSalQ" class="search" placeholder="🔍 Поиск по ФИО или сумме" value="${esc(profitSalQ)}">
      ${deptOn?`<select id="prSalDept"><option value="">Все отделы · ${people(partsAll)} сотр.</option>${profitDeptKeysOf(partsAll.map(x=>x.dept)).map(id=>{const v=id||'-';return `<option value="${esc(v)}" ${profitSalDept===v?'selected':''}>${esc(id?deptName(id):'— без отдела —')} · ${people(partsAll.filter(x=>x.dept===id))} сотр.</option>`;}).join('')}</select>`:''}
      <select id="prSalPos"><option value="">Все должности (${posList.filter(Boolean).length}) · ${people(inDept)} сотр.</option>
        ${posList.map(p=>{const v=p||'-';const n=people(inDept.filter(x=>x.pos.includes(p)));return `<option value="${esc(v)}" ${profitSalPos===v?'selected':''}>${esc(p||'— без должности —')} · ${n} сотр.</option>`;}).join('')}</select>
      ${filtered?'<button class="filters-btn" id="prSalReset">✕ Сброс</button>':''}
    </div>`;
  const zero=people(rows.filter(x=>!profitSalOf(x.r.profile_id)));
  if(!rows.length)return filtersHtml+'<p class="muted" style="padding:10px 0">По фильтру никого нет.</p>';
  const split=new Set(partsAll.filter((x,i,a)=>a.some((y,k)=>k!==i&&y.r===x.r)).map(x=>x.r.profile_id));   // кто разделён на несколько строк
  return filtersHtml+`<div class="table-scroll"><table class="resp-table"><thead><tr>
      <th style="width:36px">№</th>${[['pos','Должность / роль'],['name','Сотрудник'],['kind','Тип'],['sum','ЗП за месяц'],['src','Откуда']].map(([k,l])=>`<th data-pssort="${k}" style="cursor:pointer;user-select:none" title="Сортировать">${l}${profitSalSort.k===k?(profitSalSort.dir>0?' ▲':' ▼'):''}</th>`).join('')}<th></th></tr></thead><tbody>
    ${rows.map((x,i)=>{const r=x.r,a=x.sum,isSplit=split.has(r.profile_id);
      // строка-заголовок отдела перед первой его строкой
      const dk=x.dept,head=deptOn&&(i===0||rows[i-1].dept!==dk);
      const grp=head?rows.filter(y=>y.dept===dk):null;
      return (head?`<tr class="prf-dept-row"><td colspan="7"><b>${esc(profitDeptLabel(dk))}</b><span>${people(grp)} сотр. · ${profitMoney(grp.reduce((s,y)=>s+y.sum,0))}</span></td></tr>`:'')+`<tr>
      <td data-label="№" class="muted">${i+1}</td>
      <td data-label="Должность">${esc(x.pos.filter(Boolean).join(', ')||'—')}${x.kind?` <span class="prf-split" title="ЗП этой должности разделена между отделами: оклад в одном, проценты в другом. Всего за месяц: ${esc(profitMoney(profitSalOf(r.profile_id)))}">${x.kind==='base'?'оклад':'проценты'}</span>`:''}</td>
      <td data-label="Сотрудник">${(S.profiles||[]).some(p=>p.id===r.profile_id)?`<a href="#" data-psstaff="${esc(r.profile_id)}" title="Открыть зарплату сотрудника">${esc(profitStaffName(r.profile_id))}</a>`:esc(profitStaffName(r.profile_id))}${isSplit&&!x.kind?` <span class="prf-split" title="У сотрудника несколько должностей — строка на каждую. Всего за месяц: ${esc(profitMoney(profitSalOf(r.profile_id)))}">по должности</span>`:''}</td>
      <td data-label="Тип"><span class="pill">${esc(profitKindName(r.kind))}</span></td>
      <td data-label="ЗП за месяц" style="font-weight:600">${a?profitMoney(a):`<span class="muted" style="font-weight:400">${x.kind==='pct'?'процентов за месяц нет':x.kind==='base'?'оклад не указан':isSplit?'по этой должности не указана':'не указана'}</span>`}</td>
      <td data-label="Откуда" class="muted" style="font-size:12px">${esc(profitPartSrc(x)||'—')}</td>
      <td data-label="" style="white-space:nowrap"><button class="prf-ib" data-psedit="${esc(r.id)}" title="Изменить зарплату">✎</button><button class="prf-ib prf-del" data-psdel="${esc(r.id)}" title="Убрать из списка">✕</button></td>
    </tr>`;}).join('')}
    </tbody></table></div>
    ${zero?`<p class="muted" style="font-size:12px;margin:8px 0 0">У ${zero} сотр. зарплата не указана — нажмите ✎ в строке (или на имя сотрудника) и впишите её: за месяц или постоянный оклад.</p>`:''}
    <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:12px;font-size:14px">
      ${PROFIT_COST_KINDS.filter(([k])=>tot[k]).map(([k,l])=>`<div>${l}: <b>${profitMoney(tot[k])}</b></div>`).join('')}
      <div>Итого зарплат: <b>${profitMoney(all)}</b></div>
      ${filtered?`<div>По фильтру (${people(rows)} сотр.): <b>${profitMoney(rows.reduce((a,x)=>a+x.sum,0))}</b></div>`:''}
    </div>`;
}

/* ОКНО ЗАРПЛАТЫ (04.12.2026, вечер). Зарплата вписывается ЗДЕСЬ, а не в карточке сотрудника
   (просьба владельца: «в сотрудниках только создаём сотрудника, назначаем должность и отдел, а в
   прибыли прописываем зарплату»). Блок ЗП — тот же, что был в карточке: staffZpHtml / staffZpBind
   из js/13 (должность, месяц, способ расчёта, записанные месяцы, постоянный оклад). Месяц по
   умолчанию — тот, что выбран в «Зарплатах».
   id: строка profit_salaries, 'v:'+сотрудник (строка без записи в списке), 'p:'+сотрудник, пусто — новая. */
function profitSalModal(id){
  let pid='';
  if(id&&/^[vp]:/.test(String(id)))pid=String(id).slice(2);
  else if(id){const ed=(profitSalaries||[]).find(x=>x.id===id);if(!ed)return;pid=ed.profile_id;}
  if(typeof staffZpHtml!=='function'||typeof staffZpBind!=='function'){toast('Блок зарплаты не загрузился — обновите страницу');return;}
  const rowOf=p=>(profitSalaries||[]).find(x=>x.profile_id===p);
  const staff=(S.profiles||[]).slice().sort((a,b)=>{const pa=profitStaffPos(a.id),pb=profitStaffPos(b.id);
    if(!pa!==!pb)return pa?-1:1;  // без должности — в конец
    return pa.localeCompare(pb,'ru')||(a.full_name||'').localeCompare(b.full_name||'','ru');});
  if(!pid&&!staff.length){toast('Список сотрудников не загружен');return;}
  const month=profitSalMonth||localToday().slice(0,7);
  const opt=q=>`<option value="${esc(q.id)}">${esc(q.full_name||q.email||'—')}${profitStaffPosText(q.id)?' — '+esc(profitStaffPosText(q.id)):''}</option>`;
  const one=(S.profiles||[]).find(x=>x.id===pid);
  showModal(pid?'Зарплата сотрудника':'Новая зарплата',`
    <div class="grid2 ps-grid">
      ${pid?'':`<div class="field full"><label>Поиск сотрудника</label><input id="ps_q" type="search" autocomplete="off" placeholder="ФИО, должность или отдел">
        <span class="hint" id="ps_qhint"></span></div>`}
      <div class="field"><label>Сотрудник *</label><select id="ps_staff" ${pid?'disabled':''}>
        ${pid?(one?opt(one):`<option value="${esc(pid)}">${esc(profitStaffName(pid))}</option>`):`<option value="">— выберите —</option>${staff.map(opt).join('')}`}
      </select></div>
      <div class="field"><label>Тип расхода *</label><select id="ps_kind">
        ${PROFIT_COST_KINDS.map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}
      </select></div>
      <div id="ps_zp" style="grid-column:1/-1"></div>
    </div>`,async()=>{
    const p=$('ps_staff').value, kind=$('ps_kind').value;
    if(!p){toast('Выберите сотрудника');return false;}
    // числа проверяем ДО любой записи
    const zp=staffZpApi?staffZpApi.check():null;
    if(zp&&zp.error){toast(zp.error);return false;}
    const sal=staffSalaryRead();
    if(sal.error){toast(sal.error);return false;}
    const nm=profitStaffName(p);
    // тип расхода — строка profit_salaries. Заводим её ДО записи ЗП: иначе строку завела бы база с типом «Общий»
    const r=rowOf(p);
    if(r){if(r.kind!==kind){const row=await dbUpdate('profit_salaries',r.id,{kind});if(!row)return false;Object.assign(r,row);
        logAction&&logAction('update','profit_salaries',{entity_id:r.id,entity_label:nm});}}
    else{const row=await dbInsert('profit_salaries',{profile_id:p,kind,created_by:(S.me&&S.me.id)||null});
      if(!row)return false;
      (profitSalaries=profitSalaries||[]).push(row);
      logAction&&logAction('create','profit_salaries',{entity_id:row.id,entity_label:nm});}
    if(sal.value!==undefined){const e=await staffSalaryWrite(p,nm,sal.value,sal.was);
      if(e){toast('Постоянный оклад не записался: '+e);return false;}}
    let note='';
    if(zp&&zp.need){const z=await staffZpApi.save(zp.row);
      if(z.error){toast('ЗП за месяц не записалась: '+z.error);return false;}
      note=z.note;}
    toast(note||'Сохранено');renderProfit();return true;
  },{mid:true,saveLabel:'Сохранить'});
  // блок ЗП рисуется под выбранного сотрудника; сменили сотрудника — блок собирается заново
  const mount=p=>{const box=$('ps_zp');if(!box)return;staffZpApi=null;
    if(!p){box.innerHTML='<p class="muted" style="margin:6px 0 0">Выберите сотрудника — ниже откроется его зарплата: за месяц по каждой должности или постоянный оклад.</p>';return;}
    box.innerHTML=staffZpHtml({month});staffZpBind(p,{month});staffSalaryLoad(p);
    const r=rowOf(p);if($('ps_kind'))$('ps_kind').value=(r&&r.kind)||'common';};
  $('ps_staff').onchange=()=>mount($('ps_staff').value);
  mount(pid);
  /* ПОИСК СОТРУДНИКА (просьба владельца 04.12.2026): сотрудников под сотню, листать список долго.
     Сам <select> остаётся источником выбора, поиск только перебирает его пункты: по ФИО, должностям
     и отделу. Нашёлся ровно один — подставляется сам. Выбранный, выпавший из выдачи, снимается:
     иначе список показывал бы «— выберите —», а ниже стояла бы зарплата невидимого сотрудника. */
  const q=$('ps_q');
  if(q){
    const hay=x=>((x.full_name||'')+' '+(x.email||'')+' '+profitStaffPosText(x.id)+' '
      +(typeof deptsOfProfile==='function'&&typeof deptName==='function'?deptsOfProfile(x.id).map(deptName).join(' '):'')).toLowerCase().replace(/ё/g,'е');
    const paintQ=()=>{const sel=$('ps_staff'),hint=$('ps_qhint');if(!sel)return;
      const words=String(q.value||'').toLowerCase().replace(/ё/g,'е').split(/\s+/).filter(Boolean);
      const was=sel.value;
      const list=words.length?staff.filter(x=>{const h=hay(x);return words.every(w=>h.includes(w));}):staff;
      sel.innerHTML=`<option value="">${list.length?'— выберите —':'— никого не нашли —'}</option>${list.map(opt).join('')}`;
      const next=list.length===1&&words.length?list[0].id:(list.some(x=>x.id===was)?was:'');
      sel.value=next;
      if(hint)hint.textContent=!words.length?'Всего сотрудников: '+staff.length
        :!list.length?'Никого не нашли — проверьте написание или очистите поиск'
        :list.length===1?'Найден один — выбран'
        :'Найдено '+list.length+' из '+staff.length+' — выберите в списке ниже';
      if(next!==was)mount(next);};
    let t=null;q.oninput=()=>{clearTimeout(t);t=setTimeout(paintQ,180);};
    // Enter в поиске не сохраняет окно, а ведёт в список
    q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();clearTimeout(t);paintQ();const sel=$('ps_staff');if(sel)sel.focus();}};
    paintQ();
  }
}

async function profitSalDelete(id){
  if(String(id).startsWith('v:')){toast('У сотрудника записана зарплата. Чтобы убрать строку — нажмите ✎ и удалите запись ЗП за месяц в списке внизу окна.');return;}
  const r=(profitSalaries||[]).find(x=>x.id===id);if(!r)return;
  const nm=profitStaffName(r.profile_id);
  if(!confirm(`Убрать сотрудника «${nm}» из списка зарплат? Записанная зарплата (месяцы и оклад) останется — пока она есть, строка будет показываться.`))return;
  const ok=await dbDelete('profit_salaries',id);if(!ok)return;
  profitSalaries=profitSalaries.filter(x=>x.id!==id);
  logAction&&logAction('delete','profit_salaries',{entity_id:id,entity_label:nm});
  toast('Удалено');renderProfit();
}

/* Оба блока — в одно окно (просьба владельца 04.12.2026): высота колонок = от их верха до низа
   экрана, таблицы прокручиваются внутри. Высоту считаем по месту блока, а не числом: шапка
   раздела бывает разной высоты. На узком экране (блоки друг под другом) не ограничиваем. */
function profitFitHeight(){
  const el=document.querySelector('.prf-two');if(!el)return;
  el.style.removeProperty('--prf-h');return; // с 04.12.2026 блоки по высоте содержимого
  if(window.innerWidth<=1100){el.style.removeProperty('--prf-h');return;}
  const top=el.getBoundingClientRect().top+window.scrollY;
  el.style.setProperty('--prf-h',Math.max(360,window.innerHeight-top-24)+'px');
}
window.addEventListener('resize',()=>{if(S.tab==='profit')profitFitHeight();});

// ЗАКАЗЫ И ВЫРУЧКА ЗА МЕСЯЦ «Зарплат» — функция базы profit_revenue (db/126), только администратору.
// Заборы и Барахолка: месяц по дате забора, иначе создания (как Калькуляция); сумма — что нам должны
// за доставку (у «Оплачено отправителем» — order_sum_orig). CPA: месяц по дате добавления, сумма —
// тариф партнёра CPA (warehouse_partners.tariff_courier / tariff_post) за каждый заказ.
let profitRev=null,profitRevMonth='',profitRevBusy=false,profitRevErr='';
async function profitRevLoad(m){
  if(profitRevBusy)return;profitRevBusy=true;profitRevErr='';
  try{const{data,error}=await sb.rpc('profit_revenue',{p_month:m});
    if(error)throw error;profitRev=data||[];profitRevMonth=m;}
  catch(e){profitRev=[];profitRevMonth=m;profitRevErr=e.message||String(e);}
  profitRevBusy=false;if(S.tab==='profit')renderProfit();
}
function profitRevHtml(){
  const m=profitSalMonth||localToday().slice(0,7);
  if(profitRevMonth!==m){if(!profitRevBusy)profitRevLoad(m);return '<div class="prf-rev"><div class="muted" style="padding:6px 2px">Считаем заказы за месяц…</div></div>';}
  if(profitRevErr)return `<div class="prf-rev"><div class="muted" style="padding:6px 2px">Заказы за месяц не посчитались: ${esc(profitRevErr)}</div></div>`;
  const get=(src,dlv)=>{let c=0,a=0,nt=0;(profitRev||[]).forEach(r=>{if(r.src===src&&(!dlv||r.dlv===dlv)){c+=+r.cnt||0;a+=+r.amount||0;nt+=+r.no_tariff||0;}});return{c,a,nt};};
  const line=(lbl,x)=>x.c?`<div class="prf-rev-l"><span>${lbl}</span><b>${x.c.toLocaleString('ru-RU')}</b><i>${profitMoney(x.a)}</i></div>`:'';
  const card=(title,src,note)=>{const t=get(src);
    return `<div class="prf-rev-card"><div class="prf-rev-h">${title}</div>
      <div class="prf-rev-t"><b>${t.c.toLocaleString('ru-RU')}</b> заказов · <b>${profitMoney(t.a)}</b></div>
      ${line('Курьерская',get(src,'courier'))}${line('Почтовая',get(src,'post'))}${line('Тип не выбран',get(src,'none'))}
      ${note?`<div class="prf-rev-n">${note}</div>`:''}${t.nt?`<div class="prf-rev-n" style="color:var(--rust)">без тарифа партнёра: ${t.nt.toLocaleString('ru-RU')} — впишите тариф в «Партнёры» → «CPA трафик»</div>`:''}</div>`;};
  const mn=typeof zpMonthName==='function'?zpMonthName(m):m;
  return `<div class="prf-rev"><div class="prf-rev-title">Заказы за ${esc(mn)}</div><div class="prf-rev-row">
    ${card('Заказы заборов','main','сумма доставки, которую должны нам')}
    ${card('Jyldam Almaty Baraholka','bar','сумма доставки, которую должны нам')}
    ${card('Fullfilment','cpa','по тарифу партнёра (курьер / почта)')}</div></div>`;
}

function renderProfit(){
  if(!isAdmin()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div>Раздел «Прибыль» виден только администратору.</div>';return;}
  // после отказа (таблицу могли только что создать) проверяем снова при каждом заходе
  if(profitCosts===null||(profitCostsErr&&Date.now()-profitCostsAt>5000))profitCostsLoad();
  if(!profitVol&&!profitVolBusy&&(profitCosts||[]).some(c=>c.calc_mode==='per_order'))profitVolLoad();
  if(profitSalaries===null||(profitSalErr&&Date.now()-profitSalAt>5000))profitSalLoad();
  if(profitSalMonthRows===null&&!profitSalMonthBusy)profitSalMonthLoad();
  if(typeof deptEnsure==='function')deptEnsure();
  $('main').innerHTML=`
    ${moduleHead({title:'Прибыль',sub:'Только для администратора'})}
    ${profitRevHtml()}
    ${profitPosCardsHtml()}
    <div class="prf-two">
    <div class="panel" style="padding:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">Постоянные расходы</h3>
        <button class="btn primary" id="prAdd" ${profitCostsErr?'disabled':''}>＋ Создать расход</button>
      </div>
      ${profitCostsHtml()}
    </div>
    <div class="panel" style="padding:16px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h3 style="margin:0">Зарплаты</h3>
          <select id="prSalMonth" class="prf-month">${(typeof zpMonthList==='function'?zpMonthList():[localToday().slice(0,7)]).map(m=>`<option value="${m}" ${m===(profitSalMonth||localToday().slice(0,7))?'selected':''}>${typeof zpMonthName==='function'?zpMonthName(m):m}</option>`).join('')}</select></div>
        <button class="btn primary" id="prSalAdd" ${profitSalErr?'disabled':''}>＋ Добавить зарплату</button>
      </div>
      ${profitSalHtml()}
    </div>
    </div>`;
  profitFitHeight();
  const add=$('prAdd');if(add)add.onclick=()=>profitCostModal();
  $('main').querySelectorAll('[data-predit]').forEach(b=>b.onclick=()=>profitCostModal(b.dataset.predit));
  const rt=$('prRetry');if(rt)rt.onclick=()=>{rt.disabled=true;profitCostsLoad();};
  $('main').querySelectorAll('[data-prf]').forEach(b=>b.onclick=()=>{profitKindFilter=b.dataset.prf;renderProfit();});
  $('main').querySelectorAll('[data-prdel]').forEach(b=>b.onclick=()=>profitCostDelete(b.dataset.prdel));
  const sm=$('prSalMonth');if(sm)sm.onchange=()=>{profitSalMonth=sm.value;profitSalMonthRows=null;renderProfit();};
  const sq=$('prSalQ');if(sq)sq.oninput=()=>{profitSalQ=sq.value;const c=sq.selectionStart;renderProfit();const n=$('prSalQ');if(n){n.focus();n.setSelectionRange(c,c);}};
  const sd=$('prSalDept');if(sd)sd.onchange=()=>{profitSalDept=sd.value;profitSalPos='';profitSalCity='';renderProfit();};
  const sp=$('prSalPos');if(sp)sp.onchange=()=>{profitSalPos=sp.value;profitSalCity='';renderProfit();};
  // город внутри выбранной должности; повторное нажатие на выбранный город возвращает «Все города»
  $('main').querySelectorAll('[data-prcity]').forEach(b=>b.onclick=()=>{profitSalCity=b.classList.contains('primary')?'':b.dataset.prcity;renderProfit();});
  const sx=$('prSalReset');if(sx)sx.onclick=()=>{profitSalPos='';profitSalDept='';profitSalCity='';profitSalQ='';renderProfit();};
  $('main').querySelectorAll('[data-pssort]').forEach(th=>th.onclick=()=>{const k=th.dataset.pssort;
    if(profitSalSort.k!==k)profitSalSort={k,dir:k==='sum'?-1:1};          // сумма — сначала большие
    else if(profitSalSort.dir===(k==='sum'?-1:1))profitSalSort.dir*=-1;
    else profitSalSort={k:'',dir:1};                                       // третий щелчок — как было
    renderProfit();});
  $('main').querySelectorAll('[data-prpos]').forEach(b=>b.onclick=()=>{
    // карточка должности внутри отдела ставит и отдел, и должность; повторное нажатие снимает должность
    const dk=b.dataset.prposdept;
    if(dk!==undefined){const same=profitSalPos===b.dataset.prpos&&profitSalDept===dk;profitSalDept=dk;profitSalPos=same?'':b.dataset.prpos;}
    else profitSalPos=profitSalPos===b.dataset.prpos?'':b.dataset.prpos;
    profitSalCity='';renderProfit();});
  $('main').querySelectorAll('[data-prall]').forEach(b=>b.onclick=()=>{profitSalDept='';profitSalPos='';profitSalCity='';renderProfit();});
  $('main').querySelectorAll('[data-prdept]').forEach(b=>b.onclick=()=>{profitSalDept=profitSalDept===b.dataset.prdept?'':b.dataset.prdept;profitSalPos='';profitSalCity='';renderProfit();});
  const sa=$('prSalAdd');if(sa)sa.onclick=()=>profitSalModal();
  const sr=$('prSalRetry');if(sr)sr.onclick=()=>{sr.disabled=true;profitSalLoad();};
  $('main').querySelectorAll('[data-psstaff]').forEach(a=>a.onclick=e=>{e.preventDefault();profitSalModal('p:'+a.dataset.psstaff);});
  $('main').querySelectorAll('[data-psedit]').forEach(b=>b.onclick=()=>profitSalModal(b.dataset.psedit));
  $('main').querySelectorAll('[data-psdel]').forEach(b=>b.onclick=()=>profitSalDelete(b.dataset.psdel));
}
