import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { zcBeamSpecOf, zcBeamWidthScaleOf } from '../assets/script/app/zcds/view/ZCBeamEffect';
import { assetPath } from './helpers/asset-paths';

/**
 * **法师职业普攻子弹特效统一缩到 70%**（2026-10-30 需求）。
 *
 * 用户原话：「战斗中，所有的法师职业的普通攻击子弹特效改小比例成70%」。
 * 追问后定的两条边界（用户亲选）：
 *  1. 共用的 prefab **照缩、接受连带** —— 冰锥（泰兰德也用）、雷电（磁电菇也用）跟着变小；
 *  2. 阿尔萨斯普攻 `mode === 'melee'`（践踏环，不是子弹），**跳过不动**。
 *     2026-11-15 蘑菇整族重排后他已改回**战士**（`traits.attack=战士`、射程 45，
 *     与源表 `attackStyle=1` 一致），从法师名单里移出，只保留「近战 prefab 不缩」这个用途。
 *
 * ## 口径：尺寸只认 prefab 里**带 `cc.Sprite` 那个节点**的 `_lscale`
 *
 * 这个节点可能在根（`子弹_新怪物`、`镭射飞龙_普攻`），也可能在 `offset` 中间层（其余 6 个）。
 * 「找根节点」/「找 `offset`」都只是单个案例，不是规律 —— 所以下面的
 * {@link spriteNodeScale} 按「哪个节点挂了 `cc.Sprite`」去找，找不到或多于一个都直接失败。
 *
 * `ZCCombatEffectView.render` 里那句 `spriteNode.setScale(Vec3.ONE)` 归的是它**自带的兜底
 * Sprite**，碰不到 prefab 实例，所以这次改动**一行代码都不用动**。
 *
 * ⚠️ 光束类（镭射飞龙）是唯一例外：`render` 每帧把 `scaleX` 覆盖成
 * `length / beamCanvasWidth`，**x 写了也白写**；粗细只认根节点 `y`（`beamBaseScaleY`）。
 */

const ROOT = join(__dirname, '..');
const SHRINK = 0.7;

interface IMageAttack {
    readonly unitId: number;
    readonly name: string;
    readonly skillId: number;
    /** 相对分包根的 prefab 路径（不带 `.prefab`）。 */
    readonly prefab: string;
    /** 改前 `_lscale`（用户说的「70%」就是相对它）。 */
    readonly before: { x: number; y: number };
    /** 改后 `_lscale`。 */
    readonly after: { x: number; y: number };
    /** 光束：`scaleX` 每帧被长度覆盖，只缩 `y`。 */
    readonly beam?: boolean;
    /** 2026-11-03 SVN 换皮：美术直接烘焙终值，70% 两段式比例断言不适用。 */
    readonly rebaked?: boolean;
}

/**
 * 8 个法师**全部纳入本次改动**（机甲菇 2026-11-15 起改回战士，见 {@link MELEE_MAGE}）。
 * 顺序 = `pvpCard.id` 顺序，方便和配置表对照。
 */
