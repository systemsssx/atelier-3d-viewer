import { Atelier3DViewer } from './viewer3d.js';
import { SoftwareCanvas3DViewer } from './soft3d.js';
import { getAtelierAPI } from './bridge.js';

const api = getAtelierAPI();

const UNIT_DEFS = [
  { id: 'mm', label: 'mm', factorToMm: 1, volDivToCm3: 1000, areaUnit: 'mm²', areaDiv: 1 },
  { id: 'cm', label: 'cm', factorToMm: 10, volDivToCm3: 1, areaUnit: 'cm²', areaDiv: 1 },
  { id: 'm', label: 'm', factorToMm: 1000, volDivToCm3: 1e-6, areaUnit: 'm²', areaDiv: 1 },
  { id: 'in', label: 'in', factorToMm: 25.4, volDivToCm3: 1 / 16.387064, areaUnit: 'in²', areaDiv: 1 },
];

function _stripEmojiStr(str) {
  if (!str) return '';
  return String(str)
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F000}-\u{1F2FF}]/gu, '')
    .trim();
}

function formatNum(val, decimals = 2) {
  if (!Number.isFinite(val)) return '—';
  return val.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const dom = {
  canvas: document.getElementById('viewportCanvas'),
  stageWrap: document.getElementById('stageWrap'),
  stageHudTop: document.getElementById('stageHudTop'),
  emptyOverlay: document.getElementById('emptyOverlay'),
  sampleGrid: document.getElementById('sampleGrid'),
  btnToggleSamples: document.getElementById('btnToggleSamples'),
  btnCloseSamples: document.getElementById('btnCloseSamples'),
  btnEmptyOpen: document.getElementById('btnEmptyOpen'),
  btnOpenFile: document.getElementById('btnOpenFile'),
  btnPrevFile: document.getElementById('btnPrevFile'),
  btnNextFile: document.getElementById('btnNextFile'),
  siblingCounter: document.getElementById('siblingCounter'),
  fileTitlePill: document.getElementById('fileTitlePill'),
  btnResetView: document.getElementById('btnResetView'),
  btnToggleProjection: document.getElementById('btnToggleProjection'),
  btnToggleUpAxis: document.getElementById('btnToggleUpAxis'),

  btnTransparent: document.getElementById('btnTransparent'),
  opacityControl: document.getElementById('opacityControl'),
  opacitySlider: document.getElementById('opacitySlider'),
  opacityVal: document.getElementById('opacityVal'),
  btnWireframe: document.getElementById('btnWireframe'),

  themeButtons: document.querySelectorAll('[data-theme-target]'),
  viewButtons: document.querySelectorAll('[data-view]'),
  btnQuickShot: document.getElementById('btnQuickShot'),

  formatSeal: document.getElementById('formatSeal'),
  statVertices: document.getElementById('statVertices'),
  statTriangles: document.getElementById('statTriangles'),
  statDimensions: document.getElementById('statDimensions'),
  statArea: document.getElementById('statArea'),
  statVolume: document.getElementById('statVolume'),
  specNote: document.getElementById('specNote'),
  btnCycleUnit: document.getElementById('btnCycleUnit'),

  chkShowGrid: document.getElementById('chkShowGrid'),
  chkClipEnable: document.getElementById('chkClipEnable'),
  clipAxisGroup: document.getElementById('clipAxisGroup'),
  btnClipFlip: document.getElementById('btnClipFlip'),
  rangeClipPos: document.getElementById('rangeClipPos'),
  valClipPos: document.getElementById('valClipPos'),

  btnMeasureMode: document.getElementById('btnMeasureMode'),
  btnMeasureClear: document.getElementById('btnMeasureClear'),
  measureReadout: document.getElementById('measureReadout'),

  animBar: document.getElementById('animBar'),
  btnAnimPlay: document.getElementById('btnAnimPlay'),
  animClipName: document.getElementById('animClipName'),

  btnExportStl: document.getElementById('btnExportStl'),
  btnExportObj: document.getElementById('btnExportObj'),
  btnExportGlb: document.getElementById('btnExportGlb'),
  btnExportPng: document.getElementById('btnExportPng'),

  footerFileMeta: document.getElementById('footerFileMeta'),
  footerVersion: document.getElementById('footerVersion'),
};

const state = {
  currentFile: null,
  siblings: [],
  siblingIndex: -1,
  unitIdx: 0,
  themeId: 'vellum',
  lastMeasure: null,
  lastStats: null,
};

let hudTimer = null;

function showHudChip(text, level = 'ok', autoHideMs = 3200) {
  clearTimeout(hudTimer);
  const safe = _stripEmojiStr(text);
  if (!safe) {
    dom.stageHudTop.innerHTML = '';
    return;
  }
  dom.stageHudTop.innerHTML = '';
  const chip = document.createElement('div');
  chip.className = 'hud-chip';
  const dot = document.createElement('span');
  dot.className = `status-dot ${level === 'warn' ? 'warn' : level === 'err' ? 'err' : ''}`;
  const span = document.createElement('span');
  span.textContent = safe;
  chip.appendChild(dot);
  chip.appendChild(span);
  dom.stageHudTop.appendChild(chip);

  if (autoHideMs > 0) {
    hudTimer = setTimeout(() => {
      dom.stageHudTop.innerHTML = '';
    }, autoHideMs);
  }
}

function createViewerSafe(canvas, callbacks) {
  try {
    return new Atelier3DViewer(canvas, callbacks);
  } catch (err) {
    console.warn('WebGL2 unavailable, falling back to SoftwareCanvas3DViewer:', err);
    if (api.log) api.log('warn', 'WebGL2 unavailable, fallback to SoftwareCanvas3DViewer', String((err && err.stack) || err));
    return new SoftwareCanvas3DViewer(canvas, callbacks);
  }
}

const viewer = createViewerSafe(dom.canvas, {
  onMeasureChange: (info) => {
    state.lastMeasure = info;
    renderMeasureReadout();
  },
});

function renderMeasureReadout() {
  const info = state.lastMeasure;
  if (!info) {
    dom.measureReadout.textContent = viewer.measureActive ? '在模型表面点击两个采样点' : '';
    return;
  }
  const u = UNIT_DEFS[state.unitIdx];
  if (info.count === 1) {
    dom.measureReadout.textContent = '已锁定起点 P1，请点击终点 P2';
    return;
  }
  if (info.count === 2) {
    dom.measureReadout.textContent =
      `直线距 ${formatNum(info.distance, 2)} ${u.label}  (ΔX ${formatNum(info.dx, 2)} · ΔY ${formatNum(info.dy, 2)} · ΔZ ${formatNum(info.dz, 2)})`;
  }
}

function renderSpecs() {
  const stats = state.lastStats;
  if (!stats) return;
  const u = UNIT_DEFS[state.unitIdx];

  dom.statVertices.textContent = stats.vertices.toLocaleString('en-US');
  dom.statTriangles.textContent = stats.triangles.toLocaleString('en-US');
  dom.statDimensions.textContent =
    `${formatNum(stats.size.x, 2)} × ${formatNum(stats.size.y, 2)} × ${formatNum(stats.size.z, 2)} ${u.label}`;

  dom.statArea.textContent = `${formatNum(stats.area / u.areaDiv, 2)} ${u.areaUnit}`;
  const volCm3 = stats.volume / u.volDivToCm3;
  if (volCm3 > 0 && volCm3 < 0.05) {
    dom.statVolume.textContent = `${formatNum(stats.volume, 2)} ${u.label}³`;
  } else {
    dom.statVolume.textContent = `${formatNum(volCm3, 2)} cm³`;
  }
  renderMeasureReadout();
}

function applyTheme(themeId) {
  state.themeId = themeId;
  document.documentElement.setAttribute('data-theme', themeId);
  dom.themeButtons.forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.themeTarget === themeId);
  });
  viewer.setTheme(themeId);
}

