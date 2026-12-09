/**
 * 开局「点击金矿」提示：金矿那一格的**整体描边脉冲循环**。
 *
 * 起源是 2026-10-15 row10：「进入游戏初始时，给金矿图标所在的地块格子增加一个整体的描边闪烁，
 * 提示玩家点击金矿」。之后三次改口径：
 *  - 2026-10-26 ①：**一直呼吸到被点**（去掉 4.4s 窗口），节奏放慢加深（1.6s、1 ↔ 0.15）；
 *  - 2026-10-26 ②（用户贴图）：「换成绿色更显眼、描边 +2px、覆盖在最上层」，且目标是
 *    **金矿地块**（`tileType = mine`，画 `icon_jk` + 造价）而不是只认资源点；
 *  - 2026-12-09（用户贴图）：「换成结算的这种呼吸高亮脉冲边缘效果，金矿的地块边缘循环高亮」
 *    ⇒ 峰值往白里偏 0.55（与结算扫场亮线同一个数）+ 核心线加粗 2px，透明度只留 0.35 的底线。
 *
 *  三个层次各锁一遍：
 *   - 曲线（`zcNeutralHintPulse` / `zcNeutralHintAlpha`）：**没有窗口**，`elapsed = 0` 是峰值，
 *     一个周期 `1 → 0 → 1` 循环；负值 / NaN / Infinity 返回 0（调用方"看到 0 就先别升级高亮"）；
 *   - 几何（`ZCHexView.strokeHintOutline`）：5 笔（4 环光晕 + 核心线）、核心线随脉冲 9 → 11 加粗、
 *     颜色随脉冲往白偏；`pulse = 0` 仍然画一圈底线（谷值不是"关"）；值与上一帧相差 < 2% 不重绘；
 *   - 通道（`ZCGameRenderWorld.renderNeutralHint`）：画布挂在棋盘**最上层** `CooldownOverlay`，
 *     跟着目标格心走；目标被开发/被领走或对局结束才收手（脉冲置 `-1`），**"这一帧没找到"不许结账**。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import { configureZCMap, ZCMapLayout } from '../assets/script/app/zcds/model/ZCGameModel';
import { ZCPvpTileType } from '../assets/script/app/zcds/model/ZCPvpTileRules';
import {
    zcNeutralHintAlpha,
    zcNeutralHintPulse,
    ZC_HINT_GLOW_RING_ALPHAS,
    ZC_NEUTRAL_HINT_CYCLE_SECONDS,
    ZC_NEUTRAL_HINT_MIN_ALPHA,
    ZC_NEUTRAL_HINT_PULSE_MAX_MIX,
    ZC_NEUTRAL_HINT_PULSE_RISE_RATIO,
    ZC_NEUTRAL_HINT_PULSE_WIDTH,
} from '../assets/script/app/zcds/view/ZCGameViewUtil';
import {
    neutralResourceVisualOf,
    ZCNeutralResourceVisual,
} from '../assets/script/app/zcds/model/ZCNeutralResourceGroup';
import { installZCNeutralTestCatalog, ZC_TEST_ITEM } from './helpers/zcds-neutral-catalog';

configureZCMap(JSON.parse(readFileSync('tests/fixtures/zcds-legacy-map.json', 'utf8')) as ZCMapLayout);
installZCNeutralTestCatalog();
/** 提示目标 = 金矿类资源项（组合 13005 / 资源项 1300501）。 */
const ZC_NEUTRAL_HINT_ITEM_ID = ZC_TEST_ITEM.Mine;
/** 一个周期里"谷值"所在的时刻（脉冲落到底的那一刻）。 */
const HINT_TROUGH_SECONDS = ZC_NEUTRAL_HINT_CYCLE_SECONDS * (1 - ZC_NEUTRAL_HINT_PULSE_RISE_RATIO);

