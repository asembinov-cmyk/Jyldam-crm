/* ===================== «РЕЗУЛЬТАТИВНОСТЬ» (13.12.2026) =====================
   Только администратору, первым пунктом меню. Месяц по дням: сверху «Итого за месяц», дальше дни,
   свежий сверху. Созданные заказы Jyldam (без Барахолки) и Барахолки — отдельными столбцами
   (решение владельца: Барахолка вместо Fullfilment). День — дата СОЗДАНИЯ по Астане (UTC+5).
   Деньги — сумма заказа (order_sum, иначе cost), у «оплачено отправителем» — цена доставки
   (order_sum_orig). Считает функция базы perf_daily; запасной путь — браузер (perfLoadLocal). */
let perfMonth=null;          // 'ГГГГ-ММ'
let perfRange=null;          // {from,to} 'ГГГГ-ММ-ДД' — период вместо месяца (фильтр над таблицей)
const perfCache={};          // месяц -> {at, days:{d:{jn,js,fn,fs}}, err}
let perfBusy=null;
const perfPartCache={};      // месяц -> {at, data:{j,b,f}, err}
let perfPartBusy=null;
const perfCpayCache={};     // ключ периода -> {at, data:{rows}, err}
let perfCpayBusy=null;
const perfPostCache={};     // ключ периода -> {at, data:{jy,bar,ff,rate}, err}
let perfPostBusy=null;
const perfFinCache={};      // ключ периода -> {at, data:{income,expense,inc,exp}, err}
let perfFinBusy=null;
const perfDdsCache={};      // ключ периода -> {at, data:{rows:[{staff_id,position,department_id,n,s,last}]}, err} — выплаты ЗП через ДДС
let perfDdsBusy=null;
const perfPartOpen={};       // какие таблицы партнёров раскрыты (память вкладки)
const perfSalLast={};        // ключ периода -> {sum, ppl, ready} — итог «Зарплат по отделам» для карточки сверху

function perfCan(){return typeof isAdmin==='function'&&isAdmin();}
function perfDay(ts){return ts?new Date(Date.parse(ts)+5*3600e3).toISOString().slice(0,10):'';}
function perfCurMonth(){const t=typeof localToday==='function'?localToday():new Date().toISOString().slice(0,10);return t.slice(0,7);}
function perfShift(m,k){let[y,mo]=m.split('-').map(Number);mo+=k;while(mo<1){mo+=12;y--;}while(mo>12){mo-=12;y++;}return y+'-'+String(mo).padStart(2,'0');}
const PERF_MON=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
function perfMonLabel(m){const[y,mo]=m.split('-');return PERF_MON[+mo-1]+' '+y;}
function perfDdmm(d){const[y,mo,dd]=d.split('-');return dd+'.'+mo+'.'+y;}
// ключ кеша и параметры запроса: месяц или период «с — по»
function perfKey(){return perfRange?'r:'+perfRange.from+':'+perfRange.to:perfMonth;}
function perfArgs(k){if(k.startsWith('r:')){const[,f,t]=k.split(':');return {p_month:null,p_from:f,p_to:t};}return {p_month:k};}
function perfLbl(k){if(k.startsWith('r:')){const[,f,t]=k.split(':');return f===t?perfDdmm(f):perfDdmm(f)+' — '+perfDdmm(t);}return perfMonLabel(k);}

async function perfReadAll(table,cols,from,to,extra){
  const base=()=>{let q=sb.from(table).select(cols).gte('created_at',from).lt('created_at',to);return extra?extra(q):q;};
  let cq=sb.from(table).select('id',{count:'exact',head:true}).gte('created_at',from).lt('created_at',to);
  if(extra)cq=extra(cq);
  const {count,error}=await cq;
  if(error)throw error;
  const pages=Math.ceil((count||0)/1000),out=[];
  for(let i=0;i<pages;i+=6){
    const part=await Promise.all(Array.from({length:Math.min(6,pages-i)},(_,k)=>{
      const p=i+k;return base().order('id').range(p*1000,p*1000+999);}));
    for(const r of part){if(r.error)throw r.error;out.push(...(r.data||[]));}
  }
  return out;
}

async function perfLoad(k){
  // считает база (perf_daily, только администратору); не вышло — считаем в браузере
  try{
    const {data,error}=await sb.rpc('perf_daily',perfArgs(k));
    if(!error&&data&&Array.isArray(data.days)){
      const days={};data.days.forEach(x=>{days[x.d]={jn:+x.jn||0,js:+x.js||0,bn:+x.bn||0,bs:+x.bs||0,fn:+x.fn||0,fs:+x.fs||0};});return days;}
  }catch(e){}
  return perfLoadLocal(k);
}
async function perfLoadLocal(k){
  let from,to;
  if(k.startsWith('r:')){const[,f,t]=k.split(':');from=f+'T00:00:00+05:00';to=new Date(Date.parse(t+'T00:00:00+05:00')+86400e3).toISOString();}
  else{from=k+'-01T00:00:00+05:00';to=perfShift(k,1)+'-01T00:00:00+05:00';}
  const [jy,ff]=await Promise.all([
    perfReadAll('orders','id,created_at,order_sum,cost,order_sum_orig,paid_by_sender,calc_group',from,to),
    perfReadAll('inbound_orders','id,created_at',from,to)
  ]);
  const days={};
  const get=d=>days[d]||(days[d]={jn:0,js:0,bn:0,bs:0,fn:0,fs:0});
  jy.forEach(o=>{
    const bar=o.calc_group==='baraholka';
    const x=get(perfDay(o.created_at));
    const v=Number(o.paid_by_sender?(o.order_sum_orig||0):((+o.order_sum||0)||o.cost||0))||0;
    if(bar){x.bn++;x.bs+=v;}else{x.jn++;x.js+=v;}
  });
  // тариф доставки партнёра считает только база (perf_daily); здесь — одно число заказов
  ff.forEach(o=>{const x=get(perfDay(o.created_at));x.fn++;});
  return days;
}

function perfMoney(v){return Math.round(v||0).toLocaleString('ru-RU')+' ₸';}
function perfNum(v){return (v||0).toLocaleString('ru-RU');}

