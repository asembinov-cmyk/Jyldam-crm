/* ВКЛАДКА «ВСЕ ЗАКАЗЫ» (05.12.2026): Jyldam, Jyldam Almaty Baraholka и Fullfilment одним списком.
   Список собирает база — orders_all_list (db/141), страницами, свежие сверху; раздел, на который у
   сотрудника нет права «просмотр», в список не попадает. Здесь только просмотр и поиск: правят заказ
   в его карточке (двойной щелчок по строке) или в гриде своего раздела.
   С 08.12.2026 статусы и курьер меняются прямо в ячейках, есть галочки и меню «Действие» — см. блок ниже. */
const OA_SEC={jy:'Jyldam',bar:'Jyldam Almaty Baraholka',cpa:'Fullfilment'};
// «Какие заказы видит» из карточки сотрудника (view_prefs.cpa.dk) действует и здесь, на оба раздела (15.12.2026)
function oaDkLock(){const v=(typeof viewPrefs==='function'&&viewPrefs('cpa').dk)||'';return v==='mail'||v==='courier'?v:'';}
/* ФИЛЬТРЫ — как во вкладке Fullfilment (просьба владельца 07.12.2026): партнёры, статусы отправки и посылки KET,
   город доставки, статус курьера, курьер, админ логистики, внешний ID партнёра, даты добавления / доставки / оплаты,
   «На доставке сегодня». Считает база (orders_all_list): фильтр, которого у раздела нет (админ логистики, внешний ID
   партнёра — только у Fullfilment), убирает из списка заказы других разделов. Как в Fullfilment, статусы KET, курьер,
   внешний ID, даты доставки и оплаты и поиск от 3 знаков снимают дату добавления «по умолчанию» (сегодня). */
function oaFresh(){return {q:'',section:'',delivery:'',from:'',to:'',addDef:true,dfrom:'',dto:'',pfrom:'',pto:'',sfrom:'',sto:'',
  partners:[],ks:[],kz:[],cst:[],cno:[],admins:[],cities:[],pext:'',ost:[],post:[],chk:[],ctl:[],pip:[],kps:[]};}
let oaF=oaFresh(),oaCityLabels={},oaPage=1,oaPer=50,oaSort={key:'',dir:1},oaData=null,oaLoading=null,oaInit=false,oaSeq=0;
function ordersAllCan(){
  if(typeof isStaff==='function'&&!isStaff())return false;
  return ['orders','baraholka','ket_orders'].filter(k=>canMod(k)).length>=2;
}
function oaKey(){return JSON.stringify([oaF,oaPage,oaPer,oaSort]);}
// сортировка по заголовку (15.12.2026): считает база — orders_all_list, параметры sort/dir
// «Товар» (23.12.2026, просьба владельца): по составу заказа А→Я, заказы без состава — в конце (ключ goods, db/230)
const OA_PER=(typeof ORDERS_PAGE_SIZES!=='undefined')?ORDERS_PAGE_SIZES:[50,100,200,500,1000,1500,2000,2500];
const OA_SORT={'Раздел':'sec','ID':'code','Создан':'created','Доставка':'dday','Отправитель':'who','Клиент':'client','Товар':'goods','Телефон':'phone',
  'Город':'city','Индекс':'idx','Тип доставки':'dk','Статус заказа':'st','Статус отправки':'ks','Статус посылки':'kz','Статус почты':'post',
  'Статус курьера':'cst','Статус проверки':'chk','Статус контроля':'ctl','Курьер':'cno','Админ логистики':'adm','Сумма':'amount',
  'Дата оплаты':'pay','Дата хранения':'stor','Трек':'track'};
// столбцы можно переставлять мышкой (15.12.2026): порядок — у каждого сотрудника свой (userPref 'oaColOrder')
const OA_COLS=["Раздел","ID","Создан","Доставка","Отправитель","Клиент","Товар","Телефон","Город","Индекс","Тип доставки","Статус заказа","Статус заборщика",
  "Статус отправки","Статус посылки","Статус почты","Статус курьера","Статус проверки","Статус контроля","Курьер","Админ логистики","Сумма",
  "Дата оплаты","Дата хранения","Статус оплаты Pay","Трек","Комментарий"];
let oaColOrder=null;
function oaCols(){
  if(!oaColOrder){let o=typeof userPref==='function'?userPref('oaColOrder'):undefined;
    if(!Array.isArray(o)){try{o=JSON.parse(localStorage.getItem('up:'+((S.me&&S.me.id)||'')+':oaColOrder')||'null');}catch(e){o=null;}}
    o=Array.isArray(o)?o.filter(k=>OA_COLS.includes(k)):[];
    OA_COLS.forEach((k,i)=>{if(!o.includes(k)){const prev=OA_COLS[i-1],at=prev?o.indexOf(prev):-1;o.splice(at+1,0,k);}});
    oaColOrder=o;}
  return oaColOrder;
}
function oaTh(t){const k=OA_SORT[t],dr=`draggable="true" class="oa-th" data-oacol="${t}" title="Перетащите, чтобы переставить столбец"`;
  if(!k)return `<th ${dr}>${t}</th>`;const on=oaSort.key===k;
  return `<th ${dr}>${t}<span class="inb-sort${on?' on':''}" data-oasort="${k}" title="${on?(oaSort.dir===1?'Отсортировано А→Я. Нажмите — Я→А':'Отсортировано Я→А. Нажмите — вернуть как было'):'Сортировать А→Я'}">${on?(oaSort.dir===1?'▲':'▼'):'⇅'}</span></th>`;}
/* ПОИСК СПИСКОМ: два и больше значений, в каждом есть цифра (ID, номер KET, трек, телефон) — точное совпадение
   по всем датам, до 2000 значений (orders_all_list: qlist, недостающие — qmiss). Телефон с пробелами — одно значение. */
function oaListTerms(){
  const s=String(oaF.q||'').trim();if(s.length<6)return null;
  const w=s.split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean);
  if(w.length<2||!w.every(x=>/\d/.test(x)))return null;
  if(/^[\d\s()+\-]+$/.test(s)&&w.some(x=>x.replace(/\D/g,'').length<6))return null;
  return [...new Set(w)].slice(0,2000);
}
function oaPext(){return String(oaF.pext||'').split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean).slice(0,500);}
// дата добавления «по умолчанию» (сегодня) снимается фильтрами, которые ищут по всем датам — как в Fullfilment
function oaAddOff(){return oaF.addDef&&!!(oaF.ks.length||oaF.kz.length||oaF.cno.length||oaPext().length||oaF.dfrom||oaF.dto||oaF.pfrom||oaF.pto||oaF.sfrom||oaF.sto||String(oaF.q||'').trim().length>=3);}
function oaPipName(id){if(id==='-')return 'не указан';const ip=(S.post_ips||[]).find(x=>x.id===id);return (ip&&ip.name)||'—';}
function oaParams(){
  const ql=oaListTerms(),off=oaAddOff(),p={q:ql?'':oaF.q,section:oaF.section,delivery:oaDkLock()||oaF.delivery,from:off?'':oaF.from,to:off?'':oaF.to,
    dfrom:oaF.dfrom,dto:oaF.dto,pfrom:oaF.pfrom,pto:oaF.pto,sfrom:oaF.sfrom||'',sto:oaF.sto||'',limit:oaPer,offset:(oaPage-1)*oaPer};
  if(ql)p.qlist=ql;
  if(oaSort.key){p.sort=oaSort.key;p.dir=String(oaSort.dir);}
  ['partners','ks','kz','cst','cno','admins'].forEach(k=>{if(oaF[k].length)p[k]=oaF[k];});
  if(oaF.cities.length){p.cities=oaF.cities;p.city_names=oaF.cities.map(k=>oaCityLabels[k]||k);}
  const pe=oaPext();if(pe.length)p.pext=pe;
  if(oaF.post.length)p.post=oaF.post.map(x=>x==='-none'?'-':x);
  if((oaF.pip||[]).length)p.pip=oaF.pip;
  if((oaF.kps||[]).length)p.kps=oaF.kps;   // статус оплаты Kaspi Pay: none, pending, paid, cancelled, rejected   // «ИП для Почты»; «-» — ИП не указан
  if(oaF.ost.length)p.ost=oaOstIds();
  // статус проверки и контроля: «В работе» хранится пустым полем — вместе с ним ищем и пустые
  [['chk','check'],['ctl','control']].forEach(([k,kind])=>{if(!oaF[k].length)return;
    const def=typeof extraStatusDefaultId==='function'?extraStatusDefaultId(kind):null,a=oaF[k].slice();
    if(def&&a.includes(def)&&!a.includes('-none'))a.push('-none');p[k]=a;});
  return p;
}
/* СТАТУС ЗАКАЗА JYLDAM в фильтре: одноимённые статусы курьерского и почтового набора стоят в списке один раз,
   выбранное название отбирает заказы с этим статусом из любого набора (как в гриде «Заказов»). Набор «СРА к/с»
   не берём — у заказов Fullfilment статус заказа на экране не ведётся. */
