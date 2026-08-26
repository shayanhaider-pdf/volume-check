const $ = (id) => document.getElementById(id);
const els = {
  meterCard: $('meterCard'), dbValue: $('dbValue'), statePill: $('statePill'), statusText: $('statusText'),
  levelFill: $('levelFill'), thresholdMarker: $('thresholdMarker'), thresholdLabel: $('thresholdLabel'),
  thresholdRange: $('thresholdRange'), thresholdValue: $('thresholdValue'), loudDelay: $('loudDelay'), quietDelay: $('quietDelay'),
  listenBtn: $('listenBtn'), actionsList: $('actionsList'), addActionBtn: $('addActionBtn'), actionDialog: $('actionDialog'),
  shortcutDialog: $('shortcutDialog'), shortcutLoudName: $('shortcutLoudName'), shortcutQuietName: $('shortcutQuietName'), saveShortcutBtn: $('saveShortcutBtn'),
  settingsBtn: $('settingsBtn'), settingsDialog: $('settingsDialog'), calibrationRange: $('calibrationRange'), calibrationValue: $('calibrationValue'),
  alertVolumeRange: $('alertVolumeRange'), alertVolumeValue: $('alertVolumeValue'), face: $('face')
};

const defaults = { threshold: 70, loudDelay: 1, quietDelay: 1.5, calibration: 94, alertVolume: .55,
  actions: [{type:'classical'},{type:'vibrate'},{type:'flash'}] };
let settings = loadSettings();
let audioContext, analyser, micStream, sourceNode, frameId;
let monitoring = false, alerting = false, aboveSince = null, belowSince = null;
let activeAudioNodes = [], activeTimers = [], flashEl = null;

function loadSettings(){
  try { return {...defaults, ...JSON.parse(localStorage.getItem('volumeCheckSettings') || '{}')}; }
  catch { return {...defaults}; }
}
function saveSettings(){ localStorage.setItem('volumeCheckSettings', JSON.stringify(settings)); }
function clamp(v,min,max){ return Math.min(max, Math.max(min,v)); }
function applySettings(){
  els.thresholdRange.value=settings.threshold; els.thresholdValue.textContent=settings.threshold;
  els.loudDelay.value=String(settings.loudDelay); els.quietDelay.value=String(settings.quietDelay);
  els.calibrationRange.value=settings.calibration; els.calibrationValue.textContent=settings.calibration;
  els.alertVolumeRange.value=Math.round(settings.alertVolume*100); els.alertVolumeValue.textContent=Math.round(settings.alertVolume*100);
  updateThresholdVisual(); renderActions();
}
function updateThresholdVisual(){
  const min=40,max=110,pct=((settings.threshold-min)/(max-min))*100;
  els.thresholdMarker.style.left=`${pct}%`; els.thresholdLabel.textContent=`limit ${settings.threshold} dB`;
}

const actionMeta = {
  classical:['🎻','Classical calm','Original, generated in-browser melody'],
  horn:['📣','Horn alert','Repeating two-tone alert'],
  vibrate:['📳','Vibrate','Haptic pattern where supported'],
  flash:['✨','Screen pulse','Animated visual cue'],
  shortcut:['⚡️','iPhone Shortcut','Runs a named Shortcut']
};
function renderActions(){
  els.actionsList.innerHTML='';
  if(!settings.actions.length){ els.actionsList.innerHTML='<p class="helper">No actions yet. Add one or more things to happen together.</p>'; return; }
  settings.actions.forEach((action,index)=>{
    const [emoji,title,sub]=actionMeta[action.type];
    const row=document.createElement('div'); row.className='action-row';
    const detail=action.type==='shortcut' ? `${action.loudName || 'Unnamed'}${action.quietName?` → quiet: ${action.quietName}`:''}` : sub;
    row.innerHTML=`<div class="action-emoji">${emoji}</div><div class="action-copy"><strong>${title}</strong><small>${escapeHtml(detail)}</small></div><button class="remove-action" aria-label="Remove action">×</button>`;
    row.querySelector('button').addEventListener('click',()=>{settings.actions.splice(index,1);saveSettings();renderActions();});
    els.actionsList.appendChild(row);
  });
}
function escapeHtml(s=''){ return s.replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c])); }

