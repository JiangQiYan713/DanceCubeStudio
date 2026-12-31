# DanceCube Studio 开发文档

## 架构与维护原则

应用为纯静态 HTML / CSS / JavaScript，发布目录 `dist/`，无需构建，页面不从 CDN 加载脚本（唯一例外是用户同意后才下载的格式转换组件，见下文“任务终端、缩略图与格式转换”）。Web Audio 解码音乐并作为播放时钟，FFT / BPM 候选在本地 Worker 运行。账号模块按需直连官方服务，无后台代理、账号同步或外部 AI。HTTP 服务用于 Worker、fetch 与浏览器持久存储，不能依赖 file:// 打开。

功能改变时同步修改对应的 Markdown。文档描述当前完整行为，避免逐版本流水账；改动经过见 git 历史与 GitHub release，较大的旧专题记录放在 docs/history/。`plan.md` 只作计划展示，其内容不自动成为开发范围。

维护核心约束：先验证再修改 live chart；非法操作不能留下一半数据；假键不计物量；BPM 与 Effect 分开；未知原始字段尽量保留；不在源码、日志、测试或导出物中保存账号 token 和个人接口响应。

## 模块职责

站点脚本按模块放在 `dist/js/<模块>/`，`index.html` 按依赖顺序逐个加载；`dist/app/` 是工作台，`dist/app.js` 最后加载。安卓应用和安装器只要求根目录有 `index.html` 与 `app.js`，其余按目录整体下载。新增脚本放进对应模块目录，在 `index.html` 里登记，`node tools/version.cjs` 会自动给它加版本号。测试用 `tests/dist-file.cjs` 按文件名找到脚本，不写死目录。

| 目录 | 文件 | 职责 |
| --- | --- | --- |
| `js/core/` | core.js | MC 与拍数组、BPM 积分、校验、镜像、ZIP 读写 |
| | units.js | 固定 0.2 秒物量索引，实时 Combo、总物量及大整数 |
| | timing.js | FFT、RMS、频带、频谱通量、BPM / 相位及分段估计（Worker 与页面共用） |
| | settings-core.js | 设置规范、主题表、条件校验 |
| | project.js / local-library.js | 多歌曲别名、迁移、资源隔离、删除事务与缓存回收、歌曲排序 |
| | formats.js | MC2TXT 折算、合并同类、TXT / SV 反向映射与回读清单 |
| | mui.js | UIS 支持子集、MUI 类型表单、末尾注释 |
| | docs.js | 转义 Markdown、允许的链接、表格与默认收起的作者条目 |
| `js/chart/` | rhythm.js | 网格采音、预览索引与预加载桶 |
| | realign.js（引擎 charting.js 在 `optional/autochart/`） | 自动写谱引擎（可选组件，第一次使用时下载）；对线（换 BPMList 后按发声时刻吸附拍线）。作者 Claude，设计见 docs/AUTO-CHARTING.md |
| | analysis-worker.js | 音频分析 Worker，载入 `../core/timing.js` |
| | recipes.js / recipes-ui.js | 配方格式、14 个内置模板、原子插入与本机模板库 |
| `js/preview/` | skin-format.js / skin.js | 皮肤格式与图集 |
| | preview-shared.js / preview-assets.js / preview-calibration.js | 内外圈共用几何、运动、特效、贴图与前缘对齐 |
| | hold-effects.js / editor-skin.js | 长条光效缓存；秀谱编辑区沿用预览皮肤 |
| | beat-sound.js | 14 种本地音效、上传起音分析、Web Audio 定时与取消 |
| `js/settings/` | web-settings.js | 设置页、独立媒体与配置迁移 |
| | silly-mode.js | 精神病模式：界面文字替换（只在内存里，不保存） |
| | update-center.js | 更新与版本页：调用安卓 `DCUpdate`（MainActivity.UpdateBridge），版本来自 `android/history.json` |
| | cursors.js | 本地光标库：裁边、按类别派生、绘制、导入导出与设置页 |
| `js/show/` | show.js / show-editor.js | 秀谱规范、TXT / ZIP、12 / 18 轨编辑、滑条堆叠与降级备份 |
| | show-preview.js | 内圈、滑条、外框旋转与经典皮肤的联合渲染 |
| `js/account/` | account-core.js / account-store.js | 固定官方来源与媒体白名单；本机多账号存储 |
| | account.js | 账号切换与请求、商店、背包与入库 |
| | account-page.js / account-login.js / account-scan.js / account-records.js / account-snapshots.js | 账号页框架与账号选择、登录流程、机台扫码、游玩记录 / 最佳成绩 / 订单 / 战队卡片、成绩截图 |
| | account-player.js | 玩家主页弹窗（资料、分类成绩、私信 / 拉黑 / 举报） |
| | account-buy.js / account-favorites.js | 商店购买（价格表、付款账户、确认）；收藏与官方分类选歌 |
| | account-feedback.js | 歌曲详情中的评分与评论：过滤显示、格式编辑器、发表 / 点赞 / 删除 / 谱师回复 |
| | account-profile.js / account-avatar.js / account-resources.js / account-people.js | 资料设置、头像、道具图、玩家只读入口 |
| | online-package.js | 商店谱面打包成原生压缩包 |
| `js/rec/` | rec-*.js | 手谱转换：视频元数据、识别、跟踪、叠加层与 Worker（rec-worker.js） |
| `js/play/` | play-core.js / play-lab.js / play-results.js | 经典 6K 试玩判定、点击区与滑动区、理论最高完成度、全屏加载、键位测试、结果图、明细与本地纪录 |
| | play-calibration.js / play-status.js | 校准提示；键位状态提示区 |
| `js/convert/` | convert-worker.js | 格式转换 Worker：载入已下载的 ffmpeg.wasm 核心并执行一次转换 |
| `vendor/` | jsQR.js | 第三方二维码识别（Apache-2.0），打开扫码时才加载 |
| `app/` | *.js | 工作台，按功能拆分，见下节 |
| 根目录 | app.js | 主绘制循环、启动、全部重置、`window.DC`；最后加载 |
| `css/` | *.css | base 主题与控件，shell 共用骨架，desktop / tablet / phone 三套布局，其余按功能命名 |
| 根目录 | README.md / DEVELOPMENT.md / plan.md / LEGAL.md | 网页内可打开的文档，保持在根目录，便于相对链接 |
| `assets/` | | 默认谱面、皮肤、表情、光标与其他静态资源 |

## 工作台脚本与三套布局

`dist/app/` 的文件是普通脚本，共享顶层名称，按 index.html 中的顺序加载：state、ui、tasks、storage、media、backups、analysis-cache、integrity、history、transport、device、editor-view、preview、display、analysis、covers、library、storage-report、song-groups、editor-input、tempo、generator、controls、chart-actions、transfer、documents、labs、convert、library-sync、startup、pages，最后是 app.js。加载时立即执行的代码不能调用后面文件里的函数，事件处理和 `boot()` 之后没有限制。

布局由 `deviceKind()` 判断，写在 `<html data-device="pc|tablet|phone">`。样式只在对应的 desktop / tablet / phone.css 中改，互不影响。工具按钮、菜单、账号和播放栏在三种布局里位置不同，由 `SLOTS` 表移动同一个元素，不要复制按钮。对话框由 `#modalBody` 滚动；自带底部按钮的长表单（试玩、设置）自己收缩并在内部滚动，按钮因此始终可见。

应用页面（主页、歌曲库、工具、关于、编辑）记在 `<html data-app-page>`；手机编辑页内部的歌曲、编辑、工具三页另用 `data-page`，两者不能混用（6.12 共用 `data-page` 时，手机上的应用页会套上编辑页的旧布局）。制谱页的 `data-mobile-panel` 为 `both`（预览在上、谱面在下）或 `preview`（只看预览）；预览高度是 `--preview-share`，由分隔条拖动并记住。`window.DCBack()` 关闭最上层界面并返回 true，安卓返回键先调用它；新增浮层时要接入这里。

安卓应用在 `<head>` 之后注入一个脚本并设置 `window.DC_ANDROID`。更轻的默认值（60 FPS、关闭频谱）由 `DCSettings.forApp` 处理。已安装的旧版应用仍依赖这些约定，不能改：index.html 中有原样的 `<head>`，存在 app.js，`pause()` 与 `flushSave()` 是全局函数，根目录 `VERSION` 有效。


## 会话与资源隔离

```json
{
  "format": "dc-studio-3",
  "songs": [{"id":"…","song":{},"charts":[],"activeChartId":"…","view":{},"assetPrefix":"song-id/","expanded":true,"chartExpanded":{},"groupId":""}],
  "library": {"sort":"added","groups":[{"id":"…","name":"…","open":true}]},
  "activeSongId": "…",
  "settings": {},
  "song": {}, "charts": [], "activeChartId": "…", "view": {}
}
```

分组只有一层，`groupId` 为空表示未分组，指向不存在的分组时由 normalize 清空。多歌曲包的 `dc-library.json` 用可选的 `group` 字段记分组名，旧版本会忽略它。

末尾四项是当前歌曲的兼容别名。切换和序列化前 `DCProject.sync`；读取和历史恢复后 `normalize / activate` 重新建立引用。历史不能只克隆表层。各歌资源独立前缀，导出单歌去掉前缀，多歌曲导出用目录和 `dc-library-1` 清单隔离同名文件。

旧 dc-studio-2 缓存迁移时将视野数值减半保留旧范围；规范视野为 `112 * zoom / 100` CSS pixel / 拍，zoom 1—400。已有音符拍数组尽量原样保留。项目格式号与应用语义版本独立，不因应用更新随意改格式标记。

歌曲与难度删除先保存曲库，再删除不再使用的媒体记录、采音分析与该歌曲的副本；共享资源不能误删。删除前要求已保存确认，可先导出。删除递增库 revision，失效旧异步写入并清空历史，最后一首删除后创建空白工作区。

## 拍数、时间和流速

MC 拍数组 `[integer,numerator,denominator]` 分母为正，输入要求分子小于分母。`parseBeat` 接受小数与数组，`beatParts` 整数默认分母 4。连续显示取最近 1/64，不回写音符。内核使用 Number 积分，不能宣称完全有理数无误差；生成数组用既有 61440 分母有理化。

```
rawTime(b) = BPMList 分段积分，每拍秒数 60 / BPM
songTime(b) = rawTime(b) - rawTime(audioBeat) - offset / 1000
flight = 3 / noteSpeed
previewDistance = 基础速度 × Effect.scroll 对音乐时间的积分
```

编辑器网格拍距不随 BPM 改变。演出不能再乘当前 BPM / 初始 BPM。保留零与负 Effect.scroll，预览查询须考虑反向段。网页流速为 1—12；账号机台速度为官方参数，按接口返回 / 提交比例处理，不能直接互当同一量。

## 预卷与编辑保护

最小可定位拍数为 -16。`minTime()` 使用当前 BPM / Offset 映射，不能用固定 -4 秒替代。最小视图 bottom 额外减去预览线以下的可视拍数，使预览线能在用户设定高度抵达 -16。网格从 max(-16,visibleBottom) 绘制；0 到 -16 区域用灰色 alpha 0.2 蒙版，预览线最后绘制在蒙版之上。

`gridPoint / DCShowEdit.point` 同时返回 rawBeat 与吸附 beat。写入、擦除与右键操作先检查 rawBeat；负数 -0.01 即使吸附到 0 也不得修改 0 拍音符。长条 / 滑条拖画任一端 rawBeat < 0 时取消整次写入；复制、配方与属性也必须通过非负规范检查。框选与预览导航不受写入限制。

`seek` 可定位 minTime 至总时长。restart 暂停、回到 -16 再播放；stop 回到 -16 并暂停。音频尚未到 0 时，BufferSource 延后启动，不能用立即 `start(0,max(0,position))` 提前播放音乐。

## 音频时钟与节拍音

播放使用同一 AudioContext epoch：

```
visualPosition = startPosition + max(0,ctx.currentTime - epoch) * rate
music.start(epoch + max(0,-startPosition)/rate, max(0,startPosition))
clickTime = epoch + (event.songTime-startPosition)/rate - totalDelayMs/1000
totalDelayMs = delay1Ms + delay2Ms
```

epoch 留出至少 40 ms 安排时间；正补偿较大时相应扩大提前量，使起始位置的 click 也能提前安排。等待 epoch 时视觉位置保持起点。节拍音不改变播放速率，因此起音延迟保持现实毫秒，不随音乐 rate 改变。

`DCBeatSound.events` 合并四个预卷拍 -8、-7、-6、-5 与所有非假键音符头部，按拍去重。slides 用整根链头，续段、尾部和物量 tick 不生成音效。音效与 grid 时间一致，不读取图片包围盒、消失距离或像素偏移。

Player 使用 25 ms 定时器向前安排 150 ms 的 Web Audio BufferSource；不以 requestAnimationFrame 决定声音触发。若线程迟到超过容差，跳过过期声音，避免集中补响。pause、seek、切歌与重新播放必须 stop 定时器和全部已调度 voice，包括尚未开始的节点。音乐源同样支持取消未来启动。

四个内置音效用本地采样合成。自定义音效上限 10 MB / 10 秒，由本地 decodeAudioData 解码。自动起音测量采用约 1 ms RMS 窗与相对峰值阈值，拒绝近静音文件，输出一级毫秒值。它不测量硬件输出延迟；二级由用户听感调整。音效独立 Gain 后接主音量，试听不提交设置。

