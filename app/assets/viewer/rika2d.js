// Rika's own 2D art, brought to life Live2D-style.
//
// The sprite is drawn on a dense mesh, and each vertex carries painted
// weights (rika2d/weights.png, made by tools/make_rig_weights.py): how much it
// follows the head, how much hanging hair sways, how far it sticks out toward
// the viewer, and whether it is chest or skirt. Turning the head shifts the
// face more than the hair behind it (parallax), so she turns with depth
// instead of sliding like a sticker. Her six aligned frames give blinks,
// mouth shapes and expressions.
//
// Same public API as Rika3D, so the page and the app can use either.

import { THREE } from './vendor/three-vrm-bundle.js';

const rand = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (cur, target, rate, dt) => lerp(cur, target, 1 - Math.exp(-rate * dt));
function noise1(t, seed) {
  const s = (x) => Math.sin(x * 12.9898 + seed * 78.233) * 43758.5453 % 1;
  const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f);
  return lerp(s(i), s(i + 1), u);
}

const W = 533, H = 1154;              // sprite size in pixels
const NECK = [266, 345];              // head pivot, sprite pixels
const FRAMES = ['base', 'base_blink', 'talk_a', 'talk_b', 'nipah', 'surprised'];

// Each face: which frame holds it, plus a little body attitude.
const FACES = {
  calm:      { frame: 'base',      tilt: 0,     pitch: 0,     yaw: 0 },
  happy:     { frame: 'nipah',     tilt: 0.05,  pitch: -0.02, yaw: 0 },
  curious:   { frame: 'base',      tilt: 0.13,  pitch: 0.02,  yaw: 0.12 },
  surprised: { frame: 'surprised', tilt: 0,     pitch: -0.08, yaw: 0 },
  sad:       { frame: 'base',      tilt: -0.05, pitch: 0.18,  yaw: 0, dim: 0.06 },
  pouty:     { frame: 'base',      tilt: -0.1,  pitch: 0.05,  yaw: -0.35 },
  shy:       { frame: 'nipah',     tilt: 0.1,   pitch: 0.16,  yaw: 0.2, blush: 1 },
  sleepy:    { frame: 'base_blink', tilt: 0.12, pitch: 0.12,  yaw: 0, sleepy: true },
};

const PHASE_TINT = {
  morning: [1, 1, 1],
  sunset: [1.0, 0.88, 0.8],
  night: [0.76, 0.78, 0.95],
};

const FRAMING = {
  close: { top: -0.03, bottom: 0.6 },  // fraction of sprite height shown
  full: { top: -0.06, bottom: 1.02 },
};

const vert = /* glsl */ `
  attribute vec4 rig;           // r head, g hair, b depth, a body
  uniform vec2 neck;            // pivot in sprite pixels
  uniform float yaw, pitch, roll, breath, hairSway, skirtSway, squash;
  uniform vec2 bodyOffset;
  uniform float bodyRoll;
  varying vec2 vUv;
  varying float vDepth;
  void main() {
    vec2 p = position.xy;                      // sprite pixels, y up from feet
    float head = rig.r, hair = rig.g, depth = rig.b, body = rig.a;

    // Breathing: chest rises a touch; skirt swings with weight shifts.
    float chest = body * step(${(H - 560).toFixed(1)}, p.y);
    p.y += chest * breath * 3.0;
    p.x += (p.x - neck.x) * chest * breath * 0.006;
    float skirt = body * (1.0 - step(${(H - 560).toFixed(1)}, p.y));
    p.x += skirt * skirtSway * (${(H - 560).toFixed(1)} - p.y) * 0.02;

    // Head: parallax turn (front moves more than back), nod, tilt.
    vec2 l = p - neck;
    float d = depth - 0.4;
    l.x += yaw * d * 60.0;
    l.x *= 1.0 - abs(yaw) * 0.04 * (1.0 - depth);
    l.y += pitch * d * 45.0 - pitch * 6.0;
    float c = cos(roll), s = sin(roll);
    l = vec2(c * l.x - s * l.y, s * l.x + c * l.y);
    p = mix(p, neck + l, head);

    // Hanging hair: pendulum sway, lagging behind the head.
    p.x += hairSway * hair * 40.0;

    // Whole body: sway around the feet, bounce, squash on landing.
    float cb = cos(bodyRoll), sb = sin(bodyRoll);
    vec2 f = vec2(p.x - ${(W / 2).toFixed(1)}, p.y);
    f = vec2(cb * f.x - sb * f.y, sb * f.x + cb * f.y);
    f.y *= 1.0 - squash;
    f.x *= 1.0 + squash * 0.5;
    p = vec2(f.x + ${(W / 2).toFixed(1)}, f.y) + bodyOffset;

    vUv = uv;
    vDepth = depth;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
  }
`;

