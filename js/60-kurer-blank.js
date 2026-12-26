/* КУРЬЕРСКИЙ БЛАНК «ТОВАРНАЯ НАКЛАДНАЯ» (21.12.2026, просьба владельца).
   Склад Алматы при «Принял» печатает курьерскому заказу ВМЕСТЕ с накладной QP Express ещё и
   фирменный бланк Jyldam: 100×150 мм, как почтовый бланк. Термопринтер печатает только чёрным,
   поэтому бланк чёрно-белый: шапка и подвал — чёрные полосы с белым логотипом (фирменный образец
   синий). Заполняется из заказа: №, дата приёмки, ФИО, адрес, телефон, отправитель; галочки —
   «Курьерская доставка» всегда, кто платит — по «Оплачено отправителем»; если платит получатель —
   крупно «К оплате: N ₸» (та же сумма, что в колонке «Сумма»). QR ведёт на отслеживание заказа.
   Строку «Почтовая доставка» владелец убрал: бланк только курьерский.
   Печатается там же, где накладная (js/04): автопечать, телефон, скачивание после «Принял».
   На термопринтер — отдельной этикеткой сразу за накладной; на A4 — по два бланка на лист
   в натуральную величину, после накладных. */
const CB_CITY_RE=/алматы/i;                     // склады, где печатается бланк (по городу забора)
const CB_DROPOFF={'алматы':'г. Алматы'};        // «Пункт приёма посылок» в подвале — по складу
const CB_PHONE_ORDERS='+7 707 210 98 98', CB_PHONE_CARE='+7 747 230 98 98';   // с фирменного бланка
let _cbAssets=null;

function courierBlankCity(o){
  const nm=String(cityName(sortingCityId(o))||'').toLowerCase();
  return CB_CITY_RE.test(nm)&&!/область/.test(nm)?nm:'';
}
function courierBlankNeeded(o){return !!o&&isCourierDelivery(o.delivery_id)&&!!courierBlankCity(o);}

// белый логотип на чёрном → JPEG: у PNG с прозрачностью pdf-lib делает маску, а такие PDF
// приложение термопринтера открывает не всегда
async function cbLogoJpeg(){
  const img=new Image();
  await new Promise((res,rej)=>{img.onload=res;img.onerror=()=>rej(new Error('логотип не загрузился'));img.src='assets/logo-white.png';});
  const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;
  const cx=c.getContext('2d');cx.fillStyle='#000';cx.fillRect(0,0,c.width,c.height);cx.drawImage(img,0,0);
  const b64=c.toDataURL('image/jpeg',0.92).split(',')[1];
  return {bytes:Uint8Array.from(atob(b64),ch=>ch.charCodeAt(0)),ratio:c.height/c.width};
}
async function cbAssets(){
  if(_cbAssets)return _cbAssets;
  const [a,logo]=await Promise.all([loadMailLabelAssets(),cbLogoJpeg(),ensureQrLib()]);
  _cbAssets={reg:a.regularBytes,bold:a.boldBytes,logo};
  return _cbAssets;
}
// шрифты и логотип встраиваются в каждый новый документ один раз
async function cbEmbed(doc){
  const a=await cbAssets();
  doc.registerFontkit(window.fontkit);
  return {reg:await doc.embedFont(a.reg,{subset:true}),bold:await doc.embedFont(a.bold,{subset:true}),
    logo:await doc.embedJpg(a.logo.bytes),logoRatio:a.logo.ratio};
}

function cbFit(text,font,size,maxW){let s=size;while(s>6&&font.widthOfTextAtSize(text,s)>maxW)s-=0.25;return s;}
function cbWrap(text,font,size,maxW){
  const words=String(text||'').split(/\s+/).filter(Boolean),out=[];let cur='';
  for(const w of words){const t=cur?cur+' '+w:w;if(font.widthOfTextAtSize(t,size)<=maxW)cur=t;else{if(cur)out.push(cur);cur=w;}}
  if(cur)out.push(cur);return out;
}
function cbPhone(p){
  const d=String(p||'').replace(/\D/g,'').replace(/^8(?=\d{10}$)/,'7').replace(/^(?=\d{10}$)/,'7');
  return d.length===11?`+${d[0]} ${d.slice(1,4)} ${d.slice(4,7)} ${d.slice(7,9)} ${d.slice(9)}`:String(p||'');
}
function cbAddress(o){
  const a=String(o.address||'').trim();
  // (26.12.2026) courier_city_id — это справочник КУРЬЕРСКИХ городов: cityName искал в почтовом и печатал «г. —»
  const city=o.courier_city_id?String(courierCityName(o.courier_city_id)||'').trim().replace(/^—$/,''):'';
  // город уже есть в адресе («Алматы», «Алматинская обл.») — не повторяем: сверяем по основе слова
  if(!city||a.toLowerCase().includes(city.toLowerCase().slice(0,Math.max(4,city.length-1))))return a;
  return `г. ${city}${a?', '+a:''}`;
}

