const browserFiles = new Map();
let pendingSaveTarget = null;
let rpcSeq = 0;
const pendingRpc = new Map();
let webViewListenerBound = false;
const externalFileListeners = new Set();

let lastLogSignature = '';
let lastLogAtMs = 0;
const errorLogTimestamps = [];

function postFrontendLog(level, message, detail = '') {
  try {
    const lvl = String(level || 'info').toLowerCase();
    const msg = String(message || '');
    const det = String(detail || '');
    const now = Date.now();

    if (lvl === 'error' || lvl === 'err' || lvl === 'warn' || lvl === 'warning') {
      const sig = `${lvl}|${msg}|${det}`;
      if (sig === lastLogSignature && now - lastLogAtMs < 2500) {
        return;
      }
      lastLogSignature = sig;
      lastLogAtMs = now;

      while (errorLogTimestamps.length > 0 && now - errorLogTimestamps[0] > 10000) {
        errorLogTimestamps.shift();
      }
      if (errorLogTimestamps.length >= 15) {
        return;
      }
      errorLogTimestamps.push(now);
    }

    fetch('/api/log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        level: lvl,
        message: msg,
        detail: det,
      }),
    }).catch(() => {});
  } catch {
    // ignore logging failure
  }
}

function bindGlobalErrorHooks() {
  if (typeof window === 'undefined' || window.__atelierErrorHooksBound) return;
  window.__atelierErrorHooksBound = true;
  window.addEventListener('error', (ev) => {
    postFrontendLog(
      'error',
      ev.message || 'Uncaught window error',
      `${ev.filename || ''}:${ev.lineno || 0}:${ev.colno || 0}`,
    );
  });
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev.reason && ev.reason.stack ? ev.reason.stack : String(ev.reason || 'Unhandled rejection');
    postFrontendLog('error', 'Unhandled promise rejection', reason);
  });
}

function deriveMetaFromPath(filePath, byteLength = 0) {
  const raw = String(filePath || '');
  const norm = raw.replace(/\//g, '\\');
  const lastSep = norm.lastIndexOf('\\');
  const dir = lastSep >= 0 ? norm.slice(0, lastSep) : '';
  const name = lastSep >= 0 ? norm.slice(lastSep + 1) : raw;
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';
  return {
    path: raw,
    dir,
    name,
    ext,
    size: byteLength,
    mtimeMs: Date.now(),
  };
}

function inferMimeFromRef(refPath) {
  const clean = String(refPath || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'image/png';
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
  if (clean.endsWith('.webp')) return 'image/webp';
  if (clean.endsWith('.bmp')) return 'image/bmp';
  if (clean.endsWith('.gif')) return 'image/gif';
  if (clean.endsWith('.svg')) return 'image/svg+xml';
  if (clean.endsWith('.mtl')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
}

function uint8ToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function ensureWebViewListener() {
  if (webViewListenerBound || !window.chrome || !window.chrome.webview) return;
  webViewListenerBound = true;
  window.chrome.webview.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'rpc-reply' && pendingRpc.has(msg.id)) {
      const { resolve, reject } = pendingRpc.get(msg.id);
      pendingRpc.delete(msg.id);
      if (msg.ok) resolve(msg.result);
      else reject(new Error(msg.error || 'Host RPC error'));
    } else if (msg.type === 'open-external-file' && msg.path) {
      for (const cb of externalFileListeners) {
        try { cb(msg.path); } catch {}
      }
    }
  });
}

function callWebViewHost(action, payload = {}, additionalObjects = null) {
  ensureWebViewListener();
  return new Promise((resolve, reject) => {
    const id = ++rpcSeq;
    pendingRpc.set(id, { resolve, reject });
    const text = JSON.stringify({ id, action, payload });
    if (additionalObjects && typeof window.chrome.webview.postMessageWithAdditionalObjects === 'function') {
      window.chrome.webview.postMessageWithAdditionalObjects(text, additionalObjects);
    } else {
      window.chrome.webview.postMessage(text);
    }
  });
}

