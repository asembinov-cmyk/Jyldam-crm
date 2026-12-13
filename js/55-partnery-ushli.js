/* «Партнёры» → вкладка «📉 Ушедшие» (просьба владельца 14.12.2026):
   партнёры, которые раньше давали заказы, но не дали ни одного за последние N дней.
   Считает база — partners_churn(p_days): партнёр заказа по partner_id, а без него по
   названию отправителя (как partner_order_counts). Только Jyldam и Барахолка. */
let pcDays=30, pcData=null, pcKey='', pcLoading=false, pcActive=null;
let pcF={q:'',type:'',city:'',sales:''}, pcSort={k:'last1',dir:-1};
async function pcLoad(force){
  const key=String(pcDays);
  if(pcLoading||(!force&&pcData&&pcKey===key))return;
  pcLoading=true;
  try{
    const [r,a]=await Promise.all([
      sb.rpc('partners_churn',{p_days:pcDays}),
      sb.rpc('partner_order_counts',{p_from:localDaysAgo(pcDays-1),p_to:localToday()})
    ]);
    if(r.error)throw r.error;
    pcData=r.data||[];pcKey=key;pcActive=a.error?null:(a.data||[]).length;
  }catch(e){pcData=null;toast('Не удалось посчитать: '+(e.message||e));}
  finally{pcLoading=false;}
  if(S.tab==='partners'&&partnersTab==='churn')pcDraw();
}
function pcRows(){
  const barOnly=typeof partnersBarOnly==='function'&&partnersBarOnly();
  const q=normName(pcF.q);
  let rows=(pcData||[]).filter(p=>{
    if(barOnly&&!p.is_baraholka)return false;
    if(pcF.type==='d'&&p.is_baraholka)return false;
    if(pcF.type==='b'&&!p.is_baraholka)return false;
    if(pcF.city&&(p.city_id?cityName(p.city_id):'')!==pcF.city)return false;
    if(pcF.sales&&(pcF.sales==='-'?p.sales_id:p.sales_id!==pcF.sales))return false;
    if(q&&!normName([p.name,p.phone,p.city_id?cityName(p.city_id):'',p.sales_id?salesName(p.sales_id):''].join(' ')).includes(q))return false;
    return true;});
  const val=p=>{switch(pcSort.k){
    case 'name':return (p.name||'').toLowerCase();
    case 'last':return p.last_at||'';
    case 'days':return +p.days_quiet||0;
    case 'total':return +p.total||0;
    case 'last1':return +p.n_last_month_active||0;
    case 'prev3':return +p.n_prev3m||0;
    case 'sum3':return +p.sum_prev3m||0;
    case 'first':return p.first_at||'';}return '';};
  rows.sort((a,b)=>{const x=val(a),y=val(b);const c=typeof x==='number'?x-y:String(x).localeCompare(String(y),'ru');return c*pcSort.dir;});
  return rows;
}
function pcHtml(){
  if(!pcData)return `<div class="panel" style="padding:24px;color:var(--muted)">${pcLoading?'Считаем…':'Нет данных — нажмите «Обновить»'}</div>`;
  const all=pcRows();
  const fmtD=v=>v?new Date(v).toLocaleDateString('ru-RU'):'—';
  const money=n=>Math.round(+n||0).toLocaleString('ru-RU')+' ₸';
  const recent=all.filter(p=>p.days_quiet<=pcDays+30);
  const lost=all.reduce((s,p)=>s+(+p.n_last_month_active||0),0);
  const lostRecent=recent.reduce((s,p)=>s+(+p.n_last_month_active||0),0);
  const big=all.filter(p=>(+p.n_last_month_active||0)>=30).length;
  const cities=[...new Set((pcData||[]).map(p=>p.city_id?cityName(p.city_id):'').filter(Boolean))].sort();
  const sales=[...new Set((pcData||[]).map(p=>p.sales_id).filter(Boolean))].map(id=>({id,n:salesName(id)})).sort((a,b)=>a.n.localeCompare(b.n,'ru'));
  const th=(k,t,tip)=>{const on=pcSort.k===k;return `<th class="st-sort${on?' on':''}" data-pcs="${k}" ${tip?`title="${esc(tip)}"`:''}>${t}<i>${on?(pcSort.dir>0?'▲':'▼'):'⇅'}</i></th>`;};
  const card=(t,v,s)=>`<div class="pc-card"><div class="pc-t">${t}</div><div class="pc-v">${v}</div>${s?`<div class="pc-s">${s}</div>`:''}</div>`;
  return `
  <div class="pc-cards">
    ${card('Ушли — не было заказов '+pcDays+' дн.',all.length,pcActive!=null?'активных сейчас: '+pcActive:'')}
    ${card('Ушли недавно','' +recent.length,'тишина от '+pcDays+' до '+(pcDays+30)+' дней — ещё можно вернуть')}
    ${card('Крупные','' +big,'30+ заказов в последний месяц перед уходом')}
    ${card('Заказов в месяц потеряли',lost.toLocaleString('ru-RU'),'из них у ушедших недавно: '+lostRecent.toLocaleString('ru-RU'))}
  </div>
  <div class="panel">
    <div class="panel-head staff-head">
      <span class="count">${all.length}</span>
      <input id="pcq" class="search" placeholder="Поиск: партнёр, телефон, город, менеджер…" value="${esc(pcF.q)}">
      <select id="pcdays">${[30,45,60,90,180].map(d=>`<option value="${d}" ${pcDays===d?'selected':''}>Нет заказов ${d} дн. и больше</option>`).join('')}</select>
      <select id="pctype"><option value="">Все партнёры</option><option value="d" ${pcF.type==='d'?'selected':''}>Доставка</option><option value="b" ${pcF.type==='b'?'selected':''}>Барахолка</option></select>
      <select id="pccity"><option value="">Город: все</option>${cities.map(c=>`<option ${pcF.city===c?'selected':''}>${esc(c)}</option>`).join('')}</select>
      <select id="pcsales"><option value="">Менеджер: все</option>${sales.map(s=>`<option value="${esc(s.id)}" ${pcF.sales===s.id?'selected':''}>${esc(s.n)}</option>`).join('')}<option value="-" ${pcF.sales==='-'?'selected':''}>— без менеджера —</option></select>
      <button class="btn ghost sm" id="pcrel">⟳ Обновить</button>
      <button class="btn ghost sm" id="pcxls">⬇ Excel</button>
    </div>
    <p class="staff-hint">Партнёры, у которых раньше были заказы, а за последние ${pcDays} дней — ни одного. «Месяц до ухода» — заказов за 30 дней перед последним заказом, «3 мес. до ухода» — за 90 дней. Двойное нажатие — карточка партнёра.</p>
    <div class="table-scroll"><table class="resp-table pc-table"><thead><tr>
      <th class="dir-num">№</th>${th('name','Партнёр')}<th>Город</th><th>Менеджер</th><th>Телефон</th>${th('first','Первый заказ')}${th('last','Последний заказ')}${th('days','Дней без заказов')}${th('last1','Месяц до ухода','Заказов за 30 дней перед последним заказом')}${th('prev3','3 мес. до ухода','Заказов за 90 дней перед последним заказом')}${th('sum3','Сумма за 3 мес.')}${th('total','Всего заказов')}
    </tr></thead><tbody>${all.length?all.map((p,i)=>{
      const hot=p.days_quiet<=pcDays+30;
      return `<tr data-pcid="${esc(p.partner_id)}" class="${hot?'pc-hot':''}">
      <td class="dir-num" data-label="№">${i+1}</td>
      <td data-label="Партнёр"><b>${esc(p.name||'—')}</b>${p.is_baraholka?' <span class="perf-type perf-type-b">Барахолка</span>':''}</td>
      <td data-label="Город">${p.city_id?esc(cityName(p.city_id)):'<span class="st-dim">—</span>'}</td>
      <td data-label="Менеджер">${p.sales_id?esc(salesName(p.sales_id)):'<span class="st-dim">—</span>'}</td>
      <td data-label="Телефон">${p.phone?phoneLink(p.phone):'<span class="st-dim">—</span>'}</td>
      <td data-label="Первый заказ">${fmtD(p.first_at)}</td>
      <td data-label="Последний заказ"><b>${fmtD(p.last_at)}</b></td>
      <td data-label="Дней без заказов"><span class="pc-days ${p.days_quiet<=pcDays+30?'hot':p.days_quiet<=120?'mid':'old'}">${p.days_quiet}</span></td>
      <td data-label="Месяц до ухода"><b>${(+p.n_last_month_active||0).toLocaleString('ru-RU')}</b></td>
      <td data-label="3 мес. до ухода">${(+p.n_prev3m||0).toLocaleString('ru-RU')}</td>
      <td data-label="Сумма за 3 мес.">${money(p.sum_prev3m)}</td>
      <td data-label="Всего заказов">${(+p.total||0).toLocaleString('ru-RU')}</td></tr>`;}).join(''):`<tr><td colspan="12" style="text-align:center;color:var(--muted);padding:26px">Ничего не найдено</td></tr>`}</tbody></table></div>
  </div>`;
}
function pcDraw(){
  const box=$('dirContent');if(!box)return;
  const foc=document.activeElement&&document.activeElement.id==='pcq'?document.activeElement.selectionStart:null;
  box.innerHTML=pcHtml();
  if(foc!=null&&$('pcq')){$('pcq').focus();$('pcq').setSelectionRange(foc,foc);}
  if($('pcq'))$('pcq').oninput=e=>{pcF.q=e.target.value;clearTimeout(window._pcT);window._pcT=setTimeout(pcDraw,250);};
  if($('pcdays'))$('pcdays').onchange=e=>{pcDays=+e.target.value;pcData=null;pcDraw();pcLoad(true);};
  if($('pctype'))$('pctype').onchange=e=>{pcF.type=e.target.value;pcDraw();};
  if($('pccity'))$('pccity').onchange=e=>{pcF.city=e.target.value;pcDraw();};
  if($('pcsales'))$('pcsales').onchange=e=>{pcF.sales=e.target.value;pcDraw();};
  if($('pcrel'))$('pcrel').onclick=()=>pcLoad(true);
  if($('pcxls'))$('pcxls').onclick=pcExcel;
  box.querySelectorAll('[data-pcs]').forEach(h=>h.onclick=()=>{const k=h.dataset.pcs;if(pcSort.k===k)pcSort.dir=-pcSort.dir;else{pcSort.k=k;pcSort.dir=['name'].includes(k)?1:-1;}pcDraw();});
  box.querySelectorAll('tr[data-pcid]').forEach(r=>r.ondblclick=()=>{if(typeof partnerModal==='function')partnerModal(r.dataset.pcid);});
}
function renderPartnersChurn(){
  const box=$('dirContent');if(!box)return;
  pcDraw();
  if(!pcData||pcKey!==String(pcDays))pcLoad();
}
function pcExcel(){
  if(typeof XLSX==='undefined'){toast('Excel ещё загружается — нажмите ещё раз');return;}
  const fmtD=v=>v?new Date(v).toLocaleDateString('ru-RU'):'';
  const data=pcRows().map((p,i)=>({'№':i+1,'Партнёр':p.name||'','Тип':p.is_baraholka?'Барахолка':'Доставка','Город':p.city_id?cityName(p.city_id):'',
    'Менеджер':p.sales_id?salesName(p.sales_id):'','Телефон':p.phone||'','Первый заказ':fmtD(p.first_at),'Последний заказ':fmtD(p.last_at),
    'Дней без заказов':p.days_quiet,'Месяц до ухода':+p.n_last_month_active||0,'3 мес. до ухода':+p.n_prev3m||0,'Сумма за 3 мес.':Math.round(+p.sum_prev3m||0),'Всего заказов':+p.total||0}));
  const ws=XLSX.utils.json_to_sheet(data);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Ушедшие');
  XLSX.writeFile(wb,'Ушедшие_партнёры_'+pcDays+'дн_'+localToday()+'.xlsx');
}
