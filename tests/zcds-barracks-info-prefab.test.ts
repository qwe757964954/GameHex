/**
 * 兵营信息面板的结构守卫：手动搭 prefab + JSON 注入字段很容易把某个引用写成节点、
 * 或把行内文字压到图标上。运行时不会报错，只会「看起来不对」，所以这里按
 * `territory-monster-box-prefab-refs.test.ts` 的口径核对类型与关键布局。
 */
import { readFileSync } from 'node:fs';
import * as assert from 'node:assert/strict';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';

const PREFAB = 'assets/bundles/battle/ui/ZCBarracksInfo.prefab';
const VIEW_TYPE = 'd68ddmz25FHoIlC/YMT8UmH';
const SKILL_ITEM_TYPE = '4274efHzMdCgqWUmebhApR4';
/** 「被动」药丸底框：战斗包里的 `barracks_skill_kind.png`（源自卡牌详情 `frame_s_01`）。*/
const PLATE_FRAME_UUID = (JSON.parse(
    readFileSync('assets/bundles/battle/image/barracks/barracks_skill_kind.png.meta', 'utf8'),
) as { subMetas: Record<string, { uuid?: string }> }).subMetas.f9941.uuid!;

interface IPrefabObject {
    __type__?: string;
    _name?: string;
    _active?: boolean;
    _lpos?: { x?: number; y?: number };
    _contentSize?: { width?: number; height?: number };
    _components?: { __id__: number }[];
    _children?: { __id__: number }[];
    node?: { __id__: number };
    [key: string]: unknown;
}

const objects = JSON.parse(readFileSync(PREFAB, 'utf8')) as IPrefabObject[];

function viewComponent(): IPrefabObject {
    const view = objects.find((object) => object.__type__ === VIEW_TYPE && object.node);
    assert.ok(view, '缺少 ZCBarracksInfoView 组件');
    return view;
}

function targetOf(component: IPrefabObject, key: string): IPrefabObject {
    const ref = component[key] as { __id__?: number } | undefined;
    assert.ok(ref && ref.__id__ !== undefined, `${key} 没有绑定`);
    const target = objects[ref.__id__];
    assert.ok(target, `${key} 指向不存在的对象 ${ref.__id__}`);
    return target;
}

function targetList(component: IPrefabObject, key: string): IPrefabObject[] {
    const refs = component[key] as { __id__?: number }[] | undefined;
    assert.ok(Array.isArray(refs) && refs.length > 0, `${key} 没有绑定`);
    return refs.map((ref) => {
        assert.ok(ref.__id__ !== undefined, `${key} 含空引用`);
        const target = objects[ref.__id__];
        assert.ok(target, `${key} 指向不存在的对象 ${ref.__id__}`);
        return target;
    });
}

function uiOf(node: IPrefabObject): IPrefabObject {
    const component = (node._components ?? [])
        .map((ref) => objects[ref.__id__])
        .find((item) => item.__type__ === 'cc.UITransform');
    assert.ok(component, `${node._name} 缺少 UITransform`);
    return component;
}

function childrenNamed(node: IPrefabObject, name: string): IPrefabObject[] {
    return (node._children ?? [])
        .map((ref) => objects[ref.__id__])
        .filter((child) => child?._name === name);
}

function nodeOf(component: IPrefabObject): IPrefabObject {
    const ref = component.node as { __id__?: number } | undefined;
    assert.ok(ref && ref.__id__ !== undefined, '组件没有挂到节点上');
    return objects[ref.__id__];
}

