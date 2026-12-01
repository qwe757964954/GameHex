import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetExists, assetPath } from './helpers/asset-paths';
import { loadViews } from './helpers/zcds-view-fixtures';

/**
 * 战场主城外观必须吃 `pvpCard` 主城行的 `buildIcon`（2026-11-30 第 73 批）。
 *
 * 反馈原话：「战斗中的基地 pvp卡配置了 建筑外观 buildIcon 字段配置了 base_main 图片，但是没生效」。
 *
 * 根因不是回归，是**从来没接过**：主城不是一张上阵的卡 ——
 *  ① `isHqCard` 把主城行从 `playerDeck / enemyDeck` 摘掉 ⇒ `ZCGame` 建
 *     `buildingFramesByCardId` 时扫不到它；
 *  ② 主城格的 `cardId` 恒为 `null`（`ZCSnapshotCodec`）⇒ 视图连「这张卡有没有专属外观」都不问。
 * 两条各自独立，任意一条都足以让 `buildIcon` 失效，最终永远落到通用 `hq-base`。
 *
 * 修法：编译期把主城行的 `buildIcon` 拍进 `rules.hqBuildIcon`，加载期按图名取一帧
 * （`prepared.hqFrame`），表现层在 `hq` 分支里优先用它。本文件锁三段：
 *  · 表 → 规则：`hqBuildIcon` 必须就是主城行的 `buildIcon`（不写死 `base_main`，改表自动跟随）；
 *  · 规则 → 帧：`zcBuildingArt` 的 `hq` 分支优先级（hqFrame → hq-base，卡牌专属仍最优先）；
 *  · 接线本身：三条不可能被单测跑到的赋值（加载器 / 组合层）用源码锚点钉住。
 */

/** 从 remoteRef 里取主城卡那一行的 `buildIcon`（真源口径，不写死文件名）。*/
function readHqBuildIcon(): string {
    const raw = JSON.parse(readFileSync('assets/remoteRef/pvpCard.json', 'utf8')) as {
        k: string[]; v: unknown[][];
    };
    const nameAt = raw.k.indexOf('name');
    const iconAt = raw.k.indexOf('buildIcon');
    assert.ok(nameAt >= 0 && iconAt >= 0, 'pvpCard 必须有 name / buildIcon 两列');
    const row = raw.v.find(values => values[nameAt] === '主城');
    assert.ok(row, 'pvpCard 必须有一行叫「主城」');
    const icon = row[iconAt];
    assert.equal(typeof icon, 'string', '主城行的 buildIcon 必须配成字符串');
    return icon as string;
}

function readSource(path: string): string {
    return readFileSync(path, 'utf8');
}

test('主城行的 buildIcon 必须有同名图片入库（配了却没图 ⇒ 加载器只能回退 hq-base）', () => {
    const icon = readHqBuildIcon();
    assert.ok(icon.length > 0, '主城行的 buildIcon 不该留空 —— 留空等于主动放弃专属外观');
    assert.ok(assetExists(`image/buildings/${icon}.png`),
        `image/buildings/${icon}.png 不存在：表里配了 ${icon}，加载器会 warn 并回退 hq-base`);
    // 兜底图也必须在，否则「没配 buildIcon」的局主城是空的。
    assert.ok(assetExists('image/buildings/hq-base.png'), '通用主城图 hq-base.png 必须存在');
    // 路径口径：表里存的是**图名**不是路径（`baseBuilding.baseBuildIcon` 才是带 `image/buildings/` 的路径，
    // 别把大世界那张表的写法搬进 pvpCard —— 带前缀时 `frames.get()` 永远查不到）。
    assert.ok(!icon.includes('/'), `pvpCard.buildIcon 只能是图名，不能带目录：${icon}`);
    assert.ok(!icon.endsWith('.png'), `pvpCard.buildIcon 不带扩展名：${icon}`);
});

