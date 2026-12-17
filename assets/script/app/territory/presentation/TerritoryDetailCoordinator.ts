import { SpriteFrame } from 'cc';
import type { AssetService } from '../../../core/asset/AssetService';
import type { ResourceScope } from '../../../core/asset/ResourceScope';
import { ICON_TABLE } from '../../../core/config/TableNames';
import { PopupBase } from '../../../framework/ui/PopupBase';
import { PopupManager } from '../../../framework/ui/PopupManager';
import { spriteFramePath } from '../../ArtPaths';
import { createIconArtResolver, type IconRow } from '../../HeadArtModel';
import { LevelInfoPanel, type ILevelInfoContent } from '../../main/LevelInfoPanel';
import { LevelTipPanel, type ILevelTipContent, type ILevelTipEnemy } from '../../main/LevelTipPanel';
import type {
    ITerritoryDetailState,
    ITerritoryLevelInfoContent,
    ITerritoryLevelTipContent,
    ITerritoryMonsterBoxDetail,
    ITerritoryPlayerStageContent,
} from '../application/TerritoryEvents';
import type { ITerritoryBattleArt } from '../application/TerritoryPageAssets';
import {
    monsterBoxHeroRewardIndexOf,
    monsterBoxRewardAmounts,
    TERRITORY_MONSTER_BOX_DIAMOND_RES_ID,
} from '../model/TerritoryMonsterBoxDetail';
import { territoryBubbleAlternationOf } from '../model/TerritoryConditionBubble';
import { BigMapPlayerLevelPanel, type IBigMapPlayerLevelContent } from '../view/BigMapPlayerLevelPanel';
import { TerritoryMonsterBoxPanel, type ITerritoryMonsterBoxContent } from '../view/TerritoryMonsterBoxPanel';

interface IContentPopup<TData> extends PopupBase {
    applyContent(data: TData): void;
}

type ContentPopupClass<TData> = {
    new (): IContentPopup<TData>;
    open(params?: { userData?: unknown; scope?: ResourceScope }): Promise<IContentPopup<TData> | null>;
};

/**
 * 宿主提供给 DetailCoordinator 的上下文契约。
 */
export interface ITerritoryDetailHost {
    readonly isValid: boolean;
    readonly assets: AssetService;
    readonly scope?: ResourceScope;
    readonly staminaIcon: SpriteFrame | null;
    /**
     * `art` 里带巡逻怪描边用的 `unit-outline-copy` 材质：巡逻宝箱「变白」叠层也用它
     * （只采样 alpha、输出顶点色 ⇒ 白 tint = 纯白剪影）。老章节可能没有 ⇒ 面板降级为只闪虚影。
     */
    readonly state: { readonly detail: ITerritoryDetailState; readonly art?: ITerritoryBattleArt } | null;
    refRows<T>(table: string): Promise<readonly T[]>;
}

/**
 * 据点详情类弹窗协调器（巡逻宝箱 / 关卡信息 / 玩家关卡 / 关卡提示）。
 *
 * 负责：
 * 1. Model 纯数据快照 → 各面板专属 Content 结构适配；
 * 2. 异步图元（守护怪头像、掉落物图标、品质框）按需拉取与二级缓存；
 * 3. 弹窗互斥调度与生命周期关闭。
 */
export class TerritoryDetailCoordinator {
    /** 巡逻宝箱守护怪头像缓存（key = `monsterCard.headIcon`）。 */
    readonly monsterBoxGuardIcons = new Map<string, SpriteFrame | null>();

    private detailRevision = 0;
    private levelTipRevision = 0;
    private levelTipVisible = false;
    readonly levelTipIcons = new Map<string, SpriteFrame>();

    constructor(private readonly host: ITerritoryDetailHost) {}

    /**
     * 关掉据点详情类弹窗（巡逻宝箱 / 关卡信息 / 玩家关卡），支持排除当前正在打开的一个。
     * 统一走 `closeByClass`，确保在途未完成的预制体加载也一并取消。
     */
    closeDetailPopups(except?: typeof PopupBase): void {
        this.detailRevision += 1;
        if (except !== BigMapPlayerLevelPanel) this.closePopup(BigMapPlayerLevelPanel);
        if (except !== LevelInfoPanel) this.closePopup(LevelInfoPanel);
        if (except !== TerritoryMonsterBoxPanel) this.closePopup(TerritoryMonsterBoxPanel);
    }

