/* ОБМЕН С KET — ОБРАТНАЯ ПЕРЕДАЧА (05.12.2026).
   Просьба владельца: «KET просто передаёт нам заказы, мы на нашей стороне всё обрабатываем и статусы
   передаём обратно в KET, чтобы он передавал по интеграции партнёрам».

   У KET НЕТ метода обновления заказа: партнёрам он отдаёт статусы прямо из своей таблицы заказов
   (coffee.staff_order, api/get_orders.php). Поэтому «передать обратно» значит записать в эту таблицу.
   Пишет скрипт tools/ket-sync.py на сервере KET — тот же, что забирает статусы к нам.

   Что уходит: правка СОТРУДНИКА в «CPA трафике» — статус отправки, статус посылки, статусы курьера,
   проверки и контроля, курьер, дата доставки, комментарий, трек-номер, сумма и сумма итого.
   С 06.12.2026 — и из «Заказов» (Jyldam), отправленных в KET под нашими аккаунтами: статус курьера,
   курьер и дата доставки (триггер orders_ket_push; в очереди у таких строк orders_id, в журнале src='jyldam').
   Очередь — ket_push_queue (db/137), её заполняет триггер базы, а не браузер.

   Режим (ket_sync_config.push_mode): off — ничего; test — скрипт только сверяет и пишет, что БЫ записал;
   on — записывает. Этот экран — «Настройки» → «Статусы и типы» → «Обмен с KET», только администратору. */
