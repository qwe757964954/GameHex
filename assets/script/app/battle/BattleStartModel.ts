import { isUInt32, toCount, toIdString, toPositiveInt } from '../net/RequestGuard';
import { CARD_ROLE_ICON_BY_CLASS, HEAD_ART_ROOT } from '../ArtPaths';
import { type MatchCardData, type MatchPlayerData, MATCH_CARD_SLOTS } from '../matching/MatchTypes';
import { applyHeadArt, createHeadArtResolver, createIconArtResolver, type HeadArtResolver, type HeadRow, type IconRow } from '../HeadArtModel';
import { CARD_LEVEL_ATTR_STAT, type ZCCardLevelAttrs } from '../card/CardLevelAttr';
import { rarityOfTier, ZCCardRarity } from '../zcds/model/ZCCombatCatalog';
import { ZC_ATTACK_TRAIT_ART_KEYS, ZC_CARD_RARITY_ART_KEYS } from '../generated/refGen/ZCConfigEnumMeta';

export const ZC_BATTLE_TYPE_PVP = 1001;

export const ZC_BATTLE_TYPE_RANK_MATCH = 1006;

export const ZC_BATTLE_TYPE_ITEM_BATTLE = 1007;

export const ZC_BATTLE_TYPE_SLG_MONSTER = 1003;
export const ZC_BATTLE_TYPE_SLG_CAMP = 1004;
export const ZC_BATTLE_TYPE_SLG_PLAYER = 1005;
export type IZCSlgBattleType = typeof ZC_BATTLE_TYPE_SLG_MONSTER | typeof ZC_BATTLE_TYPE_SLG_CAMP
    | typeof ZC_BATTLE_TYPE_SLG_PLAYER;

export const ZC_BATTLE_TYPE_CHAPTER = 1002;

export const BATTLE_START_SETTLED = 'battle:start-settled';

export const ZC_BATTLE_BUILDING_IDS = { mine: 2001, hq: 2002 } as const;
export const ZC_BATTLE_CAPTAIN_HERO_ID = 1001;

export interface IZCBattleBuildingLevels {
    readonly mine?: number;
    readonly hq?: number;
    readonly wall?: number;
}

export const ZC_CHAPTER_BATTLE_SUB_CELL = 1;

export const ZC_CHAPTER_BATTLE_SUB_TREASURE = 2;

export function chapterCellBattleParams(chapterId: number, cellId: number): string[] {
    return [String(ZC_CHAPTER_BATTLE_SUB_CELL), String(chapterId), String(cellId)];
}

export function chapterTreasureBattleParams(chapterId: number, cellId: number): string[] {
    return [String(ZC_CHAPTER_BATTLE_SUB_TREASURE), String(chapterId), String(cellId)];
}

export function itemBattleParams(type: number, level: number): string[] {
    return [String(type), String(level)];
}

export enum ZC_BATTLE_UNIT_TYPE {
    Player = 1,
    Robot = 2,
    Monster = 3,
    PlayerCopy = 4,
}

export type ZCBattleUnitType = ZC_BATTLE_UNIT_TYPE;

export interface ZCBattleHero {
    readonly heroId: number;
    readonly level: number;
}

export interface ZCBattleTower {
    readonly towerId: number;
    readonly hp: number;
    readonly attack: number;
    readonly unitSkillIds?: readonly number[];
    readonly level?: number;
}

export interface ZCBattleHeroModifier {
    readonly statId: 'attack' | 'maxHp';
    readonly operation: 'add' | 'addRate';
    readonly value: number;
}

export const ZC_BATTLE_RATE_KEYS = {
    attack: 'levelAttackRatio',
    hp: 'levelHpRatio',
} as const;

export interface IZCBattleRates {
    readonly hpRate?: number;
    readonly attackRate?: number;
}

export interface ZCBattleHeroAttrs {
    readonly heroId: number;
    readonly attributes: Readonly<Partial<ZCCardLevelAttrs>>;
    readonly modifiers?: readonly ZCBattleHeroModifier[];
    readonly rates?: IZCBattleRates;
}

export interface ZCBattleBuffEntry {
    readonly key: string;
    readonly value: string;
    readonly numeric: number | null;
}

export interface ZCBattleBuff {
    readonly source: number;
    readonly entries: readonly ZCBattleBuffEntry[];
}

export interface IZCBattleWallIds {
    readonly wallId?: number;
    readonly wallSkinId?: number;
}

