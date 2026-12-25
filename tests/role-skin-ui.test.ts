import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { assetPath } from './helpers/asset-paths';

type Obj = Record<string, any>;

const ROOT = process.cwd();
const ART = 'assets/bundles/main-pages/image/roleSkin';
const TABBAR = 'assets/bundles/main-pages/image/tabbar';
const BACK_BUTTON_META = join(ROOT, 'assets', 'resources', 'image', 'common', 'ui', 'button', 'btn_back.png.meta');
const COMMON_ICON = 'assets/resources/image/common/ui/icon';
const COMMON_BUTTON = 'assets/resources/image/common/ui/button';

function sfUuid(dir: string, name: string): string {
    return JSON.parse(readFileSync(join(ROOT, dir, `${name}.png.meta`), 'utf8')).subMetas.f9941.uuid;
}

function art(name: string): string {
    return sfUuid(ART, name);
}

function tabbar(name: string): string {
    return sfUuid(TABBAR, name);
}

function commonIcon(name: string): string {
    return sfUuid(COMMON_ICON, name);
}

function commonButton(name: string): string {
    return sfUuid(COMMON_BUTTON, name);
}

function loadPrefab(): Obj[] {
    return JSON.parse(readFileSync(assetPath('ui/RoleSkin/RoleSkinPage.prefab'), 'utf8')) as Obj[];
}

function child(doc: Obj[], parent: Obj, name: string): Obj {
    const node = (parent._children ?? [])
        .map((ref: Obj) => doc[ref.__id__])
        .find((item: Obj) => item?._name === name);
    assert.ok(node, `missing child ${name} under ${String(parent._name)}`);
    return node;
}

function comp(doc: Obj[], node: Obj, type: string): Obj {
    const found = (node._components ?? [])
        .map((ref: Obj) => doc[ref.__id__])
        .find((item: Obj) => item?.__type__ === type);
    assert.ok(found, `missing ${type} on ${String(node._name)}`);
    return found;
}

function ui(doc: Obj[], node: Obj): Obj {
    return comp(doc, node, 'cc.UITransform');
}

function pos(node: Obj): [number, number] {
    return [node._lpos.x, node._lpos.y];
}

function size(doc: Obj[], node: Obj): [number, number] {
    const content = ui(doc, node)._contentSize;
    return [content.width, content.height];
}

function frameOf(sprite: Obj): string {
    return sprite._spriteFrame.__uuid__;
}

