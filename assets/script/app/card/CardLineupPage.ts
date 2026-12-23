import { _decorator, Button, Component, Label, Node, Prefab, SpriteFrame } from 'cc';
import type { IControllerResources } from '../../framework/controller/ControllerBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';

import { ResourceScope } from '../../core/asset/ResourceScope';
import { EventMgr } from '../../framework/event/EventMgr';
import type { ICardArtConfig } from './CardArtConfig';
import { cardArtProvider } from './CardArtProvider';
import { formatCritDamageGain } from './CardDetailCritDamage';
import { CardLineupBond } from './CardLineupBond';
import { type ZCCardArtLoader, type ZCCardFrames, CardLineupCard } from './CardLineupCard';
import { type ICardLineupPool, type ICardLineupRender, CardLineupIntent, CardLineupUiEvent } from './CardLineupEvents';
import { LineupPowerFeedback } from './CardLineupPowerFeedback';
import { type ZCSlotFrames, CardLineupSlot } from './CardLineupSlot';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { ZCCardTally, ZCDeckCard } from './CardLineupTypes';
import {
    deployableLineupCards,
    resolveCardDisplayLevel,
    visibleIconTallies,
} from './CardLineupTypes';
import { CardUnitPreviewAssets } from './CardUnitPreviewAssets';
import { reportGuideComplete } from '../guide/application/GuideEvents';
import { LINEUP_GUIDE_COND, LINEUP_GUIDE_FOCUS } from '../guide/model/GuideLineupConfig';
import { GuideFocusAnchor } from '../guide/ui/GuideFocusAnchor';

const { ccclass, property } = _decorator;

/** 一个站台要的数据；frames 为空表示图还没到，先画空台和等级。 */
interface IPreparedSlot {
    readonly card: ZCDeckCard;
    readonly frames: ZCSlotFrames | null;
}

/** 图没到时给站台的空图，不能沿用上一轮。 */
const EMPTY_SLOT_FRAMES: ZCSlotFrames = { disc: null, hero: null, badge: null };

/** 每帧最多补几个上阵模型：`sp.Skeleton` 实例化实测 ~1.4~2.7ms/个，八个别挤进一帧。 */
const SLOT_PREVIEWS_PER_FRAME = 2;

/**
 * 卡牌阵容页。版式都在 prefab 里，这里只管数据：拿阵型、备图、刷列表。
 *
 * TeamArea 的 8 个站台按子节点顺序排；CardGrid 和 BondList 是虚拟列表，
 * 条目自己取图，所以别在页面里遍历它们的子节点找卡。
 *
 * 阵型优先读服务端选中项，拿不到再退回本地 pvpCard.json 的默认八卡。
 * 等级、上限、羁绊、战力分别来自英雄列表、cardLevelUp、pvpBond 和当前上阵卡。
 * 底部页签是静态的，本页不接管选中态。
 */
@ccclass('CardLineupPage')
export class CardLineupPage extends Component {
    private presentationResources: IControllerResources = null!;
    private cachedPower: number | null = null;
    initialize(resources: IControllerResources, cachedPower: number | null): void {
        this.presentationResources = resources;
        this.cachedPower = cachedPower;
    }
    private get previewScope(): ResourceScope { return this.presentationResources.scope; }
    private get assets() { return this.presentationResources.assets; }
    private previewAssets: CardUnitPreviewAssets<Prefab> | null = null;

    /**
     * 队力数字与「+N」提示的唯一写入者（滚动 / 弹跳 / 收起都在它里面）。
     *
     * 惰性建：`onLoad` 与 `presentLineup` 都会用到，而用例里会直接 new 页面跑提交
     * （不跑 `onLoad`）—— 建在字段初始化阶段反而要额外保证 Inspector 已注入。
     */
    private powerFeedbackCache: LineupPowerFeedback | null = null;
    private get powerFeedback(): LineupPowerFeedback {
        if (!this.powerFeedbackCache) {
            this.powerFeedbackCache = new LineupPowerFeedback(this.powerLabel, this.powerDeltaLabel);
        }
        return this.powerFeedbackCache;
    }

    /** 站台换卡后，上一轮迟到的图和模型不能再回填。 */
    private presentRevision = 0;

