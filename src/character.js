import * as THREE from 'three';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { clamp, lerp } from './config.js';

let archerTemplate = null;
let enemyTemplate = null;

export function setArcherTemplate(template) {
  archerTemplate = template;
}

export function setEnemyTemplate(template) {
  enemyTemplate = template;
}


// Poses de mira refeitas com IK no Blender: mão direita segura o arco à frente,
// mão esquerda leva a flecha ao nock e puxa a corda. (x, y, z, w)
const AIM_POSE = {
  Aim_Start: {
    upperarm_r: [-0.419454, 0.05378, 0.44362, 0.790169],
    lowerarm_r: [-0.397556, 0.024183, 0.210727, 0.892725],
    hand_r: [0.837936, 0.326748, 0.024893, 0.43644],
    upperarm_l: [-0.73858, -0.028533, 0.210501, 0.639825],
    lowerarm_l: [-0.074789, -0.03602, 0.036712, 0.995872],
    hand_l: [0.416152, -0.004457, -0.701088, 0.579027],
  },
  Aim_Draw: {
    upperarm_r: [-0.419454, 0.05378, 0.44362, 0.790169],
    lowerarm_r: [-0.397556, 0.024183, 0.210727, 0.892725],
    hand_r: [0.837936, 0.326748, 0.024894, 0.43644],
    upperarm_l: [-0.688669, -0.08236, -0.010555, 0.720306],
    lowerarm_l: [-0.393479, -0.086858, 0.318907, 0.857863],
    hand_l: [0.573738, -0.098985, -0.761385, 0.285167],
  },
};
const Z_AXIS = new THREE.Vector3(0, 0, 1);

// Curvas de balanço vertical (pelve) amostradas do pacote character-motions.glb.
const MOTION_BOB = {
  idle: [0.0043, 0.0036, 0.002, 0.0, -0.002, -0.0036, -0.0041, -0.0037, -0.0021, -0.0001, 0.002, 0.0035, 0.0042, 0.0039, 0.0023, 0.0003, -0.0017, -0.0033, -0.0041, -0.0038, -0.0025, -0.0005, 0.0017, 0.0033],
  walk: [-0.0209, -0.0259, -0.0236, -0.015, -0.0027, 0.0101, 0.0208, 0.0258, 0.0235, 0.0149, 0.0026, -0.0102, -0.0208, -0.0259, -0.0236, -0.015, -0.0027, 0.0101, 0.0208, 0.0258, 0.0235, 0.0149, 0.0026, -0.0102],
  jog: [-0.0153, -0.0801, -0.1287, -0.1299, -0.0787, -0.0096, 0.0519, 0.0903, 0.1005, 0.092, 0.0713, 0.0363, -0.0154, -0.0803, -0.1289, -0.13, -0.0787, -0.0096, 0.0519, 0.0903, 0.1005, 0.0921, 0.0714, 0.0364],
  sprint: [-0.0049, -0.0442, -0.0688, -0.0719, -0.0545, -0.0205, 0.0282, 0.0555, 0.0596, 0.0545, 0.0434, 0.0243, -0.005, -0.0444, -0.0689, -0.072, -0.0545, -0.0205, 0.0281, 0.0553, 0.0594, 0.0544, 0.0434, 0.0244],
};

function sampleCurve(arr, t) {
  const n = arr.length;
  const x = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(x);
  const f = x - i;
  return arr[i % n] + (arr[(i + 1) % n] - arr[i % n]) * f;
}

const FLASH_COLOR = new THREE.Color(0.8, 0.38, 0.2);
const BLACK = new THREE.Color(0, 0, 0);

// Cores (hex). Os materiais são instanciados por personagem para permitir "flash" de dano.
export const PLAYER_PALETTE = {
  tunic: 0x2e7057,
  tunicDark: 0x1f5a46,
  hood: 0x1c4a3c,
  cape: 0x235344,
  leather: 0x6b4429,
  leatherDark: 0x3d2a1f,
  skin: 0xd8a276,
  accent: 0xe9a13a,
  pants: 0x3a3a37,
  boots: 0x2a211b,
  mask: 0xd8a276,
  eyeGlow: 0xffca6a,
  pauldron: 0x4a3321,
  wood: 0xa06b3b,
  string: 0xf1e7c9,
  arrow: 0xd9c79d,
  arrowTip: 0xcdd6dc,
  fletch: 0xece3cb,
  quiver: 0x7a512c,
  metal: 0x9aa2a6,
};