export interface ZCBattleUnit extends IZCBattleWallIds {
    readonly campId: number;
    readonly unitId: number;
    readonly roleId: string;
    readonly serverId: number;
    readonly name: string;
    readonly power: number;
    readonly avatarId: string;
    readonly headFrameId: string;
    readonly gradeId: number;
    readonly gradeScore: number;
    readonly heroIds: readonly number[];
    readonly heroes?: readonly ZCBattleHero[];
    readonly captain?: ZCBattleHero;
    readonly buildingLevels?: IZCBattleBuildingLevels;
    readonly heroAttrs?: readonly ZCBattleHeroAttrs[];
    readonly modifyIds?: readonly number[];
    readonly artifactId: number;
    readonly artifactLevel: number;
    readonly skinId?: number;
    readonly towers?: readonly ZCBattleTower[];
    readonly unitType?: ZCBattleUnitType;
    readonly buffs: readonly ZCBattleBuff[];
}

export interface ZCBattleStart {
    readonly battleId: string;
    readonly seed: string;
    readonly version: string;
    readonly units: readonly ZCBattleUnit[];
    readonly mapInfo?: Readonly<CmdPvpMapInfo>;
}

export interface ZCBattleTeams {
    readonly mine: ZCBattleUnit | null;
    readonly enemy: ZCBattleUnit | null;
}

export function normalizeBattleUnitType(value: unknown): ZCBattleUnitType | undefined {
    const num = toCount(value);
    if (num === ZC_BATTLE_UNIT_TYPE.Player) return ZC_BATTLE_UNIT_TYPE.Player;
    if (num === ZC_BATTLE_UNIT_TYPE.Robot) return ZC_BATTLE_UNIT_TYPE.Robot;
    if (num === ZC_BATTLE_UNIT_TYPE.Monster) return ZC_BATTLE_UNIT_TYPE.Monster;
    if (num === ZC_BATTLE_UNIT_TYPE.PlayerCopy) return ZC_BATTLE_UNIT_TYPE.PlayerCopy;
    return undefined;
}

export function parseBattleBuffEntries(buffs: readonly string[] | null | undefined): ZCBattleBuffEntry[] {
    const list = Array.isArray(buffs) ? buffs : [];
    const entries: ZCBattleBuffEntry[] = [];
    if (list.length % 2 !== 0) {
        console.warn('[BattleStartModel] buff 列表长度为奇数，末位已丢弃', list.length, list[list.length - 1]);
    }
    const pairCount = Math.floor(list.length / 2);
    for (let index = 0; index < pairCount; index += 1) {
        const keyText = list[index * 2];
        const valueText = list[index * 2 + 1];
        const key = typeof keyText === 'string' ? keyText.trim() : '';
        const value = typeof valueText === 'string' ? valueText : String(valueText ?? '');
        if (!key) {
            console.warn('[BattleStartModel] buff key 为空，整对已丢弃', keyText, valueText);
            continue;
        }
        entries.push({ key, value, numeric: toFiniteNumber(value) });
    }
    return entries;
}

function toFiniteNumber(value: string): number | null {
    if (!value.trim()) return null;
    const num = Number(value);
    return Number.isFinite(num) ? num : null;
}

export function parseBattleBuffs(infos: CmdPvpBuffInfo[] | null | undefined): ZCBattleBuff[] {
    const list = Array.isArray(infos) ? infos : [];
    const result: ZCBattleBuff[] = [];
    for (const info of list) {
        if (!info) continue;
        result.push({
            source: toCount(info.source),
            entries: parseBattleBuffEntries(info.buffs),
        });
    }
    return result;
}

export function battleBuffRatio(buffs: readonly ZCBattleBuff[] | null | undefined, key: string): number | null {
    const target = typeof key === 'string' ? key.trim() : '';
    if (!target) return null;
    let result: number | null = null;
    for (const group of Array.isArray(buffs) ? buffs : []) {
        for (const entry of group.entries) {
            if (entry.key !== target || entry.numeric === null) continue;
            result = (result ?? 1) * entry.numeric;
        }
    }
    return result;
}

function normalizeBattleTowers(infos: readonly CmdDefenceTowerInfo[] | null | undefined): ZCBattleTower[] {
    const towers: ZCBattleTower[] = [];
    for (const info of infos ?? []) {
        if (!info || !isUInt32(info.tId) || info.tId === 0
            || !isUInt32(info.hp) || !isUInt32(info.attack)) continue;
        const unitSkillIds = Array.isArray(info.unitSkillIds)
            ? info.unitSkillIds.filter((id): id is number => isUInt32(id) && id > 0)
            : [];
        towers.push({
            towerId: info.tId,
            hp: info.hp,
            attack: info.attack,
            ...(unitSkillIds.length ? { unitSkillIds } : {}),
        });
    }
    return towers;
}

