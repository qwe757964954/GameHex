/**
 * 巡逻宝箱面板的结构守卫：Inspector 里按组件类型绑定的字段，序列化后必须仍指向**组件**，
 * 不能指向同名节点。
 *
 * 背景（2026-11-24）：面板重排后 `battleButton / battleLabel / costIcon / rateLabel / failLabel`
 * 以及守护格 `icon` 被写成节点引用，运行期打开面板直接抛
 * `Cannot read properties of undefined (reading 'position')` / `Cannot set properties of undefined`。
 * 这类错误静态类型和普通渲染用例都看不出来，只能在 prefab 里核对 `__type__`。
 */
import { readFileSync } from 'node:fs';
import * as assert from 'node:assert/strict';
import test from 'node:test';

const PREFAB = 'assets/resources/ui/territory/TerritoryMonsterBoxPanel.prefab';
const PANEL_TYPE = 'c4e8aH3K5NNbo9Rmnw7Dl0k';
const SLOT_TYPE = '50e89CmHRZIW6RyeMsSWaq5';
const HEADER_TYPE = '7290dXhoxFHRrPhQS8wKqlq';

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    node?: { __id__: number };
    _components?: { __id__: number }[];
    [key: string]: unknown;
}

const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as IPrefabObject[];

function componentsOf(type: string): IPrefabObject[] {
    return objects.filter((object) => object && object.__type__ === type && object.node);
}

function targetOf(component: IPrefabObject, key: string): IPrefabObject {
    const ref = component[key] as { __id__?: number } | undefined;
    assert.ok(ref && ref.__id__ !== undefined, `${key} 没有绑定`);
    const target = objects[ref.__id__];
    assert.ok(target, `${key} 指向不存在的对象 ${ref.__id__}`);
    return target;
}

test('面板字段按组件类型绑定：Button / Label / Sprite 不能退化成 Node', () => {
    const expected: Record<string, string> = {
        battleButton: 'cc.Button',
        battleLabel: 'cc.Label',
        upgradeButton: 'cc.Button',
        upgradeLabel: 'cc.Label',
        costIcon: 'cc.Sprite',
        costLabel: 'cc.Label',
        rateLabel: 'cc.Label',
        failLabel: 'cc.Label',
        header: HEADER_TYPE,
        levelLabel: 'cc.Label',
        chestSprite: 'cc.Sprite',
        // 2026-12-08：守护怪属性浮层绑的是**组件**（指向节点会让面板点卡时抛
        // 「Cannot set properties of undefined」）。
        monsterInfo: '0d6c8K/YZ9IZJ4t8UCioGHf',
    };
    for (const panel of componentsOf(PANEL_TYPE)) {
        for (const [key, type] of Object.entries(expected)) {
            assert.equal(targetOf(panel, key).__type__, type, `${key} 必须绑定 ${type}`);
        }
    }
});

test('标题栏收敛到 PanelHeader：标题、木牌、关闭钮各归其位', () => {
    const panel = componentsOf(PANEL_TYPE)[0];
    const header = targetOf(panel, 'header');
    const titleNode = objects[(header.node as { __id__: number }).__id__];
    assert.equal(titleNode._name, 'Title', 'PanelHeader 必须挂在 Panel/Title');
    assert.equal(targetOf(header, 'titlePlate').__type__, 'cc.Sprite');
    assert.equal(targetOf(header, 'titleLabel').__type__, 'cc.Label');
    assert.equal(targetOf(header, 'closeButton').__type__, 'cc.Button');
    assert.equal(panel.closeButton, undefined, '旧的 closeButton 字段应已退场');
    assert.equal(panel.titleLabel, undefined, '旧的 titleLabel 字段应已退场');
});

