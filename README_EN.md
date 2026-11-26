> **Interactive Project Blog: [https://systemsssx.github.io/atelier-3d-viewer/](https://systemsssx.github.io/atelier-3d-viewer/)**
>
> **[简体中文](README.md) | [English](README_EN.md) | [Download Release](https://github.com/systemsssx/atelier-3d-viewer/releases/tag/v1.0.0) | [Changelog](CHANGELOG.md)**

# Atelier 3D

A lightweight local 3D model viewer for Windows—double-click a file to inspect geometry, materials, and dimensions without waiting for a full CAD suite.

[![platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-181817)](https://github.com/systemsssx/atelier-3d-viewer/releases)
[![release](https://img.shields.io/badge/release-v1.0.0-686864)](https://github.com/systemsssx/atelier-3d-viewer/releases/tag/v1.0.0)
[![blog](https://img.shields.io/badge/docs-HTML%20Blog-8C8C88)](https://systemsssx.github.io/atelier-3d-viewer/)

---

## Highlights

- **Lean native host**: Built with `.NET 8` and the system `Edge WebView2` (`14.77 MB` installer). An embedded loopback server streams models without locking file handles, so re-exports from external tools refresh cleanly.
- **Nine common 3D formats**: `STL`, `OBJ` (resolving sibling `.mtl` and textures automatically), `3MF`, `GLB / GLTF` (with offline Draco & animations), `PLY`, `FBX`, `DAE`, and `OFF`.
- **Stackable transparent + triangle mesh view**: Dual-pass BackSide/FrontSide transparency avoids Z-fighting flicker and overlays cleanly with the triangle mesh. Dense meshes switch to shared-vertex index wireframes so million-face scans never stall.
- **Inspection & software fallback**: Perspective/orthographic toggle, cursor-focused zoom, `Z/Y` up-axis switch, live section plane, two-point caliper measurement, folder `← / →` stepping, and `STL / OBJ / GLB / PNG` export. Falls back to a pure Canvas 2D software projector when WebGL2 is unavailable.

---

## Screenshots

| Default Flange Gear (Vellum) | Textured Bronze Chalice (OBJ + MTL) |
| :---: | :---: |
| ![Gear Vellum](docs/screenshots/01-gear-vellum.png) | ![Bronze Chalice](docs/screenshots/02-chalice-mtl.png) |
| **Transparent + Triangle Mesh Overlay** | **Darkroom Theme & Section Cut** |
| ![Transparent Wire](docs/screenshots/03-transparent-wire.png) | ![Section Dark](docs/screenshots/04-section-dark.png) |

---

## Download & Build

Grab the `v1.0.0` binaries from [Releases](https://github.com/systemsssx/atelier-3d-viewer/releases/tag/v1.0.0):
- `Atelier3D-Setup-1.0.0-x64.exe` (`14.77 MB`) — Admin NSIS installer with Windows Explorer context-menu registration for all 9 formats.
- `Atelier3D-Portable-1.0.0-x64.zip` (`19.88 MB`) — Extract to a writable folder and launch `Atelier3D.exe`.

To build from source (requires `.NET 8 SDK`):
```powershell
dotnet publish host\Atelier3D.csproj -c Release -r win-x64 --self-contained false
```

Built with [.NET 8](https://dotnet.microsoft.com/), [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/), and [Three.js](https://threejs.org/). All rights reserved.