const NEUTRAL_HEX_STATE = {
    id: 7, owner: 'neutral', state: 'occupiable', building: 'none', tier: 0,
    hp: 0, maxHp: 0, wallHp: 0, wallMaxHp: 0, wallBreachedEdge: null,
    developmentCost: 25, tileType: ZCPvpTileType.Mine, developmentResolved: false,
    neutralResourceId: ZC_NEUTRAL_HINT_ITEM_ID as number | null, cardId: null,
};

test('★提示脉冲：没有窗口，进场即峰值，1 ↔ 0 一直循环', () => {
    assert.equal(neutralResourceVisualOf(ZC_NEUTRAL_HINT_ITEM_ID), ZCNeutralResourceVisual.Mine,
        '提示对象是中立资源组合里的「金矿」项');

    // ① 进场第一帧就是**峰值**：玩家一进对局就看得见，而不是先暗一拍。
    assert.equal(zcNeutralHintPulse(0), 1);
    assert.equal(zcNeutralHintAlpha(0), 1);
    // ② 一个周期走完回到峰值。
    assert.ok(Math.abs(zcNeutralHintPulse(ZC_NEUTRAL_HINT_CYCLE_SECONDS) - 1) < 1e-9);
    // ③ 谷值落在 `1 - RISE` 那个相位上，透明度同时落到底线。
    assert.ok(Math.abs(zcNeutralHintPulse(HINT_TROUGH_SECONDS)) < 1e-9, '谷值必须是 0（旧 cos 曲线是 0.15）');
    assert.ok(Math.abs(zcNeutralHintAlpha(HINT_TROUGH_SECONDS) - ZC_NEUTRAL_HINT_MIN_ALPHA) < 1e-9);

    // ④ 上升段比下降段短 ⇒ 读成"脉冲"而不是匀称的呼吸灯：峰值前后同样的秒数，峰值之后更亮。
    assert.ok(ZC_NEUTRAL_HINT_PULSE_RISE_RATIO > 0 && ZC_NEUTRAL_HINT_PULSE_RISE_RATIO < 0.5,
        '涨回去必须是短促的一段（模型里 0.35）');
    const quarter = ZC_NEUTRAL_HINT_CYCLE_SECONDS * 0.25;
    assert.ok(zcNeutralHintPulse(quarter) > zcNeutralHintPulse(ZC_NEUTRAL_HINT_CYCLE_SECONDS - quarter),
        '峰值后 0.4s 要比下一次峰值前 0.4s 更亮（慢落快起）');

    // ⑤ 🔴 没有窗口：很久以后仍然在循环（这正是「一直高亮到被点」的判据）。
    for (const seconds of [5, 20, 120, 3600]) {
        const value = zcNeutralHintPulse(seconds);
        assert.ok(value >= 0 && value <= 1 + 1e-9, `t=${seconds}s 仍应在脉冲区间内，实际 ${value}`);
    }
    assert.ok(Math.abs(zcNeutralHintPulse(ZC_NEUTRAL_HINT_CYCLE_SECONDS * 1200) - 1) < 1e-9,
        '半小时后（整 1200 个周期）仍是峰值 —— 不许被某个窗口截断成 0 或停在谷值');

    // ⑥ 非法时间才返回 0 —— 调用方"看到 0 就先别升级高亮"这条判定仍然安全。
    assert.equal(zcNeutralHintPulse(-0.01), 0);
    assert.equal(zcNeutralHintPulse(Number.NaN), 0);
    assert.equal(zcNeutralHintPulse(Number.POSITIVE_INFINITY), 0);
    assert.equal(zcNeutralHintAlpha(Number.NaN), 0);

    // ⑦ 全周期逐点取值落在 [0, 1]；透明度落在 [下限, 1]。
    for (let t = 0; t < ZC_NEUTRAL_HINT_CYCLE_SECONDS * 4; t += 0.02) {
        const value = zcNeutralHintPulse(t);
        assert.ok(value >= 0 && value <= 1 + 1e-9, `t=${t} 越界：${value}`);
        const alpha = zcNeutralHintAlpha(t);
        assert.ok(alpha >= ZC_NEUTRAL_HINT_MIN_ALPHA - 1e-9 && alpha <= 1 + 1e-9, `t=${t} 透明度越界：${alpha}`);
    }

    // ⑧ 外发光的每一环必须**从外到内严格递增**（外淡内浓），这是"渐变到边缘"的唯一保证；
    //    任何一环取 1 都会把光晕画成一条实心粗线。
    assert.ok(ZC_HINT_GLOW_RING_ALPHAS.length >= 2, '至少两环才叫渐变');
    for (let index = 0; index < ZC_HINT_GLOW_RING_ALPHAS.length; index += 1) {
        const ring = ZC_HINT_GLOW_RING_ALPHAS[index];
        assert.ok(ring > 0 && ring < 1, `第 ${index} 环系数必须在 (0, 1)：${ring}`);
        if (index > 0) {
            assert.ok(ring > ZC_HINT_GLOW_RING_ALPHAS[index - 1],
                `第 ${index} 环比外一环更浓，否则中间会出现硬边`);
        }
    }
});

