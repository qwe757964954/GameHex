import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { bundleForPath, MAIN_PAGES_BUNDLE } from '../assets/script/core/asset/BundleCatalog';
import { EventMgr } from '../assets/script/framework/event/EventMgr';
import { ScopedRequestStatus } from '../assets/script/app/net/ScopedNetSender';
import { StaminaHarvestController, type IStaminaHarvestClaimResult, type IStaminaHarvestRepository } from '../assets/script/app/adventure/application/StaminaHarvestController';
import { STAMINA_HARVEST_TEXT, StaminaHarvestEvent, StaminaHarvestOutput, type StaminaHarvestOutputEvent } from '../assets/script/app/adventure/application/StaminaHarvestEvents';
import { buildStaminaHarvestState, confirmedHarvestIds, formatHarvestCountdown, readStaminaHarvestConfig } from '../assets/script/app/adventure/model/StaminaHarvest';
import { createControllerContext } from './helpers/controller-context';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

const CONFIG_ROWS = [
    { key: 'endGranaryHourList', value: [22, 8, 12, 18] },
    { key: 'endGranaryOneAdd', value: 15 },
    { key: 'endGranaryMaxCount', value: 60 },
] as const;
const config = readStaminaHarvestConfig(CONFIG_ROWS);

function batch(id: string, genTime: string, outTime: string): CmdGranary {
    return {
        id: { toString: () => id },
        genTime: { toNumber: () => Date.parse(genTime) },
        outTime: { toNumber: () => Date.parse(outTime) },
    } as CmdGranary;
}

test('待收成跨到次日，库存仅计入未过期且已生成的批次，优先展示即将过期批次', () => {
    const now = Date.parse('2026-12-09T22:00:00+08:00');
    const sooner = batch('9007199254740993', '2026-11-24T18:00:00+08:00', '2026-12-10T18:00:00+08:00');
    const later = batch('9007199254740994', '2026-12-09T18:00:00+08:00', '2026-12-25T18:00:00+08:00');
    const expired = batch('1', '2026-11-23T22:00:00+08:00', '2026-12-09T22:00:00+08:00');
    const future = batch('2', '2026-12-10T08:00:00+08:00', '2026-12-26T08:00:00+08:00');
    const result = buildStaminaHarvestState(config, [later, expired, sooner, future], now, false);
    assert.equal(result.readyCount, 2);
    assert.equal(result.amount * result.readyCount, 30);
    assert.equal(result.capacity, 60);
    assert.deepEqual(result.slots.map(slot => [slot.id, slot.hour, formatHarvestCountdown(slot.remainingMs)]), [
        [null, 8, '10:00:00'],
        ['9007199254740993', 18, '20:00:00'],
        ['9007199254740994', 18, '15天20小时'],
    ]);
});

test('空农场只显示下一批，整点由服务端库存确定是否已生成', () => {
    const now = Date.parse('2026-12-09T07:59:59+08:00');
    const empty = buildStaminaHarvestState(config, [], now, false);
    assert.deepEqual(empty.slots, [{ id: null, hour: 8, remainingMs: 1000 }]);
    assert.equal(empty.readyCount, 0);
    const atHarvest = buildStaminaHarvestState(config, [
        batch('3', '2026-12-09T08:00:00+08:00', '2026-12-25T08:00:00+08:00'),
    ], now + 1000, true);
    assert.equal(atHarvest.readyCount, 1);
    assert.equal(atHarvest.slots[0].hour, 12);
    assert.equal(atHarvest.pending, true);
});

test('回包批次按精确的 Long ID 去重，拒绝无效 ID', () => {
    assert.deepEqual(confirmedHarvestIds([
        { toString: () => '9007199254740993' },
        '9007199254740993', '9007199254740994', null, 0, '-7', '1.5',
    ]), ['9007199254740993', '9007199254740994']);
});

