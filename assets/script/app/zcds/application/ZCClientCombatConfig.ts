import { detailBaseOfRow, parseGrowthRows } from '../../card/CardDetailPresenter';
import { resolveCardLevelAttrs } from '../../card/CardLevelAttr';
import { lineupAttackTotal } from '../../card/CardLineupPower';
import { buildCardLevelUpTable } from '../../card/CardUpgradeCost';
import { type IZCBattleBuildingLevels, type IZCBattleWallIds, type ZCBattleHero, type ZCBattleHeroAttrs, type ZCBattleHeroModifier, type ZCBattleStart, type ZCBattleUnit, battleBuffRatio, ZC_BATTLE_BUILDING_IDS, ZC_BATTLE_CAPTAIN_HERO_ID, ZC_BATTLE_RATE_KEYS, ZC_BATTLE_UNIT_TYPE } from '../../battle/BattleStartModel';
import { findCatalogCard, type ZCDeckCard } from '../model/ZCCombatCatalog';
import { ZC_WALL_MODIFIER_ATTRIBUTES } from '../model/ZCModifierEngine';
import { ownersForPlayerCount, ZCOwner, ZCPlayerCount, type ZCSection, ZCCityMode } from '../model/ZCMapConfig';
import { captureZCMatchConfig, type IZCBattleRates, type IZCOwnerCaptainConfig, type IZCWallSkills, type ZCMatchConfig, type ZCMatchMap } from '../model/ZCMatchConfig';
import { type ZCCompiledModifierLoadout, compileZCCampGemLoadouts, compileZCCombatBuild, getZCModifierCatalogs, selectZCSkillPlans, type ZCModifierCatalogs } from '../model/ZCModifierRuntime';
import { getZCNeutralResourceCatalog, isZCTowerResourceGroup } from '../model/ZCNeutralResourceGroup';
import { ZC_RUNTIME_CONFIG } from '../model/ZCRuntimeConfigStore';

export { ZC_BATTLE_RATE_KEYS } from '../../battle/BattleStartModel';

export interface ZCClientCombatConfigResult {
    readonly config: ZCMatchConfig;
    readonly skipped: readonly { owner: ZCOwner; generalId: number; reason: string }[];
}

export interface ZCClientCombatConfigOptions {
    /** 仅供 ZCGame 的开局选点阶段使用；正式建模前仍必须解析成 fixed。*/
    readonly allowUnresolvedSelect?: boolean;
}

interface IZCCaptainProgression {
    readonly ownedSkinIds?: readonly number[];
    readonly collectionRows?: readonly {
        readonly skinCount: number;
        readonly attackRate: number;
        readonly hpRate: number;
    }[];
}

const ZC_MAX_BATTLE_HERO_CARDS = 8;

/** 将服务端字段投影为阵营倍率，不读取本地关卡配置，也不补缺失字段。*/
export function ownerRatesOf(unit: ZCBattleUnit | undefined): IZCBattleRates | undefined {
    if (!unit) return undefined;
    const hp = battleBuffRatio(unit.buffs, ZC_BATTLE_RATE_KEYS.hp);
    const attack = battleBuffRatio(unit.buffs, ZC_BATTLE_RATE_KEYS.attack);
    if (hp === null && attack === null) return undefined;
    if (hp !== null && (!Number.isFinite(hp) || hp <= 0)) {
        throw new Error(`服务端生命倍率无效：${hp}`);
    }
    if (attack !== null && (!Number.isFinite(attack) || attack < 0)) {
        throw new Error(`服务端攻击倍率无效：${attack}`);
    }
    return Object.assign({},
        hp === null ? {} : { hpRate: hp },
        attack === null ? {} : { attackRate: attack },
    );
}

function battleUnitsByOwner(
    playerCount: ZCPlayerCount,
    battle: ZCBattleStart | null | undefined,
    selfRoleId?: string,
): Readonly<Partial<Record<ZCOwner, ZCBattleUnit>>> {
    const owners = ownersForPlayerCount(playerCount);
    const units = Array.from(battle?.units ?? []).sort((left, right) => left.campId - right.campId);
    const self = (selfRoleId
        ? units.find((unit) => unit.roleId !== '' && unit.roleId === selfRoleId)
        : undefined) ?? units[0];
    const opponents = units.filter((unit) => unit !== self);
    const result: Partial<Record<ZCOwner, ZCBattleUnit>> = {};
    if (self) result.player = self;
    for (let index = 1; index < owners.length; index += 1) {
        const unit = opponents[index - 1];
        if (unit) result[owners[index]] = unit;
    }
    return result;
}

