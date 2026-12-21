const {_electron: electron} = require('playwright');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const ffmpeg = require('ffmpeg-static');
const ffprobe = require('ffprobe-static').path;
const {curveValue, realtimeCurve, LINEAR_CURVE, editedDuration} = require('../model');

async function main() {
  const library = await fs.mkdtemp(path.join(os.tmpdir(), 'framebox-bunch-'));
  const root = path.resolve(__dirname, '..');
  const id = 'Clip-2026-11-09T14-00-00.mp4', file = path.join(library, id);
  const frames = Buffer.alloc(120 * 96 * 54 * 3);
  for (let i = 0; i < 120; i++) frames.fill(i * 2, i * 96 * 54 * 3, (i + 1) * 96 * 54 * 3);
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-f', 'rawvideo', '-pixel_format', 'rgb24', '-video_size', '96x54', '-framerate', '30', '-i', 'pipe:0', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', file], {input: frames, windowsHide: true});
  execFileSync(ffmpeg, ['-y', '-v', 'error', '-i', file, '-frames:v', '1', file + '.jpg'], {windowsHide: true});
  const original = await fs.readFile(file);
  const env = {...process.env, FRAMEBOX_LIBRARY: library}; delete env.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({executablePath: process.env.FRAMEBOX_EXE, args: process.env.FRAMEBOX_EXE ? [] : [root], env});
  try {
    const page = await app.firstWindow(); page.setDefaultTimeout(30000);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.locator('.card-media').dblclick();
    await page.waitForFunction(() => player.readyState >= 2);
    await page.evaluate(() => { player.muted = true; });
    await page.locator('#bunch-tool').click();
    const box = await page.locator('#timeline').boundingBox();
    const point = time => page.evaluate(time => ({x: canvas.getBoundingClientRect().left + metrics().x(time), y: canvas.getBoundingClientRect().top + 145}), time);
    let a = await point(1), b = await point(3);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, {steps: 10}); await page.mouse.up();
    assert.equal(await page.evaluate(() => edit.bunches.length), 1);
    b = await point(3);
    const initialLeft = await point(1);
    await page.keyboard.down('Alt'); await page.mouse.move(b.x, b.y); await page.mouse.down();
    await page.mouse.move(b.x - (box.width - 28) / 4, b.y, {steps: 12}); await page.mouse.up(); await page.keyboard.up('Alt');
    assert.ok(Math.abs(await page.evaluate(() => edit.bunches[0].duration) - 1) < .02);
    assert.ok(Math.abs((await point(1)).x - initialLeft.x) < 1);
    assert.equal(await page.evaluate(() => edit.hi - edit.lo), 4);
    await page.waitForFunction(() => Math.abs(player.currentTime - 3) < .02);
    assert.ok(await page.evaluate(() => metrics().x(edit.item.duration) < canvas.clientWidth - 100));
    await page.screenshot({path: path.join(root, 'artifacts', 'bunch-gap.png')});
    console.log('PASS: highlight and Alt-drag compress the selected source range');

    a = await point(1);
    const farEnd = await point(3);
    await page.keyboard.down('Alt'); await page.mouse.move(a.x, a.y); await page.mouse.down();
    await page.mouse.move(a.x - (box.width - 28) / 8, a.y, {steps: 10}); await page.mouse.up(); await page.keyboard.up('Alt');
    assert.ok(Math.abs(await page.evaluate(() => edit.bunches[0].duration) - 1.5) < .02);
    assert.equal(await page.evaluate(() => edit.bunches[0].start), 1);
    assert.ok(Math.abs((await point(3)).x - farEnd.x) < 1);
    assert.equal(await page.evaluate(() => edit.hi - edit.lo), 4);
    await page.waitForFunction(() => Math.abs(player.currentTime - 1) < .02);
    await page.locator('#undo').click();
    a = await point(1);
    const beforeLeftCompression = await point(3);
    await page.keyboard.down('Alt'); await page.mouse.move(a.x, a.y); await page.mouse.down();
    await page.mouse.move(a.x + (box.width - 28) / 8, a.y, {steps: 8}); await page.mouse.up(); await page.keyboard.up('Alt');
    assert.ok(Math.abs((await point(3)).x - beforeLeftCompression.x) < 1);
    assert.ok(await page.evaluate(() => metrics().x(0) > 100));
    assert.equal(await page.evaluate(() => edit.hi - edit.lo), 4);
    await page.locator('#undo').click();
    b = await point(3);
    const later = await point(3.5);
    await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.mouse.move(later.x, later.y, {steps: 8}); await page.mouse.up();
    assert.ok(Math.abs(await page.evaluate(() => edit.bunches[0].end) - 3.5) < .02);
    await page.waitForFunction(() => Math.abs(player.currentTime - 3.5) < .02);
    await page.locator('#undo').click();
    a = await point(1);
    const inset = await point(1.25), anchoredEnd = await point(3);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(inset.x, inset.y, {steps: 8}); await page.mouse.up();
    assert.ok(Math.abs(await page.evaluate(() => edit.bunches[0].start) - 1.25) < .02);
    await page.waitForFunction(() => Math.abs(player.currentTime - 1.25) < .02);
    assert.ok(Math.abs((await point(3)).x - anchoredEnd.x) < 1);
    await page.locator('#undo').click();
    await page.locator('#zoom-in').click();
    a = await point(2);
    const beforeMapper = await page.evaluate(() => edit.bunches[0]);
    const eased = realtimeCurve(beforeMapper.end - beforeMapper.start, beforeMapper.duration);
    const beforePan = await page.evaluate(() => edit.lo);
    await page.mouse.move(a.x, a.y); await page.mouse.down({button: 'right'});
    await page.mouse.move(a.x - 40, a.y, {steps: 6}); await page.mouse.up({button: 'right'});
    assert.equal(await page.locator('#bunch-dialog').isVisible(), false);
    assert.ok(await page.evaluate(before => edit.lo > before, beforePan));
    await page.locator('#fit').click();
    assert.equal(await page.evaluate(() => edit.offset), 0);
    assert.ok(Math.abs(await page.evaluate(() => edit.hi - edit.lo) - 3) < .02);
    assert.ok(Math.abs(await page.evaluate(() => metrics().x(edit.item.duration)) - (box.width - 14)) < 1);
    console.log('PASS: left-edge stretch, undo and right-drag panning over bunches');

    a = await point(2);
    await page.mouse.click(a.x, a.y, {button: 'right'});
    await page.locator('#bunch-dialog').waitFor();
    await page.locator('#curve-ease').click();
    async function dragGraphHandle(index, x, y) {
      const handleBox = await page.locator(`#curve-handle-${index}`).boundingBox();
      const target = await page.evaluate(({x, y}) => { const p = new DOMPoint(40 + x * 280, 270 - y * 250).matrixTransform(bunchGraph.getScreenCTM()); return {x: p.x, y: p.y}; }, {x, y});
      await page.mouse.move(handleBox.x + handleBox.width / 2, handleBox.y + handleBox.height / 2); await page.mouse.down();
      await page.mouse.move(target.x, target.y, {steps: 12}); await page.mouse.up();
    }
    await dragGraphHandle(0, .9, .95);
    assert.ok(await page.evaluate(() => bunchDraft.curve[0] > bunchDraft.curve[2] && bunchDraft.curve[1] > bunchDraft.curve[3] - .1));
    await dragGraphHandle(1, .1, .05);
    assert.ok(await page.evaluate(() => bunchDraft.curve[2] < bunchDraft.curve[0] && bunchDraft.curve[3] < bunchDraft.curve[1]));
    await page.locator('#curve-ease').click();
    const handle = await page.locator('#curve-handle-0').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
    await page.mouse.move(handle.x + 20, handle.y - 15, {steps: 8}); await page.mouse.up();
    assert.ok(await page.evaluate(() => bunchDraft.curve[1] > 0));
    await page.locator('#bunch-cancel').click();
    assert.deepEqual(await page.evaluate(() => edit.bunches[0]), beforeMapper);
    await page.mouse.click(a.x, a.y, {button: 'right'});
    await page.locator('#curve-linear').click();
    await page.screenshot({path: path.join(root, 'artifacts', 'bunch-graph.png')});
    await page.locator('#bunch-apply').click();
    assert.deepEqual(await page.evaluate(() => edit.bunches[0].curve), LINEAR_CURVE);
    await page.locator('#undo').click();
    assert.deepEqual(await page.evaluate(() => edit.bunches[0]), beforeMapper);
    await page.mouse.click(a.x, a.y, {button: 'right'}); await page.locator('#curve-ease').click(); await page.locator('#bunch-apply').click();
    assert.deepEqual(await page.evaluate(() => edit.bunches[0].curve), eased);
    console.log('PASS: graph handles, presets, cancel and undo');

    await page.evaluate(() => seek(1));
    await page.locator('#play').click();
    await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => player.currentTime > 1 && player.currentTime < 2));
    await page.locator('#play').click();
    await page.locator('#save-copy').click();
    await page.waitForFunction(source => !saving && edit.item.id !== source, id, {timeout: 60000});
    const output = path.join(library, await page.evaluate(() => edit.item.id));
    const info = JSON.parse(execFileSync(ffprobe, ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', output], {windowsHide: true, encoding: 'utf8'}));
    assert.ok(Math.abs(Number(info.format.duration) - 3) < .1);
    assert.ok(info.streams.some(stream => stream.codec_type === 'audio'));
    assert.deepEqual(await fs.readFile(file), original);
    for (const fraction of [.25, .5, .75]) {
      const pixel = execFileSync(ffmpeg, ['-v', 'error', '-ss', String(1 + fraction), '-i', output, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], {windowsHide: true});
      const source = 1 + 2 * curveValue(fraction, eased);
      assert.ok(Math.abs(pixel[0] - source * 60) < 8, `Retimed content mismatch at ${fraction}: ${pixel[0]} vs ${source * 60}`);
    }
    const audio = execFileSync(ffmpeg, ['-v', 'error', '-ss', '2.8', '-i', output, '-t', '0.15', '-vn', '-f', 'f32le', '-ar', '24000', '-ac', '1', 'pipe:1'], {windowsHide: true});
    let energy = 0;
    for (let i = 0; i < audio.length; i += 4) energy += audio.readFloatLE(i) ** 2;
    assert.ok(Math.sqrt(energy / (audio.length / 4)) > .03, 'Retimed audio must continue through the end');
    console.log('PASS: saved frames follow the S-curve and preserve the original');
    const invalid = await page.evaluate(async source => {
      try { await api.save({id: source, start: 0, end: 4, cuts: [], bunches: [{start: 1, end: 3, duration: 1, curve: [1.1, .2, .1, .8]}]}); return false; }
      catch { return true; }
    }, id);
    assert.equal(invalid, true); assert.deepEqual(await fs.readFile(file), original);
    const mixed = {id, start: .5, end: 3.5, cuts: [[1.4, 1.7]], speed: 1.5, copy: true, bunches: [
      {start: 0, end: 2, duration: 4, curve: LINEAR_CURVE},
      {start: 2, end: 4, duration: 1, curve: [.8, .9, .2, .1]}
    ]};
    const mixedResult = await page.evaluate(data => api.save(data), mixed);
    assert.ok(Math.abs(mixedResult.duration - editedDuration(mixed.start, mixed.end, mixed.cuts, mixed.bunches, mixed.speed)) < .1);
    const silentId = 'Clip-2026-11-09T14-00-01.mp4';
    execFileSync(ffmpeg, ['-y', '-v', 'error', '-i', file, '-an', '-c:v', 'copy', path.join(library, silentId)], {windowsHide: true});
    const silent = await page.evaluate(data => api.save(data), {...mixed, id: silentId});
    assert.equal(silent.audio, false);
    assert.ok(Math.abs(silent.duration - mixedResult.duration) < .1);
    console.log('PASS: multiple bunches combine with trimming, whiteout, global speed and silent video');
    assert.deepEqual(errors, []);
    console.log('Output:', output);
  } finally { await app.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
