
/* ================= ИНТЕГРАЦИЯ С KET ================= */
// низкоуровневый вызов прокси ket-proxy
async function callKet(payload){
  const {data:sess}=await sb.auth.getSession();
  const token=sess&&sess.session?sess.session.access_token:'';
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/ket-proxy`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_ANON},
      body:JSON.stringify(payload),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok){return {error:out.error||('Ошибка '+res.status)};}
    return out;
  }catch(e){return {error:String(e&&e.message||e)};}
}
// вызов ИИ через безопасный прокси ai-proxy
async function callAI(payload){
  const {data:sess}=await sb.auth.getSession();
  const token=sess&&sess.session?sess.session.access_token:'';
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/ai-proxy`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_ANON},
      body:JSON.stringify(payload),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok){return {error:out.error||('Ошибка '+res.status)};}
    return out;
  }catch(e){return {error:String(e&&e.message||e)};}
}
// МЕНЕДЖЕР KET ДЛЯ ЗАКАЗОВ БАРАХОЛКИ — ПРИВЯЗКА ИДЁТ ПО КЛЮЧУ, А НЕ ПОЛЕМ В ЗАКАЗЕ.
//
// Владелец дал id менеджера 19987924 (02.10.2026): заказы из модуля «Барахолка» должны
// уходить на него, а не в общий поток. Сначала пробовали передать id полем — в
// документации KET (ketkz.com/api/doc.txt) поля «менеджер» нет вовсе, кандидатов было
// два: client_id («значение обсуждается отдельно с менеджером») и web («id веба»).
//
// ПРОВЕРЕНО ЖИВЫМ ЗАКАЗОМ: с client_id=19987924 заказ ушёл под 75747498 — туда же, куда
// уходил всегда. 75747498 — тот самый номер, который KET называл «своей приёмкой» ещё
// 21.09.2026, когда давал имя поля actual_weight, то есть это аккаунт НАШЕГО ключа.
// Вывод: KET смотрит на ключ запроса, а не на поля заказа.
//
// Поэтому поле НЕ ОТПРАВЛЯЕТСЯ (оно ничего не делало бы, а метода обновления у KET нет),
// а менеджер выбирается ТРЕТЬИМ АККАУНТОМ в ket-proxy — см. ketAccountForOrder.
// Id оставлен здесь справкой: в запрос он не уходит.
const KET_BAR_MANAGER_ID='19987924';
const KET_BAR_MANAGER_FIELD='';   // 'client_id' проверен и не работает; 'web' не проверялся
// собрать данные заказа в формат KET
function orderToKet(o){
  const courier=isCourierDelivery(o.delivery_id);
  // город НАЗНАЧЕНИЯ: для курьерской — курьерский справочник, для почтовой — обычный
  const cityNm=courier?courierCityName(o.courier_city_id):(o.city_id?cityName(o.city_id):'');
  // «отправная точка» для KET — КОД по ГОРОДУ ЗАБОРА (откуда забрали): Астана→ASTANA-KURER, Алматы→ALMATA
  const pickupCityNm=o.pickup_city_id?cityName(o.pickup_city_id):'';
  const originCode=ketOriginCode(pickupCityNm);
  // СУММА: ровно то, что стоит в заказе — order_sum, иначе cost (дубль), то есть
  // orderSum() (раздел 8). Идёт и в price, и в total_price.
  //
  // НОЛЬ ОТПРАВЛЯЕТСЯ НУЛЁМ (решение владельца 22.10.2026). 19.10 здесь стояла
  // подстановка условной выручки `order_sum_orig` при нулевой сумме — чтобы KET принял
  // заказ, он на нулевую цену отвечает `{"id":0,"success":"TRUE"}` и заказа НЕ создаёт.
  // Отменено: заказ с тарифом 0 уходил в KET с ценой, а у KET `price` — это наложенный
  // платёж, то есть курьер взял бы эти деньги с получателя. Партнёр с тарифом 0 платит
  // по счёту сам, и собирать с клиента нечего.
  //
  // ПРАВИЛО ШИРЕ ЭТОГО ПОЛЯ: в интеграцию уходит то, что записано в заказе. Калькуляция
  // считает деньги на нашей стороне (`order_sum_orig`, условная выручка, снимки ставок)
  // и на отправку влиять не должна — иначе в чужую систему уезжают числа, которых в
  // заказе никто не видел, а метода обновления у KET нет.
  //
  // Следствие: нулевой заказ KET по-прежнему не создаёт (`id 0`). Это его сторона, и
  // решается вопросом к KET, а не подстановкой суммы у нас.
  const sumStr=String(orderSum(o)||0);
  const data={
    // ТЕЛЕФОН ПРИВОДИМ, А НЕ ПРИПИСЫВАЕМ СЕМЁРКУ. В базе он лежит по-разному: из
    // карточки — 10 цифр (`phoneStored` в этом же файле), а из чужих реестров приходил
    // уже с семёркой (`impPhone` в js/17 приводит 8XXXXXXXXXX и XXXXXXXXXX к 7XXXXXXXXXX).
    // Простое `'7'+phone` на второй разновидности давало 12 цифр, то есть заведомо
    // неверный номер — и автоотправка Барахолки встала на этом целиком: 60 заказов из 60
    // с причиной «телефон не 11 цифр». У KET метода обновления нет, так что уехавший
    // неверный номер исправить нечем — приводим в ОДНОМ месте и всегда.
    phone:'7'+phoneStored(String(o.phone||'')),   // 7XXXXXXXXXX (* обязательное)
    country:'kz',                            // код страны (* обязательное)
    offer:'tovar',                           // тех. название товара (* обязательное)
    order_id:o.code||o.id,                   // наш ID для синхронизации
    name:o.client||'',                       // ФИО клиента
    addr:o.address||'',                      // адрес
    price:sumStr,                            // стоимость
    total_price:sumStr,                      // итоговая стоимость (KET требует оба)
    saller_butique:o.sender||'',             // продавец/бутик
  };
  if(o.index)data.index=o.index;             // индекс (для почты)
  // ТРЕК-НОМЕР (штрихкод). Отправляем ДВА поля сразу — kz_code и barcode. Не убирайте
  // ни одно из них без проверки на живом заказе: у KET нет метода обновления, и цена
  // ошибки — заказ, уехавший к ним без трека навсегда.
  //
  // Что показал опыт (20–21.09.2026), в порядке проверок:
  //   только kz_code        → колонка Barcode у KET пустая
  //   kz_code + barcode     → колонка Barcode заполнена
  //   только barcode        → колонка Barcode снова пустая (проверено дважды)
  // То есть работает именно пара. Почему — неизвестно; в документации KET среди полей
  // ОТПРАВКИ нет ни того, ни другого (kz_code описан только как поле ОТВЕТА get_orders).
  //
  // Здесь я уже ошибся один раз: после удачного теста с двумя полями убрал kz_code,
  // решив, что сработал barcode. Тест этого не показывал — уходили оба поля, и какое
  // сработало, из него не следовало. Трек перестал доходить, и заметили это не сразу.
  //
  // Отправляем при любом типе доставки, если трек заполнен.
  const trackVal=(o.track==null?'':String(o.track)).trim();
  if(trackVal){
    data.kz_code=trackVal;
    data.barcode=trackVal;
  }
  // ВЕС заказа — поле actual_weight, имя дал KET (21.09.2026, по их приёмке 75747498).
  // Отправляем килограммы, ровно то число, что стоит в карточке заказа.
  //
  // Отправляем ТОЛЬКО если вес заполнен. Придумывать его нельзя: у KET нет метода
  // обновления, и выдуманный вес останется у них навсегда. Заодно это закрывает просьбу
  // «по Астане можно не делать» — там заказы не взвешивают, поле у них пустое, и ничего
  // не уйдёт само собой. Если понадобится слать вес и по Астане — достаточно начать его
  // проставлять в заказах, в коде менять нечего.
  const weightVal=(o.weight==null||o.weight==='')?null:parseFloat(o.weight);
  // три знака — тем же видом, что в карточке: число то же самое, но в «Что ушло» и в KET
  // не будет расхождения с тем, что человек видит у себя на экране
  if(weightVal!=null&&!isNaN(weightVal)&&weightVal>0)data.actual_weight=weightVal.toFixed(3);
  if(o.deliver_date)data.date_delivery=o.deliver_date; // дата доставки (YYYY-MM-DD), имя поля по требованию KET
  // дата принятия/подтверждения заказа = дата создания заказа в нашей системе (YYYY-MM-DD)
  // для курьерки это «принятие», для обзвона — «подтверждение»; в KET это одно поле fill_date
  const fillDate=(o.created_at||'').slice(0,10);
  if(fillDate)data.fill_date=fillDate;
  if(courier){
    // КУРЬЕРСКАЯ доставка: KET ждёт kz_delivery = числовой код города назначения
    const code=ketDeliveryCode(cityNm);
    if(code!=null)data.kz_delivery=String(code);
    // дублируем название города (не мешает, помогает KET сопоставить)
    if(cityNm&&cityNm!=='—')data.city=cityNm;
  }else{
    // ПОЧТОВАЯ доставка: ВСЕГДА kz_delivery=32, название города НЕ отправляем.
    // До 01.12.2026 здесь стояло «есть город — шлём city, нет города — шлём 32». Город
    // почтового заказа (orders.city_id) карточка не заполняет с 28.09, поэтому все почтовые
    // уходили с кодом 32. Но заказ 4416547 завела интеграция, проставившая city_id (Актобе):
    // он ушёл с city и БЕЗ кода 32, и KET принял его как курьерскую доставку в Актобе.
    // За 45 дней это один заказ из 27 771 почтовых. Тип доставки определяет наше поле
    // «Тип доставки», а не то, заполнен ли город; почту ведёт индекс.
    data.kz_delivery='32';
  }
  // «отправная точка» — КОД города отправления (KET-параметр city_from)
  if(originCode)data.city_from=originCode;
  // Барахолка — отдельная ветка бизнеса (раздел 5f), и у KET для неё свой менеджер.
  // На обычные заказы заборов поле не ставим вовсе: у них прежний поток, и менять его
  // нам никто не просил.
  if(isBaraholkaOrder(o)&&KET_BAR_MANAGER_ID&&KET_BAR_MANAGER_FIELD)
    data[KET_BAR_MANAGER_FIELD]=KET_BAR_MANAGER_ID;
  return data;
}
// сопоставление города заказа с кодом отправной точки KET
function ketOriginCode(cityName){
  const nm=(cityName||'').toLowerCase();
  if(/алмат/.test(nm))return 'ALMATA';
  if(/астан|нур-?султан|нур\s*султан/.test(nm))return 'ASTANA-KURER';
  return '';
}
// КОД типа доставки KET по городу НАЗНАЧЕНИЯ (поле kz_delivery) для курьерской доставки.
// Коды заданы по официальному списку. Порядок важен: более специфичные — раньше.
const KET_DELIVERY_CODES=[
  [/аксай|aksai|aksay/i,1],
  [/актобе|aktobe/i,3],           // актобе раньше актау (оба на «акт»)
  [/актау|aktau/i,2],
  [/алмат|almat/i,4],
  [/астан|нур-?султан|astana/i,5],
  [/атырау|atyrau/i,6],
  [/балхаш|balkhash|balhash/i,91],
  [/жанаозен|zhanaozen|janaozen/i,29],
  [/жезказган|жезкаган|zhezkazgan|jezkazgan|zhezkagan/i,31],
  [/конаев|konaev|konaey|қонаев|капшагай|kapshagai|kapshagay/i,56],
  [/караганд|karagand/i,10],
  [/каскелен|kaskelen/i,88],
  [/кокшетау|kokshetau/i,11],
  [/кызылорд|kyzylord|kzylord/i,14],
  [/костанай|kostanai|kostanay/i,12],
  [/кульсары|kulsary|kulsary/i,13],
  [/павлодар|pavlodar/i,15],
  [/петропавл|petropavl/i,16],
  [/сатпаев|сатбаев|сәтбаев|сәтпаев|satpaev|satbaev/i,20],
  [/семей|semei|semey/i,21],
  [/талдыкорган|taldykorgan/i,23],
  [/тараз|taraz/i,24],
  [/темиртау|temirtau/i,25],
  [/туркестан|turkestan/i,26],
  [/уральск|uralsk/i,27],
  [/усть-?каменогорск|ust-?kamenogorsk/i,28],
  [/шымкент|шимкент|shimkent|chimkent|shymkent/i,22],
  [/экибастуз|ekibastuz/i,9],
  [/сарыагаш|saryagash/i,19],
  [/жетысай|zhetysai|jetysai/i,30],
  [/кентау|kentau/i,93],
];
function ketDeliveryCode(cityName){
  const nm=(cityName||'').trim();
  if(!nm)return null;
  for(const [re,code] of KET_DELIVERY_CODES){if(re.test(nm))return code;}
  return null; // город не в списке курьерских — код не найден
}
// Аккаунт KET, то есть КАКИМ КЛЮЧОМ уйдёт запрос. ket-proxy по этому имени достаёт
// свой секрет, поэтому именно здесь решается, под каким менеджером заказ появится у KET
// (полем в заказе это не управляется — проверено живым заказом, см. шапку файла).
//
// Барахолка идёт ПЕРВОЙ проверкой, до города: это отдельная ветка бизнеса со своим
// менеджером (19987924, раздел 5f), и город забора к выбору аккаунта там отношения не
// имеет. Поставь проверку города раньше — алматинская Барахолка утекла бы в общий поток.
function ketAccountForOrder(o){
  if(isBaraholkaOrder(o))return 'baraholka';
  const nm=(o&&o.pickup_city_id?cityName(o.pickup_city_id):'').toLowerCase();
  if(/алмат/.test(nm))return 'almaty';
  return 'astana'; // основной (старый) аккаунт по умолчанию
}
// Почтовые заказы без трек-номера: у KET нет метода обновления, поэтому трек можно
// передать только сейчас. Возвращает текст предупреждения или пустую строку.
function ketSendWarnNoTrack(list){
  const bad=list.filter(o=>!(o.track&&String(o.track).trim()));
  if(!bad.length)return '';
  const names=bad.slice(0,5).map(o=>o.code||o.id).join(', ');
  return `\n\nВНИМАНИЕ: заказов без трек-номера — ${bad.length} (${names}${bad.length>5?'…':''}).`
    +`\nВ KET трек передаётся только при отправке, дослать его потом нечем.`
    +`\nЗаказы уйдут в любом случае — но трек лучше получать до отправки.`;
}
// СВЕРКА «УЖЕ ОТПРАВЛЕН» С БАЗОЙ, а не по памяти вкладки.
// Отметку ket_id ставит тот, кто отправлял, и Realtime её донесёт не всегда (вкладка в
// фоне, сеть мигнула) — те же грабли, что с реестром Барахолки и с очередью «Заполнения».
// Здесь это дороже обычного: у KET НЕТ МЕТОДА ОБНОВЛЕНИЯ, и отправка «на всякий случай»
// создаёт у них второй заказ, который нечем убрать. Поэтому перед массовой отправкой
// спрашиваем базу: ошиблись в сторону «не отправлен» — заплатим дублем.
// Возвращает true, если сверка прошла; false — работаем по памяти вкладки.
async function ketRefreshSentFlags(list){
  const ids=list.map(o=>o.id).filter(Boolean);
  if(!ids.length)return true;
  try{
    for(let i=0;i<ids.length;i+=200){
      const chunk=ids.slice(i,i+200);
      const {data,error}=await sb.from('orders').select('id,ket_id').in('id',chunk);
      if(error)throw error;
      const by=new Map((data||[]).map(r=>[r.id,r.ket_id]));
      list.forEach(o=>{if(by.has(o.id))o.ket_id=by.get(o.id);});
    }
    return true;
  }catch(e){
    // Колонки ket_id может не быть вовсе (db/35) — тогда отправка работает как раньше,
    // просто «уже отправлен» никто не знает. Молчать об этом нельзя: решение о повторе
    // человек принимает по этому самому числу.
    console.warn('KET: не удалось сверить ket_id с базой',e);
    return false;
  }
}

// Окно ПЕРЕД массовой отправкой. Простого confirm тут не хватает: решений три, а у него
// только «да/нет». И главное — одно из них (повторная отправка) создаёт у KET ВТОРОЙ
// заказ с тем же содержимым, потому что метода обновления у них нет (раздел 6b).
// Отдаёт список к отправке или null, если человек отказался.
function ketSendPlanModal(list,source,synced){
  const fresh=list.filter(o=>!o.ket_id);
  const already=list.length-fresh.length;
  const warn=ketSendWarnNoTrack(list);
  return new Promise(resolve=>{
    const ov=showInfo('Отправка в KET',`
      <p style="margin:0 0 12px">Отмечено заказов: <b>${list.length}</b>
        <span style="color:var(--muted)">(${esc(source)})</span></p>
      <div class="panel" style="margin-bottom:12px"><div style="padding:14px 18px">
        <div style="margin-bottom:4px">Ещё не отправлялись: <b>${fresh.length}</b></div>
        <div>Уже отправлены в KET: <b${already?' style="color:var(--rust)"':''}>${already}</b></div>
        ${already?`<div class="hint" style="margin-top:10px">У KET нет метода обновления заказа.
          Повторная отправка не исправит прежний, а создаст у них <b>второй заказ</b> с тем же
          содержимым — убрать его потом нечем.</div>`:''}
        ${synced?'':`<div class="hint" style="margin-top:10px;color:var(--rust)">Сверить с базой не
          удалось — числа посчитаны по тому, что загружено в эту вкладку, и могут быть неполными.</div>`}
      </div></div>
      ${warn?`<div class="hint" style="color:var(--rust);white-space:pre-line">${esc(warn.trim())}</div>`:''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn primary" id="ketPlanFresh"${fresh.length?'':' disabled'}>Отправить${
          already?' только неотправленные':''} (${fresh.length})</button>
        ${already?`<button class="btn ghost" id="ketPlanAll">Отправить все ${list.length},
          включая ${already} повторно</button>`:''}
      </div>`,{closeLabel:'Отмена',wide:true});
    let done=false;
    const onEsc=e=>{if(e.key==='Escape')finish(null);};
    function finish(arr){
      if(done)return;done=true;
      document.removeEventListener('keydown',onEsc);
      // Крестик, Escape и щелчок мимо окно убирают САМИ (showModal), и тогда снимать нечего.
      if(document.body.contains(ov))closeTopModal();
      resolve(arr);
    }
    document.addEventListener('keydown',onEsc);
    if($('ketPlanFresh'))$('ketPlanFresh').onclick=()=>finish(fresh);
    if($('ketPlanAll'))$('ketPlanAll').onclick=()=>finish(list);
    ov.querySelector('.x').addEventListener('click',()=>finish(null));
    const cl=ov.querySelector('[data-close]');
    if(cl)cl.addEventListener('click',()=>finish(null));
    ov.addEventListener('click',e=>{if(e.target===ov)finish(null);});
  });
}

