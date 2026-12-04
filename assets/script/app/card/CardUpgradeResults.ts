/**
 * 卡牌升级请求的结果契约。只放 kind 枚举与结果联合，本文件不 import `cc`、不依赖仓库实现，
 * 控制器可直接引枚举做分支，避免为一个运行时值把整个 `CardRepository` 拖进表现层。
 */
import type { PvpHeroSkillLevel } from './PvpHeroService';

/** 英雄升级结果。 */
export enum UpgradeHeroResult {
    Success = 'success',
    Offline = 'offline',
    Failed = 'failed',
}

export type UpgradeHeroResultEvent =
    | { readonly kind: UpgradeHeroResult.Success; readonly heroId: number; readonly level: number }
    | { readonly kind: UpgradeHeroResult.Offline }
    | { readonly kind: UpgradeHeroResult.Failed };

/** 英雄技能升级结果。 */
export enum UpgradeHeroSkillResult {
    Success = 'success',
    Offline = 'offline',
    Failed = 'failed',
}

/** 技能升级成功的结果；`skills` 是服务端回的那条英雄信息里的技能表快照。 */
export type UpgradeHeroSkillResultEvent =
    | {
        readonly kind: UpgradeHeroSkillResult.Success;
        readonly heroId: number;
        readonly skillId: number;
        readonly level: number;
        readonly skills: readonly PvpHeroSkillLevel[];
    }
    | { readonly kind: UpgradeHeroSkillResult.Offline }
    | { readonly kind: UpgradeHeroSkillResult.Failed };
