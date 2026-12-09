/**
 * 巡逻宝箱「守护怪」头像 —— 真表链路：`levelMonsterGroup` → `monsterCard.headIcon` → `icon.json` → 资源。
 *
 * 用户原话（2026-11-22，配图 = `GuardRow` 三个格子）：
 * 「守护怪要读取 levelInfo.json 中的 `levelMonsterGroup` 字段，展示对应 id 的头像 `headIcon`」。
 *
 * ## 为什么必须拿真表钉
 *
 * 这条链有**四跳**，每一跳错了都零报错、只是「格子空着」或「图不对」：
 *
 * 1. `monsterBox.monsterBoxLevel`（宝箱这一级打哪一关）→ 2. `levelInfo[levelId].levelMonsterGroup`
 * （这一关出哪些怪）→ 3. `monsterCard[id].headIcon`（中文图标名，**不是路径**）
 * → 4. `icon.json[名字].path` = `ui://图标_兵种_头像/<拼音>` ⇒ 资源在 `icons/cardHead/<拼音>.png`。
 *
 * 用假数据测不出第 1、4 跳：真表里 `monsterBoxLevel` 是 `600xx`（不是 `100xx`），
 * 而第 4 跳的包名映射（`图标_兵种_头像` → `icons/cardHead`）只在 `ArtPaths` 里有一份。
 *
 * ## 判据
 *
 * 全部 70 个巡逻关卡（`60001~60070`，= `monsterBox` 表里用到的全部等级行）都要满足：
 * 守护怪 ≥ 面板格数（3）、每一只都能解析出 `headIcon`、`headIcon` 能在 `icon.json` 里查到、
 * 查到的资源文件真的在盘上。少一条就是「上线后格子里只有占位图」。
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { readRefRows } from './helpers/ref-kvc';
import { assetExists } from './helpers/asset-paths';
import { createIconArtResolver } from '../assets/script/app/HeadArtModel';
import { buildTerritoryCampaign } from '../assets/script/app/territory/model/TerritoryCampaignConfig';
import { TERRITORY_MONSTER_BOX_SPEC } from '../assets/script/app/territory/model/TerritoryMonsterBoxSpec';
import { readTerritoryMonsterBoxGroups } from '../assets/script/app/territory/model/TerritoryMonsterBoxConfig';

/** `monsterBox` 表里所有「这一级的关卡」—— 宝箱面板可能落到的全部关卡。 */
function patrolLevelIds(): number[] {
    const groups = readTerritoryMonsterBoxGroups(readRefRows('monsterBox'));
    const ids = new Set<number>();
    for (const group of groups.values()) {
        for (const grade of group.grades) {
            if (grade.levelId > 0) ids.add(grade.levelId);
        }
    }
    return Array.from(ids).sort((a, b) => a - b);
}

function guardLevel(fields: Record<string, unknown>) {
    return {
        levelId: 60001, levelChapter: 0, chapterStage: 0, levelMod: 2, levelModValue: 1,
        levelCost: 1, openGrideTime: 0, ...fields,
    };
}

test('★★70 个巡逻关卡都有 ≥3 只守护怪，且每只都能查到 headIcon', () => {
    const { monsterGroupByLevelId: byLevel } = buildTerritoryCampaign(
        readRefRows('levelInfo'), readRefRows('monsterCard'), [], [], 1,
    );

    const levelIds = patrolLevelIds();
    assert.ok(levelIds.length >= 70, `monsterBox 表只有 ${levelIds.length} 个关卡，表被删了？`);

    const missingGroup: number[] = [];
    const missingIcon: string[] = [];
    for (const levelId of levelIds) {
        const guards = byLevel.get(levelId);
        if (!guards || guards.length < TERRITORY_MONSTER_BOX_SPEC.guardCount) {
            missingGroup.push(levelId);
            continue;
        }
        for (const guard of guards.slice(0, TERRITORY_MONSTER_BOX_SPEC.guardCount)) {
            // 空串就是「这一格没有头像」⇒ 面板只能显示占位图，等于需求没做到
            if (guard.headIcon === '') missingIcon.push(`${levelId}:${guard.monsterId}`);
        }
    }
    assert.deepEqual(missingGroup, [], '这些巡逻关的 levelMonsterGroup 少于 3 只怪');
    assert.deepEqual(missingIcon, [], '这些怪的 monsterCard.headIcon 是空的');
});

test('★★每只守护怪的 headIcon 都能在 icon.json 里解析出真实存在的图', () => {
    const { monsterGroupByLevelId: byLevel } = buildTerritoryCampaign(
        readRefRows('levelInfo'), readRefRows('monsterCard'), [], [], 1,
    );
    const resolver = createIconArtResolver(readRefRows('icon'));

    const unresolved: string[] = [];
    const noAsset: string[] = [];
    for (const levelId of patrolLevelIds()) {
        for (const guard of byLevel.get(levelId) ?? []) {
            const target = resolver.resolve(guard.headIcon);
            if (!target) {
                unresolved.push(`${levelId}:${guard.headIcon}`);
                continue;
            }
            // 兵种头像走 `icons/cardHead`（main-pages 分包），资源名 = ui:// 路径末段
            if (!assetExists(`${target.root}/${target.art}.png`)) {
                noAsset.push(`${levelId}:${target.root}/${target.art}.png`);
            }
        }
    }
    assert.deepEqual(unresolved, [], '这些 headIcon 在 icon 表里查不到（图标名写错 / 表没导）');
    assert.deepEqual(noAsset, [], '这些头像在分包目录里找不到文件');
});

