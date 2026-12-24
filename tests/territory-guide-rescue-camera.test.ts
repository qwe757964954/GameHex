import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    buildTerritoryMapLayout,
    territoryMapContentShiftY,
    territoryMapContentSize,
    territoryMapOffsetForCell,
    territoryMapOffsetForCellAt,
} from '../assets/script/app/territory/model/TerritoryMapLayout';
import { territoryLevelAnchorCell } from '../assets/script/app/territory/model/TerritoryHomeFocus';
import { configureTerritoryMap } from '../assets/script/app/territory/model/TerritoryMapConfig';
import { assetPath } from './helpers/asset-paths';

/**
 * 卡牌升级（5-3）结束回领地接 6-1「前往救援」：
 * 相机把关卡 1-1 的承载格摆到「水平居中、纵向与左下角任务入口同高」的位置，
 * 让 1-1 上方的救援宝箱落在屏幕中上部，不被顶部 HUD 压住。
 */
const readMap = () => configureTerritoryMap(JSON.parse(readFileSync(
    assetPath('config/territory-maps/chapter_01.json'), 'utf8')));

test('1-1（10001）承载格取同关带建筑的主格 328，不取空格 327/347', () => {
    const map = readMap();
    const sites = map.sites as Array<{ cellId: number; type: string; configId?: string; buildingId?: string }>;
    const stageByCell = new Map<number, { stage: number; levelId: number; chapterId: number; isBoss: boolean }>();
    for (const cellId of [327, 328, 347, 247, 267]) {
        if (sites.some((site) => site.cellId === cellId && site.type === 'stage')) {
            stageByCell.set(cellId, { stage: 1, levelId: 10001, chapterId: 1, isBoss: false });
        }
    }
    assert.equal(territoryLevelAnchorCell(sites as never, stageByCell as never, 10001), 328);
    assert.equal(territoryLevelAnchorCell(undefined, stageByCell as never, 10001), null);
    assert.equal(territoryLevelAnchorCell(sites as never, stageByCell as never, 99999), null);
});

test('指定格摆到目标局部坐标：1-1 水平居中、纵向等于任务入口高度；夹紧口径与旧入口一致', () => {
    const layout = buildTerritoryMapLayout(readMap());
    const viewport = { width: 720, height: 1396 };
    const options = { paddingBottom: 352, paddingTop: 400, zoom: 1 };
    const target = { x: 0, y: -346 }; // 任务入口中心相对视口中心（向上为正）
    const cellId = 328;
    const point = layout.points.get(cellId)!;
    const offset = territoryMapOffsetForCellAt(layout, cellId, viewport, target, options);

    // 反算该格在视口中的位置（同 territory-map-bottom-inset 的坐标口径）。
    const content = territoryMapContentSize(layout, options.paddingBottom, options.paddingTop);
    const centerX = -content.width / 2 + viewport.width / 2 + offset.x;
    const centerY = content.height / 2 - territoryMapContentShiftY(options.paddingBottom, options.paddingTop)
        - viewport.height / 2 - offset.y;
    assert.ok(Math.abs(point.x - centerX) < 1e-6, `1-1 必须水平居中，偏 ${point.x - centerX}`);
    assert.ok(Math.abs(point.y - centerY - target.y) < 1e-6, `1-1 纵向应与任务入口同高，实际 ${point.y - centerY}`);
    assert.ok(offset.x >= 0 && offset.y >= 0
        && offset.x <= content.width - viewport.width
        && offset.y <= content.height - viewport.height);

    // 新入口退化成旧行为：target = (0, lift) 与 territoryMapOffsetForCell 完全一致。
    for (const lift of [0, 100, -120]) {
        assert.deepEqual(
            territoryMapOffsetForCellAt(layout, cellId, viewport, { x: 0, y: lift }, options),
            territoryMapOffsetForCell(layout, cellId, viewport, { ...options, lift }),
        );
    }
    // 越界目标夹到可滚范围。
    const far = territoryMapOffsetForCellAt(layout, cellId, viewport, { x: 99999, y: 99999 }, options);
    assert.equal(far.x, 0);
    assert.equal(far.y, content.height - viewport.height);
    const farLeft = territoryMapOffsetForCellAt(layout, cellId, viewport, { x: -99999, y: -99999 }, options);
    assert.equal(farLeft.x, content.width - viewport.width);
    assert.equal(farLeft.y, 0);
});

