'use strict';
const distFile = require('./dist-file.cjs');
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { JSDOM } = require(process.env.DC_JSDOM || 'jsdom');
const dom = new JSDOM(
    '<button id="accountBtn"></button><dialog id="modal"><div id="modalBody"></div></dialog>',
    { url: 'https://fixture.invalid/', runScripts: 'outside-only' },
  ),
  w = dom.window,
  doc = w.document,
  calls = [],
  downloads = [],
  loaded = [],
  previewed = [];
Object.assign(w, { TextEncoder, TextDecoder, Response, Blob, File, DecompressionStream });
class AudioFixture {
  constructor() {
    this.duration = 123;
  }
  removeAttribute() {
    this.src = '';
  }
  load() {
    if (this.src && this.onloadedmetadata) queueMicrotask(() => this.onloadedmetadata?.());
  }
}
w.Audio = AudioFixture;
let notices = [];
const profile = {
    UserID: 1,
    UserName: 'Fixture',
    HeadimgURL: 'https://dancewebdemo.shenghuayule.com/face.png',
    HeadimgBoxPath: 'https://dancewebdemo.shenghuayule.com/frame.gif',
    TitleUrl: 'https://dancewebdemo.shenghuayule.com/title.gif',
    TeamID: 2,
    TeamName: 'Team',
    CityName: '城市',
    Sex: 1,
    Phone: '13800000000',
    LvRatio: 123,
    WinTimes: 4,
    RankNation: 5,
    MusicScore: 6,
    ComboPercent: 1234,
    MusicSpeed: 8000,
    MaxCursorSpeed: 20500,
    ParamValues: [
      { ParamType: 13, Value: 8000 },
      { ParamType: 20, Value: 9000 },
      { ParamType: 26, Value: 0 },
    ],
    QuanMinLevels: { Current: { MatchName: '全民星', LevelGrade: 4, LevelPoint: 1 } },
  },
  base = 'https://dance-user-file.oss-cn-shanghai.aliyuncs.com/fixture/',
  rows = [
    {
      MusicID: 4827,
      GoodsID: 1,
      GoodsName: '12345',
      OwnerID: 2,
      OwnerName: 'Creator',
      LevelList: [{ MusicLevNew: 13, MusicLevel: 15 }],
    },
    { MusicID: 12345, GoodsID: 2, GoodsName: 'Other', OwnerID: 9, OwnerName: 'Other creator' },
  ];
