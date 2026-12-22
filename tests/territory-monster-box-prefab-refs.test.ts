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
import { TERRITORY_MONSTER_BOX_HERO_FRAME_TOP } from '../assets/script/app/territory/model/TerritoryMonsterBoxSpec';
import { TERRITORY_RESCUE_BUBBLE_SCALE, territoryRescueBubbleLiftOf } from '../assets/script/app/territory/model/TerritoryChestRescueBubble';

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

// ------------------------------------------------------------------
// 按钮禁用遮暗：文字也要跟着一起暗（2026-12-15 第 216 批）
// ------------------------------------------------------------------

const PANEL_SRC_PATH = 'assets/script/app/territory/view/TerritoryMonsterBoxPanel.ts';

/** 某节点自身 + 全部后代的节点集合（对应视图侧 `collectButtonVisuals` 的递归范围）。 */
function nodeSubtree(root: IPrefabObject): Set<IPrefabObject> {
    const out = new Set<IPrefabObject>([root]);
    const visit = (node: IPrefabObject): void => {
        for (const ref of node._children || []) {
            const child = objects[ref.__id__];
            out.add(child);
            visit(child);
        }
    };
    visit(root);
    return out;
}

test('★按钮遮暗覆盖整棵按钮子树：开始挑战 / 升级宝箱 / 消耗 / 成功率都在按钮节点下', () => {
    const panel = componentsOf(PANEL_TYPE)[0];
    assert.ok(panel, '缺少面板组件');
    const rootNodeOf = (key: string): IPrefabObject => {
        const target = targetOf(panel, key);
        return target.__type__ === 'cc.Node' ? target : objects[(target.node as { __id__: number }).__id__];
    };
    const nodeNamed = (name: string): IPrefabObject => {
        const found = objects.find((object) => object.__type__ === 'cc.Node' && object._name === name);
        assert.ok(found, `缺少节点 ${name}`);
        return found!;
    };
    const battleTree = nodeSubtree(rootNodeOf('battleButton'));
    const upgradeTree = nodeSubtree(rootNodeOf('upgradeButton'));

    // 这两条是用户点名的「开始挑战」与「升级」两个按钮文案：它们必须在按钮子树内，
    // 否则 `collectButtonVisuals` 递归不到 ⇒ 底图暗了、字还亮着。
    assert.ok(battleTree.has(nodeNamed('BtnBattle_Label')), '「开始挑战」文字不在 BtnBattle 子树内，遮暗不到');
    assert.ok(upgradeTree.has(nodeNamed('BtnUpgrade_Label')), '「升级宝箱」文字不在 BtnUpgrade 子树内，遮暗不到');
    // 升级按钮上「相关」的消耗图标 / 数量 / 成功率块同理，必须一并随按钮遮暗。
    for (const name of [
        'BtnUpgrade_CostBg',
        'BtnUpgrade_CostIcon',
        'BtnUpgrade_CostLabel',
        'RateGroup',
        'RateBg',
        'RateLabel',
        'RateCaption',
    ]) {
        assert.ok(upgradeTree.has(nodeNamed(name)), `${name} 不在 BtnUpgrade 子树内，按钮遮暗时会漏掉它`);
    }
});

test('★按钮遮暗覆盖 Label：collectButtonVisuals 同时收 Sprite 与 Label，tintButton 统一写 color', () => {
    const src = readFileSync(PANEL_SRC_PATH, 'utf8');
    // 视觉条目必须是 Sprite | Label 联合（只收 Sprite 就是这次「字不暗」的病灶）
    assert.match(src, /readonly component: Sprite \| Label;/, 'IButtonVisual 的 component 必须是 Sprite | Label');
    assert.match(src, /const label = node\.getComponent\(Label\);\s*\n\s*if \(label\) visuals\.push\(this\.buttonVisual\(label\)\);/,
        'collectButtonVisuals 必须收子节点上的 Label');
    assert.match(src, /const sprite = node\.getComponent\(Sprite\);\s*\n\s*if \(sprite\) visuals\.push\(this\.buttonVisual\(sprite\)\);/,
        'collectButtonVisuals 必须继续收子节点上的 Sprite');
    // 遮暗色 = 常态色 × BTN_DIM / 255（保留色相，白字落到按钮灰本身）
    assert.match(src, /Math\.round\(\(normal\.r \* BTN_DIM\.r\) \/ 255\)/);
    assert.match(src, /Math\.round\(\(normal\.g \* BTN_DIM\.g\) \/ 255\)/);
    assert.match(src, /Math\.round\(\(normal\.b \* BTN_DIM\.b\) \/ 255\)/);
    assert.match(src, /visual\.component\.color = usable \? visual\.normal : visual\.dim;/,
        'tintButton 必须同时写回 normal / dim');
    // 两个按钮的渲染都必须走整棵子树（而不是只 tint 底图 Sprite）
    assert.match(src, /this\.tintButton\(this\.battleVisuals, battleUsable\);/);
    assert.match(src, /this\.tintButton\(this\.upgradeVisuals, upgradeUsable\);/);
});

// ------------------------------------------------------------------
// 弹窗「救救我！」气泡：主角奖励格上沿 + 间歇相位（2026-12-15 第 228 批）
// ------------------------------------------------------------------

const REWARD_ITEM_BASE_PREFAB = 'assets/resources/ui/common/RewardItem.prefab';
const HERO_REWARD_ITEM_PREFAB = 'assets/resources/ui/main/ChestDetailRewardItem.prefab';
const COORDINATOR_SRC_PATH = 'assets/script/app/territory/presentation/TerritoryDetailCoordinator.ts';


