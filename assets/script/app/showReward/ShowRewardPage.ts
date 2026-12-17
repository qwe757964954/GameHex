import { _decorator, Label, Node, Tween, tween, UITransform, Vec3 } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { FW } from '../../framework/FW';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { ShowRewardItem } from './ShowRewardItem';
import { SHOW_REWARD_TEXTS, showRewardSoundKey } from './ShowRewardTexts';
import { loadRewardGoodsTables } from './RewardFrames';
import {
    framesToSeconds,
    staggerSecondsOf,
} from './ShowRewardTable';
import { parseCmdGoodsList, rewardEntryOf, sortRewardEntries, type ICmdGoodsLike, type IShowRewardEntry as IRewardEntry } from '../common/RewardEntries';

const { ccclass, property } = _decorator;

/** 打开参数。 */
export interface IShowRewardParams {
    /** 奖励明细（CmdGoods[] 口径，number 为 uint64 可能是 Long）；空 / 全解析不出 ⇒ 直接关窗。 */
    readonly goods?: readonly unknown[];
    /** 铜钱 / 金币奖励 ⇒ 换音效（老端 isGold）。 */
    readonly isGold?: boolean;
    readonly soundKey?: string;
}

/**
 * 「获得奖励」弹窗（老端 LayerShowReward）：底框 + 标题 + 5 列 × 两排半可视网格 + 屏幕底部提示。
 * 网格口径与对局结算的「通关奖励」区一致（5 列、列距 15、行距 18）：奖励多于一屏时由虚拟列表滚动查看。
 * 奖励明细由调用方经 userData.goods 传入，本类不发请求，查 item / roleProperty 两张表换展示数据。
 * 空奖励直接关窗（老端 log+unload；空弹窗比不弹糟）。
 * 有意偏离：不做关闭时「奖励飞向背包」动画，本工程无该全局系统，待统一补。
 */
@ccclass('ShowRewardPage')
export class ShowRewardPage extends PopupBase {
    /**
     * 预制体 resources 路径；目录名须与磁盘一致（热更新 zip 大小写敏感，写错真机才 load 失败）。
     */
    static prefabPath = 'ui/ShowReward/ShowReward';

    @property({ type: Node, tooltip: 'PanelBg：弹窗底（720×374 柔边底图，入场纵向弹入）' })
    panelBg: Node = null!;

    @property({ type: Node, tooltip: 'TitleRibbon：标题红绶带（延迟 3 帧弹入）' })
    titleRibbon: Node = null!;

