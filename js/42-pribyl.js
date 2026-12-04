/* ================= МОДУЛЬ: ПРИБЫЛЬ ================= */
// Только администратору (просьба владельца 04.12.2026). В «Ролях и правах» модуля нет
// намеренно: выдать его другой роли нельзя, проверка — isAdmin() и в меню, и здесь.
//
// Считает ТЕМИ ЖЕ функциями, что «Калькуляция» (calcOrder и нормативы из js/07), — второй
// формулы прибыли нет. Месяц — по дате забора, при её отсутствии по дате создания, как
// в Калькуляции. Межгород поправляется по дате отправки, как в «Общей сводке».

let profitMonth={year:new Date().getFullYear(),month:new Date().getMonth()};
let profitOpen={days:false,partners:true};

function profitPeriod(){return `${profitMonth.year}-${String(profitMonth.month+1).padStart(2,'0')}`;}
function profitMoney(n){return Math.round(n||0).toLocaleString('ru-RU')+' ₸';}
function profitPct(n){return (Math.round((n||0)*10)/10).toLocaleString('ru-RU')+' %';}
function profitColor(n){return n<0?'#c0392b':'#2e7d32';}

function profitData(P){
  const list=(S.orders||[]).filter(o=>String(o.pickup_date||o.created_at||'').slice(0,7)===P);
  const calcs=list.map(o=>({o,c:calcOrder(o)}));
  const sum=arr=>{
    const r={cnt:arr.length,rev:0,cost:0};
    arr.forEach(x=>{r.rev+=x.c.revenue;r.cost+=x.c.totalCost;});
    r.profit=r.rev-r.cost;return r;
  };
  const bar=calcs.filter(x=>x.c.isBar);
  const cour=calcs.filter(x=>!x.c.isBar&&x.c.isCourierType);
  const post=calcs.filter(x=>!x.c.isBar&&!x.c.isCourierType);
  // межгород — по дате отправки, как в «Общей сводке» Калькуляции
  const freightByOrder=cour.reduce((s,x)=>s+((x.c.items.find(i=>i.key==='freight')||{}).amount||0),0);
  const freightByShip=(S.shipments||[]).filter(s=>String(s.ship_date||'').slice(0,7)===P)
    .reduce((s,sh)=>s+(parseFloat(sh.box_cost)||0),0);
  const freightAdjust=freightByShip-freightByOrder;
  const courS=sum(cour);courS.cost+=freightAdjust;courS.profit-=freightAdjust;
  const postS=sum(post);
  const barS=sum(bar);
  const mainS={cnt:courS.cnt+postS.cnt,rev:courS.rev+postS.rev,cost:courS.cost+postS.cost};
  mainS.profit=mainS.rev-mainS.cost;
  const allS={cnt:mainS.cnt+barS.cnt,rev:mainS.rev+barS.rev,cost:mainS.cost+barS.cost};
  allS.profit=allS.rev-allS.cost;
  // по дням
  const byDay={};
  calcs.forEach(({o,c})=>{
    const d=String(o.pickup_date||localDay(o.created_at)||'').slice(0,10);
    const r=byDay[d]||(byDay[d]={d,cnt:0,rev:0,cost:0,main:0,bar:0});
    const p=c.revenue-c.totalCost;
    r.cnt++;r.rev+=c.revenue;r.cost+=c.totalCost;
    if(c.isBar)r.bar+=p;else r.main+=p;
  });
  const days=Object.values(byDay).sort((a,b)=>a.d<b.d?1:-1);
  // по партнёрам
  const byPt={};
  calcs.forEach(({o,c})=>{
    const pt=typeof orderPartnerObj==='function'?orderPartnerObj(o):null;
    const name=(pt&&pt.name)||o.sender||'— без партнёра —';
    const key=(pt&&pt.id)||('n:'+name);
    const r=byPt[key]||(byPt[key]={name,bar:!!c.isBar,cnt:0,rev:0,cost:0});
    r.cnt++;r.rev+=c.revenue;r.cost+=c.totalCost;
  });
  const partners=Object.values(byPt).map(r=>({...r,profit:r.rev-r.cost}));
  // касса из «Финансов» — фактические приходы и расходы за месяц
  const fin={inc:0,exp:0,cnt:0};
  (S.finance_entries||[]).forEach(e=>{
    if(String(e.entry_date||'').slice(0,7)!==P)return;
    const a=parseFloat(e.amount)||0;fin.cnt++;
    if(e.type==='income')fin.inc+=a;else fin.exp+=a;
  });
  return {courS,postS,barS,mainS,allS,freightAdjust,days,partners,fin};
}

