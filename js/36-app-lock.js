/* PIN-КОД И FACE ID ПРИ ВХОДЕ В ПРИЛОЖЕНИЕ (01.12.2026, макет владельца).

   Работает только внутри приложения (класс app-ios на <html>, его ставит js/19-pwa.js);
   в браузере вход прежний.

   ЧТО ЭТО И ЧЕМ НЕ ЯВЛЯЕТСЯ. Это ЗАМОК ЭКРАНА поверх уже выполненного входа, как в
   банковских приложениях: сессия Supabase по-прежнему лежит в памяти телефона, PIN её не
   шифрует. Он защищает от человека, взявшего в руки чужой разблокированный телефон, а не
   от того, кто достал данные приложения из телефона.

   · PIN хранится на ЭТОМ телефоне и для ЭТОГО сотрудника: в localStorage лежит только
     соль и SHA-256 от «соль:PIN», сам PIN не хранится нигде и на сервер не уходит.
   · Замок показывается при запуске приложения и при возврате после APP_LOCK_AWAY_MS.
   · Пять неверных попыток — выход из аккаунта, дальше только номер и пароль.
   · «Войти по номеру и паролю» — путь для забывшего PIN: после входа паролем PIN задаётся
     заново.
   · Face ID спрашивает само приложение (LocalAuthentication), а не страница: команды
     bioStatus / bioAuth, ответ — window.jyNativeBio. В сборке без этих команд ответа нет,
     и кнопки Face ID просто не показываются.

   Точки подключения: appLockBoot — в bootApp (js/07) до загрузки данных, appLockAfterLogin —
   в doLogin (js/02) после удачного входа паролем. */

/* ЗАМОК ВЫКЛЮЧЕН 03.12.2026 (решение владельца: «в приложении убери PIN-код и Face ID, не надо —
   у кого-то сохраняет, у кого-то нет»). Вход в приложение — снова только номер и пароль, сессия
   живёт как в браузере. Код оставлен: вернуть замок — поставить true. При выключенном замке
   сохранённые на телефоне PIN-коды стираются (alInit), чтобы после возможного включения никого
   не встретил забытый старый PIN. */
const APP_LOCK_ON = false;
const APP_LOCK_AWAY_MS = 15 * 60 * 1000;   // сколько можно отсутствовать без повторного PIN
const APP_LOCK_TRIES = 5;                  // неверных попыток до выхода из аккаунта
const APP_PIN_LEN = 4;

function alInApp(){ return document.documentElement.classList.contains('app-ios'); }
function alCan(){ return APP_LOCK_ON && alInApp() && !!(window.crypto && crypto.subtle); }
function alGet(k){ try{ return localStorage.getItem(k) || ''; }catch(e){ return ''; } }
function alSet(k, v){ try{ if(v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); }catch(e){} }
function alSGet(k){ try{ return sessionStorage.getItem(k) || ''; }catch(e){ return ''; } }
function alSSet(k, v){ try{ if(v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); }catch(e){} }

