/* Отдел продаж. Модуль «Ролей и прав» (ключ sales): администратору и ролям, которым он выдан.
   Сюда грузят анкеты потенциальных партнёров (Excel или CSV).
   Дальше заявки распределяют между менеджерами и связываются из карточки. */

const SALES_STATUSES=[
  ['new','Новая'],
  ['work','В работе'],
  ['reached','Дозвонились'],
  ['think','Думает'],
  ['yes','Согласен'],
  ['no','Отказ'],
  ['missed','Не дозвонились'],
];
const SALES_OFFER=[
  'Здравствуйте. Курьерская служба JYLDAM LOGISTICS.',
  'Курьер сам приедет и заберёт посылки. Заезжаем каждый день, даже если посылка одна.',
  'На почту сдаём мы сами, тариф ниже, чем в окне:',
  'до 2 кг — 1 800 ₸, каждый следующий килограмм — 100 ₸, от двери до двери — 3 000 ₸.',
  'Доставка по всему Казахстану. Алматы и Астана — за 1 день, в остальные города обычно от 1 до 3 дней.',
  'Заявка: 8 (707) 210-98-98, каждый день до 12:00. jyldamlogistics.kz',
].join('\n');

let salesSel=new Set();
let salesF={q:'',city:'',manager:'',status:'',file:''};
let salesBusy=false;
let salesFiltersOpen=true;

// «Отдел продаж» — модуль «Ролей и прав» (ключ sales, 12.12.2026): администратор и роли, которым он выдан,
// плюс служебный аккаунт +77070000001. То же правило в базе — jyldam_is_sales_head() (правило таблицы sales_leads).
function salesHead(){
  const me=S.me||{};
  const raw=String(me.phone||me.email||'');
  if(raw.replace(/\D/g,'').slice(-10)==='7070000001')return true;
  return typeof canMod==='function'&&canMod('sales');
}
const salesCan=act=>(typeof isAdmin==='function'&&isAdmin())||(typeof can==='function'&&can('sales',act))
  ||String((S.me&&(S.me.phone||S.me.email))||'').replace(/\D/g,'').slice(-10)==='7070000001';
function salesStatusName(code){
  const row=SALES_STATUSES.find(s=>s[0]===code);
  return row?row[1]:(code||'Новая');
}
/* МЕНЕДЖЕРЫ — ТОЛЬКО РОЛЬ «МЕНЕДЖЕР ПО ПРОДАЖАМ» (просьба владельца 12.12.2026), а не все сотрудники.
   Список отдаёт база (sales_managers_list): роль с «менеджер … продаж» в названии и те, на ком анкеты уже
   стоят (у них is_manager=false — в выборе их нет, имя в строке показывается). S.profiles не годится:
   он грузится только по праву «Сотрудники». */
function salesManagers(){return (S.salesMgrs||[]).filter(p=>p.is_manager);}
function salesManagerName(id){
  if(!id)return '';
  const p=(S.salesMgrs||[]).find(x=>x.id===id);
  return p?(p.full_name||''):'';
}

function salesHeaderIndex(headers){
  const idx={};
  headers.forEach((h,i)=>{
    const s=String(h||'').trim().toLowerCase().replace(/ё/g,'е');
    if(!s)return;
    const put=k=>{if(idx[k]==null)idx[k]=i;};
    if(/телефон|phone|whats|ватсап|ватс|номер\s*тел/.test(s))put('phone');
    else if(/фио|имя|назван|партнер|клиент|магазин|компан|бренд/.test(s))put('name');
    else if(/город|city/.test(s))put('city');
    else if(/товар|ниша|продает|категор|продукц/.test(s))put('niche');
    else if(/tiktok|инста|instagram|ссылк|аккаунт|соцсет/.test(s))put('contact');
    else if(/коммент|примеч|замет/.test(s))put('comment');
  });
  return idx;
}
function salesLooksHeader(row){
  const cells=row.map(c=>String(c||'').trim().toLowerCase().replace(/ё/g,'е'));
  if(!cells.some(Boolean))return false;
  if(cells.some(salesPhoneLike))return false;
  const hits=cells.filter(s=>/телефон|phone|фио|имя|назван|город|товар|ниша|коммент|примеч|замет|tiktok|ссылк|аккаунт|магазин|бренд|партнер|whats|ватс/.test(s)).length;
  return hits>=1&&cells.every(s=>s.length<80);
}
function salesPhoneLike(v){
  const d=String(v||'').replace(/\D/g,'');
  return d.length>=10&&d.length<=12;
}
/* Разбор листа. Первая строка — шапка, если в ней узнаются колонки анкеты.
   Колонки, которым нет пары, остаются в extra и открываются в карточке. */
