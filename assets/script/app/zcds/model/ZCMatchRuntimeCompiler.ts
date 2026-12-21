import { applyZCFormulaModifiers } from './ZCModifierEngine';
import { ZCSkillStateMode } from '../../generated/refGen/ZCConfigEnums';
import { type ZCDeckBonuses, type ZCDeckCard, type ZCUnitDefinition, calculateDeckBonuses } from './ZCCombatCatalog';
import { ZCOwner, ZC_OWNER_ORDER } from './ZCMapConfig';
import type { ZCMatchConfig } from './ZCMatchConfig';
import { type ZCCompiledModifierLoadout, type ZCUnitStatPatch, resolveZCUnitCombatStats, shareLineupCritDamage } from './ZCModifierRuntime';
import type { ZCSkillPlanRecord } from './ZCStatSchema';
import { type ZCSkillRuntimeDefinition, appendZCSkillBehaviorKey, ZCSkillRuntimeRegistry, ZC_EMPOWERED_LOCK_PARAM } from './ZCSkillRuntime';
import { skillCastLog, zcSkillCastWatched } from '../ZCSkillCastDiagnostics';

export interface IZCMatchRuntime {
    readonly definitions: ReadonlyMap<string, ZCUnitDefinition>;
    readonly effectiveDefinitions: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCUnitDefinition>>>;
    readonly cards: ReadonlyMap<string, ZCDeckCard>;
    readonly skillRuntime: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCSkillRuntimeDefinition>>>;
    readonly neutralSkillRuntime: ReadonlyMap<string, ZCSkillRuntimeDefinition>;
    readonly legacyAttributes: Readonly<Record<ZCOwner, ReadonlyMap<string, Readonly<Record<string, unknown>>>>>;
    readonly deckBonuses: Readonly<Record<ZCOwner, ZCDeckBonuses>>;

    readonly unitStatPatches: Readonly<Record<ZCOwner, ReadonlyMap<string, ZCUnitStatPatch>>>;
}

function applyOwnerCaptainSkin(
    unit: ZCUnitDefinition,
    owner: ZCOwner,
    config: Readonly<ZCMatchConfig>,
): ZCUnitDefinition {
    if (!unit.captain) return unit;
    const ownerCaptain = config.ownerCaptains?.[owner];
    if (ownerCaptain && !ownerCaptain.enabled) return unit;
    const skinId = ownerCaptain?.skinId;
    if (!skinId) return unit;
    const skin = config.captainSkins?.[String(skinId)];
    if (!skin) return unit;
    return {
        ...unit,
        attackRange: skin.attackRange ?? unit.attackRange,
        attackInterval: skin.attackInterval ?? unit.attackInterval,
        attackProfile: skin.attackProfile ?? unit.attackProfile,
    };
}

