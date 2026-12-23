import {
    compileZCTowerPassivePlans, resolveZCTowerPassiveBonuses, selectZCTowerPassivePlans,
    type ZCModifierCatalogs,
} from '../zcds/model/ZCModifierRuntime';

export const TOWER_SLOTS = [1, 2] as const;
export type TowerSlot = (typeof TOWER_SLOTS)[number];
export type FormationSlotIds = readonly [number, number];

export interface FormationSaveOp {
    readonly id: number;
    readonly index: 0 | TowerSlot;
}

export interface FormationDraftUpdate {
    readonly slotIds: FormationSlotIds;
    readonly selectedId: number;
    readonly status: 'deployed' | 'removed' | 'locked' | 'full' | 'empty' | 'invalid';
}
/** 防御塔可执行动作。 */
export enum TowerAction {
    Activate = 'activate',
    Level = 'level',
    Grade = 'grade',
    Remove = 'remove',
    Deploy = 'deploy',
}

export interface TowerConfig {
    readonly id: number;
    readonly guardsName: string;
    readonly sortId: number;
    readonly piece: number;
    readonly number: number;
    readonly qualityID: number;
    readonly towerSprite?: string;
    readonly atkBase?: number;
    readonly hpBase?: number;
    readonly starRate?: number;
    readonly attribute1?: string;
    readonly attribute2?: string;
    readonly attribute3?: string;
    readonly exSkillId?: readonly number[];
}

export interface TowerLevel {
    readonly level: number;
    readonly costItemId: number;
    readonly costNum: number;
    readonly costGold: number;
    readonly entryValue1?: number;
    readonly entryValue2?: number;
    readonly entryValue3?: number;
}

export interface TowerGrade {
    readonly id: number;
    readonly qualityLevel: number;
    readonly quality?: number;
    readonly cost: number;
    readonly qualityName: string;
    readonly inherit?: number;
    readonly entryName1?: number;
    readonly entryName2?: number;
    readonly entryName3?: number;
    readonly skillOpen?: readonly number[];
}

export interface TowerCardState {
    readonly id: number;
    readonly name: string;
    readonly frame: string;
    readonly level: number;
    readonly stars: number;
    readonly slot: number;
    readonly pieceId: number;
    readonly pieces: number;
    readonly activationCost: number;
    readonly skill: string;
    readonly effect: string;
    readonly skillDesc: string;
    readonly quality: number;
    readonly qualityName: string;
    readonly atkBase: number;
    readonly hpBase: number;
    readonly starRate: number;
    readonly attrName: string;
    readonly nextQualityName: string;
    readonly nextEntryDelta: number;
    readonly nextInheritDelta: number;
    readonly curEntry1: number;
    readonly inherit: number;
    readonly nextInherit: number;
    readonly hasNextGrade: boolean;
    readonly nextQuality: number;
    readonly attrNames: readonly [string, string, string];
    readonly attrNow: readonly [number, number, number];
    readonly attrNextGrade: readonly [number, number, number];
    readonly attrNextLevel: readonly [number, number, number];
    readonly skillCount: number;
    readonly skillOpen: readonly number[];
    readonly canActivate: boolean;
    readonly upgrade: TowerLevel | undefined;
    readonly gradeCost: number | undefined;
}

export interface TowerViewState {
    readonly cards: readonly TowerCardState[];
    readonly selected: TowerCardState;
    readonly slots: readonly (TowerCardState | undefined)[];
    readonly formationSlots: readonly (TowerCardState | undefined)[];
    readonly items: ReadonlyMap<string, number>;
    readonly gold: number;
    readonly coin: number;
}

export interface TowerFormationAction {
    readonly state: TowerViewState;
    readonly action: TowerAction.Deploy | TowerAction.Remove | undefined;
    readonly slot: TowerSlot | undefined;
}

export function formatSkillEffect(effect: string): { readonly text: string; readonly locked: boolean } {
    const unlockLevel = effect.match(/^(\d+)\s*级解锁$/);
    return unlockLevel ? { text: `Lv.${unlockLevel[1]} 解锁`, locked: true } : { text: effect, locked: false };
}