async function renderPerf(){
  const main=$('main');if(!main)return;
  if(!perfCan()){main.innerHTML='<div class="panel"><div class="empty">Раздел только для администратора</div></div>';return;}
  if(!perfMonth)perfMonth=perfCurMonth();
  const m=perfMonth,k=perfKey(),rng=!!perfRange,c=perfCache[k];
  const fresh=c&&!c.err&&(Date.now()-c.at<120000);
  if(!fresh&&perfBusy!==k){
    perfBusy=k;
    perfLoad(k).then(days=>{perfCache[k]={at:Date.now(),days};})
      .catch(e=>{perfCache[k]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfBusy=null;if(S.tab==='perf')renderPerf();});
  }
  const pc=perfPartCache[k];
  if(!(pc&&!pc.err&&(Date.now()-pc.at<120000))&&perfPartBusy!==k){
    perfPartBusy=k;
    sb.rpc('perf_partners',perfArgs(k)).then(({data,error})=>{
      if(error)throw error;perfPartCache[k]={at:Date.now(),data:data||{}};})
      .catch(e=>{perfPartCache[k]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfPartBusy=null;if(S.tab==='perf'&&perfKey()===k)renderPerf();});
  }
  const pfc=perfFinCache[k];
  if(!(pfc&&!pfc.err&&(Date.now()-pfc.at<120000))&&perfFinBusy!==k){
    perfFinBusy=k;
    sb.rpc('perf_fin',perfArgs(k)).then(({data,error})=>{if(error)throw error;perfFinCache[k]={at:Date.now(),data:data||{}};})
      .catch(e=>{perfFinCache[k]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfFinBusy=null;if(S.tab==='perf'&&perfKey()===k)renderPerf();});
  }
  const ppc=perfPostCache[k];
  if(!(ppc&&!ppc.err&&(Date.now()-ppc.at<120000))&&perfPostBusy!==k){
    perfPostBusy=k;
    sb.rpc('perf_post_pay',perfArgs(k)).then(({data,error})=>{if(error)throw error;perfPostCache[k]={at:Date.now(),data:data||{}};})
      .catch(e=>{perfPostCache[k]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfPostBusy=null;if(S.tab==='perf'&&perfKey()===k)renderPerf();});
  }
  const pdc=perfDdsCache[k];
  if(!(pdc&&!pdc.err&&(Date.now()-pdc.at<120000))&&perfDdsBusy!==k){
    perfDdsBusy=k;
    sb.rpc('perf_fin_salary',perfArgs(k)).then(({data,error})=>{if(error)throw error;perfDdsCache[k]={at:Date.now(),data:data||{}};})
      .catch(e=>{perfDdsCache[k]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfDdsBusy=null;if(S.tab==='perf'&&perfKey()===k)renderPerf();});
  }
  const cp=perfCpayCache[k];
  if(!(cp&&!cp.err&&(Date.now()-cp.at<120000))&&perfCpayBusy!==k){
    perfCpayBusy=k;
    sb.rpc('perf_courier_pay',perfArgs(k)).then(({data,error})=>{
      if(error)throw error;if(data&&data.error)throw new Error(data.error);perfCpayCache[k]={at:Date.now(),data:data||{}};})
      .catch(e=>{perfCpayCache[k]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfCpayBusy=null;if(S.tab==='perf'&&perfKey()===k)renderPerf();});
  }
  const cur=perfCurMonth();
  const nav=rng?`<button type="button" class="btn ghost sm" id="perfReload">⟳ Обновить</button>`:`<button type="button" class="btn ghost sm" id="perfPrev">‹ ${perfMonLabel(perfShift(m,-1))}</button>
    <b style="margin:0 8px">${perfMonLabel(m)}</b>
    ${m<cur?`<button type="button" class="btn ghost sm" id="perfNext">${perfMonLabel(perfShift(m,1))} ›</button>`:''}
    <button type="button" class="btn ghost sm" id="perfReload">⟳ Обновить</button>`;
  let body,tot={jn:0,js:0,bn:0,bs:0,fn:0,fs:0};
  if(c&&c.err){body=`<div class="empty">Не удалось загрузить: ${esc(c.err)}</div>`;}
  else if(!c){body=`<div class="empty">Загружаем заказы за ${perfLbl(k)}…</div>`;}
  else{
    const ds=Object.keys(c.days).filter(Boolean).sort().reverse();
    ds.forEach(d=>{const x=c.days[d];tot.jn+=x.jn;tot.js+=x.js;tot.bn+=x.bn;tot.bs+=x.bs;tot.fn+=x.fn||0;tot.fs+=x.fs||0;});
    // в строке «Итого» после числа заказов — средний тариф в скобках (сумма ÷ заказов)
    const avg=(n,s,on)=>on&&n?` <span class="muted">(${perfMoney(Math.round(s/n))})</span>`:'';
    const row=(lbl,x,cls)=>{const t=cls==='perf-total';return `<tr class="${cls||''}"><td data-label="Дата">${lbl}</td>
      <td data-label="Всего · заказов" class="num"><b>${perfNum(x.jn+x.bn+(x.fn||0))}</b>${avg(x.jn+x.bn+(x.fn||0),x.js+x.bs+(x.fs||0),t)}</td><td data-label="Всего · сумма" class="num"><b>${perfMoney(x.js+x.bs+(x.fs||0))}</b></td>
      <td data-label="Jyldam + Барахолка · заказов" class="num perf-jb">${perfNum(x.jn+x.bn)}${avg(x.jn+x.bn,x.js+x.bs,t)}</td><td data-label="Jyldam + Барахолка · сумма" class="num perf-jb">${perfMoney(x.js+x.bs)}</td>
      <td data-label="Jyldam · заказов" class="num">${perfNum(x.jn)}${avg(x.jn,x.js,t)}</td><td data-label="Jyldam · сумма" class="num">${perfMoney(x.js)}</td>
      <td data-label="Барахолка · заказов" class="num">${perfNum(x.bn)}${avg(x.bn,x.bs,t)}</td><td data-label="Барахолка · сумма" class="num">${perfMoney(x.bs)}</td>
      <td data-label="Fullfilment · заказов" class="num">${perfNum(x.fn)}${avg(x.fn,x.fs,t)}</td><td data-label="Fullfilment · сумма" class="num">${perfMoney(x.fs)}</td></tr>`;};
    const dname=d=>{const[y,mo,dd]=d.split('-');const wd=['вс','пн','вт','ср','чт','пт','сб'][new Date(Date.UTC(+y,+mo-1,+dd)).getUTCDay()];return `${dd}.${mo} <span class="muted">${wd}</span>`;};
    body=perfChartHtml(c.days,ds)+`<details class="perf-days" data-pp="days"${perfPartOpen.days===false?'':' open'}><summary>Таблица по дням <span class="muted">· ${perfNum(ds.length)} ${ds.length===1?'день':'дн.'}</span></summary>
      <div class="table-scroll"><table class="resp-table perf-table perf-daytable">
      <thead><tr><th rowspan="2">Дата</th><th colspan="2" class="g-all">Всего</th><th colspan="2" class="g-jb">Jyldam + Барахолка</th><th colspan="2" class="g-j">Jyldam</th><th colspan="2" class="g-b">Барахолка</th><th colspan="2" class="g-f">Fullfilment</th></tr>
      <tr><th class="g-all">Заказов</th><th class="g-all">Сумма</th><th class="g-jb">Заказов</th><th class="g-jb">Сумма</th><th class="g-j">Заказов</th><th class="g-j">Сумма</th><th class="g-b">Заказов</th><th class="g-b">Сумма</th><th class="g-f">Заказов</th><th class="g-f">Сумма</th></tr></thead>
      <tbody>${row(rng?'<b>Итого за период</b>':'<b>Итого за месяц</b>',tot,'perf-total')}${ds.length?ds.map(d=>row(dname(d),c.days[d])).join(''):`<tr><td colspan="11" class="empty">Заказов за ${rng?'период':'месяц'} нет</td></tr>`}</tbody>
    </table></div></details>`;
  }
  // разделы считаем до шапки: карточкам сверху нужны их итоги (зарплаты, расход, почта)
  const okT=c&&!c.err?tot:null;
  const secFin=perfFinHtml(k,'income',okT)+perfFinHtml(k,'expense')+perfPostHtml(k);
  const secSal=perfSalHtml(k);
  const secParts=perfPartsHtml(k);
  main.innerHTML=`<div class="perf-wrap">`+moduleHead({title:'Результативность',sub:'Созданные заказы по дням · Jyldam без Барахолки · Барахолка отдельно · Fullfilment — по тарифу доставки партнёра',
    actions:nav,
    hero:okT?{k:'Итого за '+perfLbl(k),v:perfMoney(tot.js+tot.bs+tot.fs)}:null,
    stats:okT?[{v:perfNum(tot.jn+tot.bn+tot.fn),k:'заказов'},{v:perfMoney(tot.js),k:'Jyldam · '+perfNum(tot.jn)+' зак.'},{v:perfMoney(tot.bs),k:'Барахолка · '+perfNum(tot.bn)+' зак.'},{v:perfMoney(tot.fs),k:'Fullfilment · '+perfNum(tot.fn)+' зак.'}]:[]})
    +perfKpiHtml(k,okT,c&&!c.err?Object.keys(c.days).filter(Boolean).length:0)
    +`<div class="panel perf-main"><div class="perf-mh"><span class="perf-pt">Заказы по дням</span>${perfFilterHtml(m,cur)}</div>${body}</div>`
    +perfSec('Деньги за период','Приход по заказам, приходы и расходы «Движения денежных средств», оплата почты')+secFin
    +perfSec('Зарплаты','Начисления по отделам и курьерам за оплаченные заказы')+secSal
    +perfSec('Партнёры','Кто сколько отправил за период')+secParts+`</div>`;
  perfDecorate();
  const on=(id,f)=>{const b=$(id);if(b)b.onclick=f;};
  on('perfPrev',()=>{perfMonth=perfShift(m,-1);renderPerf();});
  on('perfNext',()=>{perfMonth=perfShift(m,1);renderPerf();});
  document.querySelectorAll('[data-pstaff]').forEach(el=>el.onclick=e=>{e.preventDefault();e.stopPropagation();perfOpenStaff(el.dataset.pstaff);});
  document.querySelectorAll('details.perf-pd,details.perf-days').forEach(el=>el.addEventListener('toggle',()=>{perfPartOpen[el.dataset.pp]=el.open;}));
  // карточки сверху: нажатие раскрывает свой раздел и прокручивает к нему
  document.querySelectorAll('[data-pgo]').forEach(el=>el.onclick=()=>{
    const t=document.querySelector('[data-pp="'+el.dataset.pgo+'"]')||$(el.dataset.pgo);if(!t)return;
    if(t.tagName==='DETAILS'){t.open=true;perfPartOpen[t.dataset.pp]=true;}
    t.scrollIntoView({behavior:'smooth',block:'start'});});
  on('perfReload',()=>{delete perfCache[k];delete perfPartCache[k];delete perfCpayCache[k];delete perfPostCache[k];delete perfFinCache[k];delete perfDdsCache[k];renderPerf();});
  perfFilterBind(m,cur);
}

