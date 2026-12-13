/* ===================== «РЕЗУЛЬТАТИВНОСТЬ» (13.12.2026) =====================
   Только администратору, первым пунктом меню. Месяц по дням: сверху «Итого за месяц», дальше дни,
   свежий сверху. Созданные заказы Jyldam (без Барахолки) и Барахолки — отдельными столбцами
   (решение владельца: Барахолка вместо Fullfilment). День — дата СОЗДАНИЯ по Астане (UTC+5).
   Деньги — сумма заказа (order_sum, иначе cost), у «оплачено отправителем» — цена доставки
   (order_sum_orig). Считает функция базы perf_daily; запасной путь — браузер (perfLoadLocal). */
let perfMonth=null;          // 'ГГГГ-ММ'
const perfCache={};          // месяц -> {at, days:{d:{jn,js,fn,fs}}, err}
let perfBusy=null;
const perfPartCache={};      // месяц -> {at, data:{j,b,f}, err}
let perfPartBusy=null;
const perfPartOpen={};       // какие таблицы партнёров раскрыты (память вкладки)

function perfCan(){return typeof isAdmin==='function'&&isAdmin();}
function perfDay(ts){return ts?new Date(Date.parse(ts)+5*3600e3).toISOString().slice(0,10):'';}
function perfCurMonth(){const t=typeof localToday==='function'?localToday():new Date().toISOString().slice(0,10);return t.slice(0,7);}
function perfShift(m,k){let[y,mo]=m.split('-').map(Number);mo+=k;while(mo<1){mo+=12;y--;}while(mo>12){mo-=12;y++;}return y+'-'+String(mo).padStart(2,'0');}
const PERF_MON=['январь','февраль','март','апрель','май','июнь','июль','август','сентябрь','октябрь','ноябрь','декабрь'];
function perfMonLabel(m){const[y,mo]=m.split('-');return PERF_MON[+mo-1]+' '+y;}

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

async function perfLoad(m){
  // считает база (perf_daily, только администратору); не вышло — считаем в браузере
  try{
    const {data,error}=await sb.rpc('perf_daily',{p_month:m});
    if(!error&&data&&Array.isArray(data.days)){
      const days={};data.days.forEach(x=>{days[x.d]={jn:+x.jn||0,js:+x.js||0,bn:+x.bn||0,bs:+x.bs||0,fn:+x.fn||0,fs:+x.fs||0};});return days;}
  }catch(e){}
  return perfLoadLocal(m);
}
async function perfLoadLocal(m){
  const from=m+'-01T00:00:00+05:00',to=perfShift(m,1)+'-01T00:00:00+05:00';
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
  const m=perfMonth,c=perfCache[m];
  const fresh=c&&!c.err&&(Date.now()-c.at<120000);
  if(!fresh&&perfBusy!==m){
    perfBusy=m;
    perfLoad(m).then(days=>{perfCache[m]={at:Date.now(),days};})
      .catch(e=>{perfCache[m]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfBusy=null;if(S.tab==='perf')renderPerf();});
  }
  const pc=perfPartCache[m];
  if(!(pc&&!pc.err&&(Date.now()-pc.at<120000))&&perfPartBusy!==m){
    perfPartBusy=m;
    sb.rpc('perf_partners',{p_month:m}).then(({data,error})=>{
      if(error)throw error;perfPartCache[m]={at:Date.now(),data:data||{}};})
      .catch(e=>{perfPartCache[m]={at:Date.now(),err:(e&&e.message)||String(e)};})
      .finally(()=>{perfPartBusy=null;if(S.tab==='perf'&&perfMonth===m)renderPerf();});
  }
  const cur=perfCurMonth();
  const nav=`<button type="button" class="btn ghost sm" id="perfPrev">‹ ${perfMonLabel(perfShift(m,-1))}</button>
    <b style="margin:0 8px">${perfMonLabel(m)}</b>
    ${m<cur?`<button type="button" class="btn ghost sm" id="perfNext">${perfMonLabel(perfShift(m,1))} ›</button>`:''}
    <button type="button" class="btn ghost sm" id="perfReload">⟳ Обновить</button>`;
  let body,tot={jn:0,js:0,bn:0,bs:0,fn:0,fs:0};
  if(c&&c.err){body=`<div class="empty">Не удалось загрузить: ${esc(c.err)}</div>`;}
  else if(!c){body=`<div class="empty">Загружаем заказы за ${perfMonLabel(m)}…</div>`;}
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
    body=`<div class="table-scroll"><table class="resp-table perf-table">
      <thead><tr><th rowspan="2">Дата</th><th colspan="2">Всего</th><th colspan="2">Jyldam + Барахолка</th><th colspan="2">Jyldam</th><th colspan="2">Барахолка</th><th colspan="2">Fullfilment</th></tr>
      <tr><th>Заказов</th><th>Сумма</th><th>Заказов</th><th>Сумма</th><th>Заказов</th><th>Сумма</th><th>Заказов</th><th>Сумма</th><th>Заказов</th><th>Сумма</th></tr></thead>
      <tbody>${row('<b>Итого за месяц</b>',tot,'perf-total')}${ds.length?ds.map(d=>row(dname(d),c.days[d])).join(''):'<tr><td colspan="11" class="empty">Заказов за месяц нет</td></tr>'}</tbody>
    </table></div>`;
  }
  main.innerHTML=moduleHead({title:'Результативность',sub:'Созданные заказы по дням · Jyldam без Барахолки · Барахолка отдельно · Fullfilment — по тарифу доставки партнёра',
    actions:nav,
    hero:c&&!c.err?{k:'Итого за '+perfMonLabel(m),v:perfMoney(tot.js+tot.bs+tot.fs)}:null,
    stats:c&&!c.err?[{v:perfNum(tot.jn+tot.bn+tot.fn),k:'заказов'},{v:perfMoney(tot.js),k:'Jyldam · '+perfNum(tot.jn)+' зак.'},{v:perfMoney(tot.bs),k:'Барахолка · '+perfNum(tot.bn)+' зак.'},{v:perfMoney(tot.fs),k:'Fullfilment · '+perfNum(tot.fn)+' зак.'}]:[]})
    +`<div class="panel">${body}</div>`+perfPartsHtml(m);
  const on=(id,f)=>{const b=$(id);if(b)b.onclick=f;};
  on('perfPrev',()=>{perfMonth=perfShift(m,-1);renderPerf();});
  on('perfNext',()=>{perfMonth=perfShift(m,1);renderPerf();});
  document.querySelectorAll('details.perf-pd').forEach(el=>el.addEventListener('toggle',()=>{perfPartOpen[el.dataset.pp]=el.open;}));
  on('perfReload',()=>{delete perfCache[m];delete perfPartCache[m];renderPerf();});
}

