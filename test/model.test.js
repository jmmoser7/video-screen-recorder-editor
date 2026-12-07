const {test}=require('node:test');
const assert=require('node:assert/strict');
const {retained,cutsNormalized,viewZoom}=require('../model');
test('overlapping, reversed and out-of-range whiteouts become a disjoint union',()=>{
  assert.deepEqual(cutsNormalized([[8,6],[2,5],[4,7],[-5,1],[11,20]],0,12),[[0,1],[2,8],[11,12]]);
});
test('trim and middle cuts retain only the expected source intervals',()=>{
  assert.deepEqual(retained(1,10,[[3,4],[6,8]]),[[1,3],[4,6],[8,10]]);
  assert.deepEqual(retained(2,4,[[0,9]]),[]);
  assert.deepEqual(retained(0,5,[]),[[0,5]]);
});
test('zoom anchors the cursor and clamps to the complete source',()=>{
  assert.deepEqual(viewZoom(0,10,10,2,.5),[1,6]);
  assert.deepEqual(viewZoom(1,6,10,2,10),[0,10]);
  const [a,b]=viewZoom(0,.1,.1,.05,.1);assert.equal(a,0);assert.equal(b,.1);
});
