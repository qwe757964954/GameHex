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

export interface ITerritoryDetailHost {
    readonly isValid: boolean;
    readonly assets: AssetService;
    readonly scope?: ResourceScope;
    readonly staminaIcon: SpriteFrame | null;
    readonly state: { readonly detail: ITerritoryDetailState; readonly art?: ITerritoryBattleArt } | null;
    refRows<T>(table: string): Promise<readonly T[]>;
}

export class TerritoryDetailCoordinator {
    readonly monsterBoxGuardIcons = new Map<string, SpriteFrame | null>();

    private detailRevision = 0;
    private levelTipRevision = 0;
    private levelTipVisible = false;
    readonly levelTipIcons = new Map<string, SpriteFrame>();

    constructor(private readonly host: ITerritoryDetailHost) {}

    closeDetailPopups(except?: typeof PopupBase): void {
        this.detailRevision += 1;
        if (except !== BigMapPlayerLevelPanel) this.closePopup(BigMapPlayerLevelPanel);
        if (except !== LevelInfoPanel) this.closePopup(LevelInfoPanel);
        if (except !== TerritoryMonsterBoxPanel) this.closePopup(TerritoryMonsterBoxPanel);
    }

    closePopup<T extends PopupBase>(cls: new () => T): void {
        PopupManager.inst.closeByClass(cls);
    }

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
                info: guard.info,
            })),
            rewards: detail.rewards.map((reward) => {
                const amounts = monsterBoxRewardAmounts(reward);
                return {
                    resId: reward.resId,
                    iconPath: reward.iconPath,
                    amount: reward.amount,
                    amountText: amounts.base,
                    amountSuffix: amounts.add || undefined,
                    ratePercent: reward.ratePercent,
                };
            }),
            upgradeCost: detail.upgradeCost,
            costIcon: detail.costResId === TERRITORY_MONSTER_BOX_DIAMOND_RES_ID ? goldCost : silverCost,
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
            rescueDialogId: detail.rescue?.dialogId ?? '',
            heroRewardIndex: monsterBoxHeroRewardIndexOf(detail.rewards),
            rescueBubbleText: detail.rescue?.bubbleText ?? '',
            rescueBubbleAlternation: territoryBubbleAlternationOf(
                detail.rescue?.bubbleSeconds,
                detail.rescue?.conditionSeconds,
            ),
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
                console.warn(`[TerritoryMonsterBoxPanel] 守护怪头像加载失败：${key}`, error);
            }
        }));
        if (!this.host.isValid) return;
        const latest = this.host.state?.detail.monsterBox;
        if (!latest) return;
        const opened = PopupManager.inst.get(TerritoryMonsterBoxPanel);
        if (opened) opened.applyContent(this.monsterBoxContentOf(latest, chests, silverCost, goldCost));
    }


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
