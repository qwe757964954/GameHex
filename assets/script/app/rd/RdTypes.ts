export function rdExpr(varName: string): string {
    return `[${varName}]`;
}

export function parseRdVarNames(script: string | null | undefined): string[] {
    if (!script) return [];
    const out: string[] = [];
    const seen = new Set<string>();
    const regex = /\[([\w_:,]+)\]/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(script)) !== null) {
        const name = match[1].split(/[:,]/)[0];
        if (!name || seen.has(name)) continue;
        seen.add(name);
        out.push(name);
    }
    return out;
}

export const RD_SERVER_TYPE = {
    TEST: 1,
    MAIL: 2,
    CONTINUITY_DAYS: 3,
    GEM_COMPOSE: 4,
    SEVEN_DAY: 5,
    LIMIT_TIME_ACTIVITY: 6,
    SIGNIN: 7,
    SPIRIT_ANIMAL_BOX: 8,
    FIRST_RECHARGE: 9,
} as const;

export const RD_SERVER_VAR_TYPES: Readonly<Record<string, number>> = Object.freeze({
    RDMail: RD_SERVER_TYPE.MAIL,
    RDContinuityGift: RD_SERVER_TYPE.CONTINUITY_DAYS,
    RDGemCompose: RD_SERVER_TYPE.GEM_COMPOSE,
    RDSevenday: RD_SERVER_TYPE.SEVEN_DAY,
    RDLimitActivity: RD_SERVER_TYPE.LIMIT_TIME_ACTIVITY,
    RDDaySign: RD_SERVER_TYPE.SIGNIN,
    RDFirstRechargeServer: RD_SERVER_TYPE.FIRST_RECHARGE,
});

export interface RdClientVarSpec {
    readonly source: string;
    readonly impl: 'ready' | 'stub' | 'set';
}

export const RD_CLIENT_VARS: Readonly<Record<string, RdClientVarSpec>> = Object.freeze({
    RDActivity: { source: 'LayerActivityTable.taskHasRedDot（活动每日任务）', impl: 'ready' },
    RDActivityEvenyDayTask: {
        source: '同上（老端 [RDActivity] 的聚合子项、判定实体）',
        impl: 'ready',
    },
    RDBattleToken: {
        source:
            'BattleTokenTable.hasClaimableRedDot（战令可领）；' +
            '⚠️ 支持带参 [RDBattleToken:<CmdBattleTokenType>] ⇒ 战令页内每一格各算各的 ' +
            '（老端 LayerBattleToken.refreshRd 逐 tab 的 GetBattleTokenRD(type)），' +
            '无参时 = 老端 RDBattleToken 口径（第一个 VO = 通行证），供 open.json refId=104 用',
        impl: 'ready',
    },
    RDFriend: { source: 'FriendTable.canGetEnd + 申请条数（好友申请 / 可领体力）', impl: 'ready' },
    RDGift: { source: 'RechargeActivityRepository.hasRedDot（充值礼包聚合）', impl: 'ready' },
    RDGiftDaily: { source: '同 RDGift（老端是 RDGiftBase 按 GiftType 扫商店）', impl: 'ready' },
    RDGiftMonth: { source: '同 RDGift（口径同 RDGiftDaily）', impl: 'ready' },
    RDGiftOnce: { source: '同 RDGift（终身礼包页签）', impl: 'ready' },
    RDGiftWeek: { source: '同 RDGift（每周礼包页签）', impl: 'ready' },
    RDLeague: {
        source: 'LeagueRepository.loadLeagueEntryRedDots（砍价 ∪ 任务 ∪ 北伐 ∪ 捐献；老端 RDLeague.OnComputeResult）',
        impl: 'ready',
    },
    RDEquipLevelUp: {
        source:
            'RoleRepository.equipRedDots（装备锻造页/角色页共用：可强化 ∪ 可升品 ∪ 可洗炼）；' +
            '⚠️ 名字沿用老端「装备升级」，口径扩到锻造页全部可操作项 —— open.json refId=16（角色-装备页签）' +
            '与 refId=2（角色主入口）都靠它',
        impl: 'ready',
    },
    RDStoreFree: { source: 'storeRepository.adRemaining（普通宝箱 / 高级宝箱 / 金币商店免费广告次数）', impl: 'ready' },

    RDChat: {
        source: '留桩：卡在聊天自己的「已读」——markRead() 全仓无调用方 ⇒ readTimeOf() 恒 0 ⇒ 接上去会永久亮（先补已读标记，再接）',
        impl: 'stub',
    },
    RDFirstRecharge: {
        source: '留桩：open.json 用的是服务端型 RDFirstRechargeServer（已接），客户端侧当前没有引用点',
        impl: 'stub',
    },
    RDLimitTime: { source: '留桩：限时礼包页在新工程还没落地', impl: 'stub' },

    RDAdvisor: { source: '军师（未做）', impl: 'stub' },
    RDArmy: { source: '兵种强化（未做）', impl: 'stub' },
    RDChallengeRewards: { source: '秘境-锁妖塔奖励（未做）', impl: 'stub' },
    RDCity: { source: '主城（未做）', impl: 'stub' },
    RDCoinStore: { source: '金币商店（未做）', impl: 'stub' },
    RDDailyShare: { source: '分享（未做）', impl: 'stub' },
    RDFightRewards: { source: '章节奖励（未做）', impl: 'stub' },
    RDGemStore: { source: '宝石商店（未做）', impl: 'stub' },
    RDGeneral: { source: '武将（未做）', impl: 'stub' },
    RDGuards: { source: '近卫（未做）', impl: 'stub' },
    RDLeaderSkill: { source: '主公技（未做）', impl: 'stub' },
    RDLiLian: { source: '历练（未做）', impl: 'stub' },
    RDMiltia: { source: '天赋（未做）', impl: 'stub' },
    RDOSRank: { source: '开服冲榜（未做）', impl: 'stub' },
    RDTabWorkShop: { source: '工坊页签（未做）', impl: 'stub' },

    RDTabGem: { source: '聚合 [RDGemHaveBetter]+[RDGemCompose]（见 RD_SET_VARS）', impl: 'set' },
    RDTabSkill: { source: '聚合 [RDSkillLevelUp]+([RDSkillBreak])（见 RD_SET_VARS）', impl: 'set' },
});