export function compileZCMatchRuntime(config: Readonly<ZCMatchConfig>): IZCMatchRuntime {
    const deckFor = (owner: ZCOwner): readonly ZCDeckCard[] => config.ownerDecks?.[owner]
        ?? (owner === ZCOwner.Player ? config.playerDeck : config.enemyDeck);
    const loadoutsFor = (owner: ZCOwner): readonly ZCCompiledModifierLoadout[] => config.modifiers?.[owner]
        ?? (owner === ZCOwner.Player ? [] : config.modifiers?.enemy ?? []);
    const definitions = new Map(config.units.map((unit) => [unit.unitId, unit]));
    const effectiveDefinitions = {} as Record<ZCOwner, ReadonlyMap<string, ZCUnitDefinition>>;
    const unitStatPatches = {} as Record<ZCOwner, ReadonlyMap<string, ZCUnitStatPatch>>;
    const skillRuntime = {} as Record<ZCOwner, ReadonlyMap<string, ZCSkillRuntimeDefinition>>;
    const legacyAttributes = {} as Record<ZCOwner, ReadonlyMap<string, Readonly<Record<string, unknown>>>>;
    const deckBonuses = {} as Record<ZCOwner, ZCDeckBonuses>;
    const cards = new Map<string, ZCDeckCard>();
    const skillRegistry = new ZCSkillRuntimeRegistry();

    for (const owner of ZC_OWNER_ORDER) {
        const loadouts = loadoutsFor(owner);
        const deck = deckFor(owner);
        const ownerDefinitions = new Map<string, ZCUnitDefinition>();
        const ownerPatches = new Map<string, ZCUnitStatPatch>();
        for (const unit of config.units) {
            const resolvedUnit = applyOwnerCaptainSkin(unit, owner, config);
            const { definition, statPatch } = resolveZCUnitCombatStats(
                resolvedUnit, loadouts, config.ownerRates?.[owner], config.unitRates?.[owner]?.[unit.unitId],
            );
            ownerDefinitions.set(unit.unitId, definition);
            ownerPatches.set(unit.unitId, statPatch);
        }
        effectiveDefinitions[owner] = ownerDefinitions;
        unitStatPatches[owner] = shareLineupCritDamage(ownerPatches);
        const typed = loadouts.flatMap((loadout) => loadout.typedModifiers);
        const runtimes = new Map<string, ZCSkillRuntimeDefinition>(skillRegistry
            .compileBindings((config.skillBindings ?? []).filter((binding) => binding.enabled), typed)
            .map((runtime) => [`${runtime.unitId}:${runtime.skillId}`, runtime] as const));

        for (const loadout of loadouts) {
            const unitId = loadout.targetUnitId;
            for (const plan of loadout.skillPlans ?? []) {
                const key = `${unitId}:${plan.pvpSkillId}`;
                if (!runtimes.has(key) && plan.behaviorKey) {
                    runtimes.set(key, skillRegistry.compile({
                        targetUnitId: unitId,
                        pvpSkillId: plan.pvpSkillId,
                        behaviorKey: plan.behaviorKey,
                        stateMode: plan.stateMode,
                    }, typed));
                }
            }
        }
        const parameterOwners = new Map<string, Map<string, number>>();
        for (const loadout of loadouts) {
            const unitId = loadout.targetUnitId;
            for (const plan of loadout.skillPlans ?? []) {
                if (!plan.skillParams && !plan.statusId) continue;
                const key = `${unitId}:${plan.pvpSkillId}`;
                const runtime: ZCSkillRuntimeDefinition = runtimes.get(key) ?? {
                    unitId, skillId: plan.pvpSkillId, behaviorKey: 'skill_params',
                    trigger: 'none', stateMode: ZCSkillStateMode.None, parameters: {},
                };
                let owners = parameterOwners.get(key);
                if (!owners) {
                    owners = new Map();
                    parameterOwners.set(key, owners);
                }
                runtimes.set(key, mergeSkillPlanIntoRuntime(runtime, plan, owners, key));
            }
        }

        for (const loadout of loadouts) {
            if (!loadout.empoweredLocked) continue;
            const key = loadout.empoweredBagKey;
            if (!key) continue;
            const runtime = runtimes.get(key);
            runtimes.set(key, {
                unitId: loadout.targetUnitId,
                skillId: Number(key.slice(key.indexOf(':') + 1)),

                behaviorKey: runtime?.behaviorKey ?? 'skill_params',
                behaviorKeys: runtime?.behaviorKeys ?? Object.freeze([runtime?.behaviorKey ?? 'skill_params']),
                trigger: runtime?.trigger ?? 'none',
                stateMode: runtime?.stateMode ?? ZCSkillStateMode.None,
                ...(runtime?.statusId ? { statusId: runtime.statusId } : {}),
                ...(runtime?.passiveStatusId ? { passiveStatusId: runtime.passiveStatusId } : {}),
                parameters: { ...runtime?.parameters, [ZC_EMPOWERED_LOCK_PARAM]: 1 },
            });
        }
        skillRuntime[owner] = runtimes;

        for (const runtime of runtimes.values()) {
            if (!zcSkillCastWatched(runtime.unitId)) continue;
            skillCastLog('运行时', `${owner} ${runtime.unitId}:${runtime.skillId}`
                + ` behaviorKey=${runtime.behaviorKey ?? 'null'}`
                + ` 参数=${JSON.stringify(runtime.parameters)}`);
        }
        const attributes = new Map<string, Record<string, unknown>>();
        for (const loadout of loadouts) {
            if (!loadout.rawAttributes && !loadout.formulaModifiers?.length) continue;
            const attr = attributes.get(loadout.targetUnitId) ?? {};
            if (loadout.rawAttributes) Object.assign(attr, loadout.rawAttributes);
            if (loadout.formulaModifiers) applyZCFormulaModifiers(attr, loadout.formulaModifiers);
            attributes.set(loadout.targetUnitId, attr);
        }
        legacyAttributes[owner] = attributes;
        deckBonuses[owner] = calculateDeckBonuses(deck, config.bonds);
        for (const card of deck) cards.set(card.id, card);
    }
    for (const card of config.pveDefence?.cards ?? []) {
        if (!cards.has(card.id)) cards.set(card.id, card);
    }

    const neutralSkillRuntime = new Map(skillRegistry.compileBindings((config.skillBindings ?? []).filter(binding => binding.enabled), [])
        .map(runtime => [`${runtime.unitId}:${runtime.skillId}`, runtime] as const));
    return { definitions, effectiveDefinitions, unitStatPatches, cards, skillRuntime, neutralSkillRuntime, legacyAttributes, deckBonuses };
}

