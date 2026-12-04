import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import {
    ZC_ARTIFACT_WATER_ART_HEIGHT,
    ZC_ARTIFACT_WATER_ART_WIDTH,
    ZC_ARTIFACT_WATER_DESIGN_HEIGHT,
    ZC_ARTIFACT_WATER_DESIGN_SCALE,
    ZC_ARTIFACT_WATER_DESIGN_WIDTH,
    ZC_ARTIFACT_WATER_FPS,
    ZC_ARTIFACT_WATER_FRAME_COUNT,
    ZC_ARTIFACT_WATER_IMPACT_SECONDS,
    zcArtifactWaterFrame,
    zcArtifactWaterScale,
    zcArtifactWaterTotalSeconds,
} from '../assets/script/app/zcds/model/ZCArtifactWaterFx';

/**
 * 神器「希瓦的守护」（69001）点击使用：全屏水浪序列帧 + 蓝字伤害（2026-11-27 第 60 批）。
 *
 * 需求原文：「69001 【希瓦的守护】神器 点击使用时，播放特效全屏序列帧特效【全屏_水浪】，
 * 特效大小适配整个屏幕（做完描述下你的适配方案），制作格式一致的预制体」
 * 「2.造成的伤害显示蓝色的字，字体大小和暴击一致，蓝色使用 #4495df」。
 */

const ROOT = process.cwd();
const read = (path: string): string => readFileSync(path, 'utf8');

const PREFAB_PATH = 'assets/bundles/battle/units/effects/神器水浪全屏特效/神器水浪全屏特效.prefab';
const FRAME_DIR = 'assets/bundles/battle/units/projectiles/全屏特效_水浪';
const HUD_SOURCE = read('assets/script/app/zcds/view/ZCGameHUDView.ts');
const CONTROLLER_SOURCE = read('assets/script/app/zcds/application/ZCBattleRuntimeController.ts');
const FLOAT_SOURCE = read('assets/script/app/zcds/view/ZCFloatTextView.ts');
const THEME_SOURCE = read('assets/script/app/zcds/view/ZCTheme.ts');
const LOADER_SOURCE = read('assets/script/app/zcds/application/ZCGameLoader.ts');
const MODEL_SOURCE = read('assets/script/app/zcds/model/ZCGameModel.ts');

interface IPrefabObject { readonly __type__?: string; [key: string]: unknown }

function prefabObjects(): IPrefabObject[] {
    return JSON.parse(read(PREFAB_PATH)) as IPrefabObject[];
}

