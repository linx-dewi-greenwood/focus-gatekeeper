const assert = require('node:assert/strict');
const { resolve } = require('../../extension/layout');
let seed = 954;
const pick = n => Math.floor((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) * n / 2**32);

// Independent oracle: search one pixel at a time, measuring actual intersection.
for (let trial = 0; trial < 800; trial++) {
  const input = Array.from({length: 1 + pick(16)}, (_, id) =>
    ({id, x: pick(32)-8, y: pick(32)-8, w: 2+pick(20), h: 2+pick(20)}));
  const original = structuredClone(input);
  const pos = resolve(input);
  assert.deepEqual(input, original);
  const placed = [];
  for (const r of input) {
    let y = r.y;
    while (placed.some(p => Math.min(p.x+p.w,r.x+r.w)-Math.max(p.x,r.x)>1 &&
      Math.min(p.y+p.h,y+r.h)-Math.max(p.y,y)>1)) y++;
    assert.deepEqual(pos[r.id], [r.x,y], JSON.stringify({trial,input}));
    placed.push({...r,y});
  }
  assert.deepEqual(resolve(placed), pos);
}
for (const n of [1, 8, 200, 201, 202, 512]) {
  const pos = resolve(Array.from({length:n}, (_,id)=>({id,x:0,y:0,w:2,h:2})));
  for (let i=0;i<n;i++) assert.equal(pos[i][1],i);
}
console.log('PASS layout properties (seed 954)');

const {arcPocket} = require('../../extension/layout');
assert.equal(arcPocket(416,316,[{x:8,y:8,w:400,h:300}]),null);
for(let trial=0;trial<500;trial++){
  const tiles=Array.from({length:1+pick(8)},()=>{
    const x=pick(640),y=pick(600);
    return {x,y,w:1+pick(675-x),h:1+pick(680-y)};
  });
  const b=arcPocket(675,680,tiles);
  if(!b)continue;
  assert.ok(b.x>=0 && b.y>=0 && b.x+b.w<=675 && b.y+b.h<=680);
  assert.ok(tiles.every(t=>t.x>=b.x+b.w||t.x+t.w<=b.x||t.y>=b.y+b.h||t.y+t.h<=b.y));
  assert.deepEqual(arcPocket(675,680,tiles.reverse(),b),b);
}
console.log('PASS arc pocket properties (500 layouts)');
