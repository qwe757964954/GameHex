import * as territoryViewUtilSandbox from '../assets/script/app/territory/view/TerritoryViewUtil';
import { strict as assert } from 'node:assert';
import * as territoryMapZoomModule from '../assets/script/app/territory/model/TerritoryMapZoom';
import * as territoryConditionBubbleModule from '../assets/script/app/territory/model/TerritoryConditionBubble';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { TERRITORY_RANDOM_GAIN_READOUT_ART } from '../assets/script/app/ArtPaths';
import { GAME_AUDIO } from '../assets/script/app/ResConst';
import {
    isTerritoryWalletResId,
    splitTerritoryRewards,
    territoryBurstCountForTotal,
    territoryBurstLaunch,
    territoryBurstParticle,
    territoryBurstTotalSeconds,
    territoryGainContentX,
    territoryGainFx,
    TERRITORY_GAIN_ICON_TEXT_GAP_PX,
    TERRITORY_GAIN_BURST_COUNT,
    TERRITORY_GAIN_BURST_FADE_SECONDS,
    TERRITORY_GAIN_BURST_GRAVITY,
    TERRITORY_GAIN_BURST_GROW_SECONDS,
    TERRITORY_GAIN_BURST_GROW_START_SCALE,
    TERRITORY_GAIN_BURST_HALF_ANGLE_DEG,
    TERRITORY_GAIN_BURST_LIFE_JITTER,
    TERRITORY_GAIN_BURST_LIFE_SECONDS,
    TERRITORY_GAIN_BURST_SCALE_JITTER,
    TERRITORY_GAIN_BURST_SPEED,
    TERRITORY_GAIN_BURST_SPEED_JITTER,
    TERRITORY_GAIN_BURST_SPIN_MAX_HZ,
    TERRITORY_GAIN_BURST_SPIN_MIN_HZ,
    TERRITORY_GAIN_BURST_STAGGER_SECONDS,
    TERRITORY_GAIN_BURST_SURFACE_FADE_SECONDS,
    TERRITORY_GAIN_BURST_TOTAL_SECONDS,
    TERRITORY_GAIN_ENTRANCE_RATIO,
    TERRITORY_GAIN_FROM_SCALE,
    TERRITORY_GAIN_POP_SCALE,
    TERRITORY_GAIN_RISE_PX,
    TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX,
    TERRITORY_GAIN_READOUT_LIFT_PX,
    TERRITORY_GAIN_SECONDS,
    TERRITORY_GAIN_STACK_GAP_PX,
    TERRITORY_GAIN_START_LIFT_PX,
    TERRITORY_WALLET_RES_IDS,
    TERRITORY_WALLET_RES_KEY,
    territoryWalletResKeyOf,
} from '../assets/script/app/territory/view/TerritoryResourceGain';
import { assetPath } from './helpers/asset-paths';
import * as territoryLevelBubbleModule from '../assets/script/app/territory/model/TerritoryLevelBubble';
import * as territoryTapShakeModule from '../assets/script/app/territory/model/TerritoryTapShake';
import * as territoryNodeUIModule from '../assets/script/app/territory/model/TerritoryNodeUI';
import * as territoryPreviewCinemaModule from '../assets/script/app/territory/view/TerritoryPreviewCinema';
import * as territoryBattleApproachModule from '../assets/script/app/territory/view/TerritoryBattleApproach';
import * as territoryLockShakeModule from '../assets/script/app/territory/model/TerritoryLockShake';
import * as territoryMapBackgroundModule from '../assets/script/app/territory/model/TerritoryMapBackground';
import * as territorySeriesBuildingModule from '../assets/script/app/territory/model/TerritorySeriesBuilding';
// 关卡营地「未通过 / 已通过」两态外观白名单（纯表、零 cc）⇒ 给**真模块**：
// 抄一份 id 会让「白名单换了建筑，用例还绿」。
import * as territoryBuildingVariantModule from '../assets/script/app/territory/model/TerritoryBuildingVariant';
import * as territoryBuildingLiftModule from '../assets/script/app/territory/model/TerritoryBuildingLift';
// 装饰树「格内散落」（69010~69013）：纯模型、零 `cc` ⇒ 给**真模块**（桩里抄一份颗数/倍率等于自证）。
import * as territoryDecorationScatterModule from '../assets/script/app/territory/model/TerritoryDecorationScatter';
// 镜头居中格的「引导抖动」（第 102 批）：`TerritoryMapView` 自己 import 了这个纯模型，
// 沙盒的白名单漏了它 ⇒ 整片 `Unexpected dependency: ../model/TerritoryGuideShake`。
import * as territoryGuideShakeModule from '../assets/script/app/territory/model/TerritoryGuideShake';

const read = (path: string): string => readFileSync(path, 'utf8');

// ── 奖励分流：7 / 9 走飘字，其余走弹窗 ────────────────────────────────────

test('银币(7) 与体力(9) 判为钱包资源，其余不是', () => {
    assert.deepEqual([...TERRITORY_WALLET_RES_IDS], [7, 9]);
    assert.equal(isTerritoryWalletResId(7), true);
    assert.equal(isTerritoryWalletResId(9), true);
    assert.equal(isTerritoryWalletResId(10), false, '金币(10) 是道具口径，仍要弹窗');
    assert.equal(isTerritoryWalletResId(18003), false);
    assert.equal(isTerritoryWalletResId(0), false);
    assert.equal(isTerritoryWalletResId(undefined), false);
});

test('分流：一批奖励里钱包类进飘字、其余进弹窗，且各自保持原顺序', () => {
    const split = splitTerritoryRewards([
        { resId: 18003, amount: 2 },
        { resId: 7, amount: 120 },
        { resId: 9, amount: 3 },
        { resId: 1001, amount: 1 },
    ]);
    assert.deepEqual(split.gains.map((g) => g.resId), [7, 9]);
    assert.deepEqual(split.popup.map((g) => g.resId), [18003, 1001]);
    assert.deepEqual(split.gains, [{ resId: 7, amount: 120 }, { resId: 9, amount: 3 }]);
});

test('分流边界：全是钱包资源 ⇒ 弹窗为空（整批跳过奖励弹窗）', () => {
    const split = splitTerritoryRewards([{ resId: 7, amount: 50 }, { resId: 9, amount: 1 }]);
    assert.equal(split.popup.length, 0);
    assert.equal(split.gains.length, 2);
    assert.deepEqual(splitTerritoryRewards([]).gains, []);
    assert.deepEqual(splitTerritoryRewards([]).popup, []);
});

// ── 升起曲线 ────────────────────────────────────────────────────────────

test('升起：从 0 单调升到满程，末段收尾返回 null（可回收）', () => {
    const start = territoryGainFx(0);
    assert.ok(start, '第 0 帧必须有值');
    assert.equal(start?.offsetY, 0);
    assert.ok(Math.abs((start?.scale ?? 0) - TERRITORY_GAIN_FROM_SCALE) < 1e-9);
    assert.equal(start?.opacity, 1);

    let previous = -1;
    for (let t = 0; t < TERRITORY_GAIN_SECONDS; t += TERRITORY_GAIN_SECONDS / 24) {
        const fx = territoryGainFx(t);
        assert.ok(fx, `t=${t} 不该提前结束`);
        assert.ok(fx.offsetY >= previous - 1e-9, '位移必须单调不回退');
        previous = fx.offsetY;
    }
    const last = territoryGainFx(TERRITORY_GAIN_SECONDS - 1e-6);
    assert.ok((last?.offsetY ?? 0) > TERRITORY_GAIN_RISE_PX * 0.9);
    assert.equal(territoryGainFx(TERRITORY_GAIN_SECONDS), null, '整条时长到点即结束');
    assert.equal(territoryGainFx(TERRITORY_GAIN_SECONDS + 0.5), null);
    assert.equal(territoryGainFx(-1), null);
    assert.equal(territoryGainFx(Number.NaN), null);
});

test('升起：入场段弹出到峰值缩放，淡出段回落并淡到全透明', () => {
    const entranceEnd = territoryGainFx(TERRITORY_GAIN_SECONDS * TERRITORY_GAIN_ENTRANCE_RATIO - 1e-6);
    assert.ok(Math.abs((entranceEnd?.scale ?? 0) - TERRITORY_GAIN_POP_SCALE) < 1e-3,
        '入场段末尾应到峰值');
    assert.equal(entranceEnd?.opacity, 1, '入场段不淡出');

    const fadeHalf = territoryGainFx(
        TERRITORY_GAIN_SECONDS * (TERRITORY_GAIN_ENTRANCE_RATIO + (1 - TERRITORY_GAIN_ENTRANCE_RATIO) / 2));
    assert.ok((fadeHalf?.opacity ?? 1) < 1 && (fadeHalf?.opacity ?? 0) > 0, '淡出段中间是半透明');
    assert.ok((fadeHalf?.scale ?? 0) < TERRITORY_GAIN_POP_SCALE, '淡出段缩放回落');

    const end = territoryGainFx(TERRITORY_GAIN_SECONDS - 1e-6);
    assert.ok((end?.opacity ?? 1) < 0.01, '末尾几乎全透明');
    assert.ok(Math.abs((end?.scale ?? 0) - 1) < 1e-2, '末尾回到原尺寸');
});

// ── prefab 结构（离线读盘，不需要引擎） ──────────────────────────────────

const GAIN_PREFAB = assetPath('ui/territory/TerritoryResourceGain.prefab');
const BURST_PREFAB = assetPath('ui/territory/TerritoryGainBurst.prefab');
const PAGE_PREFAB = assetPath('ui/main/MainTerritoryMap.prefab');

interface IPrefabObject { __type__?: string; _name?: string; [key: string]: unknown }
const load = (path: string): IPrefabObject[] => JSON.parse(read(path)) as IPrefabObject[];

/** Cocos 压缩 uuid（与引擎 `compressUuid` 同算法），用来把 prefab 的 `__type__` 对回脚本 meta。 */
function compressUuid(uuid: string): string {
    const base64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const raw = uuid.replace(/-/g, '');
    const bits = BigInt(`0x${raw.slice(5)}`).toString(2).padStart((raw.length - 5) * 4, '0');
    let compressed = raw.slice(0, 5);
    for (let offset = 0; offset < bits.length; offset += 6) {
        compressed += base64[Number.parseInt(bits.slice(offset, offset + 6), 2)];
    }
    return compressed;
}

test('飘字 prefab：根节点挂视图脚本 + UIOpacity，三个节点全是 UI_2D', () => {
    const data = load(GAIN_PREFAB);
    const nodes = data.filter((o) => o.__type__ === 'cc.Node');
    assert.equal(nodes.length, 3);
    assert.equal(nodes[0]._name, 'TerritoryResourceGain');
    for (const node of nodes) {
        assert.equal(node._layer, 33554432, `${node._name} 必须 UI_2D`);
    }
    const root = nodes[0];
    const rootComps = (root._components as { __id__: number }[]).map((c) => data[c.__id__].__type__);
    assert.ok(rootComps.includes('cc.UITransform'), '缺 UITransform');
    assert.ok(rootComps.includes('cc.UIOpacity'), '缺 UIOpacity（整条一起淡出靠它）');
    assert.ok(rootComps.some((t) => typeof t === 'string' && !t.startsWith('cc.')),
        '根节点必须挂视图脚本');
});

