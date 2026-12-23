import { toCount, toIdString } from '../../net/RequestGuard';
import { isBigMapCampId } from './BigMapCampInfo';
import { isUint32, clampUint32 } from '../../../core/math/Scalar';

export interface IBigMapCampRoleInfo {

    readonly roleId: string;

    readonly serverId: string;
    readonly roleName: string;

    readonly avatarId: string;

    readonly defenseHp: number;

    readonly pos: number;

    readonly buildLevel?: number;
}

export enum BigMapCampRoleStatus {
    Idle = 'idle',
    Loading = 'loading',
    Ready = 'ready',
    Failed = 'failed',
}

export const BIGMAP_CAMP_ROLE_TEXT = {
    heading: '据点角色：{n} 人',
    empty: '据点角色：暂无',
    pending: '据点角色：加载中',
    failed: '据点角色：获取失败，重新选择据点可重试',
    next: '切换玩家',
    attack: '进攻',
    confirm: '确认进攻',
    back: '返回',
    attacking: '出征中',
    self: '本人',
    defeated: '已破防',
    missing: '该玩家已离开，请重新选择',
    confirmTitle: '确认进攻驻守玩家',
    unavailable: '暂不可进攻',

    row: (name: string, fallbackId: string, hp: number, pos: number): string =>
        `· ${name || fallbackId}　HP ${hp}　格 ${pos}`,
} as const;

export function formatBigMapCampRoleDetail(role: IBigMapCampRoleInfo): string {
    return `${role.roleName || role.roleId}\n角色 ID：${role.roleId}\n区服：${role.serverId}`
        + `\n建筑等级：${role.buildLevel ?? 0}\nHP：${role.defenseHp}\n所在格：${role.pos}`;
}

function isHexId(value: unknown): value is number {
    return isUint32(value);
}

function normalizeHp(value: unknown): number {
    const num = toCount(value);
    if (!Number.isFinite(num) || num < 0) return 0;
    return clampUint32(num);
}

export function normalizeBigMapCampRoleInfo(raw: unknown): IBigMapCampRoleInfo | null {
    if (!raw || typeof raw !== 'object') return null;
    const { roleId, serverId, roleName, img, defenseHp, pos, buildLevel } = raw as {
        roleId?: unknown; serverId?: unknown; roleName?: unknown;
        img?: unknown; defenseHp?: unknown; pos?: unknown; buildLevel?: unknown;
    };
    const id = toIdString(roleId);
    if (!id || !isHexId(pos)) return null;
    return {
        roleId: id,
        serverId: toIdString(serverId),
        roleName: typeof roleName === 'string' ? roleName : '',
        avatarId: toIdString(img),
        defenseHp: normalizeHp(defenseHp),
        pos,
        buildLevel: normalizeHp(buildLevel),
    };
}

export function normalizeBigMapCampRoleInfos(
    response: unknown,
    campId: number,
): readonly IBigMapCampRoleInfo[] | null {
    if (!response || typeof response !== 'object') return null;
    const { campId: rspCampId, infos } = response as { campId?: unknown; infos?: unknown };
    if (!isBigMapCampId(rspCampId) || rspCampId !== campId) return null;
    if (!Array.isArray(infos)) return null;

    const byPos = new Map<number, IBigMapCampRoleInfo>();
    for (const info of infos) {
        const role = normalizeBigMapCampRoleInfo(info);
        if (!role) continue;
        byPos.set(role.pos, role);
    }
    return Array.from(byPos.values()).sort((a, b) => a.pos - b.pos);
}

export function formatBigMapCampRoleLines(
    roles: readonly IBigMapCampRoleInfo[],
    status: BigMapCampRoleStatus,
): readonly string[] {
    if (roles.length === 0) {
        if (status === BigMapCampRoleStatus.Failed) return [BIGMAP_CAMP_ROLE_TEXT.failed];
        if (status === BigMapCampRoleStatus.Loading || status === BigMapCampRoleStatus.Idle) return [BIGMAP_CAMP_ROLE_TEXT.pending];
        return [BIGMAP_CAMP_ROLE_TEXT.empty];
    }
    return [
        BIGMAP_CAMP_ROLE_TEXT.heading.replace('{n}', String(roles.length)),
        ...roles.map((role) => BIGMAP_CAMP_ROLE_TEXT.row(role.roleName, role.roleId, role.defenseHp, role.pos)),
    ];
}

export enum BIGMAP_ROLE_EVENT_TYPE {
    Attack = 1,
    Revive = 2,
    Move = 3,
    Spawn = 4,
}

export type BigMapRoleEventType = BIGMAP_ROLE_EVENT_TYPE;

export interface IBigMapRoleEvent {
    readonly eventType: BigMapRoleEventType;
    readonly role: IBigMapCampRoleInfo;
}

export function normalizeBigMapRoleEvent(message: unknown): IBigMapRoleEvent | null {
    if (!message || typeof message !== 'object') return null;
    const { eventType, info } = message as { eventType?: unknown; info?: unknown };
    const type = toCount(eventType);
    if (type !== BIGMAP_ROLE_EVENT_TYPE.Attack && type !== BIGMAP_ROLE_EVENT_TYPE.Revive
        && type !== BIGMAP_ROLE_EVENT_TYPE.Move && type !== BIGMAP_ROLE_EVENT_TYPE.Spawn) return null;
    const role = normalizeBigMapCampRoleInfo(info);
    if (!role) return null;
    return { eventType: type, role };
}