// рисует один бланк 100×150 с левым нижним углом в (ox,oy)
function drawCourierBlank(page,f,o,ox,oy){
  const {rgb}=PDFLib;
  const MM=72/25.4,W=100*MM,H=150*MM,M=10;
  const K=rgb(0,0,0),WH=rgb(1,1,1),G=rgb(0.45,0.45,0.45);
  const T=(t,x,y,size,font,color)=>{if(t)page.drawText(String(t),{x:ox+x,y:oy+y,size,font,color:color||K});};
  const dashed=(x,y,w)=>page.drawLine({start:{x:ox+x,y:oy+y},end:{x:ox+x+w,y:oy+y},thickness:0.6,color:G,dashArray:[2,1.6]});
  const reg=f.reg,bold=f.bold;

  // шапка: чёрная полоса со скошенным низом, как на фирменном бланке
  const hb=78;
  page.drawSvgPath(`M 0 0 L ${W} 0 L ${W} ${hb-8} L ${W*0.17} ${hb+8} L 0 ${hb-4} Z`,{x:ox,y:oy+H,color:K});
  const lw=128;
  page.drawImage(f.logo,{x:ox+M,y:oy+H-14-lw*f.logoRatio,width:lw,height:lw*f.logoRatio});
  T('Отслеживать заказ:',M,H-47,6.5,reg,WH);
  T('jyldam-logistics.kz',M,H-58,9.5,bold,WH);
  T('или по QR-коду справа',M,H-67,6.5,reg,WH);
  try{
    const qr=window.qrcode(0,'M');qr.addData('https://jyldam-crm.kz/track.html?q='+encodeURIComponent(o.code||''));qr.make();
    const n=qr.getModuleCount(),qs=60,qx=W-M-qs,qy=H-10-qs,pad=3,cell=(qs-2*pad)/n;
    page.drawRectangle({x:ox+qx,y:oy+qy,width:qs,height:qs,color:WH});
    for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))
      page.drawRectangle({x:ox+qx+pad+c*cell,y:oy+qy+qs-pad-(r+1)*cell,width:cell+0.05,height:cell+0.05,color:K});
  }catch(e){console.error('QR бланка',e);}

  // заголовок и номер
  let y=H-hb-26;
  T('ТОВАРНАЯ',M,y,15,bold);T('НАКЛАДНАЯ',M,y-16,15,bold);
  const no='№ '+(o.code||''),ns=cbFit(no,bold,15,110);
  T(no,W-M-bold.widthOfTextAtSize(no,ns),y,ns,bold);
  const day=o.sorted_at&&typeof localDay==='function'?localDay(o.sorted_at):localToday();
  const dt='ДАТА: '+fmtDate(day);
  T(dt,W-M-reg.widthOfTextAtSize(dt,7.5),y-14,7.5,reg);
  y-=36;

  // получатель
  const fx=M+19,fw=W-M-fx;
  T('ПОЛУЧАТЕЛЬ:',M,y,8.5,bold);y-=19;
  const icon=(kind)=>{
    const s=13,x=ox+M,yy=oy+y-3,cx=x+s/2,cy=yy+s/2;
    page.drawRectangle({x,y:yy,width:s,height:s,borderColor:K,borderWidth:0.7});
    if(kind==='user'){
      page.drawCircle({x:cx,y:cy+2.2,size:2.1,borderColor:K,borderWidth:0.8});
      page.drawSvgPath('M -4 0 C -4 -3.6 4 -3.6 4 0',{x:cx,y:cy-3.6,borderColor:K,borderWidth:0.8});
    }else if(kind==='pin'){
      page.drawSvgPath('M 0 5 C -4.8 0.5 -3.2 -5 0 -5 C 3.2 -5 4.8 0.5 0 5 Z',{x:cx,y:cy+0.4,borderColor:K,borderWidth:0.8});
      page.drawCircle({x:cx,y:cy+1.6,size:1.1,borderColor:K,borderWidth:0.7});
    }else{
      page.drawSvgPath('M -3.6 -4 C -4.8 -2.6 -2 2.2 2.6 4.4 L 3.8 2.8 L 1.8 1.2 L 0.8 2 C -0.6 1.2 -1.6 0 -2 -1.2 L -1.2 -2.2 L -2.6 -4.4 Z',{x:cx,y:cy,borderColor:K,borderWidth:0.7});
    }
  };
  const row=(kind,cap,lines,maxLines,size)=>{
    icon(kind);
    T(cap,fx,y+11.5,5.5,reg,G);
    for(let i=0;i<maxLines;i++){
      if(lines[i])T(lines[i],fx,y-i*14+1.5,cbFit(lines[i],bold,size,fw),bold);
      dashed(fx,y-i*14-1.5,fw);
    }
    y-=maxLines*14+8;
  };
  const client=String(o.client||'').trim();
  row('user','ФИО',[client],1,11);
  const addr=cbWrap(cbAddress(o),bold,9.5,fw);
  if(addr.length>3){addr[2]=addr.slice(2).join(' ');addr.length=3;}   // длинный адрес: хвост в 3-ю строку мельче, не обрезаем
  row('pin','Адрес',addr,3,9.5);
  const ph=cbPhone(o.phone);
  row('phone','Телефон',[ph],1,11);

  // отправитель
  T('ОТПРАВИТЕЛЬ:',M,y,8.5,bold);y-=15;
  const sl=cbWrap(String(o.sender||'').trim(),bold,9.5,W-2*M);
  for(let i=0;i<2;i++){if(sl[i])T(sl[i],M,y+1.5,i===1&&sl.length>2?cbFit(sl.slice(1).join(' '),bold,9.5,W-2*M):9.5,bold);dashed(M,y-1.5,W-2*M);y-=14;}
  y-=2;

  // галочки
  const paidBySender=!!o.paid_by_sender;
  const items=[['Доставка оплачена отправителем',paidBySender],['Курьерская доставка',true],
    ['Доставка не оплачена, взять оплату с получателя',!paidBySender]];
  for(const [t,on] of items){
    const x=ox+M,yy=oy+y-2,s=11;
    page.drawRectangle({x,y:yy,width:s,height:s,borderColor:K,borderWidth:0.9});
    if(on){
      page.drawLine({start:{x:x+2.2,y:yy+5.6},end:{x:x+4.6,y:yy+2.6},thickness:1.8,color:K});
      page.drawLine({start:{x:x+4.6,y:yy+2.6},end:{x:x+9.2,y:yy+9.2},thickness:1.8,color:K});
    }
    const fnt=on?bold:reg;
    T(t,M+17,y+0.5,cbFit(t,fnt,8.2,W-2*M-17),fnt);
    y-=15;
  }
  const sum=paidBySender?0:(typeof orderSum==='function'?orderSum(o):0);
  if(sum>0){
    const st='К оплате: '+Math.round(sum).toLocaleString('ru-RU').replace(/\u00a0|\u202f/g,' ')+' ₸';
    page.drawRectangle({x:ox+M+17,y:oy+y-4,width:bold.widthOfTextAtSize(st,12)+10,height:17,borderColor:K,borderWidth:1.2});
    T(st,M+22,y,12,bold);
  }

  // подвал: чёрная полоса с контактами
  page.drawRectangle({x:ox,y:oy,width:W,height:38,color:K});
  const c2=W*0.36,c3=W*0.6;
  T('Приём заявок',M,29,5,reg,WH);T(CB_PHONE_ORDERS,M,21,7,bold,WH);
  T('Служба заботы о клиентах',M,13,5,reg,WH);T(CB_PHONE_CARE,M,5,7,bold,WH);
  page.drawLine({start:{x:ox+c2-5,y:oy+6},end:{x:ox+c2-5,y:oy+34},thickness:0.6,color:WH});
  T('Instagram:',c2,21,5,reg,WH);T('jyldam_logistics',c2,13,6.8,bold,WH);
  page.drawLine({start:{x:ox+c3-5,y:oy+6},end:{x:ox+c3-5,y:oy+34},thickness:0.6,color:WH});
  T('Пункт приёма посылок:',c3,29,5,reg,WH);
  const city=courierBlankCity(o);
  const drop=Object.keys(CB_DROPOFF).find(k=>city.includes(k));
  cbWrap(drop?CB_DROPOFF[drop]:'',bold,6.6,W-M-c3).slice(0,3).forEach((l,i)=>T(l,c3,20-i*8,6.6,bold,WH));
}