// Окно ПОСЛЕ отправки: какие заказы не ушли и почему, с группировкой по причине.
// Раньше это был alert со строками «номер: причина» — на полутора тысячах заказов его
// нельзя ни прочитать, ни скопировать, а браузер такой текст ещё и обрезает.
function ketSendResultModal(res){
  const {ok,failed,skipped,accLines}=res;
  const byReason={};
  failed.forEach(f=>{(byReason[f.why]=byReason[f.why]||[]).push(f.o);});
  const plain=failed.map(f=>[f.o.code||'',f.o.client||'',f.o.phone||'',f.o.track||'',f.why]
    .join('\t')).join('\n');
  // Просили один аккаунт, а ушло другим — значит в ket-proxy нужный не выложен, и заказы
  // появились у ЧУЖОГО менеджера. Переделать нечем, поэтому строка стоит первой и красным.
  const wrongAcc=accLines.filter(l=>/^просили|не сказал/.test(l));
  showInfo('Отправка в KET завершена',`
    ${wrongAcc.length?`<div class="panel" style="margin-bottom:12px;border-color:var(--rust)">
      <div style="padding:14px 18px;color:var(--rust)">
        <b>ЗАКАЗЫ УШЛИ НЕ ПОД ТЕМ АККАУНТОМ KET</b>
        <div style="margin-top:6px">${wrongAcc.map(esc).join('<br>')}</div>
        <div class="hint" style="margin-top:8px">Значит в ket-proxy этот аккаунт не выложен.
          Исправить уже отправленные нечем — у KET нет метода обновления. Выложите функцию
          и отправьте заново.</div>
      </div></div>`:''}
    <p style="margin:0 0 12px">Отправлено: <b style="color:var(--green,#2e7d32)">${ok}</b>${
      failed.length?` · не ушло: <b style="color:var(--rust)">${failed.length}</b>`:''}${
      skipped?` · пропущено как уже отправленные: <b>${skipped}</b>`:''}</p>
    ${accLines.length?`<div class="hint" style="margin-bottom:12px">Аккаунты KET: ${
      accLines.map(esc).join(' · ')}</div>`:''}
    ${!failed.length?'<div class="hint">Все заказы ушли.</div>':`
      ${Object.entries(byReason).map(([why,arr])=>`
        <div class="panel" style="margin-bottom:12px">
          <div class="panel-head"><h2 style="font-size:15px">${esc(why)}</h2>
            <span class="count">${arr.length}</span></div>
          <div class="table-scroll"><table class="resp-table"><thead><tr>
            <th>№ заказа</th><th>ФИО</th><th>Телефон</th><th>Трек</th>
          </tr></thead><tbody>
            ${arr.map(o=>`<tr>
              <td data-label="№ заказа">${esc(o.code||'—')}</td>
              <td data-label="ФИО">${esc(o.client||'—')}</td>
              <td data-label="Телефон">${esc(o.phone||'—')}</td>
              <td data-label="Трек">${esc(o.track||'—')}</td>
            </tr>`).join('')}
          </tbody></table></div>
        </div>`).join('')}
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn ghost" id="ketFailCopy">📋 Скопировать список</button>
        <button class="btn ghost" id="ketFailSelect">☑ Отметить только неотправленные (${failed.length})</button>
      </div>
      <div class="hint" style="margin-top:8px">Отметить и нажать «Отправить в KET» снова —
        уйдут только эти, остальные второй раз не поедут.</div>`}`,{wide:true});
  // copyText печатает скопированное в тост целиком — на сотне строк это полэкрана,
  // поэтому здесь свой короткий ответ.
  if($('ketFailCopy'))$('ketFailCopy').onclick=async()=>{
    try{await navigator.clipboard.writeText(plain);toast('Скопировано строк: '+failed.length);}
    catch(e){toast('Не удалось скопировать — выделите таблицу вручную');}
  };
  // Отметить неудачные — чтобы повтор не тянул за собой уже отправленные. Делаем ПО КНОПКЕ,
  // а не молча: иначе человек закроет окно и увидит в гриде чужой набор галочек.
  if($('ketFailSelect'))$('ketFailSelect').onclick=()=>{
    ketSelected.clear();ketSelectAll=false;
    failed.forEach(f=>ketSelected.add(f.o.id));
    closeTopModal();renderOrders();
    toast('Отмечено заказов: '+failed.length);
  };
}
// отправить один заказ в KET
async function sendOrderToKet(o){
  // Считаем ЦИФРЫ, а не длину строки: «+7 (701) 234-56-7» длиннее десяти знаков, но это
  // неполный номер, а «7016702487» короче форматированного и при этом полный.
  const phProblem=ketPhoneProblem(o.phone);
  if(phProblem){toast('Не отправлено: '+phProblem);return false;}
  // заказ из чата без приёмки склада: посылку партнёр мог и не отдать (db/88)
  if(orderChatNotAccepted(o)){
    const txt='Заказ заведён партнёром в чате, а склад посылку ещё не принял. В KET он уйдёт после приёмки в «Сортировке»: убрать заказ из KET потом нечем.';
    if(typeof showInfo==='function')showInfo('Не отправлено в KET',`<div class="hint" style="line-height:1.6">${txt}</div>`);else toast('Не отправлено: '+CHAT_NOT_ACCEPTED_WHY);
    return false;
  }
  toast('Отправка в KET…');
  const payload=orderToKet(o);
  // Что именно ушло в KET и что он ответил — сохраняем и показываем по кнопке в карточке
  // заказа. Разбирать «трек не дошёл» без этих двух вещей невозможно, а лазить в консоль
  // браузера на телефоне нереально. Метода обновления у KET нет — второй попытки на том
  // же заказе не будет, поэтому запись о каждой отправке дороже обычного.
  // Аккаунт = ключ запроса = менеджер, под которым заказ появится у KET. Пишем его и в
  // консоль, и в сообщение об успехе: «ушёл не к тому менеджеру» иначе видно только у KET
  // в их панели, а метода обновления у них нет — узнать надо сразу. Та же причина, по
  // которой у Казпочты в сообщении печатается контур.
  const acc=ketAccountForOrder(o);
  console.log('KET → отправляем',payload,'аккаунт:',acc);
  const r=await callKet({action:'send',account:acc,order:payload});
  console.log('KET ← ответ',r);
  rememberKetExchange(o,payload,r,acc);
  if(r.error){toast('Ошибка KET: '+r.error);return false;}
  const result=(r.ket&&r.ket.result)||{};
  // «УСПЕХ» БЕЗ НОМЕРА ЗАКАЗА — ЭТО НЕ УСПЕХ (19.10.2026). KET на нулевую цену
  // отвечает `{"id":0,"success":"TRUE","message":"200 ОК"}`: запрос принят, а заказа у
  // них не появилось. Раньше CRM смотрела только на success и рапортовала «Заказ
  // отправлен в KET (ID ?)» — то есть прямо врала, и «не приходит в KET» выяснялось
  // через неделю. Настоящее создание всегда возвращает номер (02.10 — id 9407627).
  if((result.success||'').toUpperCase()==='TRUE'&&!ketOrderId(result)){
    toast('KET принял запрос, но заказа НЕ создал (id 0)'
      +(result.message?' · ответ: '+result.message:'')
      +'. Нажмите «🔍 Что ушло» в карточке — там весь ответ.',9000);
    return false;
  }
  if((result.success||'').toUpperCase()==='TRUE'){
    const ketId=ketOrderId(result);
    const u=await dbUpdate('orders',o.id,{ket_id:ketId,ket_synced_at:new Date().toISOString()});
    if(u)Object.assign(o,u);
    logAction('ket','orders',{entity_id:o.id,entity_label:orderLabel(o),meta:{ket_id:ketId}});
    // Прямо говорим, ушёл ли трек. Иначе «в KET колонка Barcode пустая» невозможно
    // отличить от «мы его и не передавали».
    // Что ПРОСИЛИ (acc) и чем прокси РЕАЛЬНО отправил (r.account/r.uid) — две разные вещи,
    // и расходятся они ровно тогда, когда в ket-proxy ещё не выложен нужный аккаунт.
    // Поэтому пишем обе: «просили baraholka, ушло под 75747498» — это сразу диагноз,
    // а не загадка, которую выясняют у KET в панели.
    toast('Заказ отправлен в KET (ID '+(ketId||'?')+')'+(payload.barcode?' · трек '+payload.barcode+' передан':'')
      +' · '+ketSentAs(acc,r),7000);
    // Отправку не блокируем никогда. Но если это почтовый заказ без трека — говорим об этом
    // вслух: у KET нет метода обновления, дослать трек в этот заказ будет нечем.
    if(ketSendWarnNoTrack([o]))toast('Трек-номера не было — в KET он не ушёл, дослать нечем');
    renderOrders();return true;
  }else{
    toast('KET отклонил: '+(result.message||'неизвестно'));return false;
  }
}
// Чем прокси реально отправил заказ: имя аккаунта и uid из его ответа. Если прокси старый
// (аккаунт в нём ещё не выложен), он молча берёт аккаунт по умолчанию и uid в ответе не
// возвращает вовсе — тогда так и пишем, вместо того чтобы повторять наше пожелание.
// Номер заказа у KET из их ответа. Ноль и пустая строка — это ОТСУТСТВИЕ номера:
// заказ не создан, сколько бы ни стояло в success (см. разбор 19.10.2026).
function ketOrderId(result){
  const id=result&&result.id;
  if(id==null||id===''||id===0||id==='0')return null;
  return id;
}
function ketSentAs(asked,resp){
  const got=resp&&resp.account?String(resp.account):'';
  const uid=resp&&resp.uid?String(resp.uid):'';
  if(!got)return 'аккаунт '+asked+' (прокси не сказал, чем отправил — выложите ket-proxy)';
  if(got!==asked)return 'просили '+asked+', а ушло аккаунтом '+got+(uid?' (uid '+uid+')':'');
  return 'аккаунт '+got+(uid?' · uid '+uid:' (прокси не вернул uid — выложите ket-proxy)');
}
// Последние отправки в KET: что ушло и что ответили. Держим в памяти вкладки (последние 20),
// показываем по кнопке в карточке заказа — см. ketExchangeInfo.
let _ketExchanges=[];
function rememberKetExchange(o,payload,resp,account){
  _ketExchanges.unshift({order_id:o.id,code:o.code||o.id,at:new Date().toISOString(),payload,resp,
    account:account||ketAccountForOrder(o)});
  if(_ketExchanges.length>20)_ketExchanges.length=20;
}
function lastKetExchange(orderId){return _ketExchanges.find(x=>x.order_id===orderId)||null;}
// показать, что именно ушло в KET по этому заказу и что он ответил
function ketExchangeInfo(orderId){
  const ex=lastKetExchange(orderId);
  if(!ex){toast('В этой вкладке заказ ещё не отправляли — отправьте и нажмите снова');return;}
  const track=ex.payload&&ex.payload.barcode?esc(ex.payload.barcode):'';
  showInfo('Отправка в KET · '+esc(ex.code),`
    <div style="font-size:13px;color:var(--muted);margin-bottom:10px">${esc(fmtDate(ex.at))}
      · ${esc(ketSentAs(ex.account||'?',ex.resp))}</div>
    <div style="margin-bottom:10px;font-size:15px">
      ${track?`Трек <strong>${track}</strong> передан в полях <code>kz_code</code> и <code>barcode</code>.`
             :'<span style="color:var(--rust)">Трек не передавался — в заказе он был пустой.</span>'}
    </div>
    <label style="font-size:12px;color:var(--muted)">Отправлено в KET</label>
    <pre style="white-space:pre-wrap;word-break:break-word;background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:10px;font-size:12px;max-height:240px;overflow:auto">${esc(JSON.stringify(ex.payload,null,2))}</pre>
    <label style="font-size:12px;color:var(--muted);margin-top:10px;display:block">Ответ KET</label>
    <pre style="white-space:pre-wrap;word-break:break-word;background:var(--paper);border:1px solid var(--line);border-radius:8px;padding:10px;font-size:12px;max-height:240px;overflow:auto">${esc(JSON.stringify(ex.resp,null,2))}</pre>`,
    {wide:true});
}
// дефолтные права на случай отсутствия роли — выводим из base_type
function defaultPerms(base){
  const full={view:true,create:true,edit:true,delete:true};
  const ro={view:true,create:false,edit:false,delete:false};
  const no={view:false,create:false,edit:false,delete:false};
  if(base==='admin') return {pickups:full,orders:full,directories:full,users:full};
  if(base==='courier') return {pickups:{view:true,create:false,edit:true,delete:false},orders:{view:true,create:false,edit:true,delete:false},directories:no,users:no};
  return {pickups:full,orders:full,directories:ro,users:no}; // staff/manager
}
function computeMyPerms(){
  // 1) пробуем по role_id из справочника
  let roleRow=null;
  if(S.me.role_id) roleRow=S.roles.find(r=>r.id===S.me.role_id);
  if(roleRow){
    S.myBaseType=roleRow.base_type||'staff';
    const base=defaultPerms(S.myBaseType);
    S.myPerms=Object.assign({},base,roleRow.perms||{});
    // гарантируем все модули
    ['pickups','orders','directories','users'].forEach(m=>{if(!S.myPerms[m])S.myPerms[m]=base[m];});
    mergeBarWorkPerms();
    return;
  }
  // 2) fallback на старое текстовое поле role
  const base=(S.me.role==='admin')?'admin':(S.me.role==='courier')?'courier':'staff';
  S.myBaseType=base;
  S.myPerms=defaultPerms(base);
  mergeBarWorkPerms();
}
/* Галочка в карточке сотрудника: работает по заявкам на забор, заказам и партнёрам
   Барахолки. Роль при этом может быть обычной («Оператор оформление заказов») —
   галочка добавляет только Барахолку и не открывает её остальным с той же ролью. */
function worksBaraholka(){return !!(S.me&&S.me.works_baraholka);}
function roleGrants(mod){
  if(!S.me||!S.me.role_id)return false;
  const role=(S.roles||[]).find(r=>r.id===S.me.role_id);
  const p=role&&role.perms&&role.perms[mod];
  return !!(p&&p.view);
}
function mergeBarWorkPerms(){
  if(!worksBaraholka()||isAdminBase())return;
  const extra={
    pickups:{view:true,create:true,edit:true,delete:false},
    baraholka:{view:true,create:true,edit:true,delete:true},
    partners:{view:true,create:true,edit:true,delete:false},
  };
  // «Заполнение»: сотрудник Барахолки заполняет в нём заказы СВОЕЙ ветки (fillBranches в js/16). Курьеру с
  // галочкой раздел не открываем — он фотографирует, а заполняют менеджеры.
  if(!isCourierBase())extra.filling={view:true,create:true,edit:true,delete:false};
  Object.keys(extra).forEach(k=>{
    const a=S.myPerms[k]||{}, b=extra[k];
    S.myPerms[k]={view:!!(a.view||b.view),create:!!(a.create||b.create),edit:!!(a.edit||b.edit),delete:!!(a.delete||b.delete)};
  });
}
/* Партнёры только Барахолки: галочка есть, а роль сама справочник партнёров не открывает. */
function partnersBarOnly(){return !isAdminBase()&&worksBaraholka()&&!roleGrants('partners');}

async function loadMe(session,opts){
  const {data,error}=await sb.from('profiles').select('*').eq('id',session.user.id).single();
  // восстановление входа при запуске опоздало — человек уже входит сам (или вошёл): не мешаем
  if(opts&&opts.boot&&(_loginBusy||_appEntered))return;
  // КАРТОЧКИ СОТРУДНИКА НЕТ — ЭТО НЕ «ВХОД С ОБЫЧНЫМИ ПРАВАМИ».
  //
  // Запасной вариант ниже выдаёт role:'manager', а это defaultPerms('staff'): полный доступ
  // к заявкам и заказам, включая удаление. То есть уволенный сотрудник, у которого удалили
  // карточку, но не удалили учётную запись входа, продолжал спокойно входить и работать.
  // Проверено на выгрузке 28.09.2026: из одиннадцати таких записей одна входила 21.09.
  // Теперь при ЯВНОМ отсутствии строки (PGRST116 — «нет строк») ставим отметку, и вызывающий
  // код прекращает вход. Прочие ошибки (сеть, правила доступа) под это не попадают: по ним
  // вход оставляем, иначе сбой чтения запер бы снаружи всю компанию разом.
  S.meMissing = !data && !!(error && error.code === 'PGRST116');
  // уволенный (profiles.emp_status, 14.12.2026): вход закрыт и в базе (auth.users.banned_until), здесь — для открытых сессий
  S.meFired = !!(data && data.emp_status === 'fired');
  if(S.meFired) S.meMissing = true;
  S.me=data||{id:session.user.id,email:session.user.email,role:'manager',full_name:session.user.email};
  // свой порядок и ширина колонок гридов — по аккаунту (user_prefs, js/01-yadro.js); читаем вместе с ролями
  const prefsP=(data&&typeof userPrefsLoad==='function')?userPrefsLoad():null;
  // справочник ролей нужен для вычисления прав
  // отделы, где сотрудник — старший (js/43): от этого зависит пункт меню «Мой отдел»
  const headP=(data&&typeof deptHeadLoad==='function')?deptHeadLoad():null;
  S.roles=await dbList('roles',{order:'created_at',asc:true});
  if(prefsP)await prefsP;
  if(headP)await headP;
  computeMyPerms();
}
// Общий текст отказа: показывается и при входе, и при восстановлении сессии.
const NO_PROFILE_MSG='Учётная запись не привязана к сотруднику. Обратитесь к администратору — карточку удалили, а вход остался.';
const FIRED_MSG='Вход закрыт: в карточке сотрудника стоит статус «Уволен». Обратитесь к администратору.';
function noProfileMsg(){return S.meFired?FIRED_MSG:NO_PROFILE_MSG;}
async function signOutNoProfile(){
  try{await sb.auth.signOut({scope:'local'});}catch(e){console.error('signOut',e);}
}

/* ── ВХОД НЕ ДОЛЖЕН ВИСЕТЬ МОЛЧА (08.12.2026) ──
   Сотрудник прислал видео: кнопка стоит на «Входим…» и не меняется. По журналам сервера его
   запрос с паролем до сервера не дошёл вовсе (дошла только предварительная проверка браузера),
   а у signInWithPassword в библиотеке предела ожидания нет — кнопка ждала бы вечно. Сбоев на
   сервере в те минуты не было, у остальных вход шёл; что держало запрос на том ноутбуке,
   снаружи установить нельзя. Поэтому:
     · первая попытка ждёт LOGIN_TRY_MS; нет ответа — вторая, новым запросом, ждём любую из двух;
     · не ответила ни одна — смотрим, нет ли в этом браузере уже готового входа ЭТОГО ЖЕ
       сотрудника (другая вкладка, или запрос дошёл, а ответ потерялся), и входим по нему;
     · иначе — понятное сообщение и рабочая кнопка, а не вечное «Входим…»;
     · всё, что идёт после пароля (карточка сотрудника, запись в журнал), тоже с пределом.
   Медленный вход записывается в журнал действий (login_slow) — чтобы следующий случай
   разбирать по цифрам, а не по видео. */
const LOGIN_TRY_MS=10000,LOGIN_WAIT_MS=25000,LOADME_WAIT_MS=30000;
const BOOT_NOTE='Проверяем сохранённый вход — сервер отвечает медленно. Подождите немного или войдите заново.';
let _loginBusy=false,_appEntered=false,_bootPending=false,_bootT0=0;
/* ── ЗАПУСК ПРИ СОХРАНЁННОМ ВХОДЕ (08.12.2026) ──
   По журналам сервера у части людей (слабая сеть: ноутбук сотрудника, телефоны курьеров) запрос
   «застревает»: сервер ответил, а браузер ответа не получил, и ждёт 20–70 секунд. Если это
   случалось при запуске, человек видел форму входа при живом входе. Поэтому чтение карточки
   сотрудника идёт с пределом и повторяется — новый запрос часто проходит, когда старый висит. */
const BOOT_TRY_MS=10000,BOOT_TRIES=5,BOOT_GIVEUP_MS=65000;
const BOOT_FAIL='Сервер не отвечает уже больше минуты — похоже, на этом устройстве пропала связь. Вход сохранён: как только связь появится, CRM откроется сама (или обновите страницу). Пароль вводить не нужно.';
let _bootHasSession=false,_bootStage='',_bootLate=false;
function bootSplashNote(n){
  const s=$('splash');if(!s||s.classList.contains('hide'))return;
  const t=s.querySelector('.sp-title'),u=s.querySelector('.sp-sub'),w=s.querySelector('.sp-wait');
  if(t)t.textContent='Подключаемся к серверу…';
  if(u)u.textContent='Вход сохранён — пароль вводить не нужно. Связь с сервером медленная'+(n>1?', пробуем ещё раз ('+n+').':'.');
  if(w)w.textContent='Пожалуйста, подождите';
}
function bootGiveUp(){
  if(_appEntered||_loginBusy)return;
  showLogin();
  if(!$('loginErr').textContent||$('loginErr').textContent===BOOT_NOTE)loginMsg(BOOT_FAIL,true);
}
// читает карточку сотрудника при запуске; возвращает число попыток
async function bootLoadMe(session){
  let tries=0;
  for(;;){
    tries++;
    const p=loadMe(session,{boot:true});
    if(tries<=BOOT_TRIES){
      try{await authWait(p,tries===1?12000:BOOT_TRY_MS);return tries;}
      catch(e){if(!(e&&e.message==='auth-timeout'))throw e;p.catch(()=>{});}
      if(_loginBusy||_appEntered)return tries;
      bootSplashNote(tries+1);
    }else{bootGiveUp();await p;return tries;}
  }
}
function authWait(p,ms){return new Promise((res,rej)=>{const t=setTimeout(()=>rej(new Error('auth-timeout')),ms);
  Promise.resolve(p).then(v=>{clearTimeout(t);res(v);},e=>{clearTimeout(t);rej(e);});});}
