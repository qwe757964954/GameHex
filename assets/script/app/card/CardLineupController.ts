import { ControllerBase, type IControllerContext } from '../../framework/controller/ControllerBase';
import { EventMgr } from '../../framework/event/EventMgr';
import { CardLineupEvent, CardLineupIntent, CardLineupOutput, CardLineupUiEvent, type CardLineupOutputEvent, type ICardLineupIntent, type ICardLineupPool, type ICardLineupRender, type IHeroUpgradedPayload } from './CardLineupEvents';
import { deployableLineupCards, resolveCardDisplayLevel, sortLineupCards, type ZCCardFragmentProgress } from './CardLineupTypes';
import { buildBondDetail } from './CardBondDetail';
import { buildLineupQualityBonusView } from './LineupQualityBonus';
import { listBonds } from '../zcds/model/ZCCombatCatalog';
import { getPvpQualityBonuses } from '../zcds/model/ZCPvpTileRules';
import type { CardLineupData, ICardRepository } from './CardRepository';

export interface ICardLineupControllerOptions {
    readonly autoLoadDecks: boolean;
    readonly fallbackLevel: number;
    readonly repository: Pick<ICardRepository, 'loadArtConfig' | 'loadLineupSnapshot' | 'loadLineup' | 'loadUpgradeStatus'>;
}

export class CardLineupController extends ControllerBase {
    private revision = 0;
    private data: CardLineupData | null = null;
    /** 最近一次已排序的卡库；羁绊面板的小卡顺序直接复用它（与卡库同序）。 */
    private pool: ICardLineupPool | null = null;
    constructor(context: IControllerContext | (() => IControllerContext), private readonly options: ICardLineupControllerOptions) {
        super(context, 'card-lineup');
    }
    start(): void {
        this.listen(CardLineupUiEvent.Intent, this.onIntent);
        this.listen(CardLineupEvent.DeckSaved, this.onDeckSaved);
        this.listen(CardLineupEvent.HeroUpgraded, this.onHeroUpgraded);
        const snapshot = this.options.repository.loadLineupSnapshot();
        if (snapshot) this.publish(snapshot);
        else void this.prepareSnapshot();
        void this.refresh();
    }
    private async prepareSnapshot(): Promise<void> {
        try {
            await this.options.repository.loadArtConfig();
            if (this.isDisposed || this.data) return;
            const snapshot = this.options.repository.loadLineupSnapshot();
            if (snapshot) this.publish(snapshot);
        } catch (error) {
            // 配置错误统一由 refresh 上报，这里不重复报。
        }
    }
    async refresh(refreshFormations = true): Promise<void> {
        if (this.isDisposed) return;
        const revision = ++this.revision;
        try {
            const data = await this.options.repository.loadLineup(
                this.options.autoLoadDecks, refreshFormations, this.options.fallbackLevel,
            );
            if (this.isDisposed || revision !== this.revision) return;
            if (data.catalog.length === 0) {
                this.publish(data);
                return;
            }
            const pool = await this.preparePool(data);
            if (this.isDisposed || revision !== this.revision) return;
            this.publish(data, pool);
        } catch (error) {
            if (!this.isDisposed && revision === this.revision) {
                EventMgr.instance.emit(CardLineupUiEvent.Output, { kind: CardLineupOutput.Failed, error } satisfies CardLineupOutputEvent);
            }
        }
    }
    private async preparePool(data: CardLineupData): Promise<ICardLineupPool> {
        const { catalog, deck, heroLevels, heroListKnown, art } = data;
        const { fallbackLevel, repository } = this.options;
        const deployedIds = new Set(deployableLineupCards(deck).map(card => card.id));
        const fragments = new Map<string, ZCCardFragmentProgress>();
        await Promise.all(catalog.map(async card => {
            const level = resolveCardDisplayLevel(card.id, heroLevels, heroListKnown, fallbackLevel);
            const status = await repository.loadUpgradeStatus(card.id, level);
            const requirement = status.requirements.find(item => item.key === 'card');
            fragments.set(card.id, {
                owned: requirement?.owned ?? 0,
                need: requirement?.need ?? 0,
                maxed: status.maxed || !status.configured,
                upgradeable: status.canUpgrade === true,
                // 0 级（还没解锁）时同一个 `canUpgrade` 就是「解锁条件已满足」：
                // 碎片与种族经验同时够，卡库条目据此把锁换成右上角「可解锁」字（仍保持压暗，解锁后遮暗才消失）。
                unlockReady: status.canUpgrade === true && level <= 0,
            });
        }));
        const cards = sortLineupCards({
            cards: catalog,
            deployedIds,
            heroLevels,
            fragments,
            lineup: art.lineup,
            fallbackLevel: heroListKnown ? 0 : fallbackLevel,
        });
        return { cards, fragments, deployedIds };
    }

