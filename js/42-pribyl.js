/* ================= МОДУЛЬ: ПРИБЫЛЬ ================= */
// Только администратору (просьба владельца 04.12.2026). В «Ролях и правах» модуля нет
// намеренно: выдать его другой роли нельзя. Проверка — isAdmin() и в меню, и здесь,
// а в базе таблица закрыта правилом jyldam_is_admin() (db/116).
//
// Блок «Постоянные расходы»: название, сумма в месяц, тип (почта, к/с, общий, Барахолка)
// (с 04.12 ещё «Почта/Барахолка» — на почтовые заказы заборов и Барахолку вместе)
// и способ расчёта — фикс или «делится на объём заказов». Таблица profit_fixed_costs.
// В расчёт прибыли эти суммы пока ни во что не входят: «на заказ» здесь только показывается.

const PROFIT_COST_KINDS=[['post','Почта'],['courier','К/С'],['common','Общий'],['baraholka','Барахолка'],['post_bar','Почта/Барахолка']];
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
      <th>Расход</th><th>Тип</th><th>Расчёт</th><th>Сумма в месяц</th><th>На заказ</th><th></th></tr></thead><tbody>
    ${rows.map(c=>`<tr>
      <td data-label="Расход">${esc(c.name||'—')}</td>
      <td data-label="Тип"><span class="pill">${esc(profitKindName(c.kind))}</span></td>
      <td data-label="Расчёт">${esc(profitModeName(c.calc_mode))}</td>
      <td data-label="Сумма в месяц" style="font-weight:600">${profitMoney(c.amount)}</td>
      <td data-label="На заказ">${profitPerOrderHtml(c)}</td>
      <td data-label="" style="white-space:nowrap"><button class="btn ghost" data-predit="${esc(c.id)}">Изменить</button> <button class="btn ghost" data-prdel="${esc(c.id)}" style="color:#c0392b">Удалить</button></td>
    </tr>`).join('')}
    </tbody></table></div>`:'<p class="muted" style="padding:10px 0">Расходов этого типа нет.</p>'}
    ${hasPer?'<p class="muted" style="font-size:12px;margin:8px 0 0">«На заказ» — сумма в месяц ÷ заказы текущего месяца (по дате создания): Почта и К/С — заказы заборов этого типа доставки, Общий — все заказы заборов, Барахолка — её заказы, Почта/Барахолка — почтовые заказы заборов вместе с Барахолкой.</p>':''}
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

function renderProfit(){
  if(!isAdmin()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div>Раздел «Прибыль» виден только администратору.</div>';return;}
  // после отказа (таблицу могли только что создать) проверяем снова при каждом заходе
  if(profitCosts===null||(profitCostsErr&&Date.now()-profitCostsAt>5000))profitCostsLoad();
  if(!profitVol&&!profitVolBusy&&(profitCosts||[]).some(c=>c.calc_mode==='per_order'))profitVolLoad();
  $('main').innerHTML=`
    ${moduleHead({title:'Прибыль',sub:'Только для администратора'})}
    <div class="panel" style="padding:16px;margin-top:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">Постоянные расходы</h3>
        <button class="btn primary" id="prAdd" ${profitCostsErr?'disabled':''}>＋ Создать расход</button>
      </div>
      ${profitCostsHtml()}
    </div>`;
  const add=$('prAdd');if(add)add.onclick=()=>profitCostModal();
  $('main').querySelectorAll('[data-predit]').forEach(b=>b.onclick=()=>profitCostModal(b.dataset.predit));
  const rt=$('prRetry');if(rt)rt.onclick=()=>{rt.disabled=true;profitCostsLoad();};
  $('main').querySelectorAll('[data-prf]').forEach(b=>b.onclick=()=>{profitKindFilter=b.dataset.prf;renderProfit();});
  $('main').querySelectorAll('[data-prdel]').forEach(b=>b.onclick=()=>profitCostDelete(b.dataset.prdel));
}