test('飘字 prefab：脚本三个引用分别指向 Icon 的 Sprite / Amount 的 Label / 根的 UIOpacity', () => {
    const data = load(GAIN_PREFAB);
    const script = data.find((o) => typeof o.__type__ === 'string'
        && !o.__type__.startsWith('cc.') && 'iconSprite' in o);
    assert.ok(script, '找不到视图脚本组件');
    const typeOf = (ref: unknown): string | undefined => {
        const id = (ref as { __id__?: number }).__id__;
        return typeof id === 'number' ? data[id].__type__ : undefined;
    };
    assert.equal(typeOf(script.iconSprite), 'cc.Sprite');
    assert.equal(typeOf(script.amountLabel), 'cc.Label');
    assert.equal(typeOf(script.opacity), 'cc.UIOpacity');
});

test('飘字 prefab：图标 Sprite 是 CUSTOM + 不裁剪（图标尺寸由 prefab 定），数字是金色且带 + 号', () => {
    const data = load(GAIN_PREFAB);
    const sprite = data.find((o) => o.__type__ === 'cc.Sprite');
    assert.equal(sprite?._sizeMode, 0, 'CUSTOM：贴图不该改写节点尺寸');
    assert.equal(sprite?._isTrimmedMode, false);
    assert.equal(sprite?._spriteFrame, null, '帧由代码注入，prefab 里不许写死');

    const label = data.find((o) => o.__type__ === 'cc.Label');
    assert.match(String(label?._string), /^\+/);
    assert.equal(label?._color?.r, 245);
    assert.equal(label?._color?.g, 201);
    assert.equal(label?._color?.b, 92);
});

test('飘字 prefab：icon + 数字整体居中（按中心摆，不能共用左边界 x）', () => {
    // 🔴 规则 4.3：一组宽度不同的子件（图标 40 / 数字按字数变宽）必须按**中心**摆。
    // 两个子节点共用同一个 `x` 会把整条飘字推到格子左边（图标偏 47px），
    // 而结构 / 尺寸 / 贴图全对，单看 prefab 看不出来 —— 只能靠这条算出来的中心值卡住。
    const data = load(GAIN_PREFAB);
    const nodeByName = (name: string): IPrefabObject =>
        data.find((o) => o.__type__ === 'cc.Node' && o._name === name)!;
    const transformOf = (node: IPrefabObject): IPrefabObject => {
        const ids = (node._components as { __id__: number }[]).map((c) => c.__id__);
        return data[ids.find((id) => data[id].__type__ === 'cc.UITransform')!];
    };
    const spanOf = (name: string): [number, number] => {
        const node = nodeByName(name);
        const transform = transformOf(node);
        const size = transform._contentSize as { width: number; height: number };
        const anchor = transform._anchorPoint as { x: number; y: number };
        const x = (node._lpos as { x: number }).x;
        return [x - size.width * anchor.x, x + size.width * (1 - anchor.x)];
    };
    const [iconLeft, iconRight] = spanOf('Icon');
    const [textLeft, textRight] = spanOf('Amount');
    assert.ok(iconRight <= textLeft, `图标右缘 ${iconRight} 不能压到数字左缘 ${textLeft}`);
    const center = (Math.min(iconLeft, textLeft) + Math.max(iconRight, textRight)) / 2;
    assert.ok(Math.abs(center) <= 1,
        `飘字内容没居中：整体中心 ${center.toFixed(2)}（root anchor 0.5 ⇒ 应 ≈ 0）`);
});

test('飘字布局：icon + 数字按**实测宽度**整组居中，位数多少都不偏', () => {
    // 几何真源在这里，视图只负责读宽度 + 写回节点（`layoutContent`）。
    const ICON = 40;
    const span = (iconWidth: number, textWidth: number): [number, number] => {
        const x = territoryGainContentX(iconWidth, textWidth)!;
        // icon 锚点 0.5、Amount 锚点 0（与 prefab 一致）
        const iconLeft = x.iconX - iconWidth / 2;
        const textRight = x.textX + textWidth;
        return [iconLeft, textRight];
    };

    // ① 三种位数都居中（中心 ≈ 0）—— 这正是 `+1` / `+100` / `+100000` 的差别。
    for (const textWidth of [24, 80.58, 168]) {
        const [left, right] = span(ICON, textWidth);
        assert.ok(Math.abs((left + right) / 2) < 1e-9, `数字宽 ${textWidth} 时整组没居中`);
    }
    // ② 间隙恒为 6（不随位数变），不然长数字看着"贴着图标"。
    for (const textWidth of [24, 80.58, 168]) {
        const x = territoryGainContentX(ICON, textWidth)!;
        const gap = x.textX - (x.iconX + ICON / 2);
        assert.ok(Math.abs(gap - TERRITORY_GAIN_ICON_TEXT_GAP_PX) < 1e-9, `数字宽 ${textWidth} 时间隙成了 ${gap}`);
    }
    // ③ 数字越宽，整组左边界越左（整组跟着长，不是只往右长）。
    const [leftShort] = span(ICON, 24);
    const [leftLong] = span(ICON, 168);
    assert.ok(leftLong < leftShort, '长数字没把整组往左撑开 ⇒ 只往右长了');

    // ④ 读不到宽度（首帧没排版 / NaN）⇒ null，调用方保持 prefab 摆位。
    assert.equal(territoryGainContentX(0, 80), null);
    assert.equal(territoryGainContentX(ICON, 0), null);
    assert.equal(territoryGainContentX(Number.NaN, 80), null);
    assert.equal(territoryGainContentX(ICON, Number.POSITIVE_INFINITY), null);

    // ⑤ prefab 里存的样张必须和这条公式算出来的一致（否则编辑器里看到的与实机不同）。
    const data = load(GAIN_PREFAB);
    const nodeByName = (name: string): IPrefabObject =>
        data.find((o) => o.__type__ === 'cc.Node' && o._name === name)!;
    const transformOf = (node: IPrefabObject): IPrefabObject => {
        const ids = (node._components as { __id__: number }[]).map((c) => c.__id__);
        return data[ids.find((id) => data[id].__type__ === 'cc.UITransform')!];
    };
    const icon = nodeByName('Icon');
    const amount = nodeByName('Amount');
    const iconSize = transformOf(icon)._contentSize as { width: number };
    const textSize = transformOf(amount)._contentSize as { width: number };
    const expected = territoryGainContentX(iconSize.width, textSize.width)!;
    assert.ok(Math.abs((icon._lpos as { x: number }).x - expected.iconX) < 0.02,
        `prefab Icon.x 与公式差 ${((icon._lpos as { x: number }).x - expected.iconX).toFixed(3)}`);
    assert.ok(Math.abs((amount._lpos as { x: number }).x - expected.textX) < 0.02,
        `prefab Amount.x 与公式差 ${((amount._lpos as { x: number }).x - expected.textX).toFixed(3)}`);
});

test('喷发 prefab：根 + 12 颗预挂粒子（CUSTOM / trim=false / 各自 UIOpacity），全部 inactive', () => {
    const data = load(BURST_PREFAB);
    const nodes = data.filter((o) => o.__type__ === 'cc.Node');
    assert.equal(nodes.length, 1 + TERRITORY_GAIN_BURST_COUNT, '根 + 12 颗粒子，多一个少一个都不行');

    const root = nodes[0];
    assert.equal(root._name, 'TerritoryGainBurst');
    assert.equal(root._active, false, '一次喷发一个实例，池里必须默认收起');
    assert.equal(root._layer, 33554432, '粒子层必须 UI_2D');
    const childRefs = root._children as { __id__: number }[];
    assert.equal(childRefs.length, TERRITORY_GAIN_BURST_COUNT);

    const componentsOf = (node: IPrefabObject): IPrefabObject[] =>
        (node._components as { __id__: number }[]).map((ref) => data[ref.__id__]);
    const rootComps = componentsOf(root);
    assert.ok(rootComps.some((comp) => comp.__type__ === 'cc.UITransform'), '根缺 UITransform');
    const script = rootComps.find((comp) => typeof comp.__type__ === 'string'
        && !comp.__type__.startsWith('cc.') && Array.isArray(comp.particles));
    assert.ok(script, '根节点必须挂 TerritoryGainBurst 脚本');
    const scriptRefs = script!.particles as { __id__: number }[];
    assert.equal(scriptRefs.length, TERRITORY_GAIN_BURST_COUNT, '脚本必须绑满 12 颗');

    for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
        const particle = data[childRefs[index].__id__];
        assert.equal(particle._name, `GainBurstParticle_${index}`);
        assert.equal(particle._active, false, `${particle._name} 必须默认收起`);
        assert.equal(particle._layer, 33554432, `${particle._name} 必须 UI_2D`);
        const comps = componentsOf(particle);
        const transform = comps.find((comp) => comp.__type__ === 'cc.UITransform');
        assert.equal((transform?._contentSize as { width: number }).width, 64);
        assert.equal((transform?._contentSize as { height: number }).height, 64);
        const sprite = comps.find((comp) => comp.__type__ === 'cc.Sprite');
        assert.ok(sprite, `${particle._name} 缺 Sprite`);
        assert.equal(sprite!._sizeMode, 0, 'CUSTOM：贴图不改写节点尺寸');
        assert.equal(sprite!._isTrimmedMode, false, 'CUSTOM 必须 trim=false');
        assert.equal(sprite!._spriteFrame, null, '帧由 play() 注入，prefab 里不写死');
        const opacity = comps.find((comp) => comp.__type__ === 'cc.UIOpacity');
        assert.ok(opacity, `${particle._name} 缺独立 UIOpacity（每颗各自淡出）`);
        assert.equal(opacity!._opacity, 255);
        assert.equal(data[scriptRefs[index].__id__], sprite, `particles[${index}] 必须指向第 ${index} 颗粒子的 Sprite`);
    }
});

test('喷发 prefab：脚本 cid 与 .ts.meta 一致，MapView 的 burstPrefab 指向它', () => {
    const meta = JSON.parse(read('assets/script/app/territory/view/TerritoryGainBurst.ts.meta')) as { uuid: string };
    const data = load(BURST_PREFAB);
    assert.ok(data.some((o) => o.__type__ === compressUuid(meta.uuid)),
        'prefab 里的脚本 cid 对不上 meta ⇒ 引擎会报 Missing Script');

    const page = load(PAGE_PREFAB);
    const view = page.find((o) => 'gainPrefab' in o) as IPrefabObject | undefined;
    assert.ok(view, '领地页找不到 TerritoryMapView');
    const burstPrefab = view!.burstPrefab as { __uuid__?: string } | undefined;
    assert.ok(burstPrefab?.__uuid__, 'MapView 没绑 burstPrefab');
    const prefabMeta = JSON.parse(read(`${BURST_PREFAB}.meta`)) as { uuid: string };
    assert.equal(burstPrefab!.__uuid__, prefabMeta.uuid, 'burstPrefab 指向了别的 prefab');
});

