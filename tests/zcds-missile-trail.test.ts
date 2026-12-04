import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { decodePngRgba } from './helpers/png-alpha';
import {
    zcMissileTrailOf, zcMissileTrailPaths, zcMissileTrailQuads,
} from '../assets/script/app/zcds/view/ZCMissileTrail';
import { zcCombatEffectNodeScaleOf } from '../assets/script/app/zcds/view/ZCCombatEffectScale';
import { ZC_EFFECT_PATHS } from '../assets/script/app/zcds/model/ZCEffectCatalog';

/**
 * 弹道拖尾。
 *
 * 2026-11-05 原始需求：「增加一个倒三角的拖尾，拖尾从子弹部分向外倒三角且逐渐变透明」；
 * 2026-11-06 用户看图后纠正方向：「拖尾的方向做反了，末端窄，和子弹相接触的部分是宽的，
 * 宽度和子弹半径相近，屏幕上的长度改成 80px」。
 *
 * ⇒ 定稿形状是**宽端贴弹体、往外收成尖**的锥形尾焰。这一条钉四件事：
 * ① **锥形方向**：贴弹体那端宽、远端窄（`rootHalfWidth > tipHalfWidth`），且宽度**线性**收窄
 *   （两条边是直线；缓动会把边画成内凹弧，就不像锥了）；
 * ② **接触端 ≈ 子弹半径**：`2 × rootHalfWidth × 宿主缩放` 要对得上弹体屏上半径（所以是"半径"，
 *   不是直径 —— 一个常见的手滑点）；
 * ③ **往外渐隐**：每段 alpha 严格递减，最后一段基本为 0（不是"整条一样浓"）；
 * ④ **方向**：沿本地 -X 伸展（宿主节点 +X 已被 `ZCCombatEffectView` 转成飞行方向），
 *   所以拖尾永远在弹体后面，跟着弧线一起飞。
 */

const MISSILE_PREFAB = 'units/projectiles/镭射飞龙_导弹技能/镭射飞龙_导弹技能';
/** 68022 雷蕉 / 68016 磁电菇共用的 30231 电弹 —— 2026-11-19 起**不登记拖尾**（只留弹体）。 */
const THUNDER_PREFAB = 'units/projectiles/雷弹攻击/雷弹攻击';

/** 2026-11-26 第 57 批：卡牌常用子弹。从目录取，避免测试里再抄一份路径字面量。*/
const CARD_BULLET_PATHS = ZC_EFFECT_PATHS;

