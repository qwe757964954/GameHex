import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    BIGMAP_BASE_BG_ART, BIGMAP_BASE_FALLBACK_ART, BIGMAP_CONCEPT_ROOT, BIGMAP_STAMINA_ART,
    BIGMAP_TILED_BG_ART,
} from '../assets/script/app/bigmap/application/BigMapArtCatalog';
import { assetPath } from './helpers/asset-paths';

const root = assetPath(BIGMAP_CONCEPT_ROOT);

test('体力图标保持真实透明通道，且已通过 Cocos 导入', () => {
    // 2026-11-27：接稿溯源清单 `image/sources.json` 与 `concept/manifest.json` 已清出资源目录（零运行时消费）。
    // 概念 UI 件只剩 stamina —— 它被资源图标兜底复用，通道被误导出成 RGB 会直接出黑底。
    // 2026-11-30：`concept/ui/` 中间层已拍平，14 张 UI 件直接挂在 `concept/`，弹窗 17 张在 `concept/popup/`。
    const file = join(root, 'stamina.png');
    const bytes = readFileSync(file);
    // PNG IHDR 颜色类型：6 = RGBA。
    assert.equal(bytes[25], 6, `${file} 必须是 RGBA PNG`);
    assert.ok(existsSync(`${file}.meta`), `${file} 未经 Cocos 导入`);
});

test('实际配置建筑与所有运行时图标均有资源，自动图集只放在最外层', () => {
    // 通用建筑兜底图放在 resources 下（不走 concept 目录）。
    assert.equal(BIGMAP_BASE_FALLBACK_ART, 'image/buildings/camp_outpost');
    // 2026-11-12：`BIGMAP_UI_KEYS` 那 8 张（header/detail/button/tab_*/badge/plot/home）零消费，
    // 已从加载链摘除并**连 PNG 一起删**；只剩 `stamina` 还被资源图标兜底用 —— 就钉这一张。
    assert.equal(BIGMAP_STAMINA_ART, `${BIGMAP_CONCEPT_ROOT}/stamina`);
    assert.ok(existsSync(assetPath(`${BIGMAP_STAMINA_ART}.png`)), BIGMAP_STAMINA_ART);
    // 2026-11-26 第三刀：`sprites/` 整目录删除（item 表 18501-18504 已改指 `concept/top_*`，
    // 顶栏金币改绑 `top_coin`）—— 资源图标兜底与顶栏同源，钉这 5 张，删一张就集体失图。
    for (const name of ['top_grain', 'top_wood', 'top_iron', 'top_coin', 'top_stamina', 'top_stamina_blue']) {
        assert.ok(existsSync(join(root, `${name}.png`)), name);
    }
    assert.ok(existsSync(join(root, 'auto-atlas.pac')));
    assert.ok(existsSync('assets/bundles/bigmap/image/design/auto-atlas.pac'));
    assert.equal(existsSync(join(root, 'popup', 'auto-atlas.pac')), false);
});

test('基地整幅背景与平铺沙地位于 image 根目录，独立采样', () => {
    // 2026-11-27 接入「主基地地图」：它是**有构图**的整幅图（中央空沙地 + 四周边框装饰），
    // 只能 SIMPLE 铺一次；一旦被当成 `bigMapBG` 平铺，四个角的废弃车/仙人掌会重复四份。
    assert.notEqual(BIGMAP_BASE_BG_ART, BIGMAP_TILED_BG_ART);
    for (const art of [`${BIGMAP_BASE_BG_ART}.jpg`, `${BIGMAP_TILED_BG_ART}.png`]) {
        assert.match(art, /^image\/[^/]+$/);
        const file = `assets/bundles/bigmap/${art}`;
        assert.ok(existsSync(file), file);
        assert.ok(existsSync(`${file}.meta`), `${file} 未经 Cocos 导入`);
    }
    assert.equal(existsSync('assets/bundles/bigmap/image/auto-atlas.pac'), false);
});

test('BigMapPage.prefab：BaseMap 夹在 BaseGround 与地皮之间，且配成 SIMPLE', () => {
    const prefab = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8'));
    const nodeIndex = prefab.findIndex((item: any) => item?.__type__ === 'cc.Node' && item._name === 'BaseMap');
    assert.ok(nodeIndex > 0, 'BaseMap 节点缺失：整幅主基地图就没有落脚点');
    const node = prefab[nodeIndex];
    const components = (node._components ?? []).map((ref: any) => prefab[ref.__id__]);
    const sprite = components.find((comp: any) => comp?.__type__ === 'cc.Sprite');
    assert.ok(sprite, 'BaseMap 上必须挂 cc.Sprite（运行时只赋 spriteFrame）');
    // `_type` 0 = SIMPLE；2 = TILED 会把四角装饰重复四份。
    assert.equal(sprite._type, 0);
    assert.equal(sprite._isTrimmedMode, false);
    assert.equal(node._layer, 33554432, 'UI_2D，否则整层不渲染');

    // 渲染顺序 = `_children` 顺序：沙地 → 整幅图 → 地皮 → 摆放松手预览。
    const content = prefab.find((item: any) => item?.__type__ === 'cc.Node' && item._name === 'BaseContent');
    const children = (content._children ?? []).map((ref: any) => prefab[ref.__id__]._name);
    assert.deepEqual(children.slice(0, 5), ['BaseGround', 'BaseMap', 'SelectionLayer', 'BasePlots', 'PlotGhost']);

    // 脚本绑定必须指向**组件**（指向节点会让运行时拿到 cc.Node，`sprite.spriteFrame = ...` 静默失效）。
    const script = prefab.find((item: any) => item?.plotTemplate !== undefined && item?.background !== undefined);
    assert.ok(script, '没找到 BigMapBaseView 组件');
    const target = prefab[script.baseMap.__id__];
    assert.equal(target.__type__, 'cc.Sprite');
    assert.equal(target.node.__id__, nodeIndex);
});