/** homes 下标是地图席位，unitId 才是参战身份；同时转换分区，保证玩家视角与出生点一致。*/
function battleMapOf(config: ZCMatchConfig, battle: ZCBattleStart | null | undefined, selfRoleId?: string): ZCMatchMap {
    const info = battle?.mapInfo;
    const map = config.map;
    if (!info) return map;
    if (map.id !== info.id) throw new Error(`后端地图与已加载地图不一致：${info.id} / ${map.id}`);
    const owners = ownersForPlayerCount(map.playerCount ?? 2);
    const units = battleUnitsByOwner(map.playerCount ?? 2, battle, selfRoleId);
    const assignments = info.unitHomeIndexes ?? [];
    const needsSelection = map.cityMode === ZCCityMode.Select && assignments.length === 0;
    if (battle.units.length !== owners.length
        || new Set(battle.units.map(unit => unit.unitId)).size !== owners.length
        || !needsSelection && (assignments.length !== owners.length
            || new Set(assignments.map(home => home.unitId)).size !== owners.length
            || new Set(assignments.map(home => home.homeIndex)).size !== owners.length)) {
        throw new Error('后端出生点必须完整且一一对应参战单元');
    }
    const indexes = needsSelection ? owners.map((_, index) => index) : owners.map(owner => {
        const home = assignments.find(entry => entry.unitId === units[owner]?.unitId);
        if (!home || !Number.isInteger(home.homeIndex) || home.homeIndex < 0 || home.homeIndex >= owners.length) {
            throw new Error(`后端出生点缺失或越界：${owner}`);
        }
        return home.homeIndex;
    });
    const homes = needsSelection ? map.homes ?? [] : indexes.map(index => map.homes?.[index]);
    if (!needsSelection && (new Set(homes).size !== owners.length || homes.some(id => !Number.isInteger(id) || !map.hexes[id]?.playable))) {
        throw new Error('后端出生点引用了无效主城格');
    }
    const sectionOf = (section: number): ZCSection => section === 0 ? 0 : (indexes.indexOf(section - 1) + 1) as ZCSection;
    const sections = map.sections?.map(sectionOf);
    const regions = map.regions?.map(region => Object.assign({}, region, { section: sectionOf(region.section) }));
    const occupied = new Set<number>();
    const serverResources = (info.resourcePoints ?? []).filter(point => !isZCTowerResourceGroup(point.groupId));
    const serverPoints = serverResources.map(point => {
        const hexId = point.row * map.columns + point.column;
        if (!Number.isInteger(point.row) || point.row < 0 || point.row >= map.rows
            || !Number.isInteger(point.column) || point.column < 0 || point.column >= map.columns
            || !map.hexes[hexId]?.playable || !needsSelection && homes.includes(hexId) || occupied.has(hexId)) {
            throw new Error(`后端资源点位置无效：${point.row},${point.column}`);
        }
        const item = getZCNeutralResourceCatalog().items.get(point.resourceId);
        if (!item || item.groupId !== point.groupId) throw new Error(`后端资源点配置不匹配：${point.groupId}/${point.resourceId}`);
        occupied.add(hexId);
        // 协议冻结点位和资源抽签，巡逻范围沿用同坐标、同组合的已校验地图元数据。
        const patrolCells = map.resourcePoints?.find(local => local.row === point.row && local.column === point.column
            && local.groupId === point.groupId)?.patrolCells;
        return { row: point.row, column: point.column, groupId: point.groupId, section: sections?.[hexId] ?? 0,
            ...(patrolCells?.length ? { patrolCells: [...patrolCells] } : {}) };
    });
    const towerPoints = (map.resourcePoints ?? []).filter(point => {
        const hexId = point.row * map.columns + point.column;
        return isZCTowerResourceGroup(point.groupId) && !occupied.has(hexId) && !homes.includes(hexId);
    });
    return Object.assign({}, map, {
        id: info.id, name: info.name, version: info.version, cityMode: needsSelection ? 'select' : 'fixed',
        homes, playerHomeId: needsSelection ? map.playerHomeId : homes[0],
        enemyHomeId: needsSelection ? map.enemyHomeId : homes[1], sections, regions,
        owners: map.owners.map(owner => owner === 'neutral' ? owner : owners[indexes.indexOf(owners.indexOf(owner))]),
        homeCandidates: map.homeCandidates?.map(region => Object.assign({}, region, { section: sectionOf(region.section) })),
        resourcePoints: [...serverPoints, ...towerPoints],
        clientTowerPointsPending: towerPoints.length ? true as const : undefined,
        resolvedResources: serverResources.map((point, index) => {
            const hexId = point.row * map.columns + point.column;
            const matchRegion = regions ? regions.find(region => region.cells.includes(hexId)) : undefined;
            const depth = matchRegion ? matchRegion.depth : undefined;
            return Object.assign({ hexId, section: serverPoints[index].section, itemId: point.resourceId },
                depth === undefined ? {} : { depth });
        }),
    });
}

function validBattleBuildingHp(buildingHp: number | undefined, cardId: string): number | undefined {
    if (buildingHp === undefined) return undefined;
    if (Number.isFinite(buildingHp) && buildingHp > 0) return buildingHp;
    console.warn('[ZCClientCombatConfig] 服务端建筑血量非法，已回落本地卡表', cardId, buildingHp);
    return undefined;
}

