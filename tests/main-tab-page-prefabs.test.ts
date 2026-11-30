import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { MainTab, mainTabTarget } from '../assets/script/app/main/MainTabModel';
import { assetPath } from './helpers/asset-paths';

/**
 * 主界面每个 tab 是独立 prefab，`MainPageComposition.prepareViews` 用 `root.getComponent(X)`
 * 逐个探测「本页带的是哪个页面组件」。组件缺失时探测返回 null，组合层静默不挂控制器 ——
 * 表现是「点了没反应」，不会报错。本用例把这条结构不变量钉在 prefab 上：
 * 每页恰好带自己的页面组件、挂在根节点，且不夹带别页的组件。
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `.ts.meta` 的 uuid → 编辑器用的 23 位组件 cid（与 prefab 的 `__type__` 同口径）。 */
function cidOf(tsPath: string): string {
    const uuid = (JSON.parse(readFileSync(`${tsPath}.meta`, 'utf8')) as { uuid: string }).uuid.replace(/-/g, '');
    return uuid.slice(0, 5) + Array.from({ length: 9 }, (_, i) => {
        const value = parseInt(uuid.slice(5 + i * 3, 8 + i * 3), 16);
        return ALPHABET[value >> 6] + ALPHABET[value & 0x3f];
    }).join('');
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const load = (path: string): Raw[] => JSON.parse(readFileSync(path, 'utf8')) as Raw[];

function countType(objects: Raw[], cid: string): number {
    return objects.filter((object) => object?.__type__ === cid).length;
}

/** prefab 根节点：`_parent` 为 null 的那个 cc.Node。 */
function rootIndexOf(objects: Raw[]): number {
    const index = objects.findIndex((object) => object?.__type__ === 'cc.Node' && object._parent == null);
    assert.ok(index >= 0, 'prefab 里找不到根节点');
    return index;
}

/** 该脚本组件挂在哪个节点上（`MainPageComposition` 一律从根节点 `getComponent` 取）。 */
function hostIndexOf(objects: Raw[], cid: string): number {
    const found = objects.find((object) => object?.__type__ === cid);
    assert.ok(found, `prefab 里没有脚本组件 ${cid}`);
    assert.equal(typeof found.node?.__id__, 'number', '脚本组件缺宿主节点引用');
    return found.node.__id__ as number;
}

interface IPageCase {
    readonly tab: MainTab;
    readonly label: string;
    readonly script: string;
    /** 锁态页签拿不到 `mainTabTarget` 的路径，显式给出。 */
    readonly prefab?: string;
}

const PAGE_SCRIPTS: readonly IPageCase[] = [
    { tab: MainTab.Shop, label: '商店', script: 'assets/script/app/store/StorePage.ts' },
    { tab: MainTab.Hero, label: '英雄', script: 'assets/script/app/card/CardLineupPage.ts' },
    { tab: MainTab.Role, label: '角色', script: 'assets/script/app/role/RolePage.ts' },
    { tab: MainTab.Alliance, label: '联盟', script: 'assets/script/app/league/LeagueTabPage.ts', prefab: 'ui/League/LeagueTab.prefab' },
];

const MAIN_PAGE = 'assets/script/app/main/MainPage.ts';
const TERRITORY = 'assets/script/app/main/MainTerritoryMap.ts';

test('each main tab page prefab owns exactly its page component on the root node', () => {
    for (const page of PAGE_SCRIPTS) {
        const prefab = assetPath(page.prefab ?? `${(mainTabTarget(page.tab) as { path: string }).path}.prefab`);
        const objects = load(prefab);
        const root = rootIndexOf(objects);
        const own = cidOf(page.script);

        assert.equal(countType(objects, own), 1, `${page.label}页 ${prefab} 必须恰好挂一个自己的页面组件`);
        assert.equal(hostIndexOf(objects, own), root, `${page.label}页的页面组件必须在 prefab 根节点上（组合层用 root.getComponent 取）`);

        for (const other of PAGE_SCRIPTS) {
            if (other === page) continue;
            assert.equal(countType(objects, cidOf(other.script)), 0, `${page.label}页不应夹带${other.label}页组件`);
        }
        assert.equal(countType(objects, cidOf(MAIN_PAGE)), 0, `${page.label}页不应带 MainPage：HUD / 领地接线只在领地页成立`);
    }
});

test('territory page keeps MainPage on the root and mounts MainTerritoryMap as a nested prefab', () => {
    const objects = load(assetPath('ui/main/ArenaRoot.prefab'));
    const mainPage = cidOf(MAIN_PAGE);
    assert.equal(countType(objects, mainPage), 1, '领地页必须恰好挂一个 MainPage');
    assert.equal(hostIndexOf(objects, mainPage), rootIndexOf(objects), 'MainPage 必须在 ArenaRoot 根节点上，否则 prepareViews 取不到');

    for (const page of PAGE_SCRIPTS) {
        assert.equal(countType(objects, cidOf(page.script)), 0, `领地页不应夹带${page.label}页组件`);
    }

    const map = load(assetPath('ui/main/MainTerritoryMap.prefab'));
    const mapCid = cidOf(TERRITORY);
    assert.equal(countType(map, mapCid), 1, 'MainTerritoryMap.prefab 必须恰好挂一个 MainTerritoryMap');
    assert.equal(hostIndexOf(map, mapCid), rootIndexOf(map), 'MainTerritoryMap 必须在自己的 prefab 根节点上，root.getComponentInChildren 才取得到');

    const mapUuid = (JSON.parse(readFileSync(`${assetPath('ui/main/MainTerritoryMap.prefab')}.meta`, 'utf8')) as { uuid: string }).uuid;
    const nested = objects.filter((object) => object?.__type__ === 'cc.PrefabInfo' && object.asset?.__uuid__ === mapUuid);
    assert.ok(nested.length > 0, 'ArenaRoot 必须以嵌套 prefab 的形式挂 MainTerritoryMap（运行时 getComponentInChildren 的来源）');
});