test('★几何：峰值往白偏 + 加粗，4 环外发光仍在，2% 死区仍挡噪声', () => {
    const { load, cc } = loadViews();
    const { ZCHexView } = load('./ZCHexView') as any;
    // `enabled` 是 `cc.Component` 上的运行期属性，桩里靠赋值出现；用 `any` 免得被类型挡住。
    const graphics: any = new cc.Graphics();
    const strokes = (): any[] => graphics.commands.filter((c: any) => c.kind === 'stroke');
    const moves = (): any[] => graphics.commands.filter((c: any) => c.kind === 'moveTo');
    const lines = (): any[] => graphics.commands.filter((c: any) => c.kind === 'lineTo');
    /** 提示绿 `#3EE36F` 往白里偏 `mix` 后的通道值（与 `zcTowardWhite` 同一条公式）。 */
    const tint = (mix: number): number[] => [62, 227, 111].map(channel => Math.round(channel + (255 - channel) * mix));

    // 峰值（pulse = 1）：核心线 9 + 2 = 11，光晕整组外扩 4 / 3 / 2 / 1。
    ZCHexView.strokeHintOutline(graphics, 1, -1);
    assert.equal(graphics.enabled, true, '有提示时画布必须开');
    assert.equal(strokes().length, 5, '4 环光晕 + 1 条核心线');
    assert.equal(moves().length, 30, '5 笔 × 6 条边');
    assert.equal(lines().length, 30);
    assert.equal(graphics.lineCap, cc.Graphics.LineCap.ROUND,
        '六边形是 6 条独立线段，平头会在顶点留楔形缺口（与共享轮廓层同口径）');

    const peakWidths = strokes().map((c: any) => c.lineWidth);
    assert.deepEqual(peakWidths, [11 + 4, 11 + 3, 11 + 2, 11 + 1, 11],
        '峰值时核心线 11px（9 + PULSE_WIDTH），光晕仍由外到内逐笔收窄');
    const peakAlphas = strokes().map((c: any) => c.color.a);
    assert.deepEqual(peakAlphas, [20, 28, 38, 51, 255], '峰值透明度 = 1：外环淡、核心满不透明');
    const peakTint = tint(ZC_NEUTRAL_HINT_PULSE_MAX_MIX);
    for (const stroke of strokes()) {
        assert.deepEqual(stroke.color, { r: peakTint[0], g: peakTint[1], b: peakTint[2], a: stroke.color.a },
            '峰值时整圈（含光晕）都往白里偏，才像结算那道亮线');
    }

    // 谷值（pulse = 0）：仍要画一圈底线（`0` 不是"关"），颜色回到提示绿、线宽 9、透明度 0.35。
    ZCHexView.strokeHintOutline(graphics, 0, 1);
    assert.equal(strokes().length, 5, '谷值也要画满一圈 —— 收掉只认 `hexId = null`');
    assert.deepEqual(strokes().map((c: any) => c.lineWidth), [13, 12, 11, 10, 9], '谷值退回 9px 核心线');
    const troughCore = strokes()[strokes().length - 1];
    assert.deepEqual(troughCore.color, { r: 62, g: 227, b: 111, a: Math.round(255 * ZC_NEUTRAL_HINT_MIN_ALPHA) },
        '谷值是提示绿 + 下限透明度');
    const troughAlphas = strokes().map((c: any) => c.color.a);
    for (let i = 1; i < troughAlphas.length; i += 1) {
        assert.ok(troughAlphas[i] > troughAlphas[i - 1], '谷值也必须是外淡内浓');
    }

    // 🔴 内缩用提示线自己的 0.94（不是领地轮廓的 0.98）：用户 2026-10-26「提示线用 0.94 左右」。
    // 9px 的线在 0.98 下会压到邻格边缘、盖住邻格的造价数字；0.94 让外沿基本落在格界内侧。
    // 光晕与核心线必须**同一份顶点**，否则光晕会在格角错开半个像素。
    const { ZC_OUTLINE_HEX_POINTS } = load('./ZCOutlineLayer') as any;
    const scaled = ZC_OUTLINE_HEX_POINTS.map((point: number[]) => ({ x: point[0] * 0.94, y: point[1] * 0.94 }));
    for (const move of moves()) {
        const hit = scaled.some((point: any) => Math.abs(point.x - move.x) < 1e-9 && Math.abs(point.y - move.y) < 1e-9);
        assert.ok(hit, `光晕与核心线必须共用同一份顶点（且内缩 0.94）：(${move.x}, ${move.y}) 不在顶点表里`);
    }
    const vertex = ZC_OUTLINE_HEX_POINTS[0];
    const first = moves()[0];
    assert.ok(Math.abs(first.x - vertex[0]) > 1,
        '必须比格界明显往里收（0.98 那版只内缩 2%，等于没缩）');

    // 脉冲值只变一点点（< 2%）时**连 Graphics 都不碰**：脉冲是每帧重绘，必须挡住这种噪声。
    // ⚠️ 判据用 `commands` 的**数组引用**而不是长度：`clear()` 是换一个新数组，长度回到同一个数。
    const before = graphics.commands;
    ZCHexView.strokeHintOutline(graphics, 0.01, 0);
    assert.equal(graphics.commands, before, '脉冲几乎没变时不应重绘');

    // 真的变了才重绘：半程时线宽、透明度、偏白都夹在两端之间（单调过渡，不跳档）。
    ZCHexView.strokeHintOutline(graphics, 0.5, 0);
    assert.notEqual(graphics.commands, before, '脉冲明显变化要重绘');
    const half = strokes();
    const halfCore = half[half.length - 1];
    assert.equal(halfCore.lineWidth, 9 + ZC_NEUTRAL_HINT_PULSE_WIDTH * 0.5, '线宽跟着脉冲线性加粗');
    assert.equal(halfCore.color.a, Math.round(255 * (ZC_NEUTRAL_HINT_MIN_ALPHA
        + (1 - ZC_NEUTRAL_HINT_MIN_ALPHA) * 0.5)), '核心线透明度 = 下限 + 幅度 × 脉冲');
    const halfTint = tint(ZC_NEUTRAL_HINT_PULSE_MAX_MIX * 0.5);
    assert.deepEqual({ r: halfCore.color.r, g: halfCore.color.g, b: halfCore.color.b },
        { r: halfTint[0], g: halfTint[1], b: halfTint[2] }, '偏白比例跟着脉冲走');
    for (let i = 1; i < half.length; i += 1) {
        assert.ok(half[i].color.a > half[i - 1].color.a, '半透明时也必须是外淡内浓');
    }

    // 非法值按谷值处理（一圈底线），不会把画布关掉 —— "关"只由渲染层按目标存亡决定。
    ZCHexView.strokeHintOutline(graphics, Number.NaN, 0.5);
    assert.equal(graphics.enabled, true, '谷值不是"关"：画布仍然开着');
    assert.equal(strokes().length, 5);
});

