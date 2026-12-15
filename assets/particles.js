// Shared particle field for the redesigned pages: a cloud of points that draws a page's icon
// and morphs from one icon to another. Desktop: fixed background on the right. Phones: a banner
// at the top (sized by #scene in site.css).
//   import { particleField } from './assets/particles.js';
//   const field = particleField(canvas, 'eye');   field.show('envelope');
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

const RED = new THREE.Color('#ff003c'), WHITE = new THREE.Color('#e8e8ea'), TAU = Math.PI * 2;
const W = '#ffffff', R = '#ff003c', S = 256, SIZE = 5;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const phone = matchMedia('(max-width: 860px)'); // must match the phone breakpoint in site.css
const N = phone.matches ? 2600 : 4200;           // fewer particles on phones
const ease = u => u * u * (3 - 2 * u), clamp01 = v => Math.min(1, Math.max(0, v));
const stroke = (g, color, width, path) => { g.strokeStyle = color; g.lineWidth = width; g.beginPath(); path(); g.stroke(); };

// One icon per page, drawn on a 256×256 canvas. Anything drawn in red becomes red particles.
const DRAW = {
  eye(g) { // whoami
    stroke(g, W, 12, () => { g.moveTo(16, 128); g.quadraticCurveTo(128, 18, 240, 128); g.quadraticCurveTo(128, 238, 16, 128); });
    g.fillStyle = R; g.beginPath(); g.arc(128, 128, 44, 0, TAU); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(128, 128, 17, 0, TAU); g.fill();
  },
  padlock(g) { // current_ops: open padlock
    stroke(g, W, 18, () => { g.moveTo(88, 124); g.lineTo(88, 74); g.arc(128, 74, 40, Math.PI, 0); g.lineTo(168, 94); });
    g.fillStyle = R; g.beginPath(); g.roundRect(54, 120, 148, 112, 14); g.fill();
    g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(128, 164, 14, 0, TAU); g.fill(); g.fillRect(121, 166, 14, 34);
  },
  book(g) { // learning: open book
    stroke(g, W, 11, () => { g.moveTo(128, 70); g.quadraticCurveTo(80, 50, 24, 62); g.lineTo(24, 198); g.quadraticCurveTo(80, 186, 128, 206); g.closePath(); });
    stroke(g, W, 11, () => { g.moveTo(128, 70); g.quadraticCurveTo(176, 50, 232, 62); g.lineTo(232, 198); g.quadraticCurveTo(176, 186, 128, 206); g.closePath(); });
    stroke(g, R, 11, () => { g.moveTo(128, 72); g.lineTo(128, 204); });
  },
  chevrons(g) { // progress: rising chevrons
    [190, 134, 78].forEach((y, k) => stroke(g, k === 2 ? R : W, 18, () => { g.moveTo(56, y + 32); g.lineTo(128, y - 32); g.lineTo(200, y + 32); }));
  },
  terminal(g) { // arsenal: terminal prompt
    stroke(g, W, 10, () => g.roundRect(18, 42, 220, 172, 16));
    stroke(g, W, 16, () => { g.moveTo(62, 96); g.lineTo(108, 128); g.lineTo(62, 160); });
    stroke(g, R, 16, () => { g.moveTo(128, 164); g.lineTo(192, 164); });
  },
  flag(g) { // roadmap: milestone flag
    stroke(g, W, 14, () => { g.moveTo(70, 34); g.lineTo(70, 226); });
    g.fillStyle = R; g.beginPath(); g.moveTo(70, 44); g.lineTo(206, 44); g.lineTo(172, 92); g.lineTo(206, 140); g.lineTo(70, 140); g.fill();
  },
  notes(g) { // blog: page of notes
    stroke(g, W, 10, () => g.roundRect(56, 26, 144, 204, 12));
    [76, 108, 140].forEach(y => stroke(g, W, 10, () => { g.moveTo(84, y); g.lineTo(172, y); }));
    stroke(g, R, 10, () => { g.moveTo(84, 172); g.lineTo(140, 172); });
  },
  envelope(g) { // contact
    stroke(g, W, 12, () => g.roundRect(26, 62, 204, 134, 12));
    stroke(g, R, 12, () => { g.moveTo(34, 72); g.lineTo(128, 142); g.lineTo(222, 72); });
  },
};

