/* ================= СОФТФОН: звонки прямо в CRM =================
   Кнопка телефона в правом нижнем углу — у тех, кто заведён во вкладке «Операторы»
   раздела «Телефония» и у кого включено «Принимает звонки в CRM».

   КАК ЭТО УСТРОЕНО. Голос идёт из браузера на свою АТС (ats.jyldam-crm.kz) по WebRTC.
   Данные внутреннего номера CRM просит у МОСТА на том же сервере, предъявляя токен входа:
   мост проверяет его у Supabase и смотрит tel_operators этим же токеном. В самой CRM
   пароля номера нет нигде — ни в коде, ни в базе, ни в localStorage; он живёт в памяти
   вкладки, пока человек на линии.

   БИБЛИОТЕКА JsSIP ГРУЗИТСЯ ЛЕНИВО — только когда оператор выходит на линию. В index.html
   её нет намеренно: это 240 КБ, а складу и курьерам они не нужны вовсе. Версия закреплена
   и сверяется по отпечатку (integrity): подменённый файл браузер просто не выполнит.

   БЕЗ ОПЕРАТОРА СВЯЗИ звонить можно только внутри: коллеге по его номеру, 600 — проверка
   звука, 601 — точное время. Наружу АТС ответит отказом, пока не подключён транк. */

const SF_BRIDGE  = 'https://ats.jyldam-crm.kz';
const SF_LIB     = 'https://cdnjs.cloudflare.com/ajax/libs/jssip/3.12.0/jssip.min.js';
const SF_LIB_SRI = 'sha384-1P/fuQbgbz98q82MgmDK/GNKqtF5Oq2T7xE3e7T3wJwcNFpQGILcaDpJuTgHrDCt';
const SF_AUTO_KEY= 'sfOnline';   // «был на линии» — чтобы после перезагрузки страницы вернуться самому

let sfOp=null;        // строка tel_operators текущего сотрудника
let sfUA=null;
let sfState='off';    // off | connecting | online | error
let sfErr='';
let sfDomain='';
let sfSession=null;
let sfCall='';        // '' | in | out | talk
let sfPeer='';        // с кем разговор — как показать
let sfNote='';        // чем закончился прошлый звонок
let sfOpen=false;
let sfMuted=false;
let sfKeys=false;     // показана ли клавиатура тонового набора
let sfNum='';         // что набрано в поле
let sfStart=0;
let sfTimer=null;
let sfAudioCtx=null;
let sfToneTimer=null;
let sfToneNodes=null;

function sfLsGet(k){try{return localStorage.getItem(k);}catch(e){return null;}}
function sfLsSet(k,v){try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v);}catch(e){}}

/* ---------- Запуск ---------- */

// Зовётся из enterApp после входа. Курьеру и складу кнопка не рисуется вовсе.
async function sfBoot(){
  // Заборщик без галочки через станцию не звонит. С галочкой «Звонки через приложение»
  // у него свой внутренний номер, и телефон CRM включается так же, как у доставщика.
  if(callPickupCourier()&&!sfCourierWanted())return;
  cbBoot();       // обратный звонок от права «Телефония» не зависит — он для курьеров
  // курьер с галочкой «Звонки через приложение»: телефон без панели, сам выходит на линию
  if(sfCourierWanted()){
    if(sfCourier&&sfUA)return;
    sfCourier=true;sfMount();
    if(sfIceBadAt)setTimeout(()=>sfIceProbe('вход'),2500);   // отметка «интернет-звонок не работает» с прошлой загрузки — проверяем, не прошло ли
    const r=document.getElementById('sfRoot');if(r)r.classList.add('sf-courier');
    sfNativeSend('callCaps');
    sfGoOnline();
    return;
  }
  // телефон CRM — по праву на «Звонки» или на «Отдел продаж» (12.12.2026: менеджеры звонят по анкетам)
  if(sfOp||!S.me||!(canMod('telephony')||canMod('sales')))return;
  try{
    const {data,error}=await sb.from('tel_operators').select('extension,webrtc_enabled').eq('user_id',S.me.id).maybeSingle();
    if(error||!data||!data.webrtc_enabled)return;
    sfOp=data;
  }catch(e){return;}
  sfMount();
  // Был на линии до перезагрузки — возвращаемся сами. Микрофон для этого не нужен:
  // его браузер спросит только при первом звонке.
  if(sfLsGet(SF_AUTO_KEY)==='1')sfGoOnline();
}

/* ЗВОНОК КУРЬЕРА ИЗ ПРИЛОЖЕНИЯ ЧЕРЕЗ ИНТЕРНЕТ (решение владельца 03.12.2026: «как в WhatsApp»).
   Курьеру по заказам с галочкой «Звонки через приложение» (profiles.app_calls, db/113) мост
   выдаёт свой внутренний номер — 2000 + номер курьера. Телефон у него работает БЕЗ ПАНЕЛИ:
   выходит на линию сам при входе, набирает не номер, а ЗАКАЗ (sfDialOrder), экран звонка рисует
   кабинет доставщика (js/41) — он следит за состоянием через window.sfHook.

   НОМЕР КЛИЕНТА В ТЕЛЕФОН НЕ ПОПАДАЕТ: станции уходит «o» + 1|2 + id заказа, какой номер набрать,
   она узнаёт у моста сама и проверяет, что заказ присвоен этому курьеру. Набрать с номера
   курьера что-либо другое станция не даёт (контекст from-couriers).

   ПОКА ЭТО ЗВОНОК ВНУТРИ СТРАНИЦЫ: он живёт, пока приложение на экране. Чтобы разговор шёл при
   погашенном экране и звук шёл в трубку, нужна сборка приложения с системным звонком (CallKit) —
   она сообщает о себе командой callCaps, см. sfNative. */
let sfCourier=false;
let sfProg=false;                 // станция ответила «вызываю» — у клиента звонит телефон
/* ЗВОНОК КУРЬЕРА «ВИСИТ» И НЕ УХОДИТ НА СТАНЦИЮ (жалоба владельца 05.12.2026: «у курьеров не
   звонится в приложении»). По журналу: пять попыток одного курьера по минуте каждая до станции
   не дошли вовсе — вызов застрял в самом телефоне ещё до отправки (телефон не отдал микрофон
   или не собрал сетевые адреса), а экран всё это время писал «Соединяем…». Теперь сторож
   следит, на каком шаге звонок: '' — ждём микрофон, 'mic' — микрофон есть, 'ice' — собираем
   адреса, 'sent' — вызов ушёл на станцию. Не сдвинулся за несколько секунд — sfStuck говорит
   экрану, что показать ('mic' — разрешите микрофон, 'net' — вызов не уходит), и в журнал моста
   идёт событие stuck с шагом. */
/* (12.12.2026) ИНТЕРНЕТ-ЗВОНОК НА ЭТОМ ТЕЛЕФОНЕ СЕЙЧАС НЕ РАБОТАЕТ — помним это и не заставляем
   курьера ждать впустую. Повод: iPhone курьера за день восемь раз подряд не выдал ни одного
   сетевого адреса (вызов с телефона не уходит вовсе), перезагрузка страницы не помогала; с того же
   телефона накануне всё звонило. Причина на стороне телефона, кодом не лечится, поэтому:
     · после такого сбоя ставим отметку (sfIceBad) — кабинет рисует «Позвонить» ссылкой обычного
       звонка через номер компании, без семи секунд ожидания;
     · отметку снимает ПРОБА (sfIceProbe): пустое соединение без микрофона — выдал телефон хоть
       один адрес или нет. Проба идёт при входе, при возврате в приложение и раз в минуту, пока
       отметка стоит. Сама проба отметку НЕ ставит (её ставит только настоящий сорвавшийся звонок) —
       иначе ложная тревога пробы увела бы на сим-карту тех, у кого звонок работает.
   Отметка переживает перезагрузку страницы (localStorage), но не дольше шести часов. */
const SF_ICE_KEY='sfIceBad',SF_ICE_MAX_MS=6*3600*1000;
let sfIceBadAt=0,sfIceProbing=false,sfIceT=null;
/* Проба, сделанная ПРЯМО ВО ВРЕМЯ сорвавшегося звонка, адреса получила — значит она на этом телефоне
   не показатель, и снимать по ней отметку нельзя (звонок опять зависнет на семь секунд, и так по
   кругу). Тогда отметку снимает срок: 15 минут. */
let sfIceNoTrust=false;
const SF_ICE_HOLD_MS=15*60*1000;
try{const v=+localStorage.getItem(SF_ICE_KEY)||0;if(v&&Date.now()-v<SF_ICE_MAX_MS)sfIceBadAt=v;else if(v)localStorage.removeItem(SF_ICE_KEY);}catch(e){}
function sfIceBad(){return sfCourier&&!!sfIceBadAt;}
function sfIceMark(bad,why){
  const was=!!sfIceBadAt;
  sfIceBadAt=bad?(sfIceBadAt||Date.now()):0;
  if(!bad)sfIceNoTrust=false;
  try{if(bad)localStorage.setItem(SF_ICE_KEY,String(sfIceBadAt));else localStorage.removeItem(SF_ICE_KEY);}catch(e){}
  clearTimeout(sfIceT);sfIceT=null;
  if(bad)sfIceT=setTimeout(()=>sfIceProbe('минута'),60000);
  if(was===bad)return;
  sfDiag('icebad',{bad,why:String(why||'')});
  if(typeof window.sfIceHook==='function'){try{window.sfIceHook(bad);}catch(e){}}
}
/* Проба: отдаёт телефон сетевые адреса или нет. Возвращает {ok, n, kinds, ms, end}. */
function sfIceProbe(why){
  if(!sfCourier||(sfSession&&why!=='сбой')||sfIceProbing||typeof RTCPeerConnection!=='function')return Promise.resolve(null);
  if(document.hidden&&why!=='сбой'){if(sfIceBadAt){clearTimeout(sfIceT);sfIceT=setTimeout(()=>sfIceProbe('минута'),60000);}return Promise.resolve(null);}
  sfIceProbing=true;
  return new Promise(res=>{
    let pc=null,done=false,n=0;const kinds={},t0=Date.now();
    const fin=end=>{
      if(done)return;done=true;sfIceProbing=false;
      try{if(pc){pc.onicecandidate=null;pc.onicegatheringstatechange=null;pc.close();}}catch(e){}
      const r={ok:n>0,n,kinds:Object.keys(kinds).map(k=>k+':'+kinds[k]).join(' '),ms:Date.now()-t0,end};
      // в журнал — пробы по поводу (сбой, отметка стоит, возврат), а не каждую удачную при входе
      if(sfIceBadAt||!r.ok||why==='сбой')sfDiag('probe',Object.assign({why:String(why||'')},r));
      if(why==='сбой'&&r.ok)sfIceNoTrust=true;
      if(sfIceBadAt&&!sfSession&&(sfIceNoTrust?Date.now()-sfIceBadAt>SF_ICE_HOLD_MS:r.ok))sfIceMark(false,sfIceNoTrust?'срок':'проба');
      else if(sfIceBadAt){clearTimeout(sfIceT);sfIceT=setTimeout(()=>sfIceProbe('минута'),60000);}
      res(r);
    };
    try{
      pc=new RTCPeerConnection(SF_PC_COURIER);
      pc.createDataChannel('p');
      pc.onicecandidate=e=>{
        const c=String((e&&e.candidate&&e.candidate.candidate)||'');
        if(!c)return;
        n++;const m=c.match(/ typ ([a-z]+)/);let k=m?m[1]:'?';if(k==='host'&&/\.local /.test(c))k='mdns';kinds[k]=(kinds[k]||0)+1;
        // одного адреса достаточно; ещё полсекунды ждём остальные — для журнала
        setTimeout(()=>fin('адрес'),500);
      };
      pc.onicegatheringstatechange=()=>{if(pc&&pc.iceGatheringState==='complete')setTimeout(()=>fin('сбор закончен'),50);};
      pc.createOffer().then(o=>pc.setLocalDescription(o)).catch(e=>fin('ошибка: '+String((e&&e.name)||e).slice(0,40)));
    }catch(e){fin('ошибка: '+String((e&&e.name)||e).slice(0,40));return;}
    setTimeout(()=>fin('время'),5000);
  });
}
let sfStuck='';
let sfStage='',sfWatchT=null;
function sfWatchCall(s){
  sfStuck='';sfStage='';clearTimeout(sfWatchT);
  const t0=Date.now();
  const hook=()=>{if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}};
  s.on('connecting',()=>{if(sfSession!==s)return;if(!sfStage)sfStage='mic';if(sfStuck==='mic'){sfStuck='';hook();}});
  // отказ микрофона: в журнал — и что ответил браузер, и состояние разрешения (denied — запрещён для сайта, prompt — вопрос закрыли)
  s.on('getusermediafailed',e=>{const err=String((e&&(e.name||e.message))||e||'').slice(0,80);const send=p=>sfDiag('micfail',{err,perm:p});
    try{navigator.permissions.query({name:'microphone'}).then(r=>send(r.state),()=>send(''));}catch(x){send('');}});
  // какие адреса отдал телефон: свои (host), скрытые именем (mdns), внешние через STUN (srflx)
  const cn={};
  const cands=()=>Object.keys(cn).map(k=>k+':'+cn[k]).join(' ');
  let rawN=0;
  try{if(s.connection)s.connection.addEventListener('icecandidate',e=>{if(e&&e.candidate&&e.candidate.candidate)rawN++;});}catch(e){}
  s.on('icecandidate',e=>{
    if(sfSession!==s)return;
    if(sfStage!=='sent')sfStage='ice';
    try{
      const c=String((e&&e.candidate&&e.candidate.candidate)||'');
      const m=c.match(/ typ ([a-z]+)/);let k=m?m[1]:'?';
      if(k==='host'&&/\.local /.test(c))k='mdns';
      if(/ [0-9a-f]*:[0-9a-f:]+ \d+ typ /i.test(c))k+='6';
      cn[k]=(cn[k]||0)+1;
    }catch(x){}
  });
  s.on('sending',()=>{if(sfSession!==s)return;sfStage='sent';sfDiag('sent',{ms:Date.now()-t0,cands:cands()});if(sfIceBadAt&&cands())sfIceMark(false,'звонок ушёл');if(sfStuck){sfStuck='';hook();}});
  /* (12.12.2026) ТРИ РАЗНЫХ СЛУЧАЯ, раньше два последних показывались одним «Звонок не уходит»:
       'ice'  — вызов НЕ ушёл с телефона: микрофон есть, а сетевых адресов телефон не выдал;
       'net'  — вызов ушёл, но станция не подтвердила приём (связь с телефонией оборвалась);
       'slow' — станция вызов ПРИНЯЛА и набирает клиента, а оператор связи 15 секунд не отвечает
                ни гудком, ни отказом (телефон клиента выключен или вне сети). Это не сбой:
                курьеры по подсказке клали трубку и звонили заново — по журналу станция в это
                время набирала клиента.
     Станция подтвердила приём — у сеанса статус 2 и выше (ответ 100 Trying). */
  const acked=()=>{try{return typeof s.status==='number'&&s.status>=2;}catch(e){return false;}};
  const check=async n=>{
    if(sfSession!==s||sfCall!=='out'||sfProg)return;
    let st='';
    if(!sfStage)st='mic';
    else if(sfStage!=='sent')st='ice';
    else if(n>=2)st=acked()?'slow':'net';
    if(st&&sfStuck!==st){
      sfStuck=st;
      let perm='';
      try{if(st==='mic'&&navigator.permissions&&navigator.permissions.query){const q=await navigator.permissions.query({name:'microphone'});perm=(q&&q.state)||'';}}catch(e){}
      let ice='';try{ice=String((s.connection&&s.connection.iceGatheringState)||'');}catch(e){}
      let ws='';try{ws=sfUA&&sfUA.isConnected()?'да':'нет';}catch(e){}
      let sip=-1;try{sip=typeof s.status==='number'?s.status:-1;}catch(e){}
      // что с соединением в момент сбоя: принято ли своё описание (sld), состояния, сколько адресов видел сам браузер (raw)
      let more={};
      try{const pc=s.connection;if(pc)more={sld:pc.localDescription&&pc.localDescription.type?'да':'нет',sig:String(pc.signalingState||''),ics:String(pc.iceConnectionState||''),raw:rawN,on:navigator.onLine?'да':'нет'};}catch(e){}
      sfDiag(st==='slow'?'slow':'stuck',Object.assign({stage:sfStage||'нет микрофона',kind:st,sip,ms:Date.now()-t0,perm,ice,ws,cands:cands(),md:!!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)},more));
      // телефон не выдал НИ ОДНОГО адреса — интернет-звонок на нём сейчас не работает: запоминаем (см. sfIceBad)
      if(st==='ice'&&!cands()&&!rawN){sfIceMark(true,'звонок');sfIceProbe('сбой');}
      if(sfSession===s&&sfCall==='out')hook();
    }
    if(n<4)sfWatchT=setTimeout(()=>check(n+1),8000);
  };
  sfWatchT=setTimeout(()=>check(1),7000);
}