    @property({ type: VirtualScrollView, tooltip: 'RewardGrid：奖励网格（FGUI list，视口 720×286 = 两排半）' })
    grid: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'HintLabel：屏幕底部提示文案（FGUI n11）' })
    hintLabel: Label = null!;

    /** 本次奖励（已排序）。 */
    private entries: IRewardEntry[] = [];
    /** 是否铜钱奖励（决定音效）。 */
    private isGold = false;
    private soundKey?: string;

    /** 已播过动画的数据下标：滚动复用槽位，不记账会重播；每次打开清空。 */
    private readonly playedAni = new Set<number>();
    /** 预制体里 RewardGrid 的原始 y（单行居中只临时抬视口，多行要回到这里）。 */
    private gridBaseY = 0;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        // Grid 回调只在这里绑一次，回调体按 dataIndex 现取 entries（捕获入参会永远显示第一屏）。
        this.grid.renderItemFn = (node: Node, dataIndex: number) => this.renderItem(node, dataIndex);
        this.gridBaseY = this.grid.node.position.y;
    }

    protected async onOpen(userData?: IShowRewardParams): Promise<void> {
        this.entries = [];
        this.playedAni.clear();
        this.isGold = !!userData?.isGold;
        // 起手态必须在任何 await 之前写好：弹窗节点在 onOpen 前已 active，
        // 若等查表 / 加载图（100ms+）后才缩，玩家会先看到一帧全尺寸面板与标题再弹回去。
        this.prepareEnterAnimation();

        const goods = parseCmdGoodsList(userData?.goods);
        if (goods.length === 0) {
            // 没有奖励可展示 ⇒ 直接收掉，不留空弹窗。
            this.close(PopupCloseReason.Manual);
            return;
        }

        const entries = await this.resolveEntries(goods);
        if (!this.alive) return;
        this.entries = sortRewardEntries(entries);
        this.soundKey = userData?.soundKey;
    }

    protected onViewReady(userData?: IShowRewardParams): void {
        this.present(userData?.soundKey);
    }

    protected onClose(_reason: PopupCloseReason): void {
        // 取消还没到点的错峰回调，并把槽位收干净：关窗后不留隐藏态 / 半截动画
        // （弹窗实例若被缓存复用，这些状态会直接带到下一次打开）。
        this.unscheduleAllCallbacks();
        this.grid.refreshList(0);
        this.entries = [];
        this.playedAni.clear();
        this.isGold = false;
        // 不做「奖励飞向背包」收尾动画，见类注释。
    }

    // ============================================================
    // 取数
    // ============================================================

    /**
     * CmdGoods[] → 展示数据。item（道具）与 roleProperty（货币）两支都要读，
     * 漏一支货币格只剩品质框、无图标（静默降级）。
     */
    private async resolveEntries(goods: readonly ICmdGoodsLike[]): Promise<IRewardEntry[]> {
        const tables = await loadRewardGoodsTables();
        return goods.map((one) => rewardEntryOf(one, tables.items, tables.resources, tables.gems));
    }

    // ============================================================
    // 铺界面
    // ============================================================

    private present(soundKey?: string): void {
        // 无条件写：实例会被复用。
        this.hintLabel.string = SHOW_REWARD_TEXTS.hint;

        this.centerSingleRowInPanel();
        this.grid.scrollToTop();
        this.grid.refreshList(this.entries.length);

        this.playEnterAnimation();

        // 音效（老端 init() 时播，不是 enter()）；未接线时静默丢弃。
        FW.playSound(soundKey ?? showRewardSoundKey(this.isGold));
    }

    /**
     * 只有一行奖励（条目数不超过一排列数）时，把网格视口整体抬到与框体 PanelBg 垂直居中。
     * 虚拟列表的 `autoCenter` 只在「视口内」居中，而 RewardGrid 视口顶边给标题绶带让了位
     * （视口中心比 PanelBg 中心低），单行就会落在框体下半；视口挪到「中心 = PanelBg 中心」后
     * autoCenter 自然居中。多行（以及一屏放不下的滚动）回到 prefab 原位，标题让位不动。
     */
    private centerSingleRowInPanel(): void {
        const node = this.grid.node;
        const viewportHeight = node.getComponent(UITransform).height;
        const singleRow = this.entries.length > 0 && this.entries.length <= this.grid.gridCount;
        // 视口锚点 (0,1)：节点 y 是顶边，中心 = y − 高/2；要中心落在 PanelBg 中心（节点中心锚点），顶边 = 中心 + 高/2。
        const y = singleRow ? this.panelBg.position.y + viewportHeight / 2 : this.gridBaseY;
        node.setPosition(node.position.x, y, node.position.z);
    }

    /**
     * 铺一格：render 铺数据；动画只播一次（playedAni 账本），已播过则直接摆到终态。
     */
    private renderItem(node: Node, dataIndex: number): void {
        const item = node.getComponent(ShowRewardItem);
        const sameEntry = item.dataIndex === dataIndex;
        item.dataIndex = dataIndex;

        const entry = this.entries[dataIndex];
        if (!entry) {
            // 空槽也走待播态：隐藏 + 起手态归位，别留下上一格的半截动画。
            item.prepareAppear();
            return;
        }

        //  品质 / 图标已在本页解析过（宝石走 `gem` + `gemQuality`），直通给公共格，避免它再查一遍。
        item.render({ resId: entry.resId, amount: entry.number, quality: entry.quality, iconPath: entry.iconPath });

        if (this.playedAni.has(dataIndex)) {
            // 同槽刷新保留正在播放的特效，换槽复用才恢复终态。
            if (!sameEntry) item.settle();
            return;
        }

        // 先隐藏：错峰等待期不许露出 0.2 倍的「小方块 + 全亮闪光」。
        item.prepareAppear();
        // 错峰 100×(index+1) ms（老端 toolSet.addDelay）；用 scheduleOnce，节点停 / 毁时会被取消。
        this.scheduleOnce(() => {
            if (!this.alive) return;
            // 错峰期间槽位可能已被复用 ⇒ 这一格由那一轮 renderItem 自己接管，旧回调别插手。
            if (item.dataIndex !== dataIndex) return;
            if (this.playedAni.has(dataIndex)) return;
            this.playedAni.add(dataIndex);
            // 列表管理槽位 active，appear 只恢复表现与动画。
            item.appear();
        }, staggerSecondsOf(dataIndex));
    }

    /**
     * 入场起手态（幂等）：面板 (1,0.3)、标题隐藏 (1,0.46)、底部提示隐藏，并停掉上一轮残留补间。
     *
     * 🔴 必须在 `onOpen` 的**第一个 await 之前**调用：弹窗节点在 onOpen 前已经 active，
     * 等查表 / 加载图再缩会先露出一帧全尺寸面板 + 标题，再弹回去 —— 看起来就是「飘 / 抖」。
     */
    private prepareEnterAnimation(): void {
        Tween.stopAllByTarget(this.panelBg);
        this.panelBg.setScale(1, 0.3, 1);
        Tween.stopAllByTarget(this.titleRibbon);
        this.titleRibbon.active = false;
        this.titleRibbon.setScale(1, 0.46, 1);
        const hint = this.hintLabel.node ?? null;
        if (hint) {
            Tween.stopAllByTarget(hint);
            hint.active = false;
        }
    }

    /**
     * 入场动画（FGUI t0，帧/60fps）：底框 0 帧 scale(1,0.3)、5 帧弹入；
     * 标题 3 帧、底部提示 4 帧出现。
     * 引擎坑：inactive 节点首次起 tween 会被 ActionManager 永久 paused，而激活动作写在
     * 同一 tween 的 call 里 ⇒ 死锁。正解：延迟用 scheduleOnce，先 active=true 再起 tween。
     */
    private playEnterAnimation(): void {
        this.prepareEnterAnimation();

        tween(this.panelBg)
            .to(framesToSeconds(5), { scale: new Vec3(1, 1, 1) }, { easing: 'quadOut' })
            .start();

        // 隐藏 + 延迟不能写成同一 tween 的 delay+call（见上方引擎坑）；scheduleOnce 到点先激活再起 tween。
        this.scheduleOnce(() => {
            if (!this.alive || !this.titleRibbon) return;
            this.titleRibbon.active = true;
            tween(this.titleRibbon)
                .to(framesToSeconds(5), { scale: new Vec3(1, 1, 1) }, { easing: 'quadOut' })
                .start();
        }, framesToSeconds(3));

        // n11 在 time=4 仅显示（无缩放），同样用 scheduleOnce。
        const hint = this.hintLabel.node ?? null;
        if (hint) {
            hint.active = false;
            this.scheduleOnce(() => {
                if (this.alive && hint.isValid) hint.active = true;
            }, framesToSeconds(4));
        }
    }

    // ============================================================
    // 只读状态（探针 / 单测用）
    // ============================================================

    /** 本次奖励条数。 */
    get rewardCount(): number {
        return this.entries.length;
    }

    /** 本次是否铜钱奖励。 */
    get goldReward(): boolean {
        return this.isGold;
    }

    /** 已播动画的奖励位个数（探针验「只播一次」）。 */
    get playedAnimationCount(): number {
        return this.playedAni.size;
    }

    /** 第 index 条奖励（探针核品质 / 图标）。 */
    entryAt(index: number): IRewardEntry | null {
        return this.entries[index] ?? null;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
