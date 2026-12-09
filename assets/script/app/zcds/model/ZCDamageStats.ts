import type { ZCCardRarity } from './ZCCombatCatalog';
import { ZC_OWNER_ORDER, ZCOwner } from './ZCMapConfig';
import type { RankSeatProfiles } from './ZCRankBoard';

/** 战斗统计面板支持的统计维度：造成伤害与承受伤害。 */
export enum ZCDamageStatsMetric {
    Damage = 'damage',
    Taken = 'taken',
}

/**
 * 战斗统计的一行（= 一张卡在某一席位的合并数据）。同一张卡的多只兵合并成一行（与 damageCards 同口径）；
 * 不同席位即使抽到同一张卡也各占一行，避免敌我混在一起。
 */
export interface IZCDamageStatsUnit {
    readonly owner: ZCOwner;
    readonly unitId: string;
    readonly cardId: string;
    readonly name: string;
    /** 卡表 `headIcon`（icon.json 的图标名；空 = 无头像）。*/
    readonly iconKey: string;
    /** 卡牌品级：头像底框按品级换色（金 / 紫 / 绿 / 蓝），取席位卡池的 `rarity`。*/
    readonly rarity: ZCCardRarity;
    readonly damage: number;
    readonly damageTaken: number;
    /**
     * 卡牌在对应席位卡组中的排列下标（从 0 开始），负数表示非阵容单位（如波次怪、中立野怪）。
     * 用于战斗尚无数据产生时保持按阵容默认顺序展示。
     */
    readonly deckOrder?: number;
}

/** 统计弹窗左右两列展示数据及各自全队累计分母。 */
export interface IZCDamageStatsColumns {
    readonly own: readonly IZCDamageStatsUnit[];
    readonly enemy: readonly IZCDamageStatsUnit[];
    /** 我方列合计：进度条分母 = 我方全队总伤害（或总承伤）。*/
    readonly totalOwn: number;
    /** 敌方列合计：只算当前选中的那一方，切头像时跟着换。*/
    readonly totalEnemy: number;
}

/**
 * 统计弹窗的席位上下文配置，包含敌方头像栏与默认选中席位；缺省时隐藏头像栏并合并展示全部敌方单位。
 */
export interface IZCDamageStatsSeats {
    /** 本局参赛席位（`ZCGameModel.owners`，含玩家自己那一席）。*/
    readonly owners: readonly ZCOwner[];
    readonly profiles: RankSeatProfiles;
    /**
     * 敌方玩家的展示顺序（结算期才有，见 {@link buildEnemySeatOrder}）。
     * 缺省 = 按席位固定序；头像栏从左到右与默认选中都跟它走。
     */
    readonly enemyOrder?: readonly ZCOwner[];
}

/** 进度条首位可见下限：真实占比更小时仍留一条细线，避免「有伤害但看起来是空条」。*/
const ZC_DAMAGE_STATS_MIN_BAR_RATIO = 0.02;

/**
 * 计算单张卡进度条占比，取本行数值占所在列全队合计的比例。
 * 正数值占比过小时抬升至 ZC_DAMAGE_STATS_MIN_BAR_RATIO 以保持可见，合计为 0 时返回 0。
 */
export function damageStatsBarRatio(value: number, total: number): number {
    const sum = normalize(total);
    const current = normalize(value);
    if (sum <= 0 || current <= 0) return 0;
    return Math.min(1, Math.max(ZC_DAMAGE_STATS_MIN_BAR_RATIO, current / sum));
}

/** 当前页签的数值（已做非负整数收敛）。*/
export function damageValueOf(unit: IZCDamageStatsUnit, metric: ZCDamageStatsMetric): number {
    return normalize(metric === ZCDamageStatsMetric.Damage ? unit.damage : unit.damageTaken);
}

/** 该行是否来自阵容（有卡组下标）。*/
export function isDeckStatsUnit(unit: IZCDamageStatsUnit): boolean {
    return deckOrderOf(unit) >= 0;
}

/**
 * 统计行排序规则：当前统计值降序、阵容顺序升序、席位顺序、卡牌编号升序。
 * 开局全员数值为 0 时自然按阵容先后稳定排列；产生伤害后自动按高数值上浮，同值行保持阵容与编号顺序稳定，防止列表刷新闪烁。
 */
export function compareDamageStatsRows(
    metric: ZCDamageStatsMetric,
): (a: IZCDamageStatsUnit, b: IZCDamageStatsUnit) => number {
    return (a, b) => {
        const value = damageValueOf(b, metric) - damageValueOf(a, metric);
        if (value !== 0) return value;
        const deck = deckRankOf(a) - deckRankOf(b);
        if (deck !== 0) return deck;
        const seat = seatRankOf(a.owner) - seatRankOf(b.owner);
        if (seat !== 0) return seat;
        return a.cardId < b.cardId ? -1 : a.cardId > b.cardId ? 1 : 0;
    };
}

