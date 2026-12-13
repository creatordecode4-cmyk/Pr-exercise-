// Puts the pose model and its WebAssembly runtime in public/pose/, so the browser loads them from our own
// site: no request to a third party while the camera is on. Runs before `dev` and `build`.
// The model file is pinned by sha256: a changed or corrupted download fails the build.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'public', 'pose');
mkdirSync(out, { recursive: true });

// 1. Runtime from the installed @mediapipe/tasks-vision package (same version as the JS we bundle).
const pkg = dirname(createRequire(import.meta.url).resolve('@mediapipe/tasks-vision')); // main file sits at the package root
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) copyFileSync(join(pkg, 'wasm', f), join(out, f));

// 2. Models: BlazePose GHUM "full" (default) and "lite" (fallback for slow phones), float16, version 1
//    (Apache-2.0, Google MediaPipe). Each is pinned by sha256.
const MODELS = [
  {
    file: 'pose_landmarker_full.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    sha256: '5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1',
  },
  {
    file: 'pose_landmarker_lite.task',
    url: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    sha256: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
  },
];
const sha = (b) => createHash('sha256').update(b).digest('hex');
for (const MODEL of MODELS) {
  const dest = join(out, MODEL.file);
  if (existsSync(dest) && sha(readFileSync(dest)) === MODEL.sha256) continue;
  const res = await fetch(MODEL.url);
  if (!res.ok) throw new Error(`Pose model download failed (${MODEL.file}): HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (sha(buf) !== MODEL.sha256) throw new Error(`Pose model checksum mismatch (${MODEL.file}): refusing to ship it.`);
  writeFileSync(dest, buf);
}
console.log('pose assets ready in public/pose');