/* Добавляет бланки к готовому PDF накладных.
   thermal=true — в PDF по странице 100×150 на заказ (в том же порядке, что orders): бланк встаёт
   сразу за накладной своего заказа. thermal=false — A4: бланки идут после накладных, по два на лист.
   Заказы не из Алматы — без бланка; если бланк не собрался, накладные печатаются как были. */
async function withCourierBlanks(bytes,orders,thermal){
  const need=(orders||[]).filter(courierBlankNeeded);
  if(!bytes||!need.length)return bytes;
  try{
    await ensurePdfLib();
    const {PDFDocument}=PDFLib;
    const src=await PDFDocument.load(bytes);
    const out=await PDFDocument.create();
    const f=await cbEmbed(out);
    const pages=await out.copyPages(src,src.getPageIndices());
    if(thermal&&pages.length===orders.length){
      pages.forEach((p,i)=>{
        out.addPage(p);
        if(courierBlankNeeded(orders[i]))drawCourierBlank(out.addPage([LABEL_W,LABEL_H]),f,orders[i],0,0);
      });
    }else{
      pages.forEach(p=>out.addPage(p));
      if(thermal)need.forEach(o=>drawCourierBlank(out.addPage([LABEL_W,LABEL_H]),f,o,0,0));
      else{
        const A4W=595.28,A4H=841.89,gap=(A4W-2*LABEL_W)/3;
        for(let i=0;i<need.length;i+=2){
          const pg=out.addPage([A4W,A4H]);
          drawCourierBlank(pg,f,need[i],gap,A4H-gap-LABEL_H);
          if(need[i+1])drawCourierBlank(pg,f,need[i+1],gap*2+LABEL_W,A4H-gap-LABEL_H);
        }
      }
    }
    return await out.save();
  }catch(e){
    console.error('курьерский бланк',e);
    toast('Курьерский бланк не собрался — печатаю только накладную');
    return bytes;
  }
}