function syncPreviewControlsUi() {
  const transOn = Boolean(viewer.transparentMode);
  const wireOn = Boolean(viewer.wireframeMode);
  const pct = Math.round((viewer.opacity ?? 0.38) * 100);
  dom.btnTransparent.classList.toggle('is-active', transOn);
  dom.opacityControl.classList.toggle('is-dim', !transOn);
  dom.opacitySlider.value = String(pct);
  dom.opacityVal.textContent = `${pct}%`;
  dom.btnWireframe.classList.toggle('is-active', wireOn);
}

function syncUpAxisButton(axis) {
  dom.btnToggleUpAxis.textContent = axis === 'z' ? 'Z 朝上' : 'Y 朝上';
}

function syncSiblingUi() {
  const total = state.siblings.length;
  const idx = state.siblingIndex;
  if (total > 1 && idx >= 0) {
    dom.siblingCounter.textContent = `${idx + 1} / ${total}`;
    dom.btnPrevFile.disabled = false;
    dom.btnNextFile.disabled = false;
  } else {
    dom.siblingCounter.textContent = '';
    dom.btnPrevFile.disabled = true;
    dom.btnNextFile.disabled = true;
  }
}

async function openModelPath(filePath) {
  if (!filePath) return;
  try {
    const fileObj = await api.readFile(filePath);
    const result = await viewer.loadModelFromFile(fileObj);

    state.currentFile = fileObj;
    state.lastStats = result.stats;
    state.lastMeasure = null;

    const maxDim = Math.max(result.stats.size.x, result.stats.size.y, result.stats.size.z);
    state.unitIdx = maxDim > 0 && maxDim < 2.0 ? 2 : 0;
    dom.btnCycleUnit.textContent = UNIT_DEFS[state.unitIdx].label;

    dom.emptyOverlay.hidden = true;
    dom.fileTitlePill.textContent = _stripEmojiStr(fileObj.name);
    dom.fileTitlePill.title = _stripEmojiStr(fileObj.path);
    dom.formatSeal.textContent = (fileObj.ext || '').replace('.', '').toUpperCase() || 'MODEL';
    dom.footerFileMeta.textContent = `${formatBytes(fileObj.size)} · ${result.stats.meshCount} 部件`;

    syncUpAxisButton(result.upAxis);
    syncPreviewControlsUi();
    renderSpecs();

    const notes = [];
    if (result.stats.isWatertight === true) {
      notes.push('网格校验：闭合流形实体，体积与耗材估算精确。');
    } else if (result.stats.isWatertight === false) {
      notes.push(`网格校验：存在 ${result.stats.openBoundaryEdges} 条开放边界边（非闭合曲面）。`);
    }
    if (result.detectedMtl) {
      notes.push('已自动挂载同目录 MTL 材质与贴图。');
    }
    if (result.missingNotes && result.missingNotes.length > 0) {
      notes.push(...result.missingNotes);
    }
    dom.specNote.textContent = _stripEmojiStr(notes.join(' '));

    if (result.animations && result.animations.length > 0) {
      dom.animBar.hidden = false;
      dom.btnAnimPlay.textContent = '暂停动画';
      dom.animClipName.textContent = _stripEmojiStr(result.animations[0]);
    } else {
      dom.animBar.hidden = true;
      dom.animClipName.textContent = '';
    }

    const sib = await api.listSiblings(fileObj.path);
    state.siblings = sib.files || [];
    state.siblingIndex = sib.currentIndex ?? -1;
    syncSiblingUi();

    showHudChip(`已载入 ${fileObj.name}`, 'ok', 2200);
    if (api.log) {
      api.log(
        'info',
        'model-loaded',
        `${fileObj.name} (${fileObj.ext}) tris=${result.stats.triangles} size=${fileObj.size}`,
      );
    }
    return result;
  } catch (err) {
    if (api.log) api.log('error', `model-load-failed: ${filePath}`, String((err && err.stack) || err));
    showHudChip(`载入失败: ${err.message || err}`, 'err', 5000);
    throw err;
  }
}

