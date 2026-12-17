/**
 * 个人信息五弹窗 + 设置面板的判定与格式化（纯函数、零 `cc`）。
 *
 * 判定逻辑放在这里而不是页面里，才能直接在 Node 用例里 import —— 一旦挂在带 `cc` 的
 * import 链上，Node 用例会静默失效。
 */
import { NetRequestStatus } from '../net/RequestGuard';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';

// ============================================================
// 昵称
// ============================================================

/**
 * 昵称允许的字符集：中英文、数字、下划线、连字符，其余全部删除。
 *
 * 非法字符直接抹掉（不弹错），旁边另给一句说明文案。
 */
const NAME_ILLEGAL_PATTERN = /[^A-Za-z0-9_\-\u4e00-\u9fa5]+/g;

/** 按上述规则过滤昵称输入。空输入 → `''`。 */
export function sanitizePlayerName(raw: unknown): string {
    if (typeof raw !== 'string' || raw.length === 0) return '';
    return raw.replace(NAME_ILLEGAL_PATTERN, '');
}

/** 改名输入的三态判定（页面对每种给不同提示）。 */
export enum RenameInputState {
    Ok = 'ok',
    Empty = 'empty',
    Unchanged = 'unchanged',
}

export type RenameInputStateValue = RenameInputState;

/** 判定改名输入。先过滤再判空 / 未改。 */
export function checkRenameInput(raw: unknown, currentName: unknown): RenameInputStateValue {
    const name = sanitizePlayerName(raw);
    if (!name) return RenameInputState.Empty;
    const current = typeof currentName === 'string' ? currentName : '';
    if (current && name === current) return RenameInputState.Unchanged;
    return RenameInputState.Ok;
}

// ============================================================
// 个人信息展示
// ============================================================

/** 等级文案；取不到按 1。 */
export function formatLevel(level: unknown): string {
    const n = Number(level);
    return String(Number.isFinite(n) && n > 0 ? Math.floor(n) : 1);
}

/** UID 文案；只接受已经转好的字符串或数字。 */
export function formatUid(roleId: unknown): string {
    if (roleId === null || roleId === undefined) return '';
    if (typeof roleId === 'string') return roleId;
    const n = Number(roleId);
    return Number.isFinite(n) ? String(n) : '';
}

/** 区服名；取不到给空串，不显示 `undefined`。 */
export function formatServer(serverName: unknown): string {
    return typeof serverName === 'string' ? serverName : '';
}

/** 从登录会话缓存（`login_session`）中提取区服名；缺失或非法返回空串。 */
export function resolveSessionServerName(rawSession: unknown): string {
    if (!rawSession) return '';
    let parsed: unknown = rawSession;
    if (typeof rawSession === 'string') {
        try {
            parsed = JSON.parse(rawSession);
        } catch {
            return '';
        }
    }
    const addr = (parsed as { serverAddress?: { name?: unknown } } | null)?.serverAddress;
    return typeof addr?.name === 'string' ? addr.name.trim() : '';
}

/** 展示用区服文案：优先区服名，缺省回落为 `{serverId}区`。 */
export function formatServerDisplay(serverName: unknown, serverId: unknown): string {
    const name = formatServer(serverName).trim();
    if (name) return name;
    const id = Number(serverId);
    return Number.isFinite(id) && id > 0 ? `${Math.floor(id)}区` : '';
}

/**
 * 等级表 `level` 行 → 升到下一级所需经验。
 *
 * @param nextLevelRow `level` 表里 `lv === 当前等级 + 1` 的那一行（取不到传 `null`）
 * @returns 下一级所需经验；取不到 `0`
 */
export function resolveExpMax(nextLevelRow: Record<string, unknown> | null | undefined): number {
    if (!nextLevelRow) return 0;
    // 经验列可能叫 `exp`，也可能是 `roleExp` / `needExp`。
    for (const key of ['exp', 'roleExp', 'needExp']) {
        const v = Number(nextLevelRow[key]);
        if (Number.isFinite(v) && v > 0) return v;
    }
    return 0;
}

/**
 * 经验条进度文案（`123/456`）。
 *
 * 满级 / 表读不到 ⇒ `max = 0` ⇒ 进度条按 0 画，文案给 `0/0` 而不是 `NaN`。
 */
export function formatExpRatio(exp: unknown, expMax: unknown): string {
    const cur = clampNonNegative(exp);
    const max = clampNonNegative(expMax);
    return `${cur}/${max}`;
}

