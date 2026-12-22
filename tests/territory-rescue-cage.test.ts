/**
 * 267 格女主笼子（2026-12-21）：
 * 「女主角在 267 格子上时，展示被笼子关着的效果，笼子在女主角的上层，
 *  笼子的图片中心点和地块中心点对齐，可以比地块中心点略高一点」。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { loadTerritoryMapViewClass } from './helpers/territory-map-view-sandbox';

const ROOT = path.resolve(import.meta.dirname, '..');
const PNG = path.join(ROOT, 'assets/resources/image/territory/rescue_cage.png');
const META = PNG + '.meta';
const MAP_VIEW_SRC = readFileSync(path.join(ROOT, 'assets/script/app/territory/view/TerritoryMapView.ts'), 'utf8');
const MAP_ART_SRC = readFileSync(path.join(ROOT, 'assets/script/app/territory/view/TerritoryMapArt.ts'), 'utf8');
const PAGE_ASSETS_SRC = readFileSync(path.join(ROOT, 'assets/script/app/territory/application/TerritoryPageAssets.ts'), 'utf8');

test('笼子素材：120×120 PNG + 不裁边的 sprite-frame meta，走 resources 的 image/territory 路径', () => {
    assert.equal(existsSync(PNG), true, '笼子图必须存在');
    assert.equal(existsSync(META), true, '笼子图 meta 必须存在');
    const png = readFileSync(PNG);
    assert.equal(png.readUInt32BE(16), 120, '宽 120');
    assert.equal(png.readUInt32BE(20), 120, '高 120');
    const meta = JSON.parse(readFileSync(META, 'utf8')) as {
        uuid: string;
        userData: { redirect: string };
        subMetas: Record<string, { importer: string; name: string; userData: Record<string, unknown> }>;
    };
    const frame = meta.subMetas.f9941;
    assert.ok(frame, '缺 spriteFrame 子资源');
    assert.equal(frame.importer, 'sprite-frame');
    assert.equal(frame.name, 'spriteFrame');
    assert.equal(frame.userData.width, 120);
    assert.equal(frame.userData.height, 120);
    assert.equal(frame.userData.rawWidth, 120);
    assert.equal(frame.userData.rawHeight, 120);
    assert.equal(frame.userData.trimType, 'none', '不裁透明边：图片中心 = 120×120 画布中心 = 格心');
    assert.equal(frame.userData.trimX, 0);
    assert.equal(frame.userData.trimY, 0);
    assert.equal(frame.userData.offsetX, 0);
    assert.equal(frame.userData.offsetY, 0);
    assert.equal(frame.userData.pivotX, 0.5);
    assert.equal(frame.userData.pivotY, 0.5);
    assert.equal(meta.subMetas['6c48a'].userData.imageUuidOrDatabaseUri, meta.uuid);
    assert.equal(frame.userData.imageUuidOrDatabaseUri, meta.uuid + '@6c48a');
    assert.equal(meta.userData.redirect, meta.uuid + '@6c48a');

    assert.match(PAGE_ASSETS_SRC, /const TERRITORY_RESCUE_CAGE_ART = 'rescue_cage';/);
    assert.match(PAGE_ASSETS_SRC,
        /loadFrame\(assets, spriteFramePath\(TERRITORY_ART_ROOT, TERRITORY_RESCUE_CAGE_ART\)\),/,
        '笼子图要并入 loadTerritoryBattleArt 的 Promise.all');
    assert.match(PAGE_ASSETS_SRC, /rescueCageFrame\s*\}\s*;/, '返回的美术包要带 rescueCageFrame');
    assert.match(MAP_ART_SRC, /readonly rescueCageFrame\?: SpriteFrame \| null;/, 'TerritoryMapArt 要声明 rescueCageFrame');
});

test('落点与层级常量：267 格、120 原图、中心比格心略高', () => {
    assert.match(MAP_VIEW_SRC, /export const TERRITORY_RESCUE_CAGE_CELL_ID = 267;/);
    assert.match(MAP_VIEW_SRC, /export const TERRITORY_RESCUE_CAGE_SIZE = 120;/);
    assert.match(MAP_VIEW_SRC, /export const TERRITORY_RESCUE_CAGE_SCALE = 0\.75;/, '缩到 75%');
    assert.match(MAP_VIEW_SRC, /export const TERRITORY_RESCUE_CAGE_LIFT = 21;/, '抬高 6 → 21（同步上移 15px）');
    const startClear = MAP_VIEW_SRC.indexOf('} else this.startModelView?.clear();');
    const cageSync = MAP_VIEW_SRC.indexOf('this.syncRescueCage(input);');
    assert.ok(startClear > 0 && cageSync > startClear, '笼子 sync 必须排在全部角色模型 sync 之后');
    assert.match(MAP_VIEW_SRC, /node\.setSiblingIndex\(this\.stationIconLayer\.children\.length - 1\);/,
        '每次同步都要把笼子挪回末尾（女主模型 sync 会把自己挪到末尾）');
    assert.equal((MAP_VIEW_SRC.match(/this\.clearRescueCage\(\);/g) ?? []).length, 2,
        'onDestroy 与换章 resetChapterPresentation 都要清掉笼子节点');
    assert.match(MAP_VIEW_SRC, /const cageTop = this\.rescueCageTopFor\(cellId\);/,
        '气泡避让要算上笼顶');
    assert.match(MAP_VIEW_SRC, /node\.setPosition\(point\.x, point\.y \+ HEX_GRID_CONTENT_LIFT \+ TERRITORY_RESCUE_CAGE_LIFT, 0\);/,
        '图心基准是格心（格根 + HEX_GRID_CONTENT_LIFT），再略抬高');
    assert.match(MAP_VIEW_SRC,
        /return HEX_GRID_CONTENT_LIFT \+ TERRITORY_RESCUE_CAGE_LIFT \+ \(TERRITORY_RESCUE_CAGE_SIZE \* TERRITORY_RESCUE_CAGE_SCALE\) \/ 2;/,
        '笼顶同样按格心口径 + 抬高 + 展示半高');
});

test('视图行为：女主在 267 建笼并压在她后面；换人 / 缺帧 / 缺格隐藏；复用节点并跟帧', () => {
    const View = loadTerritoryMapViewClass();
    const view: Record<string, any> = new View();
    const parent: { name: string; layer: number; isValid: boolean; children: any[] } = {
        name: 'StationIconLayer', layer: 3, isValid: true, children: [],
    };
    const hero: any = { name: 'Hero', active: true, isValid: true };
    parent.children.push(hero);
    view.stationIconLayer = parent;
    view.rescueCageNode = null;
    view.rescueCageSprite = null;

    const frame = { uuid: 'cage-frame' };
    const nextFrame = { uuid: 'cage-frame-2' };
    const layout = { points: new Map([[267, { x: 128, y: -256 }]]) };
    const input = (overrides: Record<string, unknown>) => ({
        layout,
        art: { rescueCageFrame: frame },
        bonusCards: [],
        rescueHeroes: [],
        ...overrides,
    });

    view.syncRescueCage(input({ bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(parent.children.length, 2, '女主节点之后追加一个笼子节点');
    const cage = parent.children[1];
    assert.equal(cage.name, 'TerritoryRescueCage');
    assert.equal(cage.active, true);
    assert.equal(cage.position.x, 128, '图心与地块中心 x 对齐');
    assert.equal(cage.position.y, -256 + 12.5 + 21, '图心对齐格心（格根 + 12.5）后再略高 21px（6 + 上移 15）');
    assert.equal(cage.siblingIndex, parent.children.length - 1, '笼子在女主上层（末尾）');
    let transform: any = null;
    let sprite: any = null;
    for (const comp of (cage as { comps?: Map<unknown, any> }).comps?.values() ?? []) {
        if (comp?.contentSize) transform = comp;
        if (comp && 'trim' in comp) sprite = comp;
    }
    assert.equal(transform?.contentSize?.width, 90, '按 120 原图的 75%（90×90）展示');
    assert.equal(transform?.contentSize?.height, 90);
    assert.equal(sprite?.trim, false, '不裁透明边');
    assert.equal(sprite?.sizeMode, 0, 'CUSTOM');
    assert.equal(sprite?.type, 0, 'SIMPLE');
    assert.equal(sprite?.spriteFrame, frame);
    assert.equal(view.rescueCageTopFor(267), 12.5 + 21 + 45, '笼顶 = 格心 12.5 + 抬高 21 + 半高 45（缩 75% 后 78.5 不变）');
    assert.equal(view.rescueCageTopFor(266), null, '只抬 267 这一格的气泡');

    // 同一帧再次同步：复用节点，不重复创建。
    view.syncRescueCage(input({ bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(parent.children.length, 2, '节点复用');
    // 女主模型 sync 把自己挪到笼子后面之后，这里要再把笼子挪回末尾。
    parent.children = [cage, hero];
    cage.siblingIndex = 0;
    view.syncRescueCage(input({ bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(cage.siblingIndex, 1, '重新压回女主上层');

    // 换帧只换 spriteFrame。
    view.syncRescueCage(input({ art: { rescueCageFrame: nextFrame }, bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(sprite?.spriteFrame, nextFrame);

    // 女主不在 267 / 缺帧 / 缺格 ⇒ 隐藏（节点保留复用）。
    view.syncRescueCage(input({ bonusCards: [{ cellId: 249, cardId: 68011 }] }));
    assert.equal(cage.active, false, '女主不在 267 不画笼子');
    assert.equal(view.rescueCageTopFor(267), null, '笼子隐藏时气泡不抬');
    view.syncRescueCage(input({ bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(cage.active, true, '回到 267 重新显示');
    view.syncRescueCage(input({ art: { rescueCageFrame: null }, bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(cage.active, false, '缺帧不画笼子');
    view.syncRescueCage(input({ layout: { points: new Map() }, bonusCards: [{ cellId: 267, cardId: 1001 }] }));
    assert.equal(cage.active, false, '缺格点不画笼子');

    // 救援主角站在 267 也算女主在 267。
    view.syncRescueCage(input({ rescueHeroes: [{ cellId: 267, cardId: 1001, rescueCellId: 247 }] }));
    assert.equal(cage.active, true);

    view.clearRescueCage();
    assert.equal(cage.destroyed, 1, '清理时销毁节点');
    assert.equal(view.rescueCageNode, null);
    assert.equal(view.rescueCageSprite, null);
});