function oaOstAll(){const bar=canMod('baraholka');return (S.orderStatuses||[]).filter(s=>(typeof statusKind==='function'?statusKind(s):(s.kind||''))!=='cpa'&&(bar||s.section!=='baraholka'));}
function oaOstKey(s){return typeof statusNameKey==='function'?statusNameKey(s):String((s&&s.name)||'').trim().toLowerCase();}
function oaOstList(){const seen=new Set();return oaOstAll().filter(s=>{const k=oaOstKey(s);if(!k||seen.has(k))return false;seen.add(k);return true;});}
function oaOstIds(){
  const all=oaOstAll(),keys=new Set(oaF.ost.map(id=>{const s=all.find(x=>x.id===id);return s?oaOstKey(s):'';}).filter(Boolean));
  const ids=all.filter(s=>keys.has(oaOstKey(s))).map(s=>s.id);
  return ids.length?ids:oaF.ost.slice();
}
function oaOstName(id){const s=(S.orderStatuses||[]).find(x=>x.id===id);return s?s.name:'';}
function oaXName(id){if(id==='-none')return 'без статуса';return typeof extraStatusName==='function'?extraStatusName(id):id;}
function oaOnToday(){const td=localToday();return oaF.delivery==='courier'&&oaF.ks.join()==='0'&&oaF.kz.join()==='2'&&oaF.dfrom===td&&oaF.dto===td;}
function oaDrValue(k){
  const T=(f,t)=>typeof inbDrText==='function'?inbDrText(f,t):(f||t?(f||'…')+' — '+(t||'…'):'');
  if(k==='add'){const off=oaAddOff(),t=off?'':T(oaF.from,oaF.to);
    return {name:'Добавлен',on:!!t,text:t||'любая',title:off?'Дата добавления не действует: выбранные фильтры ищут по всем датам':'Дата добавления заказа'};}
  // «Хранение» (24.12.2026, просьба отдела почты): день, когда заказ перевели в статус посылки «Хранение» (storage_at, db/236)
  if(k==='stor'){const t=T(oaF.sfrom||'',oaF.sto||'');
    return {name:'Хранение',on:!!t,text:t||'любая',title:'Дата хранения: когда заказ перевели в статус посылки «Хранение»'};}
  const f=k==='del'?oaF.dfrom:oaF.pfrom,to=k==='del'?oaF.dto:oaF.pto,t=T(f,to);
  return {name:k==='del'?'Доставка':'Оплата',on:!!t,text:t||'любая',title:k==='del'?'Дата доставки':'Дата оплаты'};
}
function oaPickLabel(title,ids,nameOf){
  if(!ids.length)return title+': все';
  const n=ids.map(nameOf).filter(Boolean);
  return ids.length===1?title+': '+(n[0]||ids[0]):title+': '+ids.length+(n.length?' — '+n.join(', '):'');
}
function oaPartnerName(id){
  const t=id.slice(0,2),x=id.slice(2);
  const r=((t==='w:'?S.warehouse_partners:S.partners)||[]).find(p=>p.id===x);return r?r.name:'';
}
function oaCstLabel(){
  const cur=[...oaF.cst].sort().join(',');
  const pr=(typeof inbCourierStPresets==='function'?inbCourierStPresets():[]).find(x=>x.ids.length&&[...x.ids].sort().join(',')===cur);
  return pr?'Статус курьера: '+pr.label+' ('+pr.ids.length+')':oaPickLabel('Статус курьера',oaF.cst,oaCstName);
}
function oaCstName(id){if(id==='-none')return 'без статуса';return typeof extraStatusName==='function'?extraStatusName(id):id;}
function oaCnoName(no){if(no==='-')return 'не назначен';return typeof inbCourierLabel==='function'?inbCourierLabel(no):'№ '+no;}
function oaKsName(which,c){return which==='ks'?(typeof ketSendLabel==='function'?ketSendLabel(c):c):(typeof ketKzLabel==='function'?ketKzLabel(c):c);}
function oaListNoteHtml(d,total){
  const ql=oaListTerms();if(!ql)return '';
  if(!d||d.error||!d.qn)return `<div class="oa-qnote">Поиск списком: значений ${ql.length}${ql.length>=2000?' (больше 2000 не ищем)':''} · ищем…</div>`;
  const miss=d.qmiss||[];
  return `<div class="oa-qnote">Поиск списком: значений ${d.qn} · найдено заказов ${total} · <b style="color:${miss.length?'var(--rust)':'inherit'}">не найдено ${miss.length}</b>${miss.length?` <button class="btn sm ghost" id="oaQMiss">показать</button>`:''} · точное совпадение по ID, номеру KET, треку, внешнему ID партнёра и телефону, по всем датам</div>`;
}
function oaLoad(){
  const key=oaKey();
  if(oaLoading&&oaLoading.key===key)return oaLoading.p;
  const seq=++oaSeq;
  const p=sb.rpc('orders_all_list',{p:oaParams()})
    .then(({data,error})=>{if(seq!==oaSeq)return;oaData=error?{key,error:dbErrText(error)}:{key,rows:(data&&data.rows)||[],counts:(data&&data.counts)||{},counts_dk:(data&&data.counts_dk)||{},sums:(data&&data.sums)||null,zp:(data&&data.zp)||null,qmiss:(data&&data.qmiss)||null,qn:(data&&data.qn)||0};})
    .catch(e=>{if(seq===oaSeq)oaData={key,error:dbErrText(e)};})
    .finally(()=>{if(oaLoading&&oaLoading.key===key)oaLoading=null;if(S.tab==='orders_all')renderOrdersAll();});
  oaLoading={key,p};return p;
}
function oaStatus(r){
  if(r.st){const s=(S.orderStatuses||[]).find(x=>x.id===r.st);if(s)return s.name;}
  return '';
}
function oaCity(r){
  if(r.ctext)return r.ctext;
  if(r.ccity){const c=(S.courier_cities||[]).find(x=>x.id===r.ccity);if(c)return c.name;}
  if(r.pcity){const c=(S.cities||[]).find(x=>x.id===r.pcity);if(c)return c.name;}
  return '';
}
// почтовый заказ партнёра, которому номера не скрываем (js/37: CPA_PHONE_OPEN_WP); партнёр строки — r.who
function oaPhoneOpen(r){return !!r&&r.sec==='cpa'&&r.dk==='mail'&&typeof inbPhoneOpenName==='function'&&inbPhoneOpenName(r.who);}
function oaPhone(r){
  if(!r.phone)return '—';
  if(r.sec==='cpa'&&typeof inbPhoneOut==='function')return esc(inbPhoneOut(r.phone,oaPhoneOpen(r)));
  return esc(typeof phoneDisplay==='function'?phoneDisplay(r.phone):r.phone);
}
function oaDay(v){if(!v)return '—';const d=String(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?d.slice(8,10)+'.'+d.slice(5,7)+'.'+d.slice(0,4):esc(v);}
// значок-подпись статуса в ячейке
function oaTag(t,cls){return t?`<span class="oa-st${cls?' '+cls:''}">${esc(t)}</span>`:'<span class="oa-na">—</span>';}
function oaPickupSt(r){if(!r.pst)return '';const s=(S.statuses||[]).find(x=>x.id===r.pst);return s?s.name:'';}
// статус проверки / контроля: пустое поле у заказа Fullfilment — это «В работе» (как в его гриде)
function oaXSt(r,kind){
  if(r.sec!=='cpa')return '';
  const id=(kind==='check'?r.chk:r.ctl)||(typeof extraStatusDefaultId==='function'?extraStatusDefaultId(kind):null);
  return id&&typeof extraStatusName==='function'?extraStatusName(id):'';
}
function oaCstGreen(r){if(!r.cst||typeof extraStatusObj!=='function')return false;const s=extraStatusObj(r.cst);return !!(s&&s.tone==='green');}
/* «ТОВАР» — как в Fullfilment (просьба владельца 20.12.2026): состав заказов страницы дочитывается одним запросом
   orders_goods (db/197): Fullfilment — позиции заказа, Jyldam и Барахолка — позиции склада по коду заказа;
   у заказа Jyldam без позиций склада — состав из комментария Nutrilora (nutriloraPartsFromOrder, js/11). */
const oaGoods=new Map();let oaGoodsBusy=false;
function oaGoodsEnsure(rows){
  if(oaGoodsBusy||!rows||!rows.length)return;
  const need=rows.map(r=>r.id).filter(id=>id&&!oaGoods.has(id));
  if(!need.length)return;
  oaGoodsBusy=true;
  const parts=[];for(let i=0;i<need.length;i+=1000)parts.push(need.slice(i,i+1000));
  Promise.all(parts.map(ids=>sb.rpc('orders_goods',{p_ids:ids}).then(({data,error})=>{if(error)throw error;
      ids.forEach(id=>oaGoods.set(id,(data&&data[id])||''));})))
    .catch(e=>{console.warn('orders_goods',e&&e.message);need.forEach(id=>{if(!oaGoods.has(id))oaGoods.set(id,'');});})
    .finally(()=>{oaGoodsBusy=false;if(S.tab==='orders_all')renderOrdersAll();});
}
function oaGoodsText(r){
  let g=oaGoods.get(r.id);
  if(g===undefined)return null;
  if(!g&&r.sec!=='cpa'&&typeof nutriloraPartsFromOrder==='function'){
    try{g=nutriloraPartsFromOrder({comment:r.note||''}).map(it=>it.name+' ×'+(parseInt(it.qty,10)||1)).join(', ');}catch(e){g='';}
  }
  return g||'';
}
function oaGoodsCell(r){
  const g=oaGoodsText(r);
  if(g===null)return '<td data-label="Товар" class="td-addr"><span class="oa-na">…</span></td>';
  return `<td data-label="Товар" class="td-addr" title="${esc(g)}">${g?`<span class="inb-addr">${esc(g)}</span>`:'<span class="oa-na">—</span>'}</td>`;
}
function oaRowHtml(r,i){
  const st=oaStatus(r),cst=r.cst&&typeof extraStatusName==='function'?extraStatusName(r.cst):'';
  const ks=r.ks!=null&&r.ks!==''&&typeof ketSendLabel==='function'?ketSendLabel(r.ks):'';
  const kz=r.kz!=null&&r.kz!==''&&typeof ketKzLabel==='function'?ketKzLabel(r.kz):'';
  const cour=r.courier_no&&typeof inbCourierLabel==='function'?inbCourierLabel(r.courier_no):(r.courier_no?'№ '+r.courier_no:'');
  const ct=(typeof fmtLogTime==='function'?fmtLogTime(r.created_at):null)||{};
  // подписи под статусом курьера — те же, что в гридах разделов: когда поставлен, время к статусу, комментарий, нал/Kaspi
  const cstSub=r.cst&&typeof extraStatusAtHtml==='function'?extraStatusAtHtml('courier',{courier_status_id:r.cst,courier_status_at:r.cst_at,courier_time:r.ctime,courier_note:r.cnote,courier_cash:r.cash,total_price:r.amount,_src:r.sec==='cpa'?'cpa':'orders',_id:r.id,code:r.code}):'';
  const post=String(r.post||'').trim(),postAt=post&&r.post_at&&typeof extraStatusAtText==='function'?extraStatusAtText(r.post_at):'';
  const note=String(r.note||'').trim();
  const disc=r.sec==='cpa'&&r.price!=null&&r.amount!=null&&Math.round(+r.price)!==Math.round(+r.amount);
  const c={};
  c['Раздел']=`<td data-label="Раздел"><span class="oa-sec oa-sec-${r.sec}">${esc(OA_SEC[r.sec]||r.sec)}</span></td>`;
  c['ID']=`<td data-label="ID"><span class="id-copy"><strong>${esc(r.code||'—')}</strong>${r.code&&typeof copyBtn==='function'?copyBtn(r.code):''}</span>${r.ext?`<small class="cell-time">внешний ${esc(r.ext)}</small>`:''}${r.pext?`<small class="cell-time">партнёра ${esc(r.pext)}</small>`:''}</td>`;
  c['Создан']=`<td data-label="Создан">${oaDay(r.created_at)}${ct.time?`<small class="cell-time">${esc(ct.time)}</small>`:''}</td>`;
  c['Доставка']=`<td data-label="Доставка">${oaDay(r.dday)}</td>`;
  c['Отправитель']=`<td data-label="Отправитель">${esc(r.who||'—')}</td>`;
  c['Клиент']=`<td data-label="Клиент">${esc(r.client||'—')}</td>`;
  c['Товар']=oaGoodsCell(r);
  c['Телефон']=`<td data-label="Телефон">${oaPhone(r)}</td>`;
  c['Город']=`<td data-label="Город">${esc(oaCity(r)||'—')}</td>`;
  c['Индекс']=`<td data-label="Индекс">${esc(r.idx||'—')}</td>`;      // почтовый индекс заказа (25.12.2026, db/244)
  c['Тип доставки']=`<td data-label="Тип доставки">${r.dk==='mail'?'Почтовая':r.dk==='courier'?'Курьерская':'—'}</td>`;
  c['Статус заказа']=`<td data-label="Статус заказа">${oaEd(r,'st',oaTag(st))}</td>`;
  c['Статус заборщика']=`<td data-label="Статус заборщика">${oaTag(oaPickupSt(r))}</td>`;
  c['Статус отправки']=`<td data-label="Статус отправки">${oaEd(r,'ks',oaTag(ks,r.ks==='5'?'ok':r.ks==='4'?'bad':''))}</td>`;
  c['Статус посылки']=`<td data-label="Статус посылки">${oaEd(r,'kz',oaTag(kz))}</td>`;
  c['Статус почты']=`<td data-label="Статус почты">${oaTag(post,/возврат/i.test(post)?'bad':'')}${postAt?`<div class="xst-at">${esc(postAt)}</div>`:''}</td>`;
  c['Статус курьера']=`<td data-label="Статус курьера">${oaEd(r,'cst',oaTag(cst,oaCstGreen(r)?'ok':''))}${cstSub}</td>`;
  c['Статус проверки']=`<td data-label="Статус проверки">${oaEd(r,'chk',oaTag(oaXSt(r,'check')))}</td>`;
  c['Статус контроля']=`<td data-label="Статус контроля">${oaEd(r,'ctl',oaTag(oaXSt(r,'control')))}</td>`;
  c['Курьер']=`<td data-label="Курьер">${oaEd(r,'cno',cour?esc(cour):'<span class="oa-na">—</span>')}</td>`;
  c['Админ логистики']=`<td data-label="Админ логистики">${esc(r.adm||'—')}${r.oper?`<small class="cell-time">оператор ${esc(r.oper)}</small>`:''}</td>`;
  c['Сумма']=`<td data-label="Сумма">${oaSumWrap(r,r.paid?'<span class="wh-cat">оплачено отправителем</span>':(r.amount!=null?(disc?'<b class="sum-diff">':'')+Math.round(r.amount).toLocaleString('ru-RU')+' ₸'+(disc?'</b>':''):'—'))}${disc?`<small class="cell-time">без скидки ${Math.round(+r.price).toLocaleString('ru-RU')}</small>`:''}</td>`;
  c['Дата оплаты']=`<td data-label="Дата оплаты">${oaDay(r.pay)}</td>`;
  c['Дата хранения']=`<td data-label="Дата хранения" title="Когда заказ перевели в статус посылки «Хранение»">${r.stor&&typeof extraStatusAtText==='function'?esc(extraStatusAtText(r.stor)):'—'}</td>`;
  c['Статус оплаты Pay']=typeof kpsCell==='function'?kpsCell(r.sec==='cpa'?'cpa':'orders',r):'<td data-label="Статус оплаты Pay">—</td>';
  c['Трек']=`<td data-label="Трек">${r.track?`<span class="id-copy">${esc(r.track)}${typeof copyBtn==='function'?copyBtn(r.track):''}</span>`:'—'}</td>`;
  c['Комментарий']=`<td data-label="Комментарий">${note?`<span class="oa-note" title="${esc(note)}">${esc(note)}</span>`:'—'}</td>`;
  return `<tr class="oa-row oa-${r.sec}${oaSel.has(r.id)?' is-sel':''}${oaCstGreen(r)?' oa-done':''}${String(r.ks==null?'':r.ks)==='5'?' oa-paid':''}${String(r.ks==null?'':r.ks)==='4'?' oa-ref':''}" data-oaid="${esc(r.id)}" data-oasec="${esc(r.sec)}">
    <td class="oa-ck" data-label="Отметить"><input type="checkbox" data-oack="${esc(r.id)}" ${oaSel.has(r.id)?'checked':''} aria-label="Отметить заказ"></td>
    <td data-label="№">${(oaPage-1)*oaPer+i+1}</td>
    ${oaCols().map(k=>c[k]||'<td>—</td>').join('')}
  </tr>`;
}
async function oaOpen(id,sec){
  if(sec==='cpa'){
    const {data,error}=await sb.from('inbound_orders').select('*').eq('id',id).maybeSingle();
    if(error||!data){toast('Не удалось открыть заказ'+(error?': '+dbErrText(error):''));return;}
    if(!(S.inbound_items||[]).some(x=>x.inbound_order_id===id)){
      const it=await sb.from('inbound_order_items').select('*').eq('inbound_order_id',id);
      if(!it.error&&it.data){S.inbound_items=(S.inbound_items||[]).concat(it.data);}
    }
    inbCardModal(data);
  }else orderModal(id);
}
/* СТАТИСТИКА НАД СПИСКОМ (просьба владельца 07.12.2026): общая карточка и по разделу — сколько заказов, курьерских и
   почтовых. Считает база (counts_dk в ответе orders_all_list) по тому же отбору, что и список. */
// число заказов по тем же фильтрам, но без «Статуса курьера» — для строки «на доставке сегодня · выкуп» (07.12.2026)
let _oaBase={key:'',n:null,busy:''};
// почта: в фильтре «Статус отправки» только «Оплачен» (5), статус курьера не выбран — доля оплаченных (08.12.2026)
function oaSendMode(){return !oaF.cst.length&&oaF.ks.length===1&&String(oaF.ks[0])==='5'&&oaF.delivery!=='courier';}
function oaBaseGet(d){
  const p={...oaParams(),limit:1,offset:0};
  if(oaSendMode())delete p.ks;else p.cst=[];
  const key=JSON.stringify(p);
  if(_oaBase.key===key)return _oaBase.n;
  if(_oaBase.busy!==key){_oaBase.busy=key;
    sb.rpc('orders_all_list',{p}).then(({data,error})=>{if(error)throw error;
      const c=(data&&data.counts)||{};_oaBase={key,n:['jy','bar','cpa'].reduce((a,k)=>a+(+c[k]||0),0),c,busy:''};
      if(S.tab==='orders_all')renderOrdersAll();}).catch(e=>{console.error('oaBase',e);_oaBase.busy='';});}
  return null;
}
function oaStatsHtml(d){
  const cdk=(d&&d.counts_dk)||{},cnt=(d&&d.counts)||{};
  const secs=['jy','cpa','bar'].filter(k=>(k==='jy'&&canMod('orders'))||(k==='cpa'&&canMod('ket_orders'))||(k==='bar'&&canMod('baraholka')&&(+cnt.bar||0)>0));
  const num=n=>d?(+n||0).toLocaleString('ru-RU'):'…';
  const of=k=>{const x=cdk[k]||{};return {all:+cnt[k]||0,c:+x.courier||0,m:+x.mail||0,n:+x.none||0};};
  const tot=secs.reduce((a,k)=>{const x=of(k);a.all+=x.all;a.c+=x.c;a.m+=x.m;a.n+=x.n;return a;},{all:0,c:0,m:0,n:0});
  const sendMode=oaSendMode(),baseOn=oaF.cst.length||sendMode,bw=sendMode?'оплачено':'выкуп';
  const secBase=(k,n)=>{if(!baseOn||!d)return '';const b=oaBaseGet(d)!=null&&_oaBase.c?(+_oaBase.c[k]||0):null;
    return `<div class="inbtop-pct" style="font-weight:600;color:#2B46C4">${b==null?'из … · '+bw+' …':'из '+b.toLocaleString('ru-RU')+' · '+bw+' '+(b>0?Math.round(n*100/b):0)+'%'}</div>`;};
  /* КАССА ВЫКУПА ПО РАЗДЕЛУ (просьба владельца 09.12.2026): из sums.bs ответа orders_all_list — те же правила, что у общей кассы */
  const secKassa=k=>{const bs=d&&d.sums&&d.sums.bs?d.sums.bs[k]:null;if(!d)return '';
    const v=bs?+bs.p||0:0,cc=bs?+bs.c||0:0,kk=bs?+bs.k||0:0,mm=bs?+bs.m||0:0,f=x=>Math.round(x).toLocaleString('ru-RU');
    return `<div class="oa-seck"><div class="oa-seck-v">Касса выкупа <b>${f(v)} ₸</b></div><div class="oa-seck-s">нал ${f(cc)} · Kaspi ${f(kk)} · почта ${f(mm)}</div></div>`;};
  const card=(k)=>{const x=of(k),pc=x.all?Math.round(x.c*100/x.all):0;
    if(oaF.section&&oaF.section!==k)return `<div class="inbtop-card ks-${k==='cpa'?'k':k==='bar'?'o':'t'}" data-oasec2="${k}" style="cursor:pointer;opacity:.55" title="Показать ${esc(OA_SEC[k])}">
      <div class="inbtop-h"><i class="inbtop-ic">${esc(OA_SEC[k].charAt(0))}</i><span>${esc(OA_SEC[k])}</span></div>
      <div class="inbtop-val"><b>—</b></div><div class="inbtop-pct">выбран другой раздел — нажмите, чтобы показать</div></div>`;
    return `<div class="inbtop-card ks-${k==='cpa'?'k':k==='bar'?'o':'t'}${oaF.section===k?' on':''}" data-oasec2="${k}" style="cursor:pointer" title="Показать только ${esc(OA_SEC[k])}">
      <div class="inbtop-h"><i class="inbtop-ic">${esc(OA_SEC[k].charAt(0))}</i><span>${esc(OA_SEC[k])}</span></div>
      <div class="inbtop-val"><b>${num(x.all)}</b><em>заказов</em></div>
      <div class="inbtop-bar"><i style="width:${d?pc:0}%;background:#2B46C4"></i></div>
      <div class="inbtop-pct">курьерских ${num(x.c)} · почтовых ${num(x.m)}${x.n?' · без типа '+num(x.n):''}</div>
      ${secBase(k,x.all)}
      ${secKassa(k)}
    </div>`;};
  return `<div class="inbtop oa-stats" style="grid-template-columns:minmax(220px,1.05fr) repeat(${secs.length},minmax(0,1fr))">
    <div class="inbtop-main" data-oasec2="" style="cursor:pointer" title="Все разделы">
      <div class="inbtop-k">Все заказы${oaF.section?' · по фильтру раздела':''}</div>
      <div class="inbtop-sub">курьерских ${num(tot.c)} · почтовых ${num(tot.m)}${tot.n?' · без типа '+num(tot.n):''}</div>
      <div class="inbtop-row"><b>${num(tot.all)}</b></div>
      ${secs.length>1?`<div class="inbtop-sub">${secs.map(k=>esc(OA_SEC[k])+' '+num(of(k).all)).join(' · ')}</div>`:''}
      ${baseOn?`<div class="inbtop-sub inbtop-base">${esc(sendMode?inbBaseSendText(tot.all,d?oaBaseGet(d):null):oaBaseText(tot.all,d?oaBaseGet(d):null,oaOnToday()))}</div>`:''}
    </div>${secs.map(card).join('')}</div>`;
}
/* КАССА НАД СПИСКОМ (просьба владельца 08.12.2026: «сверху такие же графики») — те же карточки, что в шапке
   Fullfilment и над списком «Заказов» Jyldam: касса выкупа, наличные, Kaspi Pay, почта, «без кассы», ЗП курьера.
   Считает база по ВСЕМУ отбору (sums в ответе orders_all_list, db/162) и по тем же правилам: выкуп — оплаченный
   статус курьера либо почтовый заказ со «Статусом отправки» «Оплачен». ЗП — когда выбран курьер: база отдаёт,
   сколько у курьера заказов в каком статусе и городе (zp), ставки умножаются здесь (courier_pay_rates_list отдаёт
   их только тем, кому положено, — остальным карточки ЗП нет). */
function oaZpOn(){return oaF.cno.some(x=>x!=='-')&&typeof _inbRates!=='undefined'&&!_inbRates.denied&&typeof inbRatesLoad==='function';}
function oaZpSum(d){
  if(!d||!Array.isArray(d.zp)||typeof inbRatesReady!=='function'||!inbRatesReady())return null;
  const dir=typeof _inbCourierDir!=='undefined'?_inbCourierDir:[];let z=0;
  d.zp.forEach(g=>{if(!g||!g.s)return;const cu=dir.find(c=>String(c.no)===String(g.no));
    const city=(cu&&cu.city&&typeof inbCourierCityId==='function'?inbCourierCityId(cu.city):'')||g.c||'';
    if(city)z+=(_inbRates.map.get(g.s+'|'+city)||0)*(+g.n||0);});
  return z;
}
function oaKassaHtml(d,total){
  if(d&&d.error)return '';
  const sm=d&&d.sums?d.sums:null,num=n=>Math.round(+n||0).toLocaleString('ru-RU');
  const p=sm?+sm.p||0:0,c=sm?+sm.c||0:0,k=sm?+sm.k||0:0,m=sm?+sm.m||0:0,t=sm?+sm.t||0:0,o=Math.max(0,p-c-k-m);
  const pc=(x,of)=>of>0?Math.round(x/of*100):0;
  const cards=[['ks-t','Касса выкупа','₸',p,pc(p,t),'от суммы','Сумма оплаченных заказов отбора: курьерские — с оплаченным статусом курьера («ОПЛ Общие», «Считать выкупом»), почтовые — со «Статусом отправки» «Оплачен»'],
    ['ks-c','Наличные','₸',c,pc(c,p),'кассы','Статусы курьера с кассой «наличные»'],
    ['ks-k','Kaspi Pay','K',k,pc(k,p),'кассы','Статусы курьера с кассой «Kaspi Pay»']];
  if(m>0)cards.push(['ks-m','Почта','✉',m,pc(m,p),'кассы','Почтовые заказы со «Статусом отправки» «Оплачен» — оплата через почту']);
  if(o>0)cards.push(['ks-o','Без кассы','—',o,pc(o,p),'кассы','Выкуп со статусом без вида кассы: «нал/безнал», где курьер не вписал, сколько наличными']);
  const zp=oaZpOn();let z=null;
  if(zp){
    z=oaZpSum(d);
    if(!inbRatesReady())inbRatesLoad().then(ok=>{if(ok&&S.tab==='orders_all')renderOrdersAll();});
    cards.push(['ks-z','ЗП курьера','₸',z,z==null?0:pc(z,p),'от кассы','Сумма ставок из «Зарплаты курьера» по статусам курьера заказов отбора (город — из карточки курьера, иначе город заказа)']);
  }
  const card=x=>{const ready=!!sm&&(x[0]!=='ks-z'||x[3]!=null);
    return `<div class="inbtop-card ${x[0]}" title="${esc(x[6])}">
      <div class="inbtop-h"><i class="inbtop-ic">${x[2]}</i><span>${x[1]}</span></div>
      <div class="inbtop-val"><b>${ready?num(x[3]):'…'}</b><em>₸</em></div>
      <div class="inbtop-bar"><i style="width:${ready?Math.min(100,x[4]):0}%"></i></div>
      <div class="inbtop-pct">${ready?x[4]+'% '+x[5]:'считаем…'}</div>
    </div>`;};
  const pn=sm?+sm.pn||0:0;
  return `<div class="ord-kassa-h oa-kassa-h">Касса по отбору · оплачено заказов: <b>${sm?num(pn):'…'}</b>${sm&&total?' из '+num(total)+' ('+pc(pn,total)+'%)':''} · на сумму всех заказов отбора <b>${sm?num(t)+' ₸':'…'}</b></div>
    <div class="inbtop ord-kassa ord-nv${zp?' has-zp':''} oa-kassa" style="--n:${cards.length}">${cards.map(card).join('')}</div>`;
}
/* ГАЛОЧКИ, ПРАВКА СТАТУСОВ В ЯЧЕЙКАХ И «ДЕЙСТВИЕ» (просьба владельца 08.12.2026: «чтобы статусы менялись прямо в общей
   таблице, и „Действие" добавь»). Заказ лежит в одной из двух таблиц, и поле у статуса в каждой своё (OA_ED): пишем
   напрямую в свою таблицу ОТ ИМЕНИ СОТРУДНИКА — все правила базы действуют как в гридах разделов (обратная передача
   в KET, «На доставку → УТОЧНИТЬ», запрет менять оплаченный статус курьера, закрепление заказа за оператором
   логистики). После записи страница перечитывается: статус мог потянуть за собой другие поля.
   Права — как в своём разделе: Fullfilment → «редактирование» Fullfilment, Jyldam → «Заказов», Барахолка — только
   статус заказа. Отметки (oaSel) живут между страницами и сбрасываются при смене фильтра. */
let oaSel=new Map();
const OA_ED={ks:{cpa:'send_status',jy:'ket_send_status'},kz:{cpa:'status_kz',jy:'ket_status_kz'},
  cst:{cpa:'courier_status_id',jy:'courier_status_id'},cno:{cpa:'courier_no',jy:'courier_no'},
  chk:{cpa:'check_status_id'},ctl:{cpa:'control_status_id'},st:{jy:'status_id',bar:'status_id'}};
const OA_ED_LABEL={ks:'Статус отправки',kz:'Статус посылки',cst:'Статус курьера',cno:'Курьер',chk:'Статус проверки',ctl:'Статус контроля',st:'Статус заказа'};
function oaCanEditSec(sec){
  if(typeof can!=='function')return false;
  return sec==='cpa'?can('ket_orders','edit'):sec==='bar'?(can('baraholka','edit')||can('orders','edit')):can('orders','edit');
}
function oaFrozen(r){return typeof courierStatusFrozen==='function'&&courierStatusFrozen({courier_status_id:r.cst},r.sec==='cpa');}
function oaCanEdit(r,f){
  if(!OA_ED[f]||!OA_ED[f][r.sec]||!oaCanEditSec(r.sec))return false;
  if(f==='ctl'&&!controlStatusCan())return false;   // контроль — только «Статус Проверки» (правило базы)
  if(f==='cst'&&oaFrozen(r)&&!(typeof courierStatusOplOnly==='function'&&courierStatusOplOnly({courier_status_id:r.cst},r.sec==='cpa')))return false;       // оплаченный статус курьера меняют только те, кому положено (правило базы)
  return true;
}
function oaEd(r,f,inner){return oaCanEdit(r,f)?`<span class="oa-ed" data-oaed="${f}" title="Нажмите, чтобы изменить">${inner}</span>`:inner;}
function oaReload(){_oaBase={key:'',n:null,busy:''};return oaLoad();}
/* СУММА ЗАКАЗА FULLFILMENT В ЯЧЕЙКЕ (15.12.2026, просьба владельца): меняет «Сумму итого» тот же круг, что в карточке —
   администратор, «Статус Проверки», руководитель отдела Fulfillment, а сотрудник с отметкой cpa_sum_mail — только у
   почтовых заказов (правило — inb_sum_guard в базе). Изменение пишется в журнал сумм (триггер inbound_orders_sum_log). */
function oaSumCan(r){
  if(!r||r.sec!=='cpa'||!oaCanEditSec('cpa')||typeof inbSumCanEdit!=='function')return false;
  return inbSumCanEdit({delivery_kind:r.dk==='mail'?'mail':r.dk==='courier'?'courier':null});
}
function oaSumWrap(r,inner){return oaSumCan(r)?`<span class="oa-ed" data-oasum="1" title="Нажмите, чтобы изменить сумму итого">${inner} ✎</span>`:inner;}
function oaSumOpen(span){
  if(span.querySelector('input'))return;
  const tr=span.closest('tr'),r=((oaData&&oaData.rows)||[]).find(x=>x.id===(tr&&tr.dataset.oaid));if(!r)return;
  const inp=document.createElement('input');inp.className='oa-ed-sel';inp.inputMode='decimal';inp.style.width='110px';
  inp.value=r.amount!=null?String(Math.round(+r.amount)):'';
  span.innerHTML='';span.appendChild(inp);inp.focus();inp.select();
  inp.onclick=e=>e.stopPropagation();
  let done=false;
  const save=async()=>{if(done)return;done=true;
    const raw=inp.value.replace(/\s/g,'').replace(',','.');
    if(!/^\d+(\.\d+)?$/.test(raw)){if(raw!=='')toast('Сумма — число');renderOrdersAll();return;}
    const v=Math.round(+raw);
    if(r.amount!=null&&v===Math.round(+r.amount)){renderOrdersAll();return;}
    if(!confirm(`Заказ ${r.code||''}: сумма итого ${r.amount!=null?Math.round(+r.amount).toLocaleString('ru-RU'):'—'} → ${v.toLocaleString('ru-RU')} ₸?\n\nИзменение запишется в журнал сумм и уйдёт в KET.`)){renderOrdersAll();return;}
    inp.disabled=true;
    let cur;try{cur=await sb.from('inbound_orders').select('edited_fields').eq('id',r.id).maybeSingle();}catch(e){cur={error:e};}
    const ef=[...new Set([...((cur&&cur.data&&Array.isArray(cur.data.edited_fields))?cur.data.edited_fields:[]),'total_price'])];
    let res;try{res=await sb.from('inbound_orders').update({total_price:v,edited_fields:ef,edited_at:new Date(nowMs()).toISOString(),edited_by_name:(S.me&&S.me.full_name)||''}).eq('id',r.id).select('id');}catch(e){res={error:e};}
    if(res.error||!(res.data||[]).length){toast('Не сохранено: '+(res.error?dbErrText(res.error):'нет прав или заказ удалён'),8000);renderOrdersAll();return;}
    const o=(S.inbound_orders||[]).find(x=>x.id===r.id);if(o){o.total_price=v;o.edited_fields=ef;}
    toast('Сумма итого: '+v.toLocaleString('ru-RU')+' ₸ — сохранено');oaReload();};
  inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();save();}else if(e.key==='Escape'){done=true;renderOrdersAll();}};
  inp.onblur=()=>setTimeout(()=>{if(!done)save();},150);
}
async function oaEdOpen(span){
  if(span.querySelector('select'))return;
  const tr=span.closest('tr'),r=((oaData&&oaData.rows)||[]).find(x=>x.id===(tr&&tr.dataset.oaid));if(!r)return;
  const f=span.dataset.oaed;let opts='';
  if(f==='ks'||f==='kz'){
    const fld=f==='ks'?'send_status':'status_kz',cur=r[f]==null?'':String(r[f]),d=typeof ketDict==='function'?ketDict(fld,cur):{};
    opts=(cur===''?'<option value="" selected>— нет —</option>':'')+Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}" ${c===cur?'selected':''}>${esc(d[c])}</option>`).join('');
  }else if(f==='cst')opts=extraStatusOptions('courier',r.cst||'','— нет —',typeof courierStatusOplOnly==='function'&&courierStatusOplOnly({courier_status_id:r.cst},r.sec==='cpa'));
  else if(f==='chk'||f==='ctl'){
    const kind=f==='chk'?'check':'control',def=extraStatusDefaultId(kind);
    opts=extraStatusOptions(kind,(f==='chk'?r.chk:r.ctl)||def||'','— нет —');
    if(def)opts=opts.replace(/^<option value="">[^<]*<\/option>/,'');     // пустого пункта нет: пустое поле и есть «В работе»
  }else if(f==='cno'){
    if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
    opts=inbCourierSelectOptions(r.courier_no||'','— не назначен —');
  }else if(f==='st')opts=orderStatusOptions(r.st||'',{bar:r.sec==='bar',kind:r.dk==='mail'?'post':r.dk==='courier'?'courier':undefined});
  if(!document.body.contains(span))return;
  const sel=document.createElement('select');sel.className='oa-ed-sel';sel.innerHTML=opts;
  span.innerHTML='';span.appendChild(sel);sel.focus();
  try{if(sel.showPicker)sel.showPicker();}catch(e){}
  sel.onclick=e=>e.stopPropagation();
  sel.onchange=()=>oaEdSave(r,f,sel.value,sel);
  sel.onblur=()=>{setTimeout(()=>{if(document.body.contains(sel)&&!sel.dataset.busy&&S.tab==='orders_all')renderOrdersAll();},200);};
}
async function oaEdSave(r,f,val,sel){
  const col=OA_ED[f][r.sec],table=r.sec==='cpa'?'inbound_orders':'orders';
  let v=val===''?null:val;
  if(f==='chk'||f==='ctl')v=extraStatusNorm(f==='chk'?'check':'control',v);
  const was=f==='cno'?(r.courier_no||null):f==='chk'?(r.chk||null):f==='ctl'?(r.ctl||null):(r[f]==null||r[f]===''?null:String(r[f]));
  if(String(v==null?'':v)===String(was==null?'':was)||((f==='ks'||f==='kz')&&v==null)){renderOrdersAll();return;}
  sel.dataset.busy='1';sel.disabled=true;
  let res;try{res=await sb.from(table).update({[col]:v}).eq('id',r.id).select('id');}catch(e){res={error:e};}
  if(res.error||!(res.data||[]).length){
    toast('Не сохранено: '+(res.error?dbErrText(res.error):'нет прав или заказ удалён'),8000);
    if(S.tab==='orders_all')renderOrdersAll();return;
  }
  const name=f==='ks'?ketSendLabel(v):f==='kz'?ketKzLabel(v):f==='cno'?(v?oaCnoName(v):'не назначен'):f==='st'?(oaOstName(v)||'нет'):(v?extraStatusName(v):(f==='cst'?'нет':'В работе'));
  // у заказов Fullfilment историю пишет база; у заказов Jyldam — журнал действий
  if(table==='orders')logAction('update','orders',{entity_id:r.id,entity_label:`Заказ ${r.code||''}: ${OA_ED_LABEL[f]} → ${name} (вкладка «Все заказы»)`,meta:{field:col,value:v,was}});
  const mem=(table==='orders'?S.orders:S.inbound_orders)||[],o=mem.find(x=>x.id===r.id);if(o)o[col]=v;
  toast(`${OA_ED_LABEL[f]}: ${name} — сохранено`);
  oaReload();
}
// ----- отметки -----
function oaSelCount(){return oaSel.size;}
async function oaSelectAllFilter(total){
  if(total>20000){toast('По фильтру больше 20 000 заказов — сузьте фильтр',6000);return;}
  toast('Отмечаем все заказы по фильтру…');
  let r;try{r=await sb.rpc('orders_all_list',{p:{...oaParams(),limit:1,offset:0,ids:true}});}catch(e){r={error:e};}
  if(r.error||!r.data||!Array.isArray(r.data.ids)){toast('Не удалось отметить: '+(r.error?dbErrText(r.error):'база не вернула список'),7000);return;}
  r.data.ids.forEach(x=>{if(x&&x.id&&!oaSel.has(x.id))oaSel.set(x.id,x);});
  toast('Отмечено заказов: '+oaSel.size);
  if(S.tab==='orders_all')renderOrdersAll();
}
function oaActHtml(){
  const n=oaSel.size,edit=oaCanEditSec('cpa')||oaCanEditSec('jy');
  return `<span class="act-wrap"><button type="button" class="filters-btn${n?' is-armed':''}" id="oaActBtn" title="Выгрузка и действия с отмеченными заказами">${n?`⚙ Действие (${n.toLocaleString('ru-RU')}) ▾`:'⚙ Действие ▾'}</button>
    <span class="act-menu" id="oaActMenu" style="display:none">
      <button type="button" class="act-item" id="oaActExport">⬇ Выгрузить Excel</button>
      <span class="act-note">Выгрузка — по отмеченным заказам, а без отметок — по всему отбору (до 10 000 заказов).</span>
      <button type="button" class="act-item" id="oaActCopy">📋 Скопировать ID заказов</button>
      ${edit&&typeof trackClearRun==='function'?'<button type="button" class="act-item" id="oaActTrackClear" title="Стирает трек у отмеченных заказов, чтобы присвоить новый">🧹 Обнулить ШПИ</button>':''}
      ${edit?'<button type="button" class="act-item" id="oaActBulk">🧰 Массовые изменения</button>':''}
      ${typeof finPostCan==='function'&&finPostCan()?'<button type="button" class="act-item" id="oaActFin">🏦 Провести в «Движение денежных средств»</button><span class="act-note">Jyldam и Fullfilment одним окном: отмеченные заказы, а без отметок — весь отбор.</span>':''}
      ${edit&&typeof payregPick==='function'?'<button type="button" class="act-item" id="oaActPayreg" title="Реестр платежей Казпочты (код 5652): по треку ставит «Оплачен», дату оплаты и ИИН покупателя, сверяет суммы">📥 Загрузить реестр платежей</button>':''}
      ${typeof postBreakdownOpen==='function'?'<button type="button" class="act-item" id="oaActPostBr" title="Как в KET: сумма оплаченных почтовых заказов по каждому ИП и партнёру — Jyldam и Fullfilment вместе">🧾 Расшифровка почты</button>':''}
      ${typeof waNotifySelection==='function'&&typeof isStaff==='function'&&isStaff()?'<button type="button" class="act-item" id="oaActArrived" title="WhatsApp «Прибыл заказ» получателям отмеченных почтовых заказов с треком — Jyldam, Барахолка и Fullfilment одним нажатием">📦 Заказ прибыл</button><span class="act-note">WhatsApp получателям отмеченных почтовых заказов с треком — все разделы сразу. Кому уже уходило — пропускаются.</span>':''}
      ${typeof robotQueueAll==='function'&&typeof robotCanQueue==='function'&&robotCanQueue()?'<button type="button" class="act-item" id="oaActRobot" title="Поставить отмеченные заказы в очередь робота-обзвона — Jyldam и Fullfilment">🤖 Робот-обзвон</button>':''}
      <button type="button" class="act-item" id="oaActNone">☐ Снять все отметки</button>
    </span></span>`;
}
function oaActClose(){const m=$('oaActMenu'),b=$('oaActBtn');if(m)m.style.display='none';if(b)b.classList.remove('active');}
let _oaActDocBound=false;
function oaActBind(){
  const b=$('oaActBtn'),m=$('oaActMenu');if(!b||!m)return;
  b.onclick=e=>{e.stopPropagation();if(m.style.display==='flex'){oaActClose();return;}actMenuPlace(b,m);b.classList.add('active');};
  if(!_oaActDocBound){_oaActDocBound=true;
    document.addEventListener('click',ev=>{const mm=$('oaActMenu');if(mm&&!mm.contains(ev.target)&&ev.target!==$('oaActBtn'))oaActClose();});
    window.addEventListener('scroll',oaActClose,{passive:true});window.addEventListener('resize',oaActClose);}
  m.querySelectorAll('.act-item').forEach(x=>x.addEventListener('click',()=>oaActClose()));
  $('oaActExport').onclick=()=>oaExport();
  $('oaActCopy').onclick=()=>oaCopyIds();
  if($('oaActTrackClear'))$('oaActTrackClear').onclick=()=>{const all=[...oaSel.values()];
    trackClearRun([{src:'cpa',ids:all.filter(r=>r.sec==='cpa').map(r=>r.id)},{src:'orders',ids:all.filter(r=>r.sec!=='cpa').map(r=>r.id)}],async()=>{oaData=null;renderOrdersAll();});};
  if($('oaActBulk'))$('oaActBulk').onclick=()=>oaBulkModal();
  if($('oaActFin'))$('oaActFin').onclick=()=>oaFinPost();
  if($('oaActPayreg'))$('oaActPayreg').onclick=()=>payregPick('Все заказы');
  if($('oaActPostBr'))$('oaActPostBr').onclick=async()=>{
    let rows=[...oaSel.values()];
    if(!rows.length){toast('Собираем заказы по фильтру…',6000);
      let r;try{r=await sb.rpc('orders_all_list',{p:{...oaParams(),limit:1,offset:0,ids:true}});}catch(e){r={error:e};}
      if(r.error||!r.data||!Array.isArray(r.data.ids)){toast('Не удалось собрать заказы: '+(r.error?dbErrText(r.error):'база не вернула список'),7000);return;}
      rows=r.data.ids;}
    postBreakdownOpen(rows.filter(x=>x&&x.sec==='cpa').map(x=>x.id),rows.filter(x=>x&&x.sec!=='cpa').map(x=>x.id),'Все заказы');
  };
  if($('oaActRobot'))$('oaActRobot').onclick=()=>{const all=[...oaSel.values()];
    robotQueueAll(all.filter(r=>r&&r.sec==='cpa').map(r=>r.id),all.filter(r=>r&&r.sec!=='cpa').map(r=>r.id));};
  if($('oaActArrived'))$('oaActArrived').onclick=()=>oaArrived();
  $('oaActNone').onclick=()=>{oaSel.clear();renderOrdersAll();};
}
/* «ЗАКАЗ ПРИБЫЛ» ИЗ «ВСЕХ ЗАКАЗОВ» (24.12.2026, просьба отдела почты: «буду все отправлять одновременно»).
   Та же рассылка, что кнопка «Прибыл заказ» в разделах (js/21, waNotifySelection): шаблон кнопки, проверка «кому уже
   уходило», подтверждение с числом сообщений и очередь сервера — оттуда. Здесь только сбор: отмеченные заказы читаются
   из своих таблиц и делятся на Fullfilment, Jyldam и Барахолку — шаблон у раздела свой (Настройки → Рассылка WhatsApp),
   поэтому подтверждений до трёх, по одному на раздел; следующее появляется, когда закрыто окно предыдущего.
   Уходит только почтовым заказам с треком: курьерские и без трека пропускаются, сколько — видно в подсказке. */
