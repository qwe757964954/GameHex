import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { getGuidePortraitAsset, getGuidePortraitSide } from '../assets/script/app/guide/model/GuideDialogConfig';
import { fitGuidePortrait } from '../assets/script/app/guide/model/GuidePresentation';

// 执行真实 GuidePortraitPresenter（隔离引擎依赖），保留父节点失活会隐藏骨骼子节点的语义。
const presenterSource = readFileSync('assets/script/app/guide/ui/GuidePortraitPresenter.ts', 'utf8');

class PortraitNode {
    active = true;
    name = '';
    layer = 33554432;
    parent: PortraitNode | null = null;
    children: PortraitNode[] = [];
    scale = 1;
    positionX = 0;
    positionY = 0;
    transform = {
        width: 200, height: 200, anchorY: 0.5,
        setContentSize(this: { width: number; height: number }, width: number, height: number) {
            this.width = width;
            this.height = height;
        },
    };
    get activeInHierarchy(): boolean { return this.active && (!this.parent || this.parent.activeInHierarchy); }
    addChild(node: PortraitNode) { node.parent = this; this.children.push(node); }
    getChildByName(name: string) { return this.children.find((child) => child.name === name) ?? null; }
    getComponent() { return this.transform; }
    position = { x: 0, y: 0 };
    setPosition(x: number, y: number) { this.positionX = x; this.positionY = y; this.position = { x, y }; }
    setScale(value: number) { this.scale = value; }
}

