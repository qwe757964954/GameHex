import {
    _decorator,
    Button,
    Color,
    Label,
    Node,
    Prefab,
    Sprite,
    SpriteFrame,
} from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import type { ICardArtConfig } from './CardArtConfig';
import { cardArtProvider } from './CardArtProvider';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { ZCDeckCard } from './CardLineupTypes';
import {
    tallyDeckClasses,
    ZC_CARD_CLASSES,
    ZCCardTallyKind,
} from './CardLineupTypes';
import { CardPopupEvent, LineupBoardIntent } from './CardPopupEvents';
import type { LineupBoardPresentation } from './CardPresentations';
import { CardUnitPreviewAssets } from './CardUnitPreviewAssets';
import { LineupBoardCard, type IBoardCardHost, type ZCBoardCardFrames } from './LineupBoardCard';
import { LineupBoardClassItem } from './LineupBoardClassItem';
import { LineupBoardSlot } from './LineupBoardSlot';

const { ccclass, property } = _decorator;

/** 图未到达时的空图占位。 */
const EMPTY_BOARD_CARD_FRAMES: ZCBoardCardFrames = { frame: null, hero: null, badge: null };

/**
 * 布阵弹窗，盖在卡牌阵容页上。
 *
 * 版式都在 LineupBoard.prefab：上阵区 4×2、中间职业统计、下面是 5 列卡池，
 * 左上角品质加成，底部一键下阵 / 一键上阵 / 保存。页面只管输入和渲染，取数、草稿、保存归外部会话。
 * 阵型读 CmdFormationInfoReqMsg，卡池是后端英雄列表 ∩ pvpCard；点卡上阵，再点一下下阵。
 */
@ccclass('LineupBoardPage')
export class LineupBoardPage extends PopupBase implements IBoardCardHost {
    private renderRevision = 0;
    private previewAssets: CardUnitPreviewAssets<Prefab> | null = null;

    /** 弹窗预制体在 resources 下的路径（`PopupManager` 用它加载）。 */
    static prefabPath = 'ui/card/LineupBoard';

    @property({ type: Label, tooltip: 'Title/Ribbon/Label：标题「布阵」' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: 'QualityLabel：左上角「品质加成」' })
    qualityLabel: Label = null!;

    @property({ type: Button, tooltip: 'QualityLabel 上的 cc.Button：点击打开品质加成弹窗' })
    qualityBonusButton: Button = null!;

    @property({ type: Button, tooltip: 'QualityIcon 上的 cc.Button：点击打开品质加成弹窗' })
    qualityBonusIconButton: Button = null!;

    @property({ type: Label, tooltip: 'Footer/BtnReset/ResetLabel：「一键下阵」' })
    resetLabel: Label = null!;

    @property({ type: Label, tooltip: 'Footer/BtnDeployAll/DeployAllLabel：「一键上阵」' })
    deployAllLabel: Label = null!;

    @property({ type: Label, tooltip: 'Footer/BtnSave/SaveLabel：「保存」（发包期间改成「保存中…」，结果就地反馈）' })
    saveLabel: Label = null!;

    @property({ type: Node, tooltip: 'Arena：上阵区容器（其下 Slots 挂 cc.Layout，8 个站台由 Layout 自动排）' })
    arenaArea: Node = null!;

    @property({ type: Node, tooltip: 'Pool：卡池容器（Panel 背景 + ClassRow + PoolList）' })
    poolArea: Node = null!;

    @property({ type: VirtualScrollView, tooltip: 'Pool/PoolList：卡池虚拟列表（本 prefab 内的普通节点，Inspector 已绑定）' })
    poolList: VirtualScrollView = null!;

    @property({ type: Node, tooltip: 'Pool/ClassRow：4 个职业统计项，按 Layout 子节点顺序排列' })
    classBar: Node = null!;

    @property({ type: Node, tooltip: 'Arena/PresetRow：4 个布阵方案页签（顺序由 x 决定，第 i 格 = formationId i+1）' })
    presetBar: Node = null!;

    @property({ type: Button, tooltip: 'Footer/BtnReset 上的 cc.Button（**绑组件不绑节点**）' })
    resetButton: Button = null!;

    @property({ type: Button, tooltip: 'Footer/BtnDeployAll 上的 cc.Button（**绑组件不绑节点**）' })
    deployAllButton: Button = null!;

    @property({ type: Button, tooltip: 'Footer/BtnSave 上的 cc.Button（**绑组件不绑节点**）' })
    saveButton: Button = null!;

    @property({ type: Button, tooltip: 'CloseBtn 上的 cc.Button（**绑组件不绑节点**）' })
    closeButton: Button = null!;

