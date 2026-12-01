import assert from 'node:assert/strict';
import test from 'node:test';
import { auditDeadParamKeys, checkPlanParams, deriveSchema, parseSkillParams } from '../tools/config/skill_param_schema.mjs';

const schema = {
    roar: { rows: 3, required: ['roarCooldown', 'roarRadius'], optional: ['roarAllyShieldRatio'] },
    secondary_fan: { rows: 3, required: ['secondaryCooldown'], optional: ['secondaryKnockback'] },
};

test('S6 参数袋 schema：按 behaviorKey 归纳 required / optional，空参数行不把键降级为 optional 之外的噪音', () => {
    const derived = deriveSchema([
        { behaviorKey: 'roar', skillParamJson: '{"roarCooldown":8,"roarRadius":3}' },
        { behaviorKey: 'roar', skillParamJson: '{"roarCooldown":8,"roarRadius":3,"roarAllyShieldRatio":0.15}' },
        { behaviorKey: 'roar', skillParamJson: '{"roarCooldown":8,"roarRadius":3}' },
        { behaviorKey: '', skillParamJson: '{"splashRadius":1}' },
        { behaviorKey: 'self_cast', skillParamJson: '' },
    ]);
    assert.deepEqual(derived.roar, { rows: 3, required: ['roarCooldown', 'roarRadius'], optional: ['roarAllyShieldRatio'] });
    assert.deepEqual(derived.self_cast, { rows: 1, required: [], optional: [] });
    assert.equal(derived[''], undefined, '没有 behaviorKey 的行不进 schema');
});

test('S6 参数袋 schema：未登记键 / 缺必需键 / 非法 JSON 报错；合法行、无 behaviorKey 行、未固化键放行', () => {
    assert.deepEqual(
        checkPlanParams({ behaviorKey: 'roar', skillParamJson: '{"roarCooldown":8,"roarRadius":3,"roarShieldRatio":0.1}' }, schema, 'row'),
        ['row behaviorKey=roar 出现未登记参数键：roarShieldRatio'],
        '拼错的键必须被拦下——这正是 roarAllyShieldRatio 死键那类错误',
    );
    assert.deepEqual(
        checkPlanParams({ behaviorKey: 'roar', skillParamJson: '{"roarRadius":3}' }, schema, 'row'),
        ['row behaviorKey=roar 缺少必需参数键：roarCooldown'],
    );
    assert.deepEqual(checkPlanParams({ behaviorKey: 'roar', skillParamJson: '{bad' }, schema, 'row'), ['row skillParamJson 不是合法 JSON 对象']);
    assert.deepEqual(checkPlanParams({ behaviorKey: 'roar', skillParamJson: '{"roarCooldown":8,"roarRadius":3}' }, schema, 'row'), []);
    assert.deepEqual(checkPlanParams({ behaviorKey: '', skillParamJson: '{"whatever":1}' }, schema, 'row'), [], '普攻数值袋不按 behaviorKey 校验');
    assert.deepEqual(checkPlanParams({ behaviorKey: 'brand_new', skillParamJson: '{"x":1}' }, schema, 'row'), [], '未固化的 behaviorKey 不拦，待 --write 接入');
});

test('S6 死键审计：表里有、代码静态读取集合里没有的键会被列出（启发式，动态拼键会误报）', () => {
    const dead = auditDeadParamKeys(schema, new Set(['roarCooldown', 'roarRadius', 'secondaryCooldown', 'secondaryKnockback']));
    assert.deepEqual(dead, ['roar.roarAllyShieldRatio']);
    assert.deepEqual(parseSkillParams(''), {}, '空字符串按空对象处理');
    assert.equal(parseSkillParams('[1,2]'), null);
});