test('领地页 prefab：MapView 绑到 GainLayer，且 GainLayer 是 MapLayer 最后一个子节点', () => {
    const data = load(PAGE_PREFAB);
    const mapLayer = data.find((o) => o.__type__ === 'cc.Node' && o._name === 'MapLayer');
    assert.ok(mapLayer);
    const childNames = (mapLayer._children as { __id__: number }[]).map((c) => data[c.__id__]._name);
    assert.equal(childNames[childNames.length - 1], 'GainLayer',
        '飘字层必须排在最后（子节点顺序 = 渲染顺序，否则被站点盖住）');

    const view = data.find((o) => typeof o.__type__ === 'string'
        && !o.__type__.startsWith('cc.') && 'gainLayer' in o);
    assert.ok(view, 'TerritoryMapView 上没有 gainLayer 字段');
    const gainLayerId = (view.gainLayer as { __id__: number }).__id__;
    assert.equal(data[gainLayerId]._name, 'GainLayer');
    assert.equal(data[gainLayerId]._layer, 33554432);
    const prefabUuid = (view.gainPrefab as { __uuid__?: string }).__uuid__;
    assert.match(String(prefabUuid), /^[0-9a-f-]{36}$/, 'gainPrefab 必须是 prefab 资源 uuid');
});

// ── 页面接线：默认奖励分流与挂机征收 ─────────────────────────────────

test('页面奖励按来源分流：默认钱包飘字，挂机征收整批弹窗', () => {
    const path = 'assets/script/app/main/MainTerritoryMap.ts';
    const source = ts.createSourceFile(path, read(path), ts.ScriptTarget.Latest, true);
    const declaration = source.statements.find(node => ts.isClassDeclaration(node) && node.name?.text === 'MainTerritoryMap');
    assert.ok(declaration && ts.isClassDeclaration(declaration));
    // 只提取真实页面方法，避免为奖励分流模拟整棵 Cocos 节点树。
    const methods = ['presentRewards', 'settleRewards'].map(name => {
        const method = declaration.members.find(member => member.name?.getText(source) === name);
        assert.ok(method && ts.isMethodDeclaration(method) && method.body, name);
        return method.getText(source);
    });
    type Reward = { resId: number; amount: number };
    const popups: { resId: number; number: number }[][] = [];
    const popupSounds: (string | undefined)[] = [];
    const gained: Reward[][] = [];
    const heroBadges: readonly Reward[][] = [];
    const exports: Record<string, new () => {
        state: { map: { startCellId: number } };
        mapView: { playResourceGain(cellId: number, rewards: readonly Reward[]): void };
        presentRewards(rewards: readonly Reward[], originCellId?: number, presentation?: { popup: boolean; chest?: boolean }): void;
    }> = {};
    runInNewContext(ts.transpileModule(`class RewardView { async playHeroBadges(rewards) { heroBadges.push(rewards); }
        // 开箱「演出窗口」三个钩子：本用例只关心奖励分流，窗口开关由 territory-chest-open 盯。
        cancelChestPresentationWatchdog() {} endChestPresentation() {} openChestPresentation() {}
        // 随机格喷射演出的收窗计时（第 27 条补丁 B）：presentRewards 一进来就要作废上一批。
        cancelGainPresentationTimer() {}
        ${methods.join('\n')} } exports.RewardView = RewardView;`, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, heroBadges, splitTerritoryRewards, GAME_AUDIO, FW: {
        ShowReward: (items: readonly { resId: number; number: number }[], options?: { soundKey?: string }) => {
            popups.push(Array.from(items, item => ({ ...item })));
            popupSounds.push(options?.soundKey);
        },
    } });
    const view = new exports.RewardView();
    view.state = { map: { startCellId: 3 } };
    view.mapView = { playResourceGain: (cellId, rewards) => {
        assert.equal(cellId, 3);
        gained.push([...rewards]);
    } };
    const wallet = [{ resId: 7, amount: 50 }, { resId: 9, amount: 1 }];
    view.presentRewards(wallet);
    assert.deepEqual(heroBadges, [wallet]);
    assert.deepEqual(popups, []);
    assert.deepEqual(gained, [wallet]);
    gained.length = 0;
    view.presentRewards([wallet[0], { resId: 10, amount: 2 }]);
    assert.deepEqual(gained, [[wallet[0]]]);
    assert.deepEqual(popups, [[{ resId: 10, number: 2 }]]);
    gained.length = 0; popups.length = 0;
    view.presentRewards(wallet, undefined, { popup: true });
    assert.deepEqual(gained, []);
    assert.deepEqual(popups, [[{ resId: 7, number: 50 }, { resId: 9, number: 1 }]]);
    popups.length = 0;
    view.presentRewards([], undefined, { popup: true });
    assert.deepEqual(popups, []);
    assert.equal(heroBadges.length, 3, '空奖励不触发英雄徽标');
    view.presentRewards([{ resId: 18003, amount: 2 }], 3, { popup: true, chest: false });
    assert.deepEqual(popupSounds, [undefined, undefined, GAME_AUDIO.randomTile]);
});

// ── 喷发曲线（需求 2026-10-16 row17） ────────────────────────────────────
//
// 原话：「获得银币或者体力时，播放喷发的效果，喷发多个图标，多个图片的喷发范围限制在
//   一个倒圆锥的图形，喷发的坐标点对应点击地块的中心点坐标，图标和数字 ui 增加上移的
//   动画放在例子效果坐标点的上方间隔 40px」
// 本节验「喷发」这半句（曲线 + 粒子组）；「上方间隔 40px」在最后一节按源码钉死。

const stripComments = (src: string): string => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');

test('随机资源格（chest:false）**不许弹奖励窗**：整批走喷发 + 飘字，图标现取现塞', () => {
    const src = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    // ① `presentRewards` 的 `chest === false` 分支不能再落到 `settleRewards` ——
    //    那条会把"非钱包类"（随机池发的道具）全判进 `popup`，实机就是"粒子没了，只剩奖励窗"。
    const at = src.indexOf('if (presentation?.chest === false) {');
    assert.ok(at > 0, '`chest === false` 分支不见了');
    const branch = src.slice(at, at + 200);
    assert.match(branch, /playCellGains\(/, '随机格必须走 `playCellGains`');
    assert.doesNotMatch(branch, /settleRewards\(/, '随机格不许再走 `settleRewards`（会弹奖励窗）');

    // ② `playCellGains` 里一条 `FW.ShowReward` 都不许有。
    const fnAt = src.indexOf('private async playCellGains(');
    assert.ok(fnAt > 0, '`playCellGains` 不见了');
    const fn = src.slice(fnAt, fnAt + 1600);
    assert.doesNotMatch(fn, /FW\.ShowReward/, '随机格发奖不许弹奖励窗');
    assert.match(fn, /playResourceGain\(/, '随机格必须在格子上喷出来');
    assert.match(fn, /if \(!played\) return 0;\s*void AudioMgr\.instance\.playSound\(GAME_AUDIO\.randomTile,/);
    // ③ 图标是动态的（道具 id 来自随机池），必须现取现塞给视图，否则粒子和飘字都是空图。
    assert.match(fn, /setGainIcon\(/, '道具图标要现取现塞（`setGainIcon`），否则粒子是空的');
    assert.match(fn, /collectRewardIcons\(/, '先按这一批 resId 取图标，再喷');
});

/** 半顶角的正切 —— 出射角判据的斜率，从常量算，不在测试里另抄一个角度。 */
const CONE_TAN = Math.tan((TERRITORY_GAIN_BURST_HALF_ANGLE_DEG * Math.PI) / 180);
const SEEDS = [0, 1, 2, 7, 42, 12345, 999983, -5];

test('喷发出射：12 颗、错峰 0.025s、绝不与首颗同帧出现', () => {
    assert.equal(TERRITORY_GAIN_BURST_COUNT, 12, '需求口径：每次喷发 12 个粒子');
    assert.equal(TERRITORY_GAIN_BURST_STAGGER_SECONDS, 0.025, '需求口径：错峰约 0.025s');
    assert.ok(TERRITORY_GAIN_BURST_COUNT * TERRITORY_GAIN_BURST_STAGGER_SECONDS > 1 / 60,
        '12 颗按 0.025s 铺开必须超过一帧，否则等于同一帧全部生成');

    // 第 0 帧：只有第 0 颗已经出发（正好在原点）。
    const first = territoryBurstParticle(11, 0, 0);
    assert.ok(first);
    assert.ok(Math.abs(first.offsetX) < 1e-9, `第 0 帧必须在原点，实测 x=${first.offsetX}`);
    assert.ok(Math.abs(first.offsetY) < 1e-9, `第 0 帧必须在原点，实测 y=${first.offsetY}`);
    for (let index = 1; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
        assert.equal(territoryBurstParticle(11, index, 0), null, `第 ${index} 颗不该和第 0 颗同时出现`);
    }
    // 每一颗都在自己的出发时刻准时出现，早一瞬还没有。
    for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
        const delay = index * TERRITORY_GAIN_BURST_STAGGER_SECONDS;
        assert.ok(territoryBurstParticle(11, index, delay), `第 ${index} 颗在自己的出发时刻必须有值`);
        assert.equal(territoryBurstParticle(11, index, delay - 1e-9), null, `第 ${index} 颗提前出场`);
        // 整喷上限那一帧一颗都不剩
        assert.equal(territoryBurstParticle(11, index, TERRITORY_GAIN_BURST_TOTAL_SECONDS), null,
            `第 ${index} 颗在整喷上限之后还在`);
    }
});

test('喷发：总时长 = 最后一颗的出发时刻 + 最长生命（只是硬上限，实际更早收）', () => {
    assert.equal(
        TERRITORY_GAIN_BURST_TOTAL_SECONDS,
        (TERRITORY_GAIN_BURST_COUNT - 1) * TERRITORY_GAIN_BURST_STAGGER_SECONDS
        + TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 + TERRITORY_GAIN_BURST_LIFE_JITTER),
    );
    // 每颗的生命都落在 1.1s ±15% 里。
    for (const seed of SEEDS) {
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const life = territoryBurstLaunch(seed, index)!.life;
            assert.ok(life >= TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 - TERRITORY_GAIN_BURST_LIFE_JITTER) - 1e-9
                && life <= TERRITORY_GAIN_BURST_LIFE_SECONDS * (1 + TERRITORY_GAIN_BURST_LIFE_JITTER) + 1e-9,
                `life=${life} 越出 1.1s ±15%`);
        }
    }
});

test('喷发：出射方向**恒**在左右各 26° 的倒锥里（|vx|/vy ≤ tan 半顶角），初速 650 ±12%', () => {
    let widest = 0;
    let minPhi = 0;
    let maxPhi = 0;
    let minVx = 0;
    let maxVx = 0;
    for (const seed of SEEDS) {
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const launch = territoryBurstLaunch(seed, index)!;
            // phi 是需求原式 `random(-1,1) * coneHalfAngle` 的直接产物。
            const halfAngle = (TERRITORY_GAIN_BURST_HALF_ANGLE_DEG * Math.PI) / 180;
            assert.ok(Math.abs(launch.phi) <= halfAngle + 1e-12, `phi=${launch.phi} 越出半顶角`);
            // 由 phi 反算的 vx / vy 必须复现需求给的公式。
            assert.ok(Math.abs(launch.vx - launch.speed * Math.sin(launch.phi)) < 1e-9);
            assert.ok(Math.abs(launch.vy - launch.speed * Math.cos(launch.phi)) < 1e-9);
            // 倒锥的方向判据（这才是「开口朝上的倒锥」在数学上的表述）。
            const ratio = Math.abs(launch.vx) / launch.vy;
            assert.ok(ratio <= CONE_TAN + 1e-9, `|vx|/vy = ${ratio} > tan(${TERRITORY_GAIN_BURST_HALF_ANGLE_DEG}°)`);
            widest = Math.max(widest, ratio / CONE_TAN);
            // 初速抖动幅度。
            assert.ok(Math.abs(launch.speed / TERRITORY_GAIN_BURST_SPEED - 1) <= TERRITORY_GAIN_BURST_SPEED_JITTER + 1e-9,
                `初速 ${launch.speed} 越出 ±12%`);
            minPhi = Math.min(minPhi, launch.phi);
            maxPhi = Math.max(maxPhi, launch.phi);
            minVx = Math.min(minVx, launch.vx);
            maxVx = Math.max(maxVx, launch.vx);
        }
    }
    assert.ok(widest > 0.8, `几乎没有粒子贴到锥边，扇形没铺开（最宽只到锥的 ${widest.toFixed(3)}）`);
    // 左右对称：两侧都要有人，且角度的绝对值范围要覆盖半个锥。
    assert.ok(minPhi < -CONE_TAN * 0.2 && maxPhi > CONE_TAN * 0.2,
        `出射角要左右都铺开（实测 phi ∈ [${minPhi.toFixed(3)}, ${maxPhi.toFixed(3)}]）`);
    assert.ok(minVx < 0 && maxVx > 0, `vx 必须左右都有（实测 [${minVx.toFixed(1)}, ${maxVx.toFixed(1)}]）`);
    // 整体无水平偏向：分摊到**很多次喷发**上看，vx 的均值必须趋近 0（单次 12 颗是小样本，
    // 光看一次会随机偏一侧）。
    let sum = 0;
    let magnitude = 0;
    for (let seed = 0; seed < 200; seed += 1) {
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const launch = territoryBurstLaunch(seed, index)!;
            sum += launch.vx;
            magnitude += Math.abs(launch.vx);
        }
    }
    assert.ok(Math.abs(sum) / magnitude < 0.06,
        `200 次喷发整体存在水平偏向：Σvx / Σ|vx| = ${(sum / magnitude).toFixed(4)}`);
});

