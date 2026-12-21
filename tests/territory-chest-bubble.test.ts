import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
    TERRITORY_CHEST_BUBBLE_FRAME_PATH,
    TERRITORY_CHEST_BUBBLE_HEIGHT,
    TERRITORY_CHEST_BUBBLE_WIDTH,
} from '../assets/script/app/territory/model/TerritoryChestBubble';
import { decodePngRgba, readPngAlphaBox } from './helpers/png-alpha';

/**
 * 固定宝箱的**提示气泡**（需求 2026-11-02，2026-11-27 拆子树）：
 *
 * > 「宝箱的气泡框使用新的美术资源 `frame_04`，图标内 icon 和数字的排版参考 screenshot-2 的美术图」
 *
 * 版式（根 77×87、icon 36 上抬 17、数字 24 号下移 17、深棕字 + 1px 深描边）已经**全部进
 * `TerritoryStation.prefab` 的 `ChestBubble` 子树**（与 `LevelBubble` 互斥）。
 * 所以这里的判据也换成「读 prefab 的实际值」—— 常量只剩资源事实（路径 + PNG 自然尺寸）：
 *
 *  ① **底图换了**：`frame_04` 是 77×87 的**竖向水滴**（章节那两颗是 94×45 横向胶囊），
 *    prefab 尺寸写错不会报错，只是气泡被拉扁 / 数字飘到尖外面；
 *  ② **内部排版**：参考图是「icon 在上、数字在下」，且底图是奶白 ⇒ 数字**不能再用白字**
 *    （白字等于没字）。以前那套「图标 + 数字并排」在 77 宽里根本放不下。
 *
 * 判据来源：prefab 的节点 / 组件字段 + PNG 逐行不透明区；只有「加载路径 / 互斥接线」看源码。
 */

/** 底图在 bundle 里的真实位置（`image/spawn-region/...` 是**运行时**路径，磁盘上在 battle bundle 下）。 */
const FRAME_PNG = 'assets/bundles/battle/image/spawn-region/frame_04.png';

/** 站点 prefab（宝箱气泡的版式真源）。 */
const STATION_PREFAB = 'assets/resources/ui/territory/TerritoryStation.prefab';

/** 站点视图 / 页面资源 / 地图视图的源码（接线守卫用）。 */
const stationViewSource = readFileSync('assets/script/app/territory/view/TerritoryStationView.ts', 'utf8');
const mapViewSource = readFileSync('assets/script/app/territory/view/TerritoryStationPresentation.ts', 'utf8');
const pageAssetsSource = readFileSync('assets/script/app/territory/application/TerritoryPageAssets.ts', 'utf8');

// ---------------------------------------------------------------------------
// prefab 读取小工具（只读 JSON，不起引擎）
// ---------------------------------------------------------------------------

type Raw = Record<string, any>;
const objects = JSON.parse(readFileSync(STATION_PREFAB, 'utf8')) as Raw[];

function nodeIndexOf(name: string): number {
    const at = objects.findIndex((o) => o?.__type__ === 'cc.Node' && o._name === name);
    assert.ok(at >= 0, `prefab 里找不到节点 ${name}`);
    return at;
}

function componentOf(nodeIndex: number, type: string): Raw {
    for (const ref of objects[nodeIndex]._components ?? []) {
        const comp = objects[ref.__id__];
        if (comp?.__type__ === type) return comp;
    }
    assert.fail(`${objects[nodeIndex]._name} 上没有 ${type}`);
}

function positionOf(nodeIndex: number): { x: number; y: number } {
    const pos = objects[nodeIndex]._lpos;
    return { x: pos.x, y: pos.y };
}

function sizeOf(nodeIndex: number): { width: number; height: number } {
    return componentOf(nodeIndex, 'cc.UITransform')._contentSize;
}

/** 相对亮度（0~255），用来判「深字 / 浅底」。 */
function luminance(r: number, g: number, b: number): number {
    return 0.299 * r + 0.587 * g + 0.114 * b;
}

