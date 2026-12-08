import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Film,
  Flame,
  Flashlight,
  FlaskConical,
  ImagePlus,
  Layers,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Upload,
  Zap,
} from 'lucide-react';
import { fetchHealth, processImage } from './api/alightApi';
import {
  AlightViewport,
  type AlightViewportHandle,
} from './components/AlightViewport';
import {
  ambientToDimness,
  dimnessToAmbient,
  LIGHTING_PRESETS,
  PRESET_LIST,
} from './constants/presets';
import type {
  AlightMaps,
  HealthResponse,
  InspectMode,
  LightingPresetId,
  MediumMode,
  Resolution,
  StudioControls,
} from './types/alight';

const PRESET_ICONS: Record<LightingPresetId, typeof Sun> = {
  flashlight: Flashlight,
  candlelight: Flame,
  neon_cyber: Zap,
  golden_hour: Sun,
};

const INSPECT_OPTIONS: { id: InspectMode; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'normals', label: 'Normals' },
  { id: 'depth', label: 'Depth' },
  { id: 'life_mask', label: 'Life Mask' },
];

const INITIAL_PRESET: LightingPresetId = 'flashlight';

function makeDefaultControls(presetId: LightingPresetId): StudioControls {
  const preset = LIGHTING_PRESETS[presetId];
  return {
    lightZ: preset.defaultLightZ,
    shadowSoftness: preset.defaultShadowSoftness,
    motionIntensity: 1.0,
    ambientDimness: ambientToDimness(preset.defaultAmbient),
    parallaxStrength: 0.48,
    emissiveGlow: preset.defaultEmissiveGlow,
  };
}

function ExportProgressRing({ progress }: { progress: number }) {
  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - Math.max(0, Math.min(1, progress)));

  return (
    <svg className="h-5 w-5 -rotate-90" viewBox="0 0 20 20" aria-hidden="true">
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.22"
        strokeWidth="2.5"
      />
      <circle
        cx="10"
        cy="10"
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
      />
    </svg>
  );
}

interface ControlSliderProps {
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}

function ControlSlider({
  label,
  valueLabel,
  value,
  min,
  max,
  step,
  onChange,
}: ControlSliderProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-zinc-300">{label}</span>
        <span className="font-mono text-[11px] text-zinc-400">{valueLabel}</span>
      </div>
      <input
        type="range"
        className="studio-slider"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </div>
  );
}

