/**
 * 好友（老端 `LayerFriend` / FGUI 包「好友」）移植的回归网。
 *
 * 分五段，各守一件事：
 *
 *   A. **判定口径**（`FriendTable`，只依赖零 import 的 `RequestGuard`）—— 老端这些判定散在
 *      `ModelFriend` / `LayerFriend` / `LayerFriendApply` / `LayerFriendGetEnd` 里
 *      （依赖 DI 容器 + FGUI 控制器 + 网络），没法单测；移植时全收敛成传参纯函数，
 *      本段是它们唯一的回归网。含三处**最容易静默失效**的：
 *        ① `可点性 ≠ 灰度`（次数用完时未赠送的也不可点，但**不置灰**）；
 *        ② 删除模式下 `showAction=false`（FGUI `btn` 的 `gearDisplay 展示删除界面=0`）；
 *        ③ `Group` 整组位移（FGUI `gearXY` 删除模式 +43/+6）。
 *   B. **资源口径**（`FriendArt` + `.png.meta`）—— 九宫格边框只存在 SpriteFrame 资源上，
 *      `.prefab` 表达不了 ⇒ 边框写进了 `.png.meta`，漏配就是「整张被拉伸」且**不报错**。
 *      `fd_check_bg` 那条曾把 `scale9grid` 的 **w** 当 **h** 用（`bottom` 算成 9、正确 12），
 *      本段用「中心格必须等于 scale9grid 的 w/h」这条判据把它钉死。
 *   C. **prefab 结构 + 几何**（三个 prefab）—— 脚本组件的 `__type__` 必须能从 `*.ts.meta`
 *      反解（防 cid 抄错成 `MissingScript`）；节点位置必须与 FGUI XML 反解出的画布像素一致。
 *      `Group` 是**中心锚点**，套「左上角」公式会整体偏半个组宽（116px）且两边都自洽。
 *   D. **数据管道接线**（源码文本）—— 三张表走 `CacheMgr`、14 个协议名、超时兜底、
 *      **`renderItemFn` 只绑一次**、两个子弹窗的 `nextPopupFrame`、入口白名单两处。
 *   E. **文案表**。
 *
 * 口径真源：
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/好友/组件/**` +
 *           `共用组件/组件/弹窗/组件_公共弹窗_新.xml` + `按钮/按钮_公用_9Gone.xml` +
 *           `页签/组件_弹窗_页签.xml` + `按钮/公用_按钮_勾选.xml`
 *   - 老端：`client/assets/script/app/game/ctrl/friend/**`（`LayerFriend*`）+
 *           `.../model/vo/Friend/ModelFriend.ts`
 *   - 配置：新项目 `assets/remoteRef/gameConfig.json`（`friend*` 7 键）+ `open.json`（refId=206）
 *
 * ⚠️ 与老端不同（理由见 `FriendTable.ts` / `FriendPage.ts` 文件头），本文件把它们当契约钉住，别当 bug 改回去：
 *      ① 两个子弹窗内容整体 +14/+9（老端只给「领取粮草」补了，申请列表那支在老端上是歪的）；
 *      ② 主弹窗按 720×1280 效果图升级为「木牌标题 + 三页签 + 统计条 + 圆角卡片列表」，
 *         复用 mail/chat 公共切图，好友专属增量切图 8 张（`friend_slice_spec_720x1280.md`）；
 *      ③ 行内私聊入口开启（`FRIEND_CHAT_AVAILABLE = true`，走 `ChatPage` 私聊频道）。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
    buildFriendRowView,
    blackRowButton,
    canGetEnd,
    canSendMore,
    countOfMax,
    countText,
    FRIEND_CONFIG_DEFAULTS,
    FRIEND_CONFIG_KEYS,
    FRIEND_TAB_COUNT,
    FRIEND_TAB_KEYS,
    formatDuration,
    friendAvatarFrameOf,
    friendFingerprint,
    friendRowButton,
    IFriendRow,
    IFriendRowTexts,
    leftTimes,
    normalizeFriendRow,
    normalizeFriendRows,
    onlineTextOf,
    parseFriendConfig,
    parseSearch,
    pickGetEndRows,
    pickPatchedCmd,
    readFriendCounters,
    resolveFriendLayout,
    rowButtonOf,
    rowsOfTab,
    sendTimesOf,
    sentCount,
    takenCount,
    usedTimesOf,
    FriendTab,
} from '../assets/script/app/friend/FriendTable';
import {
    FRIEND_ROW_GROUP_DELETE,
    FRIEND_ROW_GROUP_NORMAL,
    rowGroupPosition,
} from './fixtures/friend-row-layout';
import { FRIEND_ART_ROOT } from '../assets/script/app/ArtPaths';
import { COMMON_SPRITE_TYPE, COMMON_TINT } from '../assets/script/app/common/CommonArt';
import {
    FRIEND_ART,
    FRIEND_ART_SLICED,
    friendSpriteType,
    friendTint,
} from '../assets/script/app/friend/FriendArt';
import {
    FRIEND_ROW_TEXTS,
    FRIEND_TEXTS,
    formatText,
} from '../assets/script/app/friend/FriendTexts';
import { assetPath } from './helpers/asset-paths';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import * as FriendTable from '../assets/script/app/friend/FriendTable';
import * as FriendTexts from '../assets/script/app/friend/FriendTexts';
import { FriendRowEvent } from '../assets/script/app/friend/FriendEvents';
import { NetRequestStatus } from '../assets/script/app/net/RequestGuard';

// ============================================================
// 夹具
// ============================================================

function row(over: Partial<IFriendRow> = {}): IFriendRow {
    return {
        id: '1',
        name: '甲',
        level: 1,
        power: '100',
        avatarId: '',
        serverId: 0,
        online: false,
        lastOfflineMs: 0,
        todaySend: false,
        todayReceive: false,
        todayTake: false,
        ...over,
    };
}

const TEXTS: IFriendRowTexts = FRIEND_ROW_TEXTS;

function options(over: Partial<Parameters<typeof buildFriendRowView>[3]> = {}) {
    return {
        nowMs: 1_000_000,
        deleteMode: false,
        checked: false,
        applied: false,
        leftSendTimes: 3,
        leftGetTimes: 3,
        chatAvailable: true,
        ...over,
    };
}

// ============================================================
// A. 判定口径（`FriendTable` 纯函数）
// ============================================================

test('A1 `leftTimes` 钳到 0；非法值按 0 参与（负数 / NaN 不往界面上写）', () => {
    assert.equal(leftTimes(3, 1), 2);
    assert.equal(leftTimes(3, 3), 0);
    assert.equal(leftTimes(3, 5), 0, '超额用掉不能算出负数');
    assert.equal(leftTimes(Number.NaN, 1), 0);
    assert.equal(leftTimes(3, Number.NaN), 3, 'used 非法时按 0 算 ⇒ 剩余=上限');
    assert.deepEqual(sendTimesOf(3, 1), { left: 2, max: 3 });
    assert.deepEqual(sendTimesOf(Number.NaN, 0), { left: 0, max: 0 });
});

test('A2 四个页签的主按钮语义：list 可领取优先于赠送 / add 跟 applied / black 恒移除', () => {
    assert.deepEqual(friendRowButton(row({ todaySend: false })), { key: 'gift', gray: false });
    assert.deepEqual(friendRowButton(row({ todaySend: true })), { key: 'gifted', gray: true });
    assert.deepEqual(friendRowButton(row({ todayReceive: true })), { key: 'claim', gray: false });
    assert.deepEqual(
        friendRowButton(row({ todaySend: true, todayReceive: true, todayTake: false })),
        { key: 'claim', gray: false },
        '有可领取的体力时主按钮让位给「领体力」',
    );
    assert.deepEqual(
        friendRowButton(row({ todaySend: true, todayReceive: true, todayTake: true })),
        { key: 'gifted', gray: true },
        '领完之后回落到赠送口径',
    );
    assert.deepEqual(applyRowButton2(false), { key: 'apply', gray: false });
    assert.deepEqual(applyRowButton2(true), { key: 'applied', gray: true });
    assert.deepEqual(blackRowButton(), { key: 'remove', gray: false });

    // 收口入口 `rowButtonOf` 与三个分支逐个一致
    assert.deepEqual(rowButtonOf(FriendTab.List, row({ todaySend: true }), false), { key: 'gifted', gray: true });
    assert.deepEqual(rowButtonOf(FriendTab.Add, row(), true), { key: 'applied', gray: true });
    assert.deepEqual(rowButtonOf(FriendTab.Black, row(), true), { key: 'remove', gray: false });
});

/** 局部包装：`applyRowButton` 名字与「页签 add」太像，读起来容易串。 */
function applyRowButton2(applied: boolean) {
    return rowButtonOf(FriendTab.Add, row(), applied);
}

test('A3 ⚠️ `canSendMore` 是 `> 0` —— 与 `gray` **不是一回事**（次数用完≠置灰）', () => {
    assert.equal(canSendMore(1), true);
    assert.equal(canSendMore(0), false, '次数用完 ⇒ 未赠送的也不可点');
    assert.equal(canSendMore(-1), false);

    // 同一个「未赠送」行：`gray=false` 但次数为 0 时 `actionEnabled=false`
    const view = buildFriendRowView(FriendTab.List, row({ todaySend: false }), TEXTS, options({ leftSendTimes: 0 }));
    assert.equal(view.actionGray, false, '按钮不置灰');
    assert.equal(view.actionEnabled, false, '但点不动');
});

test('A4 ⚠️ `pickGetEndRows` 只留 `todayReceive && !todayTake`', () => {
    const rows = [
        row({ id: '1', todayReceive: true, todayTake: false }),
        row({ id: '2', todayReceive: true, todayTake: true }),
        row({ id: '3', todayReceive: false, todayTake: false }),
    ];
    assert.deepEqual(pickGetEndRows(rows).map((r) => r.id), ['1']);
});

test('A5 ⚠️ `canGetEnd` = 有可领 **且** 次数没满（只有一半条件都是错的红点）', () => {
    const oneWaiting = [row({ id: '1', todayReceive: true, todayTake: false })];
    const allTaken = [row({ id: '1', todayReceive: true, todayTake: true })];
    const none = [row({ id: '1' })];

    assert.equal(canGetEnd(oneWaiting, 3), true);
    assert.equal(canGetEnd(none, 3), false, '没人可领 ⇒ 不亮');
    assert.equal(canGetEnd(allTaken, 3), false, '领完了 ⇒ 不亮');
    // 「有人可领」但次数已满 —— 老端 `taked < maxTake` 这一半
    assert.equal(canGetEnd([...allTaken, ...oneWaiting], 1), false, '已领 1 次 + 上限 1 ⇒ 不亮');
    assert.equal(canGetEnd([...allTaken, ...oneWaiting], 2), true, '上限 2 ⇒ 还能再领一个');
});

test('A6 `sentCount` / `takenCount` 与 `usedTimesOf` 的分页签口径', () => {
    const rows = [
        row({ id: '1', todaySend: true, todayReceive: true, todayTake: true }),
        row({ id: '2', todaySend: false, todayReceive: true, todayTake: false }),
        row({ id: '3', todaySend: true }),
    ];
    assert.equal(sentCount(rows), 2);
    assert.equal(takenCount(rows), 1, '只数「收到且已领」的');
    // 列表页签看赠送、其它页签看领取
    assert.equal(usedTimesOf(FriendTab.List, rows), 2);
    assert.equal(usedTimesOf(FriendTab.Add, rows), 1);
    assert.equal(usedTimesOf(FriendTab.Black, rows), 1);
});

test('A7 `countOfMax` / `countText`：负数与 NaN 一律收成 0（不写进界面）', () => {
    assert.deepEqual(countOfMax(3, 50), { current: 3, max: 50 });
    assert.deepEqual(countOfMax(-1, -5), { current: 0, max: 0 });
    assert.deepEqual(countOfMax(Number.NaN, 50), { current: 0, max: 50 });
    assert.deepEqual(countOfMax(3.9, 50.9), { current: 3, max: 50 }, '取整');
    assert.equal(countText(FRIEND_TEXTS.templates.friendCount, 3, 50), '3/50');
    assert.equal(countText(FRIEND_TEXTS.templates.blackCount, 0, 20), '0/20');
});

test('A8 `formatDuration` 四档：天/小时/分/秒', () => {
    assert.equal(formatDuration(0), '0秒');
    assert.equal(formatDuration(59), '59秒');
    assert.equal(formatDuration(60), '1分');
    assert.equal(formatDuration(3599), '59分');
    assert.equal(formatDuration(3600), '1小时');
    assert.equal(formatDuration(3660), '1小时1分');
    assert.equal(formatDuration(86399), '23小时59分');
    assert.equal(formatDuration(86400), '1天');
    assert.equal(formatDuration(90000), '1天1小时');
    assert.equal(formatDuration(-5), '0秒', '负数按 0');
});

test('A9 ⚠️ `onlineTextOf`：在线给固定语义；`lastOfflineTime = 0`（服务端没下来）给空串', () => {
    assert.deepEqual(onlineTextOf(row({ online: true }), 1_000_000), { kind: 'online' });
    assert.deepEqual(
        onlineTextOf(row({ online: false, lastOfflineMs: 1_000_000 - 120_000 }), 1_000_000),
        { kind: 'offline', text: '2分' },
    );
    // `lastOfflineTime = 0` ⇒ gap 是「1970 到现在」，必须给空串而不是「14000天」
    assert.deepEqual(onlineTextOf(row({ online: false, lastOfflineMs: 0 }), 1_000_000), { kind: 'offline', text: '' });
    // 服务端时间跑到未来（时钟不同步）⇒ 同样给空串
    assert.deepEqual(
        onlineTextOf(row({ online: false, lastOfflineMs: 2_000_000 }), 1_000_000),
        { kind: 'offline', text: '' },
    );
});

test('A10 `parseSearch`：纯数字按 id、否则按名；搜自己直接 `self`（老端当场拦）', () => {
    assert.deepEqual(parseSearch('', '7', '我'), { kind: 'empty' });
    assert.deepEqual(parseSearch('   ', '7', '我'), { kind: 'empty' });
    assert.deepEqual(parseSearch('123', '7', '我'), { kind: 'id', id: '123' });
    assert.deepEqual(parseSearch(' 123 ', '7', '我'), { kind: 'id', id: '123' }, '先 trim');
    assert.deepEqual(parseSearch('18446744073709551615', '7', '我'), { kind: 'id', id: '18446744073709551615' }, 'uint64 不丢精度');
    assert.deepEqual(parseSearch('7', '7', '我'), { kind: 'self' }, 'id = 自己');
    assert.deepEqual(parseSearch('我', '7', '我'), { kind: 'self' }, '名字 = 自己');
    assert.deepEqual(parseSearch('甲', '7', '我'), { kind: 'name', name: '甲' });
    assert.deepEqual(parseSearch('007', '7', '我'), { kind: 'name', name: '007' }, '前导零按名字搜');
    assert.deepEqual(parseSearch('1e3', '7', '我'), { kind: 'name', name: '1e3' });
    assert.deepEqual(parseSearch('12abc', '7', '我'), { kind: 'name', name: '12abc' });
    assert.deepEqual(parseSearch('-1', '7', '我'), { kind: 'name', name: '-1' }, '负数不当 id');
    assert.deepEqual(parseSearch('1.5', '7', '我'), { kind: 'name', name: '1.5' }, '小数不当 id');
});

