/**
 * 卡牌阵容和布阵面板之间的事件契约，只放事件名和 payload。
 * 保存结果走事件而不是回调，面板开着时也能立刻刷新；本文件不 import cc。
 */
import type { CardLineupData } from './CardRepository';
import type { ZCCardFragmentProgress, ZCDeckCard } from './CardLineupTypes';

/** 本链条对外派发的事件名。 */
export enum CardLineupEvent {
    DeckSaved = 'card-lineup-deck-saved',
    HeroUpgraded = 'card-lineup-hero-upgraded',
    SkillStep = 'card-skill-step',
}

export type CardLineupEventName = CardLineupEvent;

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

/** 技能行按钮：direction = -1 本地回看一档，+1 发技能升级请求。 */
export interface ISkillStepPayload {
    readonly skillId: number;
    readonly direction: 1 | -1;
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
    Failed = 'failed',
}

export type CardLineupOutputEvent =
    | { readonly kind: CardLineupOutput.OpenEditor }
    | { readonly kind: CardLineupOutput.OpenUpgrade; readonly card: ZCDeckCard; readonly level: number }
    | { readonly kind: CardLineupOutput.Failed; readonly error: unknown };

/** 编辑与升级只报意图，数据更新由控制器发布。 */
export enum CardLineupIntent {
    Edit = 'edit',
    Upgrade = 'upgrade',
    Refresh = 'refresh',
}

export interface ICardLineupIntent {
    readonly kind: CardLineupIntent;
    readonly card?: ZCDeckCard;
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
