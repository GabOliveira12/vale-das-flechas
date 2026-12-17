import * as THREE from 'three';
import {
  SUN_DIR,
  WATER,
  WATER_LEVEL,
  WORLD_HALF,
  PLAY_RADIUS,
  PATHS,
  LANDMARKS,
  terrainHeight,
  surfaceHeight,
  waterDepth,
  playerGroundHeight,
  terrainNormal,
  distanceToPaths,
  inClearing,
  clamp,
  lerp,
  smoothstep,
  mulberry32,
} from './config.js';

const dummy = new THREE.Object3D();

function radialSpriteTexture(inner = 0, outer = 1, color = '#fff7d8') {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, size * inner, size / 2, size / 2, size * outer);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePS1NoiseTexture(seed = 1, repeat = 32) {
  const rng = mulberry32(seed);
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const n = 0.78 + (rng() - 0.5) * 0.3 + 0.08 * Math.sin(x * 0.6 + y * 0.35);
      const v = clamp(Math.round(n * 255), 115, 255);
      const i = (y * 64 + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeLeafSpriteTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 32, 32);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(16, 2);
  ctx.quadraticCurveTo(30, 14, 16, 30);
  ctx.quadraticCurveTo(2, 14, 16, 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(16, 4);
  ctx.lineTo(16, 28);
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  return tex;
}

function makeSkyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      topColor: { value: new THREE.Color('#12142f') },
      midColor: { value: new THREE.Color('#46325e') },
      horizonColor: { value: new THREE.Color('#b26361') },
      sunColor: { value: new THREE.Color('#ffb17a') },
      sunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.16, h));
        col = mix(col, topColor, smoothstep(0.12, 0.62, h));
        float s = max(dot(d, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 900.0) * 3.2 + pow(s, 32.0) * 0.32 + pow(s, 6.0) * 0.07);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

