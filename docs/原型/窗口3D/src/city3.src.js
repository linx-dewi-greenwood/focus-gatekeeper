// 一事一毕 · 中控窗景 v3：构成主义白色废城 + 离轴投影（裸眼 3D）
// 窗格 = 一块真实的“玻璃”，鼠标位置 = 观看者眼睛的位置；画面按离轴透视投影到窗格上，
// 所以城市像是嵌在窗格后面的立体空间里。全部程序生成，无外部素材。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export function createCity(container, opts = {}) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seed = opts.seed || 1919;
  const R = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const rr = (a, b) => a + R() * (b - a);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const WHITE = 0xefeee4;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(WHITE);
  scene.fog = new THREE.Fog(WHITE, 40, 260);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 600);

  /* ---------- 光：大面积白，阴影只是浅灰 ---------- */
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd9d7d0, 2.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.5);
  sun.position.set(-70, 90, 40); sun.target.position.set(0, 0, -50);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -120, right: 120, top: 120, bottom: -120, near: 1, far: 400 });
  sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.3; sun.shadow.radius = 4;
  scene.add(sun, sun.target);

  /* ---------- 材质 ---------- */
  const white = new THREE.MeshLambertMaterial({ color: 0xf4f2e8 });
  const offwhite = new THREE.MeshLambertMaterial({ color: 0xe3e1d2 });
  const black = new THREE.MeshLambertMaterial({ color: 0x2e2c1a });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x2e2c1a, transparent: true, opacity: .8, fog: true });
  const latticeMat = new THREE.LineBasicMaterial({ color: 0x2e2c1a, transparent: true, opacity: .85, fog: true });

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshLambertMaterial({ color: 0xeceadf }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

  /* ---------- 几何收集：白体块合并成一个网格，轮廓线合并成一组线 ---------- */
  const solids = { white: [], offwhite: [], black: [] };
  const edgeGeos = [], latticePts = [];
  const tmpM = new THREE.Matrix4(), tmpE = new THREE.Euler(), tmpQ = new THREE.Quaternion();
  function place(geo, x, y, z, rx = 0, ry = 0, rz = 0, mat = 'white', edges = true) {
    tmpM.compose(new THREE.Vector3(x, y, z), tmpQ.setFromEuler(tmpE.set(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(tmpM);
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.deleteAttribute('uv'); solids[mat].push(g);
    if (edges) edgeGeos.push(new THREE.EdgesGeometry(geo, 25));
  }
  const box = (w, h, d, x, y, z, rx, ry, rz, mat, e) => place(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz, mat, e);
  const line = (a, b) => latticePts.push(a.x, a.y, a.z, b.x, b.y, b.z);

  // 舒霍夫式双曲面格构塔（只画线）
  function shukhov(x, z, r0, h, sections, broken) {
    let y = 0, r = r0;
    for (let s = 0; s < sections; s++) {
      const sh = h / sections, r1 = r * .78, n = 28, twist = Math.PI * .55;
      const tilt = broken && s === sections - 1 ? .35 : 0;
      const top = (i, k) => { const a = i / n * Math.PI * 2 + k * twist; return new THREE.Vector3(x + Math.cos(a) * r1 + tilt * sh, y + sh - tilt * 2, z + Math.sin(a) * r1); };
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2, b = new THREE.Vector3(x + Math.cos(a) * r, y, z + Math.sin(a) * r);
        line(b, top(i, 1)); line(b, top(i, -1));
        line(b, new THREE.Vector3(x + Math.cos(a + Math.PI * 2 / n) * r, y, z + Math.sin(a + Math.PI * 2 / n) * r)); // 环
      }
      y += sh; r = r1;
    }
  }
  // 倾斜的螺旋格构（向第三国际纪念塔式的构成致意，但不复刻）
  function spiral(x, z, h, r, lean) {
    const pts = [];
    for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * Math.PI * 5;
      pts.push(new THREE.Vector3(x + Math.cos(a) * r * (1 - t * .6) + t * h * lean, t * h, z + Math.sin(a) * r * (1 - t * .6))); }
    for (let i = 0; i < pts.length - 1; i++) line(pts[i], pts[i + 1]);
    for (let i = 0; i < pts.length - 8; i += 8) line(pts[i], pts[i + 8].clone().setY(pts[i + 8].y * .98));
    line(new THREE.Vector3(x, 0, z), new THREE.Vector3(x + h * lean, h, z)); // 斜脊
  }
  // 桁架梁：两根弦杆 + 斜腹杆
  function truss(a, b, d) {
    const dir = b.clone().sub(a), n = Math.max(4, dir.length() / 2.2 | 0), up = new THREE.Vector3(0, d, 0);
    for (let i = 0; i < n; i++) {
      const p = a.clone().addScaledVector(dir, i / n), q = a.clone().addScaledVector(dir, (i + 1) / n);
      line(p, q); line(p.clone().add(up), q.clone().add(up)); line(p, q.clone().add(up)); line(p, p.clone().add(up));
    }
  }

  /* ---------- 城市布局：中央广场，四周是构成主义体块 ---------- */
  // 体块建筑：主体 + 悬挑 + 斜插的梁；部分残破
  function block(x, z, w, d, h, ry) {
    box(w, h, d, x, h / 2, z, 0, ry, 0, R() < .7 ? 'white' : 'offwhite');
    const ca = Math.cos(ry), sa = Math.sin(ry);
    if (R() < .55) { // 悬挑出去的一截
      const cw = w * rr(.6, 1.1), ch = rr(2.5, 5), side = R() < .5 ? -1 : 1, off = side * (w / 2 + cw / 2 - rr(1, 3));
      box(cw, ch, d * rr(.5, .8), x + off * ca, h - rr(2, h * .4), z - off * sa, 0, ry, R() < .2 ? rr(-.12, .12) : 0);
    }
    if (R() < .35) { // 屋顶上的小体块 / 圆筒
      if (R() < .5) place(new THREE.CylinderGeometry(rr(2, 4), rr(2, 4), rr(3, 8), 32), x, h + 3, z, 0, 0, 0, 'white');
      else box(w * .4, rr(3, 7), d * .4, x + rr(-2, 2), h + 2.5, z, 0, ry + .3, 0);
    }
    if (R() < .4) { // 斜插的长梁（有的断了）
      const L = rr(14, 30), ang = rr(.35, .8) * (R() < .5 ? 1 : -1);
      box(.8, L * (R() < .25 ? .55 : 1), .8, x + rr(-w / 2, w / 2), h * .6, z + rr(-d / 2, d / 2), 0, ry, ang, 'white');
    }
    if (R() < .25) { // 竖向窗带：黑色细条
      box(.15, h * .7, d * .25, x + (w / 2 + .05) * ca, h * .5, z - (w / 2 + .05) * sa, 0, ry, 0, 'black', false);
    }
  }
  for (let ring = 0; ring < 7; ring++) {
    const rad = 48 + ring * 26, n = 8 + ring * 5;
    for (let i = 0; i < n; i++) {
      const a = (i + rr(0, .6)) / n * Math.PI * 2;
      if (Math.sin(a) > .2 && ring < 3) continue;                   // 身后不放（看不到）
      if (ring < 2 && Math.abs(Math.cos(a)) < .45) continue;        // 近处正前方留空，让视线穿过广场
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a)) + Math.PI / 2) < .1 && ring < 4) continue; // 正前方留一条大街
      const x = Math.cos(a) * (rad + rr(-5, 5)), z = Math.sin(a) * (rad + rr(-5, 5));
      const h = rr(8, 26) * (R() < .12 ? 2.4 : 1) * (1 + ring * .1);
      block(x, z, rr(8, 18), rr(7, 14), R() < .1 ? h * .35 : h, -a + Math.PI / 2 + (R() < .5 ? 0 : rr(-.4, .4)));
    }
  }
  shukhov(-34, -70, 7, 58, 4, true);
  shukhov(52, -120, 8, 70, 5, false);
  spiral(14, -95, 52, 11, .22);
  truss(new THREE.Vector3(-50, 18, -60), new THREE.Vector3(-14, 26, -78), 2.2);   // 两栋楼之间断掉的连廊
  truss(new THREE.Vector3(30, 14, -50), new THREE.Vector3(48, 7, -44), 1.8);
  // 塔吊：竖桁架 + 斜臂，臂断了一截垂下来
  truss(new THREE.Vector3(-70, 0, -110), new THREE.Vector3(-70, 46, -110), 2);
  truss(new THREE.Vector3(-74, 46, -110), new THREE.Vector3(-36, 49, -112), 1.6);
  line(new THREE.Vector3(-36, 49, -112), new THREE.Vector3(-34, 30, -112));
  // 构成主义的黑色几何：一块黑方板、一个黑圆盘，在白城里当视觉锚点
  box(9, 9, .4, 34, 24, -74, 0, -.5, .26, 'black', false);
  place(new THREE.CylinderGeometry(6, 6, .4, 48), -22, 30, -88, Math.PI / 2, .4, 0, 'black', false);
  box(.5, 22, .5, -22, 11, -88.5, 0, 0, 0, 'white');
  // 倒下的圆柱体 + 碎块
  place(new THREE.CylinderGeometry(3, 3, 16, 32), 22, 3, -52, 0, .7, Math.PI / 2, 'white');
  for (let i = 0; i < 160; i++) {
    const a = rr(-Math.PI, 0), r = rr(12, 70), s = R() < .06 ? rr(.6, 1.4) : rr(.1, .45);
    box(s * rr(.8, 2), s * rr(.3, 1), s * rr(.8, 1.6), Math.cos(a) * r, s * .3, Math.sin(a) * r - 4, rr(0, .4), R() * 3, rr(0, .4), R() < .85 ? 'white' : 'offwhite', s > .5);
  }
  // 地面上的长直线：构成主义的斜向构图
  [[-60, 6, 60, -140], [-90, -40, 80, -10], [10, 4, -30, -150]].forEach(([x1, z1, x2, z2]) =>
    line(new THREE.Vector3(x1, .02, z1), new THREE.Vector3(x2, .02, z2)));

  // 中央花坛（白色混凝土圆环）+ 芽
  place(new THREE.CylinderGeometry(2.6, 2.7, .7, 64, 1, true), 0, .35, -8, 0, 0, 0, 'white');
  place(new THREE.RingGeometry(2.25, 2.6, 64), 0, .7, -8, -Math.PI / 2, 0, 0, 'white');
  const soil = new THREE.Mesh(new THREE.CircleGeometry(2.25, 64), new THREE.MeshLambertMaterial({ color: 0xcfcac0 }));
  soil.rotation.x = -Math.PI / 2; soil.position.set(0, .45, -8); soil.receiveShadow = true; scene.add(soil);

  for (const [k, geos] of Object.entries(solids)) if (geos.length) {
    const m = new THREE.Mesh(mergeGeometries(geos), { white, offwhite, black }[k]); m.castShadow = m.receiveShadow = true; scene.add(m);
  }
  scene.add(new THREE.LineSegments(mergeGeometries(edgeGeos), lineMat));
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(latticePts, 3));
  scene.add(new THREE.LineSegments(lg, latticeMat));

  const leaf = new THREE.MeshLambertMaterial({ color: 0x5f6c22 });
  const sprout = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.04, .06, 1, 6), leaf); stem.position.y = .5;
  const lgeo = new THREE.SphereGeometry(.3, 12, 6); lgeo.scale(1, .18, .45);
  const l1 = new THREE.Mesh(lgeo, leaf); l1.position.set(-.24, 1, 0); l1.rotation.z = .5;
  const l2 = new THREE.Mesh(lgeo, leaf); l2.position.set(.24, 1.05, 0); l2.rotation.z = -.5;
  sprout.add(stem, l1, l2); sprout.position.set(0, .45, -8); sprout.visible = false;
  sprout.traverse(o => o.castShadow = true); scene.add(sprout);

  /* ---------- 尘烟与飘尘（浅灰，白底上很轻） ---------- */
  const puffTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const s = g.createRadialGradient(64, 64, 0, 64, 64, 64); s.addColorStop(0, 'rgba(255,255,255,1)'); s.addColorStop(.5, 'rgba(255,255,255,.4)'); s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
  const puffs = [];
  function spawnPuff(now) {
    const dir = R() < .5 ? 1 : -1, grp = [];
    for (let i = 0; i < 12; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: 0x8f8f78, transparent: true, opacity: 0, depthWrite: false }));
      const s = rr(7, 16); sp.userData = { dx: rr(-14, 14), dy: rr(-2.5, 2.5), dz: rr(-5, 5), s, ph: R() * 6 }; scene.add(sp); grp.push(sp);
    }
    puffs.push({ grp, x: -dir * 110, y: rr(3, 14), z: rr(-80, -25), vx: dir * rr(2, 3), born: now, life: rr(50, 70) * 1000 });
  }
  let nextPuff = performance.now() + 1500;
  // 飘尘：一部分就在“玻璃”前后，裸眼 3D 时最有纵深感
  const ashN = 420, ashPos = new Float32Array(ashN * 3);
  for (let i = 0; i < ashN; i++) { ashPos[i * 3] = rr(-30, 30); ashPos[i * 3 + 1] = rr(0, 16); ashPos[i * 3 + 2] = rr(-40, 3); }
  const ashGeo = new THREE.BufferGeometry(); ashGeo.setAttribute('position', new THREE.BufferAttribute(ashPos, 3));
  scene.add(new THREE.Points(ashGeo, new THREE.PointsMaterial({ color: 0x55534f, size: .07, transparent: true, opacity: .55, depthWrite: false })));

  /* ---------- 离轴投影：窗格是玻璃，鼠标是眼睛 ---------- */
  const GLASS_W = 12, GLASS_Y = 4.2, VIEW_D = 15;   // 玻璃宽度（世界单位）、玻璃中心高度、眼睛到玻璃的距离
  let glassH = 7.2, tx = 0, ty = 0, cx = 0, cy = 0;
  addEventListener('pointermove', e => {               // 整个窗口内都追踪（与卡片倾斜一致）
    const r = container.getBoundingClientRect(), reach = 260;
    tx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width / 2 + reach)));
    ty = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height / 2)) / (r.height / 2 + reach)));
  });
  document.addEventListener('pointerleave', () => { tx = ty = 0; });
  function project() {
    const ex = cx * GLASS_W * .55, ey = GLASS_Y - cy * glassH * .45, n = .1, f = 600, k = n / VIEW_D;
    camera.position.set(ex, ey, VIEW_D);
    camera.quaternion.identity();
    const l = (-GLASS_W / 2 - ex) * k, r = (GLASS_W / 2 - ex) * k, t = (GLASS_Y + glassH / 2 - ey) * k, b = (GLASS_Y - glassH / 2 - ey) * k;
    camera.projectionMatrix.makePerspective(l, r, t, b, n, f);
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  }
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false); glassH = GLASS_W * h / w;
  }
  new ResizeObserver(resize).observe(container); resize();

  let running = true, prev = performance.now(), last = 0;
  function tick(now) {
    if (!running) return;
    requestAnimationFrame(tick);
    const moving = Math.abs(tx - cx) + Math.abs(ty - cy) > .001;
    if (!moving && now - last < 33) return;              // 静止时 30 帧
    const dt = Math.min(.1, (now - prev) / 1000); prev = now; last = now;
    const k = reduce ? 1 : 1 - Math.pow(.004, dt);
    cx += (tx - cx) * k; cy += (ty - cy) * k;
    project();
    if (!reduce) {
      if (now > nextPuff) { spawnPuff(now); nextPuff = now + rr(9000, 20000); }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i], age = now - p.born;
        if (age > p.life) { p.grp.forEach(s => { scene.remove(s); s.material.dispose(); }); puffs.splice(i, 1); continue; }
        p.x += p.vx * dt; const fade = Math.min(1, age / 6000, (p.life - age) / 6000), grow = 1 + age / p.life * .8;
        p.grp.forEach(s => { const u = s.userData; s.position.set(p.x + u.dx * grow, p.y + u.dy + Math.sin(now / 4000 + u.ph), p.z + u.dz);
          s.scale.set(u.s * grow, u.s * .65 * grow, 1); s.material.opacity = .28 * fade; });
      }
      const a = ashGeo.attributes.position.array;
      for (let i = 0; i < ashN; i++) { a[i * 3] += dt * .5; a[i * 3 + 1] += Math.sin(now / 1800 + i) * dt * .12 - dt * .04;
        if (a[i * 3] > 30) a[i * 3] = -30; if (a[i * 3 + 1] < 0) a[i * 3 + 1] = 16; }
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