function salesParseSheet(rows,fileName){
  const clean=(rows||[]).filter(r=>Array.isArray(r)&&r.some(c=>String(c||'').trim()));
  if(!clean.length)return [];
  const header=salesLooksHeader(clean[0]);
  const headers=header?clean[0].map(c=>String(c||'').trim()):[];
  const map=header?salesHeaderIndex(headers):{name:0,phone:1,city:2,niche:3,contact:4,comment:5};
  const body=header?clean.slice(1):clean;
  if(map.phone==null){
    let best=-1,score=0;
    const width=Math.max(0,...body.map(r=>r.length));
    for(let c=0;c<width;c++){
      const n=body.filter(r=>salesPhoneLike(r[c])).length;
      if(n>score){score=n;best=c;}
    }
    if(best>=0&&score){
      Object.keys(map).forEach(k=>{if(map[k]===best)delete map[k];});
      map.phone=best;
    }
  }
  const out=[];
  body.forEach((r,i)=>{
    const cell=k=>map[k]==null?'':String(r[map[k]]==null?'':r[map[k]]).trim();
    const extra={};
    r.forEach((c,ci)=>{
      if(Object.values(map).includes(ci))return;
      const v=String(c==null?'':c).trim();
      if(!v)return;
      extra[header&&headers[ci]?headers[ci]:('Колонка '+(ci+1))]=v;
    });
    const rec={
      name:cell('name'),phone:cell('phone'),city:cell('city'),niche:cell('niche'),
      contact:cell('contact'),comment:cell('comment'),extra,
      source_file:fileName||'',source_row:header?i+2:i+1,
    };
    if(!rec.name&&!rec.phone&&!rec.city&&!rec.niche&&!rec.contact&&!rec.comment&&!Object.keys(extra).length)return;
    out.push(rec);
  });
  return out;
}

function salesLeadKey(row){
  const phone=typeof phoneStored==='function'?phoneStored(row.phone):String(row.phone||'').replace(/\D/g,'').slice(-10);
  if(phone)return 'p:'+phone;
  const name=String(row.name||'').trim().toLowerCase();
  const contact=String(row.contact||'').trim().toLowerCase();
  if(name&&contact)return 'nc:'+name+'|'+contact;
  return '';
}

async function loadSalesLeads(){
  if(!salesHead())return;
  S.salesLeads=await dbList('sales_leads',{order:'created_at',asc:false});
  try{const r=await sb.rpc('sales_managers_list');S.salesMgrs=r.error?(S.salesMgrs||[]):(r.data||[]);}catch(e){S.salesMgrs=S.salesMgrs||[];}
}
/* ЗВОНОК ПО АНКЕТЕ — телефоном CRM (js/24): тот же звонок через станцию, что из карточки заказа, с записью.
   Нужен внутренний номер («Настройки» → «Звонки» → «Операторы») и выход на линию — кнопка телефона справа внизу
   видна и в этом разделе. Телефона CRM у сотрудника нет — остаётся обычная ссылка tel: (звонок с мобильного). */
function salesCallHtml(phone,big){
  const d=typeof phoneStored==='function'?phoneStored(String(phone||'')):'';
  if(!d)return '';
  const viaCrm=typeof sfOp!=='undefined'&&!!sfOp;
  if(viaCrm)return `<button type="button" class="${big?'btn sm':'sales-call'}" data-call="${esc(d)}" data-salescall="1" title="Позвонить через CRM — разговор записывается">📞 ${big?'Позвонить':'звонить'}</button>`;
  return `<a class="${big?'btn sm':''}" href="tel:+7${esc(d)}" title="Звонок с вашего телефона. Чтобы звонить через CRM, попросите добавить вас в «Настройки» → «Операторы»">${big?'Позвонить':'звонить'}</a>`;
}

