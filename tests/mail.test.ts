/**
 * 邮件（老端 `LayerMail` / `LayerMailVerbose` / `ModelMail` / FGUI 包「邮件」）移植的回归网。
 *
 * 分五段：
 *
 *   A. **判定口径**（`MailTable`，零 `cc` 依赖的纯函数）—— 老端这些判定散在 `ModelMail` +
 *      `LayerMail` + `LayerMailVerbose` + `TimeUtil` 里（依赖 DI 容器 / FGUI 控制器 / 网络），
 *      没法单测；移植时收敛成传参纯函数，本段是它们唯一的回归网。含三处最容易静默失效的：
 *        ① **排序** `up = !take || !read`（有未领或未读的置顶，同组按 `sendTime` 降序）；
 *        ② **一键领取收 `!take` / 一键删除收 `read && take`**（两者互不包含，别想当然合并）；
 *        ③ **行的三态** `take ? 2 : read ? 1 : 0` 与「文本只给已读、印章只给已领取」两套显隐。
 *   B. **美术口径**（`MailArt` + `.png.meta` + 新增 6 张的全额校验）—— 九宫边框只存在 SpriteFrame
 *      资源上、`.prefab` 表达不了，漏配就是「整张被拉伸」且**不报错**。
 *   C. **prefab 结构 + 几何**（两个 prefab）—— 脚本组件 `__type__` 必须能从 `*.ts.meta` 反解
 *      （防 cid 抄错成 `MissingScript`）；节点位置必须与 FGUI XML 反解出的画布像素一致（0.5px）。
 *      ⚠️ 本模块**不加整体偏移**（原稿 `popBg xy=13,128` 就是画布坐标，不是 706×1202 居中）。
 *   D. **数据管道接线**（源码文本）—— 4 个协议名 + `MessageId` 登记、`withTimeout` / 离线早退、
 *      **不走 `GameCache`**、`renderItemFn` 属性赋值（不叠加监听）、`onOpen` 里 `nextPopupFrame`、入口白名单两处。
 *   E. **文案表**。
 *
 * 口径真源：
 *   - 设计：`zarts/art/UIProject/trunk/UIProject/assets/邮件/组件/**` +
 *           `共用组件/组件/弹窗/组件_公共弹窗_新.xml`
 *   - 老端：`client/assets/script/app/game/ctrl/main/Xiulian/LayerMail*.ts` +
 *           `.../model/mail/ModelMail.ts` + `.../utils/TimeUtil.ts`
 *   - 配置：新项目 `assets/remoteRef/gameConfig.json`（`maxMailNum=50` / `mailValid=40`）
 *           + `open.json`（refId=301）+ `item.json` / `roleProperty.json`（奖励图标两支）
 *
 * ⚠️ 四处**刻意与老端不同**（理由见 `MailDetailPage.ts` 文件头），本文件当契约钉住：
 *      ① 长文本不做滚动列表（统一走多行 Label）；
 *      ② 正文框固定 400、无奖励拉到 580（原稿靠 `gearSize` 切）；
 *      ③ 正文不带富文本样式（原稿是 `richtext ubb`）；
 *      ④ 奖励列表不做横向滚动（原稿 `overflow="scroll"`）。
 */

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { readSmallRefRows } from './helpers/ref-kvc';
import {
    MAIL_ART_NAMES,
    MAIL_ART_ROOT,
    MAIL_ROW_ICON_READ_NAME,
    MAIL_ROW_ICON_UNREAD_NAME,
    mailArtPath,
    mailRowIconRef,
    mailStampVisible,
    mailUnreadBadgeVisible,
} from '../assets/script/app/mail/MailArt';
import { COMMON_ART_ROOT, UI_BUTTON_ART_ROOT } from '../assets/script/app/ArtPaths';
import {
    MAIL_CONTENT_HEIGHT_NO_REWARD,
    MAIL_CONTENT_HEIGHT_WITH_REWARD,
    MAIL_LETTER_HEIGHT_NO_REWARD,
    MAIL_LETTER_HEIGHT_WITH_REWARD,
    MAIL_LETTER_WIDTH,
    MAIL_MAX_NUM_DEFAULT,
    MAIL_REWARD_LIST_HEIGHT,
    MAIL_REWARD_LIST_WIDTH,
    MAIL_REWARD_SLOT_COUNT,
    MAIL_REWARD_SLOT_GAP,
    MAIL_REWARD_SLOT_SIZE,
    MAIL_STATE_READ,
    MAIL_STATE_TAKEN,
    MAIL_STATE_UNREAD,
    MAIL_VALID_DAYS_DEFAULT,
    autoDeleteArgs,
    buildMailRowView,
    detailButtonText,
    mailRemainOf,
    mailRewardsOf,
    mailRewardsOfArray,
    mailStateOf,
    mailTimeText,
    nextDayStart,
    dayStart,
    normalizeMailDetail,
    normalizeMailRow,
    normalizeMailRows,
    parseMailConfig,
    pickDeletableIds,
    pickTakeIds,
    plainMailContent,
    sortMails,
} from '../assets/script/app/mail/MailTable';
import {
    MAIL_TEXTS,
    formatText,
} from '../assets/script/app/mail/MailTexts';
import { assetExists, assetPath } from './helpers/asset-paths';

const MAIL_DIR = assetPath('ui/Mail');
const PREFAB_MAIN = `${MAIL_DIR}/Mail.prefab`;
const PREFAB_DETAIL = `${MAIL_DIR}/MailDetail.prefab`;
/** `VirtualScrollView` 的 cid（同上）。 */
const LIST_CID = '544earF5qRLB4JTuTnSr11+';

/**
 * 行视图的文案模板 —— **真源是 `MailTexts`**。
 * `MailTable` 不 import `MailTexts`（D14），四档模板由页面传参 ⇒ 这里用真常量喂进去，
 * `mailTimeText` 一旦和文案表分叉（各写一套），A10 / E4 立刻红。
 */
const ROW_TEXTS = {
    remainingDays: MAIL_TEXTS.templates.remainingDays,
    takenText: MAIL_TEXTS.templates.taken,
    rowStatus: MAIL_TEXTS.templates.rowStatus,
    timeDays: MAIL_TEXTS.time.days,
    timeHours: MAIL_TEXTS.time.hours,
    timeMinutes: MAIL_TEXTS.time.minutes,
    timeJustNow: MAIL_TEXTS.time.justNow,
};

// ============================================================
// 夹具
// ============================================================

const row = (over: Partial<{ id: string; read: boolean; take: boolean; sendTime: number; title: string }> = {}) => ({
    id: '1',
    read: false,
    take: false,
    sendTime: 0,
    title: '',
    ...over,
});

/** 反向断言前先剥注释（规则 104：注释里会写反例）。 */
function stripSourceComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1');
}

/** 读 prefab 的扁平数组，给节点补 `__id__`。 */
function loadPrefab(file: string) {
    const objs = JSON.parse(readFileSync(file, 'utf8')) as any[];
    objs.forEach((o, i) => { if (o && o.__type__ === 'cc.Node') o.__id__ = i; });
    const byId = (id: number) => (id == null ? null : objs[id]);
    const root = objs.find((o) => o && o.__type__ === 'cc.Node' && o._parent == null);
    const comp = (node: any, type: string) => node == null ? null : (node._components ?? [])
        .map((c: any) => byId(c.__id__))
        .find((c: any) => c && c.__type__ === type) ?? null;
    const pick = (path: string) => {
        let cur: any = root;
        for (const seg of path.split('/')) {
            cur = (cur?._children ?? []).map((c: any) => byId(c.__id__)).find((c: any) => c && c._name === seg);
            if (!cur) return null;
        }
        return cur;
    };
    return { objs, root, byId, comp, pick };
}

/** 反解画布包围盒：只信 `contentSize + anchorPoint`（禁 `getBoundingBoxToWorld`，会并上子节点）。 */
function canvasBox(P: ReturnType<typeof loadPrefab>, path: string) {
    const node = P.pick(path);
    assert.ok(node, `${path} 不存在`);
    const ut = P.comp(node, 'cc.UITransform');
    let dx = 0, dy = 0, cur: any = node;
    while (cur && cur !== P.root && cur._parent != null) {
        dx += cur._lpos.x;
        dy += cur._lpos.y;
        cur = P.byId(cur._parent.__id__);
    }
    const w = ut ? ut._contentSize.width : 0;
    const h = ut ? ut._contentSize.height : 0;
    const a = ut ? ut._anchorPoint : { x: 0.5, y: 0.5 };
    const ax = 360 + dx;
    const ay = 640 - dy;
    return {
        cx: ax, cy: ay, left: ax - a.x * w, top: ay - (1 - a.y) * h,
        right: ax + (1 - a.x) * w, bottom: ay + a.y * h, w, h, ax: a.x, ay: a.y,
    };
}

/** 画布坐标断言（容差 0.5px）。 */
function assertCanvas(P: ReturnType<typeof loadPrefab>, path: string, want: Record<string, number>) {
    const b = canvasBox(P, path) as unknown as Record<string, number>;
    for (const [key, value] of Object.entries(want)) {
        assert.ok(Math.abs(b[key] - value) <= 0.5, `${path}.${key} = ${b[key]}，应为 ${value}`);
    }
}

/** `*.ts.meta` 的 uuid 集合（cid 反解用）。 */
function classIdsOfTagged(...files: string[]): Set<string> {
    const out = new Set<string>();
    for (const file of files) {
        const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as { uuid: string; subMetas?: Record<string, { uuid: string }> };
        out.add(meta.uuid);
        for (const sub of Object.values(meta.subMetas ?? {})) out.add(sub.uuid);
    }
    return out;
}

/** 读 png 的 SpriteFrame 子资源 userData（九宫边框 / 原始尺寸）。 */
function metaOf(pngFile: string): any {
    const meta = JSON.parse(readFileSync(`${pngFile}.meta`, 'utf8')) as any;
    return meta.subMetas?.f9941?.userData ?? {};
}

