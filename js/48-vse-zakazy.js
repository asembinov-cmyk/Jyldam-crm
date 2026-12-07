/* ВКЛАДКА «ВСЕ ЗАКАЗЫ» (05.12.2026): Jyldam, Jyldam Almaty Baraholka и Fullfilment одним списком.
   Список собирает база — orders_all_list (db/141), страницами, свежие сверху; раздел, на который у
   сотрудника нет права «просмотр», в список не попадает. Здесь только просмотр и поиск: правят заказ
   в его карточке (двойной щелчок по строке) или в гриде своего раздела. */
const OA_SEC={jy:'Jyldam',bar:'Jyldam Almaty Baraholka',cpa:'Fullfilment'};
/* ФИЛЬТРЫ — как во вкладке Fullfilment (просьба владельца 07.12.2026): партнёры, статусы отправки и посылки KET,
   город доставки, статус курьера, курьер, админ логистики, внешний ID партнёра, даты добавления / доставки / оплаты,
   «На доставке сегодня». Считает база (orders_all_list): фильтр, которого у раздела нет (админ логистики, внешний ID
   партнёра — только у Fullfilment), убирает из списка заказы других разделов. Как в Fullfilment, статусы KET, курьер,
   внешний ID, даты доставки и оплаты и поиск от 3 знаков снимают дату добавления «по умолчанию» (сегодня). */
function oaFresh(){return {q:'',section:'',delivery:'',from:'',to:'',addDef:true,dfrom:'',dto:'',pfrom:'',pto:'',
  partners:[],ks:[],kz:[],cst:[],cno:[],admins:[],cities:[],pext:'',ost:[],post:[],chk:[],ctl:[]};}