/* ВИД (20.12.2026, просьба владельца «красивее»): карточки итогов сверху, график по дням,
   заголовки разделов, значки у панелей. Расчёты прежние — только подача. */
const PERF_IC={
  inc:'<path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/>',
  exp:'<path d="M12 5v14M5.5 12.5 12 19l6.5-6.5"/>',
  sal:'<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.8-3.2 2.9-5 5.5-5s4.7 1.8 5.5 5"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.3c2.4.1 4.1 1.7 4.8 4.7"/>',
  post:'<rect x="3.5" y="6" width="17" height="12.5" rx="2"/><path d="m4 7 8 6 8-6"/>',
  day:'<rect x="4" y="5" width="16" height="15" rx="2.5"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  cour:'<path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.2v2.8h-7z"/><circle cx="6.5" cy="17.2" r="1.8"/><circle cx="17" cy="17.2" r="1.8"/>',
  dept:'<path d="M4 20V8l8-4 8 4v12"/><path d="M9 20v-6h6v6"/>',
  part:'<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5h16v2a3 3 0 0 1-5.3 1.9 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11.5z"/><path d="M5.5 13.5V20h13v-6.5"/>'
};
function perfIcon(n){return `<span class="perf-ic perf-ic-${n}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${PERF_IC[n]||PERF_IC.part}</svg></span>`;}
function perfSec(t,sub){return `<div class="perf-sec"><h2>${t}</h2>${sub?`<span>${sub}</span>`:''}</div>`;}
// значок у каждой панели — по её ключу data-pp
function perfDecorate(){
  const pick=pp=>pp==='finin'?'inc':pp==='finout'?'exp':pp==='post'?'post':pp==='cpay'?'cour':/^sal:/.test(pp)?'dept':'part';
  document.querySelectorAll('.perf-wrap details.perf-pd>summary').forEach(s=>{
    if(s.querySelector('.perf-ic'))return;s.insertAdjacentHTML('afterbegin',perfIcon(pick(s.parentNode.dataset.pp||'')));});
  const sh=document.querySelector('.perf-wrap .perf-salhead .perf-ph');if(sh&&!sh.querySelector('.perf-ic'))sh.insertAdjacentHTML('afterbegin',perfIcon('sal'));
}
function perfKpiHtml(k,t,nd){
  const fc=perfFinCache[k],pc=perfPostCache[k],sl=perfSalLast[k];
  const card=(ic,go,ttl,val,sub,cls)=>`<button type="button" class="perf-kpi ${cls||''}" data-pgo="${go}">${perfIcon(ic)}
    <span class="perf-kpi-t">${ttl}</span><b>${val}</b><small>${sub||''}</small></button>`;
  const wait='<span class="perf-kpi-wait">…</span>';
  const inc=t?t.js+t.bs+t.fs:null,n=t?t.jn+t.bn+t.fn:0;
  const exp=fc&&fc.data&&!fc.err?+fc.data.expense||0:null;
  const pd=pc&&pc.data&&!pc.err?pc.data:null,pn=pd?(+pd.jy||0)+(+pd.bar||0)+(+pd.ff||0):0,prate=pd?+pd.rate||1000:0;
  return `<div class="perf-kpis">
    ${card('inc','finin','Приход по заказам',inc==null?wait:perfMoney(inc),t?perfNum(n)+' заказов · ср. '+(n?perfMoney(Math.round(inc/n)):'—'):'','k-inc')}
    ${card('exp','finout','Расход за период',exp==null?wait:perfMoney(exp),exp==null?'':'проводок '+perfNum(+fc.data.expense_n||0)+' · ДДС','k-exp')}
    ${card('sal','perfSalHead','Зарплаты',sl?perfMoney(sl.sum):wait,sl?'сотрудников '+perfNum(sl.ppl)+(sl.ready?'':' · курьеры считаются'):'','k-sal')}
    ${card('post','post','Оплата почты',pd?perfMoney(pn*prate):wait,pd?perfNum(pn)+' × '+perfMoney(prate):'','k-post')}
    ${card('day','days','В среднем за день',t&&nd?perfNum(Math.round(n/nd))+' зак.':wait,t&&nd?perfMoney(Math.round(inc/nd))+' · дней '+perfNum(nd):'','k-day')}
  </div>`;
}
// график по дням: столбики заказов Jyldam / Барахолка / Fullfilment (свежий день справа)
function perfChartHtml(days,dsDesc){
  const ds=dsDesc.slice().reverse();if(!ds.length)return '';
  const v=ds.map(d=>{const x=days[d]||{};return {d,j:+x.jn||0,b:+x.bn||0,f:+x.fn||0,s:(+x.js||0)+(+x.bs||0)+(+x.fs||0)};});
  const max=Math.max(1,...v.map(x=>x.j+x.b+x.f));
  const H=150,gap=ds.length>40?1:3,W=Math.max(560,ds.length*22),bw=(W-gap*(ds.length-1))/ds.length;
  const wd=d=>{const[y,mo,dd]=d.split('-');return new Date(Date.UTC(+y,+mo-1,+dd)).getUTCDay();};
  let bars='',lbl='';
  v.forEach((x,i)=>{const X=i*(bw+gap);let y=H;
    const seg=(n,c)=>{if(!n)return '';const h=n/max*(H-8);y-=h;return `<rect x="${X.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" fill="${c}"/>`;};
    const tip=`${x.d.slice(8)}.${x.d.slice(5,7)}: ${perfNum(x.j+x.b+x.f)} зак. · ${perfMoney(x.s)} (Jyldam ${perfNum(x.j)}, Барахолка ${perfNum(x.b)}, Fullfilment ${perfNum(x.f)})`;
    bars+=`<g class="perf-cb${wd(x.d)%6===0?' we':''}"><title>${tip}</title><rect x="${X.toFixed(1)}" y="0" width="${bw.toFixed(1)}" height="${H}" fill="transparent"/>${seg(x.j,'#2c46c8')}${seg(x.b,'#f0a92a')}${seg(x.f,'#1fa463')}</g>`;
    if(ds.length<=16||i%Math.ceil(ds.length/16)===0||i===ds.length-1)lbl+=`<text x="${(X+bw/2).toFixed(1)}" y="${H+15}" text-anchor="middle">${x.d.slice(8)}</text>`;
  });
  const best=v.reduce((a,x)=>(x.j+x.b+x.f)>(a.j+a.b+a.f)?x:a,v[0]);
  return `<div class="perf-chart"><div class="perf-legend"><span><i style="background:#2c46c8"></i>Jyldam</span><span><i style="background:#f0a92a"></i>Барахолка</span><span><i style="background:#1fa463"></i>Fullfilment</span>
    <span class="muted">лучший день — ${best.d.slice(8)}.${best.d.slice(5,7)}: ${perfNum(best.j+best.b+best.f)} зак.</span></div>
    <div class="perf-chart-sc"><svg viewBox="0 -4 ${W.toFixed(0)} ${H+22}" style="width:100%;height:auto;min-width:${Math.min(W,ds.length*14)}px">
    <line x1="0" y1="${H}" x2="${W}" y2="${H}" stroke="#dfe5f2"/><line x1="0" y1="${(H-8)/2+8}" x2="${W}" y2="${(H-8)/2+8}" stroke="#eef1f8" stroke-dasharray="4 4"/>
    ${bars}<g class="perf-cl">${lbl}</g></svg><div class="perf-cmax">${perfNum(max)}</div></div></div>`;
}

