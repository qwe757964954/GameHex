/**
 * 弹窗关闭按钮的统一形态（2026-12-14 第 200 批）。
 *
 * 检查范围
 *   · 贴图统一 `image/common/ui/close/btn_close_red.png`（红色圆 X），显示 64×64；
 *   · 位置＝弹窗面板**底边外侧**水平居中，距底边 10px。
 *
 * 为什么要这条守卫：关闭按钮是**每个 prefab 各摆一次**的，没有基类统一管。
 * 新做一个弹窗时最省事的写法是从别处拷个绿色按钮、随手贴右上角 —— 编译不报错、
 * 运行不报错，只有美术/策划在截图里看出来。这里按 prefab 结构直接判。
 *
 * 例外（`KEEP_POSITION`）只校验贴图与尺寸，位置留在右上角，原因逐个写在表里：
 * 它们的面板下方已经被底栏 / 月卡条 / 进度条占满，或面板本身随屏拉伸。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assetPath } from './helpers/asset-paths';

const ASSETS = 'assets';
/** `btn_close_red.png`（92×91 的红色圆 X）的 SpriteFrame uuid。 */
const RED_FRAME = '25830478-5b3e-489c-81ca-848e1d152794@f9941';
const CLOSE_NAMES = /^(Close|CloseBtn|BtnClose|btn_close|OverlayCloseBtn)$/;
const BTN = 64;
const GAP = 10;

/** 语义不是关闭按钮、或本来就不该挪的（`close_button_unify.py` 的 SKIP 同源）。 */
const SKIP: Readonly<Record<string, string>> = {
    'CardUpgrade.prefab': '顶栏返回箭头（tabbar_back）',
    'BigMapPage.prefab': '剧情卡上的 32×32 小叉',
    'TerritoryChestOpen.prefab': '开箱页「点击关闭」文字按钮',
};

/** 面板下方被占满、位置留在右上角的弹窗（只校验贴图与尺寸）。 */
const KEEP_POSITION: Readonly<Record<string, string>> = {
    'Chat.prefab': '面板下方是 TabBar（-448~-376）',
    'Hang.prefab': '面板下方是月卡条（-602~-444）',
    'SevenDay.prefab': '面板下方只剩 44px，底部是宝箱进度条',
    'FirstRecharge.prefab': '充值页没有统一面板，Bg 只是顶部展示板',
    'Activity.prefab': 'PanelBg 挂 Widget 随屏拉伸（top150/bottom110），按钮在根下不跟随',
    'Mail.prefab': '效果图关闭钮在木牌右上角；面板底部被「一键删除 / 一键领取」两颗按钮占据',
    'Friend.prefab': '效果图关闭钮在木牌右上角；面板底部被「一键赠送 / 一键领取」两颗按钮占据',
    'FriendApply.prefab': '好友申请效果图关闭钮位于右上角',
    'MailDetail.prefab': '效果图关闭钮在木牌右上角；面板底部被「领取 / 删除」主按钮占据',
    'LeagueInfo.prefab': '效果图关闭钮在木牌右上角；面板底部被「加入」主按钮占据',
    'LeagueCreate.prefab': '效果图关闭钮在木牌右上角；面板底部被「创建」主按钮占据',
    'LeagueDonate.prefab': '效果图关闭钮在木牌右上角；面板底部被「免费捐献 / 钻石捐献」两颗主操作按钮占据',
    'LeagueHelp.prefab': '效果图关闭钮在木牌右上角',
    'StoreProbability.prefab': '效果图关闭钮在面板右上角；面板高度随内容自适应，底部不再放「确定」',
    'LeagueStore.prefab': '效果图关闭钮在木牌右上角；面板底部是商品滚动列表',
    'LeagueDiscount.prefab': '效果图关闭钮在木牌右上角；面板底部被「砍价 / 购买」主按钮与倒计时占据',
    'LeagueTask.prefab': '效果图关闭钮在木牌右上角；面板底部是任务滚动列表与「每日观看广告」页脚胶囊',
    'LeagueLevelPreview.prefab': '效果图关闭钮在木牌右上角；面板底部是等级滚动列表',
    'GMPanel.prefab': 'GM 调试面板沿用面板右上角关闭，原 gm_btn_close 已统一替换为 btn_close_red',
    'RallyListPopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「刷新列表 / 加载更多」两颗按钮占据',
    'AutoJoinPopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「开启自动加入」主按钮占据',
    'BigMapMonsterPopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「发起集结」主按钮占据',
    'BigMapInfoPopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「定位 / 攻打」两颗按钮占据',
    'RallyInviteAnswerPopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「拒绝 / 接受」两颗按钮占据',
    'RallyInvitePopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「一键招募 / 全部招募」两颗按钮占据',
    'RallyTeamPopup.prefab': '效果图关闭钮在木牌右上角（弹窗皮肤对齐 Mail）；面板底部被「自动加入 / 立即战斗」两颗按钮占据',
};