/* СИСТЕМНЫЙ ЗВОНОК В ПРИЛОЖЕНИИ (CallKit). Сборка приложения, которая это умеет, отвечает на
   команду callCaps: window.jyNativeCall({caps:true}). Тогда страница сообщает приложению о
   начале, соединении и конце звонка (callStart / callConnected / callEnd), а приложение держит
   разговор при погашенном экране, ведёт звук в трубку и показывает системный экран звонка.
   Обратно приходят действия человека с системного экрана: {action:'end'} и {action:'mute',on}.
   В браузере и в сборке без этих команд ничего не происходит — звонок идёт внутри страницы. */
let sfNativeCalls=false;
/* Что из умений сборки включено. Системный звонок (CallKit) пока ВЫКЛЮЧЕН: неизвестно, не глушит
   ли он звук разговора, который ведёт окно WebKit, — это проверяется только на настоящем телефоне.
   Включить — поставить true; новая сборка для этого не нужна. Фон и датчик приближения работают
   и без него. */
const SF_NATIVE_CALLKIT=false;
let sfRoute=null;                 // куда идёт звук: {kind:'receiver'|'speaker'|'bluetooth'|'headphones'|…, speaker, ok}
let sfNativeInfo={build:'',picker:false};
function sfNativeSend(cmd,extra){
  try{window.webkit.messageHandlers.jyldam.postMessage(Object.assign({cmd},extra||{}));return true;}catch(e){return false;}
}
/* ДИАГНОСТИКА: короткие события звонка уходят на сервер телефонии (мост, /api/call/diag) и
   ложатся в его журнал. Как звук ведёт себя в телефоне — куда идёт, пережил ли разговор
   сворачивание приложения — иначе узнать неоткуда. Номеров клиентов в событиях нет. */
function sfDiag(ev,d,force){
  if(!sfCourier&&!force)return;
  (async()=>{
    try{
      const {data}=await sb.auth.getSession();
      const token=data&&data.session&&data.session.access_token;if(!token)return;
      fetch(SF_BRIDGE+'/api/call/diag',{method:'POST',keepalive:(ev==='end'||ev==='hidden'),headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({ev,d:Object.assign({t:Date.now()%1000000,native:sfNativeCalls?(sfNativeInfo.build||'да'):'нет',vis:document.hidden?'hidden':'visible'},d||{})})}).catch(()=>{});
    }catch(e){}
  })();
}
document.addEventListener('visibilitychange',()=>{if(sfCourier&&sfSession)sfDiag(document.hidden?'hidden':'visible',{call:sfCall,dur:sfCall==='talk'?sfDur():''});});
/* ЭКРАН НЕ ГАСНЕТ, ПОКА ИДЁТ ЗВОНОК КУРЬЕРА (08.12.2026). Жалоба курьеров: «чуть поговорил — отрубает».
   По журналу: через 10–25 секунд разговора страница уходила в фон (телефон сам гасил экран — его
   никто не трогает), и через несколько секунд звонок обрывался: в браузере и в сборках без фонового
   звука разговор живёт, только пока страница на экране. Держим экран включённым (Screen Wake Lock).
   Блокировка снимается сама, когда страница уходит в фон, — при возврате берём её заново. */
let sfWake=null;
async function sfWakeOn(){
  if(sfWake||!navigator.wakeLock||!navigator.wakeLock.request){if(!navigator.wakeLock)sfDiag('wake',{ok:false,why:'нет в браузере'});return;}
  try{
    const w=await navigator.wakeLock.request('screen');
    if(!sfSession){try{w.release();}catch(e){}return;}
    sfWake=w;w.addEventListener('release',()=>{if(sfWake===w)sfWake=null;});
    sfDiag('wake',{ok:true});
  }catch(e){sfDiag('wake',{ok:false,why:String((e&&e.name)||e).slice(0,40)});}
}
function sfWakeOff(){const w=sfWake;sfWake=null;if(w){try{w.release();}catch(e){}}}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&sfCourier&&sfSession&&!sfWake)sfWakeOn();});
let sfRouteStep=0;                // шаг автоматической попытки увести звук в трубку после соединения

/* ВЫВОД ЗВУКА ВЫБИРАЕТ СТРАНИЦА (03.12.2026). Первый живой звонок показал: разговор ведёт
   служебный процесс WebKit со своим звуковым сеансом (у приложения в это время категория
   SoloAmbient), поэтому команды приложения «в трубку» до него не доходят. Свежие iPhone отдают
   странице список устройств вывода (enumerateDevices → audiooutput) и умеют setSinkId — тогда
   трубку, громкую связь и гарнитуру переключает сама страница, без участия приложения.
   Где этого нет, остаётся прежний путь через приложение (callRoute). */
let sfSinks=[];                   // [{id,label,kind}] — что отдал телефон
let sfSinkWeb=false;              // звук переключает страница
let sfSilent=null;                // вторая дорожка потока: через неё же идёт гудок ожидания (см. sfEarlyAudio)
let sfSinkWant=null;              // куда человек (или автомат) хочет звук
let sfSinkReal='';                // куда звук идёт на самом деле — по отчёту приложения (сборка 1.2 (6))
let sfSinkFix=0,sfSinkBusy=false,sfSinkT=null,sfSinkAt=0;
let sfRingOn=false;               // гудок ожидания курьера идёт плеером sfRingEl, а не WebAudio
let sfSessType=false;             // вид звукового сеанса закрепили мы — после звонка вернуть «авто»
const SF_SINK_FIX_MAX=3;          // сколько раз подряд возвращаем звук на место, если телефон его увёл
const SF_SINK_SETTLE_MS=2200;     // телефон меняет выход примерно через 1,3 с после просьбы — раньше не судим
function sfSinkKind(label){
  const s=String(label||'').toLowerCase().trim();
  if(/airpods|bluetooth|beats|buds|carplay|гарнитур|блютуз/.test(s))return 'bluetooth';
  if(/headphone|headset|наушник/.test(s))return 'headphones';
  if(/speaker|громк|динамик/.test(s))return 'speaker';
  if(/receiver|earpiece|handset|при[её]мник|трубк|разговор/.test(s)||/^(iphone|телефон)$/.test(s))return 'receiver';
  return 'other';
}
async function sfSinksLoad(){
  const a=document.getElementById('sfAudio');
  const can=!!(a&&typeof a.setSinkId==='function');
  try{
    const list=await navigator.mediaDevices.enumerateDevices();
    sfSinks=list.filter(d=>d.kind==='audiooutput').map(d=>({id:d.deviceId,label:d.label||'',kind:sfSinkKind(d.label)}));
    // разговорный динамик не узнали по названию, но устройств два и одно из них — громкая связь
    if(!sfSinks.some(d=>d.kind==='receiver')){
      const rest=sfSinks.filter(d=>d.kind==='other'&&d.id&&d.id!=='default');
      if(rest.length===1&&sfSinks.some(d=>d.kind==='speaker'))rest[0].kind='receiver';
    }
    sfSinkWeb=can&&sfSinks.length>1;
    sfDiag('sinks',{n:sfSinks.length,labels:sfSinks.map(s=>s.label+'='+s.kind).join(' | ').slice(0,320),setSinkId:can,
      select:!!(navigator.mediaDevices&&navigator.mediaDevices.selectAudioOutput),asess:String((navigator.audioSession&&navigator.audioSession.type)||''),
      sink:a?String(a.sinkId||''):'',two:!!sfSilent});
  }catch(e){sfSinks=[];sfSinkWeb=false;sfDiag('sinks',{err:String((e&&e.message)||e).slice(0,140),setSinkId:can});}
}
/* ПРОСЬБА «ЗВУК ТУДА-ТО». Второй живой звонок (20:58) показал две вещи. Телефон сам возвращает
   громкую связь, когда на странице что-то начинает или перестаёт звучать (гудок ожидания, ответ
   собеседника), — выбранный выход для него «временный». А прежняя починка «каждые 2,6 с просим
   заново через другой выход» сама дёргала звук: владелец слышал, как громкая связь включается и
   выключается. Теперь правило одно: выход чиним только тогда, когда ПРИЛОЖЕНИЕ сообщило, что он
   не тот (sfSinkOnReal), и проходим через другой выход лишь когда звук и так не там, где нужно. */
/* ГРОМКАЯ СВЯЗЬ ПОСРЕДИ РАЗГОВОРА (04.12.2026, жалоба владельца: «в трубке работает, а на громкий
   не переключается»). По журналу звонка: при виде сеанса «play-and-record» телефон держит трубку
   надёжно, но просьбу «на динамик» (setSinkId) не исполняет вовсе — выход не меняется, отчёта
   приложения нет. При виде «auto» наоборот: динамик включается, а трубка не держится (звонки
   03.12). Поэтому вид сеанса ставим под выход: трубка — «play-and-record», громкая — «auto». */
function sfSessFor(kind){
  try{
    const as=navigator.audioSession;
    if(!as||!sfCourier||(kind!=='speaker'&&kind!=='receiver'))return;
    const t=kind==='speaker'?'auto':'play-and-record';
    if(as.type!==t){as.type=t;sfSessType=true;}
  }catch(e){}
}
/* После просьбы ждём, пока телефон переключится, и сверяем с отчётом приложения. Отчёт приходит
   только при СМЕНЕ выхода: если телефон просьбу не исполнил, отчёта не будет вовсе — поэтому
   проверяем сами, один раз на просьбу. */