test('A11 `rowsOfTab`：三个页签各取各的数据源（页面不散落 switch）', () => {
    const source = {
        friendRows: [row({ id: 'f' })],
        suggestRows: [row({ id: 's' })],
        blackRows: [row({ id: 'b' })],
    };
    assert.deepEqual(rowsOfTab(FriendTab.List, source).map((r) => r.id), ['f']);
    assert.deepEqual(rowsOfTab(FriendTab.Add, source).map((r) => r.id), ['s']);
    assert.deepEqual(rowsOfTab(FriendTab.Black, source).map((r) => r.id), ['b']);
});

test('A12 `normalizeFriendRow`：`Long` 形状归一化成十进制字符串；认不出 id ⇒ null', () => {
    // protobuf 的 `uint64` 在运行时是 `Long` 对象（不是 number）—— 认 `toString()`
    const long = { toString: () => '18446744073709551615' };
    const parsed = normalizeFriendRow({
        friendId: long,
        name: '甲',
        level: 12,
        power: 98765,
        img: long,
        serverId: 3,
        selectServerId: 12,
        online: true,
        lastOfflineTime: 1700000000000,
        todaySend: true,
        todayReceive: true,
        todayTake: false,
    });
    assert.ok(parsed);
    assert.equal(parsed!.id, '18446744073709551615', 'uint64 超 2^53 也不能丢精度');
    assert.equal(parsed!.power, '98765');
    assert.equal(parsed!.avatarId, '18446744073709551615');
    assert.equal(parsed!.serverId, 12, '优先取 selectServerId');
    assert.equal(parsed!.level, 12);
    assert.equal(parsed!.online, true);
    assert.equal(normalizeFriendRow({ friendId: '2', serverId: 5, selectServerId: 0 })!.serverId, 5, 'selectServerId 为 0 时回落 serverId');
    assert.equal(normalizeFriendRow({ friendId: '3' })!.serverId, 0, '两项均缺省为 0');

    // 缺 friendId ⇒ null（认不出身份的行不能进列表，复用时会串行）
    assert.equal(normalizeFriendRow({ name: '甲' }), null);
    assert.equal(normalizeFriendRow({ friendId: '' }), null);
    assert.equal(normalizeFriendRow(null), null);
    assert.equal(normalizeFriendRow('甲'), null, '非对象');
});

test('A13 ⚠️ `normalizeFriendRow`：`online` 缺省按**离线**算（缺省按在线会撒假的「在线」标）', () => {
    const parsed = normalizeFriendRow({ friendId: '1' });
    assert.ok(parsed);
    assert.equal(parsed!.online, false);
    assert.equal(parsed!.todaySend, false);
    assert.equal(parsed!.todayReceive, false);
    assert.equal(parsed!.todayTake, false);
    // 只认严格 `true`（服务端可能给 0/1 之外的形状）
    assert.equal(normalizeFriendRow({ friendId: '1', online: 1 })!.online, false);
    assert.equal(normalizeFriendRow({ friendId: '1', online: true })!.online, true);
});

test('A14 `normalizeFriendRows`：跳过非法项、非数组给空数组（不抛）', () => {
    const list = normalizeFriendRows([{ friendId: '1' }, { name: '无 id' }, null, { friendId: '2' }]);
    assert.deepEqual(list.map((r) => r.id), ['1', '2']);
    assert.deepEqual(normalizeFriendRows([]), []);
    assert.deepEqual(normalizeFriendRows(null as unknown as unknown[]), []);
    assert.deepEqual(normalizeFriendRows(undefined as unknown as unknown[]), []);
});

test('A15 ⚠️ 本地补丁三态：没补丁用缓存 / 指纹没变用补丁 / 指纹变了丢补丁', () => {
    const cached = { friendId: '1', todayReceive: true, todayTake: false };
    const fromRsp = { friendId: '1', todayReceive: true, todayTake: true };
    const print = friendFingerprint(cached);
    assert.ok(print.length > 0, '指纹不能是空串（空串会和「缓存里没有」混淆）');
    assert.equal(friendFingerprint(null), '');
    assert.notEqual(friendFingerprint(cached), friendFingerprint(fromRsp), '内容变了指纹必须变');

    // ① 没有补丁
    assert.deepEqual(pickPatchedCmd(cached, null), { cmd: cached, dropPatch: false });
    // ② 有补丁、缓存行没变 ⇒ 用补丁（Rsp 是唯一数据源）
    assert.deepEqual(
        pickPatchedCmd(cached, { cmd: fromRsp, baseFingerprint: print }),
        { cmd: fromRsp, dropPatch: false },
    );
    // ③ 有补丁、缓存行变了（服务端推过） ⇒ 用缓存并丢补丁
    const pushed = { friendId: '1', todaySend: true, todayReceive: false, todayTake: false };
    assert.deepEqual(
        pickPatchedCmd(pushed, { cmd: fromRsp, baseFingerprint: print }),
        { cmd: pushed, dropPatch: true },
    );
    // 「打补丁时缓存里没有这一条」= 空指纹：缓存仍是空 ⇒ 继续用补丁
    assert.equal(pickPatchedCmd(cached, { cmd: fromRsp, baseFingerprint: '' }).dropPatch, true);
});

test('A16 `parseFriendConfig`：7 个 `friend*` 键；缺项取兜底（全 0，对齐老端 `.value || 0`）', () => {
    assert.deepEqual(Object.values(FRIEND_CONFIG_KEYS), [
        'friendMaxCount', 'friendBlackMaxCount', 'friendApplyMaxCount',
        'friendSendEndTimes', 'friendTakeEndTimes', 'friendAddEndPerTime', 'friendSuggestPerPage',
    ]);
    const parsed = parseFriendConfig([
        { key: 'friendMaxCount', value: '50' },
        { key: 'friendTakeEndTimes', value: 10 },
        { key: 'friendAddEndPerTime', value: 5 },
        { key: '无关键', value: 999 },
    ]);
    assert.deepEqual(parsed, {
        maxFriends: 50,
        maxBlacks: 0,
        maxApplies: 0,
        sendEndTimes: 0,
        takeEndTimes: 10,
        endPerTime: 5,
        suggestPerPage: 0,
    });
    assert.deepEqual(parseFriendConfig([]), FRIEND_CONFIG_DEFAULTS);
    assert.deepEqual(parseFriendConfig(null as unknown as unknown[]), FRIEND_CONFIG_DEFAULTS);
    // 空串 = 缺项（老端 `|| 0` 会把 '' 当 0，这里同样不能把 '' 当数字）
    assert.equal(parseFriendConfig([{ key: 'friendMaxCount', value: '' }]).maxFriends, 0);
});

test('A17 `readFriendCounters`：字段缺失给 `null`（交给调用方退回列表统计口径）', () => {
    assert.deepEqual(readFriendCounters({ sendFriendEndCount: 2, takeFriendEndCount: 1 }), { sent: 2, taken: 1 });
    assert.deepEqual(readFriendCounters({}), { sent: null, taken: null }, '缺失必须是 null，不是 0');
    assert.deepEqual(readFriendCounters({ sendFriendEndCount: 0 }), { sent: 0, taken: null }, '0 是有效值');
    assert.deepEqual(readFriendCounters(null), { sent: null, taken: null });
});

test('A18 ⚠️ `buildFriendRowView` 的 list 分支：置灰 / 可点 / 领体力优先 / 在线文案 / 删除模式显隐', () => {
    const me = row({ name: '甲', level: 9, power: '12345', avatarId: '77', online: true });

    const normal = buildFriendRowView(FriendTab.List, me, TEXTS, options());
    assert.equal(normal.actionText, '赠体力');
    assert.equal(normal.actionColor, 'green');
    assert.equal(normal.actionGray, false);
    assert.equal(normal.actionEnabled, true);
    assert.equal(normal.powerText, '战力 12345');
    assert.equal(normal.level, '9');
    assert.equal(normal.durationText, '在线');
    assert.equal(normal.showOnlineDot, true);
    assert.equal(normal.online, true);
    assert.equal(normal.showChat, true, 'chatAvailable=true 且非删除模式 ⇒ 显示');
    assert.equal(normal.showAction, true);
    assert.equal(normal.showCheck, false);
    assert.equal(normal.showDelete, false);
    assert.equal(normal.endNumText, '', '只有「领取体力」弹窗的行才有体力数');

    const gifted = buildFriendRowView(FriendTab.List, row({ todaySend: true }), TEXTS, options());
    assert.equal(gifted.actionText, '已赠送');
    assert.equal(gifted.actionGray, true);
    assert.equal(gifted.actionEnabled, false);

    // 收到体力但还没领 ⇒ 黄底「领体力」，不再显示赠送
    const claim = buildFriendRowView(
        FriendTab.List,
        row({ todaySend: true, todayReceive: true, todayTake: false }),
        TEXTS,
        options(),
    );
    assert.equal(claim.actionText, '领体力');
    assert.equal(claim.actionColor, 'yellow');
    assert.equal(claim.actionGray, false);
    assert.equal(claim.actionEnabled, true, '还有领取次数时可点');
    const claimMax = buildFriendRowView(
        FriendTab.List,
        row({ todayReceive: true, todayTake: false }),
        TEXTS,
        options({ leftGetTimes: 0 }),
    );
    assert.equal(claimMax.actionGray, false, '领取次数用完也不置灰（与 A3 同口径）');
    assert.equal(claimMax.actionEnabled, false, '但点不动');

    // 战力空串 ⇒ '0'（不是「战力 」后面空着）
    assert.equal(buildFriendRowView(FriendTab.List, row({ power: '' }), TEXTS, options()).powerText, '战力 0');
    // 离线给时长文案
    assert.equal(
        buildFriendRowView(
            FriendTab.List,
            row({ online: false, lastOfflineMs: 10_000_000 - 3_600_000 }),
            TEXTS,
            options({ nowMs: 10_000_000 }),
        ).durationText,
        '1小时前',
    );
    assert.equal(
        buildFriendRowView(FriendTab.List, row({ online: false }), TEXTS, options()).online,
        false,
    );

    // ---- 删除模式：主按钮 + 私聊隐藏，勾选框 + 删除按钮出现 ----
    const deleting = buildFriendRowView(FriendTab.List, me, TEXTS, options({ deleteMode: true, checked: true }));
    assert.equal(deleting.showAction, false);
    assert.equal(deleting.actionText, '赠体力', '文案字段仍然给（节点只是隐藏）');
    assert.equal(deleting.showCheck, true);
    assert.equal(deleting.showDelete, true);
    assert.equal(deleting.checkSelected, true);
    assert.equal(deleting.showChat, false);

    // ---- 没有聊天模块时「私聊」根本不显示 ----
    assert.equal(buildFriendRowView(FriendTab.List, me, TEXTS, options({ chatAvailable: false })).showChat, false);
    // 非好友列表页签永远不显示私聊（`页签=0` 这个条件）
    assert.equal(buildFriendRowView(FriendTab.Add, me, TEXTS, options()).showChat, false);
});

test('A19 `buildFriendRowView`：add / black / take 三个分支的按钮、配色与头像框差异', () => {
    const me = row();

    const add = buildFriendRowView(FriendTab.Add, me, TEXTS, options({ applied: false }));
    assert.equal(add.actionText, '申请');
    assert.equal(add.actionColor, 'green');
    assert.equal(add.actionGray, false);
    assert.equal(add.actionEnabled, true);
    assert.equal(add.powerText, '战力：100');
    assert.equal(add.showAction, true, '申请列表项没有「展示删除界面」controller ⇒ 一直显示');
    assert.equal(add.showOnlineDot, false, '在线点只在好友列表页签显示');
    assert.equal(add.durationText, '', '在线时长只有好友列表页签显示');
    assert.notEqual(add.frameColor, 'muted', '非黑名单头像框不进置灰态');
    assert.equal(
        buildFriendRowView(FriendTab.Add, me, TEXTS, options({ applied: true })).actionText,
        '已申请',
    );

    const black = buildFriendRowView(FriendTab.Black, row({ todaySend: true }), TEXTS, options({ leftSendTimes: 0 }));
    assert.equal(black.actionText, '移出');
    assert.equal(black.actionColor, 'tan');
    assert.equal(black.actionGray, false);
    assert.equal(black.actionEnabled, true, '黑名单行不看赠送次数');
    assert.equal(black.showAction, true);
    assert.equal(black.frameColor, 'muted', '黑名单头像框固定低饱和灰框');
    assert.equal(black.durationText, '已屏蔽');
    assert.equal(black.powerText, '战力 100');

    const take = buildFriendRowView('take', me, TEXTS, options({ endNum: 6 }));
    assert.equal(take.actionText, '领取');
    assert.equal(take.actionColor, 'green');
    assert.equal(take.actionGray, false);
    assert.equal(take.actionEnabled, true, '领取弹窗只列可领的人 ⇒ 恒可点');
    assert.equal(take.powerText, '战力：100');
    assert.equal(take.endNumText, '体力数:6');
    assert.equal(buildFriendRowView('take', me, TEXTS, options()).endNumText, '体力数:0', '没传 endNum 按 0');

    // 好友列表三色：可领 = yellow、已赠送置灰、其余 green
    const listGift = buildFriendRowView(FriendTab.List, row({ todaySend: false }), TEXTS, options());
    assert.equal(listGift.actionColor, 'green');
    assert.notEqual(listGift.frameColor, 'muted');
});

test('A20 ⚠️ `rowGroupPosition`：删除模式整组右移到 `DeleteGroupAnchor`（x=40）', () => {
    // 与 `Friend.prefab` 里 `RowTemplate/DeleteGroupAnchor` 的本地坐标一致
    assert.deepEqual(FRIEND_ROW_GROUP_NORMAL, { x: 0, y: 0 });
    assert.deepEqual(FRIEND_ROW_GROUP_DELETE, { x: 40, y: 0 });
    assert.deepEqual(rowGroupPosition(false), FRIEND_ROW_GROUP_NORMAL);
    assert.deepEqual(rowGroupPosition(true), FRIEND_ROW_GROUP_DELETE);
    assert.equal(FRIEND_ROW_GROUP_DELETE.x - FRIEND_ROW_GROUP_NORMAL.x, 40);
    assert.equal(FRIEND_ROW_GROUP_DELETE.y - FRIEND_ROW_GROUP_NORMAL.y, 0);
});

