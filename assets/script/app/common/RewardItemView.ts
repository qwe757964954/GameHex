import {
    _decorator,
    Button,
    Color,
    Component,
    HorizontalTextAlignment,
    Label,
    Node,
    Overflow,
    Sprite,
    SpriteFrame,
    UITransform,
} from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { REWARD_GEM_DETAIL_INTENT, REWARD_ITEM_DETAIL_INTENT } from './RewardItemEvents';
import { ComponentController } from '../../framework/controller/ComponentController';
import type { ResourceScope } from '../../core/asset/ResourceScope';
import { RefUtil } from '../../framework/ref/RefUtil';
import { spriteFramePathOf } from '../ArtPaths';
import { rewardAmountPairLayout } from './RewardItemAmountLayout';
import { itemQualityFrameRelPath } from '../itemdetail/ItemDetailArtLoader';
import { cardItemIdsOf, itemFrameQualityOf } from '../itemdetail/ItemDetailTable';
import {
    GEM_QUALITY_TABLE,
    GEM_TABLE,
    gemRewardOf,
    parseGemQualityRows,
    parseGemRows,
    type IGemTables,
} from './GemReward';
import { CARD_LEVEL_UP_TABLE, ITEM_TABLE, ROLE_PROPERTY_TABLE } from '../../core/config/TableNames';
import {
    resBarCellOfRefId,
    resBarIconSpritePath,
    type IItemRefRow,
    type IResPropertyRow,
} from '../common/ResTypes';

const { ccclass, property } = _decorator;

/**
 * 一格奖励要展示什么：物品 id + 数量。
 * 图标、品质框、品质档位都由组件自己解析，宿主不要再去 loadIcon / loadQualityFrame。
 */
export interface IRewardItemData {
    readonly resId: number;
    readonly amount: number;
    /**
     * 品质覆盖（宝石必须靠它）：`item` / `roleProperty` 两张表里没有宝石，
     * 宝石的品质要么由服务端 `CmdGoods.quality` 给，要么按实例 id 末四位推。
     * 普通道具 / 货币不传，仍按表解析。
     */
    readonly quality?: number;
    /** 图标路径覆盖：宿主已经解析过（如「获得奖励」的 `IShowRewardEntry.iconPath`）就直通，省一次查表。 */
    readonly iconPath?: string;
    /** 概率（百分比，`70` ⇒ 70%）；`0` / 省略 = 不显示（只有宝箱详情用）。 */
    readonly ratePercent?: number;
    /**
     * 格下方那行小字的**文本覆盖**：非空时直接写它，忽略 {@link ratePercent}。
     *
     * 用途：异步据点「战斗奖励」写宝箱名（`普通补给箱`）—— 那一格是宝箱本身，
     * 没有概率可写。为空时行为逐字不变（照旧写 `N%` 或隐藏）。
     */
    readonly rateText?: string;
    /**
     * 数量文案覆盖，用于「5~10」这类**区间**。
     *
     * 缺省 = 按 `amount` 显示整数（既有行为，不受影响）；配表给的是区间时传它，
     * 但 `amount` 仍要填一个代表值 —— 图标解析与条目排序都用它。
     */
    readonly amountText?: string;
    /**
     * 数量右侧的**增量**（`+100`），会画成绿色并紧贴 {@link amountText}。
     *
     * 缺省 = 只有一段数量，行为逐字不变（这个节点都不建）。巡逻野怪宝箱面板的
     * 「当前值 + 下一级多给」用它，口径在 `model/TerritoryMonsterBoxDetail.monsterBoxRewardAmounts`。
     */
    readonly amountSuffix?: string;
    /** 增量颜色覆盖（缺省 = 增益绿 `24,115,30`，与卡牌页 `GainLabel` 同色）。 */
    readonly amountSuffixColor?: Readonly<Color>;
}

/**
 * 数量拆两段时增量的默认颜色：沿用卡牌页 `GainLabel` 的增益绿。
 *
 * **懒建**（模块加载时不 new）：本文件被 node 侧用例用 `cc` 桩加载，
 * 桩里不一定有 `Color` 构造器，模块级 new 会让那些用例直接炸在 import 上。
 */
let amountSuffixColorCache: Color | null = null;
function amountSuffixColor(): Color {
    return (amountSuffixColorCache ??= new Color(24, 115, 30, 255));
}

