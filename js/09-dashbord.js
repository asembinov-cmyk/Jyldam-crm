/* ================= МОДУЛЬ: ДАШБОРД ================= */
// перерисовать дашборд, если он сейчас открыт (после изменения сумм и т.п.)
function renderDashboardIfActive(){if(S.tab==='dashboard'){try{renderDashboard();}catch(e){}}}
// Выручка одного заказа — то же правило, что карточка «Выручка» в калькуляции
// (calcOrder). У «Оплачено отправителем» в order_sum стоит 0: получатель не платит,
// а тариф партнёра лежит в order_sum_orig. Статистика раньше складывала order_sum
// и эти заказы шли нулём.
function statOrderRevenue(o){
  if(!o)return 0;
  if(o.paid_by_sender){
    return (o.order_sum_orig!=null&&o.order_sum_orig!=='')?(parseFloat(o.order_sum_orig)||0):0;
  }
  return orderSum(o);
}
// выбранный период дашборда (по умолчанию текущий месяц/год)
let dashPeriod={year:new Date().getFullYear(),month:new Date().getMonth()}; // month 0-11
// ИИ-распознавание данных получателя (ФИО/адрес/телефон) с фото заказа → заполнение полей карточки
/* ИИ ЧИТАЕТ ВСЕ ФОТО ЗАКАЗА, А НЕ ТОЛЬКО ПЕРВОЕ (просьба владельца 05.12.2026): бланк и наклейка с треком
   бывают сняты разными кадрами. Все фото уходят ОДНИМ запросом (ai-proxy, поле images). Когда фото несколько,
   каждое уменьшается до AI_PHOTO_SIDE по длинной стороне: оригиналы с телефона по несколько мегабайт, и пачка
   из них не уместилась бы в запрос. Одно фото уходит как раньше, без уменьшения. */
const AI_PHOTO_MAX=6,AI_PHOTO_SIDE=2000;
function aiBlobB64(blob){
  return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(String(r.result).split(',')[1]);r.onerror=rej;r.readAsDataURL(blob);});
}
async function aiPhotoPart(blob,shrink){
  if(shrink){
    try{
      const bmp=await createImageBitmap(blob);
      const k=Math.min(1,AI_PHOTO_SIDE/Math.max(bmp.width,bmp.height));
      const c=document.createElement('canvas');c.width=Math.max(1,Math.round(bmp.width*k));c.height=Math.max(1,Math.round(bmp.height*k));
      c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
      if(bmp.close)bmp.close();
      const out=await new Promise(r=>c.toBlob(r,'image/jpeg',0.85));
      if(out)return {media_type:'image/jpeg',data:await aiBlobB64(out)};
    }catch(e){/* не уменьшилось — уйдёт как есть */}
  }
  return {media_type:blob.type||'image/jpeg',data:await aiBlobB64(blob)};
}
/* ШТРИХ-КОД С ФОТО (Барахолка, 06.12.2026). Трек-номер на наклейке посылки напечатан под штрих-кодом, и сам
   штрих-код — тот же номер. Читаем его прямо в браузере: это точно (у кода есть контрольная сумма) и не зависит от
   того, разберёт ли ИИ мелкие цифры. Где есть BarcodeDetector (Chrome, Android) — берём его; где нет (Safari,
   iPhone, Firefox) — ZXing с CDN, как в сканере «Сортировки». ИИ остаётся запасным путём. */
const AI_BC_TRACK_RE=/^[A-Z]{2}\d{9}KZ$/;
function aiBcKey(v){return String(v||'').replace(/\s+/g,'').toUpperCase();}
function aiBcCanvas(bmp,scale,rot,crop){
  // crop — доля высоты [от, до]; rot — 0 или 90 градусов
  const sx=0,sy=Math.round(bmp.height*(crop?crop[0]:0)),sw=bmp.width,sh=Math.round(bmp.height*((crop?crop[1]:1)-(crop?crop[0]:0)));
  const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
  const c=document.createElement('canvas');
  if(rot){c.width=h;c.height=w;}else{c.width=w;c.height=h;}
  const x=c.getContext('2d',{willReadFrequently:true});
  x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);
  if(rot){x.translate(h,0);x.rotate(Math.PI/2);}
  x.drawImage(bmp,sx,sy,sw,sh,0,0,w,h);
  return c;
}
let _aiBcDet;   // undefined — ещё не спрашивали, null — встроенного чтения нет
async function aiBcDetector(){
  if(_aiBcDet!==undefined)return _aiBcDet;
  _aiBcDet=null;
  try{
    if('BarcodeDetector' in window){
      const have=await window.BarcodeDetector.getSupportedFormats();
      const formats=['code_128','code_39','itf'].filter(f=>have.includes(f));
      if(formats.includes('code_128'))_aiBcDet=new window.BarcodeDetector({formats});
    }
  }catch(e){_aiBcDet=null;}
  return _aiBcDet;
}
async function aiBcZxing(){
  if(!window.ZXing){
    // предел 12 с: без него подвисшая загрузка библиотеки держала бы и чтение, и всё, что его ждёт (09.12.2026)
    try{await Promise.race([loadScriptOnce('https://cdn.jsdelivr.net/npm/@zxing/library@0.21.3/umd/index.min.js'),
      new Promise((_,rej)=>setTimeout(()=>rej(new Error('zxing timeout')),12000))]);}catch(e){return null;}
  }
  return window.ZXing||null;
}
// Все штрих-коды с одного фото (строки). force='zxing' — мимо встроенного чтения (для проверки).
async function aiBarcodesFromBlob(blob,force,quick){
  const out=[];const add=v=>{v=aiBcKey(v);if(v&&!out.includes(v))out.push(v);};
  let bmp;try{bmp=await createImageBitmap(blob);}catch(e){return out;}
  try{
    const det=force==='zxing'?null:await aiBcDetector();
    if(det){
      for(const rot of [0,1]){
        try{(await det.detect(aiBcCanvas(bmp,1,rot))).forEach(f=>add(f.rawValue));}catch(e){}
        if(out.some(v=>AI_BC_TRACK_RE.test(v)))return out;
      }
    }
    if(out.some(v=>AI_BC_TRACK_RE.test(v)))return out;
    const Z=await aiBcZxing();if(!Z)return out;
    const hints=new Map();
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS,[Z.BarcodeFormat.CODE_128,Z.BarcodeFormat.CODE_39,Z.BarcodeFormat.ITF]);
    hints.set(Z.DecodeHintType.TRY_HARDER,true);
    const reader=new Z.MultiFormatReader();
    const big=Math.max(bmp.width,bmp.height);
    // масштабы: как есть, вдвое мельче (шум телефона мешает) и до ~2000 px (мелкий код на большом фото)
    const scales=[1];if(big>1400)scales.push(1000/big);if(big<1600&&!quick)scales.push(Math.min(2,2000/big));
    // quick — при загрузке фото с телефона: без нарезки на полосы, чтобы фото без штрих-кода не задерживало загрузку
    const crops=quick?[null]:[null,[0,.5],[.25,.75],[.5,1]];
    for(const crop of crops)for(const sc of scales)for(const rot of [0,1]){
      try{
        const c=aiBcCanvas(bmp,sc,rot,crop);
        const src=new Z.HTMLCanvasElementLuminanceSource(c);
        for(const Bin of [Z.HybridBinarizer,Z.GlobalHistogramBinarizer]){
          try{const res=reader.decode(new Z.BinaryBitmap(new Bin(src)),hints);if(res&&res.getText)add(res.getText());}catch(e){}
        }
      }catch(e){}
      if(out.some(v=>AI_BC_TRACK_RE.test(v)))return out;
    }
    return out;
  }finally{if(bmp.close)bmp.close();}
}
/* БАРАХОЛКА: ТРЕК СРАЗУ ПРИ ЗАГРУЗКЕ ФОТО (просьба владельца 06.12.2026: «когда заказы Барахолки фоткают и грузят,
   система пусть сразу читает штрих-код и вставляет»). Зовётся после удачной загрузки фото к ЗАКАЗУ из трёх мест:
   поле фото в списке заказов заявки (js/10), «Загрузить фото пачкой» и «Создать заказы с фото» (js/11).
   Правила те же, что у кнопки «Распознать»: только заказ Барахолки, только ПУСТОЙ трек, только когда на фото ровно
   один номер вида «2 буквы, 9 цифр, KZ». Пишем с условием «трек всё ещё пуст» — чужую правку не затираем.
   Возвращает вставленный трек или ''. Ошибки чтения молчат: загрузке фото они мешать не должны. */
