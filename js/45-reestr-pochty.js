/* ===================== РЕЕСТР КАЗПОЧТЫ ПО ИП (05.12.2026) =====================
   Просьба владельца после разбора панели KET: «делай реестр Казпочты по ИП».

   ЗАЧЕМ. Казпочта заводит у себя посылку (получатель, адрес, индекс, вес, суммы) ПРИ ПРИЁМЕ, по
   файлу-реестру. Раньше этот файл формировал только KET: заказ не попал в KET — его нет в реестре —
   почта не может выдать посылку. Теперь тот же файл делает CRM: «Заказы» и «CPA трафик» →
   «⚙ Действие» → «Реестр Казпочты по ИП».

   ЧТО ПОЛУЧАЕТСЯ. Отмеченные ПОЧТОВЫЕ заказы с трек-номером раскладываются по «ИП для Почты»
   (orders.post_ip_id / inbound_orders.post_ip_id); на каждый ИП — свой файл .xls в формате почты:
   шапка (направление, вид и категория РПО, отправитель «<приставка> (<ИП>)», договор, контрагент,
   БИН, регион, индекс ОПС приёма, всего РПО), строка заголовков и заказы. Книгу собирает тот же
   barRegistryWorkbook (js/11), что и реестр Барахолки, — формат у них один и расходиться не должен.

   ЧТО В ФАЙЛ НЕ ПОПАДАЕТ — и об этом сказано в окне ДО выгрузки: курьерские заказы, заказы без
   трека и заказы без ИП (отправитель в шапке — обязательное поле; ИП ставится там же, в «Действии»).
   Заказ без индекса или веса в файл идёт, но посчитан в предупреждении.

   Номер и дата договора в шапке — из карточки ИП, когда договор у него свой (kpRegContract).

   СВЕРЕНО С ЖИВЫМ РЕЕСТРОМ KET (файл «…_ALL.xls» от 05.12.2026, 60 посылок Барахолки): шапка совпала
   строка в строку; категория РПО там 4 (все 60 заказов с суммой); колонок 11, последняя — «Менеджер»; строки «итог» нет.
   Единственное намеренное отличие: KET пишет в «Телефон» только последние 4 цифры, мы — номер целиком.

   КАТЕГОРИЯ РПО — ПО СУММЕ ЗАКАЗА, двумя отдельными файлами на ИП: 4 — с наложенным платежом, 3 — «по нулю»
   (kpRegSplit). Индекс ОПС места приёма задаётся в окне и запоминается у сотрудника (userPref 'kpRegHead'). */

// отправитель в шапке — как на бланке и как в KET: «ТОО QP Service (ИП Жадыра)»
function kpRegSender(ip,common){
  const pref=String((ip&&ip.label_prefix)||'').trim()||String((common&&common.sender)||'').replace(/\s*\(.*\)\s*$/,'').trim()||'ТОО QP Service';
  const nm=String((ip&&ip.name)||'').trim();
  return nm?`${pref} (${nm})`:pref;
}
/* Договор в шапке — из карточки ИП, если он там свой. В «ИП для Почты» договор записан строкой, как в KET:
   «Договор № 10001616-2019-6124 22.11.2019 г». Не разобрался или совпал с общим — шапка общая (BAR_REG).
   Контрагент и БИН в карточке ИП не хранятся — они в шапке всегда общие. */
function kpRegContract(ip){
  const m=String((ip&&ip.contract)||'').match(/(\d{6,}-\d{4}-\d+)(?:\s+(\d{2}\.\d{2}\.)(\d{4}|\d{2})(?!\d))?/);
  if(!m||m[1]===BAR_REG.dea)return null;
  return {dea:m[1],deaDate:m[2]?m[2]+(m[3].length===2?'20'+m[3]:m[3]):''};
}
/* РЕКВИЗИТЫ ИП ДЛЯ ПОЧТЫ — блок в конце реестра (просьба владельца 07.12.2026: «добавляй, для почтовых заказов»).
   Набор полей — тот же, что у сервиса реквизитов Казпочты (BankInfo): имя, ИИН, ИИК, банк, БИК, КБе, код
   отправителя, договор, адрес, индекс, телефон. Берётся из карточки ИП («Настройки» → «ИП для Почты»);
   пустые поля в реестр не идут, а окно называет, чего у ИП не хватает. КБе: из карточки, а без него 19. */
const KP_REG_BANK_NEED=[['inn','ИИН'],['iik','ИИК'],['bank_name','банк'],['bik','БИК']];
function kpRegBank(ip){
  if(!ip)return [];
  const t=v=>String(v==null?'':v).trim();
  const dea=(t(ip.contract).match(/\d{5,}-\d{4}-\d+/)||[''])[0]||t(ip.contract);
  return [['Наименование',t(ip.name)],['ИИН',t(ip.inn).replace(/\s/g,'')],['ИИК',t(ip.iik).replace(/\s/g,'')],['Банк',t(ip.bank_name)],
    ['БИК',t(ip.bik)],['КБе',t(ip.kbe)||'19'],['Код отправителя',t(ip.payment_code)],['Номер договора',dea],
    ['Адрес отправителя',t(ip.from_addr)],['Индекс отправителя',t(ip.index_code)],['Телефон',t(ip.support_phone)]].filter(x=>x[1]);
}
function kpRegBankMissing(ip){return KP_REG_BANK_NEED.filter(([k])=>!String((ip&&ip[k])==null?'':ip[k]).trim()).map(x=>x[1]);}
// ИП по строке отправителя из шапки: «ТОО QP Service (ИП Бэтмен)» → карточка «ИП Бэтмен»
function kpRegBankBySender(sender){
  const m=String(sender||'').match(/\(([^)]+)\)\s*$/);if(!m)return null;
  const key=v=>String(v||'').toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ').trim();
  const ip=(S.post_ips||[]).find(x=>key(x.name)===key(m[1]));
  return ip?kpRegBank(ip):null;
}
/* КОЛОНКА «МЕНЕДЖЕР» — номер аккаунта KET, под которым заказ числится (в живом реестре KET она есть:
   у Барахолки 19987924). «Заказы»: аккаунт, под которым заказ уходит в KET (ketAccountForOrder);
   «CPA трафик»: номер партнёра у KET из самого заказа (raw.staff_id, дочитывается в inbKpRegistry). */