function fixture() {
    const exports: Record<string, any> = {};
    let instances = 0;
    const SYNTHETIC = {
        骨骼陪练: { kind: 'prefab', asset: 'skel/豌豆射手/豌豆射手', side: -1 },
    } as const;
    const portraitOf = (speaker: string) => (Object.prototype.hasOwnProperty.call(SYNTHETIC, speaker)
        ? SYNTHETIC[speaker as keyof typeof SYNTHETIC]
        : getGuidePortraitAsset(speaker));
    const sideOf = (speaker: string) => (Object.prototype.hasOwnProperty.call(SYNTHETIC, speaker)
        ? SYNTHETIC[speaker as keyof typeof SYNTHETIC].side
        : getGuidePortraitSide(speaker));
    runInNewContext(ts.transpileModule(presenterSource, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, {
        exports,
        console,
        require: (path: string) => {
            if (path === 'cc') {
                return {
                    UITransform: class {},
                    Sprite: { SizeMode: { CUSTOM: 0 } },
                    instantiate: () => {
                        instances++;
                        const node = new PortraitNode();
                        node.transform.width = 942;
                        node.transform.height = 769;
                        const visual = new PortraitNode();
                        visual.name = 'spine';
                        visual.transform.width = 654;
                        visual.transform.height = 916;
                        visual.transform.anchorY = 0.028;
                        node.addChild(visual);
                        return node;
                    },
                };
            }
            if (path.endsWith('GuideDialogConfig')) {
                return { getGuidePortraitAsset: portraitOf, getGuidePortraitSide: sideOf };
            }
            if (path.endsWith('GuidePresentation')) {
                return { fitGuidePortrait, PORTRAIT_BOX_WIDTH_RATIO: 149 / 720 };
            }
            throw new Error(`Unexpected import: ${path}`);
        },
    });
    const node = new PortraitNode();
    const sprite = { node, enabled: true, spriteFrame: null, sizeMode: 0 };
    const plateNode = new PortraitNode();
    plateNode.setPosition(-220, 75);
    const labelNode = new PortraitNode();
    labelNode.setPosition(-220, 75);
    const frames = new Map<string, object>([
        ['image/guide/guide_heroine', { originalSize: { width: 189, height: 419 } }],
        ['image/guide/guide_hero', { originalSize: { width: 206, height: 419 } }],
        ['image/guide/guide_basketball', { originalSize: { width: 149, height: 224 } }],
        ['skel/豌豆射手/豌豆射手', { name: '豌豆射手' }],
    ]);
    const nodes = {
        portraitNode: node,
        portraitSprite: sprite,
        portraitTransform: node.transform,
        hostTransform: { width: 720, height: 1560 },
        dialogWidget: { bottom: 168 },
        dialogTransform: { width: 660, height: 184 },
        namePlateTransform: { width: 200, height: 54, anchorY: 0.5, node: plateNode },
        nameLabelNode: labelNode,
        portraitHeight: 700,
    };
    const presenter = new exports.GuidePortraitPresenter(nodes) as Record<string, any>;
    presenter.captureNameHomePositions();
    const host = {
        get portraitDisplayWidth(): number { return presenter.portraitDisplayWidth; },
        get portraitDisplayHeight(): number { return presenter.portraitDisplayHeight; },
        get portraitHomeSide(): 1 | -1 { return presenter.portraitHomeSide; },
        get portraitSide(): 1 | -1 { return presenter.portraitSide; },
        set portraitSide(value: 1 | -1) { presenter.side = value; },
        get npcNode(): PortraitNode | null { return presenter.spineNode; },
        get portraitHeight(): number { return nodes.portraitHeight; },
        set portraitHeight(value: number) { nodes.portraitHeight = value; },
        hostTransform: nodes.hostTransform,
        dialogWidget: nodes.dialogWidget,
        currentMaskType: 'full',
        focusKey: '',
        applyPortrait: (speaker: string) => presenter.applyPortrait(speaker, frames),
        hidePortrait: () => presenter.hidePortrait(),
        placePortrait: () => presenter.placePortrait(),
    };
    return { host, node, sprite, frames, plate: plateNode, label: labelNode, instances: () => instances };
}

test('男女主半身像放大 1.8 倍且图片中心（腰部）对齐对话框上边沿；篮球少年与骨骼仍脚点沉入 1/4', () => {
    const f = fixture();
    for (const height of [1280, 1560]) {
        f.host.hostTransform.height = height;
        for (const bottom of [168, 392]) {
            f.host.dialogWidget.bottom = bottom;
            const dialogTop = -height / 2 + bottom + 184;
            // 男女主：半身像统一 1.8 倍，腰线（图片纵向中心）压在对话框上边沿。
            for (const [speaker, side, rawW, rawH] of [
                ['埃莉斯', -1, 189, 419],
                ['冒险家', 1, 206, 419],
            ] as const) {
                f.host.applyPortrait(speaker);
                const base = fitGuidePortrait(rawW, rawH, 720 * (149 / 720), 700);
                assert.equal(f.host.portraitDisplayWidth, Math.round(base.width * 1.8), `${speaker} 宽放大 1.8 倍`);
                assert.equal(f.host.portraitDisplayHeight, Math.round(base.height * 1.8), `${speaker} 高放大 1.8 倍`);
                assert.ok(Math.abs(f.node.positionY - (dialogTop - f.host.portraitDisplayHeight / 2)) < 1e-6,
                    `${speaker} 图片中心对齐对话框上边沿`);
                const x = side * (660 / 2 - f.host.portraitDisplayWidth / 2);
                assert.ok(Math.abs(f.node.positionX - x) < 1e-6, `${speaker} 应贴${side === 1 ? '右' : '左'}侧边框`);
                assert.equal(f.host.portraitHomeSide, side);
            }
            // 篮球少年 / 骨骼走原口径：脚点 = 对话框顶 − 立绘高的 1/4（`PORTRAIT_SINK_RATIO`）。
            for (const [speaker, side] of [['豌豆游侠', -1], ['骨骼陪练', -1]] as const) {
                f.host.applyPortrait(speaker);
                const foot = dialogTop - f.host.portraitDisplayHeight * 0.25;
                assert.ok(Math.abs(f.node.positionY - foot) < 1e-6, `${speaker} 脚点只沉进对话框 1/4 高度，不再上抬`);
                const x = side * (660 / 2 - f.host.portraitDisplayWidth / 2);
                assert.ok(Math.abs(f.node.positionX - x) < 1e-6, `${speaker} 应贴${side === 1 ? '右' : '左'}侧边框`);
                assert.equal(f.host.portraitHomeSide, side);
            }
        }
    }
});

test('豌豆骨骼的父节点保持激活，静图与骨骼反复切换都可见且不重复实例化', () => {
    const f = fixture();
    for (let i = 0; i < 2; i++) {
        f.host.applyPortrait('埃莉斯');
        assert.equal(f.node.activeInHierarchy, true);
        assert.equal(f.sprite.enabled, true);
        assert.equal(f.sprite.spriteFrame, f.frames.get('image/guide/guide_heroine'));
        if (f.host.npcNode) assert.equal(f.host.npcNode.activeInHierarchy, false);
        f.host.applyPortrait('骨骼陪练');
        assert.equal(f.host.npcNode?.activeInHierarchy, true, '不能关闭骨骼所在的父节点');
        assert.equal(f.sprite.enabled, false, '只关闭静图组件');
        // 立绘盒宽 = 宿主宽 × 149/720（绿框口径）⇒ 654×916 的骨骼按宽度钳。
        assert.ok(Math.abs((f.host.npcNode?.scale ?? 0) - 720 * (149 / 720) / 654) < 1e-9, '骨骼同样受宽度上限约束');
    }
    assert.equal(f.instances(), 1);
});

test('豌豆按实际骨骼显示框缩放，脚点不落入对话框，不借用外层预制体的空白尺寸', () => {
    const f = fixture();
    f.host.portraitHeight = 460;
    f.host.applyPortrait('骨骼陪练');
    const bone = f.host.npcNode;
    assert.ok(bone);
    // 盒宽 = 720 × 149/720 = 149 ⇒ 按宽度钳，脚点仍对齐在缩放后的显示框上。
    assert.ok(Math.abs(bone.scale - 720 * (149 / 720) / 654) < 1e-9);
    assert.ok(Math.abs(654 * bone.scale - 720 * (149 / 720)) < 1e-9, '显示宽正好等于上限');
    assert.ok(Math.abs(bone.positionY - 916 * 0.028 * bone.scale) < 1e-9);
    assert.equal(bone.activeInHierarchy, true);
});

test('hole 步也站着（挡不挡孔交给避让判据），缺资源仍不留空白框', () => {
    const f = fixture();
    f.host.applyPortrait('豌豆游侠');
    // 第 25 条：升级卡牌那两步（5-2 / 5-3）就是 hole 步，旧口径「hole 一律藏」把 NPC 形象整个丢了
    // （用户截图：立绘位置空着，只剩气泡和手指）。显隐改由 `syncPortraitSuppression` 按几何判。
    f.host.currentMaskType = 'hole';
    f.host.applyPortrait('豌豆游侠');
    assert.equal(f.node.activeInHierarchy, true, 'hole 步也要站起来，挡住孔才由 sync 收');
    assert.equal(f.sprite.spriteFrame, f.frames.get('image/guide/guide_basketball'), '豌豆游侠现在是篮球少年静图');
    // `full` 步同理不按「有没有焦点」藏立绘（用户第 16 条 ②）：早前那样做，
    // 几乎每一步都有焦点 ⇒ 整段引导里角色形象一次都没露过脸。
    f.host.currentMaskType = 'full';
    f.host.focusKey = 'Main/CardEntry';
    f.host.applyPortrait('豌豆游侠');
    assert.equal(f.node.activeInHierarchy, true);
    f.host.focusKey = '';
    f.host.applyPortrait('豌豆游侠');
    assert.equal(f.node.activeInHierarchy, true);
    f.host.applyPortrait('骨骼陪练');
    assert.equal(f.host.npcNode?.activeInHierarchy, true);
    f.host.applyPortrait('埃莉斯');
    assert.equal(f.sprite.enabled, true);
    f.frames.clear();
    f.host.applyPortrait('豌豆游侠');
    assert.equal(f.node.activeInHierarchy, false);
});

test('骨骼与静图来回切时按当前宿主宽度重算实际节点尺寸', () => {
    const f = fixture();
    const bone = fitGuidePortrait(654, 916, 720 * (149 / 720), 700);
    const stillBase = fitGuidePortrait(189, 419, 720 * (149 / 720), 700);
    const still = { width: stillBase.width * 1.8, height: stillBase.height * 1.8 };
    f.host.applyPortrait('骨骼陪练');
    assert.ok(Math.abs(f.host.npcNode.scale * 916 - bone.height) < 1e-9);
    f.host.applyPortrait('埃莉斯');
    assert.equal(f.node.transform.width, Math.round(still.width));
    assert.equal(f.node.transform.height, Math.round(still.height), '静图用 round 后的整数高（含 1.8 倍）');
    f.host.hostTransform.width = 600;
    const resizedBone = fitGuidePortrait(654, 916, 600 * (149 / 720), 600);
    f.host.applyPortrait('骨骼陪练');
    assert.ok(Math.abs(f.host.npcNode.scale * 916 - resizedBone.height) < 1e-9,
        '骨骼节点只建一次，但切回来必须重新算尺寸');
});

// 2026-12-21：用户要求冒险家形象摆在对话框右侧（右对齐），豌豆游侠 / 艾莉丝仍站左侧。
// 名字牌（NamePlate）与名字文本（NameLab）按说话人固有侧别镜像到 ±220、y=75；
// 焦点避让临时换边（`portraitSide` 变化）不搬名字牌。
test('名字底板与名字文本按说话人换边：冒险家在右 +220，豌豆游侠/艾莉丝在左 -220', () => {
    const HOME_X = 220; // prefab 里 NamePlate / NameLab 的 _lpos.x（-220）的镜像基准
    const HOME_Y = 75;  // 骑在框体上沿（框高 184，上沿 92）
    const f = fixture();
    const place = () => (f.host as unknown as { placePortrait(): void }).placePortrait();

    f.host.applyPortrait('豌豆游侠');
    place();
    assert.ok(Math.abs(f.plate.positionX + HOME_X) < 1e-6, '豌豆游侠名字牌在左侧');
    assert.ok(Math.abs(f.plate.positionY - HOME_Y) < 1e-6, 'y 不跟着立绘脚点走');
    assert.ok(Math.abs(f.label.positionX + HOME_X) < 1e-6, '名字文本同样在左侧');

    f.host.applyPortrait('艾莉丝');
    assert.ok(Math.abs(f.plate.positionX + HOME_X) < 1e-6, '艾莉丝名字牌在左侧');

    f.host.applyPortrait('冒险家');
    place();
    assert.ok(Math.abs(f.plate.positionX - HOME_X) < 1e-6, '冒险家名字牌右对齐到 +220');
    assert.ok(Math.abs(f.label.positionX - HOME_X) < 1e-6, '冒险家名字文本也在右侧');
    assert.ok(Math.abs(f.node.positionX - (660 / 2 - f.host.portraitDisplayWidth / 2)) < 1e-6, '冒险家立绘在右侧');
    assert.equal(f.host.portraitHomeSide, 1);

    // 焦点避让临时让到左侧（`portraitSide` 变化）时不搬名字牌；名字始终跟说话人走。
    f.host.portraitSide = -1;
    place();
    assert.ok(Math.abs(f.plate.positionX - HOME_X) < 1e-6, '避让换边不挪名字牌');

    // 换回左侧说话人：名字牌回左侧。
    f.host.applyPortrait('豌豆游侠');
    assert.ok(Math.abs(f.plate.positionX + HOME_X) < 1e-6, '换回左侧说话人时回左侧');

    // 缺立绘资源时名字牌依旧按说话人侧别摆（冒险家）。
    f.host.applyPortrait('冒险家');
    f.frames.clear();
    f.host.applyPortrait('冒险家');
    assert.equal(f.node.activeInHierarchy, false);
    assert.ok(Math.abs(f.plate.positionX - HOME_X) < 1e-6, '缺立绘也不影响名字牌对齐');
});