    /** 上阵站台，顺序就是节点树顺序，下标对应卡组位置。 */
    private arenaSlotCache: CardLineupSlot[] | null = null;

    /** 还没补模型的上阵位：先画静态图，模型随后逐帧补。 */
    private pendingPreviews: Array<{ readonly slot: CardLineupSlot; readonly prefab: Prefab }> = [];
    private previewFlushScheduled = false;
    /** 首屏静态图提交后，下一帧再开始加载模型，先别和 UI 图抢下载。 */
    private previewLoadTask: (() => void) | null = null;

    @property({ type: Label, tooltip: 'TopBar/QualityLabel：品质星下方小字' })
    qualityLabel: Label = null;

    @property({ type: Button, tooltip: 'TopBar/QualityLabel 上的 cc.Button：点击打开品质加成弹窗' })
    qualityBonusButton: Button = null!;

    @property({ type: Button, tooltip: 'TopBar/Star 上的 cc.Button：点击品质星图标也打开品质加成弹窗' })
    qualityBonusIconButton: Button = null!;

    @property({ type: Label, tooltip: 'TopBar/Ribbon/PowerLabel：队力数值' })
    powerLabel: Label = null;

    /**
     * TopBar/Ribbon/PowerDeltaLabel：保存阵容后浮在队力右侧的「+N / -N」。
     *
     * 只在队力**真的变了**那一拍出现，演完自己收起（`LineupPowerFeedback`）；
     * 节点由 prefab 预置且默认隐藏，本页不建节点。
     */
    @property({ type: Label, tooltip: 'TopBar/Ribbon/PowerDeltaLabel：队力变化提示（+N / -N）' })
    powerDeltaLabel: Label = null;

    @property({ type: Label, tooltip: 'Banner/BondTitleLabel：固定标题「暴击伤害加成：」' })
    bondTitleLabel: Label = null;

    @property({ type: Label, tooltip: 'Banner/BondValueLabel：全队暴击伤害加成合计百分比' })
    bondValueLabel: Label = null;

    @property({ type: Node, tooltip: 'TeamArea：8 个站台由 Grid Layout 排列' })
    teamArea: Node = null;

    @property({
        type: VirtualScrollView,
        tooltip: 'MidBar/BondList：职业/阵营图标行，横向虚拟列表',
    })
    iconList: VirtualScrollView = null;

    @property({
        type: VirtualScrollView,
        tooltip: 'CardGrid 上的 VirtualScrollView：卡库列表视窗，槽位由列表自己建',
    })
    cardGrid: VirtualScrollView = null;

    @property({ tooltip: '后端没有该卡等级时的兜底值（编辑器独立预览 / 后端不可用；卡库里「未拥有」的卡按 0 级显示，不走这里）' })
    fallbackLevel = 3;

    @property({ tooltip: 'cardLevelUp 没有该英雄配置时的等级上限兜底值' })
    fallbackLevelMax = 10;

    @property({ tooltip: '打开界面时自动读表补齐卡组（本页独立预览需要；正式流程里已经注入过就不会再读）' })
    autoLoadDecks = true;

    @property({
        type: Button,
        tooltip: 'MidBar/TeamEdit 的 cc.Button，必绑；漏绑回归测试会直接报错。',
    })
    teamEditButton: Button = null;

    protected onLoad(): void {
        this.qualityLabel.string = CARD_LINEUP_TEXTS.qualityBonus;
        this.bondTitleLabel.string = CARD_LINEUP_TEXTS.critDamageBonusTitle;
        this.bondValueLabel.string = '--';
        // 进页先落值：首屏缓存不算「变化」，不能一打开就在跳。
        const cachedPower = this.cachedPower;
        this.powerFeedback.set(cachedPower !== null && cachedPower > 0 ? cachedPower : null);
        this.bindTeamEdit();
        this.bindQualityBonus();
        this.renderLoading();
        EventMgr.instance.on(CardLineupUiEvent.Render, this.onLineupRender, this);
    }

    /** 只有队力反馈在播时才逐帧推进；平时这一帧直接返回。 */
    protected update(dt: number): void {
        if (!this.powerFeedback.isPlaying) return;
        this.powerFeedback.step(dt);
    }

    private onLineupRender(event: ICardLineupRender): void {
        try {
            this.presentLineup(event);
        } catch (error) {
            console.warn('[CardLineup] 渲染失败', error);
        }
    }

