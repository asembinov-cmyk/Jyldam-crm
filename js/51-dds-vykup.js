/* ПРОВЕСТИ ВЫКУП В «ДВИЖЕНИЕ ДЕНЕЖНЫХ СРЕДСТВ» ИЗ «ДЕЙСТВИЯ» (08.12.2026) — ТОЛЬКО АДМИНИСТРАТОР.
   Кнопка в «Действии» Fullfilment, «Заказов» Jyldam и Барахолки. Берёт отмеченные заказы, а без отметок — весь
   отобранный список, и отдаёт их базе (fin_orders_post_manual): она сама решает, что проводить.
     курьерский заказ со статусом курьера «ОПЛ Общие»        → «Выкуп», касса города
     почтовый заказ со «Статусом отправки: Оплачен»          → «Приход почта», касса ИП заказа
     заказ Барахолки со статусом «Успешно вручено адресату»  → «Приход почта», касса ИП заказа
   У почтового заказа без ИП (или у ИП без кассы) кассу выбирает администратор в этом окне.
   Сначала база только считает (p_dry) — окно показывает, какие проводки выйдут и что пропущено, — и лишь потом пишет.
   Заказ проводится один раз: повторное нажатие по тем же заказам ничего не создаёт. */
const FINPOST_MAX=5000;
const FINPOST_WHY={
  posted:'уже проведены раньше',
  not_paid:'не оплачены — нет нужного статуса',
  no_paydate:'нет даты оплаты',
  old:'оплачены до начала учёта в CRM — их проводила прежняя система',
  zero:'сумма 0 — не проводятся',
  no_partner:'партнёр не сопоставлен с партнёром «Финансов»',
  need_kassa:'не выбрана касса',
  no_city_kassa:'у города нет кассы'
};
function finPostCan(){return typeof isAdmin==='function'&&isAdmin();}
function finPostMoney(n){return (Math.round(+n||0)).toLocaleString('ru-RU')+' ₸';}
function finPostDay(d){const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(d||''));return m?`${m[3]}.${m[2]}.${m[1]}`:'—';}
let _finPostBusy=false;

