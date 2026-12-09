import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/**
 * Engine Air Intake Pipeline Digital Twin
 * - Parametric CAD model (pipe + bend + flanges) built with Three.js
 * - CAD import (GLB/GLTF/STL/OBJ)
 * - Live telemetry simulation (flow, pressure, temp, pressure drop, vibration)
 * - Derived flow/pressure properties and health assessment
 */

const MATERIALS = {
  'Aluminum 6061-T6':       { densityKgM3: 2700, maxTempC: 180, elasticModulusGPa: 69,  color: 0xb9c8d4 },
  'Stainless 304':          { densityKgM3: 8000, maxTempC: 870, elasticModulusGPa: 193, color: 0xaebbc5 },
  'Mild Steel':             { densityKgM3: 7850, maxTempC: 425, elasticModulusGPa: 200, color: 0x9aa7b2 },
  'Silicone Reinforced (hose)': { densityKgM3: 1350, maxTempC: 220, elasticModulusGPa: 0.05, color: 0x5b6772 }
};

const DEFAULT_MODEL = {
  twinId: 'dt-airpipe-001',
  name: 'Engine Air Intake Pipeline',
  parameters: {
    pipeLength:      { value: 320, min: 180, max: 520, unit: 'mm', label: 'Pipe length' },
    pipeRadius:      { value: 28,  min: 18,  max: 45,  unit: 'mm', label: 'Pipe inner radius' },
    wallThickness:   { value: 3,   min: 2,   max: 8,   unit: 'mm', label: 'Wall thickness' },
    bendAngle:       { value: 45,  min: 0,   max: 90,  unit: 'deg', label: 'Bend angle' },
    bendRadius:      { value: 90,  min: 50,  max: 160, unit: 'mm', label: 'Bend radius' },
    flangeRadius:    { value: 52,  min: 38,  max: 75,  unit: 'mm', label: 'Flange radius' },
    flangeThickness: { value: 10,  min: 6,   max: 18,  unit: 'mm', label: 'Flange thickness' }
  },
  sensors: {
    airFlow:       { unit: 'g/s',  min: 0,  max: 300, nominal: 85,  warn: 220, alarm: 260, decimals: 1, label: 'Air mass flow' },
    boostPressure: { unit: 'kPa',  min: 0,  max: 250, nominal: 100, warn: 190, alarm: 220, decimals: 1, label: 'Boost pressure' },
    airTemp:       { unit: 'C',    min: 10, max: 140, nominal: 38,  warn: 85,  alarm: 110, decimals: 1, label: 'Air temperature' },
    pressureDrop:  { unit: 'kPa',  min: 0,  max: 40,  nominal: 3.5, warn: 18,  alarm: 28,  decimals: 2, label: 'Pressure drop' },
    vibration:     { unit: 'mm/s', min: 0,  max: 20,  nominal: 1.2, warn: 7.0, alarm: 11,  decimals: 2, label: 'Vibration' }
  }
};

const state = {
  model: null,
  materialName: 'Aluminum 6061-T6',
  params: {},
  paramsDef: {},
  sensorConfig: {},
  readings: {},
  simulating: true,
  wireframe: false,
  lastTick: performance.now(),
  log: [],
  lastLogState: {},
  modelSource: { name: 'Parametric (built-in)', kind: 'parametric' },
  cadRoot: null,
  cadMeshes: []
};

const el = {
  twinName: document.getElementById('twinName'),
  twinId: document.getElementById('twinId'),
  clock: document.getElementById('clock'),
  connectionPill: document.getElementById('connectionPill'),
  connectionText: document.getElementById('connectionText'),
  simModeLabel: document.getElementById('simModeLabel'),
  simToggle: document.getElementById('simToggle'),
  gauges: document.getElementById('gauges'),
  paramSliders: document.getElementById('paramSliders'),
  materialSelect: document.getElementById('materialSelect'),
  matDensity: document.getElementById('matDensity'),
  matYield: document.getElementById('matYield'),
  matElastic: document.getElementById('matElastic'),
  massValue: document.getElementById('massValue'),
  volumeValue: document.getElementById('volumeValue'),
  velocityValue: document.getElementById('velocityValue'),
  dropValue: document.getElementById('dropValue'),
  surfaceSpeedValue: document.getElementById('surfaceSpeedValue'),
  deflectionValue: document.getElementById('deflectionValue'),
  healthBanner: document.getElementById('healthBanner'),
  healthDot: document.getElementById('healthDot'),
  healthTitle: document.getElementById('healthTitle'),
  healthSub: document.getElementById('healthSub'),
  healthScore: document.getElementById('healthScore'),
  eventLog: document.getElementById('eventLog'),
  lastSync: document.getElementById('lastSync'),
  resetParamsBtn: document.getElementById('resetParamsBtn'),
  resetViewBtn: document.getElementById('resetViewBtn'),
  toggleWireBtn: document.getElementById('toggleWireBtn'),
  clearLogBtn: document.getElementById('clearLogBtn'),
  viewport: document.getElementById('viewport'),
  canvas: document.getElementById('viewer'),
  cadFileInput: document.getElementById('cadFileInput'),
  dropOverlay: document.getElementById('dropOverlay'),
  modelSourceValue: document.getElementById('modelSourceValue'),
  sourceName: document.getElementById('sourceName'),
  sourceHint: document.getElementById('sourceHint'),
  useParametricBtn: document.getElementById('useParametricBtn')
};

let renderer, scene, camera, controls;
let pipeMat, flangeMat, innerMat, modelGroup, flowParticles;