test('拖尾：只给登记过的弹体画，普通弹道一律 null', () => {
    const spec = zcMissileTrailOf(MISSILE_PREFAB);
    assert.ok(spec, '镭射飞龙的导弹弹体必须登记拖尾');
    //  2026-11-06 需求「拖尾改成 255 的纯白色」；渐隐只靠 alpha，所以三个通道必须相等且拉满。
    assert.deepEqual([...spec.color], [255, 255, 255], '拖尾必须是 255 纯白');
    assert.equal(zcMissileTrailOf('units/projectiles/镭射飞龙_普攻/镭射飞龙_普攻'), null, '普攻光束没有拖尾');
    assert.equal(zcMissileTrailOf(''), null);
    assert.equal(zcMissileTrailOf(null), null);
    assert.equal(zcMissileTrailOf(undefined), null);
    //  逐条列出来而不是 `length > 0`：新增拖尾时这条会红，逼着人回来确认"是不是真该有"。
    //  2026-11-19 第二轮：用户「三角形拖尾要保留」⇒ 雷蕉电弹那条回来了，顺序 = 目录里的书写顺序。
    //  2026-11-26 第 57 批：卡牌常用子弹七颗（用户「子弹带白色三角形的拖尾」）——
    //  除诅咒菇是紫色，其余六条都是 255 纯白；顺序同样按目录书写顺序。
    assert.deepEqual(zcMissileTrailPaths(), [
        MISSILE_PREFAB, THUNDER_PREFAB,
        CARD_BULLET_PATHS.cardBulletPea,
        CARD_BULLET_PATHS.cardBulletDujuan,
        CARD_BULLET_PATHS.cardBulletJack,
        CARD_BULLET_PATHS.cardBulletMouth,
        CARD_BULLET_PATHS.cardBulletPeach,
        CARD_BULLET_PATHS.cardBulletYulin,
        CARD_BULLET_PATHS.cardBulletCurse,
        //  2026-11-27 第 59 批：蘑菇族两颗普攻弹体（风炮菇白 / 水手菇青）。
        //  顺序同样是目录书写顺序 —— 两条挂在 `ZC_EFFECT_TRAIL_SPECS` 的最末尾。
        CARD_BULLET_PATHS.windCannonBullet,
        CARD_BULLET_PATHS.sailorBullet,
        //  2026-11-30 第 64 批：同目录新增三张图（榴莲 / 橄榄球 / 篮球），白色拖尾与那七颗同一口径。
        CARD_BULLET_PATHS.cardBulletDurian,
        CARD_BULLET_PATHS.cardBulletRugby,
        CARD_BULLET_PATHS.cardBulletBasket,
        //  2026-12-02 第 83 批：守卫塔 69001 的箭矢（用户「带白色三角形拖尾」）。
        //  挂在 `ZC_EFFECT_TRAIL_SPECS` 最末尾，顺序同样是目录书写顺序。
        CARD_BULLET_PATHS.towerArrow,
    ]);
    //  诅咒菇是整套里唯一一条非白拖尾（用户「紫色三角形的拖尾」）。
    const curse = zcMissileTrailOf(CARD_BULLET_PATHS.cardBulletCurse)!;
    const [curseRed, curseGreen, curseBlue] = curse.color;
    assert.ok(curseBlue > curseRed && curseRed > curseGreen,
        `诅咒菇要紫色，现在是 ${curse.color.join(',')}`);
    for (const key of ['cardBulletPea', 'cardBulletDujuan', 'cardBulletJack',
        'cardBulletMouth', 'cardBulletPeach', 'cardBulletYulin', 'windCannonBullet',
        'cardBulletDurian', 'cardBulletRugby', 'cardBulletBasket'] as const) {
        assert.deepEqual([...zcMissileTrailOf(CARD_BULLET_PATHS[key])!.color], [255, 255, 255],
            `${key} 要白色拖尾`);
    }
    //  水手菇：用户说「蓝色拖尾」，但参考图取样是青 (0,224,216)、弹体主色 (0,224,248)
    //  ⇒ 取 [0,224,240]。别按「纯蓝」改成 (0,0,255)，那和弹体不是同族色。
    assert.deepEqual([...zcMissileTrailOf(CARD_BULLET_PATHS.sailorBullet)!.color], [0, 224, 240],
        '水手菇拖尾是青色，不是纯蓝');
    //  两条命中特效不拖尾（一次性演出，拖一条尾巴会跟着闪）。
    assert.equal(zcMissileTrailOf(CARD_BULLET_PATHS.windCannonBulletImpact), null);
    assert.equal(zcMissileTrailOf(CARD_BULLET_PATHS.sailorBulletImpact), null);
});

test('拖尾：每条登记的配置都是「宽端贴弹体、往外收成尖」、长度为正、起点在弹体后方', () => {
    for (const path of zcMissileTrailPaths()) {
        const spec = zcMissileTrailOf(path)!;
        assert.ok(spec.length > 0, `${path} 长度必须为正`);
        assert.ok(spec.rootHalfWidth > spec.tipHalfWidth,
            `${path} 贴弹体那端必须更宽、往外收成尖（2026-11-06 纠正：末端窄、接触子弹的部分宽）`);
        assert.ok(spec.rootHalfWidth > 0, `${path} 接触端不能是 0 宽（那样贴不住弹体）`);
        assert.ok(spec.tipHalfWidth > 0, `${path} 末端也不能是负宽/零宽（会画成反向三角形）`);
        assert.ok(spec.startX < 0, `${path} 起点必须在弹体中心后方（本地 -X）`);
        assert.ok(spec.slices >= 4, `${path} 段数太少会看出"分层"`);
        assert.ok(spec.alpha > 0 && spec.alpha <= 1, `${path} 起点不透明度要在 (0,1]`);
        assert.equal(spec.color.length, 3);
    }
});