function loginMsg(text,info){const el=$('loginErr');if(!el)return;el.textContent=text||'';el.style.color=info?'#5b6478':'';}
// есть ли связь с сервером входа: короткий запрос без входа, не дольше 5 секунд
async function authHealth(){
  const ac=typeof AbortController==='function'?new AbortController():null;
  const t=setTimeout(()=>{try{if(ac)ac.abort();}catch(e){}},5000);
  try{const r=await fetch(SUPABASE_URL+'/auth/v1/health',{headers:{apikey:SUPABASE_ANON},cache:'no-store',signal:ac?ac.signal:undefined});return !!r.ok;}
  catch(e){return false;}finally{clearTimeout(t);}
}
async function signInPatient(email,password){
  const first=sb.auth.signInWithPassword({email,password});first.catch(()=>{});
  try{return {res:await authWait(first,LOGIN_TRY_MS),tries:1};}
  catch(e){if(!(e&&e.message==='auth-timeout'))throw e;}
  const second=sb.auth.signInWithPassword({email,password});second.catch(()=>{});
  return {res:await authWait(Promise.race([first,second]),LOGIN_WAIT_MS-LOGIN_TRY_MS),tries:2};
}
// Вход магазина-партнёра с общего экрана входа: тот же номер и пароль, что в кабинете магазина на track.html.
async function shopLoginTry(phone10,password){
  try{
    const r=await fetch(SUPABASE_URL+'/functions/v1/client-track',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({action:'pa_login',phone:phone10,password})});
    const j=await r.json();
    if(!j||!j.token)return false;
    localStorage.setItem('jyShopTok',j.token);
    loginMsg('Входим в кабинет магазина…',true);
    location.href='track.html#shop';
    return true;
  }catch(e){return false;}
}
async function doLogin(){
  if(_loginBusy)return;   // Enter в поле пароля во время входа второй вход не начинает
  let login=$('email').value.trim();const password=$('password').value;
  loginMsg('');
  if(!login||!password){loginMsg('Введите логин и пароль.');return;}
  // если введён телефон (не email) — превращаем в технический email
  let email=login;
  if(!login.includes('@')){
    const digits=login.replace(/\D/g,'').replace(/^[78](?=\d{10}$)/,'').slice(-10);
    if(digits.length===10) email=digits+'@jyldam.local';
  }
  const btn=$('loginBtn');
  _loginBusy=true;btn.disabled=true;btn.textContent='Входим…';
  const t0=Date.now();let tries=1,viaSaved=false;
  try{
    let data=null,error=null;
    try{
      const r=await signInPatient(email,password);
      tries=r.tries;data=r.res&&r.res.data;error=r.res&&r.res.error;
    }catch(e){
      console.warn('signIn',e);tries=2;
      let ses=null;
      try{const g=await authWait(sb.auth.getSession(),4000);ses=g&&g.data&&g.data.session;}catch(_){}
      if(ses&&ses.user&&String(ses.user.email||'').toLowerCase()===email.toLowerCase()){data={session:ses};viaSaved=true;}
      else{
        const ok=await authHealth();
        loginMsg(ok
          ?'Вход не ответил за '+Math.round(LOGIN_WAIT_MS/1000)+' секунд, хотя связь с сервером есть. Нажмите «Войти» ещё раз. Если повторится — закройте остальные вкладки CRM и обновите страницу (Ctrl+F5).'
          :'Нет связи с сервером. Проверьте интернет и нажмите «Войти» ещё раз.');
        return;
      }
    }
    if(error){
      const m=String(error.message||'');
      if(/invalid login/i.test(m)){
        // не сотрудник — может быть кабинет магазина (вход по телефону, db/184): пускаем туда же с этого экрана
        if(/^7\d{9}$/.test(email.replace('@jyldam.local',''))&&await shopLoginTry(email.replace('@jyldam.local',''),password))return;
        loginMsg('Неверный логин или пароль.');
      }
      else if(/banned/i.test(m))loginMsg(FIRED_MSG);
      else if(/not confirmed/i.test(m))loginMsg('Аккаунт не подтверждён в Supabase.');
      else if(/disabled/i.test(m))loginMsg('Вход по email отключён в Supabase.');
      else if(/failed to fetch|networkerror|load failed|network request/i.test(m))loginMsg('Нет связи с сервером. Проверьте интернет и нажмите «Войти» ещё раз.');
      else loginMsg('Ошибка: '+m);
      return;
    }
    if(!data||!data.session){loginMsg('Вход не удался — нажмите «Войти» ещё раз.');return;}
    try{await authWait(loadMe(data.session),LOADME_WAIT_MS);}
    catch(e){console.warn('loadMe',e);loginMsg('Пароль принят, но сервер не отдаёт данные сотрудника. Проверьте интернет и нажмите «Войти» ещё раз.');return;}
    if(S.meMissing){
      await signOutNoProfile();
      loginMsg(noProfileMsg());
      return;
    }
    // логин последнего вошедшего — подставим на экране входа (пароль не храним никогда)
    try{localStorage.setItem('lastLogin',login);}catch(e){}
    // в приложении: PIN-код для быстрого входа, если на этом телефоне он ещё не задан (js/36)
    if(typeof appLockAfterLogin==='function'){try{await appLockAfterLogin();}catch(e){console.warn('pin',e);}}
    const who=S.me.full_name||S.me.email;
    try{await authWait(logAction('login','auth',{entity_label:who}),6000);}catch(e){}
    const ms=Date.now()-t0;
    if(tries>1||viaSaved||ms>8000)logAction('login_slow','auth',{entity_label:who,meta:{ms,tries,via_saved:viaSaved}});
    // вход с адресом и страной — для «Настройки» → «Входы сотрудников» (js/40). Ждём запись:
    // следом enterApp пишет «открыл CRM», и база не задвоит его, только если вход уже записан.
    if(typeof loginNote==='function'){try{await authWait(loginNote('login'),6000);}catch(e){}}
    await enterApp();
  }finally{_loginBusy=false;btn.disabled=false;btn.textContent=btn.dataset.lbl||'Войти';}
}
async function doLogout(){if(typeof impActive==='function'&&impActive()){await impReturn();return;}try{if(typeof sfShutdown==='function')sfShutdown();}catch(e){}await logAction('logout','auth',{entity_label:(S.me&&(S.me.full_name||S.me.email))||''});if(_autoRefreshTimer){clearInterval(_autoRefreshTimer);_autoRefreshTimer=null;}await sb.auth.signOut({scope:'local'});S.me=null;clearNav();$('email').value='';_emailPrevRaw='';$('password').value='';showLogin();
  /* ПОСЛЕ ВЫХОДА СТРАНИЦА ПЕРЕЗАГРУЖАЕТСЯ (25.11.2026). В памяти вкладки остаётся всё от
     прежнего сотрудника: заказы и заявки (S.orders, S.pickups), флаги загрузки, охват истории,
     фильтры, черновики, подписка Realtime — десятки переменных в 32 файлах. Следующий, кто
     входил на том же телефоне без перезапуска, получал пустой список «Мои заборы» при
     трёх заявках в базе (поймано на живом iPhone). Сбрасывать переменные поимённо —
     значит забыть одну на первой же новой; перезагрузка сбрасывает все разом и заодно не
     оставляет чужие ФИО и адреса в памяти для следующего вошедшего. Экран входа выше уже
     показан, так что при сбое перезагрузки человек всё равно может войти. */
  try{location.reload();}catch(e){}
}
function showLogin(){$('appShell').style.display='none';$('loginScreen').style.display='grid';hideSplash();
  // по умолчанию подставляем +7 (можно стереть и ввести email)
  const el=$('email');if(el&&!el.value){let last='';try{last=localStorage.getItem('lastLogin')||'';}catch(e){}
    // логин последнего вошедшего на этом устройстве; остаётся и после «Выйти»
    if(last){el.value=last;_emailPrevRaw=last;}else el.value='+7 ';}
}
function hideSplash(){const s=$('splash');if(!s)return;s.classList.add('hide');setTimeout(()=>{if(s.parentNode)s.remove();},600);}

$('loginBtn').onclick=doLogin;
$('password').addEventListener('keydown',e=>{if(e.key==='Enter')doLogin();});
$('email').addEventListener('keydown',e=>{if(e.key==='Enter')$('password').focus();});
// форматирование телефона в поле логина: +7 (777) 777-77-77. Email не трогаем.
let _emailPrevRaw='';
$('email').addEventListener('input',function(){
  const el=this;const raw=el.value;
  // если есть буквы или @ — это email, форматирование не применяем
  if(/[a-zA-Zа-яА-Я@]/.test(raw)){_emailPrevRaw=raw;return;}
  // сначала отрезаем сам служебный префикс «+7» (если он уже есть в поле) — иначе его «7»
  // ошибочно считается первой цифрой номера при подсчёте, и всё дублируется/съезжает
  let rest=raw;
  if(rest.startsWith('+7'))rest=rest.slice(2);
  let d=rest.replace(/\D/g,'');
  // «умный» backspace: скобки/пробел/тире рисует сама маска, а не человек. Если стёрли именно
  // такой символ (значение стало короче, а цифр осталось столько же) — маска тут же дорисует его
  // обратно, и удаление визуально «зависает» на месте. В этом случае убираем ещё и саму цифру.
  const prevRest=_emailPrevRaw.startsWith('+7')?_emailPrevRaw.slice(2):_emailPrevRaw;
  const prevDigits=prevRest.replace(/\D/g,'');
  if(raw.length<_emailPrevRaw.length&&d.length===prevDigits.length&&d.length>0)d=d.slice(0,-1);
  if(!d){el.value='';_emailPrevRaw='';return;} // поле можно полностью очистить (например, для ввода email)
  // если вставили номер целиком со своим кодом страны внутри (частый случай при копировании
  // с 8 впереди) — срезаем его, но только когда цифр реально больше 10
  if(d.length>10&&(d[0]==='7'||d[0]==='8'))d=d.slice(1);
  d=d.slice(0,10);
  el.value='+7 '+fmt10(d);
  _emailPrevRaw=el.value;
  // курсор в конец (телефон вводят последовательно)
  const n=el.value.length;requestAnimationFrame(()=>{try{el.setSelectionRange(n,n);}catch(e){}});
});
// при фокусе на поле логина ставим курсор в конец (после +7)
$('email').addEventListener('focus',function(){const el=this;if(el.value){const n=el.value.length;requestAnimationFrame(()=>{try{el.setSelectionRange(n,n);}catch(e){}});}});
$('logoutBtn').onclick=doLogout;
// «Обновить» внизу бокового меню (04.12.2026): перезагрузка с тем же разделом —
// раздел лежит в адресе (?tab=), appReloadFresh параметры адреса сохраняет.
if($('sideRefresh'))$('sideRefresh').onclick=()=>{try{if(S.tab)writeTabUrl(S.tab);}catch(e){}const b=$('sideRefresh');if(b){b.disabled=true;b.textContent='⟳ Обновляем…';}appRefreshAsk();if(b&&!document.hidden)setTimeout(()=>{b.disabled=false;b.textContent='⟳ Обновить';},4000);};
// сворачивание бокового меню (состояние запоминается)
function applyNavCollapsed(){
  const on=localStorage.getItem('navCollapsed')==='1';
  document.body.classList.toggle('nav-collapsed',on);
  const b=$('navCollapse');
  if(b){b.textContent=on?'›':'‹';b.title=on?'Развернуть меню':'Свернуть меню';}
}
if($('navCollapse'))$('navCollapse').onclick=()=>{
  const on=localStorage.getItem('navCollapsed')==='1';
  localStorage.setItem('navCollapsed',on?'0':'1');
  applyNavCollapsed();
};
applyNavCollapsed();

// ── МОБИЛЬНОЕ ВЫДВИЖНОЕ МЕНЮ ──
function openSidebar(){const s=$('sidebar'),b=$('sidebarBackdrop');if(s)s.classList.add('open');if(b)b.classList.add('show');}
function closeSidebar(){const s=$('sidebar'),b=$('sidebarBackdrop');if(s)s.classList.remove('open');if(b)b.classList.remove('show');}
if($('menuToggle'))$('menuToggle').onclick=()=>{const s=$('sidebar');if(s&&s.classList.contains('open'))closeSidebar();else openSidebar();};
if($('sidebarBackdrop'))$('sidebarBackdrop').onclick=closeSidebar;
// ── СВАЙП ПАЛЬЦЕМ: открыть и закрыть меню ──
// Меню выезжает СЛЕВА, поэтому открывает его движение от левого края ВПРАВО, а закрывает
// движение ВЛЕВО по открытому меню. Жест от края — чтобы не спорить с горизонтальной
// прокруткой таблиц: их в CRM почти в каждом разделе, и свайп посреди экрана должен
// листать таблицу, а не выдёргивать меню.
(function bindSidebarSwipe(){
  const EDGE=32;   // от какой полосы у левого края считаем жест «открыть»
  const DIST=60;   // сколько пройти пальцем, чтобы это считалось свайпом
  const SLOP=45;   // насколько можно отклониться по вертикали (иначе это прокрутка)
  let x0=0,y0=0,tracking=false,toOpen=false;
  // не перехватываем жест внутри того, что само прокручивается вбок
  const inScroller=el=>{
    for(let n=el;n&&n!==document.body;n=n.parentElement){
      const ox=getComputedStyle(n).overflowX;
      if((ox==='auto'||ox==='scroll')&&n.scrollWidth>n.clientWidth+4)return true;
    }
    return false;
  };
  const isOpen=()=>{const s=$('sidebar');return !!(s&&s.classList.contains('open'));};
  document.addEventListener('touchstart',e=>{
    tracking=false;
    if(e.touches.length!==1)return;
    if(typeof isMobileView==='function'&&!isMobileView())return; // на компьютере меню и так на месте
    const t=e.touches[0],open=isOpen();
    if(!open&&t.clientX>EDGE)return;          // открываем только от самого края
    if(!open&&inScroller(e.target))return;
    x0=t.clientX;y0=t.clientY;tracking=true;toOpen=!open;
  },{passive:true});
  document.addEventListener('touchend',e=>{
    if(!tracking)return;tracking=false;
    const t=e.changedTouches&&e.changedTouches[0];if(!t)return;
    const dx=t.clientX-x0,dy=t.clientY-y0;
    if(Math.abs(dy)>SLOP||Math.abs(dx)<DIST)return;
    if(toOpen&&dx>0)openSidebar();
    else if(!toOpen&&dx<0)closeSidebar();
  },{passive:true});
})();

/* ---------- ENTER APP: load all reference data ---------- */
async function loadAll(){
  if(typeof syncServerTime==='function')syncServerTime(); // не ждём: поправка нужна не мгновенно
  // ЛЁГКОЕ ЯДРО: справочники (мелкие таблицы) — грузятся быстро, интерфейс сразу готов
  const [cities,districts,couriers,order_couriers,sales,processors,partners,statuses,orderStatuses,delivery,courier_cities,post_ips,extraStatuses]=await Promise.all([
    dbList('cities',{order:'name'}),dbList('districts',{order:'name'}),dbList('couriers',{order:'fio'}),
    dbList('order_couriers',{order:'fio'}),dbList('sales_managers',{order:'fio'}),dbList('processors',{order:'fio'}),
    dbList('partners',{order:'name'}),dbList('statuses',{order:'created_at',asc:true}),dbList('order_statuses',{order:'created_at',asc:true}),dbList('delivery_types',{order:'created_at',asc:true}),
    dbList('courier_cities',{order:'name'}),dbList('post_ips',{order:'name'}),dbList('extra_statuses',{order:'sort',asc:true}),
  ]);
  Object.assign(S,{cities,districts,couriers,order_couriers,sales,processors,partners,statuses,orderStatuses,delivery,courier_cities,post_ips,extraStatuses});
  // нормативы и склады — тоже лёгкие, параллельно
  // (12.12.2026) кому открыты только Fullfilment и «Звонки» — калькуляцию, отправки, движения склада
  // и справочники денег не запрашиваем: они ему не нужны, а это полтора десятка запросов на каждое обновление
  const lite=typeof histNone==='function'&&histNone();
  const dl=(t,o,empty)=>lite?Promise.resolve(empty):dbList(t,o).catch(()=>empty);
  /* (12.12.2026) ЗАКАЗЫ И ЗАЯВКИ НАЧИНАЮТ ГРУЗИТЬСЯ СРАЗУ, ВМЕСТЕ С НОРМАТИВАМИ И СКЛАДОМ, а не после них.
     Раньше запросы шли строго по очереди: справочники → два десятка таблиц «хвоста» → и только потом
     заказы. Человек ждал хвост (отправки, товары, справочники денег), хотя заказам он не нужен.
     Запросы стартуют здесь, а их результат кладётся в память НИЖЕ, после хвоста: отрисовка по готовности
     заказов не должна застать S.shipments и S.products ещё пустыми. */
  S.pickups=S.pickups||[];S.orders=S.orders||[];
  const _todayISO=localToday();
  // Метку для дельта-синхронизации берём ДО запросов: всё, что запишут пока история
  // грузится, попадёт в первую же дельту. Наоборот — эти правки потерялись бы.
  const _syncMark=new Date(nowMs()-60000).toISOString();
  // Курьеру с узким охватом «всё за сегодня» не нужно и не положено: его загрузка и так мала.
  const _quickP=((histNarrow()||histNone())?Promise.resolve(null):Promise.all([
    // заявки — фильтруем по ДАТЕ ЗАБОРА (pickup_date), а не по дате создания записи: заявка могла
    // быть создана вчера вечером, но назначена на сегодня — по created_at она бы потерялась
    dbList('pickups',{order:'created_at',asc:false,gte:{col:'pickup_date',val:_todayISO}}),
    dbList('orders',{order:'created_at',asc:false,gte:{col:'created_at',val:_todayISO}}),
  ])).catch(e=>{console.error('quick today load',e);return null;});
  // Не вся история, а охват: курьеру — своё, сотруднику — последние дни (js/29-istoriya.js).
  const _heavyP=histLoadInitial().then(r=>({ok:r}),e=>({err:e}));
  const tail=await Promise.all([
    can('users','view')?dbList('profiles',{order:'created_at',asc:true}):Promise.resolve(null),
    dl('calc_settings',{},[]),
    dl('calc_city_norms',{},[]),
    dl('calc_courier_norms',{},[]),
    dl('calc_sales_norms',{},[]),
    dl('calc_processor_norms',{},null), // null = таблицы нет, считаем по общей строке
    // null, а не [] — чтобы отличить «отправок нет» от «не смогли прочитать»
    dl('shipments',{},null),
    dbList('warehouses',{order:'name'}).catch(()=>[]),
    dbList('products',{order:'name',select:PRODUCT_LIST_COLS}).catch(()=>[]),
    dbList('warehouse_partners',{order:'name'}).catch(()=>[]),
    dl('wh_moves',{order:'created_at',asc:false},[]),
    dl('wh_order_items',{},[]),
    dl('wh_reservations',{order:'created_at',asc:false},[]),
    dl('finance_kassa',{order:'name'},[]),
    dl('finance_categories',{order:'name'},[]),
    dl('finance_income_categories',{order:'name'},[]),
    dl('finance_partners',{order:'name'},[]),
    // проводки финансов при входе не грузятся (05.12.2026, 2,5 млн строк) — «Финансы» читают их страницами
    Promise.resolve([]),
    // Цены размеров пакета и перевеса. Грузим ВСЕМ, а не по праву «Калькуляция»:
    // размер пакета выбирает менеджер заказов, и без этих значений сумма заказа
    // посчиталась бы по прежним, зашитым в код (см. priceNorm в js/01-yadro.js).
    dbList('pricing_settings',{}).catch(()=>null),
  ]);
  if(tail[0])S.profiles=tail[0];
  S.calcSettingsAll=tail[1]||[];S.calcCityNorms=tail[2]||[];
  S.calcCourierNorms=tail[3]||[];S.calcSalesNorms=tail[4]||[];S.calcProcessorNorms=tail[5];
  S.shipments=tail[6];S.warehouses=tail[7]||[];S.products=tail[8]||[];S.warehouse_partners=tail[9]||[];S.wh_moves=tail[10]||[];S.wh_order_items=tail[11]||[];S.wh_reservations=tail[12]||[];
  S.finance_kassa=tail[13]||[];S.finance_categories=tail[14]||[];S.finance_income_categories=tail[15]||[];S.finance_partners=tail[16]||[];S.finance_entries=tail[17]||[];
  S.pricing=(tail[18]&&tail[18][0])||null; // null = таблицы ещё нет, действуют значения из кода
  // Заказы и заявки уже едут (запросы начаты выше, вместе с хвостом) — здесь только кладём результат.
  // Сначала быстрый «за сегодня» (большинство экранов по умолчанию показывают сегодня), следом — охват
  // последних дней: он подменяет данные, когда готов.
  _quickP.then(q=>{
    if(!q||S._heavyLoaded)return; // полная история уже подъехала — быстрые «сегодняшние» данные больше не нужны
    S.pickups=q[0];S.orders=q[1];
    try{if(typeof render==='function')render();if(typeof buildNav==='function')buildNav({skipTabFix:true});}catch(e){}
  });
  S._heavyLoading=_heavyP.then(h=>{
    if(h.err){console.error('heavy load',h.err);return;}
    const [pickups,orders]=h.ok;
    S.pickups=pickups;S.orders=orders;S._heavyLoaded=true;S._deltaSince=_syncMark;
    /* Данные только что прочитаны целиком — отмечаем это, иначе первый же догон
       (возврат на вкладку через пару минут) перекачал бы их заново: `_lastFullSync`
       стартует с нуля, и без отметки условие «прошло полчаса» выполняется сразу. */
    _lastFullSync=nowMs();
    // перерисуем текущий экран, когда тяжёлые данные пришли
    try{if(typeof render==='function')render();if(typeof buildNav==='function')buildNav({skipTabFix:true});}catch(e){}
  });
}

