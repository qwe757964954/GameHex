/**
 * 红点**客户端变量**的回归网 —— `RdJudgements`（判定胶水） + `RdVars`（实现类注册表）的防线。
 *
 * 为什么单独一个文件、而不是并进 `rdExpr.test.ts`：那边守的是**表达式引擎**这一层
 * （变量名注册齐没齐、聚合算得对不对）；这边守的是**变量算出来的值**。
 * 两层都会「静默不亮红点」，但失效原因完全不同，分开才能一眼定位。
 *
 * 分三段：
 *   A. `battleTokenRedDot` —— 战令入口「有没有可领」。
 *   B. `friendRedDot` —— 好友入口「有申请 or 体力可领」。
 *   C. ⭐ **运行时装配对账** —— 用 VM 加载真实 `RdVars.ts`（mock 仓库与判定），验证注册表键、
 *      `__cname`、监听缓存、判定入参与共享快照装载。
 *
 * ⚠️ 本文件**不能**直接 import `RdVars.ts`（它 import 各模块 Repository，链上有 `cc`），
 * 所以 C 段走 VM 转译加载 + 模块 mock。
 *
 * 口径真源：
 *   - 判定：`BattleTokenTable.hasClaimableRedDot` / `FriendTable.canGetEnd`（各有自己的单测）
 *   - 老端：`client/.../model/expr/RD/Client/RDBattleToken.ts` / `RDFriend.ts`
 *   - 入口：`assets/remoteRef/open.json`（战令 `refId=104`，好友 `refId=206`）
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

import {
    BT_DEFAULT_TYPE,
    BT_TABS,
    BT_TYPE_END,
    BT_TYPE_LEVEL_FUND,
    BT_TYPE_PASS,
    BT_TYPE_SIGN_IN,
    battleTokenRdType,
    battleTokenTabRdExpr,
    type IPlanRow,
    type IRewardRow,
} from '../assets/script/app/battletoken/BattleTokenTable';
import type { IFriendRow } from '../assets/script/app/friend/FriendTable';
import {
    battleTokenRedDot,
    friendRedDot,
    leagueRedDot,
    type ILeagueRedDotLike,
    type IRdPlanStateLike,
    type IRdTokenStateLike,
} from '../assets/script/app/rd/RdJudgements';
import { normalizeRdCount, parseRdVarNames, RD_CLIENT_VARS } from '../assets/script/app/rd/RdTypes';

// ============================================================
// 夹具
// ============================================================

/** 一个方案行（只填判据用得到的四项，其余给中性值）。 */
function plan(resId: number, order: number, rewardPlan: number, type = BT_DEFAULT_TYPE): IPlanRow {
    return { resId, type, order, rmb: 0, openCostItemResId: 0, openCostItemNum: 0, rewardPlan };
}

/** 某方案某级的奖励行。 */
function reward(planNo: number, level: number): IRewardRow {
    return { plan: planNo, level, resId: 1000 + level, number: 1 };
}

/** `levels` 级奖励（`plan` 号从 `planNo` 开始）。 */
function rewards(planNo: number, levels: number): IRewardRow[] {
    const out: IRewardRow[] = [];
    for (let lv = 1; lv <= levels; lv++) out.push(reward(planNo, lv));
    return out;
}

/** 一个档位状态。 */
function planState(open: boolean, takenLevels: readonly number[] | null): IRdPlanStateLike {
    return { open, takenLevels };
}

/** 一个类型的状态（`planStates` 用 `Map` —— 与快照同形）。 */
function tokenState(level: number, planStates: [number, IRdPlanStateLike][]): IRdTokenStateLike {
    return { level, planStates: new Map(planStates) };
}

/** 好友一行（只填判据用得到的两个开关）。 */
function friend(id: string, todayReceive: boolean, todayTake: boolean): IFriendRow {
    return {
        id,
        name: `f${id}`,
        level: 1,
        power: '0',
        avatarId: '',
        serverId: 0,
        online: false,
        lastOfflineMs: 0,
        todaySend: false,
        todayReceive,
        todayTake,
    };
}

