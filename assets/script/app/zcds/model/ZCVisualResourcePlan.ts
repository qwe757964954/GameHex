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
//  冰山陨落（急冻瓜 68024）的 27 帧序列帧壳。
// 这一条被外部进程抹掉过一次 —— 后果是「区域照常结算、天上一片空白」，
//  而且一条错都不报（`effects` 是每帧 push 出来的静默开关）。
//  `zcds-batch62-freeze-deer` ④ 守着它。
import { zcIceSlamPathsForUnit } from './ZCIceSlamFx';

export interface IZCVisualDependency {
    readonly unitId: string;
    readonly details: unknown;
}

/** 只识别目录中真实存在的单位 ID，保守保留技能、召唤和替换模型传递依赖。*/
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

/** 纯计算本局模型与特效清单；不加载资源，不读取全局目录。*/
export function buildZCVisualResourcePlan<T extends ZCVisualUnit>(
    all: readonly T[],
    adapters: {
        readonly skillPlans?: readonly {
            readonly enabled: boolean;
            readonly unitId: string;
            /** 行为键：代码级表现（闪现 / 光环 / 落雷 / 陷阱等）由目录按它取路径。*/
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

    // 行为技能在 pvpSkill 里没有造型槽；按 unit + behaviorKey 收一次，路径从目录取。
    const behaviorKeysByUnit = new Map<string, Set<string>>();
    for (const plan of adapters.skillPlans ?? []) {
        if (!plan.enabled || !plan.behaviorKey) continue;
        const keys = behaviorKeysByUnit.get(plan.unitId) ?? new Set<string>();
        keys.add(plan.behaviorKey);
        behaviorKeysByUnit.set(plan.unitId, keys);
    }

    // 普攻、命中附加、强化与副轨技能均可能携带独立表现，行为组按目录定义顺序追加并去重。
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
            // 落地打击特效路径不在常规 behavior 组中，需单独从自身光环落地覆盖表收集以确保预加载命中。
            for (const key of behaviorKeys) paths.push(zcSelfAuraLandingPath(key, unit.unitId));
        }
        // 追踪导弹的弹体 / 爆炸只在目录的按单位表里登记，pvpSkill 任何一行都不携带。
        paths.push(...zcEffectMissilePathsForUnit(unit.unitId));
        // 收集弹道雨命中爆炸特效路径，确保子弹到达落点后可正常起爆。
        paths.push(...zcBulletRainImpactPathsForUnit(unit.unitId));
        // 技能范围指示白环同理：只在 `ZCSkillRangeRingFx` 的按单位名单里（戈壁狂箭 / 冰山陨落 /
        // 篮球火 三张卡），配置行的造型槽里没有它。
        paths.push(...zcRangeRingPathsForUnit(unit.unitId));
        // 收集破阵术专属单位弹体覆盖路径，避免出现无贴图隐形投枪。
        paths.push(...zcLanceEffectPrefabPathsForUnit(unit.unitId));
        // 收集投掷陷阱飞行阶段专属美术路径，确保投出过程与地面陷阱表现完整。
        paths.push(...zcTrapFlightPathsForUnit(unit.unitId));
        // 收集区域消散爆点特效路径，保证区域自然结束时可正常触发散场爆炸。
        paths.push(...zcZoneExpirePathsForUnit(unit.unitId));
        // 冰山陨落：整段表现是一条 27 帧序列帧（`holdVisual` 已关掉持续光环那张图），
        // prefab 路径只在 `ZCIceSlamFx` 的按单位名单里 —— 配表任何一行都不携带它。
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