const MAGES: readonly IMageAttack[] = [
    {
        unitId: 68003, name: '火焰树妖', skillId: 30711,
        prefab: 'units/projectiles/火焰树妖_普攻/火焰树妖_普攻',
        before: { x: 0.5, y: 0.5 }, after: { x: 0.35, y: 0.35 },
    },
    {
        unitId: 68010, name: '镭射飞龙', skillId: 30719,
        prefab: 'units/projectiles/镭射飞龙_普攻/镭射飞龙_普攻',
        // 光束：canvas 宽由 `length` 撑，`x` 恒 1 才有意义（写了会被覆盖，反而误导）。
        before: { x: 1, y: 1 }, after: { x: 1, y: 0.7 }, beam: true,
    },
    {
        // 2026-11-27 第 59 批：水手菇**换了专属子弹**（`水手菇_子弹`，序列帧循环弹体），
        // 不再是和毒箭菇共用的「冰法师_冰锥」。因此这一条也**没有镜像负号**了 —— 新
        // prefab 的正前方就是 +X，`offset` 是正等比 0.3（尺寸由生成器烘焙成终值）。
        unitId: 68011, name: '水手菇', skillId: 30262,
        prefab: 'units/projectiles/水手菇_子弹/水手菇_子弹',
        before: { x: 0.3, y: 0.3 }, after: { x: 0.3, y: 0.3 }, rebaked: true,
    },
    {
        unitId: 68016, name: '磁电菇', skillId: 30231,
        // 2026-11-15 蘑菇整族重排：本卡从「战士」改回**法师**（源表 `attackStyle=2`、
        // 射程 550，普攻技能 30231「雷法师普攻」本来就是 projectile），于是和雷蕉共用同一份
        // prefab —— 缩放口径与雷蕉完全一致（同样是美术烘焙终值）。
        prefab: 'units/projectiles/雷弹攻击/雷弹攻击',
        before: { x: 0.78, y: 0.78 }, after: { x: 0.78, y: 0.78 }, rebaked: true,
    },
    {
        unitId: 68022, name: '雷蕉', skillId: 30231,
        // 2026-11-03 SVN：美术整体换皮，`雷法师_雷电` ⇒ `磁电菇_子弹攻击`；
        // 2026-11-06 SVN：雷电系再次换皮，`磁电菇_子弹攻击` ⇒ `雷弹攻击`（电池弹体 + 雷弹命中受击）。
        // 两轮都一样：新 prefab 的 scale 由美术/预制直接烘焙成终值（旧 70% 两段式不再适用），
        // 所以走 `rebaked`（比例恒为 1，绝对值就是 prefab 根节点的 `_lscale`）。
        prefab: 'units/projectiles/雷弹攻击/雷弹攻击',
        before: { x: 0.78, y: 0.78 }, after: { x: 0.78, y: 0.78 }, rebaked: true,
    },
    {
        unitId: 68024, name: '急冻瓜', skillId: 30671,
        prefab: 'units/projectiles/子弹_新怪物/子弹_新怪物',
        // 这个 prefab 没有 `offset` 中间层，Sprite 直接挂在根上 —— 尺寸也就在根上。
        before: { x: 1, y: 1 }, after: { x: 0.7, y: 0.7 },
    },
    {
        unitId: 68026, name: '麻辣铁锅', skillId: 30181,
        prefab: 'units/projectiles/火法师_新子弹/火法师_新子弹',
        before: { x: 0.666667, y: 0.666667 }, after: { x: 0.466667, y: 0.466667 },
    },
    {
        // 2026-11-30 第 65 批：用户「篮球少年的普通攻击特效更换成 篮球 / 子弹移动中带白色拖尾 /
        // 篮球自身的 Z 轴持续旋转 1 秒转 2 圈」⇒ 弹体换成「卡牌常用子弹物件/篮球」。
        // 尺寸由 `tools/build_card_bullet_fx.py` 按整批口径烘焙（等效直径 33.6 屏上 px ⇒
        // body `_lscale 0.256`），旧的「改成 0.5×70%」两段式不再适用，走 `rebaked`。
        // 这条现在守的是「换了弹体之后，缩放仍是生成器烘焙值、没人手改过 prefab」。
        unitId: 68030, name: '篮球天才', skillId: 30702,
        prefab: 'units/projectiles/卡牌常用子弹物件/篮球',
        before: { x: 0.256, y: 0.256 }, after: { x: 0.256, y: 0.256 }, rebaked: true,
    },
    {
        unitId: 68034, name: '魔术师', skillId: 30710,
        prefab: 'units/projectiles/魔法师_普攻/魔法师_普攻',
        before: { x: 0.5, y: 0.5 }, after: { x: 0.35, y: 0.35 },
    },
];

/**
 * 第 9 个法师，**故意不动**：普攻是近战践踏环，且和爆锤莲王（战士，68027）共用
 * `重骑兵_践踏`。缩它等于顺手改了战士的普攻，用户明确否掉了。
 *
 * 2026-11-15 起它**不再是法师**：`PVP-卡牌.xlsx` 把它改回战士（`traits.attack=战士`、
 * `unitAttackRange=45`、`attackStyle=1`），与普攻技能 30241 的 `mode=melee` 一致。
 * 这条仍保留，但它现在的身份是「战士的近战普攻样本」——用来钉住「近战 prefab 不缩」。
 */
const MELEE_MAGE = { unitId: 68015, name: '机甲菇', skillId: 30241, prefab: 'units/projectiles/重骑兵_践踏/重骑兵_践踏' };

