const $=s=>document.querySelector(s), api=window.framebox;
const {MAX_SPEED,MAX_BUNCH_STRETCH,MIN_OUTPUT_DURATION,clamp,retained,cutsNormalized,viewZoom,LINEAR_CURVE,bunchTime,bunchSource,editedDuration,previewMap}=window.FrameboxMath;
let items=[],ratio=0,region=null,recording=false,started=0,timer=null,edit=null,saving=false,history=[],tool='scrub',gesture=null,thumbs=[],thumbToken=0;
let savedRegions = [];
let displayLayout = [];
const player=$('#player'), canvas=$('#timeline'), ctx=canvas.getContext('2d');
const speedMenu=$('#speed'), customSpeed=$('#custom-speed'), speedDialog=$('#speed-dialog');
customSpeed.max=String(MAX_SPEED);
const MAX_NATIVE_RATE=16;
const clock=t=>{t=Math.max(0,t||0);return `${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(1).padStart(4,'0')}`;};
let toastTimer;
let menuItem=null,pendingDelete=null,deleting=false;
let checkingFiles=false,importing=false;
async function removeMissingRecordings(){
  if(checkingFiles||saving||deleting||importing)return;
  checkingFiles=true;
  try{
    const checkedIds=items.map(item=>item.id);
    const names=await api.recordingFiles();
    if(!names||saving||deleting||importing)return;
    const present=new Set(names);
    const missing=new Set(checkedIds.filter(id=>!present.has(id)));
    if(names.some(id=>!items.some(item=>item.id===id))){
      const result=await api.library();
      if(saving||deleting||importing)return;
      items=result.items;renderLibrary();
    }
    if(!missing.size)return;
    items=items.filter(item=>!missing.has(item.id));
    if(menuItem&&missing.has(menuItem.id))closeRecordingMenu();
    if(pendingDelete&&missing.has(pendingDelete.id)){
      pendingDelete=null;$('#delete-dialog').close();
    }
    if(edit&&missing.has(edit.item.id)){
      $('#discard-dialog').close();leaveEditor();
      toast('This video was removed from the recordings folder.');
    }else renderLibrary();
  }finally{checkingFiles=false;}
}
// Keep the current library if the folder is temporarily inaccessible; retry next time.
const checkRecordingFiles=()=>removeMissingRecordings().catch(()=>{});
setInterval(checkRecordingFiles,2000);
addEventListener('focus',checkRecordingFiles);
function closeRecordingMenu(){$('#recording-menu').hidden=true;menuItem=null;}
function recordingMenu(item,x,y){
  if(recording||saving||deleting)return;
  menuItem=item;const menu=$('#recording-menu');menu.hidden=false;
  menu.style.left=clamp(x,4,innerWidth-menu.offsetWidth-4)+'px';menu.style.top=clamp(y,4,innerHeight-menu.offsetHeight-4)+'px';
  $('#copy-recording').focus();
}
$('#copy-recording').onclick=safe(async()=>{
  const item=menuItem;closeRecordingMenu();if(!item)return;
  await api.copyRecording(item.id);toast('Video file copied to clipboard.');
});
$('#delete-recording').onclick=()=>{
  pendingDelete=menuItem;closeRecordingMenu();if(!pendingDelete)return;
  $('#delete-name').textContent=new Date(pendingDelete.created).toLocaleString()+` · ${clock(pendingDelete.duration)}`;
  $('#delete-dialog').showModal();$('#cancel-delete').focus();
};
$('#cancel-delete').onclick=()=>{if(deleting)return;pendingDelete=null;$('#delete-dialog').close();};
$('#delete-dialog').addEventListener('cancel',e=>{if(deleting)e.preventDefault();else pendingDelete=null;});
$('#confirm-delete').onclick=safe(async()=>{
  if(!pendingDelete||deleting)return;const item=pendingDelete;deleting=true;
  $('#confirm-delete').disabled=true;$('#cancel-delete').disabled=true;
  try{
    for(const v of document.querySelectorAll('.card video')){v.pause();v.removeAttribute('src');v.load();}
    await api.deleteRecording(item.id);items=items.filter(i=>i.id!==item.id);pendingDelete=null;
    $('#delete-dialog').close();toast('Video removed from recordings folder and moved to the Recycle Bin.');
  }finally{renderLibrary();deleting=false;$('#confirm-delete').disabled=false;$('#cancel-delete').disabled=false;}
});
addEventListener('pointerdown',e=>{if(!$('#recording-menu').contains(e.target))closeRecordingMenu();});
function toast(message){$('#toast').textContent=message;$('#toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').hidden=true,5500);}
function safe(action){return async(...args)=>{try{return await action(...args);}catch(error){toast(error.message.replace(/^Error invoking remote method '[^']+': Error: /,''));}};}
function svgElement(name, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  return element;
}
function createRegionPreview(saved) {
  const preview = svgElement('svg', {
    class: 'saved-region-preview',
    preserveAspectRatio: 'xMidYMid meet',
    role: 'img',
    'aria-label': 'Monitor arrangement with saved recording area highlighted'
  });
  if (!displayLayout.length) return preview;

  const left = Math.min(...displayLayout.map(display => display.x));
  const top = Math.min(...displayLayout.map(display => display.y));
  const right = Math.max(...displayLayout.map(display => display.x + display.width));
  const bottom = Math.max(...displayLayout.map(display => display.y + display.height));
  const padding = Math.max(right - left, bottom - top) * 0.025;
  preview.setAttribute('viewBox', `${left - padding} ${top - padding} ${right - left + padding * 2} ${bottom - top + padding * 2}`);

  for (const display of displayLayout) {
    preview.append(svgElement('rect', {
      class: 'region-monitor',
      'data-display-id': display.id,
      x: display.x, y: display.y, width: display.width, height: display.height,
      'vector-effect': 'non-scaling-stroke'
    }));
  }
  const target = displayLayout.find(display => display.id === saved.displayId);
  if (target) {
    preview.append(svgElement('rect', {
      class: 'saved-region-highlight',
      x: target.x + saved.x, y: target.y + saved.y,
      width: saved.width, height: saved.height,
      'vector-effect': 'non-scaling-stroke'
    }));
  } else {
    preview.setAttribute('aria-label', 'Saved monitor is disconnected');
  }
  return preview;
}
function renderSavedRegions() {
  const container = $('#saved-regions');
  container.replaceChildren();
  $('#saved-region-count').textContent = savedRegions.length;
  $('#no-saved-regions').hidden = savedRegions.length > 0;
  for (const saved of savedRegions) {
    const row = document.createElement('div');
    row.className = 'saved-region-row';
    row.dataset.regionId = saved.id;
    const use = document.createElement('button');
    use.className = 'saved-region-use';
    use.disabled = !!(recording || edit || saving);
    const dimensions = `${saved.pixelWidth || saved.width} × ${saved.pixelHeight || saved.height}`;
    use.setAttribute('aria-label', `Use saved region ${dimensions}`);
    use.title = `Use this frame at ${saved.x}, ${saved.y}`;
    const preview = createRegionPreview(saved);
    const text = document.createElement('span');
    text.className = 'saved-region-text';
    const title = document.createElement('strong');
    title.textContent = dimensions;
    const position = document.createElement('small');
    position.textContent = `${saved.displayLabel || 'Screen'} · ${saved.x}, ${saved.y}`;
    text.append(title, position);
    use.append(preview, text);
    use.onclick = safe(async () => {
      if (recording || edit || saving) return;
      await api.useRegion(saved.id);
    });
    const remove = document.createElement('button');
    remove.className = 'saved-region-delete';
    remove.textContent = '×';
    remove.title = 'Delete saved region';
    remove.setAttribute('aria-label', `Delete saved region ${dimensions}`);
    remove.onclick = safe(() => api.deleteRegion(saved.id));
    row.append(use, remove);
    container.append(row);
  }
}
function renderLibrary(){
  $('#count').textContent=items.length;
  $('#empty').hidden=items.length>0;
  $('#cards').replaceChildren();
  for(const item of items){
    const card=document.createElement('article');card.className='card';card.tabIndex=0;
    const media=document.createElement('div');media.className='card-media';
    const img=document.createElement('img');img.src=item.poster;img.alt='Recording preview';
    const video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='none';
    const time=document.createElement('span');time.className='card-duration';time.textContent=clock(item.duration);
    const progress=document.createElement('div');progress.className='scrub-track';
    media.append(img,video,time,progress);
    const meta=document.createElement('div');meta.className='card-meta';
    const title=document.createElement('strong');title.textContent=/^Clip-[\dT-]+\.mp4$/.test(item.id)?new Date(item.created).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):item.name;title.title=item.id;
    const dimensions=document.createElement('span');dimensions.textContent=`${item.width} × ${item.height}`;
    meta.append(title,dimensions);
    const sub=document.createElement('div');sub.className='card-sub';sub.textContent=item.id.split('.').at(-1).toUpperCase()+' · Video';
    card.append(media,meta,sub);
    let target=0,pending=false,hover=false;
    const seek=()=>{if(!hover||video.readyState<1)return;if(video.seeking){pending=true;return;}video.currentTime=clamp(target,0,Math.max(0,item.duration-.04));pending=false;};
    video.addEventListener('seeked',()=>{if(pending)seek();});
    video.addEventListener('loadedmetadata',()=>{seek();});
    card.addEventListener('pointerenter',()=>{hover=true;card.classList.add('hovering');video.preload='auto';video.src=item.url;video.load();target=0;});
    card.addEventListener('pointermove',e=>{const box=media.getBoundingClientRect();target=clamp((e.clientX-box.left)/box.width,0,1)*item.duration;progress.style.width=`${target/item.duration*100}%`;time.textContent=clock(target);seek();});
    card.addEventListener('pointerleave',()=>{hover=false;video.pause();video.removeAttribute('src');video.preload='none';video.load();card.classList.remove('hovering');time.textContent=clock(item.duration);progress.style.width='0';});
    card.addEventListener('dblclick',()=>openEditor(item));
    card.addEventListener('contextmenu',e=>{e.preventDefault();recordingMenu(item,e.clientX,e.clientY);});
    card.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const r=card.getBoundingClientRect();recordingMenu(item,r.left+12,r.top+12);}});
    card.addEventListener('keydown',e=>{if(e.key==='Enter')openEditor(item);});
    $('#cards').append(card);
  }
}
async function drawFrame(){if(edit||recording||saving)return;await api.select(ratio);}
const libraryCanvas=$('#library');
libraryCanvas.addEventListener('dragover',event=>{event.preventDefault();event.dataTransfer.dropEffect='copy';libraryCanvas.classList.add('drop-active');});
libraryCanvas.addEventListener('dragleave',event=>{if(!libraryCanvas.contains(event.relatedTarget))libraryCanvas.classList.remove('drop-active');});
libraryCanvas.addEventListener('drop',safe(async event=>{
  event.preventDefault();libraryCanvas.classList.remove('drop-active');
  if(importing||saving||recording)return;
  importing=true;toast('Importing videos…');
  try{const result=await api.importVideos(Array.from(event.dataTransfer.files));const byId=new Map(items.map(item=>[item.id,item]));for(const item of result.items)byId.set(item.id,item);items=[...byId.values()].sort((a,b)=>b.created-a.created);renderLibrary();toast(result.errors.length?result.errors.join('\n'):`${result.items.length} video${result.items.length===1?'':'s'} imported.`);}
  finally{importing=false;}
}));
addEventListener('dragover',event=>event.preventDefault());
addEventListener('drop',event=>event.preventDefault());
$('#draw').onclick=safe(drawFrame);$('#empty-draw').onclick=safe(drawFrame);
for(const button of document.querySelectorAll('[data-ratio]'))button.onclick=safe(async()=>{if(recording||saving||edit)return;ratio=Number(button.dataset.ratio);document.querySelector('.ratios .selected').classList.remove('selected');button.classList.add('selected');await drawFrame();});
$('#folder').onclick=safe(()=>api.folder());
function recordingState(state){
  recording=!!state;if(state)started=state.started;
  $('#record').classList.toggle('live',recording);$('#record').disabled=!region;
  $('#draw').disabled=recording;document.querySelectorAll('[data-ratio]').forEach(b=>b.disabled=recording);
  clearInterval(timer);
  if(state && state.status === 'starting') {
    $('#record-label').textContent = 'Starting…';
    $('#record').disabled = true;
    $('#record-help').textContent = 'Waiting for the first frame.';
    renderSavedRegions();
    return;
  }
  if(recording){const update=()=>$('#record-label').textContent=`Stop · ${clock((state.elapsedMs+(state.paused?0:Date.now()-state.segmentStarted))/1000)}`;update();timer=setInterval(update,1000);$('#record-help').textContent=state.paused?'Enter resumes · Esc stops and saves.':'Esc stops and saves.';}
  else {$('#record-label').textContent='Start recording';$('#record-help').textContent=region?'Enter starts · Esc closes the frame.':'Draw a box on any monitor to begin.';}
  $('#record-shortcut').textContent=recording?'Esc':'Enter';
  renderSavedRegions();
}
$('#record').onclick=safe(async()=>{if(recording){$('#record').disabled=true;$('#record-label').textContent='Finishing…';await api.stop();}else{const state=await api.start();recordingState(state);}});
api.on('region',r=>{region=r;$('#frame-info').classList.toggle('ready',!!r);$('#frame-info span:last-child').textContent=r?`${r.width} × ${r.height} px · Frame ready`:'No frame selected';$('#record').disabled=!r;$('#record-help').textContent=r?'Enter starts · Esc closes the frame.':'Draw a box on any monitor to begin.';});
api.on('recording',recordingState);
api.on('regions', entries => { savedRegions = entries; renderSavedRegions(); });
api.on('display-layout', displays => { displayLayout = displays; renderSavedRegions(); });
api.on('recorded',item=>{items.unshift(item);renderLibrary();toast('Recording saved. Hover to preview, double-click to edit.');});
api.on('error',toast);
function dirty(){return edit&&(edit.start>.001||edit.end<edit.item.duration-.001||edit.cuts.length>0||edit.speed!==1||edit.bunches.length>0);}
function snapshot(){history.push({start:edit.start,end:edit.end,cuts:edit.cuts.map(c=>[...c]),speed:edit.speed,bunches:structuredClone(edit.bunches),offset:edit.offset});if(history.length>100)history.shift();}
function undo(){if(!edit||saving||!history.length)return;Object.assign(edit,history.pop());updateEdit();}
function updateEdit(){
  if(!edit)return;
  const length=editedDuration(edit.start,edit.end,edit.cuts,edit.bunches,edit.speed);
  const tooShort=length<MIN_OUTPUT_DURATION-1e-8;
  showSpeed();
  player.playbackRate=Math.min(edit.speed,MAX_NATIVE_RATE);
  syncPreview();
  const outputTime=length<.1?`${Math.round(length*1000)} ms`:clock(length);
  $('#output-duration').textContent=tooShort?'Keep at least one frame':`${outputTime} after edits`;
  const count=cutsNormalized(edit.cuts,edit.start,edit.end).length;
  $('#edit-summary').textContent=tool==='bunch'?'Drag to mark · Right-click for speed or curve · Alt-drag edge to stretch':count?`${count} section${count===1?'':'s'} removed · Drag handles to trim`:'Drag the end handles to trim.';
  $('#save').disabled=saving||!dirty()||tooShort;
  $('#save-copy').disabled=saving||tooShort;
  $('#undo').disabled=!history.length||saving;$('#reset').disabled=!dirty()||saving;
  $('#zoom-label').textContent=`${(edit.item.duration/(edit.hi-edit.lo)).toFixed(1).replace('.0','')}×`;
  const bounds=timelineBounds();
  $('#overview-window').style.left=`${(edit.lo-bounds.lo)/(bounds.hi-bounds.lo)*100}%`;
  $('#overview-window').style.width=`${(edit.hi-edit.lo)/(bounds.hi-bounds.lo)*100}%`;
  drawTimeline();
}
async function openEditor(item){
  if(recording||saving)return;
  for(const video of document.querySelectorAll('.card video')){video.pause();video.removeAttribute('src');video.load();}
  edit={item,start:0,end:item.duration,cuts:[],bunches:[],speed:1,lo:0,hi:item.duration,offset:0};history=[];thumbs=[];
  $('#library').hidden=true;$('#editor').hidden=false;$('#draw').disabled=true;$('#record').disabled=true;
  $('#edit-title').textContent=new Date(item.created).toLocaleString();$('#duration').textContent=clock(item.duration);
  renderSavedRegions();
  player.src=item.url;player.currentTime=0;setTool('scrub');updateEdit();
  makeThumbnails(item);
}
function leaveEditor(){
  $('#bunch-dialog').close();speedDialog.close();gesture=null;
  player.pause();player.removeAttribute('src');player.load();edit=null;thumbToken++;thumbs=[];
  $('#editor').hidden=true;$('#library').hidden=false;$('#draw').disabled=false;$('#record').disabled=!region;
  renderLibrary();
  renderSavedRegions();
}
function requestBack(){if(saving)return;if(dirty())$('#discard-dialog').showModal();else leaveEditor();}
$('#back').onclick=requestBack;$('#keep-editing').onclick=()=>$('#discard-dialog').close();$('#discard').onclick=()=>{$('#discard-dialog').close();leaveEditor();};
function once(target,name){return new Promise((resolve,reject)=>{const done=e=>{clearTimeout(timeout);target.removeEventListener(name,done);target.removeEventListener('error',fail);resolve(e);};const fail=()=>{clearTimeout(timeout);target.removeEventListener(name,done);target.removeEventListener('error',fail);reject(new Error('Could not load video preview.'));};const timeout=setTimeout(fail,10000);target.addEventListener(name,done,{once:true});target.addEventListener('error',fail,{once:true});});}
async function makeThumbnails(item){
  const token=++thumbToken,v=document.createElement('video');v.muted=true;v.preload='auto';
  const off=document.createElement('canvas');off.width=160;off.height=90;
  try{
    const ready=once(v,'loadeddata');v.src=item.url;await ready;
    off.height=Math.max(1,Math.round(off.width*v.videoHeight/v.videoWidth));
    for(let i=0;i<16;i++){
      if(token!==thumbToken)return;
      const seeked=once(v,'seeked');v.currentTime=Math.max(.001,Math.min(item.duration-.02,item.duration*(i+.5)/16));await seeked;
      off.getContext('2d').drawImage(v,0,0,off.width,off.height);
      const image=new Image();image.src=off.toDataURL('image/jpeg',.7);await image.decode();
      if(token!==thumbToken)return;thumbs.push(image);drawTimeline();
    }
  }catch{ /* Playback remains usable when filmstrip extraction is unavailable. */ }
  finally{v.removeAttribute('src');v.load();}
}
function setTool(value){tool=value;$('#select-tool').classList.toggle('active',value==='scrub');$('#cut-tool').classList.toggle('active',value==='cut');$('#bunch-tool').classList.toggle('active',value==='bunch');canvas.style.cursor=value==='cut'||value==='bunch'?'cell':'crosshair';updateEdit();}
$('#select-tool').onclick=()=>setTool('scrub');$('#cut-tool').onclick=()=>setTool('cut');$('#bunch-tool').onclick=()=>setTool('bunch');$('#undo').onclick=undo;
$('#reset').onclick=()=>{if(saving)return;snapshot();edit.start=0;edit.end=edit.item.duration;edit.cuts=[];edit.bunches=[];edit.speed=1;edit.offset=0;updateEdit();};
function showSpeed(){
  speedMenu.disabled=saving;
  const value=String(edit.speed);
  const previous=speedMenu.querySelector('[data-custom]');
  if(previous && previous.value!==value)previous.remove();
  speedMenu.value=value;
  if(!speedMenu.value){
    const option=new Option(`${value}×`,value);
    option.dataset.custom='';
    speedMenu.add(option,speedMenu.lastElementChild);
    speedMenu.value=value;
  }
}
function setSpeed(speed){
  if(!edit||saving||edit.speed===speed)return;
  snapshot();
  edit.speed=speed;
  for(const bunch of edit.bunches)window.FrameboxMath.refreshBunchCurve(bunch,speed);
  updateEdit();
}
speedMenu.onchange=()=>{
  if(!edit||saving)return;
  if(speedMenu.value!=='custom')return setSpeed(Number(speedMenu.value));
  speedMenu.value=String(edit.speed);
  player.pause();
  customSpeed.value=String(edit.speed);
  speedDialog.showModal();
  customSpeed.select();
};
$('#speed-cancel').onclick=()=>speedDialog.close();
speedDialog.querySelector('form').onsubmit=()=>setSpeed(customSpeed.valueAsNumber);
function seek(t){if(edit){player.currentTime=clamp(t,0,edit.item.duration);syncPreview();}}
function togglePlay(){if(!edit||saving)return;if(player.paused){const segments=retained(edit.start,edit.end,edit.cuts);if(!segments.length)return;const valid=segments.find(([a,b])=>player.currentTime>=a&&player.currentTime<b-.025);if(!valid)seek((segments.find(([a])=>a>player.currentTime)||segments[0])[0]);player.play().catch(e=>toast(e.message));}else player.pause();}
$('#play').onclick=togglePlay;$('#big-play').onclick=togglePlay;player.onclick=togglePlay;
function showPlayback(){const paused=player.paused;$('#play').textContent=paused?'▶':'Ⅱ';$('#big-play').hidden=!paused;}
let playbackFrame=0;
function syncPreview(){
  cancelAnimationFrame(playbackFrame);
  if(!edit||player.paused)return;
  const {start,end,cuts,bunches,speed}=edit;
  if(!bunches.length&&!cuts.length&&speed===1&&start===0&&end===edit.item.duration)return;
  const mappedTime=previewMap(Math.max(start,player.currentTime),end,cuts,bunches,speed);
  const startedAt=performance.now();
  function tick(now){
    if(!edit||player.paused)return;
    const mapped=mappedTime(Math.max(0,now-startedAt)/1000);
    if(mapped===null){player.pause();seek(end);return;}
    const source=bunchSource(mapped,bunches);
    // Chromium only accepts rates through 16×. Let it decode between seeks
    // and skip to the current source frame when playback falls behind.
    const rate=bunches.length?(bunchSource(mapped+.002,bunches)-bunchSource(mapped-.002,bunches))/.004*speed:speed;
    player.playbackRate=clamp(rate,.0625,MAX_NATIVE_RATE);
    if(!player.seeking&&Math.abs(player.currentTime-source)>.06)player.currentTime=source;
    playbackFrame=requestAnimationFrame(tick);
  }
  playbackFrame=requestAnimationFrame(tick);
}
player.addEventListener('play',()=>{showPlayback();syncPreview();});
player.addEventListener('pause',()=>{showPlayback();cancelAnimationFrame(playbackFrame);});
player.addEventListener('timeupdate',()=>{
  if(!edit)return;
  $('#time').textContent=clock(player.currentTime);drawTimeline();
});
player.addEventListener('loadedmetadata',()=>{showPlayback();$('#time').textContent=clock(0);drawTimeline();});
player.addEventListener('error',()=>{if(edit&&!saving)toast('Could not play this recording.');});
$('#sound').onclick=()=>{player.muted=!player.muted;$('#sound').textContent=player.muted?'Sound off':'Sound on';};
function metrics(){
  const width=canvas.clientWidth,lo=edit.lo,hi=edit.hi,offset=edit.offset;
  return {width,pad:14,usable:width-28,lo,hi,offset,x:t=>14+(bunchTime(t,edit.bunches)+offset-lo)/(hi-lo)*(width-28)};
}
function timelineBounds(){return {lo:Math.min(0,edit.offset,edit.lo),hi:Math.max(edit.item.duration,bunchTime(edit.item.duration,edit.bunches)+edit.offset,edit.hi)};}
function changeBunch(index,changes,edge){
  const bunch=edit.bunches[index],anchor=edge===0?bunch.end:bunch.start;
  const before=bunchTime(anchor,edit.bunches);
  Object.assign(bunch,changes);
  window.FrameboxMath.refreshBunchCurve(bunch,edit.speed);
  edit.offset+=before-bunchTime(anchor,edit.bunches);
  seek(edge===0?bunch.start:bunch.end);
}
function timeAt(clientX){const r=canvas.getBoundingClientRect(),m=metrics();return clamp(bunchSource(m.lo+(clientX-r.left-14)/(r.width-28)*(m.hi-m.lo)-m.offset,edit.bunches),0,edit.item.duration);}
function bunchAt(e){
  const rect=canvas.getBoundingClientRect(),y=e.clientY-rect.top,px=e.clientX-rect.left;
  if(y<36||y>156)return -1;
  // Compressed sections can be narrower than a pixel. Include their handles.
  const {x}=metrics();
  let closest=-1,distance=5;
  edit.bunches.forEach((b,i)=>{
    const d=Math.max(x(b.start)-px,px-x(b.end),0);
    if(d<distance){closest=i;distance=d;}
  });
  return closest;
}
function endpointAt(e){
  const rect=canvas.getBoundingClientRect(),px=e.clientX-rect.left,py=e.clientY-rect.top,{x}=metrics();
  if(py<36||py>156)return null;
  if(e.altKey||py>=132){
    let closest=null,distance=10;
    for(const [index,bunch] of edit.bunches.entries())for(const [edge,t] of [[0,bunch.start],[1,bunch.end]]){
      const d=Math.abs(px-x(t));
      if(d<distance){closest={kind:e.altKey?'bunch-duration':'bunch-edge',index,edge};distance=d;}
    }
    if(closest||py>=132)return closest;
  }
  if(py<=112&&Math.abs(px-x(edit.start))<10)return {kind:'start'};
  if(py<=112&&Math.abs(px-x(edit.end))<10)return {kind:'end'};
  let closest=null,distance=10;
  cutsNormalized(edit.cuts,edit.start,edit.end).forEach(([a,b],index)=>{
    for(const [edge,t] of [[0,a],[1,b]]){const d=Math.abs(px-x(t));if(d<distance){distance=d;closest={kind:'cut-edge',index,edge};}}
  });
  return closest;
}
function hoverTimeline(e){
  if(!edit||saving)return;
  const hit=endpointAt(e);
  canvas.style.cursor=hit?'ew-resize':tool==='cut'?'cell':'crosshair';
  const bunch=edit.bunches[bunchAt(e)];
  canvas.title=bunch?`${Number(((bunch.end-bunch.start)/bunch.duration).toFixed(2))}× · Right-click for speed or curve · Alt-drag edge to stretch`:hit?.kind==='cut-edge'?`Edit existing whiteout ${hit.edge===0?'start':'end'}`:hit?`Edit crop ${hit.kind}`:tool==='bunch'?'Drag to mark a section · Right-click to set its speed':tool==='cut'?'Drag to add a new whiteout':'Drag to scrub';
}
function drawTimeline(){
  if(!edit)return;const {width,pad,usable,x,lo,hi,offset}=metrics();if(width<1)return;
  const dpr=devicePixelRatio||1;if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(172*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(172*dpr);}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,172);ctx.save();ctx.beginPath();ctx.rect(pad,0,usable,172);ctx.clip();
  ctx.fillStyle='#181b1f';ctx.fillRect(pad,39,usable,68);
  // Re-tile the visible time range on every zoom. Frame width follows image
  // aspect, never the expanded time interval of a cached thumbnail.
  if(thumbs.length){
    ctx.save();ctx.beginPath();ctx.rect(x(0),39,x(edit.item.duration)-x(0),68);ctx.clip();
    const aspect=thumbs[0].naturalWidth/thumbs[0].naturalHeight,frameWidth=66*aspect;
    for(let left=pad;left<width-pad;left+=frameWidth){
      const t=clamp(bunchSource(lo+Math.min(1,(left-pad+frameWidth/2)/usable)*(hi-lo)-offset,edit.bunches),0,edit.item.duration);
      const image=thumbs[Math.min(thumbs.length-1,Math.floor(t/edit.item.duration*16))];
      ctx.drawImage(image,left,40,frameWidth,66);
    }
    ctx.restore();
  }
  for(const [a,b] of retained(edit.start,edit.end,edit.cuts)){
    ctx.fillStyle='#7193b2';ctx.fillRect(x(a),105,x(b)-x(a),3);
  }
  const cuts=cutsNormalized(edit.cuts,edit.start,edit.end);
  for(const [a,b] of cuts){
    ctx.fillStyle='#fff';ctx.fillRect(x(a),113,x(b)-x(a),13);
    ctx.strokeStyle='#8a98a5';ctx.lineWidth=1;ctx.strokeRect(x(a),113,x(b)-x(a),13);
    for(const t of [a,b]){ctx.fillStyle='#1f6fb2';ctx.fillRect(x(t)-3,110,6,19);}
    if(x(b)-x(a)>65){ctx.font='9px Segoe UI';ctx.textAlign='center';ctx.fillStyle='#596773';ctx.fillText('WHITEOUT',(x(a)+x(b))/2,123);}
  }
  for(const bunch of edit.bunches){
    const left=x(bunch.start),right=x(bunch.end);
    ctx.fillStyle='#0f766e18';ctx.fillRect(left,39,right-left,68);
    ctx.fillStyle='#dcece8';ctx.fillRect(left,135,right-left,19);
    ctx.strokeStyle='#72aaa3';ctx.lineWidth=1;ctx.strokeRect(left,135,right-left,19);
    ctx.fillStyle='#0f766e';ctx.fillRect(left-3,132,6,25);ctx.fillRect(right-3,132,6,25);
    if(right-left>55){ctx.font='9px Segoe UI';ctx.textAlign='center';ctx.fillText(`BUNCH ${((bunch.end-bunch.start)/bunch.duration).toFixed(2).replace(/0$/,'')}×`,(left+right)/2,148);}
  }
  // Equal source-time intervals follow the same remapping as the video frames.
  if(edit.bunches.length){
    const first=clamp(bunchSource(lo-offset,edit.bunches),0,edit.item.duration);
    const last=clamp(bunchSource(hi-offset,edit.bunches),0,edit.item.duration);
    const intervals=[1/30,.05,.1,.25,.5,1,2,5,10,15,30,60,120,300,600,1800,3600];
    const target=Math.max((hi-lo)/usable*12,(last-first)/5000);
    const interval=intervals.find(value=>value>=target)||7200;
    for(let index=Math.ceil(first/interval);index*interval<=last+.000001;index++){
      const time=index*interval,px=x(time),major=index%5===0;
      ctx.beginPath();ctx.moveTo(px,major?96:100);ctx.lineTo(px,107);
      ctx.lineWidth=3;ctx.strokeStyle='#17212b80';ctx.stroke();
      ctx.lineWidth=1;ctx.strokeStyle='#f3f8f8';ctx.stroke();
      if(edit.bunches.some(bunch=>time>=bunch.start&&time<=bunch.end)){
        ctx.beginPath();ctx.moveTo(px,135);ctx.lineTo(px,major?144:140);
        ctx.strokeStyle='#0f766e';ctx.stroke();
      }
    }
  }
  ctx.fillStyle='#9ca3af';ctx.fillRect(pad,105,Math.max(0,x(edit.start)-pad),3);ctx.fillRect(x(edit.end),105,Math.max(0,width-pad-x(edit.end)),3);
  const span=hi-lo,target=span/(usable/80),steps=[.05,.1,.25,.5,1,2,5,10,15,30,60,120,300,600,1800,3600],step=steps.find(s=>s>=target)||7200;
  ctx.font='10px Segoe UI';ctx.textAlign='center';ctx.fillStyle='#878e96';ctx.strokeStyle='#dfe3e8';
  for(let t=Math.ceil(lo/step)*step;t<=hi+.001;t+=step){const px=pad+(t-lo)/span*usable;ctx.fillText(clock(t),px,18);ctx.beginPath();ctx.moveTo(px,26);ctx.lineTo(px,33);ctx.stroke();}
  for(const t of [edit.start,edit.end]){const px=x(t);ctx.fillStyle='#1f6fb2';ctx.fillRect(px-5,36,10,76);ctx.fillStyle='#f8f9fb';ctx.fillRect(px-1,61,2,25);}
  if(gesture?.kind==='cut'){const a=x(gesture.time),b=x(gesture.current);ctx.fillStyle='#fff';ctx.fillRect(Math.min(a,b),113,Math.abs(b-a),13);ctx.strokeStyle='#1f6fb2';ctx.strokeRect(Math.min(a,b),113,Math.abs(b-a),13);}
  if(gesture?.kind==='bunch'){const a=x(gesture.time),b=x(gesture.current);ctx.fillStyle='#dcece8';ctx.fillRect(Math.min(a,b),135,Math.abs(b-a),19);ctx.strokeStyle='#0f766e';ctx.strokeRect(Math.min(a,b),135,Math.abs(b-a),19);}
  const playX=x(player.currentTime);ctx.fillStyle='#0f766e';ctx.beginPath();ctx.moveTo(playX-5,29);ctx.lineTo(playX+5,29);ctx.lineTo(playX,36);ctx.fill();ctx.fillRect(playX-.75,35,1.5,86);
  ctx.restore();ctx.fillStyle='#878e96';ctx.font='9px Segoe UI';ctx.textAlign='left';ctx.fillText('IN '+clock(edit.start),pad,168);ctx.textAlign='right';ctx.fillText('OUT '+clock(edit.end),width-pad,168);
}
function pan(delta){const span=edit.hi-edit.lo,bounds=timelineBounds();edit.lo=clamp(edit.lo+delta,bounds.lo,bounds.hi-span);edit.hi=edit.lo+span;updateEdit();}
function zoom(factor,anchor){const bounds=timelineBounds(),position=anchor===undefined?(edit.lo+edit.hi)/2:bunchTime(anchor,edit.bunches)+edit.offset;const [lo,hi]=viewZoom(edit.lo-bounds.lo,edit.hi-bounds.lo,bounds.hi-bounds.lo,position-bounds.lo,factor);edit.lo=lo+bounds.lo;edit.hi=hi+bounds.lo;updateEdit();}
function fit(){if(!edit)return;edit.offset=0;edit.lo=0;edit.hi=bunchTime(edit.item.duration,edit.bunches);updateEdit();}
$('#fit').onclick=fit;$('#zoom-in').onclick=()=>zoom(.7);$('#zoom-out').onclick=()=>zoom(1/.7);
canvas.addEventListener('contextmenu',e=>e.preventDefault());canvas.addEventListener('dblclick',fit);
canvas.addEventListener('wheel',e=>{if(!edit||saving)return;e.preventDefault();if(e.ctrlKey||e.metaKey)zoom(Math.exp(e.deltaY*.003),timeAt(e.clientX));else pan((e.deltaX||e.deltaY)/600*(edit.hi-edit.lo));},{passive:false});
canvas.addEventListener('pointerdown',e=>{
  if(!edit||saving||![0,1,2].includes(e.button))return;e.preventDefault();player.pause();canvas.setPointerCapture(e.pointerId);
  const bunchIndex=e.button===2?bunchAt(e):-1;
  const t=timeAt(e.clientX);
  const hit=e.button===0?endpointAt(e):null;
  let kind=e.button!==0?'pan':hit?.kind||(tool==='cut'?'cut':tool==='bunch'?'bunch':'scrub');
  const m=metrics();
  gesture={...hit,kind,x:e.clientX,time:t,current:t,lo:edit.lo,hi:edit.hi,contextIndex:bunchIndex};
  if(['start','end','cut','cut-edge','bunch','bunch-edge','bunch-duration'].includes(kind))snapshot();
  if(kind==='bunch-duration')Object.assign(gesture,{duration:edit.bunches[hit.index].duration,mappedLo:m.lo,mappedHi:m.hi});
  if(kind==='bunch-edge')Object.assign(gesture,{originalBunches:structuredClone(edit.bunches),mappedLo:m.lo,mappedHi:m.hi,offset:edit.offset});
  if(kind==='bunch-duration'||kind==='bunch-edge')seek(hit.edge===0?edit.bunches[hit.index].start:edit.bunches[hit.index].end);
  if(kind==='cut-edge'){edit.cuts=cutsNormalized(edit.cuts,edit.start,edit.end);seek(edit.cuts[hit.index][hit.edge]);}
  if(kind==='scrub'||kind==='cut'||kind==='bunch')seek(t);drawTimeline();
});
canvas.addEventListener('pointermove',e=>{
  if(!edit)return;if(!gesture){hoverTimeline(e);return;}let t=timeAt(e.clientX);
  if(gesture.kind==='bunch-edge')t=clamp(bunchSource(gesture.mappedLo+(e.clientX-canvas.getBoundingClientRect().left-14)/(canvas.clientWidth-28)*(gesture.mappedHi-gesture.mappedLo)-gesture.offset,gesture.originalBunches),0,edit.item.duration);
  gesture.current=t;
  if(gesture.kind==='pan'){const span=gesture.hi-gesture.lo,bounds=timelineBounds();edit.lo=clamp(gesture.lo-(e.clientX-gesture.x)/(canvas.clientWidth-28)*span,bounds.lo,bounds.hi-span);edit.hi=edit.lo+span;}
  if(gesture.kind==='start'){edit.start=Math.min(t,Math.max(0,edit.end-.1));seek(edit.start);}
  if(gesture.kind==='end'){edit.end=Math.max(t,Math.min(edit.item.duration,edit.start+.1));seek(edit.end);}
  if(gesture.kind==='cut-edge'){
    const {index,edge}=gesture,c=edit.cuts[index];
    const minimum=Math.min(.03,c[1]-c[0]);
    c[edge]=edge===0?clamp(t,index?edit.cuts[index-1][1]:edit.start,c[1]-minimum):clamp(t,c[0]+minimum,index<edit.cuts.length-1?edit.cuts[index+1][0]:edit.end);
    seek(c[edge]);
  }
  if(gesture.kind==='bunch-duration'){
    const bunch=edit.bunches[gesture.index],delta=(e.clientX-gesture.x)/(canvas.clientWidth-28)*(gesture.mappedHi-gesture.mappedLo);
    changeBunch(gesture.index,{duration:clamp(gesture.duration+(gesture.edge===0?-delta:delta),(bunch.end-bunch.start)/MAX_SPEED,(bunch.end-bunch.start)*MAX_BUNCH_STRETCH)},gesture.edge);
  }
  if(gesture.kind==='bunch-edge'){
    const bunch=edit.bunches[gesture.index],factor=bunch.duration/(bunch.end-bunch.start);
    const start=gesture.edge===0?clamp(t,gesture.index?edit.bunches[gesture.index-1].end:0,bunch.end-.05):bunch.start;
    const end=gesture.edge===1?clamp(t,bunch.start+.05,gesture.index+1<edit.bunches.length?edit.bunches[gesture.index+1].start:edit.item.duration):bunch.end;
    changeBunch(gesture.index,{start,end,duration:(end-start)*factor},gesture.edge);
  }
  if(gesture.kind==='scrub'||gesture.kind==='cut')seek(t);updateEdit();
});
function finishGesture(cancel=false){
  if(!gesture||!edit)return;
  if(cancel&&['start','end','cut','cut-edge','bunch','bunch-edge','bunch-duration'].includes(gesture.kind))Object.assign(edit,history.pop());
  else if(gesture.kind==='cut'&&Math.abs(gesture.current-gesture.time)>.03)edit.cuts=cutsNormalized([...edit.cuts,[gesture.time,gesture.current]],edit.start,edit.end);
  else if(gesture.kind==='bunch'){
    const start=clamp(Math.min(gesture.time,gesture.current),edit.start,edit.end),end=clamp(Math.max(gesture.time,gesture.current),edit.start,edit.end);
    if(end-start>=.05&&!edit.bunches.some(b=>start<b.end&&end>b.start)&&edit.bunches.length<128){
      edit.bunches.push({start,end,duration:end-start,curve:window.FrameboxMath.realtimeCurve(end-start,end-start,edit.speed),autoEase:true,snap:[true,true]});edit.bunches.sort((a,b)=>a.start-b.start);
    }else{history.pop();if(end-start>=.05)toast('Draw a bunch range without overlapping another bunch.');}
  }
  gesture=null;updateEdit();
}
canvas.addEventListener('pointerup',e=>{const open=gesture?.kind==='pan'&&gesture.contextIndex>=0&&Math.abs(e.clientX-gesture.x)<3?gesture.contextIndex:-1;finishGesture();if(open>=0)openBunchMapper(open);else hoverTimeline(e);});canvas.addEventListener('pointercancel',()=>finishGesture(true));
canvas.addEventListener('pointerleave',()=>{if(!gesture)canvas.title='';});
$('.overview').addEventListener('pointerdown',e=>{if(!edit||saving)return;const el=e.currentTarget,rect=el.getBoundingClientRect();el.setPointerCapture(e.pointerId);const apply=event=>{const span=edit.hi-edit.lo,bounds=timelineBounds();edit.lo=clamp(bounds.lo+(event.clientX-rect.left)/rect.width*(bounds.hi-bounds.lo)-span/2,bounds.lo,bounds.hi-span);edit.hi=edit.lo+span;updateEdit();};apply(e);el.onpointermove=apply;el.onpointerup=()=>{el.onpointermove=null;};});
async function saveChanges(copy=false){
  if(!edit||saving||(!copy&&!dirty()))return;const previous=edit.item;const data={id:previous.id,start:edit.start,end:edit.end,cuts:edit.cuts,bunches:edit.bunches,speed:edit.speed,copy};
  saving=true;player.pause();thumbToken++;player.removeAttribute('src');player.load();
  const button=copy?$('#save-copy'):$('#save');button.textContent='Saving…';$('#back').disabled=true;updateEdit();
  try{const updated=await api.save(data);items=copy?[updated,...items]:items.map(i=>i.id===updated.id?updated:i);saving=false;await openEditor(updated);toast(copy?'Saved as a new recording. The original is unchanged.':'Saved. The original recording has been updated.');}
  catch(error){player.src=previous.url;throw error;}
  finally{saving=false;$('#save').innerHTML='Save changes <kbd>Ctrl S</kbd>';$('#save-copy').textContent='Save as copy';$('#back').disabled=false;updateEdit();}
}
$('#save').onclick=safe(()=>saveChanges());$('#save-copy').onclick=safe(()=>saveChanges(true));
addEventListener('keydown',e=>{
  if(!$('#recording-menu').hidden&&e.key==='Escape'){e.preventDefault();closeRecordingMenu();return;}
  if($('#discard-dialog').open||$('#delete-dialog').open||$('#bunch-dialog').open||speedDialog.open)return;
  const command=e.ctrlKey||e.metaKey;
  if(e.target.matches('select,input,textarea')&&!command)return;
  if(!edit&&region&&e.key==='Enter'){e.preventDefault();if(!e.repeat)safe(()=>api.startCapture())();return;}
  if(!edit&&region&&e.key==='Escape'){e.preventDefault();safe(()=>api.dismissCapture())();return;}
  if(edit){if(saving)return;if(command&&e.key.toLowerCase()==='s'){e.preventDefault();$('#save').click();}else if(command&&e.key.toLowerCase()==='z'){e.preventDefault();undo();}else if(e.code==='Space'){e.preventDefault();togglePlay();}else if(e.key.toLowerCase()==='w'&&!command)setTool('cut');else if(e.key.toLowerCase()==='b'&&!command)setTool('bunch');else if(e.key.toLowerCase()==='v'&&!command)setTool('scrub');else if(e.key==='Escape')requestBack();else if(e.key==='ArrowRight'){e.preventDefault();seek(player.currentTime+(e.shiftKey?1:1/30));}else if(e.key==='ArrowLeft'){e.preventDefault();seek(player.currentTime-(e.shiftKey?1:1/30));}}
  else if(e.key.toLowerCase()==='d'&&!command) safe(drawFrame)();
});
new ResizeObserver(()=>drawTimeline()).observe(canvas);
safe(async()=>{const [result, regions, displays] = await Promise.all([api.library(), api.savedRegions(), api.displayLayout()]);items=result.items;savedRegions=regions;displayLayout=displays;renderLibrary();renderSavedRegions();})();

