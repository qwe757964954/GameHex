import { COMMON_TEXTS } from '../../common/CommonTexts';
import {
    BigMapRejectCode,
    type IBigMapMissingRes,
    type IBigMapReject,
} from '../model/BigMapTypes';

export const BIGMAP_ACTION_TEXT = {
    underConstruction: '建造中',
} as const;

export function bigMapMissingText(missing: readonly IBigMapMissingRes[]): string {
    return missing.map((item) => `${item.label}差 ${item.amount}`).join('、');
}

export function bigMapRejectText(reject: IBigMapReject | null): string {
    if (!reject) return '';
    switch (reject.code) {
        case BigMapRejectCode.Locked:

            return reject.reason;
        case BigMapRejectCode.BuildingMissing:
            return '建筑不存在';
        case BigMapRejectCode.CountLimit:
            return `${reject.name}最多建造 ${reject.max} 个`;
        case BigMapRejectCode.PlotSpaceShort:
            return '建造区空间不足';
        case BigMapRejectCode.PlotOutOfRange:
            return '超出建造区';
        case BigMapRejectCode.PlotOccupied:
            return '该位置已有建筑';
        case BigMapRejectCode.PlotLocked:
            return '这块地还没解锁';
        case BigMapRejectCode.SamePosition:
            return '建筑已经在这个位置';
        case BigMapRejectCode.QueueFull:
            return '建造队列已满';
        case BigMapRejectCode.ResourceShort:
            return `资源不足：${bigMapMissingText(reject.missing)}`;
        case BigMapRejectCode.MaxLevel:
            return '已达到最高等级';
        case BigMapRejectCode.Upgrading:
            return '该建筑正在升级中';
        case BigMapRejectCode.MainLevelGate:
            return `主城 Lv.${reject.mainLevel} 才能升到 Lv.${reject.targetLevel}`;
        case BigMapRejectCode.PreBuildGate:
            return `需先将${reject.name || '前置建筑'}升到 ${reject.level} 级`;
        case BigMapRejectCode.QueueIdle:
            return '该队列没有进行中的建造';
        case BigMapRejectCode.CoinNotEnough:
            return `货币不足（需要 ${reject.need}）`;
        case BigMapRejectCode.Internal:
            return COMMON_TEXTS.requestFailed;
    }

    return reject;
}

export function bigMapRejectDetail(reject: IBigMapReject | null): string {
    if (!reject) return '';
    return reject.code === BigMapRejectCode.Internal ? reject.detail : bigMapRejectText(reject);
}
