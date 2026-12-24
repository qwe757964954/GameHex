import { applyInstanceOverrides } from './helpers/prefab-overrides';

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
    CMD_COMMON_STATE,
    EMPTY_TASK_STATE,
    MAIN_TASK_HERO_TARGET_TYPE,
    canClaimOf,
    pickFirstTaskRow,
    taskDetailTitleOf,
    taskEntryLabelOf,
    taskTitleOf,
} from '../assets/script/app/maintask/MainTaskTable';
import type { IMainTaskRow, IMainTaskState } from '../assets/script/app/maintask/MainTaskTable';
import { GET_HERO_TEXTS, MAIN_TASK_TEXTS } from '../assets/script/app/maintask/MainTaskTexts';
import { MT_ART_NAMES, MT_ART_SLICED, MT_ART_TILED } from '../assets/script/app/maintask/MainTaskArt';
import { parseItemRows, parseRolePropertyRows, rewardGoodsOf } from '../assets/script/app/common/ResTypes';
import { resolveRewardIconRef } from '../assets/script/app/common/RewardIcon';
import { RESOURCE_ICON_ART_ROOT } from '../assets/script/app/ArtPaths';
import { assetExists, assetPath } from './helpers/asset-paths';


const CANVAS_W = 720;
const CANVAS_H = 1280;

const DETAIL_PREFAB = assetPath('ui/MainTask/MainTaskDetail.prefab');
const ENTRY_PREFAB = assetPath('ui/MainTask/MainTaskEntry.prefab');
const ARENA_PREFAB = assetPath('ui/main/ArenaRoot.prefab');

const DETAIL_SRC = readFileSync('assets/script/app/maintask/MainTaskDetailPage.ts', 'utf8');
const ENTRY_SRC = readFileSync('assets/script/app/maintask/MainTaskEntry.ts', 'utf8');
const REPO_SRC = readFileSync('assets/script/app/maintask/MainTaskRepository.ts', 'utf8');

function prefabUuid(path: string): string {
    return (JSON.parse(readFileSync(`${path}.meta`, 'utf8')) as { uuid: string }).uuid;
}

function loadPrefab(path: string): any[] {
    return JSON.parse(readFileSync(path, 'utf8')) as any[];
}

function byId(o: any[], id: number): any {
    return o[id];
}

function compOf(prefab: any[], nodeId: number, type: string): any | null {
    for (const c of prefab[nodeId]._components ?? []) {
        const comp = byId(prefab, c.__id__);
        if (comp?.__type__ === type) return comp;
    }
    return null;
}

function scriptTypes(prefab: any[], nodeId: number): string[] {
    const out: string[] = [];
    for (const c of prefab[nodeId]._components ?? []) {
        const t = byId(prefab, c.__id__)?.__type__;
        if (typeof t === 'string' && t.length === 23 && !t.startsWith('cc.')) out.push(t);
    }
    return out;
}

function scriptOf(prefab: any[], nodeId: number, cid: string): any | null {
    for (const c of prefab[nodeId]._components ?? []) {
        const comp = byId(prefab, c.__id__);
        if (comp?.__type__ === cid) return comp;
    }
    return null;
}

interface IRect {
    l: number; r: number; b: number; t: number;
}

interface INodeRect extends IRect {
    name: string;
    id: number;
    depth: number;
}

function collectRects(prefab: any[]): Map<string, INodeRect> {
    const out = new Map<string, INodeRect>();
    const childrenOf = new Map<number, number[]>();
    prefab.forEach((o, id) => {
        if (o?.__type__ !== 'cc.Node' || !o._lpos) return;
        const pid = o._parent?.__id__;
        if (typeof pid === 'number') {
            if (!childrenOf.has(pid)) childrenOf.set(pid, []);
            childrenOf.get(pid)!.push(id);
        }
    });
    const walk = (id: number, ox: number, oy: number, depth: number, prefix: string): void => {
        const o = prefab[id];
        const uit = compOf(prefab, id, 'cc.UITransform');
        const size = uit?._contentSize ?? { width: 0, height: 0 };
        const anchor = uit?._anchorPoint ?? { x: 0.5, y: 0.5 };
        const cx = ox + o._lpos.x;
        const cy = oy + o._lpos.y;
        const key = depth === 0 ? o._name : (prefix ? `${prefix}/${o._name}` : o._name);
        out.set(key, {
            name: o._name,
            id,
            depth,
            l: cx - anchor.x * size.width,
            r: cx + (1 - anchor.x) * size.width,
            b: cy - anchor.y * size.height,
            t: cy + (1 - anchor.y) * size.height,
        });
        for (const child of childrenOf.get(id) ?? []) walk(child, cx, cy, depth + 1, depth === 0 ? '' : key);
    };
    walk(1, 0, 0, 0, '');
    return out;
}

const DESIGN_H = 1610;
function lanhuRect(x: number, y: number, w: number, h: number): IRect {
    return {
        l: x - CANVAS_W / 2,
        r: x + w - CANVAS_W / 2,
        b: DESIGN_H / 2 - (y + h),
        t: DESIGN_H / 2 - y,
    };
}

function assertRect(actual: IRect | undefined, expected: IRect, label: string): void {
    assert.ok(actual, `${label}：prefab 里没有这个节点`);
    const tol = 0.6;
    for (const key of ['l', 'r', 'b', 't'] as const) {
        assert.ok(
            Math.abs(actual[key] - expected[key]) <= tol,
            `${label}.${key}：期望 ${expected[key]}，实际 ${actual[key]}（容差 ${tol}）`,
        );
    }
}

function deepBorder(obj: any): any | null {
    if (!obj || typeof obj !== 'object') return null;
    if (typeof obj.borderTop === 'number') return obj;
    for (const v of Object.values(obj)) {
        const hit = deepBorder(v);
        if (hit) return hit;
    }
    return null;
}