async function stepSibling(delta) {
  if (state.siblings.length <= 1 || state.siblingIndex < 0) return;
  const nextIdx = (state.siblingIndex + delta + state.siblings.length) % state.siblings.length;
  await openModelPath(state.siblings[nextIdx]);
}

async function exportWithDialog(format) {
  if (!state.currentFile) {
    showHudChip('请先打开模型后再导出', 'warn', 2600);
    return;
  }
  const base = state.currentFile.name.replace(/\.[^.]+$/, '');
  const filterMap = {
    stl: { name: 'Binary STL', extensions: ['stl'] },
    obj: { name: 'Wavefront OBJ', extensions: ['obj'] },
    glb: { name: 'Binary glTF (GLB)', extensions: ['glb'] },
    png: { name: 'PNG 渲染图', extensions: ['png'] },
  };
  const dlg = await api.saveExportDialog({
    defaultName: `${base}.${format}`,
    filters: [filterMap[format]],
  });
  if (!dlg || dlg.canceled || !dlg.filePath) return;

  try {
    const bytes = await viewer.exportModelBytes(format);
    await api.writeExportedFile(dlg.filePath, bytes);
    showHudChip(`已保存 ${format.toUpperCase()} 至 ${dlg.filePath}`, 'ok', 3400);
  } catch (err) {
    showHudChip(`导出失败: ${err.message || err}`, 'err', 4500);
  }
}