`settings.beatSound` 包含 enabled、type、volume、delay1Ms、delay2Ms、autoCalibrate、customName。内置音效一级有效值为 0，自定义一级仍保留以便切回。音效原文件存 `web-beatSound`，不写入歌曲 assets 或原生 ZIP。

## 物量索引

固定间隔为 `12/60 = 0.2` 秒，已取消可调实验模型。normalize 将历史 unitModel 统一为 duration、holdTickFrames 设 12，移除全局网格参数；旧 JSON 不能启用过时拟合。

单点为 1，假键为 0；长条为 `1+floor(duration/.2)`，整根滑条从首段起点到最后续段结束累计，再乘 stack。内圈同规则。BPM 分段积分得到持续时间，Offset / audioBeat 平移事件但不改变总物量，Effect / rate / FPS 不改变总数。

UnitIndex 用头部前缀、已结束长条 tick 前缀和活跃区间树查询当前位置，支持反向 seek；不逐帧展开每个判定点或每层堆叠。权重与前缀用 BigInt，大于安全整数时返回十进制字符串。默认参考 17 级为 1606 个真实头部、总物量 1900；保留短于 0.2 秒的正长条，不能为目标总数改写原谱。

缓存按图表对象、notes / shownotes / timings 引用与 BPM / Offset / audioBeat 签名失效。经典和秀谱总物量、预览 Combo 使用同一实例；编辑后替换或规范化引用并重建，避免统计停留在第一次下载。

## 秀谱数据与编辑

经典音符保存在 notes，内圈与滑条保存在同一难度 JSON 的 shownotes。内圈从 A 正上方开始逆时针。经典显示顺序 123654，分离滑条时外圈、滑条、内圈各六列。

```json
{"shownotes":[
  {"id":"inner","kind":"tap","position":"A","beat":[2,0,4],"end":null},
  {"id":"chain","kind":"slide","position":"4","beat":[0,0,4],"segments":[{"id":"s1","direction":"L","angle":180,"end":[3,0,4]}],"stack":2}
]}
```

规范化按 slideKey 合并完全相同链，stack 可为安全整数或十进制大整数字符串。单击擦除 one=true 减 1，框选删除去整组。不要为 n 堆叠创建 n 份对象。未知语法及原始 TXT / SV 留存，不冒充已支持的可编辑语义。

滑条 slidePath 在无限延伸的六列虚拟空间维持方向，slideSegments 在每个六列边界切分并镜像平移。跨界桥接保持同拍水平、细线低 alpha；粗段保持同斜率。绘制、命中与框选共用切分几何，桥接线不命中。滑条头部强调；不得进入内圈区域。

经典 / 内圈联合检查真实同类同起同止以着色，假键独立分组。内圈单押绿、多押品红，普通内圈音符不默认半透明；收缩提示圆环单独为低 alpha。秀谱外框跟随滑条旋转，滑条渲染保留自己的算法，经典部分复用经典运动与皮肤特效。

升级经典恢复已有备份或创建空 shownotes；降级将秀谱元素移到 showBackup，保留经典外圈、BPMList 与 effect。每次类型变更要求确认并可撤销。MCZ 导出为最小经典投影并提示损失，不能把 Malody 未识别元素混入标准 notes。

## 分析与自动生成

Worker 用 Hann 窗 FFT、RMS、频带正向对数谱通量与局部峰值。频率边界为整曲能量累计的 0.05%—99.95%，用于抗噪，不是绝对非零声学极值。时间 / 频带 / 敏感度共同决定网格候选，粗网格优先，三连音需邻近支持。

候选保存 observedTime、time、errorMs、division 与数组标签。编辑器、候选表、时间轴、生成器都读同一份结果；修改 BPM / Offset / 频带须更新网格。app 的 drawAnalysis 由经典和秀谱共用，禁止各自复制一套算法而结果不一致。showHooks.hover 使用相同拍数与带符号音频时间。

生成器（charting.js）创建新经典难度，原谱保留。它先按三个频段评估每个网格位置，再逐小节分配物量、逐乐句选择配置，最后用束搜索安排双手，算法与实测见 docs/AUTO-CHARTING.md。allowMulti 才放宽双手限制。100 级是极端密度，不代表官方定级。秀谱自动生成暂禁用，但本地音频分析可用。

## 格式转换

TXT 算法参考用户提供的 JiangQiYan713 MC2TXT，测试参考代码独立保留署名。以初始 BPM 为 base，将 rawTime 转成 base 拍，减首事件位置，再保留两位小数。Offset 影响音频首事件，不重复加到相对拍内。

经典单点 `轨道-开始`，长条 / 假键 `轨道-开始-结束`。同类合并以相同输出开始和结束文本为键，降序连接轨号；假键三段式不与真实单点混合。SV 为相对拍、scroll。TXTpack 的 `dc-txtpack-1` 清单记录原映射帮助回读，纯 TXT 必须手动补基准 BPM 和首事件时间。

秀谱内圈 A—F 同普通格式。滑条 `起轨 L/R 角度-起点-终点`，续写 `0 L/R 角度-终点`，续段紧邻不间断。规范 ZIP 使用 dc-show-package-2 清单与每难度 JSON；兼容读取旧事件清单。秀谱 TXT 默认不输出 SV；强制开启需明确阅读官方不支持秀谱变速的提示。完整 ZIP 保留 effect。

## 预览、皮肤与性能

PreviewIndex 按滚动积分排序，二分查找可见候选，并合并活跃长条，考虑区间全部 Effect 节点。预加载以 250 ms 桶存候选，支持负时间桶，范围覆盖 -16 预卷。谱面 / 速度变更递增 generation 取消旧任务；全曲或线前后 10 秒分别预热索引、候选与皮肤。

目标 FPS 为不限制（0）/ 60 / 120，默认不限制；`fpsRevision` 之前保存的旧默认值（网页 120、安卓 60）规范为不限制。requestAnimationFrame 前台采样用于设备限制，不把采样值当硬件能力保证。无高刷新能力时禁用预加载；音效仍在 AudioContext 时钟独立调度。

皮肤采用实际图集去裁边 / 旋转 / 原始尺寸恢复，识别已核验的 UIS 子集。HitFX / LightX 按 bg-0 轮廓对齐，音符消失按时间截断；普通单点与长条头在出现期放大，运动中尾巴持续存在。Combo 用 combo 字体，num 字体不替代。MUI 表单区分必需 / 可选字段和类型，注释合并置末尾，网页专用字段可本地保存或写入尾注，不执行任意皮肤动作代码。

## 网页设置与独立媒体

DCSettings.normalize 只接受有限数值与白名单枚举，颜色支持 #RGB / #RRGGBB / #RRGGBBAA。四个面板不透明度默认 70%；线条独立配置；外圈 / 内圈消失点、生成点、长条特效以 CSS pixel 偏移，不修改音符时间。

表单 novalidate，主动 collect 只校验当前启用分支；选填数值为空沿用原值。背景本地 / URL 二选一，非活动主题色、缩放与未用模型不应阻止提交。无效活动字段展开所在 details 并聚焦。不要恢复整表 required 检查。

默认设置从 assets/web-defaults.json 读取后规范化。本地背景 web-background、本地光标库 web-cursors 与节拍音 web-beatSound 独立于歌曲。配置 dc-web-settings-1 只导出允许键，mediaRefs 为 name / MIME / size / CRC32；可选 base64 嵌入。导入先校验、准备媒体，再原子持久化并应用，失败回滚原状态 / 媒体；缺失光标回退当前皮肤，缺失音效回退适中并提示，缺失活动本地背景提示补文件。

网站背景默认关闭、地址为空。用户填写的外部网页背景沙箱显示，不注入账号数据。恢复网页默认不清理歌曲、模板、账号；全部重置清空相应 IndexedDB 并退出本机登录。设置 JSON 永不包含凭据。

## 账号、商店与资源边界

屏幕方向由 `applyScreenDirection()` 处理：安卓应用提供 `window.DCScreen.direction(system|portrait|landscape|landscape-reverse)`，浏览器改用全屏加 `screen.orientation.lock`。

官方 API 固定基址 `https://dancedemo.shenghuayule.com/Dance`。token 仅发往固定 API，不附在外部媒体请求，不放 URL、日志或谱包。`DCAccountStore.Accounts` 使用独立 localStorage（`dc-studio-accounts-v2`，自动接管旧的单账号记录），每个账号的截止取官方有效期与 31 天中较早者；过期或 401 / invalid_token 只清除该账号的 token，条目保留以便重新登录。account.js 为每个账号保存一份 `environment()`（当前为 `my`），切换后旧请求的结果作废，不要把账号数据放进共用变量。短信 / 图形码仅在内存。扫码非重叠轮询，关闭取消；第三方站点不伪造微信运行环境或 OAuth 回调。

显式歌曲 ID 调 MusicData/GetGoodsInfo；曲名与谱师分别处理，不以纯数字自动识别意图。完整目录检索分批且标注范围，未完成保持部分状态。实际等级取 MusicLevel，MusicLevNew 是档位；0 级合法，null / 未提供才未知。共享歌曲 ID 无自制详情时不标自制，网络失败不等于不存在。

详情串行限流、TTL / 容量上限与取消信号防止请求风暴。切页使旧任务失效，列表显示进度。媒体 / 谱面失败分开，CORS、网络及登录权限不能通过猜测 URL 或附带 token 绕过。已下架但官方仍允许下载的资源可入库，不能推断所有下架资源均可读取。

机台登录为 `GET /api/Machine/AppLogin?qrCode=扫码原文`，由用户确认后发送一次，不自动重试。只在官方 App 的行为中核对过，尚未在真实机台验证。

调试账号功能用 `node tools/serve.cjs --fakeuser`，数据全部编造，见仓库 dev/fakeuser/README.md；该目录不属于 dist，不会下发。

资料与设置只呈现官方字段；战力曲线预载后绘制时间轴，双荣誉分区。机台参数按 ParamType 选择请求语义，数值允许有限实数，不擅自限范围或为缺失项合成全快照。保存按钮才执行账号写入。道具按官方分类原图展示 / 下载，网页光标预览与真实装备分开。

收藏列表与战队设置有已知限制，见 plan.md。

## 存储、配方和文档

IndexedDB 库 `dancecube-studio-v2` 的 store：`session-v3` 曲库目录（6.14.0 起含每个难度的摘要 `chartMeta`）、`chart:<歌曲>:<难度>` 每个难度一条、`media-index` 与 `asset:<文件名>` 每个媒体文件一条、`backup:<歌曲>` 使用中歌曲的副本、`analysis:*` 与 `analysis-index` 采音分析（压缩、有上限）、`quarantine:*` 无法读取而另存的难度、`thumb:*` 曲绘缩略图，以及 skin、recipes 与 web-*。localStorage 存曲库目录与当前难度的同步备份（`dc-studio-session-v3`）、分析缓存上限（`dc-studio-analysis-cache-mb`），并独立存账号列表。配额失败保留现有状态并提供导出，不自动删用户文件。

代码块：`DCStore`（storage.js，读写与事务）、`DCMedia`（media.js，媒体按歌曲载入与释放）、`DCBackups`（backups.js，副本）、`DCAnalysisCache`（analysis-cache.js）、`DCHistory`（history.js，撤销快照共享未改动的难度）、`DCStorageReport`（storage-report.js，存储明细）、`DCBoot`（app.js，启动分阶段）。读取其他歌曲媒体字节的代码（导出、合并、试玩、REC）先调用 `DCMedia.ensureSong(s)`；`assets` 里其他歌曲的值是 `{ stub: true, mime, size, crc }`。

dc-recipe-1 为相对拍音符，dc-recipe-library-1 为集合。模板只保留六键音符 / 起止数组及描述，不保存音频、BPMList、Effect、未知原始字段或凭据。上限 500 份 / 8 MB / 每份 20000 音符；插入支持缩放、镜像、重复，先验证碰撞再建一次撤销记录。负拍目标直接拒绝，不夹到 0。

README.md、DEVELOPMENT.md、plan.md、LEGAL.md 只在对应按钮点击后 fetch，data-file 隔离竞态。docs.js 转义输入，支持受限 Markdown、表格、独行 details / summary；不允许任意 HTML、脚本、open 属性或非白名单 URL。致谢条目默认隐藏，点击外部链接才打开第三方网页。

## 页面与启动

- `app/startup.js`（`DCStartup`）：启动五步的状态和进度条；`app.js` 的 `boot()` 按顺序调用。
- `app/integrity.js`（`DCIntegrity`）：按 `files.json` 读回网站文件；`tools/manifest.cjs` 生成清单，`tests/manifest.cjs` 检查是否最新。
- `app/pages.js`（`DCPages`）：主页、歌曲库、工具、关于是盖在编辑页上的图层，`html[data-app-page]` 记录当前页。离开编辑页时 `releaseSong()` 释放当前歌曲的媒体与解码音频；不在编辑页时 `frame()` 不绘制。
- `js/settings/update-terminal.js`：`DCUpdateBus`（安卓 `DCUpdateResult` / `DCUpdateLog` 的分发）与检查更新终端。
- `js/settings/save-center.js`：设置 → 保存与同步；`app/library-sync.js`（`DCLibrarySync`）通过安卓 `DCSync`（`SyncBridge.java`）写入所选文件夹。
- 自动保存：`storage.js` 的 `DCAutosave`，间隔和提示存在 localStorage（只影响本机）。

## 任务终端、缩略图与格式转换（6.13.0）

