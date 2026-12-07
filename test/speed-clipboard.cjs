const {_electron: electron} = require('playwright');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const ffmpeg = require('ffmpeg-static');
const ffprobe = require('ffprobe-static').path;

async function main() {
  const root = path.resolve(__dirname, '..');
  const library = await fs.mkdtemp(path.join(os.tmpdir(), 'framebox-speed-'));
  const id = 'Clip-2026-11-09T12-00-00.mp4';
  const file = path.join(library, id);
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file], {windowsHide: true});
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-i', file, '-frames:v', '1', file + '.jpg'], {windowsHide: true});
  const original = await fs.readFile(file);
  const env = {...process.env, FRAMEBOX_LIBRARY: library};
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({...(process.env.FRAMEBOX_EXE ? {executablePath: process.env.FRAMEBOX_EXE, args: []} : {args: [root]}), env});
  try {
    const page = await app.firstWindow();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('.card').waitFor();
    await page.locator('.card').click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Copy to clipboard'}).click();
    await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Video file copied to clipboard.');
    const copied = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-Command', 'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Clipboard]::GetFileDropList() | ConvertTo-Json -Compress'], {windowsHide: true, encoding: 'utf8'});
    assert.equal(JSON.parse(copied), file);
    const invalidCopy = await page.evaluate(async () => {
      try { await window.framebox.copyRecording('../outside.mp4'); return false; }
      catch { return true; }
    });
    assert.equal(invalidCopy, true);
    console.log('PASS: thumbnail action copies the video as a Windows file drop');

    await page.locator('.card-media').dblclick();
    await page.waitForFunction(() => player.readyState >= 2);
    await page.locator('#speed').selectOption('0.5');
    assert.equal(await page.evaluate(() => player.playbackRate), 0.5);
    assert.match(await page.locator('#output-duration').textContent(), /00:08/);
    await page.locator('#undo').click();
    assert.equal(await page.locator('#speed').inputValue(), '1');
    assert.equal(await page.locator('#save').isDisabled(), true);
    await page.locator('#speed').selectOption('3');
    await page.locator('#reset').click();
    assert.equal(await page.evaluate(() => player.playbackRate), 1);
    console.log('PASS: speed preview, duration, undo and reset');

    await page.evaluate(() => { snapshot(); edit.start = 1; edit.end = 3; edit.cuts = [[1.5, 2]]; updateEdit(); });
    await page.locator('#speed').selectOption('2');
    await page.locator('#save-copy').click();
    await page.waitForFunction(source => !saving && edit.item.id !== source, id);
    const fastId = await page.evaluate(() => edit.item.id);
    const fastInfo = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', path.join(library, fastId)], {windowsHide: true, encoding: 'utf8'}));
    assert.ok(Math.abs(Number(fastInfo.format.duration) - 0.75) < 0.1);
    assert.ok(fastInfo.streams.some(stream => stream.codec_type === 'audio'));
    assert.deepEqual(await fs.readFile(file), original);
    assert.equal(await page.locator('#speed').inputValue(), '1');
    console.log('PASS: trim and whiteout combine with saved 2x speed; copy preserves original');

    await page.evaluate(source => openEditor(items.find(item => item.id === source)), id);
    await page.evaluate(() => { snapshot(); edit.end = 1; updateEdit(); });
    await page.locator('#speed').selectOption('0.25');
    await page.locator('#save-copy').click();
    await page.waitForFunction(source => !saving && edit.item.id !== source, id);
    const slowId = await page.evaluate(() => edit.item.id);
    assert.ok(Math.abs(await page.evaluate(() => edit.item.duration) - 4) < 0.1);
    await page.locator('#speed').selectOption('4');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => !saving && edit.item.duration < 1.2);
    assert.equal(await page.evaluate(() => edit.item.id), slowId);
    assert.ok(Math.abs(await page.evaluate(() => edit.item.duration) - 1) < 0.1);
    const slowInfo = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', path.join(library, slowId)], {windowsHide: true, encoding: 'utf8'}));
    assert.ok(slowInfo.streams.some(stream => stream.codec_type === 'audio'));
    console.log('PASS: 0.25x and 4x exports preserve audio and overwrite correctly');

    const silentId = 'Clip-2026-11-09T12-00-01.mp4';
    execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=30:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(library, silentId)], {windowsHide: true});
    const silent = await page.evaluate(source => window.framebox.save({id: source, start: 0, end: 1, cuts: [], speed: 0.5}), silentId);
    assert.ok(Math.abs(silent.duration - 2) < 0.1);
    assert.equal(silent.audio, false);
    console.log('PASS: speed export supports silent screen recordings');

    const invalidSpeed = await page.evaluate(async source => {
      try { await window.framebox.save({id: source, start: 0, end: 1, cuts: [], speed: 0}); return false; }
      catch { return true; }
    }, id);
    assert.equal(invalidSpeed, true);
    assert.deepEqual(await fs.readFile(file), original);
    assert.deepEqual(errors, []);
    console.log('PASS: invalid speed leaves original intact; no renderer errors');
  } finally {
    await app.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