export const RD_REGISTERED_VAR_NAMES: readonly string[] = Object.freeze([
    ...Object.keys(RD_SERVER_VAR_TYPES),
    ...Object.keys(RD_CLIENT_VARS),
]);

export const RD_EXTRA_VAR_NAMES: readonly string[] = Object.freeze([
    'RDGuanKaGift',
    'RDHead',
    'RDPetsStoreAD',
    'RDPetsStoreReward',
    'RDSkillBreak',
    'RDSkillBreakAd',
    'RDSkillLevelUp',
    'RDWorkShopAd',
    'RDWorkShopBuild',
    'RDWorkShopRewards',
    'RDActivityMonthCard',
    'RDActivityPayGift',
    'RDActivityPayGift2',
    'RDGemHaveBetter',
    'RDGemNew',
    'RDDailyShareDayTips',
    'RDDailyShareRewards',
]);

export const RD_SET_VARS: Readonly<Record<string, string>> = Object.freeze({
    RDTabGem: '[RDGemHaveBetter]+([RDGemCompose])',
    RDTabSkill: '[RDSkillLevelUp]+([RDSkillBreak])',
});

export const RD_ALL_VAR_NAMES: readonly string[] = Object.freeze(Array.from(new Set([
    ...RD_REGISTERED_VAR_NAMES,
    ...RD_EXTRA_VAR_NAMES,
    ...Object.keys(RD_SET_VARS),
])));

export function validateRdAggregation(
    varName: string,
    script: string | null | undefined,
    registered: readonly string[] = RD_ALL_VAR_NAMES,
): string[] {
    const errors: string[] = [];
    if (!script) return errors;
    const known = new Set(registered);
    for (const used of parseRdVarNames(script)) {
        if (used === varName) {
            errors.push(`聚合表达式自引用：${varName} => ${script}`);
        } else if (!known.has(used)) {
            errors.push(`聚合表达式引用了未注册的变量：${varName} => [${used}]`);
        }
    }
    return errors;
}

