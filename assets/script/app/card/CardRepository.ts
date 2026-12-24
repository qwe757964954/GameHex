import { RefUtil } from '../../framework/ref/RefUtil';
import { type IResPropertyRow, ResBarCell, resBarCellOfRefId, resBarIconSpritePath } from '../common/ResTypes';
import { RequestPvpHeroUpLevel, RequestPvpHeroUpSkill } from '../generated/requestMsg/RequestPvpMsg';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import { itemDetailRepository } from '../itemdetail/ItemDetailRepository';
import type { PostLoginIdentity } from '../loading/PostLoginContract';
import { readRoleRow } from '../main/MainRoleRow';
import { GameNet } from '../net/GameNet';
import { NetRequestStatus, toCount } from '../net/RequestGuard';
import { loadEquipAttack, loadEquipPower } from '../role/RoleEquipPower';
import { getPlayerDeck, setCardRarityMeta } from '../zcds/model/ZCCombatCatalog';
import { type ICardArtConfig, CARD_ART_TABLES, parseCardArtConfig } from './CardArtConfig';
import { type ICardDetailArt, cardArtProvider } from './CardArtProvider';
import { type ZCCritDamageGainTable, buildCritDamageGainTable, critDamageGainAt } from './CardDetailCritDamage';
import type { CardDetailPresentation } from './CardDetailPresenter';
import {
    buildDetailChain,
    buildDetailMilestones,
    buildDetailStats,
    detailBaseOfRow,
    parseGrowthRows,
} from './CardDetailPresenter';
import { resolveCardLevelAttrs, resolveCardLevelAttrsPair } from './CardLevelAttr';
import {
    currentDeckBonuses,
    ensureLineupDecks,
    loadArmySkillLevelUpRows,
    loadCardLevelUpRows,
    loadMineLevelUpRows,
    loadPvpCardRawRow,
    loadPvpCardRawRows,
    loadPvpCatalogCards,
    loadPvpHeroCards,
    loadPvpHeroLevelCaps,
    loadPvpUnitGrowthRows,
} from './CardLineupDecks';
import { type ICardPowerInput, type ZCEquipExtraAttrs, cardAttackOf, formatPowerText, lineupPowerTotal } from './CardLineupPower';
import { autoDeployCardScore } from './LineupAutoDeploy';
import { type ZCDeckBonuses, type ZCDeckCard, deployableLineupCards, lineupCritDamageBonus, ZCCardType } from './CardLineupTypes';
import type { ZCMineLevelUpTable } from './CardMineUpgrade';
import {
    buildMineCardLevelUpTable,
    buildMineLevelUpTable,
    MINE_MIN_LEVEL,
    mineUpgradeRewardText,
    normalizeMineLevel,
} from './CardMineUpgrade';
import type { ICardMaterialIcon, ICardSkillCost } from './CardPresentations';
import { type ZCArmySkillTable, buildArmySkillTable } from './CardSkillList';
import { type ZCCardLevelUpTable, type ZCItemCounter, type ZCUpgradeStatus, buildCardLevelUpTable, evaluateUpgrade } from './CardUpgradeCost';
import { type FormationSaveResultEvent, type ZCFormation, fetchFormations, FORMATION_PREFETCH_FRESH_MS, getCachedFormations, resetFormationSession, saveFormation, selectFormation } from './FormationService';
import { createItemCounter } from './ItemBag';
import { resolveSelectedDeck } from './LineupPresets';
import { type LineupSnapshot, readLineupSnapshot, saveLineupSnapshotPower, writeLineupSnapshot } from './LineupSnapshot';
import { type PvpHeroInfo, type PvpHeroService, type PvpHeroSkillLevel, normalizePvpHeroInfos } from './PvpHeroService';

