import { COMMON_TEXTS } from '../common/CommonTexts';

export const ROLE_QUALITY_NAMES: Readonly<Record<number, string>> = {
    1: '普通',
    2: '精良',
    3: '优秀',
    4: '史诗',
    5: '传说',
    6: '绝世',
    7: '神话',
};

export function roleQualityName(quality: number): string {
    const n = Math.floor(quality) || 1;
    return ROLE_QUALITY_NAMES[n] ?? ROLE_QUALITY_NAMES[1];
}

export const ROLE_PART_NAMES: Readonly<Record<number, string>> = {
    1: '头盔',
    2: '胸甲',
    3: '武器',
    4: '护腿',
    5: '护腕',
    6: '靴子',
};

export const ROLE_PART_ID_BY_NAME: Readonly<Record<string, number>> = Object.freeze(
    Object.fromEntries(Object.entries(ROLE_PART_NAMES).map(([id, name]) => [name, Number(id)])),
);

export function rolePartName(partId: number): string {
    return ROLE_PART_NAMES[Math.floor(partId)] ?? '装备';
}

export function rolePartIdByName(name: string): number {
    return ROLE_PART_ID_BY_NAME[name] ?? 0;
}

export const ROLE_PART_CATEGORY_NAMES: Readonly<Record<number, string>> = {
    1: '头部装备',
    2: '胸部装备',
    3: '武器',
    4: '腿部装备',
    5: '手部装备',
    6: '脚部装备',
};

export function rolePartCategoryName(partId: number): string {
    return ROLE_PART_CATEGORY_NAMES[Math.floor(partId)] ?? '装备';
}