test('面板字段按组件类型绑定，技能格四个 Button 都在', () => {
    const view = viewComponent();
    const portrait = targetOf(view, 'portraitSprite');
    assert.equal(portrait.__type__, 'cc.Sprite', 'portraitSprite 必须绑定 Sprite');
    // 立绘是 256×256 卡面图，CUSTOM 128×128 下若开 trim，会按「裁剪区」拉伸：
    // 豌豆游侠裁剪区 170×236 被拉成 128×128，角色变胖变矮（2026-11-26 截图）。必须关 trim。
    assert.equal(portrait._isTrimmedMode, false, 'portraitSprite 不能开启 trim，否则非方形卡面会被拉变形');
    assert.equal(targetOf(view, 'nameLabel').__type__, 'cc.Label', 'nameLabel 必须绑定 Label');
    assert.equal(targetList(view, 'statValues').length, 6);
    assert.equal(targetList(view, 'statGains').length, 6);
    const skillItems = targetList(view, 'skillItems');
    assert.equal(skillItems.length, 4);
    for (const value of targetList(view, 'statValues')) assert.equal(value.__type__, 'cc.Label');
    for (const gain of targetList(view, 'statGains')) assert.equal(gain.__type__, 'cc.Label');
    assert.equal(targetOf(view, 'tipNode').__type__, 'cc.Node', 'tipNode 必须绑定 Node');
    assert.equal(targetOf(view, 'tipTitle').__type__, 'cc.Label');
    // 描述走富文本（2026-12-09）：数字要单独上色，Label 做不到，类型绑错就会「全白一片」却零报错。
    assert.equal(targetOf(view, 'tipDesc').__type__, 'cc.RichText', 'tipDesc 必须绑定 RichText');
    for (const item of skillItems) {
        assert.equal(item.__type__, SKILL_ITEM_TYPE, 'skillItems 必须绑定 ZCBarracksSkillItemView');
        assert.equal(targetOf(item, 'goldSprite').__type__, 'cc.Sprite');
        assert.equal(targetOf(item, 'emptyNode').__type__, 'cc.Node');
        assert.equal(targetOf(item, 'nameLabel').__type__, 'cc.Label');
        assert.equal(targetOf(item, 'lockNode').__type__, 'cc.Node');
        assert.equal(targetOf(item, 'passiveNode').__type__, 'cc.Node');
        // 「被动」蓝药丸标签：容器 + 底框 + 文案（同卡牌详情）。
        // 2026-12-08 起兵营面板不再有「N 级解锁」：解锁等级只留在卡牌详情里说。
        const passiveTag = targetOf(item, 'passiveNode');
        assert.equal(passiveTag._name, 'PassiveTag', 'passiveNode 必须指向 PassiveTag 容器');
        assert.equal(item.unlockLabel, undefined, '兵营面板不再绑定 unlockLabel');
        const plate = childrenNamed(passiveTag, 'Plate')[0];
        assert.ok(plate, 'PassiveTag 缺少 Plate 底框');
        const plateSprite = (plate!._components ?? [])
            .map((ref) => objects[ref.__id__])
            .find((comp) => comp.__type__ === 'cc.Sprite');
        assert.equal(
            (plateSprite?._spriteFrame as { __uuid__: string } | undefined)?.__uuid__,
            PLATE_FRAME_UUID,
            '底框必须用卡牌详情同一张蓝药丸（打包进战斗包的那份）',
        );
        const passiveLabelNode = childrenNamed(passiveTag, 'Passive')[0];
        assert.ok(passiveLabelNode, 'PassiveTag 缺少「被动」文案');
        const passiveLabel = (passiveLabelNode!._components ?? [])
            .map((ref) => objects[ref.__id__])
            .find((comp) => comp.__type__ === 'cc.Label');
        assert.equal(passiveLabel?._string, '被动');
        // 蓝底上的字必须白（卡牌详情 `SkillKind` 同款）；原来的青色压在蓝底上几乎看不见。
        assert.deepEqual(passiveLabel?._color, { __type__: 'cc.Color', r: 255, g: 255, b: 255, a: 255 });
        const skill = nodeOf(item);
        const buttons = (skill._components ?? []).map((ref) => objects[ref.__id__]).filter((comp) => comp.__type__ === 'cc.Button');
        assert.equal(buttons.length, 1, `${skill._name} 必须且只能挂一个 cc.Button`);
    }
});