// Fullfilment: отмеченные (со всех страниц), а без отметок — все по текущим фильтрам.
// getRows — inboundActionList из отрисовки раздела (она живёт внутри drawInboundOrders и снаружи не видна).
async function finPostFromInbound(getRows){
  if(!finPostCan()||_finPostBusy)return;
  _finPostBusy=true;
  try{
    let ids;
    if(typeof inbSelected!=='undefined'&&inbSelected.size>0)ids=[...inbSelected];
    else{toast('Собираем заказы по фильтру…',8000);const rows=typeof getRows==='function'?await getRows():[];ids=(rows||[]).map(o=>o.id);}
    await finPostOpen('cpa',ids,'Fullfilment');
  }catch(e){console.error('finPostFromInbound',e);toast('Не удалось собрать заказы: '+(typeof dbErrText==='function'?dbErrText(e):((e&&e.message)||e)),6000);}
  finally{_finPostBusy=false;}
}
// «Заказы» Jyldam и Барахолка: отмеченные из текущего списка, а без отметок — весь список по фильтрам
async function finPostFromOrders(){
  if(!finPostCan()||_finPostBusy)return;
  _finPostBusy=true;
  try{
    const sel=typeof ketSelRows==='function'?ketSelRows():[];
    const rows=sel.length?sel:filteredOrders();
    await finPostOpen('orders',rows.map(o=>o.id),(typeof ordersMode!=='undefined'&&ordersMode==='baraholka')?'Барахолка':'Jyldam');
  }finally{_finPostBusy=false;}
}
async function finPostCall(src,ids,kassa,dry){
  const {data,error}=await sb.rpc('fin_orders_post_manual',{p_src:src,p_ids:ids,p_kassa:kassa||null,p_dry:!!dry});
  if(error)throw error;
  return data||{};
}
function finPostErrText(code){
  return ({forbidden:'Проводить выкуп в «Движение денежных средств» может только администратор.',
    empty:'Нет заказов для проводки.',too_many:'Слишком много заказов за раз — не больше '+FINPOST_MAX+'.',
    bad_kassa:'Выбранная касса не найдена или скрыта.',no_config:'Проводка выкупа не настроена.'})[code]||('Отказ базы: '+code);
}
function finPostBodyHtml(res){
  const gs=res.groups||[],sk=res.skipped||{};
  const need=gs.filter(g=>g.need_kassa),needN=need.reduce((a,g)=>a+(+g.orders||0),0),needS=need.reduce((a,g)=>a+(+g.sum||0),0);
  const kindRu=k=>k==='post'?'Приход почта':'Выкуп';
  const rows=gs.map(g=>`<tr${g.need_kassa?' style="background:#FFF6E5"':''}>
      <td data-label="Категория">${kindRu(g.kind)}</td>
      <td data-label="Партнёр"><b>${esc(g.fin_partner||g.partner||'—')}</b>${g.fin_partner&&g.partner&&g.fin_partner!==g.partner?`<div class="hint" style="margin:0">${esc(g.partner)}</div>`:''}</td>
      <td data-label="Касса">${g.need_kassa?'<span style="color:#B45309;font-weight:600">выберите кассу ниже</span>':esc(g.kassa||'—')}${g.kind==='post'&&g.label?`<div class="hint" style="margin:0">отправитель ${esc(g.label)}</div>`:''}${g.kind!=='post'&&g.label&&g.label!==g.kassa?`<div class="hint" style="margin:0">город · ${esc(g.label)}</div>`:''}</td>
      <td data-label="За день">${finPostDay(g.day)}</td>
      <td data-label="Заказов" style="text-align:right">${(+g.orders||0).toLocaleString('ru-RU')}</td>
      <td data-label="Сумма" style="text-align:right;white-space:nowrap"><b>${finPostMoney(g.sum)}</b></td></tr>`).join('');
  const skKeys=Object.keys(sk).filter(k=>k!=='need_kassa'&&+sk[k]>0);
  const skipHtml=skKeys.length?`<div class="finpost-skip"><b>Не будут проведены:</b><ul style="margin:6px 0 0 18px;padding:0">${skKeys.map(k=>{
      let extra='';
      if(k==='no_partner'&&(res.no_partner||[]).length)extra=': '+res.no_partner.map(esc).join(', ');
      if(k==='no_city_kassa'&&(res.no_city_kassa||[]).length)extra=': '+res.no_city_kassa.map(esc).join(', ');
      return `<li>${esc(FINPOST_WHY[k]||k)} — <b>${(+sk[k]).toLocaleString('ru-RU')}</b>${extra}</li>`;}).join('')}</ul></div>`:'';
  const ready=+res.entries||0;
  return `<div class="finpost-sum">
      <div><span>Заказов в выборке</span><b>${(+res.total||0).toLocaleString('ru-RU')}</b></div>
      <div><span>Будет проводок</span><b>${ready.toLocaleString('ru-RU')}</b></div>
      <div><span>Заказов в них</span><b>${(+res.orders||0).toLocaleString('ru-RU')}</b></div>
      <div class="acc"><span>На сумму</span><b>${finPostMoney(res.sum)}</b></div></div>
    ${needN?`<div class="finpost-need">У <b>${needN.toLocaleString('ru-RU')}</b> почтовых заказов на <b>${finPostMoney(needS)}</b> не указан ИП (или у ИП не выбрана касса) — выберите ниже кассу, в которую их провести. Пока касса не выбрана, эти заказы не проводятся.</div>`:''}
    ${gs.length?`<div class="table-scroll" style="max-height:44vh;overflow:auto"><table class="resp-table"><thead><tr><th>Категория</th><th>Партнёр</th><th>Касса</th><th>За день</th><th style="text-align:right">Заказов</th><th style="text-align:right">Сумма</th></tr></thead><tbody>${rows}</tbody></table></div>`
      :'<div class="empty" style="padding:18px">Проводить нечего: среди выбранных заказов нет подходящих.</div>'}
    ${skipHtml}`;
}
// Один источник — обёртка над общим окном по нескольким разделам (вкладка «Все заказы» шлёт Jyldam и Fullfilment сразу)
async function finPostOpen(src,ids,where){return finPostOpenParts([{src,ids}],where);}
function finPostMerge(list){
  const out={total:0,entries:0,orders:0,sum:0,groups:[],skipped:{},no_partner:[],no_city_kassa:[]};
  list.forEach(r=>{if(!r)return;
    ['total','entries','orders','sum'].forEach(k=>{out[k]+=(+r[k]||0);});
    (r.groups||[]).forEach(g=>out.groups.push(g));
    Object.keys(r.skipped||{}).forEach(k=>{out.skipped[k]=(out.skipped[k]||0)+(+r.skipped[k]||0);});
    (r.no_partner||[]).forEach(x=>{if(!out.no_partner.includes(x))out.no_partner.push(x);});
    (r.no_city_kassa||[]).forEach(x=>{if(!out.no_city_kassa.includes(x))out.no_city_kassa.push(x);});});
  return out;
}
async function finPostCallParts(parts,kassa,dry){
  const res=[];
  for(const p of parts){const r=await finPostCall(p.src,p.ids,kassa,dry);if(r&&r.error)return r;res.push(r);}
  return finPostMerge(res);
}
async function finPostOpenParts(parts,where){
  parts=(parts||[]).map(p=>({src:p.src,ids:[...new Set((p.ids||[]).filter(Boolean))]})).filter(p=>p.ids.length);
  const n=parts.reduce((a,p)=>a+p.ids.length,0);
  if(!n){toast('Нет заказов: отметьте их галочками или задайте фильтр');return;}
  const big=parts.find(p=>p.ids.length>FINPOST_MAX);
  if(big){showInfo('Слишком много заказов',`<div class="hint">В выборке <b>${big.ids.length.toLocaleString('ru-RU')}</b> заказов одного раздела, а за один раз проводится не больше ${FINPOST_MAX.toLocaleString('ru-RU')}. Сузьте фильтр (например, «Оплата: сегодня») или отметьте заказы галочками.</div>`);return;}
  toast('Считаем, что пойдёт в «Движение денежных средств»…',2500);
  let res;
  try{res=await finPostCallParts(parts,null,true);}
  catch(e){showInfo('Не удалось посчитать',`<div class="hint">${esc(typeof dbErrText==='function'?dbErrText(e):((e&&e.message)||String(e)))}</div>`);return;}
  if(res.error){showInfo('Провести нельзя',`<div class="hint">${esc(finPostErrText(res.error))}</div>`);return;}
  const needKassa=(res.groups||[]).some(g=>g.need_kassa);
  let kassas=[];
  if(needKassa){
    try{
      const r=await sb.from('finance_kassa').select('id,name,kassa_type,archived').eq('kassa_type','cashless').order('name');
      kassas=(r.data||[]).filter(k=>!k.archived&&!/^\s*\d/.test(k.name||''));
    }catch(e){kassas=[];}
  }
  let kassaId='',cur=res;
  const ov=showModal(`Провести в «Движение денежных средств» · ${where}`,
    `<div class="hint" style="margin-bottom:10px">Курьерские заказы со статусом курьера «ОПЛ…» идут приходом «Выкуп» в кассу города, почтовые со статусом отправки «Оплачен» и заказы Барахолки «Успешно вручено адресату» — приходом «Приход почта» в кассу ИП. Одна проводка на партнёра, кассу и день. Заказ проводится один раз.</div>
     <div id="finPostBody">${finPostBodyHtml(res)}</div>
     ${needKassa?`<div class="field" style="margin-top:12px"><label>Касса для почтовых заказов без кассы ИП</label>
        <select id="finPostKassa"><option value="">— не проводить такие заказы —</option>${kassas.map(k=>`<option value="${esc(k.id)}">${esc(k.name)}</option>`).join('')}</select>
        <div class="hint" id="finPostKassaHint">Безналичная касса ИП, на счёт которого почта переводит деньги.</div></div>`:''}`,
    async()=>{
      if(!(+cur.entries>0)){toast(needKassa&&!kassaId?'Выберите кассу для почтовых заказов':'Проводить нечего');return false;}
      let out;
      try{out=await finPostCallParts(parts,kassaId||null,false);}
      catch(e){toast('Не проведено: '+(typeof dbErrText==='function'?dbErrText(e):((e&&e.message)||e)),8000);return false;}
      if(out.error){toast(finPostErrText(out.error),7000);return false;}
      toast(`Проведено в «Движение денежных средств»: проводок ${(+out.entries||0).toLocaleString('ru-RU')}, заказов ${(+out.orders||0).toLocaleString('ru-RU')}, на ${finPostMoney(out.sum)}`,8000);
      if(typeof S!=='undefined')S.finBal=null;     // остатки касс и партнёров изменились — раздел «Финансы» перечитает их
      return true;
    },{mid:true,saveLabel:'Провести'});
  const sel=ov.querySelector('#finPostKassa');
  if(sel)sel.onchange=async()=>{
    kassaId=sel.value;sel.disabled=true;
    const hint=ov.querySelector('#finPostKassaHint');if(hint)hint.textContent='Пересчитываем…';
    try{
      const r=await finPostCallParts(parts,kassaId||null,true);
      if(r.error){toast(finPostErrText(r.error),6000);}
      else{cur=r;const b=ov.querySelector('#finPostBody');if(b)b.innerHTML=finPostBodyHtml(r);}
    }catch(e){toast('Не удалось пересчитать: '+((e&&e.message)||e),6000);}
    finally{sel.disabled=false;if(hint)hint.textContent='Безналичная касса ИП, на счёт которого почта переводит деньги.';}
  };
}