function initScene() {
  const w = el.viewport.clientWidth;
  const h = Math.max(420, el.viewport.clientHeight);

  renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  renderer.setClearColor(0xf7f9fb, 1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xf7f9fb, 700, 1600);

  camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 3000);
  camera.position.set(320, 200, 320);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(40, 20, 0);
  controls.minDistance = 120;
  controls.maxDistance = 900;

  const hemi = new THREE.HemisphereLight(0xeaf2f8, 0xb0bcc8, 0.9);
  hemi.position.set(0, 200, 0);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffffff, 0.95);
  key.position.set(220, 260, 160);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 10;
  key.shadow.camera.far = 1000;
  key.shadow.camera.left = -350;
  key.shadow.camera.right = 350;
  key.shadow.camera.top = 350;
  key.shadow.camera.bottom = -350;
  scene.add(key);

  const fill = new THREE.DirectionalLight(0xd8e6f0, 0.45);
  fill.position.set(-180, 120, -140);
  scene.add(fill);

  const grid = new THREE.GridHelper(900, 45, 0xc9d7e2, 0xdbe5ec);
  grid.position.y = -120;
  scene.add(grid);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.ShadowMaterial({ opacity: 0.08 }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -120;
  ground.receiveShadow = true;
  scene.add(ground);

  modelGroup = new THREE.Group();
  scene.add(modelGroup);

  pipeMat = new THREE.MeshStandardMaterial({ color: 0xb9c8d4, metalness: 0.45, roughness: 0.42 });
  flangeMat = new THREE.MeshStandardMaterial({ color: 0x8ea6b8, metalness: 0.55, roughness: 0.35 });
  innerMat = new THREE.MeshStandardMaterial({ color: 0x5f6f7e, metalness: 0.15, roughness: 0.7, side: THREE.DoubleSide });

  buildModel();
  onResize();
  window.addEventListener('resize', onResize);
}

function onResize() {
  const w = el.viewport.clientWidth;
  const h = Math.max(420, Math.floor(el.viewport.getBoundingClientRect().height));
  if (w === 0 || h === 0) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}

function disposeMesh(mesh) {
  if (!mesh) return;
  if (mesh.geometry) mesh.geometry.dispose();
}

function clearModel() {
  while (modelGroup.children.length) {
    const obj = modelGroup.children[0];
    modelGroup.remove(obj);
    obj.traverse((n) => { if (n.isMesh && n.geometry) n.geometry.dispose(); });
  }
  flowParticles = null;
  state.cadRoot = null;
  state.cadMeshes = [];
}