/* Три таблицы по партнёрам под основной (perf_partners, только администратору):
   партнёр · заказов · средний тариф (сумма ÷ заказов) · сумма. Fullfilment — сумма по тарифу доставки. */
/* ЗАРПЛАТЫ ПО ОТДЕЛАМ под первой таблицей (13.12.2026). Данные — те же, что в «Прибыли» → «Зарплаты»
   (js/42: profitPartsAll, staff_salary_month_rows с переносом прошлых записей); отдел — по должности
   сотрудника (js/43). Месяц — месяц «Результативности», при своём периоде — месяц даты «с». Блок общий:
   выбор месяца меняет и месяц «Зарплат» в «Прибыли». Каждый отдел разворачивается. */
let perfSalWait=false;
function perfSalMonth(){return perfRange?perfRange.from.slice(0,7):(perfMonth||perfCurMonth());}
function perfSalEnsure(){
  if(typeof profitPartsAll!=='function')return false;
  const want=perfSalMonth();
  if(profitSalMonth!==want&&!profitSalMonthBusy){profitSalMonth=want;profitSalMonthRows=null;}
  const need=profitSalaries===null||profitSalMonthRows===null||(typeof deptList!=='undefined'&&deptList===null);
  if(!need)return true;
  if(!perfSalWait){perfSalWait=true;
    const ps=[];
    if(profitSalaries===null)ps.push(profitSalLoad());
    if(profitSalMonthRows===null)ps.push(profitSalMonthLoad());
    if(typeof deptEnsure==='function'&&typeof deptList!=='undefined'&&deptList===null)ps.push(deptLoad());
    Promise.all(ps).catch(()=>{}).then(()=>{
      // загрузчики могли быть уже заняты (вызваны из «Прибыли») — ждём, пока данные появятся
      let n=0;const tick=()=>{const ok=profitSalaries!==null&&profitSalMonthRows!==null&&!profitSalMonthBusy;
        if(ok||++n>60){perfSalWait=false;if(S.tab==='perf')renderPerf();}else setTimeout(tick,250);};
      tick();});
  }
  return false;
}
/* ЗАРПЛАТА КУРЬЕРОВ ЗА ОПЛАЧЕННЫЕ ЗАКАЗЫ (13.12.2026) — над отделом «Склад». Считает perf_courier_pay
   (только администратору): заказы Fullfilment и Jyldam (без Барахолки) со статусом курьера из «ОПЛ Общие»,
   и датой оплаты (pay_date) в периоде — с 14.12.2026; сумма — ставки «Зарплаты курьера» (courier_pay_rates_eff). */
