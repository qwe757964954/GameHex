import { type ZCAttackProfile, type ZCDeckBonuses, type ZCDeckCard, type ZCUnitDefinition, rarityDisplayName, rarityRank, ZC_CARD_TYPE_NAMES, ZCCardType, ZCCombatEventType, ZCSkillTrigger } from './ZCCombatCatalog';
import type { ZCRuntimeRules } from './ZCGameRuntimeConfig';
import type { IZCRuntimeCatalogs } from './ZCRuntimeConfigStore';
import { ZCCombatSystem } from './systems/ZCCombatSystem';

export enum ZCTestKapaiIssueLevel {
    Error = 'error',
    Warn = 'warn',
}

export interface ITestKapaiIssue {
    readonly level: ZCTestKapaiIssueLevel;

    readonly scope: string;
    readonly detail: string;
}

export function formatZCTestKapaiIssue(issue: ITestKapaiIssue): string {
    return `[${issue.level === ZCTestKapaiIssueLevel.Error ? '错误' : '提示'}] ${issue.scope}：${issue.detail}`;
}

export interface ITestKapaiStageLayout {

    readonly viewScale: number;

    readonly scaleOptions: readonly number[];

    readonly groundOffsetY: number;

    readonly unitOffsetX: number;

    readonly targetOffsetX: number;

    readonly effectOffsetY: number;
    readonly gridColor: string;
    readonly gridFillColor: string;
    readonly guideColor: string;
    readonly loadingColor: string;
    readonly errorColor: string;
}

export interface ITestKapaiPalette {
    readonly background: string;
    readonly panel: string;
    readonly panelAlt: string;
    readonly button: string;
    readonly buttonActive: string;
    readonly buttonDisabled: string;
    readonly text: string;
    readonly muted: string;
    readonly accent: string;
    readonly danger: string;
}

export interface ITestKapaiDebugDefaults {
    readonly modelScale: number;
    readonly effectScale: number;
    readonly damageRate: number;
}

export interface ITestKapaiDamageTestConfig {
    readonly targetMaxHp: number;
    readonly targetName: string;
}

export interface ITestKapaiConfig {
    readonly stage: ITestKapaiStageLayout;
    readonly palette: ITestKapaiPalette;
    readonly debug: ITestKapaiDebugDefaults;
    readonly damageTest: ITestKapaiDamageTestConfig;
}

class ConfigReader {
    constructor(private readonly root: Record<string, unknown>, private readonly issues: ITestKapaiIssue[]) {}

    section(key: string): Record<string, unknown> {
        const value = this.root[key];
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            this.fail(key, `缺少配置段（应为对象）`);
            return {};
        }
        return value as Record<string, unknown>;
    }

    positive(obj: Record<string, unknown>, section: string, key: string): number {
        const value = obj[key];
        if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
            this.fail(`${section}.${key}`, `应为正数，实际 ${describe(value)}`);
            return 0;
        }
        return value;
    }

    number(obj: Record<string, unknown>, section: string, key: string): number {
        const value = obj[key];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            this.fail(`${section}.${key}`, `应为有限数值，实际 ${describe(value)}`);
            return 0;
        }
        return value;
    }

    color(obj: Record<string, unknown>, section: string, key: string): string {
        const value = obj[key];
        if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) {
            this.fail(`${section}.${key}`, `应为 #RRGGBB 或 #RRGGBBAA，实际 ${describe(value)}`);
            return '';
        }
        return value;
    }

    text(obj: Record<string, unknown>, section: string, key: string): string {
        const value = obj[key];
        if (typeof value !== 'string' || value.length === 0) {
            this.fail(`${section}.${key}`, `应为非空字符串，实际 ${describe(value)}`);
            return '';
        }
        return value;
    }

    scaleOptions(obj: Record<string, unknown>, section: string, key: string): readonly number[] {
        const value = obj[key];
        if (!Array.isArray(value) || value.length < 2) {
            this.fail(`${section}.${key}`, `至少两档倍率，实际 ${describe(value)}`);
            return [];
        }
        const options: number[] = [];
        for (let index = 0; index < value.length; index += 1) {
            const entry = value[index];
            if (typeof entry !== 'number' || !Number.isFinite(entry) || entry <= 0) {
                this.fail(`${section}.${key}[${index}]`, `应为正数，实际 ${describe(entry)}`);
                continue;
            }
            options.push(entry);
        }
        if (!options.some((entry) => Math.abs(entry - 1) < 1e-6)) {
            this.fail(`${section}.${key}`, `缺少 1.0（战场 1:1）档，无法核对实战尺寸`);
        }
        return options;
    }

    private fail(scope: string, detail: string): void {
        this.issues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `配置 / ${scope}`, detail });
    }
}

