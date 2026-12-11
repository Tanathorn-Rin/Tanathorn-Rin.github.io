/* ============================================================
   PortSwigger labs as a sculpture: one cube per lab, one column per
   class, stacked solved-first, read from data/progress.json at runtime.

   1. An SVG still frame is drawn first. It shows at once, it is the
      reduced-motion version, and it stays whenever WebGL or three.js
      is unavailable (or the context is lost).
   2. After the boot, when the browser is idle, three.js r185 renders the
      same pose as ONE InstancedMesh: an edge shader draws solved labs as
      solid ink and unsolved labs as outlines. The canvas cross-fades in
      and drifts slowly; it pauses off-screen and in hidden tabs.

   Hover, tap/drag or arrow keys select a column: it turns red and the
   readout (aria-live) shows the class name and solved/total. At rest the
   readout shows the totals. mount(options) returns { destroy() }.
============================================================ */

const TAU = Math.PI * 2;
const rad = (deg) => deg * Math.PI / 180;

const STEP = 1.3;                         // column spacing, in cube widths
const CUBE = 0.96;                        // cube scale: neighbours never share a face
const YAW = rad(-34), TILT = rad(18);     // three-quarter view from slightly above
const DRIFT_YAW = rad(4), DRIFT_TILT = rad(1.5);
const PARALLAX_YAW = rad(3), PARALLAX_TILT = rad(2);
const PERIOD_YAW = 24, PERIOD_TILT = 31;  // seconds
const INK = [230, 230, 230], RED = [255, 0, 60], SEAM = [17, 17, 20];
const TONE = [1, 0.9, 0.78];              // top / front / side: faint, so volume reads

// unit cube faces (normal, tone class, corners) and edges
const FACES = [
    { n: [0, 1, 0],  k: 't',  c: [[-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]] },
    { n: [0, -1, 0], k: 't',  c: [[-1, -1, -1], [-1, -1, 1], [1, -1, 1], [1, -1, -1]] },
    { n: [0, 0, 1],  k: 'fr', c: [[-1, -1, 1], [-1, 1, 1], [1, 1, 1], [1, -1, 1]] },
    { n: [0, 0, -1], k: 'fr', c: [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]] },
    { n: [1, 0, 0],  k: 'sd', c: [[1, -1, -1], [1, -1, 1], [1, 1, 1], [1, 1, -1]] },
    { n: [-1, 0, 0], k: 'sd', c: [[-1, -1, -1], [-1, 1, -1], [-1, 1, 1], [-1, -1, 1]] },
];
const CORNERS = [];
for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) CORNERS.push([x, y, z]);
const EDGES = [];
CORNERS.forEach((a, i) => CORNERS.forEach((b, j) => {
    if (j > i && Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) === 2) EDGES.push([a, b]);
}));

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
// camera basis for a pose: d points from the sculpture to the camera, r is screen-right, u screen-up
function basis(yaw, tilt) {
    const d = [Math.sin(yaw) * Math.cos(tilt), Math.sin(tilt), Math.cos(yaw) * Math.cos(tilt)];
    const r = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const u = [-Math.sin(tilt) * Math.sin(yaw), Math.cos(tilt), -Math.sin(tilt) * Math.cos(yaw)];
    return { d, r, u };
}

