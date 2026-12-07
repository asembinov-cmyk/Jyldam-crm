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
      mgr:(typeof ketAccountForOrder==='function'&&KP_REG_MGR[ketAccountForOrder(o)])||''});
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
      phoneText:(typeof isAdmin==='function'&&isAdmin())?null:String(o.phone||'').replace(/\D/g,'').slice(-4),mgr:String(o._kpStaff||'')});
  });
  return out;
}
/* КАТЕГОРИЯ РПО ЗАВИСИТ ОТ СУММЫ, И ЭТО РАЗНЫЕ РЕЕСТРЫ (правило владельца 05.12.2026):
   4 — с наложенным платежом (сумма заказа больше нуля), 3 — заказ идёт «по нулю».
   Поэтому заказы одного ИП делятся на два файла, а категорию человек не выбирает. */
function kpRegSplit(rows){
  return {paid:rows.filter(r=>Number(r.sum)>0),zero:rows.filter(r=>!(Number(r.sum)>0))};
}
function kpRegFileName(ipName,ctg,n){
  const safe=String(ipName||'ИП').replace(/[\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim();
  return `Реестр_Казпочта_${safe}_кат${ctg}_${localToday()}_${n}.xls`;
}
/* src: 'orders' | 'cpa'. rows — отмеченные заказы раздела. */
async function kpRegOpen(src,rows){
  if(typeof XLSX==='undefined'){toast('Библиотека Excel ещё загружается — нажмите ещё раз через пару секунд');return;}
  if(!rows||!rows.length){toast('Сначала отметьте заказы галочками');return;}
  const pack=src==='cpa'?kpRegFromInbound(rows):kpRegFromOrders(rows);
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
  // реквизиты ИП идут блоком в конце реестра; чего в карточке ИП нет — в реестр не попадёт
  const bankMiss=list.map(g=>({n:g.ip.name,m:kpRegBankMissing(g.ip)})).filter(x=>x.m.length);
  const body=list.length?`
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>ИП (отправитель)</th><th>Категория 4 · с наложенным платежом</th><th>Категория 3 · по нулю</th><th>Сумма, ₸</th><th>Без веса</th><th>Без индекса</th></tr></thead><tbody>
      ${list.map(g=>{const s=g.paid.reduce((a,r)=>a+(Number(r.sum)||0),0),nw=g.rows.filter(r=>!r.weight).length,ni=g.rows.filter(r=>!/^\d{6}$/.test(r.index)).length;
        const own=kpRegContract(g.ip);
        const bm=kpRegBankMissing(g.ip);
        return `<tr><td data-label="ИП"><b>${esc(g.ip.name||'—')}</b>${own?`<div class="hint" style="font-size:12px">свой договор: ${esc(own.dea)}</div>`:''}${bm.length?`<div class="hint" style="font-size:12px;color:var(--rust)">в карточке ИП не заполнено: ${esc(bm.join(', '))}</div>`:''}</td>
          <td data-label="Категория 4">${g.paid.length||'—'}</td><td data-label="Категория 3">${g.zero.length||'—'}</td><td data-label="Сумма">${n(s)}</td>
          <td data-label="Без веса">${nw?`<span style="color:var(--rust)">${nw}</span>`:'0'}</td><td data-label="Без индекса">${ni?`<span style="color:var(--rust)">${ni}</span>`:'0'}</td></tr>`;}).join('')}
    </tbody></table></div>
    <div class="field" style="margin-top:14px;max-width:320px"><label>Индекс ОПС места приёма</label><input id="kpr_ops" inputmode="numeric" maxlength="6" value="${esc(ops0)}">
      <span class="hint">Отделение почты, которое принимает посылки по этому реестру.</span></div>
    <div class="hint" style="margin-top:6px">В конце каждого реестра, после заказов, — блок «Реквизиты отправителя»: ИИН, ИИК, банк, БИК, КБе, код отправителя, договор, адрес и телефон ИП из его карточки («Настройки» → «ИП для Почты»).${bankMiss.length?` <b style="color:var(--rust)">У ${bankMiss.length===1?'одного ИП':bankMiss.length+' ИП'} реквизиты заполнены не полностью — см. таблицу.</b>`:''}</div>
    <div class="hint" style="margin-top:6px">Заказы с суммой идут в реестр категории 4 (наложенный платёж), заказы «по нулю» — отдельным реестром категории 3. Всего файлов: <b>${filesN}</b>. Браузер может один раз спросить разрешение на несколько загрузок.</div>`
    :`<div class="empty" style="padding:18px"><div class="big">В реестр нечего выгружать</div>Среди отмеченных нет почтовых заказов с трек-номером и выбранным ИП.</div>`;
  showModal('Реестр Казпочты по ИП',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 10px">Отмечено заказов: <b>${rows.length}</b>, в реестр идёт: <b>${list.reduce((a,g)=>a+g.rows.length,0)}</b>.</p>
    ${warn.length?`<div class="hint" style="border-left:3px solid var(--rust);padding:8px 10px;margin:0 0 12px;background:#fdf3f1">Не попадут в реестр:<br>${warn.map(w=>'• '+w).join('<br>')}</div>`:''}
    ${body}`,
    list.length?async()=>{
      const ops=String($('kpr_ops').value||'').replace(/\D/g,'');
      if(ops.length!==6){toast('Индекс ОПС — шесть цифр');return false;}
      if(typeof userPrefSet==='function')userPrefSet('kpRegHead',{ops});
      let common=null;
      try{common=typeof loadMailLabelSettings==='function'?await loadMailLabelSettings():null;}catch(e){common=null;}
      let files=0,total=0;
      const out=[];
      for(const g of list){
        for(const [ctg,part] of [[4,g.paid],[3,g.zero]]){
          if(!part.length)continue;
          const wb=barRegistryWorkbook(part,{noTotal:true,bank:kpRegBank(g.ip),reg:Object.assign({ctg,ops,sender:kpRegSender(g.ip,common)},kpRegContract(g.ip)||{}),
            // в реестре «по нулю» обе суммы — ноль: получатель на почте ничего не платит
            map:r=>({client:r.client,index:r.index,address:r.address,track:r.track,weight:r.weight,sum:ctg===4?r.sum:0,phone:r.phone,phoneText:r.phoneText,manager:r.mgr||''})});
          XLSX.writeFile(wb,kpRegFileName(g.ip.name,ctg,part.length),{bookType:'biff8'});
          files++;total+=part.length;out.push({ip:g.ip.name,ctg,n:part.length});
          await new Promise(r=>setTimeout(r,450));       // браузеры глотают загрузки, идущие вплотную
        }
      }
      logAction('export',src==='cpa'?'inbound_orders':'orders',{entity_label:`Реестр Казпочты по ИП: файлов ${files}, заказов ${total}`,
        meta:{files,total,ops,ips:out}});
      toast(`Реестр выгружен: файлов ${files}, заказов ${total}`,5000);
      return true;
    }:null,list.length?{mid:true,saveLabel:'Скачать реестр'}:{mid:true,readonly:true});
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
