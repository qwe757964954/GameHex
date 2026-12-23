import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { assetPath } from './helpers/asset-paths';
import { rolePartCategoryName } from '../assets/script/app/role/RoleTexts';

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    _components?: Array<{ __id__: number }>;
    [key: string]: unknown;
}

const ROOT = path.resolve(import.meta.dirname, '..');
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function compressUuid(uuid: string): string {
    const hex = uuid.replace(/-/g, '');
    assert.equal(hex.length, 32, `不是合法 uuid: ${uuid}`);
    let out = hex.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(hex[i], 16);
        const b = parseInt(hex[i + 1], 16);
        const c = parseInt(hex[i + 2], 16);
        out += B64[(a << 2) | (b >> 2)] + B64[((b & 3) << 4) | c];
    }
    return out;
}

const POPUP_CID = compressUuid(
    (JSON.parse(readFileSync(path.join(ROOT, 'assets/script/app/role/RoleEquipWearPopup.ts.meta'), 'utf8')) as { uuid: string }).uuid,
);
const STAT_ROW_CID = compressUuid(
    (JSON.parse(readFileSync(path.join(ROOT, 'assets/script/app/role/RoleStatRow.ts.meta'), 'utf8')) as { uuid: string }).uuid,
);

const objects = JSON.parse(readFileSync(assetPath('ui/Role/RoleEquipWearPopup.prefab'), 'utf8')) as IPrefabObject[];

function popupComponent(): IPrefabObject {
    const found = objects.filter((object) => object.__type__ === POPUP_CID);
    assert.equal(found.length, 1, `RoleEquipWearPopup.prefab 里该组件的数量是 ${found.length}，期望 1`);
    return found[0];
}

test('RoleEquipWearPopup 所有 @property 都绑了', () => {
    const comp = popupComponent();
    const source = readFileSync(path.join(ROOT, 'assets/script/app/role/RoleEquipWearPopup.ts'), 'utf8');
    const declared = [...source.matchAll(/@property\(\{[\s\S]*?\}\)\s*\n\s+([A-Za-z0-9_]+):/g)].map((m) => m[1]);
    assert.ok(declared.length >= 18, `@property 解析数量异常: ${declared.length}`);
    const missing = declared.filter((key) => !(key in comp) || comp[key] === null);
    assert.deepEqual(missing, [], `这些字段在 prefab 里没绑：${missing.join(', ')}`);
});

test('RoleEquipWearPopup 属性行数组长度与下标一致（baseRows[1] 裸写）', () => {
    const comp = popupComponent();
    assert.equal((comp.baseRows as unknown[]).length, 2, 'baseRows 必须 2 行：攻击力 / 生命');
    assert.equal((comp.extraRows as unknown[]).length, 4, 'extraRows 必须 4 行：与附加词条上限一致');
});

test('RoleEquipWearPopup 内 6 行 RoleStatRow 全部完整绑定，按钮 transition=NONE 且 target=null', () => {
    const statRows = objects.filter((object) => object.__type__ === STAT_ROW_CID);
    assert.equal(statRows.length, 6, 'RoleStatRow 应为 2 基础 + 4 附加 = 6 行');
    for (const row of statRows) {
        const missing = Object.entries(row)
            .filter(([key, value]) => !key.startsWith('__') && key !== 'node' && value === null)
            .map(([key]) => key);
        assert.deepEqual(missing, [], `RoleStatRow 存在 null 字段：${missing.join(', ')}`);
    }

    const comp = popupComponent();
    for (const btnKey of ['decomposeBtn', 'wearBtn', 'btnClose'] as const) {
        const ref = comp[btnKey] as { __id__: number };
        const btn = objects[ref.__id__];
        assert.equal(btn.__type__, 'cc.Button');
        assert.equal(btn._transition, 0, `${btnKey} 必须为 Transition.NONE`);
        assert.equal(btn._target, null, `${btnKey} target 必须为 null`);
    }
    const closeBtnRef = objects[(comp.btnClose as { __id__: number }).__id__];
    const nodeName = objects[(closeBtnRef.node as { __id__: number }).__id__]._name;
    assert.equal(nodeName, 'Close');
    const closeNode = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'Close');
    assert.equal((closeNode?._lpos as { y: number }).y, -302, '关闭按钮中心应在面板底边下方 42（底边 -260，距边 10 留白）');
});

test('装备部位类别映射覆盖 1-6 部位并带兜底文案', () => {
    assert.equal(rolePartCategoryName(1), '头部装备');
    assert.equal(rolePartCategoryName(2), '胸部装备');
    assert.equal(rolePartCategoryName(6), '脚部装备');
    assert.equal(rolePartCategoryName(0), '装备');
});