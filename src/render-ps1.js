// Renderizador WebGL, cena principal e pós-processamento PS1 (dither/grão).
import * as THREE from 'three';
import { BASE_FOV } from './config.js';
import { shared } from './state.js';
import { hudTexture, drawHud } from './hud.js';

export const canvas = document.querySelector('#game-canvas');
shared.canvas = canvas;

// ---- Renderizador e cena ------------------------------------------------
export const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.13;
renderer.outputColorSpace = THREE.SRGBColorSpace;
shared.renderer = renderer;

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.1, 700);
camera.position.set(0, 16, 42);
shared.scene = scene;
shared.camera = camera;

// ---- Pós-processamento PS1 (baixa resolução + dither + grão) ------------
export const psTarget = new THREE.WebGLRenderTarget(1, 1, {
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
  type: THREE.HalfFloatType,
  depthBuffer: true,
  stencilBuffer: false,
});
export const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
postCamera.position.z = 1;
export const postScene = new THREE.Scene();
export const postMaterial = new THREE.ShaderMaterial({
  uniforms: {
    tDiffuse: { value: psTarget.texture },
    tHud: { value: hudTexture },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uTime: { value: 0 },
    uColorLevels: { value: 24 },
    uGrain: { value: 0.085 },
    uVignette: { value: 0.42 },
  },
  depthTest: false,
  depthWrite: false,
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tHud;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uColorLevels;
    uniform float uGrain;
    uniform float uVignette;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float bayer2(vec2 a) {
      a = floor(a);
      return fract(a.x / 2.0 + a.y * a.y * 0.75);
    }
    float bayer4(vec2 a) {
      return bayer2(0.5 * a) * 0.25 + bayer2(a);
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>

      // HUD 2D na mesma resolução lógica: compõe depois do colorspace e
      // antes do dither, para receber também dither, grão e vinheta.
      vec4 hud = texture2D(tHud, vUv);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, hud.rgb, hud.a);

      vec2 pix = floor(vUv * uResolution);
      // visual PS1: dithering + paleta reduzida
      float b = bayer4(pix);
      vec3 c = floor(gl_FragColor.rgb * uColorLevels + b) / uColorLevels;

      // grão de filme animado, preso ao pixel
      float n = hash(pix + floor(uTime * 20.0) * 31.7) - 0.5;
      c += n * uGrain;

      // leve vinheta
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot(q, q) * uVignette;

      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
});
postMaterial.toneMapped = true;
export const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMaterial);
postQuad.frustumCulled = false;
postScene.add(postQuad);

export function renderPS1(time) {
  drawHud();
  hudTexture.needsUpdate = true;
  renderer.setRenderTarget(psTarget);
  renderer.render(scene, camera);
  renderer.setRenderTarget(null);
  postMaterial.uniforms.uTime.value = time;
  renderer.render(postScene, postCamera);
}

// Ajuste de pós por fase (etapa 2): sem config, volta aos valores originais,
// para as outras fases e o menu não mudarem junto com o Porão.
export function setPostFx(post = null) {
  postMaterial.uniforms.uColorLevels.value = post?.colorLevels ?? 24;
  postMaterial.uniforms.uGrain.value = post?.grain ?? 0.085;
  postMaterial.uniforms.uVignette.value = post?.vignette ?? 0.42;
}
