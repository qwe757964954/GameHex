
import test from 'node:test';
import assert from 'node:assert/strict';
import { ROLE_SKIN_RARITY_LABELS, RoleSkinModel, RoleSkinRarity } from '../assets/script/app/role/RoleSkinModel';

const skin = (id: number, sortId: number, attackSkillId: number): IRefleadSkin => ({
    id, sortId, attackSkillId, advisorName: String(id), model: String(id), icon: '',
    activeSkillId: 0, bindHead: [], armyId: 1001, attackRange: 0, attackInterval: 0,
});
const tables = {
    skins: [skin(22, 2, 2), skin(11, 1, 1), skin(33, 3, 1)],
    collect: [
        { skinCount: 1, attackRate: 3, hpRate: 3, desc: '' },
        { skinCount: 2, attackRate: 6, hpRate: 9, desc: '' },
    ],
    attacks: [{ skillId: 1, mode: 1 }, { skillId: 2, mode: 2 }],
};

test('主角皮肤预览保留服务器穿戴，去重收集和技能星级各自取值', () => {
    const model = new RoleSkinModel(tables, {
        leadSkinStarList: [{ skinId: 11, star: 8 }, { skinId: 11, star: 2 }, { skinId: 22, star: 1 }],
        leadSkinSelect: { leadId: 90, skinId: 11 },
    });
    const initial = model.present();
    assert.deepEqual(initial.cards.map(card => [card.id, card.star]), [[0, 0], [11, 5], [22, 1], [33, 0]]);
    assert.deepEqual(
        initial.cards.map(card => [card.id, card.owned, card.rarity, card.progress]),
        [
            [0, true, RoleSkinRarity.Initial, ''],
            [11, true, RoleSkinRarity.Epic, ''],
            [22, true, RoleSkinRarity.Legend, ''],
            [33, false, RoleSkinRarity.Legend, '0/50'],
        ],
    );
    assert.deepEqual(ROLE_SKIN_RARITY_LABELS, {
        [RoleSkinRarity.Initial]: '初始',
        [RoleSkinRarity.Epic]: '史诗',
        [RoleSkinRarity.Legend]: '传说',
    });
    assert.equal(initial.preview?.id, 11);
    assert.equal(model.equipRequest(), null);
    model.select(33);
    assert.equal(model.equipRequest(), null);
    model.select(22);
    const preview = model.present();
    assert.equal(preview.preview?.attack, '远程普攻');
    assert.equal(preview.preview?.equipped, false);
    assert.deepEqual([preview.owned, preview.attackRate, preview.hpRate], [2, 6, 9]);
    assert.deepEqual(model.equipRequest(), { leadId: 90, skinId: 22 });
    model.applyEquipment({ leadId: 90, skinId: 22 });
    assert.equal(model.present().preview?.equipped, true);
    assert.equal(model.present().hpRate, 9);
    assert.equal(model.equipRequest(), null);
});

test('没有服务器主角 ID 时仍可预览已拥有皮肤，穿戴请求保持禁用', () => {
    const model = new RoleSkinModel(tables, { leadSkinStarList: [{ skinId: 11, star: 1 }] });
    assert.equal(model.present().preview?.isDefault, true);
    assert.equal(model.present().preview?.equipped, true);
    model.select(11);
    assert.equal(model.present().preview?.star, 1);
    assert.equal(model.present().canEquip, false);
    assert.equal(model.equipRequest(), null);
});

test('默认皮肤始终可预览，服务端确认恢复后更新穿戴且保留收集加成', () => {
    const model = new RoleSkinModel(tables, {
        leadSkinStarList: [{ skinId: 11, star: 1 }, { skinId: 0, star: 5 }],
        leadSkinSelect: { leadId: 90, skinId: 11 },
    });
    model.select(0);
    const state = model.present();
    assert.equal(state.preview?.name, '默认皮肤');
    assert.equal(state.preview?.equipped, false);
    assert.equal(state.cards.find(card => card.equipped)?.id, 11);
    assert.deepEqual([state.owned, state.collectible, state.attackRate], [1, 3, 3]);
    assert.deepEqual(model.equipRequest(), { leadId: 90, skinId: 0 });
    model.applyEquipment({ leadId: 90, skinId: 0 });
    assert.equal(model.present().preview?.equipped, true);
    assert.equal(model.equipRequest(), null);
    model.select(11);
    assert.deepEqual(model.equipRequest(), { leadId: 90, skinId: 11 });
});

test('空皮肤表仍能展示默认外观，未知穿戴可以恢复默认', () => {
    const model = new RoleSkinModel({ ...tables, skins: [] }, { leadSkinSelect: { leadId: 90, skinId: 999 } });
    const state = model.present();
    assert.deepEqual(state.cards.map(card => card.id), [0]);
    assert.equal(state.preview?.id, 0);
    assert.equal(state.collectible, 0);
    assert.deepEqual(model.equipRequest(), { leadId: 90, skinId: 0 });
});
