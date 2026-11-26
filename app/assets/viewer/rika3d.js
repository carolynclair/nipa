// Rika in 3D: a VRM avatar that breathes, sways, blinks, looks at you,
// reacts with expressions and gestures, and moves her mouth while she talks.
//
// Everything here is procedural, so any VRoid-made VRM works: drop in
// Rika's own model and the same motion, faces and lip sync apply.
//
// Public API (used by the page and later by the Flutter app's WebView):
//   const rika = await Rika3D.create(canvas, { model })
//   rika.setFace('happy' | 'calm' | 'curious' | 'surprised' | 'sad' | 'pouty' | 'shy' | 'sleepy')
//   rika.gesture('nod' | 'tilt' | 'bounce' | 'flinch' | 'shake' | 'wave')
//   rika.speak(text, { audio })   // lip sync from text, or from an <audio> element when given
//   rika.setPhase('morning' | 'sunset' | 'night')
//   rika.setFraming('close' | 'full')
//   rika.onTouch = (part) => {}   // 'head' | 'body'

import { THREE, GLTFLoader, VRMLoaderPlugin, VRMUtils } from './vendor/three-vrm-bundle.js';

const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
// Smooth value noise, so idle motion never loops visibly.
function noise1(t, seed) {
  const s = (x) => Math.sin(x * 12.9898 + seed * 78.233) * 43758.5453 % 1;
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return lerp(s(i), s(i + 1), u);
}

// Each face is a blend of VRM expression presets plus a little body attitude.
const FACES = {
  calm:      { exp: {},                                      tilt: 0,     lean: 0,     brow: 0 },
  happy:     { exp: { happy: 0.85 },                         tilt: 0.05,  lean: 0.02,  brow: 0 },
  curious:   { exp: { relaxed: 0.25, surprised: 0.15 },      tilt: 0.16,  lean: 0.05,  brow: 0 },
  surprised: { exp: { surprised: 0.9 },                      tilt: 0,     lean: -0.06, brow: 0 },
  sad:       { exp: { sad: 0.75 },                           tilt: -0.04, lean: 0.04,  brow: 0, headDown: 0.12 },
  pouty:     { exp: { angry: 0.55, ou: 0.25 },               tilt: -0.1,  lean: 0,     brow: 0, turn: 0.18 },
  shy:       { exp: { happy: 0.35, relaxed: 0.3 },           tilt: 0.1,   lean: 0.03,  brow: 0, headDown: 0.14, glance: -0.35 },
  sleepy:    { exp: { relaxed: 0.7 },                        tilt: 0.08,  lean: 0.03,  brow: 0, headDown: 0.08, sleepy: true },
};

const PHASES = {
  morning: { key: 0xfff1e0, keyI: 1.5, fill: 0xdfe8ff, fillI: 0.6, amb: 0xffffff, ambI: 0.55, keyPos: [1.2, 2.4, 2.0] },
  sunset:  { key: 0xffb27a, keyI: 2.4, fill: 0x9d8cff, fillI: 0.7, amb: 0xffe0cc, ambI: 0.7, keyPos: [-2.0, 1.7, 1.2] },
  night:   { key: 0xffc98a, keyI: 1.3, fill: 0x6f7dff, fillI: 0.9, amb: 0xb8c0ff, ambI: 0.45, keyPos: [1.6, 1.4, 1.4] },
};

const FRAMING = {
  close: { y: 1.25, dist: 2.0, fov: 30, lookY: 1.08 },
  full:  { y: 0.95, dist: 3.6,  fov: 30, lookY: 0.74 },
};

export class Rika3D {
  static async create(canvas, { model }) {
    const r = new Rika3D(canvas);
    await r.load(model);
    r.start();
    return r;
  }

  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
    this.clock = new THREE.Clock();
    this.t = 0;

    this.amb = new THREE.AmbientLight(0xffffff, 0.8);
    this.key = new THREE.DirectionalLight(0xffffff, 2);
    this.fill = new THREE.DirectionalLight(0xffffff, 0.8);
    this.fill.position.set(-1.5, 1.2, 1.5);
    this.scene.add(this.amb, this.key, this.fill);

    this.lookTarget = new THREE.Object3D();
    this.scene.add(this.lookTarget);