function makeGrassGeometry(seed = 1) {
  const rng = mulberry32(seed);
  const blades = 5;
  const positions = [];
  const colors = [];
  const dark = new THREE.Color('#24401f');
  const light = new THREE.Color('#c3c25a');
  const tmp = new THREE.Color();
  for (let b = 0; b < blades; b++) {
    const ang = rng() * Math.PI * 2;
    const bx = (rng() - 0.5) * 0.16;
    const bz = (rng() - 0.5) * 0.16;
    const h = 0.55 + rng() * 0.32;
    const w = 0.035 + rng() * 0.02;
    const lean = 0.1 + rng() * 0.14;
    const cx = Math.cos(ang) * lean * h;
    const cz = Math.sin(ang) * lean * h;
    const px = -Math.sin(ang) * w;
    const pz = Math.cos(ang) * w;
    const tipX = bx + cx;
    const tipZ = bz + cz;
    const A = [bx - px, 0, bz - pz];
    const B = [bx + px, 0, bz + pz];
    const C = [tipX + px * 0.25, h, tipZ + pz * 0.25];
    const D = [tipX - px * 0.25, h, tipZ - pz * 0.25];
    positions.push(A, B, C, A, C, D);
    for (let k = 0; k < 6; k++) {
      tmp.copy(dark).lerp(light, k < 3 ? 0 : 0.85 + (k - 3) * 0.15);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions.flat(), 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const normals = new Float32Array(positions.length * 3);
  for (let i = 0; i < positions.length; i++) {
    normals[i * 3 + 1] = 1;
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return geo;
}

function scatterInstances(mesh, transforms, colors) {
  for (let i = 0; i < transforms.length; i++) {
    const t = transforms[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(t.rx || 0, t.ry || 0, t.rz || 0);
    dummy.scale.set(t.sx || 1, t.sy || 1, t.sz || 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    if (colors) mesh.setColorAt(i, colors[i]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
}

export function createWorld(scene) {
  const colliders = [];
  const discovered = new Set();
  const rng = mulberry32(20261216);

  // ---- Céu, névoa e iluminação ------------------------------------------
  scene.fog = new THREE.Fog(0x5b496b, 25, 102);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 16), makeSkyMaterial());
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  scene.add(sky);

  const fxRng = mulberry32(0x51a77);
  // Estrelas: pontos frios no alto, espiando o vale.
  const starCount = 320;
  const starPos = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i++) {
    const a = fxRng() * Math.PI * 2;
    const h = 0.12 + fxRng() * 0.88;
    const r = Math.sqrt(Math.max(0, 1 - h * h));
    starPos[i * 3] = Math.cos(a) * r * 360;
    starPos[i * 3 + 1] = h * 360;
    starPos[i * 3 + 2] = Math.sin(a) * r * 360;
  }
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(starPos, 3)),
    new THREE.PointsMaterial({ color: 0xd2d4f2, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false, fog: false }),
  );
  stars.frustumCulled = false;
  stars.renderOrder = -9;
  scene.add(stars);

  // Corvos: silhuetas escuras cruzando o céu de vez em quando.
  const crows = [];
  const crowMat = new THREE.MeshBasicMaterial({ color: 0x0d0a14, side: THREE.DoubleSide });
  for (let i = 0; i < 7; i++) {
    const cg = new THREE.Group();
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0.9, 0, -0.22, 0.42, 0, 0.26], 3));
    wingGeo.computeVertexNormals();
    const wr = new THREE.Mesh(wingGeo, crowMat);
    const wl = new THREE.Mesh(wingGeo, crowMat);
    wl.scale.x = -1;
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.58, 4), crowMat);
    body.rotation.x = Math.PI / 2;
    cg.add(wr, wl, body);
    cg.scale.setScalar(0.8 + fxRng() * 0.6);
    scene.add(cg);
    crows.push({
      group: cg, wr, wl,
      radius: 17 + fxRng() * 24, height: 8 + fxRng() * 10, phase: fxRng() * Math.PI * 2,
      speed: 0.055 + fxRng() * 0.045, bob: fxRng() * 2,
    });
  }

  const sunGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: radialSpriteTexture(0, 0.5, '#ffd0a0'),
      color: 0xe9a070,
      transparent: true,
      opacity: 0.30,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  sunGlow.scale.set(120, 120, 1);
  scene.add(sunGlow);

  const hemi = new THREE.HemisphereLight(0x9599d8, 0x3b2a44, 1.28);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffb88f, 3.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -34;
  sun.shadow.camera.right = 34;
  sun.shadow.camera.top = 34;
  sun.shadow.camera.bottom = -34;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 180;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.position.copy(SUN_DIR).multiplyScalar(70);
  scene.add(sun);
  scene.add(sun.target);

  // ---- Terreno -----------------------------------------------------------
  const terrainGeo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, 150, 150);
  terrainGeo.rotateX(-Math.PI / 2);
  const terrainPos = terrainGeo.attributes.position;
  const colors = new Float32Array(terrainPos.count * 3);
  const grassA = new THREE.Color('#445247');
  const grassB = new THREE.Color('#6f7b54');
  const grassC = new THREE.Color('#9a9360');
  const rock = new THREE.Color('#7a718e');
  const sand = new THREE.Color('#c0aa9c');
  const underwater = new THREE.Color('#365b70');
  const dirt = new THREE.Color('#806768');
  const pathColor = new THREE.Color('#b09482');
  const tmpCol = new THREE.Color();

  for (let i = 0; i < terrainPos.count; i++) {
    const x = terrainPos.getX(i);
    const z = terrainPos.getZ(i);
    const y = terrainHeight(x, z);
    terrainPos.setY(i, y);

    const n = Math.sin(x * 0.31) * 0.5 + Math.cos(z * 0.27) * 0.5;
    let c = grassA.clone().lerp(grassB, n);
    c.lerp(grassC, (Math.sin(x * 0.18 + z * 0.23) + 1) * 0.25);
    if (y > 5) c.lerp(rock, smoothstep(5, 16, y) * 0.9);
    const slope = Math.hypot(terrainHeight(x + 1, z) - y, terrainHeight(x, z + 1) - y);
    if (slope > 0.8) c.lerp(rock, smoothstep(0.8, 2.2, slope) * 0.8);

    const depth = waterDepth(x, z);
    const shore = smoothstep(0.45, -0.05, y - WATER_LEVEL) * smoothstep(12.5, 7, Math.hypot(x - WATER.x, z - WATER.z));
    c.lerp(sand, clamp(shore, 0, 1) * 0.8);
    if (depth > 0) c.lerp(underwater, smoothstep(0, 1.2, depth) * 0.85);

    const pathD = distanceToPaths(x, z);
    c.lerp(pathColor, smoothstep(2.4, 0.1, pathD) * 0.45);

    const campD = Math.hypot(x + 12, z - 1);
    const spawnD = Math.hypot(x, z - 38);
    const ground = smoothstep(3.4, 1.2, campD) * 0.7 + smoothstep(2.6, 0.8, spawnD) * 0.7;
    c.lerp(dirt, clamp(ground, 0, 1));

    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrain = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: makePS1NoiseTexture(7, 36),
      roughness: 1,
      metalness: 0,
      flatShading: true,
    }),
  );
  terrain.receiveShadow = true;
  terrain.name = 'terrain';
  scene.add(terrain);

  // ---- Lago --------------------------------------------------------------
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(WATER.radius, 64),
    new THREE.MeshStandardMaterial({ color: 0x3f5a8c, roughness: 0.16, metalness: 0.32, transparent: true, opacity: 0.82 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(WATER.x, WATER_LEVEL + 0.02, WATER.z);
  water.renderOrder = 2;
  scene.add(water);

  const ripples = [];
  for (let i = 0; i < 3; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.96, 1, 40),
      new THREE.MeshBasicMaterial({ color: 0xd8d0f5, transparent: true, opacity: 0.0, side: THREE.DoubleSide, depthWrite: false }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(WATER.x + (i * 3 - 3) * 1.2, WATER_LEVEL + 0.05, WATER.z + (i - 1) * 1.4);
    ring.renderOrder = 3;
    ripples.push({ mesh: ring, phase: i / 3 });
    scene.add(ring);
  }

  const lilies = new THREE.InstancedMesh(
    new THREE.CircleGeometry(0.34, 7),
    new THREE.MeshStandardMaterial({ color: 0x4a7a3c, roughness: 0.9, side: THREE.DoubleSide }),
    18,
  );
  const lilyTransforms = [];
  const lilyColors = [];
  let placed = 0;
  for (let i = 0; i < 60 && placed < 18; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = 2.5 + rng() * 6.5;
    const x = WATER.x + Math.cos(ang) * rr;
    const z = WATER.z + Math.sin(ang) * rr;
    const d = waterDepth(x, z);
    if (d < 0.08 || d > 0.9) continue;
    lilyTransforms.push({ x, y: WATER_LEVEL + 0.03, z, ry: rng() * Math.PI, sx: 0.8 + rng() * 0.7, sy: 0.8 + rng() * 0.7, sz: 0.8 + rng() * 0.7 });
    lilyColors.push(new THREE.Color().setHSL(0.27 + rng() * 0.05, 0.4 + rng() * 0.2, 0.32 + rng() * 0.1));
    placed++;
  }
  lilies.count = placed;
  scatterInstances(lilies, lilyTransforms, lilyColors);
  lilies.rotation.x = -Math.PI / 2;
  lilies.renderOrder = 3;
  scene.add(lilies);

  // ---- Vegetação espalhada ----------------------------------------------
  const trees = scatterTrees(scene, rng, colliders);
  const rocks = scatterRocks(scene, rng, colliders);
  const bushes = scatterBushes(scene, rng);
  const grass = scatterGrass(scene, rng);
  const flowers = scatterFlowers(scene, rng);

  // ---- Nuvens ------------------------------------------------------------
  const cloudGroup = new THREE.Group();
  const cloudMesh = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial({ color: 0xd7b0d8, transparent: true, opacity: 0.42, depthWrite: false, fog: false }),
    40,
  );
  const cloudTransforms = [];
  for (let c = 0; c < 10; c++) {
    const cx = (rng() - 0.5) * 220;
    const cz = (rng() - 0.5) * 220;
    const cy = 44 + rng() * 26;
    const blobs = 3 + Math.floor(rng() * 3);
    for (let b = 0; b < blobs; b++) {
      cloudTransforms.push({
        x: cx + (rng() - 0.5) * 14,
        y: cy + (rng() - 0.5) * 3,
        z: cz + (rng() - 0.5) * 14,
        ry: rng() * Math.PI,
        sx: 5 + rng() * 7,
        sy: 2.2 + rng() * 3,
        sz: 4 + rng() * 6,
      });
    }
  }
  scatterInstances(cloudMesh, cloudTransforms, null);
  cloudMesh.castShadow = false;
  cloudGroup.add(cloudMesh);
  scene.add(cloudGroup);

  // ---- Trilhas de pedra --------------------------------------------------
  const stones = buildTrailStones(scene, rng);

  // ---- Pontos de interesse ----------------------------------------------
  const fires = [];
  const hangingLights = [];
  const shards = [];
  buildRuins(scene, rng, colliders, fires);
  buildPondShore(scene, rng);
  buildGiantTree(scene, rng, colliders, hangingLights);
  buildTower(scene, rng, colliders, hangingLights);
  buildStandingStones(scene, rng, colliders, shards);
  buildSpawnSign(scene, rng, colliders);

  // ---- Vaga-lumes, poeira e folhas -----------------------------------------
  const fireflies = buildFireflies(scene, rng);
  const motes = buildMotes(scene, rng);
  const leaves = buildFallingLeaves(scene, rng);

  // ---- Ambiente ----------------------------------------------------------
  const grassMat = grass.material;
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float windPhase = instanceMatrix[3].x * 0.35 + instanceMatrix[3].z * 0.27;
          transformed.x += sin(uTime * 1.9 + windPhase) * 0.16 * max(transformed.y, 0.0);
          transformed.z += cos(uTime * 1.5 + windPhase * 1.34) * 0.08 * max(transformed.y, 0.0);
        #endif`,
      );
    grassMat.userData.shader = shader;
  };
  grassMat.customProgramCacheKey = () => 'grass-wind-1';

  return {
    colliders,
    discovered,
    terrain,
    water,
    ripples,
    lilies,
    trees,
    rocks,
    bushes,
    grass,
    flowers,
    stones,
    cloudGroup,
    fireflies,
    motes,
    leaves,
    fires,
    hangingLights,
    shards,
    sun,
    sunGlow,
    sky,
    updateAmbient(dt, time, camera) {
      sky.position.copy(camera.position);
      sunGlow.position.copy(camera.position).addScaledVector(SUN_DIR, 340);
      if (grassMat.userData.shader) grassMat.userData.shader.uniforms.uTime.value = time;

      // Fogo.
      for (const f of fires) {
        const flicker = 0.82 + Math.sin(time * 9 + f.phase) * 0.1 + Math.sin(time * 17 + f.phase * 2) * 0.08;
        f.mesh.scale.setScalar(f.base * flicker);
        if (f.light) f.light.intensity = f.lightBase * flicker;
      }

      // Ripples no lago.
      for (const r of ripples) {
        const p = (time * 0.14 + r.phase) % 1;
        const s = 0.4 + p * 8.5;
        r.mesh.scale.setScalar(s);
        r.mesh.material.opacity = Math.sin(Math.PI * p) * 0.22;
      }

      water.position.y = WATER_LEVEL + 0.02 + Math.sin(time * 0.9) * 0.02;
      cloudGroup.rotation.y = time * 0.006;

      // Vaga-lumes.
      const fp = fireflies.geometry.attributes.position;
      const base = fireflies.userData.base;
      for (let i = 0; i < fp.count; i++) {
        const b = base[i];
        fp.setXYZ(
          i,
          b.x + Math.sin(time * 0.5 + b.phase) * 0.9,
          b.y + Math.sin(time * 0.8 + b.phase * 2.3) * 0.5,
          b.z + Math.cos(time * 0.4 + b.phase * 1.7) * 0.9,
        );
      }
      fp.needsUpdate = true;

      // Poeira dourada flutuando no ar.
      const mp = motes.geometry.attributes.position;
      const mb = motes.userData.base;
      for (let i = 0; i < mp.count; i++) {
        const b = mb[i];
        mp.setXYZ(
          i,
          b.x + Math.sin(time * 0.35 + b.phase) * 1.6,
          b.y + Math.sin(time * 0.55 + b.phase * 2.1) * 0.9,
          b.z + Math.cos(time * 0.3 + b.phase * 1.4) * 1.6,
        );
      }
      mp.needsUpdate = true;

      // Folhas caindo.
      const lp = leaves.geometry.attributes.position;
      const lb = leaves.userData.base;
      for (let i = 0; i < lp.count; i++) {
        const b = lb[i];
        const drop = (time * b.speed + b.phase) % 1;
        lp.setXYZ(
          i,
          b.x + Math.sin(time * 0.8 + b.phase * 9) * b.sway,
          b.ground + 0.2 + (1 - drop) * 9.0,
          b.z + Math.cos(time * 0.6 + b.phase * 7) * b.sway * 0.6,
        );
      }
      lp.needsUpdate = true;

      // Lanternas e cristais.
      for (const l of hangingLights) {
        l.mesh.rotation.z = Math.sin(time * 1.2 + l.phase) * 0.12;
        if (l.light) l.light.intensity = l.lightBase * (0.85 + Math.sin(time * 7 + l.phase) * 0.15);
      }
      for (const s of shards) {
        s.mesh.rotation.y += dt * 0.5;
        s.mesh.position.y = s.baseY + Math.sin(time * 1.4 + s.phase) * 0.35;
      }

      // Revoada silenciosa.
      for (const c of crows) {
        const a = time * c.speed + c.phase;
        c.group.position.set(Math.cos(a) * c.radius, c.height + Math.sin(time * 0.6 + c.phase) * 1.2, Math.sin(a) * c.radius * 0.82);
        c.group.rotation.y = -a + Math.PI * 0.5;
        c.group.rotation.z = Math.sin(time * 0.9 + c.phase) * 0.12;
        const flap = Math.sin(time * 7.5 + c.bob) * 0.7;
        c.wr.rotation.z = flap;
        c.wl.rotation.z = -flap;
      }
    },
  };
}