function buildModel() {
  clearModel();
  const p = state.params;
  const L = p.pipeLength;
  const r = p.pipeRadius;
  const wall = p.wallThickness;
  const bendDeg = p.bendAngle;
  const bendR = p.bendRadius;
  const fR = Math.max(p.flangeRadius, r + wall + 8);
  const fT = p.flangeThickness;
  const outerR = r + wall;

  // Inlet straight section (along +X from left)
  const inletLen = L * 0.55;
  const inletGeo = new THREE.CylinderGeometry(outerR, outerR, inletLen, 40, 1, true);
  inletGeo.rotateZ(Math.PI / 2);
  const inlet = new THREE.Mesh(inletGeo, pipeMat);
  inlet.position.x = -inletLen / 2;
  inlet.castShadow = true; inlet.receiveShadow = true;
  modelGroup.add(inlet);

  // Inner surface hint
  const inletInnerGeo = new THREE.CylinderGeometry(r, r, inletLen, 32, 1, true);
  inletInnerGeo.rotateZ(Math.PI / 2);
  const inletInner = new THREE.Mesh(inletInnerGeo, innerMat);
  inletInner.position.x = -inletLen / 2;
  modelGroup.add(inletInner);

  // Bend (torus) - placed so it connects to inlet end at x=0
  const bendAngleRad = THREE.MathUtils.degToRad(bendDeg);
  let outletDir = new THREE.Vector3(1, 0, 0);
  let bendEnd = new THREE.Vector3(0, 0, 0);
  if (bendAngleRad > 0.01) {
    const arcGeo = new THREE.TorusGeometry(bendR, outerR, 24, 64, bendAngleRad);
    // Torus is in XY plane centered at origin; we want it to start at angle -PI/2 direction tangent +X
    // Rotate and position so start connects at (0,0,0) going +X, curving upward (+Y)
    const bend = new THREE.Mesh(arcGeo, pipeMat);
    bend.rotation.z = -Math.PI / 2; // rotate so arc starts pointing +X
    bend.position.set(0, bendR, 0);
    bend.castShadow = true; bend.receiveShadow = true;
    modelGroup.add(bend);

    const arcInnerGeo = new THREE.TorusGeometry(bendR, r, 16, 48, bendAngleRad);
    const bendInner = new THREE.Mesh(arcInnerGeo, innerMat);
    bendInner.rotation.z = -Math.PI / 2;
    bendInner.position.set(0, bendR, 0);
    modelGroup.add(bendInner);

    // compute end point and direction
    const endAngle = -Math.PI / 2 + bendAngleRad;
    bendEnd.set(bendR * Math.cos(endAngle), bendR + bendR * Math.sin(endAngle), 0);
    outletDir.set(-Math.sin(endAngle), Math.cos(endAngle), 0).normalize();
  } else {
    bendEnd.set(0, 0, 0);
    outletDir.set(1, 0, 0);
  }

  // Outlet straight section
  const outletLen = L * 0.45;
  const outletGeo = new THREE.CylinderGeometry(outerR, outerR, outletLen, 40, 1, true);
  outletGeo.rotateZ(Math.PI / 2);
  const outlet = new THREE.Mesh(outletGeo, pipeMat);
  // position so its start is at bendEnd, oriented along outletDir
  const outletMid = bendEnd.clone().add(outletDir.clone().multiplyScalar(outletLen / 2));
  outlet.position.copy(outletMid);
  outlet.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), outletDir);
  outlet.castShadow = true; outlet.receiveShadow = true;
  modelGroup.add(outlet);

  const outletInnerGeo = new THREE.CylinderGeometry(r, r, outletLen, 32, 1, true);
  outletInnerGeo.rotateZ(Math.PI / 2);
  const outletInner = new THREE.Mesh(outletInnerGeo, innerMat);
  outletInner.position.copy(outletMid);
  outletInner.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), outletDir);
  modelGroup.add(outletInner);

  // Flanges
  function addFlange(pos, dir) {
    const g = new THREE.CylinderGeometry(fR, fR, fT, 48);
    g.rotateZ(Math.PI / 2);
    const m = new THREE.Mesh(g, flangeMat);
    m.position.copy(pos);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir.clone().normalize());
    m.castShadow = true; m.receiveShadow = true;
    modelGroup.add(m);

    // bolt holes
    const holeR = Math.max(2.4, fR * 0.07);
    const boltCircle = fR * 0.74;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const hg = new THREE.CylinderGeometry(holeR, holeR, fT + 1.5, 16);
      hg.rotateZ(Math.PI / 2);
      const hm = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: 0x5a6a78, metalness: 0.2, roughness: 0.8 }));
      // local offset in YZ
      const local = new THREE.Vector3(0, Math.cos(a) * boltCircle, Math.sin(a) * boltCircle);
      local.applyQuaternion(m.quaternion);
      hm.position.copy(pos).add(local);
      hm.quaternion.copy(m.quaternion);
      modelGroup.add(hm);
    }
  }

  addFlange(new THREE.Vector3(-inletLen - fT / 2, 0, 0), new THREE.Vector3(1, 0, 0));
  const outletEnd = bendEnd.clone().add(outletDir.clone().multiplyScalar(outletLen));
  addFlange(outletEnd.clone().add(outletDir.clone().multiplyScalar(fT / 2)), outletDir);

  // simple support bracket
  const bracketGeo = new THREE.BoxGeometry(18, 70, 40);
  const bracketMat = new THREE.MeshStandardMaterial({ color: 0x8a98a5, metalness: 0.4, roughness: 0.5 });
  const bracket = new THREE.Mesh(bracketGeo, bracketMat);
  bracket.position.set(-inletLen * 0.3, -outerR - 35, 0);
  bracket.castShadow = true; bracket.receiveShadow = true;
  modelGroup.add(bracket);

  // flow particles (small spheres along path) for visual feedback
  const particleGeo = new THREE.SphereGeometry(Math.max(1.8, r * 0.12), 10, 10);
  const particleMat = new THREE.MeshBasicMaterial({ color: 0x6fb7d6, transparent: true, opacity: 0.75 });
  flowParticles = [];
  const count = 18;
  for (let i = 0; i < count; i++) {
    const pm = new THREE.Mesh(particleGeo, particleMat.clone());
    pm.userData.t = i / count;
    modelGroup.add(pm);
    flowParticles.push(pm);
  }

  // center the whole assembly roughly
  const box = new THREE.Box3().setFromObject(modelGroup);
  const center = new THREE.Vector3();
  box.getCenter(center);
  modelGroup.position.sub(center);
  // keep on ground-ish
  modelGroup.position.y += 10;

  applyMaterialAppearance();
  applyWireframe();
}

function applyMaterialAppearance() {
  const mat = MATERIALS[state.materialName] || MATERIALS['Aluminum 6061-T6'];
  pipeMat.color.setHex(mat.color);
  const base = new THREE.Color(mat.color);
  const accent = new THREE.Color(0x7ea9bf);
  flangeMat.color.copy(base).lerp(accent, 0.28);
  innerMat.color.set(0x5f6f7e);
  if (state.cadMeshes && state.cadMeshes.length) {
    for (const m of state.cadMeshes) {
      if (m.material && m.material !== pipeMat && m.material.color) m.material.color.setHex(mat.color);
    }
  }
}

function applyWireframe() {
  const w = state.wireframe;
  pipeMat.wireframe = w;
  flangeMat.wireframe = w;
  innerMat.wireframe = w;
  if (state.cadMeshes && state.cadMeshes.length) {
    for (const m of state.cadMeshes) {
      if (m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach(mat => { if ('wireframe' in mat) mat.wireframe = w; });
      }
    }
  }
}
function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }
function fmt(n, digits = 1) {
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
function nowTime() { return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }); }

function setConnection(status, text) {
  el.connectionPill.className = `pill ${status === 'ok' ? '' : status}`.trim();
  el.connectionText.textContent = text;
}
function logEvent(type, message) {
  const entry = { time: nowTime(), type, message };
  state.log.unshift(entry);
  if (state.log.length > 80) state.log.length = 80;
  renderLog();
}
function renderLog() {
  if (state.log.length === 0) { el.eventLog.innerHTML = '<div class="log-empty">No events yet.</div>'; return; }
  el.eventLog.innerHTML = state.log.map(e => `
    <div class="log-entry">
      <span class="log-time">${e.time}</span>
      <span class="log-tag ${e.type}">${e.type}</span>
      <span class="log-msg">${escapeHtml(e.message)}</span>
    </div>
  `).join('');
}
function escapeHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function getMaterial() { return MATERIALS[state.materialName] || MATERIALS['Aluminum 6061-T6']; }

