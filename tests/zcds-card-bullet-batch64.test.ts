import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import {
    ZC_EFFECT_PATHS,
    zcEffectSpecOfPath,
    zcEffectTrailOf,
} from '../assets/script/app/zcds/model/ZCEffectCatalog';

/**
 * 榴莲 / 橄榄球 / 篮球：与第 57 批那七颗**同一格式**的卡牌常用子弹（2026-11-30 第 64 批）。
 *
 * 用户口径原文：「给新加的 榴莲 / 橄榄球 / 篮球 制作格式一致的预制体」。
 * ⇒ 「格式一致」= 同一份生成器（`tools/fx/build_card_bullet_fx.py`）、同一套尺寸口径
 *   （等效直径 33.6 屏上 px、长边封顶 67.2）、同一份结构（根 + `body` + `Sprite` CUSTOM 不裁剪）、
 *   同一套白色三角形拖尾。这一条钉的就是「三颗都长在那套模板上」。
 *
 * 🔴 与那七颗唯一的差别是**文件名不带 `_子弹` 后缀** —— 美术交付的素材就叫 `榴莲.png`，
 *   `prefab` 与素材同名。想统一命名要连 `.png.meta` 一起改名，不在本批范围内。
 */

const BULLET_DIR = 'assets/bundles/battle/units/projectiles/卡牌常用子弹物件';

/** 与脚本顶部两个常量同源；改脚本后这里都要跟着改（用例会逐颗复算）。*/
const TARGET_EQUIV_DIAMETER = 33.6;
const MAX_LONG_EDGE = 67.2;

/** 三颗新弹体：路径键 | 素材名（= prefab 名）| 拖尾 startX（脚本打印值）。*/
const NEW_BULLETS = [
    { key: 'cardBulletDurian', name: '榴莲', trailStartX: -14.6 },
    { key: 'cardBulletRugby', name: '橄榄球', trailStartX: -13.6 },
    { key: 'cardBulletBasket', name: '篮球', trailStartX: -14.3 },
] as const;

function bulletPath(key: string): string {
    return (ZC_EFFECT_PATHS as unknown as Record<string, string>)[key];
}

function readJson(file: string): any {
    return JSON.parse(readFileSync(file, 'utf8'));
}

/** `.png.meta` 里 sprite-frame 子资源（`f9941`）的 userData —— trim 信息就在这儿。*/
function spriteFrameMeta(name: string): { uuid: string; data: any } {
    const meta = readJson(`${BULLET_DIR}/${name}.png.meta`);
    for (const [subName, sub] of Object.entries<any>(meta.subMetas ?? {})) {
        if (sub.importer === 'sprite-frame') return { uuid: `${meta.uuid}@${subName}`, data: sub.userData };
    }
    throw new Error(`${name}.png.meta 里没有 sprite-frame 子资源`);
}

// ── 一、四个文件齐备（素材、素材 meta、prefab、prefab meta）──────────────────

test('① 每颗都有 png + png.meta + prefab + prefab.meta（meta 不补进去 = 编辑器会重导出一份新 uuid）', () => {
    for (const bullet of NEW_BULLETS) {
        for (const suffix of ['.png', '.png.meta', '.prefab', '.prefab.meta']) {
            const file = `${BULLET_DIR}/${bullet.name}${suffix}`;
            assert.ok(existsSync(file), `缺文件：${file}`);
        }
        //  素材必须已经是 215×215 画布 —— 生成器按画布算 Sprite 的 contentSize，
        //  换画布尺寸会让「主体中心对齐原点」的补偿失效。
        const { data } = spriteFrameMeta(bullet.name);
        assert.equal(data.rawWidth, 215, `${bullet.name} 素材画布宽不是 215`);
        assert.equal(data.rawHeight, 215, `${bullet.name} 素材画布高不是 215`);
    }
});

// ── 二、结构与那七颗逐字同构 ────────────────────────────────────────────────

