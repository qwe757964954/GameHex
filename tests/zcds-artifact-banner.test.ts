import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import { assetPath } from './helpers/asset-paths';
import { readSource } from './helpers/source-text';

/**
 * 神器发动横栏（2026-12-04）。
 *
 * 需求原文：「战斗中敌方玩家使用全屏特效的神器时不展示特效动画（只有玩家自己才展示特效，
 * 但是扣血是要展示的），使用玩家击杀野怪的横幅提示底板（做个新预制，全屏幕特效专用的 banner），
 * 每个玩家都使用对应自己颜色的底板，文案：玩家名称 使用了神器 【神器名】」。
 */

const PREFAB_PATH = assetPath('ui/ZCGameArtifactBanner.prefab');
const SCRIPT_META = 'assets/script/app/zcds/view/ZCGameArtifactBannerView.ts.meta';
const LAYER = 33554432;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Cocos uuid → 23 位压缩 cid（与 `tests/prefab-root-script.test.ts` 同一算法）。*/
function compressUuid(uuid: string): string {
    const s = String(uuid).replace(/-/g, '');
    assert.equal(s.length, 32, `不是合法 uuid: ${uuid}`);
    let out = s.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(s[i], 16);
        const b = parseInt(s[i + 1], 16);
        const c = parseInt(s[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

const VIEW_CID = compressUuid(JSON.parse(readFileSync(SCRIPT_META, 'utf8')).uuid as string);
const loadPrefab = (): Raw[] => JSON.parse(readFileSync(PREFAB_PATH, 'utf8')) as Raw[];

function nodeIndexByName(objects: Raw[], name: string): number {
    const index = objects.findIndex((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.ok(index >= 0, `prefab 里找不到节点 ${name}`);
    return index;
}

function componentOf(objects: Raw[], nodeIndex: number, type: string): Raw {
    const refs: Array<{ __id__: number }> = objects[nodeIndex]._components ?? [];
    const found = refs.map((ref) => objects[ref.__id__]).find((item) => item.__type__ === type);
    assert.ok(found, `${objects[nodeIndex]._name} 上没有 ${type}`);
    return found as Raw;
}

test('ZCGameArtifactBanner 结构：4 节点、底板与文字同处 Slant、无头像盘', () => {
    const objects = loadPrefab();
    const { load } = loadViews();
    const { ARTIFACT_BANNER_SLANT_DEGREES } = load('./ZCGameArtifactBannerView');
    assert.equal(objects[0].__type__, 'cc.Prefab');
    assert.equal(objects[0]._name, 'ZCGameArtifactBanner');
    const nodes = objects.map((item, index) => (item.__type__ === 'cc.Node' ? index : -1))
        .filter((index) => index >= 0);
    assert.equal(nodes.length, 4, '只需要 根 / Slant / Plate / Name —— 文案自带玩家名，不要头像盘');
    assert.equal(objects[0].data.__id__, nodes[0], 'cc.Prefab.data 必须指向真根节点');

    const root = nodes[0];
    assert.equal(objects[root]._name, 'ZCGameArtifactBanner');
    assert.deepEqual(
        (objects[root]._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name),
        ['Slant'],
    );
    const slant = nodeIndexByName(objects, 'Slant');
    assert.deepEqual(
        (objects[slant]._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name),
        ['Plate', 'Name'],
    );

    const LAYOUT: Record<string, { pos: [number, number]; size: [number, number] }> = {
        ZCGameArtifactBanner: { pos: [0, 0], size: [720, 70] },
        Slant: { pos: [0, 0], size: [720, 70] },
        Plate: { pos: [0, 0], size: [720, 70] },
        // 左右各留 28（没有头像）⇒ 664 宽、居中。
        Name: { pos: [0, 0], size: [664, 44] },
    };
    for (const [name, expected] of Object.entries(LAYOUT)) {
        const index = nodeIndexByName(objects, name);
        const transform = componentOf(objects, index, 'cc.UITransform');
        assert.equal(transform._contentSize.width, expected.size[0], `${name} 宽`);
        assert.equal(transform._contentSize.height, expected.size[1], `${name} 高`);
        assert.equal(objects[index]._lpos.x, expected.pos[0], `${name} x`);
        assert.equal(objects[index]._lpos.y, expected.pos[1], `${name} y`);
        assert.equal(objects[index]._layer, LAYER, `${name} layer 必须与 UI 2D 层一致`);
    }

    // 抬头角与击杀横栏一致（同一套底图美术）；只转 Slant，根节点不转。
    assert.equal(objects[slant]._euler.z, ARTIFACT_BANNER_SLANT_DEGREES, 'Slant 抬头角');
    assert.equal(ARTIFACT_BANNER_SLANT_DEGREES, 2.1);
    assert.equal(objects[root]._euler.z, 0, '根节点不能跟着转');

    // 根节点组件：UIOpacity + 视图脚本；缺脚本会被运行时补成引用全 null 的空壳。
    const rootTypes = (objects[root]._components ?? [])
        .map((ref: { __id__: number }) => objects[ref.__id__]?.__type__ as string);
    assert.ok(rootTypes.includes('cc.UIOpacity'), '根节点缺 UIOpacity');
    assert.ok(rootTypes.includes(VIEW_CID), `根节点缺视图脚本 ${VIEW_CID}`);
    assert.ok(!rootTypes.includes('cc.MissingScript'), '根节点出现 cc.MissingScript');

    const view = componentOf(objects, root, VIEW_CID);
    const expectRef = (field: string, type: string): void => {
        const target = objects[view[field]?.__id__ as number];
        assert.equal(target?.__type__, type, `${field} 应指向 ${type}`);
    };
    expectRef('bannerOpacity', 'cc.UIOpacity');
    expectRef('slantNode', 'cc.Node');
    expectRef('plateSprite', 'cc.Sprite');
    expectRef('nameLabel', 'cc.Label');
    const frameUuid = (field: string): string => {
        const uuid = (view[field]?.__uuid__ ?? '') as string;
        assert.match(uuid, /@f9941$/, `${field} 必须是 spriteFrame 子资源`);
        return uuid;
    };
    // 四色底板与击杀横栏逐字一致（同一批 `kill_banner_01..04`）。
    assert.equal(frameUuid('platePlayer'), 'd90770d4-6171-4365-8ac9-c82b9f3d4401@f9941', '我方 = kill_banner_02（蓝）');
    assert.equal(frameUuid('plateEnemy'), 'da9af101-bf43-42b2-9dde-19e0e823527c@f9941', '2 号 = kill_banner_01（红）');
    assert.equal(frameUuid('plateEnemy2'), 'd572796a-7768-4c81-930c-60f3017d91ad@f9941', '3 号 = kill_banner_04（黄）');
    assert.equal(frameUuid('plateEnemy3'), 'bb882519-9edf-4e1c-9068-b4af8753084e@f9941', '4 号 = kill_banner_03（紫）');

    // 底板：CUSTOM + 不裁边（meta trimType=auto，CUSTOM 720 才满铺）。
    const plate = componentOf(objects, nodeIndexByName(objects, 'Plate'), 'cc.Sprite');
    assert.equal(plate._sizeMode, 0, 'Plate 必须 CUSTOM');
    assert.equal(plate._isTrimmedMode, false, 'Plate 不能裁边，否则左右各少 12px');
    assert.equal(plate._spriteFrame.__uuid__, 'd90770d4-6171-4365-8ac9-c82b9f3d4401@f9941');

    // 文字：白字 + 深藏青描边、居中、SHRINK 不换行。
    const label = componentOf(objects, nodeIndexByName(objects, 'Name'), 'cc.Label');
    assert.equal(label._isBold, true);
    assert.equal(label._overflow, 2, 'SHRINK：长昵称 / 长神器名缩字号，不换行');
    assert.equal(label._enableWrapText, false);
    assert.equal(label._horizontalAlign, 1, '居中（没有头像盘，整条底板归文字）');
    assert.match(label._string, /使用了神器/, 'Name 必须带占位文案，否则 prefab 在编辑器里只剩空节点');
    assert.deepEqual([label._color.r, label._color.g, label._color.b, label._color.a], [255, 255, 255, 255]);
    assert.equal(label._enableOutline, true);
    assert.equal(label._outlineWidth, 3);
    assert.deepEqual(
        [label._outlineColor.r, label._outlineColor.g, label._outlineColor.b],
        [7, 22, 60],
        '描边色 #07163C（与击杀横栏同色）',
    );

    // 引用自检：所有 __id__ 在范围内、fileId 唯一且 22 位、父子链互相认得。
    for (const [index, item] of objects.entries()) {
        JSON.stringify(item, (key, value) => {
            if (key === '__id__' && (typeof value !== 'number' || value < 0 || value >= objects.length)) {
                throw new Error(`obj#${index} 的 __id__ 越界: ${value}`);
            }
            return value;
        });
    }
    const fileIds = new Set<string>();
    for (const item of objects) {
        const fileId = (item as { fileId?: string }).fileId;
        if (!fileId) continue;
        assert.equal(fileId.length, 22, `fileId 长度异常: ${fileId}`);
        assert.ok(!fileIds.has(fileId), `fileId 重复: ${fileId}`);
        fileIds.add(fileId);
    }
    assert.equal(fileIds.size, 12, '4 个节点 + 8 个组件各一个 fileId');
    for (const index of nodes) {
        const node = objects[index];
        const parent = node._parent?.__id__ as number | undefined;
        if (parent === undefined) continue;
        assert.ok(
            objects[parent]._children.some((ref: { __id__: number }) => ref.__id__ === index),
            `${node._name} 的父节点不认识它`,
        );
    }
});

/** 按 prefab 形态塞好 8 个引用，供行为用例使用。*/
function buildView(view: Raw, FakeNode: new (name?: string) => Raw): Raw {
    view.node = new FakeNode('ZCGameArtifactBanner');
    view.node.size = { width: 720, height: 70 };
    view.bannerOpacity = { opacity: 255 };
    view.slantNode = new FakeNode('Slant');
    view.slantNode.size = { width: 720, height: 70 };
    view.plateSprite = { enabled: true, spriteFrame: null, node: new FakeNode('Plate') };
    view.plateSprite.node.size = { width: 720, height: 70 };
    view.nameLabel = { string: '', node: new FakeNode('Name') };
    view.nameLabel.node.size = { width: 664, height: 44 };
    for (const suffix of ['Player', 'Enemy', 'Enemy2', 'Enemy3']) {
        view[`plate${suffix}`] = { name: `plate${suffix}` };
    }
    return view;
}

test('神器横栏：文案 / 四色底板 / 滑入淡出 / 可重复触发', () => {
    const { load, FakeNode } = loadViews();
    const view = buildView(new (load('./ZCGameArtifactBannerView').ZCGameArtifactBannerView)(), FakeNode);
    const { artifactBannerTextOf, artifactBannerYOf } = load('./ZCGameArtifactBannerView');
    view.setLayout({ viewWidth: 720, viewHeight: 1280 });
    view.setOwnerNames(new Map([['enemy', { name: '茶味孤笛' }]]));
    const cast = {
        id: 3, owner: 'enemy', artifactName: '希瓦的守护', startedAt: 0, durationSeconds: 2.2,
    };

    assert.equal(artifactBannerTextOf('茶味孤笛', '希瓦的守护'), '茶味孤笛 使用了神器 【希瓦的守护】');
    // 神器名缺失也要给出可读文案，不留一对空括号。
    assert.equal(artifactBannerTextOf('茶味孤笛', ''), '茶味孤笛 使用了神器 【神器】');

    view.render(cast, 0);
    assert.equal(view.nameLabel.string, '茶味孤笛 使用了神器 【希瓦的守护】');
    assert.equal(view.plateSprite.spriteFrame.name, 'plateEnemy', '2 号用红色底板');
    assert.equal(view.plateSprite.enabled, true);
    // 落位：比击杀横栏（0.23）往下让一格，两条同屏不互相压住；起点在屏外一整条。
    assert.equal(artifactBannerYOf(1280), 1280 * 0.2);
    assert.ok(Math.abs(view.node.position.y - 256) < 1e-6);
    assert.equal(view.node.position.x, -720, 'progress 0 必须在屏幕外');
    assert.equal(view.bannerOpacity.opacity, 0, 'progress 0 不能先闪一帧');
    assert.ok(view.plateSprite.node.getComponent().contentSize.width >= 720 * 1.15, '底板要盖满并越过两端');
    assert.equal(view.nameLabel.node.getComponent().contentSize.width, 720 - 56);
    assert.equal(view.nameLabel.node.position.x, 0, '文字居中');

    // 滑入段结束（0.18 × 2.2 = 0.396s）：落位、全不透明。
    view.render(cast, 0.396);
    assert.ok(Math.abs(view.node.position.x) < 1e-4, '滑入结束应正好落位');
    assert.equal(view.bannerOpacity.opacity, 255);

    // 尾段淡出，走完进度 0 透明（节点由渲染层隐藏）。
    view.render(cast, 2.2 * 0.9);
    assert.ok(view.bannerOpacity.opacity > 0 && view.bannerOpacity.opacity < 255, '尾段应在淡出中');
    view.render(cast, 2.2);
    assert.equal(view.bannerOpacity.opacity, 0);

    // 重复触发：换席位 / 换神器 ⇒ 底板与文案全换，并从屏外重新滑入。
    const second = { ...cast, id: 4, owner: 'player', artifactName: '霜封冰刃', startedAt: 3 };
    view.render(second, 3);
    assert.equal(view.plateSprite.spriteFrame.name, 'platePlayer');
    assert.equal(view.nameLabel.string, 'player 使用了神器 【霜封冰刃】', '没有席位名时退回 owner');
    assert.equal(view.node.position.x, -720, '第二次触发也要重新滑入');

    // 层宽变化：横栏跟着满宽，文字区跟着变宽，仍然居中。
    view.setLayout({ viewWidth: 1000, viewHeight: 1600 });
    view.render(second, 3.5);
    assert.equal(view.node.getComponent().contentSize.width, 1000);
    assert.ok(Math.abs(view.node.position.y - 1600 * 0.2) < 1e-6);
    assert.ok(view.plateSprite.node.getComponent().contentSize.width >= 1000 * 1.15);
    assert.equal(view.nameLabel.node.getComponent().contentSize.width, 1000 - 56);
    assert.equal(view.nameLabel.node.position.x, 0);

    // 名字晚到：作废内容键 ⇒ 同一帧把「席位兜底名」换成真名。
    view.setOwnerNames(new Map([['player', { name: '茶味孤笛' }]]));
    view.render(second, 3.6);
    assert.equal(view.nameLabel.string, '茶味孤笛 使用了神器 【霜封冰刃】');
});

test('渲染世界：只取最新一条，结束隐藏，prefab 缺失整条跳过', () => {
    const { load, FakeNode } = loadViews();
    const { ZCGameRenderWorld } = load('./ZCGameRenderWorld');
    const { ZCGameArtifactBannerView } = load('./ZCGameArtifactBannerView');
    const overlay = new FakeNode('ZCGameHUD');
    overlay.size = { width: 720, height: 1280 };
    (overlay as Raw).getComponent = () => ({ width: 720, height: 1280 });

    const views: Raw[] = [];
    const nodes: Raw[] = [];
    const prefab = {
        make: (): Raw => {
            const node = new FakeNode('ArtifactBanner');
            const view: Raw = {
                isValid: true,
                setOwnerNames(names: unknown) { this.ownerNames = names; },
                setLayout(placement: unknown) { this.layout = placement; },
                render(cast: unknown, now: number) { this.cast = cast; this.now = now; },
            };
            views.push(view);
            nodes.push(node);
            (node as Raw).components.set(ZCGameArtifactBannerView, view);
            return node;
        },
    };
    const castOf = (id: number, owner = 'enemy'): Raw => ({
        id, owner, artifactName: '希瓦的守护', startedAt: 0, durationSeconds: 2.2,
    });
    const model = (casts: Raw[]): Raw => ({
        artifactCasts: casts,
        cardReveals: [],
        snapshot: { elapsedSeconds: 0, status: 'playing', pendingSeconds: 0 },
    });

    const world = new ZCGameRenderWorld({ overlayLayer: overlay, artifactBannerPrefab: prefab });
    // 没有通报：不建节点。
    world.renderArtifactBanners(model([]));
    assert.equal(views.length, 0);
    assert.equal(overlay.children.length, 0);

    world.renderArtifactBanners(model([castOf(2), castOf(5, 'enemy2'), castOf(4)]));
    assert.equal(views.length, 1);
    assert.equal(overlay.children.length, 1);
    assert.equal(overlay.children[0].name, 'ArtifactBanner');
    assert.equal(overlay.children[0].getSiblingIndex(), 0, '挂全屏层末位');
    assert.equal(views[0].cast.id, 5, '同时多条取 id 最大的');
    assert.deepEqual(
        [views[0].layout.viewWidth, views[0].layout.viewHeight],
        [720, 1280],
        '落位上下文取全屏层 UITransform',
    );
    assert.equal(overlay.children[0].active, true);

    // 同一帧重复渲染：不重实例化。
    world.renderArtifactBanners(model([castOf(5, 'enemy2')]));
    assert.equal(views.length, 1);
    assert.equal(views[0].cast.id, 5);

    // 队列走完：节点留着但隐藏（下次发动省一次实例化）。
    world.renderArtifactBanners(model([]));
    assert.equal(overlay.children[0].active, false);
    assert.equal(views.length, 1);

    world.renderArtifactBanners(model([castOf(9, 'player')]));
    assert.equal(overlay.children[0].active, true);
    assert.equal(views[0].cast.id, 9);

    // 老快照 / 测试桩没有 `artifactCasts` 字段：整条跳过，不炸。
    world.renderArtifactBanners({ cardReveals: [], snapshot: { elapsedSeconds: 0 } } as never);
    assert.equal(overlay.children[0].active, false);

    // 缺 prefab：这一层整条跳过（伤害飘字照旧），不建节点也不报错。
    const overlay2 = new FakeNode('ZCGameHUD');
    const bareWorld = new ZCGameRenderWorld({ overlayLayer: overlay2 });
    bareWorld.renderArtifactBanners(model([castOf(11)]));
    assert.equal(overlay2.children.length, 0);

    // destroy：单例节点显式销毁，不泄漏到下一局。
    world.destroy();
    assert.equal(overlay.children.length, 0, 'destroy 后全屏层不能残留 ArtifactBanner');
    assert.equal(nodes[0].isValid, false);
});

test('接线：敌方不再播全屏水浪、横栏只给敌方，通报串到资源计划 / 加载器 / 渲染世界', () => {
    const controller = readSource('assets/script/app/zcds/application/ZCBattleRuntimeController.ts');
    // 敌方 AI 触发的那条水浪调用已删除；玩家自己那条照旧。
    assert.ok(!controller.includes('aiArtifactWaterStarted'), '敌方不许再走全屏水浪');
    assert.match(controller, /if \(result\.ok\) this\.view\.playArtifactWater\?\.\(\);/);

    const model = readSource('assets/script/app/zcds/model/ZCGameModel.ts');
    assert.ok(!model.includes('aiArtifactWaterStarted'), '一次性水浪标志位已删除');
    // 横栏只给敌方：玩家自己播全屏水浪，再弹一条横栏就是重复播报。
    assert.equal(model.match(/pushArtifactCast/g)?.length, 1, '全模型只允许敌方那一处入队');
    assert.match(model, /pushArtifactCast\(\{ now, owner, artifactName: artifact\.name \}\)/, '敌方发动要进通报');
    assert.ok(!/owner: ZCOwner\.Player[\s\S]{0,80}artifactName/.test(model), '玩家那一处已删除，不许回潮');
    // 伤害结算没被一起改掉：排放时刻照旧。
    assert.match(model, /state\.pendingAt\.push\(now \+ ZC_ARTIFACT_WATER_IMPACT_SECONDS\)/);

    const plan = readSource('assets/script/app/zcds/model/ZCGameResourcePlan.ts');
    assert.match(plan, /artifactBanner:\s*'ui\/ZCGameArtifactBanner'/);
    assert.match(plan, /ZC_BATTLE_SHELL_PATHS\.artifactBanner/, '公共外壳必须带上它（首屏批次 / 预热同一份清单）');

    const loader = readSource('assets/script/app/zcds/application/ZCGameLoader.ts');
    assert.match(loader, /'artifactBannerPrefab'/);
    assert.match(loader, /artifactBannerPrefab:\s*ZC_BATTLE_SHELL_PATHS\.artifactBanner/);
    assert.match(loader, /artifactBannerPrefab:\s*shellPrefabs\.artifactBannerPrefab/);

    const prepared = readSource('assets/script/app/zcds/application/ZCGamePreparedResources.ts');
    assert.match(prepared, /artifactBannerPrefab:\s*Prefab \| null/);

    const game = readSource('assets/script/app/zcds/ZCGame.ts');
    assert.match(game, /artifactBannerPrefab:\s*prepared\.artifactBannerPrefab/);

    const world = readSource('assets/script/app/zcds/view/ZCGameRenderWorld.ts');
    assert.match(world, /this\.renderArtifactBanners\(frame\)/);
    assert.match(world, /artifactBannerNode\.isValid\) this\.artifactBannerNode\.destroy\(\)/);
});