test('levelMonsterGroup 的脏条目只丢那一条（不整列丢）', () => {
    const { monsterGroupByLevelId } = buildTerritoryCampaign([
        guardLevel({ levelMonsterGroup: [{ monsterId: 50014, number: 44 }, { monsterId: 0 }, { number: 3 }] }),
        guardLevel({ levelId: 60002, levelMonsterGroup: {} }),
        guardLevel({ levelId: 60003, levelMonsterGroup: null }),
    ], [], [], [], 1);
    assert.deepEqual(monsterGroupByLevelId.get(60001), [{ monsterId: 50014, count: 44, headIcon: '' }]);
    assert.equal(monsterGroupByLevelId.has(60002), false);
    assert.equal(monsterGroupByLevelId.has(60003), false);
});

test('守护怪顺序照表走（面板三格按 levelMonsterGroup 的先后）', () => {
    const rows = [guardLevel({
        levelMonsterGroup: [{ monsterId: 50014 }, { monsterId: 50021 }, { monsterId: 50022 }],
    })];
    const monsters = [
        { id: 50022, name: 'C', type: 1, enabled: 1, headIcon: '头像C' },
        { id: 50014, name: 'A', type: 1, enabled: 1, headIcon: '头像A' },
        { id: 50021, name: 'B', type: 1, enabled: 1, headIcon: '头像B' },
    ];
    const group = buildTerritoryCampaign(rows, monsters, [], [], 1).monsterGroupByLevelId.get(60001);
    assert.ok(group);
    // 顺序按 `levelMonsterGroup` 走（表里是 50022 在前也不许按 id 排）。
    assert.deepEqual(group!.map((item) => item.monsterId), [50014, 50021, 50022]);
    assert.deepEqual(group!.map((item) => item.headIcon), ['头像A', '头像B', '头像C']);
    // 2026-12-08：装配时连带把小卡详情一起算好（点开属性面板要用）。
    assert.equal(group![0].info?.name, 'A');
    assert.equal(group![0].info?.monsterId, 50014);
});

// ---------------------------------------------------------------------------
// 宝箱标题（`monsterBoxName`）：只给解锁提示用，2026-12-09 第 162 批
// ---------------------------------------------------------------------------

test('★★真表：35 个宝箱组都带标题，格式「怪物宝箱{章节}-{章内序号}」', () => {
    const groups = readTerritoryMonsterBoxGroups(readRefRows('monsterBox'));
    assert.equal(groups.size, 35, 'monsterBox 是 35 箱 × 4 级');
    const pattern = /^怪物宝箱([1-7])-([1-5])$/;
    for (const [id, group] of [...groups].sort((a, b) => a[0] - b[0])) {
        const matched = pattern.exec(group.name);
        assert.ok(matched, `${id} 组的标题「${group.name}」不符合「怪物宝箱N-M」`);
        // 标题是**章节-章内序号**，不是全局流水号：每 5 箱换一章（1006 的旧写法 1-6 已按此改掉）。
        const index = id - 1000;
        assert.equal(Number(matched![1]), Math.floor((index - 1) / 5) + 1, `${id} 的章节算错`);
        assert.equal(Number(matched![2]), ((index - 1) % 5) + 1, `${id} 的章内序号算错`);
    }
    assert.equal(groups.get(1001)?.name, '怪物宝箱1-1');
    assert.equal(groups.get(1006)?.name, '怪物宝箱2-1');
    assert.equal(groups.get(1035)?.name, '怪物宝箱7-5');
});

test('解析：标题缺失 / 空串 / 全空白 ⇒ 空串（提示侧退回「前置宝箱未打开」）', () => {
    const row = (id: number, grade: number, name: unknown) => ({
        monsterBoxId: id, monsterBoxName: name, monsterBoxGrade: grade, monsterBoxLevel: 60001,
    });
    const groups = readTerritoryMonsterBoxGroups([
        // 4 个等级行写同一个标题 ⇒ 取先出现的非空值；前两行是空白也不影响。
        row(1001, 1, '   '), row(1001, 2, ''), row(1001, 3, ' 怪物宝箱1-1 '), row(1001, 4, '怪物宝箱1-1'),
    ]);
    assert.equal(groups.get(1001)?.name, '怪物宝箱1-1', '要 trim，空格会让提示多出空档');
    const unnamed = readTerritoryMonsterBoxGroups([row(1002, 1, undefined), row(1002, 2, null)]);
    assert.equal(unnamed.get(1002)?.name, '', '没配 ⇒ 空串，不是 undefined');
});
