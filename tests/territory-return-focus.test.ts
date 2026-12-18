import { buildZCBattleReturnParams } from '../assets/script/app/zcds/application/ZCBattleEntryBuilder';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** 返回参数由入口构筑函数生成，经主界面宿主在激活前单次交给领地图。 */

const read = (p: string): string => readFileSync(new URL(`../assets/script/app/${p}`, import.meta.url), 'utf8');

const procedure = (): string => read('procedure/ProcedureMain.ts');
const host = (): string => read('main/MainTabHost.ts');
const page = (): string => read('main/MainTerritoryMap.ts');

test('结算回主界面：领地分支必须带上「刚打的格子 + 章节」', () => {
    assert.deepEqual(buildZCBattleReturnParams({ slgBattleType: undefined,
        pveContext: { chapterId: 2, territoryCellId: 7 } as Parameters<typeof buildZCBattleReturnParams>[0]['pveContext'],
    }), { initialTab: 'territory', focusChapterId: 2, focusCellId: 7 });
    assert.deepEqual(buildZCBattleReturnParams({ slgBattleType: 1003, pveContext: null }), { initialTab: 'world' });
    assert.equal(buildZCBattleReturnParams({ slgBattleType: undefined, pveContext: null }), undefined);
});

test('ProcedureMain：入口参数转发到宿主，且早于 setParent', () => {
    const source = procedure();
    assert.match(source, /readonly focusChapterId\?: number;/);
    assert.match(source, /readonly focusCellId\?: number;/);
    assert.match(source, /tabHost\.focusCellId = \{/, '要写进宿主字段，别自己存一份');
    const assignAt = source.indexOf('tabHost.focusCellId = {');
    const parentAt = source.indexOf('node.setParent(this.host)');
    assert.ok(assignAt > 0 && parentAt > 0 && assignAt < parentAt,
        '晚于 setParent 就晚了：领地页首屏 renderAll 在挂载时就消费这份焦点');
});

test('MainTabHost：焦点格交页面前取走并清空（单次消费）', () => {
    const source = host();
    assert.match(source, /focusCellId: \{ readonly chapterId: number; readonly cellId: number \} \| null = null;/);
    const composition = readFileSync('assets/script/app/bootstrap/main/MainTabsComposition.ts', 'utf8');
    const showPage = composition.slice(composition.indexOf('private showPage('));
    const take = showPage.indexOf('const focus = this.host.focusCellId;');
    const create = showPage.indexOf('new MainPageComposition(this.context, node, () => this.host.resolveFirstScreen(), this.host)');
    assert.ok(create >= 0 && create < take, '构造地图时要能读到本次返回的章节');
    const entry = read('bootstrap/main/MainPageComposition.ts');
    assert.match(entry, /const battleReturnChapterId = this\.requestOwner\?\.focusCellId\?\.chapterId;/);
    assert.match(entry, /new TerritoryEntry\(this\.context,[\s\S]*?}, battleReturnChapterId\)/);
    const clear = showPage.indexOf('this.host.focusCellId = null;');
    const push = showPage.indexOf('map.setFocusCell(focus.chapterId, focus.cellId)');
    const parentAt = showPage.indexOf('this.host.mountPage(node)');
    assert.ok(take > 0 && clear > take, '取走之后必须置空，否则切 tab 回来又跳一次');
    assert.ok(push > clear && parentAt > push, '注入要早于 setParent（页面 onLoad 之前）');
});