- `app/tasks.js`（`DCTask`）：`run(title, work, {delay, keepOpen})` 在 `#taskDialog` 里执行一段可能较慢的工作。`work(t)` 用 `t.step / t.log / t.progress` 报告，在可停下的位置调用 `t.check()`（停止时抛出 AbortError），开始写入曲库前调用 `t.commit()`（之后不能停止）。结果为 `{ok, value}`、`{stopped}`、`{error}` 或 `{busy}`（同时只运行一个）。0.3 秒内完成不显示；出错时留在屏幕上。正在运行的任务写入 localStorage `dc-studio-task-running`，启动时还在说明上次在这一步被中断（`interrupted()`）；最近 30 次写入 `dc-studio-task-log`，工具 → 运行记录 显示。需要在任务中间弹出询问时用 `DCTask.aside(promise)` 暂时收起终端。
- 歌曲库页不打开歌曲：`switchSong(id, {load:false})` 只改选中项，`openChart(songId, chartId, t)` 在任务里载入媒体和难度，`releaseSong()` 释放。导入（`importFiles(list, groupId, t)`）、导出（逐首 `ensureSong → entries → C.zipWriter → DCMedia.trim`）、批量删除（`deleteSongsModal`，合并各首的删除计划，`applyDeletion` 一次提交）与存储明细（`measure(t)`，每次读 25 条）都在任务里分步进行。`DCCore.zipWriter()` 每满 16 MB 把已写部分并成 Blob，内存里不同时留整个下载包。
- `app/covers.js`（`DCCovers`）：曲绘缩略图（中心裁切 256 px JPEG）存在 `thumb:<文件名>`，带 CRC 以便换图后重建；内存最多留 400 个 URL，同时最多生成两张。`slot(item)` 输出占位，`watch(root)` 用 IntersectionObserver 只给进入屏幕附近的占位填图。歌曲列表、歌曲库、分组管理与试玩选歌都用它，不读原图。
- `app/convert.js`（`DCConvert`）：ffmpeg.wasm 单线程核心 `@ffmpeg/core@0.12.10`（UMD，jsDelivr，失败改用 unpkg），按固定大小和 SHA-256 校验后存入独立的 IndexedDB `dancecube-tools`（`core:meta / core:js / core:wasm`，转换结果 `out:<id>`）。不进 `files.json`，也不随代码更新下载。`js/convert/convert-worker.js` 以 `createFFmpegCore({ wasmBinary })` 载入，停止即 `terminate()`。`tidy()` 在启动 4 秒后与每小时运行：未勾选保存的核心 24 小时未用即删除，转换结果按 `dc-studio-convert-keep-days`（默认 7）删除。`prepareMusic(file, t)` 是添加音乐的入口：MP3 直接返回，其他音乐 / 视频先询问。
- 账号 Token 记录：`keepLogin(force, how)` 每次续期在 localStorage `dc-studio-token-log`（按账号，最多 50 条）记时间、结果、新旧到期时间与失败原因，不记令牌；账号页 `#accountToken` 打开 `tokenPanel()`。
- 安卓：`onRenderProcessGone` 记录内存与原因（`UpdateBridge.lastExit()`），销毁 WebView 后重新打开页面，下次启动由网页提示。

## 按需读取谱面、制谱须知与公开数据（6.14.0）

- **谱面存根**（`app/storage.js`）：`chartStub(c)` 是难度的摘要（id、谱名、档位、等级、模式、计时、`noteCount`、`fake`、`multi`、`bytes`，`stub: true`），没有 `notes` / `shownotes`。目录 `sessionParts` 写入 `chartMeta`；`loadSplitSession` 只读正在编辑的歌曲和摘要缺失或无效的歌曲（返回 `needMeta`，启动整理时补写），其余歌曲直接用摘要。存根从不写入数据库，`DCProject.normalize` 原样保留存根。
- `ensureCharts(songOrId)`（`DCCharts.ensure`）读入一首歌的全部难度：记录无效时从 `backup:<id>` 取，原记录另存 `quarantine:*`；读不到的难度去掉并提示，一个也没有时抛错。同一首歌同时只读一次。`trimCharts()` 在每次成功保存后把不在编辑、没有被固定、已全部写入的歌曲放回存根。跨歌曲的工作（导出、同步、合并、试玩所选歌曲）先 `pinSong(id, who)` 再 `ensureCharts`，结束后 `unpinSong` 和 `trimCharts()`。撤销恢复快照前先 `flushSave`，副本（`DCBackups.ensure`）跳过含存根的歌曲。用到其它歌曲音符的新代码必须走这条路，不能直接读 `item.charts[i].notes`。
- **制谱须知**（`js/settings/chart-consent.js`，`DCChartConsent`）：`agreed()`、`ensure()`（返回 Promise<boolean>，用自己的 `<dialog id="consentDialog">`，不占用共用的 `#modal`）、`withdraw()`、`renderSettings(box)`。`DCPages.show('editor')` 和 `openSong(…, 'edit')` 在未同意时先询问，不同意留在歌曲库。localStorage `dc-studio-chart-consent` = `{v: 1, agreed, upload, at}`；改动条款时提高 `v`，旧的同意随之失效。测试默认已同意，`DC_TEST_CONSENT` 测试真实默认。
- **官方曲绘缓存**（`js/account/official-covers.js`，`DCOfficialCovers`）：`get(id, lookup)` 在保留时间内直接返回本机图片的 object URL，否则调用 `lookup()` 取地址并下载图片（阿里云 OSS 允许跨域读取）；`fromURL(id, url)` 用于已经知道地址的列表；`hours / setHours`（`dc-studio-official-cover-hours`，默认 24，可选 0/1/6/24/72/168/720）、`stats`、`clear`、`tidy`（启动 5 秒后和每小时）。独立 IndexedDB `dancecube-official-cache`。
- **官方公开数据**（`js/account/public-data.js`，`DCPublicData`）：`get(path, params)` 只接受白名单里的路径、固定官方地址、不带 Authorization、串行且间隔 400 ms。6.15.0 起显示在账号页的 `ranking` 分区（`render(box, { signed })` / `leave()`），`signed(path, params, signal)` 存在时“本店排名”（`machineRank=true`）经账号的 `request` 读取，否则为游客，按钮为灰色。
- **检查更新**在 应用设置 → 更新与诊断（`data-settings-launch="update"`），主页右上角的按钮只在 `has-update` 时显示；主页按钮先确认再 `DCUpdateTerminal.open()`；`DCUpdateBus.last` 保存最后一次结果供“更新与版本”页显示。`DCTask` 的 `t.commit()` 之后停止按钮为灰色（`#taskStop.locked`）。

## 可选组件、游客模式与歌曲库（6.15.0）

- **可选组件**（`app/optional.js`，`DCOptional`）：`dist/optional/<组件>/` 下的文件在 `files.json` 里标 `optional: true`，启动时的完整性检查跳过它们，安卓 `GitHubSource` 更新时也不下载。`ensure(part)`：已加载直接返回；本机 IndexedDB `dancecube-optional`（store `parts`）里 SHA-256 一致的副本直接运行；否则询问（`#optionalYes / #optionalNo`，`#optionalKeep` 写 `dc-studio-optional-keep`），在 `DCTask` 里依次从本站、jsDelivr、fastly、raw.githubusercontent.com、gh-proxy.com（`v<版本>-android` 与 `main`）读取，校验大小与 SHA-256（无 `crypto.subtle` 时用内置实现）后保存并以全局作用域运行。`tidy()` 启动 6 秒后删除其它版本留下的副本（勾选保留时不删）。`list / remove / keep / setKeep` 供 设置 → 保存与同步 → 可选组件。组件文件必须是自成一体的脚本（IIFE 设置 `window.DC…`）。目前只有 `autochart`（`optional/autochart/charting.js`，`DCCharting`），`generatorModal()` 先 `ensure('autochart')`。测试默认预先载入，`DC_TEST_OPTIONAL` 测试真实流程。
- **游客模式**（`js/account/account.js`）：`enterGuest()` 离开当前账号（`vault.switchTo('')`），`guest()` 为真时 `render()` 只接受 `ranking` 与 `shop`，其余分区显示“游客模式不支持”，`requireAccount()` 只提示不跳登录。`DCAccountPage` 的 `h.guest()` 隐藏 `GUEST_TABS` 以外的入口与扫码、退出按钮。登录、切换或添加账号时退出游客模式。账号按钮总是先打开账号窗口（`#accountGuest` 在账号列表与 `#accountAdd` 之间）。
- **Token 刷新记录**：每条成功记录多存 `official: { expiresIn, refreshMinutes, expires }`（官方原值，不含令牌）；官方的有效期不固定，`TOKEN_MAX / REFRESH_MAX` 只是 62 天的本地上限。
- **歌曲库**（`app/pages.js`）：选歌窗口居中；`startPreview(id)` 从歌曲的存储文件（`DCLocalLibrary.resolve` + `DCMedia.read`）建 blob URL 循环播放，`#libPreview` 显示状态；`stopPreview()` 在取消选择、`openSong`、多选、离开歌曲库时调用。`#libraryPage` 上的点击若不在卡片、窗口、顶栏、标签行、多选栏、菜单或对话框内则 `unpick()`（被这次点击重画而脱离文档的元素不算）。`#homeBtn`（编辑页“歌曲库”）带着当前歌曲与难度回到歌曲库。
- **合并同一首歌的难度**（`app/library.js` `mergeSongsModal`）：`mergeCheck(target, source)` 返回三级核对行 `[级别, 名称, 本曲, 另一条, ok|null]`（曲名按大小写与空白归一，音乐时长读 `loadedmetadata`、4 秒超时，文件按 `DCMedia.meta` 的大小与 CRC）；第一级不一致要求勾选 `#mergeSure`；文件不同时 `mergeAudio / mergeCover` 选择保留哪一个，合并后所有难度的 `audioName / backgroundName` 指向保留的文件。
- **编辑区设置**：`DCWebSettings.open({ scope: 'editor' })` 只显示 `EDITOR_PAGES`（编辑区、预览、声音），由带 `data-editor-settings` 的按钮打开。

## 网络状态、游客概览、歌曲库与音乐比对（6.16.0）

- **网络状态**（`js/core/net.js`，`DCNet`）：`state()` 为 `online / offline / limited`。安卓应用的 `DCUpdate.network()` 读 `ConnectivityManager`（`NET_CAPABILITY_INTERNET` 与 `VALIDATED`，`limited` = 已连接但系统验证不到互联网），`registerDefaultNetworkCallback` 变化时调用 `window.DCNetChanged()`；需要 `ACCESS_NETWORK_STATE`。旧版应用和浏览器用 `navigator.onLine`（WebView 没有这个权限时它一直为真）。`on(f)` 订阅变化；`reach(url, ms)` 发一次 `no-cors` 的 HEAD，任何应答都算能连上。主页的 `#homeNet`、账号窗口（离线时已保存的账号与 `#accountAdd` 变灰，窗口随网络重画）、`switchAccount / addAccount`（先 `reach(A.BASE + '/')`，失败时提示并重新打开账号窗口）使用它。
- **游客**：`enterGuest()` 进入 `overview`，`guestHome()` 画入口（`GUEST_TABS` = overview、ranking、shop）与需要登录的清单。不带令牌实测（6.16.0）：`/api/Common/Search`、`/api/User/GetInfo`、`/api/Team/GetTeamInfo`、`GetTeamMemberList` 为 401，`GetMyRankNew` 为 500；`GetGoodsMusic`、`GetGoodsInfo`、`GetScoreStat`、`GetReplies`、排行榜为 200。所以游客的商店详情也调用 `DCAccountFeedback.render`（`request` 带 `auth: false`，`userId` 为空：只读，点赞与评论者 ID 按钮为 `disabled`）。账号页分区：玩家 / 战队搜索移到“官方数据”，收藏和订单移到“我的”，`published` 显示为“创作者中心”。
- **歌曲库**：`#libManageBtn` 为“⚙ 歌曲整理”，`#libNewBtn` 为“＋ 新建歌曲”（手机上也显示文字，`.lib-labelled`）；`[data-lib-new]` 为 `blank / package / media`，`pickFiles(group, kind)` 按 `PICK_ACCEPT[kind]` 设置文件选择的类型（都经 `handleImports`）。`.lib-search-row` 把搜索和排序放在一行；分组标签换行，`#libGroupsBtn` 靠右。选歌窗口：`pickedChart` 为 `''` 表示用户取消了选择（只有一个难度时默认选中）；选中时 `#libAddClassic / #libAddShow / #libDeleteChart / #libAutoChart / #libMerge` 为 `disabled`，未选时 `#libOpenEditor / #libOpenPlay` 为 `disabled`；`deleteChartPicker(item)` 先选难度再 `deleteLocalModal`。
- **音乐比对**（`js/core/audio-align.js`，`DCAudioAlign`，在 `js/chart/align-worker.js` 里计算特征）：`features(samples, rate)` 每 50 ms 一帧，`shape` 为 24 个频带（80 Hz – 8 kHz）、`fine` 为 64 个约 0.8 半音的频带（300 Hz – 6 kHz），每个频带减去全曲均值（不同 EQ、母带、编码器的固定倾斜被消掉）、每帧减去自身电平并归一；`onset` 是约 6 ms 一步的起音曲线。`compare(fa, fb)`：① 0.2 s 一块的相似度网格里沿每条对角线找平滑后 ≥ 0.86 的连续段（种子）；② 在两边都保持顺序、互不重叠的种子中取总分最高的一串（避免重复的副歌对错位置）；③ 每段的时间差在 ±0.15 s 内按起音曲线互相关精确到约 1 ms；④ 时间差相同（30 ms 内）的种子合为一段，再逐秒向外延伸：`fine` 相似度 ≥ 0.5，且比偏开 0.3–0.8 s 时高出至少 0.2（同一段音乐只在准确的时间差上相似；只是音色相近的段落在各个时间差上都差不多），连续 3 秒不符合才断开。结果 `{ pieces: [{ a, b, shift, likeness }], onlyA, onlyB, sound, kind: same|shifted|edited|different, shared }`；`mapBack / mapForward` 换算时间，`mainShift` 是最长一段的时间差。
- **合并**（`app/library.js`）：`mergeClock` 先四舍五入到 0.1 秒再分出分和秒（旧写法对秒单独四舍五入，239.5 秒显示成 3:60）；`mergeBpm` 把 2 倍、4 倍关系算作同一节奏。音乐文件不同时 `mergeAlign` 用 `OfflineAudioContext`（22050 Hz）解码、两个 worker 同时计算特征（`alignCache` 按大小与 CRC 留 4 份），并统计落在对方没有的段落里的音符（`mergeStranded`）。`settle()` 用比对结果修正“音乐时长”（同一音乐）和“Offset”（按时间差对齐后，两个难度的第一拍在较快 BPM 的一拍内相差 < 15 ms）。`mergeAudio` = `target`（另一条的难度 `offset += shift × 1000`）、`source`（本曲的难度 `offset −= shift × 1000`）或 `each`（不统一 `audioName`）。音符时间 = `beatToTime − offset / 1000`，音乐 B 的时间 = 音乐 A 的时间 + shift。
- 谱师本来就是难度的字段（`chart.creator`，官方谱包取 `OwnerName`），合并不改。

