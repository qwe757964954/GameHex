import { _decorator, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { ZCCardRarity } from '../zcds/model/ZCCombatCatalog';
import { CARD_THEME_COLORS } from './CardTheme';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { ICardQualityBonusGroupView, ICardQualityBonusView } from './LineupQualityBonus';

const { ccclass, property } = _decorator;

/** 每个品质卡固定两档（史诗 3/5、传说 2/4），prefab 里预置两行。 */
const TIER_ROWS = 2;

/**
 * 品质加成说明弹窗（2026-12-21）。
 *
 * 图1「品质加成」：蓝湖式白底面板 + 蓝色标题条 + 说明文案 + 紫/金两张品质卡。
 * 两个入口（阵容页 TopBar / 布阵页 Footer）打开同一个弹窗，打开时把当前上阵卡的
 * 展示数据 `ICardQualityBonusView` 传进来；本页只按数据填 Label（文案、档位是否生效、
 * 当前已上阵数量都在数据里），不读配置、不统计数量。
 */
@ccclass('LineupQualityBonusPage')
export class LineupQualityBonusPage extends PopupBase {
    static prefabPath = 'ui/card/LineupQualityBonus';

    @property({ type: Label, tooltip: 'Desc：顶部说明文案' })
    descLabel: Label = null!;

    @property({ type: Node, tooltip: 'PurpleCard：史诗（紫）品质卡；无该品质配置时隐藏' })
    purpleCard: Node = null!;

    @property({ type: Label, tooltip: 'PurpleCard/Title：史诗兵种' })
    purpleTitleLabel: Label = null!;

    @property({ type: Label, tooltip: 'PurpleCard/Count：已上阵 N 位' })
    purpleCountLabel: Label = null!;

    @property({ type: [Label], tooltip: 'PurpleCard/Tiers/Tier1..2：档位文案' })
    purpleTierLabels: Label[] = [];

    @property({ type: [Label], tooltip: 'PurpleCard/Tiers/Tier1..2/State：已生效/未生效' })
    purpleTierStates: Label[] = [];

    @property({ type: Node, tooltip: 'GoldCard：传说（金）品质卡；无该品质配置时隐藏' })
    goldCard: Node = null!;

    @property({ type: Label, tooltip: 'GoldCard/Title：传说兵种' })
    goldTitleLabel: Label = null!;

    @property({ type: Label, tooltip: 'GoldCard/Count：已上阵 N 位' })
    goldCountLabel: Label = null!;

    @property({ type: [Label], tooltip: 'GoldCard/Tiers/Tier1..2：档位文案' })
    goldTierLabels: Label[] = [];

    @property({ type: [Label], tooltip: 'GoldCard/Tiers/Tier1..2/State：已生效/未生效' })
    goldTierStates: Label[] = [];

    protected onInit(): void {
        this.descLabel.string = CARD_LINEUP_TEXTS.qualityBonusDesc;
        this.purpleTitleLabel.string = '';
        this.goldTitleLabel.string = '';
        this.purpleCountLabel.string = '';
        this.goldCountLabel.string = '';
        for (let index = 0; index < TIER_ROWS; index += 1) {
            this.purpleTierLabels[index].string = '';
            this.purpleTierStates[index].string = '';
            this.goldTierLabels[index].string = '';
            this.goldTierStates[index].string = '';
        }
    }

    protected onOpen(view?: ICardQualityBonusView): void {
        this.render(view ?? null);
    }

    private render(view: ICardQualityBonusView | null): void {
        const purple = view?.groups.find((group) => group.rarity === ZCCardRarity.Purple) ?? null;
        const gold = view?.groups.find((group) => group.rarity === ZCCardRarity.Gold) ?? null;
        this.renderGroup(this.purpleCard, this.purpleTitleLabel, this.purpleCountLabel,
            this.purpleTierLabels, this.purpleTierStates, purple);
        this.renderGroup(this.goldCard, this.goldTitleLabel, this.goldCountLabel,
            this.goldTierLabels, this.goldTierStates, gold);
    }

    private renderGroup(
        card: Node,
        titleLabel: Label,
        countLabel: Label,
        tierLabels: readonly Label[],
        tierStates: readonly Label[],
        group: ICardQualityBonusGroupView | null,
    ): void {
        card.active = Boolean(group);
        if (!group) return;
        titleLabel.string = group.title;
        countLabel.string = `${CARD_LINEUP_TEXTS.qualityBonusDeployed} ${group.count} ${CARD_LINEUP_TEXTS.qualityBonusDeployedUnit}`;
        for (let index = 0; index < TIER_ROWS; index += 1) {
            const tier = group.tiers[index];
            const label = tierLabels[index];
            const state = tierStates[index];
            label.node.active = Boolean(tier);
            state.node.active = Boolean(tier);
            if (!tier) {
                label.string = '';
                state.string = '';
                continue;
            }
            label.string = tier.text;
            state.string = tier.reached ? CARD_LINEUP_TEXTS.qualityBonusTierOn : CARD_LINEUP_TEXTS.qualityBonusTierOff;
            state.color = tier.reached ? CARD_THEME_COLORS.qualityTierActive : CARD_THEME_COLORS.qualityTierIdle;
        }
    }
}