test('喷发：重力抛物线 —— 先升后降、顶点在 vy/g、落回台面后不再往下（不穿模）', () => {
    let sawApexAbove = 0;
    let maxY = 0;
    for (const seed of SEEDS) {
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const launch = territoryBurstLaunch(seed, index)!;
            const apexTime = launch.vy / TERRITORY_GAIN_BURST_GRAVITY;
            const apexHeight = (launch.vy * launch.vy) / (2 * TERRITORY_GAIN_BURST_GRAVITY);
            sawApexAbove = Math.max(sawApexAbove, apexHeight);
            const delay = index * TERRITORY_GAIN_BURST_STAGGER_SECONDS;

            let previous = -1;
            let peak = -1;
            for (let t = delay; t < delay + TERRITORY_GAIN_BURST_LIFE_SECONDS; t += 0.002) {
                const fx = territoryBurstParticle(seed, index, t);
                if (!fx) continue;
                // 任何时刻都不许穿进地块：y 恒 ≥ 0。
                assert.ok(fx.offsetY >= 0, `粒子穿进地块：y = ${fx.offsetY}`);
                maxY = Math.max(maxY, fx.offsetY);
                const local = t - delay;
                if (local <= apexTime) {
                    // 上升段必须单调不减。
                    assert.ok(fx.offsetY >= previous - 1e-9, `上升段掉头了：${previous} → ${fx.offsetY}`);
                }
                peak = Math.max(peak, fx.offsetY);
                previous = fx.offsetY;
                // 水平包络：抛物线在落点处的横向位移 = `vx · 2vy/g ≤ 2·tan(半顶角)·vy²/g`，
                // 换成顶点高度 apex 就是 `4·tan·apex`（顶点那一刻 x = 2·tan·apex，落点是它的两倍）。
                assert.ok(Math.abs(fx.offsetX) <= 2 * CONE_TAN * launch.vy * launch.vy / TERRITORY_GAIN_BURST_GRAVITY + 1e-6,
                    `横向越出倒锥包络：|x| = ${Math.abs(fx.offsetX)}`);
            }
            // 先升后降：峰值必须显著高于「落回台面」时的 0，且顶点确实出现在 vy/g 附近。
            assert.ok(peak > apexHeight * 0.8, `这颗几乎没升起来（峰值 ${peak.toFixed(1)}，理论 ${apexHeight.toFixed(1)}）`);
        }
    }
    assert.ok(maxY > 80, `喷得最高的那颗也太矮了（实测 ${maxY.toFixed(1)}px）`);
});

test('喷发：由小变大 + 持续自转 —— 横纵等比、0.18s 长满后恒定、rotation 匀速累加', () => {
    let sawGrowing = 0;
    let sawGrown = 0;
    for (const seed of SEEDS) {
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const launch = territoryBurstLaunch(seed, index)!;
            const delay = index * TERRITORY_GAIN_BURST_STAGGER_SECONDS;
            const dt = 1 / 60;
            let previousScale = Number.NaN;
            let previousRotation = Number.NaN;
            for (let t = delay; t < delay + TERRITORY_GAIN_BURST_LIFE_SECONDS; t += dt) {
                const fx = territoryBurstParticle(seed, index, t);
                if (!fx) continue;
                const local = t - delay;
                // ── 生长（需求 2026-11-02：取消翻面，改成由小变大）──
                //  期望值按 easeOutCubic 推：`GROW_START → 1`，0.18s 之后恒 1。
                const growProgress = Math.min(1, local / TERRITORY_GAIN_BURST_GROW_SECONDS);
                const growEased = 1 - (1 - growProgress) ** 3;
                const expectedGrow = TERRITORY_GAIN_BURST_GROW_START_SCALE
                    + (1 - TERRITORY_GAIN_BURST_GROW_START_SCALE) * growEased;
                const expectedScale = launch.baseScale * expectedGrow;
                assert.ok(Math.abs(fx.scale - expectedScale) < 1e-9, `scale 与生长式不符：${fx.scale} ≠ ${expectedScale}`);
                // 缩放**永远为正**：这正是「翻面」被删掉的直接证据（旧版 scaleY 会跑到负数）。
                assert.ok(fx.scale > 0, `scale 必须恒正（翻面已取消），实测 ${fx.scale}`);
                assert.ok(fx.scale <= launch.baseScale + 1e-9, `scale 不许超过基础缩放，实测 ${fx.scale}`);
                // 出生那一帧必须明显小于满尺寸（否则等于"啪一下整颗跳出来"）。
                if (local < 1e-9) {
                    assert.ok(Math.abs(fx.scale / launch.baseScale - TERRITORY_GAIN_BURST_GROW_START_SCALE) < 1e-9,
                        `出生缩放必须正好是生长起点，实测系数 ${(fx.scale / launch.baseScale).toFixed(4)}`);
                }
                // 单调不减（缓出曲线不会回抽），且相邻帧不许跳变（60fps 下一帧涨不到总量的 1/4）。
                if (Number.isFinite(previousScale)) {
                    assert.ok(fx.scale >= previousScale - 1e-9,
                        `生长段出现回缩：${previousScale.toFixed(4)} → ${fx.scale.toFixed(4)}`);
                    assert.ok(fx.scale - previousScale <= launch.baseScale * 0.3, '生长出现硬切（一帧涨太多）');
                }
                // ── 自转（平面旋转，只改角度、不改形状）──
                const expectedRotation = launch.spinHz * 360 * local + (launch.phase * 180) / Math.PI;
                assert.ok(Math.abs(fx.rotation - expectedRotation) < 1e-6,
                    `rotation 与自转式不符：${fx.rotation} ≠ ${expectedRotation}`);
                if (Number.isFinite(previousRotation)) {
                    // **不取模**：取模会在 360° 回绕那一帧被引擎读成"倒转回去"。
                    assert.ok(fx.rotation > previousRotation,
                        `rotation 必须严格递增（不许取模归零）：${previousRotation.toFixed(2)} → ${fx.rotation.toFixed(2)}`);
                    assert.ok(Math.abs(fx.rotation - previousRotation - launch.spinHz * 360 * dt) < 1e-6,
                        '自转必须是匀速的（角度增量 = spinHz·360·dt）');
                }
                if (fx.scale < launch.baseScale - 1e-6) sawGrowing += 1;
                else sawGrown += 1;
                previousScale = fx.scale;
                previousRotation = fx.rotation;
            }
            assert.ok(Number.isFinite(previousRotation));
            // 自转速度落在 0.6~1.1 圈/秒。
            assert.ok(launch.spinHz >= TERRITORY_GAIN_BURST_SPIN_MIN_HZ - 1e-9
                && launch.spinHz <= TERRITORY_GAIN_BURST_SPIN_MAX_HZ + 1e-9, `spinHz=${launch.spinHz} 越界`);
            // 一颗 1.1s 的生命里至少转半圈 —— 转不出来等于没做自转。
            assert.ok(launch.spinHz * launch.life >= 0.5, `这颗只转了 ${(launch.spinHz * launch.life).toFixed(2)} 圈`);
        }
    }
    assert.ok(sawGrowing > 0, '必须出现「还没长满」的帧（否则由小变大等于没做）');
    assert.ok(sawGrown > 0, '也必须出现「已经长满并保持」的帧（否则全程都在变大小）');
});