test('面板尺寸与设计稿一致，技能行与气泡不互相压住', () => {
    const root = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'ZCBarracksInfo');
    assert.ok(root, '缺少面板根节点');
    const rootUi = uiOf(root!);
    assert.equal(rootUi._contentSize?.width, 664);
    assert.equal(rootUi._contentSize?.height, 256);

    const skills = (root!._children ?? []).map((ref) => objects[ref.__id__]).find((child) => child?._name === 'Skills');
    assert.ok(skills, '缺少 Skills 行');
    const skillCells = (skills!._children ?? []).map((ref) => objects[ref.__id__]);
    assert.equal(skillCells.length, 4);
    for (const cell of skillCells) {
        const name = childrenNamed(cell, 'Name')[0];
        assert.ok(name, `${cell._name} 缺少 Name 节点`);
        assert.equal(name!._active, false, '设计稿技能格只有图标，技能名不能叠在格子里');
        const lock = childrenNamed(cell, 'Lock')[0];
        assert.ok(lock, `${cell._name} 缺少 Lock 节点`);
        assert.equal(lock!._lpos?.x, 0, '锁定图标必须压在六边形横向中心');
        assert.equal(lock!._lpos?.y, 0, '锁定图标必须压在六边形纵向中心');
        // 「N 级解锁」已从兵营面板撤掉（2026-12-08）：解锁等级只在卡牌详情里说。
        assert.equal(childrenNamed(cell, 'Unlock').length, 0, `${cell._name} 不该再有「N 级解锁」节点`);
        // 「被动」药丸标签压在六边形下沿内侧，底框与文案同层（底框 52×25、文案 44×20）。
        const passiveTag = childrenNamed(cell, 'PassiveTag')[0];
        assert.ok(passiveTag, `${cell._name} 缺少 PassiveTag`);
        assert.equal(uiOf(passiveTag!)._contentSize?.width, 52);
        assert.equal(uiOf(passiveTag!)._contentSize?.height, 25);
        const tagY = passiveTag!._lpos?.y ?? 0;
        assert.ok(tagY < 0 && tagY >= -(uiOf(cell)._contentSize?.height ?? 0) / 2,
            `${cell._name} 的被动标签跑出六边形（y=${tagY}）`);
        assert.deepEqual(
            (passiveTag!._children ?? []).map((ref) => objects[ref.__id__]._name),
            ['Plate', 'Passive'],
            '底框必须排在文案之前（否则盖住字）',
        );
    }

    const tip = (root!._children ?? []).map((ref) => objects[ref.__id__]).find((child) => child?._name === 'Tip');
    assert.ok(tip, '缺少 Tip 气泡');
    const tipY = tip!._lpos?.y ?? 0;
    const skillBottom = (skillCells[0]._lpos?.y ?? 0) - (uiOf(skillCells[0])._contentSize?.height ?? 0) / 2;
    assert.ok(tipY <= -160, `气泡 y=${tipY} 仍在技能行里（技能底 ${skillBottom}）`);

    // 六行的图标、文案、数值与绿色增量各占自己的区域。
    const stats = (root!._children ?? []).map((ref) => objects[ref.__id__]).find((child) => child?._name === 'Stats');
    assert.ok(stats, '缺少 Stats 容器');
    const rows = (stats!._children ?? []).map((ref) => objects[ref.__id__]);
    assert.equal(rows.length, 6);
    const statTitles = ['兵种血量', '兵种攻击', '攻击间隔', '产兵间隔', '兵种射程', '兵种移速'];
    const statIcons = ['icon_bzxl', 'icon_gjl', 'icon_scsj', 'icon_scsj', 'icon_gjfw', 'icon_ydsd'];
    const statFrames = statIcons.map(name => {
        const meta = JSON.parse(readFileSync(`assets/resources/image/common/${name}.png.meta`, 'utf8'));
        return meta.subMetas.f9941.uuid;
    });
    for (const [index, row] of rows.entries()) {
        const icon = childrenNamed(row, 'Icon')[0];
        const label = childrenNamed(row, 'Label')[0];
        const value = childrenNamed(row, 'Value')[0];
        const gain = childrenNamed(row, 'Gain')[0];
        assert.ok(icon && label && value && gain, `${row._name} 行结构不完整`);
        const titleLabel = label._components?.map(ref => objects[ref.__id__]).find(comp => comp.__type__ === 'cc.Label');
        assert.equal(titleLabel?._string, statTitles[index]);
        assert.equal(nodeOf(targetList(viewComponent(), 'statValues')[index]), value);
        assert.equal(icon._active, true, `${row._name} 的属性图标必须显示`);
        const iconSprite = icon._components?.map(ref => objects[ref.__id__]).find(comp => comp.__type__ === 'cc.Sprite');
        assert.equal((iconSprite?._spriteFrame as { __uuid__: string } | undefined)?.__uuid__, statFrames[index]);
        assert.equal(iconSprite?._isTrimmedMode, false);
        const iconRight = (icon!._lpos?.x ?? 0) + (uiOf(icon!)._contentSize?.width ?? 0) / 2;
        const labelLeft = (label!._lpos?.x ?? 0) - (uiOf(label!)._contentSize?.width ?? 0) / 2;
        const valueRight = (value!._lpos?.x ?? 0) + (uiOf(value!)._contentSize?.width ?? 0) / 2;
        const gainLeft = (gain!._lpos?.x ?? 0) - (uiOf(gain!)._contentSize?.width ?? 0) / 2;
        assert.ok(labelLeft > iconRight, `${row._name} 的文案压住了属性图标`);
        assert.ok(gainLeft >= valueRight, `${row._name} 的绿色增量与数值重叠`);
        // 战斗 HUD 只读当前值：Gain 在资产里就收起，且不残留「+160」占位文字（tools/ui/hide_barracks_gain.py）。
        assert.equal(gain._active, false, `${row._name} 的绿色增量必须收起`);
        const gainLabel = (gain._components ?? [])
            .map((ref) => objects[ref.__id__])
            .find((item) => item.__type__ === 'cc.Label');
        assert.equal(gainLabel?._string, '', `${row._name} 的增益标签不能残留占位文字`);
        // 五位数以上的血量（满级 14491 / 服务端倍率放大后 7 位）不能折行：42px 宽 + CLAMP + wrap
        // 会把 "5915044" 拆成 "5915"/"044" 两行（2026-11-26 线上截图），这里锁住不换行的配置。
        const valueLabel = (value!._components ?? [])
            .map((ref) => objects[ref.__id__])
            .find((item) => item.__type__ === 'cc.Label');
        assert.ok(valueLabel, `${row._name} 的 Value 缺少 Label`);
        assert.equal(valueLabel!._enableWrapText, false, `${row._name} 的数值不能换行`);
        assert.notEqual(valueLabel!._overflow, 1, `${row._name} 的数值不能用 CLAMP（超宽会被截断）`);
    }
});