function toggleTransparentMode() {
  viewer.setTransparentMode(!viewer.transparentMode);
  syncPreviewControlsUi();
}

function toggleWireframeMode() {
  viewer.setWireframeMode(!viewer.wireframeMode);
  syncPreviewControlsUi();
}

function bindUiEvents() {
  dom.btnOpenFile.addEventListener('click', async () => {
    const picked = await api.openModelDialog();
    if (picked) await openModelPath(picked);
  });

  dom.btnEmptyOpen.addEventListener('click', async () => {
    const picked = await api.openModelDialog();
    if (picked) await openModelPath(picked);
  });

  if (dom.btnToggleSamples) {
    dom.btnToggleSamples.addEventListener('click', () => {
      dom.emptyOverlay.hidden = !dom.emptyOverlay.hidden;
    });
  }

  if (dom.btnCloseSamples) {
    dom.btnCloseSamples.addEventListener('click', () => {
      dom.emptyOverlay.hidden = true;
    });
  }

  dom.emptyOverlay.addEventListener('click', (e) => {
    if (e.target === dom.emptyOverlay && state.currentFile) {
      dom.emptyOverlay.hidden = true;
    }
  });

  dom.btnPrevFile.addEventListener('click', () => stepSibling(-1));
  dom.btnNextFile.addEventListener('click', () => stepSibling(1));

  dom.btnResetView.addEventListener('click', () => viewer.fitCameraToModel('iso'));

  dom.btnToggleProjection.addEventListener('click', () => {
    const next = !viewer.isOrtho;
    viewer.setProjection(next);
    dom.btnToggleProjection.textContent = next ? '正交' : '透视';
    dom.btnToggleProjection.classList.toggle('is-active', next);
  });

  dom.btnToggleUpAxis.addEventListener('click', () => {
    const next = viewer.upAxis === 'z' ? 'y' : 'z';
    viewer.setUpAxis(next, true);
    syncUpAxisButton(next);
    renderSpecs();
  });

  dom.btnTransparent.addEventListener('click', toggleTransparentMode);
  dom.opacitySlider.addEventListener('input', () => {
    const pct = Number(dom.opacitySlider.value);
    if (!viewer.transparentMode) {
      viewer.setTransparentMode(true);
    }
    viewer.setOpacity(pct / 100.0);
    syncPreviewControlsUi();
  });
  dom.btnWireframe.addEventListener('click', toggleWireframeMode);

  dom.themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeTarget));
  });

  dom.viewButtons.forEach((btn) => {
    btn.addEventListener('click', () => viewer.fitCameraToModel(btn.dataset.view));
  });

  dom.btnCycleUnit.addEventListener('click', () => {
    state.unitIdx = (state.unitIdx + 1) % UNIT_DEFS.length;
    dom.btnCycleUnit.textContent = UNIT_DEFS[state.unitIdx].label;
    renderSpecs();
  });

  dom.chkShowGrid.addEventListener('change', () => viewer.setShowGrid(dom.chkShowGrid.checked));

  dom.chkClipEnable.addEventListener('change', () => {
    viewer.setClipSettings({ enabled: dom.chkClipEnable.checked });
  });

  dom.clipAxisGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn) return;
    dom.clipAxisGroup.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('is-active'));
    btn.classList.add('is-active');
    viewer.setClipSettings({ axis: btn.dataset.axis });
  });

  dom.btnClipFlip.addEventListener('click', () => {
    const next = !viewer.clipFlip;
    dom.btnClipFlip.classList.toggle('is-active', next);
    viewer.setClipSettings({ flip: next });
  });

  dom.rangeClipPos.addEventListener('input', () => {
    const frac = Number(dom.rangeClipPos.value);
    dom.valClipPos.textContent = `${Math.round(frac * 100)}%`;
    viewer.setClipSettings({ fraction: frac });
  });

  dom.btnMeasureMode.addEventListener('click', () => {
    const next = !viewer.measureActive;
    viewer.setMeasureMode(next);
    dom.btnMeasureMode.classList.toggle('is-active', next);
    renderMeasureReadout();
  });

  dom.btnMeasureClear.addEventListener('click', () => {
    viewer.clearMeasurements();
  });

  dom.btnAnimPlay.addEventListener('click', () => {
    const playing = viewer.toggleAnimationPlay();
    dom.btnAnimPlay.textContent = playing ? '暂停动画' : '播放动画';
  });

  dom.btnQuickShot.addEventListener('click', () => exportWithDialog('png'));
  dom.btnExportPng.addEventListener('click', () => exportWithDialog('png'));
  dom.btnExportStl.addEventListener('click', () => exportWithDialog('stl'));
  dom.btnExportObj.addEventListener('click', () => exportWithDialog('obj'));
  dom.btnExportGlb.addEventListener('click', () => exportWithDialog('glb'));

  dom.stageWrap.addEventListener('dragover', (e) => {
    e.preventDefault();
    dom.stageWrap.classList.add('is-dragover');
  });
  dom.stageWrap.addEventListener('dragleave', (e) => {
    if (!dom.stageWrap.contains(e.relatedTarget)) {
      dom.stageWrap.classList.remove('is-dragover');
    }
  });
  dom.stageWrap.addEventListener('drop', async (e) => {
    e.preventDefault();
    dom.stageWrap.classList.remove('is-dragover');
    const files = e.dataTransfer && e.dataTransfer.files;
    if (!files || files.length === 0) return;
    const fp = api.resolveDroppedFile
      ? await api.resolveDroppedFile(files[0])
      : api.getPathForDroppedFile(files[0]);
    if (fp) await openModelPath(fp);
  });

  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
      e.preventDefault();
      dom.btnOpenFile.click();
    } else if (e.key === 'f' || e.key === 'F') {
      viewer.fitCameraToModel('iso');
    } else if (e.key === 'p' || e.key === 'P') {
      dom.btnToggleProjection.click();
    } else if (e.key === 't' || e.key === 'T') {
      toggleTransparentMode();
    } else if (e.key === 'w' || e.key === 'W') {
      toggleWireframeMode();
    } else if (e.key === 'ArrowLeft') {
      stepSibling(-1);
    } else if (e.key === 'ArrowRight') {
      stepSibling(1);
    } else if (e.key === 'Escape' && !dom.emptyOverlay.hidden && state.currentFile) {
      dom.emptyOverlay.hidden = true;
    }
  });

  api.onExternalFile((fp) => {
    openModelPath(fp);
  });
}