/**
 * 「通行证」默认页的三方案基准表（与 `battleTokenPlan` 同构：order 1/2/3 → rewardPlan 1/2/3）。
 *
 * 每个方案各 3 级奖励 ⇒ `maxLevel = 3` 时分级行有 3 行（index 0/1/2）。
 */
const PLANS = [plan(11, 1, 1), plan(12, 2, 2), plan(13, 3, 3)];
const REWARDS = [...rewards(1, 3), ...rewards(2, 3), ...rewards(3, 3)];

// ============================================================
// A. 战令
// ============================================================

test('A1 空 / 缺数据一律不亮，且不抛', () => {
    const states = new Map<number, IRdTokenStateLike>([[BT_DEFAULT_TYPE, tokenState(3, [])]]);
    assert.equal(battleTokenRedDot(null), false);
    assert.equal(battleTokenRedDot(undefined), false);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states: null, maxLevel: 3 }), false);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 3 }), false, '该类型没有状态');
    assert.equal(
        battleTokenRedDot({
            plans: PLANS,
            rewards: REWARDS,
            states: new Map([[BT_TYPE_SIGN_IN, tokenState(9, [])]]),
            maxLevel: 3,
        }),
        false,
        '只有七日登录的状态 —— 战令入口看的是默认页（通行证）',
    );
});

test('A2 缺方案 / 缺奖励表 / maxLevel 为 0 ⇒ 分级行空，不亮', () => {
    const states = new Map<number, IRdTokenStateLike>([[BT_DEFAULT_TYPE, tokenState(3, [[11, planState(true, [])]])]]);
    assert.equal(battleTokenRedDot({ plans: null, rewards: REWARDS, states, maxLevel: 3 }), false);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: null, states, maxLevel: 3 }), false);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 0 }), false, 'maxLevel 0 ⇒ 没有可领的级');
});

test('A3 ⭐ 等级已到、档位已开、该级还没领 ⇒ 亮', () => {
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(2, [[11, planState(true, [1])], [12, planState(false, null)], [13, planState(false, null)]])],
    ]);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 3 }), true);
});

test('A4 该级已领 ⇒ 不亮', () => {
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(2, [[11, planState(true, [1, 2])], [12, planState(false, null)], [13, planState(false, null)]])],
    ]);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 3 }), false);
});

test('A5 档位没开 ⇒ 不亮（哪怕等级早就到了）', () => {
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(50, [[11, planState(false, [1])], [12, planState(false, null)], [13, planState(false, null)]])],
    ]);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 3 }), false);
});

test('A6 等级一级都没到 ⇒ 不亮', () => {
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(0, [[11, planState(true, [])], [12, planState(true, [])], [13, planState(true, [])]])],
    ]);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 3 }), false);
});

test('A7 ⚠️ tlTakeLevel 字段缺失（null）⇒ 不算红点（照抄老端：有字段才判定）', () => {
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(3, [[11, planState(true, null)], [12, planState(true, null)], [13, planState(true, null)]])],
    ]);
    assert.equal(
        battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states, maxLevel: 3 }),
        false,
        'null 是「服务端没下发这个字段」，不是「一级都没领」—— 后者是 []',
    );
});

test('A8 ⭐ 方案必须按 type 过滤（把别的页签的方案也算进来会凭空多出红点）', () => {
    // 七日登录那页：档位已开、`tlTakeLevel` 是 `[]`（字段在、一级没领）⇒ 若被算进来必然判「可领」
    const otherType = plan(21, 1, 21, BT_TYPE_SIGN_IN);
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(2, [[11, planState(true, [1, 2])], [12, planState(false, null)], [13, planState(false, null)]])],
        [BT_TYPE_SIGN_IN, tokenState(9, [[21, planState(true, [])]])],
    ]);
    assert.equal(
        battleTokenRedDot({
            plans: [...PLANS, otherType],
            rewards: [...REWARDS, ...rewards(21, 3)],
            states,
            maxLevel: 3,
        }),
        false,
        '通行证三个档位全领完 ⇒ 不亮；误把七日登录的方案算进来才会亮',
    );
});