function readBattleWallField(info: CmdBattleUnitInfo, field: 'wallLevel' | 'wallId' | 'wallSkinId'): number | undefined {
    const value = info[field];
    return Object.prototype.hasOwnProperty.call(info, field) && isUInt32(value) ? value : undefined;
}

export function normalizeBattleUnit(info: CmdBattleUnitInfo | null | undefined): ZCBattleUnit | null {
    if (!info) return null;
    const campId = toPositiveInt(info.campId);
    if (campId === null) {
        console.warn('[BattleStartModel] 缺少合法 campId，已跳过', info);
        return null;
    }
    const show = info.showInfo;
    if (!show) {
        console.warn('[BattleStartModel] 缺少 showInfo，已跳过', info);
        return null;
    }
    const roster = normalizeBattleHeroes(info.heroInfos);
    const mine = roster.find((hero) => hero.heroId === ZC_BATTLE_BUILDING_IDS.mine);
    const hq = roster.find((hero) => hero.heroId === ZC_BATTLE_BUILDING_IDS.hq);
    const captain = roster.find((hero) => hero.heroId === ZC_BATTLE_CAPTAIN_HERO_ID);
    const heroes = roster.filter((hero) => hero !== mine && hero !== hq && hero !== captain);
    const wall = readBattleWallField(info, 'wallLevel');
    const wallId = readBattleWallField(info, 'wallId');
    const wallSkinId = readBattleWallField(info, 'wallSkinId');
    const skinId = isUInt32(info.skinId) && info.skinId > 0
        ? info.skinId : undefined;
    return {
        campId,
        unitId: info.unitId,
        roleId: toIdString(show.roleId),
        serverId: show.serverId,
        name: typeof show.name === 'string' ? show.name : '',
        power: show.power,
        avatarId: toIdString(show.img),
        headFrameId: toIdString(show.headFrame),
        gradeId: show.gradeId,
        gradeScore: show.gradeScore,
        heroIds: heroes.map((hero) => hero.heroId),
        heroes,
        ...(captain ? { captain } : {}),
        ...(mine || hq || wall !== undefined ? { buildingLevels: {
            ...(mine ? { mine: mine.level } : {}),
            ...(hq ? { hq: hq.level } : {}),
            ...(wall !== undefined ? { wall } : {}),
        } } : {}),
        artifactId: info.artifactId,
        artifactLevel: info.artifactLevel,
        ...(skinId === undefined ? {} : { skinId }),
        ...(wallId === undefined ? {} : { wallId }),
        ...(wallSkinId === undefined ? {} : { wallSkinId }),
        towers: normalizeBattleTowers(info.towerInfos),
        unitType: normalizeBattleUnitType(info.unitType),
        buffs: parseBattleBuffs(info.buffInfo),
        heroAttrs: parseBattleHeroAttrs(info.attrs),
        modifyIds: (info.modifyList ?? []).map(toPositiveInt).filter((id) => id !== null),
    };
}

interface IZCBattleHeroAttrAccumulator {
    readonly attributes: { -readonly [K in keyof ZCCardLevelAttrs]?: number };
    readonly rates: { -readonly [K in keyof IZCBattleRates]?: number };
    readonly modifiers: Map<string, ZCBattleHeroModifier>;
}

const BATTLE_HERO_MODIFIER_STATS: Readonly<Record<string, Pick<ZCBattleHeroModifier, 'statId' | 'operation'>>> = {
    'attack.add': { statId: 'attack', operation: 'add' },
    'attack.addRate': { statId: 'attack', operation: 'addRate' },
    'maxHp.add': { statId: 'maxHp', operation: 'add' },
    'maxHp.addRate': { statId: 'maxHp', operation: 'addRate' },
};