/** 直接从 PNG 的 IHDR 读宽高（不依赖任何图像库）—— 核对 `.png.meta` 记的尺寸没配错图。 */
function pngSize(file: string): { w: number; h: number } {
    const buf = readFileSync(file);
    assert.equal(buf.readUInt32BE(12), 0x49484452, `${file} 不是 PNG（缺 IHDR）`);
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

// ============================================================
// A. 判定口径（MailTable）
// ============================================================

test('A1 `mailStateOf`：take 优先于 read（三态 = 0 未读 / 1 已读 / 2 已领取）', () => {
    assert.equal(mailStateOf({ read: false, take: false }), MAIL_STATE_UNREAD);
    assert.equal(mailStateOf({ read: true, take: false }), MAIL_STATE_READ);
    assert.equal(mailStateOf({ read: false, take: true }), MAIL_STATE_TAKEN);
    // ⚠️ 已领取但 read=false（服务端没回写已读）仍算已领取 —— 顺序不能反
    assert.equal(mailStateOf({ read: true, take: true }), MAIL_STATE_TAKEN);
});

test('A2 ⚠️ `sortMails`：`up = !take || !read` 置顶，同组按 `sendTime` 降序（逐字对 ModelMail）', () => {
    const rows = [
        row({ id: 'done-old', read: true, take: true, sendTime: 100 }),
        row({ id: 'unread-new', read: false, take: false, sendTime: 300 }),
        row({ id: 'done-new', read: true, take: true, sendTime: 200 }),
        row({ id: 'read-no-take', read: true, take: false, sendTime: 50 }),
    ];
    assert.deepEqual(sortMails(rows).map((r) => r.id), ['unread-new', 'read-no-take', 'done-new', 'done-old']);
});

test('A3 `sortMails` 不改入参（`Array.from` 复制，禁 `[...x]`）', () => {
    const rows = [row({ id: '1', sendTime: 1 }), row({ id: '2', sendTime: 9 })];
    const before = rows.map((r) => r.id);
    sortMails(rows);
    assert.deepEqual(rows.map((r) => r.id), before);
});

test('A4 ⚠️ `pickTakeIds` 收 `!take`、`pickDeletableIds` 收「已读且已领」（两个集合不重叠、不互补）', () => {
    const rows = [
        row({ id: 'a', read: false, take: false }),   // 领取 ✓ / 删除 ✗
        row({ id: 'b', read: true, take: false }),    // 领取 ✓ / 删除 ✗
        row({ id: 'c', read: true, take: true }),     // 领取 ✗ / 删除 ✓
        row({ id: 'd', read: false, take: true }),    // 领取 ✗ / 删除 ✗（已领但没读）
    ];
    assert.deepEqual(pickTakeIds(rows), ['a', 'b']);
    assert.deepEqual(pickDeletableIds(rows), ['c']);
    // 「已领但没读」不进任何一支 —— 老端 `read + take == 0` 也收不到它
    assert.equal(pickTakeIds(rows).includes('d'), false);
    assert.equal(pickDeletableIds(rows).includes('d'), false);
});

test('A5 空列表 / 全已读已领 ⇒ 删除集合为空（调用方据此给提示、不发请求）', () => {
    assert.deepEqual(pickDeletableIds([]), []);
    assert.deepEqual(pickTakeIds([]), []);
    assert.deepEqual(pickDeletableIds([row({ id: 'x', read: true, take: true })]), ['x']);
});

test('A6 ⚠️ `normalizeMailRow`：`read` / `take` 是 boolean —— 不能用 `toIdString`（`toIdString(true) === ""`）', () => {
    const parsed = normalizeMailRow({ id: '7', read: true, take: false, sendTime: '60', title: 't' });
    assert.ok(parsed);
    assert.equal(parsed!.read, true);
    assert.equal(parsed!.take, false);
    assert.equal(parsed!.sendTime, 60000, 'sendTime 是秒 ⇒ 必须 ×1000');
    assert.equal(normalizeMailRow({ id: '8', sendTime: 1796000000000 })!.sendTime, 1796000000000,
        '服务端实际下发毫秒时间戳 ⇒ 达到 1e12 后原样保留，不能再 ×1000');
    // 非 true 一律按 false（`1` / `'1'` / 缺失都不能变成 true）
    assert.equal(normalizeMailRow({ id: '1', read: 1, take: '1' })!.read, false);
    assert.equal(normalizeMailRow({ id: '1', read: 1, take: '1' })!.take, false);
});

test('A7 `normalizeMailRow`：id 认不出 ⇒ null（不抛）；`Long` 形状归一化成十进制字符串', () => {
    assert.equal(normalizeMailRow(null), null);
    assert.equal(normalizeMailRow(undefined), null);
    assert.equal(normalizeMailRow({}), null);
    assert.equal(normalizeMailRow({ id: '' }), null);
    // Long 形状（protobufjs 的 Long 有 low/high/unsigned）
    const long = normalizeMailRow({ id: { low: 42, high: 0, unsigned: false } });
    assert.equal(long?.id, '42');
});

test('A8 `normalizeMailRows`：丢 null、丢重复 id、非数组给空数组（不抛）', () => {
    assert.deepEqual(normalizeMailRows(null), []);
    assert.deepEqual(normalizeMailRows(undefined as unknown as []), []);
    assert.deepEqual(normalizeMailRows('nope' as unknown as []), []);
    const rows = normalizeMailRows([{ id: '1' }, null, { id: '1' }, { id: '2' }, 'x']);
    assert.deepEqual(rows.map((r) => r.id), ['1', '2']);
});

test('A9 ⚠️ `nextDayStart` 是「次日 **0 点**」—— 老端函数名叫 `getNextDay12` 但实现是 0 点', () => {
    const t = new Date(2026, 8, 23, 15, 30, 45, 0).getTime();
    const next = new Date(nextDayStart(t));
    assert.equal(next.getFullYear(), 2026);
    assert.equal(next.getMonth(), 8);
    assert.equal(next.getDate(), 24);
    assert.equal(next.getHours(), 0);
    assert.equal(next.getMinutes(), 0);
    assert.equal(next.getSeconds(), 0);
    assert.equal(dayStart(t), new Date(2026, 8, 23).getTime());
});

test('A10 `mailTimeText` 四档 + 「跨过次日后按天算」的基准切换（老端 TimeUtil）', () => {
    const now = new Date(2026, 8, 23, 10, 0, 0, 0).getTime();
    // 刚刚（< 1 分钟）
    assert.equal(mailTimeText(now - 30 * 1000, now, ROW_TEXTS), '刚刚');
    // 分钟档
    assert.equal(mailTimeText(now - 5 * 60 * 1000, now, ROW_TEXTS), '5分钟前');
    // 小时档（同一天，未跨日）
    assert.equal(mailTimeText(new Date(2026, 8, 23, 8, 0, 0, 0).getTime(), now, ROW_TEXTS), '2小时前');
    // 跨日 ⇒ 基准切到「发送当天 0 点」⇒ 天数
    assert.equal(mailTimeText(new Date(2026, 8, 22, 9, 0, 0, 0).getTime(), now, ROW_TEXTS), '1天前');
    // ⚠️ 昨天 23:00 的邮件，今天 00:10 看到 → 也是「1天前」（不是「10分钟前」）
    assert.equal(
        mailTimeText(new Date(2026, 8, 22, 23, 0, 0, 0).getTime(), new Date(2026, 8, 23, 0, 10, 0, 0).getTime(), ROW_TEXTS),
        '1天前',
    );
    // ⚠️ 天数是 `floor(总小时数 / 24)`（老端 `timeSec2HMS.h = floor(time/3600)` 是**总**小时）
    //    ⇒ 09-20 12:00 在 09-23 10:00 看到 = 82 小时 = **3** 天，不是「2天前」。
    assert.equal(mailTimeText(new Date(2026, 8, 20, 12, 0, 0, 0).getTime(), now, ROW_TEXTS), '3天前');
    // 非法入参给空串（不把 `NaN天前` 写到 Label 上）
    assert.equal(mailTimeText(0, now, ROW_TEXTS), '');
    assert.equal(mailTimeText(now - 1000, 0, ROW_TEXTS), '');
});

test('A11 `parseMailConfig` + `autoDeleteArgs`：`gameConfig` 两个键，缺项取兜底 50 / 40', () => {
    assert.deepEqual(parseMailConfig([{ key: 'maxMailNum', value: 50 }, { key: 'mailValid', value: 40 }]),
        { maxNum: 50, validDays: 40 });
    assert.deepEqual(parseMailConfig([]), { maxNum: MAIL_MAX_NUM_DEFAULT, validDays: MAIL_VALID_DAYS_DEFAULT });
    assert.deepEqual(autoDeleteArgs({ maxNum: 50, validDays: 40 }), [40, 50]);
});

test('A12 ⚠️ `gameConfig` 现值就是 50 / 40 —— 与 FGUI 文案「超过40天…总数超出50」对上', () => {
    const rows = readSmallRefRows('gameConfig') as { key: string; value: unknown }[];
    const config = parseMailConfig(rows);
    assert.equal(config.validDays, 40);
    assert.equal(config.maxNum, 50);
    assert.equal(formatText(MAIL_TEXTS.templates.autoDelete, ...autoDeleteArgs(config)),
        '超过40天未领取或未领取总数超出50的将会自动删除');
});

test('A13 `plainMailContent`：`<br/>` 是换行（普通 Label 不认，必须换掉）', () => {
    assert.equal(plainMailContent('a<br/>b'), 'a\nb');
    assert.equal(plainMailContent('<br/>a<br/><br/>b'), '\na\n\nb');
    assert.equal(plainMailContent(undefined as unknown as string), '');
});

test('A14 `mailRewardsOf`：`CmdGoodsList.tlCmdGoods`；`number` 是字符串的 Long', () => {
    const list = { tlCmdGoods: [{ resId: 10001, number: '3', quality: 3 }, { resId: 7, number: '100' }] };
    const out = mailRewardsOf(list);
    assert.equal(out.length, 2);
    assert.deepEqual({ resId: out[0].resId, number: out[0].number, quality: out[0].quality }, { resId: 10001, number: 3, quality: 3 });
    assert.equal(out[1].number, 100);
    // 空 / 坏形状都返 []，不抛
    assert.deepEqual(mailRewardsOf(null), []);
    assert.deepEqual(mailRewardsOf({}), []);
    assert.deepEqual(mailRewardsOf({ tlCmdGoods: 'x' }), []);
});

test('A15 `mailRewardsOfArray`：裸 `CmdGoods[]`（`CmdMailTakeRewardRspMsg.tlReward`）', () => {
    const out = mailRewardsOfArray([{ resId: 1, number: '2' }, null, { resId: 2, number: '1' }]);
    assert.deepEqual(out.map((r) => r.resId), [1, 2]);
    assert.deepEqual(mailRewardsOfArray(null), []);
});

test('A16 ⚠️ `normalizeMailDetail`：`id` 归一化 + 奖励来自 `cmdGoodsList`（不是 `tlReward`）', () => {
    const detail = normalizeMailDetail({
        id: '9', title: '开服体力补偿', content: 'a<br/>b', read: true, take: false,
        sendTime: 60, cmdGoodsList: { tlCmdGoods: [{ resId: 10001, number: '1' }] },
    });
    assert.ok(detail);
    assert.equal(detail!.id, '9');
    assert.equal(detail!.sendTime, 60000);
    assert.equal(normalizeMailDetail({ id: '2', sendTime: 1796000000000 })!.sendTime, 1796000000000,
        '详情毫秒时间戳同样不能再 ×1000');
    assert.equal(detail!.rewards.length, 1);
    // 没有奖励的邮件：`cmdGoodsList` 缺省 ⇒ 空数组（决定正文框高度与底框显隐）
    const plain = normalizeMailDetail({ id: '1', title: 't', content: 'c' });
    assert.deepEqual(plain!.rewards, []);
    assert.equal(normalizeMailDetail(null), null);
    assert.equal(normalizeMailDetail({ title: 'no id' }), null);
});

test('A17 `detailButtonText`：没领 ⇒ 领取；已领 ⇒ 删除（FGUI `gearText controller="是否领取"`）', () => {
    assert.equal(detailButtonText(false, MAIL_TEXTS.buttons.take, MAIL_TEXTS.buttons.delete), MAIL_TEXTS.buttons.take);
    assert.equal(detailButtonText(true, MAIL_TEXTS.buttons.take, MAIL_TEXTS.buttons.delete), MAIL_TEXTS.buttons.delete);
});

test('A18 `buildMailRowView`：标题 / 时间 / 状态副行一起给出（未读·已读·已领取三态）', () => {
    const now = new Date(2026, 8, 23, 10, 0, 0, 0).getTime();
    const unread = buildMailRowView(row({ id: '1', title: 'T', sendTime: now - 30_000 }), ROW_TEXTS, now, 40);
    assert.equal(unread.id, '1');
    assert.equal(unread.title, 'T');
    assert.equal(unread.timeText, MAIL_TEXTS.time.justNow);
    assert.equal(unread.subText, '刚刚 · 剩余39天', '40 天有效期 - 30 秒 ⇒ floor 后剩 39 天');
    assert.equal(unread.state, MAIL_STATE_UNREAD);
    assert.equal(unread.takeable, true);
    assert.equal(mailUnreadBadgeVisible(unread.state), true);
    assert.equal(mailStampVisible(unread.state), false);

    const readSend = now - 2 * 3600_000;
    const read = buildMailRowView(row({ id: '2', read: true, sendTime: readSend }), ROW_TEXTS, now, 40);
    assert.equal(read.state, MAIL_STATE_READ);
    assert.equal(read.timeText, '2小时前');
    assert.equal(read.subText, '2小时前 · 剩余39天');
    assert.equal(read.takeable, true);
    assert.equal(mailUnreadBadgeVisible(read.state), false);
    assert.equal(mailStampVisible(read.state), false);

    const taken = buildMailRowView(row({ id: '3', read: true, take: true, sendTime: now - 30_000 }), ROW_TEXTS, now, 40);
    assert.equal(taken.state, MAIL_STATE_TAKEN);
    assert.equal(taken.subText, '刚刚 · 已领取', '已领取：时间后拼「已领取」，不再显示剩余天数');
    assert.equal(taken.takeable, false);
    assert.equal(mailUnreadBadgeVisible(taken.state), false);
    assert.equal(mailStampVisible(taken.state), true);
});

test('A18b `mailRemainOf`：按发送时间 + 有效期天数向下取整，过期归零', () => {
    const now = new Date(2026, 8, 23, 10, 0, 0, 0).getTime();
    const fresh = mailRemainOf(now - 1000, now, 40);
    assert.deepEqual([fresh.days, fresh.hours], [39, 23]);
    assert.equal(mailRemainOf(now - 3 * 3600_000, now, 40).hours, 21, '40 天 − 3 小时 = 39 天 21 小时');
    const expired = mailRemainOf(now - 41 * 86400_000, now, 40);
    assert.deepEqual([expired.days, expired.hours, expired.ms], [0, 0, 0]);
    // validDays 非法回落到 40 天（发送时刻即 now ⇒ 正好 40 天）；sendTime 非法归零
    assert.equal(mailRemainOf(now, now, 0).days, 40);
    assert.deepEqual([mailRemainOf(0, now, 40).days, mailRemainOf(0, now, 40).hours], [0, 0]);
});

test('A19 `buildMailRowView` 的标题缺省给空串（不把 undefined 写进 Label）', () => {
    const now = Date.now();
    const view = buildMailRowView(row({ id: '1', title: undefined as unknown as string }), ROW_TEXTS, now);
    assert.equal(typeof view.title, 'string');
    assert.equal(view.title, '');
});

test('A20 奖励列表的四个几何口径值（容器 512×110 / 一格 96（公共 RewardItem）/ colGap 16）', () => {
    assert.equal(MAIL_REWARD_SLOT_SIZE, 96);
    assert.equal(MAIL_REWARD_SLOT_GAP, 16);
    assert.equal(MAIL_REWARD_LIST_WIDTH, 512);
    assert.equal(MAIL_REWARD_LIST_HEIGHT, 110);
});

test('A21 ⚠️ 居中的**唯一真源**是 `VirtualScrollView.autoCenter` —— 宿主不许再算一遍（两套口径会一起推歪）', () => {
    // FGUI `GList.handleAlign` 的 `(viewWidth − contentWidth)/2`（**只在装得下时**生效）
    // 2026-09-29 从宿主搬进组件：`RewardList.autoCenter`。宿主旧的 `mailRewardRowOffsetX`
    // 逐格写坐标已经删掉 —— 留一份就是两套口径，两边同时生效会把整行推歪（且不报错）。
    const page = stripSourceComments(readFileSync('assets/script/app/mail/MailDetailPage.ts', 'utf8'));
    assert.doesNotMatch(page, /mailRewardRowOffsetX/, '宿主不该再引用已删除的偏移函数');
    assert.doesNotMatch(page, /\.setPosition\(/, '宿主不该再逐格写坐标（格子位置归列表）');
    assert.doesNotMatch(page, /rewardSlots/, '宿主不该再有预摆的格子数组');
    // 口径函数本身也该从表里退场（删了就别留死代码）
    const table = stripSourceComments(readFileSync('assets/script/app/mail/MailTable.ts', 'utf8'));
    assert.doesNotMatch(table, /mailRewardRowOffsetX/, 'MailTable 里不该再留 mailRewardRowOffsetX');
    assert.equal(MAIL_REWARD_SLOT_COUNT, 8, 'FGUI 预摆 8 个 item —— 现在只用来在超出时告警');
});

// ============================================================
// B. 美术口径
// ============================================================

test('B1 邮件切图与公共面板/按钮/印章都落盘（少一张就是一个白框，且**不报错**）', () => {
    const commonButtons = new Set(['btnBlue', 'btnYellow', 'btnGreen']);
    for (const [key, name] of Object.entries(MAIL_ART_NAMES)) {
        if (key === 'takenStamp' || key === 'popupFrame' || key === 'headerWood' || commonButtons.has(key)) continue;
        const file = assetPath(`${MAIL_ART_ROOT}/${name}.png`);
        assert.ok(existsSync(file), `缺图：${file}（逻辑名 ${key}）`);
        assert.ok(existsSync(`${file}.meta`), `缺 .meta：${file}.meta`);
        assert.equal(metaOf(file).packable, false, `${name} 必须 packable=false（切片图集会破坏九宫 / 尺寸）`);
        assert.equal(/^[A-Za-z0-9_]+$/.test(name), true, `图片文件名必须纯 ASCII：${name}`);
    }
    for (const key of commonButtons) {
        const file = assetPath(`${UI_BUTTON_ART_ROOT}/${MAIL_ART_NAMES[key]}.png`);
        assert.ok(existsSync(file), `公共按钮缺图：${file}（逻辑名 ${key}）`);
        assert.ok(existsSync(`${file}.meta`), `缺 .meta：${file}.meta`);
        assert.equal(metaOf(file).packable, true, `${MAIL_ART_NAMES[key]} 是公共九宫母图，应 packable=true`);
    }
    assert.equal(existsSync(assetPath('image/common/ui/panel/bg.png')), true, '公共面板底框没落盘');
    assert.equal(existsSync(assetPath('image/common/ui/panel/title.png')), true, '公共标题木牌没落盘');
    assert.equal(existsSync(assetPath('image/common/act_taken_stamp.png')), true, '印章共用图没落盘');
    assert.equal(Object.keys(MAIL_ART_NAMES).length, 16, '10 张邮件切图 + 3 张公共按钮 + 2 张公共面板件 + 1 张共用印章');
});

test('B2 复用的 2 张公共图确实存在（关闭钮与印章，不另存第二份）', () => {
    for (const path of [
        'image/common/ui/close/btn_close_red', 'image/common/act_taken_stamp',
    ]) {
        assert.ok(existsSync(assetPath(`${path}.png`)), `公共图缺失：${path}`);
    }
});

test('B3 ⚠️ 九宫 5 张：边框必须落在 `.png.meta`，且 `rawW − left − right === 中心格宽`', () => {
    // 边框值来自切图包规范 `mail_slice_spec_720x1280.md`：border(L/R/T/B) 与中心格 grid。
    // `rawW/rawH` 同时与 PNG 的 IHDR 对账。未读胶囊已改成按效果图 1:1 绘制的整图（92×38，SIMPLE）。
    // 蓝/黄/绿按钮已复用 `common/ui/button` 公共九宫母图，不再落在 mail 目录。
    const want: Record<string, { grid: [number, number, number, number]; raw: [number, number] }> = {
        bg_list_content: { grid: [28, 28, 144, 210], raw: [200, 266] },
        bg_item_card: { grid: [28, 28, 144, 180], raw: [200, 236] },
        bg_letter_paper: { grid: [60, 60, 410, 134], raw: [530, 254] },
        divider_ornament: { grid: [24, 0, 232, 24], raw: [280, 24] },
        btn_tan_secondary: { grid: [18, 14, 84, 20], raw: [120, 48] },
    };
    for (const [name, { grid, raw }] of Object.entries(want)) {
        const [gx, gy, gw, gh] = grid;
        const [rawW, rawH] = raw;
        const file = assetPath(`${MAIL_ART_ROOT}/${name}.png`);
        const meta = JSON.parse(readFileSync(`${file}.meta`, 'utf8')) as any;
        const user = meta.subMetas.f9941.userData;
        // ① 边框顺序是 L / T / R / B
        assert.equal(user.borderLeft, gx, `${name}.borderLeft`);
        assert.equal(user.borderTop, gy, `${name}.borderTop`);
        assert.equal(user.borderRight, rawW - gx - gw, `${name}.borderRight`);
        assert.equal(user.borderBottom, rawH - gy - gh, `${name}.borderBottom`);
        assert.equal(user.packable, false, `${name} 必须 packable=false（进图集会改 uv，九宫错位）`);
        // ② meta 记的原始尺寸必须等于 PNG 真实尺寸（配错图这里会红）
        const size = pngSize(file);
        assert.equal(size.w, rawW, `${name} 的 PNG 实际宽`);
        assert.equal(size.h, rawH, `${name} 的 PNG 实际高`);
        assert.equal(user.rawWidth, rawW, `${name}.rawWidth`);
        assert.equal(user.rawHeight, rawH, `${name}.rawHeight`);
        // ③ 中心格 = rawW − left − right，必须正好是切图规范的中心格宽高
        assert.equal(user.rawWidth - user.borderLeft - user.borderRight, gw, `${name} 中心格宽`);
        assert.equal(user.rawHeight - user.borderTop - user.borderBottom, gh, `${name} 中心格高`);
    }
});

test('B4 行信封图标 `mailRowIconRef` 三态两张 + 未读徽标 / 印章的显隐口径', () => {
    const ref = (state: number) => {
        const art = mailRowIconRef(state);
        return `${art.root}/${art.name}`;
    };
    assert.equal(ref(MAIL_STATE_UNREAD), `image/mail/${MAIL_ROW_ICON_UNREAD_NAME}`);
    assert.equal(ref(MAIL_STATE_READ), `image/mail/${MAIL_ROW_ICON_READ_NAME}`);
    assert.equal(ref(MAIL_STATE_TAKEN), `image/mail/${MAIL_ROW_ICON_READ_NAME}`, '已领取与已读共用打开的信封');
    // 三个分支必须是同一种形状（`{root, name}` 可直接喂 `loadArt`）
    for (const state of [MAIL_STATE_UNREAD, MAIL_STATE_READ, MAIL_STATE_TAKEN]) {
        const art = mailRowIconRef(state) as { root: unknown; name: unknown };
        assert.equal(typeof art.root, 'string', `${state} 的 root`);
        assert.equal(typeof art.name, 'string', `${state} 的 name`);
        assert.equal(String(art.root).includes('/spriteFrame'), false, '这里给的是 root + name，不是装配路径');
    }
    assert.equal(mailUnreadBadgeVisible(MAIL_STATE_UNREAD), true, '未读：信封右上角显示警示徽标');
    assert.equal(mailUnreadBadgeVisible(MAIL_STATE_READ), false);
    assert.equal(mailUnreadBadgeVisible(MAIL_STATE_TAKEN), false);
    assert.equal(mailStampVisible(MAIL_STATE_TAKEN), true);
    assert.equal(mailStampVisible(MAIL_STATE_READ), false);
    assert.equal(mailStampVisible(MAIL_STATE_UNREAD), false);
});

test('B5 `mailArtPath`：未知 key 返 null（不抛）；已知 key 给**装配路径**（带 `/spriteFrame`）', () => {
    assert.equal(mailArtPath('nope'), null);
    // 记忆规则 57：`resources` 索引里只登记 `<path>/spriteFrame`，裸路径 load 不到
    assert.equal(mailArtPath('takenStamp'), `${COMMON_ART_ROOT}/act_taken_stamp/spriteFrame`);
    assert.equal(mailArtPath('popupFrame'), 'image/common/ui/panel/bg/spriteFrame');
    assert.equal(mailArtPath('headerWood'), 'image/common/ui/panel/title/spriteFrame');
    assert.equal(mailArtPath('btnBlue'), 'image/common/ui/button/btn_cancel_blue/spriteFrame');
    assert.equal(mailArtPath('btnYellow'), 'image/common/ui/button/btn_primary_yellow/spriteFrame');
    assert.equal(mailArtPath('btnGreen'), 'image/common/ui/button/btn_secondary_green/spriteFrame');
    const commonButtons = new Set(['btnBlue', 'btnYellow', 'btnGreen']);
    for (const [key, name] of Object.entries(MAIL_ART_NAMES)) {
        if (key === 'takenStamp' || key === 'popupFrame' || key === 'headerWood' || commonButtons.has(key)) continue;
        assert.equal(mailArtPath(key), `${MAIL_ART_ROOT}/${name}/spriteFrame`, `逻辑名 ${key}`);
    }
});

test('B6 详情奖励格使用工程公共 `RewardItem.prefab`（不再保留邮件自带 `slot_item_blue` / 示例图标）', () => {
    assert.equal('slotFrame' in MAIL_ART_NAMES, false, 'slotFrame 已随公共 RewardItem 退场');
    assert.equal('slotIconSample' in MAIL_ART_NAMES, false, 'slotIconSample 已随公共 RewardItem 退场');
    assert.equal(assetExists(`${MAIL_ART_ROOT}/slot_item_blue.png`), false, '邮件切图包不再保留 slot_item_blue 副本');
    const detail = readFileSync('assets/script/app/mail/MailDetailPage.ts', 'utf8');
    assert.ok(detail.includes("from '../common/RewardItemView'"), '详情页应引用公共 RewardItemView');
    assert.ok(detail.includes('node.getComponent(RewardItemView)'), '奖励格应取节点上的公共 RewardItemView');
    assert.ok(detail.includes('slot.render({ resId: reward.resId, amount: reward.number, quality: reward.quality })'),
        '奖励格按邮件奖励数据渲染公共物品');
    assert.equal(detail.includes('MailRewardSlot'), false, '旧 MailRewardSlot 槽组件已退场');
    assert.equal(detail.includes('mailRewardIconRef'), false, '奖励图标不再走邮件自解析');
});

// ============================================================
// C. prefab 结构 + 几何
// ============================================================

test('C1 两个 prefab 都在，且根节点子序 = 渲染序（`RowView` 必须在按钮**之前**）', () => {
    for (const file of [PREFAB_MAIN, PREFAB_DETAIL]) assert.ok(existsSync(file), `缺 ${file}`);
    const M = loadPrefab(PREFAB_MAIN);
    const order = (M.root._children as any[]).map((c) => M.byId(c.__id__)._name);
    assert.deepEqual(order, ['PanelBg', 'TitleBg', 'Title', 'CloseBtn', 'MailBanner', 'TagRow', 'ListBg', 'RowView',
        'BatchRemoveBtn', 'BatchRemoveHitArea', 'GetOneKeyBtn', 'EmptyLabel', 'AutoDeleteLabel']);
    // Mask 会裁掉排在它之后的兄弟 ⇒ 按钮收不到触摸
    assert.ok(order.indexOf('RowView') < order.indexOf('BatchRemoveBtn'),
        'RowView 排在按钮之后 ⇒ Mask 会裁掉按钮、收不到触摸（单测测不出，端到端才现）');
    // 列表底框必须画在 RowView 之下（子序在前），否则卡片被底框盖住
    assert.ok(order.indexOf('ListBg') < order.indexOf('RowView'), 'ListBg 必须排在 RowView 之前');

    const D = loadPrefab(PREFAB_DETAIL);
    assert.deepEqual((D.root._children as any[]).map((c) => D.byId(c.__id__)._name), [
        'PanelBg', 'TitleBg', 'Title', 'CloseBtn', 'MailTitle', 'SenderLabel', 'RemainLabel', 'SplitLine',
        'LetterPaper', 'AttachTitle', 'RewardBox', 'TakeBtn', 'TakenStamp',
    ]);
    // ⚠️ 反向回归：`RewardSlot1..8` 是**旧形态**（预摆 8 个格子直挂根下）—— 现在格子在
    //   `RewardBox/RewardList/content/RewardSlotTemplate` 里、由列表池化。加回来就是 8 个
    //   不渲染的死节点（零报错）。
    assert.deepEqual(
        (D.root._children as any[]).map((c) => D.byId(c.__id__)._name).filter((n: string) => /^RewardSlot\d+$/.test(n)),
        [],
        '根节点下不该再有预摆的奖励格',
    );
});

test('C2 ⚠️ 所有节点的 `_layer` 都是 UI_2D（落 DEFAULT 会让整棵子树不渲染）', () => {
    for (const file of [PREFAB_MAIN, PREFAB_DETAIL]) {
        const P = loadPrefab(file);
        const wrong = P.objs.filter((o: any) => o && o.__type__ === 'cc.Node' && o._layer !== 33554432);
        assert.deepEqual(wrong.map((n: any) => n._name), [], `${file} 有节点 layer ≠ 33554432`);
    }
});

test('C3 ⚠️ 脚本组件的 `__type__` 都能从对应 `.ts.meta` 的 uuid 反解（防 cid 抄错成 MissingScript）', () => {
    const cids = new Set<string>();
    for (const file of [PREFAB_MAIN, PREFAB_DETAIL]) {
        for (const o of loadPrefab(file).objs) {
            if (o && typeof o.__type__ === 'string' && !o.__type__.startsWith('cc.') && !o.__type__.startsWith('sp.')) cids.add(o.__type__);
        }
    }
    /**
     * cid → uuid：Cocos `compressUuid(uuid, false)` 的口径 ——
     * **保留前 5 个 hex 字符**，其余 27 个 hex 按「3 hex → 2 base64」压缩 ⇒ 5 + 18 = **23 位**。
     * （`min = true` 那一支保留前 2 位、得 22 位，是资源 fileId 的口径，别混用。）
     */
    const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const HEX = '0123456789abcdef';
    const toUuid = (cid: string): string => {
        let out = cid.slice(0, 5);
        for (let i = 5; i + 1 < cid.length; i += 2) {
            const lhs = B64.indexOf(cid[i]);
            const rhs = B64.indexOf(cid[i + 1]);
            assert.ok(lhs >= 0 && rhs >= 0, `cid ${cid} 里有非 base64 字符`);
            out += HEX[lhs >> 2];
            out += HEX[((lhs & 3) << 2) | (rhs >> 4)];
            out += HEX[rhs & 0xf];
        }
        assert.equal(out.length, 32, `cid ${cid} 解出来不是 32 个 hex 字符`);
        return `${out.slice(0, 8)}-${out.slice(8, 12)}-${out.slice(12, 16)}-${out.slice(16, 20)}-${out.slice(20, 32)}`;
    };
    // 解码器自检：拿 MailPage 的 cid 对它的 `.ts.meta` uuid（写错算法这条就先红）
    const pageUuid = JSON.parse(readFileSync('assets/script/app/mail/MailPage.ts.meta', 'utf8')).uuid as string;
    assert.equal(toUuid('cf025DjtgJO2oaObZr3vHUQ'), pageUuid,
        'cid 解码器自检失败 ⇒ 下面的断言全部不可信');
    assert.equal(pageUuid, 'cf0250e3-b602-4eda-868e-6d9af7bc7510');

    const known = classIdsOfTagged(
        'assets/script/app/mail/MailPage.ts',
        'assets/script/app/mail/MailDetailPage.ts',
        'assets/script/app/mail/MailRow.ts',
        'assets/script/app/common/RewardItemView.ts',
        'assets/script/app/common/PanelHeader.ts',
        'assets/script/app/common/RedDot.ts',
    );
    // VScrollView 是工程内的公共类，单独放行
    known.add(JSON.parse(readFileSync('assets/script/vscrollview/VScrollView.ts.meta', 'utf8')).uuid as string);
    for (const cid of cids) {
        assert.ok(known.has(toUuid(cid)), `cid ${cid} 反解成 ${toUuid(cid)}，不在任何 mail 脚本的 meta uuid 里（抄错 = MissingScript）`);
    }
});

test('C4 ⚠️ 几何：反解回 720×1280 画布后必须等于效果图布局（差分 0.5px）', () => {
    const P = loadPrefab(PREFAB_MAIN);
    assertCanvas(P, 'PanelBg', { left: 50, top: 169, w: 620, h: 952 });
    assertCanvas(P, 'TitleBg', { cx: 360, cy: 176, w: 420, h: 122 });
    assertCanvas(P, 'Title', { cx: 360, cy: 178, w: 300, h: 54 });
    assertCanvas(P, 'CloseBtn', { cx: 644, cy: 189, w: 64, h: 64 });
    assertCanvas(P, 'MailBanner', { left: 90, top: 271, w: 540, h: 236 });
    assertCanvas(P, 'MailBanner/BannerTitle', { left: 121, cy: 413 });
    assertCanvas(P, 'MailBanner/BannerSub', { left: 121, cy: 465 });
    assertCanvas(P, 'MailBanner/UnreadChip', { cx: 564, cy: 310, w: 92, h: 38 });
    assertCanvas(P, 'TagRow', { cx: 360, cy: 544, w: 530, h: 44 });
    assertCanvas(P, 'TagRow/TagLineLeft', { left: 187, right: 293, cy: 544 });
    assertCanvas(P, 'TagRow/TagLineRight', { left: 427, right: 533, cy: 544 });
    assertCanvas(P, 'ListBg', { cx: 360, cy: 752, w: 540, h: 350 });
    assertCanvas(P, 'ListBg/ScrollTrack', { cx: 616, top: 595, w: 12, h: 318 });
    assertCanvas(P, 'ListBg/ScrollTrack/ScrollThumb', { cx: 616, top: 597, w: 8, h: 185 });
    assertCanvas(P, 'RowView', { left: 105, top: 595, w: 500, h: 314 });
    assertCanvas(P, 'BatchRemoveBtn', { left: 113, top: 984, w: 232, h: 84 });
    assertCanvas(P, 'GetOneKeyBtn', { left: 375, top: 984, w: 232, h: 84 });
    assertCanvas(P, 'EmptyLabel', { cx: 360, cy: 752, w: 360, h: 40 });
    assertCanvas(P, 'AutoDeleteLabel', { cx: 360, cy: 954, w: 560, h: 30 });

    const D = loadPrefab(PREFAB_DETAIL);
    assertCanvas(D, 'PanelBg', { left: 50, top: 210, w: 620, h: 892 });
    // 标题木牌 / 标题字与邮件列表共用公共件：420×122 木牌 + 40/50 字样式，相对面板顶边的落点与列表一致
    assertCanvas(D, 'TitleBg', { cx: 360, cy: 216, w: 420, h: 122 });
    assertCanvas(D, 'Title', { cx: 360, cy: 218, w: 300, h: 54 });
    assertCanvas(D, 'CloseBtn', { cx: 644, cy: 230, w: 64, h: 64 });
    assertCanvas(D, 'MailTitle', { cx: 360, cy: 338, w: 440, h: 46 });
    assertCanvas(D, 'SenderLabel', { left: 127, right: 357, cy: 386 });
    assertCanvas(D, 'RemainLabel', { left: 395, cy: 386 });
    assertCanvas(D, 'SplitLine', { cx: 360, cy: 423, w: 530, h: 22 });
    assertCanvas(D, 'LetterPaper', { left: 95, top: 451, w: MAIL_LETTER_WIDTH, h: MAIL_LETTER_HEIGHT_WITH_REWARD });
    assertCanvas(D, 'LetterPaper/ContentView', { left: 131, top: 483, w: 466, h: MAIL_CONTENT_HEIGHT_WITH_REWARD });
    assertCanvas(D, 'AttachTitle', { cx: 360, cy: 748, w: 530, h: 42 });
    assertCanvas(D, 'AttachTitle/LineLeft', { cx: 195, cy: 748, w: 200, h: 17 });
    assertCanvas(D, 'AttachTitle/LineRight', { cx: 525, cy: 748, w: 200, h: 17 });
    assertCanvas(D, 'RewardBox', { left: 95, top: 775, w: 530, h: 152 });
    assertCanvas(D, 'TakeBtn', { cx: 360, cy: 1003, w: 224, h: 88 });
    assertCanvas(D, 'TakenStamp', { cx: 555, cy: 640, w: 119, h: 74 });

    // 奖励列表：视口 anchor (0,0.5)，盒内左内边距 9（95 + 9 = 104）
    assertCanvas(D, 'RewardBox/RewardList', { left: 104, top: 796, w: 512, h: 110 });
    assertCanvas(D, 'RewardBox/RewardList/content', { left: 104, top: 796, w: 512, h: 110 });
    // 奖励格走公共 RewardItem.prefab（96×96，itemPrefab 实例化，content 下不再预摆模板节点）
    assert.equal(D.pick('RewardBox/RewardList/content/RewardSlotTemplate'), null, 'content 下不该再有 RewardSlotTemplate');
    // 一格 = 96 + colGap 16 ⇒ 步进 112：配置项在下面钉死、真机位置由端到端探针量。
    const contentWidth = (n: number): number =>
        n * MAIL_REWARD_SLOT_SIZE + (n - 1) * MAIL_REWARD_SLOT_GAP;
    // 「装得下」的边界：4 格 432 < 512（居中，左右各 40）、5 格 544 > 512（从左边排起）
    assert.ok(contentWidth(4) < MAIL_REWARD_LIST_WIDTH, '4 格应当装得下（居中那支）');
    assert.ok(contentWidth(5) > MAIL_REWARD_LIST_WIDTH, '5 格应当装不下（offset 0 那支）');
    assert.equal((MAIL_REWARD_LIST_WIDTH - contentWidth(4)) / 2, 40);
});

test('C4b 标题木牌文字：收件箱与详情统一公共标题样式（40/50 + 2px 描边），不再出现两套风格', () => {
    const P = loadPrefab(PREFAB_MAIN);
    const D = loadPrefab(PREFAB_DETAIL);
    const main = P.comp(P.pick('Title'), 'cc.Label');
    assert.equal(main._string, '邮件');
    const detail = D.comp(D.pick('Title'), 'cc.Label');
    assert.equal(detail._string, '邮件详情');
    for (const [name, label] of [['Mail', main], ['MailDetail', detail]] as const) {
        assert.equal(label._fontSize, 40, `${name} 标题字号`);
        assert.equal(label._lineHeight, 50, `${name} 标题行高`);
        assert.equal(label._spacingX, 4, `${name} 标题字距`);
        assert.equal(label._isBold, true, `${name} 标题粗体`);
        assert.deepEqual(label._color, { __type__: 'cc.Color', r: 255, g: 250, b: 235, a: 255 }, `${name} 标题颜色`);
        assert.equal(label._enableOutline, true, `${name} 标题描边开关`);
        assert.equal(label._outlineWidth, 2, `${name} 标题描边宽度`);
        assert.deepEqual(label._outlineColor, { __type__: 'cc.Color', r: 92, g: 45, b: 12, a: 255 }, `${name} 标题描边色`);
        assert.equal(label._enableShadow, false, `${name} 标题阴影`);
    }
    // 关闭按钮的形态与落点由 `tests/close-button-placement.test.ts` 全局守
});

test('C4c 关键字号/行高按效果图实测对齐（横幅、行卡、主按钮、正文、附件）', () => {
    const P = loadPrefab(PREFAB_MAIN);
    const box = (path: string, fontSize: number, lineHeight: number) => {
        const label = P.comp(P.pick(path), 'cc.Label');
        assert.deepEqual([label._fontSize, label._lineHeight], [fontSize, lineHeight], path);
    };
    box('MailBanner/BannerTitle', 40, 50);
    box('MailBanner/BannerSub', 20, 28);
    box('MailBanner/UnreadChip/UnreadChipLabel', 22, 28);
    box('TagRow/TagTitle', 30, 38);
    box('RowView/content/RowTemplate/Title', 27, 36);
    box('RowView/content/RowTemplate/Time', 20, 28);
    box('RowView/content/RowTemplate/ClaimBtn/ClaimBtn_Label', 24, 32);
    box('RowView/content/RowTemplate/ViewBtn/ViewBtn_Label', 24, 32);
    box('BatchRemoveBtn/Label', 33, 41);
    box('GetOneKeyBtn/Label', 33, 41);
    box('AutoDeleteLabel', 19, 26);
    // 横幅文字暖米白/浅金 + 棕色描边；未读胶囊白字无描边
    const bannerTitle = P.comp(P.pick('MailBanner/BannerTitle'), 'cc.Label');
    assert.deepEqual([bannerTitle._color.r, bannerTitle._color.g, bannerTitle._color.b], [249, 236, 196]);
    assert.equal(bannerTitle._enableOutline, true);
    assert.deepEqual([bannerTitle._outlineColor.r, bannerTitle._outlineColor.g, bannerTitle._outlineColor.b], [80, 48, 24]);
    const bannerSub = P.comp(P.pick('MailBanner/BannerSub'), 'cc.Label');
    assert.deepEqual([bannerSub._color.r, bannerSub._color.g, bannerSub._color.b], [248, 226, 172]);
    assert.equal(bannerSub._enableOutline, true);
    assert.deepEqual([bannerSub._outlineColor.r, bannerSub._outlineColor.g, bannerSub._outlineColor.b], [80, 48, 24]);
    const chipLabel = P.comp(P.pick('MailBanner/UnreadChip/UnreadChipLabel'), 'cc.Label');
    assert.equal(chipLabel._enableOutline, false);

    const D = loadPrefab(PREFAB_DETAIL);
    const dbox = (path: string, fontSize: number, lineHeight: number) => {
        const label = D.comp(D.pick(path), 'cc.Label');
        assert.deepEqual([label._fontSize, label._lineHeight], [fontSize, lineHeight], path);
    };
    dbox('MailTitle', 36, 46);
    dbox('SenderLabel', 24, 32);
    dbox('RemainLabel', 24, 32);
    dbox('LetterPaper/ContentView', 29, 45);
    dbox('AttachTitle/Title', 30, 38);
    dbox('TakeBtn/Label', 33, 41);
});

test('C4d 字体：两个 prefab 的 Label 全部使用系统中文字体 Microsoft YaHei（否则粗体不生效、字偏细）', () => {
    const P = loadPrefab(PREFAB_MAIN);
    const D = loadPrefab(PREFAB_DETAIL);
    for (const [name, prefab] of [['Mail', P], ['MailDetail', D]] as const) {
        const labels = prefab.objs.filter((o: any) => o && o.__type__ === 'cc.Label');
        assert.ok(labels.length > 0, `${name} 必须有 Label`);
        for (const label of labels) {
            // 顶部标题木牌字（两页共用公共字样式）走 Arial，其余标签走系统中文字体
            const isPanelTitle = (name === 'Mail' && label._string === '邮件')
                || (name === 'MailDetail' && label._string === '邮件详情');
            const wantFamily = isPanelTitle ? 'Arial' : 'Microsoft YaHei';
            assert.equal(label._fontFamily, wantFamily, `${name} ${label._string} 字体族`);
            assert.equal(label._isSystemFontUsed, true, `${name} ${label._string} 必须用系统字体`);
        }
    }
    for (const path of ['Title', 'MailBanner/BannerTitle', 'MailBanner/BannerSub', 'MailBanner/UnreadChip/UnreadChipLabel',
        'TagRow/TagTitle', 'RowView/content/RowTemplate/Title', 'RowView/content/RowTemplate/ClaimBtn/ClaimBtn_Label',
        'RowView/content/RowTemplate/ViewBtn/ViewBtn_Label', 'BatchRemoveBtn/Label', 'GetOneKeyBtn/Label', 'EmptyLabel']) {
        assert.equal(P.comp(P.pick(path), 'cc.Label')._isBold, true, `${path} 应加粗`);
    }
    for (const path of ['RowView/content/RowTemplate/Time', 'AutoDeleteLabel']) {
        assert.equal(P.comp(P.pick(path), 'cc.Label')._isBold, false, `${path} 应为常规体`);
    }
    for (const path of ['Title', 'MailTitle', 'LetterPaper/ContentView', 'AttachTitle/Title', 'TakeBtn/Label']) {
        assert.equal(D.comp(D.pick(path), 'cc.Label')._isBold, true, `${path} 应加粗`);
    }
    for (const path of ['SenderLabel', 'RemainLabel']) {
        assert.equal(D.comp(D.pick(path), 'cc.Label')._isBold, false, `${path} 应为常规体`);
    }
});

test('C5 ⚠️ 行模板：`_lpos.y = −60`、尺寸 492×120，行内节点按效果图局部坐标落位', () => {
    const P = loadPrefab(PREFAB_MAIN);
    const T = 'RowView/content/RowTemplate';
    const template = canvasBox(P, T);
    assert.equal(P.pick(T)!._lpos.y, -60, 'VScrollView 的模板高度约定：_lpos.y 必须是 −h/2');
    assert.equal(P.pick(T)!._lpos.x, 0);
    assert.equal(template.w, 492);
    assert.equal(template.h, 120);

    const tLeft = template.left;
    const tTop = template.top;
    const local = (name: string) => {
        const b = canvasBox(P, `${T}/${name}`);
        return { b, left: b.left - tLeft, right: b.right - tLeft, cx: b.cx - tLeft, cy: b.cy - tTop };
    };
    // 信封 86×86 + 右上角未读警示徽标
    assert.deepEqual([local('MailIcon').cx, local('MailIcon').cy], [58, 60]);
    assert.equal(local('MailIcon').b.w, 86);
    assert.equal(local('MailIcon').b.h, 86);
    assert.deepEqual([local('UnreadBadge').cx, local('UnreadBadge').cy], [102, 24]);
    assert.equal(local('UnreadBadge').b.w, 34);
    // 标题 `left=120, cy=43`、时间副行 `left=120, cy=78`（anchor 0,.5）
    assert.deepEqual([local('Title').left, local('Title').cy], [120, 43]);
    assert.equal(local('Title').b.w, 230);
    assert.deepEqual([local('Time').left, local('Time').cy], [120, 78]);
    assert.equal(local('Time').b.w, 230);
    for (const name of ['Title', 'Time']) assert.equal(local(name).b.ax, 0);
    for (const name of ['Title', 'Time']) assert.equal(local(name).b.ay, 0.5);
    // 行内「领取 / 查看」：112×58，同一位置右端对齐（右端 472 = 492 − 20）
    assert.deepEqual([local('ClaimBtn').cx, local('ClaimBtn').cy], [416, 60]);
    assert.deepEqual([local('ViewBtn').cx, local('ViewBtn').cy], [416, 60]);
    assert.deepEqual([local('ClaimBtn').b.w, local('ClaimBtn').b.h], [112, 58]);
    assert.equal(local('ClaimBtn').right, 472);
    assert.ok(local('Title').right < local('ClaimBtn').left);
    assert.ok(local('Time').right < local('ClaimBtn').left);
    assert.equal(P.pick(`${T}/ViewBtn`)!._active, false, '查看钮出厂隐藏（已领取行才显示）');
    // 旧形态节点（印章 / 已读态文案 / 装饰 / RedDot）全部退场
    for (const old of ['TakenStamp', 'State', 'Plate', 'UnreadDot', 'DotRaw']) {
        assert.equal(P.pick(`${T}/${old}`), null, `行模板不该再有 ${old}`);
    }
    // 按钮文案与字号
    assert.equal(P.comp(P.pick(`${T}/ClaimBtn/ClaimBtn_Label`), 'cc.Label')._string, '领取');
    assert.equal(P.comp(P.pick(`${T}/ClaimBtn/ClaimBtn_Label`), 'cc.Label')._fontSize, 24);
    assert.equal(P.comp(P.pick(`${T}/ViewBtn/ViewBtn_Label`), 'cc.Label')._string, '查看');
    assert.equal(P.comp(P.pick(`${T}/ViewBtn/ViewBtn_Label`), 'cc.Label')._fontSize, 24);
});

test('C6 虚拟列表三件套：视口 / content 的 anchor 都是 (0.5,1)，且 `content` 指到 content 节点', () => {
    const P = loadPrefab(PREFAB_MAIN);
    for (const path of ['RowView', 'RowView/content']) {
        const ut = P.comp(P.pick(path), 'cc.UITransform');
        assert.equal(ut._anchorPoint.x, 0.5, `${path}.anchor.x`);
        assert.equal(ut._anchorPoint.y, 1, `${path}.anchor.y`);
    }
    const list = P.comp(P.pick('RowView'), '544earF5qRLB4JTuTnSr11+');
    assert.ok(list, 'RowView 必须挂 VirtualScrollView');
    assert.equal(P.byId(list.content.__id__)._name, 'content');
    assert.equal(list.direction, 0, '邮件列表是纵向');
    assert.equal(list.spacing, 14, '卡片间距 14');
    assert.equal(list.useVirtualList, true);
});

test('C7 ⚠️ 九宫格：`cc.Sprite._type` = 1(SLICED) + `_sizeMode` = 0(CUSTOM)，整图保持 SIMPLE', () => {
    const P = loadPrefab(PREFAB_MAIN);
    for (const path of ['PanelBg', 'ListBg', 'RowView/content/RowTemplate', 'RowView/content/RowTemplate/ClaimBtn',
        'RowView/content/RowTemplate/ViewBtn',
        'BatchRemoveBtn', 'GetOneKeyBtn']) {
        const sp = P.comp(P.pick(path), 'cc.Sprite');
        assert.equal(sp._type, 1, `${path} 必须是 SLICED`);
        assert.equal(sp._sizeMode, 0, `${path} 的 sizeMode 必须是 CUSTOM（否则 spriteFrame 回写尺寸）`);
    }
    for (const path of ['TitleBg', 'MailBanner', 'MailBanner/UnreadChip', 'TagRow/TagLineLeft', 'TagRow/TagLineRight',
        'RowView/content/RowTemplate/MailIcon', 'RowView/content/RowTemplate/UnreadBadge']) {
        const sp = P.comp(P.pick(path), 'cc.Sprite');
        assert.equal(sp._type, 0, `${path} 是整图，必须 SIMPLE`);
        assert.equal(sp._sizeMode, 0, `${path} 的 sizeMode 必须是 CUSTOM`);
    }
    const D = loadPrefab(PREFAB_DETAIL);
    for (const path of ['PanelBg', 'LetterPaper', 'RewardBox', 'TakeBtn']) {
        const sp = D.comp(D.pick(path), 'cc.Sprite');
        assert.equal(sp._type, 1, `${path} 必须是 SLICED`);
        assert.equal(sp._sizeMode, 0, `${path} 的 sizeMode 必须是 CUSTOM`);
    }
    for (const path of ['TitleBg', 'SplitLine', 'AttachTitle/LineLeft', 'AttachTitle/LineRight']) {
        assert.equal(D.comp(D.pick(path), 'cc.Sprite')._type, 0, `${path} 必须 SIMPLE`);
    }
    // 背景框 / 标题木牌与邮件列表复用同一张公共件（common/ui/panel/bg + title）
    assert.equal(P.comp(P.pick('PanelBg'), 'cc.Sprite')._spriteFrame.__uuid__, 'ec3652f0-bef3-4dfc-b253-7038644cc174@f9941');
    assert.equal(P.comp(P.pick('TitleBg'), 'cc.Sprite')._spriteFrame.__uuid__, '39dc5aa1-4056-49da-95e3-9bff375f96b7@f9941');
    assert.equal(D.comp(D.pick('PanelBg'), 'cc.Sprite')._spriteFrame.__uuid__, 'ec3652f0-bef3-4dfc-b253-7038644cc174@f9941');
    assert.equal(D.comp(D.pick('TitleBg'), 'cc.Sprite')._spriteFrame.__uuid__, '39dc5aa1-4056-49da-95e3-9bff375f96b7@f9941');
});

test('C8 行模板的 `@property` 全回填，`button` 指向**本节点**上的 `cc.Button`', () => {
    const P = loadPrefab(PREFAB_MAIN);
    const T = 'RowView/content/RowTemplate';
    const row = P.comp(P.pick(T), '4c02aMqNlBBr60ZNNLUy7Zt');
    assert.ok(row, 'RowTemplate 必须挂 MailRow');
    for (const key of ['background', 'mailIcon', 'unreadBadge', 'titleLabel', 'timeLabel', 'claimButton', 'viewButton', 'button']) {
        assert.ok(row[key], `MailRow.${key} 未回填（漏了就是运行时 undefined，不报错）`);
    }
    for (const old of ['deco', 'stateLabel', 'takenStamp', 'unreadDot']) {
        assert.equal(row[old], undefined, `MailRow 上不该再有旧字段 ${old}`);
    }
    const nodeName = (ref: any) => P.byId(P.byId(ref.__id__).node.__id__)._name;
    assert.equal(nodeName(row.button), 'RowTemplate');
    assert.equal(nodeName(row.background), 'RowTemplate');
    assert.equal(nodeName(row.mailIcon), 'MailIcon');
    assert.equal(nodeName(row.titleLabel), 'Title');
    assert.equal(nodeName(row.timeLabel), 'Time');
    assert.equal(nodeName(row.claimButton), 'ClaimBtn');
    assert.equal(nodeName(row.viewButton), 'ViewBtn');
    const badgeNode = P.byId(row.unreadBadge.__id__);
    assert.equal(badgeNode.__type__, 'cc.Node');
    assert.equal(badgeNode._name, 'UnreadBadge');
    // 默认行底 / 信封 / 徽标：新切图包对应的 SpriteFrame
    const sf = (name: string) => `${(JSON.parse(readFileSync(assetPath(`${MAIL_ART_ROOT}/${name}.png.meta`), 'utf8')) as any).uuid}@f9941`;
    assert.equal(P.comp(P.pick(T), 'cc.Sprite')._spriteFrame.__uuid__, sf(MAIL_ART_NAMES.itemCard));
    assert.equal(P.comp(P.pick(`${T}/MailIcon`), 'cc.Sprite')._spriteFrame.__uuid__, sf(MAIL_ROW_ICON_UNREAD_NAME));
    assert.equal(P.comp(P.pick(`${T}/UnreadBadge`), 'cc.Sprite')._spriteFrame.__uuid__, sf(MAIL_ART_NAMES.unreadBadge));
    // 未读徽标由三态数据驱动、标题颜色随状态切换、查看钮与领取钮互斥
    const source = readFileSync('assets/script/app/mail/MailRow.ts', 'utf8');
    assert.match(source, /mailUnreadBadgeVisible\(view\.state\)/, '未读徽标必须由三态数据驱动，不能常亮');
    assert.match(source, /this\.claimButton\.node\.active = view\.takeable/);
    assert.match(source, /this\.viewButton\.node\.active = !view\.takeable/);
    assert.match(source, /TITLE_COLOR_UNREAD/);
    assert.match(source, /TITLE_COLOR_READ/);
});

test('C9 ⚠️ 奖励列表：`RewardBox > RewardList(横向 VirtualScrollView + Mask) > content` 走公共 `RewardItem.prefab`（itemPrefab 模式）', () => {
    const P = loadPrefab(PREFAB_DETAIL);
    const box = P.pick('RewardBox');
    assert.ok(box, '没有 RewardBox');
    // ① RewardBox 是**纯容器**：只有一个子节点（列表）—— 这才能「一处开关关整块」
    assert.deepEqual((box._children as any[]).map((c) => P.byId(c.__id__)._name), ['RewardList']);
    assert.equal(box._active, false, 'RewardBox 出厂必须 active=false（无奖励态，由页面按数据打开）');
    assert.equal(P.pick('AttachTitle')!._active, false, 'AttachTitle 出厂必须 active=false（随奖励显隐）');

    const list = P.pick('RewardBox/RewardList');
    const listScript = P.comp(list, LIST_CID);
    assert.ok(listScript, 'RewardList 必须挂 VirtualScrollView');
    // ② 横向那套口径（锚点写反 ⇒ 整行偏出半个视口，且不报错）
    assert.equal(P.comp(list, 'cc.UITransform')._anchorPoint.x, 0);
    assert.equal(P.comp(list, 'cc.UITransform')._anchorPoint.y, 0.5);
    assert.equal(listScript.direction, 1, 'direction 必须是 1(HORIZONTAL)');
    assert.equal(listScript.itemCreationMode, 1, 'itemCreationMode 必须是 1(PREFAB：格子取公共 RewardItem.prefab)');
    assert.equal(listScript.itemNode, null, 'PREFAB 模式不再挂内联模板节点');
    const rewardPrefabUuid = (JSON.parse(readFileSync(assetPath('ui/common/RewardItem.prefab.meta'), 'utf8')) as any).uuid;
    assert.equal(listScript.itemPrefab?.__uuid__, rewardPrefabUuid, 'itemPrefab 必须指向公共 RewardItem.prefab');
    assert.equal(listScript.gridCount, 1, '一行');
    assert.equal(listScript.spacing, MAIL_REWARD_SLOT_GAP, 'spacing 必须 = 槽间距 16');
    assert.equal(listScript.autoCenter, true, 'autoCenter 必须开 —— 不够一屏时居中');
    assert.ok(listScript.content, 'RewardList.content 未回填 ⇒ 列表整块不渲染（零报错）');
    // ③ 没有 Mask ⇒ 多格会实打实画到弹窗外面
    assert.ok(P.comp(list, 'cc.Mask'), 'RewardList 必须有 cc.Mask');

    // ④ content 与视口同锚点、lpos(0,0)、挂 Widget；不再预摆模板节点（格子由 itemPrefab 实例化）
    const content = P.pick('RewardBox/RewardList/content');
    assert.equal(P.comp(content, 'cc.UITransform')._anchorPoint.x, 0);
    assert.equal(P.comp(content, 'cc.UITransform')._anchorPoint.y, 0.5);
    assert.equal(content._lpos.x, 0);
    assert.equal(content._lpos.y, 0);
    assert.ok(P.comp(content, 'cc.Widget'), 'content 必须挂 cc.Widget（跟着视口高度）');
    assert.equal(listScript.content.__id__, P.objs.indexOf(content), 'RewardList.content 应指向 content 节点');
    assert.deepEqual((content._children ?? []).map((c) => P.byId(c.__id__)._name), [], 'content 下不该再有预摆模板');

    // ⑤ 槽位尺寸与公共 RewardItem 根节点一致（MailTable.MAIL_REWARD_SLOT_SIZE 对账真源）
    const item = loadPrefab(assetPath('ui/common/RewardItem.prefab'));
    const itemUt = item.comp(item.root, 'cc.UITransform');
    assert.equal(itemUt._contentSize.width, MAIL_REWARD_SLOT_SIZE, '槽宽应等于公共 RewardItem 根节点宽');
    assert.equal(itemUt._contentSize.height, MAIL_REWARD_SLOT_SIZE, '槽高应等于公共 RewardItem 根节点高');

    // ⑥ 旧自定义槽组件（MailRewardSlot / RewardSlotTemplate）整棵退场
    assert.equal(P.pick('RewardBox/RewardList/content/RewardSlotTemplate'), null, '旧 RewardSlotTemplate 应删除');
    const oldSlotCids = P.objs.filter((o: any) => o && o.__type__ === 'b0e99pgWGhJdaYFY7VNPNqA');
    assert.equal(oldSlotCids.length, 0, 'prefab 里不该再有 MailRewardSlot 组件');
});

test('C10 两个页面的 `@property` 全部回填（详情页认一个 `rewardList`，不再认 `rewardSlots`）', () => {
    const M = loadPrefab(PREFAB_MAIN);
    const page = M.comp(M.root, 'cf025DjtgJO2oaObZr3vHUQ');
    assert.ok(page, 'Mail.prefab 根节点必须挂 MailPage');
    for (const key of ['header', 'rowList', 'batchRemoveButton', 'batchRemoveLabel',
        'getOneKeyButton', 'getOneKeyLabel', 'emptyLabel', 'autoDeleteLabel',
        'bannerSubLabel', 'unreadChip', 'unreadChipLabel',
        'scrollViewport', 'scrollContent', 'scrollTrack', 'scrollThumb']) {
        assert.ok(page[key], `MailPage.${key} 未回填`);
    }
    for (const [key, path] of [
        ['scrollViewport', 'RowView'],
        ['scrollContent', 'RowView/content'],
        ['scrollTrack', 'ListBg/ScrollTrack'],
        ['scrollThumb', 'ListBg/ScrollTrack/ScrollThumb'],
    ]) {
        assert.equal(M.byId(page[key].__id__), M.comp(M.pick(path), 'cc.UITransform'));
    }
    assert.equal(page.tagCountLabel, undefined, 'TagRow 不再有总数文案，旧字段应退场');
    const D = loadPrefab(PREFAB_DETAIL);
    const detail = D.comp(D.root, '54fddGoKqFDFpu5l+bMmWND');
    assert.ok(detail, 'MailDetail.prefab 根节点必须挂 MailDetailPage');
    for (const key of ['header', 'titleLabel', 'contentNode', 'contentLabel', 'letterPaper',
        'senderLabel', 'remainLabel', 'attachTitle', 'rewardBox', 'rewardList',
        'takeButton', 'takeLabel', 'takenStamp']) {
        assert.ok(detail[key], `MailDetailPage.${key} 未回填`);
    }
    const header = D.byId(detail.header.__id__);
    assert.equal(D.byId(D.byId(header.titleLabel.__id__).node.__id__)._name, 'Title',
        'PanelHeader.titleLabel 必须指顶部面板标题');
    const dName = (ref: any) => D.byId(D.byId(ref.__id__).node.__id__)._name;
    assert.equal(dName(detail.titleLabel), 'MailTitle', 'MailDetailPage.titleLabel 是邮件主题');
    assert.equal(dName(detail.senderLabel), 'SenderLabel');
    assert.equal(dName(detail.remainLabel), 'RemainLabel');
    assert.equal(dName(detail.rewardList), 'RewardList');
    assert.equal(D.byId(detail.letterPaper.__id__)._name, 'LetterPaper', 'letterPaper 是节点引用');
    assert.equal(D.byId(detail.attachTitle.__id__)._name, 'AttachTitle', 'attachTitle 是节点引用');
    // `rewardSlots` 已经从脚本上退场
    assert.equal(detail.rewardSlots, undefined, 'MailDetailPage 上不该再有 rewardSlots（旧形态的孤儿字段）');
    assert.equal(D.byId(D.byId(detail.rewardList.__id__).node.__id__)._name, 'RewardList');
});

test('C11 一键删除使用独立热区，按下时只缩放按钮视觉节点', () => {
    const P = loadPrefab(PREFAB_MAIN);
    const visual = P.pick('BatchRemoveBtn');
    const hit = P.pick('BatchRemoveHitArea');
    assert.ok(visual);
    assert.ok(hit);
    assert.equal(P.comp(hit, 'cc.Button')!._target.__id__, P.objs.indexOf(visual));
    assert.equal(P.comp(visual, 'cc.Button'), null, '视觉节点不再承担点击热区');
    assert.equal(P.comp(hit, 'cc.UITransform')!._contentSize.width, P.comp(visual, 'cc.UITransform')!._contentSize.width);
    assert.equal(P.comp(hit, 'cc.UITransform')!._contentSize.height, P.comp(visual, 'cc.UITransform')!._contentSize.height);
});

// ============================================================
// D. 数据管道接线（源码文本）
// ============================================================

const src = (rel: string) => readFileSync(`assets/script/app/mail/${rel}`, 'utf8');

test('D1 两个页面的 `prefabPath` 大小写正确，且文件真的存在（真机区分大小写）', () => {
    const main = src('MailPage.ts');
    const detail = src('MailDetailPage.ts');
    const m = main.match(/static prefabPath = ['"]([^'"]+)['"]/);
    const d = detail.match(/static prefabPath = ['"]([^'"]+)['"]/);
    assert.ok(m && d);
    assert.equal(m![1], 'ui/Mail/Mail');
    assert.equal(d![1], 'ui/Mail/MailDetail');
    for (const p of [m![1], d![1]]) assert.ok(existsSync(assetPath(`${p}.prefab`)), `缺 assets/resources/${p}.prefab`);
});

test('D2 ⚠️ 4 个协议类名与老端一致（改一个字母就是静默发不出去）', () => {
    const text = src('RequestMailMsg.ts');
    for (const name of ['CmdMailListReqMsg', 'CmdMailReadReqMsg', 'CmdMailDeleteReqMsg', 'CmdMailTakeRewardReqMsg']) {
        assert.ok(text.includes(`return '${name}'`), `RequestMailMsg 少了 proto 名 ${name}`);
    }
    // 4 个 `MessageId` 必须真的登记了对应的 RspMsg（否则「能发」是假的）
    const cmd = readFileSync('assets/script/app/generated/netProto/Cmd.d.ts', 'utf8');
    for (const [name, id] of Object.entries({
        CmdMailListRspMsg: 319013138, CmdMailReadRspMsg: 546189302,
        CmdMailDeleteRspMsg: 172353567, CmdMailTakeRewardRspMsg: 555367350,
    })) {
        assert.ok(cmd.includes(name), `Cmd.d.ts 里没有 ${name}`);
        assert.ok(cmd.includes(`${name} = ${id}`), `Cmd.d.ts 里 ${name} 的 MessageId 不是 ${id}`);
    }
});

test('mail › D3 ⚠️ 写请求必须走 `sendGameRequest`（超时 / 离线 / catch 统一收口）', () => {
    const text = src('MailRepository.ts');
    assert.ok(text.includes('GameNet.sendRequest('), 'Repository 没走公共发包壳');
    assert.ok(text.includes("tag: 'Mail'"), '必须带 Mail tag');
    assert.ok(text.includes(`import { READ_TIMEOUT_MS, WRITE_TIMEOUT_MS } from '../net/Timeouts';`), '超时常量走公共真源');
    assert.ok(/MAIL_READ_TIMEOUT_MS\s*=\s*READ_TIMEOUT_MS/.test(text), '读超时导出必须复用公共真源');
    assert.ok(/MAIL_WRITE_TIMEOUT_MS\s*=\s*WRITE_TIMEOUT_MS/.test(text), '写超时导出必须复用公共真源');
    assert.ok(text.includes('resetSession()'), 'Repository 必须有 resetSession（换号 / 重登要清本地快照）');
    assert.ok(text.includes('resetSession(): void'), 'resetSession 必须暴露到 IMailRepository 接口');
});

test('D4 ⚠️ 邮件**不走 `GameCache`**：Repository 自己存快照（`CmdCache` 里没有 mail 条目）', () => {
    const text = src('MailRepository.ts');
    // 判据是「不 import / 不调用」（文件头说明「为什么不读 CacheMgr」会提到这个词，不算违规）
    assert.equal(/from '[^']*GameCache'/.test(text), false, '邮件不该 import GameCache（老端也是 ModelMail 自己 SetMailList）');
    assert.equal(/GameCache\s*\./.test(text), false, '邮件不该调 GameCache 的接口');
    assert.ok(text.includes('private rows'), 'Repository 必须自己持列表快照');
    assert.ok(text.includes('fetched'), '必须有 fetched 标记（避免重复发包）');
});

test('D5 ⚠️ `id` 一律走 `toIdString`；发包传**十进制字符串**（普通对象会被 `LongBits.from` 当 zero）', () => {
    const detail = src('MailDetailPage.ts');
    assert.ok(detail.includes('toIdString(userData?.id)'), '详情弹窗的 id 必须归一化');
    const repo = src('MailRepository.ts');
    assert.ok(repo.includes('toIdString'), 'id 归一化入口缺失');
    // 绝不把 id 直接 Number()（>2^53 会丢位）
    assert.equal(/Number\(\s*(?:row|mail|id)\.id\s*\)/.test(repo), false, '不能对 id 用 Number()');
});

test('D6 ⚠️ `renderItemFn` 只绑**一次**（在 `onInit`）—— 绑在 `onOpen` 会让复用行串数据', () => {
    const text = src('MailPage.ts');
    const onInit = text.slice(text.indexOf('protected onInit'), text.indexOf('protected async onViewReady'));
    assert.ok(onInit.includes('renderItemFn'), 'renderItemFn 应当在 onInit 里绑');
    assert.equal((text.match(/renderItemFn\s*=/g) ?? []).length, 1, 'renderItemFn 只许赋值一次');
    const onOpen = text.slice(text.indexOf('protected async onOpen'), text.indexOf('protected async onViewReady'));
    assert.equal(onOpen.includes('renderItemFn ='), false, 'onOpen 里不许重绑 renderItemFn');
});

test('D7 ⚠️ 走 `onViewReady` 或 `onOpen` 里先 `await this.nextPopupFrame()`（`VirtualScrollView` 在 `start()` 才建槽位）', () => {
    const text = src('MailPage.ts');
    const hasViewReady = text.includes('onViewReady');
    const hasNextFrame = text.includes('nextPopupFrame');
    assert.ok(hasViewReady || hasNextFrame, 'MailPage 缺 onViewReady 或 nextPopupFrame');
});

test('D8 回调里**按 index 现取**行数据（禁闭包捕获本趟入参 —— 复用行会串数据）', () => {
    const text = src('MailPage.ts');
    assert.ok(/renderRow\s*\(/.test(text), '应当有 renderRow(node, index)');
    assert.ok(/this\.rows\s*\[/.test(text) || /this\.rows\[/.test(text), 'renderRow 必须按 index 从 this.rows 现取');
});

test('D9 文案全在 `MailTexts`，页面不造字符串（自动删除提示走模板 + 表值）', () => {
    const main = src('MailPage.ts');
    assert.ok(main.includes("from './MailTexts'"));
    assert.ok(main.includes('MAIL_TEXTS.templates.autoDelete'), '自动删除提示必须用模板');
    assert.ok(main.includes('formatText'), '模板必须过 formatText');
    assert.equal(/['"][\u4e00-\u9fa5]{2,}['"]/.test(main.replace(/\/\*\*?[\s\S]*?\*\//g, '').split('from \'./MailTexts\'')[0]), false,
        '页面头部之外不许出现中文字面量');
});

test('D10 ⚠️ 详情页奖励列表的接线：`renderItemFn` 属性赋值 + 公共 RewardItemView 渲染 + 开箱后 `refreshList`', () => {
    const text = stripSourceComments(src('MailDetailPage.ts'));
    // ① item 回调：普通属性赋值，不是事件订阅；每次 onInit 写同一组回调即可。
    assert.equal(text.includes('rewardRendererBound'), false, '属性赋值不需要布尔门闩');
    assert.ok(text.includes('renderItemFn'), '详情页没接 renderItemFn');
    assert.ok(/renderRewardSlot\(node, index\)/.test(text), '回调应转发到 renderRewardSlot(node, index)');
    // ② 物品格取公共 RewardItemView，按当前邮件详情数据现取奖励（不再预加载自定义图标帧）
    assert.ok(text.includes('node.getComponent(RewardItemView)'), 'renderRewardSlot 应取节点上的公共 RewardItemView');
    assert.ok(/this\.detail\?\.rewards\[index\]/.test(text), '奖励数据应按 index 从当前详情现取');
    assert.ok(text.includes('slot.render({ resId: reward.resId, amount: reward.number, quality: reward.quality })'),
        '公共 RewardItemView 应拿到 resId / amount / quality');
    assert.equal(text.includes('rewardFrames'), false, '不再保留自定义图标预取数组');
    // ③ `RewardBox` 出厂 active=false ⇒ 激活后 `VirtualScrollView` 会在首次 `start()` 时自动消耗待铺条数；
    //    顺序必须是「开箱（rewardBox.active = hasReward）→ refreshList」，不再手动 nextPopupFrame。
    const boxAt = text.indexOf('this.rewardBox.active = hasReward');
    const refreshAt = text.indexOf('this.rewardList.refreshList(count)', boxAt);
    assert.ok(boxAt >= 0 && refreshAt >= 0,
        `详情页缺步骤：开箱(${boxAt}) / 刷列表(${refreshAt})`);
    assert.equal(text.includes('nextPopupFrame()'), false, '详情页不应再手写 nextPopupFrame()');
    assert.ok(boxAt < refreshAt,
        '顺序必须是「开箱 → refreshList」');
});

test('D11 ⚠️ 入口白名单**两处**都要登记（漏一处：入口不弹面板或弹了没内容）', () => {
    const route = readFileSync('assets/script/app/main/MainEntranceRoute.ts', 'utf8');
    const list = readFileSync('assets/script/app/main/MainEntranceList.ts', 'utf8');
    assert.match(route, /LayerMail:\s*EntrancePopupKey\.Mail/, 'MainEntranceRoute 没登记 LayerMail');
    assert.match(list, /import \{ MailPage \} from '\.\.\/mail\/MailPage'/, 'MainEntranceList 没 import MailPage');
    assert.match(list, /\[EntrancePopupKey\.Mail\]:\s*MailPage/, 'MainEntranceList 的 POPUP_CLASSES 没登记 Mail');
});

test('D12 `open.json` 里 `LayerMail` 已登记（refId=301 / belond=3 / order=7），可见性无条件', () => {
    const rows = JSON.parse(readFileSync('assets/remoteRef/open.json', 'utf8')) as any[];
    const row = rows.find((r) => r.url === 'LayerMail');
    assert.ok(row, 'open.json 没有 LayerMail');
    assert.equal(row.refId, 301);
    assert.equal(row.belond, 3);
    assert.equal(row.order, 7);
    assert.equal(row.icon, '图标_战斗选关_按钮_邮件');
    assert.equal(row.name, '邮件');
    // 红点走 RDExpr（新端无表达式引擎 ⇒ 本轮不接），与可见性无关
    assert.equal(row.RDExpr, '[RDMail]');
    // 可见性**无条件**：`visibleCondition` / `condition` 都是空数组（不是 `[{}]`）
    assert.deepEqual(row.visibleCondition, [], 'visibleCondition 应为空 ⇒ 无条件可见');
    assert.deepEqual(row.condition, [], 'condition 应为空');
});

test('D13 详情正文与信纸高度口径（有奖励 192/254，无奖励 332/394，由 applyContentHeight 切换）', () => {
    const text = src('MailDetailPage.ts');
    assert.ok(text.includes('applyContentHeight'), '详情页应通过 applyContentHeight 切换正文/信纸高度');
    assert.equal(MAIL_CONTENT_HEIGHT_WITH_REWARD, 192);
    assert.equal(MAIL_CONTENT_HEIGHT_NO_REWARD, 332);
    assert.equal(MAIL_LETTER_HEIGHT_WITH_REWARD, 254);
    assert.equal(MAIL_LETTER_HEIGHT_NO_REWARD, 394);
    assert.equal(MAIL_LETTER_WIDTH, 530);
    // 信纸与附件区都随奖励显隐
    assert.ok(text.includes('this.attachTitle.active = hasReward'));
});

test('D15 换号 / 重登重置入口登记：ProcedureLogin 与 PostLoginComposition 都调用 mailRepository.resetSession()', () => {
    for (const file of [
        'assets/script/app/procedure/ProcedureLogin.ts',
        'assets/script/app/bootstrap/login/PostLoginComposition.ts',
    ]) {
        const text = readFileSync(file, 'utf8');
        assert.ok(text.includes('mailRepository.resetSession()'), `${file} 缺 mailRepository.resetSession()`);
    }
});

test('D14 判定与美术 / 文案分层：`MailTable` 不 import `cc` / `MailArt` / `MailTexts`（保住可单测）', () => {
    const text = src('MailTable.ts');
    // 判据统一是「import 了没」——注释里提到这些名字不算违规（文件头就必须说明这件事）
    assert.equal(/from 'cc'/.test(text), false, 'MailTable 不许 import cc');
    assert.equal(/from '[^']*\/MailArt'/.test(text), false, 'MailTable 不许依赖 MailArt（判定 ↔ 美术 分层）');
    assert.equal(/from '[^']*\/MailTexts'/.test(text), false, 'MailTable 不许依赖 MailTexts（文案由调用方传参）');
    // 更进一步：一个中文字面量都不留（含四档时间模板），否则「改文案只动 MailTexts」会静默失效
    const code = text.replace(/\/\*\*?[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.equal(/['"`][^'"`]*[\u4e00-\u9fa5][^'"`]*['"`]/.test(code), false,
        'MailTable 里出现了中文字面量 ⇒ 文案没走 MailTexts 传参');
});

// ============================================================
// E. 文案表
// ============================================================

test('E1 文案表键齐全（值不许空串）', () => {
    for (const [name, value] of Object.entries({
        title: MAIL_TEXTS.title,
        detailTitle: MAIL_TEXTS.detailTitle,
        bannerTitle: MAIL_TEXTS.bannerTitle,
        sectionList: MAIL_TEXTS.sections.list,
        sectionAttach: MAIL_TEXTS.sections.attach,
        sender: MAIL_TEXTS.sender,
        deleteOneKey: MAIL_TEXTS.buttons.deleteOneKey,
        takeOneKey: MAIL_TEXTS.buttons.takeOneKey,
        take: MAIL_TEXTS.buttons.take,
        delete: MAIL_TEXTS.buttons.delete,
        view: MAIL_TEXTS.buttons.view,
        empty: MAIL_TEXTS.empty,
        autoDelete: MAIL_TEXTS.templates.autoDelete,
        rowStatus: MAIL_TEXTS.templates.rowStatus,
        remainingDays: MAIL_TEXTS.templates.remainingDays,
        taken: MAIL_TEXTS.templates.taken,
        remainDetail: MAIL_TEXTS.templates.remainDetail,
        deleteConfirm: MAIL_TEXTS.deleteConfirm.content,
    })) {
        assert.ok(typeof value === 'string' && value.length > 0, `${name} 是空文案`);
    }
    // 与效果图 / 切图规范一致
    assert.equal(MAIL_TEXTS.title, '邮件');
    assert.equal(MAIL_TEXTS.detailTitle, '邮件详情');
    assert.equal(MAIL_TEXTS.bannerTitle, '收件箱');
    assert.equal(MAIL_TEXTS.sections.list, '邮件列表');
    assert.equal(MAIL_TEXTS.sections.attach, '邮件附件');
    assert.equal(MAIL_TEXTS.sender, '发件人：系统管理员');
    assert.equal(MAIL_TEXTS.buttons.view, '查看');
    assert.equal(MAIL_TEXTS.templates.remainingDays, '剩余{0}天');
    assert.equal(MAIL_TEXTS.templates.taken, '已领取');
    assert.equal(MAIL_TEXTS.templates.rowStatus, '{0} · {1}');
    assert.equal(MAIL_TEXTS.templates.remainDetail, '剩余 {0}天{1}小时');
    assert.equal(MAIL_TEXTS.empty, '邮箱内没有任何信件');
    assert.equal(MAIL_TEXTS.buttons.deleteOneKey, '一键删除');
    assert.equal(MAIL_TEXTS.buttons.takeOneKey, '一键领取');
    assert.equal(MAIL_TEXTS.deleteConfirm.content, '确定要删除已读邮件吗？');
});

test('E2 ⚠️ 自动删除提示带 `{0}`/`{1}` 两个占位（少一个就是「文案里没有数字」）', () => {
    assert.ok(MAIL_TEXTS.templates.autoDelete.includes('{0}'));
    assert.ok(MAIL_TEXTS.templates.autoDelete.includes('{1}'));
});

test('E3 `formatText`：顺序替换、缺参原样保留（一眼看出漏传）', () => {
    assert.equal(formatText('超过{0}天或超出{1}', 40, 50), '超过40天或超出50');
    assert.equal(formatText('{0}{1}', 'a'), 'a{1}');
    assert.equal(formatText('没有占位', 1), '没有占位');
    // 同一个占位出现两次都要换
    assert.equal(formatText('{0}/{0}', 7), '7/7');
});

test('E4 四档时间文案与 `mailTimeText` 拼出的结果一致（不是各写一套）', () => {
    const now = new Date(2026, 8, 23, 10, 0, 0, 0).getTime();
    assert.equal(mailTimeText(now - 30_000, now, ROW_TEXTS), MAIL_TEXTS.time.justNow);
    assert.equal(mailTimeText(now - 3 * 60_000, now, ROW_TEXTS), formatText(MAIL_TEXTS.time.minutes, 3));
    assert.equal(mailTimeText(new Date(2026, 8, 23, 8, 0, 0, 0).getTime(), now, ROW_TEXTS), formatText(MAIL_TEXTS.time.hours, 2));
    // ⚠️ 3 个自然日前（总 82 小时）⇒ `3天前`（见 A10 那条的推导）
    assert.equal(mailTimeText(new Date(2026, 8, 20, 12, 0, 0, 0).getTime(), now, ROW_TEXTS), formatText(MAIL_TEXTS.time.days, 3));
});