## 手序分析、致谢与全连率（6.17.0；玩法分析、3D 演出、难度标签与 BPMList 拆分为 6.17.1；全息面板、身体随动、保护套与手机弹窗为 6.17.2；手肘配对、膝盖、30 毫秒和弦、演出缩放与音频缓冲为 6.17.3；小臂转向、模拟体力、地面为 6.17.4）

- **手序分析**（`js/chart/hands.js`，`DCHands`；`js/chart/fenglv-hands.js` 为梅普露提供的大枫树·枫律 V26，**原样**分发，已列入 `.prettierignore`，测试核对 SHA-256）：`search(chart)` 是本站的束搜索（默认 24 条），肢体为 `L R LE RE B H`；前臂可压本侧一键或相邻两键（`REACH`），按着一个长条时可加压相邻键（`extend`）；同一侧的肘按下时这侧的手不能到对侧（`armOk`）；身体、头只在同时按下 4 键以上时可用；假键（`end === beat`）先跳过，同一键长条未结束又有音符记为 `problems`。`analyze(chart)` 在加载了 `FenglvHands` 时，只把肘、身体、头的音符留给自己，其余音符交给 `FenglvHands.analyzeStudio(..., {profile: 'smart', learn: 'off'})` 求双手，再合并、重新分组；`engine: 'own'` 只用本站模型。`hands-worker.js` 在后台计算（同时给出 V26 单独的统计作对照），`hands-view.js` 是窗口，由 `app/labs.js` 的 `#handsBtn` 打开。对照结果写在 HANDS.md。
- **玩法分析与 3D 演出**：歌曲库选歌窗口的 `#libAnalyze`（在编辑与试玩之间，需选中经典难度）和编辑页 `#handsBtn` 都走 `app/labs.js` 的 `playAnalysis(songId?, chartId?)`；`chartAudioUrl` 取这个难度的音乐。`js/chart/hands-stage.js`（`DCHandsStage`）是本站自己写的 canvas 2D 透视演出。面板贴图来自 `handsPanel(ch)`（`app/labs.js`）：用 `classicFrame`（`app/preview.js`，编辑页的经典预览也走它）按这张谱面自己的缓存画一帧，再叠上 `DCPlayStatus` 的键位状态提示区；贴图按 8×8 网格的三角形仿射贴到倾斜 25° 的平面上。触点是提示区梯形的几何中心。轨道一律叫 `lane`（0–5），报告里的音符也带 `lane`。身体：髋、脊柱、颈、头和肩宽都是固定长度，`bodyAt` 先让头 / 肚子够到轨道（弯腰并移动髋部），再为够不到的手（或压在面板上的肘，需离肩一个上臂长）前倾上身，最后肩膀补几厘米；`pose(t)` 给出检查用的姿态。前臂、头、身体只在用到时画；配色 `settings().armColors`（`cyan-orange` 默认 / `blue-red`，设置 → 预览画面）。不使用其它客户端的 3D 代码或模型。
- **手肘配对与膝盖**（6.17.3，`hands.js`）：`ARM_PAIRS` 列出手 → 肘（左 4-1 1-2 2-3 3-6，右 1-4 4-5 5-6 6-3），`armOk` 要求肘压单键时同侧手只按配对键；`REACH.K` 只有 3 / 6，`K` 一个肢体即“一次一个膝盖”。可用条件：头 `need > 4`，肚子 `need > 5 || peak > 5`，膝盖 `need > 3` 或 3 / 6 的长条且 `peak > 2`（`peak ≤ 3` 时加 `kneeLight`），肘另在 `seesaw`（两侧手–肘双押 0.1 秒内交替）时可用。`MOMENT` = 30 ms：组内起点相差不超过它（且不是同一键）算一个和弦，交给 V26 时音符对齐到和弦第一拍。`riders`：紧跟同键音符（0.25 秒内、单独一个）的保护套不参与搜索，沿用前一音符的肢体。
- **演出**（6.17.3，`hands-stage.js`）：面板贴图按 `ZOOM_TEX` 缩小绘制，键位状态提示区不被裁掉；`zoom` 由双指 / 滚轮控制。音乐不用 `<audio>`（MP3 跳转不准），`hands-view.js` 的 `decode` 解码成 AudioBuffer，`play()` 用 `AudioBufferSourceNode.start(at, 谱面时间)`，时钟取 `AudioContext.currentTime`。`downAt` 在抬起与落下重叠时取大并按时间混合位置（`mix`），同一位置短间隔不抬起，仍压着时换位置在 80 ms 内滑过去；`bodyAt` 对 `solveBody` 在 ±60 ms 内加权平均；腿只在用到膝盖时画，大腿、小腿长度固定。
- **小臂转向与模拟体力**（6.17.4）：`hands.js` 的 `ARM_PAIRS` 补上肘所在键的另一相邻键（左 3-2、6-3，右 6-5、3-6），`turn` 时不计“伸到对侧”，手在肘下方加 `handBelow`；肘按住时 `blockAhead` 统计之后同侧够不到的音符；头 / 膝盖 `headHold`、`kneeHold`、`slowRepeat`，肚子与膝盖同时 `kneeBelly`。`hands-stage.js`：`ease` 为最小加加速度曲线；`forearmDown` 让小臂指向手的位置，`forearmAt` 混合方向；`downAt` 在一个键先松开时用 `mix` 过渡；单点 35% 间隔后离开面板；`swivel` 取前后 60 ms 平均肘位置；`armPose` 混合方向而非端点；`effort()` 按 `MASS`（mokg）逐帧（60 fps）累加各段动能与势能的增加量，分片运行，`hands-view.js` 显示在“模拟体力”格。
- **保护套按条头判定**（6.17.5，`hands.js`）：`prepare` 的 30 ms 和弦合并不含保护套；肢体状态记下 `guard`，手从保护套 0.15 秒内滑到环上相邻键（`RING`）时不计急跨与赶手代价。`handFirst`：单独出现的长条交给肘、而同侧手空着时加价；`handBelow` 提到 5。
- **6.21.4** — 3D 演出：全屏（`hands-view.js` 的 `fullscreen`，不支持系统全屏时铺满页面）与视频导出（`hands-video.js`：`DCHandsStage.renderTo` 逐帧画到另一张画布，WebCodecs 编码，自带 MP4 封装，声音由 `soundtrack` 离线混合并扣除编码器延迟）。试玩：结算页与成绩图重做（`play-poster.js`，横竖两种排版），最后一个物量判定后可直接结算（`engine.settled`），歌曲库的难度上显示试玩成绩（`DCPlayResults.summary`；记录新增 `clear`）。
- **6.21.3**：Windows 客户端改为和安卓应用一样的外壳：压缩包不再附带网站代码，第一次打开时由 `desktop/start.html` 显示进度并从仓库下载到 exe 旁边的 `data/code`，中断后接着下载；代码副本不完整时会自动补齐。从 6.21.2 覆盖升级时沿用 `resources/site` 里相同的文件，用完即删。
- **6.21.2**：新增 Windows 客户端 `desktop/`（Electron），取代 `installer/` 的本地网站部署器：解压后直接打开，全部数据在 exe 旁边的 `data`，网站随客户端附带并以固定的 `app://studio/` 提供。`desktop/site.js` 负责选择代码副本、按 `files.json` 校验下载和回滚；`preload.js` 提供与安卓同名的 `DCUpdate` / `DCStorage`，`info().client === 'windows'` 时更新页、检查更新和存储明细改用 Windows 的说明，存储明细多一个“打开数据文件夹”。`tools/desktop-build.cjs` 打包，`tools/desktop-release.cjs` 把客户端记进 `android/history.json` 的 `desktop` 字段。`tests/desktop.cjs` 新增。
- **6.21.1**：界面切换不再闪出上一页：`motion.css` 去掉了 `#modal`、账号页和任务面板关闭时的淡出（`display` / `overlay` 的 `allow-discrete` 过渡），关闭的窗口淡出时浏览器会再画一帧旧画面；设置页里的键位测试、存储明细、运行记录改为直接在同一个窗口替换（`REPLACES`），不先关窗。声音重做：`settings-core.js` 新增 `answerSound`（正解音，默认适中 100%，`holdTails`）、`hitSound`（打击音，拍手 0%）、`uiConfirm` / `uiWarn` / `uiScene`（像素 / 牛铃 / 水滴，50%），`beatSound` 默认清脆 100% 并加 `everyBeat`；`soundRevision: 1` 把旧的未改动默认（适中 65%）迁移一次。`beat-sound.js` 的预卷改为第 −4…−1 拍（`COUNT_IN`），新增 `metronome(chart, {everyBeat, from})` 与 `answers(chart, {holdTails})`，排程提前量 0.15 s → 0.4 s（播放刚开始主线程繁忙时不再丢掉预卷的第一声）；编辑区（`transport.js`）、3D 演出（`hands-stage.js` 的 `channels`）、谱面试玩（`play-lab.js`）都分别排节拍音与正解音，输出到独立的音效增益，不随主音乐音量变化。`play-core.js` 新增 `onPress(lane)`（未按下 → 按下），试玩与键位测试据此发打击音。试玩的声音一步与网页设置双向同步（`sounds()` / `setSounds()`）。新文件 `js/core/ui-sounds.js`（`DCUiSounds`）：捕获阶段的点击监听区分场景切换与确认类按钮，MutationObserver 在警告类窗口出现时发声，并包装 `window.confirm`。设置 › 声音所有音量改为滑条，顶部是声音 × 场景的矩阵表（√ / ⚪ / 空白），界面音效折叠。`tests/batch62101.cjs` 新增；`beat40`、`app40`、`batch61713`、`play6100`、`settings40`、`batch6187` 按新默认、矩阵表与预卷更新；`app60`、`app602`、`app603`、`app604` 开始试玩前关闭节拍音（预卷让 120 BPM 的开场从 2 s 变为 2.3 s，这些用例的时刻按 2 s 写）。
- **6.21.0**（预发布，仅网页代码）：存储明细改为总量色条 + 分类卡片 + 按分组折叠的歌曲列表，去掉了需要横向滑动的表格。新增界面语言引擎 `js/core/lang.js`（`DCLang`）：界面按中文书写，其它说法是 `dist/lang/` 里的映射文件，显示时替换文本节点和 `title` / `placeholder` / `aria-label`，MutationObserver 处理之后出现或改动的文字，关闭时全部还原。先整句查表，否则按中文片段（再按句号、逗号拆句）查表，汉字覆盖不到 80% 的片段保持原样；`DCLang.SKIP` 列出不替换的区域（输入框、私信、话题、评论、名称、曲名、文档等）。`lang/en.js` 由脚本从站点脚本中提取的 4246 条界面文字整理而成，选择英文时才加载。主页左上角地球按钮切换语言。精神病模式改为在当前语言之上再叠一层映射（`lang/silly-zh.js`、`lang/silly-en.js`），因此同样跳过私信、话题圈和评论；新增点按表情、提示附言、偶尔地震等特效（`motion.css`，减少动态效果时不播放）。`tests/batch62100.cjs`、`silly690.cjs` 更新。
- **6.20.0**（紧急修复正式版，Android 客户端 6.20.0）：6.19.0 客户端启动即闪退。`MainActivity` 以字段创建 `IconBridge`（此时 Activity 尚未绑定 Context），而 6.19.0 的构造函数里调用了 `getSharedPreferences`，抛出 NullPointerException。改为首次使用时才打开 SharedPreferences，`set` / `current` / `applyPending` 与 `onStop` 中的调用都包在 try/catch 里，图标切换失败不影响应用。`tests/batch62000.cjs` 检查 `MainActivity` 中所有以字段创建的桥接类，构造函数不调用 Context。6.19.0 无法自行更新到这一版，需要手动下载安装包覆盖安装（数据保留）。
- **6.19.0**（正式版，含 Android 客户端 6.19.0）：字体（`app/fonts.js`，设置 → 外观 → 字体）：`--app-font` / `--app-mono` CSS 变量（`base.css`、`play.css`、`rec.css`、`settings.css`），画布的 `font` 设置器在选了字体时把字体名放在最前（等宽默认除外）；三款内置字体是二进制可选组件（`optional.js` 的 `binary` 部件，`DCOptional.bytes`，`tidy` 不删），上传的字体存 IndexedDB `dancecube-fonts`。字体文件 `optional/fonts/*.woff2`：Minecraft CJK Pixel 去掉 6 个与别的字共用字形的生僻字码位（晩㦳幐槩𠟰𧮀，改由系统字体显示），2 个兼容汉字（U+2F82C、U+2F8DB）指向其标准字的字形；衡水两款只有 408 个西文字形，补全角 ASCII（FF01–FF5E）、全角空格、。（由 ° 生成）、￥、￡，其余（全部汉字）由系统字体显示。排行榜每行显示玩家 ID（`UserID`），登录时点击打开玩家主页（`DCPublicData.render` 的 `openPlayer`）。战队成员行改为左：头像、名字、身份；右：最近活跃、加入时间、本月积分、总积分、战力值（`DCAccountTeam.row`、`day`）。应用图标随主题需要这一版客户端。
- **6.18.24**：Burn 23 级全谱确认（`burn-整曲` 改为全曲，1067 个音符）。3D 演出体力加静力项：躯干、头相对静止站姿多出的前倾力臂 × m·g × `STATIC = 0.6`，抬起的腿（脚离地）× `STATIC_LEG = 3`；确认打法仍比 6.18.21 的手序省力（36 678 / 41 574 moJ），Burn 体能见底，苹果铃声 / Minecraft 不见底。新增 7 个主题（`DCSettings.THEMES`、`base.css`、`pages.css` 主页动效）；`js/core/app-icon.js` 按主题生成图标（霓虹保持原图标），设标签页图标并调用 `DCIcon.set`；Android：`IconBridge`（`onStop` 时切换）、`tools/android-icons.cjs` 生成每主题的 adaptive / legacy 图标、`activity-alias`（`.Icon_<id>`，仅 neon 默认启用，`MainActivity` 不再带 LAUNCHER）和 `IconThemes.java`；需要新 APK 才生效。`motion.css`：View Transition 切主题、toast、悬停、账号列表依次出现、手机标签、`html.app-hidden` 暂停循环动画。账号页面包屑（`#accountOverview` 移入 `#accountSectionHead .account-crumbs`）。上次游玩在最近游玩之前，去掉昵称 / 称号 / 战队。`account-team.js`：战队卡片与成员列表，`GetTeamMemberList`（一次返回全部；`MemberType` 1 队长 2 副队长 4 精英 3 普通，`LvRatio` 战力值，`PointTotal` 总积分），三级排序存 `localStorage['dc-team-sort']`。用户指南改为 7 章 + 目录。
- **6.18.23**：修 6.18.22 的权重重名：`W.lock` 已被 6.17 的锁手权重占用（对象里后写的 `lock: 4` 生效），改名 `guardArm` / `guardFocus`（12），`batch61823` 检查权重不再重名。全身打法（`g.fullBody`，每组都带）新增：`W.kneeElbow = 8`（膝盖按着时，本侧手空闲、或另一侧手臂闲置 ≥ 0.4 s 时单键肘）、`W.kneeCrossHold = 6`（膝盖按着时手按对侧的条）、点条同键在膝盖下不算换手 / 不算散点同手；`g.sideArm`（同侧双押为两个保护套，或另一侧两键长条刚松开且 0.35 s 内无下一组）允许该侧手臂，`W.crossDouble = 8`；`W.elbowLift = 8`（手 + 肘之后 0.2 s 内肘单独换键）；`g.fourArms`（14→25 / 25→36 保护套 0.05 s 内、0.35 s 内接同侧双押）第二组必须双肘；`W.oneArm` 在全身打法谱 ×2；`kneeLight` 4 → 8；一肘压保护套前延只对非连续同一双押的双押；`hands-patterns` 在全身打法谱 ≥ 16 个连续散点里删掉 ≤ 4 键的滑；beam 全身打法谱 40。本机谱面：只有 Burn 变化（84 个音符），冲突 0，`--charts` 68 项全一致。
- **6.18.22**：`search` 里全身打法谱的“一肘压保护套”：同侧键对 P（12/23 左、45/56 右）在相隔 ≤ 2 组、≤ 0.35 s 的链里出现 ≥ 3 次时，从前一组（0.2 s 内）到后一组（0.2 s 内）：P 组 `lockArm = 手臂`，单点组 `focusAway = 手臂`，另一侧的 `armChord` 键对 `lockArm = 另一侧`；`stepCost` 不符合时加 `W.lock = 12`（原因“保护套由一侧手臂压住”“压保护套的手臂不接单点”），这些音符标 `locked`，不交给 V26。小臂横跨两侧（或同一手臂的手和肘分在两侧）接一长一短时加 `W.crossUneven = 20`。6.18.20 的 `armPair` 只保留同侧键对；`flatTop` / `pairRun` 的减价也用于 `lockArm`。`tools/hands-cases.cjs` 的正解可写 `4L/LE`（任一即可）。本机谱面对比：只有 Burn 变化（41 个音符），冲突 0。注意：Burn 1193–1330 附近代价非常接近（单个权重 ×0.5 / ×2 就会改变多处），本版取的是冲突为 0 且符合用户正解最多的取值。
- **6.18.21**：3D 演出 `begin = lead > 0 ? min(0, first − lead) : max(0, first − 1.5)`，`seek` 下限为 `begin`；窗口的进度条按 `(t − begin) / (duration − begin)` 映射，时钟为带符号的 `mm:ss`（同编辑页 `signedTime`）。准备阶段的预绘制改为只调用 `panel.paint` 画到纹理 `tg`，不再改 `clock` 调 `draw()`。账号页：`#accountBackText` 为“返回主页”，`#accountOverview` 文本“账号信息概览”，顶栏改为三列网格（中间居中）；切换按钮放大，`.account-switch > span:not(.account-face)` 的 `overflow: hidden` 曾裁掉头像外圈，`.account-switch-face` 改为 `overflow: visible`；`.account-frame` 底部 `max(16px, 安全区 + 8px)`。`reachable()` 只同步判断离线，`DCNet.reach` 在后台运行（之前 `await` 最多 5 秒，点加号像卡住）。手机底栏 `--tabs-gap: max(12px, safe-area-inset-bottom)` 计入 `--tabs-height`。
- **6.18.20**：全身打法：`search` 里 `fullBody = options.fullBody ?? (peak > 2 的组 ≥ 20%)`；`g.armPair`：全身打法谱里、非 `fastChords`、恰好两个音符且结束时间相差 ≤ 0.1 s、是某一侧手臂的键对（`armChord`），并且前后两组都在 `DENSE = 0.2` 秒内。这样的组允许肘，`stepCost` 在两只手各接一个键时加 `W.armPair = 4`（原因“多押谱双手分接同侧双押”）；小臂平压两键时不加“手空闲 +1”和“跨两侧 elbowReach×0.5”，平压上沿 1+4 时不加 `forearmHigh`。只放宽“前后任一侧”会改动用户确认的苹果铃声、Minecraft 整曲，所以要求两侧都密集；试过对“一条一点的小臂横压”加价，会让 Burn 349–354 出现无法同时按到，已去掉。本机谱面对比：只有 Burn 23 级变化（141 个音符），冲突 0，伸到对侧 156 → 97。新增用例 burn-1116、burn-1134、burn-1199（confirmed）与 burn-1244（pending：332 的 3 条 + 6 点、338 / 339 两个保护套仍不同）。
- **6.18.19**：账号页：`.account-bar` 贴顶（`margin: 0`，高 64px + 安全区），按钮为 `#accountBack`（总是 `hide()`）、`#accountOverview`（`onSection('overview')`，概览时 `.active`）、`#accountSwitch`（当前账号头像 `.account-switch-face`）；`#accountSectionHead > #accountTitle` 移入 `.account-content` 顶部，概览时隐藏。滑动问题的原因：6.18.17 给手机的 `.account-frame` 写了 `overflow: visible`，覆盖了手机上让它滚动的 `overflow-y: auto`。头像缓存：`DCAccountFaces.remember` 对头像和头像框分别读取，失败的一张保留旧图且不记为已检查；`cleanUser` 增加 `frame`（`HeadimgBoxPath` 地址），`face()` 在本机没有图片时用它。3D 演出：`create({ lead })` 给出从头播放的起点 `begin = first - lead`（窗口传 2 拍 = `120 / bpm` 秒）；`prepare(progress)` 依次做 `planOf`、`effort`（带进度，结果缓存，窗口的模拟体力复用）、`fatigueOf`/`powerOf`、正解音缓冲、`panel.prepare()`（`DCPreviewAssets.load` 后对每张图 `img.decode()`）和开头最多 12 个音符时刻的预绘制；窗口在完成前禁用播放并显示 `.hands-prep` 进度条。用例：苹果铃声专家 0 级、Minecraft 大师 0 级整曲（`apple-整曲`、`mc-整曲`，用户确认的 6.18.18 结果）。
- **6.18.18**：上次游玩：`R.lastSession(rows)`（GetLastPlay 从新到旧，同一 `MachineID`、间隔 ≤ 30 分钟）与 `R.lastPlayCard(session, items)`；`ReplyTextItem/GetAllList?machineId=&gold=` 是官方页面 `pages/replytext`（“玩家游戏参数详情”，APK 内无入口，由机台二维码打开）的唯一请求，需登录，返回 `{Title, Content, ContentText, ItemType, DisplayType, UrlType, Url1, Url2, NoValue, IsEnabled, SortID}`；`gold` 只是回显到“新增金币”（ItemType 10），为空时是服务器自己的数，不显示；ItemType 0 为广告，不显示；ItemType 8 点灯状态随 machineId 变化。`MachineID` 是 19 位整数，JS 解析会舍入（例如末尾 …570 → …500），舍入后服务器找不到机台，所以 `send()` 解析前用 `A.exactIds()` 把 `…ID / …Id` 字段里 16 位以上的整数改成字符串。最近游玩页打开时每 60 秒 GET 一次 GetLastPlay，有新记录则重画整页。
- **6.18.17**：私信列表不再逐个读取会话（用户要求）：`GetChatList` 只有 `UserID / UserName / HeadimgURL / UnReadCount`；APK 里私信相关接口为 `GetChatList`、`GetMessageListByOtherID`、`GetMessageInfo`、`GetMessageList`、`GetUnreadCount`、`SetRead`、`SendMessage`、`DeleteMessage(ByOtherID)`，`GetMessageList` 的 msgType 2 / 3 / 0 都返回空，没有不打开会话就能得到时间或内容的接口。去掉年份标签与预览队列（`yearOf` 一并删除）。账号顶栏：`#accountBack.account-home`（“概览 / 返回”），`#accountSwitch` 文字为“切换账号”，顶栏与 `.account-frame` 各为一张卡片（手机上内容不加框）。头像框：picker 原先 `inset: -16%`（132%）使真实头像框的环压在头像上，改为 163% 并在 `:has(frame)` 时头像 10% 圆角方形；私信小窗、资料页同。图片查看器改为窗口（`.image-view-window`：标题栏 / 舞台 / 信息），`data-zoom-image` 的元素（玩家头像 `portrait()`）点开即用查看器，`fit` 让小图铺满窗口。
- **6.18.16**：账号弹窗：`managing`（× 在“管理账号”后显示，重绘 `openPicker(true)` 时保留），打开时 `h.onPickerOpen` → `account.js` 的 `keepAllFaces()`：用当前登录逐个 `GetInfo?userId=` 读取已保存账号（`GetInfo` 不登录会 401），`DCAccountFaces.remember` 保存头像与头像框，`checked(id)` 记录检查时间，6 小时内不重复；`dc-account-faces` 事件让打开的弹窗重绘。登录页的同意勾选移到登录方式之前（`.login-agree-first`）。私信小窗：`frameOf(id)` 读对方 `HeadimgBoxPath`（按人缓存 promise，失败可重试），`.chat-face-box` 叠加 `.chat-face-frame`。图片查看器关闭按钮改为 SVG 叉、`place-items: center` 的圆形毛玻璃按钮。皮肤工坊：顶栏变矮（草稿名与状态一行，手机上三个按钮一行），手机上每个字段一行（键名 · 类型 / 说明在左，值在右）。
- **6.18.15**：分类：`custom`（其他自制谱）改为 `chartReply` 自制谱评论回复（回复+谱面+评论，排在 `chartComment` 前）；新增 `systemGift` 系统赠送（排在宝箱之后，所以“恭喜您获得…宝箱”仍是宝箱）与 `rankReward` 段位奖励。`ladder` 提到 `rankReward` 之前，天梯赛赛季结算（含“段位”“奖励”）仍归天梯赛；`rankReward` 在 `award` 之前，“第N期段位活动已结束…奖励已发放”归段位奖励。
- **6.18.14**：私信行第一行 `.chat-name`（昵称 + `.row-id` “ | ID”），预览不再占用 ID 的位置。按年份的标签 `.chat-years`：`GetChatList` 只有 `UserID / UserName / HeadimgURL / UnReadCount`，没有时间，于是对没有未读的会话逐个 `GetMessageListByOtherID pagesize=1`（并发 4，取代原先的按可见懒加载）；有未读的、或最后一条没有时间的，取上方最近一个已知年份（列表从新到旧，真实账号 120 个会话核对过严格有序），最上面为今年。年份用北京时间。`account-records` 的 `playRow` / `bestRow` 标题为 `.id-title`（曲名 + “ | MusicID”），曲名省略、ID 不缩。
- **6.18.13**：分类再按用户规则调整：`chest`（宝箱，排在 `award` 前）、`award` 改为 奖励 且（活动 或 满足+条件）、`coinDouble`、`coinGain`（组“旧版提醒”）、`star`（全民星）与 `ladder` 组成“排位赛”。一级行上下加分隔线。真实通知（只读）复核归类。
- **6.18.12**：系统通知分类按用户规则重排（`KINDS` 顺序即优先级，文本先 `trim` 以判断“开头”）：用户赠送排除以“系统”“舞立方基地”开头的；新增自制谱收益、自制谱审核、话题举报、话题评论（不含“谱面”）、自制谱评论（含“谱面”，用户未单列，归入自制谱组）；原“自制谱”关键词作为“其他自制谱”放到最后。`GROUPS`：奖励与赠送、自制谱、话题圈、天梯赛、战队、未分类。用本账号 2025 条真实通知（只读）核对过归类。
- **6.18.11**：系统通知两级：`GROUPS`（用户确认）为第一行，含多种的组在 `.notice-subkinds` 列出二级，选了二级才列通知，只含一种的直接列。每页 30（`DCAccountCore.PAGE_SIZE`，商店请求 `pagesize: 30` 已用真实接口确认，背包、列表、订单本地分页同此）。`expiry`：没有 `ExpireTime` / `EndTime` 字段（只在 `GetMyMusicForSelect` 里、`mergeSelection` 补进来的谱面）按永久。背包筛选：`SORT_WORDS` 按排序依据给出两种顺序的说法，“只看 / 先按 / 相同时再按”；机台显示是 `role="switch"` 的 `.machine-switch`。自制谱曲绘与标题图：`DCOfficialCovers.art(id, 'cover'|'title', url)` 存在官方曲绘缓存同一个库里（键 `custom:<id>:<kind>`，记下官方地址，换地址重下），`known()` 供卡片同步取用（详情未读到时也给已存的），`warm()` 启动时载入；`account.js` 的 `artwork()` 先用它，`bindCards` 里 `keepArt` 保存。个人信息：`masked()`，`#profilePhoneEye` 显示完整号码 3 秒（`GetInfo` 对本人返回完整的 `Phone`）。概览：`profileGroups` 的第一组带 `rows: [3, 3, 2]`，按行画成 `.metric-row`。
- **6.18.10**：新文件 `js/account/account-image.js`（`DCImageView`）：官方图片存储带 `Content-Disposition: attachment`，链接会直接下载，所以话题图片改为按钮，弹窗里以 blob 显示（存储允许跨域读取），下方是文件名、格式、真实大小与 `naturalWidth × naturalHeight`；指针事件做双指缩放与拖动（`touch-action: none`），滚轮与双击缩放，Esc / × 关闭。系统通知新增 `targetOf` 的 `reply`（`pages/home/repliesDetail?id=`，MessageType 4；`pages/mall/detail` 是 1），`KINDS` 增加 `topicLike`（含“赞”且链接到话题或回复）、`chartLike`（含“赞”且链接到自制谱），活动奖励加“恭喜您获得”；链接文字带编号。打开话题时 `topicStart` 先 `GetTopic`：是回复（`Lev` > 1）就打开 `RootID` 的话题并在上方显示 `.topic-focus`（那条回复和 `GetReplies` 它下面的回复），读不到时显示编号。话题与回复的时间下有灰色 `#TopicID`；回复的 `ReplyCount` > 0 时可展开楼中楼。私信预览最多三行、自动换行（`min-width: 0`）。二级分类的初稿 `GROUPS` / `groupOf`（未接到界面）。
- **6.18.9**：官方 App 的字符串表可按 `a2_0xaebd` 的轮转解开（只读文件，不运行其中代码）。系统通知：`GetUnreadCount` 三项是 `[私信, 系统通知, 战队申请]`；官方的通知数与列表里的未读不符，所以只显示有没有未读（标签上一个点）；“全部标为已读” = `POST SetRead?msgType=1`（私信是 2）。分类 `KINDS` 按顺序取第一个符合的（活动奖励：含“活动”和“奖励”或含“恭喜你获得”；用户赠送：赠送；评论和回复：评论；自制谱；天梯赛；战队；其余未分类），只统计已读取的通知，每页 50 条。通知的 `Url` 是官方 App 的页面：`pages/home/topicDetail?id=` 打开话题（`openTopic` → `my.topicStart`），`pages/mall/detail?type=2&id=` 打开自制谱详情（`musicDetail`）。私信：`GetChatList` 按最近联系排列但没有时间和内容；`GetMessageListByOtherID` 会把会话记为已读，所以列表只为屏幕上（`IntersectionObserver`）且没有未读的会话读 `pagesize=1` 当预览。发送 `POST SendMessage { ReceiverID, Content }`；官方私信页用 `textContent` 显示内容，所以默认发 `plain()` 纯文本，勾选后才发 HTML（真实测试：服务端原样保存 HTML）。话题圈：发布 `POST AddTopic { Content, UserFileIDs: [], ReplyForbidden, VideoList: [], TopicType }`（2 日常 3 攻略 4 成绩 5 招新），官方编辑器把表情写成 `src="static/emoji/…"`（`topicHtml`，回复也用）；`GetTopic` 对自己的话题也返回 `IsAuthor: false`，所以“我的”看 `UserID`。`editorView` 新增 `formats` / `max` / `send`。他人主页的最佳成绩改用 `bestRecords` + `bestRow`（每谱面一行，按达成时间倒序，有难度与达成时间），曲绘经 `coverInto`（`fillCovers` 拆出）补上。
- **6.18.8**：消息与社区按真实返回改写（`account-messages.js`）：`GetChatList` 每行是 `{ UserID, UserName, HeadimgURL, UnReadCount }`（没有最后一条内容），`GetMessageListByOtherID` 返回 `{ OtherUserInfo, MessageList }`，`SenderID` 不等于对方即自己发的；打开会话即在官方记为已读。`GetUnreadCount?onlyTotal=false` 返回数组 `[私信, 系统通知, …]`（`unreadOf`）。系统通知的关键词用 `<mark class="msg-key">`（先转义再标），点未读通知调 `GetMessageInfo?messageId=` 后重读列表核对 `IsRead`。话题圈默认 `topictype=2&ordertype=2`（`ordertype` 1 推荐 2 最新发布 3 最多点赞 4 最新回复，`sorttype=0` 降序）；内容经 `DCAccountFeedback.display`（与歌曲评论同一套白名单与官方表情），图片取 `PhotoList[].Thumbnail / Url`；`POST LikeTopic?topicId`（无取消）、`POST AddTopic { Content, ParentID, RefID, UserFileIDs: [] }`（回复某条回复时 `ParentID` 为该回复、`RefID` 为它的 `ParentID`）、`POST DeleteTopic?topicId`（仅 `IsAuthor` 或 `UserID` 为当前账号）。`DCAccountFeedback` 导出 `editorView`（新增 `note`）/ `bindEditor`。新文件 `js/account/account-faces.js`（`DCAccountFaces`）：IndexedDB `dancecube-faces` 按账号 ID 存头像与头像框的图片（官方图片域允许跨域读取），地址不变不重下；`account-page.js` 的 `face()` 先用它，大头像外加 `.account-face-frame`；读到 GetInfo 时更新，移除账号时删除。
- **6.18.7**：编辑页工具里的 `#handsBtn` / `#playLabBtn` 隐藏（玩法分析、谱面试玩都从选难度的窗口进入，代码仍点这两个按钮）。网页设置：`GROUPS` 第 4 项为隐藏组标记，`editor` / `preview` 只在编辑页的“编辑区设置”（`scope: 'editor'`）里出现，网页设置里是 `editorlink` 说明页；“声音”单列一组（主音量 + 应用场景卡片 `.sound-map`，节拍音、正解音、试玩声音分别在哪里听到、在哪里设置）；“可选组件”单列一页（`DCOptional.panel`：大小与版本来自 files.json，不论是否下载；下载、全部下载、删除、全部删除）。设置页的光标、可选组件改为第一次显示时才填（`lazy`）。主音量也作用于 3D 演出（`hands-stage.js` 的 `volume` 经一个 GainNode）。玩法分析成为可选组件 `hands`（`js/chart/` 下七个文件，由 `tools/manifest.cjs` 的 `OPTIONAL` 标 `optional`；`DCOptional.worker('hands')` 用每个文件一个 blob 的启动脚本 `importScripts` 起后台计算，`hands-worker.js` 在已有 `DCHands` 时不再 `importScripts`）。官方账号新增“消息与社区”（`js/account/account-messages.js`，`DCAccountMessages`）：系统通知 `GetMessageList?msgType=1`、私信 `GetChatList` / `GetMessageListByOtherID`、话题圈 `GetTopicList`（`topictype` 1 公告 2 日常 3 攻略 4 成绩 5 招新，`ordertype` 1 推荐 4 最新回复）/ `GetTopic` / `GetReplies`，未读角标 `GetUnreadCount`（5 分钟一次）；只读，不调用 SetRead、SendMessage、Like、Vote、Delete。键位测试：`DCPlayLab.open({ mode: 'keytest' })`（`window.DCKeyTest`）只显示判定区与热键、键位状态提示区、键位测试三项，没有“开始试玩”；谱面试玩隐藏这三项，导航末尾 `#playKeyLink` 跳到键位测试。皮肤工坊重排：顶部草稿名与“有未应用的修改”（`markEdited`）、导入 / 导出与下载（下拉）/ 应用；文件 · 编辑 · 贴图与颜色三栏，窄屏（≤ 760 px）用 `[data-skin-view]` 一次显示一栏。手机：`viewport` 禁止缩放、`touch-action: pan-x pan-y`、拦截 iOS 的 `gesturestart`；`phone.css` 末尾去掉横向滑动（标签行换行、文档表格固定布局、试玩判定区表格按轨道成卡片、线条样式两行）。卡顿：有窗口打开时主页动画暂停，手机弹窗背景不再模糊，长文档段落 `content-visibility: auto`。
- **6.18.6**：内置歌曲第 2 版机制：`BUILTIN_SONGS` 的 `revision` / `fingerprint` / `previous`（`builtinFingerprint`：标题、艺术家，每个难度的文件名、名称、谱师、等级、档位、BPM、Offset、音频与背景文件名、变速、音符，去掉 id 后的 cyrb53）；启动时 `builtinUpgrade`：与旧版指纹一致的副本在同一分组导入新版后删除（`deleteSongsNow`，从删除窗口里拆出），不一致则另加新版，已删除的不推送；`dc-studio-builtin-rev` 记录。TAPE ERROR - 41 第 2 版：大师 0 级（`dc_studio_v2` tier 3 / level 0），曲绘 `可显示区域.jpg`。替换歌曲背景改为窗口（`app/background-dialog.js`）：`paintPreview(el, picture)` 与实时预览同一绘制，`backgroundRect` 限制缩放 ≥ 1 与偏移，保存为 700 × 808 JPEG ≤ 250 KB；`js/core/cover-format.js` 官方曲绘格式（铺满层 12.5 px 三次盒式模糊近似高斯，完整层逐级减半缩小 / 放大后锐化，JPEG 二分质量）。
- **6.18.5**：手序 1.4.0。`markArcs` 结束时给不起引导作用的短滑键（< 5 键，前后 1 秒内没有 ≥ 5 键或同长同向的滑键）标 `arcWeak`：不罚“打断滑键”，滑键的手照常计其他代价（不再 `continue`）；双押海（连续 3 组以上双押、间隔 ≤ `SLIDE_GAP`）里全由双押构成、跨两侧的滑键整条去掉。散点：跑段第二个音符紧接双押、间隔 ≥ 0.14 s、同手同侧相邻一步，不罚 `W.scatter`。`pairSlide` 列入 `led`。用例新增 18727-821、18727-905、3802-17（全曲）。平板：玩法分析窗口加宽到 1280 px，≥ 900 px 时 `.hands-layout` 两栏，3D 演出 sticky 在左（`.modal-content.hands-modal` 取消自身滚动）。
- **6.18.4**：手序：`handsOnly`（谱里没有 `peak > 2` 的时刻、且高速双押里有 14 / 36 以外的对时，`splitOk` 一律为假，`hardChords` 里用肘再加 `W.handsChart`；`options.multi` 让截取的片段声明整谱是多押谱）；`markJackPairs`（`g.jackPair` a / b，`W.jackSplit` 14，列为 `led`）。演出：`planOf` 每 20 ms 预先算让位（两前臂距离、哪只手越过、空手抬起量），±0.25 s 提前、再模糊，`armsAt` / `limbsAt` 只插值；让位量加进疲劳的负荷；长条按与下一键的距离提前松手（最多 0.12 s）。账号：`dc-studio-renew-here` 按账号记“唯一刷新设备”，未勾选时不自动刷新（含 401 后的重试）；删除账号确认框去掉多余的 translate，居中。
- **6.18.3**：Token 刷新跨标签页排队（`account.js` 的 `oneAtATime`：Web Locks `dc-studio-token-renew`，没有时用 localStorage 里 20 秒的标记）；刷新前 `vault.reload()`，别的页面已刷新就直接用（手动时记“另一个页面刚刚已刷新”）；被拒后再读一次，已保存的刷新令牌换了就不删除；被拒提示说明可能已在别处登录或刷新（每个账号只有最新的刷新令牌有效）。实测：12-22 发出的刷新令牌 36 小时后仍被接受，12-24 的在别处刷新后被拒（`invalid_grant`），所以 `refreshTokenExpriesIn` 仍按分钟。
- **6.18.2**：表情改由疲劳决定（`hands-stage.js` 的 `fatigueOf`，临界功率模型：`FATIGUE = { cp: 260, reserve: 4000, tau: 12 }`，高于 cp 时储备按超出部分减少，低于时按 (1 − P/cp)/tau 指数恢复；`effortLevel` = 疲劳与近 1.5 秒负荷（最多 0.45）合成），徽章显示体能条，`mood(t)` 带 `reserve`。正解用例加 5809 combo 148–157（50 条）。
- **6.18.1**：`hands-patterns.js` 的 `markRunEnd`（`g.runEnd`：长条下等间隔连打 ≥ 3 个、长条在最后一点前结束、不回到长条原键），`hands.js` 加 `W.runEnd`（8），并把这些音符列为 `led`（由本站搜索决定，不交给 V26）；歌曲库难度按钮用 `chartLabel` 去掉歌名、文字在按钮内换行。
- **6.18.0**：手序（`hands.js`）：状态带 `crossFrom` / `crossN`（左手在右手右侧 0.75 个键位以上的连续按键数，进 `signature`），`W.crossed × (1 + min(1, (crossN − 2) / 6))`；交叉中回位且距上一组 < 0.3 秒加 `W.uncross × (1 − gap / 0.3)`（两手各滑一个相邻键除外）；`hands-config` 1.3.0。`hands-stage.js`：腿用 `COLORS.L / R`；`face(t)` 表情徽章与 `mood(t)`（功率 ÷ 刻度，0.6 秒平均，再取 0.65 次方）；`armsAt` 让位（`yieldAt` 用两手的前臂近似在 ±0.15 秒内取最近距离，`turnElbow` 绕肩–手轴转肘，抬肘先向外）；`makeWay` 没按键的手越过另一前臂时抬高；`handAt` 惯性（快速大位移后 0.35 秒内无下一音符）；`solveBody` 髋部跟随双手（托举）；`effort` 手臂按肩膀参照系算功，肩膀带动部分记入腿（`CARRY` 0.5）。
- **6.17.15**：手序正解用例 `hands-cases/`（`tools/hands-cases.cjs`，`tests/handscases.cjs`）。手序：平行滑的下一组双押不并成和弦（`slideOn`）；高速双押段 `splitOk`（5 个以上才 `fastChords`，否则 `hardChords` 硬抗）；`markTriplet`（`W.triplet`）；`W.forearmTap`（手空着时肘不顺势压单点）；`W.lockInertia`（按 `g.lockDepth` 加重锁手同手）；三组紧挨着的平行双押滑；平行滑里本侧跳两行也算 `glide`。
- **6.17.14**：手序代码拆成三层：`js/chart/hands-config.js`（`DCHandsConfig`：键位、阈值、默认权重 `W`，`weights(over)` 按次覆盖，`analyze(chart, { weights })`）、`js/chart/hands-patterns.js`（`DCHandsPatterns`：`markArcs` `markScatter` `markOrient` `markLock` `markPairSlide` `markRhythm`，`mark` 依次运行）、`js/chart/hands.js`（准备、束搜索、输出）。worker 与测试按 config → patterns → hands 的顺序加载；拆分前后各谱面结果逐个相同。新规则：`GUARD_LOOK` 0.11 秒（0.2 秒内仍可随时离手，0.11 秒以上算短条参与锁手）、`pairSlide`（平行双押滑）、散点同手代价只在同一段内、锁手长条不当滑键。自动写谱：`optional/autochart/hands-writer.js`（`DCHandsWriter.assign` 按配置模板写轨道，`review` 给小节打分），`charting.js` 在 `options.writer === 'hands'` 时用它；`app/generator.js` 的 `reviewPlan` 交给 hands-worker 复核，坏小节用 `options.attempts` 重写，最多三轮，每小节保留最好的一次。可选组件 `autochart` 现为两个文件。
- **6.17.13**：手序（`hands.js`）：`markSlides` 另标 `g.orient`（上一次同侧竖向双押的组号，1.5 秒内）和 `g.lockPrev`（锁手：前一个单独长条组，0.65 秒内、中间最多一个单点，连续 4 个以上才保留）；`g.follow`（散点里 ≥ 2 个保护套和 ≥ 2 个单点、两者各在一侧）。滑键链头前 `FAST` 内同键有音符时去掉链头；`arcPrevKey` / `arcPrevT` 记前一条 0.35 秒内结束的滑键。权重：`slideCd` 3（循环滑同一肢体再起手）、`lock` 4（锁手同手连按）、`orient` 3（双押方向反了）、`scatter` 6；`away(l)` 时免 `slideHand`（反手滑）；`W.swap` 在交互后不计；前臂横压两键而同侧手空着加 1；`extend`（肘加压相邻键）在散点里加 `scatter`；前臂刚松开长条滑到相邻键时赶手代价最多 1.5。`decisions` 带 `led`（`orient` / `lockPrev`），合并时整段交给本站。演出（`hands-stage.js`）：手抬起高度按与下一次按键的间隔缩放（`room`）；`answer`（`{ prefs: settings.beatSound, record }`，`app/labs.js` 传入）用 `DCBeatSound.Player` 在歌曲时钟上发正解音；`powerChart` 画右上功率曲线（`spent.cum` 每 0.1 秒差分、0.5 秒平滑）。REC 实验室改为可选组件：`dist/optional/rec/`（`rec-core.js` 留在 `js/rec/`，编辑页要数红框）；`DCOptional` 的部件可有多个文件（`paths` 依次运行，`worker` 只保存），`DCOptional.code(path)` 取文本，`rec-lab.js` 的 `workerOf` 用它拼成 blob worker（`DC_REC_BUNDLED`）；`tools/version.cjs` 也改 `dist/optional/` 的 `?v=`。界面：格式转换长文件名换行；皮肤工坊按钮分组、文件列表带类型标签、字段一行三列。
- **6.17.12**：手序：`markSlides`（`prepare` 末尾和标出 `fastChords` 之后各跑一次）标 `arc` / `arcFrom` / `arcHand` / `arcLen` / `arcSecond` / `arcUntil`（滑键，只认向下或平着；高速双押段只认整组平移）、`scatter`（散点，6 个以上、间隔 < `FAST`）、`rhythm`（规律块，间隔 0.15–0.6 秒且均匀、块长相同 ≥ 2）；权重 `slide` 0.2、`slideBreak` 3（任何其他肢体接走滑键下一键）、`slideHand` 2.5、`slideFar` 1.5（短滑在对侧起手且另一只手不在那边）、`scatter` 4、`rhythm` 4；规律段伸到对侧的代价减半；滑键双押不判 `crossed`；`combined` 里一组只要有一个音符归我们，整组都归我们；规律段的保护套不做 rider。三个以上同时的保护套按 `SWEEP`（40 ms）拆成平行滑（`sweep`），离开平行滑终点 0.2 秒内的手不算急跨 / `tooFast`。小臂横压两侧（3+6、1+4）加半个 `elbowReach`。长条可提前 `min(0.1, 0.4 × 长度)` 秒松手。演出：`slideTo` 的手贴着面板滑，`bounce`（规律地来回打两个相邻键）抬得低；单肘接本侧下方两键时身体倾斜（`LEAN_HIP` / `LEAN_CHEST`），双肘同时按下时下蹲（`SQUAT`）。默认配色改为 `blue-gold`（存着的 `cyan-orange` 变成它）；`handsOutline`（默认开）把音符 id → 肢体颜色传给 `panel.paint`，`classicFrame` 在光标外圈描边。
- **6.17.11**：手序：`elbowReach`（6）叠加在肘对侧下角的 `W.cross` 上；手在比同侧静止肘更低一排的键上一律加 `handBelow`；`crossed` 提到 8；`peak` 里保护套和 `blur` 单点只算各自的时刻；后备分配里身体 / 头仍要 `peak` > 5 / > 4。演出：手与同侧肘相邻按键时触点向肘一侧偏 `PAIR_SHIFT`（3 cm），`paired` 时两次按键之间抬高到 0.1，肘按住时空闲的手抬到 0.07。
- **6.17.10**：手序：`CHORD_FAST`（0.125 秒）：连续 4 个以上的双押也算 `fastChords`；`oneArm`：`fastChords` 里的双押不是同一条手臂的手 + 肘时加价；肘“刚按过仍在”的判断也用于 `fastChords`。`riders`：保护套与前一个同键音符之间有别的音符、处在快速纵连里（前后 0.2 秒内同键）或 0.15 秒内有下一个音符时，不再由同一只手再点；`combined` 把这种快速段整段交给本站（V26 把保护套当长条）。`jack` 提到 2。`g.anchor` 要 6 个以上双押。界面：应用设置分五组（外观 / 编辑与预览 / 游玩与判定 / 存储与数据 / 更新与诊断），新页 `stage`、`keytest`、`storage`、`tasklog`，`data-settings-launch` 先 `commit` 再打开工具；工具页只剩 REC、皮肤、格式转换，试玩只在歌曲库；制谱须知移到关于（`renderSettings(box, { full: true })`）；主页 `#homeUpdateBtn` 只在 `.has-update` 时显示。
- **6.17.9**：`topTwist`：肘 1 + 同侧手 4、肘 4 + 同侧手 1 加价（`fastChords` 里不加）；`g.shape`：同侧两键的双押，前后 0.6 秒内有包含这两个键的三押以上和弦时允许用肘（苹果铃声 1:43 为左手 1 + 左肘 2 一以贯之）。`g.anchor`：0.5 秒内相连、至少 4 个都含同一键、另一键有 3 种以上的双押，固定键给它那一侧的手（`W.anchor`），这些音符由本站分配。
- **6.17.8**：`BLUR`（0.045 秒）：连续 3 个以上、彼此不到 `BLUR` 的单点标为 `blur`，不并入 30–40 ms 的和弦；这些组里 `tooFast` 不计、肘加 `blurElbow`（双手硬抗，5809 combo 67 / 1319 为左手 3、右手 6）。
- **6.17.7**：`tooFast`：同一肢体最近两次间隔都在 `FAST`（0.1 秒）以内才算过快；三组以上、多数为双押的高速段（`fastChords`）里改为 0.25 秒内不按第三下，并允许肘、加 `pairFast`；`MOMENT` 为 0.04。`ARM_PAIRS` 去掉左手 3 / 左肘 6、右手 6 / 右肘 3（肘在对侧、同侧手在另一侧会像骨折），单独的左肘 6、右肘 3 仍可用；`lieDown`：手按住的键与同侧肘配对时，肘按下减价。演出：两手 0.5 秒内轮流按同一键时各自偏向自己一侧 3.5 cm（`shift`）；`effort()` 记下每 0.1 秒的累计能量，左上角画体力条。商店：`loadShopPackage.last` 记下新加入的歌曲，`onLoaded` 打开歌曲库并用 `DCPages.pick` 选中它（弹出难度）。
- **6.17.6**：`combined` 里本站负责的长条按住期间及松开后 0.3 秒内开始的音符也由本站分配（V26 看不到这些长条，会让正按着长条的手去接别的键）；`swap`：刚松开 0.6 秒内的键由别的肢体按时加价；肘落在同侧手仍按着的更低一排键之上时也算 `handBelow`。演出：`NORMAL` 原先与面板不垂直（`[0, −sin, −cos]`），“沿面板方向”的计算偏出面板，肘按住 2 / 5 时手落不到 1 / 4 上，改为 `[0, sin, −cos]`；手在两次肘按之间要按小臂够不到的键时，小臂抬起而不是一直压着（`blockedBy`）。
- **TXT 同键假键**（6.17.4，`formats.js` `parseTXT`）：官方文件会把两个假键叠在同一键（如 5867 的 `44-203-203`），起止相同的一行允许键重复，真实音符仍报“轨道重复”。
- **保护套**（`hands.js` `prepare`）：短于 0.2 秒（1 个物量）的长条 `te` 记为起点、`hold` 为假，在难点理由里写“保护套”；交给 V26 时也去掉尾拍。
- **手机弹窗**：`css/phone.css` 里的 `dialog:not(.key-test)` 四周留 10 px、圆角、高度随内容；键位测试仍铺满全屏。
- **手臂约束**（`hands.js` `armOk`）：肘压一个键时同侧手只能在相邻键，压两个键时同侧手不能按；身体与头在同时按下 4 键以上可用，4 键时代价 ×1.6；肘压上方键（1 / 4）加 `forearmHigh`。合并结果时，与肘、身体、头同时按着的双手音符也用本站结果（V26 不知道前臂在哪）。
- **难度标签**：`chartTraits(c)`（`app/storage.js`）给出含多押（某一刻按着的键超过 2 个，`DCShow.hasMultiPress`）、含假键、含变速（有 `scroll` ≠ 1）；摘要里保存为 `traits`，6.17.0 以前保存的摘要只知道假键，打开过一次后补全。
- **BPMList 与变速**：侧栏不再列 BPMList；`#bpmListBtn` 与 `#timingBtn` 分别打开 `timingModal('bpm')` / `timingModal('effect')`。
- **致谢**：原 LEGAL.md 的“灵感与参考作品”移到 THANKS.md（关于页第一格、菜单“致谢”、主页“关于”小字）。文档之间的链接（`DOC_TITLES`）在文档窗口里打开。
- **全连率**：官方 `ComboPercent` 只算官谱（`OwnerType` 1，经典与秀谱），并截断到两位小数。实测一个账号：官谱 461 / 1211 = 38.0677%，官方 3806；全部 2119 条为 29.35%。`bestStats` 增加 `official`、`custom` 两组，概览显示“全连成绩 · 官谱”等。
- **内置歌曲**（`app/builtin.js`）：`BUILTIN_SONGS` 列出谱包（`assets/default.mcz`、`assets/builtin/tape-error-41.zip`）与识别用的谱面文件名（`marker`）。带 `since` 的歌曲在启动时加入一次（`localStorage` `dc-studio-builtin` 记已加入；测试默认为 `*`，`DC_TEST_BUILTIN` 测真实行为）；设置“备份与恢复”里的 `#builtinCenter` 恢复缺少的歌曲，走 `handleImports`。tape-error-41.zip 由维护者的 MCZ 经 `C.fromMC` → `C.toMC` 转成本站 ZIP，读回后音符、BPM 段、SV 与 Offset 完全一致。
- 合并同一首歌的难度标为实验室；更推荐把不同版本作为几首歌保留。