test('② prefab 结构逐字同构：根 + body + Sprite（CUSTOM、不裁剪、不写 nodeScale）', () => {
    for (const bullet of NEW_BULLETS) {
        const nodes = readJson(`${BULLET_DIR}/${bullet.name}.prefab`) as Array<Record<string, any>>;
        assert.deepEqual(nodes.map((node) => node.__type__), [
            'cc.Prefab', 'cc.Node', 'cc.Node', 'cc.UITransform',
            'cc.CompPrefabInfo', 'cc.Sprite', 'cc.CompPrefabInfo',
            'cc.PrefabInfo', 'cc.PrefabInfo',
        ], `${bullet.name} 结构漂了：必须与第 57 批那七颗逐字同构`);

        const [prefab, root, body, transform, , sprite] = nodes;
        assert.equal(prefab._name, bullet.name);
        assert.equal(root._name, bullet.name);
        assert.equal(body._name, 'body', '抖动按这个名字找节点，改名等于关掉抖动');
        //  根节点只做容器：缩放烘在 body 上，抖动才只有一个基准。
        assert.deepEqual(root._lscale, { __type__: 'cc.Vec3', x: 1, y: 1, z: 1 });
        assert.deepEqual(root._lpos, { __type__: 'cc.Vec3', x: 0, y: 0, z: 0 });

        const scale = body._lscale as { x: number; y: number; z: number };
        assert.equal(scale.x, scale.y, '等比缩放：抖动乘上来才不会把球拉成椭球');
        assert.equal(scale.z, 1, 'z 不缩放');

        assert.deepEqual(transform._contentSize, { __type__: 'cc.Size', width: 215, height: 215 },
            '内容尺寸必须是素材画布，否则主体被拉伸');
        assert.deepEqual(transform._anchorPoint, { __type__: 'cc.Vec2', x: 0.5, y: 0.5 });

        assert.equal(sprite._sizeMode, 0, 'CUSTOM：尺寸跟 UITransform 走');
        assert.equal(sprite._isTrimmedMode, false,
            '🔴 素材是 trim 导入的：开着裁剪会按包围盒重排，主体中心就不在原点，拖尾会接在球外面');
        assert.equal(sprite._atlas, null, '不能挂图集：三颗都是散图');

        //  精灵帧必须正好指向同目录那张 png 的 `f9941` —— 手抄 uuid 抄错时表现是「透明方块」。
        const { uuid } = spriteFrameMeta(bullet.name);
        assert.equal(sprite._spriteFrame.__uuid__, uuid,
            `${bullet.name}.prefab 引用的不是同目录 png 的 sprite-frame`);
    }
});

// ── 三、几何：缩放与位移都能由素材 trim 复算出来 ────────────────────────────

test('③ 缩放 = min(等效直径归一, 长边封顶)，位移 = 画布中心 − 内容中心（逐颗复算）', () => {
    for (const bullet of NEW_BULLETS) {
        const nodes = readJson(`${BULLET_DIR}/${bullet.name}.prefab`) as Array<Record<string, any>>;
        const body = nodes[2];
        const { data } = spriteFrameMeta(bullet.name);

        const boxW = data.width as number;
        const boxH = data.height as number;
        const equiv = Math.sqrt(boxW * boxH);
        const expectedScale = Math.round(
            Math.min(TARGET_EQUIV_DIAMETER / equiv, MAX_LONG_EDGE / Math.max(boxW, boxH)) * 1000,
        ) / 1000;
        assert.equal(body._lscale.x, expectedScale,
            `${bullet.name} 缩放不等于脚本口径（等效直径 ${TARGET_EQUIV_DIAMETER} / 长边 ${MAX_LONG_EDGE}）`);

        //  素材是 trim 导入 ⇒ trimX/trimY + width/height 就是内容包围盒；节点 y 向上、图片 y 向下。
        const centerX = data.trimX + boxW / 2;
        const centerY = data.trimY + boxH / 2;
        const expectedX = Math.round((215 / 2 - centerX) * 100) / 100;
        const expectedY = Math.round((centerY - 215 / 2) * 100) / 100;
        assert.equal(body._lpos.x, expectedX,
            `${bullet.name} x 没有补偿到内容中心（拖尾会接偏）`);
        assert.equal(body._lpos.y, expectedY,
            `${bullet.name} y 没有补偿到内容中心`);

        //  屏上尺寸 = 内容包围盒 × 缩放，落在整批口径附近（等效直径 33.6）。
        const screenEquiv = Math.sqrt(boxW * expectedScale * boxH * expectedScale);
        assert.ok(Math.abs(screenEquiv - TARGET_EQUIV_DIAMETER) < 0.6,
            `${bullet.name} 屏上等效直径 ${screenEquiv.toFixed(1)} 偏离整批口径`);
    }
});