let oaF=oaFresh(),oaCityLabels={},oaPage=1,oaPer=50,oaData=null,oaLoading=null,oaInit=false,oaSeq=0;
function ordersAllCan(){
  if(typeof isStaff==='function'&&!isStaff())return false;
  return ['orders','baraholka','ket_orders'].filter(k=>canMod(k)).length>=2;
}
function oaKey(){return JSON.stringify([oaF,oaPage,oaPer]);}
function oaPext(){return String(oaF.pext||'').split(/[\s,;]+/).map(x=>x.trim()).filter(Boolean).slice(0,500);}
// дата добавления «по умолчанию» (сегодня) снимается фильтрами, которые ищут по всем датам — как в Fullfilment
function oaAddOff(){return oaF.addDef&&!!(oaF.ks.length||oaF.kz.length||oaF.cno.length||oaPext().length||oaF.dfrom||oaF.dto||oaF.pfrom||oaF.pto||String(oaF.q||'').trim().length>=3);}
function oaParams(){
  const off=oaAddOff(),p={q:oaF.q,section:oaF.section,delivery:oaF.delivery,from:off?'':oaF.from,to:off?'':oaF.to,
    dfrom:oaF.dfrom,dto:oaF.dto,pfrom:oaF.pfrom,pto:oaF.pto,limit:oaPer,offset:(oaPage-1)*oaPer};
  ['partners','ks','kz','cst','cno','admins'].forEach(k=>{if(oaF[k].length)p[k]=oaF[k];});
  if(oaF.cities.length){p.cities=oaF.cities;p.city_names=oaF.cities.map(k=>oaCityLabels[k]||k);}
  const pe=oaPext();if(pe.length)p.pext=pe;
  if(oaF.post.length)p.post=oaF.post.map(x=>x==='-none'?'-':x);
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
function oaOstAll(){return (S.orderStatuses||[]).filter(s=>(typeof statusKind==='function'?statusKind(s):(s.kind||''))!=='cpa');}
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
function oaLoad(){
  const key=oaKey();
  if(oaLoading&&oaLoading.key===key)return oaLoading.p;
  const seq=++oaSeq;
  const p=sb.rpc('orders_all_list',{p:oaParams()})
    .then(({data,error})=>{if(seq!==oaSeq)return;oaData=error?{key,error:dbErrText(error)}:{key,rows:(data&&data.rows)||[],counts:(data&&data.counts)||{},counts_dk:(data&&data.counts_dk)||{},sums:(data&&data.sums)||null,zp:(data&&data.zp)||null};})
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
function oaPhone(r){
  if(!r.phone)return '—';
  if(r.sec==='cpa'&&typeof inbPhoneOut==='function')return esc(inbPhoneOut(r.phone));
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
function oaRowHtml(r,i){
  const st=oaStatus(r),cst=r.cst&&typeof extraStatusName==='function'?extraStatusName(r.cst):'';
  const ks=r.ks!=null&&r.ks!==''&&typeof ketSendLabel==='function'?ketSendLabel(r.ks):'';
  const kz=r.kz!=null&&r.kz!==''&&typeof ketKzLabel==='function'?ketKzLabel(r.kz):'';
  const cour=r.courier_no&&typeof inbCourierLabel==='function'?inbCourierLabel(r.courier_no):(r.courier_no?'№ '+r.courier_no:'');
  const ct=(typeof fmtLogTime==='function'?fmtLogTime(r.created_at):null)||{};
  // подписи под статусом курьера — те же, что в гридах разделов: когда поставлен, время к статусу, комментарий, нал/Kaspi
  const cstSub=r.cst&&typeof extraStatusAtHtml==='function'?extraStatusAtHtml('courier',{courier_status_id:r.cst,courier_status_at:r.cst_at,courier_time:r.ctime,courier_note:r.cnote,courier_cash:r.cash,total_price:r.amount}):'';
  const post=String(r.post||'').trim(),postAt=post&&r.post_at&&typeof extraStatusAtText==='function'?extraStatusAtText(r.post_at):'';
  const note=String(r.note||'').trim();
  const disc=r.sec==='cpa'&&r.price!=null&&r.amount!=null&&Math.round(+r.price)!==Math.round(+r.amount);
  return `<tr class="oa-row oa-${r.sec}${oaCstGreen(r)?' oa-done':''}" data-oaid="${esc(r.id)}" data-oasec="${esc(r.sec)}">
    <td data-label="№">${(oaPage-1)*oaPer+i+1}</td>
    <td data-label="Раздел"><span class="oa-sec oa-sec-${r.sec}">${esc(OA_SEC[r.sec]||r.sec)}</span></td>
    <td data-label="ID"><span class="id-copy"><strong>${esc(r.code||'—')}</strong>${r.code&&typeof copyBtn==='function'?copyBtn(r.code):''}</span>${r.ext?`<small class="cell-time">внешний ${esc(r.ext)}</small>`:''}${r.pext?`<small class="cell-time">партнёра ${esc(r.pext)}</small>`:''}</td>
    <td data-label="Создан">${oaDay(r.created_at)}${ct.time?`<small class="cell-time">${esc(ct.time)}</small>`:''}</td>
    <td data-label="Доставка">${oaDay(r.dday)}</td>
    <td data-label="Отправитель">${esc(r.who||'—')}</td>
    <td data-label="Клиент">${esc(r.client||'—')}</td>
    <td data-label="Телефон">${oaPhone(r)}</td>
    <td data-label="Город">${esc(oaCity(r)||'—')}</td>
    <td data-label="Тип доставки">${r.dk==='mail'?'Почтовая':r.dk==='courier'?'Курьерская':'—'}</td>
    <td data-label="Статус заказа">${oaTag(st)}</td>
    <td data-label="Статус заборщика">${oaTag(oaPickupSt(r))}</td>
    <td data-label="Статус отправки">${oaTag(ks,r.ks==='5'?'ok':r.ks==='4'?'bad':'')}</td>
    <td data-label="Статус посылки">${oaTag(kz)}</td>
    <td data-label="Статус почты">${oaTag(post,/возврат/i.test(post)?'bad':'')}${postAt?`<div class="xst-at">${esc(postAt)}</div>`:''}</td>
    <td data-label="Статус курьера">${oaTag(cst,oaCstGreen(r)?'ok':'')}${cstSub}</td>
    <td data-label="Статус проверки">${oaTag(oaXSt(r,'check'))}</td>
    <td data-label="Статус контроля">${oaTag(oaXSt(r,'control'))}</td>
    <td data-label="Курьер">${esc(cour||'—')}</td>
    <td data-label="Админ логистики">${esc(r.adm||'—')}${r.oper?`<small class="cell-time">оператор ${esc(r.oper)}</small>`:''}</td>
    <td data-label="Сумма">${r.paid?'<span class="wh-cat">оплачено отправителем</span>':(r.amount!=null?Math.round(r.amount).toLocaleString('ru-RU')+' ₸':'—')}${disc?`<small class="cell-time">без скидки ${Math.round(+r.price).toLocaleString('ru-RU')}</small>`:''}</td>
    <td data-label="Дата оплаты">${oaDay(r.pay)}</td>
    <td data-label="Трек">${r.track?`<span class="id-copy">${esc(r.track)}${typeof copyBtn==='function'?copyBtn(r.track):''}</span>`:'—'}</td>
    <td data-label="Комментарий">${note?`<span class="oa-note" title="${esc(note)}">${esc(note)}</span>`:'—'}</td>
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
function renderOrdersAll(){
  if(!ordersAllCan()){$('main').innerHTML='<div class="empty"><div class="big">Нет доступа</div></div>';return;}
  if(!oaInit){oaInit=true;oaF.from=localToday();oaF.to=localToday();}
  if(!oaData||oaData.key!==oaKey())oaLoad();
  const d=oaData&&oaData.key===oaKey()?oaData:null;
  const cnt=(d&&d.counts)||{};
  const total=['jy','bar','cpa'].reduce((a,k)=>a+(+cnt[k]||0),0);
  const shown=oaF.section?(+cnt[oaF.section]||0):total;
  const pages=Math.max(1,Math.ceil(shown/oaPer));
  const td=localToday();
  const secBtns=[['','Все разделы',total],...['jy','bar','cpa'].filter(k=>(k==='jy'&&canMod('orders'))||(k==='bar'&&canMod('baraholka'))||(k==='cpa'&&canMod('ket_orders'))).map(k=>[k,OA_SEC[k],+cnt[k]||0])];
  const prevQ=document.activeElement&&document.activeElement.id==='oaQ'?{s:document.activeElement.selectionStart}:null;
  $('main').innerHTML=`<div class="page-head">${ordersViewSwitch(false)}<div><h1>Все заказы</h1><p>Jyldam, Jyldam Almaty Baraholka и Fullfilment одним списком, со всеми статусами обеих вкладок · двойной щелчок по строке открывает карточку</p></div></div>
  ${oaStatsHtml(d)}
  ${oaKassaHtml(d,shown)}
  <div class="panel oa-panel">
    <div class="inb2"><div class="inbf oa-inbf">
      <div class="inbf-top">
        <input class="search" id="oaQ" placeholder="Поиск: ID, внешний ID, трек, клиент, телефон… от 3 знаков — по всем датам" value="${esc(oaF.q)}">
      </div>
      <div class="inbf-grid">
        <button type="button" id="oaPartner" class="inbf-pick${oaF.partners.length?' on':''}" title="Партнёр: можно отметить нескольких — партнёры Jyldam и Fullfilment">${esc(oaF.partners.length?oaPickLabel('Партнёр',oaF.partners,oaPartnerName):'Все партнёры')}</button>
        <select id="oaDk"><option value="">Все типы доставки</option><option value="courier" ${oaF.delivery==='courier'?'selected':''}>Курьерская</option><option value="mail" ${oaF.delivery==='mail'?'selected':''}>Почтовая</option></select>
        <button type="button" id="oaKs" class="inbf-pick${oaF.ks.length?' on':''}" title="Статус отправки — как в панели KET. Можно несколько; заказы покажутся за все даты">${esc(oaPickLabel('Статус отправки',oaF.ks,c=>oaKsName('ks',c)))}</button>
        <button type="button" id="oaKz" class="inbf-pick${oaF.kz.length?' on':''}" title="Статус посылки — как в панели KET. Можно несколько; заказы покажутся за все даты">${esc(oaPickLabel('Статус посылки',oaF.kz,c=>oaKsName('kz',c)))}</button>
        <button type="button" id="oaCity" class="inbf-pick${oaF.cities.length?' on':''}" title="Город доставки (тип доставки KET); у заказов Jyldam — их курьерский город">${esc(oaPickLabel('Город доставки',oaF.cities,k=>oaCityLabels[k]||k))}</button>
        <button type="button" id="oaCst" class="inbf-pick${oaF.cst.length?' on':''}" title="Статус курьера: можно несколько">${esc(oaCstLabel())}</button>
        <button type="button" id="oaCno" class="inbf-pick${oaF.cno.length?' on':''}" title="Курьеры: можно несколько — их заказы за любые даты">${esc(oaPickLabel('Курьер',oaF.cno,oaCnoName))}</button>
        <button type="button" id="oaOst" class="inbf-pick${oaF.ost.length?' on':''}" title="Статус заказа Jyldam и Jyldam Almaty Baraholka; у заказов Fullfilment его нет">${esc(oaPickLabel('Статус заказа',oaF.ost,oaOstName))}</button>
        <button type="button" id="oaPost" class="inbf-pick${oaF.post.length?' on':''}" title="Статус почты из KET: принято ли отправление на почте, вернулось ли">${esc(oaPickLabel('Статус почты',oaF.post,n=>n==='-none'?'нет статуса':n))}</button>
        <button type="button" id="oaChk" class="inbf-pick${oaF.chk.length?' on':''}" title="Статус проверки — есть только у заказов Fullfilment">${esc(oaPickLabel('Статус проверки',oaF.chk,oaXName))}</button>
        <button type="button" id="oaCtl" class="inbf-pick${oaF.ctl.length?' on':''}" title="Статус контроля — есть только у заказов Fullfilment">${esc(oaPickLabel('Статус контроля',oaF.ctl,oaXName))}</button>
        <button type="button" id="oaAdmin" class="inbf-pick${oaF.admins.length?' on':''}" title="Админ логистики — есть только у заказов Fullfilment">${esc(oaPickLabel('Админ логистики',oaF.admins,n=>n==='-'?'не назначен':n))}</button>
        <input id="oaPext" class="inb-fpe${oaPext().length?' on':''}" placeholder="Внешний ID партнёра" title="Внешний ID заказа у партнёра (только Fullfilment): можно несколько через пробел или запятую. Ищет по всем датам, применяется по Enter" value="${esc(oaF.pext||'')}">
      </div>
      <div class="inb-dr-row">${['add','del','pay'].map(k=>{const v=oaDrValue(k);
        return `<button type="button" class="inb-dr${v.on?' on':''}" data-oadr="${k}" title="${esc(v.title)}"><span class="inb-dr-ic" aria-hidden="true"></span><span class="inb-dr-k">${esc(v.name)}</span><span class="inb-dr-v">${esc(v.text)}</span>${v.on?'<span class="inb-dr-x" data-oadrx="'+k+'" title="Снять">×</span>':''}</button>`;}).join('')}
        <label class="inb-ontoday${oaOnToday()?' on':''}" title="Курьерские · статус отправки «Отправлен» · статус посылки «На доставку» · дата доставки сегодня"><input type="checkbox" id="oaOnToday" ${oaOnToday()?'checked':''}> На доставке сегодня</label>
        <button type="button" class="btn ghost sm oa-clear" id="oaReset" title="Снять все фильтры">× Сбросить</button>
        <button type="button" class="btn sm ghost" id="oaRefresh">⟳ Обновить</button>
      </div>
      ${oaAddOff()?'<div class="hint" style="color:var(--muted);font-size:13px">Показаны заказы за все даты добавления — так работают выбранные фильтры. Нужен период — задайте «Добавлен».</div>':''}
      ${(oaF.admins.length||oaPext().length||oaF.chk.length||oaF.ctl.length)?'<div class="hint" style="color:var(--muted);font-size:13px">Админ логистики, внешний ID партнёра, статусы проверки и контроля есть только у заказов Fullfilment — заказы других разделов при этом фильтре не показываются.</div>':''}
      ${oaF.ost.length?'<div class="hint" style="color:var(--muted);font-size:13px">Статус заказа ведётся только у заказов Jyldam — заказы Fullfilment при этом фильтре не показываются.</div>':''}
    </div></div>
    <div class="oa-secs">${secBtns.map(([k,l,n])=>`<button type="button" class="oa-chip ${oaF.section===k?'on':''}" data-oasec2="${k}">${esc(l)} <i>${d?n.toLocaleString('ru-RU'):'…'}</i></button>`).join('')}</div>
    <div class="oa-pager">
      <span>${d?(shown?`Показаны ${((oaPage-1)*oaPer+1).toLocaleString('ru-RU')}–${Math.min(oaPage*oaPer,shown).toLocaleString('ru-RU')} из ${shown.toLocaleString('ru-RU')}`:'Заказов нет'):'Загружаем…'}</span>
      <span class="oa-pg"><button class="btn sm ghost" id="oaPrev" ${oaPage<=1?'disabled':''}>‹ Назад</button> Стр. ${oaPage} / ${pages} <button class="btn sm ghost" id="oaNext" ${oaPage>=pages?'disabled':''}>Вперёд ›</button>
      <select id="oaPer">${[50,100,200,500].map(n=>`<option ${n===oaPer?'selected':''}>${n}</option>`).join('')}</select></span>
    </div>
    <div class="table-scroll"><table class="resp-table oa-table"><thead><tr><th>№</th><th>Раздел</th><th>ID</th><th>Создан</th><th>Доставка</th><th>Отправитель</th><th>Клиент</th><th>Телефон</th><th>Город</th><th>Тип доставки</th><th>Статус заказа</th><th>Статус заборщика</th><th>Статус отправки</th><th>Статус посылки</th><th>Статус почты</th><th>Статус курьера</th><th>Статус проверки</th><th>Статус контроля</th><th>Курьер</th><th>Админ логистики</th><th>Сумма</th><th>Дата оплаты</th><th>Трек</th><th>Комментарий</th></tr></thead>
    <tbody>${!d?'<tr><td colspan="24" class="hint" style="padding:16px">Загружаем заказы…</td></tr>':d.error?`<tr><td colspan="24" style="padding:16px;color:var(--rust)">Не удалось загрузить: ${esc(d.error)} <button class="btn sm ghost" id="oaRetry">Повторить</button></td></tr>`:(d.rows.length?d.rows.map(oaRowHtml).join(''):'<tr><td colspan="24" class="hint" style="padding:16px">По фильтру заказов нет</td></tr>')}</tbody></table></div>
  </div>`;
  document.querySelectorAll('[data-ordersview]').forEach(b=>{b.onclick=()=>openOrdersSection(b.dataset.ordersview);});
  const go=()=>{oaPage=1;renderOrdersAll();};
  const q=$('oaQ');
  if(prevQ){q.focus();try{q.setSelectionRange(prevQ.s,prevQ.s);}catch(e){}}
  let qt=null;q.oninput=()=>{clearTimeout(qt);qt=setTimeout(()=>{oaF.q=q.value.trim();go();},400);};
  q.onkeydown=ev=>{if(ev.key==='Enter'){clearTimeout(qt);oaF.q=q.value.trim();go();}};
  $('oaDk').onchange=e=>{oaF.delivery=e.target.value;go();};
  document.querySelectorAll('[data-oasec2]').forEach(b=>b.onclick=()=>{oaF.section=b.dataset.oasec2;go();});
  // окна фильтров — то же, что во вкладке Fullfilment (inbPickPop, inbDateRangePop из js/37)
  const pick=(btn,o,key)=>inbPickPop(btn,{...o,picked:oaF[key],apply:ids=>{oaF[key]=ids;go();}});
  $('oaPartner').onclick=async e=>{e.stopPropagation();const btn=e.currentTarget;
    if(!(S.warehouse_partners||[]).length&&canMod('ket_orders')){const r=await sb.from('warehouse_partners').select('id,name').order('name');if(!r.error)S.warehouse_partners=r.data||[];}
    const list=[];
    if(canMod('orders')||canMod('baraholka'))(S.partners||[]).forEach(p=>list.push({id:'p:'+p.id,name:p.name||'—',group:p.is_baraholka?'bar':'jy'}));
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
    const F=k==='add'?['from','to']:k==='del'?['dfrom','dto']:['pfrom','pto'];
    inbDateRangePop(b,{kind:k,from:oaF[F[0]],to:oaF[F[1]],anyOn:k==='add'&&!oaF.from&&!oaF.to,
      onApply:(f,t,pk)=>{if(pk==='def'){f=localDaysAgo(1);t=localToday();}oaF[F[0]]=f||'';oaF[F[1]]=t||'';if(k==='add')oaF.addDef=false;go();}});});
  document.querySelectorAll('[data-oadrx]').forEach(x=>x.onclick=e=>{e.stopPropagation();const k=x.dataset.oadrx;
    if(k==='add'){oaF.from='';oaF.to='';oaF.addDef=false;}else if(k==='del'){oaF.dfrom='';oaF.dto='';}else{oaF.pfrom='';oaF.pto='';}go();});
  $('oaOnToday').onchange=e=>{const on=e.target.checked;
    if(on){oaF.delivery='courier';oaF.ks=['0'];oaF.kz=['2'];oaF.dfrom=td;oaF.dto=td;}
    else{oaF.delivery='';oaF.ks=[];oaF.kz=[];oaF.dfrom='';oaF.dto='';}go();};
  $('oaReset').onclick=()=>{oaF=oaFresh();oaF.from=td;oaF.to=td;go();};
  $('oaRefresh').onclick=()=>{oaData=null;oaLoad();};
  if($('oaRetry'))$('oaRetry').onclick=()=>{oaData=null;oaLoad();};
  if($('oaPrev'))$('oaPrev').onclick=()=>{oaPage=Math.max(1,oaPage-1);renderOrdersAll();};
  if($('oaNext'))$('oaNext').onclick=()=>{oaPage=Math.min(pages,oaPage+1);renderOrdersAll();};
  $('oaPer').onchange=e=>{oaPer=+e.target.value||50;go();};
  // двойной щелчок по строке — карточка заказа (на телефоне двойное касание)
  let last={id:null,t:0};
  document.querySelectorAll('.oa-row').forEach(tr=>{
    tr.ondblclick=()=>oaOpen(tr.dataset.oaid,tr.dataset.oasec);
    tr.addEventListener('click',ev=>{if(ev.target.closest('button,a'))return;const now=Date.now();
      if(last.id===tr.dataset.oaid&&now-last.t<450&&!window.matchMedia('(hover:hover)').matches)oaOpen(tr.dataset.oaid,tr.dataset.oasec);
      last={id:tr.dataset.oaid,t:now};});
  });
}
