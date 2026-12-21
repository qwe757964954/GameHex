/**
 * 关卡空格首通奖励展示（2026-12-18）。
 *
 * 需求：领地地图上**未通过的关卡空格**（关卡格中无 `buildingId` 的格）展示
 * `levelFirstPassReward.firstPassRewardShow` 的图标 + 按道具品质选色的光圈序列帧；
 * 关卡通过后展示消失并（复用随机格飞行链路）飞向角色 icon。
 *
 * 抽数规则（`tools/config/patches/fill_first_pass_reward_show.py`）：
 * `resId > 10000` 权重 50、`< 10000` 权重 10；档位 ≤100→1、101~250→2、>250→3。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
    parseTerritoryStageRewardShow,
    TERRITORY_STAGE_REWARD_LOCKED_ICON_OPACITY,
    TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON,
    territoryStageRewardAuraArtPath,
    territoryStageRewardCells,
    territoryStageRewardColorOf,
    territoryStageRewardColorOfQuality,
    territoryStageRewardIconArtPath,
    territoryStageRewardQualityOf,
} from '../assets/script/app/territory/model/TerritoryStageReward';
import { readTerritoryFirstPassRewardShows } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import * as hexGridLayout from '../assets/script/core/hex/HexGridLayout';
import * as territoryStageRewardModel from '../assets/script/app/territory/model/TerritoryStageReward';
import { loadTsModule } from './helpers/cc-sandbox';

const ROOT = path.resolve(import.meta.dirname, '..');
const FIRST_PASS_TABLE = path.join(ROOT, 'assets/remoteRef/levelFirstPassReward.json');
const CHAPTER_MAP = path.join(ROOT, 'assets/resources/config/territory-maps/chapter_01.json');

function readDenseRows(file: string): Record<string, unknown>[] {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { k?: string[]; v?: unknown[] } | unknown[];
    if (Array.isArray(raw)) return raw as Record<string, unknown>[];
    const keys = raw.k ?? [];
    const values = raw.v ?? [];
    return values.map((row) => Object.fromEntries(keys.map((key, index) => [key, (row as unknown[])[index]])));
}

test('首通奖励展示：图标名 → 品质 / 光圈颜色（绿1 蓝2 紫3 ≥4金）', () => {
    assert.equal(territoryStageRewardQualityOf('奖励_铜币_1档'), 3);
    assert.equal(territoryStageRewardQualityOf('奖励_钻石_3档'), 5);
    assert.equal(territoryStageRewardQualityOf('奖励_种族经验球_随机_2档'), 3);
    assert.equal(territoryStageRewardQualityOf('奖励_卡牌碎片_金色_1档'), 4);
    assert.equal(territoryStageRewardQualityOf(TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON), 3);
    assert.equal(territoryStageRewardQualityOf('未知图标'), 1);

    assert.equal(territoryStageRewardColorOfQuality(1), 'green');
    assert.equal(territoryStageRewardColorOfQuality(2), 'blue');
    assert.equal(territoryStageRewardColorOfQuality(3), 'purple');
    assert.equal(territoryStageRewardColorOfQuality(4), 'gold');
    assert.equal(territoryStageRewardColorOfQuality(5), 'gold');
    assert.equal(territoryStageRewardColorOf('奖励_钻石_2档'), 'gold');
    assert.equal(territoryStageRewardColorOf('奖励_铜币_2档'), 'purple');
});

test('首通奖励展示：图标资源路径与光圈序列帧路径', () => {
    assert.equal(territoryStageRewardIconArtPath('奖励_钻石_2档'), 'image/territory-stage-reward/奖励_钻石_2档');
    assert.equal(
        territoryStageRewardIconArtPath(TERRITORY_STAGE_REWARD_PURPLE_CHEST_ICON),
        'image/art/公用_图标_随机装备宝箱',
        '领地首通奖励的随机装备宝箱用新图；原 公用_图标_紫宝箱01 留给礼包 / 商店 UI 共用',
    );
    assert.equal(territoryStageRewardIconArtPath('奖励_不存在_1档'), null);
    assert.equal(territoryStageRewardAuraArtPath('purple', 0), 'image/territory-stage-reward/reward_aura_purple_00');
    assert.equal(territoryStageRewardAuraArtPath('gold', 23), 'image/territory-stage-reward/reward_aura_gold_23');
    assert.equal(territoryStageRewardAuraArtPath('green', 24), 'image/territory-stage-reward/reward_aura_green_00');
});

test('首通奖励展示：解析 firstPassRewardShow（数组 / JSON 字符串 / 脏值）', () => {
    assert.deepEqual(parseTerritoryStageRewardShow(['奖励_钻石_2档', ' 奖励_铜币_1档 ']), ['奖励_钻石_2档', '奖励_铜币_1档']);
    assert.deepEqual(parseTerritoryStageRewardShow('["奖励_钻石_2档","奖励_铜币_1档"]'), ['奖励_钻石_2档', '奖励_铜币_1档']);
    assert.deepEqual(parseTerritoryStageRewardShow('[]'), []);
    assert.deepEqual(parseTerritoryStageRewardShow('not json'), []);
    assert.deepEqual(parseTerritoryStageRewardShow(null), []);
    assert.deepEqual(parseTerritoryStageRewardShow([1, '', null, '奖励_铜币_1档']), ['奖励_铜币_1档']);
});

test('首通奖励展示：发布表配图标（表内 188 个，落地展示 188 格；1-1 清空不展示，10004 补 2 空格落 1 图标）', () => {
    const rows = readDenseRows(FIRST_PASS_TABLE);
    const shows = readTerritoryFirstPassRewardShows(rows);
    // 地图空格数：10001 仍 2 个空格，但 firstPassRewardShow 为 [] 不展示；10004 补齐 2 个空格。
    const expectedSlots: Record<number, number> = {
        10001: 2, 10002: 2, 10003: 2, 10004: 2, 10005: 6,
        10006: 4, 10007: 6, 10008: 6, 10009: 7, 10010: 10,
    };
    // 发布表 firstPassRewardShow 的图标数：10001 为 0，10004 有 1 个（2 个空格里按格号升序落第 1 格）。
    const expectedShows: Record<number, number> = {
        10001: 0, 10002: 2, 10003: 2, 10004: 1, 10005: 6,
        10006: 4, 10007: 6, 10008: 6, 10009: 7, 10010: 10,
    };
    for (let levelId = 10011; levelId <= 10070; levelId += 1) {
        // 2026-12-18：boss 关卡（每章第 5、10 关）至少占 5 格 ⇒ 1 承载 + 4 空格，展示 4 个图标；其余关卡仍为 2 个空格。
        expectedSlots[levelId] = levelId % 10 === 5 || levelId % 10 === 0 ? 4 : 2;
        expectedShows[levelId] = expectedSlots[levelId];
    }
    assert.equal(rows.length, 70);
    const spaces = new Map<number, number>();
    for (let chapter = 1; chapter <= 7; chapter++) {
        const map = JSON.parse(readFileSync(CHAPTER_MAP.replace('chapter_01', `chapter_0${chapter}`), 'utf8'));
        for (const site of map.sites) {
            if (!['stage', 'boss', 'asyncPvp'].includes(site.type) || site.buildingId?.trim()) continue;
            const id = Number(site.configId);
            spaces.set(id, (spaces.get(id) ?? 0) + 1);
        }
    }
    for (const [levelId, slots] of Object.entries(expectedSlots)) {
        assert.equal(spaces.get(Number(levelId)) ?? 0, slots, `关卡 ${levelId} 地图空格`);
        const icons = shows.get(Number(levelId));
        const want = expectedShows[Number(levelId)];
        if (want === 0) {
            assert.equal(icons, undefined, `level ${levelId} 不应有展示图标`);
            continue;
        }
        assert.ok(icons, `level ${levelId} 应有 firstPassRewardShow`);
        assert.equal(icons.length, want, `level ${levelId} 图标数`);
        for (const icon of icons) {
            const art = territoryStageRewardIconArtPath(icon);
            assert.ok(art, `图标 ${icon} 必须有对应美术路径`);
            assert.ok(existsSync(path.join(ROOT, 'assets/resources', art + '.png')), art);
        }
    }
    assert.equal(Object.values(expectedSlots).reduce((sum, slots) => sum + slots, 0), 191);
    assert.equal(Object.values(expectedShows).reduce((sum, count) => sum + count, 0), 188);
});

test('第二~七章关卡 10011~10070：非 boss 关 1 承载 + 2 空关卡格，boss 关 1 承载 + 4 空关卡格（共占 ≥5 格）', () => {
    for (let chapter = 2; chapter <= 7; chapter += 1) {
        const file = path.join(ROOT, `assets/resources/config/territory-maps/chapter_0${chapter}.json`);
        const map = JSON.parse(readFileSync(file, 'utf8')) as {
            sites: Array<{
                id: string; type: string; cellId: number; footprint: number[];
                configId?: string; buildingId?: string; unlock: { requiredCells: number[] };
            }>;
        };
        const base = 10001 + (chapter - 1) * 10;
        for (let levelId = base; levelId < base + 10; levelId += 1) {
            const members = map.sites.filter((site) =>
                (site.type === 'stage' || site.type === 'boss') && Number(site.configId) === levelId);
            const isBoss = members.some((site) => site.type === 'boss');
            const expectedEmpty = isBoss ? 4 : 2;
            assert.equal(members.length, 1 + expectedEmpty, `level ${levelId} 应为 1 承载 + ${expectedEmpty} 空关卡格`);
            assert.ok(members.length >= 5 || !isBoss, `boss 关卡 ${levelId} 至少占据 5 格`);
            const carriers = members.filter((site) => String(site.buildingId ?? '').trim());
            const empties = members.filter((site) => !String(site.buildingId ?? '').trim());
            assert.equal(carriers.length, 1, `level ${levelId} 只能有 1 个建筑承载格`);
            assert.equal(empties.length, expectedEmpty, `level ${levelId} 应有 ${expectedEmpty} 个空关卡格`);
            for (const site of empties) {
                assert.deepEqual(site.footprint, [site.cellId], `level ${levelId} 的空格应为单格站点`);
                assert.equal(site.type, carriers[0].type, `level ${levelId} 的空格类型应与主站点一致`);
                assert.deepEqual(site.unlock.requiredCells, carriers[0].unlock.requiredCells,
                    `level ${levelId} 的空格前置应与主站点一致`);
            }
        }
    }
});

test('首通奖励展示：按格号升序把图标分配到关卡空格（无 buildingId 的关卡站点）', () => {
    const map = JSON.parse(readFileSync(CHAPTER_MAP, 'utf8')) as {
        sites: Array<{ cellId: number; type: string; configId?: string; buildingId?: string }>;
    };
    const shows = readTerritoryFirstPassRewardShows(readDenseRows(FIRST_PASS_TABLE));
    const stageByCell = new Map<number, { levelId: number; firstPassRewardShow?: readonly string[] }>();
    for (const site of map.sites) {
        if (site.type !== 'stage' && site.type !== 'boss' && site.type !== 'asyncPvp') continue;
        const levelId = Number(site.configId);
        if (!Number.isFinite(levelId)) continue;
        const icons = shows.get(levelId);
        stageByCell.set(site.cellId, {
            levelId,
            ...(icons ? { firstPassRewardShow: icons } : {}),
        });
    }
    const cells = territoryStageRewardCells(map.sites, stageByCell);
    assert.equal(cells.length, 44);
    assert.equal(new Set(cells.map((cell) => cell.cellId)).size, 44, '每格最多展示 1 个奖励');
    for (const cell of cells) {
        assert.equal(territoryStageRewardColorOf(cell.icon), territoryStageRewardColorOfQuality(cell.quality));
    }
    // 1-1（10001）：firstPassRewardShow 为空，空格的奖励展示位不生成。
    const firstIds = map.sites
        .filter((site) => site.type === 'stage' && Number(site.configId) === 10001 && !(site.buildingId ?? '').trim())
        .map((site) => site.cellId)
        .sort((a, b) => a - b);
    assert.equal(firstIds.length, 2);
    assert.equal(shows.has(10001), false);
    assert.deepEqual(firstIds, [327, 347]);
    assert.deepEqual(shows.get(10004), ['公用_图标_紫宝箱01']);
    assert.deepEqual(cells.filter(cell => cell.levelId === 10004).map(cell => cell.cellId), [251]);
    assert.equal(cells.some(cell => cell.cellId === 273), false);
    assert.equal(cells.some((cell) => firstIds.includes(cell.cellId)), false);
    // 10002：空格按格号升序依次拿 show[0] / show[1]。
    const secondIds = map.sites
        .filter((site) => site.type === 'stage' && Number(site.configId) === 10002 && !(site.buildingId ?? '').trim())
        .map((site) => site.cellId)
        .sort((a, b) => a - b);
    const show = shows.get(10002)!;
    assert.equal(secondIds.length, 2);
    assert.deepEqual(
        secondIds.map((cellId) => cells.find((cell) => cell.cellId === cellId)?.icon),
        show,
    );
});

// ── 2026-12-18：未解锁关卡的首通奖励图标 50% 不透明度，光圈特效不变，激活后 100% ──

function createStageRewardViewSandbox() {
    class FakeTransform {
        width = 0;
        height = 0;
        contentSize = { width: 0, height: 0 };
        setContentSize(width: number, height: number) {
            this.width = width;
            this.height = height;
            this.contentSize = { width, height };
            return this;
        }
    }
    class FakeSprite {
        static SizeMode = { CUSTOM: 0 };
        static Type = { SIMPLE: 0 };
        spriteFrame: unknown = null;
        trim = true;
        sizeMode = 1;
        type = 0;
        node: FakeNode | null = null;
    }
    class FakeOpacity { opacity = 255; }
    class FakeNode {
        name: string;
        layer = 0;
        active = true;
        isValid = true;
        children: FakeNode[] = [];
        parent: FakeNode | null = null;
        position = { x: 0, y: 0, z: 0 };
        private transform: FakeTransform | null = null;
        private sprite: FakeSprite | null = null;
        private opacity: FakeOpacity | null = null;
        constructor(name = '') { this.name = name; }
        setParent(parent: FakeNode) {
            this.parent = parent;
            if (!parent.children.includes(this)) parent.children.push(this);
        }
        setPosition(x: number, y: number, z = 0) { this.position = { x, y, z }; }
        addComponent(Type: unknown): unknown {
            if (Type === FakeTransform) return (this.transform = new FakeTransform());
            if (Type === FakeSprite) {
                const sprite = new FakeSprite();
                sprite.node = this;
                return (this.sprite = sprite);
            }
            if (Type === FakeOpacity) return (this.opacity = new FakeOpacity());
            return {};
        }
        getComponent(Type: unknown): unknown {
            if (Type === FakeTransform) return this.transform;
            if (Type === FakeSprite) return this.sprite;
            if (Type === FakeOpacity) return this.opacity;
            return null;
        }
        insertChild(node: FakeNode, index: number) {
            this.children.splice(index, 0, node);
            node.parent = this;
        }
        addChild(node: FakeNode) {
            this.children.push(node);
            node.parent = this;
        }
        getSiblingIndex() { return 0; }
        destroy() { this.isValid = false; }
    }

    const loaded = loadTsModule<{
        TerritoryStageRewardView: new (parent: unknown, insertAfter: unknown) => {
            setArt(art: unknown): void;
            sync(
                cells: readonly unknown[],
                points: ReadonlyMap<number, { x: number; y: number }>,
                canShow: (cellId: number) => boolean,
                passed: (cellId: number) => boolean,
                locked: (cellId: number) => boolean,
            ): unknown[];
        };
    }>('assets/script/app/territory/view/TerritoryStageRewardView.ts', {
        modules: {
            cc: {
                Node: FakeNode,
                Sprite: FakeSprite,
                UIOpacity: FakeOpacity,
                UITransform: FakeTransform,
            },
            '/HexGridLayout': hexGridLayout,
            '/TerritoryStageReward': territoryStageRewardModel,
        },
    });
    assert.deepEqual(loaded.unresolved, [], '桩表必须完整（漏桩＝测空气）');
    const parent = new FakeNode('MapLayer');
    parent.layer = 3;
    const gridLayer = new FakeNode('GridLayer');
    gridLayer.layer = 3;
    parent.addChild(gridLayer);
    const view = new loaded.exports.TerritoryStageRewardView(parent, gridLayer);
    const auraFrame = { kind: 'aura' } as unknown;
    const iconFrame = { kind: 'icon' } as unknown;
    view.setArt({
        auras: { green: [], blue: [], purple: [auraFrame], gold: [] },
        icons: new Map<string, unknown>([['奖励_铜币_1档', iconFrame]]),
    });
    const recordOf = (cellId: number) => {
        const layer = parent.children.find((node) => node.name === 'StageRewardLayer');
        const root = layer?.children.find((node) => node.name === `StageReward_${cellId}`);
        const aura = root?.children.find((node) => node.name === 'Aura');
        const icon = root?.children.find((node) => node.name === 'Icon');
        return { root, aura, icon };
    };
    const syncWithLocked = (locked: boolean) => view.sync(
        [{ cellId: 11, levelId: 10001, icon: '奖励_铜币_1档', quality: 3 }],
        new Map([[11, { x: 0, y: 0 }]]),
        () => true,
        () => false,
        () => locked,
    );
    return { view, parent, recordOf, auraFrame, iconFrame, syncWithLocked, FakeOpacity, FakeSprite };
}

test('首通奖励展示：未解锁关卡图标 50% 不透明度，光圈不变；激活后回到 100%', () => {
    assert.equal(TERRITORY_STAGE_REWARD_LOCKED_ICON_OPACITY, 128, '50% ⇒ UIOpacity 128');
    const sandbox = createStageRewardViewSandbox();
    const { view, recordOf, auraFrame, iconFrame, syncWithLocked, FakeOpacity, FakeSprite } = sandbox;
    const opacityOf = (node: any) => node.getComponent(FakeOpacity)?.opacity ?? null;
    const frameOf = (node: any) => node.getComponent(FakeSprite)?.spriteFrame ?? null;

    // 未解锁：图标 128，光圈层保持 255（不挂/不压不透明度）。
    view.sync(
        [{ cellId: 11, levelId: 10001, icon: '奖励_铜币_1档', quality: 3 }],
        new Map([[11, { x: 0, y: 0 }]]),
        () => true,
        () => false,
        () => true,
    );
    const locked = recordOf(11);
    assert.ok(locked.root && locked.aura && locked.icon, '展示节点应已创建');
    assert.equal(opacityOf(locked.icon), 128, '未解锁 ⇒ 图标 50%');
    assert.equal(opacityOf(locked.aura), null, '光圈层不压不透明度（透明度不变）');
    assert.equal(opacityOf(locked.root), null, '根节点不压不透明度（避免连带压暗光圈）');
    assert.equal(frameOf(locked.icon), iconFrame);
    assert.equal(frameOf(locked.aura), auraFrame);

    // 激活：同一节点改回 255，不重建。
    syncWithLocked(false);
    const unlocked = recordOf(11);
    assert.equal(opacityOf(unlocked.icon), 255, '激活后 ⇒ 图标 100%');
    assert.equal(unlocked.root, locked.root, '同格复用节点');

    // 幂等：再同步一次仍保持 100%；回退到未解锁再压回 50%。
    syncWithLocked(false);
    assert.equal(opacityOf(recordOf(11).icon), 255);
    syncWithLocked(true);
    assert.equal(opacityOf(recordOf(11).icon), 128);
});

test('首通奖励展示：TerritoryMapView 以「未解锁 / 未激活」作为 50% 判据并传入视图', () => {
    const source = stripTsComments(readFileSync(
        'assets/script/app/territory/view/TerritoryMapView.ts', 'utf8'));
    assert.match(source, /\(cellId\) => !this\.isCellOpened\(cellId, input\)/,
        '未解锁判定必须与「已解锁/可激活」同源（isCellOpened）');
    assert.match(source, /view\.sync\(\s*rewards,[\s\S]{0,500}\(cellId\) => !this\.isCellOpened\(cellId, input\)/,
        '锁定判据要作为第 5 个参数传给 StageRewardView.sync');
});

function stripTsComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
}
