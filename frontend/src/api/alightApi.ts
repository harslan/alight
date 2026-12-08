import type { AlightMaps, HealthResponse, MediumMode, Resolution } from '../types/alight';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

export async function fetchHealth(): Promise<HealthResponse> {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) {
    throw new Error(`Health check failed (${res.status})`);
  }
  return res.json() as Promise<HealthResponse>;
}

export interface ProcessImageParams {
  file: File;
  mediumMode: MediumMode;
  resolution: Resolution;
  mock?: boolean;
}

export async function processImage({
  file,
  mediumMode,
  resolution,
  mock = false,
}: ProcessImageParams): Promise<AlightMaps> {
  const form = new FormData();
  form.append('image', file);
  form.append('medium_mode', mediumMode);
  form.append('resolution', resolution);
  if (mock) {
    form.append('mock', 'true');
  }

  const res = await fetch(`${API_BASE}/api/process`, {
    method: 'POST',
    body: form,
  });

  if (!res.ok) {
    let detail = `Processing failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { detail?: string };
      if (errBody.detail) detail = errBody.detail;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  return res.json() as Promise<AlightMaps>;
}
