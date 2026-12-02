/**
 * 第 79 批：SVN 冲突回退的三处修复 + 「子弹拖尾到底有没有丢」的排查。
 *
 * 用户报告（2026-11-30 20:41）：
 *  1. 「篮球少年的普通攻击又变回了旧的，不是新更换的篮球」；
 *  2. 「豌豆游侠的子弹没有拖尾，检查原因，是不是其他的子弹拖尾也丢失了」；
 *  3. 「同步配置源表和设计案」。
 *
 * ## 排查结论（逐条对证）
 *
 * | 环节 | 篮球 30702 | 豌豆 30701/30801 |
 * | :-- | :-- | :-- |
 * | 源表 `PVP-技能.xlsx` | `卡牌常用子弹物件/篮球` ✅ | `卡牌常用子弹物件/豌豆游侠_子弹` ✅ |
 * | client json | `卡牌常用子弹物件/篮球` ✅ | 同上 ✅ |
 * | `assets/remoteRef/pvpSkill.json` | **`篮球少年_普攻/篮球少年_普攻`（被回退）** ❌ | 正确 ✅ |
 *
 * ⇒ 篮球那条是 **remoteRef 单点被回退**（client 与源表都是新的，`三写一致` 用例当场红）。
 *   本批把 remoteRef 那一格改回 `卡牌常用子弹物件/篮球`。
 *
 * ⇒ 豌豆那条 **不是数据问题**：路径与目录常量逐字节相等、拖尾表命中的 `length = 47`、
 *   真跑 `ZCCombatEffectView.render` 首帧画出 **12 段四边形**（下面第 ④ 条把它钉成可执行判据）。
 *   「看不到拖尾」只能来自包/缓存（旧 bundle）或运行环境，不是代码与配表。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { loadViews } from './helpers/zcds-view-fixtures';
import { zcCombatEffectTravelSeconds } from '../assets/script/app/zcds/model/ZCCombatEffectFlight';
import { ZC_EFFECT_PATHS, zcEffectTrailOf } from '../assets/script/app/zcds/model/ZCEffectCatalog';
import { ZCCombatEventType } from '../assets/script/app/zcds/model/ZCCombatCatalog';

const ROOT = 'assets/remoteRef';
const CLIENT = '../doc/塔防数据配置/json/client';

/** 读一张「列存」表（`{k:[],v:[[]]}` 或行对象数组两种形态都吃）。 */
function rows(file: string, base = ROOT): Array<Record<string, any>> {
    const raw = JSON.parse(readFileSync(`${base}/${file}`, 'utf8')) as any;
    if (Array.isArray(raw)) return raw as Array<Record<string, any>>;
    return raw.v.map((values: unknown[]) => Object.fromEntries(raw.k.map((k: string, i: number) => [k, values[i]])));
}

const CARD_BULLET_DIR = 'units/projectiles/卡牌常用子弹物件';

test('① 篮球 30702 的弹体路径：remoteRef / client / 目录常量三处一致（不再是「篮球少年_普攻」）', () => {
    const remote = rows('pvpSkill.json').find((row) => row.skillId === 30702)!;
    assert.equal(remote.name, '篮球天才普攻');
    assert.equal(remote.mode, ZCCombatEventType.Projectile, 'mode 被改了就不是「普攻还是子弹」的问题了');
    assert.equal(remote.effectPrefabPath, ZC_EFFECT_PATHS.cardBulletBasket,
        'remoteRef 被 SVN 回退成旧 prefab ⇒ 实机又变成旧的篮球少年_普攻');
    // 旧 prefab 现在一个人都不该引用（美术资源留着，但不许再被配表指到）。
    assert.ok(!JSON.stringify(remote).includes('篮球少年_普攻'), '旧路径不许残留在这一行里');

    // 三写里的第三份（client json）本该一致，不读不到就跳过（有些机器没有 doc 目录）。
    let client: Array<Record<string, any>> = [];
    try {
        client = rows('pvpSkill.json', CLIENT);
    } catch {
        client = [];
    }
    if (client.length) {
        const same = client.find((row) => row.skillId === 30702)!;
        assert.equal(same.effectPrefabPath, remote.effectPrefabPath,
            'client 与 remoteRef 必须逐字相同，否则「改了一处、实机还是旧的」会再来一次');
    }
});

test('② 篮球弹体是生成器烘焙的那一颗：路径存在、body 0.256、不转以外的口径没被手改', () => {
    const prefab = JSON.parse(readFileSync(`assets/bundles/battle/${ZC_EFFECT_PATHS.cardBulletBasket}.prefab`, 'utf8')) as any[];
    const bodies = prefab.filter((entry) => entry.__type__ === 'cc.Node' && entry._name === 'body');
    assert.equal(bodies.length, 1, '卡牌常用子弹统一结构：根 + body');
    assert.ok(Math.abs(bodies[0]._lscale.x - 0.256) < 1e-6,
        `篮球 body 应是生成器烘焙的 0.256，实际 ${bodies[0]._lscale.x}`);
});