    /** 关掉某个 popup（含在途加载中的打开请求）。 */
    closePopup<T extends PopupBase>(cls: new () => T): void {
        PopupManager.inst.closeByClass(cls);
    }

    /**
     * 已开着就换内容，没开就打开（`userData` 走 `onOpen` 渲染）；
     * 若异步加载完成后宿主失效或已切换到其他详情，立即关闭防止残留孤儿弹窗。
     */
    showPopupContent<TData>(
        cls: ContentPopupClass<TData>,
        userData: TData,
        isStillCurrent?: () => boolean,
    ): void {
        const opened = PopupManager.inst.get(cls);
        if (opened) {
            opened.applyContent(userData);
            return;
        }
        const revision = this.detailRevision;
        const params = this.host.scope ? { userData, scope: this.host.scope } : { userData };
        void cls.open(params).then((panel) => {
            if (!panel?.isPopupOpen) return;
            if (!this.host.isValid || revision !== this.detailRevision || (isStillCurrent && !isStillCurrent())) {
                panel.close();
            }
        });
    }

    /**
     * 详情分发主入口。
     */
    renderDetail(
        detail: ITerritoryDetailState,
        boxChests: ReadonlyMap<number, SpriteFrame>,
        silverCost: SpriteFrame | null,
        goldCost: SpriteFrame | null,
    ): void {
        if (detail.monsterBox) {
            this.closeDetailPopups(TerritoryMonsterBoxPanel);
            this.renderLevelTip(null);
            this.renderMonsterBox(detail.monsterBox, boxChests, silverCost, goldCost);
            return;
        }
        if (detail.playerStage) {
            this.closeDetailPopups(BigMapPlayerLevelPanel);
            this.renderLevelTip(null);
            this.renderPlayerStage(detail.playerStage);
            return;
        }
        if (detail.levelInfo) {
            this.closeDetailPopups(LevelInfoPanel);
            this.renderLevelInfo(detail.levelInfo);
            this.renderLevelTip(detail.levelTip);
            return;
        }
        this.closeDetailPopups();
        this.renderLevelTip(null);
    }

    // =========================================================================
    // 巡逻宝箱（MonsterBox）
    // =========================================================================

    monsterBoxContentOf(
        detail: ITerritoryMonsterBoxDetail,
        chests: ReadonlyMap<number, SpriteFrame>,
        silverCost: SpriteFrame | null,
        goldCost: SpriteFrame | null,
    ): ITerritoryMonsterBoxContent {
        return {
            cellId: detail.cellId,
            title: detail.title,
            lv: detail.lv,
            maxLv: detail.maxLv,
            chestIcon: chests.get(detail.lv) ?? null,
            guards: detail.guards.map((guard) => ({
                icon: guard.headIcon ? this.monsterBoxGuardIcons.get(guard.headIcon) ?? null : null,
                unlocked: guard.unlocked,
                unlockText: guard.unlockText,
                countText: guard.countText,
                // 属性是模型算好的展示数据，这里原样转交（面板点开时才用）。
                info: guard.info,
            })),
            rewards: detail.rewards.map((reward) => {
                // 「当前值 + 增量」拆两段交给奖励格：底数白字、`+N` 绿色（各段口径收在 Model 的纯函数里，
                // 这里只负责转交 —— 面板与其它复用 `RewardItemView` 的地方都不用知道规则）。
                const amounts = monsterBoxRewardAmounts(reward);
                // 救援格那条「解锁主角」（18001）与其它奖励**同一套长相**：图标 + 数量 + 概率。
                // （12-08 之前写的是「解锁」两字；12-09 起图标换成角色头像 `tx_01`，
                //  数量由配表给 1 —— 它仍然不发放，只是当成一个正常物品摆出来。）
                return {
                    resId: reward.resId,
                    // 非空 = 这一格不按道具表查图（救援格的「解锁主角」用角色头像）。
                    iconPath: reward.iconPath,
                    amount: reward.amount,
                    amountText: amounts.base,
                    amountSuffix: amounts.add || undefined,
                    ratePercent: reward.ratePercent,
                };
            }),
            upgradeCost: detail.upgradeCost,
            costIcon: detail.costResId === TERRITORY_MONSTER_BOX_DIAMOND_RES_ID ? goldCost : silverCost,
            // 失败次数达上限、本次消耗金币（保底态）⇒ 面板把升级按钮底图换成绿色。
            goldUpgrade: detail.costResId === TERRITORY_MONSTER_BOX_DIAMOND_RES_ID,
            successRate: detail.successRate,
            failCount: detail.failCount,
            failLimit: detail.failLimit,
            battleCaption: detail.battleCaption,
            battleEnabled: detail.battleEnabled,
            upgradeCaption: detail.upgradeCaption,
            footerText: detail.footerText,
            upgrading: detail.upgrading,
            upgradeProgress: detail.upgradeProgress,
            upgradeAttempt: detail.upgradeAttempt,
            // 救援格才带台词组；普通格空串 ⇒ 面板不拉引导。
            rescueDialogId: detail.rescue?.dialogId ?? '',
            // 主角奖励格的下标与「救救我！」气泡：普通格没有救援配置 ⇒ 文案空串 ⇒ 不播。
            heroRewardIndex: monsterBoxHeroRewardIndexOf(detail.rewards),
            rescueBubbleText: detail.rescue?.bubbleText ?? '',
            rescueBubbleAlternation: territoryBubbleAlternationOf(
                detail.rescue?.bubbleSeconds,
                detail.rescue?.conditionSeconds,
            ),
            // 摇奖成功时宝箱「变白 → 换下一等级图 → 褪白」用的纯白剪影材质
            whiteMaskMaterial: this.host.state?.art?.monsterOutlineMaterial ?? null,
        };
    }

