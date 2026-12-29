/* 假用户模块 / fake accounts. DEVELOPMENT ONLY: not part of dist/, never sent to clients.
   Loaded by `node tools/serve.cjs --fakeuser` right after account-core.js. It answers every request to the
   official service from made-up data and blocks the ones it does not know, so nothing leaves the computer. */
'use strict';
(function () {
  const A = window.DCAccountCore,
    OFFICIAL = /(^|\.)(shenghuayule\.(com|net)|aliyuncs\.com|weixin\.qq\.com)$/,
    MEDIA = 'https://dancewebdemo.shenghuayule.com/fakeuser/',
    DAY = 86400000,
    stamp = (days) =>
      new Date(Date.now() + days * DAY + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' '),
    // Repeatable numbers: the same id always gives the same picture, name and score.
    pick = (seed, n) => ((seed * 2654435761) >>> 0) % n;

  /* ---- Pictures ---- */
  function picture(name) {
    const seed = [...name].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7),
      hue = pick(seed, 360),
      kind = name.split('-')[0],
      shape =
        {
          frame: `<circle cx="100" cy="100" r="84" fill="none" stroke="hsl(${hue} 90% 65%)" stroke-width="13" stroke-dasharray="30 9"/>`,
          title: `<rect x="4" y="60" width="192" height="72" rx="14" fill="hsl(${hue} 60% 40%)"/><text x="100" y="108" font-size="34" fill="#fff" text-anchor="middle">假称号</text>`,
          qr: '<rect width="200" height="200" fill="#fff"/><text x="100" y="95" font-size="22" text-anchor="middle">假二维码</text><text x="100" y="125" font-size="14" text-anchor="middle">几秒后自动登录</text>',
        }[kind] ||
        `<rect width="200" height="200" fill="hsl(${hue} 55% 42%)"/><circle cx="${40 + pick(seed, 120)}" cy="70" r="60" fill="hsl(${(hue + 60) % 360} 70% 60% / .7)"/><path d="M0 160 200 ${90 + pick(seed, 60)}V200H0z" fill="hsl(${(hue + 180) % 360} 50% 30%)"/>`;
    return (
      'data:image/svg+xml,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${shape}</svg>`)
    );
  }
  const local = (url) =>
      !url ||
      !(
        url.startsWith(MEDIA) ||
        url.includes('/static/userCenter_img/') ||
        url.startsWith('https://mp.weixin.qq.com/fakeuser')
      )
        ? url
        : url.endsWith('.ogg')
          ? new URL('assets/1738076956.ogg', location.href).href
          : picture(url.split('/').pop()),
    { mediaURL, mediaInfo } = A;
  A.mediaURL = (...args) => local(mediaURL(...args));
  A.mediaInfo = (item) => Object.fromEntries(Object.entries(mediaInfo(item)).map(([k, v]) => [k, local(v)]));

  /* ---- People ---- */
  const base = {
    Sex: 1,
    MaxCursorSpeed: 9,
    MusicSpeed: 8000,
    StrictMode: 0,
    JudgeTip: true,
    MirrorModeVal: 0,
    ResultPush: false,
    ResultPushPic1: false,
    ResultPushPic2: false,
    ResultPushPic3: false,
    OffsetAutoAdjust: false,
    PrivacyLevel: 1,
    Brightness: 6,
    TipsType: 1,
    IsPrivate: false,
  };
  const users = [
    {
      ...base,
      UserID: 900001,
      UserName: '假用户·阿立',
      CityName: '测试市 示例区',
      Phone: '10000000001',
      TeamID: 9001,
      TeamName: '假想战队',
      LvRatio: 5321,
      WinTimes: 128,
      RankNation: 1024,
      MusicScore: 8123456,
      ComboPercent: 4250,
      HeadimgURL: MEDIA + 'face-1',
      HeadimgBoxPath: MEDIA + 'frame-1',
      TitleUrl: MEDIA + 'title-1',
      songs: 37,
      balance: { Gold: 5230, StarCoin: 88 },
    },
    // Nothing at all: every list must show its empty state.
    {
      ...base,
      UserID: 900002,
      UserName: '假用户·新人',
      CityName: '',
      Phone: '',
      TeamID: 0,
      TeamName: '',
      LvRatio: 0,
      WinTimes: 0,
      RankNation: 0,
      MusicScore: 0,
      ComboPercent: 0,
      songs: 0,
      balance: { Gold: 0, StarCoin: 0 },
    },
    // Extremes: long names, large numbers, many songs.
    {
      ...base,
      UserID: 900003,
      UserName: '名字特别特别长的假用户SuperLongNickname',
      CityName: '非常长的地区名称用来检查换行',
      Phone: '10000000003',
      TeamID: 9001,
      TeamName: '名字也很长很长的战队ABCDEFG',
      LvRatio: 98765.4321,
      WinTimes: 123456,
      RankNation: 1,
      MusicScore: 9876543210,
      ComboPercent: 10000,
      HeadimgURL: MEDIA + 'face-3',
      songs: 220,
      balance: { Gold: 99999999, StarCoin: 8888888 },
    },
  ];
  for (const user of users) {
    user.params = new Map([
      [3, 0],
      [4, 0],
      [11, 5],
      [13, 8500],
      [14, 10],
      [15, 1],
      [16, 2],
      [17, 0],
      [18, 0],
      [19, 1],
      [20, 8500],
      [24, 1],
      [26, 0],
      [31, 0],
      [34, 1],
      [38, 1],
      [54, 1],
      [61, 1],
    ]);
    user.hidden = new Set();
  }
  const level = (grade, point) => ({ MatchName: '假赛季 ' + grade, LevelGrade: grade, LevelPoint: point }),
    info = (user) => {
      const { songs, balance, params, hidden, ...rest } = user;
      return {
        ...rest,
        ParamValues: [...params].map(([ParamType, Value]) => ({ ParamType, Value })),
        QuanMinLevels: songs
          ? { Last: level(4, 300), Current: level(3, 150), First: level(5, 600) }
          : { Last: null, Current: null, First: null },
      };
    };

  /* ---- Songs ---- */
  const WORDS = [
      '霓虹',
      '夏夜',
      'Crystal',
      '回声',
      'Parallel',
      '六边形',
      'Overdrive',
      '雨后',
      'ステップ',
      'Gravity',
    ],
    song = (id) => ({
      MusicID: id,
      GoodsID: id + 50000,
      GoodsName: `${WORDS[pick(id, 10)]} ${WORDS[pick(id + 3, 10)]}${id % 9 ? '' : ' (Extended Festival Remix 2026)'}`,
      GoodsIntro: '假数据，仅用于界面调试。',
      OwnerID: 910000 + (id % 5),
      OwnerName: '假谱师' + (id % 5),
      PicPath: MEDIA + 'cover-' + id,
      AudioUrl: MEDIA + 'music.ogg',
      PriceSale: 300 + pick(id, 9) * 50,
      AccountItemTypeText: '金币',
      ExpireUnitTypeText: '1月',
      IsGood: id % 4 === 0,
      IsEnabled: id % 7 !== 0,
      IsEnable: id % 7 !== 0,
      LevelList: [
        { MusicLevNew: 13, MusicLevel: 9 + pick(id, 5) },
        { MusicLevNew: 14, MusicLevel: 13 + pick(id, 4) },
        { MusicLevNew: 15, MusicLevel: id % 3 ? -1 : 17 },
        { MusicLevNew: 104, MusicLevel: id % 2 ? -1 : 16 },
      ],
    }),
    owned = (user) => Array.from({ length: user.songs }, (_, i) => 1000 + i),
    details = (id) => ({
      ...song(id),
      BPM: 215,
      BeginSeconds: 0.5,
      ListFile: [
        { MusicLev: 13, FileType: 1, Url: MEDIA + 'chart.txt' },
        { MusicLev: 13, FileType: 2, Url: MEDIA + 'music.ogg' },
        { MusicLev: 13, FileType: 3, Url: MEDIA + 'cover-' + id },
      ],
    }),
    play = (id, i) => ({
      MusicID: id,
      MusicName: song(id).GoodsName,
      MusicLev: i % 5 ? 14 : 104,
      MusicLevOld: 2,
      MusicLevel: 12 + pick(id, 6),
      PlayerScore: 90000 + pick(id, 40000),
      PlayerPercent: 7000 + pick(id, 3001),
      ComboCount: 200 + pick(id, 900),
      PlayerPerfect: 700 + pick(id, 300),
      PlayerGreat: pick(id, 90),
      PlayerGood: pick(id, 20),
      PlayerMiss: i % 3 ? pick(id, 40) : 0,
      RecordTime: stamp(-i / 3),
    }),
    page = (rows, q) => {
      const size = Number(q.pagesize) || 100;
      return {
        List: rows.slice(((Number(q.page) || 1) - 1) * size).slice(0, size),
        RecordCount: rows.length,
      };
    },
    prop = (id, type, name, more) => ({
      ResourceID: id,
      ResourceType: type,
      ResourceName: name,
      Name: name,
      PicPath: MEDIA + 'prop-' + id,
      ...more,
    });

  /* ---- Answers. q: query values, body: decoded JSON, me: the fake user of the token ---- */
  const api = {
    'User/GetInfo': (me, q) => {
      const id = Number(q.userId) || me?.UserID,
        user = users.find((u) => u.UserID === id);
      return info(user || { ...users[0], UserID: id, UserName: '公开玩家 ' + id, IsPrivate: id % 2 === 1 });
    },
    'User/GetAccountInfo': (me) => ({ UserID: me.UserID, ...me.balance }),
    'User/GetLvRatioHistory': (me) =>
      Array.from({ length: me.songs ? 120 : 0 }, (_, i) => ({
        LogTime: stamp(i - 120),
        LvRatio: Math.round(me.LvRatio * (0.6 + i / 300) + 40 * Math.sin(i / 6)),
      })),
    'User/GetMyBagMusic': (me, q) =>
      page(
        owned(me).map((id) => ({
          ...song(id),
          ResourceName: song(id).GoodsName,
          LocalID: id,
          MusicID: undefined,
          ExpireTime: id % 6 ? stamp((id % 50) * 3 - 2) : null,
          Selected: !me.hidden.has(id),
        })),
        q,
      ),
    'User/GetMyMusicForSelect': (me) =>
      owned(me).map((id) => ({
        MusicID: id,
        Name: song(id).GoodsName,
        Selected: !me.hidden.has(id),
        IsEnable: id % 7 !== 0,
      })),
    'User/SaveMyMusicSelection': (me, q, ids) => {
      me.hidden = new Set(owned(me).filter((id) => !ids.includes(id)));
      return '';
    },
    'User/GetMyFavoriteMusic': (me) =>
      owned(me)
        .filter((id) => id % 5 === 0)
        .map((id) => ({ MusicID: id, Name: song(id).GoodsName })),
    'User/AddFavoriteMusic': () => '',
    'MusicData/GetMyPublishMusic': (me, q) =>
      page(
        owned(me)
          .slice(0, 6)
          .map((id) => ({ ...song(id), Name: song(id).GoodsName })),
        q,
      ),
    'User/GetMyOrders': (me, q) =>
      page(
        owned(me).map((id, i) => ({
          MyOrderID: id,
          GoodsName: song(id).GoodsName,
          OrderNo: 'FAKE' + id,
          Price: song(id).PriceSale,
          AccountItemType: 2,
          OrderTime: stamp(-i),
          OrderStatus: 3,
          PicPath: song(id).PicPath,
          Amount: 1,
          x: { OrderStatusText: '支付成功' },
        })),
        q,
      ),
    'Team/GetTeamInfo': (me, q) => {
      const id = Number(q.teamId) || me.TeamID;
      return id
        ? {
            TeamID: id,
            TeamName: '假想战队',
            Logo: MEDIA + 'team',
            AddTime: stamp(-800),
            Intro: '这是一支不存在的战队，用于检查较长的介绍文字如何换行显示。',
            TeamPoint: 1111000,
            TeamGold: 22000,
            TeamLv: 3,
            MaxMember: 200,
            CurrentCount: 60,
            TeamRank: 500,
            UserInfo: { MemberTypeText: '普通成员', PointCurMonth: 3200, PointTotal: 98000 },
          }
        : { TeamID: 0 };
    },
    // 6.18.24: the fields the real list has (fictional values); the service returns the whole team at once
    // 6.19.0: the public score ranking (fictional players), for the ranking's player IDs
    'User/ScoreRank': () =>
      Array.from({ length: 30 }, (_, i) => ({
        UserID: 900100 + i,
        Name: '假玩家' + (i + 1),
        Score: 99000 - i * 1234,
        URL: '',
        Index: i + 1,
      })),
    'User/ScoreRankMonth': () =>
      Array.from({ length: 30 }, (_, i) => ({
        UserID: 900200 + i,
        Name: '假玩家 · 本月' + (i + 1),
        Score: 9000 - i * 123,
        URL: '',
        Index: i + 1,
      })),
    'Team/GetTeamMemberList': () =>
      users.map((u, i) => ({
        TeamMemberID: 5000 + i,
        UserID: u.UserID,
        UserName: u.UserName,
        HeadimgURL: i % 4 ? MEDIA + 'face-' + (i + 3) : '',
        MemberType: i === 0 ? 1 : i < 3 ? 2 : i % 3 === 0 ? 4 : 3,
        MemberTypeText: i === 0 ? '队长' : i < 3 ? '副队长' : i % 3 === 0 ? '精英成员' : '普通成员',
        AddTime: stamp(-30 * i),
        PointTotal: (i * 7919) % 90000,
        PointCurMonth: (i * 311) % 4000,
        LvRatio: 300 + ((i * 523) % 1600),
        IsVIP: i % 5 === 0,
        LastAccessText: ['今日', '3日内', '1周内', '1个月内'][i % 4],
      })),
    // Every third play is an official song: those have no page in the shop, so no cover either.
    'User/GetLastPlay': (me) =>
      owned(me)
        .slice(0, 30)
        .map((id, i) => (i % 3 ? play(id, i) : { ...play(id + 600000, i), MusicName: '假官谱 ' + i })),
    'MusicData/GetScoreStat': (me, q) => ({
      MyScore: 0,
      Least: 5,
      Score: q.musicId % 7 ? 4.32 : 0,
      Count: q.musicId % 7 ? 128 : 0,
      List: [
        { Score: '5', Percent: 0.62 },
        { Score: '1', Percent: 0.05 },
        { Score: '4', Percent: 0.21 },
        { Score: '3', Percent: 0.08 },
        { Score: '2', Percent: 0.04 },
      ],
    }),
    'MusicData/GetReplies': (me, q) =>
      Array.from({ length: q.musicId % 7 ? 23 : 0 }, (_, i) => ({
        TopicID: i + 1,
        UserID: 920000 + i,
        UserName: '假玩家' + i,
        HeadimgURL: i % 3 ? MEDIA + 'face-' + (i + 10) : '',
        AddTimeText: stamp(-i).slice(0, 16),
        Content:
          i % 4 === 1
            ? '<p>第一段很长的假评论，用来检查换行：双押配合鼓点，尾段的长条很舒服。</p><p>第二段<img src=x onerror="alert(1)"><b>粗体</b></p>'
            : '<p>假评论 ' + i + '</p>',
        Score: 5 - (i % 5),
        LikeCount: 40 - i,
        PlayCount: i * 3,
        ReplyList: i === 2 ? [{ TopicID: 1, Content: '<p>假谱师回复</p>', AddTimeText: stamp(-1) }] : [],
      })).slice((q.page - 1) * q.pagesize, q.page * q.pagesize),
    'User/GetMyRankNew': (me, q) =>
      owned(me)
        .filter((id) => id % 6 === Number(q.musicIndex) - 1 && (!q.musicIDList || +q.musicIDList === id))
        .map((id, i) => ({
          MusicID: id,
          Name: song(id).GoodsName,
          OwnerType: id % 2 ? 1 : 2,
          ItemRankList: [104, 15, 14, 13].slice(id % 3).map((slot, k) => ({
            ...play(id + k, 1),
            MusicLev: slot,
            MusicRanking: i + 3 + k * 40,
          })),
        })),
    'User/GetMyBagNew': (me) =>
      me.songs
        ? [6, 7, 8, 12, 16, 19, 20, 23, 27].flatMap((type) =>
            [1, 2].map((n) => prop(type * 10 + n, type, '假装扮 ' + type + '-' + n)),
          )
        : [],
    'User/GetMyBagProp': (me) =>
      me.songs ? [prop(901, 13, '假奖励歌曲', { Balance: 1 }), prop(902, 22, '假宝箱', { Balance: 12 })] : [],
    'User/GetMyBagPiece': (me) =>
      me.songs ? [{ PieceType: 2, PieceName: '假角色碎片', Balance: 35, PicPath: MEDIA + 'piece' }] : [],
    'User/GetMyBagSuit': (me) =>
      me.songs
        ? [
            {
              Name: '假套装',
              PicPath: MEDIA + 'suit',
              ListResource: [
                prop(61, 6, '假光标', { HasOwned: true }),
                prop(71, 7, '假皮肤', { HasOwned: false }),
              ],
            },
          ]
        : [],
    'User/GetBagItem': (me, q) => ({ ResourcePath: MEDIA + 'prop-' + q.resourceId }),
    'User/Apply': () => '',
    'User/ChangeSpeed': (me, q) => {
      me.MusicSpeed = +q.speed;
      return '';
    },
    'User/ChangeSettingNew': (me, q) => {
      me.params.set(+q.paramType, +q.value);
      return '';
    },
    'User/ChangeSetting': (me, q) => {
      for (const [key, value] of Object.entries(q)) {
        const field = key[0].toUpperCase() + key.slice(1);
        if (field in me) me[field] = value === 'true' ? true : value === 'false' ? false : +value;
      }
      return '';
    },
    'User/ChangeInfo': (me, q, body) => {
      Object.assign(me, { UserName: body.UserName, Sex: body.Sex, CityName: body.CityName });
      return '';
    },
    'Goods/GetGoodsMusic': (me, q) =>
      page(
        Array.from({ length: 260 }, (_, i) => song(3000 - i))
          .filter((s) => !q.keyword || s.GoodsName.toLowerCase().includes(q.keyword.toLowerCase()))
          .filter((s) => q.isGood !== '1' || s.IsGood),
        q,
      ),
    'MusicData/GetGoodsInfo': (me, q) => (+q.musicId > 600000 ? null : details(+q.musicId)),
    'Common/Search': (me, q) => ({
      List: users.map((u) => ({
        ID: u.UserID,
        Type: 1,
        Name: u.UserName + ' · ' + q.keyword,
        LvRatio: u.LvRatio,
      })),
    }),
    'Common/GetQrCode': () => {
      polls = 0;
      return { ID: 'fake-qr', QrcodeUrl: 'https://mp.weixin.qq.com/fakeuser/qr', ExpireTime: stamp(0.01) };
    },
    'Common/GetGraphCode': () => 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
    'Common/GetSMSCode': () => '',
    // Scan any QR code: it "logs in", unless its text contains "expired".
    'Machine/AppLogin': (me, q) => {
      if (/expired/i.test(q.qrCode)) throw Error('二维码过期');
      return '';
    },
  };
  let polls = 0,
    next = Number(sessionStorage.getItem('fakeuser-next')) || 2;
  function token(index) {
    return {
      access_token: 'fake-token-' + index,
      token_type: 'bearer',
      expires_in: 6 * 86400,
      userId: String(users[index].UserID),
    };
  }
  /* Each login brings the next fake user, so several accounts can be added one after another. */
  function login(form) {
    if (form.get('client_type') === 'qrcode' && ++polls < 2) return null;
    const answer = token(next % users.length);
    sessionStorage.setItem('fakeuser-next', String(++next));
    return answer;
  }
  const reply = (value, status = 200) =>
      new Response(typeof value === 'string' ? value : JSON.stringify(value), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    realFetch = window.fetch.bind(window);
  window.fetch = async (input, options = {}) => {
    const url = new URL(input?.url || input, location.href);
    if (!OFFICIAL.test(url.hostname)) return realFetch(input, options);
    await new Promise((resolve) => setTimeout(resolve, 60));
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (url.pathname.includes('/fakeuser/')) {
      const name = url.pathname.split('/').pop();
      if (name === 'chart.txt')
        return new Response(Array.from({ length: 200 }, (_, i) => `${(i % 6) + 1}-${i}`).join('\n'));
      if (name.endsWith('.ogg')) return realFetch('assets/1738076956.ogg');
      return realFetch(picture(name));
    }
    const path = url.pathname.replace(/^\/Dance\//, '');
    if (path === 'token') {
      const answer = login(options.body);
      return answer ? reply(answer) : reply({ error: 'authorization_pending' }, 400);
    }
    const handler = api[path.replace(/^api\//, '')],
      me = users[Number(/fake-token-(\d+)/.exec(options.headers?.Authorization || '')?.[1] ?? NaN)];
    if (!handler) return reply({ Message: '假用户模块没有实现 ' + path }, 501);
    if (!me && !/^(Goods|Common|MusicData)\/Get|^User\/ScoreRank/.test(path.replace(/^api\//, '')))
      return reply({ Message: '未登录' }, 401);
    try {
      const body = typeof options.body === 'string' ? JSON.parse(options.body) : null;
      return reply(handler(me, Object.fromEntries(url.searchParams), body));
    } catch (error) {
      return reply({ Message: error.message }, 400);
    }
  };

  /* Start with two accounts already logged in. The store script loads after this one. */
  document.addEventListener('DOMContentLoaded', () =>
    console.info('假用户模块已启用：账号数据全部是假的，不会连接官方服务'),
  );
  const KEY = 'dc-studio-accounts-v2';
  if (!localStorage.getItem(KEY)) {
    const row = (index) => ({
      key: 'fake-' + index,
      token: 'fake-token-' + index,
      createdAt: Date.now(),
      expiresAt: Date.now() + 6 * DAY,
      user: { id: String(users[index].UserID), name: users[index].UserName, avatar: '' },
    });
    localStorage.setItem(KEY, JSON.stringify({ active: 'fake-0', list: [row(0), row(1)] }));
  }
})();
