/**
 * 领地宝箱开启奖励页（设计稿 720×1610，全屏弹窗）。
 *
 * 由 MainTerritoryMap.presentChestRewards 进入，承载整箱全部奖励，
 * 卡序沿用 sortRewardEntries，货币显示 +N、道具显示 X1。
 * 页面挂在 Popup 普通层，入场为底图淡入、宝箱弹入、卡片逐个打印（0.08s 一张、生成带柔光），
 * 「跳过>>」是唯一的提前收尾入口；打印中不给「点击关闭」（第二下点击会把逐张序列抹平）。
 */
import {
    _decorator,
    Button,
    CCFloat,
    CCInteger,
    instantiate,
    Label,
    Layout,
    Node,
    Sprite,
    SpriteFrame,
    UIOpacity,
    UITransform,
    Widget,
} from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { TerritoryUiEvent } from '../application/TerritoryEvents';
import { bundleForPath } from '../../../core/asset/BundleCatalog';
import { PopupBase, type PopupOpenContext } from '../../../framework/ui/PopupBase';
import { spriteFramePathOf } from '../../ArtPaths';
import { loadRewardGoodsTables, type IRewardGoodsTables } from '../../showReward/RewardFrames';
import { parseCmdGoodsList, rewardEntryOf, sortRewardEntries, type IShowRewardEntry as IRewardEntry } from '../../common/RewardEntries';
import { TERRITORY_TEXTS } from '../model/TerritoryTexts';
import {
    CHEST_OPEN_MIN_ROW_SPACING,
    CHEST_OPEN_REVEAL,
    chestOpenCardVisualOf,
    chestOpenChestVisualOf,
    chestOpenCountTextOf,
    chestOpenGridPlanOf,
    chestOpenRevealDoneSecondsOf,
    chestOpenRowsOf,
    chestOpenSkipAlphaOf,
} from './TerritoryChestOpenLayout';
import { TerritoryChestOpenCard } from './TerritoryChestOpenCard';
import { TerritoryChestOpenRow } from './TerritoryChestOpenRow';
import { chestOpenArtPathOf, chestOpenCardFrameNameOf, chestOpenGlowFallbackPathOf, chestOpenGlowPathOf } from './TerritoryChestOpenArt';

const { ccclass, property } = _decorator;

/** 打开参数：`{ goods: [{resId, number}] }`（与 `CmdGoods` 同形，`parseCmdGoodsList` 会归一化）。 */
export interface ITerritoryChestOpenUserData {
    readonly goods?: readonly unknown[];
}

@ccclass('TerritoryChestOpenPage')
export class TerritoryChestOpenPage extends PopupBase {
    static prefabPath = 'ui/territory/TerritoryChestOpen';

    @property({ type: UIOpacity, tooltip: '全屏底图（入场淡入）' })
    bgOpacity: UIOpacity = null!;

    @property({ type: Node, tooltip: '卡片容器（锚点 0.5/1，Widget 定边距，Layout 纵向排列）' })
    cardsRoot: Node = null!;

    @property({ type: Node, tooltip: '卡片行模板（保持 inactive；横向 Layout 排卡片）' })
    rowTemplate: Node = null!;

    @property({ type: Node, tooltip: '卡片模板（保持 inactive，运行时 instantiate）' })
    cardTemplate: Node = null!;

    @property({ type: CCInteger, tooltip: '每行卡数（prefab 栅格列数）' })
    gridColumns = 0;

    @property({ type: CCFloat, tooltip: '卡片区缩放下限（prefab 配置，避免继续压到宝箱）' })
    gridMinScale = 0;

    @property({ type: CCFloat, tooltip: '卡片区底与宝箱顶的留白（prefab 配置）' })
    gridBottomGap = 0;

    @property({ type: Node, tooltip: '开启态宝箱（Widget 贴底对齐）' })
    chestNode: Node = null!;

    @property({ type: UIOpacity, tooltip: '宝箱透明度（入场弹入）' })
    chestOpacity: UIOpacity = null!;

    @property({ type: Button, tooltip: '左上「跳过>>」（NONE，target=null）' })
    skipButton: Button = null!;

    @property({ type: UIOpacity, tooltip: '「跳过」透明度（入场淡入后常驻）' })
    skipOpacity: UIOpacity = null!;

    @property({ type: Button, tooltip: '底部「点击关闭」（NONE，target=null）' })
    closeButton: Button = null!;