function sfSinkVerifySoon(){
  clearTimeout(sfSinkT);sfSinkT=null;
  const want=sfSinkWant&&sfSinkWant.kind;
  if(!sfSinkReal||(want!=='receiver'&&want!=='speaker'))return;   // отчётов нет (сборка без них) — проверять нечем
  sfSinkT=setTimeout(()=>{
    sfSinkT=null;
    if(!sfSession||!sfSinkWant||sfSinkBusy||sfSinkReal===sfSinkWant.kind)return;
    if(sfSinkReal!=='receiver'&&sfSinkReal!=='speaker')return;
    if(sfSinkFix>=SF_SINK_FIX_MAX){sfDiag('sink',{why:'giveup',want:sfSinkWant.kind,real:sfSinkReal});return;}
    sfSinkFix++;
    sfSinkTo(sfSinkWant,'fix');
  },SF_SINK_SETTLE_MS);
}
async function sfSinkTo(dev,why){
  const a=document.getElementById('sfAudio');
  if(!a||typeof a.setSinkId!=='function'||!dev)return false;
  sfSinkWant=dev;
  if(why!=='fix')sfSinkFix=0;
  sfRoute={kind:dev.kind,speaker:dev.kind==='speaker',ok:true,web:true,label:dev.label,real:sfSinkReal};
  if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}
  sfSessFor(dev.kind);
  const same=String(a.sinkId||'')===String(dev.id);
  // выход уже записан и, по отчёту приложения, звук там — делать нечего
  if(same&&(!sfSinkReal||sfSinkReal===dev.kind)){sfDiag('sink',{why:why||'',kind:dev.kind,skip:true,real:sfSinkReal});return true;}
  sfSinkBusy=true;sfSinkAt=Date.now();
  try{
    if(same){
      // тот же выход телефон повторно не применяет — заходим через другой (звук сейчас и так на нём)
      const other=sfSinks.find(d=>d.id!==dev.id&&d.kind!==dev.kind&&d.id!=='default')||sfSinks.find(d=>d.id!==dev.id&&d.kind!==dev.kind);
      if(other){try{await a.setSinkId(other.id);}catch(e){}}
    }
    await a.setSinkId(dev.id);
    const r=document.getElementById('sfRingEl');
    if(r&&typeof r.setSinkId==='function'){try{await r.setSinkId(dev.id);}catch(e){}}
    sfDiag('sink',{why:why||'',kind:dev.kind,label:String(dev.label).slice(0,60),now:String(a.sinkId||'')===String(dev.id),fix:sfSinkFix,real:sfSinkReal,asess:String((navigator.audioSession&&navigator.audioSession.type)||'')});
    return true;
  }catch(e){
    sfDiag('sink',{why:why||'',kind:dev.kind,err:String((e&&e.message)||e).slice(0,140)});
    return false;
  }finally{sfSinkBusy=false;sfSinkAt=Date.now();sfSinkVerifySoon();}
}
/* Приложение сообщило, куда звук идёт на самом деле (сборка 1.2 (6), отчёт приходит примерно
   через 1,3 с после просьбы). Не туда — ждём, пока отчёты успокоятся, и просим ещё раз.
   Не больше SF_SINK_FIX_MAX раз подряд; нажатие человека счёт обнуляет. */
function sfSinkOnReal(real){
  sfSinkReal=real;
  if(sfRoute&&sfRoute.web)sfRoute.real=real;
  clearTimeout(sfSinkT);sfSinkT=null;
  const want=sfSinkWant&&sfSinkWant.kind;
  if(!sfSession||!want||(want!=='receiver'&&want!=='speaker')||real===want)return;
  if(real!=='receiver'&&real!=='speaker')return;        // гарнитура, наушники — человек подключил сам, не спорим
  const wait=Math.max(700,SF_SINK_SETTLE_MS-(Date.now()-sfSinkAt));
  sfSinkT=setTimeout(()=>{
    sfSinkT=null;
    if(!sfSession||!sfSinkWant||sfSinkBusy||sfSinkReal===sfSinkWant.kind)return;
    if(sfSinkFix>=SF_SINK_FIX_MAX){sfDiag('sink',{why:'giveup',want:sfSinkWant.kind,real:sfSinkReal});return;}
    sfSinkFix++;
    sfSinkTo(sfSinkWant,'fix');
  },wait);
}
/* С НАЖАТИЯ «ПОЗВОНИТЬ» ЗВУК — В ТРУБКЕ (просьба владельца 03.12.2026).
   У КУРЬЕРА В ЗВОНКЕ НЕТ WebAudio ВОВСЕ. Три живых звонка подряд телефон то и дело сам возвращал
   громкую связь: у WebAudio свой вывод, выбрать ему трубку нельзя, и два звучащих источника с
   разными выходами спорили за один динамик телефона. Теперь всё, что звучит, — два плеера
   <audio>, и обоим задан один выход:
     sfAudio  — голос собеседника (вторая дорожка потока — выключенная копия первой, см. sfAttachAudio);
     sfRingEl — гудок ожидания: короткая запись (секунда тона, три тишины) по кругу. Она запускается
                беззвучно прямо в нажатии «Позвонить» и дальше только включает и выключает звук. */
let sfRingUrlV='';
function sfRingUrl(){
  if(sfRingUrlV)return sfRingUrlV;
  const sr=8000,n=sr*4,buf=new ArrayBuffer(44+n*2),v=new DataView(buf);
  const ws=(o,t)=>{for(let k=0;k<t.length;k++)v.setUint8(o+k,t.charCodeAt(k));};
  ws(0,'RIFF');v.setUint32(4,36+n*2,true);ws(8,'WAVE');ws(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);
  v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);v.setUint16(32,2,true);v.setUint16(34,16,true);ws(36,'data');v.setUint32(40,n*2,true);
  for(let k=0;k<n;k++){
    const t=k/sr;let a=0;
    if(t<1){const env=Math.min(1,t/0.02,(1-t)/0.02);a=Math.sin(2*Math.PI*425*t)*0.3*env;}
    v.setInt16(44+k*2,Math.round(a*32767),true);
  }
  sfRingUrlV=URL.createObjectURL(new Blob([buf],{type:'audio/wav'}));
  return sfRingUrlV;
}
function sfEarlyAudio(){
  const a=document.getElementById('sfAudio'),r=document.getElementById('sfRingEl');
  sfSilent=null;sfRingOn=false;
  if(!sfCourier||!a||typeof a.setSinkId!=='function')return;
  sfRingOn=!!r;
  // WebAudio на время звонка останавливаем: он мог остаться от прежних гудков
  try{if(sfAudioCtx&&sfAudioCtx.state==='running')sfAudioCtx.suspend().catch(()=>{});}catch(e){}
  // вид звукового сеанса закрепляем на время звонка: при «авто» телефон меняет его на ходу
  try{if(navigator.audioSession&&navigator.audioSession.type==='auto'){navigator.audioSession.type='play-and-record';sfSessType=true;}}catch(e){}
  if(r){
    try{
      if(!r.getAttribute('src'))r.src=sfRingUrl();
      r.loop=true;r.muted=true;r.currentTime=0;
      const p=r.play();if(p&&p.catch)p.catch(()=>{});
    }catch(e){sfRingOn=false;}
  }
  // названия выходов телефон отдаёт, когда микрофон уже взят, — пробуем несколько раз
  const s=sfSession;
  [250,600,1100,1800,3000,5000].forEach(ms=>setTimeout(async()=>{
    if(sfSession!==s||!sfCall||sfSinkWant)return;
    await sfSinksLoad();
    if(sfSession!==s||!sfCall||sfSinkWant||!sfSinkWeb)return;
    const d=sfSinks.find(x=>x.kind==='receiver');
    if(d)sfSinkTo(d,'early');
  },ms));
}
// после соединения: разговор — в трубку
async function sfRouteInit(){
  await sfSinksLoad();
  if(sfCall!=='talk')return;
  if(sfSinkWeb){
    if(sfSinkWant)return;                 // выход выбран ещё при наборе — за ним следит sfSinkOnReal
    const r=sfSinks.find(d=>d.kind==='receiver');
    if(!r||!(await sfSinkTo(r,'auto'))){
      if(!sfRoute){sfRoute={kind:'speaker',speaker:true,ok:true,web:true};if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}}
    }
    return;
  }
  if(sfNativeCalls){sfRouteStep=1;sfNativeSend('callRoute',{mode:'receiver',force:false,speaker:false});}
}
// кнопка «Устройство» в режиме страницы: выбрать вывод из списка телефона
function sfSinkPick(i){const d=sfSinks[+i];if(d&&sfSession)sfSinkTo(d,'pick');}
try{
  if(navigator.mediaDevices&&navigator.mediaDevices.addEventListener)navigator.mediaDevices.addEventListener('devicechange',()=>{
    if(!sfCourier||sfCall!=='talk')return;
    // подключили или сняли гарнитуру посреди разговора — список перечитываем
    sfSinksLoad().then(()=>{if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}});
  });
}catch(e){}
window.jyNativeCall=function(m){
  if(!m)return;
  if(m.caps){
    sfNativeCalls=true;sfNativeInfo={build:String(m.build||''),picker:!!m.picker};
    sfDiag('caps',{build:m.build,picker:!!m.picker});
    if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}
    return;
  }
  if(m.route){
    sfDiag('route',m);
    /* Звук ведёт страница. Отчёт приложения — единственная правда о том, куда он идёт на самом
       деле (проверено живыми звонками: выход в отчёте меняется вслед за setSinkId). Кнопка на
       экране показывает, что ВЫБРАНО, подпись под таймером — что есть; расхождение чинит sfSinkOnReal. */
    if(sfSinkWeb||sfSinkWant){
      const was=sfSinkReal;
      sfSinkOnReal(String(m.route||''));
      if(was!==sfSinkReal&&typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}
      return;
    }
    sfRoute={kind:String(m.route),speaker:m.route==='speaker',ok:m.ok!==false};
    // после соединения звук должен уйти в трубку: если простая просьба не помогла — пробуем с force
    if(sfRouteStep===1&&sfCall==='talk'){
      sfRouteStep=2;
      if(m.route==='speaker')setTimeout(()=>{if(sfCall==='talk'&&sfRoute&&sfRoute.speaker)sfNativeSend('callRoute',{mode:'receiver',force:true,speaker:false});},500);
    }
    if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}
    return;
  }
  if(m.action==='end'){sfHangup();return;}
  if(m.action==='mute'&&sfSession&&sfCall==='talk'&&!!m.on!==sfMuted)sfToggleMute();
};
// громкая связь ↔ трубка (только в сборке приложения, которая это умеет)
function sfToggleSpeaker(){
  if(!sfSession)return;
  let toSpeaker=!(sfRoute&&sfRoute.speaker);
  if(sfSinkWeb){
    if(sfSinkWant&&(sfSinkWant.kind==='speaker'||sfSinkWant.kind==='receiver'))toSpeaker=sfSinkWant.kind!=='speaker';
    const k=toSpeaker?'speaker':'receiver',isDef=x=>x.id==='default'||/^(по умолчанию|default)/i.test(String(x.label||''));
    const d=sfSinks.find(x=>x.kind===k&&!isDef(x))||sfSinks.find(x=>x.kind===k);
    if(d)sfSinkTo(d,'toggle');
    else if(typeof toast==='function')toast('Телефон не показал '+(toSpeaker?'громкую связь':'разговорный динамик')+' — выберите в «Устройство»',4000);
    return;
  }
  if(!sfNativeCalls)return;
  sfNativeSend('callRoute',{mode:toSpeaker?'speaker':'receiver',force:true,speaker:toSpeaker});
}
// системное окно выбора: телефон, динамик, наушники, гарнитура (умеет сборка с 1.2 (6))
function sfPickRoute(){
  if(!sfNativeCalls||!sfSession||!sfNativeInfo.picker)return;
  sfNativeSend('callRoute',{mode:'picker'});
}
/* (12.12.2026) Заборщику телефон приложения не нужен: мост ему номер не выдаёт (звонки через
   станцию — только доставщикам), а галочка «Звонки через приложение» у части заборщиков стоит.
   Их приложение весь день просило номер и получало отказ — 869 отказов за день. */
function sfCourierWanted(){
  try{return !!(S.me&&S.me.app_calls&&S.me.courier_no!=null&&typeof isCourierBase==='function'&&isCourierBase()&&!callPickupCourier());}catch(e){return false;}
}
function sfDialOrder(id,which,label){
  if(sfState!=='online'||sfSession||!sfUA)return false;
  const hex=String(id||'').toLowerCase().replace(/[^0-9a-f]/g,'');
  if(hex.length!==32)return false;
  sfPeer=label||'Клиент';sfCall='out';sfNote='';sfProg=false;
  sfRoute=null;sfRouteStep=0;sfSinks=[];sfSinkWeb=false;sfSinkWant=null;sfSinkReal='';sfSinkFix=0;clearTimeout(sfSinkT);sfSinkT=null;
  if(sfNativeCalls)sfNativeSend('callStart',{name:sfPeer,callkit:SF_NATIVE_CALLKIT,proximity:true});
  sfDiag('start',{which:+which===2?2:1});
  let s;
  try{
    s=sfUA.call('sip:o'+(+which===2?2:1)+hex+'@'+sfDomain,{
      mediaConstraints:{audio:sfMic(),video:false},
      pcConfig:SF_PC_COURIER,
      rtcOfferConstraints:{offerToReceiveAudio:true,offerToReceiveVideo:false},
    });
  }catch(e){sfCall='';sfNote='Не удалось начать звонок';if(sfNativeCalls)sfNativeSend('callEnd',{failed:true});sfRender();return false;}
  sfBindSession(s);
  sfWakeOn();
  sfWatchCall(s);
  sfAttachAudio(s.connection);
  sfEarlyAudio();
  sfRender();
  return true;
}

