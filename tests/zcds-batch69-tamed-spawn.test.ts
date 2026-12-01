import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { zcReinforcementSpawnHexOf } from '../assets/script/app/zcds/model/ZCMonsterPresentation';
import { ZCBattlePresentationQueue } from '../assets/script/app/zcds/model/ZCBattlePresentationQueue';
import {
    ZC_TAMED_SPAWN_FX_SCALE,
    ZC_TAMED_SPAWN_GROW_FROM,
    ZC_TAMED_SPAWN_GROW_SECONDS,
    zcTamedSpawnGrowScale,
} from '../assets/script/app/zcds/view/ZCGameViewUtil';
import { loadViews } from './helpers/zcds-view-fixtures';

/**
 * 第 69 批（2026-11-30）：中立资源野怪被打下之后的两段表现。
 *
 * 用户原话：
 * > 「中立资源野怪被击败后从播放死亡特效（溶解消失）再优先从玩家基地位置生成
 * >  （沿用生成特效，放大成 130%，并且播放提醒从 0.1 变化到 1 的生成动画
 * >   1.如果基地被摧毁 从任意兵营建筑生成
 * >   2.如果没有建筑和占据的格子，再原地生成）」
 *
 * 拆成四条判据：
 *  - ① 出生格：主城 → 兵营 → 己方占据格（最近的）→ 原地；
 *  - ② 原地补一团「溶解消失」（模型报通知、渲染层按 hexId 播）；
 *  - ③ 出生光柱 = prefab 烘焙值 × 130%，且池化复用不累乘；
 *  - ④ 本体 0.1 → 1（只对被收服的那只生效，普通单位一个像素都不变）。
 */

const read = (path: string): string => readFileSync(path, 'utf8');
const WORLD_SOURCE = read('assets/script/app/zcds/view/ZCGameRenderWorld.ts');
const UNIT_SOURCE = read('assets/script/app/zcds/view/ZCUnitView.ts');
const MODEL_SOURCE = read('assets/script/app/zcds/model/ZCGameModel.ts');

/** 造一格。`state` 缺省 = 正常，`'ruins'` = 废墟。 */
function hex(id: number, owner: string, building: string, hp = 100, state?: string) {
    return { id, owner, building, hp, state, x: id * 10, y: 0 };
}

// ── ① 出生格四级兜底 ────────────────────────────────────────────────────────

test('① 出生格：主城活着就回主城，不管它离野怪多远', () => {
    const hexes = [
        hex(0, 'enemy', 'hq'),
        hex(3, 'player', 'barracks'),
        hex(8, 'player', 'hq'),
        hex(9, 'player', 'none'),
    ];
    //  野怪在第 9 格（祖先、离己方格最近），仍然要回主城 —— 需求原话「优先从玩家基地」。
    assert.equal(zcReinforcementSpawnHexOf(hexes, 'player', 9, 90, 0, (h) => ({ x: (h as { x: number }).x, y: 0 })), 8);
});

test('① 出生格：主城没了（拆成废墟 / 血 0）退兵营，多兵营取 id 小的', () => {
    const ruins = [
        hex(1, 'player', 'hq', 0, 'ruins'),
        hex(5, 'player', 'barracks'),
        hex(4, 'player', 'barracks'),
    ];
    assert.equal(zcReinforcementSpawnHexOf(ruins, 'player', 20), 4, '取 id 最小的兵营（确定性，回放才会一致）');
    //  主城还剩 0 血但没标 ruins：同样不算「活着」。
    const dead = [hex(1, 'player', 'hq', 0), hex(6, 'player', 'barracks')];
    assert.equal(zcReinforcementSpawnHexOf(dead, 'player', 20), 6);
});

