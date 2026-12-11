/**
 * 「阵容战力变化」缎带横幅（2026-12-10 第 181 批）。
 *
 * 用户原话：
 * > 「当游戏内养成（宝石，装备，天赋），卡牌升级，上下阵容 影响到阵容内攻击力数值变化时，
 * >   在屏幕中间弹出提示框提示玩家，类似通用提示条的效果，展示 3s，
 * >   同步播放类似战斗中的边缘呼吸脉冲光线（色系和底框相近，边缘粗细约 5px），
 * >   数字动画为当前数值加变化值，数值跳动成最终值（增加时加号 + 绿色，减少时负号 + 红色）」
 *
 * 同日确认两条口径：
 * 1. 横幅写「<最终值> +402」（主数字滚动 + 右侧变化值），不是只写变化值；
 * 2. **只监测战力真值** —— 宝石 / 装备 / 天赋 若没改战力就不弹（它们现在不进战力公式）。
 *
 * 2026-12-10 二次反馈（第 182 批）：文案去掉「战力」二字只留数字，数字块相对横幅居中，
 * 居中量提成 `textCenterX` 供预制体手调。
 *
 * 判据分三层：
 * 1. **曲线**：滚动进度 / 呼吸透明度 / 变化值文本与字色（纯函数，逐值可测）；
 * 2. **监听**：只在真值变了才播、首帧不播、连点合并成一条；
 * 3. **structure**：prefab 用 `zhanli_bg`、5px 边框、根节点 1×1 不吃点击。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
    LINEUP_POWER_BREATH_MIN,
    LINEUP_POWER_BREATH_SECONDS,
    LINEUP_POWER_EDGE_WIDTH,
    LINEUP_POWER_ROLL_SECONDS,
    LINEUP_POWER_TOAST_SECONDS,
    lineupPowerBreathAlpha,
    lineupPowerDeltaRgb,
    lineupPowerDeltaText,
    lineupPowerRollFx,
    lineupPowerTextCenter,
} from '../assets/script/app/common/LineupPowerToastFx';
import { createLineupPowerWatch, LINEUP_POWER_EVENTS } from '../assets/script/app/card/LineupPowerWatch';
import { EventBus } from '../assets/script/framework/event/EventBus';
import { CardLineupEvent } from '../assets/script/app/card/CardLineupEvents';
import { RoleEvent } from '../assets/script/app/role/RoleEvents';

const TOAST = 'assets/script/app/common/LineupPowerToast.ts';
const PREFAB = 'assets/resources/ui/common/LineupPowerToast.prefab';
const REPO = 'assets/script/app/card/CardRepository.ts';
const BOOTSTRAP = 'assets/script/app/bootstrap/ProcedureBootstrap.ts';
const TALENT = 'assets/script/app/role/MilitiaTalentPage.ts';

const src = (path: string): string => readFileSync(path, 'utf8');
/** 去掉注释再断言，避免「注释里写了就算接线」。 */
const body = (path: string): string => src(path).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

// ---------------------------------------------------------------------------
// ① 曲线
// ---------------------------------------------------------------------------

test('曲线：数字滚动 0.55s 内从 0 到 1，弹跳在起点与终点都归 1', () => {
    assert.equal(LINEUP_POWER_ROLL_SECONDS, 0.55);
    const start = lineupPowerRollFx(0);
    assert.ok(start);
    assert.equal(start.ratio, 0, '起播那一帧必须显示旧值');
    assert.equal(start.scale, 1, '弹跳从原大起步');

    const peak = lineupPowerRollFx(LINEUP_POWER_ROLL_SECONDS * 0.3);
    assert.ok(peak);
    assert.ok(peak.scale > 1.1, `峰值要看得见放大，实际 ${peak.scale}`);

    const nearEnd = lineupPowerRollFx(LINEUP_POWER_ROLL_SECONDS * 0.95);
    assert.ok(nearEnd);
    assert.ok(Math.abs(nearEnd.ratio - 1) < 0.01, '后段缓出，0.95 处已基本到最终值');

    assert.equal(lineupPowerRollFx(-1), null, '负时间 = 没在播');
    assert.equal(lineupPowerRollFx(LINEUP_POWER_ROLL_SECONDS), null, '到点就交还调用方落定');
});

