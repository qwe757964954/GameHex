import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { STORE_CHEST_ROWS, STORE_GOODS_ROWS, STORE_GIFT_ROW, STORE_GOLD_ROWS, STORE_SILVER_ROWS } from '../assets/script/app/store/StoreShopTable';

/**
 * 护栏：商城 5 个分段页的 `@property` 绑定必须与**卡数 / 节点名 / 类型**对得上。
 *
 * 为什么值得单独锁：段页已经不再按节点名查节点（去掉了 `getChildByName` + `getComponent`），
 * 一旦某个字段没绑、绑到同名兄弟、或绑成 `Node` 而不是 `Label`，运行时**一条报错都没有**
 * —— 表现只是「某张卡文案没刷新 / 图标不动」。这些断言是唯一能在不动引擎的情况下发现它的判据。
 *
 * 契约表 `tests/fixtures/store-section-bindings.json` 同时被离线绑定脚本
 * `tmp/_store_bind_cards.mjs` 使用，两处不会漂移。
 */

const FIXTURE = 'tests/fixtures/store-section-bindings.json';

interface IRef { readonly __id__: number }
interface IObj {
    readonly __type__?: string;
    readonly __id__?: number;
    readonly _name?: string;
    readonly _children?: readonly IRef[];
    readonly _components?: readonly IRef[];
    readonly node?: IRef;
    readonly [key: string]: unknown;
}
interface ICardSpec {
    readonly component: string;
    readonly paths: readonly string[];
    readonly props: Readonly<Record<string, readonly [string, string]>>;
    readonly arrays?: Readonly<Record<string, readonly string[]>>;
    readonly without?: Readonly<Record<string, readonly string[]>>;
}
interface ISectionSpec {
    readonly prefab: string;
    readonly page: {
        readonly arrays?: Readonly<Record<string, readonly string[]>>;
        readonly singles?: Readonly<Record<string, string>>;
    };
    readonly cards: ICardSpec;
}
interface ISpec { readonly sections: readonly ISectionSpec[] }

const SPEC = JSON.parse(readFileSync(FIXTURE, 'utf8')) as ISpec;

const TS_DIR = 'assets/script/app/store';
const KEYS_B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** `.ts.meta` 的 uuid → prefab 里的压缩 cid（36 位去 dash → 32 hex，前 5 保留，其余每 3 hex → 2 base64）。 */
function cidOf(script: string): string {
    const uuid = (JSON.parse(readFileSync(`${TS_DIR}/${script}.ts.meta`, 'utf8')) as { uuid: string }).uuid;
    const hex = uuid.replace(/-/g, '');
    let cid = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const v = parseInt(hex.slice(i, i + 3), 16);
        cid += KEYS_B64[v >> 6]! + KEYS_B64[v & 63]!;
    }
    return cid;
}

/** 段表给出的卡数 —— 绑定数组的长度必须与它一致，否则界面上会少卡或多出没有数据的空卡。 */
const EXPECTED_CARDS: Readonly<Record<string, number>> = {
    StoreGemBox: STORE_CHEST_ROWS.length,
    StoreLevelGift: 1,
    StoreGold: STORE_GOLD_ROWS.length,
    StoreSilver: STORE_SILVER_ROWS.length,
    StoreGoods: STORE_GOODS_ROWS.length,
};

/** 段表里 reward 槽位数，关卡礼包的图标数组按它来。 */
const EXPECTED_REWARDS = STORE_GIFT_ROW.rewards.length;