async function barTrackFromUpload(order,files){
  try{
    if(!order||!order.id||typeof isBaraholkaOrder!=='function'||!isBaraholkaOrder(order))return '';
    if(String(order.track||'').trim())return '';
    const found=[];
    for(const f of (files||[])){
      if(!f)continue;
      let blob=null;try{blob=_photoBlobByFile.get(f)||null;}catch(e){}
      if(!blob)blob=f;
      (await aiBarcodesFromBlob(blob,null,true)).forEach(v=>{
        if(AI_BC_TRACK_RE.test(v)&&!(typeof barTrackProblem==='function'&&barTrackProblem(v))&&!found.includes(v))found.push(v);});
    }
    if(found.length!==1){
      if(found.length>1)toast('На фото заказа #'+(order.code||'')+' два разных трек-номера — трек не вставлен, впишите нужный',6000);
      return '';
    }
    const tr=found[0];
    const {data,error}=await sb.from('orders').update({track:tr}).eq('id',order.id).or('track.is.null,track.eq.').select('id,track');
    if(error){
      // чаще всего это запрет дубля: такой трек уже стоит у другого заказа — значит, фото этой посылки уже загружали
      toast('Трек '+tr+' с фото не вставлен: '+(typeof dbErrText==='function'?dbErrText(error):String(error.message||error)),7000);
      return '';
    }
    if(!data||!data.length)return '';   // трек успели вписать, пока фото читалось
    order.track=tr;
    const so=(S.orders||[]).find(x=>x.id===order.id);if(so&&so!==order)so.track=tr;
    try{if(typeof logAction==='function')logAction('update','orders',{entity_id:order.id,entity_label:'Заказ '+(order.code||'')+': трек '+tr+' со штрих-кода на фото'});}catch(e){}
    return tr;
  }catch(e){console.warn('barTrackFromUpload',e);return '';}
}
/* ТРЕК СО ШТРИХ-КОДА — ПОСЛЕ ЗАГРУЗКИ, ПО ОДНОМУ (09.12.2026, жалоба «грузят фото, а фото не все загружаются»).
   Раньше штрих-код читался ВНУТРИ загрузки каждого фото: на iPhone разбор снимка тяжёлый (ZXing на главном потоке),
   а библиотека качалась без предела времени — пачка вставала на «Загружено 12/30…», и остальные фото не уходили.
   Теперь загрузка не ждёт чтения: фото уходят все, потом заказы Барахолки без трека читаются по одному,
   с пределом 15 с на заказ и паузой между ними. pairs — [{order, file}]. Возвращает число вставленных треков. */
