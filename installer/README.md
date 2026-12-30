# Windows 本地安装器（已停用）

> 6.21.2 起改用直接打开的客户端，见 [desktop/README.md](../desktop/README.md)。这里只保留源码。

支持 Windows 10 / 11，使用系统自带的 PowerShell 5.1，无需管理员权限，不装系统服务，不改防火墙或系统代理。安装器未签名。

## 安装过程

依次选择空文件夹和本地端口（默认 8964，范围 1024–65535），随后自动进行：

1. 检查系统代理与常用的本机 HTTP 代理端口，能访问 GitHub 的才使用；没有则直连。不扫描局域网。
2. 使用已安装的 Git，或下载官方 PortableGit 并核对 SHA-256。
3. 克隆仓库到 `source`，生成启动器、配置和卸载说明。

失败时日志在 `%TEMP%\DanceCubeStudio-install.log`。

## 日常使用

双击 `Start-DanceCube.bat`。启动器比较本地与 GitHub 的 `VERSION`，有新版本时询问 y / n，更新只做快进，不覆盖本地修改；网络不通就直接用本地版本。网站在 `http://localhost:8964/`，关闭启动器窗口即停止。端口可在 `studio-config.json` 修改，换端口前先导出歌曲。

卸载：关闭启动器，删除安装目录。

## 构建

需要 NSIS 3：

```sh
installer/build.sh
```

产物为 `release/DanceCube-Studio-setup.exe`，版本取自根目录 `VERSION`。`*.ps1` 必须保存为带 BOM 的 UTF-8，否则 PowerShell 5.1 会读错中文。

## 状态

`*.ps1` 与 `launcher.html` 来自已发布的 1.1.2 安装器，6.2.0 只改了版本读取、署名和两种图片类型。`setup.nsi` 按该安装器的行为重写，尚未编译，也没有在 Windows 上验证；发布新的 EXE 前请先试装一次。