function rejectScatter(x, z, margin = 0) {
  const d = waterDepth(x, z);
  if (d > 0.02) return true;
  if (Math.hypot(x - WATER.x, z - WATER.z) < WATER.radius + margin) return true;
  if (distanceToPaths(x, z) < 2.0 + margin) return true;
  if (inClearing(x, z, margin)) return true;
  const slope = Math.hypot(terrainHeight(x + 1, z) - terrainHeight(x, z), terrainHeight(x, z + 1) - terrainHeight(x, z));
  if (slope > 1.3) return true;
  return false;
}

function scatterTrees(scene, rng, colliders) {
  const trunkGeo = new THREE.CylinderGeometry(0.32, 0.52, 2.8, 6);
  trunkGeo.translate(0, 1.4, 0);
  const broadGeo = new THREE.IcosahedronGeometry(1, 0);
  const pineGeo = new THREE.ConeGeometry(1, 2.3, 7);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, map: makePS1NoiseTexture(21, 2), roughness: 0.9, flatShading: true });
  const broadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makePS1NoiseTexture(22, 2), roughness: 1, flatShading: true });
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makePS1NoiseTexture(23, 2), roughness: 1, flatShading: true });

  const trunkTransforms = [];
  const trunkColors = [];
  const broadTransforms = [];
  const broadColors = [];
  const pineTransforms = [];
  const pineColors = [];

  const broadColorsArr = [0x435f3c, 0x566d43, 0x6b7446, 0x8a6a4f, 0x9a5c52];
  const pineColorsArr = [0x2c4a45, 0x34564c, 0x263f3f];
  const trunkColorsArr = [0x5f4238, 0x6d4c40, 0x52382f];

  let broadCount = 0;
  let pineCount = 0;
  const attempts = 520;
  for (let i = 0; i < attempts; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * 80;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    if (rejectScatter(x, z, 0.2)) continue;
    if (Math.hypot(x, z - 38) < 6) continue;
    const y = terrainHeight(x, z);
    if (y > 12) continue;

    const isPine = rng() < 0.3;
    const s = 0.85 + rng() * 0.85;
    const sx = 0.8 + rng() * 0.5;
    const sz = 0.8 + rng() * 0.5;
    const ry = rng() * Math.PI;
    const trunkColor = new THREE.Color(trunkColorsArr[Math.floor(rng() * trunkColorsArr.length)]);
    trunkTransforms.push({ x, y: y - 0.06, z, ry, sx, sy: s, sz });
    trunkColors.push(trunkColor);

    if (isPine) {
      const col = new THREE.Color(pineColorsArr[Math.floor(rng() * pineColorsArr.length)]);
      for (let k = 0; k < 3; k++) {
        const cy = y + 2.4 * s + k * 1.5 * s;
        const cs = (1.9 - k * 0.35) * s;
        pineTransforms.push({ x, y: cy, z, ry: ry + k * 0.5, sx: cs, sy: cs * 1.5, sz: cs });
        pineColors.push(col);
      }
      pineCount++;
      colliders.push({ x, z, r: 0.42 * sx });
    } else {
      const col = new THREE.Color(broadColorsArr[Math.floor(rng() * broadColorsArr.length)]);
      const blobDefs = [
        [0, 3.4, 0, 1.5, 1.3],
        [-0.9, 3.0, 0.4, 1.15, 1.0],
        [0.9, 3.0, -0.4, 1.15, 1.0],
      ];
      for (const [ox, oy, oz, sx2, sy2] of blobDefs) {
        broadTransforms.push({
          x: x + ox * s,
          y: y + oy * s,
          z: z + oz * s,
          ry: rng() * Math.PI,
          sx: sx2 * s,
          sy: sy2 * s,
          sz: sx2 * s,
        });
        broadColors.push(col);
      }
      broadCount++;
      colliders.push({ x, z, r: 0.62 * sx });
    }
  }

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trunkTransforms.length);
  scatterInstances(trunks, trunkTransforms, trunkColors);
  trunks.castShadow = true;
  trunks.receiveShadow = true;
  scene.add(trunks);

  const broads = new THREE.InstancedMesh(broadGeo, broadMat, broadTransforms.length);
  scatterInstances(broads, broadTransforms, broadColors);
  broads.castShadow = true;
  broads.receiveShadow = true;
  scene.add(broads);

  const pines = new THREE.InstancedMesh(pineGeo, pineMat, pineTransforms.length);
  scatterInstances(pines, pineTransforms, pineColors);
  pines.castShadow = true;
  pines.receiveShadow = true;
  scene.add(pines);

  return { trunks, broads, pines, broadCount, pineCount };
}