interface INode {
    __type__?: string;
    _name?: string;
    _parent?: { __id__: number };
    _children?: { __id__: number }[];
    _components?: { __id__: number }[];
    _active?: boolean;
    _lpos?: { x?: number; y?: number };
}

interface IComp {
    __type__?: string;
    node?: { __id__: number };
    _contentSize?: { width?: number; height?: number };
    _anchorPoint?: { x?: number; y?: number };
    _spriteFrame?: { __uuid__?: string };
    _string?: string;
}

function listPrefabs(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const abs = join(dir, entry.name);
        if (entry.isDirectory()) listPrefabs(abs, out);
        else if (entry.name.endsWith('.prefab')) out.push(abs.replace(/\\/g, '/'));
    }
    return out;
}

function compOf(objects: (INode | IComp)[], node: INode, type: string): IComp | null {
    for (const ref of node._components ?? []) {
        const comp = objects[ref.__id__] as IComp;
        if (comp.__type__ === type) return comp;
    }
    return null;
}

function sizeOf(objects: (INode | IComp)[], id: number): { w: number; h: number } {
    const comp = compOf(objects, objects[id] as INode, 'cc.UITransform');
    return { w: comp?._contentSize?.width ?? 0, h: comp?._contentSize?.height ?? 0 };
}

function anchorOf(objects: (INode | IComp)[], id: number): { x: number; y: number } {
    const comp = compOf(objects, objects[id] as INode, 'cc.UITransform');
    return { x: comp?._anchorPoint?.x ?? 0.5, y: comp?._anchorPoint?.y ?? 0.5 };
}

function parentOf(objects: (INode | IComp)[], id: number): number | null {
    return (objects[id] as INode)._parent?.__id__ ?? null;
}

function chainOf(objects: (INode | IComp)[], id: number): number[] {
    const out: number[] = [];
    let cursor: number | null = id;
    while (cursor !== null && (objects[cursor] as INode).__type__ === 'cc.Node') {
        out.push(cursor);
        cursor = parentOf(objects, cursor);
    }
    return out;
}

/** 节点 anchor 点的世界坐标（整条链无缩放/旋转，与 `close_button_unify.py` 同一口径）。 */
function anchorPointOf(objects: (INode | IComp)[], id: number): { x: number; y: number } {
    let x = 0;
    let y = 0;
    for (const node of chainOf(objects, id)) {
        const pos = (objects[node] as INode)._lpos;
        x += pos?.x ?? 0;
        y += pos?.y ?? 0;
    }
    return { x, y };
}

/** 节点渲染矩形：返回底边 y 与水平中心 x。 */
function boxOf(objects: (INode | IComp)[], id: number): { bottom: number; centerX: number } {
    const point = anchorPointOf(objects, id);
    const size = sizeOf(objects, id);
    const anchor = anchorOf(objects, id);
    return { bottom: point.y - size.h * anchor.y, centerX: point.x + size.w * (0.5 - anchor.x) };
}

function isFullScreen(objects: (INode | IComp)[], id: number): boolean {
    const size = sizeOf(objects, id);
    return size.w >= 720 * 0.9 && size.h >= 1280 * 0.9;
}

/** 按钮所属弹窗的「面板」：第一个非全屏的非根祖先；没有就取根下面积最大的非全屏兄弟。 */
function panelOf(objects: (INode | IComp)[], closeId: number): number | null {
    const chain = chainOf(objects, closeId);
    const root = chain[chain.length - 1];
    for (const node of chain.slice(1)) {
        if (node === root) break;
        if (!isFullScreen(objects, node)) return node;
    }
    let best: number | null = null;
    let area = -1;
    for (const child of (objects[root] as INode)._children ?? []) {
        const id = child.__id__;
        if (id === closeId || isFullScreen(objects, id)) continue;
        const size = sizeOf(objects, id);
        if (size.w * size.h > area) {
            best = id;
            area = size.w * size.h;
        }
    }
    return best;
}