test('技能气泡与卡牌详情同一套富文本：名字橙色、描述数字上蓝', () => {
    const root = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'ZCBarracksInfo');
    const tip = (root!._children ?? []).map((ref) => objects[ref.__id__]).find((child) => child?._name === 'Tip');
    assert.ok(tip, '缺少 Tip 气泡');

    // 名字：单色 Label，橙色 #FFA53C（原来是绿色 63,174,74）。
    const title = childrenNamed(tip!, 'Title')[0];
    const titleLabel = (title!._components ?? [])
        .map((ref) => objects[ref.__id__])
        .find((item) => item.__type__ === 'cc.Label');
    assert.deepEqual(
        titleLabel?._color,
        { __type__: 'cc.Color', r: 255, g: 165, b: 60, a: 255 },
        '技能名必须是橙色',
    );
    assert.equal(titleLabel?._isBold, true, '名字仍是粗体');

    // 描述：RichText，字号 / 行高与换之前的 Label 一致，正文颜色仍白（彩色只由标记给数字）。
    const desc = childrenNamed(tip!, 'Desc')[0];
    assert.ok(desc, '缺少 Desc 节点');
    const rich = (desc!._components ?? [])
        .map((ref) => objects[ref.__id__])
        .find((item) => item.__type__ === 'cc.RichText');
    assert.ok(rich, 'Desc 必须挂 RichText');
    assert.equal(rich!._fontSize, 14);
    assert.equal(rich!._lineHeight, 20);
    assert.deepEqual(rich!._fontColor, { __type__: 'cc.Color', r: 255, g: 255, b: 255, a: 255 });
    // `maxWidth` 必须在资产里就是节点宽：RichText 只在赋串那一刻按它换行，赋完再改不重排。
    assert.equal(
        rich!._maxWidth,
        uiOf(desc!)._contentSize?.width,
        'maxWidth 必须等于 Desc 节点宽，否则整段不换行、冲出气泡',
    );
    // 顶锚点 + 顶边钉住：气泡底图定高，文本长了只能往下长；用中心锚点会让整块随行数上下飘。
    assert.deepEqual(uiOf(desc!)._anchorPoint, { __type__: 'cc.Vec2', x: 0.5, y: 1 });
    assert.equal(desc!._lpos?.y, 16, 'Desc 顶边必须停在气泡内 16px（锚点改顶后 y 表示顶边而不是中心）');
});