/** 后端英雄阵容只替换英雄卡；无 unitId 的金矿、塔等系统卡保留在卡池。*/
function buildBattleDeck(
    source: readonly ZCDeckCard[],
    heroes: readonly ZCBattleHero[],
    unit: ZCBattleUnit | undefined,
    monsterCards: readonly ZCDeckCard[],
): readonly ZCDeckCard[] {
    const systemCards = source.filter((card) => card.unitId === undefined);
    const heroCardsById = new Map<string, ZCDeckCard>();
    for (const card of source) {
        if (card.unitId !== undefined) heroCardsById.set(card.unitId, card);
    }
    const selected: ZCDeckCard[] = [];
    const seen = new Set<number>();
    for (const hero of heroes) {
        if (seen.has(hero.heroId)) continue;
        seen.add(hero.heroId);
        if (seen.size > ZC_MAX_BATTLE_HERO_CARDS) break;
        const heroAttr = unit?.heroAttrs?.find((entry) => entry.heroId === hero.heroId);
        const unitId = String(hero.heroId);
        const card = heroCardsById.get(unitId)
            ?? (heroAttr?.rates ? monsterCards.find((entry) => entry.unitId === unitId) : undefined);
        if (card) {
            const buildingHp = validBattleBuildingHp(heroAttr?.attributes.buildingHp, card.id);
            // 回包覆盖基础耐久，品级加成由独立的卡表字段决定。
            selected.push(buildingHp === undefined ? card : { ...card, baseHp: buildingHp });
        }
    }
    return selected.concat(systemCards);
}

function uniqueHeroIds(values: readonly number[]): number[] {
    return Array.from(new Set(values.filter((value) => Number.isSafeInteger(value) && value > 0)));
}

function limitBattleHeroes(values: readonly ZCBattleHero[]): readonly ZCBattleHero[] {
    const result: ZCBattleHero[] = [];
    const seen = new Set<number>();
    for (const hero of values) {
        if (!Number.isSafeInteger(hero.heroId) || hero.heroId <= 0 || seen.has(hero.heroId)) continue;
        seen.add(hero.heroId);
        result.push(hero);
        if (result.length >= ZC_MAX_BATTLE_HERO_CARDS) break;
    }
    return result;
}

interface IZCClientBattleRosterContext {
    readonly owners: readonly ZCOwner[];
    readonly unitsByOwner: Readonly<Partial<Record<ZCOwner, ZCBattleUnit>>>;
    readonly usesServerRoster: boolean;
}

function buildClientBattleRosterContext(
    config: ZCMatchConfig,
    battle: ZCBattleStart | null | undefined,
    selfRoleId?: string,
): IZCClientBattleRosterContext {
    const playerCount = config.map.playerCount ?? 2;
    return {
        owners: ownersForPlayerCount(playerCount),
        unitsByOwner: battleUnitsByOwner(playerCount, battle, selfRoleId),
        usesServerRoster: battle != null,
    };
}

function mapClientRosterOwners<T>(
    context: IZCClientBattleRosterContext,
    resolve: (owner: ZCOwner, unit: ZCBattleUnit | undefined) => T,
): Readonly<Partial<Record<ZCOwner, T>>> {
    const result: Partial<Record<ZCOwner, T>> = {};
    for (const owner of context.owners) result[owner] = resolve(owner, context.unitsByOwner[owner]);
    return result;
}

export function battleUnitHasCaptain(
    unit: ZCBattleUnit | undefined,
    captainHeroId: number = ZC_BATTLE_CAPTAIN_HERO_ID,
): boolean {
    if (!unit || !Number.isSafeInteger(captainHeroId) || captainHeroId <= 0) return false;
    if (unit.captain?.heroId === captainHeroId) return true;
    if (unit.heroes?.some((hero) => hero.heroId === captainHeroId)) return true;
    return unit.heroIds.includes(captainHeroId);
}

function captainHeroIdOf(config: ZCMatchConfig): number | undefined {
    const captainUnitId = config.units.find(unit => unit.captain)?.unitId;
    const parsed = captainUnitId !== undefined ? Number(captainUnitId) : NaN;
    return Number.isInteger(parsed) ? parsed : undefined;
}

function clientHeroesForOwner(
    config: ZCMatchConfig,
    owner: ZCOwner,
    unit: ZCBattleUnit | undefined,
    usesServerRoster: boolean,
    captainHeroId?: number,
): readonly ZCBattleHero[] {
    // 已有服务端席位时，空 heroInfos 也是权威阵容，不能补成本地默认英雄；主角 1001 独立控制，不占 8 张英雄卡名额。
    if (unit) {
        const raw = unit.heroes ?? unit.heroIds.map((heroId) => ({ heroId, level: 1 }));
        const filtered = captainHeroId === undefined ? raw : raw.filter((hero) => hero.heroId !== captainHeroId);
        return limitBattleHeroes(filtered);
    }
    return usesServerRoster ? [] : defaultHeroes(config, owner);
}

