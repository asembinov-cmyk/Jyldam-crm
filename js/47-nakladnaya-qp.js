/* ТОВАРНАЯ НАКЛАДНАЯ «QP EXPRESS» — курьерский бланк заказа Fullfilment.
   С 14.12.2026 — по макету владельца «QP_Express_nakladnaya_A»: чёрно-белая, одна накладная на заказ,
   ДВЕ РАЗНЫЕ накладные на листе A4 (верхняя и нижняя половины, между ними линия отреза). Много товаров
   (не влезает в полстраницы) — накладная на весь лист. Логотип — кубик и «QP EXPRESS», рисуются векторно.

   ЧТО КУДА:
     № и штрих-код      — наш внутренний ID заказа (inbound_orders.code), Code128 (barcodePngBytes, js/11).
                          Этот код пикают на складе: сборка, выдача курьеру, приём возврата
     Заказ              — номер заказа у KET (external_id)
     Дата оформления    — когда заказ добавлен к нам
     Город              — «Город доставки», как прислал KET, иначе город заказа
     Курьер             — номер курьера
     Покупатель         — клиент
     Товар / Кол-во     — состав заказа: название товара склада, у непривязанной позиции — тех. название
     Сумма / Итого      — «Сумма итого» (inbTotalSum), прописью — под таблицей
     Примерная дата     — дата доставки
   Телефона и адреса клиента на бланке НЕТ. QR сертификата партнёра с 14.12 не печатается. */
