const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { RegionStore } = require('../region-store');

test('saved regions deduplicate, preserve recent order and persist deletion', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'framebox-regions-'));
  const file = path.join(directory, 'regions.json');
  const store = new RegionStore(file);
  await store.load();
  const first = { displayId: 1, x: 10, y: 20, width: 320, height: 180 };
  const second = { displayId: 2, x: 10, y: 20, width: 320, height: 180 };
  await Promise.all([store.remember(first), store.remember(second)]);
  const firstId = store.list()[1].id;
  await store.remember(first);
  assert.equal(store.list().length, 2);
  assert.equal(store.list()[0].id, firstId);
  const reloaded = new RegionStore(file);
  assert.deepEqual(await reloaded.load(), store.list());
  await reloaded.remove(firstId);
  const afterDelete = new RegionStore(file);
  assert.equal((await afterDelete.load()).length, 1);
  assert.equal(afterDelete.list()[0].displayId, 2);
});
