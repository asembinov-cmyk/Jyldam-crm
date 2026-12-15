/* «ОБНУЛИТЬ ШПИ» И «ЖУРНАЛ ИЗМЕНЕНИЙ СУММ» (15.12.2026).
   Обнулить ШПИ — пункт «Действия» в Fullfilment, «Заказах» Jyldam и «Всех заказах»: стирает трек у отмеченных
   заказов, чтобы присвоить новый. Пишет база — track_clear(src, ids): старый трек — в track_clears (по нему
   синхронизация с KET старый трек заказу Jyldam не вернёт), у Fullfilment трек заносится в edited_fields, у Jyldam
   снимается отметка печати бланка; запись о регистрации у почты (kazpost_bank_state) удаляется — новый трек
   зарегистрируется заново. Выданный номер остаётся в track_issued и второй раз не выдаётся.
   Журнал изменений сумм Fullfilment — только администратору (inb_sum_log_list). */

async function trackClearRun(parts,done){
  // parts: [{src:'cpa'|'orders', ids:[...]}]
  parts=(parts||[]).filter(p=>p.ids&&p.ids.length);
  const n=parts.reduce((a,p)=>a+p.ids.length,0);
  if(!n){toast('Сначала отметьте заказы галочками');return;}
  if(!confirm(`Обнулить ШПИ у отмеченных заказов (${n})?\n\nТрек-номер у заказов будет стёрт, чтобы присвоить новый кнопкой «Присвоить трек-номер». Заказы без трека пропускаются.\n\nВ KET стёртый трек не уходит: там останется прежний.`))return;
  let cleared=0,skipped=0,err='';
  for(const p of parts){
    for(let i=0;i<p.ids.length;i+=1000){
      let r;try{r=await sb.rpc('track_clear',{p_src:p.src,p_ids:p.ids.slice(i,i+1000)});}catch(e){r={error:e};}
      if(r.error){err=dbErrText(r.error);break;}
      cleared+=+((r.data||{}).cleared)||0;skipped+=+((r.data||{}).skipped)||0;
    }
    if(err)break;
  }
  if(typeof done==='function')try{await done();}catch(e){}
  showInfo('Обнулить ШПИ',`<div class="hint" style="line-height:1.7">
    Трек стёрт у <b>${cleared}</b> заказов.${skipped?`<br>Пропущено: ${skipped} — трека не было или нет права менять заказ.`:''}
    ${err?`<br><br><b style="color:var(--rust)">Остановлено:</b> ${esc(err)}`:''}
    ${cleared?'<br><br>Новый трек — «Действие» → «Присвоить трек-номер».':''}</div>`);
}

function sumLogCan(){return typeof isAdmin==='function'&&isAdmin();}
async function sumLogModal(){
  if(!sumLogCan())return;
  const td=localToday();
  let from=td.slice(0,8)+'01',to=td;
  const fmtN=v=>v==null?'—':Number(v).toLocaleString('ru-RU');
  const body=()=>`<div class="filters" style="margin-bottom:10px">
      <label class="hint">с <input type="date" id="slFrom" value="${from}"></label>
      <label class="hint">по <input type="date" id="slTo" value="${to}"></label>
      <button type="button" class="btn ghost" id="slOnlyMail">только почтовые</button></div>
    <div id="slBox" class="hint">Загружаем…</div>`;
  showInfo('Журнал изменений сумм · Fullfilment',body(),{wide:true});
  let mailOnly=false,rows=[];
  const draw=()=>{
    const list=rows.filter(r=>!mailOnly||r.dk==='mail');
    const tot=list.reduce((a,r)=>a+(+r.delta||0),0);
    const by={};list.forEach(r=>{const k=r.user_name||'—';by[k]=by[k]||{n:0,d:0};by[k].n++;by[k].d+=(+r.delta||0);});
    $('slBox').innerHTML=list.length?`
      <div style="margin-bottom:8px">Изменений: <b>${list.length}</b> · итог изменения: <b>${tot>0?'+':''}${fmtN(tot)} ₸</b>
        ${Object.keys(by).length?' · '+Object.keys(by).map(k=>`${esc(k)}: ${by[k].n} (${by[k].d>0?'+':''}${fmtN(by[k].d)} ₸)`).join(' · '):''}</div>
      <div class="table-scroll"><table class="resp-table"><thead><tr><th>Когда</th><th>Сотрудник</th><th>Заказ</th><th>Внешний ID партнёра</th><th>Тип</th><th>Поле</th><th>Было</th><th>Стало</th><th>Изменение</th></tr></thead><tbody>
      ${list.map(r=>`<tr><td data-label="Когда">${esc(fmtDateTime(r.at))}</td><td data-label="Сотрудник">${esc(r.user_name||'—')}</td>
        <td data-label="Заказ">${esc(r.code||'')}</td><td data-label="Внешний ID партнёра">${esc(r.pext||'—')}</td>
        <td data-label="Тип">${r.dk==='mail'?'почта':r.dk==='courier'?'курьер':'—'}</td>
        <td data-label="Поле">${r.field==='total_price'?'Сумма итого':'Сумма'}</td>
        <td data-label="Было">${fmtN(r.old_v)}</td><td data-label="Стало">${fmtN(r.new_v)}</td>
        <td data-label="Изменение"><b style="color:${(+r.delta||0)<0?'var(--rust)':'var(--green,#2E7D32)'}">${(+r.delta||0)>0?'+':''}${fmtN(r.delta)} ₸</b></td></tr>`).join('')}
      </tbody></table></div>`:'Изменений сумм за период нет.';
  };
  const load=async()=>{
    $('slBox').textContent='Загружаем…';
    let r;try{r=await sb.rpc('inb_sum_log_list',{p_from:from,p_to:to});}catch(e){r={error:e};}
    if(r.error){$('slBox').textContent='Не удалось загрузить: '+dbErrText(r.error);return;}
    rows=r.data||[];draw();
  };
  $('slFrom').onchange=e=>{from=e.target.value||from;load();};
  $('slTo').onchange=e=>{to=e.target.value||to;load();};
  $('slOnlyMail').onclick=e=>{mailOnly=!mailOnly;e.target.classList.toggle('active',mailOnly);draw();};
  load();
}