function scatterRocks(scene, rng, colliders) {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makePS1NoiseTexture(24, 2), roughness: 0.95, flatShading: true });
  const transforms = [];
  const colors = [];
  const rockColors = [0x77708a, 0x666078, 0x8a8298, 0x59536b];
  for (let i = 0; i < 160; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * 72;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    if (rejectScatter(x, z, 0.4)) continue;
    const y = terrainHeight(x, z);
    const sx = 0.4 + rng() * 1.5;
    const sz = 0.4 + rng() * 1.5;
    const sy = 0.3 + rng() * 0.9;
    transforms.push({ x, y: y + sy * 0.28, z, rx: rng() * 0.4 - 0.2, ry: rng() * Math.PI, rz: rng() * 0.4 - 0.2, sx, sy, sz });
    colors.push(new THREE.Color(rockColors[Math.floor(rng() * rockColors.length)]));
    if (Math.max(sx, sz) > 0.7) colliders.push({ x, z, r: Math.max(sx, sz) * 0.72 });
  }
  const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
  scatterInstances(mesh, transforms, colors);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function scatterBushes(scene, rng) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makePS1NoiseTexture(25, 2), roughness: 1, flatShading: true });
  const transforms = [];
  const colors = [];
  const bushColors = [0x46543c, 0x5a6843, 0x6f7650, 0x7a5a5a];
  for (let i = 0; i < 90; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * 70;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    if (rejectScatter(x, z, 0.1)) continue;
    const y = terrainHeight(x, z);
    const s = 0.45 + rng() * 0.6;
    transforms.push({ x, y: y + s * 0.3, z, ry: rng() * Math.PI, sx: s, sy: s * 0.8, sz: s });
    colors.push(new THREE.Color(bushColors[Math.floor(rng() * bushColors.length)]));
  }
  const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
  scatterInstances(mesh, transforms, colors);
  mesh.castShadow = true;
  scene.add(mesh);
  return mesh;
}