function clientHeroIdsForOwner(
    config: ZCMatchConfig,
    owner: ZCOwner,
    unit: ZCBattleUnit | undefined,
    usesServerRoster: boolean,
    captainHeroId?: number,
): readonly number[] {
    return clientHeroesForOwner(config, owner, unit, usesServerRoster, captainHeroId).map((hero) => hero.heroId);
}

function defaultHeroIds(config: ZCMatchConfig, owner: ZCOwner): number[] {
    const deck = config.ownerDecks?.[owner] ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
    return uniqueHeroIds(deck
        .map((card) => Number(card.unitId))
        .filter((unitId) => Number.isSafeInteger(unitId) && unitId > 0));
}

function defaultHeroes(config: ZCMatchConfig, owner: ZCOwner): ZCBattleHero[] {
    return defaultHeroIds(config, owner).map((heroId) => ({ heroId, level: 1 }));
}

/**
 * 将开始战斗回包中的多方单元映射到本地四个 owner。玩家优先按 roleId 识别；
 * 未命中时退回 campId 最小者。只有无服务端对局的本地模式使用默认卡组，空阵容与缺席位均不补英雄。
*/
export function clientHeroIdsByOwner(
    config: ZCMatchConfig,
    battle: ZCBattleStart | null | undefined,
    selfRoleId?: string,
): Readonly<Partial<Record<ZCOwner, readonly number[]>>> {
    const context = buildClientBattleRosterContext(config, battle, selfRoleId);
    const captainHeroId = captainHeroIdOf(config);
    return mapClientRosterOwners(
        context,
        (owner, unit) => clientHeroIdsForOwner(config, owner, unit, context.usesServerRoster, captainHeroId),
    );
}

/**
 * 卡牌等级 → 成长表选取项。
 *
 * `pvpUnitGrowth` 从 1 级起（1 级全 0，等于卡牌基础值），卡牌等级从 0 起，所以 0 级按 1 级取。
 * 表里没有该等级时不传 level，行为与引入等级成长之前一致；这里必须判空，不能交给
 * `compileGrowthLoadout` 抛错：那里的异常会被记成 skipped，把技能和星级一起丢掉。
*/
function growthSelectionOf(
    catalogs: ZCModifierCatalogs,
    generalId: number,
    level: number,
): { level?: number } {
    const lv = Math.max(1, Math.floor(Number(level) || 1));
    const row = catalogs.adapters.growth.get(`${generalId}:${lv}`);
    return row?.enabled ? { level: lv } : {};
}

/**
 * 服务端只下增量、不下绝对值时，阵营倍率仍会乘在最终值上。
 *
 * `resolveZCUnitDefinition` 只在有 server `override` 时跳过等级倍率，只下发 `attack.addRate`
 * 时两段增减益会叠乘（0.8 × 0.8 = 0.64）。客户端照算，但留一条日志方便排查面板对不上的问题。
 */
function warnServerRateOverlap(
    owner: ZCOwner,
    generalId: number,
    unit: ZCBattleUnit | undefined,
    modifiers: readonly ZCBattleHeroModifier[],
): void {
    if (!unit) return;
    for (const modifier of modifiers) {
        const key = modifier.statId === 'attack' ? ZC_BATTLE_RATE_KEYS.attack : ZC_BATTLE_RATE_KEYS.hp;
        const rate = battleBuffRatio(unit.buffs, key);
        if (rate === null || rate === 1) continue;
        console.warn('[ZCClientCombatConfig] 服务端增量与阵营倍率同时生效，将叠乘',
            owner, generalId, modifier.statId, modifier.operation, modifier.value, key, rate);
    }
}

