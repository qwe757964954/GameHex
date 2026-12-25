import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(__dirname, '..');
const PREFAB_PATH = join(ROOT, 'assets/bundles/main-pages/ui/Store/StoreProbability.prefab');
const PAGE_TS = join(ROOT, 'assets/script/app/store/StoreProbabilityPage.ts');
const ROW_TS = join(ROOT, 'assets/script/app/store/StoreProbabilityRow.ts');
const PAGE_META = join(ROOT, 'assets/script/app/store/StoreProbabilityPage.ts.meta');
const ROW_META = join(ROOT, 'assets/script/app/store/StoreProbabilityRow.ts.meta');
const UI_2D_LAYER = 33554432;

type Obj = Record<string, any>;

const objects = JSON.parse(readFileSync(PREFAB_PATH, 'utf8')) as Obj[];

function at(ref: unknown): Obj {
    const id = (ref as { __id__?: number } | null)?.__id__;
    return typeof id === 'number' ? objects[id] ?? {} : {};
}

function compressUuid(value: string): string {
    const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const raw = value.replace(/-/g, '');
    let out = raw.slice(0, 5);
    for (let i = 5; i < 32; i += 3) {
        const a = parseInt(raw[i]!, 16);
        const b = parseInt(raw[i + 1]!, 16);
        const c = parseInt(raw[i + 2]!, 16);
        out += b64[(a << 2) | (b >> 2)] + b64[((b & 3) << 4) | c];
    }
    return out;
}

function spriteFrameUuid(relToAssets: string): string {
    const meta = JSON.parse(readFileSync(join(ROOT, 'assets', relToAssets), 'utf8')) as Obj;
    for (const sub of Object.values(meta.subMetas ?? {}) as Obj[]) {
        if (sub.importer === 'sprite-frame') return String(sub.uuid);
    }
    return '';
}

function metaUuid(path: string): string {
    return String((JSON.parse(readFileSync(path, 'utf8')) as Obj).uuid);
}

const nodes = new Map<string, Obj>();
const paths = new Map<Obj, string>();

function walk(id: number, parentPath: string): void {
    const node = objects[id];
    if (!node || node.__type__ !== 'cc.Node') return;
    const path = parentPath ? `${parentPath}/${node._name}` : node._name;
    nodes.set(path, node);
    paths.set(node, path);
    for (const child of node._children ?? []) walk(child.__id__, path);
}

walk(1, '');

function comps(path: string): Obj[] {
    const node = nodes.get(path);
    assert.ok(node, `缺少节点 ${path}`);
    return (node!._components ?? []).map((ref: unknown) => at(ref));
}

function comp(path: string, type: string): Obj {
    const found = comps(path).find((c) => c.__type__ === type);
    assert.ok(found, `${path} 缺少组件 ${type}`);
    return found!;
}

function nodeAt(path: string): Obj {
    const node = nodes.get(path);
    assert.ok(node, `缺少节点 ${path}`);
    return node!;
}

function labelText(path: string): string {
    return String(comp(path, 'cc.Label')._string);
}

test('P1 预制体根节点：720x1280 Widget 全拉伸，挂 StoreProbabilityPage 并引用面板为内容区', () => {
    const root = nodeAt('StoreProbability');
    assert.equal(root._layer, UI_2D_LAYER);
    const rootUi = comp('StoreProbability', 'cc.UITransform');
    assert.deepEqual([rootUi._contentSize.width, rootUi._contentSize.height], [720, 1280]);
    assert.equal(comp('StoreProbability', 'cc.Widget')._alignFlags, 45);
    const script = comp('StoreProbability', compressUuid(metaUuid(PAGE_META)));
    assert.deepEqual(script.contentNodes.map((ref: unknown) => at(ref)), [nodeAt('StoreProbability/Panel')]);
    for (const key of [
        'panel', 'panelTransform', 'titleNode', 'titleLabel', 'content', 'contentTransform', 'contentLayout',
        'mustSection', 'mustHeading', 'mustList', 'rareSection', 'rareHeading', 'rareList',
        'guaranteeSection', 'guaranteeHeading', 'guaranteeList', 'rowTemplate', 'emptyLabel',
        'closeButton',
    ]) {
        assert.ok(typeof script[key]?.__id__ === 'number', `脚本属性 ${key} 未绑定`);
    }
    const pageSource = readFileSync(PAGE_TS, 'utf8');
    assert.ok(pageSource.includes("static prefabPath = 'ui/Store/StoreProbability'"));
});

