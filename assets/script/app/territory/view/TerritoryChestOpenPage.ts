import {
    _decorator,
    Button,
    CCFloat,
    CCInteger,
    game,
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
import { isResourceLoadCancelled } from '../../../core/asset/ResourceLoadQueue';
import { PopupBase, type PopupOpenContext } from '../../../framework/ui/PopupBase';
import { spriteFramePathOf } from '../../ArtPaths';
import { parseCmdGoodsList, loadRewardGoodsTables, rewardEntryOf, sortRewardEntries, type IRewardGoodsTables, type IShowRewardEntry as IRewardEntry } from '../../common/RewardEntries';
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

    private readonly _cards: TerritoryChestOpenCard[] = [];
    private readonly _rows: TerritoryChestOpenRow[] = [];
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
            rawEntries.push(rewardEntryOf(goods[i], tables.items, tables.resources, tables.gems, tables.equips));
        }
        const entries = sortRewardEntries(rawEntries);
        const frames = await this.loadCardFrames(entries);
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

    protected canCloseOnBlank(): boolean {
        if (!this._entries.length) return false;
        if (this._waitingToOpen) {
            this.startReveal();
            return false;
        }
        return this._revealDone;
    }

    protected update(dt: number): void {
        if (!this._revealPlaying || this.isCovered) return;
        this._revealElapsed = (game.totalTime - this._revealStartedAt) / 1000;
        this.applyReveal();
        if (this._revealElapsed >= chestOpenRevealDoneSecondsOf(this._cards.length)) this.finishReveal();
    }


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
                if (isResourceLoadCancelled(error)) throw error;
                console.warn('[TerritoryChestOpenPage] 卡框加载失败：' + path, error);
                return null;
            });
    }

    private loadIcon(entry: IRewardEntry): Promise<SpriteFrame | null> {
        const path = entry.iconPath;
        if (!path) return Promise.resolve(null);
        return this.assets.load(spriteFramePathOf(path), SpriteFrame, { bundle: bundleForPath(path) })
            .catch((error: unknown) => {
                if (isResourceLoadCancelled(error)) throw error;
                console.warn('[TerritoryChestOpenPage] 奖励图标加载失败：' + path, error);
                return null;
            });
    }

    private async loadGlowFrame(): Promise<SpriteFrame | null> {
        const path = chestOpenGlowPathOf();
        const frame = await this.assets.load(path, SpriteFrame, { bundle: bundleForPath(path) })
            .catch((error: unknown) => {
                if (isResourceLoadCancelled(error)) throw error;
                console.warn('[TerritoryChestOpenPage] 柔光贴图加载失败（退回首包柔光点）：' + path, error);
                return null;
            });
        if (frame) return frame;
        return this.assets.load(chestOpenGlowFallbackPathOf(), SpriteFrame)
            .catch((error: unknown) => {
                if (isResourceLoadCancelled(error)) throw error;
                return null;
            });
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

            row.updateLayout();
        }

        cardsLayout.updateLayout();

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

        for (const card of this._cards) card.captureBase();

        this.cardTemplate.active = false;
        this.rowTemplate.active = false;
    }

    private templateHeight(): number {
        const transform = this.cardTemplateTransform;
        return transform && transform.height > 0 ? transform.height : 185;
    }

    private rootHeight(): number {
        return this.rootTransform ? this.rootTransform.height : 0;
    }

    private availableGridHeight(rootHeight: number): number {
        return rootHeight - this.cardsWidget.top - this.chestWidget.bottom - this.chestTransform.height - this.gridBottomGap;
    }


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
        this._revealStartedAt = game.totalTime;
        this.chestNode.active = true;
        this.skipButton.node.active = true;
        this.closeButton.node.active = false;
        this._revealElapsed = 0;
        this._revealDone = false;
        this._revealPlaying = true;
        this.applyReveal();
    }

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

    private onSkipClick(): void {
        if (this._waitingToOpen) this.startReveal();
        if (this._revealDone) {
            this.closeByButton();
            return;
        }
        this.finishReveal();
    }

    private onCloseClick(): void {
        if (this._waitingToOpen) {
            this.startReveal();
            return;
        }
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

function chestOpenIsCurrency(
    tables: IRewardGoodsTables,
    resId: number,
): boolean {
    return tables.resources.has(resId) && !tables.items.has(resId);
}