function clampNonNegative(v: unknown): number {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 进度值（0..1）。`max <= 0` ⇒ 0。 */
export function expProgressOf(exp: unknown, expMax: unknown): number {
    const cur = clampNonNegative(exp);
    const max = clampNonNegative(expMax);
    if (max <= 0) return 0;
    return Math.max(0, Math.min(1, cur / max));
}

// ============================================================
// 更换头像
// ============================================================

/** 平台头像（微信 / 抖音）在头像列表里的哨兵 id。 */
export const PLATFORM_HEAD_ID = 0;

/**
 * 头像是否已解锁（平台头像恒可选，其余查已拥有集合）。
 *
 * @param img         头像 `resId`（`0` = 平台头像）
 * @param ownedResIds 背包里 `touxiang` 类道具的 `resId` 集合
 */
export function isHeadUnlocked(img: unknown, ownedResIds: ReadonlySet<number> | readonly number[]): boolean {
    const id = Number(img);
    if (!Number.isFinite(id)) return false;
    if (id === PLATFORM_HEAD_ID) return true;
    const has = typeof (ownedResIds as ReadonlySet<number>).has === 'function'
        ? (ownedResIds as ReadonlySet<number>).has(id)
        : (ownedResIds as readonly number[]).includes(id);
    return has;
}

/** 头像列表要展示的 id 序列：平台头像（有才加）+ 全部已配头像。 */
export function buildHeadIdList(platformImg: unknown, refHeadIds: readonly number[]): number[] {
    const out: number[] = [];
    if (typeof platformImg === 'string' && platformImg.length > 0) out.push(PLATFORM_HEAD_ID);
    for (const id of refHeadIds) {
        const n = Number(id);
        if (Number.isFinite(n) && n > 0 && !out.includes(n)) out.push(n);
    }
    return out;
}

// ============================================================
// 写请求失败文案
// ============================================================

/** `PlayerInfoRepository` 写请求的三态（来自 core 纯类型层）。 */
export type PlayerInfoWriteResult = NetRequestStatus;

/**
 * 写请求（换头像 / 改名 / 兑换码）失败时的提示文案 —— `offline` 与 `failed` 必须分开。
 *
 * `offline` 表示断线、包根本没发出去；两态共用一句「xx 失败」会把「网络断了」
 * 读成「功能坏了」，排查方向被带偏。
 *
 * @param result     `PlayerInfoRepository` 返回的三态
 * @param failedText 非 `offline` 时用的原文案（各功能自己的「xx 失败」）
 */
export function writeFailText(result: PlayerInfoWriteResult, failedText: string): string {
    return result === NetRequestStatus.Offline ? PLAYER_INFO_TEXTS.offlineTip : failedText;
}

// ============================================================
// 设置面板
// ============================================================

/**
 * 二次确认正文 —— 把模板里的 `{0}` 换成金币数。
 *
 * 模板由调用方传入，文案只在 `PLAYER_INFO_TEXTS` 一处，避免两个真源。
 */
export function formatRenameCostConfirm(template: string, gemCost: unknown): string {
    const n = Number(gemCost);
    const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    return String(template).replace('{0}', String(safe));
}

/** 「免费 / 付费」页的判定：免费次数 > 0 走免费页。 */
export function isFreeRenamePage(freeRenameCount: unknown): boolean {
    const n = Number(freeRenameCount);
    return Number.isFinite(n) && n > 0;
}

/**
 * 改名面板底部「剩余免费次数：N」。
 *
 * 原稿是 UBB 富文本（带颜色变量），`cc.Label` 不认，折算成纯文本，不还原绿色。
 */
export function formatFreeRenameTips(count: unknown): string {
    const n = Number(count);
    const safe = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    return `剩余免费次数: ${safe}`;
}

// ============================================================
// 他人信息
// ============================================================

/** 战力文案（0 也照显示）。 */
export function formatPower(power: unknown): string {
    const n = Number(power);
    return String(Number.isFinite(n) ? Math.floor(n) : 0);
}

/** 关卡进度文案。 */
export function formatBattleLevel(level: unknown): string {
    const n = Number(level);
    return String(Number.isFinite(n) ? Math.floor(n) : 0);
}

/** 联盟名；`unionInfo` 为空时收敛成空串。 */
export function formatUnionName(unionName: unknown): string {
    return typeof unionName === 'string' ? unionName : '';
}

/** 他人信息里区服名带括号；空串时整段不显示。 */
export function formatServerWithParen(serverName: unknown): string {
    const s = typeof serverName === 'string' ? serverName : '';
    return s ? `(${s})` : '';
}

/**
 * 他人信息里一格装备。
 *
 * 图标是图标名（如 `图标_装备_帽子6`），`assets/resources/` 下暂无对应图 ⇒ 当前只画底框。
 * 数据层照常把 `icon` 带上来，美术补齐后接 `loadEquipIcon` 即可显示。
 */
export interface IOtherEquipEntry {
    /** 部位号 1..6（`equip.equipType`）。 */
    readonly slot: number;
    readonly equipId: number;
    /** 图标名（未落盘 ⇒ 当前不显示）。 */
    readonly icon: string;
    readonly quality: number;
    /** 装备等级（`CmdEquipLook.level`）。 */
    readonly level: number;
    /** 已镶嵌宝石个数（`CmdEquipLook.tlCmdGemInfo.length`）。 */
    readonly gemCount: number;
}

/**
 * 他人信息底部列表的一行。
 *
 * 只有 2 / 3 / 4 三类：0（攻击力）与 1（联盟）的数据直接画在主面板上，列表里不重复出现。
 */
export enum OtherListType {
    ArmySkin = 2,
    General = 3,
    Advisor = 4,
}

export type OtherListTypeValue = OtherListType;

/** 列表一行：类型 + 条数。 */
export interface IOtherListEntry {
    readonly type: OtherListTypeValue;
    readonly count: number;
}

/**
 * 组装他人信息底部列表的类型与条数。
 *
 * 每类都是「数组非空才出现」，空数组这一行整行不出现。
 */
export function buildOtherListData(input: {
    readonly armySkin?: readonly unknown[] | null;
    readonly general?: readonly unknown[] | null;
    readonly advisor?: readonly unknown[] | null;
}): IOtherListEntry[] {
    const out: IOtherListEntry[] = [];
    const push = (type: OtherListTypeValue, rows: readonly unknown[] | null | undefined): void => {
        const count = Array.isArray(rows) ? rows.length : 0;
        if (count > 0) out.push({ type, count });
    };
    push(OtherListType.ArmySkin, input.armySkin);
    push(OtherListType.General, input.general);
    push(OtherListType.Advisor, input.advisor);
    return out;
}