function scatterGrass(scene, rng) {
  const geo = makeGrassGeometry(7);
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true, side: THREE.DoubleSide });
  const transforms = [];
  const colors = [];
  const grassTints = [0x455f3c, 0x5f7446, 0x7b8050, 0x4e6140, 0x817a54];
  for (let i = 0; i < 9000; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * 70;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    if (waterDepth(x, z) > 0.02) continue;
    if (distanceToPaths(x, z) < 0.55) continue;
    if (Math.hypot(x + 12, z - 1) < 4.5) continue;
    if (Math.hypot(x, z - 38) < 2.6) continue;
    if (inClearing(x, z, 0.0)) continue;
    const y = terrainHeight(x, z);
    const slope = Math.hypot(terrainHeight(x + 1, z) - y, terrainHeight(x, z + 1) - y);
    if (slope > 1.0) continue;
    const s = 0.7 + rng() * 0.75;
    transforms.push({ x, y: y - 0.02, z, ry: rng() * Math.PI, sx: s, sy: s, sz: s });
    colors.push(new THREE.Color(grassTints[Math.floor(rng() * grassTints.length)]));
  }
  const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
  scatterInstances(mesh, transforms, colors);
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function scatterFlowers(scene, rng) {
  const stemGeo = new THREE.CylinderGeometry(0.012, 0.02, 0.5, 4);
  stemGeo.translate(0, 0.25, 0);
  const headGeo = new THREE.IcosahedronGeometry(0.07, 0);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x5d7d3c, roughness: 0.9 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true });
  const stems = [];
  const heads = [];
  const headColors = [];
  const flowerColors = [0xf4e4ba, 0xe8b6a2, 0xe0bf55, 0xb7a5cf, 0xf2f2f2];
  for (let i = 0; i < 320; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * 64;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    if (waterDepth(x, z) > 0.02 || distanceToPaths(x, z) < 1.1 || inClearing(x, z, 0.4)) continue;
    const y = terrainHeight(x, z);
    const s = 0.8 + rng() * 0.7;
    stems.push({ x, y: y + 0.25 * s, z, ry: rng() * Math.PI, sx: s, sy: s, sz: s });
    heads.push({ x, y: y + 0.5 * s, z, ry: rng() * Math.PI, sx: s, sy: s * 0.7, sz: s });
    headColors.push(new THREE.Color(flowerColors[Math.floor(rng() * flowerColors.length)]));
  }
  const stemMesh = new THREE.InstancedMesh(stemGeo, stemMat, stems.length);
  scatterInstances(stemMesh, stems, null);
  stemMesh.castShadow = false;
  scene.add(stemMesh);
  const headMesh = new THREE.InstancedMesh(headGeo, headMat, heads.length);
  scatterInstances(headMesh, heads, headColors);
  scene.add(headMesh);
  return { stems: stemMesh, heads: headMesh };
}