test('A21 ⚠️ `resolveFriendLayout`：三页签 × 删除模式全表', () => {
    const texts = {
        friendCount: FRIEND_TEXTS.templates.friendCount,
        blackCount: FRIEND_TEXTS.templates.blackCount,
        sendTimes: FRIEND_TEXTS.templates.sendTimes,
        removeSelect: FRIEND_TEXTS.templates.removeSelect,
        batchRemove: FRIEND_TEXTS.buttons.removeMode,
        batchRemoveBack: FRIEND_TEXTS.buttons.removeModeBack,
    };
    const base = {
        friendCount: 3, friendMax: 50, blackCount: 1, blackMax: 20,
        removeCount: 2, leftSendTimes: 4, leftGetTimes: 1, texts,
    };

    // ---- 页签 0 · 非删除模式 ----
    const list = resolveFriendLayout({ ...base, tab: FriendTab.List, deleteMode: false });
    assert.deepEqual(list, {
        showFriendCount: true,
        friendCountText: '3/50',
        showBlackCount: false,
        blackCountText: '',
        showSendTimes: true,
        sendTimesText: '4次',
        showRemoveCount: false,
        removeCountText: '已选择 2 人',
        showBatchRemove: true,
        batchRemoveText: '管理',
        showSendOneKey: true,
        showGetEnd: true,
        showRemoveOneKey: false,
        showRefresh: false,
        showApplyList: false,
        showTagRow: false,
        showSearch: false,
    });

    // ---- 页签 0 · 删除模式：一键赠送/领取 换成 一键删除；管理切「返回」 ----
    const deleting = resolveFriendLayout({ ...base, tab: FriendTab.List, deleteMode: true });
    assert.equal(deleting.showSendTimes, false, '赠送次数文案在删除模式隐藏');
    assert.equal(deleting.showRemoveCount, true);
    assert.equal(deleting.batchRemoveText, '返回');
    assert.equal(deleting.showSendOneKey, false);
    assert.equal(deleting.showGetEnd, false);
    assert.equal(deleting.showRemoveOneKey, true);
    assert.equal(deleting.showFriendCount, true, '好友数不受删除模式影响');
    assert.equal(deleting.showTagRow, false);

    // ---- 页签 1 · 添加好友 ----
    const add = resolveFriendLayout({ ...base, tab: FriendTab.Add, deleteMode: false });
    assert.equal(add.showFriendCount, false);
    assert.equal(add.showRefresh, true);
    assert.equal(add.showApplyList, true);
    assert.equal(add.showSearch, true);
    assert.equal(add.showTagRow, true, '推荐好友标题行只在添加好友页签显示');
    assert.equal(add.showBatchRemove, false, '批量删除只在页签 0');
    assert.equal(add.showSendOneKey, false);

    // ---- 页签 2 · 黑名单 ----
    const black = resolveFriendLayout({ ...base, tab: FriendTab.Black, deleteMode: false });
    assert.equal(black.showBlackCount, true);
    assert.equal(black.blackCountText, '1/20');
    assert.equal(black.showFriendCount, false);
    assert.equal(black.showBatchRemove, false);
    assert.equal(black.showRefresh, false);
    assert.equal(black.showTagRow, false);

    // 每个页签都恰好有一组「按钮」可见（防漏配成「哪个页签都没按钮」）
    for (const tab of [FriendTab.List, FriendTab.Add, FriendTab.Black]) {
        const one = resolveFriendLayout({ ...base, tab, deleteMode: false });
        assert.ok(one.showBatchRemove || one.showRefresh || one.showBlackCount);
    }
});

test('A22 页签常量与枚举一致（`FRIEND_TAB_COUNT` 是 prefab 里页签数的判据）', () => {
    assert.deepEqual(FRIEND_TAB_KEYS, ['list', 'add', 'black']);
    assert.equal(FRIEND_TAB_COUNT, 3);
    assert.equal(FriendTab.List, 0);
    assert.equal(FriendTab.Add, 1);
    assert.equal(FriendTab.Black, 2);
    assert.deepEqual([...FRIEND_TEXTS.tabLabels], ['好友列表', '添加好友', '黑名单']);
    assert.equal(FRIEND_TEXTS.tabLabels.length, FRIEND_TAB_COUNT, '文案条数必须等于页签数');
});

test('A23 `friendAvatarFrameOf`：同 id 稳定落在蓝/红/绿三色，黑名单固定 muted', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 24; i++) {
        const color = friendAvatarFrameOf(row({ id: `friend-${i}` }), false);
        assert.ok(['blue', 'red', 'green'].includes(color), `非黑名单头像框不能是 ${color}`);
        assert.equal(color, friendAvatarFrameOf(row({ id: `friend-${i}` }), false), '同一 id 必须稳定同色');
        seen.add(color);
    }
    assert.ok(seen.size >= 2, '多个 id 应能分到不同颜色（否则头像框轮转失效）');
    assert.equal(friendAvatarFrameOf(row({ id: 'friend-0' }), true), 'muted');
});

// ============================================================
// B. 资源口径
// ============================================================

const ART_DIR = assetPath('image/friend');
const MAIL_DIR = assetPath('image/mail');
const CHAT_DIR = assetPath('image/chat');
const COMMON_BTN_DIR = assetPath('image/common/ui/button');

interface IArtEntry {
    readonly root: string;
    readonly name: string;
}

/** 好友界面用到的全部静态图：10 张专属增量切图 + mail/chat/common 复用图。 */
const ART_ENTRIES: readonly IArtEntry[] = [
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.summaryBar },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.quickChat },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.deleteFriend },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.blacklistIcon },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.friendsIcon },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.refreshIcon },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.searchIcon },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.frameMuted },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.checkBg },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.sep },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.scrollTrack },
    { root: FRIEND_ART_ROOT, name: FRIEND_ART.scrollThumb },
    { root: FRIEND_ART.panelBgRoot, name: FRIEND_ART.panelBg },
    { root: FRIEND_ART.titleBgRoot, name: FRIEND_ART.titleBg },
    { root: FRIEND_ART.listBgRoot, name: FRIEND_ART.listBg },
    { root: FRIEND_ART.rowBgRoot, name: FRIEND_ART.rowBg },
    { root: FRIEND_ART.staminaBoltRoot, name: FRIEND_ART.staminaBolt },
    { root: FRIEND_ART.primaryRoot, name: FRIEND_ART.btnBluePrimary },
    { root: FRIEND_ART.primaryRoot, name: FRIEND_ART.btnYellowPrimary },
    { root: FRIEND_ART.primaryRoot, name: FRIEND_ART.btnGreenPrimary },
    { root: FRIEND_ART.tanRoot, name: FRIEND_ART.btnTanSecondary },
    { root: FRIEND_ART.tabRoot, name: FRIEND_ART.tabOn },
    { root: FRIEND_ART.tabRoot, name: FRIEND_ART.tabOff },
    { root: FRIEND_ART.inputBgRoot, name: FRIEND_ART.inputBg },
    { root: FRIEND_ART.frameRoot, name: FRIEND_ART.frameBlue },
    { root: FRIEND_ART.frameRoot, name: FRIEND_ART.frameRed },
    { root: FRIEND_ART.frameRoot, name: FRIEND_ART.frameGreen },
    { root: FRIEND_ART.badgeRoot, name: FRIEND_ART.badgeLevel },
    { root: FRIEND_ART.badgeRoot, name: FRIEND_ART.badgeRedDot },
    { root: FRIEND_ART.badgeRoot, name: FRIEND_ART.dotOnline },
    { root: FRIEND_ART.badgeRoot, name: FRIEND_ART.dotOffline },
    { root: 'image/common/ui/close', name: 'btn_close_red' },
];

/** 本包 10 张增量切图的原始尺寸（`friend_slice_spec_720x1280.md` + 滚动条切片）。 */
const NEW_SLICE_DIMS: Readonly<Record<string, readonly [number, number]>> = {
    bg_summary_bar: [240, 88],
    icon_friends_group: [48, 42],
    btn_quick_chat: [52, 52],
    icon_search: [34, 34],
    icon_refresh: [28, 28],
    icon_blacklist_box: [60, 60],
    btn_delete_friend: [52, 52],
    avatar_frame_muted: [84, 84],
    scroll_track: [11, 44],
    scroll_thumb: [7, 44],
};

test('B1 新切图与复用图齐（少一张就是一个白框，且**不报错**）', () => {
    assert.equal(FRIEND_ART_ROOT, 'image/friend', 'loadArt 的 root 不能带 `resources/` 前缀');
    const missing: string[] = [];
    const noMeta: string[] = [];
    for (const { root, name } of ART_ENTRIES) {
        const dir = assetPath(root);
        if (!existsSync(`${dir}/${name}.png`)) missing.push(`${root}/${name}`);
        if (!existsSync(`${dir}/${name}.png.meta`)) noMeta.push(`${root}/${name}`);
    }
    assert.deepEqual(missing, [], `缺图：${missing.join(', ')}`);
    assert.deepEqual(noMeta, [], `缺 .png.meta（编辑器不会给 uuid ⇒ 图片打不开）：${noMeta.join(', ')}`);
});

test('B2 ⚠️ 九宫格：边框必须落在 `.png.meta`，且中心格 = `scale9grid` 的 w/h', () => {
    // name: [目录, rawW, rawH, top, bottom, left, right, packable]
    const EXPECT_SLICED: Readonly<Record<string, readonly [string, number, number, number, number, number, number, boolean]>> = {
        bg: [assetPath('image/common/ui/panel'), 101, 126, 73, 49, 48, 49, true],
        fd_list_bg: [ART_DIR, 120, 120, 24, 24, 24, 24, false],
        bg_item_card: [MAIL_DIR, 200, 236, 28, 28, 28, 28, false],
        btn_cancel_blue: [COMMON_BTN_DIR, 90, 90, 24, 20, 40, 44, true],
        btn_primary_yellow: [COMMON_BTN_DIR, 90, 90, 24, 20, 40, 44, true],
        btn_secondary_green: [COMMON_BTN_DIR, 90, 90, 24, 20, 40, 44, true],
        btn_tan_secondary: [MAIL_DIR, 120, 48, 14, 14, 18, 18, false],
        bg_summary_bar: [ART_DIR, 240, 88, 20, 20, 24, 24, false],
        fd_check_bg: [ART_DIR, 39, 39, 13, 12, 10, 12, false],
        scroll_track: [ART_DIR, 11, 44, 10, 10, 5, 5, false],
        scroll_thumb: [ART_DIR, 7, 44, 10, 10, 3, 3, false],
        tab_selected: [CHAT_DIR, 132, 54, 16, 16, 22, 22, true],
        tab_normal: [CHAT_DIR, 132, 50, 16, 16, 22, 22, true],
        bg_input_field: [CHAT_DIR, 300, 54, 14, 14, 18, 18, true],
    };
    assert.deepEqual([...FRIEND_ART_SLICED].sort(), Object.keys(EXPECT_SLICED).sort(), 'SLICED 表与期望表必须同一批');

    const failures: string[] = [];
    for (const [name, want] of Object.entries(EXPECT_SLICED)) {
        const [dir, rawW, rawH, top, bottom, left, right, packable] = want;
        const meta = JSON.parse(readFileSync(`${dir}/${name}.png.meta`, 'utf8')) as {
            subMetas: Record<string, { userData: Record<string, unknown> }>;
        };
        const ud = meta.subMetas.f9941?.userData;
        assert.ok(ud, `${name} 缺 subMetas.f9941.userData`);
        const got = ['rawWidth', 'rawHeight', 'borderTop', 'borderBottom', 'borderLeft', 'borderRight']
            .map((key) => Number(ud![key] ?? 0));
        const [gRawW, gRawH, gTop, gBottom, gLeft, gRight] = got;
        if (gRawW !== rawW || gRawH !== rawH) {
            failures.push(`${name} 原生尺寸 ${gRawW}×${gRawH}，期望 ${rawW}×${rawH}`);
        }
        if (gTop !== top || gBottom !== bottom || gLeft !== left || gRight !== right) {
            failures.push(`${name} 边框 T${gTop}/B${gBottom}/L${gLeft}/R${gRight}，期望 T${top}/B${bottom}/L${left}/R${right}`);
        }
        if (gRawW - gLeft - gRight <= 0 || gRawH - gTop - gBottom <= 0) {
            failures.push(`${name} 边框吃掉了整张图（中心格 ≤ 0）`);
        }
        if (ud!.packable !== packable) {
            failures.push(`${name} 的 packable 应为 ${String(packable)}（现为 ${String(ud!.packable)}）`);
        }
    }
    assert.deepEqual(failures, [], `九宫格配置不对：\n${failures.join('\n')}`);
});

test('B3 8 张增量切图原生尺寸与 spec 一致，且不做 auto-trim（避免多一次等比缩放）', () => {
    const failures: string[] = [];
    for (const [name, [w, h]] of Object.entries(NEW_SLICE_DIMS)) {
        const meta = JSON.parse(readFileSync(`${ART_DIR}/${name}.png.meta`, 'utf8')) as {
            subMetas: Record<string, { userData: Record<string, unknown> }>;
        };
        const ud = meta.subMetas.f9941?.userData;
        if (!ud) {
            failures.push(`${name} 缺 subMetas.f9941.userData`);
            continue;
        }
        if (ud.rawWidth !== w || ud.rawHeight !== h) {
            failures.push(`${name} 原生尺寸 ${String(ud.rawWidth)}×${String(ud.rawHeight)}，期望 ${w}×${h}`);
        }
        if (ud.trimType !== 'none' || ud.width !== w || ud.height !== h) {
            failures.push(`${name} 被裁切：trimType=${String(ud.trimType)} ${String(ud.width)}×${String(ud.height)}`);
        }
    }
    assert.deepEqual(failures, [], failures.join('\n'));
});

test('B4 `FRIEND_ART` 共享映射 / `friendSpriteType` / `friendTint` 查表入口', () => {
    assert.equal(COMMON_SPRITE_TYPE.SIMPLE, 0);
    assert.equal(COMMON_SPRITE_TYPE.SLICED, 1);
    for (const name of FRIEND_ART_SLICED) assert.equal(friendSpriteType(name), 1, `${name} 必须是 SLICED`);
    for (const name of [
        FRIEND_ART.quickChat, FRIEND_ART.deleteFriend, FRIEND_ART.blacklistIcon, FRIEND_ART.friendsIcon,
        FRIEND_ART.refreshIcon, FRIEND_ART.searchIcon, FRIEND_ART.frameMuted, FRIEND_ART.frameBlue,
        FRIEND_ART.badgeLevel, FRIEND_ART.dotOnline, FRIEND_ART.dotOffline,
    ]) {
        assert.equal(friendSpriteType(name), 0, `${name} 是原尺寸图，不该拉伸`);
        assert.ok(!FRIEND_ART_SLICED.has(name), `${name} 不该出现在 SLICED 表里`);
    }
    assert.equal(friendSpriteType('不存在的图'), 0);

    assert.equal(FRIEND_ART.panelBgRoot, 'image/common/ui/panel', '弹窗底框统一复用公共面板');
    assert.equal(FRIEND_ART.listBgRoot, FRIEND_ART_ROOT, '列表凹槽为好友专属素材');
    assert.equal(FRIEND_ART.titleBgRoot, 'image/common/ui/panel', '标题木牌统一复用公共标题板');
    assert.equal(FRIEND_ART.rowBgRoot, 'image/mail', '好友卡片复用邮件的描边卡片');
    assert.equal(FRIEND_ART.tabRoot, 'image/chat', '页签、输入框和徽标复用 chat 包');
    assert.equal(FRIEND_ART.frameRoot, FRIEND_ART_ROOT, '好友使用圆形头像框');
    assert.equal(FRIEND_ART.primaryRoot, 'image/common/ui/button', '蓝/黄/绿主按钮复用 common 公共按钮');
    assert.equal(FRIEND_ART.tanRoot, 'image/mail', '米色次级按钮仍复用 mail 包');
    assert.equal(FRIEND_ART.summaryBarRoot, FRIEND_ART_ROOT, '统计条属于好友专属切图');
    assert.equal(FRIEND_ART.scrollTrack, 'scroll_track', '滚动条轨道属于好友专属切图');
    assert.equal(FRIEND_ART.scrollThumb, 'scroll_thumb', '滚动条滑块属于好友专属切图');
    assert.equal(FRIEND_ART.frameMutedRoot, FRIEND_ART_ROOT, '置灰头像框属于好友专属切图');
    assert.notEqual(FRIEND_ART.tabOn, FRIEND_ART.tabOff);
    assert.notEqual(FRIEND_ART.btnBluePrimary, FRIEND_ART.btnYellowPrimary);

    assert.deepEqual([...COMMON_TINT.NORMAL], [255, 255, 255]);
    assert.deepEqual([...COMMON_TINT.GRAY], [132, 132, 132]);
    assert.deepEqual([...friendTint(true)], [...COMMON_TINT.GRAY]);
    assert.deepEqual([...friendTint(false)], [...COMMON_TINT.NORMAL]);
});

