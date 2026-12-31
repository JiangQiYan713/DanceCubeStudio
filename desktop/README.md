# DanceCube Studio Windows 客户端

解压后双击 `DanceCube Studio.exe` 直接打开（Windows 10 / 11，64 位），不需要浏览器、Git 或管理员权限，没有本地网页服务器，也不占用端口。用户说明在 [README.txt](README.txt)，打包时以“使用说明.txt”放进文件夹。

## 组成

- 外壳是 [Electron](https://github.com/electron/electron/releases)（自带 Chromium），程序由 `main.js`、`preload.js`、`site.js`、`progress.html`、`start.html` 组成。
- 客户端只是外壳，和安卓应用一样不附带网站代码：第一次打开时由 `start.html` 显示进度，从仓库 `main` 的最新提交下载（约 30 MB），之后离线可用，新版本由网页检查。下载中断时保留已完成的文件，重试时接着下载。网页地址固定为 `app://studio/`，由 `main.js` 直接读文件，更新前后歌曲和设置不变。
- 页面在沙箱里运行，只能使用 `preload.js` 提供的 `DCUpdate`、`DCStorage`（与安卓客户端同名）和 `DC_DESKTOP`。外部链接在系统浏览器打开。

## 数据位置

全部在 exe 所在目录的 `data` 文件夹，不写入 `%APPDATA%`：

| 路径 | 内容 |
| --- | --- |
| `data/profile` | 歌曲、谱面、设置、登录信息（IndexedDB、localStorage）和缓存 |
| `data/code`、`data/code.json` | 下载的网站代码，以及当前使用哪一份 |
| `data/client.json` | 窗口位置、是否自动检查更新 |

所在目录不能写入时会说明原因并退出，不会改存到别处。

## 更新

- **网页代码**：在“检查更新”里只下载有变化的文件。先取 `main` 的最新提交，再读 `dist/files.json`；每个文件都核对大小和 SHA-256，全部完成后才切换。停止、断网或失败时旧代码不变。清单只采信 GitHub 与 jsDelivr，代理节点需要两个一致。可以回滚到 6.12.0 及以后的版本。
- **客户端**：按钮会打开 GitHub release，下载新 ZIP 后关闭程序并解压覆盖，`data` 不受影响。

## 构建

任何系统都可以，不需要编译：

```sh
npm install --prefix /tmp/tools resedit@2
NODE_PATH=/tmp/tools/node_modules node tools/desktop-build.cjs electron-v45.8.3-win32-x64.zip
```

产物是 `release/DanceCube-Studio-Windows-X.Y.Z.zip`。Electron 的 ZIP 请先用同一页面的 `SHASUMS256.txt` 核对。图标由 `tools/desktop-icon.cjs` 生成。

发布：上传 ZIP 到 release，先运行 `tools/android-release.cjs`，再运行 `node tools/desktop-release.cjs [--pre] <标签> <zip>`，提交 `android/history.json`（正式版还有 `desktop/release.json`）。

在 Linux 上试运行：解压 linux-x64 版 Electron，运行 `node tools/desktop-build.cjs --resources <目录>/resources`，再启动其中的 `electron`。

程序没有数字签名，首次打开时 SmartScreen 会提示。