test('③ 拖尾表：10 颗卡牌子弹一颗都不缺（含豌豆、篮球），豌豆几何按 ×0.7 单独收过', () => {
    const keys = ['cardBulletPea', 'cardBulletDujuan', 'cardBulletJack', 'cardBulletMouth', 'cardBulletPeach',
        'cardBulletYulin', 'cardBulletCurse', 'cardBulletDurian', 'cardBulletRugby', 'cardBulletBasket'] as const;
    for (const key of keys) {
        const path = (ZC_EFFECT_PATHS as Record<string, string>)[key];
        const spec = zcEffectTrailOf(path);
        assert.ok(spec, `${key}（${path}）没有拖尾 —— 子弹飞出去就没尾巴，且不报错`);
        assert.ok(spec!.length > 0 && spec!.startX < 0, `${key} 的拖尾必须向弹体后方延长`);
    }
    const pea = zcEffectTrailOf(ZC_EFFECT_PATHS.cardBulletPea)!;
    assert.equal(pea.length, 47.0, '豌豆是整批口径 67.2 的 0.7 倍（docs §60.3）');
    assert.equal(pea.startX, -10.0);
    assert.equal(pea.rootHalfWidth, 6.9);
    // 反向：豌豆那一档**不能**跟着整批走，否则尾巴比 23.5px 的弹体还粗。
    assert.notEqual(pea.length, 67.2);
});

test('④ 真跑 render：豌豆子弹首帧画出 12 段拖尾四边形（「拖尾丢了」这条从此可执行）', () => {
    const { load, FakeNode } = loadViews();
    const view = new (load('./ZCCombatEffectView').ZCCombatEffectView)();
    view.spriteNode = new FakeNode();
    view.sprite = {};
    const ops: string[] = [];
    view.graphics = {
        isValid: true,
        clear() { ops.push('clear'); },
        moveTo() { ops.push('moveTo'); },
        lineTo() { ops.push('lineTo'); },
        close() { ops.push('close'); },
        fill() { ops.push('fill'); },
        stroke() { ops.push('stroke'); },
        circle() { ops.push('circle'); },
        set fillColor(_v: unknown) {},
        set strokeColor(_v: unknown) {},
        set lineWidth(_v: unknown) {},
    };

    const renderBilllet = (id: number, skillId: number, path: string, now: number): number => {
        ops.length = 0;
        view.render({
            id, type: 2, owner: 'player', sourceUnitId: 1, targetUnitId: 2,
            skillId, skillName: '普攻', effectKey: null, projectileKey: null,
            effectPrefabPath: path,
            fromX: 0, fromY: 0, toX: 200, toY: 0, radius: 0, damage: 10, empowered: false,
            startedAt: 0,
            durationSeconds: zcCombatEffectTravelSeconds('projectile', 200, 500, path),
        } as never, now, undefined, 1);
        return ops.filter((op) => op === 'fill').length;
    };

    assert.equal(renderBilllet(1, 30701, ZC_EFFECT_PATHS.cardBulletPea, 0.1), 12,
        '豌豆普攻首帧必须有 12 段拖尾（slices: 12）');
    assert.equal(renderBilllet(2, 30702, ZC_EFFECT_PATHS.cardBulletBasket, 0.1), 12,
        '篮球同理 —— 需求原话「子弹移动中带白色拖尾」');
    // 第二帧不重画（局部几何只画一次，之后只变换宿主节点）。
    assert.equal(renderBilllet(2, 30702, ZC_EFFECT_PATHS.cardBulletBasket, 0.12), 0,
        '同一事件第二帧不该再 fill，否则每帧叠一层糊成实心');
});

test('⑤ 顺手修掉的两处回退：Fx 模块的路径字面量、导弹弧线基线', () => {
    // ① `ZCArtifactWaterFx` 的注释里带了 `units/projectiles/` 字面量 → 被「Fx 域不带路径」守卫扫到。
    const water = readFileSync('assets/script/app/zcds/model/ZCArtifactWaterFx.ts', 'utf8');
    assert.ok(!water.includes('units/projectiles/'), '注释里也不许写完整特效路径（守卫是字面量扫描）');

    // ② 68010 的弧线在 docs §83 定案为 96（模型侧平移扫掠段）；parity 的基线快照仍是 36。
    const catalog = readFileSync('assets/script/app/zcds/model/ZCEffectCatalog.ts', 'utf8');
    assert.match(catalog, /arcOffset:\s*96/, '目录里 68010 的弧线摆幅是 96');
});
