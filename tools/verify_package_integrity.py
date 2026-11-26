# -*- coding: utf-8 -*-
"""
verify_package_integrity.py
对 .NET 8 + WebView2 宿主版打包产物执行全量完整性校验：
1. 检查 dist/Atelier3D-Setup-1.0.0-x64.exe PE 文件头、大小及内嵌 requireAdministrator UAC 清单；
2. 检查 dist/Atelier3D-Portable-1.0.0-x64.zip 内全量运行文件、WebView2 DLL、离线字体、vendor/three、soft3d 兜底与 samples 样件；
3. 检查 build/atelier3d_setup.nsi UTF-8 BOM、RequestExecutionLevel admin、9 种 3D 格式注册与卸载对称性，并确认不含崩溃源 multiUser.nsh/SHGetKnownFolderPath；
4. 检查 dist/ 下无裸露未打包 exe 目录防误点。
"""

import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(ROOT, "dist")
SETUP_EXE = os.path.join(DIST_DIR, "Atelier3D-Setup-1.0.0-x64.exe")
PORTABLE_ZIP = os.path.join(DIST_DIR, "Atelier3D-Portable-1.0.0-x64.zip")
NSI_PATH = os.path.join(ROOT, "build", "atelier3d_setup.nsi")

REQUIRED_EXTS = [".stl", ".obj", ".3mf", ".glb", ".gltf", ".ply", ".fbx", ".dae", ".off"]


def check(cond: bool, msg: str):
    if not cond:
        raise AssertionError(f"[FAIL] {msg}")
    print(f"  [PASS] {msg}")


def main():
    print("[1/4] Checking NSIS setup executable and UAC elevation manifest...")
    check(os.path.isfile(SETUP_EXE), f"Setup installer exists: {SETUP_EXE}")
    setup_size = os.path.getsize(SETUP_EXE)
    check(setup_size > 2 * 1024 * 1024, f"Setup installer size: {setup_size / (1024 * 1024):.2f} MB")
    with open(SETUP_EXE, "rb") as f:
        setup_bytes = f.read()
    check(setup_bytes[:2] == b"MZ", "Setup installer has valid PE MZ header")
    check(b"requireAdministrator" in setup_bytes, "Setup installer embeds requireAdministrator UAC manifest")

    print("[2/4] Checking portable ZIP package contents...")
    check(os.path.isfile(PORTABLE_ZIP), f"Portable ZIP exists: {PORTABLE_ZIP}")
    with zipfile.ZipFile(PORTABLE_ZIP, "r") as zf:
        names = set(zf.namelist())
        required_zip_entries = [
            "Atelier3D.exe",
            "Atelier3D.dll",
            "Atelier3D.runtimeconfig.json",
            "Microsoft.Web.WebView2.Core.dll",
            "Microsoft.Web.WebView2.WinForms.dll",
            "WebView2Loader.dll",
            "www/index.html",
            "www/styles/tokens.css",
            "www/styles/app.css",
            "www/renderer/viewer3d.js",
            "www/renderer/soft3d.js",
            "www/renderer/bridge.js",
            "www/renderer/ui.js",
            "www/assets/icon.ico",
            "www/assets/icon.png",
            "www/assets/tex-grain-dark.webp",
            "www/assets/tex-grain-light.webp",
            "www/assets/tex-vellum.webp",
            "www/assets/fonts/NotoSerifSC-VF.ttf",
            "www/vendor/three/build/three.module.js",
            "www/vendor/three/examples/jsm/controls/OrbitControls.js",
            "www/vendor/three/examples/jsm/loaders/STLLoader.js",
            "www/vendor/three/examples/jsm/loaders/OBJLoader.js",
            "www/vendor/three/examples/jsm/loaders/MTLLoader.js",
            "www/vendor/three/examples/jsm/loaders/3MFLoader.js",
            "www/vendor/three/examples/jsm/loaders/GLTFLoader.js",
            "www/vendor/three/examples/jsm/loaders/PLYLoader.js",
            "www/vendor/three/examples/jsm/loaders/FBXLoader.js",
            "www/vendor/three/examples/jsm/loaders/ColladaLoader.js",
            "www/vendor/three/examples/jsm/libs/draco/gltf/draco_decoder.wasm",
            "samples/01_precision_flange_gear.stl",
            "samples/02_astrolabe_chalice.obj",
            "samples/02_astrolabe_chalice.mtl",
            "samples/02_brass_patina.png",
            "samples/03_scanned_crystal.ply",
            "samples/04_archimedean_snub.off",
        ]
        for entry in required_zip_entries:
            check(entry in names, f"ZIP contains {entry}")
            check(zf.getinfo(entry).file_size > 0, f"ZIP entry non-empty: {entry}")

        runtime_cfg = json.loads(zf.read("Atelier3D.runtimeconfig.json").decode("utf-8"))
        fw_names = {fw.get("name") for fw in runtime_cfg.get("runtimeOptions", {}).get("frameworks", [])}
        check("Microsoft.AspNetCore.App" in fw_names, "Runtimeconfig references Microsoft.AspNetCore.App for Kestrel server")
        check("Microsoft.WindowsDesktop.App" in fw_names, "Runtimeconfig references Microsoft.WindowsDesktop.App")

        index_html = zf.read("www/index.html").decode("utf-8")
        check("http://127.0.0.1:*" in index_html and "atelier.local" not in index_html,
              "www/index.html CSP allows local loopback Kestrel server and removes atelier.local")
        check('id="btnTransparent"' in index_html and 'id="opacitySlider"' in index_html and 'id="btnWireframe"' in index_html,
              "www/index.html contains LogoCAD-style btnTransparent, opacitySlider, and btnWireframe")
        check('id="renderModeGroup"' not in index_html,
              "www/index.html cleanly replaces old renderModeGroup with Transparent + Triangle Mesh")

    print("[3/4] Auditing NSIS script (build/atelier3d_setup.nsi)...")
    with open(NSI_PATH, "rb") as nf:
        raw_nsi = nf.read()
    check(raw_nsi.startswith(b"\xef\xbb\xbf"), "atelier3d_setup.nsi has UTF-8 BOM")
    nsi_text = raw_nsi.decode("utf-8-sig")
    check("RequestExecutionLevel admin" in nsi_text, "RequestExecutionLevel admin present")
    check("multiUser.nsh" not in nsi_text and "SHGetKnownFolderPath" not in nsi_text, "Free of multiUser/SHGetKnownFolderPath crash source")
    check("使用 观物 3D 预览模型" in nsi_text, "Chinese Explorer context menu label present")
    check("SHChangeNotify" in nsi_text, "Shell32::SHChangeNotify icon refresh present")
    for ext in REQUIRED_EXTS:
        check(f'!insertmacro RegisterModelExt "{ext}"' in nsi_text, f"NSI registers {ext}")
        check(f'!insertmacro UnregisterModelExt "{ext}"' in nsi_text, f"NSI unregisters {ext}")

    print("[4/4] Checking clean dist/ directory...")
    dist_items = set(os.listdir(DIST_DIR))
    check(dist_items == {"Atelier3D-Setup-1.0.0-x64.exe", "Atelier3D-Portable-1.0.0-x64.zip"},
          f"Clean dist/ contents: {sorted(dist_items)}")

    print("ALL .NET8 + WEBVIEW2 PACKAGING & REGISTRY AUDITS PASSED!")


if __name__ == "__main__":
    main()