/**
 * 取 PNG 每一行的**不透明区间**（像素列，闭区间）。
 *
 * `readPngAlphaBox` 只给整张图的包围盒 —— 而水滴是上宽下尖，
 * 「某个 y 上还有多宽可用」只能逐行量，这正是排版是否溢出的判据。
 */
function opaqueRowSpans(): { width: number; height: number; spans: Array<[number, number] | null> } {
    const { width, height, pixels } = decodePngRgba(FRAME_PNG);
    const spans: Array<[number, number] | null> = [];
    for (let row = 0; row < height; row += 1) {
        let left = -1;
        let right = -1;
        for (let col = 0; col < width; col += 1) {
            if (pixels[(row * width + col) * 4 + 3] <= 40) continue;
            if (left < 0) left = col;
            right = col;
        }
        spans.push(left < 0 ? null : [left, right]);
    }
    return { width, height, spans };
}

// ---------------------------------------------------------------------------
// ① 底图：必须就是美术给的那张，prefab 尺寸与 PNG 一致
// ---------------------------------------------------------------------------

test('★★★气泡底图就是美术给的 frame_04，且 prefab 尺寸与 PNG 实际尺寸一致', () => {
    assert.equal(TERRITORY_CHEST_BUBBLE_FRAME_PATH, 'image/spawn-region/frame_04/spriteFrame',
        '运行时路径必须是 frame_04（与章节气泡同在 spawn-region 目录，但**不是**同一张图）');
    const box = readPngAlphaBox(FRAME_PNG);
    assert.equal(TERRITORY_CHEST_BUBBLE_WIDTH, box.width, '常量宽与 PNG 画布宽不一致 ⇒ 用例的基准就错了');
    assert.equal(TERRITORY_CHEST_BUBBLE_HEIGHT, box.height, '常量高与 PNG 画布高不一致 ⇒ 用例的基准就错了');

    const bubble = nodeIndexOf('ChestBubble');
    const size = sizeOf(bubble);
    assert.equal(size.width, TERRITORY_CHEST_BUBBLE_WIDTH, 'prefab 的 ChestBubble 宽必须等于 PNG 画布宽（否则气泡被拉伸）');
    assert.equal(size.height, TERRITORY_CHEST_BUBBLE_HEIGHT, 'prefab 的 ChestBubble 高必须等于 PNG 画布高（否则水滴被压扁）');
    // 与章节气泡（94×45 横向胶囊）形状不同，这正是必须单独一棵子树的原因。
    assert.ok(size.height > size.width, '水滴是**竖向**的（高 > 宽）；若这条挂了，说明拿错了图');
    assert.equal(objects[bubble]._active, false, '默认收起：每帧由 render 决定两棵气泡谁显示');
});

// ---------------------------------------------------------------------------
// ② 版式：icon 与数字都要落在水滴的不透明区域里（读 prefab 实际值）
// ---------------------------------------------------------------------------

/** node 坐标（原点在正中、y 向上）→ PNG 行号（原点在左上）。 */
function rowOf(nodeY: number, height: number): number {
    return Math.round(height / 2 - nodeY);
}

