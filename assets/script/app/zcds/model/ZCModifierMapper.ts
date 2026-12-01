/**
 * skillAttrModifier 到占城 effect 的纯函数翻译层（不依赖 Cocos API）。
 *
 * 将 ZCModifierEngine 输出的指令翻译为强类型判别联合供对局启动与状态系统消费；
 * 中文名称到单位与卡牌编号的解析由外部注入 resolvers，未识别项显式落为 ignored 以便审计。
*/

import type { ZCModifierCommand } from './ZCModifierEngine';


// 占城 effect 判别联合


export type ZCMappedEffectKind =
    | 'statModify'          // 修改或替换属性：直接由引擎写入属性包
    | 'cardToPool'          // 卡牌进卡池：加入初始卡池
    | 'addUnit'             // 添加兵种、武将、近卫或召唤物：单位进入卡池或卡组
    | 'useInitialCard'      // 使用卡牌：添加开局初始卡
    | 'replaceInitialCard'  // 替换初始卡牌：替换开局卡组内容
    | 'initialRecruit'      // 开局招募：对局启动时生成单位
    | 'deployPosition'      // 修改出兵：设置出生位置 bornType
    | 'replaceUnit'         // 修改兵种：执行单位转职或替换
    | 'setSkill'            // 添加技能：覆盖单位普攻或技能
    | 'heroSkill'           // 添加主公技：生成英雄主动技能
    | 'artifactSkill'       // 添加主公技：生成神器技能
    | 'addStatus'           // 状态类效果：交由状态系统 ZCStatusEffect 处理
    | 'ignored';            // 可忽略（塔防遗留 / 表现层 / 脏数据 / 数值在别行）

export interface ZCMappedEffectBase {
    kind: ZCMappedEffectKind;
    /** 来源 modifier id（skillAttrModifier 行 id），全链路溯源。*/
    modifierId: number;
    notes?: string;
}

export type ZCMappedEffect =
    | (ZCMappedEffectBase & { kind: 'statModify'; data: Readonly<Record<string, unknown>> })
    | (ZCMappedEffectBase & { kind: 'cardToPool'; cardName: string })
    | (ZCMappedEffectBase & {
          kind: 'addUnit';
          /** 占城单位 id（= pvpCard 卡行的 `unitId`）；resolvers 无法解析时为 undefined。*/
          unitId?: string;
          unitName?: string;
          /** 招募数量（对应配置表招募字段）。*/
          count?: number;
          /** 技能编号列表，供接入方挂载 ZCAttackProfile 使用。*/
          skillIds?: readonly number[];
      })
    | (ZCMappedEffectBase & { kind: 'useInitialCard'; cardName: string })
    | (ZCMappedEffectBase & { kind: 'replaceInitialCard'; cardName: string })
    | (ZCMappedEffectBase & { kind: 'initialRecruit'; unitName: string; count: number })
    | (ZCMappedEffectBase & { kind: 'deployPosition'; unitName: string; bornType: number })
    | (ZCMappedEffectBase & {
          kind: 'replaceUnit';
          fromUnitName?: string;
          toUnitId?: string;
          toUnitName?: string;
          skillIds?: readonly number[];
      })
    | (ZCMappedEffectBase & { kind: 'setSkill'; unitName?: string; skillId: number })
    | (ZCMappedEffectBase & { kind: 'heroSkill'; skillId: number })
    | (ZCMappedEffectBase & { kind: 'artifactSkill'; skillId: number })
    | (ZCMappedEffectBase & { kind: 'addStatus'; statusName: string; unitName?: string; stacks?: number })
    | (ZCMappedEffectBase & { kind: 'ignored'; reason: string });


// 名称解析器注入（中文名称映射占城编号）


export interface ZCModifierResolvers {
    /** 中文兵种或单位名映射 pvpCard 的 unitId；未命中返回 undefined。*/
    unitIdByName?: (name: string) => string | undefined;
    /** 中文卡名映射 pvpCard.id；未命中返回 undefined。*/
    cardIdByName?: (name: string) => string | undefined;
}


// 配置数据字段读取辅助函数


function asString(value: unknown, key: string): string | undefined {
    return typeof value === 'string' && value ? value : undefined;
}

function asNumberArray(value: unknown): readonly number[] {
    if (!Array.isArray(value)) return [];
    return value.map(Number).filter((item) => Number.isFinite(item));
}

function asNumber(value: unknown): number | undefined {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
}