test('喷发：各粒子自转节奏不同步（转速与初相都随机），基础缩放落在 0.8~1.2', () => {
    const launches = Array.from({ length: TERRITORY_GAIN_BURST_COUNT }, (_, index) => territoryBurstLaunch(7, index)!);
    assert.equal(new Set(launches.map((launch) => launch.phase.toFixed(6))).size, TERRITORY_GAIN_BURST_COUNT,
        '12 颗的初始相位必须两两不同（同步自转一眼就假）');
    assert.equal(new Set(launches.map((launch) => launch.spinHz.toFixed(6))).size, TERRITORY_GAIN_BURST_COUNT,
        '12 颗的自转速度必须两两不同');
    for (const launch of launches) {
        assert.ok(launch.spinHz >= TERRITORY_GAIN_BURST_SPIN_MIN_HZ - 1e-9
            && launch.spinHz <= TERRITORY_GAIN_BURST_SPIN_MAX_HZ + 1e-9,
            `spinHz=${launch.spinHz} 越出 ${TERRITORY_GAIN_BURST_SPIN_MIN_HZ}~${TERRITORY_GAIN_BURST_SPIN_MAX_HZ}`);
        assert.ok(launch.baseScale >= 1 - TERRITORY_GAIN_BURST_SCALE_JITTER - 1e-9
            && launch.baseScale <= 1 + TERRITORY_GAIN_BURST_SCALE_JITTER + 1e-9,
            `baseScale=${launch.baseScale} 越出 0.8~1.2`);
        assert.ok(launch.phase >= 0 && launch.phase <= Math.PI * 2 + 1e-9, `phase=${launch.phase} 越界`);
    }
});

test('喷发：落回台面即 0.12s 快速淡出；飞得久的那颗走生命末段 0.25s 淡出', () => {
    // ⚠️ 「生命先到期」只有 0.3% 的样本命中（要初速贴近 +12% 上限且生命贴近 -15% 下限），
    // SEEDS 那 8 个 seed 里一颗都没有 ⇒ 显式补几个已实测命中的 seed，否则那条分支等于没覆盖。
    const END_SEEDS = [...SEEDS, 24, 77, 125, 127, 141];
    let surfaceEnds = 0;
    let lifeEnds = 0;
    for (const seed of END_SEEDS) {
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const launch = territoryBurstLaunch(seed, index)!;
            const delay = index * TERRITORY_GAIN_BURST_STAGGER_SECONDS;
            const surfaceTime = (2 * launch.vy) / TERRITORY_GAIN_BURST_GRAVITY;
            const reachesSurface = surfaceTime < launch.life;
            if (reachesSurface) surfaceEnds += 1;
            else lifeEnds += 1;

            const endTime = reachesSurface ? surfaceTime + TERRITORY_GAIN_BURST_SURFACE_FADE_SECONDS : launch.life;
            // 收尾那一帧必须已经消失（可回收）。⚠️ 加 1e-6：`delay + endTime` 减回 `local` 有浮点误差。
            assert.equal(territoryBurstParticle(seed, index, delay + endTime + 1e-6), null, '收尾后这颗还在');
            // 收尾前一帧还活着、且几乎透明（不是「跳没」）。
            const last = territoryBurstParticle(seed, index, delay + endTime - 1e-4)!;
            assert.ok(last, '收尾前一瞬不该已经消失');
            assert.ok(last.opacity < 0.02, `收尾时应该几乎透明，实测 ${last.opacity}`);
            // 落回台面的那颗：淡出全程 offsetY 都钉在 0。
            if (reachesSurface) {
                const atSurface = territoryBurstParticle(seed, index, delay + surfaceTime + 0.06)!;
                assert.ok(atSurface, '落地后还在淡出窗口里');
                assert.equal(atSurface.offsetY, 0, '落地后必须停在台面上淡出，不许继续往下穿');
            } else {
                // 生命更早到期 ⇒ 淡出窗口就是末段 0.25s。
                const before = territoryBurstParticle(seed, index, delay + launch.life - TERRITORY_GAIN_BURST_FADE_SECONDS - 0.01)!;
                assert.equal(before.opacity, 1, '末段淡出开始之前应当是不透明的');
            }
        }
    }
    assert.ok(surfaceEnds > 0, '绝大多数粒子应该落回台面（否则「落回地面淡出」这条就没被覆盖）');
    assert.ok(lifeEnds > 0, '也要有「飞得久、生命先到期」的样本，否则末段淡出这条没被覆盖');
});

test('喷发：同一 (seed, index) 可复现、换 seed 换图案', () => {
    for (const [seed, index, t] of [[5, 2, 0.3], [5, 2, 0.6], [0, 0, 0.1]] as const) {
        assert.deepEqual(territoryBurstParticle(seed, index, t), territoryBurstParticle(seed, index, t),
            '纯函数：同一输入必须同一结果（否则单测验不了倒锥，池化复用也没法复现）');
        assert.deepEqual(territoryBurstLaunch(seed, index), territoryBurstLaunch(seed, index),
            '出射参数同样必须可复现');
    }
    const a = territoryBurstLaunch(3, 3)!;
    const b = territoryBurstLaunch(4, 3)!;
    assert.ok(a.vx !== b.vx || a.vy !== b.vy || a.phase !== b.phase, '换 seed 后图案必须变（每次点击不一样）');
});

test('喷发：脏输入一律返回 null（负时间 / NaN / 越界或非整数 index）', () => {
    assert.equal(territoryBurstParticle(1, 0, -1), null);
    assert.equal(territoryBurstParticle(1, 0, Number.NaN), null);
    assert.equal(territoryBurstParticle(1, 0, Number.POSITIVE_INFINITY), null);
    assert.equal(territoryBurstParticle(1, -1, 0.1), null);
    assert.equal(territoryBurstParticle(1, TERRITORY_GAIN_BURST_COUNT, 0.1), null);
    assert.equal(territoryBurstParticle(1, 1.5, 0.1), null);
    assert.equal(territoryBurstLaunch(1, -1), null);
    assert.equal(territoryBurstLaunch(1, TERRITORY_GAIN_BURST_COUNT), null);
    assert.equal(territoryBurstLaunch(1, 2.5), null);
    // seed 脏只是图案不同，不该整颗不出现（哈希内部会把它规整成 32 位整数）。
    assert.ok(territoryBurstParticle(Number.NaN, 0, 0.2));
});

// ── 喷发粒子组：离线转译真代码 + cc 打桩（结构与逐帧落点） ──────────────

class FakeNode {
    name: string;
    layer = 0;
    active = true;
    parent: FakeNode | null = null;
    readonly children: FakeNode[] = [];
    readonly components: FakeComponent[] = [];
    position = { x: 0, y: 0, z: 0 };
    scale = { x: 1, y: 1, z: 1 };
    /** 平面旋转角（度）——2026-11-02 起喷发粒子会写它（`node.angle = rotation`）。 */
    angle = 0;

    constructor(name = '') {
        this.name = name;
    }

    setParent(parent: FakeNode): void {
        if (this.parent) {
            const index = this.parent.children.indexOf(this);
            if (index >= 0) this.parent.children.splice(index, 1);
        }
        this.parent = parent;
        parent.children.push(this);
    }

    setSiblingIndex(index: number): void {
        if (!this.parent) return;
        const from = this.parent.children.indexOf(this);
        if (from < 0) return;
        this.parent.children.splice(from, 1);
        this.parent.children.splice(Math.max(0, Math.min(index, this.parent.children.length)), 0, this);
    }

    addComponent(type: new () => FakeComponent): FakeComponent {
        const component = new type();
        component.node = this;
        this.components.push(component);
        return component;
    }

    setPosition(x: number, y: number, z = 0): void {
        this.position = { x, y, z };
    }

    setScale(x: number, y: number, z = 1): void {
        this.scale = { x, y, z };
    }

    componentOf<T>(type: new () => T): T | undefined {
        return this.components.find((entry) => entry instanceof type) as T | undefined;
    }

    getComponent<T extends FakeComponent>(type: new () => T): T | null {
        return (this.components.find((entry) => entry instanceof type) as T | undefined) ?? null;
    }
}

class FakeComponent {
    node!: FakeNode;
}

class FakeUITransform extends FakeComponent {
    size = { width: 0, height: 0 };
    setContentSize(width: number, height: number): void {
        this.size = { width, height };
    }
}

class FakeSprite extends FakeComponent {
    static SizeMode = { CUSTOM: 0, RAW: 1, TRIMMED: 2 };
    trim = true;
    sizeMode = 0;
    spriteFrame: unknown = null;
}

class FakeUIOpacity extends FakeComponent {
    opacity = 255;
}

interface IBurstLike {
    node: FakeNode;
    particles: FakeSprite[];
    /** 第 5 参（2026-10-22）：本次吐几颗 —— 按奖励总量分级，缺省满喷。 */
    play(originX: number, originY: number, seed: number, frames: readonly unknown[], count?: number): void;
    step(dt: number): boolean;
    stop(): void;
}

let burstModule: Record<string, unknown> | null = null;