async function barTracksAfterUpload(pairs,onStep){
  let n=0;const list=(pairs||[]).filter(p=>p&&p.order&&p.file&&typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(p.order)&&!String(p.order.track||'').trim());
  for(let i=0;i<list.length;i++){
    if(onStep)try{onStep(i+1,list.length);}catch(e){}
    try{
      const tr=await Promise.race([barTrackFromUpload(list[i].order,[list[i].file]),new Promise(r=>setTimeout(()=>r(''),15000))]);
      if(tr)n++;
    }catch(e){}
    await new Promise(r=>setTimeout(r,120));
  }
  return n;
}
async function aiRecognizeFromPhoto(o){
  const note=$('oAiNote');const btn=$('oAiRecognize');
  const setNote=(t,cls)=>{if(note){note.textContent=t;note.className='ai-recog-note '+(cls||'');}};
  const ph=pickupPhotos(o);
  if(!ph.length){setNote('Нет фото для распознавания','err');return;}
  const list=ph.slice(0,AI_PHOTO_MAX);
  if(btn)btn.disabled=true;setNote(list.length>1?`Распознаю данные с ${list.length} фото…`:'Распознаю данные с фото…','load');
  try{
    // фото лежат в закрытом хранилище: на каждое берём временную ссылку под текущего сотрудника,
    // грузим картинку и переводим в base64
    const imgs=[],blobs=[];
    for(const p of list){
      try{
        const url=await signedPhotoUrl(p);if(!url)continue;
        const blob=await (await fetch(url)).blob();
        imgs.push(await aiPhotoPart(blob,list.length>1));blobs.push(blob);
      }catch(e){/* одно фото не прочиталось — остальные всё равно уйдут */}
    }
    if(!imgs.length){setNote('Не удалось получить фото','err');if(btn)btn.disabled=false;return;}
    const many=imgs.length>1?' Тебе дано несколько фото ОДНОЙ И ТОЙ ЖЕ посылки (бланк, наклейка, упаковка, разные ракурсы): собери данные со всех фото вместе. Если на разных фото данные расходятся — верь бланку с данными получателя.':'';
    // БАРАХОЛКА: с фото читается ещё и ТРЕК-НОМЕР (просьба владельца 05.12.2026) — подпись под штрих-кодом наклейки
    // Казпочты. В заказах заборов трек выдаём мы сами, там его с фото не берём.
    const bar=(typeof isBaraholkaOrder==='function'&&isBaraholkaOrder(o))||(typeof ordersMode!=='undefined'&&ordersMode==='baraholka');
    // Штрих-код читаем сами, пока ИИ разбирает почерк: обе работы идут одновременно.
    const bcJob=bar?(async()=>{
      const all=[];
      for(const b of blobs){try{(await aiBarcodesFromBlob(b)).forEach(v=>{if(!all.includes(v))all.push(v);});}catch(e){}}
      return all;
    })():Promise.resolve([]);
    const trackAsk=bar?' Ещё верни поле "track" — трек-номер посылки: он напечатан крупно под штрих-кодом на наклейке посылки (наклейка наша или Казпочты), вид такой — 2 латинские буквы, 9 цифр и KZ на конце (например QS013822592KZ). Перепиши его знак в знак, как напечатано. Пустую строку в "track" возвращай, только если номера такого вида на фото нет вовсе.':'';
    const system='Ты распознаёшь рукописные и печатные бланки посылок логистической компании (Казахстан). На фото есть поле ПОЛУЧАТЕЛЬ с ФИО, адресом и телефоном. Верни СТРОГО JSON без пояснений и markdown, формат: {"client":"ФИО получателя","address":"адрес получателя","phone":"телефон только цифры"'+(bar?',"track":"трек-номер"':'')+'}. Телефон верни как есть на бланке, только цифры без пробелов и скобок (например 87026679187 или 7026679187). Если поле не читается — пустая строка. Не выдумывай — если не уверен, пустая строка.'+trackAsk+many;
    const prompt=bar?'Извлеки данные ПОЛУЧАТЕЛЯ (ФИО, адрес, телефон) и трек-номер с этого фото. Верни только JSON с полями client, address, phone, track.'
      :'Извлеки данные ПОЛУЧАТЕЛЯ (ФИО, адрес, телефон) с этого бланка. Верни только JSON.';
    // image — первое фото: прежняя версия ai-proxy про images не знает и прочитает хотя бы его
    const r=await callAI({system,prompt,image:imgs[0],images:imgs,model:'claude-sonnet-5',max_tokens:bar?500:400});
    const bcAll=await bcJob;
    // Треков на фото может оказаться два (сняли две посылки или фото попало не в тот заказ) — тогда не выбираем сами.
    const bcTracks=bcAll.filter(v=>AI_BC_TRACK_RE.test(v)&&(typeof barTrackProblem!=='function'||!barTrackProblem(v)));
    const bcTrack=bcTracks.length===1?bcTracks[0]:'';
    // ИИ не ответил или ответил не JSON — у Барахолки это не конец: трек со штрих-кода всё равно ставим
    let data=null,aiErr='';
    if(r.error)aiErr='Ошибка: '+r.error;
    else{
      let txt=(r.text||'').trim().replace(/^```json/i,'').replace(/```$/,'').trim();
      const a=txt.indexOf('{'),z=txt.lastIndexOf('}');if(a>0&&z>a)txt=txt.slice(a,z+1);
      try{data=JSON.parse(txt);}catch(e){aiErr='Не удалось разобрать ответ ИИ. Попробуйте ещё раз.';}
    }
    if(!data){
      if(!bcTrack){setNote(aiErr,'err');if(btn)btn.disabled=false;return;}
      data={};
    }
    // заполняем поля (не затираем уже заполненное без надобности — но предлагаем распознанное)
    let filled=[];
    if(data.client&&$('o_client')){$('o_client').value=String(data.client).toUpperCase();filled.push('ФИО');}
    if(data.address&&$('o_address')){$('o_address').value=String(data.address).toUpperCase();filled.push('адрес');}
    if(data.phone&&$('o_phone')){
      let digits=String(data.phone).replace(/\D/g,''); // только цифры
      // код страны 7/8 убираем ТОЛЬКО если 11 цифр (иначе теряем первую 7 у номеров 77xx)
      if(digits.length===11&&(digits[0]==='7'||digits[0]==='8'))digits=digits.slice(1);
      digits=digits.slice(-10); // последние 10 цифр (без кода страны — +7 уже в поле)
      const el=$('o_phone');
      if(digits.length>=10){
        const d=digits.slice(0,10);
        el.dataset.phone=d;el.value=fmt10(d); // +7 не пишем — он уже отображён в поле
        filled.push('телефон');
      }else if(digits.length>=9){
        el.dataset.phone=digits;el.value=fmt10(digits);
        filled.push('телефон (проверьте)');
      }
    }
    // Телефон вписан кодом, без нажатий — подсказку «такой клиент уже есть» зовём сами:
    // постоянного получателя надёжнее узнать по номеру, чем разбирать почерк.
    if(typeof ocsTrigger==='function')ocsTrigger('phone');
    // ТРЕК-НОМЕР (только Барахолка). Вставляем САМ только в пустое поле и только номер правильного вида;
    // трек, который уже стоит в заказе, не заменяем — одна неверная цифра это чужая посылка.
    const warn=[];
    if(imgs.length>1&&!(r.images>=imgs.length))warn.push('прочитано только первое фото — сервер распознавания прежней версии');
    else if(imgs.length<list.length)warn.push('часть фото получить не удалось — прочитано '+imgs.length+' из '+list.length);
    if(ph.length>AI_PHOTO_MAX)warn.push('у заказа '+ph.length+' фото, прочитаны первые '+AI_PHOTO_MAX);
    if(aiErr)warn.push('ФИО, адрес и телефон ИИ не прочитал ('+aiErr.replace(/^Ошибка:\s*/,'').replace(/\.$/,'')+') — впишите вручную или нажмите ещё раз');
    if(bar&&$('o_track')&&!$('o_track').disabled){
      const key=aiBcKey;
      let ai=key(data.track);
      // в цифровой части буква «O» — это ноль: так её иногда читает распознавание
      if(ai.length===13)ai=ai.slice(0,2)+ai.slice(2,11).replace(/O/g,'0')+ai.slice(11);
      // Штрих-код главнее подписи: у него есть контрольная сумма, а в подписи ИИ может ошибиться в цифре.
      const tr=bcTrack||ai,fromBc=!!bcTrack;
      const cur=key($('o_track').value);
      if(bcTracks.length>1){
        if(!cur||!bcTracks.includes(cur))warn.push('на фото заказа '+bcTracks.length+' разных трек-номера: '+bcTracks.join(', ')+' — трек не вставлен, впишите нужный и проверьте, те ли фото у заказа');
      }else if(!tr){if(!cur)warn.push('трек-номер на фото не прочитан (ни со штрих-кода, ни по подписи) — впишите вручную; на фото наклейка со штрих-кодом должна быть целиком и без бликов');}
      else{
        const prob=typeof barTrackProblem==='function'?barTrackProblem(tr):(AI_BC_TRACK_RE.test(tr)?'':'номер не похож на трек Казпочты');
        if(prob)warn.push('трек на фото прочитан как «'+tr+'», но '+prob.split(' — ')[0]+' — не вставлен, впишите вручную');
        else if(!cur){
          $('o_track').value=tr;$('o_track').dispatchEvent(new Event('input',{bubbles:true}));
          filled.push('трек-номер '+tr+(fromBc?' (со штрих-кода)':' (по подписи под штрих-кодом — сверьте с наклейкой)'));
          if(fromBc&&ai&&ai!==tr&&AI_BC_TRACK_RE.test(ai))warn.push('ИИ прочитал подпись как '+ai+' — взят номер со штрих-кода');
        }else if(cur!==tr)warn.push('на фото трек '+tr+(fromBc?' (со штрих-кода)':'')+', а в заказе стоит '+cur+' — проверьте, какой верный');
      }
    }
    const tail=warn.length?' '+warn.map(w=>w.charAt(0).toUpperCase()+w.slice(1)+'.').join(' '):'';
    if(filled.length)setNote('Заполнено: '+filled.join(', ')+'. Проверьте и при необходимости поправьте.'+tail,'ok');
    else setNote('Не удалось распознать данные. Впишите вручную.'+tail,'err');
  }catch(e){setNote('Ошибка распознавания: '+String(e&&e.message||e),'err');}
  if(btn)btn.disabled=false;
}