function profitBranchCard(title,s,note){
  const margin=s.rev>0?s.profit/s.rev*100:0;
  return `<div class="panel" style="padding:16px">
    <div style="font-weight:600;margin-bottom:8px">${esc(title)}</div>
    <div style="font-size:24px;font-weight:700;color:${profitColor(s.profit)}">${profitMoney(s.profit)}</div>
    <div class="muted" style="font-size:13px;margin-top:6px;line-height:1.6">
      заказов ${s.cnt.toLocaleString('ru-RU')} · выручка ${profitMoney(s.rev)}<br>
      расходы ${profitMoney(s.cost)} · маржа ${profitPct(margin)}<br>
      на заказ ${profitMoney(s.cnt?s.profit/s.cnt:0)}
      ${note?`<br>${note}`:''}
    </div></div>`;
}

function profitPartnerTable(rows){
  if(!rows.length)return '<p class="muted" style="padding:10px 0">Нет данных.</p>';
  return `<div class="table-scroll"><table class="resp-table"><thead><tr>
    <th>#</th><th>Партнёр</th><th>Заказов</th><th>Выручка</th><th>Расходы</th><th>Прибыль</th><th>На заказ</th></tr></thead><tbody>
    ${rows.map((r,i)=>`<tr>
      <td data-label="#">${i+1}</td>
      <td data-label="Партнёр">${esc(r.name)}${r.bar?' <span class="pill">Барахолка</span>':''}</td>
      <td data-label="Заказов">${r.cnt}</td>
      <td data-label="Выручка">${profitMoney(r.rev)}</td>
      <td data-label="Расходы">${profitMoney(r.cost)}</td>
      <td data-label="Прибыль" style="font-weight:600;color:${profitColor(r.profit)}">${profitMoney(r.profit)}</td>
      <td data-label="На заказ">${profitMoney(r.cnt?r.profit/r.cnt:0)}</td></tr>`).join('')}
    </tbody></table></div>`;
}

