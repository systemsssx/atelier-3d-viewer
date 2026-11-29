<div align="center">

<p>
  <strong>Logo Suite</strong> &nbsp;·&nbsp;
  <a href="https://github.com/systemsssx/logocad">I · LogoCAD</a> &nbsp;/&nbsp;
  <a href="https://github.com/systemsssx/logocut">II · LogoCut</a> &nbsp;/&nbsp;
  <strong>III · LogoView</strong>
</p>

<h1>LogoView · III</h1>

<p>A lightweight local Windows 3D model inspector — open any mesh immediately to check structure, textures, and dimensions.</p>

<p>
  <a href="https://systemsssx.github.io/logoview/"><strong>Gallery Monograph</strong></a> &nbsp;·&nbsp;
  <a href="README.md">简体中文</a> &nbsp;·&nbsp;
  <a href="https://github.com/systemsssx/logoview/releases/tag/v1.1.0">Download v1.1.0</a> &nbsp;·&nbsp;
  <a href="https://github.com/systemsssx/logoview/discussions">Discussions</a>
</p>

<img src="docs/screenshots/01-gear-vellum.png" alt="LogoView · III Default Flange Gear" width="96%" />

</div>

---

### Supported Formats & Inspection Craft

- **9 formats out of the box**: `STL` (ASCII / Binary), `OBJ` (4-tier automatic `.mtl` & texture lookup), `3MF`, `GLB / GLTF` (offline Draco + animation), `PLY`, `FBX`, `DAE`, `OFF`.
- **Dual-pass transparency + triangle mesh**: Front/back split transparency overlays cleanly with wireframes; dense meshes (`> 80,000` triangles) switch to zero-copy shared-vertex wireframe indices.
- **Native `.NET 8` + Edge WebView2 host (`14.77 MB` setup)**: Streams files without locking disk handles, falls back cleanly to a pure Canvas 2D software projector when WebGL2 is unavailable, and exits immediately with zero hanging processes.

---

### Downloads (Windows 10 / 11 x64 · v1.1.0)

| Edition | File | Size | SHA256 |
| :--- | :--- | :---: | :--- |
| **Installer** | [`LogoView-Setup-1.1.0-x64.exe`](https://github.com/systemsssx/logoview/releases/download/v1.1.0/LogoView-Setup-1.1.0-x64.exe) | `14.77 MB` | `13987E70EEFD3F6733B46CFDACEA5395BBFFF7074AFD41B4D2AC4FE466834F60` |
| **Portable ZIP** | [`LogoView-Portable-1.1.0-x64.zip`](https://github.com/systemsssx/logoview/releases/download/v1.1.0/LogoView-Portable-1.1.0-x64.zip) | `19.88 MB` | `15478595527353B1544D591716E12FC2E4297C59B24B962C1844BEE2A1292E4C` |

```powershell
dotnet publish host\Atelier3D.csproj -c Release -r win-x64 --self-contained false
```
