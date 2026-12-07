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

test('ZCGameArtifactBanner 结构：7 节点、头像盘在根上不跟抬头、四色盘与四色底板同席位', () => {
    const objects = loadPrefab();
    const { load } = loadViews();
    const { ARTIFACT_BANNER_SLANT_DEGREES } = load('./ZCGameArtifactBannerView');
    assert.equal(objects[0].__type__, 'cc.Prefab');
    assert.equal(objects[0]._name, 'ZCGameArtifactBanner');
    const nodes = objects.map((item, index) => (item.__type__ === 'cc.Node' ? index : -1))
        .filter((index) => index >= 0);
    assert.equal(nodes.length, 7, '根 / Slant / Plate / Name / Portrait / Disc / Head —— 头像盘与头像各一个节点');
    assert.equal(objects[0].data.__id__, nodes[0], 'cc.Prefab.data 必须指向真根节点');

    const root = nodes[0];
    assert.equal(objects[root]._name, 'ZCGameArtifactBanner');
    assert.deepEqual(
        (objects[root]._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name),
        ['Slant', 'Portrait'],
    );
    const slant = nodeIndexByName(objects, 'Slant');
    assert.deepEqual(
        (objects[slant]._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name),
        ['Plate', 'Name'],
    );
    const portrait = nodeIndexByName(objects, 'Portrait');
    assert.equal(
        objects[portrait]._parent.__id__, root,
        '★头像盘挂在根上而不是 Slant：跟着抬头转会连头像一起歪，击杀横栏也是这么分的',
    );
    assert.deepEqual(
        (objects[portrait]._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name),
        ['Disc', 'Head'],
        'Disc 在 Head 之前 ⇒ 圆框在下、头像在上',
    );

    const LAYOUT: Record<string, { pos: [number, number]; size: [number, number] }> = {
        ZCGameArtifactBanner: { pos: [0, 0], size: [720, 70] },
        Slant: { pos: [0, 0], size: [720, 70] },
        Plate: { pos: [0, 0], size: [720, 70] },
        // 文字区让开头像：左起 218、右留 20 ⇒ 482 宽、中心 x = 99（与击杀横栏同一组常量）。
        Name: { pos: [99, 0], size: [482, 44] },
        // 盘心距屏幕左缘 160 ⇒ 局部 x = −360 + 160。
        Portrait: { pos: [-200, 0], size: [88, 88] },
        Disc: { pos: [0, 0], size: [88, 88] },
        Head: { pos: [0, 0], size: [74, 74] },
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
    expectRef('portraitNode', 'cc.Node');
    expectRef('discSprite', 'cc.Sprite');
    expectRef('headSprite', 'cc.Sprite');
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
    // 四色头像盘（zd_txk_01..04）按席位号走，与底板映射方向相反。
    assert.equal(frameUuid('discPlayer'), '5bdecc50-0c1b-4e44-b9b2-6ca5935a67fe@f9941', '我方盘 = zd_txk_01');
    assert.equal(frameUuid('discEnemy'), '972fe43f-1edf-460a-9b2e-9fb5019e1147@f9941', '2 号盘 = zd_txk_02');
    assert.equal(frameUuid('discEnemy2'), 'b19e4645-1f8b-4854-9a69-f766092fef6f@f9941', '3 号盘 = zd_txk_03');
    assert.equal(frameUuid('discEnemy3'), '3bc19b79-8270-48e8-a088-116d94979810@f9941', '4 号盘 = zd_txk_04');

    // 底板：CUSTOM + 不裁边（meta trimType=auto，CUSTOM 720 才满铺）。
    const plate = componentOf(objects, nodeIndexByName(objects, 'Plate'), 'cc.Sprite');
    assert.equal(plate._sizeMode, 0, 'Plate 必须 CUSTOM');
    assert.equal(plate._isTrimmedMode, false, 'Plate 不能裁边，否则左右各少 12px');
    assert.equal(plate._spriteFrame.__uuid__, 'd90770d4-6171-4365-8ac9-c82b9f3d4401@f9941');

    // 头像盘：CUSTOM 不裁边；Head 必须挂圆裁脚本，否则方形头像会盖住盘边。
    const disc = componentOf(objects, nodeIndexByName(objects, 'Disc'), 'cc.Sprite');
    assert.equal(disc._sizeMode, 0, 'Disc 尺寸由视图按席位改（88 / 77）');
    assert.equal(disc._isTrimmedMode, false);
    assert.equal(disc._spriteFrame.__uuid__, '5bdecc50-0c1b-4e44-b9b2-6ca5935a67fe@f9941', '默认盘 = zd_txk_01');
    const headIndex = nodeIndexByName(objects, 'Head');
    const head = componentOf(objects, headIndex, 'cc.Sprite');
    assert.equal(head._sizeMode, 0, 'Head 尺寸由视图按席位改（74 / 66）');
    assert.equal(head._spriteFrame, null, '头像帧运行时空着，由视图注入；写死一张会先闪别人的脸');
    const avatarTypes = (objects[headIndex]._components ?? [])
        .map((ref: { __id__: number }) => objects[ref.__id__]?.__type__ as string);
    const avatarCid = compressUuid(
        JSON.parse(readFileSync('assets/script/engine/CircleAvatar.ts.meta', 'utf8')).uuid as string,
    );
    assert.ok(avatarTypes.includes(avatarCid), `Head 缺 CircleAvatar（${avatarCid}）`);

    // 文字：白字 + 深藏青描边、居中、SHRINK 不换行。
    const label = componentOf(objects, nodeIndexByName(objects, 'Name'), 'cc.Label');
    assert.equal(label._isBold, true);
    assert.equal(label._overflow, 2, 'SHRINK：长昵称 / 长神器名缩字号，不换行');
    assert.equal(label._enableWrapText, false);
    assert.equal(label._horizontalAlign, 1, '居中（文字区已让开头像盘，区内居中）');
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
    assert.equal(fileIds.size, 21, '7 个节点 + 14 个组件各一个 fileId');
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

/** 按 prefab 形态塞好 14 个引用，供行为用例使用。*/
function buildView(view: Raw, FakeNode: new (name?: string) => Raw): Raw {
    const sprite = (): Raw => ({ enabled: true, spriteFrame: null, node: new FakeNode('s') });
    view.node = new FakeNode('ZCGameArtifactBanner');
    view.node.size = { width: 720, height: 70 };
    view.bannerOpacity = { opacity: 255 };
    view.slantNode = new FakeNode('Slant');
    view.slantNode.size = { width: 720, height: 70 };
    view.plateSprite = { enabled: true, spriteFrame: null, node: new FakeNode('Plate') };
    view.plateSprite.node.size = { width: 720, height: 70 };
    view.nameLabel = { string: '', node: new FakeNode('Name') };
    view.nameLabel.node.size = { width: 482, height: 44 };
    view.portraitNode = new FakeNode('Portrait');
    view.portraitNode.size = { width: 88, height: 88 };
    view.discSprite = sprite();
    view.headSprite = sprite();
    for (const suffix of ['Player', 'Enemy', 'Enemy2', 'Enemy3']) {
        view[`plate${suffix}`] = { name: `plate${suffix}` };
        view[`disc${suffix}`] = { name: `disc${suffix}` };
    }
    return view;
}

test('神器横栏：文案 / 四色底板与头像盘 / 玩家头像 / 滑入淡出 / 可重复触发', () => {
    const { load, FakeNode } = loadViews();
    const view = buildView(new (load('./ZCGameArtifactBannerView').ZCGameArtifactBannerView)(), FakeNode);
    const { artifactBannerTextOf, artifactBannerYOf } = load('./ZCGameArtifactBannerView');
    view.setLayout({ viewWidth: 720, viewHeight: 1280 });
    view.setOwnerNames(new Map([['enemy', { name: '茶味孤笛' }]]));
    view.setPortraitResolver((owner: string) => (owner === 'enemy' ? { name: 'headEnemy' } : null));
    const cast = {
        id: 3, owner: 'enemy', artifactName: '希瓦的守护', startedAt: 0, durationSeconds: 2.2,
    };

    assert.equal(artifactBannerTextOf('茶味孤笛', '希瓦的守护'), '茶味孤笛 使用了神器 【希瓦的守护】');
    // 神器名缺失也要给出可读文案，不留一对空括号。
    assert.equal(artifactBannerTextOf('茶味孤笛', ''), '茶味孤笛 使用了神器 【神器】');

    view.render(cast, 0);
    assert.equal(view.nameLabel.string, '茶味孤笛 使用了神器 【希瓦的守护】');
    // 底板按色相对齐、头像盘按 HUD 席位：2 号 = 红底 + zd_txk_02 + 他的头像。
    assert.equal(view.plateSprite.spriteFrame.name, 'plateEnemy', '2 号用红色底板');
    assert.equal(view.plateSprite.enabled, true);
    assert.equal(view.discSprite.spriteFrame.name, 'discEnemy', '2 号用红盘');
    assert.equal(view.headSprite.spriteFrame.name, 'headEnemy', '头像是这个席位自己的');
    assert.equal(view.headSprite.enabled, true);
    // 2 号盘尺寸档：盘 77 / 头像 66（我方 88 / 74），与击杀横栏同档。
    assert.equal(view.discSprite.node.getComponent().contentSize.width, 77);
    assert.equal(view.headSprite.node.getComponent().contentSize.width, 66);
    // 落位：比击杀横栏（0.23）往下让一格，两条同屏不互相压住；起点在屏外一整条。
    assert.equal(artifactBannerYOf(1280), 1280 * 0.2);
    assert.ok(Math.abs(view.node.position.y - 256) < 1e-6);
    assert.equal(view.node.position.x, -720, 'progress 0 必须在屏幕外');
    assert.equal(view.bannerOpacity.opacity, 0, 'progress 0 不能先闪一帧');
    assert.ok(view.plateSprite.node.getComponent().contentSize.width >= 720 * 1.15, '底板要盖满并越过两端');
    // 文字区让开头像：左起 218、右留 20 ⇒ 482 宽、中心 x = 99（与击杀横栏同一组常量）。
    assert.equal(view.nameLabel.node.getComponent().contentSize.width, 482);
    assert.equal(view.nameLabel.node.position.x, 99);
    assert.equal(view.portraitNode.position.x, -360 + 160, '盘心距屏幕左缘 160');
    assert.ok(Math.abs(view.portraitNode.scale.x - 0.55) < 1e-6, '头像从 0.55 弹入');

    // 滑入段结束（0.18 × 2.2 = 0.396s）：落位、全不透明。
    view.render(cast, 0.396);
    assert.ok(Math.abs(view.node.position.x) < 1e-4, '滑入结束应正好落位');
    assert.equal(view.bannerOpacity.opacity, 255);
    // 头像 0.22s 站定（与击杀横栏同曲线）。
    view.render(cast, 0.22);
    assert.equal(view.portraitNode.scale.x, 1);

    // 尾段淡出，走完进度 0 透明（节点由渲染层隐藏）。
    view.render(cast, 2.2 * 0.9);
    assert.ok(view.bannerOpacity.opacity > 0 && view.bannerOpacity.opacity < 255, '尾段应在淡出中');
    view.render(cast, 2.2);
    assert.equal(view.bannerOpacity.opacity, 0);

    // 重复触发：换席位 / 换神器 ⇒ 底板、头像盘、头像、文案全换，并从屏外重新滑入。
    const second = { ...cast, id: 4, owner: 'player', artifactName: '霜封冰刃', startedAt: 3 };
    view.render(second, 3);
    assert.equal(view.plateSprite.spriteFrame.name, 'platePlayer');
    assert.equal(view.discSprite.spriteFrame.name, 'discPlayer');
    assert.equal(view.headSprite.enabled, false, '我方头像还没到 ⇒ 只留圆盘，不留别人的脸');
    assert.equal(view.nameLabel.string, 'player 使用了神器 【霜封冰刃】', '没有席位名时退回 owner');
    assert.equal(view.node.position.x, -720, '第二次触发也要重新滑入');
    assert.equal(view.discSprite.node.getComponent().contentSize.width, 88, '我方盘 88 / 头像 74');

    // 头像晚到：作废内容键后同一帧补上（渲染世界靠 `refreshLegendCardArt` 触发）。
    view.setPortraitResolver((owner: string) => (owner === 'player' ? { name: 'headPlayer' } : null));
    view.render(second, 3.2);
    assert.equal(view.headSprite.spriteFrame.name, 'headPlayer');
    assert.equal(view.headSprite.enabled, true);

    // 层宽变化：横栏跟着满宽，盘心距左缘恒定 160，文字区宽度跟着变（中心恒 99）。
    view.setLayout({ viewWidth: 1000, viewHeight: 1600 });
    view.render(second, 3.5);
    assert.equal(view.node.getComponent().contentSize.width, 1000);
    assert.ok(Math.abs(view.node.position.y - 1600 * 0.2) < 1e-6);
    assert.ok(view.plateSprite.node.getComponent().contentSize.width >= 1000 * 1.15);
    assert.equal(view.nameLabel.node.getComponent().contentSize.width, 1000 - 218 - 20);
    assert.equal(view.nameLabel.node.position.x, 99);
    assert.equal(view.portraitNode.position.x, -1000 / 2 + 160);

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
                setPortraitResolver(resolver: unknown) { this.portraitResolver = resolver; },
                refreshPortrait() { this.portraitRefreshed = true; },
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
    // 头像解析器必须注入（与击杀横栏同一份 `legendPortraitFrames`），否则永远只有圆盘没有脸。
    assert.equal(typeof views[0].portraitResolver, 'function', '建节点时必须注入头像解析器');
    // 头像异步到货 ⇒ `refreshLegendCardArt` 要连带作废神器横栏的内容键。
    world.refreshLegendCardArt();
    assert.equal(views[0].portraitRefreshed, true, 'refreshLegendCardArt 必须刷神器横栏的头像');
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