function describe(value: unknown): string {
    if (value === undefined) return 'undefined（缺失）';
    if (value === null) return 'null';
    if (typeof value === 'string') return `"${value}"`;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (Array.isArray(value)) return `数组(${value.length})`;
    return typeof value;
}

export function parseZCTestKapaiConfig(raw: unknown): { config: ITestKapaiConfig; issues: ITestKapaiIssue[] } {
    const issues: ITestKapaiIssue[] = [];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        issues.push({ level: ZCTestKapaiIssueLevel.Error, scope: '配置', detail: `配置文件不是对象：${describe(raw)}` });
        return { config: EMPTY_TEST_KAPAI_CONFIG, issues };
    }
    const root = raw as Record<string, unknown>;
    const reader = new ConfigReader(root, issues);
    const stage = reader.section('stage');
    const palette = reader.section('palette');
    const debug = reader.section('debug');
    const damageTest = reader.section('damageTest');

    const config: ITestKapaiConfig = {
        stage: {
            viewScale: reader.positive(stage, 'stage', 'viewScale'),
            scaleOptions: reader.scaleOptions(stage, 'stage', 'scaleOptions'),
            groundOffsetY: reader.number(stage, 'stage', 'groundOffsetY'),
            unitOffsetX: reader.number(stage, 'stage', 'unitOffsetX'),
            targetOffsetX: reader.number(stage, 'stage', 'targetOffsetX'),
            effectOffsetY: reader.number(stage, 'stage', 'effectOffsetY'),
            gridColor: reader.color(stage, 'stage', 'gridColor'),
            gridFillColor: reader.color(stage, 'stage', 'gridFillColor'),
            guideColor: reader.color(stage, 'stage', 'guideColor'),
            loadingColor: reader.color(stage, 'stage', 'loadingColor'),
            errorColor: reader.color(stage, 'stage', 'errorColor'),
        },
        palette: {
            background: reader.color(palette, 'palette', 'background'),
            panel: reader.color(palette, 'palette', 'panel'),
            panelAlt: reader.color(palette, 'palette', 'panelAlt'),
            button: reader.color(palette, 'palette', 'button'),
            buttonActive: reader.color(palette, 'palette', 'buttonActive'),
            buttonDisabled: reader.color(palette, 'palette', 'buttonDisabled'),
            text: reader.color(palette, 'palette', 'text'),
            muted: reader.color(palette, 'palette', 'muted'),
            accent: reader.color(palette, 'palette', 'accent'),
            danger: reader.color(palette, 'palette', 'danger'),
        },
        debug: {
            modelScale: reader.positive(debug, 'debug', 'modelScale'),
            effectScale: reader.positive(debug, 'debug', 'effectScale'),
            damageRate: reader.positive(debug, 'debug', 'damageRate'),
        },
        damageTest: {
            targetMaxHp: reader.positive(damageTest, 'damageTest', 'targetMaxHp'),
            targetName: reader.text(damageTest, 'damageTest', 'targetName'),
        },
    };

    if (config.stage.unitOffsetX === config.stage.targetOffsetX) {
        issues.push({
            level: ZCTestKapaiIssueLevel.Error,
            scope: '配置 / stage',
            detail: `unitOffsetX 与 targetOffsetX 相同（${config.stage.unitOffsetX}），模型会压在靶子上`,
        });
    }
    return { config, issues };
}

export const EMPTY_TEST_KAPAI_CONFIG: ITestKapaiConfig = Object.freeze({
    stage: {
        viewScale: 0, scaleOptions: [], groundOffsetY: 0, unitOffsetX: 0, targetOffsetX: 0,
        effectOffsetY: 0, gridColor: '', gridFillColor: '', guideColor: '',
        loadingColor: '', errorColor: '',
    },
    palette: {
        background: '', panel: '', panelAlt: '', button: '',
        buttonActive: '', buttonDisabled: '', text: '', muted: '',
        accent: '', danger: '',
    },
    debug: { modelScale: 0, effectScale: 0, damageRate: 0 },
    damageTest: { targetMaxHp: 0, targetName: '' },
});