test('面板根与外溢 Tip 气泡均在 Prefab 挂好 BlockInputEvents，代码不动态补挂', () => {
    const root = objects.find((object) => object.__type__ === 'cc.Node' && object._name === 'ZCBarracksInfo');
    assert.ok(root, '缺少面板根节点');
    const tip = (root!._children ?? []).map((ref) => objects[ref.__id__]).find((child) => child?._name === 'Tip');
    assert.ok(tip, '缺少 Tip 气泡');
    for (const node of [root!, tip!]) {
        const blockers = (node._components ?? [])
            .map((ref) => objects[ref.__id__])
            .filter((item) => item?.__type__ === 'cc.BlockInputEvents');
        assert.equal(blockers.length, 1, `${node._name} 必须在 prefab 挂且只挂一个 cc.BlockInputEvents`);
        assert.equal(blockers[0]._enabled, true, `${node._name} 的 BlockInputEvents 必须启用`);
    }
    const viewSource = readFileSync('assets/script/app/zcds/view/ZCBarracksInfoView.ts', 'utf8');
    const gameSource = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    assert.doesNotMatch(viewSource, /addComponent\(\s*BlockInputEvents\s*\)/);
    assert.doesNotMatch(gameSource, /addComponent\(\s*BlockInputEvents\s*\)/);
});