function stripComments(src: string): string {
    return src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/([^:'"\\])\/\/[^\n]*$/gm, '$1')
        // `@property({ tooltip: '…' })` 是**字符串**不是注释，但它是给人看的说明、不是展示文案，
        // 不该被 E11 判成「视图里写死了中文」。
        .replace(/tooltip:\s*'[^']*'/g, "tooltip: ''");
}

function methodBody(src: string, name: string): string {
    const mods = '(?:private |protected |public )?(?:static )?(?:async )?';
    const start = src.search(new RegExp(`\\n\\s*${mods}${name}\\s*\\(`));
    assert.ok(start >= 0, `源码里找不到方法 ${name}`);
    const from = src.slice(start);
    const end = from.search(/\n {4}\}/);
    return end >= 0 ? from.slice(0, end) : from;
}


function rowOf(over: Partial<IMainTaskRow> & { resId: number }): IMainTaskRow {
    return {
        preResId: 0,
        targetType: 8,
        maxCount: 10,
        reward: [{ resId: 200, number: 7 }],
        name: '累计讨伐精英{count}个',
        goto: 0,
        ...over,
    };
}

function mapOf(rows: readonly IMainTaskRow[]): Map<number, IMainTaskRow> {
    return new Map(rows.map((r) => [r.resId, r]));
}

function stateOf(count: number, rewardState: number): IMainTaskState {
    return { count, rewardState };
}

const ROWS = mapOf([
    rowOf({ resId: 500004, preResId: 3, targetType: 20, name: '升到{count}级', maxCount: 12 }),
    rowOf({ resId: 500001, preResId: 1, targetType: 8, name: '升到{count}级', maxCount: 2 }),
    rowOf({ resId: 500002, preResId: 2, targetType: 6, name: '通关{count}次', maxCount: 5 }),
    rowOf({ resId: 990001, preResId: 0, targetType: MAIN_TASK_HERO_TARGET_TYPE, name: '10级领取', maxCount: 10 }),
]);


test('A1 排除 targetType = 99（那是「10级领取」那条独立支线）', () => {
    const states = new Map<number, IMainTaskState>([
        [990001, stateOf(0, CMD_COMMON_STATE.UNDONE)],
        [500001, stateOf(0, CMD_COMMON_STATE.UNDONE)],
    ]);
    const pick = pickFirstTaskRow(ROWS, states);
    assert.ok(pick, '应当选出一条');
    assert.notEqual(pick.row.targetType, MAIN_TASK_HERO_TARGET_TYPE, '不能选到 99 那条');
    assert.equal(pick.row.resId, 500001, '99 的 preResId 最小，若没排除就会选它');
});

test('A2 只认 UNDONE / FINISH —— REWARDED（已领）跳过、继续往后找', () => {
    const states = new Map<number, IMainTaskState>([
        [500001, stateOf(2, CMD_COMMON_STATE.REWARDED)],
        [500002, stateOf(0, CMD_COMMON_STATE.UNDONE)],
    ]);
    const pick = pickFirstTaskRow(ROWS, states);
    assert.ok(pick);
    assert.equal(pick.row.resId, 500002, '500001 已领完 ⇒ 应顺延到 500002');
});

test('A3 顺序按 preResId 升序（不是 resId）', () => {
    const states = new Map<number, IMainTaskState>([
        [500001, stateOf(0, CMD_COMMON_STATE.UNDONE)],
        [500002, stateOf(0, CMD_COMMON_STATE.UNDONE)],
        [500004, stateOf(0, CMD_COMMON_STATE.UNDONE)],
    ]);
    const pick = pickFirstTaskRow(ROWS, states);
    assert.ok(pick);
    const rows = mapOf([
        rowOf({ resId: 100, preResId: 9 }),
        rowOf({ resId: 900, preResId: 1 }),
    ]);
    const states2 = new Map<number, IMainTaskState>([
        [100, stateOf(0, CMD_COMMON_STATE.UNDONE)],
        [900, stateOf(0, CMD_COMMON_STATE.UNDONE)],
    ]);
    const pick2 = pickFirstTaskRow(rows, states2);
    assert.ok(pick2);
    assert.equal(pick2.row.resId, 900, 'preResId=1 的那条在前（resId=100 的 preResId=9 更靠后）');
});

test('A4 preResId 打平时按 resId 升序 tie-break（不靠 Map 迭代序）', () => {
    const rows = mapOf([
        rowOf({ resId: 700, preResId: 5 }),
        rowOf({ resId: 300, preResId: 5 }),
    ]);
    const states = new Map<number, IMainTaskState>([
        [700, stateOf(0, CMD_COMMON_STATE.UNDONE)],
        [300, stateOf(0, CMD_COMMON_STATE.UNDONE)],
    ]);
    const pick = pickFirstTaskRow(rows, states);
    assert.ok(pick);
    assert.equal(pick.row.resId, 300, '打平时取 resId 小的');
});

test('A5 缓存里没有的行直接跳过（老端会对 null 调 GetRef() 崩）', () => {
    const states = new Map<number, IMainTaskState>([
        [500002, stateOf(1, CMD_COMMON_STATE.FINISH)],
    ]);
    const pick = pickFirstTaskRow(ROWS, states);
    assert.ok(pick, '有缓存行的那条要能选出来');
    assert.equal(pick.row.resId, 500002);
});

test('A6 一条候选都没有 ⇒ null（缓存全空 / 全领完 / 表为空）', () => {
    assert.equal(pickFirstTaskRow(ROWS, new Map()), null, '缓存全空');
    assert.equal(
        pickFirstTaskRow(ROWS, new Map([
            [500001, stateOf(2, CMD_COMMON_STATE.REWARDED)],
            [500002, stateOf(5, CMD_COMMON_STATE.REWARDED)],
            [500004, stateOf(12, CMD_COMMON_STATE.REWARDED)],
            [990001, stateOf(0, CMD_COMMON_STATE.UNDONE)],
        ])),
        null,
        '常规任务全领完 + 只剩 99 那条 ⇒ null',
    );
    assert.equal(pickFirstTaskRow(new Map(), new Map()), null, '表为空');
});

test('A7 返回的 row 与 state 是同一对（不能错配到别人身上）', () => {
    const states = new Map<number, IMainTaskState>([
        [500001, stateOf(1, CMD_COMMON_STATE.FINISH)],
        [500002, stateOf(4, CMD_COMMON_STATE.UNDONE)],
    ]);
    const pick = pickFirstTaskRow(ROWS, states);
    assert.ok(pick);
    assert.equal(pick.row.resId, 500001);
    assert.equal(pick.state.count, 1, '拿走的是 500001 的 count，不是 500002 的 4');
    assert.ok(canClaimOf(pick.state.rewardState), 'FINISH ⇒ canClaim');
});

test('A8 夹具自检：EMPTY_TASK_STATE 是 UNDONE 且 count=0', () => {
    assert.equal(EMPTY_TASK_STATE.count, 0);
    assert.equal(EMPTY_TASK_STATE.rewardState, CMD_COMMON_STATE.UNDONE);
    assert.equal(CMD_COMMON_STATE.UNDONE, 0);
    assert.equal(CMD_COMMON_STATE.FINISH, 1);
    assert.equal(CMD_COMMON_STATE.REWARDED, 2);
});


test('B1 taskTitleOf 把 {count} 替换成进度上限（不是当前进度）', () => {
    const row = rowOf({ resId: 1, name: '升到{count}级', maxCount: 12 });
    assert.equal(taskTitleOf(row), '升到12级', '占位值 = param.count（上限）');
    const noPlaceholder = rowOf({ resId: 1, name: '累计讨伐精英10个', maxCount: 12 });
    assert.equal(taskTitleOf(noPlaceholder), '累计讨伐精英10个', '没有占位符时原样输出');
});

test('B2 taskTitleOf 只替换第一处占位（与老端 String.replace(string) 同口径）', () => {
    const row = rowOf({ resId: 1, name: '{count}个{count}', maxCount: 3 });
    assert.equal(taskTitleOf(row), '3个{count}', '`String.replace` 传字符串只换第一处');
});

test('B3 详情标题：`title (x/y)` —— **带一个空格**', () => {
    const row = rowOf({ resId: 1, name: '累计讨伐精英{count}个', maxCount: 10 });
    const state = stateOf(0, CMD_COMMON_STATE.UNDONE);
    const text = taskDetailTitleOf(row, state);
    assert.equal(text, '累计讨伐精英10个 (0/10)');
    assert.ok(text.includes('个 ('), '任务名与括号之间必须有空格');
    assert.ok(!text.includes('\n'), '详情标题是一行');
});

test('B4 入口文案：`title\\n(x/y)` —— **两行**', () => {
    const row = rowOf({ resId: 1, name: '累计击败精英5个', maxCount: 5 });
    const state = stateOf(0, CMD_COMMON_STATE.UNDONE);
    assert.equal(taskEntryLabelOf(row, state), '累计击败精英5个\n(0/5)');
    assert.equal(taskEntryLabelOf(row, state).split('\n').length, 2);
});

test('B5 详情 / 入口用的是同一份进度与上限（只有换行不同）', () => {
    const row = rowOf({ resId: 1, name: '升到{count}级', maxCount: 12 });
    const state = stateOf(7, CMD_COMMON_STATE.UNDONE);
    const detail = taskDetailTitleOf(row, state);
    const entry = taskEntryLabelOf(row, state);
    assert.equal(detail, '升到12级 (7/12)');
    assert.equal(entry, '升到12级\n(7/12)');
    assert.equal(detail.replace(' (', '\n('), entry, '两者只差「空格 → 换行」');
});


test('C1 MT_ART_NAMES 每个 key 都在磁盘上（相对 assets/resources/image）', () => {
    const keys = Object.keys(MT_ART_NAMES);
    assert.ok(keys.length >= 11, `至少要 11 个 key（详情 5 + 入口 2 + 10级领取 4）实际 ${keys.length}`);
    const missing: string[] = [];
    for (const [key, rel] of Object.entries(MT_ART_NAMES)) {
        if (!existsSync(assetPath(`image/${rel}.png`))) missing.push(`${key} → ${rel}.png`);
    }
    assert.deepEqual(missing, [], `缺图（静默留白）：\n  ${missing.join('\n  ')}`);
});

test('C2 MT_ART_NAMES 的路径两两不同（同图必须指同一个 key，别拷副本）', () => {
    const seen = new Map<string, string>();
    const dup: string[] = [];
    for (const [key, rel] of Object.entries(MT_ART_NAMES)) {
        const prev = seen.get(rel);
        if (prev) dup.push(`${rel}：${prev} 与 ${key}`);
        seen.set(rel, key);
    }
    assert.deepEqual(dup, [], `同一张图被登记两次：\n  ${dup.join('\n  ')}`);
});

test('C3 MT_ART_SLICED ↔ `.meta` border 双向对账（在名单里 ⇔ border 有非 0）', () => {
    const bad: string[] = [];
    for (const [key, rel] of Object.entries(MT_ART_NAMES)) {
        const metaPath = assetPath(`image/${rel}.png.meta`);
        if (!existsSync(metaPath)) {
            bad.push(`${key}：没有 .meta（${metaPath}）`);
            continue;
        }
        const border = deepBorder(JSON.parse(readFileSync(metaPath, 'utf8')));
        const hasBorder = !!border
            && [border.borderTop, border.borderBottom, border.borderLeft, border.borderRight]
                .some((v) => typeof v === 'number' && v > 0);
        const inList = MT_ART_SLICED.has(key);
        if (hasBorder !== inList) {
            bad.push(`${key}：名单里=${inList}，.meta border=${hasBorder}`
                + `（${rel}）—— 名单有名字但没打九宫 ⇒ 九宫图按 SIMPLE 拉伸会糊`);
        }
    }
    assert.deepEqual(bad, [], `九宫对账失败：\n  ${bad.join('\n  ')}`);
});

test('C4 MT_ART_TILED 为空（本模块一张平铺图都没有）', () => {
    assert.equal(MT_ART_TILED.size, 0);
});

test('C5 本模块自有图落在 maintask/ 下，公用皮指 common/ 与 main/hud/（复用既有真源，不拷副本）', () => {
    const wrong: string[] = [];
    for (const [key, rel] of Object.entries(MT_ART_NAMES)) {
        const ok = rel.startsWith('maintask/')
            || rel.startsWith('common/')
            || rel.startsWith('main/hud/');
        if (!ok) wrong.push(`${key} → ${rel}`);
    }
    assert.deepEqual(wrong, [], `路径不在允许的目录下：\n  ${wrong.join('\n  ')}`);
});


const detail = loadPrefab(DETAIL_PREFAB);
const entry = loadPrefab(ENTRY_PREFAB);

test('D1 详情弹窗：根节点 720×1280、锚点 (0.5,0.5)、挂 MainTaskDetailPage', () => {
    const root = detail[1];
    assert.equal(root._name, 'MainTaskDetail');
    const uit = compOf(detail, 1, 'cc.UITransform');
    assert.equal(uit._contentSize.width, CANVAS_W);
    assert.equal(uit._contentSize.height, CANVAS_H);
    assert.deepEqual(uit._anchorPoint, { __type__: 'cc.Vec2', x: 0.5, y: 0.5 });
    assert.equal(root._lpos.x, 0);
    assert.equal(root._lpos.y, 0);
    assert.equal(root._active, true, '根节点必须激活');
    const cids = scriptTypes(detail, 1);
    assert.equal(cids.length, 1, `根上应恰有 1 个脚本，实际 ${cids.length}`);
});

test('D2 详情弹窗：根子序 = Dim → PopBg（除遮罩外全部内容收进面板）', () => {
    const names = (detail[1]._children ?? []).map((c: any) => byId(detail, c.__id__)._name);
    assert.deepEqual(names, ['Dim', 'PopBg']);
});

test('D2b 详情弹窗根节点挂全边 cc.Widget —— Dim 才能随常驻层一起撑满长屏', () => {
    const widget = compOf(detail, 1, 'cc.Widget');
    assert.ok(widget, '根节点缺 cc.Widget：长屏下 Dim 只铺 720×1280，上下露底');
    assert.equal(widget._alignFlags, 45, '`LEFT|RIGHT|TOP|BOTTOM`（8 | 32 | 1 | 4）—— 四边对齐');
    assert.equal(widget._alignMode, 2, 'ALWAYS —— 与其它弹窗根节点同口径');
    assert.equal(widget._target, null, '目标为 null = 相对父节点（Popup 常驻层）');
    for (const key of ['_left', '_right', '_top', '_bottom']) {
        assert.equal(widget[key], 0, `${key} 必须为 0`);
    }
});

test('D3 详情弹窗：几何逐项对蓝湖「任务弹窗」稿（720×1610，image_id 70bbddae）', () => {
    const rects = collectRects(detail);
    const cases: [string, [number, number, number, number]][] = [
        ['PopBg', [51, 488, 618, 568]],
        ['PopBg/PanelWindow', [51, 488, 618, 568]],
        ['PopBg/TitleRibbon', [159, 433, 399, 116]],
        ['PopBg/TitleLabel', [286, 478, 149, 36]],
        ['PopBg/TaskTitle', [110.5, 626, 500, 36]],
        ['PopBg/RewardFrame', [97, 721, 526, 136]],
        ['PopBg/RewardList', [199, 739, 322, 100]],
        ['PopBg/RewardList/Slot1', [199, 739, 100, 100]],
        ['PopBg/BtnGo', [261, 899, 207, 86]],
        // 关闭按钮 2026-12-14 起统一成红色圆 X 64x64、贴面板底边下方居中（规范 §187），
        // 设计稿本身没有关闭按钮，这里不再按旧惯例判它的矩形（全局守卫见 tests/close-button-placement.test.ts）
    ];
    for (const [path, [x, y, w, h]] of cases) {
        assertRect(rects.get(path), lanhuRect(x, y, w, h), path);
    }
});

test('D4 弹窗底图必须**填满**弹窗 —— 引擎把 `topext/bottomext` 当位移了，这里是手工修的', () => {
    const rects = collectRects(detail);
    const pop = rects.get('PopBg');
    const plate = rects.get('PopBg/PanelWindow');
    assert.ok(pop && plate);
    assertRect(plate!, pop!, 'PopBg/PanelWindow');
    assert.ok(plate!.t - plate!.b > 560, `底图高度应 ≈ 568，实际 ${plate!.t - plate!.b}`);
});

test('D5 「前往」文字必须居中且铺满按钮宽 —— `autoSize="shrink"` 两条 relation 会被引擎叠加', () => {
    const rects = collectRects(detail);
    const btn = rects.get('PopBg/BtnGo');
    const label = rects.get('PopBg/BtnGo/GoLabel');
    assert.ok(btn && label);
    assert.equal(Math.round(btn!.r - btn!.l), 207);
    assert.equal(Math.round(label!.l), Math.round(btn!.l), '左边界必须与按钮齐平（居中 ⇒ 宽=父宽）');
    assert.equal(Math.round(label!.r), Math.round(btn!.r), '右边界同理');
    // 真源语义：`width-width`（宽 = 父宽）**且** `center-center`（中心 = 父中心）。
    // 引擎把两条 relation 线性叠加 ⇒ 当年 FGUI 迁移时算出 `l = 72.5 + 262 = 334.5`（明显偏右）。
});

test('D6 奖励格：8 个槽位、单行、每格 100×100、可见的 3 格在底板内居中、每格挂 RewardItemView', () => {
    const rects = collectRects(detail);
    const view = rects.get('PopBg/RewardList');
    assert.ok(view, '没有 RewardList');
    const frame = rects.get('PopBg/RewardFrame')!;
    const slots: string[] = [];
    for (let i = 1; i <= 8; i += 1) slots.push(`PopBg/RewardList/Slot${i}`);
    const rectsOfSlots = slots.map((p) => rects.get(p));
    for (const [i, r] of rectsOfSlots.entries()) {
        assert.ok(r, `${slots[i]} 不存在`);
        assert.equal(Math.round(r!.r - r!.l), 100, `${slots[i]} 宽应为 100`);
        assert.equal(Math.round(r!.t - r!.b), 100, `${slots[i]} 高应为 100`);
    }
    const active = slots.map((p) => rects.get(p)!.id)
        .filter((id) => detail[id]._active !== false);
    assert.equal(active.length, 3, `预置可见槽位应为 3 个（设计稿是 3 个奖励），实际 ${active.length}`);
    const shown = rectsOfSlots.slice(0, 3) as INodeRect[];
    const leftPad = shown[0]!.l - frame.l;
    const rightPad = frame.r - shown[2]!.r;
    assert.ok(Math.abs(leftPad - rightPad) <= 0.6, `奖励排左右不居中：${leftPad} vs ${rightPad}`);
    assert.ok(Math.abs((shown[0]!.t + shown[0]!.b) / 2 - (frame.t + frame.b) / 2) <= 0.6,
        '奖励排垂直没落在底板中线');
    assert.ok(shown[0]!.l >= frame.l - 0.6 && shown[2]!.r <= frame.r + 0.6, '奖励排横向溢出底板');
    assert.ok(Math.abs((view!.r - view!.l) - 322) <= 0.6, `RewardList 宽应为 322，实际 ${view!.r - view!.l}`);
    const goodsBoxCid = scriptTypes(detail, rectsOfSlots[0]!.id)[0];
    assert.ok(goodsBoxCid, 'Slot1 上没挂脚本');
    for (const r of rectsOfSlots) {
        const cids = scriptTypes(detail, r!.id);
        assert.deepEqual(cids, [goodsBoxCid], `槽位 ${r!.name} 的脚本不对：${cids.join(',')}`);
        const comp = scriptOf(detail, r!.id, goodsBoxCid);
        for (const prop of ['frame', 'icon', 'num', 'rate']) {
            assert.equal(
                typeof comp?.[prop]?.__id__, 'number',
                `槽位 ${r!.name} 的 @property \`${prop}\` 没绑上（静默 null ⇒ 空格子）`,
            );
        }
    }
});

test('D7 奖励格步进 111（= 100 + 间距 11），与 `cc.Layout` 配置同口径', () => {
    const rects = collectRects(detail);
    const view = rects.get('PopBg/RewardList')!;
    const s1 = rects.get('PopBg/RewardList/Slot1')!;
    const s2 = rects.get('PopBg/RewardList/Slot2')!;
    const s3 = rects.get('PopBg/RewardList/Slot3')!;
    assert.ok(Math.abs((s2.l - s1.l) - 111) <= 0.6, `列步进应为 111，实际 ${s2.l - s1.l}`);
    assert.ok(Math.abs((s3.l - s1.l) - 222) <= 0.6, `第 3 格应在 222 处，实际 ${s3.l - s1.l}`);
    assert.ok(Math.abs((s2.l + s2.r) / 2 - (view.l + view.r) / 2) <= 0.6, '整排没有相对容器居中');
    assert.ok(Math.abs((s2.t + s2.b) / 2 - (view.t + view.b) / 2) <= 0.6, '整排垂直没居中');
});

test('D8 「前往」按钮底图必须铺满按钮（loader 的 `fill="scaleFree"` = 拉伸填满元素盒）', () => {
    const rects = collectRects(detail);
    const btn = rects.get('PopBg/BtnGo')!;
    const plate = rects.get('PopBg/BtnGo/GoPlate')!;
    assert.ok(Math.abs((plate.r - plate.l) - (btn.r - btn.l)) <= 0.6,
        `底图宽 ${plate.r - plate.l} ≠ 按钮宽 ${btn.r - btn.l}`);
    assert.ok(Math.abs((plate.t - plate.b) - (btn.t - btn.b)) <= 0.6,
        `底图高 ${plate.t - plate.b} ≠ 按钮高 ${btn.t - btn.b}`);
    // 出处：`按钮_公共_通用` 的 `icon` 声明 `size="50,50"`，被 `width-width,height-height`
    // relation 拉到 195×90；布局引擎在 relation 改尺寸后没重算「内容盒」⇒ 停在 50×50。
    // 已在 `tmp/_fgui_layout.mjs` 修（relation 改尺寸后同步拉伸型内容盒）。
});

test('D9 九宫图必须 `_type = SLICED(1)`、非九宫图必须 `SIMPLE(0)`（错了会拉伸变形/糊）', () => {
    const rects = collectRects(detail);
    for (const path of ['PopBg/PanelWindow', 'PopBg/RewardFrame', 'PopBg/BtnGo/GoPlate']) {
        const r = rects.get(path);
        assert.ok(r, `${path} 不存在`);
        const sprite = compOf(detail, r!.id, 'cc.Sprite');
        assert.ok(sprite, `${path} 上没有 cc.Sprite（会静默留白）`);
        assert.ok(sprite._spriteFrame, `${path} 的 spriteFrame 是 null（图没绑上 ⇒ 静默留白）`);
        assert.equal(sprite._type, 1, `${path} 的 _type 应为 SLICED(1)`);
        assert.equal(sprite._sizeMode, 0, `${path} 的 sizeMode 应为 CUSTOM(0)（其他模式会按原图回写 contentSize）`);
    }
    for (const path of ['PopBg/TitleRibbon', 'PopBg/CloseBtn']) {
        const r = rects.get(path);
        assert.ok(r, `${path} 不存在`);
        const sprite = compOf(detail, r!.id, 'cc.Sprite');
        assert.ok(sprite?._spriteFrame, `${path} 的 spriteFrame 是 null（图没绑上 ⇒ 静默留白）`);
        assert.equal(sprite._type, 0, `${path} 没有九宫 ⇒ 必须是 SIMPLE(0)`);
    }
});

test('D10 关闭按钮必须是真 `cc.Button`（否则 `CLICK` 事件永远不触发）', () => {
    const rects = collectRects(detail);
    for (const path of ['PopBg/CloseBtn', 'PopBg/BtnGo']) {
        const r = rects.get(path)!;
        assert.ok(compOf(detail, r.id, 'cc.Button'), `${path} 上没有 cc.Button —— 绑 CLICK 会是死按钮`);
    }
});

test('D11 详情弹窗节点默认显示，仅预置奖励槽位与概率标签隐藏', () => {
    const off: string[] = [];
    const rects = collectRects(detail);
    for (const [path, r] of rects) {
        if (detail[r.id]._active !== false) continue;
        if (/\/Rate$/.test(path)) continue;
        if (/^PopBg\/RewardList\/Slot[4-8]$/.test(path)) continue;
        off.push(path);
    }
    assert.deepEqual(off, [], `这些节点被烘成了隐藏（除多余奖励槽与倍率，本 prefab 一个都不该有）：\n  ${off.join('\n  ')}`);
});

test('D12 入口 HUD：根 221×66、锚点 (0.5,0.5)、`_active = true`、挂 MainTaskEntry', () => {
    const root = entry[1];
    assert.equal(root._name, 'MainTaskEntry');
    const uit = compOf(entry, 1, 'cc.UITransform');
    assert.equal(uit._contentSize.width, 221);
    assert.equal(uit._contentSize.height, 66);
    assert.deepEqual(uit._anchorPoint, { __type__: 'cc.Vec2', x: 0.5, y: 0.5 });
    assert.equal(root._active, true, '烘成 false = 永不刷新的死锁，且一条错都不报');
    assert.equal(scriptTypes(entry, 1).length, 1);
});

test('D13 入口 HUD：根子序 = Bg → Icon → Label → RedDot（红点在最上层），且红点烘隐藏', () => {
    const names = (entry[1]._children ?? []).map((c: any) => byId(entry, c.__id__)._name);
    assert.deepEqual(names, ['Bg', 'Icon', 'Label', 'RedDot']);
    assert.equal(names[names.length - 1], 'RedDot', '红点必须压在最上层（底图 / 图标 / 文字都在它下面）');
    const rects = collectRects(entry);
    const redDot = rects.get('RedDot')!;
    assert.equal(entry[redDot.id]._active, false, '红点初始必须隐藏（老端由 OnRDUpdate 驱动，规则 82 每趟无条件写）');
    const dotChildren = (entry[redDot.id]._children ?? []).map((c: any) => byId(entry, c.__id__)._name);
    assert.deepEqual(dotChildren, ['Icon', 'Spine', 'Title'], '红点结构必须是 Icon → Spine → Title');
    for (const name of dotChildren) {
        assert.equal(entry[rects.get(`RedDot/${name}`)!.id]._active, false, `红点的 ${name} 初始也要隐藏`);
    }
});

test("D14 任务入口：底图/图标/文字三段横向排布，图标落在左绿块里", () => {
    const rects = collectRects(entry);
    const root = rects.get('MainTaskEntry')!;
    for (const [name, width, height] of [['Bg',221,66], ['Icon',48,44], ['Label',145,44]] as const) {
        const box = rects.get(name)!;
        assert.equal(Math.round(box.r-box.l), width, name);
        assert.equal(Math.round(box.t-box.b), height, name);
        assert.ok(box.l >= root.l-2 && box.r <= root.r+2, `${name} 溢出了根节点`);
    }
    const bg = rects.get('Bg')!;
    const icon = rects.get('Icon')!;
    const label = rects.get('Label')!;
    const greenRight = bg.l + 65 * ((bg.r - bg.l) / 221);
    assert.ok(icon.l >= bg.l && icon.r <= greenRight, `图标必须整个落在左绿块内（绿块右沿 ${greenRight}）`);
    assert.ok(label.l > greenRight, '文字必须在右侧深灰条里，别压在绿块上');
});

test("D15 任务入口文字：两行（名称 + 进度）、20 号粗体描边、可换行", () => {
    const rects = collectRects(entry);
    const label = compOf(entry, rects.get('Label')!.id, 'cc.Label');
    assert.equal(label._fontSize,20);
    assert.equal(label._overflow,2, 'SHRINK：长任务名按框宽自动缩，不溢出深灰条');
    assert.equal(label._enableWrapText,true, '两行文案靠 `\\n` 换行，必须开 wrap');
    assert.equal(label._string,'任务', 'prefab 只是占位；运行期一律写 `entryLabel`');
    assert.equal(label._isBold,true);
    assert.equal(label._enableOutline,true);
});

test('D15b 入口文案取任务名称字段（`snapshot.entryLabel`），不再写死「任务」', () => {
    const body = methodBody(ENTRY_SRC, 'applySnapshot');
    assert.ok(body.includes('snapshot.entryLabel'), '入口必须暴露任务名（taskMain.name + 进度），不是固定短标题');
    assert.ok(!body.includes('MAIN_TASK_TEXTS.entryLabel'), '旧固定短标题已退场');
    const row = rowOf({ resId: 1, name: '通关完第{count}关', maxCount: 6 });
    assert.equal(taskEntryLabelOf(row, stateOf(5, CMD_COMMON_STATE.UNDONE)), '通关完第6关\n(5/6)');
});

test('D15c 入口两张图是 maintask 新资源，且都不是九宫（border 全 0）', () => {
    const frameOf = (id: number): string => compOf(entry, id, 'cc.Sprite')._spriteFrame.__uuid__;
    const uuidOf = (rel: string): string => JSON.parse(
        readFileSync(assetPath(`image/${rel}.png.meta`), 'utf8'),
    ).uuid;
    const rects = collectRects(entry);
    assert.equal(frameOf(rects.get('Bg')!.id), `${uuidOf(MT_ART_NAMES.entryBg)}@f9941`);
    assert.equal(frameOf(rects.get('Icon')!.id), `${uuidOf(MT_ART_NAMES.entryIcon)}@f9941`);
    for (const key of ['entryBg', 'entryIcon']) {
        assert.ok(!MT_ART_SLICED.has(key), `${key} 不是九宫图，别登记进 MT_ART_SLICED`);
    }
});


test('E1 详情弹窗的 prefabPath 与磁盘目录逐字一致（大小写敏感）', () => {
    const m = DETAIL_SRC.match(/static\s+prefabPath\s*=\s*'([^']+)'/);
    assert.ok(m, 'MainTaskDetailPage 里没有 static prefabPath');
    assert.equal(m![1], 'ui/MainTask/MainTaskDetail');
    assert.ok(assetExists('ui/MainTask/MainTaskDetail.prefab'),
        'prefabPath 指向的文件不存在（真机 resources.load 失败 ⇒ 空弹窗）');
});

