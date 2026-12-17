const {performance} = require('node:perf_hooks');
const assert = require('node:assert/strict');
const before = require(require('node:path').resolve(process.argv[2])).resolve;
const after = require('../../extension/layout').resolve;
function median(fn, rows) {
  let count = 1;
  function run() {
    const start = performance.now();
    for (let i=0;i<count;i++) fn(rows);
    return performance.now()-start;
  }
  while (run()<12) count*=2;
  return Array.from({length:9},run).sort((a,b)=>a-b)[4]*1000/count;
}
for (const [n,step] of [[8,119],[8,0],[100,0],[200,0]]) {
  const rows = Array.from({length:n},(_,id)=>({id,x:8,y:8+step*id,w:390,h:120}));
  assert.deepEqual(after(rows),before(rows));
  const a=median(before,rows), b=median(after,rows);
  console.log({n,step,oldUs:a,newUs:b,speedup:a/b});
}
