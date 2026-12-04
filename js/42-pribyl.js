/* ================= МОДУЛЬ: ПРИБЫЛЬ ================= */
// Только администратору (просьба владельца 04.12.2026). В «Ролях и правах» модуля нет
// намеренно: выдать его другой роли нельзя. Проверка — isAdmin() и в меню, и здесь,
// а в базе таблица закрыта правилом jyldam_is_admin() (db/116).
//
// Блок «Постоянные расходы»: название, сумма в месяц и тип — почта, к/с или общий.
// Таблица profit_fixed_costs. В расчёт прибыли эти суммы пока ни во что не входят.

const PROFIT_COST_KINDS=[['post','Почта'],['courier','К/С'],['common','Общий']];
let profitCosts=null;      // строки таблицы; null — ещё не грузили
let profitCostsErr='';     // отказ базы: таблицы нет или нет прав
let profitCostsBusy=false;
let profitCostsAt=0;       // когда грузили: после отказа пробуем снова, не чаще раза в 5 секунд

function profitKindName(k){const r=PROFIT_COST_KINDS.find(x=>x[0]===k);return r?r[1]:'—';}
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
  const tot={post:0,courier:0,common:0};let all=0;
  profitCosts.forEach(c=>{const a=parseFloat(c.amount)||0;all+=a;if(tot[c.kind]!=null)tot[c.kind]+=a;});
  return `<div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Расход</th><th>Тип</th><th>Сумма в месяц</th><th></th></tr></thead><tbody>
    ${profitCosts.map(c=>`<tr>
      <td data-label="Расход">${esc(c.name||'—')}</td>
      <td data-label="Тип"><span class="pill">${esc(profitKindName(c.kind))}</span></td>
      <td data-label="Сумма в месяц" style="font-weight:600">${profitMoney(c.amount)}</td>
      <td data-label=""><button class="btn ghost" data-prdel="${esc(c.id)}" style="color:#c0392b">Удалить</button></td>
    </tr>`).join('')}
    </tbody></table></div>
    <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:12px;font-size:14px">
      ${PROFIT_COST_KINDS.map(([k,l])=>`<div>${l}: <b>${profitMoney(tot[k])}</b></div>`).join('')}
      <div>Итого: <b>${profitMoney(all)}</b></div>
    </div>`;
}

function profitCostModal(){
  showModal('Новый постоянный расход',`
    <div class="field"><label>Название *</label><input id="pr_name" maxlength="120" placeholder="Например, аренда офиса"></div>
    <div class="field"><label>Сумма в месяц, ₸ *</label><input id="pr_amount" inputmode="decimal" placeholder="0"></div>
    <div class="field"><label>Тип *</label><select id="pr_kind">
      <option value="">— выберите —</option>
      ${PROFIT_COST_KINDS.map(([k,l])=>`<option value="${k}">${l}</option>`).join('')}
    </select></div>`,async()=>{
    const name=($('pr_name').value||'').trim();
    const amount=parseFloat(String($('pr_amount').value||'').replace(/\s/g,'').replace(',','.'));
    const kind=$('pr_kind').value;
    if(!name){toast('Введите название расхода');return false;}
    if(!isFinite(amount)||amount<0){toast('Сумма — число не меньше нуля');return false;}
    if(!kind){toast('Выберите тип: почта, к/с или общий');return false;}
    const row=await dbInsert('profit_fixed_costs',{name,amount,kind,created_by:(S.me&&S.me.id)||null});
    if(!row)return false;
    (profitCosts=profitCosts||[]).push(row);
    logAction&&logAction('create','profit_fixed_costs',{entity_id:row.id,entity_label:name});
    toast('Расход добавлен');
    renderProfit();
    return true;
  },{saveLabel:'Создать'});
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
  $('main').innerHTML=`
    ${moduleHead({title:'Прибыль',sub:'Только для администратора'})}
    <div class="panel" style="padding:16px;margin-top:14px">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">Постоянные расходы</h3>
        <button class="btn primary" id="prAdd" ${profitCostsErr?'disabled':''}>＋ Создать расход</button>
      </div>
      ${profitCostsHtml()}
    </div>`;
  const add=$('prAdd');if(add)add.onclick=profitCostModal;
  const rt=$('prRetry');if(rt)rt.onclick=()=>{rt.disabled=true;profitCostsLoad();};
  $('main').querySelectorAll('[data-prdel]').forEach(b=>b.onclick=()=>profitCostDelete(b.dataset.prdel));
}