const frag = /* glsl */ `
  uniform sampler2D map;
  uniform vec3 tint;
  uniform float blush, dim;
  varying vec2 vUv;
  varying float vDepth;
  void main() {
    vec4 c = texture2D(map, vUv);
    if (c.a < 0.01) discard;
    vec3 col = c.rgb;
    // Shy: warmer cheeks.
    vec2 q = vUv * vec2(${W}.0, ${H}.0);
    float ch = exp(-pow(length((q - vec2(213.0, ${H - 268}.0)) / vec2(26.0, 14.0)), 2.0))
             + exp(-pow(length((q - vec2(322.0, ${H - 268}.0)) / vec2(26.0, 14.0)), 2.0));
    col = mix(col, vec3(1.0, 0.55, 0.6), ch * blush * 0.35);
    col *= tint * (1.0 - dim);
    gl_FragColor = vec4(col, c.a);
    #include <colorspace_fragment>
  }
`;

export class Rika2D {
  static async create(canvas, { base = 'rika2d/' } = {}) {
    const r = new Rika2D(canvas);
    await r.load(base);
    r.start();
    return r;
  }

  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(0, 1, 1, 0, -10, 10);
    this.clock = new THREE.Clock();
    this.t = 0;

    this.face = 'calm'; this.faceSince = 0;
    this.blinkT = -1; this.nextBlink = rand(1.5, 4);
    this.gestures = [];
    this.speech = null;
    this.mouth = 0; this.mouthWide = false;
    this.att = { tilt: 0, pitch: 0, yaw: 0, blush: 0, dim: 0 };
    this.look = { x: 0, y: 0 }; this.lookTarget = { x: 0, y: 0 }; this.nextGlance = rand(2, 5);
    this.pointer = null; this.pointerT = -10;
    this.hair = { x: 0, v: 0 };
    this.prevYaw = 0;
    this.nextIdle = rand(8, 14);
    this.drowsy = false;
    this.framingName = 'close';
    this.view = { ...FRAMING.close };
    this.onTouch = null;