els.thresholdRange.addEventListener('input',e=>{settings.threshold=+e.target.value;els.thresholdValue.textContent=settings.threshold;updateThresholdVisual();saveSettings();});
els.loudDelay.addEventListener('change',e=>{settings.loudDelay=+e.target.value;saveSettings();});
els.quietDelay.addEventListener('change',e=>{settings.quietDelay=+e.target.value;saveSettings();});
els.calibrationRange.addEventListener('input',e=>{settings.calibration=+e.target.value;els.calibrationValue.textContent=settings.calibration;saveSettings();});
els.alertVolumeRange.addEventListener('input',e=>{settings.alertVolume=+e.target.value/100;els.alertVolumeValue.textContent=e.target.value;saveSettings();});
els.settingsBtn.addEventListener('click',()=>els.settingsDialog.showModal());
els.addActionBtn.addEventListener('click',()=>els.actionDialog.showModal());

document.querySelectorAll('.picker-option').forEach(btn=>btn.addEventListener('click',e=>{
  e.preventDefault(); const type=btn.value; els.actionDialog.close();
  if(type==='shortcut'){ els.shortcutLoudName.value='';els.shortcutQuietName.value='';els.shortcutDialog.showModal();return; }
  settings.actions.push({type}); saveSettings(); renderActions();
}));
els.saveShortcutBtn.addEventListener('click',e=>{
  const loudName=els.shortcutLoudName.value.trim(); if(!loudName){e.preventDefault();els.shortcutLoudName.focus();return;}
  settings.actions.push({type:'shortcut',loudName,quietName:els.shortcutQuietName.value.trim()});saveSettings();renderActions();
});

