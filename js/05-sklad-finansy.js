
/* ================= МОДУЛЬ: СКЛАД ================= */
// города склада (совпадают с названиями городов из справочника)
const WAREHOUSE_CITIES=['Алматы','Астана','Шымкент'];
// приводим произвольное написание города из заказа к одному из складов
function normalizeWhCity(raw){
  const s=String(raw||'').trim().toLowerCase();
  if(!s)return 'Алматы';
  if(s.includes('алмат')||s.includes('almat'))return 'Алматы';
  if(s.includes('астан')||s.includes('astana')||s.includes('нур-султан')||s.includes('нур султан')||s.includes('nur'))return 'Астана';
  if(s.includes('шымк')||s.includes('чимк')||s.includes('shym')||s.includes('chim'))return 'Шымкент';
  return 'Алматы';
}
let whCity='Алматы';           // выбранный город склада
let whSub='products';          // подвкладка: products (товары) | assembly (сборка) | intake (приёмка)
let whAssemblyType='';         // не используется: с 30.11.2026 сборка одна на курьерские и почтовые заказы
let whSearch='';
let whPartner='';              // фильтр по партнёру (пусто = все)
let whProdPage=1;              // текущая страница списка товаров
let whProdPerPage=50;          // товаров на страницу

// генерация штрих-кода (если у товара нет своего) — EAN-13-подобный из времени + счётчика
// Счётчик на случай, когда штрих-коды генерируются в одну и ту же миллисекунду (пакетный
// импорт) — без него два товара могли получить одинаковый код.
let _barcodeSeq=0;
function genBarcode(){
  const uniq=(Date.now()+(_barcodeSeq++))%100000000000;
  const base='2'+String(uniq).padStart(11,'0').slice(-11); // 12 цифр, префикс 2 (внутренний диапазон)
  // контрольная цифра EAN-13
  let sum=0;for(let i=0;i<12;i++){sum+=parseInt(base[i],10)*(i%2?3:1);}
  const check=(10-(sum%10))%10;
  return base+check;
}
// сжимает выбранный файл-картинку до маленького квадратного JPEG (data URL) — храним прямо в products.photo,
// отдельное файловое хранилище (Supabase Storage) для этого не требуется
function resizeImageToDataURL(file,maxSize){
  maxSize=maxSize||300;
  return new Promise((resolve,reject)=>{
    if(!file||!file.type||!file.type.startsWith('image/')){reject(new Error('not an image'));return;}
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error('read error'));
    reader.onload=()=>{
      const img=new Image();
      img.onerror=()=>reject(new Error('image error'));
      img.onload=()=>{
        const side=Math.min(img.width,img.height);
        const sx=(img.width-side)/2, sy=(img.height-side)/2;
        const canvas=document.createElement('canvas');
        canvas.width=maxSize;canvas.height=maxSize;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(img,sx,sy,side,side,0,0,maxSize,maxSize);
        resolve(canvas.toDataURL('image/jpeg',0.82));
      };
      img.src=reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// Вкладки-заглушки («Приёмка», «Инвентаризация») убраны: они показывали только надпись
// «в разработке» и создавали впечатление недоделанного раздела. Вернуть их — одна строка,
// когда эти разделы действительно появятся. Функция renderWhSoon оставлена для этого.
const WH_TABS=[ // ключ, иконка, подпись, реализовано ли
  ['overview','🏠','Обзор',true],
  ['products','📦','Товары',true],
  ['receipts','📥','Приход',true],
  ['assembly','🚚','Сборка',true],
  ['wmsorders','🧾','Заказы',true],
  ['returns','↩️','Возвраты',true],
  ['docs','🗂','Документы',true],
  ['journal','📊','Движения',true],
  ['reports','📈','Отчёты',true],
  ['settings','⚙️','Настройки',true],
];
function whTabKeyFor(sub){ // внутренний whSub → ключ верхней вкладки (для подсветки активной)
  if(sub==='products')return'products';
  if(sub==='moves')return'moves';
  if(sub==='intake')return'returns';
  if(sub==='assembly'||sub==='assembly_courier'||sub==='assembly_mail')return'assembly';
  return sub; // overview / receiving / stocktake
}
/* ==================== ФИНАНСЫ ==================== */
// «Остаток кассы» и «Остаток партнёра» — это НЕ то, что вводит пользователь, а вычисляемый
// накопительный итог (снимок на момент этой проводки). Пересчитываем всю цепочку по кассе/партнёру
// в хронологическом порядке (по дате проводки, затем по времени создания) при каждом
// создании/редактировании/удалении проводки — так остатки всегда остаются верными, даже если
// проводку задним числом вставили в середину цепочки.
/* С 05.12.2026 (перенос «Оплат» старой CRM — 2,5 млн проводок) остатки пересчитывает БАЗА —
   fin_recalc, db/138: в браузере проводок больше нет, есть только открытая страница. Пересчёт идёт
   с позиции изменённой проводки (дата, время, порядок seq) — более ранние остатки не трогаются. */
async function finRecalc(kassaId,partnerId,pos){
  if(!pos||!pos.date||(!kassaId&&!partnerId))return;
  const {error}=await sb.rpc('fin_recalc',{p_kassa:kassaId||null,p_partner:partnerId||null,p_date:pos.date,p_at:pos.at||null,p_seq:pos.seq||null});
  if(error)toast('Остатки не пересчитаны: '+dbErrText(error));
}
const finPosOf=e=>e?{date:(e.entry_date||'').slice(0,10),at:e.created_at||null,seq:e.seq||null}:null;
async function recalcKassaBalances(kassaId,pos){await finRecalc(kassaId,null,pos);}
async function recalcPartnerBalances(partnerId,pos){await finRecalc(null,partnerId,pos);}
// универсальный поиск-с-подсказками — заменяет ненадёжный <datalist> (плохо работает на мобильных)
// собственным выпадающим списком под полем. inputId — id текстового поля, items — [{id,name}],
// onPick(item|null) — вызывается при выборе (null, если поле очистили)
function bindSearchDropdown(inputId,items,onPick){
  const inp=document.getElementById(inputId);if(!inp)return;
  // оборачиваем поле в свой собственный контейнер — чтобы выпадающий список позиционировался
  // строго под этим полем, независимо от того, как устроен родитель (flex-ряд фильтров и т.п.)
  // если функцию вызывают ПОВТОРНО на том же поле (например, список категорий сменился из-за
  // выбора другого Типа) — переиспользуем уже готовую обёртку, а не плодим новые вложенные
  let wrap=inp.parentElement,drop;
  const isColumnField=wrap&&getComputedStyle(wrap).flexDirection==='column';
  if(wrap&&wrap.classList&&wrap.classList.contains('ac-wrap')){
    drop=wrap.querySelector('.ac-dropdown');
  }else{
    wrap=document.createElement('span');
    wrap.className='ac-wrap';
    wrap.style.cssText=isColumnField?'position:relative;display:block;width:100%':'position:relative;display:inline-block';
    inp.parentElement.insertBefore(wrap,inp);
    wrap.appendChild(inp);
    if(isColumnField){inp.style.width='100%';inp.style.boxSizing='border-box';}
    drop=document.createElement('div');
    drop.className='ac-dropdown';drop.style.display='none';
    wrap.appendChild(drop);
  }
  let hiIdx=-1; // индекс подсвеченного стрелками пункта (-1 = ничего не подсвечено)
  const renderList=()=>{
    const q=inp.value.trim().toLowerCase();
    const matches=(q?items.filter(it=>(it.name||'').toLowerCase().includes(q)):items).slice(0,50);
    hiIdx=matches.length?0:-1; // по умолчанию подсвечен первый — Enter/Tab сразу же его и возьмут
    if(!matches.length){drop.innerHTML=`<div class="ac-empty">${q?'Ничего не найдено':'Список пуст'}</div>`;}
    else{drop.innerHTML=matches.map((it,i)=>`<div class="ac-item${i===0?' ac-hi':''}" data-acid="${it.id}">${esc(it.name)}</div>`).join('');}
    const pick=item=>{
      inp.value=item?item.name:'';
      inp.dataset.selid=item?item.id:'';
      drop.style.display='none';
      if(onPick)onPick(item||null);
    };
    const setHi=i=>{
      const els=[...drop.querySelectorAll('[data-acid]')];
      if(!els.length)return;
      hiIdx=(i+els.length)%els.length; // по кругу — со дна списка снова наверх, и наоборот
      els.forEach((el,idx)=>el.classList.toggle('ac-hi',idx===hiIdx));
      els[hiIdx].scrollIntoView({block:'nearest'});
    };
    drop.querySelectorAll('[data-acid]').forEach(el=>{
      // mousedown, а не click — срабатывает РАНЬШЕ blur поля, иначе список успевает закрыться
      // до того, как клик по нему засчитается
      el.onmousedown=ev=>{ev.preventDefault();pick(items.find(x=>x.id===el.dataset.acid));};
      el.onmouseenter=()=>{const els=[...drop.querySelectorAll('[data-acid]')];setHi(els.indexOf(el));};
    });
    drop._matches=matches;drop._pick=pick;drop._setHi=setHi;drop._getHi=()=>hiIdx;
    drop.style.display='block';
  };
  // печатают заново — прежний выбор больше не действует, пока не выберут снова из списка
  inp.addEventListener('input',()=>{inp.dataset.selid='';});
  inp.oninput=renderList;
  inp.onfocus=renderList;
  inp.onblur=()=>{setTimeout(()=>{drop.style.display='none';},120);};
  // ↑/↓ — двигают подсветку по списку; Tab/Enter — выбирают ИМЕННО подсвеченный пункт (по
  // умолчанию первый, если стрелками ничего не трогали)
  inp.onkeydown=ev=>{
    if(drop.style.display==='none')return;
    if(ev.key==='ArrowDown'){ev.preventDefault();drop._setHi((drop._getHi()<0?-1:drop._getHi())+1);return;}
    if(ev.key==='ArrowUp'){ev.preventDefault();drop._setHi((drop._getHi()<0?1:drop._getHi())-1);return;}
    if((ev.key==='Tab'||ev.key==='Enter')&&drop._matches&&drop._matches.length){
      const idx=drop._getHi()>=0?drop._getHi():0;
      drop._pick(drop._matches[idx]);
      if(ev.key==='Enter')ev.preventDefault(); // Enter не должен ещё и отправлять форму
      // Tab НЕ отменяем — фокус спокойно уходит на следующее поле, как обычно
    }
  };
}
function financeKassaName(id){return ((S.finance_kassa||[]).find(k=>k.id===id)||{}).name||'—';}
function isKassaTechnical(id){return !!((S.finance_kassa||[]).find(k=>k.id===id)||{}).is_technical;}
function isFinPartnerTechnical(id){return !!((S.finance_partners||[]).find(p=>p.id===id)||{}).is_technical;}
// текущий остаток — берём из САМОЙ СВЕЖЕЙ (по дате, затем по времени) проводки этой кассы/партнёра;
// если проводок ещё не было — остаток 0
// текущие остатки касс и партнёров отдаёт база одним запросом (fin_balances, db/138)
let _finBalLoading=null;
function finBalLoad(){
  if(_finBalLoading)return _finBalLoading;
  _finBalLoading=sb.rpc('fin_balances').then(({data,error})=>{
    S.finBal=(!error&&data)?data:{kassa:{},partner:{}};S.finBalAt=Date.now();
  }).catch(()=>{S.finBal={kassa:{},partner:{}};S.finBalAt=Date.now();}).finally(()=>{_finBalLoading=null;});
  return _finBalLoading;
}
function currentKassaBalance(kassaId){const b=S.finBal&&S.finBal.kassa;return b&&b[kassaId]!=null?Number(b[kassaId]):0;}
function currentPartnerBalance(partnerId){const b=S.finBal&&S.finBal.partner;return b&&b[partnerId]!=null?Number(b[partnerId]):0;}
function financeCategoryName(id){
  const exp=(S.finance_categories||[]).find(c=>c.id===id);if(exp)return exp.name;
  const inc=(S.finance_income_categories||[]).find(c=>c.id===id);if(inc)return inc.name;
  return '—';
}
/* «Отправка в город» (05.12.2026): категория с отметкой need_city требует город из «Курьерских городов»;
   старые «Отправка <город>» помечены archived — в новых проводках их нет, в старых видны как были */
function finCatNeedCity(id){const c=(S.finance_categories||[]).find(x=>x.id===id);return !!(c&&c.need_city);}
/* ПЕРЕВОД НАЛИЧНЫХ В БЕЗНАЛИЧНУЮ КАССУ (05.12.2026, просьба владельца). У категории расхода
   transfer_income_cat_id — категория прихода: проводка просит безналичную кассу-получателя и сразу
   создаёт в ней приход этой категории с пометкой, из какой кассы перевели (finance_entries.transfer_of —
   ссылка на расход). Правка суммы расхода правит и приход. */
function finCatTransfer(id){const c=(S.finance_categories||[]).find(x=>x.id===id);return (c&&c.transfer_income_cat_id)||'';}
function finCashlessList(){return (S.finance_kassa||[]).filter(k=>!k.archived&&k.kassa_type==='cashless').map(k=>({id:k.id,name:k.name})).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
function finTransferComment(src){return (finCatTransfer(src.category_id)?'Перевод наличных с кассы: ':'Вывод с кассы: ')+(financeKassaName(src.kassa_id)||'—')+(src.comment?' · '+src.comment:'');}
/* ВЫВОД (05.12.2026, просьба владельца): расход любой категории с партнёром «Вывод» требует кассу и
   категорию прихода — туда сразу пишется парный приход (тот же transfer_of). */
function finIsWithdrawPartner(pid){const p=(S.finance_partners||[]).find(x=>x.id===pid);return !!p&&(p.name||'').trim().toLowerCase()==='вывод';}
/* С 05.12.2026 (просьба владельца) парный приход — ТОЛЬКО при партнёре «Вывод»: выбрали «Вывод» —
   категория сама встаёт «Перевод наличных с кассы», категория прихода — из её transfer_income_cat_id
   («Приход наличных с кассы»), касса прихода обязательна. Без «Вывода» категория перевода приход не создаёт. */
function finPairMode(catId,type,partnerId){
  if(type==='expense'&&finIsWithdrawPartner(partnerId))return 'withdraw';
  return '';
}
function finWithdrawCat(){return (S.finance_categories||[]).find(c=>!c.archived&&(c.name||'').trim().toLowerCase()==='перевод наличных с кассы')||null;}
/* курьерские кассы — касса города, название которой начинается с номера курьера («1016 Фухрат Алматы»);
   в новую проводку их не предлагаем (просьба владельца 05.12.2026) */
function finIsCourierKassa(k){return !!k&&k.kassa_type!=='cashless'&&/^\s*\d/.test(k.name||'');}
/* «активная» касса — ровно то, что видно в справочнике «Кассы» (05.12.2026): не скрыта, название не с цифры,
   есть проводки за 2026 год. Списки кассы в НОВОЙ проводке — те же самые. Пока счётчик не загружен — без условия по проводкам */
function finKassaActive(k){return !!k&&!k.archived&&!/^\s*\d/.test(k.name||'')&&(!finKassaUsed||finKassaUsed.has(k.id)||finKassaFresh(k));}
/* касса, заведённая у нас за последние 7 дней, видна и без проводок — иначе первую проводку по ней не сделать */
function finKassaFresh(k){return !k.legacy_id&&k.created_at&&(Date.now()-new Date(k.created_at).getTime())<7*864e5;}
function finKassaNewList(){if(!finKassaUsed)finKassaUsedLoad();return (S.finance_kassa||[]).filter(finKassaActive).map(k=>({id:k.id,name:k.name})).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
function finKassaAllList(){if(!finKassaUsed)finKassaUsedLoad();return (S.finance_kassa||[]).filter(finKassaActive).map(k=>({id:k.id,name:k.name})).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
function finIncomeCatList(){return finCatRowsKeep(S.finance_income_categories||[]).map(c=>({id:c.id,name:c.name})).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
/* показывает/прячет поля «касса получатель» и «категория прихода» по режиму; списки кассы меняются */
function finPairUi(o){
  const mode=finPairMode(o.catId(),o.type(),o.partnerId());
  const box=$(o.box);if(box)box.style.display=mode?'':'none';
  const tb=$(o.tiBox);if(tb)tb.style.display=mode==='withdraw'?'':'none';
  // категория прихода подставляется сама из категории расхода; выбранную руками не трогаем
  const ti=$(o.ti);
  if(ti&&mode==='withdraw'){const auto=finCatTransfer(o.catId());
    if(auto&&(!ti.dataset.selid||ti.dataset.auto==='1')&&ti.dataset.selid!==auto){ti.value=financeCategoryName(auto);ti.dataset.selid=auto;ti.dataset.auto='1';}
    else if(!auto&&ti.dataset.auto==='1'){ti.value='';ti.dataset.selid='';ti.dataset.auto='';}}
  const tk=$(o.tk);
  if(tk&&tk.dataset.mode!==mode){tk.dataset.mode=mode;tk.value='';tk.dataset.selid='';
    tk.placeholder=mode==='transfer'?'Касса получатель…':'Касса, куда приход…';
    bindSearchDropdown(o.tk,finKassaAllList());}
  if(o.label&&$(o.label))$(o.label).textContent=mode==='transfer'?'Касса получатель':'Касса, куда продублировать приход';
  if(o.hint&&$(o.hint))$(o.hint).textContent=mode==='transfer'?'В неё сразу запишется приход с пометкой кассы, откуда перевели':'В неё сразу запишется приход выбранной категории с пометкой «Вывод с кассы …»';
  return mode;
}
function finPairRead(mode,tkId,tiId,kassaId){
  if(!mode)return {ok:true};
  const tk=((($(tkId)||{}).dataset||{}).selid)||'';
  if(!tk){toast(mode==='transfer'?'Выберите кассу-получателя из списка':'Партнёр «Вывод»: выберите кассу, куда продублировать приход');return {ok:false};}
  if(tk===kassaId){toast('Касса прихода совпадает с кассой расхода');return {ok:false};}
  let inc='';
  if(mode==='withdraw'){inc=((($(tiId)||{}).dataset||{}).selid)||'';if(!inc){toast('Партнёр «Вывод»: выберите категорию прихода из списка');return {ok:false};}}
  return {ok:true,tk,inc};
}
async function finTransferPair(src,targetId,incOverride){
  const incCat=incOverride||finCatTransfer(src.category_id);if(!incCat||!targetId)return true;
  const row={entry_date:src.entry_date,kassa_id:targetId,partner_id:src.partner_id||null,type:'income',amount:src.amount,category_id:incCat,
    comment:finTransferComment(src),manager_id:src.manager_id||null,manager_name:src.manager_name||'',transfer_of:src.id};
  const u=await dbInsert('finance_entries',row);
  if(!u){alert('Расход сохранён, но приход в кассу «'+financeKassaName(targetId)+'» не создан. Внесите его вручную: категория «'+financeCategoryName(incCat)+'», сумма '+src.amount+'.');return false;}
  await finRecalc(targetId,src.partner_id||null,finPosOf(u));return true;
}
/* парная проводка: правка суммы работает в обе стороны (05.12.2026, просьба владельца) —
   правят расход → приход получает сумму и комментарий; правят приход → сумма уходит в расход-родитель */
async function finTransferSync(src){
  if(src.transfer_of){
    const {data:par}=await sb.from('finance_entries').select('id,kassa_id,partner_id,amount,entry_date').eq('id',src.transfer_of).maybeSingle();
    // партнёр у пары главный в расходе: из прихода в расход идёт только сумма, а партнёр прихода
    // возвращается к партнёру расхода (иначе устаревшая карточка прихода стирала «Вывод» у обоих)
    if(par&&(par.partner_id||null)!==(src.partner_id||null)){
      const u2=await dbUpdate('finance_entries',src.id,{partner_id:par.partner_id||null});
      if(u2){const old=src.partner_id;Object.assign(src,u2);const d={date:(src.entry_date||'').slice(0,10)};await finRecalc(src.kassa_id,par.partner_id||null,d);if(old)await finRecalc(null,old,d);}
    }
    if(par&&Number(par.amount)!==Number(src.amount)){
      const u=await dbUpdate('finance_entries',par.id,{amount:src.amount});
      if(u)await finRecalc(par.kassa_id,par.partner_id||null,{date:(par.entry_date||'').slice(0,10)});
      else alert('Сумма прихода изменена, но в парном расходе не обновилась — поправьте его вручную.');
    }
    return;
  }
  if(src.type!=='expense')return;
  const {data}=await sb.from('finance_entries').select('id,kassa_id,partner_id,amount,entry_date,created_at,seq').eq('transfer_of',src.id);
  for(const p of data||[]){const pid=src.partner_id||null;const sd=(src.entry_date||'').slice(0,10);const u=await dbUpdate('finance_entries',p.id,{amount:src.amount,comment:finTransferComment(src),partner_id:pid,...(sd?{entry_date:sd}:{})});
    if(u){const d={date:[(p.entry_date||'').slice(0,10),sd].filter(Boolean).sort()[0]};await finRecalc(p.kassa_id,pid,d);if(p.partner_id&&p.partner_id!==pid)await finRecalc(null,p.partner_id,d);}}
}
function finCityName(id){return ((S.courier_cities||[]).find(c=>c.id===id)||{}).name||'';}
/* ЗАРПЛАТА: ОТДЕЛ, ДОЛЖНОСТЬ, СОТРУДНИК (05.12.2026, просьба владельца). Категория с отметкой need_staff
   («Зарплата») просит в проводке отдел, должность и сотрудника (finance_entries.department_id, position,
   staff_id). Сотрудник обязателен; выбор сотрудника подставляет его должность и отдел этой должности,
   отдел и должность сужают список сотрудников. Списки — из «Сотрудников» и справочника отделов. */
function finCatNeedStaff(id){const c=(S.finance_categories||[]).find(x=>x.id===id);return !!(c&&c.need_staff);}
let _finStaffLoading=null,_finStaffTried=false;
function finStaffReady(){return !!(S.profiles&&S.profiles.length&&deptList!==null);}
function finStaffEnsure(){
  if(finStaffReady())return Promise.resolve(true);
  if(_finStaffLoading)return _finStaffLoading;
  _finStaffTried=true;
  _finStaffLoading=(async()=>{
    try{if(!S.profiles||!S.profiles.length)S.profiles=await dbList('profiles',{order:'full_name'});}catch(e){S.profiles=S.profiles||[];}
    if(deptList===null)await deptLoad();
    for(let i=0;i<50&&deptList===null;i++)await new Promise(r=>setTimeout(r,100)); // список грузит другой раздел
    return true;
  })().finally(()=>{_finStaffLoading=null;});
  return _finStaffLoading;
}
function finStaffName(id){const p=(S.profiles||[]).find(x=>x.id===id);return p?(p.full_name||p.email||'—'):'';}
function finDeptList(){return deptAll().slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru')).map(d=>({id:d.id,name:d.name}));}
function finPosAll(){const set=new Set();(S.profiles||[]).forEach(p=>deptPositions(p).forEach(x=>{if(x)set.add(x);}));
  return [...set].sort((a,b)=>a.localeCompare(b,'ru'));}
// сотрудники с учётом выбранных отдела и должности
function finStaffList(deptId,pos){return (S.profiles||[]).filter(p=>(!deptId||deptInDept(p.id,deptId))&&(!pos||deptPositions(p).includes(pos)))
  .slice().sort((a,b)=>(a.full_name||'').localeCompare(b.full_name||'','ru'))
  .map(p=>({id:p.id,name:(p.full_name||p.email||'—')+((p.position)?' — '+p.position:'')}));}
function finPosList(deptId){const set=new Set();(S.profiles||[]).forEach(p=>deptPositions(p).forEach(x=>{if(x&&(!deptId||deptOfPos(p.id,x)===deptId||deptPctOfPos(p.id,x)===deptId))set.add(x);}));
  return [...set].sort((a,b)=>a.localeCompare(b,'ru')).map(x=>({id:x,name:x}));}
/* Привязка трёх полей. ids — {dept,pos,staff} — id полей ввода; e — проводка (для начальных значений). */
function finStaffBind(ids,e){
  const D=$(ids.dept),P=$(ids.pos),T=$(ids.staff);if(!D||!P||!T)return;
  const go=()=>{
    const dId=D.value.trim()?(D.dataset.selid||''):'';const pos=P.value.trim()?(P.dataset.selid||''):'';
    bindSearchDropdown(ids.dept,finDeptList(),it=>{if(it&&T.dataset.selid&&!deptInDept(T.dataset.selid,it.id)){T.value='';T.dataset.selid='';}go();});
    bindSearchDropdown(ids.pos,finPosList(dId),it=>{if(it&&T.dataset.selid&&!deptPositions((S.profiles||[]).find(x=>x.id===T.dataset.selid)).includes(it.id)){T.value='';T.dataset.selid='';}go();});
    bindSearchDropdown(ids.staff,finStaffList(dId,pos),it=>{
      if(it){const pr=(S.profiles||[]).find(x=>x.id===it.id);T.value=finStaffName(it.id);
        const ps=pos&&deptPositions(pr).includes(pos)?pos:(deptPositions(pr)[0]||'');
        if(ps){P.value=ps;P.dataset.selid=ps;}
        const dd=dId&&deptInDept(it.id,dId)?dId:deptOfPos(it.id,ps);
        if(dd){D.value=deptName(dd);D.dataset.selid=dd;}}
      go();});
    if(ids.onChange)ids.onChange(dId,pos);
  };
  [D,P].forEach(el=>el.addEventListener('input',()=>{if(!el.value.trim()){el.dataset.selid='';go();}}));
  finStaffEnsure().then(go);
}
// чтение трёх полей; null — ошибка (тост уже показан)
function finStaffRead(ids){
  const g=id=>{const el=$(id);return el?{v:el.value.trim(),id:el.dataset.selid||''}:{v:'',id:''};};
  const d=g(ids.dept),p=g(ids.pos),t=g(ids.staff);
  if(d.v&&!d.id){toast('Выберите отдел из списка или очистите поле');return null;}
  if(p.v&&!p.id){toast('Выберите должность из списка или очистите поле');return null;}
  if(!t.id||!t.v){toast('Выберите сотрудника из списка');return null;}
  return {department_id:d.v?d.id:null,position:p.v?p.id:null,staff_id:t.id};
}
/* ВЕДОМОСТЬ ПО ОТДЕЛУ (05.12.2026, просьба владельца). В карточке новой проводки по «Зарплате» выбрали отдел —
   ниже список его сотрудников с галочками и «Выбрать всех»; напротив каждого — ЗП за его расчётный период
   (profiles.pay_period: ежедневно / еженедельно / по полмесяца / раз в месяц), сумму можно поправить. «Сохранить» создаёт
   по проводке на каждого отмеченного. ЗП за месяц — fin_salary_totals(месяц): запись ЗП месяца из «Прибыли»
   (с переносом из прошлых месяцев), а без неё — постоянный оклад. За полмесяца — отдельный расчёт за 1–15 или 16–конец (ниже), за день — месяц ÷ дней в месяце. */
let finSalCache={};
/* half — 1 (1–15 число) или 2 (16–конец): ЗП сотрудника «по полмесяца» (17.12.2026, просьба владельца). База считает
   объём заказов только за эти дни (по тому же источнику, что запись ЗП: «Оплачен» по дате оплаты и т. д.), а оклад
   и сумма «вручную» — половина месячных. Раньше бралась ЗП за месяц на сегодняшний день и делилась пополам. */
function finSalLoad(month,half){
  const key=month+'|'+(half||'');
  if(finSalCache[key])return Promise.resolve(finSalCache[key]);
  const args={p_month:month};if(half)args.p_half=half;
  return sb.rpc('fin_salary_totals',args).then(({data,error})=>{
    if(error){finSalCache[key]={_err:dbErrText(error)};return finSalCache[key];}
    finSalCache[key]=data||{};setTimeout(()=>{delete finSalCache[key];},120000);return finSalCache[key];});
}
// какую половину месяца платим по умолчанию: с 16-го — 1–15 этого месяца, до 16-го — 16–конец прошлого
function finHalfDefault(){const t=localToday();const d=+t.slice(8,10);
  if(d>=16)return {month:t.slice(0,7),half:1};
  const [y,m]=t.slice(0,7).split('-').map(Number);const pm=m===1?(y-1)+'-12':y+'-'+String(m-1).padStart(2,'0');return {month:pm,half:2};}
function finHalfLabel(month,half){const [y,m]=month.split('-').map(Number);const last=new Date(y,m,0).getDate();
  const mn=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'][m-1];
  return half===1?'1–15 '+mn:'16–'+last+' '+mn;}
/* ЗП КУРЬЕРОВ (17.12.2026, просьба владельца «и курьеров сделай»): у сотрудника с номером курьера к сумме добавляются
   ставки «Зарплаты курьера» за заказы, которым он поставил статус в расчётный период — fin_courier_pay(с, по), то же
   правило, что в его отчёте (рабочий день с 04:00). Период: «по полмесяца» — выбранная половина, «за неделю» — прошлая
   неделя пн–вс, «за день» — вчера, «за месяц» и не задан — с 1-го числа по сегодня. */
let finCpCache={};
function finCpLoad(r){
  const key=r.from+'|'+r.to;
  if(finCpCache[key])return Promise.resolve(finCpCache[key]);
  return sb.rpc('fin_courier_pay',{p_from:r.from,p_to:r.to}).then(({data,error})=>{
    finCpCache[key]=error?{_err:dbErrText(error)}:(data||{});setTimeout(()=>{delete finCpCache[key];},120000);return finCpCache[key];});
}
function finDayAdd(d,n){const x=new Date(d+'T12:00:00');x.setDate(x.getDate()+n);return x.toISOString().slice(0,10);}
function finCourierRange(per,hp){
  const t=localToday();const ddmm=d=>d.slice(8,10)+'.'+d.slice(5,7);
  let from,to;
  if(per==='half'){const [y,m]=hp.month.split('-').map(Number);const last=new Date(y,m,0).getDate();
    from=hp.month+'-'+(hp.half===1?'01':'16');to=hp.month+'-'+(hp.half===1?'15':String(last));}
  else if(per==='daily'){from=to=finDayAdd(t,-1);}
  else if(per==='week'){const wd=(new Date(t+'T12:00:00').getDay()+6)%7;to=finDayAdd(t,-wd-1);from=finDayAdd(to,-6);}
  else{from=t.slice(0,8)+'01';to=t;}
  return {from,to,label:from===to?ddmm(from):ddmm(from)+'–'+ddmm(to)};
}
const FIN_PAY_PERIOD={daily:'за день',week:'за неделю',half:'за ½ месяца',month:'за месяц'};
function finSalForPeriod(monthTotal,per,month){
  const t=Number(monthTotal)||0;if(!t)return 0;
  if(per==='half')return Math.round(t); // уже за полмесяца — fin_salary_totals(месяц, половина)
  if(per==='daily'){const [y,m]=month.split('-').map(Number);return Math.round(t/new Date(y,m,0).getDate());}
  if(per==='week'){const [y,m]=month.split('-').map(Number);return Math.round(t*7/new Date(y,m,0).getDate());}
  return Math.round(t);
}
/* Ведомость — общая для карточки и для строки новой проводки (просьба владельца 05.12.2026: «в строке нету»).
   o: {box, dept, cat, amount, one, after} — id элементов; one — обёртка поля «Сотрудник», прячется, когда отмечен хоть один. */
/* (17.12.2026) курьеры в ведомости ЗП — группами по городу из карточки сотрудника; у города своя галочка и сумма */
function finPrListHtml(people,row){
  if(!people.some(p=>p.courier_no!=null))return people.map(row).join('');
  const cn=id=>((S.cities||[]).find(c=>c.id===id)||{}).name||'';
  const g=new Map();people.forEach(p=>{const k=p.city_id&&cn(p.city_id)?p.city_id:'-';if(!g.has(k))g.set(k,[]);g.get(k).push(p);});
  const ks=[...g.keys()].sort((a,b)=>a==='-'?1:b==='-'?-1:cn(a).localeCompare(cn(b),'ru'));
  return ks.map(k=>`<div class="fe-pr-city" data-prcg="${esc(k)}"><label class="fe-pr-cityh"><input type="checkbox" data-prcity="${esc(k)}"> <b>${esc(k==='-'?'Город не указан':cn(k))}</b> <span>${g.get(k).length} чел.</span><span class="fe-pr-csum" data-prcsum="${esc(k)}"></span></label>${g.get(k).map(row).join('')}</div>`).join('');
}
function finPayrollUi(o){
  let sel=null;const month=localToday().slice(0,7);let hp=finHalfDefault();
  let resp='',respAll=false,rowDept={}; // (19.12.2026) «Ответственный по ЗП»: отбор его сотрудников, при «из всех отделов» — по всем отделам
  const B=()=>$(o.box);
  const num=v=>parseFloat(String(v).replace(/\s/g,'').replace(',','.'));
  const sync=()=>{
    const box=B();if(!box)return;
    const on=[...box.querySelectorAll('[data-prid]')].filter(x=>x.checked);let sum=0;
    on.forEach(c=>{sum+=num(box.querySelector(`[data-pramt="${c.dataset.prid}"]`).value)||0;});
    const tot=box.querySelector('.fe-pr-tot');if(tot)tot.innerHTML=on.length?`Отмечено: <b>${on.length}</b> · к выплате <b>${Math.round(sum).toLocaleString('ru-RU')} ₸</b> — создастся ${on.length} проводк${on.length===1?'а':(on.length<5?'и':'')}`:'Никто не отмечен — проводка по одному сотруднику из поля «Сотрудник»';
    box.querySelectorAll('[data-prcity]').forEach(cc=>{const g=box.querySelector(`[data-prcg="${cc.dataset.prcity}"]`);if(!g)return;const cs=[...g.querySelectorAll('[data-prid]')];const k=cs.filter(c=>c.checked).length;cc.checked=!!cs.length&&k===cs.length;cc.indeterminate=k>0&&k<cs.length;
      let t=0;cs.forEach(c=>{t+=num(g.querySelector(`[data-pramt="${c.dataset.prid}"]`).value)||0;});const sm=box.querySelector(`[data-prcsum="${cc.dataset.prcity}"]`);if(sm)sm.textContent=Math.round(t).toLocaleString('ru-RU')+' ₸';});
    const all=box.querySelector('[data-prall]');if(all){const n=box.querySelectorAll('[data-prid]').length;all.checked=!!n&&on.length===n;all.indeterminate=on.length>0&&on.length<n;}
    const one=$(o.one);if(one)one.style.display=on.length?'none':'';
    const amt=$(o.amount);if(amt){amt.readOnly=!!on.length;if(on.length)amt.value=String(Math.round(sum));}
    sel=on.length?new Map(on.map(c=>[c.dataset.prid,num(box.querySelector(`[data-pramt="${c.dataset.prid}"]`).value)])):null;
    if(sel)sel._dept=rowDept;
    if(o.after)o.after();
  };
  const hide=()=>{const box=B();if(box){box.style.display='none';box.innerHTML='';}sel=null;const one=$(o.one);if(one)one.style.display='';if($(o.amount))$(o.amount).readOnly=false;if(o.toggle)o.toggle(false);};
  const draw=async(dId,pos)=>{
    const box=B();if(!box)return;
    if(!dId||!finCatNeedStaff(($(o.cat).dataset||{}).selid)){hide();return;}
    box.style.display='';if(o.toggle)o.toggle(true);box.innerHTML='<div class="fe-pr-head">Загружаем сотрудников отдела…</div>';
    const byNm=(a,b)=>(a.full_name||'').localeCompare(b.full_name||'','ru');
    const deptPeople=(S.profiles||[]).filter(p=>deptInDept(p.id,dId)&&(!pos||deptPositions(p).includes(pos))).sort(byNm);
    const respIds=[...new Set((S.profiles||[]).map(p=>p.salary_resp_id).filter(Boolean))];
    if(resp&&!respIds.includes(resp)){resp='';respAll=false;}
    const people=!resp?deptPeople:(respAll?(S.profiles||[]).filter(p=>p.salary_resp_id===resp&&p.emp_status!=='fired').sort(byNm):deptPeople.filter(p=>p.salary_resp_id===resp));
    rowDept={};people.forEach(p=>{rowDept[p.id]=deptInDept(p.id,dId)?dId:(typeof deptOf==='function'?deptOf(p.id):'')||null;});
    const pnm=id=>((S.profiles||[]).find(x=>x.id===id)||{}).full_name||'—';
    const respHtml=respIds.length?`<div class="fe-pr-half">Ответственный по ЗП: <select data-prresp><option value="">все сотрудники отдела</option>${respIds.map(r=>({r,n:pnm(r),d:deptPeople.filter(p=>p.salary_resp_id===r).length,a:(S.profiles||[]).filter(p=>p.salary_resp_id===r&&p.emp_status!=='fired').length})).sort((x,y)=>(y.d-x.d)||x.n.localeCompare(y.n,'ru')).map(x=>`<option value="${esc(x.r)}" ${x.r===resp?'selected':''}>${esc(x.n)} — в отделе ${x.d} · всего ${x.a}</option>`).join('')}</select>${resp?` <label style="white-space:nowrap"><input type="checkbox" data-prrall ${respAll?'checked':''}> из всех отделов</label>`:''}</div>`:'';
    const respBind=()=>{const rs=box.querySelector('[data-prresp]');if(rs)rs.onchange=()=>{resp=rs.value;if(!resp)respAll=false;draw(dId,pos);};
      const ra=box.querySelector('[data-prrall]');if(ra)ra.onchange=()=>{respAll=ra.checked;draw(dId,pos);};};
    const anyHalf=people.some(p=>p.pay_period==='half');
    const [salM,salH]=await Promise.all([finSalLoad(month),anyHalf?finSalLoad(hp.month,hp.half):Promise.resolve({})]);
    if((($(o.dept)||{}).dataset||{}).selid!==dId)return;
    const sal=salM._err?salM:(salH._err?salH:salM);
    // (19.12.2026) у сотрудника с должностями в разных отделах — только ЗП должностей ЭТОГО отдела (оклад / проценты — deptShareOf)
    const salOf=p=>{const src=p.pay_period==='half'?salH:salM;const pm=src&&src._pos&&src._pos[p.id];
      if(!pm||typeof deptShareOf!=='function'||respAll)return src[p.id];
      let t=0;Object.keys(pm).forEach(ps=>{if(pos&&ps!==pos)return;const r=pm[ps]||{},sh=deptShareOf(p.id,ps,dId);
        if(sh==='all')t+=+r.t||0;else if(sh==='base')t+=+r.b||0;else if(sh==='pct')t+=Math.max(0,(+r.t||0)-(+r.b||0));});
      return Math.round(t);};
    const posIn=p=>{const a=deptPositions(p).filter(x=>x&&(respAll||typeof deptShareOf!=='function'||deptShareOf(p.id,x,dId)));return a.length?a:deptPositions(p).filter(Boolean);};
    const cpR={};people.forEach(p=>{if(p.courier_no!=null){const r=finCourierRange(p.pay_period||'',hp);cpR[p.id]=r;}});
    const cpKeys=[...new Set(Object.values(cpR).map(r=>r.from+'|'+r.to))];
    const cpRes={};await Promise.all(cpKeys.map(k=>{const [from,to]=k.split('|');return finCpLoad({from,to}).then(d=>{cpRes[k]=d;});}));
    if((($(o.dept)||{}).dataset||{}).selid!==dId)return;
    const cpOf=p=>{const r=cpR[p.id];if(!r)return null;const d=cpRes[r.from+'|'+r.to]||{};return {r,err:d._err,v:Number(d[p.id])||0};};
    const hpOpts=(()=>{const a=[];const t=localToday();let [y,m]=t.slice(0,7).split('-').map(Number);
      for(let i=0;i<3;i++){const mm=y+'-'+String(m).padStart(2,'0');a.push([mm,2],[mm,1]);m--;if(!m){m=12;y--;}}
      return a.filter(([mm,h])=>!(mm===t.slice(0,7)&&h===2));})();
    if(!people.length){box.innerHTML=respHtml+'<div class="fe-pr-head">'+(resp?'У ответственного нет сотрудников в этом отделе — отметьте «из всех отделов».':'В отделе нет сотрудников'+(pos?' с этой должностью':'')+'.')+'</div>';respBind();sync();return;}
    box.innerHTML=`<div class="fe-pr-head"><label><input type="checkbox" data-prall> Выбрать всех</label><span>Отдел «${esc(deptName(dId))}» · ЗП за расчётный период · ${esc(['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'][+month.slice(5)-1]+' '+month.slice(0,4))}</span></div>
      ${respHtml}${anyHalf?`<div class="fe-pr-half">«По полмесяца» — за <select data-prhalf>${hpOpts.map(([mm,h])=>`<option value="${mm}|${h}" ${mm===hp.month&&h===hp.half?'selected':''}>${esc(finHalfLabel(mm,h)+' '+mm.slice(0,4))}</option>`).join('')}</select> · заказы за эти дни, оклад — половина</div>`:''}
      ${sal._err?`<div class="fe-pr-err">Суммы ЗП не загрузились: ${esc(sal._err)} — впишите руками</div>`:''}
      <div class="fe-pr-list">${finPrListHtml(people,p=>{const per=p.pay_period||'';const cp=cpOf(p);const amt=(sal._err?0:finSalForPeriod(salOf(p),per,month))+(cp&&!cp.err?cp.v:0);
        return `<label class="fe-pr-row"><input type="checkbox" data-prid="${p.id}"><span class="fe-pr-nm">${esc(p.full_name||p.email||'—')}<small>${esc([posIn(p).join(', '),per?(per==='half'?'за '+finHalfLabel(hp.month,hp.half):FIN_PAY_PERIOD[per]):'период не задан — за месяц',cp?(cp.err?'ставки курьера не загрузились':'ставки курьера за '+cp.r.label+': '+Math.round(cp.v).toLocaleString('ru-RU')+' ₸'):''].filter(Boolean).join(' · '))}</small></span>
          <input type="text" inputmode="decimal" data-pramt="${p.id}" value="${amt||''}" placeholder="0"><span class="fe-pr-cur">₸</span></label>`;})}</div>
      <div class="fe-pr-tot"></div>`;
    respBind();
    const hs=box.querySelector('[data-prhalf]');if(hs)hs.onchange=()=>{const [mm,h]=hs.value.split('|');hp={month:mm,half:+h};draw(dId,pos);};
    box.querySelector('[data-prall]').onchange=ev=>{box.querySelectorAll('[data-prid]').forEach(c=>c.checked=ev.target.checked);sync();};
    box.querySelectorAll('[data-prid]').forEach(c=>c.onchange=sync);
    box.querySelectorAll('[data-prcity]').forEach(cc=>cc.onchange=()=>{box.querySelectorAll(`[data-prcg="${cc.dataset.prcity}"] [data-prid]`).forEach(c=>c.checked=cc.checked);sync();});
    box.querySelectorAll('[data-pramt]').forEach(a=>{a.oninput=()=>{const c=box.querySelector(`[data-prid="${a.dataset.pramt}"]`);if(c&&!c.checked&&a.value.trim())c.checked=true;sync();};a.onclick=ev=>ev.stopPropagation();a.onkeydown=ev=>ev.stopPropagation();});
    sync();
  };
  return {draw,get:()=>sel};
}
// сохранение ведомости: по проводке на каждого отмеченного. base — общие поля проводки. true — сохранено, false — ошибка
async function finPayrollSave(pr,base,dId,pos){
  // партнёр не выбран — «кур служба» (просьба владельца 18.12.2026): иначе ЗП не видна в отборе расходов курслужбы
  if(!base.partner_id)base={...base,partner_id:FIN_PARTNER_COURIER};
  const bad=[...pr].find(([,a])=>!isFinite(a)||a<0);if(bad){toast('Сумма у «'+finStaffName(bad[0])+'» — число, 0 или больше');return false;}
  const rows=[...pr].map(([sid,a])=>{const pp=(S.profiles||[]).find(x=>x.id===sid);
    const dd=(pr._dept&&Object.prototype.hasOwnProperty.call(pr._dept,sid))?pr._dept[sid]:dId;
    const ps=(dd===dId&&pos)||deptPositions(pp).find(x=>x&&deptOfPos(sid,x)===dd)||deptPositions(pp)[0]||null;
    return {...base,amount:Math.round(a*100)/100,department_id:dd||null,position:ps||null,staff_id:sid,city_id:null};});
  const {data,error}=await sb.from('finance_entries').insert(rows).select();
  if(error){toast('Не сохранено: '+dbErrText(error));return false;}
  const first=(data||[]).slice().sort((x,y)=>(x.seq||0)-(y.seq||0))[0];
  await finRecalc(base.kassa_id,base.partner_id,finPosOf(first));
  logAction('create','finance_entries',{entity_label:`Зарплата по отделу «${deptName(dId)}», проводок: ${rows.length}`,meta:{dept:dId,n:rows.length,sum:rows.reduce((a,r)=>a+r.amount,0)}});
  finInvalidate();finBalLoad();
  toast('Создано проводок: '+rows.length);
  return true;
}
const FIN_STAFF_NONE={department_id:null,position:null,staff_id:null};
function finCatLabel(e){const n=financeCategoryName(e.category_id);const sb2=e.subcategory_id?finSubName(e.subcategory_id):'';const c=e.city_id?finCityName(e.city_id):'';return [n,sb2,c].filter(Boolean).join(' · ');}
/* ПОДКАТЕГОРИИ (05.12.2026, db/140): у категории прихода или расхода — свой список подкатегорий
   (finance_subcategories), в проводке подкатегория необязательна (finance_entries.subcategory_id).
   Не удаляются, а скрываются (archived) — как категории: старые проводки показывают их как были */
let _finSubLoading=null;
function finSubReady(){return Array.isArray(S.finance_subcategories);}
function finSubLoad(force){
  if(_finSubLoading)return _finSubLoading;
  if(finSubReady()&&!force)return Promise.resolve();
  _finSubLoading=sb.from('finance_subcategories').select('*').order('name').then(({data,error})=>{
    S.finance_subcategories=error?(S.finance_subcategories||[]):(data||[]);
  }).catch(()=>{S.finance_subcategories=S.finance_subcategories||[];}).finally(()=>{_finSubLoading=null;});
  return _finSubLoading;
}
function finSubsOf(catId,withArchived){return (S.finance_subcategories||[]).filter(x=>x.category_id===catId&&(withArchived||!x.archived)).sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru'));}
function finSubName(id){return ((S.finance_subcategories||[]).find(x=>x.id===id)||{}).name||'';}
function finSubPickList(catId){return catId?finSubsOf(catId).map(x=>({id:x.id,name:x.name})):[];}
// подкатегория из поля проводки — только если она правда этой категории
function finSubVal(inpId,catId){const el=$(inpId);const v=el&&el.dataset&&el.dataset.selid;return v&&(S.finance_subcategories||[]).some(x=>x.id===v&&x.category_id===catId)?v:null;}
// показать/спрятать поле подкатегории под выбранную категорию; keep — оставить выбранное значение
function finSubBind(boxId,inpId,catId,keep){
  const box=$(boxId),inp=$(inpId);if(!box||!inp)return;
  const list=finSubPickList(catId);
  box.style.display=list.length||(keep&&inp.dataset.selid)?'':'none';
  if(!keep||!list.some(x=>x.id===inp.dataset.selid)){if(!(keep&&inp.dataset.selid)){inp.value='';inp.dataset.selid='';}}
  bindSearchDropdown(inpId,list);
}
// ячейка справочника категорий: подкатегории и кнопка
function finSubCell(c,kind){
  const subs=finSubsOf(c.id);
  const names=subs.slice(0,4).map(x=>`<span class="fin-subchip">${esc(x.name)}</span>`).join('')+(subs.length>4?`<span class="fin-subchip more">ещё ${subs.length-4}</span>`:'');
  return `<td data-label="Подкатегории">${names}${(dirCan('create')||dirCan('edit')||subs.length)?` <button class="btn sm ghost" data-finsub="${c.id}" data-finsubkind="${kind}">${subs.length?'Просмотреть/изменить':'＋ Подкатегории'}</button>`:(subs.length?'':'<span class="wh-cat">—</span>')}</td>`;
}
const FIN_SUB_COL=kind=>({key:'subs',label:'Подкатегории',text:c=>finSubsOf(c.id).map(x=>x.name).join(', '),cell:c=>finSubReady()?finSubCell(c,kind).replace(/^<td[^>]*>|<\/td>$/g,''):'…'});
function finSubModal(catId,kind){
  const catName=financeCategoryName(catId);
  const canC=dirCan('create'),canE=dirCan('edit');
  const draw=()=>{
    const subs=finSubsOf(catId),hid=finSubsOf(catId,true).filter(x=>x.archived);
    $('fsm_list').innerHTML=(subs.length?subs.map(x=>`<div class="fsm-row" data-id="${x.id}">
        ${canE?`<input class="fsm-name" value="${esc(x.name)}" data-was="${esc(x.name)}">`:`<span class="fsm-txt">${esc(x.name)}</span>`}
        ${canE?`<button class="btn sm ghost" data-fsmsave="${x.id}" style="display:none">Сохранить</button><button class="btn sm ghost" data-fsmhide="${x.id}" title="Скрыть: в новых проводках не будет, в старых останется">Скрыть</button>`:''}
      </div>`).join(''):'<div class="wh-cat" style="padding:6px 0">Подкатегорий пока нет</div>')
      +(hid.length?`<details class="fsm-hid"><summary>Скрытые — ${hid.length}</summary>${hid.map(x=>`<div class="fsm-row"><span class="fsm-txt">${esc(x.name)}</span>${canE?`<button class="btn sm ghost" data-fsmback="${x.id}">Вернуть</button>`:''}</div>`).join('')}</details>`:'');
    const L=$('fsm_list');
    L.querySelectorAll('.fsm-name').forEach(inp=>{const b=L.querySelector(`[data-fsmsave="${inp.closest('.fsm-row').dataset.id}"]`);
      inp.oninput=()=>{b.style.display=inp.value.trim()&&inp.value.trim()!==inp.dataset.was?'':'none';};
      inp.onkeydown=ev=>{if(ev.key==='Enter'){ev.preventDefault();if(b.style.display!=='none')b.click();}};});
    L.querySelectorAll('[data-fsmsave]').forEach(b=>b.onclick=async()=>{const id=b.dataset.fsmsave;const name=L.querySelector(`.fsm-row[data-id="${id}"] .fsm-name`).value.trim();
      if(finSubsOf(catId,true).some(x=>x.id!==id&&x.name.trim().toLowerCase()===name.toLowerCase())){toast('Такая подкатегория уже есть');return;}
      const u=await dbUpdate('finance_subcategories',id,{name});if(!u)return;Object.assign(S.finance_subcategories.find(x=>x.id===id),u);toast('Переименовано');draw();after();});
    const arch=async(id,v)=>{const u=await dbUpdate('finance_subcategories',id,{archived:v});if(!u)return;Object.assign(S.finance_subcategories.find(x=>x.id===id),u);toast(v?'Скрыта':'Возвращена');draw();after();};
    L.querySelectorAll('[data-fsmhide]').forEach(b=>b.onclick=()=>arch(b.dataset.fsmhide,true));
    L.querySelectorAll('[data-fsmback]').forEach(b=>b.onclick=()=>arch(b.dataset.fsmback,false));
  };
  const after=()=>{if($('dirContent'))(kind==='income'?dirFinanceIncomeCategories:dirFinanceCategories)();};
  // несколько названий за раз — по одному в строке или через запятую; набранное, но не добавленное
  // сохраняется и при «Готово», и при закрытии окна (жалоба владельца 05.12.2026: сохранялась только первая)
  let _adding=null,_pend='';
  const add=()=>{if(_adding)return _adding;_adding=(async()=>{
    const inp=$('fsm_new');const txt=inp?inp.value:_pend;_pend='';
    const names=[...new Set(String(txt||'').split(/[\n,;]+/).map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean))];
    if(!names.length)return true;
    let added=0,back=0,dup=0,fail=[];
    for(const name of names){
      const same=finSubsOf(catId,true).find(x=>x.name.trim().toLowerCase()===name.toLowerCase());
      if(same){if(same.archived){const u=await dbUpdate('finance_subcategories',same.id,{archived:false});if(u){Object.assign(same,u);back++;}else fail.push(name);}else dup++;continue;}
      const u=await dbInsert('finance_subcategories',{category_id:catId,kind,name});
      if(u){S.finance_subcategories=S.finance_subcategories||[];S.finance_subcategories.push(u);added++;}else fail.push(name);
    }
    if($('fsm_new')){$('fsm_new').value=fail.join('\n');}_pend=fail.join('\n');
    toast([added?`Добавлено: ${added}`:'',back?`возвращено из скрытых: ${back}`:'',dup?`уже были: ${dup}`:'',fail.length?`не сохранились: ${fail.join(', ')}`:''].filter(Boolean).join(' · ')||'Нечего добавлять');
    if($('fsm_list'))draw();after();return !fail.length;
  })().finally(()=>{_adding=null;});return _adding;};
  const ov=showModal('Подкатегории: '+catName,`<div id="fsm_list" class="fsm-list"></div>
    ${canC?`<div class="fsm-add"><textarea id="fsm_new" rows="2" placeholder="Новые подкатегории — по одной в строке или через запятую" autocomplete="off"></textarea><button class="btn sm" id="fsm_addbtn" type="button">＋ Добавить</button></div><div class="wh-cat" style="margin-top:4px">Enter — добавить, Shift+Enter — новая строка. Набранное сохранится и при «Готово».</div>`:''}`,null,
    {mid:true,readonly:true,closeLabel:'Готово',
     beforeClose:()=>{const t=$('fsm_new');if(t&&t.value.trim()){add().then(ok=>{if(ok&&t.closest('.overlay'))closeTopModal();});return false;}return true;},
     onDismiss:()=>{add();}});
  setTimeout(()=>{draw();if($('fsm_addbtn'))$('fsm_addbtn').onclick=()=>{add().then(()=>{if($('fsm_new'))$('fsm_new').focus();});};
    if($('fsm_new')){$('fsm_new').oninput=ev=>{_pend=ev.target.value;};$('fsm_new').onkeydown=ev=>{if(ev.key==='Enter'&&!ev.shiftKey){ev.preventDefault();add().then(()=>{if($('fsm_new'))$('fsm_new').focus();});}};$('fsm_new').focus();}},0);
}
document.addEventListener('click',ev=>{const b=ev.target.closest&&ev.target.closest('[data-finsub]');if(!b)return;ev.preventDefault();ev.stopPropagation();
  finSubLoad().then(()=>finSubModal(b.dataset.finsub,b.dataset.finsubkind));},true);
// выбор категории в проводке — ровно тот список, что в справочнике категорий (finCatRowsKeep)
function finCatsForPick(){
  if(!finCatsUsed&&!_finCatsUsedLoading){_finCatsUsedLoading=finCatsUsedLoad().finally(()=>{_finCatsUsedLoading=null;if(S.tab==='finance')renderFinance();});}
  const srt=a=>a.sort((x,y)=>(x.name||'').localeCompare(y.name||'','ru'));
  return [
  ...srt(finCatRowsKeep(S.finance_categories||[])).map(c=>({id:c.id,name:c.name,type:'expense'})),
  ...srt(finCatRowsKeep(S.finance_income_categories||[])).map(c=>({id:c.id,name:c.name,type:'income'})),
];}
let _finCatsUsedLoading=null;
function finCatWide(id){const el=document.getElementById(id);const w=el&&el.parentElement;if(!w||!w.classList.contains('ac-wrap'))return;w.classList.add('ac-wide');
  // список шире поля: у правого края окна раскрываем его влево
  const fit=()=>{const d=w.querySelector('.ac-dropdown');if(!d)return;const r=w.getBoundingClientRect();const right=r.left+Math.min(d.offsetWidth||560,innerWidth-32)>innerWidth-16;d.style.left=right?'auto':'0';d.style.right=right?'0':'auto';};
  if(!w._finFit){w._finFit=1;el.addEventListener('focus',fit);el.addEventListener('input',fit);}fit();}
function finCityList(){return (S.courier_cities||[]).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'','ru')).map(c=>({id:c.id,name:c.name}));}
// название категории + «✎ Переименовать» (просьба владельца 05.12.2026): кнопка «Изм.» в конце строки не всем видна
function finCatNameCell(c){return `<strong>${esc(c.name)}</strong>`+(dirCan('edit')?` <button class="btn sm ghost fin-rename" data-e="${c.id}" title="Переименовать">✎ Переименовать</button>`:'');}
/* Справочник категорий ПРИХОДА — отдельный от категорий расхода */
function dirFinanceIncomeCategories(){
  if(!finCatsUsed){finCatsUsedLoad().then(ok=>{if(ok&&$('dirContent'))(dirFinanceIncomeCategories)();});}
  if(!finSubReady()&&!_finSubLoading)finSubLoad().then(()=>{if($('dirContent'))dirFinanceIncomeCategories();});
  dirGrid({rowNum:true,title:'Категории приходов',filterRows:finCatRowsKeep,arrKey:'finance_income_categories',table:'finance_income_categories',modalFn:financeIncomeCategoryModal,emptyText:'Нет категорий',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Название',filter:'text',text:c=>c.name||'',cell:finCatNameCell},FIN_SUB_COL('income'),FIN_CAT_N_COL]});
}
function financeIncomeCategoryModal(id){const c=id?S.finance_income_categories.find(x=>x.id===id):{name:''};
  showModal(id?'Переименовать категорию прихода':'Новая категория прихода',`<div class="field"><label>Название</label><input id="fic_name" value="${esc(c.name)}"></div>`,
    async()=>{const name=val('fic_name').trim();if(!name){toast('Укажите название');return false;}
      if(id){const u=await dbUpdate('finance_income_categories',id,{name});if(!u)return false;Object.assign(S.finance_income_categories.find(x=>x.id===id),u);}
      else{const u=await dbInsert('finance_income_categories',{name});if(!u)return false;S.finance_income_categories.push(u);}
      toast('Сохранено');dirFinanceIncomeCategories();return true;});}
function financePartnerName(id){return ((S.finance_partners||[]).find(p=>p.id===id)||{}).name||'—';}
let finFilter={dateFrom:'',dateTo:'',kassa:'',partner:'',type:'',category:'',sub:'',city:'' /* фильтра «Город отправки» на экране нет с 10.12.2026 */,q:'',managers:[],dept:'',staff:'',positions:[],sumMin:'',sumMax:'',sumEq:''};
// столбцы таблицы проводок — можно перетаскивать (менять порядок) и тянуть за правый край
// (менять ширину), как в Excel. Порядок и ширины запоминаются в браузере.
// без ₸ — используется и в конфигурации колонок (FIN_COLUMNS), и внутри renderFinance
const fmtNum=n=>Math.round(n||0).toLocaleString('ru-RU');
// остаток в таблице проводок: минус — настоящим знаком и красным (макет владельца 08.12.2026)
const finBalHtml=n=>{const v=Math.round(+n||0);return v<0?`<span class="fin-neg">−${fmtNum(-v)}</span>`:fmtNum(v);};
const FIN_COLUMNS=[
  {key:'date',label:'Дата',sortable:'date',width:150,
    cell:e=>`<td data-label="Дата">${esc(fmtDate(e.entry_date))}${e.created_at?`<small class="cell-time">${esc((fmtLogTime(e.created_at)||{}).time||'')}</small>`:''}</td>`,
    newCell:()=>`<td data-label="Дата"><input type="date" id="fen_date" title="Дата проводки — по умолчанию сегодня" value="${localToday()}"></td>`},
  {key:'kassa',label:'Касса',width:170,
    cell:e=>`<td data-label="Касса">${esc(financeKassaName(e.kassa_id))}${isKassaTechnical(e.kassa_id)?' <span class="wh-cat">⚙</span>':''}</td>`,
    newCell:()=>`<td data-label="Касса"><input id="fen_kassa" autocomplete="off" placeholder="Начните печатать…"></td>`},
  {key:'kassa_balance',label:'Остаток кассы',width:150,
    cell:e=>`<td data-label="Остаток кассы">${isKassaTechnical(e.kassa_id)?'<span class="wh-cat">не показывается</span>':(e.kassa_balance!=null?finBalHtml(e.kassa_balance):'—')}</td>`,
    newCell:()=>`<td data-label="Остаток кассы">—</td>`},
  {key:'partner',label:'Партнёр',width:170,
    cell:e=>`<td data-label="Партнёр">${e.partner_id?esc(financePartnerName(e.partner_id))+(isFinPartnerTechnical(e.partner_id)?' <span class="wh-cat">⚙</span>':''):'—'}</td>`,
    newCell:()=>`<td data-label="Партнёр"><input id="fen_partner" autocomplete="off" placeholder="Необязательно"></td>`},
  {key:'partner_balance',label:'Остаток партнёра',width:160,
    cell:e=>`<td data-label="Остаток партнёра">${!e.partner_id?'—':(isFinPartnerTechnical(e.partner_id)?'<span class="wh-cat">не показывается</span>':(e.partner_balance!=null?finBalHtml(e.partner_balance):'—'))}</td>`,
    newCell:()=>`<td data-label="Остаток партнёра">—</td>`},
  {key:'type',label:'Тип',width:140,
    cell:e=>`<td data-label="Тип"><span class="pill fin-type ${e.type==='income'?'moss inc':'gold exp'}"><i></i>${e.type==='income'?'Приход':'Расход'}</span></td>`,
    newCell:()=>`<td data-label="Тип"><span id="fen_type_hint" style="color:var(--muted);font-size:12px">по категории</span></td>`},
  {key:'amount',label:'Сумма',sortable:'amount',width:150,
    cell:e=>`<td data-label="Сумма" class="fin-amt ${e.type==='income'?'inc':'exp'}" style="color:${e.type==='income'?'#1a7f37':'#c0392b'};font-weight:600">${e.type==='income'?'+':'−'}${fmtNum(e.amount)}</td>`,
    newCell:()=>`<td data-label="Сумма"><input type="number" min="0" step="0.01" id="fen_amount" placeholder="0"></td>`},
  {key:'category',label:'Категория',width:170,
    cell:e=>`<td data-label="Категория">${esc(finCatLabel(e))}</td>`,
    newCell:()=>`<td data-label="Категория"><input id="fen_cat" autocomplete="off" placeholder="Начните печатать…"><div id="fen_sub_box" style="display:none;margin-top:4px"><input id="fen_sub" autocomplete="off" placeholder="Подкатегория (необязательно)…"></div><div id="fen_city_box" style="display:none;margin-top:4px"><input id="fen_city" autocomplete="off" placeholder="Город отправки…"></div><div id="fen_tk_box" style="display:none;margin-top:4px"><input id="fen_tk" autocomplete="off" placeholder="Касса получатель…"><div id="fen_ti_box" style="display:none;margin-top:4px"><input id="fen_ti" autocomplete="off" placeholder="Категория прихода…"></div></div></td>`},
  {key:'dept',label:'Отдел',width:100,filter:'dept',
    cell:e=>`<td data-label="Отдел">${e.department_id?esc(deptName(e.department_id)||'—'):'—'}</td>`,
    newCell:()=>`<td data-label="Отдел"><div class="fen-staff" style="display:none"><input id="fen_dept" autocomplete="off" placeholder="Отдел…"></div></td>`},
  {key:'position',label:'Должность',width:140,filter:'position',
    cell:e=>`<td data-label="Должность">${esc(e.position||'—')}</td>`,
    newCell:()=>`<td data-label="Должность"><div class="fen-staff" style="display:none"><input id="fen_pos" autocomplete="off" placeholder="Должность…"></div></td>`},
  {key:'staff',label:'Сотрудник',width:140,filter:'staff',
    cell:e=>`<td data-label="Сотрудник">${e.staff_id?esc(finStaffName(e.staff_id)||'—'):'—'}</td>`,
    newCell:()=>`<td data-label="Сотрудник"><div class="fen-staff" style="display:none"><div id="fen_staff_one"><input id="fen_staff" autocomplete="off" placeholder="Сотрудник…"></div></div></td>`},
  {key:'comment',label:'Комментарий',width:170,
    cell:e=>`<td data-label="Комментарий">${esc(e.comment||'—')}</td>`,
    newCell:()=>`<td data-label="Комментарий"><input id="fen_comment" autocomplete="off" placeholder="—"></td>`},
  {key:'manager',label:'Менеджер',width:160,
    cell:e=>`<td data-label="Менеджер">${esc(e.manager_name||(e.manager_id?userNameById(e.manager_id):''))||'—'}</td>`,
    newCell:()=>`<td data-label="Менеджер">${esc((S.me&&(S.me.full_name||S.me.email))||'—')}</td>`},
];
// Порядок и ширина колонок — у каждого сотрудника свои (userPref, js/01-yadro.js); своих ещё нет —
// берётся прежний общий вид из этого браузера.
let finColOrder=FIN_COLUMNS.map(c=>c.key);
let finColWidths={};
let _finColsFor=null;
function finColsSync(){
  const stamp=((S.me&&S.me.id)||'')+':'+(typeof userPrefsLoaded==='function'&&userPrefsLoaded()?1:0);
  if(_finColsFor===stamp)return;
  _finColsFor=stamp;
  const old=k=>{try{return JSON.parse(localStorage.getItem(k)||'null');}catch(e){return null;}};
  let o=typeof userPref==='function'?userPref('finColOrder'):undefined;
  if(o===undefined)o=old('finColOrder');
  // новые колонки (отдел, должность, сотрудник — 05.12.2026) дописываются к сохранённому порядку, а не сбрасывают его
  if(Array.isArray(o)&&o.length){const ok=o.filter(k=>FIN_COLUMNS.some(c=>c.key===k));const add=FIN_COLUMNS.map(c=>c.key).filter(k=>!ok.includes(k));
    if(add.length){const at=ok.indexOf('category');at>=0?ok.splice(at+1,0,...add):ok.push(...add);}finColOrder=ok;}
  else finColOrder=FIN_COLUMNS.map(c=>c.key);
  let w=typeof userPref==='function'?userPref('finColWidths'):undefined;
  if(w===undefined)w=old('finColWidths');
  finColWidths=(w&&typeof w==='object'&&!Array.isArray(w))?w:{};
}
function finColumnsInOrder(){finColsSync();return finColOrder.map(k=>FIN_COLUMNS.find(c=>c.key===k)).filter(Boolean);}
// Ширины колонок — в долях от ширины окна: таблица всегда умещается по ширине (просьба владельца
// 05.12.2026). Сохранённые пиксели — это «вес» колонки; колонка действий есть только у новой строки.
function finColGroupHtml(){
  const ws=finColumnsInOrder().map(c=>finColWidth(c.key));if(finAddingNew)ws.push(170);
  const sum=ws.reduce((a,b)=>a+b,0)||1;
  return ws.map(w=>`<col style="width:${(w*100/sum).toFixed(3)}%">`).join('');
}
function finColWidth(key){finColsSync();const c=FIN_COLUMNS.find(x=>x.key===key);return finColWidths[key]||( c?c.width:140);}
let finTab='entries'; // entries | summary | dirs
// Справочники финансов — вкладка «Справочник категорий и партнёров» в самом модуле
// (просьба владельца 30.11.2026), а не три пункта в «Настройках»: категории и партнёров
// заводят те, кто ведёт проводки, и ходить за ними в другой раздел было незачем.
let finDir='expense'; // expense | income | partners | kassa
let finPage=1;
let finSummaryPage=1;
let finSort={col:null,dir:1}; // col: 'category'|'amount'; dir: 1=по возрастанию, -1=по убыванию
let finAddingNew=false; // показывать ли строку ввода новой проводки прямо в гриде (сверху)
let _finEscHandler=null; // текущий обработчик Escape на весь документ (пока открыта строка создания)
const finPerPage=50;
async function finExportFiltered(){
  const MAX=100000;
  if(_finCount>MAX){toast(`По фильтру ${_finCount.toLocaleString('ru-RU')} проводок — сузьте период: за раз выгружается до ${MAX.toLocaleString('ru-RU')}`);return;}
  const btn=$('finExport');if(btn){btn.disabled=true;btn.textContent='Готовим файл…';}
  try{const rows=await finFetchAllFiltered(MAX);if(rows.some(e=>e.staff_id||e.department_id))await finStaffEnsure();exportFinanceToExcel(rows);}
  catch(e){toast('Не удалось выгрузить: '+dbErrText(e));}
  finally{if(btn){btn.disabled=false;btn.textContent='⬇ Скачать Excel';}}
}
function exportFinanceToExcel(rows){
  if(!window.XLSX){toast('Библиотека Excel ещё загружается, попробуйте снова');return;}
  if(!rows.length){toast('Нет проводок для выгрузки');return;}
  const data=rows.map(e=>({
    'Дата':fmtDate(e.entry_date),
    'Касса':financeKassaName(e.kassa_id),
    'Остаток кассы':isKassaTechnical(e.kassa_id)?'':(e.kassa_balance!=null?Math.round(e.kassa_balance):''),
    'Партнёр':e.partner_id?financePartnerName(e.partner_id):'',
    'Остаток партнёра':(!e.partner_id||isFinPartnerTechnical(e.partner_id))?'':(e.partner_balance!=null?Math.round(e.partner_balance):''),
    'Тип':e.type==='income'?'Приход':'Расход',
    'Сумма':Math.round(e.amount||0),
    'Категория':financeCategoryName(e.category_id),
    'Подкатегория':e.subcategory_id?finSubName(e.subcategory_id):'',
    'Город отправки':e.city_id?finCityName(e.city_id):'',
    'Отдел':e.department_id?deptName(e.department_id):'',
    'Должность':e.position||'',
    'Сотрудник':e.staff_id?finStaffName(e.staff_id):'',
    'Комментарий':e.comment||'',
    'Менеджер':e.manager_name||(e.manager_id?userNameById(e.manager_id):''),
  }));
  const ws=XLSX.utils.json_to_sheet(data);
  const cols=Object.keys(data[0]||{});
  ws['!cols']=cols.map(c=>({wch:c==='Комментарий'?28:(c==='Касса'||c==='Партнёр'||c==='Категория'||c==='Менеджер'?20:14)}));
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,'Проводки');
  const today=localToday();
  XLSX.writeFile(wb,`Финансы_проводки_${today}.xlsx`);
  toast(`Выгружено проводок: ${rows.length}`);
}
async function refreshFinanceData(){
  const btn=$('finRefresh');
  if(btn){btn.disabled=true;btn.textContent='Обновляем…';}
  try{
    const [kassa,cats,incomeCats,partners]=await Promise.all([
      dbList('finance_kassa',{order:'name'}).catch(()=>S.finance_kassa||[]),
      dbList('finance_categories',{order:'name'}).catch(()=>S.finance_categories||[]),
      dbList('finance_income_categories',{order:'name'}).catch(()=>S.finance_income_categories||[]),
      dbList('finance_partners',{order:'name'}).catch(()=>S.finance_partners||[]),
    ]);
    S.finance_kassa=kassa;S.finance_categories=cats;S.finance_income_categories=incomeCats;
    S.finance_partners=partners;
    finInvalidate();await Promise.all([finBalLoad(),finSubLoad(true)]);
    toast('Обновлено');
  }catch(e){toast('Не удалось обновить');}
  finally{renderFinance();}
}
/* ПРОВОДКИ — СТРАНИЦАМИ С СЕРВЕРА (05.12.2026). Фильтры, сортировку и число строк считает база;
   в памяти (S.finance_entries) лежит только открытая страница. */
let finPageData=null,_finPageLoading=null,_finCountKey=null,_finCount=0,_finTotals=null;
function finInvalidate(){finPageData=null;_finCountKey=null;_finTotals=null;}
function finFilterQ(q){
  const f=finFilter;
  if(f.dateFrom)q=q.gte('entry_date',f.dateFrom);
  if(f.dateTo)q=q.lte('entry_date',f.dateTo);
  // касса, партнёр, категория — несколько id через запятую (05.12.2026)
  const ids=v=>String(v||'').split(',').filter(Boolean);
  if(f.kassa)q=q.in('kassa_id',ids(f.kassa));
  if(f.partner)q=q.in('partner_id',ids(f.partner));
  if(f.type)q=q.eq('type',f.type);
  if(f.category)q=q.in('category_id',ids(f.category));
  if(f.sub)q=q.in('subcategory_id',ids(f.sub));
  if(f.city)q=q.in('city_id',ids(f.city));
  if((f.managers||[]).length)q=q.in('manager_name',f.managers);
  if(f.dept)q=q.in('department_id',ids(f.dept));
  if(f.staff)q=q.in('staff_id',ids(f.staff));
  if((f.positions||[]).length)q=q.in('position',f.positions);
  if(f.sumEq!=='' && f.sumEq!=null)q=q.eq('amount',+f.sumEq);
  if(f.sumMin!=='' && f.sumMin!=null)q=q.gte('amount',+f.sumMin);
  if(f.sumMax!=='' && f.sumMax!=null)q=q.lte('amount',+f.sumMax);
  if(f.q)q=q.ilike('comment','%'+f.q.replace(/[%_]/g,'')+'%');
  return q;
}
function finOrderQ(q){
  const asc=finSort.dir===1;
  if(finSort.col==='amount')return q.order('amount',{ascending:asc}).order('seq',{ascending:asc});
  const a=finSort.col==='date'?asc:false;
  return q.order('entry_date',{ascending:a}).order('created_at',{ascending:a}).order('seq',{ascending:a});
}
function finPageKey(){return JSON.stringify([finFilter,finSort,finPage,finPerPage]);}
function finLoadPage(){
  const key=finPageKey();
  if(_finPageLoading&&_finPageLoading.key===key)return _finPageLoading.p;
  const ck=JSON.stringify(finFilter);
  const needCount=ck!==_finCountKey;
  let q=sb.from('finance_entries').select('*',needCount?{count:'exact'}:undefined);
  q=finOrderQ(finFilterQ(q)).range((finPage-1)*finPerPage,finPage*finPerPage-1);
  const tp=needCount?sb.rpc('fin_totals',{p:{from:finFilter.dateFrom,to:finFilter.dateTo,kassa:finFilter.kassa,partner:finFilter.partner,type:finFilter.type,category:finFilter.category,sub:finFilter.sub||'',city:finFilter.city||'',q:finFilter.q||'',managers:(finFilter.managers||[]).join(String.fromCharCode(31)),dept:finFilter.dept||'',staff:finFilter.staff||'',positions:(finFilter.positions||[]).join(String.fromCharCode(31)),sumMin:finFilter.sumMin,sumMax:finFilter.sumMax,sumEq:finFilter.sumEq}}):null;
  const p=Promise.all([q,tp]).then(([r,t])=>{
    if(r.error)throw r.error;
    if(needCount){_finCountKey=ck;_finCount=r.count||0;_finTotals=t&&!t.error?t.data:null;}
    if(finPageKey()!==key)return;
    finPageData={key,rows:r.data||[],error:null};
    S.finance_entries=finPageData.rows;
  }).catch(err=>{if(finPageKey()===key)finPageData={key,rows:[],error:dbErrText(err)};})
    .finally(()=>{if(_finPageLoading&&_finPageLoading.key===key)_finPageLoading=null;if(S.tab==='finance'&&finTab==='entries')renderFinance();});
  _finPageLoading={key,p};
  return p;
}
async function finFetchAllFiltered(max){
  const out=[];
  for(let from=0;from<max;from+=1000){
    const {data,error}=await finOrderQ(finFilterQ(sb.from('finance_entries').select('*'))).range(from,Math.min(from+999,max-1));
    if(error)throw error;
    out.push(...(data||[]));
    if(!data||data.length<1000)break;
  }
  return out;
}
// Плашки итогов над таблицей проводок (макет владельца 08.12.2026): итог по столбцу «Сумма», число проводок,
// приход и расход — по тому же фильтру, что список. Пока база считает, в плашках стоит «…».
function finChipsHtml(hasFilter){
  const ok=_finTotals&&_finCountKey===JSON.stringify(finFilter);
  const inc=ok?(+_finTotals.income||0):0,exp=ok?(+_finTotals.expense||0):0,net=inc-exp;
  const v=x=>ok?x:'…';
  return `<span class="fin2-chip"${hasFilter?' title="По выбранным фильтрам"':''}>Итого по столбцу «Сумма» <b>${v((net<0?'−':'')+fmtNum(Math.abs(net))+' ₸')}</b></span>`
    +`<span class="fin2-chip">Проводок <b>${v(fmtNum(_finCount))}</b></span>`
    +`<span class="fin2-chip inc">Приход <b>${v('+'+fmtNum(inc))}</b></span>`
    +`<span class="fin2-chip exp">Расход <b>${v('−'+fmtNum(exp))}</b></span>`;
}
function renderFinance(){
  if(!finKassaUsed)finKassaUsedLoad();
  if(!finPartnerUsed&&finTab==='summary'&&!finPartnerUsedLoad._p){finPartnerUsedLoad._p=finPartnerUsedLoad().then(ok=>{finPartnerUsedLoad._p=null;if(ok&&S.tab==='finance'&&finTab==='summary')renderFinance();});}
  if(!canMod('finance')){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  // Escape закрывает строку создания проводки, ГДЕ БЫ ни стоял фокус (даже если ни в одно поле
  // ещё не кликали) — привязываем на весь документ, снимая предыдущий обработчик каждый раз,
  // чтобы они не копились
  if(_finEscHandler){document.removeEventListener('keydown',_finEscHandler);_finEscHandler=null;}
  if(finAddingNew){
    _finEscHandler=ev=>{if(ev.key==='Escape'&&S.tab==='finance'){finAddingNew=false;renderFinance();}};
    document.addEventListener('keydown',_finEscHandler);
  }
  if(!S.finBal&&!_finBalLoading)finBalLoad().then(()=>{if(S.tab==='finance')renderFinance();});
  if(!finSubReady()&&!_finSubLoading)finSubLoad().then(()=>{if(S.tab==='finance')renderFinance();});
  const pgKey=finPageKey();
  const pgReady=finPageData&&finPageData.key===pgKey;
  if(finTab==='entries'&&!pgReady)finLoadPage();
  const total=_finCount||0;
  const totalPages=Math.max(1,Math.ceil(total/finPerPage));
  if(pgReady&&finPage>totalPages&&total>0){finPage=totalPages;finLoadPage();}
  const pageRows=pgReady?finPageData.rows:[];
  if(!finStaffReady()&&!_finStaffLoading&&!_finStaffTried&&(finAddingNew||pageRows.some(e=>e.staff_id||e.department_id)||finFilter.dept||finFilter.staff))finStaffEnsure().then(()=>{if(S.tab==='finance')renderFinance();});
  const finHasFilter=!!(finFilter.dateFrom||finFilter.dateTo||finFilter.kassa||finFilter.partner||finFilter.type||finFilter.category||finFilter.sub||finFilter.q||(finFilter.managers||[]).length||finFilter.dept||finFilter.staff||(finFilter.positions||[]).length||finFilter.sumMin!==''||finFilter.sumMax!==''||finFilter.sumEq!=='');
  const head=`
    <div class="page-head fin2-head"><div><h1>Движение денежных средств</h1><p>Учёт проводок по кассам и партнёрам</p></div></div>
    <div class="subtabs fin2-tabs">
      <button data-fintab="entries" class="${finTab==='entries'?'active':''}">Приход/Расход</button>
      <button data-fintab="summary" class="${finTab==='summary'?'active':''}">Общая сводка</button>
      <button data-fintab="dirs" class="${finTab==='dirs'?'active':''}">Справочник категорий, партнёров и касс</button>
    </div>`;
  if(finTab==='dirs'){
    // Права — по модулю «Финансы» (или «Справочники», у кого были): так же их спрашивает
    // и база (jyldam_can('finance', …)). Сами списки рисуют прежние dirFinance*() — в
    // #dirContent, как в «Настройках»; после сохранения и удаления они перерисовывают себя.
    dirRight='finance';
    const dirs=[['expense','Категории расходов',dirFinanceCategories],
                ['income','Категории приходов',dirFinanceIncomeCategories],
                ['partners','Партнёры',dirFinancePartners],
                ['kassa','Кассы',dirFinanceKassa]];
    if(!dirs.some(d=>d[0]===finDir))finDir='expense';
    $('main').innerHTML=head+`<div class="filters fin-dirs" style="margin-bottom:14px">${dirs.map(([k,l])=>
      `<button type="button" class="btn sm ghost${finDir===k?' active':''}" data-findir="${k}">${l}</button>`).join('')}</div>
      <div id="dirContent"></div>`;
    $('main').querySelectorAll('[data-fintab]').forEach(b=>b.onclick=()=>{finTab=b.dataset.fintab;renderFinance();});
    $('main').querySelectorAll('[data-findir]').forEach(b=>b.onclick=()=>{finDir=b.dataset.findir;renderFinance();});
    dirs.find(d=>d[0]===finDir)[2]();
    return;
  }
  if(finTab==='summary'){
    // дата сводки: остатки на конец дня (fin_balances_at), без даты — текущие
    if(finSumDate&&(!finSumBal||finSumBal.date!==finSumDate)&&_finSumBalLoading!==finSumDate){
      const d=finSumDate;_finSumBalLoading=d;
      sb.rpc('fin_balances_at',{p_date:d}).then(({data,error})=>{if(error)throw error;finSumBal={date:d,data:data||{kassa:{},partner:{}}};})
        .catch(e=>{toast('Остатки на дату не загрузились: '+((e&&e.message)||e));finSumDate='';})
        .finally(()=>{_finSumBalLoading=null;if(S.tab==='finance'&&finTab==='summary')renderFinance();});
    }
    const sumBal=finSumDate?(finSumBal&&finSumBal.date===finSumDate?finSumBal.data:null):S.finBal;
    const sumDateRu=finSumDate?finSumDate.split('-').reverse().join('.'):'';
    const balK=id=>{const b=sumBal&&sumBal.kassa;return b&&b[id]!=null?Number(b[id]):0;};
    const balP=id=>{const b=sumBal&&sumBal.partner;return b&&b[id]!=null?Number(b[id]):0;};
    const balHead=finSumDate?'Остаток на конец '+sumDateRu:'Текущий остаток';
    // общая сводка: по каждому партнёру — текущий остаток (последняя проводка по дате/времени),
    // сколько всего проводок, дата последней. Показываем ВСЕХ партнёров, даже с нулём проводок.
    const byPartner=new Map();
    // только партнёры из справочника (проводки за 2026 год) — просьба владельца 05.12.2026
    (S.finance_partners||[]).filter(p=>finPartnerActive(p)&&!FIN_PARTNER_NOBAL.includes(p.id)).forEach(p=>byPartner.set(p.id,{partner:p,balance:balP(p.id)}));
    // плюсовые остатки сверху, минусовые снизу, по убыванию — во всех сводках
    const summaryRows=[...byPartner.values()].sort((a,b)=>b.balance-a.balance);
    const sTotalPages=Math.max(1,Math.ceil(summaryRows.length/finPerPage));
    if(finSummaryPage>sTotalPages)finSummaryPage=sTotalPages;
    if(finSummaryPage<1)finSummaryPage=1;
    const summaryPageRows=summaryRows.slice((finSummaryPage-1)*finPerPage,finSummaryPage*finPerPage);
    // балансы касс — отдельно от партнёров, и отдельно кассы городов от безналичной (ИП/ТОО);
    // касс обычно немного, показываем все разом без страниц
    // кассы с нулевым остатком не показываем (просьба владельца 05.12.2026)
    const kassaRowsAll=(S.finance_kassa||[]).map(k=>({kassa:k,balance:balK(k.id)})).filter(k=>k.kassa&&!k.kassa.archived&&!/^\s*\d/.test(k.kassa.name||'')&&k.kassa.in_summary!==false&&Math.round(k.balance)!==0) /* как в мани: любая касса с остатком, а не только с проводками за 2026 год (08.12.2026) */.sort((a,b)=>b.balance-a.balance);
    const kassaRowsCity=kassaRowsAll.filter(k=>k.kassa.kassa_type!=='cashless');
    const kassaRowsCashless=kassaRowsAll.filter(k=>k.kassa.kassa_type==='cashless');
    const kassaTableHtml=(rows,emptyText)=>`<div class="table-scroll">
      <table class="resp-table"><thead><tr><th>Касса</th><th>${balHead}</th></tr></thead><tbody>
      ${rows.length?rows.map(k=>`<tr>
        <td data-label="Касса"><strong>${esc(k.kassa.name)}</strong>${k.kassa.is_technical?' <span class="wh-cat">⚙ техническая</span>':''}</td>
        <td data-label="Текущий остаток">${k.kassa.is_technical?'<span class="wh-cat">не показывается</span>':`<span style="font-weight:700;color:${k.balance>0?'#1a7f37':(k.balance<0?'#c0392b':'inherit')}">${fmtNum(k.balance)}</span>`}</td>
      </tr>`).join(''):`<tr><td colspan="2"><div class="empty"><div class="big">Пусто</div>${esc(emptyText)}</div></td></tr>`}
      </tbody>${finSumFoot(rows.filter(k=>!k.kassa.is_technical).reduce((t,k)=>t+k.balance,0),rows.length)}</table></div>`;
    // строка «Итого» под группой (05.12.2026); технические в итог не входят
    // итог партнёров: общий остаток, сколько партнёров в плюсе и в минусе и их суммы (просьба владельца 05.12.2026)
    function finPartnerSumFoot(rows){if(!rows.length)return '';let t=0,pn=0,ps=0,mn=0,ms=0;
      rows.forEach(x=>{if(x.partner.is_technical)return;const b=x.balance||0;t+=b;if(b>0){pn++;ps+=b;}else if(b<0){mn++;ms+=b;}});
      return `<tfoot><tr class="ft-total dir-total"><td data-label="Итого"><strong>Итого</strong></td><td data-label="Остаток"><strong style="color:${t>0?'#1a7f37':(t<0?'#c0392b':'inherit')}">${fmtNum(t)}</strong></td></tr>
        <tr class="ft-total dir-total"><td data-label="В плюсе"><strong style="color:#1a7f37">В плюсе: ${pn} партн.</strong></td><td data-label="Сумма"><strong style="color:#1a7f37">${fmtNum(ps)}</strong></td></tr>
        <tr class="ft-total dir-total"><td data-label="В минусе"><strong style="color:#c0392b">В минусе: ${mn} партн.</strong></td><td data-label="Сумма"><strong style="color:#c0392b">${fmtNum(ms)}</strong></td></tr></tfoot>`;}
    // «Прибыль курслужбы» = остаток всех касс сводки + долг партнёров (минусовые остатки, по модулю)
    // − остаток плюсовых партнёров (формула владельца 05.12.2026). Технические кассы и партнёры не считаются.
    function finCourierProfitHtml(kRows,pRows){if(!sumBal)return '';
      const kt=kRows.filter(k=>!k.kassa.is_technical).reduce((t,k)=>t+(k.balance||0),0);
      let debt=0,plus=0;pRows.forEach(x=>{if(x.partner.is_technical)return;const b=x.balance||0;if(b<0)debt+=-b;else plus+=b;});
      const r=kt+debt-plus,c=r>0?'#1a7f37':(r<0?'#c0392b':'inherit');
      return `<div style="margin:14px 16px;padding:14px 16px;border:2px solid var(--line,#E2E6F0);border-radius:12px;background:#F3F5FB">
        <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;align-items:baseline"><strong style="font-size:17px">Прибыль курслужбы${finSumDate?' на конец '+sumDateRu:''}</strong><strong style="font-size:20px;color:${c}">${fmtNum(r)} ₸</strong></div>
        <div class="hint" style="margin-top:6px">касса общая ${fmtNum(kt)} + долг партнёров ${fmtNum(debt)} − баланс плюсовых партнёров ${fmtNum(plus)}</div></div>`;}
    function finSumFoot(sum,n){return n?`<tfoot><tr class="ft-total dir-total"><td data-label="Итого"><strong>Итого</strong></td><td data-label="Остаток"><strong style="color:${sum>0?'#1a7f37':(sum<0?'#c0392b':'inherit')}">${fmtNum(sum)}</strong></td></tr></tfoot>`:'';}
    const today=localToday();
    /* «ОБЩАЯ СВОДКА» — ИТОГИ КАРТОЧКАМИ СВЕРХУ, СПИСКИ В ТРИ КОЛОНКИ (вариант 1, выбор владельца 10.12.2026).
       Сверху четыре числа: прибыль курслужбы, касса городов, безналичная касса, партнёры (плюс и долг).
       Под ними три списка рядом; каждый показывает первые FIN_SUM_SHOW строк, «Показать все» раскрывает. */
    const sumOf=rows=>rows.filter(x=>!(x.kassa||x.partner).is_technical).reduce((t,x)=>t+(x.balance||0),0);
    const kCity=sumOf(kassaRowsCity),kCash=sumOf(kassaRowsCashless);
    let pPlus=0,pDebt=0,pPn=0,pMn=0;
    summaryRows.forEach(x=>{if(x.partner.is_technical)return;const v=x.balance||0;if(v>0){pPlus+=v;pPn++;}else if(v<0){pDebt+=v;pMn++;}});
    const profit=kCity+kCash-pDebt-pPlus;
    const clr=v=>v>0?'fs2-g':(v<0?'fs2-r':'');
    const ready=!!sumBal;
    const num=v=>ready?fmtNum(v):'…';
    const listHtml=(key,title,rows,getName,empty)=>{
      const open=!!finSumOpen[key],shown=open?rows:rows.slice(0,FIN_SUM_SHOW);
      return `<div class="fs2-col">
        <div class="fs2-col-h"><b>${title}</b><span>${rows.length}</span></div>
        <div class="fs2-list">${shown.length?shown.map(x=>{const o=x.kassa||x.partner;return `<div class="fs2-row"><span class="n" title="${esc(getName(o))}">${esc(getName(o))}${o.is_technical?' <i>⚙</i>':''}</span>${o.is_technical?'<span class="v fs2-mu">не показывается</span>':`<span class="v ${clr(x.balance)}">${fmtNum(x.balance)}</span>`}</div>`;}).join(''):`<div class="fs2-empty">${ready?esc(empty):'Загружаем остатки…'}</div>`}</div>
        ${rows.length>FIN_SUM_SHOW?`<button type="button" class="fs2-more" data-fsmore="${key}">${open?'Свернуть':'Показать все '+rows.length}</button>`:''}
      </div>`;};
    $('main').innerHTML=head+`
    <div class="fs2-bar">
      <span class="fs2-lbl">Остатки на конец дня:</span>
      <input type="date" id="finSumDate" value="${esc(finSumDate||today)}" min="2015-01-01" max="${today}">
      <button type="button" class="btn sm ghost${!finSumDate?' active':''}" id="finSumNow">Сейчас</button>
      <button type="button" class="btn sm ghost${finSumDate===localDaysAgo(1)?' active':''}" id="finSumYday">Вчера</button>
      ${finSumDate&&!sumBal?'<span class="hint">Считаем остатки на '+sumDateRu+'…</span>':''}
      <button class="btn sm ghost fs2-ref" id="finRefresh" title="Подтянуть свежие данные — полезно, если с модулем работает ещё кто-то">⟳ Обновить</button>
    </div>
    <div class="fs2-kpi">
      <div class="fs2-k fs2-main"><s>Прибыль курслужбы${finSumDate?' на конец '+sumDateRu:''}</s><b class="${clr(profit)}">${ready?fmtNum(profit)+' ₸':'…'}</b>
        <small>кассы ${num(kCity+kCash)} + долг партнёров ${num(-pDebt)} − плюсовые ${num(pPlus)}</small></div>
      <div class="fs2-k"><s>Касса городов</s><b class="${clr(kCity)}">${num(kCity)}</b><small>${kassaRowsCity.length} касс</small></div>
      <div class="fs2-k"><s>Безналичная касса</s><b class="${clr(kCash)}">${num(kCash)}</b><small>${kassaRowsCashless.length} касс</small></div>
      <div class="fs2-k"><s>Партнёры: плюс / долг</s><b><span class="fs2-g">${num(pPlus)}</span><span class="fs2-sl"> / </span><span class="fs2-r">${num(pDebt)}</span></b><small>в плюсе ${pPn} · в минусе ${pMn} · итог <span class="${clr(pPlus+pDebt)}">${num(pPlus+pDebt)}</span></small></div>
    </div>
    <div class="fs2-cols">
      ${listHtml('city','Касса городов',kassaRowsCity,o=>o.name,'Касс с ненулевым остатком нет.')}
      ${listHtml('cash','Безналичная касса',kassaRowsCashless,o=>o.name,'Касс с ненулевым остатком нет.')}
      ${listHtml('part','Партнёры',summaryRows,o=>o.name,'Нет партнёров.')}
    </div>`;
    $('main').querySelectorAll('[data-fsmore]').forEach(b=>b.onclick=()=>{const k=b.dataset.fsmore;finSumOpen[k]=!finSumOpen[k];renderFinance();});
    $('main').querySelectorAll('[data-fintab]').forEach(b=>b.onclick=()=>{finTab=b.dataset.fintab;renderFinance();});
    if($('finRefresh'))$('finRefresh').onclick=()=>{finSumBal=null;refreshFinanceData();};
    const setSumDate=d=>{d=(d&&d<today)?d:'';if(d===finSumDate)return;finSumDate=d;finSummaryPage=1;renderFinance();};
    // дата применяется, когда она целиком введена (год от 2015): иначе каждая цифра года перерисовывала страницу и сбрасывала поле
    const sumIn=$('finSumDate'),sumOk=v=>/^\d{4}-\d{2}-\d{2}$/.test(v||'')&&v>='2015-01-01';
    sumIn.onchange=e=>{const v=e.target.value;if(!v){setSumDate('');return;}if(sumOk(v))setSumDate(v>today?today:v);};
    sumIn.onblur=e=>{const v=e.target.value;if(v&&!sumOk(v))e.target.value=finSumDate||today;};
    $('finSumNow').onclick=()=>setSumDate('');
    $('finSumYday').onclick=()=>setSumDate(localDaysAgo(1));
    if($('finSPgFirst'))$('finSPgFirst').onclick=()=>{finSummaryPage=1;renderFinance();};
    if($('finSPgPrev'))$('finSPgPrev').onclick=()=>{finSummaryPage=Math.max(1,finSummaryPage-1);renderFinance();};
    if($('finSPgNext'))$('finSPgNext').onclick=()=>{finSummaryPage=Math.min(sTotalPages,finSummaryPage+1);renderFinance();};
    if($('finSPgLast'))$('finSPgLast').onclick=()=>{finSummaryPage=sTotalPages;renderFinance();};
    return;
  }
  $('main').innerHTML=head+`
    <div class="panel fin2">
      <div class="fin2-top">
        <div class="fin2-title"><h2>Проводки</h2><span class="count">${pgReady||_finCountKey?total.toLocaleString('ru-RU'):'…'}</span></div>
        <div class="fin2-acts">
          <div class="fin2-acts-l">
            ${can('finance','create')?'<button class="btn primary" id="finNewRow">＋ Новая проводка</button>':''}
          </div>
          <div class="fin2-acts-r">
            <button class="btn ghost" id="finRefresh" title="Подтянуть свежие данные — полезно, если с модулем работает ещё кто-то">⟳ Обновить</button>
            ${can('finance','create')?'<button class="btn ghost" id="finSetBalance">◎ Задать остаток</button>':''}
            <button class="btn btn-excel" id="finExport">⬇ Скачать Excel</button>
          </div>
        </div>
        <div class="ic-filters fin2-filters">
          <input type="date" id="finfDateFrom" value="${esc(finFilter.dateFrom)}" title="С даты">
          <input type="date" id="finfDateTo" value="${esc(finFilter.dateTo)}" title="По дату">
          <button type="button" class="btn ghost sm fin-pick${finFilter.kassa?' on':''}" id="finfKassa">${esc(finPickLabel('Касса','Кассы',finFilter.kassa,financeKassaName))}</button>
          <button type="button" class="btn ghost sm fin-pick${finFilter.partner?' on':''}" id="finfPartner">${esc(finPickLabel('Партнёр','Партнёры',finFilter.partner,financePartnerName))}</button>
          <select id="finfType"><option value="">Тип: все</option><option value="income" ${finFilter.type==='income'?'selected':''}>Приход</option><option value="expense" ${finFilter.type==='expense'?'selected':''}>Расход</option></select>
          <button type="button" class="btn ghost sm fin-pick${finFilter.category?' on':''}" id="finfCategory">${esc(finPickLabel('Категория','Категории',finFilter.category,financeCategoryName))}</button>
          <button type="button" class="btn ghost sm fin-pick${finFilter.sub?' on':''}" id="finfSub">${esc(finPickLabel('Подкатегория','Подкатегории',finFilter.sub,finSubName))}</button>
          <button type="button" class="btn ghost sm fin-pick${(finFilter.managers||[]).length?' on':''}" id="finfManager">${esc(finPickLabel('Менеджер','Менеджеры',(finFilter.managers||[]).join('\u001f'),x=>x,'\u001f'))}</button>
          <input type="number" step="any" id="finfSumMin" class="fin-sum" placeholder="Сумма от" title="Сумма от" value="${esc(finFilter.sumMin)}">
          <input type="number" step="any" id="finfSumMax" class="fin-sum" placeholder="Сумма до" title="Сумма до" value="${esc(finFilter.sumMax)}">
          <input type="number" step="any" id="finfSumEq" class="fin-sum" placeholder="Ровно" title="Сумма ровно" value="${esc(finFilter.sumEq)}">
          <input id="finfQ" autocomplete="off" placeholder="Комментарий: поиск…" value="${esc(finFilter.q||'')}">
        </div>
        <div class="fin2-sum">
          <div class="fin2-chips">${finChipsHtml(finHasFilter)}</div>
          <div class="fin2-sum-r">
            <button class="btn ghost" id="finfToday">Сегодня</button>
            ${(finHasFilter||finSort.col)?'<button class="btn ghost" id="finfClear">✕ Сбросить</button>':''}
          </div>
        </div>
      </div>
      <div class="table-scroll">
      <table class="resp-table fin-table" id="finTable"><colgroup>${finColGroupHtml()}</colgroup>
      <thead><tr>
        ${finColumnsInOrder().map(c=>`<th draggable="true" class="fin-th${c.sortable?' fin-sortable':''}" data-finkey="${c.key}" ${c.sortable?`data-finsort="${c.sortable}"`:''} title="Перетащите — переставить столбец${c.sortable?' · нажмите — сортировать':''}">${esc(c.label)}${finSort.col===c.sortable?(finSort.dir===1?' ▲':' ▼'):''}${c.filter?` <button type="button" class="fin-hf${finColFiltered(c.filter)?' on':''}" data-finhf="${c.filter}" title="Фильтр по столбцу">⏷${finColFiltered(c.filter)?'<i>'+finColFiltered(c.filter)+'</i>':''}</button>`:''}<span class="fin-col-resize" data-finresize="${c.key}"></span></th>`).join('')}
        ${finAddingNew?'<th></th>':''}
      </tr></thead><tbody>
      ${finAddingNew?`<tr class="fin-new-row">
        ${finColumnsInOrder().map(c=>c.newCell()).join('')}
        <td data-label="" class="cell-actions"><div class="row-actions">
          <button class="btn sm primary" id="fenSave">Сохранить</button>
          <button class="btn sm ghost" id="fenCancel">Отмена</button>
        </div></td>
      </tr><tr class="fin-new-payroll" style="display:none"><td colspan="${finColumnsInOrder().length+1}"><div id="fen_payroll"></div></td></tr>`:''}
      ${pageRows.length?pageRows.map(e=>`<tr data-finrow="${e.id}" ${can('finance','edit')?'style="cursor:pointer"':''}>
        ${finColumnsInOrder().map(c=>c.cell(e)).join('')}${finAddingNew?'<td data-label="" class="cell-actions"></td>':''}
      </tr>`).join(''):`<tr><td colspan="11"><div class="empty">${!pgReady?'<div class="big">Загружаем проводки…</div>':(finPageData.error?`<div class="big">Не удалось загрузить</div>${esc(finPageData.error)}`:`<div class="big">Нет проводок</div>${finHasFilter?'Измените фильтры.':'Нажмите «Новая проводка».'}`)}</div></td></tr>`}
      </tbody></table></div>
      ${''/* «Обновить» с 30.11.2026 стоит наверху, рядом с «Новая проводка» (просьба владельца). */}
      <div class="simple-pager"${total>finPerPage?'':' style="display:none"'}>
        ${total>finPerPage?`
        <button class="btn sm ghost" id="finPgFirst" ${finPage<=1?'disabled':''}>« В начало</button>
        <button class="btn sm ghost" id="finPgPrev" ${finPage<=1?'disabled':''}>‹ Назад</button>
        <span class="simple-pager-label">Стр. ${finPage} / ${totalPages.toLocaleString('ru-RU')} · ${total.toLocaleString('ru-RU')} проводок</span>
        <button class="btn sm ghost" id="finPgNext" ${finPage>=totalPages?'disabled':''}>Вперёд ›</button>
        <button class="btn sm ghost" id="finPgLast" ${finPage>=totalPages?'disabled':''}>В конец »</button>`:''}
      </div>
    </div>`;
  $('main').querySelectorAll('[data-fintab]').forEach(b=>b.onclick=()=>{finTab=b.dataset.fintab;renderFinance();});
  if($('finRefresh'))$('finRefresh').onclick=refreshFinanceData;
  if($('finNew'))$('finNew').onclick=()=>financeEntryModal();
  if($('finNewRow'))$('finNewRow').onclick=()=>{finAddingNew=true;finPage=1;renderFinance();};
  if($('finSetBalance'))$('finSetBalance').onclick=()=>financeSetBalanceModal();
  if($('finExport'))$('finExport').onclick=()=>finExportFiltered();
  if(can('finance','edit'))$('main').querySelectorAll('[data-finrow]').forEach(tr=>tr.ondblclick=e=>{
    if(e.target.closest('button,input,select,a'))return;
    financeEntryModal(tr.dataset.finrow);
  });
  // перетаскивание заголовков — меняет порядок столбцов; ручка справа — тянет ширину.
  // Оба сохраняются в браузере. Обычный клик по заголовку (без перетаскивания) — сортирует.
  let _finDragKey=null,_finDidDrag=false;
  $('main').querySelectorAll('.fin-th').forEach(th=>{
    th.ondragstart=e=>{
      // если тянут именно за ручку изменения ширины — это не перетаскивание столбца
      if(e.target.classList.contains('fin-col-resize')){e.preventDefault();return;}
      _finDragKey=th.dataset.finkey;_finDidDrag=false;e.dataTransfer.effectAllowed='move';th.classList.add('fin-dragging');
    };
    th.ondragend=()=>{th.classList.remove('fin-dragging');$('main').querySelectorAll('.fin-th').forEach(x=>x.classList.remove('fin-dragover'));};
    th.ondragover=e=>{e.preventDefault();if(th.dataset.finkey!==_finDragKey)th.classList.add('fin-dragover');};
    th.ondragleave=()=>th.classList.remove('fin-dragover');
    th.ondrop=e=>{
      e.preventDefault();th.classList.remove('fin-dragover');
      const toKey=th.dataset.finkey;
      if(!_finDragKey||_finDragKey===toKey)return;
      _finDidDrag=true;
      const from=finColOrder.indexOf(_finDragKey),to=finColOrder.indexOf(toKey);
      if(from<0||to<0)return;
      finColOrder.splice(from,1);finColOrder.splice(to,0,_finDragKey);
      userPrefSet('finColOrder',finColOrder);
      renderFinance();
    };
    th.onclick=ev=>{
      if(ev&&ev.target.closest('[data-finhf]'))return;
      if(_finDidDrag){_finDidDrag=false;return;}
      const col=th.dataset.finsort;if(!col)return;
      if(finSort.col===col)finSort.dir=-finSort.dir; // тот же столбец — переключаем направление
      else finSort={col,dir:1}; // новый столбец — начинаем с возрастания
      renderFinance();
    };
    // ручка изменения ширины — тянем мышкой вправо/влево
    const handle=th.querySelector('.fin-col-resize');
    if(handle)handle.onmousedown=ev=>{
      ev.preventDefault();ev.stopPropagation();
      const key=handle.dataset.finresize;
      const startX=ev.clientX;const startW=finColWidth(key);
      handle.classList.add('fin-resizing');
      const onMove=mv=>{
        const w=Math.max(70,startW+(mv.clientX-startX));
        finColWidths[key]=w;
        const table=$('finTable');
        const cg=table&&table.querySelector('colgroup');
        if(cg)cg.innerHTML=finColGroupHtml();
      };
      const onUp=()=>{
        handle.classList.remove('fin-resizing');
        document.removeEventListener('mousemove',onMove);
        document.removeEventListener('mouseup',onUp);
        userPrefSet('finColWidths',finColWidths);
      };
      document.addEventListener('mousemove',onMove);
      document.addEventListener('mouseup',onUp);
    };
  });
  if(finAddingNew){
    // привязываем поиск-с-подсказками к строке ввода прямо в гриде — тот же механизм, что и в форме
    bindSearchDropdown('fen_kassa',finKassaNewList());
    setTimeout(()=>['fen_kassa','fen_partner','fen_tk','fen_ti','fen_city','fen_sub','fen_dept','fen_pos','fen_staff'].forEach(finCatWide),0);
    bindSearchDropdown('fen_partner',(S.finance_partners||[]).slice().filter(k=>!k.archived).sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(p=>({id:p.id,name:p.name})));
    const fenCity=()=>{const box=$('fen_city_box');if(box)box.style.display=finCatNeedCity($('fen_cat').dataset.selid)?'':'none';fenPair();};
    const fenPair=()=>finPairUi({box:'fen_tk_box',tiBox:'fen_ti_box',tk:'fen_tk',ti:'fen_ti',catId:()=>$('fen_cat').dataset.selid||'',type:()=>$('fen_cat').dataset.seltype||'',partnerId:()=>($('fen_partner').dataset||{}).selid||''});
    bindSearchDropdown('fen_ti',finIncomeCatList(),()=>{$('fen_ti').dataset.auto='';});
    $('fen_ti').addEventListener('input',()=>{$('fen_ti').dataset.auto='';});
    bindSearchDropdown('fen_partner',(S.finance_partners||[]).slice().filter(k=>!k.archived).sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(p=>({id:p.id,name:p.name})),item=>{
      const wc=item&&finIsWithdrawPartner(item.id)&&finWithdrawCat();
      if(wc&&$('fen_cat').dataset.selid!==wc.id){const c=$('fen_cat');c.value=wc.name;c.dataset.selid=wc.id;fenCatPick({id:wc.id,name:wc.name,type:'expense'});}
      fenPair();});
    $('fen_partner').addEventListener('input',()=>setTimeout(fenPair,0));
    bindSearchDropdown('fen_city',finCityList());
    const fenStaff=()=>{const on=finCatNeedStaff($('fen_cat').dataset.selid);document.querySelectorAll('.fen-staff').forEach(x=>x.style.display=on?'':'none');};
    const PRN=finPayrollUi({box:'fen_payroll',dept:'fen_dept',cat:'fen_cat',amount:'fen_amount',one:'fen_staff_one',
      toggle:on=>{const tr=document.querySelector('.fin-new-payroll');if(tr)tr.style.display=on?'':'none';}});
    finStaffBind({dept:'fen_dept',pos:'fen_pos',staff:'fen_staff',onChange:PRN.draw});
    function fenCatPick(item){
      const catEl=$('fen_cat');
      catEl.dataset.seltype=item?item.type:'';
      if($('fen_type_hint'))$('fen_type_hint').textContent=item?(item.type==='income'?'приход':'расход'):'по категории';
      fenCity();fenStaff();finSubBind('fen_sub_box','fen_sub',item?item.id:'');
      PRN.draw(item&&finCatNeedStaff(item.id)?($('fen_dept').dataset.selid||''):'',($('fen_pos').value.trim()&&$('fen_pos').dataset.selid)||'');
      if(item&&finSubPickList(item.id).length&&$('fen_sub'))setTimeout(()=>$('fen_sub').focus(),0);
      else if(item&&finCatNeedCity(item.id)&&$('fen_city'))setTimeout(()=>$('fen_city').focus(),0);
      else if(item&&finPairMode(item.id,item.type,($('fen_partner').dataset||{}).selid||'')&&$('fen_tk'))setTimeout(()=>$('fen_tk').focus(),0);
    }
    setTimeout(()=>finCatWide('fen_cat'),0);bindSearchDropdown('fen_cat',finCatsForPick(),fenCatPick);
    $('fen_cat').addEventListener('input',()=>{finSubBind('fen_sub_box','fen_sub','');$('fen_cat').dataset.seltype='';if($('fen_type_hint'))$('fen_type_hint').textContent='по категории';});
    if($('fenCancel'))$('fenCancel').onclick=()=>{finAddingNew=false;renderFinance();};
    // сохранение вынесено в отдельную функцию — вызывается и кнопкой, и клавишей Enter из любого
    // поля строки. Проверка обязательных полей та же самая в обоих случаях — по Enter «мимо»
    // проверки не проскочить, если что-то не заполнено, просто ничего не произойдёт (с тостом-подсказкой)
    let _finSaving=false; // защита от повторного запуска, пока идёт сохранение (двойной Enter/клик)
    const saveInlineEntry=async()=>{
      if(_finSaving)return; // уже сохраняем — игнорируем повторный вызов
      const date=val('fen_date');if(!date){toast('Укажите дату');return;}
      const kassaId=($('fen_kassa')||{}).dataset&&$('fen_kassa').dataset.selid;
      if(!kassaId){toast('Выберите кассу из списка');return;}
      const _amt=String(val('fen_amount')).trim().replace(',','.');const amount=parseFloat(_amt);if(_amt===''||!isFinite(amount)||amount<0){toast('Укажите сумму: число, 0 или больше');return;}
      const partnerId=(($('fen_partner')||{}).dataset&&$('fen_partner').dataset.selid)||null;
      const catEl=$('fen_cat');
      const categoryId=catEl.dataset.selid||'';
      const type=catEl.dataset.seltype||'';
      if(!categoryId||!type){toast('Выберите категорию из списка — по ней определится приход это или расход');return;}
      const cityId=finCatNeedCity(categoryId)?((($('fen_city')||{}).dataset||{}).selid||''):'';
      if(finCatNeedCity(categoryId)&&!cityId){toast('Выберите город отправки из списка');return;}
      const pairMode=finPairMode(categoryId,type,partnerId);
      const pr0=finPairRead(pairMode,'fen_tk','fen_ti',kassaId);if(!pr0.ok)return;
      const tkId=pr0.tk||'',tiId=pr0.inc||'';
      if(pairMode&&finCatNeedStaff(categoryId)&&PRN.get()&&PRN.get().size){toast('Ведомость ЗП нельзя провести с дублированием прихода — уберите партнёра «Вывод»');return;}
      const prn=finCatNeedStaff(categoryId)?PRN.get():null;
      if(prn&&prn.size){
        const base={entry_date:date,kassa_id:kassaId,partner_id:partnerId,type,category_id:categoryId,comment:val('fen_comment').trim()||null,
          manager_id:(S.me&&S.me.id)||null,manager_name:(S.me&&(S.me.full_name||S.me.email))||''};
        if(finSubReady()){const subId=finSubVal('fen_sub',categoryId);if(subId)base.subcategory_id=subId;}
        _finSaving=true;const btn=$('fenSave');if(btn){btn.disabled=true;btn.textContent='Сохраняем…';}
        try{if(await finPayrollSave(prn,base,$('fen_dept').dataset.selid||null,($('fen_pos').value.trim()&&$('fen_pos').dataset.selid)||null)){finAddingNew=false;renderFinance();}}
        finally{_finSaving=false;if(btn){btn.disabled=false;btn.textContent='Сохранить';}}
        return;
      }
      const st=finCatNeedStaff(categoryId)?finStaffRead({dept:'fen_dept',pos:'fen_pos',staff:'fen_staff'}):FIN_STAFF_NONE;if(!st)return;
      const row={...st,
        entry_date:date,kassa_id:kassaId,partner_id:partnerId,type,amount,
        category_id:categoryId,city_id:cityId||null,comment:val('fen_comment').trim()||null,
        manager_id:(S.me&&S.me.id)||null,manager_name:(S.me&&(S.me.full_name||S.me.email))||'',
      };
      if(finSubReady()){const subId=finSubVal('fen_sub',categoryId);const subEl=$('fen_sub');if(subEl&&subEl.value.trim()&&!subId){toast('Выберите подкатегорию из списка или очистите поле');return;}if(subId)row.subcategory_id=subId;}
      _finSaving=true;
      const btn=$('fenSave');if(btn){btn.disabled=true;btn.textContent='Сохраняем…';}
      try{
        const u=await dbInsert('finance_entries',row);
        if(!u)return;
        await finRecalc(kassaId,partnerId,finPosOf(u));
        if(tkId)await finTransferPair(u,tkId,tiId);
        finInvalidate();finBalLoad();
        finAddingNew=false;
        toast('Сохранено');renderFinance();
      }finally{
        _finSaving=false;
        if(btn){btn.disabled=false;btn.textContent='Сохранить';}
      }
    };
    if($('fenSave'))$('fenSave').onclick=saveInlineEntry;
    // Enter в любом поле строки — тоже сохраняет (если поисковые поля Кассы/Партнёра/Категории в
    // этот момент сами не «съели» Enter для выбора подсказки — тогда сначала выбирается подсказка,
    // а уже следующий Enter сохранит проводку)
    ['fen_date','fen_kassa','fen_partner','fen_cat','fen_sub','fen_city','fen_tk','fen_ti','fen_dept','fen_pos','fen_staff','fen_amount','fen_comment'].forEach(id=>{
      const el=$(id);if(!el)return;
      el.addEventListener('keydown',ev=>{
        if(ev.key==='Enter'&&!ev.defaultPrevented){
          // открыт список подсказок — Enter выбирает из него, а не сохраняет (у полей отдела/сотрудника
          // список привязывается позже этого обработчика, и его preventDefault сюда не успевает)
          const w=el.closest('.ac-wrap'),dd=w&&w.querySelector('.ac-dropdown');if(dd&&dd.style.display!=='none'&&dd.querySelector('[data-acid]'))return;
          ev.preventDefault();saveInlineEntry();}
      });
    });
  }
  if($('finPgFirst'))$('finPgFirst').onclick=()=>{finPage=1;renderFinance();};
  if($('finPgPrev'))$('finPgPrev').onclick=()=>{finPage=Math.max(1,finPage-1);renderFinance();};
  if($('finPgNext'))$('finPgNext').onclick=()=>{finPage=Math.min(totalPages,finPage+1);renderFinance();};
  if($('finPgLast'))$('finPgLast').onclick=()=>{finPage=totalPages;renderFinance();};
  const redraw=()=>{finPage=1;renderFinance();};
  if($('finfDateFrom'))$('finfDateFrom').onchange=e=>{finFilter.dateFrom=e.target.value;redraw();};
  if($('finfDateTo'))$('finfDateTo').onchange=e=>{finFilter.dateTo=e.target.value;redraw();};
  if($('finfType'))$('finfType').onchange=e=>{finFilter.type=e.target.value;redraw();};
  // касса, партнёр, категория, менеджер — окно с поиском и галочками, можно несколько (05.12.2026)
  const srt=a=>a.slice().sort((x,y)=>(x.name||'').localeCompare(y.name||'','ru'));
  const pick=(id,key,list,hint)=>{const b=$(id);if(b)b.onclick=()=>inbPickPop(b,{list,width:380,picked:String(finFilter[key]||'').split(',').filter(Boolean),placeholder:'Поиск…',hint,
    apply:ids=>{finFilter[key]=ids.join(',');redraw();}});};
  pick('finfKassa','kassa',srt((S.finance_kassa||[]).filter(k=>!k.archived||String(finFilter.kassa||'').split(',').includes(k.id))).map(k=>({id:k.id,name:k.name||'—'})),'Отметьте одну или несколько касс');
  // партнёр — тот же список, что в справочнике: с проводками с 2026 года и новые (finPartnerActive, 24.12.2026);
  // уже выбранный в фильтре остаётся в списке
  if($('finfPartner'))$('finfPartner').onclick=async()=>{
    const b=$('finfPartner');
    if(!finPartnerUsed&&!(await finPartnerUsedLoad()))return;
    const picked=String(finFilter.partner||'').split(',').filter(Boolean);
    inbPickPop(b,{list:srt((S.finance_partners||[]).filter(p=>picked.includes(p.id)||finPartnerActive(p))).map(p=>({id:p.id,name:p.name||'—'})),width:380,picked,placeholder:'Поиск…',
      hint:'Партнёры, по которым были проводки с 2026 года',apply:ids=>{finFilter.partner=ids.join(',');redraw();}});
  };
  // категория — только использованные с 2026 года (просьба владельца 05.12.2026), с числом проводок;
  // уже выбранная в фильтре остаётся в списке
  if($('finfCategory'))$('finfCategory').onclick=async()=>{
    const b=$('finfCategory');
    if(!finCatsUsed&&!(await finCatsUsedLoad()))return;
    const picked=String(finFilter.category||'').split(',').filter(Boolean);
    const ok=c=>picked.includes(c.id)||(!c.archived&&(finCatsUsed.has(c.id)||c.need_city));
    const mk=(arr,g,t)=>srt(arr.filter(ok)).map(c=>({id:c.id,name:c.name||'—',group:g,n:finCatsUsed.get(c.id)||0,html:esc(c.name||'—')+' <span class="wh-cat">'+t+'</span>'}));
    inbPickPop(b,{list:[...mk(S.finance_income_categories||[],'income','приход'),...mk(S.finance_categories||[],'expense','расход')],width:380,picked,placeholder:'Поиск…',
      hint:'Категории, по которым были проводки с 2026 года',apply:ids=>{finFilter.category=ids.join(',');
        // выбранные подкатегории чужих категорий снимаем
        if(finFilter.sub&&ids.length){const subs=S.finance_subcategories||[];finFilter.sub=String(finFilter.sub).split(',').filter(x=>{const sc=subs.find(z=>z.id===x);return sc&&ids.includes(sc.category_id);}).join(',');}
        redraw();}});
  };
  // подкатегория — варианты из выбранных категорий; без категорий — все подкатегории расхода (13.12.2026)
  if($('finfSub'))$('finfSub').onclick=async()=>{
    const b=$('finfSub');
    await finSubLoad();
    const cats=String(finFilter.category||'').split(',').filter(Boolean);
    const picked=String(finFilter.sub||'').split(',').filter(Boolean);
    const subs=(S.finance_subcategories||[]).filter(x=>picked.includes(x.id)||(!x.archived&&(cats.length?cats.includes(x.category_id):x.kind!=='income')));
    if(!subs.length){toast(cats.length?'У выбранных категорий нет подкатегорий':'Подкатегорий нет');return;}
    const list=subs.map(x=>{const cn=financeCategoryName(x.category_id);return {id:x.id,name:(x.name||'—')+' '+cn,html:esc(x.name||'—')+' <span class="wh-cat">'+esc(cn)+'</span>',cn};})
      .sort((a,c)=>a.cn.localeCompare(c.cn,'ru')||a.name.localeCompare(c.name,'ru'));
    inbPickPop(b,{list,width:400,picked,placeholder:'Поиск…',hint:cats.length?'Подкатегории выбранных категорий':'Все подкатегории расхода — выберите категорию, чтобы сузить',
      apply:ids=>{finFilter.sub=ids.join(',');redraw();}});
  };
  pick('finfCity','city',finCityList(),'Город из проводок «Отправка в город»');
  // фильтр в заголовке столбцов «Отдел», «Должность», «Сотрудник»
  $('main').querySelectorAll('[data-finhf]').forEach(b=>b.onclick=async ev=>{
    ev.stopPropagation();ev.preventDefault();
    await finStaffEnsure();
    const k=b.dataset.finhf;
    if(k==='dept')inbPickPop(b,{list:finDeptList(),width:340,picked:String(finFilter.dept||'').split(',').filter(Boolean),placeholder:'Поиск отдела…',hint:'Отметьте один или несколько отделов',apply:ids=>{finFilter.dept=ids.join(',');redraw();}});
    else if(k==='position')inbPickPop(b,{list:finPosAll().map(x=>({id:x,name:x})),width:340,picked:finFilter.positions||[],placeholder:'Поиск должности…',hint:'Отметьте одну или несколько должностей',apply:ids=>{finFilter.positions=ids;redraw();}});
    else inbPickPop(b,{list:finStaffList('',''),width:380,picked:String(finFilter.staff||'').split(',').filter(Boolean),placeholder:'Поиск сотрудника…',hint:'Отметьте одного или нескольких сотрудников',apply:ids=>{finFilter.staff=ids.join(',');redraw();}});
  });
  if($('finfManager'))$('finfManager').onclick=async()=>{
    const b=$('finfManager');
    if(!finManagers){const {data,error}=await sb.rpc('fin_managers');if(error){toast('Список менеджеров не загрузился: '+dbErrText(error));return;}finManagers=data||[];}
    inbPickPop(b,{list:finManagers.map(m=>({id:m.name,name:m.name,n:+m.n||0})),width:380,picked:finFilter.managers||[],placeholder:'Поиск по менеджерам…',hint:'Отметьте одного или нескольких менеджеров',
      apply:ids=>{finFilter.managers=ids;redraw();}});
  };
  ['Min','Max','Eq'].forEach(k=>{const el=$('finfSum'+k);if(!el)return;
    const set=()=>{const v=el.value.trim();if(v===(finFilter['sum'+k]||''))return;finFilter['sum'+k]=v;redraw();};
    el.addEventListener('keydown',ev=>{if(ev.key==='Enter')set();});el.addEventListener('change',set);});
  if($('finfToday'))$('finfToday').onclick=()=>{finFilter.dateFrom=localToday();finFilter.dateTo=localToday();redraw();};
  if($('finfClear'))$('finfClear').onclick=()=>{finFilter={dateFrom:'',dateTo:'',kassa:'',partner:'',type:'',category:'',sub:'',city:'',q:'',managers:[],dept:'',staff:'',positions:[],sumMin:'',sumMax:'',sumEq:''};finSort={col:null,dir:1};redraw();};
  if($('finfQ')){const el=$('finfQ');el.addEventListener('keydown',ev=>{if(ev.key==='Enter'){finFilter.q=el.value.trim();redraw();}});el.addEventListener('change',()=>{if((finFilter.q||'')!==el.value.trim()){finFilter.q=el.value.trim();redraw();}});}
}
function financeSetBalanceModal(){
  const body=`
    <div class="form-grid">
      <div class="field"><label>Что задаём <span style="color:var(--rust)">*</span></label><select id="fsb_target">
        <option value="kassa">Остаток кассы</option>
        <option value="partner">Остаток партнёра</option>
      </select></div>
      <div class="field"><label>Дата <span style="color:var(--rust)">*</span></label><input type="date" id="fsb_date" value="${localToday()}"></div>
      <div class="field"><label>Касса <span style="color:var(--rust)">*</span></label><input id="fsb_kassa" autocomplete="off" placeholder="Начните печатать…"><small style="color:var(--muted);font-size:12px">Проводка всё равно создаётся через кассу — например, через техническую «Ввод»</small></div>
      <div class="field" id="fsb_partner_field"><label>Партнёр <span style="color:var(--rust)">*</span></label><input id="fsb_partner" autocomplete="off" placeholder="Начните печатать…"></div>
      <div class="field"><label>Целевой остаток (₸) <span style="color:var(--rust)">*</span></label><input type="number" step="0.01" id="fsb_amount" placeholder="например -15000"><small style="color:var(--muted);font-size:12px">Можно отрицательное число. Сумма прихода/расхода посчитается сама — как разница между текущим остатком и этим числом.</small></div>
      <div class="field"><label>Категория <span style="color:var(--rust)">*</span></label><input id="fsb_cat" autocomplete="off" placeholder="Начните печатать…"><small style="color:var(--muted);font-size:12px">Например «Корректировка остатка» — если такой категории ещё нет, сначала добавьте через «⚙ Категории».</small></div>
      <div class="field full"><label>Комментарий</label><textarea id="fsb_comment" rows="2" placeholder="например: сверка на 04.09"></textarea></div>
    </div>
    <div class="hint" id="fsb_preview" style="margin-top:6px">Выберите кассу/партнёра — тут покажется, какая проводка получится.</div>`;
  showModal('Задать остаток',body,async()=>{
    const target=val('fsb_target');
    const date=val('fsb_date');if(!date){toast('Укажите дату');return false;}
    const kassaId=($('fsb_kassa')||{}).dataset&&$('fsb_kassa').dataset.selid;
    if(!kassaId){toast('Выберите кассу из списка');return false;}
    const partnerId=($('fsb_partner')||{}).dataset&&$('fsb_partner').dataset.selid;
    if(target==='partner'&&!partnerId){toast('Выберите партнёра из списка');return false;}
    const targetVal=val('fsb_amount').trim();
    if(targetVal===''||isNaN(parseFloat(targetVal))){toast('Укажите целевой остаток');return false;}
    const targetBalance=parseFloat(targetVal);
    const current=target==='kassa'?currentKassaBalance(kassaId):currentPartnerBalance(partnerId);
    const diff=targetBalance-current;
    if(Math.abs(diff)<0.005){toast('Остаток уже такой — менять нечего');return false;}
    const type=diff>0?'income':'expense';
    const amount=Math.abs(diff);
    const catEl=$('fsb_cat');
    const categoryId=catEl.dataset.selid||'';
    const catType=catEl.dataset.seltype||'';
    if(!categoryId){toast('Выберите категорию из списка');return false;}
    // категория для корректировки может быть из любого справочника (расход/приход) — тип самой
    // проводки уже определён разницей остатков, а не категорией (в отличие от обычной проводки)
    const row={
      entry_date:date,kassa_id:kassaId,partner_id:target==='partner'?partnerId:(partnerId||null),
      type,amount,category_id:categoryId,
      comment:val('fsb_comment').trim()||`Корректировка остатка ${target==='kassa'?'кассы':'партнёра'} до ${targetBalance.toLocaleString('ru-RU')} ₸`,
      manager_id:(S.me&&S.me.id)||null,manager_name:(S.me&&(S.me.full_name||S.me.email))||'',
    };
    const u=await dbInsert('finance_entries',row);if(!u)return false;
    await finRecalc(kassaId,row.partner_id,finPosOf(u));
    finInvalidate();await finBalLoad();
    toast('Остаток обновлён');renderFinance();return true;
  });
  setTimeout(()=>{
    const targetEl=$('fsb_target');
    const partnerField=$('fsb_partner_field');
    const updatePartnerVisibility=()=>{if(partnerField)partnerField.style.display=targetEl.value==='partner'?'':'none';};
    updatePartnerVisibility();
    const updatePreview=()=>{
      const prev=$('fsb_preview');if(!prev)return;
      const target=targetEl.value;
      const kassaId=($('fsb_kassa')||{}).dataset&&$('fsb_kassa').dataset.selid;
      const partnerId=($('fsb_partner')||{}).dataset&&$('fsb_partner').dataset.selid;
      const targetVal=val('fsb_amount').trim();
      if((target==='kassa'&&!kassaId)||(target==='partner'&&!partnerId)||targetVal===''||isNaN(parseFloat(targetVal))){
        prev.textContent='Выберите кассу/партнёра и укажите остаток — тут покажется, какая проводка получится.';return;
      }
      const current=target==='kassa'?currentKassaBalance(kassaId):currentPartnerBalance(partnerId);
      const diff=parseFloat(targetVal)-current;
      if(Math.abs(diff)<0.005){prev.textContent=`Текущий остаток уже ${current.toLocaleString('ru-RU')} ₸ — менять нечего.`;return;}
      prev.textContent=`Текущий остаток: ${current.toLocaleString('ru-RU')} ₸ → создастся ${diff>0?'приход':'расход'} на ${Math.abs(diff).toLocaleString('ru-RU')} ₸, чтобы получилось ${parseFloat(targetVal).toLocaleString('ru-RU')} ₸.`;
    };
    targetEl.onchange=()=>{updatePartnerVisibility();updatePreview();};
    if($('fsb_amount'))$('fsb_amount').addEventListener('input',updatePreview);
    bindSearchDropdown('fsb_kassa',(S.finance_kassa||[]).filter(k=>!k.archived).map(k=>({id:k.id,name:k.name})),updatePreview);
    bindSearchDropdown('fsb_partner',(S.finance_partners||[]).slice().filter(k=>!k.archived).sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(p=>({id:p.id,name:p.name})),updatePreview);
    setTimeout(()=>finCatWide('fsb_cat'),0);bindSearchDropdown('fsb_cat',finCatsForPick(),item=>{$('fsb_cat').dataset.seltype=item?item.type:'';});
  },0);
}
function financeEntryModal(id){
  const e=id?(S.finance_entries||[]).find(x=>x.id===id):null;
  if(id&&!e)return;
  // карточка проводки (05.12.2026): тип — переключателем сверху (по нему же сужается список категорий),
  // крупная сумма, поля по разделам, под кассой и партнёром — остаток сейчас и после проводки
  const req='<span class="fe-req">*</span>';
  const balLine=(kind,eid)=>`<div class="fe-bal" id="${eid}"></div>`;
  const body=`<div class="fe-card">
    <div class="fe-top">
      <div class="fe-type" id="fe_typebox">
        <button type="button" data-fetype="income" class="${e&&e.type==='income'?'on':''}">＋ Приход</button>
        <button type="button" data-fetype="expense" class="${e&&e.type==='expense'?'on':''}">− Расход</button>
      </div>
      <div class="fe-amount"><input type="text" inputmode="decimal" id="fe_amount" value="${e&&e.amount!=null?esc(e.amount):''}" placeholder="0" autocomplete="off"><span>₸</span></div>
    </div>
    <div class="fe-sec">Проводка</div>
    <div class="fe-grid">
      <div class="field"><label>Дата</label><input type="date" id="fe_date" value="${esc(e?(e.entry_date||'').slice(0,10):localToday())}" title="Дата проводки — по умолчанию сегодня"></div>
      <div class="field"><label>Категория ${req} <span id="fe_cat_hint" class="fe-hint"></span></label><input id="fe_cat" autocomplete="off" placeholder="Начните печатать…" value="${e&&e.category_id?esc(financeCategoryName(e.category_id)):''}" data-selid="${e&&e.category_id?esc(e.category_id):''}" data-seltype="${e?esc(e.type):''}"></div>
      <div class="field fe-full" id="fe_sub_field" style="${e&&(e.subcategory_id||finSubPickList(e.category_id).length)?'':'display:none'}"><label>Подкатегория</label><input id="fe_sub" autocomplete="off" placeholder="— без подкатегории —" value="${e&&e.subcategory_id?esc(finSubName(e.subcategory_id)):''}" data-selid="${e&&e.subcategory_id?esc(e.subcategory_id):''}"></div>
      <div class="fe-full fe-grid" id="fe_staff_field" style="${e&&(e.staff_id||finCatNeedStaff(e.category_id))?'':'display:none'};grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="field"><label>Отдел</label><input id="fe_dept" autocomplete="off" placeholder="Отдел…" value="${e&&e.department_id?esc(deptName(e.department_id)):''}" data-selid="${e&&e.department_id?esc(e.department_id):''}"></div>
        <div class="field"><label>Должность</label><input id="fe_pos" autocomplete="off" placeholder="Должность…" value="${e&&e.position?esc(e.position):''}" data-selid="${e&&e.position?esc(e.position):''}"></div>
        <div class="field" id="fe_staff_one"><label>Сотрудник ${req}</label><input id="fe_staff" autocomplete="off" placeholder="Начните печатать…" value="${e&&e.staff_id?esc(finStaffName(e.staff_id)):''}" data-selid="${e&&e.staff_id?esc(e.staff_id):''}"></div>
      </div>
      ${id?'':'<div class="fe-full" id="fe_payroll" style="display:none"></div>'}
      <div class="field fe-full" id="fe_city_field" style="${e&&(e.city_id||finCatNeedCity(e.category_id))?'':'display:none'}"><label>Город отправки ${req}</label><input id="fe_city" autocomplete="off" placeholder="Начните печатать…" value="${e&&e.city_id?esc(finCityName(e.city_id)):''}" data-selid="${e&&e.city_id?esc(e.city_id):''}"></div>
      ${id?'':`<div class="fe-full fe-grid" id="fe_tk_field" style="display:none"><div class="field"><label><span id="fe_tk_lbl">Касса получатель</span> ${req}</label><input id="fe_tk" autocomplete="off" placeholder="Начните печатать…"><div class="fe-hint" id="fe_tk_hint">В неё сразу запишется приход с пометкой кассы, откуда перевели</div></div><div class="field" id="fe_ti_field" style="display:none"><label>Категория прихода ${req}</label><input id="fe_ti" autocomplete="off" placeholder="Начните печатать…"></div></div>`}
    </div>
    <div class="fe-sec">Деньги</div>
    <div class="fe-grid">
      <div class="field"><label>Касса ${req}</label><input id="fe_kassa" autocomplete="off" placeholder="Начните печатать…" value="${e&&e.kassa_id?esc(financeKassaName(e.kassa_id)):''}" data-selid="${e&&e.kassa_id?esc(e.kassa_id):''}">${balLine('k','fe_kbal')}</div>
      <div class="field"><label>Партнёр</label><input id="fe_partner" autocomplete="off" placeholder="— без партнёра —" value="${e&&e.partner_id?esc(financePartnerName(e.partner_id)):''}" data-selid="${e&&e.partner_id?esc(e.partner_id):''}">${balLine('p','fe_pbal')}</div>
    </div>
    <div class="field fe-full" style="margin-top:12px"><label>Комментарий</label><textarea id="fe_comment" rows="2" placeholder="За что, кому, номер документа…">${esc(e?e.comment||'':'')}</textarea></div>
    ${e?`<div class="fe-meta">Менеджер: ${esc(e.manager_name||(e.manager_id?userNameById(e.manager_id):''))||'—'}${e.created_at?' · создана '+esc(fmtDateTime(e.created_at)):''} · остаток кассы на момент проводки: ${isKassaTechnical(e.kassa_id)?'не показывается':(e.kassa_balance!=null?Math.round(e.kassa_balance).toLocaleString('ru-RU')+' ₸':'—')}${e.partner_id?` · партнёра: ${isFinPartnerTechnical(e.partner_id)?'не показывается':(e.partner_balance!=null?Math.round(e.partner_balance).toLocaleString('ru-RU')+' ₸':'—')}`:''}</div>`:''}
  </div>`;
  // парная проводка (приход с transfer_of или расход, у которого есть приход): партнёр не меняется
  let fePairLocked=!!(e&&e.transfer_of);
  const feLockPartner=()=>{fePairLocked=true;const p=$('fe_partner');if(!p)return;
    p.readOnly=true;p.tabIndex=-1;p.classList.add('fe-locked');p.title='Парная проводка: партнёр не меняется';
    const d=p.closest('.ac-wrap')&&p.closest('.ac-wrap').querySelector('.ac-dropdown');if(d)d.style.display='none';
    const lbl=p.closest('.field')&&p.closest('.field').querySelector('label');
    if(lbl&&!lbl.querySelector('.fe-hint'))lbl.insertAdjacentHTML('beforeend',' <span class="fe-hint">(парная проводка — не меняется)</span>');};
  showModal(id?'Изменить проводку':'Новая проводка',body,async()=>{
    const date=val('fe_date');if(!date){toast('Укажите дату');return false;}
    const kassaId=($('fe_kassa')||{}).dataset&&$('fe_kassa').dataset.selid;
    if(!kassaId){toast('Выберите кассу из списка (начните печатать и выберите вариант)');return false;}
    const _amt=String(val('fe_amount')).replace(/\s/g,'').replace(',','.');const amount=parseFloat(_amt);if(_amt===''||!isFinite(amount)||amount<0){toast('Укажите сумму: число, 0 или больше');return false;}
    let partnerId=(($('fe_partner')||{}).dataset&&$('fe_partner').dataset.selid)||null;
    if(fePairLocked)partnerId=e.partner_id||null;
    // категория обязательна — и по ней же определяется Тип (приход/расход): смотря, из какого
    // справочника выбрана категория, из того и тип. Отдельного поля «Тип» в форме больше нет.
    const catEl=$('fe_cat');
    const categoryId=catEl.dataset.selid||'';
    const type=catEl.dataset.seltype||'';
    if(!categoryId||!type){toast('Выберите категорию из списка — по ней определится приход это или расход');return false;}
    const cityId=finCatNeedCity(categoryId)?((($('fe_city')||{}).dataset||{}).selid||''):'';
    if(finCatNeedCity(categoryId)&&!cityId){toast('Выберите город отправки из списка');return false;}
    const pairMode=id?'':finPairMode(categoryId,type,partnerId);
    const pr0=finPairRead(pairMode,'fe_tk','fe_ti',kassaId);if(!pr0.ok)return false;
    const tkId=pr0.tk||'',tiId=pr0.inc||'';
    const pr=!id&&finCatNeedStaff(categoryId)&&window._fePayroll?window._fePayroll():null;
    if(pr&&pr.size){
      const dId=$('fe_dept').dataset.selid||null,pos=($('fe_pos').value.trim()&&$('fe_pos').dataset.selid)||null;
      const sub=finSubReady()?finSubVal('fe_sub',categoryId):null;
      const base={entry_date:date,kassa_id:kassaId,partner_id:partnerId,type,category_id:categoryId,comment:val('fe_comment').trim()||null,
        manager_id:(S.me&&S.me.id)||null,manager_name:(S.me&&(S.me.full_name||S.me.email))||''};if(sub)base.subcategory_id=sub;
      if(!(await finPayrollSave(pr,base,dId,pos)))return false;
      renderFinance();return true;
    }
    const st=finCatNeedStaff(categoryId)?finStaffRead({dept:'fe_dept',pos:'fe_pos',staff:'fe_staff'}):FIN_STAFF_NONE;if(!st)return false;
    const row={...st,
      entry_date:date,kassa_id:kassaId,partner_id:partnerId,type,amount,
      category_id:categoryId,city_id:cityId||null,comment:val('fe_comment').trim()||null,
    };
    if(finSubReady()){const subId=finSubVal('fe_sub',categoryId);const subEl=$('fe_sub');if(subEl&&subEl.value.trim()&&!subId){toast('Выберите подкатегорию из списка или очистите поле');return false;}row.subcategory_id=subId;}
    // старые значения кассы/партнёра — если их поменяли, нужно пересчитать остатки и там, и там
    const prevKassaId=e?e.kassa_id:null,prevPartnerId=e?e.partner_id:null,prevDate=e?(e.entry_date||'').slice(0,10):null;
    let newRow=null;
    if(fePairLocked)delete row.partner_id; // у парной проводки партнёр не меняется — в запрос не идёт вовсе
    if(id){
      const u=await dbUpdate('finance_entries',id,row);if(!u)return false;
      Object.assign(e,u);if(fePairLocked)partnerId=u.partner_id||null;
    }else{
      row.manager_id=(S.me&&S.me.id)||null;
      row.manager_name=(S.me&&(S.me.full_name||S.me.email))||'';
      const u=await dbInsert('finance_entries',row);if(!u)return false;
      newRow=u;
    }
    // пересчитываем цепочки остатков — и для новой кассы/партнёра, и для старой (если поменяли);
    // при правке — с более ранней из двух дат (до и после правки), с начала дня
    const minDate=[prevDate,date].filter(Boolean).sort()[0];
    const pos=id?{date:minDate}:finPosOf(newRow);
    await finRecalc(kassaId,partnerId,pos);
    if(prevKassaId&&prevKassaId!==kassaId)await finRecalc(prevKassaId,null,pos);
    if(prevPartnerId&&prevPartnerId!==partnerId)await finRecalc(null,prevPartnerId,pos);
    if(newRow&&tkId)await finTransferPair(newRow,tkId,tiId);
    if(id)await finTransferSync(e);
    finInvalidate();finBalLoad();
    toast('Сохранено');renderFinance();return true;
  },{mid:true});
  setTimeout(()=>{
    // объединённый список: категории расхода и прихода вместе, каждая помечена своим типом —
    // по выбору сразу понятно, приход это или расход, без отдельного поля «Тип»
    bindSearchDropdown('fe_city',finCityList());
    const fePair=()=>{if(id||!$('fe_tk'))return;finPairUi({box:'fe_tk_field',tiBox:'fe_ti_field',tk:'fe_tk',ti:'fe_ti',label:'fe_tk_lbl',hint:'fe_tk_hint',
      catId:()=>$('fe_cat').dataset.selid||'',type:()=>$('fe_cat').dataset.seltype||($('fe_typebox')||{dataset:{}}).dataset.t||'',partnerId:()=>($('fe_partner').dataset||{}).selid||''});};
    if($('fe_ti')){bindSearchDropdown('fe_ti',finIncomeCatList(),()=>{$('fe_ti').dataset.auto='';});$('fe_ti').addEventListener('input',()=>{$('fe_ti').dataset.auto='';});}
    const PR=finPayrollUi({box:'fe_payroll',dept:'fe_dept',cat:'fe_cat',amount:'fe_amount',one:'fe_staff_one',after:()=>feBal()});
    const prDraw=PR.draw;
    window._fePayroll=PR.get;
    finStaffBind({dept:'fe_dept',pos:'fe_pos',staff:'fe_staff',onChange:id?null:prDraw},e);
    finSubBind('fe_sub_field','fe_sub',e?e.category_id:'',true);
    setTimeout(()=>finCatWide('fe_cat'),0);bindSearchDropdown('fe_cat',finCatsForPick().filter(c=>!e||c.type===e.type),onCat);
    // печатают заново — прежний тип тоже больше не действует, пока не выберут категорию снова
    $('fe_cat').addEventListener('input',()=>{finSubBind('fe_sub_field','fe_sub','');$('fe_cat').dataset.seltype='';if($('fe_cat_hint'))$('fe_cat_hint').textContent='';});
    // при открытии формы редактирования — сразу показываем тип уже сохранённой проводки
    if(e&&$('fe_cat_hint'))$('fe_cat_hint').textContent=`(${e.type==='income'?'приход':'расход'})`;
    bindSearchDropdown('fe_kassa',id?(S.finance_kassa||[]).filter(k=>!k.archived).map(k=>({id:k.id,name:k.name})):finKassaNewList(),()=>feBal());
    bindSearchDropdown('fe_partner',(S.finance_partners||[]).slice().filter(k=>!k.archived).sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(p=>({id:p.id,name:p.name})),item=>{
      const wc=!id&&item&&finIsWithdrawPartner(item.id)&&finWithdrawCat();
      if(wc&&$('fe_cat').dataset.selid!==wc.id){const c=$('fe_cat');c.value=wc.name;c.dataset.selid=wc.id;rebindCats('expense');onCat({id:wc.id,name:wc.name,type:'expense'});}
      feBal();fePair();});
    $('fe_partner').addEventListener('input',()=>setTimeout(fePair,0));
    if(fePairLocked)feLockPartner();
    else if(e&&e.type==='expense')sb.from('finance_entries').select('id',{count:'exact',head:true}).eq('transfer_of',e.id)
      .then(r=>{if(r&&!r.error&&r.count)feLockPartner();});
    // тип сверху: показывает, приход это или расход, и сужает список категорий
    const setTypeUi=t=>{document.querySelectorAll('#fe_typebox [data-fetype]').forEach(b=>b.classList.toggle('on',b.dataset.fetype===t));
      const box=$('fe_typebox');if(box)box.dataset.t=t||'';};
    const rebindCats=t=>{bindSearchDropdown('fe_cat',finCatsForPick().filter(c=>!t||c.type===t),onCat);};
    function onCat(item){
      const catEl=$('fe_cat');catEl.dataset.seltype=item?item.type:'';
      if($('fe_cat_hint'))$('fe_cat_hint').textContent=item?`(${item.type==='income'?'приход':'расход'})`:'';
      if($('fe_city_field'))$('fe_city_field').style.display=item&&finCatNeedCity(item.id)?'':'none';
      fePair();
      if($('fe_staff_field'))$('fe_staff_field').style.display=item&&finCatNeedStaff(item.id)?'':'none';
      if(!id&&$('fe_dept'))prDraw(item&&finCatNeedStaff(item.id)?($('fe_dept').dataset.selid||''):'',($('fe_pos')||{}).dataset?$('fe_pos').dataset.selid||'':'');
      finSubBind('fe_sub_field','fe_sub',item?item.id:'');
      if(item){setTypeUi(item.type);if(finSubPickList(item.id).length&&$('fe_sub'))setTimeout(()=>$('fe_sub').focus(),0);else if(finCatNeedCity(item.id)&&$('fe_city'))setTimeout(()=>$('fe_city').focus(),0);else if(finCatNeedStaff(item.id)&&$('fe_staff'))setTimeout(()=>$('fe_staff').focus(),0);}
      feBal();
    }
    document.querySelectorAll('#fe_typebox [data-fetype]').forEach(b=>b.onclick=()=>{
      const t=b.dataset.fetype;const catEl=$('fe_cat');
      if(catEl.dataset.seltype&&catEl.dataset.seltype!==t){catEl.value='';catEl.dataset.selid='';catEl.dataset.seltype='';if($('fe_cat_hint'))$('fe_cat_hint').textContent='';if($('fe_city_field'))$('fe_city_field').style.display='none';if($('fe_staff_field'))$('fe_staff_field').style.display='none';finSubBind('fe_sub_field','fe_sub','');}
      setTypeUi(t);rebindCats(t);feBal();fePair();catEl.focus();
    });
    if(e)setTypeUi(e.type);
    // остаток кассы и партнёра: сейчас и после этой проводки
    function feBal(){
      const amt=parseFloat(String(val('fe_amount')).replace(/\s/g,'').replace(',','.'))||0;
      const t=$('fe_cat').dataset.seltype||($('fe_typebox')||{}).dataset.t||'';
      const sign=t==='income'?1:t==='expense'?-1:0;
      const fmt=n=>Math.round(n).toLocaleString('ru-RU')+' ₸';
      const show=(elId,inpId,cur,tech,prevId,prevAmt)=>{const el=$(elId);if(!el)return;const sid=($(inpId).dataset||{}).selid;
        if(!sid){el.innerHTML='';return;}if(tech){el.innerHTML='<span>техническая — остаток не показывается</span>';return;}
        let c=cur(sid);if(e&&prevId===sid)c-=(e.type==='income'?1:-1)*Number(e.amount||0); // без самой этой проводки
        el.innerHTML=`<span>Остаток: <b>${fmt(c)}</b></span>${sign&&amt?` <span class="fe-arrow">→</span> <span class="${sign>0?'fe-up':'fe-down'}">станет <b>${fmt(c+sign*amt)}</b></span>`:''}`;};
      show('fe_kbal','fe_kassa',currentKassaBalance,isKassaTechnical(($('fe_kassa').dataset||{}).selid),e&&e.kassa_id);
      show('fe_pbal','fe_partner',currentPartnerBalance,isFinPartnerTechnical(($('fe_partner').dataset||{}).selid),e&&e.partner_id);
    }
    $('fe_amount').addEventListener('input',feBal);feBal();
    if(!S.finBal)finBalLoad().then(feBal);
    // Enter в поле (не в комментарии) — сохранить, если подсказка списка его не забрала
    ['fe_date','fe_kassa','fe_partner','fe_cat','fe_city','fe_amount'].forEach(i=>{const el=$(i);if(el)el.addEventListener('keydown',ev=>{
      if(ev.key==='Enter'&&!ev.defaultPrevented){const d=el.closest('.ac-wrap');const dd=d&&d.querySelector('.ac-dropdown');if(dd&&dd.style.display!=='none')return;ev.preventDefault();const sv=document.querySelector('.overlay:last-child [data-save]');if(sv)sv.click();}});});
    if(!e)setTimeout(()=>$('fe_amount').focus(),30);
    // списки поверх карточки: иначе их обрезает прокрутка окна
    ['fe_cat','fe_city','fe_kassa','fe_partner','fe_tk','fe_ti','fe_sub','fe_dept','fe_pos','fe_staff'].forEach(feFixDrop);
  },0);
}
function feFixDrop(id){
  const inp=$(id);const w=inp&&inp.closest('.ac-wrap');const d=w&&w.querySelector('.ac-dropdown');if(!d||w._feFix)return;w._feFix=1;w.classList.add('ac-wide');
  const place=()=>{if(d.style.display==='none')return;const r=inp.getBoundingClientRect();
    const below=innerHeight-r.bottom-12,above=r.top-12,up=below<240&&above>below;
    Object.assign(d.style,{position:'fixed',left:'0px',right:'auto',width:'max-content',minWidth:r.width+'px',maxWidth:Math.min(560,innerWidth-32)+'px',marginTop:'0',zIndex:'9000',overflowY:'auto',bottom:'auto',
      maxHeight:Math.max(160,Math.min(420,up?above:below))+'px',top:'0px'});
    const width=d.offsetWidth;let left=r.left;if(left+width>innerWidth-16)left=Math.max(16,innerWidth-16-width);
    // у окна есть transform — тогда fixed считается от окна, а не от экрана: поправляем на разницу
    const top=up?r.top-4-d.offsetHeight:r.bottom+4;const a=d.getBoundingClientRect();
    d.style.top=(top-a.top)+'px';d.style.left=(left-a.left)+'px';};
  const later=()=>requestAnimationFrame(place);
  inp.addEventListener('focus',later);inp.addEventListener('input',later);inp.addEventListener('click',later);
  new MutationObserver(later).observe(d,{attributes:true,attributeFilter:['style'],childList:true});
  const body=inp.closest('.modal-body');if(body)body.addEventListener('scroll',later);addEventListener('resize',later);
}
/* Подписи кнопок-фильтров «Финансов» и список менеджеров (05.12.2026) */
let finManagers=null;
let finCatsUsed=null;const FIN_CAT_SINCE='2026-01-01';
// категории, по которым были проводки с FIN_CAT_SINCE: id → число проводок (фильтр и справочник, 05.12.2026)
async function finCatsUsedLoad(){
  const {data,error}=await sb.rpc('fin_categories_used',{p_since:FIN_CAT_SINCE});
  if(error){toast('Список категорий не загрузился: '+dbErrText(error));return false;}
  finCatsUsed=new Map((data||[]).map(r=>[r.category_id,+r.n||0]));return true;}
// справочник показывает категории с проводками с 2026 года и заведённые у нас (не из старой CRM)
function finCatRowsKeep(rows){rows=rows.filter(c=>!c.archived);return finCatsUsed?rows.filter(c=>finCatsUsed.has(c.id)||!c.legacy_id):rows;}
const FIN_CAT_N_COL={key:'n',label:'Проводок с 2026',text:c=>String(finCatsUsed&&finCatsUsed.get(c.id)||0),cell:c=>finCatsUsed?fmtNum(finCatsUsed.get(c.id)||0):'…'};
function finColFiltered(k){const f=finFilter;if(k==='dept')return String(f.dept||'').split(',').filter(Boolean).length;
  if(k==='staff')return String(f.staff||'').split(',').filter(Boolean).length;if(k==='position')return (f.positions||[]).length;return 0;}
function finPickLabel(one,many,v,nameOf,sep){
  const ids=String(v||'').split(sep||',').filter(Boolean);
  if(!ids.length)return one+': все';
  if(ids.length===1)return one+': '+(nameOf(ids[0])||'—');
  return many+': '+ids.length;
}
/* Удаление проводок выключено на всех аккаунтах (05.12.2026, решение владельца):
   кнопки нет, правило базы на DELETE снято. Функция оставлена ради истории. */
async function delFinanceEntry(id){
  const e=(S.finance_entries||[]).find(x=>x.id===id);if(!e)return;
  if(!confirm('Удалить эту проводку? Остатки кассы/партнёра будут пересчитаны.'))return;
  const ok=await dbDelete('finance_entries',id);
  if(!ok){toast('Не удалось удалить');return;}
  await finRecalc(e.kassa_id,e.partner_id,finPosOf(e));
  finInvalidate();finBalLoad();
  toast('Удалено');renderFinance();
}
/* Справочник касс */
// кассы с движением с FIN_CAT_SINCE: id → число проводок (справочник касс, 05.12.2026)
let finKassaUsed=null;
async function finKassaUsedLoad(){
  const {data,error}=await sb.rpc('fin_kassa_used',{p_since:FIN_CAT_SINCE});
  if(error){console.warn('fin_kassa_used',error);return false;}
  finKassaUsed=new Map((data||[]).map(r=>[r.kassa_id,Number(r.n)||0]));return true;
}
function dirFinanceKassa(){
  if(!finKassaUsed){finKassaUsedLoad().then(ok=>{if(ok&&$('dirContent'))dirFinanceKassa();});}
  if(!S.finBal||Date.now()-(S.finBalAt||0)>60000)finBalLoad().then(()=>{if($('dirContent'))dirFinanceKassa();});
  // в справочнике — только кассы с движением за 2026 год (с 05.12.2026 и заведённые у нас — тоже только с проводками); кассы,
  // чьё название начинается с цифры (курьерские), не показываются (05.12.2026). Это только экран:
  // в проводках, фильтрах и «Общей сводке» кассы прежние
  dirGrid({rowNum:true,title:'Кассы',filterRows:r=>r.filter(finKassaActive), // то же правило, что в списке кассы новой проводки // кассы, чьё название начинается с цифры (курьерские), в справочнике не показываются (05.12.2026)
    arrKey:'finance_kassa',table:'finance_kassa',modalFn:financeKassaModal,emptyText:'Нет касс',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Название',filter:'text',text:k=>k.name||'',cell:k=>`<strong>${esc(k.name)}</strong>${k.is_technical?' <span class="wh-cat">⚙ техническая</span>':''}`},
      // тип — как разделы «Общей сводки»: «Касса городов» и «Безналичная касса» (05.12.2026)
      {key:'ktype',label:'Тип кассы',filter:'select',text:k=>k.kassa_type==='cashless'?'Безналичная касса':'Касса городов',
        cell:k=>k.kassa_type==='cashless'?'<span class="pill">Безналичная касса</span>':'<span class="pill moss">Касса городов</span>'},
      // аренда за ИП — только у безналичных касс (05.12.2026); пусто — аренды нет
      {key:'iprent',label:'Аренда за ИП',text:k=>k.kassa_type==='cashless'&&k.ip_rent!=null?String(k.ip_rent):'',
        cell:k=>k.kassa_type!=='cashless'?'':(k.ip_rent!=null&&k.ip_rent!==''?fmtNum(+k.ip_rent)+' ₸':'<span style="color:var(--muted)">—</span>'),
        total:rows=>'<strong>'+fmtNum(rows.reduce((t,k)=>t+(k.kassa_type==='cashless'&&k.ip_rent!=null&&k.ip_rent!==''?+k.ip_rent||0:0),0))+' ₸</strong>'},
      // «Отражать в сводке» — галочка прямо в строке (05.12.2026): снятая убирает кассу из «Общей сводки»
      {key:'insum',label:'Отражать в сводке',filter:'select',text:k=>k.in_summary===false?'нет':'да',
        cell:k=>`<label style="display:inline-flex;align-items:center;gap:6px;cursor:pointer" title="Показывать кассу в «Общей сводке»"><input type="checkbox" data-kinsum="${k.id}" ${k.in_summary===false?'':'checked'} ${dirCanEdit()?'':'disabled'} style="width:auto;min-width:0;margin:0"></label>`},
      // остаток кассы сейчас (05.12.2026) — из fin_balances(); у технической не показывается
      {key:'bal',label:'Остаток',sortNum:k=>k.is_technical?-1e18:currentKassaBalance(k.id),text:k=>S.finBal?String(Math.round(currentKassaBalance(k.id))):'',
        cell:k=>k.is_technical?'<span style="color:var(--muted)">—</span>':!S.finBal?'…':(b=>`<span style="font-weight:700;color:${b>0?'#1a7f37':(b<0?'#c0392b':'inherit')}">${fmtNum(b)} ₸</span>`)(currentKassaBalance(k.id)),
        total:rows=>S.finBal?'<strong>'+fmtNum(rows.reduce((t,k)=>t+(k.is_technical?0:currentKassaBalance(k.id)),0))+' ₸</strong>':''},
      {key:'n26',label:'Проводок с 2026',sortNum:k=>finKassaUsed&&finKassaUsed.get(k.id)||0,text:k=>String(finKassaUsed&&finKassaUsed.get(k.id)||0),cell:k=>finKassaUsed?fmtNum(finKassaUsed.get(k.id)||0):'…'}],
    after:dirKassaBind});
}
function dirKassaBind(){
  // галочка «Отражать в сводке» пишется сразу, без окна
  ($('dirContent')?$('dirContent').querySelectorAll('[data-kinsum]'):[]).forEach(cb=>{
    cb.onclick=e=>e.stopPropagation();
    cb.onchange=async()=>{const id=cb.dataset.kinsum,on=cb.checked;cb.disabled=true;
      const u=await dbUpdate('finance_kassa',id,{in_summary:on});cb.disabled=false;
      if(!u){cb.checked=!on;return;}
      const k=(S.finance_kassa||[]).find(x=>x.id===id);if(k)k.in_summary=on;
      toast(on?'Касса будет в сводке':'Касса скрыта из сводки');};
  });
}
function finKassaRentReady(){return (S.finance_kassa||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'ip_rent'));}
function financeKassaModal(id){const k=id?S.finance_kassa.find(x=>x.id===id):{name:'',is_technical:false,kassa_type:'city'};
  showModal(id?'Касса':'Новая касса',`<div class="field"><label>Название</label><input id="fk_name" value="${esc(k.name)}"></div>
    <div class="field"><label>Тип кассы</label><select id="fk_type">
      <option value="city" ${(!k.kassa_type||k.kassa_type==='city')?'selected':''}>Касса города</option>
      <option value="cashless" ${k.kassa_type==='cashless'?'selected':''}>Безналичная касса (ИП/ТОО)</option>
    </select></div>
    <div class="field" id="fk_rentf"><label>Аренда за ИП, ₸ в месяц</label><input id="fk_rent" inputmode="numeric" placeholder="пусто — аренды нет" value="${k.ip_rent!=null&&k.ip_rent!==''?k.ip_rent:(id?'':20000)}"></div>
    <label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="fk_tech" ${k.is_technical?'checked':''}> Техническая касса <span class="pom-paidhint">(например «Ввод» — для обнуления/корректировки остатка партнёра; её собственный остаток не имеет смысла и не будет показываться в таблице)</span></label>`,
    async()=>{const name=val('fk_name').trim().replace(/(^|[^A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі])ип(?=$|[^A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі])/gi,'$1ИП');if(!name){toast('Укажите название');return false;}
      const row={name,kassa_type:val('fk_type')||'city',is_technical:!!($('fk_tech')&&$('fk_tech').checked)};
      if(finKassaRentReady()){const rs=String(val('fk_rent')||'').replace(/[\s ]/g,'').replace(',','.');
        if(row.kassa_type!=='cashless')row.ip_rent=null;
        else if(rs===''){row.ip_rent=null;}
        else{const n=Number(rs);if(!isFinite(n)||n<0){toast('Аренда за ИП — число или пусто');return false;}row.ip_rent=n;}}
      if(id){const u=await dbUpdate('finance_kassa',id,row);if(!u)return false;Object.assign(S.finance_kassa.find(x=>x.id===id),u);}
      else{const u=await dbInsert('finance_kassa',row);if(!u)return false;S.finance_kassa.push(u);}
      toast('Сохранено');dirFinanceKassa();return true;});
  // поле аренды — только у безналичной кассы и только когда колонка есть в базе
  const syncRent=()=>{const f=$('fk_rentf');if(f)f.style.display=(finKassaRentReady()&&val('fk_type')==='cashless')?'':'none';};
  if($('fk_type'))$('fk_type').onchange=syncRent;syncRent();}
/* Справочник категорий */
function dirFinanceCategories(){
  if(!finCatsUsed){finCatsUsedLoad().then(ok=>{if(ok&&$('dirContent'))(dirFinanceCategories)();});}
  if(!finSubReady()&&!_finSubLoading)finSubLoad().then(()=>{if($('dirContent'))dirFinanceCategories();});
  dirGrid({rowNum:true,title:'Категории расходов',filterRows:finCatRowsKeep,arrKey:'finance_categories',table:'finance_categories',modalFn:financeCategoryModal,emptyText:'Нет категорий',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Название',filter:'text',text:c=>c.name||'',cell:finCatNameCell},FIN_SUB_COL('expense'),FIN_CAT_N_COL]});
}
function financeCategoryModal(id){const c=id?S.finance_categories.find(x=>x.id===id):{name:''};
  const hasNS=(S.finance_categories||[]).some(x=>Object.prototype.hasOwnProperty.call(x,'need_staff'));
  showModal(id?'Переименовать категорию расхода':'Новая категория',`<div class="field"><label>Название</label><input id="fc_name" value="${esc(c.name)}"></div>`+
    (hasNS?`<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:13px"><input type="checkbox" id="fc_staff" ${c.need_staff?'checked':''} style="width:auto;min-width:0"> В проводке выбирать отдел, должность и сотрудника (зарплата)</label>`:''),
    async()=>{const name=val('fc_name').trim();if(!name){toast('Укажите название');return false;}
      const patch={name};if(hasNS&&$('fc_staff'))patch.need_staff=$('fc_staff').checked;
      if(id){const u=await dbUpdate('finance_categories',id,patch);if(!u)return false;Object.assign(S.finance_categories.find(x=>x.id===id),u);}
      else{const u=await dbInsert('finance_categories',patch);if(!u)return false;S.finance_categories.push(u);}
      toast('Сохранено');dirFinanceCategories();return true;});}
/* Справочник партнёров финансов — ОТДЕЛЬНЫЙ от общего справочника «Партнёры» (логистика/забор
   заказов) — здесь партнёры именно для финансового учёта, свой собственный список */
/* справочник партнёров финансов — только партнёры с проводками за 2026 год (05.12.2026) и заведённые у нас за 7 дней */
// «Общая сводка» на конец выбранного дня (05.12.2026): пусто — сейчас; остатки дня — fin_balances_at
let finSumDate='',finSumBal=null,_finSumBalLoading=null;
const FIN_SUM_SHOW=10;let finSumOpen={};   // «Общая сводка»: сколько строк в колонке до «Показать все»
let finPartnerUsed=null;
// партнёры, чей баланс в справочнике не показываем (05.12.2026): «Вывод», «кур служба» — у них баланс не имеет смысла
const FIN_PARTNER_NOBAL=['fe4958a7-4919-443c-a04d-840465276c67','7f383908-589f-4b72-97c8-affcb8273355'];
const FIN_PARTNER_COURIER='7f383908-589f-4b72-97c8-affcb8273355'; // «кур служба»
const finPartnerNoBal=p=>!!p&&(p.is_technical||FIN_PARTNER_NOBAL.includes(p.id));
async function finPartnerUsedLoad(){
  const {data,error}=await sb.rpc('fin_partner_used',{p_since:FIN_CAT_SINCE});
  if(error){console.warn('fin_partner_used',error);return false;}
  finPartnerUsed=new Map((data||[]).map(r=>[r.partner_id,Number(r.n)||0]));return true;
}
function finPartnerActive(p){return !!p&&!p.archived&&(!finPartnerUsed||finPartnerUsed.has(p.id)||finKassaFresh(p));}
function dirFinancePartners(){
  if(!finPartnerUsed){finPartnerUsedLoad().then(ok=>{if(ok&&$('dirContent'))dirFinancePartners();});}
  if(!S.finBal||Date.now()-(S.finBalAt||0)>60000)finBalLoad().then(()=>{if($('dirContent'))dirFinancePartners();});
  dirGrid({rowNum:true,title:'Партнёры (финансы)',filterRows:r=>r.filter(finPartnerActive),arrKey:'finance_partners',table:'finance_partners',modalFn:financePartnerModal,emptyText:'Нет партнёров',
    sort:(a,b)=>(a.name||'').localeCompare(b.name||''),
    cols:[{key:'name',label:'Название',filter:'text',text:p=>p.name||'',cell:p=>`<strong>${esc(p.name)}</strong>${p.is_technical?' <span class="wh-cat">⚙ технический</span>':''}`},
      // баланс партнёра сейчас (05.12.2026) — из fin_balances(); у технического не показывается
      {key:'bal',label:'Баланс',sortNum:p=>finPartnerNoBal(p)?-1e18:currentPartnerBalance(p.id),text:p=>S.finBal?String(Math.round(currentPartnerBalance(p.id))):'',
        cell:p=>finPartnerNoBal(p)?'<span style="color:var(--muted)">—</span>':!S.finBal?'…':(b=>`<span style="font-weight:700;color:${b>0?'#1a7f37':(b<0?'#c0392b':'inherit')}">${fmtNum(b)} ₸</span>`)(currentPartnerBalance(p.id)),
        // итог, затем отдельно сумма плюсовых (зелёным) и минусовых (красным) балансов (05.12.2026)
        total:rows=>{if(!S.finBal)return '';let t=0,pl=0,mn=0;rows.forEach(p=>{if(finPartnerNoBal(p))return;const b=currentPartnerBalance(p.id);t+=b;if(b>0)pl+=b;else mn+=b;});
          return `<strong>${fmtNum(t)} ₸</strong><span style="margin-left:18px;font-weight:700;color:#1a7f37">плюс ${fmtNum(pl)} ₸</span><span style="margin-left:14px;font-weight:700;color:#c0392b">минус ${fmtNum(mn)} ₸</span>`;}},
      {key:'n26',label:'Проводок с 2026',sortNum:p=>finPartnerUsed&&finPartnerUsed.get(p.id)||0,text:p=>String(finPartnerUsed&&finPartnerUsed.get(p.id)||0),cell:p=>finPartnerUsed?fmtNum(finPartnerUsed.get(p.id)||0):'…'}]});
}
function financePartnerModal(id){const p=id?S.finance_partners.find(x=>x.id===id):{name:'',is_technical:false};
  showModal(id?'Партнёр':'Новый партнёр',`<div class="field"><label>Название</label><input id="fp_name" value="${esc(p.name)}"></div>
    <label class="pom-paid" style="margin-top:4px"><input type="checkbox" id="fp_tech" ${p.is_technical?'checked':''}> Технический партнёр <span class="pom-paidhint">(например «Без партнёра» — заглушка, а не реальный партнёр; его остаток не имеет смысла и не будет показываться в таблице)</span></label>
    ${id&&isAdmin()?'<div class="field" style="margin-top:12px"><label>Кабинет ДДС партнёра</label><div id="ffc_box" style="font-size:13px;line-height:1.5">Загружаем…</div></div>':''}`,
    async()=>{const name=val('fp_name').trim();if(!name){toast('Укажите название');return false;}
      if(id&&$('ffc_box')&&(await ffcSave(id,false))===false)return false;
      const row={name,is_technical:!!($('fp_tech')&&$('fp_tech').checked)};
      if(id){const u=await dbUpdate('finance_partners',id,row);if(!u)return false;Object.assign(S.finance_partners.find(x=>x.id===id),u);}
      else{const u=await dbInsert('finance_partners',row);if(!u)return false;S.finance_partners.push(u);}
      toast('Сохранено');dirFinancePartners();return true;});
  if(id&&isAdmin())ffcLoad(id);}
/* КАБИНЕТ ДДС ПАРТНЁРА (10.12.2026): вход на страницу dds.html — партнёр видит только проводки своих партнёров,
   вносит проводки в выбранные кассы и правит только внесённое через кабинет. Задаёт только администратор
   (ffc_user_set в базе); пароль хранится хешем и показывается один раз. db/173, функция fin-cabinet. */
let ffcInfo=null;
async function ffcLoad(id){
  const box=$('ffc_box');if(!box)return;
  let d=null,err='';
  try{const r=await sb.rpc('ffc_user_info',{p_partner:id});if(r.error)throw r.error;d=r.data;}
  catch(e){err=(typeof dbErrText==='function'?dbErrText(e):'')||String((e&&e.message)||e);}
  if(!$('ffc_box'))return;
  if(err){box.innerHTML='Не удалось прочитать: '+esc(err);return;}
  ffcInfo={id,d};
  const kSel=new Set((d&&d.kassa_ids)||[]),pSel=new Set((d&&d.extra_partner_ids)||[]);
  const kassas=(S.finance_kassa||[]).filter(k=>kSel.has(k.id)||(!k.archived&&!/^\s*\d/.test(k.name||''))).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
  const parts=(S.finance_partners||[]).filter(x=>x.id!==id&&(pSel.has(x.id)||!x.archived)).sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
  const dt=v=>v?esc(fmtDateTime(v)):'—';
  const head=!d?'Входа нет — партнёр в кабинет зайти не может.'
    :d.active?`<b style="color:#1F7A3A">Вход включён</b> · логин «${esc(d.login||'')}» · последний вход: ${dt(d.last_login_at)}${d.locked?' · <b style="color:var(--rust)">временно заблокирован за неверные пароли</b>':''}`
    :`<b style="color:var(--rust)">Вход отключён</b> · логин «${esc(d.login||'')}»`;
  const chips=(list,sel,cls)=>list.map(x=>`<label style="display:flex;gap:6px;align-items:center;font-size:13px;padding:2px 0"><input type="checkbox" class="${cls}" value="${esc(x.id)}" ${sel.has(x.id)?'checked':''} style="width:auto;min-height:0"> ${esc(x.name)}</label>`).join('');
  box.innerHTML=head+`<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:8px">
      <input id="ffc_login" placeholder="логин (латиница, цифры)" autocapitalize="none" autocomplete="off" spellcheck="false" value="${esc(d&&d.login||'')}">
      <input id="ffc_pass" placeholder="${d?'новый пароль (пусто — прежний)':'пароль, от 8 знаков'}" autocomplete="new-password">
    </div>
    <div style="margin-top:8px"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b>Кассы для новых проводок</b><span style="display:flex;gap:6px"><button type="button" class="btn sm ghost" id="ffc_kall">Выбрать все</button><button type="button" class="btn sm ghost" id="ffc_knone">Снять все</button></span></div><input id="ffc_kq" placeholder="поиск кассы" style="margin-top:4px">
      <div id="ffc_kl" style="max-height:170px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px 10px;margin-top:4px">${chips(kassas,kSel,'ffc-k')}</div></div>
    <div style="margin-top:8px"><b>Ещё партнёры, чьи проводки он видит</b> <input id="ffc_pq" placeholder="поиск партнёра" style="margin-top:4px">
      <div id="ffc_pl" style="max-height:140px;overflow:auto;border:1px solid var(--line);border-radius:8px;padding:6px 10px;margin-top:4px">${chips(parts,pSel,'ffc-p')}</div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
      <button type="button" class="btn sm" id="ffc_save">${d?'Сохранить вход':'Создать вход'}</button>
      <button type="button" class="btn sm ghost" id="ffc_gen">Придумать пароль</button>
      ${d&&d.active?'<button type="button" class="btn sm ghost" id="ffc_off">Отключить вход</button>':''}
      <a class="btn sm ghost" href="dds.html" target="_blank" rel="noopener" style="text-decoration:none">Открыть кабинет</a>
    </div>
    <div style="margin-top:6px">Адрес для партнёра: <b>${esc(location.origin+'/dds.html')}</b>. Он видит проводки этого партнёра (и отмеченных выше), их баланс, вносит проводки в отмеченные кассы и правит только то, что внёс сам через кабинет. Остатков касс и чужих проводок не видит, удалять не может.</div>`;
  const filt=(inp,list)=>{const q=$(inp).value.trim().toLowerCase();$(list).querySelectorAll('label').forEach(l=>{l.style.display=!q||l.textContent.toLowerCase().includes(q)||l.querySelector('input').checked?'':'none';});};
  $('ffc_kq').oninput=()=>filt('ffc_kq','ffc_kl');
  const kAll=on=>$('ffc_kl').querySelectorAll('label').forEach(l=>{if(l.style.display!=='none')l.querySelector('input').checked=on;});$('ffc_kall').onclick=()=>kAll(true);$('ffc_knone').onclick=()=>kAll(false);$('ffc_pq').oninput=()=>filt('ffc_pq','ffc_pl');
  $('ffc_gen').onclick=()=>{const abc='abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';const b=new Uint8Array(12);crypto.getRandomValues(b);$('ffc_pass').value=Array.from(b).map(x=>abc[x%abc.length]).join('');};
  $('ffc_save').onclick=()=>ffcSave(id,true);
  if($('ffc_off'))$('ffc_off').onclick=async()=>{
    if(!confirm('Отключить вход в кабинет ДДС? Открытые входы закроются сразу.'))return;
    const r=await sb.rpc('ffc_user_off',{p_partner:id});
    if(r.error){toast('Не удалось: '+((typeof dbErrText==='function'&&dbErrText(r.error))||r.error.message),5000);return;}
    toast('Вход отключён');ffcLoad(id);
  };
}
// Ответ: 'none' — ничего нового, true — сохранено, false — не сохранено (причина показана)
async function ffcSave(id,explicit){
  if(!$('ffc_login'))return 'none';
  const d=ffcInfo&&ffcInfo.id===id?ffcInfo.d:null;
  const login=val('ffc_login').trim().toLowerCase(),pass=val('ffc_pass');
  const ks=[...document.querySelectorAll('.ffc-k:checked')].map(x=>x.value),ps=[...document.querySelectorAll('.ffc-p:checked')].map(x=>x.value);
  const same=(a,b)=>JSON.stringify([...(a||[])].sort())===JSON.stringify([...(b||[])].sort());
  if(!explicit){
    if(!d&&!login&&!pass)return 'none';
    if(d&&!pass&&login===String(d.login||'')&&same(ks,d.kassa_ids)&&same(ps,d.extra_partner_ids))return 'none';
  }
  if(!/^[a-z0-9._@+-]{3,40}$/.test(login)){toast('Кабинет ДДС: логин — от 3 знаков, латинские буквы, цифры, точка, дефис',6000);return false;}
  if(!d&&!pass){toast('Кабинет ДДС: впишите пароль (от 8 знаков) или нажмите «Придумать пароль»',6000);return false;}
  if(pass&&pass.length<8){toast('Кабинет ДДС: пароль — не короче 8 знаков',5000);return false;}
  if(!ks.length){toast('Кабинет ДДС: отметьте хотя бы одну кассу для новых проводок',6000);return false;}
  const btn=$('ffc_save');if(btn)btn.disabled=true;
  const r=await sb.rpc('ffc_user_set',{p_partner:id,p_login:login,p_password:pass||'',p_extra:ps,p_kassas:ks});
  if(btn)btn.disabled=false;
  if(r.error){toast('Вход в кабинет ДДС не сохранён: '+((typeof dbErrText==='function'&&dbErrText(r.error))||r.error.message),7000);return false;}
  if(pass){const url=location.origin+'/dds.html';
    const text='Кабинет ДДС Jyldam Logistics\n'+url+'\nЛогин: '+login+'\nПароль: '+pass;
    showInfo('Вход в кабинет ДДС',`<div style="line-height:1.55"><p><b>Пароль показан один раз.</b> Передайте партнёру сейчас: в CRM он не хранится — забыл, задайте новый.</p>
      <div class="field full"><label>Что отправить партнёру</label><textarea id="ffc_text" readonly rows="4" style="font-family:monospace;width:100%">${esc(text)}</textarea></div>
      <div style="margin-top:8px"><button type="button" class="btn sm" id="ffc_copy">Скопировать</button></div></div>`,{wide:true});
    if($('ffc_copy'))$('ffc_copy').onclick=()=>{if(typeof copyText==='function')copyText(text);else{$('ffc_text').select();document.execCommand('copy');toast('Скопировано');}};
  }else toast('Вход в кабинет ДДС сохранён');
  ffcLoad(id);return true;
}
/* ==================== /ФИНАНСЫ ==================== */
const WH_TITLES={overview:'Обзор склада',products:'Товары и остатки',receipts:'Приход товара',assembly:'Сборка заказов',
  wmsorders:'Складские заказы',returns:'Возвраты',docs:'Документы',journal:'Движения',reports:'Отчёты',settings:'Настройки склада'};
function renderCash(){ // ключ модуля остался 'cash', но это Склад
  if(!isStaff()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  if(typeof removeWhProductsPager==='function')removeWhProductsPager();
  // Склад выбирается в шапке; все остатки и документы — по нему (js/35-sklad-uchet.js).
  wmsInitWarehouse();
  // сотрудник, которому склад открыт только по своему городу, а склада этого города нет
  if(typeof wmsScoped==='function'&&wmsScoped()&&!wmsWhList().length){
    $('main').innerHTML=`<div class="empty"><div class="big">Склад вашего города не найден</div>
      <p>Вам доступен только склад вашего города. Попросите администратора проверить город в вашей карточке сотрудника и список складов.</p></div>`;
    return;
  }
  const activeTab=whTabKeyFor(whSub);
  const canCreate=isAdmin()||can('cash','create');
  const dash=wmsDash();                  // числа для вкладок и шапки: из памяти, с сервера не чаще раза в полминуты
  const queueN=wmsQueueCount(dash);
  const tabN={assembly:queueN,returns:dash&&dash.returns_due};
  const isAsm=activeTab==='assembly';
  $('main').innerHTML=`<div class="wh3">
    <div class="wh3-head">
      <div><div class="wh3-crumb">Склад · ${esc(wmsWhName(wmsWh))}</div><h1 class="wh3-title">${esc(WH_TITLES[activeTab]||'Склад')}</h1></div>
      <div class="wh3-head-r">
        ${isAsm?`<span class="wh3-hstat">Собрано сегодня: <b class="g">${dash?dash.picked_today||0:'…'}</b></span><span class="wh3-hstat">В очереди: <b class="r">${queueN!=null?queueN:'…'}</b></span>`:''}
        <label class="wh3-whsel"><span>Склад</span><select id="whWhSel">${wmsWhOptions()}</select></label>
        ${!isAsm&&canCreate?`<div class="wh2-impexp">
          <button class="wh3-btn" id="whImpExpBtn">Импорт / экспорт</button>
          <div class="wh2-impexp-menu" id="whImpExpMenu" style="display:none">
            <button id="whImpExpImport">⬆ Импорт списка товаров</button>
            <button id="whImpExpImportKet">⬆ Импорт тех.названий KET</button>
            <button id="whImpExpExport">⬇ Экспорт текущего списка (Excel)</button>
          </div>
        </div>`:''}
        ${!isAsm&&wmsCan('edit')?'<button class="wh3-btn outline" id="whNewReceipt">+ Приход</button>':''}
        ${!isAsm&&canCreate?'<button class="wh3-btn primary" id="whAddProduct2">+ Товар</button>':''}
      </div>
    </div>
    <div class="wh3-tabs">
      ${WH_TABS.map(([k,ic,label])=>`<button data-whtab="${k}" class="${activeTab===k?'active':''}">${esc(label)}${tabN[k]?` · <i>${tabN[k]}</i>`:''}</button>`).join('')}
    </div>
    <div id="whContent"></div>
  </div>`;
  $('main').querySelectorAll('[data-whtab]').forEach(b=>b.onclick=()=>{
    const k=b.dataset.whtab;
    if(k==='products')whSub='products';
    else if(k==='returns')whSub='intake';
    else if(k==='assembly')whSub='assembly';
    else whSub=k;
    renderCash();
  });
  const whSel=$('whWhSel');if(whSel)whSel.onchange=e=>{wmsSetWarehouse(e.target.value);whProdSel='';renderCash();};
  if($('whNewReceipt'))$('whNewReceipt').onclick=()=>wmsReceiptForm();
  if($('whAddProduct2'))$('whAddProduct2').onclick=()=>productModal();
  const impBtn=$('whImpExpBtn'),impMenu=$('whImpExpMenu');
  if(impBtn)impBtn.onclick=e=>{e.stopPropagation();impMenu.style.display=impMenu.style.display==='none'?'block':'none';};
  if(impMenu){
    document.addEventListener('click',function closeImpExp(ev){if(!impMenu.contains(ev.target)&&ev.target!==impBtn){impMenu.style.display='none';}},{once:true});
    if($('whImpExpImport'))$('whImpExpImport').onclick=()=>{impMenu.style.display='none';productImportModal();};
    if($('whImpExpImportKet'))$('whImpExpImportKet').onclick=()=>{impMenu.style.display='none';productImportKetModal();};
    if($('whImpExpExport'))$('whImpExpExport').onclick=()=>{impMenu.style.display='none';exportProductsCsv();};
  }
  // Остатки ведёт регистр (db/81): «Товары» и «Сборка» берут числа из него, остальные вкладки
  // целиком рисует js/35. Прежние экраны (renderWhMoves, renderWhIntake, renderWhOverview,
  // whMoveModal, whReservationModal) больше не вызываются: они писали остаток прямо в товар.
  if(whSub==='products')wmsWithStock(renderWhProducts);
  else if(whSub==='assembly'||whSub==='assembly_courier'||whSub==='assembly_mail')wmsWithStock(()=>renderWhAssembly());
  else if(whSub==='overview')wmsWithStock(()=>wmsRender('overview'));
  else wmsRender(whSub);
}
// честная заглушка для разделов, которые ещё не реализованы (Этап 2/3) — не выдумываем данные
function renderWhSoon(key){
  const t=WH_TABS.find(x=>x[0]===key);
  $('whContent').innerHTML=`<div class="panel"><div class="wh2-soon">
    <div class="big">${t?t[1]+' '+t[2]:'Раздел'} — в разработке</div>
    Этот раздел ещё не реализован. Планируется в следующих этапах доработки склада.
  </div></div>`;
}
// экспорт текущего (отфильтрованного) списка товаров в CSV
let whProdShown=null;
function exportProductsCsv(){
  const rows=[['Название','Партнёр','Штрихкод','Артикул','Факт','Резерв','Доступно']];
  (whProdShown||S.products||[]).forEach(p=>{
    rows.push([p.name||'',whPartnerName(p.partner_id),p.barcode||'',p.sku||'',productStock(p),productReserved(p.id),productAvailable(p)]);
  });
  /* Настоящий Excel (.xlsx): CSV с запятыми Excel на Mac с русскими настройками открывает одной колонкой
     (жалоба владельца 14.12.2026). Штрихкод — текстом, иначе Excel превратит его в 2,85E+12. */
  if(typeof XLSX!=='undefined'){
    const aoa=rows.map((r,i)=>i?[r[0],r[1],String(r[2]||''),String(r[3]||''),+r[4]||0,+r[5]||0,+r[6]||0]:r);
    const ws=XLSX.utils.aoa_to_sheet(aoa);
    for(let i=1;i<aoa.length;i++){const c=ws['C'+(i+1)];if(c){c.t='s';c.z='@';}const d=ws['D'+(i+1)];if(d){d.t='s';}}
    ws['!cols']=[{wch:44},{wch:22},{wch:16},{wch:14},{wch:9},{wch:9},{wch:10}];
    const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Товары');
    XLSX.writeFile(wb,`Товары_склад_${whCity}.xlsx`);
    return;
  }
  const csv=rows.map(r=>r.map(v=>`"${String(v).replace(/"/g,'""')}"`).join(';')).join('\n');
  const blob=new Blob(['\uFEFF'+csv],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=`Товары_склад_${whCity}.csv`;a.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
}
// вкладка «Обзор»: карточки статистики по всем товарам текущего города + честная сводка (без выдуманных данных)
function renderWhOverview(){
  const all=S.products||[];
  const cityStock=all.reduce((s,p)=>s+productStock(p),0);
  const availSum=all.reduce((s,p)=>s+Math.max(0,productAvailable(p)),0);
  const reservedSum=all.reduce((s,p)=>s+productReserved(p.id),0);
  const errCount=all.filter(p=>productAvailable(p)<0).length;
  const zeroCount=all.filter(p=>productStock(p)<=0).length;
  const activeReservations=(S.wh_reservations||[]).filter(r=>r.city===whCity&&r.status==='active').length;
  const hasIssues=errCount>0;
  $('whContent').innerHTML=`
    <div class="wh2-stats">
      <div class="wh2-stat wh2-stat--blue"><div class="wh2-stat-ic">📦</div><div class="wh2-stat-txt"><span>Товарных позиций</span><b>${all.length}</b></div></div>
      <div class="wh2-stat wh2-stat--green"><div class="wh2-stat-ic">🧮</div><div class="wh2-stat-txt"><span>Единиц в «${esc(whCity)}»</span><b>${cityStock}</b></div></div>
      <div class="wh2-stat wh2-stat--blue"><div class="wh2-stat-ic">✅</div><div class="wh2-stat-txt"><span>Доступно к продаже</span><b>${availSum}</b></div></div>
      <div class="wh2-stat wh2-stat--gold"><div class="wh2-stat-ic">⏳</div><div class="wh2-stat-txt"><span>Зарезервировано</span><b>${reservedSum}</b></div></div>
      <div class="wh2-stat wh2-stat--red"><div class="wh2-stat-ic">⚠️</div><div class="wh2-stat-txt"><span>Проблемных (резерв &gt; факта)</span><b>${errCount}</b></div></div>
    </div>
    <div class="wh2-overview-grid">
      <div class="wh2-tasks">
        <h3>📋 Что стоит проверить</h3>
        <ul>
          <li>📦 Товаров с нулевым остатком <b>${zeroCount}</b></li>
          <li>⏳ Активных резервов в «${esc(whCity)}» <b>${activeReservations}</b></li>
          <li>⚠️ Товаров с ошибкой остатка <b>${errCount}</b></li>
        </ul>
        <div class="hint" style="margin-top:10px">Приёмка, перемещения и инвентаризация появятся здесь, когда эти разделы будут реализованы — сейчас в «Задачах» показаны только реальные цифры по товарам, остаткам и резервам.</div>
      </div>
      <div class="wh2-banner ${hasIssues?'warn':'ok'}">
        <div class="wh2-banner-ic">${hasIssues?'⚠️':'✅'}</div>
        <div>
          <b>${hasIssues?'Есть расхождения на складе':'Склад работает в штатном режиме'}</b>
          <span>${hasIssues?errCount+' товар(ов) с резервом больше фактического остатка — загляните в «Товары» с фильтром':'Ошибок в остатках и резервах не обнаружено'}</span>
        </div>
      </div>
    </div>`;
}

// остаток товара в текущем городе
function productStock(p){   // физически на складе: доступно, резерв, собрано, проверка и брак
  const r=wmsRow(p.id);return r.a+r.r+r.p+r.c+r.d;
}
// занято заказами: резерв и уже собранное
function productReserved(productId){
  const r=wmsRow(productId);return r.r+r.p;
}
// доступно к отгрузке — считает сервер, в минус не уходит
function productAvailable(p){
  return wmsRow(p.id).a;
}
// ячейка хранения товара в текущем городе (jsonb по городам, как и stock)
function productCell(p,city){
  const c=(p.storage_cell&&typeof p.storage_cell==='object')?p.storage_cell:{};
  return c[city||whCity]||'';
}
const WH_LOW_STOCK_THRESHOLD=5; // порог «низкого остатка» — доступно в диапазоне (0; порог]
function productStatusBadge(p,city){
  const avail=productAvailable(p,city);
  if(avail<0)return{label:'Ошибка',cls:'wh2-badge--err'};
  if(avail===0)return{label:'Нет остатка',cls:'wh2-badge--out'};
  if(avail<=WH_LOW_STOCK_THRESHOLD)return{label:'Низкий остаток',cls:'wh2-badge--low'};
  return{label:'В наличии',cls:'wh2-badge--ok'};
}
// имя складского партнёра
function whPartnerArchived(id){const w=id&&(S.warehouse_partners||[]).find(x=>x.id===id);return !!(w&&w.archived);}
function whPartnerName(id){return ((S.warehouse_partners||[]).find(x=>x.id===id)||{}).name||'—';}

let whQuickFilter='all'; // all | stock | nostock | reserved
let _whProdSearchTimer=null;
// отдельный лёгкий счётчик «требуют привязки» — раньше показывался в самих «Заказах партнёров»,
// теперь живёт здесь, на складе (где эта привязка и происходит). Не завязан на дату/окно.
let _whUnmatchedCount=null;
async function loadWhUnmatchedCount(){
  try{
    const {count}=await sb.from('inbound_orders').select('id',{count:'exact',head:true}).eq('match_status','unmatched');
    _whUnmatchedCount=count||0;
  }catch(e){console.error('loadWhUnmatchedCount',e);_whUnmatchedCount=0;}   // иначе список товаров перезапрашивал бы счётчик по кругу
}
let whProdSel='';            // товар, открытый в боковой панели
let whProdSort='avail';      // avail | fact | name
const WH_ICON_SCAN='<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M8 8v8M12 8v8M16 8v8"/></svg>';
function whProdFits(p,f){
  if(f==='stock')return productStock(p)>0;
  if(f==='nostock')return productStock(p)<=0;
  if(f==='reserved')return productReserved(p.id)>0;
  if(f==='low'){const a=productAvailable(p);return a>0&&a<=WH_LOW_STOCK_THRESHOLD;}
  if(f==='noket')return !String(p.ket_sku||'').trim();
  return true;
}
function renderWhProducts(){
  // сотрудник со складом «только своего города» видит товары, которые есть на его складе (в любом состоянии:
  // доступно, резерв, в доставке, брак…) — список отдаёт база уже по его складу (wms_stock_all)
  const scoped=typeof wmsScoped==='function'&&wmsScoped();
  const onMyWh=p=>!!(wmsStockMap&&wmsStockFor===wmsWh&&wmsStockMap.has(p.id));
  // товары скрытых партнёров (warehouse_partners.archived — не работают с нами) в складе не показываются (14.12.2026)
  const allProds=(scoped?(S.products||[]).filter(onMyWh):(S.products||[])).filter(p=>!whPartnerArchived(p.partner_id));
  const base=allProds.filter(p=>!whPartner||p.partner_id===whPartner);
  const q=(whSearch||'').toLowerCase();
  const all=base.filter(p=>{
    if(!whProdFits(p,whQuickFilter))return false;
    if(!q)return true;
    return (p.name||'').toLowerCase().includes(q)||(p.barcode||'').includes(q)||(p.sku||'').toLowerCase().includes(q)
      ||(p.ket_sku||'').toLowerCase().includes(q)||whPartnerName(p.partner_id).toLowerCase().includes(q);
  });
  const byName=(a,b)=>(a.name||'').localeCompare(b.name||'','ru');
  all.sort(whProdSort==='name'?byName:whProdSort==='fact'?(a,b)=>productStock(b)-productStock(a)||byName(a,b)
    :(a,b)=>productAvailable(b)-productAvailable(a)||byName(a,b));
  whProdShown=all; // выгрузка CSV берёт ровно этот список (фильтры, партнёр, поиск, сортировка)
  const partnersWithProducts=[...new Set(allProds.map(p=>p.partner_id).filter(Boolean))]
    .sort((a,b)=>whPartnerName(a).localeCompare(whPartnerName(b),'ru'));
  const totalPages=Math.max(1,Math.ceil(all.length/whProdPerPage));
  if(whProdPage>totalPages)whProdPage=totalPages;
  const startIdx=(whProdPage-1)*whProdPerPage;
  const pageRows=all.slice(startIdx,startIdx+whProdPerPage);
  const cnt=f=>base.filter(p=>whProdFits(p,f)).length;
  const CHIPS=[['stock','С остатком'],['all','Все'],['nostock','Без остатка'],['reserved','В резерве'],['low','Мало'],['noket','Без KET']];
  const dash=wmsDash();
  const sel=whProdSel?allProds.find(p=>p.id===whProdSel):null;
  if(!sel)whProdSel='';
  const showKet=canMod('ket_orders');
  wmsReasons();                                   // причины списания — заранее, чтобы окно открывалось сразу
  $('whContent').innerHTML=wmsOffBanner()+`
    <div class="wh3-stats">
      <div class="wh3-stat"><span>Всего товаров</span><b>${allProds.length.toLocaleString('ru-RU')}</b></div>
      <div class="wh3-stat"><span>С остатком</span><b class="g">${allProds.filter(p=>productStock(p)>0).length.toLocaleString('ru-RU')}</b></div>
      <div class="wh3-stat"><span>В резерве</span><b>${allProds.filter(p=>productReserved(p.id)>0).length.toLocaleString('ru-RU')}</b></div>
      <div class="wh3-stat"><span>Движений сегодня</span><b>${dash?(dash.moves_today||0).toLocaleString('ru-RU'):'…'}</b></div>
      ${showKet?`<div class="wh3-stat warn"><span>Заказы KET без привязки</span><div class="wh3-stat-row"><b>${_whUnmatchedCount!=null?_whUnmatchedCount.toLocaleString('ru-RU'):'…'}</b><button class="wh3-link" id="whUnmatchedBtn">Привязать →</button></div></div>`:''}
    </div>
    <div class="wh3-card wh3-find">
      <div class="wh3-find-row">
        <label class="wh3-scan">${WH_ICON_SCAN}<input id="whProdSearch" placeholder="Сканируйте штрих-код или ищите: название, артикул, KET…" value="${esc(whSearch)}" autocomplete="off"><kbd>/</kbd></label>
        <select id="whPartnerFilter" class="wh3-sel"><option value="">Все партнёры</option>${partnersWithProducts.map(pid=>`<option value="${pid}" ${whPartner===pid?'selected':''}>${esc(whPartnerName(pid))}</option>`).join('')}</select>
      </div>
      <div class="wh3-chips">
        ${CHIPS.map(([k,l])=>`<button data-whqf="${k}" class="${whQuickFilter===k?'active':''}">${esc(l)} <em>${(k==='all'?base.length:cnt(k)).toLocaleString('ru-RU')}</em></button>`).join('')}
        <label class="wh3-sort">Сортировка:
          <select id="whProdSort" class="wh3-sel"><option value="avail" ${whProdSort==='avail'?'selected':''}>Доступно ↓</option><option value="fact" ${whProdSort==='fact'?'selected':''}>Факт ↓</option><option value="name" ${whProdSort==='name'?'selected':''}>Название</option></select></label>
      </div>
    </div>
    <div class="wh3-split ${sel?'has-side':''}">
      <div class="wh3-card">
        <div class="table-scroll"><table class="wh3-table" id="whProdTable"><thead><tr>
          <th>Товар</th><th>Ячейка</th><th class="n">Факт</th><th class="n">Резерв</th><th class="n">Доступно</th><th>KET</th><th></th>
        </tr></thead><tbody>
        ${pageRows.length?pageRows.map(p=>{
          const fact=productStock(p),reserved=productReserved(p.id),avail=productAvailable(p);
          const ket=!!String(p.ket_sku||'').trim();
          return `<tr data-whrow="${p.id}" class="${p.id===whProdSel?'sel':''}">
          <td><div class="wh3-pname">${esc(p.name||'—')}</div><div class="wh3-psub">${esc([p.partner_id?whPartnerName(p.partner_id):'',p.barcode||'—'].filter(Boolean).join(' · '))}</div></td>
          <td>${esc(productCell(p)||'—')}</td>
          <td class="n">${fact?`<b>${fact}</b>`:'<span class="wh3-zero">0</span>'}</td>
          <td class="n">${reserved||'<span class="wh3-zero">0</span>'}</td>
          <td class="n">${avail>0?`<span class="wh3-pill">${avail}</span>`:'<span class="wh3-zero">0</span>'}</td>
          <td><span class="wh3-ket ${ket?'':'no'}">${ket?'Привязан':'Нет'}</span></td>
          <td><div class="wh3-acts"><button class="wh3-icon" data-whlabel="${p.id}" title="Этикетка">🖨</button><button class="wh3-icon" data-whedit="${p.id}" title="Карточка товара">⋯</button></div></td>
        </tr>`;}).join(''):`<tr><td colspan="7"><div class="wh3-empty"><b>Нет товаров</b>${whSearch||whPartner||whQuickFilter!=='all'?'Измените поиск или фильтр.':'Добавьте первый товар или импортируйте список.'}</div></td></tr>`}
        </tbody></table></div>
        <div class="wh3-pager">
          <span>Показано <b>${all.length?startIdx+1:0}–${startIdx+pageRows.length}</b> из <b>${all.length.toLocaleString('ru-RU')}</b></span>
          <div class="wh3-pager-r">
            <select id="whProdPer" class="wh3-sel">${[25,50,100].map(n=>`<option value="${n}" ${whProdPerPage===n?'selected':''}>${n} на стр.</option>`).join('')}</select>
            <button class="wh3-btn sm" id="whProdPrev" ${whProdPage<=1?'disabled':''}>← Назад</button>
            <span>${whProdPage} / ${totalPages}</span>
            <button class="wh3-btn sm" id="whProdNext" ${whProdPage>=totalPages?'disabled':''}>Вперёд →</button>
          </div>
        </div>
      </div>
      ${sel?whProdSideHtml(sel):''}
    </div>`;
  const redraw=()=>{if(S.tab==='cash'&&whSub==='products')renderWhProducts();};
  const s=$('whProdSearch');
  if(s){
    s.oninput=e=>{
      const v=e.target.value;
      clearTimeout(_whProdSearchTimer);
      _whProdSearchTimer=setTimeout(()=>{whSearch=v;whProdPage=1;renderWhProducts();const s2=$('whProdSearch');if(s2){s2.focus();s2.setSelectionRange(s2.value.length,s2.value.length);}},350);
    };
    // сканер печатает код и жмёт Enter: точное совпадение сразу открывает товар справа
    s.onkeydown=e=>{
      if(e.key!=='Enter')return;
      e.preventDefault();clearTimeout(_whProdSearchTimer);
      const code=s.value.trim();whSearch=code;whProdPage=1;
      const hit=code?allProds.filter(p=>String(p.barcode||'')===code||String(p.sku||'').toLowerCase()===code.toLowerCase()):[];
      if(hit.length===1)whProdSel=hit[0].id;
      renderWhProducts();const s2=$('whProdSearch');if(s2){s2.focus();s2.select();}
    };
  }
  if($('whPartnerFilter'))$('whPartnerFilter').onchange=e=>{whPartner=e.target.value;whProdPage=1;redraw();};
  if($('whProdSort'))$('whProdSort').onchange=e=>{whProdSort=e.target.value;whProdPage=1;redraw();};
  if($('whProdPer'))$('whProdPer').onchange=e=>{whProdPerPage=parseInt(e.target.value,10)||50;whProdPage=1;redraw();};
  if($('whProdPrev'))$('whProdPrev').onclick=()=>{whProdPage--;redraw();};
  if($('whProdNext'))$('whProdNext').onclick=()=>{whProdPage++;redraw();};
  $('whContent').querySelectorAll('[data-whqf]').forEach(b=>b.onclick=()=>{whQuickFilter=b.dataset.whqf;whProdPage=1;redraw();});
  if($('whUnmatchedBtn'))$('whUnmatchedBtn').onclick=async()=>{
    const btn=$('whUnmatchedBtn');const orig=btn.textContent;btn.disabled=true;btn.textContent='Проверяем…';
    try{await inboundUnmatchedModal();}
    finally{if(btn){btn.disabled=false;btn.textContent=orig;}}
  };
  if(showKet&&_whUnmatchedCount==null)loadWhUnmatchedCount().then(redraw).catch(()=>{});
  $('whContent').querySelectorAll('[data-whedit]').forEach(b=>b.onclick=e=>{e.stopPropagation();productPanel(b.dataset.whedit);});
  $('whContent').querySelectorAll('[data-whlabel]').forEach(b=>b.onclick=e=>{e.stopPropagation();productLabelModal(b.dataset.whlabel);});
  $('whContent').querySelectorAll('[data-whrow]').forEach(tr=>{
    tr.onclick=()=>{whProdSel=whProdSel===tr.dataset.whrow?'':tr.dataset.whrow;redraw();};
    tr.ondblclick=()=>productPanel(tr.dataset.whrow);
  });
  if(sel)whProdSideBind(sel);
  if(!window._whSlashBound){
    window._whSlashBound=true;
    document.addEventListener('keydown',e=>{
      if(e.key!=='/'||S.tab!=='cash'||whSub!=='products'||document.querySelector('.overlay'))return;
      const t=e.target;if(t&&(/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)||t.isContentEditable))return;
      const f=$('whProdSearch');if(f){e.preventDefault();f.focus();f.select();}
    });
  }
}
/* Боковая карточка товара: остатки по выбранному складу, действия и последние движения. */
function whProdSideHtml(p){
  const r=wmsRow(p.id);
  const fact=productStock(p),reserved=productReserved(p.id),avail=productAvailable(p);
  const mc=wmsData('pm:'+wmsWh+':'+p.id,()=>wmsCall('wms_journal',{p_warehouse:wmsWh||null,p_partner:null,p_product:p.id,p_op:null,p_from:null,p_to:null,p_limit:5,p_offset:0}),60000);
  const moves=(mc.data&&mc.data.rows)||[];
  const ket=!!String(p.ket_sku||'').trim();
  const others=(S.warehouses||[]).filter(w=>w.id!==wmsWh&&w.active!==false);
  return `<aside class="wh3-card wh3-side">
    <div class="wh3-side-top"><div class="wh3-crumb">${esc(p.partner_id?whPartnerName(p.partner_id):'—')}</div><button class="wh3-icon" id="whSideClose" title="Закрыть">×</button></div>
    <h3>${esc(p.name||'—')}</h3>
    ${p.photo?`<img class="wh3-side-photo" src="${p.photo}" alt="">`:''}
    <div class="wh3-tiles">
      <div class="wh3-tile"><span>Факт</span><b>${fact}</b></div>
      <div class="wh3-tile"><span>Резерв</span><b>${reserved}</b></div>
      <div class="wh3-tile g"><span>Доступно</span><b>${avail}</b></div>
    </div>
    <div class="wh3-kv">
      <span>Штрих-код</span><b>${esc(p.barcode||'—')}</b>
      <span>Артикул</span><b>${esc(p.sku||'—')}</b>
      <span>Ячейка</span><b>${esc(productCell(p)||'—')}</b>
      <span>KET</span><b>${ket?'Привязан':'Нет'}</b>
      ${r.d||r.c?`<span>Брак / проверка</span><b>${r.d} / ${r.c}</b>`:''}
      ${r.t||r.w?`<span>В доставке / ждёт возврата</span><b>${r.t} / ${r.w}</b>`:''}
    </div>
    <div class="wh3-side-btns">
      ${wmsCan('edit')?`<button class="wh3-btn primary" id="whSideIn">+ Приход</button><button class="wh3-btn" id="whSideOut">− Списание</button>
      ${others.length?'<button class="wh3-btn" id="whSideMove">Переместить</button>':''}`:''}
      <button class="wh3-btn" id="whSideLabel">Этикетка</button>
    </div>
    <b style="font-size:14px">Последние движения</b>
    ${moves.length?`<ul class="wh3-mini">${moves.map(m=>{const sg=wmsMoveSign(m);
      return `<li><span>${esc(WMS_OP[m.op]||m.op)} · ${esc(wmsWhen(m.created_at))}</span><b class="${sg==='+'?'wh3-plus':sg==='−'?'wh3-minus':''}">${sg}${m.qty}</b></li>`;}).join('')}</ul>`
      :`<div class="wh3-psub" style="margin:6px 0 8px">${mc.data?'Движений по этому складу ещё нет':(mc.err?esc(mc.err):'Загружаем…')}</div>`}
    <div style="display:flex;gap:14px;flex-wrap:wrap"><button class="wh3-link" id="whSideHist">Вся история →</button><button class="wh3-link" id="whSideCard">Карточка товара</button></div>
  </aside>`;
}
function whProdSideBind(p){
  const on=(id,fn)=>{const el=$(id);if(el)el.onclick=fn;};
  on('whSideClose',()=>{whProdSel='';renderWhProducts();});
  on('whSideIn',()=>wmsReceiptForm(p.id));
  on('whSideOut',()=>wmsAdjustForm(p.id,'minus'));
  on('whSideMove',()=>wmsTransferForm((S.warehouses||[]).filter(w=>w.id!==wmsWh&&w.active!==false),p.id));
  on('whSideLabel',()=>productLabelModal(p.id));
  on('whSideCard',()=>productPanel(p.id));
  on('whSideHist',()=>{wmsJ={from:'',to:'',op:'',product:p.id,productName:p.name||'',limit:100};whSub='journal';renderCash();});
}
/* КУДА ВСТАЁТ ПАНЕЛЬ СТРАНИЦ (24.11.2026). На компьютере она плавает у нижнего края экрана.
   На телефоне так нельзя: пять кнопок и подпись складываются в три ряда, и приклеенная к низу
   панель закрывала таблицу почти целиком (жалоба владельца по «SPA трафику» и «Складу»:
   «пагинация на весь экран, ничего не видно»). Поэтому на телефоне панель лежит В ПОТОКЕ, сразу
   под таблицей, и ничего не перекрывает. Отступ под плавающую панель (has-pager) при этом не
   ставим — освобождать подвал не подо что. */
function pagerMount(bar,anchor){
  if(anchor&&typeof isMobileView==='function'&&isMobileView()){
    bar.classList.add('op-top','op-under');anchor.after(bar);return;
  }
  const m=$('main');if(m)m.classList.add('has-pager');
  document.body.appendChild(bar);
}
// плавающая панель пагинации для списка товаров (тот же вид, что у заказов/заявок/КЕТ)
function removeWhProductsPager(){const ex=$('whProdPager');if(ex)ex.remove();
  const m=$('main');if(m&&!$('ordersPager')&&!$('pickupsPager')&&!$('inboundPager'))m.classList.remove('has-pager');}
function renderWhProductsPager(total,totalPages,startIdx,shownCount){
  removeWhProductsPager();
  if(!total)return;
  // Если всё уместилось на одной странице, панель не нужна: листать нечего, а выбор
  // «сколько на странице» на коротком списке ничего не меняет. Зато панель висит
  // поверх содержимого: она прикреплена к низу экрана, и на списке из пяти строк
  // закрывала их целиком — это и было видно на складе.
  if(totalPages<=1)return;
  const from=startIdx+1, to=startIdx+shownCount;
  const bar=document.createElement('div');
  bar.id='whProdPager';bar.className='orders-pager';
  bar.innerHTML=`
    <button class="op-btn" id="whProdRefreshBtn" title="Подтянуть свежие данные">🔄</button>
    <div class="op-info">Показаны <b>${from}–${to}</b> из <b>${total}</b></div>
    <div class="op-perpage">
      <span>На странице:</span>
      <div class="op-pp-wrap">
        <button class="op-btn op-pp-btn" id="whProdPerPageBtn">${whProdPerPage} ▾</button>
        <div class="op-pp-menu" id="whProdPerPageMenu" style="display:none">
          ${ORDERS_PAGE_SIZES.map(s=>`<button class="op-pp-item ${s===whProdPerPage?'active':''}" data-whprodpp="${s}">${s}</button>`).join('')}
        </div>
      </div>
    </div>
    <div class="op-nav">
      <button class="op-btn" data-whprodpage="first" ${whProdPage<=1?'disabled':''} title="В начало">«</button>
      <button class="op-btn" data-whprodpage="prev" ${whProdPage<=1?'disabled':''}>‹ Назад</button>
      <span class="op-page">Стр. ${whProdPage} / ${totalPages}</span>
      <button class="op-btn" data-whprodpage="next" ${whProdPage>=totalPages?'disabled':''}>Вперёд ›</button>
      <button class="op-btn" data-whprodpage="last" ${whProdPage>=totalPages?'disabled':''} title="В конец">»</button>
    </div>`;
  {const t=$('whProdTable');pagerMount(bar,t?t.closest('.table-scroll'):null);}
  const whProdRefreshBtn=bar.querySelector('#whProdRefreshBtn');
  if(whProdRefreshBtn)whProdRefreshBtn.onclick=async()=>{
    whProdRefreshBtn.disabled=true;whProdRefreshBtn.textContent='…';
    try{await refreshForTab(S.tab);renderWhProducts();toast('Обновлено');}
    finally{if(whProdRefreshBtn){whProdRefreshBtn.disabled=false;whProdRefreshBtn.textContent='🔄';}}
  };
  const ppBtn=bar.querySelector('#whProdPerPageBtn'), ppMenu=bar.querySelector('#whProdPerPageMenu');
  if(ppBtn)ppBtn.onclick=e=>{e.stopPropagation();ppMenu.style.display=ppMenu.style.display==='none'?'flex':'none';};
  bar.querySelectorAll('[data-whprodpp]').forEach(b=>b.onclick=()=>{
    whProdPerPage=parseInt(b.dataset.whprodpp,10)||50;whProdPage=1;renderWhProducts();
    const t=$('whProdTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
  });
  document.addEventListener('click',function closeWhProdPP(ev){
    if(ppMenu&&!ppMenu.contains(ev.target)&&ev.target!==ppBtn){ppMenu.style.display='none';}
  },{once:true});
  bar.querySelectorAll('[data-whprodpage]').forEach(b=>b.onclick=()=>{
    const a=b.dataset.whprodpage;
    if(a==='first')whProdPage=1;
    else if(a==='prev')whProdPage=Math.max(1,whProdPage-1);
    else if(a==='next')whProdPage=Math.min(totalPages,whProdPage+1);
    else if(a==='last')whProdPage=totalPages;
    renderWhProducts();
    const t=$('whProdTable');if(t)t.scrollIntoView({behavior:'smooth',block:'start'});
  });
}

/* ВЕС ТОВАРА В КАРТОЧКЕ (просьба владельца 02.12.2026): «Габаритный вес» и «Фактический вес»,
   оба в граммах. Под габаритным — три поля размеров: вписали сантиметры, вес посчитался сам
   (та же формула, что у калькулятора в «Склад» → «Настройки», volWeightGrams). Одна разметка на
   форму нового товара и на карточку существующего. */
function productWeightFieldsHtml(p,canEdit){
  if(!productWeightReady())return '';
  p=p||{};
  const dis=canEdit?'':'disabled';
  const v=x=>(x==null||x==='')?'':String(+x);
  return `<div class="field"><label>Габаритный вес, г</label><input id="p_wdim" inputmode="decimal" value="${v(p.weight_dim_g)}" placeholder="напр. 14" ${dis}>
        ${canEdit?`<div class="vw-calc"><input id="p_vl" inputmode="decimal" placeholder="Длина, см"><input id="p_vw" inputmode="decimal" placeholder="Ширина, см"><input id="p_vh" inputmode="decimal" placeholder="Высота, см"></div>
        <span class="hint">Впишите размеры в сантиметрах — вес посчитается сам: длина × ширина × высота ÷ 5.</span>`:''}</div>
      <div class="field"><label>Фактический вес, г</label><input id="p_wfact" inputmode="decimal" value="${v(p.weight_fact_g)}" placeholder="напр. 250" ${dis}>
        <span class="hint">Вес одной штуки на весах, в граммах. По нему считается вес заказа в реестре «Fullfilment»; не заполнен — берётся габаритный.</span></div>`;
}
function productWeightBind(){
  const ids=['p_vl','p_vw','p_vh'];
  ids.forEach(id=>{const el=$(id);if(!el)return;
    el.oninput=()=>{const g=volWeightGrams(val('p_vl'),val('p_vw'),val('p_vh'));if(g!=null&&$('p_wdim'))$('p_wdim').value=String(g);};});
}
// {} — полей на экране нет (колонок ещё нет в базе); false — вписано не число
function productWeightRead(){
  if(!$('p_wdim')||!$('p_wfact'))return {};
  const a=numLoose(val('p_wdim')),b=numLoose(val('p_wfact'));
  if((a!=null&&(isNaN(a)||a<0))||(b!=null&&(isNaN(b)||b<0)))return false;
  return {weight_dim_g:a,weight_fact_g:b};
}
// форма добавления/редактирования товара
// форма СОЗДАНИЯ нового товара (центрированное модальное окно — как раньше)
function productModal(){
  if(!isAdmin()&&!can('cash','create')){toast('Нет прав на добавление товаров');return;}
  let photoDataUrl=null;
  const body=`
    <div class="form-grid">
      <div class="field full"><label>Фото товара</label>
        <div style="display:flex;align-items:center;gap:14px">
          <div id="p_photoPreview" style="width:64px;height:64px;border-radius:12px;background:#eef0f4;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:26px">📦</div>
          <input type="file" id="p_photoFile" accept="image/*">
        </div>
      </div>
      <div class="field full"><label>Название товара <span style="color:var(--rust)">*</span></label><input id="p_name" placeholder="Напр. Кроссовки Nike Air Max 42"></div>
      <div class="field full"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>
        <select id="p_partner"><option value="">— выберите партнёра склада —</option>${(S.warehouse_partners||[]).filter(pt=>!pt.archived).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(pt=>`<option value="${pt.id}">${esc(pt.name)}</option>`).join('')}</select>
        ${(!S.warehouse_partners||!S.warehouse_partners.length)?'<span class="hint" style="color:var(--rust)">Сначала добавьте партнёра: «Партнёры» → «Fullfilment»</span>':''}</div>
      <div class="field"><label>Штрих-код</label><input id="p_barcode" placeholder="Оставьте пустым — сгенерируем"></div>
      <div class="field"><label>Артикул</label><input id="p_sku" placeholder="напр. NK-42"><span class="hint">Внутренний код товара. Раньше его можно было задать только импортом, поэтому колонка «Артикул» в списке почти всегда пустовала.</span></div>
      <div class="field full"><label>Тех название</label><input id="p_ketsku" placeholder="напр. brutalin, brutalin2, brutalin-m"><span class="hint">Название товара у отправителя (KET). Если их несколько (разные листинги) — перечислите через запятую.</span></div>
      ${productWeightFieldsHtml(null,true)}
      <div class="field full"><label>Начальные остатки по городам</label>
        <div class="wh-stock-grid">
          <span class="hint">Остаток появится после прихода: «Склад» → «Приход».</span>
        </div>
        <span class="hint">Это стартовый остаток нового товара. Дальнейшие изменения — только через складские операции.</span>
      </div>
    </div>`;
  showModal('Новый товар',body,async()=>{
    const name=val('p_name').trim();
    if(!name){toast('Введите название');return false;}
    const partner_id=val('p_partner')||null;
    if(!partner_id){toast('Выберите партнёра');return false;}
    let barcode=val('p_barcode').trim();
    if(!barcode)barcode=genBarcode();
    const st={};
    document.querySelectorAll('[data-pstock]').forEach(el=>{const c=el.dataset.pstock;const v=el.value.trim();st[c]=v===''?0:parseInt(v,10)||0;});
    const payload={name,partner_id,barcode,sku:val('p_sku').trim()||null,ket_sku:val('p_ketsku').trim()||null,category:null,stock:st,storage_cell:{},photo:photoDataUrl};
    const wgt=productWeightRead();
    if(wgt===false){toast('Вес — число в граммах, например 250');return false;}
    Object.assign(payload,wgt);
    const saved=await dbInsert('products',payload);
    if(!saved){toast('Не удалось сохранить');return false;}
    if(!S.products)S.products=[];S.products.unshift(saved);
    logAction('create','products',{entity_id:saved.id,entity_label:name});
    if(payload.ket_sku){
      const matchedCount=await matchInboundItemsForCodes(saved.id,productKetSkuList(payload));
      // говорим и про ноль: раньше при нуле не показывалось ничего, и человек не понимал,
      // сработала привязка или просто нечего было привязывать
      toast(matchedCount?`Привязано позиций в заказах KET: ${matchedCount}`
                        :'Позиций с такими тех.названиями в заказах KET не нашлось',5000);
      _whUnmatchedCount=null;
      if(S.tab==='ket_orders'&&typeof drawInboundOrders==='function')drawInboundOrders();
    }
    toast('Товар добавлен');renderCash();return true;
  },{wide:true});
  const pf=$('p_photoFile');
  if(pf)pf.onchange=async()=>{
    const f=pf.files&&pf.files[0];if(!f)return;
    try{photoDataUrl=await resizeImageToDataURL(f,300);$('p_photoPreview').innerHTML=`<img src="${photoDataUrl}" style="width:100%;height:100%;object-fit:cover">`;}
    catch(e){toast('Не удалось загрузить изображение');}
  };
  productWeightBind();
}
// боковая выезжающая панель товара (просмотр/редактирование существующего) — вкладки «Информация» / «Движения»
function productPanel(id){
  const p=(S.products||[]).find(x=>x.id===id);
  if(!p){toast('Товар не найден');return;}
  const canEdit=isAdmin()||can('cash','edit');
  let tab='info';
  const ov=document.createElement('div');ov.className='wh2-panel-ov';
  ov.innerHTML=`<div class="wh2-panel">
    <div class="wh2-panel-head"><h3>${esc(p.name||'Товар')}</h3><button class="wh2-panel-x" id="wp_x">×</button></div>
    <div class="wh2-panel-tabs">
      <button data-wptab="info" class="active">Информация</button>
      <button data-wptab="moves">Движения</button>
    </div>
    <div class="wh2-panel-body" id="wp_body"></div>
    <div class="wh2-panel-foot" id="wp_foot"></div>
  </div>`;
  document.body.appendChild(ov);
  ov.onclick=e=>{if(e.target===ov)ov.remove();};
  ov.querySelector('#wp_x').onclick=()=>ov.remove();
  document.addEventListener('keydown',function esc3(e){if(e.key==='Escape'){ov.remove();document.removeEventListener('keydown',esc3);}});

  // Фото грузится отдельно и может прийти уже после открытия карточки. Пока не пришло —
  // photoTouched остаётся false, и поле photo в сохранение НЕ попадает: иначе быстрое
  // «Сохранить» затёрло бы существующее фото пустотой.
  let panelPhotoDataUrl=p.photo||null;
  let photoTouched=(p.photo!==undefined);
  function infoHtml(){
    const stock=(p.stock&&typeof p.stock==='object')?p.stock:{};
    return `
    <div class="form-grid">
      <div class="field full"><label>Фото товара</label>
        <div style="display:flex;align-items:center;gap:14px">
          <div id="p_photoPreview" style="width:72px;height:72px;border-radius:12px;background:#eef0f4;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;font-size:28px">${panelPhotoDataUrl?`<img src="${panelPhotoDataUrl}" style="width:100%;height:100%;object-fit:cover">`:'📦'}</div>
          ${canEdit?`<div style="display:flex;flex-direction:column;gap:6px">
            <input type="file" id="p_photoFile" accept="image/*">
            ${panelPhotoDataUrl?'<button type="button" class="btn sm ghost" id="p_photoRemove">Удалить фото</button>':''}
          </div>`:''}
        </div>
      </div>
      <div class="field full"><label>Название товара <span style="color:var(--rust)">*</span></label><input id="p_name" value="${esc(p.name||'')}" ${canEdit?'':'disabled'}></div>
      <div class="field full"><label>Партнёр склада <span style="color:var(--rust)">*</span></label>
        <select id="p_partner" ${canEdit?'':'disabled'}>${(S.warehouse_partners||[]).filter(pt=>!pt.archived||p.partner_id===pt.id).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(pt=>`<option value="${pt.id}" ${p.partner_id===pt.id?'selected':''}>${esc(pt.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Штрих-код</label><input id="p_barcode" value="${esc(p.barcode||'')}" ${canEdit?'':'disabled'}></div>
      <div class="field"><label>Артикул</label><input id="p_sku" value="${esc(p.sku||'')}" ${canEdit?'':'disabled'}></div>
      <div class="field full"><label>Тех название</label><input id="p_ketsku" value="${esc(p.ket_sku||'')}" ${canEdit?'':'disabled'}><span class="hint">Название товара у отправителя (KET). Через запятую, если их несколько.</span></div>
      ${productWeightFieldsHtml(p,canEdit)}
      <div class="field full"><label>Остатки по складам</label>
        <div id="pp_wms" class="hint">Загружаем остатки…</div>
      </div>
    </div>`;
  }
  function movesHtml(){
    return '<div id="pp_wmsmoves" class="hint">Загружаем движения…</div>';
  }
  function wireInfoActions(){
    document.querySelectorAll('[data-wmquick]').forEach(b=>b.onclick=()=>{ov.remove();whMoveModal(id,b.dataset.wmquick);});
    document.querySelectorAll('[data-wrquick]').forEach(b=>b.onclick=()=>{ov.remove();whReservationModal(id,b.dataset.wrquick);});
    const pf=$('p_photoFile');
    if(pf)pf.onchange=async()=>{
      const f=pf.files&&pf.files[0];if(!f)return;
      try{panelPhotoDataUrl=await resizeImageToDataURL(f,300);photoTouched=true;paint();}
      catch(e){toast('Не удалось загрузить изображение');}
    };
    const pr=$('p_photoRemove');
    if(pr)pr.onclick=()=>{panelPhotoDataUrl=null;photoTouched=true;paint();};
    productWeightBind();
  }
  function paint(){
    ov.querySelectorAll('[data-wptab]').forEach(b=>b.classList.toggle('active',b.dataset.wptab===tab));
    $('wp_body').innerHTML=tab==='info'?infoHtml():movesHtml();
    wmsFillProductPanel(id,tab,()=>ov.remove());
    $('wp_foot').innerHTML=tab==='info'&&canEdit?`<button class="btn ghost" id="wp_cancel">Закрыть</button><button class="btn primary" id="wp_save">Сохранить</button>`:`<button class="btn ghost" id="wp_cancel">Закрыть</button>`;
    $('wp_cancel').onclick=()=>ov.remove();
    if(tab==='info'){
      wireInfoActions();
      const saveBtn=$('wp_save');
      if(saveBtn)saveBtn.onclick=async()=>{
        saveBtn.disabled=true;
        try{
          const name=val('p_name').trim();
          if(!name){toast('Введите название');return;}
          const partner_id=val('p_partner')||null;
          if(!partner_id){toast('Выберите партнёра');return;}
          let barcode=val('p_barcode').trim();if(!barcode)barcode=genBarcode();
          const payload={name,partner_id,barcode,sku:val('p_sku').trim()||null,ket_sku:val('p_ketsku').trim()||null};
          const wgt=productWeightRead();
          if(wgt===false){toast('Вес — число в граммах, например 250');return;}
          Object.assign(payload,wgt);
          if(photoTouched)payload.photo=panelPhotoDataUrl;   // иначе фото не трогаем вовсе
          const saved=await dbUpdate('products',id,payload);
          if(!saved){toast('Не удалось сохранить');return;}
          Object.assign(p,saved);
          const i=(S.products||[]).findIndex(x=>x.id===id);if(i>=0)Object.assign(S.products[i],saved);
          logAction('update','products',{entity_id:id,entity_label:name});
          if(payload.ket_sku){
            const matchedCount=await matchInboundItemsForCodes(id,productKetSkuList(payload));
            toast(matchedCount?`Привязано позиций в заказах KET: ${matchedCount}`
                              :'Позиций с такими тех.названиями в заказах KET не нашлось',5000);
            _whUnmatchedCount=null;
          }
          toast('Товар изменён');ov.remove();renderCash();
        }finally{saveBtn.disabled=false;}
      };
    }
  }
  ov.querySelectorAll('[data-wptab]').forEach(b=>b.onclick=()=>{tab=b.dataset.wptab;paint();});
  paint();
  // фото в списке не грузится (оно тяжёлое) — подтягиваем для открытой карточки и
  // перерисовываем, когда пришло
  if(p.photo===undefined){
    ensureProductPhotos([id]).then(()=>{
      // Отмечаем «фото под нашим контролем» ТОЛЬКО если оно реально пришло. Иначе (запрос не
      // удался, строку не вернули) сохранение отправило бы photo:null и затёрло существующее.
      if(p.photo===undefined)return;
      panelPhotoDataUrl=p.photo||null;photoTouched=true;
      if(document.body.contains(ov)&&tab==='info')paint();
    });
  }
}

// этикетка со штрих-кодом (для печати)
function productLabelModal(id){
  const p=(S.products||[]).find(x=>x.id===id);if(!p)return;
  const bc=p.barcode||'';
  // простой рисунок штрих-кода полосками из цифр, растянутый под ширину этикетки 58мм
  const bars=bc.split('').map(d=>{const w=(2.3+(parseInt(d,10)%3)*1.5).toFixed(2);return `<span style="display:inline-block;width:${w}mm;height:100%;background:#000;margin-right:0.4mm"></span>`;}).join('');
  const body=`
    <div class="wh-label" id="whLabelPrint">
      <div class="wh-label-name">${esc(p.name||'')}</div>
      <div class="wh-label-bars">${bars}</div>
      <div class="wh-label-code">${esc(bc)}</div>
      ${p.sku?`<div class="wh-label-sku">Арт: ${esc(p.sku)}</div>`:''}
    </div>
    <div class="hint" style="text-align:center;margin-top:8px">Размер этикетки: 58×40 мм — при печати выберите этот же размер бумаги в настройках принтера.</div>
    <div style="text-align:center;margin-top:10px"><button class="btn primary" onclick="window.print()">🖨 Печать</button></div>`;
  showInfo('Этикетка товара',body);
}

// импорт списка товаров из CSV/вставленного текста
function productImportModal(){
  const body=`
    <div class="wh-hint">Вставьте список товаров. Каждый товар с новой строки. Формат: <b>название;штрих-код;артикул;категория</b><br>Штрих-код, артикул и категория необязательны. Если штрих-кода нет — сгенерируется.</div>
    <div class="field full"><label>Партнёр склада (для всех импортируемых товаров) <span style="color:var(--rust)">*</span></label>
      <select id="whImportPartner"><option value="">— выберите партнёра склада —</option>${(S.warehouse_partners||[]).filter(pt=>!pt.archived).slice().sort((a,b)=>(a.name||'').localeCompare(b.name||'')).map(pt=>`<option value="${pt.id}" ${whPartner===pt.id?'selected':''}>${esc(pt.name)}</option>`).join('')}</select></div>
    <textarea id="whImportText" rows="9" placeholder="Кроссовки Nike;4870123456789;NK-42;Обувь&#10;Футболка белая M;;TS-M;Одежда&#10;Носки;;;"></textarea>
    <div class="wh-hint">Товары добавятся с остатком 0. Остатки проставите потом при редактировании.</div>`;
  showModal('Импорт товаров',body,async()=>{
    const partner_id=val('whImportPartner')||null;
    if(!partner_id){toast('Выберите партнёра');return false;}
    const txt=(val('whImportText')||'').trim();
    if(!txt){toast('Вставьте список');return false;}
    const lines=txt.split('\n').map(l=>l.trim()).filter(Boolean);
    let added=0;const batch=[];
    for(const line of lines){
      const [name,barcode,sku,category]=line.split(';').map(s=>(s||'').trim());
      if(!name)continue;
      batch.push({name,partner_id,barcode:barcode||genBarcode(),sku:sku||null,category:category||null,stock:{}});
    }
    if(!batch.length){toast('Нет строк для импорта');return false;}
    // Вставляем пачками, а не по одной строке: сто товаров — это был сто запросов подряд.
    // Рядом, в создании заказов по заявке, так уже сделано.
    const CH=200;
    for(let i=0;i<batch.length;i+=CH){
      const {data,error}=await sb.from('products').insert(batch.slice(i,i+CH)).select();
      if(error){console.error('импорт товаров',error);toast('Ошибка импорта: '+error.message);break;}
      if(data){if(!S.products)S.products=[];data.forEach(r=>S.products.unshift(r));added+=data.length;}
    }
    logAction('create','products',{entity_label:`импорт ${added} товаров`});
    toast(`Добавлено товаров: ${added}`);renderCash();return true;
  },{wide:true});
}
// импорт тех.названий KET (напр. выгрузка «Общие данные»): строка = тех.название;описание;партнёр(менеджер)
// у одного описания может быть несколько строк с разными тех.названиями — они автоматически
// объединяются в один товар (ket_sku через запятую). Партнёр сопоставляется по названию (без учёта регистра).
// Если товар с таким названием ИЛИ с таким тех.названием уже существует — новые коды добавляются к нему,
// а не создаётся дубль.
function productImportKetModal(){
  const body=`
    <div class="wh-hint">Вставьте строки в формате <b>тех.название;описание товара;партнёр (менеджер)</b> — по одной на строку.
      Партнёр ищется по названию среди уже заведённых «Партнёров склада» (регистр не важен).
      Если у одного описания несколько строк с разными тех.названиями — они объединятся в один товар.
      Уже существующие товары этого партнёра (по названию или по уже привязанному тех.названию) не дублируются — новые коды просто добавятся к ним.
      Одинаковое тех.название у разных партнёров — это разные товары: строка без найденного партнёра пропускается.</div>
    <textarea id="whImportKetText" rows="10" placeholder="146;Ketoform;VECTOR&#10;146H;Ketoform;VECTOR&#10;janamen_for_man;Janamen for man;JanaMen"></textarea>`;
  showModal('Импорт тех.названий KET',body,async()=>{
    const txt=(val('whImportKetText')||'').trim();
    if(!txt){toast('Вставьте список');return false;}
    const rows=txt.split('\n').map(l=>l.trim()).filter(Boolean).map(line=>{
      const parts=(line.includes('\t')?line.split('\t'):line.split(';')).map(s=>(s||'').trim());
      return {tech:parts[0]||'',desc:parts[1]||'',mgr:parts[2]||''};
    }).filter(r=>r.tech&&r.desc);
    if(!rows.length){toast('Нет строк для импорта');return false;}
    // группировка по нормализованному описанию — объединяем тех.названия одного товара
    const groups=new Map(); // descNorm -> {desc,mgr,codes:[]}
    rows.forEach(r=>{
      const key=r.desc.toLowerCase().replace(/\s+/g,' ').trim();
      if(!groups.has(key))groups.set(key,{desc:r.desc,mgr:r.mgr,codes:[]});
      const g=groups.get(key);
      if(!g.codes.some(c=>normKetSku(c)===normKetSku(r.tech)))g.codes.push(r.tech);
    });
    // индекс уже привязанных кодов по всем товарам (чтобы не плодить дубли)
    // С 04.12.2026 индекс — по паре «партнёр + код»: одно и то же тех название у разных партнёров
    // означает разные товары, и общий индекс дописывал код товару ЧУЖОГО партнёра.
    const ck=(pid,c)=>(pid||'')+'|'+normKetSku(c);
    const nk=(pid,n)=>(pid||'')+'|'+String(n||'').toLowerCase().trim();
    const codeIndex=new Map(); // партнёр|код -> product
    (S.products||[]).forEach(p=>productKetSkuList(p).forEach(c=>codeIndex.set(ck(p.partner_id,c),p)));
    const nameIndex=new Map(); // партнёр|название -> product
    (S.products||[]).forEach(p=>nameIndex.set(nk(p.partner_id,p.name),p));
    const partnerByName=new Map();
    (S.warehouse_partners||[]).forEach(pt=>partnerByName.set((pt.name||'').toLowerCase().trim(),pt.id));
    let created=0,updated=0,noPartner=0;const noPartnerNames=new Set();
    const touched=[];   // товары, которых импорт коснулся — по ним и запускаем привязку
    for(const g of groups.values()){
      // существующий товар ЭТОГО ЖЕ партнёра: сперва по совпадению тех.кода, иначе по точному названию
      const partner_id=partnerByName.get((g.mgr||'').toLowerCase().trim())||null;
      if(!partner_id){noPartner++;noPartnerNames.add(g.mgr||'(пусто)');continue;}
      let existing=null;
      for(const c of g.codes){const p=codeIndex.get(ck(partner_id,c));if(p){existing=p;break;}}
      if(!existing)existing=nameIndex.get(nk(partner_id,g.desc))||null;
      if(existing){
        let merged=existing.ket_sku||'';
        g.codes.forEach(c=>{merged=mergeKetSku(merged,c);});
        if(merged!==(existing.ket_sku||'')){
          const upd=await dbUpdate('products',existing.id,{ket_sku:merged});
          if(upd){Object.assign(existing,upd);updated++;}
        }
        touched.push(existing);
        continue;
      }
      const payload={name:g.desc,partner_id,barcode:genBarcode(),sku:null,category:null,stock:{},ket_sku:g.codes.join(', ')};
      const saved=await dbInsert('products',payload);
      if(saved){if(!S.products)S.products=[];S.products.unshift(saved);nameIndex.set(nk(partner_id,g.desc),saved);g.codes.forEach(c=>codeIndex.set(ck(partner_id,c),saved));created++;touched.push(saved);}
    }
    logAction('create','products',{entity_label:`импорт KET: создано ${created}, обновлено ${updated}`});
    // Привязка идёт по базе, а не по загруженным на экран заказам. Раньше здесь ради неё
    // выкачивалась вся история KET (десятки тысяч заказов со всем составом), и всё равно
    // привязывалось только то, что попало в память — см. matchInboundItemsForCodes.
    let linked=0;
    for(const pr of touched){
      try{linked+=await matchInboundItemsForCodes(pr.id,productKetSkuList(pr));}catch(e){console.error('привязка после импорта',e);}
    }
    _whUnmatchedCount=null;   // счётчик «требуют привязки» пересчитаем заново
    let msg=`Создано товаров: ${created}, обновлено (добавлены коды): ${updated}`;
    msg+=`. Привязано позиций в заказах KET: ${linked}`;
    if(noPartner)msg+=`. Пропущено без партнёра: ${noPartner} (${[...noPartnerNames].join(', ')})`;
    toast(msg,7000);renderCash();return true;
  },{wide:true});
}

// Этап 3 и 4 — сделаем после обкатки товаров
/* ── ЭТАП 3: СБОРКА ЗАКАЗА СО СКАНИРОВАНИЕМ ── */
// состав заказа хранится в wh_order_items: {order_code, product_id, qty}
// пока состав вводится вручную; позже придёт из KET
let _asmOrder=null;      // текущий собираемый заказ {code, items:[{product_id,qty,scanned}]}
/* СБОРКА ОДНА НА ВСЕ ЗАКАЗЫ (просьба владельца 30.11.2026: «курьер и почта объедини, чтобы
   собирался любой заказ»). Переключателя «Курьер / Почта» больше нет: тип доставки сборке не
   нужен — она списывает товар одинаково, — и остался только подписью в карточке заказа. */
function renderWhAssembly(){
  // Очередь — складские заказы, которые ждут сборки. Заказ KET в неё не встаёт: его открывает сканер.
  const qc=wmsData('queue:'+wmsWh,()=>wmsCall('wms_list',{p_kind:'orders',p_status:'new,short,reserved,picking',p_limit:200}));
  const queue=(qc.data||[]).filter(o=>o.warehouse_id===wmsWh);
  const openId=_asmOrder&&_asmOrder.wmsId;
  $('whContent').innerHTML=wmsOffBanner()+`
    <div class="wh3-card wh3-asm-top">
      <div class="wh3-asm-row">
        <label class="wh3-scan">${WH_ICON_SCAN}<input id="asmOrderInput" placeholder="Сканируйте заказ, затем каждый товар" autocomplete="off"><span class="ok">сканер готов</span></label>
      </div>
      <div class="hint">Отсканируйте штрих-код заказа: он откроется справа. Потом сканируйте товары — каждый отметится сам. Собирается любой заказ: курьерский и почтовый.</div>
    </div>
    <div class="wh3-asm">
      <div class="wh3-card">
        <div class="wh3-card-head"><h2>Очередь на сборку</h2><small>${queue.length?queue.length+' · сначала новые':''}</small></div>
        ${queue.length?queue.map(o=>`<button class="wh3-q ${o.id===openId?'sel':''}" data-asmq="${esc(o.id)}">
          <div class="wh3-q-top"><b>${esc(o.code)}</b>${wmsBadge(o.stock_status)}</div>
          <span>${esc(o.partner||'разные партнёры')} · ${o.lines} поз. · ${o.units} шт.</span>
          <span>создан ${esc(wmsWhen(o.created_at))}</span></button>`).join('')
          :`<div class="wh3-empty" style="border-top:1px solid var(--line)">${qc.data?'<b>Очередь пуста</b>Заказ KET открывается сканером, складской заказ создаётся во вкладке «Заказы».':(qc.err?esc(qc.err):'Загружаем…')}</div>`}
      </div>
      <div id="asmBody"><div class="wh3-card"><div class="wh3-empty"><b>Заказ не открыт</b>Отсканируйте код заказа или выберите его в очереди слева.</div></div></div>
    </div>`;
  $('whContent').querySelectorAll('[data-asmq]').forEach(b=>b.onclick=()=>wmsAsmOpen(b.dataset.asmq));
  const inp=$('asmOrderInput');
  if(inp){
    // одно поле на всё: сначала код заказа, потом штрих-коды товаров (сканер печатает код и жмёт Enter)
    inp.onkeydown=async e=>{
      if(e.key!=='Enter')return;
      e.preventDefault();
      const code=inp.value.trim();inp.value='';
      if(!code)return;
      if(_asmOrder)scanItem(code);else await startAssembly(code);
      const again=$('asmOrderInput');if(again&&!document.querySelector('.overlay'))again.focus();
    };
    if(!document.querySelector('.overlay'))inp.focus();
  }
  if(_asmOrder)drawAssembly();
}
// сообщение, когда введённый заказ относится к другому типу доставки (не той вкладке)
function asmWrongTabHtml(code,actualType){
  const otherLabel=actualType==='mail'?'Почтовая':'Курьерская';
  const otherWord=actualType==='mail'?'почтовый':'курьерский';
  return `<div class="panel"><div class="empty"><div class="big">Не та вкладка сборки</div>
    Заказ «${esc(code)}» — ${otherWord}. Откройте вкладку «${otherLabel} сборка», чтобы собрать его.</div></div>`;
}

/* ── ПРИВЯЗКА СКАНЕРОМ ПРИ СБОРКЕ (24.11.2026) ──
   KET присылает в заказе только техническое название товара — ни штрих-кода, ни нашего
   артикула. Пока название не привязано к товару склада, заказ собрать было нельзя, и за
   месяц так висела каждая третья позиция. Теперь сборщик делает привязку попутно: видит в
   заказе незнакомое название, берёт товар с полки и пикает его штрих-код.

   ПОДТВЕРЖДЕНИЕ — КНОПКОЙ НА ЭКРАНЕ, А НЕ confirm(). Сканер — это клавиатура: он печатает код
   и жмёт Enter. Системное окно с вопросом следующий же скан закрыл бы своим Enter, и привязка
   записалась бы сама. А она постоянная и действует на все будущие заказы: неверная привязка —
   это списание не того остатка. Кнопку нажимают мышью, а новый скан просто заменяет вопрос.

   КОД, УЖЕ ЗАПИСАННЫЙ У ДРУГОГО ТОВАРА, НЕ ПРИВЯЗЫВАЕМ: приём берёт товар, только когда
   название есть ровно у одного (receive-order), и третий претендент сделал бы хуже. */
let _asmBind=null;
async function asmFetchInbound(code){
  try{
    const {data,error}=await sb.from('inbound_orders').select('id,code,external_id,index,stock_written,match_status,source,client,city,address')
      [/^\d{8}$/.test(code)?'or':'eq'](...(/^\d{8}$/.test(code)?[`external_id.eq.${code},code.eq.${code}`]:['external_id',code])).order('created_at',{ascending:false}).limit(1);
    if(error)throw error;
    // короткий код (начало id) печатался на старых ярлыках — его ищем только в памяти
    const order=(data&&data[0])||(S.inbound_orders||[]).find(o=>String(o.id).slice(0,8)===code)||null;
    if(!order)return null;
    const r=await sb.from('inbound_order_items').select('id,inbound_order_id,ket_sku,product_id,qty,matched').eq('inbound_order_id',order.id);
    if(r.error)throw r.error;
    return {order,items:r.data||[]};
  }catch(e){console.error('asmFetchInbound',e);toast('Не удалось найти заказ KET: '+String(e&&e.message||e));return null;}
}
function asmBindPanelHtml(){
  if(!_asmBind||!_asmOrder)return '';
  const unbound=_asmOrder.items.filter(i=>!i.product_id);
  if(!unbound.length){_asmBind=null;return '';}
  return `<div class="asm-bind"><div class="asm-bind-q">Вы пикнули <b>${esc(_asmBind.product.name)}</b>. Какое это название от KET?</div>
    <div class="asm-bind-btns">${unbound.map(it=>`<button class="btn primary sm" type="button" data-asmbind="${esc(it.itemId)}">Это «${esc(it.ket_sku||'?')}»</button>`).join('')}
      <button class="btn ghost sm" type="button" data-asmbind="">Не то, отмена</button></div>
    <div class="asm-bind-note">Привязка запомнится: следующие заказы с этим названием подхватятся сами.</div></div>`;
}
async function asmBindApply(itemId,btn){
  const bind=_asmBind;_asmBind=null;
  if(!itemId||!bind||!_asmOrder){drawAssembly();return;}
  const it=_asmOrder.items.find(i=>i.itemId===itemId), p=bind.product;
  if(!it||it.product_id||!p){drawAssembly();return;}
  const norm=normKetSku(it.ket_sku);
  // Название может повторяться у товаров РАЗНЫХ партнёров (04.12.2026): товар ищется по паре
  // «номер партнёра + название». Поэтому занятым оно считается только у товара ТОГО ЖЕ партнёра,
  // а товар чужого партнёра к этому заказу не привязываем — заказ его всё равно не подхватит.
  let own=null;
  try{const r=await sb.rpc('inb_order_partners',{p_order:_asmOrder.inboundId});if(!r.error&&r.data)own=r.data.partners||[];}catch(e){}
  if(own&&own.length&&!own.some(x=>x.id===p.partner_id)){
    showInfo('Товар другого партнёра',`<div class="hint">Этот заказ пришёл от партнёра <b>${esc(own.map(x=>x.name).join(', '))}</b>, а «${esc(p.name)}» записан на партнёра <b>${esc(whPartnerName(p.partner_id)||'—')}</b>.<br><br>Название <b>${esc(it.ket_sku)}</b> у разных партнёров означает разные товары, поэтому привязать можно только товар того же партнёра. Если это тот самый товар — поправьте партнёра в его карточке.</div>`);
    drawAssembly();return;
  }
  const other=(S.products||[]).find(x=>x.id!==p.id&&(x.partner_id||null)===(p.partner_id||null)&&productKetSkuList(x).some(c=>normKetSku(c)===norm));
  if(other){
    showInfo('Название уже занято',`<div class="hint">Название <b>${esc(it.ket_sku)}</b> уже записано у товара <b>${esc(other.name)}</b>.<br><br>Привязывать его ещё и к «${esc(p.name)}» нельзя: система не будет знать, какой из двух списывать. Откройте карточки этих товаров в «Складе» и оставьте название у одного.</div>`);
    drawAssembly();return;
  }
  if(btn)btn.disabled=true;
  try{
    const merged=mergeKetSku(p.ket_sku||'',it.ket_sku);
    if(merged!==(p.ket_sku||'')){
      const u=await dbUpdate('products',p.id,{ket_sku:merged});
      if(!u)throw new Error('не удалось записать название в карточку товара');
      p.ket_sku=merged;
    }
    // эту позицию — напрямую по id: в названии бывают запятые и скобки, с ними поиск по тексту не работает
    const {error}=await sb.from('inbound_order_items').update({product_id:p.id,matched:true}).eq('id',it.itemId);
    if(error)throw error;
    it.product_id=p.id;
    const more=await matchInboundItemsForCodes(p.id,[it.ket_sku]);   // остальные заказы с этим названием
    await refreshInboundMatchStatus([_asmOrder.inboundId]);
    logAction('update','products',{entity_label:`Привязка при сборке: «${it.ket_sku}» → ${p.name}`});
    if(productStock(p)>0)it.scanned=Math.min(it.qty,1);              // товар уже в руках — этот скан засчитан
    toast(`Привязано: «${it.ket_sku}» → ${p.name}`+(more?` · подхвачено в других заказах: ${more}`:''));
  }catch(e){toast('Не удалось привязать: '+String(e&&e.message||e));}
  drawAssembly();
}
// находим заказ по коду/треку и его состав
async function startAssembly(code){
  let asmType='';   // тип доставки — только подпись в карточке: курьер, почта или неизвестно
  // 1) собственные заказы (созданы из заявок на забор, состав вводится вручную через "Указать состав заказа")
  const order=(S.orders||[]).find(o=>String(o.code||'')===code||String(o.track||'')===code||String(o.id).slice(0,8)===code);
  if(order&&order.delivery_id){
    const ownType=isCourierDelivery(order.delivery_id)?'courier':'mail';
    asmType=ownType;
  }
  const items=(S.wh_order_items||[]).filter(it=>it.order_code===code||(order&&it.order_code===String(order.code)));
  if(items.length){
    _asmOrder={kind:'own',assemblyType:asmType,code,order,rcpt:order?[order.client,order.address].filter(Boolean).join(' · '):'',items:items.map(it=>({product_id:it.product_id,qty:it.qty||1,scanned:0}))};
    drawAssembly();
    return;
  }
  // 2) заказы из интеграции KET (Заказы → Заказы КЕТ) — состав уже привязан к товарам там
  // Заказ KET и его состав берём ОДНИМ запросом по номеру. До 24.11.2026 первая же сборка за
  // сеанс грузила ради этого всю историю: 91 тысячу заказов и 212 тысяч позиций.
  const found=await asmFetchInbound(code);
  const inb=found&&found.order;
  if(inb){
    const inbType=inboundDeliveryType(inb);
    asmType=inbType;
    if(inb.stock_written){
      $('asmBody').innerHTML=`<div class="panel"><div class="empty"><div class="big">Заказ уже собран</div>Склад по заказу КЕТ «${esc(code)}» уже был списан ранее (в разделе «Заказы КЕТ»).</div></div>`;
      return;
    }
    const inbItems=found.items;
    // НЕПРИВЯЗАННОЕ НАЗВАНИЕ БОЛЬШЕ НЕ ТУПИК (24.11.2026): сборщик берёт товар с полки и пикает
    // его штрих-код — так название от KET привязывается к товару прямо здесь (см. asmBindApply).
    // Тупик остался только для пустого состава и для того, кому нельзя править товары.
    const asmCanBind=isAdmin()||can('cash','edit');
    if(!inbItems.length||(inbItems.some(it=>!it.matched||!it.product_id)&&!asmCanBind)){
      $('asmBody').innerHTML=`<div class="panel"><div class="empty"><div class="big">Товары ещё не привязаны</div>Это заказ из KET, но не все позиции привязаны к товарам склада. Откройте «Заказы → Заказы КЕТ», найдите заказ «${esc(code)}» и нажмите «Привязать».</div></div>`;
      return;
    }
    _asmBind=null;
    _asmOrder={kind:'ket',assemblyType:asmType,code,inboundId:inb.id,rcpt:[inb.client,inb.city,inb.address].filter(Boolean).join(' · '),items:inbItems.map(it=>({itemId:it.id,ket_sku:it.ket_sku,
      product_id:(it.matched&&it.product_id)?it.product_id:null,qty:it.qty||1,scanned:0}))};
    drawAssembly();
    return;
  }
  // 3) нигде не нашли — предложим ввести состав вручную (старое поведение)
  $('asmBody').innerHTML=`<div class="panel"><div class="empty"><div class="big">Состав заказа не задан</div>
    Для заказа «${esc(code)}» не указано, какие товары внутри. Пока состав вводится вручную.
    <div style="margin-top:14px"><button class="btn primary" id="asmSetItems">Указать состав заказа</button></div></div></div>`;
  if($('asmSetItems'))$('asmSetItems').onclick=()=>orderItemsModal(code,order);
}

function drawAssembly(){
  if(!_asmOrder||!$('asmBody'))return;
  const prod=id=>(S.products||[]).find(x=>x.id===id)||null;
  const total=_asmOrder.items.reduce((s,it)=>s+it.qty,0);
  const done=_asmOrder.items.reduce((s,it)=>s+Math.min(it.scanned,it.qty),0);
  const allDone=_asmOrder.items.every(it=>it.product_id&&it.scanned>=it.qty);
  const typeLabel=_asmOrder.assemblyType==='mail'?'Почта':(_asmOrder.assemblyType==='courier'?'Курьер':'');
  $('asmBody').innerHTML=`
    <div class="wh3-card asm3">
      <div class="asm3-head">
        <div>
          <div class="wh3-crumb">${esc([_asmOrder.partner||(_asmOrder.kind==='ket'?'Заказ KET':'Складской заказ'),typeLabel].filter(Boolean).join(' · '))}</div>
          <h2>Заказ ${esc(_asmOrder.code)}</h2>
          ${_asmOrder.rcpt?`<div class="asm3-rcpt">${_asmOrder.kind==='wms'?'':'Получатель: '}${esc(_asmOrder.rcpt)}</div>`:''}
        </div>
        <div class="asm3-count"><span>Собрано</span><b>${done} / ${total}</b></div>
      </div>
      <div class="asm3-bar"><i style="width:${total?Math.round(done/total*100):0}%"></i></div>
      <div id="asmFeedback"></div>
      ${asmBindPanelHtml()}
      <div class="asm3-items">
        ${_asmOrder.items.map(it=>{
          if(!it.product_id)return `<div class="asm3-item"><div class="asm3-check">?</div>
            <div class="asm3-item-t"><b>${esc(it.ket_sku||'?')}</b><span>название от KET не привязано — возьмите товар и пикните его штрих-код</span></div>
            <div class="asm3-item-n">0 / ${it.qty}</div></div>`;
          const p=prod(it.product_id);
          const ok=it.scanned>=it.qty;
          const have=asmStockFor(it,p);
          const cell=p?productCell(p):'';
          return `<div class="asm3-item ${ok?'ok':''}">
            <div class="asm3-check">✓</div>
            <div class="asm3-item-t"><b>${esc(p?p.name:'—')}</b><span>${esc([p&&p.barcode,cell?'ячейка '+cell:''].filter(Boolean).join(' · ')||'без штрих-кода')}${have<it.qty?` · <span style="color:#b42318">доступно: ${have}</span>`:''}</span></div>
            <div class="asm3-item-n">${it.scanned} / ${it.qty}</div>
            <button class="wh3-btn outline sm" data-asmplus="${esc(it.product_id)}" ${ok?'disabled':''}>+1 скан</button>
          </div>`;
        }).join('')}
      </div>
      <div class="asm3-foot">
        <button class="wh3-btn primary big" id="asmFinish" ${allDone?'':'disabled'}>${allDone?'Собрано, передать в доставку':'Отсканируйте все товары'}</button>
        <button class="wh3-btn" id="asmCancel" style="min-height:46px">Отменить</button>
      </div>
    </div>`;
  $('asmBody').querySelectorAll('[data-asmbind]').forEach(b=>b.onclick=()=>asmBindApply(b.dataset.asmbind,b));
  $('asmBody').querySelectorAll('[data-asmplus]').forEach(b=>b.onclick=()=>{scanItem('',b.dataset.asmplus);const f=$('asmOrderInput');if(f)f.focus();});
  if($('asmCancel'))$('asmCancel').onclick=()=>{_asmOrder=null;_asmBind=null;renderWhAssembly();};
  if($('asmFinish'))$('asmFinish').onclick=()=>finishAssembly();
  document.querySelectorAll('[data-asmq]').forEach(b=>b.classList.toggle('sel',b.dataset.asmq===_asmOrder.wmsId));
}
// Сколько этого товара можно взять в заказ: у складского заказа с резервом — сам резерв плюс свободное.
function asmStockFor(it,p){
  return (it.reserved||0)+(p?productAvailable(p):0);
}
// находим товар по штрих-коду (сканер) или прямо по id (кнопка «+1 скан» — для товара без штрих-кода)
function scanItem(code,productId){
  if((!code&&!productId)||!_asmOrder)return;
  const p=productId?(S.products||[]).find(x=>x.id===productId):(S.products||[]).find(x=>String(x.barcode||'')===code);
  const fb=$('asmFeedback');
  if(!p){flashFeedback(fb,'❌ Товар не найден','err');return;}
  const it=_asmOrder.items.find(i=>i.product_id===p.id&&i.scanned<i.qty)||_asmOrder.items.find(i=>i.product_id===p.id);
  // В заказе есть непривязанные названия от KET, а пикнули товар, которого в нём нет (или он уже
  // собран) — спрашиваем, не он ли это. Спрашиваем кнопкой на экране, см. asmBindApply.
  if((!it||it.scanned>=it.qty)&&_asmOrder.items.some(i=>!i.product_id)){
    _asmBind={product:p};drawAssembly();flashFeedback($('asmFeedback'),`❓ «${p.name}» — укажите, какое это название от KET`,'warn');return;
  }
  _asmBind=null;
  if(!it){flashFeedback(fb,`❌ «${p.name}» не в этом заказе`,'err');return;}
  if(it.scanned>=it.qty){flashFeedback(fb,`⚠️ «${p.name}» уже собран полностью`,'warn');return;}
  // доступного остатка не должно быть меньше, чем уже отсканировано в этой сборке
  const stockLeft=asmStockFor(it,p)-it.scanned;
  if(stockLeft<=0){flashFeedback(fb,`🚫 «${p.name}» — доступного остатка нет на складе «${wmsWhName(wmsWh)}»`,'err');return;}
  it.scanned++;
  drawAssembly();
  flashFeedback($('asmFeedback'),`✅ ${p.name} (${it.scanned}/${it.qty})`,'ok');
}
function flashFeedback(el,msg,kind){
  if(!el)return;
  el.innerHTML=`<div class="asm-fb asm-fb-${kind}">${esc(msg)}</div>`;
  // звук: короткий бип (ok — высокий, err — низкий)
  try{const ctx=new (window.AudioContext||window.webkitAudioContext)();const o=ctx.createOscillator();const g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.frequency.value=kind==='ok'?880:220;g.gain.value=0.1;o.start();setTimeout(()=>{o.stop();ctx.close();},kind==='ok'?90:200);}catch(e){}
}
// Проверка «склад по этому заказу уже списывали». У заказов KET для этого есть отметка
// stock_written, у собственных её не было вовсе — тот же код можно было отсканировать
// второй раз и списать товар повторно, молча. Журнал движений и есть запись о списании,
// по нему и проверяем — отдельное поле в базе заводить не нужно.
async function assemblyAlreadyWritten(code){
  try{
    const {data,error}=await sb.from('wh_moves').select('created_at')
      .eq('target','Заказ '+code).order('created_at',{ascending:false}).limit(1);
    if(error){console.error('проверка повторного списания',error);return '';}
    if(data&&data.length)return fmtDate(data[0].created_at)||'ранее';
  }catch(e){console.error('проверка повторного списания',e);}
  return '';
}
// К какому городу относится собираемый заказ (для сверки со складом, выбранным в шапке)
function assemblyOrderCity(asm){
  if(asm&&asm.kind==='own'&&asm.order&&asm.order.pickup_city_id){
    const nm=cityName(asm.order.pickup_city_id);
    return normalizeWhCity(nm)||'';
  }
  return '';
}
// Конец сборки — одно серверное действие (js/35): резерв, сборка и передача в доставку
// проходят вместе или не проходят вовсе. Раньше остаток правился здесь, в самом товаре.
async function finishAssembly(){
  if(!_asmOrder)return;
  if(await wmsFinishAssembly(_asmOrder)){_asmOrder=null;renderWhAssembly();}
}

// ручной ввод состава заказа (пока нет интеграции с KET)
function orderItemsModal(code,order,opts){
  const products=[...(S.products||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  let rows=[{product_id:'',qty:1}];
  const existing=(S.wh_order_items||[]).filter(it=>it.order_code===code);
  if(existing.length)rows=existing.map(it=>({product_id:it.product_id,qty:it.qty||1}));
  const rowHtml=(r,i)=>`<div class="oi-row" data-oirow="${i}">
    <select class="oi-product" data-i="${i}"><option value="">— товар —</option>${products.map(p=>`<option value="${p.id}" ${r.product_id===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select>
    <input type="number" min="1" step="1" class="oi-qty" data-i="${i}" value="${r.qty}" style="width:80px">
    <button class="btn sm danger oi-del" data-i="${i}">✕</button>
  </div>`;
  const body=`
    <div class="hint" style="margin-bottom:10px">Заказ «${esc(code)}». Укажите товары, которые должны быть внутри. Потом сборщик отсканирует их.</div>
    <div id="oiRows">${rows.map(rowHtml).join('')}</div>
    <button class="btn ghost sm" id="oiAdd" style="margin-top:8px">＋ Добавить товар</button>`;
  showModal('Состав заказа',body,async()=>{
    const rws=[...document.querySelectorAll('[data-oirow]')].map(el=>{
      const i=el.dataset.oirow;
      const pid=el.querySelector('.oi-product').value;
      const q=parseInt(el.querySelector('.oi-qty').value,10)||1;
      return {product_id:pid,qty:q};
    }).filter(r=>r.product_id);
    if(!rws.length){toast('Добавьте хотя бы один товар');return false;}
    // удаляем старый состав и пишем новый
    for(const it of existing){await dbDelete('wh_order_items',it.id).catch(()=>{});}
    S.wh_order_items=(S.wh_order_items||[]).filter(it=>it.order_code!==code);
    for(const r of rws){
      const saved=await dbInsert('wh_order_items',{order_code:code,product_id:r.product_id,qty:r.qty});
      if(saved){S.wh_order_items.push(saved);}
    }
    if(opts&&opts.stay){
      toast('Состав сохранён');
      if(typeof opts.onSaved==='function')opts.onSaved();
      return true;
    }
    toast('Состав сохранён');startAssembly(code);return true;
  },{wide:true});
  setTimeout(()=>{
    const bind=()=>{
      document.querySelectorAll('.oi-del').forEach(b=>b.onclick=()=>{b.closest('[data-oirow]').remove();});
    };
    bind();
    if($('oiAdd'))$('oiAdd').onclick=()=>{
      const wrap=$('oiRows');const i=Date.now();
      const div=document.createElement('div');div.innerHTML=rowHtml({product_id:'',qty:1},i);
      wrap.appendChild(div.firstElementChild);bind();
    };
  },50);
}

/* ── ЭТАП 4: ПРИЁМКА НЕВЫКУПА ── */
let _intakeOrder=null;
function renderWhIntake(){
  $('whContent').innerHTML=`
    <div class="asm-scan">
      <div class="asm-scan-label">↩️ Приёмка возврата (невыкуп)</div>
      <div class="asm-scan-row">
        <input id="intakeInput" placeholder="Код возвращённого заказа…" autocomplete="off">
        <button class="btn primary" id="intakeOpen">Открыть</button>
      </div>
      <div class="hint">Курьер вернул невыкупленный заказ — пикните его код, товары вернутся на склад города «${esc(whCity)}».</div>
    </div>
    <div id="intakeBody"></div>`;
  const open=()=>{const code=($('intakeInput')||{}).value?.trim();if(!code)return;startIntake(code);};
  if($('intakeOpen'))$('intakeOpen').onclick=open;
  if($('intakeInput')){$('intakeInput').focus();$('intakeInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();open();}};}
}
// Приёмка возврата. Раньше состав искался ТОЛЬКО среди вручную заведённых составов
// (wh_order_items) — значит невыкуп по заказу из KET принять было нечем, хотя собрать его
// склад умел. Теперь оба источника, как и в сборке.
async function startIntake(code){
  const body=$('intakeBody');if(!body)return;
  let items=(S.wh_order_items||[]).filter(it=>it.order_code===code)
    .map(it=>({product_id:it.product_id,qty:it.qty||1}));
  let inboundId=null;
  if(!items.length){
    body.innerHTML='<div class="panel"><div class="empty">Ищем заказ…</div></div>';
    if(!S.inbound_orders){try{await loadInbound({full:true});}catch(e){}}
    const inb=(S.inbound_orders||[]).find(o=>String(o.external_id||'')===code||String(o.id).slice(0,8)===code);
    if(inb){
      const inbItems=inboundItemsFor(inb.id);
      if(!inbItems.length||inbItems.some(it=>!it.matched||!it.product_id)){
        body.innerHTML=`<div class="panel"><div class="empty"><div class="big">Товары ещё не привязаны</div>
          Это заказ из KET, но его позиции не сопоставлены с товарами склада. Пропишите тех.названия в карточках товаров.</div></div>`;
        return;
      }
      items=inbItems.map(it=>({product_id:it.product_id,qty:it.qty||1}));
      inboundId=inb.id;
    }
  }
  if(!items.length){
    body.innerHTML=`<div class="panel"><div class="empty"><div class="big">Состав заказа не найден</div>Для «${esc(code)}» не указано, какие товары внутри — ни у нас, ни в заказах KET.</div></div>`;
    return;
  }
  const pn=id=>{const p=(S.products||[]).find(x=>x.id===id);return p?p.name:'—';};
  body.innerHTML=`
    <div class="panel">
      <div class="panel-head"><h2>Возврат заказа ${esc(code)}</h2><span class="count">${esc(whCity)}</span></div>
      <div class="asm-items">
        ${items.map(it=>`<div class="asm-item"><div class="asm-item-ico">↩️</div>
          <div class="asm-item-body"><div class="asm-item-name">${esc(pn(it.product_id))}</div></div>
          <div class="asm-item-qty">+${it.qty||1}</div></div>`).join('')}
      </div>
      <div class="asm-foot"><button class="btn primary" id="intakeConfirm">✅ Принять возврат на склад «${esc(whCity)}»</button></div>
    </div>`;
  if($('intakeConfirm'))$('intakeConfirm').onclick=async()=>{
    const btn=$('intakeConfirm');btn.disabled=true;btn.textContent='Принимаем…';
    for(const it of items){
      const p=(S.products||[]).find(x=>x.id===it.product_id);if(!p)continue;
      const stock=(p.stock&&typeof p.stock==='object')?Object.assign({},p.stock):{};
      const before=parseInt(stock[whCity]||0,10)||0;const after=before+(it.qty||1);stock[whCity]=after;
      const move={product_id:it.product_id,city:whCity,op:'return',qty:it.qty||1,balance_after:after,
        target:`Возврат заказа ${code}`,comment:'Приёмка невыкупа',user_id:(S.me&&S.me.id)||null,user_name:(S.me&&(S.me.full_name||S.me.email))||'—'};
      const sm=await dbInsert('wh_moves',move);if(sm){if(!S.wh_moves)S.wh_moves=[];S.wh_moves.unshift(sm);}
      const sp=await dbUpdate('products',it.product_id,{stock});if(sp){const i=S.products.findIndex(x=>x.id===it.product_id);if(i>=0)S.products[i].stock=stock;}
    }
    // заказ KET вернулся — снимаем отметку о списании, иначе его нельзя будет собрать заново
    if(inboundId){
      const upd={stock_written:false,stock_written_at:null};
      await dbUpdate('inbound_orders',inboundId,upd);
      const inb=(S.inbound_orders||[]).find(x=>x.id===inboundId);if(inb)Object.assign(inb,upd);
    }
    logAction('create','wh_moves',{entity_label:`Приёмка возврата ${code}`});
    toast(`Возврат ${code} принят ✅`);renderWhIntake();
  };
}

/* ── ДВИЖЕНИЯ ТОВАРОВ (журнал операций, как в системе Money) ── */
// типы операций: приход (+) и расход (−)
const WH_MOVE_TYPES=[
  {k:'in_stock',   label:'Приход на склад',  dir:+1},
  {k:'out_mail',   label:'Расход почты',     dir:-1},
  {k:'out_courier',label:'Отгрузка курьера', dir:-1},
  {k:'to_city',    label:'Отправка в город', dir:-1},
  {k:'return',     label:'Возврат',          dir:+1},
  {k:'defect',     label:'Брак / списание',  dir:-1},
  {k:'correct',    label:'Корректировка',    dir:0},
];
function whMoveType(k){return WH_MOVE_TYPES.find(t=>t.k===k)||{label:k,dir:0};}
let whMoveFilter={product:'',type:'',partner:'',from:'',to:''};
let whMovesPage=1;const WH_MOVES_PER=50;

function renderWhMoves(){
  const all=[...(S.wh_moves||[])]
    .filter(m=>m.city===whCity) // движения выбранного города
    .sort((a,b)=>(b.created_at||'').localeCompare(a.created_at||''));
  // фильтры
  const rows=all.filter(m=>{
    if(whMoveFilter.product&&m.product_id!==whMoveFilter.product)return false;
    if(whMoveFilter.type&&m.op!==whMoveFilter.type)return false;
    if(whMoveFilter.partner){const p=(S.products||[]).find(x=>x.id===m.product_id);if(!p||p.partner_id!==whMoveFilter.partner)return false;}
    if(whMoveFilter.from&&(m.created_at||'').slice(0,10)<whMoveFilter.from)return false;
    if(whMoveFilter.to&&(m.created_at||'').slice(0,10)>whMoveFilter.to)return false;
    return true;
  });
  const productName=id=>{const p=(S.products||[]).find(x=>x.id===id);return p?p.name:'—';};
  const productPartner=id=>{const p=(S.products||[]).find(x=>x.id===id);return p&&p.partner_id?whPartnerName(p.partner_id):'—';};
  // товары/партнёры для фильтров
  const usedProducts=[...new Set(all.map(m=>m.product_id))];
  const usedPartners=[...new Set(all.map(m=>{const p=(S.products||[]).find(x=>x.id===m.product_id);return p&&p.partner_id;}).filter(Boolean))];
  // пагинация
  const pages=Math.max(1,Math.ceil(rows.length/WH_MOVES_PER));
  if(whMovesPage>pages)whMovesPage=1;
  const pageRows=rows.slice((whMovesPage-1)*WH_MOVES_PER,whMovesPage*WH_MOVES_PER);
  const fmtT=s=>{const t=fmtLogTime?fmtLogTime(s):{date:(s||'').slice(0,10),time:(s||'').slice(11,16)};return t;};
  $('whContent').innerHTML=`
    <div class="wh-toolbar">
      ${(isAdmin()||can('cash','create'))?'<button class="btn primary" id="whAddMove">＋ Операция</button>':''}
      <span class="hint" style="align-self:center">Движения товаров в городе «${esc(whCity)}»</span>
    </div>
    <div class="ic-filters">
      <select id="wmfType"><option value="">Все операции</option>${WH_MOVE_TYPES.map(t=>`<option value="${t.k}" ${whMoveFilter.type===t.k?'selected':''}>${esc(t.label)}</option>`).join('')}</select>
      <select id="wmfPartner"><option value="">Все партнёры</option>${usedPartners.map(pid=>`<option value="${pid}" ${whMoveFilter.partner===pid?'selected':''}>${esc(whPartnerName(pid))}</option>`).join('')}</select>
      <select id="wmfProduct"><option value="">Все товары</option>${usedProducts.map(pid=>`<option value="${pid}" ${whMoveFilter.product===pid?'selected':''}>${esc(productName(pid))}</option>`).join('')}</select>
      <input type="date" id="wmfFrom" value="${esc(whMoveFilter.from)}" title="С даты">
      <input type="date" id="wmfTo" value="${esc(whMoveFilter.to)}" title="По дату">
      ${(whMoveFilter.product||whMoveFilter.type||whMoveFilter.partner||whMoveFilter.from||whMoveFilter.to)?'<button class="btn ghost sm" id="wmfClear">Сбросить</button>':''}
    </div>
    <div class="panel">
      <div class="panel-head"><h2>Журнал движений</h2><span class="count">${rows.length}</span></div>
      <div class="table-scroll"><table class="resp-table wh-moves-tbl"><thead><tr>
        <th>Дата и время</th><th>Партнёр</th><th>Товар</th><th>Операция</th><th>Кол-во</th><th>Остаток</th><th>Получатель</th><th>Сотрудник</th>
      </tr></thead><tbody>
      ${pageRows.length?pageRows.map(m=>{
        const t=whMoveType(m.op);const tt=fmtT(m.created_at);
        return `<tr>
          <td data-label="Дата и время"><div class="log-when"><b>${esc(tt.date)}</b>${esc(tt.time)}</div></td>
          <td data-label="Партнёр">${esc(productPartner(m.product_id))}</td>
          <td data-label="Товар"><strong>${esc(productName(m.product_id))}</strong></td>
          <td data-label="Операция"><span class="wh-op ${t.dir>0?'wh-op-in':t.dir<0?'wh-op-out':''}">${esc(t.label)}</span></td>
          <td data-label="Кол-во"><span class="${t.dir>0?'wh-op-in':t.dir<0?'wh-op-out':''}">${t.dir>0?'+':t.dir<0?'−':''}${Math.abs(m.qty||0)}</span></td>
          <td data-label="Остаток"><b>${m.balance_after!=null?m.balance_after:'—'}</b></td>
          <td data-label="Получатель">${esc(m.target||'—')}</td>
          <td data-label="Сотрудник">${esc(m.user_name||'—')}</td>
        </tr>`;
      }).join(''):`<tr><td colspan="8"><div class="empty"><div class="big">Нет движений</div>${rows.length===0&&all.length?'Измените фильтры.':'Создайте первую операцию прихода товара.'}</div></td></tr>`}
      </tbody></table></div>
      ${pages>1?`<div class="hist-pager">
        <span class="hp-info">Показаны ${(whMovesPage-1)*WH_MOVES_PER+1}–${Math.min(whMovesPage*WH_MOVES_PER,rows.length)} из ${rows.length}</span>
        <div class="hp-btns">
          <button class="btn sm ghost" id="wmPrev" ${whMovesPage<=1?'disabled':''}>‹ Назад</button>
          <span class="hp-page">Стр. ${whMovesPage} / ${pages}</span>
          <button class="btn sm ghost" id="wmNext" ${whMovesPage>=pages?'disabled':''}>Вперёд ›</button>
        </div>
      </div>`:''}
    </div>`;
  if($('whAddMove'))$('whAddMove').onclick=()=>whMoveModal();
  if($('wmfType'))$('wmfType').onchange=e=>{whMoveFilter.type=e.target.value;whMovesPage=1;renderWhMoves();};
  if($('wmfPartner'))$('wmfPartner').onchange=e=>{whMoveFilter.partner=e.target.value;whMovesPage=1;renderWhMoves();};
  if($('wmfProduct'))$('wmfProduct').onchange=e=>{whMoveFilter.product=e.target.value;whMovesPage=1;renderWhMoves();};
  if($('wmfFrom'))$('wmfFrom').onchange=e=>{whMoveFilter.from=e.target.value;whMovesPage=1;renderWhMoves();};
  if($('wmfTo'))$('wmfTo').onchange=e=>{whMoveFilter.to=e.target.value;whMovesPage=1;renderWhMoves();};
  if($('wmfClear'))$('wmfClear').onclick=()=>{whMoveFilter={product:'',type:'',partner:'',from:'',to:''};whMovesPage=1;renderWhMoves();};
  if($('wmPrev'))$('wmPrev').onclick=()=>{if(whMovesPage>1){whMovesPage--;renderWhMoves();}};
  if($('wmNext'))$('wmNext').onclick=()=>{if(whMovesPage<pages){whMovesPage++;renderWhMoves();}};
}

// форма создания складской операции
// форма создания складской операции.
// presetProductId/presetCity — если открыта из карточки товара («Скорректировать»): товар и город
// уже выбраны и не меняются.
function whMoveModal(presetProductId,presetCity){
  if(!isAdmin()&&!can('cash','create')){toast('Нет прав на складские операции');return;}
  const products=[...(S.products||[])].sort((a,b)=>(a.name||'').localeCompare(b.name||''));
  if(!products.length){showInfo('Нет товаров','Сначала добавьте товары в разделе «Товары».');return;}
  const city=presetCity||whCity;
  const canSetFact=isAdmin()||can('cash','edit');
  const body=`
    <div class="form-grid">
      <div class="field"><label>Тип операции <span style="color:var(--rust)">*</span></label>
        <select id="wm_op">${WH_MOVE_TYPES.map(t=>`<option value="${t.k}">${esc(t.label)} ${t.dir>0?'(+)':t.dir<0?'(−)':''}</option>`).join('')}</select></div>
      <div class="field"><label>Город</label><input value="${esc(city)}" disabled></div>
      <div class="field full"><label>Товар <span style="color:var(--rust)">*</span></label>
        <select id="wm_product" ${presetProductId?'disabled':''}>${presetProductId?'':'<option value="">— выберите товар —</option>'}${products.map(p=>`<option value="${p.id}" ${presetProductId===p.id?'selected':''}>${esc(p.name)}${p.partner_id?' · '+esc(whPartnerName(p.partner_id)):''} (остаток: ${(p.stock&&p.stock[city])||0})</option>`).join('')}</select>
        ${presetProductId?`<input type="hidden" id="wm_product_fallback" value="${presetProductId}">`:''}</div>
      <div class="field full" id="wm_correctModeWrap" style="display:none"><label>Способ корректировки <span style="color:var(--rust)">*</span></label>
        <select id="wm_correctMode">
          <option value="add">Добавить</option>
          <option value="subtract">Уменьшить</option>
          ${canSetFact?'<option value="set">Установить фактический остаток</option>':''}
        </select></div>
      <div class="field"><label>Количество <span style="color:var(--rust)">*</span></label><input type="number" min="1" step="1" id="wm_qty" placeholder="0"></div>
      <div class="field"><label>Получатель / город назначения</label><input id="wm_target" placeholder="напр. Алматы, ФИО клиента"></div>
      <div class="field full" id="wm_reasonWrap" style="display:none"><label>Причина <span style="color:var(--rust)">*</span></label><input id="wm_reason" placeholder="напр. пересчёт, недостача, ошибка приёмки"></div>
      <div class="field full"><label>Комментарий</label><input id="wm_comment" placeholder="необязательно"></div>
    </div>
    <div class="hint" style="margin-top:8px">Остаток пересчитается автоматически. Операция зафиксирует вас и время.</div>`;
  showModal('Складская операция',body,async()=>{
    const op=val('wm_op');
    const product_id=presetProductId||val('wm_product');
    const qty=parseInt(val('wm_qty'),10)||0;
    const isCorrect=op==='correct';
    const correctMode=isCorrect?(val('wm_correctMode')||'add'):null;
    if(!product_id){toast('Выберите товар');return false;}
    if(qty<=0){toast('Введите количество');return false;}
    if(isCorrect&&!val('wm_reason').trim()){toast('Укажите причину корректировки');return false;}
    if(isCorrect&&!val('wm_comment').trim()){toast('Комментарий обязателен для ручной корректировки');return false;}
    if(isCorrect&&correctMode==='set'&&!canSetFact){toast('Нет прав устанавливать фактический остаток');return false;}
    // свежая загрузка товара мимо кэша — уменьшает (не исключает) окно гонки при параллельной работе
    const freshP=await dbGetOne('products',product_id);
    const p=freshP||(S.products||[]).find(x=>x.id===product_id);
    if(!p){toast('Товар не найден');return false;}
    const t=whMoveType(op);
    const stock=(p.stock&&typeof p.stock==='object')?Object.assign({},p.stock):{};
    const before=parseInt(stock[city]||0,10)||0;
    let after=before;
    if(isCorrect){
      if(correctMode==='set')after=qty;
      else if(correctMode==='subtract'){
        if(before-qty<0){toast(`Недостаточно на складе: есть ${before}, нужно ${qty}`);return false;}
        after=before-qty;
      }else after=before+qty; // add
    }else if(t.dir>0)after=before+qty;
    else if(t.dir<0){
      if(before-qty<0){toast(`Недостаточно на складе: есть ${before}, нужно ${qty}`);return false;}
      after=before-qty;
    }
    if(after<0){toast('Остаток не может быть отрицательным');return false;}
    stock[city]=after;
    // сохраняем движение
    const move={
      product_id,city,op,qty,
      balance_before:before,
      balance_after:after,
      target:val('wm_target').trim()||null,
      reason:isCorrect?val('wm_reason').trim():null,
      comment:val('wm_comment').trim()||null,
      user_id:(S.me&&S.me.id)||null,
      user_name:(S.me&&(S.me.full_name||S.me.email))||'—',
    };
    const savedMove=await dbInsert('wh_moves',move);
    if(!savedMove){toast('Не удалось сохранить операцию');return false;}
    // обновляем остаток товара
    const savedProd=await dbUpdate('products',product_id,{stock});
    if(savedProd){const i=(S.products||[]).findIndex(x=>x.id===product_id);if(i>=0)Object.assign(S.products[i],savedProd);}
    if(!S.wh_moves)S.wh_moves=[];S.wh_moves.unshift(savedMove);
    logAction('create','wh_moves',{entity_id:savedMove.id,entity_label:`${t.label}: ${p.name} ×${qty}`});
    toast('Операция проведена');renderCash();return true;
  },{wide:true});
  const opSel=$('wm_op');
  const syncCorrectFields=()=>{
    const isCorrect=opSel.value==='correct';
    $('wm_correctModeWrap').style.display=isCorrect?'':'none';
    $('wm_reasonWrap').style.display=isCorrect?'':'none';
  };
  if(opSel){opSel.onchange=syncCorrectFields;syncCorrectFields();}
}
// модалка резервирования товара под заказ: создание нового резерва + список активных с возможностью отмены
function whReservationModal(productId,city){
  city=city||whCity;
  const p=(S.products||[]).find(x=>x.id===productId);
  if(!p){toast('Товар не найден');return;}
  const active=(S.wh_reservations||[]).filter(r=>r.product_id===productId&&r.city===city&&r.status==='active');
  const fmtWhen=ts=>{if(!ts)return'—';const d=new Date(ts);const q=n=>String(n).padStart(2,'0');return `${q(d.getDate())}.${q(d.getMonth()+1)}.${d.getFullYear()} ${q(d.getHours())}:${q(d.getMinutes())}`;};
  const canCreate=isAdmin()||can('cash','create');
  const body=`
    <div class="hint">Товар: <b>${esc(p.name)}</b> · Город: <b>${esc(city)}</b> · Факт: <b>${productStock(p)}</b> · Уже в резерве: <b>${productReserved(productId,city)}</b> · Доступно: <b>${productAvailable(p,city)}</b></div>
    ${canCreate?`
    <div class="form-grid" style="margin-top:12px">
      <div class="field"><label>Код заказа <span style="color:var(--rust)">*</span></label><input id="wr_order" placeholder="напр. KZ123456789"></div>
      <div class="field"><label>Количество <span style="color:var(--rust)">*</span></label><input type="number" min="1" step="1" id="wr_qty" placeholder="0"></div>
      <div class="field full"><label>Комментарий</label><input id="wr_comment" placeholder="необязательно"></div>
    </div>
    <button type="button" class="btn primary sm" id="wrCreateBtn" style="margin-top:8px">Создать резерв</button>`:'<div class="hint" style="color:var(--rust);margin-top:8px">Нет прав на создание резерва</div>'}
    <h3 class="calc-h" style="margin-top:18px">Активные резервы в «${esc(city)}»</h3>
    <div class="table-scroll"><table class="resp-table"><thead><tr>
      <th>Заказ</th><th>Кол-во</th><th>Создан</th><th>Автор</th><th></th>
    </tr></thead><tbody id="wrList">
      ${active.length?active.map(r=>`<tr data-wrrow="${r.id}">
        <td>${esc(r.order_code||'—')}</td><td>${r.quantity}</td><td>${fmtWhen(r.created_at)}</td><td>${esc(r.created_by_name||'—')}</td>
        <td>${canCreate?`<button type="button" class="btn sm ghost" data-wrcancel="${r.id}">Отменить</button>`:''}</td>
      </tr>`).join(''):'<tr><td colspan="5"><div class="empty">Нет активных резервов</div></td></tr>'}
    </tbody></table></div>`;
  const ov=showModal('Резерв товара',body,null,{readonly:true,closeLabel:'Закрыть'});
  const refresh=()=>{closeTopModal();whReservationModal(productId,city);};
  const createBtn=ov.querySelector('#wrCreateBtn');
  if(createBtn)createBtn.onclick=async()=>{
    createBtn.disabled=true;
    try{
      const order_code=val('wr_order').trim();
      const qty=parseInt(val('wr_qty'),10)||0;
      if(!order_code){toast('Укажите код заказа');return;}
      if(qty<=0){toast('Введите количество');return;}
      // свежая проверка остатка и суммы резервов прямо перед записью
      const freshP=await dbGetOne('products',productId);
      const factNow=freshP?parseInt((freshP.stock||{})[city]||0,10)||0:productStock(p);
      const freshReserved=(await dbList('wh_reservations',{})).filter(r=>r.product_id===productId&&r.city===city&&r.status==='active').reduce((s,r)=>s+(parseInt(r.quantity,10)||0),0);
      const availNow=factNow-freshReserved;
      if(qty>availNow){toast(`Недостаточно доступного остатка: доступно ${availNow}, нужно ${qty}`);return;}
      const row={product_id:productId,order_code,city,quantity:qty,status:'active',
        created_by:(S.me&&S.me.id)||null,created_by_name:(S.me&&(S.me.full_name||S.me.email))||'—',
        comment:val('wr_comment').trim()||null};
      const saved=await dbInsert('wh_reservations',row);
      if(!saved){toast('Не удалось создать резерв');return;}
      if(!S.wh_reservations)S.wh_reservations=[];S.wh_reservations.unshift(saved);
      logAction('create','wh_reservations',{entity_id:saved.id,entity_label:`Резерв: ${p.name} ×${qty} (заказ ${order_code})`});
      toast('Резерв создан');refresh();
    }finally{createBtn.disabled=false;}
  };
  ov.querySelectorAll('[data-wrcancel]').forEach(b=>b.onclick=async()=>{
    b.disabled=true;
    const rid=b.dataset.wrcancel;
    const upd=await dbUpdate('wh_reservations',rid,{status:'cancelled',updated_at:new Date().toISOString()});
    if(!upd){toast('Не удалось отменить резерв');b.disabled=false;return;}
    const r=(S.wh_reservations||[]).find(x=>x.id===rid);if(r)Object.assign(r,upd);
    logAction('update','wh_reservations',{entity_id:rid,entity_label:`Отмена резерва: ${p.name}`});
    toast('Резерв отменён');refresh();
  });
}