export class ZCTestKapaiRound {
    paused = false;
    private maxHp = 0;
    private _elapsed = 0;
    private _totalDamage = 0;
    private _castCount = 0;
    private _targetHp = 0;

    get elapsed(): number {
        return this._elapsed;
    }

    get totalDamage(): number {
        return this._totalDamage;
    }

    get castCount(): number {
        return this._castCount;
    }

    get targetHp(): number {
        return this._targetHp;
    }

    restart(maxHp: number): void {
        this.maxHp = maxHp;
        this._targetHp = maxHp;
        this._elapsed = 0;
        this._totalDamage = 0;
        this._castCount = 0;
        this.paused = false;
    }

    advance(dt: number): void {
        if (!this.paused) this._elapsed += dt;
    }

    hit(damage: number): { before: number; after: number; broke: boolean } | null {
        if (this.paused) return null;
        const before = this._targetHp;
        const after = Math.max(0, before - damage);
        const broke = after === 0;
        this._targetHp = broke ? this.maxHp : after;
        this._totalDamage += damage;
        this._castCount += 1;
        return { before, after, broke };
    }
}

export enum ZCTestKapaiSkillKind {
    Basic = 'basic',
    Empowered = 'empowered',
    Secondary = 'secondary',
}

export interface ITestKapaiStat {
    readonly label: string;
    readonly value: string;

    readonly source: string;
}

export interface ITestKapaiDamageFactors {
    readonly attack: number;
    readonly tier: number;

    readonly counter: number;
    readonly global: number;
    readonly skillRate: number;
}

export interface ITestKapaiSkill {
    readonly kind: ZCTestKapaiSkillKind;
    readonly skillId: number;
    readonly name: string;
    readonly mode: string;

    readonly cooldownSeconds: number;

    readonly attacksRequired: number;

    readonly damageRate: number;

    readonly damage: number;

    readonly tier: number;
    readonly attack: number;

    readonly factors: ITestKapaiDamageFactors;

    readonly areaRadius: number;

    readonly triggerText: string;

    readonly detail: string;

    readonly effectPrefabPath: string;
}

export interface ITestKapaiCard {
    readonly id: string;
    readonly name: string;
    readonly typeLabel: string;
    readonly rarityLabel: string;
    readonly rarityColorIndex: number;

    readonly iconName: string;

    readonly playable: boolean;

    readonly prefabSize: number;

    readonly unitPrefabPath: string;

    readonly attackRange: number;

    readonly attackInterval: number;

    readonly definition: ZCUnitDefinition | null;
    readonly stats: readonly ITestKapaiStat[];
    readonly skills: readonly ITestKapaiSkill[];

    readonly issues: readonly ITestKapaiIssue[];
}

export interface ITestKapaiCatalog {
    readonly cards: readonly ITestKapaiCard[];
    readonly issues: readonly ITestKapaiIssue[];

    readonly hiddenCount: number;
}

export interface ITestKapaiCatalogOptions {

    readonly includeBuildings?: boolean;
}

function neutralBonuses(): ZCDeckBonuses {
    return {
        activeBonds: [],
        unitHpMultiplier: 1,
        unitAttackMultiplier: 1,
        moveSpeedMultiplier: 1,
        towerAttackMultiplier: 1,
        incomeBonus: 0,
        spawnIntervalMultiplier: 1,
        unitRangeMultiplier: 1,
        attackSpeedMultiplier: 1,
        damageTakenMultiplier: 1,
    };
}

function modeText(mode: ZCCombatEventType): string {
    if (mode === ZCCombatEventType.Melee) return '近战';
    if (mode === ZCCombatEventType.Projectile) return '弹道';
    if (mode === ZCCombatEventType.Area) return '范围';
    return String(mode);
}

function triggerTextOf(profile: ZCAttackProfile): string {
    if (profile.trigger === ZCSkillTrigger.everyNAttacks) {
        return profile.empoweredEvery ? `每 ${profile.empoweredEvery} 次普攻` : '每 N 次普攻（未配置次数）';
    }
    if (profile.trigger === ZCSkillTrigger.everySeconds) {
        return profile.cooldown ? `每 ${profile.cooldown} 秒` : '每 X 秒（未配置间隔）';
    }
    return profile.empoweredEvery ? `每 ${profile.empoweredEvery} 次普攻` : '——';
}