function salesFiltered(){
  const all=S.salesLeads||[];
  const q=String(salesF.q||'').trim().toLowerCase().replace(/ё/g,'е');
  const qDigits=q.replace(/\D/g,'');
  return all.filter(r=>{
    if(salesF.city&&r.city!==salesF.city)return false;
    if(salesF.status&&(r.status||'new')!==salesF.status)return false;
    if(salesF.file&&(r.source_file||'')!==salesF.file)return false;
    if(salesF.manager==='none'&&r.manager_id)return false;
    if(salesF.manager&&salesF.manager!=='none'&&r.manager_id!==salesF.manager)return false;
    if(!q)return true;
    const bag=[r.name,r.city,r.niche,r.contact,r.comment,r.note,r.source_file,salesManagerName(r.manager_id)].join(' ').toLowerCase();
    if(bag.includes(q))return true;
    if(qDigits.length>=4&&String(r.phone||'').replace(/\D/g,'').includes(qDigits))return true;
    return false;
  }).sort((a,b)=>{
    const ta=Date.parse(a.created_at||'')||0;
    const tb=Date.parse(b.created_at||'')||0;
    if(tb!==ta)return tb-ta;
    return (a.source_row||0)-(b.source_row||0);
  });
}

function salesContactHref(v){
  const s=String(v||'').trim();
  if(!s)return '';
  if(/^https?:\/\//i.test(s))return s;
  if(s.startsWith('@'))return 'https://www.tiktok.com/'+s;
  return '';
}

async function salesPatch(id,row){
  const saved=await dbUpdate('sales_leads',id,row);
  if(!saved)return null;
  const list=S.salesLeads||[];
  const i=list.findIndex(x=>x.id===id);
  if(i>=0)list[i]=Object.assign({},list[i],saved);
  return saved;
}

/* CSV из Excel на Windows чаще всего в кодировке windows-1251, а выгрузка из
   таблицы — в UTF-8. Бинарный xlsx уже хранит текст как есть, его не перекодируем. */
function salesDecodeCsv(buf){
  const bytes=new Uint8Array(buf);
  const body=(bytes[0]===0xEF&&bytes[1]===0xBB&&bytes[2]===0xBF)?bytes.subarray(3):bytes;
  try{return new TextDecoder('utf-8',{fatal:true}).decode(body);}catch(e){}
  try{return new TextDecoder('windows-1251').decode(body);}catch(e){}
  return new TextDecoder('utf-8').decode(body);
}
async function salesImportFiles(files){
  if(!salesHead()||salesBusy)return;
  if(typeof XLSX==='undefined'){toast('Не удалось прочитать файл');return;}
  salesBusy=true;
  let added=0,dup=0,empty=0,bad=0;
  const known=new Set((S.salesLeads||[]).map(salesLeadKey).filter(Boolean));
  try{
    for(const file of files){
      let rows;
      try{
        const buf=await file.arrayBuffer();
        const name=String(file.name||'').toLowerCase();
        const csv=name.endsWith('.csv')||name.endsWith('.txt');
        const wb=csv?XLSX.read(salesDecodeCsv(buf),{type:'string'}):XLSX.read(buf,{type:'array'});
        const sheet=wb.Sheets[wb.SheetNames[0]];
        rows=XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:''});
      }catch(e){bad++;continue;}
      const parsed=salesParseSheet(rows,file.name).filter(r=>{
        const key=salesLeadKey(r);
        if(!r.name&&!r.phone){empty++;return false;}
        if(key&&known.has(key)){dup++;return false;}
        if(key)known.add(key);
        return true;
      }).map(r=>({
        source_file:r.source_file,source_row:r.source_row,name:r.name,
        phone:typeof phoneStored==='function'?phoneStored(r.phone):r.phone,
        city:r.city,niche:r.niche,contact:r.contact,comment:r.comment,
        extra:r.extra||{},status:'new',
      }));
      for(let i=0;i<parsed.length;i+=100){
        const chunk=parsed.slice(i,i+100);
        const {data,error}=await sb.from('sales_leads').insert(chunk).select();
        if(error){toast(dbErrText(error));salesBusy=false;await loadSalesLeads();renderSalesDesk();return;}
        added+=(data||[]).length;
      }
    }
  }finally{salesBusy=false;}
  await loadSalesLeads();
  renderSalesDesk();
  const parts=['Загружено '+added];
  if(dup)parts.push('уже были '+dup);
  if(empty)parts.push('без имени и телефона '+empty);
  if(bad)parts.push('не прочитано файлов '+bad);
  toast(parts.join(', '));
}

