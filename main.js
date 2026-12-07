const {app,BrowserWindow,ipcMain,screen,globalShortcut,shell,dialog} = require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {spawn}=require('node:child_process');
const {createHash,randomUUID}=require('node:crypto');
const {retained,validateBunches,editedDuration,retimePlan}=require('./model');
const {retimeFilters}=require('./retime-filters');
const {RegionStore}=require('./region-store');
const ffmpeg=require('ffmpeg-static');
const ffprobe=require('ffprobe-static').path;
if(process.env.FRAMEBOX_LIBRARY){const profile=path.join(process.env.FRAMEBOX_LIBRARY,'.profile');require('node:fs').mkdirSync(profile,{recursive:true});app.setPath('userData',profile);}
let main, overlays=[], frame=null, region=null, recording=null, stopping=null, captureTransition=null, restart=null, busy=false, closing=false;
let regionStore, frameShape=[], frameMenu=null;
let folder;
const ownsInstance=app.requestSingleInstanceLock();
if(!ownsInstance) app.quit();
app.on('second-instance',()=>{if(main&&!main.isDestroyed()){main.show();main.restore();main.focus();}});
const emit=(name,value)=> { if(main&&!main.isDestroyed()) main.webContents.send(name,value); };
function displayLayout() {
  return screen.getAllDisplays().map((display, index) => ({
    id: display.id,
    label: `Screen ${index + 1}`,
    ...display.bounds
  }));
}
function captureState() {
  if(!recording) return {status:restart?'working':'ready',elapsedMs:0};
  return {status:recording.starting?'starting':restart?'working':stopping?'saving':captureTransition?'working':recording.paused?'paused':'recording',elapsedMs:recording.elapsedMs,segmentStarted:recording.segmentStarted,started:recording.started,paused:recording.paused};
}
function notifyCapture() {
  const state=captureState();
  emit('recording',recording?state:false);
  if(frame&&!frame.isDestroyed()) frame.webContents.send('capture-state',state);
  globalShortcut.unregister('Enter');
  if(region&&!stopping&&!captureTransition&&!restart&&(!recording||recording.paused))globalShortcut.register('Enter',()=>startOrResume().catch(captureError));
}
function setFrameMenu(open) {
  if(!frame || frame.isDestroyed()) return;
  frame.setShape(open ? [...frameShape, frameMenu] : frameShape);
  frame.webContents.send('frame-menu', open);
}
function clearFrame() {
  if(frame&&!frame.isDestroyed()) frame.close();
  frame=null;region=null;emit('region',null);globalShortcut.unregister('Escape');globalShortcut.unregister('Enter');
}
async function dismissCapture() {
  if(restart) {
    restart.cancelled = true;
    return restart.promise;
  }
  if(recording||stopping) return stopRecording();
  closeOverlays(false);clearFrame();main.show();main.restore();main.focus();
}
const captureError=error=>{emit('error',error.message);if(frame&&!frame.isDestroyed())frame.webContents.send('error',error.message);};
function bindEscape() {
  globalShortcut.unregister('Escape');
  globalShortcut.register('Escape',()=>dismissCapture().catch(captureError));
}
async function showFrame() {
  const dip=screen.screenToDipRect(null,region), work=screen.getDisplayMatching(dip).workArea;
  const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
  const outline={x:dip.x-1,y:dip.y-1,width:dip.width+2,height:dip.height+2};
  const controls={x:clamp(dip.x,work.x,work.x+work.width-156),y:dip.y+dip.height+4+28<=work.y+work.height?dip.y+dip.height+4:clamp(dip.y+dip.height-30,work.y,work.y+work.height-28),width:156,height:28};
  const close={x:clamp(dip.x+dip.width-22,work.x,work.x+work.width-22),y:clamp(dip.y-26,work.y,work.y+work.height-22),width:22,height:22};
  const menu={x:clamp(controls.x,work.x,work.x+work.width-196),y:clamp(controls.y-70,work.y,work.y+work.height-66),width:196,height:66};
  const left=Math.min(outline.x,controls.x,close.x,menu.x),top=Math.min(outline.y,controls.y,close.y,menu.y);
  const width=Math.max(outline.x+outline.width,controls.x+controls.width,close.x+close.width,menu.x+menu.width)-left;
  const height=Math.max(outline.y+outline.height,controls.y+controls.height,close.y+close.height,menu.y+menu.height)-top;
  const local=r=>({...r,x:r.x-left,y:r.y-top});
  const layout={outline:local(outline),controls:local(controls),close:local(close),menu:local(menu)};
  frame=new BrowserWindow({x:left,y:top,width,height,frame:false,transparent:true,alwaysOnTop:true,skipTaskbar:true,resizable:false,hasShadow:false,show:false,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
  const current=frame;
  // Window creation is clamped to the work area on Windows; restore the full capture bounds.
  current.setBounds({x:left,y:top,width,height});
  current.setAlwaysOnTop(true,'screen-saver');current.setMenu(null);current.setContentProtection(true);
  await current.loadFile('frame.html',{query:{layout:JSON.stringify(layout)}});
  if(frame!==current||current.isDestroyed())return;
  // A native window region leaves the entire recording interior click-through.
  const o=layout.outline;
  frameShape=[{x:o.x,y:o.y,width:o.width,height:1},{x:o.x,y:o.y+o.height-1,width:o.width,height:1},{x:o.x,y:o.y,width:1,height:o.height},{x:o.x+o.width-1,y:o.y,width:1,height:o.height},layout.controls,layout.close];
  frameMenu=layout.menu;
  current.setShape(frameShape);
  current.on('blur',()=>{if(frame===current)setFrameMenu(false);});
  current.showInactive();bindEscape();notifyCapture();
}
function run(exe,args,options={}) {
  return new Promise((resolve,reject)=>{
    const p=spawn(exe,args,{...options,windowsHide:true}); let stdout='',stderr='';
    p.stdout.on('data',d=>stdout+=d); p.stderr.on('data',d=>stderr=(stderr+d).slice(-12000));
    p.on('error',reject); p.on('close',code=>code===0?resolve(stdout):reject(new Error(stderr||`Encoder exited (${code})`)));
  });
}
async function probe(file) {
  const data=JSON.parse(await run(ffprobe,['-v','error','-show_format','-show_streams','-of','json',file]));
  const video=data.streams.find(s=>s.codec_type==='video');
  if(!video) throw new Error('No video stream found.');
  return {duration:Number(data.format.duration),width:video.width,height:video.height,audio:data.streams.some(s=>s.codec_type==='audio'),audioCodec:data.streams.find(s=>s.codec_type==='audio')?.codec_name,codec:video.codec_name,format:data.format.format_name};
}
const videoExtensions=new Set(['.mp4','.m4v','.mov','.webm','.mkv','.avi','.wmv','.mpg','.mpeg','.mts','.m2ts','.ts','.ogv','.mxf']);
const isVideoName=name=>videoExtensions.has(path.extname(name).toLowerCase())&&!/\.saving\.mp4$|\.part-\d+\.mkv$/i.test(name);
function clipPath(id) {
  if(typeof id!=='string'||path.basename(id)!==id||/[<>:"|?*\\/]/.test(id)||!isVideoName(id)) throw new Error('Invalid recording.');
  return path.join(folder,id);
}
const previewJobs=new Map();
async function previewPath(file,stat,data){
  if(['h264','vp8','vp9','av1','theora'].includes(data.codec)&&/mp4|mov|webm|ogg/.test(data.format)&&['.mp4','.m4v','.mov','.webm','.ogv'].includes(path.extname(file).toLowerCase())&&(!data.audio||['aac','mp3','opus','vorbis','flac'].includes(data.audioCodec)))return file;
  const key=createHash('sha256').update(file+'|'+stat.mtimeMs+'|'+stat.size).digest('hex');
  if(!previewJobs.has(key))previewJobs.set(key,(async()=>{
    const directory=path.join(app.getPath('userData'),'previews');await fs.mkdir(directory,{recursive:true});
    const output=path.join(directory,key+'.mp4');
    try{await fs.access(output);return output;}catch{}
    const temp=output+'.tmp.mp4';
    try{await run(ffmpeg,['-y','-v','error','-i',file,'-map','0:v:0','-map','0:a:0?','-c:v','libx264','-preset','ultrafast','-crf','23','-pix_fmt','yuv420p','-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:a','aac','-movflags','+faststart',temp]);await fs.rename(temp,output);return output;}
    finally{await fs.unlink(temp).catch(()=>{});}
  })().catch(error=>{previewJobs.delete(key);throw error;}));
  return previewJobs.get(key);
}
async function metadata(id) {
  const file=clipPath(id), stat=await fs.stat(file), data=await probe(file);
  try{const poster=await fs.stat(file+'.jpg');if(poster.mtimeMs<stat.mtimeMs)await thumbnail(file);}catch{await thumbnail(file).catch(()=>{});}
  const preview=await previewPath(file,stat,data);
  return {...data,id,name:path.basename(id,path.extname(id)),url:pathToFileURL(preview).href+`?v=${stat.mtimeMs}`,poster:pathToFileURL(file+'.jpg').href+`?v=${stat.mtimeMs}`,created:stat.birthtimeMs};
}
async function libraryItems(){
  const entries=await fs.readdir(folder,{withFileTypes:true});const result=[];
  for(let i=0;i<entries.length;i+=4){result.push(...await Promise.all(entries.slice(i,i+4).filter(entry=>entry.isFile()&&isVideoName(entry.name)).map(entry=>metadata(entry.name).catch(()=>null))));}
  return result.filter(Boolean).sort((a,b)=>b.created-a.created);
}
async function importVideos(files){
  if(busy||recording)throw new Error('Finish the current operation first.');
  if(!Array.isArray(files)||files.some(file=>typeof file!=='string'||!path.isAbsolute(file)))throw new Error('Drop video files from File Explorer.');
  busy=true;const imported=[],errors=[];
  try{
    for(const source of files){
      let temp;
      try{
        if(!isVideoName(path.basename(source)))throw new Error('Unsupported video format.');
        await probe(source);
        if(path.dirname(path.resolve(source)).toLowerCase()===path.resolve(folder).toLowerCase()){imported.push(await metadata(path.basename(source)));continue;}
        temp=path.join(folder,'.import-'+randomUUID()+'.tmp');await fs.copyFile(source,temp);
        const extension=path.extname(source),stem=path.basename(source,extension);let id=stem+extension;
        for(let suffix=2;;suffix++){
          try{await fs.link(temp,clipPath(id));break;}catch(error){if(error.code!=='EEXIST')throw error;id=`${stem} (${suffix})${extension}`;}
        }
        imported.push(await metadata(id));
      }catch(error){errors.push(path.basename(source)+': '+error.message);}
      finally{if(temp)await fs.unlink(temp).catch(()=>{});}
    }
    return {items:imported,errors};
  }finally{busy=false;}
}
async function thumbnail(file) {
  await run(ffmpeg,['-y','-hide_banner','-loglevel','error','-i',file,'-frames:v','1','-vf','scale=640:-2',file+'.jpg']);
}
function closeOverlays(restore=true) {
  for(const w of overlays) if(!w.isDestroyed()) w.close(); overlays=[];
  globalShortcut.unregister('Escape');
  if(restore&&main&&!main.isDestroyed()) {main.show();main.focus();}
}
async function select(ratio) {
  if(recording||busy||restart||stopping) throw new Error('Finish the current recording first.');
  if(![0,1,9/16,11/17,16/9].includes(ratio)) throw new Error('Invalid aspect ratio.');
  closeOverlays(false);clearFrame();main.hide();
  for(const display of screen.getAllDisplays()) {
    const w=new BrowserWindow({...display.bounds,frame:false,transparent:true,alwaysOnTop:true,skipTaskbar:true,resizable:false,hasShadow:false,fullscreen:true,webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
    w.setAlwaysOnTop(true,'screen-saver');
    w.setMenu(null); overlays.push(w);
    await w.loadFile('selector.html',{query:{ratio:String(ratio)}});
  }
  bindEscape();
}
function beginSegment(state) {
  const temp=path.join(folder,`${state.id}.part-${String(state.part++).padStart(3,'0')}.mkv`);
  const args=['-y','-hide_banner','-loglevel','warning','-progress','pipe:1','-stats_period','0.1','-f','gdigrab','-framerate','30','-draw_mouse','1','-offset_x',String(region.x),'-offset_y',String(region.y),'-video_size',`${region.width}x${region.height}`,'-i','desktop','-an','-c:v','libx264','-preset','ultrafast','-crf','20','-g','30','-pix_fmt','yuv420p',temp];
  const child=spawn(ffmpeg,args,{windowsHide:true});
  child.stdin.on('error',()=>{});
  Object.assign(state,{child,temp,stderr:'',paused:false,starting:true,segmentStarted:null});
  let resolveReady, rejectReady;
  state.ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject; });
  let progress = '';
  child.stdout.on('data', data => {
    progress = (progress + data).slice(-2000);
    if(state.starting && /frame=\s*[1-9]\d*/.test(progress)) {
      state.starting = false;
      state.segmentStarted = Date.now();
      resolveReady();
    }
  });
  child.stderr.on('data',d=>state.stderr=(state.stderr+d).slice(-10000));
  state.done=new Promise((resolve,reject)=> {child.on('error',reject);child.on('close',code=>code===0?resolve():reject(new Error(state.stderr||'Screen recording failed.')));});
  state.done.then(() => { if(state.starting) rejectReady(new Error('Capture ended before the first frame.')); }, rejectReady);
  state.done.catch(error=> {if(recording===state&&!stopping&&!captureTransition){state.starting=false;state.paused=true;state.child=null;captureError(error);notifyCapture();}});
  return state.ready;
}
async function endSegment(state) {
  if(!state.child)return;
  const done=state.done,temp=state.temp;
  try {
    await state.ready;
    state.child.stdin.write('q\n');
    await done;
    const info=await probe(temp);
    if(info.duration>0) {state.segments.push(temp);state.elapsedMs+=info.duration*1000;}
  } finally {state.child=null;state.segmentStarted=null;state.paused=true;}
}
async function startRecording() {
  if(!region) throw new Error('Draw a frame first.');
  if(recording||busy||stopping) throw new Error('Already working on a recording.');
  const id='Clip-'+new Date().toISOString().slice(0,23).replace(/[:.]/g,'-')+'.mp4';
  recording={id,started:Date.now(),elapsedMs:0,segments:[],part:0};
  const state = recording;
  const ready = beginSegment(state);
  main.hide();notifyCapture();
  await ready;
  if(recording === state) notifyCapture();
  return captureState();
}
async function toggleRecording() {
  if(restart) return restart.promise;
  if(stopping)return captureState();
  if(captureTransition){await captureTransition;return captureState();}
  setFrameMenu(false);
  if(!recording)return startRecording();
  const state=recording;
  captureTransition=(async()=>{if(state.paused)await beginSegment(state);else await endSegment(state);})().finally(()=>{captureTransition=null;notifyCapture();});
  notifyCapture();await captureTransition;return captureState();
}
async function startOrResume() {
  if(restart) return restart.promise;
  if(!region||stopping)return captureState();
  if(captureTransition)await captureTransition;
  if(restart) return restart.promise;
  if(!region||stopping)return captureState();
  setFrameMenu(false);
  if(!recording)return startRecording();
  if(recording.paused)return toggleRecording();
  return captureState();
}
async function newRecording() {
  if(restart) return restart.promise;
  if(stopping) return captureState();
  if(!recording) return startOrResume();
  setFrameMenu(false);

  const operation = { cancelled: false, promise: null };
  restart = operation;
  operation.promise = (async () => {
    await stopRecording({ keepFrame: true });
    if(operation.cancelled) {
      clearFrame();
      main.show();
      main.restore();
      main.focus();
      return captureState();
    }
    await startRecording();
    if(operation.cancelled) await stopRecording();
  })().finally(() => {
    restart = null;
    notifyCapture();
  }).then(() => captureState());
  notifyCapture();
  return operation.promise;
}
async function stopRecording({ keepFrame = false } = {}) {
  if(stopping) return stopping;
  if(!recording) return null;
  const state=recording;
  stopping=(async()=> {
    try {
      if(captureTransition)await captureTransition.catch(error=>{if(!state.segments.length)throw error;captureError(error);});
      if(!keepFrame) clearFrame();
      await endSegment(state).catch(error=>{if(!state.segments.length)throw error;captureError(error);});
      if(!state.segments.length)throw new Error('No video frames were captured. Record for a little longer.');
      const file=clipPath(state.id);
      const list=path.join(folder,state.id+'.segments.txt');
      await fs.writeFile(list,state.segments.map(p=>`file '${p.replace(/\\/g,'/').replace(/'/g,"'\\''")}'`).join('\n'));
      await run(ffmpeg,['-y','-hide_banner','-loglevel','error','-f','concat','-safe','0','-i',list,'-c','copy','-movflags','+faststart',file]);
      await thumbnail(file);
      await Promise.all([...state.segments,list].map(p=>fs.unlink(p).catch(()=>{})));
      const item=await metadata(state.id);emit('recorded',item);return item;
    } finally {
      if(!keepFrame) clearFrame();
      recording=null;
      stopping=null;
      notifyCapture();
      if(!keepFrame&&!main.isDestroyed()){main.show();main.restore();main.focus();}
    }
  })();
  return stopping;
}
async function saveEdit(edit) {
  if(busy||recording) throw new Error('Finish the current operation first.');
  busy=true;
  let temp,filterScript;
  try {
    const source=clipPath(edit.id),info=await probe(source);
    const speed=edit.speed===undefined?1:edit.speed;
    if(!Number.isFinite(speed)||speed<.25||speed>4)throw new Error('Video speed must be between 0.25× and 4×.');
    if(!Number.isFinite(edit.start)||!Number.isFinite(edit.end)||edit.start<0||edit.end>info.duration+.05||edit.start>=edit.end||!Array.isArray(edit.cuts)||edit.cuts.some(c=>!Array.isArray(c)||c.length!==2||c.some(v=>!Number.isFinite(v)))) throw new Error('Invalid edit range.');
    const segments=retained(edit.start,Math.min(info.duration,edit.end),edit.cuts);
    const bunches=validateBunches(edit.bunches,info.duration);
    const duration=editedDuration(edit.start,Math.min(info.duration,edit.end),edit.cuts,bunches,speed);
    if(!segments.length||duration<.1) throw new Error('Keep at least 0.1 seconds of video.');
    const copy=edit.copy===true;
    const outputId=copy?'Clip-'+new Date().toISOString().slice(0,23).replace(/[:.]/g,'-')+'.mp4':edit.id;
    const output=clipPath(outputId);
    temp=output+'.saving.mp4';
    const tempo=speed<.5?`atempo=0.5,atempo=${speed/.5}`:speed>2?`atempo=2,atempo=${speed/2}`:`atempo=${speed}`;
    const filters=segments.flatMap(([a,b],i)=>[
      `[0:v]trim=start=${a}:end=${b},setpts=(PTS-STARTPTS)/${speed}[v${i}]`,
      ...(info.audio?[`[0:a]atrim=start=${a}:end=${b},asetpts=PTS-STARTPTS,${tempo}[a${i}]`]:[])
    ]);
    filters.push(segments.map((_,i)=>`[v${i}]${info.audio?`[a${i}]`:''}`).join('')+`concat=n=${segments.length}:v=1:a=${info.audio?1:0}[v]${info.audio?'[a]':''}`);
    if(bunches.length){
      filterScript=temp+'.filters';
      await fs.writeFile(filterScript,retimeFilters(retimePlan(edit.start,Math.min(info.duration,edit.end),edit.cuts,bunches,speed),info.audio));
    }
    const args=['-y','-hide_banner','-loglevel','error','-i',source,...(filterScript?['-filter_complex_script',filterScript]:['-filter_complex',filters.join(';')]),'-map','[v]',...(info.audio?['-map','[a]','-c:a','aac']:[]),'-c:v','libx264','-preset','fast','-crf','18','-g','30','-pix_fmt','yuv420p','-movflags','+faststart',...(filterScript?['-t',String(duration)]:[]),temp];
    await run(ffmpeg,args); await probe(temp);
    if(copy){
      // Exclusive creation prevents an existing clip ever being replaced.
      await fs.copyFile(temp,output,require('node:fs').constants.COPYFILE_EXCL);
      await thumbnail(output).catch(()=>{});
      return await metadata(outputId);
    }
    // Encoding completes and validates before the original is touched. Recoverable swap.
    const backup=source+'.previous';
    await fs.rename(source,backup);
    try {await fs.rename(temp,source);} catch(error) {await fs.rename(backup,source);throw error;}
    await fs.unlink(backup).catch(()=>{});
    await thumbnail(source).catch(()=>{});
    return await metadata(edit.id);
  } finally {busy=false;if(temp) await fs.unlink(temp).catch(()=>{});if(filterScript) await fs.unlink(filterScript).catch(()=>{});}
}
async function rememberRegion(rect) {
  const dip = screen.screenToDipRect(null, rect);
  const display = screen.getDisplayMatching(dip);
  const entries = await regionStore.remember({
    displayId: display.id,
    x: dip.x - display.bounds.x,
    y: dip.y - display.bounds.y,
    width: dip.width,
    height: dip.height,
    pixelWidth: rect.width,
    pixelHeight: rect.height,
    displayLabel: `Screen ${screen.getAllDisplays().findIndex(item => item.id === display.id) + 1}`
  });
  emit('regions', entries);
}
async function activateRegion(rect) {
  closeOverlays(false);
  clearFrame();
  main.hide();
  region = rect;
  try {
    await showFrame();
    await rememberRegion(rect);
    emit('region', region);
  } catch(error) {
    clearFrame();
    main.show();
    throw error;
  }
}
async function useSavedRegion(id) {
  if(recording||busy||restart||stopping) throw new Error('Finish the current recording first.');
  await regionStore.pending;
  const saved = regionStore.list().find(entry => entry.id === id);
  if(!saved) throw new Error('Saved region no longer exists.');
  const display = screen.getAllDisplays().find(item => item.id === saved.displayId);
  if(!display) throw new Error('This region’s monitor is disconnected.');
  if(saved.x < 0 || saved.y < 0 || saved.x + saved.width > display.bounds.width || saved.y + saved.height > display.bounds.height) {
    throw new Error('This region no longer fits the monitor. Draw it again.');
  }
  const rect = screen.dipToScreenRect(null, {
    x: display.bounds.x + saved.x,
    y: display.bounds.y + saved.y,
    width: saved.width,
    height: saved.height
  });
  rect.width = Math.floor(rect.width / 2) * 2;
  rect.height = Math.floor(rect.height / 2) * 2;
  await activateRegion(rect);
}
app.whenReady().then(async()=> {
  if(!ownsInstance) return;
  folder=process.env.FRAMEBOX_LIBRARY||path.join(app.getPath('videos'),'Framebox');
  await fs.mkdir(folder,{recursive:true});
  regionStore = new RegionStore(path.join(app.getPath('userData'), 'regions.json'));
  await regionStore.load();
  // Restore interrupted swaps; retain interrupted capture files for manual recovery.
  for(const name of await fs.readdir(folder)) if(name.endsWith('.previous')&&isVideoName(name.slice(0,-9))) {
    const original=path.join(folder,name.slice(0,-9));
    try {await fs.access(original);} catch {await fs.rename(path.join(folder,name),original);}
  }
  main=new BrowserWindow({width:1280,height:840,minWidth:880,minHeight:600,backgroundColor:'#f6f7f8',title:'Framebox',icon:path.join(__dirname,'framebox.ico'),webPreferences:{preload:path.join(__dirname,'preload.js'),contextIsolation:true,nodeIntegration:false}});
  main.setMenu(null);
  main.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  main.webContents.on('will-navigate',e=>e.preventDefault());
  main.on('close',e=> {if((recording||busy||restart)&&!closing){e.preventDefault();if(recording||restart)dismissCapture().then(()=>{closing=true;app.quit();}).catch(error=>emit('error',error.message));else emit('error','Please wait for saving to finish.');}});
  ipcMain.handle('library',async()=>({folder,items:await libraryItems()}));
  ipcMain.handle('import-videos',(_,files)=>importVideos(files));
  ipcMain.handle('recording-files',async()=>{
    if(busy)return null;
    const names=await fs.readdir(folder).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
    return busy?null:names.filter(isVideoName);
  });
  ipcMain.handle('select',(_,ratio)=>select(ratio));
  ipcMain.handle('regions-list',()=>regionStore.list());
  ipcMain.handle('display-layout',displayLayout);
  for(const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, () => emit('display-layout', displayLayout()));
  }
  ipcMain.handle('region-use',(_,id)=>useSavedRegion(id));
  ipcMain.handle('region-delete',async(_,id)=>{
    const entries = await regionStore.remove(id);
    emit('regions',entries);
    return entries;
  });
  ipcMain.on('cancel-selection',()=>dismissCapture().catch(captureError));
  ipcMain.on('selected',async(event,rect)=> {
    const w=overlays.find(w=>w.webContents===event.sender);if(!w)return;
    if(!rect||['x','y','width','height'].some(k=>!Number.isFinite(rect[k])))return;
    const bounds=w.getBounds();
    const x=Math.max(0,Math.min(rect.x,bounds.width-16)),y=Math.max(0,Math.min(rect.y,bounds.height-16));
    const r=screen.dipToScreenRect(w,{x:Math.round(bounds.x+x),y:Math.round(bounds.y+y),width:Math.round(Math.min(rect.width,bounds.width-x)),height:Math.round(Math.min(rect.height,bounds.height-y))});
    r.width=Math.floor(r.width/2)*2;r.height=Math.floor(r.height/2)*2;
    if(r.width<16||r.height<16)return;
    try{await activateRegion(r);}catch(error){captureError(error);}
  });
  ipcMain.handle('record-start',startOrResume);
  ipcMain.handle('record-stop',()=>stopRecording());
  ipcMain.handle('capture-toggle',toggleRecording);
  ipcMain.handle('capture-start',startOrResume);
  ipcMain.handle('capture-new',newRecording);
  ipcMain.handle('frame-menu',(event,open)=>{
    if(frame && event.sender === frame.webContents) setFrameMenu(open === true);
  });
  ipcMain.handle('capture-dismiss',dismissCapture);
  ipcMain.handle('save',(_,edit)=>saveEdit(edit));
  ipcMain.handle('copy-recording',async(_,id)=>{
    if(busy)throw new Error('Wait for saving to finish.');
    const file=clipPath(id);await fs.access(file);
    const powershell=path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    await run(powershell,['-NoProfile','-NonInteractive','-STA','-Command',
      "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Windows.Forms; $files=New-Object System.Collections.Specialized.StringCollection; [void]$files.Add($env:FRAMEBOX_CLIPBOARD_FILE); [System.Windows.Forms.Clipboard]::SetFileDropList($files)"
    ],{env:{...process.env,FRAMEBOX_CLIPBOARD_FILE:file}});
  });
  ipcMain.handle('delete-recording',async(_,id)=>{
    if(busy||recording)throw new Error('Finish the current operation first.');
    const file=clipPath(id);busy=true;
    try{
      await shell.trashItem(file);
      // A leftover poster must not turn a successful video deletion into a failure.
      await shell.trashItem(file+'.jpg').catch(()=>{});
      return {id};
    }finally{busy=false;}
  });
  ipcMain.handle('folder',()=>shell.openPath(folder));
  globalShortcut.register('CommandOrControl+Shift+R',()=>{if(recording||restart)dismissCapture().catch(e=>emit('error',e.message));});
  await main.loadFile('index.html');
}).catch(error=>{dialog.showErrorBox('Framebox could not start',error.message);app.quit();});
app.on('window-all-closed',()=>app.quit());
app.on('will-quit',()=>globalShortcut.unregisterAll());
