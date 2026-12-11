import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

const PROJECT_ROOT = process.cwd();
const LEGACY_TAB_ASSETS = [
    'assets/resources/image/main/tab_bg_01.png',
    'assets/resources/image/main/tab_bg_01.png.meta',
    'assets/resources/image/main/tab_bg_02.png',
    'assets/resources/image/main/tab_bg_02.png.meta',
] as const;
const LEGACY_REFERENCES = [
    'tab_bg_01',
    'tab_bg_02',
    '01160154-423b-4b28-93b5-7464bbb81174',
    'b09f13ff-cf09-410b-988e-cc4ee0391fad',
] as const;

function filesUnder(directory: string): string[] {
    return readdirSync(join(PROJECT_ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) return filesUnder(path);
        return /\.(ts|prefab)$/.test(entry.name) ? [path] : [];
    });
}

test('主页页签改版后删除旧 tab_bg 资源和所有代码、Prefab 引用', () => {
    for (const path of LEGACY_TAB_ASSETS) {
        assert.equal(existsSync(join(PROJECT_ROOT, path)), false, `${path} should be deleted`);
    }

    const consumers = [
        ...filesUnder('assets/script/app'),
        ...filesUnder(assetPath('ui')),
    ];
    for (const path of consumers) {
        const source = readFileSync(join(PROJECT_ROOT, path), 'utf8');
        for (const reference of LEGACY_REFERENCES) {
            assert.equal(source.includes(reference), false, `${path} still references ${reference}`);
        }
    }
});

test('礼包、首充、限时活动和共用页签都接主页金色选中底板', () => {
    const navSelUuid = '5aa83ea4-4ad3-4935-9da7-c6081617404f@f9941';
    const gift = JSON.parse(readFileSync(
        join(PROJECT_ROOT, assetPath('ui/Gift/Gift.prefab')), 'utf8',
    )) as Array<Record<string, unknown>>;
    const giftBindings = gift.filter((item) => Object.prototype.hasOwnProperty.call(item, 'selectedFrame'));
    assert.equal(giftBindings.length, 3, '礼包三个大页签都要接主页选中图');
    for (const binding of giftBindings) {
        assert.deepEqual(binding.selectedFrame, { __uuid__: navSelUuid, __expectedType__: 'cc.SpriteFrame' });
    }

    const firstRecharge = JSON.parse(readFileSync(
        join(PROJECT_ROOT, assetPath('ui/FirstRecharge/FirstRecharge.prefab')), 'utf8',
    )) as Array<Record<string, unknown>>;
    const tierBindings = firstRecharge.filter((item) => Object.prototype.hasOwnProperty.call(item, 'selectedFrame'));
    assert.equal(tierBindings.length, 4, '首充四个档位都要接主页选中图');
    for (const binding of tierBindings) {
        assert.deepEqual(binding.selectedFrame, { __uuid__: navSelUuid, __expectedType__: 'cc.SpriteFrame' });
        assert.equal(binding.normalFrame, null);
    }

    const limitTimeAct = JSON.parse(readFileSync(
        join(PROJECT_ROOT, assetPath('ui/LimitTimeAct/LimitTimeAct.prefab')), 'utf8',
    )) as Array<Record<string, unknown>>;
    const limitTimeBinding = limitTimeAct.find((item) => Object.prototype.hasOwnProperty.call(item, 'selectedTabFrame'));
    assert.ok(limitTimeBinding, '限时活动页签必须在 prefab 上绑定选中底板');
    assert.deepEqual(limitTimeBinding!.selectedTabFrame, { __uuid__: navSelUuid, __expectedType__: 'cc.SpriteFrame' });

    const sharedTab = JSON.parse(readFileSync(
        join(PROJECT_ROOT, assetPath('ui/common/TabButton.prefab')), 'utf8',
    )) as Array<Record<string, unknown>>;
    const sharedBinding = sharedTab.find((item) => Object.prototype.hasOwnProperty.call(item, 'onBgFrame'));
    assert.ok(sharedBinding, '共用 TabButton 需要序列化选中态资源');
    assert.equal(sharedBinding!.offBgFrame, null);
    assert.deepEqual(sharedBinding!.onBgFrame, { __uuid__: navSelUuid, __expectedType__: 'cc.SpriteFrame' });
});