export function towerQualityFrameIndex(quality: number): number {
    if (quality >= 5) return 3;
    if (quality === 4) return 2;
    if (quality === 3) return 1;
    return 0;
}

export function formatTowerBadgeText(tower: TowerCardState): string {
    if (tower.level <= 0) return '激活后获得';
    const skillEffect = formatSkillEffect(tower.effect);
    return skillEffect.text || tower.skill || '已激活';
}

export function resolveFormationCardAction(state: TowerViewState, index: number): TowerFormationAction {
    const card = state.cards[index];
    if (!card) return { state, action: undefined, slot: undefined };
    const selected = { ...state, selected: card };
    const slot = TOWER_SLOTS.find((_, slotIndex) => !state.slots[slotIndex]);
    const action = card.level > 0 && !card.slot && slot !== undefined ? TowerAction.Deploy : undefined;
    return { state: selected, action, slot: action ? slot : undefined };
}

export function resolveFormationSlotAction(state: TowerViewState, index: number): TowerFormationAction {
    const occupant = state.slots[index];
    if (occupant) {
        return { state: { ...state, selected: occupant }, action: TowerAction.Remove, slot: undefined };
    }
    const slot = TOWER_SLOTS[index];
    const action = state.selected.level > 0 && slot !== undefined ? TowerAction.Deploy : undefined;
    return { state, action, slot };
}

export function currentFormationSlotIds(state: TowerViewState): FormationSlotIds {
    return [state.formationSlots[0]?.id ?? 0, state.formationSlots[1]?.id ?? 0];
}

export function toggleFormationDraftCard(state: TowerViewState, index: number): FormationDraftUpdate {
    const cur = currentFormationSlotIds(state);
    const card = state.cards[index];
    if (!card) return { slotIds: cur, selectedId: state.selected.id, status: 'invalid' };
    if (card.level <= 0) return { slotIds: cur, selectedId: card.id, status: 'locked' };
    const existingIdx = cur.indexOf(card.id);
    if (existingIdx >= 0) {
        const next: [number, number] = [cur[0], cur[1]];
        next[existingIdx] = 0;
        return { slotIds: next, selectedId: card.id, status: 'removed' };
    }
    const emptyIdx = cur.indexOf(0);
    if (emptyIdx < 0) return { slotIds: cur, selectedId: card.id, status: 'full' };
    const next: [number, number] = [cur[0], cur[1]];
    next[emptyIdx] = card.id;
    return { slotIds: next, selectedId: card.id, status: 'deployed' };
}

export function applyFormationDraftSlot(state: TowerViewState, slotIndex: number): FormationDraftUpdate {
    const cur = currentFormationSlotIds(state);
    if (slotIndex < 0 || slotIndex >= TOWER_SLOTS.length) {
        return { slotIds: cur, selectedId: state.selected.id, status: 'invalid' };
    }
    const occupantId = cur[slotIndex];
    if (occupantId > 0) {
        const next: [number, number] = [cur[0], cur[1]];
        next[slotIndex] = 0;
        return { slotIds: next, selectedId: occupantId, status: 'removed' };
    }
    if (state.selected.level > 0 && !cur.includes(state.selected.id)) {
        const next: [number, number] = [cur[0], cur[1]];
        next[slotIndex] = state.selected.id;
        return { slotIds: next, selectedId: state.selected.id, status: 'deployed' };
    }
    return { slotIds: cur, selectedId: state.selected.id, status: 'empty' };
}

export function planFormationSaveOps(
    serverSlots: readonly (TowerCardState | undefined)[],
    draftSlotIds: FormationSlotIds,
): readonly FormationSaveOp[] {
    const ops: FormationSaveOp[] = [];
    for (let i = 0; i < TOWER_SLOTS.length; i += 1) {
        const oldId = serverSlots[i]?.id ?? 0;
        if (oldId > 0 && draftSlotIds[i] !== oldId) {
            ops.push({ id: oldId, index: 0 });
        }
    }
    for (let i = 0; i < TOWER_SLOTS.length; i += 1) {
        const newId = draftSlotIds[i];
        if (newId > 0 && (serverSlots[i]?.id ?? 0) !== newId) {
            ops.push({ id: newId, index: TOWER_SLOTS[i] });
        }
    }
    return ops;
}

