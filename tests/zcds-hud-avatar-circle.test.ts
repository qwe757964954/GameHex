import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

/**
 * 需求（2026-12-07）：「战斗中的头像超出圆形框，没有适配好大小」。
 *
 * 根因不是尺寸口径（88/74、77/66 与击杀/神器/传说 banner 完全一致），而是
 * **HUD 玩家行与排行榜行的 `HeadIcon` 漏挂 `CircleAvatar`**：`zd_txk_*` 圆盘上直接铺了一张
 * 方形头像图，方框四角（半对角 = 边长/√2）必然探出圆盘半径 —— banner 那几个节点挂了，
 * 所以只有这两处穿帮。
 *
 * 这一组用例是纯资源结构守卫：头像要圆裁、圆裁参数与 banner 同源、头像外接圆不许大过圆盘。
 */
const ROOT = join(__dirname, '..');
const BATTLE_UI = join(ROOT, 'assets/bundles/battle/ui');
/** 已验收的参照（击杀 banner 的 Head：88 圆盘里嵌 74 圆头像）。 */
const REFERENCE = join(BATTLE_UI, 'ZCGameKillBanner.prefab');

interface PrefabDoc {
    readonly [key: string]: any;
}

function readPrefab(name: string): any[] {
    return JSON.parse(readFileSync(join(BATTLE_UI, name), 'utf8'));
}

/** 按节点名定位（`HeadFrame` 在每份 prefab 里唯一），避免写死根节点名。 */
function nodeNamed(doc: any[], name: string): any {
    const node = doc.find((obj) => obj.__type__ === 'cc.Node' && obj._name === name);
    assert.ok(node, `节点 ${name} 不存在`);
    return node;
}

function childOf(doc: any[], parentName: string, childName: string): any {
    for (const link of nodeNamed(doc, parentName)._children ?? []) {
        const child = doc[link.__id__];
        if (child?._name === childName) return child;
    }
    assert.fail(`${parentName}/${childName} 不存在`);
}

function componentsOf(doc: any[], node: any): any[] {
    return (node._components ?? []).map((link: any) => doc[link.__id__]);
}

function circleAvatarOf(doc: any[], node: any): any | null {
    return componentsOf(doc, node).find((comp) => comp && comp.cover !== undefined && comp.radius !== undefined) ?? null;
}

function sizeOf(doc: any[], node: any): { width: number; height: number } {
    const transform = componentsOf(doc, node).find((comp) => comp?.__type__ === 'cc.UITransform');
    assert.ok(transform, `节点 ${node._name} 缺 UITransform`);
    return transform._contentSize;
}

/** 方图铺在圆盘上时真正的越界半径：半对角线；圆裁后是外接圆半径（边长/2）。 */
const circumradius = (size: { width: number; height: number }): number => Math.max(size.width, size.height);

// ============================================================
// 一、两处穿帮点都必须圆裁
// ============================================================

for (const [prefabName, rowName] of [
    ['ZCGameHudPlayerRow.prefab', 'HUD 玩家行'],
    ['ZCGameRankRow.prefab', '排行榜行'],
] as const) {
    test(`${rowName}：HeadIcon 挂 CircleAvatar（否则方图四角溢出圆盘）`, () => {
        const doc = readPrefab(prefabName);
        const head = childOf(doc, 'HeadFrame', 'HeadIcon');
        const avatar = circleAvatarOf(doc, head);

        assert.ok(avatar, `${prefabName} 的 HeadFrame/HeadIcon 必须挂 CircleAvatar，否则头像按方图整块盖在圆盘上`);
        assert.equal(avatar._enabled, true, '组件要启用');
        assert.equal(avatar.cover, true, '必须 cover：方形头像按比例居中裁切，不能被拉成椭圆');
        assert.equal(avatar.radius, 0.5, 'radius=0.5 = 内切圆，与 banner 同值');
    });
}