test('拖尾：切成 N 段，宽度线性收窄、透明度段段递减、末端基本消失', () => {
    const spec = zcMissileTrailOf(MISSILE_PREFAB)!;
    const quads = zcMissileTrailQuads(spec);
    assert.equal(quads.length, spec.slices);
    //  ① 方向：每段都往本地 -X 走（x1 比 x0 更负），且首尾对齐 startX / startX - length
    assert.ok(Math.abs(quads[0].x0 - spec.startX) < 1e-9, '第一段近端 = startX');
    const tail = quads[quads.length - 1];
    assert.ok(Math.abs(tail.x1 - (spec.startX - spec.length)) < 1e-9, '最后一段远端 = startX - length');
    for (const quad of quads) assert.ok(quad.x1 < quad.x0, '每段都要向外延伸');
    //  ② 宽度：段内与段间都只减不增（宽端贴弹体、往外收成尖）
    for (const quad of quads) assert.ok(quad.halfWidth1 < quad.halfWidth0, '段内收窄');
    for (let index = 1; index < quads.length; index += 1) {
        assert.ok(quads[index].halfWidth0 < quads[index - 1].halfWidth0, '段间收窄');
    }
    //  ③ 渐隐：alpha 每段递减，末端 ~0
    for (let index = 1; index < quads.length; index += 1) {
        assert.ok(quads[index].alpha < quads[index - 1].alpha, '透明度必须越往外越低');
    }
    assert.ok(tail.alpha < 0.05, `末端要基本看不见（实际 ${tail.alpha.toFixed(4)}）`);
    assert.ok(tail.alpha >= 0, '不允许出现负 alpha');
    //  宽度线性 ⇒ 中点处半宽正好是首尾平均（用来防"手滑改成缓动"）
    const middle = zcMissileTrailQuads({ ...spec, slices: 2 })[0];
    assert.ok(Math.abs(middle.halfWidth0 - spec.rootHalfWidth) < 1e-9);
    assert.ok(Math.abs(middle.halfWidth1 - (spec.rootHalfWidth + spec.tipHalfWidth) / 2) < 1e-9,
        '一半处的半宽 = 近端与远端的平均 ⇒ 边是直线');
});

test('拖尾：整体透明度倍率只降不升，非法值按 1 处理', () => {
    const spec = zcMissileTrailOf(MISSILE_PREFAB)!;
    const base = zcMissileTrailQuads(spec);
    assert.deepEqual(zcMissileTrailQuads(spec, Number.NaN), base, 'NaN 当作 1');
    assert.deepEqual(zcMissileTrailQuads(spec, 2), base, '>1 被夹回 1');
    assert.deepEqual(zcMissileTrailQuads(spec, -1), zcMissileTrailQuads(spec, 0), '<0 被夹到 0');
    assert.ok(zcMissileTrailQuads(spec, 0).every((quad) => quad.alpha === 0), '倍率 0 ⇒ 全透明');
    const half = zcMissileTrailQuads(spec, 0.5);
    for (let index = 0; index < base.length; index += 1) {
        assert.ok(Math.abs(half[index].alpha - base[index].alpha / 2) < 1e-9);
    }
});

test('拖尾：屏上长度 80px、接触端整宽 ≈ 子弹半径（都要吃掉宿主节点的 0.8 缩放）', () => {
    const spec = zcMissileTrailOf(MISSILE_PREFAB)!;
    const nodeScale = zcCombatEffectNodeScaleOf(MISSILE_PREFAB);
    assert.equal(nodeScale, 0.8, '2026-11-05 需求：导弹预制体 size 0.8');
    //  弹体 prefab 81×77、可见内容 79×75、锚点 0.5 ⇒ 屏上约 63.2 宽，半径 ≈ 31.6。
    const screenBodyWidth = 79 * nodeScale;
    const screenBodyHalfWidth = screenBodyWidth / 2;
    //  注意是**本地值**乘缩放，不是屏上值：需求里的 80px 是屏上，所以本地要 100。
    const screenLength = spec.length * nodeScale;
    const screenRootWidth = spec.rootHalfWidth * 2 * nodeScale;
    const screenTipWidth = spec.tipHalfWidth * 2 * nodeScale;

    assert.ok(Math.abs(screenLength - 80) < 1,
        `2026-11-06 需求：屏幕上的长度 80px（实际 ${screenLength.toFixed(2)}）`);
    //  「宽度和子弹半径相近」= 整宽对半径（不是对直径 —— 对直径会宽出一倍）。
    assert.ok(Math.abs(screenRootWidth - screenBodyHalfWidth) <= screenBodyHalfWidth * 0.25,
        `接触端整宽 ${screenRootWidth.toFixed(2)} 应与弹体半径 ${screenBodyHalfWidth.toFixed(2)} 相近`);
    assert.ok(screenRootWidth < screenBodyWidth, '接触端不能宽过弹体本身（那就是第二颗弹了）');
    assert.ok(screenTipWidth <= screenRootWidth * 0.25,
        `末端 ${screenTipWidth.toFixed(2)} 要明显收窄（收成尖）`);
    assert.ok(screenLength > screenBodyWidth, `尾巴 ${screenLength} 要比弹体宽 ${screenBodyWidth} 长，才读得出"在飞"`);
});

