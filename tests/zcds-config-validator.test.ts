import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { validateSkillPipeline } from '../tools/config/validate_skill_pipeline.mjs';
import { projectGemModifiers } from '../tools/config/gem_modifier_config.mjs';

const TABLES = [
    'pvpSkill', 'pvpCard', 'pvpAttrMap', 'pvpModifierOverride', 'pvpUnitGrowth',
    'pvpSkillBinding', 'pvpStatus', 'skillAttrModifier', 'generalStar', 'armySkillLevelUp',
    'pvpSkillPlan', 'towerDefence',
];

function rows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(resolve('assets/remoteRef', `${name}.json`), 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return structuredClone(source);
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function fixture(): string {
    const directory = mkdtempSync(join(tmpdir(), 'zcds-config-validator-'));
    TABLES.forEach((name) => writeFileSync(
        join(directory, `${name}.json`), `${JSON.stringify(rows(name))}\n`, 'utf8',
    ));
    return directory;
}

test('技能导表校验不再依赖已下线的老 Client 四表', () => {
    const current = validateSkillPipeline(resolve('assets/remoteRef'));
    assert.equal(current.ok, true, current.errors.join('\n'));
    for (const name of ['skillAttr', 'skillView', 'skillEffect', 'skillBuff']) {
        assert.equal(Object.hasOwn(current.counts, name), false, `${name} 不应再被读取`);
    }
});

test('宝石生效数值同步生成两端修改器，校验拒绝缺失、重复和数值漂移', () => {
    const client = fixture();
    const server = mkdtempSync(join(tmpdir(), 'gem-modifier-server-'));
    try {
        const pilot = { id: 101, type: 101, modify: [90000001], effectValue: 15 };
        const original = { id: 90000001, name: '', icon: '' };
        const clientModifiers = rows('skillAttrModifier').filter((row) => row.id !== original.id);
        const write = (directory: string, name: string, value: unknown) =>
            writeFileSync(join(directory, `${name}.json`), JSON.stringify(value));
        write(client, 'gemAttribute', [pilot]);
        write(client, 'skillAttrModifier', [...clientModifiers, original]);
        write(server, 'gemAttribute', [pilot]);
        write(server, 'skillAttrModifier', [{ id: original.id }]);
        write(server, 'armySkillLevelUp', []);

        projectGemModifiers(client, true);
        projectGemModifiers(server, false);
        const actualGem = JSON.parse(readFileSync(join(client, 'gemAttribute.json'), 'utf8'));
        assert.deepEqual(actualGem, [{ id: 101, type: 101, modify: [90000001], modifyDesc: '攻击力+15' }]);
        const serverModifier = JSON.parse(readFileSync(join(server, 'skillAttrModifier.json'), 'utf8'))[0];
        assert.deepEqual(serverModifier, {
            id: 90000001, desc: '攻击力+15', modify: [{ type: '修改属性', data: { 宝石攻击力: 15 } }],
        });
        const validate = () => validateSkillPipeline(client, { serverDirectory: server });
        const valid = validate();
        assert.ok(valid.ok, valid.errors.join('\n'));

        write(server, 'skillAttrModifier', [{ ...serverModifier, desc: '攻击力+10' }]);
        assert.match(validate().errors.join('\n'), /服务端 .*101.*90000001.*不一致/);
        write(server, 'skillAttrModifier', [serverModifier, serverModifier]);
        assert.match(validate().errors.join('\n'), /服务端 .*重复：90000001/);
        write(server, 'skillAttrModifier', []);
        assert.match(validate().errors.join('\n'), /服务端 .*不存在：90000001/);
        write(client, 'gemAttribute', [pilot, { id: 102, type: 102, modify: [90000008] }]);
        assert.throws(() => projectGemModifiers(client, true), /102.*effectValue/);
    } finally {
        rmSync(client, { recursive: true, force: true });
        rmSync(server, { recursive: true, force: true });
    }
});

test('守卫定义允许引用普攻的数值被动，并拒绝主动技和未知塔', () => {
    const directory = fixture();
    try {
        const guard = rows('towerDefence')[0];
        const skill = rows('pvpSkill')[0];
        const plans = rows('pvpSkillPlan');
        const towerPlan = {
            enabled: 1, modifierId: 98900011, unitId: String(guard.id), skillChainId: 6900199,
            skillLevel: 1, skillKind: 'passive_stat', pvpSkillId: skill.skillId,
        };
        const planPath = join(directory, 'pvpSkillPlan.json');
        writeFileSync(planPath, JSON.stringify([...plans, towerPlan]));
        const valid = validateSkillPipeline(directory);
        assert.ok(valid.ok, valid.errors.join('\n'));
        assert.doesNotMatch(valid.warnings.join('\n'), /98900011/);

        writeFileSync(planPath, JSON.stringify([...plans,
            { ...towerPlan, skillKind: 'active_cd' },
            { ...towerPlan, unitId: '99999' },
        ]));
        const invalid = validateSkillPipeline(directory);
        assert.match(invalid.errors.join('\n'), /守卫塔 69001 只允许绑定普攻的数值被动/);
        assert.match(invalid.errors.join('\n'), /unitId 不存在：99999/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('pvpAttrMap 允许同义重复行，但拒绝同名冲突映射', () => {
    const directory = fixture();
    try {
        const attrMap = rows('pvpAttrMap');
        const mapped = attrMap.find((row) => row.statId && row.legacyKey);
        assert.ok(mapped);
        attrMap.push({ ...mapped, statId: mapped.statId === 'attack' ? 'maxHp' : 'attack' });
        writeFileSync(join(directory, 'pvpAttrMap.json'), `${JSON.stringify(attrMap)}\n`, 'utf8');
        const result = validateSkillPipeline(directory);
        assert.equal(result.ok, false);
        assert.match(result.errors.join('\n'), /pvpAttrMap\.legacyKey.*映射冲突/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('技能行为绑定必须指向目标单位当前普攻技能', () => {
    const directory = fixture();
    try {
        const bindings = rows('pvpSkillBinding');
        //  68002 巨力坚果自 2026-10-29 起改用专属普攻行 30802（原借 30171 长枪兵普攻）。
        const binding = bindings.find((row) => row.targetUnitId === '68002' && row.pvpSkillId === 30802);
        assert.ok(binding);
        //  30151 弓兵普攻不在 68002 的旧升星技能里 ⇒ 会报硬错误（旧升星那只降级成警告）。
        binding.pvpSkillId = 30151;
        writeFileSync(join(directory, 'pvpSkillBinding.json'), `${JSON.stringify(bindings)}\n`, 'utf8');

        const result = validateSkillPipeline(directory);
        assert.equal(result.ok, false);
        assert.match(result.errors.join('\n'), /pvpSkillBinding.*68002.*30151.*30802/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('旧升星技能绑定保留构筑映射并报告当前攻击不会触发', () => {
    const current = validateSkillPipeline(resolve('assets/remoteRef'));
    assert.match(current.warnings.join('\n'), /pvpSkillBinding.*68004.*仅供旧升星构筑/);
    assert.match(current.warnings.join('\n'), /pvpSkillBinding.*68005.*仅供旧升星构筑/);
});

test('技能升级计划必须引用目标单位当前普攻技能', () => {
    const directory = fixture();
    try {
        const plans = rows('pvpSkillPlan');
        const plan = plans.find((row) => row.enabled === 1 && row.unitId === '68001');
        assert.ok(plan);
        plan.pvpSkillId = 30151;
        writeFileSync(join(directory, 'pvpSkillPlan.json'), `${JSON.stringify(plans)}\n`, 'utf8');
        const result = validateSkillPipeline(directory);
        assert.equal(result.ok, false);
        assert.match(result.errors.join('\n'), /pvpSkillPlan.*68001.*30151.*30701/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('pvpAttrMap 分发作用域支持 all / card / skill，并校验 scopeKey 指向真实行', () => {
    // 源表「属性映射」第 4 行列说明：unit / race / class / all / card / skill，可用 + 并列；
    // all 已含全部上阵友方（不带 key），card 填 pvpCard.id，skill 填 J 表技能 id（armySkillLevelUp.id）。
    const directory = fixture();
    try {
        const attrMap = rows('pvpAttrMap');
        const template = attrMap.find((row) => row.statId && row.legacyKey);
        assert.ok(template);
        const cardId = Number(rows('pvpCard')[0].id);
        const skillId = Number(rows('armySkillLevelUp')[0].id);
        const write = (value: Array<Record<string, unknown>>) =>
            writeFileSync(join(directory, 'pvpAttrMap.json'), JSON.stringify(value), 'utf8');
        const errorsOf = (value: Array<Record<string, unknown>>): string => {
            write(value);
            return validateSkillPipeline(directory).errors.join('\n');
        };

        const valid = errorsOf([
            ...attrMap,
            { ...template, legacyKey: '测试全队', scope: 'all', scopeKey: null },
            { ...template, legacyKey: '测试卡牌', scope: 'card', scopeKey: cardId },
            { ...template, legacyKey: '测试技能', scope: 'skill', scopeKey: skillId },
        ]);
        assert.equal(valid, '');

        assert.match(errorsOf([
            ...attrMap,
            { ...template, legacyKey: '测试全队', scope: 'all', scopeKey: cardId },
        ]), /只有 all 却填了 scopeKey/);
        assert.match(errorsOf([
            ...attrMap,
            { ...template, legacyKey: '测试卡牌', scope: 'card', scopeKey: -1 },
        ]), /不是存在的 pvpCard\.id/);
        assert.match(errorsOf([
            ...attrMap,
            { ...template, legacyKey: '测试技能', scope: 'skill', scopeKey: -1 },
        ]), /不是存在的技能 id/);
        assert.match(errorsOf([
            ...attrMap,
            { ...template, legacyKey: '测试并列', scope: 'card+skill', scopeKey: cardId },
        ]), /拆成多个属性键/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('技能表的 id 列必须是数字：字符串化就拦在导表产物上', () => {
    // 回归 2026-11-04：`PVP-技能.xlsx` 的 `secondarySkillId` 第 6 行类型声明写成 `string`，
    // eSon 把 30832 导成 `"30832"`，运行时 `ZCPvpTableParser.optionalPositiveNumber` 直接抛
    // `skills.30707.secondarySkillId 必须是大于 0 的数字`，整张技能表编译失败。
    const current = validateSkillPipeline(resolve('assets/remoteRef'));
    assert.equal(current.ok, true, current.errors.join('\n'));

    const directory = fixture();
    try {
        const skills = rows('pvpSkill');
        const target = skills.find((row) => String(row.skillId) === '30707');
        assert.ok(target, '30707（椰蛋战士普攻）必须在表里');
        target.secondarySkillId = '30832';
        writeFileSync(join(directory, 'pvpSkill.json'), `${JSON.stringify(skills)}\n`, 'utf8');

        const result = validateSkillPipeline(directory);
        assert.equal(result.ok, false);
        assert.match(result.errors.join('\n'), /pvpSkill\[\d+\]\.secondarySkillId 导成了字符串「30832」/);
        assert.match(result.errors.join('\n'), /第 6 行的类型声明/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});

test('引导表拓扑校验：允许旁支排在主链尾步前（8-1 在 8-2 前），但断链或旁支接链必拦', () => {
    const directory = fixture();
    try {
        const steps = rows('guideStep');
        writeFileSync(join(directory, 'guideStep.json'), `${JSON.stringify(steps)}\n`, 'utf8');
        const valid = validateSkillPipeline(directory);
        assert.equal(valid.ok, true, valid.errors.join('\n'));

        const broken = steps.map((row) => ({ ...row }));
        const target = broken.find((row) => row.stepId === '6-1');
        assert.ok(target);
        target.nextStep = '9-9';
        writeFileSync(join(directory, 'guideStep.json'), `${JSON.stringify(broken)}\n`, 'utf8');
        const invalid = validateSkillPipeline(directory);
        assert.equal(invalid.ok, false);
        assert.match(invalid.errors.join('\n'), /指向不存在的步骤：9-9/);

        const badEvent = steps.map((row) => ({ ...row }));
        const rescue = badEvent.find((row) => row.stepId === '8-1');
        assert.ok(rescue);
        rescue.nextStep = '8-2';
        writeFileSync(join(directory, 'guideStep.json'), `${JSON.stringify(badEvent)}\n`, 'utf8');
        const invalidEvent = validateSkillPipeline(directory);
        assert.equal(invalidEvent.ok, false);
        assert.match(invalidEvent.errors.join('\n'), /旁支步 8-1 的 nextStep 必须是 end/);
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
});
