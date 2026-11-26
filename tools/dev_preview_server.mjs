import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const SAMPLES_DIR = path.resolve(ROOT_DIR, 'samples');
const PORT = 8788;

const SUPPORTED_EXTS = new Set([
  '.stl', '.obj', '.3mf', '.glb', '.gltf', '.ply', '.fbx', '.dae', '.off',
]);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.mtl': 'text/plain; charset=utf-8',
};

function isInsideDir(candidate, baseDir) {
  const rel = path.relative(baseDir, candidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function listSamples() {
  if (!fs.existsSync(SAMPLES_DIR)) return [];
  return fs.readdirSync(SAMPLES_DIR, { withFileTypes: true })
    .filter((ent) => ent.isFile() && SUPPORTED_EXTS.has(path.extname(ent.name).toLowerCase()))
    .map((ent) => path.join(SAMPLES_DIR, ent.name))
    .sort((a, b) => path.basename(a).localeCompare(path.basename(b), undefined, { numeric: true, sensitivity: 'base' }));
}

function resolveSampleResource(baseFilePath, rawRef) {
  const resolvedBase = path.resolve(baseFilePath || '');
  if (!isInsideDir(resolvedBase, SAMPLES_DIR)) return null;

  const baseDir = path.dirname(resolvedBase);
  let ref = String(rawRef || '').trim().replace(/^["']|["']$/g, '');
  if (!ref || ref.startsWith('data:') || ref.startsWith('blob:')) return null;
  try { ref = decodeURIComponent(ref); } catch {}

  const normalizedSlash = ref.replace(/\\/g, '/');
  const baseName = path.posix.basename(normalizedSlash);
  const candidates = [
    path.resolve(baseDir, ref),
    path.resolve(baseDir, normalizedSlash),
    path.join(baseDir, baseName),
    path.join(baseDir, 'textures', baseName),
    path.join(baseDir, 'maps', baseName),
  ];

  for (const cand of candidates) {
    if (isInsideDir(cand, SAMPLES_DIR) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand;
    }
  }
  return null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;

  if (pathname === '/api/initial-context') {
    const files = listSamples();
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
    const payload = {
      initialFile: null,
      smokeOutDir: null,
      samplesDir: SAMPLES_DIR,
      sampleFiles: files.map((p) => ({
        name: path.basename(p),
        path: p,
        ext: path.extname(p).toLowerCase(),
      })),
      version: pkg.version || '1.0.0',
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
    return;
  }

  if (pathname === '/api/list-siblings') {
    const reqPath = path.resolve(url.searchParams.get('path') || '');
    if (!isInsideDir(reqPath, SAMPLES_DIR)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    const files = listSamples();
    const currentIndex = files.findIndex((f) => path.resolve(f).toLowerCase() === reqPath.toLowerCase());
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ dir: SAMPLES_DIR, files, currentIndex }));
    return;
  }

  if (pathname === '/api/read-file') {
    const reqPath = path.resolve(url.searchParams.get('path') || '');
    if (!isInsideDir(reqPath, SAMPLES_DIR) || !fs.existsSync(reqPath)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const stat = fs.statSync(reqPath);
    const meta = {
      path: reqPath,
      dir: path.dirname(reqPath),
      name: path.basename(reqPath),
      ext: path.extname(reqPath).toLowerCase(),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'X-Atelier-Meta': encodeURIComponent(JSON.stringify(meta)),
    });
    res.end(fs.readFileSync(reqPath));
    return;
  }

  if (pathname === '/api/resolve-resource') {
    const base = url.searchParams.get('base') || '';
    const ref = url.searchParams.get('ref') || '';
    const resolved = resolveSampleResource(base, ref);
    if (!resolved) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    const meta = {
      resolvedPath: resolved,
      name: path.basename(resolved),
      mime: MIME_TYPES[ext] || 'application/octet-stream',
    };
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'X-Atelier-Meta': encodeURIComponent(JSON.stringify(meta)),
    });
    res.end(fs.readFileSync(resolved));
    return;
  }

  // Static file serving inside ROOT_DIR
  const relPath = decodeURIComponent(pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
  const target = path.resolve(ROOT_DIR, relPath);
  if (target !== ROOT_DIR && !isInsideDir(target, ROOT_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
  fs.createReadStream(target).pipe(res);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Atelier3D preview server listening on http://127.0.0.1:${PORT}`);
});