    this._bindInput();
    new ResizeObserver(() => this._resize()).observe(canvas);
  }

  async load(base) {
    const tl = new THREE.TextureLoader();
    const load = (f) => tl.loadAsync(`${base}rika_${f}.png`).then((t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    });
    const textures = await Promise.all(FRAMES.map(load));
    this.tex = Object.fromEntries(FRAMES.map((f, i) => [f, textures[i]]));

    // Read the painted weights into per-vertex attributes.
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i); i.onerror = rej;
      i.src = `${base}weights.png`;
    });
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d');
    cx.drawImage(img, 0, 0);
    const wd = cx.getImageData(0, 0, W, H).data;

    const geo = new THREE.PlaneGeometry(W, H, 56, 120);
    geo.translate(W / 2, H / 2, 0);
    const uv = geo.attributes.uv;
    const rig = new Float32Array(uv.count * 4);
    for (let i = 0; i < uv.count; i++) {
      const px = Math.min(W - 1, Math.round(uv.getX(i) * (W - 1)));
      const py = Math.min(H - 1, Math.round((1 - uv.getY(i)) * (H - 1)));
      const o = (py * W + px) * 4;
      for (let k = 0; k < 4; k++) rig[i * 4 + k] = wd[o + k] / 255;
    }
    geo.setAttribute('rig', new THREE.BufferAttribute(rig, 4));

    this.uniforms = {
      map: { value: this.tex.base },
      neck: { value: new THREE.Vector2(NECK[0], H - NECK[1]) },
      yaw: { value: 0 }, pitch: { value: 0 }, roll: { value: 0 },
      breath: { value: 0 }, hairSway: { value: 0 }, skirtSway: { value: 0 }, squash: { value: 0 },
      bodyOffset: { value: new THREE.Vector2() }, bodyRoll: { value: 0 },
      tint: { value: new THREE.Vector3(1, 1, 1) }, blush: { value: 0 }, dim: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: vert, fragmentShader: frag, transparent: true });
    this.mesh = new THREE.Mesh(geo, mat);

    // Soft contact shadow under her feet.
    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const sx = sc.getContext('2d');
    const g = sx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(20,10,30,0.5)'); g.addColorStop(1, 'rgba(20,10,30,0)');
    sx.fillStyle = g; sx.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(260, 46), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc), transparent: true, depthWrite: false }));
    this.shadow.position.set(W / 2, 22, -1);
    this.scene.add(this.shadow);
    this.scene.add(this.mesh);
    this._resize();
  }

  // ---- Public API (same as Rika3D) ----

  setFace(name) {
    if (!FACES[name]) name = 'calm';
    this.face = name;
    this.faceSince = this.t;
    const g = { happy: 'bounce', surprised: 'flinch', curious: 'tilt' }[name];
    if (g) this.gesture(g);
  }

  gesture(name) {
    const dur = { nod: 0.9, tilt: 1.2, bounce: 0.8, flinch: 0.6, shake: 1.1, wave: 1.6,
      lookAround: 3.4, yawn: 3.0, stretch: 2.6, hum: 4.5, shift: 2.0 }[name];
    if (!dur) return;
    this.gestures = this.gestures.filter((g) => g.name !== name);
    this.gestures.push({ name, t: 0, dur, side: Math.random() < 0.5 ? -1 : 1 });
  }

  setPhase(name) {
    this.phase = name;
    this.uniforms?.tint.value.set(...(PHASE_TINT[name] ?? PHASE_TINT.morning));
  }

  setFraming(name, instant = false) {
    this.framingName = FRAMING[name] ? name : 'close';
    if (instant) this.view = { ...FRAMING[this.framingName] };
  }

  /** Not available for the 2D rig (her look is the art itself). */
  async setModel() { throw new Error('The 2D Rika uses her drawn art, not a model file.'); }

  speak(text, { audio } = {}) {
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
    const vowels = (text.toLowerCase().match(/[aeiouy]/g) ?? []).length;
    const dur = Math.max(0.6, Math.min(8, text.length * 0.06 + vowels * 0.02));
    this.speech = { t: 0, dur, audio, analyser, buf, text: text.toLowerCase(), next: 0 };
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
    if (!this.uniforms) return;
    this.t += dt;
    const t = this.t, U = this.uniforms;
    const F = FACES[this.face];
    const sleepy = F.sleepy || this.drowsy;

    // Framing (camera eases between close-up and full body).
    const fr = FRAMING[this.framingName];
    this.view.top = damp(this.view.top, fr.top, 3, dt);
    this.view.bottom = damp(this.view.bottom, fr.bottom, 3, dt);
    this._fit();

    // Idle actions when left alone.
    this.nextIdle -= dt;
    if (this.speech || this.gestures.length || t - this.pointerT < 3) this.nextIdle = Math.max(this.nextIdle, 4);
    else if (this.nextIdle <= 0) {
      const pool = sleepy ? ['yawn', 'yawn', 'lookAround', 'shift'] : ['lookAround', 'lookAround', 'hum', 'shift', 'stretch', 'yawn'];
      this.gesture(pool[Math.floor(Math.random() * pool.length)]);
      this.nextIdle = rand(9, 22);
    }
    if (this.face !== 'calm' && this.face !== 'sleepy' && !this.speech && t - this.faceSince > 7) this.face = 'calm';

    // Gestures.
    const g = { yaw: 0, pitch: 0, roll: 0, hop: 0, squash: 0, shut: 0, mouth: 0, bodyRoll: 0, bodyX: 0 };
    this.gestures = this.gestures.filter((G) => {
      G.t += dt;
      const p = G.t / G.dur;
      if (p >= 1) return false;
      const env = Math.sin(p * Math.PI);
      const hold = Math.min(1, Math.min(G.t * 2.5, (G.dur - G.t) * 2.5));
      switch (G.name) {
        case 'nod': g.pitch += 0.35 * Math.sin(p * Math.PI * 2) * env; break;
        case 'tilt': g.roll += 0.1 * env; break;
        case 'shake': g.yaw += 0.5 * Math.sin(p * Math.PI * 4) * env; break;
        case 'bounce': case 'wave': {
          const k = G.name === 'wave' ? 2 : 1;
          const ph = (p * k) % 1;
          g.hop += Math.max(0, Math.sin(ph * Math.PI)) * 24 * (1 - p * 0.5);
          g.squash += Math.max(0, -Math.cos(ph * Math.PI * 2)) * 0.025 * (1 - p);
          g.roll += 0.05 * Math.sin(p * Math.PI * 2 * k); break;
        }
        case 'flinch': g.pitch -= 0.25 * env; g.hop += 8 * env; g.bodyRoll += 0.02 * env * G.side; break;
        case 'lookAround': g.yaw += 0.7 * G.side * hold; g.pitch -= 0.08 * hold; break;
        case 'yawn': g.pitch -= 0.3 * env; g.shut = Math.min(1, env * 1.5); g.mouth = env; g.roll += 0.06 * env; break;
        case 'stretch': g.pitch -= 0.35 * hold; g.shut = hold; g.hop += 10 * hold; g.squash -= 0.02 * hold; break;
        case 'hum': g.roll += 0.08 * Math.sin(G.t * 3.2) * env; g.bodyX += 6 * Math.sin(G.t * 3.2) * env; g.shut = env * 0.8; break;
        case 'shift': g.bodyX += 10 * env * G.side; g.bodyRoll += 0.015 * env * G.side; break;
      }
      return true;
    });

    // Where she looks: at you, at your finger, or off to the side.
    this.nextGlance -= dt;
    if (t - this.pointerT < 2.5 && this.pointer) this.lookTarget = { ...this.pointer };
    else if (this.nextGlance <= 0) {
      const away = Math.random() < (sleepy ? 0.5 : 0.3);
      this.lookTarget = away ? { x: rand(-0.7, 0.7), y: rand(-0.3, 0.25) } : { x: rand(-0.08, 0.08), y: rand(-0.05, 0.05) };
      this.nextGlance = away ? rand(1, 2) : rand(2.5, 6);
    }
    this.look.x = damp(this.look.x, this.lookTarget.x, 5, dt);
    this.look.y = damp(this.look.y, this.lookTarget.y, 5, dt);

    for (const k of ['tilt', 'pitch', 'yaw']) this.att[k] = damp(this.att[k], F[k] ?? 0, 4, dt);
    this.att.blush = damp(this.att.blush, F.blush ?? 0, 3, dt);
    this.att.dim = damp(this.att.dim, F.dim ?? 0, 3, dt);

    const breath = Math.sin(t * (sleepy ? 1.2 : 1.7));
    const swayA = (noise1(t * 0.17, 3) - 0.5) * 2;
    const swayB = (noise1(t * 0.13, 4) - 0.5) * 2;
    const drowse = sleepy ? Math.max(0, Math.sin(t * 0.5)) ** 8 * 0.3 : 0;

    const yaw = this.att.yaw + g.yaw + this.look.x * 0.45 + (noise1(t * 0.25, 6) - 0.5) * 0.12;
    const pitch = this.att.pitch + g.pitch - this.look.y * 0.35 + drowse + (noise1(t * 0.3, 5) - 0.5) * 0.06;
    const roll = this.att.tilt + g.roll + swayB * 0.03;
    U.yaw.value = yaw;
    U.pitch.value = pitch;
    U.roll.value = -roll;
    U.breath.value = breath;

    // Hair: a damped spring that lags behind head turns and body sway.
    const yawVel = (yaw - this.prevYaw) / Math.max(dt, 1e-3);
    this.prevYaw = yaw;
    const target = -yaw * 0.25 - swayA * 0.08 - roll * 0.6;
    this.hair.v += ((target - this.hair.x) * 40 - this.hair.v * 6 - yawVel * 0.8) * dt;
    this.hair.x += this.hair.v * dt;
    U.hairSway.value = this.hair.x + Math.sin(t * 1.3) * 0.02;
    U.skirtSway.value = -swayA * 0.05 - this.hair.x * 0.05;

    U.bodyOffset.value.set(swayA * 4 + g.bodyX, g.hop + Math.max(0, breath) * 0.6);
    U.bodyRoll.value = swayB * 0.008 + g.bodyRoll;
    U.squash.value = g.squash;
    U.blush.value = this.att.blush;
    U.dim.value = this.att.dim;
    this.shadow.scale.setScalar(1 - Math.min(0.4, g.hop / 80));
    this.shadow.position.x = W / 2 + swayA * 4 + g.bodyX;

    // Which frame: speech mouth, blink, or the face's own frame.
    this._updateSpeech(dt);
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkT < 0) { this.blinkT = 0; this.nextBlink = Math.random() < 0.2 ? 0.3 : rand(2, 5.5); }
    let blinking = false;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      blinking = this.blinkT < (sleepy ? 0.3 : 0.13);
      if (!blinking) this.blinkT = -1;
    }
    let frame = F.frame;
    if (this.speech && this.mouth > 0.25 && F.frame !== 'nipah') frame = this.mouthWide ? 'talk_b' : 'talk_a';
    else if (!this.speech && g.mouth > 0.35) frame = 'talk_b';
    else if (frame === 'base' && (blinking || g.shut > 0.5)) frame = 'base_blink';
    else if (frame === 'nipah' && this.speech && this.mouth > 0.25) frame = 'talk_b';
    if (this.face === 'sleepy' && !blinking && Math.sin(t * 0.7) > 0.6 && !this.speech) frame = 'base';
    U.map.value = this.tex[frame];
  }

  _updateSpeech(dt) {
    const sp = this.speech;
    if (!sp) { this.mouth = damp(this.mouth, 0, 20, dt); return; }
    sp.t += dt;
    let level;
    if (sp.analyser) {
      sp.analyser.getFloatTimeDomainData(sp.buf);
      let sum = 0;
      for (const v of sp.buf) sum += v * v;
      level = Math.min(1, Math.sqrt(sum / sp.buf.length) * 9);
      if (sp.audio.ended || (sp.audio.paused && sp.t > 0.5)) return this._endSpeech();
    } else {
      if (sp.t > sp.dur) return this._endSpeech();
      // Syllable-like flaps: open, close, sometimes wide, with pauses at commas.
      sp.next -= dt;
      if (sp.next <= 0) {
        const i = Math.floor((sp.t / sp.dur) * sp.text.length);
        const ch = sp.text[i] ?? ' ';
        const pause = /[,.!?…~]/.test(ch);
        sp.open = pause ? 0 : sp.open > 0.5 ? 0 : 1;
        sp.next = pause ? 0.22 : rand(0.08, 0.15);
        if (sp.open) this.mouthWide = /[ao]/.test(ch) || Math.random() < 0.25;
      }
      level = sp.open;
    }
    this.mouth = damp(this.mouth, level, 25, dt);
  }

  _endSpeech() {
    const done = this.speech?.done;
    this.speech = null;
    done?.();
  }

  // ---- Layout & input ----

  _fit() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    // Show the framed slice of her height, centred horizontally.
    // Never crop her sides: on narrow screens show more height instead.
    let top = H * (1 - this.view.top), bottom = H * (1 - this.view.bottom);
    let viewH = top - bottom;
    let viewW = viewH * (w / h);
    const minW = W * (this.framingName === 'close' ? 0.86 : 1.12);
    if (viewW < minW) { viewW = minW; viewH = viewW * (h / w); bottom = top - viewH; }
    const cam = this.camera;
    cam.left = W / 2 - viewW / 2; cam.right = W / 2 + viewW / 2;
    cam.top = top; cam.bottom = bottom;
    cam.updateProjectionMatrix();
  }

  _resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this._fit();
  }

  _bindInput() {
    const toSprite = (e) => {
      const r = this.canvas.getBoundingClientRect();
      const u = (e.clientX - r.left) / r.width, v = (e.clientY - r.top) / r.height;
      const c = this.camera;
      return { x: lerp(c.left, c.right, u), y: H - lerp(c.top, c.bottom, v), nx: u * 2 - 1, ny: -(v * 2 - 1) };
    };
    this.canvas.addEventListener('pointermove', (e) => {
      const p = toSprite(e);
      this.pointer = { x: p.nx * 0.8, y: p.ny * 0.6 };
      this.pointerT = this.t;
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      const p = toSprite(e);
      this.pointer = { x: p.nx * 0.8, y: p.ny * 0.6 };
      this.pointerT = this.t;
      const onHead = p.y < NECK[1] - 20 && Math.abs(p.x - NECK[0]) < 190;
      this.onTouch?.(onHead ? 'head' : 'body');
    });
  }
}