let ketPushData=null;
const KET_PUSH_MODES=[['off','Выключено','ничего не копится и не уходит'],['test','Проверка','сверка без записи в KET'],['on','Работает','изменения записываются в KET']];
function ketPushAgo(ts){
  if(!ts)return 'ни разу';
  const m=Math.max(0,Math.round(((typeof nowMs==='function'?nowMs():Date.now())-new Date(ts).getTime())/60000));
  if(m<1)return 'только что';
  if(m<60)return m+' мин назад';
  if(m<1440)return Math.round(m/60)+' ч назад';
  return fmtDateTime(ts);
}
function ketPushStale(ts){return !ts||((typeof nowMs==='function'?nowMs():Date.now())-new Date(ts).getTime())>15*60000;}
async function renderKetPush(){
  const box=$('dirContent');if(!box)return;
  if(!isAdmin()){
    box.innerHTML=`<div class="panel"><div class="panel-head"><h2>Обмен с KET</h2></div><div class="empty" style="padding:22px"><div class="big">Только администратору</div>Режим обратной передачи и её журнал видит администратор.</div></div>`;
    return;
  }
  if(!ketPushData)box.innerHTML=`<div class="panel"><div class="panel-head"><h2>Обмен с KET</h2></div><div class="hint" style="margin:14px 20px">Загружаем…</div></div>`;
  const r=await sb.rpc('ket_push_status');
  if(S.dir!=='ket_push'||!$('dirContent'))return;          // пока грузили, открыли другой пункт
  if(r.error){
    const noFn=r.error.code==='PGRST202'||/could not find the function/i.test(r.error.message||'');
    $('dirContent').innerHTML=`<div class="panel"><div class="panel-head"><h2>Обмен с KET</h2></div><div class="empty" style="padding:22px"><div class="big">${noFn?'Обратная передача ещё не включена в базе':'Не удалось загрузить'}</div>${noFn?'Нужно выполнить SQL <b>db/137</b>.':esc(dbErrText(r.error))}</div></div>`;
    return;
  }
  ketPushData=r.data||{};
  ketPushDraw();
}
function ketPushDraw(){
  const d=ketPushData||{},mode=d.mode||'off',note=d.note||null;
  const stale=ketPushStale(d.seen_at);
  const writable=note&&note.writable===true;
  const stRow=(k,v,bad)=>`<div style="display:flex;gap:10px;padding:6px 0;border-bottom:1px solid var(--line)"><span style="flex:0 0 260px;color:var(--muted)">${k}</span><b${bad?' style="color:var(--rust)"':''}>${v}</b></div>`;
  const num=(n,l,bad)=>`<div style="flex:1 1 130px;border:1px solid var(--line);border-radius:12px;padding:10px 14px"><div style="font-size:22px;font-weight:700${bad&&n?';color:var(--rust)':''}">${Number(n||0).toLocaleString('ru-RU')}</div><div style="font-size:12.5px;color:var(--muted)">${l}</div></div>`;
  const rows=d.rows||[];
  const resCell=x=>{
    const t=x.result||'';
    if(!t)return '<span style="color:var(--muted)">ждёт передачи</span>';
    const c=/^передано/.test(t)?'var(--moss,#2e7d32)':/^(не передано|ошибка)/.test(t)?'var(--rust)':'var(--muted)';
    return `<span style="color:${c}">${esc(t)}</span>`;
  };
  $('dirContent').innerHTML=`<div class="panel"><div class="panel-head"><h2>Обмен с KET</h2><button type="button" class="btn sm ghost" id="kpReload">Обновить</button></div>
    <div style="margin:12px 20px 4px;font-size:13px;color:var(--muted);line-height:1.5">KET присылает нам заказы, работаем мы у себя. Всё, что сотрудник меняет в «CPA трафике», записывается обратно в базу KET — оттуда KET отдаёт статусы партнёрам.
      Уходят: статус отправки, статус посылки, статусы курьера, проверки и контроля, курьер, дата доставки, комментарий, трек-номер, сумма и сумма итого. Из «Заказов» (Jyldam), отправленных в KET, уходят статус курьера, курьер и дата доставки.</div>
    <div style="margin:14px 20px 6px;font-weight:600">Режим</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin:0 20px 6px">
      ${KET_PUSH_MODES.map(m=>`<button type="button" class="btn${mode===m[0]?' primary':' ghost'}" data-kpmode="${m[0]}" title="${esc(m[2])}">${m[1]}</button>`).join('')}
    </div>
    <div class="hint" style="margin:0 20px 12px">${mode==='off'?'Сейчас в KET ничего не уходит и не копится.':mode==='test'?'Проверка: изменения копятся, скрипт на сервере KET сверяет их с базой KET и пишет в журнале ниже, что записал бы. В KET ничего не меняется.':'Изменения записываются в базу KET раз в минуту.'}</div>
    <div style="margin:0 20px 14px;font-size:13.5px">
      ${stRow('Скрипт на сервере KET выходил на связь',ketPushAgo(d.seen_at)+(mode!=='off'&&stale?' — не отвечает':''),mode!=='off'&&stale)}
      ${stRow('Право записи в базу KET',note?(writable?'есть':'нет — записывать нечем'):'пока неизвестно',mode==='on'&&note&&!writable)}
      ${stRow('Забор статусов из KET (в нашу сторону)',ketPushAgo(d.pull_seen_at),ketPushStale(d.pull_seen_at))}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:10px;margin:0 20px 16px">
      ${num(d.pending,'ждут передачи')}${num(d.sent_today,'передано сегодня')}${num(d.same_today,'в KET уже стояло')}${num(d.failed_today,'не передано сегодня',true)}
    </div>
    <div style="margin:0 20px 8px;font-weight:600">Последние изменения</div>
    <div class="table-scroll"><table class="dir-ket"><thead><tr><th style="width:120px">Когда</th><th style="width:110px">Заказ</th><th style="width:150px">Что</th><th>Значение</th><th style="width:170px">Кто</th><th>Итог</th></tr></thead>
    <tbody>${rows.length?rows.map(x=>`<tr><td>${esc(fmtDateTime(x.created_at))}</td><td>${esc(x.code||x.external_id||'')}${x.src==='jyldam'?' <span style="color:var(--muted);font-size:11px">Jyldam</span>':''}</td><td>${esc(x.field||'')}</td><td>${esc(x.shown||'')}</td><td>${esc(x.by_name||'')}</td><td>${resCell(x)}</td></tr>`).join('')
      :`<tr><td colspan="6"><div class="hint" style="padding:14px">${mode==='off'?'Передача выключена — журнал пуст.':'Изменений пока не было. Поменяйте статус у заказа в «CPA трафике» — строка появится здесь.'}</div></td></tr>`}</tbody></table></div>
    <div class="hint" style="margin:12px 20px 16px;font-size:12.5px">Статус уходит в KET, только если такой статус у KET есть: новых значений в чужой базе мы не заводим — такая строка получит итог «в KET нет статуса». Курьер уходит по «Номеру курьера в KET» из карточки сотрудника.
      Правки синхронизации, приёма заказов и ночной сброс статусов проверки и контроля в KET не передаются. Что ушло по конкретному заказу, видно в его «Истории».</div>
  </div>`;
  if($('kpReload'))$('kpReload').onclick=()=>renderKetPush();
  $('dirContent').querySelectorAll('[data-kpmode]').forEach(b=>b.onclick=()=>ketPushSetMode(b.dataset.kpmode));
}
async function ketPushSetMode(m){
  const cur=(ketPushData&&ketPushData.mode)||'off';
  if(m===cur)return;
  if(m==='on'&&!confirm('Включить запись в базу KET?\n\nВсё, что сотрудники меняют в «CPA трафике», будет записываться в KET и уходить партнёрам. Изменения, накопленные в режиме проверки за последние двое суток, уйдут тоже.'))return;
  if(m==='off'&&ketPushData&&ketPushData.pending&&!confirm('Выключить обратную передачу?\n\nИзменения, которые ждут передачи ('+ketPushData.pending+'), в KET не уйдут.'))return;
  const r=await sb.rpc('ket_push_set_mode',{p_mode:m});
  if(r.error){toast('Режим не изменён: '+dbErrText(r.error));return;}
  logAction('update','ket_sync_config',{entity_label:'Обмен с KET: режим «'+(KET_PUSH_MODES.find(x=>x[0]===m)||[])[1]+'»',meta:{mode:m,was:cur}});
  toast('Режим: '+(KET_PUSH_MODES.find(x=>x[0]===m)||[])[1]);
  renderKetPush();
}