function compileOwnerLoadouts(
    owner: ZCOwner,
    heroes: readonly ZCBattleHero[],
    config: ZCMatchConfig,
    skipped: Array<{ owner: ZCOwner; generalId: number; reason: string }>,
    unit: ZCBattleUnit | undefined,
    defenceUnitIds: ReadonlyMap<number, ReadonlySet<string>>,
    unitRates: Readonly<Record<string, IZCBattleRates>> | undefined,
    captainUnitId: string | undefined,
    captainHeroId: number | undefined,
    captainAttrs: ZCBattleHeroAttrs | undefined,
): readonly ZCCompiledModifierLoadout[] {
    const catalogs = getZCModifierCatalogs();
    const loadouts: ZCCompiledModifierLoadout[] = [];
    // 服务端给了阵容外的英雄属性不会被消费，留一条日志，避免误判成数值没生效。
    const knownHeroIds = new Set(heroes.map((hero) => hero.heroId));
    knownHeroIds.add(ZC_BATTLE_BUILDING_IDS.mine);
    knownHeroIds.add(ZC_BATTLE_BUILDING_IDS.hq);
    if (captainHeroId !== undefined) knownHeroIds.add(captainHeroId);
    const orphans = (unit?.heroAttrs ?? []).filter((entry) => !knownHeroIds.has(entry.heroId)
        && !(entry.rates && (defenceUnitIds.has(entry.heroId) || unitRates?.[String(entry.heroId)])));
    if (orphans.length) {
        console.warn('[ZCClientCombatConfig] 服务端下发了阵容外的英雄属性，已忽略',
            owner, orphans.map((entry) => entry.heroId));
    }
    for (const hero of heroes) {
        const generalId = hero.heroId;
        // 星级表已弃用，`hasGeneral` 只当「是不是老卡」的兜底判据，不再往构筑里塞 `generalStar`。
        const hasGeneral = catalogs.generalStars.has(`${generalId}:1`);
        const heroAttrs = unit && unit.heroAttrs ? unit.heroAttrs.find((entry) => entry.heroId === generalId) : undefined;
        const serverAttributes = heroAttrs ? heroAttrs.attributes : undefined;
        const serverModifiers = heroAttrs ? heroAttrs.modifiers : undefined;
        // 不能用 `serverAttributes` 的真假判：只下发增量属性时它是 `{}`，truthy 会绕过下面的兜底。
        // 也不能按「有任何键」判：`buildingHp` 只喂 `buildBattleDeck`，带进编译器只会产出空 loadout。
        const hasServerAbsolute = serverAttributes ? (serverAttributes.attack !== undefined || serverAttributes.maxHp !== undefined) : false;
        const hasServerAttrs = hasServerAbsolute || (serverModifiers ? serverModifiers.length > 0 : false);
        if (serverModifiers && serverModifiers.length > 0 && !hasServerAbsolute) warnServerRateOverlap(owner, generalId, unit, serverModifiers);
        // 技能计划与星级是两件事：`pvpSkillPlan.unlockHeroLevel` 比的是兵种等级
        // （`hero.level`），与 `generalStar` 有没有行无关。把 `heroLevel` 写进 `hasGeneral` 分支
        // 会让没有星级行的卡整份技能计划编不出来，战场上表现为技能一个都不放。
        const skillPlanLevel = hero.level;
        const hasSkillPlan = selectZCSkillPlans(String(generalId), skillPlanLevel, catalogs).length > 0;
        if (!hasGeneral && !hasServerAttrs && !hasSkillPlan) continue;
        try {
            const compiled = compileZCCombatBuild(Object.assign({
                unitId: String(generalId),
            }, growthSelectionOf(catalogs, generalId, hero.level), {
                // 必须无条件传：`compileZCCombatBuild` 只在 `heroLevel != null` 时编技能计划。
                heroLevel: skillPlanLevel,
                // 星级表已弃用，不再传 `generalStar`；老卡少掉的固定攻击已折算进
                // `pvpUnitGrowth.attackFlat`，见 `tools/config/patch_general_star_removal_growth.js`。
                serverAttributes,
                serverModifiers,
            }), config.units, catalogs);
            for (const loadout of compiled) loadouts.push(loadout);
        } catch (error) {
            skipped.push({
                owner,
                generalId,
                reason: error instanceof Error ? error.message : String(error),
            });
        }
    }
    if (captainUnitId && captainAttrs && (captainAttrs.attributes.attack !== undefined
        || captainAttrs.attributes.maxHp !== undefined || captainAttrs.modifiers?.length)) {
        try {
            loadouts.push(...compileZCCombatBuild({
                unitId: captainUnitId,
                serverAttributes: captainAttrs.attributes,
                serverModifiers: captainAttrs.modifiers,
            }, config.units, catalogs));
        } catch (error) {
            skipped.push({
                owner,
                generalId: captainHeroId ?? Number(captainUnitId),
                reason: error instanceof Error ? error.message : String(error),
            });
        }
    }
    if (unit?.modifyIds?.length) {
        const { wallModifierIds, towerSkillModifierIds } = ZC_RUNTIME_CONFIG.snapshot;
        //  协议字段叫「宝石修改器」，实际会混入塔防技能与主公技；这两类不属于阵营宝石，不能按宝石属性编译。
        const campModifierIds = unit.modifyIds.filter(id => (
            !wallModifierIds?.has(id) && !towerSkillModifierIds?.has(id)
        ));
        const targetUnitIds = new Set(heroes.map((hero) => String(hero.heroId)));
        loadouts.push(...compileZCCampGemLoadouts(campModifierIds, targetUnitIds, config.units, catalogs));
    }
    return loadouts;
}

function defenceUnitIdsOf(config: ZCMatchConfig): ReadonlyMap<number, ReadonlySet<string>> {
    const unitIds = new Map<number, Set<string>>();
    const enemyDeck = config.ownerDecks?.enemy ?? config.enemyDeck;
    for (const wave of config.pveDefence?.waves ?? []) {
        const card = config.pveDefence?.cards?.find((entry) => entry.id === wave.cardId)
            ?? enemyDeck.find((entry) => entry.id === wave.cardId);
        const unitId = card?.unitId;
        if (!unitId) continue;
        const monsterId = wave.monsterId ?? Number(unitId);
        const targets = unitIds.get(monsterId) ?? new Set<string>();
        targets.add(unitId);
        unitIds.set(monsterId, targets);
    }
    return unitIds;
}