export default function App() {
  const viewportRef = useRef<AlightViewportHandle>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [mediumMode, setMediumMode] = useState<MediumMode>('depicted');
  const [resolution, setResolution] = useState<Resolution>('1K');
  const [forceMock, setForceMock] = useState(false);

  const [maps, setMaps] = useState<AlightMaps | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // Cinematic studio state
  const [presetId, setPresetId] = useState<LightingPresetId>(INITIAL_PRESET);
  const [controls, setControls] = useState<StudioControls>(() =>
    makeDefaultControls(INITIAL_PRESET)
  );
  const [inspectMode, setInspectMode] = useState<InspectMode>('off');
  const [splitPos, setSplitPos] = useState<number>(0.5);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(true);

  // 6s Viral Clip Export state
  const [includeWipeInExport, setIncludeWipeInExport] = useState<boolean>(true);
  const [exportProgress, setExportProgress] = useState<number | null>(null);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, []);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [selectedFile]);

  const runProcess = useCallback(
    async (
      file: File,
      opts?: { medium?: MediumMode; res?: Resolution; mock?: boolean }
    ) => {
      setIsLoading(true);
      setError(null);
      try {
        const result = await processImage({
          file,
          mediumMode: opts?.medium ?? mediumMode,
          resolution: opts?.res ?? resolution,
          mock: opts?.mock ?? forceMock,
        });
        setMaps(result);
        setInspectMode('off');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to process image');
      } finally {
        setIsLoading(false);
      }
    },
    [forceMock, mediumMode, resolution]
  );

  const handleSelectFile = useCallback(
    (file: File | null, autoProcess = false) => {
      if (!file) return;
      setSelectedFile(file);
      setError(null);
      if (autoProcess) {
        void runProcess(file);
      }
    },
    [runProcess]
  );

  const handlePresetChange = (nextPreset: LightingPresetId) => {
    setPresetId(nextPreset);
    const cfg = LIGHTING_PRESETS[nextPreset];
    setControls((prev) => ({
      ...prev,
      lightZ: cfg.defaultLightZ,
      shadowSoftness: cfg.defaultShadowSoftness,
      ambientDimness: ambientToDimness(cfg.defaultAmbient),
      emissiveGlow: cfg.defaultEmissiveGlow,
    }));
  };

  const handleInspectModeChange = (mode: InspectMode) => {
    setInspectMode(mode);
    if (mode !== 'off' && (splitPos <= 0.05 || splitPos >= 0.95)) {
      setSplitPos(0.5);
    }
  };

  const handleExportClip = async () => {
    if (!viewportRef.current || exportProgress !== null) return;
    setError(null);
    await viewportRef.current.startViralClipExport({
      includeWipe: includeWipeInExport,
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      handleSelectFile(file, Boolean(maps));
    }
  };

  const isExporting = exportProgress !== null;
  const ambientValue = dimnessToAmbient(controls.ambientDimness);

  const stageAmbientGlow =
    presetId === 'neon_cyber'
      ? 'radial-gradient(circle at 30% 40%, rgba(0, 240, 255, 0.08), transparent 50%), radial-gradient(circle at 75% 60%, rgba(255, 0, 170, 0.08), transparent 50%)'
      : presetId === 'candlelight'
        ? 'radial-gradient(circle at 50% 55%, rgba(255, 158, 68, 0.09), transparent 55%)'
        : presetId === 'golden_hour'
          ? 'radial-gradient(circle at 55% 25%, rgba(255, 208, 123, 0.10), transparent 58%)'
          : 'radial-gradient(circle at 50% 45%, rgba(255, 241, 214, 0.06), transparent 52%)';

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden bg-[#070709] text-zinc-100"
      style={{ backgroundImage: stageAmbientGlow }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingFile) setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDraggingFile(false);
      }}
      onDrop={handleDrop}
    >
      {/* Hidden Global File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0] ?? null;
          handleSelectFile(file, Boolean(maps));
          e.target.value = '';
        }}
      />

      {/* Top Glass Header */}
      <header className="z-20 flex items-center justify-between gap-3 border-b border-white/[0.07] bg-zinc-950/70 px-5 py-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-amber-300/25 to-orange-500/15 text-amber-300 ring-1 ring-amber-400/35">
            <Sun className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-semibold tracking-[0.14em] text-zinc-100">
                ALIGHT
              </h1>
              {maps && (
                <span className="hidden rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline-block">
                  {maps.width}×{maps.height}
                  {maps.mock ? ' · MOCK' : ''}
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-500">
              Ray-Marched 3D Relighting · Semantic Life Studio
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {maps && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isLoading || isExporting}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/[0.12] disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">New Image</span>
              </button>

              {/* Quick 1-Click Export Button + Wipe Toggle in Header */}
              <div className="hidden items-center gap-2 rounded-full bg-white/[0.04] py-1 pl-3 pr-1 ring-1 ring-white/10 md:flex">
                <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300 select-none">
                  <input
                    type="checkbox"
                    checked={includeWipeInExport}
                    disabled={isExporting}
                    onChange={(e) => setIncludeWipeInExport(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-amber-400"
                  />
                  Include G-Buffer Wipe
                </label>

                <button
                  type="button"
                  onClick={handleExportClip}
                  disabled={isExporting || isLoading}
                  className="inline-flex items-center gap-2 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:cursor-wait disabled:bg-amber-400/80"
                >
                  {isExporting ? (
                    <>
                      <ExportProgressRing progress={exportProgress} />
                      <span className="tabular-nums">
                        {Math.round(exportProgress * 100)}%
                      </span>
                    </>
                  ) : (
                    <>
                      <Film className="h-3.5 w-3.5" />
                      Export 6s Viral Clip
                    </>
                  )}
                </button>
              </div>
            </>
          )}

          {/* Backend Health Pill */}
          <span
            className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] ring-1 lg:inline-flex ${
              health
                ? health.gemini_configured
                  ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-500/25'
                  : 'bg-amber-500/10 text-amber-300 ring-amber-500/25'
                : 'bg-zinc-800/80 text-zinc-400 ring-zinc-700'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health
                  ? health.gemini_configured
                    ? 'bg-emerald-400'
                    : 'bg-amber-400'
                  : 'bg-zinc-500'
              }`}
            />
            {health
              ? health.gemini_configured
                ? health.model
                : 'Mock Fallback'
              : 'Backend Offline'}
          </span>

          {maps && (
            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              title={drawerOpen ? 'Collapse Studio Controls' : 'Open Studio Controls'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/[0.06] text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/[0.12]"
            >
              {drawerOpen ? (
                <PanelRightClose className="h-4 w-4" />
              ) : (
                <PanelRightOpen className="h-4 w-4" />
              )}
            </button>
          )}
        </div>
      </header>

      {/* Main Studio Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Center Viewport Stage */}
        <main className="relative flex min-w-0 flex-1 flex-col items-center justify-center p-4 pb-24 sm:p-6 sm:pb-24">
          {maps ? (
            <div className="relative h-full w-full">
              <AlightViewport
                ref={viewportRef}
                maps={maps}
                presetId={presetId}
                controls={controls}
                inspectMode={inspectMode}
                splitPos={splitPos}
                onSplitPosChange={setSplitPos}
                onExportProgress={setExportProgress}
                onExportError={setError}
              />

              {/* Subtle Recording Status Chip */}
              {isExporting && (
                <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-zinc-950/85 px-3.5 py-1.5 text-xs font-medium text-amber-200 backdrop-blur-md ring-1 ring-amber-400/35">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" />
                  Recording 6s Clip · {(exportProgress * 6).toFixed(1)}s / 6.0s
                </div>
              )}

              {/* Loading Overlay when re-processing an existing scene */}
              {isLoading && (
                <div className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 rounded-2xl bg-zinc-950/75 backdrop-blur-md">
                  <Loader2 className="h-8 w-8 animate-spin text-amber-300" />
                  <p className="text-sm font-medium text-zinc-100">
                    Generating 3D Normals, Depth &amp; Life Mask…
                  </p>
                </div>
              )}
            </div>
          ) : (
            /* Initial Upload & Generation Card */
            <div className="w-full max-w-md rounded-3xl border border-white/10 bg-zinc-900/65 p-6 shadow-2xl shadow-black/60 backdrop-blur-xl">
              <div className="mb-5 text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-400/15 text-amber-300 ring-1 ring-amber-400/30">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-100">
                  Awaken Any Still Image
                </h2>
                <p className="mt-1 text-xs text-zinc-400">
                  Upload a painting, portrait, or photo to compute camera-space 3D normals,
                  relative depth, and semantic life motion.
                </p>
              </div>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="group relative flex w-full cursor-pointer flex-col items-center justify-center gap-2.5 overflow-hidden rounded-2xl border border-dashed border-zinc-700 bg-zinc-950/70 p-6 text-center transition hover:border-amber-400/60 hover:bg-zinc-900/80"
              >
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Selected preview"
                    className="max-h-44 rounded-xl object-contain shadow-lg"
                  />
                ) : (
                  <ImagePlus className="h-8 w-8 text-zinc-500 transition group-hover:text-amber-300" />
                )}
                <span className="text-xs font-medium text-zinc-200">
                  {selectedFile
                    ? selectedFile.name
                    : 'Drop PNG, JPG, or WEBP here — or click to browse'}
                </span>
              </button>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div>
                  <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Medium Mode
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['depicted', 'physical'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setMediumMode(mode)}
                        className={`rounded-lg py-1.5 text-xs font-medium capitalize transition ring-1 ${
                          mediumMode === mode
                            ? 'bg-amber-400/15 text-amber-200 ring-amber-400/45'
                            : 'bg-zinc-950/60 text-zinc-400 ring-white/10 hover:text-zinc-200'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                    Resolution
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['1K', '2K'] as const).map((res) => (
                      <button
                        key={res}
                        type="button"
                        onClick={() => setResolution(res)}
                        className={`rounded-lg py-1.5 text-xs font-medium transition ring-1 ${
                          resolution === res
                            ? 'bg-amber-400/15 text-amber-200 ring-amber-400/45'
                            : 'bg-zinc-950/60 text-zinc-400 ring-white/10 hover:text-zinc-200'
                        }`}
                      >
                        {res}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <label className="mt-3.5 flex cursor-pointer items-center justify-between rounded-xl bg-zinc-950/60 px-3.5 py-2.5 ring-1 ring-white/10">
                <span className="flex items-center gap-2 text-xs text-zinc-300">
                  <FlaskConical className="h-3.5 w-3.5 text-amber-300" />
                  Force Mock Mode
                </span>
                <input
                  type="checkbox"
                  checked={forceMock}
                  onChange={(e) => setForceMock(e.target.checked)}
                  className="h-4 w-4 accent-amber-400"
                />
              </label>

              <button
                type="button"
                disabled={!selectedFile || isLoading}
                onClick={() => selectedFile && void runProcess(selectedFile)}
                className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Generating 3D Maps…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    Awaken Scene
                  </>
                )}
              </button>
            </div>
          )}

          {/* Error Toast */}
          {error && (
            <div className="absolute bottom-24 left-1/2 z-30 -translate-x-1/2 rounded-xl bg-red-950/90 px-4 py-2 text-xs text-red-200 backdrop-blur-md ring-1 ring-red-500/40">
              {error}
            </div>
          )}

          {/* Floating Glassmorphism 4-Preset Pill Bar (Bottom Center) */}
          {maps && (
            <div className="pointer-events-auto absolute bottom-5 left-1/2 z-20 -translate-x-1/2">
              <div className="flex items-center gap-1 rounded-full border border-white/12 bg-zinc-900/70 p-1.5 shadow-2xl shadow-black/80 backdrop-blur-2xl">
                {PRESET_LIST.map((preset) => {
                  const Icon = PRESET_ICONS[preset.id];
                  const active = presetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handlePresetChange(preset.id)}
                      title={preset.tagline}
                      className={`group relative flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium transition-all ${
                        active
                          ? 'bg-white/14 text-white shadow-inner ring-1 ring-white/20'
                          : 'text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full transition-transform group-hover:scale-125"
                        style={{
                          background:
                            preset.id === 'neon_cyber'
                              ? 'linear-gradient(135deg, #00F0FF, #FF00AA)'
                              : preset.accentHex,
                          boxShadow: active ? `0 0 10px ${preset.accentHex}` : 'none',
                        }}
                      />
                      <Icon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </main>

        {/* Collapsible Right-Side Studio Controls Drawer */}
        {maps && (
          <aside
            className={`z-20 flex shrink-0 flex-col border-l border-white/[0.08] bg-zinc-950/80 backdrop-blur-2xl transition-all duration-300 ease-out ${
              drawerOpen ? 'w-80 opacity-100' : 'w-0 overflow-hidden border-l-0 opacity-0'
            }`}
          >
            <div className="flex h-full w-80 flex-col overflow-y-auto p-5">
              {/* Drawer Header */}
              <div className="mb-5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-amber-300" />
                  <h2 className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-200">
                    Studio Controls
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.replayReveal()}
                  disabled={isExporting}
                  title="Replay 1.8s Dramatic Reveal"
                  className="inline-flex items-center gap-1 rounded-lg bg-white/[0.05] px-2 py-1 text-[11px] text-zinc-400 ring-1 ring-white/10 transition hover:bg-white/10 hover:text-zinc-100 disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reveal
                </button>
              </div>

              {/* Lighting & Motion Sliders */}
              <div className="space-y-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.07]">
                <ControlSlider
                  label="Light Depth (Z)"
                  valueLabel={controls.lightZ.toFixed(2)}
                  value={controls.lightZ}
                  min={0.15}
                  max={1.2}
                  step={0.01}
                  onChange={(lightZ) => setControls((c) => ({ ...c, lightZ }))}
                />

                <ControlSlider
                  label="Shadow Softness"
                  valueLabel={`${Math.round(controls.shadowSoftness * 100)}%`}
                  value={controls.shadowSoftness}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(shadowSoftness) =>
                    setControls((c) => ({ ...c, shadowSoftness }))
                  }
                />

                <ControlSlider
                  label="Motion Intensity"
                  valueLabel={`${Math.round(controls.motionIntensity * 100)}%`}
                  value={controls.motionIntensity}
                  min={0}
                  max={2}
                  step={0.05}
                  onChange={(motionIntensity) =>
                    setControls((c) => ({ ...c, motionIntensity }))
                  }
                />

                <ControlSlider
                  label="Ambient Dimness"
                  valueLabel={`${Math.round(controls.ambientDimness * 100)}% (${ambientValue.toFixed(2)})`}
                  value={controls.ambientDimness}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(ambientDimness) =>
                    setControls((c) => ({ ...c, ambientDimness }))
                  }
                />

                <ControlSlider
                  label="Parallax Strength"
                  valueLabel={`${Math.round(controls.parallaxStrength * 100)}%`}
                  value={controls.parallaxStrength}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(parallaxStrength) =>
                    setControls((c) => ({ ...c, parallaxStrength }))
                  }
                />

                <ControlSlider
                  label="Emissive Glow"
                  valueLabel={`${Math.round(controls.emissiveGlow * 100)}%`}
                  value={controls.emissiveGlow}
                  min={0}
                  max={1.5}
                  step={0.01}
                  onChange={(emissiveGlow) =>
                    setControls((c) => ({ ...c, emissiveGlow }))
                  }
                />
              </div>

              {/* G-Buffer Inspector Wipe */}
              <div className="mt-4 rounded-2xl bg-white/[0.03] p-4 ring-1 ring-white/[0.07]">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-200">
                    <Layers className="h-3.5 w-3.5 text-amber-300" />
                    G-Buffer Wipe
                  </span>
                  {inspectMode !== 'off' && (
                    <span className="font-mono text-[11px] text-amber-300">
                      {Math.round(splitPos * 100)}%
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {INSPECT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleInspectModeChange(opt.id)}
                      className={`rounded-lg py-1.5 text-xs font-medium transition ring-1 ${
                        inspectMode === opt.id
                          ? 'bg-amber-400/18 text-amber-200 ring-amber-400/45'
                          : 'bg-zinc-950/60 text-zinc-400 ring-white/10 hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                {inspectMode !== 'off' && (
                  <div className="mt-3 space-y-1.5">
                    <input
                      type="range"
                      className="studio-slider"
                      min={0}
                      max={1}
                      step={0.005}
                      value={splitPos}
                      onChange={(e) => setSplitPos(parseFloat(e.target.value))}
                    />
                    <p className="text-[11px] text-zinc-500">
                      Drag the glowing handle on the canvas to scrub the split.
                    </p>
                  </div>
                )}
              </div>

              {/* 1-Click 6s Viral Clip Export Card */}
              <div className="mt-4 rounded-2xl bg-gradient-to-b from-amber-400/[0.08] to-white/[0.02] p-4 ring-1 ring-amber-400/20">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                    <Film className="h-3.5 w-3.5" />
                    Creator Export
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">60fps WebM</span>
                </div>

                <label className="mb-3 flex cursor-pointer items-center justify-between rounded-xl bg-zinc-950/60 px-3 py-2 ring-1 ring-white/10">
                  <span className="text-xs text-zinc-300">Include G-Buffer Wipe</span>
                  <input
                    type="checkbox"
                    checked={includeWipeInExport}
                    disabled={isExporting}
                    onChange={(e) => setIncludeWipeInExport(e.target.checked)}
                    className="h-4 w-4 accent-amber-400"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleExportClip}
                  disabled={isExporting || isLoading}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-3.5 py-2.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:bg-amber-300 disabled:cursor-wait disabled:bg-amber-400/80"
                >
                  {isExporting ? (
                    <>
                      <ExportProgressRing progress={exportProgress} />
                      <span className="tabular-nums">
                        Exporting · {Math.round(exportProgress * 100)}%
                      </span>
                    </>
                  ) : (
                    <>
                      <Film className="h-3.5 w-3.5" />
                      Export 6s Viral Clip
                    </>
                  )}
                </button>
              </div>

              {/* Re-Process Controls */}
              <div className="mt-auto pt-4">
                <div className="rounded-2xl bg-white/[0.02] p-3.5 ring-1 ring-white/[0.06]">
                  <div className="mb-2.5 flex items-center justify-between text-[11px] uppercase tracking-wider text-zinc-500">
                    <span>Map Pipeline</span>
                    <label className="flex cursor-pointer items-center gap-1.5 normal-case text-zinc-400">
                      <input
                        type="checkbox"
                        checked={forceMock}
                        onChange={(e) => setForceMock(e.target.checked)}
                        className="h-3 w-3 accent-amber-400"
                      />
                      Mock
                    </label>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(['depicted', 'physical'] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setMediumMode(mode)}
                        className={`rounded-lg py-1 text-[11px] font-medium capitalize ring-1 ${
                          mediumMode === mode
                            ? 'bg-white/12 text-zinc-100 ring-white/20'
                            : 'bg-zinc-950/50 text-zinc-500 ring-white/5 hover:text-zinc-300'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                    {(['1K', '2K'] as const).map((res) => (
                      <button
                        key={res}
                        type="button"
                        onClick={() => setResolution(res)}
                        className={`rounded-lg py-1 text-[11px] font-medium ring-1 ${
                          resolution === res
                            ? 'bg-white/12 text-zinc-100 ring-white/20'
                            : 'bg-zinc-950/50 text-zinc-500 ring-white/5 hover:text-zinc-300'
                        }`}
                      >
                        {res}
                      </button>
                    ))}
                  </div>

                  {selectedFile && (
                    <button
                      type="button"
                      disabled={isLoading || isExporting}
                      onClick={() => void runProcess(selectedFile)}
                      className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-white/[0.07] py-1.5 text-xs font-medium text-zinc-200 ring-1 ring-white/10 transition hover:bg-white/[0.12] disabled:opacity-40"
                    >
                      <Sparkles className="h-3 w-3 text-amber-300" />
                      Re-Generate Maps
                    </button>
                  )}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* Full-Window Drag-and-Drop Overlay */}
      {isDraggingFile && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/80 backdrop-blur-md">
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-amber-400/70 bg-zinc-900/80 px-12 py-10 text-center">
            <ImagePlus className="h-10 w-10 text-amber-300" />
            <p className="text-base font-semibold text-zinc-100">
              Drop image to awaken in Alight
            </p>
            <p className="text-xs text-zinc-400">PNG, JPG, or WEBP</p>
          </div>
        </div>
      )}
    </div>
  );
}
