import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

function rows(name: string): any[] {
    const file = new URL(`../assets/remoteRef/${name}.json`, import.meta.url);
    const parsed = existsSync(file)
        ? JSON.parse(readFileSync(file, 'utf8'))
        : (JSON.parse(readFileSync(new URL('../assets/remoteRef/refSmallAll.json', import.meta.url), 'utf8')) as Record<string, any>)[name];
    if (Array.isArray(parsed)) return parsed;
    return parsed.v.map((values: unknown[]) => Object.fromEntries(parsed.k.map((key: string, index: number) => [key, values[index]])));
}

test('克隆怪（50040~50064）普攻/强化普攻技能按怪物独立成行并改名，互不共用', () => {
    const skills = rows('pvpSkill');
    const monsters = rows('monsterCard');
    const skillById = new Map<number, any>(skills.map((row: any) => [row.skillId, row]));
    const monsterById = new Map<number, any>(monsters.map((row: any) => [row.id, row]));
    const clones = monsters.filter((row: any) => row.id >= 50040 && row.id <= 50064);
    assert.equal(clones.length, 25);

    const normalIds = new Set<number>();
    const empoweredIds = new Set<number>();
    for (const monster of clones) {
        const normal = skillById.get(monster.unitSkillId);
        assert.ok(normal, `${monster.id} ${monster.name} 的普攻行 ${monster.unitSkillId} 不存在`);
        assert.equal(normal.name, `${monster.name}普攻`, `${monster.name} 普攻行名称应与怪物对应`);
        assert.equal(normal.empoweredEvery, 5);
        assert.equal(normalIds.has(normal.skillId), false, `普攻行 ${normal.skillId} 被多只怪共用`);
        normalIds.add(normal.skillId);

        const empowered = skillById.get(normal.empoweredSkillId);
        assert.ok(empowered, `${monster.name} 的强化行 ${normal.empoweredSkillId} 不存在`);
        assert.equal(empowered.name, `${monster.name}强化普攻`, `${monster.name} 强化行名称应与怪物对应`);
        assert.equal(empowered.damageRate, 3);
        assert.equal(empowered.mode, normal.mode === 2 ? 2 : 3, '强化行模板按普攻 mode 归属（远程 2 / 近战范围 3）');
        assert.equal(empoweredIds.has(empowered.skillId), false, `强化行 ${empowered.skillId} 被多只怪共用`);
        empoweredIds.add(empowered.skillId);
    }
    assert.equal(normalIds.size, 25, '25 只怪应各占 1 条普攻行');
    assert.equal(empoweredIds.size, 25, '25 只怪应各占 1 条强化行');
    for (const id of [...normalIds, ...empoweredIds]) {
        assert.match(String(skillById.get(id)?.name ?? ''), /(精英|领主)(强化)?普攻$/, `技能 ${id} 仍是通用名`);
    }

    // 抽两条核对具体映射（继承原共享 id 与新建 id 各一只）
    assert.equal(monsterById.get(50047)?.unitSkillId, 31007);
    assert.equal(skillById.get(31007)?.name, '吞噬大嘴花领主普攻');
    assert.equal(skillById.get(31007)?.empoweredSkillId, 31031);
    assert.equal(skillById.get(31031)?.name, '吞噬大嘴花领主强化普攻');
    assert.equal(monsterById.get(50062)?.unitSkillId, 31001);
    assert.equal(skillById.get(31001)?.name, '科学家领主普攻');
    assert.equal(skillById.get(31001)?.empoweredSkillId, 31046);
    assert.equal(skillById.get(31046)?.name, '科学家领主强化普攻');
});
