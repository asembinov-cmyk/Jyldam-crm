
/* ================= SUPABASE ================= */
const SUPABASE_URL='https://tdexhspesodslwgbxojw.supabase.co';
const SUPABASE_ANON='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRkZXhoc3Blc29kc2x3Z2J4b2p3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIyMTcxOTMsImV4cCI6MjA5Nzc5MzE5M30.QojVMQAWzINufmqdI5nEL-gX_UsIZV8Nq48-3Fn6YoE';
// сессия входа — localStorage (переживает закрытие/сворачивание вкладки, критично для курьеров
// на телефоне: sessionStorage там часто стирается, когда браузер уходит в фон). Раньше пробовали
// sessionStorage ради независимости вкладок друг от друга, но это ломало вход у курьеров на мобильных —
// стабильность входа важнее. Для одновременной работы под разными аккаунтами в разных вкладках на
// компьютере есть обходной путь — приватное окно браузера.
const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON,{
  auth:{storage:window.localStorage,persistSession:true,autoRefreshToken:true},
});
let _partnerQR=''; // текущий QR-код партнёра (кабинет по ?p=)

const $=id=>document.getElementById(id);
/* ── ЧАСЫ КОМПЬЮТЕРА МОГУТ ВРАТЬ ──
   «Сегодня» во всей системе считается от часов того компьютера, за которым сидят:
   очередь «Заполнения», статистика за день, даты по умолчанию в заявках и заказах.
   27.09.2026 у сотрудницы ноутбук показывал 28-е — и она видела пустую очередь и ноль
   заполненных, пока у всех остальных было нормально. Понять это по экрану невозможно.

   Поэтому при входе спрашиваем время у сервера (заголовок Date любого ответа) и дальше
   считаем «сейчас» с поправкой. Не получилось спросить — работаем как раньше, по местным. */
let _serverSkewMs=0;
const nowMs=()=>Date.now()+_serverSkewMs;
// Время сервера берём из ТОКЕНА СЕССИИ, а не из заголовка Date ответа.
//
// Сначала я читал `res.headers.get('date')` — и это не работало молча: браузер не отдаёт
// заголовок Date при запросе на другой домен (он не входит в список разрешённых, а Supabase
// его не открывает). Проверка показала ровно два видимых заголовка: content-length и
// content-type. Поправка всегда выходила нулевой, и сбитые часы так и оставались сбитыми.
//
// Токен же выдаёт сам сервер и кладёт внутрь `iat` — момент выдачи по ЕГО часам. Обновляем
// сессию (её всё равно обновляет библиотека) и сравниваем со своими.
function jwtIssuedAt(token){
  try{
    const p=JSON.parse(atob(String(token).split('.')[1].replace(/-/g,'+').replace(/_/g,'/')));
    return (p&&p.iat)?p.iat*1000:0;
  }catch(e){return 0;}
}
async function syncServerTime(){
  try{
    let iat=0,fromFresh=false;
    try{
      const {data:fresh}=await sb.auth.refreshSession();
      if(fresh&&fresh.session&&fresh.session.access_token){iat=jwtIssuedAt(fresh.session.access_token);fromFresh=!!iat;}
    }catch(e){console.warn('refreshSession',e);}
    if(!iat){
      const {data:cur}=await sb.auth.getSession();
      if(cur&&cur.session)iat=jwtIssuedAt(cur.session.access_token);
    }
    if(!iat)return;
    const skew=iat-Date.now();
    // Свежий токен выдан секунду назад — поправке можно верить целиком. Старый мог пролежать
    // почти час, поэтому берём его, только если расхождение заведомо больше этой погрешности.
    if(fromFresh||Math.abs(skew)>6*3600000)_serverSkewMs=skew;
    const dayOf=ms=>{const d=new Date(ms);const o=d.getTimezoneOffset();
      return new Date(d.getTime()-o*60000).toISOString().slice(0,10);};
    if(dayOf(Date.now())!==dayOf(Date.now()+_serverSkewMs)){
      console.warn('Часы компьютера:',dayOf(Date.now()),'сервер:',dayOf(Date.now()+_serverSkewMs));
      setTimeout(()=>{try{toast(`Часы этого компьютера показывают ${dayOf(Date.now())}, а на сервере `
        +`${dayOf(Date.now()+_serverSkewMs)}. Система считает по серверной дате — поправьте дату и время в настройках компьютера.`,15000);}catch(e){}},1500);
    }
  }catch(e){console.warn('syncServerTime',e);}
}
const esc=s=>(s==null?'':String(s)).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

/* ---------- ДОСТУП В КАБИНЕТ ПАРТНЁРА ---------- */
// Код доступа — единственный пароль партнёра: ссылка ?p=КОД пускает в кабинет без логина,
// позволяет читать его заказы (ФИО, телефоны, адреса), вызывать курьера и менять заказы.
// Раньше код вписывал менеджер руками, а подсказка в поле предлагала «например 1001» —
// четыре цифры перебираются за минуты. Теперь код выдаётся криптостойким генератором.
// Алфавит без похожих друг на друга знаков (нет 0/o, 1/l/i) — чтобы код можно было
// продиктовать или переписать с экрана без ошибок.
const PARTNER_CODE_ALPHABET='23456789abcdefghjkmnpqrstuvwxyz';
function genPartnerCode(len){
  len=len||26;                       // 26 знаков по 31 варианту ≈ 128 бит, перебор невозможен
  const a=new Uint32Array(len);
  crypto.getRandomValues(a);         // именно crypto, а не Math.random: тот предсказуем
  let out='';
  for(let i=0;i<len;i++)out+=PARTNER_CODE_ALPHABET[a[i]%PARTNER_CODE_ALPHABET.length];
  return out;
}
function partnerCabinetLink(code){
  return location.origin+location.pathname+'?p='+encodeURIComponent(code||'');
}
// QR рисуем В БРАУЗЕРЕ. Раньше картинку заказывали у api.qrserver.com, передавая ссылку
// с кодом доступа прямо в адресе запроса — секрет партнёра уходил третьей стороне и
// оставался у неё в логах. Библиотека грузится только когда QR реально понадобился.
let _qrLibPromise=null;
function ensureQrLib(){
  if(window.qrcode)return Promise.resolve();
  if(!_qrLibPromise)_qrLibPromise=new Promise((resolve,reject)=>{
    const el=document.createElement('script');
    el.src='https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
    el.onload=()=>resolve();
    el.onerror=()=>{_qrLibPromise=null;reject(new Error('Не удалось загрузить библиотеку QR'));};
    document.head.appendChild(el);
  });
  return _qrLibPromise;
}
async function renderQrInto(img,text,size){
  if(!img)return false;
  try{
    await ensureQrLib();
    const qr=window.qrcode(0,'M');   // 0 — версия подбирается по длине данных
    qr.addData(String(text||''));
    qr.make();
    const cell=Math.max(3,Math.round((size||220)/qr.getModuleCount()));
    img.src=qr.createDataURL(cell,8);
    return true;
  }catch(e){console.error('QR',e);toast('Не удалось нарисовать QR-код');return false;}
}
const uidLocal=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
// ms — для длинных сообщений, которые не успеть прочитать за две секунды
// Двойное нажатие, посчитанное вручную по двум обычным click подряд.
//
// Штатное событие dblclick Safari на айфоне для строк таблицы отдаёт ненадёжно — на этом
// уже обожглись в «Сортировке». Два обычных click приходят всегда, и на телефоне, и мышью.
// Ложных срабатываний нет: при прокрутке click не приходит вовсе.
// Колонки товара, которые нужны списку. Специально БЕЗ photo: фото хранится прямо в строке
// товара картинкой в виде текста (300×300, десятки килобайт), и «звёздочка» тянула их все
// при каждом входе в систему — у всех сотрудников, включая курьеров, которые склад не
// открывают вовсе. Сами фото подгружаются только для видимой страницы списка и для
// открытой карточки (см. ensureProductPhotos).
const PRODUCT_LIST_COLS='id,name,partner_id,barcode,sku,category,stock,storage_cell,ket_sku,weight_dim_g,weight_fact_g';
/* ВЕС ТОВАРА (02.12.2026). У товара два веса, оба в ГРАММАХ: габаритный (products.weight_dim_g,
   считается по размерам) и фактический (weight_fact_g, с весов). Габаритный вес — длина × ширина ×
   высота в сантиметрах, делённые на 5000, это килограммы; в граммах — деление на 5. Пример
   владельца: 6 × 6 × 2 = 72 → 14 г. Делитель один на калькулятор в «Склад» → «Настройки» и на
   карточку товара. */
const VOL_WEIGHT_DIV=5000;
function numLoose(v){const s=String(v==null?'':v).trim().replace(/\s+/g,'').replace(',','.');if(!s)return null;const n=parseFloat(s);return isFinite(n)?n:NaN;}
function volWeightGrams(l,w,h){
  const n=[l,w,h].map(numLoose);
  if(n.some(x=>x==null||isNaN(x)||x<=0))return null;
  return Math.round(n[0]*n[1]*n[2]*1000/VOL_WEIGHT_DIV);
}
function productWeightReady(){return (S.products||[]).every(p=>p&&Object.prototype.hasOwnProperty.call(p,'weight_fact_g'));}
// вес одной штуки товара для реестра: фактический, а если его нет — габаритный; нет обоих — null
function productWeightG(p){
  if(!p)return null;
  const a=+p.weight_fact_g,b=+p.weight_dim_g;
  return a>0?a:(b>0?b:null);
}
// Подтягивает фото для указанных товаров — по требованию, одной пачкой. Уже загруженные
// не перезапрашиваются: photo остаётся в объекте товара до перезагрузки страницы.
async function ensureProductPhotos(ids){
  const need=[...new Set(ids)].filter(id=>{
    const p=(S.products||[]).find(x=>x.id===id);
    return p&&p.photo===undefined;
  });
  if(!need.length)return;
  try{
    for(let i=0;i<need.length;i+=200){
      const {data,error}=await sb.from('products').select('id,photo').in('id',need.slice(i,i+200));
      if(error){console.error('фото товаров',error);return;}
      (data||[]).forEach(r=>{const p=(S.products||[]).find(x=>x.id===r.id);if(p)p.photo=r.photo||null;});
      // Товары, которых база не вернула (например, строку удалили), оставляем с undefined —
      // это значит «не знаем», и сохранение карточки такое фото не тронет.
    }
  }catch(e){console.error('ensureProductPhotos',e);}
}
// «Сумма заказа» — одно правило на всю систему.
//
// В базе исторически ДВА поля: order_sum (то, что человек вводит в карточке) и cost (его
// копия). Сохранение давно пишет оба одинаково, но у старых заказов order_sum бывает
// пустым, а cost заполнен — тогда верное число лежит именно в cost.
//
// Раньше это разъезжалось прямо на экране: карточка и Калькуляция читали order_sum, а
// грид «Стоимость», плашка «Сумма доставки» и выгрузка Excel — cost. Один и тот же заказ
// показывал 1500 в карточке и 2000 в списке, а в Калькуляцию заказы с пустым order_sum
// попадали с нулевой выручкой, хотя деньги по ним были.
//
// Так же устроены печать бланков Казпочты и отправка в KET — теперь одинаково везде.
function orderSum(o){
  if(!o)return 0;
  if(o.order_sum!=null&&o.order_sum!=='')return parseFloat(o.order_sum)||0;
  if(o.cost!=null&&o.cost!=='')return parseFloat(o.cost)||0;
  return 0;
}
// ЦЕНЫ, КОТОРЫЕ ПРАВЯТ В «КАЛЬКУЛЯЦИИ»: надбавки за размер пакета (M и L к тарифу
// партнёра) и надбавка за перевес. Лежат в ОТДЕЛЬНОЙ таблице `pricing_settings`,
// а не в `calc_settings`, и это принципиально: `calc_settings` читают только по праву
// «Калькуляция», а размер пакета выбирает менеджер заказов, у которого его нет.
// Положи мы цены туда — у него надбавки молча стали бы нулевыми, и заказы размера M
// уходили бы по цене S. Поэтому читать `pricing_settings` может любой вошедший,
// а править — только по праву «Калькуляция» (см. db/15).
//
// Значения по умолчанию — ровно те, что были зашиты в коде до этой таблицы: если её
// нет или поле пустое, всё считается как раньше, а не по нулям.
const PRICING_DEFAULTS={
  size_mail_m:500, size_mail_l:1500,      // почта: надбавка к тарифу партнёра за M и L
  size_courier_m:2000, size_courier_l:4000, // курьер: то же
  weight_free_kg:2, weight_step_fee:100,  // перевес у почтовых: сверх скольких кг и
  bar_weight_free_kg:2, bar_weight_step_fee:100, // то же у Барахолки — СВОЯ пара (см. ниже) по сколько
};
function priceNorm(key){
  const p=S.pricing;
  if(p&&p[key]!=null&&p[key]!=='')return parseFloat(p[key])||0;
  return PRICING_DEFAULTS[key];
}
const pricingReady=()=>!!S.pricing; // таблицы нет — панель в «Калькуляции» не показываем
//
// У БАРАХОЛКИ НАДБАВКА ЗА ПЕРЕВЕС СНОВА ЕСТЬ — но только в КАРТОЧКЕ (21.10.2026).
//
// История поля такая: заведена 08.10, убрана 10.10 («в барахолке убери функцию, которая
// делала надбавку за вес»), возвращена 21.10 («за перевес надо так же, как в калькуляции
// барахолке внести: если больше 2 кг — такая-то сумма накидывается»). Колонки
// `bar_weight_free_kg` / `bar_weight_step_fee` (db/30) всё это время лежали в базе.
//
// ПОЧЕМУ ЭТО НЕ ПРОТИВОРЕЧИЕ. В октябре убирали начисление при ЗАГРУЗКЕ РЕЕСТРА: там в
// файле уже стоит посчитанная цена доставки вместе с перевесом, и CRM накидывала второй
// раз. Теперь заказы Барахолки заводят ещё и руками — сканером ШПИ, — и там считать
// перевес НЕКОМУ. Поэтому надбавка вернулась ровно в карточку: загрузка реестра её
// по-прежнему не трогает (она пишет сумму из файла как есть и `weightSurcharge` не зовёт).
// ВЕС ЗАКАЗА — всегда три знака после запятой.
//
// Кладовщик списывает с весов и часто отбрасывает хвостовые нули: набирает «1,3» вместо
// «1,300», «0,97» вместо «0,970». Число от этого не меняется (1,3 кг и 1,300 кг — одно и
// то же), но в списке рядом стоят «1,3», «0,97» и «2» — глазами их не сравнить, и не
// понять, всё ли записано до грамма. Поэтому показываем одинаково: ровно три знака.
//
// fmtWeight — для показа (запятая, как принято в русской записи).
// parseWeight — для чтения из поля: принимает и запятую, и точку, округляет до грамма.
function fmtWeight(w){
  if(w==null||w==='')return '';
  const n=parseFloat(String(w).replace(',','.'));
  if(isNaN(n))return '';
  return n.toFixed(3).replace('.',',');
}
function parseWeight(v){
  const raw=String(v==null?'':v).trim().replace(',','.');
  if(raw==='')return null;
  if(!/^\d*\.?\d*$/.test(raw))return NaN;   // буквы и прочий мусор — ошибка ввода
  const n=parseFloat(raw);
  if(isNaN(n)||n<0)return NaN;
  return Math.round(n*1000)/1000;            // до грамма, лишние знаки не храним
}
// ═══ БАРАХОЛКА — ОТДЕЛЬНАЯ ВЕТКА БИЗНЕСА ═══
//
// Решение владельца 02.10.2026: «это другая ветка бизнеса, и нам надо её считать и
// смотреть заказы отдельно». Реестровые заказы не должны пересекаться с заказами
// заборов НИ В ОДНОМ модуле.
//
// Признак один на всю систему — `orders.calc_group='baraholka'`. Он уже был (db/13) и по
// нему уже считает Калькуляция. Им же фильтруется новый модуль и им же эти заказы
// исключаются из остальных: ОДИН ключ на две задачи. Два разных ключа (например
// «загружен из Excel» для модуля и `calc_group` для денег) разошлись бы, и мешанина
// вернулась бы на то же место.
//
// Функция живёт ЗДЕСЬ, в ядре, а не в Калькуляции: её спрашивают модули, которые
// подключаются РАНЬШЕ (Сортировка, Центр контроля, меню).
//
// Поле может отсутствовать (db/13 не выполнен) — тогда признак всегда ложный, и все
// исключения ничего не исключают, то есть система работает как до Барахолки.
const isBaraholkaOrder=o=>String(o&&o.calc_group||'')==='baraholka';
// Заказы заборов и всё, что с ними связано. Барахолки здесь нет и быть не должно.
/* РАЗДЕЛЫ У СТАТУСОВ ЗАКАЗА (db/46). Сначала раздел делил статусы в обе стороны, но
   22.10.2026 владелец попросил: «сделай, чтобы все статусы видели, у кого есть доступ к
   модулю Барахолка». Поэтому правило теперь ОДНОСТОРОННЕЕ:

     в Барахолке видны ВСЕ статусы;
     в «Заказах заборов» скрыты те, что помечены как барахолочные.

   Так и честнее по жизни: Барахолка — почтовая ветка, через неё проходят и общие статусы,
   и свои, а вот курьерским заборам барахолочные статусы в списке ни к чему.
   Значение 'main' осталось от прежнего замысла и теперь означает то же, что пустое, —
   «виден везде»: отдельный статус, спрятанный от Барахолки, больше не нужен.
   Пока колонки нет (db/46 не выполнен), раздел всегда пуст и видно всё, как было. */
function statusSectionReady(){
  const s=(S.orderStatuses||[])[0];
  return !!s&&Object.prototype.hasOwnProperty.call(s,'section');
}
function statusSection(st){return String((st&&st.section)||'').trim();}
/* ТРИ НАБОРА СТАТУСОВ ЗАКАЗА (01.12.2026, таблица владельца «Статусы Заказов», db/85).
   Набор — колонка order_statuses.kind:
     courier — «JYLDAM к/с»: курьерские заказы в «Заказах»;
     cpa     — «СРА к/с»:    курьерские заказы в «СРА трафике»;
     post    — «Почта»:      почтовые заказы и там, и там (и вся Барахолка);
     пусто   — общий прежний статус («Получено от отправителя»): в «Заказах» виден у обоих типов.
   Названия в наборах ПОВТОРЯЮТСЯ («Новый», «Отказ», «Доставлен») — это разные строки с
   разными id, поэтому искать статус по одному названию без набора больше нельзя.
   Пока колонки kind нет, набор один и всё работает как раньше. */
