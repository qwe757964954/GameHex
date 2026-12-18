export interface PostLoginIdentity {
    readonly roleId: string;
    readonly serverId: string;
}
export const POST_LOGIN_ERROR_MESSAGE = '加载失败，请重新进入游戏';

const SESSION_STAGE_WEIGHT = 0.7;
const MAIN_STAGE_WEIGHT = 0.3;

function identityId(value: unknown): string | null {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value > 0 ? String(value) : null;
    }
    return typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : null;
}

function identity(value: unknown): PostLoginIdentity | null {
    if (!value || typeof value !== 'object' || !('roleId' in value) || !('selectServerId' in value)) {
        return null;
    }
    const roleId = identityId(value.roleId);
    const serverId = identityId(value.selectServerId);
    return roleId && serverId ? { roleId, serverId } : null;
}

export function resolvePostLoginIdentity(params: unknown, saved: string | null): PostLoginIdentity | null {
    const fromEntry = params && typeof params === 'object' && 'session' in params ? identity(params.session) : null;
    if (fromEntry) return fromEntry;
    try {
        return saved ? identity(JSON.parse(saved)) : null;
    } catch {
        return null;
    }
}

export function normalizedProgress(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
}

export function postLoginProgress(start: number, stage: 'session' | 'main', ratio: number): number {
    const initial = normalizedProgress(start);
    const progress = normalizedProgress(ratio);
    const stageProgress = stage === 'session'
        ? progress * SESSION_STAGE_WEIGHT
        : SESSION_STAGE_WEIGHT + progress * MAIN_STAGE_WEIGHT;
    return initial + (1 - initial) * stageProgress;
}