export const ENEMY_PALETTE = {
  tunic: 0x5b2430,
  tunicDark: 0x431a24,
  hood: 0x2c1820,
  cape: 0x3a1822,
  leather: 0x332821,
  leatherDark: 0x1e1714,
  skin: 0xd8c3a0,
  accent: 0xb23a3a,
  pants: 0x25221f,
  boots: 0x1c1613,
  mask: 0xd8c3a0,
  eyeGlow: 0xff8a3c,
  pauldron: 0x3a2e29,
  wood: 0x5a3a22,
  string: 0xd8cbb2,
  arrow: 0x6b4630,
  arrowTip: 0xc9ccd0,
  fletch: 0x8c3224,
  quiver: 0x3a2a20,
  metal: 0x7d858a,
};

// Geometrias compartilhadas (baratas de desenhar).
const GEO = {
  leg: new THREE.CylinderGeometry(0.115, 0.135, 0.74, 6),
  boot: new THREE.BoxGeometry(0.24, 0.18, 0.34),
  torso: new THREE.CylinderGeometry(0.33, 0.43, 0.74, 6),
  skirt: new THREE.CylinderGeometry(0.42, 0.48, 0.26, 6, 1, true),
  belt: new THREE.CylinderGeometry(0.445, 0.455, 0.1, 6),
  shoulderBall: new THREE.IcosahedronGeometry(0.17, 0),
  upperArm: new THREE.CylinderGeometry(0.09, 0.1, 0.36, 5),
  forearm: new THREE.CylinderGeometry(0.078, 0.09, 0.34, 5),
  bracer: new THREE.CylinderGeometry(0.105, 0.115, 0.13, 5),
  hand: new THREE.IcosahedronGeometry(0.095, 0),
  head: new THREE.SphereGeometry(0.225, 8, 6),
  hood: new THREE.SphereGeometry(0.285, 8, 6),
  hoodTip: new THREE.ConeGeometry(0.12, 0.27, 5),
  eye: new THREE.SphereGeometry(0.022, 5, 4),
  nose: new THREE.ConeGeometry(0.03, 0.06, 4),
  horn: new THREE.ConeGeometry(0.055, 0.24, 5),
  scarf: new THREE.TorusGeometry(0.24, 0.075, 5, 10),
  pauldron: new THREE.IcosahedronGeometry(0.16, 0),
  quiver: new THREE.CylinderGeometry(0.12, 0.135, 0.62, 6),
  arrowShaft: new THREE.CylinderGeometry(0.02, 0.02, 0.55, 5),
  arrowHead: new THREE.ConeGeometry(0.05, 0.14, 4),
  fletch: new THREE.BoxGeometry(0.05, 0.12, 0.01),
};

function makeCapeGeometry(w = 0.86, h = 1.25, segX = 3, segY = 6) {
  const geo = new THREE.PlaneGeometry(w, h, segX, segY);
  geo.translate(0, -h / 2, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = clamp(-y / h, 0, 1);
    pos.setX(i, x * (0.7 + 0.55 * t));
    const bow = -0.1 * Math.cos((x / w) * Math.PI);
    pos.setZ(i, -0.14 - 0.24 * t + bow * (1 - t * 0.4));
  }
  geo.computeVertexNormals();
  return geo;
}