export function buildTowerView(
    configs: readonly TowerConfig[], levels: readonly TowerLevel[], grades: readonly TowerGrade[],
    catalog: ZCModifierCatalogs, towers: readonly Readonly<CmdTowerDefence>[], selectedId: number,
    items: ReadonlyMap<string, number>, gold: number, coin = 0, draftSlotIds?: FormationSlotIds,
): TowerViewState {
    const cards = configs.map(config => {
        const owned = towers.find(tower => tower.id === config.id && tower.level > 0);
        const level = owned?.level ?? 0;
        const stars = owned?.curQuality ?? 0;
        const pieces = items.get(String(config.piece)) ?? 0;
        const plans = compileZCTowerPassivePlans(config.id, catalog.adapters.skillPlans);
        const bonuses = resolveZCTowerPassiveBonuses(selectZCTowerPassivePlans(plans, { level }));
        const firstPlan = plans[0];
        const activePlans = selectZCTowerPassivePlans(plans, { level });
        const activePlan = activePlans[activePlans.length - 1] ?? firstPlan;
        const skillRow = catalog.adapters.skillPlans.find(row => row.modifierId === firstPlan?.modifierId);
        const descRow = catalog.adapters.skillPlans.find(row => row.modifierId === activePlan?.modifierId);
        const skill = skillRow?.skillName ?? '';
        const skillDesc = descRow?.description ?? skillRow?.description ?? '';
        const grade = grades.find(row => row.id === config.qualityID && row.qualityLevel === Math.max(1, stars));
        const nextGrade = owned
            ? grades.find(row => row.id === config.qualityID && row.qualityLevel === stars + 1)
            : undefined;
        const effect = bonuses.maxHpRate ? percent('生命', bonuses.maxHpRate)
            : bonuses.attackRate ? percent('攻击', bonuses.attackRate)
                : bonuses.damageRate ? percent('伤害', bonuses.damageRate)
                    : plans.length ? `${plans[0].unlockHeroLevel} 级解锁` : '';
        const upgrade = owned && levels.some(row => row.level === level + 1)
            ? levels.find(row => row.level === level) : undefined;
        const baseLevel = owned ? level : 1;
        const levelRow = levels.find(row => row.level === baseLevel);
        const nextLevelRow = owned ? levels.find(row => row.level === level + 1) : undefined;
        const gradeCost = nextGrade ? grade?.cost : undefined;
        const curEntry1 = grade?.entryName1 ?? 0;
        const nextEntryDelta = nextGrade ? Math.max(0, (nextGrade.entryName1 ?? 0) - curEntry1) : 0;
        const nextInheritDelta = nextGrade ? Math.max(0, (nextGrade.inherit ?? 0) - (grade?.inherit ?? 0)) : 0;
        const attrNow = towerEntryValues(grade, levelRow);
        const attrNextGrade = nextGrade ? towerEntryValues(nextGrade, levelRow) : attrNow;
        const attrNextLevel = nextLevelRow ? towerEntryValues(grade, nextLevelRow) : attrNow;
        return {
            id: config.id, name: config.guardsName, frame: towerSpriteOf(config), level, stars,
            slot: owned?.battle ?? 0, pieceId: config.piece, pieces, activationCost: config.number, skill, effect,
            skillDesc, quality: grade?.quality ?? 2, qualityName: grade?.qualityName ?? '',
            atkBase: config.atkBase ?? 0, hpBase: config.hpBase ?? 0, starRate: config.starRate ?? 0,
            attrName: config.attribute1 ?? '攻击力', nextQualityName: nextGrade?.qualityName ?? '',
            nextEntryDelta, nextInheritDelta, curEntry1,
            inherit: grade?.inherit ?? 0, nextInherit: nextGrade?.inherit ?? grade?.inherit ?? 0,
            hasNextGrade: !!nextGrade, nextQuality: nextGrade?.quality ?? grade?.quality ?? 2,
            attrNames: [config.attribute1 ?? '攻击力', config.attribute2 ?? '全队攻击加成', config.attribute3 ?? ''] as const,
            attrNow, attrNextGrade, attrNextLevel,
            skillCount: config.exSkillId?.length ?? 0, skillOpen: grade?.skillOpen ?? [],
            canActivate: !owned && pieces >= config.number,
            upgrade, gradeCost,
        };
    });
    const selected = cards.find(card => card.id === selectedId) ?? cards.find(card => card.slot === 1) ?? cards[0];
    const slots = TOWER_SLOTS.map(slot => cards.find(card => card.slot === slot));
    const formationSlots = draftSlotIds
        ? draftSlotIds.map(id => (id > 0 ? cards.find(card => card.id === id && card.level > 0) : undefined))
        : slots;
    return { cards, selected, slots, formationSlots, items, gold, coin };
}