test('A9 方案在外层未按 order 排序也不影响（内部统一走 plansOfType）', () => {
    const shuffled = [PLANS[2], PLANS[0], PLANS[1]];
    const mkStates = (): Map<number, IRdTokenStateLike> =>
        new Map([
            [BT_DEFAULT_TYPE, tokenState(2, [[11, planState(true, [1])], [12, planState(false, null)], [13, planState(false, null)]])],
        ]);
    assert.equal(battleTokenRedDot({ plans: shuffled, rewards: REWARDS, states: mkStates(), maxLevel: 3 }), true);
    assert.equal(battleTokenRedDot({ plans: PLANS, rewards: REWARDS, states: mkStates(), maxLevel: 3 }), true);
});

// ------------------------------------------------------------
// A10+ 页内**逐页签**细分（`[RDBattleToken:<type>]`）
//
// 老端 `LayerBattleToken.refreshRd()` 是逐 tab 调 `GetBattleTokenRD(type)`；本端把
// 「type」搬进表达式的**参数**（`ExprVarMgr` 按「名字+参数」分实例）⇒ 上面这批用例
// 钉的就是「四格各算各的，不是共用默认页」。
// ------------------------------------------------------------

test('A10 ⭐ per-tab：同一份快照上四个页签各判各的（一个亮三个不亮）', () => {
    // 每个 type 各一个档位、各 3 级奖励
    const plans = [
        plan(11, 1, 1, BT_TYPE_END),
        plan(21, 1, 21, BT_TYPE_SIGN_IN),
        plan(31, 1, 31, BT_TYPE_LEVEL_FUND),
        plan(41, 1, 41, BT_TYPE_PASS),
    ];
    const rewardRows = [...rewards(1, 3), ...rewards(21, 3), ...rewards(31, 3), ...rewards(41, 3)];
    const states = new Map<number, IRdTokenStateLike>([
        // 通行证：等级到 3、档位已开，但 1/2/3 全领完 ⇒ 不亮
        [BT_TYPE_END, tokenState(3, [[11, planState(true, [1, 2, 3])]])],
        // 七日登录：等级 1、档位已开、`tlTakeLevel` 是 `[]`（字段在、一级没领）⇒ 亮
        [BT_TYPE_SIGN_IN, tokenState(1, [[21, planState(true, [])]])],
        // 等级基金：等级早到了，但档位**没开** ⇒ 不亮
        [BT_TYPE_LEVEL_FUND, tokenState(9, [[31, planState(false, [])]])],
        // 过关令：档位已开、一级没领，但等级 0 ⇒ 不亮
        [BT_TYPE_PASS, tokenState(0, [[41, planState(true, [])]])],
    ]);
    const input = { plans, rewards: rewardRows, states, maxLevel: 3 };

    assert.equal(battleTokenRedDot(input, BT_TYPE_END), false, '通行证：都领完了');
    assert.equal(battleTokenRedDot(input, BT_TYPE_SIGN_IN), true, '七日登录：有可领');
    assert.equal(battleTokenRedDot(input, BT_TYPE_LEVEL_FUND), false, '等级基金：档位没开');
    assert.equal(battleTokenRedDot(input, BT_TYPE_PASS), false, '过关令：等级没到');
});

test('A11 ⭐ 每个页签只认自己 type 的方案（串页 = 凭空多红点）', () => {
    // 只有七日登录那页有「档位已开 + tlTakeLevel=[]」⇒ 若四格共用一份方案池，四格会一起亮
    const plans = [plan(11, 1, 1, BT_TYPE_END), plan(21, 1, 21, BT_TYPE_SIGN_IN)];
    const rewardRows = [...rewards(1, 3), ...rewards(21, 3)];
    const states = new Map<number, IRdTokenStateLike>([
        [BT_TYPE_END, tokenState(3, [[11, planState(true, [1, 2, 3])]])],
        [BT_TYPE_SIGN_IN, tokenState(1, [[21, planState(true, [])]])],
    ]);
    const input = { plans, rewards: rewardRows, states, maxLevel: 3 };

    assert.equal(battleTokenRedDot(input, BT_TYPE_END), false);
    assert.equal(battleTokenRedDot(input, BT_TYPE_SIGN_IN), true);
    assert.equal(battleTokenRedDot(input, BT_TYPE_PASS), false, '该 type 连方案都没有 ⇒ 不亮');
});