// ── ИИ-АССИСТЕНТ: вопросы к данным словами ──
// собираем КОМПАКТНУЮ сводку (агрегаты, не сырые заказы) — дёшево и быстро для ИИ
function aiBuildDataSummary(){
  // Без Барахолки: её цифр нет ни в карточках, ни в таблицах этого раздела, и помощник
  // отвечал бы числами, которых на экране не найти.
  const orders=mainOrders();
  const mon=o=>(o.pickup_date||o.created_at||'').slice(0,7);
  const by=(fn)=>{const m={};orders.forEach(o=>{const k=fn(o);if(k==null||k==='')return;m[k]=(m[k]||0)+1;});return m;};
  const byNested=(nameFn,filterFn)=>{
    const m={};
    orders.forEach(o=>{
      if(filterFn&&!filterFn(o))return;
      const n=nameFn(o);if(n==null||n==='')return;
      const mm=mon(o);if(!mm)return;
      if(!m[n])m[n]={Всего:0};
      m[n][mm]=(m[n][mm]||0)+1;m[n].Всего++;
    });
    return m;
  };
  const byMonth=by(o=>mon(o));
  const bySalesMonth=byNested(o=>o.sales_id?salesName(o.sales_id):'');
  const byCourierMonth=byNested(o=>o.order_courier_id?orderCourierName(o.order_courier_id):'');
  const byCityMonth=byNested(o=>o.courier_city_id?courierCityName(o.courier_city_id):'', o=>isCourierDelivery(o.delivery_id));
  // ПАРТНЁРЫ: заказы по партнёру и месяцам. Считаем через заявки (pickup → partner) + напрямую по orders.
  const pickupById={};(S.pickups||[]).forEach(p=>{pickupById[p.id]=p;});
  const partnerOrders=byNested(o=>{
    let pid=o.partner_id;
    if(!pid&&o.pickup_id&&pickupById[o.pickup_id])pid=pickupById[o.pickup_id].partner_id;
    return pid?partnerName(pid):'';
  });
  // дата ПОСЛЕДНЕГО заказа у каждого партнёра — прямой способ понять, кто «затих» и с какого
  // числа, без нужды в помесячной/недельной разбивке (например: «кто не заказывал с 15 августа»)
  const partnerLastOrderDate={};
  orders.forEach(o=>{
    let pid=o.partner_id;
    if(!pid&&o.pickup_id&&pickupById[o.pickup_id])pid=pickupById[o.pickup_id].partner_id;
    const nm=pid?partnerName(pid):'';if(!nm)return;
    const d=(o.pickup_date||o.created_at||'').slice(0,10);if(!d)return;
    if(!partnerLastOrderDate[nm]||d>partnerLastOrderDate[nm])partnerLastOrderDate[nm]=d;
  });
  // ЗАКАЗЫ ПАРТНЁРА ПО ДНЯМ.
  //
  // В сводке были только месячные суммы, и на вопрос «сколько партнёров дают до 5 заказов
  // в день» помощник честно отвечал, что данных нет: 120 заказов за месяц — это и 4 в день
  // у ежедневного партнёра, и 60 в день у того, кто отгрузил дважды. Считаем то, из чего
  // такой вопрос решается: в скольких днях месяца партнёр вообще отгружал, сколько в
  // среднем в такой день и сколько максимум за один день.
  //
  // Только последние три месяца: эта разбивка уходит в запрос к ИИ целиком, и вся история
  // по всем партнёрам раздула бы её на пустом месте.
  const lastMonths=[...new Set(orders.map(o=>mon(o)).filter(Boolean))].sort().slice(-3);
  const byPartnerDay={};
  orders.forEach(o=>{
    const mm=mon(o);if(!mm||lastMonths.indexOf(mm)<0)return;
    let pid=o.partner_id;
    if(!pid&&o.pickup_id&&pickupById[o.pickup_id])pid=pickupById[o.pickup_id].partner_id;
    const nm=pid?partnerName(pid):'';if(!nm)return;
    const d=(o.pickup_date||o.created_at||'').slice(0,10);if(!d)return;
    if(!byPartnerDay[nm])byPartnerDay[nm]={};
    if(!byPartnerDay[nm][mm])byPartnerDay[nm][mm]={};
    byPartnerDay[nm][mm][d]=(byPartnerDay[nm][mm][d]||0)+1;
  });
  const partnerDayStats={};
  Object.entries(byPartnerDay).forEach(([nm,months])=>{
    partnerDayStats[nm]={};
    Object.entries(months).forEach(([mm,days])=>{
      const counts=Object.values(days);
      const total=counts.reduce((a,b)=>a+b,0);
      partnerDayStats[nm][mm]={
        дней_с_заказами:counts.length,
        всего_за_месяц:total,
        в_среднем_в_день:Math.round(total/counts.length*10)/10,
        максимум_за_день:counts.reduce((a,b)=>Math.max(a,b),0),
      };
    });
  });
  // Готовое распределение: на вопрос «сколько партнёров дают до N в день» ответ должен
  // быть просмотром строки, а не расчётом по двумстам партнёрам — иначе ИИ считает
  // в уме и ошибается.
  const partnersByIntensity={};
  lastMonths.forEach(mm=>{
    const b={'меньше_1_в_день':0,'от_1_до_5_в_день':0,'от_5_до_10_в_день':0,'больше_10_в_день':0};
    Object.values(partnerDayStats).forEach(m=>{
      const r=m[mm];if(!r)return;
      const a=r.в_среднем_в_день;
      if(a<1)b['меньше_1_в_день']++;
      else if(a<=5)b['от_1_до_5_в_день']++;
      else if(a<=10)b['от_5_до_10_в_день']++;
      else b['больше_10_в_день']++;
    });
    partnersByIntensity[mm]=b;
  });
  // ВСЕ партнёры из справочника (чтобы видеть тех, кто дал 0 заказов)
  const allPartners={};(S.partners||[]).forEach(p=>{
    const nm=p.name||p.title||'';if(!nm)return;
    allPartners[nm]=partnerOrders[nm]?partnerOrders[nm].Всего:0;
  });
  const partnersNoOrders=Object.entries(allPartners).filter(([n,c])=>c===0).map(([n])=>n);
  // новые партнёры по месяцам регистрации (дата создания карточки партнёра, не дата первого заказа) —
  // и количество, и сами имена, чтобы ИИ мог перечислить их поимённо, а не только назвать цифру
  const partnersByRegMonth={};
  const partnersNamesByRegMonth={};
  (S.partners||[]).forEach(p=>{
    const mm=(p.created_at||'').slice(0,7);if(!mm)return;
    partnersByRegMonth[mm]=(partnersByRegMonth[mm]||0)+1;
    if(!partnersNamesByRegMonth[mm])partnersNamesByRegMonth[mm]=[];
    partnersNamesByRegMonth[mm].push(p.name||p.title||'без названия');
  });
  // заявки на забор по месяцам
  const pickupsByMonth={};(S.pickups||[]).forEach(p=>{const mm=(p.pickup_date||p.created_at||'').slice(0,7);if(mm)pickupsByMonth[mm]=(pickupsByMonth[mm]||0)+1;});
  const byStatus={};orders.forEach(o=>{if(!o.status_id)return;const s=orderStatusObj(o.status_id);const n=s?s.name:'';if(n)byStatus[n]=(byStatus[n]||0)+1;});
  let courier=0,mail=0;orders.forEach(o=>{if(isCourierDelivery(o.delivery_id))courier++;else mail++;});
  const revMonth={};orders.forEach(o=>{const mm=mon(o);if(!mm)return;revMonth[mm]=(revMonth[mm]||0)+statOrderRevenue(o);});
  const noTrack=orders.filter(o=>!o.track).length;
  const noClient=orders.filter(o=>!o.client).length;
  const noPhone=orders.filter(o=>!o.phone).length;
  return {
    Пояснение:'Выручка_по_месяцам считает заказ с галочкой «Оплачено отправителем» по тарифу партнёра, а не по нулю. Разбивки — заказы по месяцам ГГГГ-ММ + поле Всего. Партнёры_все_заказов = сколько всего заказов дал каждый партнёр (0 = не давал). Партнёры_без_заказов — список тех, кто не дал ни одного заказа. Партнёры_дата_последнего_заказа — на какую дату (ГГГГ-ММ-ДД) был последний заказ у каждого партнёра, кто давал заказы хотя бы раз — используй это поле, чтобы отвечать на вопросы вида «кто перестал заказывать с такого-то числа» (сравнивай дату последнего заказа с нужным порогом). Новых_партнёров_по_месяцам_регистрации — сколько партнёров ЗАРЕГИСТРИРОВАНО (создана карточка) в каждом месяце ГГГГ-ММ, это НЕ то же самое, что заказы партнёра. Заказы_партнёров_в_день (последние 3 месяца) — по каждому партнёру и месяцу: в скольких ДНЯХ он отгружал, сколько всего, сколько в СРЕДНЕМ за такой день и максимум за один день; «в среднем в день» считается по дням с заказами, а не по всем календарным дням месяца. Партнёров_по_интенсивности — уже подсчитанное распределение партнёров по среднему числу заказов в день за месяц, отвечай по нему на вопросы вида «сколько партнёров дают до 5 заказов в день».',
    Сегодняшняя_дата:localToday(),
    Всего_заказов:orders.length,
    Всего_партнёров:(S.partners||[]).length,
    Новых_партнёров_по_месяцам_регистрации:partnersByRegMonth,
    Новых_партнёров_имена_по_месяцам:partnersNamesByRegMonth,
    Всего_заявок_на_забор:(S.pickups||[]).length,
    Курьерских:courier, Почтовых:mail,
    Заказов_по_месяцам:byMonth,
    Заявок_по_месяцам:pickupsByMonth,
    Выручка_по_месяцам:Object.fromEntries(Object.entries(revMonth).map(([k,v])=>[k,Math.round(v)])),
    Заказы_менеджеров:bySalesMonth,
    Заказы_курьеров_доставки:byCourierMonth,
    Заказы_по_городам:byCityMonth,
    Заказы_партнёров_по_месяцам:partnerOrders,
    Заказы_партнёров_в_день:partnerDayStats,
    Партнёров_по_интенсивности:partnersByIntensity,
    Партнёры_все_заказов:allPartners,
    Партнёры_без_заказов:partnersNoOrders,
    Партнёры_дата_последнего_заказа:partnerLastOrderDate,
    Заказов_по_статусам:byStatus,
    Без_трек_кода:noTrack, Без_ФИО_клиента:noClient, Без_телефона:noPhone,
  };
}
let _aiHistory=[];
function aiAssistantModal(){
  const body=`
    <div class="ai-wrap">
      <div class="ai-hint">Задайте вопрос о заказах, партнёрах, курьерах словами. Например: «Какие партнёры не давали заказы?», «Какие партнёры перестали заказывать с 15 августа?», «Сколько заказов у Шамшиевой за июль?», «Какой курьер собрал больше всего?», «Сколько новых партнёров зарегистрировано в августе?», «Сколько партнёров дают до 5 заказов в день?», «Сколько заказов без трек-кода?»</div>
      <div class="ai-log" id="aiLog">${_aiHistory.map(m=>`<div class="ai-msg ai-${m.role}">${esc(m.text)}</div>`).join('')||'<div class="ai-empty">Пока нет вопросов</div>'}</div>
      <div class="ai-input-row">
        <input id="aiQ" placeholder="Ваш вопрос…" autocomplete="off">
        <button class="btn primary" id="aiAsk">Спросить</button>
      </div>
      <div class="ai-note">ИИ отвечает по сводке ваших данных. Точные списки смотрите в фильтрах.</div>
    </div>`;
  showInfo('🤖 Помощник по данным',body,{wide:true});
  const ask=async()=>{
    const q=($('aiQ')||{}).value?.trim();if(!q)return;
    const log=$('aiLog');const btn=$('aiAsk');
    _aiHistory.push({role:'user',text:q});
    log.innerHTML+=`<div class="ai-msg ai-user">${esc(q)}</div><div class="ai-msg ai-assistant ai-loading" id="aiLoading">Думаю…</div>`;
    log.scrollTop=log.scrollHeight;$('aiQ').value='';btn.disabled=true;
    // разбивка строится по трём последним месяцам — они должны быть в памяти целиком
    try{await histEnsureRecentMonths(3);}catch(e){console.warn('ai history',e);}
    const summary=aiBuildDataSummary();
    const system='Ты — аналитик логистической компании Jyldam. Отвечай кратко и по делу на русском, опираясь ТОЛЬКО на предоставленную сводку данных в JSON. В разбивках для каждого имени указаны заказы по месяцам ГГГГ-ММ и поле Всего. Месяцы: 2026-06 = июнь, 2026-07 = июль. Для партнёров: Партнёры_все_заказов — сколько всего заказов дал каждый (0 = не давал), Партнёры_без_заказов — готовый список не дававших, Новых_партнёров_по_месяцам_регистрации — количество ЗАРЕГИСТРИРОВАННЫХ (создана карточка, не заказ) партнёров по месяцам, Новых_партнёров_имена_по_месяцам — их имена по тем же месяцам (используй для вопросов «кто именно» / «список новых партнёров»). Если спрашивают про конкретный месяц — бери значение месяца из разбивки. Если данных нет — скажи об этом. Не выдумывай. Суммы округляй, добавляй «₸». Списки можешь давать полностью.';
    const prompt=`Сводка данных по заказам (JSON):\n${JSON.stringify(summary)}\n\nВопрос: ${q}`;
    const r=await callAI({system,prompt,model:'claude-haiku-4-5-20251001',max_tokens:1500});
    const loading=$('aiLoading');if(loading)loading.remove();
    const answer=r.error?('Ошибка: '+r.error):(r.text||'Нет ответа');
    _aiHistory.push({role:'assistant',text:answer});
    log.innerHTML+=`<div class="ai-msg ai-assistant">${esc(answer)}</div>`;
    log.scrollTop=log.scrollHeight;btn.disabled=false;$('aiQ').focus();
  };
  if($('aiAsk'))$('aiAsk').onclick=ask;
  if($('aiQ'))$('aiQ').onkeydown=e=>{if(e.key==='Enter')ask();};
}

