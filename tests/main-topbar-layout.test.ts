import { applyInstanceOverrides } from './helpers/prefab-overrides';
/**
 * 主界面顶栏（`ui/main/ArenaRoot.prefab` 的 `TopHud`）的三个几何不变量。
 *
 * 2026-10-19 用户拿美术图对照后提了三条（原话）：
 *  1. 「战力图标被战力数字条遮挡」；
 *  2. 「战力数字大小和背景条没有按美术图的大小匹配」；
 *  3. 「银币资源栏和体力资源栏没有按美术图的做右对齐」。
 *
 * 这三条都属于「不报错、只是看着不对」的问题，所以用**几何关系**钉死，而不是钉像素值
 * （美术微调位置时不会因为挪了 2px 就红）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

const PREFAB_PATH = assetPath('ui/main/ArenaRoot.prefab');

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

interface Rect {
    readonly left: number;
    readonly right: number;
    readonly width: number;
}

const loadPrefab = (): Raw[] => JSON.parse(readFileSync(PREFAB_PATH, 'utf8')) as Raw[];

function findNode(objects: Raw[], name: string): Raw {
    const node = objects.find((item) => item.__type__ === 'cc.Node' && item._name === name);
    assert.ok(node, `prefab 里找不到节点 ${name}`);
    return node as Raw;
}

function componentOf(objects: Raw[], node: Raw, type: string): Raw | null {
    for (const ref of node._components ?? []) {
        const component = objects[ref.__id__];
        if (component.__type__ === type) return component;
    }
    return null;
}

/** 节点在父节点坐标系里的横向占位（anchor 以左为 0、中心 0.5 折算，含 `_lscale.x` 缩放）。 */
function horizontalRect(objects: Raw[], name: string): Rect {
    const node = findNode(objects, name);
    const transform = componentOf(objects, node, 'cc.UITransform');
    assert.ok(transform, `${name} 没有 UITransform`);
    const scaleX = Math.abs((node._lscale?.x as number | undefined) ?? 1);
    const width = (transform._contentSize.width as number) * scaleX;
    const anchorX = transform._anchorPoint.x as number;
    const left = (node._lpos.x as number) - width * anchorX;
    return { left, right: left + width, width };
}

test('顶栏好友和邮件分别绑定自己图标右上角的通用红点', () => {
    const objects = loadPrefab();
    const top = findNode(objects, 'TopHud');
    const entries = top._components
        .map((ref: { __id__: number }) => objects[ref.__id__])
        .find((component: Raw) => component.friendButton && component.mailButton);
    assert.ok(entries);
    for (const key of ['friend', 'mail']) {
        const button = objects[entries[key + 'Button'].__id__];
        const dot = objects[entries[key + 'RedDot'].__id__];
        const node = objects[dot.node.__id__];
        assert.equal(node._parent.__id__, button.node.__id__);
        assert.equal(node._active, false);
        assert.ok(node._lpos.x > 0 && node._lpos.y > 0);
        assert.equal(componentOf(objects, node, dot.__type__), dot);
        assert.equal(objects[dot.spine.__id__].__type__, 'sp.Skeleton');
        assert.equal(objects[dot.icon.__id__].__type__, 'cc.Sprite');
        assert.equal(objects[dot.titleLabel.__id__].__type__, 'cc.Label');
    }
});

test('战力图标必须画在战力底条**之上**（不许被底条盖住）', () => {
    const objects = loadPrefab();
    const top = findNode(objects, 'TopHud');
    const order: string[] = (top._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name);
    const indexOf = (name: string): number => {
        const index = order.indexOf(name);
        assert.ok(index >= 0, `TopHud 下找不到 ${name}`);
        return index;
    };
    // 🔴 Cocos 里**后绘者在上**：底条要排在图标前面。
    assert.ok(indexOf('PowerBg') < indexOf('PowerIcon'),
        'PowerBg 必须排在 PowerIcon 之前（顺序反了就是「图标被底条遮挡」）');
    assert.ok(indexOf('PowerIcon') < indexOf('PowerLabel'),
        '数字要压在图标之上（美术图里数字盖住拳头的右半边）');
});