    // Soft contact shadow so she stands on the floor instead of floating.
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const sx = sc.getContext('2d');
    const grad = sx.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(20,10,30,0.55)');
    grad.addColorStop(1, 'rgba(20,10,30,0)');
    sx.fillStyle = grad;
    sx.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.75, 0.42),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.002;
    this.scene.add(this.shadow);

    // State
    this.face = 'calm';
    this.weights = {};          // current expression weights (smoothed)
    this.mouth = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    this.mouthTarget = { aa: 0, ih: 0, ou: 0, ee: 0, oh: 0 };
    this.blink = 0; this.nextBlink = rand(1.5, 4); this.blinkT = -1;
    this.gaze = { x: 0, y: 0 }; this.gazeTarget = { x: 0, y: 0 }; this.nextGlance = rand(2, 5);
    this.pointer = null; this.pointerT = 0;
    this.gestures = [];         // { name, t, dur }
    this.speech = null;         // { visemes, t, audio, analyser }
    this.attitude = { tilt: 0, lean: 0, headDown: 0, turn: 0, glance: 0 };
    this.nextIdle = rand(8, 14);  // seconds until she does something on her own
    this.drowsy = false;          // late at night she yawns and nods off more
    this.framingName = 'close';
    this.cam = { ...FRAMING.close };
    this.onTouch = null;

    this._bindInput();
    new ResizeObserver(() => this._resize()).observe(canvas);
    this._resize();
    this.setPhase('morning');
  }

  /** Swap in another VRM (for example Rika's own model) without reloading the page. */
  async setModel(url) {
    const old = this.vrm;
    await this.load(url);
    if (old && old !== this.vrm) { this.scene.remove(old.scene); VRMUtils.deepDispose(old.scene); }
  }

  async load(url) {
    const loader = new GLTFLoader();
    loader.register((p) => new VRMLoaderPlugin(p));
    const gltf = await loader.loadAsync(url);
    const vrm = gltf.userData.vrm;
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons?.(gltf.scene);
    // VRM 0.x models face -Z; turn them to face the camera like VRM 1.0.
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((o) => { o.frustumCulled = false; });
    this.scene.add(vrm.scene);
    if (vrm.lookAt) vrm.lookAt.target = this.lookTarget;
    this.bones = {};
    for (const n of ['hips', 'spine', 'chest', 'upperChest', 'neck', 'head',
      'leftShoulder', 'rightShoulder', 'leftUpperArm', 'rightUpperArm', 'leftLowerArm', 'rightLowerArm',
      'leftHand', 'rightHand', 'leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg']) {
      this.bones[n] = vrm.humanoid.getNormalizedBoneNode(n);
    }
    this.hipsRest = this.bones.hips.position.clone();
    // Fingers: a soft, relaxed curl instead of a stiff flat hand.
    this.fingers = [];
    for (const side of ['left', 'right']) {
      for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Little']) {
        for (const seg of f === 'Thumb' ? ['Metacarpal', 'Proximal', 'Distal'] : ['Proximal', 'Intermediate', 'Distal']) {
          const b = vrm.humanoid.getNormalizedBoneNode(`${side}${f}${seg}`);
          if (b) this.fingers.push({ b, side, thumb: f === 'Thumb', k: f === 'Index' ? 0.7 : f === 'Little' ? 1.2 : 1 });
        }
      }
    }
    // Head height lets framing work for tall or short models.
    vrm.scene.updateMatrixWorld(true);
    const headY = this.bones.head.getWorldPosition(new THREE.Vector3()).y;
    this.scale = headY / 1.35;
    this.setFraming(this.framingName, true);
    this.vrm = vrm;
  }

  // ---- Public API ----

  setFace(name) {
    if (!FACES[name]) name = 'calm';
    this.face = name;
    this.faceSince = this.t;
    const g = { happy: 'bounce', surprised: 'flinch', curious: 'tilt' }[name];
    if (g) this.gesture(g);
  }

  gesture(name) {
    const dur = { nod: 0.9, tilt: 1.2, bounce: 0.9, flinch: 0.7, shake: 1.1, wave: 2.2,
      // idle actions she does on her own
      lookAround: 3.4, yawn: 3.0, stretch: 3.2, hum: 4.5, shift: 2.0 }[name];
    if (!dur) return;
    this.gestures = this.gestures.filter((g) => g.name !== name);
    this.gestures.push({ name, t: 0, dur });
  }

  setPhase(name) {
    const p = PHASES[name] ?? PHASES.morning;
    this.phase = name;
    this.amb.color.set(p.amb); this.amb.intensity = p.ambI;
    this.key.color.set(p.key); this.key.intensity = p.keyI;
    this.key.position.set(...p.keyPos);
    this.fill.color.set(p.fill); this.fill.intensity = p.fillI;
  }

  setFraming(name, instant = false) {
    this.framingName = FRAMING[name] ? name : 'close';
    if (instant) this.cam = { ...FRAMING[this.framingName] };
  }

  /** Speak a line. With an <audio> element, the mouth follows its loudness. */
  speak(text, { audio } = {}) {
    const visemes = textToVisemes(text);
    let analyser = null, buf = null;
    if (audio) {
      try {
        this.actx ??= new AudioContext();
        const src = this.actx.createMediaElementSource(audio);
        analyser = this.actx.createAnalyser();
        analyser.fftSize = 512;
        src.connect(analyser); analyser.connect(this.actx.destination);
        buf = new Float32Array(analyser.fftSize);
      } catch { analyser = null; }
    }
    this.speech = { visemes, t: 0, audio, analyser, buf, dur: visemes.length ? visemes.at(-1).end : 0 };
    return new Promise((res) => { this.speech.done = res; });
  }

  get talking() { return !!this.speech; }

  // ---- Loop ----

  start() {
    const tick = () => {
      const dt = Math.min(this.clock.getDelta(), 0.05);
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
      this.raf = requestAnimationFrame(tick);
    };
    tick();
  }

  update(dt) {
    const vrm = this.vrm;
    if (!vrm) return;
    this.t += dt;
    const t = this.t;
    const F = FACES[this.face];
    const sleepy = F.sleepy;

    // Camera: slow "handheld" drift so the frame never feels frozen.
    const fr = FRAMING[this.framingName];
    for (const k of ['y', 'dist', 'fov', 'lookY']) this.cam[k] = damp(this.cam[k], fr[k], 3, dt);
    const s = this.scale;
    const drift = 0.012 * s;
    this.camera.fov = this.cam.fov;
    this.camera.position.set(
      (noise1(t * 0.15, 1) - 0.5) * drift * 2,
      this.cam.y * s + (noise1(t * 0.12, 2) - 0.5) * drift,
      this.cam.dist * s,
    );
    this.camera.lookAt(0, this.cam.lookY * s, 0);
    this.camera.updateProjectionMatrix();

    // Attitude of the current face, eased in.
    for (const k of ['tilt', 'lean', 'headDown', 'turn', 'glance']) this.attitude[k] = damp(this.attitude[k], F[k] ?? 0, 4, dt);

    // Left alone, she finds something to do.
    this.nextIdle -= dt;
    if (this.speech || this.gestures.length || (this.pointer && t - this.pointerT < 3)) this.nextIdle = Math.max(this.nextIdle, 4);
    else if (this.nextIdle <= 0) {
      const tired = this.drowsy || sleepy;
      const pool = tired ? ['yawn', 'yawn', 'lookAround', 'shift', 'stretch'] : ['lookAround', 'lookAround', 'hum', 'shift', 'stretch', 'yawn'];
      const pick = pool[Math.floor(Math.random() * pool.length)];
      this.gesture(pick);
      if (pick === 'lookAround') this.lookSide = Math.random() < 0.5 ? -1 : 1;
      this.nextIdle = rand(9, 22);
    }

    // Strong faces relax back to calm on their own.
    if (this.face !== 'calm' && this.face !== 'sleepy' && !this.speech && t - this.faceSince > 7) this.face = 'calm';

    // Gestures: short additive motions.
    const g = { headX: 0, headZ: 0, headY: 0, hipsY: 0, hipsX: 0, spineX: 0, wave: 0, stretch: 0, yawn: 0, eyesShut: 0, hum: 0, gazeX: null };
    this.gestures = this.gestures.filter((G) => {
      G.t += dt;
      const p = G.t / G.dur;
      if (p >= 1) return false;
      const env = Math.sin(p * Math.PI);
      switch (G.name) {
        case 'nod': g.headX += 0.22 * Math.sin(p * Math.PI * 2) * env; break;
        case 'tilt': g.headZ += 0.12 * env; break;
        case 'shake': g.headY += 0.2 * Math.sin(p * Math.PI * 4) * env; break;
        case 'bounce': g.hipsY += 0.035 * Math.abs(Math.sin(p * Math.PI * 2)) * (1 - p); g.headZ += 0.06 * Math.sin(p * Math.PI * 2); break;
        case 'flinch': g.spineX -= 0.12 * env * (1 - p * 0.5); g.hipsY += 0.012 * env; break;
        case 'wave': g.wave = Math.min(1, Math.min(G.t * 4, (G.dur - G.t) * 4)); break;
        case 'lookAround': {
          const hold = Math.min(1, Math.min(G.t * 2.5, (G.dur - G.t) * 2.5));
          g.headY += 0.38 * (this.lookSide ?? 1) * hold; g.headX -= 0.05 * hold; g.gazeX = 0.9 * (this.lookSide ?? 1) * hold; break;
        }
        case 'yawn': {
          const open = Math.sin(Math.min(1, p * 1.25) * Math.PI);
          g.yawn = open; g.eyesShut = Math.min(1, open * 1.4); g.headX -= 0.12 * open; g.spineX -= 0.05 * open; break;
        }
        case 'stretch': {
          const up = Math.min(1, Math.min(G.t * 2, (G.dur - G.t) * 2.2));
          g.stretch = up * up * (3 - 2 * up); g.eyesShut = g.stretch * 0.9; g.spineX -= 0.1 * g.stretch; g.hipsY += 0.01 * g.stretch; break;
        }
        case 'hum': g.hum = env; g.headZ += 0.08 * Math.sin(G.t * 3.2) * env; g.hipsX += 0.012 * Math.sin(G.t * 3.2) * env; break;
        case 'shift': g.hipsX += 0.02 * env * (this.shiftSide ??= 1); if (p > 0.95) this.shiftSide = -this.shiftSide; break;
      }
      return true;
    });

    // Breathing and idle sway.
    const breath = Math.sin(t * (sleepy ? 1.2 : 1.6));
    const swayX = (noise1(t * 0.18, 3) - 0.5) * 2;
    const swayZ = (noise1(t * 0.14, 4) - 0.5) * 2;
    const B = this.bones;
    B.hips.position.set(this.hipsRest.x + (swayX * 0.012 + g.hipsX) * s, this.hipsRest.y + g.hipsY * s - Math.max(0, breath) * 0.001, this.hipsRest.z);
    B.hips.rotation.set(0, swayX * 0.04, swayZ * 0.025);
    B.spine.rotation.set(breath * 0.012 + this.attitude.lean + g.spineX, -swayX * 0.03, -swayZ * 0.02);
    if (B.chest) B.chest.rotation.set(breath * 0.018, 0, 0);
    if (B.upperChest) B.upperChest.rotation.set(breath * 0.01, 0, 0);
    // Legs counter the hip sway so feet stay planted-ish.
    if (B.leftUpperLeg) B.leftUpperLeg.rotation.set(0, 0, -swayZ * 0.025);
    if (B.rightUpperLeg) B.rightUpperLeg.rotation.set(0, 0, -swayZ * 0.025);

    // Head: posture from the face, gestures, gentle drift, plus look-at.
    const nod = sleepy ? Math.max(0, Math.sin(t * 0.5)) ** 8 * 0.25 : 0;
    B.neck.rotation.set(this.attitude.headDown * 0.5, 0, 0);
    B.head.rotation.set(
      this.attitude.headDown * 0.5 + g.headX + nod + (noise1(t * 0.3, 5) - 0.5) * 0.05,
      this.attitude.turn + g.headY + (noise1(t * 0.25, 6) - 0.5) * 0.08,
      this.attitude.tilt + g.headZ + swayZ * 0.03,
    );

    // Arms rest at her sides, swinging a touch with breath; right arm waves.
    const armDown = 1.32;
    B.leftShoulder && B.leftShoulder.rotation.set(0, 0, breath * 0.015);
    B.rightShoulder && B.rightShoulder.rotation.set(0, 0, -breath * 0.015);
    const st = g.stretch;
    B.leftUpperArm.rotation.set(0.05, lerp(0.1, -0.3, st), lerp(-armDown + breath * 0.02 + swayZ * 0.02, 1.25, st));
    B.leftLowerArm.rotation.set(0, lerp(-0.25, -0.5, st), 0);
    const w = g.wave;
    B.rightUpperArm.rotation.set(0.05, lerp(lerp(-0.1, -0.75, w), 0.3, st), lerp(lerp(armDown - breath * 0.02 + swayZ * 0.02, 0.95, w), -1.25, st));
    B.rightLowerArm.rotation.set(0, lerp(lerp(0.25, -0.2, w), 0.5, st), w * (-1.85 + 0.3 * Math.sin(this.t * 10)));
    for (const f of this.fingers) {
      const sign = f.side === 'left' ? -1 : 1;
      if (f.thumb) f.b.rotation.set(0, sign * 0.25 * (1 - w), 0);
      else f.b.rotation.set(0, 0, sign * 0.35 * f.k * (1 - w));
    }

    // Gaze: at the camera, at your finger, or a quick glance elsewhere.
    this.nextGlance -= dt;
    if (this.pointer && t - this.pointerT < 2.5) {
      this.gazeTarget = { ...this.pointer };
    } else if (this.nextGlance <= 0) {
      const away = Math.random() < (sleepy ? 0.6 : 0.35);
      this.gazeTarget = away ? { x: rand(-0.8, 0.8), y: rand(-0.4, 0.3) } : { x: rand(-0.06, 0.06), y: rand(-0.04, 0.04) };
      if (this.speech) this.gazeTarget = { x: rand(-0.1, 0.1), y: rand(-0.05, 0.05) };
      this.nextGlance = away ? rand(0.8, 1.8) : rand(2.5, 6);
    }
    const gt = { x: (g.gazeX ?? this.gazeTarget.x) + this.attitude.glance, y: this.gazeTarget.y - this.attitude.headDown };
    this.gaze.x = damp(this.gaze.x, gt.x, 14, dt);
    this.gaze.y = damp(this.gaze.y, gt.y, 14, dt);
    const headPos = B.head.getWorldPosition(new THREE.Vector3());
    const toCam = this.camera.position.clone().sub(headPos);
    this.lookTarget.position.copy(headPos).add(toCam).add(new THREE.Vector3(this.gaze.x * 0.9 * s, this.gaze.y * 0.6 * s, 0));

    // Blinking: random, sometimes double; slower and heavier when sleepy.
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkT < 0) {
      this.blinkT = 0;
      this.nextBlink = Math.random() < 0.2 ? 0.25 : rand(2, 5.5);
    }
    if (this.blinkT >= 0) {
      this.blinkT += dt / (sleepy ? 0.35 : 0.16);
      this.blink = Math.sin(Math.min(this.blinkT, 1) * Math.PI);
      if (this.blinkT >= 1) this.blinkT = -1;
    } else this.blink = 0;
    // Gaze shifts often come with a blink, like real eyes.
    const lidBase = sleepy ? 0.45 + 0.1 * Math.sin(t * 0.7) : 0;

    // Mouth: from audio loudness or from the text's vowel timeline.
    this._updateSpeech(dt);
    if (!this.speech && g.yawn) { this.mouthTarget.oh = g.yawn * 0.9; this.mouthTarget.aa = g.yawn * 0.5; }
    if (!this.speech && g.hum) this.mouthTarget.ou = 0.15 + 0.1 * Math.sin(t * 6);
    for (const k in this.mouth) this.mouth[k] = damp(this.mouth[k], this.mouthTarget[k], 22, dt);

    // Expressions: blend the face, keep eyes and mouth readable.
    const em = vrm.expressionManager;
    const target = { ...F.exp };
    const happyEyes = (target.happy ?? 0) > 0.5;
    for (const k of ['happy', 'angry', 'sad', 'relaxed', 'surprised']) {
      let v = target[k] ?? 0;
      if (this.speech) v *= 0.6; // talking softens the face so mouth shapes read
      this.weights[k] = damp(this.weights[k] ?? 0, v, 6, dt);
      em.setValue(k, this.weights[k]);
    }
    em.setValue('blink', happyEyes ? 0 : Math.min(1, Math.max(this.blink, lidBase, g.eyesShut, g.hum * 0.6, this.drowsy ? 0.15 : 0)));
    const mouthScale = (this.weights.happy ?? 0) > 0.6 ? 0.5 : 1;
    for (const k in this.mouth) em.setValue(k, this.mouth[k] * mouthScale);

    vrm.update(dt);
    const hp = B.hips.getWorldPosition(new THREE.Vector3());
    this.shadow.position.x = hp.x;
    this.shadow.position.z = hp.z + 0.02;
    this.shadow.scale.setScalar(this.scale);
  }

  _updateSpeech(dt) {
    for (const k in this.mouthTarget) this.mouthTarget[k] = 0;
    const sp = this.speech;
    if (!sp) return;
    sp.t += dt;
    let level = 1;
    if (sp.analyser) {
      sp.analyser.getFloatTimeDomainData(sp.buf);
      let sum = 0;
      for (const v of sp.buf) sum += v * v;
      level = Math.min(1, Math.sqrt(sum / sp.buf.length) * 9);
      if (sp.audio.ended || sp.audio.paused && sp.t > 0.5) return this._endSpeech();
      // Map audio progress onto the text's vowel timeline for mouth shape.
      const prog = sp.audio.duration ? sp.audio.currentTime / sp.audio.duration : 0;
      sp.vt = prog * sp.dur;
    } else {
      sp.vt = sp.t;
      if (sp.t > sp.dur) return this._endSpeech();
    }
    const v = sp.visemes.find((x) => sp.vt >= x.start && sp.vt < x.end);
    if (v && v.shape) this.mouthTarget[v.shape] = v.open * level;
  }

  _endSpeech() {
    const done = this.speech?.done;
    this.speech = null;
    done?.();
  }

  // ---- Input ----

  _bindInput() {
    const ndc = (e) => {
      const r = this.canvas.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * 2 - 1, y: -((e.clientY - r.top) / r.height) * 2 + 1 };
    };
    this.canvas.addEventListener('pointermove', (e) => {
      const p = ndc(e);
      this.pointer = { x: p.x * 0.8, y: p.y * 0.5 };
      this.pointerT = this.t;
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.vrm) return;
      const p = ndc(e);
      this.pointer = { x: p.x * 0.8, y: p.y * 0.5 };
      this.pointerT = this.t;
      // Head or body? Compare with the head's position on screen.
      const head = this.bones.head.getWorldPosition(new THREE.Vector3()).project(this.camera);
      const part = Math.abs(p.x - head.x) < 0.35 && p.y > head.y - 0.12 ? 'head' : 'body';
      this.onTouch?.(part);
    });
  }

  _resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}

