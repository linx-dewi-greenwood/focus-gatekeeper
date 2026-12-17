const path = require('node:path');
const fs = require('node:fs');
const {pathToFileURL} = require('node:url');
const {spawnSync} = require('node:child_process');
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(),'focus-ui-'));
const edge = process.env.BROWSER_BIN || path.join(process.env['ProgramFiles(x86)'] || '', 'Microsoft/Edge/Application/msedge.exe');
const base = pathToFileURL(path.resolve(__dirname,'../../extension')+path.sep);
const file = path.join(dir,'test.html');
const html = `<!doctype html><meta charset=utf-8><base href="${base}">
<link rel=stylesheet href=theme.css><link rel=stylesheet href=popup.css>
<main id=app></main><script>
window.errors=[];
window.onerror=(msg,src,line)=>errors.push(msg+' '+line);
window.onunhandledrejection=e=>errors.push(String(e.reason));
window.__focusHub=true; window.hubBridge={};
// Virtual time in --dump-dom does not reliably advance compositor frames.
window.requestAnimationFrame=f=>setTimeout(()=>f(performance.now()),16);
window.cancelAnimationFrame=clearTimeout;
window.sent=[]; Object.assign(window.chrome ||= {},{
  runtime:{id:'test',sendMessage:async m=>{sent.push(m);return {records:[]}},
    onMessage:{addListener:f=>window.receive=f}},
  storage:{local:{get:async()=>({}),set:async()=>{}},onChanged:{addListener:()=>{}}}
});
</script>
${['theme','stats','opening','layout','share','popup','content','content'].map(n=>'<script src="'+n+'.js"></script>').join('')}
<script>window.onload=()=> (${properties})().then(()=>document.title=errors.join(' / ') || 'PASS').catch(e=>document.title=e.stack)</script>`;
try {
  fs.writeFileSync(file,html);
  for(const width of [480,800,1200]){
    const r=spawnSync(edge,['--headless','--no-first-run','--user-data-dir='+path.join(dir,'profile'),
      '--window-size='+width+',800','--virtual-time-budget=2500','--dump-dom',pathToFileURL(file).href],
      {encoding:'utf8',timeout:20000,maxBuffer:8e6});
    const title=r.stdout?.match(/<title>(.*?)<\/title>/s)?.[1];
    if(r.status!==0 || title!=='PASS') throw Error(width+' '+(title || r.error || r.stderr));
    console.log('PASS renderer',width);
  }
} finally {
  fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
}
async function properties(){
  const check=(v,msg)=>{if(!v) throw Error(msg)};
  const frame=()=>new Promise(r=>setTimeout(r,100));
  for(const p of ['auto','review','focus','review','auto']){
    menuOpen=addOpen=true;
    setPreset(p);
    check(!menuOpen && !addOpen && !app.querySelector('.menu'),'menu '+p);
    menuOpen=true;
    document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}));
    check(!menuOpen,'Esc');
  }
  const input=app.querySelector('[data-in=custom]');
  for(const v of ['0','1','19','240','241','3x45','']){
    input.focus(); input.click(); input.value=v;
    input.dispatchEvent(new Event('input',{bubbles:true}));
    check(document.activeElement===input && input.isConnected && form.customMin===v.replace(/\D/g,''),'custom '+v);
    check(input.classList.contains('bad')===['0','241','3x45'].includes(v),'range '+v);
  }
  const tile=document.createElement('section');
  tile.className='aw'; tile.dataset.id='test';
  tile.innerHTML='<div class="wh" data-drag="1">title</div>';
  app.append(tile);
  const hd=tile.firstChild;
  hd.setPointerCapture=()=>{};
  for(const dx of [0,1,2]){
    const count=sent.length;
    hd.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
    check(adrag?.w===tile,'drag handler missing');
    tile.style.left=(tile.offsetLeft+dx)+'px';
    hd.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
    check(sent.length===count,'click saved layout');
  }
  tile.remove();
  const wrap=document.createElement('div');
  wrap.className='embw';
  wrap.innerHTML='<canvas width="96" height="96"></canvas>';
  document.body.append(wrap);
  for(const h of [120,210,300]){
    wrap.style.height=h+'px';
    const c=wrap.firstChild;
    check(c.offsetWidth>0 && c.offsetWidth===c.offsetHeight,'emblem');
  }
  wrap.remove();
  // Use the real panel and its clock; no live storage or native window required.
  const savedState=state, savedRecords=records, savedLayout=autoL;
  const now=Date.now();
  state={...state,season:'b4',focus:{id:'demo',title:'test',timeboxMin:50,startedAt:now,endsAt:now+3000000,stats:{},branches:[]},
    unlocked:{stack:0,where:0,plot:0},detours:[],history:[]};
  records=[];autoL={pos:{where:[8,320],plot:[8,420]},hidden:[]};
  render();
  const region=selector=>getComputedStyle(app.querySelector(selector)).getPropertyValue('-webkit-app-region');
  check(region('.wmain')==='drag' && region('.wmain button')==='no-drag','multi-window drag and controls');
  autoL.hidden=['stack','where','plot'];render();
  check(region('.wmain')==='drag','single widget window drag');
  autoL.hidden=[];render();
  check(region('.wmain')==='drag','restore window drag');
  const arc=focusArc;
  check(arc && arc.dots.length===50,'missing arc');
  check(getComputedStyle(arc.el).opacity==='0.24' && getComputedStyle(arc.el).pointerEvents==='none','arc style');
  const pixels=arc.cv.getContext('2d').getImageData(0,0,300,300).data;
  check(!pixels[3] && pixels.some((v,i)=>i%4===3 && v>0),'first session emblem');
  for(const minutes of [50,25,0,-1]){
    state.focus.endsAt=Date.now()+minutes*60000;
    tick();
    check(arc.faded===50-Math.max(0,minutes),'time progress');
    if(minutes<=0 && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      check(arc.cv.style.transform.includes('41deg'),'arc rotation end');
  }
  const stack=app.querySelector('[data-id=stack]');
  stack.style.top='530px';sizeDesk();
    const moved=stack.getBoundingClientRect(), area=focusArc.box;
  check(area.y+area.h<=moved.top||area.x>=moved.right||area.x+area.w<=moved.left,'arc covers moved tile');
  records=[{usedMin:25,endedAt:now,detours:2}];
  state.season='b2';render();
  check(focusArc.season==='b2' && focusArc.records===records,'theme and daily records');
  setPreset('review');check(!app.querySelector('.focus-arc'),'review arc');
  state.unlocked={};setPreset('auto');  check(focusArc,'manual extra space ignored');
  for(const season of FocusTheme.order){
    state.season=season; document.documentElement.dataset.season=season; render();
    const a=focusArc, palette=arcPalette(FocusTheme.colors(season));
    check(getComputedStyle(a.dots[0]).backgroundColor==='rgb('+palette.ink.join(', ')+')','dot '+season);
    const data=a.cv.getContext('2d').getImageData(0,0,300,300).data;
    const colors=new Set(new Uint32Array(data.buffer));
    for(const color of [palette.ink,palette.ring,palette.core]){
      const pixel=new Uint32Array(new Uint8Array([...color,255]).buffer)[0];
      check(colors.has(pixel),'emblem '+season+' '+color);
    }
  }
  document.documentElement.dataset.season=savedState.season||'b1';
  // Resize a real child viewport independently of its fixed-size widget.
  const child=document.createElement('iframe');
  child.style.cssText='position:fixed;left:0;top:0;width:416px;height:335px;border:0';
  const loaded=new Promise(resolve=>child.onload=resolve);
  child.srcdoc='<!doctype html><meta charset=utf-8><base href="'+document.baseURI+'">'+
    '<link rel=stylesheet href=theme.css><link rel=stylesheet href=popup.css><main id=app></main>'+
    '<script>window.__focusHub=true;window.hubBridge={};window.chrome ||= {};chrome.runtime={sendMessage:async()=>({state:'+JSON.stringify(state)+',records:[]})};window.requestAnimationFrame=f=>setTimeout(f,10);<\/script>'+
    ['theme','stats','opening','layout','popup'].map(n=>'<script src="'+n+'.js"><\/script>').join('');
  document.body.append(child);await loaded;await frame();
  // Flush the new viewport before delivering resize under headless virtual time.
  const notifyResize=()=>{
    void child.offsetWidth;
    child.contentWindow.dispatchEvent(new Event('resize'));
  };
  const arcEl=()=>child.contentDocument.querySelector('.focus-arc');
  check(child.contentDocument.querySelector('.aw')&&!arcEl(),'compact panel should have no arc');
  for(const [w,h] of [[490,335],[900,680],[1060,720],[720,500]]){
    child.style.width=w+'px';child.style.height=h+'px';notifyResize();
    await frame();await frame();
    const el=arcEl();check(el && !el.querySelector('canvas').hidden,'missing resized arc '+w);
    check(parseFloat(el.style.left)+parseFloat(el.style.width)===w && parseFloat(el.style.top)+parseFloat(el.style.height)===h,'viewport '+w);
  }
  child.style.width='416px';child.style.height='335px';notifyResize();await frame();await frame();
  check(!arcEl(),'stale arc after shrink');child.remove();
  state=savedState;records=savedRecords;autoL=savedLayout;render();
  state={...savedState,focus:null,unlocked:{}};setPreset('auto');
  check(focusArc && !focusArc.cv.hidden && focusArc.cv.isConnected,'idle arc');
  check(focusArc.faded===0,'idle has no elapsed time');
  state=savedState;render();
  check(document.querySelectorAll('#focus-shield-root').length===1,'singleton');
  const root=document.querySelector('#focus-shield-root').shadowRoot;
  for(const n of [1,6,16]){
    const card={kind:'switch',cid:innerWidth+'-'+n,lineTitle:'事'.repeat(n),level:2,host:'test'};
    const show=()=>receive({cmd:'card',card},null,()=>{});
    show();
    const el=root.querySelector('.card');
    show(); show();
    check(el && root.querySelectorAll('.card').length===1 && root.querySelector('.card')===el,'duplicate');
    await frame(); await frame();
    for(const a of root.getAnimations()) if(Number.isFinite(a.effect.getTiming().iterations)) a.finish();
    const b=el.getBoundingClientRect();
    check(Math.abs(b.left+b.right-innerWidth)<2 && Math.abs(b.top+b.bottom-innerHeight)<2,'center '+JSON.stringify(b));
    const em=el.querySelector('em');
    for(const size of [14,21]){
      em.style.fontSize=size+'px';
      const r=em.getBoundingClientRect(), s=em.querySelector('.blob').getBoundingClientRect();
      check(s.left<=r.left && s.right>=r.right && s.top<=r.top && s.bottom>=r.bottom,'ink');
    }
  }
}
