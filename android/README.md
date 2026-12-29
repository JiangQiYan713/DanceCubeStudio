# DanceCube Studio Android

全屏 WebView 应用，Android 7.0（API 24）及以上，需要较新的 Android System WebView。APK 只有外壳，网站从 GitHub 下载后保存在应用私有目录，由 `127.0.0.1:18964` 提供，仅本机可访问。端口固定，歌曲与设置才能跨更新保留。

## 应用图标随主题（6.18.24）

每个内置主题有一个启动入口（`activity-alias .Icon_<主题>`），同一时间只启用一个；网页通过 `window.DCIcon.set(主题)` 记下想要的图标，应用切到后台（`onStop`）时才切换，以免部分桌面在切换时关闭应用。图标由 `node tools/android-icons.cjs` 按网页同一套配色生成（改了主题列表后重新运行）。从旧版升级后，原来放在桌面上的快捷方式可能需要重新添加一次。

## 6.19.0 闪退（6.20.0 已修复）

6.19.0 客户端打开即闪退，无法在应用内更新。请到 GitHub Releases 下载 6.20.0 或更新的安装包，直接覆盖安装（不用卸载，数据保留）。

**开发注意**：`MainActivity` 里以字段创建的对象（`new X(this)`）在 Activity 绑定 Context 之前就会构造，构造函数里不能调用 `getSharedPreferences`、`getPackageManager` 等 Context 方法（`tests/batch62000.cjs` 会检查）。

## 下载与更新

首次启动需要网络，之后可离线使用。每次启动先打开本地副本，再在后台比较仓库根目录的 `VERSION`，有新版本才询问是否更新。返回键先逐层关闭弹窗、账号页等，从编辑页回到歌曲库、再回到主页，在主页再按才出现菜单；菜单里也可手动检查更新或重新下载。

更新只下载有变化的文件：

1. 取得 `main` 的当前提交号：依次问 GitHub 接口、github.com；都不通时问代理节点，至少两个不同运营者答案一致才采用。
   再按提交号取得文件清单（含每个文件的 git 哈希），接口不可用时改用 jsDelivr 的清单（SHA-256）。
2. 按 `GitHubSource.NODES` 的列表顺序逐个尝试 17 个节点：GitHub、jsDelivr 及其镜像、多个 GitHub 代理。连不上、超时或校验不符就换下一个，失败的节点排到最后；启动画面显示正在尝试第几个。
3. 每个文件都要与清单的哈希一致，不一致就丢弃并换下一个节点。
4. 全部就绪后才替换旧版本。中途失败、断网或退出，旧版本不受影响。

按提交号下载，各节点的内容必定相同，发布后立即可用。只有连提交号都问不到时才退回分支名，此时受 jsDelivr 缓存影响（通常不超过 12 小时）。

节点列表在 `GitHubSource.NODES`。某个节点失效时直接改这里，新增节点必须能原样返回仓库文件。2026-12-21 用公开探针从中国、日本、美国、德国、巴西逐一测过，全部节点均可访问；第三方节点的可用性会随时间变化。GitHub 接口与 jsDelivr 清单都连不上时不会更新，因为无法确认内容。

## 应用自身的更新

启动时与“检查更新”都会读取仓库的 `android/release.json`，其中写明最新 APK 的版本、大小与 SHA-256。版本更高时询问是否更新，先测前三个节点的延迟，再按快慢从 GitHub release 或代理节点下载，进度显示总大小、已下载和实时速度；某个节点持续低于约 24 KB/s 会换下一个。校验一致后交给系统覆盖安装，歌曲与设置保留。手机装有多个安装器时，可在更新弹窗里勾选“选择安装器”，自己挑一个。

网站文件的更新也会先用一个小文件测三个节点（延迟、是否丢包、速度），选最好的一个下载。第一次会打开系统设置询问是否允许本应用安装应用，每次安装还要在系统弹窗中确认。签名不同的安装包会被系统拒绝。

只有客户端本体（本目录）有变更时才发布新 APK；只改网站代码的版本不发 APK，已安装的应用直接从 GitHub 拉取代码。

发布新 APK（客户端有变更）：

1. 构建并签名，文件名以版本号结尾，例如 `DanceCube-Studio-Android-6.8.0.apk`，上传到 GitHub release。
2. `node tools/android-release.cjs <release 标签> <apk 文件>` 生成 `android/release.json`，并在 `android/history.json` 里记下这一版（minApp = 新应用）。
3. 提交并推送到 `main`，已安装的应用随即能检测到。