// Выход из CRM и закрытие вкладки: уходим с линии, иначе АТС до истечения регистрации
// будет считать человека доступным и звонить в никуда.
function sfShutdown(){
  sfStopTone();
  try{if(sfSession)sfSession.terminate();}catch(e){}
  try{if(sfUA)sfUA.stop();}catch(e){}
  sfUA=null;sfSession=null;sfCall='';sfState='off';sfOp=null;sfCourier=false;
  const r=document.getElementById('sfRoot');if(r)r.remove();
}
window.addEventListener('pagehide',()=>{try{if(sfUA)sfUA.stop();}catch(e){}});

/* КНОПКА ТЕЛЕФОНА ВИДНА ТОЛЬКО В РАЗДЕЛЕ «ТЕЛЕФОНИЯ» (просьба владельца 30.11.2026: «он по
   всем модулям гуляет»). В остальных разделах она появляется сама, только пока идёт звонок или
   звонят нам (класс sf-busy) — иначе на входящий было бы нечем ответить, а трубку не положить.
   Сам телефон при этом остаётся на линии: скрывается кнопка, а не связь со станцией.
   Зовётся из роутера render() при каждой смене раздела и из sfRender. */
function sfSyncTab(){
  const r=document.getElementById('sfRoot');
  // кнопка телефона видна в «Звонках» у всех, а в Fullfilment — только операторам логистики и входящей линии
  // Fullfilment (09.12.2026, решение владельца); остальным ролям в Fullfilment кнопки нет
  if(r)r.classList.toggle('sf-home',typeof S!=='undefined'&&(S.tab==='telephony'||S.tab==='sales'||(S.tab==='ket_orders'&&sfFfCaller())));
}
function sfFfCaller(){
  try{
    const ro=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
    const n=String((ro&&ro.name)||'').trim().toLowerCase();
    return /^оператор\s+логист/.test(n)||(/^оператор\s+входящ/.test(n)&&!/jyldam/.test(n));
  }catch(e){return false;}
}
function sfMount(){
  if(document.getElementById('sfRoot'))return;
  const r=document.createElement('div');
  r.id='sfRoot';
  r.innerHTML='<audio id="sfAudio" autoplay playsinline></audio><audio id="sfRingEl" loop playsinline preload="auto"></audio><div id="sfBox"></div>';
  document.body.appendChild(r);
  sfPosApply();
  sfRender();
}

/* ---------- Связь с АТС ---------- */

function sfLoadLib(){
  return new Promise((res,rej)=>{
    if(window.JsSIP)return res();
    const s=document.createElement('script');
    s.src=SF_LIB;s.integrity=SF_LIB_SRI;s.crossOrigin='anonymous';
    s.onload=()=>window.JsSIP?res():rej(new Error('библиотека звонков не загрузилась'));
    s.onerror=()=>rej(new Error('библиотека звонков не загрузилась — проверьте интернет'));
    document.head.appendChild(s);
  });
}

async function sfFetchCreds(){
  const ask=async()=>{
    const {data}=await sb.auth.getSession();
    const token=data&&data.session&&data.session.access_token;
    if(!token)throw new Error('вход в CRM истёк — обновите страницу и войдите заново');
    let r;
    try{
      r=await fetch(SF_BRIDGE+'/api/softphone/credentials',{method:'POST',headers:{Authorization:'Bearer '+token}});
    }catch(e){throw new Error('сервер телефонии не отвечает');}
    let j={};try{j=await r.json();}catch(e){}
    return {status:r.status,j};
  };
  let a=await ask();
  // Токен входа живёт около часа. Отказ 401 — один раз обновляем сессию и спрашиваем снова,
  // как это делает callEdge для Edge-функций.
  if(a.status===401){try{await sb.auth.refreshSession();}catch(e){}a=await ask();}
  if(a.status!==200||!a.j.password)throw new Error(a.j.message||('сервер телефонии ответил '+a.status));
  return a.j;
}

/* МИКРОФОН СПРАШИВАЕМ ПРИ ВЫХОДЕ НА ЛИНИЮ, А НЕ В МОМЕНТ ЗВОНКА (просьба владельца 03.12.2026:
   «когда через CRM звонишь — „Разрешить" не спрашивай, пусть сразу звонит»). Вопрос «Разрешить
   микрофон?» задаёт браузер, убрать его сайт не может. Но Safari, ответив один раз, в пределах
   открытой страницы больше не спрашивает — поэтому берём микрофон на долю секунды сразу при
   выходе на линию и тут же отпускаем: звонок потом начинается без вопроса. Там, где доступ уже
   дан навсегда (Chrome, Safari с настройкой сайта «Разрешить»), не делаем ничего. */
let sfMicAsked=false;
async function sfMicWarm(){
  const md=navigator.mediaDevices;
  if(sfMicAsked||sfSession||!md||!md.getUserMedia)return;
  sfMicAsked=true;
  try{
    if(navigator.permissions&&navigator.permissions.query){
      const st=await navigator.permissions.query({name:'microphone'}).catch(()=>null);
      if(st&&st.state==='granted')return;
    }
    const stream=await md.getUserMedia({audio:sfMic(),video:false});
    sfMicTrackNote(stream);
    stream.getTracks().forEach(t=>{try{t.stop();}catch(e){}});
  }catch(e){sfMicAsked=false;}     // отказали или микрофона нет — спросит сам звонок, как раньше
}
/* ЛИНИЯ КУРЬЕРА ПОСЛЕ ВОЗВРАТА В ПРИЛОЖЕНИЕ (05.12.2026). Телефон в кармане рвёт соединение со
   станцией, и не всегда страница об этом узнаёт: зелёная «на линии» остаётся, а вызов уходит в
   никуда. Вернулись в приложение после 20+ секунд — проверяем линию (повторная регистрация на
   станции); нет ответа за 5 секунд — подключаемся заново с нуля. Отказ регистрации и сбой
   выдачи номера у курьера тоже повторяются сами, до sfReMax раз подряд. */
let sfHiddenAt=0,sfReTries=0;
const sfReMax=5;
function sfLineRestart(why){
  if(sfSession)return;
  const ua=sfUA;sfUA=null;
  try{if(ua)ua.stop();}catch(e){}
  sfState='off';
  sfDiag('reline',{why:String(why||'')});
  sfGoOnline();
}
function sfLineCheck(why){
  if(!sfCourier||sfSession)return;
  const ua=sfUA;
  if(!ua){if(sfState!=='connecting')sfLineRestart(why);return;}
  let ok=false;const on=()=>{ok=true;};
  ua.on('registered',on);
  try{if(ua.isConnected())ua.register();}catch(e){}
  setTimeout(()=>{
    try{ua.removeListener('registered',on);}catch(e){}
    if(ok||sfUA!==ua||sfSession)return;
    sfLineRestart(why);
  },5000);
}
document.addEventListener('visibilitychange',()=>{
  if(!sfCourier)return;
  if(document.hidden){sfHiddenAt=Date.now();return;}
  const away=sfHiddenAt?Date.now()-sfHiddenAt:0;sfHiddenAt=0;
  if(sfIceBadAt&&!sfSession)setTimeout(()=>sfIceProbe('возврат'),800);
  if(away<20000||sfSession)return;
  sfReTries=0;
  sfLineCheck('возврат');
});
function sfLineRetry(why){
  if(!sfCourier||sfReTries>=sfReMax)return;
  sfReTries++;
  setTimeout(()=>{if(sfCourier&&sfState==='error'&&!sfSession&&!document.hidden)sfLineRestart(why);},5000);
}
async function sfGoOnline(manual){
  if(sfState==='connecting'||sfState==='online')return;
  if(sfUA){const old=sfUA;sfUA=null;try{old.stop();}catch(e){}}     // прежнее соединение не оставляем жить рядом с новым
  sfState='connecting';sfErr='';sfRender();
  try{
    await sfLoadLib();
    const c=await sfFetchCreds();
    sfDomain=c.domain;
    const socket=new JsSIP.WebSocketInterface(c.ws);
    const ua=new JsSIP.UA({
      sockets:[socket],
      uri:'sip:'+c.extension+'@'+c.domain,
      password:c.password,
      display_name:c.name||undefined,
      register:true,
      register_expires:300,
      session_timers:false,
      user_agent:'Jyldam CRM',
      connection_recovery_min_interval:2,
      connection_recovery_max_interval:30,
    });
    ua.on('registered',()=>{if(sfUA!==ua)return;sfState='online';sfErr='';sfReTries=0;sfRender();});
    ua.on('unregistered',()=>{if(sfUA===ua&&sfState==='online'){sfState='connecting';sfRender();}});
    ua.on('registrationFailed',e=>{
      if(sfUA!==ua)return;
      sfState='error';
      sfErr='АТС не приняла номер'+(e&&e.cause?' ('+e.cause+')':'');
      sfRender();
      sfLineRetry('отказ регистрации');
    });
    // Связь оборвалась — библиотека переподключается сама; показываем это честно,
    // а не оставляем зелёную точку у человека, до которого сейчас не дозвониться.
    ua.on('disconnected',()=>{if(sfUA===ua&&sfState==='online'){sfState='connecting';sfRender();}});
    ua.on('newRTCSession',e=>sfOnSession(e));
    sfUA=ua;
    ua.start();
    sfLsSet(SF_AUTO_KEY,'1');
    /* Микрофон заранее спрашиваем ТОЛЬКО когда человек сам нажал «выйти на линию». При возврате
       на линию после обновления страницы — нет: Safari на компьютере разрешение между загрузками
       не помнит, и вопрос выскакивал на каждое обновление сайта (жалоба владельца 03.12.2026).
       Курьера о микрофоне спрашивает первый звонок, а не вход в приложение. */
    if(!sfCourier&&manual===true)sfMicWarm();
  }catch(e){
    sfState='error';
    sfErr=String(e&&e.message||e);
    sfRender();
    sfLineRetry('нет номера');
  }
}

function sfGoOffline(){
  sfLsSet(SF_AUTO_KEY,null);
  sfStopTone();
  try{if(sfSession)sfSession.terminate();}catch(e){}
  try{if(sfUA)sfUA.stop();}catch(e){}
  sfUA=null;sfSession=null;sfCall='';sfState='off';sfErr='';
  sfRender();
}

/* ---------- Звонок ---------- */

/* ОПЕРАТОРАМ — ТОТ ЖЕ STUN, ЧТО КУРЬЕРАМ (16.12.2026, жалоба «клиенты нас не слышат»). Итог звонков за день:
   в звонках, которые станция ДАЁТ оператору (входящая линия, предиктив, автоперезвон), у ~27 % разговоров
   браузер не получил ни одного звука от станции, в записи — только клиент: медиасоединение браузер ↔ станция
   не установилось. Без STUN браузер отдаёт станции только скрытый адрес (.local), и станции приходится
   угадывать его по встречным пакетам; со STUN — внешний адрес офиса напрямую. */
const SF_PC={iceServers:[{urls:'stun:ats.jyldam-crm.kz:3478'}]};
/* КУРЬЕРУ — СВОЙ STUN (05.12.2026). У части телефонов браузер не выдаёт ни одного «своего»
   сетевого адреса (журнал: микрофон есть, связь со станцией есть, сбор адресов идёт минутами
   и пуст) — вызов не уходит вовсе. Через STUN телефон узнаёт свой внешний адрес другим путём.
   Служба стоит на нашем же сервере телефонии (coturn, только STUN, порт UDP 3478), наружу
   ничего не уходит. Операторам на компьютерах оставлено как было. */
/* Шумоподавление микрофона (09.12.2026): логисты сидят в одном кабинете. Браузер сам гасит фон и эхо;
   voiceIsolation — более сильная обработка голоса там, где браузер её умеет (иначе молча не действует). */
const SF_MIC={echoCancellation:true,noiseSuppression:true,autoGainControl:true,voiceIsolation:true};
/* МИКРОФОН ОПЕРАТОРА (16.12.2026, жалоба владельца: «в наушниках говорят, а слышно соседей»).
   1) Автоусиление (autoGainControl) ВКЛЮЧЕНО у всех. С утра 16.12 у операторов его выключали
      (чтобы не тянуло фон кабинета) — и голос оператора в линии стал тихим: замер на станции —
      пики голоса −18…−27 дБ при громком клиенте, клиенты не слышали и клали трубку. Вернули.
   2) Свой микрофон: браузер нередко берёт встроенный микрофон ноутбука, даже когда надеты наушники
      (у наушников без микрофона его нет вовсе) — тогда в разговор идёт весь кабинет. В панели телефона
      видно, какой микрофон работает, и его можно выбрать; выбор хранится в браузере (sfMicId). */