export const ROLE_TEXTS = {
    powerUnknown: '--',

    powerTip: '战力 = 上阵英雄攻击力总和 + 角色装备攻击力',

    pageFallback: (page: number) => `宝石页${page}`,

    pageLocked: (level: number) => `角色${level}级解锁`,

    qipao: '前期建议优先提升攻击力',

    roleDataLoading: '角色数据同步中，请稍后再试',
    wallLocked: '城墙暂未解锁',
    navMissing: '该功能还没移植到新版本',

    bagTabMissing: '该页签还没移植到新版本',

    artifactEmpty: '暂未获得宝物',
    talentEmpty: '暂无已解锁的天赋',

    talentNotNext: '只能激活下一级天赋',
    talentLack: '材料不足，无法激活',
    talentUpOk: '天赋升级成功',

    gemDetails: (desc: string, count: number, equipped: boolean) =>
        [desc, `数量：${count}`, equipped ? '已镶嵌' : '未镶嵌'].filter(Boolean).join('\n'),
    gemChoose: (order: number) => `已选中第 ${order} 孔，请在背包选择对应部位的宝石`,
    gemChooseSocket: '请先选择装备上的宝石孔',
    gemInvalid: '该宝石无法用于当前孔位',
    gemUnavailable: '当前装备方案没有这个宝石孔',
    gemSocket: (order: number) => `第 ${order} 孔`,
    gemSlotTitle: (order: number) => `${order}号插槽`,
    gemSlotEmptyHint: '未镶嵌宝石（点击镶嵌）',
    gemClearPlan: '清空方案',
    gemEmptySocket: '暂未镶嵌',
    gemSkill: (name: string) => `生效技能：${name}`,
    gemUnknown: (id: string) => `宝石 ${id}`,
    gemDataLoading: '宝石数据同步中，请稍后再试',
    gemDescTitle: '宝石效果',
    gemNoEffect: '暂无效果说明',
    gemCountLine: (count: number) => `数量:${count}`,
    gemGenericPart: '通用',
    gemEquippedLabel: '已镶嵌',
    gemOn: '镶嵌',
    gemReplace: '替换',
    gemReplaceTitle: (partName: string) => `更换${partName}宝石`,
    gemDown: '卸下',
    gemDownPrompt: '卸下后属性失效，是否继续？',
    gemChooseReplacement: '选择替换',
    gemCompose: '一键合成',
    gemBagEntry: '宝石背包',
    gemComposeConfirm: '合成',
    gemComposeAgain: (qualityName: string) => `确认合成${qualityName}宝石`,
    gemComposeEmpty: '暂无可合成的宝石',
    gemComposeSummary: (gems: number) => `将消耗 ${gems} 颗宝石`,
    gemComposeOutput: (gems: number) => `预计产出 ${gems} 颗宝石`,
    gemComposeTip: '合成后材料不可找回',
    gemComposeWarn: (qualityName: string) => `含${qualityName}宝石，合成后无法找回`,
    gemComposeChipCount: (count: number) => `×${count}`,
    gemComposeCancel: COMMON_TEXTS.cancel,
    gemChanged: '宝石操作成功',
    gemInlaid: '该宝石已镶嵌',
    gemReplacePanelTitle: '替换宝石',
    gemReplaceConfirm: '替换',
    gemPendingAttribute: (value: string) => `待保存属性：${value}`,
    gemFilter: '按装备部位筛选',
    gemFilterAll: '全部',
    gemFilterNext: '下一个部位',
    gemGrowth: '宝石养成',
    gemRefine: '宝石洗练',
    gemLock: '锁定',
    gemUnlock: '解锁',
    gemUnlockWorn: '解锁会将这颗宝石从所有装备方案卸下，是否继续？',
    gemRefineWorn: '洗练已镶嵌宝石会将其卸下。',
    gemRefineCost: (cost: number) => `消耗洗练石 × ${cost}`,
    gemSaveAttr: '采用新属性',
    gemDiscardAttr: '保留原属性',
    gemOldAttr: (value: string) => `原属性：${value}`,
    gemNewAttr: (value: string) => `新属性：${value}`,
    equipForge: '装备锻造',
    equipGoForge: '前往锻造',
    equipChoose: '点击角色身上的装备，查看属性或单件锻造。',
    equipPlans: '装备方案',
    equipPlanNext: '下一个方案',
    equipPlanUse: '切换',
    equipPlanCurrent: '当前使用',
    equipPlanEmpty: '暂无装备方案',
    equipAllLevel: '一键强化',
    equipAllLevelConfirm: '一键强化会消耗钻石及对应装备的图纸，是否继续？',
    equipManage: '装备操作',
    equipWear: '穿戴',
    equipDecompose: '分解',
    equipDecomposeConfirm: (name: string) => `分解「${name}」后无法找回，是否继续？`,
    equipLevel: '强化',
    equipQuality: '升品',
    equipWash: '洗练',
    equipMore: '更多锻造',
    equipChanged: '装备操作成功',
    equipApplyWash: '替换属性',
    equipKeepWash: '保留原属性',
    equipBefore: '洗练前',
    equipAfter: '洗练后',
    equipConfirmCost: (action: string, cost: string) => `${action}消耗：${cost}`,
    equipDetails: (rank: number, level: number, attack: number, hp: number) =>
        [`${rank}阶`, level > 0 ? `Lv.${level}` : '', `攻击力 +${attack}`, `生命 +${hp}%`].filter(Boolean).join('\n'),
    equipRank: (rank: number) => `${rank}阶`,
    equipAttrBonus: '属性加成',
    equipAttrAttack: '攻击力',
    equipAttrLife: '生命',
    gemComposed: '宝石合成成功',
    gemPlanCleared: '已清空宝石方案',
    gemPlanPartiallyCleared: '部分宝石已卸下，方案未清空',
    gemRefineUnavailable: '暂无可洗练的属性',

    equipEmpty: '暂无装备',
    equipStatusEquipped: '已装备',
    equipStatusBag: '背包中',
    equipGrowthHelp: '装备升级可提升基础属性，强化可提升品阶并解锁更多附加洗炼词条',

    decomposeEntry: '装备分解',
    decomposeRank: (rank: number) => `≤${rank}阶`,
    decomposeQuality: (quality: number) => `≤${roleQualityName(quality)}`,
    decomposeAll: '全部',
    decomposeLimit: '一次最多分解 99 件装备',
    decomposeFailed: '分解失败，请稍后再试',
    decomposeDone: '分解成功',
    decomposeScrollHint: '上下滑动查看更多 · 一次最多分解 99 件',
    decomposeBagLine: (bag: number, decomposable: number, limit: number) =>
        `背包 ${bag} 件 · 可分解 ${decomposable} 件 · 一次最多分解 ${limit} 件`,
    decomposeSelectedCount: (count: number, limit: number) => `已选 ${count} 件 / ${limit}`,
    decomposeCountTitle: (count: number) => (count > 0 ? `分解 ${count} 件` : '分解'),
    decomposeNoRecover: '关闭后不可找回',
    decomposeYieldNote: '按装备品阶基础返还 + 已投入养成材料的 70% 计算',
    decomposeFootnote: '分解后装备与已投入的强化 / 升品材料无法找回 · 返还数量以服务端结算为准',

    offline: '网络未连接，请稍后再试',
    failed: COMMON_TEXTS.requestFailed,
} as const;

export type RoleTexts = typeof ROLE_TEXTS;
