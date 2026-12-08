export type MediumMode = 'depicted' | 'physical';
export type Resolution = '1K' | '2K';

export type LightingPresetId =
  | 'flashlight'
  | 'candlelight'
  | 'neon_cyber'
  | 'golden_hour';

export type InspectMode = 'off' | 'normals' | 'depth' | 'life_mask';

export interface AlightMaps {
  albedo: string;
  normals: string;
  depth: string;
  life_mask: string;
  width: number;
  height: number;
  mock?: boolean;
}

export interface HealthResponse {
  status: 'ok';
  gemini_configured: boolean;
  mock_mode_default: boolean;
  model: string;
}

export interface StudioControls {
  /** Height of the light above the image plane (0.15 – 1.2) */
  lightZ: number;
  /** Penumbra softness for 16-step ray-marched shadows (0.0 – 1.0) */
  shadowSoftness: number;
  /** Multiplier for Red breathing & Green wind sway life mask channels (0.0 – 2.0) */
  motionIntensity: number;
  /** Ambient dimness (0.0 = bright ambient 0.60, 1.0 = pitch black 0.00) */
  ambientDimness: number;
  /** Depth-driven 2.5D parallax strength (0.0 – 1.0) */
  parallaxStrength: number;
  /** Blue-channel self-illuminating emissive glow strength (0.0 – 1.5, i.e. 0%–150%) */
  emissiveGlow: number;
}

export interface LightingPresetConfig {
  id: LightingPresetId;
  label: string;
  tagline: string;
  accentHex: string;
  defaultAmbient: number;
  defaultLightZ: number;
  defaultShadowSoftness: number;
  defaultEmissiveGlow: number;
  primaryColor: [number, number, number];
  primaryIntensity: number;
  secondaryColor: [number, number, number];
  secondaryIntensity: number;
  specularPower: number;
  specularStrength: number;
  falloff: number;
}