function percent(label: string, rate: number): string {
    return `${label} +${Number((rate * 100).toFixed(2))}%`;
}

function towerEntryValues(grade: TowerGrade | undefined, level: TowerLevel | undefined): readonly [number, number, number] {
    return [
        (grade?.entryName1 ?? 0) + (level?.entryValue1 ?? 0),
        (grade?.entryName2 ?? 0) + (level?.entryValue2 ?? 0),
        (grade?.entryName3 ?? 0) + (level?.entryValue3 ?? 0),
    ];
}

export function canPerformTowerAction(state: TowerViewState, action: TowerAction, slot?: TowerSlot): boolean {
    const tower = state.selected;
    switch (action) {
        case TowerAction.Activate: return tower.canActivate;
        case TowerAction.Level: {
            const cost = tower.upgrade;
            return !!cost && (state.items.get(String(cost.costItemId)) ?? 0) >= cost.costNum && state.gold >= cost.costGold;
        }
        case TowerAction.Grade: return tower.gradeCost !== undefined && tower.pieces >= tower.gradeCost;
        case TowerAction.Remove: return tower.slot > 0;
        case TowerAction.Deploy: return tower.level > 0 && slot !== undefined && !state.slots[slot - 1];
    }
}

export enum TowerGrowthTab {
    Grade = 'grade',
    Level = 'level',
}

export interface TowerGrowthAttribute {
    readonly name: string;
    readonly now: number;
    readonly next: number;
    readonly compare: boolean;
}

export interface TowerGrowthMaterial {
    readonly frameIndex: number;
    readonly icon: TowerGrowthIcon;
    readonly owned: number;
    readonly cost: number;
    readonly text: string;
    readonly enough: boolean;
}

export type TowerGrowthIcon = 'piece' | 'blueprint' | 'gold';

export interface TowerGrowthView {
    readonly tab: TowerGrowthTab;
    readonly owned: boolean;
    readonly towerId: number;
    readonly name: string;
    readonly frame: string;
    readonly level: number;
    readonly stars: number;
    readonly quality: number;
    readonly nextQuality: number;
    readonly hasNextGrade: boolean;
    readonly inheritCompare: boolean;
    readonly inherit: number;
    readonly nextInherit: number;
    readonly bonus: TowerGrowthAttribute | null;
    readonly skills: readonly boolean[];
    readonly materials: readonly TowerGrowthMaterial[];
    readonly actionLabel: string;
    readonly maxed: boolean;
    readonly canAction: boolean;
}

function growthMaterial(frameIndex: number, icon: TowerGrowthIcon, owned: number, cost: number): TowerGrowthMaterial {
    return { frameIndex, icon, owned, cost, text: `${owned}/${cost}`, enough: owned >= cost };
}

function growthBonus(tower: TowerCardState, now: readonly number[], next: readonly number[], compare: boolean): TowerGrowthAttribute | null {
    for (let i = 0; i < 3; i += 1) {
        if (!now[i] && !next[i]) continue;
        return { name: tower.attrNames[i], now: now[i], next: next[i], compare: compare && now[i] !== next[i] };
    }
    return null;
}

