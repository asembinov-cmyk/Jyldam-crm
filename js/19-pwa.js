/* ============================================================
   УСТАНОВКА НА ТЕЛЕФОН (PWA) — 12.10.2026

   Тот же сайт, но с иконкой на экране: без адресной строки, вход не слетает,
   камера и фото работают как раньше. Отдельного приложения не появляется —
   код один, и расходиться ему не с чем.

   Здесь три вещи:
     1. регистрация service worker (сам файл — sw.js в корне);
     2. свой манифест для КАБИНЕТА ПАРТНЁРА — иначе иконка партнёра открывала бы
        вход для сотрудников;
     3. полоса «Установить приложение»: на Android по системному запросу,
        на iPhone — подсказкой, там кнопки установки у браузера нет.
   ============================================================ */
(function(){
  const inApp = () => {
    try{ return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
    catch(e){ return false; }
  };
  const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent||'');
  // Safari на iPhone — единственный браузер, из которого там можно поставить на «Домой».
  const isIOSSafari = () => isIOS() && !/crios|fxios|edgios|opios|yabrowser/i.test(navigator.userAgent||'');
  const partnerCode = () => { try{ return new URLSearchParams(location.search).get('p')||''; }catch(e){ return ''; } };

  /* 1. SERVICE WORKER. Регистрируем ПОСЛЕ загрузки страницы: иначе он конкурирует за
     сеть с первыми запросами к Supabase, а выигрыш в полсекунды тут никому не нужен. */
  function registerSW(){
    if(!('serviceWorker' in navigator)) return;
    if(location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
    // updateViaCache:'none' — сам sw.js всегда проверяется у сервера. Без этого новая
    // версия воркера могла бы не приехать сутками, и вместе с ней застряли бы правила кеша.
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
      .catch(err => console.warn('service worker не зарегистрировался', err));
  }

  /* 2. МАНИФЕСТ ДЛЯ КАБИНЕТА ПАРТНЁРА. Партнёр заходит по ссылке с QR (?p=КОД), и если
     оставить общий манифест, его иконка вела бы на «/» — то есть на вход для сотрудников,
     куда ему нечего вводить. Поэтому на таких страницах подменяем манифест на лету:
     start_url — ровно этот адрес с кодом. Файлом это не сделать: кодов столько же,
     сколько партнёров. */
  function partnerManifest(){
    const code = partnerCode();
    if(!code) return;
    try{
      const m = {
        name: 'Jyldam · Кабинет партнёра',
        short_name: 'Jyldam партнёр',
        lang: 'ru',
        start_url: location.pathname + location.search,
        scope: './',
        display: 'standalone',
        background_color: '#eef2f9',
        theme_color: '#eef2f9',
        icons: [
          { src: 'assets/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'assets/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      };
      const url = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/manifest+json' }));
      let link = document.querySelector('link[rel="manifest"]');
      if(!link){ link = document.createElement('link'); link.rel = 'manifest'; document.head.appendChild(link); }
      link.href = url;
    }catch(e){ console.warn('манифест партнёра', e); }
  }

  /* 3. ПОЛОСА УСТАНОВКИ — САМА НЕ ПОКАЗЫВАЕТСЯ (с 19.10.2026).
     Просьба владельца: «когда заходишь на сайт, выходит уведомление с кнопкой „Позже" —
     убери это вообще, чтобы не выходило ничего». Полоса предлагала поставить CRM на
     телефон; показывалась после входа и не чаще раза в две недели, но и этого оказалось
     много: люди заходят в CRM работать, а не устанавливать её.

     САМ КОД ОСТАВЛЕН, вызывается только руками — `showInstallBar()` в консоли. Удалять
     его незачем: установка на «Домой» никуда не делась (раздел 11), просто теперь никто
     её не предлагает. Вернуть автоматический показ — это одна строка в конце файла. */
  const HIDE_KEY = 'pwaInstallHidden';
  const HIDE_DAYS = 14;
  let deferred = null;

  const hiddenRecently = () => {
    try{
      const t = +localStorage.getItem(HIDE_KEY) || 0;
      return t && (Date.now() - t) < HIDE_DAYS * 86400000;
    }catch(e){ return false; }
  };
  const remember = () => { try{ localStorage.setItem(HIDE_KEY, String(Date.now())); }catch(e){} };

  function bar(html, onInstall){
    if(document.getElementById('pwaBar')) return;
    const el = document.createElement('div');
    el.id = 'pwaBar'; el.className = 'app-install';
    el.innerHTML = html + '<button type="button" class="btn sm" id="pwaNo">Позже</button>';
    document.body.appendChild(el);
    const no = document.getElementById('pwaNo');
    if(no) no.onclick = () => { remember(); el.remove(); };
    const yes = document.getElementById('pwaYes');
    if(yes && onInstall) yes.onclick = () => onInstall(el);
  }

  // force=true — показать полосу принудительно, чтобы посмотреть, как она выглядит,
  // не дожидаясь системного запроса: `showInstallBar()` в консоли браузера. На Android
  // системный запрос приходит сам, на iPhone его не бывает вовсе, и иначе вид полосы
  // можно проверить только на живом телефоне.
  function showInstall(force){
    if(!force && (inApp() || hiddenRecently())) return;
    if(document.getElementById('pwaBar')) return;
    if(deferred){
      bar('<span>Поставьте CRM на телефон — откроется как приложение, без адресной строки.</span>'
        + '<button type="button" class="btn sm primary" id="pwaYes">Установить</button>',
        async el => {
          el.remove();
          try{ deferred.prompt(); await deferred.userChoice; }catch(e){}
          deferred = null;
        });
      return;
    }
    // iPhone: системного запроса нет вовсе, есть только ручной путь через «Поделиться».
    if(isIOSSafari() || force){
      bar('<span>Добавьте CRM на экран «Домой»: кнопка <b>Поделиться</b> внизу → <b>На экран «Домой»</b>.</span>');
    }
  }
  window.showInstallBar = () => showInstall(true);

  // Системное окно Chrome перехватываем и НЕ показываем: владелец просил, чтобы при
  // заходе не выходило ничего, а это окно рисует уже браузер, не мы. Событие всё равно
  // запоминаем — по нему работает ручной вызов `showInstallBar()`. Установка остаётся
  // доступной обычным путём: меню браузера → «Установить приложение».
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferred = e;
  });
  window.addEventListener('appinstalled', () => {
    remember();
    const el = document.getElementById('pwaBar');
    if(el) el.remove();
  });

  partnerManifest();
  if(document.readyState === 'complete') registerSW();
  else window.addEventListener('load', registerSW);
  // Автоматического показа полосы НЕТ — см. пункт 3. Чтобы вернуть: whenReady(showInstall).
})();

/* ЭКРАН ВХОДА В ПРИЛОЖЕНИИ ДЛЯ iPhone — по векторному макету владельца от 12.12.2026
   (jyldam_start_G2_vector.pdf; прежние — 11.12, 01.12 и 25.11.2026). Два шага:
   1) стартовый экран (.al-start): «Жду посылку» → track.html, «Хочу отправить» → track.html#courier,
      «Сотрудник или партнёр» → шаг 2; внизу «Есть вопрос? Напишите нам» (WhatsApp приёма заявок);
   2) вход (.login-card): «‹ Назад», логотип, «Вход в кабинет», телефон и пароль, «Войти»,
      «Нет доступа? Написать менеджеру».
   Шаг — класс на #loginScreen: al-s1 / al-s2. Разметка входа одна на браузер и приложение,
   здесь добавляется то, чего в ней нет. Вид — правила .app-ios в CSS, PIN-код и Face ID — js/36. */
(function appLogin(){
  const inApp = /JyldamApp/i.test(navigator.userAgent || '') || /[?&]app=ios/.test(location.search);
  if(!inApp) return;
  document.documentElement.classList.add('app-ios');
  const WA_CLIENT = '77072109898';   // «Напишите нам» — номер приёма заявок, как в track.html
  const WA_STAFF = '77475785855';    // «Написать менеджеру» — как во входе partner.html и dds.html
  const chev = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 6l6 6-6 6"/></svg>';
  const waIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4.2 19.8l1.1-4A8.3 8.3 0 1 1 8.4 18.9z"/><path d="M9.2 8.6c.2-.4.5-.5.8-.5h.5c.2 0 .4.1.5.4l.7 1.6c.1.2 0 .5-.1.7l-.5.6c.6 1.2 1.6 2.1 2.8 2.7l.6-.6c.2-.2.4-.2.7-.1l1.6.7c.3.1.4.3.4.5v.5c0 .3-.2.6-.5.8-.6.4-1.4.5-2.2.2a8.6 8.6 0 0 1-4.9-4.9c-.3-.8-.2-1.6.2-2.2z" fill="currentColor" stroke="none"/></svg>';
  const setup = () => {
    const card = document.querySelector('.login-card');
    if(!card || card.dataset.app) return;
    card.dataset.app = '1';
    const wrap = card.parentNode;
    const setStep = n => { wrap.classList.toggle('al-s1', n === 1); wrap.classList.toggle('al-s2', n === 2); };

    /* ---- шаг 1: стартовый экран ---- */
    const start = document.createElement('div');
    start.className = 'al-start';
    start.innerHTML = '<div class="al-top">'
      + '<img class="al-logo" src="assets/logo-white.svg" alt="Jyldam Logistics">'
      + '<div class="al-stitle">Доставка по всему Казахстану</div></div>'
      + '<div class="al-sheet">'
      + '<a class="al-card al-c1" href="track.html"><span class="al-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8 20 7v10l-8 4.2L4 17V7z"/><path d="M4 7l8 4.2L20 7M12 11.2v10"/></svg></span>'
      + '<span class="al-ct"><b>Жду посылку</b><small>Узнать, где мой заказ</small></span><span class="al-go">' + chev + '</span></a>'
      + '<a class="al-card al-c2" href="track.html#courier"><span class="al-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.2v2.8h-7z"/><circle cx="6.5" cy="17.2" r="1.8"/><circle cx="17" cy="17.2" r="1.8"/></svg></span>'
      + '<span class="al-ct"><b>Хочу отправить</b><small>Вызвать курьера к себе</small></span><span class="al-go">' + chev + '</span></a>'
      + '<button type="button" class="al-card al-c3" id="alToLogin"><span class="al-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15.5" r="3.6"/><path d="M10.6 12.9 19 4.5M16.4 7.1l2.2 2.2M14.3 9.2l1.6 1.6"/></svg></span>'
      + '<span class="al-ct"><b>Сотрудник или партнёр</b><small>Войти в кабинет</small></span><span class="al-go">' + chev + '</span></button>'
      + '<div class="al-help">Есть вопрос? <a href="https://wa.me/' + WA_CLIENT + '" target="_blank" rel="noopener">' + waIcon + 'Напишите нам</a></div>'
      + '</div>';
    wrap.insertBefore(start, card);

    /* ---- шаг 2: вход ---- */
    const hero = document.createElement('div');
    hero.className = 'al-hero';
    hero.innerHTML = '<button type="button" class="al-back" id="alBack"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 6l-6 6 6 6"/></svg>Назад</button>'
      + '<img class="al-hero-logo" src="assets/logo-white.svg" alt="Jyldam Logistics">';
    wrap.insertBefore(hero, card);
    const h = card.querySelector('h1'); if(h) h.textContent = 'Вход в кабинет';
    const sub = document.createElement('div'); sub.className = 'al-lsub';
    sub.textContent = 'Для сотрудников, курьеров и партнёров Jyldam.';
    if(h) h.parentNode.insertBefore(sub, h.nextSibling);
    const login = document.getElementById('email'), pass = document.getElementById('password');
    if(login){ login.placeholder = '+7 (___) ___-__-__'; login.setAttribute('inputmode', 'tel'); }
    if(pass){
      pass.placeholder = 'Пароль';
      const eye = document.createElement('button');
      eye.type = 'button'; eye.className = 'login-eye'; eye.setAttribute('aria-label', 'Показать пароль');
      const icon = open => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>' + (open ? '' : '<path d="M4 4l16 16"/>') + '</svg>';
      eye.innerHTML = icon(false);
      eye.onclick = () => { const show = pass.type === 'password'; pass.type = show ? 'text' : 'password'; eye.innerHTML = icon(show); };
      pass.parentNode.appendChild(eye);
    }
    const btn = document.getElementById('loginBtn');
    const err = document.getElementById('loginErr');
    if(btn){
      // Кнопка Face ID видна, только когда за экраном входа ждёт сессия под замком и
      // Face ID включён — этим управляет alBioPaint в js/36.
      const face = document.createElement('button');
      face.type = 'button'; face.className = 'al-face'; face.id = 'alFaceBtn'; face.hidden = true;
      face.onclick = () => { if(typeof appLockFaceLogin === 'function') appLockFaceLogin(); };
      btn.parentNode.insertBefore(face, btn.nextSibling);
      // сообщение об ошибке — сразу под «Войти»
      if(err) btn.parentNode.insertBefore(err, face);
      const help = document.createElement('div'); help.className = 'al-help al-help2';
      help.innerHTML = 'Нет доступа? <a href="https://wa.me/' + WA_STAFF + '" target="_blank" rel="noopener">Написать менеджеру</a>';
      btn.parentNode.insertBefore(help, face.nextSibling);
      // (23.12.2026, просьба владельца) регистрация магазина-партнёра прямо с экрана входа приложения
      const reg = document.createElement('a');
      reg.className = 'al-reg'; reg.href = 'track.html#shopreg';
      reg.innerHTML = '<span class="al-reg-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5h16v2a3 3 0 0 1-5.3 1.9 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11.5z"/><path d="M5.5 13.5V20h13v-6.5"/></svg></span>'
        + '<span class="al-reg-t"><b>Регистрация магазина</b><small>Нет кабинета? Подключите магазин за минуту</small></span>' + chev;
      btn.parentNode.insertBefore(reg, help);
    }
    // ссылки «Где моя посылка» и «Вызвать курьера» из общей разметки — на стартовом экране
    card.querySelectorAll('a[href^="track.html"]:not(.al-reg)').forEach(a => { a.hidden = true; a.style.display = 'none'; });
    // дуга тёмного круга шире экрана: без этого фокус в поле прокручивал закреплённый экран вбок и вверх
    wrap.addEventListener('scroll', () => { if(wrap.scrollTop || wrap.scrollLeft){ wrap.scrollTop = 0; wrap.scrollLeft = 0; } });
    document.getElementById('alToLogin').onclick = () => {
      setStep(2);
      setTimeout(() => { try{ if(login && (!login.value || /^\+7\s*$/.test(login.value))) login.focus(); }catch(e){} }, 60);
    };
    document.getElementById('alBack').onclick = () => { try{ document.activeElement && document.activeElement.blur(); }catch(e){} setStep(1); };
    setStep(1);
    // появилось сообщение (неверный пароль, нет связи, сохранённый вход не ответил) — его видно только на шаге 2
    if(err) new MutationObserver(() => { if((err.textContent || '').trim()) setStep(2); })
      .observe(err, {childList:true, characterData:true, subtree:true});
    /* Клавиатура. Карточка прижата к низу экрана, и клавиатура закрывала бы поля. Экран
       входа закреплён (position:fixed), поэтому подгоняем его под видимую часть окна сами:
       высота = то, что осталось над клавиатурой. Карточка встаёт вплотную над ней. */
    const vv = window.visualViewport;
    if(vv){
      const fit = () => {
        const kb = Math.max(0, window.innerHeight - vv.height);
        wrap.style.setProperty('--al-h', vv.height + 'px');
        wrap.style.setProperty('--al-top', vv.offsetTop + 'px');
        wrap.classList.toggle('al-kb', kb > 120);
      };
      vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
    }
    /* Масштаб на экране входа закреплён (жалоба владельца 11.12.2026): в приложении страницу
       можно было сжать двумя пальцами, и экран входа съёживался в левый угол, а справа и снизу
       оставалась пустая полоса. Пока экран входа виден, viewport запрещает масштаб (WKWebView
       это соблюдает) и жесты щипка гасятся; в самой CRM масштаб прежний. */
    const vm = document.querySelector('meta[name=viewport]');
    const vmBase = vm ? vm.getAttribute('content') : '';
    const lockOn = () => wrap.style.display !== 'none' && getComputedStyle(wrap).display !== 'none';
    const lockApply = () => {
      if(!vm) return;
      const want = lockOn() ? 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover' : vmBase;
      if(vm.getAttribute('content') !== want) vm.setAttribute('content', want);
    };
    lockApply();
    new MutationObserver(lockApply).observe(wrap, {attributes:true, attributeFilter:['style','class']});
    ['gesturestart','gesturechange'].forEach(ev => document.addEventListener(ev, e => { if(lockOn()) e.preventDefault(); }, {passive:false}));
    document.addEventListener('touchmove', e => { if(lockOn() && e.touches && e.touches.length > 1) e.preventDefault(); }, {passive:false});
  };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();

/* ЭКРАН ВХОДА В БРАУЗЕРЕ — в стиле кабинета партнёра partner.html (просьба владельца 20.12.2026):
   слева синяя панель (на телефоне — синяя шапка), справа форма «телефон и пароль».
   Ссылок «Где моя посылка» и «Вызвать курьера» нет — это делает сайт; вместо них
   регистрация магазина (track.html#shopreg) и «Нет доступа? Написать менеджеру».
   Вид — правила html.web-login в CSS. В приложении (app-ios) не действует. */
(function webLogin(){
  const inApp = /JyldamApp/i.test(navigator.userAgent || '') || /[?&]app=ios/.test(location.search);
  if(inApp) return;
  document.documentElement.classList.add('web-login');
  const WA_STAFF = '77475785855';
  const ic = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  const setup = () => {
    const card = document.querySelector('.login-card');
    if(!card || card.dataset.web) return;
    card.dataset.web = '1';
    const wrap = card.parentNode;
    const side = document.createElement('aside');
    side.className = 'wl-l';
    side.innerHTML = '<svg class="wl-wm" viewBox="0 0 270 270" aria-hidden="true"><path fill-rule="evenodd" d="m 6,6 h 220.5 l 39,39 V 261 H 46.5 L 6,220.5 Z m 28.5,27 h 158.25 l 43.5,42.75 -156,156 L 36,187.5 130.5,93 h -96 z m 142.5,102 60,60 v 37.5 h -60 z"/></svg>'
      + '<img class="wl-logo" src="assets/logo-white.svg" alt="Jyldam Logistics">'
      + '<div class="wl-mid"><div class="wl-eye">Jyldam Logistics</div><h2>Кабинет<br>Jyldam</h2>'
      + '<ul class="wl-feats">'
      + '<li><span class="wl-ic">' + ic('<path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.2v2.8h-7z"/><circle cx="6.5" cy="17.2" r="1.8"/><circle cx="17" cy="17.2" r="1.8"/>') + '</span><div><b>Сотрудникам и курьерам</b><small>Заказы, сортировка, доставка и расчёты</small></div></li>'
      + '<li><span class="wl-ic">' + ic('<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5h16v2a3 3 0 0 1-5.3 1.9 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11.5z"/><path d="M5.5 13.5V20h13v-6.5"/>') + '</span><div><b>Магазинам-партнёрам</b><small>Вызов курьера, заказы и выплаты</small></div></li>'
      + '<li><span class="wl-ic">' + ic('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>') + '</span><div><b>Приложение для iPhone</b><small>Тот же кабинет — в App Store</small></div></li>'
      + '</ul></div><div class="wl-foot">Доставка по всему Казахстану</div>';
    wrap.insertBefore(side, card);
    const h = card.querySelector('h1'); if(h) h.textContent = 'Вход';
    const hint = card.querySelector('p.hint'); if(hint) hint.textContent = 'Введите номер телефона и пароль.';
    const login = document.getElementById('email'), pass = document.getElementById('password');
    if(login) login.placeholder = '+7 (___) ___-__-__';
    if(pass){
      pass.placeholder = 'Пароль';
      const eye = document.createElement('button');
      eye.type = 'button'; eye.className = 'wl-eye-btn'; eye.setAttribute('aria-label', 'Показать пароль');
      const icon = open => ic('<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>' + (open ? '' : '<path d="M4 4l16 16"/>'));
      eye.innerHTML = icon(false);
      eye.onclick = () => { const show = pass.type === 'password'; pass.type = show ? 'text' : 'password'; eye.innerHTML = icon(show); };
      pass.parentNode.classList.add('wl-pw');
      pass.parentNode.appendChild(eye);
    }
    card.querySelectorAll('a[href^="track.html"]').forEach(a => a.remove());
    const btn = document.getElementById('loginBtn');
    if(btn){ btn.textContent = 'Войти в кабинет'; btn.dataset.lbl = 'Войти в кабинет'; }
    const more = document.createElement('div');
    more.className = 'wl-more';
    more.innerHTML = '<div class="wl-sep"></div>'
      + '<a class="wl-reg" href="track.html#shopreg"><span class="wl-ic2">' + ic('<path d="M4 9.5 5.5 4h13L20 9.5"/><path d="M4 9.5h16v2a3 3 0 0 1-5.3 1.9 3 3 0 0 1-5.4 0A3 3 0 0 1 4 11.5z"/><path d="M5.5 13.5V20h13v-6.5"/>') + '</span>'
      + '<span><b>Регистрация магазина</b><small>Нет кабинета? Подключите магазин за минуту</small></span></a>'
      + '<div class="wl-wa">Нет доступа или забыли пароль? <a href="https://wa.me/' + WA_STAFF + '" target="_blank" rel="noopener">Написать менеджеру</a></div>';
    card.appendChild(more);
  };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
})();
