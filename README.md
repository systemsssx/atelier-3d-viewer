> **项目介绍页（HTML Blog）：[https://systemsssx.github.io/atelier-3d-viewer/](https://systemsssx.github.io/atelier-3d-viewer/)**
>
> **[简体中文](README.md) | [English](README_EN.md) | [下载安装包](https://github.com/systemsssx/atelier-3d-viewer/releases/tag/v1.0.0) | [更新日志](CHANGELOG.md)**

# 观物 3D · Atelier 3D

Windows 本地轻量三维模型查看器，双击文件即可检视结构、贴图与尺寸。

[![platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-181817)](https://github.com/systemsssx/atelier-3d-viewer/releases)
[![release](https://img.shields.io/badge/release-v1.0.0-686864)](https://github.com/systemsssx/atelier-3d-viewer/releases/tag/v1.0.0)
[![blog](https://img.shields.io/badge/docs-HTML%20Blog-8C8C88)](https://systemsssx.github.io/atelier-3d-viewer/)
[![GitHub stars](https://img.shields.io/github/stars/systemsssx/atelier-3d-viewer?style=flat&color=686864)](https://github.com/systemsssx/atelier-3d-viewer/stargazers)

---

## 核心要素

- **轻量原生外壳**：基于 `.NET 8` 与系统自带 `Edge WebView2`，安装包仅 `14.77 MB`；内嵌本地回环服务流式读盘且不锁文件句柄，外部软件重新导出后可随时刷新。
- **九种常见三维格式**：支持 `STL`、`OBJ`（自动沿同目录与子目录查找 `.mtl` 和贴图）、`3MF`、`GLB / GLTF`（含离线 Draco 与动画播放）、`PLY`、`FBX`、`DAE`、`OFF`。
- **透明与网格可叠加**：透明模式拆为背面与正面两道无闪烁绘制，可与三角网格同时开启查看内部壁厚；面对高密度扫描网格自动切换共享顶点线框索引，不卡死、不爆栈。
- **工程检视与无显卡兜底**：支持透视 / 正交切换、光标焦点缩放、`Z / Y` 朝上切换、实时剖切面、两点测距、包围盒与体积计算、同目录 `← / →` 连看及导出 `STL / OBJ / GLB / PNG`；若设备无法创建 WebGL2，自动切到纯 Canvas 2D 软件投影保持可用。

---

## 界面实景

| 默认齿轮样件（羊皮主题） | 带材质贴图圣杯 OBJ |
| :---: | :---: |
| ![默认齿轮](docs/screenshots/01-gear-vellum.png) | ![青铜圣杯](docs/screenshots/02-chalice-mtl.png) |
| **透明视图叠加三角网格** | **暗房主题与实时剖切面** |
| ![透明叠加网格](docs/screenshots/03-transparent-wire.png) | ![暗房剖切](docs/screenshots/04-section-dark.png) |

---

## 获取与运行

### 直接下载（Windows 10 / 11 x64）

前往 [Releases v1.0.0](https://github.com/systemsssx/atelier-3d-viewer/releases/tag/v1.0.0) 按需获取：

- **安装包** `Atelier3D-Setup-1.0.0-x64.exe`（`14.77 MB`）：自动安装到 `Program Files\Atelier3D`，写入 9 种三维格式文件关联与资源管理器右键菜单「使用 观物 3D 预览模型」。
  - SHA256：`AEAEE0A6199B213AC4E844746990A309A75A7BDC601CB034957656986137E3D8`
- **绿色便携包** `Atelier3D-Portable-1.0.0-x64.zip`（`19.88 MB`）：解压至普通可写目录（如 `D:\Tools\Atelier3D`），双击 `Atelier3D.exe` 即可运行。
  - SHA256：`DDEE32FB8E795460EB64ECA68E1C4A3CDB46226B44C30F0478DB3F82DFBA19BE`

### 从源码编译

需要 `.NET 8 SDK` 与 Windows 系统已带的 `WebView2 Runtime`（Windows 11 默认内置）：

```powershell
dotnet publish host\Atelier3D.csproj -c Release -r win-x64 --self-contained false
```

---

## 使用边界与致谢

- 仅面向三维模型的离线查看、测量与格式转出，不包含网格雕刻或参数建模编辑功能。
- 运行日志写入 `%LOCALAPPDATA%\Atelier3D\logs\app.log`，排查异常或反馈 Bug 时可直接附带对应片段。
- 基于 [.NET 8](https://dotnet.microsoft.com/)、[WebView2](https://developer.microsoft.com/microsoft-edge/webview2/) 与 [Three.js](https://threejs.org/) 构建。All rights reserved.