function makeScarfTailGeometry(w = 0.16, h = 0.62) {
  const geo = new THREE.PlaneGeometry(w, h, 1, 4);
  geo.translate(0, -h / 2, 0);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = clamp(-y / h, 0, 1);
    pos.setX(i, pos.getX(i) * (1 - t * 0.45));
    pos.setZ(i, -0.02 - t * 0.08);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildBow(materials) {
  const group = new THREE.Group();
  const pts = [
    new THREE.Vector3(0, 0.66, -0.13),
    new THREE.Vector3(0, 0.46, 0),
    new THREE.Vector3(0, 0.24, 0.095),
    new THREE.Vector3(0, 0, 0.115),
    new THREE.Vector3(0, -0.24, 0.095),
    new THREE.Vector3(0, -0.46, 0),
    new THREE.Vector3(0, -0.66, -0.13),
  ];
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.TubeGeometry(curve, 20, 0.027, 5, false);
  const bowMesh = new THREE.Mesh(tube, materials.wood);
  bowMesh.castShadow = true;
  group.add(bowMesh);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.26, 5), materials.leatherDark);
  grip.position.set(0, 0, 0.1);
  grip.rotation.x = Math.PI / 2;
  group.add(grip);

  // Corda com 3 pontos (o ponto do meio se move quando o arco é puxado).
  const stringPoints = new Float32Array([
    0, 0.66, -0.13,
    0, 0, -0.16,
    0, -0.66, -0.13,
  ]);
  const stringGeo = new THREE.BufferGeometry();
  stringGeo.setAttribute('position', new THREE.BufferAttribute(stringPoints, 3));
  const stringLine = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: materials.string.color }));
  group.add(stringLine);

  // Flecha encaixada (a visibilidade é controlada pelo jogo).
  const nocked = new THREE.Group();
  const shaft = new THREE.Mesh(GEO.arrowShaft, materials.arrow);
  shaft.rotation.x = Math.PI / 2;
  shaft.position.z = 0.25;
  nocked.add(shaft);
  const head = new THREE.Mesh(GEO.arrowHead, materials.arrowTip);
  head.rotation.x = Math.PI / 2;
  head.position.z = 0.58;
  nocked.add(head);
  const fl1 = new THREE.Mesh(GEO.fletch, materials.fletch);
  fl1.position.set(0.05, 0, 0.03);
  nocked.add(fl1);
  const fl2 = new THREE.Mesh(GEO.fletch, materials.fletch);
  fl2.position.set(-0.05, 0, 0.03);
  fl2.rotation.y = Math.PI / 2;
  nocked.add(fl2);
  nocked.rotation.z = Math.PI / 2;
  group.add(nocked);

  group.userData.nocked = nocked;
  group.userData.stringPoints = stringPoints;
  group.userData.stringGeo = stringGeo;
  return group;
}

function buildQuiver(materials) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(GEO.quiver, materials.quiver);
  body.position.set(0, 0.3, 0);
  body.rotation.z = -0.28;
  body.rotation.x = 0.12;
  g.add(body);
  for (let i = 0; i < 3; i++) {
    const shaft = new THREE.Mesh(GEO.arrowShaft, materials.arrow);
    shaft.rotation.x = Math.PI / 2;
    shaft.position.set(0.07 + i * 0.03, 0.5 - i * 0.02, -0.04 - i * 0.02);
    g.add(shaft);
    const fl = new THREE.Mesh(GEO.fletch, materials.fletch);
    fl.position.set(0.07 + i * 0.03, 0.5 - i * 0.02, -0.1 - i * 0.02);
    g.add(fl);
  }
  return g;
}

function buildMaterials(palette) {
  const m = {};
  const lit = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, metalness: 0.02, flatShading: true, ...extra });
  m.tunic = lit(palette.tunic);
  m.tunicDark = lit(palette.tunicDark);
  m.hood = lit(palette.hood, { roughness: 1 });
  m.cape = new THREE.MeshStandardMaterial({ color: palette.cape, roughness: 1, metalness: 0, flatShading: true, side: THREE.DoubleSide });
  m.leather = lit(palette.leather, { roughness: 0.8 });
  m.leatherDark = lit(palette.leatherDark, { roughness: 0.8 });
  m.skin = lit(palette.skin, { roughness: 0.7 });
  m.accent = lit(palette.accent, { roughness: 0.85 });
  m.pants = lit(palette.pants, { roughness: 0.95 });
  m.boots = lit(palette.boots, { roughness: 0.85 });
  m.mask = lit(palette.mask, { roughness: 0.6 });
  m.pauldron = lit(palette.pauldron, { roughness: 0.75 });
  m.wood = lit(palette.wood, { roughness: 0.7 });
  m.arrow = lit(palette.arrow, { roughness: 0.6 });
  m.arrowTip = lit(palette.arrowTip, { roughness: 0.3, metalness: 0.4 });
  m.fletch = lit(palette.fletch, { roughness: 0.8 });
  m.quiver = lit(palette.quiver, { roughness: 0.8 });
  m.metal = lit(palette.metal, { roughness: 0.4, metalness: 0.5 });
  m.eyeGlow = new THREE.MeshBasicMaterial({ color: palette.eyeGlow });
  m.string = new THREE.MeshBasicMaterial({ color: palette.string });
  return m;
}

