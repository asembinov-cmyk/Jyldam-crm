/* «📥 Загрузить реестр платежей» (19.12.2026, просьба владельца — как «Загрузить ИИН» у KET).
   Реестр Казпочты о платежах в пользу ТОО QP Service (код платежа 5652): дата, сумма, ФИО и ИИН
   плательщика, номер заказа (трек). Заказ ищется по треку в Fullfilment и Jyldam (с Барахолкой).
   Найденному пишется ИИН и ФИО покупателя и данные платежа; почтовому заказу без «Оплачен» —
   «Статус отправки: Оплачен» и дата оплаты из реестра. Сумма реестра сверяется с суммой заказа.
   Всё считает база: post_payreg_apply(строки, проба, имя файла). Сначала проба, потом «Применить». */
let _payregBusy=false;

function payregParse(aoa){
  const low=r=>(r||[]).map(c=>String(c==null?'':c).trim().toLowerCase());
  let hi=-1;
  for(let i=0;i<Math.min(25,aoa.length);i++){
    const r=low(aoa[i]);
    if(r.some(c=>c.includes('шпи')||c.includes('номер заказа'))&&r.some(c=>c.includes('сумма'))){hi=i;break;}
  }
  if(hi<0)return {error:'В файле не нашлась строка заголовков («Номер заказа» / «ШПИ» и «Сумма платежа»).'};
  const H=low(aoa[hi]);
  const col=(...k)=>H.findIndex(h=>k.some(x=>h.includes(x)));
  const cd=col('дата'),cs=col('сумма'),ci=col('иин','бин'),cn=col('ф.и.о','фио'),ct=col('номер заказа','шпи'),ck=col('№ принят');
  if(ct<0||cs<0)return {error:'Нет колонки «Номер заказа» или «Сумма платежа».'};
  const rows=[];let skipped=0;
  for(let i=hi+1;i<aoa.length;i++){
    const v=aoa[i]||[];
    const t=String(v[ct]==null?'':v[ct]).replace(/\s/g,'').toUpperCase();
    if(!/^[A-Z]{2}\d{9}[A-Z]{2}$/.test(t)){if(t&&!/итог/i.test(String(v[0]||'')+String(v[1]||'')))skipped++;continue;}
    let d='';
    const dv=cd>=0?v[cd]:'';
    if(typeof dv==='number'&&typeof XLSX!=='undefined'&&XLSX.SSF){const p=XLSX.SSF.parse_date_code(dv);if(p)d=`${p.y}-${String(p.m).padStart(2,'0')}-${String(p.d).padStart(2,'0')}`;}
    else{
      const s=String(dv||'').trim(),m=s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})/);
      d=m?`20${m[3].slice(-2)}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`:s.slice(0,10);
    }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d))d='';
    let ss=String(cs>=0&&v[cs]!=null?v[cs]:'').replace(/\s/g,'');
    if(!ss.includes('.')&&ss.includes(','))ss=ss.replace(',','.');
    const s=+ss.replace(/[^\d.]/g,'')||0;
    const iin=ci>=0?String(v[ci]==null?'':v[ci]).split('.')[0].replace(/\D/g,''):'';
    rows.push({t,d,s,i:iin.length===12?iin:'',n:cn>=0?String(v[cn]||'').trim().slice(0,120):'',k:ck>=0?String(v[ck]==null?'':v[ck]).split('.')[0].trim().slice(0,40):''});
  }
  return {rows,skipped};
}

function payregPick(where){
  if(_payregBusy)return;
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё загружается — нажмите ещё раз через пару секунд');return;}
  const inp=document.createElement('input');inp.type='file';inp.accept='.xls,.xlsx,.csv';
  inp.onchange=async()=>{
    const f=inp.files&&inp.files[0];if(!f)return;
    let aoa;
    try{
      const wb=XLSX.read(await f.arrayBuffer(),{type:'array'});
      aoa=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{header:1,raw:true,defval:''});
    }catch(e){toast('Не удалось прочитать файл: '+(e&&e.message||e),8000);return;}
    const p=payregParse(aoa);
    if(p.error){showInfo('Реестр платежей',`<div class="hint">${esc(p.error)}</div>`);return;}
    if(!p.rows.length){showInfo('Реестр платежей','<div class="hint">В файле нет строк с трек-номером (вида QE505000016KZ).</div>');return;}
    payregRun(p.rows,f.name,where,p.skipped);
  };
  inp.click();
}