/** 把 `TerritoryGainBurst.ts` 转译后塞进沙箱跑（真代码，只有 `cc` 是桩）；单次求值后缓存。 */
function loadBurstModule(): Record<string, unknown> {
    if (burstModule) return burstModule;
    const code = ts.transpileModule(
        read('assets/script/app/territory/view/TerritoryGainBurst.ts'),
        { compilerOptions: {
            experimentalDecorators: true,
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
        } },
    ).outputText;
    const moduleExports: Record<string, unknown> = {};
    runInNewContext(code, {
        exports: moduleExports,
        require: (id: string) => {
            if (id === 'cc') {
                return {
                    _decorator: { ccclass: () => (value: unknown) => value, property: () => () => undefined },
                    Component: FakeComponent,
                    Node: FakeNode,
                    Sprite: FakeSprite,
                    UITransform: FakeUITransform,
                    UIOpacity: FakeUIOpacity,
                };
            }
            // 曲线用**真模块**（不是抄一份常量）：模型改了这里立刻跟着变。
            // 只导出视图真用到的三个（2026-10-22：`TOTAL_SECONDS` 常量换成按本次个数算的
            // `territoryBurstTotalSeconds`，视图靠它判收尾；多给 `territoryBurstCountForTotal`
            // 是因为 `TerritoryMapView` 也是从这条路径取分级）。
            if (id.endsWith('/TerritoryResourceGain')) {
                return {
                    TERRITORY_GAIN_BURST_COUNT,
                    TERRITORY_GAIN_BURST_TOTAL_SECONDS,
                    territoryBurstCountForTotal,
                    territoryBurstParticle,
                    territoryBurstTotalSeconds,
                };
            }
            // 内容层留白（2026-10-21）：`syncContentSize` 现在把「地图包围盒 + 四周留白」写进
            // 内容层，留白归 `TerritoryMapLayout` 统一算。本用例不校验尺寸，桩只保证宽度高度可用。
            if (id.endsWith('/TerritoryMapLayout')) return {
                // 2026-10-27：`contentPaddingBottom` 的初值直接取这个常量、偏移取它的一半，
                // 桩缺了会让字段变 `undefined`（尺寸算出 NaN，用例看着"莫名其妙整片红"）。
                TERRITORY_MAP_CONTENT_PADDING: 300,
                // 2026-10-27：顶部留白也是运行时值（`(bottom − top)/2` 决定内容层偏移），
                // 桩缺了同样会让偏移变 NaN ⇒ 一并给 0。
                TERRITORY_MAP_CONTENT_PADDING_TOP: 0,
                territoryMapContentShiftY: (padding = 300, top = 0) => (padding - top) / 2,
                territoryMapContentSize: (layout: { width: number; height: number }) => ({
                    width: layout.width,
                    height: layout.height,
                }),
            };
            // 相机缩放（第 126 批）：合并 / 夹取 / 锚点钉住都是零 `cc` 纯函数 ⇒ 给**真模块**
            // （桩里抄一份区间就会出现"改了两处只改一处也绿"）。
            if (id.endsWith('/TerritoryMapZoom')) return territoryMapZoomModule;
            // 开箱表演 / 点击反馈（2026-10-22）：`TerritoryMapView` 新增的两个表现层，
            // 与本用例关注的渲染分支无关 ⇒ 给空壳（它们的曲线在 `territory-chest-animation`
            // / `territory-tap-feedback` 里单独测）。
            if (id === './TerritoryChestView') return { TerritoryChestView: class {} };
            if (id === './TerritoryTapFeedback') return { TerritoryTapFeedback: class {} };
            // 未解锁云的**格位集合**（2026-10-23）：MapView 多了一条来自 model 的**值导入**
            // （`territoryCloudCells`），不只是 class。本用例的判据与云无关 ⇒ 给空集合
            // （视图那边全是空壳，没人读这些常量）。
            if (id === '../view/TerritoryCloud' || id === './TerritoryCloud') return {
                territoryCloudCells: () => [],
                TERRITORY_CLOUD_SCALE: 1,
                TERRITORY_CLOUD_ART_OFFSET_Y: -21,
            };
            // 宝箱提示气泡 / 前置宝箱跳动（2026-11-02）：本用例关注的分支与它无关 ⇒ 给「不挂气泡、
            // 不跳」的退化桩（三条规则在 `territory-chest-hint` 里按**真模块**测）。
            // 气泡文案真源（2026-11-02 起搬进 model）：直接给**真模块**，别抄一份拼法 ——
            // 抄一遍就等于两边各改一半也能一起绿。
            if (id === '../model/TerritoryLevelBubble') return territoryLevelBubbleModule;
            if (id === '../model/TerritoryTapShake') return territoryTapShakeModule;
            // 「一个节点只在一块地上长 UI」的分组判据（2026-11-09）：给**真模块** ——
            // 退化成空集合会让「兄弟格被隐掉」的断言假绿，抄一份分组规则又会两边各改一半。
            if (id === '../model/TerritoryNodeUI') return territoryNodeUIModule;
            // 「预告首领关」过场的时间轴（2026-11-09）：给**真模块**（纯函数、零 cc）。
            // 退化成空实现会让「什么时候推镜 / 什么时候放开压住格」的断言无从断言。
            if (id === '../view/TerritoryPreviewCinema' || id === './TerritoryPreviewCinema') return territoryPreviewCinemaModule;
            // 战斗过场曲线（2026-11-02）：纯函数、与本文件判据无关 ⇒ 给真模块，别抄一份常量。
            if (id === '../view/TerritoryBattleApproach' || id === './TerritoryBattleApproach') return territoryBattleApproachModule;
            // 2026-11-02 整页过场：地图视图新增的云盖层依赖。这组用例不演过场 ⇒ 给个空壳，
            // 千万别写 `throw` 兜底就完事（新增 import 必须同步补桩，见 `Unexpected dependency`）。
            if (id === './TerritoryBattleCover') {
                return { TerritoryBattleCover: class { setFrame() {} build() { return false; } apply() {} clear() {} destroy() {} dispose() {} } };
            }
            if (id === '../model/TerritoryChestHint') return {
                TERRITORY_CHEST_HINT_SECONDS: 1.5,
                territoryChestHintBounceOffset: () => 0,
                territoryChestHintCell: () => null,
                territoryPrerequisiteChestCell: () => null,
            };
            // 锁住的地块「点一下摇锁」（2026-11-30）与页面级地形底图（2026-12-01）：零 `cc` 纯函数，
            // 给**真模块**；本文件只验资源飞入，不在这里断言这两段。
            if (id === '../model/TerritoryLockShake') return territoryLockShakeModule;
            if (id === '../model/TerritoryMapBackground') return territoryMapBackgroundModule;
            // 序列帧建筑清单（木马玩具 69006）：syncStations 按 buildingId 查「点一次播几轮」。
            if (id === '../model/TerritorySeriesBuilding') return territorySeriesBuildingModule;
// 关卡营地两态外观（69004 暗版 / 亮版）：纯表 ⇒ 真模块。
if (id === '../model/TerritoryBuildingVariant') return territoryBuildingVariantModule;
            if (id === '../model/TerritoryBuildingLift') return territoryBuildingLiftModule;
            if (id === '../model/TerritoryDecorationScatter') return territoryDecorationScatterModule;
            // 随机格「飞向英雄按钮」（2026-11-10 需求 ②）：本夹具不演这段，给个空壳即可。
            if (id === './TerritoryHeroFlight') return { TerritoryHeroFlight: class {} };
        if (id === '../model/TerritoryGuideShake') return territoryGuideShakeModule;
                        if (id === './TerritoryCameraRig') {
                return { TerritoryCameraRig: class { isActive = false; capture() { this.isActive = true; } apply() {} restore() { this.isActive = false; } } };
            }
            if (id === './TerritoryViewUtil') return territoryViewUtilSandbox;
            if (id === './TerritoryBossGuardView') return { TerritoryBossGuardView: class {} };
            if (id === './TerritoryChestRescueHeroView') return { TerritoryChestRescueHeroView: class { modelTopOffset(): number | null { return null; } modelTopAnchor(): { x: number; y: number } | null { return null; } } };
            if (id === './TerritoryCharacterEmoteView') return { TerritoryCharacterEmoteView: class { hasActive = false; setArt() {} clear() {} play(): boolean { return false; } step() {} } };
            if (id === './TerritoryStageRewardView') return { TerritoryStageRewardView: class { hasCells = false; setArt() {} sync() { return []; } clear() {} step() {} } };
            if (id === '../model/TerritoryConditionBubble') return territoryConditionBubbleModule;
            if (id === './TerritoryChestRescueBubbleView') return { TerritoryChestRescueBubbleView: class {} };if (id === './TerritoryCharacterEmoteView') return { TerritoryCharacterEmoteView: class { hasActive = false; setArt() {} clear() {} play(): boolean { return false; } step() {} } };
            if (id === './TerritoryStageRewardView') return { TerritoryStageRewardView: class { hasCells = false; setArt() {} sync() { return []; } clear() {} step() {} } };throw new Error(`Unexpected dependency: ${id}`);
        },
    });
    burstModule = moduleExports;
    return moduleExports;
}

const GAIN_BURST_ICON_SIZE = 64;

function loadBurstClass(): new () => IBurstLike {
    return loadBurstModule().TerritoryGainBurst as new () => IBurstLike;
}

/** 按 `TerritoryGainBurst.prefab` 的结构拼一个实例（节点/组件预挂，本类只 bind 引用）。 */
function createBurst(layer: FakeNode): IBurstLike {
    const TerritoryGainBurst = loadBurstClass();
    const burst = new TerritoryGainBurst();
    const root = new FakeNode('TerritoryGainBurst');
    root.active = false;
    root.setParent(layer);
    root.addComponent(FakeUITransform).setContentSize(GAIN_BURST_ICON_SIZE, GAIN_BURST_ICON_SIZE);

    const particles: FakeSprite[] = [];
    for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
        const node = new FakeNode(`GainBurstParticle_${index}`);
        node.active = false;
        node.setParent(root);
        node.addComponent(FakeUITransform).setContentSize(GAIN_BURST_ICON_SIZE, GAIN_BURST_ICON_SIZE);
        const sprite = node.addComponent(FakeSprite) as FakeSprite;
        sprite.trim = false;
        sprite.sizeMode = FakeSprite.SizeMode.CUSTOM;
        node.addComponent(FakeUIOpacity);
        particles.push(sprite);
    }
    burst.node = root;
    burst.particles = particles;
    return burst;
}

const SILVER = { name: 'silver' };
const STAMINA = { name: 'stamina' };

test('粒子组：prefab 预挂一个原点容器 + COUNT 颗粒子（每颗独立 UIOpacity），容器落在喷发原点', () => {
    const iconSize = GAIN_BURST_ICON_SIZE;
    const layer = new FakeNode('GainLayer');
    const burst = createBurst(layer);

    assert.equal(iconSize, 64, '需求口径：icon 边长默认 64px');
    assert.equal(layer.children.length, 1, '一次喷发 = 一个容器');
    assert.equal(burst.node.name, 'TerritoryGainBurst');
    assert.equal(burst.node.children.length, TERRITORY_GAIN_BURST_COUNT,
        '粒子数必须等于模型常量（需求：12 颗）');
    for (const particle of burst.node.children) {
        assert.ok(particle.componentOf(FakeSprite), '每颗粒子要能换图（Sprite）');
        assert.ok(particle.componentOf(FakeUIOpacity), '每颗粒子要能**各自**淡出（一颗一个 UIOpacity）');
        assert.equal(particle.active, false, '建出来先收起（由 play 决定谁出场）');
        assert.equal(particle.componentOf(FakeUITransform)?.size.width, iconSize);
        assert.equal(particle.componentOf(FakeUITransform)?.size.height, iconSize);
    }
    assert.equal(burst.node.active, false, '容器建出来是收起的');

    burst.play(120, -30, 7, [SILVER, STAMINA]);
    assert.deepEqual(burst.node.position, { x: 120, y: -30, z: 0 }, '容器必须落在喷发原点（格心）');
    assert.equal(burst.node.active, true);
    // 图标按粒子序轮流取：同时给银币 + 体力时两种图各喷一半。
    assert.equal(burst.node.children[0].componentOf(FakeSprite)?.spriteFrame, SILVER);
    assert.equal(burst.node.children[1].componentOf(FakeSprite)?.spriteFrame, STAMINA);
    assert.equal(burst.node.children[2].componentOf(FakeSprite)?.spriteFrame, SILVER);
});

