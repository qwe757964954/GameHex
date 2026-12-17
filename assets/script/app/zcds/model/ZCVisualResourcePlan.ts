import type { ZCUnitDefinition } from './ZCCombatCatalog';
import type { ZCCompiledModifierLoadout } from './ZCModifierRuntime';
import {
    ZC_EFFECT_BEHAVIOR_SPECS,
    ZC_EFFECT_PATHS,
    zcEffectMissilePathsForUnit,
    zcEffectPathsForBehavior,
    zcRangeRingPathsForUnit,
    zcSelfAuraLandingPath,
} from './ZCEffectCatalog';
import { zcLanceEffectPrefabPathsForUnit } from './ZCLanceFx';
import { zcTrapFlightPathsForUnit } from './ZCTrapFx';
import { zcZoneExpirePathsForUnit } from './ZCZoneExpireFx';
import { zcBulletRainImpactPathsForUnit } from './ZCProjectileDropCurve';

import { zcIceSlamPathsForUnit } from './ZCIceSlamFx';

export interface IZCVisualDependency {
    readonly unitId: string;
    readonly details: unknown;
}

export function resolveZCVisualUnitIds(
    knownIds: readonly string[],
    heroIds: readonly number[],
    dependencies: readonly IZCVisualDependency[],
): ReadonlySet<string> {
    const known = new Set(knownIds);
    const required = new Set(heroIds.map(String).filter((id) => known.has(id)));
    const visit = (value: unknown): void => {
        if (typeof value === 'string' || typeof value === 'number') {
            if (known.has(String(value))) required.add(String(value));
        } else if (Array.isArray(value)) {
            for (const entry of value) visit(entry);
        } else if (value && typeof value === 'object') {
            for (const entry of Object.values(value)) visit(entry);
        }
    };
    for (const unitId of required) {
        for (const dependency of dependencies) if (dependency.unitId === unitId) visit(dependency.details);
    }
    return required;
}

type ZCVisualUnit = Pick<ZCUnitDefinition, 'unitId' | 'prefabPath' | 'captain'> & {
    readonly attackProfile: Pick<ZCUnitDefinition['attackProfile'], 'effectPrefabPath' | 'impactEffectPrefabPath'>;
    readonly empoweredProfile?: Pick<ZCUnitDefinition['attackProfile'], 'effectPrefabPath' | 'impactEffectPrefabPath'>;
    readonly secondaryProfile?: Pick<ZCUnitDefinition['attackProfile'], 'effectPrefabPath'>;
};
type ZCVisualLoadout = Pick<ZCCompiledModifierLoadout, 'targetUnitId'> & {
    readonly textModifiers?: readonly { readonly statId: string; readonly value: string }[];
};

export interface IZCVisualResourcePlanOptions {
    readonly includeCaptain?: boolean;
    readonly extraEffectPaths?: readonly string[];
}

export function buildZCVisualResourcePlan<T extends ZCVisualUnit>(
    all: readonly T[],
    adapters: {
        readonly skillPlans?: readonly {
            readonly enabled: boolean;
            readonly unitId: string;

            readonly behaviorKey?: string;
        }[];
        readonly textOverrides: ReadonlyMap<string, { readonly enabled: boolean; readonly statId: string; readonly value: string }>;
    },
    heroIds?: readonly number[],
    modifiers?: Readonly<Record<string, readonly ZCVisualLoadout[] | undefined>>,
    options?: IZCVisualResourcePlanOptions,
): { readonly units: readonly T[]; readonly effectPaths: readonly string[] } {
    const loadouts = Object.values(modifiers ?? {}).flatMap(items => items ?? []);
    const required = heroIds === undefined ? null : resolveZCVisualUnitIds(all.map(unit => unit.unitId), heroIds, [
        all.map(unit => ({ unitId: unit.unitId, details: unit })),
        (adapters.skillPlans ?? []).filter(plan => plan.enabled).map(plan => ({ unitId: plan.unitId, details: plan })),
        loadouts.map(item => ({ unitId: item.targetUnitId, details: item })),
    ].flat());
    const includeCaptain = options?.includeCaptain !== false;
    const units = required
        ? all.filter(unit => (includeCaptain && unit.captain) || required.has(unit.unitId))
        : all;

    const behaviorKeysByUnit = new Map<string, Set<string>>();
    for (const plan of adapters.skillPlans ?? []) {
        if (!plan.enabled || !plan.behaviorKey) continue;
        const keys = behaviorKeysByUnit.get(plan.unitId) ?? new Set<string>();
        keys.add(plan.behaviorKey);
        behaviorKeysByUnit.set(plan.unitId, keys);
    }

    const effects = new Set(units.flatMap(unit => {
        const paths: Array<string | null | undefined> = [
            unit.captain ? ZC_EFFECT_PATHS.fissionSpawn : undefined,
            unit.attackProfile.effectPrefabPath,
            unit.attackProfile.impactEffectPrefabPath,
            unit.empoweredProfile?.effectPrefabPath,
            unit.empoweredProfile?.impactEffectPrefabPath,
            unit.secondaryProfile?.effectPrefabPath,
        ];
        const behaviorKeys = behaviorKeysByUnit.get(unit.unitId);
        if (behaviorKeys) {
            for (const spec of ZC_EFFECT_BEHAVIOR_SPECS) {
                if (!behaviorKeys.has(spec.behaviorKey)) continue;
                paths.push(...zcEffectPathsForBehavior(spec.behaviorKey, unit.unitId));
            }

            for (const key of behaviorKeys) paths.push(zcSelfAuraLandingPath(key, unit.unitId));
        }

        paths.push(...zcEffectMissilePathsForUnit(unit.unitId));

        paths.push(...zcBulletRainImpactPathsForUnit(unit.unitId));

        paths.push(...zcRangeRingPathsForUnit(unit.unitId));

        paths.push(...zcLanceEffectPrefabPathsForUnit(unit.unitId));

        paths.push(...zcTrapFlightPathsForUnit(unit.unitId));

        paths.push(...zcZoneExpirePathsForUnit(unit.unitId));

        paths.push(...zcIceSlamPathsForUnit(unit.unitId));
        return paths;
    }).filter((path): path is string => !!path));

    if (required === null) {
        for (const override of adapters.textOverrides.values()) {
            if (override.enabled && override.statId === 'model') effects.add(override.value);
        }
    } else {
        for (const loadout of loadouts) {
            if (!required.has(loadout.targetUnitId)) continue;
            for (const modifier of loadout.textModifiers ?? []) {
                if (modifier.statId === 'model') effects.add(modifier.value);
            }
        }
    }
    for (const path of options?.extraEffectPaths ?? []) {
        if (path) effects.add(path);
    }
    return { units, effectPaths: Array.from(effects) };
}