// Particle targets for an icon: draw it, then sample its pixels (red pixels → red particles).
const sample = draw => {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); g.lineCap = g.lineJoin = 'round';
  draw(g);
  const d = g.getImageData(0, 0, S, S).data, px = [];
  for (let y = 0; y < S; y += 2) for (let x = 0; x < S; x += 2) { const i = (y * S + x) * 4; if (d[i + 3] > 140) px.push(x, y, d[i + 1] < 120 ? 1 : 0); }
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), n = px.length / 3;
  for (let i = 0; i < N; i++) {
    const j = (Math.random() * n | 0) * 3;
    pos.set([(px[j] / S - 0.5) * SIZE + (Math.random() - 0.5) * 0.05, -(px[j + 1] / S - 0.5) * SIZE + (Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.45], i * 3);
    (px[j + 2] ? RED : WHITE).toArray(col, i * 3);
  }
  return { pos, col };
};
const globe = () => {
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    new THREE.Vector3().randomDirection().multiplyScalar(2.4 + (Math.random() - 0.5) * 0.12).toArray(pos, i * 3);
    (Math.random() < 0.12 ? RED : WHITE).toArray(col, i * 3);
  }
  return { pos, col };
};
const cache = {};
const targetFor = name => (cache[name] ??= name === 'globe' ? globe() : sample(DRAW[name]));

export function particleField(canvas, start = 'globe') {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x08080a);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.z = 11;

  let target = targetFor(start), startedAt = -99;
  const pos = target.pos.slice(), col = target.col.slice(), from = { pos: pos.slice(), col: col.slice() };
  const delay = Float32Array.from({ length: N }, Math.random);
  const swirl = Float32Array.from({ length: N * 3 }, () => (Math.random() - 0.5) * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const dot = document.createElement('canvas'); dot.width = dot.height = 64; // soft round sprite
  const dg = dot.getContext('2d'), rg = dg.createRadialGradient(32, 32, 0, 32, 32, 32);
  rg.addColorStop(0, '#fff'); rg.addColorStop(0.4, 'rgba(255,255,255,.8)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
  dg.fillStyle = rg; dg.fillRect(0, 0, 64, 64);
  const group = new THREE.Group();
  group.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: phone.matches ? 0.068 : 0.05, vertexColors: true, map: new THREE.CanvasTexture(dot), transparent: true, depthWrite: false })));
  scene.add(group);

  const mouse = new THREE.Vector2(2, 2), ray = new THREE.Raycaster(), plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), hit = new THREE.Vector3();
  addEventListener('pointermove', e => { // a real mouse only: on touch screens the finger would leave a hole in the particles
    if (e.pointerType === 'mouse') mouse.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight * 2 - 1));
  });
  const resize = () => { // full-screen on desktop, a banner on phones
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();
  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(canvas); // stop once the phone banner scrolls away

  const clock = new THREE.Clock();
  renderer.setAnimationLoop(() => {
    const t = clock.getElapsedTime();
    if (!visible) return;
    const wide = !phone.matches && camera.aspect > 1.1;
    group.position.set(wide ? 3.4 : 0, wide ? 0.5 : phone.matches ? 0.2 : 1.2, 0);
    group.scale.setScalar(phone.matches ? 1.2 : 1);
    let cx = 99, cy = 99;
    ray.setFromCamera(mouse, camera);
    if (mouse.x <= 1 && ray.ray.intersectPlane(plane, hit)) { cx = hit.x - group.position.x; cy = hit.y - group.position.y; }
    const u = reduce ? 1 : clamp01((t - startedAt) / 1.3);
    for (let i = 0; i < N; i++) {
      const ui = ease(clamp01((u - delay[i] * 0.35) / 0.65)), sw = Math.sin(ui * Math.PI); // staggered, swirling mid-flight
      for (let a = 0; a < 3; a++) {
        const j = i * 3 + a;
        pos[j] = from.pos[j] + (target.pos[j] - from.pos[j]) * ui + swirl[j] * sw * 0.5;
        col[j] = from.col[j] + (target.col[j] - from.col[j]) * ui;
      }
      const dx = pos[i * 3] - cx, dy = pos[i * 3 + 1] - cy, d2 = dx * dx + dy * dy;
      if (d2 < 1) { const f = (1 - d2) * 0.5; pos[i * 3] += dx * f; pos[i * 3 + 1] += dy * f; } // cursor pushes particles aside
    }
    geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
    const mx = mouse.x > 1 ? 0 : mouse.x, my = mouse.x > 1 ? 0 : mouse.y;
    group.rotation.y += (Math.sin(t * 0.3) * 0.35 + mx * 0.3 - group.rotation.y) * 0.05;
    group.rotation.x += (-my * 0.2 - group.rotation.x) * 0.05;
    renderer.render(scene, camera);
  });

  return {
    show(name) { // morph from wherever the particles are right now to another icon
      const next = targetFor(name);
      if (next === target) return;
      from.pos.set(pos); from.col.set(col);
      target = next; startedAt = clock.getElapsedTime();
    },
  };
}
