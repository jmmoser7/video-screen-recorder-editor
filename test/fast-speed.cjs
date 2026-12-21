const {_electron: electron} = require('playwright');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const ffmpeg = require('ffmpeg-static');
const ffprobe = require('ffprobe-static').path;
const {LINEAR_CURVE, realtimeCurve} = require('../model');

// Encode source time in brightness, with extra resolution in the two 1× sections.
const brightness = t => t < 6 ? 20 + 10 * t : t < 66 ? 80 + 1.5 * (t - 6) : 170 + 10 * (t - 66);
function createSource(file) {
  const pixels = 64 * 36, stride = pixels * 3 / 2;
  const frames = Buffer.alloc(72 * 30 * stride, 128);
  for (let i = 0; i < 72 * 30; i++) frames.fill(brightness(i / 30), i * stride, i * stride + pixels);
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'rawvideo', '-pixel_format', 'yuv420p', '-video_size', '64x36',
    '-framerate', '30', '-i', 'pipe:0', '-f', 'lavfi', '-i',
    "aevalsrc='0.2*sin(2*PI*if(lt(t,6),440,if(lt(t,66),800,200))*t)':s=44100:d=72",
    '-c:v', 'libx264', '-g', '30', '-c:a', 'aac', '-shortest', file], {input: frames, windowsHide: true});
}

function checkExport(file, duration, samples, audioTime) {
  const {streams} = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_streams', '-of', 'json', file], {windowsHide: true}));
  for (const type of ['video', 'audio']) {
    const stream = streams.find(stream => stream.codec_type === type);
    assert.ok(Math.abs(stream?.duration - duration) < .1, `${type} duration ${stream?.duration} should be ${duration}`);
  }
  const frames = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', 'scale=2:2', '-r', '30',
    '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1'], {windowsHide: true});
  for (const [time, source] of samples) {
    const value = frames[Math.round(time * 30) * 6]; // First luma byte of each 2×2 frame.
    assert.ok(Math.abs(value - brightness(source)) < 9, `At ${time}s, expected source ${source}s, got luma ${value}`);
  }
  checkTone(file, audioTime, 800);
}

function checkTone(file, time, expectedHz) {
  const audio = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(time), '-i', file, '-t', '0.2',
    '-vn', '-f', 'f32le', '-ac', '1', 'pipe:1'], {windowsHide: true});
  let energy = 0, crossings = 0;
  for (let i = 0; i < audio.length; i += 4) {
    energy += audio.readFloatLE(i) ** 2;
    if (i && audio.readFloatLE(i) >= 0 && audio.readFloatLE(i - 4) < 0) crossings++;
  }
  assert.ok(Math.sqrt(energy / (audio.length / 4)) > .01, 'Audio should remain audible');
  assert.ok(Math.abs(crossings / .2 - expectedHz) < 80, `Expected ${expectedHz} Hz at ${time}s, got ${crossings / .2} Hz`);
}