/* Три таблицы по партнёрам под основной (perf_partners, только администратору):
   партнёр · заказов · средний тариф (сумма ÷ заказов) · сумма. Fullfilment — сумма по тарифу доставки. */
function perfPartsHtml(m){
  const c=perfPartCache[m];
  const wrap=inner=>`<div class="perf-parts">${inner}</div>`;
  if(!c)return wrap(`<div class="panel"><div class="empty">Загружаем партнёров за ${perfMonLabel(m)}…</div></div>`);
  if(c.err)return wrap(`<div class="panel"><div class="empty">Партнёры не загрузились: ${esc(c.err)}</div></div>`);
  const one=(key,title,list,note)=>{
    list=(Array.isArray(list)?list:[]).slice().sort((a,b)=>(+b.s||0)-(+a.s||0)||(+b.n||0)-(+a.n||0));
    let n=0,s=0;list.forEach(x=>{n+=+x.n||0;s+=+x.s||0;});
    const avg=(n,s)=>n?perfMoney(Math.round(s/n)):'—';
    const rows=list.map((x,i)=>`<tr><td data-label="№" class="num muted">${i+1}</td><td data-label="Партнёр">${esc(x.p||'—')}</td><td data-label="Заказов" class="num">${perfNum(+x.n||0)}</td>
      <td data-label="Тариф" class="num">${avg(+x.n||0,+x.s||0)}</td><td data-label="Сумма" class="num">${perfMoney(+x.s||0)}</td></tr>`).join('');
    return `<details class="panel perf-pd" data-pp="${key}"${perfPartOpen[key]?' open':''}><summary class="perf-ph">
      <span class="perf-pt">${title}</span><span class="perf-big">${perfNum(n)}</span><span class="muted">заказов</span>
      <span class="perf-pm">${perfMoney(s)}</span><span class="muted">· тариф ${avg(n,s)} · партнёров ${perfNum(list.length)}${note?' · '+note:''}</span></summary>
      <div class="table-scroll"><table class="resp-table perf-table">
      <thead><tr><th>№</th><th>Партнёр</th><th>Заказов</th><th>Тариф</th><th>Сумма</th></tr></thead>
      <tbody><tr class="perf-total"><td></td><td data-label="Партнёр"><b>Итого</b></td><td data-label="Заказов" class="num"><b>${perfNum(n)}</b></td>
      <td data-label="Тариф" class="num"><b>${avg(n,s)}</b></td><td data-label="Сумма" class="num"><b>${perfMoney(s)}</b></td></tr>
      ${rows||'<tr><td colspan="5" class="empty">Заказов нет</td></tr>'}</tbody></table></div></details>`;
  };
  const d=c.data||{};
  return wrap(one('j','Jyldam',d.j)+one('b','Барахолка',d.b)+one('f','Fullfilment',d.f,'сумма по тарифу доставки'));
}