export function validateRdAggregationCycles(
    setVars: Readonly<Record<string, string>> = RD_SET_VARS,
): string[] {
    const names = Object.keys(setVars);
    const nameSet = new Set(names);
    const deps = new Map<string, string[]>();
    for (const [name, script] of Object.entries(setVars)) {
        deps.set(name, parseRdVarNames(script).filter((used) => used !== name && nameSet.has(used)));
    }
    const errors: string[] = [];
    const state = new Map<string, number>();
    const stack: string[] = [];
    const reported = new Set<string>();
    const visit = (name: string): void => {
        const current = state.get(name) ?? 0;
        if (current === 2) return;
        if (current === 1) {
            const start = stack.indexOf(name);
            const cycle = [...stack.slice(start), name];
            const key = Array.from(new Set(cycle)).sort().join(',');
            if (!reported.has(key)) {
                reported.add(key);
                errors.push(`聚合表达式循环引用：${cycle.join(' -> ')}`);
            }
            return;
        }
        state.set(name, 1);
        stack.push(name);
        for (const next of deps.get(name) ?? []) visit(next);
        stack.pop();
        state.set(name, 2);
    };
    for (const name of names) visit(name);
    return errors;
}

export interface IRdRegistryTables {
    readonly serverTypes: Readonly<Record<string, number>>;
    readonly clientVars: Readonly<Record<string, RdClientVarSpec>>;
    readonly extraNames: readonly string[];
    readonly setVars: Readonly<Record<string, string>>;
    readonly clientClasses: Readonly<Record<string, unknown>>;
}

export function validateRdRegistryTables(tables: IRdRegistryTables): string[] {
    const errors: string[] = [];
    const sources = new Map<string, string[]>();
    const addSource = (name: string, source: string): void => {
        const list = sources.get(name) ?? [];
        list.push(source);
        sources.set(name, list);
    };
    for (const name of Object.keys(tables.serverTypes)) addSource(name, 'server');
    for (const [name, spec] of Object.entries(tables.clientVars)) {
        if (spec.impl !== 'set') addSource(name, 'client');
    }
    for (const name of tables.extraNames) addSource(name, 'extra');
    for (const name of Object.keys(tables.setVars)) {
        if (tables.clientVars[name]?.impl !== 'set') addSource(name, 'set');
    }
    for (const [name, list] of sources) {
        if (list.length > 1) errors.push(`变量重名：${name}（${list.join(' / ')}）`);
    }
    for (const [name, spec] of Object.entries(tables.clientVars)) {
        const hasClass = Object.prototype.hasOwnProperty.call(tables.clientClasses, name);
        if (spec.impl === 'ready' && !hasClass) {
            errors.push(`客户端变量 ${name} 标记 ready 但缺少实现类`);
        }
        if (spec.impl === 'set' && !(name in tables.setVars)) {
            errors.push(`客户端变量 ${name} 标记 set 但未在 RD_SET_VARS 定义`);
        }
        if (spec.impl === 'stub' && hasClass) {
            errors.push(`客户端变量 ${name} 标记 stub 但存在实现类`);
        }
    }
    for (const [name, clazz] of Object.entries(tables.clientClasses)) {
        if (tables.clientVars[name]?.impl !== 'ready') {
            errors.push(`实现类 ${name} 未在 RD_CLIENT_VARS 标记 ready`);
        }
        if (typeof clazz !== 'function') {
            errors.push(`实现类 ${name} 不是构造函数`);
            continue;
        }
        const cname = (clazz as { __cname?: unknown }).__cname;
        if (cname !== name) {
            errors.push(`实现类 ${name} 的 __cname 不匹配：${String(cname)}`);
        }
    }
    for (const [name, script] of Object.entries(tables.setVars)) {
        if (tables.clientVars[name]?.impl !== 'set') {
            errors.push(`聚合变量 ${name} 未在 RD_CLIENT_VARS 标记 set`);
        }
        errors.push(...validateRdAggregation(name, script, RD_ALL_VAR_NAMES));
    }
    errors.push(...validateRdAggregationCycles(tables.setVars));
    return errors;
}

export function normalizeRdCount(value: unknown): number {
    if (value === null || value === undefined) return 0;
    let num: number;
    if (typeof value === 'number') {
        num = value;
    } else if (typeof value === 'boolean') {
        num = value ? 1 : 0;
    } else if (typeof value === 'string') {
        num = Number(value);
    } else if (typeof value === 'object') {
        const long = value as { toNumber?: () => number; low?: number; high?: number };
        if (typeof long.toNumber === 'function') {
            num = long.toNumber();
        } else if (typeof long.low === 'number' && typeof long.high === 'number') {
            num = long.high * 4294967296 + (long.low >>> 0);
        } else {
            return 0;
        }
    } else {
        return 0;
    }
    if (!Number.isFinite(num)) return 0;
    return Math.max(0, Math.floor(num));
}
