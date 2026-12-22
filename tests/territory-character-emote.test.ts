/**
 * 领地角色点击表情（2026-12-17 第 262 批）：
 *
 * > 「用这个蓝色的底框 + 表情 icon 的形式 [5 张表情] 点击领地上的角色和卡牌角色模型时随机播放表情
 * >  表情包 + 气泡的大小不超过 30px * 30px，表情可以有一部分略微超出一点底框 3~5px」
 *
 * 钉五件事：
 * ① 5 张表情图 + 复用蓝底框 `pvp_clear_frame` 的文件 / meta / bundle 路由；
 * ② 尺寸口径：外接框 30×30 上限、蓝框按 94:103 等比、四边超出 3~5px；
 * ③ 纯函数端点（随机池 / 弹出过冲 / 尾段淡出，非法入参不写 NaN）；
 * ④ 悬浮视图行为（缺图不播、随机选帧、逐帧缩放与透明度、播完自动收起）；
 * ⑤ `TerritoryMapView` 接线（点击角色 → 锚点 → 随机表情；换章/销毁清理）与 prefab 气泡 0.85。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import * as TerritoryCharacterEmote from '../assets/script/app/territory/model/TerritoryCharacterEmote';
import * as TerritoryLevelBubble from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as territoryRescueHeroModule from '../assets/script/app/territory/model/TerritoryChestRescueHero';
import * as cardIdleAttackModule from '../assets/script/app/territory/model/TerritoryCardIdleAttack';
import * as hexLayout from '../assets/script/core/hex/HexGridLayout';
import * as territoryViewUtilModule from '../assets/script/app/territory/view/TerritoryViewUtil';
import { BATTLE_BUNDLE, bundleForPath } from '../assets/script/core/asset/BundleCatalog';
import { loadTsModule } from './helpers/cc-sandbox';

const {
    TERRITORY_CHARACTER_EMOTE_FRAME_PATH,
    TERRITORY_CHARACTER_EMOTE_PATHS,
    TERRITORY_CHARACTER_EMOTE_MAX_SIZE,
    TERRITORY_CHARACTER_EMOTE_ICON_SIZE,
    TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT,
    TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH,
    TERRITORY_CHARACTER_EMOTE_ICON_Y,
    TERRITORY_CHARACTER_EMOTE_GAP_PX,
    TERRITORY_CHARACTER_EMOTE_SECONDS,
    TERRITORY_CHARACTER_EMOTE_POP_SECONDS,
    TERRITORY_CHARACTER_EMOTE_FADE_SECONDS,
    TERRITORY_CHARACTER_EMOTE_OVERSHOOT,
    territoryCharacterEmotePick,
    territoryCharacterEmoteScale,
    territoryCharacterEmoteAlpha,
} = TerritoryCharacterEmote;

const STATION_PREFAB = 'assets/resources/ui/territory/TerritoryStation.prefab';
const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const PAGE_ASSETS_SRC = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');

// ============================================================
// 一、素材 / meta / bundle 路由
// ============================================================

test('表情素材：5 张 256×256 PNG + sprite-frame meta（不进图集），路由到 battle bundle', () => {
    assert.equal(TERRITORY_CHARACTER_EMOTE_PATHS.length, 5, '随机池恰好 5 张表情（耍帅/笑哭/开心/呕吐/生气）');
    assert.equal(new Set(TERRITORY_CHARACTER_EMOTE_PATHS).size, 5, '5 条路径不许重复');
    for (const path of TERRITORY_CHARACTER_EMOTE_PATHS) {
        assert.match(path, /^image\/spawn-region\/emote_[a-z]+\/spriteFrame$/);
        assert.equal(bundleForPath(path), BATTLE_BUNDLE, `${path} 必须落在 battle bundle`);
        const png = 'assets/bundles/battle/' + path.replace(/\/spriteFrame$/, '.png');
        assert.equal(existsSync(png), true, `${png} 必须存在`);
        const buf = readFileSync(png);
        assert.equal(buf.readUInt32BE(16), 256, '表情源图宽 256');
        assert.equal(buf.readUInt32BE(20), 256, '表情源图高 256');
        const meta = JSON.parse(readFileSync(png + '.meta', 'utf8'));
        const frame = meta.subMetas.f9941;
        assert.equal(frame.importer, 'sprite-frame');
        assert.equal(frame.name, 'spriteFrame');
        assert.equal(frame.userData.packable, false,
            '不进自动图集：resources/image/territory 容量已满（基线红），散图放 battle 包');
        assert.equal(frame.userData.trimType, 'auto');
        assert.equal(meta.subMetas['6c48a'].importer, 'texture');
        assert.equal(meta.subMetas['6c48a'].userData.imageUuidOrDatabaseUri, meta.uuid,
            'texture 必须指向本图自身 uuid');
        assert.equal(frame.userData.imageUuidOrDatabaseUri, meta.uuid + '@6c48a',
            'sprite-frame 必须指向本图 texture（抄 meta 忘了改引用会挂别人的贴图）');
        assert.equal(meta.userData.redirect, meta.uuid + '@6c48a');
    }
});

test('蓝底框：复用已通关 PVP 的 pvp_clear_frame（94×103），不另存新框', () => {
    assert.equal(TERRITORY_CHARACTER_EMOTE_FRAME_PATH, TerritoryLevelBubble.TERRITORY_PVP_CLEAR_BUBBLE_FRAME_PATH);
    assert.equal(TERRITORY_CHARACTER_EMOTE_FRAME_PATH, 'image/spawn-region/pvp_clear_frame/spriteFrame');
    const png = 'assets/bundles/battle/image/spawn-region/pvp_clear_frame.png';
    assert.equal(existsSync(png), true);
    assert.equal(readFileSync(png).readUInt32BE(16), TerritoryLevelBubble.TERRITORY_PVP_CLEAR_BUBBLE_WIDTH);
    assert.equal(readFileSync(png).readUInt32BE(20), TerritoryLevelBubble.TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT);
});

// ============================================================
// 二、尺寸口径
// ============================================================

test('尺寸：整体放大到 60（原 30 的 2 倍）；蓝框 60 高露在 icon 外面；icon 按 74:103 叠在框内', () => {
    assert.equal(TERRITORY_CHARACTER_EMOTE_MAX_SIZE, 60, '用户「整体的大小可以再大 2 倍」：30 → 60');
    assert.equal(TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT, 60, '蓝框高 = 整块外接框高 60');
    const outerWidth = Math.max(TERRITORY_CHARACTER_EMOTE_ICON_SIZE, TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH);
    const outerHeight = Math.max(TERRITORY_CHARACTER_EMOTE_ICON_SIZE, TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT);
    assert.ok(outerWidth <= 60 && outerHeight <= 60, `外接框 ${outerWidth}×${outerHeight} 不许超过 60×60`);
    assert.ok(Math.abs(TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH - 60 * 94 / 103) < 1e-9,
        '蓝框宽 60×94/103 ≈ 54.76（保持 94:103 原比例，不拉扁）');
    assert.ok(Math.abs(TERRITORY_CHARACTER_EMOTE_ICON_SIZE - 60 * 74 / 103) < 1e-9,
        'icon 边长照已通关 PVP 徽标比例 74:103 ≈ 43.11');
    assert.ok(TERRITORY_CHARACTER_EMOTE_ICON_SIZE < TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH,
        'icon 必须比蓝框窄（之前 icon 比框大被完全盖住 ⇒ 看不到蓝色底框）');
    assert.ok(TERRITORY_CHARACTER_EMOTE_ICON_SIZE < TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT,
        'icon 必须比蓝框矮（蓝框上下左右都露一圈）');
    const sideInset = (TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH - TERRITORY_CHARACTER_EMOTE_ICON_SIZE) / 2;
    assert.ok(sideInset >= 4, `左右蓝框露出 ${sideInset.toFixed(2)}px，要看得见`);
    assert.ok(Math.abs(TERRITORY_CHARACTER_EMOTE_ICON_Y
        - TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT * TerritoryLevelBubble.TERRITORY_PVP_BUBBLE_BODY_CENTER_LIFT_Y
        / TerritoryLevelBubble.TERRITORY_PVP_CLEAR_BUBBLE_HEIGHT) < 1e-9, 'icon 中心对齐蓝框可见主体中心');
    assert.ok(TERRITORY_CHARACTER_EMOTE_GAP_PX >= 0, '悬浮空隙非负');
});

// ============================================================
// 三、纯函数
// ============================================================

test('随机池：合法 roll 均匀映射到 5 张；非法 roll 夹回；无图返回 -1', () => {
    assert.equal(territoryCharacterEmotePick(0, 0), -1, '没图不播');
    assert.equal(territoryCharacterEmotePick(0, -3), -1);
    assert.equal(territoryCharacterEmotePick(0, 5), 0);
    assert.equal(territoryCharacterEmotePick(0.2, 5), 1);
    assert.equal(territoryCharacterEmotePick(0.4, 5), 2);
    assert.equal(territoryCharacterEmotePick(0.6, 5), 3);
    assert.equal(territoryCharacterEmotePick(0.8, 5), 4);
    assert.equal(territoryCharacterEmotePick(0.999999, 5), 4, '永不越界到 5');
    assert.equal(territoryCharacterEmotePick(Number.NaN, 5), 0, 'NaN 不写 NaN 下标');
    assert.equal(territoryCharacterEmotePick(-1, 5), 0);
    assert.equal(territoryCharacterEmotePick(2, 5), 4, '越界按 1 处理');
    assert.equal(territoryCharacterEmotePick(Number.POSITIVE_INFINITY, 5), 0);
});

test('弹出缩放（Q 弹）：0 → 1.22 过冲 → 回缩到 <1 → 再弹 → 1；非法入参给 0', () => {
    assert.equal(territoryCharacterEmoteScale(0), 0);
    assert.equal(territoryCharacterEmoteScale(Number.NaN), 0);
    assert.equal(territoryCharacterEmoteScale(-0.1), 0);
    assert.equal(territoryCharacterEmoteScale(Number.POSITIVE_INFINITY), 0);
    assert.equal(territoryCharacterEmoteScale(TERRITORY_CHARACTER_EMOTE_POP_SECONDS), 1);
    assert.equal(territoryCharacterEmoteScale(TERRITORY_CHARACTER_EMOTE_POP_SECONDS * 5), 1);
    let peak = 0;
    let peakAt = 0;
    let trough = Number.POSITIVE_INFINITY;
    let reboundAfterTrough = 0;
    for (let i = 0; i <= 4200; i += 1) {
        const t = TERRITORY_CHARACTER_EMOTE_POP_SECONDS * i / 4200;
        const v = territoryCharacterEmoteScale(t);
        assert.ok(Number.isFinite(v), `t=${t} 不能写 NaN`);
        if (v > peak) { peak = v; peakAt = t; }
        if (peak > 1.1 && v < trough) trough = v;
        if (trough < 0.95 && v > reboundAfterTrough) reboundAfterTrough = v;
    }
    assert.ok(Math.abs(peak - TERRITORY_CHARACTER_EMOTE_OVERSHOOT) < 1e-6,
        `峰值应等于过冲倍数 ${TERRITORY_CHARACTER_EMOTE_OVERSHOOT}`);
    assert.ok(peakAt > 0 && peakAt < TERRITORY_CHARACTER_EMOTE_POP_SECONDS / 2, '过冲峰值在弹出段前半');
    assert.ok(trough < 0.92, `Q 弹要有回缩段（实得最低 ${trough}）`);
    assert.ok(reboundAfterTrough > 1.03, `回缩后还要再弹一下（实得 ${reboundAfterTrough}）`);
});

test('透明度：展示段 1，最后 0.18s 线性淡出到 0；非法入参给 0', () => {
    assert.equal(territoryCharacterEmoteAlpha(0), 1);
    assert.equal(territoryCharacterEmoteAlpha(Number.NaN), 0);
    assert.equal(territoryCharacterEmoteAlpha(-1), 0);
    assert.equal(territoryCharacterEmoteAlpha(Number.POSITIVE_INFINITY), 0);
    const fadeStart = TERRITORY_CHARACTER_EMOTE_SECONDS - TERRITORY_CHARACTER_EMOTE_FADE_SECONDS;
    assert.equal(territoryCharacterEmoteAlpha(fadeStart), 1, '淡出起点仍不透明');
    assert.ok(Math.abs(territoryCharacterEmoteAlpha(fadeStart + TERRITORY_CHARACTER_EMOTE_FADE_SECONDS / 2) - 0.5) < 1e-9);
    assert.equal(territoryCharacterEmoteAlpha(TERRITORY_CHARACTER_EMOTE_SECONDS), 0);
    assert.equal(territoryCharacterEmoteAlpha(TERRITORY_CHARACTER_EMOTE_SECONDS + 1), 0);
});

// ============================================================
// 四、TerritoryCharacterEmoteView
// ============================================================

interface IFakeNode {
    name: string;
    layer: number;
    isValid: boolean;
    active: boolean;
    parent: IFakeNode | null;
    children: IFakeNode[];
    position: { x: number; y: number; z: number };
    scale: { x: number; y: number; z: number };
    components: Array<{ ctor: unknown; inst: Record<string, unknown> }>;
    setParent(parent: IFakeNode): void;
    setPosition(x: number, y: number, z?: number): void;
    setScale(x: number, y: number, z: number): void;
    addComponent(ctor: new () => Record<string, unknown>): Record<string, unknown>;
    getComponent(ctor: unknown): Record<string, unknown> | null;
}

interface IEmoteViewLike {
    setArt(frame: unknown, icons: readonly unknown[] | undefined): void;
    readonly hasActive: boolean;
    play(anchor: { x: number; y: number }, roll?: number): boolean;
    step(dt: number): void;
    clear(): void;
}

function createViewSandbox() {
    class FakeNode implements IFakeNode {
        name: string;
        layer = 1;
        isValid = true;
        active = true;
        parent: IFakeNode | null = null;
        children: IFakeNode[] = [];
        position = { x: 0, y: 0, z: 0 };
        scale = { x: 1, y: 1, z: 1 };
        components: Array<{ ctor: unknown; inst: Record<string, unknown> }> = [];
        constructor(name = '') { this.name = name; }
        setParent(parent: IFakeNode) { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number, z = 0) { this.position = { x, y, z }; }
        setScale(x: number, y: number, z: number) { this.scale = { x, y, z }; }
        addComponent(ctor: new () => Record<string, unknown>) {
            const inst = new ctor();
            this.components.push({ ctor, inst });
            return inst;
        }
        getComponent(ctor: unknown) {
            return this.components.find((item) => item.ctor === ctor)?.inst ?? null;
        }
    }
    class FakeUITransform {
        width = 0;
        height = 0;
        setContentSize(width: number, height: number) { this.width = width; this.height = height; return this; }
    }
    class FakeSprite {
        static SizeMode = { CUSTOM: 0 };
        static Type = { SIMPLE: 0 };
        spriteFrame: unknown = null;
        trim = true;
        sizeMode = 1;
        type = 0;
    }
    class FakeUIOpacity { opacity = 255; }

    const loaded = loadTsModule<{ TerritoryCharacterEmoteView: new (parent: unknown) => IEmoteViewLike }>(
        'assets/script/app/territory/view/TerritoryCharacterEmoteView.ts',
        {
            modules: {
                cc: { Node: FakeNode, Sprite: FakeSprite, UIOpacity: FakeUIOpacity, UITransform: FakeUITransform },
                '/TerritoryCharacterEmote': TerritoryCharacterEmote,
            },
        },
    );
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整（漏桩＝测空气）');
    const parent = new FakeNode('StationBadgeLayer');
    parent.layer = 7;
    const view = new loaded.exports.TerritoryCharacterEmoteView(parent);
    const frame = { kind: 'frame' } as unknown;
    const icons = [0, 1, 2, 3, 4].map((i) => ({ kind: 'icon', i }) as unknown);
    const rootOf = () => parent.children.find((node) => node.name === 'CharacterEmote') as IFakeNode | undefined;
    return { FakeUITransform, FakeSprite, parent, view, frame, icons, rootOf };
}

test('表情视图：未注入图 / 缺框 / 空池都不播，且不创建节点', () => {
    const sandbox = createViewSandbox();
    const { view, parent, rootOf, frame, icons } = sandbox;
    assert.equal(view.play({ x: 10, y: 20 }, 0), false, '还没 setArt 不播');
    assert.equal(parent.children.length, 0, '不播就不建节点');
    view.setArt(frame, []);
    assert.equal(view.play({ x: 10, y: 20 }, 0), false, '没表情 icon 不播');
    view.setArt(null, icons);
    assert.equal(view.play({ x: 10, y: 20 }, 0), false, '没蓝底框不播');
    assert.equal(rootOf(), undefined);
});

test('表情视图：在一次点击锚点上方播随机表情（外接框 54.76×60、蓝框 60 高、icon 43.1 见方）', () => {
    const sandbox = createViewSandbox();
    const { view, parent, rootOf, frame, icons, FakeUITransform, FakeSprite } = sandbox;
    view.setArt(frame, icons);
    assert.equal(view.play({ x: 100, y: 200 }, 0.61), true);
    const root = rootOf();
    assert.ok(root, '应创建 CharacterEmote 根节点');
    assert.equal(root!.parent, parent, '挂到调用方给的父层（StationBadgeLayer）');
    assert.equal(root!.layer, 7, '层级跟随父节点');
    assert.equal(root!.active, true);
    // 锚点是模型可见顶：气泡外接框底边留 GAP，根中心再抬 30/2。
    assert.deepEqual(root!.position, { x: 100, y: 200 + TERRITORY_CHARACTER_EMOTE_GAP_PX + TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT / 2, z: 0 });
    const rootTransform = root!.components.find((c) => c.ctor === FakeUITransform)!.inst as unknown as { width: number; height: number };
    assert.equal(rootTransform.width, TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH);
    assert.equal(rootTransform.height, TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT);

    assert.equal(root!.children.length, 2);
    const [frameNode, iconNode] = root!.children;
    assert.equal(frameNode.name, 'Frame');
    assert.equal(iconNode.name, 'Icon');
    assert.deepEqual(iconNode.position, { x: 0, y: TERRITORY_CHARACTER_EMOTE_ICON_Y, z: 0 },
        'icon 相对蓝框中心微抬（对齐可见主体中心）');
    const frameTransform = frameNode.components.find((c) => c.ctor === FakeUITransform)!.inst as unknown as { width: number; height: number };
    assert.ok(Math.abs(frameTransform.height - TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT) < 1e-9);
    assert.ok(Math.abs(frameTransform.width - TERRITORY_CHARACTER_EMOTE_FRAME_WIDTH) < 1e-9);
    const frameSprite = frameNode.components.find((c) => c.ctor === FakeSprite)!.inst as unknown as {
        spriteFrame: unknown; trim: boolean; sizeMode: number; type: number;
    };
    assert.equal(frameSprite.spriteFrame, frame, '蓝框复用 pvp_clear_frame');
    assert.equal(frameSprite.trim, false, 'CUSTOM 尺寸不许被 trim 改掉');
    assert.equal(frameSprite.sizeMode, 0, 'CUSTOM');
    assert.equal(frameSprite.type, 0, 'SIMPLE');
    const iconTransform = iconNode.components.find((c) => c.ctor === FakeUITransform)!.inst as unknown as { width: number; height: number };
    assert.ok(Math.abs(iconTransform.width - TERRITORY_CHARACTER_EMOTE_ICON_SIZE) < 1e-9);
    assert.ok(Math.abs(iconTransform.height - TERRITORY_CHARACTER_EMOTE_ICON_SIZE) < 1e-9);
    const iconSprite = iconNode.components.find((c) => c.ctor === FakeSprite)!.inst as unknown as {
        spriteFrame: unknown; trim: boolean; sizeMode: number; type: number;
    };
    assert.equal(iconSprite.spriteFrame, icons[3], 'roll 0.61 × 5 ⇒ 第 3 张（0 起）');
    assert.equal(iconSprite.trim, false);
    assert.equal(iconSprite.sizeMode, 0);
    assert.equal(iconSprite.type, 0, 'SIMPLE（视口不是九宫格）');
    // 起播第一帧 scale 0（从锚点冒出来）。
    assert.deepEqual(root!.scale, { x: 0, y: 0, z: 1 });
    assert.equal(view.hasActive, true);

    // 再次点击换一张、重新起播（不新建第二个节点）。
    assert.equal(view.play({ x: 50, y: 60 }, 0.99), true);
    assert.equal(parent.children.filter((n) => n.name === 'CharacterEmote').length, 1, '复用同一节点');
    assert.equal(iconSprite.spriteFrame, icons[4]);
    assert.deepEqual(root!.position, { x: 50, y: 60 + TERRITORY_CHARACTER_EMOTE_GAP_PX + TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT / 2, z: 0 });
    assert.deepEqual(root!.scale, { x: 0, y: 0, z: 1 });
});

test('表情视图：传跟随函数时逐帧贴着模型可见顶移动；跟丢了保留上次位置', () => {
    const sandbox = createViewSandbox();
    const { view, rootOf, frame, icons } = sandbox;
    view.setArt(frame, icons);
    let anchor: { x: number; y: number } | null = { x: 100, y: 200 };
    assert.equal(view.play(() => anchor, 0), true);
    const root = rootOf()!;
    assert.deepEqual(root.position, { x: 100, y: 200 + TERRITORY_CHARACTER_EMOTE_GAP_PX + TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT / 2, z: 0 });
    // 模型往右上走：step 每帧重算锚点，气泡一起移动。
    anchor = { x: 112, y: 208 };
    view.step(0.02);
    assert.deepEqual(root.position, { x: 112, y: 208 + TERRITORY_CHARACTER_EMOTE_GAP_PX + TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT / 2, z: 0 });
    // 模型暂不可解析（null）⇒ 停在最后位置，不闪回原点。
    anchor = null;
    view.step(0.02);
    assert.equal(root.position.x, 112);
    assert.equal(root.position.y, 208 + TERRITORY_CHARACTER_EMOTE_GAP_PX + TERRITORY_CHARACTER_EMOTE_FRAME_HEIGHT / 2);
    // 第一次解析就失败 ⇒ 不播（避免弹到 (0,0)）。
    view.clear();
    assert.equal(view.play(() => null, 0), false);
    assert.equal(view.hasActive, false);
});

test('表情视图：逐帧弹出 → 过冲 → 回 1 → 淡出，播完自动收起', () => {
    const sandbox = createViewSandbox();
    const { view, rootOf, frame, icons } = sandbox;
    view.setArt(frame, icons);
    view.play({ x: 100, y: 200 }, 0);
    const root = rootOf()!;
    const opacity = root.components.find((c) => (c.inst as { opacity?: number }).opacity !== undefined)!.inst as unknown as { opacity: number };
    assert.equal(opacity.opacity, 255);

    view.step(TERRITORY_CHARACTER_EMOTE_POP_SECONDS * 0.34);
    assert.ok(Math.abs(root.scale.y - TERRITORY_CHARACTER_EMOTE_OVERSHOOT) < 1e-9, '第一个关键帧冲到过冲峰值');
    view.step(TERRITORY_CHARACTER_EMOTE_POP_SECONDS * 0.22);
    assert.ok(root.scale.y < 0.92, `回缩段缩到 1 以下（实得 ${root.scale.y}）`);
    view.step(TERRITORY_CHARACTER_EMOTE_POP_SECONDS * 0.18);
    assert.ok(root.scale.y > 1.03, `回缩后再弹一下（实得 ${root.scale.y}）`);
    view.step(TERRITORY_CHARACTER_EMOTE_POP_SECONDS * 0.26);
    assert.deepEqual(root.scale, { x: 1, y: 1, z: 1 }, '弹出段终点精确回到 1');
    assert.equal(opacity.opacity, 255);

    const fadeStart = TERRITORY_CHARACTER_EMOTE_SECONDS - TERRITORY_CHARACTER_EMOTE_FADE_SECONDS;
    view.step(fadeStart - TERRITORY_CHARACTER_EMOTE_POP_SECONDS);
    assert.equal(opacity.opacity, 255, '展示段不透明');
    view.step(TERRITORY_CHARACTER_EMOTE_FADE_SECONDS / 2);
    assert.ok(Math.abs(opacity.opacity - 128) <= 1, `淡出中点约 50%，实得 ${opacity.opacity}`);
    view.step(TERRITORY_CHARACTER_EMOTE_FADE_SECONDS);
    assert.equal(view.hasActive, false, '播完自动停表');
    assert.equal(root.active, false, '节点收起（保留复用）');
});

test('表情视图：每帧写入变化才写；clear 收起并清状态；无效锚点不播', () => {
    const sandbox = createViewSandbox();
    const { view, rootOf, frame, icons, parent } = sandbox;
    view.setArt(frame, icons);
    assert.equal(view.play({ x: Number.NaN, y: 10 }, 0), false, 'NaN 锚点不播');
    assert.equal(view.play({ x: 0, y: Number.POSITIVE_INFINITY }, 0), false);
    assert.equal(view.hasActive, false);
    view.play({ x: 10, y: 20 }, 0);
    const root = rootOf()!;
    view.clear();
    assert.equal(view.hasActive, false);
    assert.equal(root.active, false);
    // clear 后节点还在、setArt(null, ...) 只清展示不崩。
    view.setArt(null, icons);
    assert.equal(view.play({ x: 1, y: 2 }, 0), false);
    // 父节点失效 ⇒ play 返回 false。
    view.setArt(frame, icons);
    (parent as { isValid: boolean }).isValid = false;
    assert.equal(view.play({ x: 1, y: 2 }, 0), false);
});

test('表情视图：源文件不建 tween / 不调 update 循环（逐帧 step 由 MapView 驱动）', () => {
    const src = readFileSync('assets/script/app/territory/view/TerritoryCharacterEmoteView.ts', 'utf8');
    assert.equal(/\btween\s*\(/.test(src), false, '禁止自建 tween（地图重建后 tween 会写已回收节点）');
    assert.match(src, /step\(dt: number\): void/);
    assert.match(src, /trim = false/);
    assert.match(src, /sizeMode = Sprite\.SizeMode\.CUSTOM/);
});

// ============================================================
// 五、TerritoryChestRescueHeroView.modelTopAnchor
// ============================================================

interface IFakeHeroNode {
    name: string;
    layer: number;
    isValid: boolean;
    parent: IFakeHeroNode | null;
    children: IFakeHeroNode[];
    scale: { x: number; y: number; z: number };
    position: { x: number; y: number };
    setParent(parent: IFakeHeroNode): void;
    setPosition(x: number, y: number, z?: number): void;
    setScale(x: number, y: number, z: number): void;
    getSiblingIndex(): number;
    setSiblingIndex(index: number): void;
    getComponent(ctor: unknown): unknown;
    getComponentInChildren(ctor: unknown): unknown;
    addComponent(ctor: unknown): unknown;
    destroy(): void;
}

class FakeSkeleton {
    static next: FakeSkeleton | null = null;
    skeletonData: unknown = {
        getRuntimeData: () => ({ height: 100, animations: [{ name: 'idle' }, { name: 'attack' }] }),
    };
    clip = '';
    loop = false;
    setAnimation(_track: number, clip: string, loop: boolean) {
        this.clip = clip;
        this.loop = loop;
    }
}

interface IHeroViewLike {
    sync(layout: unknown, heroes: readonly { cellId: number; cardId: number }[],
        prefabs: ReadonlyMap<number, unknown>, sizes: ReadonlyMap<number, number>): void;
    step(dt: number): void;
    clear(): void;
    modelTopOffset(cellId: number): number | null;
    modelTopAnchor(cellId: number): { readonly x: number; readonly y: number } | null;
    readonly hasVisuals: boolean;
}

function createHeroAnchorSandbox(offsetX?: number) {
    const nodes: IFakeHeroNode[] = [];
    class FakeNode implements IFakeHeroNode {
        name = '';
        layer = 1;
        isValid = true;
        parent: IFakeHeroNode | null = null;
        children: IFakeHeroNode[] = [];
        scale = { x: 1, y: 1, z: 1 };
        position = { x: 0, y: 0 };
        skeleton: FakeSkeleton | null = null;
        constructor(name = '') {
            this.name = name;
            if (name === 'Hero') nodes.push(this);
        }
        setParent(parent: IFakeHeroNode) { this.parent = parent; parent.children.push(this); }
        setPosition(x: number, y: number) { this.position = { x, y }; }
        setScale(x: number, y: number, z: number) { this.scale = { x, y, z }; }
        getSiblingIndex() { return this.parent ? this.parent.children.indexOf(this) : 0; }
        setSiblingIndex(index: number) {
            const siblings = this.parent?.children;
            if (!siblings) return;
            const from = siblings.indexOf(this);
            if (from < 0) return;
            siblings.splice(from, 1);
            siblings.splice(index, 0, this);
        }
        getComponent(ctor: unknown) { return ctor === FakeTransform ? new FakeTransform() : null; }
        getComponentInChildren(ctor: unknown) {
            if (ctor !== FakeSkeleton) return null;
            return (this.skeleton ??= FakeSkeleton.next ?? new FakeSkeleton());
        }
        addComponent() { return {}; }
        destroy() { this.isValid = false; }
    }
    class FakeTransform {}
    const prefab = { make: () => new FakeNode('Hero') };
    const loaded = loadTsModule<{
        TerritoryChestRescueHeroView: new (parent: unknown, offsetX?: number) => IHeroViewLike;
    }>(
        'assets/script/app/territory/view/TerritoryChestRescueHeroView.ts',
        {
            modules: {
                cc: {
                    instantiate: (item: { make(): IFakeHeroNode }) => item.make(),
                    Node: FakeNode,
                    sp: { Skeleton: FakeSkeleton },
                    UITransform: FakeTransform,
                },
                '/HexGridLayout': hexLayout,
                '/TerritoryConditionBubble': { TERRITORY_MODEL_BUBBLE_ANCHOR: 'bubbleAnchor' },
                '/TerritoryBossGuardView': {
                    bossGuardVisibleTop: (_box: unknown, _scale: number, fallback: number) => fallback,
                },
                '/TerritoryChestRescueHero': territoryRescueHeroModule,
                '/TerritoryCardIdleAttack': cardIdleAttackModule,
                '/TerritoryViewUtil': territoryViewUtilModule,
            },
        },
    );
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整（漏桩＝测空气）');
    const root = new FakeNode('Root');
    const view = offsetX === undefined
        ? new loaded.exports.TerritoryChestRescueHeroView(root)
        : new loaded.exports.TerritoryChestRescueHeroView(root, offsetX);
    const prefabs = new Map<number, unknown>([[1001, prefab]]);
    const sizes = new Map<number, number>([[1001, 1]]);
    return { view, nodes, prefabs, sizes };
}

test('modelTopAnchor：返回角色可见顶中点（含横向偏移）；没有角色的格返回 null', () => {
    const { view, prefabs, sizes } = createHeroAnchorSandbox();
    view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], prefabs, sizes);
    const offset = view.modelTopOffset(387);
    assert.ok(offset !== null);
    const anchor = view.modelTopAnchor(387);
    assert.ok(anchor !== null, '主角已建出来 ⇒ 有锚点');
    const defaultOffsetX = anchor!.x - 100;
    assert.ok(defaultOffsetX > 0, '主角默认横向偏移 > 0（站格心右侧，与模型节点同位）');
    assert.ok(defaultOffsetX < 65, '横向偏移不超过半格宽（不踩相邻格）');
    assert.equal(anchor!.y, 200 + offset!, 'y = 格心 y + 模型可见顶偏移（绝对父层坐标）');
    assert.equal(view.modelTopAnchor(999), null, '空格没有锚点');
});

test('modelTopAnchor：预告卡牌形象（offsetX=0）站格心；换格后旧格立即失效', () => {
    const { view, nodes, prefabs, sizes } = createHeroAnchorSandbox(0);
    view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], prefabs, sizes);
    const first = view.modelTopAnchor(387);
    assert.ok(first !== null);
    assert.equal(first!.x, 100, 'offsetX=0 站格心');
    assert.equal(first!.y, 200 + view.modelTopOffset(387)!);

    // 通过新关卡：同一视觉改站 388，旧格不该再响应点击表情。
    view.sync({ points: new Map([[387, { x: 100, y: 200 }], [388, { x: 300, y: 400 }]]) },
        [{ cellId: 388, cardId: 1001 }], prefabs, sizes);
    assert.equal(view.hasVisuals, true, '同一张卡复用同一视觉');
    assert.equal(view.modelTopAnchor(387), null, '旧格不再算她的位置');
    assert.ok(view.modelTopAnchor(388) !== null, '新格可触发（走路中锚点跟随当前节点位置）');

    // 节点已回收（isValid=false）⇒ 不再给锚点。
    nodes[0].isValid = false;
    view.clear();
    const fresh = createHeroAnchorSandbox();
    fresh.view.sync({ points: new Map([[387, { x: 100, y: 200 }]]) },
        [{ cellId: 387, cardId: 1001 }], fresh.prefabs, fresh.sizes);
    fresh.nodes[0].isValid = false;
    assert.equal(fresh.view.modelTopAnchor(387), null);
});

// ============================================================
// 六、接线 / 配置守卫
// ============================================================

test('TerritoryMapView：点击角色 → 锚点 → 随机表情；换章与销毁清理；update 推进', () => {
    assert.match(MAP_VIEW_SRC, /import \{ TerritoryCharacterEmoteView \} from '\.\/TerritoryCharacterEmoteView';/);
    assert.match(MAP_VIEW_SRC, /private characterEmoteView: TerritoryCharacterEmoteView \| null = null;/);
    // 点击（不吞事件：反馈与 Intent 照旧）。
    const clickAt = MAP_VIEW_SRC.indexOf('this.playCharacterEmote(site.cellId);');
    const shakeAt = MAP_VIEW_SRC.indexOf('if (this.playLockShake(site.cellId))', clickAt);
    assert.ok(clickAt > 0 && shakeAt > clickAt, '点击表情排在点击反馈 / Intent 之前');
    assert.match(MAP_VIEW_SRC.slice(clickAt).replace(/\/\/[^\n]*/g, ''), /^this\.playCharacterEmote\(site\.cellId\);\s*if \(this\.playLockShake\(site\.cellId\)\) \{[\s\S]*?\}\s*EventMgr\.instance\.emit\(TerritoryUiEvent\.Intent,/);
    // 锚点优先级：救援主角 → 预告卡牌 → 起始格装饰模型 → BOSS 守卫 → 巡逻怪；点击时传跟随函数（气泡跟模型走）。
    assert.match(MAP_VIEW_SRC,
        /private characterEmoteAnchor\(cellId: number\)[\s\S]*?return this\.rescueHeroView\?\.modelTopAnchor\(cellId\)\s*\n\s*\?\? this\.bonusCardView\?\.modelTopAnchor\(cellId\)\s*\n\s*\?\? this\.startModelView\?\.modelTopAnchor\(cellId\)\s*\n\s*\?\? this\.bossGuardView\?\.modelTopAnchor\(cellId\)\s*\n\s*\?\? this\.monsterPatrolView\?\.modelTopAnchor\(cellId\)\s*\n\s*\?\? null;/);
    assert.match(MAP_VIEW_SRC,
        /if \(!this\.characterEmoteAnchor\(cellId\)\) return false;\s*\n\s*return view\.play\(\(\) => this\.characterEmoteAnchor\(cellId\)\);/);
    // 注入：挂 StationBadgeLayer，底图复用 pvpClearBubbleFrame + 5 张表情帧。
    assert.match(MAP_VIEW_SRC,
        /if \(input\.art\.characterEmoteFrames\?\.length && input\.art\.pvpClearBubbleFrame\) \{\s*\n\s*this\.characterEmoteView \?\?= new TerritoryCharacterEmoteView\(this\.stationBadgeLayer\);\s*\n\s*this\.characterEmoteView\.setArt\(input\.art\.pvpClearBubbleFrame, input\.art\.characterEmoteFrames\);\s*\n\s*\} else this\.characterEmoteView\?\.clear\(\);/);
    // update 推进。
    assert.match(MAP_VIEW_SRC.replace(/\/\/[^\n]*/g, ''),
        /if \(this\.bonusCardView\?\.hasVisuals\) this\.bonusCardView\.step\(dt\);\s*if \(this\.startModelView\?\.hasVisuals\) this\.startModelView\.step\(dt\);\s*if \(this\.characterEmoteView\?\.hasActive\) this\.characterEmoteView\.step\(dt\);/);
    // 换章重置 + onDestroy + 缺图分支：共 3 处 clear。
    assert.equal((MAP_VIEW_SRC.match(/this\.characterEmoteView\?\.clear\(\)/g) ?? []).length, 3,
        '缺图分支 / resetChapterPresentation / onDestroy 都要收起');
});

