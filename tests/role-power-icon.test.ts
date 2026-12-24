/**
 * 角色页「战斗力」条的美术与几何守卫（蓝湖「角色界面」效果稿 720×1610 改版）。
 *
 * 沿革：
 *  - 2026-11-24 用户：「战斗力文字 使用卡牌那边的战力icon」→ 曾复用卡牌页 `icon_zhanli`；
 *  - 2026-12-03 用户：「攻击力标识统一，角色详情的攻击力没有黑色底框」→ 曾复用卡牌页 `xxk_di`；
 *  - 2026-12-23 用户：「攻击标识UI需要统一样式，大小，icon大小，底框大小，字体样式，统一使用卡牌阵容里的那个标准」→
 *    角色页战力条改用卡牌阵容标准：底框 `card_lineup/xxk_di`（228×39）、图标 `card_lineup/icon_zhanli`（38×38）、
 *    数值 24 号 Arial 金色字棕色描边。
 *
 * 这里钉住：底条 / 图标使用的切图、尺寸、渲染顺序、几何不相互压盖，以及与卡牌阵容标准一致。
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { assetPath } from './helpers/asset-paths';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

const loadPrefab = (path: string): Raw[] => JSON.parse(readFileSync(path, 'utf8')) as Raw[];
const spriteUuid = (relMeta: string): string =>
    (JSON.parse(readFileSync(assetPath(relMeta), 'utf8')) as Raw).subMetas.f9941.uuid;

function findNode(objects: Raw[], name: string): Raw {
    const found = objects.find((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.ok(found, `prefab 里找不到节点 ${name}`);
    return found as Raw;
}

function componentOf(objects: Raw[], host: Raw, type: string): Raw | null {
    for (const ref of host._components ?? []) {
        const component = objects[ref.__id__];
        if (component.__type__ === type) return component;
    }
    return null;
}

function transformOf(objects: Raw[], host: Raw): Raw {
    const transform = componentOf(objects, host, 'cc.UITransform');
    assert.ok(transform, `${host._name} 没有 UITransform`);
    return transform as Raw;
}

/** 节点在父节点坐标系里的左沿（anchor 以左为 0 折算）。 */
function leftOf(objects: Raw[], host: Raw): number {
    const transform = transformOf(objects, host);
    return Number(host._lpos.x) - Number(transform._contentSize.width) * Number(transform._anchorPoint.x);
}

/** 节点在父节点坐标系里的右沿。 */
function rightOf(objects: Raw[], host: Raw): number {
    return leftOf(objects, host) + Number(transformOf(objects, host)._contentSize.width);
}

/** 节点在父节点坐标系里的上沿（Cocos 的 y 向上，anchor y = 1 即上沿就是 lpos.y）。 */
function topOf(objects: Raw[], host: Raw): number {
    const transform = transformOf(objects, host);
    return Number(host._lpos.y) + Number(transformOf(objects, host)._contentSize.height) * (1 - Number(transform._anchorPoint.y));
}

/** 节点在父节点坐标系里的下沿。 */
function bottomOf(objects: Raw[], host: Raw): number {
    return topOf(objects, host) - Number(transformOf(objects, host)._contentSize.height);
}