function buildTrailStones(scene, rng) {
  const geo = new THREE.CylinderGeometry(0.42, 0.47, 0.07, 6);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: makePS1NoiseTexture(26, 1.5), roughness: 0.95, flatShading: true });
  const transforms = [];
  const colors = [];
  const stoneColors = [0x9b90a4, 0x8a8194, 0xaaa0b2, 0x7f768b];
  const normal = new THREE.Vector3();
  for (const path of PATHS) {
    const pts = path.map((p) => new THREE.Vector3(p[0], 0, p[1]));
    const curve = new THREE.CatmullRomCurve3(pts);
    const total = curve.getLength();
    const count = Math.floor(total / 1.35);
    for (let i = 0; i < count; i++) {
      const t = (i / Math.max(1, count - 1));
      const pt = curve.getPointAt(t);
      const jx = (rng() - 0.5) * 0.5;
      const jz = (rng() - 0.5) * 0.5;
      const x = pt.x + jx;
      const z = pt.z + jz;
      if (waterDepth(x, z) > 0.02) continue;
      const y = surfaceHeight(x, z) + 0.03;
      terrainNormal(x, z, normal);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal);
      const e = new THREE.Euler().setFromQuaternion(q);
      const sx = 0.7 + rng() * 0.8;
      const sz = 0.7 + rng() * 0.8;
      transforms.push({ x, y, z, rx: e.x, ry: e.y, rz: e.z, sx, sy: 1, sz });
      colors.push(new THREE.Color(stoneColors[Math.floor(rng() * stoneColors.length)]));
    }
  }
  const mesh = new THREE.InstancedMesh(geo, mat, transforms.length);
  scatterInstances(mesh, transforms, colors);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function makeBannerTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 128, 256);
  ctx.fillStyle = '#5b2430';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(128, 0);
  ctx.lineTo(128, 216);
  ctx.lineTo(64, 236);
  ctx.lineTo(0, 216);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#d8c3a0';
  ctx.font = 'bold 40px Georgia';
  ctx.textAlign = 'center';
  ctx.fillText('⟐', 64, 96);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildRuins(scene, rng, colliders, fires) {
  const g = new THREE.Group();
  const cx = -12, cz = 1;
  const y = terrainHeight(cx, cz);
  g.position.set(cx, y, cz);
  const stone = new THREE.MeshStandardMaterial({ color: 0x9a93ab, roughness: 0.95, flatShading: true });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x746c86, roughness: 0.95, flatShading: true });

  const cols = [
    { ang: 10, h: 4.1 },
    { ang: 70, h: 4.5 },
    { ang: 130, h: 4.5 },
    { ang: 190, h: 2.2 },
    { ang: 250, h: 3.9 },
    { ang: 310, h: 3.3 },
  ];
  const colPositions = [];
  for (const c of cols) {
    const a = (c.ang * Math.PI) / 180;
    const px = Math.cos(a) * 5.3;
    const pz = Math.sin(a) * 5.3;
    colPositions.push({ x: px, z: pz, h: c.h, a });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.78, c.h, 7), stone);
    shaft.position.set(px, c.h / 2, pz);
    shaft.castShadow = true;
    g.add(shaft);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.35, 1.5), stoneDark);
    cap.position.set(px, c.h + 0.17, pz);
    cap.castShadow = true;
    g.add(cap);
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.28, 1.6), stoneDark);
    base.position.set(px, 0.14, pz);
    base.castShadow = true;
    g.add(base);
    colliders.push({ x: cx + px, z: cz + pz, r: 1.05 });
  }

  // Viga (lintel) entre as colunas da frente e bandeira.
  const A = colPositions[1];
  const B = colPositions[2];
  const mx = (A.x + B.x) / 2;
  const mz = (A.z + B.z) / 2;
  const dx = B.x - A.x;
  const dz = B.z - A.z;
  const len = Math.hypot(dx, dz);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(len, 0.45, 1.2), stoneDark);
  lintel.position.set(mx, 4.5 + 0.5, mz);
  lintel.rotation.y = -Math.atan2(dz, dx);
  lintel.castShadow = true;
  g.add(lintel);

  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry(1.1, 1.9),
    new THREE.MeshStandardMaterial({ map: makeBannerTexture(), roughness: 0.9, side: THREE.DoubleSide, transparent: true }),
  );
  banner.position.set(mx, 4.5 + 0.5 - 1.05, mz);
  banner.castShadow = true;
  g.add(banner);

  // Fogueira central.
  const fireR = 0.9;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), stoneDark);
    rock.position.set(Math.cos(a) * fireR, 0.15, Math.sin(a) * fireR);
    rock.rotation.set(rng() * 0.5, rng() * Math.PI, rng() * 0.5);
    rock.castShadow = true;
    g.add(rock);
  }
  const flameMat1 = new THREE.MeshBasicMaterial({ color: 0xff7b2b });
  const flameMat2 = new THREE.MeshBasicMaterial({ color: 0xffb24a });
  const flameMat3 = new THREE.MeshBasicMaterial({ color: 0xffe07a });
  const flame1 = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.9, 6), flameMat1);
  flame1.position.y = 0.5;
  flame1.scale.setScalar(1);
  const flame2 = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.7, 6), flameMat2);
  flame2.position.y = 0.62;
  flame2.scale.setScalar(1);
  const flame3 = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.5, 6), flameMat3);
  flame3.position.y = 0.6;
  flame3.scale.setScalar(1);
  const flameGroup = new THREE.Group();
  flameGroup.add(flame1, flame2, flame3);
  g.add(flameGroup);
  const light = new THREE.PointLight(0xff9a4a, 22, 16, 2);
  light.position.y = 1.1;
  g.add(light);
  fires.push({ mesh: flameGroup, base: 1, light, lightBase: 22, phase: rng() * 6 });

  colliders.push({ x: cx, z: cz, r: 0.9 });
  scene.add(g);
}

