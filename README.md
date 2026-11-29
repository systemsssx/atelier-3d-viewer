<div align="center">

<p>
  <strong>Logo Suite</strong> &nbsp;·&nbsp;
  <a href="https://github.com/systemsssx/logocad">I · LogoCAD</a> &nbsp;/&nbsp;
  <a href="https://github.com/systemsssx/logocut">II · LogoCut</a> &nbsp;/&nbsp;
  <strong>III · LogoView</strong>
</p>

<h1>LogoView · III（观物 3D）</h1>

<p>Windows 本地轻量三维模型查看器 —— 双击文件即看结构、贴图与尺寸。</p>

<p>
  <a href="https://systemsssx.github.io/logoview/"><strong>银盐展册专题页</strong></a> &nbsp;·&nbsp;
  <a href="README_EN.md">English</a> &nbsp;·&nbsp;
  <a href="https://github.com/systemsssx/logoview/releases/tag/v1.1.0">下载 v1.1.0</a> &nbsp;·&nbsp;
  <a href="https://github.com/systemsssx/logoview/discussions">讨论区</a> &nbsp;·&nbsp;
  <a href="CHANGELOG.md">更新日志</a>
</p>

<img src="docs/screenshots/01-gear-vellum.png" alt="LogoView · III 默认法兰齿轮实景" width="96%" />

</div>

---

### 九种格式与检视能力一览

| 格式 | 解析与显示特点 | 检视与兜底能力 |
| :--- | :--- | :--- |
| **`STL`** | ASCII / Binary 精确包围盒、表面积与流形体积 | **双通道透明 + 三角网格可同开**，透视内壁不闪面 |
| **`OBJ + MTL`** | 四级路径寻址自动挂载同目录与纹理子目录贴图 | **`> 80,000` 面致密扫描网格**走共享坐标线框索引，不卡不爆栈 |
| **`GLB / GLTF`** | 离线内置 Draco 几何解码与内置动画播放 | **轴向实时剖切 + 避遮挡内壁两点测距** |
| **`3MF / PLY`** | 多部件装配网格与扫描顶点色还原 | **无 WebGL2 旁路**：自动降级 Canvas 2D 软件投影保持可用 |
| **`FBX / DAE / OFF`** | 同目录按 `← / →` 像看照片一样顺次翻看 | **`.NET 8 + 原生 WebView2`**，流式读盘不锁文件句柄，关窗秒退 |

| 透明视图叠加三角网格 | 暗房主题与实时剖切面 |
| :---: | :---: |
| ![透明叠加网格](docs/screenshots/03-transparent-wire.png) | ![暗房剖切](docs/screenshots/04-section-dark.png) |

---

### 两个发行版本（Windows 10 / 11 x64 · v1.1.0）

| 版本 | 文件名 | 大小 | 说明与校验 |
| :--- | :--- | :---: | :--- |
| **标准安装版**（推荐） | [`LogoView-Setup-1.1.0-x64.exe`](https://github.com/systemsssx/logoview/releases/download/v1.1.0/LogoView-Setup-1.1.0-x64.exe) | `14.77 MB` | 写入 9 种格式关联与右键「使用 LogoView · III 预览模型」<br>SHA256: `13987E70EEFD3F6733B46CFDACEA5395BBFFF7074AFD41B4D2AC4FE466834F60` |
| **绿色便携包** | [`LogoView-Portable-1.1.0-x64.zip`](https://github.com/systemsssx/logoview/releases/download/v1.1.0/LogoView-Portable-1.1.0-x64.zip) | `19.88 MB` | 解压到普通可写目录双击 `LogoView.exe`，不写注册表<br>SHA256: `15478595527353B1544D591716E12FC2E4297C59B24B962C1844BEE2A1292E4C` |

#### 从源码编译

```powershell
dotnet publish host\Atelier3D.csproj -c Release -r win-x64 --self-contained false
```

---

<sub>专职三维模型离线查看、剖切测量与格式转出（STL / OBJ / GLB / PNG），不含网格雕刻或建模编辑。运行日志落盘 `%LOCALAPPDATA%\LogoView\logs\app.log`。</sub>
