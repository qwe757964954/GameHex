/**
 * 卡牌阵容和布阵面板之间的事件契约，只放事件名和 payload。
 * 保存结果走事件而不是回调，面板开着时也能立刻刷新；本文件不 import cc。
 */
import type { CardLineupData } from './CardRepository';
import type { ICardArtConfig } from './CardArtConfig';
import type { ICardQualityBonusView } from './LineupQualityBonus';
import type { ZCCardFragmentProgress, ZCCardTally, ZCCardTallyKind, ZCDeckCard } from './CardLineupTypes';

/** 本链条对外派发的事件名。 */
export enum CardLineupEvent {
    DeckSaved = 'card-lineup-deck-saved',
    HeroUpgraded = 'card-lineup-hero-upgraded',
    LineupPowerChanged = 'card-lineup-power-changed',
    SkillStep = 'card-skill-step',
}
/** 出战阵型变更的业务数据。 */
export interface ICardDeckSavedPayload {
    /** 被保存或切换选中的阵型编号。 */
    readonly formationId: number;
    /** 该阵型当前的英雄列表；保存用服务端确认值，切页签用本地草稿。 */
    readonly heroIds: readonly number[];
}

/** 升级成功的业务数据。 */
export interface IHeroUpgradedPayload {
    /** 英雄编号，与 pvpCard.id 同一套。 */
    readonly heroId: number;
    /** 服务端确认后的新等级。 */
    readonly level: number;
}

/** 阵容战力重算后的真值变化；`from` 为上一次落定值，首次计算为 null。 */
export interface ILineupPowerChangedPayload {
    readonly from: number | null;
    readonly to: number;
}
/** 本链条对外的 UI 事件名。 */
export enum CardLineupUiEvent {
    Intent = 'card-lineup:intent',
    Render = 'card-lineup:render',
    Output = 'card-lineup:output',
}

/** 卡牌阵容输出的种类。 */
export enum CardLineupOutput {
    OpenEditor = 'openEditor',
    OpenUpgrade = 'openUpgrade',
    OpenBond = 'openBond',
    OpenQualityBonus = 'openQualityBonus',
    Failed = 'failed',
}

export type CardLineupOutputEvent =
    | { readonly kind: CardLineupOutput.OpenEditor }
    | { readonly kind: CardLineupOutput.OpenUpgrade; readonly card: ZCDeckCard; readonly level: number }
    | { readonly kind: CardLineupOutput.OpenBond; readonly detail: ICardBondDetail }
    | { readonly kind: CardLineupOutput.OpenQualityBonus; readonly view: ICardQualityBonusView }
    | { readonly kind: CardLineupOutput.Failed; readonly error: unknown };

/** 编辑、升级、羁绊详情只报意图，数据更新由控制器发布。 */
export enum CardLineupIntent {
    Edit = 'edit',
    Upgrade = 'upgrade',
    Refresh = 'refresh',
    OpenBond = 'openBond',
    OpenQualityBonus = 'openQualityBonus',
}

export interface ICardLineupIntent {
    readonly kind: CardLineupIntent;
    readonly card?: ZCDeckCard;
    /** 羁绊详情：`class` = 职业维度、`camp` = 阵营维度。 */
    readonly tally?: ZCCardTally;
}

//#region 羁绊详情（面板）
/** 一档：门槛 + 文案 + 是否已达成（已达成亮色，未达成灰）。 */
export interface ICardBondTierView {
    readonly threshold: number;
    readonly text: string;
    readonly reached: boolean;
}

/** 面板下方小卡的展示数据。 */
export interface ICardBondCardView {
    readonly card: ZCDeckCard;
    readonly level: number;
    readonly progress?: ZCCardFragmentProgress;
    readonly onField: boolean;
}

/** 羁绊面板的全部展示数据，由控制器组装后随 Output 下发。 */
export interface ICardBondDetail {
    readonly kind: ZCCardTallyKind;
    readonly key: string;
    readonly name: string;
    /** 暴击伤害条之外的计数口径：已上阵数 / 该标签全部卡数。 */
    readonly deployed: number;
    readonly total: number;
    readonly tiers: readonly ICardBondTierView[];
    readonly cards: readonly ICardBondCardView[];
    /** 卡图配色矩阵（页面已加载过，面板直接复用它补图）。 */
    readonly art: ICardArtConfig;
}

export interface ICardLineupRender {
    readonly data: Pick<CardLineupData, 'art' | 'deck' | 'heroLevels' | 'heroListKnown' | 'power' | 'bonuses' | 'critDamageBonus'>;
    /** 快照或目录尚未就绪时为 null，保留当前卡库。 */
    readonly pool: ICardLineupPool | null;
}

export interface ICardLineupPool {
    readonly cards: readonly ZCDeckCard[];
    readonly fragments: ReadonlyMap<string, ZCCardFragmentProgress>;
    readonly deployedIds: ReadonlySet<string>;
}