function createSharedHttpApi() {
  bindGlobalErrorHooks();
  return {
    log(level, message, detail = '') {
      postFrontendLog(level, message, detail);
    },

    async getInitialContext() {
      const resp = await fetch('/api/initial-context');
      if (!resp.ok) {
        const msg = `HTTP ${resp.status} loading /api/initial-context`;
        postFrontendLog('error', 'getInitialContext HTTP failure', msg);
        throw new Error(msg);
      }
      return resp.json();
    },

    async readFile(filePath) {
      if (String(filePath).startsWith('browser-file://') && browserFiles.has(filePath)) {
        const file = browserFiles.get(filePath);
        const ab = await file.arrayBuffer();
        const dotIdx = file.name.lastIndexOf('.');
        return {
          ok: true,
          path: filePath,
          dir: '',
          name: file.name,
          ext: dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '',
          size: file.size,
          mtimeMs: file.lastModified,
          data: new Uint8Array(ab),
        };
      }

      const resp = await fetch(`/api/read-file?path=${encodeURIComponent(filePath)}`);
      if (!resp.ok) {
        let errText = '';
        try { errText = await resp.text(); } catch {}
        const msg = `HTTP ${resp.status} reading ${filePath}${errText ? ` (${errText})` : ''}`;
        postFrontendLog('error', 'readFile HTTP failure', msg);
        throw new Error(msg);
      }

      let parsedMeta = {};
      const metaHeader = resp.headers.get('X-Atelier-Meta');
      if (metaHeader) {
        try {
          parsedMeta = JSON.parse(decodeURIComponent(metaHeader)) || {};
        } catch {
          parsedMeta = {};
        }
      }

      const ab = await resp.arrayBuffer();
      const fallback = deriveMetaFromPath(filePath, ab.byteLength);
      const meta = {
        path: parsedMeta.path || fallback.path,
        dir: parsedMeta.dir || fallback.dir,
        name: parsedMeta.name || fallback.name,
        ext: String(parsedMeta.ext || fallback.ext || '').toLowerCase(),
        size: Number.isFinite(parsedMeta.size) ? parsedMeta.size : fallback.size,
        mtimeMs: Number.isFinite(parsedMeta.mtimeMs) ? parsedMeta.mtimeMs : fallback.mtimeMs,
      };
      return { ...meta, ok: true, data: new Uint8Array(ab) };
    },

    async listSiblings(filePath) {
      if (String(filePath).startsWith('browser-file://')) {
        return { dir: '', files: [filePath], currentIndex: 0 };
      }
      const resp = await fetch(`/api/list-siblings?path=${encodeURIComponent(filePath)}`);
      if (!resp.ok) return { dir: '', files: [], currentIndex: -1 };
      return resp.json();
    },

    async resolveResource(baseFilePath, refPath) {
      if (String(baseFilePath).startsWith('browser-file://')) {
        return { ok: false };
      }
      const resp = await fetch(
        `/api/resolve-resource?base=${encodeURIComponent(baseFilePath)}&ref=${encodeURIComponent(refPath)}`,
      );
      if (!resp.ok) return { ok: false };

      let parsedMeta = {};
      const metaHeader = resp.headers.get('X-Atelier-Meta');
      if (metaHeader) {
        try {
          parsedMeta = JSON.parse(decodeURIComponent(metaHeader)) || {};
        } catch {
          parsedMeta = {};
        }
      }

      const ab = await resp.arrayBuffer();
      const refName = String(refPath || '').replace(/\\/g, '/').split('/').pop() || '';
      const meta = {
        resolvedPath: parsedMeta.resolvedPath || refPath,
        name: parsedMeta.name || refName,
        mime: parsedMeta.mime || inferMimeFromRef(refPath),
      };
      return { ...meta, ok: true, data: new Uint8Array(ab) };
    },
  };
}

function createWebView2Bridge() {
  ensureWebViewListener();
  const baseApi = createSharedHttpApi();
  return {
    ...baseApi,
    async openModelDialog() {
      return callWebViewHost('open-model-dialog');
    },
    async saveExportDialog(opts) {
      return callWebViewHost('save-export-dialog', opts);
    },
    async writeExportedFile(filePath, bytes) {
      const base64 = uint8ToBase64(bytes);
      return callWebViewHost('write-exported-file', { path: filePath, base64 });
    },
    async resolveDroppedFile(file) {
      if (!file) return '';
      try {
        const realPath = await callWebViewHost('resolve-dropped-file', {}, [file]);
        if (realPath) return realPath;
      } catch {
        // fallback to in-memory file buffer
      }
      const key = `browser-file://${file.name}`;
      browserFiles.set(key, file);
      return key;
    },
    getPathForDroppedFile(file) {
      if (!file) return '';
      const key = `browser-file://${file.name}`;
      browserFiles.set(key, file);
      return key;
    },
    onExternalFile(callback) {
      externalFileListeners.add(callback);
      return () => externalFileListeners.delete(callback);
    },
  };
}

function createBrowserBridge() {
  const baseApi = createSharedHttpApi();
  return {
    ...baseApi,
    openModelDialog() {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = '.stl,.obj,.3mf,.glb,.gltf,.ply,.fbx,.dae,.off';
        input.addEventListener('change', () => {
          const f = input.files && input.files[0];
          if (!f) {
            resolve(null);
            return;
          }
          const key = `browser-file://${f.name}`;
          browserFiles.set(key, f);
          resolve(key);
        });
        input.click();
      });
    },

    async saveExportDialog(opts) {
      pendingSaveTarget = opts && opts.defaultName ? opts.defaultName : 'export.stl';
      return { canceled: false, filePath: pendingSaveTarget };
    },

    async writeExportedFile(filePath, bytes) {
      const name = String(filePath || pendingSaveTarget || 'export.bin').split(/[\\/]/).pop();
      const blob = new Blob([bytes], { type: 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      pendingSaveTarget = null;
      return { ok: true, filePath: name, size: bytes.length };
    },

    async resolveDroppedFile(file) {
      return this.getPathForDroppedFile(file);
    },

    getPathForDroppedFile(file) {
      if (!file) return '';
      const key = `browser-file://${file.name}`;
      browserFiles.set(key, file);
      return key;
    },

    onExternalFile() {
      return () => {};
    },
  };
}

export function getAtelierAPI() {
  if (typeof window !== 'undefined' && window.atelierAPI) {
    return window.atelierAPI;
  }
  if (typeof window !== 'undefined' && window.chrome && window.chrome.webview) {
    return createWebView2Bridge();
  }
  return createBrowserBridge();
}