export function createArcher({ enemy = false } = {}) {
  if (enemy && enemyTemplate) return createGlbRig(enemyTemplate, true, 'otter');
  if (archerTemplate) return createGlbRig(archerTemplate, enemy);
  const palette = enemy ? ENEMY_PALETTE : PLAYER_PALETTE;
  const m = buildMaterials(palette);

  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);

  // Pernas.
  const legL = new THREE.Group();
  legL.position.set(-0.17, 0.95, 0);
  const legLMesh = new THREE.Mesh(GEO.leg, m.pants);
  legLMesh.position.y = -0.37;
  legLMesh.castShadow = true;
  legL.add(legLMesh);
  const bootL = new THREE.Mesh(GEO.boot, m.boots);
  bootL.position.set(0, -0.84, 0.07);
  bootL.castShadow = true;
  legL.add(bootL);
  visual.add(legL);

  const legR = new THREE.Group();
  legR.position.set(0.17, 0.95, 0);
  const legRMesh = new THREE.Mesh(GEO.leg, m.pants);
  legRMesh.position.y = -0.37;
  legRMesh.castShadow = true;
  legR.add(legRMesh);
  const bootR = new THREE.Mesh(GEO.boot, m.boots);
  bootR.position.set(0, -0.84, 0.07);
  bootR.castShadow = true;
  legR.add(bootR);
  visual.add(legR);

  // Torso.
  const torso = new THREE.Group();
  torso.position.set(0, 0, 0);
  const torsoMesh = new THREE.Mesh(GEO.torso, m.tunic);
  torsoMesh.position.y = 1.36;
  torsoMesh.castShadow = true;
  torso.add(torsoMesh);
  const skirt = new THREE.Mesh(GEO.skirt, m.tunicDark);
  skirt.position.y = 1.0;
  skirt.castShadow = true;
  torso.add(skirt);
  const belt = new THREE.Mesh(GEO.belt, m.leather);
  belt.position.y = 1.09;
  belt.castShadow = true;
  torso.add(belt);
  visual.add(torso);

  // Ombros.
  const shoulderL = new THREE.Mesh(GEO.shoulderBall, m.tunic);
  shoulderL.position.set(-0.4, 1.64, 0);
  shoulderL.castShadow = true;
  torso.add(shoulderL);
  const shoulderR = new THREE.Mesh(GEO.shoulderBall, m.tunic);
  shoulderR.position.set(0.4, 1.64, 0);
  shoulderR.castShadow = true;
  torso.add(shoulderR);

  if (enemy) {
    const pL = new THREE.Mesh(GEO.pauldron, m.pauldron);
    pL.position.set(-0.42, 1.7, 0.02);
    pL.scale.set(0.9, 0.65, 1.25);
    pL.castShadow = true;
    torso.add(pL);
    const pR = new THREE.Mesh(GEO.pauldron, m.pauldron);
    pR.position.set(0.42, 1.7, 0.02);
    pR.scale.set(0.9, 0.65, 1.25);
    pR.castShadow = true;
    torso.add(pR);
  }

  // Cabeça.
  const head = new THREE.Group();
  head.position.set(0, 1.94, 0);
  const face = new THREE.Mesh(GEO.head, m.mask);
  face.scale.set(1, 1, 0.82);
  face.position.set(0, 0, 0.06);
  face.castShadow = true;
  head.add(face);
  const hood = new THREE.Mesh(GEO.hood, m.hood);
  hood.position.set(0, 0.03, -0.02);
  hood.castShadow = true;
  head.add(hood);
  const hoodTip = new THREE.Mesh(GEO.hoodTip, m.hood);
  hoodTip.position.set(0, 0.26, -0.06);
  hoodTip.rotation.x = -0.35;
  hoodTip.castShadow = true;
  head.add(hoodTip);

  const eyeMat = m.eyeGlow;
  const eyeL = new THREE.Mesh(GEO.eye, eyeMat);
  eyeL.position.set(-0.075, 0.02, 0.27);
  head.add(eyeL);
  const eyeR = new THREE.Mesh(GEO.eye, eyeMat);
  eyeR.position.set(0.075, 0.02, 0.27);
  head.add(eyeR);

  if (enemy) {
    const hornL = new THREE.Mesh(GEO.horn, m.pauldron);
    hornL.position.set(-0.16, 0.26, -0.02);
    hornL.rotation.z = 0.35;
    hornL.castShadow = true;
    head.add(hornL);
    const hornR = new THREE.Mesh(GEO.horn, m.pauldron);
    hornR.position.set(0.16, 0.26, -0.02);
    hornR.rotation.z = -0.35;
    hornR.castShadow = true;
    head.add(hornR);
  }

  const scarf = new THREE.Mesh(GEO.scarf, m.accent);
  scarf.position.set(0, -0.2, 0);
  scarf.rotation.x = Math.PI / 2;
  scarf.castShadow = true;
  head.add(scarf);
  visual.add(head);

  // Lenço esvoaçante atrás do pescoço.
  const scarfTail = new THREE.Mesh(makeScarfTailGeometry(), m.accent);
  scarfTail.position.set(0.22, 1.72, -0.16);
  scarfTail.castShadow = true;
  visual.add(scarfTail);

  // Capa.
  const cape = new THREE.Mesh(makeCapeGeometry(), m.cape);
  cape.position.set(0, 1.66, -0.18);
  cape.castShadow = true;
  cape.receiveShadow = true;
  visual.add(cape);

  // Aljava.
  const quiver = buildQuiver(m);
  quiver.position.set(0.28, 1.3, -0.36);
  quiver.rotation.z = -0.12;
  visual.add(quiver);

  // Braços.
  const armL = buildArm(m, -0.45, 1.62);
  visual.add(armL.group);
  const armR = buildArm(m, 0.45, 1.62);
  visual.add(armR.group);

  // Arco no rig manual (fica na mão esquerda, posicionado pela animação).
  const bow = buildBow(m);
  visual.add(bow);

  root.userData.visual = visual;
  return {
    kind: 'procedural',
    root,
    visual,
    torso,
    head,
    legL,
    legR,
    armL,
    armR,
    cape,
    scarfTail,
    bow,
    nocked: bow.userData.nocked,
    stringPoints: bow.userData.stringPoints,
    stringGeo: bow.userData.stringGeo,
    materials: m,
    eyes: [eyeL, eyeR],
  };
}

