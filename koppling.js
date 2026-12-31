/* Kopplar Knivsöder till Supabase: inloggning, recept, bilder och import. */
(()=>{
const KEY='knivsoder-auth';
/* Inloggningen sparas på två ställen, för iPhone kan tappa det ena när appen stängs hastigt. Den nyaste gäller. */
const lada=new Promise(y=>{setTimeout(()=>y(null),1500);try{const q=indexedDB.open('knivsoder',1);q.onupgradeneeded=()=>q.result.createObjectStore('s');q.onsuccess=()=>y(q.result);q.onerror=()=>y(null)}catch(e){y(null)}});
const lasLada=async k=>{const d=await lada;return d?new Promise(y=>{setTimeout(()=>y(null),1500);try{const q=d.transaction('s').objectStore('s').get(k);q.onsuccess=()=>y(q.result||null);q.onerror=()=>y(null)}catch(e){y(null)}}):null};
const skrivLada=async(k,o)=>{const d=await lada;if(d)await new Promise(y=>{setTimeout(y,1500);try{const t=d.transaction('s','readwrite',{durability:'strict'});t.objectStore('s').put(o,k);t.oncomplete=t.onerror=t.onabort=()=>y()}catch(e){y()}})};
const lager={
  async getItem(k){let v=null,t=0;try{v=localStorage.getItem(k);t=+localStorage.getItem(k+'-tid')||0}catch(e){}const b=await lasLada(k);if(!b||b.t<t||b.t===t&&v!=null){if(v!=null&&!b)skrivLada(k,{v,t});return v}if(b.v!=null)try{localStorage.setItem(k,b.v);localStorage.setItem(k+'-tid',b.t)}catch(e){}return b.v},
  async setItem(k,v){const t=Date.now();try{localStorage.setItem(k,v);localStorage.setItem(k+'-tid',t)}catch(e){}await skrivLada(k,{v,t})},
  async removeItem(k){const t=Date.now();try{localStorage.removeItem(k);localStorage.setItem(k+'-tid',t)}catch(e){}await skrivLada(k,{v:null,t})}
};
try{navigator.storage?.persist?.().catch(()=>{})}catch(e){}
const hade=lager.getItem(KEY).catch(()=>null);
const sb=supabase.createClient(KNIVSODER.url,KNIVSODER.key,{auth:{storageKey:KEY,storage:lager}});
let user=null,open;const inne=new Promise(y=>open=y);
const laddad=new Set(),cols={},subs={},urls=new Map(),DAG=864e5;
const ok=({data,error})=>{if(error)throw error;return data};
const $=i=>document.getElementById(i);

/* ---------- bilder ---------- */
const urlKey=()=>'ks-bild-'+user.id;
function readUrls(){try{for(const[k,v]of JSON.parse(localStorage.getItem(urlKey())||'[]'))if(v.t>Date.now()+DAG)urls.set(k,v)}catch(e){}}
async function sign(ids){
  ids=[...new Set(ids)].filter(i=>i&&!(urls.get(i)?.t>Date.now()+DAG));
  for(let n=0;n<ids.length;n+=100){
    const l=ok(await sb.storage.from('bilder').createSignedUrls(ids.slice(n,n+100).map(i=>user.id+'/'+i),7*86400));
    l.forEach((x,k)=>{if(x.signedUrl)urls.set(ids[n+k],{u:x.signedUrl,t:Date.now()+7*DAG})});
  }
  if(ids.length)try{localStorage.setItem(urlKey(),JSON.stringify([...urls]))}catch(e){}
}
window.ksBild=id=>urls.get(id)?.u||'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const assets={
  async upload(f){const id=crypto.randomUUID();ok(await sb.storage.from('bilder').upload(user.id+'/'+id,f,{contentType:f.type||'image/jpeg',cacheControl:'31536000'}));await sign([id]);return{id}},
  async delete(id){ok(await sb.storage.from('bilder').remove([user.id+'/'+id]))}
};

/* ---------- recept, kokböcker och listor ---------- */
const emit=c=>{if(!laddad.has(c))return;const docs=[...cols[c]].map(([id,d])=>({id,data:()=>structuredClone(d)}));for(const f of subs[c]||[])f({docs})};
let skriver=0;
async function pull(c){
  const v=skriver,m=new Map();
  for(let n=0;;n+=500){const l=ok(await sb.from('docs').select('id,data').eq('col',c).order('id').range(n,n+499));for(const x of l)m.set(x.id,x.data);if(l.length<500)break}
  if(c==='recipes')await sign([...m.values()].flatMap(r=>[r.photo,...(r.pages||[])])).catch(()=>{});
  if(v!==skriver)return pull(c);
  const lika=laddad.has(c)&&JSON.stringify([...cols[c]])===JSON.stringify([...m]);
  cols[c]=m;laddad.add(c);if(!lika)emit(c);
}
const skriv=async f=>{skriver++;try{return await f()}finally{skriver++}};
const db={
  doc(p){const i=p.indexOf('/'),c=p.slice(0,i),id=p.slice(i+1),m=()=>cols[c]||(cols[c]=new Map());return{
    set:o=>skriv(async()=>{ok(await sb.from('docs').upsert({user_id:user.id,col:c,id,data:o,updated_at:new Date().toISOString()}));m().set(id,structuredClone(o));emit(c)}),
    update:o=>skriv(async()=>{if(!ok(await sb.rpc('doc_patch',{p_col:c,p_id:id,p_data:o})))throw new Error('finns inte');m().set(id,{...m().get(id),...structuredClone(o)});emit(c)}),
    delete:()=>skriv(async()=>{ok(await sb.from('docs').delete().eq('col',c).eq('id',id));m().delete(id);emit(c)})
  }},
  collection:c=>({onSnapshot(f,fel){(subs[c]??=[]).push(f);pull(c).catch(e=>fel?.(e))}})
};
let senast=0;
const uppdatera=()=>{if(!user||document.hidden||Date.now()-senast<4000)return;senast=Date.now();for(const c in subs)pull(c).catch(()=>{})};
addEventListener('focus',uppdatera);document.addEventListener('visibilitychange',uppdatera);

/* Ny version: hämta den när appen öppnas eller tas fram, men aldrig mitt i en import eller när något är ifyllt. */
const minVersion=document.querySelector('meta[name=version]')?.content;let kollad=0;
async function nyVersion(){
  if(!minVersion||document.hidden||Date.now()-kollad<30000)return;kollad=Date.now();
  try{
    const r=await fetch('./?v='+Date.now(),{cache:'no-store'}),v=r.ok&&(await r.text()).match(/<meta name="version" content="([^"]+)"/)?.[1];
    if(!v||v===minVersion||sessionStorage.getItem('ks-ny')===v)return;
    const upptagen=document.querySelector('.shade,.cook,.crop,#login,.jb')||document.body.classList.contains('bz')||[...document.querySelectorAll('input:not([type=file]),textarea')].some(e=>e.value.trim());
    if(upptagen)return;
    sessionStorage.setItem('ks-ny',v);await fetch(location.pathname,{cache:'reload'});location.reload();
  }catch(e){}
}
addEventListener('load',()=>setTimeout(nyVersion,800));document.addEventListener('visibilitychange',nyVersion);