test('技能格由 ZCBarracksSkillItemView 独立渲染，onLoad 绑定 CLICK 后显隐不丢监听', () => {
    const { load, FakeNode, cc } = loadViews();
    const { ZCBarracksSkillItemView } = load('./ZCBarracksSkillItemView');
    const { ZCBarracksInfoView } = load('./ZCBarracksInfoView');

    const root = new FakeNode('ZCBarracksInfo');
    const view = new ZCBarracksInfoView();
    view.node = root;
    view.portraitSprite = { spriteFrame: null };
    view.nameLabel = { string: '' };
    view.statValues = Array.from({ length: 6 }, () => ({ string: '' }));
    view.statGains = Array.from({ length: 6 }, () => ({ string: '', node: new FakeNode() }));
    view.tipNode = new FakeNode('Tip');
    view.tipTitle = { string: '' };
    //  描述是 RichText：`maxWidth` 由视图按节点宽写（桩的 getComponent 回 `node.size`）。
    //  桩的节点尺寸就是 prefab 上的 Desc（185×72）：`maxWidth` 与字号预算都按它算。
    const descNode = new FakeNode('Desc');
    descNode.size = { width: 185, height: 72 };
    view.tipDesc = { string: '', maxWidth: 0, fontSize: 0, lineHeight: 0, node: descNode };

    const clickListeners: Array<Array<() => void>> = [];
    view.skillItems = Array.from({ length: 4 }, (_, index) => {
        const listeners: Array<() => void> = [];
        clickListeners.push(listeners);
        const itemNode = new FakeNode(`Skill${index}`);
        itemNode.on = (type: string, cb: (button?: { node: unknown }) => void, target?: unknown) => {
            if (type === cc.Button.EventType.CLICK) listeners.push(() => cb.call(target, { node: itemNode }));
        };
        const item = new ZCBarracksSkillItemView();
        item.node = itemNode;
        item.goldSprite = { enabled: false };
        item.emptyNode = new FakeNode('Empty');
        item.nameLabel = { node: new FakeNode('Name') };
        item.lockNode = new FakeNode('Lock');
        item.passiveNode = new FakeNode('Passive');
        return item;
    });

    view.onLoad();
    const stats = [
        { value: '40', gain: '+2' },
        { value: '12', gain: '' },
        { value: '2', gain: '' },
        { value: '10', gain: '' },
        { value: '260', gain: '' },
        { value: '28', gain: '' },
    ];
    view.show({
        cardId: '68029',
        name: '金发老板',
        stats,
        skills: [
            { name: '菌甲厚化', description: '提升生命', passive: true, unlocked: true, unlockLevel: 1, empty: false },
            { name: '狂暴冲击', description: '待解锁', passive: false, unlocked: false, unlockLevel: 3, empty: false },
            { name: '', description: '', passive: false, unlocked: false, unlockLevel: 0, empty: true },
        ],
    }, null);

    assert.deepEqual(view.statValues.map((label: { string: string }) => label.string), stats.map(row => row.value));
    //  战斗 HUD 不展示升级增量：六个 Gain 标签整体收起、文字清空。
    for (const gain of view.statGains) {
        assert.equal(gain.node.active, false, '战斗面板不显示 +N');
        assert.equal(gain.string, '');
    }
    assert.equal(view.skillItems[0].goldSprite.enabled, true);
    assert.equal(view.skillItems[0].emptyNode.active, false);
    assert.equal(view.skillItems[0].nameLabel.node.active, false);
    assert.equal(view.skillItems[0].lockNode.active, false);
    assert.equal(view.skillItems[0].passiveNode.active, true);

    assert.equal(view.skillItems[1].goldSprite.enabled, false);
    assert.equal(view.skillItems[1].emptyNode.active, true);
    assert.equal(view.skillItems[1].lockNode.active, true);
    // 未解锁只给「压暗 + 锁」：被动标签连底框一起收起，「N 级解锁」不再出现在战斗面板。
    assert.equal(view.skillItems[1].passiveNode.active, false);

    assert.equal(view.skillItems[2].goldSprite.enabled, false);
    assert.equal(view.skillItems[2].lockNode.active, false);
    assert.equal(view.skillItems[2].passiveNode.active, false, '空技能格不显示被动标签');
    assert.equal(view.skillItems[3].emptyNode.active, true);

    assert.equal(clickListeners[0].length, 1);
    clickListeners[0][0]();
    assert.equal(view.tipNode.active, true);
    assert.equal(view.tipTitle.string, '菌甲厚化');
    //  与卡牌详情同一个 `formatSkillDescMarkup`：没数字的描述整段包 `<b>`（原来靠 Label 的 `_isBold`），不插颜色标签。
    assert.equal(view.tipDesc.string, '<b>提升生命</b>');
    assert.equal(view.tipDesc.fontSize, 14, '短描述用设计稿字号');
    assert.equal(view.tipDesc.lineHeight, 20, '行高 = 字号 + 6');

    const secondData = {
        cardId: '68029',
        name: '金发老板',
        stats: [],
        skills: [
            { name: '菌甲厚化', description: '提升生命', passive: true, unlocked: true, unlockLevel: 1, empty: false },
            { name: '狂暴冲击', description: '待解锁', passive: false, unlocked: false, unlockLevel: 3, empty: false },
            { name: '', description: '', passive: false, unlocked: false, unlockLevel: 0, empty: true },
        ],
    };
    view.hide();
    assert.equal(view.tipNode.active, false);
    view.show(secondData, null);
    assert.equal(view.statValues[0].string, '');
    assert.equal(view.statGains[0].node.active, false);
    clickListeners[1][0]();
    assert.equal(view.tipTitle.string, '狂暴冲击');
    //  未解锁技能的气泡也只讲描述：解锁等级只留在卡牌详情里说（2026-12-08）。
    assert.equal(view.tipDesc.string, '<b>待解锁</b>');
    assert.doesNotMatch(view.tipDesc.string, /级解锁/);

    //  数字上蓝：`300%` 与 `2` 用同一个颜色（口径「涉及数字部分用蓝色」，不像卡牌详情那样把增益百分比另上一色）。
    view.show({
        cardId: '68029',
        name: '金发老板',
        stats: [],
        skills: [
            { name: '天外飞石', description: '对目标区域砸下一颗陨石，造成300%伤害并眩晕2秒', passive: false, unlocked: false, unlockLevel: 7, empty: false },
        ],
    }, null);
    clickListeners[0][0]();
    assert.equal(view.tipTitle.string, '天外飞石');
    assert.equal(
        view.tipDesc.string,
        '<b>对目标区域砸下一颗陨石，造成<color=#5FB0FF>300%</color>伤害并眩晕<color=#5FB0FF>2</color>秒</b>',
        '数字（含百分比）逐个套蓝色标签，正文其余部分原样',
    );
    //  `maxWidth` 由视图按 Desc 节点宽写进去，RichText 才能换行。
    assert.ok(view.tipDesc.maxWidth > 0, 'maxWidth 必须由视图按节点宽写进去');

    //  超长描述（`一人成军` 147 字）：RichText 没有 SHRINK，不缩字号就会溢出定高的气泡底图。
    view.show({
        cardId: '68029',
        name: '金发老板',
        stats: [],
        skills: [{
            name: '一人成军',
            description: '累计普攻 8 次后在本体位置召唤 6 只分裂菇分身：每只继承本体 80% 攻击力与 80% 生命值，'
                + '移动速度、攻击速度、攻击范围与本体一致；分身自己寻找敌人攻击，不计入单位上限，只有血量归零才消失'
                + '（本体阵亡也不会散）；场上最多同时存在 12 只技能召唤的分裂菇，再召会超过上限时本次不释放该技能',
            passive: false, unlocked: true, unlockLevel: 0, empty: false,
        }],
    }, null);
    clickListeners[0][0]();
    assert.ok(view.tipDesc.fontSize < 14, `长描述必须缩字号，实得 ${view.tipDesc.fontSize}`);
    assert.ok(view.tipDesc.fontSize >= 6, '字号有下限，不要算出 0');
    assert.equal(view.tipDesc.lineHeight, view.tipDesc.fontSize + 6);
});