function buildArm(m, x, y) {
  const group = new THREE.Group();
  group.position.set(x, y, 0);

  const shoulder = new THREE.Group();
  group.add(shoulder);
  const upper = new THREE.Mesh(GEO.upperArm, m.tunic);
  upper.position.y = -0.18;
  upper.castShadow = true;
  shoulder.add(upper);

  const elbow = new THREE.Group();
  elbow.position.y = -0.36;
  shoulder.add(elbow);
  const forearm = new THREE.Mesh(GEO.forearm, m.tunic);
  forearm.position.y = -0.17;
  forearm.castShadow = true;
  elbow.add(forearm);
  const bracer = new THREE.Mesh(GEO.bracer, m.leather);
  bracer.position.y = -0.26;
  elbow.add(bracer);
  const hand = new THREE.Mesh(GEO.hand, m.skin);
  hand.position.y = -0.37;
  hand.castShadow = true;
  elbow.add(hand);

  return { group, shoulder, elbow, hand };
}

const V_IDLE = { left: new THREE.Vector3(-0.55, 1.06, 0.24), right: new THREE.Vector3(-0.44, 1.52, 0.66) };

export function animateArcher(rig, p) {
  if (rig.kind === 'glb') {
    animateGlbArcher(rig, p);
    return;
  }
  const move = clamp(p.move || 0, 0, 1);
  const sprint = clamp(p.sprint || 0, 0, 1);
  const aim = clamp(p.aim || 0, 0, 1);
  const draw = clamp(p.draw || 0, 0, 1);
  const shove = clamp(p.shove || 0, 0, 1);
  const ph = p.walkPhase || 0;
  const time = p.time || 0;

  const legAmp = 0.62 * move * (1 - aim * 0.35);
  if (p.grounded === false) {
    rig.legL.rotation.x = 0.5;
    rig.legR.rotation.x = -0.22;
  } else {
    rig.legL.rotation.x = Math.sin(ph) * legAmp;
    rig.legR.rotation.x = -Math.sin(ph) * legAmp;
  }

  rig.visual.position.y = Math.abs(Math.sin(ph)) * 0.05 * move * (1 - aim * 0.4);
  rig.torso.rotation.x = 0.04 + move * 0.06 + sprint * 0.06 - aim * 0.04;
  rig.torso.rotation.z = Math.sin(ph) * 0.035 * move * (1 - aim * 0.5);

  // Braços: mistura entre marcha solta e postura de mira.
  const swing = Math.sin(ph);
  const swingR = Math.sin(ph + Math.PI);
  const idleLx = -0.12 + swing * 0.5 * move;
  const idleRx = 0.16 + swingR * 0.5 * move;
  const aimLx = -1.45;
  const aimRx = -1.2;
  const aimRz = -0.55;
  const aimLz = 0.2;

  rig.armL.shoulder.rotation.x = lerp(idleLx, aimLx, aim);
  rig.armL.shoulder.rotation.z = lerp(-0.16, aimLz, aim);
  rig.armR.shoulder.rotation.x = lerp(idleRx, aimRx, aim);
  rig.armR.shoulder.rotation.z = lerp(0.16, aimRz, aim);

  rig.armL.elbow.rotation.x = lerp(-0.16 - move * 0.12, -0.08, aim);
  rig.armR.elbow.rotation.x = lerp(-0.2, -1.85, aim) - draw * 0.15;
  rig.armR.elbow.rotation.z = lerp(0, -0.1, aim) - draw * 0.05;

  // Empurrão: braços estendidos para frente, sem dano.
  if (shove > 0) {
    rig.armL.shoulder.rotation.x = lerp(rig.armL.shoulder.rotation.x, -0.7, shove);
    rig.armL.shoulder.rotation.z = lerp(rig.armL.shoulder.rotation.z, 0.08, shove);
    rig.armR.shoulder.rotation.x = lerp(rig.armR.shoulder.rotation.x, -0.7, shove);
    rig.armR.shoulder.rotation.z = lerp(rig.armR.shoulder.rotation.z, -0.08, shove);
    rig.armL.elbow.rotation.x = lerp(rig.armL.elbow.rotation.x, -1.15, shove);
    rig.armR.elbow.rotation.x = lerp(rig.armR.elbow.rotation.x, -1.15, shove);
  }

  // Arco: desce na marcha, sobe ao mirar.
  const bowPos = rig.bow.position;
  bowPos.lerpVectors(V_IDLE.left, V_IDLE.right, aim);
  rig.bow.rotation.x = lerp(0.16, -0.02, aim);
  rig.bow.rotation.y = lerp(0, -0.04, aim);
  rig.bow.rotation.z = lerp(-0.22, 0.1, aim);

  // Corda: o ponto do meio é puxado ao armar.
  const brace = -0.15 - draw * 0.22;
  rig.stringPoints[5] = brace;
  rig.stringGeo.attributes.position.needsUpdate = true;

  rig.cape.rotation.x = 0.12 + move * 0.18 + sprint * 0.08 + Math.sin(time * 2.3) * 0.03;
  rig.cape.rotation.z = Math.sin(time * 1.7) * 0.04;
  rig.scarfTail.rotation.x = 0.12 + move * 0.42 + Math.sin(time * 3.5 + 1) * 0.12;
  rig.scarfTail.rotation.z = -0.16 + Math.sin(time * 2.1) * 0.06;
  rig.head.rotation.y = Math.sin(ph) * 0.04 * move * (1 - aim) - aim * 0.04;
}

