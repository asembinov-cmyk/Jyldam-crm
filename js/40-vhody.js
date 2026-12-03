/* ВХОДЫ СОТРУДНИКОВ — «Настройки» → «Люди» → «Входы сотрудников» (просьба владельца 03.12.2026:
   «пусть показывает IP, с какой страны, города заходили в сайт, во сколько, какой аккаунт»).

   Откуда данные (db/106):
   • вход записывает функция базы login_note — её зовёт CRM при входе паролем ('login') и при
     каждом открытии CRM с уже выполненным входом ('open', не чаще раза в полчаса с одного адреса).
     IP и страну база берёт из заголовков самого запроса, браузер их не присылает и подделать
     не может;
   • строки вида 'session' — прежние входы, перенесённые один раз из сессий Supabase;
   • ГОРОДА в заголовках нет. Его определяет по IP браузер администратора на этом экране
     (сервис ipwho.is: туда уходит только IP-адрес, без имён) и кладёт в базу — второй раз
     тот же адрес не спрашивается.

   Город по IP — это город провайдера, а не адрес человека: точного адреса по IP не бывает,
   у мобильного интернета город часто показывается другой (Алматы вместо Астаны).

   Таблицы закрыты от браузера; читает только администратор функцией login_events_list. */
const LGN_PAGE=100;
const LGN_GEO_PER_RUN=45;          // столько адресов определяем за один заход — сервис бесплатный
let lgnRows=[],lgnTotal=0,lgnErr='',lgnBusy=false,lgnUsers=null;
let lgnF={days:7,user:'',q:'',foreign:false};
let lgnGeoRun=false,lgnGeoFail=0;

// запись своего входа — зовётся из doLogin и enterApp (js/02); тихо, вход от неё не зависит
async function loginNote(kind){
  try{await sb.rpc('login_note',{p_kind:kind==='login'?'login':'open'});}catch(e){}
}

function lgnFromIso(){
  if(!lgnF.days)return null;
  const d=new Date(typeof nowMs==='function'?nowMs():Date.now());
  d.setHours(0,0,0,0);d.setDate(d.getDate()-(lgnF.days-1));
  return d.toISOString();
}
async function lgnLoad(append){
  if(lgnBusy)return;lgnBusy=true;lgnErr='';
  try{
    const {data,error}=await sb.rpc('login_events_list',{p_from:lgnFromIso(),p_to:null,p_user:lgnF.user||null,
      p_q:lgnF.q||null,p_limit:LGN_PAGE,p_offset:append?lgnRows.length:0});
    if(error)throw error;
    const rows=data||[];
    lgnRows=append?lgnRows.concat(rows):rows;
    lgnTotal=rows.length?+rows[0].total:(append?lgnTotal:0);
  }catch(e){lgnErr=dbErrText(e);if(!append){lgnRows=[];lgnTotal=0;}}
  lgnBusy=false;
}
async function lgnLoadUsers(){
  try{const {data,error}=await sb.rpc('login_events_users');if(error)throw error;lgnUsers=data||[];}
  catch(e){lgnUsers=[];}
}
// устройство и браузер по строке User-Agent — коротко, для человека
function lgnDevice(ua){
  ua=String(ua||'');if(!ua)return '—';
  const app=/JyldamApp/i.test(ua);
  let dev=/iPhone/i.test(ua)?'iPhone':/iPad/i.test(ua)?'iPad':/Android/i.test(ua)?'Android':/Windows/i.test(ua)?'Windows':/Macintosh|Mac OS X/i.test(ua)?'Mac':/Linux/i.test(ua)?'Linux':'';
  let br=/YaBrowser/i.test(ua)?'Яндекс':/Edg\//i.test(ua)?'Edge':/OPR\/|Opera/i.test(ua)?'Opera':/Firefox\//i.test(ua)?'Firefox':/CriOS|Chrome\//i.test(ua)?'Chrome':/Safari\//i.test(ua)?'Safari':'';
  if(app)br='приложение';
  else if(!br&&/iPhone|iPad/i.test(ua))br='приложение';      // окно WebKit без подписи Safari
  return [dev,br].filter(Boolean).join(' · ')||ua.slice(0,40);
}
const LGN_KIND={login:'Вход по паролю',open:'Открыл CRM',session:'Вход (из прежних сессий)'};
function lgnCountry(r){
  if(r.country)return r.country;
  if(r.country_code==='KZ')return 'Казахстан';
  return r.country_code||'';
}
const lgnForeign=r=>{const cc=String(r.country_code||'').toUpperCase();return !!cc&&cc!=='KZ';};
function lgnShown(){return lgnF.foreign?lgnRows.filter(lgnForeign):lgnRows;}