// Подтягивает свежие данные с сервера для выбранной вкладки (без перезагрузки страницы)
async function refreshForTab(tab){
  try{
    // ЗАКАЗЫ И ЗАЯВКИ ЗДЕСЬ БОЛЬШЕ НЕ ПЕРЕЗАГРУЖАЮТСЯ (05.11.2026).
    // Раньше на вкладках «Заявки», «Заказы заборов», «Курьерская», «Почтовая»,
    // «Сегодня», «Статистика» и «Сортировка» тут шла полная перекачка ОБЕИХ таблиц —
    // каждые три минуты, у каждого открытого экрана. Теперь изменения доносит
    // Realtime, а целостность проверяет rtIntegrityCheck двумя запросами без строк
    // данных. Защита от пустого ответа при сбое сети переехала в rtReload.
    if(tab==='ket_orders'){
      // Фоновое обновление НЕ должно перетягивать всю историю заказов партнёров.
      // Раньше здесь вызывался loadInbound() без параметров, а он наследует режим от
      // прошлого вызова: стоило один раз применить фильтр (он грузит всё), и каждый
      // тик раз в 3 минуты заново качал 36 тысяч заказов со всеми позициями — десятки
      // мегабайт на ровном месте. Сами строки и так обновляются мгновенно через
      // Realtime, поэтому в фоне обновляем только счётчики: это три лёгких запроса.
      if(typeof loadInboundCounts==='function'){try{await loadInboundCounts();}catch(e){}}
    }else if(tab==='partners'){
      const [partners,cities,districts,sales,processors,whp,couriers]=await Promise.all([
        dbList('partners',{order:'name'}),dbList('cities',{order:'name'}),dbList('districts',{order:'name'}),
        dbList('sales_managers',{order:'fio'}),dbList('processors',{order:'fio'}),dbList('warehouse_partners',{order:'name'}).catch(()=>[]),
        dbList('couriers',{order:'fio'}),   // колонка «Курьер» в гриде партнёров
      ]);
      Object.assign(S,{partners,cities,districts,sales,processors,couriers});S.warehouse_partners=whp||[];
    }else if(tab==='settings'){
      // справочники: тянем всё, что показывается
      const [cities,districts,couriers,order_couriers,sales,processors,partners,statuses,orderStatuses,delivery,courier_cities,post_ips,extraStatuses]=await Promise.all([
        dbList('cities',{order:'name'}),dbList('districts',{order:'name'}),dbList('couriers',{order:'fio'}),
        dbList('order_couriers',{order:'fio'}),dbList('sales_managers',{order:'fio'}),dbList('processors',{order:'fio'}),
        dbList('partners',{order:'name'}),dbList('statuses',{order:'created_at',asc:true}),dbList('order_statuses',{order:'created_at',asc:true}),dbList('delivery_types',{order:'created_at',asc:true}),
        dbList('courier_cities',{order:'name'}),dbList('post_ips',{order:'name'}),dbList('extra_statuses',{order:'sort',asc:true}),
      ]);
      Object.assign(S,{cities,districts,couriers,order_couriers,sales,processors,partners,statuses,orderStatuses,delivery,courier_cities,post_ips,extraStatuses});
    }else if(tab==='users'){
      if(can('users','view'))S.profiles=await dbList('profiles',{order:'created_at',asc:true});
      S.roles=await dbList('roles',{order:'created_at',asc:true});
    }else if(tab==='cash'){
      try{const [pr,wp,wm,oi,rv]=await Promise.all([dbList('products',{order:'name',select:PRODUCT_LIST_COLS}),dbList('warehouse_partners',{order:'name'}),dbList('wh_moves',{order:'created_at',asc:false}),dbList('wh_order_items',{}),dbList('wh_reservations',{order:'created_at',asc:false})]);S.products=pr;S.warehouse_partners=wp;S.wh_moves=wm;S.wh_order_items=oi;S.wh_reservations=rv;}catch(e){}
    }else if(tab==='history'||tab==='notify'){
      await loadActivityLog();
      if(tab==='notify'){
        try{
          // чистим корзину от всего старше 30 дней — сначала сама чистка, потом загружаем оставшееся
          const cutoff=new Date();cutoff.setDate(cutoff.getDate()-30);
          await sb.from('deleted_items').delete().lt('deleted_at',cutoff.toISOString());
        }catch(e){console.error('trash cleanup',e);}
        try{S.deletedItems=await dbList('deleted_items',{order:'deleted_at',asc:false});}catch(e){S.deletedItems=[];}
      }
    }else if(tab==='intercity'){
      // Отправок немного — их перезагружаем. Заказы не трогаем: их доносит Realtime.
      try{S.shipments=await dbList('shipments',{});}catch(e){}
    }else if(tab==='calc'){
      // нормативы грузим параллельно (быстрее, чем по очереди)
      try{
        const [cs,cc,cn,sn,pn]=await Promise.all([
          dbList('calc_settings',{}),dbList('calc_city_norms',{}),
          dbList('calc_courier_norms',{}),dbList('calc_sales_norms',{}),
          dbList('calc_processor_norms',{}).catch(()=>null)
        ]);
        S.calcSettingsAll=cs;S.calcCityNorms=cc;S.calcCourierNorms=cn;S.calcSalesNorms=sn;S.calcProcessorNorms=pn;
        try{const pr=await dbList('pricing_settings',{});if(pr&&pr[0])S.pricing=pr[0];}catch(e){}
      }catch(e){}
      // заказы уже загружены при входе — перезагружаем только если их нет
      if(!S.orders||!S.orders.length){try{S.orders=await dbList('orders',{order:'created_at',asc:false});}catch(e){}}
    }else if(tab==='sales'){
      if(typeof loadSalesLeads==='function')await loadSalesLeads();
    }
  }catch(e){console.error('refresh',e);}
}

async function enterApp(){
  _appEntered=true;
  // «открыл CRM» с уже выполненным входом — база сама пишет это не чаще раза в полчаса
  const _imp=typeof impActive==='function'&&impActive();
  if(!_imp&&typeof loginNote==='function')loginNote('open');
  $('loginScreen').style.display='none';
  $('appShell').style.display='block';
  $('uName').textContent=S.me.full_name||S.me.email;
  const roleRow=S.me.role_id?S.roles.find(r=>r.id===S.me.role_id):null;
  const roleTxt=roleRow?roleRow.name:(ROLE_LABEL[S.me.role]||S.me.role||'');
  // не дублируем: если имя совпадает с ролью — роль не показываем
  const nameTxt=(S.me.full_name||S.me.email||'').trim().toLowerCase();
  $('uRole').textContent=(roleTxt&&roleTxt.trim().toLowerCase()===nameTxt)?'':roleTxt;
  $('main').innerHTML='<div class="loading">Загружаем данные…</div>';
  try{ await loadAll(); }catch(e){ console.error('loadAll',e); }
  try{ loadNav(); }catch(e){ console.error('loadNav',e); }
  // Ссылка из меню (?tab=) важнее запомненного раздела: новая вкладка браузера
  // свою память не делит со старой и должна открыться именно на выбранном пункте.
  const urlTab=tabFromLocation();
  if(urlTab)S.tab=urlTab;
  // Старая ссылка «Взаиморасчёты барахолки» открывает ту же вкладку внутри взаиморасчётов.
  if(S.tab==='barsettlements'){
    S.tab='settlements';
    if(typeof settlementsPane!=='undefined')settlementsPane='bar';
  }
  // Курьер-доставщик (номер есть и это не заборщик) при входе попадает в «Мои доставки» (js/41), а не в
  // «Мои заказы»: тот раздел у доставщиков пуст, а адрес ?tab=orders и запомненная вкладка
  // остаются от прежнего пользователя этого браузера. Другой раздел из адреса не трогаем.
  if(isCourierBase()&&isOrderDeliverer()&&(!urlTab||urlTab==='orders'))S.tab='mydelivery';
  // городской администратор при входе попадает в «Курьеры города» (если в адресе не назван другой раздел):
  // запомненная вкладка остаётся от прежнего пользователя этого браузера
  if(!urlTab&&typeof gcabCan==='function'&&gcabCan())S.tab='citycab';
  try{ buildNav(); }catch(e){ console.error('buildNav',e); }
  try{ writeTabUrl(S.tab); }catch(e){}
  try{ render(); }catch(e){
    console.error('render',e);
    // если сохранённая вкладка битая — сбрасываем и пробуем заново
    S.tab='dashboard';
    try{ writeTabUrl(S.tab); }catch(err){}
    try{ buildNav(); render(); }catch(err){ $('main').innerHTML='<div class="empty"><div class="big">Не удалось открыть раздел</div><div style="font-size:12px;color:var(--rust);margin-top:10px;word-break:break-word">'+esc(String(err&&err.message||err))+'</div>Обновите страницу.</div>'; }
  }
  hideSplash();
  startAutoRefresh(); // фоновое обновление данных каждые 30 сек (без сброса работы)
  // фото теперь показываются по временным ссылкам: следим за появлением <img data-ph>
  // и подставляем ссылки сами, чтобы не переделывать каждое место отрисовки
  startPhotoHydration();
  // Кнопка телефона — только у операторов (раздел 15 в CLAUDE.md). Файл js/24 подключён
  // ниже, поэтому зовём по имени с проверкой: к этому моменту он уже загружен.
  try{ if(!_imp&&typeof sfBoot==='function')sfBoot(); }catch(e){ console.error('sfBoot',e); }
  // «Взаиморасчёты»: сводка читается заранее, чтобы раздел открывался сразу (stPrefetch, js/33)
  try{ if(typeof stPrefetch==='function')setTimeout(()=>{try{stPrefetch();}catch(e){}},7000); }catch(e){}
  try{ if(typeof alarmBoot==='function')alarmBoot(); }catch(e){ console.error('alarmBoot',e); }
  try{ if(typeof impBanner==='function')impBanner(); }catch(e){}
}

// ── ФОНОВОЕ АВТООБНОВЛЕНИЕ ДАННЫХ (каждые 30 сек, безопасно) ──
let _autoRefreshTimer=null;
let _rtWatchTimer=null;
let _rtVisBound=false;
function startAutoRefresh(){
  if(_autoRefreshTimer)clearInterval(_autoRefreshTimer);
  // Раз в три минуты — ДЕШЁВАЯ сверка (два запроса без строк данных), а не перекачка
  // таблиц, как было до 05.11.2026. Сами изменения доносит Realtime.
  _autoRefreshTimer=setInterval(autoRefreshTick,180000);
  // (25.12.2026) сторож свежести: отложенная перерисовка, догон «давно не сверялись» и пометка — см. rtWatchTick
  if(!_rtLastSyncAt)_rtLastSyncAt=nowMs();   // данные только что загружены
  if(_rtWatchTimer)clearInterval(_rtWatchTimer);
  _rtWatchTimer=setInterval(rtWatchTick,2000);
  startRealtime(); // мгновенные обновления
  startPresence(); // кто сейчас в системе
  // ВОЗВРАЩЕНИЕ НА ВКЛАДКУ. Телефон и ноутбук, уснув, рвут websocket молча: статус
  // канала может остаться SUBSCRIBED, а события за это время потеряны. Фоновый
  // таймер при этом не работает вовсе — canAutoRefresh выходит на document.hidden.
  // Поэтому долгое отсутствие — отдельный поводом догнать.
  if(!_rtVisBound){
    _rtVisBound=true;
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden){_rtHiddenAt=nowMs();return;}
      const away=_rtHiddenAt?nowMs()-_rtHiddenAt:0;
      _rtHiddenAt=0;
      if(away>RT_HIDDEN_CATCHUP_MS)rtCatchUp('вкладка вернулась через '+Math.round(away/60000)+' мин');
    });
  }
}

/* ── REALTIME: мгновенное обновление статусов и данных ── */
let _rtChannel=null,_rtPending=false,_rtTimer=null;

/* ── ЗДОРОВЬЕ КАНАЛА (05.11.2026) ──
   До этой правки `.subscribe()` звали БЕЗ колбэка: приложение не знало, работает
   Realtime или отвалился. Поэтому рядом стояла СЛЕПАЯ страховка — раз в три минуты
   заново скачивалась вся таблица заказов (до 51 запроса с растущим OFFSET, по работе
   базы примерно чтение таблицы целиком), и так у каждого открытого экрана 20 раз в час.

   Теперь состояние канала известно, и перекачивать данные «на всякий случай» больше
   не нужно: полная сверка идёт только когда канал реально падал или когда число строк
   в базе разошлось с памятью вкладки. */
let _rtOk=false,_rtDownSince=null,_rtSyncing=false,_lastFullSync=0,_rtHiddenAt=0,_rtCatchUpPending=null;
/* (25.12.2026) КОГДА ДАННЫЕ В ПАМЯТИ ПОСЛЕДНИЙ РАЗ СВЕРЕНЫ С БАЗОЙ, была ли ошибка в идущей сверке, ждёт ли экран
   перерисовки и когда в последний раз пробовали догнать «давно не сверялись». */
let _rtLastSyncAt=0,_rtSyncFailed=false,_rtRedrawPending=false,_rtStaleTryAt=0;
const RT_STALE_TRY_MS=300000;      // 5 минут без сверки (обычный тик — 3) — догоняем сами, не дожидаясь тика
const RT_STALE_WARN_MS=480000;     // 8 минут без сверки — говорим человеку, что экран мог устареть
const RT_FULL_RESYNC_MS=1800000;   // 30 минут — жёсткая страховка, пока нет updated_at (db/57)
const RT_DELTA_OVERLAP_MS=60000;   // перехлёст метки дельты: часы клиента и базы не совпадают до секунды
const RT_HIDDEN_CATCHUP_MS=120000; // вернулись на вкладку позже этого — догоняем
const RT_RECONCILE_DAYS=7;         // окно сверки числа строк, см. rtReconcile
const rtHealthy=()=>_rtOk&&_rtDownSince==null;
function startRealtime(){
  try{
    if(_rtChannel){sb.removeChannel(_rtChannel);_rtChannel=null;}
    _rtChannel=sb.channel('jyldam-live')
      // изменения заявок на забор
      .on('postgres_changes',{event:'*',schema:'public',table:'pickups'},payload=>applyRealtime('pickups',payload))
      // изменения заказов
      .on('postgres_changes',{event:'*',schema:'public',table:'orders'},payload=>applyRealtime('orders',payload))
      /* (26.12.2026) Подписки на inbound_orders здесь БОЛЬШЕ НЕТ. Таблицы нет в рассылке базы
         (publication supabase_realtime), а сервер в таком случае отказывает ВСЕЙ подписке канала:
         «Unable to subscribe to changes with given parameters» — и заказы с заявками тоже переставали
         приходить, хотя канал числился подключённым (SUBSCRIBED). Проверено живым запросом: с этой
         таблицей — отказ, без неё — «Subscribed to PostgreSQL». Возвращать строку ТОЛЬКО после того,
         как таблицу добавят в рассылку; обработчик applyRealtime('inbound_orders') для этого оставлен. */
      // СТАТУС КАНАЛА. Realtime историю НЕ досылает — он транслирует только то, что
      // происходит сейчас. Значит за время простоя изменения потеряны безвозвратно,
      // и единственный способ их не упустить — узнать о простое и догнать.
      .subscribe(status=>{
        if(status==='SUBSCRIBED'){
          const wasDown=_rtDownSince!=null;
          _rtOk=true;_rtDownSince=null;
          if(!_lastFullSync)_lastFullSync=nowMs();
          if(wasDown)rtCatchUp('Realtime переподключился');
          return;
        }
        // CHANNEL_ERROR, TIMED_OUT, CLOSED — события не доставляются.
        // Момент падения запоминаем ОДИН раз, чтобы повторные колбэки его не сдвигали.
        _rtOk=false;
        if(_rtDownSince==null)_rtDownSince=nowMs();
      });
  }catch(e){console.warn('realtime',e);}
}

/* Есть ли в заказах колонка updated_at (её заводит db/57). С ней «что изменилось
   после момента X» спрашивается одним дешёвым запросом. Без неё остаётся только
   полная перекачка — поэтому до выполнения db/57 страховка работает по-старому,
   но РЕДКО (RT_FULL_RESYNC_MS), а не каждые три минуты. Проверяем так же, как
   fillReady и createdByReady: по наличию поля в уже загруженной строке. */
function rtDeltaReady(){
  const o=(S.orders||[])[0];
  return !!o&&Object.prototype.hasOwnProperty.call(o,'updated_at');
}

/* Докачать изменения после метки и влить БЕЗ ДУБЛЕЙ (mergeRows сверяет по id). */
async function rtSyncDelta(){
  const since=S._deltaSince;
  if(!since)return 0;
  // Новую метку берём ДО запросов: всё, что запишут пока они идут, попадёт в
  // следующую дельту. Наоборот — потеряли бы правки, сделанные в эти секунды.
  const mark=new Date(nowMs()-RT_DELTA_OVERLAP_MS).toISOString();
  let changed=0;
  for(const t of ['orders','pickups']){
    if(!Array.isArray(S[t]))continue;
    let rows=[];
    const hf=histFilter(t,'sync');if(hf===false)continue;   // у курьера без карточек строк нет
    try{rows=await dbList(t,{order:'updated_at',asc:false,gte:{col:'updated_at',val:since},filter:hf||undefined});}
    catch(e){console.warn('rtSyncDelta',t,e&&e.message);_rtSyncFailed=true;return changed;} // метку НЕ сдвигаем
    const r=mergeRows(S[t],rows);
    changed+=r.added+r.updated;
  }
  S._deltaSince=mark;
  return changed;
}

/* Полная перекачка одной таблицы. Нужна, когда дельты нет или в базе строк больше,
   чем в памяти. С той же защитой от сбоя сети, что была в прежнем refreshForTab:
   пустой ответ при непустой памяти почти наверняка обрыв, а не «всё удалили». */
async function rtReload(table){
  try{
    const rows=await histFetch(table,'load');   // охват и окно, а не вся таблица
    if(!rows.length&&(S[table]||[]).length)return 0;
    S[table]=rows;histAfterReload();
    return 1;
  }catch(e){console.warn('rtReload',table,e&&e.message);return 0;}
}

/* Убрать из памяти строки, которых в базе больше нет.
   Удаление по updated_at поймать НЕЛЬЗЯ — удалённой строки просто не существует.
   Поэтому спрашиваем только id (сорок байт вместо всей записи) и вычищаем лишнее. */
async function rtDropDeleted(table,since){
  let rows=[];
  const hf=histFilter(table,'sync');if(hf===false)return 0;
  try{rows=await dbList(table,{select:'id',order:'created_at',asc:false,gte:{col:'created_at',val:since},filter:hf||undefined});}
  catch(e){console.warn('rtDropDeleted',table,e&&e.message);return 0;}
  if(!rows.length)return 0; // пустой ответ — скорее сбой, чем «удалили всё»
  const live=new Set(rows.map(r=>r.id));
  const arr=S[table]||[];
  let n=0;
  for(let i=arr.length-1;i>=0;i--){
    const r=arr[i];
    if(!r||!(r.created_at>=since))continue; // вне окна сверки — не наше дело
    if(!live.has(r.id)){arr.splice(i,1);n++;}
  }
  return n;
}

/* Дотянуть окно целиком и влить без дублей. Нужно, когда строк в базе больше, чем
   в памяти: значит событие Realtime потерялось. Перекачиваем ТОЛЬКО окно, а не
   таблицу — на неделю это несколько тысяч строк вместо шестидесяти. */
async function rtPullWindow(table,since){
  try{
    const hf=histFilter(table,'sync');if(hf===false)return 0;
    const rows=await dbList(table,{order:'created_at',asc:false,gte:{col:'created_at',val:since},filter:hf||undefined});
    if(!rows.length)return 0;
    const r=mergeRows(S[table],rows);
    return r.added+r.updated;
  }catch(e){console.warn('rtPullWindow',table,e&&e.message);return 0;}
}

/* ── СВЕРКА ЧИСЛА СТРОК: один запрос на таблицу, ни одной строки данных ──
   Если Realtime донёс всё, число строк в базе равно числу строк в памяти:
   добавленный кем-то заказ пришёл событием и уже лежит. Меньше в базе — что-то
   удалили, пока мы не слышали; больше — потеряли событие о добавлении.

   СРАВНИВАЕМ НЕ ВСЮ ТАБЛИЦУ, А ОКНО ПОСЛЕДНИХ ДНЕЙ, и это не осторожность, а
   необходимость: в памяти лежит максимум DBLIST_MAX_ROWS строк (предохранитель
   dbList), а заказов в базе уже больше — равенства не было бы НИКОГДА, и проверка
   молча не делала бы ничего. Первая версия так и работала: на 60 000 заказов она
   не ловила ни удалений, ни пропущенных добавлений. Окно же целиком лежит внутри
   загруженной части, поэтому сравнивается честно.

   СРАВНИВАЕМ С ДЛИНОЙ, А НЕ С ПРОШЛЫМ СЧЁТЧИКОМ: иначе каждый новый заказ, честно
   доставленный Realtime, выглядел бы расхождением и запускал перекачку.

   ЧЕГО ОКНО НЕ ЛОВИТ: удаление заказа старше RT_RECONCILE_DAYS, случившееся пока
   канал молчал. Такое правится перезагрузкой страницы; расширять окно незачем —
   починка тянет окно целиком, а это уже тысячи строк. */