test('气泡字号自适应：短描述保持 14px，147 字长描述降到 6~8px', () => {
    const { load } = loadViews();
    const { fitZCBarracksTipFontSize, ZC_BARRACKS_TIP_DESC_WIDTH, ZC_BARRACKS_TIP_DESC_HEIGHT } = load('./ZCBarracksInfoView');

    //  预算常量必须与 prefab 的 Desc 尺寸同源（改 prefab 就得改这里，否则长度估算全偏）。
    assert.equal(ZC_BARRACKS_TIP_DESC_WIDTH, 185);
    assert.equal(ZC_BARRACKS_TIP_DESC_HEIGHT, 72);

    assert.equal(fitZCBarracksTipFontSize('提升生命'), 14, '两个字当然放得下');
    assert.equal(fitZCBarracksTipFontSize('对目标区域砸下一颗陨石，造成300%伤害并眩晕2秒'), 14, '常见描述仍是设计稿字号');
    assert.equal(fitZCBarracksTipFontSize(''), 14);

    const long = '累计普攻 8 次后在本体位置召唤 6 只分裂菇分身：每只继承本体 80% 攻击力与 80% 生命值，'
        + '移动速度、攻击速度、攻击范围与本体一致；分身自己寻找敌人攻击，不计入单位上限，只有血量归零才消失'
        + '（本体阵亡也不会散）；场上最多同时存在 12 只技能召唤的分裂菇，再召会超过上限时本次不释放该技能';
    const fitted = fitZCBarracksTipFontSize(long);
    assert.ok(fitted < 14 && fitted >= 6, `147 字要缩到下限区间，实得 ${fitted}`);
    //  预算非法（0 / NaN）时不缩 —— 宁可按设计值画，也不要算出 0 号字。
    assert.equal(fitZCBarracksTipFontSize(long, 0, 0), 14);
    assert.equal(fitZCBarracksTipFontSize(long, Number.NaN, 72), 14);
});