// Общий приход / общий расход — проводки «Движения денежных средств» за период, по статьям
// «Общий приход» = «Итого» столбца «Всего» первой таблицы (тариф доставки, что мы берём);
// приходы «Движения денежных средств» — справкой ниже
function perfIncHtml(k,t,c,ttl){
  if(!t)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Загружаем…</div></div>`;
  const sum=t.js+t.bs+t.fs,n=t.jn+t.bn+t.fn;
  const sh=x=>sum?Math.round(x/sum*1000)/10:0;
  const tr=(name,cnt,x)=>`<tr><td data-label="Раздел">${name}</td><td data-label="Заказов" class="num">${perfNum(cnt)}</td><td data-label="Доля" class="num">${sh(x)}%</td><td data-label="Сумма" class="num">${perfMoney(x)}</td></tr>`;
  let dds='';
  if(c&&!c.err){const d=c.data||{},ds=+d.income||0,list=d.inc||[];
    dds=`<div class="muted" style="margin:12px 0 6px">Для сверки — приходы «Движения денежных средств» за период: <b>${perfMoney(ds)}</b> · проводок ${perfNum(+d.income_n||0)}</div>
    <div class="table-scroll"><table class="resp-table perf-table"><thead><tr><th>№</th><th>Статья</th><th>Проводок</th><th>Сумма</th></tr></thead><tbody>
    ${list.map((r,i)=>`<tr><td data-label="№" class="num">${i+1}</td><td data-label="Статья">${esc(r.name||'')}</td><td data-label="Проводок" class="num">${perfNum(+r.n||0)}</td><td data-label="Сумма" class="num">${perfMoney(+r.s||0)}</td></tr>`).join('')||'<tr><td colspan="4" class="empty">Проводок нет</td></tr>'}</tbody></table></div>`;}
  return `<details class="panel perf-pd" data-pp="finin"${perfPartOpen.finin?' open':''}><summary class="perf-ph">${ttl}
    <span class="perf-pm">${perfMoney(sum)}</span><span class="muted">· ${perfLbl(k)} · заказов ${perfNum(n)}</span></summary>
    <div class="muted" style="margin:6px 0">Итого столбца «Всего» верхней таблицы: тариф доставки по созданным заказам (Jyldam и Барахолка — сумма заказа, Fullfilment — тариф партнёра).</div>
    <div class="table-scroll"><table class="resp-table perf-table">
    <thead><tr><th>Раздел</th><th>Заказов</th><th>Доля</th><th>Сумма</th></tr></thead>
    <tbody><tr class="perf-total"><td data-label="Раздел"><b>Итого</b></td><td data-label="Заказов" class="num"><b>${perfNum(n)}</b></td><td></td><td data-label="Сумма" class="num"><b>${perfMoney(sum)}</b></td></tr>
    ${tr('Jyldam',t.jn,t.js)}${tr('Барахолка',t.bn,t.bs)}${tr('Fullfilment',t.fn,t.fs)}</tbody></table></div>${dds}</details>`;
}
function perfFinHtml(k,kind,tt){
  const inc=kind==='income',c=k?perfFinCache[k]:null;
  const ttl=`<span class="perf-pt">${inc?'Общий приход':'Общий расход'}</span>`;
  if(inc)return perfIncHtml(k,tt,c,ttl);
  if(!c)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Загружаем…</div></div>`;
  if(c.err)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Не загрузилось: ${esc(c.err)}</div></div>`;
  const d=c.data||{},sum=+(inc?d.income:d.expense)||0,n=+(inc?d.income_n:d.expense_n)||0,list=(inc?d.inc:d.exp)||[];
  const rows=list.map((r,i)=>`<tr><td data-label="№" class="num">${i+1}</td><td data-label="Статья">${esc(r.name||'')}</td><td data-label="Проводок" class="num">${perfNum(+r.n||0)}</td><td data-label="Доля" class="num">${sum?Math.round((+r.s||0)/sum*1000)/10:0}%</td><td data-label="Сумма" class="num">${perfMoney(+r.s||0)}</td></tr>`).join('');
  return `<details class="panel perf-pd" data-pp="${inc?'finin':'finout'}"${perfPartOpen[inc?'finin':'finout']?' open':''}><summary class="perf-ph">${ttl}
    <span class="perf-pm"${inc?'':' style="color:#B3261E"'}>${perfMoney(sum)}</span><span class="muted">· ${perfLbl(k)} · проводок ${perfNum(n)}</span></summary>
    <div class="muted" style="margin:6px 0">Все ${inc?'приходы':'расходы'} «Движения денежных средств» за период по дате проводки, по статьям. Переводы между кассами и снятия с банка тоже здесь.</div>
    <div class="table-scroll"><table class="resp-table perf-table">
    <thead><tr><th>№</th><th>Статья</th><th>Проводок</th><th>Доля</th><th>Сумма</th></tr></thead>
    <tbody><tr class="perf-total"><td></td><td data-label="Статья"><b>Итого</b></td><td data-label="Проводок" class="num"><b>${perfNum(n)}</b></td><td></td><td data-label="Сумма" class="num"><b>${perfMoney(sum)}</b></td></tr>
    ${rows||'<tr><td colspan="5" class="empty">Проводок нет</td></tr>'}</tbody></table></div></details>`;
}
function perfPostHtml(k){
  const c=k?perfPostCache[k]:null;
  const ttl='<span class="perf-pt">Оплата почты</span>';
  if(!c)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Загружаем…</div></div>`;
  if(c.err)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Не загрузилось: ${esc(c.err)}</div></div>`;
  const d=c.data||{},rate=+d.rate||1000,jy=+d.jy||0,bar=+d.bar||0,ff=+d.ff||0,n=jy+bar+ff;
  const tr=(name,x)=>`<tr><td data-label="Раздел">${name}</td><td data-label="Заказов" class="num">${perfNum(x)}</td><td data-label="Ставка" class="num">${perfMoney(rate)}</td><td data-label="Сумма" class="num">${perfMoney(x*rate)}</td></tr>`;
  return `<details class="panel perf-pd" data-pp="post"${perfPartOpen.post?' open':''}><summary class="perf-ph">${ttl}
    <span class="perf-pm">${perfMoney(n*rate)}</span><span class="muted">· ${perfLbl(k)} · почтовых заказов ${perfNum(n)} × ${perfMoney(rate)}</span></summary>
    <div class="muted" style="margin:6px 0">Почтовые заказы, созданные за период (день — по Астане), по ${perfMoney(rate)} за заказ. Барахолка — вся почтовая.</div>
    <div class="table-scroll"><table class="resp-table perf-table">
    <thead><tr><th>Раздел</th><th>Заказов</th><th>Ставка</th><th>Сумма</th></tr></thead>
    <tbody><tr class="perf-total"><td data-label="Раздел"><b>Итого</b></td><td data-label="Заказов" class="num"><b>${perfNum(n)}</b></td><td></td><td data-label="Сумма" class="num"><b>${perfMoney(n*rate)}</b></td></tr>
    ${tr('Jyldam',jy)}${tr('Барахолка',bar)}${tr('Fullfilment',ff)}</tbody></table></div></details>`;
}
function perfCpayHtml(k,ddsCour){
  ddsCour=ddsCour||new Set();
  const key='cpay',c=k?perfCpayCache[k]:null;
  const ttl='<span class="perf-pt">Зарплата курьеров за оплаченные заказы</span>';
  if(!c)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Загружаем…</div></div>`;
  if(c.err)return `<div class="panel"><div class="perf-ph">${ttl}</div><div class="empty">Не загрузилось: ${esc(c.err)}</div></div>`;
  const rows=(c.data&&c.data.rows)||[];
  let s=0,n=0,nc=0,no=0,nr=0,nd=0;rows.forEach(r=>{if(ddsCour.has(String(r.no))){nd++;return;}s+=+r.sum||0;n+=+r.n||0;nc+=+r.n_cpa||0;no+=+r.n_ord||0;nr+=+r.norate||0;});
  const tr=(r,i)=>`<tr><td data-label="№" class="num muted">${i+1}</td><td data-label="Курьер">${esc(r.name||'—')}${r.no!=null?` <span class="muted">· № ${esc(String(r.no))}</span>`:''}</td>
    <td data-label="Город">${esc(r.city||'—')}</td>
    <td data-label="Заказов" class="num">${perfNum(+r.n||0)} <span class="muted">(F ${perfNum(+r.n_cpa||0)} · J ${perfNum(+r.n_ord||0)})</span>${+r.norate?` <span class="muted" style="color:#c0392b">· нет ставки: ${perfNum(+r.norate)}</span>`:''}</td>
    <td data-label="Сумма" class="num">${ddsCour.has(String(r.no))?`<s class="muted">${perfMoney(+r.sum||0)}</s> <span class="perf-dds" title="ЗП курьеру выплачена через «Движение денежных средств» — сумма в его отделе">ДДС</span>`:perfMoney(+r.sum||0)}</td></tr>`;
  return `<details class="panel perf-pd" data-pp="${key}"${perfPartOpen[key]?' open':''}><summary class="perf-ph">${ttl}
    <span class="perf-pm">${perfMoney(s)}</span><span class="muted">· ${perfLbl(k)} · заказов ${perfNum(n)} · курьеров ${perfNum(rows.length)}</span></summary>
    <div class="muted" style="margin:6px 0">Заказы со статусом курьера «ОПЛ Общие» и датой оплаты в периоде — как фильтр «Оплата» во «Всех заказах» (Fullfilment и Jyldam без Барахолки); ставки — «Зарплата курьера».${nr?` Заказов без ставки: ${perfNum(nr)} — в сумму не вошли.`:''}${nd?` Курьерам, которым ЗП за период выплачена через «Движение денежных средств» (${perfNum(nd)}), сумма берётся оттуда — в их отделе; здесь зачёркнуто.`:''}</div>
    <div class="table-scroll"><table class="resp-table perf-table">
    <thead><tr><th>№</th><th>Курьер</th><th>Город</th><th>Заказов</th><th>Сумма</th></tr></thead>
    <tbody><tr class="perf-total"><td></td><td data-label="Курьер"><b>Итого</b></td><td></td><td data-label="Заказов" class="num"><b>${perfNum(n)}</b> <span class="muted">(F ${perfNum(nc)} · J ${perfNum(no)})</span></td><td data-label="Сумма" class="num"><b>${perfMoney(s)}</b></td></tr>
    ${rows.length?rows.map(tr).join(''):'<tr><td colspan="5" class="empty">Оплаченных заказов за период нет</td></tr>'}</tbody></table></div></details>`;
}
/* ВЫПЛАТЫ ЗП ЧЕРЕЗ ДДС (просьба владельца 18.12.2026): проводки расхода статьи с «сотрудником» (need_staff)
   за период «Результативности» по дате проводки (perf_fin_salary). Если они есть — сумма строки сотрудника
   берётся из них, начисление из «Прибыли» показывается рядом. Проводка ложится на строку той же должности,
   иначе — на самую крупную строку сотрудника; у кого строк нет — новая строка в отделе проводки. */