function computeDerived() {
  const p = state.params;
  const rM = (p.pipeRadius || 28) / 1000; // m
  const area = Math.PI * rM * rM; // m2
  const flowGs = state.readings.airFlow || 0; // g/s
  const flowKgS = flowGs / 1000;
  // air density approx at ~ambient/boost (simplified): rho = 1.2 * (1 + boost/101)
  const boost = state.readings.boostPressure || 100;
  const tempC = state.readings.airTemp || 25;
  const rho = 1.2 * (boost / 101) * (293 / Math.max(273 + tempC, 1));
  const velocity = (rho > 0 && area > 0) ? (flowKgS / (rho * area)) : 0; // m/s

  // simple pressure drop estimate (Darcy-like) + bend loss
  const Lm = ((p.pipeLength || 320) / 1000);
  const D = 2 * rM;
  const f = 0.02; // friction factor approx
  const dyn = 0.5 * rho * velocity * velocity;
  const straightDropPa = (D > 0) ? f * (Lm / D) * dyn : 0;
  const bendK = 0.3 * ((p.bendAngle || 0) / 90) * (1 + (50 / Math.max(p.bendRadius || 90, 1)));
  const bendDropPa = bendK * dyn;
  const totalDropKpa = (straightDropPa + bendDropPa) / 1000;

  // air mass inside pipe (volume * rho)
  const innerVolM3 = area * Lm;
  const airMassG = innerVolM3 * rho * 1000;

  return { velocity, totalDropKpa, rho, airMassG, area };
}

function renderDerived() {
  const d = computeDerived();
  const isCustom = state.modelSource && state.modelSource.kind === 'uploaded';
  el.velocityValue.textContent = `${fmt(d.velocity, 1)} m/s`;
  el.dropValue.textContent = `${fmt(d.totalDropKpa, 2)} kPa`;
  el.massValue.textContent = `${fmt(d.airMassG, 1)} g`;
  el.velocityValue.style.color = d.velocity > 85 ? '#c44f42' : (d.velocity > 60 ? '#b07a18' : '#1f2f3d');
  el.dropValue.style.color = d.totalDropKpa > 28 ? '#c44f42' : (d.totalDropKpa > 18 ? '#b07a18' : '#1f2f3d');
  const note = isCustom ? 'Reference estimate (based on parametric dimensions), not measured from imported mesh.' : '';
  el.velocityValue.title = note;
  el.dropValue.title = note;
  el.massValue.title = note;
}

function sensorStatus(key, value) {
  const cfg = state.sensorConfig[key];
  if (!cfg) return 'ok';
  if (value >= cfg.alarm) return 'alarm';
  if (value >= cfg.warn) return 'warn';
  return 'ok';
}

function overallHealth() {
  const keys = Object.keys(state.sensorConfig);
  let score = 100;
  let worst = 'ok';
  const issues = [];
  for (const k of keys) {
    const v = state.readings[k];
    const cfg = state.sensorConfig[k];
    const st = sensorStatus(k, v);
    if (st === 'alarm') { score -= 25; worst = 'alarm'; issues.push(`${cfg.label || k} alarm`); }
    else if (st === 'warn') { score -= 10; if (worst !== 'alarm') worst = 'warn'; issues.push(`${cfg.label || k} high`); }
  }
  const d = computeDerived();
  const mat = getMaterial();
  if (d.velocity > 85) { score -= 10; worst = 'alarm'; issues.push('flow velocity limit'); }
  else if (d.velocity > 60) { score -= 5; if (worst !== 'alarm') worst = 'warn'; issues.push('flow velocity high'); }
  if ((state.readings.airTemp || 0) > mat.maxTempC) { score -= 15; worst = 'alarm'; issues.push('material temp limit'); }
  score = clamp(Math.round(score), 0, 100);
  return { score, worst, issues };
}

function renderHealth() {
  const h = overallHealth();
  el.healthBanner.className = `health-banner ${h.worst === 'ok' ? '' : h.worst}`.trim();
  el.healthScore.textContent = `${h.score}%`;
  if (h.worst === 'alarm') {
    el.healthTitle.textContent = 'Action required';
    el.healthSub.textContent = h.issues.length ? `Issues: ${h.issues.join(', ')}.` : 'One or more limits exceeded.';
    setConnection('alarm', 'Alert active');
  } else if (h.worst === 'warn') {
    el.healthTitle.textContent = 'Warning';
    el.healthSub.textContent = h.issues.length ? `Elevated: ${h.issues.join(', ')}.` : 'Parameters approaching limits.';
    setConnection('warn', 'Warning');
  } else {
    el.healthTitle.textContent = 'Nominal';
    el.healthSub.textContent = 'All parameters within operating range.';
    setConnection('ok', state.simulating ? 'Twin synced (simulated)' : 'Twin synced (paused)');
  }
}