function sfMic(){
  const c=Object.assign({},SF_MIC);
  let id='';try{id=localStorage.getItem('sfMicId')||'';}catch(e){}
  if(id)c.deviceId={ideal:id};
  return c;
}
let sfMics=null,sfMicLabel='';
async function sfMicsLoad(){
  const md=navigator.mediaDevices;
  if(!md||!md.enumerateDevices)return;
  try{sfMics=(await md.enumerateDevices()).filter(d=>d.kind==='audioinput'&&d.deviceId&&d.deviceId!=='communications');}catch(e){sfMics=[];}
  if(sfOpen)sfRender();
}
// встроенный микрофон компьютера — по названию устройства
// «Realtek» встроенным не считается: на ноутбуках с Windows так же называется гнездо, куда воткнута гарнитура (17.12.2026).
function sfMicBuiltin(label){return /built-?in|встроен|macbook|imac|microphone array|массив микрофонов|intel|smart sound|internal|внутрен/i.test(String(label||''));}
function sfMicKind(label){const l=String(label||'');if(!l)return '';if(sfMicBuiltin(l))return 'встроенный';if(/realtek|high definition audio|аудио высокой четкости/i.test(l))return 'гнездо Realtek';return 'внешний';}
function sfMicTrackNote(stream){
  try{const t=stream&&stream.getAudioTracks&&stream.getAudioTracks()[0];if(t&&t.label){sfMicLabel=t.label;sfDiag('mic',{builtin:sfMicBuiltin(t.label),kind:sfMicKind(t.label),label:String(t.label).slice(0,60)});}}catch(e){}
  sfMicsLoad();
}
/* ГРОМКОСТЬ СВОЕГО ГОЛОСА (16.12.2026, жалоба владельца: «клиенты не слышат админов»).
   Во время разговора панель телефона показывает полоску громкости голоса оператора — того, что
   реально уходит клиенту (дорожка после шумоподавления и автоусиления браузера). Микрофон молчит
   8 секунд при включённом звуке — красное «Вас не слышно»; голос всё время тихий — «говорите
   ближе к микрофону». В конце звонка итог уходит в журнал моста (событие opend: кто положил трубку,
   громкость голоса оператора и клиента, какой микрофон, включены ли обработки браузера). */
let sfLvl=null;
function sfLvlTrack(s,kind){
  try{const pc=s&&s.connection;if(!pc)return null;
    const list=kind==='send'?(pc.getSenders?pc.getSenders():[]):(pc.getReceivers?pc.getReceivers():[]);
    const t=list.map(x=>x.track).find(t=>t&&t.kind==='audio');return t||null;}catch(e){return null;}
}
function sfLvlStart(s){
  sfLvlStop();
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  const tr=sfLvlTrack(s,'send');if(!tr)return;
  try{
    const ctx=new AC();
    const mk=t=>{if(!t)return null;const an=ctx.createAnalyser();an.fftSize=1024;ctx.createMediaStreamSource(new MediaStream([t])).connect(an);return {an,buf:new Float32Array(an.fftSize),peak:0,vsum:0,vn:0,n:0};};
    const L={ctx,me:mk(tr),cl:mk(sfLvlTrack(s,'recv')),t0:Date.now(),last:Date.now(),w:0,warn:'',set:{}};
    try{const g=tr.getSettings?tr.getSettings():{};L.set={agc:g.autoGainControl,ns:g.noiseSuppression,ec:g.echoCancellation,vi:g.voiceIsolation};}catch(e){}
    if(ctx.state!=='running'){try{ctx.resume();}catch(e){}}
    L.timer=setInterval(()=>sfLvlTick(L),200);
    L.net=null;[4000,8000,11000,15000].forEach(ms=>setTimeout(()=>sfNetProbe(L,s,ms),ms));
    sfLvl=L;
  }catch(e){sfLvl=null;}
}
/* Состояние соединения браузер ↔ станция в разговоре: ICE, DTLS, выбранная пара адресов, сколько байт пришло
   и ушло. Через 4 с: от станции не пришло ни байта — оператору предупреждение (клиент его не слышит) и
   событие nomedia в журнал моста; итог уходит в opend полем net. */
async function sfNetProbe(L,s,ms){
  if(sfLvl!==L)return;
  const pc=s&&s.connection;if(!pc||!pc.getStats)return;
  try{
    const r=await pc.getStats();const m={};r.forEach(x=>{m[x.id]=x;});
    let tp=null,pair=null,inb=null,out=null;
    r.forEach(x=>{if(x.type==='transport')tp=x;if(x.type==='inbound-rtp'&&x.kind==='audio')inb=x;if(x.type==='outbound-rtp'&&x.kind==='audio')out=x;});
    if(tp&&tp.selectedCandidatePairId)pair=m[tp.selectedCandidatePairId];
    if(!pair)r.forEach(x=>{if(x.type==='candidate-pair'&&(x.nominated||x.selected)&&x.state==='succeeded')pair=x;});
    const lc=pair&&m[pair.localCandidateId],rc=pair&&m[pair.remoteCandidateId];
    const n={ms,ice:pc.iceConnectionState,conn:pc.connectionState||'',dtls:tp?tp.dtlsState:'',pair:pair?((lc&&lc.candidateType)||'?')+'-'+((rc&&rc.candidateType)||'?'):'',
      rx:inb?inb.bytesReceived:null,rxp:inb?inb.packetsReceived:null,tx:out?out.bytesSent:null,lost:inb?inb.packetsLost:null};
    if(sfLvl!==L)return;
    L.net=n;
    const none=!(n.rxp>0);
    if(ms===4000&&none){
      /* Звука нет — пробуем перезапустить соединение (ICE restart повторным INVITE): теперь предлагает
         браузер, и пара адресов ищется заново. Звонок при этом не обрывается. */
      L.nomedia=1;
      let ok=false;
      try{if(typeof s.renegotiate==='function')ok=s.renegotiate({rtcOfferConstraints:{iceRestart:true,offerToReceiveAudio:true,offerToReceiveVideo:false}})!==false;}catch(e){ok=false;}
      L.rtry=ok?1:0;
      sfDiag('nomedia',Object.assign({restart:ok?1:0},n),true);
      sfNote=ok?'Нет звука — переподключаем связь со станцией…':'Нет связи со станцией — клиент вас, скорее всего, не слышит. Положите трубку и перезвоните.';sfRender();
      toast(sfNote,6000);
    }else if(ms>4000&&L.nomedia&&L.nomedia!==2){
      if(!none){L.nomedia=2;sfDiag('restartok',n,true);sfNote='';sfRender();toast('Связь восстановлена',3000);}
      else if(ms>=15000){sfDiag('restartfail',n,true);sfNote='Нет связи со станцией — клиент вас не слышит. Положите трубку и перезвоните.';sfRender();toast(sfNote,8000);}
    }
  }catch(e){}
}
function sfLvlRms(m){
  if(!m)return 0;m.an.getFloatTimeDomainData(m.buf);let x=0;for(let i=0;i<m.buf.length;i++)x+=m.buf[i]*m.buf[i];
  const r=Math.sqrt(x/m.buf.length);m.n++;if(r>m.peak)m.peak=r;if(r>0.01){m.vsum+=r;m.vn++;}return r;
}
function sfLvlTick(L){
  if(sfLvl!==L)return;
  if(L.ctx.state!=='running'){try{L.ctx.resume();}catch(e){}return;}
  const r=sfLvlRms(L.me);sfLvlRms(L.cl);
  const now=Date.now();if(r>0.01)L.last=now;
  const db=r>0?20*Math.log10(r):-90;L.w=Math.max(0,Math.min(100,Math.round((db+60)*2)));
  let warn='';
  if(!sfMuted&&now-L.t0>6000){
    if(now-L.last>8000)warn='Вас не слышно: микрофон молчит. Проверьте, что микрофон гарнитуры не выключен (кнопка на проводе) и выбран в строке «Микрофон».';
    else if(L.me.vn>25&&(L.me.vsum/L.me.vn)<0.02)warn='Голос очень тихий — поднесите микрофон гарнитуры ближе ко рту.';
  }
  L.warn=warn;
  const bar=document.getElementById('sfLvlBar');if(bar){bar.style.width=L.w+'%';bar.style.background=L.w<25?'#dc2626':(L.w<45?'#f59e0b':'#16a34a');}
  const w=document.getElementById('sfLvlWarn');if(w&&w.textContent!==warn)w.textContent=warn;
}
function sfLvlStop(){
  const L=sfLvl;sfLvl=null;if(!L)return null;
  clearInterval(L.timer);try{L.ctx.close();}catch(e){}
  const db=v=>v>0?Math.round(20*Math.log10(v)):-90;
  const pk=m=>m?db(m.peak):null, av=m=>m&&m.vn?db(m.vsum/m.vn):null, vp=m=>m&&m.n?Math.round(100*m.vn/m.n):null;
  return {me_pk:pk(L.me),me_av:av(L.me),me_vp:vp(L.me),cl_pk:pk(L.cl),cl_av:av(L.cl),cl_vp:vp(L.cl),silent:L.warn?1:0,ctx:L.ctx.state,set:L.set,net:L.net,nomedia:L.nomedia||0};
}
function sfMicHtml(){
  if(S.me&&S.me.role==='courier')return '';
  let cur='';try{cur=localStorage.getItem('sfMicId')||'';}catch(e){}
  const list=sfMics||[];
  const curLabel=(list.find(d=>d.deviceId===cur)||{}).label||sfMicLabel||'';
  const warn=curLabel&&sfMicBuiltin(curLabel);
  const opts=`<option value="">По умолчанию${!cur&&sfMicLabel?' — '+esc(sfMicLabel):''}</option>`
    +list.map(d=>`<option value="${esc(d.deviceId)}" ${d.deviceId===cur?'selected':''}>${esc(d.label||'Микрофон')}</option>`).join('');
  return `<div class="sf-mic"><label>Микрофон</label>
      ${list.length?`<select data-sfmic="1">${opts}</select>`:`<span>${esc(sfMicLabel||'определится при первом звонке')}</span>`}
      ${warn?'<div class="sf-note">Сейчас работает микрофон компьютера — он слышит весь кабинет. Выберите микрофон гарнитуры.</div>':''}</div>`;
}
document.addEventListener('change',e=>{
  const sel=e.target.closest&&e.target.closest('#sfRoot [data-sfmic]');
  if(!sel)return;
  try{if(sel.value)localStorage.setItem('sfMicId',sel.value);else localStorage.removeItem('sfMicId');}catch(_){}
  const d=(sfMics||[]).find(x=>x.deviceId===sel.value);
  sfMicLabel=d?d.label:sfMicLabel;
  toast('Микрофон выбран — подействует со следующего звонка');
  sfRender();
});
let sfEarly=false;   // в этом звонке сеть шлёт ранний звук — свой гудок не нужен
const SF_PC_COURIER={iceServers:[{urls:'stun:ats.jyldam-crm.kz:3478'}]};

function sfAttachAudio(pc){
  if(!pc)return;
  pc.addEventListener('track',ev=>{
    const a=document.getElementById('sfAudio');
    if(a&&ev.streams&&ev.streams[0]){
      let st=ev.streams[0];
      /* У курьера к звуку собеседника добавляется вторая, тихая дорожка. В iPhone до исправления
         WebKit (июль 2026, ошибка 320087) setSinkId на потоке WebRTC с ОДНОЙ дорожкой отвечал
         «готово», а звук оставался на прежнем выходе; с двумя дорожками переключение работает. */
      if(sfCourier&&typeof a.setSinkId==='function'&&ev.track){
        try{
          if(sfSilent){try{sfSilent.stop();}catch(e){}}
          sfSilent=ev.track.clone();sfSilent.enabled=false;      // выключенная копия: в потоке две дорожки, звучит одна
          st=new MediaStream([ev.track,sfSilent]);
        }catch(e){sfSilent=null;st=ev.streams[0];}
      }
      a.srcObject=st;const p=a.play();if(p&&p.catch)p.catch(()=>{});
      // если телефон при смене потока увёл звук на громкую связь — об этом скажет отчёт приложения (sfSinkOnReal)
    }
  });
}

const SF_CAUSE_RU={
  'Busy':'занято','Rejected':'отклонён','Canceled':'отменён','No Answer':'не отвечает',
  'Unavailable':'недоступен','Not Found':'такого номера нет','Address Incomplete':'номер набран не полностью',
  'User Denied Media Access':'браузер не дал доступ к микрофону — разрешите его для этого сайта',
  'Request Timeout':'нет ответа от АТС','Connection Error':'связь с АТС оборвалась',
  'SIP Failure Code':'АТС отказала в звонке','Terminated':'завершён',
};