async function renderLoginEvents(){
  const box=$('dirContent');if(!box)return;
  if(!isAdmin()){
    box.innerHTML='<div class="panel"><div class="empty">Этот раздел виден только администратору.</div></div>';
    return;
  }
  box.innerHTML='<div class="panel"><div class="empty">Загружаем входы…</div></div>';
  await Promise.all([lgnLoad(false),lgnUsers===null?lgnLoadUsers():Promise.resolve()]);
  if(S.dir!=='logins'||!$('dirContent'))return;
  lgnDraw();
  lgnGeoFill();
}
function lgnDraw(){
  const box=$('dirContent');if(!box||S.dir!=='logins'||S.tab!=='settings')return;
  const rows=lgnShown();
  const noGeo=new Set(lgnRows.filter(r=>r.ip&&!r.geo_known).map(r=>r.ip)).size;
  const dayBtn=(d,t)=>`<button class="btn ghost sm${lgnF.days===d?' active':''}" data-lgnday="${d}">${t}</button>`;
  const uOpts=(lgnUsers||[]).map(u=>`<option value="${u.user_id}" ${lgnF.user===u.user_id?'selected':''}>${esc(u.user_name||'сотрудник')}</option>`).join('');
  const body=rows.map(r=>{
    const f=lgnForeign(r);
    const place=[r.city,r.region&&r.region!==r.city?r.region:''].filter(Boolean).join(', ');
    return `<tr class="${f?'lgn-foreign':''}">
      <td data-label="Когда" style="white-space:nowrap">${esc(fmtDateTime(r.at))}</td>
      <td data-label="Сотрудник"><b>${esc(r.user_name||'—')}</b><small class="cell-time">${esc([r.login,r.role_name].filter(Boolean).join(' · '))}</small></td>
      <td data-label="Что">${esc(LGN_KIND[r.kind]||r.kind||'')}</td>
      <td data-label="IP" style="white-space:nowrap">${r.ip?`<span class="id-copy">${esc(r.ip)}${typeof copyBtn==='function'?copyBtn(r.ip):''}</span>`:'—'}</td>
      <td data-label="Страна">${esc(lgnCountry(r))||'<span class="muted">—</span>'}</td>
      <td data-label="Город">${place?esc(place):(r.ip&&!r.geo_known?'<span class="muted">определяем…</span>':'<span class="muted">—</span>')}</td>
      <td data-label="Провайдер">${esc(r.org||'')||'<span class="muted">—</span>'}</td>
      <td data-label="Устройство" title="${esc(r.user_agent||'')}">${esc(lgnDevice(r.user_agent))}</td>
    </tr>`;}).join('');
  box.innerHTML=`<div class="panel">
    <div class="panel-head"><h2>Входы сотрудников</h2><span class="count">${lgnTotal}</span>
      <button class="btn ghost sm" id="lgnReload" style="margin-left:auto">🔄 Обновить</button></div>
    <div class="hint" style="padding:10px 16px 0">Кто, когда, с какого адреса и устройства заходил в CRM. Страну видит сама база по запросу сотрудника; город и провайдер определяются по IP — это город провайдера связи, а не адрес человека (у мобильного интернета он часто другой). Записи с 03.12.2026 полные; более ранние взяты из сохранившихся сессий.</div>
    <div class="filters" style="padding:12px 16px 4px;gap:8px;flex-wrap:wrap;align-items:center">
      ${dayBtn(1,'Сегодня')}${dayBtn(7,'7 дней')}${dayBtn(30,'30 дней')}${dayBtn(0,'Всё время')}
      <select id="lgnUser" style="max-width:240px"><option value="">Все сотрудники</option>${uOpts}</select>
      <input type="search" id="lgnQ" placeholder="IP, город, имя или логин" value="${esc(lgnF.q)}" style="max-width:240px">
      <label class="pom-paid" style="margin:0"><input type="checkbox" id="lgnForeign" ${lgnF.foreign?'checked':''}> только не из Казахстана</label>
    </div>
    ${lgnErr?`<div class="empty" style="color:var(--rust)">Не удалось прочитать входы: ${esc(lgnErr)}</div>`:''}
    ${noGeo?`<div class="hint" id="lgnGeoBar" style="padding:4px 16px 8px">${lgnGeoRun?'Определяем города по IP…':`Город ещё не определён у адресов: ${noGeo}.`} ${lgnGeoRun?'':`<button class="btn ghost sm" id="lgnGeoBtn">Определить</button>`}${lgnGeoFail?` <span style="color:var(--rust)">Сервис определения города не ответил (${lgnGeoFail}).</span>`:''}</div>`:''}
    ${rows.length?`<div class="table-scroll"><table class="resp-table lgn-table"><thead><tr>
        <th>Когда</th><th>Сотрудник</th><th>Что</th><th>IP</th><th>Страна</th><th>Город</th><th>Провайдер</th><th>Устройство</th></tr></thead>
      <tbody>${body}</tbody></table></div>`
      :(lgnErr?'':`<div class="empty">${lgnF.foreign&&lgnRows.length?'Среди показанных входов нет входов не из Казахстана.':'За выбранный период входов нет.'}</div>`)}
    ${lgnRows.length<lgnTotal?`<div style="padding:12px 16px;text-align:center"><button class="btn ghost" id="lgnMore">Показать ещё (показано ${lgnRows.length} из ${lgnTotal})</button></div>`:''}
  </div>`;
  box.querySelectorAll('[data-lgnday]').forEach(b=>b.onclick=async()=>{lgnF.days=+b.dataset.lgnday;await lgnLoad(false);lgnDraw();lgnGeoFill();});
  $('lgnUser').onchange=async e=>{lgnF.user=e.target.value;await lgnLoad(false);lgnDraw();lgnGeoFill();};
  const q=$('lgnQ');
  const runQ=async()=>{const v=q.value.trim();if(v===lgnF.q)return;lgnF.q=v;await lgnLoad(false);lgnDraw();lgnGeoFill();const n=$('lgnQ');if(n){n.focus();n.setSelectionRange(n.value.length,n.value.length);}};
  q.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();runQ();}};
  q.onchange=runQ;
  $('lgnForeign').onchange=e=>{lgnF.foreign=e.target.checked;lgnDraw();};
  $('lgnReload').onclick=async()=>{await Promise.all([lgnLoad(false),lgnLoadUsers()]);lgnDraw();lgnGeoFill();};
  if($('lgnMore'))$('lgnMore').onclick=async()=>{await lgnLoad(true);lgnDraw();lgnGeoFill();};
  if($('lgnGeoBtn'))$('lgnGeoBtn').onclick=()=>{lgnGeoFail=0;lgnGeoFill(true);};
}