function renderGauges() {
  const keys = Object.keys(state.sensorConfig);
  el.gauges.innerHTML = keys.map(key => {
    const cfg = state.sensorConfig[key];
    const val = state.readings[key] ?? 0;
    const pct = clamp(((val - cfg.min) / (cfg.max - cfg.min)) * 100, 0, 100);
    const st = sensorStatus(key, val);
    const statusLabel = st === 'ok' ? 'Normal' : (st === 'warn' ? 'Warning' : 'Alarm');
    return `
      <div class="gauge ${st}" data-gauge="${key}">
        <div class="gauge-top">
          <span class="gauge-label">${cfg.label}</span>
          <span class="gauge-reading"><span class="gauge-num" id="gauge-num-${key}">${fmt(val, cfg.decimals ?? 1)}</span><span class="unit">${cfg.unit}</span></span>
        </div>
        <div class="gauge-track">
          <div class="gauge-fill" id="gauge-fill-${key}" style="width:${pct}%"></div>
        </div>
        <div class="gauge-meta">
          <span>${cfg.min} - ${cfg.max} ${cfg.unit}</span>
          <span class="gauge-status" id="gauge-status-${key}">${statusLabel}</span>
        </div>
      </div>
    `;
  }).join('');
}

function updateGauges() {
  const keys = Object.keys(state.sensorConfig);
  for (const key of keys) {
    const cfg = state.sensorConfig[key];
    const val = state.readings[key] ?? 0;
    const pct = clamp(((val - cfg.min) / (cfg.max - cfg.min)) * 100, 0, 100);
    const st = sensorStatus(key, val);
    const num = document.getElementById(`gauge-num-${key}`);
    const fill = document.getElementById(`gauge-fill-${key}`);
    const status = document.getElementById(`gauge-status-${key}`);
    const gauge = el.gauges.querySelector(`[data-gauge="${key}"]`);
    if (num) num.textContent = fmt(val, cfg.decimals ?? 1);
    if (fill) fill.style.width = `${pct}%`;
    if (status) status.textContent = st === 'ok' ? 'Normal' : (st === 'warn' ? 'Warning' : 'Alarm');
    if (gauge) gauge.className = `gauge ${st}`;

    const prev = state.lastLogState[key];
    if (prev !== st) {
      state.lastLogState[key] = st;
      if (prev !== undefined) {
        if (st === 'alarm') logEvent('alarm', `${cfg.label} crossed alarm threshold (${fmt(val, cfg.decimals ?? 1)} ${cfg.unit}).`);
        else if (st === 'warn') logEvent('warn', `${cfg.label} entered warning range (${fmt(val, cfg.decimals ?? 1)} ${cfg.unit}).`);
        else if (prev === 'alarm' || prev === 'warn') logEvent('ok', `${cfg.label} returned to normal (${fmt(val, cfg.decimals ?? 1)} ${cfg.unit}).`);
      }
    }
  }
}
function buildParamSliders() {
  const params = state.paramsDef;
  el.paramSliders.innerHTML = Object.keys(params).map(key => {
    const p = params[key];
    const value = state.params[key];
    const pct = ((value - p.min) / (p.max - p.min)) * 100;
    return `
      <div class="slider-row">
        <div class="slider-top">
          <label class="slider-label" for="param-${key}">${p.label}</label>
          <span class="slider-val"><span id="param-val-${key}">${formatParamValue(value, p)}</span><span class="u">${p.unit ? ' ' + p.unit : ''}</span></span>
        </div>
        <input type="range" id="param-${key}" min="${p.min}" max="${p.max}" step="${p.step || 1}" value="${value}" style="--pct:${pct}%" />
        <div class="slider-range"><span>${p.min}</span><span>${p.max}</span></div>
      </div>
    `;
  }).join('');
  for (const key of Object.keys(params)) {
    const input = document.getElementById(`param-${key}`);
    input.addEventListener('input', (e) => onParamChange(key, parseFloat(e.target.value)));
  }
}
function formatParamValue(value, p) { if (p.step && p.step >= 1) return String(Math.round(value)); return fmt(value, 1); }

function onParamChange(key, value) {
  if (state.modelSource && state.modelSource.kind === 'uploaded') {
    clearModel();
    buildModel();
    setModelSource('Parametric (built-in)', 'parametric');
    logEvent('info', 'Switched to parametric model (parameter edit).');
  }
  const p = state.paramsDef[key];
  state.params[key] = value;
  const input = document.getElementById(`param-${key}`);
  const label = document.getElementById(`param-val-${key}`);
  if (input) {
    const pct = ((value - p.min) / (p.max - p.min)) * 100;
    input.style.setProperty('--pct', `${pct}%`);
  }
  if (label) label.textContent = formatParamValue(value, p);

  // constraints
  if (key === 'pipeRadius' && state.params.flangeRadius < value + 18) {
    state.params.flangeRadius = value + 20;
    syncParamControl('flangeRadius');
  }
  if (key === 'flangeRadius' && value < state.params.pipeRadius + 18) {
    state.params.flangeRadius = state.params.pipeRadius + 20;
    syncParamControl('flangeRadius');
  }

  buildModel();
  renderDerived();
  renderHealth();
  markSynced();
  scheduleParamLog(key);
}
function syncParamControl(key) {
  const p = state.paramsDef[key];
  const value = state.params[key];
  const input = document.getElementById(`param-${key}`);
  const label = document.getElementById(`param-val-${key}`);
  if (input) { input.value = value; input.style.setProperty('--pct', `${((value - p.min) / (p.max - p.min)) * 100}%`); }
  if (label) label.textContent = formatParamValue(value, p);
}
const paramLogTimers = {};
function scheduleParamLog(key) {
  clearTimeout(paramLogTimers[key]);
  paramLogTimers[key] = setTimeout(() => {
    const p = state.paramsDef[key];
    const v = state.params[key];
    logEvent('info', `CAD parameter updated: ${p.label} = ${formatParamValue(v, p)}${p.unit ? ' ' + p.unit : ''}.`);
  }, 600);
}