test('E2 详情弹窗：已挂 Button 的关闭与前往按钮只绑定 CLICK', () => {
    const body = methodBody(DETAIL_SRC, 'onInit');
    assert.ok(body.includes('Button.EventType.CLICK'));
    assert.ok(body.includes('this.closeButton'));
    assert.ok(body.includes('this.btnGo'));
    assert.ok(!body.includes('TOUCH_END'));
});

test('E3 详情弹窗把前往和关窗时机交给公共导航', () => {
    const body = methodBody(DETAIL_SRC, 'onGoClick');
    assert.match(body, /requestMainJump\(this, \{ mainTaskType: task\.targetType, goto: task\.goto \}\)/);
    assert.doesNotMatch(body, /this\.(?:close|unload)\(/);
});

test('E4 详情弹窗：奖励格与结算页共用 RewardItemView，不再手动加载图或持有点击回调', () => {
    const body = methodBody(DETAIL_SRC, 'presentRewards');
    assert.ok(body.includes('slot.render({ resId: reward.resId, amount: reward.number })'));
    assert.ok(!DETAIL_SRC.includes('GoodsBox'));
    assert.ok(!DETAIL_SRC.includes('slot.onClick'));
    assert.ok(!DETAIL_SRC.includes('ItemDetailPage.open'));
    assert.ok(!DETAIL_SRC.includes('loadQualityFrameArt'));
});

test('E5 详情弹窗：异步取数回来检查存活与修订号，图片由奖励格自行加载', () => {
    const body = methodBody(DETAIL_SRC, 'reload');
    assert.ok(body.includes('await this.repo.loadFirst()'));
    assert.ok(body.includes('const revision = ++this.loadRevision'));
    assert.ok(body.includes('!this.alive || revision !== this.loadRevision'));
    assert.ok(body.indexOf('!this.alive') < body.indexOf('this.snapshot = snapshot'));
    assert.ok(!methodBody(DETAIL_SRC, 'onClose').includes('this.loadRevision += 1'),
        '关闭由 alive 覆盖，onClose 不再递增 revision');
});

test('E6 入口：显隐归属自己（`onLoad` 调 refresh，且**没有** onEnable 再调一次）', () => {
    assert.ok(methodBody(ENTRY_SRC, 'onLoad').includes('refresh()'), 'onLoad 里要 refresh');
    assert.ok(!/\bonEnable\s*\(/.test(ENTRY_SRC),
        '不能加 onEnable + refresh：会互相触发，且隐藏后再也没人点亮它');
});

test('E6b 入口：订阅 `CmdTask` 缓存变化，销毁时退订', () => {
    assert.ok(methodBody(ENTRY_SRC, 'onLoad').includes('subscribeMainTaskChange'),
        '入口常驻，进度 / 奖励状态由服务端推 CmdTask —— 不订阅就停在打开页面那一刻');
    assert.ok(methodBody(ENTRY_SRC, 'onDestroy').includes('this.unsubscribe'),
        'onDestroy 必须退订，否则节点销毁后回调仍在写 Label / Node');
    const def = ENTRY_SRC.slice(ENTRY_SRC.indexOf('private readonly onTaskCacheChanged'));
    assert.ok(def.slice(0, def.indexOf('};')).includes('this.refresh()'), '缓存变化后必须重读快照');
    assert.ok(REPO_SRC.includes('setEventChange(MAIN_TASK_CACHE'), '订阅必须落在 CmdTask 表');
    assert.ok(REPO_SRC.includes('removeEventChange(MAIN_TASK_CACHE'), '退订必须摘同一张表');
});

test('E7 入口：`applySnapshot` 每处都**无条件写**（规则 82，`_active` 烘的是 true）', () => {
    const body = methodBody(ENTRY_SRC, 'applySnapshot');
    assert.ok(body.includes('this.node.active = snapshot.visible'), 'visible 必须无条件写');
    assert.ok(body.includes('this.label.string ='), 'label 必须无条件写');
    assert.ok(body.includes('this.redDot.hide()'), '红点必须每趟无条件收起（隐藏 ≠ 不写，漏写会留残影）');
    assert.ok(!body.includes('setRedDot(snapshot.showRedDot)'), '红点提示已按需求隐藏，别把驱动加回来');
    assert.ok(!/if\s*\([^)]*!==\s*this\.\w+/.test(body), '不该出现「只在翻转时写」的短路');
});

test('E8 入口：点击分流（可领 ⇒ 领奖；否则 ⇒ 弹详情），与老端同口径', () => {
    const body = methodBody(ENTRY_SRC, 'onClick');
    assert.ok(body.includes('snapshot.canClaim'), 'onClick 必须按 canClaim 分流');
    assert.ok(body.includes('this.claim()'), '可领 ⇒ 直接领奖');
    assert.ok(body.includes('MainTaskDetailPage.open'), '不可领 ⇒ 弹详情');
});

test('E8b 入口：快照没到 / 没配任务时点击也要开面板（8-1 强制立起来的入口不能是死按钮）', () => {
    const body = methodBody(ENTRY_SRC, 'onClick');
    assert.match(body, /if\s*\(!snapshot \|\| !snapshot\.configured\)/, '缺「没有可展示任务」这一支');
    const branch = body.slice(body.indexOf('!snapshot || !snapshot.configured'));
    assert.ok(branch.slice(0, 200).includes('MainTaskDetailPage.open'), '这一支要直接开面板');
});

test('E9 入口：领奖三态提示齐备、有防连点', () => {
    const body = methodBody(ENTRY_SRC, 'claim');
    assert.ok(body.includes('this.busy'), '缺 busy 防连点');
    assert.ok(body.includes('NetRequestStatus.Ok'), "缺 NetRequestStatus.Ok 分支");
    assert.ok(body.includes('NetRequestStatus.Offline') && body.includes('offlineWarn'),
        "NetRequestStatus.Offline 必须与 'failed' 分开提示（一个包都没发 ≠ 服务端拒绝）");
    assert.ok(body.includes('claimFailed'), "缺 'failed' 分支");
});

test('E10 入口：`bindClick` 直接使用 prefab 根节点的 cc.Button（不再退回 TOUCH_END）', () => {
    const body = methodBody(ENTRY_SRC, 'bindClick');
    assert.ok(body.includes('getComponent(Button)'));
    assert.ok(body.includes('button.node.on(Button.EventType.CLICK'));
    assert.ok(!body.includes('Node.EventType.TOUCH_END'), '根节点已挂 cc.Button，不允许再留 TOUCH_END 兜底');
});

test('E11 两个视图脚本里不出现中文字面量（文案唯一出口 = MainTaskTexts）', () => {
    const cjk = /[\u4e00-\u9fff]/;
    const bad: string[] = [];
    for (const [label, src] of [['MainTaskDetailPage.ts', DETAIL_SRC], ['MainTaskEntry.ts', ENTRY_SRC]] as const) {
        stripComments(src).split('\n').forEach((line, i) => {
            if (cjk.test(line)) bad.push(`${label}:${i + 1}  ${line.trim().slice(0, 80)}`);
        });
    }
    assert.deepEqual(bad, [], `视图脚本里出现中文（应走 MainTaskTexts）：\n  ${bad.join('\n  ')}`);
});

test('E12 详情弹窗的槽位几何全部在 MainTaskDetail.prefab 的 Layout 里（100 / 单行 / 间距 11）', () => {
    assert.doesNotMatch(DETAIL_SRC, /const\s+(SLOT_SIZE|SLOT_COLUMNS|VIEW_W|VIEW_H)\s*=/, '槽位几何常量必须已删除');
    const rects = collectRects(detail);
    const rewardIndex = rects.get('PopBg/RewardList')!.id;
    const layout = compOf(detail, rewardIndex, 'cc.Layout');
    assert.ok(layout, 'RewardList 必须挂 cc.Layout');
    assert.equal(layout._layoutType, 1, 'HORIZONTAL（单行；GRID 不会按行居中，1~3 个奖励会左对齐）');
    assert.equal(layout._resizeMode, 1, 'CONTAINER（容器宽随可见槽位数自适应，锚点 0.5 才能整排居中）');
    assert.equal(layout._spacingX, 11, '槽位间距 11（= 蓝湖 111 步进 − 100 本体）');
    assert.equal(layout._spacingY, 0, '单行不需要纵向间距');
    assert.equal(layout._isAlign, true, '对齐（HORIZONTAL 下把子节点横向对齐/纵向归零）');
    const transform = compOf(detail, rewardIndex, 'cc.UITransform');
    assert.deepEqual([transform._contentSize.width, transform._contentSize.height], [322, 100],
        '静态尺寸 = 3 个奖励的单行总宽（运行时由 Layout 按可见槽位重算）');
});


test('F1 文案与 FGUI 原稿逐字一致（标题 / 前往）', () => {
    assert.equal(MAIN_TASK_TEXTS.detailTitle, '任务详情', 'FGUI `popBg` 的 title 覆写');
    assert.equal(MAIN_TASK_TEXTS.goBtn, '前往', 'FGUI `btn_go` 的 Button title');
});

test('F2 领奖三态与「10级领取」**共用同一份字面量**（改一处漏一处必分叉）', () => {
    assert.equal(MAIN_TASK_TEXTS.claimed, GET_HERO_TEXTS.claimed);
    assert.equal(MAIN_TASK_TEXTS.claimFailed, GET_HERO_TEXTS.claimFailed);
    assert.equal(MAIN_TASK_TEXTS.offlineWarn, GET_HERO_TEXTS.offlineWarn);
});

test('F3 prefab 里烘的文案与 MainTaskTexts 一致（标题 / 前往按钮）', () => {
    const rects = collectRects(detail);
    const title = compOf(detail, rects.get('PopBg/TitleLabel')!.id, 'cc.Label');
    assert.equal(title._string, MAIN_TASK_TEXTS.detailTitle);
    const go = compOf(detail, rects.get('PopBg/BtnGo/GoLabel')!.id, 'cc.Label');
    assert.equal(go._string, MAIN_TASK_TEXTS.goBtn);
});

test('F5 两条 console 日志存在（选不出任务 / 缓存没到，都是静默场景）', () => {
    assert.ok(MAIN_TASK_TEXTS.noTaskWarn.includes('[MainTask]'));
    assert.ok(MAIN_TASK_TEXTS.noCmdWarn.includes('[MainTask]'));
});


const arena = loadPrefab(ARENA_PREFAB);
const ARENA_UUID = prefabUuid(ENTRY_PREFAB);

function nestedInstanceOf(prefab: any[], uuid: string): { nodeId: number; info: any; inst: any } | null {
    for (let i = 0; i < prefab.length; i += 1) {
        const o = prefab[i];
        if (o?.__type__ !== 'cc.PrefabInfo' || o.asset?.__uuid__ !== uuid || !o.instance) continue;
        return { nodeId: o.root.__id__, info: o, inst: prefab[o.instance.__id__] };
    }
    return null;
}

function overridesOf(prefab: any[], inst: any): Map<string, any> {
    const out = new Map<string, any>();
    for (const raw of inst.propertyOverrides ?? []) {
        const p = prefab[raw.__id__];
        const path = (p.propertyPath ?? []).join('.');
        out.set(path, p.value);
    }
    return out;
}

test('G1 ArenaRoot 里挂着 MainTaskEntry 的嵌套实例，且只有一处', () => {
    const hits: number[] = [];
    arena.forEach((o, i) => {
        if (o?.__type__ === 'cc.PrefabInfo' && o.asset?.__uuid__ === ARENA_UUID) hits.push(i);
    });
    assert.equal(hits.length, 1, `ArenaRoot 引用 MainTaskEntry 的次数应为 1，实际 ${hits.length}`);
});

test("G2 任务入口归属 BottomHud，使用实例位置并关闭源Widget", () => {
    const found = nestedInstanceOf(arena, ARENA_UUID);
    assert.ok(found);
    const parent=arena[arena[found.nodeId]._parent.__id__];
    assert.equal(parent._name,'BottomHud');
    const resolved=applyInstanceOverrides(entry,arena,found.inst);
    assert.deepEqual(resolved[1]._lpos,{__type__:'cc.Vec3',x:-234.5,y:295,z:0});
    assert.equal(compOf(resolved,1,'cc.Widget')._enabled,false,'宿主位置不应被源Widget覆盖');
});

const NESTED_LABEL = new Map<string, string>([
    [ARENA_UUID, 'MainTaskEntry'],
    [prefabUuid(assetPath('ui/MainTask/GetHeroEntry.prefab')), 'GetHeroEntry'],
]);

function childLabel(nodeId: number): string {
    const node = arena[nodeId];
    if (typeof node?._name === 'string' && node._name) return node._name;
    for (const [uuid, label] of NESTED_LABEL) {
        const found = nestedInstanceOf(arena, uuid);
        if (found && found.nodeId === nodeId) return label;
    }
    return `<#${nodeId}>`;
}

function childLabels(): string[] {
    return (arena[1]._children ?? []).map((c: any) => childLabel(c.__id__));
}

test("G3 顶底HUD均在地图之上，任务与挂机入口同属底部层", () => {
    const names=childLabels();
    assert.ok(names.indexOf('MapRoot') < names.indexOf('BottomHud'));
    assert.ok(names.indexOf('TopHud') < names.indexOf('BottomHud'));
    const hud=arena.find(n=>n.__type__==='cc.Node' && n._name==='BottomHud');
    const labels=hud._children.map((ref:any)=>childLabel(ref.__id__));
    assert.ok(labels.includes('MainTaskEntry'));
    assert.ok(labels.includes('HangRewardEntry'));
});

test('G4 `cc.Widget` 必须烘在**源 prefab** 的根上（挂到嵌套实例根上 = 组件翻倍）', () => {
    const widget = compOf(entry, 1, 'cc.Widget');
    assert.ok(widget, 'MainTaskEntry.prefab 的根上没有 cc.Widget（HUD 不随分辨率贴边）');
    assert.equal(widget._alignFlags, 36, '`RIGHT | BOTTOM`（32 | 4）—— 与 GetHeroEntry 同口径');
    assert.equal(widget._right, 37, '右边缘距父右边 37');
    assert.equal(widget._bottom, 514, '`GetHeroEntry` 的 384 + 自身 120 + 间隙 10');
    assert.equal(widget._left, 0);
    assert.equal(widget._top, 0);
    assert.equal(widget._alignMode, 2, 'ALWAYS —— 每帧对齐，不是 ONCE');
    assert.equal(widget._target, null, '目标为 null = 相对父节点');
});

test('G5 实例侧不许有 `mountedComponents` / `mountedChildren`（否则嵌套实例根上外挂 = 组件翻倍）', () => {
    const found = nestedInstanceOf(arena, ARENA_UUID)!;
    const mounted = [
        ...(found.inst.mountedComponents ?? []),
        ...(found.inst.mountedChildren ?? []),
    ];
    assert.equal(mounted.length, 0,
        '嵌套实例根上挂东西会被 `applyMountedComponents()` push 进 `getWritableComponents()`，'
        + '`UITransform` 就翻倍了 —— 正确做法是把组件烘进源 prefab');
});

test("G6 任务与挂机入口保持上下间隔，避免重叠", () => {
    const found=nestedInstanceOf(arena,ARENA_UUID);assert.ok(found);
    const resolved=applyInstanceOverrides(entry,arena,found.inst);
    const position=resolved[1]._lpos;
    const hud=arena[arena[found.nodeId]._parent.__id__];
    const hangId=hud._children.find((ref:any)=>arena[ref.__id__]._name==='HangRewardEntry').__id__;
    const hang=arena[hangId];
    assert.ok(position.y-48 >= hang._lpos.y+80+10,'任务和挂机入口至少保持 10px 间隔');
});

test('G7 GetHeroEntry（上一轮）的 Widget 也还好好的（没被生成器重跑抹掉）', () => {
    const heroPrefab = loadPrefab(assetPath('ui/MainTask/GetHeroEntry.prefab'));
    const widget = compOf(heroPrefab, 1, 'cc.Widget');
    assert.ok(widget, 'GetHeroEntry.prefab 根上的 cc.Widget 丢了');
    assert.equal(widget._alignFlags, 36);
    assert.equal(widget._right, 37);
    assert.equal(widget._bottom, 384);
});


function readColumnTable(name: string): Record<string, unknown>[] {
    const raw = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as { k: string[]; v: unknown[][] };
    return raw.v.map((row) => {
        const out: Record<string, unknown> = {};
        raw.k.forEach((key, index) => { out[key] = row[index]; });
        return out;
    });
}

test('H1 真实 taskMain 的每个奖励都解析得出图标，且文件在磁盘上', () => {
    const items = parseItemRows(JSON.parse(readFileSync('assets/remoteRef/item.json', 'utf8')) as unknown[]);
    const resources = parseRolePropertyRows(
        JSON.parse(readFileSync('assets/remoteRef/roleProperty.json', 'utf8')) as unknown[],
    );
    const tasks = readColumnTable('taskMain');

    const missing: string[] = [];
    const seenRoots = new Set<string>();
    for (const task of tasks) {
        const taskId = Number(task.resId);
        const rewards = Array.isArray(task.reward) ? task.reward as Record<string, unknown>[] : [];
        for (const reward of rewards) {
            const resId = Number(reward.resId);
            if (!(resId > 0)) continue;
            const info = rewardGoodsOf(resId, items, resources);
            if (!info) {
                missing.push(`任务 ${taskId} 的奖励 resId=${resId} 在 item / roleProperty 里都查不到`);
                continue;
            }
            const ref = resolveRewardIconRef(info);
            assert.ok(ref, `任务 ${taskId} 的奖励 resId=${resId} 解析不出图标（icon="${info.icon}"）`);
            const file = assetPath(`${ref!.root}/${ref!.name}.png`);
            assert.ok(existsSync(file), `任务 ${taskId} 的奖励 resId=${resId} 图标文件不存在：${file}`);
            seenRoots.add(ref!.root);
        }
    }
    assert.deepEqual(missing, [], '奖励资源入表缺口');

    assert.ok(seenRoots.has(RESOURCE_ICON_ART_ROOT), '应该有用 roleProperty 兜的货币奖励（金币 10 / 银币 7 / 体力 9）');
});

test('H2 奖励解析接线：仓储两支都查、详情页委托公共奖励格解析', () => {
    const repo = readFileSync('assets/script/app/maintask/MainTaskRepository.ts', 'utf8');
    assert.ok(/getRefAsync\(ITEM_TABLE/.test(repo), '奖励解析少了 item 这一支');
    assert.ok(/getRefAsync\(ROLE_PROPERTY_TABLE/.test(repo), '奖励解析少了 roleProperty 这一支（货币奖励会全空白）');
    assert.ok(repo.includes('iconIsPath'), 'IRewardEntry 必须带 iconIsPath，否则裸名和路径分不开');

    const page = readFileSync('assets/script/app/maintask/MainTaskDetailPage.ts', 'utf8');
    assert.ok(page.includes('RewardItemView'), '详情页必须复用公共奖励格');
    const rewardItem = readFileSync('assets/script/app/common/RewardItemView.ts', 'utf8');
    const rewardArt = readFileSync('assets/script/app/common/RewardItemArt.ts', 'utf8');
    assert.match(rewardItem, /resolveRewardItemArt/, '公共奖励格表解析统一走 RewardItemArt');
    assert.ok(rewardArt.includes('resBarCellOfRefId(resId, propRows, itemRows)'),
        '奖励解析必须同时支持 roleProperty 与 item');
    assert.ok(!page.includes('loadItemIconArt('), '不能再用 loadItemIconArt 直连（它对 roleProperty 裸名无效）');
});