/* ТОЛЬКО БЛАНК JYLDAM И ТОЛЬКО ЗАКАЗАМ ИЗ ЧАТА (22.12.2026, слово владельца): курьерским заказам склада, где есть
   бланк (Алматы), накладная QP Express больше не печатается — только бланк Jyldam. И только заказам из чата
   (оформил ассистент WhatsApp, orders.ai_created): партнёр пишет на пакете лишь ID. На обычном заказе у партнёра
   свой бланк — ему не печатается ничего (отметка о печати всё равно ставится, заказ уходит из очереди).
   Склады без бланка Jyldam — накладная QP Express, как раньше. */
function cbChatOrder(o){return !!(o&&o.ai_created);}
async function courierBlanksOnly(orders,thermal){
  if(!orders||!orders.length)return null;
  try{
    await ensurePdfLib();
    const {PDFDocument}=PDFLib;
    const out=await PDFDocument.create();
    const f=await cbEmbed(out);
    if(thermal)orders.forEach(o=>drawCourierBlank(out.addPage([LABEL_W,LABEL_H]),f,o,0,0));
    else{
      const A4W=595.28,A4H=841.89,gap=(A4W-2*LABEL_W)/3;
      for(let i=0;i<orders.length;i+=2){
        const pg=out.addPage([A4W,A4H]);
        drawCourierBlank(pg,f,orders[i],gap,A4H-gap-LABEL_H);
        if(orders[i+1])drawCourierBlank(pg,f,orders[i+1],gap*2+LABEL_W,A4H-gap-LABEL_H);
      }
    }
    return await out.save();
  }catch(e){console.error('курьерский бланк',e);return null;}
}
async function cbPdfConcat(a,b){
  if(!a)return b;if(!b)return a;
  await ensurePdfLib();
  const {PDFDocument}=PDFLib;
  const out=await PDFDocument.create();
  for(const bytes of [a,b]){const src=await PDFDocument.load(bytes);(await out.copyPages(src,src.getPageIndices())).forEach(p=>out.addPage(p));}
  return await out.save();
}
/* Что печатать курьерским заказам: {bytes, fail}. qpBuild(orders) собирает накладные QP Express (только для
   складов без бланка Jyldam). bytes=null и fail=false — печатать нечего (обычные заказы Алматы). */
async function courierPrintBytes(claimed,thermal,qpBuild){
  const qp=(claimed||[]).filter(o=>!courierBlankNeeded(o));
  const bl=(claimed||[]).filter(o=>courierBlankNeeded(o)&&cbChatOrder(o));
  let bytes=null;
  if(qp.length){bytes=await qpBuild(qp);if(!bytes)return {bytes:null,fail:true};}
  if(bl.length){
    const b=await courierBlanksOnly(bl,thermal);
    if(!b){if(!bytes)return {bytes:null,fail:true};toast('Курьерский бланк не собрался — печатаю только накладные');}
    else bytes=await cbPdfConcat(bytes,b);
  }
  return {bytes,fail:false};
}