const VERT = /* glsl */`
attribute float aSolved;
attribute float aColumn;
uniform float uSel;
varying vec3 vPos;
varying vec3 vNormal;
varying float vSolved;
varying float vSel;
void main() {
    vPos = position;
    vNormal = normal;
    vSolved = aSolved;
    vSel = 1.0 - step(0.5, abs(aColumn - uSel));
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;
// distance to the nearest cube edge, in device pixels: solved cubes get hairline seams,
// unsolved cubes keep only the edges (the rest is discarded; alpha-to-coverage smooths them)
const FRAG = /* glsl */`
uniform vec3 uInk;
uniform vec3 uRed;
uniform vec3 uSeam;
uniform vec3 uTone;
uniform float uLine;
varying vec3 vPos;
varying vec3 vNormal;
varying float vSolved;
varying float vSel;
void main() {
    vec3 n = abs(vNormal);
    vec2 q = n.x > 0.5 ? vPos.yz : (n.y > 0.5 ? vPos.xz : vPos.xy);
    vec2 e = 0.5 - abs(q);
    float d = min(e.x, e.y);
    float px = d / max(fwidth(d), 1e-5);
    float edge = clamp(uLine + 0.5 - px, 0.0, 1.0);
    vec3 base = mix(uInk, uRed, vSel);
    if (vSolved > 0.5) {
        float tone = n.y > 0.5 ? uTone.x : (n.z > 0.5 ? uTone.y : uTone.z);
        gl_FragColor = vec4(mix(base * tone, uSeam, edge), 1.0);
    } else {
        if (edge <= 0.0) discard;
        gl_FragColor = vec4(base, edge);
    }
}`;

function webgl2Available() {
    try {
        const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
        if (!gl) return false;
        const lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
        return true;
    } catch (e) { return false; }
}
const idle = (fn) => ('requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 300));
const nextTask = () => new Promise((r) => setTimeout(r, 0));

export function mount({ stage, readout, hero, reduced, t, whenBooted, dataUrl }) {
    let dead = false;
    const cleanups = [];
    const on = (target, type, fn, opts) => {
        target.addEventListener(type, fn, opts);
        cleanups.push(() => target.removeEventListener(type, fn, opts));
    };

    let cols = [], totals = [0, 0], center = [0, 0, 0], frame = null;
    let svg = null, colEls = [], nameEl = null, figEl = null;
    let sel = -1, lastSource = 'pointer';
    let pose = [YAW, TILT];
    // WebGL state
    let THREE = null, renderer = null, scene = null, cam = null, geo = null, mat = null, mesh = null, canvas = null;
    let raf = 0, running = false, inView = true, glLost = false, elapsed = 0, last = 0;
    const par = { yaw: 0, tilt: 0, ty: 0, tt: 0 };

    fetch(dataUrl, { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error('http ' + r.status))))
        .then(build)
        .catch(() => {});

    function build(data) {
        if (dead) return;
        const topics = [].concat((data.portswigger && data.portswigger.by_topic) || []);
        if (!topics.length) return;
        cols = topics.map((tp) => {
            const total = Math.max(0, Math.floor(tp.total || 0));
            return { name: String(tp.name || ''), total, solved: Math.min(total, Math.max(0, Math.floor(tp.solved || 0))) };
        });
        totals = cols.reduce((a, c) => [a[0] + c.solved, a[1] + c.total], [0, 0]);
        const tallest = Math.max(1, ...cols.map((c) => c.total));
        center = [(cols.length - 1) * STEP / 2, tallest / 2, 0];
        frame = fitFrame();
        drawSvg();
        wireUp();
        if (!reduced) whenBooted(() => idle(() => upgrade().catch(() => {})));
    }

    // one square frame that holds the sculpture at every pose drift/parallax can reach
    function fitFrame() {
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        const h = CUBE / 2;
        for (const dy of [-1, 0, 1]) for (const dt of [-1, 0, 1]) {
            const { r, u } = basis(YAW + dy * (DRIFT_YAW + PARALLAX_YAW), TILT + dt * (DRIFT_TILT + PARALLAX_TILT));
            cols.forEach((c, i) => {
                const x = i * STEP - center[0];
                for (const [sx, sy, sz] of CORNERS) {
                    const p = [x + sx * h, (sy < 0 ? 0 : c.total) - center[1], sz * h];
                    const px = dot(p, r), py = dot(p, u);
                    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
                }
            });
        }
        return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, half: Math.max(x1 - x0, y1 - y0) / 2 * 1.03 };
    }

    // ---------- the SVG still frame (same pose and colours as the WebGL rest frame) ----------
    function drawSvg() {
        const { d, r, u } = basis(YAW, TILT);
        const h = CUBE / 2;
        const P = (p) => (+dot(p, r).toFixed(3)) + ',' + (+(-dot(p, u)).toFixed(3));
        const facing = FACES.filter((f) => dot(f.n, d) > 1e-6);
        const cubes = [];
        cols.forEach((c, i) => {
            for (let j = 0; j < c.total; j++) cubes.push({ i, j, solid: j < c.solved, p: [i * STEP - center[0], j + 0.5 - center[1], 0] });
        });
        cubes.sort((a, b) => dot(a.p, d) - dot(b.p, d));   // far to near
        let out = '';
        for (const q of cubes) {
            const at = (c) => [q.p[0] + c[0] * h, q.p[1] + c[1] * h, q.p[2] + c[2] * h];
            out += '<g data-col="' + q.i + '">';
            if (q.solid) {
                for (const f of facing) {
                    if (f.n[1] === 1 && q.j + 1 < cols[q.i].solved) continue;   // covered by the solid cube above
                    out += '<polygon class="s ' + f.k + '" points="' + f.c.map((c) => P(at(c))).join(' ') + '"/>';
                }
            } else {
                out += '<path class="w" d="' + EDGES.map(([a, b]) => 'M' + P(at(a)) + 'L' + P(at(b))).join('') + '"/>';
            }
            out += '</g>';
        }
        const { cx, cy, half } = frame;
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', [cx - half, -(cy + half), half * 2, half * 2].map((v) => +v.toFixed(3)).join(' '));
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('focusable', 'false');
        svg.innerHTML = out;
        stage.appendChild(svg);
        colEls = cols.map((_, i) => Array.from(svg.querySelectorAll('g[data-col="' + i + '"]')));
    }

    // ---------- selection, readout, input ----------
    function wireUp() {
        nameEl = document.createElement('span');
        nameEl.className = 'readout-name';
        figEl = document.createElement('span');
        figEl.className = 'readout-figure';
        readout.replaceChildren(nameEl, figEl);
        stage.tabIndex = 0;
        stage.setAttribute('role', 'slider');
        stage.setAttribute('aria-label', 'PortSwigger // ' + t('prog.byTopic'));
        stage.setAttribute('aria-valuemin', '0');
        stage.setAttribute('aria-valuemax', String(cols.length));
        showReadout(-1);
        readout.setAttribute('aria-live', 'polite');   // after the first fill, so loading isn't announced
        readout.setAttribute('aria-atomic', 'true');

        on(stage, 'pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) select(pick(e), 'pointer'); });
        on(stage, 'pointerdown', (e) => select(pick(e), 'pointer'));
        on(stage, 'pointerleave', (e) => { if (e.pointerType === 'mouse' && lastSource !== 'key') select(-1, 'pointer'); });
        on(document, 'pointerdown', (e) => { if (e.pointerType !== 'mouse' && !stage.contains(e.target)) select(-1, 'pointer'); });
        on(stage, 'blur', () => { if (lastSource === 'key') select(-1, 'key'); });
        on(stage, 'keydown', (e) => {
            const last = cols.length - 1;
            let n;
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') n = sel < 0 ? 0 : Math.min(last, sel + 1);
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') n = sel < 0 ? last : Math.max(0, sel - 1);
            else if (e.key === 'Home') n = 0;
            else if (e.key === 'End') n = last;
            else if (e.key === 'Escape') n = -1;
            else return;
            e.preventDefault();
            e.stopPropagation();   // the router's ←/→ page switching waits while the sculpture has focus
            select(n, 'key');
        });
        if (!reduced) {
            on(window, 'pointermove', (e) => {
                if (e.pointerType !== 'mouse') return;
                par.ty = PARALLAX_YAW * ((e.clientX / window.innerWidth) * 2 - 1);
                par.tt = PARALLAX_TILT * ((e.clientY / window.innerHeight) * 2 - 1);
            }, { passive: true });
        }
    }
    // nearest column under the pointer, using where each column sits at the current pose
    function pick(e) {
        const box = stage.getBoundingClientRect();
        if (!box.width) return -1;
        const nx = (e.clientX - box.left) / box.width;
        const { r } = basis(pose[0], pose[1]);
        const { cx, half } = frame;
        let best = -1, bestD = Infinity;
        cols.forEach((_, i) => {
            const x = ((i * STEP - center[0]) * r[0] - (cx - half)) / (half * 2);
            const dd = Math.abs(x - nx);
            if (dd < bestD) { bestD = dd; best = i; }
        });
        return best;
    }
    function showReadout(i) {
        const name = i < 0 ? t('prog.kpiLabs') : cols[i].name;
        const fig = i < 0 ? totals[0] + '/' + totals[1] : cols[i].solved + '/' + cols[i].total;
        nameEl.textContent = name;
        figEl.textContent = fig;
        stage.setAttribute('aria-valuenow', String(i + 1));
        stage.setAttribute('aria-valuetext', name + ' ' + fig);
    }
    function select(i, source) {
        lastSource = source;
        if (i === sel) return;
        if (sel >= 0) colEls[sel].forEach((g) => g.classList.remove('sel'));
        sel = i;
        if (sel >= 0) colEls[sel].forEach((g) => g.classList.add('sel'));
        // keys: the slider's own value text is announced, so the live region stays quiet
        readout.setAttribute('aria-live', source === 'key' ? 'off' : 'polite');
        showReadout(sel);
        if (hero) hero.classList.toggle('is-reading', sel >= 0);
        if (mat) { mat.uniforms.uSel.value = sel; if (!running) renderOnce(); }
    }

    // ---------- WebGL upgrade ----------
    async function upgrade() {
        if (dead || !webgl2Available()) return;
        try { THREE = await import('./lib/three.module.min.js'); } catch (e) { return; }
        if (dead) return;
        await nextTask();   // keep module evaluation and context creation in separate tasks
        if (dead) return;
        try {
            canvas = document.createElement('canvas');
            canvas.setAttribute('aria-hidden', 'true');
            renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'low-power' });
        } catch (e) { canvas = null; renderer = null; return; }
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(dpr);
        renderer.setClearColor(0x111114, 1);
        stage.appendChild(canvas);
        sizeRenderer();

        scene = new THREE.Scene();
        const { cx, cy, half } = frame;
        cam = new THREE.OrthographicCamera(cx - half, cx + half, cy + half, cy - half, 0.1, 400);
        geo = new THREE.BoxGeometry(1, 1, 1);
        const count = cols.reduce((n, c) => n + c.total, 0);
        const solved = new Float32Array(count), column = new Float32Array(count);
        const vec = (c) => new THREE.Vector3(c[0] / 255, c[1] / 255, c[2] / 255);
        mat = new THREE.ShaderMaterial({
            vertexShader: VERT,
            fragmentShader: FRAG,
            uniforms: {
                uInk: { value: vec(INK) }, uRed: { value: vec(RED) }, uSeam: { value: vec(SEAM) },
                uTone: { value: new THREE.Vector3(TONE[0], TONE[1], TONE[2]) },
                uLine: { value: dpr * 0.5 }, uSel: { value: sel },   // each edge is drawn by both of its faces → 1 CSS px
            },
            side: THREE.DoubleSide,
            alphaToCoverage: true,
        });
        mesh = new THREE.InstancedMesh(geo, mat, count);
        const m = new THREE.Matrix4();
        let k = 0;
        cols.forEach((c, i) => {
            for (let j = 0; j < c.total; j++, k++) {
                m.makeScale(CUBE, CUBE, CUBE).setPosition(i * STEP - center[0], j + 0.5 - center[1], 0);
                mesh.setMatrixAt(k, m);
                solved[k] = j < c.solved ? 1 : 0;
                column[k] = i;
            }
        });
        geo.setAttribute('aSolved', new THREE.InstancedBufferAttribute(solved, 1));
        geo.setAttribute('aColumn', new THREE.InstancedBufferAttribute(column, 1));
        mesh.frustumCulled = false;
        scene.add(mesh);
        setPose(YAW, TILT);
        try { if (renderer.compileAsync) await renderer.compileAsync(scene, cam); } catch (e) {}
        if (dead) return;

        on(canvas, 'webglcontextlost', (e) => { e.preventDefault(); glLost = true; stop(); stage.classList.remove('is-webgl'); });
        on(canvas, 'webglcontextrestored', () => { glLost = false; renderOnce(); stage.classList.add('is-webgl'); sync(); });
        const io = new IntersectionObserver((en) => { inView = en[0].isIntersecting; sync(); });
        io.observe(stage);
        cleanups.push(() => io.disconnect());
        const ro = new ResizeObserver(() => { sizeRenderer(); if (!running) renderOnce(); });
        ro.observe(stage);
        cleanups.push(() => ro.disconnect());
        on(document, 'visibilitychange', sync);

        renderOnce();
        stage.classList.add('is-webgl');
        sync();
    }
    function sizeRenderer() {
        const w = stage.clientWidth, h = stage.clientHeight;
        if (renderer && w && h) renderer.setSize(w, h, false);
    }
    function setPose(yaw, tilt) {
        const { d } = basis(yaw, tilt);
        cam.position.set(d[0] * 100, d[1] * 100, d[2] * 100);
        cam.up.set(0, 1, 0);
        cam.lookAt(0, 0, 0);
        pose = [yaw, tilt];
    }
    function renderOnce() {
        if (renderer && !glLost && !dead) renderer.render(scene, cam);
    }
    function tick(now) {
        raf = 0;
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
        last = now;
        elapsed += dt;
        par.yaw += (par.ty - par.yaw) * 0.05;
        par.tilt += (par.tt - par.tilt) * 0.05;
        setPose(YAW + DRIFT_YAW * Math.sin(elapsed * TAU / PERIOD_YAW) + par.yaw,
                TILT + DRIFT_TILT * Math.sin(elapsed * TAU / PERIOD_TILT) + par.tilt);
        renderOnce();
        if (running) raf = requestAnimationFrame(tick);
    }
    function start() { if (!running) { running = true; last = 0; raf = requestAnimationFrame(tick); } }
    function stop() { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; }
    function sync() { if (renderer && inView && !document.hidden && !glLost && !dead) start(); else stop(); }

    function destroy() {
        dead = true;
        stop();
        cleanups.splice(0).forEach((fn) => { try { fn(); } catch (e) {} });
        if (renderer) {
            if (mesh) mesh.dispose();
            if (geo) geo.dispose();
            if (mat) mat.dispose();
            renderer.dispose();
            try { renderer.forceContextLoss(); } catch (e) {}
        }
        if (canvas) canvas.remove();
        if (svg) svg.remove();
        if (hero) hero.classList.remove('is-reading');
        stage.classList.remove('is-webgl');
        renderer = scene = cam = geo = mat = mesh = canvas = svg = null;
    }
    return { destroy };
}