test('首屏 renderAll：有焦点格就居中它，否则固定回初始视角（章节建筑居中）；读完即清', () => {
    const source = page();
    const at = source.indexOf('private renderAll(');
    const body = source.slice(at, source.indexOf('\n    private ', at + 10));
    assert.match(body, /const focus = this\.focusCell;/);
    assert.match(body, /this\.focusCell = null;/,
        '单次消费：不清的话之后每次章节刷新都会被拽回那颗格子');
    assert.match(body, /focus\.chapterId === state\.chapterId/,
        '章节对不上就别用 —— 拿别的章的地图算坐标只会把相机甩到角落');
    // 2026-12-09 用户口径：「领地系统从别的界面切换回来时，镜头位置保持默认位置，不然画面会跳」。
    // 2026-12-17 默认位置改成 `territoryDefaultCameraCell`：本章最新一个「已解锁未通过」的关卡，
    // 没有就用最近一个已通过的关卡；仍然不许按七档追「接下来该做的那一格」。
    assert.match(body, /territoryDefaultCameraCell\(\s*state\.map\.sites, state\.stageByCell, state\.progress, state\.map\.startCellId\)/,
        '普通进页 / 换章 / 从其他界面切回固定落到默认相机格（最新已解锁未通过关卡，退最近已通过）');
    // 守卫只看**代码**：本方法里还有解释「为什么不再按七档」的注释，先剥掉注释再断言，
    // 否则注释里的那个函数名会把自己顶红（同 `main-quick-find-idle-fx` 的坑）。
    const code = body.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/territoryHomeFocusCell/.test(code),
        '七档只服务「主任务前往」与「打赢挪下一格」，进页面这一拍不许再调它');
    // 顺序：先 renderMap（内容层尺寸在里面落定）再滚，否则算偏移用的还是旧尺寸。
    assert.ok(body.indexOf('this.mapView.renderMap(') < body.indexOf('this.scrollToCell('),
        '滚动必须排在 renderMap 之后');
    // 倍率要先复位：带着上一章的倍率算偏移，居中会偏一截。
    assert.ok(body.indexOf('this.mapView.resetMapZoom()') < body.indexOf('this.scrollToCell('),
        '倍率复位必须排在 scrollToCell 之前');
});

test('默认视角只认 `territoryDefaultCameraCell`：进页面与预告演完回位是同一格', () => {
    const source = page();
    const render = source.slice(source.indexOf('private renderAll('));
    const restoreAt = source.indexOf('restorePreviewGuideCamera(): void {');
    assert.ok(restoreAt > 0, '要有预告回位');
    const restore = source.slice(restoreAt, source.indexOf('\n    private ', restoreAt + 10));
    assert.match(restore, /territoryDefaultCameraCell\(\s*state\.map\.sites, state\.stageByCell, state\.progress, state\.map\.startCellId\)/);
    assert.ok(render.indexOf('territoryDefaultCameraCell(') > 0, '进页面那一拍也走同一个函数');
});

test('scrollToCell：视口没撑开时先滚一次、再补滚修正，重试有上限', () => {
    const source = page();
    const at = source.indexOf('private scrollToCell(');
    assert.ok(at > 0, '要有 scrollToCell');
    const body = source.slice(at, source.indexOf('\n    private ', at + 10));
    // 首屏（尤其刚返回那一趟）Widget 还没把视口撑开 ⇒ contentSize 为 0 ⇒ 偏移被钳成 0。
    assert.match(body, /size\.width <= 0 \|\| size\.height <= 0/);
    assert.match(body, /retry < 3/, '重试要有上限，别在布局真没就绪时无限重排');
    // 补滚要**沿用同一档时长**（首屏那几条路径是瞬时落位，别补出一段滑行）。
    assert.match(body, /this\.scrollToCell\(cellId, layout, retry \+ 1, seconds\)/);
    // 🔴 关键：**先滚再补**，不是「尺寸为 0 就直接 return」——
    //    有尺寸的那次调用必须照常落到 `scrollToOffset`（快速寻敌 / 切章都靠它），
    //    早退会让这些路径一次都不滚（`main-quick-find` 就是这么挂了）。
    const firstScroll = body.indexOf('this.mapScrollView.scrollToOffset(');
    const retryAt = body.indexOf('retry < 3');
    assert.ok(firstScroll > 0 && retryAt > firstScroll, '先滚一次，再决定要不要补滚');
    // 两份留白都要传（`territory-map-bottom-inset` 里那条守卫）。
    assert.match(body, /paddingBottom: this\.mapView\?\.contentPaddingBottom/);
    assert.match(body, /paddingTop: this\.mapView\?\.contentPaddingTop/);
});
