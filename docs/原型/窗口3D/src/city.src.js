// 一事一毕 · 中控窗景：末日城市（Three.js，程序生成，无外部素材）
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function createCity(container, opts = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seed = opts.seed || 20261208;
  const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rr = (a, b) => a + R() * (b - a);

  /* ---------- 渲染器 ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const FOG = new THREE.Color(0xc4c2bd);
  scene.fog = new THREE.FogExp2(FOG, 0.0078);
  const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 900);

  /* ---------- 天空：灰白渐变 + 雾后的太阳 ---------- */
  const sunDir = new THREE.Vector3(-0.55, 0.32, -0.77).normalize();
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: sunDir } },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 sun;
      void main(){ float h = clamp(d.y, -0.1, 1.);
        vec3 top = vec3(.50,.50,.49), hor = vec3(.80,.79,.76);
        vec3 c = mix(hor, top, pow(max(h,0.), .55));
        float s = max(dot(d, sun), 0.); c += vec3(.95,.93,.88) * (pow(s, 64.) * .55 + pow(s, 6.) * .12);
        gl_FragColor = vec4(c, 1.); }`
  })));

  /* ---------- 光 ---------- */
  scene.add(new THREE.HemisphereLight(0xdedcd6, 0x5a5955, 1.25));
  const sun = new THREE.DirectionalLight(0xf2efe8, 1.6);
  sun.position.copy(sunDir).multiplyScalar(120); sun.target.position.set(0, 0, -30);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -110, right: 110, top: 110, bottom: -110, near: 1, far: 400 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.4;
  scene.add(sun, sun.target);

  /* ---------- 贴图（canvas 生成） ---------- */
  function canvasTex(w, h, draw, repeat = true) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
  }
  const noise = (g, w, h, n, a) => { for (let i = 0; i < n; i++) { const v = R() * 255 | 0; g.fillStyle = `rgba(${v},${v},${v},${a})`; g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); } };
  // 立面：一张贴图 = 4 层 × 4 扇窗；左下角一小块是纯混凝土（屋顶就用这块）
  function facade(base, style) {
    return canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = `rgb(${base},${base},${base - 3})`; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, .06);
      for (let fy = 0; fy < 4; fy++) {
        const y0 = fy * 64;
        g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, y0 + 58, w, 6);            // 楼板线
        for (let fx = 0; fx < 4; fx++) {
          const x0 = fx * 64 + (style ? 10 : 14), ww = style ? 44 : 36, wh = style ? 34 : 38, y = y0 + 12;
          const r = R();
          const v1 = 22 + R() * 22 | 0, v2 = 70 + R() * 45 | 0;
          if (r < .5) g.fillStyle = `rgb(${v1},${v1},${v1 + 2})`;     // 黑洞洞的窗
          else if (r < .8) g.fillStyle = `rgb(${v2},${v2 + 1},${v2 + 3})`; // 残留玻璃
          else g.fillStyle = `rgb(${base - 30},${base - 30},${base - 32})`;                                    // 封死
          g.fillRect(x0, y, ww, wh);
          g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x0, y + wh, ww, 3);  // 窗台
          if (R() < .35) { g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.beginPath(); let x = x0 + ww / 2, yy = y + wh; g.moveTo(x, yy);
            for (let k = 0; k < 5; k++) { x += rr(-8, 8); yy += rr(4, 10); g.lineTo(x, yy); } g.stroke(); } // 裂缝
          if (R() < .3) { const s = g.createLinearGradient(0, y + wh, 0, y + wh + 30); s.addColorStop(0, 'rgba(0,0,0,.25)'); s.addColorStop(1, 'rgba(0,0,0,0)');
            g.fillStyle = s; g.fillRect(x0 + 4, y + wh, ww - 8, 30); }           // 雨渍
        }
      }
      g.fillStyle = `rgb(${base - 6},${base - 6},${base - 8})`; g.fillRect(0, 0, 8, 8);
    });
  }
  const FACADES = [facade(150, 0), facade(128, 1), facade(168, 0), facade(112, 1)].map(map =>
    new THREE.MeshStandardMaterial({ map, roughness: .95, metalness: 0 }));

  const groundTex = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#7d7c78'; g.fillRect(0, 0, w, h); noise(g, w, h, 40000, .08);
    g.strokeStyle = 'rgba(30,30,28,.35)'; g.lineWidth = 2;
    for (let i = 0; i <= w; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
    for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(${R() < .5 ? '20,20,18' : '200,198,192'},${rr(.04, .12)})`; g.fillRect((R() * 16 | 0) * 64, (R() * 16 | 0) * 64, 64, 64); } // 换色地砖
    g.strokeStyle = 'rgba(15,15,14,.55)'; g.lineWidth = 1.4;
    for (let k = 0; k < 70; k++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 8; s++) { x += rr(-20, 20); y += rr(-20, 20); g.lineTo(x, y); } g.stroke(); }
    for (let k = 0; k < 30; k++) { const x = R() * w, y = R() * h, r = rr(20, 90), s = g.createRadialGradient(x, y, 0, x, y, r);
      s.addColorStop(0, 'rgba(25,25,23,.22)'); s.addColorStop(1, 'rgba(25,25,23,0)'); g.fillStyle = s; g.fillRect(x - r, y - r, r * 2, r * 2); } // 污渍
  });
  groundTex.repeat.set(40, 40);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1200), new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  /* ---------- 楼：按材质合并成少量网格 ---------- */
  const TILE_W = 12, TILE_H = 14;                       // 一张立面贴图对应的世界尺寸
  const buckets = FACADES.map(() => []);
  function box(w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv, dims = [[d, h], [d, h], null, null, [w, h], [w, h]];
    for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
      const k = f * 4 + i, dm = dims[f];
      if (!dm) uv.setXY(k, uv.getX(k) * .02, uv.getY(k) * .02);         // 屋顶/底：纯混凝土
      else uv.setXY(k, uv.getX(k) * dm[0] / TILE_W, uv.getY(k) * dm[1] / TILE_H + (y - h / 2) / TILE_H);
    }
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    return geo;
  }
  function building(x, z, w, d, h, ry) {
    const b = buckets[R() * buckets.length | 0];
    const lean = R() < .08 ? rr(-.06, .06) : 0;
    b.push(box(w, h, d, x, h / 2, z, ry, 0, lean));
    if (R() < .25) {                                       // 退台：上面再叠一截窄一点的
      const h2 = h * rr(.25, .6); b.push(box(w * rr(.55, .8), h2, d * rr(.55, .8), x, h + h2 / 2, z, ry));
    }
    if (R() < .12) {                                       // 烧空的骨架层：楼板 + 柱子
      const floors = 3 + (R() * 4 | 0), fh = 3.4, ca = Math.cos(ry), sa = Math.sin(ry);
      for (let f = 1; f <= floors; f++) b.push(box(w * (f === floors ? rr(.4, .8) : 1), .35, d, x, h + f * fh, z, ry, 0, f === floors ? rr(-.12, .12) : 0));
      for (const [ux, uz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]]) {
        const lx = ux * (w / 2 - .4), lz = uz * (d / 2 - .4), ch = fh * floors * rr(.5, 1);
        b.push(box(.5, ch, .5, x + lx * ca + lz * sa, h + ch / 2, z - lx * sa + lz * ca, ry));
      }
      return;
    }
    const r = R();
    if (r < .45) {                                         // 断顶：几块高低不一的残段
      const n = 2 + (R() * 3 | 0);
      for (let i = 0; i < n; i++) { const pw = w / n, ph = rr(1, h * .18);
        b.push(box(pw * rr(.6, 1), ph, d * rr(.5, 1), x + (-w / 2 + pw * (i + .5)) * Math.cos(ry), h + ph / 2, z - (-w / 2 + pw * (i + .5)) * Math.sin(ry), ry, rr(-.15, .15), rr(-.1, .1))); }
    } else if (r < .6) {                                   // 塌了一角
      b.push(box(w * .5, h * .25, d * .6, x + w * .2, h + 1, z, ry, rr(-.4, .4), rr(.3, .7)));
    }
    if (R() < .2) b.push(box(.3, rr(4, 12), .3, x + rr(-w / 3, w / 3), h + 4, z + rr(-d / 3, d / 3), 0, rr(-.2, .2), rr(-.2, .2))); // 天线/钢筋
  }
  // 环形布置的街区，中央留出广场
  for (let ring = 0; ring < 9; ring++) {
    const rad = 62 + ring * 24, count = 10 + ring * 5;
    for (let i = 0; i < count; i++) {
      const a = (i + R() * .5) / count * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a)) + Math.PI / 2) < .09 && ring < 6) continue; // 正前方留一条街
      const x = Math.cos(a) * (rad + rr(-6, 6)), z = Math.sin(a) * (rad + rr(-6, 6));
      const tall = R() < .12 ? rr(2.2, 3.4) : 1, h = rr(10, 34) * tall * (1 + ring * .12);
      const collapsed = R() < .12;
      building(x, z, rr(9, 18), rr(9, 16), collapsed ? h * .3 : h, -a + Math.PI / 2 + rr(-.15, .15));
    }
  }
  for (let i = 0; i < 14; i++) {                           // 雾里远远的巨塔
    const a = -Math.PI / 2 + rr(-1.3, 1.3), rad = rr(240, 330);
    building(Math.cos(a) * rad, Math.sin(a) * rad, rr(16, 30), rr(16, 30), rr(90, 170), R() * 3);
  }
  buckets.forEach((geos, i) => { if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), FACADES[i]); m.castShadow = m.receiveShadow = true; scene.add(m); });

  /* ---------- 广场：碎块、倒下的板、路灯、中央花坛 ---------- */
  const concrete = new THREE.MeshStandardMaterial({ color: 0x8a8984, roughness: 1 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x3d3d3a, roughness: .7, metalness: .3 });
  const rubble = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), concrete, 700);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), E = new THREE.Euler();
  for (let i = 0; i < rubble.count; i++) {
    const a = R() * Math.PI * 2, r = 7 + Math.pow(R(), .6) * 70, s = R() < .06 ? rr(.6, 1.4) : rr(.06, .4);
    P.set(Math.cos(a) * r, s * .3, Math.sin(a) * r); Q.setFromEuler(E.set(R() * 3, R() * 3, R() * 3)); S.set(s * rr(.7, 1.6), s * rr(.4, 1), s * rr(.7, 1.4));
    rubble.setMatrixAt(i, M.compose(P, Q, S)); rubble.setColorAt(i, new THREE.Color().setScalar(rr(.45, 1)));
  }
  rubble.castShadow = rubble.receiveShadow = true; scene.add(rubble);
  for (let i = 0; i < 7; i++) {                            // 倒下的混凝土板
    const a = rr(-2.6, -.5), r = rr(18, 40), s = new THREE.Mesh(new THREE.BoxGeometry(rr(4, 9), .5, rr(2, 5)), concrete);
    s.position.set(Math.cos(a) * r, rr(.4, 1.2), Math.sin(a) * r + 4); s.scale.setScalar(rr(.6, 1)); s.rotation.set(rr(-.3, .3), R() * 3, rr(.15, .45));
    s.castShadow = s.receiveShadow = true; scene.add(s);
  }
  [[-11, 4, 0], [12, -6, .9], [-16, -20, .3], [17, 8, 0]].forEach(([x, z, bend]) => { // 路灯（有的弯了）
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 5, 0), new THREE.Vector3(.4 + bend, 6.4 - bend * 1.5, 0), new THREE.Vector3(1.6 + bend * 1.4, 6.2 - bend * 3.2, 0)]);
    const pole = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, .09, 6), dark); pole.position.set(x, 0, z); pole.rotation.y = R() * 6; pole.castShadow = true; scene.add(pole);
  });
  const planter = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.95, .7, 48, 1, true), concrete);
  const rimTop = new THREE.Mesh(new THREE.RingGeometry(2.45, 2.8, 48), concrete); rimTop.rotation.x = -Math.PI / 2; rimTop.position.y = .35;
  const soil = new THREE.Mesh(new THREE.CircleGeometry(2.45, 48), new THREE.MeshStandardMaterial({ color: 0x57514a, roughness: 1 }));
  soil.rotation.x = -Math.PI / 2; soil.position.y = .26;
  rim.position.y = .35; [rim, rimTop, soil].forEach(m => { m.castShadow = m.receiveShadow = true; planter.add(m); });
  scene.add(planter);

  // 一颗芽（开始一件事后出现；将来按专注时长长高，岔路长成枝丫）
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7d68, roughness: .8 });
  const sprout = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.03, .045, .7, 6), leafMat); stem.position.y = .35;
  const leafG = new THREE.SphereGeometry(.22, 10, 6); leafG.scale(1, .2, .5);
  const l1 = new THREE.Mesh(leafG, leafMat); l1.position.set(-.18, .7, 0); l1.rotation.z = .5;
  const l2 = new THREE.Mesh(leafG, leafMat); l2.position.set(.18, .74, 0); l2.rotation.z = -.5;
  sprout.add(stem, l1, l2); sprout.position.y = .26; sprout.scale.setScalar(1.6); sprout.visible = false; planter.add(sprout);

  /* ---------- 尘烟与飘尘 ---------- */
  const puffTex = canvasTex(128, 128, (g, w) => { const s = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    s.addColorStop(0, 'rgba(255,255,255,1)'); s.addColorStop(.5, 'rgba(255,255,255,.45)'); s.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = s; g.fillRect(0, 0, w, w); }, false);
  const puffs = [];
  function spawnPuff(now) {
    const dir = R() < .5 ? 1 : -1, z = rr(-90, -25), y = rr(3, 18), grp = [];
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x6f6d68, transparent: true, opacity: 0, depthWrite: false }));
      const s = rr(8, 20); sp.scale.set(s, s * .7, 1); sp.userData = { dx: rr(-16, 16), dy: rr(-3, 3), dz: rr(-6, 6), s, ph: R() * 6 };
      scene.add(sp); grp.push(sp);
    }
    puffs.push({ grp, x: -dir * 120, y, z, vx: dir * rr(2.2, 3.4), born: now, life: rr(55, 75) * 1000 });
  }
  let nextPuff = performance.now() + 1500;
  const ashN = 500, ashPos = new Float32Array(ashN * 3);
  for (let i = 0; i < ashN; i++) { ashPos[i * 3] = rr(-60, 60); ashPos[i * 3 + 1] = rr(0, 25); ashPos[i * 3 + 2] = rr(-60, 20); }
  const ashGeo = new THREE.BufferGeometry(); ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  const ash = new THREE.Points(ashGeo, new THREE.PointsMaterial({ color: 0x4a4946, size: .09, transparent: true, opacity: .6, depthWrite: false }));
  scene.add(ash);

  /* ---------- 视角：鼠标在窗上划过就跟着转 ---------- */
  const eye = new THREE.Vector3(0, 4.2, 17);
  camera.position.copy(eye);
  let tx = 0, ty = 0, cx = 0, cy = 0, hover = false;
  container.addEventListener('pointermove', e => {
    const r = container.getBoundingClientRect();
    tx = ((e.clientX - r.left) / r.width) * 2 - 1; ty = ((e.clientY - r.top) / r.height) * 2 - 1; hover = true;
  });
  container.addEventListener('pointerleave', () => { tx = ty = 0; hover = false; });

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container); resize();

  /* ---------- 循环：悬停 60 帧，平时 30 帧，看不见时停 ---------- */
  let last = 0, running = true, prev = performance.now();
  const look = new THREE.Vector3();
  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    const settling = Math.abs(tx - cx) + Math.abs(ty - cy) > .002;
    if (!hover && !settling && now - last < 33) return;
    const dt = Math.min(.1, (now - prev) / 1000); prev = now; last = now;
    const k = reduce ? 1 : 1 - Math.pow(.02, dt);         // 平滑跟随
    cx += (tx - cx) * k; cy += (ty - cy) * k;
    const yaw = -cx * .62, pitch = -cy * .16 + .1, idle = reduce ? 0 : Math.sin(now / 5200) * .015;
    camera.position.set(eye.x + cx * 1.6, eye.y - cy * .4, eye.z);
    look.set(Math.sin(yaw + idle) * 60, eye.y + Math.tan(pitch) * 60, eye.z - Math.cos(yaw + idle) * 60);
    camera.lookAt(look);
    if (!reduce) {
      if (now > nextPuff) { spawnPuff(now); nextPuff = now + rr(9000, 20000); }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i], age = now - p.born;
        if (age > p.life) { p.grp.forEach(s => { scene.remove(s); s.material.dispose(); }); puffs.splice(i, 1); continue; }
        p.x += p.vx * dt; const fade = Math.min(1, age / 6000, (p.life - age) / 6000), grow = 1 + age / p.life * .8;
        p.grp.forEach(s => { const u = s.userData; s.position.set(p.x + u.dx * grow, p.y + u.dy + Math.sin(now / 4000 + u.ph), p.z + u.dz);
          s.scale.set(u.s * grow, u.s * .7 * grow, 1); s.material.opacity = .32 * fade; });
      }
      const a = ashGeo.attributes.position.array;
      for (let i = 0; i < ashN; i++) { a[i * 3] += dt * .8; a[i * 3 + 1] += Math.sin(now / 1800 + i) * dt * .15 - dt * .05;
        if (a[i * 3] > 60) a[i * 3] = -60; if (a[i * 3 + 1] < 0) a[i * 3 + 1] = 25; }
      ashGeo.attributes.position.needsUpdate = true;
      if (sprout.visible) sprout.rotation.z = Math.sin(now / 1500) * .05;
    }
    renderer.render(scene, camera);
  }
  requestAnimationFrame(tick);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) running = false; else if (!running) { running = true; prev = performance.now(); requestAnimationFrame(tick); }
  });

  return {
    setPlanted(v) { sprout.visible = !!v; },
    pause() { running = false; },
    resume() { if (!running) { running = true; prev = performance.now(); requestAnimationFrame(tick); } }
  };
}
window.createCity = createCity;