    @property({ type: Label, tooltip: '跳过文案（运营改字改这里；缺省取 TerritoryTexts）' })
    skipLabel: Label = null!;

    @property({ type: Label, tooltip: '关闭文案（运营改字改这里；缺省取 TerritoryTexts）' })
    closeLabel: Label = null!;

    @property({ type: UITransform, tooltip: '根节点 UITransform' })
    rootTransform: UITransform = null!;

    @property({ type: Layout, tooltip: '卡片区纵向 Layout' })
    cardsLayout: Layout = null!;

    @property({ type: Widget, tooltip: '卡片区 Widget' })
    cardsWidget: Widget = null!;

    @property({ type: UITransform, tooltip: '卡片模板 UITransform' })
    cardTemplateTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: '宝箱 Sprite' })
    chestSprite: Sprite = null!;

    @property({ type: UITransform, tooltip: '宝箱 UITransform' })
    chestTransform: UITransform = null!;

    @property({ type: Widget, tooltip: '宝箱 Widget' })
    chestWidget: Widget = null!;

    /** 本次铺出来的卡（克隆体），关闭时统一销毁。 */
    private readonly _cards: TerritoryChestOpenCard[] = [];
    /** 本次铺出来的行（克隆体），销毁行时连带销毁卡。 */
    private readonly _rows: TerritoryChestOpenRow[] = [];
    /** 由开始时间计算的动画进度，不回读节点状态。 */
    private _revealElapsed = 0;
    private _revealStartedAt = 0;
    private _waitingToOpen = false;
    private _entries: readonly IRewardEntry[] = [];
    private openedChestFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '待开启的闭合金属箱' })
    closedChestFrame: SpriteFrame = null!;

    private _revealPlaying = false;
    private _revealDone = false;
    private _prepared: {
        readonly entries: readonly IRewardEntry[];
        readonly icons: readonly (SpriteFrame | null)[];
        readonly frames: ReadonlyMap<string, SpriteFrame | null>;
        readonly tables: IRewardGoodsTables;
        /** 卡后柔光（「获得奖励」同款 `sr_glow`）；`null` = 没取到，卡片保留 prefab 的首包柔光点。 */
        readonly glow: SpriteFrame | null;
    } | null = null;

    protected onInit(): void {
        this.openedChestFrame = this.chestSprite.spriteFrame;
        this.chestNode.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.skipLabel.string = TERRITORY_TEXTS.chestOpenSkip;
        this.closeLabel.string = TERRITORY_TEXTS.chestOpenClose;
        this.cardTemplate.active = false;
        this.rowTemplate.active = false;
        this.skipButton.node.on(Button.EventType.CLICK, this.onSkipClick, this);
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseClick, this);
    }

    protected async onOpen(userData?: unknown, context?: PopupOpenContext): Promise<void> {
        this.clearCards();
        this.resetRevealState();

        const rawGoods = userData && typeof userData === 'object'
            ? (userData as ITerritoryChestOpenUserData).goods
            : undefined;
        const goods = parseCmdGoodsList(rawGoods);
        if (!goods.length) {
            this.close();
            return;
        }

        const tables = await loadRewardGoodsTables(this.configs);
        if (!context || context.cancelled) return;
        const rawEntries: ReturnType<typeof rewardEntryOf>[] = [];
        for (let i = 0; i < goods.length; i++) {
            rawEntries.push(rewardEntryOf(goods[i], tables.items, tables.resources, tables.gems));
        }
        const entries = sortRewardEntries(rawEntries);
        const frames = await this.loadCardFrames(entries);
        // 柔光与图标并行：两条都在等美术，串起来等于让入场动画晚一档起播。
        const glowPromise = this.loadGlowFrame();
        const iconPromises: Promise<SpriteFrame | null>[] = [];
        for (let i = 0; i < entries.length; i++) {
            iconPromises.push(this.loadIcon(entries[i]));
        }
        const icons = await Promise.all(iconPromises);
        const glow = await glowPromise;
        if (!context || context.cancelled) return;
        this._prepared = { entries, icons, frames, tables, glow };
    }

    /** 首帧 Widget 对齐就绪后由框架调用：排卡时需读取真实屏高做短屏缩放兜底。 */
    protected onViewReady(): void {
        const prepared = this._prepared;
        if (!prepared) return;
        this._prepared = null;
        this.presentCards(prepared.entries, prepared.icons, prepared.frames, prepared.tables, prepared.glow);
        this._entries = prepared.entries;
        this._waitingToOpen = true;
        this.bgOpacity.opacity = 255;
        this.chestNode.active = true;
        this.chestOpacity.opacity = 255;
        this.applyChestFrame(this.closedChestFrame);
        this.cardsRoot.active = false;
        this.skipButton.node.active = true;
        this.skipOpacity.opacity = 255;
        this.closeButton.node.active = true;
        this.closeLabel.string = TERRITORY_TEXTS.chestOpenClaim;
    }

    protected onClose(): void {
        this._prepared = null;
        this._waitingToOpen = false;
        this._entries = [];
        this._revealPlaying = false;
        this._revealDone = true;
        this.clearCards();
    }

    /**
     * 入场期间点空白 = 开始揭晓（还是关不掉窗）。
     *
     * 🔴 逐张打印期间**不响应空白**：一条 0.08s 的打印序列只要被第二下点击收尾，
     * 玩家看到的就是「所有卡一起出现」。收尾只留给左上角「跳过>>」这颗显式按钮。
     */
    protected canCloseOnBlank(): boolean {
        if (!this._entries.length) return false;
        if (this._waitingToOpen) {
            this.startReveal();
            return false;
        }
        return this._revealDone;
    }

    /**
     * 只写节点、不做业务。
     *
     * 不在这里加载资源 / 查表 / 建节点：入场只有 0.6~0.8 秒，每帧 new 数组或查全局配置
     * 都会把这段动画拖成掉帧（见 `docs` 的 render 幂等与 update 纪律）。
     */
    protected update(dt: number): void {
        if (!this._revealPlaying || this.isCovered) return;
        this._revealElapsed = (performance.now() - this._revealStartedAt) / 1000;
        this.applyReveal();
        if (this._revealElapsed >= chestOpenRevealDoneSecondsOf(this._cards.length)) this.finishReveal();
    }

    // ============================================================
    // 数据 → 卡片
    // ============================================================

    /** 品质卡框按品质去重后各加载一次（4 档最多 4 次）。 */
    private async loadCardFrames(entries: readonly IRewardEntry[]): Promise<Map<string, SpriteFrame | null>> {
        const names = new Set<string>();
        for (const entry of entries) names.add(chestOpenCardFrameNameOf(entry.quality));
        const frames = new Map<string, SpriteFrame | null>();
        await Promise.all(Array.from(names, async (name) => {
            const path = chestOpenArtPathOf(name);
            frames.set(name, await this.loadFrame(path));
        }));
        return frames;
    }

    private loadFrame(path: string): Promise<SpriteFrame | null> {
        return this.assets.load(path, SpriteFrame)
            .catch((error: unknown) => {
                console.warn('[TerritoryChestOpenPage] 卡框加载失败：' + path, error);
                return null;
            });
    }

    private loadIcon(entry: IRewardEntry): Promise<SpriteFrame | null> {
        const path = entry.iconPath;
        if (!path) return Promise.resolve(null);
        return this.assets.load(spriteFramePathOf(path), SpriteFrame, { bundle: bundleForPath(path) })
            .catch((error: unknown) => {
                console.warn('[TerritoryChestOpenPage] 奖励图标加载失败：' + path, error);
                return null;
            });
    }

    /**
     * 卡后柔光（2026-12-08 第 159 批）：优先「获得奖励」弹窗那张 `sr_glow`。
     *
     * 🔴 它在 **main-pages 分包**，必须带 `bundleForPath()` 路由（prefab 里直接挂它的 uuid
     * 在真机上解析不到）；取不到就退回首包那张 `cu_star_01` 柔光点 —— 小一号，但不是没光。
     */
    private async loadGlowFrame(): Promise<SpriteFrame | null> {
        const path = chestOpenGlowPathOf();
        const frame = await this.assets.load(path, SpriteFrame, { bundle: bundleForPath(path) })
            .catch((error: unknown) => {
                console.warn('[TerritoryChestOpenPage] 柔光贴图加载失败（退回首包柔光点）：' + path, error);
                return null;
            });
        if (frame) return frame;
        return this.assets.load(chestOpenGlowFallbackPathOf(), SpriteFrame)
            .catch(() => null);
    }

    private presentCards(
        entries: readonly IRewardEntry[],
        icons: readonly (SpriteFrame | null)[],
        frames: ReadonlyMap<string, SpriteFrame | null>,
        tables: IRewardGoodsTables,
        glow: SpriteFrame | null,
    ): void {
        const columns = Math.max(1, this.gridColumns);
        const rows = chestOpenRowsOf(entries.length, columns);
        const cardsLayout = this.cardsLayout;
        // onLoad 和 Layout 需要激活的父节点；同一帧铺完后由待开启状态隐藏，不会提前露卡。
        this.cardsRoot.active = true;
        this.cardsRoot.setScale(1, 1, 1);

        for (let rowIndex = 0; rowIndex < rows; rowIndex++) {
            const rowNode = instantiate(this.rowTemplate);
            const row = rowNode.getComponent(TerritoryChestOpenRow);
            row.mount(this.cardsRoot);
            this._rows.push(row);

            const rowStart = rowIndex * columns;
            const rowEnd = Math.min(entries.length, rowStart + columns);
            for (let index = rowStart; index < rowEnd; index++) {
                const node = instantiate(this.cardTemplate);
                row.addCard(node);
                const card = node.getComponent(TerritoryChestOpenCard);
                card.applyGlowFrame(glow);
                const entry = entries[index];
                card.render(
                    frames.get(chestOpenCardFrameNameOf(entry.quality)) ?? null,
                    icons[index],
                    chestOpenCountTextOf(entry.number, chestOpenIsCurrency(tables, entry.resId)),
                );
                this._cards.push(card);
            }

            // 行内卡片数决定本行宽度：横向 Layout 会按子节点重排，并让不足一行的卡居中。
            row.updateLayout();
        }

        // 行数决定卡片区高度：纵向 Layout 会按行节点重排。
        cardsLayout.updateLayout();

        // 排卡方案：**先压行距、压不动才缩卡**（判据见 `chestOpenGridPlanOf`）。
        // 🔴 内容高必须自己按「行数 × 卡高 + 行距」算，不能读 `cardsRoot` 的 UITransform：
        //    `Layout` 的 CONTAINER 收高不保证在 `updateLayout()` 同步落盘，读到的还是 prefab 的 401，
        //    于是 `scale = 564/401 > 1` 被夹成 1 ⇒ 3 行原尺寸铺出来正好压在宝箱上。
        const cardHeight = this.templateHeight();
        const authoredSpacing = cardsLayout.spacingY;
        const plan = chestOpenGridPlanOf(
            rows,
            cardHeight,
            this.availableGridHeight(this.rootHeight()),
            authoredSpacing,
            CHEST_OPEN_MIN_ROW_SPACING,
            this.gridMinScale > 0 ? this.gridMinScale : 1,
        );
        if (cardsLayout.spacingY !== plan.spacing) {
            cardsLayout.spacingY = plan.spacing;
            cardsLayout.updateLayout();
        }
        this.cardsRoot.setScale(plan.scale, plan.scale, 1);

        // Layout 排完再取动画基准：节点位置是 prefab 的最终位置，运行时只叠加临时偏移。
        for (const card of this._cards) card.captureBase();

        // 模板永远保持 inactive：它是「蓝图」，铺完就藏起来（否则编辑器/预览里会多一张空卡）。
        this.cardTemplate.active = false;
        this.rowTemplate.active = false;
    }

    /** 卡片模板高（= prefab 里那张卡的最终尺寸；取不到时按 185 兜底）。 */
    private templateHeight(): number {
        const transform = this.cardTemplateTransform;
        return transform && transform.height > 0 ? transform.height : 185;
    }

    /** 页面根节点高（= 全屏；Widget 对齐后由框架写入）。 */
    private rootHeight(): number {
        return this.rootTransform ? this.rootTransform.height : 0;
    }

    /** 卡片区底到宝箱顶之间可用于排卡的高度（全部来自 prefab 的 Widget/尺寸）。 */
    private availableGridHeight(rootHeight: number): number {
        return rootHeight - this.cardsWidget.top - this.chestWidget.bottom - this.chestTransform.height - this.gridBottomGap;
    }

    // ============================================================
    // 入场动画
    // ============================================================

    private applyChestFrame(frame: SpriteFrame | null): void {
        if (!frame || this.chestSprite.spriteFrame === frame) return;
        this.chestSprite.spriteFrame = frame;
        const size = frame.originalSize;
        if (size && size.width > 0 && size.height > 0) {
            const ui = this.chestTransform;
            ui.setContentSize(ui.width, ui.width * size.height / size.width);
        }
        this.chestWidget.updateAlignment();
    }

    private resetRevealState(): void {
        this._prepared = null;
        this._revealElapsed = 0;
        this._revealPlaying = false;
        this._revealDone = false;
        this._entries = [];
        this._waitingToOpen = false;
        this.cardsRoot.active = false;
        this.bgOpacity.opacity = 0;
        this.chestNode.active = false;
        this.chestOpacity.opacity = 0;
        this.skipOpacity.opacity = 0;
        this.skipButton.node.active = false;
        this.closeButton.node.active = false;
    }

    private startReveal(): void {
        this._waitingToOpen = false;
        this.cardsRoot.active = true;
        this._revealStartedAt = performance.now();
        this.chestNode.active = true;
        this.skipButton.node.active = true;
        // 打印序列期间不给「关闭」：那颗按钮的文字一变成「点击关闭」，玩家第二下就会把
        // 整段逐张序列当场抹成终态（截图里「卡全在、没有过程」就是这么来的）。
        this.closeButton.node.active = false;
        this._revealElapsed = 0;
        this._revealDone = false;
        this._revealPlaying = true;
        this.applyReveal();
    }

    /** 按当前时钟把所有节点写到对应状态（幂等；`elapsed = 0` 也走这里，避免闪一帧静止态）。 */
    private applyReveal(): void {
        const elapsed = this._revealElapsed;
        this.bgOpacity.opacity = 255;
        this.applyChestFrame(elapsed < CHEST_OPEN_REVEAL.cardDelay
            ? this.closedChestFrame : this.openedChestFrame);

        const chest = chestOpenChestVisualOf(elapsed);
        this.chestNode.setScale(chest.scale, chest.scale, 1);
        this.chestOpacity.opacity = chest.opacity;

        for (let index = 0; index < this._cards.length; index++) {
            this._cards[index].applyReveal(chestOpenCardVisualOf(elapsed, index));
        }

        this.skipOpacity.opacity = Math.round(255 * chestOpenSkipAlphaOf(elapsed));
    }

    /** 收起动画并落到设计稿静止态（跳过 / 播完都走这里）。「跳过」常驻，关闭按钮此时才放出来。 */
    private finishReveal(): void {
        if (this._revealDone) return;
        this._revealDone = true;
        this._revealPlaying = false;
        this._revealElapsed = chestOpenRevealDoneSecondsOf(this._cards.length);
        this.bgOpacity.opacity = 255;
        this.applyChestFrame(this.openedChestFrame);
        this.chestNode.setScale(1, 1, 1);
        this.chestOpacity.opacity = 255;
        for (const card of this._cards) card.settle();
        this.skipButton.node.active = true;
        this.skipOpacity.opacity = 255;
        this.closeLabel.string = TERRITORY_TEXTS.chestOpenClose;
        this.closeButton.node.active = true;
        EventMgr.instance.emit(TerritoryUiEvent.ChestRevealed, { entries: this._entries }, this);
    }

    /** 入场期间 = 直接落静止态；已静止 = 等同于关闭（按钮不留死状态）。 */
    private onSkipClick(): void {
        if (this._waitingToOpen) this.startReveal();
        if (this._revealDone) {
            this.closeByButton();
            return;
        }
        this.finishReveal();
    }

    /** 入场期间 = 开始揭晓；逐张打印期间不插队收尾；已播完 = 关闭。 */
    private onCloseClick(): void {
        if (this._waitingToOpen) {
            this.startReveal();
            return;
        }
        // 🔴 打印中只许「跳过>>」收尾：连点箱子 / 关闭不能把逐张序列抹成一次性全出。
        if (!this._revealDone) return;
        this.closeByButton();
    }

    private clearCards(): void {
        for (const row of this._rows) row.dispose();
        this._rows.length = 0;
        this._cards.length = 0;
        this.cardsRoot.setScale(1, 1, 1);
        this.cardTemplate.active = false;
        this.rowTemplate.active = false;
    }
}

/**
 * 这条奖励是不是「货币」——决定数量写 `+N` 还是 `XN`。
 *
 * `roleProperty`（resId 1~17）与 `item`（resId 10xxx）id 段不重叠，所以「货币表查得到、
 * 道具表查不到」就足够；两边都命中时按 `item`（`rewardEntryOf` 也是 item 优先）。
 */
function chestOpenIsCurrency(
    tables: IRewardGoodsTables,
    resId: number,
): boolean {
    return tables.resources.has(resId) && !tables.items.has(resId);
}
