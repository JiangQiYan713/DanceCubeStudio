# DanceCube Studio Android

全屏 WebView 应用，Android 7.0（API 24）及以上，需要较新的 Android System WebView。APK 只有外壳，网站从 GitHub 下载后保存在应用私有目录，由 `127.0.0.1:18964` 提供，仅本机可访问。端口固定，歌曲与设置才能跨更新保留。

## 下载与更新

首次启动需要网络，之后可离线使用。每次启动先打开本地副本，再在后台比较仓库根目录的 `VERSION`，有新版本才询问是否更新。返回键先逐层关闭弹窗、账号页等，回到歌曲页后再按才出现菜单；菜单里也可手动检查更新或重新下载。

更新只下载有变化的文件：

1. 从 GitHub 取得当前提交与文件清单（含每个文件的 git 哈希）。接口不可用时改用 jsDelivr 的清单（SHA-256）。
2. 文件依次尝试 `raw.githubusercontent.com`、jsDelivr 的 `cdn` / `fastly` / `gcore` / `testingcf`、`gh-proxy.com`，自动优先使用响应快的节点。
3. 每个文件都要与清单的哈希一致，不一致就丢弃并换下一个节点。
4. 全部就绪后才替换旧版本。中途失败、断网或退出，旧版本不受影响。

jsDelivr 对 `main` 分支有数小时缓存（通常不超过 12 小时），所以完全连不上 GitHub 的设备会晚一些才看到新版本。

节点列表在 `GitHubSource.NODES`。某个节点失效时直接改这里，新增节点必须能原样返回仓库文件。GitHub 接口与 jsDelivr 清单都连不上时不会更新，因为无法确认内容。

## 显示

不锁定方向，跟随系统的自动旋转；手机、平板界面由网站自己选择。应用内默认 60 FPS、关闭预览频谱与在线壁纸，可在网页设置中修改，已保存的设置优先。

## 相机

只用于账号页的“扫码登录机台”，第一次使用时才申请权限。拒绝后仍可用“从图片识别”。旧 APK 没有相机权限，网页会提示改用图片，重新安装新 APK 后才能直接扫码。

## 构建

JDK 17、Android SDK 35、Gradle 8.7、AGP 8.6.1，用 Android Studio 打开本目录，或：

```sh
gradle assembleDebug
DC_KEYSTORE=/绝对路径/key.jks DC_KEY_PASSWORD_FILE=/绝对路径/password.txt gradle assembleRelease
```

版本号取自根目录 `VERSION`（6.3.0 → versionCode 60300）。要让用户直接覆盖安装，必须使用与旧 APK 相同的签名密钥（别名 `dancecube`）。密钥与密码不要放进仓库。

## 测试

在仓库根目录执行，需要 JDK 11+ 与 [org.json](https://repo1.maven.org/maven2/org/json/json/20240303/json-20240303.jar)：

```sh
P=studio/dancecube/android
javac -encoding UTF-8 -cp json.jar -d out android/tests/android/content/res/AssetManager.java \
  android/tests/$P/ServerTest.java android/src/$P/{LocalServer,SiteInstaller,GitHubSource,VersionPolicy}.java
java -cp out:json.jar studio.dancecube.android.ServerTest          # 离线
java -cp out:json.jar studio.dancecube.android.ServerTest online   # 真实下载，另测屏蔽 GitHub 的情况
```

6.3.0 的源码已通过编译检查与上述测试，但还没有构建 APK，也没有在真机上验证。相机扫码、逐层返回、文件导入导出、全屏、旋转和切后台需要真机确认。

6.2.0 的下载更新与应用代码由 Claude（Anthropic）重写。
