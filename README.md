# Alight

**Turn any flat 2D image (paintings, anime, or crumpled vintage photos) into a real-time relightable, breathing 2.5D scene in the browser using Google's `gemini-nano-banana-3` Promptable Visual Perception API.**


https://github.com/user-attachments/assets/16974454-c372-45ce-8876-df11e97210b7


---

## How It Works

When you upload any PNG, JPG, or WEBP image, the FastAPI backend normalizes it to lossless PNG (`1K` or `2K`) and fires **3 concurrent `gemini-nano-banana-3` Interactions API calls** (`asyncio.gather`, `v1beta`, `thinking_level: "high"`):

1. **Camera-Space 3D Surface Normals** — Pixel-aligned 1:1 normal map (`+x` right, `+y` up, `+z` toward viewer) stripped of original lighting and textures. Supports **`Depicted` mode** (reconstructs the 3D scene *inside* a painting, illustration, or crumpled photograph) and **`Physical` mode** (captures the actual surface normals of canvas, paper creases, or glass).
2. **Relative Depth Map** — Dense, smooth, pixel-aligned grayscale depth map (with 3×3 median post-processing to eliminate edge anti-aliasing artifacts), aligned to the selected `Depicted` or `Physical` medium mode.
3. **RGB Semantic Life Mask** — Three independent animation and lighting channels on a pure black background:
   - **Red (`R`)** — Organic breathing / pulsing regions (chest, torso, living body)
   - **Green (`G`)** — Wind-swaying elements (hair, capes, fabric edges, foliage, water, smoke)
   - **Blue (`B`)** — Self-illuminating emissive light sources (fire, candles, lamps, neon, magic spells, glowing screens)

All 4 aligned textures (Albedo + Normals + Depth + Life Mask) stream straight into a **Three.js custom GLSL fragment shader** featuring **16-step screen-space heightfield ray-marched soft shadows**, **Blinn-Phong specular + Fresnel glints**, **2.5D depth parallax**, and **bloomed emissive glow** running smoothly at 60fps in the browser.

---

## Key Features

- **4 One-Click Lighting Presets:**
  - **Flashlight** — Cursor-tracked warm white beam with dramatic dark ambient (`0.12`) and crisp specular highlights
  - **Candlelight** — Organic multi-octave flickering amber light (`#FF9E44`) with soft falloff
  - **Neon Cyber** — Dual orbiting cyan (`#00F0FF`) and magenta (`#FF00AA`) rim lights with boosted Blue-channel emissive glow
  - **Golden Hour** — Slow-drifting high-angle warm sunbeam casting long soft shadows
- **60fps In-Shader G-Buffer Wipe Inspector:** Scrub across `Normals`, `Depth`, or `Life Mask` right on the canvas with a draggable glowing divider handle — rendered in WebGL so it's captured directly in video exports.
- **Studio Controls Drawer:** Fine-tune **Light Depth (Z)**, **Shadow Softness**, **Motion Intensity**, **Ambient Dimness**, **Parallax Strength**, and **Emissive Glow (`0%`–`150%`)** in real time.
- **1-Click 6s 60fps Viral Clip Exporter:** Uses `canvas.captureStream(60)` + `MediaRecorder` (`VP9` WebM) to record a choreographed 6-second figure-8 light sweep + parallax sway, optional mid-clip G-Buffer Wipe (`0 → 1 → 0`), and subtle watermark (`github.com/harslan/alight`), auto-downloading `alight-scene.webm`.
- **Built-In Mock Mode:** Runs out of the box with zero API key required — automatically synthesizes aligned normal, depth, and life maps so you can preview the full shader studio immediately.

---

## Quickstart

### 1. Start the FastAPI Backend
```bash
cd backend
pip install -r requirements.txt
cp .env.example .env   # Add your GEMINI_API_KEY (or leave unset for Mock Mode)
uvicorn main:app --reload --port 8000
```

### 2. Start the Vite + React Frontend
```bash
cd frontend
npm install
npm run dev
```

Open **[http://localhost:5173](http://localhost:5173)** and drop in an image.

---

## Try the Examples

Three ready-to-test hero images are included in [`examples/`](./examples/):

- [`examples/Girl_with_a_Pearl_Earring.jpg`](./examples/Girl_with_a_Pearl_Earring.jpg) — Try **`Depicted`** + **Flashlight** (`Emissive Glow: 25%`) + **G-Buffer Wipe** to watch flat brushwork turn into sculpted 3D folds and a glinting pearl.
- [`examples/Crumpled_Vintage_Photo.jpeg`](./examples/Crumpled_Vintage_Photo.jpeg) — **The signature test:** Run **`Physical`** mode first to relight every crumpled paper fold and crease, then switch to **`Depicted`** mode and click **Re-Generate Maps** to watch `gemini-nano-banana-3` ignore the paper completely and reconstruct the smooth 3D portrait inside.
- [`examples/Anime_Character.jpeg`](./examples/Anime_Character.jpeg) — Try **`Depicted`** + **Neon Cyber** (`Emissive Glow: 100%`) to see orbiting cyan/magenta rim lights, swaying hair/cape, and glowing flames.

---

## Project Structure

```text
alight/
├── backend/          # FastAPI server, concurrent Gemini Interactions client, post-processing & Mock Mode
├── frontend/         # React + Vite + TypeScript + Tailwind CSS + Three.js ray-marched GLSL studio
├── examples/         # Ready-to-test hero images (painting, crumpled photo, anime)
├── LICENSE           # MIT License
└── README.md
```

## License

MIT © 2026 Hasan Arslan — see [LICENSE](./LICENSE).
