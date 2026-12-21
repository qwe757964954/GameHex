/**
 * 领地战斗地块城墙（2026-12-18，§268）：把战斗内 `wallSkin_0_*` 城墙美术复用到领地地图，
 * 只围「带战斗配置 id 的红色战斗地块」（巡逻据点 `battleId` / 关卡 / BOSS / 异步据点 `configId`），
 * 通过后（地块变绿）城墙消失；图层与战斗内同序（地皮之上，奖励图标 / 站点建筑之下）。
 *
 * 模型（纯函数）用真模块断言分组 / 摆放几何 / 拼角掩码；视图用共享沙盒里真 `TerritoryMapView`
 * 调 `syncBattleWalls` 断言懒建层、尺寸 /3、缓存复用与清空隐藏。源码守卫补 `paintHexes` 的
 * 「仅红格收集」与 `loadTerritoryBattleArt` 的接线。
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
    TERRITORY_BATTLE_WALL_ART_DENSITY,
    TERRITORY_BATTLE_WALL_PARTS,
    TERRITORY_BATTLE_WALL_SKIN,
    TERRITORY_BATTLE_WALL_VERTICES,
    territoryBattleWallGroupByCell,
    territoryBattleWallPlacements,
} from '../assets/script/app/territory/model/TerritoryBattleWall';
import { isTerritoryBattleSite, TERRITORY_SITE_TYPE, type TerritorySite } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { buildHexGridLayout } from '../assets/script/core/hex/HexGridLayout';
import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';

const MAP_VIEW_SRC = readFileSync('assets/script/app/territory/view/TerritoryMapView.ts', 'utf8');
const PAGE_ASSETS_SRC = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');

function site(partial: Partial<TerritorySite> & Pick<TerritorySite, 'id' | 'type' | 'cellId'>): TerritorySite {
    return {
        footprint: [partial.cellId],
        unlock: { requiredCells: [], combatPower: 0, silverCost: 0, exploreSeconds: 0, staminaCost: 0 },
        ...partial,
    };
}

test('★★城墙分组：战斗配置 id（关卡/BOSS/异步 configId、巡逻 battleId）收整片 footprint；资源/宝箱/无 id 不收', () => {
    const sites: TerritorySite[] = [
        site({ id: 'stage_1', type: TERRITORY_SITE_TYPE.Stage, cellId: 10, footprint: [10, 11, 12], configId: '10011' }),
        site({ id: 'stage_2', type: TERRITORY_SITE_TYPE.Stage, cellId: 20, configId: '10012' }),
        site({ id: 'boss_1', type: TERRITORY_SITE_TYPE.Boss, cellId: 30, configId: '10021' }),
        site({ id: 'async_1', type: TERRITORY_SITE_TYPE.AsyncPvp, cellId: 40, configId: '10031' }),
        site({ id: 'patrolChest_1', type: TERRITORY_SITE_TYPE.PatrolChest, cellId: 50, footprint: [50, 51], battleId: 1002 }),
        site({ id: 'fixed_1', type: TERRITORY_SITE_TYPE.FixedResource, cellId: 60, configId: '10001' }),
        site({ id: 'bonus_1', type: TERRITORY_SITE_TYPE.Bonus, cellId: 70, configId: '10001' }),
        site({ id: 'stage_bad', type: TERRITORY_SITE_TYPE.Stage, cellId: 80, configId: 'abc' }),
        site({ id: 'stage_empty', type: TERRITORY_SITE_TYPE.Stage, cellId: 90 }),
        site({ id: 'patrol_bad', type: TERRITORY_SITE_TYPE.PatrolChest, cellId: 95, battleId: 0 }),
    ];
    const groups = territoryBattleWallGroupByCell(sites);
    assert.equal(groups.get(10), 'battle:10011');
    assert.equal(groups.get(11), 'battle:10011', 'footprint 内的空格同片');
    assert.equal(groups.get(12), 'battle:10011');
    assert.equal(groups.get(20), 'battle:10012');
    assert.equal(groups.get(30), 'battle:10021');
    assert.equal(groups.get(40), 'battle:10031');
    assert.equal(groups.get(50), 'patrol:1002');
    assert.equal(groups.get(51), 'patrol:1002');
    for (const cell of [60, 70, 80, 90, 95]) {
        assert.equal(groups.has(cell), false, `格 ${cell} 不在带配置 id 的战斗片内 ⇒ 不围城墙`);
    }
    assert.equal(isTerritoryBattleSite({ type: TERRITORY_SITE_TYPE.Stage }), true);
    assert.equal(isTerritoryBattleSite({ type: TERRITORY_SITE_TYPE.PatrolChest }), false);
});

test('★★城墙几何与战斗同源：单格 6 边 + 6 拼角，顶点顶点表来自真实六边格顶面', () => {
    assert.equal(TERRITORY_BATTLE_WALL_ART_DENSITY, 3, '与战斗 ZCWallRenderer.WALL_ART_DENSITY 同一密度');
    assert.equal(TERRITORY_BATTLE_WALL_SKIN, 0);
    assert.equal(TERRITORY_BATTLE_WALL_VERTICES.length, 6);
    const layout = buildHexGridLayout(2, 3);
    const groupByCell = new Map<number, string>([[0, 'battle:1']]);
    const placements = territoryBattleWallPlacements({
        cells: [0], groupByCell, layout, rows: 2, columns: 3,
    });
    const edges = placements.filter(placement => placement.part.startsWith('edge_'));
    const joins = placements.filter(placement => placement.part.startsWith('join_'));
    assert.equal(edges.length, 6, '单格围一整圈 6 条边');
    assert.equal(joins.length, 6, '6 个顶点各一片拼角');
    assert.equal(edges.length + joins.length, placements.length);
    assert.equal(new Set(edges.map(edge => edge.part)).size, 3, '边片只用 edge_0/1/2 三向');
    for (const placement of placements) {
        assert.equal((TERRITORY_BATTLE_WALL_PARTS as readonly string[]).includes(placement.part), true,
            `部件名 ${placement.part} 必须在战斗 ZC_WALL_PARTS 同一份 17 片表内`);
    }
    assert.deepEqual(
        joins.map(join => join.part).sort(),
        ['join_10', 'join_17', 'join_20', 'join_34', 'join_40', 'join_5'],
        '单格六角拼角掩码 = 相邻两条边同点累加',
    );
    // 画家序与战斗 `buildZCWallPlacements` 一致：y 大的先画、x 小的先画。
    for (let index = 1; index < placements.length; index += 1) {
        const prev = placements[index - 1];
        const next = placements[index];
        assert.ok(prev.y > next.y || (prev.y === next.y && prev.x <= next.x),
            '摆放表必须按 y 降序、x 升序（稳定排序）');
    }
});

test('★★同片内边不砌；跨片公共边只画一条且顶点掩码合并为 T 形拼角', () => {
    const layout = buildHexGridLayout(2, 3);
    const rows = 2;
    const columns = 3;
    const sameGroup = territoryBattleWallPlacements({
        cells: [0, 1],
        groupByCell: new Map([[0, 'battle:1'], [1, 'battle:1']]),
        layout, rows, columns,
    });
    const sameEdges = sameGroup.filter(placement => placement.part.startsWith('edge_'));
    assert.equal(sameEdges.length, 10, '两格同片：12 条边减共享内边两侧 = 10');
    assert.equal(sameGroup.length - sameEdges.length, 10, '两格共 10 个外轮廓顶点（共享边的两个端点只算一处）');

    const crossGroup = territoryBattleWallPlacements({
        cells: [0, 1],
        groupByCell: new Map([[0, 'battle:1'], [1, 'battle:2']]),
        layout, rows, columns,
    });
    const crossEdges = crossGroup.filter(placement => placement.part.startsWith('edge_'));
    assert.equal(crossEdges.length, 11, '两片相邻：共享边两侧各生成一次，按部件+中点去重为 1 条');
    const keys = crossEdges.map(edge => `${edge.part}:${Math.round(edge.x * 100)}:${Math.round(edge.y * 100)}`);
    assert.equal(new Set(keys).size, keys.length, '公共边不能叠画两次');
    const joins = crossGroup.filter(placement => placement.part.startsWith('join_'));
    assert.equal(joins.length, 10, '跨片顶点合并（同一坐标只留一片拼角）');
    for (const placement of crossGroup) {
        assert.equal((TERRITORY_BATTLE_WALL_PARTS as readonly string[]).includes(placement.part), true,
            `跨片合并掩码 ${placement.part} 必须仍是有效拼角片`);
    }

    // 同片邻格尚未露出来（不在红色格集合里）⇒ 边界仍砌墙，不会出现缺口。
    const partial = territoryBattleWallPlacements({
        cells: [0],
        groupByCell: new Map([[0, 'battle:1'], [1, 'battle:1']]),
        layout, rows, columns,
    });
    assert.equal(partial.filter(placement => placement.part.startsWith('edge_')).length, 6,
        '邻格不在 cells 里（未揭示 / 未收集）时边界边不能省');
    assert.equal(territoryBattleWallPlacements({
        cells: [], groupByCell: new Map(), layout, rows, columns,
    }).length, 0);
    assert.equal(territoryBattleWallPlacements({
        cells: [0], groupByCell: new Map([[0, 'battle:1']]), layout: { points: new Map(), width: 0, height: 0, paintOrder: [] }, rows, columns,
    }).length, 0);
});

class FakeLayerNode {
    active = true;
    isValid = true;
    layer = 0;
    children: FakeLayerNode[] = [];
    parent: FakeLayerNode | null = null;
    position = { x: 0, y: 0, z: 0 };
    siblingIndex = 0;
    constructor(readonly name = '') { }
    getChildByName(name: string): FakeLayerNode | null {
        return this.children.find(child => child.name === name) ?? null;
    }
    getSiblingIndex(): number { return this.siblingIndex; }
    setSiblingIndex(index: number): void { this.siblingIndex = index; }
    setPosition(x: number, y: number, z = 0): void { this.position = { x, y, z }; }
}

interface BattleWallSpriteAccess {
    readonly node: {
        active: boolean;
        position: { x: number; y: number };
        parent: unknown;
        comps?: Map<unknown, { contentSize?: { width: number; height: number } }>;
    };
    readonly spriteFrame: unknown;
    readonly trim: boolean;
    readonly sizeMode: number;
}

function syncView(view: Record<string, any>, cells: readonly number[], frames: ReadonlyMap<string, unknown> | null): void {
    const layout = buildHexGridLayout(2, 3);
    view.syncBattleWalls({
        layout,
        art: { battleWallFrames: frames },
        map: { rows: 2, columns: 3 },
    }, cells);
}

test('★★视图：懒建 BattleWallLayer 插在 GridLayer 后、StationIcon 前；碎片帧尺寸 /3；清空 / 换帧隐藏复用', () => {
    const View = loadTerritoryMapViewClass();
    const view: Record<string, any> = new View();
    const mapLayer = new FakeLayerNode('MapLayer');
    mapLayer.children = [];
    // 真实 `setParent` 会 push 进 parent.children（沙盒 Node 桩语义）。
    (mapLayer as unknown as { children: unknown[] }).children = [];
    const grid = new FakeLayerNode('GridLayer');
    grid.parent = mapLayer;
    grid.position = { x: 0, y: 24, z: 0 };
    grid.siblingIndex = 0;
    const stationIcon = new FakeLayerNode('StationIconLayer');
    stationIcon.parent = mapLayer;
    stationIcon.siblingIndex = 1;
    view.gridLayer = grid;
    view.stationIconLayer = stationIcon;
    view.battleWallGroupByCell = new Map([[0, 'battle:1']]);
    view.battleWallSprites = [];
    view.battleWallLayer = null;
    view.battleWallLayout = null;
    view.battleWallCellsKey = '';
    view.battleWallFramesRef = null;
    const frames = new Map<string, { name: string; originalSize: { width: number; height: number } }>(
        TERRITORY_BATTLE_WALL_PARTS.map(part => [part, { name: part, originalSize: { width: 300, height: 150 } }]),
    );

    syncView(view, [0], frames);
    const layer = view.battleWallLayer as { name: string; siblingIndex: number; position: { x: number; y: number }; children: unknown[]; layer: number };
    assert.ok(layer, '有红战斗格且帧齐全 ⇒ 懒建城墙层');
    assert.equal(layer.name, 'BattleWallLayer');
    assert.equal(layer.siblingIndex, stationIcon.getSiblingIndex(), '插在 StationIconLayer 之前（地皮之上、站点建筑之下）');
    assert.equal(layer.position.x, 0);
    assert.equal(layer.position.y, grid.position.y, '对齐 GridLayer 的内容层留白偏移');
    assert.equal(layer.layer, grid.layer, '继承地皮层的渲染 layer');
    const sprites = view.battleWallSprites as BattleWallSpriteAccess[];
    assert.equal(sprites.length, 12, '单格 6 边 + 6 拼角');
    for (const sprite of sprites) {
        assert.equal(sprite.node.active, true);
        assert.equal(sprite.trim, false, '与战斗同口径：不裁透明边');
        assert.equal(sprite.sizeMode, 0, 'CUSTOM 尺寸');
        const size = [...(sprite.node.comps?.values() ?? [])].find(comp => comp.contentSize)?.contentSize;
        assert.equal(size?.width, 100, '原始宽 300 / 密度 3 = 100');
        assert.equal(size?.height, 50, '原始高 150 / 密度 3 = 50');
    }
    // 画家序：第 0 个碎片 siblingIndex 最小、依次递增（y 降序）。
    const siblings = sprites.map(sprite => (sprite.node as unknown as { siblingIndex: number }).siblingIndex);
    assert.deepEqual(siblings, siblings.map((_, index) => index));

    // 同一拍重复渲染：缓存命中不重建节点。
    const firstNodes = sprites.map(sprite => sprite.node);
    syncView(view, [0], frames);
    assert.equal(view.battleWallSprites.length, 12);
    view.battleWallSprites.forEach((sprite: BattleWallSpriteAccess, index: number) => {
        assert.equal(sprite.node, firstNodes[index], '未变状态不得重建 / 重写碎片');
    });

    // 通过（格子变绿）⇒ 不再收集，下一次同步隐藏全部碎片。
    syncView(view, [], frames);
    assert.equal(view.battleWallSprites.every((sprite: BattleWallSpriteAccess) => sprite.node.active === false), true,
        '通关后 cells 为空 ⇒ 城墙消失');
    // 缺帧表（加载失败）也隐藏。
    syncView(view, [0], frames);
    assert.equal(view.battleWallSprites.every((sprite: BattleWallSpriteAccess) => sprite.node.active), true);
    syncView(view, [0], null);
    assert.equal(view.battleWallSprites.every((sprite: BattleWallSpriteAccess) => sprite.node.active === false), true,
        '帧表缺失 ⇒ 不画墙（不阻断地图）');

    // 清缓存（换章）隐藏全部并复用同一层。
    syncView(view, [0], frames);
    view.clearBattleWalls();
    assert.equal(view.battleWallSprites.every((sprite: BattleWallSpriteAccess) => sprite.node.active === false), true);
    syncView(view, [0], frames);
    assert.equal(view.battleWallLayer, layer, '城墙层懒建一次，换章复用');
    assert.equal(mapLayer.children.filter(child => child.name === 'BattleWallLayer').length, 1);
});

test('★★源码守卫：paintHexes 未通过战斗格（红/前置灰）都收、通关变绿自然退出；换章清墙；战斗奖励层压在城墙之上', () => {
    const paintAt = MAP_VIEW_SRC.indexOf('private paintHexes(');
    const paintBlock = MAP_VIEW_SRC.slice(paintAt, MAP_VIEW_SRC.indexOf('\n    /**', paintAt + 10));
    assert.match(paintBlock, /if \(!passed && battleWallGroups\.has\(cellId\)\) battleWallCells\.push\(cellId\);/,
        '只按「未通过」收集：红格与前置卡灰的灰格都围城墙，属于带配置 id 的战斗片');
    const syncAt = MAP_VIEW_SRC.indexOf('this.syncBattleWalls(input, battleWallCells);', paintAt);
    assert.ok(syncAt > paintAt, 'paintHexes 末尾按本拍收集结果同步城墙');
    const greyAt = paintBlock.indexOf('const greyCell = ');
    const collectAt = paintBlock.indexOf('battleWallCells.push(cellId)');
    assert.ok(greyAt > 0 && collectAt > greyAt, '灰格判定先算完再收集红格');
    assert.match(MAP_VIEW_SRC, /resetChapterPresentation\(\)[\s\S]*?this\.clearBattleWalls\(\);/, '换章清墙');
    assert.match(MAP_VIEW_SRC, /new TerritoryStageRewardView\(this\.gridLayer\.parent, this\.battleWallLayer \?\? this\.gridLayer\)/,
        '奖励图标层以城墙层为锚 ⇒ 压在城市墙之上');
    assert.match(MAP_VIEW_SRC, /this\.ensureBattleWallLayer\(\);/, 'initialize 预建城墙层保证层级顺序与创建先后无关');

    // 资源接线：17 片城墙帧并入 loadTerritoryBattleArt，且清单与战斗 ZC_WALL_PARTS 同表 17 片。
    assert.match(PAGE_ASSETS_SRC, /loadTerritoryBattleWallFrames\(assets\),/, 'loadTerritoryBattleArt 必须加载城墙碎片帧');
    assert.match(PAGE_ASSETS_SRC, /battleWallFrames\s*/, '返回对象 / 解构必须带 battleWallFrames');
    assert.match(PAGE_ASSETS_SRC, /prefix = `walls\/skins\/wallSkin_\$\{TERRITORY_BATTLE_WALL_SKIN\}_`/, '复用战斗城墙美术目录');
    assert.equal(TERRITORY_BATTLE_WALL_PARTS.length, 17);
    for (const part of TERRITORY_BATTLE_WALL_PARTS) {
        const png = `assets/resources/image/buildings/walls/skins/wallSkin_${TERRITORY_BATTLE_WALL_SKIN}_${part}.png`;
        assert.equal(existsSync(png), true, `缺城墙碎片 ${png}`);
        assert.equal(existsSync(`${png}.meta`), true, `缺城墙碎片 meta ${png}.meta`);
    }
});