function alPinRec(uid){ try{ return JSON.parse(alGet('appPin:' + uid) || 'null'); }catch(e){ return null; } }
async function alHash(salt, pin){
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
  return [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
}
async function alPinSave(uid, pin){
  const salt = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join('');
  alSet('appPin:' + uid, JSON.stringify({ s: salt, h: await alHash(salt, pin) }));
  alSet('appPinTries:' + uid, null);
}
async function alPinCheck(uid, pin){ const r = alPinRec(uid); return !!r && r.h === await alHash(r.s, pin); }
function alPinDrop(uid){ alSet('appPin:' + uid, null); alSet('appPinTries:' + uid, null); alSet('appBio:' + uid, null); }

/* Имя для «С возвращением, …». Профиль читается из сети уже ПОСЛЕ замка, поэтому имя
   запоминаем на телефоне при прошлом входе. В карточке сотрудника пишут и «Имя Фамилия»,
   и «Фамилия Имя» — если первое слово похоже на фамилию, берём второе. */
function alWhoFrom(fullName){
  const words = String(fullName || '').split(/\s+/).filter(w => /^[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі-]{2,}$/.test(w));
  if(!words.length) return { n: '', i: '' };
  const surname = /(ов|ев|ёв|ова|ева|ёва|ин|ина|ын|ына|ский|ская|цкий|цкая|ұлы|улы|қызы|кызы|ко|ян|дзе|швили)$/i;
  const name = (words.length > 1 && surname.test(words[0]) && !surname.test(words[1])) ? words[1] : words[0];
  const ini = name.slice(0, 2).toUpperCase();      // как в макете: «АС» у Асана
  return { n: name, i: ini };
}
function appLockRemember(){
  try{
    if(!alCan() || !S.me || !S.me.id) return;
    alSet('appLockWho:' + S.me.id, JSON.stringify(alWhoFrom(S.me.full_name || '')));
  }catch(e){}
}
function alWho(uid){ try{ return JSON.parse(alGet('appLockWho:' + uid) || 'null') || { n: '', i: '' }; }catch(e){ return { n: '', i: '' }; } }

/* ── Face ID: мост с приложением ───────────────────────────────────────── */
let alBio = { available: false, type: 'face' };
let alBioWait = null;
function alNative(cmd, extra){
  try{ window.webkit.messageHandlers.jyldam.postMessage(Object.assign({ cmd }, extra || {})); return true; }
  catch(e){ return false; }
}
window.jyNativeBio = function(m){
  if(!m) return;
  if('available' in m){
    alBio.available = !!m.available; alBio.type = m.type === 'touch' ? 'touch' : 'face';
    alBioPaint();
  }
  if(m.result && alBioWait){ const f = alBioWait; alBioWait = null; f(m.result === 'ok'); }
};
function alBioName(){ return alBio.type === 'touch' ? 'Touch ID' : 'Face ID'; }
function alBioOn(uid){ return alBio.available && !!uid && alGet('appBio:' + uid) === '1'; }
function alBioAsk(){
  return new Promise(res => {
    if(!alBio.available){ res(false); return; }
    if(alBioWait) alBioWait(false);
    alBioWait = res;
    if(!alNative('bioAuth', { reason: 'Вход в приложение Jyldam' })){ alBioWait = null; res(false); }
  });
}
const AL_ICO_FACE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8V6.5A2.5 2.5 0 0 1 6.5 4H8M16 4h1.5A2.5 2.5 0 0 1 20 6.5V8M20 16v1.5a2.5 2.5 0 0 1-2.5 2.5H16M8 20H6.5A2.5 2.5 0 0 1 4 17.5V16"/><path d="M9 9.3v1.2M15 9.3v1.2M12 9.3v3.2h-.9M9.2 15.2c.8.7 1.7 1 2.8 1s2-.3 2.8-1"/></svg>';
const AL_ICO_TOUCH = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 8.5A6.5 6.5 0 0 1 12 5.5c3.6 0 6.5 2.9 6.5 6.5v1.5M5.5 12v2.5M9 19c-.7-1.5-1-3.200-1-5v-2a4 4 0 0 1 8 0v2.500c0 1.700.3 3.300 1 4.500M12 11.500v2.500c0 2 .4 4 1.200 5.500"/></svg>';
const AL_ICO_BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5.5h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9L3 12z"/><path d="M12 9.500l5 5M17 9.500l-5 5"/></svg>';
function alBioIcon(){ return alBio.type === 'touch' ? AL_ICO_TOUCH : AL_ICO_FACE; }

/* ── Экран с клавиатурой: и замок, и задание PIN ───────────────────────── */
let alPad = null;          // открытый сейчас экран: {el, opts, pin}
let alBootUid = '';        // чья сессия ждёт за замком при запуске
let alBootResolve = null;  // продолжение bootApp после разблокировки
let alAutoBioDone = false; // Face ID сам предлагается один раз за показ экрана

function alLogoSrc(){ const i = document.querySelector('.login-logo-img'); return i ? i.src : ''; }
function alPadClose(){ if(alPad && alPad.el && alPad.el.parentNode) alPad.el.remove(); alPad = null; }
function alPadDots(){
  if(!alPad) return;
  [...alPad.el.querySelectorAll('.al-dots i')].forEach((d, i) => d.classList.toggle('on', i < alPad.pin.length));
}
function alPadErr(text){
  if(!alPad) return;
  const e = alPad.el.querySelector('.al-err'); if(e) e.textContent = text || '';
  if(text){
    const d = alPad.el.querySelector('.al-dots');
    if(d){ d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
  }
}
function alPadOpen(opts){
  alPadClose();
  const el = document.createElement('div');
  el.className = 'al-lock'; el.id = 'alLock';
  const logo = alLogoSrc();
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" class="al-key" data-k="${n}">${n}</button>`).join('');
  el.innerHTML =
    (logo ? `<img class="al-lock-logo" src="${logo}" alt="Jyldam Logistics">` : '') +
    `<div class="al-ava">${esc(opts.ava || '')}</div>` +
    `<h2 class="al-title">${esc(opts.title)}</h2>` +
    `<p class="al-sub">${esc(opts.sub || '')}</p>` +
    `<div class="al-dots">${'<i></i>'.repeat(APP_PIN_LEN)}</div>` +
    `<div class="al-err" role="alert"></div>` +
    `<div class="al-pad">${keys}` +
      `<button type="button" class="al-key al-key-ico" data-k="bio" aria-label="Войти по Face ID" style="visibility:hidden"></button>` +
      `<button type="button" class="al-key" data-k="0">0</button>` +
      `<button type="button" class="al-key al-key-ico" data-k="back" aria-label="Стереть">${AL_ICO_BACK}</button>` +
    `</div>` +
    (opts.link ? `<button type="button" class="al-link">${esc(opts.link)}</button>` : '');
  document.body.appendChild(el);
  alPad = { el, opts, pin: '', busy: false };
  alAutoBioDone = false;
  el.addEventListener('click', e => {
    const k = e.target.closest && e.target.closest('[data-k]');
    if(k){ alPadKey(k.dataset.k); return; }
    if(e.target.closest && e.target.closest('.al-link') && opts.onLink) opts.onLink();
  });
  alBioPaint();
  if(typeof hideSplash === 'function') hideSplash();
}
async function alPadKey(k){
  if(!alPad || alPad.busy) return;
  if(k === 'bio'){ alPadBio(); return; }
  if(k === 'back'){ alPad.pin = alPad.pin.slice(0, -1); alPadDots(); return; }
  if(!/^\d$/.test(k) || alPad.pin.length >= APP_PIN_LEN) return;
  if(alPad.pin.length === 0) alPadErr('');
  alPad.pin += k; alPadDots();
  if(alPad.pin.length < APP_PIN_LEN) return;
  const pad = alPad, pin = pad.pin;
  pad.busy = true;
  await new Promise(r => setTimeout(r, 140));      // последняя точка должна успеть закраситься
  try{ await pad.opts.onDone(pin); }catch(e){ console.warn('pin', e); }
  if(alPad === pad){ pad.pin = ''; pad.busy = false; alPadDots(); }
}
async function alPadBio(){
  if(!alPad || !alPad.opts.onBio || !alBioOn(alPad.opts.uid)) return;
  const pad = alPad;
  const ok = await alBioAsk();
  if(ok && alPad === pad) pad.opts.onBio();
}
// Цифры с обычной клавиатуры — для проверки на компьютере (?app=ios).
document.addEventListener('keydown', e => {
  if(!alPad) return;
  if(/^\d$/.test(e.key)) alPadKey(e.key);
  else if(e.key === 'Backspace') alPadKey('back');
});

/* Показать или спрятать всё, что относится к Face ID: значок на клавиатуре и кнопку на
   экране входа. Зовётся и при открытии экрана, и когда приложение ответило, что Face ID есть. */
function alBioPaint(){
  if(alPad){
    const b = alPad.el.querySelector('[data-k="bio"]');
    const on = !!alPad.opts.onBio && alBioOn(alPad.opts.uid);
    if(b){
      b.style.visibility = on ? '' : 'hidden';
      b.innerHTML = alBioIcon(); b.setAttribute('aria-label', 'Войти по ' + alBioName());
    }
    if(on && !alAutoBioDone){ alAutoBioDone = true; setTimeout(alPadBio, 350); }
  }
  const fb = document.getElementById('alFaceBtn');
  if(fb){
    const on = !!alBootUid && !!alBootResolve && alBioOn(alBootUid);
    fb.hidden = !on;
    fb.innerHTML = alBioIcon() + '<span>Войти по ' + alBioName() + '</span>';
  }
}

/* ── Замок ─────────────────────────────────────────────────────────────── */
function alLockOpen(uid, mode){
  const who = alWho(uid);
  alPadOpen({
    uid, ava: who.i || '🔒',
    title: who.n ? 'С возвращением, ' + who.n : 'С возвращением',
    sub: 'Введите PIN-код, чтобы продолжить',
    link: 'Войти по номеру и паролю',
    onDone: async pin => {
      if(await alPinCheck(uid, pin)){ alSet('appPinTries:' + uid, null); alUnlocked(mode); return; }
      const tries = (+alGet('appPinTries:' + uid) || 0) + 1;
      alSet('appPinTries:' + uid, String(tries));
      if(tries >= APP_LOCK_TRIES){ await alLockOut(uid); return; }
      const left = APP_LOCK_TRIES - tries;
      alPadErr('Неверный PIN-код. Осталось попыток: ' + left);
    },
    onBio: () => alUnlocked(mode),
    onLink: () => alToPassword(uid, mode),
  });
}
function alUnlocked(mode){
  if(mode !== 'boot'){ alPadClose(); return; }
  // При запуске за замком ещё ничего не загружено: держим экран с «Входим…», пока не
  // появится само приложение, иначе между ними мелькает пустая страница.
  const pad = alPad;
  if(pad){
    pad.busy = true; pad.el.classList.add('al-wait');
    const sub = pad.el.querySelector('.al-sub'); if(sub) sub.textContent = 'Входим…';
    const t0 = Date.now();
    const tick = setInterval(() => {
      const shell = document.getElementById('appShell'), login = document.getElementById('loginScreen');
      const shown = (shell && shell.style.display && shell.style.display !== 'none')
        || (login && login.style.display && login.style.display !== 'none');
      if(shown || Date.now() - t0 > 20000){ clearInterval(tick); if(alPad === pad) alPadClose(); else if(pad.el.parentNode) pad.el.remove(); }
    }, 120);
  }
  const r = alBootResolve; alBootResolve = null; alBootUid = ''; if(r) r();
}
// Пять неверных PIN: выходим из аккаунта, PIN стираем — дальше только номер и пароль.
async function alLockOut(uid){
  alPinDrop(uid);
  try{ await sb.auth.signOut({scope:'local'}); }catch(e){}
  alSSet('alMsg', 'PIN-код введён неверно ' + APP_LOCK_TRIES + ' раз. Войдите по номеру и паролю.');
  location.reload();
}
// «Войти по номеру и паролю». Сессию НЕ закрываем: с экрана входа можно вернуться по Face ID.
function alToPassword(uid, mode){
  alSSet('alForgot', uid);
  if(mode !== 'boot'){ alSSet('alToLogin', '1'); location.reload(); return; }
  alPadClose();
  if(typeof showLogin === 'function') showLogin();
  alBioPaint();
}

/* При запуске: держит bootApp, пока замок не снят. Без PIN возвращается сразу. */
function appLockBoot(session){
  const uid = session && session.user && session.user.id;
  if(!alCan() || !uid) return Promise.resolve();
  const toLogin = alSGet('alToLogin') === '1';
  alSSet('alToLogin', null);
  if(!alPinRec(uid)) return Promise.resolve();
  return new Promise(res => {
    alBootUid = uid; alBootResolve = res;
    if(toLogin){ if(typeof showLogin === 'function') showLogin(); alBioPaint(); }
    else alLockOpen(uid, 'boot');
  });
}
// Кнопка «Войти по Face ID» на экране входа: за ним ждёт сессия, закрытая замком.
async function appLockFaceLogin(){
  if(!alBootUid || !alBootResolve || !alBioOn(alBootUid)) return;
  if(!(await alBioAsk())) return;
  alSSet('alForgot', null);
  alUnlocked('boot');
}

/* После входа по паролю: если PIN на этом телефоне не задан (или его забыли) — задаём. */
function appLockAfterLogin(){
  if(!alCan() || !S.me || !S.me.id) return Promise.resolve();
  const uid = S.me.id;
  alBootResolve = null; alBootUid = '';          // вход паролем отменяет ожидание за замком
  appLockRemember();
  const forgot = alSGet('alForgot') === uid;
  alSSet('alForgot', null);
  if(forgot) alPinDrop(uid);
  if(alPinRec(uid)) return Promise.resolve();
  return alPinSetup(uid);
}
/* Тем, кто уже вошёл раньше (сессия живёт неделями, пароль они не вводят): один раз на
   телефоне предложить задать PIN. Отказ запоминается — второй раз не спрашиваем. */
function appLockOffer(){
  try{
    if(!alCan() || !S.me || !S.me.id || alPad) return;
    const uid = S.me.id;
    if(alPinRec(uid) || alGet('appPinAsked:' + uid)) return;
    alSet('appPinAsked:' + uid, '1');
    alPinSetup(uid);
  }catch(e){}
}
function alPinSetup(uid){
  return new Promise(res => {
    const who = alWho(uid);
    let first = '';
    const finish = () => { alPadClose(); res(); };
    const step1 = err => {
      first = '';
      alPadOpen({ uid, ava: who.i || '🔒', title: 'Придумайте PIN-код',
        sub: 'Четыре цифры для быстрого входа в приложение', link: 'Не сейчас',
        onDone: async pin => { first = pin; step2(); }, onLink: finish });
      if(err) alPadErr(err);
    };
    const step2 = () => {
      alPadOpen({ uid, ava: who.i || '🔒', title: 'Повторите PIN-код',
        sub: 'Введите те же четыре цифры ещё раз', link: 'Не сейчас',
        onDone: async pin => {
          if(pin !== first){ step1('PIN-коды не совпали — попробуйте ещё раз'); return; }
          await alPinSave(uid, pin);
          if(alBio.available && confirm('Включить вход по ' + alBioName() + '?')) alSet('appBio:' + uid, '1');
          else alSet('appBio:' + uid, null);
          finish();
        }, onLink: finish });
    };
    step1('');
  });
}

/* Возврат в приложение после долгого отсутствия — замок поверх открытого экрана. */
let alHiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if(document.hidden){ alHiddenAt = Date.now(); appLockRemember(); return; }
  const away = alHiddenAt ? Date.now() - alHiddenAt : 0;
  if(away < APP_LOCK_AWAY_MS || !alCan() || alPad) return;
  let uid = ''; try{ uid = (S.me && S.me.id) || ''; }catch(e){}
  const shell = document.getElementById('appShell');
  if(!uid || !alPinRec(uid) || !shell || shell.style.display === 'none') return;
  if(typeof sfCall !== 'undefined' && sfCall) return;      // идёт звонок — трубку не закрываем
  alLockOpen(uid, 'resume');
});

/* Запуск: спросить у приложения, есть ли Face ID; показать сообщение после выхода по PIN. */
(function alInit(){
  const run = () => {
    if(!APP_LOCK_ON){
      // замок выключен: убираем с телефона всё, что он хранил
      try{
        const drop = [];
        for(let i = 0; i < localStorage.length; i++){
          const k = localStorage.key(i) || '';
          if(/^(appPin|appPinTries|appBio|appPinAsked):/.test(k)) drop.push(k);
        }
        drop.forEach(k => localStorage.removeItem(k));
        sessionStorage.removeItem('alToLogin'); sessionStorage.removeItem('alForgot');
      }catch(e){}
      return;
    }
    if(!alInApp()) return;
    alNative('bioStatus');
    const msg = alSGet('alMsg');
    if(msg){ alSSet('alMsg', null); const e = document.getElementById('loginErr'); if(e) e.textContent = msg; }
  };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})();