let _oaArrBusy=false;
async function oaArrived(){
  if(_oaArrBusy)return;
  if(typeof waNotifySelection!=='function'){toast('Рассылка ещё не загрузилась — обновите страницу');return;}
  const sel=[...oaSel.values()].filter(x=>x&&x.id);
  if(!sel.length){waBlockModal('Заказы не отмечены','Отметьте заказы галочками в первой колонке — рассылка идёт только по отмеченным.');return;}
  _oaArrBusy=true;
  try{
    const mail=sel.filter(x=>x.dk==='mail');
    if(!mail.length){waBlockModal('Не на что отправлять',`Среди отмеченных заказов (${sel.length}) нет почтовых: «Заказ прибыл» уходит только почтовым заказам с треком.`);return;}
    if(mail.length>400)toast(`Читаем отмеченные заказы: ${mail.length.toLocaleString('ru-RU')}…`,20000);
    const read=async(table,cols,ids,memList)=>{
      const mem=new Map((memList||[]).map(o=>[o.id,o])),out=ids.map(id=>mem.get(id)).filter(Boolean),miss=ids.filter(id=>!mem.has(id));
      for(let i=0;i<miss.length;i+=200){
        const {data,error}=await sb.from(table).select(cols).in('id',miss.slice(i,i+200));
        if(error)throw error;
        (data||[]).forEach(o=>out.push(o));
      }
      return out;
    };
    let cpa,ord;
    try{
      cpa=await read('inbound_orders',typeof INB_SEL_COLS!=='undefined'?INB_SEL_COLS:'*',mail.filter(x=>x.sec==='cpa').map(x=>x.id),S.inbound_orders);
      ord=await read('orders','*',mail.filter(x=>x.sec!=='cpa').map(x=>x.id),S.orders);
    }catch(e){waBlockModal('Заказы не прочитаны','Не удалось прочитать отмеченные заказы: '+esc(dbErrText(e)));return;}
    const hasTrack=t=>!!String(t||'').trim();
    const isBar=o=>typeof isBaraholkaOrder==='function'?isBaraholkaOrder(o):o.calc_group==='baraholka';
    const cpaOk=cpa.filter(o=>hasTrack(o.kz_code)),ordOk=ord.filter(o=>hasTrack(o.track));
    const bar=ordOk.filter(isBar),jy=ordOk.filter(o=>!isBar(o));
    const total=cpaOk.length+bar.length+jy.length,noTrack=cpa.length+ord.length-total,cour=sel.length-mail.length;
    const skipNote=[cour?`курьерских — ${cour}`:'',noTrack?`без трека — ${noTrack}`:''].filter(Boolean).join(', ');
    if(!total){waBlockModal('Не на что отправлять',`У отмеченных почтовых заказов (${mail.length}) нет трек-номера — «Заказ прибыл» без трека не уходит.`);return;}
    const cfg=typeof waCfgLoad==='function'?await waCfgLoad():null,mainKey=cfg&&cfg.arrived_main&&cfg.arrived_main.template?'arrived_main':'';
    const parts=[
      cpaOk.length?['Fullfilment',cpaOk.length,()=>waNotifySelection('arrived',{rows:inbWaRows(cpaOk),section:'cpa'})]:null,
      jy.length?['Jyldam',jy.length,()=>waNotifySelection('arrived',null,{rows:jy,tag:'Jyldam',...(mainKey?{cfgKey:mainKey}:{})})]:null,
      bar.length?['Барахолка',bar.length,()=>waNotifySelection('arrived',null,{rows:bar,tag:'Барахолка'})]:null,
    ].filter(Boolean);
    toast(`«Заказ прибыл»: ${parts.map(p=>p[0]+' — '+p[1]).join(', ')}`+(skipNote?`. Не уйдут: ${skipNote}`:''),9000);
    // окно итога предыдущего раздела должно быть закрыто — иначе следующее подтверждение легло бы поверх него
    const closed=()=>new Promise(res=>{const t=setInterval(()=>{if(!document.querySelector('.overlay')){clearInterval(t);res();}},250);});
    for(const p of parts){await closed();await p[2]();}
  }finally{_oaArrBusy=false;}
}
/* «ПРОВЕСТИ В ДДС» ИЗ «ВСЕХ ЗАКАЗОВ» (10.12.2026, просьба владельца): почта Jyldam и Fullfilment одним окном.
   Отмеченные заказы, а без отметок — весь отбор (номера отдаёт база, ids:true). Заказы делятся по таблицам:
   Fullfilment — 'cpa', Jyldam и Барахолка — 'orders'; дальше то же окно, что в разделах (js/51). */