// ============================================================
// C. prefab 结构 + 几何
// ============================================================

/** 编辑器压缩 uuid：前 5 个 hex 原样 + 其余 27 个 hex 每 3 个编 2 个 base64 字符 = 23 位。 */
function compressUuid(uuid: string): string {
    const KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const value = parseInt(hex.slice(i, i + 3), 16);
        out += KEYS[value >> 6] + KEYS[value & 63];
    }
    return out;
}

/** 脚本类名 → 源文件。 */
const SCRIPT_FILES: Readonly<Record<string, string>> = {
    FriendPage: 'assets/script/app/friend/FriendPage.ts',
    FriendApplyPage: 'assets/script/app/friend/FriendApplyPage.ts',
    FriendGetEndPage: 'assets/script/app/friend/FriendGetEndPage.ts',
    FriendRow: 'assets/script/app/friend/FriendRow.ts',
    FriendApplyRow: 'assets/script/app/friend/FriendApplyRow.ts',
    FriendGetEndRow: 'assets/script/app/friend/FriendGetEndRow.ts',
    FriendTabButton: 'assets/script/app/friend/FriendTabButton.ts',
    PanelHeader: 'assets/script/app/common/PanelHeader.ts',
    RedDot: 'assets/script/app/common/RedDot.ts',
    VScrollView: 'assets/script/vscrollview/VScrollView.ts',
};

function scriptCid(tsPath: string): string {
    const meta = JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string };
    return compressUuid(meta.uuid);
}

interface IPrefabFile {
    readonly file: string;
    readonly rootName: string;
    readonly all: readonly Record<string, unknown>[];
}

const PREFABS: readonly IPrefabFile[] = [
    { file: assetPath('ui/Friend/Friend.prefab'), rootName: 'Friend', all: [] },
    { file: assetPath('ui/Friend/FriendApply.prefab'), rootName: 'FriendApply', all: [] },
    { file: assetPath('ui/Friend/FriendGetEnd.prefab'), rootName: 'FriendGetEnd', all: [] },
].map((item) => ({
    ...item,
    all: JSON.parse(readFileSync(item.file, 'utf8')) as Record<string, unknown>[],
}));

test('C1 三个 prefab 都存在，根节点是第一个 cc.Node 且 cc.Prefab.data 指向它（排错会让整棵子树消失）', () => {
    for (const { file, rootName, all } of PREFABS) {
        assert.ok(existsSync(file), `prefab 不存在：${file}`);
        const data = (all[0] as { data: { __id__: number } }).data;
        const firstNodeIndex = all.findIndex((entry) => entry && entry.__type__ === 'cc.Node');
        assert.equal(data.__id__, firstNodeIndex, `${rootName}: cc.Prefab.data 必须指向第一个 cc.Node`);
        const nodes = all.filter((entry) => entry && entry.__type__ === 'cc.Node');
        assert.equal(nodes[0]!._name, rootName);
        assert.equal(nodes[0]!._parent as unknown, null, '根节点没有父节点');
    }
});

test('C2 ⚠️ 所有节点的 _layer 都是 UI_2D（落在 DEFAULT 会让整棵子树不渲染）', () => {
    for (const { file, all } of PREFABS) {
        const layers = new Set(
            all.filter((entry) => entry && entry.__type__ === 'cc.Node').map((node) => node._layer),
        );
        assert.deepEqual([...layers], [33554432], `${file} 出现非 UI_2D 的 layer：${[...layers].join(', ')}`);
    }
});

test('C3 ⚠️ 每个脚本组件的 __type__ 都能从 .ts.meta 反解，且实例数与设计一致（防 MissingScript）', () => {
    const expected = new Map<string, string>();
    for (const [className, path] of Object.entries(SCRIPT_FILES)) expected.set(scriptCid(path), className);

    // 页面脚本 1 个 / 列表 VScrollView 1 个 / 行模板 1 个 / 页签 3 个
    const EXPECT_COUNT: Readonly<Record<string, number>> = {
        FriendPage: 1,
        FriendApplyPage: 1,
        FriendGetEndPage: 1,
        FriendRow: 1,
        FriendApplyRow: 1,
        FriendGetEndRow: 1,
        FriendTabButton: 3,
        PanelHeader: 1,
        RedDot: 1,
        VScrollView: 3,
    };

    for (const { file, all } of PREFABS) {
        const used = new Set(
            all
                .filter((entry) => entry && typeof entry.__type__ === 'string'
                    && !(entry.__type__ as string).startsWith('cc.')
                    && !(entry.__type__ as string).startsWith('sp.'))
                .map((entry) => entry.__type__ as string),
        );
        for (const cid of used) {
            assert.equal(cid.length, 23, `${file} 的 cid 长度必须是 23 位：${cid}`);
            assert.ok(expected.has(cid), `${file} 出现未知 cid（抄错 / 编辑器没编译）：${cid}`);
        }
        const counts = new Map<string, number>();
        for (const entry of all) {
            const type = entry?.__type__ as string | undefined;
            if (!type || type.startsWith('cc.') || type.startsWith('sp.')) continue;
            counts.set(expected.get(type)!, (counts.get(expected.get(type)!) ?? 0) + 1);
        }
        for (const [className, count] of Object.entries(counts)) {
            assert.equal(count, EXPECT_COUNT[className], `${file} 的 ${className} 实例数不对`);
        }
    }
});

// ---- 几何：反解回画布像素，对 FGUI XML 原值 ----

interface IGeomNode {
    readonly name: string;
    readonly path: string;
    readonly depth: number;
    readonly w: number;
    readonly h: number;
    readonly ax: number;
    readonly ay: number;
    readonly px: number;
    readonly py: number;
    readonly left: number;
    readonly top: number;
    readonly mask: boolean;
    readonly script: string | null;
}

function readGeom(all: readonly Record<string, unknown>[]): IGeomNode[] {
    const at = (ref: unknown): Record<string, unknown> | null => {
        const id = (ref as { __id__?: number } | null)?.__id__;
        return typeof id === 'number' ? (all[id] as Record<string, unknown>) : null;
    };
    const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

    const nodes: IGeomNode[] = [];
    const walk = (raw: Record<string, unknown>, parent: { x: number; y: number }, depth: number, path: string): void => {
        const comps = ((raw._components ?? []) as unknown[])
            .map((ref) => at(ref))
            .filter((comp): comp is Record<string, unknown> => !!comp);
        const uit = comps.find((comp) => comp.__type__ === 'cc.UITransform');
        const script = comps.find((comp) => !String(comp.__type__).startsWith('cc.'));

        const w = num((uit?._contentSize as { width?: number } | undefined)?.width);
        const h = num((uit?._contentSize as { height?: number } | undefined)?.height);
        const pt = uit?._anchorPoint as { x?: number; y?: number } | undefined;
        // ⚠️ 不能写 `pt ? num(pt.x) : 0.5` 之外的形式 —— anchor 合法值 0 会被 `||` 判 falsy
        const ax = pt ? num(pt.x) : 0.5;
        const ay = pt ? num(pt.y) : 0.5;

        const lpos = raw._lpos as { x?: number; y?: number } | undefined;
        const px = parent.x + num(lpos?.x);
        const py = parent.y - num(lpos?.y); // cocos y 向上 ⇒ FGUI y 向下取反
        // Cocos anchor.y：0=底 / 1=顶；FGUI pivot.y：0=顶 / 1=底（**方向相反**）
        // ⇒ 推左上角要写 `(1 - ay)`。写成 `ay` 时只有 ay=0.5 碰巧对。
        const name = String(raw._name);
        const full = path ? `${path}/${name}` : name;

        nodes.push({
            name, path: full, depth, w, h, ax, ay, px, py,
            left: px - ax * w,
            top: py - (1 - ay) * h,
            mask: comps.some((comp) => comp.__type__ === 'cc.Mask'),
            script: script ? String(script.__type__) : null,
        });

        for (const child of ((raw._children ?? []) as unknown[])) {
            const childNode = at(child);
            if (childNode) walk(childNode, { x: px, y: py }, depth + 1, full);
        }
    };

    const root = at((all[0] as { data?: unknown }).data);
    assert.ok(root, 'cc.Prefab.data 指向的根节点取不到');
    // 根节点在场景中心 (360, 640)（Canvas 720×1280）
    walk(root!, { x: 360, y: 640 }, 0, '');
    return nodes;
}

const GEOM_BY_PREFAB = new Map<string, readonly IGeomNode[]>(
    PREFABS.map((item) => [item.rootName, readGeom(item.all)]),
);

/** `组件_公共弹窗_新.xml` 的 4 个元素（**组件内坐标** ⇒ 已加弹窗左上角 (47,191)）。 */
const PANEL_RECTS: Readonly<Record<string, readonly [number, number, number, number]>> = {
    PanelBg: [47, 191, 626, 882],
    TitleBg: [188, 163, 344, 81],
    Title: [240, 180, 240, 42],
    // `CloseBtn` 2026-12-14 起不再跟 FGUI 弹窗组件（右上角 60×60）：统一成红色圆 X 64×64、
    // 贴面板底边下方居中（规范 §187），由 `tests/close-button-placement.test.ts` 全局守。
};

/**
 * 行内节点（item 坐标 = 画布坐标，行左上角在画布 x = **78** = 列表视口左边界）。
 *
 * ⚠️ 视口自己的 `xy` 本身就是画布绝对坐标，**不能再加弹窗框的 47** —— 那是面板内部元素才要加的。
 */
function rowExpect(prefix: string, rowTop: number, kind: 'list' | 'apply' | 'take') {
    const at = (ix: number, iy: number, w: number, h: number) => ({ left: 78 + ix, top: rowTop + iy, w, h });
    const p = (name: string) => `${prefix}/RowView/content/RowTemplate/${name}`;
    const out: Record<string, { left: number; top: number; w: number; h: number }> = {
        [`${prefix}/RowView/content/RowTemplate`]: { left: 78, top: rowTop, w: 564, h: 133 },
    };
    if (kind === 'list') {
        out[p('Group')] = at(30, 20, 232, 81);
        out[p('Group/HeadFrame')] = at(37, 20, 81, 81);
        out[p('Group/Icon')] = at(78 - 25, 62 - 25, 50, 50);
        out[p('Group/LvTag')] = at(30, 21, 40, 40);
        out[p('Group/Lv')] = at(49 - 5.5, 41 - 14.5, 11, 29);
        // 玩家名 / 战力：FGUI 84×117 → **130**（有意偏离③）
        out[p('Group/Name')] = at(145, 31, 130, 29);
        out[p('Group/Power')] = at(145, 62, 130, 29);
        out[p('ChatBtn')] = at(277, 43, 136, 70);
        out[p('ActionBtn')] = at(414, 43, 136, 70);
        out[p('Duration')] = at(540 - 44, 14, 44, 29);
        out[p('CheckBtn')] = at(22, 42, 50, 50);
        out[p('CheckBtn/Mark')] = at(22, 42, 50, 50);
    } else if (kind === 'apply') {
        out[p('HeadFrame')] = at(37, 21, 81, 81);
        out[p('Icon')] = at(78 - 36, 62 - 36, 72, 72);
        out[p('LvTag')] = at(27, 8, 40, 40);
        out[p('Lv')] = at(46 - 5.5, 28 - 14.5, 11, 29);
        out[p('Name')] = at(146, 35, 130, 29);
        out[p('Power')] = at(146, 66, 130, 29);
        out[p('RejectBtn')] = at(277, 37, 136, 70);
        out[p('AgreeBtn')] = at(414, 37, 136, 70);
    } else {
        out[p('HeadFrame')] = at(36, 24, 81, 81);
        out[p('Icon')] = at(76 - 25, 64 - 25, 50, 50);
        out[p('LvTag')] = at(27, 15, 40, 40);
        out[p('Lv')] = at(46 - 5.5, 35 - 14.5, 11, 29);
        out[p('Name')] = at(146, 34, 130, 29);
        out[p('Power')] = at(146, 65, 130, 29);
        out[p('EndNum')] = at(540 - 81, 14, 81, 29);
        out[p('ActionBtn')] = at(414, 43, 136, 70);
    }
    return out;
}

type Rect = { left: number; top: number; w: number; h: number };

