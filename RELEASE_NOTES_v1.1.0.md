## LogoView · III（观物 3D）v1.1.0

Logo Suite 三号器物 —— Windows 本地轻量三维模型查看器。本版本将软件本体、可执行文件、右键菜单与安装包彻底统一为 **`LogoView · III`**。

专题展册页（含同视角透明/网格对比滑帘）：https://systemsssx.github.io/logoview/

### 核心变化与特性
- **品牌与安装体验彻底统一**：可执行文件升级为 `LogoView.exe`，安装目录与右键菜单统一为 `LogoView · III`（「使用 LogoView · III 预览模型」），安装时自动清理旧进程。
- **九种三维格式离线即看**：支持 `STL`、`OBJ`（四级路径自动挂载 `.mtl` 与纹理）、`3MF`、`GLB / GLTF`（含离线 Draco 与动画）、`PLY`、`FBX`、`DAE`、`OFF`。
- **透明视图 + 三角网格叠加**：双通道无闪烁透明材质与独立线框可同时开启；面对高密度扫描网格自动切入共享顶点线框索引。
- **不锁盘读盘与无显卡兜底**：Kestrel 本地回环流式读盘不占文件锁；若无 WebGL2 环境自动降级 Canvas 2D 软渲染。

### 下载与校验（Windows 10 / 11 x64）
- **标准安装版** `LogoView-Setup-1.1.0-x64.exe`（`14.77 MB`）
  - SHA256：`13987E70EEFD3F6733B46CFDACEA5395BBFFF7074AFD41B4D2AC4FE466834F60`
- **免安装绿色便携包** `LogoView-Portable-1.1.0-x64.zip`（`19.88 MB`）
  - SHA256：`15478595527353B1544D591716E12FC2E4297C59B24B962C1844BEE2A1292E4C`