    @property({ tooltip: '后端没有该卡等级时，站台「N级」使用的兜底值' })
    fallbackLevel = 3;

    @property({ tooltip: '后端没有该卡等级时，卡池左下角数字使用的兜底值' })
    fallbackPoolLevel = 1;

    @property({ tooltip: '默认选中的布阵方案页签下标（设计稿上高亮的是第 1 格）' })
    defaultPreset = 0;

    @property({ tooltip: '打开界面时自动读表补齐卡组（本页独立预览需要；正式流程里已经注入过就不会再读）' })
    autoLoadDecks = true;

    @property({ tooltip: '页签没配图时的「选中」底色（新设计稿直接切 presetActiveFrame，正常走不到这里）' })
    presetActiveColor: Color = new Color(216, 178, 96, 255);

    @property({ tooltip: '页签没配图时的「未选中」底色' })
    presetIdleColor: Color = new Color(92, 70, 48, 255);

    @property({ type: SpriteFrame, tooltip: '页签「选中」图（新版橙色底板 bz_btn_02）' })
    presetActiveFrame: SpriteFrame = null!;

    @property({ type: SpriteFrame, tooltip: '页签「未选中」图（新版深灰底板 ba_btn_01）' })
    presetIdleFrame: SpriteFrame = null!;

    @property({ tooltip: '保存成功后是否关闭面板（默认不关，方便连续改几个方案）' })
    closeAfterSave = false;

    private presets: Button[] = [];
    private classItems: LineupBoardClassItem[] = [];

    /** 列表同步取图，首屏以外的条目按下标共享预热与滚动补图任务。 */
    private poolCards: readonly ZCDeckCard[] = [];
    private deployedIds: ReadonlySet<string> = new Set();
    private poolArt: ZCBoardCardFrames[] = [];
    private readonly loadingIndices = new Set<number>();
    private heroLevels: ReadonlyMap<string, number> = new Map();
    private heroLevelCaps: ReadonlyMap<string, number> = new Map();
    private poolConfig: ICardArtConfig;

    /** 上阵区站台，下标 = 卡组下标，顺序与 Layout 一致。 */
    private arenaSlotCache: LineupBoardSlot[] | null = null;

    /**
     * 按从上到下、从左到右排同组节点，只给没挂 Layout 的 PresetRow 用。
     * Arena/Slots、ClassRow 的顺序直接取节点树，别按坐标再排一遍。
     */
    private static gridOrder(items: readonly Node[]): Node[] {
        return items.slice().sort((a, b) => {
            const pa = a.position, pb = b.position;
            if (Math.abs(pa.y - pb.y) > 1) return pb.y - pa.y;
            return pa.x - pb.x;
        });
    }

    protected onInit(): void {
        this.titleLabel.string = CARD_LINEUP_TEXTS.boardTitle;
        this.qualityLabel.string = CARD_LINEUP_TEXTS.qualityBonus;
        this.resetLabel.string = CARD_LINEUP_TEXTS.boardResetAll;
        this.deployAllLabel.string = CARD_LINEUP_TEXTS.boardDeployAll;
        this.saveLabel.string = CARD_LINEUP_TEXTS.boardSave;

        //  CLICK 是挂在节点上的（Button 自身没有 on），别写成 button.on(...)。
        //  三个字段都直接声明成 `cc.Button`（Inspector 拖组件），所以不需要 getComponent。
        this.resetButton.node.on(Button.EventType.CLICK, this.onResetAll, this);
        this.deployAllButton.node.on(Button.EventType.CLICK, this.onDeployAll, this);
        this.saveButton.node.on(Button.EventType.CLICK, this.onSave, this);
        this.closeButton.node.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.qualityBonusButton.node.on(Button.EventType.CLICK, this.onQualityBonusClick, this);
        this.qualityBonusIconButton.node.on(Button.EventType.CLICK, this.onQualityBonusClick, this);

        //  卡池条的点击交给列表：`VScrollViewItem` 已做按下-抬起位移判定，
        //  滑动列表不会误触发，卡片自己不用再收一份 TOUCH_*。
        this.poolList.onItemClickFn = this.onPoolItemClick;

        this.classItems = this.classBar.getComponentsInChildren(LineupBoardClassItem);
        this.presets = LineupBoardPage.gridOrder(this.presetBar.children).map(node => node.getComponent(Button));
        for (const button of this.presets) {
            button.node.on(Button.EventType.CLICK, this.onPresetClick, this);
        }
    }

    protected onOpen(): void {
        this.saveButton.interactable = false;
        this.saveLabel.string = CARD_LINEUP_TEXTS.boardSave;
        this.poolCards = [];
        for (const slot of this.arenaSlots()) slot.setEmpty(true);
    }