w.fetch = async (input, options = {}) => {
  const url = new URL(input);
  calls.push({
    at: Date.now(),
    url,
    method: options.method || 'GET',
    body: options.body,
    headers: options.headers,
  });
  if (url.hostname.endsWith('aliyuncs.com')) {
    if (url.pathname.endsWith('frame.gif') || url.pathname.endsWith('actual-cursor.gif'))
      return new Response(Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'));
    if (url.pathname.endsWith('audio.ogg')) throw new w.TypeError('Failed to fetch');
    if (url.pathname.endsWith('show.txt')) return new Response('1-0\nA-0\n4R60-1-3\n');
    return new Response('1-0\n2-1-2\n');
  }
  let value = {};
  if (url.pathname.endsWith('/GetInfo') && Number(url.searchParams.get('userId')) >= 98)
    value = {
      ...profile,
      UserID: Number(url.searchParams.get('userId')),
      UserName: 'Public ' + url.searchParams.get('userId'),
      IsPrivate: url.searchParams.get('userId') === '99',
    };
  else if (url.pathname.endsWith('/Search'))
    value = {
      List: [
        { ID: 99, Type: 1, Name: 'Private 日本語', HeadimgURL: base + 'face.png' },
        { ID: 98, Type: 1, Name: 'Club Night 日本語', LvRatio: 888 },
      ],
    };
  else if (url.pathname.endsWith('/GetTeamInfo'))
    value = {
      TeamID: 12,
      TeamName: 'Public team',
      Logo: base + 'logo.png',
      CurrentCount: 1,
      MaxMember: 8,
      TeamLv: 3,
      TeamPoint: 42,
      TeamRank: 9,
    };
  else if (url.pathname.endsWith('/GetTeamMemberList'))
    value = { List: [{ UserID: 98, UserName: 'Public 98' }] };
  else if (url.pathname.endsWith('/GetMyRankNew'))
    value = { List: [{ MusicID: 7, MusicName: 'Public score', Score: 99 }] };
  else if (url.pathname.endsWith('/GetMyBagMusic'))
    value = {
      List: [
        {
          MusicID: 5085,
          GoodsName: 'In My Head',
          IsEnable: false,
          ExpireTime: new Date(Date.now() + 3 * 86400000).toISOString(),
          LevelList: [{ MusicLevNew: 13, MusicLevel: 13 }],
        },
        { MusicID: 4827, GoodsName: '12345', IsEnable: true },
      ],
      RecordCount: 2,
    };
  else if (url.pathname.endsWith('/GetMyMusicForSelect'))
    value = [
      { MusicID: 5085, IsEnable: false, Selected: false },
      { MusicID: 4827, IsEnable: true, Selected: false },
    ];
  else if (url.pathname.endsWith('/GetMyPublishMusic')) value = { List: rows, RecordCount: rows.length };
  else if (url.pathname.endsWith('/GetInfo'))
    value =
      url.searchParams.get('matchType') === '4'
        ? { ...profile, QuanMinLevels: { Current: { MatchName: '天梯', LevelGrade: 4, LevelPoint: 77 } } }
        : profile;
  else if (url.pathname.endsWith('/GetAccountInfo')) value = { Gold: 8, StarCoin: 9 };
  else if (url.pathname.endsWith('/GetGoodsInfoByMusicId'))
    value = {
      GoodsID: 5,
      GoodsName: '12345',
      ListPrice: [{ GoodsPriceID: -2, ExpireUnitType: 6, ExpireDuration: 1, ValueGold: 182 }],
    };
  else if (url.pathname.endsWith('/GetLvRatioHistory')) value = [{ LvRatio: 100 }, { LvRatio: 123 }];
  else if (url.pathname.endsWith('/GetGoodsMusic')) value = { List: rows, RecordCount: rows.length };
  else if (url.pathname.endsWith('/GetGoodsInfo')) {
    const id = Number(url.searchParams.get('musicId'));
    value = {
      ...(rows.find((x) => x.MusicID === id) || {
        MusicID: id,
        GoodsID: 5,
        GoodsName: 'Unrelated custom',
        OwnerID: 7,
      }),
      BPM: 120,
      BeginSeconds: 2,
      ListFile:
        id === 3708
          ? [{ MusicLev: 105, FileType: 1, Url: base + 'show.txt' }]
          : [
              { MusicLev: 13, FileType: 1, Url: base + 'classic.txt' },
              { MusicLev: 13, FileType: 2, Url: base + 'audio.ogg' },
            ],
      LevelList: [{ MusicLevNew: id === 3708 ? 105 : 13, MusicLevel: id === 21299 ? 0 : 15 }],
      IsEnabled: id !== 5085,
    };
  } else if (url.pathname.endsWith('/GetBagItem')) value = { ResourcePath: base + 'actual-cursor.gif' };
  else if (url.pathname.endsWith('/GetMyBagNew'))
    value = [
      { ResourceID: 1, ResourceType: 8, ResourceName: '框', PicPath: base + 'frame.gif' },
      { ResourceID: 2, ResourceType: 6, ResourceName: '光标', PicPath: base + 'cursor.png' },
    ];
  else if (url.pathname.endsWith('/GetMyBagProp'))
    value = [{ ResourceID: 3, ResourceType: 13, ResourceName: '奖励歌', PicPath: base + 'cover.jpg' }];
  else if (url.pathname.endsWith('/GetMyBagPiece'))
    value = [{ PieceType: 2, PieceName: '角色碎片', Balance: 3 }];
  else if (url.pathname.endsWith('/GetMyBagSuit'))
    value = [{ SuitName: '套装', ListResource: [{ ResourceName: '角色', HasOwned: true }] }];
  else if (url.pathname.endsWith('/GetLastPlay'))
    value = [{ MusicID: 17, MusicName: 'Official score title', Score: 999 }];
  return new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
};
for (const name of [
  'core',
  'project',
  'formats',
  'account-core',
  'account-store',
  'account-profile',
  'account-resources',
  'show',
  'account-people',
  'online-package',
  'account-records',
  'account-feedback',
  'account-buy',
  'account-favorites',
  'account-login',
  'account-scan',
  'account-page',
  'account',
])
  w.eval(fs.readFileSync(distFile(name), 'utf8'));
const e = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const store = new w.DCAccountStore.Accounts(w.localStorage);
for (const id of [2, 1])
  store.save({ access_token: 'fixture-only-not-a-real-account-' + id, expires_in: 3600, userId: String(id) });
w.DCAccount.init({
  esc: e,
  header: (title) => '<h3>' + e(title) + '</h3>',
  openModal: (html) => {
    doc.getElementById('modalBody').innerHTML = html;
    doc.getElementById('modal').open = true;
  },
  toast: (s) => notices.push(s),
  legal() {},
  previewCursor: async (record) => previewed.push(record),
  canEdit: () => true,
  download: (blob, name) => downloads.push({ blob, name }),
  loadPackage: async (blob, name) => {
    loaded.push({ blob, name });
    return 1;
  },
});
doc.getElementById('modal').close = () => {
  doc.getElementById('modal').open = false;
  doc.getElementById('modal').dispatchEvent(new w.Event('close'));
};
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(test, message) {
  const start = Date.now();
  while (Date.now() - start < 15000) {
    if (test()) return;
    await delay(25);
  }
  throw Error('Timeout: ' + message);
}
const clickTab = (id) => doc.querySelector('[data-account-tab="' + id + '"]').click(),
  submit = () =>
    doc.getElementById('shopForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
/* The user button lists the accounts; choosing the current one opens its page. */
const openPage = () => {
  w.DCAccount.open();
  doc.querySelector('.account-picker-row.active [data-account-open]').click();
};
(async () => {
  try {
    w.DCAccount.open();
    assert.equal(doc.querySelectorAll('[data-account-open]').length, 2);
    assert(doc.getElementById('accountAdd'));
    assert(!calls.length, 'listing the accounts reads nothing');
    doc.querySelector('.account-picker-row.active [data-account-open]').click();
    // Since 6.6.0 the power history is read only when 战力值 is tapped, in a window of its own.
    await until(() => doc.querySelector('[data-metric="power"]'), 'profile');
    assert(!calls.some((c) => c.url.pathname.endsWith('/GetLvRatioHistory')), 'history waits for a tap');
    doc.querySelector('[data-metric="power"]').click();
    await until(() => doc.querySelector('#powerDialog .power-chart'), 'history');
    doc.getElementById('powerClose').click();
    assert(!doc.getElementById('powerDialog'));
    assert(!doc.querySelector('[data-account-tab="preferences"]'));
    assert.equal(doc.querySelector('[data-account-tab="overview"]').textContent.trim(), '概览');
    assert(doc.querySelector('.portrait-frame').src.endsWith('frame.gif'));
    assert(doc.querySelector('.portrait-title').src.endsWith('title.gif'));
    assert(!doc.getElementById('officialMetrics').textContent.includes('等级'));
    assert(!doc.getElementById('officialMetrics').textContent.includes('机台流速'));
    assert(doc.getElementById('officialMetrics').textContent.includes('12.34%'));
    assert(doc.querySelector('.profile-overview #officialMetrics'));
    assert(doc.querySelector('.profile-overview>#honourGroups'));
    assert(doc.getElementById('honourGroups').textContent.includes('天梯'));
    assert(doc.getElementById('honourGroups').textContent.includes('全民星'));
    clickTab('info');
    await until(() => doc.getElementById('profileCity'), 'personal info');
    assert.equal(
      doc.getElementById('personalInfoForm').querySelector('input[readonly]').value,
      '138****0000',
    );
    assert(
      calls.every((x) => x.method === 'GET'),
      'opening settings must not write an account',
    );
    clickTab('machine');
    await until(() => doc.querySelector('#machineGroups input[type=number]'), 'machine settings');
    assert(
      [...doc.querySelectorAll('#machineGroups input[type=number]')].every(
        (el) => !el.hasAttribute('min') && !el.hasAttribute('max'),
      ),
      'account numeric fields have no web min/max',
    );
    clickTab('shop');
    await until(() => doc.querySelector('[data-music-detail]'), 'shop');
    assert(doc.getElementById('shopName'));
    assert(doc.getElementById('shopSongId'));
    assert(doc.getElementById('shopCreatorId'));
    assert(!doc.getElementById('shopMode'));
    const browse = calls.find((x) => x.url.pathname.endsWith('GetGoodsMusic'));
    assert.equal(browse.url.searchParams.get('orderby'), '1');
    assert.equal(browse.url.searchParams.get('ordertype'), '2');
    doc.getElementById('shopName').value = '12345';
    submit();
    await until(
      () => doc.getElementById('shopPageLabel').textContent.includes('（完整）'),
      'numeric title search',
    );
    assert.equal(doc.querySelectorAll('#shopCards article').length, 1);
    assert(doc.querySelector('#shopCards h5').textContent === '12345');
    doc.getElementById('shopName').value = '';
    doc.getElementById('shopCreatorId').value = '2';
    submit();
    await until(
      () => doc.getElementById('shopPageLabel').textContent.includes('（完整）'),
      'creator filtering',
    );
    assert.equal(doc.querySelectorAll('#shopCards article').length, 1);
    doc.getElementById('shopCreatorId').value = '';
    doc.getElementById('shopSongId').value = '4827';
    submit();
    await until(() => doc.getElementById('shopPageLabel').textContent.includes('歌曲 ID 4827'), 'song ID');
    doc.querySelector('[data-music-detail]').click();
    await until(() => doc.getElementById('musicLoad'), 'detail');
    doc.getElementById('musicLoad').click();
    await until(() => loaded.length === 1, 'partial-media classic package');
    assert(notices.some((s) => s.includes('媒体缺失')));
    const classicFiles = await w.DCCore.unzip(await loaded[0].blob.arrayBuffer());
    assert(classicFiles.some((x) => x.name.endsWith('.mc')));
    openPage();
    clickTab('shop');
    await until(() => doc.getElementById('shopSongId'), 'reopen shop');
    doc.getElementById('shopSongId').value = '3708';
    submit();
    await until(() => doc.getElementById('shopPageLabel').textContent.includes('3708'), 'show item');
    doc.querySelector('[data-music-detail]').click();
    await until(() => doc.getElementById('musicLoad'), 'show detail');
    assert(!doc.getElementById('musicLoad').disabled);
    assert(!doc.getElementById('musicShowArchive'));
    doc.getElementById('musicLoad').click();
    await until(() => loaded.length === 2, 'show package load');
    const showFiles = await w.DCCore.unzip(await loaded[1].blob.arrayBuffer());
    assert(showFiles.some((x) => x.name === 'dc-show.json'));
    openPage();
    clickTab('resources');
    await until(
      () => doc.getElementById('resourceProgress')?.textContent.includes('分类加载完成'),
      'resource categories',
    );
    assert.equal(doc.querySelectorAll('[data-resource-category]').length, 7);
    assert(doc.querySelector('.resource-icon img'));
    assert(doc.getElementById('resourceCards').textContent.includes('奖励歌曲'));
    doc.querySelector('[data-resource-category="personal"]').click();
    await until(
      () => doc.querySelectorAll('#resourceCards article').length === 1,
      'resource category filter',
    );
    assert(doc.querySelector('#resourceCards img').src.endsWith('frame.gif'));
    doc.querySelector('[data-resource-download]').click();
    await until(() => downloads.length === 1, 'original animated image download');
    assert(downloads[0].name.endsWith('.gif'));
    assert.equal(
      new TextDecoder().decode(new Uint8Array(await downloads[0].blob.arrayBuffer()).slice(0, 6)),
      'GIF89a',
    );
    assert(
      calls.filter((x) => x.url.hostname.endsWith('aliyuncs.com')).every((x) => !x.headers?.Authorization),
      'CDN must never receive bearer credentials',
    );
    doc.querySelector('[data-resource-category=skins]').click();
    await until(() => doc.querySelector('[data-resource-preview]'), 'cursor preview action');
    doc.querySelector('[data-resource-preview]').click();
    await until(() => previewed.length === 1, 'web-only cursor application');
    assert.equal(previewed[0].mime, 'image/gif');
    assert.equal(previewed[0].resourceId, 2);
    assert(
      calls.some(
        (c) => c.url.pathname.endsWith('/GetBagItem') && c.url.searchParams.get('resourceId') === '2',
      ),
    );
    assert(
      calls.every((c) => !c.url.pathname.endsWith('/Apply')),
      'web preview never equips machine cursor',
    );
    assert(doc.querySelector('[data-resource-group=skins]').style.getPropertyValue('--resource-color'));
    clickTab('recent');
    await until(
      () => doc.getElementById('recordRows')?.textContent.includes('同号商品与成绩曲名不同'),
      'shared ID classification',
    );
    assert(doc.getElementById('recordRows').textContent.includes('Official score title'));
    assert(!doc.getElementById('recordRows').textContent.includes('已核对自制谱'));
    clickTab('shop');
    await until(() => doc.getElementById('shopSongId'), 'zero grade search');
    doc.getElementById('shopSongId').value = '21299';
    submit();
    await until(() => doc.getElementById('shopPageLabel').textContent.includes('21299'), 'zero grade item');
    assert(doc.querySelector('#shopCards .music-levels').textContent.includes('专家0'));
    clickTab('bag');
    await until(() => doc.getElementById('bagAvailability'), 'bag availability');
    assert.equal(doc.querySelectorAll('#bagCards article').length, 2);
    assert(doc.querySelector('#bagCards .jacket-badge.expiring'), '7-day expiry badge');
    doc.getElementById('bagAvailability').value = 'unlisted';
    doc.getElementById('bagAvailability').dispatchEvent(new w.Event('change'));
    assert.equal(doc.querySelectorAll('#bagCards article').length, 1);
    assert(doc.getElementById('bagCards').textContent.includes('已下架'));
    assert(doc.getElementById('bagCards').textContent.includes('In My Head'));
    assert(doc.querySelector('#bagCards [data-music-detail]'), 'delisted item keeps detail/download entry');
    clickTab('published');
    await until(() => doc.getElementById('dataMusicCards'), 'published list');
    assert(doc.getElementById('dataMusicCards').classList.contains('compact-song-cards'));
    clickTab('people');
    await until(() => doc.getElementById('peopleForm'), 'public search');
    const beforeVault = w.localStorage.getItem(w.DCAccountStore.KEY),
      rankCount = calls.filter((c) => c.url.pathname.endsWith('/GetMyRankNew')).length;
    doc.getElementById('peopleMode').value = 'keyword';
    doc.getElementById('peopleQuery').value = 'Club Night 日本語';
    doc
      .getElementById('peopleForm')
      .dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => doc.querySelector('[data-people-index]'), 'name results');
    const searchCall = calls.find((c) => c.url.pathname.endsWith('/Search'));
    assert.equal(searchCall.url.searchParams.get('keyword'), 'Club Night 日本語');
    assert.equal(searchCall.url.searchParams.get('type'), '1');
    doc.querySelector('[data-people-index="0"]').click();
    await until(
      () => doc.getElementById('peopleProfile').textContent.includes('隐私设置限制'),
      'private public profile',
    );
    assert(!doc.getElementById('publicScores'));
    assert.equal(calls.filter((c) => c.url.pathname.endsWith('/GetMyRankNew')).length, rankCount);
    assert.equal(
      w.localStorage.getItem(w.DCAccountStore.KEY),
      beforeVault,
      'public preview never rewrites own login identity',
    );
    doc.querySelector('[data-people-index="1"]').click();
    await until(() => doc.getElementById('publicScores'), 'nonprivate preview');
    assert(doc.getElementById('peopleProfile').textContent.includes('Public 98'));
    doc.getElementById('publicScores').click();
    await until(
      () => doc.getElementById('publicScoreRows').textContent.includes('Public score'),
      'explicit public scores',
    );
    assert(
      calls.some(
        (c) => c.url.pathname.endsWith('/GetMyRankNew') && c.url.searchParams.get('userId') === '98',
      ),
    );
    assert.equal(w.localStorage.getItem(w.DCAccountStore.KEY), beforeVault);
    doc.getElementById('peopleType').value = 'team';
    doc.getElementById('peopleMode').value = 'id';
    doc.getElementById('peopleQuery').value = '12';
    doc
      .getElementById('peopleForm')
      .dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true }));
    await until(() => doc.getElementById('publicMembers'), 'direct team preview');
    assert(doc.getElementById('peopleProfile').textContent.includes('Public team'));
    doc.getElementById('publicMembers').click();
    await until(() => doc.querySelector('[data-public-member="98"]'), 'team public member');
    assert(
      calls.every((c) => c.method === 'GET'),
      'all search/preview/bag/filter flows are read only',
    );
    // Switching accounts: another token, own cache, nothing of the previous person left on the page.
    const before = calls.length;
    doc.getElementById('accountSwitch').click();
    doc.querySelector('.account-picker-row:not(.active) [data-account-open]').click();
    await until(() => calls.length > before, 'the other account loads');
    assert(!doc.getElementById('publicMembers'));
    assert(
      calls
        .slice(before)
        .filter((c) => c.url.hostname === 'dancedemo.shenghuayule.com')
        .every((c) => c.headers.Authorization.endsWith('-account-2')),
      'only the chosen account is used',
    );
    await until(
      () => w.DCAccount.back() !== undefined && !doc.documentElement.classList.contains('account-open'),
      'back',
    );
    assert.equal(w.DCAccount.back(), false);
    const apiCalls = calls.filter((c) => c.url.hostname === 'dancedemo.shenghuayule.com');
    for (let i = 1; i < apiCalls.length; i++)
      assert(apiCalls[i].at - apiCalls[i - 1].at >= 350, 'API start spacing');
    console.log(
      'PASS v3.5 offline DOM flows: zero grades, delisted bag filter, compact published cards, Unicode public search, privacy and own-identity isolation, team preview, official profile/animated layers/grouped settings, independent name/ID/creator searches, partial-media classic loading, show package loading, resource filters and shared-ID records. No real API, credentials or account writes used.',
    );
  } finally {
    dom.window.close();
  }
})().catch((error) => {
  console.error(error);
  console.error(doc.getElementById('accountMessage')?.textContent);
  process.exitCode = 1;
});