test('资源链路：TerritoryMapArt / TerritoryPageAssets / loadTerritoryBattleArt 透传 characterEmoteFrames', () => {
    const artSrc = readFileSync('assets/script/app/territory/view/TerritoryMapArt.ts', 'utf8');
    assert.match(artSrc, /readonly characterEmoteFrames\?: readonly SpriteFrame\[\];/);
    assert.match(PAGE_ASSETS_SRC, /readonly characterEmoteFrames\?: readonly SpriteFrame\[\];/);
    assert.match(PAGE_ASSETS_SRC,
        /import \{ TERRITORY_CHARACTER_EMOTE_PATHS \} from '\.\.\/model\/TerritoryCharacterEmote';/);
    assert.match(PAGE_ASSETS_SRC,
        /async function loadTerritoryCharacterEmoteFrames\(assets: AssetService\): Promise<readonly SpriteFrame\[\]> \{\s*\n\s*const frames = await Promise\.all\(\s*\n\s*TERRITORY_CHARACTER_EMOTE_PATHS\.map\(\(path\) => loadFrame\(assets, path\)\),\s*\n\s*\);\s*\n\s*return frames\.filter\(\(frame\): frame is SpriteFrame => frame !== null\);/);
    assert.match(PAGE_ASSETS_SRC, /loadTerritoryCharacterEmoteFrames\(assets\),/);
    assert.match(PAGE_ASSETS_SRC, /return \{[\s\S]*characterEmoteFrames,/);
});

test('气泡缩放 0.85（用户「这个节点缩小成85%」）与 prefab 同步', () => {
    assert.equal(TerritoryLevelBubble.TERRITORY_PVP_BUBBLE_SCALE, 0.85);
    const objects = JSON.parse(readFileSync(STATION_PREFAB, 'utf8')) as Array<Record<string, any>>;
    const bubble = objects.find((item) => item.__type__ === 'cc.Node' && item._name === 'LevelBubble');
    const badge = objects.find((item) => item.__type__ === 'cc.Node' && item._name === 'LevelBubbleLevelBadge');
    assert.ok(bubble && badge);
    assert.equal(bubble!._lscale.x, 0.85, 'LevelBubble 节点缩到 85%');
    assert.equal(bubble!._lscale.y, 0.85);
    assert.ok(Math.abs(badge!._lscale.x - 1 / 0.85) < 1e-3,
        '等级角标反向补偿 1/0.85（视觉大小不变；prefab 存四位小数 1.1765）');
    assert.ok(Math.abs(badge!._lscale.y - 1 / 0.85) < 1e-3, '角标 y 同步反向补偿');
    assert.equal(bubble!._active, false, '气泡默认收起，由视图按状态唤起');
});