test('★主角奖励格品质框上沿 = 66：预制覆盖值与气泡抬升常量同源', () => {
    const base = JSON.parse(readFileSync(REWARD_ITEM_BASE_PREFAB, 'utf8')) as Array<Record<string, unknown>>;
    const infoFileId = (object: Record<string, unknown>): string => {
        const ref = (object._prefab ?? object.__prefab) as { __id__?: number } | undefined;
        if (!ref || ref.__id__ === undefined) return '';
        return String((base[ref.__id__] as { fileId?: string } | undefined)?.fileId ?? '');
    };
    const frameNode = base.find((object) => object.__type__ === 'cc.Node' && object._name === 'Frame');
    assert.ok(frameNode, 'RewardItem.prefab 缺 Frame 节点');
    const frameNodeId = infoFileId(frameNode!);
    const frameComponents = ((frameNode!._components ?? []) as { __id__: number }[])
        .map((ref) => base[ref.__id__]);
    const frameTransform = frameComponents.find((component) => component.__type__ === 'cc.UITransform');
    assert.ok(frameTransform, 'Frame 缺 UITransform');
    const frameTransformId = infoFileId(frameTransform!);

    const art = JSON.parse(readFileSync(HERO_REWARD_ITEM_PREFAB, 'utf8')) as Array<Record<string, unknown>>;
    const overrideValue = (localId: string, property: string): Record<string, unknown> | undefined => {
        for (const object of art) {
            if (object.__type__ !== 'CCPropertyOverrideInfo') continue;
            const targetRef = object.targetInfo as { __id__?: number } | undefined;
            const target = targetRef?.__id__ !== undefined
                ? (art[targetRef.__id__] as { localID?: string[] } | undefined) : undefined;
            const path = object.propertyPath as string[] | undefined;
            if (target?.localID?.[0] === localId && path?.[0] === property) {
                return object.value as Record<string, unknown>;
            }
        }
        return undefined;
    };
    // `ChestDetailRewardItem` 把内嵌 `RewardItem` 的 Frame 覆盖成 lpos.y=14 / 104×104
    const lpos = overrideValue(frameNodeId, '_lpos');
    const size = overrideValue(frameTransformId, '_contentSize');
    assert.ok(lpos && size, '改奖励格几何后找不到 Frame 的覆盖值（`_lpos` / `_contentSize`）');
    const frameTop = Number(lpos!.y) + Number(size!.height) / 2;
    assert.equal(frameTop, 66, `Frame 上沿应为 66，实际 ${frameTop}`);
    assert.equal(TERRITORY_MONSTER_BOX_HERO_FRAME_TOP, frameTop,
        'TERRITORY_MONSTER_BOX_HERO_FRAME_TOP 必须等于预制实测的 Frame 上沿');
    // 气泡中心相对框上沿：空隙 2 + 放大 1.5 倍后的气泡半高（与地图同一把尺）
    assert.equal(TERRITORY_RESCUE_BUBBLE_SCALE, 1.5);
    assert.equal(territoryRescueBubbleLiftOf(TERRITORY_MONSTER_BOX_HERO_FRAME_TOP),
        TERRITORY_MONSTER_BOX_HERO_FRAME_TOP + 2 + 45 * TERRITORY_RESCUE_BUBBLE_SCALE / 2);
});

test('★弹窗在主角奖励格上沿播「救救我！」气泡：复用地图气泡 + 主角格下标 + 交替相位', () => {
    const panel = readFileSync(PANEL_SRC_PATH, 'utf8');
    // 复用地图对白气泡（同一套宽度 / 九宫格渲染），不另造一套气泡
    assert.match(panel, /import \{ TerritoryMonsterBubbleView \} from '\.\/TerritoryMonsterBubbleView';/);
    assert.match(panel, /const RESCUE_BUBBLE_PREFAB_PATH = 'ui\/territory\/TerritoryMonsterBubble';/);
    assert.match(panel, /const RESCUE_BUBBLE_FRAME_PATH = TERRITORY_DECORATION_BUBBLE_FRAME_PATH;/);
    assert.match(panel, /bundle: bundleForPath\(RESCUE_BUBBLE_FRAME_PATH\)/);
    assert.match(panel, /const RESCUE_BUBBLE_LIFT = territoryRescueBubbleLiftOf\(TERRITORY_MONSTER_BOX_HERO_FRAME_TOP\);/);
    assert.match(panel, /node\.setScale\(TERRITORY_RESCUE_BUBBLE_SCALE, TERRITORY_RESCUE_BUBBLE_SCALE, 1\);/,
        '面板里的「救救我！」气泡同样整体放大 1.5 倍');
    // 间歇节奏走与地图同一套交替相位；落点取主角格真实位置（滚动跟随 / 不可见时收起）
    assert.match(panel, /territoryBubbleShowsRescue\(/);
    assert.match(panel, /this\.rewardList\.getItemByIndex\(heroIndex\)/);
    assert.match(panel, /item\.getWorldPosition\(_tmpRescueBubbleWorld\)/);
    assert.match(panel, /hostTransform\.convertToNodeSpaceAR\(_tmpRescueBubbleWorld\)/);
    assert.match(panel, /uiIdleShakeFactor\(elapsed\) \* TERRITORY_CHEST_BUBBLE_SHAKE_PX/);
    // 必须由 update 驱动（不推就停在第一帧）
    assert.match(panel, /this\.stepRescueBubble\(\);/);

    const coordinator = readFileSync(COORDINATOR_SRC_PATH, 'utf8');
    assert.match(coordinator, /heroRewardIndex: monsterBoxHeroRewardIndexOf\(detail\.rewards\)/);
    assert.match(coordinator, /rescueBubbleText: detail\.rescue\?\.bubbleText \?\? ''/);
    assert.match(coordinator, /rescueBubbleAlternation: territoryBubbleAlternationOf\(/);
});
