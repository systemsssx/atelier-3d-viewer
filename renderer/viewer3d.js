import * as THREE from 'three';
import { getAtelierAPI } from './bridge.js';
const api = getAtelierAPI();
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { MTLLoader } from 'three/addons/loaders/MTLLoader.js';
import { ThreeMFLoader } from 'three/addons/loaders/3MFLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { PLYLoader } from 'three/addons/loaders/PLYLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { ColladaLoader } from 'three/addons/loaders/ColladaLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const THEME_STAGE = {
  vellum: {
    bg: 0xcdc0a5,
    gridMajor: 0x7c6443,
    gridMinor: 0xa89474,
    solid: 0xcfc6b4,
    wire: 0x3b2a19,
    measure: 0x8e6e3e,
    clipOutline: 0x8e6e3e,
  },
  u05: {
    bg: 0xede6de,
    gridMajor: 0xa69486,
    gridMinor: 0xd4c9be,
    solid: 0xcfc6b4,
    wire: 0x3b2a19,
    measure: 0x8f4833,
    clipOutline: 0x8f4833,
  },
  u11: {
    bg: 0x141517,
    gridMajor: 0x3b414a,
    gridMinor: 0x23262b,
    solid: 0xd4cec4,
    wire: 0xbda375,
    measure: 0xdfc496,
    clipOutline: 0xc5a267,
  },
};

const DEDUP_WIRE_TRI_LIMIT = 80000;

function bytesToBlobUrl(uint8Arr, mime) {
  const blob = new Blob([uint8Arr], { type: mime || 'application/octet-stream' });
  return URL.createObjectURL(blob);
}

function decodeUtf8(uint8Arr) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(uint8Arr);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(uint8Arr);
    } catch {
      return new TextDecoder('utf-8').decode(uint8Arr);
    }
  }
}