function buildPondShore(scene, rng) {
  const g = new THREE.Group();
  const y = WATER_LEVEL;
  g.position.set(WATER.x, 0, WATER.z);
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x6b8a3e, roughness: 0.9 });
  for (let i = 0; i < 40; i++) {
    const a = rng() * Math.PI * 2;
    const rr = WATER.radius - 1 + rng() * 1.5;
    const x = Math.cos(a) * rr;
    const z = Math.sin(a) * rr;
    if (waterDepth(WATER.x + x, WATER.z + z) > 0.25) continue;
    const reed = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 1.2 + rng() * 0.9, 4), reedMat);
    reed.position.set(x, y - terrainHeight(WATER.x + x, WATER.z + z) + 0.6, z);
    reed.castShadow = true;
    g.add(reed);
  }
  scene.add(g);
}

function buildGiantTree(scene, rng, colliders, hangingLights) {
  const g = new THREE.Group();
  const x = -25, z = -11;
  const y = terrainHeight(x, z);
  g.position.set(x, y, z);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x564236, roughness: 0.9, flatShading: true });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 2.0, 9, 7), trunkMat);
  trunk.position.y = 4.5;
  trunk.rotation.z = 0.04;
  trunk.castShadow = true;
  g.add(trunk);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rng() * 0.3;
    const root = new THREE.Mesh(new THREE.ConeGeometry(0.5, 2.6, 5), trunkMat);
    root.position.set(Math.cos(a) * 1.5, 0.4, Math.sin(a) * 1.5);
    root.rotation.set(Math.sin(a) * 0.8, -a, Math.cos(a) * 0.8);
    root.castShadow = true;
    g.add(root);
  }

  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  const leafDefs = [
    [0, 11.5, 0, 5.2, 3.8],
    [-2.4, 10.2, 0.8, 3.2, 2.6],
    [2.4, 10.2, -0.8, 3.2, 2.6],
    [0, 9.4, 2.8, 3.0, 2.4],
    [0, 9.4, -2.8, 3.0, 2.4],
    [-1.2, 13.4, 0, 3.4, 2.4],
  ];
  const leafColors = [0x435f3c, 0x566d43, 0x6b7446, 0x8a6a4f];
  for (const [ox, oy, oz, sx, sy] of leafDefs) {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), leafMat);
    mesh.position.set(ox, oy, oz);
    mesh.scale.set(sx, sy, sx);
    mesh.material = leafMat.clone();
    mesh.material.color.set(leafColors[Math.floor(rng() * leafColors.length)]);
    mesh.castShadow = true;
    g.add(mesh);
  }

  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  lantern.position.set(0, 8.2, 0.6);
  const light = new THREE.PointLight(0xffb45a, 12, 14, 2);
  light.position.set(0, 7.8, 0.6);
  g.add(lantern, light);
  hangingLights.push({ mesh: lantern, light, lightBase: 12, phase: rng() * 6 });

  colliders.push({ x, z, r: 2.6 });
  scene.add(g);
}

function buildTower(scene, rng, colliders, hangingLights) {
  const g = new THREE.Group();
  const x = 11, z = -18;
  const y = terrainHeight(x, z);
  g.position.set(x, y, z);
  const wood = new THREE.MeshStandardMaterial({ color: 0x5e4340, roughness: 0.85, flatShading: true });
  const woodDark = new THREE.MeshStandardMaterial({ color: 0x3f2d32, roughness: 0.9, flatShading: true });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2f2438, roughness: 0.95, flatShading: true });

  const legOffsets = [[-1.6, -1.6], [1.6, -1.6], [1.6, 1.6], [-1.6, 1.6]];
  for (const [ox, oz] of legOffsets) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 6.2, 5), wood);
    leg.position.set(ox, 3.1, oz);
    leg.rotation.x = -ox * 0.06;
    leg.rotation.z = oz * 0.06;
    leg.castShadow = true;
    g.add(leg);
  }
  const platform = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.25, 4.4), wood);
  platform.position.y = 6.1;
  platform.castShadow = true;
  g.add(platform);

  for (const [ox, oz] of [[-1.9, -1.9], [1.9, -1.9], [1.9, 1.9], [-1.9, 1.9]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.9, 4), woodDark);
    post.position.set(ox, 6.55, oz);
    post.castShadow = true;
    g.add(post);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.12, 0.12), wood);
  rail.position.y = 7.0;
  g.add(rail);
  const rail2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 4.4), wood);
  rail2.position.y = 7.0;
  g.add(rail2);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 1.9, 4), roofMat);
  roof.position.y = 8.2;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  g.add(roof);
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), new THREE.MeshStandardMaterial({ color: 0xb23a3a, side: THREE.DoubleSide, roughness: 0.9 }));
  flag.position.set(0, 9.4, 1.6);
  g.add(flag);

  const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  lantern.position.set(0, 5.2, 0);
  const light = new THREE.PointLight(0xffb45a, 12, 14, 2);
  light.position.set(0, 4.6, 0);
  g.add(lantern, light);
  hangingLights.push({ mesh: lantern, light, lightBase: 12, phase: rng() * 6 });

  colliders.push({ x, z, r: 2.1 });
  scene.add(g);
}