function perfDdsMerge(parts,rows){
  if(!rows.length)return parts;
  const norm=v=>String(v||'').trim().toLowerCase();
  const by={};parts.forEach(x=>{(by[x.r.profile_id]=by[x.r.profile_id]||[]).push(x);});
  const out=parts.slice();
  rows.forEach(d=>{const pid=d.staff_id,s=+d.s||0;if(!pid||!s)return;
    let list=by[pid];
    if(!list){const on=typeof profitDeptOn==='function'&&profitDeptOn();
      const pos=d.position||(typeof profitStaffPos==='function'?profitStaffPos(pid):'');
      const dept=on?(d.department_id||(typeof deptOfPos==='function'&&pos?deptOfPos(pid,pos):deptOf(pid))||''):'';
      const np={r:{profile_id:pid},dept,pos:[pos],sum:0,key:pos,kind:'',_ddsOnly:true};
      out.push(np);list=by[pid]=[np];}
    let t=d.position?list.find(x=>norm(x.key)===norm(d.position)||(x.pos||[]).some(p=>norm(p)===norm(d.position))):null;
    if(!t)t=list.slice().sort((a,b)=>(+b.sum||0)-(+a.sum||0))[0];
    if(t.dds==null){t.dds=0;t.ddsN=0;t.accr=+t.sum||0;}
    t.dds+=s;t.ddsN+=+d.n||0;if(!t.ddsLast||d.last>t.ddsLast)t.ddsLast=d.last;
    // у строки «только оклад» есть пара «только проценты» той же должности — ДДС заменяет обе
    list.forEach(y=>{if(y!==t&&y.dds==null&&y.key!=null&&norm(y.key)===norm(t.key)){y.dds=0;y.ddsN=0;y.accr=+y.sum||0;y._ddsPair=true;t.accr+=y.accr;}});
  });
  out.forEach(x=>{if(x.dds!=null)x.sum=x.dds;});
  return out;
}
function perfDdsSrc(x){
  if(x._ddsPair)return 'выплачено через ДДС — в строке этой же должности'+(x.accr?' · начислено '+perfMoney(x.accr):'');
  const dd=x.ddsLast?perfDdmm(x.ddsLast).slice(0,5):'';
  return 'выплачено через ДДС: проводок '+perfNum(x.ddsN)+(dd?', последняя '+dd:'')+' · начислено '+(x.accr?perfMoney(x.accr):'нет');
}
// курьеры (по номеру курьера), чья ЗП за период пришла из ДДС — в блоке «за оплаченные заказы» не считаем второй раз
function perfDdsCouriers(parts){const set=new Set();
  parts.forEach(x=>{if(x.dds==null)return;const p=(S.profiles||[]).find(y=>y.id===x.r.profile_id);
    if(p&&p.courier_no!=null&&p.courier_no!=='')set.add(String(+p.courier_no||p.courier_no));});
  return set;}