    async render(data: LineupBoardPresentation): Promise<void> {
        const revision = ++this.renderRevision;
        this.heroLevels = data.heroLevels;
        this.heroLevelCaps = data.heroLevelCaps;
        this.deployedIds = data.deployedIds;
        this.saveButton.interactable = data.canSave;
        this.saveLabel.string = data.saveText;
        this.updatePresetTabs(data.selectedPreset);
        await Promise.all([
            this.renderArena(data, revision),
            this.renderPool(data, revision),
            this.renderClassRow(data, revision),
        ]);
    }

    /**
     * 组件所在节点是否仍然有效。
     */
    private get alive(): boolean {
        return this.isPopupOpen && Boolean(this.node?.isValid) && !this.resourceScope.disposed;
    }

    /**
     * 上阵区 8 个站台，下标就是卡组下标。
     * Slots 挂了 Grid Layout，这里直接取节点树顺序，不按坐标反推。
     */
    private arenaSlots(): readonly LineupBoardSlot[] {
        if (!this.arenaSlotCache) {
            this.arenaSlotCache = this.arenaArea.getComponentsInChildren(LineupBoardSlot);
        }
        return this.arenaSlotCache;
    }

    /** 上阵区：按卡组顺序填满 8 个站台，多出来的站台置空。 */
    private async renderArena({ cards, art }: LineupBoardPresentation, revision: number): Promise<void> {
        const scope = this.resourceScope;
        const slots = this.arenaSlots();
        const previewAssets = this.unitPreviewAssets();
        const ready = await Promise.all(cards.slice(0, slots.length).map(async (card) => {
            const [frames, prefab] = await Promise.all([cardArtProvider.loadBoardSlot(card, art), previewAssets.load(card)]);
            return { card, frames, prefab };
        }));
        if (scope.disposed || !this.alive || revision !== this.renderRevision) return;
        for (let index = 0; index < slots.length; index += 1) {
            // 站台会长期存活，但宿主每次刷新仍要重指，避免节点复用后悬空。
            slots[index].tapHost = this;
            const item = ready[index];
            if (!item) {
                slots[index].setEmpty(true);
                continue;
            }
            slots[index].render(item.card, item.frames,
                this.levelOf(item.card, this.fallbackLevel), item.prefab);
        }
    }

    private unitPreviewAssets(): CardUnitPreviewAssets<Prefab> {
        if (!this.previewAssets) {
            const assets = this.assets;
            this.previewAssets = new CardUnitPreviewAssets((path) => assets.load(path, Prefab));
        }
        return this.previewAssets;
    }

    /**
     * 卡池：驱动 PoolList 的虚拟列表。
     * 首屏优先加载视口前 15 张卡（满足首屏秒开），剩余卡牌后台平滑预加载，同时 renderItemFn 支持缺图就地按需加载。
     */
    private async renderPool({ pool, art }: LineupBoardPresentation, revision: number): Promise<void> {
        if (pool === this.poolCards && art === this.poolConfig) {
            this.rerenderPoolItems();
            return;
        }
        const scope = this.resourceScope;
        const firstBatch = pool.slice(0, 15);
        const frames = await Promise.all(firstBatch.map(card => cardArtProvider.loadBoardCard(card, art)));
        const list = this.poolList;
        if (scope.disposed || !this.alive || revision !== this.renderRevision || !list.node.isValid) return;

        // 首屏就绪后一起切换列表数据和图片，避免加载期间点击旧节点却选中新卡。
        this.poolCards = pool;
        this.poolConfig = art;
        this.poolArt = frames;
        this.loadingIndices.clear();
        list.renderItemFn = this.applyPoolItem;
        list.setTotalCount(pool.length);
        void this.warmRemainingPoolArt(firstBatch.length);
    }

    private async warmRemainingPoolArt(start: number): Promise<void> {
        const frames = this.poolArt;
        for (let index = start; index < this.poolCards.length; index += 1) {
            await this.loadPoolItemArt(index);
            if (frames !== this.poolArt || !this.alive) return;
        }
    }

    private async loadPoolItemArt(index: number): Promise<void> {
        const frames = this.poolArt;
        if (frames[index] || this.loadingIndices.has(index)) return;
        this.loadingIndices.add(index);
        try {
            const loaded = await cardArtProvider.loadBoardCard(this.poolCards[index], this.poolConfig);
            if (frames !== this.poolArt || !this.alive) return;
            frames[index] = loaded;
            // 加载期间原节点可能已被回收，让列表按当前下标找回可见节点。
            this.poolList.refreshIndex(index);
        } finally {
            if (frames === this.poolArt) this.loadingIndices.delete(index);
        }
    }

