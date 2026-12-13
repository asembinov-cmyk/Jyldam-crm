/* КОРОБКИ МЕЖГОРОДА И ПРИЁМ ЗАКАЗОВ КУРЬЕРОМ ПО ШТРИХ-КОДУ (14.12.2026).
   Задумка владельца: склад, собирая отправку в другой город, пикает в коробку накладную каждого заказа —
   так точно известно, что лежит в коробке. На коробку клеится наклейка со штрих-кодом «BX<номер>».
   Курьер в городе получения сканирует наклейку — все заказы коробки встают на него. Если в городе
   два курьера, второй сканирует накладную своего заказа — заказ переходит на него.

   Номер коробки — shipments.box_no (одна отправка = одна коробка; число коробок в поле «Кол-во коробок»
   по-прежнему вписывают руками). Приём курьером — функция базы courier_scan_take(код): «BX…» — вся коробка,
   иначе внутренний ID, номер KET или номер заказа Jyldam; закрытые заказы («ОПЛ…», итоговые) не трогает.
   Курьер в заказе меняется обычной записью — дальше работают прежние правила: «УТОЧНИТЬ», передача в KET. */

const IC_BOX_PREFIX='BX';
const icBoxCode=s=>s&&s.box_no?IC_BOX_PREFIX+s.box_no:'';

/* ---------- 1. Сканирование накладных при сборе отправки ---------- */
// Зовётся из shipmentModal (js/06) после того, как нарисован список заказов.
function icBoxScanBind(wrap){
  if(!wrap||wrap.querySelector('#s_scan'))return;
  const rows=[...wrap.querySelectorAll('[data-icorder],[data-icff]')];
  if(!rows.length)return;
  const codeOf=cb=>{const r=cb.closest('.ic-order-row');const c=r&&r.querySelector('.ic-o-code');return c?c.textContent.trim().toUpperCase():'';};
  const ext=cb=>{const r=cb.closest('.ic-order-row');const c=r&&r.querySelector('.ic-o-track');return c?c.textContent.trim().toUpperCase():'';};
  const box=document.createElement('div');
  box.className='ic-scan';
  box.innerHTML=`<div class="ic-scan-row">
      <input id="s_scan" placeholder="Сканируйте накладные заказов, которые кладёте в коробку" autocomplete="off">
      <button type="button" class="btn sm ghost" id="s_scan_only" disabled>Оставить только отсканированные</button>
    </div><div class="hint" id="s_scan_note">Отсканировано 0 из ${rows.length}</div>`;
  wrap.insertBefore(box,wrap.firstChild);
  const seen=new Set();
  const note=()=>{$('s_scan_note').textContent=`Отсканировано ${seen.size} из ${rows.length}`;$('s_scan_only').disabled=!seen.size;};
  const inp=$('s_scan');
  inp.onkeydown=e=>{
    if(e.key!=='Enter')return;
    e.preventDefault();e.stopPropagation();
    const c=inp.value.trim().toUpperCase();inp.value='';
    if(!c)return;
    const cb=rows.find(x=>codeOf(x)===c||ext(x)===c);
    if(!cb){if(typeof barScanBeep==='function')barScanBeep(false);toast('Заказа '+c+' нет в списке этой отправки',3000);return;}
    cb.checked=true;seen.add(cb);
    const r=cb.closest('.ic-order-row');if(r){r.classList.add('ic-scanned');r.scrollIntoView({block:'nearest'});}
    if(typeof barScanBeep==='function')barScanBeep(true);
    note();if(typeof updateShipLive==='function')updateShipLive();
  };
  $('s_scan_only').onclick=()=>{
    rows.forEach(cb=>{cb.checked=seen.has(cb);});
    if(typeof updateShipLive==='function')updateShipLive();
    toast('В коробке оставлены отсканированные: '+seen.size);
  };
  setTimeout(()=>inp.focus(),60);
}