const _aimTempQuat = new THREE.Quaternion();
const _aimTempVec = new THREE.Vector3();

function createGlbRig(template, enemy, variant = 'archer') {
  const root = new THREE.Group();
  const visual = new THREE.Group();
  root.add(visual);

  // SkeletonUtils.clone preserva o esqueleto nos SkinnedMesh.
  const model = cloneSkeleton(template.scene);
  visual.add(model);

  const materials = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true;
    o.receiveShadow = true;
    o.frustumCulled = false;
    const list = Array.isArray(o.material) ? o.material : [o.material];
    const cloned = list.map((src) => {
      const m = src.clone();
      if (m.map) {
        m.map.magFilter = THREE.NearestFilter;
        m.map.minFilter = THREE.NearestFilter;
        m.map.generateMipmaps = false;
        m.map.needsUpdate = true;
      }
      m.flatShading = true;
      m.roughness = 0.92;
      m.metalness = 0.0;
      if (enemy) {
        if (variant === 'otter') {
          // Lontra: mantém a arte legível mesmo nos cantos escuros do vale.
          m.color.multiply(new THREE.Color(1.0, 0.92, 0.95));
          m.emissive = new THREE.Color(0xffffff);
          m.emissiveMap = m.map;
          m.emissiveIntensity = 0.26;
        } else {
          m.color.multiply(new THREE.Color(0.62, 0.4, 0.52));
          m.emissive = new THREE.Color(0x260912);
          m.emissiveIntensity = 0.45;
        }
      }
      m.userData.baseEmissive = m.emissive.clone();
      m.needsUpdate = true;
      materials.push(m);
      return m;
    });
    o.material = cloned.length === 1 ? cloned[0] : cloned;
  });

  // Mistura das animações esqueléticas (Idle/Walk/Jog/Sprint).
  const mixer = new THREE.AnimationMixer(model);
  const actions = {};
  const locomotion = ['Idle_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop'];
  for (const clip of template.animations || []) {
    if (!locomotion.includes(clip.name)) continue;
    const action = mixer.clipAction(clip);
    action.enabled = true;
    action.setEffectiveWeight(0);
    action.play();
    actions[clip.name] = action;
  }
  if (actions.Idle_Loop) actions.Idle_Loop.setEffectiveWeight(1);

  // Rotações locais das poses de arco (lidas dos clipes Aim_Start/Aim_Draw).
  const aimBones = ['upperarm_r', 'lowerarm_r', 'hand_r', 'upperarm_l', 'lowerarm_l', 'hand_l'];
  const aimStart = {};
  const aimDraw = {};
  const clipStart = (template.animations || []).find((c) => c.name === 'Aim_Start');
  const clipDraw = (template.animations || []).find((c) => c.name === 'Aim_Draw');
  const readQuat = (clip, bone) => {
    if (!clip) return null;
    const tr = clip.tracks.find((t) => t.name === `${bone}.quaternion`);
    if (!tr) return null;
    return new THREE.Quaternion(tr.values[0], tr.values[1], tr.values[2], tr.values[3]);
  };
  const aimBoneObjects = {};
  for (const b of aimBones) {
    const qs = readQuat(clipStart, b);
    const qd = readQuat(clipDraw, b);
    if (qs) aimStart[b] = qs;
    if (qd) aimDraw[b] = qd;
    const obj = model.getObjectByName(b);
    if (obj) aimBoneObjects[b] = obj;
  }
  // Poses novas (IK) têm prioridade sobre as antigas gravadas nos clipes.
  for (const b of aimBones) {
    if (AIM_POSE.Aim_Start[b]) aimStart[b] = new THREE.Quaternion(...AIM_POSE.Aim_Start[b]);
    if (AIM_POSE.Aim_Draw[b]) aimDraw[b] = new THREE.Quaternion(...AIM_POSE.Aim_Draw[b]);
  }

  const handR = model.getObjectByName('hand_r');
  const handL = model.getObjectByName('hand_l');
  const bow = new THREE.Object3D();
  bow.position.set(-0.45, 1.15, 0.3);
  root.add(bow);

  // Flecha encaixada (aparece só mirado; recua conforme a carga).
  const nocked = new THREE.Group();
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0xd8c59f, roughness: 0.85, flatShading: true });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xcbd5dd, roughness: 0.4, metalness: 0.3, flatShading: true });
  const fletchMat = new THREE.MeshStandardMaterial({ color: 0xeee5cf, roughness: 0.9, flatShading: true });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.75, 4), shaftMat);
  shaft.rotation.x = Math.PI / 2;
  nocked.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.13, 4), tipMat);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.43;
  nocked.add(tip);
  const fl1 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.012), fletchMat);
  fl1.position.z = -0.34;
  nocked.add(fl1);
  const fl2 = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.012), fletchMat);
  fl2.position.z = -0.34;
  fl2.rotation.z = Math.PI / 2;
  nocked.add(fl2);
  nocked.visible = false;
  root.add(nocked);

  return {
    kind: 'glb',
    root,
    visual,
    bow,
    materials,
    isEnemy: enemy,
    nocked,
    nockedRequested: false,
    mixer,
    actions,
    aimStart,
    aimDraw,
    aimBoneObjects,
    handR,
    handL,
  };
}