const ORDER_STATUS_KINDS=[['courier','JYLDAM к/с'],['cpa','СРА к/с'],['post','Почта']];
function statusKindReady(){
  const s=(S.orderStatuses||[])[0];
  return !!s&&Object.prototype.hasOwnProperty.call(s,'kind');
}
function statusKind(st){const k=String((st&&st.kind)||'').trim();return ORDER_STATUS_KINDS.some(x=>x[0]===k)?k:'';}
function statusKindLabel(k){const f=ORDER_STATUS_KINDS.find(x=>x[0]===k);return f?f[1]:'Общие';}
// порядок в списке — поле «Порядок» (sort), при равенстве — по дате создания
function orderStatusesSorted(list){
  return (list||[]).slice().sort((a,b)=>{
    const x=a.sort==null||a.sort===''?1e9:+a.sort, y=b.sort==null||b.sort===''?1e9:+b.sort;
    if(x!==y)return x-y;
    return String(a.created_at||'').localeCompare(String(b.created_at||''));
  });
}
// набор по заказу: курьерская → 'courier', почтовая → 'post', тип ещё не выбран → '' (оба)
function orderStatusKindOf(o){
  if(!o||!o.delivery_id)return '';
  const d=(S.delivery||[]).find(x=>x.id===o.delivery_id);
  if(!d)return '';
  if(/курьер/i.test(d.name||''))return 'courier';
  if(/почт/i.test(d.name||''))return 'post';
  return '';
}
// статусы, которые можно выбрать у ЭТОГО заказа (или в этом разделе грида).
// opts.spa — «СРА трафик»: общих статусов там нет, раздел (Барахолка) не учитывается.
function orderStatusesFor(bar,kind,opts){
  opts=opts||{};
  let list=orderStatusesSorted(S.orderStatuses||[]);
  // сотруднику могут быть открыты не все статусы раздела (viewPrefs ниже)
  const vp=viewPrefs(opts.spa?'cpa':'orders');
  if(vp.st)list=list.filter(st=>vp.st.has(st.id));
  if(!bar&&!opts.spa&&statusSectionReady())list=list.filter(st=>statusSection(st)!=='baraholka');
  if(!statusKindReady())return list;
  if(bar)kind='post';                              // Барахолка вся почтовая
  return list.filter(st=>{
    const k=statusKind(st);
    if(!k)return !opts.spa;
    if(kind)return k===kind;
    return opts.spa?(k==='cpa'||k==='post'):k!=='cpa';   // тип доставки не выбран — оба набора раздела
  });
}
/* ЧТО СОТРУДНИК ВИДИТ В «ЗАКАЗАХ» И В «CPA ТРАФИКЕ» (02.12.2026, db/98). В карточке сотрудника
   администратор отмечает статусы, которые тот видит, и фильтры, которые ему показываются:
   profiles.view_prefs = {orders:{st:[id…],hide:[ключи]}, cpa:{…}}.
     st   — список id статусов; пусто — все. 'none' — заказы без статуса.
            Действует дважды: в гриде остаются только заказы с этими статусами, и в списках
            выбора статуса (ячейка, карточка, фильтр, массовая смена) — только они.
     hide — ключи фильтров, которые сотруднику не показываются (VIEW_FILTERS).
   Администратора настройка не касается. ОГРАНИЧЕНИЕ ТОЛЬКО В БРАУЗЕРЕ: правила базы прежние,
   как и у остальных прав на разделы. Настройка читается при входе — сотруднику, которому
   её поменяли, нужно обновить страницу. */
/* НАСТРОЙКИ ВИДА — ПО АККАУНТУ, А НЕ ПО БРАУЗЕРУ (просьба владельца 02.12.2026: «кто-то колонки
   переставляет — чтобы сохранялось только у него в аккаунте»). Порядок и ширина колонок гридов
   раньше лежали в localStorage под общим ключом: на общем компьютере один сотрудник менял вид
   всем, а на другом устройстве его собственный порядок терялся. Теперь они лежат в базе, в строке
   сотрудника (таблица user_prefs, db/101): читается один раз при входе (userPrefsLoad в loadMe),
   пишется функцией user_pref_set — она сливает ключ в свою строку и чужую тронуть не может.
   Копия в localStorage — под ключом С ИДЕНТИФИКАТОРОМ сотрудника: по ней вид сохраняется, даже
   если запись в базу не прошла. undefined — «сотрудник ещё ничего не настраивал». */
let _userPrefs=null;
function userPrefsLoaded(){return !!_userPrefs;}
function userPrefLocalKey(key){return 'up:'+((S.me&&S.me.id)||'anon')+':'+key;}
function userPref(key){
  if(_userPrefs&&Object.prototype.hasOwnProperty.call(_userPrefs,key))return _userPrefs[key];
  try{const v=localStorage.getItem(userPrefLocalKey(key));return v?JSON.parse(v):undefined;}catch(e){return undefined;}
}
function userPrefSet(key,val){
  if(!_userPrefs)_userPrefs={};
  _userPrefs[key]=val;
  try{localStorage.setItem(userPrefLocalKey(key),JSON.stringify(val));}catch(e){}
  if(!S.me||!S.me.id)return;
  try{sb.rpc('user_pref_set',{p_key:key,p_value:val}).then(r=>{if(r&&r.error)console.warn('user_pref_set',key,r.error.message);},e=>console.warn('user_pref_set',key,e));}
  catch(e){console.warn('user_pref_set',key,e);}
}
async function userPrefsLoad(){
  try{
    const {data,error}=await sb.from('user_prefs').select('prefs').eq('user_id',S.me.id).maybeSingle();
    _userPrefs=(!error&&data&&data.prefs&&typeof data.prefs==='object')?data.prefs:{};
  }catch(e){_userPrefs={};}
}
/* «СТАТУС ЗАКАЗА СРА к/с» В «CPA ТРАФИКЕ» УБРАН С ЭКРАНА (решение владельца 04.12.2026): в разделе остались
   статусы KET — «Статус отправки» и «Статус посылки», их теперь меняют прямо в ячейке. Колонки, фильтра, поля в
   карточке, пункта в «Изменить статус», списка в «Настройках» и галочек в карточке сотрудника нет.
   Поле inbound_orders.order_status_id и правила базы остались: по нему ставится время «Отправлен в нас. пункт
   получателя». Вернуть на экран — true. */
const INB_ORDER_STATUS_ON=false;
const VIEW_FILTERS={
  orders:[['status','Статус заказа'],['pickStatus','Статус заборщика'],['cstatus','Статус курьера'],['cno','Курьер'],['ksend','Статус отправки (KET)'],['kkz','Статус посылки (KET)'],['xcheck','Статус проверки'],['xcontrol','Статус контроля'],['size','Размер пакета'],['delivery','Тип доставки'],
    ['partner','Партнёр'],['pickupCity','Город забора'],['destCity','Город получения'],['manager','Менеджер'],
    ['missing','Заполненность'],['paid','Оплата'],['payer','Кто оплачивает'],['postip','ИП для Почты'],['pickDates','Даты забора'],['delDates','Даты доставки'],['payDates','Даты оплаты']],
  cpa:[['partner','Партнёр'],['delivery','Тип доставки'],['orderStatus','Статус заказа'],['sendStatus','Статус отправки'],['kzStatus','Статус посылки'],['courierStatus','Статус курьера'],['ketCity','Город доставки'],
    ['courierNo','Номер курьера'],['admin','Админ логистики'],['postIp','ИП для Почты'],['partnerExt','Внешний ID партнёра'],['addDates','Даты добавления'],['delDates','Даты доставки'],['payDates','Даты оплаты']]
    .filter(f=>INB_ORDER_STATUS_ON||f[0]!=='orderStatus'),
};
function viewPrefs(mod){
  const me=S.me||{};
  const admin=me.role==='admin'||S.myBaseType==='admin';
  const p=(!admin&&me.view_prefs&&me.view_prefs[mod])||{};
  // в CPA статуса заказа на экране нет — и ограничения по нему тоже (иначе заказы прятались бы без объяснения)
  const stOn=mod!=='cpa'||INB_ORDER_STATUS_ON;
  // dk — какие заказы Fullfilment открыты сотруднику по типу доставки: 'courier', 'mail' или '' (все) — 12.12.2026
  return {st:stOn&&Array.isArray(p.st)&&p.st.length?new Set(p.st):null,hide:new Set(Array.isArray(p.hide)?p.hide:[]),dk:(p.dk==='courier'||p.dk==='mail')?p.dk:''};
}
function viewStatusOk(mod,statusId){const v=viewPrefs(mod);return !v.st||v.st.has(statusId||'none');}
/* <option>-ы для списка статусов. Когда в одном списке оказались два набора (тип доставки
   не выбран, общий фильтр грида), они подписаны группами — иначе два «Новых» не различить.
   Статус, которого в списке нет (заказу сменили тип доставки, статус поставил робот),
   добавляется отдельным пунктом: без него сохранение карточки молча стёрло бы статус. */
function orderStatusOptions(selId,o){
  o=o||{};
  const list=orderStatusesFor(o.bar,o.kind,o);
  const opt=s=>`<option value="${s.id}" ${selId===s.id?'selected':''}>${esc(s.name)}</option>`;
  let html=`<option value="">${esc(o.empty||'— нет —')}</option>`;
  const named=[...new Set(list.map(statusKind).filter(Boolean))];
  if(statusKindReady()&&named.length>1){
    [''].concat(ORDER_STATUS_KINDS.map(x=>x[0])).forEach(k=>{
      const part=list.filter(s=>statusKind(s)===k);
      if(part.length)html+=`<optgroup label="${esc(statusKindLabel(k))}">${part.map(opt).join('')}</optgroup>`;
    });
  }else html+=list.map(opt).join('');
  if(selId&&!list.some(s=>s.id===selId)){
    const cur=(S.orderStatuses||[]).find(s=>s.id===selId);
    const name=cur?(cur.name+(statusKind(cur)?' · '+statusKindLabel(statusKind(cur)):'')):'статус из другого набора';
    html+=`<option value="${esc(selId)}" selected>${esc(name)}</option>`;
  }
  return html;
}
/* ФИЛЬТР СТАТУСА — ОДИН НА ВСЕ НАБОРЫ (просьба владельца 01.12.2026: «статус почты соедини
   со статусом заказа JYLDAM и СРА, чтобы двигались под одним»). В гриде теперь одна колонка
   статуса: у курьерского заказа в ней статусы своего набора, у почтового — набора «Почта».
   В фильтре наборы слиты в один список, и одноимённые статусы («Новый», «Отказ») стоят в нём
   ОДИН раз: выбранное название отбирает заказы с этим статусом из любого набора. */