function asObject(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

/** 保留 kind 字面量类型，使展开后的对象可赋值给 ZCMappedEffect 联合对应成员。*/
function base<K extends ZCMappedEffectKind>(cmd: ZCModifierCommand, kind: K): ZCMappedEffectBase & { kind: K } {
    return { kind, modifierId: cmd.modifierId };
}


// 主映射


/**
 * 将单条修正指令翻译为 0 到多条占城 effect。
 *
 * @param cmd ZCModifierEngine 输出的指令
 * @param resolvers 中文名称映射编号的解析器，缺省时对应编号留为 undefined
*/
export function mapModifierCommand(
    cmd: ZCModifierCommand,
    resolvers: ZCModifierResolvers = {},
): ZCMappedEffect[] {
    const rawData = cmd.data;
    const data = asObject(rawData);
    switch (cmd.type) {
        case '卡牌进卡池': {
            const cardName = asString(data['卡牌'], '卡牌');
            if (!cardName) return [ignored(cmd, '卡牌进卡池缺少 data.卡牌')];
            return [{ ...base(cmd, 'cardToPool'), cardName }];
        }
        case '使用卡牌': {
            const cardName = asString(data['卡牌'], '卡牌');
            if (!cardName) return [ignored(cmd, '使用卡牌缺少 data.卡牌')];
            return [{ ...base(cmd, 'useInitialCard'), cardName }];
        }
        case '替换初始卡牌': {
            const cardName = asString(data['卡牌'], '卡牌');
            if (!cardName) return [ignored(cmd, '替换初始卡牌缺少 data.卡牌')];
            return [{ ...base(cmd, 'replaceInitialCard'), cardName }];
        }
        case '添加兵种':
        case '添加武将':
        case '添加近卫': {
            const unitName = asString(data['兵种'], '兵种');
            const monsterId = asNumber(data['monster']);
            const count = asNumber(data['招募']);
            const skillIds = asNumberArray(data['技能']);
            const resolved = monsterId != null
                ? String(monsterId)
                : (unitName ? resolvers.unitIdByName?.(unitName) : undefined);
            const result: ZCMappedEffect = {
                ...base(cmd, 'addUnit'),
                unitId: resolved,
                unitName,
                count,
                skillIds: skillIds.length ? skillIds : undefined,
                notes: `旧type=${cmd.type}`,
            };
            return [result];
        }
        case '添加召唤物': {
            const unitName = asString(data['兵种'], '兵种');
            const monsterId = asNumber(data['monster']);
            const count = asNumber(data['招募']);
            const skillIds = asNumberArray(data['技能']);
            const resolved = monsterId != null
                ? String(monsterId)
                : (unitName ? resolvers.unitIdByName?.(unitName) : undefined);
            const effects: ZCMappedEffect[] = [{
                ...base(cmd, 'addUnit'),
                unitId: resolved,
                unitName,
                count,
                skillIds: skillIds.length ? skillIds : undefined,
                notes: '召唤物单位',
            }];
            // 召唤物常带「定时消失」状态：一并产出 addStatus，接入方决定是否施加。
            const vanishBuff = asString(data['buff'], 'buff');
            if (vanishBuff) {
                effects.push({ ...base(cmd, 'addStatus'), statusName: vanishBuff, unitName });
            }
            return effects;
        }
        case '修改兵种': {
            const fromUnitName = asString(data['兵种'], '兵种');
            const toUnitName = asString(data['展示兵种'], '展示兵种');
            const monsterId = asNumber(data['monster']);
            const skillIds = asNumberArray(data['技能']);
            const resolved = monsterId != null
                ? String(monsterId)
                : (toUnitName ? resolvers.unitIdByName?.(toUnitName) : undefined);
            return [{
                ...base(cmd, 'replaceUnit'),
                fromUnitName,
                toUnitId: resolved,
                toUnitName,
                skillIds: skillIds.length ? skillIds : undefined,
            }];
        }
        case '添加技能': {
            const unitName = asString(data['兵种'], '兵种');
            const skillIds = asNumberArray(data['技能']);
            if (!skillIds.length) return [ignored(cmd, '添加技能缺少 data.技能')];
            return [{ ...base(cmd, 'setSkill'), unitName, skillId: skillIds[0] }];
        }
        case '添加主公技': {
            const skillIds = asNumberArray(data['技能']);
            if (!skillIds.length) return [ignored(cmd, '添加主公技缺少 data.技能')];
            const skillId = skillIds[0];
            // 拍板：双落点 —— 英雄主动技能 + 神器
            return [
                { ...base(cmd, 'heroSkill'), skillId },
                { ...base(cmd, 'artifactSkill'), skillId },
            ];
        }
        case '开局招募': {
            const unitName = asString(data['兵种'], '兵种');
            const count = asNumber(data['数目']) ?? 1;
            if (!unitName) return [ignored(cmd, '开局招募缺少 data.兵种')];
            return [{ ...base(cmd, 'initialRecruit'), unitName, count }];
        }
        case '修改出兵': {
            const unitName = asString(data['兵种'], '兵种');
            const attr = asObject(data['attr']);
            const bornType = asNumber(attr['bornType']) ?? 0;
            return [{ ...base(cmd, 'deployPosition'), unitName: unitName ?? '', bornType }];
        }
        case '添加兵种buff':
        case '增加buff':
        case '添加兵种buff列表': {
            const effects: ZCMappedEffect[] = [];
            // 列表型：data 直接是数组（[ {buff,兵种}, ... ]）
            if (Array.isArray(rawData)) {
                for (const item of rawData) {
                    const entry = asObject(item);
                    const statusName = asString(entry['buff'], 'buff') ?? asString(entry['buffid'], 'buffid');
                    if (!statusName) {
                        effects.push(ignored(cmd, '添加兵种buff列表存在缺少 buff/buffid 的条目'));
                        continue;
                    }
                    effects.push({
                        ...base(cmd, 'addStatus'),
                        statusName,
                        unitName: asString(entry['兵种'], '兵种'),
                    });
                }
                return effects;
            }
            const statusName = asString(data['buff'], 'buff') ?? String(asNumber(data['buffid']) ?? '');
            if (!statusName) return [ignored(cmd, `${cmd.type}缺少 data.buff/buffid`)];
            return [{
                ...base(cmd, 'addStatus'),
                statusName,
                unitName: asString(data['兵种'], '兵种'),
                notes: cmd.type === '增加buff' ? 'buffid 状态' : undefined,
            }];
        }
        case '修改皮肤': {
            return [ignored(cmd, '表现层（prefabPath 换皮），不阻塞对局逻辑')];
        }
        case '添加拒马buff': {
            return [ignored(cmd, '拒马是塔防专属单位，占城无载体；状态系统建成后可直接复用')];
        }
        case '出场携带': {
            return [ignored(cmd, '伴生单位机制（携带战鹰/猛虎），延后 / 用召唤物表达')];
        }
        case '修改射程': {
            return [ignored(cmd, 'data 无内联数值（射程数值由同 id 的修改属性行承载），接入时按单位定义核对')];
        }
        case '': {
            return [ignored(cmd, '空 type（源头脏数据，modify 无内容）')];
        }
        default:
            return [ignored(cmd, `未识别的 type：${cmd.type}（映射清单未覆盖）`)];
    }
}

function ignored(cmd: ZCModifierCommand, reason: string): ZCMappedEffect {
    return { ...base(cmd, 'ignored'), reason };
}

export type ZCModifierCoverageStatus = 'registered' | 'mapped' | 'ignored' | 'unknown';

export interface ZCModifierCoverageEntry {
    type: string;
    status: ZCModifierCoverageStatus;
    /** ignored 时的理由 / mapped 时的 effect kind 集合。*/
    detail: string;
}

/**
 * 闭环检查：把表里出现的 type 集合过一遍，返回每个 type 的实现状态。
 * 接入方（启动阶段）调用：表中出现 'unknown' → 报错；'mapped/registered' → 已实现；'ignored' → 显式忽略。
*/
export function classifyModifierTypes(typesInTable: readonly string[]): ZCModifierCoverageEntry[] {
    const seen = new Set<string>();
    const entries: ZCModifierCoverageEntry[] = [];
    for (const type of typesInTable) {
        const key = type ?? '';
        if (seen.has(key)) continue;
        seen.add(key);
        switch (key) {
            case '修改属性':
            case '替换属性':
                entries.push({ type: key, status: 'registered', detail: 'ZCModifierExecutor 已注册处理器' });
                break;
            case '卡牌进卡池':
            case '使用卡牌':
            case '替换初始卡牌':
            case '添加兵种':
            case '添加武将':
            case '添加近卫':
            case '添加召唤物':
            case '修改兵种':
            case '添加技能':
            case '添加主公技':
            case '开局招募':
            case '修改出兵':
            case '添加兵种buff':
            case '增加buff':
            case '添加兵种buff列表':
                entries.push({ type: key, status: 'mapped', detail: 'ZCModifierMapper 已翻译' });
                break;
            case '修改皮肤':
                entries.push({ type: key, status: 'ignored', detail: '表现层，不阻塞对局逻辑' });
                break;
            case '添加拒马buff':
                entries.push({ type: key, status: 'ignored', detail: '塔防专属单位，占城无载体' });
                break;
            case '出场携带':
                entries.push({ type: key, status: 'ignored', detail: '伴生单位机制，延后' });
                break;
            case '修改射程':
                entries.push({ type: key, status: 'ignored', detail: '数值由同 id 修改属性行承载' });
                break;
            case '':
                entries.push({ type: '(empty)', status: 'ignored', detail: '源头脏数据，待修 xlsx' });
                break;
            default:
                entries.push({ type: key, status: 'unknown', detail: '映射清单未覆盖，需人工核对' });
                break;
        }
    }
    return entries;
}

/** 便捷检查：表里 type 集合中是否存在未覆盖项。*/
export function hasUncoveredModifierTypes(entries: readonly ZCModifierCoverageEntry[]): boolean {
    return entries.some((entry) => entry.status === 'unknown');
}
