import { configSource } from './helpers/config-source';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
    ZC_EFFECT_PATHS,
    zcEffectSpinOf,
    zcEffectTrailOf,
} from '../assets/script/app/zcds/model/ZCEffectCatalog';
import {
    ZC_LANCE_EFFECT_PREFAB_BY_UNIT,
    ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH,
    zcLanceEffectPrefabPath,
    zcLanceEffectPrefabPathsForUnit,
} from '../assets/script/app/zcds/model/ZCLanceFx';
import { zcBulletSpinDegrees, zcBulletSpinTurns } from '../assets/script/app/zcds/model/ZCBulletSpin';
import { ZCCombatEventType } from '../assets/script/app/zcds/model/ZCCombatCatalog';

/**
 * 篮球 / 橄榄球 / 榴莲 接卡 + 弹体 Z 轴自转（2026-11-30 第 65 批）。
 *
 * 用户口径（三条一次给出）：
 *  ①「篮球少年的普通攻击特效更换成 篮球，子弹移动中带白色拖尾，篮球自身的 Z 轴会持续旋转，
 *     旋转速度 1 秒转 2 圈，命中特效不变」
 *  ②「运动霸的破阵术子弹改成 橄榄球，带白色拖尾，自身的 Z 轴会持续旋转，1 秒转 2 圈，命中特效不变」
 *  ③「爆锤莲王破阵术子弹改成 榴莲，带白色拖尾，命中特效不变」
 *
 * 两条换皮走的是**两条不同的通道**，这是本批最容易搞混的地方：
 *  · 篮球天才普攻是 `pvpSkill` 行（30702，`mode = projectile`）⇒ 改配表 `effectPrefabPath`；
 *  · 破阵术（投枪）不在任何 `pvpSkill` 行里（参数袋只能放 number）⇒ 改
 *    `ZCLanceFx.ZC_LANCE_EFFECT_PREFAB_BY_UNIT`。
 *  两边都不碰命中特效字段。
 *
 * 自转是**按弹体登记**的可选项（`IZCEffectSpec.spin`），不是「新子弹都转」——
 * 榴莲就是那个反例。
 */

const ROOT = join(__dirname, '..');
const CLIENT_PVP_SKILL = `${configSource('client')}/pvpSkill.json`;

function readRows(relative: string): Array<Record<string, any>> {
    const source = JSON.parse(readFileSync(join(ROOT, relative), 'utf8')) as
        | Array<Record<string, unknown>>
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(source)) return source as Array<Record<string, any>>;
    return source.v.map((values) => Object.fromEntries(source.k.map((key, index) => [key, values[index]])));
}

// ── 一、破阵术换皮：按单位表 ────────────────────────────────────────────────

test('① 破阵术：运动霸 68033 → 橄榄球、爆锤莲王 68027 → 榴莲，且其余三张卡没被带偏', () => {
    assert.equal(zcLanceEffectPrefabPath('68033'), ZC_EFFECT_PATHS.cardBulletRugby);
    assert.equal(zcLanceEffectPrefabPath('68027'), ZC_EFFECT_PATHS.cardBulletDurian);

    //  资源计划要能按阵容收到这两条（漏收 = 投枪飞出去是一根隐形的枪，不报错）。
    assert.deepEqual([...zcLanceEffectPrefabPathsForUnit('68033')], [ZC_EFFECT_PATHS.cardBulletRugby]);
    assert.deepEqual([...zcLanceEffectPrefabPathsForUnit('68027')], [ZC_EFFECT_PATHS.cardBulletDurian]);

    //  第 57 批那三张卡与缺省箭矢逐字不变。
    assert.equal(zcLanceEffectPrefabPath('68007'), ZC_EFFECT_PATHS.cardBulletMouth);
    assert.equal(zcLanceEffectPrefabPath('68009'), ZC_EFFECT_PATHS.cardBulletPeach);
    assert.equal(zcLanceEffectPrefabPath('68018'), ZC_EFFECT_PATHS.cardBulletCurse);
    assert.equal(zcLanceEffectPrefabPath('68099'), ZC_LANCE_DEFAULT_EFFECT_PREFAB_PATH);
    assert.deepEqual(Object.keys(ZC_LANCE_EFFECT_PREFAB_BY_UNIT).sort(),
        ['68007', '68009', '68018', '68027', '68033'], '投枪弹体表只该有这五张卡');
});