test('★★★icon 与数字都完整落在水滴内（含最窄的尖端那几行）', () => {
    const { width, height, spans } = opaqueRowSpans();
    const size = sizeOf(nodeIndexOf('ChestBubble'));
    assert.equal(size.width, width);
    assert.equal(size.height, height);
    const half = width / 2;

    const icon = nodeIndexOf('ChestBubbleIcon');
    const iconSize = sizeOf(icon);
    const label = nodeIndexOf('ChestBubbleLabel');
    const labelComp = componentOf(label, 'cc.Label');

    /** 一个内容方框：中心 (0, centerY)，边长 size（数字按文本宽 × 字高）。 */
    const assertInside = (name: string, centerY: number, boxWidth: number, boxHeight: number): void => {
        const top = rowOf(centerY + boxHeight / 2, height);
        const bottom = rowOf(centerY - boxHeight / 2, height);
        for (let row = top; row <= bottom; row += 1) {
            const span = spans[row];
            assert.ok(span, `${name} 的第 ${row} 行落在气泡的透明区（已画到气泡外）`);
            const needLeft = Math.floor(half - boxWidth / 2);
            const needRight = Math.ceil(half + boxWidth / 2) - 1;
            assert.ok(span[0] <= needLeft && span[1] >= needRight,
                `${name} 在第 ${row} 行超出水滴轮廓：需要 ${needLeft}~${needRight}，实际只有 ${span[0]}~${span[1]}`);
        }
    };

    assertInside('icon', positionOf(icon).y, iconSize.width, iconSize.height);
    // 数字：按两位数的最坏情况估宽（Arial 粗体 ≈ 0.6em/位），高度取字号；
    // 描边会**向外**扩 `2×宽度`（2026-11-02 起宝箱数字带描边补字重）⇒ 包围盒要计进去，
    // 否则「加了描边就顶到尖端」这种回归测不出来。
    const textWidth = Math.max(1, 2) * labelComp._fontSize * 0.6 + 2 * labelComp._outlineWidth;
    assertInside('数字', positionOf(label).y, textWidth, labelComp._fontSize + 2 * labelComp._outlineWidth);
});

test('★★★icon 在上、数字在下，两者不重叠', () => {
    const icon = nodeIndexOf('ChestBubbleIcon');
    const label = nodeIndexOf('ChestBubbleLabel');
    const iconSize = sizeOf(icon);
    const labelComp = componentOf(label, 'cc.Label');
    const iconY = positionOf(icon).y;
    const textY = positionOf(label).y;
    assert.ok(iconY > textY, '参考图是「icon 在上、数字在下」，顺序写反了');
    const iconBottom = iconY - iconSize.height / 2;
    const textTop = textY + (labelComp._fontSize + 2 * labelComp._outlineWidth) / 2;
    assert.ok(iconBottom > textTop,
        `icon 底边(${iconBottom}) 与数字顶边(${textTop}) 挨上/交叠了，参考图里两者有明显间距`);
});

test('★★★数字不能用白字：底图是奶白，白字等于没字', () => {
    const { width, height, pixels } = decodePngRgba(FRAME_PNG);
    // 取图中央一带（避开描边）的平均亮度当作底色。
    let sum = 0;
    let count = 0;
    for (let row = Math.round(height * 0.25); row < Math.round(height * 0.55); row += 1) {
        for (let col = Math.round(width * 0.25); col < Math.round(width * 0.75); col += 1) {
            const at = (row * width + col) * 4;
            if (pixels[at + 3] <= 200) continue;
            sum += luminance(pixels[at], pixels[at + 1], pixels[at + 2]);
            count += 1;
        }
    }
    assert.ok(count > 0, '量不到底图底色 ⇒ 取样区域选错了');
    const fill = sum / count;
    assert.ok(fill > 200, `底图底色应当是浅色（实测 ${fill.toFixed(1)}）`);
    const color = componentOf(nodeIndexOf('ChestBubbleLabel'), 'cc.Label')._color;
    const text = luminance(color.r, color.g, color.b);
    assert.ok(text < 110,
        `prefab 的数字颜色亮度 ${text.toFixed(1)} 太亮，在 ${fill.toFixed(1)} 的奶白底上看不见（美术稿是深棕）`);
});

// ---------------------------------------------------------------------------
// ③ 互斥：宝箱走 `ChestBubble`，编号 / PVP 走 `LevelBubble`（写好了没人调 = 需求没做）
// ---------------------------------------------------------------------------

test('★★★页面加载了新底图，并把它交给了视图（art.chestBubbleFrame）', () => {
    assert.ok(pageAssetsSource.includes('TERRITORY_CHEST_BUBBLE_FRAME_PATH'),
        'TerritoryPageAssets 没按常量加载 frame_04');
    assert.ok(pageAssetsSource.includes('loadFrame(assets, TERRITORY_CHEST_BUBBLE_FRAME_PATH)'),
        '加载调用没落在 loadTerritoryBattleArt 的 Promise.all 里');
    assert.ok(/return \{[^}]*chestBubbleFrame/.test(pageAssetsSource),
        'TerritoryPageAssets 没把 chestBubbleFrame 交出去 ⇒ 视图永远拿不到新图');
});

