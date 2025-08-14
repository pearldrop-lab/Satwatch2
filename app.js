const VERSION='1.0.5-gh-cam-predict';
const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s));
const els={tabs:$$('.tab'),panels:$$('.panel'),installHint:$('#installHint'),
locBtn:$('#locBtn'),lat:$('#lat'),lon:$('#lon'),alt:$('#alt'),applyPos:$('#applyPos'),diagBtn:$('#diagBtn'),
catalog:$('#catalog'),search:$('#search'),refreshTLE:$('#refreshTLE'),tleStatus:$('#tleStatus'),rate:$('#rate'),
nightOnly:$('#nightOnly'),above20:$('#above20'),obsText:$('#obsText'),timeText:$('#timeText'),sunAlt:$('#sunAlt'),
tbody:document.querySelector('#satTable tbody'),empty:$('#empty'),passesList:$('#passesList'),
hours:$('#hours'),favsList:$('#favsList'),twilightOk:$('#twilightOk'),cacheTLE:$('#cacheTLE'),
installBtn:$('#installBtn'),resetBtn:$('#resetBtn'),ver:$('#ver'),geoError:$('#geoError'),
startARBtn:$('#startARBtn'), arMsgEl:$('#arMsg'), camera:$('#camera'), overlay:$('#overlay'), switchCam:$('#switchCam')};
if(els.ver) els.ver.textContent=VERSION;