function statusNameKey(s){return String((s&&s.name)||'').trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ');}
function orderStatusFilterList(bar,kind,opts){
  const rank={'':0,courier:1,cpa:1,post:2};
  const list=orderStatusesFor(bar,kind,opts).map((s,i)=>({s,i})).sort((a,b)=>(rank[statusKind(a.s)]||0)-(rank[statusKind(b.s)]||0)||a.i-b.i).map(x=>x.s);
  const seen=new Set();
  return list.filter(s=>{const k=statusNameKey(s);if(seen.has(k))return false;seen.add(k);return true;});
}
// все id статусов с тем же названием, что выбрано в фильтре (в пределах наборов раздела)
function orderStatusFilterIds(selId,bar,kind,opts){
  if(!selId)return [];
  const cur=(S.orderStatuses||[]).find(s=>s.id===selId);
  if(!cur)return [selId];
  const k=statusNameKey(cur);
  const ids=orderStatusesFor(bar,kind,opts).filter(s=>statusNameKey(s)===k).map(s=>s.id);
  return ids.length?ids:[selId];
}
function orderStatusFilterOptions(selId,bar,kind,opts,empty){
  const cur=selId?(S.orderStatuses||[]).find(s=>s.id===selId):null;
  const ck=cur?statusNameKey(cur):'';
  return `<option value="">${esc(empty||'Все статусы')}</option>`+orderStatusFilterList(bar,kind,opts)
    .map(s=>`<option value="${s.id}" ${ck&&statusNameKey(s)===ck?'selected':''}>${esc(s.name)}</option>`).join('');
}
const mainOrders=list=>(list||S.orders||[]).filter(o=>!isBaraholkaOrder(o));
// Только Барахолка — для своего модуля, своей вкладки в Статистике и своей строки в отчёте.
const barOnlyOrders=list=>(list||S.orders||[]).filter(isBaraholkaOrder);
const DBLTAP_MS=450;
function bindDoubleTap(el,fn){
  if(!el)return;
  el.style.touchAction='manipulation';   // иначе на телефоне двойное касание масштабирует страницу
  el.onclick=e=>{
    if(e.target.closest('a,button,input,select,textarea'))return;
    const now=Date.now();
    const prev=Number(el.dataset.lastTap||0);
    el.dataset.lastTap=now;
    if(now-prev>DBLTAP_MS)return;        // это было первое касание — ждём второе
    el.dataset.lastTap=0;
    fn(e);
  };
}
// Названия сравниваем без учёта регистра и лишних пробелов. «Асанали», «асанали»
// и «Асанали  » — один и тот же партнёр. Точное сравнение по строке уже приводило
// к тому, что партнёр не подтягивался и заказы оставались без привязки к нему.
const normName = v => String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' ');
const findPartnerByName = nm => {
  const k = normName(nm);
  return k ? ((S.partners || []).find(p => normName(p.name) === k) || null) : null;
};
// То же, но прощает приписку в конце: в заявках в поле названия пишут заметку для
// курьера — «Злиха Алматы ( ТикТок) к 12/00 пакеты». Из-за неё название переставало
// совпадать со справочником, партнёр не находился, и заказы создавались без привязки
// к нему — за сентябрь так потерялось 208 заказов, вместе с их деньгами в калькуляции.
// Берём партнёра, чьё название совпадает с НАЧАЛОМ строки, из нескольких — самое
// длинное. Кавычки убираем: «Физ лицо "Астана"» и «Физ лицо Астана» — один партнёр.
const NAME_PREFIX_MIN = 4; // короткие названия совпали бы со всем подряд
const stripQuotes = v => String(v == null ? '' : v).replace(/["«»„“”]/g, '');
const findPartnerByNameLoose = nm => {
  const exact = findPartnerByName(nm);
  if(exact) return exact;
  const k = normName(stripQuotes(nm));
  if(!k) return null;
  let best = null;
  (S.partners || []).forEach(p => {
    const pk = normName(stripQuotes(p.name));
    if(pk.length < NAME_PREFIX_MIN) return;
    if(k !== pk && !k.startsWith(pk + ' ')) return;
    if(!best || pk.length > normName(stripQuotes(best.name)).length) best = p;
  });
  return best;
};
function toast(m,ms){const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.appendChild(t);setTimeout(()=>t.remove(),ms||2200);}

const ROLE_LABEL={admin:'Администратор',manager:'Менеджер',courier:'Курьер'};

/* состояние сессии и данных */
const S={
  me:null,           // профиль текущего пользователя {id,email,full_name,role,courier_kind}
  tab:'dashboard',
  dir:'cities',
  // справочники-кэш
  cities:[],districts:[],couriers:[],order_couriers:[],sales:[],processors:[],
  partners:[],statuses:[],orderStatuses:[],delivery:[],courier_cities:[],post_ips:[],extraStatuses:[],profiles:[],roles:[],warehouses:[],
  pickups:[],orders:[],activityLog:[],
  myPerms:null, myBaseType:'staff',
};
// ВРЕМЕННАЯ ДИАГНОСТИКА: логируем в консоль браузера каждую смену активной вкладки (S.tab) со стеком
// вызова — нужно, чтобы поймать точную причину случая, когда вкладка сама переключается и возвращается
// обратно. Как только причина найдена и починена — этот блок можно убрать.
(function(){
  let _tab=S.tab;
  Object.defineProperty(S,'tab',{
    get(){return _tab;},
    set(v){
      if(v!==_tab){
        console.warn('[S.tab] '+_tab+' → '+v);
        console.trace();
      }
      _tab=v;
    },
  });
})();

/* ---------- ЗАПОМИНАНИЕ ВКЛАДКИ (чтобы при ОБНОВЛЕНИИ страницы остаться на месте, но при НОВОМ
   входе — например, новая вкладка или после выхода — всегда начинать с дашборда). Поэтому храним
   не в localStorage (общий, живёт вечно), а в sessionStorage (свой для вкладки, живёт до её закрытия
   или явного выхода) — та же логика, что и у самой сессии входа. ---------- */
const NAV_KEY='jyldam_nav';
function saveNav(){
  try{sessionStorage.setItem(NAV_KEY,JSON.stringify({tab:S.tab,dir:S.dir,users:(typeof usersSub!=='undefined'?usersSub:'staff')}));}catch(e){}
}
function loadNav(){
  try{const raw=sessionStorage.getItem(NAV_KEY);if(!raw)return;const n=JSON.parse(raw);
    if(n.tab)S.tab=n.tab;if(n.dir)S.dir=(n.dir==='partners'?'cities':n.dir);if(n.users&&typeof usersSub!=='undefined')usersSub=n.users;
  }catch(e){}
}
function clearNav(){try{sessionStorage.removeItem(NAV_KEY);}catch(e){}}

/* ---------- DATA LAYER ---------- */
// Предохранитель постраничной загрузки. 51 страница по 1000 строк — это 51 000 строк:
// больше dbList не отдаст, и при таблице крупнее САМЫЕ СТАРЫЕ строки в память не попадут
// вовсе (порядок «новые сверху»). Отсюда же правило для сверки целостности: если в базе
// строк больше предохранителя, сравнивать её число с длиной массива бессмысленно.
const DBLIST_PAGE_CAP=51,DBLIST_MAX_ROWS=DBLIST_PAGE_CAP*1000;
async function dbList(table,opts={}){
  // Supabase отдаёт максимум 1000 строк за запрос. При большой таблице нужно много страниц —
  // но запускать их ВСЕ параллельно нельзя: браузер держит открытыми только ~6 соединений к
  // одному хосту одновременно, остальные встают в очередь и не успевают уложиться в таймаут,
  // даже если сама база отвечает быстро. Поэтому грузим пачками по 6 одновременно.
  const PAGE=1000,CONCURRENCY=6,PAGE_TIMEOUT=30000;
  const fetchPage=(from,to,withCount)=>{
    // withCount — просим общее число строк ТЕМ ЖЕ запросом, что и данные: PostgREST
    // возвращает его заголовком Content-Range, отдельный запрос за счётчиком не нужен
    // opts.select — список нужных колонок. Нужен там, где в таблице есть тяжёлое поле,
    // которое в списке не требуется: у товаров фото хранится прямо в строке (картинка
    // текстом, десятки килобайт), и «звёздочка» тянула их все при каждом входе в систему.
    let q=sb.from(table).select(opts.select||'*',withCount?{count:'exact'}:undefined);
    if(opts.gte)q=q.gte(opts.gte.col,opts.gte.val); // напр. только записи не раньше даты X — сильно сокращает объём для быстро растущих таблиц
    // opts.filter — произвольное условие (q=>q.or(...)): охват курьера и окно истории, см. js/29-istoriya.js
    if(typeof opts.filter==='function')q=opts.filter(q);
    if(opts.order) q=q.order(opts.order,{ascending:opts.asc!==false});
    // второй ключ — id: у строк с одинаковым временем порядок иначе не определён, и на границе
    // страниц строка попадала в две страницы (10.12.2026: заказ 7701503 стоял в гриде дважды)
    if(opts.order&&opts.order!=='id') q=q.order('id',{ascending:true});
    q=q.range(from,to);
    return Promise.race([q,new Promise((_,rej)=>setTimeout(()=>rej(new Error('timeout')),PAGE_TIMEOUT))]);
  };
  const fetchInBatches=async(firstPage,pageCount)=>{
    let all=[];
    for(let i=firstPage;i<pageCount;i+=CONCURRENCY){
      const batchIdx=Array.from({length:Math.min(CONCURRENCY,pageCount-i)},(_,j)=>i+j);
      const batchResults=await Promise.all(batchIdx.map(idx=>fetchPage(idx*PAGE,idx*PAGE+PAGE-1)));
      for(const res of batchResults){
        const {data,error}=res;
        if(error){console.error(table,error);continue;}
        all=all.concat(data||[]);
      }
    }
    return all;
  };
  try{
    // Первую страницу и общее количество берём ОДНИМ запросом. Раньше сначала шёл
    // отдельный запрос только за счётчиком, и лишний круг к серверу платился за каждую
    // таблицу — даже за пустую. На десятке справочников это лишние круги на ровном месте.
    const firstRes=await fetchPage(0,PAGE-1,true);
    if(firstRes.error)throw firstRes.error;
    const total=firstRes.count||0;
    let all=firstRes.data||[];
    if(!total||all.length>=total)return all;
    const pageCount=Math.min(Math.ceil(total/PAGE),DBLIST_PAGE_CAP); // предохранитель, см. DBLIST_MAX_ROWS
    if(pageCount<=1)return all;
    const rest=await fetchInBatches(1,pageCount);
    // Страницы идут по смещению, а таблица растёт прямо во время загрузки: новая строка сверху
    // сдвигает остальные, и последняя строка страницы приходит ещё раз в следующей. Дубль в
    // памяти — это один заказ двумя строками в гриде, а «удалить» одну удаляет обе.
    const seen=new Set(),out=[];
    for(const r of all.concat(rest)){const k=r&&r.id;if(k!=null){if(seen.has(k))continue;seen.add(k);}out.push(r);}
    return out;
  }catch(e){
    // если count почему-то не сработал (например, для представлений без прав на count) — старый
    // надёжный способ постранично, но хотя бы не молча теряем данные
    console.error('dbList (fallback to sequential)',table,e&&e.message);
    try{
      let all=[],from=0;
      while(true){
        const res=await fetchPage(from,from+PAGE-1);
        const {data,error}=res;
        if(error){console.error(table,error);return all;}
        const chunk=data||[];
        all=all.concat(chunk);
        if(chunk.length<PAGE)break;
        from+=PAGE;
        if(from>50000)break;
      }
      return all;
    }catch(e2){console.error('dbList',table,e2&&e2.message);return [];}
  }
}

/* ── СКОЛЬКО СТРОК В ТАБЛИЦЕ: один запрос, ни одной строки данных ──
   PostgREST умеет отдать только счётчик: `head:true` не тянет сами строки, а число
   приходит заголовком Content-Range. Нужно, чтобы отличать «данные в памяти вкладки
   совпадают с базой» от «кто-то добавил или удалил заказы, пока Realtime молчал», НЕ
   перекачивая таблицу целиком (см. rtReconcile в js/02-ket.js).

   ПРИ ОШИБКЕ ВОЗВРАЩАЕМ null, А НЕ 0. «Не смогли спросить» и «таблица пустая» —
   разное, и спутать их нельзя: на нуле проверка целостности решила бы, что удалили
   всё, и вычистила бы память вкладки. */
async function dbCount(table,opts={}){
  try{
    let q=sb.from(table).select('id',{count:'exact',head:true});
    if(opts.gte)q=q.gte(opts.gte.col,opts.gte.val);
    if(typeof opts.filter==='function')q=opts.filter(q);
    const {count,error}=await q;
    if(error){console.warn('dbCount',table,error.message);return null;}
    return typeof count==='number'?count:null;
  }catch(e){console.warn('dbCount',table,e&&e.message);return null;}
}

/* ── ВЛИТЬ СТРОКИ В МАССИВ, НЕ ПЛОДЯ ДУБЛЕЙ ──
   Докачка изменений приносит и новые строки, и правки уже лежащих. Простое `concat`
   создало бы второй экземпляр того же заказа, и грид показал бы его дважды — поэтому
   сверяем по id: нашли — обновляем НА МЕСТЕ через Object.assign (ссылку терять нельзя,
   на ней может висеть открытая карточка), не нашли — ставим в начало, порядок у нас
   «новые сверху». Возвращает, сколько добавлено и сколько обновлено: по этим числам
   решаем, нужно ли вообще перерисовывать экран. */
function mergeRows(arr,rows){
  let added=0,updated=0;
  if(!Array.isArray(arr)||!Array.isArray(rows))return {added,updated};
  const idx=new Map();
  for(let i=0;i<arr.length;i++)if(arr[i]&&arr[i].id!=null)idx.set(arr[i].id,i);
  const fresh=[],seen=new Map();
  for(const row of rows){
    if(!row||row.id==null)continue;
    const i=idx.get(row.id);
    if(i!=null){Object.assign(arr[i],row);updated++;continue;}
    // (12.12.2026) один и тот же id дважды в самой выдаче (страницы сдвинулись, пока шла загрузка):
    // раньше обе строки вставали в память, и грид показывал заказ двумя строками
    const f=seen.get(row.id);
    if(f){Object.assign(f,row);continue;}
    seen.set(row.id,row);fresh.push(row);
  }
  // Пачками по тысяче: `unshift(...fresh)` на десятках тысяч строк роняет стек.
  // Последнюю пачку вставляем первой, тогда итоговый порядок равен порядку выдачи.
  const CH=1000;
  for(let i=Math.ceil(fresh.length/CH)-1;i>=0;i--)arr.unshift(...fresh.slice(i*CH,(i+1)*CH));
  added=fresh.length;
  return {added,updated};
}
/* Положить ОДНУ строку в массив памяти по id: есть — обновить на месте, нет — поставить первой.
   Вместо голого `arr.unshift(row)`: событие Realtime о вставке иногда приходит раньше ответа
   самого запроса вставки, и тогда строка уже лежит в памяти — второй unshift давал дубль в гриде. */
function rowPut(arr,row){
  if(!Array.isArray(arr)||!row||row.id==null)return row;
  const cur=arr.find(x=>x&&x.id===row.id);
  if(cur){Object.assign(cur,row);return cur;}
  arr.unshift(row);return row;
}
/* Страховка от дублей в памяти: оставляет по одной строке на id (первую по порядку — на ней могут
   висеть ссылки), вливая в неё поля более свежей копии (по updated_at). Возвращает число убранных. */
function rowsDedup(arr){
  if(!Array.isArray(arr)||arr.length<2)return 0;
  const first=new Map();let dup=0;
  for(let i=0;i<arr.length;i++){
    const r=arr[i];if(!r||r.id==null)continue;
    const f=first.get(r.id);
    if(f===undefined){first.set(r.id,r);continue;}
    if(f!==r&&String(r.updated_at||'')>String(f.updated_at||''))Object.assign(f,r);
    arr[i]=null;dup++;
  }
  if(dup){let w=0;for(let i=0;i<arr.length;i++)if(arr[i]!==null)arr[w++]=arr[i];arr.length=w;}
  return dup;
}
// точечная загрузка строк таблицы по значению одного поля, мимо общего кэша S — используется там,
// где важна свежесть данных именно сейчас (например, подсчёт заказов по заявке перед массовым созданием)
async function dbListWhere(table,col,val){
  try{
    const {data,error}=await sb.from(table).select('*').eq(col,val);
    if(error){console.error('listWhere',table,error);return null;}
    return data||[];
  }catch(e){console.error('dbListWhere',table,e&&e.message);return null;}
}
// таблицы, логируемые автоматически в обёртках (orders/pickups логируются отдельно с подробностями)
/* ДОПОЛНИТЕЛЬНЫЕ СТАТУСЫ (02.12.2026, db/93): «Статус курьера», «Статус проверки», «Статус
   контроля». Справочник один — таблица extra_statuses, набор задаёт колонка kind; в
   «Настройках» это три списка. Статус курьера есть у заказа доставки (orders) и у заказа
   CPA (inbound_orders), статусы проверки и контроля — только у заказа CPA.
   Функции лежат здесь, а не в модуле: их зовут и «Заказы» (js/11), и «CPA трафик» (js/15, js/37). */
const EXTRA_STATUS_KINDS={courier:'Статус курьера',check:'Статус проверки',control:'Статус контроля'};
const EXTRA_STATUS_FIELD={courier:'courier_status_id',check:'check_status_id',control:'control_status_id'};
function extraStatusList(kind){
  return (S.extraStatuses||[]).filter(s=>s.kind===kind)
    .sort((a,b)=>((+a.sort||0)-(+b.sort||0))||String(a.name||'').localeCompare(String(b.name||''),'ru'));
}
function extraStatusObj(id){return id?((S.extraStatuses||[]).find(s=>s.id===id)||null):null;}
function extraStatusName(id){const s=extraStatusObj(id);return s?(s.name||''):'';}
/* «В РАБОТЕ» ПО УМОЛЧАНИЮ у статусов проверки и контроля (просьба владельца 02.12.2026).
   ПУСТОЕ ПОЛЕ В БАЗЕ ОЗНАЧАЕТ «В работе»: так заказ в этом статусе с момента прихода, и все
   прежние заказы тоже — без правки ста тысяч строк (она разошлась бы по Realtime во все
   открытые вкладки). Каждую ночь в 04:00 по Астане база очищает оба поля (inb_daily_status_reset,
   db/100) — то есть статус снова «В работе». Статус узнаётся по названию; переименуют —
   умолчания не станет, пустое поле снова покажет «— нет —». */
const EXTRA_STATUS_DEF_RE=/^в\s*работе$/i;
function extraStatusDefaultId(kind){
  if(kind!=='check'&&kind!=='control')return null;
  const s=extraStatusList(kind).find(x=>EXTRA_STATUS_DEF_RE.test(String(x.name||'').trim()));
  return s?s.id:null;
}
// что показывать: записанный статус, а при пустом — статус по умолчанию
function extraStatusEff(kind,row){return (row&&row[EXTRA_STATUS_FIELD[kind]])||extraStatusDefaultId(kind)||null;}
// что писать в базу: статус по умолчанию хранится пустым
function extraStatusNorm(kind,id){return (id&&id===extraStatusDefaultId(kind))?null:(id||null);}
function extraStatusStyle(s){s=s||{};return `color:${s.color||'var(--muted)'};background:${s.color?(s.color+'1a'):'transparent'};border-color:${s.color||'var(--line)'}`;}
function extraStatusOptions(kind,selId,empty,onlyOpl){
  // onlyOpl — только статусы набора «ОПЛ Общие» и без пустого пункта: так список видит администратор логистики
  // у оплаченного заказа Fullfilment (08.12.2026) — «ОПЛ…» меняется только на другой «ОПЛ…»
  let list=extraStatusList(kind);
  if(onlyOpl)list=list.filter(s=>s.opl_common||s.id===selId);
  // статус, которого в наборе уже нет (перенесли в другой набор), не теряем из списка
  const cur=selId&&!list.some(s=>s.id===selId)?extraStatusObj(selId):null;
  return (onlyOpl?'':`<option value="">${esc(empty||'— нет —')}</option>`)+list.concat(cur?[cur]:[])
    .map(s=>`<option value="${s.id}" ${s.id===selId?'selected':''}>${esc(s.name||'—')}</option>`).join('');
}
// ячейка грида: значок, а поверх него невидимый список — как у статуса заказа.
// attr — имя data-атрибута, по которому раздел находит свои списки (в нём id строки).
/* ВРЕМЯ СТАТУСА КУРЬЕРА (просьба владельца 05.12.2026): под значком статуса курьера в гридах «Заказов» и Fullfilment
   стоит, когда он поставлен — courier_status_at (ставит триггер базы inb_courier_auto; из KET приходит время KET). */
function extraStatusAtText(ts){
  if(!ts)return '';const d=new Date(ts);if(isNaN(d))return '';
  const p=n=>String(n).padStart(2,'0');
  return p(d.getDate())+'.'+p(d.getMonth()+1)+(d.getFullYear()!==new Date(nowMs()).getFullYear()?'.'+d.getFullYear():'')+' '+p(d.getHours())+':'+p(d.getMinutes());
}
function extraStatusAtHtml(kind,row){
  if(kind!=='courier'||!row)return '';
  const t=row.courier_status_id&&row.courier_status_at?extraStatusAtText(row.courier_status_at):'';
  // время, выбранное курьером к статусу («ОЖИДАЕТ», «ПЕРЕЗВОНИТЬ»), и его комментарий к заказу — из кабинета доставщика
  const eta=row.courier_status_id&&row.courier_time?String(row.courier_time):'';
  const note=String(row.courier_note||'').trim();
  // «нал/безнал»: сколько курьер взял наличными и сколько осталось на Kaspi Pay (07.12.2026, courier_cash)
  // Вписать или исправить наличную часть может и офис (08.12.2026): администратор, администратор логистики,
  // «Статус Проверки», руководитель отдела — нажатием на эту строку (courierCashModal, функция базы courier_cash_set).
  let split='';
  if(row.courier_status_id){
    const stx=extraStatusObj(row.courier_status_id);
    if(stx&&stx.ask_split){
      const isCpa=row._src?row._src==='cpa':('total_price' in row||'price' in row);
      const tot=isCpa?(+(row.total_price!=null?row.total_price:row.price)||0):(typeof orderSum==='function'?(+orderSum(row)||0):0);
      const has=row.courier_cash!=null&&row.courier_cash!=='';
      const c=has?Math.max(0,Math.min(+row.courier_cash||0,tot)):0;
      const txt=has?`💵 ${esc(Math.round(c).toLocaleString('ru-RU'))} · Kaspi ${esc(Math.round(tot-c).toLocaleString('ru-RU'))}`:'💵 наличные не вписаны';
      const rid=row._id||row.id;
      if(rid&&courierCashCan())split=`<button type="button" class="xst-eta xst-cash${has?'':' is-empty'}" data-cashsplit="${isCpa?'cpa':'orders'}:${esc(rid)}" data-total="${tot}" data-cash="${has?c:''}" data-code="${esc(row.code||row.external_id||'')}" title="Нажмите, чтобы вписать, сколько взято наличными (остаток — Kaspi Pay)">${txt} ✎</button>`;
      else split=`<div class="xst-eta${has?'':' xst-cash is-empty'}" title="Сколько курьер взял наличными и сколько оплачено через Kaspi Pay">${txt}</div>`;
    }
  }
  // будильник (09.12.2026): время к статусу «ОЖИДАЕТ» / «ПЕРЕЗВОНИТЬ» — красным, когда прошло; офис ставит и меняет его нажатием
  let etaHtml=`<div class="xst-eta" title="Время, которое курьер указал к статусу">${eta?'⏰ '+esc(eta):''}</div>`;
  {const stt=row.courier_status_id?extraStatusObj(row.courier_status_id):null;
   if(stt&&stt.ask_time){
     const isCpa2=row._src?row._src==='cpa':('total_price' in row||'price' in row);
     const late=!!eta&&typeof courierAlarmLate==='function'&&courierAlarmLate(row);
     const rid=row._id||row.id;
     const txt=eta?('⏰ '+esc(eta)+(late?' · просрочено':'')):'⏰ время не задано';
     etaHtml=(rid&&typeof courierTimeCan==='function'&&courierTimeCan(isCpa2?'cpa':'orders'))
       ?`<button type="button" class="xst-eta xst-time${late?' is-late':''}${eta?'':' is-empty'}" data-ctimeset="${isCpa2?'cpa':'orders'}:${esc(rid)}" data-ctime="${esc(eta)}" data-code="${esc(row.code||row.external_id||'')}" title="Будильник: когда звонить или когда клиент ждёт. Нажмите, чтобы поставить или перенести время">${txt} ✎</button>`
       :`<div class="xst-eta${late?' is-late':''}">${txt}</div>`;
   }}
  return `<div class="xst-at" title="Когда поставлен статус курьера">${esc(t)}</div>${etaHtml}${split}${note?`<div class="xst-note" title="Комментарий курьера: ${esc(note)}">💬 ${esc(note)}</div>`:''}`;
}
/* СТАТУС КУРЬЕРА ИЗ НАБОРА «ОПЛ Общие» ПОСЛЕ ПОСТАНОВКИ МЕНЯЮТ ТОЛЬКО АДМИНИСТРАТОР И «АДМИНИСТРАТОР ЛОГИСТИКИ…»
   (решение владельца 06.12.2026). Главное правило — в базе (триггер courier_status_lock_guard на orders и
   inbound_orders); здесь только чтобы не показывать список тому, кому база всё равно откажет. Курьеру такой
   статус закрыт и раньше. Набор — отметка extra_statuses.opl_common, роль узнаётся по названию. */
function courierStatusUnlocker(){
  if(isAdmin())return true;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  return !!r&&/^администратор\s+логистики/i.test(String(r.name||'').trim());
}
// Терминалы Kaspi Pay курьеров (создать, вписать ИП и кассира, привязать кодом из SMS, включить) ведут администратор,
// «Администратор логистики…» и руководитель отдела Fulfillment (слово владельца 23.12.2026). Оплаченный статус
// в «Заказах» Jyldam это право НЕ открывает. Главное правило — в базе: kaspi_term_admin(); здесь только экран.
function kaspiTermAdmin(){
  if(courierStatusUnlocker())return true;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  return /^руководитель\s+отдела\s+ful+fil+ment/i.test(String((r&&r.name)||'').trim());
}
// В Fullfilment статус курьера «ОПЛ…» меняет ещё и роль «Статус Проверки» (просьба владельца 06.12.2026);
// в базе — courier_status_can_unlock_cpa(). Дата доставки доставленного заказа ей по-прежнему закрыта.
// С 07.12.2026 (решение владельца: «статусы ОПЛ Общие могут менять только эти три роли — чтобы их не изменили на
// невыкуп»): в Fullfilment это администратор, «Статус Проверки…» и руководитель отдела Fulfillment. Администратор
// логистики оплаченный статус больше не меняет (дату доставки доставленного заказа — по-прежнему может).
// «Статус контроля» меняет только роль «Статус Проверки…» и администратор (решение владельца 11.12.2026).
// В базе — control_status_can_edit() и триггеры …_control_guard: экран только прячет списки.
const CONTROL_LOCK_HINT='Статус контроля меняет только роль «Статус Проверки»';
function controlStatusCan(){
  if(isAdmin())return true;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  return /^статус\s+проверки/i.test(String((r&&r.name)||'').trim());
}
function courierStatusUnlockerCpa(){
  if(isAdmin())return true;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  const n=String((r&&r.name)||'').trim();
  return /^статус\s+проверки/i.test(n)||/^руководитель\s+отдела\s+(к\/с|ful+fil+ment)/i.test(n);
}
// В «Заказах» Jyldam оплаченный статус и дату доставленного заказа меняет ещё и роль «Статус Проверки…»
// (просьба владельца 07.12.2026); в базе — courier_status_can_unlock_orders().
function courierStatusUnlockerOrders(){
  if(courierStatusUnlocker())return true;
  const r=(S.roles||[]).find(x=>x.id===(S.me&&S.me.role_id));
  return /^статус\s+проверки/i.test(String((r&&r.name)||'').trim());
}
function courierStatusLockedId(id){const s=extraStatusObj(id);return !!(s&&s.kind==='courier'&&s.opl_common);}
function courierStatusFrozen(row,cpa){return !!row&&courierStatusLockedId(row.courier_status_id)&&!(cpa?courierStatusUnlockerCpa():courierStatusUnlockerOrders());}
/* Fullfilment: администратор логистики оплаченный статус меняет ТОЛЬКО на другой статус набора «ОПЛ Общие»
   (располовинен, выезд дважды, дальний…), но не на невыкуп и прочие (просьба владельца 08.12.2026; в базе —
   courier_status_lock_guard). Для него ячейка открыта, а список — только «ОПЛ…». */
function courierStatusOplOnly(row,cpa){return !!cpa&&!!row&&courierStatusLockedId(row.courier_status_id)&&!courierStatusUnlockerCpa()&&courierStatusUnlocker();}
const COURIER_ST_OPL_HINT='Статус курьера: можно сменить только на другой статус «ОПЛ…»';
/* «НАЛ/БЕЗНАЛ»: сколько взято наличными — вписывают администратор, администратор логистики, «Статус Проверки» и
   руководитель отдела (просьба владельца 08.12.2026). Строка под статусом курьера нажимается; после постановки
   такого статуса в ячейке окно открывается само. Пишет функция базы courier_cash_set. */
function courierCashCan(){return courierStatusUnlocker()||courierStatusUnlockerCpa();}
function extraStatusSubRefresh(td,row){
  if(!td)return;
  [...td.children].forEach(c=>{if(!c.classList.contains('status-cell'))c.remove();});
  td.insertAdjacentHTML('beforeend',extraStatusAtHtml('courier',row));
}
function courierCashModal(src,id,total,cash,code,onDone){
  total=Math.round(+total||0);
  const f=n=>Math.round(n).toLocaleString('ru-RU');
  const ov=showModal('Нал / безнал'+(code?' · заказ '+code:''),`
    <div class="hint" style="margin-bottom:10px">Сумма заказа: <b>${f(total)} ₸</b>. Впишите, сколько клиент отдал наличными, — остаток считается оплатой через Kaspi Pay.</div>
    <div class="field"><label>Наличными, ₸</label><input id="ccs_cash" type="text" inputmode="numeric" autocomplete="off" value="${cash===''||cash==null?'':Math.round(+cash)}" placeholder="например 10000"></div>
    <div class="hint" id="ccs_rest" style="margin-top:8px"></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px"><button type="button" class="btn ghost" data-ccs="${total}">Всё наличными</button><button type="button" class="btn ghost" data-ccs="0">Всё Kaspi Pay</button><button type="button" class="btn ghost" data-ccs="${Math.round(total/2)}">Пополам</button></div>`,
    async()=>{
      const raw=String($('ccs_cash').value||'').replace(/\s/g,'').replace(',','.');
      if(raw===''||isNaN(+raw)||+raw<0){toast('Впишите сумму наличными — числом');return false;}
      if(Math.round(+raw)>total){toast(`Наличными не может быть больше суммы заказа (${f(total)} ₸)`);return false;}
      let r;try{r=await sb.rpc('courier_cash_set',{p_src:src,p_id:id,p_cash:Math.round(+raw)});}catch(e){r={error:e};}
      const d=r&&r.data;
      if(!r||r.error||!d||!d.ok){
        const er=d&&d.error;
        toast('Не сохранено: '+(r&&r.error?dbErrText(r.error):er==='forbidden'?'вписать может администратор, администратор логистики, «Статус Проверки» или руководитель отдела'
          :er==='not_split'?'у заказа уже другой статус курьера — обновите страницу':er==='too_much'?'наличными больше суммы заказа':er==='not_found'?'заказ не найден':'нет ответа сервера'),7000);
        return false;
      }
      toast(`Наличными ${f(d.cash)} ₸ · Kaspi Pay ${f((+d.total||total)-d.cash)} ₸ — сохранено`);
      if(typeof onDone==='function')onDone(d.cash);
    },{saveLabel:'Сохранить'});
  const inp=ov.querySelector('#ccs_cash'),rest=ov.querySelector('#ccs_rest');
  const paint=()=>{const v=String(inp.value||'').replace(/\s/g,'').replace(',','.');
    if(v===''||isNaN(+v)){rest.textContent='';return;}
    const c=Math.round(+v);
    rest.innerHTML=c>total?'<b style="color:var(--red,#c0392b)">Больше суммы заказа</b>':`Наличными <b>${f(c)} ₸</b> · Kaspi Pay <b>${f(total-c)} ₸</b>`;};
  inp.oninput=paint;paint();
  inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();const b=ov.querySelector('[data-save]');if(b)b.click();}};
  ov.querySelectorAll('[data-ccs]').forEach(b=>b.onclick=()=>{inp.value=b.dataset.ccs;paint();inp.focus();});
  return ov;
}
// после записи: заказ в памяти, строка под статусом, кассы наверху
function courierCashApplied(src,id,cash,td){
  const mem=(src==='cpa'?S.inbound_orders:S.orders)||[],o=mem.find(x=>x.id===id);
  if(o){o.courier_cash=cash;if(td&&document.body.contains(td))extraStatusSubRefresh(td,o);}
  if(S.tab==='orders_all'&&typeof oaReload==='function'){oaReload();return;}
  // кассы наверху («Наличные», «Kaspi Pay», «Без кассы») считаются заново
  if(src==='cpa'&&S.tab==='ket_orders'&&typeof drawInboundOrders==='function'){try{_inbSum.key='';}catch(e){}drawInboundOrders();}
  if(src==='orders'&&$('ordersKassa')&&typeof ordersKassaPaint==='function'&&typeof filteredOrders==='function'){try{ordersKassaPaint(filteredOrders());}catch(e){}}
}
document.addEventListener('click',e=>{
  const btn=e.target.closest&&e.target.closest('[data-cashsplit]');
  if(!btn)return;
  e.stopPropagation();e.preventDefault();
  const p=String(btn.dataset.cashsplit||'').split(':'),src=p[0],id=p.slice(1).join(':');
  if(!id)return;
  const td=btn.closest('td');
  courierCashModal(src,id,btn.dataset.total,btn.dataset.cash,btn.dataset.code,cash=>courierCashApplied(src,id,cash,td));
},true);
const COURIER_ST_LOCK_HINT='Статус поставлен — изменить его может только администратор, администратор логистики или «Статус Проверки»';
// Fullfilment: оплаченный статус меняют администратор, «Статус Проверки» и руководитель отдела (07.12.2026)
const COURIER_ST_LOCK_HINT_CPA='Статус поставлен — изменить его может только администратор, «Статус Проверки» или руководитель отдела Fulfillment';
function extraStatusCell(kind,row,attr,canEdit){
  const label=EXTRA_STATUS_KINDS[kind],id=row[EXTRA_STATUS_FIELD[kind]]||'';
  const s=extraStatusObj(id)||{};
  const badge=`<span class="status-badge" style="${extraStatusStyle(s)}">${id?esc(s.name||'—'):'— нет —'}</span>`;
  const at=extraStatusAtHtml(kind,row);
  if(canEdit&&kind==='courier'&&courierStatusFrozen(row))return `<td data-label="${label}" class="td-xstatus"><div class="status-cell" title="${COURIER_ST_LOCK_HINT}">${badge}</div>${at}</td>`;
  if(!canEdit)return `<td data-label="${label}" class="td-xstatus"><div class="status-cell">${badge}</div>${at}</td>`;
  return `<td data-label="${label}" class="td-xstatus"><div class="status-cell" onclick="event.stopPropagation()">${badge}<select class="status-overlay" ${attr}="${row.id}" data-xkind="${kind}" title="${label}: изменить">${extraStatusOptions(kind,id)}</select></div>${at}</td>`;
}
// запись выбранного в ячейке: table — orders или inbound_orders.
// Мимо dbUpdate намеренно: это одно поле, а .select отличает запись от молчаливого отказа правила доступа.
async function extraStatusSet(sel,table,row,entityLabel){
  const kind=sel.dataset.xkind,field=EXTRA_STATUS_FIELD[kind];
  if(!row||!field)return;
  const old=row[field]||null,next=extraStatusNorm(kind,sel.value||null);
  if(old===next)return;
  sel.disabled=true;
  // ВИД МЕНЯЕМ СРАЗУ (19.12.2026, видео: на слабом ноутбуке выбор «не вставал», и человек выбирал по 3–4 раза):
  // значок показывает новый статус и «сохраняем…», пока база не ответила; отказ — возвращаем прежний
  const badge0=sel.parentElement&&sel.parentElement.querySelector('.status-badge');
  const badgeTxt0=badge0?badge0.textContent:'',badgeCss0=badge0?badge0.style.cssText:'';
  if(badge0){const sh=next||extraStatusDefaultId(kind),so=extraStatusObj(sh)||{};
    badge0.textContent=(sh?(so.name||'—'):'— нет —')+' · сохраняем…';badge0.style.cssText=extraStatusStyle(so);badge0.style.opacity='.6';}
  let ok=false,err='';
  let at=null,ctl,tot;
  // у заказа Fullfilment смена статуса курьера возвращает статус контроля в «В работе» (правило базы, 07.12.2026)
  const withCtl=kind==='courier'&&table==='inbound_orders';
  // у заказа Jyldam то же правило (08.12.2026), а статус «ОПЛ…» ставит дату доставки = день доставки
  const withOrd=kind==='courier'&&table==='orders'&&Object.prototype.hasOwnProperty.call(row,'control_status_id');
  try{const r=await sb.from(table).update({[field]:next}).eq('id',row.id).select(kind==='courier'?('id,courier_status_at,courier_time,courier_cash'+(withCtl?',control_status_id,total_price,date_delivery,carry_days':'')+(withOrd?',control_status_id,deliver_date,carry_days':'')):'id');
    ok=!r.error&&(r.data||[]).length>0;if(r.error)err=dbErrText(r.error);
    if(ok&&kind==='courier'){at=r.data[0].courier_status_at||null;row.courier_cash=r.data[0].courier_cash==null?null:r.data[0].courier_cash;}
    if(ok&&withCtl){ctl=r.data[0].control_status_id||null;tot=r.data[0].total_price;row.date_delivery=r.data[0].date_delivery;row.carry_days=r.data[0].carry_days;}
    if(ok&&withOrd){row.control_status_id=r.data[0].control_status_id||null;row.deliver_date=r.data[0].deliver_date||null;row.carry_days=r.data[0].carry_days;}}
  catch(e){err=dbErrText(e);}
  sel.disabled=false;
  if(badge0)badge0.style.opacity='';
  if(!ok){sel.value=old||'';if(badge0){badge0.textContent=badgeTxt0;badge0.style.cssText=badgeCss0;}
    toast(EXTRA_STATUS_KINDS[kind]+' не сохранён'+(err?': '+err:' — нет прав или запись удалена'));return;}
  row[field]=next;
  if(kind==='courier'){row.courier_status_at=at;row.courier_time=null;      // время к прежнему статусу база стирает
    const td=sel.closest('td'),el=td&&td.querySelector('.xst-at');if(el)el.textContent=next&&at?extraStatusAtText(at):'';
    const et=td&&td.querySelector('.xst-eta');if(et)et.textContent='';
    if(withCtl&&ctl!==undefined&&(row.control_status_id||null)!==ctl){
      row.control_status_id=ctl;
      const tr=sel.closest('tr'),lz=tr&&tr.querySelector('.inb-lz[data-lz="x:control"]'),ctd=lz&&lz.closest('td');
      if(ctd&&typeof inbXCell==='function')ctd.outerHTML=inbXCell('control',row);
    }
    // статус «карта партнёр» обнуляет «Сумму итого», снятие — возвращает (правило базы, 07.12.2026)
    if(withCtl&&tot!==undefined&&typeof inbTotalApply==='function')inbTotalApply(row,tot,sel.closest('tr'));}
  const shown=next||extraStatusDefaultId(kind),shownOld=old||extraStatusDefaultId(kind);
  const s=extraStatusObj(shown)||{};
  const badge=sel.parentElement.querySelector('.status-badge');
  if(badge){badge.textContent=shown?(s.name||'—'):'— нет —';badge.style.cssText=extraStatusStyle(s);}
  sel.value=shown||'';
  logAction('status',table,{entity_id:row.id,entity_label:entityLabel,
    changes:[{field,label:EXTRA_STATUS_KINDS[kind],old:extraStatusName(shownOld)||'—',new:extraStatusName(shown)||'—'}]});
  toast(EXTRA_STATUS_KINDS[kind]+' обновлён');
  if(kind==='courier'){
    const td=sel.closest('td');
    extraStatusSubRefresh(td,row);
    // поставили «ОЖИДАЕТ» / «ПЕРЕЗВОНИТЬ» — сразу спрашиваем время будильника (js/52)
    // 09.12.2026 (слово владельца): офису время к статусу больше не предлагается — его ставит только курьер в кабинете
    {const sa=extraStatusObj(next);if(false&&sa&&sa.ask_time&&typeof courierTimeModal==='function'&&typeof courierTimeCan==='function'&&courierTimeCan(table==='orders'?'orders':'cpa'))
      courierTimeModal(table==='orders'?'orders':'cpa',row,'',()=>extraStatusSubRefresh(td,row));}
    // поставили «нал/безнал» — сразу спрашиваем, сколько наличными (тем, кому это разрешено)
    const sx=extraStatusObj(next);
    if(sx&&sx.ask_split&&courierCashCan()&&(row.courier_cash==null||row.courier_cash==='')){
      const src=table==='orders'?'orders':'cpa';
      const tot=src==='cpa'?(+(row.total_price!=null?row.total_price:row.price)||0):(typeof orderSum==='function'?(+orderSum(row)||0):0);
      courierCashModal(src,row.id,tot,'',row.code||row.external_id||'',cash=>courierCashApplied(src,row.id,cash,td));
    }
  }
}
const AUTO_LOG_TABLES=new Set(['partners','cities','districts','couriers','order_couriers','sales_managers','processors','statuses','order_statuses','delivery_types','courier_cities','post_ips','extra_statuses','profiles','roles','warehouses']);
// карта таблица→ключ кэша в S (для поиска "до" и подписи)
const TABLE_ARRKEY={partners:'partners',cities:'cities',districts:'districts',couriers:'couriers',order_couriers:'order_couriers',sales_managers:'sales',processors:'processors',statuses:'statuses',order_statuses:'orderStatuses',delivery_types:'delivery',courier_cities:'courier_cities',post_ips:'post_ips',extra_statuses:'extraStatuses',profiles:'profiles',roles:'roles',warehouses:'warehouses'};
function recLabel(rec){
  if(!rec)return '';
  // проводка Финансов — своих полей name/fio нет, собираем подпись из даты+суммы+типа
  if(rec.entry_date!=null&&rec.amount!=null&&(rec.type==='income'||rec.type==='expense')){
    return `Проводка ${fmtDate(rec.entry_date)} · ${Math.round(rec.amount).toLocaleString('ru-RU')} ₸ (${rec.type==='income'?'приход':'расход'})`;
  }
  return rec.name||rec.fio||rec.full_name||rec.code||rec.email||('#'+rec.id);
}
function findCached(table,id){const k=TABLE_ARRKEY[table];const arr=k&&S[k];return Array.isArray(arr)?arr.find(x=>x&&x.id===id):null;}
// ОТКАЗ БАЗЫ ПО-РУССКИ.
//
// На уникальные индексы Postgres отвечает «duplicate key value violates unique constraint
// "orders_track_uniq"» — по такому тексту человек не поймёт ни что случилось, ни что делать.
// А индексы эти стоят там, где ошибка стоит денег: один трек на две посылки, один внешний
// номер партнёра на два заказа. Переводим в понятное, остальное показываем как есть.
const DB_UNIQUE_MSG={
  orders_track_uniq:'Этот трек-номер уже стоит у другого заказа. Один трек — одна посылка: '
    +'найдите заказ по этому треку через поиск и проверьте, который из них правильный.',
  orders_code_uniq:'Такой номер заказа уже есть. Обновите страницу и создайте заказ заново — '
    +'номер подставится новый.',
  orders_partner_ext_uniq:'Заказ с таким внешним номером от этого партнёра уже создан — '
    +'повторно он не заводится.',
  profiles_courier_no_uniq:'Такой номер курьера уже занят другим сотрудником — выберите другой.',
};
function dbErrText(error){
  const m=String((error&&error.message)||'');
  /* P0001 — это `raise exception` из нашего же триггера (db/42, запрет дубля трека).
     Текст там УЖЕ русский и называет конкретный заказ-конфликт, поэтому показываем его как
     есть: приписка «Ошибка:» только мешала бы читать. */
  if(error&&error.code==='P0001'&&m)return m;
  if(error&&(error.code==='23505'||/duplicate key/i.test(m))){
    for(const key in DB_UNIQUE_MSG)if(m.includes(key))return DB_UNIQUE_MSG[key];
    return 'Такая запись уже есть — повтор не создаётся.';
  }
  /* 42501 — «new row violates row-level security policy»: база отказала правилом
     доступа. Сухой английский текст ничего человеку не говорит, а причин ровно две,
     и лечатся они по-разному. */
  /* 23503 — на запись ссылаются другие: например, товар с движениями по складу (db/81). */
  if(error&&error.code==='23503')return 'Эту запись нельзя удалить или изменить: на неё ссылаются другие документы.';
  if(isRlsDenied(error))return 'База не приняла запись: нет прав (правило доступа). Чаще всего это истёкший вход — обновите страницу (Cmd+Shift+R) и войдите заново. Если повторится, скажите администратору: проверить правило записи у таблицы в Supabase.';
  return 'Ошибка: '+(m||'не удалось сохранить');
}
/* Правила в базе выданы ВОШЕДШИМ (`to authenticated`, раздел 3). Если токен сессии
   протух и не обновился, PostgREST считает запрос анонимным: чтение молча отдаёт ноль
   строк, а запись падает с 42501. Поэтому на такой отказ один раз обновляем сессию и
   повторяем запрос — ровно как callEdge делает на 401 (раздел 8g). Повтор безопасен:
   первая попытка ничего не записала. */