/** Rough vowel timeline from text: enough for convincing anime lip flaps. */
export function textToVisemes(text) {
  const out = [];
  let t = 0;
  const shapeOf = (c) => {
    if ('aá'.includes(c)) return 'aa';
    if ('iíy'.includes(c)) return 'ih';
    if ('uúw'.includes(c)) return 'ou';
    if ('eé'.includes(c)) return 'ee';
    if ('oó'.includes(c)) return 'oh';
    return null;
  };
  for (const raw of text.toLowerCase()) {
    if (/[.!?…]/.test(raw)) { out.push({ start: t, end: t + 0.28, shape: null }); t += 0.28; continue; }
    if (/[,~]/.test(raw)) { out.push({ start: t, end: t + 0.14, shape: null }); t += 0.14; continue; }
    if (/\s/.test(raw)) { t += 0.03; continue; }
    if (!/[a-zÀ-ɏ]/.test(raw)) continue;
    const shape = shapeOf(raw);
    if (shape) {
      const prev = out.at(-1);
      if (prev && prev.shape === shape && prev.end === t) { prev.end += 0.07; t += 0.07; continue; }
      out.push({ start: t, end: t + 0.09, shape, open: rand(0.65, 1) });
      t += 0.09;
    } else {
      out.push({ start: t, end: t + 0.045, shape: 'ih', open: 0.12 });
      t += 0.045;
    }
  }
  return out;
}