/** `[完整路径, 元素说明, left, top, w, h]` —— 期望表。 */
const EXPECT: Readonly<Record<string, Readonly<Record<string, Rect>>>> = {
    Friend: {
        Friend: { left: 0, top: 0, w: 720, h: 1280 },
        'Friend/PanelBg': { left: 48, top: 169, w: 624, h: 953 },
        'Friend/ListBg': { left: 89, top: 465, w: 542, h: 497 },
        'Friend/ListBg/ScrollBar': { left: 610.5, top: 483, w: 11, h: 464 },
        'Friend/ListBg/ScrollBar/Track': { left: 610.5, top: 483, w: 11, h: 464 },
        'Friend/ListBg/ScrollBar/Thumb': { left: 612.5, top: 485, w: 7, h: 414 },
        'Friend/TitleBg': { left: 150, top: 118, w: 420, h: 122 },
        'Friend/Title': { left: 210, top: 154, w: 300, h: 54 },
        'Friend/CloseBtn': { left: 612, top: 158, w: 64, h: 64 },
        'Friend/TabBar': { left: 91, top: 267, w: 538, h: 64 },
        'Friend/TabBar/Tab1': { left: 91, top: 267, w: 172, h: 64 },
        'Friend/TabBar/Tab2': { left: 273, top: 273, w: 172, h: 58 },
        'Friend/TabBar/Tab2/Badge': { left: 422, top: 266, w: 28, h: 28 },
        'Friend/TabBar/Tab3': { left: 455, top: 273, w: 173, h: 58 },
        'Friend/StatBar': { left: 89, top: 357, w: 542, h: 94 },
        'Friend/StatBar/FriendStatCell': { left: 89, top: 357, w: 542, h: 94 },
        'Friend/StatBar/FriendStatCell/FriendIcon': { left: 114, top: 383, w: 48, h: 42 },
        'Friend/StatBar/FriendStatCell/FriendCountKey': { left: 172, top: 376, w: 180, h: 26 },
        'Friend/StatBar/FriendStatCell/FriendCountLabel': { left: 172, top: 397, w: 190, h: 42 },
        'Friend/StatBar/Sep': { left: 273, top: 376, w: 2, h: 56 },
        'Friend/StatBar/SendStatCell': { left: 89, top: 357, w: 542, h: 94 },
        'Friend/StatBar/SendStatCell/SendIcon': { left: 315, top: 382, w: 34, h: 42 },
        'Friend/StatBar/SendStatCell/SendTimesKey': { left: 360, top: 376, w: 200, h: 26 },
        'Friend/StatBar/SendStatCell/SendTimesLabel': { left: 360, top: 397, w: 200, h: 42 },
        'Friend/StatBar/RemoveCountPill': { left: 317, top: 385, w: 170, h: 38 },
        'Friend/StatBar/RemoveCountPill/RemoveCountLabel': { left: 322, top: 389, w: 160, h: 30 },
        'Friend/StatBar/BatchRemoveBtn': { left: 505, top: 377, w: 105, h: 55 },
        'Friend/StatBar/BatchRemoveBtn/Label': { left: 510, top: 382, w: 95, h: 45 },
        'Friend/BlackStatBar': { left: 89, top: 357, w: 542, h: 110 },
        'Friend/BlackStatBar/BlackIcon': { left: 110, top: 379, w: 66, h: 66 },
        'Friend/BlackStatBar/BlackKey': { left: 192, top: 376, w: 150, h: 36 },
        'Friend/BlackStatBar/BlackCountLabel': { left: 192, top: 409, w: 150, h: 42 },
        'Friend/BlackStatBar/BlackHint': { left: 350, top: 379, w: 264, h: 66 },
        'Friend/RowView': { left: 107, top: 482, w: 506, h: 464 },
        'Friend/RowView/content/RowTemplate': { left: 107, top: 482, w: 506, h: 122 },
        'Friend/RowView/content/RowTemplate/Group': { left: 107, top: 482, w: 506, h: 122 },
        'Friend/RowView/content/RowTemplate/Group/HeadFrame': { left: 123, top: 499, w: 88, h: 88 },
        'Friend/RowView/content/RowTemplate/Group/Icon': { left: 130, top: 506, w: 74, h: 74 },
        'Friend/RowView/content/RowTemplate/Group/OnlineDot': { left: 192, top: 503, w: 18, h: 18 },
        'Friend/RowView/content/RowTemplate/Group/LvTag': { left: 180, top: 557, w: 30, h: 30 },
        'Friend/RowView/content/RowTemplate/Group/Lv': { left: 180, top: 557, w: 30, h: 30 },
        'Friend/RowView/content/RowTemplate/Group/Name': { left: 228, top: 510.5, w: 176, h: 34 },
        'Friend/RowView/content/RowTemplate/Group/Power': { left: 228, top: 547.5, w: 176, h: 28 },
        'Friend/RowView/content/RowTemplate/ChatBtn': { left: 409.5, top: 516, w: 51, h: 54 },
        'Friend/RowView/content/RowTemplate/ActionBtn': { left: 470.5, top: 515.5, w: 110, h: 55 },
        'Friend/RowView/content/RowTemplate/DeleteBtn': { left: 499.5, top: 517, w: 52, h: 52 },
        'Friend/RowView/content/RowTemplate/CheckBtn': { left: 108, top: 518, w: 50, h: 50 },
        'Friend/RowView/content/RowTemplate/CheckBtn/Mark': { left: 108, top: 518, w: 50, h: 50 },
        'Friend/RowView/content/RowTemplate/DeleteGroupAnchor': { left: 400, top: 543, w: 0, h: 0 },
        'Friend/SearchInput': { left: 100, top: 388, w: 355, h: 67 },
        'Friend/SearchInput/SearchIcon': { left: 115, top: 406.5, w: 30, h: 30 },
        'Friend/SearchInput/Input': { left: 156, top: 388, w: 299, h: 67 },
        'Friend/SearchInput/Input/PlaceholderLabel': { left: 158, top: 388, w: 297, h: 67 },
        'Friend/SearchInput/Input/TextLabel': { left: 158, top: 388, w: 297, h: 67 },
        'Friend/SearchBtn': { left: 473, top: 387, w: 146, h: 67 },
        'Friend/TagRow': { left: 89, top: 507, w: 542, h: 55 },
        'Friend/TagRow/TagIcon': { left: 87, top: 519.5, w: 34, h: 30 },
        'Friend/TagRow/TagTitle': { left: 130, top: 517.5, w: 130, h: 34 },
        'Friend/TagRow/TagCount': { left: 230, top: 519.5, w: 120, h: 32 },
        'Friend/TagRow/RefreshBtn': { left: 478, top: 507, w: 140, h: 55 },
        'Friend/TagRow/RefreshBtn/Icon': { left: 496, top: 520.5, w: 28, h: 28 },
        'Friend/TagRow/RefreshBtn/Label': { left: 516, top: 511.5, w: 92, h: 46 },
        'Friend/SendOneKeyBtn': { left: 113, top: 986, w: 232, h: 83 },
        'Friend/GetEndBtn': { left: 374, top: 986, w: 233, h: 83 },
        'Friend/ApplyListBtn': { left: 239.5, top: 986, w: 241, h: 82 },
        'Friend/RemoveOneKeyBtn': { left: 239.5, top: 986, w: 241, h: 82 },
        'Friend/ApplyRedDot': { left: 459, top: 979.5, w: 30, h: 30 },
    },
    FriendApply: {
        FriendApply: { left: 0, top: 0, w: 720, h: 1280 },
        'FriendApply/PanelBg': { left: 48, top: 210, w: 624, h: 910 },
        'FriendApply/TitleBg': { left: 150, top: 148, w: 420, h: 122 },
        'FriendApply/Title': { left: 210, top: 184, w: 300, h: 54 },
        'FriendApply/CloseBtn': { left: 612, top: 198, w: 64, h: 64 },
        'FriendApply/SummaryBar': { left: 89, top: 339, w: 542, h: 94 },
        'FriendApply/SummaryBar/FriendIcon': { left: 115, top: 365, w: 48, h: 42 },
        'FriendApply/SummaryBar/PendingLabel': { left: 167, top: 366, w: 244, h: 40 },
        'FriendApply/SummaryBar/CapacityLabel': { left: 450, top: 366, w: 158, h: 40 },
        'FriendApply/ListBg': { left: 89, top: 465, w: 542, h: 498 },
        'FriendApply/ListBg/ScrollTrack': { left: 610.5, top: 482, w: 11, h: 464 },
        'FriendApply/RowView': { left: 107, top: 482, w: 494, h: 464 },
        'FriendApply/RowView/content/RowTemplate': { left: 107, top: 482, w: 494, h: 121 },
        'FriendApply/RowView/content/RowTemplate/HeadFrame': { left: 124, top: 498.5, w: 88, h: 88 },
        'FriendApply/RowView/content/RowTemplate/Icon': { left: 131, top: 505.5, w: 74, h: 74 },
        'FriendApply/RowView/content/RowTemplate/LvTag': { left: 182, top: 557.5, w: 30, h: 30 },
        'FriendApply/RowView/content/RowTemplate/Lv': { left: 182, top: 557.5, w: 30, h: 30 },
        'FriendApply/RowView/content/RowTemplate/Name': { left: 229, top: 509.5, w: 120, h: 34 },
        'FriendApply/RowView/content/RowTemplate/Power': { left: 229, top: 546.5, w: 120, h: 28 },
        'FriendApply/RowView/content/RowTemplate/RejectBtn': { left: 351, top: 514.5, w: 108, h: 56 },
        'FriendApply/RowView/content/RowTemplate/AgreeBtn': { left: 471, top: 514.5, w: 108, h: 56 },
        'FriendApply/RefuseOneKeyBtn': { left: 113, top: 985.5, w: 232, h: 83 },
        'FriendApply/AgreeOneKeyBtn': { left: 375, top: 985.5, w: 232, h: 83 },
        'FriendApply/EmptyLabel': { left: 240, top: 692, w: 240, h: 44 },
    },
    FriendGetEnd: {
        FriendGetEnd: { left: 0, top: 0, w: 720, h: 1280 },
        ...Object.fromEntries(Object.entries(PANEL_RECTS).map(([k, v]) => [`FriendGetEnd/${k}`, { left: v[0], top: v[1], w: v[2], h: v[3] }])),
        'FriendGetEnd/RowView': { left: 78, top: 263, w: 564, h: 638 },
        'FriendGetEnd/TimesLabel': { left: 332 + 14 - 77.5, top: 926, w: 155, h: 29 },
        'FriendGetEnd/GetEndOneKeyBtn': { left: 270, top: 961, w: 150, h: 70 },
        ...rowExpect('FriendGetEnd', 263, 'take'),
    },
};

test('C4 ⚠️ 几何：三个 prefab 的每个节点反解回画布像素后必须等于 FGUI XML 原值（差分 0.5px）', () => {
    const failures: string[] = [];
    for (const { rootName } of PREFABS) {
        const nodes = GEOM_BY_PREFAB.get(rootName)!;
        const byPath = new Map(nodes.map((node) => [node.path, node]));
        for (const [path, want] of Object.entries(EXPECT[rootName]!)) {
            const node = byPath.get(path);
            if (!node) {
                failures.push(`[${rootName}] 找不到节点 ${path}`);
                continue;
            }
            if (
                Math.abs(node.left - want.left) >= 0.5 || Math.abs(node.top - want.top) >= 0.5 ||
                Math.abs(node.w - want.w) >= 0.5 || Math.abs(node.h - want.h) >= 0.5
            ) {
                failures.push(
                    `[${rootName}] ${path}：实测(${node.left}, ${node.top}) ${node.w}×${node.h}，` +
                    `期望(${want.left}, ${want.top}) ${want.w}×${want.h}`,
                );
            }
        }
    }
    assert.deepEqual(failures, [], `节点位置偏离 FGUI 原值：\n${failures.join('\n')}`);
});

test('C4b 标题文字统一巡逻宝箱样式：字号 40 / 行高 50 / 字距 4 / 暖白字 + 2px 深棕描边', () => {
    const { all } = PREFABS.find((item) => item.rootName === 'Friend')!;
    const title = all.find((entry) => entry && entry.__type__ === 'cc.Node' && entry._name === 'Title')!;
    const label = all[((title._components as { __id__: number }[])[1]).__id__];
    assert.equal(label._fontSize, 40);
    assert.equal(label._lineHeight, 50);
    assert.equal(label._spacingX, 4);
    assert.equal(label._isBold, true);
    assert.deepEqual(label._color, { __type__: 'cc.Color', r: 255, g: 250, b: 235, a: 255 });
    assert.equal(label._enableOutline, true);
    assert.equal(label._outlineWidth, 2);
    assert.deepEqual(label._outlineColor, { __type__: 'cc.Color', r: 92, g: 45, b: 12, a: 255 });
    // 关闭按钮 2026-12-14 起统一成红色圆 X；好友弹窗按效果图贴在木牌右上角，
    // 位置例外登记在 `tests/close-button-placement.test.ts` 的 KEEP_POSITION。
});

test('C5 ⚠️ `Group` 是**中心锚点**（套「左上角」公式会整体偏半个组宽 262px）', () => {
    const nodes = GEOM_BY_PREFAB.get('Friend')!;
    const group = nodes.find((node) => node.path === 'Friend/RowView/content/RowTemplate/Group');
    assert.ok(group, '找不到 RowTemplate/Group');
    assert.equal(group!.ax, 0.5);
    assert.equal(group!.ay, 0.5, 'Group 的 anchor 必须是 (0.5,0.5)，否则整组位移的基准就不成立');
    // 局部坐标必须等于 `FriendTable.FRIEND_ROW_GROUP_NORMAL`（删除模式位移的基准）
    const template = nodes.find((node) => node.path === 'Friend/RowView/content/RowTemplate')!;
    const lposX = group!.px - template.px;
    const lposY = -(group!.py - template.py);
    assert.equal(Math.round(lposX * 1000) / 1000, FRIEND_ROW_GROUP_NORMAL.x, 'Group._lpos.x 与 FRIEND_ROW_GROUP_NORMAL 必须一致');
    assert.ok(Math.abs(lposY) < 1e-9, 'Group._lpos.y 与 FRIEND_ROW_GROUP_NORMAL 必须一致（-0 也算 0）');
    // 506/2 = 253 —— 套错公式时仍能靠这条判据定位
    assert.equal(group!.w / 2, 253);
    // 删除模式位移锚点与夹具一致（行内 Group 会挪到该点）
    const anchor = nodes.find((node) => node.path === 'Friend/RowView/content/RowTemplate/DeleteGroupAnchor');
    assert.ok(anchor, '找不到 RowTemplate/DeleteGroupAnchor');
    assert.equal(Math.round((anchor!.px - template.px) * 1000) / 1000, FRIEND_ROW_GROUP_DELETE.x);
    assert.ok(Math.abs(-(anchor!.py - template.py) - FRIEND_ROW_GROUP_DELETE.y) < 1e-9);
});

test('C6 ⚠️ 根节点子序：RowView 必须排在内容区按钮**之前**（_children 序 = 渲染序）', () => {
    for (const { rootName } of PREFABS) {
        const nodes = GEOM_BY_PREFAB.get(rootName)!;
        const order = nodes.filter((node) => node.depth === 1).map((node) => node.name);
        const rowViewIndex = order.indexOf('RowView');
        // `CloseBtn` 属于弹窗框（本就在列表之前），不算内容区按钮
        const firstButton = order.findIndex((name) => /Btn$/.test(name) && name !== 'CloseBtn');
        assert.ok(rowViewIndex >= 0, `${rootName} 缺 RowView`);
        if (firstButton >= 0) {
            assert.ok(
                rowViewIndex < firstButton,
                `${rootName}: RowView 排在 ${order[firstButton]} 之后 —— 按钮会被 Mask 裁掉、收不到触摸`,
            );
        }
        assert.ok(order.indexOf('PanelBg') < rowViewIndex, '底板必须先于内容');
    }
    // 好友主弹窗的完整层级序：底框 → 列表凹槽 → 标题/关闭 → 页签 → 统计条 → 列表 → 搜索/推荐 → 底部按钮 → 红点
    const friendOrder = GEOM_BY_PREFAB.get('Friend')!.filter((node) => node.depth === 1).map((node) => node.name);
    assert.deepEqual(friendOrder, [
        'PanelBg', 'ListBg', 'TitleBg', 'Title', 'CloseBtn', 'TabBar', 'StatBar', 'BlackStatBar', 'RowView',
        'SearchInput', 'SearchBtn', 'TagRow', 'SendOneKeyBtn', 'GetEndBtn', 'ApplyListBtn', 'RemoveOneKeyBtn', 'ApplyRedDot',
    ]);
});

