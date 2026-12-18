/**
 * 装备锻造页「升级 / 强化」文案与图标同向守卫（纯读 prefab JSON + 源码，零 `cc`）。
 *
 * ## 为什么要有这条
 *
 * 2026-12-09 用户截图报「现在装备的升级和强化的图标和文案用反了」：
 * 等级 +1 那页（`Strengthen`）的按钮写着「强化 / 一键强化」、页签配锤子图标；
 * 品阶 +1 那页（`Upgrade`）的按钮写着「升级」、页签配向上箭头。
 *
 * 口径（本批定稿）：
 *
 * | 行为 | 接口 | 页签 `TabHero` | 文案 | 页签图标 |
 * | :--- | :--- | :--- | :--- | :--- |
 * | 等级 +1 | `CmdEquipUpLevelReqMsg` | `Strengthen`（左，153） | **升级 / 一键升级** | `tab_upgrade_*`（箭头） |
 * | 品阶 +1 | `CmdEquipUpQualityReqMsg` | `Upgrade`（右，10） | **强化** | `tab_strengthen_*`（锤子） |
 *
 * 这一对的错法**完全静默**：不报错、单测全绿，只有人眼看截图才发现 —— 所以要钉死。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';
import { NetRequestStatus } from '../assets/script/core/types/NetResult';
import * as RoleActions from '../assets/script/app/role/RoleActions';
import { RoleEvent, RoleIntent } from '../assets/script/app/role/RoleEvents';
import * as RoleTypes from '../assets/script/app/role/RoleTypes';
import { ROLE_TEXTS } from '../assets/script/app/role/RoleTexts';

const PROJECT_ROOT = process.cwd();
const PREFAB = 'assets/bundles/main-pages/ui/Role/EquipEvolve.prefab';
const TABBAR_DIR = 'assets/bundles/main-pages/image/tabbar';

type PrefabDoc = Array<Record<string, any>>;

function loadPrefab(relPath: string): PrefabDoc {
    return JSON.parse(readFileSync(join(PROJECT_ROOT, relPath), 'utf8'));
}

/** 按「父 → 子」名字链取节点（根节点是 prefab 的 `EquipEvolve`）。 */
function nodeByPath(doc: PrefabDoc, path: string): Record<string, any> {
    const parts = path.split('/');
    let cur = doc.findIndex(o => o.__type__ === 'cc.Node' && o._name === parts[0] && !o._parent);
    assert.ok(cur >= 0, `找不到根节点 ${parts[0]}`);
    for (const name of parts.slice(1)) {
        const children: Array<{ __id__: number }> = doc[cur]._children ?? [];
        const next = children.map(ref => doc[ref.__id__]).find(child => child?._name === name);
        assert.ok(next, `${path} 里缺子节点 ${name}`);
        cur = doc.indexOf(next);
    }
    return doc[cur];
}

function compOf(doc: PrefabDoc, node: Record<string, any>, type: string): Record<string, any> | undefined {
    const idx = doc.indexOf(node);
    return (doc[idx]._components ?? [])
        .map((ref: { __id__: number }) => doc[ref.__id__])
        .find((comp: Record<string, any>) => comp?.__type__ === type);
}

function labelText(doc: PrefabDoc, path: string): string {
    const comp = compOf(doc, nodeByPath(doc, path), 'cc.Label');
    assert.ok(comp, `${path} 上没有 cc.Label`);
    return comp!._string;
}

function spriteUuidOfAsset(asset: string): string {
    const meta = JSON.parse(readFileSync(join(PROJECT_ROOT, TABBAR_DIR, `${asset}.png.meta`), 'utf8'));
    return meta.subMetas.f9941.uuid;
}

function iconUuid(doc: PrefabDoc, path: string): string {
    const comp = compOf(doc, nodeByPath(doc, path), 'cc.Sprite');
    assert.ok(comp, `${path} 上没有 cc.Sprite`);
    return comp!._spriteFrame.__uuid__;
}

