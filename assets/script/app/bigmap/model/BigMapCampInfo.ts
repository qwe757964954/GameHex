import { toIdString } from '../../net/RequestGuard';

export interface IBigMapCampInfo {
    readonly campId: number;
    readonly opType: 0 | 1;

    readonly occupyRoleId: string;

    readonly occupyRoleName: string;

    readonly detailed: boolean;
}

export const BIGMAP_CAMP_QUERY_TEXT = {
    pending: '据点信息加载中',
    failed: '据点信息获取失败，请重新选择据点重试',
    failedCanAttack: '暂未获取据点状态，可尝试攻打',
    attackUnavailable: '攻城操作暂未接入服务器',
} as const;

export function isBigMapCampId(value: unknown): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0xFFFFFFFF;
}

export function normalizeBigMapCampInfos(
    response: unknown,
    detailed = false,
): readonly IBigMapCampInfo[] | null {
    if (!response || typeof response !== 'object') return null;
    const infos = (response as { infos?: unknown }).infos;
    if (!Array.isArray(infos)) return null;
    const result = new Map<number, IBigMapCampInfo>();
    for (const info of infos) {
        if (!info || typeof info !== 'object') continue;
        const { campId, opType, occupyRoleId, occupyRoleName } =
            info as { campId?: unknown; opType?: unknown; occupyRoleId?: unknown; occupyRoleName?: unknown };
        if (!isBigMapCampId(campId) || (opType !== 0 && opType !== 1)) continue;

        const roleId = detailed ? toIdString(occupyRoleId) : '';
        const roleName = detailed && typeof occupyRoleName === 'string' ? occupyRoleName.trim() : '';
        result.set(campId, {
            campId,
            opType,

            occupyRoleId: opType === 1 ? roleId : '',
            occupyRoleName: opType === 1 ? roleName : '',
            detailed,
        });
    }
    return Array.from(result.values());
}