test('曲线：呼吸从最暗起步，一呼一吸 0.9s，整段 3s 走三拍', () => {
    assert.equal(LINEUP_POWER_BREATH_SECONDS, 0.9);
    assert.equal(LINEUP_POWER_TOAST_SECONDS, 3);
    assert.ok(Math.abs(lineupPowerBreathAlpha(0) - LINEUP_POWER_BREATH_MIN) < 1e-9, '第一帧最暗，不许闪');
    const half = lineupPowerBreathAlpha(LINEUP_POWER_BREATH_SECONDS / 2);
    assert.ok(Math.abs(half - 1) < 1e-6, '半拍最亮');
    const full = lineupPowerBreathAlpha(LINEUP_POWER_BREATH_SECONDS);
    assert.ok(Math.abs(full - LINEUP_POWER_BREATH_MIN) < 1e-6, '一整拍回到最暗');
    const cycles = LINEUP_POWER_TOAST_SECONDS / LINEUP_POWER_BREATH_SECONDS;
    assert.ok(cycles > 3 && cycles < 3.5, `3s 里应有 3 拍多，实际 ${cycles}`);
    // 越界值不许抛、也不许亮成 1
    assert.equal(lineupPowerBreathAlpha(Number.NaN), LINEUP_POWER_BREATH_MIN);
    assert.equal(lineupPowerBreathAlpha(-5), LINEUP_POWER_BREATH_MIN);
});

test('曲线：变化值文本带符号、用绝对值；无变化返回空串', () => {
    assert.equal(lineupPowerDeltaText(402), '+402');
    assert.equal(lineupPowerDeltaText(-402), '-402');
    assert.equal(lineupPowerDeltaText(0), '', '没变化就不该有这条横幅');
    assert.equal(lineupPowerDeltaText(0.4), '', '四舍五入到 0 也不播');
    assert.equal(lineupPowerDeltaText(-0.6), '-1');
    assert.equal(lineupPowerDeltaText(Number.NaN), '');
    // 不会出现 `+-402` 这种（调用方传负数也只会得到一个符号）
    assert.ok(!lineupPowerDeltaText(-402).includes('+-'));
});

test('曲线：上涨绿、下跌红，0 按上涨处理（横幅本身不会为 0）', () => {
    const gain = lineupPowerDeltaRgb(402);
    const loss = lineupPowerDeltaRgb(-402);
    assert.deepEqual(gain, [126, 226, 90]);
    assert.deepEqual(loss, [255, 96, 84]);
    assert.ok(gain[1] > gain[0], '上涨色偏绿');
    assert.ok(loss[0] > loss[1], '下跌色偏红');
    assert.deepEqual(lineupPowerDeltaRgb(0), gain);
});

test('居中：文字块默认居中于横幅正中，长到压住星形拳套才整体右移', () => {
    // 540 宽的缎带：短文本（如「12452 +402」实测约 160）居中就是 0，不再偏右
    assert.equal(lineupPowerTextCenter(160, 540), 0);
    // 安全线 = -270 + 540 × 0.28 + 10 = -108.8；块宽 300 时中心至少 -108.8 + 150 = 41.2
    assert.ok(Math.abs(lineupPowerTextCenter(300, 540) - 41.2) < 1e-9, `长文本要刚好躲开拳套，实际 ${lineupPowerTextCenter(300, 540)}`);
    // 单段文字（没有变化值）更窄，仍然居中
    assert.equal(lineupPowerTextCenter(96, 540), 0);
    // 手调：正数整体右移、负数左移（负到压拳套则被安全线拉回）
    assert.equal(lineupPowerTextCenter(160, 540, 40), 40);
    assert.equal(lineupPowerTextCenter(140, 540, -30), -30);
    assert.ok(Math.abs(lineupPowerTextCenter(160, 540, -40) - (-28.8)) < 1e-9, '左移到压拳套会被安全线兜住');
    assert.ok(Math.abs(lineupPowerTextCenter(300, 540, -120) - 41.2) < 1e-9, '过度左移必须被安全线兜住');
    // 脏值兜底：缎带宽度没读到按 540，块宽 / 中心非数按 0
    assert.equal(lineupPowerTextCenter(0, 0, Number.NaN), 0);
    assert.equal(lineupPowerTextCenter(Number.NaN, 540, 0), 0);
});

// ---------------------------------------------------------------------------
// ② 监听：真值变了才播
// ---------------------------------------------------------------------------