function isRlsDenied(error){
  return !!error&&(error.code==='42501'||/row-level security/i.test(String((error&&error.message)||'')));
}
async function refreshSessionOnce(){
  try{
    const {data}=await sb.auth.refreshSession();
    return !!(data&&data.session);
  }catch(e){console.error('refreshSession',e);return false;}
}
/* КТО ЗАВЁЛ ЗАКАЗ пишется в САМ заказ (`created_by`/`created_by_name`, db/44). Раньше это
   нигде не хранилось и восстанавливалось из журнала действий (раздел 8w) — по журналу
   нельзя ни отфильтровать грид, ни показать имя сразу при открытии карточки.
   Поле уходит в запрос, ТОЛЬКО когда колонка в базе есть: иначе PostgREST отклонит весь
   insert, и заказы перестанут создаваться вовсе — ровно те же грабли, что с новым
   нормативом в `calc_settings` (раздел 8). */
function createdByReady(){
  const o=(S.orders||[])[0];
  return !!o&&Object.prototype.hasOwnProperty.call(o,'created_by_name');
}
function stampCreatedBy(row){
  if(!row||!createdByReady())return row;
  if(row.created_by===undefined)row.created_by=(S.me&&S.me.id)||null;
  if(row.created_by_name===undefined)row.created_by_name=(S.me&&(S.me.full_name||S.me.email))||null;
  return row;
}
/* ЕЖЕДНЕВНЫЙ ЗАБОР и РАЗМЕР ПАКЕТА (db/54) — те же проверки готовности, что у
   `createdByReady` выше и у `salesFixedReady` в Калькуляции: поле уходит в запрос,
   только когда колонка в базе есть. Иначе PostgREST отклонит ВЕСЬ запрос, и карточка
   партнёра (или заявки) перестанет сохраняться целиком, вместе со всеми полями. */
// Курьер в карточке партнёра (db/71). Поле шлём в запрос, только когда колонка есть:
// иначе PostgREST отклонил бы ВЕСЬ update, и карточка партнёра перестала бы сохраняться.
function partnerCourierReady(){
  const p=(S.partners||[])[0];
  return !!p&&Object.prototype.hasOwnProperty.call(p,'courier_id');
}
// «Заказы через чат» в карточке партнёра (db/75): ассистент WhatsApp принимает от такого
// партнёра заказы сообщением. Поле шлём, только когда колонка есть, — как соседние.
/* ДОПОЛНИТЕЛЬНЫЕ НОМЕРА ПАРТНЁРА (partners.extra_phones, db/79, 30.11.2026). Магазину пишут
   и звонят с двух-трёх номеров, а в карточке был один телефон: ассистент WhatsApp не узнавал
   второй номер и заводил магазин заново — так за пять дней появилось около десяти дублей.
   В колонке номера лежат по 10 цифр через запятую. Тот же разбор — в functions/green-assistant
   (partnerPhones): меняете вид записи здесь — поменяйте там. */
function partnerExtraPhonesReady(){
  const p=(S.partners||[])[0];
  return !!p&&Object.prototype.hasOwnProperty.call(p,'extra_phones');
}
// Разбор строки с номерами: {list:[10 цифр,…], bad:[то, что номером не является]}
function parseExtraPhones(text){
  const list=[],bad=[];
  String(text||'').split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean).forEach(part=>{
    let d=part.replace(/\D/g,'');
    if(d.length===11&&(d[0]==='7'||d[0]==='8'))d=d.slice(1);
    if(d.length===10&&d[0]==='7'){if(!list.includes(d))list.push(d);}
    else bad.push(part);
  });
  return {list,bad};
}
// Все номера партнёра по 10 цифр: основной и дополнительные
function partnerPhones10(p){
  if(!p)return [];
  const out=[];
  let m=String(p.phone||'').replace(/\D/g,'');
  if(m.length>=10)out.push(m.slice(-10));
  parseExtraPhones(p.extra_phones).list.forEach(d=>{if(!out.includes(d))out.push(d);});
  return out;
}
function chatOrdersReady(){
  const p=(S.partners||[])[0];
  return !!p&&Object.prototype.hasOwnProperty.call(p,'chat_orders');
}
/* «ОПЛАЧЕНО ОТПРАВИТЕЛЕМ» В КАРТОЧКЕ ПАРТНЁРА БАРАХОЛКИ (partners.sender_pays, db/103; просьба
   владельца 02.12.2026). Галочка стоит — заказы Барахолки, созданные под этим партнёром (реестром
   из Excel или сканером), сразу получают отметку «Оплачено отправителем»: в заказе 0, цена
   доставки уходит в order_sum_orig — ровно как при ручной галочке в заказе и как у тарифа 0. */