const QPW={
  W:594.96,H:841.92,
  navy:[0x2A,0x1E,0x5C],orange:[0xFF,0x5A,0x36],ink:[0x14,0x11,0x2B],grey:[0x6B,0x68,0x84],grey2:[0x8B,0x88,0xA0],
  peach:[0xFF,0x8A,0x6E],peach2:[0xFF,0xB3,0x9F],line:[0xD9,0xD5,0xEA],cut:[0xA9,0xA6,0xBC],white:[255,255,255],
  support:'+7 707 342 98 98',service:'QP Express',
};
let _qpwAssets=null;
async function qpwLoadAssets(){
  if(_qpwAssets)return _qpwAssets;
  const base=await loadMailLabelAssets();           // DejaVu — запасные шрифты и знак «ножницы»
  const get=u=>fetch(u).then(r=>{if(!r.ok)throw new Error('шрифт '+r.status);return r.arrayBuffer();});
  // шрифты образца: Onest (текст) и Montserrat ExtraBold (крупные числа). Не скачались — рисуем DejaVu
  let reg=null,semi=null,xb=null;
  try{
    [reg,semi,xb]=await Promise.all([
      get('https://cdn.jsdelivr.net/npm/@expo-google-fonts/onest/400Regular/Onest_400Regular.ttf'),
      get('https://cdn.jsdelivr.net/npm/@expo-google-fonts/onest/600SemiBold/Onest_600SemiBold.ttf'),
      get('https://cdn.jsdelivr.net/npm/@expo-google-fonts/montserrat/800ExtraBold/Montserrat_800ExtraBold.ttf'),
    ]);
  }catch(e){console.warn('накладная: шрифты образца не загрузились, рисуем запасными',e);reg=semi=xb=null;}
  let logo=null;
  try{logo=new Uint8Array(await get('assets/qp-express-logo.png?v=9f5e6667'));}catch(e){console.warn('накладная: логотип не загрузился',e);}
  _qpwAssets={dejavu:base.regularBytes,dejavuBold:base.boldBytes,reg:reg||base.regularBytes,semi:semi||base.boldBytes,xb:xb||base.boldBytes,logo};
  return _qpwAssets;
}
/* items: [{no,orderNo,created,city,courier,client,note,shop,lines:[{name,qty}],amount,delivDate,certUrl}] */
async function generateQpWaybillsPdf(items){
  await ensurePdfLib();
  if(!window.PDFLib){toast('Библиотека PDF не загрузилась — проверьте интернет и обновите страницу');return null;}
  const {PDFDocument,rgb,degrees}=PDFLib;
  const A=await qpwLoadAssets();
  const doc=await PDFDocument.create();
  doc.registerFontkit(window.fontkit);
  const F={
    reg:await doc.embedFont(A.reg,{subset:true}),semi:await doc.embedFont(A.semi,{subset:true}),
    xb:await doc.embedFont(A.xb,{subset:true}),dj:await doc.embedFont(A.dejavu,{subset:true}),
  };
  const W=QPW.W,H=QPW.H;
  // знак тенге и «№» есть не в каждом шрифте — нет в выбранном, пишем запасным словом
  const has=(font,ch)=>{try{return font.getCharacterSet().includes(ch.codePointAt(0));}catch(e){return false;}};
  const clean=(font,s)=>Array.from(String(s==null?'':s).replace(/[\r\n\t]+/g,' ')).map(ch=>has(font,ch)?ch:(ch==='₸'?'тг':ch==='№'?'N':has(font,'?')?'?':'')).join('');
  const money=(v,font)=>Math.round(Number(v)||0).toLocaleString('ru-RU').replace(/ | /g,' ')+' '+(has(font,'₸')?'₸':'тг');
  // НОВЫЙ ВИД (14.12.2026, макет владельца «QP_Express_nakladnaya_A»): чёрно-белая, две разные накладные на листе A4 —
  // верхняя и нижняя половины, между ними линия отреза. Под номером накладной —
  // штрих-код Code128 нашего внутреннего ID заказа: его пикают на сборке и на возврате (по нему ищется заказ).
  // Длинный состав — строки таблицы ниже; не влезает в полстраницы — накладная на весь лист.
  const black=rgb(0,0,0),gry=rgb(0.42,0.42,0.42),lgr=rgb(0.62,0.62,0.62),line=rgb(0.55,0.55,0.55);
  const half=H/2;
  let page=null,slotFree=false;                    // slotFree — на текущем листе свободна нижняя половина
  for(const it of items){
    const lines=(it.lines&&it.lines.length)?it.lines:[{name:'—',qty:''}];
    const n=lines.length;
    const FIX=197+160;                              // всё, кроме строк таблицы: шапка, итог, блоки, подписи
    const avail=half-FIX;                          // сколько остаётся под строки, когда экземпляров два на листе
    const twoPerPage=n*9<=avail;
    let rowH=twoPerPage?Math.min(24.5,avail/n):Math.min(24.5,Math.max(9,(H-FIX-20)/n));
    const copyH=twoPerPage?half:H;
    const bc=(typeof barcodePngBytes==='function'&&it.no)?barcodePngBytes(String(it.no),80):null;
    const bcImg=bc?await doc.embedPng(bc):null;
    // одна накладная на заказ; две РАЗНЫЕ накладные на листе — верхняя и нижняя половины (решение владельца 14.12.2026)
    let O=0;
    if(twoPerPage&&page&&slotFree){O=half;slotFree=false;}
    else{page=doc.addPage([W,H]);O=0;slotFree=twoPerPage;}
    {const ci=O?1:0;
      const Y=t=>H-(t+O);
      const text=(s,x,t,font,size,color,opt)=>{s=clean(font,s);if(!s)return 0;page.drawText(s,Object.assign({x,y:Y(t),size,font,color:color||black},opt||{}));return font.widthOfTextAtSize(s,size);};
      const fit=(s,font,size,maxW,min)=>{s=clean(font,s);let z=size;while(z>(min||7)&&font.widthOfTextAtSize(s,z)>maxW)z-=0.25;
        if(font.widthOfTextAtSize(s,z)>maxW){while(s.length>1&&font.widthOfTextAtSize(s+'…',z)>maxW)s=s.slice(0,-1);s=s+'…';}return {s,z};};
      const textFit=(s,x,t,font,size,maxW,color,min)=>{const f=fit(s,font,size,maxW,min);if(f.s)page.drawText(f.s,{x,y:Y(t),size:f.z,font,color:color||black});return f;};
      const textR=(s,xr,t,font,size,color,maxW)=>{const f=maxW?fit(s,font,size,maxW):{s:clean(font,s),z:size};if(!f.s)return 0;const w=font.widthOfTextAtSize(f.s,f.z);page.drawText(f.s,{x:xr-w,y:Y(t),size:f.z,font,color:color||black});return w;};
      const spaced=(s,x,t,font,size,color,sp,right)=>{const arr=Array.from(clean(font,s));const w=arr.reduce((a,ch)=>a+font.widthOfTextAtSize(ch,size)+sp,0)-sp;
        let cx=right?x-w:x;arr.forEach(ch=>{page.drawText(ch,{x:cx,y:Y(t),size,font,color:color||black});cx+=font.widthOfTextAtSize(ch,size)+sp;});return w;};
      const rrect=(x,t,w,h,r,o)=>page.drawSvgPath(`M ${r} 0 H ${w-r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h-r} A ${r} ${r} 0 0 1 ${w-r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h-r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`,Object.assign({x,y:Y(t)},o));
      const hl=(x1,x2,t,th,col,dash)=>page.drawLine(Object.assign({start:{x:x1,y:Y(t)},end:{x:x2,y:Y(t)},thickness:th||0.75,color:col||black},dash?{dashArray:dash}:{}));
      const vl=(x,t1,t2,th,col)=>page.drawLine({start:{x,y:Y(t1)},end:{x,y:Y(t2)},thickness:th||0.75,color:col||black});
      const LX=33.5,RX=561.5;

      // ---------- логотип: кубик + QP EXPRESS ----------
      {const cx=51.5,t0=18,s=16,o={x:0,y:H-O};   // кубик: верх — чёрная грань, лево — белая, право — серая (svg: y вниз)
        page.drawSvgPath(`M ${cx-s} ${t0+s*0.55} L ${cx} ${t0} L ${cx+s} ${t0+s*0.55} L ${cx} ${t0+s*1.1} Z`,Object.assign({color:black},o));
        page.drawSvgPath(`M ${cx-s} ${t0+s*0.55} L ${cx} ${t0+s*1.1} L ${cx} ${t0+s*2.35} L ${cx-s} ${t0+s*1.8} Z`,Object.assign({color:rgb(1,1,1),borderColor:black,borderWidth:1.6},o));
        page.drawSvgPath(`M ${cx+s} ${t0+s*0.55} L ${cx} ${t0+s*1.1} L ${cx} ${t0+s*2.35} L ${cx+s} ${t0+s*1.8} Z`,Object.assign({color:rgb(0.85,0.85,0.85),borderColor:black,borderWidth:1.6},o));
        page.drawSvgPath(`M ${cx+s*0.45} ${t0+s*0.8} L ${cx+s*0.45} ${t0+s*2.05}`,Object.assign({borderColor:black,borderWidth:3},o));}
      text('QP',77,50,F.xb,27,black);
      spaced('EXPRESS',125.5,49,F.reg,9.5,black,2.2);
      spaced('КУРЬЕРСКАЯ СЛУЖБА',77.5,66,F.reg,6.3,gry,1.4);

      // ---------- номер и штрих-код ----------
      spaced('ТОВАРНАЯ НАКЛАДНАЯ',RX,30,F.reg,6.3,gry,0.9,true);
      textR('№ '+(it.no||'—'),RX,60,F.xb,22,black,300);
      if(bcImg)page.drawImage(bcImg,{x:RX-145,y:Y(92),width:145,height:24});

      // ---------- заказ · дата · город · курьер ----------
      const BT=104,BB=145,DX=[LX,166,297.5,429.5,RX];
      rrect(LX,BT,RX-LX,BB-BT,6,{borderColor:black,borderWidth:1});
      [1,2,3].forEach(i=>vl(DX[i],BT,BB,1));
      [['ЗАКАЗ',it.orderNo],['ДАТА ОФОРМЛЕНИЯ',it.created],['ГОРОД',String(it.city||'—').toUpperCase()],['КУРЬЕР',it.courier?'№'+it.courier:'—']].forEach((c,i)=>{
        spaced(c[0],DX[i]+10,BT+12.5,F.reg,6.3,gry,0.9);
        textFit(c[1]||'—',DX[i]+10,BT+31,F.semi,12.5,DX[i+1]-DX[i]-18,black,7);
      });

      // ---------- служба · покупатель ----------
      {let x=LX;x+=spaced('СЛУЖБА',x,161,F.reg,6.3,gry,0.9)+6;x+=text(QPW.service,x,161,F.semi,9.6,black)+28;
        x+=spaced('ПОКУПАТЕЛЬ',x,161,F.reg,6.3,gry,0.9)+6;textFit(it.client||'—',x,161,F.semi,9.6,RX-x,black,7);}

      // ---------- таблица ----------
      const T0=177,T1=197,CX=[LX,113,470,RX];
      hl(LX,RX,T0,1.6);
      spaced('№ ЗАКАЗА',LX+10,T0+12.5,F.semi,6.3,black,0.6);
      spaced('ТОВАР',CX[1]+10,T0+12.5,F.semi,6.3,black,0.6);
      spaced('КОЛ-ВО',CX[2]-8,T0+12.5,F.semi,6.3,black,0.6,true);
      spaced('СУММА',RX-10,T0+12.5,F.semi,6.3,black,0.6,true);
      hl(LX,RX,T1,1);
      const fs=Math.max(6.5,Math.min(9.6,rowH*0.42));
      lines.forEach((ln,i)=>{
        const top=T1+i*rowH,base=top+rowH*0.64;
        if(i)hl(CX[1]+3,CX[2],top,0.6,line);
        textFit(ln.name||'—',CX[1]+10,base,F.reg,fs,CX[2]-CX[1]-70,black,6);
        if(ln.qty!==''&&ln.qty!=null)textR(ln.qty+' шт.',CX[2]-8,base,F.reg,fs,black);
      });
      const TB=T1+rowH*n;
      hl(LX,RX,TB,1.6);
      const mid=(T1+TB)/2+3.5;
      textFit(it.orderNo||'—',LX+10,mid,F.semi,9.6,CX[1]-LX-14,black,6.5);
      textR(money(it.amount,F.semi),RX-10,mid,F.semi,9.6,black,85);

      // ---------- сумма прописью и итого ----------
      {const w=typeof amountInWords==='function'?amountInWords(it.amount):'';const s=w?w.charAt(0).toUpperCase()+w.slice(1):'';
        const f=fit(s,F.reg,8,330,6);if(f.s)page.drawText(f.s,{x:LX,y:Y(TB+22),size:f.z,font:F.reg,color:black,ySkew:degrees(12)});}
      {const wv=textR(money(it.amount,F.xb),RX,TB+25,F.xb,19.5,black,150);
        const ix=RX-wv-8;text('ИТОГО',ix-F.reg.widthOfTextAtSize('ИТОГО',7.5),TB+25,F.reg,7.5,black);
        const lx=ix-F.reg.widthOfTextAtSize('ИТОГО',7.5);hl(lx,RX,TB+31,1);hl(lx,RX,TB+33.6,1);}

      // ---------- служба заботы, дата доставки ----------
      const B2=TB+44,B2H=42;
      rrect(LX,B2,388-LX,B2H,6,{borderColor:black,borderWidth:1});
      spaced('СЛУЖБА ЗАБОТЫ О КЛИЕНТАХ',LX+10,B2+13,F.reg,6.3,gry,0.9);
      text(QPW.support,LX+10,B2+32,F.xb,14.5,black);
      rrect(405.5,B2,RX-405.5,B2H,6,{borderColor:black,borderWidth:1});
      spaced('ПРИМЕРНАЯ ДАТА ДОСТАВКИ',415.5,B2+13,F.reg,6.3,gry,0.9);
      text(it.delivDate||'—',415.5,B2+32,F.xb,14.5,black);

      // ---------- подписи ----------
      const SG=Math.min(copyH-30,B2+B2H+58);
      hl(LX,277,SG,1.6);hl(317,RX,SG,1.6);
      spaced('КУРЬЕР (ПОДПИСЬ)',LX,SG+10,F.reg,6.3,black,0.9);
      spaced('ПОЛУЧАТЕЛЬ (ПОДПИСЬ)',317,SG+10,F.reg,6.3,black,0.9);

      // ---------- линия отреза между экземплярами ----------
      if(ci===1){
        hl(0,W,0,0.6,lgr,[3,3]);                          // верх нижней накладной = середина листа
        const s='✂ линия отреза',sw=F.dj.widthOfTextAtSize(s,6.5);
        page.drawRectangle({x:RX-sw-6,y:Y(0)-4,width:sw+8,height:8,color:rgb(1,1,1)});
        page.drawText(s,{x:RX-sw-2,y:Y(0)-2.2,size:6.5,font:F.dj,color:gry});
      }
    }
  }
  return await doc.save();
}