test('★源码守卫：画布挂棋盘最上层，顶点与领地轮廓同源但内缩自己算', () => {
    const hexSource = readFileSync('assets/script/app/zcds/view/ZCHexView.ts', 'utf8');
    assert.match(hexSource, /ZC_OUTLINE_HEX_POINTS/,
        '提示描边必须和领地轮廓共用同一份顶面顶点（自己抄一份会和轮廓错开）');
    assert.match(hexSource, /HINT_OUTLINE_INSET_SCALE = 0\.94/,
        '内缩必须是提示线自己的 0.94 —— 领地轮廓的 0.98 在 9px 线宽下会压到邻格造价数字');
    assert.doesNotMatch(hexSource, /private hintOutlineAlpha/,
        '提示透明度状态已搬到渲染层（画布不再属于单格），别在视图里留第二份');
    // 🔴 2026-12-09：高亮由「往白偏 + 加粗」给，不是靠把 alpha 拉满；这两个常量必须真的被画进来。
    assert.match(hexSource, /ZC_NEUTRAL_HINT_PULSE_MAX_MIX \* value/, '偏白比例必须跟着脉冲走');
    assert.match(hexSource, /ZC_NEUTRAL_HINT_PULSE_WIDTH \* value/, '核心线加粗必须跟着脉冲走');

    const worldSource = readFileSync('assets/script/app/zcds/view/ZCGameRenderWorld.ts', 'utf8');
    assert.match(worldSource, /getChildByName\('CooldownOverlay'\)/,
        '🔴 提示画布必须建在棋盘最后一个图层（CooldownOverlay）上，否则会被邻格底色 / 建筑盖住');
    assert.match(worldSource, /node\.setParent\(layer\);[\s\S]{0,160}?this\.hintOutlineNode = node;/,
        '画布节点必须 setParent 到该图层（setParent 追加到子节点序末尾 = 压在同层之上）');
    assert.match(worldSource, /hintOutlinePulse = -1/,
        '🔴 "画布空着 / 已收掉"必须用 `-1` 哨兵：`0` 是合法谷值，拿 0 当关会让脉冲每次落谷都闪一下');
    assert.doesNotMatch(worldSource, /hintOutlineAlpha/, '旧 alpha 语义已退役，别留第二份状态');
});