export function parseBattleHeroAttrs(infos: CmdPvpHeroAttrInfo[] | null | undefined): ZCBattleHeroAttrs[] {
    const heroes = new Map<number, IZCBattleHeroAttrAccumulator>();
    for (const info of Array.isArray(infos) ? infos : []) {
        if (!info) continue;
        const heroId = toPositiveInt(info.heroId);
        if (heroId === null) continue;
        for (const attr of Array.isArray(info.attrs) ? info.attrs : []) {
            if (!attr) continue;
            const attrId = typeof attr.attrId === 'string' ? attr.attrId.trim() : '';
            const key = Object.prototype.hasOwnProperty.call(CARD_LEVEL_ATTR_STAT, attrId)
                ? CARD_LEVEL_ATTR_STAT[attrId] : undefined;
            const modifier = key || !Object.prototype.hasOwnProperty.call(BATTLE_HERO_MODIFIER_STATS, attrId)
                ? undefined : BATTLE_HERO_MODIFIER_STATS[attrId];
            const rateKey = attrId === ZC_BATTLE_RATE_KEYS.attack ? 'attackRate'
                : attrId === ZC_BATTLE_RATE_KEYS.hp ? 'hpRate' : undefined;
            const statId = key ?? modifier?.statId;
            const value = typeof attr.value === 'string' && attr.value.trim() !== '' ? Number(attr.value) : NaN;
            const valid = rateKey ? value >= 0 && (rateKey === 'attackRate' || value > 0)
                : statId && (modifier?.operation === 'addRate' || statId === 'attack' || value !== 0);
            if (!valid || !Number.isFinite(value)) {
                console.warn('[BattleStartModel] 无效英雄属性，已跳过', heroId, attr);
                continue;
            }
            const entry = heroes.get(heroId) ?? { attributes: {}, modifiers: new Map<string, ZCBattleHeroModifier>(), rates: {} };
            if (rateKey) {
                entry.rates[rateKey] = value;
            } else if (key) {
                const previous = entry.attributes[key];
                if (previous !== undefined && previous !== value) {
                    console.warn('[BattleStartModel] 同一绝对值属性重复下发，后值覆盖前值',
                        heroId, attrId, previous, value);
                }
                entry.attributes[key] = value;
            } else if (modifier) {
                const modifierValue = modifier.operation === 'addRate' ? value / 100 : value;
                const previous = entry.modifiers.get(attrId);
                if (previous && previous.value !== modifierValue) {
                    console.warn('[BattleStartModel] 同一增量属性重复下发，仅保留后值',
                        heroId, attrId, previous.value, modifierValue);
                }
                entry.modifiers.set(attrId, { statId: modifier.statId, operation: modifier.operation, value: modifierValue });
            }
            heroes.set(heroId, entry);
        }
    }
    const parsed = Array.from(heroes, ([heroId, entry]) => ({
        heroId,
        attributes: entry.attributes,
        ...(entry.modifiers.size ? { modifiers: Array.from(entry.modifiers.values()) } : {}),
        ...(Object.keys(entry.rates).length ? { rates: entry.rates } : {}),
    }));
    const overlapped: string[] = [];
    for (const hero of parsed) {
        for (const modifier of hero.modifiers ?? []) {
            if (modifier.operation === 'add' && hero.attributes[modifier.statId] !== undefined) {
                overlapped.push(`${hero.heroId}:${modifier.statId}.add`);
            }
        }
    }
    if (overlapped.length) {
        console.warn('[BattleStartModel] 绝对值与绝对增量同时下发，add 将被绝对值覆盖',
            overlapped.length, overlapped.join(','));
    }
    return parsed;
}

export function normalizeBattleStart(rsp: CmdStartBattleRspMsg | null | undefined): ZCBattleStart | null {
    if (!rsp) return null;
    const code = toCount(rsp.code);
    if (code !== 1) {
        console.warn('[BattleStartModel] 开始战斗失败，code =', code);
        return null;
    }
    const battleId = typeof rsp.battleId === 'string' ? rsp.battleId : '';
    if (!battleId) {
        console.warn('[BattleStartModel] 缺少 battleId，已丢弃', rsp);
        return null;
    }
    const units = normalizeBattleUnits(rsp.unitInfos);
    if (units.length === 0) {
        console.warn('[BattleStartModel] 没有可用战斗单元，已丢弃', rsp);
        return null;
    }
    const mapInfo = rsp.mapInfo;
    if (mapInfo && (typeof mapInfo.id !== 'string' || !mapInfo.id.trim()
        || typeof mapInfo.name !== 'string' || !isUInt32(mapInfo.version)
        || (mapInfo.resourcePoints != null && !Array.isArray(mapInfo.resourcePoints))
        || (mapInfo.unitHomeIndexes != null && !Array.isArray(mapInfo.unitHomeIndexes))
        || (mapInfo.resourcePoints ?? []).some(point => !point || !isUInt32(point.row)
            || !isUInt32(point.column) || !isUInt32(point.groupId) || !isUInt32(point.resourceId))
        || (mapInfo.unitHomeIndexes ?? []).some(home => !home || !isUInt32(home.unitId)
            || home.unitId === 0 || !isUInt32(home.homeIndex)))) {
        console.warn('[BattleStartModel] 本局地图快照无效，已丢弃', mapInfo);
        return null;
    }
    return {
        battleId,
        seed: toIdString(rsp.seed),
        version: typeof rsp.version === 'string' ? rsp.version : '',
        units,
        ...(mapInfo ? { mapInfo: {
            id: mapInfo.id, name: mapInfo.name, version: mapInfo.version,
            resourcePoints: (mapInfo.resourcePoints ?? []).map(point => ({ ...point })),
            unitHomeIndexes: (mapInfo.unitHomeIndexes ?? []).map(home => ({ ...home })),
        } } : {}),
    };
}

