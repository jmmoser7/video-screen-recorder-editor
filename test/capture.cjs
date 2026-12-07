const {_electron}=require('playwright');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const probe=require('ffprobe-static').path;
const root=path.resolve(__dirname,'..');
const closes=async(page,action)=>{try{await action();}catch(error){if(!page.isClosed())throw error;}};
async function run(){
  const library=await fs.mkdtemp(path.join(os.tmpdir(),'framebox-capture-'));
  const env={...process.env,FRAMEBOX_LIBRARY:library};delete env.ELECTRON_RUN_AS_NODE;
  const app=await _electron.launch({...(process.env.FRAMEBOX_EXE?{executablePath:process.env.FRAMEBOX_EXE,args:[]}:{args:[root]}),env,timeout:60000});
  try{
    const main=await app.firstWindow();main.setDefaultTimeout(15000);await main.locator('#empty').waitFor();
    const errors=[];main.on('pageerror',e=>errors.push(e.message));
    const primary=await app.evaluate(({screen})=>screen.getPrimaryDisplay().bounds);
    async function selectorAfterRatio(value){
      await main.locator(`[data-ratio="${value}"]`).click();
      await main.waitForFunction(()=>ratio===Number(document.querySelector('.ratios .selected').dataset.ratio),{},{polling:100});
      let selectors=[];const until=Date.now()+10000;
      while(!selectors.length&&Date.now()<until){selectors=app.windows().filter(p=>p.url().includes('selector.html'));if(!selectors.length)await new Promise(r=>setTimeout(r,50));}
      assert.ok(selectors.length,'ratio click immediately opens drawing overlay');
      const selector=selectors[0];await selector.waitForLoadState();await selector.bringToFront();return selector;
    }
    const portrait=await selectorAfterRatio('0.5625');
    assert.equal(await portrait.evaluate(()=>ratio),9/16);
    await closes(portrait,()=>portrait.keyboard.press('Escape'));
    await main.waitForFunction(()=>!region,{},{polling:100});
    console.log('PASS: aspect-ratio click arms drawing; Esc cancels it');
    const selector=await selectorAfterRatio('0');
    const size=await selector.evaluate(()=>({width:innerWidth,height:innerHeight}));
    assert.equal(size.width,primary.width);assert.equal(size.height,primary.height);
    // Use the full display rectangle, including its last pixel, through the selection IPC.
    await closes(selector,()=>selector.evaluate(r=>window.framebox.selected({x:0,y:0,...r}),size));
    await main.waitForFunction(()=>!!region,{},{polling:100});
    const frame=app.windows().find(p=>p.url().includes('frame.html'));assert.ok(frame);await frame.waitForLoadState();await frame.bringToFront();
    const geometry=await frame.evaluate(()=>({width:innerWidth,height:innerHeight,buttons:['toggle','close'].map(id=>{const b=document.getElementById(id).getBoundingClientRect();return {id,x:b.x,y:b.y,right:b.right,bottom:b.bottom};})}));
    for(const b of geometry.buttons){assert.ok(b.x>=0&&b.y>=0&&b.right<=geometry.width&&b.bottom<=geometry.height,`${b.id} stays inside full-screen frame`);}
    const native=await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().includes('frame.html')).map(w=>w.getContentBounds()));
    assert.equal(native.length,1);assert.ok(native[0].height>=primary.height,'Windows does not shrink the frame to the work area');
    assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Enter')),true);
    console.log('PASS: full-screen frame retains both visible controls and its full native height');
    await frame.keyboard.press('Enter');
    await main.waitForFunction(()=>recording,{},{polling:100});
    await frame.waitForFunction(()=>document.body.dataset.status==='recording');
    assert.equal(await main.locator('#record-shortcut').textContent(),'Esc');
    assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Enter')),false);
    await new Promise(r=>setTimeout(r,1000));
    await frame.locator('#toggle').click();await frame.waitForFunction(()=>document.body.dataset.status==='paused');
    assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Enter')),true);
    await frame.keyboard.press('Enter');await frame.waitForFunction(()=>document.body.dataset.status==='recording');
    await frame.keyboard.press('Enter');assert.equal(await frame.evaluate(()=>document.body.dataset.status),'recording');
    await new Promise(r=>setTimeout(r,1000));
    await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('index.html'));w.show();w.focus();});
    await main.keyboard.press('Escape');
    await main.waitForFunction(()=>!recording&&items.length===1,{},{polling:100,timeout:60000});
    const item=await main.evaluate(()=>items[0]);
    const info=JSON.parse(execFileSync(probe,['-v','error','-show_streams','-show_format','-of','json',path.join(library,item.id)],{encoding:'utf8',windowsHide:true}));
    assert.equal(info.streams[0].width,primary.width);assert.equal(info.streams[0].height,primary.height);assert.ok(Number(info.format.duration)>1);
    assert.equal(await app.evaluate(({globalShortcut})=>globalShortcut.isRegistered('Enter')||globalShortcut.isRegistered('Escape')),false);
    assert.deepEqual(errors,[]);
    console.log('PASS: Enter starts/resumes without pausing; sidebar Esc saves full-screen recording');
  }finally{await app.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