test('★通道：画布挂最上层、跟格心走，一直循环；金矿被点或对局结束才收手', () => {
    const { load, cc } = loadViews();
    const { world, modelFor } = makeHintWorld(load, cc, [{ id: 3 }, { id: 4 }]);

    world.renderNeutralHint(modelFor(0, ZC_NEUTRAL_HINT_ITEM_ID));
    assert.equal(world.hintTargetHexId, 3, '进场第一帧就该锁定金矿格');
    assert.equal(world.hintOutlinePulse, 1, '第一帧就是峰值');
    const graphics = world.hintOutlineGraphics;
    assert.equal(graphics.enabled, true, '描边画布必须开');
    assert.equal(world.hintOutlineNode.parent.name, 'CooldownOverlay',
        '🔴 描边必须画在棋盘最上层，不能留在格子自带的 TerritoryOutline 上');
    const siblings = world.hintOutlineNode.parent.children;
    assert.equal(siblings[siblings.length - 1], world.hintOutlineNode,
        '同层里还要排在最后（压过冷却环 / 血条）');
    assert.deepEqual(
        { x: world.hintOutlineNode.position.x, y: world.hintOutlineNode.position.y },
        { x: 30, y: 15 },
        '画布要摆在目标格心上（顶点口径是格心局部坐标）',
    );

    // 谷值那一拍仍然在推（画布不关、脉冲落到 0，而不是"收掉"）。
    world.renderNeutralHint(modelFor(HINT_TROUGH_SECONDS, ZC_NEUTRAL_HINT_ITEM_ID));
    assert.ok(Math.abs(world.hintOutlinePulse) < 1e-9, '谷值那一拍脉冲是 0');
    assert.equal(graphics.enabled, true, '🔴 谷值不许关画布（关了就成频闪）');

    // 🔴 旧口径在 4.4s 就收手；现在必须继续推（这就是「一直高亮到被点」）。
    const late = ZC_NEUTRAL_HINT_CYCLE_SECONDS * 20 + 0.1;
    world.renderNeutralHint(modelFor(late, ZC_NEUTRAL_HINT_ITEM_ID));
    assert.equal(graphics.enabled, true, '32s 之后仍要在循环（没有窗口）');
    assert.ok(Math.abs(world.hintOutlinePulse - zcNeutralHintPulse(late)) < 1e-9, '长时间之后脉冲仍按曲线走');

    // 金矿被领取：模型里 `neutralResourceId` 被清空 ⇒ 提示立刻收手并结账。
    world.renderNeutralHint(modelFor(ZC_NEUTRAL_HINT_CYCLE_SECONDS * 21, null));
    assert.equal(world.hintTargetHexId, null, '目标没了要清掉缓存的 hexId');
    assert.equal(world.hintOutlinePulse, -1, '领取后必须把描边收掉（哨兵 -1）');
    assert.equal(graphics.enabled, false, '收掉后画布要关（不留一条静态线）');
    assert.equal(world.hintOutlineSettled, true, '收手后通道要结账，别再每帧查');
    world.renderNeutralHint(modelFor(ZC_NEUTRAL_HINT_CYCLE_SECONDS * 22, ZC_NEUTRAL_HINT_ITEM_ID));
    assert.equal(graphics.enabled, false, '结账后不该再开画布');

    // 对局结束（结算演出）⇒ 收手：提示不该压在胜利扫场上。
    const { world: world4, modelFor: modelFor4 } = makeHintWorld(load, cc, [{ id: 3 }]);
    world4.renderNeutralHint(modelFor4(0, ZC_NEUTRAL_HINT_ITEM_ID));
    const finished = modelFor4(ZC_NEUTRAL_HINT_CYCLE_SECONDS * 2, ZC_NEUTRAL_HINT_ITEM_ID);
    finished.snapshot.status = 'finished';
    world4.renderNeutralHint(finished);
    assert.equal(world4.hintOutlineGraphics.enabled, false, '结算开始后要把描边收掉');
    assert.equal(world4.hintOutlineSettled, true, '结算开始也要结账');

    // 🔴 这一刻还没有金矿格 ⇒ 不画，但**绝不结账**：开局头几帧目标格可能还没翻成可开发。
    const { world: world3, modelFor: modelFor3 } = makeHintWorld(load, cc, [{ id: 3 }]);
    world3.renderNeutralHint(modelFor3(0, null));
    assert.equal(world3.hintOutlinePulse, -1, '这一帧没有金矿格时不应有描边');
    assert.equal(world3.hintOutlineSettled, false, '没找到目标不许结账，要留到下一帧继续找');
    // 目标随后出现（资源晚一拍落位）⇒ 立刻接着循环。
    world3.renderNeutralHint(modelFor3(0.1, ZC_NEUTRAL_HINT_ITEM_ID));
    assert.ok(Math.abs(world3.hintOutlinePulse - zcNeutralHintPulse(0.1)) < 1e-9, '目标出现后必须马上接上');
    assert.equal(world3.hintOutlineSettled, false);
});