// Какие таблицы раскрыты. Сбрасывается при каждом входе в раздел (см. render в js/03):
// по умолчанию обе свёрнуты.
const dashOpen={days:false,pickers:false};
// ВКЛАДКА СТАТИСТИКИ: обычные заказы или Барахолка (решение владельца 02.10.2026).
// Барахолка — отдельная ветка бизнеса, и смотреть её надо отдельно, а не вперемешку.
// Видна только тому, кому выдано право на модуль «Барахолка», — то же право закрывает
// и сам модуль. Живёт в памяти вкладки: ушёл и вернулся — снова «Обычные».
let dashSub='main';
function renderDashboard(){
  // заказы ещё догружаются в фоне — показываем аккуратный лоадер вместо нулей
  if((!S.orders||!S.orders.length)&&S._heavyLoading&&!S._heavyLoaded){
    $('main').innerHTML='<div class="page-head"><div><h1>Добро пожаловать 👋</h1></div></div><div class="loading" style="padding:60px">Загружаем заказы…</div>';
    return;
  }
  // Право могли отобрать, пока человек стоял на вкладке Барахолки — иначе он остался бы
  // смотреть закрытый раздел до перезагрузки страницы.
  if(dashSub==='bar'&&!canMod('baraholka'))dashSub='main';
  const bar=dashSub==='bar';
  const orders=bar?barOnlyOrders():mainOrders();
  // ДЕНЬ ЗАКАЗА — КАК В ГРИДЕ «ЗАКАЗОВ» (14.12.2026, просьба владельца): по времени Астаны, а заказ из чата — в день
  // забора (orderGridDay, js/11). Раньше брался день по Гринвичу: заказ, созданный после полуночи по Астане, уходил во вчера.
  const gday=o=>typeof orderGridDay==='function'?orderGridDay(o):(o.created_at||'').slice(0,10);
  // У Барахолки заявок на забор не бывает вовсе: заказы приходят готовым реестром,
  // курьер к партнёру не ездит. Поэтому на её вкладке цифры по заборам — нули, а таблица
  // «Заборщики по дням» прячется целиком: пустая таблица выглядит поломкой.
  // С 09.12.2026 у Барахолки есть свои заявки на забор, и в «Заявках» они на отдельной вкладке.
  // «Обычные заказы» считают заявки БЕЗ Барахолки — иначе числа не сходились с разделом «Заявки».
  const _barNames=typeof pickupBarNameSet==='function'?pickupBarNameSet():null;
  const _isBarPk=p=>typeof pickupIsBaraholka==='function'&&pickupIsBaraholka(p,_barNames);
  const pickups=(S.pickups||[]).filter(p=>bar?_isBarPk(p):!_isBarPk(p));
  // классификация по названию статуса
  const isNew=o=>{const s=orderStatusObj(o.status_id);return !s||/получено от отправ|нов|создан/i.test(s.name||'');};
  const inWay=o=>{const s=orderStatusObj(o.status_id);return s&&/прибыл|выехал|пути|курьер|отправл|передан/i.test(s.name||'');};
  const delivered=o=>{const s=orderStatusObj(o.status_id);return s&&/доставлен|выдан|заверш/i.test(s.name||'');};
  const problem=o=>{const s=orderStatusObj(o.status_id);return s&&/проблем|возврат|отмен|ошибк/i.test(s.name||'');};
  const today=localToday();
  const cNew=orders.filter(isNew).length, cWay=orders.filter(inWay).length,
        cDel=orders.filter(delivered).length, cProb=orders.filter(problem).length;
  const todayCount=orders.filter(o=>gday(o)===today).length;
  const couriersOn=new Set(orders.filter(o=>o.order_courier_id).map(o=>o.order_courier_id)).size;
  const d=new Date();const days=['Воскресенье','Понедельник','Вторник','Среда','Четверг','Пятница','Суббота'];
  const months=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
  const dateStr=`${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${days[d.getDay()]}`;

  // ── СВОДНАЯ СТАТИСТИКА ПО ДНЯМ ──
  // помощники: город Алматы/Астана
  const isAlmaty=cid=>/алмат/i.test(cityName(cid)||'');
  const isAstana=cid=>/астан|нур-?султан/i.test(cityName(cid)||'');
  // город забора заказа: pickup_city_id, а если пусто — город партнёра-отправителя
  const orderPickupCity=o=>{
    if(o.pickup_city_id)return o.pickup_city_id;
    if(o.partner_id){const p=S.partners.find(x=>x.id===o.partner_id);if(p&&p.city_id)return p.city_id;}
    return null;
  };
  // собираем все даты (по дате создания заказов и заявок)
  const dateSet=new Set();
  orders.forEach(o=>{const dt=gday(o);if(dt)dateSet.add(dt);});
  pickups.forEach(p=>{const dt=(p.pickup_date||'').slice(0,10);if(dt)dateSet.add(dt);});
  const allDatesAll=[...dateSet].sort((a,b)=>b.localeCompare(a)); // новые сверху
  // фильтруем даты по выбранному месяцу/году (как и верхние карточки)
  const selMonthStr=`${dashPeriod.year}-${String(dashPeriod.month+1).padStart(2,'0')}`;
  const allDates=allDatesAll.filter(dt=>dt.slice(0,7)===selMonthStr);
  // строим строки статистики
  const statRows=allDates.map(dt=>{
    const dayOrders=orders.filter(o=>gday(o)===dt);
    // заявки этого дня — по ДАТЕ ЗАБОРА (pickup_date)
    const dayPickups=pickups.filter(p=>(p.pickup_date||'').slice(0,10)===dt);
    // собранные заявки (статус «забрал посылки / собрано»)
    const collectedPickups=dayPickups.filter(p=>isCollectedStatus(p.status_id));
    // заказы: всего + по городу забора (pickup_city_id)
    const ordTotal=dayOrders.length;
    const ordAlmaty=dayOrders.filter(o=>isAlmaty(orderPickupCity(o))).length;
    const ordAstana=dayOrders.filter(o=>isAstana(orderPickupCity(o))).length;
    // заборы: СОБРАНО из ВСЕГО + собранные по городу заявки
    const pkTotal=dayPickups.length;            // всего заявок с забором в этот день
    const pkCollected=collectedPickups.length;  // из них собрано (забрал посылки)
    const pkAlmaty=collectedPickups.filter(p=>isAlmaty(p.city_id)).length;
    const pkAstana=collectedPickups.filter(p=>isAstana(p.city_id)).length;
    // курьерская / почтовая доставка (по типу доставки заказа)
    const courierDel=dayOrders.filter(o=>isCourierDelivery(o.delivery_id)).length;
    const mailDel=dayOrders.filter(o=>o.delivery_id&&!isCourierDelivery(o.delivery_id)).length;
    return {dt,ordTotal,ordAlmaty,ordAstana,pkTotal,pkCollected,pkAlmaty,pkAstana,courierDel,mailDel};
  });

  // ── ДАННЫЕ ДЛЯ ВЕРХНИХ КАРТОЧЕК (за выбранный месяц) ──
  // границы выбранного месяца (dashPeriod)
  const mStart=new Date(dashPeriod.year,dashPeriod.month,1);
  const mEnd=new Date(dashPeriod.year,dashPeriod.month+1,0);
  const monthStr=`${mStart.getFullYear()}-${String(mStart.getMonth()+1).padStart(2,'0')}-01`;
  const monthEndStr=`${mEnd.getFullYear()}-${String(mEnd.getMonth()+1).padStart(2,'0')}-${String(mEnd.getDate()).padStart(2,'0')}`;
  const inMonth=d=>{const x=(d||'').slice(0,10);return x&&x>=monthStr&&x<=monthEndStr;};
  // подпись периода: 01.06.2026 – 30.06.2026
  const periodLabel=`${fmtDate(monthStr)} – ${fmtDate(monthEndStr)}`;

  // 1) ОБЩЕЕ КОЛ-ВО ЗАКАЗОВ за месяц по ДАТЕ СОЗДАНИЯ (created_at) — как и в списке «Заказы»,
  // чтобы цифры на дашборде и в самом списке совпадали (раньше считали по дате забора, из-за
  // правила про 12:00 заказ мог «переехать» в другой месяц по одной дате, но не по другой)
  const ordersMonth=orders.filter(o=>inMonth(gday(o))).length;
  // 2) Заявки на забор: собрано за месяц (по дате забора) + сегодня ожидается
  const pkMonth=pickups.filter(p=>inMonth(p.pickup_date));
  const pkCollectedMonth=pkMonth.filter(p=>isCollectedStatus(p.status_id)).length;
  const isWaiting=p=>{const s=statusObj(p.status_id);return !s||/нов|ожид|создан|принят/i.test(s.name||'');};
  const pkTodayWaiting=pickups.filter(p=>(p.pickup_date||'').slice(0,10)===today&&isWaiting(p)).length;
  // 3) По городам: СОБРАНО за месяц (по дате забора)
  const pkCollMonth=pkMonth.filter(p=>isCollectedStatus(p.status_id));
  const cityAstana=pkCollMonth.filter(p=>isAstana(p.city_id)).length;
  const cityAlmaty=pkCollMonth.filter(p=>isAlmaty(p.city_id)).length;
  // 4) Курьерская vs Почтовая за месяц (по дате создания заказа — тот же принцип, что и в п.1)
  const ordMonth=orders.filter(o=>inMonth(gday(o)));
  const delCourier=ordMonth.filter(o=>isCourierDelivery(o.delivery_id)).length;
  const delMail=ordMonth.filter(o=>o.delivery_id&&!isCourierDelivery(o.delivery_id)).length;
  // Доля части от итога за выбранный период. Один знак после запятой: у заборов
  // города часто почти поровну, и целое «51 / 49» эту разницу съедает.
  const shareOf=(part,total)=>{
    if(!total)return '0%';
    const p=Math.round(part/total*1000)/10;
    return (Number.isInteger(p)?String(p):p.toFixed(1).replace('.',','))+'%';
  };
  const splitCell=(n,total)=>`${n}<small class="dash-pct">${shareOf(n,total)}</small>`;
  // 5) Финансы — сегодня и за месяц по дате создания (тот же набор заказов, что и
  // счётчик выше). Сумма как выручка калькуляции: «Оплачено отправителем» — тариф
  // партнёра из order_sum_orig, а не ноль из order_sum.
  const sumOf=arr=>arr.reduce((s,o)=>s+statOrderRevenue(o),0);
  const revToday=sumOf(orders.filter(o=>gday(o)===today));
  const revMonth=sumOf(ordMonth);
  // Полная сумма в тенге, как карточка «Выручка» в калькуляции. Раньше миллионы
  // сжимались до «46.7 млн», и с точной цифрой сводки их было не сверить.
  const fmtMoney=n=>Math.round(n).toLocaleString('ru-RU');
  // SVG-донат курьерская/почтовая
  const R=34,C=2*Math.PI*R;const courLen=ordersMonth?C*delCourier/ordersMonth:0;
  const donut=`<svg viewBox="0 0 90 90" width="78" height="78"><circle cx="45" cy="45" r="${R}" fill="none" stroke="#3d6478" stroke-width="14"/>
    <circle cx="45" cy="45" r="${R}" fill="none" stroke="#c97a3d" stroke-width="14" stroke-dasharray="${courLen} ${C}" transform="rotate(-90 45 45)" stroke-linecap="butt"/>
    <text x="45" y="49" text-anchor="middle" font-size="13" font-weight="800" font-family="'Fraunces',serif" fill="var(--ink)">${shareOf(delCourier,ordersMonth)}</text></svg>`;
  // ТРЕНДЫ: сравнение с прошлым месяцем
  const prevM=(()=>{let y=dashPeriod.year,m=dashPeriod.month-1;if(m<0){m=11;y--;}return `${y}-${String(m+1).padStart(2,'0')}`;})();
  const inPrev=d=>(d||'').slice(0,7)===prevM;
  // Прошлый месяц в память больше не грузится — два его числа приходят счётчиками с сервера
  // (histDashPrev, js/29-istoriya.js). null — месяц и так в памяти, считаем сами.
  const prevSrv=histDashPrev(prevM,bar);
  const ordersPrev=prevSrv?prevSrv.orders:orders.filter(o=>inPrev(o.pickup_date)).length;
  const pkPrev=prevSrv?prevSrv.pickups:pickups.filter(p=>inPrev(p.pickup_date)&&isCollectedStatus(p.status_id)).length;
  const trendPct=(cur,prev)=>prev>0?Math.round((cur-prev)/prev*100):null;
  const trOrders=trendPct(ordersMonth,ordersPrev);
  const trPickups=trendPct(pkCollectedMonth,pkPrev);
  const trendHtml=v=>{
    if(v===null||v===0)return '';
    const up=v>0;
    return `<div class="dc-trend ${up?'tr-up':'tr-down'}">${up?'↑':'↓'} ${Math.abs(v)}% <span>к прошлому месяцу</span></div>`;
  };
  // ── ВТОРОЙ РЯД КАРТОЧЕК ──
  // заказы по городам за месяц (по городу забора)
  const ordAstana=ordMonth.filter(o=>isAstana(o.pickup_city_id)).length;
  const ordAlmaty=ordMonth.filter(o=>isAlmaty(o.pickup_city_id)).length;

  // ── ЗАБОРЩИКИ ПО ДНЯМ ──
  // Сколько посылок забрал каждый курьер-заборщик в каждый день месяца.
  // «Посылок» — это заказы, реально созданные по его собранным заявкам (orders.pickup_id),
  // а НЕ число, которое партнёр указал в заявке: заявленное регулярно расходится с фактом.
  // Считаем только собранные заявки — назначенная, но не собранная ничего не забрала.
  const ordersByPickup={};
  orders.forEach(o=>{if(o.pickup_id)ordersByPickup[o.pickup_id]=(ordersByPickup[o.pickup_id]||0)+1;});
  const pickerRows=allDates.map(dt=>{
    const day=pickups.filter(p=>(p.pickup_date||'').slice(0,10)===dt&&isCollectedStatus(p.status_id));
    const per={};
    day.forEach(p=>{
      const nm=p.courier_id?courierName(p.courier_id):'— не назначен —';
      if(!per[nm])per[nm]={parcels:0,pickups:0};
      per[nm].parcels+=ordersByPickup[p.id]||0;
      per[nm].pickups++;
    });
    return {dt,per};
  });
  const pickerTotals={};
  pickerRows.forEach(r=>Object.entries(r.per).forEach(([nm,v])=>{
    if(!pickerTotals[nm])pickerTotals[nm]={parcels:0,pickups:0};
    pickerTotals[nm].parcels+=v.parcels;pickerTotals[nm].pickups+=v.pickups;
  }));
  // столбцы — только те, кто работал в этом месяце, самые загруженные слева
  const pickerNames=Object.keys(pickerTotals).sort((a,b)=>pickerTotals[b].parcels-pickerTotals[a].parcels);
  const colSum=k=>statRows.reduce((s,r)=>s+(r[k]||0),0);
  const totOrd=colSum('ordTotal'), totOrdAlm=colSum('ordAlmaty'), totOrdAst=colSum('ordAstana');
  const totPk=colSum('pkCollected'), totPkAll=colSum('pkTotal'), totPkAlm=colSum('pkAlmaty'), totPkAst=colSum('pkAstana');
  const totCour=colSum('courierDel'), totMail=colSum('mailDel');

  $('main').innerHTML=`
    ${moduleHead({title:bar?'Статистика · Барахолка':'Добро пожаловать',
      sub:bar?'Отдельная ветка: заказы из реестров Казпочты':esc(dateStr),
      actions:`<div class="dash-period-filter">
        ${isStaff()?'<button class="btn ai-btn sm" id="dashAI">🤖 Помощник</button>':''}
        <select id="dashMonth">${months.map((m,i)=>`<option value="${i}" ${dashPeriod.month===i?'selected':''}>${m.charAt(0).toUpperCase()+m.slice(1)}</option>`).join('')}</select>
        <select id="dashYear">${(()=>{const ny=new Date().getFullYear();let o='';for(let y=2025;y<=ny+1;y++)o+=`<option value="${y}" ${dashPeriod.year===y?'selected':''}>${y}</option>`;return o;})()}</select>
        <button class="btn ghost sm" id="dashThisMonth">Текущий</button>
      </div>`,
      // Главное число — выручка за выбранный месяц: за ней в раздел и заходят. Остальные
      // цифры ниже, в карточках, повторять их в плашке незачем.
      hero:{k:`Выручка · ${esc(periodLabel)}`,v:fmtMoney(revMonth),unit:'₸'},
      stats:[{v:ordersMonth,k:'заказов за месяц'},
        {v:pkCollectedMonth,k:'заявок собрано'},
        {v:todayCount,k:'сегодня'}]})}
    ${canMod('baraholka')?`<div class="subtabs" style="margin-bottom:14px">
      <button data-dashsub="main" class="${bar?'':'active'}">Обычные заказы</button>
      <button data-dashsub="bar" class="${bar?'active':''}">Jyldam Almaty Baraholka</button>
    </div>`:''}
    <div class="dash-cards">
      <div class="dash-card c-new"><div class="dc-ic">📦</div><div><div class="dc-v">${ordersMonth}</div><div class="dc-k">Общее кол-во заказов</div>${trendHtml(trOrders)}<div class="dc-period">${esc(periodLabel)}</div></div></div>
      <div class="dash-card c-pickup"><div class="dc-ic">📥</div><div><div class="dc-v">${pkCollectedMonth}</div><div class="dc-k">Заявки на забор</div>${trendHtml(trPickups)}<div class="dc-extra">собрано за месяц · сегодня ожидается ${pkTodayWaiting}</div><div class="dc-period">${esc(periodLabel)}</div></div></div>
      ${bar?'':`<div class="dash-card c-cities"><div class="dc-cities"><div class="dc-cities-h">Собрано заявок по городам</div><div class="dcity"><span class="dcity-n">Астана</span><span class="dcity-dots">${'●'.repeat(Math.min(12,Math.ceil(cityAstana/5)))||'○'}</span><span class="dcity-v">${cityAstana}<span class="dcity-pct" title="Доля от собранных заявок за период">${shareOf(cityAstana,pkCollectedMonth)}</span></span></div><div class="dcity"><span class="dcity-n">Алматы</span><span class="dcity-dots">${'●'.repeat(Math.min(12,Math.ceil(cityAlmaty/5)))||'○'}</span><span class="dcity-v">${cityAlmaty}<span class="dcity-pct" title="Доля от собранных заявок за период">${shareOf(cityAlmaty,pkCollectedMonth)}</span></span></div><div class="dc-period">${esc(periodLabel)}</div></div></div>`}
    </div>
    ${bar?'':`<div class="dash-cards dash-cards-2">
      <div class="dash-card c-donut"><div class="dc-donut-wrap">${donut}<div class="dc-donut-leg"><div><span class="lg-dot" style="background:#c97a3d"></span>Курьерская <b>${delCourier}</b><span class="dcity-pct" title="Доля от заказов за период">${shareOf(delCourier,ordersMonth)}</span></div><div><span class="lg-dot" style="background:#3d6478"></span>Почтовая <b>${delMail}</b><span class="dcity-pct" title="Доля от заказов за период">${shareOf(delMail,ordersMonth)}</span></div><div class="dc-period">${esc(periodLabel)}</div></div></div></div>
      <div class="dash-card c-fin"><div class="dc-ic">₸</div><div><div class="dc-fin-row"><span>Сегодня</span><b>${fmtMoney(revToday)}</b></div><div class="dc-fin-row"><span>За месяц</span><b>${fmtMoney(revMonth)}</b></div><div class="dc-period">${esc(periodLabel)}</div></div></div>
      <div class="dash-card c-cities"><div class="dc-cities"><div class="dc-cities-h">Заказы по городам</div><div class="dcity"><span class="dcity-n">Астана</span><span class="dcity-dots">${'●'.repeat(Math.min(12,Math.ceil(ordAstana/30)))||'○'}</span><span class="dcity-v">${ordAstana}<span class="dcity-pct" title="Доля от заказов за период">${shareOf(ordAstana,ordersMonth)}</span></span></div><div class="dcity"><span class="dcity-n">Алматы</span><span class="dcity-dots">${'●'.repeat(Math.min(12,Math.ceil(ordAlmaty/30)))||'○'}</span><span class="dcity-v">${ordAlmaty}<span class="dcity-pct" title="Доля от заказов за период">${shareOf(ordAlmaty,ordersMonth)}</span></span></div><div class="dc-period">${esc(periodLabel)}</div></div></div>
    </div>`}
    <div class="panel dash-fold${dashOpen.days?' open':''}">
      <button type="button" class="panel-head dash-fold-head" data-fold="days">
        <h2>Статистика по дням</h2><span class="count">${statRows.length}</span>
        <i class="dash-fold-ar">▾</i></button>
      <div class="dash-fold-body">
      <div class="table-scroll dash-stat-scroll"><table class="dash-stat"><thead>
        <tr>
          <th rowspan="2">Дата</th>
          <th colspan="${bar?2:3}" class="grp grp-ord">Кол-во заказов</th>
          <th colspan="${bar?1:3}" class="grp grp-pk">Заборы (собрано / всего)</th>
          <th colspan="${bar?1:2}" class="grp grp-del">Доставка</th>
        </tr>
        <tr>
          <th>Всего</th><th class="c-alm">Алматы</th>${bar?'':'<th class="c-ast">Астана</th>'}
          ${bar?'<th>Всего</th>':'<th>Всего</th><th class="c-alm">Алматы</th><th class="c-ast">Астана</th>'}
          ${bar?'':'<th>Курьерская</th>'}<th>Почтовая</th>
        </tr></thead>
        <tbody>${statRows.length?statRows.map(r=>`<tr>
          <td class="d-date"><b>${esc(fmtDate(r.dt))}</b></td>
          <td class="num"><b>${r.ordTotal}</b></td><td class="num c-alm">${r.ordAlmaty||'—'}</td>${bar?'':`<td class="num c-ast">${r.ordAstana||'—'}</td>`}
          ${bar?`<td class="num"><b>${r.pkCollected}</b><small style="color:var(--muted)"> / ${r.pkTotal}</small></td>`:`<td class="num"><b>${r.pkCollected}</b><small style="color:var(--muted)"> / ${r.pkTotal}</small></td><td class="num c-alm">${r.pkAlmaty||'—'}</td><td class="num c-ast">${r.pkAstana||'—'}</td>`}
          ${bar?'':`<td class="num">${r.courierDel||'—'}</td>`}<td class="num">${r.mailDel||'—'}</td>
        </tr>`).join(''):`<tr><td colspan="${bar?5:9}" style="text-align:center;color:var(--muted);padding:30px">Пока нет данных</td></tr>`}</tbody>
        ${statRows.length?`<tfoot><tr class="dash-total">
          <td>Итого</td>
          <td class="num"><b>${totOrd}</b></td>
          <td class="num c-alm">${splitCell(totOrdAlm,totOrd)}</td>
          ${bar?`<td class="num"><b>${totPk}</b><small style="color:var(--muted)"> / ${totPkAll}</small></td>`:''}
          ${bar?'':`<td class="num c-ast">${splitCell(totOrdAst,totOrd)}</td>
          <td class="num"><b>${totPk}</b><small style="color:var(--muted)"> / ${totPkAll}</small></td>
          <td class="num c-alm">${splitCell(totPkAlm,totPk)}</td>
          <td class="num c-ast">${splitCell(totPkAst,totPk)}</td>
          <td class="num">${splitCell(totCour,totOrd)}</td>`}
          <td class="num">${splitCell(totMail,totOrd)}</td>
        </tr></tfoot>`:''}
      </table></div>
      </div>
    </div>
    ${`<div class="panel dash-fold${dashOpen.pickers?' open':''}">
      <button type="button" class="panel-head dash-fold-head" data-fold="pickers">
        <h2>Заборщики по дням</h2><span class="count">${pickerNames.length}</span>
        <i class="dash-fold-ar">▾</i></button>
      <div class="dash-fold-body">
      <div class="table-scroll dash-stat-scroll"><table class="dash-stat dash-pickers"><thead>
        <tr>
          <th rowspan="2">Дата</th>
          <th colspan="${pickerNames.length||1}" class="grp grp-pk">Посылок забрано <small>(заявок)</small></th>
          <th rowspan="2">Всего</th>
        </tr>
        <tr>${pickerNames.length?pickerNames.map(nm=>`<th>${esc(nm)}</th>`).join(''):'<th>—</th>'}</tr>
        </thead>
        <tbody>${pickerNames.length?`<tr class="dash-total">
          <td>Итого</td>
          ${pickerNames.map(nm=>`<td class="num"><b>${pickerTotals[nm].parcels}</b><small style="color:var(--muted)"> (${pickerTotals[nm].pickups})</small></td>`).join('')}
          <td class="num"><b>${pickerNames.reduce((s2,nm)=>s2+pickerTotals[nm].parcels,0)}</b></td>
        </tr>`:''}${pickerNames.length?pickerRows.map(r=>{
          const dayTotal=Object.values(r.per).reduce((s2,v)=>s2+v.parcels,0);
          if(!dayTotal&&!Object.keys(r.per).length)return '';
          return `<tr>
          <td class="d-date"><b>${esc(fmtDate(r.dt))}</b></td>
          ${pickerNames.map(nm=>{const v=r.per[nm];
            return `<td class="num">${v?`<b>${v.parcels}</b><small style="color:var(--muted)"> (${v.pickups})</small>`:'—'}</td>`;}).join('')}
          <td class="num"><b>${dayTotal}</b></td>
        </tr>`;}).join(''):`<tr><td colspan="3" style="text-align:center;color:var(--muted);padding:30px">За этот месяц заборов нет</td></tr>`}</tbody>
      </table></div>
      </div>
    </div>`}`;
  // Сворачивание больших таблиц. Открытое состояние держим в памяти вкладки, а не в
  // localStorage: при заходе в раздел обе таблицы должны быть закрыты — они длинные, и
  // из-за них не видно карточек наверху, ради которых сюда и заходят.
  $('main').querySelectorAll('[data-fold]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.fold;
    dashOpen[k]=!dashOpen[k];
    b.closest('.dash-fold').classList.toggle('open',dashOpen[k]);
  });
  // переключатель «Обычные заказы / Барахолка»
  $('main').querySelectorAll('[data-dashsub]').forEach(b2=>b2.onclick=()=>{
    dashSub=b2.dataset.dashsub;renderDashboard();});
  // обработчики фильтра периода
  if($('dashMonth'))$('dashMonth').onchange=e=>{dashPeriod.month=parseInt(e.target.value,10);renderDashboard();};
  if($('dashYear'))$('dashYear').onchange=e=>{dashPeriod.year=parseInt(e.target.value,10);renderDashboard();};
  if($('dashThisMonth'))$('dashThisMonth').onclick=()=>{dashPeriod={year:new Date().getFullYear(),month:new Date().getMonth()};renderDashboard();};
  if($('dashAI'))$('dashAI').onclick=()=>aiAssistantModal();
}