function perfSalHtml(k){
  const mon=perfSalMonth(),lbl=perfMonLabel(mon);
  if(!perfSalEnsure())return `<div class="panel"><div class="empty">Загружаем зарплаты за ${esc(lbl)}…</div></div>`;
  if(profitSalErr)return `<div class="panel"><div class="empty">Зарплаты не загрузились: ${esc(profitSalErr)}</div></div>`;
  const dc=k?perfDdsCache[k]:null,dok=!!(dc&&dc.data&&!dc.err);
  const parts=perfDdsMerge(profitPartsAll(),dok?(dc.data.rows||[]):[]).filter(x=>+x.sum);
  const ddsCour=perfDdsCouriers(parts);
  const by={};parts.forEach(x=>{const d=x.dept||'';(by[d]=by[d]||[]).push(x);});
  const keys=profitDeptKeysOf(Object.keys(by));
  let tot=0;const ppl=new Set();parts.forEach(x=>{tot+=+x.sum||0;ppl.add(x.r.profile_id);});
  const tag=k=>k==='base'?' <span class="muted">· оклад</span>':k==='pct'?' <span class="muted">· проценты</span>':'';
  const dept=d=>{
    const list=by[d].slice().sort((a,b)=>(+b.sum||0)-(+a.sum||0));
    let s=0;const pp=new Set();list.forEach(x=>{s+=+x.sum||0;pp.add(x.r.profile_id);});
    const key='sal:'+(d||'-');
    const row=(x,i)=>`<tr><td data-label="№" class="num muted">${i+1}</td><td data-label="Сотрудник"><a href="#" class="perf-staff" data-pstaff="${esc(x.r.profile_id||'')}" title="Открыть карточку сотрудника">${esc(profitStaffName(x.r.profile_id))}</a></td>
      <td data-label="Должность">${esc((x.pos||[]).filter(Boolean).join(', ')||'—')}${tag(x.kind)}</td>
      <td data-label="Откуда" class="muted">${x.dds!=null?perfDdsSrc(x):esc(profitPartSrc(x)||'')}</td><td data-label="Сумма" class="num">${perfMoney(+x.sum||0)}${x.dds!=null?' <span class="perf-dds" title="Сумма из «Движения денежных средств»">ДДС</span>':''}</td></tr>`;
    let rows;
    // склад — по городам из карточки сотрудника (просьба владельца 13.12.2026)
    if(/склад/i.test(profitDeptLabel(d))){
      const bc={};list.forEach(x=>{const c=profitStaffCityId(x.r.profile_id);(bc[c]=bc[c]||[]).push(x);});
      const cn=c=>c?profitCityName(c):'Город не указан';
      const cs=Object.keys(bc).map(c=>{let cs=0;const cp=new Set();bc[c].forEach(x=>{cs+=+x.sum||0;cp.add(x.r.profile_id);});return {c,s:cs,n:cp.size};})
        .sort((a,b)=>(!a.c)-(!b.c)||b.s-a.s);
      rows=cs.map(g=>`<tr class="perf-city"><td></td><td data-label="Город" colspan="3"><b>${esc(cn(g.c))}</b> <span class="muted">· сотрудников ${perfNum(g.n)}${s?' · '+Math.round(g.s*100/s)+' %':''}</span></td>
        <td data-label="Сумма" class="num"><b>${perfMoney(g.s)}</b></td></tr>`+bc[g.c].map(row).join('')).join('');
    }else rows=list.map(row).join('');
    return `<details class="panel perf-pd" data-pp="${esc(key)}"${perfPartOpen[key]?' open':''}><summary class="perf-ph">
      <span class="perf-pt">${esc(profitDeptLabel(d))}</span><span class="perf-pm">${perfMoney(s)}</span>
      <span class="muted">· сотрудников ${perfNum(pp.size)}${tot?' · '+Math.round(s*100/tot)+' %':''}</span></summary>
      <div class="table-scroll"><table class="resp-table perf-table">
      <thead><tr><th>№</th><th>Сотрудник</th><th>Должность</th><th>Откуда</th><th>Сумма</th></tr></thead>
      <tbody><tr class="perf-total"><td></td><td data-label="Сотрудник"><b>Итого</b></td><td></td><td></td><td data-label="Сумма" class="num"><b>${perfMoney(s)}</b></td></tr>
      ${rows}</tbody></table></div></details>`;
  };
  // курьеры за оплаченные заказы входят в общую сумму (просьба владельца 13.12.2026)
  const cc=k?perfCpayCache[k]:null;let csum=0;const cok=!!(cc&&cc.data&&!cc.err);
  if(cok)((cc.data.rows)||[]).forEach(r=>{if(!ddsCour.has(String(r.no)))csum+=+r.sum||0;});
  perfSalLast[k]={sum:tot+csum,ppl:ppl.size,ready:cok};
  const head=`<div class="panel perf-salhead" id="perfSalHead"><div class="perf-ph" data-pk="sal"><span class="perf-pt">Зарплаты по отделам</span><span class="perf-pm">${perfMoney(tot+csum)}</span>
    <span class="muted">· ${esc(lbl)} · сотрудников ${perfNum(ppl.size)} · отделов ${perfNum(keys.length)}${cok?` · отделы ${perfMoney(tot)} + курьеры за заказы ${perfMoney(csum)}`:(cc&&cc.err?' · курьеры за заказы не загрузились':' · курьеры за заказы загружаются…')}${perfRange?' · начисления — по месяцу даты «с»':''}${dok?'':(dc&&dc.err?' · выплаты ДДС не загрузились':' · выплаты ДДС загружаются…')}</span></div>
    <div class="muted" style="margin:4px 0 0">Если сотруднику за период выплачена ЗП через «Движение денежных средств» (статья «Зарплата» с сотрудником), сумма берётся оттуда — пометка «ДДС», рядом начислено. Остальным — начисление из «Прибыли».</div>
    ${keys.length?'':'<div class="empty">Зарплата за этот месяц не записана</div>'}</div>`;
  const cpay=perfCpayHtml(k,ddsCour);let put=false;
  const body=keys.map(d=>{const h=dept(d);if(!put&&/склад/i.test(profitDeptLabel(d))){put=true;return cpay+h;}return h;}).join('');
  return `<div class="perf-sal">${head}${put?'':cpay}${body}</div>`;
}