test('巡逻宝箱与宝箱详情共用奖励卡片，拖动时取消物品点击', () => {
    const panel = componentsOf(PANEL_TYPE)[0];
    const list = targetOf(panel, 'rewardList');
    const sharedCard = JSON.parse(readFileSync('assets/resources/ui/main/ChestDetailRewardItem.prefab.meta', 'utf8'));
    assert.deepEqual(list.itemPrefab, { __uuid__: sharedCard.uuid, __expectedType__: 'cc.Prefab' });
    // 2026-12-07：奖励排改成**横向单行**（救援宝箱那一格多一条主角碎片，四列会挤掉第五格）。
    // 判据从「四列网格」换成「横向 1 行」：`direction` 1 = HORIZONTAL，`gridCount` 是**行数**，
    // 想排成一行就是 1（纵向模式下它才是列数，改回纵向时必须一起改回 4）。
    assert.equal(list.direction, 1, '奖励排必须是横向滚动');
    assert.equal(list.gridCount, 1, '横向列表的 gridCount 是行数，单行写 1');
    const scroll = targetOf(list, 'nativeScrollView');
    assert.equal(scroll.__type__, 'cc.ScrollView');
    assert.deepEqual(scroll._content, list.content);
    assert.equal(scroll.cancelInnerEvents, true);
    // 2026-12-08：横向模式必须把底层 ScrollView 的轴一起翻过来，否则手势按纵向判、滚动失效。
    assert.equal(scroll.horizontal, true, '横向列表的 ScrollView 必须 horizontal');
    assert.equal(scroll.vertical, false, '横向列表的 ScrollView 不许再吃纵向');
    // content 锚点必须贴左边（x=0）：留在 0.5 会把整排往右推半个视口（≈265px）——
    // 用户看到的「奖励栏漂移、左边空一格」就是这一条。纵向列表的 (0.5,1) 不能带过来。
    const contentTf = ((objects[(list.content as { __id__: number }).__id__]._components || []) as { __id__: number }[])
        .map((ref) => objects[ref.__id__])
        .find((component) => component.__type__ === 'cc.UITransform') as
        { _anchorPoint?: { x?: number; y?: number } } | undefined;
    assert.equal(contentTf?._anchorPoint?.x, 0, '横向 content 锚点 x 必须为 0（从左边起排）');
    assert.equal(contentTf?._anchorPoint?.y, 0.5, '单行内容垂直居中');
});

test('★旧进度条（2026-11-22 的摇奖方案）已整块从 prefab 移除', () => {
    // 2026-11-24 改版：摇奖改成「空星槽虚影 + 宝箱变白」，进度条那一行不再存在。
    // 留着死节点会让面板字段重新绑到它上面，动画两套并存。
    const names = objects.filter((object) => object.__type__ === 'cc.Node').map((object) => object._name);
    for (const dead of ['UpgradeProgress', 'BarBg', 'Bar', 'Percent', 'RollMarker', 'Arrow']) {
        assert.ok(!names.includes(dead), `prefab 里仍然留着进度条节点 ${dead}`);
    }
    const panel = componentsOf(PANEL_TYPE)[0];
    assert.ok(panel, '缺少面板组件');
    for (const key of ['progressRoot', 'progressBar', 'progressLabel', 'rollMarker']) {
        assert.equal(panel[key], undefined, `面板仍绑定已删除的进度条字段 ${key}`);
    }
});

test('★新动画要用的两个锚点仍在：宝箱本体与等级星容器', () => {
    const names = objects.filter((object) => object.__type__ === 'cc.Node').map((object) => object._name);
    assert.ok(names.includes('ChestModel'), '缺宝箱本体（白色叠层挂在它下面）');
    assert.ok(names.includes('LevelStars'), '缺等级星容器（虚影挂在它下面）');
    const stars = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'LevelStars');
    const childNames = (stars?._children || []).map((ref) => objects[ref.__id__]?._name);
    for (let index = 1; index <= 4; index += 1) {
        assert.ok(childNames.includes(`StarOn_${index}`) && childNames.includes(`StarOff_${index}`),
            `等级星 ${index} 的亮/暗两态都要在（虚影复用的是这两张图）`);
    }
});