test('★★★宝箱气泡取的是 chestBubbleFrame，取不到才回落到旧的蓝胶囊', () => {
    const at = mapViewSource.indexOf('levelBubble: showHintBubble ? String(site.unlock.staminaCost) : undefined');
    assert.ok(at > 0, '找不到宝箱气泡那一段');
    const block = mapViewSource.slice(at, at + 900);
    assert.ok(block.includes('input.art.chestBubbleFrame ?? input.art.levelBubbleFrame'),
        '宝箱气泡必须先用新底图 `chestBubbleFrame`，取不到才回落胶囊');
    assert.ok(!/levelBubbleFrame: showHintBubble \? input\.art\.levelBubbleFrame \?\? null/.test(mapViewSource),
        '还有分支在直接借关卡气泡的底图（宝箱不该长成横胶囊）');
});

test('★★★两棵气泡子树互斥：宝箱只走 ChestBubble，编号 / PVP 只走 LevelBubble', () => {
    assert.match(stationViewSource,
        /const showChest = visible && !portrait && !pvpBadge && iconFrame !== null;/,
        '宝箱形态的判据（有体力图标、且不是头像 / 问号徽标）不在了');
    assert.ok(stationViewSource.includes('this.chestBubbleNode.active = showChest;'),
        'ChestBubble 的显隐没接线 ⇒ 宝箱气泡永远不出来');
    assert.ok(stationViewSource.includes('this.levelBubbleNode.active = visible && !showChest;'),
        'LevelBubble 没和 ChestBubble 互斥 ⇒ 同一格会显示两棵气泡');
    assert.ok(stationViewSource.includes('if (frame) this.chestBubbleSprite.spriteFrame = frame;'),
        '宝箱底图没换帧');
    assert.ok(stationViewSource.includes('if (icon) this.chestBubbleIconSprite.spriteFrame = icon;'),
        '宝箱的体力图标没换帧');
    assert.ok(stationViewSource.includes('this.chestBubbleButton.node.on(Button.EventType.CLICK, this.handleClick, this);'),
        'ChestBubble 的点击没绑 ⇒ 点气泡没反应');
    // 反向：宝箱不能再借编号气泡的节点 / 常量（否则拆了等于没拆）。
    assert.ok(!stationViewSource.includes('territoryChestBubbleLayout'),
        '旧的常量排版分支还在（`territoryChestBubbleLayout` 已删，版式归 prefab）');
    assert.ok(!stationViewSource.includes('this.badgeLabel.node.setPosition(0, chest.textY, 0)'),
        '还在给编号气泡的 Label 摆宝箱位置');
    assert.ok(!stationViewSource.includes('TERRITORY_CHEST_BUBBLE_ICON_SIZE'),
        '还在用已删的常量写 icon 边长');
});

test('★★★宝箱数字的样式 / 几何全归 prefab，视图只写字符串与颜色', () => {
    /** 取一个方法的**函数体**（到 4 空格缩进的收尾 `}` 为止；别卷进下一个方法的注释）。 */
    const methodBody = (signature: string): string => {
        const at = stationViewSource.indexOf(signature);
        assert.ok(at > 0, `找不到 ${signature}`);
        const end = stationViewSource.indexOf('\n    }', at);
        assert.ok(end > at, `${signature} 的函数体没闭合`);
        return stationViewSource.slice(at, end);
    };
    const body = methodBody('private renderChestBubble(');
    assert.ok(body.includes('this.chestBubbleLabel.string = text'), '数字没写进去');
    assert.ok(body.includes('this.chestBubbleLabel.color = color'), '体力不足的染红没接线');
    for (const banned of ['fontSize', 'lineHeight', 'outlineWidth', 'enableOutline', 'setContentSize', 'setPosition']) {
        assert.ok(!body.includes(banned), `renderChestBubble 里不该再写 ${banned}（样式 / 几何归 prefab）`);
    }
    const themeBody = methodBody('private themeLevelBubbleLabel(');
    assert.ok(!/chest/i.test(themeBody), 'themeLevelBubbleLabel 里还留着宝箱分支（两棵树已拆开，不该再整组覆盖）');
    assert.ok(themeBody.includes('this.badgeLabel.enableOutline = false;'),
        '编号气泡的描边没有整组关掉（池化复用的 Label 会带着上一格的描边）');
    assert.ok(themeBody.includes('this.badgeLabel.outlineWidth = 0;'),
        '关描边必须连宽度一起归零');
});