/**
 * 按维度拆分我方与敌方统计行并排序。阵容内卡牌即使无数值也始终展示；阵容外单位只在当前维度有数据时收录。
 * enemyOwner 传 null 时合并统计全部非玩家席位。
 */
export function buildDamageStatsColumns(
    units: readonly IZCDamageStatsUnit[],
    metric: ZCDamageStatsMetric,
    enemyOwner: ZCOwner | null = null,
): IZCDamageStatsColumns {
    const own: IZCDamageStatsUnit[] = [];
    const enemy: IZCDamageStatsUnit[] = [];
    let totalOwn = 0;
    let totalEnemy = 0;
    for (const unit of units) {
        const value = damageValueOf(unit, metric);
        if (value <= 0 && !isDeckStatsUnit(unit)) continue;
        if (unit.owner === ZCOwner.Player) {
            own.push(unit);
            totalOwn += value;
        } else if (!enemyOwner || unit.owner === enemyOwner) {
            enemy.push(unit);
            totalEnemy += value;
        }
    }
    const compare = compareDamageStatsRows(metric);
    own.sort(compare);
    enemy.sort(compare);
    return { own, enemy, totalOwn, totalEnemy };
}

/**
 * 敌方玩家的展示顺序：**结算名次升序**（领地多的在前）→ 名次并列时按死亡先后（先被拆光的在前）
 * → 席位序收口。
 *
 * 名次表里没有这个席位（比赛中 / 2 人局没排榜）时给它 `MAX_SAFE_INTEGER`，排在有名次的之后，
 * 彼此之间仍按死亡先后。各席位都只在 order 里出现一次。
 */
export function buildEnemySeatOrder(
    enemies: readonly ZCOwner[],
    ranks: ReadonlyMap<ZCOwner, number>,
    defeatOrder: readonly ZCOwner[] = [],
): ZCOwner[] {
    const rankOf = (owner: ZCOwner): number => {
        const rank = ranks.get(owner);
        return rank !== undefined && Number.isFinite(rank) && rank > 0 ? Math.floor(rank) : Number.MAX_SAFE_INTEGER;
    };
    const deathOf = (owner: ZCOwner): number => {
        const index = defeatOrder.indexOf(owner);
        return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    return enemies.slice().sort((a, b) =>
        rankOf(a) - rankOf(b) || deathOf(a) - deathOf(b) || seatRankOf(a) - seatRankOf(b));
}

/**
 * 本局敌方席位。头像栏顺序与默认选中都走这里：
 * owners 是权威来源（某方还没打出伤害也要列出、能切过去）；缺省退回 units 里出现过的非玩家席位。
 * 传 `order`（见 {@link buildEnemySeatOrder}）时按它排，order 里没有的席位追加到末尾。
 */
export function enemyOwnersOf(
    units: readonly IZCDamageStatsUnit[],
    owners?: readonly ZCOwner[],
    order?: readonly ZCOwner[],
): ZCOwner[] {
    const source = owners && owners.length ? owners : units.map(unit => unit.owner);
    const result: ZCOwner[] = [];
    for (const owner of source) {
        if (owner === ZCOwner.Player || result.indexOf(owner) >= 0) continue;
        result.push(owner);
    }
    if (order && order.length) {
        const positions = new Map<ZCOwner, number>();
        order.forEach((owner, index) => {
            if (!positions.has(owner)) positions.set(owner, index);
        });
        const tail = order.length;
        result.sort((a, b) =>
            (positions.get(a) ?? tail) - (positions.get(b) ?? tail) || seatRankOf(a) - seatRankOf(b));
        return result;
    }
    result.sort((a, b) => seatRankOf(a) - seatRankOf(b));
    return result;
}

/** 返回展示顺序最靠前的敌方作为默认选中席位，无敌方时返回 null。 */
export function defaultEnemyOwner(
    units: readonly IZCDamageStatsUnit[],
    owners?: readonly ZCOwner[],
    order?: readonly ZCOwner[],
): ZCOwner | null {
    return enemyOwnersOf(units, owners, order)[0] ?? null;
}

function deckOrderOf(unit: IZCDamageStatsUnit): number {
    const order = Number(unit.deckOrder);
    return Number.isFinite(order) ? Math.floor(order) : -1;
}

/** 阵容序的比较键：不在阵容里的行排到所有阵容卡之后。*/
function deckRankOf(unit: IZCDamageStatsUnit): number {
    const order = deckOrderOf(unit);
    return order < 0 ? Number.MAX_SAFE_INTEGER : order;
}

/** 获取席位固定排序权重，未知席位排在末尾。 */
function seatRankOf(owner: ZCOwner): number {
    const index = ZC_OWNER_ORDER.indexOf(owner);
    return index < 0 ? ZC_OWNER_ORDER.length : index;
}

function normalize(value: number): number {
    return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}