function loadEvolvePage() {
    const tips: string[] = [];
    const { exports, unresolved } = loadTsModule<{ EquipEvolvePage: new () => Record<string, any> }>(
        'assets/script/app/role/EquipEvolvePage.ts',
        {
            modules: {
                cc: ccStub(),
                '/PopupBase': { PopupBase: class { popupOpenContext = null; } },
                '/AudioMgr': { AudioMgr: { instance: { playSound: async () => true } } },
                '/RedDot': { RedDot: class {} },
                '/EventMgr': { EventMgr: { instance: { on() {}, off() {}, emit() {} } } },
                '/FW': { FW: { showTip: (text: string) => tips.push(text) } },
                '/ResConst': { GAME_AUDIO: { upgradeSuccess: 'upgradeSuccess' } },
                '/common/UiUpgradeFx': { UiUpgradeFx: class { load() {} play() {} step() {} reset() {} } },
                '/common/UiUpgradeFxTable': { UI_UPGRADE_ANIMATION: { LevelUp: 'shengji', RankUp: 'shengjie', StarUp: 'shengxing' } },
                '/RoleActions': RoleActions,
                '/RoleEvents': { RoleEvent, RoleIntent },
                '/RoleTypes': RoleTypes,
                '/RoleTexts': { ROLE_TEXTS },
                '/RoleArtLoader': { loadRoleBagIconSprite: async () => null },
                '/itemdetail/ItemDetailArtLoader': { loadItemIconArt: async () => null },
                '/EquipWashPopup': { EquipWashPopup: { open() {} } },
                '/EquipEvolveAttrItem': { EquipEvolveAttrItem: class {} },
                '/EquipEvolveCostItem': { EquipEvolveCostItem: class {} },
                '/EquipEvolveSlotItem': { EquipEvolveSlotItem: class {} },
                '/RequestGuard': { NetRequestStatus },
            },
        },
    );
    assert.deepEqual(unresolved, [], '漏桩会让用例测空气');
    return { page: new exports.EquipEvolvePage(), tips };
}

// ============================================================
// 一、页签：等级页是「升级 + 箭头」，品阶页是「强化 + 锤子」
// ============================================================

test('页签文案：左（TabHero）= 升级，右（TabForge）= 强化', () => {
    const doc = loadPrefab(PREFAB);
    assert.equal(labelText(doc, 'EquipEvolve/TabBarBg/TabHero/Label'), '升级');
    assert.equal(labelText(doc, 'EquipEvolve/TabBarBg/TabForge/Label'), '强化');
});

test('页签图标与文案同向：等级页用箭头 tab_upgrade_*，品阶页用锤子 tab_strengthen_*', () => {
    const doc = loadPrefab(PREFAB);
    for (const [icon, asset] of [['IconOn', 'tab_upgrade_on'], ['IconOff', 'tab_upgrade_off']] as const) {
        assert.equal(iconUuid(doc, `EquipEvolve/TabBarBg/TabHero/${icon}`), spriteUuidOfAsset(asset),
            `TabHero/${icon} 必须是 ${asset}（升级页给箭头）`);
    }
    for (const [icon, asset] of [['IconOn', 'tab_strengthen_on'], ['IconOff', 'tab_strengthen_off']] as const) {
        assert.equal(iconUuid(doc, `EquipEvolve/TabBarBg/TabForge/${icon}`), spriteUuidOfAsset(asset),
            `TabForge/${icon} 必须是 ${asset}（强化页给锤子）`);
    }
});

test('页签图标尺寸跟着资产走（箭头 56×50 / 锤子 48×52），换图不改尺寸会被拉变形', () => {
    const doc = loadPrefab(PREFAB);
    const sizeOf = (path: string): [number, number] => {
        const ui = compOf(doc, nodeByPath(doc, path), 'cc.UITransform');
        assert.ok(ui, `${path} 上没有 cc.UITransform`);
        return [ui!._contentSize.width, ui!._contentSize.height];
    };
    assert.deepEqual(sizeOf('EquipEvolve/TabBarBg/TabHero/IconOn'), [56, 50]);
    assert.deepEqual(sizeOf('EquipEvolve/TabBarBg/TabHero/IconOff'), [56, 50]);
    assert.deepEqual(sizeOf('EquipEvolve/TabBarBg/TabForge/IconOn'), [48, 52]);
    assert.deepEqual(sizeOf('EquipEvolve/TabBarBg/TabForge/IconOff'), [48, 52]);
});

