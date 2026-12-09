import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import { MoveHorizontal } from 'lucide-react';
import {
  dimnessToAmbient,
  INSPECT_MODE_INDEX,
  LIGHTING_PRESETS,
} from '../constants/presets';
import type {
  AlightMaps,
  InspectMode,
  LightingPresetId,
  StudioControls,
} from '../types/alight';

export interface ExportClipOptions {
  includeWipe: boolean;
}

export interface AlightViewportHandle {
  startViralClipExport: (options: ExportClipOptions) => Promise<void>;
  replayReveal: () => void;
}

interface AlightViewportProps {
  maps: AlightMaps;
  presetId: LightingPresetId;
  controls: StudioControls;
  inspectMode: InspectMode;
  splitPos: number;
  onSplitPosChange: (pos: number) => void;
  onExportProgress: (progress: number | null) => void;
  onExportError?: (message: string) => void;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uAlbedo;
  uniform sampler2D uNormals;
  uniform sampler2D uDepth;
  uniform sampler2D uLifeMask;
  uniform sampler2D uWatermarkTex;

  uniform vec2 uResolution;
  uniform float uAspect;
  uniform float uDpr;
  uniform float uTime;

  // Primary & secondary lights
  uniform vec3 uLightPos;
  uniform vec3 uLightColor;
  uniform float uLightIntensity;

  uniform vec3 uLight2Pos;
  uniform vec3 uLight2Color;
  uniform float uLight2Intensity;

  // Material & studio uniforms
  uniform float uAmbient;
  uniform float uSpecularPower;
  uniform float uSpecularStrength;
  uniform float uFalloff;
  uniform float uEmissiveBoost;
  uniform float uShadowSoftness;
  uniform float uShadowReach;
  uniform float uMotionIntensity;
  uniform float uParallaxStrength;
  uniform vec2 uParallaxTarget;

  // G-Buffer inspector wipe
  uniform float uSplitPos;
  uniform int uInspectMode;
  uniform vec3 uDividerColor;

  // Watermark overlay (active during video export)
  uniform float uShowWatermark;
  uniform vec2 uWatermarkSize;

  varying vec2 vUv;

  // Interleaved gradient noise for banding-free 16-step soft shadows
  float interleavedGradientNoise(vec2 pixel) {
    return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
  }

  // 16-step screen-space heightfield ray-marched soft shadow through uDepth
  float computeHeightfieldShadow(vec2 uv, float surfaceZ, vec3 lightPos, vec3 n, vec3 L, float heightScale) {
    float noise = interleavedGradientNoise(gl_FragCoord.xy);
    vec2 rayXY = lightPos.xy - uv;
    float rayZ = lightPos.z - surfaceZ;
    float ndotl = max(dot(n, L), 0.0);
    float bias = 0.004 + 0.008 * (1.0 - ndotl);
    float shadow = 1.0;

    for (int i = 1; i <= 16; i++) {
      float t = (float(i) - 0.5 + (noise - 0.5) * 0.75) / 16.0;
      float march = t * uShadowReach;
      vec2 sampleUv = uv + rayXY * march;
      float sampleZ = surfaceZ + rayZ * march;

      if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) {
        break;
      }

      float occluderZ = texture2D(uDepth, sampleUv).r * heightScale;
      float depthDiff = occluderZ - sampleZ;

      // Contact-hardening penumbra that softens naturally with distance & uShadowSoftness
      float penumbra = max(0.006, (0.010 + uShadowSoftness * 0.085) * (0.30 + t * 1.45));
      float occl = smoothstep(bias, bias + penumbra, depthDiff);

      // Fade occlusion smoothly near the very end of the ray to prevent hard cutoff
      float endFade = 1.0 - smoothstep(0.82, 1.0, t);
      shadow = min(shadow, 1.0 - occl * 0.88 * endFade);
    }