test('A12 ⭐ 不传 type 与显式传 BT_DEFAULT_TYPE 完全等价（open.json refId=104 的口径不许变）', () => {
    const states = new Map<number, IRdTokenStateLike>([
        [BT_DEFAULT_TYPE, tokenState(2, [[11, planState(true, [1])], [12, planState(false, null)], [13, planState(false, null)]])],
        [BT_TYPE_SIGN_IN, tokenState(1, [[21, planState(true, [])]])],
    ]);
    const input = {
        plans: [...PLANS, plan(21, 1, 21, BT_TYPE_SIGN_IN)],
        rewards: [...REWARDS, ...rewards(21, 3)],
        states,
        maxLevel: 3,
    };
    assert.equal(battleTokenRedDot(input), battleTokenRedDot(input, BT_DEFAULT_TYPE));
    assert.equal(battleTokenRedDot(input), true, '默认页有可领');
    // 反证「type 真被用上」：同一份快照按默认页不亮时，换默认页内容就变 ⇒ 说明不是被忽略
    const onlySignIn = new Map<number, IRdTokenStateLike>([[BT_TYPE_SIGN_IN, tokenState(1, [[21, planState(true, [])]])]]);
    assert.equal(battleTokenRedDot({ ...input, states: onlySignIn }, BT_DEFAULT_TYPE), false);
    assert.equal(battleTokenRedDot({ ...input, states: onlySignIn }, BT_TYPE_SIGN_IN), true);
});

test('A13 `battleTokenRdType`：数字 / 字符串都吃，非法值一律回落默认页（不抛）', () => {
    assert.equal(battleTokenRdType(2), BT_TYPE_SIGN_IN);
    assert.equal(battleTokenRdType('3'), BT_TYPE_LEVEL_FUND);
    assert.equal(battleTokenRdType(' 4 '), BT_TYPE_PASS, '`Number(" 4 ")` 会 trim —— 表达式里带空格也认');
    assert.equal(battleTokenRdType(2.7), 2, '向下取整，不产生 2.7 这种 type');

    for (const bad of [undefined, null, '', 'abc', 0, -1, NaN, {}, [], true, false]) {
        assert.equal(battleTokenRdType(bad), BT_DEFAULT_TYPE, `非法参数 ${JSON.stringify(bad)} 应回落默认页`);
    }
});

test('A14 ⭐ `battleTokenTabRdExpr` 生成的表达式：变量名仍是 RDBattleToken（注册守卫不误报）', () => {
    const exprs = BT_TABS.map((tab) => battleTokenTabRdExpr(tab.type));
    assert.deepEqual(
        exprs,
        ['[RDBattleToken:3]', '[RDBattleToken:2]', '[RDBattleToken:1]', '[RDBattleToken:4]'],
        '顺序必须与 BT_TABS 声明序一致（等级基金/七日登录/通行证/过关令）',
    );
    for (const expr of exprs) {
        assert.deepEqual(
            parseRdVarNames(expr),
            ['RDBattleToken'],
            `${expr} 抽出来的变量名必须是已注册的 RDBattleToken（否则注册守卫会误报「未注册变量」）`,
        );
    }
    // 参数能原样回到 type 上（与 `RdVars.RDBattleTokenVar` 读 `GetP1()` 同口径）
    const roundTrip = exprs.map((expr) => battleTokenRdType(expr.replace(/^\[RDBattleToken:|]$/g, '')));
    assert.deepEqual(roundTrip, BT_TABS.map((tab) => tab.type));
});

// ============================================================
// B. 好友
// ============================================================

test('B1 有好友申请 ⇒ 亮（不管体力可不可领）', () => {
    assert.equal(friendRedDot(1, [], 0), true);
    assert.equal(friendRedDot(3, null, 0), true);
});

test('B2 没申请但「领取体力」可点 ⇒ 亮', () => {
    const rows = [friend('1', true, false)];
    assert.equal(friendRedDot(0, rows, 3), true);
});

test('B3 收到的都领完了 ⇒ 不亮', () => {
    const rows = [friend('1', true, true)];
    assert.equal(friendRedDot(0, rows, 3), false);
});

test('B4 今日次数已用完 ⇒ 不亮（哪怕还有没领的）', () => {
    assert.equal(friendRedDot(0, [friend('1', true, false)], 0), false);
});

