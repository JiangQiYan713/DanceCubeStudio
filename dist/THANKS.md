# 致谢

DanceCube Studio 的很多想法来自玩家与谱师社区。感谢下面这些作品和作者：没有他们的工具、文档和授权，就没有现在的编辑器。

## 大枫树·枫律 · 拆手算法

> **手序分析基于大枫树·枫律 V26（梅普露），由 DanceCube Studio 团队适配与修改。**

**大枫树·枫律**是梅普露制作的舞立方客户端，其中的经典六键拆手（手序）算法把谱面与人体工学结合起来，帮助分析谱面玩法，也帮助谱师写出适合实际机台的高质量谱面。

- 软件名称：**大枫树·枫律**；原算法设计：**梅普露**。
- 所用版本：**枫律 V26**（`fenglv-hands.js` 26.0.0），随本站分发于 `js/chart/fenglv-hands.js`，**文件未作改动**。
- 授权：本站维护者联系梅普露并获得了使用授权；复制、AI 辅助分析、修改及对外分发的许可范围以梅普露与本站的约定为准。本站不分发大枫树官网、安卓壳、3D 角色与渲染器、音频、谱面或玩家存档。
- 本站的改动：补充肘、身体与头部，跳过假键、标出谱面错误，并接入编辑器的「手序分析」实验室，概述见[手序分析改动说明](HANDS.md)。

## 灵感与参考作品


以下按开发者分别列出，默认收起。列入致谢表示参考来源，不表示原作者参与、审阅或认可本站。除明确标注的转换算法外，不将参考作品笼统描述为本站代码来源；原作品的许可和署名各自保留。

<details>
<summary>轩糖 · 工具合集、预览、转换与在线编辑</summary>

以下作品与功能范围根据维护者提供的信息列出；服务状态、权限和实际功能以作者网站为准。

- [轩糖的工具合集](https://tool.catree.net)：舞立方自制谱上传一条龙服务；暂不支持上传秀谱、给现有谱面追加难度或发起修改申请。相关需求请前往[官方谱师网页](https://danceweb.shenghuayule.com/MusicMaker/#/home)。
- [轩糖在线谱面预览器](https://dcr.catree.net)：上传经典谱面，在浏览器预览二代机台演出、判定、Combo 与打击特效；仅支持经典谱面。Pro 用户组不可升级，请勿向管理员索要权限。
- [轩糖在线双向转谱器](https://conv.catree.net)：MCZ 与 TXT 双向转换及变速段落互转；扫码登录后可拉取本人发布的谱面并转换为 MCZ。
- [谱立方 DC-LiveEdit](https://live.catree.net)：界面对标 Malody 4.3.7 六键编辑界面，支持同屏预览、三种镜像及在线房间协作；仅支持经典谱面编辑。

这些链接用于参考与致谢；本站不加载它们的脚本，不代为申请权限，也不向这些站点发送舞立方登录令牌。

</details>

<details>
<summary>JiangQiYan713 · MC2TXT 转换工具</summary>

用户提供的 MC2TXT.html 与 MC2TXT-README.md 中署名为 JiangQiYan713。本工具参考了其变 BPM 的 TXT 折算、同起同止音符合并与 SV 文件输出规则，补充了浏览器原生 ZIP、反向导入与回读元数据；原作者署名同时保留于开发文档和测试参考文件中。

</details>

<details>
<summary>妙妙 · 舞立方工具合集</summary>

[妙妙的舞立方工具合集](https://dancecube-tools.furrymiaomiao.top/index.html) 是账号入口、自制谱管理、缩略图背包和机台显示管理的交互参考来源。本站独立实现界面与状态管理，不加载或运行该站脚本，不把本站账号令牌发送给该站。

</details>

<details>
<summary>魔盒 · DCS 制谱器</summary>

站点维护者提供的参考附件为 DCS - v1.0.7_b.zip（舞立方制谱器 - DCS_MK）。按维护者提供的作者归属，以“魔盒”列为制谱交互的灵感参考。附件没有随附可核实的公开项目链接或开源许可；本站不分发其中的可执行程序、Unity 资源或反编译代码，也不据此声称获得其源代码授权。

</details>

<details>
<summary>小小卷 bot / 小小雾 · 用户手册</summary>

维护者提供了[小小卷 bot / 小小雾用户手册](https://docs.qq.com/doc/p/c9e2716f2c8e6019120211d4395ffd54841af85d)。据维护者信息，作品目前可能已更名为“小小雾”；腾讯文档正文尚未独立核验，因此不能独立确认改名和正文功能，因此保留两个称谓，不冒称已使用其中未读取的技术实现。链接仅在点击后由用户访问。

</details>

<details>
<summary>Malody 开发团队 · 官方文档与格式机制</summary>

[Malody 官方 Wiki](https://m.mugzone.net/wiki) 是 MC / MCZ、拍数组、BPMList 以及皮肤配置机制的文档参考。本站为舞立方编辑需要独立处理 Effect 流速、假键与黄键规则；兼容范围以开发文档为准，不表示完整实现 Malody。原文档版权归其权利人，本站没有获得官方合作或认证。

</details>

<details>
<summary>胜骅官方 · 账号接口与所提供的 dcbase 应用参考</summary>

[广州市胜骅动漫科技有限公司官方网站](https://www.shenghuayule.com/) 与其舞立方服务的相关权利归官方。维护者提供的 dcbase-1.9.51.apk 用于了解功能组织、网页 / 原生边界与机台扫码登录所用的官方接口。本站不分发 APK、原生微信 SDK、应用密钥或官方脚本；账号功能根据实际接口返回执行，不承诺第三方接入永久可用。

</details>

<details>
<summary>字体 · Minecraft CJK Pixel、衡水中性笔体、衡水钢笔体</summary>

设置 → 外观 → 字体 中可下载的三款字体（6.19.0），文件由维护者提供，本站改动见[开发文档](DEVELOPMENT.md)的 6.19.0。

- **Minecraft CJK Pixel** 2.001：原始像素轮廓 AE；补充的 Unifont 像素 © 1998–2026 Roman Czyborra、Paul Hardy、Qianqian Fang 等，SIL Open Font License 1.1 与 GNU GPL 2+（附字体嵌入例外）双许可（[许可说明](https://unifoundry.com/LICENSE.txt)）；栅格化的 Noto 字形为 SIL Open Font License 1.1；参考字形 © 2014–2021 Adobe。原始输入的权利归各自权利人。
- **衡水中性笔体 / 衡水钢笔体** 1.100：© 2026 Taizhou Jiangyan Zhongyu Information Technology Co., Ltd.，MIT 许可（[Hengshui_Fonts](https://github.com/pollybird/Hengshui_Fonts)）。hengshui_gelpen、hengshui_fountainpen 是其商标。

</details>

默认示例曲、谱面、背景和皮肤继续保留文件内的原始信息；文件可被本站读取不等于它可以自由传播。