    /** 数据还没到，先把 8 个站台收起来。 */
    private renderLoading(): void {
        for (const slot of this.arenaSlots()) slot.setEmpty();
    }

    protected onDestroy(): void {
        EventMgr.instance.offTarget(this);
        this.arenaSlotCache = null;
        this.cancelPreviewLoads();
        this.pendingPreviews.length = 0;
        this.previewFlushScheduled = false;
    }

    /** 队伍编辑按钮绑在 cc.Button 上，点击监听挂在节点上。 */
    private bindTeamEdit(): void {
        const node = this.teamEditButton.node;
        node.on(Button.EventType.CLICK, this.onTeamEditClick, this);
        // 更换阵容引导（`11-4`，§232）的挖孔目标：锚点挂在按钮节点上，key 与 guideStep.focusNode 同源。
        // 分裂菇卡牌那段（`11-1`）由卡牌自己的 `CardList/Card_68014` 锚点单孔高亮，本步只亮按钮。
        GuideFocusAnchor.attach(node, LINEUP_GUIDE_FOCUS);
    }

    /**
     * 打开布阵面板。保存结果不回调，面板发 DeckSaved，本页收到后自己重刷。
     */
    private onTeamEditClick(): void {
        // 点了「队伍编辑」即完成更换阵容引导（`11-4`，§232），随后照常打开布阵面板。
        reportGuideComplete(LINEUP_GUIDE_COND);
        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: CardLineupIntent.Edit });
    }

    /** 顶部「品质加成」入口：数据由控制器按当前阵容组装后下发。 */
    private bindQualityBonus(): void {
        this.qualityBonusButton.node.on(Button.EventType.CLICK, this.onQualityBonusClick, this);
        this.qualityBonusIconButton.node.on(Button.EventType.CLICK, this.onQualityBonusClick, this);
    }

    private onQualityBonusClick(): void {
        EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: CardLineupIntent.OpenQualityBonus });
    }

    refresh(): void { EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: CardLineupIntent.Refresh }); }

    /**
     * 页面统一写节点的地方，只渲染不取数。
     * 站台、卡库、图标行先备数据再一起提交，避免三块各画一半造成闪动。
     */
    private presentLineup({ data, pool }: ICardLineupRender): void {
        this.art = data.art;
        this.presentRevision++;
        this.cancelPreviewLoads();
        // deck 为空要分两种情况：本地表没读到就保持空台；服务端明确说没人上阵就渲染空站台。
        if (data.deck.length === 0 && !pool && !data.heroListKnown) {
            this.powerFeedback.sync(undefined);
            console.warn('[CardLineupPage] 卡表未读到（deck / catalog 都为空且后端英雄列表不可用），保持空台');
            return;
        }
        const deck = deployableLineupCards(data.deck);
        const fallbackLevel = this.fallbackLevel;
        const levelOf = (card: ZCDeckCard) => resolveCardDisplayLevel(card.id, data.heroLevels, data.heroListKnown, fallbackLevel);
        //  队力不直接写 Label：交给反馈类，值变了才演「滚动 + 弹跳 + 浮 +N」。
        this.powerFeedback.sync(data.power);
        this.commitSlots(this.prepareSlots(deck), levelOf);
        if (pool) this.commitPool(pool, levelOf);
        this.commitIcons(visibleIconTallies(deck, data.art.lineup));
        this.renderCritDamageBanner(data.critDamageBonus);
    }

    // 上阵站台：prepare 只取已就绪的图，commit 同步画等级和空台，图后台补。

    /**
     * 站台图缓存，页面实例内跨刷新复用。
     * 第二次进页如果预热已经跑完，这里能直接同步拿到图。
     */
    private readonly slotFrames = new Map<string, ZCSlotFrames>();
    private art: ICardArtConfig;

    private loadSlotFrames(card: ZCDeckCard): Promise<ZCSlotFrames> {
        const cached = this.slotFrames.get(card.id);
        if (cached) return Promise.resolve(cached);
        return cardArtProvider.loadLineupSlot(card, this.art).then((frames) => {
            this.slotFrames.set(card.id, frames);
            return frames;
        });
    }

    /**
     * 不再等图。已经加载好的就带上，没有的先留空，由 fillSlotArt 后台补。
     */
    private prepareSlots(deck: readonly ZCDeckCard[]): ReadonlyArray<IPreparedSlot | null> {
        const slots = this.arenaSlots();
        const items: Array<IPreparedSlot | null> = [];
        for (let index = 0; index < slots.length; index += 1) {
            const card = deck[index];
            items.push(card ? { card, frames: this.slotFrames.get(card.id) ?? null } : null);
        }
        return items;
    }

    /** 图没赶上的站台：后台加载，回来了只补图（等级牌已经在 `commitSlots` 里画好）。 */
    private fillSlotArt(card: ZCDeckCard, slot: CardLineupSlot): void {
        const revision = this.presentRevision;
        void this.loadSlotFrames(card).then((frames) => {
            // 快照 / 权威阵容交错、或页面已销毁 ⇒ 旧阵容的迟到图不许盖到新站台上。
            if (!this.isValid || revision !== this.presentRevision) return;
            slot.applyStaticArt(frames);
        }).catch(() => undefined);
    }

    /** 同步写 8 个站台：有卡就整格重画，没卡就收起（不留上一轮的残留）。 */
    private commitSlots(items: ReadonlyArray<IPreparedSlot | null>, levelOf: (card: ZCDeckCard) => number): void {
        const slots = this.arenaSlots();
        // 新一轮提交要作废上一轮的分帧计时器。只清队列不够，previewFlushScheduled 还留着 true，
        // 新模型会以为已经排过队，结果谁都不补。
        this.unschedule(this.flushPreviews);
        this.previewFlushScheduled = false;
        // 作废上一轮还没补完的模型（否则旧卡的模型会挂到新阵容的站台上）。
        this.pendingPreviews.length = 0;
        for (let index = 0; index < slots.length; index += 1) {
            const item = items[index];
            if (!item) {
                slots[index].setEmpty();
                continue;
            }
            slots[index].node.active = true;
            // 先画静态立绘，模型交给 flushPreviews 分帧补，八个 Skeleton 一起上是会卡的。
            slots[index].render(item.card, item.frames ?? EMPTY_SLOT_FRAMES, levelOf(item.card));
            if (!item.frames) this.fillSlotArt(item.card, slots[index]);
        }
        this.schedulePreviewLoads(items, slots);
    }

    private cancelPreviewLoads(): void {
        if (this.previewLoadTask) this.unschedule(this.previewLoadTask);
        this.previewLoadTask = null;
    }

    private schedulePreviewLoads(items: ReadonlyArray<IPreparedSlot | null>, slots: readonly CardLineupSlot[]): void {
        if (!items.some(item => item !== null)) return;
        const revision = this.presentRevision;
        const load = (): void => {
            this.previewLoadTask = null;
            const previewAssets = this.unitPreviewAssets();
            for (let index = 0; index < items.length; index += 1) {
                const item = items[index];
                if (!item) continue;
                void previewAssets.load(item.card).then(prefab => {
                    // 快照 / 权威阵容会交错，迟到模型不得进入新一轮站台或销毁页面。
                    if (!this.isValid || revision !== this.presentRevision || !prefab) return;
                    this.pendingPreviews.push({ slot: slots[index], prefab });
                    this.schedulePreviews();
                }).catch(error => {
                    if (this.isValid && revision === this.presentRevision) {
                        console.warn('[CardLineup] 单位模型加载失败，保留静态立绘', error);
                    }
                });
            }
        };
        this.previewLoadTask = load;
        this.scheduleOnce(load);
    }

    private schedulePreviews(): void {
        if (this.previewFlushScheduled || this.pendingPreviews.length === 0) return;
        this.previewFlushScheduled = true;
        this.schedule(this.flushPreviews);
    }

    /**
     * 每帧补 `SLOT_PREVIEWS_PER_FRAME` 个上阵模型，补完就停。
     *
     * 用组件逐帧调度，队列耗尽后停止；销毁时引擎解除，停用时暂停。
     * 不在 scheduleOnce 回调里重注册自身：引擎会在回调返回后删除同一个计时器。
     */
    private readonly flushPreviews = (): void => {
        for (let count = 0; count < SLOT_PREVIEWS_PER_FRAME && this.pendingPreviews.length > 0; count += 1) {
            const next = this.pendingPreviews.shift();
            next.slot.applyPreview(next.prefab);
        }
        if (this.pendingPreviews.length === 0) {
            this.unschedule(this.flushPreviews);
            this.previewFlushScheduled = false;
        }
    };

    /**
     * 8 个站台，下标 = 卡组下标。顺序取节点树顺序。
     *
     *  `TeamArea` 挂 GRID Layout，它按子节点顺序排版 —— `_lpos` 是它的产物，
     *  按坐标反推只会在原地绕一圈（兄弟顺序错了坐标也跟着错，救不回来）。
     */
    private arenaSlots(): readonly CardLineupSlot[] {
        if (!this.arenaSlotCache) {
            this.arenaSlotCache = this.teamArea.children
                .map((node) => node.getComponent(CardLineupSlot))
                .filter((slot): slot is CardLineupSlot => !!slot);
        }
        return this.arenaSlotCache;
    }

    private unitPreviewAssets(): CardUnitPreviewAssets<Prefab> {
        if (!this.previewAssets) {
            this.previewAssets = new CardUnitPreviewAssets(
                (path) => this.assets.load(path, Prefab, { scope: this.previewScope }));
        }
        return this.previewAssets;
    }

    /**
     * 卡库图缓存：`id → 已就绪的三张图`。
     *
     * 页面实例级（跨 `refresh` 复用，同 id 同图）；条目在虚拟列表里被复用 / 回收时，
     * 再次滚回来能同步命中，不出现「先空白再出图」。
     */
    private readonly poolFrames = new Map<string, ZCCardFrames>();

    private readonly loadPoolFrames: ZCCardArtLoader = (card) => {
        const cached = this.poolFrames.get(card.id);
        if (cached) return Promise.resolve(cached);
        return cardArtProvider.loadLineupCard(card, this.art).then((frames) => {
            this.poolFrames.set(card.id, frames);
            return frames;
        });
    };

    /**
     * 上一次提交给卡库的数据指纹。`null` = 从未提交过（不能用空串：空卡库的
     * 指纹就是空串，那样会把「清空旧列表」误判成「没变化」而跳过 `refreshList`）。
     *
     * `refreshList` 会 `setTotalCount` → `_updateVisible(true)` 强制重画所有可见槽位；
     * 数据没变时这一趟纯属白跑，所以指纹相同就只重绑回调、不重建列表。
     */
    private poolSignature: string | null = null;
    private poolCount = -1;
    private poolCards: readonly ZCDeckCard[] = [];
    private guideCardIndex = -1;

    /** 虚拟列表可能尚未创建目标卡；按展示顺序滚到卡牌，随后由焦点锚点交付节点。 */
    revealGuideCard(cardId: string): void {
        const index = this.poolCards.findIndex(card => card.id === cardId);
        if (index < 0 || index === this.guideCardIndex) return;
        this.guideCardIndex = index;
        this.cardGrid.scrollToIndex(index, false, undefined, undefined, true);
    }

    /**
     * 引导期间锁住卡库拖拽（引导第 6-2 步：光圈挖在目标卡上）。
     *
     * 只关拖拽、不关点击 —— 那一步要玩家**点**这张卡进升级弹窗。
     * 不锁的话玩家一拖就把高亮孔拖到别的卡上，看起来像「高亮跟错人」。
     */
    setGuideScrollLocked(locked: boolean): void {
        // 重导 prefab 很容易把 `cardGrid` 引用丢了；引导是每帧都会走到这里，
        // 不能因为一个空引用把整条流程抛崩。
        if (!this.cardGrid) return;
        this.cardGrid.scrollLocked = locked;
    }

    /** 同步写卡库列表（回调与总条数一起设，避免列表先按旧条数刷一遍）。 */
    private commitPool(data: ICardLineupPool, levelOf: (card: ZCDeckCard) => number): void {
        const { cards, fragments, deployedIds } = data;
        this.poolCards = cards;
        const signature = cards.map((card) => {
            const progress = fragments.get(card.id);
            return `${card.id}:${levelOf(card)}:${deployedIds.has(card.id) ? 1 : 0}`
                + `:${progress?.owned ?? 0}:${progress?.need ?? 0}:${progress?.maxed ? 1 : 0}`
                //  经验涨够（碎片没变）时箭头要亮起来 ⇒ 这个标志也必须进指纹。
                + `:${progress?.upgradeable ? 1 : 0}`
                //  同理：0 级卡的经验补够后要去压暗、换绿字，指纹不含它就永远不重画。
                + `:${progress?.unlockReady ? 1 : 0}`;
        }).join('|');

        //  两个回调每轮都要重绑：它们闭包捕获本轮的 `cards`，不重绑的话滚动时
        //  槽位复用会拿上一轮的数组（甚至点开升级弹窗点到旧卡）。
        this.cardGrid.renderItemFn = (node, index) => {
            const card = cards[index];
            if (!card) return;
            //  条目 prefab 上必挂 `CardLineupCard`（`CardLineupCard.prefab`），绑错当场抛栈。
            //  已备好的图同步写；没备好的先清空占位，由条目自己按 `loadPoolFrames` 补 ——
            //  `renderItemFn` 仍是同步回调，`await` 移进了条目内部（带 token 防串图）。
            node.getComponent(CardLineupCard).render(card, this.poolFrames.get(card.id) ?? null,
                deployedIds.has(card.id), levelOf(card), fragments.get(card.id), this.loadPoolFrames);
        };
        // 点卡库里的任意一张 → 打开卡牌升级弹窗。
        //  回调接在 `onItemClickFn` 上而不是给条目预制体挂 Button：条目是虚拟列表
        // 创建 / 复用 / 回收的，每个槽位在滚动中会换成另一张卡 —— 把点击绑在
        // 「槽位节点」上只有列表自己知道当前是第几张（`VScrollViewItem` 已经替我们做了
        // 按下-抬起位移判定，滑动列表不会误触发）。
        this.cardGrid.onItemClickFn = (_node, index) => {
            const card = cards[index];
            if (card) EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: CardLineupIntent.Upgrade, card });
        };
        const unchanged = signature === this.poolSignature && cards.length === this.poolCount;
        this.poolSignature = signature;
        this.poolCount = cards.length;
        if (unchanged) return;
        this.cardGrid.refreshList(cards.length);
    }

    /** 图标缓存：`${kind}|${key} → 图标`（`null` 也要缓存 —— 阵营缺图是已知缺口，别反复重试）。 */
    private readonly iconFrames = new Map<string, SpriteFrame | null>();

    private readonly loadIconFrame = (item: ZCCardTally): Promise<SpriteFrame | null> => {
        const key = `${item.kind}|${item.key}`;
        if (this.iconFrames.has(key)) return Promise.resolve(this.iconFrames.get(key) ?? null);
        return cardArtProvider.loadTallyFrames(item).then((frame) => {
            this.iconFrames.set(key, frame);
            return frame;
        });
    };

    /** 同步写图标行。条数跟着阵容走：空阵容就是 0，列表清空 —— 别回退成 8。 */
    private commitIcons(items: readonly ZCCardTally[]): void {
        this.iconList.renderItemFn = (node, index) => {
            const item = items[index];
            if (!item) return;
            //  条目 prefab 上必挂 `CardLineupBond`（`CardLineupBond.prefab`），绑错就当场抛栈 ——
            //  不写 `if (!view) return`：那只会让列表静默空白，把配置错误藏起来。
            const key = `${item.kind}|${item.key}`;
            node.getComponent(CardLineupBond).render(item, this.iconFrames.get(key) ?? null, this.loadIconFrame);
        };
        //  点某一项 → 打开羁绊详情（上方三档文案 + 下方该标签的卡）。
        //  回调同样接在 `onItemClickFn` 上：条目在横滑列表里会被复用，只有列表知道当前是第几项。
        this.iconList.onItemClickFn = (_node, index) => {
            const item = items[index];
            if (item) EventMgr.instance.emit(CardLineupUiEvent.Intent, { kind: CardLineupIntent.OpenBond, tally: item });
        };
        this.iconList.refreshList(items.length);
    }

    /** 加成条：固定标题「暴击伤害加成：」，数值是上阵卡按等级累计的全队暴击伤害合计。 */
    private renderCritDamageBanner(total: number | undefined): void {
        this.bondTitleLabel.string = CARD_LINEUP_TEXTS.critDamageBonusTitle;
        this.bondValueLabel.string = total === undefined ? '--' : formatCritDamageGain(total) || '0%';
    }
}