## 验证与发布

`npm install` 后运行 `npm test`，范围与限制见 docs/testing.md。模拟的 DOM 与音频时钟可以证明调度与写入保护，不能测量实际扬声器延迟、真实屏幕 FPS、官方服务可用性或机台判定。

发布：改动合并后运行 `node tools/version.cjs 新版本号`，它修改根目录 VERSION，并同步 index.html、全部 `?v=` 缓存标记与 package.json。安卓 build.gradle 与安装器 setup.nsi 直接读取 VERSION。推送到 main 后客户端即可检测到更新。APK 与 EXE 需要单独构建，签名密钥不进仓库。真实 Windows、Malody、舞立方机台与账号写入须单独验收。


## REC 本地视频转换

rec-video-meta.js 以 File 切片解析 MP4 moov / vide mdhd / stts，moov 上限 32 MB；提取帧率、帧数、时长与 VFR 提示，失败时尝试呈现时间估计，可覆盖为 10～120 FPS。顺序处理在 seeked 解码就绪后立即取图，避开不可见视频绘制回调的节流；源帧内四分之一位置避开浮点边界，名义时间额外减 8 分并封顶 85 分。浏览器 seek 与 VFR 不保证精确源帧。

rec-core.js 保留几何、模板、分轨跟踪与到线回归；rec-robust.js 增加全片平均背景、蓝色／暖色／中性径向轮廓、残影稳定位置、长条推断、十音符流速均值与节奏先验。允许两帧有效运动证据，仍要求向外位移与到线覆盖。连续主体后同轨蓝色头可推断为尾，头尾封顶 59 分待审。rec-worker.js 串行扫描 RPC，coarse 返回识别当帧的 48px 截图；每类保留最佳六个临时候选，避免再次 seek 时图像错位。