function animateGlbArcher(rig, p) {
  const time = p.time || 0;
  const dt = p.dt === undefined ? 0 : p.dt;
  const move = clamp(p.move || 0, 0, 1.25);
  const aim = clamp(p.aim || 0, 0, 1);
  const draw = clamp(p.draw || 0, 0, 1);
  const shove = clamp(p.shove || 0, 0, 1);
  const sprint = clamp(p.sprint || 0, 0, 1);
  const crouch = clamp(p.crouch || 0, 0, 1);
  const ph = p.walkPhase || 0;

  let key = 'Idle_Loop';
  let curveKey = 'idle';
  if (sprint > 0.5) {
    key = 'Sprint_Loop';
    curveKey = 'sprint';
  } else if (move > 0.75) {
    key = 'Jog_Fwd_Loop';
    curveKey = 'jog';
  } else if (move > 0.1) {
    key = 'Walk_Loop';
    curveKey = 'walk';
  }

  // Crossfade entre os clipes de locomoção.
  const k = 1 - Math.exp(-10 * Math.max(dt, 0.0001));
  for (const [name, action] of Object.entries(rig.actions)) {
    const target = name === key ? 1 : 0;
    const w = action.getEffectiveWeight();
    const nw = w + (target - w) * k;
    action.setEffectiveWeight(nw < 0.001 ? 0 : nw);
  }
  if (rig.actions.Walk_Loop) rig.actions.Walk_Loop.timeScale = 1.15;
  if (rig.actions.Jog_Fwd_Loop) rig.actions.Jog_Fwd_Loop.timeScale = 1.25;
  if (rig.actions.Sprint_Loop) rig.actions.Sprint_Loop.timeScale = 1.35;
  if (rig.actions.Idle_Loop) rig.actions.Idle_Loop.timeScale = 1.0;

  if (rig.mixer) rig.mixer.update(dt);

  // Sobrepõe os braços com a pose de arco (mira -> puxada).
  if (aim > 0.001) {
    for (const [bname, qStart] of Object.entries(rig.aimStart)) {
      const bone = rig.aimBoneObjects[bname];
      if (!bone) continue;
      const qDraw = rig.aimDraw[bname] || qStart;
      _aimTempQuat.copy(qStart).slerp(qDraw, draw);
      bone.quaternion.slerp(_aimTempQuat, aim);
    }
  }

  // Ponto de saída da flecha: acompanha a mão direita (do arco) e o desenho.
  if (rig.handR) {
    rig.handR.getWorldPosition(_aimTempVec);
    rig.root.worldToLocal(_aimTempVec);
    rig.bow.position.copy(_aimTempVec);
    rig.bow.position.z += 0.12;
    rig.bow.position.y += 0.04;
  }
  if (rig.nocked) {
    if (rig.handL) {
      // A flecha é segurada pela mão que puxa a corda, apontando para o arco.
      rig.handL.getWorldPosition(_aimTempVec);
      rig.root.worldToLocal(_aimTempVec);
      rig.nocked.position.copy(_aimTempVec);
      rig.nocked.position.y += 0.02;
      const toBow = rig.bow.position.clone().sub(rig.nocked.position);
      if (toBow.lengthSq() > 0.0001) {
        toBow.normalize();
        rig.nocked.quaternion.setFromUnitVectors(Z_AXIS, toBow);
      }
    } else {
      rig.nocked.position.copy(rig.bow.position);
      rig.nocked.position.y += 0.02;
      rig.nocked.position.z -= draw * 0.32;
      rig.nocked.quaternion.identity();
    }
    rig.nocked.visible = rig.nockedRequested && aim > 0.15;
  }

  // Balanço do corpo + exageros (dash, empurrão, mira, pulo).
  const active = rig.actions[key];
  let phaseU = 0;
  if (active) {
    const dur = active.getClip().duration || 1;
    phaseU = ((active.time / dur) % 1 + 1) % 1;
  }
  const curveBob = sampleCurve(MOTION_BOB[curveKey], phaseU) * 1.15;
  const breathe = Math.sin(time * 1.8) * 0.008 * (1 - Math.min(1, move));
  rig.visual.position.set(
    Math.sin(ph) * 0.012 * move,
    curveBob + breathe - shove * 0.04,
    shove * 0.24,
  );
  rig.visual.rotation.x = move * 0.02 + sprint * 0.10 + aim * 0.04 + shove * 0.2;
  rig.visual.rotation.z = Math.sin(ph) * 0.025 * move;
  rig.visual.rotation.y = Math.sin(ph) * 0.02 * move;
  rig.visual.scale.set(1 + shove * 0.03, (1 - shove * 0.05) * (1 - 0.18 * crouch), 1);
  if (p.grounded === false) rig.visual.rotation.x = -0.05;
}

export function setNockedVisible(rig, visible) {
  if (rig.kind === 'glb') {
    rig.nockedRequested = visible;
    return;
  }
  rig.nocked.visible = visible;
}

export function flashCharacter(rig, amount) {
  const mats = rig.kind === 'glb' ? rig.materials : Object.values(rig.materials);
  for (const mat of mats) {
    if (!mat.isMeshStandardMaterial) continue;
    if (rig.kind === 'glb') {
      const base = mat.userData.baseEmissive || BLACK;
      mat.emissive.copy(base).add(FLASH_COLOR.clone().multiplyScalar(amount));
    } else {
      mat.emissive.setRGB(amount * 0.7, amount * 0.35, amount * 0.2);
    }
  }
}