test('战力数字与图标不重叠，且底条刚好包住「拳头 + 数字」', () => {
    const objects = loadPrefab();
    const icon = horizontalRect(objects, 'PowerIcon');
    const label = horizontalRect(objects, 'PowerLabel');
    const bg = horizontalRect(objects, 'PowerBg');
    const avatar = horizontalRect(objects, 'AvatarFrame');

    // 底条实际占位要按缩放折算：`_lscale.x` 放大会让底条越过内容框压到头像上。
    assert.ok(bg.left >= avatar.right,
        `底条左缘(${bg.left}) 不许压到头像右缘(${avatar.right})`);
    assert.ok(label.left >= icon.right - 0.5,
        `数字左缘(${label.left}) 必须落在图标右缘(${icon.right}) 之后，否则会压住拳头`);
    assert.ok(bg.left <= icon.left + 0.5, `底条左缘(${bg.left}) 要包住图标左缘(${icon.left})`);

    const labelComponent = componentOf(objects, findNode(objects, 'PowerLabel'), 'cc.Label');
    assert.ok(labelComponent, 'PowerLabel 上没有 cc.Label');
    // 文本宽按「字符数 × 字号 × 0.6」估算（数字/大写/点号的保守上界，够用来判「底条包不包得住」）。
    //
    // 🔴 估算用的是**真实战力的最长形态**，不是 prefab 上那个占位字符串：
    //    2026-11-23 起占位改成中性的「—」（切页不再闪假数字 `15.98K`），
    //    再拿它量宽就只剩 1 个字，这条「底条刚好包住」的守卫会假红。
    //    `formatPowerText` 的最长输出是 6 字（`99.99K` / `12.34M`）。
    const text = '15.98K';
    const fontSize = labelComponent!._fontSize as number;
    const textWidth = text.length * fontSize * 0.6;
    assert.ok(bg.right >= label.left + textWidth,
        `底条右缘(${bg.right}) 要包住数字（起点 ${label.left} + 估算宽 ${textWidth.toFixed(1)}）`);
    // 「背景条没有按美术图匹配」的另一半：底条不许比内容宽出一大截（右侧留白 ≤ 16）。
    const contentRight = label.left + textWidth;
    assert.ok(bg.right - contentRight <= 16,
        `底条右缘(${bg.right}) 相对数字右缘(${contentRight.toFixed(1)}) 的留白不应超过 16 —— 太宽就是「空一截」`);
    assert.equal(labelComponent!._overflow, 0, '战力数字要用 NONE（按文本自然宽排版），不许 SHRINK');
    assert.equal(labelComponent!._horizontalAlign, 0, '战力数字要左对齐（跟在拳头后面）');
    assert.ok(fontSize >= 22,
        `战力数字字号不小于 22（美术图里与昵称同级），实际 ${fontSize}`);
});

test("银币与体力使用嵌套资源栏，背景不重叠且顺序稳定", () => {
    const host=loadPrefab();
    const source=JSON.parse(readFileSync(assetPath('ui/common/ResBar.prefab'),'utf8'));
    const uuid=JSON.parse(readFileSync(assetPath('ui/common/ResBar.prefab.meta'),'utf8')).uuid;
    const info=host.find(o=>o.__type__==='cc.PrefabInfo' && o.asset?.__uuid__===uuid)!; assert.ok(info);
    const objects=applyInstanceOverrides(source,host,host[info.instance.__id__]);
    const roots=objects.filter(o=>o.__type__==='cc.Node' && /^Res\d$/.test(o._name) && o._active);
    assert.equal(roots.length,2);
    const backgrounds=roots.map(o=>objects[o._children.find((r:any)=>objects[r.__id__]._name==='Bg').__id__]);
    const bounds=backgrounds.map(o=>({left:o._lpos.x+objects[o._parent.__id__]._lpos.x-59.5,right:o._lpos.x+objects[o._parent.__id__]._lpos.x+59.5}));
    assert.ok(bounds[0].right<=bounds[1].left,'银币和体力背景不可互相覆盖');
    assert.equal(objects.find(o=>o.resKeys!==undefined).resKeys,'gold,end');
});

/**
 * 两处「按美术图做文字样式」的判据（2026-10-19 用户口径）：
 *  1. 【快速寻敌】按钮文案要白字 + 加粗 + 深色描边 + 更大字号；
 *  2. 左侧征收图标的倒计时要是**黄色加粗 + 描边**，字号与美术对得上（且不许被压成一条）。
 */