// ── 四、目录登记 + 白色三角拖尾 ─────────────────────────────────────────────

test('④ 三个路径键都登记了：路径 / spec（layer top、不写 nodeScale）/ 白色拖尾', () => {
    for (const bullet of NEW_BULLETS) {
        const path = bulletPath(bullet.key);
        assert.equal(path, `units/projectiles/卡牌常用子弹物件/${bullet.name}`,
            `${bullet.key} 必须指向同目录的 prefab`);

        const spec = zcEffectSpecOfPath(path);
        assert.ok(spec, `${bullet.name} 没有 spec：视图取不到层/尺寸`);
        assert.equal(spec.layer, 'top', '弹体在最上层');
        assert.equal(spec.nodeScale, undefined,
            '🔴 不准写 nodeScale：宿主 scale 必须是 1，拖尾的「本地 px」才等于「屏上 px」');

        const trail = zcEffectTrailOf(path);
        assert.ok(trail, `${bullet.name} 没有拖尾登记 = 飞出去没尾巴，且不报错`);
        assert.deepEqual([...trail.color], [255, 255, 255], `${bullet.name} 要用白色拖尾`);
        assert.equal(trail.length, 67.2, '长度 = 2 倍等效直径，与那七颗同一组数字');
        assert.equal(trail.tipHalfWidth, 1.05, '尖端统一，三角形要收得尖');
        assert.equal(trail.slices, 12, '分段数与那七颗一致，渐隐看不出台阶');
        assert.equal(trail.startX, bullet.trailStartX, 'startX 取脚本打印值（主体后半段）');
        assert.ok(trail.startX < 0, '拖尾沿 -X 伸展（宿主本地 +X = 飞行方向）');
        assert.ok(trail.rootHalfWidth > trail.tipHalfWidth, '根部比尖端宽，才是三角形');
        //  三颗的内容接近正方，根部宽度都顶到上限 13.4 —— 这是脚本的口径，不是漏改。
        assert.equal(trail.rootHalfWidth, 13.4, 'rootHalfWidth 顶到 TARGET × 0.4 上限');
    }
});

// ── 五、不接任何单位（本批只备美术，不擅自绑卡）─────────────────────────────

test('⑤ 三条路径没有被顺手接到任何单位上（绑卡是另一件事，别在美术批次里偷偷接）', () => {
    const catalog = readFileSync(
        'assets/script/app/zcds/model/ZCEffectCatalog.ts', 'utf8',
    );
    const missileTable = catalog.slice(
        catalog.indexOf('ZC_EFFECT_MISSILE_BY_UNIT'),
        catalog.indexOf('ZC_EFFECT_TRAIL_SPECS'),
    );
    for (const bullet of NEW_BULLETS) {
        assert.ok(!missileTable.includes(bulletPath(bullet.key)),
            `${bullet.name} 被接进了单位弹体表：本批只做 prefab，绑卡要单开一条需求`);
    }
});
