import { configSource } from './helpers/config-source';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { configureZCMap } from '../assets/script/app/zcds/model/ZCMapConfig';
import { loadPvpTables, type ZCPvpTables } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import { captureZCMatchConfig } from '../assets/script/app/zcds/model/ZCMatchConfig';
import { resolveUnitDefinition } from '../assets/script/app/zcds/model/ZCCombatCatalog';
import { buildZCVisualResourcePlan } from '../assets/script/app/zcds/model/ZCVisualResourcePlan';
import {
    ZC_EFFECT_PATHS,
    zcEffectAnchorOf,
    zcEffectFacingOffsetOf,
    zcEffectFlightOf,
    zcEffectLayerOfPath,
    zcEffectTrailOf,
} from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { assetExists, assetPath } from './helpers/asset-paths';

/**
 * 蘑菇族的普攻子弹换成**循环序列帧弹体 + 三角形拖尾 + 专属命中**（第 59 批，2026-11-27）。
 *
 * 用户原话：
 *  「风炮菇 的子弹更换成【风炮菇_子弹】，子弹飞行过程中播放循环动画，子弹带三角形拖尾
 *   （白色拖尾），子弹打中目标命中效果使用【风炮菇_子弹命中】」
 *  「水手菇的子弹更换成【水手菇_子弹】，子弹飞行过程中播放循环动画，子弹带三角形拖尾
 *   （蓝色拖尾），子弹打中目标命中效果使用【水手菇_子弹命中】……制作格式统一的预制」
 *
 * ## 这一批里「不看用例就会静默错」的四点
 *
 * 1. **水手菇必须单开一行 pvpSkill（30262）**。它的普攻原本借 `30261 弩兵普攻`
 *    （美术是 `冰法师_冰锥`），而 `30261` 同时被射手毒箭菇（68017）用着 ——
 *    直接改那一行，毒箭菇的箭会一起变成蘑菇子弹。
 * 2. **命中特效走的是弹道命中事件**，`durationSeconds = burstEffectSeconds ?? 0.5`。
 *    序列帧比 0.5s 还长就会被 `ZCGameModel` 按 `startedAt + durationSeconds` 提前摘掉，
 *    表现为「命中播一半没了」，而且不报错。
 * 3. **拖尾只在 `ZC_EFFECT_TRAIL_SPECS` 登记**，不进 prefab。数字是**宿主本地 px**
 *    （这两条没写 `nodeScale` ⇒ 就是屏上 px），改子弹尺寸时必须按同比例一起改。
 * 4. **`ZCVisualResourcePlan` 只收 `attackProfile` 的两格**。命中特效漏登记 = 命中那一刻
 *    什么都没画，且没有任何报错 —— 这是本项目反复踩的坑（见 `ZCVisualResourcePlan` 注释）。
 *
 * ## 尺寸口径
 *
 * prefab 的 `UITransform` 是**图集画布**（并集裁切后的原尺寸），可见尺寸只认 `offset`
 * 那个挂 `cc.Sprite` 的节点的 `_lscale`：`屏上 = 画布 × _lscale`。
 */

const TABLE_NAMES = [
    'pvpGlobal', 'pvpArtifact', 'pvpCard', 'pvpSkill', 'pvpCounter', 'pvpBond',
    'pvpTile', 'pvpPity', 'pvpTileGen', 'pvpTileGenParams',
    'skillAttrModifier', 'generalStar', 'pvpAttrMap', 'pvpModifierOverride',
    'pvpUnitGrowth', 'pvpSkillBinding', 'pvpStatus', 'pvpSkillPlan',
];