function pngSize(path: string): { width: number; height: number } {
    const buffer = readFileSync(path);
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('① 适配方案是 cover：短边够、长边溢出裁掉，任何屏幕都不露底', () => {
    //  设计基准 720×1280：按高铺（1280/578 = 2.2145）比按宽铺（720/330 = 2.1818）大 ⇒ 取大者。
    const design = zcArtifactWaterScale(ZC_ARTIFACT_WATER_DESIGN_WIDTH, ZC_ARTIFACT_WATER_DESIGN_HEIGHT);
    assert.ok(Math.abs(design - ZC_ARTIFACT_WATER_DESIGN_HEIGHT / ZC_ARTIFACT_WATER_ART_HEIGHT) < 1e-12);
    //  两个方向都必须真的盖住（宽 ≥ 屏宽、高 ≥ 屏高）—— cover 的定义就是这个。
    assert.ok(ZC_ARTIFACT_WATER_ART_WIDTH * design >= ZC_ARTIFACT_WATER_DESIGN_WIDTH,
        '按高铺之后宽度必须 ≥ 720（实测 731，左右各溢 5.5px）');
    assert.ok(ZC_ARTIFACT_WATER_ART_HEIGHT * design >= ZC_ARTIFACT_WATER_DESIGN_HEIGHT);
    //  720×1600（20:9 长屏）：仍然按高铺，且宽也跟着够 ⇒ 不会上下露底。
    const tall = zcArtifactWaterScale(720, 1600);
    assert.ok(Math.abs(tall - 1600 / ZC_ARTIFACT_WATER_ART_HEIGHT) < 1e-12);
    assert.ok(ZC_ARTIFACT_WATER_ART_WIDTH * tall >= 720);
    //  横向更宽的屏（如 1280×720 横屏）：这次是宽度主导。
    const wide = zcArtifactWaterScale(1280, 720);
    assert.ok(Math.abs(wide - 1280 / ZC_ARTIFACT_WATER_ART_WIDTH) < 1e-12);
    assert.ok(ZC_ARTIFACT_WATER_ART_HEIGHT * wide >= 720);
    //  尺寸取不到（首帧 / 被销毁）⇒ 退回设计基准，宁可略超采也不要整层消失。
    assert.equal(zcArtifactWaterScale(0, 1280), ZC_ARTIFACT_WATER_DESIGN_SCALE);
    assert.equal(zcArtifactWaterScale(720, Number.NaN), ZC_ARTIFACT_WATER_DESIGN_SCALE);
    assert.equal(zcArtifactWaterScale(undefined, undefined), ZC_ARTIFACT_WATER_DESIGN_SCALE);
});

test('② 逐帧推进：24fps、首帧 0、末帧最后一格、越界整层不可见', () => {
    const count = 35;
    const total = zcArtifactWaterTotalSeconds(count);
    assert.ok(Math.abs(total - count / ZC_ARTIFACT_WATER_FPS) < 1e-12);
    //  起点这一帧就是第 0 帧（不是 -1，也不是 1）。
    assert.deepEqual(zcArtifactWaterFrame(count, 100, 100), { index: 0, visible: true });
    //  每过 1/FPS 进一格。
    const step = 1 / ZC_ARTIFACT_WATER_FPS;
    assert.deepEqual(zcArtifactWaterFrame(count, 100, 100 + step * 3 + 1e-9), { index: 3, visible: true });
    //  末帧夹住（浮点误差不许越界读到 undefined）。
    const last = zcArtifactWaterFrame(count, 100, 100 + total - 1e-6);
    assert.deepEqual(last, { index: count - 1, visible: true });
    //  播完 / 还没开始 ⇒ 不可见（调用方据此收节点）。
    assert.deepEqual(zcArtifactWaterFrame(count, 100, 100 + total), { index: -1, visible: false });
    assert.deepEqual(zcArtifactWaterFrame(count, 100, 100 + total + 5), { index: -1, visible: false });
    assert.deepEqual(zcArtifactWaterFrame(count, 100, 99.9), { index: -1, visible: false });
    //  没帧 / 帧数是脏值 ⇒ 永远不可见（不抛错、不去读 frames[-1]）。
    assert.deepEqual(zcArtifactWaterFrame(0, 0, 0), { index: -1, visible: false });
    assert.deepEqual(zcArtifactWaterFrame(-3, 0, 0), { index: -1, visible: false });
    assert.equal(zcArtifactWaterTotalSeconds(0), 0);
});

test('③ prefab：与 BOSS 来袭同构的 7 个对象，尺寸 330×578、缩放 = 1280÷578', () => {
    const objects = prefabObjects();
    assert.deepEqual(objects.map(item => item.__type__), [
        'cc.Prefab', 'cc.Node', 'cc.UITransform', 'cc.CompPrefabInfo',
        'cc.Sprite', 'cc.CompPrefabInfo', 'cc.PrefabInfo',
    ], '对象种类与顺序必须和兄弟特效 prefab 一致（加组件就得多一对 CompPrefabInfo）');

    const node = objects[1] as { _name: string; _lscale: { x: number; y: number }; _layer: number };
    assert.equal(node._name, '神器水浪全屏特效');
    assert.equal(node._layer, 33554432, 'UI_2D 层，和其余全屏 UI 特效用同一层');
    const scale = node._lscale.x;
    assert.ok(Math.abs(scale - ZC_ARTIFACT_WATER_DESIGN_HEIGHT / ZC_ARTIFACT_WATER_ART_HEIGHT) < 1e-12,
        `prefab 里的设计基准缩放必须 = 1280÷578，实际 ${scale}`);
    assert.equal(node._lscale.y, scale, '必须等比，否则水纹会被拉扁');

    const transform = objects[2] as { _contentSize: { width: number; height: number }; _anchorPoint: { x: number; y: number } };
    assert.deepEqual(
        [transform._contentSize.width, transform._contentSize.height],
        [ZC_ARTIFACT_WATER_ART_WIDTH, ZC_ARTIFACT_WATER_ART_HEIGHT],
        'UITransform = 素材原始像素（不是 720×1280，那样会拉伸变形）');
    assert.deepEqual([transform._anchorPoint.x, transform._anchorPoint.y], [0.5, 0.5],
        '锚点必须在正中：全屏层靠 (0,0) 居中');

    const sprite = objects[4] as {
        _spriteFrame: { __uuid__: string } | null;
        _sizeMode: number;
        _isTrimmedMode: boolean;
        _srcBlendFactor: number;
        _dstBlendFactor: number;
    };
    assert.equal(sprite._sizeMode, 2, '🔴 必须 CUSTOM：每帧 trim 框都不同，TRIMMED 会让全屏水浪逐帧抖大小');
    assert.equal(sprite._isTrimmedMode, false, 'CUSTOM Sprite 必须关 trim（工程红线）');
    assert.ok(sprite._spriteFrame && sprite._spriteFrame.__uuid__.includes('@f9941'),
        '要绑首帧 spriteFrame，编辑器里才看得到占位');
    assert.deepEqual([sprite._srcBlendFactor, sprite._dstBlendFactor], [2, 4], '常规 alpha 混合');
});

test('④ 帧目录：恰好 35 张、全部 330×578、文件名排序就是播放顺序', () => {
    const files = readdirSync(FRAME_DIR).filter(name => name.toLowerCase().endsWith('.png'));
    assert.equal(files.length, ZC_ARTIFACT_WATER_FRAME_COUNT,
        '🔴 加载是「扫全目录按名排序」，混进第 36 张就多播一帧；这个数同时是伤害延迟的真源');
    for (const name of files) {
        const size = pngSize(`${FRAME_DIR}/${name}`);
        assert.deepEqual([size.width, size.height], [ZC_ARTIFACT_WATER_ART_WIDTH, ZC_ARTIFACT_WATER_ART_HEIGHT],
            `${name} 尺寸不对：全屏层按单帧尺寸算缩放，帧间不一致会跳`);
    }
    const sorted = [...files].sort((a, b) => a.localeCompare(b));
    assert.equal(sorted[0], 'tower_water_transition-in_02.png', '第一帧是"涌上来"的第 2 张（in_01 美术没给）');
    assert.equal(sorted[sorted.length - 1], 'tower_water_transition-out_35.png', '最后一帧是"退下去"的末张');
    //  先 in 后 out：in_* 全部排在 out_* 之前（字典序 + 两位补零）。
    const firstOut = sorted.findIndex(name => name.includes('-out_'));
    assert.ok(sorted.slice(0, firstOut).every(name => name.includes('-in_')), 'in 段必须整段在前面');
    assert.ok(sorted.slice(firstOut).every(name => name.includes('-out_')), 'out 段必须整段在后面');
});

test('⑤ 飘字：神器那一下是独立一档，蓝 #4495df + 暴击字号', () => {
    //  色值按用户点名的 #4495df 逐通道核对（0x44/0x95/0xdf = 68/149/223）。
    assert.match(THEME_SOURCE, /artifact:\s*Object\.freeze\(new Color\(0x44, 0x95, 0xdf, 255\)\)/,
        '颜色必须是 #4495df 且不透明');
    assert.match(THEME_SOURCE, /\[ZCCombatFloatTextKind\.Artifact\]: ZC_FLOAT_TEXT_COLORS\.artifact/,
        '取色表在 ZCTheme，新 kind 必须在真源补 key');
    assert.match(FLOAT_SOURCE, /ZC_FLOAT_TEXT_COLOR_BY_KIND\[text\.kind\]/,
        '飘字直接读 ZCTheme 真源，不再本地覆盖');
    //  字号：和暴击同一档（1.7×），不能自己另开一个数。
    assert.match(FLOAT_SOURCE, /text\.kind === ZCCombatFloatTextKind\.Critical \|\| text\.kind === ZCCombatFloatTextKind\.Artifact \? ZCFloatTextView\.CRITICAL_FONT_SIZE/,
        '神器伤害要复用暴击字号常量，别写死 51');
    //  模型侧必须带上这一档，否则飘字白字（`source.floatTextKind ?? damage`）。
    assert.match(MODEL_SOURCE, /kind: ZCDamageSourceKind\.Artifact, floatTextKind: ZCCombatFloatTextKind\.Artifact/,
        '`kind` 是伤害来源（伤害统计用），`floatTextKind` 才是飘字表现，两个都要');
    //  前缀：神器没有「暴击 / 克制」那种标记，走 battleText 的 default 分支（只有数字）。
    assert.doesNotMatch(FLOAT_SOURCE, /case ZCCombatFloatTextKind\.Artifact: return \{ prefix: mark\(/,
        '神器伤害不加前缀标记');
});

test('⑥ 播放时机与层级：只有真放出去才播，挂在 HUD 根最上层并用 cover 覆盖屏幕', () => {
    //  冷却中 / 没充满（`ok === false`）不许播 —— 吐司会说明原因，再盖一层转场会读成"生效了"。
    assert.match(CONTROLLER_SOURCE, /const result = this\.model\.useArtifact\(\);/);
    assert.match(CONTROLLER_SOURCE, /if \(result\.ok\) this\.view\.playArtifactWater\?\.\(\);/,
        '必须挂在 ok 上，且有 `?.`（桩视图不实现也要能跑）');
    //  没到货就静默跳过：不半播（缺帧的转场比没有转场更像 bug）。
    assert.match(HUD_SOURCE, /if \(!prefab \|\| frames\.length === 0\) return;/);
    //  cover 换算要先把屏幕尺寸折算到 HUD 本地（HUD 根 720×1280 且 `_lscale = 0.9`）。
    assert.match(HUD_SOURCE, /const hostScale = Math\.max\(Math\.abs\(this\.node\.scale\.x\), Math\.abs\(this\.node\.scale\.y\)\) \|\| 1;/);
    assert.match(HUD_SOURCE, /zcArtifactWaterScale\(visible\.width \/ hostScale, visible\.height \/ hostScale\)/);
    //  全屏层必须排最后（压在顶部信息带 / 底部栏 / 首领条之上）。
    assert.match(HUD_SOURCE, /node\.setSiblingIndex\(this\.node\.children\.length - 1\);/);
    //  可重入：连点两次先收旧的，不叠两层。
    assert.match(HUD_SOURCE, /this\.clearArtifactWaterFx\(\);\s*\n\s*const node = instantiate\(prefab\);/);
    //  帧序列走 deferred 批次（35 张、体积最大），不进首包。
    assert.match(LOADER_SOURCE, /artifactWaterFrames: await this\.loadArtifactWaterFrames\(scope, BATTLE_DEFERRED_PRIORITY\)/);
});