test('★★气泡抬升按各自底图高度：胶囊 45 / PVP 103 / 水滴 87', () => {
    // 定位到 applyLevelBubblePosition：两棵都要摆，高度各读自己的 UITransform。
    const at = stationViewSource.indexOf('private applyLevelBubblePosition(): void {');
    assert.ok(at > 0);
    // ⚠️ 按**函数体边界**切片，别用固定字符数（2026-11-11 的教训）。
    const body = stationViewSource.slice(at, stationViewSource.indexOf('\n    private ', at + 10));
    assert.ok(body.includes('this.placeBubble(this.levelBubbleNode, this.levelBubbleTransform'),
        '编号 / PVP 气泡没按自己的底图高度抬升');
    assert.ok(body.includes('this.placeBubble(this.chestBubbleNode, this.chestBubbleTransform'),
        '宝箱气泡没摆（池化复用到宝箱格会留在上一格的位置）');
    const helper = stationViewSource.indexOf('private placeBubble(');
    assert.ok(helper > 0, '缺少按底图高度定位的单一出口');
    const helperBody = stationViewSource.slice(helper, stationViewSource.indexOf('\n    }', helper));
    assert.ok(helperBody.includes('transform.contentSize.height'),
        '定位还在用固定高度 ⇒ 87 的水滴会扎进地块 / 整体飘高');
});

// ---------------------------------------------------------------------------
// ④ 2026-11-02 第二轮：「体力 icon 放大 5%，字体样式匹配原来的大小和粗细」
// ---------------------------------------------------------------------------

test('★★★icon 比换图那版大 5%（34 × 1.05 = 35.7 → 36），占比仍在水滴的安全区间', () => {
    const bubble = sizeOf(nodeIndexOf('ChestBubble'));
    const icon = sizeOf(nodeIndexOf('ChestBubbleIcon'));
    // 5% 是用户口径，34 × 1.05 = 35.7；像素只能取整 ⇒ 进到 36（+5.9%，视觉上仍是「大一点点」）。
    const want = 34 * 1.05;
    assert.ok(icon.width >= Math.floor(want) && icon.width <= Math.ceil(want),
        `icon 边长 ${icon.width} 不在「放大 5%（${want}）」的取整范围内`);
    assert.equal(icon.height, icon.width, 'icon 必须是正方形');
    assert.ok(icon.width / bubble.width > 0.44 && icon.width / bubble.width < 0.5,
        `icon 占气泡宽 ${(icon.width / bubble.width * 100).toFixed(1)}%，超出美术稿的 44%~50%`);
    // 放大了不能顶到水滴的圆顶：最上一行仍要留出 icon 宽的净空。
    const iconY = positionOf(nodeIndexOf('ChestBubbleIcon')).y;
    assert.ok(iconY + icon.width / 2 < bubble.height / 2 - 8,
        'icon 顶部离水滴尖端太近（圆顶那一带只有 30~40 宽）');
});