function buildStandingStones(scene, rng, colliders, shards) {
  const g = new THREE.Group();
  const x = -4, z = -30;
  const y = terrainHeight(x, z);
  g.position.set(x, y, z);
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x857d96, roughness: 0.95, flatShading: true });

  const dais = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.8, 0.4, 12), stoneMat);
  dais.position.y = 0.2;
  dais.castShadow = true;
  dais.receiveShadow = true;
  g.add(dais);
  colliders.push({ x, z, r: 2.6 });

  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    const px = Math.cos(a) * 4.6;
    const pz = Math.sin(a) * 4.6;
    const h = 3.2 + rng() * 1.6;
    const stone = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, h, 5), stoneMat);
    stone.position.set(px, h / 2, pz);
    stone.rotation.z = (rng() - 0.5) * 0.2;
    stone.rotation.x = (rng() - 0.5) * 0.2;
    stone.castShadow = true;
    g.add(stone);
    colliders.push({ x: x + px, z: z + pz, r: 0.85 });
  }

  const shard = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.5, 0),
    new THREE.MeshStandardMaterial({ color: 0x9ad8d0, roughness: 0.2, metalness: 0.1, emissive: 0x2a7f7a, emissiveIntensity: 0.8, flatShading: true }),
  );
  shard.scale.set(0.8, 1.7, 0.8);
  shard.position.y = 2.6;
  shard.castShadow = true;
  g.add(shard);
  const light = new THREE.PointLight(0x8fd8d0, 14, 16, 2);
  light.position.y = 2.8;
  g.add(light);
  shards.push({ mesh: shard, baseY: 2.6, phase: rng() * 6, light });

  scene.add(g);
}

function buildSpawnSign(scene, rng, colliders) {
  const g = new THREE.Group();
  const x = 2.6, z = 35.2;
  const y = terrainHeight(x, z);
  g.position.set(x, y, z);
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2f, roughness: 0.9, flatShading: true });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 3.0, 5), wood);
  post.position.y = 1.5;
  post.castShadow = true;
  g.add(post);

  const labels = [
    { text: 'RUÍNAS  ←', y: 2.7, ry: 0 },
    { text: 'LAGO  →', y: 2.1, ry: 0 },
    { text: 'TORRE  ↑', y: 1.5, ry: 0 },
  ];
  for (const l of labels) {
    const tex = makeSignTexture(l.text);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.5), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    board.position.set(0.2, l.y, 0);
    board.rotation.y = l.ry;
    board.castShadow = true;
    g.add(board);
  }
  g.rotation.y = 0.15;
  colliders.push({ x, z, r: 0.35 });
  scene.add(g);
}

function makeSignTexture(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 76;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#b98b55';
  ctx.fillRect(0, 0, 256, 76);
  ctx.strokeStyle = '#5a3a22';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 70);
  ctx.fillStyle = '#3d2416';
  ctx.font = 'bold 30px Georgia';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 40);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function buildFireflies(scene, rng) {
  const count = 90;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const base = [];
  for (let i = 0; i < count; i++) {
    let x, z;
    const group = Math.floor(rng() * 3);
    if (group === 0) {
      x = WATER.x + (rng() - 0.5) * 20;
      z = WATER.z + (rng() - 0.5) * 20;
    } else if (group === 1) {
      x = -25 + (rng() - 0.5) * 14;
      z = -11 + (rng() - 0.5) * 14;
    } else {
      x = (rng() - 0.5) * 100;
      z = (rng() - 0.5) * 100;
    }
    const yy = surfaceHeight(x, z) + 1 + rng() * 2.2;
    positions.set([x, yy, z], i * 3);
    base.push({ x, y: yy, z, phase: rng() * 6.28 });
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffe9a0,
    size: 0.12,
    map: radialSpriteTexture(0, 0.5, '#fff4c0'),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.base = base;
  scene.add(points);
  return points;
}

function buildMotes(scene, rng) {
  const count = 260;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const base = [];
  for (let i = 0; i < count; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = Math.sqrt(rng()) * 62;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    const yy = surfaceHeight(x, z) + 0.8 + rng() * 5;
    positions.set([x, yy, z], i * 3);
    base.push({ x, y: yy, z, phase: rng() * 6.28 });
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xffdfae,
    size: 0.22,
    map: radialSpriteTexture(0, 0.5, '#ffe8bb'),
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.base = base;
  scene.add(points);
  return points;
}

function buildFallingLeaves(scene, rng) {
  const count = 70;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const base = [];
  const palette = [0xd18e77, 0xc87860, 0xd4b06a, 0xa88258, 0xb77c9a];
  const tmp = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const ang = rng() * Math.PI * 2;
    const rr = 6 + Math.sqrt(rng()) * 58;
    const x = Math.cos(ang) * rr;
    const z = Math.sin(ang) * rr;
    const ground = surfaceHeight(x, z);
    base.push({ x, z, ground, phase: rng(), speed: 0.035 + rng() * 0.05, sway: 0.5 + rng() * 1.2 });
    positions.set([x, ground + rng() * 7, z], i * 3);
    tmp.set(palette[Math.floor(rng() * palette.length)]);
    colors.set([tmp.r, tmp.g, tmp.b], i * 3);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mat = new THREE.PointsMaterial({
    size: 0.28,
    map: makeLeafSpriteTexture(),
    vertexColors: true,
    transparent: true,
    alphaTest: 0.25,
    depthWrite: false,
    sizeAttenuation: true,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.userData.base = base;
  scene.add(points);
  return points;
}