for (const section of SPEC.sections) {
    const name = section.prefab.split('/').pop()!.replace('.prefab', '');
    const data = JSON.parse(readFileSync(section.prefab, 'utf8')) as IObj[];
    const rootIdx = (data[0].data as IRef).__id__;
    const nodeAt = (path: string): number => {
        let cur = path.startsWith('/') ? rootIdx : rootIdx;
        const segments = (path.startsWith('/') ? path.slice(1) : path).split('/');
        for (const segment of segments) {
            cur = (data[cur]._children ?? []).map((ref) => ref.__id__).find((id) => data[id]._name === segment)!;
            assert.notEqual(cur, undefined, `${name}: 找不到节点 ${path}`);
        }
        return cur;
    };
    const compOn = (nodeIdx: number, type: string): number => (data[nodeIdx]._components ?? [])
        .map((ref) => ref.__id__).find((id) => data[id].__type__ === type)!;

    test(`${name}：卡组件落在每张卡上，数量与段表一致`, () => {
        const cardCid = cidOf(section.cards.component);
        assert.equal(section.cards.paths.length, EXPECTED_CARDS[name], `${name} 契约表卡数应等于段表`);
        const boundPaths = section.page.arrays
            ? Object.values(section.page.arrays)[0]!.length
            : Object.values(section.page.singles ?? {}).length;
        assert.equal(boundPaths, EXPECTED_CARDS[name], `${name} 段页绑的卡数与段表不一致`);
        for (const path of section.cards.paths) {
            const nodeIdx = nodeAt(path);
            const compIdx = compOn(nodeIdx, cardCid);
            assert.notEqual(compIdx, undefined, `${name}: ${path} 上缺 ${section.cards.component}`);
            assert.equal(data[compIdx].node?.__id__, nodeIdx, `${name}: ${path} 的组件 node 反向不一致`);
        }
    });

    test(`${name}：每张卡的零件引用都绑到正确的节点与类型`, () => {
        for (const cardPath of section.cards.paths) {
            const cardIdx = nodeAt(cardPath);
            const compIdx = compOn(cardIdx, cidOf(section.cards.component));
            const skip = new Set((section.cards.without ?? {})[cardPath] ?? []);
            for (const [prop, [path, type]] of Object.entries(section.cards.props)) {
                if (skip.has(prop)) {
                    assert.equal(data[compIdx][prop], undefined, `${name}: ${cardPath}.${prop} 应保持未绑`);
                    continue;
                }
                const ref = data[compIdx][prop] as IRef | undefined;
                assert.ok(ref && typeof ref.__id__ === 'number', `${name}: ${cardPath}.${prop} 没绑`);
                const target = data[ref!.__id__];
                const want = path ? path.split('/').pop()! : cardPath.split('/').pop()!;
                if (type === 'node') {
                    assert.equal(target.__type__, 'cc.Node', `${name}: ${cardPath}.${prop} 应绑节点`);
                    assert.equal(target._name, want, `${name}: ${cardPath}.${prop} 绑到了 ${target._name}`);
                } else {
                    assert.equal(target.__type__, type, `${name}: ${cardPath}.${prop} 应绑 ${type}，实绑 ${target.__type__}`);
                    assert.equal(data[target.node!.__id__]._name, want, `${name}: ${cardPath}.${prop} 的宿主节点不是 ${want}`);
                }
            }
            for (const [prop, paths] of Object.entries(section.cards.arrays ?? {})) {
                const refs = data[compIdx][prop] as IRef[];
                assert.equal(refs.length, paths.length, `${name}: ${cardPath}.${prop} 项数不对`);
                refs.forEach((ref, slot) => {
                    const target = data[ref.__id__];
                    const want = paths[slot].split('/').pop()!;
                    assert.equal(target.__type__, 'cc.Sprite', `${name}: ${cardPath}.${prop}[${slot}] 应绑 Sprite`);
                    assert.equal(data[target.node!.__id__]._name, want, `${name}: ${cardPath}.${prop}[${slot}] 绑到了 ${want} 之外的节点`);
                });
            }
        }
        const arrays = section.cards.arrays;
        if (arrays) {
            assert.equal(arrays.rewardIcons?.length, EXPECTED_REWARDS, `${name}: 奖励图标槽位数与奖励表不一致`);
            assert.equal(arrays.rewardFrames?.length, EXPECTED_REWARDS, `${name}: 奖励品质框槽位数与奖励表不一致`);
        }
    });

    test(`${name}：段页上的卡组引用顺序与段表一致`, () => {
        const pageCid = cidOf('StoreSectionPage');
        const pageIdx = compOn(rootIdx, pageCid);
        assert.notEqual(pageIdx, undefined, `${name}: 根节点缺 StoreSectionPage`);
        const cardCid = cidOf(section.cards.component);
        for (const [prop, paths] of Object.entries(section.page.arrays ?? {})) {
            const refs = data[pageIdx][prop] as IRef[];
            assert.equal(refs.length, paths.length, `${name}: 段页 ${prop} 项数不对`);
            refs.forEach((ref, slot) => {
                const target = data[ref.__id__];
                assert.equal(target.__type__, cardCid, `${name}: 段页 ${prop}[${slot}] 不是 ${section.cards.component}`);
                const host = data[target.node!.__id__];
                assert.equal(host._name, paths[slot].split('/').pop()!, `${name}: 段页 ${prop}[${slot}] 顺序错位`);
            });
        }
        for (const [prop, path] of Object.entries(section.page.singles ?? {})) {
            const ref = data[pageIdx][prop] as IRef | undefined;
            assert.ok(ref && typeof ref.__id__ === 'number', `${name}: 段页 ${prop} 没绑`);
            const target = data[ref!.__id__];
            assert.equal(target.__type__, cardCid, `${name}: 段页 ${prop} 不是 ${section.cards.component}`);
            assert.equal(data[target.node!.__id__]._name, path.split('/').pop()!, `${name}: 段页 ${prop} 绑错了节点`);
        }
    });
}

test('段页与卡组件都不再按节点名/类型现查节点', () => {
    const scripts = [
        'StoreSectionPage',
        'StoreChestCard',
        'StoreGiftCard',
        'StoreGoldCard',
        'StoreSilverCard',
        'StoreGoodsCard',
    ];
    for (const script of scripts) {
        const raw = readFileSync(`${TS_DIR}/${script}.ts`, 'utf8');
        const code = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
        assert.ok(!/getChildByName/.test(code), `${script} 又出现了 getChildByName（应按 @property 绑定取节点）`);
        assert.ok(!/\.getComponent[<(]/.test(code), `${script} 又出现了 getComponent（应直接绑组件引用）`);
        assert.ok(!/\.getComponentInChildren[<(]/.test(code), `${script} 又出现了 getComponentInChildren`);
    }
});
