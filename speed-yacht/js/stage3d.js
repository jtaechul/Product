// 3D 주사위 판 — three.js(그리기) + cannon-es(물리).
// 캔버스는 주사위 판에서 화면 맨 아래까지 덮는다(runway). 주사위는 화면 아래 버튼 근처에서 하나씩 날아올라
// 판 안에 떨어지고, 실제로 굴러 멈춘 윗면을 읽는다.
// 주사위는 화면 밖으로 나갈 수 없다: 화면 가장자리를 따라 보이지 않는 벽이 서 있고(placeScreenWalls),
// 판 안에 한 번 들어온 주사위는 앞쪽 벽에 막혀 다시 나가지 못한다.
// 남긴 주사위는 판 위쪽 '남기는 자리'로 옮겨 둔다.
import * as THREE from '../vendor/three.module.min.js';
import * as CANNON from '../vendor/cannon-es.js';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';
import { woodCanvas, feltCanvas, dieFaceCanvas } from './textures.js?v=21';

const DIE = 1.125, HALF = DIE / 2;
const X_VIEW = 3.8;                 // 판 앞쪽 끝에서 화면 폭에 딱 맞는 좌우 절반 — 좁게 잡을수록 화면에서 주사위가 커진다
const FELT_X = 7, FELT_FAR = -9;    // 천은 화면 밖까지 넉넉히 깐다(좌우·위쪽에 나무 테두리 없음)
const EDGE = 0.975;                 // 주사위가 닿는 화면 좌우 끝(화면 폭의 비율). 이 안에서만 튕긴다
const Z_FAR = -4.0, Z_DIV = -2.45;  // 남기는 자리(판 위쪽 띠)의 앞뒤. 굴리는 자리는 Z_DIV부터 this.zNear까지
const Z_KEEP = (Z_FAR + Z_DIV) / 2;
const Z_PLAY = Z_DIV + 0.45;        // 굴린 주사위가 멈출 수 있는 가장 위쪽(남긴 주사위를 가리지 않게 띄움)
const TILT = 13 * Math.PI / 180;    // 내려다보는 기울기(작을수록 주사위 옆면이 덜 보여 눈을 읽기 쉽다)
const FRAME_T = 0.5, FRAME_H = 0.8;
const SLOT_X = i => (i - 2) * 1.3;

// BoxGeometry 재질 순서(+x,-x,+y,-y,+z,-z)에 놓을 눈. 마주 보는 면의 합은 7
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_NORMALS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(v => new THREE.Vector3(...v));
const UP = new THREE.Vector3(0, 1, 0);

const easeOut = t => 1 - Math.pow(1 - t, 3);
const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const GRAVITY = 42;
const LAUNCH_GAP = 1.6;             // 앞 주사위가 이만큼 날아간 뒤에 다음 것을 던진다 — 겹쳐 출발하면 서로 튕겨 나간다
const LANES = [0, 3, 1, 4, 2];      // 던지는 순서별 좌우 자리(연달아 던지는 둘은 멀리 떨어뜨린다)
const MAX_SPEED = 30;
const CUP_H = 2.8, CUP_R0 = 1.95, CUP_R1 = 2.3; // 주사위 컵: 높이, 바닥·입구 반지름
const G_NEAR = 2;                   // 충돌 묶음: 판 앞쪽 벽(들어온 주사위만 막는다)

/** 금테 그림: 둥근 네모 테두리가 금빛으로 번진다(검은 바탕 위에 더해 그리는 빛) */
function rimCanvas(size = 256) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const side = size / 1.42, o = (size - side) / 2, r = side * 0.15; // 가운데 네모 = 주사위 윗면 크기
  const box = (grow) => { g.beginPath(); g.roundRect(o - grow, o - grow, side + grow * 2, side + grow * 2, r + grow); };
  // 바깥으로 번지는 빛: 윗면 안쪽으로는 번지지 않게 잘라 낸다(눈이 뿌옇게 뜨지 않도록)
  g.save();
  g.beginPath(); g.rect(0, 0, size, size); g.roundRect(o, o, side, side, r); g.clip('evenodd');
  g.shadowColor = 'rgba(255, 190, 70, .95)';
  g.shadowBlur = size * 0.085; g.lineWidth = size * 0.03; g.strokeStyle = 'rgba(255, 196, 84, .55)';
  box(size * 0.012); g.stroke(); g.stroke();
  g.restore();
  // 또렷한 금빛 선
  g.shadowColor = 'rgba(255, 200, 90, .9)'; g.shadowBlur = size * 0.012; g.lineWidth = size * 0.02; g.strokeStyle = '#FFE9AE';
  box(size * 0.006); g.stroke();
  return c;
}

/** 값 v가 위를 향하고 yaw만큼 돌아간 자세 */
function quatFor(value, yaw = 0) {
  const n = FACE_NORMALS[FACE_VALUES.indexOf(value)];
  const q = new THREE.Quaternion().setFromUnitVectors(n, UP);
  return new THREE.Quaternion().setFromAxisAngle(UP, yaw).multiply(q);
}

