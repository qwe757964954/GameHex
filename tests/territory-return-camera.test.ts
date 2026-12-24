/**
 * 2026-12-16 用户：「点击任意【关卡】【据点】【巡逻野怪】进入战斗，从战斗场景返回领地时，
 * 要保留进入战斗前的相机位置，不要直接返回初始的相机位置」。
 *
 * 战斗往返会销毁并重建主界面，相机快照（章节 + 倍率 + 滚动偏移）必须随
 * `pve.territoryCamera` → `pveContext` → 回城参数 → `MainTabHost.returnCamera`
 * 一路带回来；回城首屏 `renderAll` 优先恢复它，不再落回战果格 / 初始视角。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { buildZCBattleReturnParams } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import { territoryMapCameraOffset } from '../assets/script/app/territory/model/TerritoryMapZoom';

const read = (path: string): string => readFileSync(new URL(`../assets/script/app/${path}`, import.meta.url), 'utf8');

function methodBody(source: string, signature: string): string {
    const at = source.indexOf(signature);
    assert.ok(at > 0, `要有 ${signature}`);
    return source.slice(at, source.indexOf('\n    private ', at + 10));
}

test('相机偏移恢复：按当前内容层与视口夹紧，脏值按 0 处理', () => {
    const content = { width: 1000, height: 2000 };
    const viewport = { width: 720, height: 1112 };
    assert.deepEqual(
        territoryMapCameraOffset({ zoom: 1.2, offsetX: 5000, offsetY: -30 }, content, viewport),
        { x: 480, y: 0 },
        '倍率 1.2 时最大横滚 1000*1.2-720=480，纵向上界夹 0',
    );
    assert.deepEqual(
        territoryMapCameraOffset({ zoom: 1, offsetX: 100, offsetY: 200 }, content, viewport),
        { x: 100, y: 200 },
        '范围内的偏移原样保留',
    );
    assert.deepEqual(
        territoryMapCameraOffset({ zoom: Number.NaN, offsetX: Number.NaN, offsetY: Number.POSITIVE_INFINITY }, content, viewport),
        { x: 0, y: 0 },
        '脏值不能把镜头推到 NaN / 越界',
    );
});

test('回城参数带回进战斗前的领地相机位置；没有快照时不写键', () => {
    const camera = { chapterId: 2, zoom: 1.12, offsetX: 120, offsetY: 340 };
    assert.deepEqual(
        buildZCBattleReturnParams({
            pveContext: { chapterId: 2, levelId: 3, territoryCellId: 44, territoryCamera: camera },
        }),
        { initialTab: 'territory', focusChapterId: 2, focusCellId: 44, territoryCamera: camera },
    );
    const plain = buildZCBattleReturnParams({ pveContext: { chapterId: 2, levelId: 3, territoryCellId: 44 } });
    assert.equal('territoryCamera' in (plain ?? {}), false, '缺省不写键，老用例与老形状保持原样');
});

test('进入战斗前快照相机：busyBattle 先采样，导航载荷把快照挂进 pve.territoryCamera', () => {
    const source = read('main/MainTerritoryMap.ts');
    const busy = methodBody(source, 'private onSetBusy(');
    assert.match(busy, /payload\.text === COMMON_TEXTS\.territoryBusyBattle/);
    assert.match(busy, /this\.pendingBattleCamera = this\.captureTerritoryCamera\(\)/);
    assert.ok(
        busy.indexOf('this.pendingBattleCamera = this.captureTerritoryCamera()') < busy.indexOf('startBattleIntro()'),
        '必须先采样再过场：beginBattleIntro 会改 MapLayer 的位置/缩放',
    );
    const navigate = methodBody(source, 'private onNavigateToBattle(');
    assert.match(navigate, /payload = this\.attachTerritoryCamera\(payload\)/);
    assert.match(navigate, /releaseBattleIntro\(\{ route: 'battle', payload \}\)/);
    const attach = methodBody(source, 'private attachTerritoryCamera(');
    assert.match(attach, /pve: \{ \.\.\.payload\.pve, territoryCamera: camera \}/);
    const capture = methodBody(source, 'private captureTerritoryCamera(');
    assert.match(capture, /mapView\.readCameraOffset\(\)/);
    assert.match(capture, /zoom: mapView\.zoom/);
    const view = read('territory/view/TerritoryMapView.ts');
    assert.match(view, /readCameraOffset\(\): Readonly<\{ x: number; y: number \}> \{\s*return this\.readScrollOffset\(\);/);
});

test('回城首屏：有相机快照就恢复倍率与偏移，不再居中战果格/初始视角，也不排队挪镜', () => {
    const source = read('main/MainTerritoryMap.ts');
    const render = methodBody(source, 'private renderAll(');
    assert.match(render, /const returnCamera = this\.returnCamera \?\? null;/);
    assert.match(render, /this\.returnCamera = null;/, '单次消费，避免后续刷新反复恢复');
    assert.match(render, /if \(returnCamera && returnCamera\.chapterId === state\.chapterId\)/);
    assert.match(render, /this\.restoreTerritoryCamera\(returnCamera\);/);
    const cameraBranch = render.indexOf('this.restoreTerritoryCamera(returnCamera)');
    const fallback = render.indexOf('this.mapView.resetMapZoom()');
    assert.ok(cameraBranch > 0 && fallback > cameraBranch, '恢复分支必须排在初始视角兜底之前');
    assert.match(render, /this\.scrollToCell\(cellId, state\.layout, 0, 0\)/, '非战斗返回的初始落点保持原样');
    const restore = methodBody(source, 'private restoreTerritoryCamera(');
    assert.match(restore, /mapView\.setMapZoom\(zoom\)/);
    assert.match(restore, /scroll\.scrollToOffset\(new Vec2\(offset\.x, offset\.y\), 0\)/);
    assert.match(restore, /territoryMapCameraOffset\(/);
    assert.doesNotMatch(restore, /scrollToCell|queueVictoryAdvance|applyGuideShakeTarget/,
        '恢复相机只写倍率与偏移，不再抢镜头或挂引抖动');
});

test('相机快照随战斗参数往返：ProcedureMain → MainTabHost → createPage → 页面，单次消费', () => {
    const procedure = read('procedure/ProcedureMain.ts');
    assert.match(procedure, /readonly territoryCamera\?: ITerritoryMapCamera;/);
    assert.match(procedure, /tabHost\.returnCamera = params\.territoryCamera;/);
    const assign = procedure.indexOf('tabHost.returnCamera = params.territoryCamera;');
    const parent = procedure.indexOf('node.setParent(this.host)');
    assert.ok(assign > 0 && parent > assign, '要早于 setParent，页面首屏 renderAll 就要消费');
    const host = read('main/MainTabHost.ts');
    assert.match(host, /returnCamera: ITerritoryMapCamera \| null = null;/);
    const tabs = read('bootstrap/main/MainTabsComposition.ts');
    const create = tabs.slice(tabs.indexOf('private createPage('), tabs.indexOf('private releaseCurrentPage('));
    assert.match(create, /const returnCamera = this\.host\.returnCamera;/);
    assert.match(create, /this\.host\.returnCamera = null;/);
    assert.match(create, /if \(returnCamera\) map\.setReturnCamera\(returnCamera\);/);
    assert.ok(create.indexOf('const returnCamera = this.host.returnCamera;') < create.indexOf('new MainPageComposition'),
        '口令要先取走，避免页面构造期被旧值干扰');
    assert.ok(create.indexOf('map.setReturnCamera(returnCamera)') < create.indexOf('this.host.mountPage(node)'),
        '注入要早于 setParent（页面 onLoad 之前）');
    const entry = read('territory/application/TerritoryEntry.ts');
    assert.match(entry, /pve: \{ \.\.\.pve,/, 'battleParams 展开 pve 时须保留 territoryCamera');
    const builder = read('zcds/application/ZCBattleEntryBuilder.ts');
    assert.match(builder, /pve\.territoryCamera \? \{ territoryCamera: pve\.territoryCamera \} : \{\}/,
        'pveContext 与回城参数都要透传相机快照');
});

test('保活回城首帧：状态未就绪先攒快照、renderAll 落定后补恢复；引导不得顶着刚恢复的镜头抢镜', () => {
    const source = read('main/MainTerritoryMap.ts');
    const resumeAt = source.indexOf('resumeFromBattle(chapterId?: number');
    assert.ok(resumeAt > 0);
    const resume = source.slice(resumeAt, source.indexOf('\n    resumeFromTabSwitch(', resumeAt));
    assert.match(resume, /this\.pendingBattleCameraRestore = camera;/,
        '状态未就绪时快照不能丢，等首帧渲染落定再恢复');
    assert.match(resume, /this\.restoreTerritoryCamera\(camera\);\s*this\.battleCameraRestored = true;/,
        '就绪路径恢复快照后要标记「本段相机来自出战前」');
    const render = methodBody(source, 'private renderAll(');
    assert.match(render, /const camera = this\.pendingBattleCameraRestore;/);
    assert.match(render, /this\.restoreTerritoryCamera\(camera\);/);
    assert.match(render, /this\.restoreTerritoryCamera\(returnCamera\);\s*this\.battleCameraRestored = true;/);
    assert.match(render, /if \(!resetScroll && this\.pendingBattleCameraRestore/,
        '保活回城首帧（同章不走 resetScroll）也要补恢复快照');
    const scrollBegan = methodBody(source, 'private onMapScrollBegan(): void {');
    assert.match(scrollBegan, /this\.battleCameraRestored = false;/, '玩家手动拖动 ⇒ 解除首帧保护');
    const pinch = methodBody(source, 'private beginMapPinch(');
    assert.match(pinch, /this\.battleCameraRestored = false;/, '双指缩放 ⇒ 解除首帧保护');
    const wheel = methodBody(source, 'private onMapZoomWheel(');
    assert.match(wheel, /this\.battleCameraRestored = false;/, '滚轮缩放 ⇒ 解除首帧保护');
    const reset = methodBody(source, 'private resetCameraForTabReturn(');
    assert.match(reset, /this\.battleCameraRestored = false;/);
    assert.match(reset, /this\.pendingBattleCameraRestore = null;/);
});