/* ГОРОД ПО IP. Спрашиваем только адреса, которых ещё нет в базе, по одному, с паузой: сервис
   бесплатный и на частые запросы отвечает отказом. Ответ кладём в ip_geo — в следующий раз
   этот адрес не спрашивается ни у кого. Частные адреса (10.x, 192.168.x) не спрашиваем вовсе. */
const lgnPrivateIp=ip=>/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1$|f[cd])/i.test(ip);
async function lgnGeoOne(ip){
  const ctl=new AbortController();const t=setTimeout(()=>ctl.abort(),8000);
  try{
    const r=await fetch('https://ipwho.is/'+encodeURIComponent(ip)+'?lang=ru&fields=success,country,country_code,region,city,connection',{signal:ctl.signal});
    const j=await r.json();
    if(!j||j.success===false)return {ip,country:'',country_code:'',region:'',city:'',org:''};   // адрес сервису неизвестен — запомним пустым
    return {ip,country:j.country||'',country_code:j.country_code||'',region:j.region||'',city:j.city||'',
      org:(j.connection&&(j.connection.isp||j.connection.org))||''};
  }catch(e){return null;}
  finally{clearTimeout(t);}
}
async function lgnGeoFill(manual){
  if(lgnGeoRun||!isAdmin())return;
  if(lgnGeoFail>=3&&!manual)return;                  // сервис молчит — не долбимся, есть кнопка
  const ips=[...new Set(lgnRows.filter(r=>r.ip&&!r.geo_known).map(r=>r.ip))];
  if(!ips.length)return;
  lgnGeoRun=true;lgnDraw();
  const got=[];let fails=0;
  for(const ip of ips.slice(0,LGN_GEO_PER_RUN)){
    if(S.dir!=='logins'||S.tab!=='settings')break;     // ушли с экрана — не продолжаем
    if(lgnPrivateIp(ip)){got.push({ip,country:'',country_code:'',region:'',city:'локальная сеть',org:''});continue;}
    const g=await lgnGeoOne(ip);
    if(g)got.push(g);else if(++fails>=3)break;
    await new Promise(r=>setTimeout(r,180));
  }
  if(got.length){
    try{
      const {error}=await sb.rpc('login_geo_put',{p_rows:got});
      if(!error){
        const m=new Map(got.map(g=>[g.ip,g]));
        lgnRows.forEach(r=>{const g=m.get(r.ip);if(!g)return;r.geo_known=true;r.country=g.country;r.region=g.region;r.city=g.city;r.org=g.org;if(!r.country_code)r.country_code=g.country_code;});
      }
    }catch(e){}
  }
  lgnGeoFail=fails>=3?lgnGeoFail+1:0;
  lgnGeoRun=false;
  lgnDraw();
  // остались неопределённые и сервис отвечает — продолжаем следующей пачкой
  if(!fails&&got.length&&lgnRows.some(r=>r.ip&&!r.geo_known)&&S.dir==='logins')setTimeout(()=>lgnGeoFill(),600);
}