test('B5 没收到体力的好友不参与判定 ⇒ 不亮', () => {
    assert.equal(friendRedDot(0, [friend('1', false, false)], 3), false);
    assert.equal(friendRedDot(0, null, 3), false);
    assert.equal(friendRedDot(0, [], 3), false);
});

test('B6 一次领过、另一次还有 ⇒ 亮（判据是「还有人没领」而不是「一个都没领」）', () => {
    const rows = [friend('1', true, true), friend('2', true, false)];
    assert.equal(friendRedDot(0, rows, 3), true);
});

// ============================================================
// D. `leagueRedDot` —— 联盟入口红点（`open.json` refId 14 的 `[RDLeague]`）
// ============================================================

/** 三条判据的入参（默认全 `false`）。 */
function leagueDots(patch: Partial<ILeagueRedDotLike> = {}): ILeagueRedDotLike {
    return { discount: false, task: false, north: false, ...patch };
}

test('D1 ⭐ 三条判据任一为真就亮（老端 RDLeague 是「或」链）', () => {
    assert.equal(leagueRedDot(leagueDots({ discount: true })), true);
    assert.equal(leagueRedDot(leagueDots({ task: true })), true);
    assert.equal(leagueRedDot(leagueDots({ north: true })), true);
});

test('D2 三条全假 ⇒ 不亮（未入盟 / 可领的都领完了）', () => {
    assert.equal(leagueRedDot(leagueDots()), false);
});

test('D3 空 / 缺数据一律不亮，且不抛', () => {
    assert.equal(leagueRedDot(null), false);
    assert.equal(leagueRedDot(undefined), false);
    assert.equal(leagueRedDot({}), false);
});

test('D4 ⚠️ 只认 `true`：真值不是 `true`（1 / 字符串 / 对象）一律不算亮', () => {
    // 与战令 / 好友两条判据同口径 —— 上游给的就该是 boolean，类型串了应「不亮」而不是「乱亮」
    assert.equal(leagueRedDot({ discount: 1 as unknown as boolean }), false);
    assert.equal(leagueRedDot({ task: 'yes' as unknown as boolean }), false);
    assert.equal(leagueRedDot({ north: {} as unknown as boolean }), false);
});

test('D5 老端的「捐献」判据已接入 —— `donate: true` 点亮 RDLeague，非 boolean 不亮', () => {
    assert.equal(leagueRedDot({ donate: true }), true);
    assert.equal(leagueRedDot({ donate: false }), false);
    assert.equal(leagueRedDot({ donate: 1 as unknown as boolean }), false);
});

function transpileRdModule(path: string): string {
    return ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        },
    }).outputText;
}