export class Stage3D {
  /** runway: 판 아래로 캔버스를 얼마나(px) 더 늘릴지 돌려주는 함수 */
  constructor(container, { onImpact, runway, frozen, onSlow, onCup } = {}) {
    this.container = container;
    this.onImpact = onImpact || (() => {});
    this.onCup = onCup || (() => {});   // 컵 연출의 순간들(엎기·들기·쏟기·달그락)을 알린다(소리·진동용)
    this.cupS = null;
    this.onSlow = onSlow || (() => {}); // 슬로 모션이 시작·끝날 때 알림(소리를 바꾸는 데 쓴다)
    this.timeScale = 1; this.timeGoal = 1;                 // 물리 시간 배속(1보다 작으면 슬로 모션)
    this.focusK = 0; this.focusGoal = 0; this.focusRate = 8; // 카메라가 한 점으로 다가간 정도(0~1)
    this.focusZoom = 0.6;                                  // 다가갔을 때 카메라 거리 비율(작을수록 크게 보인다)
    this.focusPoint = new THREE.Vector3(); this.focusAim = new THREE.Vector3();
    this.show = 0; this.showGoal = 0;                      // 야추 무대 조명(0~1): 주변을 어둡게, 금빛 조명을 켠다
    this.runway = runway || (() => 0);
    this.frozen = frozen || (() => false); // true인 동안(가로 화면 안내 중)에는 화면 맞춤을 미룬다
    this.lined = false;               // 점수 적을 때 주사위를 한 줄로 세워 둔 상태인가
    this.spawn = new THREE.Vector3(0, 1.6, 6);
    this.onTap = () => {};
    this.tweens = [];
    this.rolling = null;
    this.running = false;
    this.ripples = []; // 천 위를 퍼져 나가는 빛 고리(야추 연출)
    this.shake = 0;

    const renderer = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'stage-canvas';
    container.appendChild(renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(32, 1.6, 0.1, 100);
    this.tray = new THREE.Group();    // 판(천·테두리). 화면 비율이 바뀌면 깊이를 바꿔 다시 짓는다
    this.scene.add(this.tray);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.42 }));
    ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true;
    this.scene.add(ground);           // 판이 테이블에 드리우는 그림자 (배경은 투명 — 테이블은 페이지 배경)
    this.camera.aspect = (container.clientWidth || 360) / (container.clientHeight || 440);
    this.camera.updateProjectionMatrix();
    this.zNear = Z_FAR + this.idealDepth();
    this.zStop = this.zNear - 0.35;   // 주사위가 멈추는 앞쪽 한계(앞 테두리에 가려지지 않게 살짝 안쪽)
    this.buildLights();
    this.buildTray();
    this.buildPhysics();
    this.buildDice();

    this._aim = new THREE.Vector3(); this._off = new THREE.Vector3(); this._spin = new THREE.Quaternion(); this._ax = new THREE.Vector3(); this._qa = new THREE.Quaternion(); this._qb = new THREE.Quaternion();
    this.ray = new THREE.Raycaster();
    container.addEventListener('pointerdown', e => this.handleTap(e));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
  }

  // ---------- 장면 ----------
  buildLights() {
    const hemi = this.hemi = new THREE.HemisphereLight(0xfff3dc, 0x3b2a1d, 1.15);
    this.scene.add(hemi);
    const sun = this.sun = new THREE.DirectionalLight(0xffedd0, 2.3);
    sun.position.set(-5, 13, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -15, near: 1, far: 50 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03; sun.shadow.radius = 5;
    this.scene.add(sun);
    const fill = new THREE.PointLight(0xffc98a, 14, 30, 2);
    fill.position.set(4, 5, 5);
    this.scene.add(fill);
    // 야추 무대 조명: 평소엔 꺼져 있다. flare는 주사위가 뛰거나 내려찍을 때 번쩍 하고 사그라든다
    const gold = this.gold = new THREE.PointLight(0xffc04a, 0, 34, 1.5);
    gold.position.set(0, 6, 1);
    this.scene.add(gold);
    this.flare = 0;
  }

  /** 지금 화면 비율에 맞는 판 깊이: 폭을 꽉 채운 상태에서 높이도 꽉 차는 가장 깊은 판 */
  idealDepth() {
    let depth = 5.8;
    while (depth < 12 && this.fit(Z_FAR + depth + 0.2).widthLimited) depth += 0.2;
    return depth;
  }

  /** 판 깊이를 바꿔 다시 짓는다(화면을 돌렸다 오거나 주소창 때문에 판 영역 비율이 달라졌을 때) */
  setDepth(depth) {
    this.zNear = Z_FAR + depth;
    this.zStop = this.zNear - 0.35;
    for (const m of [...this.tray.children]) {
      this.tray.remove(m);
      m.geometry.dispose();
      if (m.userData.ownMaterial) { m.material.map?.dispose(); m.material.dispose(); }
    }
    this.buildTray();
    this.nearWall.position.z = this.zStop + 0.5;
  }

  /** 멈춰 있던 주사위가 (바뀐) 판·화면 밖에 놓이지 않게 안으로 들인다 */
  tuckResting() {
    const resting = this.dice.filter(d => d.rest);
    if (!resting.length || this.rolling) return;
    this.spread(resting);
    for (const d of resting) if (!d.kept && !this.lined && d.mesh.visible) d.mesh.position.copy(d.rest.pos);
  }

  buildTray() {
    const tex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const fw = 1536, unit = fw / (FELT_X * 2), fh = Math.round((this.zNear - FELT_FAR) * unit);
    const toPx = (x, z) => [(x + FELT_X) * unit, (z - FELT_FAR) * unit];
    const slots = [0, 1, 2, 3, 4].map(i => [...toPx(SLOT_X(i), Z_KEEP), DIE * 1.12 * unit]);
    const glow = [...toPx(0, (Z_DIV + this.zNear) / 2), X_VIEW * 1.25 * unit];
    const felt = new THREE.Mesh(
      new THREE.PlaneGeometry(FELT_X * 2, this.zNear - FELT_FAR),
      new THREE.MeshStandardMaterial({ map: tex(feltCanvas(fw, fh, { slots, dividerY: toPx(0, Z_DIV)[1], glow, unit })), roughness: 1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.position.set(0, 0, (this.zNear + FELT_FAR) / 2);
    felt.receiveShadow = true;
    felt.userData.ownMaterial = true; // 천 무늬는 깊이마다 새로 그린다(나무 재질은 재사용)
    this.tray.add(felt);

    const woodH = this.woodH ||= new THREE.MeshStandardMaterial({ map: tex(woodCanvas(1024, 96, { horizontal: true, seed: 3, base: '#7A4B2A', dark: '#3A2010', light: '#B07A48' })), roughness: 0.55 });
    const bar = (w, h, d, x, y, z, mat) => {
      const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.09), mat);
      m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
      this.tray.add(m); return m;
    };
    // 나무는 아래쪽 턱 하나뿐: 천이 화면 좌우·위 끝까지 이어진다
    bar(FELT_X * 2, FRAME_H, FRAME_T, 0, FRAME_H / 2, this.zNear + FRAME_T / 2, woodH);
    bar(FELT_X * 2, 0.2, 0.14, 0, 0.1, Z_DIV, woodH); // 남기는 자리 칸막이
  }

  buildPhysics() {
    const world = this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -GRAVITY, 0) });
    world.allowSleep = true;
    world.solver.iterations = 14;
    const mDie = this.mDie = new CANNON.Material('die');
    const mFloor = new CANNON.Material('floor');
    const mWall = new CANNON.Material('wall');
    world.addContactMaterial(new CANNON.ContactMaterial(mDie, mFloor, { friction: 0.42, restitution: 0.3 }));
    world.addContactMaterial(new CANNON.ContactMaterial(mDie, mWall, { friction: 0.2, restitution: 0.55 }));
    world.addContactMaterial(new CANNON.ContactMaterial(mDie, mDie, { friction: 0.25, restitution: 0.4 }));

    const floor = new CANNON.Body({ mass: 0, material: mFloor, shape: new CANNON.Plane() });
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    floor.kind = 'floor';
    world.addBody(floor);
    const wall = (hx, hz, x, z) => {
      const b = new CANNON.Body({ mass: 0, material: mWall, shape: new CANNON.Box(new CANNON.Vec3(hx, 6, hz)) });
      b.position.set(x, 6, z); b.kind = 'wall';
      world.addBody(b); return b;
    };
    wall(FELT_X, 0.5, 0, Z_PLAY - 0.5);
    // 앞쪽 벽: 판 안에 들어온 주사위만 막는다(주사위마다 들어오는 순간 켜짐) → 한 번 들어오면 못 나간다
    this.nearWall = wall(FELT_X, 0.5, 0, this.zStop + 0.5);
    this.nearWall.collisionFilterGroup = G_NEAR;
    // 화면 가장자리 벽 4장(왼쪽·오른쪽·위·아래) + 천장. 자리는 화면 크기가 정해질 때 placeScreenWalls가 잡는다
    this.screenWalls = [0, 1, 2, 3, 4].map(() => {
      const b = new CANNON.Body({ mass: 0, material: mWall, shape: new CANNON.Plane() });
      b.kind = 'wall'; world.addBody(b); return b;
    });
  }

  /**
   * 화면 가장자리 벽을 세운다. 모두 카메라 눈을 지나는 면이라, 주사위가 아무리 높이 튀어도
   * 화면에서는 판 안쪽(좌우·위)과 화면 아래 끝을 넘어가 보이지 않는다.
   */
  placeScreenWalls() {
    const eye = this.camBase, inside = new THREE.Vector3(0, HALF, (Z_PLAY + this.zStop) / 2);
    const set = (body, point, a, b) => { // point를 지나고 a·b 두 방향을 품는 면, 안쪽을 향하게
      const n = new THREE.Vector3().crossVectors(a, b).normalize();
      if (n.dot(inside.clone().sub(point)) < 0) n.negate();
      body.position.set(point.x, point.y, point.z);
      body.quaternion.setFromVectors(new CANNON.Vec3(0, 0, 1), new CANNON.Vec3(n.x, n.y, n.z));
    };
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
    const [left, right, far, bottom, ceil] = this.screenWalls;
    // 좌우 벽 = 화면 좌우 끝. 눈에서 화면 끝으로 나가는 두 시선을 품는 면이라, 화면에서는 곧은 세로줄이다
    for (const [body, sx] of [[left, -EDGE], [right, EDGE]]) {
      this.ray.setFromCamera(new THREE.Vector2(sx, -0.4), this.camera);
      const a = this.ray.ray.direction.clone();
      this.ray.setFromCamera(new THREE.Vector2(sx, 0.6), this.camera);
      set(body, eye, a, this.ray.ray.direction.clone());
      if (sx > 0) this.sideN = new THREE.Vector3().crossVectors(a, this.ray.ray.direction).normalize();
    }
    if (this.sideN.x > 0) this.sideN.negate(); // 오른쪽 벽의 안쪽(왼쪽)을 향하게
    const pf = new THREE.Vector3(0, 0, Z_PLAY - 0.05);
    set(far, pf, X, eye.clone().sub(pf));
    this.ray.setFromCamera(new THREE.Vector2(0, -0.985), this.camera);
    set(bottom, eye, X, this.ray.ray.direction.clone());
    ceil.position.set(0, 6.5, 0);
    ceil.quaternion.setFromEuler(Math.PI / 2, 0, 0);
  }

  /** 깊이 z에 놓인(바닥에 반듯이 누운) 주사위의 중심이 갈 수 있는 좌우 한계 — 화면 끝 벽 안쪽 */
  xMax(z) {
    const n = this.sideN, e = this.camBase, k = n.dot(e);
    let x = Infinity;
    for (const y of [0, DIE]) for (const zc of [z - HALF, z + HALF]) x = Math.min(x, (k - n.y * y - n.z * zc) / n.x);
    return Math.max(0.2, x - HALF - 0.05);
  }

  buildDice() {
    const geo = new RoundedBoxGeometry(DIE, DIE, DIE, 5, DIE * 0.14);
    const mats = FACE_VALUES.map(v => {
      const t = new THREE.CanvasTexture(dieFaceCanvas(v));
      t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.32, metalness: 0.02 });
    });
    for (const m of mats) m.emissive = new THREE.Color(0xffa62b), m.emissiveIntensity = 0;
    // 금테: 알아본 조합(같은 눈·이어지는 눈)의 주사위 윗면에 두르는 금빛 테두리
    const rimMap = new THREE.CanvasTexture(rimCanvas());
    rimMap.colorSpace = THREE.SRGBColorSpace;
    const rimGeo = new THREE.PlaneGeometry(DIE * 1.42, DIE * 1.42);
    this.dice = [];
    for (let i = 0; i < 5; i++) {
      const mesh = new THREE.Mesh(geo, mats.map(m => m.clone())); // 재질은 주사위마다 따로(그림은 함께 쓴다) — 금빛 기운을 주사위별로 준다
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.visible = false;
      mesh.userData.index = i;
      this.scene.add(mesh);
      const body = new CANNON.Body({
        mass: 1, material: this.mDie, shape: new CANNON.Box(new CANNON.Vec3(HALF, HALF, HALF)),
        linearDamping: 0.1, angularDamping: 0.16, allowSleep: true, sleepSpeedLimit: 0.3, sleepTimeLimit: 0.15,
      });
      body.addEventListener('collide', e => {
        const v = Math.abs(e.contact.getImpactVelocityAlongNormal());
        if (v < 1.2) return;
        const kind = e.body.kind || 'die';
        if (kind === 'floor') body.touched = true;
        const R = this.rolling;
        if (R && R.silent && !R.waiting) { R.events.push({ t: R.t, v, kind }); return; }
        this.onImpact(v, kind);
        if (kind === 'floor' && v > 7) this.shake = Math.min(1, this.shake + v / 40);
      });
      const rim = new THREE.Mesh(rimGeo, new THREE.MeshBasicMaterial({ map: rimMap, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      rim.rotation.x = -Math.PI / 2; rim.visible = false; rim.renderOrder = 4;
      this.scene.add(rim);
      this.dice.push({ mesh, body, rim, value: 0, kept: false, slot: -1, rest: null, inWorld: false, mark: 0, markGoal: 0, punchT0: 0 });
    }
  }

  // ---------- 화면 맞춤 ----------
  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h || this.frozen()) return;
    const H = h + Math.max(0, Math.round(this.runway()));
    this.renderer.setSize(w, H, false);
    this.renderer.domElement.style.height = `${H}px`;
    const cam = this.camera;
    cam.clearViewOffset();
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    // 판 영역의 비율이 달라졌으면 판 깊이도 다시 맞춘다(굴리는 중이면 멈춘 뒤에)
    if (this.rolling) this.refit = true;
    else {
      this.refit = false;
      const depth = this.idealDepth();
      if (Math.abs(depth - (this.zNear - Z_FAR)) > 0.39) this.setDepth(depth);
    }
    const f = this.fit(this.zNear);
    cam.position.copy(f.pos); cam.lookAt(f.target); cam.updateMatrixWorld();
    this.camBase = f.pos;
    this.camTarget = f.target;
    // 같은 시점을 유지한 채 그리는 범위만 아래로 늘린다
    cam.setViewOffset(w, h, 0, 0, w, H);
    cam.updateMatrixWorld();
    // 던지는 출발점: 캔버스 아래쪽(버튼 근처)에 해당하는 공중의 한 점 — 화면 아래 끝 벽보다 안쪽
    this.ray.setFromCamera(new THREE.Vector2(0, -0.66), cam);
    const hit = this.ray.ray.intersectPlane(new THREE.Plane(UP, -1.7), new THREE.Vector3());
    this.spawn.set(0, 1.7, clamp(hit ? hit.z : this.zNear + 2, this.zNear + 1.6, this.zNear + 12));
    this.placeScreenWalls();
    this.tuckResting();
    this.render();
  }

  /** 앞 끝이 zNear인 판 전체가 화면에 들어오는 가장 가까운 카메라 자리. widthLimited: 폭이 먼저 꽉 찼는가 */
  fit(zNear) {
    const cam = this.camera, bx = X_VIEW, z0 = Z_FAR - 0.12, z1 = zNear + FRAME_T;
    const target = new THREE.Vector3(0, 0, (z0 + z1) / 2 + 0.1);
    const dir = new THREE.Vector3(0, Math.cos(TILT), Math.sin(TILT));
    const pts = [];
    for (const x of [-bx, bx]) for (const y of [0, FRAME_H]) pts.push(new THREE.Vector3(x, y, z1)); // 아래쪽 나무 턱
    for (const x of [-bx, bx]) pts.push(new THREE.Vector3(x, 0, z0));                               // 남기는 자리 위 끝
    for (const x of [-X_VIEW + 0.5, X_VIEW - 0.5]) pts.push(new THREE.Vector3(x, DIE + 0.1, Z_KEEP - HALF - 0.1)); // 남긴 주사위 윗면까지
    const pos = new THREE.Vector3();
    let mx = 0, my = 0;
    for (let d = 6; d < 90; d += 0.2) {
      cam.position.copy(target).addScaledVector(dir, d);
      cam.lookAt(target); cam.updateMatrixWorld();
      mx = 0; my = 0;
      for (const c of pts) { const p = c.clone().project(cam); mx = Math.max(mx, Math.abs(p.x)); my = Math.max(my, Math.abs(p.y)); }
      if (mx <= 0.985 && my <= 0.975) break;
    }
    pos.copy(cam.position);
    return { pos, target, widthLimited: mx / 0.985 >= my / 0.975 };
  }

  // ---------- 루프 ----------
  start() { if (!this.running) { this.running = true; this.last = performance.now(); requestAnimationFrame(t => this.frame(t)); } }
  frame(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    // 연출 값들은 목표를 향해 부드럽게 따라간다
    const ease = (v, goal, rate) => (Math.abs(goal - v) < 0.002 ? goal : v + (goal - v) * (1 - Math.exp(-dt * rate)));
    this.timeScale = ease(this.timeScale, this.timeGoal, 9);
    this.focusK = ease(this.focusK, this.focusGoal, this.focusRate);
    this.show = ease(this.show, this.showGoal, 6);
    this.flare = this.flare < 0.01 ? 0 : this.flare * Math.pow(0.012, dt);
    this.focusPoint.lerp(this.focusAim, 1 - Math.exp(-dt * 12));
    if (this.tumbling) this.stepTumble(dt);
    if (this.cupS) this.stepCup(dt);
    if (this.rolling) this.playRoll(dt * this.timeScale);
    this.tweens = this.tweens.filter(tw => !tw(now));
    if (this.ripples.length) this.ripples = this.ripples.filter(r => {
      const k = (now - r.t0) / r.ms;
      if (k < 0) return true;
      if (k >= 1) { this.scene.remove(r.m); r.m.material.dispose(); return false; }
      r.m.scale.setScalar(Math.max(0.001, r.r * (1 - Math.pow(1 - k, 3))));
      r.m.material.opacity = r.opacity * (1 - k) * Math.min(1, k * 12);
      return true;
    });
    this.shake *= Math.pow(0.002, dt);
    if (this.shake < 0.01) this.shake = 0;
    let marking = false;
    for (const d of this.dice) {
      d.mark = ease(d.mark, d.markGoal, 11);
      if (d.punchT0) { // 점수를 보탤 때 한 번 톡 커졌다 돌아온다
        const k = (now - d.punchT0) / 210;
        if (k >= 1) { d.punchT0 = 0; d.mesh.scale.setScalar(1); } else d.mesh.scale.setScalar(1 + 0.17 * Math.sin(Math.PI * k));
      }
      if (d.mark !== d.markGoal || d.punchT0) marking = true;
    }
    this.render();
    const moving = marking || this.ripples.length || this.timeScale !== this.timeGoal || this.focusK !== this.focusGoal || this.show !== this.showGoal || this.flare > 0;
    if (this.rolling || this.tumbling || this.cupS || this.tweens.length || this.shake || moving) requestAnimationFrame(t => this.frame(t));
    else this.running = false;
  }
  render() {
    if (!this.camBase) return;
    const s = this.shake * 0.12, k = this.focusK, cam = this.camera;
    cam.position.copy(this.camBase);
    if (k > 0) { // 한 점으로 다가가기: 보는 곳을 그 점으로 옮기고, 같은 각도로 거리를 줄인다
      const aim = this._aim.copy(this.camTarget).lerp(this.focusPoint, k);
      const dist = this._off.copy(this.camBase).sub(this.camTarget).multiplyScalar(1 - (1 - this.focusZoom) * k);
      cam.position.copy(aim).add(dist);
      cam.position.x += rand(-s, s); cam.position.z += rand(-s, s);
      cam.lookAt(aim);
    } else {
      cam.position.x += rand(-s, s); cam.position.z += rand(-s, s);
      cam.lookAt(this.camTarget);
    }
    // 야추 무대 조명
    const sh = this.show, fl = this.flare;
    this.hemi.intensity = 1.15 * (1 - 0.6 * sh);
    this.sun.intensity = 2.3 * (1 - 0.45 * sh);
    this.gold.intensity = 55 * sh + 260 * fl;
    const glow = 0.1 * sh + 0.5 * fl;
    for (const d of this.dice) {
      const e = glow + 0.035 * d.mark, m = d.mesh, rim = d.rim; // 금테를 두른 주사위는 아주 살짝만 따뜻하게(눈이 흐려지지 않을 만큼)
      for (const mat of m.material) mat.emissiveIntensity = e;
      rim.visible = d.mark > 0.01 && m.visible;
      if (!rim.visible) continue;
      // 윗면 바로 위에, 주사위가 돌아앉은 방향 그대로 얹는다(주사위는 정사각형이라 옆면 축 아무거나 하나면 된다)
      const ax = this._ax.set(1, 0, 0).applyQuaternion(m.quaternion);
      if (Math.abs(ax.y) > 0.7) ax.set(0, 0, 1).applyQuaternion(m.quaternion);
      rim.position.set(m.position.x, m.position.y + HALF * m.scale.x + 0.012, m.position.z);
      rim.rotation.z = Math.atan2(-ax.z, ax.x);
      rim.scale.setScalar(m.scale.x);
      rim.material.opacity = d.mark;
    }
    this.renderer.render(this.scene, cam);
  }

  /** 카메라를 한 점으로 다가가게 한다. point가 null이면 원래 자리로. zoom: 거리 비율, rate: 따라가는 빠르기 */
  setFocus(point, zoom = 0.6, rate = 8) {
    this.focusRate = rate;
    if (point) {
      this.focusAim.copy(point);
      if (this.focusK === 0 && this.focusGoal === 0) this.focusPoint.copy(point);
      this.focusZoom = zoom; this.focusGoal = 1;
    } else this.focusGoal = 0;
    this.start();
  }
  setSlow(scale) { this.timeGoal = scale; this.start(); }

  // ---------- 던지기 전 흔들기 ----------
  /**
   * 던지기 전: 굴릴 주사위(indices)가 판 위에서 진짜로 굴러다닌다(폰을 흔드는 동안·버튼을 꾹 누르는 동안 계속 불린다).
   * k: 세기 0~1, ax·az: 폰이 움직인 반대쪽으로 주사위가 쏠리는 가속도. 판에 주사위가 없으면(첫 굴림) 아래에서 던져 넣는다.
   * 그만둘 때는 tumbleStop(), 던질 때는 roll() — roll 은 굴러다니던 그 자리에서 이어서 던진다.
   */
  tumble(indices, k = 0, ax = 0, az = 0) {
    if (this.rolling) return;
    let T = this.tumbling;
    if (!T) {
      const ids = indices.filter(i => this.dice[i] && !this.dice[i].kept);
      if (!ids.length) return;
      T = this.tumbling = { ids, k: 0, ax: 0, az: 0, t: 0, fed: 0, queue: [], sent: 0 };
      for (const i of ids) {
        const d = this.dice[i], b = d.body, m = d.mesh;
        d.tw = (d.tw || 0) + 1; // 걸려 있던 움직임은 그만둔다
        if (d.inWorld) { this.world.removeBody(b); d.inWorld = false; }
        d.markGoal = 0; d.punchT0 = 0; m.scale.setScalar(1);
        b.touched = false;
        if (d.rest && m.visible) { // 판에 놓여 있던 주사위: 그 자리에서 튀어 오르며 시작한다
          b.position.set(m.position.x, Math.max(HALF, m.position.y), m.position.z);
          b.quaternion.set(m.quaternion.x, m.quaternion.y, m.quaternion.z, m.quaternion.w);
          b.velocity.set(rand(-2, 2), rand(4, 6), rand(-2, 2));
          b.angularVelocity.set(rand(-9, 9), rand(-5, 5), rand(-9, 9));
          b.collisionFilterMask = -1; b.wakeUp();
          this.world.addBody(b); d.inWorld = true;
          d.launched = true; d.entered = true; d.since = 0;
        } else { m.visible = false; d.launched = false; d.entered = false; T.queue.push(i); }
      }
    }
    T.k = clamp(k, 0, 1); T.ax = ax; T.az = az; T.fed = performance.now();
    this.start();
  }

  /** 흔들던 것을 던지지 않고 그만둔다: 놓여 있던 주사위는 제자리로 돌아가고, 던져 넣었던 것은 사라진다 */
  tumbleStop() {
    const T = this.tumbling;
    if (!T || this.rolling) return;
    this.tumbling = null;
    for (const i of T.ids) {
      const d = this.dice[i];
      if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; }
      if (d.rest) this.tween(d, { pos: d.rest.pos, quat: d.rest.quat, ms: 200, ease: easeOut });
      else d.mesh.visible = false;
    }
  }

  /** 아래(버튼 근처)에서 판 안으로 주사위 하나를 가볍게 던져 넣는다(흔들기를 시작했는데 판이 비어 있을 때) */
  tumbleIn(d, n, t) {
    const b = d.body, lane = (LANES[n % 5] - 2) / 2;
    const x0 = this.spawn.x + lane * 1.5 + rand(-0.1, 0.1), y0 = this.spawn.y + rand(0, 0.5), z0 = this.spawn.z - rand(0, 0.4);
    const zt = this.zStop - rand(1.3, 3), xt = lane * (this.xMax(zt) - 0.9) + rand(-0.4, 0.4), T = 0.38;
    b.position.set(x0, y0, z0);
    b.quaternion.setFromEuler(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3));
    b.velocity.set((xt - x0) / T, (HALF - y0 + 0.5 * GRAVITY * T * T) / T, (zt - z0) / T);
    b.angularVelocity.set(rand(-20, 20), rand(-10, 10), rand(-20, 20));
    b.collisionFilterMask = -1 & ~G_NEAR;
    b.wakeUp();
    this.world.addBody(b); d.inWorld = true;
    d.launched = true; d.entered = false; d.since = t;
  }

  /** 판 안으로 들어왔는지 살피고(들어오면 앞쪽 벽이 켜진다), 판 앞에 걸린 주사위는 한 번 더 튕겨 넣는다 */
  admit(d, t) {
    const b = d.body, z = b.position.z, age = t - d.since;
    if (z < this.zStop - HALF - 0.25 || (age > 0.5 && z < this.zStop + 0.15)) { d.entered = true; b.collisionFilterMask = -1; b.wakeUp(); }
    else if (age > 0.9) {
      d.since = t; b.wakeUp();
      b.velocity.set(clamp(-b.position.x, -2, 2), 7.5, -clamp((b.position.z - this.zStop + 2) / 0.6, 5, 14));
      b.angularVelocity.set(rand(-10, 10), rand(-6, 6), rand(-10, 10));
    }
  }

  /** 흔드는 동안의 한 걸음: 진짜 물리로 굴리면서, 흔드는 쪽으로 쏠리고 바닥에 닿으면 다시 튀어 오른다 */
  stepTumble(dt) {
    const T = this.tumbling;
    T.t += dt;
    while (T.queue.length && T.t >= T.sent * 0.07) this.tumbleIn(this.dice[T.queue.shift()], T.sent++, T.t);
    const fresh = performance.now() - T.fed < 150; // 흔든 값이 끊기면 쏠림은 멈춘다(튀는 것은 이어진다)
    this.world.step(1 / 120, dt, 8);
    for (const i of T.ids) {
      const d = this.dice[i], b = d.body, v = b.velocity;
      if (!d.launched) continue;
      if (!d.entered) this.admit(d, T.t);
      else {
        if (fresh) { v.x += T.ax * dt; v.z += T.az * dt; b.wakeUp(); }
        const low = b.position.y < HALF + 0.22 && Math.abs(v.y) < 2;
        if (low && Math.random() < dt * (8 + 10 * T.k)) { // 바닥에서 다시 튀어 오른다 — 셀수록 자주, 높이, 멀리
          b.wakeUp();
          v.y = rand(4, 6) + 7 * T.k;
          v.x += rand(-1, 1) * (4 + 7 * T.k); v.z += rand(-1, 1) * (4 + 7 * T.k);
          const w = 8 + 16 * T.k;
          b.angularVelocity.set(b.angularVelocity.x + rand(-w, w), b.angularVelocity.y + rand(-w, w) * 0.5, b.angularVelocity.z + rand(-w, w));
        }
      }
      const sp = v.length();
      if (sp > MAX_SPEED) v.scale(MAX_SPEED / sp, v);
      d.mesh.visible = true;
      d.mesh.position.set(b.position.x, b.position.y, b.position.z);
      d.mesh.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);
    }
  }

  /**
   * 흔들던 주사위를 그 자리에서 던진다(눈이 정해진 뒤에 불린다). 세기 R.k 만큼 마지막으로 한 번 튀겨 올리고,
   * 거기서부터 끝까지 미리 굴려 본 뒤 재생한다. 겉면은 튀어 오르는 순간에 맞춰 돌린다(가장 정신없이 도는 때라 눈에 띄지 않는다).
   */
  tossFromTumble(R, values) {
    const T = this.tumbling, k = R.k == null ? 0.4 : R.k;
    this.tumbling = null;
    while (T.queue.length) this.tumbleIn(this.dice[T.queue.shift()], T.sent++, 0);
    for (const i of R.ids) {
      const d = this.dice[i], b = d.body, v = b.velocity;
      d.value = 0; d.rest = null; d.since = 0; b.touched = false;
      b.wakeUp();
      if (d.entered && b.position.y < HALF + 0.3 && Math.abs(v.y) < 2.5) {
        // 바닥에 있던 주사위만, 흔들 때와 같은 크기로 한 번 더 구른다(새로 던지는 것처럼 보이지 않게). 떠 있던 것은 그대로 떨어져 멈춘다
        v.x = v.x * 0.6 + rand(-1, 1) * (1.5 + 2 * k);
        v.z = v.z * 0.6 + rand(-1, 1) * (1.5 + 2 * k);
        v.y = rand(3.6, 4.6) + 2 * k;
        const w = 9 + 8 * k;
        b.angularVelocity.set(rand(-w, w), rand(-w, w) * 0.5, rand(-w, w));
      }
    }
    R.waiting = false; R.next = R.ids.length; R.lastLaunch = 0;
    for (let n = 0; n < 900 && !R.done; n++) this.stepRoll(1 / 60);
    if (!R.done) this.settle(R);
    for (const i of R.ids) {
      const d = this.dice[i];
      d.fix = new THREE.Quaternion(); d.fixTo = null; d.phys = d.value; d.restBase = d.rest.quat.clone();
    }
    this.applyValues(R, values);
    R.silent = false;
    if (R.kick > 0) this.shake = Math.min(1, this.shake + R.kick);
    this.start();
  }

  setShow(on) { this.showGoal = on ? 1 : 0; this.start(); }

  /** 천 위에서 한 점을 중심으로 퍼져 나가는 가는 빛 고리. 판에 붙어 있어 원근이 맞고 주사위 뒤로 지나간다 */
  ripple(at, { r = 6, ms = 800, delay = 0, opacity = 0.85, color = 0xffd98a } = {}) {
    this.rippleGeo ??= new THREE.RingGeometry(0.972, 1, 128);
    this.renderer.localClippingEnabled = true;
    // 천이 끝나는 곳(앞쪽 나무 턱, 위쪽 끝)에서 잘라 낸다 — 빛 고리가 판 밖 버튼 자리까지 번지지 않게
    const clip = [new THREE.Plane(new THREE.Vector3(0, 0, -1), this.zNear), new THREE.Plane(new THREE.Vector3(0, 0, 1), -FELT_FAR)];
    const m = new THREE.Mesh(this.rippleGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, clippingPlanes: clip }));
    m.rotation.x = -Math.PI / 2; m.position.set(at.x, 0.03, at.z); m.scale.setScalar(0.001); m.renderOrder = 3;
    this.scene.add(m);
    this.ripples.push({ m, t0: performance.now() + delay, ms, r, opacity });
    this.start();
  }

  /** 판 위의 한 점이 화면(브라우저 창)에서 어디인지 */
  screenOf(v) {
    const r = this.renderer.domElement.getBoundingClientRect(), p = v.clone().project(this.camera);
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }

  tween(die, { pos, quat, scale, ms = 320, arc = 0, ease = easeInOut, spin = 0 }) {
    const m = die.mesh, t0 = performance.now();
    const id = (die.tw = (die.tw || 0) + 1); // 같은 주사위에 새 움직임이 걸리면 이전 것은 그만둔다
    const p0 = m.position.clone(), q0 = m.quaternion.clone(), s0 = m.scale.x;
    return new Promise(res => {
      this.tweens.push(now => {
        if (die.tw !== id) { res(); return true; }
        const t = Math.min(1, (now - t0) / ms), k = ease(t);
        if (pos) { m.position.lerpVectors(p0, pos, k); m.position.y += Math.sin(Math.PI * t) * arc; }
        if (quat) m.quaternion.slerpQuaternions(q0, quat, k);
        if (spin) m.quaternion.premultiply(this._spin.setFromAxisAngle(UP, spin * (t >= 1 ? 0 : k))); // 제자리에서 팽이처럼 한 바퀴
        if (scale != null) m.scale.setScalar(s0 + (scale - s0) * k);
        if (t >= 1) { res(); return true; }
        return false;
      });
      this.start();
    });
  }


  // ---------- 주사위 컵 ----------
  // 굴릴 주사위를 컵에 담아 흔들다가, 엎었다 들거나(slam) 판에 쏟는다(pour).
  // 눈(서버가 정한다)은 컵이 덮고 있거나 흔드는 동안 도착하므로, 주사위가 보일 때는 이미 눈이 정해져 있다 → 나중에 겉면을 고칠 일이 없다.
  buildCup() {
    if (this.cupG) return this.cupG;
    const g = this.cupG = new THREE.Group();
    // 장식 없는 검정 컵. 짙은 판 위에서도 윤곽이 보이도록 겉은 살짝 윤이 나고, 입구·바닥 테만 조금 밝다
    const black = new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.42, metalness: 0.15 });
    const inside = new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 1, side: THREE.BackSide });
    const edge = new THREE.MeshStandardMaterial({ color: 0x3a3a40, roughness: 0.35, metalness: 0.3 });
    const add = (geo, mat, y = 0, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
    add(new THREE.CylinderGeometry(CUP_R1, CUP_R0, CUP_H, 56, 1, true), black);                // 바깥 벽(입구가 +y)
    add(new THREE.CylinderGeometry(CUP_R1 - 0.07, CUP_R0 - 0.07, CUP_H, 56, 1, true), inside); // 안쪽 벽
    add(new THREE.CircleGeometry(CUP_R0, 56), black.clone(), -CUP_H / 2, Math.PI / 2);         // 바닥(바깥)
    add(new THREE.CircleGeometry(CUP_R0 - 0.07, 56), new THREE.MeshStandardMaterial({ color: 0x0b0b0d, roughness: 1 }), -CUP_H / 2 + 0.05, -Math.PI / 2); // 바닥(안)
    add(new THREE.TorusGeometry(CUP_R1, 0.07, 10, 56), edge, CUP_H / 2, Math.PI / 2);          // 입구 테
    add(new THREE.TorusGeometry(CUP_R0, 0.05, 10, 56), edge.clone(), -CUP_H / 2, Math.PI / 2); // 바닥 모서리
    this.cupHit = [g.children[0], g.children[2], g.children[4]]; // 겹침 판정에 쓰는 겉면: 바깥 벽·바닥·입구 테
    g.visible = false;
    this.scene.add(g);
    return g;
  }
  /** 컵의 자리들. rx: 눕힌 각도(-90°쯤이면 입구가 판 위쪽을 본다, -180°면 엎어 놓은 것) */
  cupPoses() {
    const D = Math.PI / 180, cz = clamp((Z_PLAY + this.zStop) / 2 + 0.3, Z_PLAY + HALF + 1.35, this.zStop - HALF - 1.35);
    return {
      // 컵은 늘 입구를 판 쪽 아래로 숙이고 있다(안이 들여다보이지 않게). 화면 아래(플레이어 쪽)에서 들어오고 그쪽으로 빠르게 치운다
      out: { x: 0, y: 3.4, z: this.zNear + 7, rx: -108 * D },
      hand: { x: 0, y: 3.2, z: this.zStop - 0.5, rx: -116 * D },
      pour: { x: 0, y: 3.6, z: this.zStop - 0.9, rx: -140 * D },
      slam: { x: 0, y: CUP_H / 2, z: cz, rx: -180 * D },
      lift: { x: 0, y: CUP_H / 2 + 2.6, z: this.zNear + 7, rx: -162 * D }, // 테두리가 주사위 위를 넉넉히 지나가는 높이·각도
      cz,
    };
  }
  cupSet(a, b = a, k = 0, { arc = 0, dx = 0, dy = 0, dz = 0, rz = 0, drx = 0 } = {}) {
    const g = this.cupG;
    g.position.set(a.x + (b.x - a.x) * k + dx, a.y + (b.y - a.y) * k + Math.sin(Math.PI * k) * arc + dy, a.z + (b.z - a.z) * k + dz);
    g.rotation.set(a.rx + (b.rx - a.rx) * k + drx, 0, rz);
  }
  /** 컵을 꺼내 굴릴 주사위를 담는다(이미 꺼냈으면 세기만 바꾼다) */
  cupBegin(indices, k = 0) {
    let C = this.cupS;
    if (C && !C.leaving) { C.k = clamp(k, 0, 1); C.live = Math.max(C.live, C.t + 0.8); return C; }
    this.buildCup();
    const ids = indices.filter(i => this.dice[i] && !this.dice[i].kept), P = this.cupPoses();
    C = this.cupS = { ids, k: clamp(k, 0, 1), phase: 'in', t: 0, pt: 0, P, R: null, mode: null, values: null, failed: false, rel: 0, tick: 0, seed: rand(0, 9), had: [], live: 0.8 };
    this.lined = false;
    for (const i of ids) { // 판에 놓여 있던 주사위는 컵 쪽으로 쓸려 들어간다
      const d = this.dice[i];
      d.markGoal = 0; d.punchT0 = 0;
      if (!d.mesh.visible || !d.rest) { d.mesh.visible = false; continue; }
      C.had.push(i);
      const done = this.tween(d, { pos: new THREE.Vector3(P.hand.x + rand(-0.5, 0.5), 1.4, P.hand.z - 0.6), scale: 0.55, ms: 130, arc: 0.5, ease: easeOut });
      const id = d.tw; // 그사이 다른 움직임이 걸리면(컵 아래에 놓이는 등) 숨기지 않는다
      done.then(() => { if (d.tw === id && this.cupS === C && !C.cancelled) { d.mesh.visible = false; d.mesh.scale.setScalar(1); } });
    }
    this.cupG.visible = true; this.cupG.scale.setScalar(1);
    this.cupSet(P.out);
    this.start();
    return C;
  }
  /** 굴리기 전(꾹 누르는 동안·폰을 흔드는 동안): 컵을 들고 흔든다 */
  cupHold(indices, k = 0) {
    if (this.rolling) return;
    this.cupBegin(indices, k);
  }
  /** 곧 굴림이 이어받는다: 그때까지(서버에서 기록 판 확인을 기다리는 동안) 컵을 들고 있는다 */
  cupWait(sec = 9) { const C = this.cupS; if (C && !C.leaving) C.live = Math.max(C.live, C.t + sec); }
  /** 굴리지 않고 그만둔다: 주사위는 제자리로, 컵은 치운다 */
  cupCancel() {
    const C = this.cupS;
    if (!C || C.R || C.leaving) return;
    C.cancelled = true;
    for (const i of C.had) {
      const d = this.dice[i];
      d.mesh.visible = true;
      this.tween(d, { pos: d.rest.pos, quat: d.rest.quat, scale: 1, ms: 200, ease: easeOut });
    }
    this.cupLeave(C, C.P.hand);
  }
  cupLeave(C, from, delay = 0) { C.leaving = true; C.phase = 'away'; C.pt = -delay; C.from = from; }
  /**
   * 컵으로 굴린다. mode 'slam': 판에 엎었다가 들어 올린다 / 'pour': 흔들다가 판에 쏟는다.
   * values: 눈 5개(또는 그 Promise). 받지 못하면 null 로 resolve 하고 컵을 치운다.
   */
  cupRoll(indices, { mode = 'slam', values = null, k = 0, drama = false } = {}) {
    if (this.rolling) return this.rolling.promise;
    const C = this.cupBegin(indices, k);
    let resolve;
    const promise = new Promise(r => (resolve = r));
    const R = this.rolling = { ids: C.ids.slice(), cup: true, power: 1, spin: 1, k: clamp(k, 0, 1), rate: 1, next: C.ids.length, t: 0, calm: 0, slow: 0, resolve, promise, drama, slowed: false,
      silent: true, waiting: true, frames: [], events: [], touchT: -1, done: false, pt: 0, ei: 0, lastLaunch: 0 };
    C.R = R; C.mode = mode; C.rel = C.t; C.drama = drama;
    Promise.resolve(values).then(v => v, () => null).then(v => { if (this.cupS === C) { if (Array.isArray(v)) C.values = v; else C.failed = true; } });
    this.start();
    return promise;
  }
  cupFail(C) {
    const R = C.R;
    for (const i of C.ids) { const d = this.dice[i]; d.mesh.visible = false; d.mesh.scale.setScalar(1); }
    this.rolling = null; C.R = null;
    this.cupLeave(C, { x: this.cupG.position.x, y: this.cupG.position.y, z: this.cupG.position.z, rx: this.cupG.rotation.x });
    R.resolve(null);
  }
  stepCup(dt) {
    const C = this.cupS, P = C.P, R = C.R;
    C.t += dt; C.pt += dt;
    const next = ph => { C.phase = ph; C.pt = 0; };
    // 안전장치: 컵은 누르는 동안·흔드는 동안에만 들고 있는다. 굴림도 없이 그 신호가 끊기면 스스로 치운다(끝없이 흔들리지 않게)
    if (!R && !C.leaving && (C.phase === 'in' || C.phase === 'shake') && C.t > C.live) { this.cupCancel(); this.onCup('lost', 0); }
    if (C.phase === 'in') {
      const u = clamp(C.pt / 0.14, 0, 1);
      this.cupSet(P.out, P.hand, easeOut(u));
      if (u >= 1) {
        if (!C.cancelled) for (const i of C.had) { const d = this.dice[i]; d.tw = (d.tw || 0) + 1; d.mesh.visible = false; d.mesh.scale.setScalar(1); } // 컵에 담긴 주사위는 여기서부터 보이지 않는다
        next('shake');
      }
    } else if (C.phase === 'shake') {
      // 손에 들고 흔든다: 세게 흔들수록 크게·빠르게
      const a = 0.1 + 0.2 * C.k, w = 34 + 22 * C.k, t = C.t + C.seed;
      this.cupSet(P.hand, P.hand, 0, { dx: Math.sin(t * w) * a, dy: Math.abs(Math.sin(t * w * 0.5 + 1)) * a * 1.4, dz: Math.cos(t * w * 0.83) * a * 0.7, rz: Math.sin(t * w + 0.6) * (0.07 + 0.1 * C.k), drx: Math.sin(t * w * 0.9) * 0.05 });
      if (R && (C.tick -= dt) <= 0) { C.tick = 0.085 - 0.03 * C.k; this.onCup('rattle', C.k); } // 손을 뗀 뒤에도 눈이 올 때까지 달그락거린다
      if (!R) return;
      if (C.failed) return this.cupFail(C);
      if (C.mode === 'slam') { if (C.pt >= 0.08) next('flip'); }   // 엎는 것은 눈을 기다리지 않는다(덮어 둔 채 기다리면 된다)
      else if (C.values && C.t - C.rel >= 0.22 && C.pt >= 0.1) next('tip');
    } else if (C.phase === 'flip') {
      const u = clamp(C.pt / 0.2, 0, 1);
      this.cupSet(P.hand, P.slam, u * u, { arc: 0.5 });
      if (u >= 1) { this.shake = Math.min(1, this.shake + 0.42); this.onCup('slam', C.k); next('cover'); }
    } else if (C.phase === 'cover') {
      const sq = clamp(C.pt / 0.14, 0, 1);
      this.cupSet(P.slam);
      this.cupG.scale.set(1 + 0.03 * (1 - sq), 1 - 0.05 * (1 - sq), 1 + 0.03 * (1 - sq)); // 내려찍힌 순간 살짝 눌렸다 돌아온다
      if (C.failed) { this.cupG.scale.setScalar(1); return this.cupFail(C); }
      if (!C.values || C.pt < (C.drama ? 0.75 : 0.2)) return;
      this.cupG.scale.setScalar(1);
      this.cupPlace(C);
      this.onCup('lift', C.k);
      if (C.drama) this.setFocus(new THREE.Vector3(0, HALF, P.cz), 0.7, 3);
      next('lift');
    } else if (C.phase === 'lift') {
      // 위로 살짝 든 다음 화면 아래로 빠르게 치운다(야추가 걸린 굴림은 천천히 든다). 컵은 끝까지 또렷하다
      const rise = C.drama ? 0.95 : 0.12, slide = 0.2, dur = rise + slide, u = clamp(C.pt / dur, 0, 1);
      const up = clamp(C.pt / rise, 0, 1), side = clamp((C.pt - rise * 0.8) / (dur - rise * 0.8), 0, 1), g = this.cupG;
      g.position.set(P.slam.x, P.slam.y + (P.lift.y - P.slam.y) * (C.drama ? up * up * (3 - 2 * up) : easeOut(up)), P.slam.z + (P.lift.z - P.slam.z) * side * side);
      g.rotation.set(P.slam.rx + (P.lift.rx - P.slam.rx) * side, 0, 0);
      if (R && (side >= 0.45 || u >= 1)) { // 주사위가 다 드러났다: 굴림은 여기서 끝(컵은 마저 치운다)
        this.rolling = null; C.R = null;
        C.leaving = true; // 이 컵은 끝났다: 치우는 찰나에 다시 굴리면 새 컵으로 처음부터 시작한다(끝난 컵을 이어 쓰면 새 눈이 아니라 지난 눈이 그대로 남는다)
        if (this.refit) setTimeout(() => this.resize(), 250);
        R.resolve(this.values());
      }
      if (u >= 1) this.cupDone(C);
    } else if (C.phase === 'tip') {
      const u = clamp(C.pt / 0.15, 0, 1);
      this.cupSet(P.hand, P.pour, u * u);
      if (u >= 1) { this.cupPour(C); this.cupLeave(C, P.pour, 0.34); } // 주사위가 다 쏟아져 나온 뒤에 치운다
    } else if (C.phase === 'away') {
      if (C.pt < 0) return;
      const u = clamp(C.pt / 0.2, 0, 1);
      this.cupSet(C.from, P.out, u * u);
      if (u >= 1) this.cupDone(C);
    }
  }
  cupDone(C) {
    if (this.cupS === C) this.cupS = null;
    this.cupG.visible = false; this.cupG.scale.setScalar(1);
  }
  /** 엎어 둔 컵 아래에 주사위를 놓는다(눈은 이미 정해졌다). 누르기 쉽게 서로 띄워서 둥글게 */
  cupPlace(C) {
    const n = C.ids.length, r = [0, 0, 0.72, 0.85, 1.02, 1.22][n] || 0, a0 = rand(0, 6.3), P = C.P;
    const order = [...C.ids].sort(() => Math.random() - 0.5);
    order.forEach((i, j) => {
      const d = this.dice[i], a = a0 + j * 2 * Math.PI / n;
      d.tw = (d.tw || 0) + 1;
      if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; }
      d.value = C.values[i]; d.kept = false; d.slot = -1; d.mark = 0; d.markGoal = 0;
      d.rest = { pos: new THREE.Vector3(Math.cos(a) * r + rand(-0.05, 0.05), HALF, P.cz + Math.sin(a) * r + rand(-0.05, 0.05)), quat: quatFor(d.value, rand(-0.5, 0.5)) };
      // 모서리가 컵 안쪽 벽(주사위 윗면 높이에서의 반지름)을 넘으면 그만큼 안쪽으로 당긴다: 엎어 둔 컵을 주사위가 뚫고 나오지 않게
      const lim = CUP_R1 - 0.07 - (CUP_R1 - CUP_R0) * (2 * HALF / CUP_H) - 0.08;
      let far = 0;
      for (let c = 0; c < 8; c++) { this._off.set(c & 1 ? HALF : -HALF, c & 2 ? HALF : -HALF, c & 4 ? HALF : -HALF).applyQuaternion(d.rest.quat).add(d.rest.pos); far = Math.max(far, Math.hypot(this._off.x, this._off.z - P.cz)); }
      if (far > lim) { const dx = d.rest.pos.x, dz = d.rest.pos.z - P.cz, len = Math.hypot(dx, dz) || 1, pull = far - lim; d.rest.pos.x -= dx / len * pull; d.rest.pos.z -= dz / len * pull; }
      d.mesh.position.copy(d.rest.pos); d.mesh.quaternion.copy(d.rest.quat);
      d.mesh.scale.setScalar(1); d.mesh.visible = true;
    });
  }
  /** 주사위가 컵 안(벽·바닥 안쪽, 입구 안쪽)에 있는가. 안에 있는 동안은 그리지 않는다 — 컵을 뚫고 보이는 일이 없게 */
  inCup(pos) {
    const g = this.cupG;
    if (!g || !g.visible) return false;
    const l = g.worldToLocal(this._off.copy(pos)), r = CUP_R0 + (CUP_R1 - CUP_R0) * clamp((l.y + CUP_H / 2) / CUP_H, 0, 1);
    return l.y < CUP_H / 2 - 0.1 && l.y > -CUP_H / 2 - 0.8 && Math.hypot(l.x, l.z) < r + 0.8;
  }
  /**
   * 쏟아져 나오는 주사위가 아직 컵에 걸려 있는가: 컵 안에 있거나, 화면에서 볼 때 컵 위에 조금이라도 겹쳐 그려질 자리.
   * 그런 동안은 그리지 않는다 — 주사위가 컵을 가리는 모습이 한 프레임도 나오지 않게.
   */
  cupCovers(d) { // 0: 화면에서 컵과 완전히 떨어져 있다 / 1: 컵 뒤(아래)에 있어 컵이 가린다 — 정상 / 2: 컵 안이거나 컵을 가리며 그려진다 — 숨긴다
    const g = this.cupG;
    if (!g || !g.visible) return 0;
    g.updateMatrixWorld(true);
    if (this.inCup(d.mesh.position)) return 2;
    const cam = this.camera.position, h = HALF * d.mesh.scale.x * 1.04, P = this._cp || (this._cp = new THREE.Vector3()), D = this._cd || (this._cd = new THREE.Vector3());
    let near = 0;
    for (let c = 0; c < 15; c++) { // 모서리 8개 + 중심 + 여섯 면의 가운데
      if (c < 8) P.set(c & 1 ? h : -h, c & 2 ? h : -h, c & 4 ? h : -h);
      else if (c === 8) P.set(0, 0, 0);
      else { const a = (c - 9) >> 1, v = (c - 9) & 1 ? h : -h; P.set(a === 0 ? v : 0, a === 1 ? v : 0, a === 2 ? v : 0); }
      P.applyQuaternion(d.mesh.quaternion).add(d.mesh.position);
      const dist = D.copy(P).sub(cam).length();
      this.ray.set(cam, D.multiplyScalar(1 / dist));
      const hit = this.ray.intersectObjects(this.cupHit, false)[0];
      if (!hit) continue;
      if (hit.distance > dist) return 2; // 그 점 뒤로 컵이 있다 = 주사위가 컵 앞에 그려진다
      near++;
    }
    return near ? 1 : 0;
  }
  /** 쏟는 차례가 된 주사위를 컵 입구에서 내보낸다: 먼저 셋이 나란히, 이어서 나머지가 뒤따라 나온다(겹쳐 출발하지 않게) */
  cupLaunchDue(R) {
    const S = R.spawn, k = R.k, n = R.ids.length;
    while (R.next < n && R.t >= (R.next < 3 ? 0 : 0.16)) {
      const j = R.next++, d = this.dice[R.ids[j]], b = d.body;
      const lane = n === 1 ? 0 : n === 2 ? [-0.5, 0.5][j] : [-1, 1, 0, -0.5, 0.5][j]; // 입구 안에서의 좌우 자리
      const x0 = S.x + lane * 1.3, y0 = S.y + rand(-0.08, 0.08), z0 = S.z + rand(-0.1, 0.1);
      // 살살 쏟으면 컵 앞에 조금만 구르고, 세게 쏟으면 멀리 흩어져 많이 튄다. 어느 쪽이든 낮게 깔려 나가 컵 테두리 아래로 빠져나간다
      const dist = rand(2.9, 3.8) * (1 - k) + rand(Math.min(4.4, S.far - 0.3), S.far) * k;
      const zt = z0 - dist, xm = this.xMax(zt) - 0.6;
      const xt = clamp(x0 * (1.1 + 0.5 * k) + rand(-0.5, 0.5) + k * rand(-1.5, 1.5), -xm, xm);
      const T = (0.4 * (1 - k) + 0.3 * k) * rand(0.94, 1.06), sp = 0.45 * (1 - k) + 2.1 * k;
      b.position.set(x0, y0, z0);
      b.quaternion.setFromEuler(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3));
      b.velocity.set((xt - x0) / T, (HALF - y0 + 0.5 * GRAVITY * T * T) / T, (zt - z0) / T);
      b.angularVelocity.set(rand(-22, 22) * sp, rand(-12, 12) * sp, rand(-22, 22) * sp);
      b.collisionFilterMask = -1; b.touched = false; b.wakeUp();
      this.world.addBody(b); d.inWorld = true;
      d.launched = true; d.entered = true; d.since = R.t; d.from = b.position.clone(); R.lastLaunch = R.t;
    }
  }
  /** 컵을 기울여 주사위를 판에 쏟는다. 눈을 이미 알고 있으므로 겉면은 처음부터 맞춰 둔 채로 진짜 물리 그대로 굴린다 */
  cupPour(C) {
    const R = C.R, k = R.k, g = this.cupG, n = R.ids.length;
    const ax = new THREE.Vector3(0, 1, 0).applyEuler(g.rotation);  // 컵 바닥 → 입구 방향
    const rad = new THREE.Vector3(0, 0, 1).applyEuler(g.rotation); // 입구 면에서 위쪽(판 쪽) 테두리 방향
    // 출발 자리: 입구 한가운데보다 아래쪽(판에 가까운 쪽) — 위쪽 테두리와 넉넉히 떨어져 있어 컵을 뚫지 않는다
    const S = g.position.clone().addScaledVector(ax, CUP_H / 2 - 0.15).addScaledVector(rad, -0.95);
    R.spawn = { x: S.x, y: Math.max(HALF + 0.6, S.y), z: S.z, far: Math.max(3.4, S.z - (Z_PLAY + HALF + 0.5)) };
    R.ids = [...R.ids].sort(() => Math.random() - 0.5);
    for (const i of R.ids) {
      const d = this.dice[i];
      d.tw = (d.tw || 0) + 1;
      if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; }
      d.mesh.visible = false; d.mesh.scale.setScalar(1); d.value = 0; d.rest = null; d.mark = 0; d.markGoal = 0; d.punchT0 = 0;
      d.launched = false; d.entered = false; d.body.touched = false; d.out = false;
    }
    R.waiting = false; R.next = 0; R.t = 0; R.lastLaunch = 0;
    this.cupLaunchDue(R);
    for (let s = 0; s < 900 && !R.done; s++) this.stepRoll(1 / 60); // 끝까지 미리 굴려 본다
    if (!R.done) this.settle(R);
    for (const i of R.ids) {
      const d = this.dice[i];
      d.fix = new THREE.Quaternion(); d.fixTo = null; d.phys = d.value; d.restBase = d.rest.quat.clone();
      d.mesh.visible = false;
    }
    this.applyValues(R, C.values); // 아직 아무것도 보이지 않는 때라 겉면은 그 자리에서 맞춰진다(나중에 고치지 않는다)
    C.R = null;
    R.silent = false;
    this.onCup('pour', k);
    if (k > 0.4) this.shake = Math.min(1, this.shake + 0.5 * k);
  }

  // ---------- 굴리기 ----------
  /** indices 번 주사위를 던진다. 다 멈추면 5개 값 배열로 resolve */
  /**
   * values 를 주면(길이 5, 굴리는 주사위 자리만 쓴다) 그 눈이 나오도록 굴린다. 눈은 서버가 정한다.
   * 방법: 물리 굴림을 화면·소리 없이 먼저 끝까지 돌려 어느 면이 위로 오는지 알아낸 뒤, 그 면에 원하는 눈이 오도록
   * 주사위 겉면만 미리 돌려 두고(fix), 기록해 둔 움직임을 그대로 재생한다. 구르는 모습은 진짜 물리 그대로다.
   */
  roll(indices, power = 1, { drama = false, values = null, spin = 1, kick = 0, throwK = null } = {}) {
    if (this.rolling) return this.rolling.promise;
    const T = this.tumbling;
    const live = !!T && indices.length === T.ids.length && indices.every(i => T.ids.includes(i));
    if (T && !live) { // 굴릴 주사위가 달라졌다: 흔들던 것은 접고 처음부터 던진다
      this.tumbling = null;
      for (const i of T.ids) { const d = this.dice[i]; if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; } }
    }
    this.lined = false;
    if (live) { // 흔들던 주사위: 눈이 올 때까지 계속 굴러다니다가, 오면 그 자리에서 마지막으로 던진다
      let resolve;
      const promise = new Promise(r => (resolve = r));
      const R = this.rolling = { ids: T.ids.slice(), power, spin, k: throwK, kick, rate: 1, next: T.ids.length, t: 0, calm: 0, slow: 0, resolve, promise, drama, slowed: false,
        silent: true, waiting: true, live: true, frames: [], events: [], touchT: -1, done: false, pt: 0, ei: 0, lastLaunch: 0 };
      T.k = Math.max(T.k, 0.3 + 0.5 * (throwK || 0));
      Promise.resolve(values).then(v => v, () => null).then(v => {
        if (this.rolling !== R) return;
        if (Array.isArray(v)) this.tossFromTumble(R, v); else this.cancelRoll(R);
      });
      this.start();
      return promise;
    }
    const order = [...indices].sort(() => Math.random() - 0.5);
    order.forEach(i => {
      const d = this.dice[i];
      if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; }
      d.mesh.visible = false; d.value = 0; d.rest = null; d.entered = false; d.launched = false; d.body.touched = false;
      d.markGoal = 0; d.mark = 0; d.punchT0 = 0; // 다시 굴리는 주사위의 금테는 끈다(남긴 것은 그대로)
    });
    let resolve;
    const promise = new Promise(r => (resolve = r));
    const R = this.rolling = { ids: order, power, spin, k: throwK, rate: 1, next: 0, t: 0, calm: 0, slow: 0, resolve, promise, drama, slowed: false,
      silent: true, frames: [], events: [], touchT: -1, done: false, pt: 0, ei: 0 };
    this.launchDue();
    for (let k = 0; k < 900 && !R.done; k++) this.stepRoll(1 / 60); // 미리 굴려 보기(최대 15초 분량)
    if (!R.done) this.settle(R);
    for (const i of order) {
      const d = this.dice[i];
      d.fix = new THREE.Quaternion(); d.fixTo = null; d.phys = d.value; d.restBase = d.rest.quat.clone();
      d.mesh.visible = false;
    }
    // 눈(values)은 서버에서 온다. 기다리지 않고 바로 굴리기 시작하고, 눈이 도착하면 굴러가는 도중에 겉면을 맞춘다.
    if (values && typeof values.then === 'function') {
      R.pending = true;
      values.then(v => v, () => null).then(v => { if (this.rolling === R) { if (Array.isArray(v)) this.applyValues(R, v); else this.cancelRoll(R); } });
    } else if (values) this.applyValues(R, values);
    R.silent = false;
    if (kick > 0) this.shake = Math.min(1, this.shake + kick); // 세게 던지면 판이 살짝 울린다
    this.start();
    return promise;
  }

  /** 물리로 위에 온 면(d.phys) 자리에 정해진 눈이 보이도록 겉면을 돌린다. 이미 보이는 주사위는 짧게 돌려 맞춘다 */
  applyValues(R, values) {
    R.pending = false;
    const f = R.frames[Math.min(R.frames.length - 1, Math.max(0, Math.floor(R.pt * 60 - 1)))];
    R.ids.forEach((i, n) => {
      const d = this.dice[i];
      const want = values[i] >= 1 && values[i] <= 6 ? values[i] : d.phys;
      const to = new THREE.Quaternion().setFromUnitVectors(FACE_NORMALS[FACE_VALUES.indexOf(want)], FACE_NORMALS[FACE_VALUES.indexOf(d.phys)]);
      d.value = want;
      d.rest.quat.copy(d.restBase).multiply(to);
      if ((R.pt > 0 || R.live) && f && f[n]) { d.fixFrom = d.fix.clone(); d.fixTo = to; d.fixK = 0; } // 이미 날아가는 중(흔들다 던진 것은 처음부터 보인다)
      else d.fix.copy(to);
    });
  }

  /** 눈을 받지 못했다(서버 끊김): 굴리던 주사위를 치우고 굴림을 없던 일로 한다 */
  cancelRoll(R) {
    this.tumbling = null;
    for (const i of R.ids) { const d = this.dice[i]; d.mesh.visible = false; if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; } }
    this.rolling = null;
    if (R.slowed) { this.timeGoal = 1; this.onSlow(false); }
    R.resolve(null);
  }

  /** 미리 굴려 둔 움직임을 시간에 맞춰 보여 준다 */
  playRoll(dt) {
    const R = this.rolling;
    if (!R || R.silent) return;
    const rdt = dt; // 겉면 맞추기는 재생 속도와 상관없이 제 시간에 끝낸다
    // 재생 속도는 한 줄기 곡선으로만 바뀐다(빨라졌다 느려졌다 하지 않게): 목표 속도를 정하고 부드럽게 따라간다
    let goal = 1;
    if (R.drama && R.touchT >= 0) { // 야추가 걸린 굴림: 바닥에 닿기 조금 전부터 서서히 느려져 끝까지 느리게 간다
      const u = clamp((R.pt - (R.touchT - 0.3)) / 0.36, 0, 1);
      goal = 1 - 0.56 * (u * u * (3 - 2 * u));
    }
    if (R.pending) { // 눈이 아직 안 왔다: 그대로 굴리다가, 끝자락(야추 굴림은 닿기 직전)에서만 부드럽게 기다린다
      const stop = R.drama && R.touchT >= 0 ? Math.max(0.05, R.touchT - 0.05) : R.total * 0.62;
      goal *= clamp((stop - R.pt) / 0.25, 0, 1);
      R.rate += (goal - R.rate) * (1 - Math.exp(-dt * (goal < R.rate ? 30 : 7)));
      R.pt = Math.min(R.pt + dt * R.rate, stop);
    } else {
      R.rate += (goal - R.rate) * (1 - Math.exp(-dt * 7));
      R.pt += dt * R.rate;
    }
    for (const id of R.ids) { // 도착한 눈에 맞춰 겉면을 돌리는 중
      const d = this.dice[id];
      if (!d.fixTo) continue;
      d.fixK = Math.min(1, d.fixK + rdt / 0.16);
      d.fix.copy(d.fixFrom).slerp(d.fixTo, d.fixK);
      if (d.fixK >= 1) d.fixTo = null;
    }
    const x = Math.min(R.frames.length - 1, R.pt * 60 - 1), f0 = Math.max(0, Math.floor(x)), f1 = Math.min(R.frames.length - 1, f0 + 1), k = clamp(x - f0, 0, 1);
    const A = R.frames[f0], B = R.frames[f1];
    R.ids.forEach((id, n) => {
      const d = this.dice[id], a = A && A[n], b = (B && B[n]) || a;
      if (!a) return;
      d.mesh.visible = true; d.mesh.scale.setScalar(1);
      d.mesh.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
      this._qa.set(a[3], a[4], a[5], a[6]); this._qb.set(b[3], b[4], b[5], b[6]);
      d.mesh.quaternion.copy(this._qa).slerp(this._qb, k).multiply(d.fix);
      if (R.cup && !d.out) { const c = this.cupCovers(d); if (c === 2) d.mesh.visible = false; else if (!c) d.out = true; } // 컵 안이거나 컵 위로 겹쳐 그려질 자리면 그리지 않는다. 컵과 완전히 떨어지면 더 따지지 않는다
    });
    while (R.ei < R.events.length && R.events[R.ei].t <= R.pt) {
      const e = R.events[R.ei++];
      this.onImpact(e.v, e.kind);
      if (e.kind === 'floor' && e.v > 7) this.shake = Math.min(1, this.shake + e.v / 40);
    }
    // 마지막 한 개에 야추가 걸린 굴림: 바닥에 처음 닿는 순간부터 슬로 모션 + 그 주사위를 따라가며 다가간다
    if (R.drama) {
      const d = this.dice[R.ids[0]];
      if (!R.slowed && R.touchT >= 0 && R.pt >= R.touchT - 0.3) { R.slowed = true; this.onSlow(true); } // 속도는 위 곡선이 맡는다
      if (R.slowed) this.setFocus(d.mesh.position, 0.66, 3.2);
    }
    if (R.pt < R.total || R.pending || R.ids.some(id => this.dice[id].fixTo)) return;
    // 확정: 비스듬하거나 다른 주사위에 올라탄 것은 그 면이 위로 오도록 눕혀 제자리에 놓는다
    const active = R.ids.map(i => this.dice[i]);
    this.lastSlide = 0;                 // 멈춘 자리에서 정리된 자리까지의 거리(점검용)
    this.lastRollTime = R.total;        // 굴리기 시작부터 확정까지 걸린 시간(점검용)
    for (const d of active) {
      this.lastSlide = Math.max(this.lastSlide, d.mesh.position.distanceTo(d.rest.pos));
      this.tween(d, { pos: d.rest.pos, quat: d.rest.quat, ms: d.tilted ? 240 : 150, ease: d.tilted ? easeInOut : easeOut });
    }
    this.rolling = null;
    if (R.slowed) { this.timeGoal = 1; this.onSlow(false); } // 줌은 결과를 본 쪽(game.js)이 푼다
    if (this.refit) setTimeout(() => this.resize(), 250);
    R.resolve(this.values());
  }

  /** 차례가 된 주사위를 하나씩 던진다. 출발: 화면 아래(버튼 근처) → 도착: 판 안 */
  launchDue() {
    const R = this.rolling;
    if (R.cup) return this.cupLaunchDue(R);
    while (R.next < R.ids.length) {
      const prev = R.next ? this.dice[R.ids[R.next - 1]] : null;
      if (prev && prev.body.position.distanceTo(prev.from) < LAUNCH_GAP && R.t - prev.since < (R.k == null ? 0.3 : 0.17)) break;
      const k = R.next++, d = this.dice[R.ids[k]], b = d.body;
      const lane = R.ids.length === 1 ? rand(-0.5, 0.5) : (LANES[k] - 2) / 2; // -1 ~ 1
      const x0 = this.spawn.x + lane * 1.5 + rand(-0.1, 0.1), y0 = this.spawn.y + rand(0, 0.5), z0 = this.spawn.z - rand(0, 0.4);
      // 세기(R.k 0~1)가 정해진 굴림: 살살이면 가까이에 천천히 떨어져 조금만 구르고, 세면 멀리 빠르게 날아가 많이 튄다
      const soft = R.k == null ? null : 1 - R.k;
      const far = Math.max(3.4, this.zStop - Z_PLAY - 0.7);
      const zt = this.zStop - (soft == null ? rand(1.6, 3.6) : rand(0.9, 1.7) * soft + rand(Math.min(3, far - 0.4), far) * R.k);
      // 세게 던질수록 좌우로도 흩어져 서로 부딪친다
      const xt = clamp(lane * (this.xMax(zt) - 0.9) + rand(-0.4, 0.4) + (R.k || 0) * rand(-1.6, 1.6), -(this.xMax(zt) - 0.6), this.xMax(zt) - 0.6);
      const T = (soft == null ? clamp((z0 - zt) / (17 * R.power), 0.32, 0.62) : 0.5 * soft + 0.3 * R.k) * rand(0.94, 1.06);
      const spin = soft == null ? R.spin : 0.25 * soft + 2.2 * R.k;
      b.position.set(x0, y0, z0);
      b.quaternion.setFromEuler(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3));
      b.velocity.set((xt - x0) / T, (HALF - y0 + 0.5 * GRAVITY * T * T) / T, (zt - z0) / T);
      b.angularVelocity.set(rand(-22, 22) * spin, rand(-12, 12) * spin, rand(-22, 22) * spin);
      b.collisionFilterMask = -1 & ~G_NEAR; // 판에 들어올 때까지는 앞쪽 벽을 그냥 지난다
      b.wakeUp();
      this.world.addBody(b); d.inWorld = true;
      d.launched = true; d.since = R.t; d.from = b.position.clone(); R.lastLaunch = R.t;
    }
  }

  stepRoll(dt) {
    const R = this.rolling;
    R.t += dt;
    this.launchDue();
    this.world.step(1 / 120, dt, 8);
    const active = R.ids.map(i => this.dice[i]);
    for (const d of active) {
      if (!d.launched) continue;
      const b = d.body, v = b.velocity, sp = v.length();
      if (sp > MAX_SPEED) v.scale(MAX_SPEED / sp, v); // 겹쳐서 터지듯 튀는 일을 막는다
      if (!d.entered) this.admit(d, R.t);
    }
    // 이 순간의 자리·자세를 적어 둔다(재생용). 아직 던지지 않은 주사위는 null
    R.frames.push(active.map(d => (d.launched ? [d.body.position.x, d.body.position.y, d.body.position.z, d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w] : null)));
    if (R.drama && R.touchT < 0 && active[0].entered && active[0].body.touched) R.touchT = R.t; // 야추가 걸린 주사위가 바닥에 처음 닿은 때
    if (R.next < R.ids.length || R.t - R.lastLaunch < 0.55) return;
    if (R.t - R.lastLaunch < 3.2 && active.some(d => !d.entered)) return; // 아직 판 밖에 있는 주사위가 있으면 기다린다

    // 다 멈췄는가. 완전히 멈추지 않았어도, 서로 기대거나 걸쳐서 미적거리기만 하면 기다리지 않고 바로 정리한다
    const speeds = active.map(d => [d.body.velocity.lengthSquared(), d.body.angularVelocity.lengthSquared()]);
    const still = active.every((d, i) => d.body.sleepState === CANNON.Body.SLEEPING || (speeds[i][0] < 0.03 && speeds[i][1] < 0.06));
    const slow = speeds.every(([v, w]) => v < 0.5 && w < 1.6);
    R.calm = still ? R.calm + dt : 0;
    R.slow = slow ? R.slow + dt : 0;
    const waited = R.t - R.lastLaunch, flying = speeds.some(([v]) => v > 9);
    if (R.calm < 0.1 && R.slow < 0.28 && waited < (flying ? 2.6 : 2.0)) return;

    this.settle(R);
  }

  /** 미리 굴려 보기의 끝: 윗면을 읽고, 정리될 자리(rest)를 정한다. 화면은 건드리지 않는다 */
  settle(R) {
    const active = R.ids.map(i => this.dice[i]);
    for (const d of active) {
      const top = this.topFace(d);
      // 모서리로 서서 두 면이 거의 똑같이 위를 볼 때는 둘 중 하나로 공평하게 넘어간다
      const pick = top.align - top.next.align < 0.08 && Math.random() < 0.5 ? top.next : top;
      d.value = pick.value;
      d.tilted = pick.align < 0.985 || d.body.position.y > HALF + 0.12;
      const q = new THREE.Quaternion(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
      const lay = new THREE.Quaternion().setFromUnitVectors(pick.normal, UP); // 그 면이 위로 오는 가장 짧은 회전
      d.rest = { pos: new THREE.Vector3(d.body.position.x, HALF, d.body.position.z), quat: lay.multiply(q) };
      this.world.removeBody(d.body); d.inWorld = false;
    }
    this.spread(active);
    R.done = true; R.total = R.t;
  }

  /** 멈춘 주사위끼리 겹치거나 포개졌으면 서로 밀어 떼어 놓는다 (누르기 쉽게) */
  spread(active) {
    const GAP = DIE * 1.24, pts = active.map(d => d.rest.pos);
    const box = p => { p.z = clamp(p.z, Z_PLAY + HALF, this.zStop - HALF); const xm = this.xMax(p.z); p.x = clamp(p.x, -xm, xm); };
    pts.forEach(box);
    for (let n = 0; n < 24; n++) {
      let moved = false;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
        let dx = pts[j].x - pts[i].x, dz = pts[j].z - pts[i].z, dist = Math.hypot(dx, dz);
        if (dist >= GAP) continue;
        if (dist < 0.001) { dx = rand(-1, 1); dz = rand(-1, 1); dist = Math.hypot(dx, dz); }
        const push = (GAP - dist) / 2 + 0.01;
        pts[i].x -= dx / dist * push; pts[i].z -= dz / dist * push;
        pts[j].x += dx / dist * push; pts[j].z += dz / dist * push;
        box(pts[i]); box(pts[j]);
        moved = true;
      }
      if (!moved) break;
    }
  }

  /** 지금 가장 위를 보는 면. align: 수직과 얼마나 맞는지(1이면 반듯), next: 그다음으로 위를 보는 면 */
  topFace(d) {
    const q = new THREE.Quaternion(d.body.quaternion.x, d.body.quaternion.y, d.body.quaternion.z, d.body.quaternion.w);
    const faces = FACE_NORMALS.map((n, k) => { const normal = n.clone().applyQuaternion(q); return { value: FACE_VALUES[k], align: normal.y, normal }; })
      .sort((a, b) => b.align - a.align);
    return { ...faces[0], next: faces[1] };
  }

  values() { return this.dice.map(d => d.value); }

  // ---------- 남기기 ----------
  setKept(i, kept) {
    const d = this.dice[i];
    if (d.kept === kept || !d.value) return;
    d.kept = kept;
    if (kept) {
      const used = new Set(this.dice.filter(x => x.kept && x !== d).map(x => x.slot));
      d.slot = [0, 1, 2, 3, 4].find(s => !used.has(s));
      this.tween(d, { pos: new THREE.Vector3(SLOT_X(d.slot), HALF, Z_KEEP), quat: quatFor(d.value, 0), ms: 300, arc: 1.3 });
    } else {
      d.slot = -1;
      d.rest.pos.copy(this.freeSpot(d)); // 예전에 멈췄던 자리에 다른 주사위가 와 있으면 가까운 빈자리로
      this.tween(d, { pos: d.rest.pos, quat: d.rest.quat, ms: 300, arc: 1.3 });
    }
  }

  /**
   * 남겼던 주사위를 판으로 내려놓을 자리. 원래 멈췄던 자리가 비어 있으면 그대로,
   * 그사이 다시 굴린 주사위가 차지했으면 판 안에서 가장 가까운 빈자리를 찾는다(겹쳐서 파묻혀 보이지 않게).
   */
  freeSpot(d) {
    const GAP = DIE * 1.24, p0 = d.rest.pos;
    const others = this.dice.filter(o => o !== d && o.value && !o.kept && o.rest).map(o => o.rest.pos);
    const room = (x, z) => Math.min(Infinity, ...others.map(o => Math.hypot(o.x - x, o.z - z)));
    const z0 = Z_PLAY + HALF, z1 = this.zStop - HALF;
    const cz = clamp(p0.z, z0, z1), cx = clamp(p0.x, -this.xMax(cz), this.xMax(cz));
    if (room(cx, cz) >= GAP) return new THREE.Vector3(cx, HALF, cz);
    let best = null, bestD = Infinity, roomiest = null, most = -1;
    for (let z = z0; z <= z1 + 1e-6; z += 0.15) {
      const xm = this.xMax(z);
      for (let x = -xm; x <= xm + 1e-6; x += 0.15) {
        const r = room(x, z), dist = Math.hypot(x - cx, z - cz);
        if (r >= GAP && dist < bestD) { bestD = dist; best = [x, z]; }
        if (r > most) { most = r; roomiest = [x, z]; }
      }
    }
    const [x, z] = best ?? roomiest ?? [cx, cz]; // 꽉 차서 빈자리가 없으면 가장 덜 겹치는 곳
    return new THREE.Vector3(x, HALF, z);
  }

  /** 점수 적을 때: 주사위 5개를 판 위쪽 띠에 눈 순서대로 한 줄로 세운다. false면 제자리로 */
  lineUp(on) {
    if (this.lined === on) return;
    this.lined = on;
    const shown = this.dice.filter(d => d.value);
    if (on) {
      [...shown].sort((a, b) => a.value - b.value || a.mesh.userData.index - b.mesh.userData.index)
        .forEach((d, k) => this.tween(d, { pos: new THREE.Vector3(SLOT_X(k), HALF, Z_KEEP), quat: quatFor(d.value, 0), ms: 360, arc: 1.2 }));
    } else {
      for (const d of shown) {
        if (d.kept) this.tween(d, { pos: new THREE.Vector3(SLOT_X(d.slot), HALF, Z_KEEP), quat: quatFor(d.value, 0), ms: 320, arc: 0.8 });
        else if (d.rest) this.tween(d, { pos: d.rest.pos, quat: d.rest.quat, ms: 320, arc: 1.2 });
      }
    }
  }

  /**
   * 야추 축하 안무. 주사위 5개가 가운데 한 줄로 모이고 → 하나씩 튀어 오르고(카메라가 따라감) → 움츠렸다가
   * 다 같이 높이 뛰어 내려찍는다. cb.onHop(k, 그 주사위의 화면 좌표를 돌려주는 함수) · cb.onWind() · cb.onSlam(화면 좌표)를 제때 부른다.
   */
  async celebrate(cb = {}) {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    const dice = this.dice.filter(d => d.value).sort((a, b) => a.mesh.position.x - b.mesh.position.x);
    const zc = clamp(1.2, Z_PLAY + 1.6, this.zStop - 1.6), GAPX = DIE * 1.2;
    const home = k => new THREE.Vector3((k - (dice.length - 1) / 2) * GAPX, HALF, zc);
    const center = new THREE.Vector3(0, HALF, zc);
    this.staged = true;
    this.setShow(true);
    this.setFocus(center, 0.86, 5);
    await Promise.all(dice.map((d, k) => wait(k * 50).then(() => this.tween(d, { pos: home(k), quat: quatFor(d.value, 0), ms: 360, arc: 1.5 }))));
    // 하나씩: 카메라가 왼쪽부터 훑으며 다가가고, 주사위는 한 바퀴 돌며 튀어 오른다
    for (let k = 0; k < dice.length; k++) {
      const d = dice[k], p = home(k);
      this.setFocus(p, 0.5, 11);
      this.flare = Math.max(this.flare, 0.35 + k * 0.08);
      cb.onHop?.(k, () => this.screenOf(d.mesh.position));
      this.tween(d, { pos: p, quat: quatFor(d.value, 0), ms: 300, arc: 1.5 + k * 0.12, spin: Math.PI * 2, ease: easeOut });
      this.ripple(p, { r: 1.7 + k * 0.15, ms: 620, delay: 290, opacity: 0.7 });
      await wait(k === dice.length - 1 ? 330 : 170);
    }
    // 움츠리기 → 다 같이 도약
    this.setFocus(center, 0.72, 7);
    cb.onWind?.();
    await Promise.all(dice.map(d => this.tween(d, { scale: 0.84, ms: 150 })));
    this.setFocus(null, 0.6, 3.2); // 뛰어오르는 동안 카메라가 뒤로 빠진다
    await Promise.all(dice.map((d, k) => this.tween(d, { pos: home(k), quat: quatFor(d.value, 0), scale: 1, ms: 520, arc: 3.6, spin: Math.PI * 4, ease: t => t })));
    this.shake = 1; this.flare = 1;
    [[11, 1250, 0, 0.9], [8, 1400, 130, 0.6], [5.5, 1500, 280, 0.45]].forEach(([r, ms, delay, opacity]) => this.ripple(center, { r, ms, delay, opacity }));
    cb.onSlam?.({
      ...this.screenOf(center),
      top: this.screenOf(new THREE.Vector3(0, DIE, zc - HALF)).y,
      bottom: this.screenOf(new THREE.Vector3(0, 0, zc + HALF)).y,
    });
    await Promise.all(dice.map(d => this.tween(d, { scale: 1.14, ms: 70, ease: easeOut })));
    await Promise.all(dice.map(d => this.tween(d, { scale: 1, ms: 200 })));
  }

  /** 축하가 끝나 주사위를 제자리(남긴 것은 남기는 자리, 나머지는 멈췄던 곳)로 돌려보낸다 */
  async release() {
    this.setFocus(null, 0.6, 5);
    this.setShow(false);
    const back = this.dice.filter(d => d.value).map(d => {
      if (this.lined) return null;
      if (d.kept) return this.tween(d, { pos: new THREE.Vector3(SLOT_X(d.slot), HALF, Z_KEEP), quat: quatFor(d.value, 0), ms: 340, arc: 1.2 });
      return d.rest ? this.tween(d, { pos: d.rest.pos, quat: d.rest.quat, ms: 340, arc: 1.2 }) : null;
    });
    await Promise.all(back);
    this.staged = false;
  }

  // ---------- 조합 알아보기·점수 보태기 연출 ----------
  /**
   * indices 번 주사위에 금테를 두른다(나머지는 끈다). soft: 은은하게(한 쌍처럼 작은 묶음).
   * hop: 왼쪽부터 하나씩 살짝 뛴다. onHop(k): k번째가 뛸 때 부른다(소리).
   */
  mark(indices = [], { soft = false, hop = false, onHop } = {}) {
    const on = new Set(indices);
    this.dice.forEach((d, i) => { d.markGoal = on.has(i) && d.value ? (soft ? 0.5 : 1) : 0; });
    this.start();
    if (!hop) return;
    const list = indices.map(i => this.dice[i]).filter(d => d.value).sort((a, b) => a.mesh.position.x - b.mesh.position.x);
    list.forEach((d, k) => {
      const id = d.tw; // 그사이 다른 움직임(남기기 등)이 걸리면 뛰지 않는다
      setTimeout(() => {
        if (this.rolling || this.lined || this.staged || !d.value || d.tw !== id) return;
        const pos = d.kept ? new THREE.Vector3(SLOT_X(d.slot), HALF, Z_KEEP) : d.rest?.pos;
        if (!pos) return;
        onHop?.(k);
        this.tween(d, { pos, quat: d.kept ? quatFor(d.value, 0) : d.rest.quat, ms: 250, arc: 0.4, ease: t => t });
      }, 60 + k * 62);
    });
  }
  /** i번 주사위가 한 번 톡 커졌다 돌아온다(자리·방향은 건드리지 않는다) */
  punch(i) { const d = this.dice[i]; if (d?.value) { d.punchT0 = performance.now(); this.start(); } }
  /** i번 주사위 윗면 한가운데의 화면 좌표 */
  screenPos(i) { const d = this.dice[i]; return d?.value ? this.screenOf(d.mesh.position.clone().setY(d.mesh.position.y + HALF)) : null; }

  /** 판 위쪽 띠(남기는 자리)의 아래 끝이 화면에서 판 영역 위로부터 몇 px인지 — 점수판이 덮으면 안 되는 높이 */
  keepBottomPx() {
    this.render();
    const p = new THREE.Vector3(0, 0, Z_DIV + 0.32).project(this.camera);
    return (1 - p.y) / 2 * this.renderer.domElement.clientHeight;
  }

  /** 턴이 끝나 주사위를 치운다 */
  async clear() {
    for (const d of this.dice) { d.markGoal = 0; d.mark = 0; d.punchT0 = 0; }
    const shown = this.dice.filter(d => d.mesh.visible);
    await Promise.all(shown.map((d, k) => new Promise(r => setTimeout(r, k * 35)).then(() => this.tween(d, { scale: 0.01, ms: 200, ease: easeInOut }))));
    this.lined = false;
    for (const d of this.dice) {
      d.mesh.visible = false; d.value = 0; d.kept = false; d.slot = -1; d.rest = null;
      if (d.inWorld) { this.world.removeBody(d.body); d.inWorld = false; }
    }
    this.render();
  }

  /** 저장된 판 이어하기: 굴림 없이 주사위를 놓는다 */
  place(values, kept) {
    this.lined = false;
    this.dice.forEach((d, i) => {
      d.value = values[i]; d.kept = false; d.slot = -1;
      d.rest = { pos: new THREE.Vector3((i - 2) * 1.3, HALF, (Z_PLAY + this.zStop) / 2 + (i % 2 ? 0.7 : -0.7)), quat: quatFor(values[i], rand(-0.5, 0.5)) };
      d.mesh.position.copy(d.rest.pos); d.mesh.quaternion.copy(d.rest.quat);
      d.mesh.scale.setScalar(1); d.mesh.visible = true;
    });
    kept.forEach((k, i) => { if (k) this.setKept(i, true); });
    this.render();
  }

  handleTap(e) {
    if (this.rolling || this.lined || this.staged) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const p = new THREE.Vector2((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(p, this.camera);
    const hit = this.ray.intersectObjects(this.dice.filter(d => d.mesh.visible).map(d => d.mesh))[0];
    if (hit) this.onTap(hit.object.userData.index);
  }
}