test('接线：Map/Chest_Rescue 用 1-1 锚点 + 任务入口高度落位，任务引用由主页面提供', () => {
    const mapSource = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    const focusAt = mapSource.indexOf('ensureGuideFocusVisible(focusNode: string): void {');
    assert.ok(focusAt > 0);
    const focus = mapSource.slice(focusAt, mapSource.indexOf('\n    private taskEntryAnchorY', focusAt));
    assert.match(focus, /focusNode === 'Map\/Chest_Rescue' && this\.alignRescueGuideCamera\(\)/,
        '救援宝箱引导必须先按 1-1/任务锚点落位');
    assert.ok(focus.indexOf('alignRescueGuideCamera()') < focus.indexOf('isGuideCellVisible('),
        '锚点落位要抢在旧视口可见判据之前，否则宝箱被顶栏挡住也算「可见」而不挪镜头');

    const alignAt = mapSource.indexOf('private alignRescueGuideCamera(): boolean {');
    assert.ok(alignAt > 0);
    const align = mapSource.slice(alignAt, mapSource.indexOf('\n    private ', alignAt + 10));
    assert.match(align, /territoryLevelAnchorCell\(\s*state\.map\.sites,\s*state\.stageByCell,\s*RESCUE_GUIDE_ANCHOR_LEVEL_ID\s*\)/);
    assert.match(align, /territoryMapOffsetForCellAt\(state\.layout, anchorCell, viewport\.contentSize, \{\s*x: 0, y: targetY/);
    assert.match(align, /scroll\.scrollToOffset\(new Vec2\(offset\.x, offset\.y\), 0\)/,
        '回领地首帧前同步落位，避免先显示旧相机再滑走');
    assert.match(mapSource, /RESCUE_GUIDE_ANCHOR_LEVEL_ID = 10001/);

    const anchorAt = mapSource.indexOf('private taskEntryAnchorY(viewport: UITransform)');
    assert.ok(anchorAt > 0);
    const anchor = mapSource.slice(anchorAt, mapSource.indexOf('\n    private alignRescueGuideCamera', anchorAt));
    assert.match(anchor, /hostHudRefs\?\.taskEntryTransform/);
    assert.match(anchor, /viewport\.convertToNodeSpaceAR\(transform\.node\.worldPosition/);

    const pageSource = readFileSync('assets/script/app/main/MainPage.ts', 'utf8');
    assert.match(pageSource, /'taskEntryTransform'/);
    assert.match(pageSource, /taskEntryTransform: taskTransform,/,
        '主页面要把 MainTaskEntry 的 UITransform 透传给领地页');
});

test('接线：出战前快照刚恢复时救援锚点不抢镜；救援介绍组按配表 dialogId 提供给重建的引导', () => {
    const mapSource = readFileSync('assets/script/app/main/MainTerritoryMap.ts', 'utf8');
    const alignAt = mapSource.indexOf('private alignRescueGuideCamera(): boolean {');
    assert.ok(alignAt > 0);
    const align = mapSource.slice(alignAt, mapSource.indexOf('rescueIntroGroupOf(', alignAt));
    assert.match(align, /if \(this\.battleCameraRestored\) return false;/,
        '出战前快照刚恢复且玩家未动过镜头时，救援锚点不得把镜头抢去全图顶部');

    const introAt = mapSource.indexOf('rescueIntroGroupOf(focusNode: string): string {');
    assert.ok(introAt > 0, 'MainTerritoryMap 要提供 public rescueIntroGroupOf（GuideComposition 走此入口）');
    assert.ok(mapSource.includes('\n    rescueIntroGroupOf(focusNode: string): string {'),
        '必须是 public，GuideComposition 才能经 territoryView 调用');
    const intro = mapSource.slice(introAt, mapSource.indexOf('\n    private ', introAt + 10));
    assert.match(intro, /\^Map\\\/Chest\(\?:_\\d\+\|_Rescue\)\$/);
    assert.match(intro, /this\.state\?\.chestRescueRules/);
    assert.match(intro, /rule\.dialogId/);

    const guideSource = readFileSync('assets/script/app/bootstrap/guide/GuideComposition.ts', 'utf8');
    assert.match(guideSource, /this\.territoryView\?\.rescueIntroGroupOf\?\.\(focusNode\)/,
        '重建的新 GuideComposition 没有面板记录，组名要向领地页要');
});