/* ---------- import ---------- */
async function server(body){
  const{data,error}=await sb.functions.invoke('import',{body});
  if(error){let m;try{m=await error.context.json()}catch(e){}throw{msg:m?.msg||'Importen går inte att nå just nu. Försök igen om en stund.'}}
  return data;
}
const b64=f=>new Promise((y,n)=>{const r=new FileReader();r.onload=()=>y(r.result.split(',')[1]);r.onerror=n;r.readAsDataURL(f)});
window.ksImport={
  sida:url=>server({gor:'sida',url}),
  bild:url=>server({gor:'bild',url}),
  recept:async(text,gloss,images)=>server({gor:'recept',text,gloss,bilder:await Promise.all((images||[]).map(async f=>({typ:f.type,data:await b64(f)})))}),
  forslag:o=>server({gor:'forslag',...o})
};
const sample={limits:async()=>({images:{maxCount:8}})};
window.claude={use:n=>inne.then(()=>({db,assets,sample})[n]||null)};

/* ---------- inloggning ---------- */
const esc=s=>String(s).replace(/[&<>"]/g,c=>'&#'+c.charCodeAt(0)+';');
let epost='';
function login(steg,fel){
  let d=$('login');if(!d){d=document.createElement('div');d.id='login';document.body.append(d)}
  d.innerHTML=`<img src="logo.webp" alt="Knivsöder"><form>${steg==='kod'?`<h1>Kolla mejlen</h1><p>Vi har skickat en kod till ${esc(epost)}.</p><label>Kod<input id="kod" inputmode="numeric" autocomplete="one-time-code" maxlength="10" required></label><button class="main">Logga in</button><button type="button" class="las">Byt mejladress</button>`:`<h1>Logga in</h1><p>Skriv din mejladress så skickar vi en kod.</p><label>Mejladress<input id="epost" type="email" autocomplete="email" value="${esc(epost)}" required></label><button class="main">Skicka kod</button>`}<p role="alert">${esc(fel||'')}</p></form>`;
  const f=d.querySelector('form'),b=d.querySelector('.main');d.querySelector('.las')?.addEventListener('click',()=>login('epost'));
  f.onsubmit=async e=>{e.preventDefault();b.disabled=true;
    if(steg==='kod'){const{error}=await sb.auth.verifyOtp({email:epost,token:$('kod').value.replace(/\D/g,''),type:'email'});if(error)login('kod','Koden stämmer inte eller är för gammal.')}
    else{epost=$('epost').value.trim();const{error}=await sb.auth.signInWithOtp({email:epost,options:{shouldCreateUser:false,emailRedirectTo:location.origin+location.pathname}});
      if(!error)return login('kod');
      login('epost',error.status===429?'För många försök. Vänta en stund och prova igen.':/signup|not allowed|not found/i.test(error.message)?'Den adressen är inte inbjuden än. Be Tove lägga till dig.':'Koden gick inte att skicka. Försök igen om en stund.')}
  };
  d.querySelector('input').focus();
}
sb.auth.onAuthStateChange((h,s)=>setTimeout(()=>{
  if(s?.user){if(user&&user.id!==s.user.id)return location.reload();if(user)return;user=s.user;readUrls();$('login')?.remove();open();$('konto').hidden=false}
  else if(user)location.reload();
  else ingen();
}));
/* Ingen inloggning just nu: visa bara formuläret om det verkligen inte finns någon sparad. Annars är det nätet. */
let vantar=0;
const vanta=()=>{const m=$('app');if(m&&!user)m.innerHTML='<p class="w soft" style="padding-block:32px">Får ingen kontakt med servern. Försöker igen …</p>'};
async function ingen(){
  if(user||$('login'))return;
  if(await lager.getItem(KEY)){vanta();clearTimeout(vantar);vantar=setTimeout(async()=>{if(user)return;try{if((await fetch(KNIVSODER.url+'/auth/v1/health',{headers:{apikey:KNIVSODER.key},cache:'no-store'})).ok&&!user)return location.reload()}catch(e){}if(!user)ingen()},4000);return}
  if(user||$('login'))return;
  login('epost',await hade?'Den sparade inloggningen gäller inte längre. Logga in igen.':'');
}
setTimeout(async()=>{if(!user&&!$('login')&&await hade)vanta()},7000);

/* ---------- konto och säkerhetskopia ---------- */
const tillData=b=>new Promise((y,n)=>{const r=new FileReader();r.onload=()=>y(r.result);r.onerror=n;r.readAsDataURL(b)});
async function spara(say){
  const ut={app:'knivsoder',version:1,skapad:new Date().toISOString(),docs:[],bilder:{}};let borta=0;
  for(const c of['recipes','books','shopping','links','glossary']){await pull(c);for(const[id,data]of cols[c]||[])ut.docs.push({col:c,id,data})}
  const ids=[...new Set(ut.docs.filter(d=>d.col==='recipes').flatMap(d=>[d.data.photo,...(d.data.pages||[])]).filter(Boolean))];
  for(const[n,i]of ids.entries()){say('Hämtar bild '+(n+1)+' av '+ids.length);try{ut.bilder[i]=await tillData(ok(await sb.storage.from('bilder').download(user.id+'/'+i)))}catch(e){borta++}}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(ut)],{type:'application/json'}));a.download='knivsoder-'+ut.skapad.slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),6e4);
  say('Säkerhetskopian är sparad.'+(borta?' '+borta+' bilder kunde inte hämtas.':''));
}
async function lasIn(f,say){
  let k;try{k=JSON.parse(await f.text())}catch(e){}
  if(k?.app!=='knivsoder'||!Array.isArray(k.docs))return say('Det där är inte en säkerhetskopia från Knivsöder.');
  const finns=new Set();for(let n=0;;n+=1000){const l=ok(await sb.storage.from('bilder').list(user.id,{limit:1000,offset:n}));l.forEach(x=>finns.add(x.name));if(l.length<1000)break}
  const ids=Object.keys(k.bilder||{}).filter(i=>/^[\w.-]{1,120}$/.test(i)&&!finns.has(i));let fel=0;
  for(const[n,i]of ids.entries()){say('Laddar upp bild '+(n+1)+' av '+ids.length);try{const b=await(await fetch(k.bilder[i])).blob();ok(await sb.storage.from('bilder').upload(user.id+'/'+i,b,{contentType:b.type,cacheControl:'31536000'}))}catch(e){fel++}}
  say('Sparar recepten');
  for(let n=0;n<k.docs.length;n+=50)ok(await sb.from('docs').upsert(k.docs.slice(n,n+50).map(d=>({user_id:user.id,col:d.col,id:d.id,data:d.data}))));
  for(const c in subs)await pull(c);
  say(k.docs.filter(d=>d.col==='recipes').length+' recept är inlästa.'+(fel?' '+fel+' bilder gick inte att ladda upp.':''));
}
function konto(){
  const d=document.createElement('div');d.className='shade';
  d.innerHTML=`<div class="sheet" role="dialog" aria-modal="true" aria-label="Konto"><div class="top"><h2>Konto</h2><button data-k="x">Stäng</button></div><p class="soft">${esc(user.email)}</p><button class="opt" data-k="spara"><span>Spara säkerhetskopia<small>Alla recept, kokböcker och bilder i en fil</small></span></button><button class="opt" data-k="las"><span>Läs in säkerhetskopia<small>Recept med samma id ersätts, inget tas bort</small></span></button><button class="opt" data-k="ut"><span>Logga ut</span></button><p role="status"></p><input type="file" accept=".json,application/json" hidden></div>`;
  document.body.append(d);const say=t=>d.querySelector('[role=status]').textContent=t,fil=d.querySelector('input');let upptagen=false;
  const kor=async f=>{upptagen=true;try{await f()}catch(e){say('Det gick inte. Försök igen.')}upptagen=false};
  fil.onchange=()=>{const f=fil.files[0];fil.value='';if(f)kor(()=>lasIn(f,say))};
  d.onclick=e=>{e.stopPropagation();const k=e.target.closest('[data-k]')?.dataset.k;if(upptagen)return;if(k==='x'||e.target===d)d.remove();else if(k==='spara')kor(()=>spara(say));else if(k==='las')fil.click();else if(k==='ut')sb.auth.signOut({scope:'local'})};
}
addEventListener('DOMContentLoaded',()=>$('konto').addEventListener('click',konto));
})();