const TABBAR_DIR = 'assets/resources/image/main/tabbar';
const EXPECTED_BAR_HEIGHT = 115.27950310559007;

function tabbarSfUuid(name: string): string {
    return JSON.parse(readFileSync(join(PROJECT_ROOT, TABBAR_DIR, `${name}.png.meta`), 'utf8')).subMetas.f9941.uuid;
}

function loadPrefab(relPath: string): Array<Record<string, any>> {
    return JSON.parse(readFileSync(join(PROJECT_ROOT, relPath), 'utf8'));
}

function prefabNodeChild(doc: Array<Record<string, any>>, parent: Record<string, any>, name: string): Record<string, any> {
    const child = (parent._children ?? []).map((r: any) => doc[r.__id__]).find((n: any) => n?._name === name);
    assert.ok(child, `Missing child ${name} under ${parent._name}`);
    return child;
}

function prefabComp(doc: Array<Record<string, any>>, node: Record<string, any>, type: string): Record<string, any> | null {
    return (node._components ?? []).map((r: any) => doc[r.__id__]).find((c: any) => c?.__type__ === type) ?? null;
}

test('八个业务页统一按 CardUpgrade 底部页签规范并收敛资源到 tabbar 目录', () => {
    const removedAssets = [
        'assets/resources/image/main/tabbar_equipment',
        `${TABBAR_DIR}/tab_collection_normal.png`,
        `${TABBAR_DIR}/tab_collection_selected.png`,
        `${TABBAR_DIR}/tab_level_selected.png`,
        `${TABBAR_DIR}/tab_skin_normal.png`,
        `${TABBAR_DIR}/tab_skin_selected.png`,
        `${TABBAR_DIR}/tab_talent_normal.png`,
        `${TABBAR_DIR}/tab_talent_selected.png`,
        `${TABBAR_DIR}/tab_upgrade_normal.png`,
        `${TABBAR_DIR}/tab_upgrade_selected.png`,
        'assets/bundles/main-pages/image/role_forge/rl_forge_tab_bar.png',
        'assets/bundles/main-pages/image/role_forge/rl_forge_tab_forge_off.png',
        'assets/bundles/main-pages/image/role_forge/rl_forge_tab_forge_on.png',
        'assets/bundles/main-pages/image/role_forge/rl_forge_tab_off.png',
        'assets/bundles/main-pages/image/role_forge/rl_forge_tab_on.png',
        'assets/bundles/main-pages/image/carddetail/upgrade/bg_01.png',
        'assets/bundles/main-pages/image/carddetail/upgrade/btn_fanhui.png',
        'assets/resources/image/main/roleSkin/tab-skin-normal.png',
        'assets/resources/image/main/roleSkin/tab-skin-selected.png',
        'assets/resources/image/main/roleSkin/tab-talent-normal.png',
        'assets/resources/image/main/roleSkin/tab-talent-selected.png',
        'assets/resources/image/main/wall/back.png',
        'assets/resources/image/main/wall/skin-normal.png',
        'assets/resources/image/main/wall/skin-selected.png',
        'assets/resources/image/main/wall/upgrade-normal.png',
        'assets/resources/image/main/wall/upgrade-selected.png',
        'assets/resources/image/main/tower/back.png',
    ];
    for (const rel of removedAssets) {
        assert.equal(existsSync(join(PROJECT_ROOT, rel)), false, `${rel} 应已清理`);
    }

    const sfBg = tabbarSfUuid('tabbar_bg');
    const sfBack = tabbarSfUuid('tabbar_back');
    const sfTabOn = tabbarSfUuid('tab_bg_on');
    const sfTabOff = tabbarSfUuid('tab_bg_off');

    interface TabCheck {
        nodeName: string;
        rightOffset: number;
        text: string;
        iconNodeName?: string;
        iconAsset?: string;
        /** `bgOnOffNodes` 结构专用：选中态 / 未选中态各自的图标资产名（本批要求两页签不许互换）。 */
        iconAssetOn?: string;
        iconAssetOff?: string;
        iconSize?: [number, number];
        bgNodeName?: string;
        bgOnOffNodes?: boolean;
        tabAsset?: string;
        labelName: string;
        expectNonOverlap?: boolean;
    }
    interface PageSpec {
        prefab: string;
        findBar: (doc: Array<Record<string, any>>) => Record<string, any>;
        bgSpriteOn?: (doc: Array<Record<string, any>>, bar: Record<string, any>) => Record<string, any>;
        backName: string;
        tabs: TabCheck[];
    }

    const specs: PageSpec[] = [
        {
            prefab: 'assets/bundles/main-pages/ui/card/CardUpgrade.prefab',
            findBar: (d) => d.find((n) => n.__type__ === 'cc.Node' && n._name === 'TitleBar')!,
            backName: 'CloseBtn',
            tabs: [{
                nodeName: 'LevelTab', rightOffset: 10, text: '等级',
                iconNodeName: 'LevelEmblem', iconAsset: 'tab_level_on', iconSize: [96, 71],
                tabAsset: 'tab_bg_on', labelName: 'LevelTabLabel', expectNonOverlap: false,
            }],
        },
        {
            prefab: 'assets/bundles/main-pages/ui/Role/TabMilitiaTalent.prefab',
            findBar: (d) => prefabNodeChild(d, d[1], 'MenuBar'),
            bgSpriteOn: (d, bar) => prefabNodeChild(d, bar, 'Plate'),
            backName: 'BtnBack',
            tabs: [{
                nodeName: 'LevelTab', rightOffset: 10, text: '天赋',
                iconNodeName: 'LevelEmblem', iconAsset: 'tab_talent_on', iconSize: [52, 52],
                tabAsset: 'tab_bg_on', labelName: 'LevelTabLabel',
            }],
        },
        {
            prefab: 'assets/resources/ui/Wall/WallPage.prefab',
            findBar: (d) => prefabNodeChild(d, prefabNodeChild(d, d[1], 'Content'), 'Footer'),
            bgSpriteOn: (d, bar) => prefabNodeChild(d, bar, 'Background'),
            backName: 'Back',
            tabs: [
                {
                    nodeName: 'UpgradeTab', rightOffset: 153, text: '升级',
                    iconNodeName: 'TabIcon', iconAsset: 'tab_upgrade_on', iconSize: [56, 50],
                    tabAsset: 'tab_bg_on', labelName: 'TabLabel',
                },
                {
                    nodeName: 'SkinTab', rightOffset: 10, text: '皮肤',
                    iconNodeName: 'TabIcon', iconAsset: 'tab_skin_off', iconSize: [52, 52],
                    tabAsset: 'tab_bg_off', labelName: 'TabLabel',
                },
            ],
        },
        {
            prefab: 'assets/resources/ui/Treasure/TreasurePage.prefab',
            findBar: (d) => prefabNodeChild(d, prefabNodeChild(d, d[1], 'Layout'), 'Footer'),
            backName: 'Back',
            tabs: [{
                nodeName: 'Collection', rightOffset: 10, text: '藏品',
                iconNodeName: 'TabIcon', iconAsset: 'tab_collection_on', iconSize: [52, 52],
                tabAsset: 'tab_bg_on', labelName: 'Text',
            }],
        },
        {
            prefab: 'assets/resources/ui/Tower/TowerPage.prefab',
            findBar: (d) => prefabNodeChild(d, prefabNodeChild(d, d[1], 'Content'), 'Footer'),
            backName: 'Back',
            tabs: [{
                nodeName: 'LevelTab', rightOffset: 10, text: '防御塔',
                iconNodeName: 'TabIcon', iconAsset: 'tab_tower_on', iconSize: [52, 52],
                tabAsset: 'tab_bg_on', labelName: 'TagLabel',
            }],
        },
        {
            prefab: 'assets/bundles/main-pages/ui/card/MineUpgrade.prefab',
            findBar: (d) => prefabNodeChild(d, d[1], 'TabBarBg'),
            backName: 'BtnBack',
            tabs: [{
                nodeName: 'UpgradeTab', rightOffset: 10, text: '升级',
                iconNodeName: 'IconOn', iconAsset: 'tab_upgrade_on', iconSize: [56, 50],
                bgNodeName: 'BgOn', tabAsset: 'tab_bg_on', labelName: 'Label',
            }],
        },
        {
            prefab: 'assets/bundles/main-pages/ui/Role/EquipEvolve.prefab',
            findBar: (d) => prefabNodeChild(d, d[1], 'TabBarBg'),
            backName: 'BackBtn',
            tabs: [
                {
                    // 等级 +1 那页：文案「升级」，图标是向上箭头（tab_upgrade_*）。
                    nodeName: 'TabHero', rightOffset: 153, text: '升级',
                    bgOnOffNodes: true, iconSize: [56, 50], labelName: 'Label',
                    iconAssetOn: 'tab_upgrade_on', iconAssetOff: 'tab_upgrade_off',
                },
                {
                    // 品阶 +1 那页：文案「强化」，图标是锤子砸铁砧（tab_strengthen_*）。
                    nodeName: 'TabForge', rightOffset: 10, text: '强化',
                    bgOnOffNodes: true, iconSize: [48, 52], labelName: 'Label',
                    iconAssetOn: 'tab_strengthen_on', iconAssetOff: 'tab_strengthen_off',
                },
            ],
        },
        {
            prefab: 'assets/resources/ui/RoleSkin/RoleSkinPage.prefab',
            findBar: (d) => prefabNodeChild(d, d[1], 'Footer'),
            backName: 'Back',
            tabs: [
                {
                    nodeName: 'Talent', rightOffset: 153, text: '天赋',
                    iconNodeName: 'TabIcon', iconAsset: 'tab_talent_off', iconSize: [52, 52],
                    tabAsset: 'tab_bg_off', labelName: 'TabLabel',
                },
                {
                    nodeName: 'Skin', rightOffset: 10, text: '皮肤',
                    iconNodeName: 'TabIcon', iconAsset: 'tab_skin_on', iconSize: [52, 52],
                    tabAsset: 'tab_bg_on', labelName: 'TabLabel',
                },
            ],
        },
    ];

    for (const spec of specs) {
        const doc = loadPrefab(spec.prefab);
        const fileIds = new Set<string>();
        const compPrefabs = new Set<number>();
        doc.forEach((obj, idx) => {
            if (obj.__type__ === 'cc.Node') {
                for (const chRef of obj._children ?? []) {
                    assert.equal(doc[chRef.__id__]?._parent?.__id__, idx, `${spec.prefab} node[${idx}] ${obj._name} child parent mismatch`);
                }
                for (const cRef of obj._components ?? []) {
                    assert.equal(doc[cRef.__id__]?.node?.__id__, idx, `${spec.prefab} node[${idx}] ${obj._name} component node mismatch`);
                }
                const pi = doc[obj._prefab?.__id__];
                assert.equal(pi?.__type__, 'cc.PrefabInfo', `${spec.prefab} node[${idx}] missing PrefabInfo`);
                if (pi?.fileId) {
                    assert.equal(fileIds.has(pi.fileId), false, `${spec.prefab} duplicate fileId ${pi.fileId}`);
                    fileIds.add(pi.fileId);
                }
            } else if (obj?.node && obj.__prefab) {
                assert.equal(compPrefabs.has(obj.__prefab.__id__), false, `${spec.prefab} duplicate __prefab ${obj.__prefab.__id__}`);
                compPrefabs.add(obj.__prefab.__id__);
                const cpi = doc[obj.__prefab.__id__];
                assert.equal(cpi?.__type__, 'cc.CompPrefabInfo', `${spec.prefab} comp[${idx}] missing CompPrefabInfo`);
                if (cpi?.fileId) {
                    assert.equal(fileIds.has(cpi.fileId), false, `${spec.prefab} duplicate fileId ${cpi.fileId}`);
                    fileIds.add(cpi.fileId);
                }
            }
        });
        const bar = spec.findBar(doc);
        const barUi = prefabComp(doc, bar, 'cc.UITransform')!;
        assert.equal(barUi._contentSize.width, 720, `${spec.prefab} bar width`);
        assert.ok(Math.abs(barUi._contentSize.height - EXPECTED_BAR_HEIGHT) < 0.01, `${spec.prefab} bar height`);
        assert.equal(bar._layer, 33554432, `${spec.prefab} bar UI_2D`);

        const bgNode = spec.bgSpriteOn ? spec.bgSpriteOn(doc, bar) : bar;
        const bgSp = prefabComp(doc, bgNode, 'cc.Sprite')!;
        assert.equal(bgSp._spriteFrame.__uuid__, sfBg, `${spec.prefab} tabbar_bg`);
        assert.equal(bgSp._sizeMode, 0);
        assert.equal(bgSp._isTrimmedMode, false);

        const back = prefabNodeChild(doc, bar, spec.backName);
        const backUi = prefabComp(doc, back, 'cc.UITransform')!;
        const backW = prefabComp(doc, back, 'cc.Widget')!;
        const backSp = prefabComp(doc, back, 'cc.Sprite')!;
        const backBtn = prefabComp(doc, back, 'cc.Button')!;
        assert.deepEqual([backUi._contentSize.width, backUi._contentSize.height], [145, 105], `${spec.prefab} back size`);
        assert.equal(backW._alignFlags, 10, `${spec.prefab} back Widget LEFT|VC`);
        assert.equal(backW._left, 14, `${spec.prefab} back left`);
        assert.equal(backSp._spriteFrame.__uuid__, sfBack, `${spec.prefab} tabbar_back`);
        assert.equal(backSp._isTrimmedMode, false);
        assert.equal(backBtn._transition, 0);
        assert.equal(backBtn._target, null);

        for (const tabSpec of spec.tabs) {
            const tab = prefabNodeChild(doc, bar, tabSpec.nodeName);
            const tUi = prefabComp(doc, tab, 'cc.UITransform')!;
            const tW = prefabComp(doc, tab, 'cc.Widget')!;
            assert.deepEqual([tUi._contentSize.width, tUi._contentSize.height], [133, 101], `${spec.prefab} ${tabSpec.nodeName} size`);
            assert.deepEqual([tUi._anchorPoint.x, tUi._anchorPoint.y], [0.5, 0.5], `${spec.prefab} ${tabSpec.nodeName} anchor`);
            assert.equal(tW._alignFlags, 34, `${spec.prefab} ${tabSpec.nodeName} RIGHT|VC`);
            assert.equal(tW._right, tabSpec.rightOffset, `${spec.prefab} ${tabSpec.nodeName} right`);

            const tBtn = prefabComp(doc, tab, 'cc.Button');
            if (tBtn) {
                assert.equal(tBtn._transition, 0, `${spec.prefab} ${tabSpec.nodeName} button NONE`);
                assert.equal(tBtn._target, null, `${spec.prefab} ${tabSpec.nodeName} button target null`);
            }

            if (tabSpec.bgOnOffNodes) {
                assert.equal(prefabComp(doc, prefabNodeChild(doc, tab, 'BgOn'), 'cc.Sprite')!._spriteFrame.__uuid__, sfTabOn);
                assert.equal(prefabComp(doc, prefabNodeChild(doc, tab, 'BgOff'), 'cc.Sprite')!._spriteFrame.__uuid__, sfTabOff);
                for (const iconKey of ['IconOn', 'IconOff']) {
                    const iNode = prefabNodeChild(doc, tab, iconKey);
                    const iUi = prefabComp(doc, iNode, 'cc.UITransform')!;
                    const iSp = prefabComp(doc, iNode, 'cc.Sprite')!;
                    assert.deepEqual([iUi._contentSize.width, iUi._contentSize.height], tabSpec.iconSize, `${spec.prefab} ${tabSpec.nodeName}/${iconKey}`);
                    assert.equal(iNode._lpos.y, 17);
                    assert.equal(iSp._isTrimmedMode, false);
                    // 图标与文案必须同向：等级页给箭头、品阶页给锤子，两者互换即红
                    // （2026-12-09 第 171 批：用户报「升级和强化的图标和文案用反了」）。
                    const asset = iconKey === 'IconOn' ? tabSpec.iconAssetOn : tabSpec.iconAssetOff;
                    if (asset) {
                        assert.equal(iSp._spriteFrame.__uuid__, tabbarSfUuid(asset), `${spec.prefab} ${tabSpec.nodeName}/${iconKey} asset`);
                    }
                }
            } else {
                const bgTarget = tabSpec.bgNodeName ? prefabNodeChild(doc, tab, tabSpec.bgNodeName) : tab;
                const bgTsp = prefabComp(doc, bgTarget, 'cc.Sprite')!;
                assert.equal(bgTsp._spriteFrame.__uuid__, tabbarSfUuid(tabSpec.tabAsset!));
                assert.equal(bgTsp._isTrimmedMode, false);

                const iconNode = prefabNodeChild(doc, tab, tabSpec.iconNodeName!);
                const iconUi = prefabComp(doc, iconNode, 'cc.UITransform')!;
                const iconSp = prefabComp(doc, iconNode, 'cc.Sprite')!;
                assert.equal(iconSp._spriteFrame.__uuid__, tabbarSfUuid(tabSpec.iconAsset!));
                assert.equal(iconSp._isTrimmedMode, false);
                assert.deepEqual([iconUi._contentSize.width, iconUi._contentSize.height], tabSpec.iconSize);
                if (tabSpec.expectNonOverlap !== false) {
                    const iconBottom = iconNode._lpos.y - iconUi._anchorPoint.y * iconUi._contentSize.height;
                    assert.ok(iconBottom >= -11.5, `${spec.prefab} ${tabSpec.nodeName} icon bottom (${iconBottom}) overlaps label`);
                }
            }

            const lblNode = prefabNodeChild(doc, tab, tabSpec.labelName);
            const lblComp = prefabComp(doc, lblNode, 'cc.Label')!;
            assert.equal(lblNode._lpos.y, -25.5);
            assert.equal(lblComp._string, tabSpec.text);
            assert.equal(lblComp._fontSize, 24);
            assert.equal(lblComp._lineHeight, 28);
            assert.equal(lblComp._fontFamily, 'Microsoft YaHei');
            assert.equal(lblComp._enableWrapText, false);
            assert.equal(lblComp._enableOutline, true);
            assert.equal(lblComp._outlineWidth, 2);
            assert.deepEqual(lblComp._color, { __type__: 'cc.Color', r: 255, g: 254, b: 250, a: 255 });
        }
    }

    // WallPage state frame ordering matches WallPage.ts: [on, off, off, on]
    const wallDoc = loadPrefab('assets/resources/ui/Wall/WallPage.prefab');
    const wallComp = wallDoc.find((o) => o.__type__ === '96c87n8ee5Ea6fHMD63guXL')!;
    assert.deepEqual(
        wallComp.tabFrames.map((f: any) => f.__uuid__),
        [sfTabOn, sfTabOff, sfTabOff, sfTabOn],
    );
    assert.deepEqual(
        wallComp.tabIconFrames.map((f: any) => f.__uuid__),
        [tabbarSfUuid('tab_upgrade_on'), tabbarSfUuid('tab_upgrade_off'), tabbarSfUuid('tab_skin_off'), tabbarSfUuid('tab_skin_on')],
    );

    // Content panels above unified 115.28 bar never collide with the bottom bar
    const mineDoc = loadPrefab('assets/bundles/main-pages/ui/card/MineUpgrade.prefab');
    assert.ok(prefabComp(mineDoc, prefabNodeChild(mineDoc, mineDoc[1], 'UpgradePanel'), 'cc.Widget')!._bottom >= EXPECTED_BAR_HEIGHT - 0.01);
    const equipDoc = loadPrefab('assets/bundles/main-pages/ui/Role/EquipEvolve.prefab');
    assert.ok(prefabComp(equipDoc, prefabNodeChild(equipDoc, equipDoc[1], 'EquipList'), 'cc.Widget')!._bottom >= EXPECTED_BAR_HEIGHT - 0.01);
    const skinDoc = loadPrefab('assets/resources/ui/RoleSkin/RoleSkinPage.prefab');
    assert.ok(prefabComp(skinDoc, prefabNodeChild(skinDoc, prefabNodeChild(skinDoc, skinDoc[1], 'Detail'), 'SkinPanel'), 'cc.Widget')!._bottom >= EXPECTED_BAR_HEIGHT - 0.01);
    const towerDoc = loadPrefab('assets/resources/ui/Tower/TowerPage.prefab');
    assert.ok(prefabComp(towerDoc, prefabNodeChild(towerDoc, prefabNodeChild(towerDoc, towerDoc[1], 'Content'), 'RosterPanel'), 'cc.Widget')!._bottom >= EXPECTED_BAR_HEIGHT - 0.01);
    const treasureDoc = loadPrefab('assets/resources/ui/Treasure/TreasurePage.prefab');
    const treasureLayout = prefabNodeChild(treasureDoc, treasureDoc[1], 'Layout');
    assert.ok(prefabComp(treasureDoc, prefabNodeChild(treasureDoc, treasureLayout, 'Catalog'), 'cc.Widget')!._bottom >= EXPECTED_BAR_HEIGHT - 0.01);
    assert.ok(prefabComp(treasureDoc, prefabNodeChild(treasureDoc, treasureLayout, 'Detail'), 'cc.Widget')!._bottom >= EXPECTED_BAR_HEIGHT - 0.01);
});