async function salesAssignSelected(managerId){
  const ids=[...salesSel];
  if(!ids.length){toast('Отметьте заявки');return;}
  const {error}=await sb.from('sales_leads').update({manager_id:managerId||null}).in('id',ids);
  if(error){toast(dbErrText(error));return;}
  const fresh=ids.filter(id=>{
    const row=(S.salesLeads||[]).find(x=>x.id===id);
    return row&&(!row.status||row.status==='new');
  });
  if(managerId&&fresh.length){
    const res=await sb.from('sales_leads').update({status:'work'}).in('id',fresh);
    if(res.error){toast(dbErrText(res.error));return;}
  }
  salesSel.clear();
  await loadSalesLeads();
  renderSalesDesk();
  toast(managerId?'Заявки распределены':'Менеджер снят');
}

async function salesStatusSelected(status){
  const ids=[...salesSel];
  if(!ids.length){toast('Отметьте заявки');return;}
  const {error}=await sb.from('sales_leads').update({status}).in('id',ids);
  if(error){toast(dbErrText(error));return;}
  salesSel.clear();
  await loadSalesLeads();
  renderSalesDesk();
}

async function salesDeleteSelected(){
  const ids=[...salesSel];
  if(!ids.length){toast('Отметьте заявки');return;}
  if(!confirm('Удалить отмеченные заявки ('+ids.length+')?'))return;
  const {error}=await sb.from('sales_leads').delete().in('id',ids);
  if(error){toast(dbErrText(error));return;}
  salesSel.clear();
  await loadSalesLeads();
  renderSalesDesk();
}

function salesOpen(id){
  const row=(S.salesLeads||[]).find(x=>x.id===id);
  if(!row)return;
  const extra=row.extra&&typeof row.extra==='object'?row.extra:{};
  const extraHtml=Object.keys(extra).map(k=>`<div class="field"><label>${esc(k)}</label><div>${esc(String(extra[k]))}</div></div>`).join('');
  const phone=typeof phoneDisplay==='function'?phoneDisplay(row.phone):(row.phone||'');
  const href=salesContactHref(row.contact);
  const wa=salesWa(row.phone);
  showModal(row.name||'Анкета',`
    <div class="field"><label>Имя</label><input id="slName" value="${esc(row.name||'')}"></div>
    <div class="field"><label>Телефон</label><input id="slPhone" value="${esc(phone)}"></div>
    <div class="field"><label>Город</label><input id="slCity" value="${esc(row.city||'')}"></div>
    <div class="field"><label>Что продаёт</label><input id="slNiche" value="${esc(row.niche||'')}"></div>
    <div class="field"><label>Ссылка</label><input id="slContact" value="${esc(row.contact||'')}"></div>
    <div class="field"><label>Комментарий из файла</label><textarea id="slComment" rows="2">${esc(row.comment||'')}</textarea></div>
    <div class="field"><label>Заметка менеджера</label><textarea id="slNote" rows="3">${esc(row.note||'')}</textarea></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin:8px 0 12px">
      ${salesCallHtml(row.phone,true)}
      ${wa?`<a class="btn sm primary" href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>`:''}
      ${href?`<a class="btn sm ghost" href="${esc(href)}" target="_blank" rel="noopener">Открыть ссылку</a>`:''}
    </div>
    ${extraHtml}
    <p style="color:var(--muted);font-size:12px;margin-top:8px">Файл: ${esc(row.source_file||'—')}${row.source_row?', строка '+esc(String(row.source_row)):''}</p>
  `,async()=>{
    const saved=await salesPatch(id,{
      name:$('slName').value.trim(),
      phone:phoneStored($('slPhone').value),
      city:$('slCity').value.trim(),
      niche:$('slNiche').value.trim(),
      contact:$('slContact').value.trim(),
      comment:$('slComment').value.trim(),
      note:$('slNote').value.trim(),
    });
    if(saved)renderSalesDesk();
    return !!saved;
  },{wide:true});
}

function salesWa(phone){
  const d=typeof phoneStored==='function'?phoneStored(phone):String(phone||'').replace(/\D/g,'').slice(-10);
  if(!d)return '';
  return 'https://wa.me/7'+d+'?text='+encodeURIComponent(SALES_OFFER);
}