const LEGACY_SPLASH_CHAIN_ORDER: ReadonlyMap<string, readonly [number, number]> = new Map([
    ['68015:30241', [101501, 101502]],
    ['68016:30231', [101601, 101602]],
]);
const SPLASH_PARAMETERS = new Set(['splashDamageRate', 'splashRadius', 'splashFalloff']);

function mergeSkillPlanIntoRuntime(
    existing: ZCSkillRuntimeDefinition,
    plan: ZCSkillPlanRecord,
    owners: Map<string, number>,
    runtimeKey: string,
): ZCSkillRuntimeDefinition {
    const parameters = { ...existing.parameters };
    for (const [key, value] of Object.entries(plan.skillParams ?? {})) {
        if (key.startsWith('mix.')) continue;
        const previous = owners.get(key);
        if (previous !== undefined && previous !== plan.skillChainId) {
            const order = SPLASH_PARAMETERS.has(key) ? LEGACY_SPLASH_CHAIN_ORDER.get(runtimeKey) : undefined;

            if (order && order.includes(previous) && order.includes(plan.skillChainId)) {
                if (order[1] === previous) continue;
            } else {
                throw new Error(`[ZCSkillRuntime] ${runtimeKey} parameter ${key}: skill chains ${previous} and ${plan.skillChainId} conflict`);
            }
        }
        parameters[key] = value;
        owners.set(key, plan.skillChainId);
    }
    const statusId = plan.statusId;
    const statusSlot = plan.behaviorKey === 'passive_status' ? 'passiveStatusId' : 'statusId';
    if (statusId) {
        const key = `status:${statusSlot}`;
        const previous = owners.get(key);
        if (previous !== undefined && previous !== plan.skillChainId) {
            throw new Error(`[ZCSkillRuntime] ${runtimeKey} ${statusSlot}: skill chains ${previous} and ${plan.skillChainId} conflict`);
        }
        owners.set(key, plan.skillChainId);
    }
    return {
        ...existing,
        behaviorKeys: appendZCSkillBehaviorKey(existing.behaviorKeys, existing.behaviorKey, plan.behaviorKey),
        parameters,
        ...(statusId ? { [statusSlot]: statusId } : {}),
    };
}