function watchWith(power: () => number, baseline: number | null): {
    bus: EventBus<string>;
    shown: Array<readonly [number, number]>;
    watch: { dispose(): void };
} {
    const bus = new EventBus<string>();
    const shown: Array<readonly [number, number]> = [];
    const watch = createLineupPowerWatch({
        refresh: async () => power(),
        baseline: () => baseline,
        show: (from, to) => shown.push([from, to]),
        events: bus,
    });
    return { bus, shown, watch };
}

/** 等监听器里的那条 async 链跑完（refresh 是 await 的，两拍足够）。 */
const settle = async (): Promise<void> => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
};

test('监听：真值变了才播，没变什么都不做', async () => {
    let power = 12050;
    const { bus, shown, watch } = watchWith(() => power, 12050);

    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, [], '战力没变不该弹');

    power = 12452;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, [[12050, 12452]], '变了就弹一条旧值 → 新值');

    power = 12452;
    bus.emit(CardLineupEvent.DeckSaved);
    await settle();
    assert.equal(shown.length, 1, '同值重刷不重复弹');
    watch.dispose();
});

test('监听：首次只建基线不播（进游戏时快照 → 真值那次不算玩家操作）', async () => {
    let power = 9;
    const { bus, shown, watch } = watchWith(() => power, null);
    bus.emit(RoleEvent.EquipChanged);
    await settle();
    assert.deepEqual(shown, [], '基线为 null 时第一次落定只建基线');

    power = 250;
    bus.emit(RoleEvent.EquipChanged);
    await settle();
    assert.deepEqual(shown, [[9, 250]], '第二次才播');
    watch.dispose();
});

test('监听：连点合并成一条，数字直接从旧值滚到最终值', async () => {
    let power = 100;
    let release: (() => void) | null = null;
    const bus = new EventBus<string>();
    const shown: Array<readonly [number, number]> = [];
    let pendingGate: Promise<void> | null = null;
    const watch = createLineupPowerWatch({
        refresh: async () => {
            if (pendingGate) await pendingGate;
            return power;
        },
        baseline: () => 100,
        show: (from, to) => shown.push([from, to]),
        events: bus,
    });

    // 第一轮：refresh 卡住
    pendingGate = new Promise<void>((resolve) => { release = resolve; });
    power = 140;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, [], '第一轮还没算完');

    // 期间又点了两下：只打标记，不再叠一轮
    power = 180;
    bus.emit(CardLineupEvent.HeroUpgraded);
    power = 200;
    bus.emit(CardLineupEvent.HeroUpgraded);
    pendingGate = null;
    release?.();
    await settle();
    await settle();

    assert.equal(shown.length, 1, '连点只弹一条');
    assert.deepEqual(shown[0], [100, 200], '直接滚到最终值，不播 140 / 180 这两个中间态');
    watch.dispose();
});

test('监听：dispose 后不再响应，也不再播', async () => {
    let power = 100;
    const { bus, shown, watch } = watchWith(() => power, 100);
    watch.dispose();
    power = 999;
    bus.emit(CardLineupEvent.HeroUpgraded);
    await settle();
    assert.deepEqual(shown, []);
});

test('监听：订阅了五个「可能动战力」的入口，不多不少', () => {
    assert.deepEqual([...LINEUP_POWER_EVENTS], [
        CardLineupEvent.DeckSaved,
        CardLineupEvent.HeroUpgraded,
        RoleEvent.EquipChanged,
        RoleEvent.GemChanged,
        RoleEvent.TalentChanged,
    ]);
});

// ---------------------------------------------------------------------------
// ③ 接线与结构
// ---------------------------------------------------------------------------

