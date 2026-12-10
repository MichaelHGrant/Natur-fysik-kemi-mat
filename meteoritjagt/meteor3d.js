/* Meteoritjagt – 3D: ildkuglens spor, triangulering, lydbommen og den mørke flyvning til jorden.
   Fysik i den mørke flyvning: tyngde + luftmodstand ½ρC A|v−w|(v−w), ρ = 1,225·e^(−z/7,6 km), C = 1,
   kuglerunde sten med massefylden 3,0 g/cm³. Integreret numerisk (Euler-Cromer, dt = 0,05 s).
   Enhed i scenen: 1 = 1 km. Øst = +x, nord = −z, op = +y.
   Michael H. Grant · mhgfysik.dk · CC BY 4.0 */
(function () {
  'use strict';
  const host = document.getElementById('m3d');
  if (!host || !window.THREE) return;
  const $ = id => document.getElementById(id);
  const G = 9.82, RHO0 = 1.225, HSC = 7600, CD = 1.0, DENS = 3000, CS = 310, R_E = 6371;
  const MASSES = [0.01, 0.1, 1, 10];
  const COLS = [0x9bbbe8, 0x5b93dc, 0x2f6db5, 0x16407f];
  const NAMES = ['10 g', '100 g', '1 kg', '10 kg'];
  const ST = { A: [-55, -40], B: [35, -60] };   // stationer: [øst, nord] i km fra punktet under slutpunktet

  // ---------- scene ----------
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05050c);
  scene.fog = new THREE.Fog(0x05050c, 260, 520);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.05, 2000);
  const controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 2; controls.maxDistance = 600;
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const dl = new THREE.DirectionalLight(0xffffff, 0.6); dl.position.set(50, 120, 40); scene.add(dl);

  const P = (e, n, h) => new THREE.Vector3(e, h, -n);   // (øst, nord, højde) km -> scene

  // jord
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0x1d2a1d }));
  ground.rotation.x = -Math.PI / 2; scene.add(ground);
  const grid = new THREE.GridHelper(400, 40, 0x3a4a3a, 0x2a352a); grid.position.y = 0.02; scene.add(grid);
  const fine = new THREE.GridHelper(40, 40, 0x4a5e4a, 0x34433a); fine.position.y = 0.03; scene.add(fine);

  function label(text, color, size) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 128;
    const x = c.getContext('2d'); x.font = '600 52px Manrope, Arial, sans-serif'; x.fillStyle = color || '#e8e4d8';
    x.textBaseline = 'middle'; x.fillText(text, 8, 64);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true, sizeAttenuation: false }));
    s.scale.set(0.34 * (size || 1), 0.085 * (size || 1), 1); s.center.set(0, 0.5); s.renderOrder = 10; return s;
  }
  const lineOf = (pts, color, dashed, opacity) => {
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const m = dashed ? new THREE.LineDashedMaterial({ color, dashSize: 2, gapSize: 1.5, transparent: true, opacity: opacity || 1 })
                     : new THREE.LineBasicMaterial({ color, transparent: true, opacity: opacity || 1 });
    const l = new THREE.Line(g, m); if (dashed) l.computeLineDistances(); return l;
  };

  // stationer
  const stationGroup = new THREE.Group(); scene.add(stationGroup);
  for (const k of ['A', 'B']) {
    const [e, n] = ST[k];
    const cam = new THREE.Mesh(new THREE.ConeGeometry(1.2, 2.4, 16), new THREE.MeshLambertMaterial({ color: 0xe8e4d8 }));
    cam.position.copy(P(e, n, 1.2)); stationGroup.add(cam);
    const lb = label('Station ' + k, '#e8e4d8', 0.9); lb.position.copy(P(e + 2, n, 4)); stationGroup.add(lb);
  }

  // dynamiske ting
  const dyn = new THREE.Group(); scene.add(dyn);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.9, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffe9a8 }));
  const glow = new THREE.Mesh(new THREE.SphereGeometry(2.6, 24, 16), new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.35 }));
  ball.add(glow); scene.add(ball);
  const sound = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.MeshBasicMaterial({ color: 0x8a7ab8, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
  scene.add(sound);
  const stones = MASSES.concat([0]).map((m, i) => {
    const s = new THREE.Mesh(new THREE.SphereGeometry(i === 4 ? 0.45 : 0.32, 12, 8), new THREE.MeshBasicMaterial({ color: i === 4 ? 0xc9a961 : COLS[i] }));
    scene.add(s); return s;
  });

  // ---------- fysik ----------
  const rho = z => RHO0 * Math.exp(-Math.max(z, 0) / HSC);
  function windAt(zm, w0, dir, jet) {
    const f = jet ? 1 + 1.6 * Math.exp(-Math.pow((zm - 10000) / 3000, 2)) : 1;
    const a = dir * Math.PI / 180;   // retningen vinden blæser HEN IMOD (0 = nord)
    return [w0 * f * Math.sin(a), w0 * f * Math.cos(a)];
  }
  function darkFlight(m, s0, v0, wind) {
    const r = Math.cbrt(3 * m / (4 * Math.PI * DENS)), A = Math.PI * r * r, k = 0.5 * CD * A / m, dt = 0.05;
    let [x, y, z] = s0, [vx, vy, vz] = v0, t = 0;
    const pts = [[t, x, y, z]];
    while (z > 0 && t < 3000) {
      const [wx, wy] = windAt(z, wind.w, wind.dir, wind.jet);
      const rx = vx - wx, ry = vy - wy, rz = vz, s = Math.hypot(rx, ry, rz), c = k * rho(z) * s;
      vx -= c * rx * dt; vy -= c * ry * dt; vz += (-G - c * rz) * dt;
      x += vx * dt; y += vy * dt; z += vz * dt; t += dt;
      if (Math.round(t / dt) % 10 === 0 || z <= 0) pts.push([t, x, y, Math.max(z, 0)]);
    }
    return { pts, T: t, land: [x, y], vg: Math.sqrt(2 * m * G / (RHO0 * CD * A)) };
  }

  // ---------- tilstand ----------
  let S = {}, sim = {}, t = 0, playing = true, dirSign = 1;
  const trails = [];
  function readParams() {
    S = {
      H: +$('mH').value, gam: +$('mGam').value, az: +$('mAz').value, vEnd: +$('mV').value,
      w: +$('mW').value, wdir: +$('mWd').value, jet: $('mJet').classList.contains('on'),
      mUser: Math.pow(10, +$('mM').value) / 1000, speed: +$('mSp').value
    };
    $('mHVal').textContent = S.H + ' km'; $('mGamVal').textContent = S.gam + '°'; $('mAzVal').textContent = S.az + '°';
    $('mVVal').textContent = S.vEnd.toFixed(1).replace('.', ',') + ' km/s';
    $('mWVal').textContent = S.w + ' m/s'; $('mWdVal').textContent = S.wdir + '°';
    const g = S.mUser * 1000; $('mMVal').textContent = g >= 1000 ? (g / 1000).toFixed(g < 10000 ? 1 : 0).replace('.', ',') + ' kg' : Math.round(g) + ' g';
    $('mSpVal').textContent = S.speed + '×';
  }
  function build() {
    readParams();
    while (dyn.children.length) { const c = dyn.children.pop(); c.geometry && c.geometry.dispose(); }
    trails.length = 0;
    const a = S.az * Math.PI / 180, g = S.gam * Math.PI / 180;
    const he = Math.sin(a), hn = Math.cos(a);
    const dE = Math.cos(g) * he, dN = Math.cos(g) * hn, dZ = -Math.sin(g);
    const L = (95 - S.H) / Math.sin(g);
    const entry = [-dE * L, -dN * L, 95];
    const vb = 15;   // gennemsnitsfart i det lysende spor (km/s)
    sim.entry = entry; sim.dir = [dE, dN, dZ]; sim.Tb = L / vb; sim.L = L;
    // lysende spor
    dyn.add(lineOf([P(entry[0], entry[1], entry[2]), P(0, 0, S.H)], 0xff9a3c, false, 0.9));
    dyn.add(lineOf([P(0, 0, 0), P(0, 0, S.H)], 0x8b8ba0, true, 0.6));
    const le = label('slutpunkt ' + S.H + ' km', '#ffb36b', 0.8); le.position.copy(P(1.5, 0, S.H + 2)); dyn.add(le);
    // sigtelinjer
    for (const k of ['A', 'B']) { const [e, n] = ST[k]; dyn.add(lineOf([P(e, n, 2.4), P(0, 0, S.H)], 0xe8e4d8, true, 0.55)); }
    // mørk flyvning
    const v0 = [dE * S.vEnd * 1000, dN * S.vEnd * 1000, dZ * S.vEnd * 1000];
    const wind = { w: S.w, dir: S.wdir, jet: S.jet };
    sim.runs = MASSES.concat([S.mUser]).map(m => darkFlight(m, [0, 0, S.H * 1000], v0, wind));
    sim.runs.forEach((r, i) => {
      const col = i === 4 ? 0xc9a961 : COLS[i];
      const pts = r.pts.map(p => P(p[1] / 1000, p[2] / 1000, p[3] / 1000));
      const ln = lineOf(pts, col, false, i === 4 ? 1 : 0.75); dyn.add(ln);
      const mark = new THREE.Mesh(new THREE.CircleGeometry(i === 4 ? 0.35 : 0.25, 20), new THREE.MeshBasicMaterial({ color: col }));
      mark.rotation.x = -Math.PI / 2; mark.position.copy(P(r.land[0] / 1000, r.land[1] / 1000, 0.06)); dyn.add(mark);
      if (i < 4) { const lb = label(NAMES[i], '#' + col.toString(16).padStart(6, '0'), 0.55); lb.position.copy(P(r.land[0] / 1000 + 0.6, r.land[1] / 1000, 0.8)); dyn.add(lb); }
    });
    // vindpil ved jorden
    const [wx, wy] = windAt(0, S.w, S.wdir, false);
    if (S.w > 0) {
      const from = P(-12, 10, 0.3), dirv = new THREE.Vector3(wx, 0, -wy).normalize();
      dyn.add(new THREE.ArrowHelper(dirv, from, 3 + S.w / 6, 0xd9822b, 1.4, 0.9));
      const lw = label('vind ' + S.w + ' m/s', '#d9822b', 0.7); lw.position.copy(P(-12, 10, 2.2)); dyn.add(lw);
    }
    sim.Tend = sim.Tb + Math.max(...sim.runs.map(r => r.T)) + 5;
    sim.soundT = ['A', 'B'].map(k => { const [e, n] = ST[k]; return Math.hypot(e, n, S.H) * 1000 / CS; });
    t = Math.min(t, sim.Tend);
    readout();
  }
  function stationAngles(k) {
    const [e, n] = ST[k], de = -e, dn = -n, d = Math.hypot(de, dn);
    let az = Math.atan2(de, dn) * 180 / Math.PI; if (az < 0) az += 360;
    const el = Math.atan2(S.H - d * d / (2 * R_E), d) * 180 / Math.PI;
    return { az, el, d };
  }
  const fmt = (x, n) => x.toFixed(n).replace('.', ',');
  function readout() {
    const u = sim.runs[4], A = stationAngles('A'), B = stationAngles('B');
    const fwd = (u.land[0] * sim.dir[0] + u.land[1] * sim.dir[1]) / Math.hypot(sim.dir[0], sim.dir[1]) / 1000;
    const side = (u.land[0] * sim.dir[1] - u.land[1] * sim.dir[0]) / Math.hypot(sim.dir[0], sim.dir[1]) / 1000;
    $('mRead').innerHTML =
      `<span><b>Fra A</b>azimut ${fmt(A.az, 0)}°, højde ${fmt(A.el, 1)}° (${fmt(A.d, 0)} km)</span>` +
      `<span><b>Fra B</b>azimut ${fmt(B.az, 0)}°, højde ${fmt(B.el, 1)}° (${fmt(B.d, 0)} km)</span>` +
      `<span><b>Braget når</b>A efter ${fmt(sim.soundT[0], 0)} s, B efter ${fmt(sim.soundT[1], 0)} s</span>` +
      `<span><b>Din sten</b>grænsehastighed ${fmt(u.vg, 0)} m/s ved jorden, faldtid ${fmt(u.T / 60, 1)} min, lander ${fmt(fwd, 1)} km frem og ${fmt(Math.abs(side), 1)} km til ${side >= 0 ? 'højre' : 'venstre'}</span>`;
  }

  // ---------- animation ----------
  function lerpRun(r, tt) {
    const p = r.pts; if (tt <= 0) return p[0]; if (tt >= r.T) return p[p.length - 1];
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid][0] < tt) lo = mid; else hi = mid; }
    const a = p[lo], b = p[hi], f = (tt - a[0]) / (b[0] - a[0] || 1);
    return [tt, a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2]), a[3] + f * (b[3] - a[3])];
  }
  function place() {
    const tb = sim.Tb;
    if (t < tb) {
      const f = t / tb, e = sim.entry;
      ball.visible = true; ball.position.copy(P(e[0] * (1 - f), e[1] * (1 - f), e[2] + (S.H - e[2]) * f));
      const s = 0.6 + 0.8 * Math.sin(Math.PI * f); ball.scale.set(s, s, s);
      stones.forEach(s => s.visible = false);
    } else {
      ball.visible = false;
      sim.runs.forEach((r, i) => { const q = lerpRun(r, t - tb); stones[i].visible = true; stones[i].position.copy(P(q[1] / 1000, q[2] / 1000, q[3] / 1000 + 0.3)); });
    }
    const ts = t - tb;
    if (ts > 0) { const rr = CS * ts / 1000; sound.visible = rr < 140; sound.scale.set(rr, rr, rr); sound.position.copy(P(0, 0, S.H)); }
    else sound.visible = false;
    const phase = t < tb ? 'lysende spor' : (t < tb + Math.max(...sim.runs.map(r => r.T)) ? 'mørk flyvning' : 'alle sten er landet');
    $('mClock').innerHTML = `<b>Tid</b>${fmt(Math.max(t, 0), 1)} s · ${phase}`;
  }
  let last = performance.now();
  function frame(now) {
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = Math.max(last, now);
    if (playing) {
      const sp = t < sim.Tb ? Math.min(S.speed, 2) : S.speed;   // det lysende spor vises langsomt
      t += dirSign * dt * sp;
      if (t > sim.Tend) { t = sim.Tend; playing = false; setBtns(); }
      if (t < 0) { t = 0; playing = false; setBtns(); }
    }
    place(); controls.update(); renderer.render(scene, camera);
    requestAnimationFrame(frame);
  }
  function resize() {
    const w = host.clientWidth, h = Math.max(320, Math.min(620, w * 0.62));
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function setBtns() {
    $('mPlay').textContent = playing ? '❚❚ Pause' : '▶ Afspil';
    $('mRev').textContent = dirSign > 0 ? '◀ Baglæns' : '▶ Forlæns';
    $('mRev').classList.toggle('on', dirSign < 0);
  }
  const views = {
    side: () => { camera.position.set(-70, 40, 60); controls.target.set(0, 12, 0); },
    top: () => { camera.position.set(4, 60, 0.01); controls.target.set(4, 0, 0); },
    field: () => { const r = sim.runs[2].land; camera.position.set(r[0] / 1000 - 8, 10, -r[1] / 1000 + 14); controls.target.set(r[0] / 2000, 0, -r[1] / 2000); },
    wide: () => { camera.position.set(-120, 90, 120); controls.target.set(-5, 15, 5); }
  };
  $('mPlay').onclick = () => { if (!playing && (t >= sim.Tend && dirSign > 0)) t = 0; if (!playing && t <= 0 && dirSign < 0) t = sim.Tend; playing = !playing; setBtns(); };
  $('mReset').onclick = () => { t = 0; dirSign = 1; playing = true; setBtns(); };
  $('mRev').onclick = () => { dirSign = -dirSign; playing = true; setBtns(); };
  $('mJet').onclick = () => { $('mJet').classList.toggle('on'); build(); };
  $('vSide').onclick = views.side; $('vTop').onclick = views.top; $('vField').onclick = views.field; $('vWide').onclick = views.wide;
  ['mH', 'mGam', 'mAz', 'mV', 'mW', 'mWd', 'mM'].forEach(id => $(id).addEventListener('input', build));
  $('mSp').addEventListener('input', readParams);
  window.addEventListener('resize', resize);
  build(); views.side(); resize(); setBtns(); requestAnimationFrame(frame);
})();