function createRdVarsHarness() {
    const loadCalls: Record<string, number> = { recharge: 0, activity: 0, battleToken: 0, friend: 0, league: 0, equip: 0 };
    const pending: Record<string, Array<() => void>> = {
        recharge: [],
        activity: [],
        battleToken: [],
        friend: [],
        league: [],
        equip: [],
    };
    const deferred = new Set<string>();
    const calls = {
        task: [] as unknown[][],
        battleToken: [] as unknown[][],
        friend: [] as unknown[][],
        league: [] as unknown[][],
        storeAd: [] as number[],
        typeArgs: [] as unknown[],
    };
    const results = { battleToken: true, friend: true, league: true };
    const storeRemaining: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    const snapshots: Record<string, () => unknown> = {
        recharge: () => ({ hasRedDot: true }),
        activity: () => ({ tasks: [] as Array<{ claim?: boolean }>, state: { marker: 1 } }),
        battleToken: () => ({ plans: [{ id: 'p' }], rewards: [{ id: 'r' }], states: new Map<number, unknown>(), maxLevel: 7 }),
        friend: () => ({ applyRows: [{ id: 'a' }], friendRows: [{ id: 'f' }], config: { takeEndTimes: 5 } }),
        league: () => ({ discount: true, task: false, north: false }),
        equip: () => ({ any: true }),
    };
    const makeLoader = (key: string) => () => {
        loadCalls[key] += 1;
        const value = snapshots[key]();
        if (!deferred.has(key)) return Promise.resolve(value);
        return new Promise((resolve) => pending[key].push(() => resolve(value)));
    };
    const flush = (key: string): void => {
        const list = pending[key];
        pending[key] = [];
        for (const resolve of list) resolve();
    };
    const repositories = {
        recharge: { load: makeLoader('recharge') },
        activity: { load: makeLoader('activity') },
        battleToken: { load: makeLoader('battleToken') },
        friend: { load: makeLoader('friend') },
        league: { loadLeagueEntryRedDots: makeLoader('league') },
        equip: { equipRedDots: makeLoader('equip') },
        store: {
            adRemaining: async (type: number) => {
                calls.storeAd.push(type);
                return storeRemaining[type] ?? 0;
            },
        },
    };
    class FakeExprVarBase {
        destroyed = false;
        p1: unknown;
        MarkDirty(): void {}
        Setup(_name: string, p1?: unknown): void {
            this.p1 = p1;
        }
        GetP1(): unknown {
            return this.p1;
        }
        protected OnEnter(): void {}
        protected OnExit(): void {}
        protected onDestroy(): void {}
    }
    const clientExports: Record<string, any> = {};
    runInNewContext(transpileRdModule('assets/script/app/rd/RdClientVar.ts'), {
        exports: clientExports,
        console,
        require(name: string) {
            if (name === '../../framework/FW') return { FW: { ExprMgr: { GetResult: () => 0 } } };
            if (name === './RdTypes') return { normalizeRdCount };
            if (name === './RdVarBase') return { RdVarBase: FakeExprVarBase };
            throw new Error(`Unexpected RdClientVar import: ${name}`);
        },
    });
    const varsExports: Record<string, any> = {};
    runInNewContext(transpileRdModule('assets/script/app/rd/RdVars.ts'), {
        exports: varsExports,
        console,
        require(name: string) {
            if (name === '../activity/LayerActivityRepository') return { activityRepository: repositories.activity };
            if (name === '../activity/LayerActivityTable') {
                return {
                    taskHasRedDot: (task: { claim?: boolean }, state: unknown) => {
                        calls.task.push([task, state]);
                        return task.claim === true;
                    },
                };
            }
            if (name === '../battletoken/BattleTokenRepository') {
                return {
                    battleTokenRepository: repositories.battleToken,
                    maxLevelOf: (snap: { maxLevel: number }) => snap.maxLevel,
                };
            }
            if (name === '../battletoken/BattleTokenTable') {
                return {
                    battleTokenRdType: (raw: unknown) => {
                        calls.typeArgs.push(raw);
                        return Number(raw) || BT_DEFAULT_TYPE;
                    },
                };
            }
            if (name === '../friend/FriendRepository') return { friendRepository: repositories.friend };
            if (name === '../gift/RechargeActivityRepository') return { rechargeActivityRepository: repositories.recharge };
            if (name === '../league/LeagueRepository') return { leagueRepository: repositories.league };
            if (name === '../role/RoleRepository') return { roleRepository: repositories.equip };
            if (name === '../store/StoreAd') {
                return {
                    STORE_AD_TYPE_COMMON_BOX: 1,
                    STORE_AD_TYPE_SUPER_BOX: 2,
                    STORE_AD_TYPE_GOLD_SHOP: 3,
                };
            }
            if (name === '../store/StoreRepository') return { storeRepository: repositories.store };
            if (name === './RdJudgements') {
                return {
                    battleTokenRedDot: (...args: unknown[]) => {
                        calls.battleToken.push(args);
                        return results.battleToken;
                    },
                    friendRedDot: (...args: unknown[]) => {
                        calls.friend.push(args);
                        return results.friend;
                    },
                    leagueRedDot: (...args: unknown[]) => {
                        calls.league.push(args);
                        return results.league;
                    },
                };
            }
            if (name === './RdClientVar') return clientExports;
            throw new Error(`Unexpected RdVars import: ${name}`);
        },
    });
    return { varsExports, loadCalls, calls, results, snapshots, deferred, flush, storeRemaining };
}

test('C1 运行时注册表键与 RD_CLIENT_VARS 的 ready 完全一致', () => {
    const harness = createRdVarsHarness();
    const impl = Object.keys(harness.varsExports.RD_CLIENT_VAR_CLASSES).sort();
    const ready = Object.entries(RD_CLIENT_VARS)
        .filter(([, spec]) => spec.impl === 'ready')
        .map(([name]) => name)
        .sort();
    assert.deepEqual(impl, ready);
});