function unitRatesOf(
    unit: ZCBattleUnit | undefined,
    heroes: readonly ZCBattleHero[],
    defenceUnitIds: ReadonlyMap<number, ReadonlySet<string>>,
): Readonly<Record<string, IZCBattleRates>> | undefined {
    const rates: Record<string, IZCBattleRates> = {};
    const attrs = new Map(unit?.heroAttrs?.map((entry) => [entry.heroId, entry.rates]));
    for (const [monsterId, targets] of defenceUnitIds) {
        const mapped = attrs.get(monsterId);
        for (const target of targets) {
            // 显式下发的运行时 ID 优先，仍保留原始怪物 ID 提供的其余倍率。
            const direct = attrs.get(Number(target));
            if (mapped || direct) rates[target] = { ...rates[target], ...mapped, ...direct };
        }
    }
    for (const hero of heroes) {
        const direct = attrs.get(hero.heroId);
        const target = String(hero.heroId);
        if (direct) rates[target] = { ...rates[target], ...direct };
    }
    return Object.keys(rates).length ? rates : undefined;
}

function captainCollectionRates(captain: IZCCaptainProgression): IZCBattleRates | undefined {
    if (!captain.ownedSkinIds?.length || !captain.collectionRows?.length) return undefined;
    const count = new Set(captain.ownedSkinIds.filter(id => Number.isSafeInteger(id) && id > 0)).size;
    let best: NonNullable<IZCCaptainProgression['collectionRows']>[number] | undefined;
    for (const row of captain.collectionRows) {
        if (!Number.isSafeInteger(row.skinCount) || row.skinCount <= (best?.skinCount ?? 0) || row.skinCount > count) continue;
        if (!Number.isFinite(row.attackRate) || row.attackRate < 0 || !Number.isFinite(row.hpRate) || row.hpRate < 0) continue;
        best = row;
    }
    return best ? { attackRate: 1 + best.attackRate / 100, hpRate: 1 + best.hpRate / 100 } : undefined;
}

function compileOwnerWallSkills(unit: ZCBattleUnit | undefined, heroes: readonly ZCBattleHero[],
    deck: readonly ZCDeckCard[]): IZCWallSkills | undefined {
    if (!unit?.modifyIds?.length) return undefined;
    const runtime = ZC_RUNTIME_CONFIG.snapshot;
    const modifiers = getZCModifierCatalogs().modifiers;
    let hpPct = 0;
    let damageReductionPct = 0;
    let burstPct = 0;
    let reflectChancePct = 0;
    let reflectDamagePct = 0;
    for (const id of new Set(unit.modifyIds)) {
        if (!runtime.wallModifierIds?.has(id)) continue;
        for (const operation of modifiers.get(id)?.modify ?? []) {
            if (operation.type !== '修改属性' || !operation.data || typeof operation.data !== 'object') continue;
            const attrs = operation.data as Readonly<Record<string, unknown>>;
            const value = (key: string): number | undefined => {
                const raw = attrs[key];
                return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
            };
            hpPct += value(ZC_WALL_MODIFIER_ATTRIBUTES.hpPct) ?? 0;
            damageReductionPct += value(ZC_WALL_MODIFIER_ATTRIBUTES.damageReductionPct) ?? 0;
            burstPct += value(ZC_WALL_MODIFIER_ATTRIBUTES.burstPct) ?? 0;
            reflectChancePct += value(ZC_WALL_MODIFIER_ATTRIBUTES.reflectChancePct) ?? 0;
            reflectDamagePct += value(ZC_WALL_MODIFIER_ATTRIBUTES.reflectDamagePct) ?? 0;
        }
    }
    if (!(hpPct || damageReductionPct || burstPct || reflectChancePct)) return undefined;
    let burstDamage: number | undefined;
    if (burstPct > 0) {
        const tables = runtime.lineupPowerTables;
        const rowsById = new Map((tables?.pvpCard ?? []).map(row => [String(row.id), row]));
        const levels = new Map(heroes.map(hero => [String(hero.heroId), hero.level]));
        const levelUp = buildCardLevelUpTable(tables?.cardLevelUp ?? []);
        const inputs = deck.flatMap(card => {
            const level = levels.get(card.unitId ?? '');
            if (level === undefined) return [];
            return [{
                cardId: card.id,
                base: detailBaseOfRow(rowsById.get(card.id) ?? null),
                unitId: card.unitId ?? '',
                level,
                levelAttrs: resolveCardLevelAttrs(levelUp, card.id, level),
            }];
        });
        const growthRows = (tables?.pvpUnitGrowth ?? []) as unknown as Parameters<typeof parseGrowthRows>[0];
        burstDamage = Math.round(lineupAttackTotal(inputs, parseGrowthRows(growthRows)) * burstPct / 100);
    }
    const radius = runtime.legacySkillEffects?.attributes['死亡爆炸范围'];
    // skillAttr 的爆炸范围每 130 单位对应一格。
    const burstRadius = typeof radius === 'number' ? Math.max(1, Math.floor(radius / 130)) : 1;
    return { hpPct, damageReductionPct: Math.min(100, damageReductionPct), burstDamage, burstRadius,
        reflectChancePct: Math.min(100, reflectChancePct), reflectDamagePct };
}