test('① 出生格：主城与兵营都没了，退己方占据格里离野怪最近的那一格', () => {
    const hexes = [
        hex(2, 'player', 'none'),
        hex(7, 'player', 'none'),
        hex(30, 'player', 'none'),
    ];
    const positionOf = (h: { readonly id: number }) => ({ x: h.id, y: 0 });
    //  野怪在 x=9：距离 2、7、30 ⇒ 7 最近。
    assert.equal(zcReinforcementSpawnHexOf(hexes, 'player', 9, 9, 0, positionOf), 7);
    //  同距取 id 小的：野怪在 x=4.5（到 2 与 7 都是 2.5）。
    assert.equal(zcReinforcementSpawnHexOf(hexes, 'player', 9, 4.5, 0, positionOf), 2);
});

test('① 出生格：一格都没有就原地（回野怪自己那一格）', () => {
    const hexes = [hex(11, 'enemy', 'hq'), hex(12, 'enemy', 'none')];
    assert.equal(zcReinforcementSpawnHexOf(hexes, 'player', 5), 5);
    //  敌方建筑 / 敌方格子都不算「己方可用」，别把玩家扔进敌人老家。
    assert.equal(zcReinforcementSpawnHexOf([], 'player', 5), 5);
});

test('① 出生格：废墟的己方格不参与「最近」候选', () => {
    const hexes = [hex(2, 'player', 'none', 0, 'ruins'), hex(18, 'player', 'none')];
    assert.equal(zcReinforcementSpawnHexOf(hexes, 'player', 9, 9, 0, (h) => ({ x: h.id, y: 0 })), 18,
        'ruins 格连"占据格"都不算 —— 那是块焦土');
});

// ── ② 原地溶解：通知队列 + 渲染层消费 ───────────────────────────────────────

test('② 陨落通知：取走即空、上限裁剪、reset 清空并重置编号', () => {
    const queue = new ZCBattlePresentationQueue();
    queue.pushMonsterDeath(7);
    queue.pushMonsterDeath(Number.NaN);
    const drained = queue.drainMonsterDeaths();
    assert.deepEqual(drained.map((e) => e.hexId), [7], '非法 hexId 直接丢（同 pushBuildingShake 口径）');
    assert.equal(drained[0].id, 1, '编号从 1 起');
    assert.equal(queue.drainMonsterDeaths().length, 0, '读两次 = 同一格播两团死亡特效，必须取走即空');
    //  上限：攒爆了丢最老的（渲染层每帧取，这个上限只是防呆）。
    for (let i = 0; i < 20; i += 1) queue.pushMonsterDeath(i);
    const capped = queue.drainMonsterDeaths();
    assert.equal(capped.length, 8, 'MONSTER_DEATH_CAP = 8');
    assert.equal(capped[capped.length - 1].hexId, 19, '保留的是最新的那一批');
    queue.reset();
    queue.pushMonsterDeath(3);
    assert.equal(queue.drainMonsterDeaths()[0].id, 1, 'reset 后编号重置');
});

test('② 陨落特效：挂 mapLayer、按 hexId 去重，且不与真实单位 id 撞键', () => {
    const { FakeNode, makeEffectPool } = loadViews();
    const layer = new FakeNode('MapLayer');
    const { effectPool } = makeEffectPool({
        mapLayer: layer,
        deathFxPrefab: {
            make: () => {
                const fx = new FakeNode('DeathFx');
                // 没有 Animation ⇒ 走 1.1s 兜底时长，回收点仍在 `recycleDeathFx` 里。
                fx.getComponent = (() => null) as never;
                return fx;
            },
        },
    });
    //  池子只负责落坐标，换算在渲染层（`renderMonsterDeaths` 传的是 `mapToViewX/Y` 后的值，
    //  那条在下面「接线」用例里钉）；这里验的是「原样写进节点 + 沿用阵亡特效那一套」。
    effectPool.playMonsterDeathFx(10, 20, 4, 1);
    assert.equal(layer.children.length, 1);
    assert.deepEqual({ x: layer.children[0].position.x, y: layer.children[0].position.y }, { x: 10, y: 20 });
    //  同一格再来一条：去重（`-(hexId + 1)` 这一段键）。
    effectPool.playMonsterDeathFx(10, 20, 4, 1.1);
    assert.equal(layer.children.length, 1, '同一格只许播一团');
    //  野怪格的键是负数，真实单位 id 恒为正 ⇒ 单位 3 与「第 4 格」互不遮挡。
    effectPool.playDeathFx(0, 0, 3, 1);
    assert.equal(layer.children.length, 2, '单位 id 3 与「第 4 格」不能撞键');
    //  回收：`recycleDeathFx` 那张表是共用的，播完两团一起回池。
    effectPool.recycleDeathFx(99);
    assert.equal(layer.children.length, 0);
});