export function normalizeBattleUnits(infos: CmdBattleUnitInfo[] | null | undefined): readonly ZCBattleUnit[] {
    const result = new Map<number, ZCBattleUnit>();
    for (const info of infos ?? []) {
        const unit = normalizeBattleUnit(info);
        if (!unit) continue;
        result.set(unit.campId, unit);
    }
    return Array.from(result.values()).sort((a, b) => a.campId - b.campId);
}

export function normalizeHeroIds(heroInfos: CmdPvpHeroInfo[] | null | undefined): number[] {
    return normalizeBattleHeroes(heroInfos).map((hero) => hero.heroId);
}

export function normalizeBattleHeroes(heroInfos: CmdPvpHeroInfo[] | null | undefined): ZCBattleHero[] {
    const levels = new Map<number, number>();
    for (const info of heroInfos ?? []) {
        if (!info) continue;
        const heroId = toPositiveInt(info.heroId);
        if (heroId === null) continue;
        const level = toPositiveInt(info.level) ?? 1;
        levels.set(heroId, Math.max(levels.get(heroId) ?? 1, level));
    }
    return Array.from(levels, ([heroId, level]) => ({ heroId, level }));
}

export function findBattleSelfUnit<T extends { readonly roleId: string; readonly unitType?: number }>(
    units: readonly T[], selfRoleId: string | null | undefined,
): T | undefined {
    if (!selfRoleId) return undefined;
    return units.find(unit => unit.roleId === selfRoleId && unit.unitType === ZC_BATTLE_UNIT_TYPE.Player)
        ?? units.find(unit => unit.roleId === selfRoleId && unit.unitType !== ZC_BATTLE_UNIT_TYPE.PlayerCopy);
}

export function splitBattleUnits(units: readonly ZCBattleUnit[], selfRoleId?: string): ZCBattleTeams {
    const self = findBattleSelfUnit(units, selfRoleId);
    if (self) {
        return { mine: self, enemy: units.find((unit) => unit.campId !== self.campId) ?? null };
    }
    if (units.length > 1 && selfRoleId) {
        console.warn(
            '[BattleStartModel] 本机 roleId 未命中，退回 campId 升序区分敌我', selfRoleId, units,
        );
    }
    return { mine: units[0] ?? null, enemy: units[1] ?? null };
}

export interface GradeRow {
    gradeId?: unknown;
    gradeName?: unknown;
}

export interface ArtifactRow {
    artifactId?: unknown;
    name?: unknown;
    icon?: unknown;
}

export interface MatchCardRow {
    id?: unknown;
    traits?: { camp?: unknown; attack?: unknown } | null;
    rarity?: unknown;
    headIcon?: unknown;
}

export interface MatchCardInfo {
    readonly rarity: MatchCardData['rarity'];
    readonly roleIcon: string;
    readonly headIcon: string;
    readonly headRoot: string;
}

export type { HeadArtResolver, HeadRow, IconRow } from '../HeadArtModel';

export interface MatchProfileLookup {
    gradeName(gradeId: number): string;
    artifactName(artifactId: number): string;
    artifactIcon(artifactId: number): string;
    allArtifactIcons(): string[];
    cardInfo(heroId: number): MatchCardInfo | null;
    headArt: HeadArtResolver;
}