test('C7 虚拟列表三件套：视口 / content 的 anchor 都是 (0.5,1)，视口带 Mask + Graphics', () => {
    const TEMPLATE_SCRIPT: Readonly<Record<string, string>> = {
        Friend: 'FriendRow',
        FriendApply: 'FriendApplyRow',
        FriendGetEnd: 'FriendGetEndRow',
    };
    for (const { rootName } of PREFABS) {
        const nodes = GEOM_BY_PREFAB.get(rootName)!;
        const byPath = new Map(nodes.map((node) => [node.path, node]));
        const view = byPath.get(`${rootName}/RowView`);
        const content = byPath.get(`${rootName}/RowView/content`);
        assert.ok(view && content, `${rootName} 缺 RowView/content`);
        assert.equal(view!.ax, 0.5);
        assert.equal(view!.ay, 1, 'VScrollView 硬要求视口 anchor=(0.5,1)');
        assert.equal(content!.ax, 0.5);
        assert.equal(content!.ay, 1, 'VScrollView 硬要求 content anchor=(0.5,1)');
        assert.ok(view!.mask, '视口必须带 cc.Mask，否则列表溢出到页面上');
        assert.equal(view!.script, scriptCid(SCRIPT_FILES.VScrollView!), `${rootName}/RowView 要挂 VScrollView`);

        // 行模板：`content.children[0]`（VScrollView 取模板的唯一口径）
        const template = byPath.get(`${rootName}/RowView/content/RowTemplate`);
        assert.ok(template, `${rootName} 缺 RowTemplate`);
        assert.equal(template!.script, scriptCid(SCRIPT_FILES[TEMPLATE_SCRIPT[rootName]!]!), `行模板脚本不对`);
        // `_lpos.y = -63`（= −行高/2）与 `content._lpos.y = 0` 是 VScrollView 的取位口径
        // ⚠️ Cocos 的 y 向上 ⇒ `_lpos.y = -63` 在画布上落在**父节点下方** 63
        const halfRow = rootName === 'Friend' ? 61 : rootName === 'FriendApply' ? 60.5 : 66.5;
        assert.equal(template!.py, view!.py + halfRow, `RowTemplate 的 y 必须在视口顶下 ${halfRow}`);
        assert.equal(content!.py, view!.py, 'content 必须在视口顶');
    }
});

test('C8 三个页签：x 升序 = 好友列表 / 添加好友 / 黑名单，且 @property 回填齐', () => {
    const { all } = PREFABS.find((item) => item.rootName === 'Friend')!;
    const nodes = GEOM_BY_PREFAB.get('Friend')!;
    const byPath = new Map(nodes.map((node) => [node.path, node]));
    const tabs = [1, 2, 3].map((i) => byPath.get(`Friend/TabBar/Tab${i}`));
    assert.ok(tabs.every(Boolean), '三个页签必须都在');
    const xs = tabs.map((tab) => tab!.left);
    assert.deepEqual(xs, [91, 273, 455], '三段页签左缘对齐效果图（存在 1px 舍入）');
    assert.equal(new Set(xs).size, 3, '三个页签不能重叠（重叠时只有最上面那个收得到触摸）');
    assert.ok(xs[0]! < xs[1]! && xs[1]! < xs[2]!, 'x 必须升序，否则「页签 i → FriendTab i」的映射就反了');

    const cidTab = scriptCid(SCRIPT_FILES.FriendTabButton!);
    const tabWidths = [172, 172, 173];
    const tabHeights = [64, 58, 58];
    tabs.forEach((tab, index) => {
        assert.equal(tab!.script, cidTab, '页签上必须挂 FriendTabButton');
        assert.equal(tab!.w, tabWidths[index], '页签宽度对齐效果图');
        assert.equal(tab!.h, tabHeights[index], '选中态向上凸出 6px，未选态 58 高');
    });

    const tabNodes = all.filter((entry) => entry && entry.__type__ === 'cc.Node' && /^Tab[123]$/.test(String(entry._name)));
    assert.deepEqual(tabNodes.map((node) => node._name), ['Tab1', 'Tab2', 'Tab3']);
    const tabScripts = tabNodes.map((node) => ((node._components as { __id__: number }[]).map((ref) => all[ref.__id__]))
        .find((comp) => comp.__type__ === cidTab)!);
    for (const script of tabScripts) {
        assert.equal(all[(script.background as { __id__: number }).__id__].__type__, 'cc.Sprite', 'FriendTabButton.background 必须回填');
        assert.equal(all[(script.label as { __id__: number }).__id__].__type__, 'cc.Label', 'FriendTabButton.label 必须回填');
        assert.equal(all[(script.button as { __id__: number }).__id__].__type__, 'cc.Button', 'FriendTabButton.button 必须回填');
    }
    // 「添加好友」页签挂未读角标，其余页签 badge 留空
    assert.ok(tabScripts[1].badgeRoot, 'Tab2 必须绑定 badgeRoot（好友申请角标）');
    assert.ok(tabScripts[1].badgeLabel, 'Tab2 必须绑定 badgeLabel');
    assert.ok(!tabScripts[0].badgeRoot);
    assert.ok(!tabScripts[2].badgeRoot);

    const labelNames = (texts: [string, string, string]) => {
        assert.deepEqual(
            tabNodes.map((node) => ((node._children as { __id__: number }[])
                .map((ref) => all[ref.__id__])
                .find((child) => child._name === 'Label')!._components as { __id__: number }[])
                .map((ref) => all[ref.__id__])
                .find((comp) => comp.__type__ === 'cc.Label')!._string),
            texts,
        );
    };
    labelNames(['好友列表', '添加好友', '黑名单']);
});

test('C9 ⚠️ 九宫格：`cc.Sprite._type` 必须是 1(SLICED)，且不是所有 Sprite 都该是 1', () => {
    // 新好友页走 mail/chat 公共九宫格；FriendApply 仍用老图，FriendGetEnd 已换公共三色按钮，一并登记。
    const SLICED_META: Readonly<Record<string, string>> = {
        bg: `${assetPath('image/common/ui/panel')}/bg.png.meta`,
        fd_list_bg: `${ART_DIR}/fd_list_bg.png.meta`,
        bg_chat_content: `${CHAT_DIR}/bg_chat_content.png.meta`,
        bg_chat_card_plain: `${CHAT_DIR}/bg_chat_card_plain.png.meta`,
        bg_list_content: `${MAIL_DIR}/bg_list_content.png.meta`,
        bg_item_card: `${MAIL_DIR}/bg_item_card.png.meta`,
        btn_cancel_blue: `${COMMON_BTN_DIR}/btn_cancel_blue.png.meta`,
        btn_secondary_green: `${COMMON_BTN_DIR}/btn_secondary_green.png.meta`,
        btn_primary_yellow: `${COMMON_BTN_DIR}/btn_primary_yellow.png.meta`,
        btn_tan_secondary: `${MAIL_DIR}/btn_tan_secondary.png.meta`,
        btn_reject_coral: `${ART_DIR}/btn_reject_coral.png.meta`,
        bg_summary_bar: `${ART_DIR}/bg_summary_bar.png.meta`,
        fd_check_bg: `${ART_DIR}/fd_check_bg.png.meta`,
        fd_btn_dark: `${ART_DIR}/fd_btn_dark.png.meta`,
        scroll_track: `${ART_DIR}/scroll_track.png.meta`,
        scroll_thumb: `${ART_DIR}/scroll_thumb.png.meta`,
        tab_selected: `${CHAT_DIR}/tab_selected.png.meta`,
        tab_normal: `${CHAT_DIR}/tab_normal.png.meta`,
        bg_input_field: `${CHAT_DIR}/bg_input_field.png.meta`,
        frame_tan: `${assetPath('image/common')}/ui/panel/frame_tan.png.meta`,
    };
    const SLICED_UUIDS = new Set<string>();
    for (const [name, metaPath] of Object.entries(SLICED_META)) {
        assert.ok(existsSync(metaPath), `${name} 的 .meta 不存在`);
        SLICED_UUIDS.add((JSON.parse(readFileSync(metaPath, 'utf8')) as { uuid: string }).uuid);
    }

    const failures: string[] = [];
    let slicedUsed = 0;
    for (const { file, all } of PREFABS) {
        all.forEach((entry, index) => {
            if (!entry || entry.__type__ !== 'cc.Sprite') return;
            const frame = entry._spriteFrame as { __uuid__?: string } | null;
            if (!frame?.__uuid__) return;
            const uuid = frame.__uuid__.replace('@f9941', '');
            if (SLICED_UUIDS.has(uuid)) {
                slicedUsed += 1;
                if (entry._type !== 1) {
                    failures.push(`${file} objs[${index}] 用了九宫格图却没写 _type=1（整张会被拉伸，不报错）`);
                }
            } else if (entry._type !== 0) {
                failures.push(`${file} objs[${index}] 非九宫格图不该用 _type=${String(entry._type)}`);
            }
        });
    }
    assert.deepEqual(failures, [], failures.join('\n'));
    assert.ok(slicedUsed >= 8, `九宫格 Sprite 只找到 ${slicedUsed} 个（行底/按钮/勾选/输入框/公共框）`);
});

test('C10 搜索框：SearchInput 底图 + 放大镜，Input 子节点挂 cc.EditBox（文字避开放大镜）', () => {
    // 355×67 对齐添加好友页效果图，子节点随容器同比放大
    const { all } = PREFABS.find((item) => item.rootName === 'Friend')!;
    const at = (ref: unknown) => all[(ref as { __id__?: number }).__id__!] as Record<string, unknown>;
    const compsOf = (node: Record<string, unknown>) => ((node._components ?? []) as unknown[]).map(at);
    const uitOf = (node: Record<string, unknown>) => compsOf(node).find((comp) => comp.__type__ === 'cc.UITransform')!;

    const fieldNode = all.find((entry) => entry && entry.__type__ === 'cc.Node' && entry._name === 'SearchInput');
    assert.ok(fieldNode, '找不到 SearchInput');
    const fieldComps = compsOf(fieldNode!);
    const fieldUi = uitOf(fieldNode!);
    assert.deepEqual(
        [(fieldUi._contentSize as { width: number }).width, (fieldUi._contentSize as { height: number }).height],
        [355, 67],
    );
    // 底图走聊天包输入框（九宫格 300×54，复用同一套输入框皮肤）；画在容器节点上
    const bgMeta = JSON.parse(readFileSync(`${CHAT_DIR}/bg_input_field.png.meta`, 'utf8')) as { uuid: string };
    const fieldSprite = fieldComps.find((comp) => comp.__type__ === 'cc.Sprite');
    assert.ok(fieldSprite, 'SearchInput 容器必须挂 Sprite 画输入框底图');
    assert.equal((fieldSprite!._spriteFrame as { __uuid__: string }).__uuid__.replace('@f9941', ''), bgMeta.uuid);
    assert.equal(fieldSprite!._type, 1, '输入框底图是九宫格');

    const fieldChildren = ((fieldNode!._children ?? []) as unknown[]).map(at);
    assert.deepEqual(fieldChildren.map((child) => child._name), ['SearchIcon', 'Input']);
    const iconUi = uitOf(fieldChildren[0]!);
    assert.deepEqual(
        [(iconUi._contentSize as { width: number }).width, (iconUi._contentSize as { height: number }).height],
        [30, 30],
        '搜索放大镜显示 30×30',
    );
    assert.deepEqual(fieldChildren[0]!._lpos, { __type__: 'cc.Vec3', x: -147.5, y: 0, z: 0 });

    // cc.EditBox 运行时会把子 Label 重置到「EditBox 左上角 + LEFT_PADDING(2)」，
    // 所以 EditBox 必须缩进到放大镜右侧（占满 328×56），文字才不会和图标叠在一起。
    const inputNode = fieldChildren[1]!;
    assert.deepEqual(inputNode._lpos, { __type__: 'cc.Vec3', x: 28, y: 0, z: 0 });
    const inputUi = uitOf(inputNode);
    const w = (inputUi._contentSize as { width: number }).width;
    const h = (inputUi._contentSize as { height: number }).height;
    assert.deepEqual([w, h], [299, 67], 'EditBox 占「输入框宽 − 图标区 56」');
    const inputComps = compsOf(inputNode);
    const editBox = inputComps.find((comp) => comp.__type__ === 'cc.EditBox');
    assert.ok(editBox, 'Input 上必须挂 cc.EditBox');
    assert.ok(!fieldComps.some((comp) => comp.__type__ === 'cc.EditBox'), 'SearchInput 容器本身不再挂 EditBox');
    assert.equal(editBox!._backgroundImage, null, 'EditBox 自身不画底图（底图在父容器上）');

    const children = ((inputNode._children ?? []) as unknown[]).map(at);
    assert.deepEqual(children.map((child) => child._name), ['PlaceholderLabel', 'TextLabel']);
    for (const [key, lastName] of [['_textLabel', 'TextLabel'], ['_placeholderLabel', 'PlaceholderLabel']] as const) {
        const label = at(editBox![key]);
        const node = at(label.node);
        assert.equal(node._name, lastName, `EditBox.${key} 指到了 ${String(node._name)}`);
        const childUi = uitOf(node);
        const anchor = childUi._anchorPoint as { x: number; y: number };
        assert.equal(anchor.x, 0);
        assert.equal(anchor.y, 1, 'EditBox 的 Label 按左上角定位（引擎会重置节点位置）');
        assert.deepEqual(
            [(childUi._contentSize as { width: number }).width, (childUi._contentSize as { height: number }).height],
            [w - 2, h],
            'Label 尺寸 = EditBox 去掉左侧 2px 内边距',
        );
        const lpos = node._lpos as { x: number; y: number };
        assert.equal(lpos.x, -w / 2 + 2, '与 EditBox._updateLabelPosition 的 offX + LEFT_PADDING 一致');
        assert.equal(lpos.y, h / 2);
        assert.equal(label._verticalAlign, 1, '单行文字用垂直居中填满 56 高，不能贴顶');
    }
    // FGUI 原稿 `<text input="true" prompt="请输入玩家名称">` **没写 maxLength** ⇒ 新端按用途自定：
    // 登录名 40 / GM 面板 64 / 这里 24（同一工程里都是自定值，没有统一口径可抄）
    assert.equal(editBox!._maxLength, 24, '搜索框上限 24');

    // 搜索按钮：146×67、scale 1，白字 + 描边（黄底主按钮同款文字样式）
    const searchBtn = all.find((entry) => entry && entry.__type__ === 'cc.Node' && entry._name === 'SearchBtn')!;
    assert.deepEqual(searchBtn._lscale, { __type__: 'cc.Vec3', x: 1, y: 1, z: 1 });
    const btnUi = uitOf(searchBtn);
    assert.deepEqual(
        [(btnUi._contentSize as { width: number }).width, (btnUi._contentSize as { height: number }).height],
        [146, 67],
    );
    const labelChild = all[((searchBtn._children as { __id__: number }[])[0]).__id__];
    const text = all[((labelChild._components as { __id__: number }[])[1]).__id__];
    assert.deepEqual(text._color, { __type__: 'cc.Color', r: 255, g: 250, b: 240, a: 255 }, '搜索按钮要白字描边');
    assert.equal(text._enableOutline, true);
    assert.equal(text._outlineWidth, 2);
});

test('C11 好友申请按钮挂工程通用 RedDot（数字红点 = 待处理申请数）', () => {
    const { all } = PREFABS.find((item) => item.rootName === 'Friend')!;
    const dot = all.find((entry) => entry && entry.__type__ === 'cc.Node' && entry._name === 'ApplyRedDot');
    assert.ok(dot, '好友弹窗根下必须有 ApplyRedDot（父节点常驻，onLoad 才会跑）');
    assert.equal(dot!._lpos.x, 114);
    assert.equal(dot!._lpos.y, -354.5);
    assert.deepEqual(dot!._lscale, { __type__: 'cc.Vec3', x: 1.2, y: 1.2, z: 1 });
    const redDot = ((dot!._components as { __id__: number }[]) || [])
        .map((ref) => all[ref.__id__])
        .find((comp) => comp.__type__ === '5fa5aSCCTRI/Y8zkguS79+z');
    assert.ok(redDot, 'ApplyRedDot 必须挂公共 RedDot 组件');
    const icon = all[redDot!.icon.__id__];
    assert.equal(icon._spriteFrame.__uuid__, '84c85dbf-f6d0-4171-bcf6-66c163725f67@f9941');
    assert.match(PAGE_CODE, /setRedDot\(layout\.showApplyList \? snapshot\.applyRows\.length : 0, RED_DOT_TYPE_NUMBER\)/);
});