async function rtReconcile(){
  if(!S._heavyLoaded)return 0;
  const since=new Date(nowMs()-RT_RECONCILE_DAYS*86400000).toISOString();
  let changed=0;
  for(const t of ['orders','pickups']){
    const arr=S[t];
    if(!Array.isArray(arr))continue;
    const hf=histFilter(t,'sync');if(hf===false)continue;
    const cnt=await dbCount(t,{gte:{col:'created_at',val:since},filter:hf||undefined});
    if(cnt==null){_rtSyncFailed=true;continue;}   // не смогли спросить — выводов не делаем
    let mine=0;
    for(const r of arr)if(r&&r.created_at>=since)mine++;
    if(cnt===mine)continue;             // сходится
    changed+=cnt<mine?await rtDropDeleted(t,since):await rtPullWindow(t,since);
  }
  return changed;
}

/* Перерисовка с сохранением прокрутки — только если человек сейчас не работает. */
function rtRedraw(){
  // (25.12.2026) человек занят — не теряем перерисовку, а откладываем: её выполнит rtWatchTick, когда он освободится
  if(!canAutoRefresh()){_rtRedrawPending=true;return;}
  _rtRedrawPending=false;
  const sx=window.scrollX,sy=window.scrollY;
  try{render();}catch(e){console.error('rtRedraw',e);}
  requestAnimationFrame(()=>{try{window.scrollTo(sx,sy);}catch(e){}});
}

/* Догнать пропущенное: после переподключения канала или возвращения на вкладку. */
async function rtCatchUp(reason){
  // ДОГОН НЕ ОТБРАСЫВАЕМ, А СТАВИМ В ОЧЕРЕДЬ. Канал может переподключиться ровно
  // во время сверки; раньше такой догон просто терялся, а вместе с ним — изменения
  // за время простоя, и на экране оставались неполные данные до следующего тика.
  if(_rtSyncing){_rtCatchUpPending=reason;return;}
  /* ПОКА ОТКРЫТА КАРТОЧКА — НЕ ТРОГАЕМ ДАННЫЕ ВОВСЕ. `mergeRows` кладёт свежие строки
     `Object.assign` в ТЕ ЖЕ объекты, с которыми сейчас работает открытая карточка, а
     читает их запрос, который шёл несколько секунд. Фото, сохранённое за это время,
     затиралось снимком, снятым ДО него: на экране миниатюра есть, в памяти её уже нет.
     Так и выглядела жалоба заборщика 06.11.2026 — «пачкой не грузит, пишет, что фото
     уже добавлено, хотя ячейки пустые».

     Раньше этой беды не было по случайности: `refreshForTab` заменял весь массив
     новыми объектами, а карточка держала ссылки на старые и правок не теряла.

     Откладываем, а не отменяем: причина запоминается и догон случится на следующем
     тике, когда человек закроет карточку. */
  /* (25.12.2026) Условие — canAutoMerge, а не canAutoRefresh. Раньше догон откладывался и тогда, когда курсор просто
     стоял в поле поиска или был открыт фильтр: оформитель со вставленным списком номеров больше часа видел заказы,
     давно принятые складом, «не принятыми». Карточку по-прежнему не трогаем; экран рисует rtRedraw, когда можно. */
  if(!canAutoMerge()){_rtCatchUpPending=reason;return;}
  _rtSyncing=true;_rtSyncFailed=false;
  try{
    console.log('[sync] догоняем:',reason);
    let changed=0;
    if(rtDeltaReady()){
      changed+=await rtSyncDelta();
      changed+=await rtReconcile(); // удаления дельтой не видны
      _lastFullSync=nowMs();
    }else{
      /* БЕЗ `db/57` ДОГОН НЕ ИМЕЕТ ПРАВА ПЕРЕКАЧИВАТЬ ТАБЛИЦЫ КАЖДЫЙ РАЗ.
         Поводов для догона три, и два из них частые: возвращение на вкладку (чаще
         двух минут отсутствия) и переподключение канала. Полная перекачка — это
         полсотни запросов и все заказы разом; человек, который ходит между CRM и
         WhatsApp, получал её по десятку раз за смену, причём ровно в тот момент,
         когда вернулся работать. Жалоба «сегодня всё долго грузится» (06.11.2026) —
         про это.

         Поэтому дорогой путь идёт НЕ ЧАЩЕ `RT_FULL_RESYNC_MS`, как в тике, а в
         остальных случаях хватает сверки окна: она ловит и новые строки, и
         удалённые, и стоит двух запросов `head:true`. Пропущенной остаётся только
         ПРАВКА старой строки — её без `updated_at` по числу строк не увидеть, и
         ровно для этого и нужен `db/57`. */
      changed+=await rtReconcile();
      if(nowMs()-_lastFullSync>RT_FULL_RESYNC_MS){
        changed+=await rtReload('orders');
        changed+=await rtReload('pickups');
        _lastFullSync=nowMs();
      }
    }
    if(!_rtSyncFailed)_rtLastSyncAt=nowMs();
    if(changed)rtRedraw();
  }catch(e){console.error('rtCatchUp',e);}
  finally{_rtSyncing=false;rtRunPendingCatchUp();}
}

/* ── КНОПКА «ОБНОВИТЬ» ──
   Её жмут именно тогда, когда подозревают, что экран устарел, поэтому молчать
   нельзя: раньше она звала refreshForTab, а тот перекачивал таблицы целиком.
   Теперь делает то же, что догон после переподключения — дельту и сверку окна, —
   но НЕ перерисовывает сам: вызывающий рисует своим drawOrders/drawPickups.
   Возвращает число изменённых строк, чтобы кнопка могла сказать честно. */
async function rtManualRefresh(){
  if(_rtSyncing)return 0;
  _rtSyncing=true;_rtSyncFailed=false;
  try{
    let changed=0;
    if(rtDeltaReady()){
      changed+=await rtSyncDelta();
      changed+=await rtReconcile();
    }else{
      changed+=await rtReload('orders');
      changed+=await rtReload('pickups');
    }
    _lastFullSync=nowMs();
    if(!_rtSyncFailed){_rtLastSyncAt=nowMs();_rtRedrawPending=false;rtStaleBadge(false);}
    return changed;
  }catch(e){console.error('rtManualRefresh',e);return 0;}
  finally{_rtSyncing=false;rtRunPendingCatchUp();}
}

/* Отложенный догон: канал переподключился, пока шла сверка. */
function rtRunPendingCatchUp(){
  if(!_rtCatchUpPending)return;
  const reason=_rtCatchUpPending;
  _rtCatchUpPending=null;
  rtCatchUp(reason);
}

/* Дешёвая периодическая проверка — то, что заменило перекачку таблиц. */
async function rtIntegrityCheck(){
  if(_rtSyncing)return;
  // Человек работает в карточке — ничего не сверяем и не сливаем (см. rtCatchUp). Проверка повторится
  // на следующем тике, через три минуты. Печатает в поиске — сверяем (25.12.2026, canAutoMerge).
  if(!canAutoMerge())return;
  // Накопившийся догон выполняем первым: он мог не состояться как раз из-за открытой
  // карточки, и без этого остался бы висеть до перезагрузки страницы.
  if(_rtCatchUpPending){const r=_rtCatchUpPending;_rtCatchUpPending=null;await rtCatchUp(r);return;}
  if(!rtHealthy()){await rtCatchUp('Realtime не на связи');return;}
  _rtSyncing=true;_rtSyncFailed=false;
  try{
    let changed=0;
    const delta=rtDeltaReady();
    if(delta)changed+=await rtSyncDelta();
    changed+=await rtReconcile();
    // Без updated_at пропущенную ПРАВКУ по счётчику не увидеть (число строк не
    // меняется), поэтому раз в полчаса всё-таки перекачиваем. С db/57 эта ветка
    // не нужна: дельта ловит правки каждый тик и почти ничего не стоит.
    if(!delta&&nowMs()-_lastFullSync>RT_FULL_RESYNC_MS){
      changed+=await rtReload('orders');
      changed+=await rtReload('pickups');
      _lastFullSync=nowMs();
    }
    if(!_rtSyncFailed)_rtLastSyncAt=nowMs();
    if(changed)rtRedraw();
  }catch(e){console.error('rtIntegrityCheck',e);}
  finally{_rtSyncing=false;rtRunPendingCatchUp();}
}
/* ── КТО СЕЙЧАС В СИСТЕМЕ ──
   Presence у Supabase Realtime: каждая открытая вкладка сообщает в канал, кто за
   ней сидит, и все остальные это видят. Базы это не касается вовсе — ни записи,
   ни чтения; список живёт в самом соединении.

   КАНАЛ ОТДЕЛЬНЫЙ, и это важно. Через `jyldam-live` всем прилетают изменения
   заказов и заявок; если подцепить presence туда и ошибиться, вместе с зелёными
   точками отвалится живое обновление заказов. Здесь сломается — пропадут только
   точки. Лишнего соединения это не создаёт: все каналы идут через один сокет.

   ЧЕГО PRESENCE НЕ ЗНАЕТ: он показывает, у кого ОТКРЫТА CRM, а не кто работает.
   Вкладка, забытая на ночь, считается «онлайн». Поэтому рядом всегда показываем
   время последнего действия — вместе это читается честно. */
let _presenceChannel=null;
S.online={};  // id сотрудника → { name, since }
function startPresence(){
  try{
    if(_presenceChannel){sb.removeChannel(_presenceChannel);_presenceChannel=null;}
    const me=S.me&&S.me.id;if(!me)return;
    _presenceChannel=sb.channel('jyldam-presence',{config:{presence:{key:me}}});
    const sync=()=>{
      const state=_presenceChannel.presenceState()||{};
      const next={};
      Object.keys(state).forEach(id=>{
        const first=(state[id]||[])[0]||{};
        next[id]={name:first.name||'',since:first.since||null};
      });
      // Перерисовываем, только если список реально изменился: presence шлёт
      // обновление на каждый вход и выход, и без этой проверки экран дёргался бы
      // под руками у того, кто в этот момент работает.
      const same=Object.keys(next).length===Object.keys(S.online).length
        && Object.keys(next).every(id=>S.online[id]);
      S.online=next;
      if(!same&&(S.tab==='filling'||S.tab==='users'))scheduleRtRender('presence');
    };
    _presenceChannel
      .on('presence',{event:'sync'},sync)
      .subscribe(async status=>{
        if(status!=='SUBSCRIBED')return;
        await _presenceChannel.track({name:(S.me&&(S.me.full_name||S.me.email))||'',since:new Date().toISOString()});
      });
  }catch(e){console.warn('presence',e);}
}
// Онлайн ли сотрудник. Без presence (канал не поднялся) — false, а не «неизвестно»:
// лучше не показать точку, чем показать её ошибочно.
const isOnline=id=>!!(id&&S.online&&S.online[id]);
const onlineCount=()=>Object.keys(S.online||{}).length;

// применяем изменение из базы к данным в памяти
const RT_TABLE_ARR={pickups:'pickups',orders:'orders',inbound_orders:'inbound_orders'};
function applyRealtime(table,payload){
  try{
    const key=RT_TABLE_ARR[table]||table;
    // Заказы партнёров (KET) грузятся лениво — только при открытии модуля. Если массива
    // ещё нет, НЕЛЬЗЯ создавать его здесь: модуль проверяет именно `if(!S.inbound_orders)`,
    // чтобы понять, нужна ли первая загрузка. Один прилетевший заказ делал массив непустым,
    // первая загрузка не срабатывала, и модуль показывал вместо списка пару случайных строк.
    if(key==='inbound_orders'&&!S[key])return;
    if(!S[key])S[key]=[];
    const arr=S[key];
    const row=payload.new||payload.old;
    if(!row||!row.id)return;
    // Курьеру чужие заявки и заказы в память не кладём (js/29-istoriya.js). Если строка
    // перестала быть его — заявку переназначили — убираем её из памяти.
    if(payload.eventType!=='DELETE'&&(key==='orders'||key==='pickups')&&!histAccepts(key,row)){
      const gi=arr.findIndex(x=>x.id===row.id);if(gi>=0){arr.splice(gi,1);scheduleRtRender(table);}
      return;
    }
    if(payload.eventType==='INSERT'){
      /* (12.12.2026) Новый заказ Fullfilment в открытую СТРАНИЦУ не кладём. Страница отобрана базой — фильтрами
         сотрудника, типом доставки, порядком по статусу курьера — и новый заказ вставал первой строкой, даже
         когда под отбор не подходил (почтовый у того, кому открыты только курьерские), а список на 500 строк
         из-за него перерисовывался целиком. Он появится при обновлении списка или смене фильтра. Когда в памяти
         вся история (отбор идёт в браузере), заказ добавляется, как раньше. */
      if(key==='inbound_orders'&&!S.inbound_full_loaded)return;
      if(!arr.find(x=>x.id===row.id)){
        arr.unshift(row);
        if(table==='pickups')notifyNewPickup(row); // новая заявка — звук + уведомление
      }
    }else if(payload.eventType==='UPDATE'){
      const i=arr.findIndex(x=>x.id===row.id);
      // В «CPA трафике» в памяти лежит одна страница. Правка заказа, которого на ней нет,
      // раньше докладывала его в память — и он появлялся в списке не на своём месте. С ночным
      // сбросом статусов (db/100) так в открытую вкладку съезжались бы тысячи заказов.
      if(i>=0){
        /* (12.12.2026) Fullfilment: если в строке не изменилось ничего из того, что видно на экране
           (синхронизация с KET и приём заказов переписывают служебные поля), список не перерисовываем. */
        const same=key==='inbound_orders'&&rtInbSame(arr[i],row);
        Object.assign(arr[i],row);
        if(same)return;
        // изменился один заказ — перерисовываем одну его строку, а не весь список (inbRtRowPatch, js/15)
        if(key==='inbound_orders'&&typeof inbRtRowPatch==='function'&&inbRtRowPatch(row.id))return;
      }
      else if(key!=='inbound_orders'||S.inbound_full_loaded)arr.unshift(row);
      /* (12.12.2026) Правка заказа Fullfilment, которого НЕТ на странице сотрудника, в памяти ничего не
         меняет — и перерисовывать нечего. Раньше любое изменение любого из девяноста тысяч заказов
         (статусы ставят курьеры, операторы, синхронизация с KET, роботы) перерисовывало открытый список
         целиком, до раза в четыре секунды: страница на 500 строк от этого «зависала», а список статуса,
         открытый в ячейке, закрывался под рукой. */
      else return;
    }else if(payload.eventType==='DELETE'){
      const i=arr.findIndex(x=>x.id===row.id);
      if(i>=0)arr.splice(i,1);
    }
    scheduleRtRender(table);
  }catch(e){console.warn('applyRealtime',e);}
}
// звук + всплывающее уведомление при новой заявке на забор (в т.ч. от партнёра из личного кабинета) —
// коротко пикает через Web Audio (без внешних файлов) и, если разрешение на уведомления браузера уже
// выдано, показывает системный тост поверх остальных окон/вкладок
// один общий аудио-контекст на всё приложение (создаём один раз, не на каждый сигнал) +
// «разблокируем» его первым же кликом/тапом пользователя — иначе браузер молча блокирует звук,
// пока не было явного взаимодействия со страницей
let _audioCtx=null;
function getAudioCtx(){
  if(!_audioCtx){try{_audioCtx=new (window.AudioContext||window.webkitAudioContext)();}catch(e){}}
  return _audioCtx;
}
['click','touchstart','keydown'].forEach(ev=>document.addEventListener(ev,()=>{
  const ctx=getAudioCtx();if(ctx&&ctx.state==='suspended')ctx.resume().catch(()=>{});
},{passive:true}));
function notifyNewPickup(p){
  if(!S.me||!can('pickups','view'))return; // не мешаем тем, у кого нет доступа к заявкам
  try{
    const ctx=getAudioCtx();
    if(ctx){
      const play=()=>{
        const beep=(freq,start,dur)=>{
          const o=ctx.createOscillator(),g=ctx.createGain();
          o.type='sine';o.frequency.value=freq;o.connect(g);g.connect(ctx.destination);
          g.gain.setValueAtTime(0.0001,ctx.currentTime+start);
          g.gain.exponentialRampToValueAtTime(0.25,ctx.currentTime+start+0.02);
          g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+start+dur);
          o.start(ctx.currentTime+start);o.stop(ctx.currentTime+start+dur+0.02);
        };
        beep(880,0,0.14);beep(1180,0.16,0.18);
      };
      if(ctx.state==='suspended')ctx.resume().then(play).catch(()=>{}); // без хотя бы одного клика по странице раньше браузер это всё равно не пропустит
      else play();
    }
  }catch(e){}
  const title=`📝 Новая заявка: ${p.name||'без названия'}`;
  toast(title);
  if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
    try{new Notification(title,{body:p.address||'',icon:'',tag:'pickup-'+p.id});}catch(e){}
  }
}
/* Изменилось ли в заказе Fullfilment что-то, кроме служебных полей (их на экране нет). Сравниваем только
   поля, пришедшие в событии; при любом сомнении отвечаем «изменилось» — тогда список перерисуется, как раньше. */
const RT_INB_QUIET={updated_at:1,raw:1,ket_price_last:1,ket_total_last:1,ket_dd_last:1,ket_cur_last:1,ket_chk_last:1,ket_ctl_last:1,ket_send_last:1,ket_sender_last:1,ket_admin:1,ket_operator:1,ket_courier:1,sum_before_zero:1};
function rtInbSame(old,row){
  try{
    for(const k in row){
      if(RT_INB_QUIET[k])continue;
      const a=old[k],b=row[k];
      if(a===b||(a==null&&b==null))continue;
      if(a!=null&&b!=null&&typeof a==='object'&&typeof b==='object'){if(JSON.stringify(a)===JSON.stringify(b))continue;return false;}
      // число и его запись строкой, отметки времени в разной записи — одно и то же значение
      if(a!=null&&b!=null&&String(a)===String(b))continue;
      if(typeof a==='string'&&typeof b==='string'&&a.length>18&&b.length>18&&a[4]==='-'&&b[4]==='-'){const ta=Date.parse(a),tb=Date.parse(b);if(ta===tb&&!isNaN(ta))continue;}
      return false;
    }
    return true;
  }catch(e){return false;}
}
// перерисовка с небольшой задержкой (чтобы не дёргать экран при пачке изменений)
let _rtInboundTimer=null,_rtInboundLastRun=0;
function scheduleRtRender(table){
  // заказы КЕТ прилетают ОЧЕНЬ часто (могут идти почти каждую секунду непрерывно) — если тут
  // использовать обычный сброс таймера (debounce), а поток заказов не прерывается, обновление
  // экрана может не сработать вообще никогда (таймер бы постоянно сбрасывался). Поэтому для этой
  // таблицы — throttle: гарантированно не чаще раза в 4 секунды, но и не реже.
  if(table==='inbound_orders'){
    // Данные KET видны ТОЛЬКО в своём модуле — ни счётчика в меню, ни на дашборде у них нет.
    // Раньше поток заказов от KET (он может идти почти непрерывно) перерисовывал текущий
    // экран каждые 4 секунды, какой бы модуль ни был открыт: список дёргался, прокрутка
    // сбрасывалась. В памяти данные уже обновлены выше — этого достаточно.
    if(S.tab!=='ket_orders')return;
    if(_rtInboundTimer)return; // уже запланировано — просто ждём
    const wait=Math.max(0,4000-(Date.now()-_rtInboundLastRun));
    _rtInboundTimer=setTimeout(()=>{
      _rtInboundTimer=null;_rtInboundLastRun=Date.now();
      if(!canAutoRefresh())return;
      try{render();buildNav({skipTabFix:true});}catch(e){}
    },wait);
    return;
  }
  if(_rtTimer)clearTimeout(_rtTimer);
  _rtTimer=setTimeout(()=>{
    _rtTimer=null;
    if(!canAutoRefresh()){_rtRedrawPending=true;return;} // пользователь занят — не мешаем, обновим позже (rtWatchTick)
    try{render();buildNav({skipTabFix:true});}catch(e){}
  },400);
}
// можно ли сейчас обновлять — НЕ обновляем, если пользователь работает
let _lastScrollAt=0;
window.addEventListener('scroll',()=>{_lastScrollAt=Date.now();},{passive:true});
function canAutoRefresh(){
  // открыта любая модалка/карточка — не трогаем (чтобы не сбросить ввод)
  if(document.querySelector('.overlay'))return false;
  // открыт попап фильтра по столбцу (Заказы партнёров) — не трогаем, даже если фокус вдруг
  // не на поле ввода (иначе фоновое обновление тихо ломает попап посреди работы с ним)
  if(document.querySelector('.inb-col-filter-pop'))return false;
  // пользователь печатает/выбирает в каком-то поле — не трогаем
  const a=document.activeElement;
  if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))return false;
  // пользователь активно листает (скроллил менее 3 сек назад) — не дёргаем
  if(Date.now()-_lastScrollAt<3000)return false;
  // вкладка браузера не активна — нет смысла (обновим, когда вернётся)
  if(document.hidden)return false;
  // на экране входа — не обновляем
  if($('loginScreen')&&$('loginScreen').style.display!=='none')return false;
  return true;
}
/* (25.12.2026) МОЖНО ЛИ ВЛИВАТЬ СВЕЖИЕ ДАННЫЕ В ПАМЯТЬ — условие мягче, чем canAutoRefresh (можно ли РИСОВАТЬ).
   Жалоба оформителя: «у склада в сортировке одно количество, у меня другое». Он работал со вставленным в поиск
   списком номеров, курсор стоял в поле — и сверка с базой не шла вовсе, экран отстал от склада на полтора часа.
   Печатать в поиске или держать открытым фильтр данным не мешает: слияние экран не трогает.
   Не вливаем: при открытой карточке или окне (правка в ней затёрлась бы снимком, снятым до сохранения, см.
   rtCatchUp), при вводе в ячейке таблицы, в списке или многострочном поле, в скрытой вкладке и на экране входа. */