function renderSalesDesk(){
  if(!salesHead()){
    $('main').innerHTML='<div class="empty"><div class="big">Раздел недоступен</div></div>';
    return;
  }
  if(!S.salesLeads){
    $('main').innerHTML='<div class="loading">Загружаем заявки…</div>';
    loadSalesLeads().then(()=>{if(S.tab==='sales')renderSalesDesk();}).catch(e=>{
      $('main').innerHTML='<div class="empty"><div class="big">Не удалось загрузить заявки</div></div>';
      console.error(e);
    });
    return;
  }
  const all=S.salesLeads;
  const rows=salesFiltered();
  const cities=[...new Set(all.map(r=>r.city).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
  const files=[...new Set(all.map(r=>r.source_file).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'ru'));
  const managers=salesManagers();
  const fresh=all.filter(r=>(r.status||'new')==='new').length;
  const mine=all.filter(r=>!r.manager_id).length;
  const opt=(val,label,cur)=>`<option value="${esc(val)}" ${cur===val?'selected':''}>${esc(label)}</option>`;
  const statusOpts=cur=>SALES_STATUSES.map(s=>opt(s[0],s[1],cur)).join('');
  const managerOpts=(cur,empty)=>`<option value="">${esc(empty)}</option>`+managers.map(p=>opt(p.id,p.full_name||'Менеджер',cur)).join('')
    +(cur&&!managers.some(p=>p.id===cur)?opt(cur,(salesManagerName(cur)||'сотрудник')+' · не менеджер по продажам',cur):'');
  const nFilt=['city','manager','status','file'].filter(k=>salesF[k]).length;
  const anyF=!!(nFilt||salesF.q);
  $('main').innerHTML=`
    <div class="page-head"><div><h1>Отдел продаж</h1>
      <p>${all.length} заявок, новых ${fresh}, без менеджера ${mine}. Загрузите анкету — менеджер свяжется и предложит услуги.</p></div>
      <div>${salesCan('create')?`<button class="btn primary" id="salesUpload" ${salesBusy?'disabled':''}>Загрузить файл</button>`:''}
        <input id="salesFile" type="file" accept=".xlsx,.xls,.csv,text/csv" multiple hidden></div>
    </div>
    <div class="panel">
      <div class="panel-head"><h2>Заявки</h2><span class="count">${rows.length}${rows.length!==all.length?' / '+all.length:''}</span></div>
      <div class="filters of-filters">
        <div class="of-top">
          <input class="search" id="salesQ" placeholder="Поиск: имя, телефон, товар, ссылка…" value="${esc(salesF.q)}">
          <button type="button" class="btn ghost sm filters-toggle${salesFiltersOpen?' active':''}${nFilt?' has-active':''}" id="salesFiltersToggle">Фильтры${nFilt?' · '+nFilt:''} ${salesFiltersOpen?'▴':'▾'}</button>
        </div>
        <div class="filters-body${salesFiltersOpen?' open':''}" id="salesFiltersBody">
          <div class="of-grid">
            <select id="salesCity"><option value="">Город: все</option>${cities.map(v=>opt(v,v,salesF.city)).join('')}</select>
            <select id="salesManager"><option value="">Менеджер: все</option><option value="none" ${salesF.manager==='none'?'selected':''}>Без менеджера</option>${managers.map(p=>opt(p.id,p.full_name||'',salesF.manager)).join('')}</select>
            <select id="salesStatus"><option value="">Статус: все</option>${statusOpts(salesF.status)}</select>
            <select id="salesFileF"><option value="">Файл: все</option>${files.map(v=>opt(v,v,salesF.file)).join('')}</select>
            ${anyF?'<button type="button" class="of-resetall" id="salesReset">Сбросить</button>':''}
          </div>
        </div>
      </div>
      <div class="filters">
        <select id="salesGive">${managerOpts('','Назначить менеджера…')}</select>
        <button class="btn sm" id="salesGiveBtn">Распределить</button>
        <select id="salesSetStatus"><option value="">Статус отмеченных…</option>${statusOpts('')}</select>
        ${salesCan('delete')?'<button class="btn ghost sm" id="salesDel">Удалить</button>':''}
      </div>
      <p style="color:var(--muted);font-size:12px;margin:0;padding:0 20px 12px">Колонки файла: имя, телефон, город, товар, ссылка, комментарий. Остальные колонки сохраняются и открываются в карточке.</p>
      ${rows.length?`<div class="table-scroll"><table class="resp-table sales-tbl"><thead><tr>
        <th class="ord-n">№</th>
        <th style="width:36px"><input type="checkbox" id="salesAll" ${rows.length&&rows.every(r=>salesSel.has(r.id))?'checked':''}></th>
        <th>Анкета</th><th>Телефон</th><th>Город</th><th>Что продаёт</th><th>Связь</th><th>Менеджер</th><th>Статус</th><th>Файл</th>
      </tr></thead><tbody>
        ${rows.map((r,i)=>{
          const href=salesContactHref(r.contact);
          const phone=typeof phoneDisplay==='function'?phoneDisplay(r.phone):r.phone;
          const wa=salesWa(r.phone);
          return `<tr>
            <td data-label="№" class="ord-n">${rows.length-i}</td>
            <td><input type="checkbox" data-chk="${r.id}" ${salesSel.has(r.id)?'checked':''}></td>
            <td><a href="#" data-open="${r.id}"><b>${esc(r.name||'Без имени')}</b></a>${r.note?`<small class="cell-time">${esc(r.note)}</small>`:''}</td>
            <td>${phone?esc(phone):'—'}${phone?`<div class="sales-acts">${salesCallHtml(r.phone)}${wa?`<a href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a>`:''}</div>`:''}</td>
            <td>${esc(r.city||'—')}</td>
            <td>${esc(r.niche||'—')}</td>
            <td>${href?`<a href="${esc(href)}" target="_blank" rel="noopener">${esc(r.contact)}</a>`:esc(r.contact||'—')}</td>
            <td><select data-mgr="${r.id}">${managerOpts(r.manager_id||'','—')}</select></td>
            <td><select data-st="${r.id}">${statusOpts(r.status||'new')}</select></td>
            <td>${esc(r.source_file||'—')}</td>
          </tr>`;
        }).join('')}
      </tbody></table></div>`:'<div class="empty"><div class="big">Заявок пока нет</div><div>Загрузите Excel или CSV с анкетами.</div></div>'}
    </div>`;

  const remember=()=>{salesF.q=$('salesQ').value;renderSalesDesk();const el=$('salesQ');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}};
  $('salesQ').oninput=remember;
  $('salesFiltersToggle').onclick=()=>{salesFiltersOpen=!salesFiltersOpen;renderSalesDesk();};
  if($('salesReset'))$('salesReset').onclick=()=>{salesF={q:'',city:'',manager:'',status:'',file:''};renderSalesDesk();};
  $('salesCity').onchange=()=>{salesF.city=$('salesCity').value;renderSalesDesk();};
  $('salesManager').onchange=()=>{salesF.manager=$('salesManager').value;renderSalesDesk();};
  $('salesStatus').onchange=()=>{salesF.status=$('salesStatus').value;renderSalesDesk();};
  $('salesFileF').onchange=()=>{salesF.file=$('salesFileF').value;renderSalesDesk();};
  if($('salesUpload'))$('salesUpload').onclick=()=>$('salesFile').click();
  $('salesFile').onchange=()=>{
    const list=[...$('salesFile').files];
    $('salesFile').value='';
    if(list.length)salesImportFiles(list);
  };
  $('salesGiveBtn').onclick=()=>salesAssignSelected($('salesGive').value);
  $('salesSetStatus').onchange=()=>{
    const v=$('salesSetStatus').value;
    if(v)salesStatusSelected(v);
  };
  if($('salesDel'))$('salesDel').onclick=salesDeleteSelected;
  const allBox=$('salesAll');
  if(allBox)allBox.onclick=()=>{
    if(allBox.checked)rows.forEach(r=>salesSel.add(r.id));
    else rows.forEach(r=>salesSel.delete(r.id));
    renderSalesDesk();
  };
  $('main').querySelectorAll('[data-chk]').forEach(el=>el.onclick=()=>{
    if(el.checked)salesSel.add(el.dataset.chk);else salesSel.delete(el.dataset.chk);
  });
  $('main').querySelectorAll('[data-open]').forEach(el=>el.onclick=e=>{e.preventDefault();salesOpen(el.dataset.open);});
  $('main').querySelectorAll('[data-mgr]').forEach(el=>el.onchange=async()=>{
    const id=el.dataset.mgr;
    const manager=el.value||null;
    const row=(S.salesLeads||[]).find(x=>x.id===id);
    const patch={manager_id:manager};
    if(manager&&row&&(!row.status||row.status==='new'))patch.status='work';
    const saved=await salesPatch(id,patch);
    if(saved)renderSalesDesk();
  });
  $('main').querySelectorAll('[data-st]').forEach(el=>el.onchange=async()=>{
    const saved=await salesPatch(el.dataset.st,{status:el.value});
    if(saved)renderSalesDesk();
  });
}