function sfBindSession(s){
  sfSession=s;sfMuted=false;sfKeys=false;sfNote='';
  // Сетевые адреса телефон обычно собирает за доли секунды, но на части сетей сбор «не
  // заканчивается», и вызов не уходит вовсе. Через полторы секунды после первого адреса
  // отправляем с теми, что есть: станции с белым адресом этого достаточно.
  let iceT=null;
  s.on('icecandidate',e=>{if(!iceT&&e&&typeof e.ready==='function')iceT=setTimeout(()=>{try{e.ready();}catch(x){}},1500);});
  sfEarly=false;
  s.on('progress',e=>{
    if(sfSession!==s||sfCall!=='out')return;
    /* Ранний звук (183 с SDP): гудки, автоответчик или «абонент недоступен» уже идут от сети —
       свой гудок не играем и выключаем, иначе гудков два и они идут поверх голоса сети (09.12.2026). */
    const rsp=e&&e.response;
    if(rsp&&rsp.body&&/m=audio/.test(String(rsp.body))){sfEarly=true;if(sfToneNodes)sfStopTone();}
    else if(!sfEarly&&!sfToneNodes)sfTone('back');
    if(!sfProg){sfProg=true;sfStuck='';if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}}
  });
  const talk=()=>{
    if(sfSession!==s||sfCall==='talk')return;
    sfStopTone();sfCall='talk';sfStart=Date.now();sfStuck='';clearTimeout(sfWatchT);
    clearInterval(sfTimer);sfTimer=setInterval(sfTickTimer,1000);
    if(sfCourier)sfDiag('talk',{});
    // разговор — в трубку: sfRouteInit — страницей, если телефон умеет, иначе просьбой к приложению
    if(sfCourier){if(sfNativeCalls)sfNativeSend('callConnected');sfRouteInit();}
    sfRender();
    if(!sfCourier&&typeof cdOnTalk==='function'){try{cdOnTalk(s);}catch(x){}}
    if(!sfCourier){sfLvlStart(s);sfRender();}
    // какой микрофон реально в разговоре — для строки «Микрофон» в панели
    if(!sfCourier){try{const pc=s.connection;const tr=pc&&pc.getSenders&&pc.getSenders().map(x=>x.track).find(t=>t&&t.kind==='audio');if(tr&&tr.label){sfMicLabel=tr.label;sfDiag('mic',{builtin:sfMicBuiltin(tr.label),kind:sfMicKind(tr.label),label:String(tr.label).slice(0,60)});}}catch(x){}}
  };
  s.on('accepted',talk);
  s.on('confirmed',talk);
  const done=e=>{
    if(sfSession!==s)return;
    sfStopTone();clearInterval(sfTimer);sfTimer=null;
    const wasTalk=sfCall==='talk', wasOut=sfCall==='out';
    sfSession=null;sfCall='';sfProg=false;sfStuck='';sfStage='';clearTimeout(sfWatchT);
    if(sfCourier)sfDiag('end',{talk:wasTalk,cause:String((e&&e.cause)||''),dur:wasTalk?sfDur():''});
    if(!sfCourier){const st=sfLvlStop();if(wasTalk||wasOut)sfDiag('opend',Object.assign({talk:wasTalk,by:String((e&&e.originator)||''),cause:String((e&&e.cause)||''),dur:wasTalk?sfDur():'',mic:sfMicKind(sfMicLabel)||'?',micl:String(sfMicLabel||'').slice(0,60)},st||{}),true);}
    sfWakeOff();
    if(sfCourier&&sfNativeCalls)sfNativeSend('callEnd',{failed:!wasTalk});
    const cause=e&&e.cause;
    // После обычного разговора причину не пишем: «завершён» и так видно.
    sfNote=wasTalk?'':('Звонок не состоялся: '+(SF_CAUSE_RU[cause]||cause||'нет соединения'));
    // Клиент положил трубку или сбросил вызов — короткие гудки «занято», вибрация и сообщение (09.12.2026):
    // в гарнитуре иначе не понять, что разговор уже окончен.
    if(!sfCourier&&e&&e.originator==='remote'&&(wasTalk||wasOut)){
      if(wasTalk)sfNote='Клиент положил трубку';
      sfHangBeep();
      try{if(navigator.vibrate)navigator.vibrate([150,80,150]);}catch(x){}
      try{toast(wasTalk?'📵 Клиент положил трубку':('📵 Клиент сбросил вызов'+(cause?' ('+(SF_CAUSE_RU[cause]||cause)+')':'')),4000);}catch(x){}
    }
    const a=document.getElementById('sfAudio');if(a)a.srcObject=null;
    if(sfSilent){try{sfSilent.stop();}catch(e){}sfSilent=null;}
    if(sfRingOn){const r=document.getElementById('sfRingEl');if(r){try{r.muted=true;r.pause();}catch(e){}}sfRingOn=false;}
    if(sfSessType){try{navigator.audioSession.type='auto';}catch(e){}sfSessType=false;}
    sfSinkWant=null;clearTimeout(sfSinkT);sfSinkT=null;
    sfRender();
  };
  s.on('ended',done);
  s.on('failed',done);
}

/* ЗВОНОК ПРЕДИКТИВНОГО ОБЗВОНА (05.12.2026). Станция сама набрала клиента из очереди CRM и, когда он ответил,
   звонит свободному оператору: в звонке заголовки X-Jy-Dial (строка очереди) и X-Jy-Order (заказ CPA), а вместо
   номера клиента — номер заказа. Клиент в этот момент УЖЕ на линии, поэтому:
     • телефон отвечает САМ через полсекунды (если вкладка CRM на экране; из свёрнутой — обычный звонок с кнопкой);
     • у оператора открывается карточка заказа с блоком «Итог звонка» (cdIncoming в js/44).
   Оператор, который не взял такой звонок, минуту новых не получает — станция считает его отошедшим. */
let sfDialCall=null;      // {queue, order, code} — идущий звонок обзвона
/* АВТОПЕРЕЗВОН ПРОПУЩЕННЫМ (12.12.2026). Станция сама перезвонила клиенту из списка «Перезвонить» и, когда он
   ответил, звонит свободному оператору входящей линии: заголовки X-Jy-Recall (строка списка) и X-Jy-Recall-Info
   («сколько раз звонил_когда в последний раз», 3_1405). Клиент уже на линии — телефон отвечает сам, как у обзвона;
   заказ клиента открывается по его номеру (cdIncomingAny в js/44). */
let sfRecall=null;        // {id, n, at} — идущий звонок автоперезвона
// оператор логистики принимает только звонки предиктивного обзвона (роль «Оператор логистики…»)
function sfDialOnly(){
  try{if(typeof isAdmin==='function'&&isAdmin())return false;
    const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
    return !!r&&/^оператор\s+логистики/i.test(String(r.name||'').trim());}catch(x){return false;}
}
function sfOnSession(e){
  const s=e.session;
  if(e.originator!=='remote')return;             // исходящий привязываем в sfDial
  if(sfCourier){try{s.terminate({status_code:486});}catch(x){}return;}   // курьеру в приложение никто не звонит
  if(sfSession){try{s.terminate({status_code:486});}catch(x){}return;}   // второй входящий — «занято»
  const ri=s.remote_identity||{};
  const num=(ri.uri&&ri.uri.user)||'';
  sfPeer=(ri.display_name&&ri.display_name!==num&&!sfMask()?ri.display_name+' · ':'')+sfPeerText(num);
  sfDialCall=null;
  try{
    const rq=e.request,q=rq&&rq.getHeader?rq.getHeader('X-Jy-Dial'):'',oid=rq&&rq.getHeader?rq.getHeader('X-Jy-Order'):'';
    if(q&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(oid||'')))
      sfDialCall={queue:String(q),order:String(oid).toLowerCase(),code:String(num||'')};
  }catch(x){sfDialCall=null;}
  if(sfDialCall)sfPeer='Обзвон · заказ '+(sfDialCall.code||'');
  sfRecall=null;
  try{
    const rq=e.request,rid=rq&&rq.getHeader?rq.getHeader('X-Jy-Recall'):'',ri2=rq&&rq.getHeader?rq.getHeader('X-Jy-Recall-Info'):'';
    if(!sfDialCall&&/^\d{1,18}$/.test(String(rid||''))){
      const m=/^(\d{1,3})_(\d{4})?$/.exec(String(ri2||''));
      sfRecall={id:String(rid),n:m?Math.max(1,+m[1]):1,at:m&&m[2]?m[2].slice(0,2)+':'+m[2].slice(2):''};
    }
  }catch(x){sfRecall=null;}
  if(sfRecall)sfPeer='Перезвон · '+sfPeerText(num);
  // ОПЕРАТОРАМ ЛОГИСТИКИ — ТОЛЬКО ЗВОНКИ ОБЗВОНА (решение владельца 05.12.2026). Станция звонит входящим всем, кто
  // на линии; телефон логиста обычный входящий с городского номера молча отклоняет («занято»), остальные операторы
  // продолжают звонить. Звонки коллег (короткий внутренний номер) проходят.
  if(!sfDialCall&&!sfRecall&&String(num).replace(/\D/g,'').length>=10&&sfDialOnly()){try{s.terminate({status_code:486});}catch(x){}sfDiag&&sfDiag('in-skip',{why:'dial-only'});return;}
  sfCall='in';
  s.on('peerconnection',ev=>sfAttachAudio(ev.peerconnection));
  sfBindSession(s);
  sfOpen=true;
  sfTone('ring');
  sfRender();
  if(sfDialCall){
    const d=sfDialCall;
    if(!document.hidden)setTimeout(()=>{if(sfSession===s&&sfCall==='in'){sfAnswer();sfLiveBeep();}},500);
    if(typeof cdIncoming==='function'){try{cdIncoming(d);}catch(x){}}
  }else{
    const rc=sfRecall;
    if(rc&&!document.hidden)setTimeout(()=>{if(sfSession===s&&sfCall==='in'){sfAnswer();sfLiveBeep();}},500);
    if(typeof cdIncomingAny==='function'){try{cdIncomingAny(num,s,rc);}catch(x){}}
  }
}

/* ЗАКАЗ, ИЗ КАРТОЧКИ КОТОРОГО ЗВОНЯТ. Номер подставляется кнопкой «Позвонить» в карточке;
   если человек наберёт этот же номер руками из панели — заказ всё равно привяжется.
   Станции заказ уходит заголовком X-Jy-Order: по нему звонок и запись попадают в «Историю». */
let sfCard=null;      // {num:'7XXXXXXXXXX', orderId}
/* НОМЕР КЛИЕНТА В ПАНЕЛИ ТЕЛЕФОНА скрыт у тех, кому в «Телефонии» не открыты номера (telMaskOn, js/23):
   вместо номера «Клиент · •••• 1234». Набранное руками в поле человек видит — это он сам и ввёл. */
function sfMask(){return typeof telMaskOn==='function'&&telMaskOn()&&!sfCourier;}
function sfPeerText(num){
  const d=String(num||'').replace(/\D/g,'');
  if(d.length>=10&&sfMask())return 'Клиент · •••• '+d.slice(-4);
  return String(num||'');
}
let sfPending='';     // номер из карточки, который ждёт кнопки «Позвонить» (когда номер скрыт и в поле не пишется)
/* КЛИЕНТАМ ПАРТНЁРОВ С ОТМЕТКОЙ «НЕ ЗВОНИТЬ» (warehouse_partners.no_calls, сейчас Vector; 15.12.2026)
   номер проверяет база (tel_phone_no_call): есть заказ этого партнёра на этот номер — звонка нет.
   Ответ помним до перезагрузки страницы; сбой проверки звонок не останавливает. */