function renderMaterial() {
  const mat = getMaterial();
  el.matDensity.textContent = `${mat.densityKgM3.toLocaleString()} kg/m3`;
  el.matYield.textContent = `${mat.maxTempC} °C`;
  el.matElastic.textContent = `${mat.elasticModulusGPa} GPa`;
}
function onMaterialChange(name) {
  state.materialName = name;
  applyMaterialAppearance();
  renderMaterial();
  renderDerived();
  renderHealth();
  markSynced();
  logEvent('info', `Material changed to ${name}.`);
}
function resetParams() {
  const defs = state.paramsDef;
  for (const k of Object.keys(defs)) state.params[k] = defs[k].value;
  clearModel();
  buildModel();
  buildParamSliders();
  renderDerived();
  renderHealth();
  markSynced();
  setModelSource('Parametric (built-in)', 'parametric');
  logEvent('info', 'CAD parameters reset to defaults.');
}

// --- Simulation (engine air intake behavior) ---
function initReadings() {
  for (const k of Object.keys(state.sensorConfig)) state.readings[k] = state.sensorConfig[k].nominal;
}

function tickSimulation(dt) {
  if (!state.simulating) return;
  const t = performance.now() / 1000;
  const cfg = state.sensorConfig;

  // Engine load cycle drives flow and boost
  const loadCycle = 0.6 + 0.25 * Math.sin(t * 0.25) + 0.15 * Math.sin(t * 0.07 + 1.2);
  const throttle = clamp(loadCycle, 0.2, 1.0);

  const flowTarget = cfg.airFlow.nominal + throttle * 90 + Math.sin(t * 0.8) * 8;
  state.readings.airFlow = clamp(lerp(state.readings.airFlow, flowTarget, 0.04) + (Math.random() - 0.5) * 2.5, cfg.airFlow.min, cfg.airFlow.max);

  const boostTarget = 95 + throttle * 75 + Math.sin(t * 0.25 + 0.4) * 10;
  state.readings.boostPressure = clamp(lerp(state.readings.boostPressure, boostTarget, 0.035) + (Math.random() - 0.5) * 1.5, cfg.boostPressure.min, cfg.boostPressure.max);

  const tempTarget = 30 + throttle * 28 + (state.readings.boostPressure - 100) * 0.12 + Math.sin(t * 0.1) * 2;
  state.readings.airTemp = clamp(lerp(state.readings.airTemp, tempTarget, 0.02) + (Math.random() - 0.5) * 0.3, cfg.airTemp.min, cfg.airTemp.max);

  // pressure drop responds to flow, bend angle, and pipe radius
  const p = state.params;
  const radiusFactor = Math.pow(30 / Math.max(p.pipeRadius, 10), 1.8);
  const bendFactor = 1 + (p.bendAngle / 90) * 0.7;
  const flowFactor = Math.pow(state.readings.airFlow / 100, 1.7);
  const dropTarget = 2.5 * flowFactor * radiusFactor * bendFactor;
  state.readings.pressureDrop = clamp(lerp(state.readings.pressureDrop, dropTarget, 0.05) + (Math.random() - 0.5) * 0.15, cfg.pressureDrop.min, cfg.pressureDrop.max);

  const vibTarget = 0.8 + (state.readings.airFlow / 300) * 2.5 + (state.readings.pressureDrop / 40) * 2.2 + Math.sin(t * 1.4) * 0.15;
  state.readings.vibration = clamp(lerp(state.readings.vibration, vibTarget, 0.05) + (Math.random() - 0.5) * 0.06, cfg.vibration.min, cfg.vibration.max);

  // occasional surge/pulse
  if (Math.random() < 0.0025) {
    state.readings.pressureDrop = clamp(state.readings.pressureDrop * 1.6 + 2, cfg.pressureDrop.min, cfg.pressureDrop.max);
    state.readings.vibration = clamp(state.readings.vibration + 1.5, cfg.vibration.min, cfg.vibration.max);
    logEvent('warn', 'Transient pressure pulse detected in intake pipeline.');
  }
}

function updateVisualFromTelemetry() {
  if (!modelGroup) return;
  const flow = state.readings.airFlow || 0;
  const temp = state.readings.airTemp || 25;
  const drop = state.readings.pressureDrop || 0;

  // animate flow particles along a simple path hint
  if (flowParticles && flowParticles.length) {
    const speed = 0.02 + (flow / 300) * 0.12;
    for (const pm of flowParticles) {
      pm.userData.t = (pm.userData.t + speed * 0.016) % 1;
      const t = pm.userData.t;
      // simple path: along inlet then up a bit (approx) then along outlet
      const p = state.params;
      const inletLen = (p.pipeLength || 320) * 0.55;
      const x0 = -inletLen;
      const x1 = (p.pipeLength || 320) * 0.45;
      const bendUp = Math.sin(clamp((t - 0.45) / 0.2, 0, 1) * Math.PI) * (p.bendAngle || 0) * 0.7;
      const x = x0 + t * (inletLen + x1);
      pm.position.set(x, bendUp, Math.sin(t * Math.PI * 2) * 2);
      pm.material.opacity = 0.25 + (flow / 300) * 0.6;
    }
  }

  // thermal/pressure tint
  const cfgT = state.sensorConfig.airTemp || { nominal: 38, alarm: 110 };
  const heat = clamp((temp - cfgT.nominal) / ((cfgT.alarm - cfgT.nominal) || 1), 0, 1);
  const base = new THREE.Color((MATERIALS[state.materialName] || MATERIALS['Aluminum 6061-T6']).color);
  const hot = new THREE.Color(0xd96a5a);
  pipeMat.color.copy(base).lerp(hot, heat * 0.35);
  pipeMat.emissive.setHex(0xd96a5a);
  pipeMat.emissiveIntensity = heat * 0.12;

  // vibration shimmer (small positional jitter)
  const vib = state.readings.vibration || 0;
  const jitter = vib > 7 ? (vib - 7) * 0.03 : 0;
  modelGroup.position.x = (modelGroup.userData.baseX || 0) + (Math.random() - 0.5) * jitter;
  modelGroup.position.y = (modelGroup.userData.baseY || 0) + (Math.random() - 0.5) * jitter;

  // also tint imported meshes (they share pipeMat)
}