async function payregRun(rows,fname,where,skipped){
  _payregBusy=true;toast(`Сверяем ${rows.length} платежей с заказами…`,20000);
  let d;
  try{const r=await sb.rpc('post_payreg_apply',{p_rows:rows,p_dry:true,p_file:fname});if(r.error)throw r.error;d=r.data||{};}
  catch(e){toast('Не удалось сверить реестр: '+(typeof dbErrText==='function'?dbErrText(e):(e&&e.message||e)),9000);_payregBusy=false;return;}
  _payregBusy=false;
  const list=d.list||[],fm=v=>Math.round(+v||0).toLocaleString('ru-RU');
  const SRC={cpa:'Fullfilment',orders:'Jyldam',bar:'Барахолка'};
  const RES={paid:'станет «Оплачен»',already:'уже оплачен',refused:'«Отказ» — не меняем',courier:'курьерский — не меняем',noright:'нет прав',notfound:'не найден'};
  const fd=s=>s?String(s).slice(8,10)+'.'+String(s).slice(5,7)+'.'+String(s).slice(0,4):'—';
  const diffs=list.filter(x=>x.diff),nf=list.filter(x=>x.res==='notfound'),odd=list.filter(x=>['refused','courier','noright'].includes(x.res));
  const bySrc={};list.forEach(x=>{if(x.src){const k=x.src;bySrc[k]=(bySrc[k]||0)+1;}});
  const row=x=>`<tr><td>${esc(x.t)}</td><td>${x.src?esc(SRC[x.src]||x.src):'—'}</td><td>${x.code?esc(String(x.code)):'—'}</td><td>${fd(x.d)}</td><td class="num">${x.os!=null?fm(x.os):'—'}</td><td class="num">${fm(x.rs)}</td><td>${esc(RES[x.res]||x.res)}${x.cnt>1?` · платежей ${x.cnt}`:''}</td></tr>`;
  const tbl=(a,title)=>a.length?`<div style="margin-top:12px"><b>${title} — ${a.length}</b><div class="table-scroll" style="max-height:30vh"><table class="pb-table"><thead><tr><th>Трек</th><th>Раздел</th><th>Заказ</th><th>Дата платежа</th><th class="num">Сумма заказа</th><th class="num">Сумма реестра</th><th>Что будет</th></tr></thead><tbody>${a.map(row).join('')}</tbody></table></div></div>`:'';
  const copyText=['Трек\tРаздел\tЗаказ\tДата\tСумма заказа\tСумма реестра\tИтог'].concat(list.map(x=>[x.t,SRC[x.src]||'',x.code||'',fd(x.d),x.os!=null?Math.round(x.os):'',Math.round(+x.rs||0),RES[x.res]||x.res].join('\t'))).join('\n');
  const body=`<div class="hint" style="margin-bottom:8px">${esc(fname)} · строк с треком: <b>${d.rows||0}</b>${skipped?` · без трека пропущено: ${skipped}`:''}<br>
    Найдено: ${Object.keys(bySrc).map(k=>`${esc(SRC[k]||k)} — ${bySrc[k]}`).join(', ')||'нет'} · не найдено: <b>${d.notfound||0}</b></div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <div class="pb-card"><div class="hint">станут «Оплачен»</div><b style="font-size:20px">${d.paid||0}</b></div>
      <div class="pb-card"><div class="hint">уже оплачены</div><b style="font-size:20px">${d.already||0}</b></div>
      <div class="pb-card"><div class="hint">сумма не совпадает</div><b style="font-size:20px;color:${(d.diffs||0)?'var(--rust)':'inherit'}">${d.diffs||0}</b></div>
      <div class="pb-card"><div class="hint">не трогаем</div><b style="font-size:20px">${d.skip||0}</b></div>
    </div>
    <div class="hint" style="margin-top:8px">У всех найденных запишется ИИН и ФИО покупателя и данные платежа. ИИН у заказов, которые есть в KET, уйдёт туда.</div>
    ${tbl(diffs,'Сумма в реестре не совпадает с суммой заказа')}${tbl(nf,'Не найдены в CRM')}${tbl(odd,'Не меняем статус')}
    <div style="margin-top:10px"><button type="button" class="btn" id="prCopy">📋 Скопировать весь разбор</button></div>`;
  const ov=showModal('Реестр платежей почты'+(where?' · '+where:''),body,async()=>{
    if(_payregBusy)return false;
    _payregBusy=true;toast('Записываем…',20000);
    try{
      const r=await sb.rpc('post_payreg_apply',{p_rows:rows,p_dry:false,p_file:fname});if(r.error)throw r.error;
      const x=r.data||{};
      toast(`Реестр загружен: «Оплачен» — ${x.paid||0}, уже были оплачены — ${x.already||0}, не найдено — ${x.notfound||0}${x.diffs?`, расхождений суммы — ${x.diffs}`:''}`,9000);
      try{if(S.tab==='ket_orders'&&typeof inboundApplyFilterChange==='function')inboundApplyFilterChange();else if(typeof render==='function')render();}catch(_){}
      return true;
    }catch(e){toast('Не удалось записать: '+(typeof dbErrText==='function'?dbErrText(e):(e&&e.message||e)),9000);return false;}
    finally{_payregBusy=false;}
  },{wide:true,saveLabel:`Применить (${(d.paid||0)+(d.already||0)} заказов)`});
  const b=ov&&ov.querySelector('#prCopy');if(b)b.onclick=async()=>{const ok=typeof inbClipWrite==='function'?await inbClipWrite(copyText):false;toast(ok?'Разбор скопирован':'Не удалось скопировать');};
}
