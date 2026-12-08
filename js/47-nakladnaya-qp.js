/* ТОВАРНАЯ НАКЛАДНАЯ «QP EXPRESS» — курьерский бланк заказа «CPA трафика» (05.12.2026).
   Владелец прислал образец («Накладная-QP-Express.pdf») и попросил: при скачивании курьерского бланка в CPA
   делать такой бланк и подставлять данные заказа по местам. Бланк рисуется pdf-lib с нуля — размеры и цвета
   сняты с образца (страница A4, цвета взяты из самого файла образца). Логотип — картинка, вырезанная из
   образца (assets/qp-express-logo.png); сам образец в репозиторий не кладём: в нём данные настоящего клиента.

   ЧТО КУДА:
     № накладной        — наш внутренний ID заказа (inbound_orders.code)
     Заказ / № заказа   — номер заказа у KET (external_id)
     Дата оформления    — когда заказ добавлен к нам
     Город              — «Город доставки», как прислал KET (ket_delivery), иначе город заказа
     Курьер             — номер курьера
     Покупатель         — клиент;  Примечание — комментарий
     Товар (ПАРТНЁР)    — состав заказа: название товара склада, а у непривязанной позиции — тех. название
     Сумма / Итого      — «Сумма итого» (inbTotalSum): её платит клиент
     Примерная дата     — дата доставки
     QR «Сертификат тут»— ссылка из карточки партнёра CPA («Ссылка на сертификат»); не заполнена — блока нет
   Телефона и адреса клиента на бланке НЕТ — как в образце. */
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
  const logo=A.logo?await doc.embedPng(A.logo):null;
  const C=k=>rgb(QPW[k][0]/255,QPW[k][1]/255,QPW[k][2]/255);
  const W=QPW.W,H=QPW.H;
  // знак тенге и «№» есть не в каждом шрифте — нет в выбранном, пишем запасным словом
  const has=(font,ch)=>{try{return font.getCharacterSet().includes(ch.codePointAt(0));}catch(e){return false;}};
  const clean=(font,s)=>Array.from(String(s==null?'':s).replace(/[\r\n\t]+/g,' ')).map(ch=>has(font,ch)?ch:(ch==='₸'?'тг':ch==='№'?'N':has(font,'?')?'?':'')).join('');
  const money=(v,font)=>Math.round(Number(v)||0).toLocaleString('ru-RU').replace(/ | /g,' ')+' '+(has(font,'₸')?'₸':'тг');
  let hasQr=false;
  if(items.some(it=>it.certUrl)){try{await ensureQrLib();hasQr=true;}catch(e){hasQr=false;}}
  for(const it of items){
    const page=doc.addPage([W,H]);
    const Y=t=>H-t;                                           // t — отступ от ВЕРХА страницы
    const text=(s,x,t,font,size,color,opt)=>{s=clean(font,s);if(!s)return 0;page.drawText(s,Object.assign({x,y:Y(t),size,font,color:C(color||'ink')},opt||{}));return font.widthOfTextAtSize(s,size);};
    const fit=(s,font,size,maxW,min)=>{s=clean(font,s);let z=size;while(z>(min||7)&&font.widthOfTextAtSize(s,z)>maxW)z-=0.25;
      if(font.widthOfTextAtSize(s,z)>maxW){while(s.length>1&&font.widthOfTextAtSize(s+'…',z)>maxW)s=s.slice(0,-1);s=s+'…';}return {s,z};};
    const textFit=(s,x,t,font,size,maxW,color,min)=>{const f=fit(s,font,size,maxW,min);if(f.s)page.drawText(f.s,{x,y:Y(t),size:f.z,font,color:C(color||'ink')});};
    const textR=(s,xr,t,font,size,color,maxW)=>{const f=maxW?fit(s,font,size,maxW):{s:clean(font,s),z:size};if(!f.s)return;page.drawText(f.s,{x:xr-font.widthOfTextAtSize(f.s,f.z),y:Y(t),size:f.z,font,color:C(color||'ink')});};
    // надпись прописными вразрядку — как подписи полей в образце
    const spaced=(s,x,t,font,size,color,sp,right)=>{const arr=Array.from(clean(font,s));const w=arr.reduce((a,ch)=>a+font.widthOfTextAtSize(ch,size)+sp,0)-sp;
      let cx=right?x-w:x;arr.forEach(ch=>{page.drawText(ch,{x:cx,y:Y(t),size,font,color:C(color)});cx+=font.widthOfTextAtSize(ch,size)+sp;});return w;};
    const rrect=(x,t,w,h,r,o)=>page.drawSvgPath(`M ${r} 0 H ${w-r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h-r} A ${r} ${r} 0 0 1 ${w-r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h-r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`,Object.assign({x,y:Y(t)},o));
    const hline=(x1,x2,t,color,th,dash)=>page.drawLine(Object.assign({start:{x:x1,y:Y(t)},end:{x:x2,y:Y(t)},thickness:th||0.75,color:C(color||'line')},dash?{dashArray:dash}:{}));
    const vline=(x,t1,t2,color,th)=>page.drawLine({start:{x,y:Y(t1)},end:{x,y:Y(t2)},thickness:th||0.75,color:C(color||'line')});

    // ---------- шапка ----------
    page.drawRectangle({x:0,y:Y(101.2),width:W,height:101.2,color:C('navy')});
    page.drawRectangle({x:0,y:Y(106.7),width:W,height:5.5,color:C('orange')});
    if(logo)page.drawImage(logo,{x:35.1,y:Y(22.8+57.9),width:201.7,height:57.9});
    else{text('QP EXPRESS',35.1,58,F.xb,24,'white');spaced('КУРЬЕРСКАЯ СЛУЖБА',35.1,76,F.semi,8.5,'peach',1.2);}
    textR('Товарная накладная',563.5,40.3,F.semi,14,'peach');
    textR('№ '+(it.no||'—'),563.5,68.2,F.xb,22.7,'white',300);

    // ---------- строка: заказ, дата, город, курьер ----------
    const LX=31.5,RX=563.5;
    spaced('ЗАКАЗ',LX,131.2,F.reg,8.4,'grey',0.6);
    textFit(it.orderNo||'—',LX,148.1,F.semi,15.4,135);
    spaced('ДАТА ОФОРМЛЕНИЯ',177.8,131.2,F.reg,8.4,'grey',0.6);
    textFit(it.created||'—',177.8,148.1,F.semi,15.4,165);
    spaced('ГОРОД',350.8,131.2,F.reg,8.4,'grey',0.6);
    {const f=fit(String(it.city||'—').toUpperCase(),F.semi,11,125,7);const bw=Math.max(40,F.semi.widthOfTextAtSize(f.s,f.z)+26);
      rrect(350.8,135.6,bw,19.4,5,{color:C('navy')});
      page.drawText(f.s,{x:350.8+(bw-F.semi.widthOfTextAtSize(f.s,f.z))/2,y:Y(148.9+(f.z-11)*0.2),size:f.z,font:F.semi,color:C('white')});}
    spaced('КУРЬЕР',RX,131.2,F.reg,8.4,'grey',0.6,true);
    textR(it.courier?'№'+it.courier:'—',RX,148.1,F.xb,15.4,'ink',90);

    // ---------- сведения ----------
    const rowsInfo=[['Курьерская служба',QPW.service],['Покупатель',it.client||'—']];   // «Примечание» убрано по просьбе владельца 08.12.2026
    rowsInfo.forEach((r,i)=>{const t=184.8+i*22.35;text(r[0],LX,t,F.reg,10.3,'grey');textFit(r[1],144.1,t,F.semi,10.3,RX-144.1,'ink',8);});

    // ---------- таблица ----------
    const TX0=32.3,TX1=563.5,CX=[32.3,129.4,390.8,458.2,563.5],TH0=230.2,TH1=254.4;   // таблица поднята на строку: «Примечания» над ней больше нет
    const lines=(it.lines&&it.lines.length)?it.lines:[{name:'—',qty:''}];
    const rowH=Math.max(11,Math.min(22.4,330/lines.length));           // длинный состав — строки ниже, чтобы бланк уместился
    const fs=Math.max(6.5,10.3*rowH/22.4);
    const TB=TH1+rowH*lines.length;
    page.drawRectangle({x:TX0,y:Y(TH1),width:TX1-TX0,height:TH1-TH0,color:C('navy')});
    const HB=TH1-9.6;   // базовая линия подписей шапки таблицы
    spaced('№ ЗАКАЗА',CX[0]+10,HB,F.semi,8.8,'peach2',0.3);
    spaced('ТОВАР',CX[1]+10.3,HB,F.semi,8.8,'peach2',0.3);   // имени партнёра в шапке нет (просьба владельца 08.12.2026)
    spaced('КОЛ-ВО',CX[3]-10.6,HB,F.semi,8.8,'peach2',0.3,true);
    spaced('СУММА',CX[4]-10.7,HB,F.semi,8.8,'peach2',0.3,true);
    page.drawRectangle({x:TX0,y:Y(TB),width:TX1-TX0,height:TB-TH1,borderColor:C('line'),borderWidth:0.75});
    [1,2,3].forEach(i=>vline(CX[i],TH1,TB));
    lines.forEach((ln,i)=>{
      const top=TH1+i*rowH,base=top+rowH*0.65;
      if(i)hline(CX[1],CX[3],top);
      textFit(ln.name||'—',CX[1]+10.8,base,F.reg,fs,CX[2]-CX[1]-20,'ink',Math.min(fs,7.5));
      if(ln.qty!==''&&ln.qty!=null)textR(ln.qty+' шт.',CX[3]-10.8,base,F.reg,fs,'ink');
    });
    const mid=(TH1+TB)/2;
    textFit(it.orderNo||'—',CX[0]+10.6,mid+4,F.semi,11.4,CX[1]-CX[0]-18,'ink',7);
    textR(money(it.amount,F.xb),CX[4]-10.7,mid+4,F.xb,11.4,'ink',CX[4]-CX[3]-18);

    // ---------- итого ----------
    page.drawRectangle({x:361.5,y:Y(TB+31.2),width:563.9-361.5,height:31.2,color:C('orange')});
    text('ИТОГО',373.2,TB+19.8,F.xb,11.4,'white');
    textR(money(it.amount,F.xb),552.1,TB+20.2,F.xb,13.5,'white',120);
    {const w=typeof amountInWords==='function'?amountInWords(it.amount):'';const s=w?w.charAt(0).toUpperCase()+w.slice(1):'';
      const f=fit(s,F.reg,10,361.5-TX0-12,6.5);if(f.s)page.drawText(f.s,{x:TX0,y:Y(TB+19.8),size:f.z,font:F.reg,color:C('grey'),ySkew:degrees(12)});}   // наклон букв: у pdf-lib это ySkew, xSkew задирает всю строку

    // ---------- служба заботы, дата доставки ----------
    const BT=TB+54.6;
    rrect(LX,BT,346.4-LX,50.6,6,{color:C('navy')});
    spaced('СЛУЖБА ЗАБОТЫ О КЛИЕНТАХ',46.6,BT+16.1,F.semi,9.5,'peach',0.2);
    text(QPW.support,46.6,BT+37.4,F.xb,18.7,'white');
    spaced('ПРИМЕРНАЯ ДАТА ДОСТАВКИ',LX,TB+130.1,F.reg,8.4,'grey',0.6);
    text(it.delivDate||'—',LX,TB+147,F.reg,15.4,'ink');

    // ---------- QR сертификата — только когда у партнёра есть ссылка ----------
    if(it.certUrl&&hasQr){
      const QX=466.7,QW=97.2,QH=96.8;
      rrect(QX,BT,QW,QH,6,{borderColor:C('ink'),borderWidth:1.5});
      try{
        const qr=window.qrcode(0,'M');qr.addData(String(it.certUrl));qr.make();
        const n=qr.getModuleCount(),box=Math.min(QW,QH)-16,cell=box/n,ox=QX+(QW-box)/2,ot=BT+(QH-box)/2;
        for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))
          page.drawRectangle({x:ox+c*cell,y:Y(ot+(r+1)*cell),width:cell+0.05,height:cell+0.05,color:C('ink')});
      }catch(e){console.warn('накладная: QR не нарисован',e);}
      rrect(QX,TB+158,QW,19.1,3,{color:C('orange')});
      {const s='СЕРТИФИКАТ ТУТ',z=9.2;page.drawText(s,{x:QX+(QW-F.semi.widthOfTextAtSize(s,z))/2,y:Y(TB+158+12.8),size:z,font:F.semi,color:C('white')});}
    }

    // ---------- подписи и линия отреза ----------
    hline(LX,158.7,TB+182.2,'grey',0.6);hline(181.5,309,TB+182.2,'grey',0.6);
    text('Курьер (подпись)',LX,TB+194.7,F.reg,8.4,'grey');
    text('Получатель (подпись)',181.5,TB+194.7,F.reg,8.4,'grey');
    if(TB+214.1<H-12){
      hline(0,W,TB+214.1,'cut',0.6,[3,3]);
      textR('✂ линия отреза',RX,TB+208.8,F.dj,7,'grey2');
    }
  }
  return await doc.save();
}