function renderProfit(){
  if(!isAdmin()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div>Раздел «Прибыль» виден только администратору.</div>';return;}
  const P=profitPeriod();
  // раздел считает итог за месяц — историю этого месяца сначала догружаем (раздел «В память грузится не вся история»)
  if(typeof histGatePage==='function'&&!histGatePage('month',P,'Прибыль'))return;
  const d=profitData(P);
  const mName=CALC_MONTHS_RU[profitMonth.month]+' '+profitMonth.year;
  const allMargin=d.allS.rev>0?d.allS.profit/d.allS.rev*100:0;
  const yearOpts=[];for(let y=new Date().getFullYear()+1;y>=2025;y--)yearOpts.push(y);
  const top=d.partners.slice().sort((a,b)=>b.profit-a.profit).slice(0,20);
  const loss=d.partners.filter(r=>r.profit<0).sort((a,b)=>a.profit-b.profit).slice(0,20);
  const finNet=d.fin.inc-d.fin.exp;
  $('main').innerHTML=`
    ${moduleHead({title:'Прибыль',sub:'Только для администратора · считается по нормативам «Калькуляции»',
      actions:`<button class="btn ghost" id="prPrev" title="Прошлый месяц">‹</button>
        <select id="prMonth">${CALC_MONTHS_RU.map((m,i)=>`<option value="${i}" ${i===profitMonth.month?'selected':''}>${m}</option>`).join('')}</select>
        <select id="prYear">${yearOpts.map(y=>`<option ${y===profitMonth.year?'selected':''}>${y}</option>`).join('')}</select>
        <button class="btn ghost" id="prNext" title="Следующий месяц">›</button>`,
      hero:{k:`Прибыль · ${esc(mName)}`,v:Math.round(d.allS.profit).toLocaleString('ru-RU'),unit:' ₸'},
      stats:[{v:profitMoney(d.allS.rev),k:'выручка'},{v:profitMoney(d.allS.cost),k:'расходы'},
        {v:profitPct(allMargin),k:'маржа'},{v:d.allS.cnt.toLocaleString('ru-RU'),k:'заказов'}]})}
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;margin:14px 0">
      ${profitBranchCard('Заказы заборов',d.mainS)}
      ${profitBranchCard('Курьерская',d.courS,d.freightAdjust?`межгород по дате отправки: ${d.freightAdjust>0?'+':''}${profitMoney(d.freightAdjust)} к расходам`:'')}
      ${profitBranchCard('Почтовая',d.postS)}
      ${profitBranchCard('Барахолка',d.barS)}
    </div>
    <div class="panel" style="padding:16px;margin-bottom:14px">
      <div style="font-weight:600;margin-bottom:6px">Касса по «Финансам» за ${esc(mName)}</div>
      <div class="muted" style="font-size:13px;line-height:1.6">Фактические приходы и расходы, внесённые в «Финансы» (по дате записи). Это другой учёт, чем расчёт выше, и складывать их нельзя.</div>
      <div style="display:flex;gap:24px;flex-wrap:wrap;margin-top:8px">
        <div>Приходы: <b style="color:#2e7d32">${profitMoney(d.fin.inc)}</b></div>
        <div>Расходы: <b style="color:#c0392b">${profitMoney(d.fin.exp)}</b></div>
        <div>Итого: <b style="color:${profitColor(finNet)}">${profitMoney(finNet)}</b></div>
        <div class="muted">записей ${d.fin.cnt}</div>
      </div>
    </div>
    <div class="panel" style="padding:16px;margin-bottom:14px">
      <div class="dash-fold" data-prfold="days" style="cursor:pointer;font-weight:600">${profitOpen.days?'▾':'▸'} Прибыль по дням</div>
      ${profitOpen.days?(d.days.length?`<div class="table-scroll" style="margin-top:10px"><table class="resp-table"><thead><tr>
        <th>День</th><th>Заказов</th><th>Выручка</th><th>Расходы</th><th>Заборы</th><th>Барахолка</th><th>Прибыль</th></tr></thead><tbody>
        ${d.days.map(r=>`<tr><td data-label="День">${esc(r.d?r.d.split('-').reverse().join('.'):'—')}</td>
          <td data-label="Заказов">${r.cnt}</td><td data-label="Выручка">${profitMoney(r.rev)}</td>
          <td data-label="Расходы">${profitMoney(r.cost)}</td>
          <td data-label="Заборы" style="color:${profitColor(r.main)}">${profitMoney(r.main)}</td>
          <td data-label="Барахолка" style="color:${profitColor(r.bar)}">${profitMoney(r.bar)}</td>
          <td data-label="Прибыль" style="font-weight:600;color:${profitColor(r.rev-r.cost)}">${profitMoney(r.rev-r.cost)}</td></tr>`).join('')}
        </tbody></table></div>
        ${d.freightAdjust?`<p class="muted" style="font-size:12px;margin-top:6px">В днях межгород взят по заказу; поправка по дате отправки (${profitMoney(d.freightAdjust)}) учтена только в итоге месяца.</p>`:''}`
        :'<p class="muted" style="margin-top:8px">Заказов за этот месяц нет.</p>'):''}
    </div>
    <div class="panel" style="padding:16px;margin-bottom:14px">
      <div class="dash-fold" data-prfold="partners" style="cursor:pointer;font-weight:600">${profitOpen.partners?'▾':'▸'} Партнёры: самые прибыльные и убыточные</div>
      ${profitOpen.partners?`
        <h4 style="margin:12px 0 6px">Топ-20 по прибыли</h4>${profitPartnerTable(top)}
        <h4 style="margin:16px 0 6px">Убыточные (${d.partners.filter(r=>r.profit<0).length})</h4>${profitPartnerTable(loss)}`:''}
    </div>
    <p class="muted" style="font-size:12px">Месячные фонды делятся на заказы, которые уже есть, поэтому в начале месяца прибыль на заказ занижена — к концу месяца она выравнивается. Меняются нормативы — в «Калькуляции».</p>`;
  const go=(dy,dm)=>{let m=profitMonth.month+dm,y=profitMonth.year+dy;if(m<0){m=11;y--;}if(m>11){m=0;y++;}profitMonth={year:y,month:m};renderProfit();};
  $('prPrev').onclick=()=>go(0,-1);
  $('prNext').onclick=()=>go(0,1);
  $('prMonth').onchange=e=>{profitMonth.month=+e.target.value;renderProfit();};
  $('prYear').onchange=e=>{profitMonth.year=+e.target.value;renderProfit();};
  $('main').querySelectorAll('[data-prfold]').forEach(el=>el.onclick=()=>{const k=el.dataset.prfold;profitOpen[k]=!profitOpen[k];renderProfit();});
}