test('P2 全节点 UI_2D 且带 UITransform；Dim/Panel/Title/CloseBtn 复用现有切图，不新增图片资源', () => {
    for (const [path, node] of nodes) {
        assert.equal(node._layer, UI_2D_LAYER, `${path} 图层必须是 UI_2D`);
        assert.ok(comps(path).some((c) => c.__type__ === 'cc.UITransform'), `${path} 缺少 UITransform`);
    }
    const dim = comp('StoreProbability/Dim', 'cc.Sprite');
    assert.equal(dim._spriteFrame.__uuid__, spriteFrameUuid('resources/image/common/white.png.meta'));
    assert.equal(dim._color.a, 150);
    const panelUi = comp('StoreProbability/Panel', 'cc.UITransform');
    assert.equal(panelUi._contentSize.width, 600);
    const panelSprite = comp('StoreProbability/Panel', 'cc.Sprite');
    assert.equal(panelSprite._spriteFrame.__uuid__, spriteFrameUuid('resources/image/common/ui/panel/bg.png.meta'));
    assert.equal(panelSprite._type, 1);
    assert.equal(comp('StoreProbability/Panel/Title/Plank', 'cc.Sprite')._spriteFrame.__uuid__,
        spriteFrameUuid('resources/image/common/ui/panel/title.png.meta'));
    assert.equal(labelText('StoreProbability/Panel/Title/TitleLabel'), '概率说明');
    assert.equal(comp('StoreProbability/Panel/Title/TitleLabel', 'cc.Label')._fontSize, 40);
    const closeUi = comp('StoreProbability/Panel/CloseBtn', 'cc.UITransform');
    assert.deepEqual([closeUi._contentSize.width, closeUi._contentSize.height], [64, 64]);
    const closeBtn = comp('StoreProbability/Panel/CloseBtn', 'cc.Button');
    assert.equal(closeBtn._transition, 3);
    assert.equal(closeBtn._target, null);
    assert.equal(closeBtn._zoomScale, 0.94);
    assert.equal(comp('StoreProbability/Panel/CloseBtn', 'cc.Sprite')._spriteFrame.__uuid__,
        spriteFrameUuid('resources/image/common/ui/close/btn_close_red.png.meta'));
    assert.equal(nodes.has('StoreProbability/Panel/ConfirmButton'), false, '确定按钮只做关闭，已移除');
    assert.equal(labelText('StoreProbability/Panel/EmptyLabel'), '该宝箱未配置奖励');
    assert.equal(nodeAt('StoreProbability/Panel/EmptyLabel')._active, false);
});

test('P3 三个分组均为「装饰线标题 + 竖向 Layout 列表」，保底分组为独立分组行', () => {
    const contentLayout = comp('StoreProbability/Panel/Content', 'cc.Layout');
    assert.deepEqual([contentLayout._layoutType, contentLayout._resizeMode, contentLayout._verticalDirection],
        [2, 1, 1]);
    for (const [section, heading] of [
        ['MustSection', '必得奖励'],
        ['RareSection', '稀有奖励'],
        ['GuaranteeSection', '保底说明'],
    ] as const) {
        const base = `StoreProbability/Panel/Content/${section}`;
        const sectionLayout = comp(base, 'cc.Layout');
        assert.deepEqual([sectionLayout._layoutType, sectionLayout._resizeMode], [2, 1]);
        assert.equal(labelText(`${base}/Header/Heading`), heading);
        assert.equal(comp(`${base}/Header/LineL`, 'cc.Sprite')._spriteFrame.__uuid__,
            spriteFrameUuid('bundles/main-pages/image/card_quality_bonus/qb_divider.png.meta'));
        assert.equal(comp(`${base}/Header/LineR`, 'cc.Sprite')._spriteFrame.__uuid__,
            spriteFrameUuid('bundles/main-pages/image/card_quality_bonus/qb_divider.png.meta'));
        assert.equal(comp(`${base}/Header/DotL`, 'cc.Sprite')._spriteFrame.__uuid__,
            spriteFrameUuid('bundles/main-pages/image/card/dot_white.png.meta'));
        const listNode = nodeAt(`${base}/List`);
        assert.equal((listNode._children ?? []).length, 0, `${section}/List 初始不应有行节点`);
        const listLayout = comp(`${base}/List`, 'cc.Layout');
        assert.deepEqual([listLayout._layoutType, listLayout._resizeMode, listLayout._spacingY], [2, 1, 12]);
    }
});