test('快速寻敌：白字 + 加粗 + 描边 + 字号放大', () => {
    const objects = loadPrefab();
    const button = findNode(objects, 'BeginGame');
    // 底图换成了美术自带循环光效的 spine（2026-12-09 第 167 批）：旧的橙金放射 PNG 只留下空组件，
    // `cc.Button` 的 `_normalSprite` 与反序列化都还指着它，所以组件不能删，但**不许再画**。
    const buttonSprite = componentOf(objects, button, 'cc.Sprite');
    assert.ok(buttonSprite, 'BeginGame 上应保留 cc.Sprite（Button 的序列化依赖）');
    assert.equal(buttonSprite!._enabled, false, '旧橙金底图要关掉，否则会和 spine 按钮叠成两层');
    const skelNode = findNode(objects, 'QuickFindSkeleton');
    const beginChildren: string[] = (button._children ?? []).map(
        (ref: { __id__: number }) => String(objects[ref.__id__]._name),
    );
    assert.equal(beginChildren[0], 'QuickFindSkeleton',
        `骨架要排第一（先画、被文字压住），实测 [${beginChildren.join(', ')}]`);
    assert.equal(beginChildren[1], 'LoginLab', '「快速寻敌」四个字仍要画在骨架之上');
    const skeleton = componentOf(objects, skelNode, 'sp.Skeleton');
    assert.ok(skeleton, 'QuickFindSkeleton 上没有 sp.Skeleton');
    const skelMeta = JSON.parse(
        readFileSync(assetPath('skel/ChongDXF_AnNiu/ChongDXF_AnNiu.skel.meta'), 'utf8'),
    ) as { uuid: string; userData?: { atlasUuid?: string } };
    assert.ok(skelMeta.userData?.atlasUuid, '骨架 meta 要绑图集（atlasUuid），否则运行时空动画');
    assert.equal(skeleton!._skeletonData?.__uuid__, skelMeta.uuid,
        '快速寻敌按钮要引用新导入的 ChongDXF_AnNiu 骨架');
    assert.equal(skeleton!.defaultAnimation, 'ChongDXF_Kong_AnNiu_Loop', '骨架里唯一的动画是这条循环');
    const atlasText = readFileSync(assetPath('skel/ChongDXF_AnNiu/ChongDXF_AnNiu.atlas'), 'utf8');
    assert.match(atlasText, /^ChongDXF_AnNiu\.png$/m, '图集页名必须与同目录贴图同名，否则运行期找不到纹理');
    assert.match(atlasText, /^An_Niu_10YuanB$/m, '按钮本体区域是 An_Niu_10YuanB（骨架里唯一的底图附件）');
    assert.equal(skeleton!.loop, true, '按钮是常驻待机动效，必须循环播放');
    const buttonTransform = componentOf(objects, button, 'cc.UITransform');
    assert.ok(buttonTransform, 'BeginGame 没有 UITransform');
    assert.ok(buttonTransform!._contentSize.width >= 260 && buttonTransform!._contentSize.width <= 290,
        `按钮宽度应贴近蓝湖稿，实际 ${buttonTransform!._contentSize.width}`);
    assert.ok(buttonTransform!._contentSize.height >= 100 && buttonTransform!._contentSize.height <= 125,
        `按钮高度应贴近蓝湖稿，实际 ${buttonTransform!._contentSize.height}`);
    assert.equal(button._lpos.x, 0, '快速寻敌按钮应居中于地图 HUD');
    const label = componentOf(objects, findNode(objects, 'LoginLab'), 'cc.Label');
    assert.ok(label, 'LoginLab 上没有 cc.Label');
    const fill = label!._color as { r: number; g: number; b: number };
    assert.deepEqual([fill.r, fill.g, fill.b], [255, 255, 255], '按钮文案必须是纯白（美术图取色）');
    assert.equal(label!._isBold, true, '按钮文案要加粗');
    assert.equal(label!._enableOutline, true, '按钮文案要开描边');
    assert.ok((label!._outlineWidth as number) >= 2,
        `描边宽度至少 2，实际 ${label!._outlineWidth}`);
    const outline = label!._outlineColor as { r: number; g: number; b: number };
    // 描边要比填充暗得多（深棕），否则等于没描。
    assert.ok(outline.r + outline.g + outline.b < 300,
        `描边色应是深色，实际 rgb(${outline.r},${outline.g},${outline.b})`);
    assert.ok((label!._fontSize as number) >= 38,
        `字号要贴近美术（≥38），实际 ${label!._fontSize}`);
});