let observer={lat:null,lon:null,alt:50}, tleSet=[], favs=new Set(JSON.parse(localStorage.getItem('favs')||'[]')), updateMs=+els.rate.value, timer=null;
const deg=r=>r*180/Math.PI, rad=d=>d*Math.PI/180, fmt=(n,d=1)=>isFinite(n)?(+n).toFixed(d):'—', clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function compassFromAz(az){const d=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'];return d[Math.round(((az%360)+360)%360/22.5)%16]}
function parseNorad(name){const m=name.match(/\((\d{5})\)|\b(\d{5})\b/);return m?(m[1]||m[2]):null}
function showError(msg){els.geoError.textContent=msg;els.geoError.hidden=false} function clearError(){els.geoError.hidden=true}

els.tabs.forEach(b=>b.addEventListener('click',()=>{els.tabs.forEach(x=>x.classList.remove('active'));els.panels.forEach(p=>p.classList.remove('active'));b.classList.add('active');document.getElementById(b.dataset.tab).classList.add('active')}));

async function getIPFallback(){try{let r=await fetch('https://ipapi.co/json/');let j=await r.json();if(j?.latitude&&j?.longitude)return{lat:j.latitude,lon:j.longitude,alt:+els.alt.value||50,source:'ipapi.co'};}catch(e){}try{let r=await fetch('https://ipwho.is/');let j=await r.json();if(j?.latitude&&j?.longitude)return{lat:j.latitude,lon:j.longitude,alt:+els.alt.value||50,source:'ipwho.is'};}catch(e){}return null}
async function requestLocation(){
  if(!('geolocation'in navigator)){showError('Geolocation not available.');return null;}
  try{ if(navigator.permissions?.query){const p=await navigator.permissions.query({name:'geolocation'}); if(p.state==='denied'){showError('Location denied. Safari: aA → Website Settings → Location: Allow. For PWA: Settings → [App] → Location.'); return null;}} }catch(_){}
  return new Promise(resolve=>{navigator.geolocation.getCurrentPosition(
    pos=>resolve({lat:pos.coords.latitude,lon:pos.coords.longitude,alt:pos.coords.altitude??(+els.alt.value||50),precise:true}),
    async err=>{showError(`GPS failed: ${err.message}. Trying IP…`); const ip=await getIPFallback(); if(ip){resolve({...ip,precise:false})} else {showError('Could not get location.'); resolve(null)} },
    {enableHighAccuracy:true,timeout:12000,maximumAge:0});});
}
els.locBtn.addEventListener('click', async ()=>{clearError(); if(location.protocol!=='https:'){showError('Needs HTTPS (GitHub Pages is fine).'); return;}
  const res=await requestLocation(); if(!res) return; observer=res; els.lat.value=observer.lat.toFixed(6); els.lon.value=observer.lon.toFixed(6); els.alt.value=observer.alt.toFixed(0);
  if(!res.precise) showError('Using coarse IP-based location (allow GPS for precision).'); startLoop();});
els.applyPos.addEventListener('click',()=>{const la=parseFloat(els.lat.value),lo=parseFloat(els.lon.value),al=parseFloat(els.alt.value);
  if(isFinite(la)&&isFinite(lo)){observer.lat=la;observer.lon=lo;observer.alt=isFinite(al)?al:50; startLoop()} else alert('Enter valid coordinates.')});

function tleUrlFor(g){return 'https://celestrak.org/NORAD/elements/gp.php?FORMAT=tle&GROUP='+(g||'visual')}
async function loadTLEs(){els.tleStatus.textContent='Fetching…'; try{const r=await fetch(tleUrlFor(els.catalog.value),{cache:'no-cache'}); const t=await r.text(); if(/<!doctype html>/i.test(t)) throw new Error('HTML');
const L=t.trim().split(/[\r\n]+/), out=[]; for(let i=0;i<L.length;i+=3){const n=L[i],l1=L[i+1],l2=L[i+2]; if(n&&l1&&l2) out.push({name:n,l1,l2,norad:parseNorad(n)})} tleSet=out; els.tleStatus.textContent=`Loaded ${tleSet.length} sats.`;
if(els.cacheTLE.checked) localStorage.setItem('tleCache',JSON.stringify({when:Date.now(),group:els.catalog.value,data:tleSet.slice(0,2000)}))}catch(e){const c=localStorage.getItem('tleCache'); if(c){const o=JSON.parse(c); tleSet=o.data||[]; els.tleStatus.textContent=`Offline: using cached ${tleSet.length} TLEs.`} else {els.tleStatus.textContent='Error fetching TLEs.'; tleSet=[]}}}

function sunAlt(now){ const s=SunCalc.getPosition(now,observer.lat,observer.lon); return deg(s.altitude) }
function visibleGate(now,el){ const s=sunAlt(now); els.sunAlt.textContent=fmt(s,1)+'°'; const limit=els.twilightOk?.checked?0:-6; let ok=true; if(els.nightOnly?.checked) ok=ok&&(s<=limit); if(els.above20?.checked) ok=ok&&(el>=20); return ok }

async function computePassesFor(tle, hoursAhead=12){
  const satrec=satellite.twoline2satrec(tle.l1,tle.l2); const start=new Date(); const end=new Date(start.getTime()+hoursAhead*3600*1000); const step=30*1000;
  const ogd={longitude:rad(observer.lon),latitude:rad(observer.lat),height:observer.alt/1000}; const passes=[]; let cur=[];
  for(let t=start.getTime(); t<=end.getTime(); t+=step){const now=new Date(t); const gmst=satellite.gstime(now); const pv=satellite.propagate(satrec,now); if(!pv.position) continue;
    const posEcf=satellite.eciToEcf(pv.position,gmst); const look=satellite.ecfToLookAngles(ogd,posEcf); const el=deg(look.elevation), az=deg(look.azimuth);
    if(el>0){cur.push({t:now,el,az})} else if(cur.length){const peak=cur.reduce((a,b)=>b.el>a.el?b:a,cur[0]); passes.push({name:tle.name,start:cur[0].t,peak:peak.t,peakEl:peak.el,peakAz:peak.az,end:cur[cur.length-1].t}); cur=[]}}
  if(cur.length){const peak=cur.reduce((a,b)=>b.el>a.el?b:a,cur[0]); passes.push({name:tle.name,start:cur[0].t,peak:peak.t,peakEl:peak.el,peakAz:peak.az,end:cur[cur.length-1].t})}
  const limit=els.twilightOk?.checked?0:-6; passes.forEach(p=>{const sAlt=sunAlt(p.peak); p.visible=sAlt<=limit && p.peakEl>=20}); return passes.slice(0,12);
}
async function showPassCards(tle){
  els.passesList.innerHTML = '<p class="muted">Computing…</p>';
  const list = await computePassesFor(tle, +els.hours.value);
  if(!list.length){ els.passesList.innerHTML='<p class="muted">No passes found in this window.</p>'; return; }
  els.passesList.innerHTML = list.map(p=>`<div class="card">
    <h4>${tle.name}</h4>
    <div>${p.start.toLocaleTimeString()} → ${p.end.toLocaleTimeString()}</div>
    <div>Peak ${p.peak.toLocaleTimeString()} • El ${fmt(p.peakEl,0)}° @ ${fmt(p.peakAz,0)}° ${compassFromAz(p.peakAz)}</div>
    <div class="muted">${p.visible?'Likely visible':'Probably not visible'}</div>
  </div>`).join('');
  document.querySelector('.tab[data-tab="passes"]').click();
}
function wireRowButtons(){
  els.tbody.querySelectorAll('.predictBtn').forEach(btn=>{
    btn.onclick = (e)=>{
      const tr = e.target.closest('tr');
      const id = tr?.dataset?.id;
      const tle = tleSet.find(t => (t.norad||t.name) === id);
      if (!tle){ alert('Could not find TLE for selection.'); return; }
      showPassCards(tle);
    };
  });
  els.tbody.querySelectorAll('.starBtn').forEach(b=>b.onclick=e=>{
    const id=e.target.closest('tr').dataset.id; if(favs.has(id)) favs.delete(id); else favs.add(id);
    localStorage.setItem('favs',JSON.stringify(Array.from(favs))); e.target.classList.toggle('on');
  });
}
function updateTable(){
  if(observer.lat==null){ els.tbody.innerHTML=''; els.empty.textContent='Set your location to start tracking.'; return; }
  const now=new Date(); els.timeText.textContent=now.toLocaleString(); els.obsText.textContent=`${observer.lat.toFixed(5)}, ${observer.lon.toFixed(5)} @ ${observer.alt|0} m`;
  const gmst=satellite.gstime(now), q=els.search.value.trim().toLowerCase(); const ogd={longitude:rad(observer.lon),latitude:rad(observer.lat),height:observer.alt/1000}; const rows=[];
  for(const tle of tleSet){ if(q && !tle.name.toLowerCase().includes(q) && !(tle.norad||'').includes(q)) continue; try{const satrec=satellite.twoline2satrec(tle.l1,tle.l2); const pv=satellite.propagate(satrec,now); if(!pv.position) continue;
    const posEcf=satellite.eciToEcf(pv.position,gmst); const look=satellite.ecfToLookAngles(ogd,posEcf); const az=deg(look.azimuth), el=deg(look.elevation); if(el<=0) continue;
    const obsEcf=satellite.geodeticToEcf(ogd); const rx=posEcf.x-obsEcf.x, ry=posEcf.y-obsEcf.y, rz=posEcf.z-obsEcf.z; const rng=Math.sqrt(rx*rx+ry*ry+rz*rz);
    let rr=0; if(pv.velocity){ const velEcf=satellite.eciToEcf(pv.velocity,gmst); rr=(rx*velEcf.x+ry*velEcf.y+rz*velEcf.z)/rng } rows.push({tle,az,el,rng,rr,vis:visibleGate(now,el)}) }catch(_){}
  }
  rows.sort((a,b)=>b.el-a.el);
  els.tbody.innerHTML = rows.map(r=>{ const id=r.tle.norad||r.tle.name; const starOn=favs.has(id)?'on':''; return `<tr data-id="${id}">
    <td class="star"><button class="starBtn ${starOn}" title="Favourite">★</button></td>
    <td>${r.tle.name}</td>
    <td>${fmt(r.az)}° ${compassFromAz(r.az)}</td>
    <td>${fmt(r.el)}°</td>
    <td>${fmt(r.rng,0)}</td>
    <td>${fmt(r.rr,2)}</td>
    <td>${r.vis?'Yes':'Unlikely'}</td>
    <td><button class="predictBtn">Predict</button></td>
  </tr>`}).join('');
  els.empty.textContent = rows.length ? '' : 'No satellites meet your filters.';
  wireRowButtons();
}
function startLoop(){ if(timer) clearInterval(timer); timer=setInterval(updateTable, +els.rate.value); updateTable() }

// ---- AR camera start with fallbacks + Switch Camera ----
let arStarted=false, currentStream=null, rearPref=true;
async function startCamera(videoEl, preferRear=true){
  videoEl.setAttribute('playsinline',''); videoEl.muted = true;
  const tryGet = (constraints) => navigator.mediaDevices.getUserMedia(constraints);
  let stream;
  try{ stream = await tryGet({ video: { facingMode: preferRear ? { ideal:'environment' } : 'user' } }); }
  catch(e1){
    try{ stream = await tryGet({ video: true }); }
    catch(e2){
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter(d=>d.kind==='videoinput');
      if (cams.length){
        stream = await tryGet({ video: { deviceId: { exact: cams[0].deviceId } } });
      } else { throw e2; }
    }
  }
  videoEl.srcObject = stream;
  try{ await videoEl.play(); } catch(e){ throw new Error('Camera ready but playback blocked. Tap “Enable AR” again or touch the video area.'); }
  return stream;
}
async function startAR(){
  if(arStarted) return; arStarted=true;
  arMsg('Requesting camera…');
  try{ currentStream = await startCamera(els.camera, rearPref); }
  catch(e){ arMsg('Camera failed: '+e.message+'  Tip: aA → Website Settings → Camera: Allow. For PWA: Settings → [App] → Camera.'); arStarted=false; return; }
  try{ if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function'){ const p=await DeviceOrientationEvent.requestPermission(); if(p!=='granted') arMsg('Motion not allowed. Enable “Motion & Orientation Access”.'); } }catch(_){}
  const overlay=els.overlay, ctx=overlay.getContext('2d');
  const resize=()=>{ overlay.width=overlay.clientWidth; overlay.height=overlay.clientHeight; }; window.addEventListener('resize', resize); resize();
  let heading=0, pitch=0; window.addEventListener('deviceorientation', e=>{ if(typeof e.alpha==='number') heading=e.alpha; if(typeof e.beta==='number') pitch=e.beta; });
  function project(az, el){ const w=overlay.width, h=overlay.height; const dAz=((az - heading + 540)%360)-180; return { x:(w/2)+(dAz/60)*(w/2), y:(h/2)-((el - pitch)/45)*(h/2) }; }
  function draw(){ if(!window.satellite || !observer.lat){ requestAnimationFrame(draw); return; } const now=new Date(), gmst=satellite.gstime(now);
    const ogd={longitude:rad(observer.lon),latitude:rad(observer.lat),height:observer.alt/1000};
    ctx.clearRect(0,0,overlay.width,overlay.height); let shown=0;
    for(const tle of (tleSet||[]).slice(0,300)){ try{ const s=satellite.twoline2satrec(tle.l1,tle.l2); const pv=satellite.propagate(s,now); if(!pv.position) continue;
      const pos=satellite.eciToEcf(pv.position,gmst); const look=satellite.ecfToLookAngles(ogd,pos); const az=deg(look.azimuth), el=deg(look.elevation); if(el<=0) continue;
      const {x,y}=project(az,el); if(x<-50||x>overlay.width+50||y<-50||y>overlay.height+50) continue; const size=3+Math.max(0,el)/30*6;
      ctx.globalAlpha=Math.max(.2,Math.min(1,el/60)); ctx.beginPath(); ctx.arc(x,y,size,0,Math.PI*2); ctx.fillStyle='#fff'; ctx.fill();
      if(++shown<25){ ctx.globalAlpha=0.9; ctx.font='12px system-ui,sans-serif'; ctx.fillText(tle.name.split('  ')[0], x+8, y-4); } }catch(_){}
    } ctx.globalAlpha=1; requestAnimationFrame(draw); }
  requestAnimationFrame(draw); arMsg('AR ready. Move your device to calibrate.');
}
function arMsg(t){ const el=document.getElementById('arMsg'); if(el) el.textContent=t||''; }
els.startARBtn?.addEventListener('click', async function(){ this.setAttribute('disabled','disabled'); await startAR(); });
els.switchCam?.addEventListener('click', async ()=>{ try{ currentStream?.getTracks().forEach(t=>t.stop()); rearPref=!rearPref; currentStream=await startCamera(els.camera, rearPref);
  arMsg(rearPref?'Using rear camera':'Using front camera'); }catch(e){ arMsg('Switch failed: '+e.message); } });

['refreshTLE','catalog','rate','search','nightOnly','above20','twilightOk','cacheTLE'].forEach(id=>{
  const el=els[id]; if(!el) return; const ev=id==='search'?'input':'change';
  el.addEventListener(ev, async ()=>{ if(id==='refreshTLE'||id==='catalog') await loadTLEs(); if(id==='rate'){ if(timer){ clearInterval(timer); timer=setInterval(updateTable, +els.rate.value);} } updateTable(); });
});
function startLoop(){ if(timer) clearInterval(timer); timer=setInterval(updateTable, +els.rate.value); updateTable(); }
if('serviceWorker'in navigator){ window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js')); }
(async function init(){ const cache=localStorage.getItem('tleCache'); if(cache){ try{ const obj=JSON.parse(cache); tleSet=obj.data||[]; els.tleStatus.textContent=`Cached ${tleSet.length} sats.` }catch(_){ await loadTLEs(); } } else { await loadTLEs(); } updateTable(); })();
