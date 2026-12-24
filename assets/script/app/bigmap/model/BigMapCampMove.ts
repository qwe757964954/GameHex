import { toCount } from '../../net/RequestGuard';
import { isBigMapCampId } from './BigMapCampInfo';
import { isUint32 } from '../../../core/math/Scalar';
import { COMMON_TEXTS } from '../../common/CommonTexts';

export enum BIGMAP_CAMP_MOVE_TYPE {
    Normal = 1,
}

export type BigMapCampMoveType = BIGMAP_CAMP_MOVE_TYPE;

export interface IBigMapCampMoveRequest {
    readonly campId: number;
    readonly pos: number;
    readonly moveType: BigMapCampMoveType;
}

export enum BigMapCampMoveStatus {
    Ok = 'ok',
    Rejected = 'rejected',
    Offline = 'offline',
    Busy = 'busy',
    Disposed = 'disposed',
    Invalid = 'invalid',
    Failed = 'failed',
}

export type IBigMapCampMoveResult =
    | { readonly ok: true; readonly status: BigMapCampMoveStatus.Ok }
    | { readonly ok: false; readonly status: Exclude<BigMapCampMoveStatus, BigMapCampMoveStatus.Ok> };

export const BIGMAP_CAMP_MOVE_TEXT = {
    invalidPosition: '请选择目标据点范围内未被玩家占用的格子',
    pickHint: '点击目标据点范围内的空格，再确认迁城；返回可取消',
    confirm: '确认迁城',
    moveHere: '迁城至此',
    cancel: COMMON_TEXTS.cancel,
} as const;

const BIGMAP_CAMP_MOVE_STATUS_TEXT: Readonly<Record<BigMapCampMoveStatus, string>> = Object.freeze({
    [BigMapCampMoveStatus.Ok]: '迁城成功',

    [BigMapCampMoveStatus.Rejected]: '',
    [BigMapCampMoveStatus.Offline]: '当前未连接服务器，无法迁城',
    [BigMapCampMoveStatus.Busy]: '正在迁城，请稍候',
    [BigMapCampMoveStatus.Disposed]: '页面已关闭',
    [BigMapCampMoveStatus.Invalid]: '迁城参数不合法',
    [BigMapCampMoveStatus.Failed]: '迁城失败，请重试',
});

export function formatBigMapCampMoveMessage(status: BigMapCampMoveStatus, campName = ''): string {
    if (status === BigMapCampMoveStatus.Ok && campName) return `你已经迁到【${campName}】`;
    return BIGMAP_CAMP_MOVE_STATUS_TEXT[status];
}

export function isBigMapCampPos(value: unknown): value is number {
    return isUint32(value);
}

export function normalizeBigMapCampMoveRequest(
    campId: unknown,
    pos: unknown,
    moveType: unknown = BIGMAP_CAMP_MOVE_TYPE.Normal,
): IBigMapCampMoveRequest | null {
    if (!isBigMapCampId(campId) || !isBigMapCampPos(pos)) return null;
    const type = toCount(moveType);
    if (type !== BIGMAP_CAMP_MOVE_TYPE.Normal) return null;
    return { campId, pos, moveType: BIGMAP_CAMP_MOVE_TYPE.Normal };
}

export function isBigMapCampMoveSucceeded(response: unknown, request: IBigMapCampMoveRequest): boolean {
    if (!response || typeof response !== 'object') return false;
    const { succ, req } = response as { succ?: unknown; req?: unknown };
    if (toCount(succ) !== 1) return false;
    if (!req || typeof req !== 'object') return false;
    const echoed = req as { campId?: unknown; pos?: unknown; moveType?: unknown };
    return toCount(echoed.campId) === request.campId
        && toCount(echoed.pos) === request.pos
        && toCount(echoed.moveType) === request.moveType;
}