function perfPartsHtml(m){
  const c=perfPartCache[m];const lbl=perfLbl(m);
  const wrap=inner=>`<div class="perf-parts">${inner}</div>`;
  if(!c)return wrap(`<div class="panel"><div class="empty">Загружаем партнёров за ${lbl}…</div></div>`);
  if(c.err)return wrap(`<div class="panel"><div class="empty">Партнёры не загрузились: ${esc(c.err)}</div></div>`);
  // withType — объединённая таблица: колонка «Тип» (Jyldam / Барахолка / Fullfilment); свёрнута по умолчанию
  const one=(key,title,list,note,withType)=>{
    list=(Array.isArray(list)?list:[]).slice().sort((a,b)=>(+b.s||0)-(+a.s||0)||(+b.n||0)-(+a.n||0));
    const isOpen=!!perfPartOpen[key]; // все свёрнуты по умолчанию (13.12.2026)
    const tcell=x=>withType?`<td data-label="Тип"><span class="perf-type perf-type-${x.t}">${x.tl}</span></td>`:'';
    const cols=withType?6:5;
    let n=0,s=0,mx=0;list.forEach(x=>{n+=+x.n||0;s+=+x.s||0;mx=Math.max(mx,+x.s||0);});
    const avg=(n,s)=>n?perfMoney(Math.round(s/n)):'—';
    const rows=list.map((x,i)=>`<tr><td data-label="№" class="num muted">${i+1}</td><td data-label="Партнёр">${esc(x.p||'—')}</td>${tcell(x)}<td data-label="Заказов" class="num">${perfNum(+x.n||0)}</td>
      <td data-label="Тариф" class="num">${avg(+x.n||0,+x.s||0)}</td><td data-label="Сумма" class="num perf-bar" style="--w:${mx?Math.max(1,Math.round((+x.s||0)/mx*100)):0}%">${perfMoney(+x.s||0)}</td></tr>`).join('');
    return `<details class="panel perf-pd" data-pp="${key}"${isOpen?' open':''}><summary class="perf-ph">
      <span class="perf-pt">${title}</span>
      <span class="perf-pm">${perfMoney(s)}</span><span class="muted"><b>${perfNum(n)}</b> заказов · тариф ${avg(n,s)} · партнёров ${perfNum(list.length)}${note?' · '+note:''}</span></summary>
      <div class="table-scroll"><table class="resp-table perf-table">
      <thead><tr><th>№</th><th>Партнёр</th>${withType?'<th>Тип</th>':''}<th>Заказов</th><th>Тариф</th><th>Сумма</th></tr></thead>
      <tbody><tr class="perf-total"><td></td><td data-label="Партнёр"><b>Итого</b></td>${withType?'<td></td>':''}<td data-label="Заказов" class="num"><b>${perfNum(n)}</b></td>
      <td data-label="Тариф" class="num"><b>${avg(n,s)}</b></td><td data-label="Сумма" class="num"><b>${perfMoney(s)}</b></td></tr>
      ${rows||`<tr><td colspan="${cols}" class="empty">Заказов нет</td></tr>`}</tbody></table></div></details>`;
  };
  const d=c.data||{};
  const tag=(list,t,tl)=>(Array.isArray(list)?list:[]).map(x=>Object.assign({},x,{t,tl}));
  const all=[...tag(d.j,'j','Jyldam'),...tag(d.b,'b','Барахолка'),...tag(d.f,'f','Fullfilment')];
  return wrap(one('all','Все партнёры',all,'Jyldam, Барахолка и Fullfilment вместе',true)
    +one('j','Jyldam',d.j)+one('b','Барахолка',d.b)+one('f','Fullfilment',d.f,'сумма по тарифу доставки'));
}

/* Фильтр над первой таблицей: период «с — по» и кнопки «Этот месяц», «Прошлый месяц» (13.12.2026) */
function perfFilterHtml(m,cur){
  const today=typeof localToday==='function'?localToday():new Date().toISOString().slice(0,10);
  const f=perfRange?perfRange.from:m+'-01';
  const lastDay=d=>{const[y,mo]=d.split('-').map(Number);return new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10);};
  let t=perfRange?perfRange.to:lastDay(m+'-01');if(t>today)t=today;
  const prev=perfShift(cur,-1);
  const isCur=!perfRange&&m===cur,isPrev=!perfRange&&m===prev;
  return `<div class="perf-flt">
    <label>с <input type="date" id="perfFrom" value="${f}" max="${today}"></label>
    <label>по <input type="date" id="perfTo" value="${t}" max="${today}"></label>
    <button type="button" class="btn ${isCur?'':'ghost'} sm" id="perfThisM">Этот месяц</button>
    <button type="button" class="btn ${isPrev?'':'ghost'} sm" id="perfPrevM">Прошлый месяц</button>
    ${perfRange?'<span class="muted">период: '+perfLbl(perfKey())+'</span>':''}
  </div>`;
}
function perfFilterBind(m,cur){
  const fi=$('perfFrom'),ti=$('perfTo');
  const apply=()=>{
    if(!fi||!ti)return;let f=fi.value,t=ti.value;
    if(!f||!t)return;if(t<f){const x=f;f=t;t=x;}
    // ровно календарный месяц целиком — обычный режим месяца
    const lastDay=d=>{const[y,mo]=d.split('-').map(Number);return new Date(Date.UTC(y,mo,0)).toISOString().slice(0,10);};
    const today=typeof localToday==='function'?localToday():new Date().toISOString().slice(0,10);
    if(f.slice(8)==='01'&&f.slice(0,7)===t.slice(0,7)&&(t===lastDay(f)||(f.slice(0,7)===cur&&t===today))){perfRange=null;perfMonth=f.slice(0,7);}
    else perfRange={from:f,to:t};
    renderPerf();
  };
  if(fi)fi.onchange=apply;if(ti)ti.onchange=apply;
  const b1=$('perfThisM');if(b1)b1.onclick=()=>{perfRange=null;perfMonth=cur;renderPerf();};
  const b2=$('perfPrevM');if(b2)b2.onclick=()=>{perfRange=null;perfMonth=perfShift(cur,-1);renderPerf();};
}

/* Клик по ФИО в «Зарплатах по отделам» — карточка сотрудника. staffModal ищет его в S.profiles,
   а он загружен только у того, кто открывал «Сотрудников»: если нет — дочитываем. */
async function perfOpenStaff(id){
  if(!id)return;
  if(!(S.profiles||[]).some(x=>x.id===id)){
    try{const{data,error}=await sb.from('profiles').select('*').order('full_name');if(error)throw error;S.profiles=data||[];}
    catch(e){toast('Не удалось загрузить сотрудников: '+(e.message||e));return;}
  }
  if(!(S.profiles||[]).some(x=>x.id===id)){toast('Сотрудник не найден');return;}
  staffModal(id);
}