test('P4 行模板挂在隐藏 Templates 下：StoreProbabilityRow 绑定齐全，行卡/标签/图标/百分比复用既有资源', () => {
    assert.equal(nodeAt('StoreProbability/Panel/Templates')._active, false);
    const rowPath = 'StoreProbability/Panel/Templates/RowTemplate';
    assert.equal(nodeAt(rowPath)._active, false);
    const rowUi = comp(rowPath, 'cc.UITransform');
    assert.deepEqual([rowUi._contentSize.width, rowUi._contentSize.height], [516, 62]);
    const rowScript = comp(rowPath, compressUuid(metaUuid(ROW_META)));
    assert.equal(at(rowScript.tagNode), nodeAt(`${rowPath}/Tag`));
    assert.equal(at(rowScript.tagBorder), comp(`${rowPath}/Tag/TagBorder`, 'cc.Sprite'));
    assert.equal(at(rowScript.tagFill), comp(`${rowPath}/Tag/TagFill`, 'cc.Sprite'));
    assert.equal(at(rowScript.tagLabel), comp(`${rowPath}/Tag/TagLabel`, 'cc.Label'));
    assert.equal(at(rowScript.icon), comp(`${rowPath}/Icon`, 'cc.Sprite'));
    assert.equal(at(rowScript.nameLabel), comp(`${rowPath}/NameLabel`, 'cc.Label'));
    assert.equal(at(rowScript.percentLabel), comp(`${rowPath}/PercentLabel`, 'cc.Label'));

    assert.equal(comp(`${rowPath}/Bg`, 'cc.Sprite')._spriteFrame.__uuid__,
        spriteFrameUuid('bundles/main-pages/image/card_quality_bonus/qb_row_card.png.meta'));
    assert.equal(comp(`${rowPath}/Tag/TagBorder`, 'cc.Sprite')._spriteFrame.__uuid__,
        spriteFrameUuid('resources/image/common/prim_round_rect.png.meta'));
    assert.equal(comp(`${rowPath}/Tag/TagBorder`, 'cc.Sprite')._type, 1);
    assert.equal(comp(`${rowPath}/Tag/TagFill`, 'cc.Sprite')._spriteFrame.__uuid__,
        spriteFrameUuid('resources/image/common/prim_round_rect.png.meta'));
    assert.equal(comp(`${rowPath}/Icon`, 'cc.Sprite')._spriteFrame.__uuid__,
        spriteFrameUuid('bundles/main-pages/icons/gem/图标_随机宝石宝箱.png.meta'));
    assert.equal(comp(`${rowPath}/NameLabel`, 'cc.Label')._fontSize, 26);
    assert.equal(comp(`${rowPath}/NameLabel`, 'cc.Label')._horizontalAlign, 0);
    assert.equal(comp(`${rowPath}/PercentLabel`, 'cc.Label')._fontSize, 28);
    assert.equal(comp(`${rowPath}/PercentLabel`, 'cc.Label')._horizontalAlign, 2);
    assert.equal(comp(`${rowPath}/PercentLabel`, 'cc.UITransform')._anchorPoint.x, 1);
});

test('P5 视图代码遵循既有约定：具名按钮回调、Layout 全量刷新、动态克隆行模板、不置空 spriteFrame', () => {
    const pageSource = readFileSync(PAGE_TS, 'utf8');
    const rowSource = readFileSync(ROW_TS, 'utf8');
    assert.ok(pageSource.includes('this.closeButton.node.on(Button.EventType.CLICK, this.onCloseClick, this)'));
    assert.ok(!pageSource.includes('confirmButton'));
    assert.ok(pageSource.includes('instantiate(this.rowTemplate)'));
    assert.ok(pageSource.includes('child.removeFromParent()'));
    assert.ok(pageSource.includes('this.contentLayout.updateLayout()'));
    assert.ok(pageSource.includes('this.closeByButton()'));
    assert.ok(!pageSource.includes('spriteFrame = null'));
    assert.ok(!rowSource.includes('spriteFrame = null'));
    assert.ok(rowSource.includes('applyStoreIcon(this.icon, row.iconPath, requester)'));
    assert.ok(rowSource.includes('NAME_WIDTH_NO_PERCENT'));
    assert.ok(rowSource.includes('NAME_WIDTH_WITH_PERCENT'));
    assert.ok(rowSource.includes('setContentSize(width, transform.height)'));
    assert.ok(rowSource.includes('STORE_THEME_COLORS.probabilityTagMythicFill'));
    assert.ok(rowSource.includes('STORE_THEME_COLORS.probabilityTagLegendaryFill'));
});

test('P6 底部收拢：面板只留顶部 104 与 bg.png 九宫底边框 49，关闭钮随面板高度贴右上角', () => {
    const pageSource = readFileSync(PAGE_TS, 'utf8');
    assert.ok(pageSource.includes('const PANEL_CHROME_HEIGHT = 153'));
    assert.ok(pageSource.includes('const PANEL_MIN_HEIGHT = 367'));
    assert.ok(pageSource.includes('const CLOSE_RIGHT_INSET = 26'));
    assert.ok(pageSource.includes('const CLOSE_TOP_INSET = 20'));
    assert.ok(pageSource.includes('this.closeButton.node.setPosition(PANEL_WIDTH / 2 - CLOSE_RIGHT_INSET, panelHeight / 2 - CLOSE_TOP_INSET, 0)'));
    assert.ok(!pageSource.includes('CONFIRM_BOTTOM_INSET'));
});