export function buildMatchProfileLookup(
    gradeRows: readonly GradeRow[] | null | undefined,
    artifactRows: readonly ArtifactRow[] | null | undefined,
    headRows?: readonly HeadRow[] | null,
    iconRows?: readonly IconRow[] | null,
    cardRows?: readonly MatchCardRow[] | null,
): MatchProfileLookup {
    const grades = new Map<number, string>();
    for (const row of gradeRows ?? []) {
        if (!row) continue;
        const id = toCount(row.gradeId);
        const name = typeof row.gradeName === 'string' ? row.gradeName : '';
        if (id <= 0 || !name) continue;
        grades.set(id, name);
    }
    const artifacts = new Map<number, string>();
    const artifactIcons = new Map<number, string>();
    for (const row of artifactRows ?? []) {
        if (!row) continue;
        const id = toCount(row.artifactId);
        const name = typeof row.name === 'string' ? row.name : '';
        const icon = typeof row.icon === 'string' ? row.icon : '';
        if (id <= 0) continue;
        if (name) artifacts.set(id, name);
        if (icon) artifactIcons.set(id, icon);
    }
    const icons = createIconArtResolver(iconRows);
    const cardInfos = new Map<number, MatchCardInfo>();
    for (const row of cardRows ?? []) {
        if (!row) continue;
        const id = toCount(row.id);
        if (id <= 0) continue;
        const attack = Number(row.traits?.attack);
        const headKey = typeof row.headIcon === 'string' ? row.headIcon : '';
        const head = headKey ? icons.resolve(headKey) : null;
        if (!head) continue;
        const tier = Number(row.rarity);
        const rarity = (Number.isFinite(tier) ? rarityOfTier(tier) : undefined) ?? ZCCardRarity.Blue;
        cardInfos.set(id, {
            rarity: ZC_CARD_RARITY_ART_KEYS[rarity] as MatchCardData['rarity'],
            roleIcon: CARD_ROLE_ICON_BY_CLASS[ZC_ATTACK_TRAIT_ART_KEYS[attack as 1 | 2 | 3 | 4]] ?? '',
            headIcon: head.art,
            headRoot: HEAD_ART_ROOT,
        });
    }
    return {
        gradeName: (gradeId: number): string => grades.get(toCount(gradeId)) ?? '',
        artifactName: (artifactId: number): string => artifacts.get(toCount(artifactId)) ?? '',
        artifactIcon: (artifactId: number): string => artifactIcons.get(toCount(artifactId)) ?? '',
        allArtifactIcons: (): string[] => Array.from(new Set(artifactIcons.values())),
        cardInfo: (heroId: number): MatchCardInfo | null => cardInfos.get(toCount(heroId)) ?? null,
        headArt: createHeadArtResolver(headRows, iconRows),
    };
}

function buildMatchCards(unit: ZCBattleUnit, lookup: MatchProfileLookup): readonly MatchCardData[] {
    const cards: MatchCardData[] = [];
    for (const hero of unit.heroes ?? []) {
        if (cards.length >= MATCH_CARD_SLOTS) break;
        const info = lookup.cardInfo(hero.heroId);
        if (!info) continue;
        cards.push({
            id: String(hero.heroId),
            rarity: info.rarity,
            roleIcon: info.roleIcon,
            headIcon: info.headIcon,
            headRoot: info.headRoot,
            level: hero.level,
        });
    }
    return cards;
}

export function applyUnitToPlayerView(
    base: MatchPlayerData,
    unit: ZCBattleUnit | null,
    lookup?: MatchProfileLookup | null,
): MatchPlayerData {
    if (!unit) return base;
    const next: MatchPlayerData = { ...base };
    if (lookup) {
        const cards = buildMatchCards(unit, lookup);
        if (cards.length) next.cards = cards;
    }
    if (unit.artifactId === 0) {
        next.artifactName = '';
        next.artifactIcon = '';
    }
    if (unit.name) next.name = unit.name;
    if (unit.power > 0) next.power = unit.power;
    if (unit.gradeScore > 0) next.trophy = unit.gradeScore;
    const rank = lookup ? lookup.gradeName(unit.gradeId) : '';
    if (rank) next.rank = rank;
    const artifact = lookup ? lookup.artifactName(unit.artifactId) : '';
    if (artifact) next.artifactName = artifact;
    const artifactIcon = lookup ? lookup.artifactIcon(unit.artifactId) : '';
    if (artifactIcon) next.artifactIcon = artifactIcon;
    applyHeadArt(next, unit.avatarId, lookup?.headArt);
    return next;
}