let _oaFinBusy=false;
async function oaFinPost(){
  if(_oaFinBusy||typeof finPostOpenParts!=='function')return;
  _oaFinBusy=true;
  try{
    let rows=[...oaSel.values()];
    if(!rows.length){
      toast('Собираем заказы по фильтру…',6000);
      let r;try{r=await sb.rpc('orders_all_list',{p:{...oaParams(),limit:1,offset:0,ids:true}});}catch(e){r={error:e};}
      if(r.error||!r.data||!Array.isArray(r.data.ids)){toast('Не удалось собрать заказы: '+(r.error?dbErrText(r.error):'база не вернула список'),7000);return;}
      rows=r.data.ids;
    }
    const cpa=rows.filter(x=>x&&x.sec==='cpa').map(x=>x.id),ord=rows.filter(x=>x&&x.sec!=='cpa').map(x=>x.id);
    await finPostOpenParts([{src:'orders',ids:ord},{src:'cpa',ids:cpa}],'Все заказы');
  }finally{_oaFinBusy=false;}
}
async function oaCopyIds(){
  if(!oaSel.size){toast('Отметьте заказы галочками');return;}
  const ids=[...oaSel.values()].map(x=>String(x.code==null?'':x.code).trim()).filter(Boolean);
  if(!ids.length){toast('У отмеченных заказов нет ID');return;}
  const t=ids.join('\n');
  const ok=typeof inbClipWrite==='function'?await inbClipWrite(t):await copyText(t).then(()=>true).catch(()=>false);
  if(ok){toast('Скопировано ID: '+ids.length);return;}
  showInfo('ID заказов',`<textarea readonly style="width:100%;min-height:220px;font:inherit">${esc(t)}</textarea>`);
}
/* «МАССОВЫЕ ИЗМЕНЕНИЯ» — одно окно на отмеченные заказы обоих разделов: статус отправки, статус посылки, статус
   курьера, курьер, дата доставки. Заказы Fullfilment и Jyldam пишутся каждый в свою таблицу теми же запросами, что
   окна разделов; заказы Барахолки пропускаются (курьера и статусов KET у них нет). */
