/**
 *大地图动作被拒的玩家文案 —— `model` 只出原因码，措辞与排版统一在这里。
 *
 *toast、建筑详情正文、卡片锁定原因都走 `bigMapRejectText`，同一句不再在三个文件各写一遍。
 */
import { COMMON_TEXTS } from '../../common/CommonTexts';
import {
    BigMapRejectCode,
    type IBigMapMissingRes,
    type IBigMapReject,
} from '../model/BigMapTypes';

/** 与「被拒」无关、但由 Model 产出的状态说明。 */
export const BIGMAP_ACTION_TEXT = {
    underConstruction: '建造中',
} as const;

/** 缺料清单压成一句话（`粮食差 20、木材差 5`）。 */
export function bigMapMissingText(missing: readonly IBigMapMissingRes[]): string {
    return missing.map((item) => `${item.label}差 ${item.amount}`).join('、');
}

/** 玩家可见的一句话；成功（`null`）返回空串。 */
export function bigMapRejectText(reject: IBigMapReject | null): string {
    if (!reject) return '';
    switch (reject.code) {
        case BigMapRejectCode.Locked:
            //解锁条件由 `BigMapUnlock` 生成（「通关冒险第 3 章解锁」），这里不重写。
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
    //新增 reject code 时在 return 处报错
    return reject;
}

/** 日志细节：配表 / 入参错误的原文只进日志，不进玩家文案。 */
export function bigMapRejectDetail(reject: IBigMapReject | null): string {
    if (!reject) return '';
    return reject.code === BigMapRejectCode.Internal ? reject.detail : bigMapRejectText(reject);
}