rec-lab.js 保留独立模板 bank，以类型／轨道／源帧去重，每类最多四个；换视频、关闭或显式移除才清理，重匹配与切换时刻不清空。默认参考和全部确认样本共同参与，适配颜色／明暗，保留参考透明掩膜与形状。只保留平均背景、当前帧、轨迹短历史和有限截图，不缓存整段帧。

模板后用宽速度范围寻找十个有效头部，中位数 / MAD 排除离群值，平均 1/速度得到归一化运动时间；等效流速=3/均值。最终以此作先验。BPMList 使用音频秒数节点，从人工确认 firstAudio 重起 beat 0，Offset=-firstAudio×1000；首视频头部为 0 拍，一源帧内跨轨头部合押。

applyRhythm 在 min(55ms,1.5/FPS) 内优先考虑 1/2、1/4、1/8；少见分拍加先验代价，密集或 BPM<90 放宽 1/16。保留 rawVideoTime/rawBeat/rawEnd/snapDivision/snapErrorMs，可恢复原始时刻；同轨同拍候选合并且降分。chart.rec 还保留 FPS 元信息、测速十样本、模板类型、几何、解码数、时间模式与拒绝／未配尾／推断长条计数。

仅完成识别后才事务写入歌曲与新难度；原难度和音频不覆盖。视频不进入会话或导出。MC 的 chart/note extra.dc_rec 保留证据，TXT 不包含。置信度<60 且未复核时 finalize 拒绝去标；校准支持撤销。