test('★接线：仓库有「强制重算」入口，且不吃缓存短路', () => {
    const repo = body(REPO);
    assert.match(repo, /async refreshLineupPower\(\): Promise<number> \{/,
        '养成功夫成功后要能强制重算，不能只读 cachedPower');
    assert.match(repo, /const data = await this\.loadLineup\(false, false\);/, '重算走缓存数据，不发协议');
    assert.match(body(TOAST), /static show\(from: number, to: number\): void \{/, '横幅入口只有这一条');
});

test('★接线：组合根装配监听，销毁时退订', () => {
    const bootstrap = body(BOOTSTRAP);
    assert.match(bootstrap, /createLineupPowerWatch\(\{/, '必须由组合根装配（仓库不该弹窗、提示层不该读表）');
    assert.match(bootstrap, /refresh: \(\) => cardRepository\.refreshLineupPower\(\)/);
    assert.match(bootstrap, /baseline: \(\) => cardRepository\.getCachedLineupPower\(\)/);
    assert.match(bootstrap, /show: \(from, to\) => LineupPowerToast\.show\(from, to\)/);
    assert.match(bootstrap, /this\.lineupPowerWatch\?\.dispose\(\);/, 'onDestroy 要退订');
});

test('★接线：天赋激活成功补发事件（那条老风格页面没有控制器可广播）', () => {
    const talent = body(TALENT);
    assert.match(talent, /EventMgr\.instance\.emit\(RoleEvent\.TalentChanged\);/, '天赋页成功那一拍要广播');
});

test('★横幅：数字只写数值不带「战力」二字，文字块按可调中心居中', () => {
    const toast = body(TOAST);
    assert.match(toast, /this\.powerLabel\.string = formatPowerText\(this\.shownValue\);/, '数字段落只写数字');
    assert.ok(!/`战力 \$\{/.test(toast), '不许再拼「战力 」前缀');
    assert.match(toast, /lineupPowerTextCenter\(total, this\.ribbonWidth\(\), this\.textCenterX\)/, '中心取可调属性，别再写死常量');
    assert.match(toast, /@property\(\{ group: '战力横幅', tooltip: '文字块中心 x[^']*' \}\)\s*textCenterX = 0;/, 'textCenterX 必须序列化，预制体里能手调');
});

test('★横幅：变化值为 0 / 非有限值时整条不弹（不许出现「+0」）', () => {
    const toast = body(TOAST);
    assert.match(toast, /if \(start === end\) return;/, '两边相等直接返回');
    assert.match(toast, /if \(!Number\.isFinite\(from\) \|\| !Number\.isFinite\(to\)\) return;/, '脏值静默忽略');
    assert.match(toast, /closeOnBlank = false;/, '横幅不吃点击');
    assert.match(toast, /motionEnabled = false;/, '瞬时提示不要开合过渡');
});

test('★横幅：数字滚动写完就落定最终值，且缩放归 1', () => {
    const toast = body(TOAST);
    assert.match(toast, /const fx = lineupPowerRollFx\(this\.elapsed\);/);
    assert.match(toast, /this\.powerLabel\.node\.setScale\(1, 1, 1\);\s*this\.renderPower\(this\.to\);/, '滚完必须落定，不许停在中间值');
});

test('★横幅：边缘呼吸只写 UIOpacity，路径只画一次', () => {
    const toast = body(TOAST);
    assert.match(toast, /this\.drawEdge\(\);/, 'onInit 画一次边框');
    assert.match(toast, /private applyBreath\(\): void \{[\s\S]{0,400}?this\.edgeOpacity\.opacity = alpha;/, '每帧只改透明度');
    assert.match(toast, /if \(alpha === this\.edgeAlphaApplied\) return;/, '同值不写，省标脏');
    assert.match(toast, /graphics\.lineWidth = LINEUP_POWER_EDGE_WIDTH;/, '线宽取自常量');
});

// ---- prefab ----

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    node?: { __id__: number };
    _components?: { __id__: number }[];
    _children?: { __id__: number }[];
    _contentSize?: { width?: number; height?: number };
    _spriteFrame?: { __uuid__?: string } | null;
    _lineWidth?: number;
    _opacity?: number;
    _sizeMode?: number;
    [key: string]: unknown;
}

const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as IPrefabObject[];
const childByName = (parentId: number, name: string): number => {
    for (const ref of objects[parentId]._children ?? []) {
        if (objects[ref.__id__]?._name === name) return ref.__id__;
    }
    assert.fail(`节点 ${objects[parentId]._name} 下没有子节点 ${name}`);
};
const componentOn = (nodeId: number, type: string): IPrefabObject | null => {
    for (const ref of objects[nodeId]._components ?? []) {
        const component = objects[ref.__id__];
        if (component?.__type__ === type) return component;
    }
    return null;
};
const rootId = 1;
const ribbonId = childByName(rootId, 'Ribbon');

test('★prefab：根节点 1×1（结构性不吃点击），Ribbon 540×138 居中', () => {
    const root = componentOn(rootId, 'cc.UITransform');
    assert.equal(root?._contentSize?.width, 1);
    assert.equal(root?._contentSize?.height, 1, '与 Toast 同款：只给 1×1，触摸命中不到');
    const ribbon = componentOn(ribbonId, 'cc.UITransform');
    assert.equal(ribbon?._contentSize?.width, 540);
    assert.equal(ribbon?._contentSize?.height, 138, '356×91 的底图按 1.517 倍显示');
});

test('★prefab：底图是 zhanli_bg，尺寸固定（CUSTOM），不走 trim', () => {
    const bgId = childByName(ribbonId, 'Bg');
    const sprite = componentOn(bgId, 'cc.Sprite');
    assert.ok(sprite, 'Bg 上缺 cc.Sprite');
    assert.equal(sprite?._spriteFrame?.__uuid__, 'ee861a79-a03e-48a9-a05c-d86129d91c15@f9941', '必须是刚入库的战力缎带');
    assert.equal(sprite?._sizeMode, 0, 'CUSTOM：底图尺寸由 UITransform 决定');
});

test('★prefab：两段文字都在、都用微软雅黑加粗 + 深棕描边', () => {
    for (const name of ['PowerLabel', 'DeltaLabel']) {
        const id = childByName(ribbonId, name);
        const label = componentOn(id, 'cc.Label');
        assert.ok(label, `${name} 上缺 cc.Label`);
        assert.equal(label?._isBold, true);
        assert.equal(label?._overflow, 0, 'NONE：实测文本宽度会回写 UITransform，排版函数靠它');
        assert.equal(label?._enableWrapText, false);
        assert.equal(label?._enableOutline, true, '橙底上白字要有描边才读得清');
    }
    const power = componentOn(childByName(ribbonId, 'PowerLabel'), 'cc.Label');
    assert.equal((power?._color as { r?: number } | undefined)?.r, 255, '战力数字是白字');
});

test('★prefab：边缘光节点挂 Graphics + UIOpacity，线宽 5px，压在底图之上', () => {
    const edgeId = childByName(ribbonId, 'Edge');
    const graphics = componentOn(edgeId, 'cc.Graphics');
    assert.ok(graphics, 'Edge 上缺 cc.Graphics');
    assert.equal(graphics?._lineWidth, LINEUP_POWER_EDGE_WIDTH, '用户口径约 5px');
    assert.ok(componentOn(edgeId, 'cc.UIOpacity'), '呼吸只改 UIOpacity，组件必须预挂');
    const names = (objects[ribbonId]._children ?? []).map((ref) => objects[ref.__id__]?._name);
    assert.equal(names[names.length - 1], 'Edge', '兄弟越后越上层：光要盖在底图上');
});

test('★prefab：组件把五个引用都绑成组件/节点，不是同名节点名', () => {
    const rootComponent = objects.find((object) => object.__type__ === 'f0924d2ZhVPF6pTgQ/ibWhV');
    assert.ok(rootComponent, 'prefab 里没有 LineupPowerToast 组件（压缩 uuid 变了？）');
    const componentIndexOn = (nodeId: number, type: string): number =>
        objects.findIndex((object) => object.__type__ === type && object.node?.__id__ === nodeId);
    const powerId = childByName(ribbonId, 'PowerLabel');
    const deltaId = childByName(ribbonId, 'DeltaLabel');
    const edgeId = childByName(ribbonId, 'Edge');
    assert.equal((rootComponent.ribbon as { __id__?: number })?.__id__, ribbonId);
    assert.equal((rootComponent.powerLabel as { __id__?: number })?.__id__, componentIndexOn(powerId, 'cc.Label'));
    assert.equal((rootComponent.deltaLabel as { __id__?: number })?.__id__, componentIndexOn(deltaId, 'cc.Label'));
    assert.equal((rootComponent.edgeGraphics as { __id__?: number })?.__id__, componentIndexOn(edgeId, 'cc.Graphics'));
    assert.equal((rootComponent.edgeOpacity as { __id__?: number })?.__id__, componentIndexOn(edgeId, 'cc.UIOpacity'));
    assert.equal(rootComponent.popupLayer, 2, 'TOP 层：盖在养成页 / 弹窗之上');
    assert.equal(rootComponent.closeOnBlank, false);
    assert.equal(rootComponent.textCenterX, 0, '居中量序列化进预制体，编辑器中可手调');
    assert.equal((rootComponent.duration as number), 3);
});