function canAutoMerge(){
  if(document.querySelector('.overlay'))return false;
  if(document.hidden)return false;
  if($('loginScreen')&&$('loginScreen').style.display!=='none')return false;
  const a=document.activeElement;
  if(a&&/^(TEXTAREA|SELECT)$/.test(a.tagName))return false;
  if(a&&a.tagName==='INPUT'&&a.closest&&a.closest('td,th'))return false;
  return true;
}
/* Пометка «экран мог устареть». Появляется, когда сверка с базой не проходила дольше RT_STALE_WARN_MS —
   пропала связь или человек долго сидел в окне. Кнопка сверяет сразу; получилось — пометка уходит. */
function rtStaleBadge(show){
  let el=document.getElementById('rtStale');
  if(!show){if(el)el.remove();return;}
  const d=new Date(_rtLastSyncAt-_serverSkewMs);
  const hm=String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0');
  if(!el){
    el=document.createElement('div');el.id='rtStale';el.className='rt-stale';
    el.innerHTML='<span></span><button type="button">Обновить</button>';
    document.body.appendChild(el);
    el.querySelector('button').onclick=async()=>{
      const b=el.querySelector('button');b.disabled=true;b.textContent='…';
      try{
        await rtManualRefresh();
        if(nowMs()-_rtLastSyncAt<60000){
          try{await refreshForTab(S.tab);}catch(e){}
          try{render();}catch(e){}
          toast('Обновлено');
        }else toast('Не удалось обновить — проверьте интернет');
      }finally{if(b.isConnected){b.disabled=false;b.textContent='Обновить';}}
    };
  }
  const t='Данные могли устареть: последняя сверка в '+hm;
  const sp=el.querySelector('span');if(sp.textContent!==t)sp.textContent=t;
}
/* Сторож свежести, раз в 2 секунды, без запросов к базе:
   — рисует отложенное, как только человек освободился (раньше такая перерисовка терялась);
   — если сверки не было дольше RT_STALE_TRY_MS (тик пропущен: ноутбук спал, шла долгая работа в окне) — догоняет
     сам, не чаще раза в минуту;
   — показывает и убирает пометку. Поверх открытой карточки не показываем: там не до неё. */
function rtWatchTick(){
  try{
    if(!S.me||!_rtLastSyncAt||document.hidden)return;
    if($('loginScreen')&&$('loginScreen').style.display!=='none'){rtStaleBadge(false);return;}
    if(_rtRedrawPending&&canAutoRefresh())rtRedraw();
    const stale=nowMs()-_rtLastSyncAt;
    if(stale>RT_STALE_TRY_MS&&!_rtSyncing&&canAutoMerge()&&nowMs()-_rtStaleTryAt>60000){
      _rtStaleTryAt=nowMs();rtCatchUp('давно не сверялись');
    }
    rtStaleBadge(stale>RT_STALE_WARN_MS&&!_rtSyncing&&!document.querySelector('.overlay'));
  }catch(e){}
}
async function autoRefreshTick(){
  if(!canAutoMerge())return; // открыта карточка или вкладка скрыта — пропускаем цикл
  try{
    // 1. Заказы и заявки: проверка целостности, а не перекачка. Идёт и когда человек печатает в поиске.
    await rtIntegrityCheck();
    if(!canAutoRefresh())return; // печатает или листает — данные догнали, экран не трогаем
    // 2. Справочники текущего экрана — мелкие таблицы, их перезагрузка дешёвая.
    const sx=window.scrollX, sy=window.scrollY;
    await refreshForTab(S.tab);
    if(canAutoRefresh()){
      render();
      requestAnimationFrame(()=>{try{window.scrollTo(sx,sy);}catch(e){}});
    }
  }catch(e){console.error('autoRefresh',e);}
}

/* ---------- ХЕЛПЕРЫ ИМЁН ---------- */
const cityName=id=>(S.cities.find(c=>c.id===id)||{}).name||'—';
const districtName=id=>(S.districts.find(d=>d.id===id)||{}).name||'—';
/* РАЙОНЫ ДВУХ ВИДОВ (16.12.2026, просьба владельца): районы заборов (districts.kind='pickup' —
   «Верхний / Нижний район», «Левый / Правый берег») — для заявок, партнёров и курьеров-заборщиков;
   районы Fullfilment ('cpa' — настоящие названия районов) — для заказов Fullfilment.
   keepId — уже выбранный район остаётся в списке, даже если он другого вида. */
function districtsOf(kind,cityId,keepId){
  const all=S.districts||[];const known=all.some(d=>d.kind);
  return all.filter(d=>(!cityId||d.city_id===cityId)&&(d.id===keepId||!known||(kind==='pickup'?d.kind==='pickup':d.kind!=='pickup')));
}
const courierName=id=>(S.couriers.find(c=>c.id===id)||{}).fio||'—';
const orderCourierName=id=>(S.order_couriers.find(c=>c.id===id)||{}).fio||'—';
const salesName=id=>(S.sales.find(s=>s.id===id)||{}).fio||'—';
const processorName=id=>(S.processors.find(s=>s.id===id)||{}).fio||'—';
const deliveryName=id=>(S.delivery.find(d=>d.id===id)||{}).name||'—';
const postIpName=id=>(S.post_ips.find(d=>d.id===id)||{}).name||'—';
const courierCityName=id=>(S.courier_cities.find(c=>c.id===id)||{}).name||'—';
const partnerName=id=>(S.partners.find(p=>p.id===id)||{}).name||'—';
// плашка города с нейтральным цветом для Алматы/Астаны
function cityPill(cityId){
  const nm=cityName(cityId);
  let cls='gold';
  if(/алмат/i.test(nm))cls='city-almaty';
  else if(/астан|нур-?султан|нур\s*султан/i.test(nm))cls='city-astana';
  return `<span class="pill ${cls}">${esc(nm)}</span>`;
}
const statusObj=id=>S.statuses.find(s=>s.id===id)||null;
// статус означает «собрано/забрано»: по слову в названии
function isCollectedStatus(id){const s=statusObj(id);if(!s)return false;return /забра|забро|собра|готов/i.test(s.name||'');}
/* ПОРЯДОК ЗАЯВОК ПО СТАТУСУ (19.10.2026). Просьба владельца: «отмена в самом низу, потом
   забрал посылки, потом новая, а в самом верху в пути».

   Узнаём статус ПО НАЗВАНИЮ, а не по id: справочник статусов ведут руками в «Настройках»,
   id там у каждого проекта свои, а названия люди пишут понятные. Тот же приём, что в
   `isCollectedStatus` выше и в фильтре типов доставки.

   НЕИЗВЕСТНЫЙ СТАТУС встаёт в середину (2), а не наверх и не вниз: заведут завтра
   «Перенесено на завтра» — и оно не должно ни прыгнуть на первое место, ни уехать к
   отменённым. Наверх и вниз попадают только те, про кого сказано явно. */
const PICKUP_STATUS_RANK=[
  [/в\s*пут|в\s*дорог|еду|выехал|выезжа/i, 0],   // самое срочное — сверху
  [/нова|новый|создан/i,                   1],
  [/перенос|перенес/i,                     2],   // перенесённый забор остаётся в рабочей середине
  [/забра|забро|собра|получ/i,             3],
  [/отмен|отказ|аннул/i,                   4],   // в самый низ
];
function pickupStatusRank(id){
  const nm=((statusObj(id)||{}).name||'').trim();
  if(!nm)return 2;                                  // статус не выбран — туда же, в середину
  for(const [re,rank] of PICKUP_STATUS_RANK)if(re.test(nm))return rank;
  return 2;
}
const isCourierDelivery=id=>{const d=S.delivery.find(x=>x.id===id);return d?/курьер/i.test(d.name):false;};
function statusBadge(id){const s=statusObj(id);if(!s)return '<span style="color:var(--muted)">—</span>';
  return `<span class="pill" style="color:${s.color};background:${s.color}1a;border-color:${s.color}55">${esc(s.name)}</span>`;}
// статусы ЗАКАЗА (отдельный справочник)
const orderStatusObj=id=>S.orderStatuses.find(s=>s.id===id)||null;
function orderStatusBadge(id){const s=orderStatusObj(id);if(!s)return '<span style="color:var(--muted)">—</span>';
  return `<span class="pill" style="color:${s.color};background:${s.color}1a;border-color:${s.color}55">${esc(s.name)}</span>`;}
