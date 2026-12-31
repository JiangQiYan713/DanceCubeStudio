# DanceCube Studio

舞立方经典六键与秀谱的制谱工具，玩家自制，完全免费。编辑、频谱分析、BPM / Offset 测量、自动写谱、手谱视频转换、谱面试玩都在浏览器本机运行；账号中心按需连接舞立方官方服务。

当前版本写在根目录的 `VERSION`，网站、安卓应用和 Windows 客户端共用这一个版本号。

## 怎么用

| 平台 | 方式 |
| --- | --- |
| 网页 | 将 `dist/` 放到任意静态托管，或按下文在本机运行 |
| 安卓 | 安装 APK，首次启动从 GitHub（或内置加速节点）下载网站，之后可离线使用。见 [android/README.md](android/README.md) |
| Windows | 下载 `DanceCube-Studio-Windows-X.Y.Z.zip`，完整解压后双击 `DanceCube Studio.exe`，第一次打开时联网下载网站代码，代码和数据保存在同一文件夹的 `data` 里。见 [desktop/README.md](desktop/README.md) |

本机运行（无需构建，任选其一）：

```sh
node tools/serve.cjs            # http://localhost:8964/
python -m http.server 8964 --directory dist
node tools/serve.cjs --fakeuser # 假账号调试模式，见 dev/fakeuser/README.md
```

不要直接双击 HTML：Worker、资源读取和本机存储需要 HTTP。浏览器按地址分别保存歌曲和设置，更换域名或端口前请先导出。

## 目录

| 路径 | 内容 |
| --- | --- |
| `dist/` | 完整网站，也是客户端更新时下载的内容 |
| `dist/js/` | 站点模块，按目录分组：core、chart、preview、settings、show、account、rec、play、convert |
| `dist/app/`、`dist/css/` | 页面与编辑器脚本（按功能拆分）与样式（桌面 / 平板 / 手机分开） |
| `dist/assets/` | 默认谱面、皮肤、表情、光标等静态资源 |
| `android/`、`desktop/` | 安卓应用与 Windows 客户端源码 |
| `installer/` | 旧的 Windows 本地网站部署器，已由 `desktop/` 取代 |
| `dev/fakeuser/` | **仅供开发**：编造的账号数据，用于调试账号页。不在 `dist/` 内，不会下发到客户端 |
| `tests/`、`tools/` | 自动测试；版本同步、文件清单（`tools/manifest.cjs`）、安卓发布与本地服务器 |
| `docs/` | 设计说明与测试说明，`docs/history/` 为旧版本记录 |

## 文档

- [用户指南](dist/README.md)、[开发文档](dist/DEVELOPMENT.md)、[计划](dist/plan.md)、[法律声明与致谢](dist/LEGAL.md)：网页顶部也能打开。
- [自动写谱算法](docs/AUTO-CHARTING.md)、[测试说明](docs/testing.md)、[源码与资源说明](SOURCE-NOTICE.md)。

## 开发与发布

```sh
npm install                     # 只有测试和格式化需要
npm test                        # 全部测试；npm test -- play 只跑名称含 play 的
npm run format                  # 统一代码格式
node tools/version.cjs 6.13.0   # 改版本号，并同步到网页、脚本缓存标记与 package.json
node tools/manifest.cjs         # 改动 dist/ 后（格式化之后）重写 dist/files.json
```

客户端比较根目录 `VERSION`，只有数字变大才提示更新，所以每次发布都要改版本号。推送到 `main` 即对客户端生效；安卓客户端有变更时另发 APK，见 [android/README.md](android/README.md)。

## 作者

由 JiangQiYan 制作。早期代码使用 OpenAI ChatGPT / GPT 完成；6.2.0 的界面重做、代码拆分、自动写谱引擎、安卓更新机制和文档整理，以及 6.3.0 起的全部更新由 **Claude**（Anthropic）完成。第三方资源与致谢见[法律声明](dist/LEGAL.md)。