test('粒子组：逐帧写节点 = 模型的 scale / rotation，横纵等比、落点不穿模，错峰可见，放完提前收起', () => {
    const burst = createBurst(new FakeNode('GainLayer'));
    const seed = 21;
    burst.play(0, 0, seed, [SILVER]);

    const dt = 1 / 60;
    let frames = 0;
    let elapsed = 0;
    let sawStagger = false;
    let sawBirthSmall = false;
    let sawFullScale = false;
    /** 每颗：满尺寸（模型 baseScale）与上一帧的角度 ⇒ 用来判「长满了没」「转没转」。 */
    const baseScaleOf: number[] = [];
    const previousAngle: number[] = [];
    while (burst.step(dt)) {
        elapsed += dt;
        frames += 1;
        assert.ok(frames < 200, '喷发不该超过 3 秒还在跑');
        const visible = burst.node.children.filter((child) => child.active);
        if (visible.length > 0 && visible.length < TERRITORY_GAIN_BURST_COUNT) sawStagger = true;
        for (let index = 0; index < TERRITORY_GAIN_BURST_COUNT; index += 1) {
            const child = burst.node.children[index];
            if (!child.active) continue;
            const fx = territoryBurstParticle(seed, index, elapsed);
            assert.ok(fx, '视图点亮的粒子必须在模型里也是活的');
            // 视图不许自己算曲线：位置、缩放、角度都要逐位等于模型。
            assert.ok(Math.abs(child.position.x - fx.offsetX) < 1e-9, '横向位移必须来自模型');
            assert.ok(Math.abs(child.position.y - fx.offsetY) < 1e-9, '纵向位移必须来自模型');
            assert.ok(child.position.y >= 0, '粒子只能停在台面之上（不穿模）');
            assert.equal(child.scale.x, fx.scale, 'scaleX 必须逐位等于模型的 scale');
            assert.equal(child.scale.y, fx.scale, 'scaleY 必须与 scaleX 同一个值（横纵等比，翻面已取消）');
            assert.notEqual(child.scale.z, 0);
            assert.ok(child.scale.x > 0, '缩放恒正（不许再出现翻到背面的负 scaleY）');
            assert.equal(child.angle, fx.rotation, 'angle 必须逐位等于模型的 rotation（自转只写角度）');
            // 生长：出生那一帧明显小于满尺寸，之后涨到 `baseScale` 并保持。
            const baseScale = territoryBurstLaunch(seed, index)!.baseScale;
            if (baseScaleOf[index] === undefined) {
                baseScaleOf[index] = fx.scale;
                if (fx.scale < baseScale * 0.5) sawBirthSmall = true;
            }
            if (fx.scale >= baseScale - 1e-6) sawFullScale = true;
            if (previousAngle[index] === undefined) previousAngle[index] = child.angle;
            else {
                assert.ok(child.angle > previousAngle[index],
                    `第 ${index} 颗的角度必须逐帧递增（持续自转、不取模）：${previousAngle[index]} → ${child.angle}`);
                previousAngle[index] = child.angle;
            }
        }
    }
    assert.ok(frames > 0, '至少推进过一帧');
    assert.ok(sawStagger, '需要出现「只亮了一部分粒子」的中间帧 —— 那颗就是还在错峰等待的');
    assert.ok(sawBirthSmall, '出生那一帧必须明显小于满尺寸（由小变大）');
    assert.ok(sawFullScale, '长满之后必须停在满尺寸上（否则一直在变大小）');
    assert.equal(burst.node.active, false, '放完要整喷收起（回收只改 active，不销毁节点）');
});

test('粒子组：池化复用 —— 再喷一次要能把上一喷收起的粒子重新点亮，且换成新图案', () => {
    const burst = createBurst(new FakeNode('GainLayer'));
    burst.play(0, 0, 1, [SILVER]);
    while (burst.step(1 / 60)) { /* 放完 */ }
    assert.equal(burst.node.children.every((child) => !child.active), true, '放完每颗粒子都要收起');

    burst.play(50, 60, 2, [STAMINA]);
    assert.deepEqual(burst.node.position, { x: 50, y: 60, z: 0 }, '复用时原点必须重设');
    assert.ok(burst.node.children.some((child) => child.active), '复用后粒子要重新出场');
    assert.equal(burst.node.children[0].componentOf(FakeSprite)?.spriteFrame, STAMINA,
        '复用后贴图必须换成这一次的（12 颗全是同一张）');
    assert.equal(burst.node.children[TERRITORY_GAIN_BURST_COUNT - 1].componentOf(FakeSprite)?.spriteFrame, STAMINA);

    // 换 seed 后轨迹必须不一样：跑到 12 颗全部出场（> 0.275s）再比落点。
    const sample = (): number[] => {
        for (let i = 0; i < 24; i += 1) burst.step(1 / 60);
        return burst.node.children.map((child) => Number(child.position.x.toFixed(4)));
    };
    const secondPattern = sample();
    burst.play(0, 0, 1, [SILVER]);
    const firstPattern = sample();
    assert.notDeepEqual(secondPattern, firstPattern, '换了 seed 图案就该不一样');
});

test('粒子组：没有可用图标时粒子是空的（不闪不报错），与「缺图仍照常升」同一口径', () => {
    const burst = createBurst(new FakeNode('GainLayer'));
    burst.play(0, 0, 5, []);
    assert.equal(burst.node.active, true, '图缺失不该把整喷关掉（照常走时间线）');
    assert.equal(burst.node.children.every((child) => child.componentOf(FakeSprite)?.spriteFrame === null), true);
});

// ── MapView 接线：喷发原点 = 点击地块中心点，读数在其上方 40px（row17 原话） ──

test('接线：喷发原点取「点击地块的中心点」，图标 + 数字 ui 在原点上方 40px、且喷发只喷一次', () => {
    const src = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    // 落点换算：原点 = 格心（布局点 + HEX_GRID_CONTENT_LIFT），读数 = 原点 + 40。
    assert.match(src, /const originX = hex\.position\.x;/);
    assert.match(src, /const originY = hex\.position\.y \+ HEX_GRID_CONTENT_LIFT;/);
    assert.match(src, /const baseY = originY \+ TERRITORY_GAIN_START_LIFT_PX;/);
    assert.doesNotMatch(src, /hex\.position\.y \+ HEX_GRID_CONTENT_LIFT \+ TERRITORY_GAIN_START_LIFT_PX/,
        '别把「原点上方的 40px」写成「格心上一段固定高度」—— 两处相加必须是 origin + 40，不是格心 + 70');
    // 需求原话就是 40px；这个值同时是「栈间距」，两条飘字之间的缝也正好一格。
    assert.equal(TERRITORY_GAIN_START_LIFT_PX, 40, '需求原话：「上方间隔 40px」');
    assert.equal(TERRITORY_GAIN_STACK_GAP_PX, 40);

    // 喷发只有**一次**（多条奖励轮流取图），而且排在飘字之前 —— 粒子先出来，读数随后升。
    // 第 4 参 `total` 是 2026-10-22 的分级输入：同一个调用点决定「喷几颗」，喷发依旧只有一处。
    const burstAt = src.indexOf('this.playGainBurst(originX, originY, entries, total)');
    const loopAt = src.indexOf('entries.forEach((entry, index)');
    assert.ok(burstAt > 0, 'playResourceGain 必须真的播喷发');
    assert.ok(loopAt > burstAt, '喷发要排在飘字之前（且只有一次，不是每条奖励各喷一次）');

    // 粒子层必须是飘字层的**第一个**子节点：子节点顺序 = 渲染顺序，粒子要画在读数之下。
    assert.match(src, /root\.setSiblingIndex\(0\)/, '喷发层要坐稳 GainLayer 的第一个子节点');
    assert.match(src, /instantiate\(this\.burstPrefab\)/, '粒子组必须来自 prefab 实例');
    assert.doesNotMatch(src, /new Node\([^)]*GainBurst/, '喷发层不许再运行时建节点');

    // 逐帧推进 + 换章收尾：喷发与飘字各走各的时间线，但一起收。
    assert.match(src, /this\.stepGains\(dt\);\s*this\.stepBursts\(dt\);/);
    assert.match(src, /burst\.stop\(\);/);
});

