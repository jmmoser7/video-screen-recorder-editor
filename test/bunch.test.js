const {test} = require('node:test');
const assert = require('node:assert/strict');
const {LINEAR_CURVE, EASE_CURVE, curveValue, bunchTime, bunchSource, editedDuration, retimePlan, validateBunches} = require('../model');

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