test('圆裁参数与三个 banner 同源：改口径只改一处（参照击杀 banner）', () => {
    const reference = circleAvatarOf(readPrefab('ZCGameKillBanner.prefab'), childOf(readPrefab('ZCGameKillBanner.prefab'), 'Portrait', 'Head'));
    assert.ok(reference, '参照失效：击杀 banner 的 Head 没挂 CircleAvatar');

    for (const prefabName of [
        'ZCGameHudPlayerRow.prefab',
        'ZCGameRankRow.prefab',
        'ZCGameArtifactBanner.prefab',
        'ZCGameLegendBanner.prefab',
    ]) {
        const doc = readPrefab(prefabName);
        const head = doc.some((obj) => obj.__type__ === 'cc.Node' && obj._name === 'Portrait')
            ? childOf(doc, 'Portrait', 'Head')
            : childOf(doc, 'HeadFrame', 'HeadIcon');
        const avatar = circleAvatarOf(doc, head);
        assert.ok(avatar, `${prefabName} 缺 CircleAvatar`);
        assert.deepEqual(
            { radius: avatar.radius, feather: avatar.feather, cover: avatar.cover },
            { radius: reference.radius, feather: reference.feather, cover: reference.cover },
            `${prefabName} 的圆裁参数与 banner 不一致（同一条「圆形头像」口径不能两套值）`,
        );
    }
});

// ============================================================
// 二、尺寸：圆裁后头像圆不许大过圆盘
// ============================================================

for (const [prefabName, rowName, discSize, headSize] of [
    ['ZCGameHudPlayerRow.prefab', 'HUD 玩家行（我方 88/74）', 88, 74],
    ['ZCGameRankRow.prefab', '排行榜行（96/80）', 96, 80],
] as const) {
    test(`${rowName}：头像边长 ${headSize} ≤ 圆盘 ${discSize}，且与 banner 同比例`, () => {
        const doc = readPrefab(prefabName);
        const disc = sizeOf(doc, nodeNamed(doc, 'HeadFrame'));
        const head = sizeOf(doc, childOf(doc, 'HeadFrame', 'HeadIcon'));

        assert.equal(disc.width, discSize, '圆盘边长被改过就问一句：席位两档口径在 ZCGameHudPlayerRow 里');
        assert.equal(head.width, headSize, '头像边长与圆盘同档');
        assert.equal(head.width, head.height, '圆形遮罩要正方形，否则内切圆变成椭圆');

        // 圆裁后的可见范围就是边长本身：半对角（未圆裁时才是这个）已经不算了。
        assert.ok(circumradius(head) / 2 < discSize / 2, '头像圆必须落在圆盘内（留出描边）');
    });
}

test('未圆裁时确实会溢出：方形头像的半对角 > 圆盘半径（这就是穿帮的算术）', () => {
    const head = 74;
    const disc = 88;
    const halfDiagonal = head * Math.SQRT2 / 2;
    assert.ok(halfDiagonal > disc / 2, '方图半对角大于圆盘半径，四角必然探出圆环');
    assert.ok(head / 2 < disc / 2, '圆裁后（半径=边长/2）收回圆盘内 —— 只差「有没有 CircleAvatar」这一件事');
});

// ============================================================
// 三、圆裁依赖的 shader 必须在包里
// ============================================================

test('circle-avatar.effect 存在且真做圆形遮罩（缺了会静默退回方图）', () => {
    const effect = join(ROOT, 'assets/resources/shaders/circle-avatar.effect');
    assert.ok(existsSync(effect), 'CircleAvatar 加载不到 shader 时只 warn，画面退回方图 —— 资源必须在');
    const source = readFileSync(effect, 'utf8');
    assert.match(source, /float coverage = 1\.0 - smoothstep\(radius - feather, radius, distanceToCenter\);/, '圆形遮罩口径');
    assert.match(source, /result\.a \*= coverage;/, '遮罩乘到 alpha 上（不改颜色，压黑的顶点色才有效）');
});