/**
 * 毒箭菇（旧名「毒箭蘑菇」/「泰兰德」）**仍在用** 30261「弩兵普攻」的冰锥。
 *
 * 2026-11-27 第 59 批之前，水手菇也挂在 30261 上，这条名单原本记的是「被连带改小的射手」；
 * 现在水手菇有了专属行 30262 + `水手菇_子弹`（用户口径「子弹更换成【水手菇_子弹】」），
 * 连带关系消失，这条改成守**剩下的那一位**：冰锥那份美术的朝向约定是 `x < 0`（镜像），
 * 改成正值它就倒着飞。哪天毒箭菇也换专属子弹，这条要跟着搬走。
 */
const ICE_CONE = {
    unitId: 68017, name: '毒箭菇', role: '射手', skillId: 30261,
    prefab: 'units/projectiles/冰法师_冰锥/冰法师_冰锥',
};

const prefabFile = (prefab: string): string => `${prefab}.prefab`;

function readText(relative: string): string {
    return readFileSync(join(ROOT, assetPath(relative)), 'utf8');
}

const readJson = (relative: string): any => JSON.parse(readText(relative));

function readRows(name: string): Array<Record<string, any>> {
    const source = JSON.parse(readFileSync(join(ROOT, `assets/remoteRef/${name}.json`), 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source as Array<Record<string, any>>;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

/**
 * prefab 里**带 `cc.Sprite` 的那个节点**的名字与 `_lscale`（= 尺寸真源）。
 *
 * 数量必须恰好 1：0 个说明找错了节点，2 个以上说明得先定「哪个 Sprite 才代表可见尺寸」。
 */
function spriteNodeScale(prefab: string): { name: string; x: number; y: number } {
    const entries = readJson(prefabFile(prefab)) as Array<Record<string, any>>;
    const hits = entries.filter((entry) => {
        if (entry.__type__ !== 'cc.Node') return false;
        const types = (entry._components ?? []).map((ref: any) => entries[ref.__id__].__type__);
        return types.includes('cc.Sprite');
    });
    assert.equal(hits.length, 1, `${prefab} 里带 cc.Sprite 的节点应恰好 1 个，实际 ${hits.length} 个`);
    const node = hits[0];
    return { name: node._name, x: node._lscale.x, y: node._lscale.y };
}

const near = (actual: number, expected: number, eps = 1e-6): boolean => Math.abs(actual - expected) < eps;

test('① 名单：pvpCard 里恰好 8 个法师，全部走投射物（阿尔萨斯 2026-11-15 起改回战士）', () => {
    const cards = readRows('pvpCard');
    const mages = cards.filter((card) => card.traits && card.traits.attack === '法师');
    assert.deepEqual(
        mages.map((card) => card.id).sort((a: number, b: number) => a - b),
        MAGES.map((mage) => mage.unitId).sort((a, b) => a - b),
        '法师名单变了 ⇒ 新法师要不要一起缩，得先回答这个问题',
    );
    // 名单里的 prefab 不是手抄的：逐条回配置表核对，防止「改了名字相近的另一个特效」。
    const skills = readRows('pvpSkill');
    for (const mage of MAGES) {
        const card = cards.find((item) => item.id === mage.unitId)!;
        assert.equal(card.name, mage.name);
        assert.equal(card.unitSkillId, mage.skillId, `${mage.name} 的普攻技能 id 变了`);
        const row = skills.find((item) => item.skillId === mage.skillId)!;
        assert.equal(row.effectPrefabPath, mage.prefab, `${mage.name} 的普攻特效路径变了`);
        assert.equal(row.mode, 'projectile', `${mage.name} 不再是投射物，这条用例的前提就没了`);
    }

    //  阿尔萨斯现在挂在战士档：普攻仍是近战践踏环，不能顺手并进 MAGES。
    const meleeCard = cards.find((item) => item.id === MELEE_MAGE.unitId)!;
    assert.equal(meleeCard.traits.attack, '战士', '阿尔萨斯要是变回法师了，就得把他并进 MAGES');
    assert.equal(meleeCard.unitAttackRange, 45, '战士射程档是 45');
    const melee = skills.find((item) => item.skillId === MELEE_MAGE.skillId)!;
    assert.equal(melee.mode, 'melee', '阿尔萨斯要是改成投射物了，就得把他并进 MAGES');
});

test('② 缩放：8 个 prefab 的尺寸节点 = 改前 × 70%（绝对值 + 比例双断言）', () => {
    for (const mage of MAGES) {
        const scale = spriteNodeScale(mage.prefab);
        assert.ok(near(scale.x, mage.after.x) && near(scale.y, mage.after.y),
            `${mage.name}（${mage.prefab}）${scale.name} 是 ${scale.x}/${scale.y}，应为 ${mage.after.x}/${mage.after.y}`);
        // 关系也要守住：以后谁把基线改了却忘了 70%，绝对值那条可能刚好还绿。
        const ratioX = mage.beam || mage.rebaked ? 1 : scale.x / mage.before.x;
        const ratioY = mage.rebaked ? 1 : scale.y / mage.before.y;
        assert.ok(near(ratioX, mage.beam || mage.rebaked ? 1 : SHRINK, 1e-4),
            `${mage.name} x 缩放比例 ${ratioX.toFixed(4)} 应为 ${mage.beam || mage.rebaked ? 1 : SHRINK}`);
        assert.ok(near(ratioY, mage.rebaked ? 1 : SHRINK, 1e-4),
            `${mage.name} y 缩放比例 ${ratioY.toFixed(4)} 应为 ${mage.rebaked ? 1 : SHRINK}`);
    }
});

test('③ 冰锥的负号必须留着（x<0 是镜像朝向，不是「大小」）', () => {
    const scale = spriteNodeScale(ICE_CONE.prefab);
    assert.ok(scale.x < 0, `冰锥 x 应仍为负（镜像），实际 ${scale.x}`);
    assert.ok(near(scale.y, -scale.x), `镜像要等比：|x| ${-scale.x} 应等于 y ${scale.y}`);

    // 前提守卫：毒箭菇确实还挂在这一行上（否则「谁在用冰锥」就变了，这条要搬走）。
    const cards = readRows('pvpCard');
    const card = cards.find((item) => item.id === ICE_CONE.unitId)!;
    assert.equal(card.unitSkillId, ICE_CONE.skillId,
        `${ICE_CONE.name} 不再挂 30261 ⇒ 冰锥的镜像约定要跟着搬`);

    // 反向守卫：水手菇已经不吃这份美术了，别再挂回来。
    const sailor = cards.find((item) => item.id === 68011)!;
    assert.notEqual(sailor.unitSkillId, ICE_CONE.skillId,
        '水手菇又挂回冰锥了？那专属子弹（第 59 批）就白做了');
});

test('④ 光束（镭射飞龙）：只缩粗细，x 恒 1 —— 长度由每帧的 scaleX 撑，缩 x 无意义', () => {
    const dragon = MAGES.find((mage) => mage.beam)!;
    const scale = spriteNodeScale(dragon.prefab);
    assert.equal(scale.x, 1, 'scaleX 每帧被 length / beamCanvasWidth 覆盖，写别的值只会误导');
    assert.ok(near(scale.y, 0.7), `光柱粗细（根节点 y）应为 0.7，实际 ${scale.y}`);

    // 前提守卫：这个路径确实登记成光束了，否则「x 无意义」不成立（会走「移动小图」弹道）。
    const spec = zcBeamSpecOf(dragon.prefab);
    assert.ok(spec, 'ZCBeamEffect 没登记这个路径 ⇒ 它其实是普通子弹，x 就有意义了');

    // 真正的算式（2026-11-10 换新素材后的口径）：粗细 = 画布高 × widthScale。
    // `applyBeamStretch` 把它作为**绝对值**写到 visualNode.scaleY —— prefab 根节点的 0.7
    // 被覆盖而不是相乘，否则池化复用下从旧 scale.y 读值会累乘污染（0.7→0.8→1.36…）。
    // 普攻 30719：73 × 0.8 = 58.4px。新素材（700×73）的亮芯只有 4.6px、柔光带 52px，
    // 0.8 是按「发光总量对齐旧素材」反推的（旧 640×53 用 1.26），见 `ZCBeamEffect.widthScale`。
    // 带强化的「镭射死光」30845 挂同一份美术（倍率 1.3 ⇒ 75.92px）。
    // 画布高从 prefab 的 UITransform 现取，不从注释里抄。
    const canvasHeight = (readJson(prefabFile(dragon.prefab)) as Array<Record<string, any>>)
        .find((entry) => entry.__type__ === 'cc.UITransform')!._contentSize.height;
    assert.equal(canvasHeight, 73, '光束画布高变了 ⇒ 下面两个像素值要重算');
    const thickness = (skillId: number): number => canvasHeight * zcBeamWidthScaleOf(spec!, skillId);
    assert.ok(Math.abs(thickness(30719) - 58.4) < 0.1, `普攻光柱高 ${thickness(30719).toFixed(2)}px 应约 58.4`);
    assert.ok(Math.abs(thickness(30845) - 75.92) < 0.1, `镭射死光高 ${thickness(30845).toFixed(2)}px 应约 75.92`);
    assert.ok(near(thickness(30845) / thickness(30719), 1.3, 1e-9), '死光恒比普攻粗 30%（同一份美术）');

    // 别处不许再乘一遍根节点缩放 —— 乘两遍就成了 49%。
    // （`beamBaseScaleY` 只允许出现在注释里 —— 字段本身已被移除。）
    const viewSource = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCCombatEffectView.ts'), 'utf8');
    assert.ok(!/beamBaseScaleY\s*[=.]/.test(viewSource),
        'beamBaseScaleY 的赋值/读取必须移除（读旧 scale.y 会累乘污染，0.7 bake 进 widthScale）');
    assert.match(viewSource, /setScale\(\s*stretch\.scaleX,\s*zcBeamWidthScaleOf\(this\.beamSpec, skillId\)/,
        'applyBeamStretch 必须把宽度作为绝对值写入 scaleY（覆盖 prefab 的 0.7）');
});

test('⑤ 30262 是给水手菇单开的行：数值逐字复刻 30261，只换美术', () => {
    const cards = readRows('pvpCard');
    const skills = readRows('pvpSkill');
    const base = skills.find((item) => item.skillId === ICE_CONE.skillId)!;
    const own = skills.find((item) => item.skillId === 30262);
    assert.ok(own, 'pvpSkill 里没有 30262 ⇒ 水手菇的专属普攻行没落表');

    // 用户口径是「换子弹」，不是「改数值」—— 两边共用的那一票列必须逐字相等。
    for (const key of ['mode', 'projectileSpeed', 'empoweredEvery', 'empoweredSkillId',
        'cooldown', 'trigger', 'onHitStatusId', 'areaRadius']) {
        assert.equal(own![key], base[key], `30262 的 ${key} 必须与 30261 一致（只换美术）`);
    }
    assert.equal(own!.effectPrefabPath, 'units/projectiles/水手菇_子弹/水手菇_子弹');
    assert.equal(own!.impactEffectPrefabPath, 'units/projectiles/水手菇_子弹命中/水手菇_子弹命中');
    assert.notEqual(base.effectPrefabPath, own!.effectPrefabPath,
        '两行还共用同一份美术 ⇒ 那这条拆分就没意义，该删');

    // 毒箭菇一个字不动：还吃冰锥 + 通用命中（没额外命中特效）。
    const shooter = cards.find((item) => item.id === ICE_CONE.unitId)!;
    assert.equal(shooter.unitSkillId, ICE_CONE.skillId, '毒箭菇被顺手改了 ⇒ 用户明确说「毒箭菇不动」');
    assert.equal(base.effectPrefabPath, ICE_CONE.prefab);
    assert.equal(base.impactEffectPrefabPath, null, '30261 别顺手加命中特效 —— 那是毒箭菇那一发');
});

test('⑥ 阿尔萨斯（近战践踏）= 跳过：重骑兵_践踏 仍是 1/1', () => {
    const scale = spriteNodeScale(MELEE_MAGE.prefab);
    assert.deepEqual([scale.x, scale.y], [1, 1],
        '近战践踏环不缩（用户口径「子弹特效」）—— 顺带也保住了爆锤莲王的普攻');
});

test('⑦ 结构：每个 prefab 的尺寸节点唯一、落盘是干净 LF', () => {
    for (const mage of [...MAGES, MELEE_MAGE]) {
        // 顺带断言「没被写成 CRLF」—— 文本模式重写会把整个 prefab 变成 \r\n，
        // 数值全对但文件全脏，这是本项目踩过的坑。
        assert.ok(!readText(prefabFile(mage.prefab)).includes('\r'), `${mage.prefab} 混进了 CRLF`);
        const scale = spriteNodeScale(mage.prefab);
        //  三种合法的「尺寸节点」写法：`offset`（冰法师那批的中间层）、`body`
        //  （`tools/build_card_bullet_fx.py` 生成的那批：缩放 + 抖动 + 自转都挂它，2026-11-30
        //  第 65 批篮球天才换弹体后这条名单里第一次出现）、或与 prefab 同名的根节点。
        assert.ok(scale.name === 'offset' || scale.name === 'body' || scale.name.includes(mage.prefab.split('/').pop()!),
            `${mage.name} 的尺寸节点叫 ${scale.name}，既不是 offset / body 也不像根节点，确认一下是不是找错了`);
    }
});