const SF_NOCALL={};
async function sfNoCall(raw){
  const d=String(raw||'').replace(/\D/g,'');if(d.length<10)return false;const k=d.slice(-10);
  if(k in SF_NOCALL)return SF_NOCALL[k];
  try{const r=await sb.rpc('tel_phone_no_call',{p_phone:k});if(r.error)return false;SF_NOCALL[k]=!!r.data;return !!r.data;}catch(_){return false;}
}
const SF_NOCALL_MSG='Этому клиенту звонить нельзя: заказ партнёра, которому мы не звоним (Vector)';
async function sfDial(raw,opts){
  if(sfState!=='online'||sfSession)return;
  if(await sfNoCall(raw)){sfNote=SF_NOCALL_MSG;sfRender();toast(SF_NOCALL_MSG,7000);return;}
  if(sfState!=='online'||sfSession)return;
  // Оставляем только то, что бывает в номере. Пробелы, скобки и дефисы человек вставляет
  // вместе с номером из карточки — их просто убираем.
  const num=String(raw||'').replace(/[^\d+*#]/g,'');
  if(!num){sfNote='Введите номер';sfRender();return;}
  sfPeer=sfPeerText(num);sfCall='out';sfNote='';sfPending='';
  let orderId=(opts&&opts.orderId)||'';
  if(!orderId&&sfCard&&sfCard.num.slice(-10)===num.replace(/\D/g,'').slice(-10))orderId=sfCard.orderId||'';
  const hdr=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(orderId)?['X-Jy-Order: '+orderId.toLowerCase()]:[];
  let s;
  try{
    s=sfUA.call('sip:'+num+'@'+sfDomain,{
      extraHeaders:hdr,
      mediaConstraints:{audio:sfMic(),video:false},
      pcConfig:SF_PC,
      rtcOfferConstraints:{offerToReceiveAudio:true,offerToReceiveVideo:false},
    });
  }catch(e){sfCall='';sfNote='Не удалось начать звонок';sfRender();return;}
  sfBindSession(s);
  sfAttachAudio(s.connection);
  sfRender();
}

function sfAnswer(){
  if(!sfSession||sfCall!=='in')return;
  sfStopTone();
  try{sfSession.answer({mediaConstraints:{audio:sfMic(),video:false},pcConfig:SF_PC});}catch(e){}
}
function sfHangup(){
  sfStopTone();
  try{if(sfSession)sfSession.terminate();}catch(e){}
}
function sfToggleMute(){
  if(!sfSession||sfCall!=='talk')return;
  sfMuted=!sfMuted;
  try{sfMuted?sfSession.mute({audio:true}):sfSession.unmute({audio:true});}catch(e){}
  sfRender();
}
function sfSendKey(k){
  if(!sfSession||sfCall!=='talk')return;
  try{sfSession.sendDTMF(k,{transportType:'RFC2833'});}catch(e){}
}

function sfDur(){
  const n=Math.max(0,Math.floor((Date.now()-sfStart)/1000));
  return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
// Тикает ОДНА строка, а не вся панель: полная перерисовка раз в секунду сбивала бы нажатия.
function sfTickTimer(){const el=document.getElementById('sfDur');if(el)el.textContent=sfDur();}

/* ---------- Гудки ---------- */

/* Звук вызова делаем сами, генератором: файла рингтона нет, а входящий без звука оператор
   просто не заметит. Браузер может не дать звук, пока человек ни разу не нажал на странице
   (после перезагрузки с автовозвратом на линию) — тогда остаётся мигающая кнопка. */
function sfTone(kind){
  sfStopTone();
  // у курьера гудок — запись в плеере sfRingEl, она уже крутится беззвучно (sfEarlyAudio)
  if(sfCourier&&sfRingOn&&kind!=='ring'){
    const r=document.getElementById('sfRingEl');
    if(r){
      try{r.currentTime=0;r.muted=false;if(r.paused){const p=r.play();if(p&&p.catch)p.catch(()=>{});}}catch(e){}
      sfToneNodes={ring:true};
      return;
    }
  }
  try{
    if(!sfAudioCtx)sfAudioCtx=new (window.AudioContext||window.webkitAudioContext)();
    if(sfAudioCtx.state==='suspended')sfAudioCtx.resume().catch(()=>{});
    const ctx=sfAudioCtx;
    const osc=ctx.createOscillator(), gain=ctx.createGain();
    osc.frequency.value=kind==='ring'?480:425;
    gain.gain.value=0;
    osc.connect(gain);gain.connect(ctx.destination);osc.start();
    sfToneNodes={osc,gain};
    const vol=kind==='ring'?0.18:0.07;
    // вызов: секунда звука, три тишины; гудок ожидания — как у обычной линии
    const on=1000, period=4000;
    const beat=()=>{
      if(!sfToneNodes)return;
      gain.gain.setValueAtTime(vol,ctx.currentTime);
      gain.gain.setValueAtTime(0,ctx.currentTime+on/1000);
    };
    beat();
    sfToneTimer=setInterval(beat,period);
  }catch(e){}
}
/* Короткие гудки «занято» после того, как клиент положил трубку: три сигнала 425 Гц по 0,25 с. */
function sfHangBeep(){
  try{
    if(!sfAudioCtx)sfAudioCtx=new (window.AudioContext||window.webkitAudioContext)();
    if(sfAudioCtx.state==='suspended')sfAudioCtx.resume().catch(()=>{});
    const ctx=sfAudioCtx,osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.frequency.value=425;gain.gain.value=0;osc.connect(gain);gain.connect(ctx.destination);
    const t0=ctx.currentTime+0.05;
    for(let i=0;i<3;i++){gain.gain.setValueAtTime(0.16,t0+i*0.5);gain.gain.setValueAtTime(0,t0+i*0.5+0.25);}
    osc.start(t0);osc.stop(t0+1.6);
    osc.onended=()=>{try{osc.disconnect();gain.disconnect();}catch(e){}};
  }catch(e){}
}
/* СИГНАЛ «КЛИЕНТ НА ЛИНИИ» (17.12.2026). Звонок обзвона и автоперезвона телефон берёт сам — оператор мог не заметить
   подключения и молчать, пока клиент говорит «Алло?» и кладёт трубку. Два высоких коротких писка, тост и вибрация. */
function sfLiveBeep(){
  try{
    if(!sfAudioCtx)sfAudioCtx=new (window.AudioContext||window.webkitAudioContext)();
    if(sfAudioCtx.state==='suspended')sfAudioCtx.resume().catch(()=>{});
    const ctx=sfAudioCtx,osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.frequency.value=880;gain.gain.value=0;osc.connect(gain);gain.connect(ctx.destination);
    const t0=ctx.currentTime+0.05;
    for(let i=0;i<2;i++){gain.gain.setValueAtTime(0.14,t0+i*0.22);gain.gain.setValueAtTime(0,t0+i*0.22+0.12);}
    osc.start(t0);osc.stop(t0+0.6);
    osc.onended=()=>{try{osc.disconnect();gain.disconnect();}catch(e){}};
  }catch(e){}
  try{navigator.vibrate&&navigator.vibrate(150);}catch(e){}
  try{typeof toast==='function'&&toast('📞 Клиент на линии — говорите');}catch(e){}
}
function sfStopTone(){
  clearInterval(sfToneTimer);sfToneTimer=null;
  if(sfToneNodes&&sfToneNodes.ring){
    const r=document.getElementById('sfRingEl');if(r){try{r.muted=true;}catch(e){}}
    sfToneNodes=null;return;
  }
  if(sfToneNodes){try{sfToneNodes.osc.stop();sfToneNodes.osc.disconnect();sfToneNodes.gain.disconnect();}catch(e){}sfToneNodes=null;}
}

/* ---------- Отрисовка ---------- */

const SF_ICON='<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.6 3.5h2.2c.4 0 .8.3.9.7l.8 3.1c.1.4 0 .8-.3 1L8.7 9.6a11.5 11.5 0 005.7 5.7l1.3-1.5c.3-.3.7-.4 1-.3l3.1.8c.4.1.7.5.7.9v2.2c0 1.1-.9 2.1-2.1 2.1C10.8 19.5 4.5 13.2 4.5 5.6c0-1.2 1-2.1 2.1-2.1z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function sfStateText(){
  if(sfState==='online')return 'На линии';
  if(sfState==='connecting')return 'Подключаемся…';
  if(sfState==='error')return 'Нет связи';
  return 'Не на линии';
}

function sfPanelHtml(){
  const ext=sfOp?sfOp.extension:'';
  let body='';
  if(sfCall==='in'){
    body=`<div class="sf-peer">${esc(sfPeer||'неизвестный')}</div>
      <div class="sf-sub">Входящий звонок</div>
      <div class="sf-row">
        <button type="button" class="sf-btn sf-ok" data-sf="answer">Ответить</button>
        <button type="button" class="sf-btn sf-no" data-sf="hangup">Отклонить</button>
      </div>`;
  }else if(sfCall==='out'){
    body=`<div class="sf-peer">${esc(sfPeer)}</div>
      <div class="sf-sub">Вызов…</div>
      <div class="sf-row"><button type="button" class="sf-btn sf-no" data-sf="hangup">Отменить</button></div>`;
  }else if(sfCall==='talk'){
    const keys=['1','2','3','4','5','6','7','8','9','*','0','#'];
    body=`<div class="sf-peer">${esc(sfPeer)}</div>
      <div class="sf-sub">Разговор · <span id="sfDur">${sfDur()}</span>${sfMuted?' · микрофон выключен':''}</div>
      ${sfLvl?`<div class="sf-lvl" title="Громкость вашего голоса в разговоре"><span>Ваш голос</span><b><i id="sfLvlBar" style="width:${sfLvl.w||0}%"></i></b></div><div id="sfLvlWarn" class="sf-note">${esc(sfLvl.warn||'')}</div>`:''}
      <div class="sf-row">
        <button type="button" class="sf-btn${sfMuted?' sf-on':''}" data-sf="mute">${sfMuted?'Включить микрофон':'Выключить микрофон'}</button>
        <button type="button" class="sf-btn" data-sf="keys">Клавиши</button>
      </div>
      ${sfKeys?`<div class="sf-keys">${keys.map(k=>`<button type="button" data-sfkey="${k}">${k}</button>`).join('')}</div>`:''}
      <div class="sf-row"><button type="button" class="sf-btn sf-no" data-sf="hangup">Завершить</button></div>`;
  }else if(sfState==='online'){
    body=`<div class="sf-dial">
        <input id="sfNum" type="tel" inputmode="tel" autocomplete="off" placeholder="Номер" value="${esc(sfNum)}">
        <button type="button" class="sf-btn sf-ok" data-sf="dial">Позвонить</button>
      </div>
      ${sfPending&&sfMask()?`<div class="sf-note">Номер клиента подставлен (•••• ${esc(sfPending.slice(-4))}) — нажмите «Позвонить».</div>`:''}
      ${sfNote?`<div class="sf-note">${esc(sfNote)}</div>`:''}
      <div class="sf-hint">Коллеге — его внутренний номер. 600 — проверка звука, 601 — точное время.</div>
      ${sfMicHtml()}`;
  }else{
    body=`${sfErr?`<div class="sf-note">${esc(sfErr)}</div>`:''}
      <div class="sf-hint">${sfState==='connecting'?'Соединяемся с сервером телефонии…'
        :'Пока вы не на линии, звонки к вам не приходят.'}</div>`;
  }
  const toggle=sfCall?'':(sfState==='off'||sfState==='error'
    ? '<button type="button" class="sf-btn sf-ok sf-wide" data-sf="on">Выйти на линию</button>'
    : '<button type="button" class="sf-btn sf-wide" data-sf="off">Уйти с линии</button>');
  return `<div class="sf-panel" role="dialog" aria-label="Телефон">
      <div class="sf-head">
        <span class="sf-dot sf-${sfState}"></span>
        <b>Телефон${ext?' · '+esc(ext):''}</b>
        <span class="sf-state">${esc(sfStateText())}</span>
        <button type="button" class="sf-x" data-sf="close" aria-label="Свернуть">×</button>
      </div>
      <div class="sf-body">${body}${toggle}</div>
    </div>`;
}

function sfRender(){
  // кабинет доставщика рисует свой экран звонка и узнаёт о каждой смене состояния отсюда
  if(typeof window.sfHook==='function'){try{window.sfHook();}catch(e){}}
  const box=document.getElementById('sfBox');
  if(!box)return;
  // Поле номера может быть в фокусе: запоминаем набранное и каретку, чтобы перерисовка
  // от события АТС не стёрла полномера.
  const cur=document.getElementById('sfNum');
  const hadFocus=cur&&document.activeElement===cur;
  if(cur)sfNum=cur.value;
  const fabCls='sf-fab sf-'+sfState+(sfCall==='in'?' sf-ringing':'')+(sfCall?' sf-incall':'');
  const title='Телефон — '+sfStateText().toLowerCase();
  box.innerHTML=(sfOpen?sfPanelHtml():'')
    +`<button type="button" class="${fabCls}" data-sf="toggle" title="${esc(title)}" aria-label="${esc(title)}">${SF_ICON}<span class="sf-dot sf-${sfState}"></span></button>`;
  document.getElementById('sfRoot').classList.toggle('sf-busy',!!sfCall);
  sfSyncTab();
  const inp=document.getElementById('sfNum');
  if(inp){
    inp.oninput=()=>{sfNum=inp.value;};
    inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();sfNum=inp.value;sfDial(String(sfNum||'').trim()?sfNum:(sfPending||sfNum));}};
    if(hadFocus){inp.focus();try{inp.setSelectionRange(inp.value.length,inp.value.length);}catch(e){}}
  }
}

// Один слушатель на всё: панель перерисовывается часто, и вешать обработчики на каждую
// кнопку заново незачем (тот же приём, что у кнопки «скопировать»).
document.addEventListener('click',e=>{
  const key=e.target.closest&&e.target.closest('#sfRoot [data-sfkey]');
  if(key){sfSendKey(key.dataset.sfkey);return;}
  const b=e.target.closest&&e.target.closest('#sfRoot [data-sf]');
  if(!b)return;
  const a=b.dataset.sf;
  if(a==='toggle'){sfOpen=!sfOpen;sfRender();if(sfOpen){if(sfMics===null)sfMicsLoad();const i=document.getElementById('sfNum');if(i)i.focus();}}
  else if(a==='close'){sfOpen=false;sfRender();}
  else if(a==='on')sfGoOnline(true);
  else if(a==='off')sfGoOffline();
  else if(a==='dial'){const i=document.getElementById('sfNum');const v=i?i.value:sfNum;sfDial(String(v||'').trim()?v:(sfPending||v));}
  else if(a==='answer')sfAnswer();
  else if(a==='hangup')sfHangup();
  else if(a==='mute')sfToggleMute();
  else if(a==='keys'){sfKeys=!sfKeys;sfRender();}
});

