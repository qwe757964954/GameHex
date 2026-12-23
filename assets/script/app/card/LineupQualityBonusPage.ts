import { _decorator, Button, Label, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { ZCCardRarity } from '../zcds/model/ZCCombatCatalog';
import { CARD_THEME_COLORS } from './CardTheme';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { ICardQualityBonusGroupView, ICardQualityBonusView } from './LineupQualityBonus';

const { ccclass, property } = _decorator;

/** 每个品质卡固定两档（史诗 3/5、传说 2/4），prefab 里预置两行。 */
const TIER_ROWS = 2;
/** 档位徽章里进度条的满宽（与 prefab 的 Badge/ProgressTrack 宽 88 一致）。 */
const TIER_PROGRESS_WIDTH = 88;

/**
 * 品质加成说明弹窗（2026-12-22 按效果图改版）。
 *
 * 木牌标题 + 深灰面板（内嵌米色板 + 四角螺丝）+ 说明框 + 史诗/传说两张品质卡；
 * 每档一行：左侧徽章显示 `当前/目标` 与进度条，中间两行档位文案，右侧「已生效/未生效」。
 * 两个入口（阵容页 TopBar / 布阵页 Footer）打开同一个弹窗，打开时把当前上阵卡的
 * 展示数据 `ICardQualityBonusView` 传进来；本页只按数据填 Label / 进度条宽度。
 */
@ccclass('LineupQualityBonusPage')
export class LineupQualityBonusPage extends PopupBase {
    static prefabPath = 'ui/card/LineupQualityBonus';

    @property({ type: Label, tooltip: 'DescBox/Desc：顶部说明文案' })
    descLabel: Label = null!;

    @property({ type: Button, tooltip: 'CloseButton：右上角关闭按钮' })
    closeButton: Button = null!;

    @property({ type: Node, tooltip: 'PurpleCard：史诗（紫）品质卡；无该品质配置时隐藏' })
    purpleCard: Node = null!;

    @property({ type: Label, tooltip: 'PurpleCard/Title：史诗兵种' })
    purpleTitleLabel: Label = null!;

    @property({ type: Label, tooltip: 'PurpleCard/CountPill/Count：已上阵 N位' })
    purpleCountLabel: Label = null!;

    @property({ type: [Label], tooltip: 'PurpleCard/Tier1..2/TierText：档位文案' })
    purpleTierLabels: Label[] = [];

    @property({ type: [Label], tooltip: 'PurpleCard/Tier1..2/TierState：已生效/未生效' })
    purpleTierStates: Label[] = [];

    @property({ type: [Label], tooltip: 'PurpleCard/Tier1..2/Badge/TierCount：2/3' })
    purpleTierCounts: Label[] = [];

    @property({ type: [UITransform], tooltip: 'PurpleCard/Tier1..2/Badge/ProgressTrack/ProgressFill：进度填充' })
    purpleTierFills: UITransform[] = [];

    @property({ type: Node, tooltip: 'GoldCard：传说（金）品质卡；无该品质配置时隐藏' })
    goldCard: Node = null!;

    @property({ type: Label, tooltip: 'GoldCard/Title：传说兵种' })
    goldTitleLabel: Label = null!;

    @property({ type: Label, tooltip: 'GoldCard/CountPill/Count：已上阵 N位' })
    goldCountLabel: Label = null!;

    @property({ type: [Label], tooltip: 'GoldCard/Tier1..2/TierText：档位文案' })
    goldTierLabels: Label[] = [];

    @property({ type: [Label], tooltip: 'GoldCard/Tier1..2/TierState：已生效/未生效' })
    goldTierStates: Label[] = [];

    @property({ type: [Label], tooltip: 'GoldCard/Tier1..2/Badge/TierCount：1/2' })
    goldTierCounts: Label[] = [];

    @property({ type: [UITransform], tooltip: 'GoldCard/Tier1..2/Badge/ProgressTrack/ProgressFill：进度填充' })
    goldTierFills: UITransform[] = [];

    protected onInit(): void {
        this.descLabel.string = CARD_LINEUP_TEXTS.qualityBonusDesc;
        this.closeButton.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.purpleTitleLabel.string = '';
        this.goldTitleLabel.string = '';
        this.purpleCountLabel.string = '';
        this.goldCountLabel.string = '';
        for (let index = 0; index < TIER_ROWS; index += 1) {
            this.purpleTierLabels[index].string = '';
            this.purpleTierStates[index].string = '';
            this.purpleTierCounts[index].string = '';
            this.purpleTierFills[index].width = 0;
            this.goldTierLabels[index].string = '';
            this.goldTierStates[index].string = '';
            this.goldTierCounts[index].string = '';
            this.goldTierFills[index].width = 0;
        }
    }

    protected onOpen(view?: ICardQualityBonusView): void {
        this.render(view ?? null);
    }

    private render(view: ICardQualityBonusView | null): void {
        const purple = view?.groups.find((group) => group.rarity === ZCCardRarity.Purple) ?? null;
        const gold = view?.groups.find((group) => group.rarity === ZCCardRarity.Gold) ?? null;
        this.renderGroup(this.purpleCard, this.purpleTitleLabel, this.purpleCountLabel,
            this.purpleTierLabels, this.purpleTierStates, this.purpleTierCounts, this.purpleTierFills, purple);
        this.renderGroup(this.goldCard, this.goldTitleLabel, this.goldCountLabel,
            this.goldTierLabels, this.goldTierStates, this.goldTierCounts, this.goldTierFills, gold);
    }

    private renderGroup(
        card: Node,
        titleLabel: Label,
        countLabel: Label,
        tierLabels: readonly Label[],
        tierStates: readonly Label[],
        tierCounts: readonly Label[],
        tierFills: readonly UITransform[],
        group: ICardQualityBonusGroupView | null,
    ): void {
        card.active = Boolean(group);
        if (!group) return;
        titleLabel.string = group.title;
        countLabel.string = `${CARD_LINEUP_TEXTS.qualityBonusDeployed} ${group.count}${CARD_LINEUP_TEXTS.qualityBonusDeployedUnit}`;
        for (let index = 0; index < TIER_ROWS; index += 1) {
            const tier = group.tiers[index];
            const label = tierLabels[index];
            const state = tierStates[index];
            const count = tierCounts[index];
            const fill = tierFills[index];
            label.node.active = Boolean(tier);
            state.node.active = Boolean(tier);
            count.node.active = Boolean(tier);
            fill.node.active = Boolean(tier);
            if (!tier) {
                label.string = '';
                state.string = '';
                count.string = '';
                fill.width = 0;
                continue;
            }
            label.string = tier.text;
            state.string = tier.reached ? CARD_LINEUP_TEXTS.qualityBonusTierOn : CARD_LINEUP_TEXTS.qualityBonusTierOff;
            state.color = tier.reached ? CARD_THEME_COLORS.qualityTierActive : CARD_THEME_COLORS.qualityTierIdle;
            count.string = `${tier.progressCurrent}${CARD_LINEUP_TEXTS.progressSeparator}${tier.requireCount}`;
            fill.node.active = tier.progress > 0;
            fill.width = TIER_PROGRESS_WIDTH * tier.progress;
        }
    }
}