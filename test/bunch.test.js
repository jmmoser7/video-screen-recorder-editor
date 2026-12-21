const {test} = require('node:test');
const assert = require('node:assert/strict');
const {LINEAR_CURVE, EASE_CURVE, curveValue, bunchTime, bunchSource, editedDuration, previewMap, retimePlan, validateBunches} = require('../model');

test('a minute at 60x becomes one second, with both adjacent sections left at 1x', () => {
  const fast = {start: 5, end: 65, duration: 1, curve: LINEAR_CURVE};
  const bunches = validateBunches([fast], 70);
  assert.equal(editedDuration(0, 70, [], bunches), 11);
  assert.deepEqual(retimePlan(0, 70, [], bunches)[0].knots, [
    {source: 0, output: 0}, {source: 5, output: 5}, {source: 65, output: 6}, {source: 70, output: 11}
  ]);
  const preview = previewMap(0, 70, [], bunches, 1);
  for (const [seconds, source] of [[4, 4], [5.5, 35], [6, 65], [10, 69]]) {
    assert.equal(bunchSource(preview(seconds), bunches), source);
  }
  assert.equal(preview(11), null);
  assert.throws(() => validateBunches([{...fast, duration: 60 / 61}], 70), /duration/);
});

test('60x preview crosses multiple cuts in one tick without losing elapsed time', () => {
  const cuts = [[2.2, 3], [3.2, 5]];
  const preview = previewMap(2, 12, cuts, [], 60);
  assert.ok(Math.abs(preview(1 / 60) - 5.6) < 1e-8);
  assert.equal(preview(.13), null);
  assert.ok(Math.abs(editedDuration(2, 12, cuts, [], 60) - 7.4 / 60) < 1e-8);
});

test('bunch time mapping is invertible for linear, eased and custom curves', () => {
  for (const curve of [LINEAR_CURVE, EASE_CURVE, [.15, .05, .8, .85], [.85, .9, .15, .1]]) {
    const bunches = [{start: 1, end: 3, duration: 1, curve}, {start: 4, end: 5, duration: 2, curve}];
    for (let source = 0; source <= 6; source += .037) assert.ok(Math.abs(bunchSource(bunchTime(source, bunches), bunches) - source) < 1e-7);
    assert.ok(Math.abs(bunchTime(6, bunches) - 6) < 1e-8);
  }
  assert.ok(curveValue(.25, EASE_CURVE) < .25);
  assert.ok(curveValue(.75, EASE_CURVE) > .75);
});

test('trim, whiteouts, bunching and global speed share one duration map', () => {
  const bunches = [{start: 1, end: 3, duration: 1, curve: LINEAR_CURVE}];
  assert.ok(Math.abs(editedDuration(0, 4, [], bunches) - 3) < 1e-8);
  assert.ok(Math.abs(editedDuration(.5, 3.5, [[1.5, 2.5]], bunches, 2) - .75) < 1e-8);
  const plan = retimePlan(.5, 3.5, [[1.5, 2.5]], bunches, 2);
  assert.ok(Math.abs(plan.reduce((sum, range) => sum + range.duration, 0) - .75) < 1e-8);
  for (const range of plan) {
    assert.equal(range.knots[0].source, 0);
    assert.equal(range.knots[0].output, 0);
    for (let i = 1; i < range.knots.length; i++) {
      assert.ok(range.knots[i].source > range.knots[i - 1].source);
      assert.ok(range.knots[i].output > range.knots[i - 1].output);
    }
  }
});

test('invalid and overlapping bunch ranges are rejected before export', () => {
  const bunch = {start: 1, end: 3, duration: 1, curve: LINEAR_CURVE};
  assert.deepEqual(validateBunches(undefined, 4), []);
  assert.throws(() => validateBunches([bunch, {...bunch, start: 2}], 4), /overlap/);
  assert.throws(() => validateBunches([{...bunch, duration: 0}], 4), /duration/);
  assert.deepEqual(validateBunches([{...bunch, curve: [.8, .9, .2, .1]}], 4)[0].curve, [.8, .9, .2, .1]);
  assert.throws(() => validateBunches([{...bunch, curve: [1.1, .1, .2, .9]}], 4), /inside/);
  assert.throws(() => validateBunches([{...bunch, end: 5}], 4), /duration/);
});