import { ICON_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import { type UpgradeHeroResultEvent, type UpgradeHeroSkillResultEvent, UpgradeHeroResult, UpgradeHeroSkillResult } from './CardUpgradeResults';
export interface CardLineupData {
    /** 当前阵容战力 = 上阵卡攻击力合计 + 角色装备攻击力；快照或权威数据未就绪时不提供。 */
    readonly power?: number;
    readonly art: ICardArtConfig;
    readonly deck: readonly ZCDeckCard[];
    readonly catalog: readonly ZCDeckCard[];
    readonly heroLevels: ReadonlyMap<string, number>;
    readonly heroLevelCaps: ReadonlyMap<string, number>;
    readonly heroListKnown: boolean;
    /** 服务端阵型这次是否拿到；false 时 deck 为空，上阵区留空等数据。 */
    readonly formationsKnown: boolean;
    readonly bonuses: ZCDeckBonuses;
    /** 上阵卡按等级累计的全队暴击伤害加成（百分点）；快照命中缓存时也会带上，未就绪则留空。 */
    readonly critDamageBonus?: number;
}

export type CardDetailNavigationData = Pick<CardLineupData, 'catalog' | 'heroLevels' | 'heroListKnown'>;

export interface LineupBoardData {
    readonly art: ICardArtConfig;
    readonly deck: readonly ZCDeckCard[];
    readonly pool: readonly ZCDeckCard[];
    readonly heroLevels: ReadonlyMap<string, number>;
    readonly heroLevelCaps: ReadonlyMap<string, number>;
    /**
     * 后端阵型。null 表示没有可用数据（未连接或请求失败），空数组表示服务端确认没有阵型。
     */
    readonly formations: readonly ZCFormation[] | null;
    /** 一键上阵评分：卡 id → 当前等级生命值×1 + 攻击力×2。 */
    readonly autoDeployScores?: ReadonlyMap<string, number>;
}

/** 技能面板一次取数要的东西：卡表里的技能顺序 + 技能表 + 该英雄的技能等级。 */
export interface CardSkillListData {
    readonly skillDetails?: ReadonlyMap<number, { readonly kind: string; readonly cooldown: number }>;
    readonly costItems?: ReadonlyMap<number, Omit<ICardSkillCost, 'need'>>;
    /** 卡牌配置里的技能 id 顺序（`pvpCard.skillList`）；没配置时为空。 */
    readonly skillIds: readonly number[];
    /** `armySkillLevelUp` 聚合后的技能表。 */
    readonly table: ZCArmySkillTable;
    /** 该英雄的技能等级（后端 `CmdPvpHeroInfo.skills`）；没有后端数据时为空。 */
    readonly levels: readonly PvpHeroSkillLevel[];
    /** 该英雄的等级（用于判「下一档解锁没有」）。 */
    readonly heroLevel: number;
}

export { UpgradeHeroResult, UpgradeHeroSkillResult } from './CardUpgradeResults';
export type { UpgradeHeroResultEvent, UpgradeHeroSkillResultEvent } from './CardUpgradeResults';

/** 页面 Presenter 依赖的统一数据端口；测试可以注入内存实现。 */
export interface ICardRepository {
    loadArtConfig(): Promise<ICardArtConfig>;
    loadDetailArt(card: ZCDeckCard | null): Promise<ICardDetailArt>;
    /** 按优先级取首个加载成功的物品图标；无可用图标时返回 null。 */
    loadMaterialIcon(itemIds: readonly string[]): Promise<ICardMaterialIcon | null>;
    loadLineup(autoLoadDecks: boolean, refreshFormations?: boolean, fallbackLevel?: number): Promise<CardLineupData>;
    /** 首帧用的本地阵容快照；命中才返回值，否则返回 null。 */
    loadLineupSnapshot(): CardLineupData | null;
    loadBoard(autoLoadDecks: boolean): Promise<LineupBoardData>;
    /** 详情切卡使用完整卡库；首帧阵容快照不包含卡库。 */
    loadDetailNavigation(): Promise<CardDetailNavigationData>;
    loadUpgradeStatus(cardId: string, level: number): Promise<ZCUpgradeStatus>;
    /** 详情页取数（六维属性 + 技能链 + 里程碑）；失败由调用方按 `null` 降级。英雄等级内部取后端缓存。 */
    loadCardDetail(cardId: string, level: number): Promise<CardDetailPresentation>;
    /**
     * 阵容战力，本地算，不发协议。返回 0 表示阵容未就绪或全是建筑卡。
     */
    loadLineupPower(lineup?: Pick<CardLineupData, 'deck' | 'heroLevels'>): Promise<number>;
    /** 同步获取当前已缓存的阵容战力（优先内存会话缓存，缺失时回退本地快照）。 */
    getCachedLineupPower?(): number | null;
    /**
     * 强制重算一次阵容战力并返回（养成 / 升级 / 换阵成功后由战力横幅调）。
     *
     * 与 `loadLineupPower()` 的差别只有一条：**不吃 `cachedPower` 短路**。
     * 数据走已缓存的英雄列表与阵型（不发协议），算完照常写回缓存与快照。
     */
    refreshLineupPower?(): Promise<number>;
    upgradeHero(heroId: number, caller?: object): Promise<UpgradeHeroResultEvent>;
    upgradeHeroSkill(heroId: number, skillId: number, caller?: object): Promise<UpgradeHeroSkillResultEvent>;
    /** 技能面板取数（卡表技能顺序 + `armySkillLevelUp` + 该英雄技能等级）。 */
    loadSkillList(heroId: number): Promise<CardSkillListData>;
    applyHeroLevel(heroId: number, level: number): void;
    /** 覆盖保存一个阵型；结果里带回服务端确认后的阵型。 */
    saveFormation(formationId: number, heroIds: readonly number[], caller?: object): Promise<FormationSaveResultEvent>;
    /**
     * 把服务端的「出战阵型」指向某一条（`CmdFormationSelectReqMsg`），不动卡组。
     *
     * 布阵页切页签时用：页签切换本身就是「这条阵型出战」的意思，
     * 卡组内容有没有改是另一件事（那才走 `saveFormation`）。
     */
    selectFormation(formationId: number, caller?: object): Promise<boolean>;
}

/** 生产环境 Repository：统一封装 Ref 表、后端英雄列表、背包与升级请求。 */
export class RuntimeCardRepository implements ICardRepository {
    private heroes: PvpHeroService | null = null;
    private snapshotOwner: PostLoginIdentity | null = null;
    private cachedPower: number | null = null;

    /** 登录组合层绑定新会话；返回登录和应用销毁时传 null。 */
    bindHeroSession(heroes: PvpHeroService | null, owner: PostLoginIdentity | null = null): void {
        this.cachedPower = null;
        if (this.heroes === heroes) return;
        const previous = this.heroes;
        this.heroes = heroes;
        this.snapshotOwner = heroes ? owner : null;
        previous?.dispose();
        if (typeof resetFormationSession === 'function') {
            resetFormationSession();
        }
    }

    /** 同步获取当前已缓存的阵容战力（优先内存会话缓存，缺失时回退本地快照）。 */
    getCachedLineupPower(): number | null {
        if (this.cachedPower !== null && this.cachedPower > 0) {
            return this.cachedPower;
        }
        const snapshot = this.getCachedLineupSnapshot();
        if (snapshot && typeof snapshot.power === 'number' && snapshot.power > 0) {
            return snapshot.power;
        }
        return null;
    }

    getCachedLineupSnapshot(): LineupSnapshot | null {
        const owner = this.snapshotOwner;
        return owner ? readLineupSnapshot(owner) : null;
    }

    prefetchHeroInfos(): void {
        if (this.heroes && this.heroes.getCachedPvpHeroInfos() === null) {
            void this.heroes.fetchPvpHeroInfos();
        }
    }

    // 只缓存与账号无关的不可变配置，随应用中的 Repository 实例存活。
    private artConfig: ICardArtConfig | null = null;
    private artTask: Promise<ICardArtConfig> | null = null;

    loadArtConfig(): Promise<ICardArtConfig> {
        if (this.artConfig) return Promise.resolve(this.artConfig);
        if (!this.artTask) {
            this.artTask = Promise.all([
                RefUtil.instance.getRefAllAsync(CARD_ART_TABLES.rarity),
                RefUtil.instance.getRefAllAsync(CARD_ART_TABLES.cardClass),
                RefUtil.instance.getRefAllAsync(CARD_ART_TABLES.camp),
                RefUtil.instance.getRefAllAsync(ICON_TABLE),
            ]).then(([rarity, cardClass, camp, icons]) => {
                const art = parseCardArtConfig({
                    rarity: rarity ?? [],
                    cardClass: cardClass ?? [],
                    camp: camp ?? [],
                }, icons ?? []);
                this.artConfig = art;
                setCardRarityMeta(art.lineup.rarities);
                return art;
            }).finally(() => { this.artTask = null; });
        }
        return this.artTask;
    }

    async loadDetailArt(card: ZCDeckCard | null): Promise<ICardDetailArt> {
        return cardArtProvider.loadDetail(card, await this.loadArtConfig());
    }

    async loadMaterialIcon(itemIds: readonly string[]): Promise<ICardMaterialIcon | null> {
        // 材料可能是背包道具（卡牌碎片），也可能是货币（金矿升级要金币）——
        // 与技能材料同一条口径：roleProperty 优先，item 兜底（见 loadSkillList）。
        const properties = await RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE);
        for (const itemId of itemIds) {
            if (!itemId) continue;
            try {
                const currency = resBarCellOfRefId(Number(itemId), properties);
                if (currency.kind === ResBarCell.RoleProperty) {
                    const path = resBarIconSpritePath(currency);
                    const frame = path ? await loadItemIconArt(path) : null;
                    if (frame) return { itemId, frame };
                    continue;
                }
                const item = await itemDetailRepository.loadItemRow(Number(itemId));
                if (!item?.icon) continue;
                const frame = await loadItemIconArt(item.icon);
                if (frame) return { itemId, frame };
            } catch (error) {
                console.warn('[CardRepository] 材料图标加载失败', itemId, error);
            }
        }
        return null;
    }
    /**
     * cardLevelUp 建表结果。卡库一次要 36 张卡的进度，复用一张表避免重复解析全表。
     * 按 rows 引用判命中；RefUtil 返回同一份冻结数组，引用变了就重建。
     */
    private levelUpTable: { readonly rows: readonly unknown[]; readonly table: ZCCardLevelUpTable } | null = null;

    /**
     * pvpSkillPlan 的全队暴击伤害建表结果，与 levelUpTable 同样按 rows 引用缓存。
     */
    private critGainTable: { readonly rows: readonly unknown[]; readonly table: ZCCritDamageGainTable } | null = null;

    /** mineLevelUp 建表结果（金矿不在 cardLevelUp 里，单独一张表）。 */
    private mineTable: { readonly rows: readonly IRefmineLevelUp[]; readonly table: ZCMineLevelUpTable } | null = null;
    private mineUpgradeTable: { readonly rows: readonly IRefmineLevelUp[]; readonly table: ZCCardLevelUpTable } | null = null;

    /**
     * 卡牌阵容页取数：优先用服务端选中阵型的 heroIds；拿不到阵型数据时退回本地卡表，
     * 阵型为空数组则保持空阵容。catalog 用全表，阵型里的英雄可能不在本地八卡中。
     */
    async loadLineup(autoLoadDecks: boolean, refreshFormations = true, fallbackLevel = 0): Promise<CardLineupData> {
        const heroes = this.heroes;
        // 缓存命中就不再拉英雄列表；升级成功时 applyPvpHeroLevel 已经写回新等级。
        const cached = heroes?.getCachedPvpHeroInfos() ?? null;
        const [tableDeck, heroInfos, heroLevelCaps, catalogCards, mineRows, formations, art, plans] = await Promise.all([
            autoLoadDecks ? ensureLineupDecks() : Promise.resolve(getPlayerDeck()),
            cached === null ? (heroes?.fetchPvpHeroInfos() ?? Promise.resolve(null)) : Promise.resolve(cached),
            loadPvpHeroLevelCaps(),
            loadPvpCatalogCards(),
            loadMineLevelUpRows(),
            // maxAgeMs：切 tab 时 prefetchHero 已经预取过一次，几百毫秒内的结果直接复用。
            refreshFormations
                ? fetchFormations({ label: '阵容页首屏阵型', maxAgeMs: FORMATION_PREFETCH_FRESH_MS })
                : Promise.resolve(getCachedFormations()),
            this.loadArtConfig(),
            RefUtil.instance.getRefAllAsync('pvpSkillPlan'),
        ]);
        if (this.heroes !== heroes) throw new Error('卡牌会话已结束');
        const mine = this.mineTableOf(mineRows);
        const catalog = this.catalogOf(catalogCards);
        const heroLevels = this.levels(heroInfos, mine);
        const selectedDeck = resolveSelectedDeck({ deck: tableDeck, pool: catalog, formations });
        const deck = formations === null ? [] : (selectedDeck ?? tableDeck);
        const power = formations !== null && heroInfos !== null ? await this.loadLineupPower({ deck, heroLevels }) : undefined;
        // 只给服务端确认过的选中阵型写快照，本地默认八卡不能当玩家阵容持久化。
        if (this.heroes !== heroes) throw new Error('卡牌会话已结束');
        const owner = this.snapshotOwner;
        if (selectedDeck && owner) {
            writeLineupSnapshot(owner, selectedDeck, heroLevels, Date.now(), undefined, power);
        }
        this.cachedPower = power !== undefined && power > 0 ? power : null;
        const heroListKnown = heroInfos !== null;
        const critDamageBonus = lineupCritDamageBonus(
            deck, heroLevels, heroListKnown, fallbackLevel, this.critGainTableOf(plans ?? []),
        );
        return {
            art,
            deck,
            catalog,
            heroLevels,
            heroLevelCaps,
            heroListKnown,
            formationsKnown: formations !== null,
            power,
            bonuses: currentDeckBonuses(deck),
            critDamageBonus,
        };
    }

    /**
     * 首帧快照只包含上阵八卡与等级，卡库留空。
     * 卡库要加载 36 张卡面和升级进度，跟着快照抢首帧既慢也没必要。
     */
    loadLineupSnapshot(): CardLineupData | null {
        const art = this.artConfig;
        if (!art) return null;
        const snapshot = this.getCachedLineupSnapshot();
        if (!snapshot || snapshot.cards.length === 0) return null;
        const heroLevels = new Map<string, number>();
        for (const [key, value] of Object.entries(snapshot.levels)) heroLevels.set(key, value);
        if (typeof snapshot.power === 'number' && snapshot.power > 0 && this.cachedPower === null) {
            this.cachedPower = snapshot.power;
        }
        // 配置已就绪时首帧就能给出暴击伤害合计；没就绪就留空，等 loadLineup 的权威数据。
        // 必须走 tryGetRefAll：pvpSkillPlan 不在 refSmallAll 里，首帧正常未加载，getRefAll 会当成配置错误打日志。
        const plans = RefUtil.instance.tryGetRefAll('pvpSkillPlan');
        return {
            art,
            deck: snapshot.cards,
            catalog: [],
            heroLevels,
            heroLevelCaps: new Map(),
            // 快照来自服务端确认过的数据，未出现在 levels 里的等级按 0 处理。
            heroListKnown: true,
            formationsKnown: true,
            power: snapshot.power,
            bonuses: currentDeckBonuses(snapshot.cards),
            critDamageBonus: plans
                ? lineupCritDamageBonus(snapshot.cards, heroLevels, true, 0, this.critGainTableOf(plans))
                : undefined,
        };
    }

    /**
     * 详情页左右切卡的目录与卡库同源：主城这类场地建筑已摘掉，金矿走独立入口也不进列表，
     * 所以切卡时不会再翻到它（金矿自己的详情仍可从独立入口打开）。
     */
    async loadDetailNavigation(): Promise<CardDetailNavigationData> {
        const [cards, mineRows] = await Promise.all([loadPvpCatalogCards(), loadMineLevelUpRows()]);
        const mine = this.mineTableOf(mineRows);
        const infos = this.heroes?.getCachedPvpHeroInfos() ?? null;
        return {
            catalog: this.catalogOf(cards),
            heroLevels: this.levels(infos, mine),
            heroListKnown: infos !== null,
        };
    }

    async loadBoard(autoLoadDecks: boolean): Promise<LineupBoardData> {
        const heroes = this.heroes;
        const cached = heroes?.getCachedPvpHeroInfos() ?? null;
        const [tableDeck, heroInfos, heroLevelCaps, mineRows, formations, art, rawCardRows, growthRaw, levelUpRaw] = await Promise.all([
            autoLoadDecks ? ensureLineupDecks() : Promise.resolve(getPlayerDeck()),
            cached === null ? (heroes?.fetchPvpHeroInfos() ?? Promise.resolve(null)) : Promise.resolve(cached),
            loadPvpHeroLevelCaps(),
            loadMineLevelUpRows(),
            fetchFormations(),
            this.loadArtConfig(),
            loadPvpCardRawRows(),
            loadPvpUnitGrowthRows(),
            loadCardLevelUpRows(),
        ]);
        if (this.heroes !== heroes) throw new Error('卡牌会话已结束');
        //  金矿是编队外自动入场的系统卡，不占 8 个上阵位：种子卡组（离线时也当卡池用）
        //  先按上阵口径摘掉，后端阵型里残留的金矿 id 会在 `buildPresetDecks` 里被跳过。
        const deck = deployableLineupCards(tableDeck);
        const pool = heroInfos === null ? deck : await loadPvpHeroCards(heroInfos);
        // 卡池为空时日志要能区分「后端列表不可用」和「有英雄但 pvpCard 对不上」。
        if (pool.length === 0) {
            console.warn(
                '[CardRepository] 布阵卡池为空：'
                + (heroInfos === null
                    ? `后端英雄列表不可用（未连接/请求失败），回落到本地卡组也是空的（pvpCard 没读到「玩家默认」？），deck=${deck.length}`
                    : `后端给了 ${heroInfos.length} 个英雄，但没一个能在 pvpCard 里对上号（先看 [CardLineupDecks] 那条列 id 的告警）`),
            );
        }
        const heroLevels = this.levels(heroInfos, this.mineTableOf(mineRows));
        const board: LineupBoardData = { art, deck, pool, heroLevels, heroLevelCaps, formations };
        return {
            ...board,
            autoDeployScores: this.buildAutoDeployScores(pool, heroLevels, rawCardRows, growthRaw, levelUpRaw),
        };
    }

    /** 一键上阵评分：与详情页同口径（attrList 优先，否则 pvpUnitGrowth），当前等级算生命/攻击。 */
    private buildAutoDeployScores(
        cards: readonly ZCDeckCard[],
        heroLevels: ReadonlyMap<string, number>,
        rawCardRows: readonly IRefpvpCard[],
        growthRaw: readonly IRefpvpUnitGrowth[],
        levelUpRaw: readonly unknown[],
    ): ReadonlyMap<string, number> {
        const rowById = new Map<string, IRefpvpCard>();
        for (const row of rawCardRows) rowById.set(String(row.id), row);
        const growthRows = parseGrowthRows(growthRaw);
        const levelUpTable = this.levelUpTableOf(levelUpRaw);
        const scores = new Map<string, number>();
        for (const card of cards) {
            const level = heroLevels.get(card.id) ?? 0;
            scores.set(card.id, autoDeployCardScore({
                base: detailBaseOfRow(rowById.get(card.id) ?? null),
                growthRows,
                unitId: String(card.unitId ?? ''),
                level,
                levelAttrs: resolveCardLevelAttrs(levelUpTable, card.id, level),
            }));
        }
        return scores;
    }

    /**
     * 升级判定。金矿（2001）不在 `cardLevelUp` 里，配在 `mineLevelUp`：
     * 命中就用金矿表（材料 = 碎片 + 金币），等级按 ≥1 兜底；其余卡走原逻辑。
     */
    async loadUpgradeStatus(cardId: string, level: number): Promise<ZCUpgradeStatus> {
        const [levelUpRows, mineRows, properties] = await Promise.all([
            loadCardLevelUpRows(),
            loadMineLevelUpRows(),
            RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE),
        ]);
        const mine = this.mineTableOf(mineRows);
        const isMine = mine.has(String(cardId));
        const table = isMine ? this.mineUpgradeTableOf(mineRows) : this.levelUpTableOf(levelUpRows);
        const currentLevel = isMine ? normalizeMineLevel(level) : level;
        return evaluateUpgrade(table, cardId, currentLevel, this.upgradeCounter(properties));
    }

    /**
     * 详情页取数。四份表并行读取，英雄等级取后端缓存，组装交给 CardDetailPresenter。
     */
    async loadCardDetail(cardId: string, level: number): Promise<CardDetailPresentation> {
        const [rawRow, growthRaw, skillRaw, cards, levelUpRaw, mineRows, plans] = await Promise.all([
            loadPvpCardRawRow(cardId),
            loadPvpUnitGrowthRows(),
            loadArmySkillLevelUpRows(),
            loadPvpCatalogCards(),
            loadCardLevelUpRows(),
            loadMineLevelUpRows(),
            RefUtil.instance.getRefAllAsync('pvpSkillPlan'),
        ]);
        const card = cards.find((item) => item.id === String(cardId)) ?? null;
        const skillIds = card?.skillIds ?? [];
        const table = buildArmySkillTable(skillRaw, plans);
        // 金矿的等级属性在 mineLevelUp（绝对 buildingHp），其余卡走 cardLevelUp.attrList；
        // 没配时 pair 两个都是 null ⇒ buildDetailStats 内部回落 pvpUnitGrowth，老行为不变。
        const mine = this.mineTableOf(mineRows);
        const isMine = mine.has(String(cardId));
        const currentLevel = isMine ? normalizeMineLevel(level) : level;
        const levelUpTable = isMine ? this.mineUpgradeTableOf(mineRows) : this.levelUpTableOf(levelUpRaw);
        const levelAttrs = resolveCardLevelAttrsPair(levelUpTable, String(cardId), currentLevel);
        const heroLevel = this.heroes?.getCachedPvpHeroInfo(Number(cardId))?.level ?? 0;
        const base = detailBaseOfRow(rawRow);
        const growthRows = parseGrowthRows(growthRaw);
        const unitId = String(card?.unitId ?? '');
        const rewardText = isMine ? mineUpgradeRewardText(mine, String(cardId), currentLevel) : '';
        return {
            stats: buildDetailStats(
                base,
                growthRows,
                unitId,
                currentLevel,
                levelAttrs.current,
                levelAttrs.next,
            ),
            // 纯建筑卡（金矿）没有兵种攻击，战力与攻击格同为 0（详情页口径：两处同源同式）。
            powerText: formatPowerText(cardAttackOf({ cardId, base, unitId, level: currentLevel, levelAttrs: levelAttrs.current }, growthRows)),
            // 金矿升级奖励条写「每次产金：10 → 16」，没有暴击伤害链。
            ...(rewardText ? { upgradeRewardText: rewardText } : {}),
            // 全队暴击伤害链按「目标等级」那一行取增量（卡牌升级就给，与星级/技能档无关）。
            critDamageGain: critDamageGainAt(this.critGainTableOf(plans ?? []), unitId, currentLevel),
            chain: buildDetailChain(table, skillIds, heroLevel),
            milestones: buildDetailMilestones(table, skillIds, heroLevel),
        };
    }

    /**
     * 阵容战力，本地算，不发协议。与 loadCardDetail 共用同一批取数和纯函数，
     * 保证主界面与详情页攻击力口径一致。读表异常只告警返回 0，不拖垮 HUD。
     */
    async loadLineupPower(lineup?: Pick<CardLineupData, 'deck' | 'heroLevels'>): Promise<number> {
        const heroes = this.heroes;
        const owner = this.snapshotOwner;
        try {
            if (!lineup) {
                if (this.cachedPower !== null && this.cachedPower > 0) return this.cachedPower;
                let data = await this.loadLineup(false, false);
                if (this.heroes !== heroes) return 0;
                if (data.power === undefined) {
                    data = await this.loadLineup(false, true);
                    if (this.heroes !== heroes) return 0;
                }
                const power = data.power ?? 0;
                if (power > 0) {
                    this.cachedPower = power;
                    if (owner) saveLineupSnapshotPower(owner, power);
                }
                return power;
            }
            if (lineup.deck.length === 0) return 0;
            const [cardRows, growthRaw, levelUpRaw, equipPower] = await Promise.all([
                loadPvpCardRawRows(),
                loadPvpUnitGrowthRows(),
                loadCardLevelUpRows(),
                this.readEquipPower(),
            ]);
            if (this.heroes !== heroes) return 0;
            const rowById = new Map<string, IRefpvpCard>();
            for (const row of cardRows) rowById.set(String(row.id), row);
            const table = this.levelUpTableOf(levelUpRaw);
            const inputs: ICardPowerInput[] = lineup.deck.map((card) => {
                const level = lineup.heroLevels.get(card.id) ?? 0;
                return {
                    cardId: card.id,
                    base: detailBaseOfRow(rowById.get(String(card.id)) ?? null),
                    unitId: String(card.unitId ?? ''),
                    level,
                    levelAttrs: resolveCardLevelAttrs(table, card.id, level),
                    traits: {
                        attack: Number(card.traits?.attack ?? 0),
                        camp: Number(card.traits?.camp ?? 0),
                    },
                };
            });
            const power = lineupPowerTotal(inputs, parseGrowthRows(growthRaw), equipPower.attack, equipPower.extras);
            if (power > 0) {
                this.cachedPower = power;
                if (owner) saveLineupSnapshotPower(owner, power);
            }
            return power;
        } catch (error) {
            console.warn('[CardRepository] 阵容战力计算失败，保留占位', error);
            return 0;
        }
    }

    /**
     * 强制重算一次阵容战力（养成 / 升级 / 换阵成功后的「战力变化横幅」用）。
     *
     * 🔴 不能退化成 `loadLineupPower()`：那条路在 `cachedPower > 0` 时**直接返回缓存**，
     *    刚升完级去读会拿到旧值，横幅永远不弹。
     * `loadLineup(false, false)` 用的是已缓存的英雄列表（升级成功时 `applyHeroLevel` 已写回）
     * 与缓存阵型（保存成功时 `FormationService` 已更新），所以不发协议。
     */
    async refreshLineupPower(): Promise<number> {
        try {
            const data = await this.loadLineup(false, false);
            if (data.power !== undefined) return data.power;
            return this.getCachedLineupPower() ?? 0;
        } catch (error) {
            console.warn('[CardRepository] 刷新阵容战力失败，沿用缓存', error);
            return this.getCachedLineupPower() ?? 0;
        }
    }

    /** 装备攻击与词条读取失败按 0 计，不把整条阵容战力拖成 0。 */
    private async readEquipPower(): Promise<{ attack: number; extras?: ZCEquipExtraAttrs }> {
        try {
            if (typeof loadEquipPower === 'function') {
                const power = await loadEquipPower();
                return { attack: power.attack, extras: power.extras };
            }
            return { attack: await loadEquipAttack() };
        } catch (error) {
            console.warn('[CardRepository] 装备攻击读取失败，阵容战力只计上阵卡', error);
            return { attack: 0 };
        }
    }

    private levelUpTableOf(rows: readonly unknown[]): ZCCardLevelUpTable {
        const cached = this.levelUpTable;
        if (cached && cached.rows === rows) return cached.table;
        const table = buildCardLevelUpTable(rows);
        this.levelUpTable = { rows, table };
        return table;
    }

    private mineTableOf(rows: readonly IRefmineLevelUp[]): ZCMineLevelUpTable {
        const cached = this.mineTable;
        if (cached && cached.rows === rows) return cached.table;
        const table = buildMineLevelUpTable(rows);
        this.mineTable = { rows, table };
        return table;
    }

    /** 金矿表翻译成通用升级行（材料 = 碎片 + 金币），同样按 rows 引用缓存。 */
    private mineUpgradeTableOf(rows: readonly IRefmineLevelUp[]): ZCCardLevelUpTable {
        const cached = this.mineUpgradeTable;
        if (cached && cached.rows === rows) return cached.table;
        const table = buildMineCardLevelUpTable(this.mineTableOf(rows));
        this.mineUpgradeTable = { rows, table };
        return table;
    }

    /**
     * 卡库 / 详情目录：主城这类场地建筑已在取数时摘掉，这里再摘金矿 ——
     * 金矿（2001）走独立入口，不进卡牌列表，左右切卡也就不会再翻到它。
     */
    private catalogOf(cards: readonly ZCDeckCard[]): readonly ZCDeckCard[] {
        return cards.filter(card => card.type !== ZCCardType.Mine);
    }

    /**
     * 升级判定用的持有量：货币（金币）走 `CmdRole`，与技能材料同口径
     * （`resBarCellOfRefId` 的 roleProperty.key 就是 CmdRole 字段名）；其余走背包。
     */
    private upgradeCounter(properties: readonly IResPropertyRow[] | null | undefined): ZCItemCounter {
        const items = createItemCounter();
        const role: Readonly<Record<string, unknown>> = { ...readRoleRow() };
        return (itemId: string): number => {
            const cell = resBarCellOfRefId(Number(itemId), properties);
            if (cell.kind === ResBarCell.RoleProperty && cell.key) {
                return Math.max(0, Math.floor(toCount(role[cell.key])));
            }
            return items(itemId);
        };
    }

    private critGainTableOf(rows: readonly unknown[]): ZCCritDamageGainTable {
        const cached = this.critGainTable;
        if (cached && cached.rows === rows) return cached.table;
        const table = buildCritDamageGainTable(rows);
        this.critGainTable = { rows, table };
        return table;
    }

    /**
     * 技能面板取数。技能顺序读 pvpCard.skillList，技能内容读 armySkillLevelUp，
     * 已升档位读后端缓存，不按 level 猜。
     */
    async loadSkillList(heroId: number): Promise<CardSkillListData> {
        const [rows, plans, properties] = await Promise.all([
            loadArmySkillLevelUpRows(), RefUtil.instance.getRefAllAsync('pvpSkillPlan'),
            RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE),
        ]);
        const table = buildArmySkillTable(rows, plans);
        const info = this.heroes?.getCachedPvpHeroInfo(heroId);
        const fallbackIds = Array.from(table.keys());
        const skillIds = await this.skillIdsOf(heroId, fallbackIds);
        const skillDetails = new Map<number, { kind: string; cooldown: number }>();
        for (const raw of plans ?? []) {
            const plan = raw as Record<string, unknown>;
            const id = Number(plan.skillChainId);
            if (String(plan.unitId) !== String(heroId) || !skillIds.includes(id) || !Number(plan.enabled)) continue;
            if (skillDetails.has(id)) continue;
            skillDetails.set(id, {
                kind: String(plan.skillKind ?? ''),
                cooldown: Math.max(0, Number(plan.cooldown) || 0),
            });
        }
        const itemIds = new Set<number>();
        for (const id of skillIds) {
            const skill = table.get(id);
            if (!skill) continue;
            for (const level of skill.levels) {
                if (!level.costs) continue;
                for (const cost of level.costs) {
                    itemIds.add(cost.itemId);
                }
            }
        }
        const counter = createItemCounter();
        const role: Readonly<Record<string, unknown>> = { ...readRoleRow() };
        const costItems = new Map<number, Omit<ICardSkillCost, 'need'>>();
        await Promise.all(Array.from(itemIds, async itemId => {
            const currency = resBarCellOfRefId(itemId, properties);
            const item = currency.kind === ResBarCell.RoleProperty ? null : await itemDetailRepository.loadItemRow(itemId);
            const icon = currency.kind === ResBarCell.RoleProperty ? resBarIconSpritePath(currency) : item?.icon ?? '';
            const frame = icon ? await loadItemIconArt(icon) : null;
            const key = currency.key;
            const owned = key ? Math.max(0, Math.floor(toCount(role[key]))) : counter(String(itemId));
            costItems.set(itemId, { itemId, name: currency.name || item?.name || String(itemId), frame, owned });
        }));
        return {
            skillIds,
            skillDetails,
            costItems,
            table,
            levels: info?.skills ?? [],
            heroLevel: info?.level ?? 0,
        };
    }

    /**
     * 卡表里这张卡的技能顺序。卡在但 skillList 为空按无技能处理；
     * 卡表里找不到才退回 fallbackIds。
     */
    private async skillIdsOf(heroId: number, fallbackIds: readonly number[]): Promise<readonly number[]> {
        const cards = await loadPvpCatalogCards();
        for (const card of cards) {
            if (card.id !== String(heroId)) continue;
            return card.skillIds ?? [];
        }
        return fallbackIds;
    }

    async upgradeHero(heroId: number, caller?: object): Promise<UpgradeHeroResultEvent> {
        const heroes = this.heroes;
        let response: CmdPvpHeroUpLevelRspMsg | null = null;
        try {
            const status = await GameNet.sendRequest(() =>
                new RequestPvpHeroUpLevel({ heroId }, caller, (rsp) => { response = rsp; }),
                { tag: 'CardRepository' },
            );
            if (this.heroes !== heroes) return { kind: UpgradeHeroResult.Failed };
            if (status === NetRequestStatus.Offline) return { kind: UpgradeHeroResult.Offline };
            if (status !== NetRequestStatus.Ok || !response) return { kind: UpgradeHeroResult.Failed };
        } catch (error) {
            console.warn('[CardRepository] 升级请求失败', error);
            return { kind: UpgradeHeroResult.Failed };
        }
        const info = (response as CmdPvpHeroUpLevelRspMsg).info;
        const resolvedHeroId = Number(info?.heroId ?? heroId);
        const level = Number(info?.level);
        if (!Number.isSafeInteger(resolvedHeroId) || resolvedHeroId <= 0
            || !Number.isSafeInteger(level) || level < 0) return { kind: UpgradeHeroResult.Failed };
        // 不在这里写缓存：Presenter 升完会调 applyHeroLevel，而它不传 skills ⇒
        // applyPvpHeroLevel 原样保留缓存里的技能等级（否则升个等级就把技能清空）。
        return { kind: UpgradeHeroResult.Success, heroId: resolvedHeroId, level };
    }

    /**
     * 升某个英雄的某个技能（`CmdPvpHeroUpSkillReqMsg { heroId, skillId }`）。
     *
     * 与 `upgradeHero` 同口径：消耗由服务端按表扣，客户端算材料只决定按钮能否点。
     * 响应只回一条 `CmdPvpHeroInfo` —— 技能等级从响应里的那一条取（不猜 `skillId + 1`，
     * 服务端可能因条件不满级/连升），再整份写回缓存。
     */
    async upgradeHeroSkill(heroId: number, skillId: number, caller?: object): Promise<UpgradeHeroSkillResultEvent> {
        const heroes = this.heroes;
        if (!Number.isSafeInteger(heroId) || heroId <= 0) return { kind: UpgradeHeroSkillResult.Failed };
        if (!Number.isSafeInteger(skillId) || skillId <= 0) return { kind: UpgradeHeroSkillResult.Failed };
        let response: CmdPvpHeroUpSkillRspMsg | null = null;
        try {
            const status = await GameNet.sendRequest(() =>
                new RequestPvpHeroUpSkill({ heroId, skillId }, caller, (rsp) => { response = rsp; }),
                { tag: 'CardRepository' },
            );
            if (this.heroes !== heroes) return { kind: UpgradeHeroSkillResult.Failed };
            if (status === NetRequestStatus.Offline) return { kind: UpgradeHeroSkillResult.Offline };
            if (status !== NetRequestStatus.Ok || !response) return { kind: UpgradeHeroSkillResult.Failed };
        } catch (error) {
            console.warn('[CardRepository] 技能升级请求失败', error);
            return { kind: UpgradeHeroSkillResult.Failed };
        }
        const info = (response as CmdPvpHeroUpSkillRspMsg).info;
        const normalized = normalizePvpHeroInfos([info]);
        const resolvedHeroId = Number(info?.heroId ?? heroId);
        const skills = normalized.length > 0 ? normalized[0].skills : [];
        const level = skills.find((skill) => skill.skillId === skillId)?.level;
        if (!Number.isSafeInteger(resolvedHeroId) || resolvedHeroId <= 0
            || level === undefined) return { kind: UpgradeHeroSkillResult.Failed };
        const heroLevel = Number(info.level);
        // 等级一并写回：服务端升技能时可能同时把英雄等级带上来，缓存里那份不能留旧的。
        if (Number.isSafeInteger(heroLevel) && heroLevel >= 0) {
            this.applyHeroLevel(resolvedHeroId, heroLevel, skills);
        } else {
            heroes?.applyPvpHeroSkillLevel(resolvedHeroId, skillId, level);
        }
        return { kind: UpgradeHeroSkillResult.Success, heroId: resolvedHeroId, skillId, level, skills };
    }

    /** 把服务端确认的英雄等级（可选带技能表快照）写回本地列表缓存。 */
    applyHeroLevel(heroId: number, level: number, skills?: readonly PvpHeroSkillLevel[]): void {
        this.cachedPower = null;
        this.heroes?.applyPvpHeroLevel(heroId, level, skills);
    }

    saveFormation(formationId: number, heroIds: readonly number[], caller?: object): Promise<FormationSaveResultEvent> {
        this.cachedPower = null;
        return saveFormation(formationId, heroIds, caller);
    }

    selectFormation(formationId: number, caller?: object): Promise<boolean> {
        this.cachedPower = null;
        return selectFormation(formationId, caller);
    }

    /** 轻量读取英雄等级映射；命中内存缓存则跳过请求，也不拉取阵容、图鉴或战力。 */
    async loadHeroLevelsOnly(): Promise<ReadonlyMap<string, number>> {
        const heroes = this.heroes;
        if (!heroes) return new Map();
        const cached = heroes.getCachedPvpHeroInfos() ?? null;
        const infos = cached === null ? await heroes.fetchPvpHeroInfos() : cached;
        if (this.heroes !== heroes) return new Map();
        return this.levels(infos);
    }

    /** 同步读取当前会话里已缓存的英雄等级；未拉取或该英雄不在列表中时返回 null。 */
    getCachedHeroLevel(heroId: number): number | null {
        return this.heroes?.getCachedPvpHeroInfo(heroId)?.level ?? null;
    }

    /** 读取单张卡当前确认等级；英雄会话未就绪或服务端列表不可用时返回 null。 */
    async loadHeroLevel(heroId: number): Promise<number | null> {
        const heroes = this.heroes;
        if (!heroes) return null;
        const cached = heroes.getCachedPvpHeroInfos() ?? null;
        const infos = cached === null ? await heroes.fetchPvpHeroInfos() : cached;
        if (this.heroes !== heroes || infos === null) return null;
        return infos.find((info) => info.heroId === heroId)?.level ?? 0;
    }

    /**
     * 英雄等级映射。金矿是常驻系统卡，服务端英雄列表里没有它（或还没下发）时按 1 级兜底，
     * 避免它落进「未拥有」组；列表整体未知（离线）时保持为空，交给展示层兜底。
     */
    private levels(
        infos: readonly PvpHeroInfo[] | null,
        mine?: ZCMineLevelUpTable,
    ): ReadonlyMap<string, number> {
        const levels = new Map((infos ?? []).map((info) => [String(info.heroId), info.level]));
        if (infos !== null && mine) {
            // 金矿是常驻系统卡：后端给了 0 级 / 没给这条都按 1 级，避免落进「未拥有」组。
            for (const cardId of mine.keys()) {
                levels.set(cardId, normalizeMineLevel(levels.get(cardId) ?? MINE_MIN_LEVEL));
            }
        }
        return levels;
    }
}

export const cardRepository = new RuntimeCardRepository();
