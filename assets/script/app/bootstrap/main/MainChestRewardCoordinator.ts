import { ControllerBase, type IControllerContext } from '../../../framework/controller/ControllerBase';
import { ResourceScope } from '../../../core/asset/ResourceScope';
import { EventMgr } from '../../../framework/event/EventMgr';
import { AudioMgr } from '../../../framework/audio/AudioMgr';
import { GAME_AUDIO } from '../../ResConst';
import { CHEST_EVENTS } from '../../main/ChestEvents';
import { TerritoryUiEvent, type ITerritoryChestRewardEntry } from '../../territory/application/TerritoryEvents';
import { TerritoryChestOpenPage } from '../../territory/view/TerritoryChestOpenPage';
import { ShowRewardPage } from '../../showReward/ShowRewardPage';
import { chestLegendHeroesOf } from '../../territory/model/TerritoryChestOpenLayout';
import { HeroObtainPage } from '../../card/view/HeroObtainPage';
import { loadCardLevelUpRows, loadPvpCardRarities } from '../../card/CardLineupDecks';
import { createItemCounter } from '../../card/ItemBag';
import {
    evaluateUpgrade,
    indexCardLevelUpRows,
    parseCardLevelUpRow,
    type ZCCardLevelUpRow,
} from '../../card/CardUpgradeCost';
import { cardRepository } from '../../card/CardRepository';
import type { IShowRewardEntry as IRewardEntry } from '../../common/RewardEntries';

/**
 * 负责主界面生命周期内的全页签宝箱奖励与橙卡英雄特写串联。
 * 宝箱栏 / 巡逻的 ChestRevealed 跟随主界面；领地地图的 ChestRewardsReady 跟随领地会话，离开领地即收窗。
 */
export class MainChestRewardCoordinator extends ControllerBase {
    private heroChain: Promise<void> = Promise.resolve();
    private territorySession: ResourceScope | null = null;

    constructor(context: IControllerContext) {
        super(context, 'main-chest-rewards');
        // 主界面退出时一并回收领地会话：未关闭的英雄特写随作用域释放关闭，排队任务据此退出。
        this.scope.defer(() => this.endTerritorySession());
        this.listen(CHEST_EVENTS.REWARDS, this.onTreasureRewards);
        this.listen(TerritoryUiEvent.ChestRevealed, this.onChestRevealed);
        this.listen(TerritoryUiEvent.ChestRewardsReady, this.onChestRewardsReady);
        this.listen(TerritoryUiEvent.Disposed, this.onTerritoryDisposed);
    }

    /** 领地页销毁即结束本次会话；下一次演出在新的会话作用域上重新开始。 */
    private onTerritoryDisposed(): void {
        this.endTerritorySession();
    }

    private ensureTerritorySession(): ResourceScope {
        if (!this.territorySession) this.territorySession = new ResourceScope('main-chest-territory');
        return this.territorySession;
    }

    private endTerritorySession(): void {
        const session = this.territorySession;
        this.territorySession = null;
        session?.dispose();
    }

    private onTreasureRewards(event: { readonly goods: readonly CmdGoods[] }): void {
        if (!event.goods.length) return;
        void TerritoryChestOpenPage.open({
            scope: this.scope,
            userData: { goods: event.goods },
        }).catch(reportChestRewardFailure);
    }

    private onChestRevealed(event: { readonly entries: readonly IRewardEntry[] }): void {
        // 宝箱开启页（宝箱栏 / 巡逻等入口）是主界面级展示，不跟领地页销毁；只有地图的 ChestRewardsReady 才用领地会话。
        void this.enqueueHeroPresentation(() => this.presentChestHeroes(event.entries, this.scope))
            .catch(reportChestRewardFailure);
    }

    private onChestRewardsReady(event: { readonly rewards: readonly ITerritoryChestRewardEntry[] }): void {
        const session = this.ensureTerritorySession();
        void this.runChestRewardChain(event.rewards, session)
            .catch(reportChestRewardFailure);
    }