/* С 03.12.2026 ГАЛОЧКА ЕСТЬ У ЛЮБОГО ПАРТНЁРА, не только у Барахолки (просьба владельца: «в
   партнёрах, как и в барахолке, добавь „оплачено отправителем" — его заказы автоматом получают
   галочку и идут без цены в KET»). У обычного партнёра новый заказ получает: «Оплачено
   отправителем», сумму 0 (она же уходит в KET), цену доставки по тарифу в order_sum_orig и
   плательщика «партнёр» (sender_pay_via = 'partner_self') — по нему сервер взаиморасчётов
   открывает долг партнёра. Без плательщика карточка заказа и заявки не дала бы сохраниться:
   она требует выбрать, кто платит. У Барахолки плательщик не пишется — у неё свои взаиморасчёты.
   Места, где это ставится: заказы из заявки (buildPickupOrderRows), карточка нового заказа
   (applyTariff), загрузка из Excel (impPickMoney), кабинет партнёра (js/08) и ассистент
   WhatsApp (functions/green-assistant, dbFields). */
function partnerSenderPays(pt){ return !!(pt&&pt.sender_pays===true); }
function senderPaysReady(){
  const p=(S.partners||[])[0];
  return !!p&&Object.prototype.hasOwnProperty.call(p,'sender_pays');
}
function dailyPickupReady(){
  const p=(S.partners||[])[0];
  return !!p&&Object.prototype.hasOwnProperty.call(p,'daily_pickup');
}
function packSizeReady(){
  const p=(S.pickups||[])[0];
  return !!p&&Object.prototype.hasOwnProperty.call(p,'pack_size');
}
function salesNoMarginReady(){
  const m=(S.sales||[])[0];
  return !!m&&Object.prototype.hasOwnProperty.call(m,'no_margin');
}
/* «НАДБАВКА НЕ НАЧИСЛЯЕТСЯ» — ОТМЕТКА У САМОГО МЕНЕДЖЕРА, а сумма по-прежнему живёт
   в карточке партнёра. Политика владельца 02.11.2026: «на почтовых заказах у всех
   менеджеров 110, кроме Жылдам — у него 0; на курьерских надбавки нет вовсе».
   Первые две части — это ДАННЫЕ (110 в почтовом поле и 0 в курьерском у всех
   партнёров), а «кроме Жылдам» через карточку партнёра не выразить вовсе: его заказы
   идут у тех же партнёров, что и у остальных менеджеров. Отсюда отметка на менеджере.
   Второго источника суммы она не создаёт — только отключает начисление целиком. */
function salesManagerNoMargin(id){
  if(!id)return false;
  const m=(S.sales||[]).find(s=>s.id===id);
  return !!(m&&m.no_margin);
}

async function dbInsert(table,row){
  if(table==='orders')stampCreatedBy(row);
  let {data,error}=await sb.from(table).insert(row).select().single();
  if(isRlsDenied(error)&&await refreshSessionOnce()){
    ({data,error}=await sb.from(table).insert(row).select().single());
  }
  if(error){console.error('insert',table,error);toast(dbErrText(error));return null;}
  if(AUTO_LOG_TABLES.has(table))logAction('create',table,{entity_id:data.id,entity_label:recLabel(data)});
  return data;
}
async function dbUpdate(table,id,row){
  const before=AUTO_LOG_TABLES.has(table)?findCached(table,id):null;
  const beforeCopy=before?Object.assign({},before):null;
  let {data,error}=await sb.from(table).update(row).eq('id',id).select().single();
  if(isRlsDenied(error)&&await refreshSessionOnce()){
    ({data,error}=await sb.from(table).update(row).eq('id',id).select().single());
  }
  if(error){console.error('update',table,error);toast(dbErrText(error));return null;}
  if(AUTO_LOG_TABLES.has(table)){const ch=buildChanges(beforeCopy,data);if(ch.length)logAction('update',table,{entity_id:id,entity_label:recLabel(data),changes:ch});}
  if(table==='orders')autoTrackMaybe(data);
  return data;
}
// свежая загрузка одной записи мимо кэша S — используется перед записью складских операций/резервов,
// чтобы уменьшить (не исключить полностью — это клиент без серверных транзакций) окно гонки при параллельной работе
async function dbGetOne(table,id){
  try{
    const {data,error}=await sb.from(table).select('*').eq('id',id).single();
    if(error){console.error('get',table,error);return null;}
    return data;
  }catch(e){console.error('dbGetOne',table,e&&e.message);return null;}
}
async function dbDelete(table,id){
  const before=AUTO_LOG_TABLES.has(table)?findCached(table,id):null;
  const lbl=before?recLabel(before):String(id);
  // сохраняем полный снимок строки в корзину, ПРЕЖДЕ чем реально удалить — на случай, если
  // понадобится восстановить (Центр контроля → Корзина, хранится 30 дней, потом чистится сама)
  try{
    let snapshot=before;
    if(!snapshot){
      const {data}=await sb.from(table).select('*').eq('id',id).limit(1);
      snapshot=data&&data[0];
    }
    if(snapshot){
      await sb.from('deleted_items').insert({
        table_name:table,record_id:String(id),record_data:snapshot,
        entity_label:lbl||recLabel(snapshot)||String(id),
        deleted_by:(S.me&&(S.me.full_name||S.me.email))||null,
      });
    }
  }catch(e){console.error('trash snapshot',e);} // не блокируем само удаление, даже если бэкап не удался
  // .select() обязателен: без него PostgREST на запрещённое правилами удаление отвечает
  // «успех, удалено 0 строк» — ошибки нет, и код рапортует «Удалено», хотя запись на месте.
  // Именно так однажды несколько часов молча не работало удаление заказов.
  const {data,error}=await sb.from(table).delete().eq('id',id).select('id');
  if(error){console.error('delete',table,error);toast('Ошибка: '+error.message);return false;}
  if(!data||!data.length){
    console.error('delete',table,'0 строк — запрещено правилами доступа или записи уже нет');
    toast('Не удалось удалить: нет прав или запись уже удалена');
    return false;
  }
  if(AUTO_LOG_TABLES.has(table))logAction('delete',table,{entity_id:id,entity_label:lbl});
  return true;
}
// восстановить запись из корзины обратно в исходную таблицу
async function restoreDeletedItem(trashId){
  const item=(S.deletedItems||[]).find(x=>x.id===trashId);
  if(!item)return;
  const row=Object.assign({},item.record_data);
  const {data,error}=await sb.from(item.table_name).insert(row).select();
  if(error){toast('Не удалось восстановить: '+error.message);return;}
  await sb.from('deleted_items').delete().eq('id',trashId);
  S.deletedItems=(S.deletedItems||[]).filter(x=>x.id!==trashId);
  const arrKey=RT_TABLE_ARR[item.table_name]||item.table_name;
  if(Array.isArray(S[arrKey])&&data&&data[0])S[arrKey].unshift(data[0]);
  toast('Восстановлено: '+(item.entity_label||''));
  renderNotify();
}

/* ---------- ЖУРНАЛ ДЕЙСТВИЙ (История изменений) ---------- */
// человекочитаемые названия сущностей
const ENTITY_LABEL={
  orders:'Заказ',pickups:'Заявка на забор',partners:'Партнёр',cities:'Город',districts:'Район',
  couriers:'Курьер (заборщик)',order_couriers:'Курьер по заказам',sales_managers:'Менеджер по продажам',
  processors:'Обработчик',statuses:'Статус забора',order_statuses:'Статус заказа',delivery_types:'Тип доставки',
  courier_cities:'Курьерский город',post_ips:'ИП для Почты',extra_statuses:'Статус (курьера, проверки, контроля)',profiles:'Сотрудник',roles:'Роль',warehouses:'Склад отправки',auth:'Система',
  finance_entries:'Проводка',finance_kassa:'Касса',finance_categories:'Категория расхода',
  finance_income_categories:'Категория прихода',finance_partners:'Партнёр (финансы)',
  warehouse_partners:'Партнёр Fullfilment',products:'Товар',inbound_orders:'Заказ КЕТ',shipments:'Отправка межгород',
};
// человекочитаемые подписи полей (для детальных правок)
const FIELD_LABEL={
  code:'Код',client:'ФИО клиента',phone:'Телефон',address:'Адрес',sender:'Отправитель',
  delivery_id:'Тип доставки',courier_city_id:'Город (курьер.)',city_id:'Город',pickup_city_id:'Город забора',status_id:'Статус',
  order_status_id:'Статус',weight:'Вес',qty:'Кол-во',index:'Индекс',track:'Трек-код',order_sum:'Сумма заказа',
  cost:'Стоимость доставки',pay_date:'Дата оплаты',deliver_date:'Дата доставки',pickup_date:'Дата забора',call_status:'Статус обзвона',
  post_ip_id:'ИП для Почты',order_courier_id:'Курьер по заказам',courier_id:'Курьер',sales_id:'Менеджер продаж',
  processor_id:'Обработчик',district_id:'Район',name:'Наименование',fio:'ФИО',orders:'Кол-во заказов',
  full_name:'ФИО',position:'Должность',role_id:'Роль',color:'Цвет',tariff_post:'Тариф почта',
  tariff_courier:'Тариф курьер',qr_code:'QR-код',id_doc:'Уд. личности',paid_by_sender:'Оплачено отправителем',
  sender_pay_via:'Кто платит',
  give_packets:'Пакеты для партнёра',give_invoices:'Накладные для партнёра',
  pack_size:'Размер пакета для партнёра',daily_pickup:'Ежедневный забор',
  auto_created:'Создана автоматически',
  region:'Область',city_text:'Нас. пункт',comment:'Комментарий',base_type:'Базовый тип',perms:'Права',
  order_paid:'Оплачен заказ'
};
// поля, которые не показываем в истории (служебные)
const LOG_SKIP_FIELDS=new Set(['id','created_at','status_at','status_history','photos','ket_id','ket_track','ket_synced_at','perms']);
// форматирование значения поля для отображения старое→новое
function logFieldValue(field,v){
  if(v==null||v==='')return '—';
  try{
    if(field==='status_id'||field==='order_status_id'){const s=orderStatusObj(v)||statusObj(v);return s?s.name:String(v);}
    if(field==='delivery_id')return deliveryName(v);
    if(field==='city_id')return cityName(v);
    if(field==='pickup_city_id')return cityName(v);
    if(field==='courier_city_id')return courierCityName(v);
    if(field==='district_id')return districtName(v);
    if(field==='courier_id')return courierName(v);
    if(field==='order_courier_id')return orderCourierName(v);
    if(field==='sales_id')return salesName(v);
    if(field==='processor_id')return processorName(v);
    if(field==='post_ip_id')return postIpName(v);
    if(field==='partner_id')return partnerName(v);
    if(field==='role_id')return roleName(v);
    if(field==='phone')return phoneDisplay(v)||String(v);
    if(field==='paid_by_sender')return v?'да':'нет';
    if(field==='sender_pay_via')return v==='partner_self'?'Партнёр, свои условия':v==='pickup_gold'?'Kaspi Gold курьера':'—';
    if(field==='order_paid')return v?'да':'нет';
  }catch(e){}
  return String(v);
}
// собрать дифф полей между старой и новой записью
function buildChanges(before,after){
  const out=[];const keys=new Set([...Object.keys(before||{}),...Object.keys(after||{})]);
  keys.forEach(k=>{
    if(LOG_SKIP_FIELDS.has(k))return;
    const a=before?before[k]:undefined, b=after?after[k]:undefined;
    const na=(a==null?'':String(a)), nb=(b==null?'':String(b));
    if(na===nb)return;
    out.push({field:k,label:FIELD_LABEL[k]||k,old:logFieldValue(k,a),new:logFieldValue(k,b)});
  });
  return out;
}
// записать действие в журнал (не блокирует основную операцию при ошибке)
async function logAction(action,entity,opts={}){
  try{
    const row={
      user_id:(S.me&&S.me.id)||null,
      user_name:(S.me&&(S.me.full_name||S.me.email))||'—',
      action,entity,
      entity_id:opts.entity_id!=null?String(opts.entity_id):null,
      entity_label:opts.entity_label||null,
      changes:opts.changes&&opts.changes.length?opts.changes:null,
      meta:opts.meta||null,
    };
    await sb.from('activity_log').insert(row);
  }catch(e){console.error('logAction',e);}
}
// удобные подписи объектов
function orderLabel(o){return o?('#'+(o.code||o.id)):'';}
function pickupLabel(p){return p?(p.name||('заявка '+p.id)):'';}

/* ======== СПРАВОЧНИК ОТДЕЛЕНИЙ КАЗПОЧТЫ: ИНДЕКС → ПУНКТ ВЫДАЧИ (19.10.2026) ========
   Просьба владельца: «когда менеджеры заполняют заказы и переписывают индекс, чтобы
   вписанный индекс сразу смотрелся в интернете и показывал область и адрес этого пункта
   выдачи — сверяться».

   СПРАШИВАТЬ КАЗПОЧТУ НА КАЖДУЮ ЦИФРУ НЕЛЬЗЯ, И НЕ ТОЛЬКО ИЗ-ЗА СКОРОСТИ: их SOAP
   ПО ИНДЕКСУ НЕ ИЩЕТ ВООБЩЕ. Метод `SearchCity2` принимает только название отделения —
   на `080007` отвечает «no data» (проверено 19.10.2026). Зато по названию он отдаёт полную
   карточку: индекс, область, район, город, улицу, дом, координаты, график и выдают ли там
   посылки. Поэтому справочник собран ОДИН РАЗ (`tools/kazpost-offices.py`, 3677 отделений →
   2719 индексов) и лежит в `assets/kazpost-index.json`: 522 КБ, по сети 83 КБ сжатым.

   ГРУЗИТСЯ ЛЕНИВО И ОДИН РАЗ ЗА СЕАНС — только когда реально открыли почтовый заказ. Класть
   его в общую загрузку при входе незачем: курьеру и складу он не нужен вовсе.

   У ОДНОГО ИНДЕКСА БЫВАЕТ НЕСКОЛЬКО ТОЧЕК (отделение, банкомат, автомат выдачи). В таблицу
   отобрана лучшая: действующая, с выдачей и не банкомат — то есть та, куда посылка и придёт.
   Правило отбора живёт в инструменте, а не здесь: в CRM таблица уже готовая. */
let _kpIdx=null, _kpIdxWait=null;
function kpIndexTable(){
  if(_kpIdx)return Promise.resolve(_kpIdx);
  if(_kpIdxWait)return _kpIdxWait;
  _kpIdxWait=fetch('assets/kazpost-index.json?v=5c674e0b')
    .then(r=>r.ok?r.json():null)
    .then(j=>{_kpIdx=(j&&j.i)||{};return _kpIdx;})
    .catch(e=>{console.warn('справочник индексов',e);_kpIdx={};return _kpIdx;});
  return _kpIdxWait;
}
/* АДРЕС ОТДЕЛЕНИЯ ОДНОЙ СТРОКОЙ — так, как его пишут на конверте:
   «г. Жанаозен, Мангистауская область, Шугыла 24Б».

   РАЙОН ставим только для сёл и посёлков. У городов в справочнике Казпочты он либо
   повторяет город («Жанаозен район», «Тараз район»), либо это район ВНУТРИ города
   («Сарыарка район») — в почтовом адресе оба лишние, посылку всё равно ведёт индекс.
   А у села он обязателен: «с. Шортанды, Шортандинский район» без него не найти.

   ОБЛАСТЬ пропускаем, когда она и есть город: Астана и Алматы в справочнике записаны
   областью сами себе, и вышло бы «г. Астана, Астана». */
function kpOfficeAddress(r){
  if(!r)return '';
  const city=[r.ct,r.c].filter(Boolean).join(' ');
  const inCity=(r.ct==='г.')||(r.o&&r.o===r.c);   // город или город-область (Астана, Алматы)
  /* Район у села нужен, но не всякий: «Жанаозен район» и «Тараз район» просто повторяют
     название, а «Шиелийский район» при селе Шиели — нет, и без него адрес неполон.
     Поэтому сравниваем район БЕЗ слова «район» с названием посёлка целиком, а не по
     вхождению: «Шиелийский» начинается на «Шиели», и проверка вхождением срезала его зря. */
  const rBare=(r.r||'').replace(/\s*район\s*/i,'').trim().toLowerCase();
  const rayon=(r.r&&!inCity&&rBare!==String(r.c||'').trim().toLowerCase())?r.r:'';
  const obl=(r.o&&r.o!==r.c)?r.o:'';
  // В реестре Казпочты у 43 отделений в адресе подчёркивания вместо пробелов
  // («Кенесары_хан_65А») — в адрес заказа это попадать не должно.
  const a=String(r.a||'').replace(/_+/g,' ').replace(/\s+/g,' ').trim();
  return [city,rayon,obl,a].filter(Boolean).join(', ');
}
/* Что CRM сама вписала в адрес в прошлый раз. Нужно, чтобы поправленный индекс обновил
   адрес, а НАБРАННЫЙ РУКАМИ адрес остался нетронутым: если в поле лежит ровно наша прошлая
   подстановка — заменяем, если человек там что-то писал — не трогаем вовсе. */
let _kpAutoAddr='';
/* ПУСТОЙ АДРЕС В РЕЕСТРЕ И НА БЛАНКЕ (24.12.2026). Карточка показывает адрес отделения по индексу сразу при открытии,
   но в базу он попадает только по «Сохранить». Заказ из чата, где клиент дал один индекс, уходил в реестр почты и на
   бланк без адреса, хотя в карточке он виден. Здесь тем же правилом (kpOfficeAddress) дополняем строки перед печатью:
   только пустой адрес и только индекс, который есть в справочнике. Вписанный адрес не трогаем. */
async function kpFillAddr(rows){
  const need=(rows||[]).filter(r=>r&&!String(r.address||'').trim()&&/^\d{6}$/.test(String(r.index||'').trim()));
  if(!need.length)return 0;
  let n=0;
  try{
    const tbl=await kpIndexTable();
    need.forEach(r=>{const a=kpOfficeAddress(tbl&&tbl[String(r.index).trim()]);if(a){r.address=a;n++;}});
  }catch(e){console.warn('адрес по индексу не подставлен',e);}
  return n;
}
/* Под полем индекса остаются ТОЛЬКО предупреждения (19.10.2026, просьба владельца: «эту
   информацию автоматом вставляй в строку адреса вместо того, что снизу индекса пишет»).
   Сам адрес отделения уходит в «Адрес получателя» — там он и нужен, а дублировать его
   подсказкой незачем. Тип отделения и кнопку «на карте» убрали тогда же. */
/* ЧТО ДЕЛАТЬ, КОГДА ТОЧНОГО ИНДЕКСА В СПРАВОЧНИКЕ НЕТ (19.10.2026).
   Владелец поймал на живом заказе: `120701` — это «Шиели-1», в интернете он находится, а
   CRM писала «такого индекса нет». Проверено: дело НЕ в нашей выборке — у самой Казпочты в
   `SearchCity2` его нет вовсе (поиск по «Шиели» отдаёт 120001, 120700 и 120703). Сторонние
   сайты индексов живут на другом, более полном наборе данных.

   Зато соседи по индексу на месте: 1207** — это двадцать с лишним отделений, и у ВСЕХ
   «Шиелийский район, Кызылординская область». Этого хватает для сверки: главная ошибка в
   индексе — не улица, а область, из-за которой посылка уезжает через всю страну.

   Поэтому: не нашли точный — берём соседей по первым четырём цифрам (потом трём, потом
   двум) и показываем ТОЛЬКО то, что у них СОВПАДАЕТ ПОЛНОСТЬЮ. Разошлись — не показываем:
   приблизительная подсказка, выдуманная из разных районов, хуже честного «не нашли». */
