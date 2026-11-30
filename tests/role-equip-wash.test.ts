/**
 * 洗炼对比弹窗（`EquipWash.prefab`）的行组件绑定守卫。
 *
 * ## 为什么值得钉
 *
 * 行内子节点是 `Dot / Label / Line`，而 **`Dot` 自身也是一个 `cc.Label`**（内容 `●`，20×26）。
 * 弹窗以前按子节点名取 `Label`，一旦名字变了或漏绑，词条就会被写进圆点、真正的文字节点一直为空
 * —— 表现是「弹窗词条区空白」，**不报错、单测也测不出**。
 *
 * 现在每行只认 prefab 绑定的 `label`，所以「有没有绑、绑到哪个节点」必须在结构层钉死：
 * 只断言非 null 抓不到「label 指到 Dot」，还要断言**宿主节点名 + 父节点名**。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Cocos 的 uuid → 23 位压缩 cid（前 5 个 hex 原样保留，其余每 3 个 hex → 2 个 base64 字符）。 */
function compressUuid(uuid: string): string {
    const s = String(uuid).replace(/-/g, '');
    assert.equal(s.length, 32, `不是合法 uuid: ${uuid}`);
    let out = s.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(s[i], 16);
        const b = parseInt(s[i + 1], 16);
        const c = parseInt(s[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    node?: { __id__: number };
    _parent?: { __id__: number };
}

function cidOf(scriptFile: string): string {
    return compressUuid(JSON.parse(readFileSync(scriptFile, 'utf8')).uuid as string);
}

function loadPrefab(): IPrefabObject[] {
    return JSON.parse(readFileSync(assetPath('ui/Role/EquipWash.prefab'), 'utf8')) as IPrefabObject[];
}

/** 脚本组件字段里的 `{ __id__ }` 引用。 */
const refId = (value: unknown): number | null => {
    const ref = value as { __id__?: number } | null | undefined;
    return ref && typeof ref.__id__ === 'number' ? ref.__id__ : null;
};

test('洗炼 8 行都挂 EquipWashAttrItem，且 label 指向行内 `Label` 而不是装饰圆点 Dot', () => {
    const objects = loadPrefab();
    const itemCid = cidOf('assets/script/app/role/EquipWashAttrItem.ts.meta');
    const pageCid = cidOf('assets/script/app/role/EquipWashPopup.ts.meta');
    assert.notEqual(itemCid, pageCid, '两个脚本的 cid 撞了，多半是 meta 读错文件');

    const bad: string[] = [];
    let rows = 0;
    for (const object of objects) {
        if (object.__type__ !== itemCid) continue;
        rows += 1;
        const host = objects[object.node!.__id__];
        const listNode = objects[host._parent!.__id__];
        const where = `${listNode._name}/${host._name}#${rows}`;
        if (host._name !== 'item') bad.push(`${where} 组件没挂在 item 行上`);
        if (listNode._name !== 'NowAttrList' && listNode._name !== 'NextAttrList') {
            bad.push(`${where} 的父容器是 ${listNode._name}，不是 NowAttrList/NextAttrList`);
        }

        const labelId = refId((object as Record<string, unknown>).label);
        if (labelId === null) { bad.push(`${where} 的 label 没绑`); continue; }
        const labelComp = objects[labelId];
        if (labelComp.__type__ !== 'cc.Label') { bad.push(`${where} 的 label 指向 ${labelComp.__type__}`); continue; }
        const labelNode = objects[labelComp.node!.__id__];
        if (labelNode._name !== 'Label') bad.push(`${where} 的 label 指向了 ${labelNode._name}（圆点也是 Label）`);
        if (objects[labelNode._parent!.__id__] !== host) bad.push(`${where} 的 label 不在本行下面`);
    }

    assert.equal(rows, 8, '洗炼前后各 4 行，组件数量不对');
    assert.deepEqual(bad, []);
});

test('洗炼 4+4 行按顺序进了 nowAttrItems / nextAttrItems，旧容器字段已清除', () => {
    const objects = loadPrefab();
    const itemCid = cidOf('assets/script/app/role/EquipWashAttrItem.ts.meta');
    const pageCid = cidOf('assets/script/app/role/EquipWashPopup.ts.meta');
    const page = objects.find(object => object.__type__ === pageCid);
    assert.ok(page, 'prefab 里找不到 EquipWashPopup 组件');

    for (const [field, listName] of [['nowAttrItems', 'NowAttrList'], ['nextAttrItems', 'NextAttrList']] as const) {
        const list = (page as Record<string, unknown>)[field] as Array<{ __id__: number }> | undefined;
        assert.ok(Array.isArray(list), `${field} 应是数组（不是单个 Node）`);
        assert.equal(list.length, 4, `${field} 应有 4 行`);

        const owners = list.map(ref => {
            const item = objects[ref.__id__];
            assert.equal(item.__type__, itemCid, `${field} 里混进了非 EquipWashAttrItem`);
            const host = objects[item.node!.__id__];
            return `${objects[host._parent!.__id__]._name}/${host._name}`;
        });
        assert.deepEqual(owners, [0, 1, 2, 3].map(() => `${listName}/item`), `${field} 的行不都属于 ${listName}`);
    }

    const legacy = Object.keys(page as Record<string, unknown>).filter(key => key === 'nowAttrList' || key === 'nextAttrList');
    assert.deepEqual(legacy, [], '旧的 Node 容器字段不该再留在 prefab 里');
});