test('★★★数字的字重靠「isBold + 同色系深描边」补：prefab 的开关/宽度/颜色都得对', () => {
    const label = componentOf(nodeIndexOf('ChestBubbleLabel'), 'cc.Label');
    assert.equal(label._isBold, true, '数字必须加粗（美术稿笔画约占字高 25%，Arial 常规只有 12%）');
    assert.equal(label._enableOutline, true, '描边开关没开 ⇒ 字重不够');
    assert.ok(label._outlineWidth >= 1 && label._outlineWidth <= 3,
        `描边宽度 ${label._outlineWidth} 不合理（0.5 倍渲染下 <1 会被吃掉，>3 会糊）`);
    // 描边色必须比文字色**更深**（否则描边看起来像糊了一圈，而不是加粗）。
    const text = luminance(label._color.r, label._color.g, label._color.b);
    const outline = luminance(label._outlineColor.r, label._outlineColor.g, label._outlineColor.b);
    assert.ok(outline < text, `描边色亮度 ${outline.toFixed(1)} 不比文字色 ${text.toFixed(1)} 深，等于没加粗`);
    assert.ok(text > 40, '文字色别深到发黑（美术稿是深棕，纯黑在暖白底上太硬）');
    // 文字框 = 整个气泡宽（水平居中靠它），数字不参与测宽。
    const size = sizeOf(nodeIndexOf('ChestBubbleLabel'));
    assert.equal(size.width, TERRITORY_CHEST_BUBBLE_WIDTH);
    assert.equal(label._horizontalAlign, 1, '数字必须水平居中');
    assert.equal(label._verticalAlign, 1, '数字必须垂直居中');
    assert.equal(label._overflow, 2, '固定文字框 ⇒ SHRINK，别让它反过来改节点尺寸');
});

test('★★数字字号要装得进水滴：行高 ≥ 字号，且字号有明显权重', () => {
    const bubble = sizeOf(nodeIndexOf('ChestBubble'));
    const label = componentOf(nodeIndexOf('ChestBubbleLabel'), 'cc.Label');
    const icon = sizeOf(nodeIndexOf('ChestBubbleIcon'));
    assert.ok(label._lineHeight >= label._fontSize, '行高小于字号会把字裁掉');
    assert.ok(label._fontSize >= 18 && label._fontSize <= 28,
        `字号 ${label._fontSize} 不在合理区间（参考图里数字约占气泡高 20%）`);
    assert.ok(icon.width > label._fontSize,
        '参考图里 icon 明显比数字大；现在 icon 反而更小，排版读起来会怪');
    // 尺寸类字段必须是正数，否则 UITransform 会得到 0 → 什么都不显示。
    for (const key of ['width', 'height'] as const) {
        assert.ok(bubble[key] > 0, `布局项 ${key} = ${bubble[key]} 必须为正`);
    }
    assert.ok(positionOf(nodeIndexOf('ChestBubbleLabel')).y < 0, '数字必须在水滴中心**下方**（参考图）');
    assert.ok(positionOf(nodeIndexOf('ChestBubbleIcon')).y > 0, 'icon 必须在水滴中心**上方**（参考图）');
});

test('★★★PVP 头像落点仍走 model 的纯函数（宝箱拆子树不许顺手改掉第三套排版）', () => {
    assert.ok(stationViewSource.includes('territoryPvpBubblePortraitPosition(iconFrame, iconSize)'),
        'PVP 头像落点必须走 model 的纯函数，不许写死常量');
    assert.ok(stationViewSource.includes('icon.node.setPosition(point.x, point.y, 0)'),
        '头像落点必须 x / y 都写，不能只改 y');
    assert.ok(!stationViewSource.includes('isPortrait ? TERRITORY_PVP_BUBBLE_PORTRAIT_Y'),
        '旧的固定 Y 分支还在 ⇒ 换头像图 / 换尺寸又会偏');
    // 问号徽标仍是成品方图：SIMPLE + 专用落点。
    assert.ok(stationViewSource.includes('this.levelBubbleSprite.type = pvpBadge ? Sprite.Type.SIMPLE : Sprite.Type.SLICED;'),
        '问号徽标 / 胶囊的 Sprite 类型分流被改了');
});