/** 防御塔升品/升级弹窗的纯展示数据：继承攻击力、防御塔加成、解锁技能与消耗材料。 */
export function buildTowerGrowthView(state: TowerViewState, tab: TowerGrowthTab): TowerGrowthView {
    const tower = state.selected;
    const owned = tower.level > 0;
    const resolved = tab === TowerGrowthTab.Level && owned ? TowerGrowthTab.Level : TowerGrowthTab.Grade;
    if (resolved === TowerGrowthTab.Level) {
        const maxed = !tower.upgrade;
        const materials: TowerGrowthMaterial[] = [];
        if (tower.upgrade) {
            const cost = tower.upgrade;
            materials.push(growthMaterial(2, 'blueprint', state.items.get(String(cost.costItemId)) ?? 0, cost.costNum));
            materials.push(growthMaterial(3, 'gold', state.gold, cost.costGold));
        }
        return {
            tab: resolved, owned, towerId: tower.id, name: tower.name, frame: tower.frame, level: tower.level,
            stars: tower.stars, quality: tower.quality, nextQuality: tower.quality, hasNextGrade: false,
            inheritCompare: false, inherit: tower.inherit, nextInherit: tower.inherit,
            bonus: growthBonus(tower, tower.attrNow, tower.attrNextLevel, !!tower.upgrade),
            skills: [], materials,
            actionLabel: maxed ? '已满级' : '升级', maxed, canAction: !maxed && canPerformTowerAction(state, TowerAction.Level),
        };
    }
    if (!owned) {
        const skills = Array.from({ length: tower.skillCount }, () => true);
        return {
            tab: TowerGrowthTab.Grade, owned: false, towerId: tower.id, name: tower.name, frame: tower.frame, level: 0,
            stars: 0, quality: tower.quality, nextQuality: tower.quality, hasNextGrade: false,
            inheritCompare: false, inherit: tower.inherit, nextInherit: tower.nextInherit,
            bonus: growthBonus(tower, tower.attrNow, tower.attrNow, false),
            skills, materials: [growthMaterial(2, 'piece', tower.pieces, tower.activationCost)],
            actionLabel: '激活', maxed: false, canAction: canPerformTowerAction(state, TowerAction.Activate),
        };
    }
    const maxed = !tower.hasNextGrade || tower.gradeCost === undefined;
    const materials: TowerGrowthMaterial[] = [];
    if (!maxed) materials.push(growthMaterial(2, 'piece', tower.pieces, tower.gradeCost ?? 0));
    const skills = Array.from({ length: tower.skillCount }, (_, index) => tower.skillOpen.includes(index + 1));
    return {
        tab: TowerGrowthTab.Grade, owned: true, towerId: tower.id, name: tower.name, frame: tower.frame,
        level: tower.level, stars: tower.stars, quality: tower.quality, nextQuality: tower.nextQuality,
        hasNextGrade: tower.hasNextGrade, inheritCompare: tower.hasNextGrade && tower.nextInherit !== tower.inherit,
        inherit: tower.inherit, nextInherit: tower.nextInherit,
        bonus: growthBonus(tower, tower.attrNow, tower.attrNextGrade, tower.hasNextGrade),
        skills, materials,
        actionLabel: maxed ? '已满品' : '升品', maxed, canAction: !maxed && canPerformTowerAction(state, TowerAction.Grade),
    };
}

/** guards 的 model 和 head 是角色资源，塔图与对局建筑共用 tower-<id>。 */
export function towerSpriteOf(tower: Pick<TowerConfig, 'id' | 'towerSprite'>): string {
    return tower.towerSprite || `tower-${tower.id}`;
}

export function validTowerList(towers: readonly Readonly<CmdTowerDefence>[]): boolean {
    const ids = new Set<number>();
    const occupied = new Set<number>();
    for (const tower of towers) {
        if (!tower || !Number.isSafeInteger(tower.id) || tower.id < 1 || ids.has(tower.id)
            || !Number.isSafeInteger(tower.level) || tower.level < 0
            || !Number.isSafeInteger(tower.curQuality) || tower.curQuality < 0
            || (tower.level === 0 && (tower.curQuality !== 0 || tower.battle !== 0))
            || (tower.level > 0 && tower.curQuality === 0)
            || (tower.battle !== 0 && tower.battle !== 1 && tower.battle !== 2)
            || occupied.has(tower.battle)) return false;
        ids.add(tower.id);
        if (tower.battle) occupied.add(tower.battle);
    }
    return true;
}