    /** 按顺序串联「橙卡英雄特写 → 统一获得奖励窗」；特写失败不阻断奖励窗，奖励窗失败必须补发演出结束。 */
    private async runChestRewardChain(
        rewards: readonly ITerritoryChestRewardEntry[],
        session: ResourceScope,
    ): Promise<void> {
        let popupPlanned = false;
        let presentationSettled = false;
        const finishPresentation = (): void => {
            if (presentationSettled || this.isDisposed) return;
            // 旧会话已结束且新会话已开始时，不能替新会话关演出窗口。
            if (this.territorySession !== session && this.territorySession !== null) return;
            presentationSettled = true;
            EventMgr.instance.emit(TerritoryUiEvent.ChestPresentation, { playing: false });
        };
        try {
            try {
                await this.enqueueHeroPresentation(() => this.presentChestHeroes(rewards, session));
            } catch (error) {
                // 英雄特写是可选表现；配置 / 特写页失败不能吞掉必现的奖励窗。
                reportChestRewardFailure(error);
            }
            if (this.isDisposed || session.disposed || !rewards.length) return;
            const popup = await ShowRewardPage.open({
                scope: session,
                // 已有普通奖励窗时，同类单实例会复用它并吞掉本次 goods，新 `onClose` 也不生效。
                allowMultiple: true,
                userData: {
                    goods: rewards.map(reward => ({
                        resId: reward.resId,
                        number: reward.number,
                        ...(reward.quality !== undefined && reward.quality > 0 ? { quality: reward.quality } : {}),
                    })),
                },
                onClose: finishPresentation,
            });
            if (!popup) return;
            popupPlanned = true;
        } finally {
            if (!popupPlanned) finishPresentation();
        }
    }

    private enqueueHeroPresentation(task: () => Promise<void>): Promise<void> {
        const next = this.heroChain.then(task, task);
        this.heroChain = next;
        return next;
    }

    /** 筛选橙色英雄碎片（pvpCard.rarity === 4）并逐个顺序展示特写页；无橙卡碎片时跳过阵容查询。 */
    private async presentChestHeroes(
        entries: readonly ITerritoryChestRewardEntry[],
        session: ResourceScope,
    ): Promise<void> {
        if (this.isDisposed || session.disposed || !entries.some(entry => entry.number > 0)) return;
        const [rawRows, rarities] = await Promise.all([
            loadCardLevelUpRows(),
            loadPvpCardRarities(),
        ]);
        if (this.isDisposed || session.disposed) return;
        const rows: ZCCardLevelUpRow[] = [];
        for (const raw of rawRows) {
            const parsed = parseCardLevelUpRow(raw);
            if (parsed) rows.push(parsed);
        }
        const heroes = chestLegendHeroesOf(entries, rows, cardId => rarities.get(cardId) ?? 0);
        if (!heroes.length) return;
        const heroLevels = await cardRepository.loadHeroLevelsOnly();
        if (this.isDisposed || session.disposed) return;
        const table = indexCardLevelUpRows(rows);
        const counter = createItemCounter();
        for (const heroId of heroes) {
            if (this.isDisposed || session.disposed) return;
            const status = evaluateUpgrade(table, heroId, heroLevels.get(heroId) ?? 0, counter);
            const progress = status.requirements.find(item => item.key === 'card');
            await this.openHeroObtainPopup(heroId, session, progress?.owned, progress?.need);
        }
    }

    private async openHeroObtainPopup(
        heroId: string,
        session: ResourceScope,
        progressCurrent?: number,
        progressMax?: number,
    ): Promise<void> {
        let resolveClosed: () => void = () => {};
        const closed = new Promise<void>(resolve => {
            resolveClosed = resolve;
        });
        // 特写窗直接归本次领地会话：页面销毁时由 PopupManager 关闭已入栈弹窗，`onClose` 落定 `closed`。
        // 必须允许多开：同类单实例会复用仍在退场流程里的上一张特写，新传入的 `onClose` 不生效，`closed` 会一直挂起。
        const popup = await HeroObtainPage.open({
            scope: session,
            allowMultiple: true,
            userData: { heroId, progressCurrent, progressMax },
            onClose: resolveClosed,
        });
        if (!popup || session.disposed) return;
        void AudioMgr.instance.playSound(GAME_AUDIO.goldFragment, this.scope);
        await closed;
    }
}

function reportChestRewardFailure(error: unknown): void {
    console.warn('[MainChestRewardCoordinator] 表现失败，奖励已发放', error);
}
