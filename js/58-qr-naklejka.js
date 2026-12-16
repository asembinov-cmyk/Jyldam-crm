/* НАКЛЕЙКА QR ПАРТНЁРА 100×150 мм (16.12.2026) — по макету владельца QR_Cozy_100x150_bw.pdf.
   Чёрно-белая: логотип, «Вызов курьера и создание заказов», QR в рамке со знаком Jyldam в центре,
   название магазина плашкой, три шага и «Заявки на сегодня — до 12:00».
   QR — векторный (уровень коррекции H: знак в центре закрывает часть модулей), шрифт Onest.
   Зовут: «🖨 Печать» у входа по QR (партнёр Jyldam, track.html?k=…) и у кабинета партнёра по коду (?p=…). */

const QRS_MARK='m 6,6 h 220.5 l 39,39 V 261 H 46.5 L 6,220.5 Z m 28.5,27 h 158.25 l 43.5,42.75 -156,156 L 36,187.5 130.5,93 h -96 z m 142.5,102 60,60 v 37.5 h -60 z';

// QR одним SVG: модули ряда сливаются в полосы (без швов при печати), три «глаза» скруглены, в центре — знак
function qrStickerSvg(text){
  const qr=window.qrcode(0,'H');qr.addData(String(text||''));qr.make();
  const n=qr.getModuleCount();
  let z=Math.round(n*0.19);if(z%2===0)z++;          // пустой квадрат под знак, нечётный — ровно по центру
  const z0=(n-z)/2,z1=z0+z;
  const inEye=(r,c)=>(r<7&&c<7)||(r<7&&c>=n-7)||(r>=n-7&&c<7);
  const inLogo=(r,c)=>r>=z0&&r<z1&&c>=z0&&c<z1;
  let d='';
  for(let r=0;r<n;r++){
    let c=0;
    while(c<n){
      if(qr.isDark(r,c)&&!inEye(r,c)&&!inLogo(r,c)){
        let e=c;while(e+1<n&&qr.isDark(r,e+1)&&!inEye(r,e+1)&&!inLogo(r,e+1))e++;
        d+='M'+c+' '+r+'h'+(e-c+1)+'v1h-'+(e-c+1)+'z';
        c=e+1;
      }else c++;
    }
  }
  const eye=(x,y)=>`<rect x="${x}" y="${y}" width="7" height="7" rx="2.1" fill="#000"/><rect x="${x+1}" y="${y+1}" width="5" height="5" rx="1.3" fill="#fff"/><rect x="${x+2}" y="${y+2}" width="3" height="3" rx=".9" fill="#000"/>`;
  const ls=z-1.4,lx=z0+0.7,k=ls/270;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="100%" height="100%" shape-rendering="geometricPrecision">`
    +`<path d="${d}" fill="#000"/>`+eye(0,0)+eye(n-7,0)+eye(0,n-7)
    +`<path transform="translate(${lx} ${lx}) scale(${k})" fill-rule="evenodd" fill="#000" d="${QRS_MARK}"/></svg>`;
}

async function qrStickerLogo(){
  try{const t=await (await fetch('assets/logo-white.svg',{cache:'force-cache'})).text();
    return t.replace(/fill="#fff(fff)?"/gi,'fill="#000"').replace(/fill="white"/gi,'fill="#000"');}
  catch(e){return '<div style="font:800 9mm Onest,sans-serif;letter-spacing:.5mm">JYLDAM</div>';}
}

async function qrStickerPrint(url,name){
  const w=window.open('','_blank');
  if(!w){toast('Браузер не дал открыть окно печати');return;}
  w.document.write('<!DOCTYPE html><title>Наклейка QR</title><p style="font:16px sans-serif;padding:20px">Готовим наклейку…</p>');
  try{await ensureQrLib();}catch(e){w.document.body.innerHTML='<p style="font:16px sans-serif;padding:20px">Не удалось загрузить библиотеку QR — проверьте интернет.</p>';return;}
  const qr=qrStickerSvg(url),logo=await qrStickerLogo();
  const ic={
    cam:'<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.4" stroke-linejoin="round"><path d="M3.5 8.5h3.2l1.8-2.5h7l1.8 2.5h3.2v11h-17z"/><circle cx="12" cy="13.6" r="3.4"/></svg>',
    scan:'<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.4" stroke-linecap="round"><path d="M4 8.5V5.5a1.5 1.5 0 0 1 1.5-1.5h3M15.5 4h3A1.5 1.5 0 0 1 20 5.5v3M20 15.5v3a1.5 1.5 0 0 1-1.5 1.5h-3M8.5 20h-3A1.5 1.5 0 0 1 4 18.5v-3M7 12h10"/></svg>',
    truck:'<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.2" stroke-linejoin="round"><path d="M2.5 6.5h11v9.5h-11zM13.5 10h4.2l3.3 3.4V16h-7.5z"/><circle cx="6.5" cy="17.4" r="1.9" fill="#fff"/><circle cx="17" cy="17.4" r="1.9" fill="#fff"/></svg>',
    clock:'<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2.5"/></svg>'
  };
  const step=(n,i,t)=>`<div class="st"><div class="ib">${i}<b>${n}</b></div><div class="lb">${t}</div></div>`;
  const nm=String(name||'').trim();
  w.document.open();
  w.document.write(`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>QR — ${esc(nm||'партнёр')}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Onest:wght@600;700;800&display=block" rel="stylesheet">
<style>
@page{size:100mm 150mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{background:#fff;color:#000;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font-family:Onest,'Helvetica Neue',Arial,sans-serif}
.pg{position:relative;width:100mm;height:150mm;overflow:hidden;margin:0 auto}
@media screen{body{background:#e9ebf0;padding:20px 0}.pg{background:#fff;box-shadow:0 4px 24px rgba(0,0,0,.15)}}
.logo{position:absolute;left:21.7mm;top:6.7mm;width:56mm}.logo svg{display:block;width:100%;height:auto}
.rule{position:absolute;left:0;right:0;top:22.5mm;height:.75mm;background:#000}
.h1{position:absolute;left:0;right:0;top:27.6mm;text-align:center;font-weight:800;font-size:6.6mm;line-height:1;letter-spacing:-.1mm}
.h2{position:absolute;left:0;right:0;top:35.4mm;text-align:center;font-weight:700;font-size:4mm;line-height:1}
.box{position:absolute;left:20.2mm;top:44.8mm;width:59.6mm;height:59.6mm;border:.3mm solid #000;border-radius:5.8mm;padding:3.2mm}
.box>svg{display:block}
.pill{position:absolute;left:50%;top:104.4mm;transform:translate(-50%,-50%);background:#000;color:#fff;border-radius:99mm;padding:0 5.2mm;height:6.6mm;line-height:6.6mm;font-weight:800;font-size:3.6mm;white-space:nowrap;max-width:84mm;overflow:hidden;text-overflow:ellipsis;border:.9mm solid #fff;box-sizing:content-box}
.steps{position:absolute;left:0;right:0;top:112.6mm;display:flex;justify-content:space-between;align-items:flex-start;padding:0 9.4mm}
.st{width:21mm;text-align:center}
.ib{position:relative;width:10.4mm;height:10.4mm;margin:0 auto;border:.3mm solid #000;border-radius:2mm;display:flex;align-items:center;justify-content:center}
.ib svg{width:5.2mm;height:5.2mm}
.ib b{position:absolute;right:-1.6mm;top:-1.6mm;width:4.2mm;height:4.2mm;border-radius:50%;background:#000;color:#fff;font-size:2.4mm;font-weight:800;line-height:4.2mm;text-align:center;border:.35mm solid #fff;box-sizing:content-box}
.lb{margin-top:1.6mm;font-weight:700;font-size:2.65mm;line-height:1.2}
.arr{width:4mm;padding-top:3.4mm;text-align:center;font-weight:800;font-size:3.2mm}
.note{position:absolute;left:7mm;right:7mm;top:133.5mm;height:12mm;border:.3mm solid #000;border-radius:3.2mm;display:flex;align-items:center;gap:3mm;padding:0 4.4mm}
.note svg{width:4.4mm;height:4.4mm;flex:none}
.note div{font-size:2.65mm;line-height:1.38;font-weight:600}.note b{font-weight:800}
.bar{position:fixed;top:10px;right:10px;font:600 14px sans-serif}
.bar button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid #888;background:#fff;cursor:pointer}
@media print{.bar{display:none}}
</style></head><body>
<div class="bar"><button onclick="print()">🖨 Печать</button></div>
<div class="pg">
  <div class="logo">${logo}</div>
  <div class="rule"></div>
  <div class="h1">Вызов курьера</div>
  <div class="h2">и создание заказов</div>
  <div class="box">${qr}</div>
  ${nm?`<div class="pill">${esc(nm)}</div>`:''}
  <div class="steps">${step(1,ic.cam,'Откройте<br>камеру')}<div class="arr">›</div>${step(2,ic.scan,'Наведите<br>на QR')}<div class="arr">›</div>${step(3,ic.truck,'Вызовите<br>курьера')}</div>
  <div class="note">${ic.clock}<div><b>Заявки на сегодня — до 12:00.</b><br>После 12:00 забор будет завтра.</div></div>
</div>
<script>(document.fonts&&document.fonts.ready?document.fonts.ready:Promise.resolve()).then(()=>setTimeout(()=>print(),300));<\/script>
</body></html>`);
  w.document.close();
}