async function oaBulkModal(){
  const rows=[...oaSel.values()];
  if(!rows.length){toast('Сначала отметьте заказы галочками');return;}
  if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
  const cnt=k=>rows.filter(x=>x.sec===k).length;
  const keep='— не менять —';
  const kopts=f=>{const d=typeof ketDict==='function'?ketDict(f):{};
    return `<option value="">${keep}</option>`+Object.keys(d).sort((a,b)=>(+a)-(+b)).map(c=>`<option value="${esc(c)}">${esc(d[c])}</option>`).join('');};
  const td=localToday(),tm=localDaysAgo(-1);
  showModal('Массовые изменения',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 12px">Отмечено заказов: <b>${rows.length}</b> — Fullfilment ${cnt('cpa')}, Jyldam ${cnt('jy')}${cnt('bar')?`, Барахолка ${cnt('bar')} (не меняются)`:''}. Меняется только то, что вы выберете.</p>
    <div class="grid2">
      <div class="field"><label>Статус отправки</label><select id="oabSend">${kopts('send_status')}</select></div>
      <div class="field"><label>Статус посылки</label><select id="oabKz">${kopts('status_kz')}</select></div>
      <div class="field"><label>Статус курьера</label><select id="oabCst">${extraStatusOptions('courier','',keep)}</select></div>
      <div class="field"><label>Назначить курьера</label>${selSearchHtml('oabCno')}<select id="oabCno">${inbCourierSelectOptions('',keep)}</select></div>
      <div class="field"><label>Назначить дату доставки</label><input type="date" id="oabDate" value="">
        <div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="btn sm ghost" data-oabdate="${esc(td)}">Сегодня</button><button type="button" class="btn sm ghost" data-oabdate="${esc(tm)}">Завтра</button><button type="button" class="btn sm ghost" data-oabdate="">Не менять</button></div></div>
    </div>
    <label style="display:flex;gap:8px;align-items:center;font-size:13px;margin:4px 0 10px"><input type="checkbox" id="oabCourOnly"> только курьерским заказам</label>
    <div class="hint">Изменения уходят и в KET — в течение минуты (у заказов Jyldam, которые ещё не отправлены в KET, — вместе с заказом). Статус посылки «На доставку» и перенос даты ставят статус курьера «УТОЧНИТЬ», если он не выбран здесь. Оплаченные заказы («ОПЛ…») при смене статуса курьера и даты пропускаются.</div>`,
    ()=>oaBulkApply(rows),{mid:true});
  document.querySelectorAll('[data-oabdate]').forEach(b=>b.onclick=()=>{const i=$('oabDate');if(i)i.value=b.dataset.oabdate;});
}
async function oaBulkApply(rows){
  const g=id=>{const e=$(id);return e?String(e.value||'').trim():'';};
  const send=g('oabSend'),kz=g('oabKz'),cst=g('oabCst'),cno=g('oabCno'),d=g('oabDate'),parts=[];
  if(d&&!/^\d{4}-\d{2}-\d{2}$/.test(d)){toast('Дата доставки указана неверно');return false;}
  if(send)parts.push('статус отправки «'+ketSendLabel(send)+'»');
  if(kz)parts.push('статус посылки «'+ketKzLabel(kz)+'»');
  if(cst)parts.push('статус курьера «'+extraStatusName(cst)+'»');
  if(cno)parts.push('курьер «'+oaCnoName(cno)+'»');
  if(d)parts.push('дата доставки '+fmtDate(d));
  if(!parts.length){toast('Выберите, что изменить');return false;}
  const courOnly=$('oabCourOnly')&&$('oabCourOnly').checked;
  const pool=rows.filter(x=>x.sec!=='bar'&&(!courOnly||x.dk==='courier'));
  const guard=!!(cst||d);                                   // оплаченный статус курьера: статус и дату не трогаем
  const live=x=>!(guard&&oaFrozen(x));
  const cpa=pool.filter(x=>x.sec==='cpa'&&oaCanEditSec('cpa')),jy=pool.filter(x=>x.sec==='jy'&&oaCanEditSec('jy'));
  const frozen=guard?cpa.concat(jy).filter(x=>!live(x)).length:0;
  let doneC=0,doneJ=0,dated=0,fail='';
  // --- Fullfilment ---
  const cIds=cpa.filter(live).map(x=>x.id);
  const pc={};if(send)pc.send_status=send;if(kz)pc.status_kz=kz;if(cst)pc.courier_status_id=cst;if(cno)pc.courier_no=cno;
  const myOp=(typeof inbIsLogist==='function'&&inbIsLogist()&&!(S.me&&S.me.logist_free))?String((S.me&&(S.me.full_name||S.me.email))||'').trim():'';
  if(cIds.length&&Object.keys(pc).length){
    for(let i=0;i<cIds.length&&!fail;i+=200){
      let q=sb.from('inbound_orders').update(pc).in('id',cIds.slice(i,i+200));
      // оператор логистики: статус посылки чужих (закреплённых за другим оператором) заказов не трогаем
      if(pc.status_kz&&myOp)q=q.or('logistics_operator.is.null,logistics_operator.eq."",logistics_operator.eq."'+myOp.replace(/"/g,'')+'"');
      let r;try{r=await q.select('id');}catch(e){r={error:e};}
      if(r.error){fail=dbErrText(r.error);break;}
      doneC+=(r.data||[]).length;
    }
  }
  if(d&&cIds.length&&!fail){
    for(let i=0;i<cIds.length;i+=500){
      let r;try{r=await sb.rpc('inb_bulk_delivery_date',{p_ids:cIds.slice(i,i+500),p_date:d});}catch(e){r={error:e};}
      if(r.error){fail=dbErrText(r.error);break;}
      dated+=(+r.data||0);
    }
  }
  // --- Jyldam ---
  const jIds=jy.filter(live).map(x=>x.id);
  const pj={};if(send)pj.ket_send_status=send;if(kz)pj.ket_status_kz=kz;if(cst)pj.courier_status_id=cst;if(cno)pj.courier_no=cno;if(d)pj.deliver_date=d;
  if(jIds.length&&!fail){
    for(let i=0;i<jIds.length;i+=200){
      let r;try{r=await sb.from('orders').update(pj).in('id',jIds.slice(i,i+200)).select('id');}catch(e){r={error:e};}
      if(r.error){fail=dbErrText(r.error);break;}
      doneJ+=(r.data||[]).length;
    }
  }
  const totC=Math.max(doneC,dated);
  if(totC)logAction('update','inbound_orders',{entity_label:`Все заказы: массовые изменения — ${parts.join(', ')} — заказов Fullfilment ${totC}`,meta:{count:totC,patch:pc,date_delivery:d||null}});
  if(doneJ)logAction('update','orders',{entity_label:`Все заказы: массовые изменения — ${parts.join(', ')} — заказов Jyldam ${doneJ}`,meta:{count:doneJ,patch:pj}});
  if(typeof _inboundPageCache!=='undefined'&&_inboundPageCache&&_inboundPageCache.clear)_inboundPageCache.clear();
  if(totC||doneJ)oaSel.clear();
  oaReload();if(S.tab==='orders_all')renderOrdersAll();
  const skipped=rows.length-cIds.length-jIds.length;
  const tail=`Fullfilment: ${totC} из ${cIds.length} · Jyldam: ${doneJ} из ${jIds.length}`+(skipped?` · пропущено ${skipped}`+(frozen?` (оплаченных: ${frozen})`:''):'');
  if(fail){showInfo('Изменено не всем',`<div class="hint">${esc(tail)}.<br>Дальше база ответила отказом: ${esc(fail)}</div>`);return true;}
  toast(totC||doneJ?`Изменено — ${parts.join(', ')}. ${tail}`:'Ни один заказ не изменён. '+tail,9000);
  return true;
}
/* ВЫГРУЗКА В EXCEL — те же колонки, что на экране. Отмеченные заказы, а без отметок — весь отбор (до 10 000):
   строки читаются страницами по 500 той же функцией базы. Телефон клиента Fullfilment — по правилу раздела. */
const OA_XLS_MAX=10000;
async function oaExport(){
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё грузится — нажмите ещё раз через пару секунд');return;}
  let rows;const sel=[...oaSel.values()];
  if(sel.length&&sel.every(x=>x.created_at))rows=sel;
  else{
    rows=[];toast('Готовим выгрузку…');
    for(let off=0;off<OA_XLS_MAX;off+=500){
      let r;try{r=await sb.rpc('orders_all_list',{p:{...oaParams(),limit:500,offset:off}});}catch(e){r={error:e};}
      if(r.error){toast('Не удалось выгрузить: '+dbErrText(r.error),7000);return;}
      const part=(r.data&&r.data.rows)||[];rows.push(...part);
      if(part.length<500)break;
    }
    if(sel.length)rows=rows.filter(x=>oaSel.has(x.id));
  }
  if(!rows.length){toast('Нет заказов для выгрузки');return;}
  // состав заказов — тем же запросом, что колонка «Товар» (orders_goods)
  {const need=rows.map(r=>r.id).filter(id=>id&&!oaGoods.has(id));
    for(let i=0;i<need.length;i+=1000){const ids=need.slice(i,i+1000);
      try{const {data,error}=await sb.rpc('orders_goods',{p_ids:ids});if(!error)ids.forEach(id=>oaGoods.set(id,(data&&data[id])||''));}catch(e){}}}
  const dt=v=>{if(!v)return '';const x=String(v).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(x)?x.slice(8,10)+'.'+x.slice(5,7)+'.'+x.slice(0,4):String(v);};
  const tm=v=>{const t=typeof fmtDateTime==='function'&&v?fmtDateTime(v):'';return t||dt(v);};
  const ph=r=>!r.phone?'':(r.sec==='cpa'&&typeof inbPhoneOut==='function'?inbPhoneOut(r.phone,oaPhoneOpen(r)):String(r.phone));
  const head=['Раздел','ID','Трек','Внешний ID','Внешний ID партнёра','Создан','Дата доставки','Отправитель','Клиент','Товар','Телефон','Город','Индекс','Тип доставки','ИП','Статус заказа','Статус заборщика','Статус отправки','Статус посылки','Статус почты','Статус курьера','Статус курьера поставлен','Время к статусу','Статус проверки','Статус контроля','Курьер','Админ логистики','Оператор логистики','Сумма','Оплачено отправителем','Дата оплаты','Дата хранения','Комментарий','Комментарий курьера'];
  const aoa=[head].concat(rows.map(r=>[OA_SEC[r.sec]||r.sec,r.code||'',r.track||'',r.ext||'',r.pext||'',tm(r.created_at),dt(r.dday),r.who||'',r.client||'',oaGoodsText(r)||'',ph(r),oaCity(r),r.idx||'',
    r.dk==='mail'?'Почтовая':r.dk==='courier'?'Курьерская':'',r.pip?oaPipName(r.pip):'',oaStatus(r),oaPickupSt(r),
    r.ks!=null&&r.ks!==''?ketSendLabel(r.ks):'',r.kz!=null&&r.kz!==''?ketKzLabel(r.kz):'',r.post||'',
    r.cst?extraStatusName(r.cst):'',r.cst&&r.cst_at?tm(r.cst_at):'',r.ctime||'',oaXSt(r,'check'),oaXSt(r,'control'),
    r.courier_no?oaCnoName(r.courier_no):'',r.adm||'',r.oper||'',r.paid?0:(r.amount!=null?Math.round(+r.amount):''),r.paid?'да':'',dt(r.pay),r.stor?tm(r.stor):'',r.note||'',r.cnote||'']));
  const ws=XLSX.utils.aoa_to_sheet(aoa);
  if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(aoa,8,50);
  const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Все заказы');
  XLSX.writeFile(wb,'Все_заказы_'+localToday()+'.xlsx');
  logAction('export','orders',{entity_label:`Все заказы: выгрузка Excel — заказов ${rows.length}`,meta:{count:rows.length,selected:sel.length}});
  toast('Выгружено заказов: '+rows.length+(rows.length>=OA_XLS_MAX&&!sel.length?' — это предел, сузьте фильтр':''),6000);
}
function renderOrdersAll(){
  if(!ordersAllCan()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  if(!oaInit){oaInit=true;oaF.from=localToday();oaF.to=localToday();}
  if(oaDkLock())oaF.delivery=oaDkLock();
  if(!oaData||oaData.key!==oaKey())oaLoad();
  const d=oaData&&oaData.key===oaKey()?oaData:null;
  // отмеченные строки страницы держим свежими (после правки статус в них мог смениться)
  if(d&&d.rows)d.rows.forEach(r=>{if(oaSel.has(r.id))oaSel.set(r.id,r);});
  if(d&&d.rows)oaGoodsEnsure(d.rows);
  const cnt=(d&&d.counts)||{};
  const total=['jy','bar','cpa'].reduce((a,k)=>a+(+cnt[k]||0),0);
  const shown=oaF.section?(+cnt[oaF.section]||0):total;
  const pages=Math.max(1,Math.ceil(shown/oaPer));
  const td=localToday();
  const prevQ=document.activeElement&&document.activeElement.id==='oaQ'?{s:document.activeElement.selectionStart}:null;
  const prevSL=$('oaTable')?$('oaTable').scrollLeft:0;   // перерисовка не возвращает таблицу к первому столбцу
  $('main').innerHTML=`<div class="page-head oa-head">${ordersViewSwitch(false)}</div>
  ${oaStatsHtml(d)}
  ${oaKassaHtml(d,shown)}
  ${oaListNoteHtml(d,total)}
  <div class="panel oa-panel">
    <div class="inb2"><div class="inbf oa-inbf">
      <div class="inbf-top">
        <input class="search" id="oaQ" placeholder="Поиск: ID, внешний ID, трек, клиент, телефон… от 3 знаков — по всем датам" value="${esc(oaF.q)}">
        ${oaActHtml()}
      </div>
      <div class="inbf-grid">
        <button type="button" id="oaPartner" class="inbf-pick${oaF.partners.length?' on':''}" title="Партнёр: можно отметить нескольких — партнёры Jyldam и Fullfilment">${esc(oaF.partners.length?oaPickLabel('Партнёр',oaF.partners,oaPartnerName):'Все партнёры')}</button>
        ${oaDkLock()?'':`<select id="oaDk"><option value="">Все типы доставки</option><option value="courier" ${oaF.delivery==='courier'?'selected':''}>Курьерская</option><option value="mail" ${oaF.delivery==='mail'?'selected':''}>Почтовая</option></select>`}
        <button type="button" id="oaKs" class="inbf-pick${oaF.ks.length?' on':''}" title="Статус отправки — как в панели KET. Можно несколько; заказы покажутся за все даты">${esc(oaPickLabel('Статус отправки',oaF.ks,c=>oaKsName('ks',c)))}</button>
        <button type="button" id="oaKz" class="inbf-pick${oaF.kz.length?' on':''}" title="Статус посылки — как в панели KET. Можно несколько; заказы покажутся за все даты">${esc(oaPickLabel('Статус посылки',oaF.kz,c=>oaKsName('kz',c)))}</button>
        <button type="button" id="oaCity" class="inbf-pick${oaF.cities.length?' on':''}" title="Город доставки (тип доставки KET); у заказов Jyldam — их курьерский город">${esc(oaPickLabel('Город доставки',oaF.cities,k=>oaCityLabels[k]||k))}</button>
        <button type="button" id="oaCst" class="inbf-pick${oaF.cst.length?' on':''}" title="Статус курьера: можно несколько">${esc(oaCstLabel())}</button>
        <button type="button" id="oaCno" class="inbf-pick${oaF.cno.length?' on':''}" title="Курьеры: можно несколько — их заказы за любые даты">${esc(oaPickLabel('Курьер',oaF.cno,oaCnoName))}</button>
        <button type="button" id="oaOst" class="inbf-pick${oaF.ost.length?' on':''}" title="Статус заказа Jyldam${canMod('baraholka')?' и Jyldam Almaty Baraholka':''}; у заказов Fullfilment его нет">${esc(oaPickLabel('Статус заказа',oaF.ost,oaOstName))}</button>
        <button type="button" id="oaPost" class="inbf-pick${oaF.post.length?' on':''}" title="Статус почты из KET: принято ли отправление на почте, вернулось ли">${esc(oaPickLabel('Статус почты',oaF.post,n=>n==='-none'?'нет статуса':n))}</button>
        <button type="button" id="oaPip" class="inbf-pick${(oaF.pip||[]).length?' on':''}" title="ИП для Почты (отправитель из KET или выбранный у нас): можно несколько, есть «ИП не указан»">${esc(oaPickLabel('ИП для Почты',oaF.pip||[],oaPipName))}</button>
        <button type="button" id="oaKps" class="inbf-pick${(oaF.kps||[]).length?' on':''}" title="Статус последнего счёта Kaspi Pay по заказу: можно несколько">${esc(oaPickLabel('Статус оплаты Pay',oaF.kps||[],k=>((typeof KPS_FILTER!=='undefined'?KPS_FILTER:[]).find(x=>x[0]===k)||[k,k])[1]))}</button>
        <button type="button" id="oaChk" class="inbf-pick${oaF.chk.length?' on':''}" title="Статус проверки — есть только у заказов Fullfilment">${esc(oaPickLabel('Статус проверки',oaF.chk,oaXName))}</button>
        <button type="button" id="oaCtl" class="inbf-pick${oaF.ctl.length?' on':''}" title="Статус контроля — есть только у заказов Fullfilment">${esc(oaPickLabel('Статус контроля',oaF.ctl,oaXName))}</button>
        <button type="button" id="oaAdmin" class="inbf-pick${oaF.admins.length?' on':''}" title="Админ логистики — есть только у заказов Fullfilment">${esc(oaPickLabel('Админ логистики',oaF.admins,n=>n==='-'?'не назначен':n))}</button>
        <input id="oaPext" class="inb-fpe${oaPext().length?' on':''}" placeholder="Внешний ID партнёра" title="Внешний ID заказа у партнёра (только Fullfilment): можно несколько через пробел или запятую. Ищет по всем датам, применяется по Enter" value="${esc(oaF.pext||'')}">
      </div>
      <div class="inb-dr-row">${['add','del','pay','stor'].map(k=>{const v=oaDrValue(k);
        return `<button type="button" class="inb-dr${v.on?' on':''}" data-oadr="${k}" title="${esc(v.title)}"><span class="inb-dr-ic" aria-hidden="true"></span><span class="inb-dr-k">${esc(v.name)}</span><span class="inb-dr-v">${esc(v.text)}</span>${v.on?'<span class="inb-dr-x" data-oadrx="'+k+'" title="Снять">×</span>':''}</button>`;}).join('')}
        ${oaDkLock()==='mail'?'':`<label class="inb-ontoday${oaOnToday()?' on':''}" title="Курьерские · статус отправки «Отправлен» · статус посылки «На доставку» · дата доставки сегодня"><input type="checkbox" id="oaOnToday" ${oaOnToday()?'checked':''}> На доставке сегодня</label>`}
        <button type="button" class="btn ghost sm oa-clear" id="oaReset" title="Снять все фильтры">× Сбросить</button>
        <button type="button" class="btn sm ghost" id="oaRefresh">⟳ Обновить</button>
      </div>
      ${oaAddOff()?'<div class="hint" style="color:var(--muted);font-size:13px">Показаны заказы за все даты добавления — так работают выбранные фильтры. Нужен период — задайте «Добавлен».</div>':''}
      ${(oaF.admins.length||oaPext().length||oaF.chk.length||oaF.ctl.length)?'<div class="hint" style="color:var(--muted);font-size:13px">Админ логистики, внешний ID партнёра, статусы проверки и контроля есть только у заказов Fullfilment — заказы других разделов при этом фильтре не показываются.</div>':''}
      ${oaF.ost.length?'<div class="hint" style="color:var(--muted);font-size:13px">Статус заказа ведётся только у заказов Jyldam — заказы Fullfilment при этом фильтре не показываются.</div>':''}
    </div>
    <div class="orders-pager op-top inb-pager-top oa-pgbar">
      <button class="op-btn" id="oaRefreshP" title="Подтянуть свежие данные">🔄</button>
      <div class="op-info">${d?(shown?`Показаны <b>${((oaPage-1)*oaPer+1).toLocaleString('ru-RU')}–${Math.min(oaPage*oaPer,shown).toLocaleString('ru-RU')}</b> из <b>${shown.toLocaleString('ru-RU')}</b>`:'Заказов нет'):'Загружаем…'}</div>
      <span class="oa-selinfo">${oaSel.size?`Отмечено: <b>${oaSel.size.toLocaleString('ru-RU')}</b> <button type="button" class="oa-link" id="oaSelNone">снять</button>`:''}${d&&d.rows&&shown>d.rows.length&&oaSel.size<shown?` <button type="button" class="oa-link" id="oaSelAllF">отметить все ${shown.toLocaleString('ru-RU')} по фильтру</button>`:''}</span>
      <div class="op-perpage"><span>На странице:</span><div class="op-pp-wrap">
        <button class="op-btn op-pp-btn" id="oaPerBtn" type="button">${oaPer} ▾</button>
        <div class="op-pp-menu" id="oaPerMenu" style="display:none">${OA_PER.map(n=>`<button type="button" class="op-pp-item ${n===oaPer?'active':''}" data-oapp="${n}">${n}</button>`).join('')}</div>
      </div></div>
      <div class="op-nav">
        <button class="op-btn" data-oapage="first" ${oaPage<=1?'disabled':''} title="В начало">«</button>
        <button class="op-btn" data-oapage="prev" ${oaPage<=1?'disabled':''}>‹ Назад</button>
        <span class="op-page">Стр. ${oaPage} / ${pages}</span>
        <button class="op-btn" data-oapage="next" ${oaPage>=pages?'disabled':''}>Вперёд ›</button>
        <button class="op-btn" data-oapage="last" ${oaPage>=pages?'disabled':''} title="В конец">»</button>
      </div>
    </div>
    <div class="inb2-tablewrap" id="oaTableWrap"><div class="table-scroll" id="oaTable"><table class="resp-table oa-table"><thead><tr><th class="oa-ck"><input type="checkbox" id="oaCkAll" title="Отметить все заказы на странице" ${d&&d.rows&&d.rows.length&&d.rows.every(r=>oaSel.has(r.id))?'checked':''}></th><th>№</th>${oaCols().map(oaTh).join('')}</tr></thead>
    <tbody>${!d?'<tr><td colspan="26" class="hint" style="padding:16px">Загружаем заказы…</td></tr>':d.error?`<tr><td colspan="26" style="padding:16px;color:var(--rust)">Не удалось загрузить: ${esc(d.error)} <button class="btn sm ghost" id="oaRetry">Повторить</button></td></tr>`:(d.rows.length?d.rows.map(oaRowHtml).join(''):'<tr><td colspan="26" class="hint" style="padding:16px">По фильтру заказов нет</td></tr>')}</tbody></table></div></div></div>
  </div>`;
  if(prevSL&&$('oaTable'))$('oaTable').scrollLeft=prevSL;
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
  const go=()=>{oaPage=1;oaSel.clear();renderOrdersAll();};      // отбор сменился — отметки сбрасываются
  const q=$('oaQ');
  if(prevQ){q.focus();try{q.setSelectionRange(prevQ.s,prevQ.s);}catch(e){}}
  let qt=null;q.oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>{oaF.q=q.value.trim();go();},400);};
  q.onkeydown=ev=>{if(ev.key==='Enter'){clearTimeout(qt);oaF.q=q.value.trim();go();}};
  // столбец из Excel: однострочное поле склеило бы значения — переносы строк меняем на запятые
  q.onpaste=e=>{const txt=(e.clipboardData||window.clipboardData).getData('text')||'';if(!/[\r\n]/.test(txt))return;
    e.preventDefault();const ins=txt.split(/[\r\n\t]+/).map(x=>x.trim()).filter(Boolean).join(', ');
    const a=q.selectionStart!=null?q.selectionStart:q.value.length,b=q.selectionEnd!=null?q.selectionEnd:a;
    q.value=q.value.slice(0,a)+ins+q.value.slice(b);clearTimeout(qt);oaF.q=q.value.trim();go();};
  if($('oaQMiss'))$('oaQMiss').onclick=()=>{const m=(oaData&&oaData.qmiss)||[];
    showInfo('Не найдено: '+m.length,`<div class="hint" style="margin-bottom:6px">Этих значений нет ни среди заказов Jyldam, ни среди Fullfilment (по всем датам). <button type="button" class="btn sm ghost" id="oaQMissCopy">Скопировать</button></div><textarea readonly style="width:100%;height:280px;font:13px/1.4 ui-monospace,Menlo,monospace">${esc(m.join('\n'))}</textarea>`);
    setTimeout(()=>{const c=$('oaQMissCopy');if(c)c.onclick=()=>{copyText(m.join('\n'));toast('Скопировано: '+m.length);};},0);};
  if($('oaDk'))$('oaDk').onchange=e=>{oaF.delivery=e.target.value;go();};
  document.querySelectorAll('[data-oasec2]').forEach(b=>b.onclick=()=>{oaF.section=b.dataset.oasec2;go();});
  // окна фильтров — то же, что во вкладке Fullfilment (inbPickPop, inbDateRangePop из js/37)
  const pick=(btn,o,key)=>inbPickPop(btn,{...o,picked:oaF[key],apply:ids=>{oaF[key]=ids;go();}});
  $('oaPartner').onclick=async e=>{e.stopPropagation();const btn=e.currentTarget;
    if(!(S.warehouse_partners||[]).length&&canMod('ket_orders')){const r=await sb.from('warehouse_partners').select('id,name').order('name');if(!r.error)S.warehouse_partners=r.data||[];}
    const list=[];
    (S.partners||[]).forEach(p=>{const g=p.is_baraholka?'bar':'jy';if(g==='bar'?canMod('baraholka'):canMod('orders'))list.push({id:'p:'+p.id,name:p.name||'—',group:g});});
    if(canMod('ket_orders'))(S.warehouse_partners||[]).forEach(p=>list.push({id:'w:'+p.id,name:p.name||'—',group:'cpa'}));
    list.sort((a,b)=>String(a.name).localeCompare(String(b.name),'ru'));
    const cnt=g=>list.filter(x=>x.group===g).length;
    const groups=[{key:'',label:'Все',count:list.length},...['jy','bar','cpa'].filter(g=>cnt(g)).map(g=>({key:g,label:OA_SEC[g],count:cnt(g)}))];
    list.forEach(x=>{x.html=esc(x.name)+' <span class="inb-pp-city">· '+esc(OA_SEC[x.group]||'')+'</span>';});
    pick(btn,{list,groups,width:440,placeholder:'Поиск по партнёрам…',hint:'Отметьте одного или нескольких партнёров'},'partners');};
  const ksPop=(btn,key)=>{const field=key==='ks'?'send_status':'status_kz',d=typeof ketDict==='function'?ketDict(field):{};
    oaF[key].forEach(c=>{if(!d[c])d[c]=oaKsName(key,c);});
    pick(btn,{list:Object.keys(d).map(c=>({id:c,name:d[c]})),placeholder:'Поиск…',hint:'Названия — как в панели KET; заказы покажутся за все даты'},key);};
  $('oaKs').onclick=e=>{e.stopPropagation();ksPop(e.currentTarget,'ks');};
  $('oaKz').onclick=e=>{e.stopPropagation();ksPop(e.currentTarget,'kz');};
  $('oaCity').onclick=async e=>{e.stopPropagation();const btn=e.currentTarget;
    let rows=[];try{const r=await sb.rpc('inb_ket_delivery_list',{p_gte:new Date(localDaysAgo(90)+'T00:00:00').toISOString(),p_lt:null});if(!r.error)rows=r.data||[];}catch(_){}
    const list=rows.map(r=>({key:String(r.key).toUpperCase(),label:String(r.label||r.key)})).filter(c=>!(typeof inbKetIsKg==='function'&&inbKetIsKg(c.key)));
    list.forEach(c=>{oaCityLabels[c.key]=c.label;});
    oaF.cities.forEach(k=>{if(!list.some(c=>c.key===k))list.push({key:k,label:oaCityLabels[k]||k});});
    pick(btn,{list:list.map(c=>({id:c.key,name:c.label===c.key?c.key:c.key+' — '+c.label})),placeholder:'Поиск по городам…',
      hint:'Город доставки KET; у заказов Jyldam — их курьерский город, «Почта» — почтовые',empty:'Городов доставки за 90 дней нет'},'cities');};
  $('oaCst').onclick=e=>{e.stopPropagation();
    const list=(typeof extraStatusList==='function'?extraStatusList('courier'):[]).map(x=>({id:x.id,name:x.name||'—'}));
    list.push({id:'-none',name:'без статуса курьера',html:'<i>— без статуса курьера —</i>'});
    const presets=typeof inbCourierStPresets==='function'?inbCourierStPresets():[];
    pick(e.currentTarget,{list,placeholder:'Поиск по статусам курьера…',presets,
      hint:'Отметьте один или несколько статусов'},'cst');};
  $('oaCno').onclick=async e=>{e.stopPropagation();const btn=e.currentTarget;
    if(typeof inbCourierDirLoad==='function')await inbCourierDirLoad();
    const dir=typeof _inbCourierDir!=='undefined'?_inbCourierDir:[];
    const list=[...dir].sort((a,b)=>(Number(a.no)||0)-(Number(b.no)||0)).map(c=>({id:String(c.no),name:(c.name||('№ '+c.no))+' · № '+c.no+(c.city?' · '+c.city:''),group:c.city||'-',
      html:`${esc(c.name||('№ '+c.no))} · № ${esc(c.no)} <span class="inb-pp-city">· ${esc(c.city||'город не указан')}</span>`}));
    const cc={};list.forEach(x=>{cc[x.group]=(cc[x.group]||0)+1;});
    const top=['Астана','Алматы'],ord=k=>top.indexOf(k)<0?9:top.indexOf(k);
    const groups=[{key:'',label:'Все города',count:list.length},...Object.keys(cc).filter(k=>k!=='-').sort((a,b)=>ord(a)-ord(b)||a.localeCompare(b,'ru')).map(k=>({key:k,label:k,count:cc[k]})),...(cc['-']?[{key:'-',label:'Город не указан',count:cc['-']}]:[])];
    oaF.cno.forEach(k=>{if(k!=='-'&&!list.some(x=>x.id===k))list.push({id:k,name:'№ '+k});});
    list.push({id:'-',name:'курьер не назначен',html:'<i>— курьер не назначен —</i>'});
    pick(btn,{list,groups,width:440,placeholder:'Поиск по курьерам…',hint:'Покажутся их заказы за любые даты'},'cno');};
  $('oaAdmin').onclick=async e=>{e.stopPropagation();const btn=e.currentTarget;
    if(typeof inbLogiLoad==='function')await inbLogiLoad();
    const names=new Set(typeof inbLogiNames==='function'?inbLogiNames('admin'):[]);oaF.admins.forEach(n=>{if(n!=='-')names.add(n);});
    const list=[...names].sort((a,b)=>a.localeCompare(b,'ru')).map(n=>({id:n,name:n}));
    list.push({id:'-',name:'админ не назначен',html:'<i>— админ не назначен —</i>'});
    pick(btn,{list,placeholder:'Поиск по админам…',hint:'Есть только у заказов Fullfilment'},'admins');};
  $('oaOst').onclick=e=>{e.stopPropagation();
    const list=oaOstList().map(x=>({id:x.id,name:x.name||'—'}));
    pick(e.currentTarget,{list,placeholder:'Поиск по статусам заказа…',hint:'Статус заказа Jyldam: одноимённые статусы курьерских и почтовых заказов — одной строкой'},'ost');};
  $('oaPost').onclick=e=>{e.stopPropagation();
    const base=typeof INB_POST_STATUSES!=='undefined'?INB_POST_STATUSES:[],list=base.map(n=>({id:n,name:n}));
    oaF.post.forEach(n=>{if(n!=='-none'&&!base.includes(n))list.push({id:n,name:n});});
    list.push({id:'-none',name:'нет статуса почты',html:'<i>— нет статуса почты —</i>'});
    pick(e.currentTarget,{list,placeholder:'Поиск: статус почты…',hint:'Статус почты приходит из KET. Отметьте один или несколько'},'post');};
  $('oaPip').onclick=e=>{e.stopPropagation();
    const list=[{id:'-',name:'ИП не указан',html:'<i>— ИП не указан —</i>'},
      ...[...(S.post_ips||[])].sort((a,b)=>String(a.name||'').localeCompare(String(b.name||''),'ru')).map(x=>({id:x.id,name:x.name||'—'}))];
    pick(e.currentTarget,{list,width:360,placeholder:'Поиск: ИП…',hint:'ИП приходит из отправителя KET (или выбран у нас). «ИП не указан» — заказы без ИП'},'pip');};
  $('oaKps').onclick=e=>{e.stopPropagation();
    pick(e.currentTarget,{list:(typeof KPS_FILTER!=='undefined'?KPS_FILTER:[]).map(([id,name])=>({id,name})),placeholder:'Поиск…',hint:'Статус последнего счёта Kaspi Pay по заказу (из карточки или кабинета курьера). Можно отметить несколько'},'kps');};
  const xPop=(btn,key,kind,word)=>{
    const list=(typeof extraStatusList==='function'?extraStatusList(kind):[]).map(x=>({id:x.id,name:x.name||'—'}));
    if(!(typeof extraStatusDefaultId==='function'&&extraStatusDefaultId(kind)))list.push({id:'-none',name:'без статуса',html:'<i>— без статуса —</i>'});
    pick(btn,{list,placeholder:'Поиск: статус '+word+'…',hint:'Есть только у заказов Fullfilment. «В работе» — это и заказы с пустым статусом'},key);};
  $('oaChk').onclick=e=>{e.stopPropagation();xPop(e.currentTarget,'chk','check','проверки');};
  $('oaCtl').onclick=e=>{e.stopPropagation();xPop(e.currentTarget,'ctl','control','контроля');};
  const pe=$('oaPext');
  pe.onkeydown=ev=>{if(ev.key==='Enter'){oaF.pext=pe.value.trim();go();}};
  pe.onchange=()=>{if(pe.value.trim()!==oaF.pext){oaF.pext=pe.value.trim();go();}};
  document.querySelectorAll('[data-oadr]').forEach(b=>b.onclick=e=>{
    if(e.target.closest('[data-oadrx]'))return;e.stopPropagation();const k=b.dataset.oadr;
    const F=k==='add'?['from','to']:k==='del'?['dfrom','dto']:k==='stor'?['sfrom','sto']:['pfrom','pto'];
    inbDateRangePop(b,{kind:k,from:oaF[F[0]],to:oaF[F[1]],anyOn:k==='add'&&!oaF.from&&!oaF.to,
      onApply:(f,t,pk)=>{if(pk==='def'){f=localDaysAgo(1);t=localToday();}oaF[F[0]]=f||'';oaF[F[1]]=t||'';if(k==='add')oaF.addDef=false;go();}});});
  document.querySelectorAll('[data-oadrx]').forEach(x=>x.onclick=e=>{e.stopPropagation();const k=x.dataset.oadrx;
    if(k==='add'){oaF.from='';oaF.to='';oaF.addDef=false;}else if(k==='del'){oaF.dfrom='';oaF.dto='';}else if(k==='stor'){oaF.sfrom='';oaF.sto='';}else{oaF.pfrom='';oaF.pto='';}go();});
  if($('oaOnToday'))$('oaOnToday').onchange=e=>{const on=e.target.checked;
    if(on){oaF.delivery='courier';oaF.ks=['0'];oaF.kz=['2'];oaF.dfrom=td;oaF.dto=td;}
    else{oaF.delivery='';oaF.ks=[];oaF.kz=[];oaF.dfrom='';oaF.dto='';}go();};
  $('oaReset').onclick=()=>{oaF=oaFresh();oaF.from=td;oaF.to=td;if(oaDkLock())oaF.delivery=oaDkLock();go();};
  $('oaRefresh').onclick=()=>{oaData=null;oaLoad();};
  if($('oaRetry'))$('oaRetry').onclick=()=>{oaData=null;oaLoad();};
  document.querySelectorAll('[data-oapage]').forEach(btn=>btn.onclick=()=>{const k=btn.dataset.oapage;
    oaPage=k==='first'?1:k==='last'?pages:k==='prev'?Math.max(1,oaPage-1):Math.min(pages,oaPage+1);renderOrdersAll();
    const w=$('oaTableWrap');if(w&&w.getBoundingClientRect().top<0)w.scrollIntoView({block:'start'});});
  if($('oaPerBtn')){const m=$('oaPerMenu');$('oaPerBtn').onclick=e=>{e.stopPropagation();m.style.display=m.style.display==='none'?'block':'none';};
    m.querySelectorAll('[data-oapp]').forEach(x=>x.onclick=()=>{oaPer=+x.dataset.oapp||50;go();});
    document.addEventListener('click',()=>{if(m)m.style.display='none';},{once:true});}
  if($('oaRefreshP'))$('oaRefreshP').onclick=()=>oaReload();
  if(typeof inbHScrollSetup==='function')inbHScrollSetup();
  document.querySelectorAll('[data-oasort]').forEach(x=>x.onclick=e=>{e.stopPropagation();const k=x.dataset.oasort;
    if(oaSort.key!==k)oaSort={key:k,dir:1};else if(oaSort.dir===1)oaSort.dir=-1;else oaSort={key:'',dir:1};oaPage=1;oaData=null;renderOrdersAll();});
  // перетаскивание заголовков — меняет порядок столбцов, запоминается у сотрудника
  let dragK=null;
  document.querySelectorAll('#oaTable th.oa-th').forEach(th=>{
    th.ondragstart=e=>{dragK=th.dataset.oacol;e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',dragK);}catch(x){}th.classList.add('oa-th-drag');};
    th.ondragend=()=>{th.classList.remove('oa-th-drag');document.querySelectorAll('#oaTable th.oa-th-over').forEach(x=>x.classList.remove('oa-th-over'));};
    th.ondragover=e=>{e.preventDefault();if(th.dataset.oacol!==dragK)th.classList.add('oa-th-over');};
    th.ondragleave=()=>th.classList.remove('oa-th-over');
    th.ondrop=e=>{e.preventDefault();th.classList.remove('oa-th-over');const to=th.dataset.oacol;if(!dragK||dragK===to)return;
      const o=oaCols(),a=o.indexOf(dragK),b=o.indexOf(to);if(a<0||b<0)return;o.splice(a,1);o.splice(b,0,dragK);
      if(typeof userPrefSet==='function')userPrefSet('oaColOrder',o);renderOrdersAll();};
  });
  // галочки, правка в ячейках, «Действие»
  oaActBind();
  if(typeof kpsLoad==='function'){kpsLoad('orders',$('main'));kpsLoad('cpa',$('main'));}   // «Статус оплаты Pay» — js/32
  const rowById=id=>((d&&d.rows)||[]).find(r=>r.id===id);
  document.querySelectorAll('[data-oack]').forEach(cb=>cb.onchange=()=>{const r=rowById(cb.dataset.oack);
    if(cb.checked&&r)oaSel.set(r.id,r);else oaSel.delete(cb.dataset.oack);renderOrdersAll();});
  if($('oaCkAll'))$('oaCkAll').onchange=e=>{((d&&d.rows)||[]).forEach(r=>{if(e.target.checked)oaSel.set(r.id,r);else oaSel.delete(r.id);});renderOrdersAll();};
  if($('oaSelNone'))$('oaSelNone').onclick=()=>{oaSel.clear();renderOrdersAll();};
  if($('oaSelAllF'))$('oaSelAllF').onclick=()=>oaSelectAllFilter(shown);
  document.querySelectorAll('.oa-ed').forEach(sp=>sp.onclick=ev=>{ev.stopPropagation();if(sp.dataset.oasum)oaSumOpen(sp);else oaEdOpen(sp);});
  // двойной щелчок по строке — карточка заказа (на телефоне двойное касание)
  const skip='button,a,select,input,.oa-ed,.oa-ck';
  let last={id:null,t:0};
  document.querySelectorAll('.oa-row').forEach(tr=>{
    tr.ondblclick=ev=>{if(ev.target.closest(skip))return;oaOpen(tr.dataset.oaid,tr.dataset.oasec);};
    tr.addEventListener('click',ev=>{if(ev.target.closest(skip))return;const now=Date.now();
      if(last.id===tr.dataset.oaid&&now-last.t<450&&!window.matchMedia('(hover:hover)').matches)oaOpen(tr.dataset.oaid,tr.dataset.oasec);
      last={id:tr.dataset.oaid,t:now};});
  });
}
