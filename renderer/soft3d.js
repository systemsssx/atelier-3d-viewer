/* ==========================================================================
   soft3d.js — 纯 HTML5 Canvas 2D 三维软件投影兜底引擎
   仅在设备极端环境完全无法创建 WebGL 上下文时接管，保持全部交互与读数可用
   ========================================================================== */

const SOFT_THEME = {
  u11: { bg: '#141517', grid: '#2B3038', ring: '#424954', fill: [212, 206, 196], line: '#5D646E', accent: '#DFC496' },
  u05: { bg: '#EDE6DE', grid: '#CFC4B8', ring: '#A69486', fill: [183, 166, 151], line: '#6E5A4F', accent: '#8F4833' },
  vellum: { bg: '#CDB997', grid: '#B59F7A', ring: '#8E6E3E', fill: [223, 210, 186], line: '#5A422B', accent: '#5C3D24' },
};

function decodeUtf8(u8) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
}

function parseAsciiOrBinaryStl(ab) {
  const view = new DataView(ab);
  const tris = [];
  if (ab.byteLength >= 84) {
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === ab.byteLength) {
      let off = 84;
      for (let i = 0; i < triCount; i += 1) {
        const x0 = view.getFloat32(off + 12, true);
        const y0 = view.getFloat32(off + 16, true);
        const z0 = view.getFloat32(off + 20, true);
        const x1 = view.getFloat32(off + 24, true);
        const y1 = view.getFloat32(off + 28, true);
        const z1 = view.getFloat32(off + 32, true);
        const x2 = view.getFloat32(off + 36, true);
        const y2 = view.getFloat32(off + 40, true);
        const z2 = view.getFloat32(off + 44, true);
        tris.push({ p0: [x0, y0, z0], p1: [x1, y1, z1], p2: [x2, y2, z2], c: null });
        off += 50;
      }
      return { tris, vertsCount: triCount * 3 };
    }
  }

  const txt = decodeUtf8(new Uint8Array(ab));
  const vRe = /vertex\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)\s+([-+]?\d*\.?\d+(?:[eE][-+]?\d+)?)/g;
  const pts = [];
  let m;
  while ((m = vRe.exec(txt)) !== null) {
    pts.push([parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])]);
  }
  for (let i = 0; i + 2 < pts.length; i += 3) {
    tris.push({ p0: pts[i], p1: pts[i + 1], p2: pts[i + 2], c: null });
  }
  return { tris, vertsCount: tris.length * 3 };
}

function parseSimpleObj(u8) {
  const txt = decodeUtf8(u8);
  const verts = [];
  const tris = [];
  for (const line of txt.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parts = trimmed.split(/\s+/);
    if (parts[0] === 'v' && parts.length >= 4) {
      verts.push([parseFloat(parts[1]) || 0, parseFloat(parts[2]) || 0, parseFloat(parts[3]) || 0]);
    } else if (parts[0] === 'f' && parts.length >= 4) {
      const idxs = parts.slice(1).map((tok) => {
        const vi = parseInt(tok.split('/')[0], 10);
        return vi < 0 ? verts.length + vi : vi - 1;
      });
      for (let k = 1; k + 1 < idxs.length; k += 1) {
        const p0 = verts[idxs[0]];
        const p1 = verts[idxs[k]];
        const p2 = verts[idxs[k + 1]];
        if (p0 && p1 && p2) tris.push({ p0, p1, p2, c: null });
      }
    }
  }
  return { tris, vertsCount: verts.length };
}

function parseSimpleOff(u8) {
  const lines = decodeUtf8(u8)
    .split(/\r?\n/)
    .map((l) => l.split('#')[0].trim())
    .filter(Boolean);
  let i = 0;
  if (lines[i] && lines[i].toUpperCase().endsWith('OFF')) i += 1;
  const [nv, nf] = (lines[i++] || '0 0 0').split(/\s+/).map(Number);
  const verts = [];
  for (let v = 0; v < nv && i < lines.length; v += 1, i += 1) {
    const p = lines[i].split(/\s+/).map(Number);
    verts.push([p[0] || 0, p[1] || 0, p[2] || 0]);
  }
  const tris = [];
  for (let f = 0; f < nf && i < lines.length; f += 1, i += 1) {
    const p = lines[i].split(/\s+/).map(Number);
    const n = p[0] || 0;
    for (let k = 1; k + 1 < n; k += 1) {
      const p0 = verts[p[1]];
      const p1 = verts[p[1 + k]];
      const p2 = verts[p[1 + k + 1]];
      if (p0 && p1 && p2) tris.push({ p0, p1, p2, c: null });
    }
  }
  return { tris, vertsCount: verts.length };
}