test('② 破阵术换的是**投枪那一击**，不许串到同一张卡的普攻上', () => {
    const skills = readRows('assets/remoteRef/pvpSkill.json');
    //  运动霸普攻是近战践踏环（30713），爆锤莲王普攻也是近战（30241）—— 两条都不该被改。
    const yundongba = skills.find((row) => row.skillId === 30713)!;
    const baochui = skills.find((row) => row.skillId === 30241)!;
    assert.equal(yundongba.effectPrefabPath, 'units/projectiles/消灭学霸_普攻/消灭学霸_普攻',
        '运动霸普攻的表现被改到了：投枪换皮只影响破阵术');
    assert.equal(baochui.effectPrefabPath, 'units/projectiles/重骑兵_践踏/重骑兵_践踏',
        '爆锤莲王普攻与机甲菇共用重骑兵践踏，改动会连带别人');
    assert.notEqual(yundongba.effectPrefabPath, ZC_EFFECT_PATHS.cardBulletRugby);
    assert.notEqual(baochui.effectPrefabPath, ZC_EFFECT_PATHS.cardBulletDurian);
});

// ── 二、篮球天才普攻：配表换皮（三写）─────────────────────────────────────

test('③ 篮球天才 30702 的 effectPrefabPath 指向篮球，mode 仍是 projectile，命中特效字段没动', () => {
    const skills = readRows('assets/remoteRef/pvpSkill.json');
    const row = skills.find((item) => item.skillId === 30702)!;
    assert.equal(row.effectPrefabPath, ZC_EFFECT_PATHS.cardBulletBasket,
        '30702 的弹体没换成篮球');
    assert.equal(row.mode, ZCCombatEventType.Projectile, '换了美术不该顺手改攻击模式');
    assert.equal(row.name, '篮球天才普攻');
    //  「命中特效不变」：这一行本来就没配命中附加特效，改完也必须还是空。
    assert.ok(!row.impactEffectPrefabPath, `命中附加特效被填上了：${row.impactEffectPrefabPath}`);
});

test('③ 三写一致：client 那份（本机存在时）与 remoteRef 逐字相同', () => {
    const remoteRow = readRows('assets/remoteRef/pvpSkill.json').find((item) => item.skillId === 30702)!;
    if (!existsSync(CLIENT_PVP_SKILL)) return;     // 别的机器上没有源表目录：只校验工程内那份
    const clientRows = JSON.parse(readFileSync(CLIENT_PVP_SKILL, 'utf8')) as Array<Record<string, any>>;
    const clientRow = clientRows.find((item) => item.skillId === 30702)!;
    assert.equal(clientRow.effectPrefabPath, remoteRow.effectPrefabPath,
        'client json 与 remoteRef 不一致：转表会把其中一份覆盖回去');
});

// ── 三、拖尾：三条都是白的 ──────────────────────────────────────────────────

test('④ 三条弹体都能取到白色三角形拖尾（榴莲也要带拖尾，用户只免了它的自转）', () => {
    for (const key of ['cardBulletBasket', 'cardBulletRugby', 'cardBulletDurian'] as const) {
        const trail = zcEffectTrailOf(ZC_EFFECT_PATHS[key]);
        assert.ok(trail, `${key} 没有拖尾登记 = 飞出去没尾巴，且不报错`);
        assert.deepEqual([...trail.color], [255, 255, 255], `${key} 要白色拖尾`);
        assert.ok(trail.length > 0 && trail.startX < 0, `${key} 拖尾要沿 -X 伸出`);
    }
});

// ── 四、自转：登记与算术 ────────────────────────────────────────────────────