function parseOFF(text) {
  const rawLines = text.split(/\r?\n/);
  const dataLines = rawLines
    .map((l) => {
      const idx = l.indexOf('#');
      return (idx >= 0 ? l.slice(0, idx) : l).trim();
    })
    .filter(Boolean);
  if (dataLines.length === 0) throw new Error('Empty OFF file');

  let lineIdx = 0;
  let hasColors = false;
  if (dataLines[lineIdx].toUpperCase().endsWith('OFF')) {
    const headerToken = dataLines[lineIdx].split(/\s+/)[0].toUpperCase();
    hasColors = headerToken.startsWith('C');
    const rest = dataLines[lineIdx].slice(headerToken.length).trim();
    if (rest) dataLines[lineIdx] = rest;
    else lineIdx += 1;
  }

  const counts = dataLines[lineIdx++].split(/\s+/).map(Number);
  const vCount = counts[0];
  const fCount = counts[1];

  const verts = [];
  const vColors = [];
  let foundVertColor = false;

  for (let i = 0; i < vCount; i += 1) {
    const parts = dataLines[lineIdx++].split(/\s+/).map(Number);
    verts.push([parts[0] || 0, parts[1] || 0, parts[2] || 0]);
    if (parts.length >= 6 || hasColors) {
      foundVertColor = true;
      const scale = parts[3] > 1.0 || parts[4] > 1.0 || parts[5] > 1.0 ? 1 / 255 : 1;
      vColors.push([
        (parts[3] ?? 200) * scale,
        (parts[4] ?? 200) * scale,
        (parts[5] ?? 200) * scale,
      ]);
    }
  }

  const positions = [];
  const colors = [];
  let hasFaceColors = false;

  for (let f = 0; f < fCount; f += 1) {
    const parts = dataLines[lineIdx++].split(/\s+/).map(Number);
    const n = parts[0];
    if (!Number.isFinite(n) || n < 3) continue;
    const indices = parts.slice(1, 1 + n);
    let faceCol = null;
    if (parts.length >= 1 + n + 3) {
      hasFaceColors = true;
      const r = parts[1 + n];
      const g = parts[1 + n + 1];
      const b = parts[1 + n + 2];
      const scale = r > 1.0 || g > 1.0 || b > 1.0 ? 1 / 255 : 1;
      faceCol = [r * scale, g * scale, b * scale];
    }

    for (let k = 1; k < n - 1; k += 1) {
      const tri = [indices[0], indices[k], indices[k + 1]];
      for (const vi of tri) {
        const p = verts[vi] || [0, 0, 0];
        positions.push(p[0], p[1], p[2]);
        if (foundVertColor) {
          const vc = vColors[vi] || [0.8, 0.8, 0.8];
          colors.push(vc[0], vc[1], vc[2]);
        } else if (faceCol) {
          colors.push(faceCol[0], faceCol[1], faceCol[2]);
        }
      }
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  if ((foundVertColor || hasFaceColors) && colors.length === positions.length) {
    geom.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  geom.computeVertexNormals();
  return geom;
}

export class Atelier3DViewer {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;

    this.themeId = 'vellum';
    this.transparentMode = false;
    this.opacity = 0.38;
    this.wireframeMode = false;
    this.upAxis = 'y';
    this.isOrtho = false;
    this.showGrid = true;

    this.clipEnabled = false;
    this.clipAxis = 'y';
    this.clipFraction = 0.5;
    this.clipFlip = false;
    this.clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);

    this.measureActive = false;
    this.measurePoints = [];

    this.loadedRoot = null;
    this.partRecords = [];
    this.modelBounds = null;
    this.modelStats = null;
    this.blobUrls = [];
    this.mixer = null;
    this.animClips = [];
    this.animPlaying = false;

    this.raycaster = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this._pointerDownPos = null;
    this._rafId = 0;
    this._renderErrLogged = false;

    this._initScene();
    this._bindEvents();
    this._startLoop();
  }

  _initScene() {
    const width = Math.max(1, this.canvas.clientWidth || 1000);
    const height = Math.max(1, this.canvas.clientHeight || 720);

    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: false,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch (_err) {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        alpha: false,
        preserveDrawingBuffer: true,
      });
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.localClippingEnabled = true;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(THEME_STAGE[this.themeId].bg);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();

    const aspect = width / height;
    this.perspCamera = new THREE.PerspectiveCamera(40, aspect, 0.05, 5000);
    this.orthoCamera = new THREE.OrthographicCamera(-50 * aspect, 50 * aspect, 50, -50, 0.05, 5000);
    this.camera = this.perspCamera;
    this.camera.position.set(110, 82, 118);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.zoomToCursor = true;
    this.controls.maxDistance = 10000;

    // 雕塑级三点工程布光（对齐 LogoCAD）
    this.ambLight = new THREE.HemisphereLight(0xf6ecd8, 0x6d5a42, 0.72);
    this.scene.add(this.ambLight);

    this.keyLight = new THREE.DirectionalLight(0xfff5e4, 1.35);
    this.keyLight.position.set(1.4, 2.2, 1.6);
    this.scene.add(this.keyLight);

    this.fillLight = new THREE.DirectionalLight(0xd9e1e8, 0.65);
    this.fillLight.position.set(-1.8, 0.9, -1.2);
    this.scene.add(this.fillLight);

    this.rimLight = new THREE.DirectionalLight(0xe0c088, 0.48);
    this.rimLight.position.set(0.2, -1.2, -1.5);
    this.scene.add(this.rimLight);

    // 模型承载层级（严禁修改原始顶点坐标）
    this.modelPivot = new THREE.Group();
    this.orientationGroup = new THREE.Group();
    this.offsetGroup = new THREE.Group();
    this.modelPivot.add(this.orientationGroup);
    this.orientationGroup.add(this.offsetGroup);
    this.scene.add(this.modelPivot);

    // 舞台地坪刻度网
    this.floorGroup = new THREE.Group();
    this.scene.add(this.floorGroup);
    this._rebuildFloorGrid(120);

    // 剖切面框辅助指示
    this.clipHelperGroup = new THREE.Group();
    this.clipHelperGroup.visible = false;
    this.scene.add(this.clipHelperGroup);

    // 两点测距视觉标尺
    this.measureGroup = new THREE.Group();
    this.scene.add(this.measureGroup);

    this.resize();
  }

  _rebuildFloorGrid(extent) {
    while (this.floorGroup.children.length > 0) {
      const ch = this.floorGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }

    const st = THEME_STAGE[this.themeId] || THEME_STAGE.vellum;
    const size = Math.max(10, extent * 2.4);
    const grid = new THREE.GridHelper(size, 20, st.gridMajor, st.gridMinor);
    grid.material.transparent = true;
    grid.material.opacity = this.themeId === 'u11' ? 0.52 : 0.36;
    this.floorGroup.add(grid);

    const ringRadius = size * 0.34;
    const ringPts = [];
    for (let i = 0; i <= 96; i += 1) {
      const a = (i / 96) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a) * ringRadius, 0.0005 * size, Math.sin(a) * ringRadius));
    }
    const ringGeom = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: st.gridMajor,
      transparent: true,
      opacity: 0.45,
    });
    this.floorGroup.add(new THREE.Line(ringGeom, ringMat));
    this.floorGroup.visible = this.showGrid;
  }

  _bindEvents() {
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);

    this.controls.addEventListener('start', () => {
      document.body.classList.add('is-interacting');
    });
    this.controls.addEventListener('end', () => {
      document.body.classList.remove('is-interacting');
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this._pointerDownPos = { x: e.clientX, y: e.clientY };
    });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!this.measureActive || !this._pointerDownPos || !this.loadedRoot) return;
      const dist = Math.hypot(e.clientX - this._pointerDownPos.x, e.clientY - this._pointerDownPos.y);
      if (dist > 4 || e.button !== 0) return;
      this._handleMeasureClick(e);
    });
  }

  _startLoop() {
    const tick = () => {
      this._rafId = requestAnimationFrame(tick);
      try {
        const dt = this.clock.getDelta();
        if (this.mixer && this.animPlaying) {
          this.mixer.update(dt);
        }
        this.controls.update();
        this.renderer.render(this.scene, this.camera);
      } catch (err) {
        if (!this._renderErrLogged) {
          this._renderErrLogged = true;
          if (api.log) api.log('error', 'render-loop-exception', String((err && err.stack) || err));
        }
      }
    };
    tick();
  }

  resize() {
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent ? parent.clientWidth : window.innerWidth);
    const height = Math.max(1, parent ? parent.clientHeight : window.innerHeight);

    this.renderer.setSize(width, height, false);
    const aspect = width / height;
    this.perspCamera.aspect = aspect;
    this.perspCamera.updateProjectionMatrix();

    const halfH = Math.abs(this.orthoCamera.top);
    this.orthoCamera.left = -halfH * aspect;
    this.orthoCamera.right = halfH * aspect;
    this.orthoCamera.updateProjectionMatrix();
  }

  setTheme(themeId) {
    if (!THEME_STAGE[themeId]) return;
    this.themeId = themeId;
    const st = THEME_STAGE[themeId];
    this.scene.background = new THREE.Color(st.bg);

    for (const r of this.partRecords) {
      if (r.usesThemeSolid) {
        const mats = Array.isArray(r.matOpaque) ? r.matOpaque : [r.matOpaque];
        for (const m of mats) {
          if (m && m.color) m.color.setHex(st.solid);
        }
        if (r.matBack && r.matBack.color) r.matBack.color.setHex(st.solid);
        if (r.matFront && r.matFront.color) r.matFront.color.setHex(st.solid);
      }
      if (r.matWire && r.matWire.color) {
        r.matWire.color.setHex(st.wire);
      }
    }

    const extent = this.modelBounds ? this.modelBounds.radius : 60;
    this._rebuildFloorGrid(extent);
    this._updateMeasureVisuals();
    this._updateClipHelper();
  }

  setShowGrid(show) {
    this.showGrid = Boolean(show);
    this.floorGroup.visible = this.showGrid;
  }

  _disposeMaterialItem(m, disposedSet) {
    if (!m || disposedSet.has(m)) return;
    disposedSet.add(m);
    for (const key of Object.keys(m)) {
      if (m[key] && m[key].isTexture) m[key].dispose();
    }
    m.dispose();
  }

  _disposeCurrentModel() {
    this.clearMeasurements();
    this.animClips = [];
    this.animPlaying = false;
    if (this.mixer) {
      this.mixer.stopAllAction();
      this.mixer = null;
    }

    const disposedGeoms = new Set();
    const disposedMats = new Set();

    for (const r of this.partRecords) {
      if (r.wireGeom && !disposedGeoms.has(r.wireGeom)) {
        disposedGeoms.add(r.wireGeom);
        r.wireGeom.dispose();
      }
      if (r.geom && !disposedGeoms.has(r.geom)) {
        disposedGeoms.add(r.geom);
        r.geom.dispose();
      }
      const opaqueList = Array.isArray(r.matOpaque) ? r.matOpaque : [r.matOpaque];
      for (const m of opaqueList) this._disposeMaterialItem(m, disposedMats);
      this._disposeMaterialItem(r.matBack, disposedMats);
      this._disposeMaterialItem(r.matFront, disposedMats);
      this._disposeMaterialItem(r.matWire, disposedMats);
    }
    this.partRecords = [];

    if (this.loadedRoot) {
      this.offsetGroup.remove(this.loadedRoot);
      this.loadedRoot.traverse((obj) => {
        if (obj.geometry && !disposedGeoms.has(obj.geometry)) {
          disposedGeoms.add(obj.geometry);
          obj.geometry.dispose();
        }
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) this._disposeMaterialItem(m, disposedMats);
        }
      });
      this.loadedRoot = null;
    }

    for (const url of this.blobUrls) {
      URL.revokeObjectURL(url);
    }
    this.blobUrls = [];
    this.modelBounds = null;
    this.modelStats = null;
  }

  async _createResolvedManager(baseFilePath, refList) {
    const urlMap = new Map();
    const uniqueRefs = [...new Set(refList.filter(Boolean))];
    for (const ref of uniqueRefs) {
      if (/^(https?:|data:|blob:)/i.test(ref)) continue;
      const res = await api.resolveResource(baseFilePath, ref);
      if (res && res.ok) {
        const blobUrl = bytesToBlobUrl(res.data, res.mime);
        this.blobUrls.push(blobUrl);
        urlMap.set(ref, blobUrl);
        const norm = ref.replace(/\\/g, '/');
        urlMap.set(norm, blobUrl);
        const base = norm.split('/').pop();
        if (base && !urlMap.has(base)) urlMap.set(base, blobUrl);
        if (res.name && !urlMap.has(res.name)) urlMap.set(res.name, blobUrl);
      }
    }

    const manager = new THREE.LoadingManager();
    manager.setURLModifier((url) => {
      if (urlMap.has(url)) return urlMap.get(url);
      const clean = String(url).replace(/^(\.\/)+/, '').replace(/\\/g, '/');
      if (urlMap.has(clean)) return urlMap.get(clean);
      const base = clean.split('/').pop();
      if (base && urlMap.has(base)) return urlMap.get(base);
      return url;
    });
    return {
      manager,
      resolvedCount: uniqueRefs.filter((r) => urlMap.has(r) || urlMap.has(r.replace(/\\/g, '/').split('/').pop())).length,
    };
  }

  _extractMtlTextureRefs(mtlText) {
    const refs = [];
    const lines = mtlText.split(/\r?\n/);
    const texRegex = /^\s*(?:map_Ka|map_Kd|map_Ks|map_Ke|map_Ns|map_d|map_Bump|map_bump|bump|disp|decal|refl)\s+(.+)$/i;
    for (const line of lines) {
      const m = line.match(texRegex);
      if (!m) continue;
      const rest = m[1].trim();
      const parts = rest.split(/\s+/);
      let fileToken = parts[parts.length - 1];
      const quoted = rest.match(/"([^"]+)"/);
      if (quoted) fileToken = quoted[1];
      refs.push(fileToken);
    }
    return refs;
  }

  async loadModelFromFile(fileObj) {
    this._disposeCurrentModel();

    const { path: filePath, name, data } = fileObj;
    const fallbackSrc = name || filePath || '';
    const dotIdx = fallbackSrc.lastIndexOf('.');
    const ext = String(fileObj.ext || (dotIdx >= 0 ? fallbackSrc.slice(dotIdx) : '')).toLowerCase();
    const arrayBuffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);

    let root = null;
    let detectedMtl = false;
    const missingNotes = [];
    const suggestedUpAxis = ext === '.stl' || ext === '.3mf' ? 'z' : 'y';

    if (ext === '.stl') {
      const loader = new STLLoader();
      const geom = loader.parse(arrayBuffer);
      if (!geom.attributes.normal) geom.computeVertexNormals();
      const hasColor = Boolean(geom.attributes.color);
      const mat = new THREE.MeshStandardMaterial({
        color: hasColor ? 0xffffff : THEME_STAGE[this.themeId].solid,
        vertexColors: hasColor,
        side: THREE.DoubleSide,
      });
      mat.userData = { isPlaceholder: !hasColor };
      root = new THREE.Group();
      root.add(new THREE.Mesh(geom, mat));
    } else if (ext === '.obj') {
      const objText = decodeUtf8(data);
      const mtlMatch = objText.match(/^\s*mtllib\s+(.+)$/im);
      const candidateMtlRefs = [];
      if (mtlMatch) candidateMtlRefs.push(mtlMatch[1].trim());
      candidateMtlRefs.push(name.replace(/\.obj$/i, '.mtl'));

      let mtlRes = null;
      for (const ref of candidateMtlRefs) {
        const probe = await api.resolveResource(filePath, ref);
        if (probe && probe.ok) {
          mtlRes = probe;
          break;
        }
      }

      const objLoader = new OBJLoader();
      if (mtlRes) {
        const mtlText = decodeUtf8(mtlRes.data);
        const texRefs = this._extractMtlTextureRefs(mtlText);
        const { manager } = await this._createResolvedManager(mtlRes.resolvedPath, texRefs);
        const mtlLoader = new MTLLoader(manager);
        mtlLoader.setResourcePath('');
        const materials = mtlLoader.parse(mtlText, '');
        materials.preload();
        objLoader.setMaterials(materials);
        detectedMtl = true;
      } else if (mtlMatch) {
        missingNotes.push(`未找到附属材质 ${mtlMatch[1].trim()}，已回退默认器物材质`);
      }

      root = objLoader.parse(objText);
      root.traverse((obj) => {
        if (obj.isMesh && obj.geometry && !obj.geometry.attributes.normal) {
          obj.geometry.computeVertexNormals();
        }
      });
    } else if (ext === '.3mf') {
      const loader = new ThreeMFLoader();
      root = loader.parse(arrayBuffer);
    } else if (ext === '.glb' || ext === '.gltf') {
      const refs = [];
      if (ext === '.gltf') {
        try {
          const json = JSON.parse(decodeUtf8(data));
          if (Array.isArray(json.buffers)) refs.push(...json.buffers.map((b) => b.uri));
          if (Array.isArray(json.images)) refs.push(...json.images.map((im) => im.uri));
        } catch {
          // ignore scan error
        }
      }
      const { manager } = await this._createResolvedManager(filePath, refs);
      const gltfLoader = new GLTFLoader(manager);
      const dracoLoader = new DRACOLoader(manager);
      dracoLoader.setDecoderPath('./vendor/three/examples/jsm/libs/draco/gltf/');
      gltfLoader.setDRACOLoader(dracoLoader);

      const gltf = await new Promise((resolve, reject) => {
        gltfLoader.parse(arrayBuffer, '', resolve, reject);
      });
      dracoLoader.dispose();
      root = gltf.scene || new THREE.Group();
      if (Array.isArray(gltf.animations) && gltf.animations.length > 0) {
        this.animClips = gltf.animations;
      }
    } else if (ext === '.ply') {
      const loader = new PLYLoader();
      const geom = loader.parse(arrayBuffer);
      const hasColor = Boolean(geom.attributes.color);
      root = new THREE.Group();
      const textPeek = decodeUtf8(data.subarray(0, Math.min(data.length, 2048)));
      const hasFaceHeader = /element\s+face\s+[1-9]/i.test(textPeek);
      if (hasFaceHeader || geom.index) {
        if (!geom.attributes.normal) geom.computeVertexNormals();
        const mat = new THREE.MeshStandardMaterial({
          color: hasColor ? 0xffffff : THEME_STAGE[this.themeId].solid,
          vertexColors: hasColor,
          side: THREE.DoubleSide,
        });
        mat.userData = { isPlaceholder: !hasColor };
        root.add(new THREE.Mesh(geom, mat));
      } else {
        geom.computeBoundingSphere();
        const ptSize = geom.boundingSphere ? Math.max(0.01, geom.boundingSphere.radius * 0.015) : 0.4;
        const ptsMat = new THREE.PointsMaterial({
          size: ptSize,
          vertexColors: hasColor,
          color: hasColor ? 0xffffff : THEME_STAGE[this.themeId].solid,
        });
        root.add(new THREE.Points(geom, ptsMat));
      }
    } else if (ext === '.fbx') {
      const rawStr = new TextDecoder('latin1').decode(data);
      const refMatches = [...rawStr.matchAll(/([A-Za-z0-9_\-./\\ ]+\.(?:png|jpg|jpeg|webp|tga|bmp))/gi)].map((m) => m[1]);
      const { manager } = await this._createResolvedManager(filePath, refMatches);
      const loader = new FBXLoader(manager);
      root = loader.parse(arrayBuffer, '');
      if (Array.isArray(root.animations) && root.animations.length > 0) {
        this.animClips = root.animations;
      }
    } else if (ext === '.dae') {
      const xmlText = decodeUtf8(data);
      const texMatches = [...xmlText.matchAll(/<init_from>([^<]+)<\/init_from>/gi)].map((m) => m[1].trim());
      const { manager } = await this._createResolvedManager(filePath, texMatches);
      const loader = new ColladaLoader(manager);
      const dae = loader.parse(xmlText, '');
      root = dae.scene || new THREE.Group();
    } else if (ext === '.off') {
      const geom = parseOFF(decodeUtf8(data));
      const hasColor = Boolean(geom.attributes.color);
      const mat = new THREE.MeshStandardMaterial({
        color: hasColor ? 0xffffff : THEME_STAGE[this.themeId].solid,
        vertexColors: hasColor,
        side: THREE.DoubleSide,
      });
      mat.userData = { isPlaceholder: !hasColor };
      root = new THREE.Group();
      root.add(new THREE.Mesh(geom, mat));
    } else {
      throw new Error(`不支持的格式: ${ext}`);
    }

    this.loadedRoot = root;
    this._buildPartRecords(root, detectedMtl, ext);

    if (this.animClips.length > 0) {
      this.mixer = new THREE.AnimationMixer(root);
      const action = this.mixer.clipAction(this.animClips[0]);
      action.play();
      this.animPlaying = true;
    }

    this.offsetGroup.add(root);

    this.setUpAxis(suggestedUpAxis, false);
    this._computeAndCenterModel();
    this._applyRenderModes();
    this.fitCameraToModel('iso');

    return {
      stats: this.modelStats,
      upAxis: this.upAxis,
      transparentMode: this.transparentMode,
      wireframeMode: this.wireframeMode,
      detectedMtl,
      missingNotes,
      animations: this.animClips.map((c) => c.name || 'Clip 1'),
    };
  }

  _buildPartRecords(root, detectedMtl, ext) {
    // 先静态收集 Mesh 再构筑平滑的 partRecords，绝不在 traverse 回调中向子树插节点！
    const sourceMeshes = [];
    root.traverse((obj) => {
      if (obj.isMesh && obj.geometry) sourceMeshes.push(obj);
    });

    const stage = THEME_STAGE[this.themeId] || THEME_STAGE.vellum;
    const formatHasMaterials = detectedMtl || ext === '.glb' || ext === '.gltf' || ext === '.3mf' || ext === '.fbx' || ext === '.dae';

    for (const mesh of sourceMeshes) {
      const geom = mesh.geometry;
      if (!geom.attributes.normal) geom.computeVertexNormals();

      const origMats = mesh.material ? (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) : [];
      const hasVertexColorsAttr = Boolean(geom.attributes.color);
      const primaryNonPlaceholder = origMats.find((m) => m && !m.userData?.isPlaceholder) || null;
      const hasRichAppearance =
        formatHasMaterials ||
        hasVertexColorsAttr ||
        origMats.some(
          (m) =>
            m &&
            !m.userData?.isPlaceholder &&
            (m.map || m.vertexColors || (m.color && m.color.getHex() !== 0xffffff)),
        );

      let baseColor = new THREE.Color(stage.solid);
      if (hasVertexColorsAttr) {
        baseColor = new THREE.Color(0xffffff);
      } else if (hasRichAppearance && primaryNonPlaceholder && primaryNonPlaceholder.color) {
        baseColor = primaryNonPlaceholder.color.clone();
      }

      const primaryMap = primaryNonPlaceholder && primaryNonPlaceholder.map ? primaryNonPlaceholder.map : null;
      const hasVertexColors = Boolean(hasVertexColorsAttr || (primaryNonPlaceholder && primaryNonPlaceholder.vertexColors));

      let matOpaque;
      if (hasRichAppearance && mesh.material) {
        const adapt = (m) => {
          m.side = THREE.DoubleSide;
          m.polygonOffset = true;
          m.polygonOffsetFactor = 1.5;
          m.polygonOffsetUnits = 1.5;
          m.needsUpdate = true;
          return m;
        };
        matOpaque = Array.isArray(mesh.material) ? mesh.material.map(adapt) : adapt(mesh.material);
      } else {
        for (const m of origMats) {
          if (m && m.userData?.isPlaceholder) m.dispose();
        }
        matOpaque = new THREE.MeshPhysicalMaterial({
          color: baseColor,
          vertexColors: hasVertexColors,
          roughness: 0.38,
          metalness: 0.24,
          clearcoat: 0.16,
          clearcoatRoughness: 0.35,
          envMapIntensity: 0.9,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1.5,
          polygonOffsetUnits: 1.5,
        });
        mesh.material = matOpaque;
      }

      const matBack = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        map: primaryMap,
        vertexColors: hasVertexColors,
        roughness: 0.32,
        metalness: 0.15,
        transparent: true,
        opacity: Math.max(0.04, this.opacity * 0.58),
        side: THREE.BackSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1.5,
        polygonOffsetUnits: 1.5,
      });

      const matFront = new THREE.MeshPhysicalMaterial({
        color: baseColor,
        map: primaryMap,
        vertexColors: hasVertexColors,
        roughness: 0.28,
        metalness: 0.18,
        transparent: true,
        opacity: this.opacity,
        side: THREE.FrontSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: 1.5,
        polygonOffsetUnits: 1.5,
      });

      const parent = mesh.parent;
      const partGroup = new THREE.Group();
      partGroup.name = mesh.name ? `${mesh.name}_atelier_part` : 'atelier_part';
      partGroup.position.copy(mesh.position);
      partGroup.quaternion.copy(mesh.quaternion);
      partGroup.scale.copy(mesh.scale);
      partGroup.visible = mesh.visible;
      partGroup.userData.isAtelierPartGroup = true;

      if (parent) {
        const idx = parent.children.indexOf(mesh);
        if (idx >= 0) {
          parent.remove(mesh);
          parent.add(partGroup);
          const lastIdx = parent.children.length - 1;
          if (idx < lastIdx) {
            parent.children.splice(idx, 0, parent.children.pop());
          }
        }
      }

      if (!mesh.isSkinnedMesh) {
        mesh.position.set(0, 0, 0);
        mesh.quaternion.identity();
        mesh.scale.set(1, 1, 1);
      }
      mesh.renderOrder = 0;
      mesh.userData.isPrimaryMesh = true;
      partGroup.add(mesh);

      const solidBack = new THREE.Mesh(geom, matBack);
      solidBack.renderOrder = 1;
      solidBack.userData.isHelperClone = true;

      const solidFront = new THREE.Mesh(geom, matFront);
      solidFront.renderOrder = 2;
      solidFront.userData.isHelperClone = true;

      partGroup.add(solidBack, solidFront);

      const triCount = geom.index
        ? Math.floor(geom.index.count / 3)
        : Math.floor((geom.attributes.position?.count || 0) / 3);

      this.partRecords.push({
        partGroup,
        geom,
        triCount,
        solidOpaque: mesh,
        solidBack,
        solidFront,
        matOpaque,
        matBack,
        matFront,
        triWire: null,
        wireGeom: null,
        matWire: null,
        usesThemeSolid: !hasRichAppearance,
      });
    }
  }

  _buildFastWireGeometry(geom, triCount) {
    if (triCount <= DEDUP_WIRE_TRI_LIMIT) {
      return new THREE.WireframeGeometry(geom);
    }
    const wireGeom = new THREE.BufferGeometry();
    wireGeom.setAttribute('position', geom.attributes.position);
    const lineIdx = new Uint32Array(triCount * 6);
    if (geom.index) {
      const idxArr = geom.index.array;
      for (let t = 0; t < triCount; t += 1) {
        const src = t * 3;
        const dst = t * 6;
        const a = idxArr[src];
        const b = idxArr[src + 1];
        const c = idxArr[src + 2];
        lineIdx[dst] = a;
        lineIdx[dst + 1] = b;
        lineIdx[dst + 2] = b;
        lineIdx[dst + 3] = c;
        lineIdx[dst + 4] = c;
        lineIdx[dst + 5] = a;
      }
    } else {
      for (let t = 0; t < triCount; t += 1) {
        const a = t * 3;
        const b = a + 1;
        const c = a + 2;
        const dst = t * 6;
        lineIdx[dst] = a;
        lineIdx[dst + 1] = b;
        lineIdx[dst + 2] = b;
        lineIdx[dst + 3] = c;
        lineIdx[dst + 4] = c;
        lineIdx[dst + 5] = a;
      }
    }
    wireGeom.setIndex(new THREE.BufferAttribute(lineIdx, 1));
    return wireGeom;
  }

  _ensureTriWire(rec) {
    if (rec.triWire) return;
    const st = THEME_STAGE[this.themeId] || THEME_STAGE.vellum;
    const wireGeom = this._buildFastWireGeometry(rec.geom, rec.triCount);
    const matWire = new THREE.LineBasicMaterial({
      color: st.wire,
      transparent: true,
      opacity: this.transparentMode ? 0.46 : 0.32,
      depthWrite: false,
      clippingPlanes: this.clipEnabled ? [this.clipPlane] : [],
    });
    const triWire = new THREE.LineSegments(wireGeom, matWire);
    triWire.renderOrder = 3;
    triWire.userData.isHelperClone = true;
    rec.partGroup.add(triWire);
    rec.wireGeom = wireGeom;
    rec.matWire = matWire;
    rec.triWire = triWire;
  }

  _applyRenderModes() {
    const planes = this.clipEnabled ? [this.clipPlane] : [];
    const backOpacity = Math.max(0.04, this.opacity * 0.58);
    const wireOpacity = this.transparentMode ? 0.46 : 0.32;

    for (const r of this.partRecords) {
      r.solidOpaque.visible = !this.transparentMode;
      r.solidBack.visible = this.transparentMode;
      r.solidFront.visible = this.transparentMode;

      const opList = Array.isArray(r.matOpaque) ? r.matOpaque : [r.matOpaque];
      for (const m of opList) {
        if (!m) continue;
        m.clippingPlanes = planes;
        m.needsUpdate = true;
      }

      r.matBack.opacity = backOpacity;
      r.matBack.clippingPlanes = planes;
      r.matBack.needsUpdate = true;

      r.matFront.opacity = this.opacity;
      r.matFront.clippingPlanes = planes;
      r.matFront.needsUpdate = true;

      if (this.wireframeMode && !r.triWire && r.triCount > 0) {
        this._ensureTriWire(r);
      }
      if (r.triWire && r.matWire) {
        r.triWire.visible = this.wireframeMode;
        r.matWire.opacity = wireOpacity;
        r.matWire.clippingPlanes = planes;
        r.matWire.needsUpdate = true;
      }
    }
  }

  setTransparentMode(enabled) {
    this.transparentMode = Boolean(enabled);
    this._applyRenderModes();
  }

  setOpacity(val) {
    this.opacity = Math.max(0.05, Math.min(0.95, Number(val)));
    this._applyRenderModes();
  }

  setWireframeMode(enabled) {
    this.wireframeMode = Boolean(enabled);
    this._applyRenderModes();
  }

  setUpAxis(axis, refit = true) {
    this.upAxis = axis === 'z' ? 'z' : 'y';
    this.orientationGroup.rotation.set(this.upAxis === 'z' ? -Math.PI / 2 : 0, 0, 0);
    if (this.loadedRoot) {
      this._computeAndCenterModel();
      if (refit) this.fitCameraToModel('iso');
    }
  }

  _computeAndCenterModel() {
    if (!this.loadedRoot) return;

    this.offsetGroup.position.set(0, 0, 0);
    this.modelPivot.updateMatrixWorld(true);

    const box = new THREE.Box3();
    for (const r of this.partRecords) {
      box.expandByObject(r.solidOpaque);
    }
    if (box.isEmpty()) {
      box.setFromObject(this.loadedRoot);
    }
    if (box.isEmpty()) {
      box.set(new THREE.Vector3(-1, -1, -1), new THREE.Vector3(1, 1, 1));
    }

    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const delta = new THREE.Vector3(-center.x, -box.min.y, -center.z);
    const invQuat = this.orientationGroup.quaternion.clone().invert();
    delta.applyQuaternion(invQuat);
    this.offsetGroup.position.copy(delta);
    this.modelPivot.updateMatrixWorld(true);

    const alignedBox = new THREE.Box3();
    for (const r of this.partRecords) {
      alignedBox.expandByObject(r.solidOpaque);
    }
    if (alignedBox.isEmpty()) alignedBox.setFromObject(this.loadedRoot);
    const sphere = new THREE.Sphere();
    alignedBox.getBoundingSphere(sphere);
    const radius = Math.max(sphere.radius, 0.001);

    this.modelBounds = {
      box: alignedBox,
      center: alignedBox.getCenter(new THREE.Vector3()),
      size,
      radius,
    };

    this._rebuildFloorGrid(radius);
    this._updateClipPlane();
    this.modelStats = this._analyzeGeometryStats(size);
  }

  _analyzeGeometryStats(size) {
    let vertices = 0;
    let triangles = 0;
    let area = 0;
    let signedVolume = 0;
    let openBoundaryEdges = 0;
    let checkedManifold = false;

    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pC = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const cross = new THREE.Vector3();

    this.loadedRoot.updateMatrixWorld(true);

    const allMeshes = this.partRecords.map((r) => r.solidOpaque);
    if (allMeshes.length === 0) {
      this.loadedRoot.traverse((obj) => {
        if (obj.isPoints && obj.geometry && obj.geometry.attributes.position) {
          vertices += obj.geometry.attributes.position.count;
        }
      });
    }

    const meshCount = allMeshes.length;
    for (const mesh of allMeshes) {
      const geom = mesh.geometry;
      const pos = geom.attributes.position;
      if (!pos) continue;
      vertices += pos.count;
      const idx = geom.index;
      const matW = mesh.matrixWorld;

      const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
      triangles += triCount;

      for (let t = 0; t < triCount; t += 1) {
        const i0 = idx ? idx.getX(t * 3) : t * 3;
        const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;

        pA.fromBufferAttribute(pos, i0).applyMatrix4(matW);
        pB.fromBufferAttribute(pos, i1).applyMatrix4(matW);
        pC.fromBufferAttribute(pos, i2).applyMatrix4(matW);

        ab.subVectors(pB, pA);
        ac.subVectors(pC, pA);
        cross.crossVectors(ab, ac);
        area += 0.5 * cross.length();

        cross.crossVectors(pB, pC);
        signedVolume += pA.dot(cross) / 6.0;
      }
    }

    if (triangles > 0 && triangles <= 80000) {
      checkedManifold = true;
      const edgeCounts = new Map();
      const q = (v) => `${Math.round(v.x * 1e4)},${Math.round(v.y * 1e4)},${Math.round(v.z * 1e4)}`;
      const addEdge = (k1, k2) => {
        const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`;
        edgeCounts.set(key, (edgeCounts.get(key) || 0) + 1);
      };

      for (const mesh of allMeshes) {
        const geom = mesh.geometry;
        const pos = geom.attributes.position;
        if (!pos) continue;
        const idx = geom.index;
        const matW = mesh.matrixWorld;
        const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3);
        for (let t = 0; t < triCount; t += 1) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          pA.fromBufferAttribute(pos, i0).applyMatrix4(matW);
          pB.fromBufferAttribute(pos, i1).applyMatrix4(matW);
          pC.fromBufferAttribute(pos, i2).applyMatrix4(matW);
          const kA = q(pA);
          const kB = q(pB);
          const kC = q(pC);
          addEdge(kA, kB);
          addEdge(kB, kC);
          addEdge(kC, kA);
        }
      }
      for (const cnt of edgeCounts.values()) {
        if (cnt % 2 !== 0) openBoundaryEdges += 1;
      }
    }

    return {
      meshCount,
      vertices,
      triangles,
      size: { x: size.x, y: size.y, z: size.z },
      area,
      volume: Math.abs(signedVolume),
      isWatertight: checkedManifold ? openBoundaryEdges === 0 && triangles > 0 : null,
      openBoundaryEdges,
    };
  }

  setProjection(isOrtho) {
    const target = this.controls.target.clone();
    const pos = this.camera.position.clone();
    const dist = pos.clone().sub(target).length();

    this.isOrtho = Boolean(isOrtho);
    if (this.isOrtho) {
      const fovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
      const halfH = Math.max(0.01, dist * Math.tan(fovRad / 2));
      const aspect = this.perspCamera.aspect || 1.33;
      this.orthoCamera.top = halfH;
      this.orthoCamera.bottom = -halfH;
      this.orthoCamera.left = -halfH * aspect;
      this.orthoCamera.right = halfH * aspect;
      this.orthoCamera.near = this.perspCamera.near;
      this.orthoCamera.far = this.perspCamera.far;
      this.orthoCamera.position.copy(pos);
      this.orthoCamera.zoom = 1;
      this.orthoCamera.updateProjectionMatrix();
      this.camera = this.orthoCamera;
    } else {
      this.perspCamera.position.copy(pos);
      this.perspCamera.updateProjectionMatrix();
      this.camera = this.perspCamera;
    }
    this.controls.object = this.camera;
    this.controls.target.copy(target);
    this.controls.update();
  }

  fitCameraToModel(preset = 'iso') {
    const center = this.modelBounds ? this.modelBounds.center.clone() : new THREE.Vector3(0, 10, 0);
    const radius = this.modelBounds ? this.modelBounds.radius : 45;

    const fovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const dist = (radius / Math.sin(fovRad / 2)) * 1.18;

    const dirs = {
      iso: new THREE.Vector3(1.0, 0.72, 1.05),
      front: new THREE.Vector3(0, 0.08, 1),
      back: new THREE.Vector3(0, 0.08, -1),
      left: new THREE.Vector3(-1, 0.08, 0),
      right: new THREE.Vector3(1, 0.08, 0),
      top: new THREE.Vector3(0, 1, 0.001),
    };
    const dir = (dirs[preset] || dirs.iso).clone().normalize();

    const near = Math.max(0.001, radius * 0.005);
    const far = Math.max(1000, radius * 120);
    this.perspCamera.near = near;
    this.perspCamera.far = far;
    this.perspCamera.position.copy(center).addScaledVector(dir, dist);
    this.perspCamera.lookAt(center);
    this.perspCamera.updateProjectionMatrix();

    const aspect = this.perspCamera.aspect || 1.33;
    const halfH = radius * 1.28;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.left = -halfH * aspect;
    this.orthoCamera.right = halfH * aspect;
    this.orthoCamera.near = near;
    this.orthoCamera.far = far;
    this.orthoCamera.position.copy(this.perspCamera.position);
    this.orthoCamera.lookAt(center);
    this.orthoCamera.zoom = 1;
    this.orthoCamera.updateProjectionMatrix();

    this.controls.target.copy(center);
    this.controls.minDistance = radius * 0.12;
    this.controls.maxDistance = radius * 30;
    this.controls.update();
  }

  setClipSettings({ enabled, axis, fraction, flip }) {
    if (enabled !== undefined) this.clipEnabled = Boolean(enabled);
    if (axis !== undefined) this.clipAxis = axis;
    if (fraction !== undefined) this.clipFraction = Number(fraction);
    if (flip !== undefined) this.clipFlip = Boolean(flip);
    this._updateClipPlane();
    this._applyRenderModes();
  }

  _updateClipPlane() {
    if (!this.modelBounds) return;
    const box = this.modelBounds.box;
    const minVal = box.min[this.clipAxis];
    const maxVal = box.max[this.clipAxis];
    const pos = minVal + (maxVal - minVal) * this.clipFraction;

    const normal = new THREE.Vector3(0, 0, 0);
    normal[this.clipAxis] = this.clipFlip ? 1 : -1;
    this.clipPlane.setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(
      this.clipAxis === 'x' ? pos : this.modelBounds.center.x,
      this.clipAxis === 'y' ? pos : this.modelBounds.center.y,
      this.clipAxis === 'z' ? pos : this.modelBounds.center.z,
    ));

    this._updateClipHelper(pos);
  }

  _updateClipHelper(posOverride) {
    while (this.clipHelperGroup.children.length > 0) {
      const ch = this.clipHelperGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }

    this.clipHelperGroup.visible = this.clipEnabled && Boolean(this.modelBounds);
    if (!this.clipHelperGroup.visible) return;

    const st = THEME_STAGE[this.themeId] || THEME_STAGE.vellum;
    const { box, center, size } = this.modelBounds;
    const pad = Math.max(size.x, size.y, size.z) * 0.14;
    const pos = posOverride ?? (box.min[this.clipAxis] + (box.max[this.clipAxis] - box.min[this.clipAxis]) * this.clipFraction);

    let w = size.x + pad * 2;
    let h = size.z + pad * 2;
    const pts = [];
    if (this.clipAxis === 'y') {
      const x0 = center.x - w / 2, x1 = center.x + w / 2;
      const z0 = center.z - h / 2, z1 = center.z + h / 2;
      pts.push(new THREE.Vector3(x0, pos, z0), new THREE.Vector3(x1, pos, z0), new THREE.Vector3(x1, pos, z1), new THREE.Vector3(x0, pos, z1), new THREE.Vector3(x0, pos, z0));
    } else if (this.clipAxis === 'x') {
      w = size.y + pad * 2;
      h = size.z + pad * 2;
      const y0 = center.y - w / 2, y1 = center.y + w / 2;
      const z0 = center.z - h / 2, z1 = center.z + h / 2;
      pts.push(new THREE.Vector3(pos, y0, z0), new THREE.Vector3(pos, y1, z0), new THREE.Vector3(pos, y1, z1), new THREE.Vector3(pos, y0, z1), new THREE.Vector3(pos, y0, z0));
    } else {
      w = size.x + pad * 2;
      h = size.y + pad * 2;
      const x0 = center.x - w / 2, x1 = center.x + w / 2;
      const y0 = center.y - h / 2, y1 = center.y + h / 2;
      pts.push(new THREE.Vector3(x0, y0, pos), new THREE.Vector3(x1, y0, pos), new THREE.Vector3(x1, y1, pos), new THREE.Vector3(x0, y1, pos), new THREE.Vector3(x0, y0, pos));
    }

    const g = new THREE.BufferGeometry().setFromPoints(pts);
    const m = new THREE.LineBasicMaterial({ color: st.clipOutline, transparent: true, opacity: 0.85 });
    this.clipHelperGroup.add(new THREE.Line(g, m));
  }

  setMeasureMode(active) {
    this.measureActive = Boolean(active);
    this.canvas.style.cursor = this.measureActive ? 'crosshair' : 'grab';
  }

  clearMeasurements() {
    this.measurePoints = [];
    this._updateMeasureVisuals();
    if (this.callbacks.onMeasureChange) {
      this.callbacks.onMeasureChange(null);
    }
  }

  _handleMeasureClick(e) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);

    const targets = this.partRecords.map((r) => (this.transparentMode ? r.solidFront : r.solidOpaque));
    const hits = this.raycaster.intersectObjects(targets, false);
    const validHit = hits.find((h) => !this.clipEnabled || this.clipPlane.distanceToPoint(h.point) >= -1e-4);
    if (!validHit) return;

    if (this.measurePoints.length >= 2) {
      this.measurePoints = [validHit.point.clone()];
    } else {
      this.measurePoints.push(validHit.point.clone());
    }
    this._updateMeasureVisuals();

    if (this.callbacks.onMeasureChange) {
      if (this.measurePoints.length === 1) {
        this.callbacks.onMeasureChange({ count: 1, p1: this.measurePoints[0] });
      } else if (this.measurePoints.length === 2) {
        const p1 = this.measurePoints[0];
        const p2 = this.measurePoints[1];
        const distance = p1.distanceTo(p2);
        this.callbacks.onMeasureChange({
          count: 2,
          p1,
          p2,
          distance,
          dx: Math.abs(p2.x - p1.x),
          dy: Math.abs(p2.y - p1.y),
          dz: Math.abs(p2.z - p1.z),
        });
      }
    }
  }

  _updateMeasureVisuals() {
    while (this.measureGroup.children.length > 0) {
      const ch = this.measureGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) ch.material.dispose();
    }
    if (this.measurePoints.length === 0) return;

    const st = THEME_STAGE[this.themeId] || THEME_STAGE.vellum;
    const ptRadius = this.modelBounds ? Math.max(0.05, this.modelBounds.radius * 0.018) : 0.6;
    const sphereGeom = new THREE.SphereGeometry(ptRadius, 16, 12);
    const sphereMat = new THREE.MeshBasicMaterial({ color: st.measure, depthTest: false });

    for (const pt of this.measurePoints) {
      const m = new THREE.Mesh(sphereGeom.clone(), sphereMat.clone());
      m.position.copy(pt);
      m.renderOrder = 10;
      this.measureGroup.add(m);
    }
    sphereGeom.dispose();
    sphereMat.dispose();

    if (this.measurePoints.length === 2) {
      const lineGeom = new THREE.BufferGeometry().setFromPoints(this.measurePoints);
      const lineMat = new THREE.LineBasicMaterial({ color: st.measure, depthTest: false });
      const line = new THREE.Line(lineGeom, lineMat);
      line.renderOrder = 10;
      this.measureGroup.add(line);
    }
  }

  toggleAnimationPlay() {
    if (!this.mixer) return false;
    this.animPlaying = !this.animPlaying;
    return this.animPlaying;
  }

  async exportModelBytes(format) {
    if (!this.loadedRoot) throw new Error('当前没有可导出的模型');

    if (format === 'png') {
      this.renderer.render(this.scene, this.camera);
      const dataUrl = this.canvas.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1];
      const binStr = atob(base64);
      const out = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i += 1) out[i] = binStr.charCodeAt(i);
      return out;
    }

    // 导出 STL / OBJ / GLB 时临时只显示原始主实体，隐藏透明壳与线框辅助层
    for (const r of this.partRecords) {
      r.solidOpaque.visible = true;
      r.solidBack.visible = false;
      r.solidFront.visible = false;
      if (r.triWire) r.triWire.visible = false;
    }

    try {
      if (format === 'stl') {
        const exporter = new STLExporter();
        const bin = exporter.parse(this.loadedRoot, { binary: true });
        return new Uint8Array(bin.buffer, bin.byteOffset, bin.byteLength);
      }
      if (format === 'obj') {
        const exporter = new OBJExporter();
        const str = exporter.parse(this.loadedRoot);
        return new TextEncoder().encode(str);
      }
      if (format === 'glb') {
        const exporter = new GLTFExporter();
        const ab = await new Promise((resolve, reject) => {
          exporter.parse(
            this.loadedRoot,
            (res) => resolve(res),
            reject,
            { binary: true, animations: this.animClips },
          );
        });
        return new Uint8Array(ab);
      }
      throw new Error(`未知导出格式: ${format}`);
    } finally {
      this._applyRenderModes();
    }
  }

  dispose() {
    cancelAnimationFrame(this._rafId);
    window.removeEventListener('resize', this._onResize);
    this._disposeCurrentModel();
    this.controls.dispose();
    if (this.envTexture) this.envTexture.dispose();
    this.renderer.dispose();
  }
}