const KP_REG_MGR={astana:'55048143',almaty:'75747498',baraholka:'19987924'};
// строки заказов «Заказов» → общий вид строки реестра
function kpRegFromOrders(rows){
  const out={ok:[],courier:0,noTrack:0};
  rows.forEach(o=>{
    if(!o.delivery_id||isCourierDelivery(o.delivery_id)){out.courier++;return;}
    if(!String(o.track||'').trim()){out.noTrack++;return;}
    out.ok.push({id:o.id,code:o.code,ipId:o.post_ip_id||'',client:o.client||'',index:String(o.index||''),address:o.address||'',
      track:String(o.track||'').trim(),weight:parseWeight(o.weight)||'',sum:Number(orderSum(o))||'',phone:o.phone||'',
      mgr:(typeof ketAccountForOrder==='function'&&KP_REG_MGR[ketAccountForOrder(o)])||'',_o:o});
  });
  return out;
}
// заказы «CPA трафика»: трек — kz_code, сумма — «Сумма итого» (inbTotalSum: её платит получатель), вес — по товарам
function kpRegFromInbound(rows){
  const out={ok:[],courier:0,noTrack:0};
  rows.forEach(o=>{
    if(inboundDeliveryType(o)!=='mail'){out.courier++;return;}
    if(!String(o.kz_code||'').trim()){out.noTrack++;return;}
    const w=typeof inbWeightKg==='function'?inbWeightKg(o):'';
    out.ok.push({id:o.id,code:o.code||o.external_id,ipId:o.post_ip_id||'',client:o.client||'',index:String(o.index||''),address:o.address||'',
      track:String(o.kz_code||'').trim(),weight:w||'',sum:inbTotalSum(o)||'',phone:o.phone||'',
      // номер клиента CPA целиком — только администратору; остальным последние 4 цифры, как в реестре самого KET
      phoneText:((typeof isAdmin==='function'&&isAdmin())||(typeof inbPhoneOpenFor==='function'&&inbPhoneOpenFor(o)))?null:String(o.phone||'').replace(/\D/g,'').slice(-4),mgr:String(o._kpStaff||''),_o:o});
  });
  return out;
}
/* КАТЕГОРИЯ РПО ЗАВИСИТ ОТ СУММЫ, И ЭТО РАЗНЫЕ РЕЕСТРЫ (правило владельца 05.12.2026):
   4 — с наложенным платежом (сумма заказа больше нуля), 3 — заказ идёт «по нулю».
   Поэтому заказы одного ИП делятся на два файла, а категорию человек не выбирает. */