rec501.cjs、rec501-video.cjs、rec50.cjs、rec50-vision.cjs 和 app50.cjs 覆盖新增和原有行为。另以 Kerberos 实拍全片作离线回归、实拍短片段作网页端到端检查。未逐音符标注真值，输出数量不能充当准确率／召回率。媒体和中间结果不进源码或部署。

## 谱面试玩实验室

`DCPlayLab.open(hooks)` 从歌曲库取只读经典难度快照；`media(songId, chart)` 按各歌曲 assetPrefix 与谱面相对目录查找音频 / 曲绘。选择阶段本地解码音频以获取准确时长，开始阶段复用 AudioBuffer，预热当前皮肤与判定贴图并建立可视索引。资源不上传，不添加新的 IndexedDB / localStorage 字段。

`DCPlayCore.prepare` 使用 core 的 BPMList / audioBeat / offset 映射音符音乐秒数。全曲覆盖音频及实际谱面；练习区间采用半开区间，长条先取交集，物量为 1 + floor(交集秒数 / .2 + 数值容差)，假键为零。maxScore 限制为可安全精确表示的整数。Engine 持有独立判定状态，禁止写回源 chart。

单点上界严格小于：默认 [40,60,80,100]、专业 [20,20,40,60]，前两档均 Perfect / 100，Great / 86、Good / 50、Miss / 0。专业的重复 20 表示外档为空；自定义必须为 1～99 的四个严格递增整数。触发只消耗同轨最早的未判定真实单点，±100ms 之外不影响；未操作到线 +100ms 固定过期。浮点比较仅使用小于微秒级的容差处理整数毫秒边界。