test('当前协议文件与运行时描述已登记单领、一键领和产出广播', () => {
    const protocol = readFileSync('client_proto/protoCompiled.proto', 'utf8');
    const codec = readFileSync('assets/script/lib/protobuf/protoCompiledStatic.ts', 'utf8');
    const cache = JSON.parse(readFileSync('assets/resources/config/protoCache.json', 'utf8'));
    for (const message of ['CmdGranaryGetReqMsg', 'CmdGranaryGetOneKeyReqMsg', 'CmdGranaryGetRspMsg',
        'CmdGranaryGetOneKeyRspMsg', 'CmdGranaryUpdateBroMsg']) {
        assert.ok(protocol.includes(`message ${message} {`));
        assert.ok(codec.includes(`cmd.${message} = (function()`));
        if (!message.endsWith('ReqMsg')) assert.match(protocol, new RegExp(`\\b${message} = \\d+;`));
    }
    assert.deepEqual(cache.CmdGranary.tlKey, ['id']);
});

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function compressUuid(uuid: string): string {
    const hex = uuid.replace(/-/g, '');
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(hex[i], 16);
        const b = parseInt(hex[i + 1], 16);
        const c = parseInt(hex[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

function readMetaUuid(relPath: string): string {
    return JSON.parse(readFileSync(`${relPath}.meta`, 'utf8')).uuid as string;
}

function buildAssetUuidMap(dir: string, map = new Map<string, string>()): Map<string, string> {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            buildAssetUuidMap(full, map);
        } else if (entry.name.endsWith('.meta')) {
            const meta = JSON.parse(readFileSync(full, 'utf8')) as { uuid?: string };
            if (meta.uuid) map.set(meta.uuid, full.replace(/\.meta$/, '').replace(/\\/g, '/'));
        }
    }
    return map;
}

test('能量库弹窗归挑战分包，使用虚拟列表、独立子格预制体与设计稿切图', () => {
    const pagePath = 'ui/adventure/StaminaHarvest';
    const tilePath = 'ui/adventure/StaminaHarvestTile';
    assert.equal(bundleForPath(pagePath), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath(tilePath), MAIN_PAGES_BUNDLE);

    const prefab = JSON.parse(readFileSync(`assets/bundles/main-pages/${pagePath}.prefab`, 'utf8')) as Record<string, any>[];
    const tilePrefab = JSON.parse(readFileSync(`assets/bundles/main-pages/${tilePath}.prefab`, 'utf8')) as Record<string, any>[];
    const pageCid = compressUuid(readMetaUuid('assets/script/app/adventure/view/StaminaHarvestPage.ts'));
    const tileCid = compressUuid(readMetaUuid('assets/script/app/adventure/view/StaminaHarvestTile.ts'));
    const vsvCid = compressUuid(readMetaUuid('assets/script/vscrollview/VScrollView.ts'));
    const tilePrefabUuid = readMetaUuid(`assets/bundles/main-pages/${tilePath}.prefab`);

    const view = prefab.find((record) => record?.__type__ === pageCid);
    assert.ok(view, 'StaminaHarvest.prefab 根节点必须挂 StaminaHarvestPage');
    assert.equal(view.header, undefined, '标题木牌退场，能量库标题条改由设计稿贴图承载');
    assert.equal(view.summary, undefined, '汇总文案退场，库存条已表达可领数与上限');

    // 底部返回条上的关闭按钮
    const closeButton = prefab[view.closeButton.__id__];
    assert.equal(closeButton.__type__, 'cc.Button');
    assert.equal(closeButton._target, null);
    assert.equal(closeButton._transition, 0);
    assert.equal(prefab[closeButton.node.__id__]._name, 'BackButton');

    const claimAllButton = prefab[view.claimAllButton.__id__];
    assert.equal(claimAllButton.__type__, 'cc.Button');
    assert.equal(claimAllButton._target, null);
    assert.equal(claimAllButton._transition, 0);
    const claimAllSprite = prefab[view.claimAllSprite.__id__];
    assert.equal(claimAllSprite.__type__, 'cc.Sprite');
    assert.equal(claimAllSprite.node.__id__, claimAllButton.node.__id__);
    const claimAllLabel = prefab[view.claimAllLabel.__id__];
    assert.equal(claimAllLabel.__type__, 'cc.Label');
    assert.equal(prefab[claimAllLabel.node.__id__]._parent.__id__, claimAllButton.node.__id__, '领取文案挂在按钮节点下');
    assert.equal(prefab[view.claimHint.__id__].__type__, 'cc.Node', '按钮右上角红点提示绑定到节点');
    assert.equal(prefab[view.inventory.__id__].__type__, 'cc.Label');

    // HarvestScroll：VirtualScrollView 3 列虚拟网格 + 独立子格 Prefab，无旧 ScrollView/Layout
    const harvestList = prefab[view.harvestList.__id__];
    assert.equal(harvestList.__type__, vsvCid, 'harvestList 必须绑定 VirtualScrollView');
    assert.equal(harvestList.useVirtualList, true);
    assert.equal(harvestList.direction, 0);
    assert.equal(harvestList.itemCreationMode, 1);
    assert.equal(harvestList.gridCount, 3);
    assert.equal(harvestList.gridSpacing, 41);
    assert.equal(harvestList.spacing, 16);
    assert.equal(harvestList.nativeScrollView, null);
    assert.equal(harvestList.itemPrefab.__uuid__, tilePrefabUuid);
    const scrollNode = prefab[harvestList.node.__id__];
    assert.equal(scrollNode._name, 'HarvestScroll');
    const scrollComps = scrollNode._components.map((c: { __id__: number }) => prefab[c.__id__]);
    assert.ok(scrollComps.some((c: Record<string, any>) => c.__type__ === 'cc.Mask'), 'HarvestScroll 必须挂 Mask');
    assert.ok(!scrollComps.some((c: Record<string, any>) => c.__type__ === 'cc.ScrollView'), 'HarvestScroll 不得残留旧 ScrollView');
    const scrollUit = scrollComps.find((c: Record<string, any>) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([scrollUit._anchorPoint.x, scrollUit._anchorPoint.y], [0.5, 1]);
    const contentNode = prefab[harvestList.content.__id__];
    assert.equal(contentNode._name, 'Content');
    const contentComps = contentNode._components.map((c: { __id__: number }) => prefab[c.__id__]);
    assert.ok(!contentComps.some((c: Record<string, any>) => c.__type__ === 'cc.Layout'), '虚拟列表 Content 不得挂 cc.Layout');
    const contentUit = contentComps.find((c: Record<string, any>) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([contentUit._anchorPoint.x, contentUit._anchorPoint.y], [0.5, 1]);

    // 设计稿版式：顶部场景定高、底部返回条贴底、中间列表吃掉剩余高度
    const nodeByName = (objs: Record<string, any>[], name: string) => {
        const node = objs.find((o) => o?.__type__ === 'cc.Node' && o._name === name);
        assert.ok(node, `缺少节点 ${name}`);
        return node as Record<string, any>;
    };
    const widgetOf = (objs: Record<string, any>[], node: Record<string, any>) => {
        const widget = node._components.map((c: { __id__: number }) => objs[c.__id__])
            .find((c: Record<string, any>) => c.__type__ === 'cc.Widget');
        assert.ok(widget, `${node._name} 必须挂 cc.Widget 做长屏适配`);
        return widget as Record<string, any>;
    };
    const rootNode = prefab.find((o) => o?.__type__ === 'cc.Node' && o._parent === null)!;
    const rootComponents = rootNode._components.map((c: { __id__: number }) => prefab[c.__id__]);
    const rootUit = rootComponents.find((c: Record<string, any>) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([rootUit._contentSize.width, rootUit._contentSize.height], [720, 1280], '根节点高度必须等于设计分辨率，否则底部返回条被裁到屏外');
    const rootWidget = widgetOf(prefab, rootNode);
    assert.deepEqual([rootWidget._alignFlags, rootWidget._top, rootWidget._bottom, rootWidget._left, rootWidget._right, rootWidget._alignMode], [45, 0, 0, 0, 0, 2], '根节点四边对齐画布');
    const bodyWidget = widgetOf(prefab, nodeByName(prefab, 'Body'));
    assert.deepEqual([bodyWidget._alignFlags, bodyWidget._top, bodyWidget._bottom], [45, 599, 0], '底板从顶部场景下沿铺到屏幕底');
    const scrollWidget = widgetOf(prefab, scrollNode);
    assert.deepEqual([scrollWidget._alignFlags, scrollWidget._top, scrollWidget._bottom, scrollWidget._left, scrollWidget._right], [45, 697, 325, 59, 60], '列表在标题条与领取按钮之间拉伸');
    const claimWidget = widgetOf(prefab, nodeByName(prefab, 'ClaimAll'));
    assert.deepEqual([claimWidget._alignFlags, claimWidget._bottom, claimWidget._horizontalCenter], [20, 192, 0], '领取按钮贴底居中');
    const barWidget = widgetOf(prefab, nodeByName(prefab, 'BottomBar'));
    assert.deepEqual([barWidget._alignFlags, barWidget._bottom], [44, 0], '返回条贴底拉伸');
    const sceneWidget = widgetOf(prefab, nodeByName(prefab, 'SceneBg'));
    assert.deepEqual([sceneWidget._alignFlags, sceneWidget._top], [41, 0], '顶部场景贴顶');

    // 独立子格 StaminaHarvestTile.prefab：无吞触摸的根 cc.Button，所有字段绑定正确
    const tileRoot = tilePrefab[1];
    assert.equal(tileRoot._name, 'StaminaHarvestTile');
    const tileComps = tileRoot._components.map((c: { __id__: number }) => tilePrefab[c.__id__]);
    assert.ok(!tileComps.some((c: Record<string, any>) => c.__type__ === 'cc.Button'), '虚拟列表子格根不得挂 cc.Button，避免吞掉滚动触摸');
    const tile = tileComps.find((c: Record<string, any>) => c.__type__ === tileCid);
    assert.ok(tile, 'StaminaHarvestTile.prefab 根节点必须挂 StaminaHarvestTile 组件');
    for (const field of ['card', 'well', 'icon'] as const) {
        assert.equal(tilePrefab[tile[field].__id__].__type__, 'cc.Sprite');
    }
    for (const field of ['hour', 'amount', 'countdown'] as const) {
        assert.equal(tilePrefab[tile[field].__id__].__type__, 'cc.Label');
    }
    const tileUit = tileComps.find((c: Record<string, any>) => c.__type__ === 'cc.UITransform');
    assert.deepEqual([tileUit._contentSize.width, tileUit._contentSize.height], [173, 216], '子格尺寸取设计稿 173x216');

    // 切图归属：只允许设计稿导出的能量库切片与工程公共导航贴图
    const uuidMap = buildAssetUuidMap('assets');
    const allowed = new Set([
        'assets/bundles/main-pages/image/adventure/stamina-bg-top.png',
        'assets/resources/image/common/ui/panel/panel_dark_body.png',
        'assets/bundles/main-pages/image/adventure/stamina-ribbon.png',
        'assets/bundles/main-pages/image/adventure/stamina-card.png',
        'assets/resources/image/common/ui/button/btn_primary_yellow.png',
        'assets/bundles/main-pages/image/adventure/stamina-icon.png',
        'assets/bundles/main-pages/image/adventure/stamina-hint.png',
        'assets/bundles/main-pages/image/adventure/stamina-well.png',
        'assets/resources/image/main/city/nav_bg.png',
        'assets/resources/image/common/ui/button/btn_back.png',
    ]);

    for (const [label, objs] of [['StaminaHarvest', prefab], ['StaminaHarvestTile', tilePrefab]] as const) {
        const fileIds: string[] = [];
        for (const obj of objs) {
            if (obj?.__type__ === 'cc.PrefabInfo' || obj?.__type__ === 'cc.CompPrefabInfo') {
                assert.equal(obj.fileId.length, 22, `${label} fileId 长度应为 22`);
                fileIds.push(obj.fileId);
            }
            if (obj?.__type__ === 'cc.Node') {
                assert.equal(obj._layer, 33554432, `${label}/${obj._name} layer 必须为 UI_2D`);
                assert.ok(obj._components.some((c: { __id__: number }) => objs[c.__id__].__type__ === 'cc.UITransform'));
            }
            if (obj?.__type__ === 'cc.Sprite') {
                const u = String(obj._spriteFrame.__uuid__).split('@')[0];
                const assetRel = uuidMap.get(u) ?? '';
                const nodeName = objs[obj.node.__id__]._name as string;
                assert.ok(assetRel, `${label}/${nodeName} 贴图 UUID 无法解析: ${u}`);
                assert.ok(allowed.has(assetRel), `${label}/${nodeName} 只允许引用能量库设计稿切图，实际: ${assetRel}`);
                if (obj._sizeMode === 0) {
                    assert.equal(obj._isTrimmedMode, false, `${label}/${nodeName} CUSTOM Sprite 必须关闭 trim`);
                }
                if (obj._type === 1) {
                    const meta = JSON.parse(readFileSync(`${assetRel}.meta`, 'utf8'));
                    const ud = meta.subMetas.f9941.userData;
                    assert.ok(ud.borderTop > 0, `${assetRel} SLICED 贴图必须配置顶部九宫 border`);
                    if (!assetRel.startsWith('assets/resources/image/common/ui/')) {
                        assert.equal(ud.packable, false, `${assetRel} 九宫贴图在业务图集目录下必须关闭 packable`);
                    }
                }
            }
        }
        assert.equal(new Set(fileIds).size, fileIds.length, `${label} 存在重复 fileId`);
    }

    const strip = (file: string) => readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '');
    for (const file of [
        'assets/script/app/adventure/view/StaminaHarvestPage.ts',
        'assets/script/app/adventure/view/StaminaHarvestTile.ts',
    ]) {
        const source = strip(file);
        assert.doesNotMatch(source, /EventMgr\.instance\.emit\([^)]*,\s*this\s*\)/, `${file} 不得在事件中派发 this`);
        assert.doesNotMatch(source, /getChildByName\(/, `${file} 不得按节点名硬编码拆树`);
    }
});


test('StaminaHarvestPage 与 StaminaHarvestTile：虚拟列表绑定、渲染、点击领取与关闭行为', () => {
    const stub = ccStub();
    const tileMod = loadTsModule<{ StaminaHarvestTile: new () => Record<string, any> }>(
        'assets/script/app/adventure/view/StaminaHarvestTile.ts',
        {
            modules: {
                cc: stub,
                '/StaminaHarvestEvents': { STAMINA_HARVEST_TEXT, StaminaHarvestEvent },
                '/StaminaHarvest': { formatHarvestCountdown },
            },
        },
    );
    assert.deepEqual(tileMod.unresolved, []);

    const pageMod = loadTsModule<{ StaminaHarvestPage: new () => Record<string, any> }>(
        'assets/script/app/adventure/view/StaminaHarvestPage.ts',
        {
            modules: {
                cc: stub,
                '/EventMgr': { EventMgr },
                '/PopupBase': { PopupBase: class { closed = 0; closeByButton() { this.closed += 1; } } },
                '/VScrollView': { VirtualScrollView: class {} },
                '/StaminaHarvestEvents': { STAMINA_HARVEST_TEXT, StaminaHarvestEvent },
                '/StaminaHarvestTile': tileMod.exports,
            },
        },
    );
    assert.deepEqual(pageMod.unresolved, []);

    const makeTileNode = () => {
        const tile = new tileMod.exports.StaminaHarvestTile();
        tile.card = { grayscale: false };
        tile.well = { grayscale: false };
        tile.icon = { grayscale: false };
        tile.hour = { string: '' };
        tile.amount = { string: '' };
        tile.countdown = { string: '' };
        return { tile, node: { getComponent: () => tile } };
    };

    const page = new pageMod.exports.StaminaHarvestPage();
    let closeHandler: (() => void) | null = null;
    let claimAllHandler: (() => void) | null = null;
    let scrollToTopCalls = 0;
    const tileNodes = [makeTileNode(), makeTileNode()];
    const refreshed: number[] = [];

    page.closeButton = {
        node: {
            on(_event: unknown, handler: () => void, target: unknown) {
                closeHandler = () => handler.call(target);
            },
        },
    };
    page.claimAllButton = {
        interactable: true,
        node: {
            on(_event: unknown, handler: () => void, target: unknown) {
                claimAllHandler = () => handler.call(target);
            },
        },
    };
    page.claimAllSprite = { grayscale: false };
    page.claimAllLabel = { string: '' };
    page.claimHint = { active: true };
    page.inventory = { string: '' };
    page.harvestList = {
        totalCount: 0,
        renderItemFn: null as ((node: unknown, index: number) => void) | null,
        onItemClickFn: null as ((node: unknown, index: number) => void) | null,
        setTotalCount(count: number) {
            this.totalCount = count;
            for (let i = 0; i < count; i++) this.renderItemFn?.(tileNodes[i].node, i);
        },
        refreshIndex(index: number) {
            refreshed.push(index);
            this.renderItemFn?.(tileNodes[index].node, index);
        },
        scrollToTop() {
            scrollToTopCalls += 1;
        },
    };

    const claims: Array<string | null> = [];
    const listener = {};
    EventMgr.instance.on(StaminaHarvestEvent.Claim, (id: string | null) => claims.push(id), listener);
    try {
        page.onInit();
        assert.equal(page.claimAllButton.interactable, false);
        assert.equal(page.claimAllSprite.grayscale, true);
        assert.equal(page.claimHint.active, false);
        assert.equal(page.inventory.string, '');

        const state = {
            slots: [
                { id: null, hour: 22, remainingMs: 25 * 60_000 },
                { id: '9001', hour: 18, remainingMs: 14 * 86_400_000 + 20 * 3_600_000 },
            ],
            amount: 15,
            capacity: 60,
            readyCount: 1,
            pending: false,
        };
        page.render(state);
        assert.equal(page.inventory.string, '1/60');
        assert.equal(page.claimAllButton.interactable, true);
        assert.equal(page.claimAllSprite.grayscale, false);
        assert.equal(page.claimHint.active, true);
        assert.equal(tileNodes[0].tile.hour.string, '22时收成');
        assert.equal(tileNodes[0].tile.amount.string, '15');
        assert.equal(tileNodes[0].tile.countdown.string, '00:25:00后完成');
        assert.equal(tileNodes[0].tile.card.grayscale, true);
        assert.equal(tileNodes[0].tile.well.grayscale, true);
        assert.equal(tileNodes[0].tile.icon.grayscale, true);
        assert.equal(tileNodes[1].tile.hour.string, '18时收成');
        assert.equal(tileNodes[1].tile.countdown.string, '14天20小时后过期');
        assert.equal(tileNodes[1].tile.card.grayscale, false);
        assert.equal(tileNodes[1].tile.well.grayscale, false);
        assert.equal(tileNodes[1].tile.icon.grayscale, false);

        // 条数不变时走 refreshIndex，不重建总条数
        page.render(state);
        assert.deepEqual(refreshed, [0, 1]);

        // 点击待收成格忽略，点击已收成格派发单领，点击全部派发 null
        page.harvestList.onItemClickFn?.(tileNodes[0].node, 0);
        page.harvestList.onItemClickFn?.(tileNodes[1].node, 1);
        claimAllHandler?.();
        assert.deepEqual(claims, ['9001', null]);

        // pending 期间点击子格被拦截
        page.render({ ...state, pending: true });
        assert.equal(page.claimAllLabel.string, STAMINA_HARVEST_TEXT.claiming);
        page.harvestList.onItemClickFn?.(tileNodes[1].node, 1);
        assert.deepEqual(claims, ['9001', null]);

        // 一键领取后条数收缩到 1 时滚回顶部
        page.render({ ...state, slots: [state.slots[0]], readyCount: 0, pending: false });
        assert.equal(scrollToTopCalls, 1);

        // 底部返回按钮经 closeButton 回调触发 closeByButton
        closeHandler?.();
        assert.equal(page.closed, 1);
    } finally {
        EventMgr.instance.offTarget(listener);
    }
});

const flush = () => new Promise<void>(resolve => setImmediate(resolve));

function createFakeRepo(
    initial: CmdGranary[],
    onClaim: (id: string | null, notify: () => void) => Promise<IStaminaHarvestClaimResult>,
): { repo: IStaminaHarvestRepository; batches: CmdGranary[]; notify: () => void; disposed: () => boolean } {
    let batches = [...initial];
    const listeners = new Set<() => void>();
    let disposed = false;
    const notify = () => {
        for (const listener of [...listeners]) listener();
    };
    const repo: IStaminaHarvestRepository = {
        getBatches: () => batches,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        claim: id => onClaim(id, notify),
        dispose() {
            disposed = true;
            listeners.clear();
        },
    };
    return {
        repo,
        get batches() { return batches; },
        set batches(next: CmdGranary[]) { batches = next; },
        notify,
        disposed: () => disposed,
    };
}

test('控制器不依赖 source 过滤，批量删缓存合并为一次结束渲染并正确处理防重入', async () => {
    const now = Date.now();
    const readyA = batch('101', new Date(now - 3600_000).toISOString(), new Date(now + 7200_000).toISOString());
    const readyB = batch('102', new Date(now - 1800_000).toISOString(), new Date(now + 10800_000).toISOString());
    let resolveClaim!: (result: IStaminaHarvestClaimResult) => void;
    let claimCalls = 0;
    const fake = createFakeRepo([readyA, readyB], (id, notify) => {
        claimCalls += 1;
        assert.equal(id, null);
        return new Promise(resolve => {
            resolveClaim = result => {
                fake.batches = [];
                // 模拟 GameCache.deleteMany 连续触发多次 OnRemove。
                notify();
                notify();
                resolve(result);
            };
        });
    });
    const context = createControllerContext({
        configs: { getTable: async () => CONFIG_ROWS },
    });
    const outputs: StaminaHarvestOutputEvent[] = [];
    const listener = {};
    EventMgr.instance.on(StaminaHarvestEvent.Output, (output: StaminaHarvestOutputEvent) => outputs.push(output), listener);
    const controller = new StaminaHarvestController(context, fake.repo);
    try {
        await controller.start();
        assert.equal(outputs.length, 1);
        assert.equal(outputs[0].kind, StaminaHarvestOutput.Render);

        EventMgr.instance.emit(StaminaHarvestEvent.Claim, null);
        // 在途期间重复点击被忽略。
        EventMgr.instance.emit(StaminaHarvestEvent.Claim, '101');
        assert.equal(claimCalls, 1);

        resolveClaim({ status: ScopedRequestStatus.Ok, count: 2 });
        await flush();

        const renders = outputs.filter(o => o.kind === StaminaHarvestOutput.Render);
        assert.equal(renders.length, 3, '应仅渲染 初始 + pending + 完成 共 3 次，不因 deleteMany 多次重绘');
        const reward = outputs.find(o => o.kind === StaminaHarvestOutput.Reward);
        assert.deepEqual(reward, { kind: StaminaHarvestOutput.Reward, amount: 30 });
    } finally {
        controller.dispose();
        EventMgr.instance.offTarget(listener);
        assert.equal(fake.disposed(), true);
    }
});

test('控制器区分离线、未确认、服务端拒单与关闭取消，配置加载失败输出 null 状态', async () => {
    const now = Date.now();
    const ready = batch('201', new Date(now - 3600_000).toISOString(), new Date(now + 7200_000).toISOString());
    const outcomes: IStaminaHarvestClaimResult[] = [
        { status: ScopedRequestStatus.Offline, count: 0 },
        { status: ScopedRequestStatus.Unconfirmed, count: 0 },
        { status: ScopedRequestStatus.Rejected, count: 0 },
    ];
    let lateResolve!: (result: IStaminaHarvestClaimResult) => void;
    const fake = createFakeRepo([ready], () => {
        const next = outcomes.shift();
        if (next) return Promise.resolve(next);
        return new Promise(resolve => { lateResolve = resolve; });
    });
    const outputs: StaminaHarvestOutputEvent[] = [];
    const listener = {};
    EventMgr.instance.on(StaminaHarvestEvent.Output, (output: StaminaHarvestOutputEvent) => outputs.push(output), listener);

    const failController = new StaminaHarvestController(createControllerContext({
        configs: { getTable: async () => [] },
    }), createFakeRepo([], async () => ({ status: ScopedRequestStatus.Ok, count: 0 })).repo);
    const controller = new StaminaHarvestController(createControllerContext({
        configs: { getTable: async () => CONFIG_ROWS },
    }), fake.repo);

    const origError = console.error;
    console.error = () => {};
    try {
        await failController.start();
        assert.deepEqual(outputs.at(-1), { kind: StaminaHarvestOutput.Render, state: null });
        failController.dispose();

        outputs.length = 0;
        await controller.start();

        for (const expectedTip of [STAMINA_HARVEST_TEXT.offline, STAMINA_HARVEST_TEXT.unconfirmed, null]) {
            const before = outputs.length;
            EventMgr.instance.emit(StaminaHarvestEvent.Claim, '201');
            await flush();
            const tips = outputs.slice(before).filter(o => o.kind === StaminaHarvestOutput.Tip);
            assert.deepEqual(tips.map(t => t.text), expectedTip ? [expectedTip] : []);
        }

        // 在途期间关闭，迟到回包不得再触发奖励或渲染。
        EventMgr.instance.emit(StaminaHarvestEvent.Claim, '201');
        controller.dispose();
        const afterDispose = outputs.length;
        lateResolve({ status: ScopedRequestStatus.Ok, count: 1 });
        await flush();
        assert.equal(outputs.length, afterDispose);
    } finally {
        console.error = origError;
        controller.dispose();
        EventMgr.instance.offTarget(listener);
    }
});