els.listenBtn.addEventListener('click',()=> monitoring ? stopListening() : startListening());
async function startListening(){
  try{
    micStream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false},video:false});
    audioContext=new (window.AudioContext||window.webkitAudioContext)(); await audioContext.resume();
    analyser=audioContext.createAnalyser(); analyser.fftSize=2048; analyser.smoothingTimeConstant=.3;
    sourceNode=audioContext.createMediaStreamSource(micStream); sourceNode.connect(analyser);
    monitoring=true; alerting=false; aboveSince=null; belowSince=null;
    els.listenBtn.textContent='⏹ Stop Listening'; els.listenBtn.classList.add('stop'); setState('listening','Listening','We’re listening for volume only.');
    tick();
  }catch(err){
    console.error(err); setState('alert','Microphone needed','Allow microphone access in Safari settings, then try again.');
  }
}
async function stopListening(){
  monitoring=false; cancelAnimationFrame(frameId); stopAlertActions(false);
  micStream?.getTracks().forEach(t=>t.stop()); sourceNode?.disconnect();
  if(audioContext && audioContext.state!=='closed') await audioContext.close();
  audioContext=null; analyser=null; micStream=null; sourceNode=null; aboveSince=null; belowSince=null;
  els.dbValue.textContent='--'; els.levelFill.style.width='0%'; els.listenBtn.textContent='🎧 Start Listening'; els.listenBtn.classList.remove('stop');
  setState('idle','Ready','Tap Start Listening when you want a calm-volume check.');
}
function tick(now=performance.now()){
  if(!monitoring||!analyser)return;
  const data=new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(data);
  let sum=0; for(const x of data) sum+=x*x; const rms=Math.sqrt(sum/data.length);
  const dbfs=rms>0?20*Math.log10(rms):-100; const estimatedDb=clamp(Math.round(dbfs+settings.calibration),30,120);
  updateMeter(estimatedDb); processThreshold(estimatedDb,now); frameId=requestAnimationFrame(tick);
}
function updateMeter(db){
  els.dbValue.textContent=db; const pct=clamp(((db-40)/(110-40))*100,0,100); els.levelFill.style.width=`${pct}%`;
  const energy=clamp((db-40)/60,0,1); document.querySelector('.orb-1').style.transform=`scale(${1+energy*.16})`;
  document.querySelector('.orb-2').style.transform=`scale(${1+energy*.11})`; document.querySelector('.orb-3').style.transform=`scale(${1+energy*.07})`;
}
function processThreshold(db,now){
  if(db>settings.threshold){
    belowSince=null; if(aboveSince===null)aboveSince=now;
    const elapsed=(now-aboveSince)/1000;
    if(!alerting){
      if(elapsed>=settings.loudDelay) startAlertActions();
      else setState('warning','Getting loud',`Above your limit for ${elapsed.toFixed(1)}s of ${settings.loudDelay}s.`);
    }
  }else{
    aboveSince=null; if(alerting){
      if(belowSince===null)belowSince=now; const elapsed=(now-belowSince)/1000;
      if(elapsed>=settings.quietDelay) stopAlertActions(true);
      else setState('warning','Almost calm',`Keep it below the limit for ${(settings.quietDelay-elapsed).toFixed(1)}s more.`);
    }else{ belowSince=null; setState('listening','Nice & calm','You’re below the selected volume limit.'); }
  }
}
function setState(cls,label,text){
  els.statePill.className=`state-pill ${cls}`; els.statePill.textContent=label; els.statusText.textContent=text;
  els.face.textContent=cls==='alert'?'⌢':cls==='warning'?'•ᴗ•':'◡'; els.meterCard.classList.toggle('alerting',cls==='alert');
}
function startAlertActions(){
  alerting=true; setState('alert','Too loud','Volume stayed above your limit. Calm actions are running.');
  settings.actions.forEach(action=>{
    if(action.type==='classical') startClassical();
    if(action.type==='horn') startHorn();
    if(action.type==='vibrate' && navigator.vibrate) navigator.vibrate([180,100,180,400]);
    if(action.type==='flash') startFlash();
    if(action.type==='shortcut' && action.loudName) runShortcut(action.loudName,'too-loud');
  });
}
function stopAlertActions(runQuietShortcut=true){
  if(!alerting && !activeAudioNodes.length && !flashEl)return;
  alerting=false; activeAudioNodes.forEach(n=>{try{n.stop?.()}catch{}try{n.disconnect?.()}catch{}}); activeAudioNodes=[];
  activeTimers.forEach(clearInterval); activeTimers=[]; if(navigator.vibrate)navigator.vibrate(0);
  flashEl?.remove();flashEl=null;
  if(runQuietShortcut) settings.actions.filter(a=>a.type==='shortcut'&&a.quietName).forEach(a=>runShortcut(a.quietName,'quiet-again'));
  if(monitoring)setState('listening','Nice & calm','Back below the limit. Actions stopped.');
}
function makeTone(freq,start,duration,gain=.12,type='sine'){
  if(!audioContext)return; const osc=audioContext.createOscillator(),amp=audioContext.createGain();
  osc.type=type;osc.frequency.value=freq; amp.gain.setValueAtTime(0,start);amp.gain.linearRampToValueAtTime(gain*settings.alertVolume,start+.025);amp.gain.exponentialRampToValueAtTime(.0001,start+duration);
  osc.connect(amp).connect(audioContext.destination);osc.start(start);osc.stop(start+duration+.03);activeAudioNodes.push(osc,amp);
}
function classicalPhrase(){
  if(!audioContext)return; const now=audioContext.currentTime+.03; const notes=[523.25,659.25,783.99,659.25,587.33,698.46,880,698.46];
  notes.forEach((f,i)=>makeTone(f,now+i*.22,.32,.10,'sine'));
}
function startClassical(){ classicalPhrase(); activeTimers.push(setInterval(classicalPhrase,2100)); }
function startHorn(){
  if(!audioContext)return; const beep=()=>{const now=audioContext.currentTime+.02;makeTone(392,now,.22,.16,'square');makeTone(523.25,now+.26,.22,.14,'square');};
  beep(); activeTimers.push(setInterval(beep,1100));
}
function startFlash(){ flashEl=document.createElement('div');flashEl.className='screen-flash';document.body.appendChild(flashEl); }
function runShortcut(name,state){
  const url=`shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(`Volume Check: ${state}`)}`;
  const a=document.createElement('a');a.href=url;a.style.display='none';document.body.appendChild(a);a.click();setTimeout(()=>a.remove(),1000);
}

if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(console.warn));
applySettings();