test('zcBuildingArt 的 hq 分支：主城行 buildIcon 优先，缺省回退通用 hq-base', () => {
    const { load } = loadViews();
    const zcBuildingArt = load('./ZCGameViewUtil').zcBuildingArt as
        (art: unknown, cardId: string | null, building: string) => unknown;
    const HQ = { name: 'base_main' };
    const BASE = { name: 'hq-base' };
    const CARD = { name: 'barracks-金发老板' };
    const frames = new Map<string, unknown>([['hq-base', BASE]]);
    const art = (over: Record<string, unknown> = {}) => ({
        buildingFramesByCardId: new Map<string, unknown>(),
        buildingFrames: frames,
        ...over,
    });

    // ① 配了 buildIcon：主城画那一帧，不再画 hq-base
    assert.equal(zcBuildingArt(art({ hqFrame: HQ }), null, 'hq'), HQ);
    // ② 没配：`hqFrame` 是**可选**字段，undefined 与 null 都必须回退（视图测试的 art 桩就没有这个键）
    assert.equal(zcBuildingArt(art(), null, 'hq'), BASE, 'undefined 必须回退 hq-base');
    assert.equal(zcBuildingArt(art({ hqFrame: null }), null, 'hq'), BASE, 'null 必须回退 hq-base');
    // ③ 卡牌专属仍然压过主城那一支：以后主城真上了卡组也不会被抢走
    assert.equal(zcBuildingArt(art({ hqFrame: HQ, buildingFramesByCardId: new Map([['2002', CARD]]) }), '2002', 'hq'), CARD);
    // ④ 别的建筑类型不吃 hqFrame（金矿没有通用图，兵器营吃的还是 barracks-default）
    assert.equal(zcBuildingArt(art({ hqFrame: HQ }), null, 'mine'), null);
    assert.equal(zcBuildingArt(art({ hqFrame: HQ }), null, 'barracks'), null);
});

test('接线：主城行的 buildIcon 经规则 → 加载器 → 表现层，三处都不能断', () => {
    const compiler = readSource('assets/script/app/zcds/model/ZCPvpConfigCompiler.ts');
    assert.match(compiler, /hqBuildIcon:\s*hqCard\.buildIcon \?\? ''/,
        '编译期必须把主城行的 buildIcon 拍进 rules（与 hqMaxHp 同源）');

    const loader = readSource('assets/script/app/zcds/application/ZCGameLoader.ts');
    assert.match(loader, /hqFrame:\s*this\.resolveHqFrame\(terrain\.buildingFrames\)/,
        '加载期必须按图名取帧 —— 主城不在 buildingFramesByCardId 里，这一步是唯一来源');
    assert.match(loader, /getPvpRuntimeRules\(\)\.hqBuildIcon/,
        '图名真源是运行时规则，不许在加载器里另写一份默认值');

    const game = readSource('assets/script/app/zcds/ZCGame.ts');
    assert.match(game, /hqFrame:\s*prepared\.hqFrame/,
        'ZCGame 必须把这一帧递给表现层（presentationArt）');

    const artifact = readSource('assets/script/app/zcds/application/ZCBattleRuntimeContract.ts');
    assert.match(artifact, /readonly hqFrame\?: SpriteFrame \| null/,
        '表现层契约要留这一支');
});

test('现状锚点：主城格 cardId 仍为 null —— 这就是「为什么不走 buildingFramesByCardId」', () => {
    // 这条不是要求「必须为 null」，而是把「主城不是一张卡」这件事钉在代码上：
    // 哪天有人想靠 `hex.cardId` 让主城吃专属外观，必须先看见这里，而不是去改 zcBuildingArt 猜。
    const codec = readSource('assets/script/app/zcds/model/ZCSnapshotCodec.ts');
    assert.match(codec, /cardId: null,/,
        '主城格初始化时 cardId 为 null；改这条要同步检查 zcBuildingArt 的 hq 分支');
    // 主城行确实被摘出卡组（否则上面的 null 就是多余的，说明两条断点里少了一条）
    assert.match(readSource('assets/script/app/zcds/model/ZCPvpConfigCompiler.ts'),
        /const fallbackDeck = cards\.filter\(\(card\) => !isHqCard\(card\)\)/,
        '主城行不进卡组 —— buildingFramesByCardId 扫不到它的原因');
});