// статус заказа по умолчанию — «Получено от отправителя» (первый в списке)
function defaultOrderStatusId(){
  const byName=S.orderStatuses.find(s=>/получено от отправител/i.test(s.name||''));
  return byName?byName.id:(S.orderStatuses[0]?S.orderStatuses[0].id:null);
}
// статус заявки по умолчанию — «Новый» (или первый в справочнике)
function defaultPickupStatusId(){
  const byName=S.statuses.find(s=>/нов/i.test(s.name||''));
  return byName?byName.id:(S.statuses[0]?S.statuses[0].id:null);
}
function fmtDate(d){if(!d)return '—';const p=String(d).slice(0,10).split('-');if(p.length<3)return d;return `${p[2]}.${p[1]}.${p[0]}`;}
function fmtDateTime(ts){if(!ts)return '';const d=new Date(ts);const p=n=>String(n).padStart(2,'0');
  return `${p(d.getDate())}.${p(d.getMonth()+1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;}

/* ---------- ПРАВА ДОСТУПА ---------- */
// can(module, action): module ∈ pickups|orders|directories|users; action ∈ view|create|edit|delete
function can(mod,act){
  if(isAdminBase())return true; // админу всегда доступно всё — даже если под новый модуль ещё не
  // сохранены явные права в «Роли и права» (иначе кнопки создания/редактирования в свежедобавленных
  // модулях могли не показываться даже у самого администратора)
  if(!S.myPerms)return false;
  const m=S.myPerms[mod];
  if(m&&m[act])return true;
  // доставщик, который работает и заборщиком: права на заборы — как у роли заборщика
  if(mod==='pickups'&&courierAlsoPickup())return courierPickupPerm(act);
  return false;
}
/* КУРЬЕР — И ДОСТАВЩИК, И ЗАБОРЩИК (просьба владельца 07.12.2026). Роль у сотрудника одна, и у
   доставщика права на заборы нет: пункт «Мои заборы» ему не показывался, хотя заявки назначались
   на его карточку заборщика. Теперь курьер, к аккаунту которого привязана карточка из справочника
   «Курьеры» (заборщики, `couriers.account_id`), получает на заборы те же права, что роль заборщика, —
   и «Мои заборы» встают в меню рядом с «Моими доставками». Отдельной настройки нет: привязали
   карточку заборщика к аккаунту доставщика — он работает в обоих кабинетах. */
function courierAlsoPickup(){
  if(!S.me||!isCourierBase())return false;
  return (S.couriers||[]).some(c=>c.account_id===S.me.id);
}
function courierPickupPerm(act){
  const r=(S.roles||[]).find(x=>x.base_type==='courier'&&/заборщ/i.test(x.name||'')&&x.perms&&x.perms.pickups);
  const p=r?r.perms.pickups:{view:true,create:true};
  return !!(p&&p[act]);
}
/* ПРАВА НА ЗАКАЗЫ С УЧЁТОМ РАЗДЕЛА. В «Барахолке» они берутся из ЕЁ модуля, а не из
   «Заказов заборов»: это отдельная ветка бизнеса (раздел 5f), и право на заказы заборов
   её менеджеру не выдают — иначе он увидел бы чужой раздел целиком.
   Без этой проверки выходило молча и необъяснимо: раздел в меню есть, список виден,
   «Загрузить из Excel» (там право `baraholka`) работает, а «＋ Создать заказ» не
   показывается вовсе и любая карточка открывается только на просмотр — потому что и
   кнопка, и сама карточка висели на can('orders', …).
   Аргумент `bar` нужен там, где раздел известен точнее, чем по текущей вкладке:
   карточку заказа открывают и из «Заполнения», и из поиска дублей. */
function canOrder(act,bar){
  if(can('orders',act))return true;
  const inBar=(bar===undefined)
    ?(typeof ordersMode!=='undefined'&&ordersMode==='baraholka')
    :!!bar;
  return inBar&&can('baraholka',act);
}
// проверка доступа к модулю меню. Если для модуля заданы явные права — используем их,
// иначе фолбэк на базовое право (обратная совместимость со старыми ролями).
function canMod(key){
  if(!S.myPerms)return false;
  // если админ — всё доступно
  if(isAdminBase())return true;
  // явное право на модуль (новые модули). settings хранится как directories
  const permKey=key==='settings'?'directories':key;
  if(S.myPerms[permKey]&&typeof S.myPerms[permKey].view!=='undefined')return !!S.myPerms[permKey].view;
  // фолбэк: старая привязка модулей к базовым правам
  const fb={dashboard:'orders',pickups:'pickups',orders:'orders',courier:'orders',mail:'orders',
    baraholka:null,whatsapp:null,greenapi:null,telephony:null,settlements:null,sales:null,
    intercity:null,cash:null,sorting:null,filling:null,finance:null,calc:null,partners:'directories',history:null,notify:'orders',
    users:'users',settings:'directories'};
  const base=fb[key];
  if(base===null)return isAdminBase(); // модули, что были только для админа
  if(base)return can(base,'view');
  return false;
}
// базовый тип роли — для серверной логики и правила "вижу только своё"
const isAdminBase=()=>S.myBaseType==='admin';
const isCourierBase=()=>S.myBaseType==='courier';
// Доставщик — курьер с личным номером, и это не заборщик. Номер теперь есть и у заборщика
// (внутренний телефон 2000 + номер), поэтому одного номера мало: иначе заборщик
// открывал бы «Мои доставки» вместо своих заборов.
function isOrderDeliverer(p){
  p=p||S.me;
  if(!p||p.courier_no==null||p.courier_no==='')return false;
  if(p.courier_kind==='pickup')return false;
  if(p.courier_kind==='order')return true;
  const r=(S.roles||[]).find(x=>x.id===p.role_id);
  return !/заборщ/i.test((r&&r.name)||'');
}
// совместимость со старым кодом:
const isAdmin=()=>isAdminBase();
const isCourier=()=>isCourierBase();
const isStaff=()=>!isCourierBase();   // admin или staff — «персонал»
const isManager=()=>S.myBaseType==='staff';
// id записей курьера, привязанных к текущему пользователю
const myPickupCourierIds=()=>S.couriers.filter(c=>c.account_id===S.me.id).map(c=>c.id);
const myOrderCourierIds=()=>S.order_couriers.filter(c=>c.account_id===S.me.id).map(c=>c.id);

/* ---------- PHONE ---------- */
/* ГОДЕН ЛИ НОМЕР ДЛЯ ОТПРАВКИ В KET. Отдаёт '' вместо причины, когда годен.
   Стоит отдельно от phoneStored потому, что тот ПРИВОДИТ номер и обязан это делать
   молча: он работает в показе, в ссылках и в полях ввода, где обрезать лишнее —
   норма. А для KET обрезать нельзя: метода обновления у них нет, и номер с
   добавочным («+7 747 833 24 87 доб 101», 14 цифр) приведение превратило бы в
   правдоподобные, но ЧУЖИЕ 11 знаков — дозвониться по такому уже нельзя, а
   переделать нечем. Поэтому цифр должно быть ровно 10 или 11.

   Чего отличить НЕЛЬЗЯ: усечённый одиннадцатизначный от честного
   десятизначного. «7747833248» — это и обрезанный «7747833248|7», и настоящий
   номер оператора 774. Данных для различения нет ни у нас, ни у KET. */
function ketPhoneProblem(v){
  const d=String(v||'').replace(/\D/g,'');
  if(!d)return 'нет телефона клиента';
  if(d.length<10)return 'телефон короче 10 цифр ('+d.length+')';
  if(d.length>11)return 'в телефоне '+d.length+' цифр — лишнее в поле (добавочный, второй номер?)';
  return '';
}
function phoneStored(v){let d=(v||'').replace(/\D/g,'');if(d.length===11&&(d[0]==='7'||d[0]==='8'))d=d.slice(1);return d.slice(0,10);}
function fmt10(d){d=(d||'').slice(0,10);let o='';if(d.length>0)o+='('+d.slice(0,3);if(d.length>=3)o+=')';
  if(d.length>3)o+=' '+d.slice(3,6);if(d.length>6)o+='-'+d.slice(6,8);if(d.length>8)o+='-'+d.slice(8,10);return o;}
function phoneDisplay(v){const d=phoneStored(v);return d?'+7 '+fmt10(d):'';}
// кликабельный телефон для звонка с мобильного
function phoneLink(v){const d=phoneStored(v);if(!d)return '—';return `<a href="tel:+7${d}" style="color:inherit;text-decoration:none;border-bottom:1px dotted var(--muted)">${esc('+7 '+fmt10(d))}</a>`;}
// ссылка на адрес в 2ГИС (открывает поиск адреса в приложении/сайте)
function address2gis(addr,cityNm,orgName){
  const a=(addr||'').trim();
  if(!a)return '<span style="color:var(--muted)">адрес не указан</span>';
  // запрос для 2ГИС: «Название организации, Город, адрес» — чтобы 2ГИС нашёл сам магазин, а не только точку на карте
  const org=(orgName||'').trim();
  const q=(org?org+', ':'')+(cityNm&&cityNm!=='—'?cityNm+', ':'')+a;
  // без href/target — открытие делает только open2gis() по клику, чтобы сайт не открывался параллельно
  return `<a class="addr-link" role="button" tabindex="0" data-gis="${esc(q)}">📍 ${esc(a)}</a>`;
}
// открыть адрес в приложении 2ГИС (deep link). Сайт НЕ открываем
function open2gis(query){
  const q=encodeURIComponent(query);
  const isMobile=/android|iphone|ipad|ipod/i.test(navigator.userAgent||'');
  if(!isMobile){
    // на компьютере приложения нет — открываем сайт в новой вкладке
    window.open('https://2gis.kz/search/'+q,'_blank','noopener');
    return;
  }
  // на телефоне — только схема приложения; сайт не вызываем, кабинет остаётся открытым
  window.location.href='dgis://2gis.ru/search/'+q;
}
function attachPhone(id,initial){
  const el=$(id);if(!el)return;
  if(!el.parentElement.classList.contains('phone-wrap')){
    const w=document.createElement('div');w.className='phone-wrap';el.parentElement.insertBefore(w,el);
    const pre=document.createElement('span');pre.className='phone-pre';pre.textContent='+7';w.appendChild(pre);w.appendChild(el);
  }
  el.dataset.phone=phoneStored(initial);el.value=el.dataset.phone?fmt10(el.dataset.phone):'';el.setAttribute('placeholder','(___) ___-__-__');
  el.addEventListener('input',()=>{
    // сколько цифр было слева от курсора ДО переформатирования
    const selStart=el.selectionStart||0;
    const digitsBeforeCaret=(el.value.slice(0,selStart).match(/\d/g)||[]).length;
    const d=el.value.replace(/\D/g,'').slice(0,10);
    el.dataset.phone=d;el.value=fmt10(d);
    // ставим курсор после того же количества цифр (учитывая скобки/дефисы формата)
    let pos=0,seen=0;
    while(pos<el.value.length&&seen<digitsBeforeCaret){if(/\d/.test(el.value[pos]))seen++;pos++;}
    requestAnimationFrame(()=>{try{el.setSelectionRange(pos,pos);}catch(e){}});
  });
}
function phoneVal(id){
  const el=$(id);if(!el)return '';
  // Служебную пометку ставит только attachPhone. Поле Kaspi в карточке сотрудника
  // её не получало, и набранный номер при сохранении читался как пустой.
  if(el.dataset.phone)return el.dataset.phone;
  return phoneStored(el.value);
}
function val(id){const el=$(id);return el?el.value:'';}

/* ---------- NAV по правам ---------- */
// SVG-иконки для меню
const ICONS={
  settlements:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 8.5h14.5M15.5 5.5l3 3-3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 15.5H5.5M8.5 12.5l-3 3 3 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  assistant:'<svg viewBox="0 0 24 24" fill="none"><rect x="5" y="8" width="14" height="10.5" rx="3" stroke="currentColor" stroke-width="1.7"/><path d="M12 8V5.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="4.2" r="1.2" stroke="currentColor" stroke-width="1.7"/><circle cx="9.3" cy="12.6" r="1.1" fill="currentColor"/><circle cx="14.7" cy="12.6" r="1.1" fill="currentColor"/><path d="M9.6 15.7h4.8M2.8 12.2v2.6M21.2 12.2v2.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  perf:'<svg viewBox="0 0 24 24" fill="none"><path d="M3.6 17.5a8.6 8.6 0 1 1 16.8 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M12 15.2l4.6-5.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="15.6" r="1.6" stroke="currentColor" stroke-width="1.7"/><path d="M6.3 11.2l1 .6M12 6.6v1.2M17.7 11.2l-1 .6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M7 20h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  stats:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 20h18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="4" y="13" width="3.4" height="5" rx="1" stroke="currentColor" stroke-width="1.7"/><rect x="10.3" y="10" width="3.4" height="8" rx="1" stroke="currentColor" stroke-width="1.7"/><rect x="16.6" y="6.5" width="3.4" height="11.5" rx="1" stroke="currentColor" stroke-width="1.7"/><path d="M4.5 9.2L9 5.6l3.4 2.2L20 3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M16.4 3H20v3.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  dashboard:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="3" width="7" height="9" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="14" y="3" width="7" height="5" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="14" y="12" width="7" height="9" rx="1.5" stroke="currentColor" stroke-width="1.7"/><rect x="3" y="16" width="7" height="5" rx="1.5" stroke="currentColor" stroke-width="1.7"/></svg>',
  pickups:'<svg viewBox="0 0 24 24" fill="none"><path d="M12 3v8.5M12 11.5l-3.2-3.2M12 11.5l3.2-3.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 13h4.2l1.4 2.6h6.8L16.8 13H21v5a3 3 0 01-3 3H6a3 3 0 01-3-3v-5z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  phone:'<svg viewBox="0 0 24 24" fill="none"><path d="M6.6 3.5h2.2c.4 0 .8.3.9.7l.8 3.1c.1.4 0 .8-.3 1L8.7 9.6a11.5 11.5 0 005.7 5.7l1.3-1.5c.3-.3.7-.4 1-.3l3.1.8c.4.1.7.5.7.9v2.2c0 1.1-.9 2.1-2.1 2.1C10.8 19.5 4.5 13.2 4.5 5.6c0-1.2 1-2.1 2.1-2.1z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  whatsapp:'<svg viewBox="0 0 24 24" fill="none"><path d="M20.2 11.7a8.2 8.2 0 01-11.9 7.3L4 20.4l1.4-4.2a8.2 8.2 0 1114.8-4.5z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.2 9.1c.3-.6.7-.6 1-.6.3 0 .5.1.7.5l.5 1c.1.3.1.5-.1.7l-.4.5c-.1.2-.2.4 0 .7.4.7 1.1 1.4 1.9 1.8.3.1.5.1.7-.1l.5-.5c.2-.2.4-.2.7-.1l1 .5c.3.2.4.4.4.7 0 .3-.1.7-.6 1-.5.4-1.2.5-2 .2-1.6-.5-3.4-2.3-3.9-3.9-.3-.8-.2-1.5.2-2z" fill="currentColor"/></svg>',
  baraholka:'<svg viewBox="0 0 24 24" fill="none"><path d="M3.3 9.3l2.4-5a1 1 0 01.9-.6h10.8a1 1 0 01.9.6l2.4 5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M2.9 9.3h18.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9.3 3.7L8.5 9.3M14.7 3.7l.8 5.6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M5.3 9.3v10.4M18.7 9.3v10.4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="8.7" y="13.3" width="6.6" height="6.4" rx="1.1" stroke="currentColor" stroke-width="1.7"/></svg>',
  orders:'<svg viewBox="0 0 24 24" fill="none"><path d="M12.6 2.6l8.8 8.8a2 2 0 010 2.8l-6.2 6.2a2 2 0 01-2.8 0L3.6 11.6A2 2 0 013 10.2V4a1 1 0 011-1h6.2a2 2 0 011.4.6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="7.6" cy="7.6" r="1.4" stroke="currentColor" stroke-width="1.7"/></svg>',
  // «Отдел продаж» (12.12.2026): мишень со стрелой в центре — «попали в цель, продали»
  sales:'<svg viewBox="0 0 24 24" fill="none"><circle cx="10.5" cy="13.5" r="7.6" stroke="currentColor" stroke-width="1.7"/><circle cx="10.5" cy="13.5" r="3.5" stroke="currentColor" stroke-width="1.7"/><path d="M10.5 13.5L18.2 5.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M16.8 4.2l.5 2.5 2.5.5 2-2-2.4-.6-.6-2.4-2 2z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  handshake:'<svg viewBox="0 0 24 24" fill="none"><path d="M2 12l5-4 4 3 3-2 5 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 8l3.5 3.5a1.8 1.8 0 002.5 0v0a1.8 1.8 0 000-2.5L9 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 12v5a1 1 0 001 1h2M22 12v5a1 1 0 01-1 1h-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="16" y="7" width="4" height="9" rx="1" stroke="currentColor" stroke-width="1.7"/><rect x="4" y="7" width="4" height="9" rx="1" stroke="currentColor" stroke-width="1.7"/></svg>',
  today:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="16" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M3 9h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="15" r="2" fill="currentColor"/></svg>',
  mail:'<svg viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M4 7l8 6 8-6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  courier:'<svg viewBox="0 0 24 24" fill="none"><path d="M1 7h11v8H1zM12 9h5l4 3v3h-9" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="6" cy="17" r="1.8" stroke="currentColor" stroke-width="1.7"/><circle cx="17" cy="17" r="1.8" stroke="currentColor" stroke-width="1.7"/></svg>',
  partners:'<svg viewBox="0 0 24 24" fill="none"><circle cx="9" cy="8" r="3" stroke="currentColor" stroke-width="1.7"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M16 5a3 3 0 010 6M18 20c0-2-1-3.8-2.5-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  clients:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="1.7"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  history:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 12a9 9 0 109-9 9 9 0 00-7 3.3M3 4v3.5h3.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 7v5l3 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bell:'<svg viewBox="0 0 24 24" fill="none"><path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M10 21a2 2 0 004 0" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  users:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="7" r="4" stroke="currentColor" stroke-width="1.7"/><path d="M5 21c0-3.9 3.1-7 7-7s7 3.1 7 7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  settings:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  tariffs:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 7l9-4 9 4-9 4-9-4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M3 12l9 4 9-4M3 17l9 4 9-4" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  money:'<svg viewBox="0 0 24 24" fill="none"><rect x="2" y="6" width="20" height="12" rx="2" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M5 9v6M19 9v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  warehouse:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 21V8l9-5 9 5v13" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M3 21h18M7 21v-6h10v6M7 13h10" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cash:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 9l2-4h14l2 4M3 9h18v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M9 13h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  calc:'<svg viewBox="0 0 24 24" fill="none"><rect x="4" y="2" width="16" height="20" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M8 6h8M8 11h2M12 11h.01M15 11h1M8 15h2M12 15h.01M15 15v3M8 18h2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  finance:'<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.7"/><path d="M12 7v10M9.5 9.3c0-1 1-1.8 2.5-1.8s2.5.8 2.5 1.8c0 2.4-5 1.2-5 3.6 0 1 1 1.8 2.5 1.8s2.5-.8 2.5-1.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  intercity:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 8l9-4 9 4-9 4-9-4z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M3 8v8l9 4 9-4V8" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M12 12v8" stroke="currentColor" stroke-width="1.7"/></svg>',
  fill:'<svg viewBox="0 0 24 24" fill="none"><path d="M14 3H6a2 2 0 00-2 2v14a2 2 0 002 2h7" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M8 8h6M8 12h4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M19.4 10.6l2 2-6.1 6.1-2.7.6.6-2.7 6.2-6z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  traffic:'<svg viewBox="0 0 24 24" fill="none"><path d="M7 21V4M7 4L3.5 7.5M7 4l3.5 3.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 3v17M17 20l3.5-3.5M17 20l-3.5-3.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  profit:'<svg viewBox="0 0 24 24" fill="none"><path d="M3 20h18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M4 16l5-5 4 3 7-8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M15 6h5v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  scan:'<svg viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 012-2h2M18 4h2a2 2 0 012 2v2M20 16v2a2 2 0 01-2 2h-2M6 20H4a2 2 0 01-2-2v-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><rect x="7" y="8" width="10" height="8" rx="1.5" stroke="currentColor" stroke-width="1.7"/></svg>',
};

// цвета групп бокового меню (акцент у заголовка и активного пункта)
const NAV_COLORS={
  'Основное':'#2546c9',
  'Звонки':'#0e8f6e',
  'Склад':'#e07b2a',
  'Финансы':'#2e7d32',
  'История':'#0e7490',
  'Команда и настройки':'#6b7280',
};
// счётчик заявок на СЕГОДНЯ в работе (Новая / В пути) — для бейджа в меню
function pickupsTodayActive(){
  const today=(()=>{const d=new Date();const off=d.getTimezoneOffset();return new Date(d.getTime()-off*60000).toISOString().slice(0,10);})();
  return (S.pickups||[]).filter(p=>{
    if((p.pickup_date||'').slice(0,10)!==today)return false;
    if(typeof pickupBarOnly==='function'&&pickupBarOnly()&&typeof pickupIsBaraholka==='function'&&!pickupIsBaraholka(p))return false;
    const st=statusObj(p.status_id);
    const nm=(st&&st.name||'').toLowerCase();
    if(!nm)return true; // без статуса — считаем как новую
    // считаем только «новая» и «в пути»; забрал/отменён/завершён — нет
    return /нов|пути|выехал|принял/i.test(nm);
  }).length;
}
// Адрес пункта меню. Обычный щелчок остаётся в этой вкладке, а ссылка нужна браузеру:
// колёсико, Ctrl+щелчок и «Открыть в новой вкладке» открывают тот же раздел рядом.
function navTabHref(k){
  const u=new URL(location.href);
  u.searchParams.set('tab',k);
  u.hash='';
  return u.pathname+'?'+u.searchParams.toString();
}
function tabFromLocation(){
  try{
    const t=new URL(location.href).searchParams.get('tab')||'';
    return /^[a-z0-9_]+$/i.test(t)?t:'';
  }catch(e){return '';}
}
function writeTabUrl(k){
  try{
    const u=new URL(location.href);
    if(!k||k==='none')u.searchParams.delete('tab');
    else u.searchParams.set('tab',k);
    const next=u.pathname+u.search+u.hash;
    if(next!==location.pathname+location.search+location.hash)history.replaceState({tab:k||''},'',next);
  }catch(e){}
}
// Модификаторы и колёсико отдаём браузеру: он сам откроет ссылку во второй вкладке.
function navClickStays(e){
  return !(e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button===1);
}
// «Барахолка» открывается из «Заказов», поэтому пункт «Заказы» остаётся выбранным
// и когда на экране список барахолки.
/* «ЗАКАЗЫ НА ЗАВТРА» — отдельный пункт меню доставщика (просьба владельца 06.12.2026: искал их в меню).
   Своей вкладки у него нет: это тот же кабинет («Мои доставки») с отбором «на завтра» (dcabF.view, js/41).
   navTabPick превращает нажатие пункта во вкладку и отбор; подсветка пунктов — в navItemActive. */
function navTomorrowView(){return typeof dcabF!=='undefined'&&dcabF&&dcabF.view==='tomorrow';}
function navTabPick(k){
  if(k==='mytomorrow'){if(typeof dcabF!=='undefined'&&dcabF)dcabF.view='tomorrow';return 'mydelivery';}
  if(k==='mydelivery'&&navTomorrowView())dcabF.view='all';
  // «Реестры на завтра» городского администратора (09.12.2026) — тот же экран «Курьеры города» в режиме tomorrow
  if(k==='citytomorrow'){if(typeof gcabF!=='undefined'&&gcabF){gcabF.mode='tomorrow';gcabF.cur=null;}return 'citycab';}
  if(k==='citycab'&&typeof gcabF!=='undefined'&&gcabF&&gcabF.mode==='tomorrow')gcabF.mode='period';
  return k;
}
function navItemActive(k){
  if(k==='mytomorrow')return S.tab==='mydelivery'&&navTomorrowView();
  const gcTom=typeof gcabF!=='undefined'&&gcabF&&gcabF.mode==='tomorrow';
  if(k==='citytomorrow')return S.tab==='citycab'&&gcTom;
  if(k==='citycab')return S.tab==='citycab'&&!gcTom;
  if(k==='mydelivery')return S.tab==='mydelivery'&&!(isCourierBase()&&navTomorrowView());
  if((k==='whatsapp'||k==='greenapi')&&(S.tab==='whatsapp'||S.tab==='greenapi'))return true;   // один пункт «WhatsApp JYLDAM»
  return S.tab===k||(k==='orders'&&(S.tab==='baraholka'||S.tab==='ket_orders'||S.tab==='orders_all'));
}
/* «WhatsApp JYLDAM» — ОДИН ПУНКТ МЕНЮ НА ДВА МОДУЛЯ (просьба владельца 12.12.2026). Модули и права прежние:
   whatsapp — переписка с клиентами через Kelesu (СЗК), greenapi — ассистент приёма заявок от партнёров.
   В меню один пункт (открывает тот раздел, где человек был в прошлый раз), а внутри — переключатель;
   у кого открыт один модуль из двух, переключателя нет. */
function waJyItems(){
  const a=[];
  if(canMod('whatsapp'))a.push(['whatsapp','Клиенты · СЗК']);
  if(canMod('greenapi'))a.push(['greenapi','Партнёры · Ассистент приёма заявок']);
  return a;
}
function waJyHome(){
  const a=waJyItems();if(!a.length)return '';
  if(a.some(x=>x[0]===S.tab))return S.tab;
  let last='';try{last=localStorage.getItem('waJyTab')||'';}catch(e){}
  return a.some(x=>x[0]===last)?last:a[0][0];
}
function waJySwitch(){
  const a=waJyItems();if(a.length<2)return '';
  return `<div class="orders-views wajy">${a.map(([k,l])=>`<button type="button" data-wajy="${k}" class="${S.tab===k?'on':''}">${l}</button>`).join('')}</div>`;
}
function waJyOpen(k){
  if(S.tab===k||!canMod(k))return;
  S.tab=k;try{localStorage.setItem('waJyTab',k);}catch(e){}
  saveNav();writeTabUrl(S.tab);buildNav();render();
}
document.addEventListener('click',e=>{const b=e.target&&e.target.closest&&e.target.closest('[data-wajy]');if(b)waJyOpen(b.dataset.wajy);});
function buildNav(opts){
  opts=opts||{};
  if(S.tab==='barsettlements'){
    S.tab='settlements';
    if(typeof settlementsPane!=='undefined')settlementsPane='bar';
  }
  // восстановить свёрнутые группы меню из localStorage (один раз)
  if(!window._navCollapsed){try{window._navCollapsed=JSON.parse(localStorage.getItem('navCollapsed')||'{}');}catch(e){window._navCollapsed={};}}
  const courier=isCourierBase();
  // структура: группы и пункты. active:false — нарисован, но неактивен
  const groups=[];
  if(!courier){
    // Сетка меню — как в таблице владельца 04.12.2026. Ключи вкладок и права те же,
    // меняется только место пункта.
    const main=[];
    // «Курьеры города» (js/50) — ТОЛЬКО городскому администратору и первым пунктом. Пока у роли не было других
    // разделов, пункт был не нужен; роли выдали «Склад» — и без пункта вернуться на этот экран стало нечем
    // (07.12.2026: владелец вошёл под сотрудником и попал в «Склад»). Остальным пункт не показывается.
    if(typeof gcabCan==='function'&&gcabCan()){main.push({k:'citycab',label:'Курьеры города',icon:'courier'});main.push({k:'citytomorrow',label:'Реестры на завтра',icon:'orders'});}
    // «Результативность» (js/54) — администратору, самым первым пунктом (13.12.2026)
    if(isAdmin())main.unshift({k:'perf',label:'Результативность',icon:'perf'});
    if(canMod('dashboard'))main.push({k:'dashboard',label:'Статистика',icon:'stats'});
    // «Партнёры» — сразу под «Статистикой», «Заполнение» — под «Заявками на забор» (просьба владельца 09.12.2026)
    if(canMod('partners'))main.push({k:'partners',label:'Партнёры',icon:'partners'});
    if(canMod('pickups'))main.push({k:'pickups',label:'Заявки на забор',icon:'pickups'});
    if(canMod('filling'))main.push({k:'filling',label:'Заполнение',icon:'fill'});
    if(canMod('orders'))main.push({k:'orders',label:'Заказы',icon:'orders'});
    else if(canMod('baraholka'))main.push({k:'baraholka',label:'Заказы',icon:'orders'});
    else if(canMod('ket_orders'))main.push({k:'ket_orders',label:'Заказы',icon:'orders'});
    // «Звонки» (бывшая «Телефония») — в «Основном», сразу под «Заказами» (просьба владельца 07.12.2026)
    if(canMod('telephony'))main.push({k:'telephony',label:'Звонки',icon:'phone'});
    // «Отдел продаж» — модуль «Ролей и прав» (ключ sales, 12.12.2026): администратору и ролям, которым он выдан (salesHead, js/39)
    if(typeof salesHead==='function'&&salesHead())main.push({k:'sales',label:'Отдел продаж',icon:'sales'});
    // «WhatsApp JYLDAM» — ОДИН пункт на два модуля (12.12.2026): СЗК (whatsapp) и ассистент (greenapi) делятся внутри
    if(waJyHome())main.push({k:waJyHome(),label:'WhatsApp JYLDAM',icon:'whatsapp'});
    if(main.length)groups.push({title:'Основное',items:main});

    const money=[];
    if(canMod('finance'))money.push({k:'finance',label:'Движение денежных средств',icon:'finance'});
    if(canMod('settlements')){const bo=typeof stMainAllowed==='function'&&!stMainAllowed()&&typeof stBarAllowed==='function'&&stBarAllowed();
      if(bo||typeof stMainAllowed!=='function'||stMainAllowed())money.push({k:'settlements',label:bo?'Взаиморасчёты Jyldam Almaty Baraholka':'Взаиморасчёты с отправителями Jyldam',icon:'settlements'});}
    if(canMod('calc'))money.push({k:'calc',label:'Калькуляция',icon:'calc'});
    // «Прибыль» — только администратору, в «Ролях и правах» её нет (js/42)
    if(isAdmin())money.push({k:'profit',label:'Прибыль',icon:'profit'});
    if(money.length)groups.push({title:'Финансы',items:money});

    const warehouse=[];
    if(canMod('cash'))warehouse.push({k:'cash',label:'Склад',icon:'warehouse'});
    if(canMod('sorting'))warehouse.push({k:'sorting',label:'Сортировка',icon:'scan'});
    if(canMod('intercity'))warehouse.push({k:'intercity',label:'Отправки межгород',icon:'intercity'});
    if(warehouse.length)groups.push({title:'Склад',items:warehouse});

    const histItems=[];
    if(canMod('history'))histItems.push({k:'history',label:'История изменений',icon:'history'});
    if(canMod('notify'))histItems.push({k:'notify',label:'Центр контроля',icon:'bell'});
    if(histItems.length)groups.push({title:'История',items:histItems});

    const team=[];
    if(canMod('users'))team.push({k:'users',label:'Сотрудники',icon:'users'});
    // старший отдела: список своих сотрудников и смена пароля (js/43) — права «Сотрудники» у него может не быть
    if(typeof deptIsHead==='function'&&deptIsHead())team.push({k:'mydept',label:'Мой отдел',icon:'users'});
    // «Настройки» — только по праву «Справочники». Полдня 07.12.2026 пункт был виден и по праву на звонки
    // (ради «Операторов»), владелец это отменил: администратор логистики настроек видеть не должен.
    if(canMod('settings'))team.push({k:'settings',label:'Настройки',icon:'settings'});
    if(team.length)groups.push({title:'Команда и настройки',items:team});
  }else{
    // Курьер: свои разделы плюс то, что роли выдали ЯВНО.
    //
    // Базовый тип «Курьер» ограничивает ДАННЫЕ — в заказах он видит только свои
    // (visibleOrders). Набор модулей он ограничивать не должен: заборщик, который сам
    // собирает коробки, обязан попадать в «Отправки межгород». Раньше список был жёстким,
    // и выданное право просто не появлялось в меню — человек его не видел, а почему,
    // понять было нельзя.
    //
    // Берём только ЯВНОЕ право (S.myPerms), без запасной карты fb: та отдаёт «Межгород»
    // и прочие закрытые разделы администратору, и по ней курьер получил бы лишнее.
    const items=[];
    // курьер по заказам с номером курьера: его доставки из «CPA трафика» — первым пунктом (js/41)
    // У ДОСТАВЩИКА (номер есть и это не заборщик) — «Мои доставки» и «Отчёт» (js/41). «Мои заказы» ему не
    // показываем (решение владельца 03.12.2026): заказы доставщика живут в «CPA трафике», и тот
    // раздел у него всегда пуст.
    const deliverer=isOrderDeliverer();
    if(deliverer){
      items.push({k:'mydelivery',label:'Мои доставки',icon:'courier'});
      items.push({k:'mytomorrow',label:'Заказы на завтра',icon:'today'});
      items.push({k:'myreport',label:'Отчёт',icon:'stats'});
    }
    if(can('pickups','view'))items.push({k:'pickups',label:'Мои заборы',icon:'pickups'});
    if(!deliverer){
      if(can('orders','view'))items.push({k:'orders',label:'Мои заказы',icon:'orders'});
      else if(can('baraholka','view'))items.push({k:'baraholka',label:'Мои заказы',icon:'orders'});
      else if(can('ket_orders','view'))items.push({k:'ket_orders',label:'Мои заказы',icon:'orders'});
    }
    if(can('baraholka','view')&&can('settlements','view'))items.push({k:'settlements',label:'Взаиморасчёты с отправителями Jyldam',icon:'settlements'});
    const COURIER_EXTRA=[
      ['whatsapp','WhatsApp СЗК','whatsapp'],['greenapi','WhatsApp Ассистент приёма заявок','assistant'],['telephony','Звонки','phone'],
      ['intercity','Отправки межгород','intercity'],['sorting','Сортировка','scan'],
      ['cash','Склад','warehouse'],['filling','Заполнение','fill'],
      ['dashboard','Статистика','stats'],['calc','Калькуляция','calc'],
      ['finance','Движение денежных средств','finance'],['partners','Партнёры','partners'],
      ['history','История изменений','history'],
      ['notify','Центр контроля','bell'],
    ];
    COURIER_EXTRA.forEach(([k,label,icon])=>{
      const p=S.myPerms&&S.myPerms[k];
      if(!(p&&p.view))return;
      // два модуля WhatsApp — одним пунктом «WhatsApp JYLDAM», как у сотрудников
      if(k==='whatsapp'||k==='greenapi'){if(!items.some(x=>x.wajy))items.push({k:waJyHome()||k,label:'WhatsApp JYLDAM',icon:'whatsapp',wajy:1});return;}
      items.push({k,label,icon});
    });
    if(typeof deptIsHead==='function'&&deptIsHead())items.push({k:'mydept',label:'Мой отдел',icon:'users'});
    groups.push({title:'',items});
  }
  // собрать список активных ключей для проверки текущей вкладки
  const activeKeys=[];groups.forEach(g=>g.items.forEach(it=>{if(!it.disabled&&!it.href)activeKeys.push(it.k);}));
  // Вкладка «Барахолка» в меню больше не рисуется, но остаётся открытой: на неё ведёт
  // кнопка внутри «Заказов» и старые ссылки ?tab=baraholka. Без этого buildNav
  // счёл бы вкладку чужой и увёл бы человека на первый пункт меню.
  if(canMod('baraholka')&&!activeKeys.includes('baraholka'))activeKeys.push('baraholka');
  if(canMod('ket_orders')&&!activeKeys.includes('ket_orders'))activeKeys.push('ket_orders');
  if(typeof ordersAllCan==='function'&&ordersAllCan()&&!activeKeys.includes('orders_all'))activeKeys.push('orders_all');
  // Кабинет доставщика в боковом меню больше не висит, но открытая
  // вкладка и прямая ссылка остаются рабочими.
  if((isAdmin()||canMod('ket_orders'))&&!activeKeys.includes('mydelivery'))activeKeys.push('mydelivery');
  if(typeof salesHead==='function'&&salesHead()&&!activeKeys.includes('sales'))activeKeys.push('sales');
  ['whatsapp','greenapi'].forEach(k=>{if(canMod(k)&&!activeKeys.includes(k))activeKeys.push(k);});
  // «Курьеры города» (js/50) в боковом меню НЕТ (решение владельца 07.12.2026: «не создавая доп. модуль»).
  // Городскому администратору это единственный экран — он открывается сразу после входа; администратор и
  // руководитель отдела открывают его вкладкой внутри Fullfilment.
  if(typeof gcabCan==='function'&&gcabCan()&&!activeKeys.includes('citycab'))activeKeys.push('citycab');
  if(!activeKeys.length)activeKeys.push('none');
  // подмену текущей вкладки на первую доступную делаем ТОЛЬКО не в фоновом вызове — иначе фоновое
  // обновление (например, от Realtime по заказам КЕТ) может незаметно перекинуть человека с открытой
  // страницы (например, «Склад») на другую вкладку прямо во время работы
  if(!opts.skipTabFix&&!activeKeys.includes(S.tab))S.tab=activeKeys[0];

  let html='';
  groups.forEach(g=>{
    const col=NAV_COLORS[g.title]||'#6b7280';
    const collapsed=!!(window._navCollapsed&&window._navCollapsed[g.title]);
    if(g.title)html+=`<div class="nav-group nav-group-toggle" data-navgroup="${esc(g.title)}" style="--g:${col}" title="Свернуть/развернуть"><span class="ng-dot" style="background:${col}"></span><span class="ng-label">${esc(g.title)}</span><span class="ng-chev">${collapsed?'▸':'▾'}</span></div>`;
    if(collapsed)return; // группа свёрнута — пункты не рисуем
    g.items.forEach(it=>{
      const cls=[it.disabled?'disabled':'',navItemActive(it.k)?'active':''].filter(Boolean).join(' ');
      // бейджи: заявки на сегодня (в работе) и срочные задачи в центре контроля
      let badge='';
      if(it.k==='pickups'&&!courier){
        try{const c=pickupsTodayActive();if(c)badge=`<span class="nav-badge" title="Заявок на сегодня в работе">${c}</span>`;}catch(e){}
      }
      if(it.k==='notify'){
        try{const c=notifyIssues().filter(i=>i.lvl==='crit').length;if(c)badge=`<span class="nav-badge nb-crit">${c}</span>`;}catch(e){}
      }
      if(it.href){
        html+=`<a href="${esc(it.href)}" target="_blank" rel="noopener" class="${cls}" style="--nav-col:${col}" title="${esc(it.label)}">${ICONS[it.icon]||''}<span>${esc(it.label)}</span></a>`;
      }else if(it.disabled){
        html+=`<button data-tab="${it.k}" class="${cls}" data-disabled="1" style="--nav-col:${col}" title="${esc(it.label)}">${ICONS[it.icon]||''}<span>${esc(it.label)}</span>${badge}</button>`;
      }else{
        html+=`<a href="${esc(navTabHref(it.k))}" data-tab="${esc(it.k)}" class="${cls}" style="--nav-col:${col}" title="${esc(it.label)}">${ICONS[it.icon]||''}<span>${esc(it.label)}</span>${badge}</a>`;
      }
    });
  });
  $('navTabs').innerHTML=html;
  // профиль внизу меню (аватар с инициалами + роль + индикатор онлайн)
  const su=$('sideUser');
  if(su){
    const nm=(S.me&&(S.me.full_name||S.me.email))||'—';
    const init=nm.trim().split(/\s+/).map(w=>w[0]||'').slice(0,2).join('').toUpperCase()||'?';
    su.innerHTML=`<div class="su-ava" title="${esc(nm)}">${esc(init)}</div>
      <div class="su-info"><div class="su-name">${esc(nm)}</div><div class="su-role"><span class="su-dot"></span>Онлайн</div></div>`;
  }
  $('navTabs').querySelectorAll('button[data-tab]').forEach(b=>b.onclick=()=>{
    if(b.dataset.disabled)toast('Раздел в разработке');
  });
  $('navTabs').querySelectorAll('a[data-tab]').forEach(a=>a.onclick=e=>{
    if(!navClickStays(e))return;
    e.preventDefault();
    S.tab=navTabPick(a.dataset.tab);saveNav();writeTabUrl(S.tab);buildNav();closeSidebar();
    render(); // мгновенно рисуем из уже загруженных данных
    const myTab=S.tab;
    refreshForTab(myTab).then(()=>{if(S.tab===myTab)render();}).catch(()=>{}); // свежие данные в фоне
  });
  // сворачивание/разворачивание групп меню по клику на заголовок
  $('navTabs').querySelectorAll('[data-navgroup]').forEach(h=>h.onclick=()=>{
    window._navCollapsed=window._navCollapsed||{};
    const t=h.dataset.navgroup;
    window._navCollapsed[t]=!window._navCollapsed[t];
    try{localStorage.setItem('navCollapsed',JSON.stringify(window._navCollapsed));}catch(e){}
    buildNav();
  });
  buildBottomNav();
}

// нижняя панель быстрых вкладок (мобильная). Показывает 4 частых раздела + «Ещё» (открывает полное меню)
function buildBottomNav(){
  const el=$('bottomNav');if(!el)return;
  let items=[];
  if(isCourierBase()){
    const deliverer=isOrderDeliverer();
    if(deliverer){items.push({k:'mydelivery',label:'Доставки',icon:'courier'});items.push({k:'mytomorrow',label:'На завтра',icon:'today'});items.push({k:'myreport',label:'Отчёт',icon:'stats'});}
    if(can('pickups','view'))items.push({k:'pickups',label:'Заборы',icon:'pickups'});
    if(!deliverer){
      if(can('orders','view'))items.push({k:'orders',label:'Заказы',icon:'orders'});
      else if(can('baraholka','view'))items.push({k:'baraholka',label:'Заказы',icon:'orders'});
      else if(can('ket_orders','view'))items.push({k:'ket_orders',label:'Заказы',icon:'orders'});
    }
  }else if(typeof gcabCan==='function'&&gcabCan()){
    // городской администратор: его экран и то, что роли выдано
    items.push({k:'citycab',label:'Курьеры',icon:'courier'});
    items.push({k:'citytomorrow',label:'Реестры',icon:'orders'});
    if(canMod('cash'))items.push({k:'cash',label:'Склад',icon:'warehouse'});
    if(canMod('intercity'))items.push({k:'intercity',label:'Отправки',icon:'intercity'});
  }else{
    items.push({k:'dashboard',label:'Статистика',icon:'stats'});
    if(can('pickups','view'))items.push({k:'pickups',label:'Заборы',icon:'pickups'});
    if(can('orders','view'))items.push({k:'orders',label:'Заказы',icon:'orders'});
    else if(can('baraholka','view'))items.push({k:'baraholka',label:'Заказы',icon:'orders'});
    else if(can('ket_orders','view'))items.push({k:'ket_orders',label:'Заказы',icon:'orders'});
    if(can('directories','view'))items.push({k:'partners',label:'Партнёры',icon:'partners'});
  }
  items=items.slice(0,4); // максимум 4 быстрых
  let html=items.map(it=>`<button data-bn="${it.k}" class="${navItemActive(it.k)?'active':''}">${ICONS[it.icon]||''}<span>${esc(it.label)}</span></button>`).join('');
  // кнопка «Ещё» — открывает полное боковое меню
  html+=`<button data-bnmore="1"><span class="bn-more">☰</span><span>Ещё</span></button>`;
  el.innerHTML=html;
  el.querySelectorAll('[data-bn]').forEach(b=>b.onclick=async()=>{
    S.tab=navTabPick(b.dataset.bn);saveNav();buildNav();closeSidebar();
    render(); // мгновенно из кэша
    const myTab=S.tab;
    refreshForTab(myTab).then(()=>{if(S.tab===myTab)render();}).catch(()=>{}); // свежее в фоне
  });
  const more=el.querySelector('[data-bnmore]');
  if(more)more.onclick=()=>openSidebar();
}
// по умолчанию история показывает СЕГОДНЯШНИЙ день (через фильтр можно любой период)
const _todayStr=(()=>{const d=new Date();const off=d.getTimezoneOffset();return new Date(d.getTime()-off*60000).toISOString().slice(0,10);})();
let hf={q:'',action:'',entity:'',user:'',from:_todayStr,to:_todayStr};
let histPage=1;const HIST_PER_PAGE=50;
const ACTION_LABEL={create:'Создание',update:'Изменение',delete:'Удаление',status:'Смена статуса',ket:'Отправка в KET',login:'Вход',logout:'Выход'};

/* ЖУРНАЛ ЧИТАЕТСЯ ИЗ БАЗЫ ПО ФИЛЬТРАМ (22.12.2026: заказ от 04.12 «ничего не видно в истории»). Раньше
   грузились последние 1000 записей без условий — при ~8 600 записях в день это последние полтора часа, и всё
   более раннее было не найти. Теперь период, действие, объект, сотрудник и поиск уходят в запрос. Поиск
   (от 3 знаков) при периоде «сегодня» по умолчанию ищет за все дни — как поиск в «Заказах». */
function histLogSearchAll(){
  return String(hf.q||'').trim().length>=3&&hf.from===_todayStr&&hf.to===_todayStr;
}
// заказы, чей номер, номер KET или трек набран в поиске: записи робота и других без номера в подписи
// находятся по самому заказу (entity_id)
let _histLogIdsDb={q:'',ids:[]};   // то же из базы: старого заказа может не быть в памяти
function histLogIds(){
  const q=String(hf.q||'').trim().toUpperCase();if(q.length<5)return [];
  const ids=(S.orders||[]).filter(o=>String(o.code||'')===q||String(o.ket_id||'')===q||String(o.track||'').trim().toUpperCase()===q).map(o=>String(o.id));
  if(_histLogIdsDb.q===q)_histLogIdsDb.ids.forEach(x=>{if(!ids.includes(x))ids.push(x);});
  if(_histInb.q===q)_histInb.ids.forEach(x=>{if(!ids.includes(x))ids.push(x);});
  return ids;
}
/* ЗАКАЗЫ FULLFILMENT В «ИСТОРИИ ИЗМЕНЕНИЙ» (24.12.2026: поиск по номеру партнёра 104787 «не ищет»).
   Журнал действий знает о заказе Fullfilment мало: массовые действия пишутся в него одной строкой «…— заказов N»
   без номеров, а правки от KET и партнёра не попадают вовсе. Подробную историю каждого заказа пишет база
   (inbound_order_events, её показывает карточка заказа). Поэтому по набранному номеру — наш ID, номер KET,
   номер заказа у партнёра или трек — события заказа подтягиваются функцией inb_events_search (db/241) и встают
   в общий список теми же строками. Событие, которое уже есть в журнале действий, второй раз не показывается. */
let _histInb={q:'',ids:[],rows:[]};
function histInbRow(e,i,q){
  const lbl=(typeof INB_HIST_RU!=='undefined'&&INB_HIST_RU[e.field])||(typeof INB_FIELD_RU!=='undefined'&&INB_FIELD_RU[e.field])||e.field;
  const val=v=>typeof inbHistVal==='function'?inbHistVal(e.field,v):(v==null||v===''?'—':String(v));
  const up=v=>String(v||'').trim().toUpperCase();
  // в подписи — наш ID и то, по чему заказ нашёлся: иначе по номеру партнёра непонятно, чей это заказ
  const how=up(e.code)===q?'':up(e.partner_ext_id)===q?` · № партнёра ${e.partner_ext_id}`
    :up(e.external_id)===q?(e.source==='ket'?` · KET ${e.external_id}`:` · № партнёра ${e.external_id}`)
    :up(e.kz_code)===q?` · трек ${e.kz_code}`:'';
  const row={id:'ioe'+i,_ioe:true,created_at:e.at,user_name:e.actor||'—',entity:'inbound_orders',entity_id:String(e.order_id),
    entity_label:'Заказ CPA '+(e.code||'')+how,action:'update',changes:[]};
  if(e.field==='created')row.action='create';
  else if(e.field==='ket_push')row.changes=[{field:e.field,label:lbl,old:'—',new:String(e.new_val||'—')}];
  else{
    if(/^(send_status|status_kz|call_status|return_status|order_status_id|courier_status_id|check_status_id|control_status_id)$/.test(e.field))row.action='status';
    row.changes=[{field:e.field,label:lbl,old:val(e.old_val),new:val(e.new_val)}];
  }
  return row;
}
async function histInbFetch(){
  const q=String(hf.q||'').trim().toUpperCase();
  _histInb={q,ids:[],rows:[]};
  if(!/^(\d{5,12}|[A-Z]{2}\d{9}[A-Z]{2})$/.test(q))return;
  try{
    const {data,error}=await sb.rpc('inb_events_search',{p_q:q});
    if(error){console.warn('inb_events_search',error);return;}
    if(_histInb.q!==q)return;
    _histInb.rows=(data||[]).map((e,i)=>histInbRow(e,i,q));
    _histInb.ids=[...new Set((data||[]).map(e=>String(e.order_id)))];
  }catch(e){console.warn('histInbFetch',e);}
}
// события заказа, которых нет в журнале действий: то же поле у того же заказа в пределах 15 секунд — это одна и та же правка
function histInbMerge(log){
  if(!_histInb.rows.length)return log;
  const seen=log.filter(r=>r.entity==='inbound_orders'&&r.entity_id&&Array.isArray(r.changes)&&r.changes.length)
    .map(r=>({id:String(r.entity_id),t:new Date(r.created_at).getTime(),f:r.changes.map(c=>c.field)}));
  const add=_histInb.rows.filter(x=>{
    const f=x.changes[0]&&x.changes[0].field;if(!f)return true;
    const t=new Date(x.created_at).getTime();
    return !seen.some(s=>s.id===x.entity_id&&Math.abs(s.t-t)<15000&&s.f.includes(f));
  });
  return log.concat(add).sort((a,b)=>(new Date(b.created_at).getTime()||0)-(new Date(a.created_at).getTime()||0));
}
async function histLogIdsFetch(){
  const q=String(hf.q||'').trim().toUpperCase();
  if(_histLogIdsDb.q===q)return;
  _histLogIdsDb={q,ids:[]};
  if(!/^(\d{5,9}|[A-Z]{2}\d{9}[A-Z]{2})$/.test(q))return;
  try{
    const f=/^\d+$/.test(q)?`code.eq.${q},ket_id.eq.${q}`:`track.eq.${q}`;
    const {data}=await sb.from('orders').select('id').or(f).limit(20);
    if(_histLogIdsDb.q===q)_histLogIdsDb.ids=(data||[]).map(r=>String(r.id));
  }catch(e){console.warn('histLogIdsFetch',e);}
}
async function loadActivityLog(){
  try{
    let qb=sb.from('activity_log').select('*');
    const q=String(hf.q||'').trim().replace(/[,()"\\%*]/g,' ').replace(/\s+/g,' ').trim();
    if(q.length>=3)await Promise.all([histLogIdsFetch(),histInbFetch()]);
    else _histInb={q:'',ids:[],rows:[]};
    if(q.length>=3){const w=q.replace(/ /g,'*'),ids=histLogIds();if(/^[0-9a-f-]{36}$/i.test(q))ids.push(q);
      qb=qb.or(`entity_label.ilike."*${w}*",user_name.ilike."*${w}*"`+(ids.length?`,entity_id.in.(${ids.join(',')})`:''));}
    if(!histLogSearchAll()){
      if(hf.from)qb=qb.gte('created_at',hf.from+'T00:00:00+05:00');
      if(hf.to){const d=new Date(hf.to+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);qb=qb.lt('created_at',d.toISOString().slice(0,10)+'T00:00:00+05:00');}
    }
    if(hf.action)qb=qb.eq('action',hf.action);
    if(hf.entity)qb=qb.eq('entity',hf.entity);
    if(hf.user)qb=qb.eq('user_name',hf.user);
    const {data,error}=await qb.order('created_at',{ascending:false}).limit(1000);
    if(error){console.error('activity_log',error);S.activityLog=[];return;}
    S.activityLog=histInbMerge(data||[]);
  }catch(e){console.error(e);S.activityLog=[];}
}
function logActorName(r){return r.user_name||'—';}
function fmtLogTime(ts){if(!ts)return '';const d=new Date(ts);const p=n=>String(n).padStart(2,'0');
  return {date:`${p(d.getDate())}.${p(d.getMonth()+1)}.${d.getFullYear()}`,time:`${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`};}