async function main() {
  const library = await fs.mkdtemp(path.join(os.tmpdir(), 'framebox-fast-'));
  const id = 'Clip-2026-12-17T12-00-00.mp4', file = path.join(library, id);
  const env = {...process.env, FRAMEBOX_LIBRARY: library};
  delete env.ELECTRON_RUN_AS_NODE;
  let app;
  try {
    createSource(file);
    const original = await fs.readFile(file);
    app = await electron.launch({executablePath: process.env.FRAMEBOX_EXE, args: process.env.FRAMEBOX_EXE ? [] : [path.resolve(__dirname, '..')], env});
    const page = await app.firstWindow(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('.card-media').dblclick();
    await page.waitForFunction(() => player.readyState >= 2);
    await page.evaluate(() => { player.muted = true; });

    async function preview(start, end) {
      await page.evaluate(t => seek(t), start);
      await page.waitForFunction(() => !player.seeking && player.readyState >= 2);
      await page.evaluate(() => {
        window.lastPreviewFrame = 0;
        function presented(now, frame) {
          window.lastPreviewFrame = frame.mediaTime;
          window.frameCallback = player.requestVideoFrameCallback(presented);
        }
        window.frameCallback = player.requestVideoFrameCallback(presented);
      });
      await page.locator('#play').click();
      // At the browser's native 16× limit this would take at least 2.5 seconds.
      await page.waitForFunction(t => window.lastPreviewFrame >= t, start + 40, {timeout: 1700});
      await page.evaluate(() => player.cancelVideoFrameCallback(window.frameCallback));
      if (end) await page.waitForFunction(t => player.currentTime > t && Math.abs(player.playbackRate - 1) < .001, end + .15, {timeout: 2000});
      await page.evaluate(() => player.pause());
    }
    async function saveCopy() {
      await page.locator('#save-copy').click();
      await page.waitForFunction(source => !saving && edit.item.id !== source, id, {timeout: 60000});
      return path.join(library, await page.evaluate(() => edit.item.id));
    }

    const speed = page.locator('#speed');
    await speed.selectOption('custom');
    await page.locator('#custom-speed').fill('61');
    await page.locator('#custom-speed').press('Enter');
    assert.equal(await page.locator('#speed-dialog').isVisible(), true);
    await page.locator('#custom-speed').fill('37.5');
    await page.locator('#custom-speed').press('Enter');
    assert.equal(await speed.inputValue(), '37.5');
    await speed.selectOption('60');
    await page.locator('#undo').click();
    assert.equal(await speed.inputValue(), '37.5');
    await page.locator('#reset').click();
    await speed.selectOption('60');
    assert.match(await page.locator('#output-duration').textContent(), /00:01\.2/);
    await page.locator('#undo').click();
    assert.equal(await speed.inputValue(), '1');
    await speed.selectOption('60');
    await page.locator('#reset').click();
    assert.equal(await speed.inputValue(), '1');
    await speed.selectOption('60');
    await preview(0);
    checkExport(await saveCopy(), 1.2, [[.3, 18], [.9, 54]], .5);
    console.log('PASS: global 60× preview, undo, reset and export');

    await page.evaluate(source => openEditor(items.find(item => item.id === source)), id);
    await page.waitForFunction(() => player.readyState >= 2);
    await page.locator('#bunch-tool').click();
    const point = time => page.evaluate(t => {
      const rect = canvas.getBoundingClientRect();
      return [rect.left + metrics().x(t), rect.top + 145];
    }, time);
    await page.mouse.move(...await point(6));
    await page.mouse.down();
    await page.mouse.move(...await point(66), {steps: 8});
    await page.mouse.up();
    await page.mouse.click(...await point(36), {button: 'right'});
    await page.locator('#bunch-speed').fill('61');
    await page.locator('#bunch-apply').click();
    assert.equal(await page.locator('#bunch-dialog').isVisible(), true);
    await page.locator('#bunch-speed').fill('60');
    await page.locator('#bunch-apply').click();
    await page.locator('#bunch-dialog').waitFor({state: 'hidden'});
    const {start, end, duration, curve} = await page.evaluate(() => edit.bunches[0]);
    assert.deepEqual(curve, LINEAR_CURVE);
    assert.ok(Math.abs(duration - (end - start) / 60) < 1e-10);
    assert.equal(await speed.inputValue(), '1');
    await page.mouse.click(...await point(36), {button: 'right'});
    assert.equal(Number(await page.locator('#bunch-speed').inputValue()), 60);
    await page.locator('#bunch-apply').click();
    assert.equal(await page.evaluate(() => edit.bunches[0].duration), duration);
    await preview(start, end);
    const after = start + duration;
    checkExport(await saveCopy(), after + 72 - end, [
      [1.5, 1.5], [4.5, 4.5], [start + .25, start + 15], [start + .75, start + 45],
      [after + 1.5, end + 1.5], [after + 4.5, end + 4.5]
    ], start + .4);
    console.log('PASS: a 60× section reopens exactly and preserves normal timing on both sides');

    const mixed = await page.evaluate(data => window.framebox.save(data), {id, start: 0, end: 72, cuts: [], copy: true, bunches: [
      {start: 6, end: 66, duration: 1, curve: LINEAR_CURVE},
      {start: 70, end: 71, duration: .6, curve: realtimeCurve(1, .6)}
    ]});
    const mixedFile = path.join(library, mixed.id);
    checkTone(mixedFile, 5.7, 440);
    checkTone(mixedFile, 6.4, 800);
    checkTone(mixedFile, 7.1, 200);
    console.log('PASS: an eased range elsewhere in the video does not shift the 60× audio boundaries');

    for (const change of [{speed: 61}, {bunches: [{start: 6, end: 66, duration: 60 / 61, curve: LINEAR_CURVE}]}]) {
      await assert.rejects(page.evaluate(data => window.framebox.save(data), {id, start: 0, end: 72, cuts: [], ...change}));
    }
    assert.deepEqual(await fs.readFile(file), original);
    assert.deepEqual(errors, []);
    console.log('PASS: speeds above 60× are rejected and the original is unchanged');
  } finally {
    await app?.close();
    await fs.rm(library, {recursive: true, force: true, maxRetries: 5});
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
