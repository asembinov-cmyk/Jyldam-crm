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
   строка в строку; категория РПО там 4; колонок 11, последняя — «Менеджер»; строки «итог» нет.
   Единственное намеренное отличие: KET пишет в «Телефон» только последние 4 цифры, мы — номер целиком.

   Категория РПО и индекс ОПС места приёма задаются в окне: в разных живых реестрах они разные,
   угадывать их нельзя. Последние значения запоминаются у сотрудника (userPref 'kpRegHead'). */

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
// заказы «CPA трафика»: трек — kz_code, сумма — цена заказа (её платит получатель), вес — по товарам
function kpRegFromInbound(rows){
  const out={ok:[],courier:0,noTrack:0};
  rows.forEach(o=>{
    if(inboundDeliveryType(o)!=='mail'){out.courier++;return;}
    if(!String(o.kz_code||'').trim()){out.noTrack++;return;}
    const w=typeof inbWeightKg==='function'?inbWeightKg(o):'';
    out.ok.push({id:o.id,code:o.code||o.external_id,ipId:o.post_ip_id||'',client:o.client||'',index:String(o.index||''),address:o.address||'',
      track:String(o.kz_code||'').trim(),weight:w||'',sum:Number(o.price!=null&&o.price!==''?o.price:o.total_price)||'',phone:o.phone||'',mgr:String(o._kpStaff||'')});
  });
  return out;
}
function kpRegFileName(ipName,n){
  const safe=String(ipName||'ИП').replace(/[\\/:*?"<>|]+/g,' ').replace(/\s+/g,' ').trim();
  return `Реестр_Казпочта_${safe}_${localToday()}_${n}.xls`;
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
  const saved=(typeof userPref==='function'&&userPref('kpRegHead'))||{};
  const ctg0=String(saved.ctg||4),ops0=String(saved.ops||BAR_REG.ops);   // 4 — как в живом реестре KET от 05.12.2026
  const n=v=>Number(v||0).toLocaleString('ru-RU');
  const warn=[];
  if(pack.courier)warn.push(`курьерских и без типа доставки — <b>${pack.courier}</b>: в реестр почты не идут`);
  if(pack.noTrack)warn.push(`без трек-номера — <b>${pack.noTrack}</b>: сначала присвойте трек`);
  if(noIp)warn.push(`без ИП — <b>${noIp}</b>: сначала «Действие» → «Присвоить ИП»`);
  const body=list.length?`
    <div class="table-scroll"><table class="resp-table"><thead><tr><th>ИП (отправитель)</th><th>Заказов</th><th>Сумма, ₸</th><th>Без веса</th><th>Без индекса</th></tr></thead><tbody>
      ${list.map(g=>{const s=g.rows.reduce((a,r)=>a+(Number(r.sum)||0),0),nw=g.rows.filter(r=>!r.weight).length,ni=g.rows.filter(r=>!/^\d{6}$/.test(r.index)).length;
        const own=kpRegContract(g.ip);
        return `<tr><td data-label="ИП"><b>${esc(g.ip.name||'—')}</b>${own?`<div class="hint" style="font-size:12px">свой договор: ${esc(own.dea)}</div>`:''}</td><td data-label="Заказов">${g.rows.length}</td><td data-label="Сумма">${n(s)}</td>
          <td data-label="Без веса">${nw?`<span style="color:var(--rust)">${nw}</span>`:'0'}</td><td data-label="Без индекса">${ni?`<span style="color:var(--rust)">${ni}</span>`:'0'}</td></tr>`;}).join('')}
    </tbody></table></div>
    <div class="grid2" style="margin-top:14px">
      <div class="field"><label>Категория РПО</label><select id="kpr_ctg">
        <option value="3" ${ctg0==='3'?'selected':''}>3</option><option value="4" ${ctg0==='4'?'selected':''}>4 — с объявленной ценностью и наложенным платежом</option></select>
        <span class="hint">Стоит в шапке каждого файла. В реестре, который сейчас уходит на почту из KET, — «4».</span></div>
      <div class="field"><label>Индекс ОПС места приёма</label><input id="kpr_ops" inputmode="numeric" maxlength="6" value="${esc(ops0)}">
        <span class="hint">Отделение почты, которое принимает посылки по этому реестру.</span></div>
    </div>
    <div class="hint" style="margin-top:6px">На каждый ИП скачается свой файл — всего файлов: <b>${list.length}</b>. Браузер может один раз спросить разрешение на несколько загрузок.</div>`
    :`<div class="empty" style="padding:18px"><div class="big">В реестр нечего выгружать</div>Среди отмеченных нет почтовых заказов с трек-номером и выбранным ИП.</div>`;
  showModal('Реестр Казпочты по ИП',`
    <p style="color:var(--muted);font-size:13px;margin:0 0 10px">Отмечено заказов: <b>${rows.length}</b>, в реестр идёт: <b>${list.reduce((a,g)=>a+g.rows.length,0)}</b>.</p>
    ${warn.length?`<div class="hint" style="border-left:3px solid var(--rust);padding:8px 10px;margin:0 0 12px;background:#fdf3f1">Не попадут в реестр:<br>${warn.map(w=>'• '+w).join('<br>')}</div>`:''}
    ${body}`,
    list.length?async()=>{
      const ctg=parseInt($('kpr_ctg').value,10)||BAR_REG.ctg;
      const ops=String($('kpr_ops').value||'').replace(/\D/g,'');
      if(ops.length!==6){toast('Индекс ОПС — шесть цифр');return false;}
      if(typeof userPrefSet==='function')userPrefSet('kpRegHead',{ctg,ops});
      let common=null;
      try{common=typeof loadMailLabelSettings==='function'?await loadMailLabelSettings():null;}catch(e){common=null;}
      let files=0,total=0;
      for(const g of list){
        const wb=barRegistryWorkbook(g.rows,{noTotal:true,reg:Object.assign({ctg,ops,sender:kpRegSender(g.ip,common)},kpRegContract(g.ip)||{}),
          map:r=>({client:r.client,index:r.index,address:r.address,track:r.track,weight:r.weight,sum:r.sum,phone:r.phone,manager:r.mgr||''})});
        XLSX.writeFile(wb,kpRegFileName(g.ip.name,g.rows.length),{bookType:'biff8'});
        files++;total+=g.rows.length;
        await new Promise(r=>setTimeout(r,450));       // браузеры глотают загрузки, идущие вплотную
      }
      logAction('export',src==='cpa'?'inbound_orders':'orders',{entity_label:`Реестр Казпочты по ИП: файлов ${files}, заказов ${total}`,
        meta:{files,total,ctg,ops,ips:list.map(g=>({ip:g.ip.name,n:g.rows.length}))}});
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