    return clamp(shadow, 0.08, 1.0);
  }

  void main() {
    float rawDepth = texture2D(uDepth, vUv).r;
    vec3 rawLife = texture2D(uLifeMask, vUv).rgb;

    // 2.5D depth parallax + organic semantic life motion (Red=breathe, Green=sway)
    vec2 parallaxShift = (uParallaxTarget - 0.5) * (rawDepth - 0.45) * (0.048 * uParallaxStrength);
    float breathe = sin(uTime * 1.55) * 0.0032 * rawLife.r * uMotionIntensity;
    float sway = (
      sin(uTime * 2.15 + vUv.y * 9.0) * 0.65 +
      cos(uTime * 1.35 + vUv.x * 6.5) * 0.35
    ) * 0.0052 * rawLife.g * uMotionIntensity;

    vec2 uv = clamp(vUv - parallaxShift + vec2(sway, breathe), 0.001, 0.999);

    vec3 albedo = texture2D(uAlbedo, uv).rgb;
    float depth = texture2D(uDepth, uv).r;
    vec3 life = texture2D(uLifeMask, uv).rgb;

    // Exact camera-space normal decoding:
    vec3 n = texture2D(uNormals, uv).rgb * 2.0 - 1.0;
    n = normalize(vec3(-n.x, n.y, n.z));

    float heightScale = 0.28;
    float surfaceZ = depth * heightScale;
    vec2 aspectScale = vec2(uAspect, 1.0);

    // Subtle perspective view vector for realistic specular glints
    vec3 V = normalize(vec3((0.5 - uv.x) * uAspect * 0.38, (0.5 - uv.y) * 0.38, 1.0));

    // --- Primary Light (with 16-step heightfield ray-marched shadows + Blinn-Phong specular) ---
    vec3 toLight1 = vec3((uLightPos.xy - uv) * aspectScale, uLightPos.z - surfaceZ);
    float dist1 = length(toLight1);
    vec3 L1 = toLight1 / max(dist1, 0.0001);
    vec3 H1 = normalize(L1 + V);

    float atten1 = 1.0 / (1.0 + uFalloff * dist1 * dist1);
    float shadow1 = computeHeightfieldShadow(uv, surfaceZ, uLightPos, n, L1, heightScale);

    float diff1 = max(dot(n, L1), 0.0);
    float luma = dot(albedo, vec3(0.299, 0.587, 0.114));
    float specMask = 0.30 + 0.70 * clamp(luma * 1.35 + life.b * 1.15, 0.0, 1.5);
    float spec1 = pow(max(dot(n, H1), 0.0), uSpecularPower) * uSpecularStrength * specMask;

    // Grazing Fresnel glint on jewelry, eyes, metal
    float fresnel = pow(1.0 - max(dot(n, V), 0.0), 3.0);

    vec3 primaryContrib = (
      albedo * diff1 * uLightColor +
      uLightColor * spec1 * (1.0 + fresnel * 0.55)
    ) * uLightIntensity * atten1 * shadow1;

    // --- Secondary Light (Neon Cyber magenta rim / Candlelight warm bounce / Golden Hour sky fill) ---
    vec3 secondaryContrib = vec3(0.0);
    if (uLight2Intensity > 0.001) {
      vec3 toLight2 = vec3((uLight2Pos.xy - uv) * aspectScale, uLight2Pos.z - surfaceZ);
      float dist2 = length(toLight2);
      vec3 L2 = toLight2 / max(dist2, 0.0001);
      vec3 H2 = normalize(L2 + V);

      float atten2 = 1.0 / (1.0 + uFalloff * 0.85 * dist2 * dist2);
      float diff2 = max(dot(n, L2), 0.0);
      float spec2 = pow(max(dot(n, H2), 0.0), uSpecularPower * 0.85) * uSpecularStrength * specMask;
      float rimBoost = 1.0 + fresnel * 1.15;

      secondaryContrib = (
        albedo * diff2 * uLight2Color +
        uLight2Color * spec2 * rimBoost
      ) * uLight2Intensity * atten2;
    }

    // --- Ambient + Boosted Blue-Channel Emissive Glow ---
    // 4-tap optical bloom around self-illuminating pixels (eyes, fire, candles, magic)
    vec2 bloomStep = (3.5 / uResolution) * uDpr;
    float emissiveHalo = 0.25 * (
      texture2D(uLifeMask, clamp(uv + vec2(bloomStep.x, 0.0), 0.0, 1.0)).b +
      texture2D(uLifeMask, clamp(uv - vec2(bloomStep.x, 0.0), 0.0, 1.0)).b +
      texture2D(uLifeMask, clamp(uv + vec2(0.0, bloomStep.y), 0.0, 1.0)).b +
      texture2D(uLifeMask, clamp(uv - vec2(0.0, bloomStep.y), 0.0, 1.0)).b
    );

    float emissivePulse = 0.88 + 0.16 * sin(uTime * 2.5 + uv.x * 3.5);
    vec3 emissiveTint = max(albedo * 1.35, vec3(0.28, 0.24, 0.20));
    vec3 emissive = emissiveTint * (life.b * 1.2 + emissiveHalo * 0.72) * uEmissiveBoost * emissivePulse;

    vec3 ambient = albedo * uAmbient;
    vec3 litColor = ambient + primaryContrib + secondaryContrib + emissive;

    // Gentle highlight roll-off (Reinhard-inspired soft shoulder above 0.85)
    vec3 finalColor = litColor / (1.0 + max(litColor - 0.88, 0.0) * 0.35);

    // --- G-Buffer Inspector Wipe (runs at 60fps in-shader & captured in exports) ---
    if (uInspectMode > 0) {
      if (vUv.x < uSplitPos) {
        if (uInspectMode == 1) {
          finalColor = texture2D(uNormals, uv).rgb;
        } else if (uInspectMode == 2) {
          finalColor = vec3(depth);
        } else if (uInspectMode == 3) {
          finalColor = life;
        }
      }

      if (uSplitPos > 0.002 && uSplitPos < 0.998) {
        float pxDist = abs(vUv.x - uSplitPos) * uResolution.x;
        float coreLine = smoothstep(2.0 * uDpr, 0.4 * uDpr, pxDist);
        float haloGlow = exp(-pxDist / (7.5 * uDpr)) * 0.55;
        finalColor = mix(finalColor, uDividerColor, clamp(haloGlow, 0.0, 0.65));
        finalColor = mix(finalColor, vec3(1.0, 0.98, 0.92), coreLine);
      }
    }

    // --- Subtle Bottom-Right Watermark during Video Recording ---
    if (uShowWatermark > 0.5) {
      float pad = 14.0 * uDpr;
      vec2 wmOrigin = vec2(uResolution.x - uWatermarkSize.x - pad, pad);
      vec2 wmUv = (gl_FragCoord.xy - wmOrigin) / uWatermarkSize;
      if (wmUv.x >= 0.0 && wmUv.x <= 1.0 && wmUv.y >= 0.0 && wmUv.y <= 1.0) {
        vec4 wm = texture2D(uWatermarkTex, wmUv);
        finalColor = mix(finalColor, wm.rgb, wm.a);
      }
    }

    gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), 1.0);
  }