test('★通道：优先挂「金矿地块」（icon_jk + 造价），不是只有资源点才算金矿', () => {
    const { load, cc } = loadViews();

    // 🔴 2026-10-26 用户原话「初始生成的金矿图标」= 开局那圈里 `tileType = mine` 的地块
    // （画 `icon_jk` + 造价）。它 `neutralResourceId` 是 null，纯资源点口径根本找不到它
    // ⇒ 描边一格都没闪过。这里钉死「地块优先」。
    const { world, modelFor } = makeHintWorld(load, cc, [{ id: 11 }]);
    world.renderNeutralHint(modelFor(0, null, true));
    assert.equal(world.hintTargetHexId, 11,
        '可开发的金矿地块必须被认成提示目标（哪怕它没有中立资源 id）');
    assert.equal(world.hintTargetKind, 'tile', '地块口径要记成 tile');
    assert.equal(world.hintOutlinePulse, 1);
    assert.equal(world.hintOutlineGraphics.enabled, true);

    // 这一格被开发掉（不再是可开发的金矿地块）⇒ 收手结账。
    world.renderNeutralHint(modelFor(ZC_NEUTRAL_HINT_CYCLE_SECONDS, null, false));
    assert.equal(world.hintOutlinePulse, -1, '开发完成后必须把描边收掉');
    assert.equal(world.hintOutlineGraphics.enabled, false);
    assert.equal(world.hintOutlineSettled, true);

    // 同一张图里既有可开发金矿地块、又有中立金矿资源点时，优先地块（玩家点它才算开发金矿）。
    const { world: world2, modelFor: modelFor2 } = makeHintWorld(load, cc, [{ id: 11 }]);
    world2.renderNeutralHint(modelFor2(0, ZC_NEUTRAL_HINT_ITEM_ID, true));
    assert.equal(world2.hintTargetKind, 'tile');
    assert.equal(world2.hintTargetHexId, 11);

    // 只有资源点（地块不可开发）时退回资源口径，并且仍然一直循环。
    const { world: world5, modelFor: modelFor5 } = makeHintWorld(load, cc, [{ id: 11 }]);
    world5.renderNeutralHint(modelFor5(0, ZC_NEUTRAL_HINT_ITEM_ID, false));
    assert.equal(world5.hintTargetKind, 'resource', '没有可开发金矿地块时退回资源点口径');
    assert.equal(world5.hintOutlinePulse, 1);
});