test('C2 每个实现类都可构造且 __cname 与键名一致', () => {
    const harness = createRdVarsHarness();
    for (const [name, clazz] of Object.entries(harness.varsExports.RD_CLIENT_VAR_CLASSES) as Array<[string, any]>) {
        assert.equal(typeof clazz, 'function', `${name} 不是构造函数`);
        assert.equal(clazz.__cname, name, `${name} 的 __cname 不匹配`);
        const instance = new clazz();
        assert.equal(instance.constructor.name, name, `${name} 的构造器名不匹配`);
    }
});

test('C3 监听缓存与判定接线按运行时行为验证', async () => {
    const harness = createRdVarsHarness();
    const classes = harness.varsExports.RD_CLIENT_VAR_CLASSES;
    const watchMap: Record<string, readonly string[]> = {
        RDActivity: ['CmdActivity'],
        RDActivityEvenyDayTask: ['CmdActivity'],
        RDStoreFree: ['CmdRole'],
        RDBattleToken: ['CmdBattleToken'],
        RDFriend: ['CmdFriendApply', 'CmdFriend'],
        RDLeague: ['CmdRoleUnion', 'CmdTask', 'CmdUnionActivity', 'CmdRole'],
        RDEquipLevelUp: ['CmdEquipPart', 'CmdEquipPage', 'CmdItem', 'CmdRole'],
        RDGift: ['CmdActivity'],
        RDGiftOnce: ['CmdActivity'],
        RDGiftWeek: ['CmdActivity'],
        RDGiftDaily: ['CmdActivity'],
        RDGiftMonth: ['CmdActivity'],
    };
    for (const [name, expected] of Object.entries(watchMap)) {
        const instance = new classes[name]();
        assert.deepEqual(Array.from(instance.GetWatchCacheNames()), expected, `${name} 监听缓存不匹配`);
    }

    const activitySnapshot = { tasks: [{ claim: false }, { claim: true }], state: { marker: 1 } };
    harness.snapshots.activity = () => activitySnapshot;
    for (const name of ['RDActivity', 'RDActivityEvenyDayTask']) {
        const instance = new classes[name]();
        assert.equal(await instance.loadSnapshot(), true);
        assert.equal(instance.hasRedDot, true, `${name} 必须使用 taskHasRedDot`);
    }
    assert.equal(harness.calls.task.length, 4);
    assert.deepEqual(harness.calls.task.slice(0, 2).map((item) => item[0]), activitySnapshot.tasks);
    for (const call of harness.calls.task) assert.equal(call[1], activitySnapshot.state);

    harness.snapshots.recharge = () => ({ hasRedDot: true });
    for (const name of ['RDGift', 'RDGiftOnce', 'RDGiftWeek', 'RDGiftDaily', 'RDGiftMonth']) {
        const instance = new classes[name]();
        assert.equal(await instance.loadSnapshot(), true);
        assert.equal(instance.hasRedDot, true, `${name} 必须读取充值礼包快照`);
    }
    harness.snapshots.recharge = () => ({ hasRedDot: false });
    const giftOff = new classes.RDGift();
    await giftOff.loadSnapshot();
    assert.equal(giftOff.hasRedDot, false);

    const tokenSnapshot = { plans: [{ id: 'p' }], rewards: [{ id: 'r' }], states: new Map([[2, { level: 1 }]]), maxLevel: 7 };
    harness.snapshots.battleToken = () => tokenSnapshot;
    harness.results.battleToken = true;
    const token = new classes.RDBattleToken();
    token.Setup('RDBattleToken', '3');
    assert.equal(await token.loadSnapshot(), true);
    assert.equal(token.hasRedDot, true);
    assert.deepEqual(harness.calls.typeArgs, ['3']);
    const tokenCall = harness.calls.battleToken.at(-1) as [Record<string, unknown>, number];
    assert.equal(tokenCall[1], 3);
    assert.equal(tokenCall[0].plans, tokenSnapshot.plans);
    assert.equal(tokenCall[0].rewards, tokenSnapshot.rewards);
    assert.equal(tokenCall[0].states, tokenSnapshot.states);
    assert.equal(tokenCall[0].maxLevel, 7);
    harness.results.battleToken = false;
    await token.loadSnapshot();
    assert.equal(token.hasRedDot, false, '战令结果必须由 battleTokenRedDot 决定');

    const friendSnapshot = { applyRows: [{ id: 'a' }, { id: 'b' }], friendRows: [{ id: 'f' }], config: { takeEndTimes: 5 } };
    harness.snapshots.friend = () => friendSnapshot;
    harness.results.friend = true;
    const friend = new classes.RDFriend();
    assert.equal(await friend.loadSnapshot(), true);
    assert.equal(friend.hasRedDot, true);
    assert.deepEqual(harness.calls.friend.at(-1), [2, friendSnapshot.friendRows, 5]);
    harness.results.friend = false;
    await friend.loadSnapshot();
    assert.equal(friend.hasRedDot, false, '好友结果必须由 friendRedDot 决定');

    const dots = { discount: true, task: false, north: false };
    harness.snapshots.league = () => dots;
    harness.results.league = true;
    const league = new classes.RDLeague();
    assert.equal(await league.loadSnapshot(), true);
    assert.equal(league.hasRedDot, true);
    assert.deepEqual(harness.calls.league.at(-1), [dots]);
    harness.results.league = false;
    await league.loadSnapshot();
    assert.equal(league.hasRedDot, false, '联盟结果必须由 leagueRedDot 决定');

    harness.snapshots.equip = () => ({ any: true });
    const equip = new classes.RDEquipLevelUp();
    assert.equal(await equip.loadSnapshot(), true);
    assert.equal(equip.hasRedDot, true);
    harness.snapshots.equip = () => ({ any: false });
    await equip.loadSnapshot();
    assert.equal(equip.hasRedDot, false);

    const storeFree = new classes.RDStoreFree();
    assert.equal(await storeFree.loadSnapshot(), true);
    assert.equal(storeFree.hasRedDot, false, '三个商店广告次数都为 0 时不亮');
    assert.deepEqual(harness.calls.storeAd.slice(-3), [1, 2, 3]);
    for (const type of [1, 2, 3]) {
        harness.storeRemaining[type] = 1;
        assert.equal(await storeFree.loadSnapshot(), true);
        assert.equal(storeFree.hasRedDot, true, `商店广告位 ${type} 有免费次数时必须亮`);
        harness.storeRemaining[type] = 0;
    }
});