/* ================= ОБРАТНЫЙ ЗВОНОК =================
   Решение владельца 23.11.2026 для курьеров: кнопка в карточке → станция звонит САМОМУ
   сотруднику на мобильный → он берёт трубку → станция набирает клиента и соединяет.
   Клиент видит номер компании, разговор пишется, приложение ставить не нужно.

   Телефон в браузере (всё, что выше в этом файле) курьеру не годится: погас экран —
   оборвался WebSocket. А здесь от браузера нужен один запрос, дальше всё делает станция.

   НОМЕРА В ЗАПРОСЕ НЕТ — уходит только id заказа или заявки. Свой номер и номер клиента мост
   достаёт из базы сам и токеном вызывающего: иначе это был бы бесплатный телефон «звони
   куда хочешь за счёт компании».

   КНОПКИ НЕТ, ПОКА НЕТ ЛИНИИ. Мост отвечает на /api/call/status, готова ли линия оператора
   связи; до этого кнопка не рисуется вовсе — кнопка, которая не может сработать, хуже её
   отсутствия. Подключили линию — она появится сама, без выкладки CRM. */
let cbReady=null;                 // null — ещё не спрашивали
async function cbBoot(){
  if(cbReady!==null)return;
  cbReady=false;
  try{
    const r=await fetch(SF_BRIDGE+'/api/call/status');
    const j=await r.json();
    cbReady=!!(j&&j.callback);
    // номер компании для звонка курьера «через номер компании» (кабинет доставщика, js/41)
    window.cbDial=(j&&typeof j.through==='string'&&/^\+7\d{10}$/.test(j.through))?j.through:'';
  }catch(e){cbReady=false;}
  // Карточки уже нарисованы без кнопки — перерисуем, если линия есть и человек не занят.
  if(cbReady&&typeof render==='function'&&typeof canAutoRefresh==='function'&&canAutoRefresh())render();
}
/* КУРЬЕР-ЗАБОРЩИК ЧЕРЕЗ СТАНЦИЮ НЕ ЗВОНИТ (решение владельца 30.11.2026): звонки клиентам —
   у курьеров по заказам и у сотрудников. Заборщик — тип курьера `pickup` в карточке сотрудника,
   а при пустом типе — роль с «заборщ» в названии (у доставщиков тип часто не заполнен).
   То же правило стоит в мосте (/api/call/callback): кнопку можно обойти, отказ сервера — нет. */
function callPickupCourier(){
  if(typeof isCourierBase!=='function'||!S.me||!isCourierBase())return false;
  if(S.me.courier_kind)return S.me.courier_kind==='pickup';
  const r=(S.roles||[]).find(x=>x.id===S.me.role_id);
  return /заборщ/i.test((r&&r.name)||'');
}
// kind: 'order' — звонок клиенту по заказу. По заявке на забор ('pickup') кнопки больше нет.
function cbBtn(kind,id){
  if(!cbReady||!id||kind!=='order'||callPickupCourier())return '';
  return `<button type="button" class="cb-btn" data-cb="${kind}:${esc(id)}" title="Станция позвонит вам и соединит с клиентом">📞 Позвонить через станцию</button>`;
}
async function cbCall(btn){
  const [kind,id]=String(btn.dataset.cb||'').split(':');
  if(!id||btn.disabled)return;
  btn.disabled=true;
  const was=btn.textContent;btn.textContent='Соединяем…';
  // 8 секунд — столько же держит мост: двойное нажатие не должно поднять два звонка клиенту
  setTimeout(()=>{btn.disabled=false;btn.textContent=was;},8000);
  try{
    const {data:sess}=await sb.auth.getSession();
    const token=sess&&sess.session?sess.session.access_token:'';
    const r=await fetch(SF_BRIDGE+'/api/call/callback',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify(kind==='pickup'?{pickup_id:id}:{order_id:id})});
    const j=await r.json().catch(()=>({}));
    if(!r.ok||!j.ok){toast((j&&j.message)||'Не получилось позвонить — попробуйте ещё раз',6000);return;}
    toast(j.message||'Сейчас вам позвонит станция — возьмите трубку',6000);
    // След в журнале: кто и по какому заказу звонил. Сам разговор пишет станция.
    if(typeof logAction==='function')logAction('call',kind==='pickup'?'pickups':'orders',{entity_id:id,entity_label:'обратный звонок через станцию'});
  }catch(e){toast('Нет связи с сервером телефонии',5000);}
}
// Один слушатель на страницу и в фазе ПЕРЕХВАТА: кнопка живёт внутри карточки, у которой
// свой обработчик раскрытия, — без остановки всплытия нажатие заодно раскрывало бы её.
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-cb]');
  if(!b)return;
  e.preventDefault();e.stopPropagation();
  cbCall(b);
},true);

/* ================= «ПОЗВОНИТЬ» В КАРТОЧКЕ ЗАКАЗА (28.11.2026) =================
   Одна кнопка на все разделы: «Заказы заборов», Барахолка, SPA трафик. Номер берётся из
   карточки, набирать ничего не нужно.
   • Сотрудник с телефоном в CRM (есть во вкладке «Операторы») — звонок идёт из браузера.
   • Остальные, в первую очередь курьеры, — обратный звонок: станция звонит человеку на
     мобильный и соединяет с клиентом. Клиент в обоих случаях видит номер компании.
   Кнопки нет вовсе, если человеку звонить нечем: ни телефона в CRM, ни линии. */
function callAvailable(){return !callPickupCourier()&&(!!sfOp||!!cbReady);}
// field — id поля с телефоном: тогда берём то, что в нём набрано СЕЙЧАС, а не сохранённое.
function callBtn(phone,orderId,field){
  if(!callAvailable())return '';
  const d=typeof phoneStored==='function'?phoneStored(String(phone||'')):String(phone||'').replace(/\D/g,'').slice(-10);
  if(!d&&!field)return '';
  return `<button type="button" class="call-btn" data-call="${esc(d)}" data-callorder="${esc(orderId||'')}"${field?` data-callfield="${esc(field)}"`:''} title="Позвонить клиенту">${SF_ICON}<span>Позвонить</span></button>`;
}
async function callFromCard(btn){
  let raw=btn.dataset.call||'';
  if(btn.dataset.callfield){
    const f=document.getElementById(btn.dataset.callfield);
    const live=f?(f.dataset.phone||f.value||''):'';
    if(String(live).replace(/\D/g,'').length)raw=live;
  }
  const d=String(raw).replace(/\D/g,'');
  const num=d.length===10?d:(d.length===11&&(d[0]==='7'||d[0]==='8')?d.slice(1):'');
  if(!num){toast('В карточке нет номера телефона или он записан не полностью',5000);return;}
  const orderId=btn.dataset.callorder||'';
  if(await sfNoCall(num)){toast(SF_NOCALL_MSG,7000);return;}
  if(sfOp){
    sfCard={num:'7'+num,orderId};
    if(sfMask()){sfNum='';sfPending='7'+num;}else{sfNum='7'+num;sfPending='';}
    sfOpen=true;
    if(sfSession){sfRender();toast('Сначала завершите текущий разговор');return;}
    // Кнопка телефона вне «Телефонии» скрыта — говорим, где выйти на линию.
    if(sfState!=='online'){sfRender();toast(S.tab==='telephony'?'Номер подставлен. Нажмите «Выйти на линию», затем «Позвонить»':'Вы не на линии. Откройте раздел «Звонки», нажмите на телефон справа внизу и «Выйти на линию» — номер уже подставлен',8000);return;}
    sfDial('7'+num,{orderId});
    return 'dial';
  }
  if(cbReady&&orderId){
    btn.dataset.cb='order:'+orderId;
    await cbCall(btn);
    delete btn.dataset.cb;
    return;
  }
  toast('Звонки из CRM вам не подключены — попросите администратора добавить вас в «Настройки» → «Операторы»',7000);
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-call]');
  if(!b)return;
  e.preventDefault();e.stopPropagation();
  // звонок из грида Fullfilment: вместе с набором открываем окошко заказа (inbCallCard в js/37-cpa.js)
  const inb=b.dataset.callinb||'',ord=b.dataset.callord||'';      // ord — кнопка в гриде «Заказов» (ordersCallCard в js/11-zakazy.js)
  Promise.resolve(callFromCard(b)).then(r=>{
    if(r!=='dial')return;
    if(inb&&typeof inbCallCard==='function')inbCallCard(inb);
    else if(ord&&typeof ordersCallCard==='function')ordersCallCard(ord);
  }).catch(()=>{});
},true);

/* ЗАПИСЬ РАЗГОВОРА. Файл лежит на сервере станции; мост отдаёт его только сотруднику,
   которому база разрешила слушать. Поэтому качаем с токеном входа и играем из памяти,
   а не ссылкой — ссылку можно было бы переслать кому угодно. */
function telRecBtn(callId){
  return `<button type="button" class="rec-btn" data-rec="${esc(callId)}" title="Прослушать запись разговора">▶ Слушать</button>`;
}
async function telRecPlay(btn){
  const id=btn.dataset.rec;
  if(!id||btn.disabled)return;
  btn.disabled=true;const was=btn.textContent;btn.textContent='Загружаю…';
  try{
    const {data:sess}=await sb.auth.getSession();
    const token=sess&&sess.session?sess.session.access_token:'';
    const r=await fetch(SF_BRIDGE+'/api/call/rec?id='+encodeURIComponent(id),{headers:{Authorization:'Bearer '+token}});
    if(!r.ok){
      const j=await r.json().catch(()=>({}));
      toast((j&&j.message)||'Запись не открылась',6000);
      btn.disabled=false;btn.textContent=was;return;
    }
    const url=URL.createObjectURL(await r.blob());
    const a=document.createElement('audio');
    a.controls=true;a.autoplay=true;a.src=url;a.className='rec-audio';
    btn.replaceWith(a);
  }catch(e){
    toast('Нет связи с сервером телефонии',5000);
    btn.disabled=false;btn.textContent=was;
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('[data-rec]');
  if(!b)return;
  e.preventDefault();e.stopPropagation();
  telRecPlay(b);
},true);

/* ПЕРЕТАСКИВАНИЕ КНОПКИ ТЕЛЕФОНА (09.12.2026): кнопку можно утащить пальцем или мышью куда удобно,
   место помнит браузер (localStorage sfPos — левый верхний угол кнопки). Панель открывается в ту
   сторону, где больше места: кнопка слева — панель от левого края, кнопка сверху — панель под ней.
   Короткое нажатие без сдвига по-прежнему открывает панель. */
const SF_POS_KEY='sfPos', SF_FAB=52;
let sfDrag=null, sfJustDragged=false;
function sfPosGet(){try{const p=JSON.parse(localStorage.getItem(SF_POS_KEY)||'null');return p&&isFinite(p.x)&&isFinite(p.y)?p:null;}catch(e){return null;}}
function sfPosApply(p){
  const r=document.getElementById('sfRoot');if(!r)return;
  p=p||sfPosGet();
  if(!p){r.style.left=r.style.top=r.style.right=r.style.bottom='';r.classList.remove('sf-left','sf-top');return;}
  const W=window.innerWidth,H=window.innerHeight;
  const x=Math.min(Math.max(4,p.x),W-SF_FAB-4), y=Math.min(Math.max(4,p.y),H-SF_FAB-4);
  const left=x+SF_FAB/2<W/2, top=y+SF_FAB/2<H/2;
  if(left){r.style.left=x+'px';r.style.right='auto';}else{r.style.right=(W-x-SF_FAB)+'px';r.style.left='auto';}
  if(top){r.style.top=y+'px';r.style.bottom='auto';}else{r.style.bottom=(H-y-SF_FAB)+'px';r.style.top='auto';}
  r.classList.toggle('sf-left',left);r.classList.toggle('sf-top',top);
}
document.addEventListener('pointerdown',e=>{
  const f=e.target.closest&&e.target.closest('#sfRoot .sf-fab');if(!f||e.button>0)return;
  const rc=f.getBoundingClientRect();
  sfDrag={sx:e.clientX,sy:e.clientY,fx:rc.left,fy:rc.top,moved:false};
},true);
document.addEventListener('pointermove',e=>{
  if(!sfDrag)return;
  const dx=e.clientX-sfDrag.sx, dy=e.clientY-sfDrag.sy;
  if(!sfDrag.moved&&Math.hypot(dx,dy)<6)return;
  sfDrag.moved=true;
  sfDrag.p={x:sfDrag.fx+dx,y:sfDrag.fy+dy};
  sfPosApply(sfDrag.p);
  if(e.cancelable)e.preventDefault();
},{passive:false});
const sfDragEnd=()=>{
  if(!sfDrag)return;
  if(sfDrag.moved&&sfDrag.p){
    try{localStorage.setItem(SF_POS_KEY,JSON.stringify({x:Math.round(sfDrag.p.x),y:Math.round(sfDrag.p.y)}));}catch(e){}
    sfJustDragged=true;setTimeout(()=>{sfJustDragged=false;},400);
  }
  sfDrag=null;
};
document.addEventListener('pointerup',sfDragEnd);
document.addEventListener('pointercancel',sfDragEnd);
// после перетаскивания отпущенная кнопка не должна открывать/закрывать панель
document.addEventListener('click',e=>{
  if(sfJustDragged&&e.target.closest&&e.target.closest('#sfRoot .sf-fab')){e.stopPropagation();e.preventDefault();sfJustDragged=false;}
},true);
window.addEventListener('resize',()=>sfPosApply());