function detailOf(profile: ZCAttackProfile): string {
    const parts: string[] = [];
    if (profile.areaRadius) parts.push(`半径 ${profile.areaRadius}`);
    if (profile.durationSeconds) parts.push(`持续 ${profile.durationSeconds}s`);
    if (profile.waves) parts.push(`${profile.waves} 波`);
    if (profile.slowRatio) parts.push(`减速 ${Math.round(profile.slowRatio * 100)}%`);
    if (profile.projectileSpeed) parts.push(`弹速 ${profile.projectileSpeed}`);
    if (profile.onHitStatusId) parts.push(`附加 ${profile.onHitStatusId}`);
    if (!parts.length) parts.push('单体');
    return parts.join(' · ');
}

function formatNumber(value: number): string {
    if (!Number.isFinite(value)) return String(value);
    if (Number.isInteger(value)) return String(value);
    return String(Math.round(value * 100) / 100);
}

function statOrNull(label: string, value: number | undefined, source: string): ITestKapaiStat | null {
    if (value === undefined || !Number.isFinite(value)) return null;
    return { label, value: formatNumber(value), source };
}

function skillOf(
    kind: ZCTestKapaiSkillKind,
    profile: ZCAttackProfile,
    gate: ZCAttackProfile,
    unit: ZCUnitDefinition,
    rules: Readonly<ZCRuntimeRules>,
    tier: number,
    issues: ITestKapaiIssue[],
    cardName: string,
): ITestKapaiSkill {
    const rate = profile.damageRate === undefined ? 1 : profile.damageRate;
    if (!Number.isFinite(rate) || rate <= 0) {
        issues.push({
            level: ZCTestKapaiIssueLevel.Warn,
            scope: `卡牌[${cardName}] / pvpSkill[${profile.skillId}].damageRate`,
            detail: `应为正数，实际 ${describe(profile.damageRate)}；伤害按 1 倍显示`,
        });
    }
    const cooldown = gate.cooldown === undefined ? 0 : gate.cooldown;
    if (!Number.isFinite(cooldown) || cooldown < 0) {
        issues.push({
            level: ZCTestKapaiIssueLevel.Warn,
            scope: `卡牌[${cardName}] / pvpSkill[${gate.skillId}].cooldown`,
            detail: `应为非负数，实际 ${describe(gate.cooldown)}`,
        });
    }

    const every = gate.empoweredEvery === undefined ? 0 : gate.empoweredEvery;
    let cooldownSeconds = 0;
    let attacksRequired = 0;
    if (kind === ZCTestKapaiSkillKind.Basic) {
        cooldownSeconds = Number.isFinite(unit.attackInterval) && unit.attackInterval > 0 ? unit.attackInterval : 0;
    } else if (kind === ZCTestKapaiSkillKind.Empowered && gate.trigger === ZCSkillTrigger.everyNAttacks && every > 0) {
        attacksRequired = Math.max(0, Math.floor(every));
    } else if (kind === ZCTestKapaiSkillKind.Empowered) {
        cooldownSeconds = Number.isFinite(cooldown) && cooldown > 0 ? cooldown : 0;
    } else {
        cooldownSeconds = Number.isFinite(profile.cooldown) && profile.cooldown > 0 ? profile.cooldown : 0;
    }
    if (kind === ZCTestKapaiSkillKind.Empowered && gate.trigger === ZCSkillTrigger.everyNAttacks && every <= 0) {
        issues.push({
            level: ZCTestKapaiIssueLevel.Warn,
            scope: `卡牌[${cardName}] / pvpSkill[${gate.skillId}].empoweredEvery`,
            detail: `按次数触发但次数为空（${describe(gate.empoweredEvery)}），按钮会退化成无门槛可连点`,
        });
    }

    const counter = 1;
    const factors: ITestKapaiDamageFactors = {
        attack: unit.attack,
        tier: 1 + (tier - 1) * rules.unitAttackPerTier,
        counter,
        global: rules.combatDamageMultiplier,
        skillRate: Number.isFinite(rate) && rate > 0 ? rate : 1,
    };
    const damage = ZCCombatSystem.unitDamage(
        { tier, neutralReinforcement: false },
        unit,
        neutralBonuses(),
        counter,
        rules,
        factors.skillRate,
    );
    return {
        kind,
        skillId: profile.skillId,
        name: profile.name,
        mode: modeText(profile.mode),
        cooldownSeconds,
        attacksRequired,
        damageRate: factors.skillRate,
        damage,
        tier,
        attack: unit.attack,
        factors,
        areaRadius: Number.isFinite(profile.areaRadius) && profile.areaRadius > 0 ? profile.areaRadius : 0,
        triggerText: triggerTextOf(gate),
        detail: detailOf(profile),
        effectPrefabPath: typeof profile.effectPrefabPath === 'string' ? profile.effectPrefabPath.trim() : '',
    };
}