function kpIndexApprox(tbl,idx){
  for(const len of [4,3,2]){
    const pre=idx.slice(0,len), hits=[];
    for(const k in tbl)if(k.length===6&&k.indexOf(pre)===0)hits.push(tbl[k]);
    if(!hits.length)continue;
    const only=f=>{const set=new Set(hits.map(h=>h[f]).filter(Boolean));return set.size===1?[...set][0]:'';};
    const o=only('o'), r=only('r');
    if(o||r)return {o,r,n:hits.length};
  }
  return null;
}
async function kpIndexHint(code){
  const box=$('o_index_info');
  const idx=String(code||'').replace(/\D/g,'');
  if(idx.length<6){if(box)box.innerHTML='';return;}
  if(box)box.innerHTML='<span class="idx-wait">смотрим по справочнику Казпочты…</span>';
  const tbl=await kpIndexTable();
  // Пока грузилось, человек мог набрать другой индекс — ответ старого запроса выбрасываем.
  const now=(($('o_index')||{}).value||'').replace(/\D/g,'');
  if(now&&now!==idx)return;
  const rec=tbl[idx];
  if(!rec){
    const near=kpIndexApprox(tbl,idx);
    if(near){
      const where=[near.r,near.o].filter(Boolean).join(', ');
      if(box)box.innerHTML=`<span class="idx-ok">≈ ${esc(where)}</span>`
        +`<span class="idx-type">точного отделения по индексу ${esc(idx)} в справочнике Казпочты нет —`
        +` это по соседним индексам (${near.n})</span>`
        +(($('o_address')&&!$('o_address').disabled)?'<button type="button" class="link-btn" id="idxUse">подставить в адрес</button>':'');
      const el2=$('o_address'), use2=$('idxUse');
      // Адрес тут НЕ подставляем сами, даже в пустое поле: улицы отделения мы не знаем, а
      // «район, область» без улицы — это ещё не адрес. Решает человек.
      if(use2&&el2)use2.onclick=()=>{
        el2.value=where;_kpAutoAddr=where;
        el2.dispatchEvent(new Event('input',{bubbles:true}));
        if(box)box.innerHTML='';toast('Подставлены район и область');
      };
      return;
    }
    // Полезный сигнал, а не придирка: чаще всего так видно опечатку в цифрах. Но справочник
    // собран на дату, поэтому «нет» значит «не нашли», а не «не существует».
    if(box)box.innerHTML='<span class="idx-bad">⚠ Такого индекса в справочнике Казпочты нет — проверьте цифры</span>';
    // Адрес, который мы же и подставили по прошлому индексу, убираем: индекс теперь другой,
    // и оставить от него адрес — значит оставить заведомо чужой город в заказе.
    {const el=$('o_address');
     if(el&&!el.disabled&&_kpAutoAddr&&(el.value||'').trim()===_kpAutoAddr){
       el.value='';_kpAutoAddr='';el.dispatchEvent(new Event('input',{bubbles:true}));}}
    return;
  }
  /* ПРО «ВЫДАЧУ» НЕ ПРЕДУПРЕЖДАЕМ, хотя признак в справочнике есть (19.10.2026).
     Проверил на данных: `Vydacha = нет` стоит у 458 индексов из 2718 — каждого шестого. И
     это чаще не «сюда нельзя», а технический сектор, который у Казпочты единственный под
     этим индексом: у 050012 в реестре только «Сектор КГПО», хотя посылки в Алматы 050012
     ходят нормально. Отличить «правда не выдают» от «в реестре записан только сектор»
     нечем, а красная строка на каждом шестом индексе — это шум, который перестают читать.
     Поле `v` в справочнике оставлено: пригодится, если появится, чем его уточнить. */
  if(box)box.innerHTML='';
  const addr=kpOfficeAddress(rec);
  const el=$('o_address');
  if(!el||!addr)return;
  const cur=(el.value||'').trim();
  const mine=!cur||cur===_kpAutoAddr;              // поле пустое или там наша же подстановка
  if(mine&&!el.disabled){
    el.value=addr;_kpAutoAddr=addr;
    el.dispatchEvent(new Event('input',{bubbles:true}));  // продлить захват в «Заполнении»
    return;
  }
  /* АДРЕС УЖЕ НАПИСАН РУКАМИ — ТОГДА ПОКАЗЫВАЕМ ЕГО ПОДСКАЗКОЙ (19.10.2026).
     В «Заполнении» это обычный случай: менеджер сперва распознаёт данные с фото или
     вписывает адрес с бланка, и только потом набирает индекс. Затирать написанное нельзя,
     но и молчать было нельзя — а именно так и вышло: владелец сказал «в Заполнении индекс
     внутри города не показывает адрес». Не показывал ничего, потому что поле было занято.

     Поэтому здесь и нужна подсказка: сверить адрес с бланка и отделение по индексу — это
     ровно то, ради чего всё и затевалось. Кнопка «подставить» оставляет решение за
     человеком: адрес с бланка бывает точнее (подъезд, ориентир), а бывает и ошибкой. */
  if(box)box.innerHTML=(box.innerHTML||'')
    +`<span class="idx-ok">📮 ${esc(addr)}</span>`
    +(el.disabled?'':'<button type="button" class="link-btn" id="idxUse">подставить в адрес</button>');
  const use=$('idxUse');
  if(use)use.onclick=()=>{
    el.value=addr;_kpAutoAddr=addr;
    el.dispatchEvent(new Event('input',{bubbles:true}));
    if(box)box.innerHTML='';
    toast('Адрес отделения подставлен');
  };
}

/* ---------- ОБРАТНАЯ СТОРОНА: АДРЕС → ИНДЕКС (19.10.2026) ----------
   Просьба владельца: «в Заполнении сделай в обратную сторону: если почтовый заказ и на фото
   индекса нет, чисто адрес, — когда вписываешь адрес, он предлагает автоматом индекс этого
   адреса».

   У КАЗПОЧТЫ ОБРАТНОГО ПОИСКА НЕТ ВООБЩЕ: в их SOAP восемнадцать методов, и ни один не
   ищет по адресу (`SearchCity2` принимает только НАЗВАНИЕ отделения — раздел 6f). Поэтому
   считаем по тому же офлайн-справочнику `assets/kazpost-index.json`, что и прямое
   направление, — другого источника у нас нет.

   ЧТО МЫ ЗНАЕМ, А ЧЕГО НЕТ. В справочнике лежат отделения: индекс и адрес САМОГО отделения.
   Какая улица к какому отделению приписана — не знает никто, кроме Казпочты. Значит:

   | В населённом пункте | Что делаем |
   |---|---|
   | одно отделение (1224 из 1496) | индекс однозначен — подставляем сам |
   | 2–8 отделений (261) | подставляем ГЛАВНОЕ, и прямо пишем, что в городе их N |
   | больше 8 (11 городов) | НЕ подставляем: в Алматы 46 отделений, индекс зависит от улицы |

   То есть на 1485 населённых пунктах из 1496 вопрос закрыт, а в одиннадцати больших городах
   мы честно говорим, что угадать нельзя, и предлагаем выбрать из списка.

   ГЛАВНОЕ ОТДЕЛЕНИЕ — ЭТО ИНДЕКС С НУЛЯМИ НА КОНЦЕ: Балхаш 100300, Шиели 120700, Жанаозен
   130200, Алтай 070800. Проверено на данных — сходится везде. Посылку в небольшой город
   ведёт именно оно, а дальше её разбирают на месте.

   НАСТОЯЩИЕ ИНДЕКСЫ НАЧИНАЮТСЯ С 01–20 (17–20 — новые коды Казпочты: Шымкент, Абайская, Туркестанская, Улытауская; 21.12.2026). В реестре Казпочты есть ещё полторы сотни
   внутренних номеров вида `8xxxxx`/`9xxxxx` (у Алматы их набиралось 168 против 46 настоящих).
   Набрать такой человек не может, а подставить его мы были обязаны не уметь — отсюда
   `KP_REAL_INDEX`. */
const KP_REAL_INDEX=/^(0[1-9]|1[0-9]|20)\d{4}$/;
/* НОВЫЙ ИНДЕКС КАЗПОЧТЫ (21.12.2026, просьба владельца): у дома теперь 7 знаков, например
   Z05P5C8. Регистрация у почты, трек и бланк работают с 6-значным индексом ОТДЕЛЕНИЯ, поэтому
   новый код переводится открытым справочником почты (api.post.kz/api/byPostcode — без ключа,
   отвечает браузеру напрямую; уходит только сам код): отделение, обслуживающее дом
   (receive_index), иначе старый индекс (oldPostcode). Так же делает ассистент WhatsApp. */
const KP_NEW_PC=/^[A-Z]\d{2}[A-Z]\d[A-Z]\d$/;
const KP_CYR2LAT={'А':'A','В':'B','Е':'E','К':'K','М':'M','Н':'H','О':'O','Р':'P','С':'C','Т':'T','Х':'X','У':'Y','З':'Z'};
const kpNewPcNorm=v=>String(v==null?'':v).toUpperCase().replace(/[\s-]/g,'').replace(/[А-ЯЁ]/g,ch=>KP_CYR2LAT[ch]||ch);
const _kpNewPcCache=new Map();
async function kpNewPostcode(code){
  if(_kpNewPcCache.has(code))return _kpNewPcCache.get(code);
  try{
    const r=await fetch('https://api.post.kz/api/byPostcode/'+encodeURIComponent(code),{signal:AbortSignal.timeout(8000)});
    if(!r.ok)return null;                  // сбой почты не запоминаем
    const d=await r.json();
    const x=(Array.isArray(d&&d.data)?d.data:[]).find(y=>String(y&&y.postcode||'').toUpperCase()===code)||null;
    const idx=[x&&x.receive_index,x&&x.oldPostcode].map(v=>String(v==null?'':v).replace(/\D/g,'')).find(v=>KP_REAL_INDEX.test(v))||'';
    const res=idx?{index:idx,addr:String(x.address||'').slice(0,120)}:null;
    _kpNewPcCache.set(code,res);
    return res;
  }catch(e){return null;}
}
/* Поле «Индекс»: начали набирать или вставили новый индекс (первая — буква) — буквы не
   стираем, а на седьмом знаке спрашиваем почту и ставим 6 цифр отделения (событие input
   уходит дальше — подсказка отделения и проверки работают как с обычным индексом).
   Вернёт true, если значение — новый индекс (обычную очистку до цифр тогда не делать). */
function kpIndexTyped(el,infoEl){
  if(!el)return false;
  const pc=kpNewPcNorm(el.value);
  if(!/^[A-Z]/.test(pc))return false;
  const part=pc.replace(/[^0-9A-Z]/g,'').slice(0,7);
  if(part!==el.value)el.value=part;
  el.style.borderColor='';
  const say=h=>{if(infoEl)infoEl.innerHTML=h;};
  if(!KP_NEW_PC.test(part)){say('<span class="idx-type">новый индекс — 7 знаков, например Z05P5C8</span>');return true;}
  say('<span class="idx-wait">ищем отделение по новому индексу в справочнике Казпочты…</span>');
  kpNewPostcode(part).then(res=>{
    if(kpNewPcNorm(el.value)!==part)return;              // пока ждали, набрали другое
    if(!res){
      say(`<span class="idx-type">новый индекс ${esc(part)} не нашёлся в справочнике Казпочты — впишите 6-значный индекс отделения</span>`);
      if(!infoEl)toast(`Новый индекс ${part} не нашёлся у Казпочты — впишите 6-значный индекс отделения`,7000);
      el.style.borderColor='var(--rust)';
      return;
    }
    el.value=res.index;
    toast(`Новый индекс ${part} → отделение ${res.index}`+(res.addr?` · по справочнику почты это ${res.addr}`:''),8000);
    el.dispatchEvent(new Event('input',{bubbles:true}));
  });
  return true;
}
const KP_AUTO_MAX=8;              // сколько отделений в городе ещё позволяют подставить главное
// Слова-указатели перед названием: «г. Балхаш», «с. Шортанды», «аул Акжар». Нужны, чтобы
// отличить населённый пункт от улицы с тем же именем — «Абая 50» в Алматы это улица, а
// «г. Абай» в Карагандинской области город.
const KP_MARKERS=/^(г|гор|город|қ|с|село|п|пос|поселок|пгт|ст|станция|аул|а)$/;
/* А ЭТО ЗАПРЕТ, И ОН ВАЖНЕЕ РАЗРЕШЕНИЯ. «проспект Достык 12» — это улица, но Достык ещё и
   посёлок (их семь в разных областях), и первая версия молча подставила 040212. Улица с
   названием города — обычное дело: Достык, Абай, Сатпаев, Тараз. Поэтому слово-указатель
   улицы ПЕРЕД названием отменяет совпадение целиком. Пусть лучше CRM скажет «не нашли», чем
   отправит посылку в чужую область. */
const KP_STREET=/^(ул|улица|уч|пр|просп|проспект|пр-т|мкр|микрорайон|д|дом|кв|шоссе|пер|переулок|бульвар|б-р|тупик|квартал|проезд|тракт|жм|жилой)$/;
/* Сокращения областей из реестров: «ВКО г Алтай» — область названа, но слова
   «Восточно-Казахстанская» в адресе нет, и одноимённые сёла не развести. */
const KP_OBL_ABBR={вко:'восточно',зко:'западно',ско:'северно',юко:'южно', казо:'казахстан',
  кзо:'кызылорд',акм:'акмолин',актоб:'актюбин',карагандинская:'караганд'};
function kpNorm(s){
  return String(s||'').toLowerCase().replace(/ё/g,'е')
    .replace(/[^a-zа-я0-9-]+/g,' ').replace(/\s+/g,' ').trim();
}
let _kpCities=null;
function kpCities(tbl){
  if(_kpCities)return _kpCities;
  _kpCities={};
  for(const k in tbl){
    if(!KP_REAL_INDEX.test(k))continue;
    const n=kpNorm(tbl[k].c); if(!n)continue;
    (_kpCities[n]||(_kpCities[n]=[])).push(k);
  }
  return _kpCities;
}
// Сколько нулей на конце — столько «главности» у отделения (см. выше).
const kpTailZeros=k=>k.length-k.replace(/0+$/,'').length;
// Область названа в адресе? Нужно, когда одно и то же название есть в нескольких областях
// (таких 169). Сверяем по началу первого слова: «Кызылординская» ⊃ «кызылорд».
function kpRegionHit(norm,o){
  const w=kpNorm(o).split(' ')[0]; if(!w||w.length<5)return false;
  const stem=w.slice(0,7);
  const toks=norm.split(' ');
  if(toks.some(t=>t.indexOf(stem)===0||(stem.indexOf(t)===0&&t.length>=6)))return true;
  // «ВКО», «ЗКО» — область названа сокращением, полного слова в адресе нет.
  return toks.some(t=>KP_OBL_ABBR[t]&&w.indexOf(KP_OBL_ABBR[t])===0);
}
/* Найти населённый пункт в тексте адреса. Берём САМОЕ ДЛИННОЕ совпадение («им. Бауыржан
   Момышулы», а не «Бауыржан»), при равенстве — то, перед которым стоит «г.»/«с.», при
   равенстве — то, что встретилось раньше: адрес пишут от области к улице, и название
   города стоит до названия улицы. */
function kpAddrMatch(tbl,addr){
  const norm=kpNorm(addr);
  if(norm.length<4)return null;
  const map=kpCities(tbl), w=norm.split(' ');
  let best=null;
  for(let i=0;i<w.length;i++){
    for(let len=Math.min(4,w.length-i);len>=1;len--){
      const name=w.slice(i,i+len).join(' ');
      if(!map[name])continue;
      if(i>0&&KP_STREET.test(w[i-1]))break;        // «проспект Достык» — это улица, а не посёлок
      const cand={name,at:i,len,mark:(i>0&&KP_MARKERS.test(w[i-1]))?1:0,codes:map[name]};
      if(!best||cand.len>best.len||(cand.len===best.len&&(cand.mark>best.mark
        ||(cand.mark===best.mark&&cand.at<best.at))))best=cand;
      break;                       // с этой позиции длиннее уже не будет
    }
  }
  if(!best)return null;
  let codes=best.codes.slice();
  // Одноимённые в разных областях разводим по области, если она в адресе названа.
  if(codes.length>1){
    const nar=codes.filter(k=>kpRegionHit(norm,tbl[k].o));
    if(nar.length)codes=nar;
  }
  // В большом городе единственная зацепка — улица отделения. Совпала с улицей в адресе —
  // это отделение и предлагаем первым: почта обслуживает свою округу.
  const street=codes.filter(k=>{
    const st=kpNorm(tbl[k].a).split(' ').filter(x=>x.length>5);
    return st.some(x=>w.some(t=>t.length>5&&(t.indexOf(x.slice(0,6))===0||x.indexOf(t.slice(0,6))===0)));
  });
  codes.sort((a,b)=>kpTailZeros(b)-kpTailZeros(a)||a.localeCompare(b));
  return {name:best.name,codes,street,rec:tbl[codes[0]]};
}
/* Что CRM сама подставила в индекс. Как и `_kpAutoAddr`, нужно ровно для одного: правка
   адреса должна обновить НАШ индекс и не трогать набранный руками. */
let _kpAutoIndex='', _kpPickedIndex='';
async function kpAddrHint(addr){
  const box=$('o_addr_info'); if(!box)return;
  const el=$('o_index');
  // Индекса нет у курьерского заказа вовсе, а в чужой набранный индекс не лезем.
  if(!el||el.disabled){box.innerHTML='';return;}
  const cur=(el.value||'').replace(/\D/g,'');
  if(cur&&cur!==_kpAutoIndex){box.innerHTML='';return;}
  if(kpNorm(addr).length<4){box.innerHTML='';return;}
  const tbl=await kpIndexTable();
  // Пока грузилось, адрес могли дописать — ответ старого запроса выбрасываем.
  if(kpNorm(($('o_address')||{}).value||'')!==kpNorm(addr))return;
  const m=kpAddrMatch(tbl,addr);
  if(!m){
    box.innerHTML='<span class="idx-type">населённый пункт в справочнике Казпочты не нашли —'
      +' индекс впишите с бланка</span>';
    return;
  }
  const put=(code,why)=>{
    el.value=code;_kpAutoIndex=code;
    el.style.borderColor='';
    el.dispatchEvent(new Event('input',{bubbles:true}));   // заодно проверит индекс и продлит захват
    if(why)toast(why);
  };
  const place=[m.rec.ct,m.rec.c].filter(Boolean).join(' ');
  const pick=(code,label)=>`<button type="button" class="link-btn" data-kpidx="${code}">${esc(code)}${
    label?' · '+esc(String(label).replace(/_+/g,' ')):''}</button>`;
  if(m.codes.length<=KP_AUTO_MAX){
    const onStreet=(m.street[0]&&m.codes.indexOf(m.street[0])>=0)?m.street[0]:'';
    /* ВЫБРАННОЕ ОТДЕЛЕНИЕ ПЕРЕБИВАЕТ НАШЕ. Нажатие кнопки «100301 · Ленина 7» ставит индекс
       и перерисовывает подсказку — а перерисовка подставляла главное обратно, и выбор
       отменялся сам. Поэтому: индекс уже из списка этого населённого пункта — оставляем как
       есть. Сменили адрес на другой город — индекс в список не попадёт, и подставится новый. */
    const code=(cur&&m.codes.indexOf(cur)>=0)?cur:(onStreet||m.codes[0]);
    if(cur!==code)put(code);
    const others=m.codes.filter(k=>k!==code);
    /* ПОДПИСЬ НЕ ДОЛЖНА ВРАТЬ. «Подставили главное» верно, только когда у индекса нули на
       конце; у Сатпаева, например, их нет ни у одного (100697, 101301, 160521), и первая
       версия всё равно писала «главное» — то есть выдавала «первое по порядку» за решение.
       Три случая — три разные подписи, и в третьем прямо сказано сверить по улице. */
    const why=m.codes.length===1 ? 'единственное отделение'
      : (code===_kpPickedIndex) ? `выбрано вручную, всего отделений ${m.codes.length}`
      : (onStreet===code) ? `отделение на этой улице, всего в населённом пункте ${m.codes.length}`
      : kpTailZeros(code) ? `отделений в населённом пункте ${m.codes.length}, подставили главное`
      : `отделений в населённом пункте ${m.codes.length}, главного среди них нет — сверьте по улице`;
    box.innerHTML=`<span class="idx-ok">📮 Индекс ${esc(code)} — ${esc(place)}</span>`
      +`<span class="idx-type">${why}</span>`
      +others.slice(0,6).map(k=>pick(k,tbl[k].a)).join('');
  }else{
    // Одиннадцать больших городов. Подставлять нельзя — и это главное, что здесь надо
    // сказать вслух: иначе человек решит, что CRM «не сработала», и впишет что попало.
    const list=[...m.street,...m.codes.filter(k=>m.street.indexOf(k)<0)].slice(0,6);
    box.innerHTML=`<span class="idx-ok">📮 ${esc(place)} — отделений ${m.codes.length}</span>`
      +`<span class="idx-type">индекс зависит от улицы, сами не подставляем${
        m.street.length?' · по улице похоже на первый':''}</span>`
      +list.map(k=>pick(k,tbl[k].a)).join('');
  }
  box.querySelectorAll('[data-kpidx]').forEach(b=>{
    b.onclick=()=>{
      _kpPickedIndex=b.dataset.kpidx;        // чтобы подпись не выдавала выбор за нашу догадку
      put(_kpPickedIndex,'Индекс подставлен');
      kpAddrHint(($('o_address')||{}).value||'');
    };
  });
}