function populateSamples(sampleFiles) {
  dom.sampleGrid.innerHTML = '';
  const labels = {
    '01_precision_flange_gear.stl': '精密法兰齿轮座 (Binary STL)',
    '02_astrolabe_chalice.obj': '青铜星盘圣杯 (OBJ + MTL + 贴图)',
    '03_scanned_crystal.ply': '矿物晶簇扫描网格 (顶点色 PLY)',
    '04_archimedean_snub.off': '截角八面体 (标准 OFF)',
  };

  for (const item of sampleFiles) {
    const btn = document.createElement('button');
    btn.className = 'sample-item';
    const ext = document.createElement('span');
    ext.className = 'sample-ext';
    ext.textContent = item.ext.replace('.', '').toUpperCase();
    const nm = document.createElement('span');
    nm.className = 'sample-name';
    nm.textContent = labels[item.name] || _stripEmojiStr(item.name);
    btn.appendChild(ext);
    btn.appendChild(nm);
    btn.addEventListener('click', () => openModelPath(item.path));
    dom.sampleGrid.appendChild(btn);
  }
}

async function init() {
  bindUiEvents();
  applyTheme('vellum');
  syncPreviewControlsUi();
  try {
    const ctx = await api.getInitialContext();
    if (ctx.version) {
      dom.footerVersion.textContent = `v${ctx.version}`;
    }
    populateSamples(ctx.sampleFiles || []);

    if (ctx.initialFile) {
      await openModelPath(ctx.initialFile);
    } else if (ctx.sampleFiles && ctx.sampleFiles.length > 0) {
      await openModelPath(ctx.sampleFiles[0].path);
    } else {
      dom.emptyOverlay.hidden = false;
    }

    if (viewer.isSoftwareFallback) {
      showHudChip('已自动切换至 2D 软件三维投影兜底渲染', 'warn', 4500);
    }
  } catch (err) {
    if (api.log) api.log('error', 'init-failed', String((err && err.stack) || err));
    dom.emptyOverlay.hidden = false;
    showHudChip(`初始化异常: ${err.message || err}`, 'err', 6000);
  }
}

init();
