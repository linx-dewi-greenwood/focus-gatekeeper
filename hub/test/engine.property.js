const assert = require('node:assert/strict');
const E = require('../../extension/engine');

(async () => {
  for (const n of [2,3,8,32]) {
    let persisted=null;
    const scheduled=[];
    const engine=E.createEngine({
      load:async()=>structuredClone(persisted),
      save:async s=>{persisted=structuredClone(s)},
      schedule:(...args)=>scheduled.push(args)
    });
    const results=await Promise.all(Array.from({length:n},(_,i)=>
      engine.startFocus({title:'task'+i,timeboxMin:25,level:i%4})));
    assert.equal(results.filter(r=>r.ok).length,1);
    assert.equal(persisted.focus.title,'task0');
    assert.deepEqual(scheduled,[['focus',persisted.focus.endsAt]]);
  }
  for (const name of ['Word','Code','My Tool','程序']) {
    for (const suffix of ['','.exe','.EXE']) for (const pad of ['',' ','\t']) {
      const canonical=E.normApp(pad+name+suffix+pad);
      assert.equal(canonical,name.toLowerCase());
      assert.equal(E.normApp(canonical),canonical);
    }
  }
  for (let i=0; i<128; i++) {
    const line = id => ({id, lastTabId:i, returnTabId:i+1, endsAt:Date.now()+3600000+id});
    const old = {focus:line(0), detours:Array.from({length:i%(E.MAX_DEPTH+1)},(_,j)=>line(j+1)),
      suspended:[line(99)], later:i%2 ? [{}] : [], unlocked:{rules:0}};
    const s = E.migrate(structuredClone(old));
    assert.deepEqual(E.migrate(structuredClone(s)),s);
    for (const l of [s.focus,...s.detours,...s.suspended]) {
      assert.deepEqual(l.lastPlace,{kind:'tab',tabId:i});
      assert.deepEqual(l.returnPlace,{kind:'tab',tabId:i+1});
    }
    E.applyUnlocks(s,12);
    const first = {...s.unlocked};
    s.later=[]; s.detours=[];
    E.applyUnlocks(s,24);
    assert.equal(first.rules,0);
    for (const k of Object.keys(first)) assert.equal(s.unlocked[k],first[k]);

    const domain = 'site'+i+'.example';
    s.focus.allowed=[domain];
    for (const [host,expected] of [[domain,true],['a.'+domain,true],['a'+domain,false],[domain+'.other',false]])
      assert.equal(E.isAllowed(s,{kind:'tab',host}),expected,host);

    const alarms=[];
    const engine=E.createEngine({load:async()=>structuredClone(old),schedule:(...args)=>alarms.push(args)});
    const expected=[['focus',old.focus.endsAt],...old.detours.map(d=>['detour:'+d.id,d.endsAt])];
    for(let retry=0; retry<3; retry++){
      await engine.resync();
      assert.deepEqual(alarms.splice(0),expected);
      const recovered=await engine.getState();
      assert.equal(recovered.focus.id,old.focus.id);
      assert.equal(recovered.focus.endsAt,old.focus.endsAt);
    }
  }
  console.log('PASS engine properties (128 states)');
})().catch(e=>{console.error(e);process.exitCode=1});