function kpRegSplit(rows){
  return {paid:rows.filter(r=>Number(r.sum)>0),zero:rows.filter(r=>!(Number(r.sum)>0))};
}
function kpRegFileName(ipName,ctg,n,tm){
  const safe=String(ipName||'ИП').replace(/[\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim();
  return `Реестр_Казпочта_${safe}_кат${ctg}_${localToday()}_${tm?tm+'_':''}${n}.xls`;
}
/* ИМЕНА ФАЙЛОВ В АРХИВАХ НЕ ПОВТОРЯЮТСЯ (08.12.2026). Excel не открывает одновременно две книги с одинаковым
   именем, даже из разных папок: выгрузили реестр курьерской доставки по двум городам — в обеих папках лежал
   «Реестр_товара_<дата>.xls», и второй файл не открывался. Поэтому в имени каждого файла стоит время выгрузки
   с секундами (kpTime), а папка и архив названы датой и тем же временем (kpStamp). */
function kpTime(){return new Date().toTimeString().slice(0,8).replace(/:/g,'-');}
function kpStamp(tm){return localToday()+'_'+(tm||kpTime());}

/* ===================== ОДИН АРХИВ: РЕЕСТРЫ + УПАКОВОЧНЫЙ ЛИСТ + БЛАНКИ (08.12.2026) =====================
   Просьба владельца: «чтобы всё скачивалось в папке одной и внутри все реестры, а не вразброс», в Excel —
   шрифт 10, высота строки 13, альбомная ориентация, «ширина 1, высота 6» (вписать в 1 страницу по ширине
   и 6 по высоте); по той же кнопке — общий реестр товара (упаковочный лист) и почтовые бланки.

   ПАПКУ БРАУЗЕР СОЗДАТЬ НЕ МОЖЕТ — скачивается один архив .zip, внутри папка со всеми файлами
   (на Mac он распаковывается в папку сам или двойным нажатием).

   ОФОРМЛЕНИЕ .XLS. Библиотека SheetJS пишет в .xls только значения: ни шрифта, ни высоты строк, ни
   параметров страницы она не умеет. Поэтому готовый файл правится на уровне записей BIFF8 (xlsPrintBytes):
   в записи шрифта меняется размер, в лист дописываются «высота строки по умолчанию», «вписать в страницы»
   и запись параметров страницы. Формат остаётся настоящим .xls — тем же, что был. Любой сбой правки —
   отдаём файл как раньше, без оформления. */
function xlsPrintBytes(wb,opt){
  const o=Object.assign({font:10,rowH:13,landscape:true,fitW:1,fitH:6},opt||{});
  const raw=new Uint8Array(XLSX.write(wb,{bookType:'biff8',type:'array'}));
  try{
    const cfb=XLSX.CFB.read(raw,{type:'array'});
    const e=XLSX.CFB.find(cfb,'Workbook')||XLSX.CFB.find(cfb,'/Workbook');
    if(!e||!e.content)return raw;
    const d=e.content instanceof Uint8Array?e.content:new Uint8Array(e.content);
    const rec=(id,b)=>{const r=new Uint8Array(4+b.length);r[0]=id&255;r[1]=id>>8;r[2]=b.length&255;r[3]=b.length>>8;r.set(b,4);return r;};
    const tw=Math.round(o.font*20),rh=Math.round(o.rowH*20),fit=o.fitW>0||o.fitH>0;
    // SETUP: бумага A4, масштаб 100, вписать в fitW × fitH страниц, ориентация (бит 1 = книжная)
    const sb_=new DataView(new ArrayBuffer(34));
    sb_.setUint16(0,9,true);sb_.setUint16(2,100,true);sb_.setInt16(4,1,true);
    sb_.setUint16(6,o.fitW||0,true);sb_.setUint16(8,o.fitH||0,true);
    sb_.setUint16(10,o.landscape?0x0000:0x0002,true);
    sb_.setUint16(12,600,true);sb_.setUint16(14,600,true);
    sb_.setFloat64(16,0.3,true);sb_.setFloat64(24,0.3,true);sb_.setUint16(32,1,true);
    const setup=new Uint8Array(sb_.buffer);
    const out=[],bofAt=[],bsAt=[];let p=0,len=0,bof=0,sheet=false,fonts=0,rows=0,setups=0,pos=0,gotRow=false,gotSetup=false;
    const push=r=>{out.push(r);pos+=r.length;};
    while(p+4<=d.length){
      const id=d[p]|(d[p+1]<<8);len=d[p+2]|(d[p+3]<<8);
      const r=d.slice(p,p+4+len);p+=4+len;
      if(id===0x0809){bof++;sheet=bof>1;gotRow=false;gotSetup=false;if(sheet)bofAt.push(pos);}
      if(id===0x0031&&len>=2){r[4]=tw&255;r[5]=tw>>8;fonts++;}          // FONT: высота шрифта в твипах
      if(id===0x0085)bsAt.push(out.length);                                // BOUNDSHEET — поправим смещение листа
      if(sheet&&(id===0x0225||id===0x0081||id===0x00A1))continue;          // свои записи поставим сами
      push(r);
      if(sheet&&id===0x0080&&!gotRow){                                     // после GUTS
        push(rec(0x0225,[1,0,rh&255,rh>>8]));                              // DEFAULTROWHEIGHT, «высота задана»
        push(rec(0x0081,[0xC1,fit?0x05:0x04]));                            // WSBOOL: «вписать в страницы»
        gotRow=true;rows++;
      }
      if(sheet&&id===0x0084&&!gotSetup){push(rec(0x00A1,setup));gotSetup=true;setups++;}   // после VCENTER
    }
    if(!fonts||!rows||!setups||rows!==bofAt.length||setups!==bofAt.length)return raw;
    // листы сдвинулись — в BOUNDSHEET первые 4 байта данных хранят смещение начала листа
    if(bsAt.length!==bofAt.length)return raw;
    bsAt.forEach((ix,i)=>{new DataView(out[ix].buffer).setUint32(4,bofAt[i],true);});
    const nd=new Uint8Array(pos);let q=0;out.forEach(r=>{nd.set(r,q);q+=r.length;});
    e.content=nd;e.size=nd.length;
    const res=XLSX.CFB.write(cfb,{type:'array'});
    const u=res instanceof Uint8Array?res:new Uint8Array(res);
    return u.length>512?u:raw;
  }catch(err){console.warn('xls: оформление не применилось, файл отдан как есть',err);return raw;}
}
/* АРХИВ .ZIP БЕЗ СЖАТИЯ — свой, на сорок строк: имена файлов русские (флаг UTF-8), а сторонней библиотеки
   ради одной кнопки грузить незачем. files: [{name, data: Uint8Array}] → Uint8Array. */
let _kpCrcT=null;
function kpCrc32(u){
  if(!_kpCrcT){_kpCrcT=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;_kpCrcT[n]=c>>>0;}}
  let c=0xFFFFFFFF;for(let i=0;i<u.length;i++)c=_kpCrcT[(c^u[i])&255]^(c>>>8);
  return (c^0xFFFFFFFF)>>>0;
}
function kpZipStore(files){
  const enc=new TextEncoder(),parts=[],cen=[];let off=0;
  const t=new Date(),dt=((t.getHours()<<11)|(t.getMinutes()<<5)|(t.getSeconds()>>1))&0xFFFF,
    dd=(((t.getFullYear()-1980)<<9)|((t.getMonth()+1)<<5)|t.getDate())&0xFFFF;
  files.forEach(f=>{
    const nm=enc.encode(f.name),data=f.data instanceof Uint8Array?f.data:new Uint8Array(f.data),crc=kpCrc32(data);
    const lh=new DataView(new ArrayBuffer(30));
    lh.setUint32(0,0x04034b50,true);lh.setUint16(4,20,true);lh.setUint16(6,0x0800,true);lh.setUint16(8,0,true);
    lh.setUint16(10,dt,true);lh.setUint16(12,dd,true);lh.setUint32(14,crc,true);lh.setUint32(18,data.length,true);
    lh.setUint32(22,data.length,true);lh.setUint16(26,nm.length,true);lh.setUint16(28,0,true);
    parts.push(new Uint8Array(lh.buffer),nm,data);
    const ch=new DataView(new ArrayBuffer(46));
    ch.setUint32(0,0x02014b50,true);ch.setUint16(4,20,true);ch.setUint16(6,20,true);ch.setUint16(8,0x0800,true);ch.setUint16(10,0,true);
    ch.setUint16(12,dt,true);ch.setUint16(14,dd,true);ch.setUint32(16,crc,true);ch.setUint32(20,data.length,true);
    ch.setUint32(24,data.length,true);ch.setUint16(28,nm.length,true);ch.setUint32(42,off,true);
    cen.push(new Uint8Array(ch.buffer),nm);
    off+=30+nm.length+data.length;
  });
  const cenLen=cen.reduce((a,x)=>a+x.length,0);
  const eo=new DataView(new ArrayBuffer(22));
  eo.setUint32(0,0x06054b50,true);eo.setUint16(8,files.length,true);eo.setUint16(10,files.length,true);
  eo.setUint32(12,cenLen,true);eo.setUint32(16,off,true);
  const all=[...parts,...cen,new Uint8Array(eo.buffer)];
  const res=new Uint8Array(all.reduce((a,x)=>a+x.length,0));let q=0;all.forEach(x=>{res.set(x,q);q+=x.length;});
  return res;
}
function kpSafeName(v){return String(v||'').replace(/[\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim()||'ИП';}
function kpDownloadBytes(bytes,name,type){
  const url=URL.createObjectURL(new Blob([bytes],{type:type||'application/octet-stream'}));
  const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
/* УПАКОВОЧНЫЙ ЛИСТ — ОБЩИЙ РЕЕСТР ТОВАРА по всем заказам, которые идут в реестры: партнёр, товар, сколько
   штук и в скольких заказах; под каждым партнёром «Итого», в конце «ВСЕГО». Образец — упаковочный лист KET.
   Fullfilment: состав заказа (товар склада, у непривязанной позиции — тех. название), партнёр — магазин заказа.
   Jyldam: состав есть не у всех заказов — тогда строка «посылка (состав не указан)», партнёр — отправитель. */
function kpPackWorkbook(src,rows,opt){
  // opt.cityOf — несколько городов в одной выгрузке: товар идёт по городам в алфавитном порядке (10.12.2026)
  const cityOf=opt&&typeof opt.cityOf==='function'?opt.cityOf:null;
  const byCity=new Map();
  const L=typeof _inboundLookups!=='undefined'&&_inboundLookups?_inboundLookups.productById:null;
  const prod=id=>id?(L?L.get(id):(S.products||[]).find(x=>x.id===id)):null;
  const by=new Map();let orders=0;
  const add=(shop,name,qty,oid,city)=>{
    shop=String(shop||'').trim()||'Партнёр не определён';
    if(cityOf){const ck=String(city||'').trim()||'Город не указан';
      const cg=byCity.get(ck)||new Map();byCity.set(ck,cg);
      const k=shop+'\u0001'+name,x=cg.get(k)||{shop,name,qty:0};x.qty+=qty;cg.set(k,x);}
    const g=by.get(shop)||{orders:new Set(),goods:new Map()};by.set(shop,g);g.orders.add(oid);
    const x=g.goods.get(name)||{qty:0,orders:new Set()};x.qty+=qty;x.orders.add(oid);g.goods.set(name,x);
  };
  rows.forEach(r=>{
    const o=r._o;if(!o)return;orders++;
    if(src==='cpa'){
      const items=typeof inboundItemsFor==='function'?inboundItemsFor(o.id):[];
      const shop=typeof inboundOrderShopLabel==='function'?inboundOrderShopLabel(o):'';
      const cty=cityOf?cityOf(o):'';
      if(!items.length)add(shop,String(o.offer||'').trim()||'товар не указан',1,o.id,cty);
      items.forEach(it=>{const p=prod(it.product_id);add(shop,(p&&p.name)||it.ket_sku||'?',+it.qty||1,o.id,cty);});
    }else{
      const lines=typeof orderGoodsLines==='function'?orderGoodsLines(o):[];
      const shop=o.sender||((S.partners||[]).find(x=>x.id===o.partner_id)||{}).name||'';
      const cty=cityOf?cityOf(o):'';
      if(!lines.length)add(shop,'посылка (состав не указан)',1,o.id,cty);
      lines.forEach(it=>add(shop,it.name,parseInt(it.qty,10)||1,o.id,cty));
    }
  });
  const d=localToday().split('-').reverse().join('-');
  // колонки «Заказов» нет (просьба владельца 08.12.2026) — только партнёр, товар и количество
  const aoa=[['Упаковочный лист — общий реестр товара'],['Дата скачивания',d],['Заказов',String(orders)],[]];
  let total=0;
  if(cityOf&&byCity.size>1){
    aoa.push(['Город','Партнёр','Товар','Кол-во']);
    [...byCity.keys()].sort((a,b)=>a.localeCompare(b,'ru',{sensitivity:'base'})).forEach(city=>{
      let sum=0;
      [...byCity.get(city).values()].sort((a,b)=>a.shop.localeCompare(b.shop,'ru')||b.qty-a.qty||a.name.localeCompare(b.name,'ru'))
        .forEach(x=>{aoa.push([city,x.shop,x.name,x.qty]);sum+=x.qty;});
      aoa.push([city,'','Итого по городу:',sum]);aoa.push([]);total+=sum;
    });
    aoa.push(['ВСЕ','','Итого:',total]);
    const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(aoa);
    if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(aoa.slice(1),8,60);
    XLSX.utils.book_append_sheet(wb,ws,'Упаковочный лист');
    return {wb,partners:by.size,total,orders};
  }
  aoa.push(['Партнёр','Товар','Кол-во']);
  [...by.keys()].sort((a,b)=>a.localeCompare(b,'ru')).forEach(shop=>{
    const g=by.get(shop);let sum=0;
    [...g.goods.entries()].sort((a,b)=>b[1].qty-a[1].qty||a[0].localeCompare(b[0],'ru')).forEach(([name,x])=>{aoa.push([shop,name,x.qty]);sum+=x.qty;});
    aoa.push([shop,'Итого:',sum]);aoa.push([]);total+=sum;
  });
  aoa.push(['ВСЕ','Итого:',total]);
  const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(aoa);
  if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(aoa.slice(1),8,60);
  XLSX.utils.book_append_sheet(wb,ws,'Упаковочный лист');
  return {wb,partners:by.size,total,orders};
}
// почтовые бланки (форма 5) по заказам реестра — теми же функциями, что кнопки печати; null — не собрались
async function kpLabelsPdf(src,rows){
  const list=rows.map(r=>r._o).filter(Boolean);
  if(!list.length||typeof generateMailLabelsPdf!=='function')return null;
  const items=src==='cpa'?(typeof inboundMailLabelItems==='function'?inboundMailLabelItems(list):null):mailLabelItems(list);
  if(!items)return null;
  try{const b=await generateMailLabelsPdf(items);return b?(b instanceof Uint8Array?b:new Uint8Array(b)):null;}
  catch(e){console.warn('бланки не собрались',e);return null;}
}
/* src: 'orders' | 'cpa'. rows — отмеченные заказы раздела. */
/* УЖЕ УШЛИ НА ПОЧТУ (21.12.2026, просьба владельца). Посылки отправили раньше, а склад нажал «Принять»
   позже — и заказы, уже сданные почте по прошлому реестру, попали во второй. Теперь при скачивании
   архива заказам ставится отметка kp_reg_at (db/203), а в следующий реестр по умолчанию НЕ берутся:
   · заказы с этой отметкой — «были в реестре <дата>»;
   · заказы, которые почта по отслеживанию уже видит (статус почты есть и он не «Зарегистрирован»):
     так ловятся и те, что ушли до появления отметки.
   Включить их всё же можно кнопкой в окне. Читаем из базы, а не из памяти вкладки. */
async function kpRegAlready(src,ids){
  const out=new Map(),cpa=src==='cpa';
  for(let i=0;i<ids.length;i+=200){
    const {data,error}=await sb.from(cpa?'inbound_orders':'orders').select(cpa?'id,kp_reg_at,post_status':'id,kp_reg_at,kz_status').in('id',ids.slice(i,i+200));
    if(error)throw error;
    (data||[]).forEach(x=>{
      const st=String((cpa?x.post_status:x.kz_status)||'').trim();
      if(x.kp_reg_at)out.set(x.id,{reg:x.kp_reg_at});
      else if(st&&!/^(зарегистрирован|500)$/i.test(st))out.set(x.id,{post:st});
    });
  }
  return out;
}
async function kpRegMark(src,ids){
  const stamp={kp_reg_at:new Date().toISOString(),kp_reg_by:(S.me&&(S.me.full_name||S.me.email))||null};
  let bad=0;
  for(let i=0;i<ids.length;i+=200){
    const part=ids.slice(i,i+200);
    const {error}=await sb.from(src==='cpa'?'inbound_orders':'orders').update(stamp).in('id',part);
    if(error){bad+=part.length;console.warn('реестр: отметка не поставлена',error);}
  }
  return bad;
}
async function kpRegOpen(src,rows,opts){
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё загружается — нажмите ещё раз через пару секунд');return;}
  if(!rows||!rows.length){toast('Сначала отметьте заказы галочками');return;}
  const pack=src==='cpa'?kpRegFromInbound(rows):kpRegFromOrders(rows);
  if(typeof kpFillAddr==='function')await kpFillAddr(pack.ok);   // пустой адрес — адрес отделения по индексу, как в карточке
  const withDone=!!(opts&&opts.withDone);
  let already=new Map();
  try{already=await kpRegAlready(src,pack.ok.map(r=>r.id));}
  catch(e){toast('Не удалось проверить, какие заказы уже были в реестре: '+dbErrText(e),7000);}
  const skipped=[];
  if(!withDone&&already.size){const keep=[];pack.ok.forEach(r=>(already.has(r.id)?skipped:keep).push(r));pack.ok=keep;}
  const ips=S.post_ips||[];
  const groups=new Map();           // id ИП → строки
  let noIp=0;
  pack.ok.forEach(r=>{
    const ip=r.ipId&&ips.find(x=>x.id===r.ipId);
    if(!ip){noIp++;return;}
    if(!groups.has(ip.id))groups.set(ip.id,{ip,rows:[]});
    groups.get(ip.id).rows.push(r);
  });
  const list=[...groups.values()].sort((a,b)=>String(a.ip.name||'').localeCompare(String(b.ip.name||''),'ru'));
  list.forEach(g=>Object.assign(g,kpRegSplit(g.rows)));
  const filesN=list.reduce((a,g)=>a+(g.paid.length?1:0)+(g.zero.length?1:0),0);
  const saved=(typeof userPref==='function'&&userPref('kpRegHead'))||{};
  const ops0=String(saved.ops||BAR_REG.ops);
  const n=v=>Number(v||0).toLocaleString('ru-RU');
  const warn=[];
  if(pack.courier)warn.push(`курьерских и без типа доставки — <b>${pack.courier}</b>: в реестр почты не идут`);
  if(pack.noTrack)warn.push(`без трек-номера — <b>${pack.noTrack}</b>: сначала присвойте трек`);
  if(noIp)warn.push(`без ИП — <b>${noIp}</b>: сначала «Действие» → «Присвоить ИП»`);
  if(skipped.length){
    const reg=skipped.filter(r=>already.get(r.id).reg),post=skipped.length-reg.length;
    const last=reg.map(r=>String(already.get(r.id).reg)).sort().pop();
    warn.push(`уже ушли на почту — <b>${skipped.length}</b>`+[reg.length?`были в реестре${last?' (последний '+esc(fmtDateTime(last))+')':''} — ${reg.length}`:'',
      post?`почта их уже видит по отслеживанию — ${post}`:''].filter(Boolean).map(x=>'; '+x).join('')
      +` <button type="button" class="link-btn" id="kprWithDone">всё равно включить</button>`);
  }
  // реквизиты ИП идут блоком в конце реестра; чего в карточке ИП нет — в реестр не попадёт
  const body=list.length?`
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>ИП (отправитель)</th><th>Категория 4 · с наложенным платежом</th><th>Категория 3 · по нулю</th><th>Сумма, ₸</th><th>Без веса</th><th>Без индекса</th></tr></thead><tbody>
      ${list.map(g=>{const s=g.paid.reduce((a,r)=>a+(Number(r.sum)||0),0),nw=g.rows.filter(r=>!r.weight).length,ni=g.rows.filter(r=>!/^\d{6}$/.test(r.index)).length;
        const own=kpRegContract(g.ip);
        return `<tr><td data-label="ИП"><b>${esc(g.ip.name||'—')}</b>${own?`<div class="hint" style="font-size:12px">свой договор: ${esc(own.dea)}</div>`:''}</td>
          <td data-label="Категория 4">${g.paid.length||'—'}</td><td data-label="Категория 3">${g.zero.length||'—'}</td><td data-label="Сумма">${n(s)}</td>
          <td data-label="Без веса">${nw?`<span style="color:var(--rust)">${nw}</span>`:'0'}</td><td data-label="Без индекса">${ni?`<span style="color:var(--rust)">${ni}</span>`:'0'}</td></tr>`;}).join('')}
    </tbody></table></div>
    <div class="field" style="margin-top:14px;max-width:320px"><label>Индекс ОПС места приёма</label><input id="kpr_ops" inputmode="numeric" maxlength="6" value="${esc(ops0)}">
      <span class="hint">Отделение почты, которое принимает посылки по этому реестру.</span></div>
    <div class="hint" style="margin-top:6px">Заказы с суммой идут в реестр категории 4 (наложенный платёж), заказы «по нулю» — отдельным реестром категории 3. Реестров: <b>${filesN}</b>.</div>
    <div class="hint" style="margin-top:6px"><b>Скачается один архив</b> — внутри папка: реестры по ИП, почтовые бланки (PDF на каждый ИП) и упаковочный лист — общий реестр товара с количеством и партнёром. Листы Excel оформлены для печати: шрифт 10, высота строки 13, альбомная ориентация, 1 страница в ширину и до 6 в высоту.</div>`
    :`<div class="empty" style="padding:18px"><div class="big">В реестр нечего выгружать</div>Среди отмеченных нет почтовых заказов с трек-номером и выбранным ИП.</div>`;
  const ovReg=showModal('Реестр Казпочты по ИП',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 10px">Отмечено заказов: <b>${rows.length}</b>, в реестр идёт: <b>${list.reduce((a,g)=>a+g.rows.length,0)}</b>.</p>
    ${warn.length?`<div class="hint" style="border-left:3px solid var(--rust);padding:8px 10px;margin:0 0 12px;background:#fdf3f1">Не попадут в реестр:<br>${warn.map(w=>'• '+w).join('<br>')}</div>`:''}
    ${withDone&&already.size?`<div class="hint" style="margin:0 0 12px">Включены и заказы, которые уже ушли на почту: <b>${pack.ok.filter(r=>already.has(r.id)).length}</b>.</div>`:''}
    ${body}`,
    list.length?async()=>{
      const ops=String($('kpr_ops').value||'').replace(/\D/g,'');
      if(ops.length!==6){toast('Индекс ОПС — шесть цифр');return false;}
      if(typeof userPrefSet==='function')userPrefSet('kpRegHead',{ops});
      let common=null;
      try{common=typeof loadMailLabelSettings==='function'?await loadMailLabelSettings():null;}catch(e){common=null;}
      let files=0,total=0;
      const out=[],zip=[],warns=[];
      const tm=kpTime(),stamp=kpStamp(tm);
      const dir=`Почта_${stamp}/`;
      toast('Собираем реестры, бланки и упаковочный лист…',30000);
      for(const g of list){
        for(const [ctg,part] of [[4,g.paid],[3,g.zero]]){
          if(!part.length)continue;
          const wb=barRegistryWorkbook(part,{noTotal:true,reg:Object.assign({ctg,ops,sender:kpRegSender(g.ip,common)},kpRegContract(g.ip)||{}),
            // в реестре «по нулю» обе суммы — ноль: получатель на почте ничего не платит
            map:r=>({client:r.client,index:r.index,address:r.address,track:r.track,weight:r.weight,sum:ctg===4?r.sum:0,phone:r.phone,phoneText:r.phoneText,manager:r.mgr||''})});
          zip.push({name:dir+kpRegFileName(g.ip.name,ctg,part.length,tm),data:xlsPrintBytes(wb)});
          files++;total+=part.length;out.push({ip:g.ip.name,ctg,n:part.length});
        }
        // бланки — в том же порядке, что строки реестров этого ИП: сначала с наложенным платежом, затем «по нулю»
        const lrows=[...g.paid,...g.zero];
        const pdf=await kpLabelsPdf(src,lrows);
        if(pdf)zip.push({name:`${dir}Бланки_${kpSafeName(g.ip.name)}_${tm}_${lrows.length}.pdf`,data:pdf});
        else warns.push(`бланки «${g.ip.name}» не собрались`);
      }
      let pack=null;
      try{
        pack=kpPackWorkbook(src,list.reduce((a,g)=>a.concat(g.rows),[]));
        zip.push({name:`${dir}Упаковочный_лист_${stamp}.xls`,data:xlsPrintBytes(pack.wb)});
      }catch(e){console.warn('упаковочный лист не собрался',e);warns.push('упаковочный лист не собрался');}
      kpDownloadBytes(kpZipStore(zip),`Почта_${stamp}.zip`,'application/zip');
      const markBad=await kpRegMark(src,list.reduce((a,g)=>a.concat(g.rows.map(r=>r.id)),[]));
      if(markBad)warns.push(`отметка «был в реестре» не поставлена у ${markBad} заказов`);
      logAction('export',src==='cpa'?'inbound_orders':'orders',{entity_label:`Реестр Казпочты по ИП: реестров ${files}, заказов ${total}`,
        meta:{files,total,ops,ips:out,zip:zip.length,pack:pack?{partners:pack.partners,qty:pack.total}:null}});
      toast(`Архив скачан: реестров ${files}, заказов ${total}, файлов в папке ${zip.length}`+(warns.length?' · '+warns.join('; '):''),warns.length?9000:5000);
      return true;
    }:null,list.length?{mid:true,saveLabel:'Скачать архив'}:{mid:true,readonly:true});
  const wd=ovReg&&ovReg.querySelector('#kprWithDone');
  if(wd)wd.onclick=()=>{const x=ovReg.querySelector('.x');if(x)x.click();kpRegOpen(src,rows,{withDone:true});};
}
// «Заказы»: отмеченные галочками заказы текущего списка
function ordersKpRegistry(){kpRegOpen('orders',ketSelRows());}
// «CPA трафик»: отмеченные могут быть на других страницах — дочитываем их и состав (вес считается по товарам)
async function inbKpRegistry(){
  if(!inbSelected.size){toast('Сначала отметьте заказы галочками');return;}
  let rows=[];
  try{rows=await inbSelectedRows();if(typeof inbEnsureItems==='function')await inbEnsureItems(rows);}
  catch(e){toast('Не удалось прочитать отмеченные заказы: '+dbErrText(e),6000);return;}
  // номер партнёра у KET для колонки «Менеджер»; не прочитался — колонка останется пустой, реестр всё равно соберётся
  try{
    const ids=rows.map(o=>o.id),st=new Map();
    for(let i=0;i<ids.length;i+=200){
      const {data,error}=await sb.from('inbound_orders').select('id,staff:raw->>staff_id').in('id',ids.slice(i,i+200));
      if(error)throw error;
      (data||[]).forEach(x=>st.set(x.id,x.staff||''));
    }
    rows.forEach(o=>{o._kpStaff=st.get(o.id)||'';});
  }catch(e){console.warn('реестр: номер менеджера KET не прочитан',e);}
  kpRegOpen('cpa',rows);
}

/* ===================== «ВЫГРУЗКА РЕЕСТРА КУРЬЕРСКОЙ ДОСТАВКИ» — Fullfilment (08.12.2026) =====================
   Просьба владельца: по заказам «Курьерская · Отправлен · На доставку · доставка завтра» он отправляет реестр на
   курьерскую доставку — нужна одна кнопка, которая отдаёт папку: накладные (QP Express, те же, что печатает
   «Накладные (курьер)»), реестр заказов и реестр товара «как у почты».
   · Берутся ОТМЕЧЕННЫЕ заказы, а без отметок — все по текущим фильтрам; в архив идут только курьерские.
   · Реестр заказов — пока ВСЕ колонки грида в порядке сотрудника (владелец после первой выгрузки скажет, что
     убрать) плюс «Адрес» и «Товар» с количеством: отдельной колонкой в гриде их нет, а без них реестр курьеру
     бесполезен. Телефона клиента в реестре нет — его нет и в гриде.
   · Порядок строк и накладных один: город доставки → курьер → как в списке.
   · Реестр товара — тот же упаковочный лист, что у почты (kpPackWorkbook): партнёр, товар, количество. */
const INB_CR_MAX=2000;
let _inbCrBusy=false;
function inbCourierRegWorkbook(list,cityOf){
  // Колонки — по списку владельца (08.12.2026, после первой выгрузки): внутренний ID, клиент, адрес, район города,
  // сумма итого, комментарий, товар. Остальные колонки грида в реестр не идут. Порядок — как у сотрудника в гриде.
  const keep={code:1,client:1,district:1,total:1,comment:1};
  const cols=inbColumnsInOrder().filter(c=>keep[c.key]&&typeof c.text==='function');
  const num=v=>{if(v===''||v==null)return '';const n=Number(String(v).replace(',','.'));return isNaN(n)?String(v):n;};
  const val=(c,o)=>{
    let v='';try{v=c.text(o);}catch(e){v='';}
    return c.key==='total'?num(v):String(v==null?'':v);
  };
  const goodsOf=o=>{const t=typeof inbGoodsText==='function'?inbGoodsText(o):'';return t||String(o.offer||'').trim();};
  // «Адрес» ставим сразу после «Клиента», «Товар» — в конец
  const ci=cols.findIndex(c=>c.key==='client');
  const head=['№'],get=[];
  // несколько городов — колонка «Город» сразу после номера (заказы уже идут по городам в алфавитном порядке)
  if(cityOf&&new Set(list.map(cityOf)).size>1){head.push('Город');get.push(o=>cityOf(o));}
  // курьер заказа — имя и номер (просьба владельца 10.12.2026); не назначен — пусто
  head.push('Курьер');get.push(o=>{const n=String(o.courier_no||'').trim();if(!n)return '';const nm=typeof inbCourierName==='function'?inbCourierName(n):'';return nm?nm+' (№ '+n+')':'№ '+n;});
  cols.forEach((c,i)=>{head.push(c.label);get.push(o=>val(c,o));
    if(i===ci){head.push('Адрес');get.push(o=>String(o.address||''));}});
  if(ci<0){head.push('Адрес');get.push(o=>String(o.address||''));}
  head.push('Товар');get.push(goodsOf);
  const aoa=[head];
  list.forEach((o,i)=>aoa.push([i+1].concat(get.map(f=>f(o)))));
  // итог под суммой
  const foot=head.map(()=>'');foot[0]='Итого';foot[1]=list.length;
  {const ix=head.indexOf('Сумма итого');if(ix>1)foot[ix]=list.reduce((a,o)=>a+(+(typeof inbTotalSum==='function'?inbTotalSum(o):o.total_price)||0),0);}
  aoa.push([]);aoa.push(foot);
  const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(aoa);
  if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(aoa,6,60);
  XLSX.utils.book_append_sheet(wb,ws,'Реестр заказов');
  return {wb,cols:head.length};
}
/* ОТЧЁТ ПАРТНЁРУ НА ПОЧТУ (24.12.2026, просьба владельца; db/239, функция partner-report-mail).
   При «Выгрузке реестра курьерской доставки» партнёру, у которого в базе указан адрес для отчёта
   (inbound_partners.report_email), уходит письмо с двумя файлами ТОЛЬКО по его заказам: упаковочный
   лист (товары) и реестр клиентов. Файлы партнёра сотруднику не скачиваются — только в письмо.
   Адрес получателя знает сервер: браузер передаёт номер партнёра, а не адрес. Перед отправкой —
   подтверждение, в нём видно, отправляли ли отчёт сегодня: повторное нажатие не шлёт письмо молча. */
function inbOrderOfPartner(o,p){
  const sid=String((o&&(o.sid||(o.raw&&o.raw.staff_id)))||'').trim();
  if(sid&&p.staff_no)return sid===String(p.staff_no).trim();
  if(p.warehouse_partner_id&&typeof inboundOrderShopIds==='function'){try{return inboundOrderShopIds(o).includes(p.warehouse_partner_id);}catch(e){}}
  return false;
}
function inbPartnerRegWorkbook(list,cityOf){
  const goodsOf=o=>{const t=typeof inbGoodsText==='function'?inbGoodsText(o):'';return t||String(o.offer||'').trim();};
  const dmy=v=>{const d=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)&&!/^0000/.test(d)?d.split('-').reverse().join('.'):'';};
  const sum=o=>+(typeof inbTotalSum==='function'?inbTotalSum(o):(o.total_price!=null&&o.total_price!==''?o.total_price:o.price))||0;
  const head=['№','Номер заказа партнёра','ID Jyldam','Клиент','Телефон','Город','Адрес','Товар','Сумма','Дата доставки','Комментарий'];
  const aoa=[head];
  list.forEach((o,i)=>aoa.push([i+1,String(o.partner_ext_id||o.external_id||''),String(o.code||''),String(o.client||''),
    [o.phone,o.phone2].map(x=>String(x||'').trim()).filter(Boolean).join(', '),cityOf?cityOf(o):String(o.city||''),String(o.address||''),
    goodsOf(o),sum(o),dmy(o.date_delivery),String(o.comment||'')]));
  const foot=head.map(()=>'');foot[0]='Итого';foot[1]=list.length;foot[head.indexOf('Сумма')]=list.reduce((a,o)=>a+sum(o),0);
  aoa.push([]);aoa.push(foot);
  const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet(aoa);
  if(typeof xlsxAutoCols==='function')ws['!cols']=xlsxAutoCols(aoa,6,60);
  XLSX.utils.book_append_sheet(wb,ws,'Реестр клиентов');
  return {wb,cols:head.length};
}
function kpBytesB64(bytes){
  const u=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);let bin='';
  for(let i=0;i<u.length;i+=0x8000)bin+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));
  return btoa(bin);
}
async function inbPartnerReportMail(list,cityOf){
  const ps=(S.inbound_partners||[]).filter(p=>p&&p.is_active!==false&&String(p.report_email||'').trim());
  if(!ps.length||typeof callEdge!=='function')return;
  for(const p of ps){
    const mine=list.filter(o=>inbOrderOfPartner(o,p));
    if(!mine.length)continue;
    const nm=String(p.partner_name||'партнёр').trim();
    const st=await callEdge('partner-report-mail',{action:'status',partner_id:p.id});
    if(!st||!st.success){toast(`Отчёт партнёру «${nm}» не отправлен: `+((st&&st.error)||'сервер не ответил'),9000);continue;}
    if(!st.configured){console.warn('отчёт партнёру: почта на сервере ещё не подключена');continue;}   // до подключения Resend — молча
    if(!st.has_email)continue;
    const sent=(st.today||[]).filter(x=>x.status==='sent');
    const hm=x=>new Date(x.at).toTimeString().slice(0,5);
    const was=sent.length?`\n\nСегодня отчёт этому партнёру уже отправляли: ${sent.length} раз(а), последний в ${hm(sent[0])}`+(sent[0].by?` (${sent[0].by})`:'')+`, заказов ${sent[0].orders}.`:'';
    if(!confirm(`Отправить отчёт партнёру «${nm}» на почту ${st.email_hint||''}?\n\nКурьерских заказов партнёра в выгрузке: ${mine.length}.\nВ письме два файла: упаковочный лист (товары) и реестр клиентов.`+was))continue;
    toast(`Отправляем отчёт партнёру «${nm}»…`,20000);
    try{
      const tag=kpSafeName(nm).replace(/\s+/g,'_'),stamp=kpStamp();
      const pack=kpPackWorkbook('cpa',mine.map(o=>({_o:o})),cityOf?{cityOf}:undefined);
      const reg=inbPartnerRegWorkbook(mine,cityOf);
      const files=[
        {name:`Упаковочный_лист_${tag}_${stamp}_${mine.length}.xls`,b64:kpBytesB64(xlsPrintBytes(pack.wb))},
        {name:`Реестр_клиентов_${tag}_${stamp}_${mine.length}.xls`,b64:kpBytesB64(xlsPrintBytes(reg.wb,{fitW:1,fitH:0}))},
      ];
      const r=await callEdge('partner-report-mail',{action:'send',partner_id:p.id,orders:mine.length,files});
      if(r&&r.success){
        toast(`Отчёт партнёру «${nm}» отправлен на ${r.to||st.email_hint||'почту'}: заказов ${mine.length}`,8000);
        if(typeof logAction==='function')logAction('export','inbound_orders',{entity_label:`Отчёт партнёру на почту: ${nm}, заказов ${mine.length}`,meta:{partner:p.id,orders:mine.length,files:files.length}});
      }else toast(`Отчёт партнёру «${nm}» не отправлен: `+((r&&r.error)||'сервер не ответил'),10000);
    }catch(e){console.warn('отчёт партнёру не собрался',e);toast(`Отчёт партнёру «${nm}» не собрался: `+(e&&e.message||e),9000);}
  }
}
/* «🧾 РАСШИФРОВКА ПОЧТЫ» (15.12.2026, просьба владельца, как кнопка в панели KET): по оплаченным почтовым заказам
   отбора — сумма по каждому ИП и внутри него по партнёрам, итог по ИП и общий итог. Считает база:
   post_breakdown(ид Fullfilment, ид Jyldam) — в счёт идут только почтовые со «Статусом отправки: Оплачен»
   (Fullfilment — «Сумма итого», Jyldam и Барахолка — сумма заказа); остальные называются числом. */
let _pbBusy=false;
async function inbIdsByFilter(){
  if(inbSelected&&inbSelected.size)return [...inbSelected];
  if(S.inbound_full_loaded||(typeof inbBulkOn==='function'&&inbBulkOn()))return filteredInbound().map(o=>o.id);
  const ids=[];
  for(let a=0;a<20000;a+=1000){
    const r=await inboundApplyServerFilters(inbOrderQ(sb.from('inbound_orders').select(inbSelSorted('id'))).range(a,a+999));
    if(r.error)throw r.error;
    (r.data||[]).forEach(o=>ids.push(o.id));
    if(!r.data||r.data.length<1000)break;
  }
  return ids;
}
async function postBreakdownOpen(cpaIds,ordIds,where){
  if(_pbBusy)return;
  cpaIds=(cpaIds||[]).filter(Boolean);ordIds=(ordIds||[]).filter(Boolean);
  if(!cpaIds.length&&!ordIds.length){toast('Нет заказов: выберите фильтры («Статус отправки: Оплачен», «Оплата: сегодня») или отметьте заказы');return;}
  _pbBusy=true;toast('Считаем расшифровку почты…',15000);
  try{
    const r=await sb.rpc('post_breakdown',{p_cpa:cpaIds,p_orders:ordIds});
    if(r.error)throw r.error;
    const d=r.data||{},rows=d.rows||[];
    const fm=v=>Math.round(+v||0).toLocaleString('ru-RU');
    const byIp=new Map();rows.forEach(x=>{if(!byIp.has(x.ip))byIp.set(x.ip,[]);byIp.get(x.ip).push(x);});
    const ips=[...byIp.keys()].sort((a,b)=>a==='ИП не указан'?1:b==='ИП не указан'?-1:a.localeCompare(b,'ru'));
    const lines=[`Расшифровка почты по ${d.n||0} заказам:`,''];let html='';
    ips.forEach(ip=>{
      const ps=byIp.get(ip),tot=ps.reduce((t,x)=>t+(+x.s||0),0),n=ps.reduce((t,x)=>t+(+x.n||0),0);
      lines.push(ip+':');ps.forEach(x=>lines.push(`${x.partner} ${Math.round(+x.s||0)}`));lines.push(`Итого: ${Math.round(tot)}`,'');
      html+=`<tr class="pb-ip"><td colspan="2"><b>${esc(ip)}</b></td><td class="num">${n}</td><td class="num"><b>${fm(tot)}</b></td></tr>`
        +ps.map(x=>`<tr><td style="width:18px"></td><td>${esc(x.partner)}</td><td class="num">${x.n}</td><td class="num">${fm(x.s)}</td></tr>`).join('');
    });
    lines.push('______','',`Общий итог: ${Math.round(+d.s||0)}`);
    const skip=[(+d.not_mail?`не почтовые — ${d.not_mail}`:''),(+d.not_paid?`почтовые без «Оплачен» — ${d.not_paid}`:'')].filter(Boolean);
    const text=lines.join('\n');
    showInfo('Расшифровка почты',`<div class="hint" style="margin-bottom:8px">${esc(where||'')} · оплаченных почтовых заказов: <b>${d.n||0}</b> · общий итог: <b>${fm(d.s)} ₸</b>${skip.length?`<br><span style="color:var(--rust)">Не вошли (из ${d.all} в отборе): ${esc(skip.join(', '))}.</span>`:''}</div>
      ${rows.length?`<div class="table-scroll" style="max-height:52vh"><table class="pb-table"><thead><tr><th colspan="2">ИП / партнёр</th><th class="num">Заказов</th><th class="num">Сумма, ₸</th></tr></thead><tbody>${html}</tbody>
      <tfoot><tr class="pb-ip"><td colspan="2"><b>Общий итог</b></td><td class="num"><b>${d.n||0}</b></td><td class="num"><b>${fm(d.s)}</b></td></tr></tfoot></table></div>
      <div style="margin-top:10px;display:flex;gap:8px"><button type="button" class="btn" id="pbCopy">📋 Скопировать текстом</button></div>`
      :'<div class="hint">В отборе нет оплаченных почтовых заказов. Поставьте фильтры «Тип доставки: Почтовая», «Статус отправки: Оплачен» и «Оплата: сегодня».</div>'}`);
    const b=$('pbCopy');if(b)b.onclick=async()=>{const ok=typeof inbClipWrite==='function'?await inbClipWrite(text):await copyText(text).then(()=>true).catch(()=>false);toast(ok?'Расшифровка скопирована':'Не удалось скопировать');};
  }catch(e){console.warn('post_breakdown',e);toast('Не удалось посчитать расшифровку: '+(typeof dbErrText==='function'?dbErrText(e):(e&&e.message||e)),8000);}
  finally{_pbBusy=false;}
}
/* «📦 Упаковочный лист» в «Действии» Fullfilment (15.12.2026, просьба владельца): тот же реестр товара,
   что в архивах курьерской доставки и почты, но отдельным файлом и по любым заказам — курьерским и почтовым.
   Отмеченные галочками, а без отметок — все по текущим фильтрам. */
let _inbPackBusy=false;
async function inbPackListDownload(all){
  if(_inbPackBusy)return;
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё загружается — нажмите ещё раз через пару секунд');return;}
  const list=all||[];
  if(!list.length){toast('Нет заказов: отметьте их галочками или выберите фильтры');return;}
  if(list.length>5000){showInfo('Слишком много заказов',`<div class="hint">В упаковочный лист попало бы <b>${list.length}</b> заказов. Сузьте фильтры или отметьте нужные заказы галочками — за раз не больше 5000.</div>`);return;}
  _inbPackBusy=true;
  toast(`Собираем упаковочный лист: ${list.length} заказов…`,30000);
  try{
    let itemsOk=true;
    try{itemsOk=typeof inbEnsureItems==='function'?await inbEnsureItems(list):true;}catch(e){itemsOk=false;}
    if(typeof refreshInboundLookups==='function')refreshInboundLookups();
    const pack=kpPackWorkbook('cpa',list.map(o=>({_o:o})));
    kpDownloadBytes(xlsPrintBytes(pack.wb),`Упаковочный_лист_${kpStamp()}_${list.length}.xls`,'application/vnd.ms-excel');
    toast(`Упаковочный лист: заказов ${pack.orders}, партнёров ${pack.partners}, товаров ${pack.total}`+(itemsOk?'':' · состав части заказов прочитать не удалось'),8000);
  }catch(e){console.warn('упаковочный лист не собрался',e);toast('Не удалось собрать упаковочный лист: '+(e&&e.message||e),8000);}
  finally{_inbPackBusy=false;}
}
async function inbCourierRegistry(all){
  if(_inbCrBusy)return;
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё загружается — нажмите ещё раз через пару секунд');return;}
  const picked=typeof inbSelected!=='undefined'&&inbSelected.size>0;
  const src=all||[];
  const cour=src.filter(o=>inboundDeliveryType(o)==='courier');
  if(!cour.length){toast(picked?'Среди отмеченных нет курьерских заказов':'Нет курьерских заказов по текущим фильтрам');return;}
  if(cour.length>INB_CR_MAX){showInfo('Слишком много заказов',`<div class="hint">В выгрузку попало бы <b>${cour.length}</b> курьерских заказов — на каждый делается накладная, и такой архив браузер не соберёт. Сузьте фильтры (статусы, дата доставки) или отметьте нужные заказы галочками. За раз — не больше ${INB_CR_MAX}.</div>`);return;}
  _inbCrBusy=true;
  toast(`Собираем накладные, реестр заказов и реестр товара: ${cour.length}…`,40000);
  try{
    let itemsOk=true;
    try{itemsOk=typeof inbEnsureItems==='function'?await inbEnsureItems(cour):true;}catch(e){itemsOk=false;}
    if(typeof refreshInboundLookups==='function')refreshInboundLookups();
    if(typeof inbCourierDirLoad==='function'){try{await inbCourierDirLoad();}catch(e){}}
    // город — РУССКОЕ название (его ставит база по коду KET), а не код KET латиницей: иначе порядок
    // шёл по ALMATA, ASTANA-KURER… и не совпадал с алфавитом (просьба владельца 10.12.2026)
    const cityOf=o=>String(o.city||o.ket_delivery||'').trim()||'Город не указан';
    const courOf=o=>typeof inbCourierLabel==='function'?String(inbCourierLabel(o.courier_no)||''):String(o.courier_no||'');
    const pos=new Map(cour.map((o,i)=>[o.id,i]));
    const list=[...cour].sort((a,b)=>cityOf(a).localeCompare(cityOf(b),'ru',{sensitivity:'base'})||courOf(a).localeCompare(courOf(b),'ru')||(pos.get(a.id)-pos.get(b.id)));
    const tm=kpTime(),stamp=kpStamp(tm);
    // один город в выгрузке — его название стоит в имени папки и файлов: по имени видно, чей это реестр
    const cityNames=[...new Set(list.map(o=>String(o.city||o.ket_delivery||'').trim()).filter(Boolean))];
    const tag=cityNames.length===1?kpSafeName(cityNames[0]).replace(/\s+/g,'_')+'_':'';
    const dir=`Курьерская_доставка_${tag}${stamp}/`;
    const zip=[],warns=[];
    let regCols=0,pack=null;
    try{const reg=inbCourierRegWorkbook(list,cityOf);regCols=reg.cols;
      zip.push({name:`${dir}Реестр_заказов_${tag}${stamp}_${list.length}.xls`,data:xlsPrintBytes(reg.wb,{fitW:1,fitH:0})});}
    catch(e){console.warn('реестр заказов не собрался',e);warns.push('реестр заказов не собрался');}
    try{pack=kpPackWorkbook('cpa',list.map(o=>({_o:o})),{cityOf});
      zip.push({name:`${dir}Реестр_товара_${tag}${stamp}.xls`,data:xlsPrintBytes(pack.wb)});}
    catch(e){console.warn('реестр товара не собрался',e);warns.push('реестр товара не собрался');}
    try{
      const items=await inboundWaybillItems(list);
      const b=await generateQpWaybillsPdf(items);
      if(b)zip.push({name:`${dir}Накладные_QP_Express_${tag}${stamp}_${list.length}.pdf`,data:b instanceof Uint8Array?b:new Uint8Array(b)});
      else warns.push('накладные не собрались');
    }catch(e){console.warn('накладные не собрались',e);warns.push('накладные не собрались');}
    if(!zip.length){toast('Не удалось собрать ни одного файла — попробуйте ещё раз',7000);return;}
    if(!itemsOk)warns.push('состав части заказов прочитать не удалось — товар у них пустой');
    kpDownloadBytes(kpZipStore(zip),`Курьерская_доставка_${tag}${stamp}.zip`,'application/zip');
    logAction('export','inbound_orders',{entity_label:`Реестр курьерской доставки: заказов ${list.length}, файлов ${zip.length}`,
      meta:{orders:list.length,files:zip.length,cols:regCols,goods:pack?{partners:pack.partners,qty:pack.total}:null,from:picked?'selected':'filters'}});
    const skippedN=src.length-cour.length;
    toast(`Архив скачан: курьерских заказов ${list.length}, файлов в папке ${zip.length}`+(skippedN?` · не курьерских пропущено: ${skippedN}`:'')+(warns.length?' · '+warns.join('; '):''),warns.length||skippedN?9000:5000);
    // отчёт партнёру на почту — после архива: сбой письма не должен мешать скачиванию
    try{await inbPartnerReportMail(list,cityOf);}catch(e){console.warn('отчёт партнёру на почту',e);}
  }finally{_inbCrBusy=false;}
}