/** 开局构筑入口：后端阵容收敛为本局英雄卡池并编译修改器，编失败的武将记为 skipped，不影响整局战斗。*/
export function buildZCClientCombatConfig(
    source: ZCMatchConfig,
    battle: ZCBattleStart | null | undefined,
    selfRoleId?: string,
    options?: ZCClientCombatConfigOptions,
    captainProgression?: Readonly<Partial<Record<ZCOwner, IZCCaptainProgression>>>,
): ZCClientCombatConfigResult {
    const config = captureZCMatchConfig(source, options);
    const rosterContext = buildClientBattleRosterContext(config, battle, selfRoleId);
    const captainUnit = config.units.find(unit => unit.captain);
    const captainUnitId = captainUnit?.unitId;
    const captainHeroId = captainHeroIdOf(config);
    const roster = mapClientRosterOwners(
        rosterContext,
        (owner, unit) => clientHeroesForOwner(config, owner, unit, rosterContext.usesServerRoster, captainHeroId),
    );
    const owners = rosterContext.owners;
    const captainSpawnSeconds = config.pveDefence ? 0
        : config.captainSpawnSeconds ?? captainUnit?.spawnSeconds;
    const skipped: Array<{ owner: ZCOwner; generalId: number; reason: string }> = [];
    const modifiers: Partial<Record<ZCOwner, readonly ZCCompiledModifierLoadout[]>> = {};
    const unitRates: Partial<Record<ZCOwner, Readonly<Record<string, IZCBattleRates>>>> = {};
    const ownerCaptains: Partial<Record<ZCOwner, IZCOwnerCaptainConfig>> = {};
    const defenceUnitIds = defenceUnitIdsOf(config);
    const noDefenceUnits = new Map<number, ReadonlySet<string>>();
    for (const owner of owners) {
        const heroes = roster[owner] ?? [];
        const unit = rosterContext.unitsByOwner[owner];
        const waveUnits = owner === ZCOwner.Enemy ? defenceUnitIds : noDefenceUnits;
        // 服务端对局按席位以 heroInfos 是否下发 1001 决定是否出主角；无 1001 时不产主角也不吃主角属性与皮肤。
        const captainAllowed = captainSpawnSeconds > 0
            && (!rosterContext.usesServerRoster || battleUnitHasCaptain(unit, captainHeroId));
        if (rosterContext.usesServerRoster) {
            const skinId = captainAllowed ? unit?.skinId : undefined;
            ownerCaptains[owner] = skinId === undefined
                ? { enabled: captainAllowed }
                : { enabled: captainAllowed, skinId };
        }
        const captain = captainAllowed ? captainProgression?.[owner] : undefined;
        const captainAttrs = captainAllowed && captainHeroId !== undefined
            ? unit?.heroAttrs?.find(entry => entry.heroId === captainHeroId) : undefined;
        const rosterRates = unitRatesOf(unit, heroes, waveUnits);
        const collection = captain ? captainCollectionRates(captain) : undefined;
        const serverRates = captainAttrs?.rates;
        const captainRates = collection && serverRates ? {
            attackRate: (serverRates.attackRate ?? 1) * collection.attackRate,
            hpRate: (serverRates.hpRate ?? 1) * collection.hpRate,
        } : collection ?? serverRates;
        const rates = captainRates && captainUnitId ? { ...rosterRates, [captainUnitId]: captainRates } : rosterRates;
        modifiers[owner] = compileOwnerLoadouts(
            owner, heroes, config, skipped, unit, waveUnits, rates, captainUnitId, captainHeroId, captainAttrs,
        );
        if (rates) unitRates[owner] = rates;
    }
    const ownerDecks: Partial<Record<ZCOwner, readonly ZCDeckCard[]>> = {};
    const ownerWallIds: Partial<Record<ZCOwner, IZCBattleWallIds>> = {};
    const ownerWallSkills: Partial<Record<ZCOwner, IZCWallSkills>> = rosterContext.usesServerRoster
        ? {} : { ...config.ownerWallSkills };
    const ownerBuildingLevels: Partial<Record<ZCOwner, IZCBattleBuildingLevels>> = {};
    const ownerHqMaxHp: Partial<Record<ZCOwner, number>> = {};
    const mineId = String(ZC_BATTLE_BUILDING_IDS.mine);
    const hqId = String(ZC_BATTLE_BUILDING_IDS.hq);
    const hqTierHp = findCatalogCard(hqId)?.cyclePerTierValue ?? 0;
    for (const owner of owners) {
        const unit = rosterContext.unitsByOwner[owner];
        if (unit?.buildingLevels) ownerBuildingLevels[owner] = unit.buildingLevels;
        if (unit && (unit.wallId !== undefined || unit.wallSkinId !== undefined)) {
            ownerWallIds[owner] = { wallId: unit.wallId, wallSkinId: unit.wallSkinId };
        }
        const hqHp = validBattleBuildingHp(unit?.heroAttrs?.find(entry => entry.heroId === ZC_BATTLE_BUILDING_IDS.hq)?.attributes.buildingHp, hqId);
        if (hqHp !== undefined) ownerHqMaxHp[owner] = Math.round(hqHp + hqTierHp);
        const mineHp = validBattleBuildingHp(unit?.heroAttrs?.find(entry => entry.heroId === ZC_BATTLE_BUILDING_IDS.mine)?.attributes.buildingHp, mineId);
        const sourceDeck = config.ownerDecks?.[owner] ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
        const monsterCards = owner === ZCOwner.Player || config.pveDefence ? [] : ZC_RUNTIME_CONFIG.snapshot.monsterCards ?? [];
        // 塔防关（`npcDeckFromTeam`）：敌方抽卡池是本地 `npcTeam.npcCard` 的投影，服务端回包里
        // NPC 席位没有 heroIds，走 `buildBattleDeck` 会把英雄卡全滤掉、只剩系统卡。只对非玩家席位放行。
        const keepConfiguredDeck = config.npcDeckFromTeam === true && owner !== ZCOwner.Player;
        const deck = rosterContext.usesServerRoster && !keepConfiguredDeck
            ? buildBattleDeck(sourceDeck, roster[owner] ?? [], unit, monsterCards)
            : sourceDeck;
        const wallSkills = compileOwnerWallSkills(unit, roster[owner] ?? [], deck);
        if (wallSkills) ownerWallSkills[owner] = wallSkills;
        ownerDecks[owner] = mineHp === undefined ? deck
            : deck.map(card => card.id === mineId ? { ...card, baseHp: mineHp } : card);
    }
    const ownerRates = mapClientRosterOwners(rosterContext, (_owner, unit) => ownerRatesOf(unit));
    const ownerDefenceTowers = rosterContext.usesServerRoster
        ? mapClientRosterOwners(rosterContext, (_owner, unit) => unit?.towers ?? [])
        : config.ownerDefenceTowers;
    const aiArtifactIds: Partial<Record<ZCOwner, number>> = {};
    for (const owner of rosterContext.owners) {
        const unit = rosterContext.unitsByOwner[owner];
        if (owner === ZCOwner.Player || !unit || unit.unitType !== ZC_BATTLE_UNIT_TYPE.Robot
            || !(unit.artifactLevel > 0) || !config.rules.carriedArtifacts?.[unit.artifactId]) continue;
        aiArtifactIds[owner] = unit.artifactId;
    }
    // 本方神器**不**并进 `aiArtifactIds`：那张表是「AI 自动施放队列」的输入，`ZCGameModel.aiArtifactFor`
    // 显式把 Player 排除在外；塞进去只会被模型当敌方处理。解锁条件由后端处理，客户端只看服务端本方
    // 席位是否下发了有效的 `artifactId`（> 0），供战斗建屏判 HUD 显隐。
    // 没有服务端席位数据（`usesServerRoster=false`）时保留原值（通常是 `undefined`）—— 不能直接写 0，
    // 那会把单机/自选局的神器按钮一起关掉。
    const playerUnit = rosterContext.unitsByOwner[ZCOwner.Player];
    const playerArtifactId = rosterContext.usesServerRoster
        ? (playerUnit && playerUnit.artifactId > 0 ? playerUnit.artifactId : 0)
        : config.playerArtifactId;
    const playerDeck = ownerDecks.player ?? config.playerDeck;
    const enemyDeck = ownerDecks.enemy ?? config.enemyDeck;
    return {
        config: captureZCMatchConfig(Object.assign({}, config, {
            map: battleMapOf(config, battle, selfRoleId), playerDeck, enemyDeck, ownerDecks, modifiers, ownerRates,
            aiArtifactIds: rosterContext.usesServerRoster ? aiArtifactIds : config.aiArtifactIds,
            ...(playerArtifactId === undefined ? {} : { playerArtifactId }),
            ...(captainSpawnSeconds === undefined ? {} : { captainSpawnSeconds }),
            ownerCaptains: rosterContext.usesServerRoster ? ownerCaptains : config.ownerCaptains,
            ownerBuildingLevels: Object.keys(ownerBuildingLevels).length ? ownerBuildingLevels : undefined,
            ownerWallIds: rosterContext.usesServerRoster ? ownerWallIds : config.ownerWallIds,
            ownerWallSkills: Object.keys(ownerWallSkills).length ? ownerWallSkills : undefined,
            ownerDefenceTowers,
            ownerHqMaxHp: Object.keys(ownerHqMaxHp).length ? ownerHqMaxHp : undefined,
            unitRates: Object.keys(unitRates).length ? unitRates : undefined,
        }), options),
        skipped,
    };
}