    renderMonsterBox(
        detail: ITerritoryMonsterBoxDetail,
        chests: ReadonlyMap<number, SpriteFrame>,
        silverCost: SpriteFrame | null,
        goldCost: SpriteFrame | null,
    ): void {
        const opened = PopupManager.inst.get(TerritoryMonsterBoxPanel);
        if (opened) {
            opened.applyContent(this.monsterBoxContentOf(detail, chests, silverCost, goldCost));
            void this.prefillMonsterBoxGuardIcons(detail, chests, silverCost, goldCost);
            return;
        }
        const revision = this.detailRevision;
        const userData = this.monsterBoxContentOf(detail, chests, silverCost, goldCost);
        const params = this.host.scope ? { userData, scope: this.host.scope } : { userData };
        void TerritoryMonsterBoxPanel.open(params).then((panel) => {
            if (!panel?.isPopupOpen) return;
            const latest = this.host.state?.detail.monsterBox;
            if (!this.host.isValid || revision !== this.detailRevision || !latest) {
                panel.close();
                return;
            }
            panel.applyContent(this.monsterBoxContentOf(latest, chests, silverCost, goldCost));
            void this.prefillMonsterBoxGuardIcons(latest, chests, silverCost, goldCost);
        });
    }

    async prefillMonsterBoxGuardIcons(
        detail: ITerritoryMonsterBoxDetail,
        chests: ReadonlyMap<number, SpriteFrame>,
        silverCost: SpriteFrame | null,
        goldCost: SpriteFrame | null,
    ): Promise<void> {
        const missing = Array.from(new Set(
            detail.guards
                .map((guard) => guard.headIcon)
                .filter((key) => key !== '' && !this.monsterBoxGuardIcons.has(key)),
        ));
        if (missing.length === 0) return;
        const resolver = createIconArtResolver(await this.host.refRows<IconRow>(ICON_TABLE));
        if (!this.host.isValid) return;
        await Promise.all(missing.map(async (key) => {
            const target = resolver.resolve(key);
            if (!target) {
                console.warn(`[TerritoryMonsterBoxPanel] 找不到守护怪头像配置：${key}`);
                this.monsterBoxGuardIcons.set(key, null);
                return;
            }
            try {
                const frame = await this.host.assets.load(spriteFramePath(target.root, target.art), SpriteFrame);
                if (frame?.isValid) this.monsterBoxGuardIcons.set(key, frame);
            } catch (error) {
                // 瞬态资源加载失败不写入 null 缓存，允许下次打开重试加载。
                console.warn(`[TerritoryMonsterBoxPanel] 守护怪头像加载失败：${key}`, error);
            }
        }));
        if (!this.host.isValid) return;
        const latest = this.host.state?.detail.monsterBox;
        if (!latest) return;
        const opened = PopupManager.inst.get(TerritoryMonsterBoxPanel);
        if (opened) opened.applyContent(this.monsterBoxContentOf(latest, chests, silverCost, goldCost));
    }