/* ---------- 2. Наклейка на коробку (A6, 100×150 мм) ---------- */
async function icBoxLabel(id){
  const s=(S.shipments||[]).find(x=>x.id===id);
  if(!s){toast('Отправка не найдена');return;}
  if(!s.box_no){toast('У отправки нет номера коробки — обновите страницу');return;}
  await ensurePdfLib();
  if(!window.PDFLib){toast('Библиотека PDF не загрузилась');return;}
  const {PDFDocument,rgb}=PDFLib;
  const A=await qpwLoadAssets();
  const doc=await PDFDocument.create();doc.registerFontkit(window.fontkit);
  const xb=await doc.embedFont(A.xb,{subset:true}),reg=await doc.embedFont(A.reg,{subset:true}),semi=await doc.embedFont(A.semi,{subset:true});
  const MM=72/25.4,W=100*MM,H=150*MM,L=6*MM;
  const code=icBoxCode(s);
  // коды заказов коробки
  const codes=[];
  const ffIds=shipFfIds(s);
  if(ffIds.length){
    for(let i=0;i<ffIds.length;i+=200){
      const {data}=await sb.from('inbound_orders').select('code').in('id',ffIds.slice(i,i+200));
      (data||[]).forEach(r=>codes.push(r.code));
    }
  }
  (s.order_ids||[]).forEach(oid=>{const o=(S.orders||[]).find(x=>x.id===oid);codes.push(o?o.code:String(oid).slice(0,8));});
  const n=shipCount(s);
  const bc=barcodePngBytes(code,120);
  const bcImg=bc?await doc.embedPng(bc):null;
  const pages=Math.max(1,parseInt(s.weight)||1);
  for(let p=1;p<=pages;p++){
    const pg=doc.addPage([W,H]);
    const t=(x,y,str,f,sz)=>pg.drawText(String(str),{x,y:H-y,size:sz,font:f,color:rgb(0,0,0)});
    t(L,12*MM,'КОРОБКА МЕЖГОРОД'+(pages>1?`  ·  ${p} из ${pages}`:''),semi,9);
    t(L,24*MM,code,xb,30);
    if(bcImg)pg.drawImage(bcImg,{x:L,y:H-58*MM,width:W-2*L,height:30*MM});
    t(L,66*MM,'Куда: '+(courierCityName(s.dest_city_id)||'—'),xb,16);
    t(L,74*MM,'Откуда: '+(s.warehouse_id?warehouseName(s.warehouse_id):cityName(s.warehouse_city_id)),reg,10);
    t(L,80*MM,'Дата: '+fmtDate(s.ship_date)+'   ·   заказов: '+n,reg,10);
    pg.drawLine({start:{x:L,y:H-84*MM},end:{x:W-L,y:H-84*MM},thickness:0.8,color:rgb(0,0,0)});
    t(L,89*MM,'Заказы в коробке:',semi,8);
    const per=4,cw=(W-2*L)/per;let row=0;
    codes.forEach((c,i)=>{
      const col=i%per;row=Math.floor(i/per);
      const y=94*MM+row*3.6*MM;
      if(y<H-6*MM)t(L+col*cw,y,c,reg,7.5);
    });
    t(L,H-4*MM,'Курьер: отсканируйте этот штрих-код в «Мои доставки» → «Принять по штрих-коду»',reg,6);
  }
  const bytes=await doc.save();
  const blob=new Blob([bytes],{type:'application/pdf'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`Коробка_${code}.pdf`;
  document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},2000);
}

/* ---------- 3. Курьер принимает коробку или заказ сканом ---------- */
function dcabTakeOpen(){
  const body=`<div class="field"><label>Штрих-код коробки (BX…) или накладной заказа</label>
      <input id="dtk_code" placeholder="BX1095 или 10207407" autocomplete="off" inputmode="text"></div>
    <div style="display:flex;gap:8px;margin:6px 0 10px">
      <button type="button" class="btn primary" id="dtk_go">Принять</button>
      <button type="button" class="btn ghost" id="dtk_cam">📷 Камера</button>
    </div>
    <div id="dtk_cambox"></div>
    <div id="dtk_res" class="hint">Коробка: все её заказы встанут на вас. Накладная заказа: этот заказ перейдёт на вас (если в городе два курьера).</div>`;
  showInfo('Принять по штрих-коду',body);
  let cam=null;
  const go=async raw=>{
    const c=String(raw||$('dtk_code').value||'').trim();if(!c)return;
    const res=$('dtk_res');res.textContent='Принимаем…';
    try{
      const {data,error}=await sb.rpc('courier_scan_take',{p_code:c});
      if(error)throw error;
      if(typeof barScanBeep==='function')barScanBeep(true);
      const msg=data.kind==='box'?`Коробка BX${data.box}: на вас ${data.n} заказ(ов)${data.skip?`, закрытых пропущено: ${data.skip}`:''}`
        :`Заказ ${(data.codes||[])[0]||c} теперь ваш`;
      res.innerHTML=`<b style="color:#2E9E5B">✓ ${esc(msg)}</b>`;
      toast(msg,3500);
      $('dtk_code').value='';$('dtk_code').focus();
      if(typeof dcabLoad==='function')dcabLoad(true);
    }catch(e){
      if(typeof barScanBeep==='function')barScanBeep(false);
      res.innerHTML=`<b style="color:#C0392B">${esc(String(e.message||e).replace(/^.*?:\s*/,'')||'Не принято')}</b>`;
    }
  };
  $('dtk_code').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go();}};
  $('dtk_go').onclick=()=>go();
  $('dtk_cam').onclick=()=>{
    if(cam){cam.stop();cam=null;$('dtk_cam').textContent='📷 Камера';return;}
    if(typeof barCamStart!=='function'){toast('Камера недоступна');return;}
    cam=barCamStart($('dtk_cambox'),async code=>{await go(code);},{onStop:()=>{cam=null;const b=$('dtk_cam');if(b)b.textContent='📷 Камера';}});
    $('dtk_cam').textContent='Выключить камеру';
  };
  setTimeout(()=>{const f=$('dtk_code');if(f)f.focus();},60);
}