function pngSize(name: string): [number, number] {
    const buf = readFileSync(join(ROOT, ART, `${name}.png`));
    return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

test('左右箭头、勾选与默认皮肤缩略图尺寸符合规格', () => {
    assert.deepEqual(pngSize('btn_arrow_left'), [44, 64]);
    assert.deepEqual(pngSize('btn_arrow_right'), [44, 64]);
    const checkPng = readFileSync(join(ROOT, COMMON_ICON, 'check_green.png'));
    assert.deepEqual([checkPng.readUInt32BE(16), checkPng.readUInt32BE(20)], [50, 50]);
    assert.deepEqual(pngSize('skin_default'), [122, 176]);
    const defaultMeta = JSON.parse(readFileSync(join(ROOT, ART, 'skin_default.png.meta'), 'utf8')).subMetas.f9941.userData;
    assert.deepEqual([defaultMeta.width, defaultMeta.height], [122, 176]);
});

test('主角皮肤页按效果图重建：整备室背景、展示台、技能底座、主按钮与底栏贴合 720×1280 切图坐标', () => {
    const doc = loadPrefab();
    const root = doc[1];
    assert.deepEqual(pos(root), [0, 0]);
    assert.deepEqual(size(doc, root), [720, 1280]);
    assert.equal(frameOf(comp(doc, root, 'cc.Sprite')), art('bg_armory_full_720x1280'));

    const fileIds = new Set<string>();
    const compPrefabs = new Set<number>();
    doc.forEach((obj, idx) => {
        if (obj.__type__ === 'cc.Node') {
            for (const chRef of obj._children ?? []) {
                assert.equal(doc[chRef.__id__]?._parent?.__id__, idx, `${obj._name} child parent mismatch`);
            }
            for (const cRef of obj._components ?? []) {
                assert.equal(doc[cRef.__id__]?.node?.__id__, idx, `${obj._name} component node mismatch`);
            }
            const pi = doc[obj._prefab?.__id__];
            assert.equal(pi?.__type__, 'cc.PrefabInfo', `${obj._name} missing PrefabInfo`);
            assert.equal(fileIds.has(pi.fileId), false, `duplicate fileId ${pi.fileId}`);
            fileIds.add(pi.fileId);
        } else if (obj?.node && obj.__prefab) {
            assert.equal(compPrefabs.has(obj.__prefab.__id__), false, 'duplicate component prefab ref');
            compPrefabs.add(obj.__prefab.__id__);
            const cpi = doc[obj.__prefab.__id__];
            assert.equal(cpi?.__type__, 'cc.CompPrefabInfo', `comp[${idx}] missing CompPrefabInfo`);
            assert.equal(fileIds.has(cpi.fileId), false, `duplicate fileId ${cpi.fileId}`);
            fileIds.add(cpi.fileId);
        }
    });

    const detail = child(doc, root, 'Detail');
    const pill = child(doc, detail, 'CollectPill');
    assert.deepEqual(pos(pill), [-176, 592]);
    assert.deepEqual(size(doc, pill), [320, 44]);
    assert.equal(frameOf(comp(doc, pill, 'cc.Sprite')), art('bg_collect_pill'));
    assert.equal(comp(doc, pill, 'cc.Sprite')._type, 1);
    assert.equal(frameOf(comp(doc, child(doc, pill, 'InfoIcon'), 'cc.Sprite')), art('icon_info'));

    const tag = child(doc, detail, 'RarityTag');
    assert.deepEqual(pos(tag), [-112, 514]);
    assert.deepEqual(size(doc, tag), [76, 36]);
    assert.equal(frameOf(comp(doc, tag, 'cc.Sprite')), art('tag_rarity_default'));
    assert.equal(comp(doc, child(doc, tag, 'RarityLabel'), 'cc.Label')._string, '初始');

    const title = child(doc, detail, 'Title');
    assert.deepEqual(pos(title), [55, 514]);
    assert.equal(comp(doc, title, 'cc.Label')._string, '默认皮肤');
    assert.equal(comp(doc, title, 'cc.Label')._fontSize, 44);

    const arrowLeft = child(doc, detail, 'ArrowLeft');
    const arrowRight = child(doc, detail, 'ArrowRight');
    assert.deepEqual(pos(arrowLeft), [-318, 238]);
    assert.deepEqual(pos(arrowRight), [318, 238]);
    assert.deepEqual(size(doc, arrowLeft), [44, 64]);
    assert.equal(frameOf(comp(doc, arrowLeft, 'cc.Sprite')), art('btn_arrow_left'));
    assert.equal(frameOf(comp(doc, arrowRight, 'cc.Sprite')), art('btn_arrow_right'));
    assert.equal(comp(doc, arrowLeft, 'cc.Button')._transition, 0);
    assert.equal(comp(doc, arrowLeft, 'cc.Button')._target, null);

    const pedestal = child(doc, detail, 'Pedestal');
    assert.deepEqual(pos(pedestal), [0, 183.5]);
    assert.deepEqual(size(doc, pedestal), [540, 283]);
    assert.equal(frameOf(comp(doc, pedestal, 'cc.Sprite')), art('stage_pedestal'));

    const hero = child(doc, detail, 'HeroSpine');
    assert.deepEqual(pos(hero), [0, 272]);
    assert.ok(Math.abs(hero._lscale.x - 0.25) < 1e-6);
    assert.equal(comp(doc, hero, 'cc.Widget')._top, 205);
    assert.ok(comp(doc, hero, 'sp.Skeleton'));

    const skill = child(doc, detail, 'SkillWidget');
    assert.deepEqual(pos(skill), [-286, 106]);
    assert.deepEqual(size(doc, skill), [148, 136]);
    assert.equal(frameOf(comp(doc, skill, 'cc.Sprite')), art('widget_skill_frame'));
    assert.equal(frameOf(comp(doc, child(doc, skill, 'SkillIcon'), 'cc.Sprite')), art('icon_skill_fist'));
    assert.equal(frameOf(comp(doc, child(doc, skill, 'PlayBadge'), 'cc.Sprite')), art('icon_play_badge'));
    assert.equal(comp(doc, child(doc, skill, 'SkillLabel'), 'cc.Label')._string, '主角铁拳');

    const equip = child(doc, detail, 'MainButton');
    assert.deepEqual(pos(equip), [0, -33]);
    assert.deepEqual(size(doc, equip), [256, 74]);
    const equipGreen = comp(doc, child(doc, equip, 'BgGreen'), 'cc.Sprite');
    const equipYellow = comp(doc, child(doc, equip, 'BgYellow'), 'cc.Sprite');
    assert.equal(frameOf(equipGreen), commonButton('btn_secondary_green'));
    assert.equal(frameOf(equipYellow), commonButton('btn_primary_yellow'));
    assert.equal(equipGreen._type, 1);
    assert.equal(equipYellow._type, 1);
    const retry = child(doc, root, 'Retry');
    const retrySprite = comp(doc, retry, 'cc.Sprite');
    assert.equal(frameOf(retrySprite), commonButton('btn_primary_yellow'));
    assert.equal(retrySprite._type, 1);
    assert.ok(comp(doc, retry, 'cc.Button'));
    const equipCheck = child(doc, equip, 'CheckIcon');
    assert.equal(frameOf(comp(doc, equipCheck, 'cc.Sprite')), commonIcon('check_green'));
    assert.deepEqual(pos(equipCheck), [-54, 1]);
    assert.deepEqual(size(doc, equipCheck), [44, 44]);
    const equipAction = child(doc, equip, 'Action');
    assert.equal(comp(doc, equipAction, 'cc.Label')._string, '使用中');
    assert.deepEqual(pos(equipAction), [22, 1]);
    assert.deepEqual(size(doc, equipAction), [170, 46]);
    assert.equal(comp(doc, equipAction, 'cc.Label')._fontSize, 34);
    assert.equal(comp(doc, equipAction, 'cc.Label')._outlineWidth, 3);
    assert.equal(comp(doc, equip, 'cc.Button')._transition, 0);

    const panel = child(doc, detail, 'SkinPanel');
    assert.deepEqual(pos(panel), [0, -312]);
    assert.deepEqual(size(doc, panel), [720, 424]);
    assert.equal(frameOf(comp(doc, panel, 'cc.Sprite')), art('bg_bottom_panel_720x424'));
    const panelWidget = comp(doc, panel, 'cc.Widget');
    assert.equal(panelWidget._alignFlags, 45);
    assert.equal(panelWidget._top, 740);
    assert.ok(Math.abs(panelWidget._bottom - 115.27950310559007) < 0.01);
});

test('主角皮肤卡片按品质切换蓝/紫/金底框，保留星级、锁、进度与选中框', () => {
    const doc = loadPrefab();
    const root = doc[1];
    const detail = child(doc, root, 'Detail');
    const panel = child(doc, detail, 'SkinPanel');
    const list = child(doc, panel, 'CardList');
    assert.deepEqual(pos(list), [0, 23]);
    assert.deepEqual(size(doc, list), [656, 302]);
    const layout = comp(doc, list, 'cc.Layout');
    assert.equal(layout._layoutType, 1);
    assert.equal(layout._resizeMode, 0);
    assert.equal(layout._spacingX, 22);

    const card = child(doc, list, 'CardTemplate');
    assert.equal(card._active, false);
    assert.deepEqual(size(doc, card), [204, 302]);
    assert.equal(frameOf(comp(doc, child(doc, card, 'CardBg'), 'cc.Sprite')), art('card_bg_blue'));
    assert.equal(comp(doc, child(doc, card, 'Name'), 'cc.Label')._string, '默认皮肤');
    assert.equal(pos(child(doc, card, 'Name'))[1], 123);
    const stars = child(doc, card, 'Stars');
    assert.equal(pos(stars)[1], 89);
    assert.equal(stars._children.length, 5);
    const thumb = child(doc, card, 'Thumbnail');
    assert.equal(pos(thumb)[1], 6);
    assert.equal(frameOf(comp(doc, thumb, 'cc.Sprite')), art('assassin'));
    assert.equal(frameOf(comp(doc, child(doc, card, 'LockIcon'), 'cc.Sprite')), art('icon_lock'));
    const footer = child(doc, card, 'Footer');
    assert.equal(pos(footer)[1], -116);
    const statusGroup = child(doc, footer, 'StatusGroup');
    const statusCheck = child(doc, statusGroup, 'CheckIcon');
    assert.equal(frameOf(comp(doc, statusCheck, 'cc.Sprite')), commonIcon('check_green'));
    assert.deepEqual(pos(statusCheck), [-36, 0]);
    assert.deepEqual(size(doc, statusCheck), [28, 28]);
    assert.equal(comp(doc, child(doc, statusGroup, 'StatusLabel'), 'cc.Label')._string, '使用中');
    assert.deepEqual(pos(child(doc, statusGroup, 'StatusLabel')), [15, 0]);
    assert.equal(comp(doc, child(doc, footer, 'Progress'), 'cc.Label')._string, '0/50');
    const select = child(doc, card, 'SelectFrame');
    assert.equal(frameOf(comp(doc, select, 'cc.Sprite')), art('card_select_frame'));
    assert.deepEqual(size(doc, select), [220, 318]);

    const cardScript = (card._components ?? [])
        .map((ref: Obj) => doc[ref.__id__])
        .find((item: Obj) => item && item.cardFrames);
    assert.ok(cardScript, 'CardTemplate 缺 RoleSkinCard 组件');
    assert.deepEqual(
        cardScript!.cardFrames.map((frame: Obj) => frame.__uuid__),
        [art('card_bg_blue'), art('card_bg_purple'), art('card_bg_gold')],
    );
    assert.deepEqual(
        cardScript!.starFrames.map((frame: Obj) => frame.__uuid__),
        [art('icon_star_gold'), art('icon_star_empty')],
    );
    assert.equal(cardScript!.starSprites.length, 5);
    assert.equal(doc[cardScript!.pictureTransform.__id__].__type__, 'cc.UITransform');
    assert.equal(doc[cardScript!.selectedFrame.__id__].__type__, 'cc.Sprite');
});

test('主角皮肤页底栏与其他页面一致：tabbar_bg + 公共 btn_back + tab_bg_on/off', () => {
    const doc = loadPrefab();
    const root = doc[1];
    const footer = child(doc, root, 'Footer');
    assert.deepEqual(pos(footer), [0, -582.360248447205]);
    assert.deepEqual(size(doc, footer), [720, 115.27950310559007]);
    const footerSprite = comp(doc, footer, 'cc.Sprite');
    assert.equal(frameOf(footerSprite), tabbar('tabbar_bg'));
    assert.equal(footerSprite._type, 1);
    assert.equal(comp(doc, footer, 'cc.Widget')._alignFlags, 44);

    const btnBack = JSON.parse(readFileSync(BACK_BUTTON_META, 'utf8')).subMetas.f9941.uuid as string;
    const back = child(doc, footer, 'Back');
    assert.deepEqual(pos(back), [-273.5, 0]);
    assert.deepEqual(size(doc, back), [145, 105]);
    assert.equal(frameOf(comp(doc, back, 'cc.Sprite')), btnBack);
    assert.equal(comp(doc, back, 'cc.Sprite')._type, 0);
    assert.equal(comp(doc, back, 'cc.Widget')._alignFlags, 10);
    assert.equal(comp(doc, back, 'cc.Widget')._left, 14);
    assert.equal(back._children.length, 0);
    assert.equal(comp(doc, back, 'cc.Button')._transition, 0);
    assert.equal(comp(doc, back, 'cc.Button')._target, null);

    const talent = child(doc, footer, 'Talent');
    assert.deepEqual(pos(talent), [140.5, 0]);
    assert.deepEqual(size(doc, talent), [133, 101]);
    assert.equal(frameOf(comp(doc, talent, 'cc.Sprite')), tabbar('tab_bg_off'));
    assert.equal(comp(doc, talent, 'cc.Sprite')._type, 0);
    assert.equal(comp(doc, talent, 'cc.Widget')._alignFlags, 34);
    assert.equal(comp(doc, talent, 'cc.Widget')._right, 153);
    assert.equal(comp(doc, talent, 'cc.Button')._transition, 0);
    const talentIcon = child(doc, talent, 'TabIcon');
    assert.equal(frameOf(comp(doc, talentIcon, 'cc.Sprite')), tabbar('tab_talent_off'));
    assert.deepEqual(size(doc, talentIcon), [52, 52]);
    assert.deepEqual(pos(talentIcon), [0, 17]);
    const talentLabelNode = child(doc, talent, 'TabLabel');
    assert.deepEqual(pos(talentLabelNode), [0, -25.5]);
    assert.deepEqual(size(doc, talentLabelNode), [52, 39.28]);
    const talentLabel = comp(doc, talentLabelNode, 'cc.Label');
    assert.equal(talentLabel._string, '天赋');
    assert.equal(talentLabel._fontSize, 24);
    assert.equal(talentLabel._lineHeight, 28);
    assert.equal(talentLabel._fontFamily, 'Microsoft YaHei');
    assert.equal(talentLabel._isBold, false);

    const skin = child(doc, footer, 'Skin');
    assert.deepEqual(pos(skin), [283.5, 0]);
    assert.deepEqual(size(doc, skin), [133, 101]);
    assert.equal(frameOf(comp(doc, skin, 'cc.Sprite')), tabbar('tab_bg_on'));
    assert.equal(comp(doc, skin, 'cc.Sprite')._type, 0);
    assert.equal(comp(doc, skin, 'cc.Widget')._alignFlags, 34);
    assert.equal(comp(doc, skin, 'cc.Widget')._right, 10);
    const skinIcon = child(doc, skin, 'TabIcon');
    assert.equal(frameOf(comp(doc, skinIcon, 'cc.Sprite')), tabbar('tab_skin_on'));
    assert.deepEqual(size(doc, skinIcon), [52, 52]);
    assert.deepEqual(pos(skinIcon), [0, 17]);
    const skinLabelNode = child(doc, skin, 'TabLabel');
    assert.deepEqual(pos(skinLabelNode), [0, -25.5]);
    assert.equal(comp(doc, skinLabelNode, 'cc.Label')._string, '皮肤');
    assert.equal((skin._components ?? [])
        .map((ref: Obj) => doc[ref.__id__])
        .some((item: Obj) => item?.__type__ === 'cc.Button'), false);
});

test('主角皮肤页脚本绑定覆盖新布局控件与三张缩略图资源', () => {
    const doc = loadPrefab();
    const root = doc[1];
    const page = (root._components ?? [])
        .map((ref: Obj) => doc[ref.__id__])
        .find((item: Obj) => item && item.prevSkin && item.nextSkin);
    assert.ok(page, 'Root 缺 RoleSkinPage 组件');
    for (const key of [
        'back', 'talent', 'equip', 'retry', 'prevSkin', 'nextSkin', 'equipText', 'loading', 'detail',
        'count', 'bonus', 'title', 'rarity', 'attack', 'equipGreen', 'equipYellow', 'equipCheck',
        'preview', 'cards', 'template', 'assassin', 'knight', 'fallback', 'defaultSkinIcon',
    ]) {
        assert.ok(page![key], `RoleSkinPage.${key} 未绑定`);
    }
    assert.equal(doc[page!.prevSkin.__id__].__type__, 'cc.Button');
    assert.equal(doc[page!.nextSkin.__id__].__type__, 'cc.Button');
    assert.equal(doc[page!.equipGreen.__id__].__type__, 'cc.Sprite');
    assert.equal(doc[page!.equipYellow.__id__].__type__, 'cc.Sprite');
    assert.equal(doc[page!.preview.__id__].__type__, 'sp.Skeleton');
    assert.equal(doc[page!.cards.__id__].__type__, 'cc.Layout');
    assert.equal(page!.defaultSkinIcon.__uuid__, art('skin_default'));
    assert.equal(page!.assassin.__uuid__, art('assassin'));
    assert.equal(page!.knight.__uuid__, art('knight'));
    assert.equal(page!.closeOnBlank, false);
});

test('全屏皮肤页禁止空白关闭，根节点必须挂 cc.BlockInputEvents，否则点空白会穿透到下层角色页', () => {
    const doc = loadPrefab();
    const root = doc[1];
    const page = (root._components ?? [])
        .map((ref: Obj) => doc[ref.__id__])
        .find((item: Obj) => item && item.prevSkin && item.nextSkin);
    assert.equal(page!.closeOnBlank, false,
        '全屏皮肤页关掉空白关闭，PopupBase 不会建 __BlankClose 接收层，必须由 prefab 自己拦');
    assert.deepEqual(size(doc, root), [720, 1280], '拦截组件只有挂在全屏尺寸的节点上，才会在整个页面范围内命中');
    const blocker = comp(doc, root, 'cc.BlockInputEvents');
    assert.equal(blocker._enabled, true,
        '缺少启用的 cc.BlockInputEvents：点击皮肤页空白会穿透到下层角色页，点到角色页按钮');
});