长条覆盖累计窗口为 [head − .1, tail + .1]，练习时不越过区间开始；以原长条持续秒数为分母；仅在有效新按下激活后，对累计时长加一次 .2 秒，可超过 100%。超过 .8 为 Perfect、[.6,.8] Great、[.05,.6) Good，其余 Miss。排序的头 / 尾队列只增量激活在场长条；按最后时间与窗口交集积分。Inputs 将每个物理键 / pointerId 当作独立 owner，同轨 pressed 为 owner 的并集。新进入优先绑定同轨最早的可判定单点或长条，持续按住不自动绑定后续长条；松手时比例超过 .8 立即完成并移除，释放一个 owner 不终止其他输入，键盘 repeat 不触发纵连。

假键不进入计分队列：`advance()` 到时生成 `auto:true`、0 物量的 Perfect，只用于显示，不进 rows、stats 与 Combo。`Engine.potential()` 返回 `(maxScore − 已失分数) / maxScore`，界面向下取整到两位小数，任何失分都会看得见；长条的失分在结算时才计入。

点击与滑动使用两套区域：`pads` 用于按下，`slidePads` 用于移动，由 `traceInput` 沿手指路径逐段判断，手指仍在当前轨任一区域内时不换轨。

键位几何沿用经典六轨方向，pointy 六边形 hit-test 和线段穿入检测支持快速滑动；每轨距离 / 大小独立，整体缩放保证可见。渲染沿用 DCPreview 的皮肤几何、贴图与 scroll 积分，判定始终基于音频时间，SV 不改变计分时刻。过线未按单点保留至 +100ms；已过线的未按长条头固定在判定点，100ms 后透明度 .5，按回为 1。皮肤有对应判定帧时绘制，文字始终显示真实判定作为回退。

静态曲绘与判定框在尺寸改变时缓存为底图，默认皮肤绘制不执行无效的 0° / 100% Canvas 滤镜。试玩时暂时移出网页背景 iframe、暂停背景视频，返回时恢复；背景设置不改写。独立 requestAnimationFrame 循环无 targetFps 限制；试玩期间编辑器主绘制循环跳过工作，快捷键不传入编辑器。Web Audio 时钟驱动时间，输入校准同时作用于 Engine 的输入与推进，避免负校准产生逆时序。只停止自己的 source / gain，不 suspend 共享 AudioContext。暂停、blur、visibility / 音频中断 / fullscreen 退出均停止 source 并释放 owner；继续延后一秒启动新 source，不重计暂停间隙。取消、异常与退出移除监听、RAF、图像、下载 URL 和 inert，结果图 / CSV 由用户主动下载。

结果按完成顺序累计分数与物量 Combo，长条可在松手满足 Perfect 时提前完成，否则尾后 100ms 结算。PNG 含聚合统计，CSV 含全部音符判定，play-results.js 按需绘制全部音符的双纵轴 Canvas 柱状图，支持缩放、平移和点选；不生成逐音符表格 DOM。两档 Perfect 数量仅统计单点；聚合 Perfect 同时包含长条。试玩设置只在模块内存记忆至刷新，分数不持久化、不发送官方请求，导出原生谱包不包含试玩状态。

验证入口：`tests/play60.cjs`（纯逻辑）、`tests/app60.cjs`（全应用 DOM / Canvas / AudioContext fixture）。后者依赖与 app50 相同。边界与真实设备验收范围见 docs/testing.md；模拟时间参数不能证明真实触控、显示或声卡的端到端延迟。

## 统一流速与网站背景

DCPreview.flight(speed) 是 1～12 流速的统一入口，返回 3 / speed 秒，motionRate 为其倒数；出现时的孵化也计入飞行时长。经典预览 / 试玩的可视索引与渲染、DCShowPreview 的外圈 / 内圈 / 滑条索引都共享此入口。BPMList、Effect scrollIntegral 与音乐判定时间独立，SV 下的实际飞行时长由积分决定。REC 的等效流速也按 3 / 测量时间显示，不改识别所得运动时间。previewSpeedModel 标记为 flight-3；flight-2.5 会话保持原数值，重复保存不二次换算；更旧格式仍走原历史迁移路径。

全局键位开关分别控制大小 / 距离，逐轨字段禁用且同步；点击区允许重叠，`hitPad` 取几何中心最近的轨道；滑动区可向圆心拉长（`stretch`，六边形与尖点的凸包），用分离轴检测防重叠；统一视口缩放不改变判定形状比例。按键反馈是独立的 CSS 图层，默认不透明度为零，不影响 hitFx。play-results.js 计算 D～SSS、非空 AP / FC，并生成早按蓝色、晚按品红、长条失分灰色柱形。CSV 同时保留原始 held、bonus、effectiveHeld。

web-settings.js 直接用 DCSettings.effectiveURL 加载用户填写的外部背景，不在源码或部署中携带背景网页副本。保留 iframe sandbox 和 no-referrer；HTTPS 混合内容升级逻辑不变。远端不可用时允许关闭或替换，不承诺离线背景。

网页背景由 `watchWallpaper` 监视，`#webBackground` 的 `data-state` 为 loading / ready / failed，媒体下方始终有一层主题纯色。跨域网页无法得知内部是否真正渲染成功，只能判断地址能否连接。

## 作者

JiangQiYan 使用 OpenAI ChatGPT / GPT 完成 6.1.0 及以前的代码。6.2.0 起由 Claude（Anthropic）完成，主要有：界面重做与 app.js / 样式拆分、自动写谱引擎与对线（6.2～6.5）；手机制谱页、多账号与机台扫码（6.3）；安卓自更新、歌曲分组、本地光标（6.4～6.5）；内置光标、最佳成绩筛选、成绩截图、头像（6.6）；评分与评论、内置配方模板、试玩设置与键位测试（6.7）；收藏与购买、更新与版本页（6.8）；精神病模式（6.9）；试玩设置、浏览模式与只写改动的保存（6.10）；存储结构重整与存储明细（6.11）；主页、歌曲库页与启动链（6.12）；任务终端、歌曲库重做、格式转换与 Token 记录（6.13）。

## 更新与版本

`android/history.json` 列出可以重新安装的版本：`version`、`date`、`ref`（git 标签）、`client`（客户端是否有变更）、`minApp`（这一版代码需要的最低 versionCode）和 `app`（该版本的安装包）。只有客户端本体（android/）有变更时才发布新 APK：`node tools/android-release.cjs <tag> <apk>` 同时写 release.json 和 history.json，minApp 设为新应用；只改代码的版本用 `node tools/android-release.cjs --code <tag>`，先推送标签，不发 APK，沿用上一版的 app 和 minApp，已安装的应用直接从 GitHub 拉取代码。应用读取同一份文件清单里的 VERSION、release.json 和 history.json，逐个校验哈希；网页按 minApp 决定能否只更新代码。回滚时 `SiteInstaller.update(progress, tag)` 按标签取文件清单，标签必须出现在上次检查的 history 里。

预发布：`node tools/android-release.cjs --pre <tag> <apk>`（或 `--pre --code <tag>`），GitHub release 用 `--prerelease`。不改 release.json，history 条目带 `"prerelease": true`。history 的第一条是预发布时，自动检查（`MainActivity.check(false)`）不拉 main 的代码，只把更旧的安装更新到最新正式版的标签，客户端也只看 release.json；手动检查（菜单或更新页）用 `Updates.newestApp()`，包含预发布。转正时去掉 `--pre` 对同一版本再运行一次。

保持登录：`account-store.js` 保存 refresh token（不出现在 `list()` 里），`account.js` 的 `keepLogin()` 在到期前两天内、已过期或收到 401 时向 `/token` 发 `grant_type=refresh_token`，成功后替换同一账号的记录并重试原请求一次。