// ============================================================
// D. 数据管道接线（源码文本 —— 这些模块依赖 cc / 网络，跑不进 Node）
// ============================================================

function readSource(path: string): string {
    assert.ok(existsSync(path), `源码不存在：${path}`);
    return readFileSync(path, 'utf8');
}

/** 剥掉注释，只留代码（做「代码里**没有**出现某某标识符」这类断言时必须先剥）。 */
function stripComments(src: string): string {
    return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

const FRIEND_DIR = 'assets/script/app/friend';
const REPO_SRC = readSource(`${FRIEND_DIR}/FriendRepository.ts`);
const REPO_CODE = stripComments(REPO_SRC);
const PAGE_CODE = stripComments(readSource(`${FRIEND_DIR}/FriendPage.ts`));
const APPLY_PAGE_CODE = stripComments(readSource(`${FRIEND_DIR}/FriendApplyPage.ts`));
const GET_END_PAGE_CODE = stripComments(readSource(`${FRIEND_DIR}/FriendGetEndPage.ts`));
const MSG_SRC = readSource(`${FRIEND_DIR}/RequestFriendMsg.ts`);
const TABLE_SRC = readSource(`${FRIEND_DIR}/FriendTable.ts`);
const AVATAR_SRC = readSource(`${FRIEND_DIR}/FriendAvatar.ts`);
const ROUTE_SRC = readSource('assets/script/app/main/MainEntranceRoute.ts');
const LIST_SRC = readSource('assets/script/app/main/MainEntranceList.ts');
const OPEN_TABLE = 'assets/remoteRef/open.json';

test('D1 三个页面的 prefabPath 大小写正确（真机区分大小写，写错就是黑屏）', () => {
    const cases: readonly (readonly [string, string, string])[] = [
        [FRIEND_DIR + '/FriendPage.ts', PAGE_CODE, 'ui/Friend/Friend'],
        [FRIEND_DIR + '/FriendApplyPage.ts', APPLY_PAGE_CODE, 'ui/Friend/FriendApply'],
        [FRIEND_DIR + '/FriendGetEndPage.ts', GET_END_PAGE_CODE, 'ui/Friend/FriendGetEnd'],
    ];
    for (const [label, code, path] of cases) {
        assert.ok(code.includes(`static prefabPath = '${path}'`), `${label} 的 prefabPath 必须是 '${path}'`);
        assert.ok(existsSync(assetPath(`${path}.prefab`)), `磁盘上没有 assets/resources/${path}.prefab`);
        assert.ok(existsSync(assetPath(`${path}.prefab.meta`)), `缺 ${path}.prefab.meta（不会被编辑器导入）`);
    }
});

test('D2 ⚠️ 三张表都走 `CacheMgr`（服务端会推），**不自己存快照**', () => {
    for (const getter of ['getTlCmdFriend()', 'getTlCmdFriendApply()', 'getTlCmdFriendBlack()', 'getTlCmdRole()']) {
        assert.ok(REPO_CODE.includes(getter), `Repository 必须从缓存取 ${getter}`);
    }
    // 三张分表在 protoCache 里 ⇒ 不能当配置表读
    assert.ok(!REPO_CODE.includes(`getRefAllAsync('CmdFriend')`), 'CmdFriend 是缓存表，不是配置表');
    // 只有 `gameConfig` 是配置表
    assert.ok(REPO_CODE.includes(`readRows(GAME_CONFIG_TABLE)`), 'friend* 上限必须读 gameConfig');
    // 推荐列表 / 我申请过谁 = 内存（老端 ModelFriend 同理），不能假装有缓存
    assert.ok(REPO_CODE.includes('private suggestRaw: unknown[] = []'));
    assert.ok(REPO_CODE.includes('private readonly appliedIds = new Set<string>()'));
});

test('friend › D3 ⚠️ 写请求必须走 `sendGameRequest`（超时 / 离线 / catch 统一收口）', () => {
    assert.ok(REPO_CODE.includes('GameNet.sendRequest('), '必须走公共发包壳');
    assert.ok(REPO_CODE.includes(`tag: 'Friend'`), '必须带 Friend tag');
    assert.ok(REPO_SRC.includes(`import { WRITE_TIMEOUT_MS } from '../net/Timeouts';`), '写超时走公共真源');
    // 给测试用的导出（避免测试里硬编码）
    assert.ok(REPO_SRC.includes('export const FRIEND_WRITE_TIMEOUT_MS'));
});

test('D4 ⚠️ `targetId` 必须发**十进制字符串**（`LongBits.from` 把普通对象当 zero ⇒ id 静默变 0）', () => {
    assert.ok(REPO_CODE.includes('const id = toIdString(targetId)'), '发之前必须过 toIdString');
    assert.ok(REPO_CODE.includes(`if (!id) return Promise.resolve(NetRequestStatus.Failed)`), 'id 认不出来就别发');
    // 批量删除是唯一一个数组请求体
    assert.ok(REPO_CODE.includes('new RequestFriendsRemove({ targetId: ids }'), '删除好友的 targetId 是数组');
    for (const cls of ['RequestFriendGetEnd(', 'RequestFriendSendEnd(', 'RequestFriendsBlack(']) {
        assert.ok(REPO_CODE.includes(`new ${cls}{ targetId`), `${cls} 的单发请求体必须是 { targetId }`);
    }
});

test('D5 14 个协议类的 proto 名与老端一致（改一个字母就是静默发不出去）', () => {
    const EXPECT_PROTO: Readonly<Record<string, string>> = {
        RequestFriendsApply: 'CmdFriendsApplyReqMsg',
        RequestFriendsAdd: 'CmdFriendsAddReqMsg',
        RequestFriendsRefuse: 'CmdFriendsRefuseReqMsg',
        RequestFriendsRemove: 'CmdFriendsRemoveReqMsg',
        RequestFriendsBlack: 'CmdFriendsBlackReqMsg',
        RequestFriendBlackRemove: 'CmdFriendBlackRemoveReqMsg',
        RequestFriendsSearch: 'CmdFriendsSearchReqMsg',
        RequestFriendGetEnd: 'CmdFriendGetEndReqMsg',
        RequestFriendGetEndOneKey: 'CmdFriendGetEndOneKeyReqMsg',
        RequestFriendSendEnd: 'CmdFriendSendEndReqMsg',
        RequestFriendSendEndOneKey: 'CmdFriendSendEndOneKeyReqMsg',
        RequestdFriendAgreeOneKey: 'CmdFriendAgreeOneKeyReqMsg',
        RequestdFriendRefuseOneKey: 'CmdFriendRefuseOneKeyReqMsg',
        RequestdFriendRefreshSuggest: 'CmdFriendRefreshSuggestReqMsg',
    };
    for (const [cls, proto] of Object.entries(EXPECT_PROTO)) {
        assert.ok(MSG_SRC.includes(`export class ${cls} `), `缺请求类 ${cls}`);
        assert.ok(
            MSG_SRC.includes(`return '${proto}'`),
            `${cls} 的 proto 名必须是 '${proto}'`,
        );
    }
    // 老端两个拼写错误（`Requestd…`）保留原样，便于按名字检索
    assert.ok(MSG_SRC.includes('RequestdFriendAgreeOneKey'));
    assert.ok(MSG_SRC.includes('RequestdFriendRefreshSuggest'));
});

test('D6 本会话内存 + 本地补丁：Repository 用了 `pickPatchedCmd` / `friendFingerprint`', () => {
    assert.ok(REPO_CODE.includes('pickPatchedCmd('), '`load()` 里必须按指纹决定用补丁还是缓存');
    assert.ok(REPO_CODE.includes('friendFingerprint('), '打补丁时必须记下当时缓存行的指纹');
    assert.ok(REPO_CODE.includes('this.localPatches.set('), 'Rsp 回带的数据要存进本地补丁');
    assert.ok(REPO_CODE.includes('private readonly localPatches = new Map<string, IFriendPatch>()'));
    // 补丁只在 Rsp 里回带的四条请求上打（一键两条 + 单发两条）
    for (const call of ['this.patchOne(rsp?.friend)', 'this.patchMany(rsp?.friendList)']) {
        assert.ok(REPO_CODE.includes(call), `缺 ${call}`);
    }
});

test('D7 ⚠️ 三个页面的 `renderItemFn` 都只绑**一次**（在 `onInit`，不在 `onOpen`）', () => {
    const cases: readonly (readonly [string, string, string])[] = [
        ['FriendPage', PAGE_CODE, 'this.rowList.renderItemFn ='],
        ['FriendApplyPage', APPLY_PAGE_CODE, 'this.applyList.renderItemFn ='],
        ['FriendGetEndPage', GET_END_PAGE_CODE, 'this.rowList.renderItemFn ='],
    ];
    for (const [label, code, needle] of cases) {
        const hits = code.split(needle).length - 1;
        assert.equal(hits, 1, `${label}: \`renderItemFn\` 必须恰好赋值 1 次（放 onOpen 会随每次打开叠加）`);
        // ⚠️ 用 `onInit(` / `onOpen(`（不带修饰符）—— 页面里的签名是 `protected async onOpen()`
        const initAt = code.indexOf('onInit(');
        const openAt = code.indexOf('onOpen(');
        const bindAt = code.indexOf(needle);
        assert.ok(initAt >= 0 && openAt > initAt, `${label} 的 onInit/onOpen 顺序不对`);
        assert.ok(bindAt > initAt && bindAt < openAt, `${label}: 绑定必须在 onInit 里、onOpen 之前`);
        // 回调里按 index 现取，禁闭包捕获本趟入参
        assert.ok(code.includes('(node, index) => this.renderRow(node, index)'), `${label} 的回调必须按 index 现取`);
    }
});

test('D8 ⚠️ 两个子弹窗与主容器不再手动等 `nextPopupFrame()`（由 VirtualScrollView.start 自动消费）', () => {
    for (const [label, code] of [['FriendApplyPage', APPLY_PAGE_CODE], ['FriendGetEndPage', GET_END_PAGE_CODE]] as const) {
        assert.ok(!code.includes('nextPopupFrame()'), `${label}: 不应再手写 nextPopupFrame()`);
        assert.ok(code.includes('this.present('), `${label}: 铺列表要收一个入口`);
    }
    assert.ok(!PAGE_CODE.includes('nextPopupFrame()'), '主容器同样无需手写 nextPopupFrame()');
    // 载荷并发用 revision 守卫（同一存活期在途回来的旧数据不许落地）；关闭由 alive 覆盖。
    for (const [label, code] of [['FriendPage', PAGE_CODE], ['FriendApplyPage', APPLY_PAGE_CODE], ['FriendGetEndPage', GET_END_PAGE_CODE]] as const) {
        assert.ok(code.includes('++this.revision'), `${label}: 必须有同存活期 revision 守卫`);
        assert.ok(code.includes('private get alive'), `${label}: 必须有 alive 守卫`);
        assert.ok(!/protected onClose\(\): void \{[\s\S]{0,120}?this\.revision \+= 1/.test(code),
            `${label}: 关闭已由 alive 覆盖，不得再递增 revision`);
    }
});

test('D9 头像加载走 `HeadArt` 的唯一入口，不自己拼路径（拼错静默留白）', () => {
    assert.ok(AVATAR_SRC.includes("from '../HeadArt'"), '头像必须走 HeadArt');
    assert.ok(AVATAR_SRC.includes('loadHeadFrame('), '用 loadHeadFrame，不要自己拼 icon.json 路径');
    assert.ok(!AVATAR_SRC.includes('resources.load('), '不要绕过唯一入口自己 load');
    // 两道保护：同一 id 不重复加载 / 换 id 后在途结果作废
    assert.ok(AVATAR_SRC.includes('generation'), '必须有 generation 作废旧结果（否则虚拟列表复用会串头像）');
    assert.ok(AVATAR_SRC.includes('if (this.appliedId === avatarId) return'), '同 id 直接返回（不能先递增再判等）');
});

test('D10 ⚠️ 入口白名单**两处**都要登记（漏一处：入口不弹面板或弹了没内容）', () => {
    assert.ok(ROUTE_SRC.includes('LayerFriend: EntrancePopupKey.Friend'), 'MainEntranceRoute 缺 LayerFriend');
    assert.ok(ROUTE_SRC.includes(`Friend = 'friend'`), "EntrancePopupKey 枚举要有 Friend = 'friend'");
    assert.ok(LIST_SRC.includes("import { FriendPage }"), 'MainEntranceList 要 import FriendPage');
    assert.ok(LIST_SRC.includes('[EntrancePopupKey.Friend]: FriendPage'), 'MainEntranceList.POPUP_CLASSES 缺 Friend');
    // 与 open.json 对得上：refId=206 / url=LayerFriend / belond=3
    const rows = JSON.parse(readFileSync(OPEN_TABLE, 'utf8')) as Array<Record<string, unknown>>;
    const found = rows.find((row) => Number(row.refId) === 206);
    assert.ok(found, 'open.json 里应当有 refId=206');
    assert.equal(found!.url, 'LayerFriend');
    assert.equal(Number(found!.belond), 3);
});

test('D11 私聊入口开启：`FRIEND_CHAT_AVAILABLE = true`，行内私聊按私聊频道打开 ChatPage', () => {
    assert.ok(PAGE_CODE.includes('const FRIEND_CHAT_AVAILABLE = true'), '聊天开关必须是 true，且是常量');
    // 传下去而不是抄在行组件里
    assert.ok(PAGE_CODE.includes('chatAvailable: FRIEND_CHAT_AVAILABLE'));
    assert.ok(PAGE_CODE.includes("from '../chat/ChatPage'"), '私聊入口必须走 ChatPage');
    assert.ok(PAGE_CODE.includes('ChatChannel.Private'), '私聊必须指定私聊频道');
    assert.ok(PAGE_CODE.includes('roleId: id'), '私聊目标 roleId 取自行上的好友 id');
    // 页面里不许出现老端的聊天入口
    assert.ok(!PAGE_CODE.includes('ModelTeam'), 'Demo3.8 没有队伍系统');
});

test('D12 判定与文案分层：`FriendTable` 不 import `FriendTexts`（保住「文案 → 判定」的单向边）', () => {
    assert.ok(!TABLE_SRC.includes("from './FriendTexts'"), 'FriendTable 不能引 FriendTexts');
    assert.ok(!TABLE_SRC.includes("from './FriendArt'"), '判定不该知道美术');
    // FriendTable 只依赖纯时间常量与零 import 的 RequestGuard（不引 UI/文案/美术）
    const imports = [...TABLE_SRC.matchAll(/^import .*? from '(.+?)';/gm)].map((hit) => hit[1]);
    assert.deepEqual(imports, ['../../core/time/TimeMs', '../net/RequestGuard'], `FriendTable 的依赖集变了：${imports.join(', ')}`);
});

test('D13 点击好友行打开其他玩家信息：主弹窗（列表/添加/黑名单）与两个子弹窗均接入 onItemClickFn', async () => {
    for (const [label, code, prop] of [
        ['FriendPage', PAGE_CODE, 'this.rowList.onItemClickFn ='],
        ['FriendApplyPage', APPLY_PAGE_CODE, 'this.applyList.onItemClickFn ='],
        ['FriendGetEndPage', GET_END_PAGE_CODE, 'this.rowList.onItemClickFn ='],
    ] as const) {
        const initAt = code.indexOf('onInit(');
        const openAt = code.indexOf('onOpen(');
        const bindAt = code.indexOf(prop);
        assert.equal(code.split(prop).length - 1, 1, `${label}: onItemClickFn 必须恰好绑定 1 次`);
        assert.ok(bindAt > initAt && bindAt < openAt, `${label}: onItemClickFn 必须在 onInit 中绑定`);
    }

    const opened: Array<{ userData?: { roleId: string; serverId: number } }> = [];
    const PlayerInfoOtherPage = {
        open: async (params: { userData?: { roleId: string; serverId: number } }) => {
            opened.push(params);
            return null;
        },
    };
    const fakeEventMgr = { on() {}, offTarget() {}, emit() {} };
    const cc = ccStub({
        Button: class { static EventType = { CLICK: 'click' }; },
        EditBox: class {},
        Label: class {},
        Node: class { static EventType = { TRANSFORM_CHANGED: 't', SIZE_CHANGED: 's' }; },
        Sprite: class {},
        SpriteFrame: class {},
        UITransform: class {},
    });
    class FakePopupBase {
        isPopupOpen = true;
        node = { isValid: true, getChildByName: () => null };
        closeByButton() {}
    }
    const baseModules = {
        cc,
        '/EventMgr': { EventMgr: { instance: fakeEventMgr } },
        '/FW': { FW: { showTip() {} } },
        '/PopupBase': { PopupBase: FakePopupBase },
        '/VScrollView': { VirtualScrollView: class {} },
        '/CardLineupIcons': { loadArt: async () => null },
        '/ChatPage': { ChatPage: { open: async () => null } },
        '/ChatTable': { ChatChannel: { Private: 3 } },
        '/PlayerInfoOtherPage': { PlayerInfoOtherPage },
        '/RedDot': { RedDot: class {} },
        '/RedDotState': { RED_DOT_TYPE_NUMBER: 1 },
        '/PanelHeader': { PanelHeader: class {} },
        '/FriendArt': { FRIEND_ART },
        '/FriendRepository': { friendRepository: {} },
        '/FriendApplyPage': { FriendApplyPage: { open: async () => null } },
        '/FriendGetEndPage': { FriendGetEndPage: { open: async () => null } },
        '/FriendEvents': { FriendRowEvent },
        '/FriendRow': { FriendRow: class {} },
        '/FriendApplyRow': { FriendApplyRow: class {} },
        '/FriendGetEndRow': { FriendGetEndRow: class {} },
        '/FriendTabButton': { FriendTabButton: class {} },
        '/FriendTable': FriendTable,
        '/FriendTexts': FriendTexts,
        '/RequestGuard': { NetRequestStatus },
    };

    const makeNode = () => ({
        active: true,
        position: { x: 0, y: 0, z: 0 },
        on() {},
        off() {},
        setPosition() {},
        getComponent: () => ({ height: 400, setContentSize() {} }),
        getChildByName: () => null,
        getComponentsInChildren: () => [],
    });
    const makeLabel = () => ({ string: '', node: makeNode() });
    const makeSprite = () => ({ node: makeNode() });

    // 1. FriendPage：好友列表 / 黑名单 / 删除模式
    const friendMod = loadTsModule<{ FriendPage: new () => any }>(`${FRIEND_DIR}/FriendPage.ts`, { modules: baseModules });
    assert.deepEqual(friendMod.unresolved, []);
    const page = new friendMod.exports.FriendPage();
    page.header = { bindClose() {} };
    page.rowList = { spacing: 0, content: null, node: makeNode(), refreshViewportSize() {}, refreshList() {}, scrollToTop() {} };
    page.listBackground = makeSprite();
    page.scrollBar = makeNode();
    page.scrollTrack = makeSprite();
    page.scrollThumb = makeSprite();
    page.batchRemoveButton = makeNode();
    page.batchRemoveLabel = makeLabel();
    page.sendOneKeyButton = makeNode();
    page.sendOneKeyLabel = makeLabel();
    page.getEndButton = makeNode();
    page.getEndLabel = makeLabel();
    page.removeOneKeyButton = makeNode();
    page.removeOneKeyLabel = makeLabel();
    page.refreshButton = makeNode();
    page.refreshLabel = makeLabel();
    page.applyListButton = makeNode();
    page.applyListLabel = makeLabel();
    page.searchButton = makeNode();
    page.searchField = makeNode();
    page.searchInput = { string: '' };
    page.tabBar = makeNode();
    page.friendCountLabel = makeLabel();
    page.blackCountLabel = makeLabel();
    page.sendTimesLabel = makeLabel();
    page.removeCountLabel = makeLabel();
    page.statBar = makeNode();
    page.sendStatCell = makeNode();
    page.statSep = makeNode();
    page.blackStatBar = makeNode();
    page.tagRow = makeNode();
    page.tagTitleLabel = makeLabel();
    page.tagCountLabel = makeLabel();
    page.removeCountPill = makeNode();
    page.setRepository({
        load: async () => ({
            friendRows: [row({ id: '9007199254740993', serverId: 12 })],
            suggestRows: [row({ id: '200', serverId: 8 })],
            blackRows: [row({ id: '300', serverId: 9 })],
            applyRows: [],
            appliedIds: new Set<string>(),
            config: FRIEND_CONFIG_DEFAULTS,
            leftSendTimes: 3,
            leftGetTimes: 3,
            selfId: '1',
            selfName: '我',
            now: 1_000_000,
        }),
        refreshSuggest: async () => NetRequestStatus.Ok,
    });
    page.onInit();
    await page.onOpen();

    await page.rowList.onItemClickFn(null, 0);
    assert.deepEqual(opened.map((item) => ({
        roleId: item.userData?.roleId,
        serverId: item.userData?.serverId,
    })), [{ roleId: '9007199254740993', serverId: 12 }]);

    // 删除模式下点击行不打开他人信息（避免误触勾选）
    page.onBatchRemoveClick();
    await page.rowList.onItemClickFn(null, 0);
    assert.equal(opened.length, 1);

    // 切黑名单页签点击可打开他人信息
    await page.onTabClick(FriendTab.Black);
    await page.rowList.onItemClickFn(null, 0);
    assert.deepEqual(
        { roleId: opened[1]?.userData?.roleId, serverId: opened[1]?.userData?.serverId },
        { roleId: '300', serverId: 9 },
    );

    // 2. FriendApplyPage & FriendGetEndPage
    const applyMod = loadTsModule<{ FriendApplyPage: new () => any }>(`${FRIEND_DIR}/FriendApplyPage.ts`, { modules: baseModules });
    assert.deepEqual(applyMod.unresolved, []);
    const applyPage = new applyMod.exports.FriendApplyPage();
    applyPage.header = { bindClose() {} };
    applyPage.applyList = { refreshList() {}, scrollToTop() {} };
    applyPage.refuseOneKeyButton = makeNode();
    applyPage.refuseOneKeyLabel = makeLabel();
    applyPage.agreeOneKeyButton = makeNode();
    applyPage.agreeOneKeyLabel = makeLabel();
    applyPage.emptyLabel = makeLabel();
    applyPage.pendingLabel = makeLabel();
    applyPage.capacityLabel = makeLabel();
    applyPage.setRepository({
        load: async () => ({
            friendRows: [],
            suggestRows: [],
            blackRows: [],
            applyRows: [row({ id: '400', serverId: 15 })],
            appliedIds: new Set<string>(),
            config: FRIEND_CONFIG_DEFAULTS,
            leftSendTimes: 3,
            leftGetTimes: 3,
            selfId: '1',
            selfName: '我',
            now: 1_000_000,
        }),
    });
    applyPage.onInit();
    await applyPage.onOpen();
    await applyPage.applyList.onItemClickFn(null, 0);
    assert.deepEqual(
        { roleId: opened[2]?.userData?.roleId, serverId: opened[2]?.userData?.serverId },
        { roleId: '400', serverId: 15 },
    );

    const getEndMod = loadTsModule<{ FriendGetEndPage: new () => any }>(`${FRIEND_DIR}/FriendGetEndPage.ts`, { modules: baseModules });
    assert.deepEqual(getEndMod.unresolved, []);
    const getEndPage = new getEndMod.exports.FriendGetEndPage();
    getEndPage.header = { bindClose() {} };
    getEndPage.rowList = { refreshList() {}, scrollToTop() {} };
    getEndPage.getEndOneKeyButton = makeNode();
    getEndPage.getEndOneKeyLabel = makeLabel();
    getEndPage.timesLabel = makeLabel();
    getEndPage.setRepository({
        load: async () => ({
            friendRows: [row({ id: '500', serverId: 21, todayReceive: true, todayTake: false })],
            suggestRows: [],
            blackRows: [],
            applyRows: [],
            appliedIds: new Set<string>(),
            config: FRIEND_CONFIG_DEFAULTS,
            leftSendTimes: 3,
            leftGetTimes: 3,
            selfId: '1',
            selfName: '我',
            now: 1_000_000,
        }),
    });
    getEndPage.onInit();
    await getEndPage.onOpen();
    await getEndPage.rowList.onItemClickFn(null, 0);
    assert.deepEqual(
        { roleId: opened[3]?.userData?.roleId, serverId: opened[3]?.userData?.serverId },
        { roleId: '500', serverId: 21 },
    );
});

// ============================================================
// E. 文案表
// ============================================================

test('E1 文案表键齐全（页面只从这里取字，别处不许造字符串）', () => {
    assert.deepEqual([...FRIEND_TEXTS.tabLabels], ['好友列表', '添加好友', '黑名单']);
    assert.equal(FRIEND_ROW_TEXTS.gift, '赠体力');
    assert.equal(FRIEND_ROW_TEXTS.gifted, '已赠送');
    assert.equal(FRIEND_ROW_TEXTS.claim, '领体力');
    assert.equal(FRIEND_ROW_TEXTS.apply, '申请');
    assert.equal(FRIEND_ROW_TEXTS.applied, '已申请');
    assert.equal(FRIEND_ROW_TEXTS.remove, '移出');
    assert.equal(FRIEND_ROW_TEXTS.blocked, '已屏蔽');
    assert.equal(FRIEND_TEXTS.buttons.removeMode, '管理');
    assert.equal(FRIEND_TEXTS.buttons.removeModeBack, '返回');
    assert.equal(FRIEND_TEXTS.buttons.sendOneKey, '一键赠送');
    assert.equal(FRIEND_TEXTS.buttons.getEnd, '一键领取');
    assert.equal(FRIEND_TEXTS.buttons.refresh, '换一批');
    assert.equal(FRIEND_TEXTS.buttons.applyList, '好友申请');
    assert.equal(FRIEND_TEXTS.buttons.removeOneKey, '一键删除');
    assert.equal(FRIEND_TEXTS.buttons.search, '搜索');
    assert.equal(FRIEND_TEXTS.buttons.refuseOneKey, '一键拒绝');
    assert.equal(FRIEND_TEXTS.buttons.agreeOneKey, '一键同意');
    assert.equal(FRIEND_TEXTS.buttons.getEndOneKey, '一键领取');
    assert.equal(FRIEND_TEXTS.applyEmpty, '暂无申请');
    assert.equal(FRIEND_TEXTS.tags.add, '推荐好友');
    assert.equal(FRIEND_ROW_TEXTS.powerPrefix, '战力：');
    assert.equal(FRIEND_ROW_TEXTS.powerInline, '战力 ');
    assert.equal(FRIEND_ROW_TEXTS.online, '在线');
    assert.equal(FRIEND_TEXTS.tips.sendMax, '今日赠送次数已用完');
    assert.equal(FRIEND_TEXTS.tips.getMax, '今日领取次数已用完');
    assert.equal(FRIEND_TEXTS.tips.cantSearchSelf, '不能搜索自己');
});

test('E2 模板占位：计数 / 次数 / 体力数 / 人数都带 `{0}`（少一个就是「文案里没有数字」）', () => {
    assert.ok(FRIEND_TEXTS.templates.friendCount.includes('{0}') && FRIEND_TEXTS.templates.friendCount.includes('{1}'));
    assert.ok(FRIEND_TEXTS.templates.blackCount.includes('{0}'));
    assert.ok(FRIEND_TEXTS.templates.sendTimes.includes('{0}'));
    assert.ok(FRIEND_TEXTS.templates.getEndTimes.includes('{0}'));
    assert.ok(FRIEND_TEXTS.templates.removeSelect.includes('{0}'));
    assert.ok(FRIEND_TEXTS.templates.tagCount.includes('{0}'));
    assert.ok(FRIEND_ROW_TEXTS.endNumTemplate.includes('{0}'));
});

test('E3 `formatText`：顺序替换、缺参原样保留（一眼看出漏传）', () => {
    assert.equal(formatText('好友数：{0}/{1}', 3, 50), '好友数：3/50');
    assert.equal(formatText('今日还可赠送{0}次', 4), '今日还可赠送4次');
    assert.equal(formatText(FRIEND_TEXTS.templates.sendTimes, 4), '4次');
    assert.equal(formatText(FRIEND_TEXTS.templates.tagCount, 2), '（2人）');
    assert.equal(formatText(FRIEND_TEXTS.templates.pendingApplications, 2), '待处理申请 2人');
    assert.equal(formatText(FRIEND_TEXTS.templates.friendCapacity, 2, 100), '好友位 2/100');
    assert.equal(formatText('{0}/{1}', 1), '1/{1}', '缺参保留原样');
    assert.equal(formatText('没有占位'), '没有占位');
});

test('E4 `FRIEND_ROW_TEXTS` 与 `IFriendRowTexts` 结构等价（谁改字段名编译当场报错）', () => {
    const keys: readonly (keyof IFriendRowTexts)[] = [
        'gift', 'gifted', 'apply', 'applied', 'remove', 'take', 'claim', 'blocked',
        'powerPrefix', 'powerInline', 'online', 'offlineAgoTemplate', 'endNumTemplate',
    ];
    assert.deepEqual(Object.keys(FRIEND_ROW_TEXTS).sort(), [...keys].sort());
    assert.equal(FRIEND_ROW_TEXTS.gift, '赠体力');
    assert.equal(FRIEND_ROW_TEXTS.gifted, '已赠送');
    assert.equal(FRIEND_ROW_TEXTS.apply, '申请');
    assert.equal(FRIEND_ROW_TEXTS.applied, '已申请');
    assert.equal(FRIEND_ROW_TEXTS.remove, '移出');
    assert.equal(FRIEND_ROW_TEXTS.take, '领取');
    assert.equal(FRIEND_ROW_TEXTS.claim, '领体力');
    assert.equal(FRIEND_ROW_TEXTS.blocked, '已屏蔽');
    assert.equal(FRIEND_ROW_TEXTS.powerPrefix, '战力：');
    assert.equal(FRIEND_ROW_TEXTS.powerInline, '战力 ');
    assert.equal(FRIEND_ROW_TEXTS.online, '在线');
    assert.equal(FRIEND_ROW_TEXTS.offlineAgoTemplate, '{0}前');
    assert.equal(FRIEND_ROW_TEXTS.endNumTemplate, '体力数:{0}');
});