test('② 接线：模型报通知，渲染层在 renderDynamic 里按格心播、位置不钉在野怪脚下（改走出生格）', () => {
    assert.match(MODEL_SOURCE, /this\.presentation\.pushMonsterDeath\(building\.id\);/,
        '野怪血量归零那一拍必须报一条通知');
    assert.match(MODEL_SOURCE,
        /const spawnHexId = zcReinforcementSpawnHexOf\(\s*this\.state\.hexes, unit\.owner, building\.id, center\.x, center\.y,/,
        '出生格必须走四级兜底（主城 → 兵营 → 占据格 → 原地）');
    //  🔴 老代码无条件把落点钉回野怪正中心，于是「从基地生成」会被它拽回野怪脚下。
    assert.match(MODEL_SOURCE, /if \(spawnHexId === building\.id\) \{\s*reinforcement\.freeX = center\.x;/,
        '只有原地重生这一档才钉回野怪中心');

    assert.match(WORLD_SOURCE, /this\.renderMonsterDeaths\(frame, events\);/,
        'renderDynamic 里必须走这一拍（0.15s 节流的 renderStatic 会晚到）');
    assert.match(WORLD_SOURCE,
        /private renderMonsterDeaths\(frame: ZCGameRenderFrame, events: ZCBattlePresentationEvents\): void \{[\s\S]{0,600}playMonsterDeathFx\(\s*mapToViewX\(hex\.x\), mapToViewY\(hex\.y\), event\.hexId, now\);/,
        '按格心播阵亡特效');
    //  反向：野怪那一格不许再补出生光柱（否则尸体一根、基地一根）。
    assert.ok(!/if \(monsterView\.consumeMonsterCapturedFx\(\)\)/.test(WORLD_SOURCE),
        '野怪原地不再补出生光柱');
});

// ── ③ 出生光柱 130% ────────────────────────────────────────────────────────

test('③ 光柱倍率：常量 1.3，渲染层只对被收服的那只传它，其余单位传 1', () => {
    assert.equal(ZC_TAMED_SPAWN_FX_SCALE, 1.3, '用户原话「放大成 130%」');
    assert.match(WORLD_SOURCE,
        /this\.effectPool\.playSpawnFx\(this\.scene\.get\(entityId\)\.node, presentation\.now,\s*unit\.neutralReinforcement \? ZC_TAMED_SPAWN_FX_SCALE : 1\);/,
        '出生光柱按「是不是被收服的野怪」分档');
});

test('③ 光柱倍率：池化复用不累乘（永远写「烘焙值 × 倍率」的绝对值）', () => {
    const { FakeNode, makeEffectPool } = loadViews();
    const host = new FakeNode('ZCGameUnit');
    let created = 0;
    const { effectPool } = makeEffectPool({ spawnFxPrefab: {
        make: () => {
            created += 1;
            const fx = new FakeNode('SpawnFx');
            fx.setPosition(0, -28.2, 0);
            fx.setScale(0.4144, 0.4144, 1);   // prefab 的 `_lscale`
            fx.getComponent = (() => null) as never;
            return fx;
        },
    } });
    effectPool.playSpawnFx(host, 0, ZC_TAMED_SPAWN_FX_SCALE);
    const first = host.children[0];
    assert.ok(Math.abs(first.scale.x - 0.4144 * 1.3) < 1e-9,
        `130% 应写在烘焙值之上，实际 ${first.scale.x}`);
    //  播完回池，同一条节点再被复用时（`created` 不增加 = 真的复用了）仍是 0.4144 × 1.3，
    //  不能变成 0.4144 × 1.3 × 1.3。
    effectPool.recycleSpawnFx(99);
    effectPool.playSpawnFx(host, 100, ZC_TAMED_SPAWN_FX_SCALE);
    const reused = host.children[0];
    assert.equal(created, 1, '这一拍必须走池复用路径，否则测不到累乘');
    assert.ok(Math.abs(reused.scale.x - 0.4144 * 1.3) < 1e-9,
        `复用时不能累乘，实际 ${reused.scale.x}`);
    //  缺省倍率：一个字节都不写（prefab 烘焙值原样）—— `zcds-spawn-fx.test.ts` 钉的是这件事。
    effectPool.recycleSpawnFx(999);
    effectPool.playSpawnFx(host, 1000);
    assert.ok(Math.abs(host.children[0].scale.x - 0.4144) < 1e-9);
});

// ── ④ 本体 0.1 → 1 ─────────────────────────────────────────────────────────

test('④ 生成曲线：0 → 0.1、0.45s → 1，中间单调递增且不缺帧', () => {
    assert.equal(ZC_TAMED_SPAWN_GROW_FROM, 0.1, '用户原话「从 0.1 变化到 1」');
    assert.ok(Math.abs(zcTamedSpawnGrowScale(0) - 0.1) < 1e-12, '起点 10%');
    assert.ok(Math.abs(zcTamedSpawnGrowScale(ZC_TAMED_SPAWN_GROW_SECONDS) - 1) < 1e-12, '终点 100%');
    assert.ok(Math.abs(zcTamedSpawnGrowScale(-1) - 0.1) < 1e-12, '负数 / 非法 ⇒ 起点值');
    assert.ok(Math.abs(zcTamedSpawnGrowScale(Number.NaN) - 0.1) < 1e-12);
    assert.equal(zcTamedSpawnGrowScale(ZC_TAMED_SPAWN_GROW_SECONDS * 2), 1, '播完就封顶，不会越过 1');
    let previous = 0;
    for (let step = 0; step <= 20; step += 1) {
        const value = zcTamedSpawnGrowScale((ZC_TAMED_SPAWN_GROW_SECONDS * step) / 20);
        assert.ok(value >= previous, `第 ${step} 档回退了：${previous} → ${value}`);
        assert.ok(value >= 0.1 && value <= 1, `越界：${value}`);
        previous = value;
    }
    //  ease-out：前半段长得比线性快（否则「一出来就抖一下」）。
    const half = zcTamedSpawnGrowScale(ZC_TAMED_SPAWN_GROW_SECONDS / 2);
    assert.ok(half > (0.1 + 1) / 2, `中点应快于线性，实际 ${half}`);
});

test('④ 接线：起点与出生抖动同一拍，只对被收服的那只生效，播完清起点', () => {
    assert.match(UNIT_SOURCE, /playSpawnShake\(now: number\): void \{\s*this\.spawnShakeStartedAt = now;\s*this\.spawnGrowStartedAt = now;/,
        '两个动画都从 `isBirth` 那一拍起，起点必须同一个');
    assert.match(UNIT_SOURCE, /if \(unit\.neutralReinforcement && grown < ZC_TAMED_SPAWN_GROW_SECONDS\) \{\s*growScale = zcTamedSpawnGrowScale\(grown\);/,
        '只对被收服的野怪生效 —— 普通单位逐帧仍是 1');
    assert.match(UNIT_SOURCE, /if \(grown >= ZC_TAMED_SPAWN_GROW_SECONDS\) this\.spawnGrowStartedAt = null;/,
        '播完必须清起点（不清就是每帧一次无谓的减法，且重播语义变味）');
    assert.match(UNIT_SOURCE, /const bodyScale = \(unit\.bodyScale \?\? 1\) \* growScale;/,
        '生成缩放要叠在体型那一项上（与技能体型相乘，不覆盖）');
    //  回池 / 销毁都要清：不然新单位会带着上一条命的「长到一半」。
    const clears = UNIT_SOURCE.match(/this\.spawnGrowStartedAt = null;/g) ?? [];
    assert.ok(clears.length >= 3, `reset / onDestroy / 播完三处都要清，实际 ${clears.length} 处`);
});