function markSynced() {
  el.lastSync.textContent = `Last sync: ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
}
function getFileExtension(name) {
  const m = String(name || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}
function isSupportedCadFile(name) {
  return ['glb', 'gltf', 'stl', 'obj'].includes(getFileExtension(name));
}
function setModelSource(name, kind) {
  state.modelSource = { name, kind };
  if (el.modelSourceValue) el.modelSourceValue.textContent = name;
  if (el.sourceName) el.sourceName.textContent = name;
  const hint = el.sourceHint;
  if (hint) {
    if (kind === 'uploaded') {
      hint.innerHTML = 'Custom CAD object loaded. Telemetry and material styling are applied to the 3D view. Use <strong>Reset view</strong> to reframe. Import another file or drop one onto the 3D view to replace it.';
    } else {
      hint.innerHTML = 'Import a CAD/mesh file (<strong>GLB, GLTF, STL, OBJ</strong>). Native STEP files need conversion to GLB/STL first. You can also drag and drop a file onto the 3D view.';
    }
  }
}

function disposeObject3D(root) {
  if (!root) return;
  root.traverse((n) => {
    if (n.isMesh) {
      if (n.geometry) n.geometry.dispose();
      if (n.material) {
        const mats = Array.isArray(n.material) ? n.material : [n.material];
        mats.forEach((m) => {
          for (const k of Object.keys(m)) {
            const v = m[k];
            if (v && v.isTexture && typeof v.dispose === 'function') v.dispose();
          }
          if (typeof m.dispose === 'function') m.dispose();
        });
      }
    }
  });
}

function prepareImportedCad(root, sourceName) {
  const box = new THREE.Box3().setFromObject(root);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  root.position.sub(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.0001);
  const target = 260;
  const scale = target / maxDim;
  root.scale.setScalar(scale);

  const box2 = new THREE.Box3().setFromObject(root);
  const center2 = new THREE.Vector3();
  box2.getCenter(center2);
  root.position.sub(center2);

  const meshes = [];
  root.traverse((n) => {
    if (n.isMesh) {
      n.castShadow = true;
      n.receiveShadow = true;
      n.material = pipeMat;
      meshes.push(n);
    }
  });

  modelGroup.add(root);
  state.cadRoot = root;
  state.cadMeshes = meshes;

  frameObject(modelGroup);
  setModelSource(sourceName, 'uploaded');
  applyWireframe();
  applyMaterialAppearance();
  markSynced();
  logEvent('info', `Imported CAD object: ${sourceName} (${meshes.length} mesh${meshes.length === 1 ? '' : 'es'}).`);
  if (meshes.length === 0) logEvent('warn', 'No mesh geometry found in the imported file.');
}

function frameObject(object) {
  const box = new THREE.Box3().setFromObject(object);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const maxDim = Math.max(size.x, size.y, size.z, 1);
  const dist = maxDim * 1.8;
  camera.position.set(center.x + dist, center.y + dist * 0.7, center.z + dist);
  controls.target.copy(center);
  controls.update();
}

async function loadCadFromFile(file) {
  if (!file) return;
  const ext = getFileExtension(file.name);
  if (!isSupportedCadFile(file.name)) {
    logEvent('warn', `Unsupported file type ".${ext || 'unknown'}". Use GLB, GLTF, STL, or OBJ (export STEP to GLB/STL).`);
    return;
  }

  if (state.cadRoot) {
    modelGroup.remove(state.cadRoot);
    disposeObject3D(state.cadRoot);
    state.cadRoot = null;
    state.cadMeshes = [];
  } else {
    clearModel();
  }

  const url = URL.createObjectURL(file);
  setConnection('warn', 'Importing CAD...');
  try {
    if (ext === 'glb' || ext === 'gltf') {
      const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
      const loader = new GLTFLoader();
      const gltf = await new Promise((resolve, reject) => { loader.load(url, resolve, undefined, reject); });
      prepareImportedCad(gltf.scene || new THREE.Group(), file.name);
    } else if (ext === 'stl') {
      const { STLLoader } = await import('three/addons/loaders/STLLoader.js');
      const loader = new STLLoader();
      const geometry = await new Promise((resolve, reject) => { loader.load(url, resolve, undefined, reject); });
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, pipeMat);
      const group = new THREE.Group();
      group.add(mesh);
      prepareImportedCad(group, file.name);
    } else if (ext === 'obj') {
      const { OBJLoader } = await import('three/addons/loaders/OBJLoader.js');
      const loader = new OBJLoader();
      const obj = await new Promise((resolve, reject) => { loader.load(url, resolve, undefined, reject); });
      prepareImportedCad(obj, file.name);
    }
    setConnection('ok', state.simulating ? 'Twin synced (simulated)' : 'Twin synced (paused)');
  } catch (err) {
    console.error(err);
    logEvent('alarm', `Failed to import CAD: ${err.message || err}`);
    setConnection('alarm', 'Import failed');
    buildModel();
    setModelSource('Parametric (built-in)', 'parametric');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function bindUI() {
  el.simToggle.addEventListener('change', (e) => {
    state.simulating = e.target.checked;
    el.simModeLabel.textContent = state.simulating ? 'Live simulation' : 'Paused';
    logEvent('info', state.simulating ? 'Simulation resumed.' : 'Simulation paused.');
    renderHealth();
  });

  el.materialSelect.addEventListener('change', (e) => onMaterialChange(e.target.value));
  el.resetParamsBtn.addEventListener('click', resetParams);
  el.resetViewBtn.addEventListener('click', () => {
    if (state.cadRoot) {
      frameObject(modelGroup);
    } else {
      camera.position.set(320, 200, 320);
      controls.target.set(40, 20, 0);
      controls.update();
    }
  });
  el.toggleWireBtn.addEventListener('click', () => {
    state.wireframe = !state.wireframe;
    applyWireframe();
    el.toggleWireBtn.style.background = state.wireframe ? '#eef5f8' : '';
    el.toggleWireBtn.style.borderColor = state.wireframe ? '#b9d3df' : '';
  });
  el.clearLogBtn.addEventListener('click', () => { state.log = []; renderLog(); });

  el.cadFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) await loadCadFromFile(file);
    e.target.value = '';
  });

  el.useParametricBtn.addEventListener('click', () => {
    clearModel();
    buildModel();
    setModelSource('Parametric (built-in)', 'parametric');
    markSynced();
    logEvent('info', 'Switched to built-in parametric model.');
  });

  const dl = document.getElementById('downloadSampleBtn');
  if (dl) dl.addEventListener('click', () => {
    logEvent('info', 'Sample CAD model downloaded (sample-engine-air-pipeline.stl). You can re-import it via "Import CAD".');
  });

  const vp = el.viewport;
  const showDrop = (on) => el.dropOverlay.classList.toggle('visible', !!on);
  ['dragenter', 'dragover'].forEach(evt => vp.addEventListener(evt, (e) => { e.preventDefault(); showDrop(true); }));
  ['dragleave', 'drop'].forEach(evt => vp.addEventListener(evt, (e) => { e.preventDefault(); showDrop(false); }));
  vp.addEventListener('drop', async (e) => {
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) await loadCadFromFile(file);
  });
}

function updateClock() {
  el.clock.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function setDefaultsFromModel(model) {
  state.model = model;
  state.paramsDef = model.parameters;
  state.sensorConfig = JSON.parse(JSON.stringify(model.sensors));
  state.params = {};
  for (const k of Object.keys(model.parameters)) state.params[k] = model.parameters[k].value;
  initReadings();
}

async function loadModel() {
  try {
    const res = await fetch('./twin-model.json', { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const model = {
      twinId: data.twinId || DEFAULT_MODEL.twinId,
      name: data.name || DEFAULT_MODEL.name,
      parameters: data.cad?.parameters || DEFAULT_MODEL.parameters,
      sensors: data.sensors || DEFAULT_MODEL.sensors
    };
    for (const k of Object.keys(model.sensors)) {
      if (model.sensors[k].decimals === undefined) model.sensors[k].decimals = DEFAULT_MODEL.sensors[k]?.decimals ?? 1;
      if (!model.sensors[k].label) model.sensors[k].label = DEFAULT_MODEL.sensors[k]?.label || k;
    }
    return model;
  } catch (err) {
    console.warn('Falling back to embedded model:', err);
    return JSON.parse(JSON.stringify(DEFAULT_MODEL));
  }
}

let lastUiUpdate = 0;
function animate(ts) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (ts - state.lastTick) / 1000);
  state.lastTick = ts;

  tickSimulation(dt);
  updateVisualFromTelemetry();

  if (ts - lastUiUpdate > 250) {
    updateGauges();
    renderDerived();
    renderHealth();
    markSynced();
    lastUiUpdate = ts;
  }

  controls.update();
  renderer.render(scene, camera);
}

async function main() {
  const model = await loadModel();
  setDefaultsFromModel(model);

  el.twinName.textContent = model.name;
  el.twinId.textContent = model.twinId;
  document.title = `${model.name} - Digital Twin`;

  buildParamSliders();
  renderMaterial();
  renderGauges();
  renderDerived();
  renderHealth();
  renderLog();
  markSynced();
  updateClock();
  setInterval(updateClock, 1000);
  setModelSource('Parametric (built-in)', 'parametric');

  bindUI();
  initScene();

  // store base position for vibration jitter
  modelGroup.userData.baseX = modelGroup.position.x;
  modelGroup.userData.baseY = modelGroup.position.y;

  logEvent('info', `Digital twin initialized (${model.twinId}).`);
  logEvent('info', 'Engine air intake pipeline model loaded. Telemetry stream connected (simulated).');
  logEvent('info', 'Ready: import a CAD file (GLB/GLTF/STL/OBJ) or use the built-in parametric model.');

  requestAnimationFrame(animate);
}

main().catch((err) => {
  console.error(err);
  logEvent('alarm', `Initialization error: ${err.message}`);
  setConnection('alarm', 'Init error');
});