    // =========================================================================
    // 关卡信息（LevelInfo）
    // =========================================================================

    levelInfoContentOf(content: ITerritoryLevelInfoContent): ILevelInfoContent {
        return {
            levelId: content.levelId,
            title: content.title,
            hasTip: content.hasTip,
            objective: content.objective,
            occupy: content.occupy,
            drops: content.drops.map((drop) => ({ resId: drop.resId, amount: drop.amount })),
            recommend: content.recommend,
            fightCaption: content.fightCaption,
            fightEnabled: content.fightEnabled,
            staminaCost: content.staminaCost,
            staminaIcon: this.host.staminaIcon,
        };
    }

    renderLevelInfo(content: ITerritoryLevelInfoContent): void {
        this.showPopupContent(
            LevelInfoPanel,
            this.levelInfoContentOf(content),
            () => Boolean(this.host.state?.detail.levelInfo),
        );
    }

    // =========================================================================
    // 关卡提示（LevelTip）
    // =========================================================================

    levelTipContentOf(content: ITerritoryLevelTipContent): ILevelTipContent {
        return {
            title: content.title,
            enemies: content.enemies.map((enemy): ILevelTipEnemy => ({
                icon: this.levelTipIcons.get(enemy.headIcon) ?? null,
                name: enemy.name,
                description: enemy.description,
            })),
            description: content.description,
        };
    }

    renderLevelTip(content: ITerritoryLevelTipContent | null): void {
        const revision = ++this.levelTipRevision;
        this.levelTipVisible = content !== null;
        if (!content) {
            this.closePopup(LevelTipPanel);
            return;
        }
        const opened = PopupManager.inst.get(LevelTipPanel);
        if (opened) {
            opened.applyContent(this.levelTipContentOf(content));
            void this.prefillLevelTipIcons(content, revision);
            return;
        }
        const userData = this.levelTipContentOf(content);
        const params = this.host.scope ? { userData, scope: this.host.scope } : { userData };
        void LevelTipPanel.open(params).then((panel) => {
            if (!panel) return;
            if (!this.host.isValid) {
                panel.close();
                return;
            }
            if (revision !== this.levelTipRevision) {
                if (!this.levelTipVisible) panel.close();
                return;
            }
            panel.applyContent(this.levelTipContentOf(content));
            void this.prefillLevelTipIcons(content, revision);
        });
    }

    async prefillLevelTipIcons(content: ITerritoryLevelTipContent, revision = this.levelTipRevision): Promise<void> {
        const missing = content.enemies
            .map((enemy) => enemy.headIcon)
            .filter((path) => path !== '' && !this.levelTipIcons.has(path));
        if (missing.length === 0) return;
        const resolver = createIconArtResolver(await this.host.refRows<IconRow>(ICON_TABLE));
        if (!this.host.isValid || revision !== this.levelTipRevision) return;
        await Promise.all(missing.map(async (path) => {
            const target = resolver.resolve(path);
            if (!target) {
                console.warn(`[LevelTipPanel] 找不到敌军头像配置：${path}`);
                return;
            }
            try {
                const frame = await this.host.assets.load(spriteFramePath(target.root, target.art), SpriteFrame);
                if (this.host.isValid && frame.isValid) this.levelTipIcons.set(path, frame);
            } catch (error) {
                console.warn(`[LevelTipPanel] 敌军头像加载失败：${path}`, error);
            }
        }));
        if (!this.host.isValid || revision !== this.levelTipRevision) return;
        const opened = PopupManager.inst.get(LevelTipPanel);
        if (!opened) return;
        opened.applyContent(this.levelTipContentOf(content), true);
    }

    // =========================================================================
    // 玩家关卡（PlayerStage / BigMapPlayerLevelPanel）
    // =========================================================================

    playerStageContentOf(content: ITerritoryPlayerStageContent): IBigMapPlayerLevelContent {
        return {
            title: content.title,
            description: content.description,
            chests: content.chests,
            scoutCost: content.scoutCost,
            fightCost: content.fightCost,
            fightCaption: content.fightCaption,
            fightEnabled: content.fightEnabled,
            staminaIcon: this.host.staminaIcon,
        };
    }

    renderPlayerStage(content: ITerritoryPlayerStageContent): void {
        this.showPopupContent(
            BigMapPlayerLevelPanel,
            this.playerStageContentOf(content),
            () => Boolean(this.host.state?.detail.playerStage),
        );
    }
}