/** 关闭按钮自己的主视觉 Sprite：自身优先，其次第一个激活子节点。 */
function visualFrameOf(objects: (INode | IComp)[], closeId: number): string | null {
    const self = compOf(objects, objects[closeId] as INode, 'cc.Sprite');
    if (self) return self._spriteFrame?.__uuid__ ?? null;
    for (const child of (objects[closeId] as INode)._children ?? []) {
        const node = objects[child.__id__] as INode;
        if (node._active === false) continue;
        const sprite = compOf(objects, node, 'cc.Sprite');
        if (sprite) return sprite._spriteFrame?.__uuid__ ?? null;
    }
    return null;
}

const prefabs = listPrefabs(ASSETS);

test('所有弹窗的关闭按钮都是红色圆 X（64×64），贴面板底边下方居中', () => {
    const bad: string[] = [];
    for (const path of prefabs) {
        const raw = readFileSync(path, 'utf8');
        // 先按文本粗筛：绝大多数 prefab 没有关闭按钮，没必要都 JSON.parse
        if (!/"Close/.test(raw) && !/"BtnClose/.test(raw) && !/"btn_close/.test(raw)) continue;
        const objects = JSON.parse(raw) as (INode | IComp)[];
        const file = path.slice(path.lastIndexOf('/') + 1);
        for (let id = 0; id < objects.length; id++) {
            const node = objects[id] as INode;
            if (node.__type__ !== 'cc.Node') continue;
            const name = node._name ?? '';
            if (!CLOSE_NAMES.test(name)) continue;
            const key = `${file}::${name}`;
            if (file in SKIP) continue;

            const frame = visualFrameOf(objects, id);
            if (frame !== RED_FRAME) bad.push(`${key} 贴图不是 btn_close_red（${frame}）`);
            const size = sizeOf(objects, id);
            if (size.w !== BTN || size.h !== BTN) bad.push(`${key} 尺寸是 ${size.w}×${size.h}，应为 ${BTN}×${BTN}`);

            if (file in KEEP_POSITION) continue;
            const panel = panelOf(objects, id);
            if (panel === null) continue;
            const box = boxOf(objects, panel);
            const mine = boxOf(objects, id);
            // 基金是全屏页，Header 用 TOP | HC 固定在视窗顶部，底边是滚动列表的起点。
            // 固定校验右上角相对标题栏的两个边距，防止误移到列表内。
            const header = file === 'Fund.prefab' && (objects[panel] as INode)._name === 'Header';
            if (header) {
                const widget = compOf(objects, objects[panel] as INode, 'cc.Widget');
                assert.equal(widget?._alignFlags, 17);
                assert.equal(widget?._top, 0);
                assert.deepEqual(node._lpos, { __type__: 'cc.Vec3', x: 274, y: 191, z: 0 });
            }
            const expectY = header ? box.bottom + 434 : box.bottom - GAP - BTN / 2;
            const actualY = mine.bottom + size.h / 2;
            if (Math.abs(actualY - expectY) > 1.5) {
                bad.push(`${key} 中心 y=${actualY.toFixed(1)}，应贴面板底边下方（${expectY.toFixed(1)}）`);
            }
            if (Math.abs(mine.centerX - box.centerX - (header ? 274 : 0)) > 1.5) {
                bad.push(`${key} 水平没居中（x=${mine.centerX.toFixed(1)}，面板中心 ${box.centerX.toFixed(1)}）`);
            }
        }
    }
    assert.deepEqual(bad, [], '关闭按钮必须统一成红色圆 X、贴面板底边下方居中（见规范 §187）');
});

/** 框贴图 `image/main/panel/levelinfo/frame.png`：九宫 border=16，但米色从第 5 行就开始了。 */
const FRAME_ART_INSET = 5;
/** 名字底边到 Mask 边、到框线、到下方按钮的最小留白。 */
const NAME_PAD = 8;

/**
 * 异步据点弹窗「战斗奖励」：宝箱名必须整行露出来（2026-12-14 第 204 批，用户第二次提）。
 *
 * 上一次只把 `RewardSlots` 从 96 拉到 124 就以为够了 —— 漏了**虚拟列表的自适应居中**：
 * `autoCenter` 在内容比视窗矮时把整行下移 `(V - 格子高) / 2`，视窗每加 1px，名字只挪 0.5px，
 * 所以「96 + 20 = 116」这条算法从头就是错的，124 仍然差 4px（截图里就是被横着切掉一条）。
 *
 * 正确口径（全部从 prefab / `RewardItem` 实测推理，别写死数字）：
 *   名字底边 = 视窗顶 − (视窗高 / 2 + 名字伸出格子的量)
 *   ⇒ Mask 边要再低 `NAME_PAD`；框线（米色下沿）也要再低 `NAME_PAD`；两颗按钮不能顶到框。
 */
test('异步据点弹窗：战斗奖励栏拉高到能露出宝箱名（按列表自适应居中的真实落点算）', () => {
    const objects = JSON.parse(readFileSync(assetPath('ui/territory/BigMapPlayerLevelPanel.prefab'), 'utf8')) as (INode | IComp)[];
    const find = (name: string) => objects.findIndex((object) => (object as INode).__type__ === 'cc.Node'
        && (object as INode)._name === name);
    const slots = find('RewardSlots');
    const content = find('content');
    const frame2 = find('Frame2');
    assert.ok(slots > 0 && content > 0 && frame2 > 0, 'RewardSlots / content / Frame2 必须都在 prefab 里');

    // 奖励格：格子高 + 名字（`Rate`）挂格心下方多深（|y| + 自身半高）
    const item = JSON.parse(readFileSync(assetPath('ui/common/RewardItem.prefab'), 'utf8')) as (INode | IComp)[];
    const itemRoot = item.findIndex((object) => (object as INode).__type__ === 'cc.Node');
    const rate = item.findIndex((object) => (object as INode)._name === 'Rate');
    assert.ok(itemRoot >= 0 && rate >= 0, 'RewardItem 必须还是「格子 + Rate 名字」这一套');
    const cellH = sizeOf(item, itemRoot).h;
    const hang = Math.abs((item[rate] as INode)._lpos?.y ?? 0) + sizeOf(item, rate).h / 2;

    const list = compOf(objects, objects[slots] as INode, '544earF5qRLB4JTuTnSr11+');
    assert.ok(list, 'RewardSlots 必须挂 VirtualScrollView');
    assert.equal((list as unknown as { autoCenter?: boolean }).autoCenter, true,
        '这条算式的前提就是 autoCenter —— 关掉它奖励格会缩到框顶、压住「战斗奖励」标签');

    const viewTop = anchorPointOf(objects, slots).y;
    const viewH = sizeOf(objects, slots).h;
    assert.ok(sizeOf(objects, content).h >= viewH, 'content 不能比视窗矮，否则内容被 Mask 直接切掉');
    const nameBottom = viewTop - (viewH / 2 + hang);
    const maskBottom = boxOf(objects, slots).bottom;
    assert.ok(nameBottom - maskBottom >= NAME_PAD,
        `宝箱名底边 ${nameBottom.toFixed(1)} 距 Mask 边 ${maskBottom.toFixed(1)} 不足 ${NAME_PAD}px：名字会被裁掉下半截`);

    const frameBottom = boxOf(objects, frame2).bottom;
    assert.ok(frameBottom + FRAME_ART_INSET <= nameBottom - NAME_PAD,
        `宝箱名底边 ${nameBottom.toFixed(1)} 压到框线（米色下沿 ${(frameBottom + FRAME_ART_INSET).toFixed(1)}）上了`);

    for (const name of ['BtnSecondary', 'BtnPrimary']) {
        const id = find(name);
        assert.ok(id > 0, `缺 ${name}`);
        const btnTop = boxOf(objects, id).bottom + sizeOf(objects, id).h;
        assert.ok(btnTop <= frameBottom - NAME_PAD,
            `${name} 顶边 ${btnTop.toFixed(1)} 顶到奖励框底边 ${frameBottom.toFixed(1)}，两颗按钮要跟着奖励栏一起下移`);
    }
});