export function factorsOfSkill(skill: ITestKapaiSkill, rateMultiplier = 1): ITestKapaiDamageFactors {
    const rate = Number.isFinite(rateMultiplier) && rateMultiplier > 0 ? rateMultiplier : 1;
    return { ...skill.factors, skillRate: skill.damageRate * rate };
}

export function damageOfSkill(
    skill: ITestKapaiSkill,
    definition: ZCUnitDefinition,
    rules: Readonly<ZCRuntimeRules>,
    rateMultiplier = 1,
): number {
    return ZCCombatSystem.unitDamage(
        { tier: skill.tier, neutralReinforcement: false },
        definition,
        neutralBonuses(),
        1,
        rules,
        factorsOfSkill(skill, rateMultiplier).skillRate,
    );
}

export function buildZCTestKapaiCatalog(
    catalogs: Readonly<IZCRuntimeCatalogs>,
    options: ITestKapaiCatalogOptions = {},
): ITestKapaiCatalog {
    const issues: ITestKapaiIssue[] = [];
    const rules = catalogs.rules;
    if (!rules) {
        issues.push({ level: ZCTestKapaiIssueLevel.Error, scope: '运行时配置', detail: 'rules 缺失（pvpGlobal 未装载）' });
        return { cards: [], issues, hiddenCount: 0 };
    }
    const sourceCards = catalogs.cards ?? [];
    const units = catalogs.units;
    if (!units) {
        issues.push({ level: ZCTestKapaiIssueLevel.Error, scope: '运行时配置', detail: 'units 缺失（pvpCard / pvpSkill 未编译）' });
    }
    if (!sourceCards.length) {
        issues.push({ level: ZCTestKapaiIssueLevel.Error, scope: '运行时配置', detail: 'pvpCard 没有任何已启用卡牌' });
    }
    const cards: ITestKapaiCard[] = [];
    let hiddenCount = 0;
    for (const card of sourceCards) {

        if (!options.includeBuildings && isBuildingCard(card.type)) {
            hiddenCount += 1;
            continue;
        }
        const cardIssues: ITestKapaiIssue[] = [];
        cards.push(buildCard(card, units, rules, cardIssues, issues));
    }
    if (!cards.length) {
        issues.push({
            level: ZCTestKapaiIssueLevel.Error,
            scope: '运行时配置',
            detail: hiddenCount > 0
                ? `过滤掉 ${hiddenCount} 张建筑卡后没有可展示的兵种卡（pvpCard 里没有已启用的兵营卡？）`
                : '没有可展示的卡牌',
        });
    }
    return { cards, issues, hiddenCount };
}

function isBuildingCard(type: ZCDeckCard['type']): boolean {
    return type === ZCCardType.Mine || type === ZCCardType.Tower
        || type === ZCCardType.Wall || type === ZCCardType.Hq;
}