// ============================================================
// 二、分页按钮：等级页「升级 / 一键升级」，品阶页「强化」
// ============================================================

test('等级页按钮文案是升级 / 一键升级（老文案「强化 / 一键强化」不许回来）', () => {
    const doc = loadPrefab(PREFAB);
    assert.equal(labelText(doc, 'EquipEvolve/PageStrengthen/BottomGroup/BuildBtn/Label'), '升级');
    assert.equal(labelText(doc, 'EquipEvolve/PageStrengthen/BottomGroup/BuildAllBtn/Label'), '一键升级');
});

test('品阶页按钮文案是强化，底部说明同步成「强化后的装备…」', () => {
    const doc = loadPrefab(PREFAB);
    assert.equal(labelText(doc, 'EquipEvolve/PageUpgrade/BottomGroup/UpBtn/Label'), '强化');
    const tip = labelText(doc, 'EquipEvolve/PageUpgrade/BottomGroup/TipLabel');
    assert.ok(tip.startsWith('强化后的装备'), `说明文案应改成「强化后的装备…」，实得 ${tip}`);
    assert.ok(!tip.includes('升级后的装备'), '「升级后的装备」是改前的错文案');
});

// ============================================================
// 三、字特效跟行为走：等级播 shengji(LevelUp)，品阶播 shengjie(RankUp)
// ============================================================

test('字特效与行为同向：等级 +1 通过升级端口并播 LevelUp，品阶 +1 通过品阶端口并播 RankUp', async () => {
    const { page } = loadEvolvePage();
    const protocols: unknown[] = [];
    const animations: string[] = [];
    page.currentGrowth = { baseId: 7 };
    page.refreshCurrentPart = async () => {};
    page.playGrowthSuccess = (animation: string) => animations.push(animation);
    page.port = {
        requestEquipLevel: async (baseId: number, caller: unknown) => {
            protocols.push(['level', baseId, caller === page]);
            return NetRequestStatus.Ok;
        },
        requestEquipLevelAll: async (caller: unknown) => {
            protocols.push(['levelAll', caller === page]);
            return NetRequestStatus.Ok;
        },
        requestEquipQuality: async (baseId: number, caller: unknown) => {
            protocols.push(['quality', baseId, caller === page]);
            return NetRequestStatus.Ok;
        },
    };
    await page.onBuildClick();
    await page.onBuildAllClick();
    await page.onUpClick();
    assert.deepEqual(protocols, [['level', 7, true], ['levelAll', true], ['quality', 7, true]]);
    assert.deepEqual(animations, ['shengji', 'shengji', 'shengjie']);

    const sent: unknown[] = [];
    const requester = {
        request: async (proto: string, payload: unknown) => {
            sent.push([proto, payload]);
            return NetRequestStatus.Ok;
        },
    };
    await RoleActions.requestEquipLevel(requester, 7, page);
    await RoleActions.requestEquipLevelAll(requester, page);
    await RoleActions.requestEquipQuality(requester, 7, page);
    assert.deepEqual(sent, [
        ['CmdEquipUpLevelReqMsg', { id: 7, type: 0 }],
        ['CmdEquipUpLevelAllReqMsg', {}],
        ['CmdEquipUpQualityReqMsg', { equipId: 7 }],
    ]);
});

test('帮助提示按新口径：升级提基础属性、强化提品阶', () => {
    const { page, tips } = loadEvolvePage();
    page.onHelpClick();
    assert.deepEqual(tips, [ROLE_TEXTS.equipGrowthHelp]);
    assert.equal(ROLE_TEXTS.equipGrowthHelp, '装备升级可提升基础属性，强化可提升品阶并解锁更多附加洗炼词条');
});