/**
 * 「数量 + 绿色增量」的运行时状态 —— 只有真的传了 `amountSuffix` 才建。
 *
 * `base*` 是 `Num` 的**出厂**几何：整组按它居中摆位、收尾时按它复原，
 * 免得这一格复用给别的宿主时还留着上一条的两段排版。
 */
interface IAmountSuffixState {
    readonly node: Node;
    readonly label: Label;
    readonly baseX: number;
    readonly baseY: number;
    readonly baseWidth: number;
    readonly baseHeight: number;
    readonly baseAnchorX: number;
    readonly baseOverflow: Overflow;
    readonly baseAlign: HorizontalTextAlignment;
}

/**
 * 公共奖励格（`ui/common/RewardItem.prefab`）：品质框 + 图标 + 数量，可选概率。
 * 宿主只喂 `{ resId, amount }`，表查询与帧加载都在这里，资源跟随格子生命周期。
 */
@ccclass('RewardItemView')
export class RewardItemView extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品质框（按物品品质自动换帧）' })
    frame: Sprite = null!;

    @property({ type: Sprite, tooltip: 'Icon：物品图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Num：数量（`0` ⇒ 空串）' })
    num: Label = null!;

    @property({ type: Label, tooltip: 'Rate：概率（`0` ⇒ 整行隐藏，只有宝箱详情用）' })
    rate: Label = null!;

    // 表数据只读共享；动态帧由每个格子的控制器持有。
    private static propRows: readonly IResPropertyRow[] = [];
    private static itemRows: readonly IItemRefRow[] = [];
    /**
     * 「品质填的是卡牌品阶」的道具（碎片 + 民兵/金矿），见 `ItemDetailTable.cardItemIdsOf`。
     *
     * 这批道具的 `item.quality` 是 1..4 的卡牌品阶，不是道具品质档（1..8），
     * 底框要先抬一档才是卡牌的真实颜色。
     */
    private static cardItemIds: ReadonlySet<number> = new Set<number>();
    /** `gem`（部位 resId）+ `gemQuality`（品质图标）：宝石奖励的图标与品质真源。 */
    private static gemTables: IGemTables = { gems: new Map(), qualities: new Map() };
    private static tablesLoading: Promise<void> | null = null;

    private readonly controller = new ComponentController('ui:reward-item');
    private readonly frameCache = new Map<string, Promise<SpriteFrame | null>>();
    /** 本格当前的 resId（异步加载回来时确认没被复用成别的物品）。 */
    private currentResId = 0;
    /** 本格当前的品质覆盖 + 图标覆盖（同上，异步回来时确认没被复用）。 */
    private currentQuality = 0;
    private currentIconPath = '';
    /** `Rate` 走 `rateText` 覆盖时临时切成 `SHRINK`；记下 prefab 原值好复原（`null` = 还没切过）。 */
    private rateOverflowBackup: Overflow | null = null;
    /** 本格当前是否是宝石（`resId` 是 gemId）：点击走宝石详情，不进物品详情。 */
    private currentIsGem = false;
    /** 「白色底数 + 绿色增量」的增量节点（懒建；没传增量的宿主一个节点都不多）。 */
    private amountSuffix: IAmountSuffixState | null = null;

    private get resourceScope(): ResourceScope {
        return this.controller.scope;
    }

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    protected onDestroy(): void {
        this.controller.dispose();
        this.frameCache.clear();
    }

    private onClick(): void {
        if (!Number.isSafeInteger(this.currentResId) || this.currentResId <= 0) return;
        if (this.currentIsGem) {
            // 宝石的 resId 是实例 id（gemId）：物品详情两张表都查不到，会落到「未知物品」。
            EventMgr.instance.emit(REWARD_GEM_DETAIL_INTENT, { gemId: String(this.currentResId) });
            return;
        }
        EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: this.currentResId });
    }

    private static async loadTables(): Promise<void> {
        const [props, items, levelUp, gems, gemQualities] = await Promise.all([
            RefUtil.instance.getRefAllAsync(ROLE_PROPERTY_TABLE).catch(() => null),
            RefUtil.instance.getRefAllAsync(ITEM_TABLE).catch(() => null),
            //  读不到就空集：底框退回道具品质口径（颜色可能低一档），但**不能**让奖励格整片不显示。
            RefUtil.instance.getRefAllAsync(CARD_LEVEL_UP_TABLE).catch(() => null),
            //  宝石同理：表缺只影响宝石格，不影响其它奖励。
            RefUtil.instance.getRefAllAsync(GEM_TABLE).catch(() => null),
            RefUtil.instance.getRefAllAsync(GEM_QUALITY_TABLE).catch(() => null),
        ]);
        RewardItemView.propRows = (props ?? []) as IResPropertyRow[];
        RewardItemView.itemRows = (items ?? []) as IItemRefRow[];
        RewardItemView.cardItemIds = cardItemIdsOf(levelUp as readonly { readonly costCardID?: unknown }[] | null);
        RewardItemView.gemTables = {
            gems: parseGemRows(gems as readonly unknown[] | null),
            qualities: parseGemQualityRows(gemQualities as readonly unknown[] | null),
        };
    }

    private static qualityOf(resId: number): number {
        const prop = RewardItemView.propRows.find((row) => Number(row.resId) === resId);
        const item = RewardItemView.itemRows.find((row) => Number(row.resId) === resId);
        const quality = Number(prop?.quality ?? item?.quality);
        return Number.isFinite(quality) && quality >= 1 ? Math.floor(quality) : 1;
    }

    private loadFrame(path: string): Promise<SpriteFrame | null> {
        if (!path || this.resourceScope.disposed) return Promise.resolve(null);
        const cached = this.frameCache.get(path);
        if (cached) return cached;
        const assets = this.controller.resources.assets;
        // ⚠️ `isValid` 必须放在读取 `resourceScope` 之前：Cocos 销毁组件时 `_destruct`
        // 会把对象字段一律置空（`controller` / `frameCache` 变 `null`），而取消加载的拒绝
        // 要晚一个微任务才到，此时 `this.controller.scope` 就是 `null.scope`。
        // 顺序反过来会把「关窗取消」升级成未处理 Promise 拒绝（打开控制台就是一条红字）。
        // JS Map 不持有 Cocos 引用；显式租约避免切对局时共用帧被释放成 uv=null。
        const task = assets.load(spriteFramePathOf(path), SpriteFrame, { scope: this.resourceScope })
            .then((frame) => this.isValid && !this.resourceScope.disposed && frame.isValid ? frame : null, (err) => {
                // 加载失败必须出声：静默吞掉会让奖励格渲染成空框、零报错（结算页看着像「没奖励」）。
                // 关弹窗时作用域先取消在途加载（`ResourceLoadCancelledError`），那次取消是收尾，不是缺图。
                if (this.isValid && !this.resourceScope.disposed) {
                    console.warn(`[RewardItemView] 奖励格资源加载失败：${path}`, err);
                }
                // 失败结果同样留在缓存里，避免同一格每次 render 重复请求、重复报警。
                return null;
            });
        this.frameCache.set(path, task);
        return task;
    }

    /**
     * 铺一格（幂等）。数量 / 概率同步写，图标与品质框异步填（命中缓存就是同帧）。
     * 先清空上一趟的帧，避免回收复用瞬间串图。
     */
    render(data: IRewardItemData): void {
        this.currentResId = data.resId;
        this.currentQuality = Number(data.quality) > 0 ? Math.floor(Number(data.quality)) : 0;
        this.currentIconPath = data.iconPath ?? '';
        // 表已加载过的话先同步判一次，避免第一帧点击落在「还没 await 回来」的空档；
        // 首次加载完成前 `gemTables` 为空，`applyFrames` 会再按真实表值刷新这个标记。
        this.currentIsGem = gemRewardOf(data.resId, this.currentQuality, RewardItemView.gemTables) !== null;
        this.node.active = true;

        const amount = Math.floor(data.amount);
        this.applyAmount(data, Number.isFinite(data.amount) && amount > 0 ? String(amount) : '');

        const rate = Number(data.ratePercent);
        const hasRate = Number.isFinite(rate) && rate > 0;
        // 传进来的是百分比（70 ⇒ 70%），不要再除 100
        const rateText = (data.rateText ?? '').trim();
        // 文本覆盖（宝箱名）比 `N%` 长，`CLAMP` 会裁掉两侧 ⇒ 这一趟临时切 `SHRINK`
        // 让它缩进 100 宽的框里；没有覆盖时恢复 prefab 原值，别的格子行为不变。
        if (rateText !== '') {
            if (this.rateOverflowBackup === null) this.rateOverflowBackup = this.rate.overflow;
            this.rate.overflow = Overflow.SHRINK;
            this.rate.string = rateText;
            this.rate.node.active = true;
        } else {
            if (this.rateOverflowBackup !== null) this.rate.overflow = this.rateOverflowBackup;
            this.rate.string = hasRate ? `${Math.round(rate)}%` : '';
            this.rate.node.active = hasRate;
        }

        this.frame.spriteFrame = null;
        this.icon.spriteFrame = null;
        // 异步填充自带失败兜底：宿主是 `void` 调用，抛出去就是未处理拒绝；
        // 组件已析构（`_destruct` 清了字段）时 `isValid` 仍可安全读，只静默收尾、不再报错。
        void this.applyFrames(data.resId).catch((error: unknown) => {
            if (this.isValid) console.warn('[RewardItemView] 奖励格资源填充失败', error);
        });
    }

    // =====================================================================
    // 数量：「白色底数」+「绿色增量」两段排版
    // =====================================================================

    /**
     * 写数量（幂等）。没传增量就只写一段，并把上一次的两段排版复原。
     *
     * @param fallback `amountText` 缺省时用 `amount` 拼出来的文案（含 `0` ⇒ 空串的判据）。
     */
    private applyAmount(data: IRewardItemData, fallback: string): void {
        this.num.string = data.amountText ?? fallback;
        const suffix = (data.amountSuffix ?? '').trim();
        if (!suffix) {
            this.clearAmountSuffix();
            return;
        }
        this.applyAmountSuffix(suffix, data.amountSuffixColor);
    }

    /**
     * 两段排成一条并把**整组**居中（`200` + 绿色 `+100`）。
     *
     * 做法：先各自按 `Overflow.NONE` 量一次真实字宽（`NONE` 的宽度是**延迟**写回的，
     * 必须 `updateRenderData(true)` 才落盘），再把 `Num` 的框撑成「底数 + 增量」的整组宽、
     * 改左对齐（框以原位置为中心 ⇒ 左对齐的文字自然落在左半边），增量贴住框内 `baseWidth` 处。
     * 这样整组仍然居中，而且 `Num` 节点的宽度**就是整组宽** —— 面板扫奖励数字的闪光带
     * 读的正是这个宽度，不会只扫到前半截。
     */
    private applyAmountSuffix(text: string, color?: Readonly<Color>): void {
        const state = this.amountSuffix ?? this.createAmountSuffix();
        if (!state) return;
        const baseTransform = this.num.node.getComponent(UITransform);
        const suffixTransform = state.node.getComponent(UITransform);
        if (!baseTransform || !suffixTransform) return;

        state.node.active = true;
        state.label.string = text;
        state.label.color = color ?? amountSuffixColor();

        this.num.overflow = Overflow.NONE;
        this.num.updateRenderData(true);
        state.label.overflow = Overflow.NONE;
        state.label.updateRenderData(true);
        const baseWidth = baseTransform.width;
        const suffixWidth = suffixTransform.width;
        const layout = rewardAmountPairLayout(baseWidth, suffixWidth, state.baseX, state.baseAnchorX);
        if (!layout) {
            // 字体这一帧还没排版完（宽度 0 / NaN）⇒ **宁可整段白字也不拆错位**：
            // 拼回一整段、增量熄灯，下一次 `render` 再来一次（面板每次刷新都会重排）。
            this.num.string = `${this.num.string}${text}`;
            state.node.active = false;
            this.restoreAmountBase(state);
            return;
        }

        this.num.horizontalAlign = HorizontalTextAlignment.LEFT;
        this.num.overflow = Overflow.CLAMP;
        baseTransform.setContentSize(layout.groupWidth, state.baseHeight);
        this.num.node.setPosition(layout.numX, state.baseY, 0);
        state.node.setPosition(layout.suffixX, state.baseY, 0);
    }

    /** 复原成「一段数量」：藏掉增量节点，`Num` 回 prefab 那一套宽/对齐/位置。 */
    private clearAmountSuffix(): void {
        const state = this.amountSuffix;
        if (!state) return;
        state.node.active = false;
        this.restoreAmountBase(state);
    }

    /** `Num` 的排版回到 prefab 原样（宽 / 对齐 / 溢出 / 位置都不留上一格的两段痕迹）。 */
    private restoreAmountBase(state: IAmountSuffixState): void {
        this.num.overflow = state.baseOverflow;
        this.num.horizontalAlign = state.baseAlign;
        this.num.node.getComponent(UITransform)?.setContentSize(state.baseWidth, state.baseHeight);
        this.num.node.setPosition(state.baseX, state.baseY, 0);
    }

    /** 懒建增量 Label：字体 / 字号 / 行高 / 描边全部抄 `Num`，只有颜色与对齐不同。 */
    private createAmountSuffix(): IAmountSuffixState | null {
        const numNode = this.num?.node;
        const parent = numNode?.parent ?? this.node;
        const numTransform = numNode?.getComponent(UITransform);
        if (!numNode || !parent || !numTransform) return null;
        const node = new Node('NumGain');
        node.layer = numNode.layer;
        const transform = node.addComponent(UITransform);
        // 左锚点：节点的 x 就是文字左沿，摆位只算一次加法
        transform.setAnchorPoint(0, 0.5);
        const label = node.addComponent(Label);
        label.fontSize = this.num.fontSize;
        label.lineHeight = this.num.lineHeight;
        label.fontFamily = this.num.fontFamily;
        label.useSystemFont = this.num.useSystemFont;
        label.isBold = this.num.isBold;
        label.cacheMode = this.num.cacheMode;
        label.enableOutline = this.num.enableOutline;
        // 拷贝一份颜色值，别让两颗 Label 共用同一个 `Color` 实例
        label.outlineColor = this.num.outlineColor.clone();
        label.outlineWidth = this.num.outlineWidth;
        label.verticalAlign = this.num.verticalAlign;
        label.horizontalAlign = HorizontalTextAlignment.LEFT;
        label.overflow = Overflow.NONE;
        // 量宽靠 `Overflow.NONE`：开着换行的话，文本会被当前框宽折行、量出来的宽度就不对了
        label.enableWrapText = false;
        label.color = amountSuffixColor();
        parent.addChild(node);
        const state: IAmountSuffixState = {
            node,
            label,
            baseX: numNode.position.x,
            baseY: numNode.position.y,
            baseWidth: numTransform.width,
            baseHeight: numTransform.height,
            baseAnchorX: numTransform.anchorX,
            baseOverflow: this.num.overflow,
            baseAlign: this.num.horizontalAlign,
        };
        this.amountSuffix = state;
        return state;
    }

    private async applyFrames(resId: number): Promise<void> {
        const qualityOverride = this.currentQuality;
        const iconOverride = this.currentIconPath;
        await (RewardItemView.tablesLoading ??= RewardItemView.loadTables());
        if (!this.isValid || this.resourceScope.disposed
            || this.currentResId !== resId) return;
        if (this.currentQuality !== qualityOverride) return;
        //  宝石不是道具：`resId` 是宝石实例 id（gemId），品质 / 图标走 `gem` + `gemQuality`。
        const gem = gemRewardOf(resId, qualityOverride, RewardItemView.gemTables);
        this.currentIsGem = gem !== null;
        // 品质覆盖优先：宝箱（`resId=0` + `cardBoxIconName`）在 `item` / `roleProperty` 里查不到，
        // 只靠表查询会全部落到 1 档灰框；宿主已经算好的档位（宝石 / 宝箱）以它为准。
        const quality = gem ? gem.quality
            : qualityOverride > 0 ? qualityOverride : RewardItemView.qualityOf(resId);
        //  卡牌道具（碎片 / 民兵 / 金矿）的品质是「卡牌品阶」，底框要抬一档才是卡牌本身的颜色（绿/蓝/紫/金）。
        const frameQuality = itemFrameQualityOf(quality, !gem && RewardItemView.cardItemIds.has(resId));
        const iconPath = gem?.iconPath || iconOverride
            || resBarIconSpritePath(resBarCellOfRefId(resId, RewardItemView.propRows, RewardItemView.itemRows));
        const [qualityFrame, iconFrame] = await Promise.all([
            this.loadFrame(itemQualityFrameRelPath(frameQuality)),
            this.loadFrame(iconPath),
        ]);
        // 加载期间格子可能已被复用成别的物品，以最后一次 render 为准。
        if (!this.isValid || this.resourceScope.disposed
            || this.currentResId !== resId) return;
        this.frame.spriteFrame = qualityFrame;
        this.icon.spriteFrame = iconFrame;
        this.icon.node.active = iconFrame !== null;
    }
}