`;

const REVEAL_DURATION_MS = 1800;
const EXPORT_DURATION_MS = 6000;

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function loadBase64Texture(b64: string, isSRGB: boolean): THREE.Texture {
  const tex = new THREE.Texture();
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;

  const img = new Image();
  img.onload = () => {
    tex.image = img;
    tex.needsUpdate = true;
  };
  img.src = `data:image/png;base64,${b64}`;
  return tex;
}

function createWatermarkTexture(dpr: number): {
  texture: THREE.CanvasTexture;
  pixelWidth: number;
  pixelHeight: number;
} {
  const cssWidth = 200;
  const cssHeight = 24;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);

  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    ctx.font =
      '500 12px Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillText('github.com/harslan/alight', cssWidth - 2, cssHeight / 2);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;

  return {
    texture,
    pixelWidth: canvas.width,
    pixelHeight: canvas.height,
  };
}

function pickSupportedRecorderMime(): string | undefined {
  if (typeof MediaRecorder === 'undefined') return undefined;
  const candidates = [
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime));
}

const INSPECT_LABELS: Record<Exclude<InspectMode, 'off'>, string> = {
  normals: '3D Normals',
  depth: 'Relative Depth',
  life_mask: 'Life Mask',
};

export const AlightViewport = forwardRef<AlightViewportHandle, AlightViewportProps>(
  function AlightViewport(
    {
      maps,
      presetId,
      controls,
      inspectMode,
      splitPos,
      onSplitPosChange,
      onExportProgress,
      onExportError,
    },
    ref
  ) {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const [canvasCssSize, setCanvasCssSize] = useState<{ w: number; h: number }>({
      w: 0,
      h: 0,
    });
    const [isDraggingSplit, setIsDraggingSplit] = useState(false);
    const [isRecordingUi, setIsRecordingUi] = useState(false);

    // Live mutable refs read inside the 60fps animation loop without recreating WebGL context
    const presetRef = useRef<LightingPresetId>(presetId);
    const controlsRef = useRef<StudioControls>(controls);
    const inspectModeRef = useRef<InspectMode>(inspectMode);
    const splitPosRef = useRef<number>(splitPos);

    useEffect(() => {
      presetRef.current = presetId;
    }, [presetId]);

    useEffect(() => {
      controlsRef.current = controls;
    }, [controls]);

    useEffect(() => {
      inspectModeRef.current = inspectMode;
    }, [inspectMode]);

    useEffect(() => {
      splitPosRef.current = splitPos;
    }, [splitPos]);

    // Pointer & animation choreography state
    const targetPointerRef = useRef(new THREE.Vector2(0.55, 0.6));
    const smoothLightRef = useRef(new THREE.Vector2(0.55, 0.6));
    const smoothParallaxRef = useRef(new THREE.Vector2(0.5, 0.5));
    const revealStartRef = useRef<number | null>(null);

    const exportStateRef = useRef<{
      active: boolean;
      startTime: number;
      includeWipe: boolean;
      recorder: MediaRecorder | null;
      chunks: Blob[];
      resolve: (() => void) | null;
      onFinish: (() => void) | null;
    }>({
      active: false,
      startTime: 0,
      includeWipe: true,
      recorder: null,
      chunks: [],
      resolve: null,
      onFinish: null,
    });

    const onExportProgressRef = useRef(onExportProgress);
    useEffect(() => {
      onExportProgressRef.current = onExportProgress;
    }, [onExportProgress]);

    const onExportErrorRef = useRef(onExportError);
    useEffect(() => {
      onExportErrorRef.current = onExportError;
    }, [onExportError]);

    const replayReveal = useCallback(() => {
      revealStartRef.current = performance.now();
    }, []);

    const startViralClipExport = useCallback(
      ({ includeWipe }: ExportClipOptions) => {
        return new Promise<void>((resolve) => {
          const canvas = canvasRef.current;
          if (!canvas || exportStateRef.current.active) {
            resolve();
            return;
          }

          if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
            onExportErrorRef.current?.(
              'Video export requires a browser with MediaRecorder & canvas.captureStream support.'
            );
            resolve();
            return;
          }

          const mimeType = pickSupportedRecorderMime();
          if (!mimeType) {
            onExportErrorRef.current?.('No supported WebM video codec found in this browser.');
            resolve();
            return;
          }

          let stream: MediaStream;
          let recorder: MediaRecorder;
          try {
            stream = canvas.captureStream(60);
            recorder = new MediaRecorder(stream, {
              mimeType,
              videoBitsPerSecond: 10_000_000,
            });
          } catch (err) {
            onExportErrorRef.current?.(
              err instanceof Error ? err.message : 'Unable to start clip recording.'
            );
            resolve();
            return;
          }

          const chunks: Blob[] = [];
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              chunks.push(ev.data);
            }
          };

          recorder.onstop = () => {
            stream.getTracks().forEach((track) => track.stop());
            const blob = new Blob(chunks, { type: mimeType });
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a');
            anchor.href = url;
            anchor.download = 'alight-scene.webm';
            document.body.appendChild(anchor);
            anchor.click();
            anchor.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1500);

            exportStateRef.current.active = false;
            exportStateRef.current.recorder = null;
            setIsRecordingUi(false);
            onExportProgressRef.current(null);
            resolve();
          };

          recorder.onerror = () => {
            stream.getTracks().forEach((track) => track.stop());
            exportStateRef.current.active = false;
            exportStateRef.current.recorder = null;
            setIsRecordingUi(false);
            onExportProgressRef.current(null);
            onExportErrorRef.current?.('Recording interrupted by MediaRecorder error.');
            resolve();
          };

          // Cancel any in-flight reveal so choreography starts cleanly
          revealStartRef.current = null;
          exportStateRef.current = {
            active: true,
            startTime: performance.now(),
            includeWipe,
            recorder,
            chunks,
            resolve,
            onFinish: null,
          };

          setIsRecordingUi(true);
          onExportProgressRef.current(0);
          recorder.start(100);
        });
      },
      []
    );

    useImperativeHandle(
      ref,
      () => ({
        startViralClipExport,
        replayReveal,
      }),
      [startViralClipExport, replayReveal]
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(dpr);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.domElement.className = 'block rounded-xl shadow-2xl shadow-black/70 select-none';

      container.innerHTML = '';
      container.appendChild(renderer.domElement);
      canvasRef.current = renderer.domElement;

      const scene = new THREE.Scene();
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

      const albedoTex = loadBase64Texture(maps.albedo, true);
      const normalsTex = loadBase64Texture(maps.normals, false);
      const depthTex = loadBase64Texture(maps.depth, false);
      const lifeTex = loadBase64Texture(maps.life_mask, false);
      const watermark = createWatermarkTexture(dpr);

      const initialPreset = LIGHTING_PRESETS[presetRef.current];
      const uniforms = {
        uAlbedo: { value: albedoTex },
        uNormals: { value: normalsTex },
        uDepth: { value: depthTex },
        uLifeMask: { value: lifeTex },
        uWatermarkTex: { value: watermark.texture },
        uResolution: { value: new THREE.Vector2(maps.width, maps.height) },
        uAspect: { value: maps.width / maps.height },
        uDpr: { value: dpr },
        uTime: { value: 0 },

        uLightPos: { value: new THREE.Vector3(0.5, 0.6, controlsRef.current.lightZ) },
        uLightColor: { value: new THREE.Vector3(...initialPreset.primaryColor) },
        uLightIntensity: { value: initialPreset.primaryIntensity },

        uLight2Pos: { value: new THREE.Vector3(0.2, 0.5, 0.4) },
        uLight2Color: { value: new THREE.Vector3(...initialPreset.secondaryColor) },
        uLight2Intensity: { value: initialPreset.secondaryIntensity },

        uAmbient: { value: dimnessToAmbient(controlsRef.current.ambientDimness) },
        uSpecularPower: { value: initialPreset.specularPower },
        uSpecularStrength: { value: initialPreset.specularStrength },
        uFalloff: { value: initialPreset.falloff },
        uEmissiveBoost: { value: controlsRef.current.emissiveGlow * 2.2 },
        uShadowSoftness: { value: controlsRef.current.shadowSoftness },
        uShadowReach: { value: 0.34 },
        uMotionIntensity: { value: controlsRef.current.motionIntensity },
        uParallaxStrength: { value: controlsRef.current.parallaxStrength },
        uParallaxTarget: { value: new THREE.Vector2(0.5, 0.5) },

        uSplitPos: { value: splitPosRef.current },
        uInspectMode: { value: INSPECT_MODE_INDEX[inspectModeRef.current] },
        uDividerColor: { value: new THREE.Vector3(1.0, 0.78, 0.36) },

        uShowWatermark: { value: 0.0 },
        uWatermarkSize: {
          value: new THREE.Vector2(watermark.pixelWidth, watermark.pixelHeight),
        },
      };

      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: FRAGMENT_SHADER,
        uniforms,
      });

      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      scene.add(quad);

      const resize = () => {
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const aspect = maps.width / maps.height;
        let w = rect.width;
        let h = w / aspect;
        if (h > rect.height) {
          h = rect.height;
          w = h * aspect;
        }
        const cssW = Math.max(1, Math.floor(w));
        const cssH = Math.max(1, Math.floor(h));
        renderer.setSize(cssW, cssH, true);
        uniforms.uResolution.value.set(cssW * dpr, cssH * dpr);
        setCanvasCssSize({ w: cssW, h: cssH });
      };

      resize();
      const observer = new ResizeObserver(resize);
      observer.observe(container);

      const onPointerMove = (e: PointerEvent) => {
        if (exportStateRef.current.active) return;
        const rect = renderer.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const x = THREE.MathUtils.clamp((e.clientX - rect.left) / rect.width, 0, 1);
        const y = THREE.MathUtils.clamp(1 - (e.clientY - rect.top) / rect.height, 0, 1);
        targetPointerRef.current.set(x, y);
      };

      renderer.domElement.addEventListener('pointermove', onPointerMove);

      // Trigger the 1.8s Dramatic Reveal whenever new maps arrive!
      revealStartRef.current = performance.now();
      smoothLightRef.current.set(0.08, 0.28);
      smoothParallaxRef.current.set(0.32, 0.42);

      let rafId = 0;
      const startTime = performance.now();
      let lastProgressEmit = -1;

      const animate = () => {
        rafId = requestAnimationFrame(animate);
        const now = performance.now();
        const elapsedSec = (now - startTime) * 0.001;
        uniforms.uTime.value = elapsedSec;

        const preset = LIGHTING_PRESETS[presetRef.current];
        const ctrl = controlsRef.current;
        const baseAmbient = dimnessToAmbient(ctrl.ambientDimness);

        let light1X = smoothLightRef.current.x;
        let light1Y = smoothLightRef.current.y;
        let light1Z = ctrl.lightZ;
        let light1Intensity = preset.primaryIntensity;
        let light1ColorR = preset.primaryColor[0];
        let light1ColorG = preset.primaryColor[1];
        let light1ColorB = preset.primaryColor[2];

        let light2X = 0.2;
        let light2Y = 0.5;
        let light2Z = ctrl.lightZ;
        let light2Intensity = preset.secondaryIntensity;
        let light2ColorR = preset.secondaryColor[0];
        let light2ColorG = preset.secondaryColor[1];
        let light2ColorB = preset.secondaryColor[2];

        let ambient = baseAmbient;
        let shadowReach = preset.id === 'golden_hour' ? 0.54 : 0.36;
        let activeInspectIdx = INSPECT_MODE_INDEX[inspectModeRef.current];
        let activeSplitPos = splitPosRef.current;
        let showWatermark = 0.0;

        // 1. Check 6-Second Viral Clip Export Choreography
        const exp = exportStateRef.current;
        if (exp.active) {
          const expElapsed = now - exp.startTime;
          const p = Math.min(1, expElapsed / EXPORT_DURATION_MS);
          if (Math.abs(p - lastProgressEmit) >= 0.012 || p >= 1) {
            lastProgressEmit = p;
            onExportProgressRef.current(p);
          }

          // Smooth figure-8 (Lissajous) light sweep
          const angle = p * Math.PI * 2;
          light1X = 0.5 + 0.35 * Math.sin(angle);
          light1Y = 0.52 + 0.23 * Math.sin(angle * 2);

          // Smooth independent 3D parallax sway
          smoothParallaxRef.current.set(
            0.5 + 0.34 * Math.cos(angle),
            0.5 + 0.22 * Math.sin(angle)
          );

          // Optional G-Buffer Wipe sweep 0 -> 1 -> 0 midway through 6s
          if (exp.includeWipe) {
            activeInspectIdx =
              inspectModeRef.current === 'off'
                ? INSPECT_MODE_INDEX.normals
                : INSPECT_MODE_INDEX[inspectModeRef.current];

            if (p < 0.2) {
              activeSplitPos = 0.0;
            } else if (p < 0.48) {
              activeSplitPos = easeInOutCubic((p - 0.2) / 0.28);
            } else if (p < 0.52) {
              activeSplitPos = 1.0;
            } else if (p < 0.8) {
              activeSplitPos = 1.0 - easeInOutCubic((p - 0.52) / 0.28);
            } else {
              activeSplitPos = 0.0;
            }
          }

          showWatermark = 1.0;

          if (expElapsed >= EXPORT_DURATION_MS && exp.recorder && exp.recorder.state === 'recording') {
            lastProgressEmit = -1;
            exp.recorder.stop();
          }
        } else if (revealStartRef.current !== null) {
          // 2. Dramatic 1.8s Reveal on freshly processed image
          const revElapsed = now - revealStartRef.current;
          const p = Math.min(1, revElapsed / REVEAL_DURATION_MS);
          const e = easeInOutCubic(p);

          // Dim ambient to 0.05, then rise gracefully to active ambient near the end
          const ambientFade = p > 0.65 ? easeInOutCubic((p - 0.65) / 0.35) : 0;
          ambient = THREE.MathUtils.lerp(0.05, baseAmbient, ambientFade);

          // Warm golden-white reveal beam sweeping across the awakened scene
          light1X = THREE.MathUtils.lerp(0.08, 0.82, e);
          light1Y = 0.3 + 0.36 * Math.sin(e * Math.PI * 0.85) + 0.12 * e;
          light1Z = Math.max(0.32, ctrl.lightZ * 0.92);

          const warmMix = 1.0 - ambientFade;
          light1ColorR = THREE.MathUtils.lerp(light1ColorR, 1.0, warmMix);
          light1ColorG = THREE.MathUtils.lerp(light1ColorG, 0.88, warmMix);
          light1ColorB = THREE.MathUtils.lerp(light1ColorB, 0.68, warmMix);
          light1Intensity = preset.primaryIntensity * (1.25 - 0.25 * ambientFade);

          smoothLightRef.current.set(light1X, light1Y);
          smoothParallaxRef.current.set(
            THREE.MathUtils.lerp(0.32, 0.58, e),
            THREE.MathUtils.lerp(0.42, 0.54, e)
          );

          if (revElapsed >= REVEAL_DURATION_MS) {
            revealStartRef.current = null;
          }
        } else {
          // 3. Interactive Cursor Control (smoothly damped)
          smoothLightRef.current.lerp(targetPointerRef.current, 0.14);
          smoothParallaxRef.current.lerp(targetPointerRef.current, 0.09);
          light1X = smoothLightRef.current.x;
          light1Y = smoothLightRef.current.y;
        }

        // Preset-specific dynamic behaviors (also preserved cleanly during clip export!)
        if (preset.id === 'candlelight') {
          const flicker =
            Math.sin(elapsedSec * 7.4) * 0.09 +
            Math.sin(elapsedSec * 13.9 + 1.1) * 0.055 +
            Math.sin(elapsedSec * 23.3 + 2.4) * 0.03;
          light1Intensity = preset.primaryIntensity * (1.0 + flicker);
          light1X += Math.sin(elapsedSec * 9.2) * 0.006;
          light1Y += Math.cos(elapsedSec * 11.7) * 0.008;
          light2X = light1X;
          light2Y = Math.max(0.05, light1Y - 0.18);
          light2Z = light1Z * 1.15;
        } else if (preset.id === 'neon_cyber') {
          const orbitSpeed = 0.72;
          const baseAngle = elapsedSec * orbitSpeed;
          const cursorBiasX = (light1X - 0.5) * 0.45;
          const cursorBiasY = (light1Y - 0.5) * 0.45;

          light1X = 0.5 + Math.cos(baseAngle) * 0.44 + cursorBiasX;
          light1Y = 0.52 + Math.sin(baseAngle) * 0.34 + cursorBiasY;
          light2X = 0.5 + Math.cos(baseAngle + Math.PI) * 0.46 - cursorBiasX * 0.6;
          light2Y = 0.5 + Math.sin(baseAngle + Math.PI) * 0.36 - cursorBiasY * 0.6;
          light2Z = Math.max(0.22, light1Z * 0.85);
        } else if (preset.id === 'golden_hour') {
          if (exp.active) {
            // Keep sweeping figure-8 sunbeam elevated during 6s export
            light1Y = 0.66 + (light1Y - 0.5) * 0.9;
          } else {
            const drift = Math.sin(elapsedSec * 0.28);
            const cursorNudgeX = (light1X - 0.5) * 0.32;
            const cursorNudgeY = (light1Y - 0.5) * 0.2;
            light1X = 0.52 + drift * 0.42 + cursorNudgeX;
            light1Y = 0.88 + Math.cos(elapsedSec * 0.28) * 0.1 + cursorNudgeY;
          }
          light1Z = Math.max(0.38, ctrl.lightZ * 1.12);
          light2X = 1.0 - light1X;
          light2Y = 0.75;
          light2Z = 0.85;
          shadowReach = 0.56;
        }

        // Sync divider glow tint to active preset
        if (preset.id === 'neon_cyber') {
          uniforms.uDividerColor.value.set(0.0, 0.94, 1.0);
        } else {
          uniforms.uDividerColor.value.set(1.0, 0.78, 0.38);
        }

        uniforms.uLightPos.value.set(light1X, light1Y, light1Z);
        uniforms.uLightColor.value.set(light1ColorR, light1ColorG, light1ColorB);
        uniforms.uLightIntensity.value = light1Intensity;

        uniforms.uLight2Pos.value.set(light2X, light2Y, light2Z);
        uniforms.uLight2Color.value.set(light2ColorR, light2ColorG, light2ColorB);
        uniforms.uLight2Intensity.value = light2Intensity;

        uniforms.uAmbient.value = ambient;
        uniforms.uSpecularPower.value = preset.specularPower;
        uniforms.uSpecularStrength.value = preset.specularStrength;
        uniforms.uFalloff.value = preset.falloff;
        uniforms.uEmissiveBoost.value = ctrl.emissiveGlow * 2.2;
        uniforms.uShadowSoftness.value = ctrl.shadowSoftness;
        uniforms.uShadowReach.value = shadowReach;
        uniforms.uMotionIntensity.value = ctrl.motionIntensity;
        uniforms.uParallaxStrength.value = ctrl.parallaxStrength;
        uniforms.uParallaxTarget.value.copy(smoothParallaxRef.current);

        uniforms.uInspectMode.value = activeInspectIdx;
        uniforms.uSplitPos.value = activeSplitPos;
        uniforms.uShowWatermark.value = showWatermark;

        renderer.render(scene, camera);
      };

      animate();

      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        if (
          exportStateRef.current.recorder &&
          exportStateRef.current.recorder.state === 'recording'
        ) {
          exportStateRef.current.recorder.stop();
        }
        quad.geometry.dispose();
        material.dispose();
        albedoTex.dispose();
        normalsTex.dispose();
        depthTex.dispose();
        lifeTex.dispose();
        watermark.texture.dispose();
        renderer.dispose();
        canvasRef.current = null;
      };
    }, [maps]);

    // Draggable canvas wipe handle scrubbing
    const updateSplitFromClientX = useCallback(
      (clientX: number) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0) return;
        const next = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        onSplitPosChange(next);
      },
      [onSplitPosChange]
    );

    const handleWipePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      e.currentTarget.setPointerCapture(e.pointerId);
      setIsDraggingSplit(true);
      updateSplitFromClientX(e.clientX);
    };

    const handleWipePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingSplit) return;
      e.stopPropagation();
      updateSplitFromClientX(e.clientX);
    };

    const handleWipePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingSplit) return;
      e.stopPropagation();
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setIsDraggingSplit(false);
    };

    const showInteractiveWipe =
      inspectMode !== 'off' && !isRecordingUi && canvasCssSize.w > 0;

    return (
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
        {/* WebGL Canvas Host */}
        <div
          ref={containerRef}
          className="flex h-full w-full items-center justify-center"
        />

        {/* Exact-aligned Overlay for Draggable G-Buffer Wipe Handle */}
        {showInteractiveWipe && (
          <div
            className="pointer-events-none absolute"
            style={{
              width: `${canvasCssSize.w}px`,
              height: `${canvasCssSize.h}px`,
            }}
          >
            {/* Left G-Buffer Badge */}
            {splitPos > 0.14 && (
              <div className="absolute left-3 top-3 rounded-full bg-zinc-950/75 px-2.5 py-1 text-[11px] font-medium tracking-wide text-zinc-100 backdrop-blur-md ring-1 ring-white/15">
                {INSPECT_LABELS[inspectMode]}
              </div>
            )}

            {/* Right Relit Badge */}
            {splitPos < 0.86 && (
              <div className="absolute right-3 top-3 rounded-full bg-zinc-950/75 px-2.5 py-1 text-[11px] font-medium tracking-wide text-amber-200 backdrop-blur-md ring-1 ring-amber-400/25">
                Relit 3D
              </div>
            )}

            {/* Draggable Scrub Handle */}
            <div
              role="slider"
              aria-label="G-Buffer inspector wipe position"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(splitPos * 100)}
              tabIndex={0}
              onPointerDown={handleWipePointerDown}
              onPointerMove={handleWipePointerMove}
              onPointerUp={handleWipePointerUp}
              onPointerCancel={handleWipePointerUp}
              className="pointer-events-auto absolute top-0 bottom-0 -ml-4 flex w-8 cursor-ew-resize items-center justify-center touch-none"
              style={{ left: `${splitPos * 100}%` }}
            >
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition-transform ${
                  isDraggingSplit
                    ? 'scale-110 border-amber-300 bg-zinc-900/90 text-amber-200 shadow-lg shadow-amber-400/30'
                    : 'border-white/35 bg-zinc-950/75 text-white shadow-lg shadow-black/50 hover:scale-105 hover:border-amber-300/80'
                }`}
              >
                <MoveHorizontal className="h-4 w-4" />
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }
);
