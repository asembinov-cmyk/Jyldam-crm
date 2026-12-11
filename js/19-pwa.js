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

/* ЭКРАН ВХОДА В ПРИЛОЖЕНИИ ДЛЯ iPhone (макет владельца от 11.12.2026; прежние — 01.12 и 25.11.2026).
   Разметка входа одна на браузер и приложение. Здесь добавляется то, чего в ней нет:
   синяя «шапка» с логотипом и подписью, «глаз» у пароля, кнопка Face ID и ссылка
   «Забыли пароль?». Вид — правила .app-ios в CSS, PIN-код и Face ID — js/36-app-lock.js. */
(function appLogin(){
  const inApp = /JyldamApp/i.test(navigator.userAgent || '') || /[?&]app=ios/.test(location.search);
  if(!inApp) return;
  document.documentElement.classList.add('app-ios');
  const setup = () => {
    const card = document.querySelector('.login-card');
    if(!card || card.dataset.app) return;
    card.dataset.app = '1';
    const wrap = card.parentNode;
    const logo = card.querySelector('.login-logo-img');
    const hero = document.createElement('div');
    hero.className = 'al-hero';
    // Белый логотип — вектор assets/logo-white.svg (контуры из логотипа сайта): чёткий на любом экране.
    hero.innerHTML = '<img class="al-hero-logo" src="assets/logo-white.svg" alt="Jyldam Logistics">'
      + '<div class="al-hero-tag">Доставка по всему Казахстану</div>';
    wrap.insertBefore(hero, card);
    const h = card.querySelector('h1'); if(h) h.textContent = 'Вход';
    const login = document.getElementById('email'), pass = document.getElementById('password');
    if(login){ login.placeholder = 'Номер телефона'; login.setAttribute('inputmode', 'tel'); }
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
    if(btn){
      // Кнопка Face ID видна, только когда за экраном входа ждёт сессия под замком и
      // Face ID включён — этим управляет alBioPaint в js/36.
      const face = document.createElement('button');
      face.type = 'button'; face.className = 'al-face'; face.id = 'alFaceBtn'; face.hidden = true;
      face.onclick = () => { if(typeof appLockFaceLogin === 'function') appLockFaceLogin(); };
      // «Забыли пароль?» убрана по макету 11.12.2026; вместо ссылки на отслеживание — кнопка.
      const err = document.getElementById('loginErr');
      btn.parentNode.insertBefore(face, btn.nextSibling);
      // По макету 11.12.2026 (вектор): внизу две кнопки — «Отследить посылку» и жёлтая «Вызвать курьера».
      const tr = card.querySelector('a[href="track.html"]'), cr = card.querySelector('a[href="track.html#courier"]');
      if(tr){
        const row = document.createElement('div'); row.className = 'al-row';
        tr.removeAttribute('style'); tr.className = 'al-track';
        tr.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2.8 20 7v10l-8 4.2L4 17V7z"/><path d="M4 7l8 4.2L20 7M12 11.2v10"/></svg><span>Отследить посылку</span>';
        row.appendChild(tr);
        if(cr){
          cr.removeAttribute('style'); cr.className = 'al-track al-courier';
          cr.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.2v2.8h-7z"/><circle cx="6.5" cy="17" r="1.8"/><circle cx="17" cy="17" r="1.8"/></svg><span>Вызвать курьера</span>';
          row.appendChild(cr);
        }
        btn.parentNode.insertBefore(row, face.nextSibling);
      }
      // сообщение об ошибке — сразу под «Войти», а не под ссылкой в самом низу
      if(err) btn.parentNode.insertBefore(err, face);
    }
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