function readRows(name: string): Array<Record<string, unknown>> {
    const source = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

function readClient(name: string): Array<Record<string, unknown>> {
    return JSON.parse(readFileSync(
        `${configSource('client')}/${name}.json`, 'utf8')) as Array<Record<string, unknown>>;
}

function prepare(): void {
    loadPvpTables(Object.fromEntries(TABLE_NAMES.map((name) => [name, readRows(name)])) as unknown as ZCPvpTables);
    configureZCMap(JSON.parse(readFileSync(assetPath('config/maps/normal.json'), 'utf8')));
    captureZCMatchConfig();
}

interface IMushroomBullet {
    /** `ZC_EFFECT_PATHS` 里的键名（拖尾/锚点断言靠它反查）。 */
    readonly key: 'windCannonBullet' | 'windCannonBulletImpact' | 'sailorBullet' | 'sailorBulletImpact';
    /** 相对分包根的 prefab 路径（不带扩展名）。 */
    readonly path: string;
    /** 图集画布（prefab 里 `UITransform` 的 contentSize）。 */
    readonly canvas: { readonly width: number; readonly height: number };
    /** `offset` 节点的 `_lscale`（尺寸真源）。 */
    readonly scale: number;
    /** 屏上尺寸 = canvas × scale（美术给的验收值）。 */
    readonly screen: { readonly width: number; readonly height: number };
    readonly frames: number;
    readonly sample: number;
    /** 2 = Loop，1 = Normal（播一次）。 */
    readonly wrapMode: number;
    readonly impact: boolean;
    /** 源图文件名前缀（`atlas/` 里逐张落盘，帧序 = 文件名顺序）。 */
    readonly stem: string;
    /** 第一帧的序号；水手菇的命中序列从 `hit_02` 起，不是 0。 */
    readonly first: number;
    /** 序号补零位数（源图两种都有：`_0` 与 `_00`）。 */
    readonly digits: number;
}

const SETS: readonly IMushroomBullet[] = [
    {
        key: 'windCannonBullet',
        path: ZC_EFFECT_PATHS.windCannonBullet,
        canvas: { width: 116, height: 130 }, scale: 0.274,
        screen: { width: 31.8, height: 35.6 },
        frames: 12, sample: 12, wrapMode: 2, impact: false,
        stem: 'vfx_bullet_blue_01-idle_', first: 0, digits: 2,
    },
    {
        key: 'windCannonBulletImpact',
        path: ZC_EFFECT_PATHS.windCannonBulletImpact,
        canvas: { width: 303, height: 355 }, scale: 0.282,
        screen: { width: 85.4, height: 100.1 },
        frames: 12, sample: 28, wrapMode: 1, impact: true,
        stem: 'vfx_bullet_blue_01-hit_', first: 0, digits: 2,
    },
    {
        key: 'sailorBullet',
        path: ZC_EFFECT_PATHS.sailorBullet,
        canvas: { width: 153, height: 82 }, scale: 0.300,
        screen: { width: 45.9, height: 24.6 },
        frames: 6, sample: 12, wrapMode: 2, impact: false,
        stem: 'vfx_bullet_frog_01-idle_', first: 0, digits: 1,
    },
    {
        key: 'sailorBulletImpact',
        path: ZC_EFFECT_PATHS.sailorBulletImpact,
        canvas: { width: 247, height: 289 }, scale: 0.346,
        screen: { width: 85.5, height: 100.0 },
        frames: 10, sample: 24, wrapMode: 1, impact: true,
        //  源图 `hit_00/01` 是起手的空帧（全透明），生成器从 `hit_02` 起取 10 张。
        stem: 'vfx_bullet_frog_01-hit_', first: 2, digits: 2,
    },
];

const nameOf = (path: string): string => path.split('/').pop()!;
const dirOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
const prefabPathOf = (path: string): string => assetPath(`${path}.prefab`);
const jsonOf = (path: string): any => JSON.parse(readFileSync(path, 'utf8'));

/** `offset` 那个挂 `cc.Sprite` 的节点（尺寸真源），必须恰好一个。 */
function spriteNode(prefab: string): { name: string; scale: number } {
    const entries = jsonOf(prefabPathOf(prefab)) as Array<Record<string, any>>;
    const hits = entries.filter((entry) => {
        if (entry.__type__ !== 'cc.Node') return false;
        const types = (entry._components ?? []).map((ref: any) => entries[ref.__id__].__type__);
        return types.includes('cc.Sprite');
    });
    assert.equal(hits.length, 1, `${prefab} 里带 cc.Sprite 的节点应恰好 1 个，实际 ${hits.length}`);
    const node = hits[0];
    assert.equal(node._lscale.x, node._lscale.y, `${prefab} 的 ${node._name} 应等比缩`);
    return { name: node._name, scale: node._lscale.x };
}

function clipOf(set: IMushroomBullet): { duration: number; sample: number; wrapMode: number; frames: string[] } {
    const clipName = `${nameOf(set.path)}-${set.impact ? 'once' : 'loop'}`;
    const clip = jsonOf(`${assetPath(`${dirOf(set.path)}/anim/${clipName}.anim`)}`);
    const track = (clip._tracks ?? [])[0];
    assert.ok(track, `${clipName} 没有 spriteFrame 轨 ⇒ 弹体不会动`);
    const values = (track._channel?._curve?._values ?? []) as Array<{ __uuid__: string }>;
    return {
        duration: clip._duration,
        sample: clip.sample,
        wrapMode: clip.wrapMode,
        frames: values.map((item) => item.__uuid__.split('@')[0]),
    };
}

/* ─────────────────────────── 一、目录登记：路径 / 锚点 / 拖尾 ─────────────────────────── */

test('① 四条路径的层级与锚点：弹体压顶层、命中落在目标、都不吃 `flight`', () => {
    for (const set of SETS) {
        assert.equal(zcEffectLayerOfPath(set.path), 'top', `${set.path} 应在动态对象最上层`);
        //  `flight` 是「追踪导弹」那套（自行飞行的独立事件）；普通弹体由 projectile 事件带着走，
        //  登记了反而会多飞一遍。
        assert.equal(zcEffectFlightOf(set.path), null, `${set.path} 不该登记 flight`);
        assert.equal(zcEffectAnchorOf(set.path), set.impact ? 'target' : 'caster',
            `${set.path} 的落点口径变了`);
        //  素材正前方就是 +X（水手菇那颗圆头在右、水滴尾在左），朝向偏移必须「没登记」
        //  （= 0°，函数返回 null）—— 登记成正数/负值实机就会倒着飞，改这里不要回转 prefab。
        assert.equal(zcEffectFacingOffsetOf(set.path), null,
            `${set.path} 登记了朝向偏移 ⇒ 实机可能倒着飞`);
    }
});

test('② 三角形拖尾只挂在两颗弹体上：风炮菇白、水手菇青，命中一律不拖', () => {
    const wind = zcEffectTrailOf(ZC_EFFECT_PATHS.windCannonBullet);
    assert.ok(wind, '风炮菇子弹没有拖尾 ⇒ 用户要的「三角形拖尾」没做');
    assert.deepEqual(wind!.color, [255, 255, 255], '风炮菇拖尾是白色');
    const sailor = zcEffectTrailOf(ZC_EFFECT_PATHS.sailorBullet);
    assert.ok(sailor, '水手菇子弹没有拖尾');
    assert.deepEqual(sailor!.color, [0, 224, 240],
        '水手菇拖尾按用户给的示意取青色（取样自参考图 (0,224,216)，与弹体主色同族，不是纯蓝）');

    //  几何与第 57 批那七条同一套公式：长度一致、根半宽跟着主体走、尖端收成一根线。
    for (const spec of [wind!, sailor!]) {
        assert.equal(spec.length, 67.2, '整批共用同一组长度 ⇒ 看上去是同一套拖尾');
        assert.equal(spec.slices, 12);
        assert.equal(spec.tipHalfWidth, 1.05, '尖端必须收成一根线，否则是梯形不是三角形');
        assert.ok(spec.rootHalfWidth >= 8 && spec.rootHalfWidth <= 13.44,
            `根半宽 ${spec.rootHalfWidth} 越界（下限 8 / 上限 13.44，同第 57 批）`);
        assert.ok(spec.startX < 0, '拖尾画在宿主本地 −X（主体后半段起笔）');
    }
    assert.equal(wind!.startX, -13.5, '风炮菇弹体 31.8 宽 ⇒ 起笔在 -13.5');
    assert.equal(sailor!.startX, -19.5, '水手菇弹体 45.9 宽 ⇒ 起笔在 -19.5');

    for (const set of SETS.filter((item) => item.impact)) {
        assert.equal(zcEffectTrailOf(set.path), null, `${set.path} 是命中特效，不该拖尾`);
    }
});

/* ─────────────────────────── 二、prefab / 图集 / 序列帧 ─────────────────────────── */

test('③ prefab 结构：两级（根 + offset），尺寸节点 = 屏上尺寸真源', () => {
    for (const set of SETS) {
        const entries = jsonOf(prefabPathOf(set.path)) as Array<Record<string, any>>;
        const nodes = entries.filter((entry) => entry.__type__ === 'cc.Node');
        assert.deepEqual(nodes.map((node) => node._name), [nameOf(set.path), 'offset'],
            `${set.path} 的节点结构变了（生成器 tools/fx/build_mushroom_bullet_fx.py 的产物是恒定的两级）`);

        //  画布尺寸 = 并集裁切后的原图像素，可见尺寸只认 offset 的 `_lscale`。
        const transform = entries.find((entry) => entry.__type__ === 'cc.UITransform')!;
        assert.deepEqual(transform._contentSize, { __type__: 'cc.Size', width: set.canvas.width, height: set.canvas.height });
        const sprite = spriteNode(set.path);
        assert.equal(sprite.name, 'offset');
        assert.ok(Math.abs(sprite.scale - set.scale) < 1e-6,
            `${set.path} 的 _lscale 是 ${sprite.scale}，应为 ${set.scale}`);
        const screen = { width: set.canvas.width * sprite.scale, height: set.canvas.height * sprite.scale };
        assert.ok(Math.abs(screen.width - set.screen.width) < 0.1 && Math.abs(screen.height - set.screen.height) < 0.1,
            `${set.path} 屏上 ${screen.width.toFixed(1)}×${screen.height.toFixed(1)}，应为 ${set.screen.width}×${set.screen.height}`);

        //  序列帧靠动画组件播，`playOnLoad` 必须关掉交给视图控制（否则池化复用会一直重播）。
        const animation = entries.find((entry) => entry.__type__ === 'cc.Animation')!;
        assert.equal(animation.playOnLoad, false, `${set.path} 的 playOnLoad 必须为 false`);

        const spriteComp = entries.find((entry) => entry.__type__ === 'cc.Sprite')!;
        assert.equal(spriteComp._sizeMode, 0, 'CUSTOM 之外的模式会按贴图重算尺寸，_lscale 就白配了');
        assert.equal(spriteComp._isTrimmedMode, false, '裁切模式会让序列帧每帧尺寸抖动');
    }
});

test('④ 序列帧：帧数 / 采样 / wrapMode / 帧序与 atlas 落盘顺序一致', () => {
    for (const set of SETS) {
        const clip = clipOf(set);
        assert.equal(clip.frames.length, set.frames, `${set.path} 的帧数变了`);
        assert.equal(clip.sample, set.sample, `${set.path} 的采样率变了`);
        assert.equal(clip.wrapMode, set.wrapMode,
            `${set.path} 的 wrapMode 应为 ${set.wrapMode}（2 = 循环弹体 / 1 = 命中播一次）`);
        const expected = set.frames / set.sample;
        assert.ok(Math.abs(clip.duration - expected) < 1e-3,
            `${set.path} 时长 ${clip.duration} 应为 ${set.frames}/${set.sample} = ${expected.toFixed(4)}`);

        //  帧序 = atlas 目录里 png 本身的顺序；逐帧 uuid 必须真的能在磁盘上找到
        //  （找不到 = 引用了一份不存在的贴图，运行时是纯空白）。
        const atlasDir = `${dirOf(set.path)}/atlas`;
        const uuids = collectAtlasUuids(atlasDir, set);
        assert.equal(uuids.length, set.frames,
            `${set.path} 的 atlas 里有 ${uuids.length} 张图，clip 要 ${set.frames} 帧`);
        for (const [index, uuid] of clip.frames.entries()) {
            assert.equal(uuid, uuids[index],
                `${set.path} 第 ${index + 1} 帧的贴图对不上（帧序错 = 动画倒放/跳帧）`);
        }
    }
});

/** atlas 目录下这一套序列帧的 uuid（按源图序号排序 —— 与生成器写入顺序同一口径）。 */
function collectAtlasUuids(dir: string, set: IMushroomBullet): string[] {
    const out: string[] = [];
    for (let offset = 0; offset < set.frames; offset += 1) {
        const stem = `${set.stem}${String(set.first + offset).padStart(set.digits, '0')}`;
        const relative = `${dir}/${stem}.png.meta`;
        assert.ok(assetExists(relative), `${dir} 里缺 ${stem}.png`);
        out.push(JSON.parse(readFileSync(assetPath(relative), 'utf8')).uuid);
    }
    return out;
}

test('⑤ 命中序列帧不能比命中事件的寿命长（0.5s 默认值）', () => {
    //  弹道命中：`durationSeconds = projectile.burstEffectSeconds ?? 0.5`（`ZCAttackResolutionSystem`
    //  的 `resolveProjectileHit`）。超了会被 `ZCGameModel` 按 `startedAt + durationSeconds`
    //  提前摘掉，表现是「命中播一半没了」—— 抬采样率就是为了躲这一刀。
    const HIT_EVENT_SECONDS = 0.5;
    for (const set of SETS.filter((item) => item.impact)) {
        const clip = clipOf(set);
        assert.ok(clip.duration <= HIT_EVENT_SECONDS,
            `${set.path} 播完要 ${clip.duration}s，超过命中事件的 ${HIT_EVENT_SECONDS}s`);
        //  别反过来把采样压到看不清：0.417 / 0.429 是「刚好塞进 0.5s」的实测值。
        assert.ok(clip.duration > 0.35, `${set.path} 采样过快（${clip.duration}s），12/10 帧一闪就没了`);
    }
});

/* ─────────────────────────── 三、配表：唯一一份真值源 ─────────────────────────── */

test('⑥ 配表三写：30262 单开水手菇普攻，30401 换风炮菇的子弹', () => {
    prepare();
    const skills = readRows('pvpSkill');
    const client = readClient('pvpSkill');
    const bySkillId = (rows: Array<Record<string, unknown>>, id: number) =>
        rows.find((row) => Number(row.skillId) === id)!;

    const sailor = bySkillId(skills, 30262);
    assert.ok(sailor, 'pvpSkill 里没有 30262');
    assert.equal(sailor.name, '水手菇普攻');
    assert.equal(sailor.effectPrefabPath, ZC_EFFECT_PATHS.sailorBullet);
    assert.equal(sailor.impactEffectPrefabPath, ZC_EFFECT_PATHS.sailorBulletImpact);

    const wind = bySkillId(skills, 30401);
    assert.equal(wind.effectPrefabPath, ZC_EFFECT_PATHS.windCannonBullet);
    assert.equal(wind.impactEffectPrefabPath, ZC_EFFECT_PATHS.windCannonBulletImpact);

    //  remoteRef ↔ client：掉一份就是「编辑器里看着对、进游戏是旧美术」。
    for (const id of [30262, 30401]) {
        const remoteRow = bySkillId(skills, id);
        const clientRow = bySkillId(client, id);
        assert.ok(clientRow, `client/pvpSkill.json 缺 ${id}`);
        for (const key of ['name', 'mode', 'projectileSpeed', 'empoweredEvery', 'empoweredSkillId',
            'cooldown', 'trigger', 'onHitStatusId', 'effectPrefabPath', 'impactEffectPrefabPath']) {
            assert.equal(String(clientRow[key] ?? ''), String(remoteRow[key] ?? ''),
                `${id} 的 ${key} 两份不一致（改配表要三写：源表 + remoteRef + client json）`);
        }
    }

    //  卡牌 → 技能：水手菇指向自己那一行，毒箭菇一个字不动。
    const cards = readRows('pvpCard');
    assert.equal(cards.find((card) => Number(card.id) === 68011)!.unitSkillId, 30262);
    assert.equal(cards.find((card) => Number(card.id) === 68017)!.unitSkillId, 30261,
        '毒箭菇被顺手改了 —— 用户明确要求它保持原样');
    assert.equal(cards.find((card) => Number(card.id) === 68013)!.unitSkillId, 30401);
});

test('⑦ 参数袋的键跟着普攻行走：绑定表与成长链都必须指到 30262', () => {
    prepare();
    //  参数袋键 = `${unitId}:${pvpSkillId}`（`ZCSkillRuntime.compileBindings` 与
    //  `ZCAttackResolutionSystem.skillRuntimeOf` 两处必须同源）。只改 pvpCard 不改这两张表，
    //  孢子凝珠（101104）那类「行为技能带参数」的会**静默失效**：技能还在放，参数全丢。
    const bindings = readRows('pvpSkillBinding')
        .filter((row) => String(row.targetUnitId) === '68011');
    assert.equal(bindings.length, 1, '68011 的技能绑定行数变了');
    assert.equal(bindings[0].pvpSkillId, 30262, '绑定表还指 30261 ⇒ 强化箭的穿透次数会丢');
    assert.equal(bindings[0].legacySkillId, 36261, '强化技能（36261）这一列不该跟着改');

    const plans = readRows('pvpSkillPlan').filter((row) => String(row.unitId) === '68011');
    assert.equal(plans.length, 62, '68011 的成长链行数变了（原本 62 行）');
    for (const row of plans) {
        assert.equal(row.pvpSkillId, 30262,
            `成长链 ${row.modifierId} 还指 30261 ⇒ 参数袋键对不上`);
    }

    //  client 版同步（转表会把 remoteRef 与 client 分别产出，漏一份就是两边读到的不是同一个技能）。
    for (const row of readClient('pvpSkillBinding').filter((item) => String(item.targetUnitId) === '68011')) {
        assert.equal(row.pvpSkillId, 30262);
    }
    for (const row of readClient('pvpSkillPlan').filter((item) => String(item.unitId) === '68011')) {
        assert.equal(row.pvpSkillId, 30262);
    }
});

/* ─────────────────────────── 四、资源计划：漏收 = 命中那一刻什么都不画 ─────────────────────────── */

test('⑧ 四条美术都进本局加载清单（含命中特效）', () => {
    prepare();
    const wind = resolveUnitDefinition('68013').attackProfile;
    const sailor = resolveUnitDefinition('68011').attackProfile;
    assert.equal(wind.effectPrefabPath, ZC_EFFECT_PATHS.windCannonBullet);
    assert.equal(wind.impactEffectPrefabPath, ZC_EFFECT_PATHS.windCannonBulletImpact);
    assert.equal(sailor.effectPrefabPath, ZC_EFFECT_PATHS.sailorBullet);
    assert.equal(sailor.impactEffectPrefabPath, ZC_EFFECT_PATHS.sailorBulletImpact);

    const plan = buildZCVisualResourcePlan(
        [resolveUnitDefinition('68013'), resolveUnitDefinition('68011')],
        { skillPlans: [], textOverrides: new Map() });
    for (const set of SETS) {
        assert.ok(plan.effectPaths.includes(set.path), `${set.path} 没进加载清单`);
    }
});