/* ---------- ФОТО (Supabase Storage) ---------- */
const PHOTO_BUCKET='pickup-photos';

/* ---------- ФОТО: приватное хранилище и временные ссылки ---------- */
// На фото накладных — ФИО, адреса и телефоны получателей. Раньше хранилище было
// открыто всему интернету: ссылка работала у любого, без входа и навсегда. А сами
// ссылки лежали в поле photos таблицы заказов, которая до 18.09.2026 читалась кем
// угодно — то есть готовый список рабочих ссылок мог утечь целиком.
// Теперь бакет закрыт, а под каждый показ выдаётся временная ссылка: живёт час и
// создаётся только потому, что сотрудник вошёл в систему. Делает это браузер сам,
// никакой выдачи доступов вручную.
const PHOTO_URL_TTL=3600;                 // секунд
const _photoUrlCache=new Map();           // путь → {url, exp}
function _photoPathFromUrl(u){
  if(!u)return '';
  if(!/^https?:\/\//.test(u))return u;    // это уже путь, а не ссылка
  const m=String(u).match(new RegExp('/'+PHOTO_BUCKET+'/(.+)$'));
  return m?decodeURIComponent(m[1].split('?')[0]):'';
}
// путь в хранилище: у записей он лежит рядом со ссылкой, но у самых старых мог
// не сохраниться — тогда достаём его из самой ссылки
function photoPath(f){
  if(!f)return '';
  if(typeof f==='string')return _photoPathFromUrl(f);
  return f.path||_photoPathFromUrl(f.url||'');
}
function cachedPhotoUrl(f){
  const c=_photoUrlCache.get(photoPath(f));
  return c&&c.exp>Date.now()+60000?c.url:'';
}
// подписываем пачкой — один запрос на весь экран, а не по одному на каждое фото
async function signPhotoPaths(paths){
  const now=Date.now(),need=[],out=new Map();
  for(const pt of paths){
    if(!pt)continue;
    const c=_photoUrlCache.get(pt);
    if(c&&c.exp>now+60000)out.set(pt,c.url); else need.push(pt);
  }
  if(need.length){
    try{
      const {data,error}=await sb.storage.from(PHOTO_BUCKET).createSignedUrls(need,PHOTO_URL_TTL);
      if(error)console.error('signPhotoPaths',error);
      (data||[]).forEach(r=>{
        if(r&&r.signedUrl&&!r.error){
          _photoUrlCache.set(r.path,{url:r.signedUrl,exp:now+PHOTO_URL_TTL*1000});
          out.set(r.path,r.signedUrl);
        }
      });
    }catch(e){console.error('signPhotoPaths',e);}
  }
  return out;
}
async function signedPhotoUrl(f){
  const pt=photoPath(f);
  if(!pt)return '';
  return (await signPhotoPaths([pt])).get(pt)||'';
}
// подставляет ссылки во все <img data-ph="путь">, которым их ещё не подставили
async function hydratePhotos(root){
  const scope=(root&&root.querySelectorAll)?root:document;
  const imgs=[...scope.querySelectorAll('img[data-ph]:not([data-ph-done])')];
  if(!imgs.length)return;
  imgs.forEach(i=>i.setAttribute('data-ph-done','1'));
  const map=await signPhotoPaths([...new Set(imgs.map(i=>i.getAttribute('data-ph')).filter(Boolean))]);
  imgs.forEach(i=>{const u=map.get(i.getAttribute('data-ph'));if(u)i.src=u;});
}
// фото рисуются в десятке мест — вместо правки каждого следим за появлением в DOM
let _photoObserver=null;
function startPhotoHydration(){
  if(_photoObserver||!document.body)return;
  _photoObserver=new MutationObserver(()=>{
    if(document.querySelector('img[data-ph]:not([data-ph-done])'))hydratePhotos(document);
  });
  _photoObserver.observe(document.body,{childList:true,subtree:true});
  hydratePhotos(document);
}
// сжимает изображение в браузере перед загрузкой: уменьшает до maxSide px и пережимает в JPEG.
// Возвращает Blob (или исходный файл, если сжать не удалось).
// Сжатие фото перед загрузкой.
//
// ВАЖНО, ПОЧЕМУ ЧЕРЕЗ createObjectURL, А НЕ FileReader. Раньше файл читался в
// base64-строку (readAsDataURL). Для фото с телефона это очень дорого: снимок на
// 8 МБ превращается в строку почти на 11 МБ, и она живёт в памяти вместе с самим
// файлом и раскодированным изображением. При загрузке пачкой (заборщик снимает
// десятки накладных подряд) телефон послабее просто убивает вкладку — со стороны
// это выглядит как «фото не грузятся», без всякой ошибки.
// createObjectURL не копирует файл вообще — браузер читает его с диска сам.
//
// Таймаут на раскодирование: если браузер не осилил формат (бывает с HEIC на
// Android), события onload/onerror могут не прийти вовсе, и загрузка зависала бы
// навсегда. Через 20 секунд грузим оригинал как есть — лучше большой файл, чем
// вечное ожидание.
const IMG_DECODE_TIMEOUT_MS=20000;
async function compressImage(file,maxSide=1280,quality=0.72){
  let objUrl=null;
  try{
    if(!file||!/^image\//.test(file.type||''))return file; // не картинка — как есть
    objUrl=URL.createObjectURL(file);
    const img=await new Promise((res,rej)=>{
      const i=new Image();
      const t=setTimeout(()=>rej(new Error('изображение не раскодировалось за 20 секунд')),IMG_DECODE_TIMEOUT_MS);
      i.onload=()=>{clearTimeout(t);res(i);};
      i.onerror=()=>{clearTimeout(t);rej(new Error('браузер не смог прочитать изображение'));};
      i.src=objUrl;
    });
    let {width:w,height:h}=img;
    if(w<=maxSide&&h<=maxSide&&file.size<600*1024)return file; // уже маленькое — не трогаем
    if(w>h){if(w>maxSide){h=Math.round(h*maxSide/w);w=maxSide;}}
    else{if(h>maxSide){w=Math.round(w*maxSide/h);h=maxSide;}}
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,w,h);
    const blob=await new Promise(res=>canvas.toBlob(res,'image/jpeg',quality));
    canvas.width=canvas.height=0;try{img.src='';}catch(e){}   // освобождаем память сразу, не ждём сборщик мусора
    if(!blob||blob.size>=file.size)return file; // если не стало меньше — оставляем оригинал
    return blob;
  }catch(e){console.error('compress',e);return file;}
  finally{if(objUrl)URL.revokeObjectURL(objUrl);}
}
// загружает файл в подпапку prefix (например 'order/ID'), возвращает {path,url} или null
// Фото, выбранные в системном окне телефона: отдаём только пригодные, про остальные
// честно говорим вслух.
//
// ЗАЧЕМ. На айфоне снимки часто лежат в iCloud, а не на самом телефоне (настройка
// «Оптимизация хранилища»). Когда оригинал не скачался — мало места, слабая сеть,
// iCloud на паузе — Safari отдаёт странице пустой файл либо не отдаёт ничего.
// Раньше код в обоих случаях молча выходил, и человек видел ровно то, на что
// пожаловался заборщик: «вообще ничего». Теперь видно, что именно не сложилось.
function pickedPhotoFiles(inp){
  const all=[...((inp&&inp.files)||[])];
  if(!all.length){
    toast('Фото не выбраны. Если выбирали — проверьте место на телефоне и доступ Safari к «Фото»',5000);
    return [];
  }
  const good=all.filter(f=>f&&f.size>0);
  const bad=all.length-good.length;
  if(bad)toast(bad===1
    ? '1 фото не открылось — похоже, лежит в iCloud и не скачалось. Откройте его в приложении «Фото» и повторите'
    : `${bad} фото не открылись — похоже, лежат в iCloud и не скачались. Откройте их в приложении «Фото» и повторите`,6000);
  return good;
}
const _photoBlobByFile=new WeakMap();
async function uploadPhoto(prefix,file){
  try{
    // сжимаем фото перед загрузкой — ускоряет и загрузку, и показ
    const blob=await compressImage(file);
    // сжатую копию помним: по ней Барахолка сразу читает штрих-код (barTrackFromUpload, js/09) — второй раз не сжимаем
    try{if(typeof _photoBlobByFile!=='undefined'&&file&&typeof file==='object')_photoBlobByFile.set(file,blob);}catch(e){}
    const path=`${prefix}/${Date.now()}_${Math.random().toString(36).slice(2,7)}.jpg`;
    const {error}=await sb.storage.from(PHOTO_BUCKET).upload(path,blob,{contentType:'image/jpeg',upsert:false});
    if(error){
      console.error('upload',error);
      // Самая частая причина отказа — протухший вход: читать экран человек ещё может
      // (данные уже в памяти), а записывать уже нет. Английское «JWT expired» на
      // телефоне ничего не объясняет, поэтому переводим на понятное действие.
      const m=String(error.message||error.error||'');
      if(/jwt|token|unauthorized|not authenticated|401|403/i.test(m))toast('Вход устарел — выйдите и войдите снова');
      else toast('Ошибка загрузки: '+m);
      return null;
    }
    // публичную ссылку больше не сохраняем: бакет закрыт, она всё равно не работала бы.
    // Для показа достаточно пути — под него выдаётся временная ссылка (signedPhotoUrl).
    // сохраняем, кто и когда загрузил фото (для новых фото)
    return {path,by:(S.me&&(S.me.full_name||S.me.email))||'',at:new Date().toISOString()};
  }catch(e){console.error(e);toast('Ошибка загрузки фото');return null;}
}
// совместимость со старым кодом заявок
async function uploadPickupPhoto(pickupId,file){return uploadPhoto(pickupId,file);}
async function deletePhoto(path){
  try{const {error}=await sb.storage.from(PHOTO_BUCKET).remove([path]);
    if(error){console.error('remove',error);toast('Не удалось удалить: '+error.message);return false;}return true;
  }catch(e){console.error(e);return false;}
}
async function deletePickupPhoto(path){return deletePhoto(path);}
// Вызов Edge Function для создания пользователя (с проверкой админа на сервере)
async function callCreateUser(payload){
  const {data:sess}=await sb.auth.getSession();
  const token=sess&&sess.session?sess.session.access_token:'';
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/create-user`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_ANON},
      body:JSON.stringify(payload),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok){return {error:out.error||('Ошибка '+res.status)};}
    return out;
  }catch(e){return {error:String(e&&e.message||e)};}
}
// удаление сотрудника ПОЛНОСТЬЮ — и карточка (profiles), и сама учётная запись входа (auth.users) —
// через Edge Function, поскольку удалить учётную запись входа из браузера напрямую нельзя (это
// защищено на уровне Supabase — нужен серверный service-role ключ, которого у браузера нет и не
// должно быть). Без этого шага номер телефона/логин навсегда «занят», даже если карточку удалили.
async function callDeleteUser(payload){
  const {data:sess}=await sb.auth.getSession();
  const token=sess&&sess.session?sess.session.access_token:'';
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/delete-user`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_ANON},
      body:JSON.stringify(payload),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok){return {error:out.error||('Ошибка '+res.status)};}
    return out;
  }catch(e){return {error:String(e&&e.message||e)};}
}
// отправка сообщения в WhatsApp через Kelesu (Edge Function kelesu-send) — только для
// залогиненного сотрудника.
// СЕЙЧАС НЕ ВЫЗЫВАЕТСЯ НИОТКУДА: поле ответа в карточке заказа убрано 02.10.2026 —
// переписку читают здесь, а пишут получателю из самого WhatsApp. Функцию оставили: сама
// Edge Function на месте, и вернуть отправку — это одно поле ввода и обработчик.
async function callKelesuSend(payload){
  const {data:sess}=await sb.auth.getSession();
  const token=sess&&sess.session?sess.session.access_token:'';
  try{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/kelesu-send`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+token,'apikey':SUPABASE_ANON},
      body:JSON.stringify(payload),
    });
    const out=await res.json().catch(()=>({}));
    if(!res.ok&&!out.error){return {success:false,error:'Ошибка '+res.status};}
    return out;
  }catch(e){return {success:false,error:String(e&&e.message||e)};}
}
// загружает и отрисовывает переписку WhatsApp с этим телефоном (карточка партнёра) —
// сопоставление идёт по последним 10 цифрам номера (normPhone), независимо от формата
async function loadPhoneChat(phone,boxId){
  const box=$(boxId);if(!box)return;
  const norm=normPhone(phone);
  if(!norm){box.innerHTML='<div class="hint">Нет телефона для поиска переписки</div>';return;}
  try{
    // Поля ПО ИМЕНАМ, а не '*': в kelesu_messages есть колонка `raw` — целый ответ
    // Kelesu в jsonb на каждое сообщение, и двести таких тянулись сюда зря.
    const {data,error}=await sb.from('kelesu_messages')
      .select('id,direction,body_text,message_type,created_at,status,ai_status')
      .eq('phone_norm',norm).order('created_at',{ascending:true}).limit(200);
    if(error)throw error;
    const box2=$(boxId);if(!box2)return; // модалка могла уже закрыться, пока грузили
    if(!data||!data.length){box2.innerHTML='<div class="hint">Переписки пока нет</div>';return;}
    box2.innerHTML=data.map(m=>{
      const out=m.direction==='outbound';
      const time=(fmtLogTime(m.created_at)||{}).time||'';
      return `<div style="display:flex;justify-content:${out?'flex-end':'flex-start'};margin-bottom:6px">
        <div style="max-width:75%;padding:8px 12px;border-radius:12px;background:${out?'#dcf8c6':'#fff'};border:1px solid var(--line);font-size:13px;white-space:pre-wrap;word-break:break-word">
          ${esc(m.body_text||(m.message_type&&m.message_type!=='text'?'['+esc(m.message_type)+']':'—'))}
          <div style="font-size:10px;color:var(--muted);margin-top:2px;text-align:right">${esc(time)}${out&&m.status?' · '+esc(m.status):''}</div>
        </div>
      </div>`;
    }).join('');
    box2.scrollTop=box2.scrollHeight;
  }catch(e){
    const box3=$(boxId);if(box3)box3.innerHTML='<div class="hint" style="color:var(--rust)">Не удалось загрузить переписку — возможно, таблица kelesu_messages ещё не создана</div>';
  }
}
// ВЫЗОВ EDGE-ФУНКЦИИ ОТ ИМЕНИ ВОШЕДШЕГО.
//
// Функции проверяют вход по токену сессии. Токен живёт около часа и обновляется сам, но
// у вкладки, открытой со вчера (или после сна ноутбука), обновление могло не случиться —
// и функция отвечает «Unauthorized». Человеку из этого слова ничего не понятно.
//
// Поэтому здесь: один раз пробуем обновить сессию и повторяем запрос, а если и это не
// помогло — говорим прямым текстом, что нужно войти заново, а не «Unauthorized».
async function callEdge(name,payload){
  const send=async token=>{
    const res=await fetch(`${SUPABASE_URL}/functions/v1/${name}`,{
      method:'POST',
      headers:{'Content-Type':'application/json','Authorization':'Bearer '+(token||''),'apikey':SUPABASE_ANON},
      body:JSON.stringify(payload),
    });
    // Тело читаем как текст: при отказе на уровне платформы (а не нашей функции) там
    // может прийти не JSON, и тогда из ответа не осталось бы вообще ничего.
    const raw=await res.text().catch(()=>'');
    let out={};try{out=raw?JSON.parse(raw):{};}catch(e){out={};}
    return {status:res.status,ok:res.ok,out,raw};
  };
  try{
    const {data:sess}=await sb.auth.getSession();
    let token=sess&&sess.session?sess.session.access_token:'';
    let r=await send(token);
    // 401 — дело в токене, а не в самой функции: пробуем обновить сессию и повторить
    if(r.status===401){
      try{
        // Сначала берём токен, который клиент уже обновил сам. Повторный refresh
        // со старым ключом стирает действующий вход: Auth отвечает «Refresh Token Not Found».
        const {data:again}=await sb.auth.getSession();
        const tNow=again&&again.session?again.session.access_token:'';
        if(tNow&&tNow!==token)r=await send(tNow);
        else{
          const {data:fresh}=await sb.auth.refreshSession();
          const t2=fresh&&fresh.session?fresh.session.access_token:'';
          if(t2&&t2!==token)r=await send(t2);
        }
      }catch(e){console.warn('refreshSession',e);}
    }
    if(r.status===401){
      // НЕ прячем настоящий текст: 401 бывает не только от протухшего токена, и подменять
      // его советом «обновите страницу» — значит отправить человека по ложному следу.
      // (Сам на это наступил 27.09.2026: сообщение было одно и то же при любой причине.)
      const srv=r.out.error||r.out.message||(r.raw||'').slice(0,200)||'Unauthorized';
      console.error('callEdge 401',name,r.status,r.raw);
      // ВХОД ЗАКРЫТ НА СЕРВЕРЕ: под этим аккаунтом вышли на другом устройстве (до 07.12.2026 «Выйти» закрывал
      // вход на всех устройствах сразу) или сменили пароль. Таблицы ещё открываются до часа, а действия,
      // которые проверяют вход на сервере (смена пароля, логина, удаление сотрудника), уже отказывают.
      // Функция могла ответить своим текстом («Вход не принят…»), по которому причину не узнать, —
      // спрашиваем сервер входа сами (прямым запросом: клиент на такой отказ стёр бы сессию молча).
      // ВАЖНО (16.12.2026): «вход закрыт» — ТОЛЬКО если сервер входа прямо говорит session_not_found
      // (или пользователь удалён / уволен). Просроченный токен (телефон проснулся, 4G медленный,
      // обновление токена идёт 10+ секунд) — это НЕ закрытый вход: ждём и пробуем ещё раз.
      // Раньше любой 401 от /auth/v1/user считался «закрытым входом», и курьер видел ложное «выйдите».
      const deadRe=/session_not_found|Session from session_id claim|user_not_found|user_banned/i;
      let dead=deadRe.test(String(srv)+' '+String(r.raw||''));
      if(!dead){try{
        const {data:cur}=await sb.auth.getSession();const tk=cur&&cur.session?cur.session.access_token:'';
        if(tk){const ur=await fetch(`${SUPABASE_URL}/auth/v1/user`,{headers:{apikey:SUPABASE_ANON,Authorization:'Bearer '+tk}});
          const ub=await ur.text().catch(()=>'');
          if((ur.status===401||ur.status===403)&&deadRe.test(ub))dead=true;
          else if(ur.status===401||ur.status===403){
            // токен просрочен — даём клиенту обновить его и повторяем запрос
            await new Promise(res=>setTimeout(res,2500));
            await refreshSessionOnce();
            const {data:c2}=await sb.auth.getSession();const t3=c2&&c2.session?c2.session.access_token:'';
            if(t3){const r3=await send(t3);if(r3.status!==401){if(!r3.ok&&!r3.out.error)return {success:false,error:'Ошибка '+r3.status};return r3.out;}}
          }
        }
      }catch(e){}}
      if(dead)
        return {success:false,error:'Ваш вход в CRM закрыт на сервере: под этим аккаунтом вышли на другом устройстве или сменили пароль. Нажмите «Выйти», войдите заново — и повторите действие.'};
      return {success:false,error:`Связь с сервером медленная — вход не успел обновиться. Подождите 10 секунд и повторите. `
        +`(Ответ сервера: ${srv})`};
    }
    if(!r.ok&&!r.out.error)return {success:false,error:'Ошибка '+r.status};
    return r.out;
  }catch(e){return {success:false,error:String(e&&e.message||e)};}
}
// подтягивает историю переписки из Kelesu (Edge Function kelesu-sync-history) — нужно для
// сообщений, которые были ДО подключения вебхука и поэтому отсутствуют в нашей базе
const callKelesuSyncHistory=payload=>callEdge('kelesu-sync-history',payload);
// получение реального трек-номера у Казпочты (Edge Function kazpost-get-barcode) — по одному
// заказу; функция сама сохраняет полученный трек-код прямо в заказ, тут только вызов
const callKazpostGetBarcode=orderId=>callEdge('kazpost-get-barcode',{order_id:orderId});
/* ТРЕК САМ, КОГДА ЗАКАЗ ГОТОВ (решение владельца 24.11.2026): почтовый заказ заборов, склад
   принял (sorted_at) и вес внесён — трек у Казпочты запрашивается в фоне, человек не ждёт
   13 секунд. Именно в этот момент, а не при сохранении: данные уходят в Казпочту один раз и
   там застывают, поэтому вес и сумма должны быть уже окончательными.
   Зовётся из dbUpdate после любой удачной правки заказа. Повтор безопасен: на тот же номер
   заказа Казпочта возвращает прежний ШПИ. Без индекса не запрашиваем — по нему она везёт. */
const AUTO_TRACK_ON_READY=false; // остановлено владельцем 24.11.2026 («стоп»), ждём решения
// Решение владельца 24.11.2026: только заказы, созданные С ЭТОГО ДНЯ (по Астане); старые не
// трогаем — они уехали в KET без нашего трека, и KET дал им свой. По той же причине не берём
// заказ, уже отправленный в KET: второй трек на ту же посылку отменить нечем.
const AUTO_TRACK_SINCE='2026-11-24';
const _autoTrackBusy=new Set(), _autoTrackFailed=new Map();
function autoTrackMaybe(o){
  try{
    if(!AUTO_TRACK_ON_READY||!o||!o.id||!isStaff())return;
    if(String(o.track||'').trim()||!o.sorted_at||!(Number(o.weight)>0))return;
    if(isBaraholkaOrder(o))return;
    if(localDay(o.created_at)<AUTO_TRACK_SINCE)return;
    if(o.ket_id&&String(o.ket_id)!=='0')return;
    const d=(S.delivery||[]).find(x=>x.id===o.delivery_id);
    if(!d||!/почт/i.test(d.name||''))return;
    if(!/^\d{6}$/.test(String(o.index||'').trim())||!String(o.client||'').trim()||!String(o.phone||'').trim())return;
    if(_autoTrackBusy.has(o.id))return;
    const f=_autoTrackFailed.get(o.id);
    if(f&&Date.now()-f<5*60000)return;   // Казпочта отказала — не долбим её каждой правкой
    _autoTrackBusy.add(o.id);
    callKazpostGetBarcode(o.id).then(r=>{
      _autoTrackBusy.delete(o.id);
      if(r&&r.success&&r.barcode){
        const c=(S.orders||[]).find(x=>x.id===o.id); if(c)c.track=r.barcode;
        toast('Трек-код присвоен: '+r.barcode+' · заказ '+(o.code||''));
        if(typeof scheduleRtRender==='function')scheduleRtRender();
      }else{
        _autoTrackFailed.set(o.id,Date.now());
        console.warn('авто-трек не получен',o.code,r&&r.error);
        toast('Трек для заказа '+(o.code||'')+' сам не получился — нажмите «Получить трек»');
      }
    }).catch(e=>{_autoTrackBusy.delete(o.id);_autoTrackFailed.set(o.id,Date.now());console.warn('авто-трек',e);});
  }catch(e){console.warn('autoTrackMaybe',e);}
}
// то же самое ПАЧКОЙ: один вызов функции на список заказов. Внутри функции вход
// проверяется один раз на всю пачку, а не на каждый заказ отдельно, и сама функция
// запускается один раз вместо N — Казпочта быстрее не стала, но накладные расходы ушли.
// Ответ: {success:true, results:[{order_id,success,barcode?,warning?,error?}]}
// mode='pool' — это не заказы, а номера из пула бланков (track_pool): поле в теле
// запроса другое, и функция кладёт трек в пул, а не в заказ.
const callKazpostGetBarcodeBatch=(ids,mode)=>
  callEdge('kazpost-get-barcode',mode==='pool'?{pool_ids:ids}:{order_ids:ids});
/* СВОИ ТРЕК-НОМЕРА QE (решение владельца 24.11.2026). Почтовым заказам заборов трек выдаёт
   база, а не Казпочта: серия QE5, счётчик идёт после QE505000002KZ — последнего номера
   выданного нам диапазона. Номер рождает функция jyldam_track_issue: счётчик-sequence,
   таблица выданных track_issued (уникальная), занятые диапазоны track_reserved и запрет
   дубля в самих заказах — повтор исключён на уровне базы, а не браузера.
   Запрос к Казпочте (callKazpostGetBarcode) НЕ удалён: Барахолка и бланки «заранее» идут
   по нему, а вернуть его заборам — поставить здесь false. */
const TRACK_OWN_QE=true;
const callTrackIssue=async ids=>{
  try{
    const {data,error}=await sb.rpc('jyldam_track_issue',{p_ids:ids});
    if(error)return {success:false,error:(typeof dbErrText==='function'?dbErrText(error):error.message)||'ошибка базы'};
    return {success:true,results:Array.isArray(data)?data:[]};
  }catch(e){return {success:false,error:String(e&&e.message||e)};}
};
// смена пароля сотрудника через Edge Function set-password (только для админа)
const callSetPassword=payload=>callEdge('set-password',payload);

// смена телефона/email (логина) сотрудника через Edge Function update-user (только для админа)
const callUpdateUser=payload=>callEdge('update-user',payload);

/* ================= ШАПКА МОДУЛЯ ================= */
// Одна шапка на «Заказы заборов», «Курьерскую», «Почтовую», «Барахолку» и «Заявки на забор»:
// название и кнопки в белой карточке, под ними синяя плашка с ГЛАВНЫМ числом слева и
// остальными справа через разделители. Вид нарисовал владелец 02.10.2026 и попросил
// одинаковый во всех пяти разделах — поэтому собирается ОДНОЙ функцией, а не копией
// разметки в каждом модуле: разойдутся они на первой же правке.
//
// hero  — {k:подпись, v:число/строка, unit:'₸'}, главное число слева.
// stats — [{v, k, id?, click?, active?, title?}], мелкие справа. id — просто якорь (по нему
//         модуль потом точечно обновляет число), а вид кнопки даёт ОТДЕЛЬНЫЙ флаг click:
//         иначе любая плашка с id выглядела бы нажимаемой, хотя нажимать нечего.
function moduleHead(o){
  const hero=o.hero||null;
  const stats=(o.stats||[]).filter(Boolean);
  return `<div class="mhead">
    ${o.lead||''}
    <div class="mhead-top">
      <div><h1>${o.title||''}</h1>${o.sub?`<p>${o.sub}</p>`:''}</div>
      <div class="head-actions">${o.actions||''}</div>
    </div>
    ${(hero||stats.length||o.foot)?`<div class="mhero">
      ${hero?`<div class="mhero-main">
        <div class="mhero-k">${hero.k||''}</div>
        <div class="mhero-v"${hero.id?` id="${hero.id}"`:''}>${hero.v}${hero.unit?`<span>${hero.unit}</span>`:''}</div>
      </div>`:''}
      ${stats.length?`<div class="mhero-stats">${stats.map(st=>
        `<div class="mhs${st.active?' mhs-on':''}${st.click?' mhs-click':''}"${st.id?` id="${st.id}"`:''}${st.title?` title="${esc(st.title)}"`:''}>
          <b>${st.v}</b><span>${st.k||''}</span>
        </div>`).join('')}</div>`:''}
      ${o.foot||''}
    </div>`:''}
  </div>`;
}

/* ---------- КОПИРОВАНИЕ НОМЕРА ---------- */
// Маленькая кнопка рядом с номером заказа: в гриде и в карточке. Номер диктуют партнёру
// и ищут им в чужих системах, а выделять его мышью в ячейке таблицы неудобно — на
// телефоне практически невозможно.
/* МЕНЮ «ДЕЙСТВИЕ» ПОМЕЩАЕТСЯ В ОКНО (жалоба владельца 05.12.2026: «в действии, когда открываешь, не видно»).
   Меню фиксированное, по координатам кнопки. Пунктов стало полтора десятка: вниз оно уходило за край экрана,
   а вправо — за край окна (ширина считалась как 240 px, хотя меню шире). Теперь: ширина и высота берутся
   НАСТОЯЩИЕ, меню не выходит за правый край, открывается вверх, если там больше места, а если не помещается
   и так — прокручивается внутри себя. Зовут «Заказы» (js/11) и «CPA трафик» (js/37). */
function actMenuPlace(btn,menu){
  const r=btn.getBoundingClientRect(),vw=window.innerWidth,vh=window.innerHeight;
  menu.style.position='fixed';
  menu.style.minWidth=Math.max(220,Math.min(r.width,vw-16))+'px';
  menu.style.maxWidth=(vw-16)+'px';
  menu.style.maxHeight='';menu.style.overflowY='';
  menu.style.left='0px';menu.style.top='0px';
  menu.style.display='flex';                       // показываем, чтобы измерить
  const w=menu.offsetWidth,h=menu.offsetHeight;
  const below=vh-r.bottom-14,above=r.top-14;
  const up=h>below&&above>below;
  const room=Math.max(140,up?above:below);
  menu.style.maxHeight=room+'px';menu.style.overflowY='auto';
  menu.style.left=Math.max(8,Math.min(r.left,vw-w-8))+'px';
  menu.style.top=(up?Math.max(8,r.top-6-Math.min(h,room)):(r.bottom+6))+'px';
  menu.scrollTop=0;
}
function copyBtn(text,title){
  if(!text)return '';
  return `<button type="button" class="copy-btn" data-copy="${esc(text)}" title="${esc(title||('Скопировать '+text))}" aria-label="Скопировать">`
    +`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">`
    +`<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/></svg></button>`;
}
async function copyText(t){
  t=String(t==null?'':t);
  if(!t)return false;
  try{await navigator.clipboard.writeText(t);toast('Скопировано: '+t);return true;}
  catch(e){
    // clipboard есть не везде: без https и в старых браузерах его просто нет, и обещание
    // отклоняется. Запасной путь — скрытое поле и execCommand, он работает и там.
    try{
      const ta=document.createElement('textarea');
      ta.value=t;ta.setAttribute('readonly','');
      ta.style.cssText='position:fixed;top:0;left:0;opacity:0';
      document.body.appendChild(ta);ta.select();
      const ok=document.execCommand('copy');ta.remove();
      toast(ok?('Скопировано: '+t):'Не удалось скопировать');return ok;
    }catch(e2){toast('Не удалось скопировать');return false;}
  }
}
// Слушатель ОДИН на всю страницу и в фазе ПЕРЕХВАТА: кнопка живёт внутри строки таблицы,
// у которой свой обработчик (раскрытие, двойное нажатие), и без остановки всплытия нажатие
// на копирование заодно открывало бы карточку.
document.addEventListener('click',e=>{
  const btn=e.target.closest&&e.target.closest('[data-copy]');
  if(!btn)return;
  e.stopPropagation();e.preventDefault();
  copyText(btn.dataset.copy);
},true);

/* ---------- «ВЫШЛА НОВАЯ ВЕРСИЯ» ---------- */
// У index.html нет и не может быть метки версии: адрес фиксирован, а GitHub Pages отдаёт
// его с cache-control на 10 минут. Поэтому после выкладки браузер может сколько угодно
// показывать СТАРУЮ страницу со ссылками на старые скрипты — обычное обновление не помогает,
// нужен Cmd+Shift+R. Понять это по экрану невозможно: правка просто «не применилась», и мы
// на этом потеряли время уже трижды (раздел 4 и 9 в CLAUDE.md).
//
// Поэтому CRM сама спрашивает сервер, не поменялись ли отпечатки файлов, и говорит об этом.
const APP_VER_CHECK_MS=10*60*1000;
let _appVerShown=false;
// отпечатки всех подключённых файлов в том виде, в каком их загрузил браузер
function versionMarks(html){
  if(html)return (html.match(/\?v=([^"'&\s]+)/g)||[]).map(x=>x.slice(3)).join(',');
  return [...document.querySelectorAll('script[src*="?v="],link[href*="?v="]')]
    .map(el=>{
      try{return new URL(el.src||el.href,location.href).searchParams.get('v')||'';}
      catch(e){return '';}
    }).filter(Boolean).join(',');
}
// Перезагрузка «начисто»: с другим адресом, иначе браузер снова возьмёт index.html из кеша.
// Адрес «/?r=…» у GitHub Pages попадает в тот же кеш, что и «/», поэтому идём именно на
// index.html. Остальные параметры адреса сохраняем: у кабинета партнёра там код «?p=…»,
// без него перезагрузка выбрасывала бы партнёра на вход для сотрудников.
function appReloadFresh(){
  const page=location.pathname.endsWith('index.html')?location.pathname:'index.html';
  const q=new URLSearchParams(location.search);
  q.set('r',String(Date.now()));
  location.replace(page+'?'+q.toString()+location.hash);
}
// Можно ли перезагрузить страницу, не спросив человека: ничего не открыто, он не печатает,
// звонок не идёт.
function appReloadSafe(){
  if(document.querySelector('.overlay'))return false;
  const el=document.activeElement;
  if(el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))return false;
  if(typeof sfCall!=='undefined'&&sfCall)return false;
  return true;
}
/* Кнопка «Обновить» в шапке — на телефоне и в приложении (01.12.2026).
   В браузере страницу обновляют, потянув её вниз; в приложении для iPhone такого жеста нет
   намеренно (случайное движение пальцем стоило бы несохранённой карточки), и курьеры не
   знали, как получить новую версию и свежие данные. Кнопка делает то же, что «Обновить» в
   полосе «Вышла новая версия»: перезагрузка начисто. Вход при этом сохраняется. */
function appRefreshAsk(){
  if(document.querySelector('.overlay')
     &&!confirm('Открыта карточка — несохранённые изменения пропадут. Обновить приложение?'))return;
  if(typeof sfCall!=='undefined'&&sfCall
     &&!confirm('Идёт звонок — он оборвётся. Обновить приложение?'))return;
  const b=$('topRefresh');if(b){b.classList.add('spin');b.disabled=true;}
  appReloadFresh();
}
function appRefreshBtn(){
  const bar=document.querySelector('.topbar-inner');
  if(!bar||$('topRefresh'))return;
  const btn=document.createElement('button');
  btn.id='topRefresh';btn.className='top-refresh';btn.type='button';
  btn.title='Обновить приложение';btn.setAttribute('aria-label','Обновить приложение');
  btn.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';
  // ставим ПЕРЕД местом колокольчика (его js/20 вставляет перед .user-box): порядок — обновить, колокольчик
  const pb=$('pushBtn'),ub=bar.querySelector('.user-box');
  if(pb)bar.insertBefore(btn,pb);else if(ub)bar.insertBefore(btn,ub);else bar.appendChild(btn);
  btn.onclick=appRefreshAsk;
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',appRefreshBtn);
else appRefreshBtn();

/* Курьеру новая версия ставится САМА, когда он возвращается в приложение (01.12.2026).
   Курьеры держат приложение открытым сутками и на полосу «Вышла новая версия» не смотрят.
   Условия: отсутствовал дольше APP_AUTO_AWAY_MS, ничего не открыто (appReloadSafe), и не
   чаще раза в APP_AUTO_GAP_MS — на случай, если после перезагрузки отпечатки снова не
   сойдутся. Сотрудникам по-прежнему показываем полосу: у них на экране фильтры и черновики. */
const APP_AUTO_AWAY_MS=5*60*1000;
const APP_AUTO_GAP_MS=10*60*1000;
let _appVerAt=0,_appHiddenAt=0;
function appAutoReloadOk(away){
  if(!(away>=APP_AUTO_AWAY_MS))return false;
  if(typeof isCourier!=='function'||!S.me||!isCourier())return false;
  if(!appReloadSafe())return false;
  try{
    const last=+(sessionStorage.getItem('appAutoReloadAt')||0);
    if(Date.now()-last<APP_AUTO_GAP_MS)return false;
    sessionStorage.setItem('appAutoReloadAt',String(Date.now()));
  }catch(e){return false;}
  return true;
}
async function checkAppVersion(away){
  if(_appVerShown)return;
  _appVerAt=Date.now();
  try{
    // no-store обязателен: иначе спросим у того же кеша, который и показывает старое
    const res=await fetch('index.html?ts='+Date.now(),{cache:'no-store'});
    if(!res.ok)return;
    const html=await res.text();
    const fresh=versionMarks(html);
    const mine=versionMarks();
    if(!fresh||!mine||fresh===mine)return;
    if(appAutoReloadOk(typeof away==='number'?away:0)){appReloadFresh();return;}
    _appVerShown=true;
    showAppUpdateBar();
  }catch(e){/* нет сети — не беда, просто промолчим */}
}
function showAppUpdateBar(){
  if($('appUpdateBar'))return;
  const bar=document.createElement('div');
  bar.id='appUpdateBar';bar.className='app-update';
  bar.innerHTML='<span>Вышла новая версия CRM — страница у вас старая.</span>'
    +'<button type="button" class="btn sm" id="appUpdateBtn">Обновить</button>';
  document.body.appendChild(bar);
  const btn=$('appUpdateBtn');
  if(btn)btn.onclick=appReloadFresh;
}
setTimeout(()=>checkAppVersion(),8000);                 // первый раз — вскоре после входа
setInterval(()=>checkAppVersion(),APP_VER_CHECK_MS);    // дальше раз в десять минут
// Вернулись в приложение — проверяем сразу: в фоне таймеры стоят, и без этого телефон,
// пролежавший ночь, узнавал о новой версии только через десять минут работы.
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){_appHiddenAt=Date.now();return;}
  const away=_appHiddenAt?Date.now()-_appHiddenAt:0;
  if(Date.now()-_appVerAt>60000)checkAppVersion(away);
});

/* Перенос (08.12.2026, db/157): робот переносит заказ «ПЕРЕНОС» на сегодня, а прежний день доставки
   кладёт в carry_days. Отбор по дате доставки берёт и эти дни — иначе в «доставке за вчера»
   перенесённые заказы пропадали и процент выкупа завышался. */
/* Прежний день считается только когда он УЖЕ ПРОШЁЛ (08.12.2026, жалоба владельца): заказ, который сегодня
   перенесли на завтра, из сегодняшнего списка «Доставка: сегодня» уходит сразу, а завтра виден во «Вчера»
   с подписью «перенос с …». Иначе админ переносит дату, а заказ остаётся в работе на сегодня. */
function carryToday(){return typeof localToday==='function'?localToday():new Date().toISOString().slice(0,10);}
function carryDayList(from,to){
  if(!from||!to||from>to)return [];
  const out=[];const d=new Date(from+'T00:00:00');const today=carryToday();
  for(let i=0;i<92;i++){const v=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
    if(v>to)break;if(v<today)out.push(v);d.setDate(d.getDate()+1);}
  return out;
}
function carryDayHit(o,from,to){
  const a=o&&o.carry_days;if(!a||!a.length||(!from&&!to))return false;
  const today=carryToday();
  return a.some(x=>{x=String(x).slice(0,10);return x<today&&(!from||x>=from)&&(!to||x<=to);});
}
function carryNoteHtml(o){
  const a=o&&o.carry_days;if(!a||!a.length)return '';
  return `<div class="gc-sub" style="font-size:11px;color:var(--muted)" title="Робот перенёс заказ со статусом «ПЕРЕНОС»">перенос с ${a.map(x=>esc(fmtDate(String(x).slice(0,10)).slice(0,5))).join(', ')}</div>`;
}