    private publish(data: CardLineupData, pool: ICardLineupPool | null = null): void {
        this.data = data;
        if (pool) this.pool = pool;
        EventMgr.instance.emit(CardLineupUiEvent.Render, { data, pool } satisfies ICardLineupRender);
    }
    private onDeckSaved(): void {
        void this.refresh();
    }

    private onHeroUpgraded(payload: IHeroUpgradedPayload): void {
        if (this.data) {
            const heroLevels = new Map(this.data.heroLevels);
            heroLevels.set(String(payload.heroId), payload.level);
            this.data = { ...this.data, heroLevels };
        }
        // 升级只改变英雄等级，沿用已有阵型重算战力。
        void this.refresh(false);
    }

    private onIntent(event: ICardLineupIntent): void {
        if (event.kind === CardLineupIntent.Refresh) {
            void this.refresh();
            return;
        }
        if (event.kind === CardLineupIntent.Edit) {
            EventMgr.instance.emit(CardLineupUiEvent.Output, { kind: CardLineupOutput.OpenEditor } satisfies CardLineupOutputEvent);
            return;
        }
        if (event.kind === CardLineupIntent.OpenBond) {
            this.openBond(event.tally);
            return;
        }
        if (event.kind === CardLineupIntent.OpenQualityBonus) {
            this.openQualityBonus();
            return;
        }
        const card = event.card;
        if (!card) {
            return;
        }
        const level = resolveCardDisplayLevel(
            card.id,
            this.data?.heroLevels,
            !!this.data?.heroListKnown,
            this.options.fallbackLevel,
        );
        EventMgr.instance.emit(CardLineupUiEvent.Output, { kind: CardLineupOutput.OpenUpgrade, card, level } satisfies CardLineupOutputEvent);
    }

    /**
     * 羁绊详情：数据在这里拼好再下发，面板只负责画。
     * 卡库还没准备好（首次刷新未完成）时不开面板 —— 否则下方小卡是空的，看起来像配置缺失。
     */
    private openBond(tally: ICardLineupIntent['tally']): void {
        const data = this.data;
        const pool = this.pool;
        if (!tally || !data || !pool) return;
        const detail = buildBondDetail({
            tally,
            deck: data.deck,
            catalog: data.catalog,
            sortedCards: pool.cards,
            fragments: pool.fragments,
            heroLevels: data.heroLevels,
            heroListKnown: data.heroListKnown,
            fallbackLevel: this.options.fallbackLevel,
            bonds: listBonds(),
            art: data.art,
        });
        EventMgr.instance.emit(CardLineupUiEvent.Output, { kind: CardLineupOutput.OpenBond, detail } satisfies CardLineupOutputEvent);
    }

    /**
     * 品质加成：按当前阵容（已保存的出战八卡）统计兵营卡品质，档位来自 `pvpQualityBonus`。
     * 阵容数据还没到时不开弹窗，避免把「还没读到」显示成「已上阵 0 位」。
     */
    private openQualityBonus(): void {
        const data = this.data;
        if (!data) return;
        const view = buildLineupQualityBonusView(data.deck, getPvpQualityBonuses());
        EventMgr.instance.emit(CardLineupUiEvent.Output,
            { kind: CardLineupOutput.OpenQualityBonus, view } satisfies CardLineupOutputEvent);
    }
}