/**
 * 提示通道用到的假世界：棋盘只搭 `CooldownOverlay` 一层（画布要挂它），地块视图只给
 * `node.position`（画布跟着格心走）。
 */
function makeHintWorld(
    load: (name: string) => unknown,
    cc: any,
    hexes: readonly any[],
): {
    world: any;
    board: any;
    modelFor: (elapsedSeconds: number, resourceId: number | null, canDevelop?: boolean) => any;
} {
    const { ZCGameRenderWorld } = load('./ZCGameRenderWorld') as any;
    const board = new cc.Node('ZCGameBoard');
    const cooldownLayer = new cc.Node('CooldownOverlay');
    cooldownLayer.setParent(board);
    const world: any = new ZCGameRenderWorld({ mapLayer: { scale: { x: 1 } }, board });
    for (const hex of hexes) {
        const entityId = hex.id + 1000;
        const node = new cc.Node(`hex_${hex.id}`);
        node.setPosition(hex.id * 10, hex.id * 5, 0);
        world.hexEntityBySource.set(hex.id, entityId);
        world.hexViews.set(entityId, {
            node,
            render: () => {},
            setSweepOwner: () => {},
            isDevelopableSpawning: () => false,
        });
    }
    const modelFor = (elapsedSeconds: number, resourceId: number | null, canDevelop = false): any => {
        const state = { ...NEUTRAL_HEX_STATE, id: hexes[0].id, neutralResourceId: resourceId };
        return {
            snapshot: { hexes: [state], elapsedSeconds, status: 'playing', pendingSeconds: 0 },
            // 真帧有 `hexesById`：提示通道靠它找目标、并判断"这一格还值不值得提示"。
            hexesById: new Map([[hexes[0].id, { state, canDevelop, cooldown: null, activation: null }]]),
            mapConfig: { cityMode: 'battle' },
            canPlayerDevelop: () => canDevelop,
            activationOf: () => null,
            buildingCooldown: () => null,
        };
    };
    return { world, board, modelFor };
}