预发布：在命令前加 `--pre`（`node tools/android-release.cjs --pre <标签> <apk>`），GitHub release 勾选 prerelease。release.json 不变，history.json 里标记为预发布：自动检查（即使开着）不会推送它，手动“检查更新”和网页的更新页仍可更新代码和客户端。转为正式版时去掉 `--pre` 再运行一次。

只更新代码的版本：推送 git 标签（例如 `v6.9.0`），运行 `node tools/android-release.cjs --code <标签>`，提交并推送 `android/history.json`。更新与版本页会显示这一版的发布时间，并允许只更新代码；以后也能回滚到这个标签。

网页设置“更新与版本”通过 `DCUpdate`（`MainActivity.UpdateBridge`）读取客户端和代码版本、开关自动检查、更新、按标签回滚代码，或在浏览器中打开旧安装包。启动更新界面显示四个步骤、版本变化和进度条。

6.4.0 起使用新的签名密钥（旧密钥已丢失）。1.1.0 及更早的应用不能直接覆盖，需要先导出歌曲，卸载后重新安装。新密钥务必备份，丢失后又会遇到同样的问题。

## 曲库同步、存储与页面恢复

- `SyncBridge`（页面里是 `DCSync`）：用系统的文件夹选择界面（`ACTION_OPEN_DOCUMENT_TREE`）取得一个文件夹的长期读写授权，不申请“所有文件访问”。页面按“分组/歌曲-编号/文件”分块写入（base64），也只删除自己写过的路径。
- `StorageBridge`（`DCStorage`）：存储明细里的应用本体、缓存、网页数据；清除缓存。本地服务器发送 `no-store`，WebView 不再缓存网站文件。
- 检查更新：页面在启动时调用 `DCUpdate.pageChecks()` 后由页面自己检查并显示进度（`DCUpdateLog`），`DCUpdate.cancel()` 停止；旧页面不调用时，应用在打开页面 5 秒后照旧自己检查。网站代码下载中可以“停止更新”，已安装的版本不变。
- 页面进程被系统结束（多为内存不足）时，`onRenderProcessGone` 记下时间、原因和当时的内存，销毁 WebView 后重新打开页面，应用不退出；页面下次启动时通过 `DCUpdate.lastExit()` 读到并提示。

## 显示

默认跟随系统的自动旋转。网页设置“布局与操作”中的屏幕方向（锁定横屏 / 锁定竖屏 / 自由旋转，锁定横屏时可上下翻转）由 `ScreenBridge` 执行，固定后不受重力感应和系统旋转锁定影响，并在下次启动时沿用。手机、平板界面由网站自己选择。应用内默认 60 FPS、关闭预览频谱，可在网页设置中修改，已保存的设置优先。

## 相机

只用于账号页的“扫码登录机台”，第一次使用时才申请权限。拒绝后仍可用“从图片识别”。旧 APK 没有相机权限，网页会提示改用图片，重新安装新 APK 后才能直接扫码。

## 构建

JDK 17、Android SDK 35、Gradle 8.7、AGP 8.6.1，用 Android Studio 打开本目录，或：

```sh
gradle assembleDebug
DC_KEYSTORE=/绝对路径/key.jks DC_KEY_PASSWORD_FILE=/绝对路径/password.txt gradle assembleRelease
```

版本号取自根目录 `VERSION`（6.13.0 → versionCode 61300）。要让用户直接覆盖安装，必须使用与旧 APK 相同的签名密钥（别名 `dancecube`）。密钥与密码不要放进仓库。

## 测试

在仓库根目录执行，需要 JDK 11+ 与 [org.json](https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar)：

```sh
P=studio/dancecube/android
javac -encoding UTF-8 -cp json.jar -d out android/tests/android/content/res/AssetManager.java \
  android/tests/$P/ServerTest.java android/src/$P/{LocalServer,SiteInstaller,GitHubSource,VersionPolicy}.java
java -cp out:json.jar studio.dancecube.android.ServerTest          # 离线
java -cp out:json.jar studio.dancecube.android.ServerTest online   # 真实下载，另测屏蔽 GitHub 的情况
```

`ServerTest` 只覆盖本地服务器、下载与版本规则。每次发布的 APK 都要在真机上确认：应用内更新、逐层返回、文件导入导出、全屏、旋转、切后台，以及该版本新增的桥接（6.13.0 是页面进程被结束后的恢复）。

应用代码、下载更新与启动界面由 Claude（Anthropic）编写。