export class SoftwareCanvas3DViewer {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;
    this.isSoftwareFallback = true;
    this.renderer = null;

    this.themeId = 'vellum';
    this.transparentMode = false;
    this.opacity = 0.38;
    this.wireframeMode = false;
    this.upAxis = 'y';
    this.isOrtho = false;
    this.showGrid = true;
    this.keyIntensity = 1.65;

    this.clipEnabled = false;
    this.clipAxis = 'y';
    this.clipFraction = 0.5;
    this.clipFlip = false;

    this.measureActive = false;
    this.measurePoints = [];

    this.rawTris = [];
    this.orientedTris = [];
    this.bounds = null;
    this.modelStats = null;

    this.yaw = 0.72;
    this.pitch = 0.46;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
    this._dragging = false;
    this._dragMode = 'orbit';
    this._lastPtr = null;
    this._downPtr = null;
    this._projectedCache = [];
    this._rafId = 0;

    this._bindEvents();
    this.resize();
    this._startLoop();
  }

  _bindEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('pointerdown', (e) => {
      this._dragging = true;
      this._dragMode = e.button === 2 || e.shiftKey ? 'pan' : 'orbit';
      this._lastPtr = { x: e.clientX, y: e.clientY };
      this._downPtr = { x: e.clientX, y: e.clientY };
      document.body.classList.add('is-interacting');
    });
    window.addEventListener('pointermove', (e) => {
      if (!this._dragging || !this._lastPtr) return;
      const dx = e.clientX - this._lastPtr.x;
      const dy = e.clientY - this._lastPtr.y;
      this._lastPtr = { x: e.clientX, y: e.clientY };
      if (this._dragMode === 'pan') {
        this.panX += dx;
        this.panY += dy;
      } else {
        this.yaw += dx * 0.008;
        this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy * 0.008));
      }
    });
    window.addEventListener('pointerup', (e) => {
      if (this._dragging && this._downPtr && this.measureActive && e.button === 0) {
        const dist = Math.hypot(e.clientX - this._downPtr.x, e.clientY - this._downPtr.y);
        if (dist <= 4) this._handleMeasureClick(e);
      }
      this._dragging = false;
      document.body.classList.remove('is-interacting');
    });
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      this.zoom = Math.max(0.15, Math.min(12, this.zoom * factor));
    }, { passive: false });
  }

  resize() {
    const parent = this.canvas.parentElement;
    const w = Math.max(1, parent ? parent.clientWidth : 1000);
    const h = Math.max(1, parent ? parent.clientHeight : 720);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.viewW = w;
    this.viewH = h;
    this.dpr = dpr;
  }

  setTheme(themeId) { if (SOFT_THEME[themeId]) this.themeId = themeId; }
  setShowGrid(show) { this.showGrid = Boolean(show); }
  setTransparentMode(enabled) { this.transparentMode = Boolean(enabled); }
  setOpacity(val) { this.opacity = Math.max(0.05, Math.min(0.95, Number(val))); }
  setWireframeMode(enabled) { this.wireframeMode = Boolean(enabled); }
  setProjection(isOrtho) { this.isOrtho = Boolean(isOrtho); }
  setMeasureMode(active) {
    this.measureActive = Boolean(active);
    this.canvas.style.cursor = this.measureActive ? 'crosshair' : 'grab';
  }
  clearMeasurements() {
    this.measurePoints = [];
    if (this.callbacks.onMeasureChange) this.callbacks.onMeasureChange(null);
  }
  toggleAnimationPlay() { return false; }

  fitCameraToModel(preset = 'iso') {
    const map = {
      iso: [0.72, 0.46],
      front: [0, 0.08],
      back: [Math.PI, 0.08],
      left: [-Math.PI / 2, 0.08],
      right: [Math.PI / 2, 0.08],
      top: [0, 1.48],
    };
    const [y, p] = map[preset] || map.iso;
    this.yaw = y;
    this.pitch = p;
    this.zoom = 1.0;
    this.panX = 0;
    this.panY = 0;
  }

  setClipSettings({ enabled, axis, fraction, flip }) {
    if (enabled !== undefined) this.clipEnabled = Boolean(enabled);
    if (axis !== undefined) this.clipAxis = axis;
    if (fraction !== undefined) this.clipFraction = Number(fraction);
    if (flip !== undefined) this.clipFlip = Boolean(flip);
  }

  setUpAxis(axis, refit = true) {
    this.upAxis = axis === 'z' ? 'z' : 'y';
    this._rebuildOrientedModel();
    if (refit) this.fitCameraToModel('iso');
  }

  async loadModelFromFile(fileObj) {
    this.clearMeasurements();
    const { path: filePath, name, data } = fileObj;
    const fallbackSrc = name || filePath || '';
    const dotIdx = fallbackSrc.lastIndexOf('.');
    const ext = String(fileObj.ext || (dotIdx >= 0 ? fallbackSrc.slice(dotIdx) : '')).toLowerCase();
    const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
    let parsed;
    if (ext === '.stl') parsed = parseAsciiOrBinaryStl(ab);
    else if (ext === '.obj') parsed = parseSimpleObj(data);
    else if (ext === '.off') parsed = parseSimpleOff(data);
    else parsed = { tris: [], vertsCount: 0 };

    this.rawTris = parsed.tris;
    this.rawVertsCount = parsed.vertsCount;
    this.upAxis = ext === '.stl' || ext === '.3mf' ? 'z' : 'y';
    this._rebuildOrientedModel();
    this.fitCameraToModel('iso');

    return {
      stats: this.modelStats,
      upAxis: this.upAxis,
      transparentMode: this.transparentMode,
      wireframeMode: this.wireframeMode,
      detectedMtl: false,
      missingNotes: ['当前运行于 2D 软件投影兜底模式（复杂 PBR 材质需 WebGL2 支持）。'],
      animations: [],
    };
  }

  _rebuildOrientedModel() {
    const rot = (p) => (this.upAxis === 'z' ? [p[0], p[2], -p[1]] : [p[0], p[1], p[2]]);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const rotated = this.rawTris.map((t) => {
      const p0 = rot(t.p0);
      const p1 = rot(t.p1);
      const p2 = rot(t.p2);
      for (const p of [p0, p1, p2]) {
        if (p[0] < minX) minX = p[0]; if (p[0] > maxX) maxX = p[0];
        if (p[1] < minY) minY = p[1]; if (p[1] > maxY) maxY = p[1];
        if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2];
      }
      return { p0, p1, p2, c: t.c };
    });

    if (rotated.length === 0) {
      minX = minY = minZ = -10;
      maxX = maxY = maxZ = 10;
    }

    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;
    const sizeX = maxX - minX;
    const sizeY = maxY - minY;
    const sizeZ = maxZ - minZ;

    let area = 0;
    let vol = 0;
    this.orientedTris = rotated.map((t) => {
      const p0 = [t.p0[0] - cx, t.p0[1] - minY, t.p0[2] - cz];
      const p1 = [t.p1[0] - cx, t.p1[1] - minY, t.p1[2] - cz];
      const p2 = [t.p2[0] - cx, t.p2[1] - minY, t.p2[2] - cz];
      const ab = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const ac = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      const nx = ab[1] * ac[2] - ab[2] * ac[1];
      const ny = ab[2] * ac[0] - ab[0] * ac[2];
      const nz = ab[0] * ac[1] - ab[1] * ac[0];
      const nLen = Math.hypot(nx, ny, nz);
      area += 0.5 * nLen;
      const cxp = p1[1] * p2[2] - p1[2] * p2[1];
      const cyp = p1[2] * p2[0] - p1[0] * p2[2];
      const czp = p1[0] * p2[1] - p1[1] * p2[0];
      vol += (p0[0] * cxp + p0[1] * cyp + p0[2] * czp) / 6.0;
      return {
        p0,
        p1,
        p2,
        n: nLen > 1e-8 ? [nx / nLen, ny / nLen, nz / nLen] : [0, 1, 0],
      };
    });

    this.bounds = {
      radius: Math.max(0.1, Math.hypot(sizeX, sizeY, sizeZ) * 0.5),
      centerY: sizeY * 0.5,
      size: { x: sizeX, y: sizeY, z: sizeZ },
    };

    this.modelStats = {
      meshCount: rotated.length > 0 ? 1 : 0,
      vertices: this.rawVertsCount || rotated.length * 3,
      triangles: rotated.length,
      size: { x: sizeX, y: sizeY, z: sizeZ },
      area,
      volume: Math.abs(vol),
      isWatertight: null,
      openBoundaryEdges: 0,
    };
  }

  _project(pt) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const py = pt[1] - (this.bounds ? this.bounds.centerY : 0);
    const x1 = pt[0] * cy - pt[2] * sy;
    const z1 = pt[0] * sy + pt[2] * cy;
    const y2 = py * cp - z1 * sp;
    const z2 = py * sp + z1 * cp;

    const r = this.bounds ? this.bounds.radius : 40;
    const camDist = r * 3.1;
    const scaleBase = (Math.min(this.viewW, this.viewH) * 0.42 * this.zoom) / r;
    const persp = this.isOrtho ? 1.0 : camDist / Math.max(0.1, camDist - z2);
    return {
      sx: this.viewW * 0.5 + this.panX + x1 * scaleBase * persp,
      sy: this.viewH * 0.5 + this.panY - y2 * scaleBase * persp,
      depth: z2,
      world: pt,
    };
  }

  _handleMeasureClick(e) {
    if (!this._projectedCache.length) return;
    const rect = this.canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    let best = null;
    for (let i = this._projectedCache.length - 1; i >= 0; i -= 1) {
      const item = this._projectedCache[i];
      const [a, b, c] = item.pts;
      const area2 = (b.sx - a.sx) * (c.sy - a.sy) - (b.sy - a.sy) * (c.sx - a.sx);
      if (Math.abs(area2) < 0.5) continue;
      const w0 = ((b.sx - mx) * (c.sy - my) - (b.sy - my) * (c.sx - mx)) / area2;
      const w1 = ((c.sx - mx) * (a.sy - my) - (c.sy - my) * (a.sx - mx)) / area2;
      const w2 = 1 - w0 - w1;
      if (w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02) {
        best = [
          a.world[0] * w0 + b.world[0] * w1 + c.world[0] * w2,
          a.world[1] * w0 + b.world[1] * w1 + c.world[1] * w2,
          a.world[2] * w0 + b.world[2] * w1 + c.world[2] * w2,
        ];
        break;
      }
    }
    if (!best) return;
    if (this.measurePoints.length >= 2) this.measurePoints = [best];
    else this.measurePoints.push(best);

    if (this.callbacks.onMeasureChange) {
      if (this.measurePoints.length === 1) {
        this.callbacks.onMeasureChange({ count: 1, p1: this.measurePoints[0] });
      } else {
        const p1 = this.measurePoints[0], p2 = this.measurePoints[1];
        const dx = Math.abs(p2[0] - p1[0]);
        const dy = Math.abs(p2[1] - p1[1]);
        const dz = Math.abs(p2[2] - p1[2]);
        this.callbacks.onMeasureChange({ count: 2, p1, p2, distance: Math.hypot(dx, dy, dz), dx, dy, dz });
      }
    }
  }

  _renderFrame() {
    const ctx = this.ctx;
    if (!ctx) return;
    const th = SOFT_THEME[this.themeId] || SOFT_THEME.u11;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = th.bg;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    const r = this.bounds ? this.bounds.radius : 45;
    if (this.showGrid) {
      const ext = r * 1.4;
      const step = ext / 5;
      ctx.strokeStyle = th.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = -5; k <= 5; k += 1) {
        const v = k * step;
        const a1 = this._project([v, 0, -ext]);
        const a2 = this._project([v, 0, ext]);
        ctx.moveTo(a1.sx, a1.sy);
        ctx.lineTo(a2.sx, a2.sy);
        const b1 = this._project([-ext, 0, v]);
        const b2 = this._project([ext, 0, v]);
        ctx.moveTo(b1.sx, b1.sy);
        ctx.lineTo(b2.sx, b2.sy);
      }
      ctx.stroke();
    }

    const stepStride = this.orientedTris.length > 9000 ? Math.ceil(this.orientedTris.length / 9000) : 1;
    const drawList = [];
    const axisIdx = this.clipAxis === 'x' ? 0 : this.clipAxis === 'y' ? 1 : 2;
    let clipThreshold = 0;
    if (this.clipEnabled && this.bounds) {
      const s = this.bounds.size;
      const minV = axisIdx === 1 ? 0 : -((axisIdx === 0 ? s.x : s.z) * 0.5);
      const span = axisIdx === 0 ? s.x : axisIdx === 1 ? s.y : s.z;
      clipThreshold = minV + span * this.clipFraction;
    }

    for (let i = 0; i < this.orientedTris.length; i += stepStride) {
      const t = this.orientedTris[i];
      if (this.clipEnabled) {
        const avgCoord = (t.p0[axisIdx] + t.p1[axisIdx] + t.p2[axisIdx]) / 3;
        if (this.clipFlip ? avgCoord < clipThreshold : avgCoord > clipThreshold) continue;
      }
      const p0 = this._project(t.p0);
      const p1 = this._project(t.p1);
      const p2 = this._project(t.p2);
      drawList.push({
        pts: [p0, p1, p2],
        depth: (p0.depth + p1.depth + p2.depth) / 3,
        n: t.n,
      });
    }

    drawList.sort((a, b) => a.depth - b.depth);
    this._projectedCache = drawList;

    const ldir = [-0.45, 0.72, 0.52];
    const lLen = Math.hypot(...ldir);
    const lx = ldir[0] / lLen, ly = ldir[1] / lLen, lz = ldir[2] / lLen;
    const gain = Math.min(1.35, 0.72 + this.keyIntensity * 0.25);

    for (const item of drawList) {
      const [a, b, c] = item.pts;
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.lineTo(c.sx, c.sy);
      ctx.closePath();

      const ndl = Math.max(0.18, Math.abs(item.n[0] * lx + item.n[1] * ly + item.n[2] * lz) * gain);
      const shade = Math.min(1.12, 0.35 + ndl * 0.68);
      const cr = Math.min(242, Math.round(th.fill[0] * shade));
      const cg = Math.min(238, Math.round(th.fill[1] * shade));
      const cb = Math.min(232, Math.round(th.fill[2] * shade));
      ctx.save();
      ctx.globalAlpha = this.transparentMode ? this.opacity : 1.0;
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fill();
      ctx.restore();
      if (this.wireframeMode) {
        ctx.strokeStyle = th.accent;
        ctx.lineWidth = 0.85;
        ctx.stroke();
      }
    }

    if (this.measurePoints.length > 0) {
      ctx.strokeStyle = th.accent;
      ctx.fillStyle = th.accent;
      ctx.lineWidth = 2;
      const proj = this.measurePoints.map((pt) => this._project(pt));
      if (proj.length === 2) {
        ctx.beginPath();
        ctx.moveTo(proj[0].sx, proj[0].sy);
        ctx.lineTo(proj[1].sx, proj[1].sy);
        ctx.stroke();
      }
      for (const p of proj) {
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  _startLoop() {
    const tick = () => {
      this._rafId = requestAnimationFrame(tick);
      this._renderFrame();
    };
    tick();
  }

  async exportModelBytes(format) {
    if (format === 'png') {
      this._renderFrame();
      const dataUrl = this.canvas.toDataURL('image/png');
      const binStr = atob(dataUrl.split(',')[1]);
      const out = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i += 1) out[i] = binStr.charCodeAt(i);
      return out;
    }
    if (format === 'obj') {
      const lines = ['# Atelier3D Exported OBJ'];
      let vi = 1;
      for (const t of this.orientedTris) {
        lines.push(`v ${t.p0[0]} ${t.p0[1]} ${t.p0[2]}`);
        lines.push(`v ${t.p1[0]} ${t.p1[1]} ${t.p1[2]}`);
        lines.push(`v ${t.p2[0]} ${t.p2[1]} ${t.p2[2]}`);
        lines.push(`f ${vi} ${vi + 1} ${vi + 2}`);
        vi += 3;
      }
      return new TextEncoder().encode(lines.join('\n'));
    }
    if (format === 'stl') {
      const buf = new ArrayBuffer(84 + this.orientedTris.length * 50);
      const dv = new DataView(buf);
      dv.setUint32(80, this.orientedTris.length, true);
      let off = 84;
      for (const t of this.orientedTris) {
        dv.setFloat32(off, t.n[0], true); dv.setFloat32(off + 4, t.n[1], true); dv.setFloat32(off + 8, t.n[2], true);
        dv.setFloat32(off + 12, t.p0[0], true); dv.setFloat32(off + 16, t.p0[1], true); dv.setFloat32(off + 20, t.p0[2], true);
        dv.setFloat32(off + 24, t.p1[0], true); dv.setFloat32(off + 28, t.p1[1], true); dv.setFloat32(off + 32, t.p1[2], true);
        dv.setFloat32(off + 36, t.p2[0], true); dv.setFloat32(off + 40, t.p2[1], true); dv.setFloat32(off + 44, t.p2[2], true);
        off += 50;
      }
      return new Uint8Array(buf);
    }
    throw new Error('软件兜底模式仅支持导出 STL / OBJ / PNG');
  }

  dispose() {
    cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
  }
}
