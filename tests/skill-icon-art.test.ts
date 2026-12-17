/**
 * 技能图标（`icons/skillArt`，2026-12-08）落地守卫。
 *
 * 需求原文：「把这些找回的技能图标加到项目里 —— 卡牌详情的技能图标，以及战斗中的兵营信息，
 * 图标用 6 边形遮罩」。
 *
 * 这条链最容易静默失效的三个点：
 *  ① 表里新加技能、忘了补图 ⇒ 运行时只是「这一格空着」，零报错；
 *  ② 图不是六边形（或尺寸不对）⇒ 要么盖住技能格的金边，要么四周漏出方角；
 *  ③ 兵营格子把图标铺在锁/空格底之上，或者干脆没挂上去 ⇒ 面板上还是底框里那把剑。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';
import { decodePngRgba } from './helpers/png-alpha';
import { readRefTable } from './helpers/ref-kvc';

const ICON_ROOT = 'assets/resources/icons/skillArt';
/** 与卡牌详情 `jineng_01.png` 同轮廓，铺进 91×102 的技能格不会露出方角。 */
const ICON_WIDTH = 91;
const ICON_HEIGHT = 102;

/** PNG 头里的 IHDR 宽高（不引图像库，这里只需要两个整数）。 */
function pngSize(file: string): { width: number; height: number } {
    const buffer = readFileSync(file);
    return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

test('D1 表里每个技能名都有六边形图标，且尺寸统一（新增技能忘补图会红）', () => {
    const table = readRefTable('pvpSkillPlan');
    const names = new Set<string>();
    table.v.forEach((row) => {
        const entry: Record<string, unknown> = {};
        table.k.forEach((key, index) => { entry[key] = row[index]; });
        const name = entry.skillName;
        if (typeof name === 'string' && name) names.add(name);
    });
    assert.ok(names.size > 80, `技能名只有 ${names.size} 个，读取口径可能失效了`);

    const missing = [...names].filter((name) => !existsSync(path.join(ICON_ROOT, `${name}.png`))).sort();
    assert.deepEqual(missing, [], '这些技能名在 icons/skillArt 里没有图');

    const wrongSize = [...names]
        .map((name) => ({ name, size: pngSize(path.join(ICON_ROOT, `${name}.png`)) }))
        .filter(({ size }) => size.width !== ICON_WIDTH || size.height !== ICON_HEIGHT)
        .map(({ name, size }) => `${name}=${size.width}x${size.height}`);
    assert.deepEqual(wrongSize, [], `图标必须是 ${ICON_WIDTH}x${ICON_HEIGHT}（六边形遮罩的同款轮廓）`);
});

test('D2 兵营技能格：图标铺在金色底框之上、锁与空格底之下，尺寸留出金边', () => {
    const { load, FakeNode, cc } = loadViews();
    const { ZCBarracksSkillItemView } = load('./ZCBarracksSkillItemView');

    const host = new FakeNode('Skill0');
    // 与 prefab 一致：Skill* 节点自身就是 77×87 的金色底框。
    host.size = { width: 77, height: 87 };
    const item = new ZCBarracksSkillItemView();
    item.node = host;
    item.goldSprite = { enabled: true };
    item.emptyNode = new FakeNode('EmptyFrame');
    item.nameLabel = { node: new FakeNode('Name') };
    item.lockNode = new FakeNode('Lock');
    item.passiveNode = new FakeNode('Passive');

    const frame = { name: 'frame:菌甲厚化' };
    item.render(
        { skillId: 101901, name: '菌甲厚化', description: '', unlocked: true, unlockLevel: 0, passive: false, empty: false },
        frame as never,
    );

    const icon: any = host.getChildByName('SkillIcon');
    assert.ok(icon, '技能图标层没挂上去（面板会一直显示底框里烘焙的剑）');
    assert.equal(host.children[0], icon, '图标要压住底框，又被锁/空格底盖在上面（排第 0 位）');
    assert.equal(icon.active, true);

    const sprite: any = icon.getComponent(cc.Sprite);
    assert.ok(sprite, '图标节点必须挂 Sprite');
    assert.equal(sprite.spriteFrame, frame);
    assert.equal(sprite.sizeMode, cc.Sprite.SizeMode.CUSTOM, '六边形透明图不按裁剪尺寸铺，否则框会跟着 alpha 缩');
    assert.equal(sprite.trim, false);

    const transform: any = icon.getComponent(cc.UITransform);
    assert.deepEqual(
        { width: transform.width, height: transform.height },
        { width: 72, height: 81 },
        '图标尺寸 = 底框 × 0.93，正好留出金色边框',
    );
    assert.ok(transform.width < 77 && transform.height < 87, '铺满会把金边盖掉');

    // 空占位格 / 没图：整层收起，别让上一格的图留在格子里。
    item.render(
        { skillId: 0, name: '', description: '', unlocked: false, unlockLevel: 0, passive: false, empty: true },
        null,
    );
    assert.equal(icon.active, false, '空占位格不许留图标');

    // 复用同一格换另一张技能：图标节点只建一次，图跟着换。
    const next = { name: 'frame:狂暴冲击' };
    item.render(
        { skillId: 101902, name: '狂暴冲击', description: '', unlocked: true, unlockLevel: 0, passive: false, empty: false },
        next as never,
    );
    assert.equal(host.children.filter((child: any) => child.name === 'SkillIcon').length, 1, '图标层只需建一次');
    assert.equal((icon.getComponent(cc.Sprite) as any).spriteFrame, next);
    assert.equal(icon.active, true);
});

test('D3 接线：卡牌详情按技能名换图、空占位清图；兵营面板由 ZCGame 传图', () => {
    const page = readFileSync('assets/script/app/card/CardUpgradePage.ts', 'utf8');
    assert.match(page, /import \{ loadSkillIcon, peekSkillIcon \} from '\.\/CardLineupIcons';/);
    assert.match(page, /this\.renderSkillIcon\(slot, configured \? data\.name : ''\);/,
        '「没配技能」的格子要传空名，否则会把上一格复用来的图贴上去');
    const body = page.slice(page.indexOf('private renderSkillIcon'), page.indexOf('private statValueLabels'));
    assert.match(body, /slot\.skillArt\.spriteFrame = null;/);
    assert.match(body, /const cached = peekSkillIcon\(name\);/, '命中缓存要当场换图，不闪旧图');
    assert.match(body, /if \(this\.skillIconOf\.get\(slot\) !== name\) return;/,
        '异步回包必须按名字认领：同一格已换成别的技能时不许贴');

    const game = readFileSync('assets/script/app/zcds/ZCGame.ts', 'utf8');
    assert.match(game, /artKey\(SKILL_ICON_ART_ROOT, name\)/, '兵营图标取首包 icons/skillArt');
    assert.match(game, /this\.skillIconFrames\.set\(name, frame\)/);
    assert.match(game, /view\.show\(info, this\.legendCardArtFrames\.get\(info\.cardId\) \?\? null, this\.barracksSkillIcons\(info\)\);/,
        '面板首次展开就要带上已到货的图标');

    const view = readFileSync('assets/script/app/zcds/view/ZCBarracksInfoView.ts', 'utf8');
    assert.match(view, /this\.skillItems\[index\]\.render\(info\.skills\[index\], skillIcons\[index\] \?\? null\);/,
        '四格都要把图标传下去');
});

test('D4 兵营金色底框不再有黄色占位箭头（否则会从图标六边形边缘露出来）', () => {
    // 底框原本在三个方位烘了三支黄色箭头（"这里有 3 个技能格"的装饰）。技能图标是**六边形**，
    // 边角盖不到，箭头就从图标外缘露出一圈黄边 —— 只能从底图上把箭头去掉。
    // 这是美术与表现的约定，不是一次性清理：谁把旧图放回来，这里就红。
    const { width, height, pixels } = decodePngRgba(
        'assets/resources/image/territory/panel/monsterinfo/barracks_skill_gold.png',
    );
    assert.deepEqual({ width, height }, { width: 182, height: 204 }, '底图尺寸变了要先复核 prefab 的 77×87 排版');

    // 三支箭头原来的范围（底图坐标，y 自上而下）。
    const boxes = [[0, 84, 46, 170], [100, 6, 152, 62], [140, 110, 182, 172]] as const;
    let hits = 0;
    for (const [left, top, right, bottom] of boxes) {
        for (let y = top; y < bottom; y += 1) {
            for (let x = left; x < right; x += 1) {
                const offset = (y * width + x) * 4;
                if (pixels[offset + 3] <= 100) continue;
                const green = pixels[offset + 1];
                const blue = pixels[offset + 2];
                // 箭头的强黄：亮、且绿-蓝差极大（金框/剑身高光的差值远小于 100）。
                if (pixels[offset] >= 240 && green >= 225 && blue <= 180 && green - blue >= 100) hits += 1;
            }
        }
    }
    assert.equal(hits, 0, `底框这三处还有 ${hits} 个黄色像素，会从图标六边形边缘露出来`);
});