    /**
     * 卡池条目短按：滑动已被列表挡掉，这里按池内下标取当前卡。
     */
    private readonly onPoolItemClick = (_node: Node, index: number): void => {
        const card = this.poolCards[index];
        if (card) this.onCardTap(card);
    };

    /**
     * 把第 `index` 张卡灌进一个行节点（新建或回收来的）。必须同步。
     */
    private readonly applyPoolItem = (node: Node, index: number): void => {
        const card = this.poolCards[index];
        const view = node.getComponent(LineupBoardCard);
        if (!view || !card) return;
        const frames = this.poolArt[index];
        view.render(card, frames ?? EMPTY_BOARD_CARD_FRAMES, this.deployedIds.has(card.id), this.levelOf(card, this.fallbackPoolLevel));
        if (!frames) void this.loadPoolItemArt(index);
    };

    /**
     * 只刷当前可见的卡（勾选态变化后用），滚出可视区的行不用管。
     */
    private rerenderPoolItems(): void {
        const list = this.poolList;
        for (let index = 0; index < this.poolCards.length; index += 1) {
            const node = list.getItemByIndex(index);
            if (node) this.applyPoolItem(node, index);
        }
    }

    /** 中间那行「职业图标 + 数量」，顺序取表内 `cardUiArtClass` 的行序（`lineup.classes`）。 */
    private async renderClassRow({ cards, art }: LineupBoardPresentation, revision: number): Promise<void> {
        const scope = this.resourceScope;
        const tallies = tallyDeckClasses(cards, art.lineup);
        // 统计行只加载白色计数图标，按 Layout 顺序一次提交同一版统计。
        const frames = await Promise.all(this.classItems.map((_, index) => cardArtProvider.loadTallyFrames({
            kind: ZCCardTallyKind.Class,
            key: tallies[index]?.cardClass ?? ZC_CARD_CLASSES[index],
        })));
        if (scope.disposed || !this.alive || revision !== this.renderRevision) return;
        this.classItems.forEach((item, index) => item.render(tallies[index] ?? null, frames[index]));
    }

    private levelOf(card: ZCDeckCard, fallback: number): number {
        const level = this.heroLevels.get(card.id) ?? fallback;
        const cap = this.heroLevelCaps.get(card.id);
        return cap == null ? level : Math.min(level, cap);
    }

    selectPreset(index: number): void {
        EventMgr.instance.emit(CardPopupEvent.BoardIntent, { kind: LineupBoardIntent.Preset, index });
    }

    private onPresetClick(button: Button): void {
        this.selectPreset(this.presets.indexOf(button));
    }

    private updatePresetTabs(index: number): void {
        const selected = Math.max(0, Math.min(this.presets.length - 1, Math.round(index)));
        for (let i = 0; i < this.presets.length; i += 1) {
            const bg = this.presets[i].node.getComponent(Sprite);
            const active = i === selected;
            const frame = active ? this.presetActiveFrame : this.presetIdleFrame;
            if (frame) {
                bg.spriteFrame = frame;
                bg.color = Color.WHITE;
            } else {
                bg.color = active ? this.presetActiveColor : this.presetIdleColor;
            }
        }
    }

    onResetAll(): void {
        EventMgr.instance.emit(CardPopupEvent.BoardIntent, { kind: LineupBoardIntent.Reset });
    }

    /** 底部「一键上阵」：控制器按评分选卡（绿/蓝/紫/金保底 + 评分最高 8 张）替换当前方案草稿。 */
    onDeployAll(): void {
        EventMgr.instance.emit(CardPopupEvent.BoardIntent, { kind: LineupBoardIntent.AutoDeploy });
    }

    /** 左上角「品质加成」入口（图标或文字均可点）：控制器按当前布阵统计后打开弹窗。 */
    private onQualityBonusClick(): void {
        EventMgr.instance.emit(CardPopupEvent.BoardIntent, { kind: LineupBoardIntent.QualityBonus });
    }

    private onCloseClick(): void { this.closeByButton(); }

    onSave(): void {
        EventMgr.instance.emit(CardPopupEvent.BoardIntent, { kind: LineupBoardIntent.Save });
    }

    onCardTap(card: ZCDeckCard): void {
        EventMgr.instance.emit(CardPopupEvent.BoardIntent, { kind: LineupBoardIntent.Toggle, cardId: card.id });
    }

    protected onClose(): void {
        this.previewAssets = null;
        this.poolCards = [];
        this.poolArt = [];
        this.loadingIndices.clear();
    }

    onDestroy(): void {
        this.arenaSlotCache = null;
        super.onDestroy();
    }
}