test('⑤ 自转只登记篮球与橄榄球（2 圈/秒），榴莲不转', () => {
    assert.equal(zcEffectSpinOf(ZC_EFFECT_PATHS.cardBulletBasket)?.turnsPerSecond, 2);
    assert.equal(zcEffectSpinOf(ZC_EFFECT_PATHS.cardBulletRugby)?.turnsPerSecond, 2);
    assert.equal(zcEffectSpinOf(ZC_EFFECT_PATHS.cardBulletDurian), null,
        '榴莲不转：用户只说了「带白色拖尾」');
    //  存量弹体一根都不转（撞这一条说明有人把 spin 写成了全局开关）。
    for (const path of [ZC_EFFECT_PATHS.cardBulletPea, ZC_EFFECT_PATHS.cardBulletCurse,
        ZC_EFFECT_PATHS.lanceArrow, ZC_EFFECT_PATHS.missileBody]) {
        assert.equal(zcEffectSpinOf(path), null, `${path} 不该自转`);
    }
});

test('⑤ 角度算术：1 秒 2 圈 ⇒ 0.25s 半圈（−180°）、0.5s 一圈（−360°）、负值 = 顺时针', () => {
    const spin = { turnsPerSecond: 2 };
    assert.ok(Math.abs(zcBulletSpinDegrees(spin, 0.25) + 180) < 1e-9, '0.25s 应该是 -180°（半圈）');
    assert.ok(Math.abs(zcBulletSpinDegrees(spin, 0.5) + 360) < 1e-9, '0.5s 应该正好一圈');
    assert.ok(Math.abs(zcBulletSpinDegrees(spin, 1) + 720) < 1e-9, '1s 应该正好两圈');
    assert.ok(zcBulletSpinDegrees(spin, 0.25) < 0, '负值才是顺时针（球往右飞时视觉上该顺时针滚）');
    assert.ok(Math.abs(zcBulletSpinDegrees(spin, 0)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinTurns(spin, 0.75) - 1.5) < 1e-9, '0.75s 应该是 1.5 圈');
});

test('⑤ 非法配置一律当「不转」，不许把 NaN / Infinity 写进变换矩阵', () => {
    assert.ok(Math.abs(zcBulletSpinDegrees(null, 1)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinDegrees(undefined, 1)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinDegrees({ turnsPerSecond: 0 }, 1)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinDegrees({ turnsPerSecond: -2 }, 1)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinDegrees({ turnsPerSecond: Number.NaN }, 1)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinDegrees({ turnsPerSecond: 2 }, Number.NaN)) < 1e-9);
    assert.ok(Math.abs(zcBulletSpinDegrees({ turnsPerSecond: 2 }, -1)) < 1e-9, '事件还没开始 ⇒ 0°');
});

// ── 五、视图接线：只转 `body`，不转宿主 ────────────────────────────────────

test('⑥ 视图：每帧应用自转、写 `body` 的 Z 欧拉角，且转的是 body 不是宿主', () => {
    const view = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCCombatEffectView.ts'), 'utf8');
    assert.match(view, /this\.applyBulletSpin\(event, now\);/, '视图必须每帧应用自转');
    assert.match(view, /this\.applyBulletWobble\(event, now\);/, '抖动那条不许被自转顶掉');
    assert.match(view, /body\.setRotationFromEuler\(0, 0, zcCombatEffectSpinDegreesOf\(spin, now - event\.startedAt\)\)/,
        '角度必须由「事件已活时间」算，不能累加 dt、也不能用节点自己的时钟');
    assert.match(view, /private applyBulletSpin\(event: Readonly<ZCCombatEvent>, now: number\): void \{/);

    //  自转方法体内**不许**碰宿主：宿主的 Z 是飞行朝向，在那儿转会把整条弹道带歪。
    const start = view.indexOf('private applyBulletSpin(');
    const end = view.indexOf('private restoreSpin(', start);
    assert.ok(start > 0 && end > start, '找不到 applyBulletSpin 方法体');
    const body = view.slice(start, end);
    assert.ok(!/this\.node\.setRotationFromEuler/.test(body),
        '🔴 自转不许写宿主节点：那会覆盖飞行朝向');
    assert.ok(/BULLET_BODY_NODE_NAME|this\.wobbleNode/.test(body), '只认 body 这个子节点');

    //  换事件 / 重新 initialize 时角度要归零（池化复用下不清就会带着上一任的圈数起转）。
    assert.match(view, /body\.setRotationFromEuler\(0, 0, 0\);/,
        'restoreWobble 必须把 body 的角度一起归零');
});