test('征收倒计时：黄色 + 加粗 + 描边，且节点宽度放得下 8 个字', () => {
    const objects = loadPrefab();
    const label = componentOf(objects, findNode(objects, 'HangTime'), 'cc.Label');
    assert.ok(label, 'HangTime 上没有 cc.Label');
    const fill = label!._color as { r: number; g: number; b: number };
    // 美术取色 ≈ (234,195,37) 的黄金色：红高、绿中、蓝很低。
    assert.ok(fill.r >= 210 && fill.g >= 170 && fill.b <= 80,
        `倒计时要走黄色，实际 rgb(${fill.r},${fill.g},${fill.b})`);
    assert.equal(label!._isBold, true, '倒计时要加粗');
    assert.equal(label!._enableOutline, true, '倒计时要开描边');
    assert.ok((label!._fontSize as number) >= 20,
        `倒计时字号至少 20，实际 ${label!._fontSize}`);
    // 8 个字符（00:00:01）要放得下：窄节点 + SHRINK 会把字压成一条，这里按几何兜住。
    const rect = horizontalRect(objects, 'HangTime');
    const textWidth = 8 * (label!._fontSize as number) * 0.5;
    assert.ok(rect.width >= textWidth,
        `倒计时节点宽 ${rect.width} 放不下 8 个字（估算 ${textWidth}）`);
});

test('顶栏右上入口排包含招募神灯图标，五入口互不重叠并绑定独立按钮', () => {
    const objects = loadPrefab();
    const top = findNode(objects, 'TopHud');
    const childNames = (top._children ?? []).map((ref: { __id__: number }) => objects[ref.__id__]._name as string);
    for (const name of ['Friend', 'Mail', 'Rank', 'Invite', 'Recruit', 'FriendLabel', 'MailLabel', 'RankLabel', 'InviteLabel', 'RecruitLabel']) {
        assert.ok(childNames.includes(name), `TopHud 缺少 ${name}`);
    }
    const iconNames = ['Friend', 'Mail', 'Rank', 'Invite', 'Recruit'];
    const iconRects = iconNames.map((name) => horizontalRect(objects, name));
    const bar = horizontalRect(objects, 'EntryBar');
    const arrow = horizontalRect(objects, 'Arrow');
    for (let index = 0; index < iconRects.length; index += 1) {
        const rect = iconRects[index];
        assert.ok(rect.left >= bar.left - 2, `${iconNames[index]} 超出 EntryBar 左侧`);
        assert.ok(rect.right <= arrow.left + 1, `${iconNames[index]} 压到 Arrow`);
        if (index > 0) assert.ok(rect.left >= iconRects[index - 1].right, `${iconNames[index]} 与左侧图标重叠`);
    }
    const labelRects = iconNames.map((name) => horizontalRect(objects, name + 'Label'));
    for (let index = 1; index < labelRects.length; index += 1) {
        assert.ok(labelRects[index].left >= labelRects[index - 1].right - 0.5, `第 ${index + 1} 个入口文字与左侧文字重叠`);
    }
    const recruit = findNode(objects, 'Recruit');
    const button = componentOf(objects, recruit, 'cc.Button');
    const sprite = componentOf(objects, recruit, 'cc.Sprite');
    assert.ok(button && sprite, 'Recruit 需要 cc.Button 与 cc.Sprite');
    const meta = JSON.parse(readFileSync(assetPath('image/main/hud/hud_entry_recruit.png.meta'), 'utf8'));
    assert.equal(sprite!._spriteFrame.__uuid__, `${meta.uuid}@f9941`, 'Recruit 使用神灯图标');
    const entries = top._components
        .map((ref: { __id__: number }) => objects[ref.__id__])
        .find((component: Raw) => component.friendButton && component.mailButton);
    const recruitButton = componentOf(objects, recruit, 'cc.Button');
    assert.ok(entries && entries.recruitButton.__id__ === objects.indexOf(recruitButton!));
    const recruitLabelNode = findNode(objects, 'RecruitLabel');
    const recruitLabel = recruitLabelNode._components
        .map((ref: { __id__: number }) => objects[ref.__id__])
        .find((component: Raw) => component.__type__ === 'cc.Label');
    assert.equal(recruitLabel._string, '招募');
    const toggle = top._components
        .map((ref: { __id__: number }) => objects[ref.__id__])
        .find((component: Raw) => component.inviteLabel && component.rankLabel);
    assert.ok(toggle && toggle.recruit && toggle.recruitLabel, 'MainTopHudToggle 需要绑定 Recruit / RecruitLabel');
    assert.equal(toggle.recruit.__id__, objects.indexOf(recruit));
    assert.equal(toggle.recruitLabel.__id__, objects.indexOf(recruitLabelNode));
});