test('雷蕉电弹（2026-11-19 第二轮）：三角形拖尾保留，弹体仍 35%，两者按屏上口径对齐', () => {
    //  2026-11-19 上午曾按「缩小并去掉长拖尾」删掉这条；下午用户看实录改口：
    //  「雷蕉的普通攻击的子弹就是雷弹 + 三角形拖尾」⇒ 拖尾必须留着。
    //  但宿主已从 0.5 收到 0.35，所以本地值要 **÷ 0.35** 反算，屏上形状才跟改之前一模一样。
    const trail = zcMissileTrailOf(THUNDER_PREFAB);
    assert.ok(trail, '用户「三角形拖尾要保留」⇒ 必须登记回目录');
    const nodeScale = zcCombatEffectNodeScaleOf(THUNDER_PREFAB);
    assert.equal(nodeScale, 0.35, '弹体仍按 2026-11-19 缩小到 35%（原 0.5）');
    assert.ok(Math.abs(trail!.length * nodeScale - 55) < 0.01,
        `屏上拖尾长 ${(trail!.length * nodeScale).toFixed(2)} 应等于原口径 55px`);
    assert.ok(Math.abs(trail!.rootHalfWidth * nodeScale - 8) < 0.01,
        `贴弹体那端屏上半宽 ${(trail!.rootHalfWidth * nodeScale).toFixed(2)} 应等于原口径 8px`);
    assert.ok(Math.abs(trail!.startX * nodeScale + 20) < 0.01, '起点仍在弹体后方 20 屏上 px');
    assert.ok(trail!.length > 0 && trail!.rootHalfWidth > trail!.tipHalfWidth, '形状仍是「宽端贴弹体、往外收成尖」');

    //  弹体：画布 120×81、prefab 根 `_lscale 0.78`、宿主 0.35 ⇒ 屏上 32.76 宽 × 22.11 高。
    const screenBodyWidth = 120 * 0.78 * nodeScale;
    assert.ok(Math.abs(screenBodyWidth - 32.76) < 0.1, `弹体屏上宽 ${screenBodyWidth.toFixed(2)} 应约 32.8`);
    assert.ok(screenBodyWidth < 92.25 / 2, '宽度要明显小于一格（92.25），才不会像个汽油桶飘过去');

    //  命中特效是另一份 prefab，不受**弹体**这条倍率牵连（各挂各的键）。
    //  2026-11-20：用户「受击效果太大」⇒ 命中单独登记成 0.5（见 `zcds-thunder-hit-fx-scale`），
    //  所以这里不再是 1；关键是它和弹体的 0.35 是两条独立倍率，改一条不会带动另一条。
    assert.equal(zcCombatEffectNodeScaleOf('units/projectiles/雷弹命中/雷弹命中'), 0.5,
        '命中爆点自己的倍率（2026-11-20 需求：缩到 50%）');
});

test('自动图集保留动态加载的全部拖尾 PNG 及其颜色、收尖与渐隐', () => {
    const root = 'assets/bundles/battle/image/projectile-trails';
    const atlas = JSON.parse(readFileSync(root + '/auto-atlas.pac.meta', 'utf8')) as {
        importer: string;
        userData: { filterUnused: boolean };
    };
    assert.equal(atlas.importer, 'auto-atlas');
    assert.equal(atlas.userData.filterUnused, false);
    const entries = Object.entries(ZC_EFFECT_PATHS).filter(([, path]) => zcMissileTrailOf(path));
    assert.equal(entries.length, zcMissileTrailPaths().length);
    for (const [name, path] of entries) {
        const spec = zcMissileTrailOf(path);
        const { width, height, pixels } = decodePngRgba(`${root}/${name}.png`);
        const pixel = (x: number, y: number) => {
            const offset = (y * width + x) * 4;
            return [...pixels.subarray(offset, offset + 4)];
        };
        const midY = Math.floor(height / 2);
        const base = pixel(width - 1, midY);
        const tip = pixel(0, midY);
        assert.deepEqual(base.slice(0, 3), [...spec.color], name);
        assert.ok(base[3] > pixel(Math.floor(width / 2), midY)[3], name);
        assert.ok(base[3] > tip[3] && tip[3] > 0, name);
        assert.equal(pixel(0, 4)[3], 0, name);
        assert.ok(pixel(width - 1, 4)[3] > 0, name);
    }
});