test('守护格字段按组件类型绑定：icon 是 Sprite，卡底是 Node，文案是 Label', () => {
    const slots = componentsOf(SLOT_TYPE);
    assert.equal(slots.length, 3, '面板应有 3 个守护格');
    for (const slot of slots) {
        assert.equal(targetOf(slot, 'icon').__type__, 'cc.Sprite', 'icon 必须绑定 Sprite');
        assert.equal(targetOf(slot, 'cardBg').__type__, 'cc.Node', 'cardBg 必须绑定节点');
        assert.equal(targetOf(slot, 'lock').__type__, 'cc.Node', 'lock 必须绑定节点');
        assert.equal(targetOf(slot, 'unlockLabel').__type__, 'cc.Label', 'unlockLabel 必须绑定 Label');
        assert.equal(targetOf(slot, 'countLabel').__type__, 'cc.Label', 'countLabel 必须绑定 Label');
        // 2026-11-24：锁定态不再换深棕纯色底，`LockBg` 节点与字段都删了
        assert.equal(slot.lockBg, undefined, 'lockBg 字段应已移除（锁定态用米黄底 + 锁 + 提前披露的头像）');
    }
});

test('★未解锁样式：锁标居中压在头像上，解锁文案与「数量」同一行', () => {
    // 用户 2026-11-24：「4 级解锁文案写在 icon 下方（同数量 UI 对齐）；锁 icon 居中显示，
    // 提前披露出具体的怪物样式 icon，不用纯色的底」。
    const slots = componentsOf(SLOT_TYPE);
    assert.ok(slots.length > 0, '缺少守护格组件');
    for (const slot of slots) {
        // `lock` 直接绑 Node；两个文案绑的是 Label 组件，要从组件的 `node` 回到节点
        const lockNode = objects[(slot.lock as { __id__: number }).__id__];
        const unlock = objects[(slot.unlockLabel as { __id__: number }).__id__];
        const count = objects[(slot.countLabel as { __id__: number }).__id__];
        const unlockNode = objects[(unlock.node as { __id__: number }).__id__];
        const countNode = objects[(count.node as { __id__: number }).__id__];
        assert.equal((lockNode._lpos as { y?: number }).y, 0, '锁标必须居中（旧版在 +26 压着头顶）');
        assert.equal((unlockNode._lpos as { y?: number }).y, (countNode._lpos as { y?: number }).y,
            '「N 级解锁」必须与「数量：NN」同 y（两者互斥显示，共用头像下方那一行）');
        const unlockColor = unlock._color as { r: number; g: number; b: number };
        const countColor = count._color as { r: number; g: number; b: number };
        assert.deepEqual(unlockColor, countColor, '解锁文案与数量同色（米黄底上白字看不清）');
    }
    const names = objects.filter((object) => object.__type__ === 'cc.Node').map((object) => object._name);
    assert.ok(!names.includes('LockBg'), '深棕纯色锁底必须已删除');
});

test('奖励列表落在奖励框内：上下沿 -119.5 / -270.5，左右居中（锚点怎么摆都认）', () => {
    const row = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'RewardRow');
    assert.ok(row, '缺少 RewardRow');
    const transform = ((row!._components || []) as { __id__: number }[])
        .map((ref) => objects[ref.__id__])
        .find((component) => component.__type__ === 'cc.UITransform') as
        { _contentSize?: { width?: number; height?: number }; _anchorPoint?: { x?: number; y?: number } } | undefined;
    assert.ok(transform?._contentSize, 'RewardRow 缺少 UITransform 尺寸');
    const width = transform!._contentSize!.width as number;
    const height = transform!._contentSize!.height as number;
    const anchorX = transform!._anchorPoint?.x as number;
    const anchorY = transform!._anchorPoint?.y as number;
    const pos = row!._lpos as { x?: number; y?: number };
    // 只钉「矩形落在哪」：2026-12-08 横向列表把锚点从 (0.5,1) 换成 (0,0.5)、位置同步挪了，
    // 但**肉眼可见的框**必须一动不动（否则奖励栏会整体上移/右移）。
    const top = (pos.y as number) + height * (1 - anchorY);
    const bottom = top - height;
    const left = (pos.x as number) - width * anchorX;
    const right = left + width;
    assert.ok(Math.abs(top + 119.5) < 0.01, `奖励列表上沿应在 -119.5，实际 ${top}`);
    assert.ok(Math.abs(bottom + 270.5) < 0.01, `奖励列表下沿应在 -270.5，实际 ${bottom}`);
    assert.ok(Math.abs(left + 265.5) < 0.01 && Math.abs(right - 265.5) < 0.01,
        `奖励列表应左右居中（-265.5~265.5），实际 ${left}~${right}`);
});
