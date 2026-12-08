import type { InspectMode, LightingPresetConfig, LightingPresetId } from '../types/alight';

export const MAX_AMBIENT_LEVEL = 0.6;

export function ambientToDimness(ambient: number): number {
  return Math.max(0, Math.min(1, 1 - ambient / MAX_AMBIENT_LEVEL));
}

export function dimnessToAmbient(dimness: number): number {
  return Math.max(0, Math.min(MAX_AMBIENT_LEVEL, (1 - dimness) * MAX_AMBIENT_LEVEL));
}

export const INSPECT_MODE_INDEX: Record<InspectMode, number> = {
  off: 0,
  normals: 1,
  depth: 2,
  life_mask: 3,
};

export const LIGHTING_PRESETS: Record<LightingPresetId, LightingPresetConfig> = {
  flashlight: {
    id: 'flashlight',
    label: 'Flashlight',
    tagline: 'Warm white beam · dramatic dark ambient',
    accentHex: '#FFF1D6',
    defaultAmbient: 0.12,
    defaultLightZ: 0.45,
    defaultShadowSoftness: 0.32,
    defaultEmissiveGlow: 0.25,
    primaryColor: [1.0, 0.96, 0.89],
    primaryIntensity: 1.55,
    secondaryColor: [0.0, 0.0, 0.0],
    secondaryIntensity: 0.0,
    specularPower: 56.0,
    specularStrength: 0.68,
    falloff: 1.15,
  },
  candlelight: {
    id: 'candlelight',
    label: 'Candlelight',
    tagline: 'Flickering amber flame · soft falloff',
    accentHex: '#FF9E44',
    defaultAmbient: 0.08,
    defaultLightZ: 0.36,
    defaultShadowSoftness: 0.58,
    defaultEmissiveGlow: 0.45,
    primaryColor: [1.0, 0.62, 0.267], // #FF9E44
    primaryIntensity: 1.65,
    secondaryColor: [1.0, 0.38, 0.12],
    secondaryIntensity: 0.22,
    specularPower: 34.0,
    specularStrength: 0.45,
    falloff: 1.65,
  },
  neon_cyber: {
    id: 'neon_cyber',
    label: 'Neon Cyber',
    tagline: 'Orbiting cyan & magenta rims · boosted glow',
    accentHex: '#00F0FF',
    defaultAmbient: 0.1,
    defaultLightZ: 0.42,
    defaultShadowSoftness: 0.44,
    defaultEmissiveGlow: 0.65,
    primaryColor: [0.0, 0.941, 1.0], // #00F0FF
    primaryIntensity: 1.45,
    secondaryColor: [1.0, 0.0, 0.667], // #FF00AA
    secondaryIntensity: 1.4,
    specularPower: 64.0,
    specularStrength: 0.82,
    falloff: 0.85,
  },
  golden_hour: {
    id: 'golden_hour',
    label: 'Golden Hour',
    tagline: 'Drifting warm sunbeam · long soft shadows',
    accentHex: '#FFD07B',
    defaultAmbient: 0.22,
    defaultLightZ: 0.68,
    defaultShadowSoftness: 0.72,
    defaultEmissiveGlow: 0.2,
    primaryColor: [1.0, 0.82, 0.52],
    primaryIntensity: 1.48,
    secondaryColor: [0.55, 0.7, 0.98], // cool sky fill
    secondaryIntensity: 0.18,
    specularPower: 40.0,
    specularStrength: 0.52,
    falloff: 0.42,
  },
};

export const PRESET_LIST: LightingPresetConfig[] = [
  LIGHTING_PRESETS.flashlight,
  LIGHTING_PRESETS.candlelight,
  LIGHTING_PRESETS.neon_cyber,
  LIGHTING_PRESETS.golden_hour,
];
