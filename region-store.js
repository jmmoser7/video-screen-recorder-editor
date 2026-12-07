const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const geometryKeys = ['displayId', 'x', 'y', 'width', 'height'];

function validRegion(region) {
  return region && typeof region.id === 'string' &&
    geometryKeys.every(key => Number.isFinite(region[key])) &&
    region.width > 0 && region.height > 0;
}

class RegionStore {
  constructor(file) {
    this.file = file;
    this.entries = [];
    this.pending = Promise.resolve();
  }

  async load() {
    try {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8'));
      this.entries = Array.isArray(data) ? data.filter(validRegion) : [];
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    return this.list();
  }

  list() {
    return this.entries.map(entry => ({ ...entry }));
  }

  update(change) {
    const operation = this.pending.then(async () => {
      const next = change(this.entries);
      await fs.mkdir(path.dirname(this.file), { recursive: true });
      const temporary = this.file + '.tmp';
      await fs.writeFile(temporary, JSON.stringify(next, null, 2));
      await fs.rename(temporary, this.file);
      this.entries = next;
      return this.list();
    });
    this.pending = operation.catch(() => {});
    return operation;
  }

  remember(region) {
    return this.update(entries => {
      const existing = entries.find(entry => geometryKeys.every(key => entry[key] === region[key]));
      const next = { ...region, id: existing?.id || randomUUID(), usedAt: Date.now() };
      return [next, ...entries.filter(entry => entry.id !== next.id)];
    });
  }

  remove(id) {
    return this.update(entries => entries.filter(entry => entry.id !== id));
  }
}

module.exports = { RegionStore };