test('C4 同缓存并发装载共享一次仓库请求，完成后可再次刷新', async () => {
    const harness = createRdVarsHarness();
    const classes = harness.varsExports.RD_CLIENT_VAR_CLASSES;
    harness.deferred.add('recharge');
    harness.snapshots.recharge = () => ({ hasRedDot: true });
    const gift = new classes.RDGift();
    const giftOnce = new classes.RDGiftOnce();
    const first = gift.loadSnapshot();
    const second = giftOnce.loadSnapshot();
    assert.equal(harness.loadCalls.recharge, 1);
    harness.flush('recharge');
    assert.equal(await first, true);
    assert.equal(await second, true);
    assert.equal(gift.hasRedDot, true);
    assert.equal(giftOnce.hasRedDot, true);
    harness.deferred.delete('recharge');
    const third = giftOnce.loadSnapshot();
    assert.equal(harness.loadCalls.recharge, 2);
    assert.equal(await third, true);

    harness.deferred.add('battleToken');
    harness.snapshots.battleToken = () => ({ plans: [], rewards: [], states: new Map(), maxLevel: 3 });
    const tokenA = new classes.RDBattleToken();
    const tokenB = new classes.RDBattleToken();
    tokenA.Setup('RDBattleToken', '3');
    tokenB.Setup('RDBattleToken', '4');
    const loadA = tokenA.loadSnapshot();
    const loadB = tokenB.loadSnapshot();
    assert.equal(harness.loadCalls.battleToken, 1);
    assert.deepEqual(harness.calls.typeArgs, ['3', '4']);
    harness.flush('battleToken');
    assert.equal(await loadA, true);
    assert.equal(await loadB, true);
});