function buildCard(
    card: ZCDeckCard,
    units: ReadonlyMap<string, ZCUnitDefinition> | undefined,
    rules: Readonly<ZCRuntimeRules>,
    cardIssues: ITestKapaiIssue[],
    globalIssues: ITestKapaiIssue[],
): ITestKapaiCard {
    const name = typeof card.name === 'string' ? card.name : '';
    if (!name) {
        cardIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${card.id}] / pvpCard.name`, detail: '名字为空，无法在切换栏标识这张卡' });
        globalIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${card.id}]`, detail: 'pvpCard.name 缺失' });
    }
    const typeLabel = ZC_CARD_TYPE_NAMES[card.type] ?? String(card.type);
    const rarityLabel = rarityDisplayName(card.rarity);
    if (!rarityLabel) {
        cardIssues.push({ level: ZCTestKapaiIssueLevel.Warn, scope: `卡牌[${name || card.id}] / pvpCard.rarity`, detail: `未知品级 "${card.rarity}"，按最低档取色` });
    }
    const tier = Math.max(1, rarityRank(card.rarity));
    const unit = card.unitId && units ? units.get(card.unitId) : undefined;

    const stats: ITestKapaiStat[] = [];
    const skills: ITestKapaiSkill[] = [];

    if (card.type === ZCCardType.Barracks || card.unitId) {
        if (!card.unitId) {
            cardIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${name}] / pvpCard.unitId`, detail: '兵营卡没有 unitId，无法取到兵种定义' });
        } else if (!unit) {
            cardIssues.push({
                level: ZCTestKapaiIssueLevel.Error,
                scope: `卡牌[${name}] / pvpCard.unitId`,
                detail: `unitId=${card.unitId} 在已编译兵种目录中不存在（检查 pvpCard.unitPrefabPath / unitSkillId）`,
            });
        }
    }

    if (unit) {
        if (!Number.isFinite(unit.attack) || unit.attack < 0) {
            cardIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${name}] / pvpCard.unitAttack`, detail: `应为非负数，实际 ${describe(unit.attack)}` });
        }
        if (!Number.isFinite(unit.maxHp) || unit.maxHp <= 0) {
            cardIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${name}] / pvpCard.unitMaxHp`, detail: `应为正数，实际 ${describe(unit.maxHp)}` });
        }
        for (const entry of [
            statOrNull('普攻伤害', unit.attack, 'pvpCard.unitAttack'),
            statOrNull('生命', unit.maxHp, 'pvpCard.unitMaxHp'),
            statOrNull('攻击间隔', unit.attackInterval, 'pvpCard.unitAttackInterval'),
            statOrNull('射程', unit.attackRange, 'pvpCard.unitAttackRange'),
            statOrNull('出兵周期', card.cycleSeconds, 'pvpCard.soilderAddTime'),
            statOrNull('每周期产量', card.cycleBaseValue, 'pvpCard.cycleBaseValue'),
            statOrNull('美术体型', unit.prefabSize, 'pvpCard.prefabSize'),
        ]) {
            if (entry) stats.push(entry);
        }
        skills.push(skillOf(ZCTestKapaiSkillKind.Basic, unit.attackProfile, unit.attackProfile, unit, rules, tier, cardIssues, name || card.id));
        if (unit.empoweredProfile) {
            skills.push(skillOf(ZCTestKapaiSkillKind.Empowered, unit.empoweredProfile, unit.attackProfile, unit, rules, tier, cardIssues, name || card.id));
        }
        if (unit.secondaryProfile) {
            skills.push(skillOf(ZCTestKapaiSkillKind.Secondary, unit.secondaryProfile, unit.secondaryProfile, unit, rules, tier, cardIssues, name || card.id));
        }
    } else {
        for (const entry of [
            statOrNull('建筑耐久', card.baseHp, 'pvpCard.baseHp'),
            statOrNull('建造耗时', card.buildSeconds, 'pvpCard.buildSeconds'),
            statOrNull('产金周期', card.cycleSeconds, 'pvpCard.goldDigTime'),
            statOrNull('每次产金', card.buildDigGoldNum, 'pvpCard.buildDigGoldNum'),
            statOrNull('每品级耐久', card.cyclePerTierValue, 'pvpCard.cyclePerTierValue'),
        ]) {
            if (entry) stats.push(entry);
        }
        if (!stats.length) {
            cardIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${name || card.id}]`, detail: '既没有兵种定义、也没有任何建筑数值列' });
        }
    }

    if (!stats.length) {
        globalIssues.push({ level: ZCTestKapaiIssueLevel.Error, scope: `卡牌[${name || card.id}]`, detail: '没有任何可展示的数值行' });
    }

    return {
        id: card.id,
        name: name || card.id,
        typeLabel,
        rarityLabel: rarityLabel || '未知',

        rarityColorIndex: Math.max(0, Math.min(4, tier)),
        iconName: (card.headIcon ?? card.buildIcon ?? '').trim(),
        playable: !!unit && skills.length > 0,
        prefabSize: unit && Number.isFinite(unit.prefabSize) && unit.prefabSize > 0 ? unit.prefabSize : 1,
        unitPrefabPath: typeof card.unitPrefabPath === 'string' ? card.unitPrefabPath.trim() : '',
        attackRange: unit && Number.isFinite(unit.attackRange) && unit.attackRange > 0 ? unit.attackRange : 0,
        attackInterval: unit && Number.isFinite(unit.attackInterval) && unit.attackInterval > 0 ? unit.attackInterval : 0,
        definition: unit ?? null,
        stats,
        skills,
        issues: cardIssues,
    };
}
