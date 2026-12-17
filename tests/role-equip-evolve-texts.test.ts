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

const PROJECT_ROOT = process.cwd();
const PREFAB = 'assets/bundles/main-pages/ui/Role/EquipEvolve.prefab';
const PAGE_SRC = 'assets/script/app/role/EquipEvolvePage.ts';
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

/** 取一个实例方法的方法体源码（到下一个「同级或更外层缩进的花括号收尾」为止）。 */
function methodBody(src: string, name: string): string {
    const start = src.indexOf(`private async ${name}(`);
    assert.ok(start >= 0, `源码里找不到 ${name}`);
    const open = src.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < src.length; i += 1) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') {
            depth -= 1;
            if (depth === 0) return src.slice(open, i + 1);
        }
    }
    throw new Error(`${name} 方法体没闭合`);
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

test('字特效与行为同向：等级 +1 播 LevelUp，品阶 +1 播 RankUp', () => {
    const src = readFileSync(join(PROJECT_ROOT, PAGE_SRC), 'utf8');
    // 等级：`CmdEquipUpLevelReqMsg` / `CmdEquipUpLevelAllReqMsg` 两处
    const single = methodBody(src, 'onBuildClick');
    const all = methodBody(src, 'onBuildAllClick');
    const quality = methodBody(src, 'onUpClick');
    assert.ok(single.includes('CmdEquipUpLevelReqMsg'), 'onBuildClick 必须是等级接口');
    assert.ok(single.includes('UI_UPGRADE_ANIMATION.LevelUp'), '等级 +1 要播「升级」字特效');
    assert.ok(!single.includes('UI_UPGRADE_ANIMATION.RankUp'), '等级 +1 不该播「升阶」');
    assert.ok(all.includes('CmdEquipUpLevelAllReqMsg'), 'onBuildAllClick 必须是一键等级接口');
    assert.ok(all.includes('UI_UPGRADE_ANIMATION.LevelUp'), '一键升级同样播「升级」');
    assert.ok(quality.includes('CmdEquipUpQualityReqMsg'), 'onUpClick 必须是品阶接口');
    assert.ok(quality.includes('UI_UPGRADE_ANIMATION.RankUp'), '品阶 +1 要播「升阶」字特效');
    assert.ok(!quality.includes('UI_UPGRADE_ANIMATION.LevelUp'), '品阶 +1 不该播「升级」');
});

test('帮助提示按新口径：升级提基础属性、强化提品阶', () => {
    const src = readFileSync(join(PROJECT_ROOT, PAGE_SRC), 'utf8');
    assert.ok(src.includes('装备升级可提升基础属性，强化可提升品阶并解锁更多附加洗炼词条'),
        '帮助文案要与按钮文案同向（老文案是「装备强化可提升基础属性，升品可提升品阶…」）');
});
