/**
 * `RoleStatRow` 的状态写入规则（装备弹窗里的一行属性卡片）。
 *
 * 所有子控件与五套属性图标帧均为 prefab 绑定 `@property`；
 * `setData` 幂等全量写（含清空非宝石行 `tagLabel`、按数值 `—` 切灰态色、按 tone/tag 选对应图标）。
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import { ccStub, loadTsModule } from './helpers/cc-sandbox';

interface ILabel {
    string: string;
    color?: unknown;
}

interface ISprite {
    spriteFrame: unknown;
}

interface INodeLike {
    active: boolean;
}

interface IRow {
    node: INodeLike;
    keyLabel: ILabel;
    valueLabel: ILabel;
    iconSprite: ISprite;
    iconAttack: unknown;
    iconLife: unknown;
    iconEnhance: unknown;
    iconExtra: unknown;
    iconGem: unknown;
    tagNode: INodeLike;
    tagLabel: ILabel;
    setData(key: string, value: string, tone?: string, tag?: string): void;
    setLine(line: string, tone?: string, tag?: string): void;
    clear(): void;
}

const COLORS = {
    normal: { id: 'normal' },
    attack: { id: 'attack' },
    life: { id: 'life' },
    defense: { id: 'defense' },
    gem: { id: 'gem' },
    muted: { id: 'muted' },
};

const { exports, unresolved } = loadTsModule<{ RoleStatRow: new () => IRow }>(
    'assets/script/app/role/RoleStatRow.ts',
    { modules: {
        cc: ccStub(),
        '/RoleTheme': {
            ROLE_STAT_TONE_COLORS: COLORS,
        },
    } },
);
assert.deepEqual(unresolved, [], '桩表必须覆盖 RoleStatRow 的全部依赖（漏桩会静默回空对象）');

/** 按 prefab 真实初值造一行：`tagLabel` 静态初值就是「宝石」（见 RoleEquipInfoPopup.prefab）。 */
function makeRow(): IRow {
    const row = new exports.RoleStatRow();
    row.node = { active: false };
    row.keyLabel = { string: '' };
    row.valueLabel = { string: '', color: null };
    row.iconSprite = { spriteFrame: null };
    row.iconAttack = { icon: 'attack' };
    row.iconLife = { icon: 'life' };
    row.iconEnhance = { icon: 'enhance' };
    row.iconExtra = { icon: 'extra' };
    row.iconGem = { icon: 'gem' };
    row.tagNode = { active: true };
    row.tagLabel = { string: '宝石' };
    return row;
}

test('setData 全量写：行显示、键值落字、图标与色阶按 tone 对应', () => {
    const row = makeRow();
    row.setData('全队攻击', '+12', 'attack');
    assert.equal(row.node.active, true);
    assert.equal(row.keyLabel.string, '全队攻击');
    assert.equal(row.valueLabel.string, '+12');
    assert.equal(row.valueLabel.color, COLORS.attack);
    assert.equal(row.iconSprite.spriteFrame, row.iconAttack);

    row.setData('全队生命', '+0.06%', 'life');
    assert.equal(row.valueLabel.color, COLORS.life);
    assert.equal(row.iconSprite.spriteFrame, row.iconLife);

    row.setData('强化', '—', 'defense');
    assert.equal(row.valueLabel.color, COLORS.muted, '占位符 — 使用柔和灰棕色');
    assert.equal(row.iconSprite.spriteFrame, row.iconEnhance);
});

test('setData 无 tag 时必须清空标签文字（prefab 初值是「宝石」，不清就会残影）', () => {
    const row = makeRow();
    row.setData('生命', '+30', 'life');
    assert.equal(row.tagNode.active, false);
    assert.equal(row.tagLabel.string, '', '非宝石行不能留着上一行的「宝石」');
});

test('setData 带 tag 时显示标签、落字并切宝石图标', () => {
    const row = makeRow();
    row.setData('攻击', '+12', 'gem', '宝石');
    assert.equal(row.tagNode.active, true);
    assert.equal(row.tagLabel.string, '宝石');
    assert.equal(row.iconSprite.spriteFrame, row.iconGem);
});

test('setLine 按前缀拆分；空行直接收起，不写残留', () => {
    const row = makeRow();
    row.setLine('攻击 +12');
    assert.equal(row.keyLabel.string, '攻击');
    assert.equal(row.valueLabel.string, '+12');
    assert.equal(row.iconSprite.spriteFrame, row.iconExtra);

    row.setLine('  ');
    assert.equal(row.node.active, false, '空行必须收起');
});

test('clear 只收起行，不动文字（下次 setData 会全量覆盖）', () => {
    const row = makeRow();
    row.setData('攻击', '+12');
    row.clear();
    assert.equal(row.node.active, false);
    assert.equal(row.keyLabel.string, '攻击');
});