test('接线：喷发粒子全部来自 prefab 预挂（代码不建节点/不拼组件），贴图仍由 play() 注入', () => {
    const src = stripComments(read('assets/script/app/territory/view/TerritoryGainBurst.ts'));
    assert.doesNotMatch(src, /new Node\(/, '粒子节点必须由 prefab 预挂，代码不许再建');
    assert.doesNotMatch(src, /addComponent\(/, 'Sprite / UIOpacity 必须由 prefab 预挂，代码不许补');
    assert.match(src, /sprite\.spriteFrame = frame/, '图必须由 play() 注入');
    assert.match(src, /getComponent\(UIOpacity\)/, 'UIOpacity 只许从预挂节点上取');
    assert.doesNotMatch(src, /tween/i, '池化节点上不许挂 tween（规则 106 / 247），逐帧 step 由 MapView 推');

    const view = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    assert.match(view, /instantiate\(this\.burstPrefab\)/, 'MapView 必须 instantiate prefab');
    assert.doesNotMatch(view, /new Node\([^)]*GainBurst/, 'MapView 不许再建喷发层');

    const page = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    assert.match(page, /setGainIcons\(/, '页面只注入一次图标表，喷发与飘字共用');
});

// ── 随机格奖励图标：必须查 `item` 表（2026-10-26 现场修复） ────────────────
//
// 现场（用户截图）：点开随机资源格 → 4 条 `+165 / +143 / +141 / +151` 飘字，
// **前面全没有图标**，一格 12 颗喷发粒子也**一颗都看不见**。
//
// 根因不是「表没转 JSON」（`roleProperty.json` / `item.json` 都在，图也在），而是
// `ensureRewardIcon` 只把 `roleProperty` 传给 `resBarCellOfRefId(resId, rows)`：
// `itemRows` 留空 ⇒ `kind` 只能是 `roleProperty` / `unknown` ⇒ 随机池发的**道具**
// （`16001` 精灵弓箭手…，只在 `item` 表里）永远解析成 `unknown` ⇒ `frame = null`。
// 而喷发与飘字**共用** `gainIcons` 里那批 frame，`Sprite` 没 frame 就什么都不画
// ⇒ 「图标没有 + 粒子没有」是**同一个**原因，不是两个 bug。
//
// 第二层坑：`item.icon`（`icons/item/图标_兵书弓兵`）的图**不在 `resources`**，
// 在 `main-pages` 分包里；老代码 `assets.load(cell.icon, …)` 既把它当首包路径、又少拼
// `/spriteFrame`，就算分支走到也必然失败。

test('随机格奖励图标：`resBarCellOfRefId` 必须三参（roleProperty + item 两张表）', () => {
    const src = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    // ① 两张表都要取。
    assert.match(src, /refRows<IResPropertyRow>\(ROLE_PROPERTY_TABLE\)/, '要取 roleProperty 表');
    assert.match(src, /refRows<IItemRefRow>\(ITEM_TABLE\)/, '要取 item 表（道具的 resId 只在这里）');
    // ② 必须三参传进去 —— 这是"`item` 分支复活"的唯一判据。
    assert.match(src, /resBarCellOfRefId\(resId,\s*propRows,\s*itemRows\)/,
        '`resBarCellOfRefId` 必须收到 itemRows，否则 item 分支是死代码');
    // ③ 老的两参写法不许回潮。
    assert.doesNotMatch(src, /resBarCellOfRefId\(resId,\s*rows\)/, '两参写法会漏掉 item 表');
    assert.doesNotMatch(src, /kind === 'item' && cell\.icon\) \{\s*frame = await assets\.load\(cell\.icon/,
        'item 的图不在 resources 里，不能直接拿裸路径去 load');
    // ④ 拼路径必须走唯一出口（两支拼法不同，见 `ResTypes.resBarIconSpritePath`）。
    assert.match(src, /resBarIconSpritePath\(resBarCellOfRefId\(/, '拼路径要走 `resBarIconSpritePath`');
});

test('随机格奖励图标：缺图不等于"整条表现关掉"（不放假图、只 warn）', () => {
    const src = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    // 取不到图只让那一枚是 `null`，喷发与 `+N` 照旧 —— 与"缺图仍照常升"同一口径。
    assert.match(src, /this\.rewardIcons\.set\(resId, frame \?\? null\)/);
    assert.match(src, /console\.warn\(`\[MainTerritoryMap\] 奖励图标/, '缺图要留痕（带 resId），方便催美术');
    // 不许为了"看起来有东西"塞一张假图：飘金币去代表图纸比没有更误导。
    assert.doesNotMatch(src, /frame \?\? this\.rewardIcons\.get\(TERRITORY_SILVER_RES_ID\)/,
        '缺图不许拿银币图顶替');
});

// ── 随机格读数合成一条：统一图标 + 数量之和（2026-10-26 第二轮口径） ──────
//
// 现场：随机格一次发 4 种种族经验，实机是「4 行飘字、4 个不同的球、4 个数字」——
// 玩家读不出总量，也不懂为什么图不一样。
//
// 口径（用户原话）：「将 icon 和数字 UI 的部分统一使用【种族经验球_随机】的 icon，
// 数字则是全部加起来之和，粒子喷发使用对应的 icon 规则保持不变。」
//
// ⇒ **读数**合成一条（统一图标 + 求和）；**喷发**仍按每种奖励各自的图。

test('读数合成：给了 readout 就只出一条，落在起点线（不叠加、不再逐条）', () => {
    const src = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    const at = src.indexOf('if (readout) {');
    assert.ok(at > 0, '`playResourceGain` 必须有 `readout` 分支');
    // 只取到 `return` 为止 —— 后面就是旧的逐条分支，那里出现 `forEach` 是应该的。
    // （返回值现在是 `return true`：视图要回报「到底有没有起播」，见第 27 条补丁 B。）
    const branch = src.slice(at, src.indexOf('return', at));
    assert.match(branch, /view\.play\(readout\.frame \?\? null, readout\.amount\)/,
        '读数要用 readout 的图与求和后的数字');
    // 起点 = 喷发原点 + 合成读数的抬升（70）；「不叠加」的判据是**不出现 STACK_GAP**。
    assert.match(branch, /setPosition\(originX, originY \+ TERRITORY_GAIN_READOUT_LIFT_PX, 0\)/,
        '合成读数要落在 originY + TERRITORY_GAIN_READOUT_LIFT_PX');
    assert.doesNotMatch(branch, /forEach/, '合成模式下不许再逐条铺开');
    assert.doesNotMatch(branch, /STACK_GAP/, '合成模式下不许再算纵向错开');
});

test('读数合成**不影响喷发**：粒子仍按 entries 各用各的图，且喷发先于读数', () => {
    const src = stripComments(read('assets/script/app/territory/view/TerritoryMapView.ts'));
    const burstAt = src.indexOf('this.playGainBurst(originX, originY, entries, total)');
    const readoutAt = src.indexOf('if (readout) {');
    assert.ok(burstAt > 0, '喷发调用不见了');
    assert.ok(burstAt < readoutAt, '喷发必须先发生（读数只是它之后的一条字）');
    // 喷发的图来自 entries 本身，不是 readout.frame。
    assert.match(src, /const frames = entries\.map\(\(entry\) => this\.gainIcons\.get\(entry\.resId\) \?\? null\)/,
        '粒子要按每种奖励各自的图轮流取（换成 readout.frame 就丢了"混合资源"的信息）');
    // entries 没有被合并成一条 —— 否则喷发只剩一种图。
    assert.match(src, /playGainBurst\(originX, originY, entries, total\)/);
});

test('读数合成：页面把全部数量求和后只传一条 readout', () => {
    const src = stripComments(read('assets/script/app/main/MainTerritoryMap.ts'));
    assert.match(src, /const amount = gains\.reduce\(\(sum, gain\) => sum \+ gain\.amount, 0\)/,
        '数字 = 全部数量之和');
    assert.match(src, /playResourceGain\(cellId, gains, \{ frame: readoutFrame, amount \}\)/,
        '读数合成一条，喷发仍拿 gains');
    // 图与图标表**并发**取，别串成两趟。
    assert.match(src, /const \[entries, readoutFrame\] = await Promise\.all\(/);
    assert.match(src, /ensureRandomGainReadoutIcon\(/);
});

test('读数统一图标「种族经验球_随机」真的在 main-pages 分包里', () => {
    const src = read('assets/script/app/ArtPaths.ts');
    assert.match(src, /TERRITORY_RANDOM_GAIN_READOUT_ART = 'icons\/item\/种族经验球_随机'/,
        '统一图标必须是 `种族经验球_随机`（用户指定）');
    const png = `assets/bundles/main-pages/${TERRITORY_RANDOM_GAIN_READOUT_ART}.png`;
    assert.ok(existsSync(png), `读数图标实盘缺失：${png}（item 的图都在 main-pages 分包）`);
});

// ── 合成读数的起点抬升：40 + 30 = 70（2026-10-26 第三张截图口径） ────────
//
// 用户原话：「金球加数字 UI 的初始位置增加 30px，不会遮挡粒子效果」。
// 金球（种族经验球）比银币图大，落在 40px 处会被自己喷出的那把粒子压住。
//
// ⚠️ 只抬**合成读数**：40 是 row17 的需求原值（金币/体力逐条飘字用它），改它会连带推翻
//    §3.5 的判据与 `territory-cell-center-align` 的反向守卫。

test('合成读数起点 = 40 + 30 = 70，逐条模式仍是 40（互不影响）', () => {
    assert.equal(TERRITORY_GAIN_START_LIFT_PX, 40, '逐条模式的需求原值不许动');
    assert.equal(TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX, 30, '用户口径：合成读数再加 30px');
    assert.equal(TERRITORY_GAIN_READOUT_LIFT_PX, 70);
    assert.equal(
        TERRITORY_GAIN_READOUT_LIFT_PX,
        TERRITORY_GAIN_START_LIFT_PX + TERRITORY_GAIN_READOUT_EXTRA_LIFT_PX,
        '70 必须由 40 + 30 派生，不许写成裸字面量',
    );
    // 用户要的是「比逐条模式更高」这一条相对关系（具体 30px 是设计口径，不在这里质疑数值）。
    assert.ok(TERRITORY_GAIN_READOUT_LIFT_PX > TERRITORY_GAIN_START_LIFT_PX,
        '合成读数必须比逐条模式更高，否则还会和粒子挤在一起');
});

// ── 2026-10-26：宝箱图标要飞进「对应的那一格」 ────────────────────────────
//
// 用户原话：「宝箱打开的体力或银币 icon 飞到对应的资源栏中，资源栏的 icon 和数字
// 有跳动增加的反馈，资源栏整体闪光」。
//
// 「银币落第 1 格、体力落第 2 格」这句是靠 `resId → roleProperty.key` 表达的；
// 键名写错了不会报错，只会表现为「图标飞到栏外消失了」（静默失效）⇒ 必须有断言。

test('resId → 资源栏 key：银币 7 → gold、体力 9 → end', () => {
    assert.equal(territoryWalletResKeyOf(7), 'gold');
    assert.equal(territoryWalletResKeyOf(9), 'end');
    assert.equal(territoryWalletResKeyOf('7'), 'gold', '服务端 id 有时是字符串');
    assert.equal(territoryWalletResKeyOf(10), null, '金币(10) 不是钱包资源，没有对应格子');
    assert.equal(territoryWalletResKeyOf(18003), null);
    assert.equal(territoryWalletResKeyOf(0), null);
    assert.equal(territoryWalletResKeyOf(undefined), null);
    assert.equal(territoryWalletResKeyOf(Number.NaN), null);
});

test('resId → key 的覆盖面必须与「钱包资源」完全一致（两份名单不许各说各话）', () => {
    assert.deepEqual(
        Object.keys(TERRITORY_WALLET_RES_KEY).map(Number).sort((a, b) => a - b),
        [...TERRITORY_WALLET_RES_IDS].sort((a, b) => a - b),
        '凡是会走飘字的钱包资源，都必须有对应的资源栏格子；反之亦然',
    );
});

test('key 的真源是 roleProperty 表：7 行 key=gold / 9 行 key=end（且图标就是银币、体力）', () => {
    const rows = JSON.parse(read('assets/remoteRef/roleProperty.json')) as {
        resId?: number;
        key?: string;
        icon?: string;
        name?: string;
    }[];
    const find = (resId: number) => rows.find((row) => Number(row.resId) === resId);
    for (const resId of TERRITORY_WALLET_RES_IDS) {
        const key = territoryWalletResKeyOf(resId)!;
        const row = find(resId);
        assert.ok(row, `roleProperty 表里没有 resId ${resId}`);
        assert.equal(row!.key, key, `resId ${resId} 的 key 与表不一致 —— 飞到栏外就查这个`);
        assert.ok(row!.icon, `resId ${resId} 没配 icon（飞行图标会是空的）`);
    }
    assert.equal(find(7)!.name, '银币');
    assert.equal(find(7)!.icon, '图标_铜币');
    assert.equal(find(9)!.name, '体力');
    assert.equal(find(9)!.icon, '图标_体力');
});

test('HUD 资源栏必须真的摆着这两格（改回 gold,gem 就会让体力图标无处可落）', () => {
    // 领地顶栏已收归公共件 HudTopBar.prefab（ArenaRoot 嵌套其实例），resKeys 的真源在这个公共件里。
    const prefab = JSON.parse(read(assetPath('ui/common/HudTopBar.prefab'))) as Array<Record<string, unknown>>;
    const resBar = prefab.find((item) => item && typeof item === 'object' && 'resKeys' in item);
    assert.ok(resBar && typeof resBar.resKeys === 'string', 'HudTopBar.prefab 里找不到 ResBar 组件的 resKeys');
    const list = String(resBar.resKeys).split(',').map((key) => key.trim());
    assert.deepEqual(list, ['gold', 'end'], 'HUD 两格 = 银币 + 体力（2026-10-26 用户口径）');
    for (const resId of TERRITORY_WALLET_RES_IDS) {
        assert.ok(
            list.includes(territoryWalletResKeyOf(resId)!),
            `钱包资源 ${resId} 的 key 不在 HUD 的 resKeys 里 —— 它的图标会飞到栏外`,
        );
    }
});