test('角色页战力条对齐卡牌阵容标准：PowerBadge=xxk_di（228×39）、PowerIcon=icon_zhanli（38×38）、数值 24 号同款字体', () => {
    const role = loadPrefab(assetPath('ui/Role/Role.prefab'));

    const badge = findNode(role, 'PowerBadge');
    const badgeSprite = componentOf(role, badge, 'cc.Sprite');
    assert.ok(badgeSprite, 'PowerBadge 必须挂 cc.Sprite（战力条底框）');
    assert.equal(badgeSprite!._spriteFrame.__uuid__, spriteUuid('image/card_lineup/xxk_di.png.meta'), 'PowerBadge 应使用卡牌阵容标准底框 xxk_di');
    assert.deepEqual(
        [transformOf(role, badge)._contentSize.width, transformOf(role, badge)._contentSize.height],
        [228, 39],
        'PowerBadge 尺寸应与卡牌阵容标准一致（228×39）',
    );

    const roleIcon = findNode(role, 'PowerIcon');
    const roleSprite = componentOf(role, roleIcon, 'cc.Sprite');
    assert.ok(roleSprite, 'PowerIcon 必须挂 cc.Sprite');
    assert.equal(roleSprite!._spriteFrame.__uuid__, spriteUuid('image/card_lineup/icon_zhanli.png.meta'), 'PowerIcon 应使用卡牌阵容标准 icon_zhanli');
    assert.deepEqual(
        [transformOf(role, roleIcon)._contentSize.width, transformOf(role, roleIcon)._contentSize.height],
        [38, 38],
        'PowerIcon 尺寸应与卡牌阵容标准一致（38×38）',
    );
    assert.equal(roleIcon._active, true, 'PowerIcon 不能被隐藏');

    // 文字标题已退场，改成图标后不应再残留「战斗力」Label。
    const text = role.find((item) => item.__type__ === 'cc.Label' && item._string === '战斗力');
    assert.equal(text, undefined, '「战斗力」文字已被图标替换');

    // 数值样式与卡牌阵容 PowerLabel 对齐。
    const value = findNode(role, 'PowerValue');
    const label = componentOf(role, value, 'cc.Label');
    assert.ok(label, 'PowerValue 必须挂 cc.Label');
    assert.deepEqual(
        [transformOf(role, value)._contentSize.width, transformOf(role, value)._contentSize.height],
        [91, 21],
        'PowerValue 文本框尺寸应与卡牌阵容标准一致（91×21）',
    );
    assert.equal(label!._fontSize, 24, '数值字号应统一为 24');
    assert.equal(label!._lineHeight, 21, '行高应与卡牌阵容标准一致');
    assert.equal(label!._fontFamily, 'Arial', '字体应与卡牌阵容标准一致');
    assert.equal(label!._isBold, false, '数值不加粗（与卡牌阵容一致）');
    assert.equal(label!._overflow, 1, '超长裁切模式应一致');
    assert.deepEqual([label!._color.r, label!._color.g, label!._color.b], [255, 200, 84], '数值颜色应一致');
    assert.equal(label!._enableOutline, true, '数值保留描边');
    assert.deepEqual([label!._outlineColor.r, label!._outlineColor.g, label!._outlineColor.b], [90, 44, 10], '描边颜色应一致');
    assert.equal(label!._outlineWidth, 3, '描边宽度应一致');

    // 图标与数值不重叠，且图标在左。
    const iconRight = leftOf(role, roleIcon) + Number(transformOf(role, roleIcon)._contentSize.width);
    const valueLeft = leftOf(role, value);
    assert.ok(iconRight <= valueLeft, `图标右沿 ${iconRight} 必须不超过数值左沿 ${valueLeft}`);
});

test('战力条底框包住图标与数值；PowerTip 在该条右侧紧跟、渲染在数值之后', () => {
    const role = loadPrefab(assetPath('ui/Role/Role.prefab'));
    const badge = findNode(role, 'PowerBadge');
    const icon = findNode(role, 'PowerIcon');
    const value = findNode(role, 'PowerValue');
    const tip = findNode(role, 'PowerTip');
    assert.equal(badge._active, true, 'PowerBadge 不能被隐藏');

    // 渲染顺序：底条在前、数值在后，PowerTip 紧跟 PowerValue 之后。
    const order = (role[1]._children as Raw[]).map((ref) => String(role[ref.__id__]._name));
    const badgeIndex = order.indexOf('PowerBadge');
    assert.ok(badgeIndex >= 0, 'PowerBadge 必须是角色页根节点的子节点');
    assert.ok(badgeIndex < order.indexOf('PowerIcon'), 'PowerBadge 必须在 PowerIcon 之前渲染');
    assert.ok(badgeIndex < order.indexOf('PowerValue'), 'PowerBadge 必须在 PowerValue 之前渲染');
    assert.equal(order.indexOf('PowerTip'), order.indexOf('PowerValue') + 1, 'PowerTip 紧跟 PowerValue 渲染');
    assert.equal(tip._active, true, 'PowerTip 默认可见');

    // 几何：左右包住图标与数值框；上下与图标齐平（设计稿图标上沿比底条高 1px 描边，容差 2px）。
    assert.ok(leftOf(role, badge) <= leftOf(role, icon), '底框左沿必须不窄于图标左沿');
    assert.ok(rightOf(role, badge) >= rightOf(role, value), '底框右沿必须不窄于数值右沿');
    assert.ok(topOf(role, badge) >= topOf(role, icon) - 2, '底框上沿应与图标上沿齐平（容差 2px）');
    assert.ok(bottomOf(role, badge) <= bottomOf(role, icon), '底框下沿必须不高于图标下沿');

    // PowerTip 尺寸 38×38，落在底框右侧外挂位置。
    assert.deepEqual(
        [transformOf(role, tip)._contentSize.width, transformOf(role, tip)._contentSize.height],
        [38, 38],
        'PowerTip 尺寸应为设计稿 38×38',
    );
    assert.ok(componentOf(role, tip, 'cc.Button'), 'PowerTip 必须挂 cc.Button 才能点出说明');
    assert.equal(componentOf(role, tip, 'cc.Sprite')!._spriteFrame.__uuid__, spriteUuid('image/role/role_power_tip.png.meta'), 'PowerTip 应使用 common_tishi（role_power_tip）');
});