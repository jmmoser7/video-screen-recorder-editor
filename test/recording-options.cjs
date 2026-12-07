const { _electron } = require('playwright');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const closes = async (page, action) => {
  try { await action(); } catch (error) { if (!page.isClosed()) throw error; }
};

async function run() {
  const library = await fs.mkdtemp(path.join(os.tmpdir(), 'framebox-options-'));
  const env = { ...process.env, FRAMEBOX_LIBRARY: library };
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = () => _electron.launch({
    ...(process.env.FRAMEBOX_EXE ? { executablePath: process.env.FRAMEBOX_EXE, args: [] } : { args: [root] }),
    env, timeout: 60000
  });
  let app = await launch();
  app.process().stderr.on('data', data => process.stderr.write(data));
  try {
    let main = await app.firstWindow();
    main.setDefaultTimeout(15000);
    await main.locator('#empty').waitFor();
    await main.evaluate(() => window.framebox.select(1));
    const selector = app.windows().find(page => page.url().includes('selector.html'));
    await selector.waitForLoadState();
    await closes(selector, () => selector.evaluate(() => window.framebox.selected({ x: 120, y: 120, width: 320, height: 320 })));
    await main.waitForFunction(() => !!region && savedRegions.length === 1, {}, { polling: 100 });
    const saved = await main.evaluate(() => savedRegions[0]);
    const frame = app.windows().find(page => page.url().includes('frame.html'));
    await frame.waitForLoadState();
    await frame.bringToFront();
    await frame.locator('#toggle').click();
    await frame.waitForFunction(() => document.body.dataset.status === 'recording');
    await new Promise(resolve => setTimeout(resolve, 1000));
    await frame.locator('#toggle').click();
    await frame.waitForFunction(() => document.body.dataset.status === 'paused');
    await frame.locator('#options').click();
    await frame.getByRole('menuitem', { name: 'Continue recording' }).click();
    await frame.waitForFunction(() => document.body.dataset.status === 'recording');
    assert.equal((await fs.readdir(library)).filter(name => name.endsWith('.mp4')).length, 0);
    await new Promise(resolve => setTimeout(resolve, 800));
    await frame.locator('#options').click();
    await frame.getByRole('menuitem', { name: 'New recording' }).click();
    await main.waitForFunction(() => items.length === 1, {}, { polling: 100 });
    await frame.waitForFunction(() => document.body.dataset.status === 'recording');
    assert.equal(frame.isClosed(), false);
    await new Promise(resolve => setTimeout(resolve, 900));
    await closes(frame, () => frame.keyboard.press('Escape'));
    await main.waitForFunction(() => !recording && items.length === 2, {}, { polling: 100 });
    assert.equal(new Set(await main.evaluate(() => items.map(item => item.id))).size, 2);
    console.log('PASS: Continue appends to the current clip; New saves it and starts a separate clip in the same frame');

    await main.locator('.saved-region-use').click();
    await main.waitForFunction(() => !!region, {}, { polling: 100 });
    assert.equal(await main.evaluate(() => savedRegions.length), 1);
    assert.deepEqual(await main.evaluate(() => ({ width: region.width, height: region.height })), { width: 320, height: 320 });
    const recalled = app.windows().find(page => page.url().includes('frame.html'));
    await recalled.waitForLoadState();
    await recalled.evaluate(() => window.framebox.startCapture());
    await new Promise(resolve => setTimeout(resolve, 1000));
    await closes(recalled, () => recalled.evaluate(() => {
      const unsubscribe = window.framebox.on('capture-state', state => {
        if (state.status === 'starting') {
          unsubscribe();
          window.framebox.dismissCapture().catch(() => {});
        }
      });
      return window.framebox.newCapture();
    }));
    await main.waitForFunction(() => !region, {}, { polling: 100 });
    await main.waitForFunction(() => !recording && items.length === 4, {}, { polling: 100 });
    assert.equal(recalled.isClosed(), true);
    console.log('PASS: stopping during the new-clip handoff closes the frame and saves both clips');
    console.log('PASS: sidebar recall restores the saved region without duplicate entries');

    await app.close();
    app = await launch();
    main = await app.firstWindow();
    await main.locator('.saved-region-use').waitFor();
    assert.equal(await main.evaluate(() => savedRegions[0].id), saved.id);
    await main.locator('.saved-region-delete').click();
    await main.waitForFunction(() => savedRegions.length === 0);
    await app.close();
    app = await launch();
    main = await app.firstWindow();
    await main.locator('#no-saved-regions').waitFor();
    assert.equal(await main.locator('.saved-region-row').count(), 0);
    console.log('PASS: saved regions and their deletion persist across app restarts');
  } catch (error) {
    for (const page of app.windows()) {
      console.error(page.url(), await page.locator('body').innerText().catch(() => 'closed'));
      if (page.url().includes('frame.html')) console.error(await page.locator('#toggle').getAttribute('title').catch(() => 'closed'));
    }
    throw error;
  } finally {
    await app.close();
  }
}

run().catch(error => { console.error(error); process.exitCode = 1; });
