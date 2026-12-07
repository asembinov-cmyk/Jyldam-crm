/* «ВОЙТИ КАК СОТРУДНИК» — только администратору (07.12.2026).
   Меню «⋯» у сотрудника → «Войти как сотрудник». Edge Function `impersonate` проверяет, что
   зовёт администратор, и выпускает одноразовый вход на аккаунт сотрудника; браузер меняет на
   него сессию. Сессия администратора сохраняется в localStorage (impBack) и возвращается
   кнопкой «Вернуться в свой аккаунт» в полосе наверху (и кнопкой «Выйти»).
   Пока идёт вход под чужим аккаунтом, CRM не пишет «открыл CRM» в журнал входов и не
   выводит телефон станции на линию — иначе звонки сотрудника уходили бы в браузер админа. */
const IMP_KEY='impBack';
function impGet(){try{const v=JSON.parse(localStorage.getItem(IMP_KEY)||'null');return v&&v.refresh_token?v:null;}catch(e){return null;}}
function impActive(){return !!impGet();}

async function impLoginAs(id){
  if(!isAdmin()){toast('Только администратору');return;}
  if(impActive()){toast('Сначала вернитесь в свой аккаунт');return;}
  const u=(S.profiles||[]).find(p=>p.id===id);
  const nm=u?(u.full_name||u.email||''):'';
  if(S.me&&id===S.me.id){toast('Это ваш аккаунт');return;}
  if(!confirm(`Войти в CRM под аккаунтом «${nm}»?\n\nВы увидите CRM так, как видит этот сотрудник, и всё, что сделаете, запишется от его имени. Вход попадёт в журнал действий. Вернуться — кнопкой «Вернуться в свой аккаунт» наверху.`))return;
  const {data:s0}=await sb.auth.getSession();
  const mine=s0&&s0.session;
  if(!mine){toast('Нет вашей сессии — войдите заново');return;}
  toast('Входим как «'+nm+'»…');
  const r=await callEdge('impersonate',{user_id:id});
  if(!r||!r.token_hash){alert('Не удалось войти: '+((r&&r.error)||'нет ответа'));return;}
  // свою сессию — в сторону, ДО смены: после verifyOtp клиент заменит её чужой
  try{localStorage.setItem(IMP_KEY,JSON.stringify({access_token:mine.access_token,refresh_token:mine.refresh_token,admin_id:S.me&&S.me.id,admin_name:S.me&&(S.me.full_name||S.me.email)||'',as_id:id,as_name:r.name||nm,at:Date.now()}));}catch(e){}
  try{if(typeof sfShutdown==='function')sfShutdown();}catch(e){}
  const {error}=await sb.auth.verifyOtp({token_hash:r.token_hash,type:'magiclink'});
  if(error){
    // сессию админа клиент не трогал — просто забываем сохранённую копию
    try{localStorage.removeItem(IMP_KEY);}catch(e){}
    alert('Не удалось войти: '+error.message);return;
  }
  location.reload();
}

async function impReturn(){
  const b=impGet();
  if(!b){location.reload();return;}
  try{if(typeof sfShutdown==='function')sfShutdown();}catch(e){}
  // чужую сессию закрываем только в этом браузере (scope local): у самого сотрудника вход остаётся
  try{await sb.auth.signOut({scope:'local'});}catch(e){}
  const {error}=await sb.auth.setSession({access_token:b.access_token,refresh_token:b.refresh_token});
  try{localStorage.removeItem(IMP_KEY);}catch(e){}
  if(error){alert('Сессия администратора истекла — войдите заново паролем.');}
  location.reload();
}

// полоса наверху, пока сидим под чужим аккаунтом (зовётся из enterApp)
function impBanner(){
  const b=impGet();
  if(!b)return;
  // зашли под своим же аккаунтом (сессия администратора вернулась иначе) — копия больше не нужна
  if(S.me&&b.admin_id&&S.me.id===b.admin_id){try{localStorage.removeItem(IMP_KEY);}catch(e){}return;}
  let bar=document.getElementById('impBar');
  if(!bar){bar=document.createElement('div');bar.id='impBar';bar.className='imp-bar';document.body.prepend(bar);}
  bar.innerHTML=`<span>👁 Вы вошли как <b>${esc((S.me&&(S.me.full_name||S.me.email))||b.as_name||'')}</b> · действия записываются от его имени</span><button type="button" id="impBack">← Вернуться в свой аккаунт${b.admin_name?' ('+esc(b.admin_name)+')':''}</button>`;
  document.body.classList.add('imp-on');
  document.getElementById('impBack').onclick=()=>impReturn();
}