test('大地图行动力用蓝闪电（top_stamina_blue），与领地资源栏的黄闪电（item 18505 → top_stamina）分开', () => {
    // 2026-12-18 用户口径：大地图的行动力用蓝闪电图标，和领地的区分开来。
    const blue = join(root, 'top_stamina_blue.png');
    const yellow = join(root, 'top_stamina.png');
    for (const file of [blue, yellow]) {
        assert.ok(existsSync(file), file);
        assert.ok(existsSync(`${file}.meta`), `${file} 未经 Cocos 导入`);
        assert.equal(readFileSync(file)[25], 6, `${file} 必须保留 RGBA 透明通道`);
    }
    const frameOf = (png: string) => JSON.parse(readFileSync(`${png}.meta`, 'utf8')).subMetas.f9941.uuid as string;
    const blueFrame = frameOf(blue);
    const yellowFrame = frameOf(yellow);
    assert.notEqual(blueFrame, yellowFrame, '两张闪电必须是独立资产，不能覆盖领地那张');

    // 领地口径：item 18505 的 icon 仍是黄闪电（resBarIconSpritePath 按它出领地资源栏）。
    const itemRows = JSON.parse(readFileSync('assets/remoteRef/item.json', 'utf8')) as { resId: number; icon?: string }[];
    assert.equal(itemRows.find((row) => row.resId === 18505)?.icon, 'image/concept/top_stamina',
        '领地行动力图标不能跟着大地图改蓝');

    const staminaIconOf = (objects: any[], nodeName: string) => {
        const nodeIndex = objects.findIndex((item: any) => item?.__type__ === 'cc.Node' && item._name === nodeName);
        assert.ok(nodeIndex > 0, `${nodeName} 缺失`);
        const sprite = (objects[nodeIndex]._components ?? [])
            .map((ref: any) => objects[ref.__id__])
            .find((comp: any) => comp?.__type__ === 'cc.Sprite');
        assert.ok(sprite, `${nodeName} 缺 cc.Sprite`);
        return { uuid: sprite._spriteFrame.__uuid__, sizeMode: sprite._sizeMode };
    };
    // 大地图两处行动力图标都换蓝图：顶栏（HudTopBar 实例的 Stamina 槽，slot3）+ 城池弹窗 StaminaIcon；
    // 新图 100×100，必须 CUSTOM（0）按节点尺寸（32×40 / 32×37）出图，不能被原图尺寸撑大。
    const hud = JSON.parse(readFileSync(assetPath('ui/common/HudTopBar.prefab'), 'utf8')) as any[];
    const hudFileIdOwner = new Map<string, any>();
    for (const item of hud) {
        const ref = item && (item._prefab ?? item.__prefab);
        const fileId = ref && hud[ref.__id__]?.fileId;
        if (fileId) hudFileIdOwner.set(fileId, item);
    }
    const page = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapPage.prefab', 'utf8')) as any[];
    const hudUuid = JSON.parse(readFileSync(assetPath('ui/common/HudTopBar.prefab.meta'), 'utf8')).uuid;
    const hudInfo = page.find((item: any) => item.__type__ === 'cc.PrefabInfo' && item.asset?.__uuid__ === hudUuid);
    assert.ok(hudInfo, 'BigMapPage 必须嵌套 HudTopBar 公共件');
    const hudInstance = page[hudInfo.instance.__id__] as { propertyOverrides?: { __id__: number }[] };
    const slotOverride = (slotName: string, prop: string): any => {
        const hits = (hudInstance.propertyOverrides ?? [])
            .map((ref) => page[ref.__id__])
            .filter((override: any) => {
                const owner = hudFileIdOwner.get((page[override.targetInfo.__id__].localID ?? [])[0]);
                return owner?.node && hud[owner.node.__id__]._name === slotName && override.propertyPath?.[0] === prop;
            });
        assert.equal(hits.length, 1, `BigMapPage 应覆写 ${slotName}.${prop}`);
        return hits[0].value;
    };
    const hudSlotIconSprite = (slotName: string): any => {
        const slotNode = hud.find((item: any) => item?.__type__ === 'cc.Node' && item._name === slotName);
        assert.ok(slotNode, `HudTopBar 缺少 ${slotName}`);
        const iconNode = slotNode._children.map((ref: any) => hud[ref.__id__]).find((item: any) => item._name === 'Icon');
        assert.ok(iconNode, `${slotName} 缺少 Icon`);
        const sprite = iconNode._components.map((ref: any) => hud[ref.__id__]).find((item: any) => item.__type__ === 'cc.Sprite');
        assert.ok(sprite, `${slotName}/Icon 缺 cc.Sprite`);
        return sprite;
    };
    const staminaSprite = hudSlotIconSprite('Res3');
    assert.deepEqual(
        { uuid: slotOverride('Res3', 'iconOverride').__uuid__, sizeMode: staminaSprite._sizeMode },
        { uuid: blueFrame, sizeMode: 0 }, '顶栏行动力要用蓝闪电');
    const cityPopup = JSON.parse(readFileSync('assets/bundles/bigmap/ui/BigMapCityPopup.prefab', 'utf8'));
    assert.deepEqual(staminaIconOf(cityPopup, 'StaminaIcon'), { uuid: blueFrame, sizeMode: 0 }, '城池弹窗行动力也要蓝闪电');
});
