import { _decorator, Button, Color, Component, instantiate, Label, Node, Prefab, Sprite, SpriteFrame, UITransform } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { ResBarEvent } from '../common/ResTypes';
import { formatResBarAmountText, type ResBarSlot } from './MainResBarTypes';
import { loadResBarSprite } from './MainResBarArt';
import {
    formatResBarSpendFloat,
    resBarCountValue,
    resBarSpendFlashColor,
    resBarSpendFloatFx,
    resBarSpendFx,
} from './MainResBarFeedback';

const { ccclass, property } = _decorator;

/**
 * 资源栏单格：渲染图标/数值/加号，并驱动扣除反馈（白闪 + 跳后再扣 + 上方飘 -N）。
 * 曲线在 MainResBarFeedback，本文件只取 fx 写节点；不用 tween，不挂 update，由 ResBar 统一推进。
 */
@ccclass('MainResBarSlot')
export class MainResBarSlot extends Component {
    @property({ type: Sprite, tooltip: 'Icon：资源图标' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'Value：数值（体力是 当前/上限）' })
    valueLabel: Label = null!;

    /**
     * 补货加号：只有能补货的格（体力等）才有，商城金币 / 钻石格不绑 —— 合法配置，不是漏绑。
     */
    @property({ type: Node, tooltip: 'Plus：补货加号（只有可补货的格子才有，如体力格；没有就留空）' })
    plus: Node | null = null;

    @property({ type: Prefab, tooltip: 'SpendFloat：扣减飘字模板（字号/描边/锚点都在 prefab 里）' })
    spendFloatPrefab: Prefab | null = null;

    @property({ type: SpriteFrame, tooltip: 'Optional icon supplied by the host prefab; otherwise use the resource table icon' })
    iconOverride: SpriteFrame | null = null;

    @property({ tooltip: 'Keep the add affordance visible for this host appearance' })
    alwaysShowPlus = false;

    /** 防串图令牌：异步回调回来时数据可能已换。 */
    private token = 0;
    /** 上一次成功加载并展示的图标名：同键跳过异步重载。 */
    private loadedIconArt = '';

    /** 反馈期间到达的新数据只暂存：滚动中被推包重写会让数字突然跳回。 */
    private pendingSlot: ResBarSlot | null = null;
    /** 基准缩放（prefab 上的原值；反馈只写「基准 × fx」，不覆盖宿主的美术设定）。 */
    private iconBaseScale = 1;
    private labelBaseScale = 1;

    // ── 扣：白闪 + 跳动 + 再扣 + 上方飘 `-N`（`spendElapsed < 0` = 没在播）────────
    private spendElapsed = -1;
    private spendFrom = 0;
    private spendTo = 0;
    /** 这一笔扣了多少（飘字文本用）。 */
    private spendAmount = 0;
    /** 数字节点的原始 y（`labelHop` 是相对它的位移）。 */
    private labelBaseY = 0;
    /** 数字的常态字色（prefab 里那一档）—— 闪烁时从这个值混向纯白，收尾混回来。 */
    private readonly labelBaseColor = new Color(255, 255, 255, 255);
    /** 帧内复用的临时颜色对象，避免每帧分配。 */
    private readonly spendColor = new Color(255, 255, 255, 255);
    private readonly floatColor = new Color(255, 255, 255, 255);
    /** 上方飘字节点（懒建，见 {@link ensureSpendFloat}）。 */
    private spendFloat: Node | null = null;
    private spendFloatLabel: Label | null = null;
    /** 飘字起点的本地坐标（`y` = 槽位半高 + prefab 根节点的初始 y 偏移）。 */
    private spendFloatStartY = 0;
    private spendFloatX = 0;
    /** 最新已知的权威数量基线（收到新值立刻推进，避免动画期间的无关推送重复触发扣除）。 */
    private settledValue: number | null = null;
    /** 落定值的换算口径（资源键 + 体力上限）：显示文本已缩写，不能反解析。 */
    private settledKey = '';
    private settledCap = 0;

    onLoad(): void {
        this.iconBaseScale = this.icon.node.scale.x;
        this.labelBaseScale = this.valueLabel.node.scale.x;
        this.labelBaseY = this.valueLabel.node.position.y;
        this.labelBaseColor.set(this.valueLabel.color);
        this.node.on(Button.EventType.CLICK, this.onClickSlot, this);
    }

    /** 反馈是否在播（`ResBar` 用它决定还要不要继续 `update`）。 */
    get isFeedbackPlaying(): boolean {
        return this.spendElapsed >= 0;
    }

    /** 新值比权威基线少多少；0 = 没扣（涨 / 首帧 / 脏数据）。 */
    spendDeltaOf(amount: number): number {
        if (this.settledValue === null) return 0;
        const next = Number.isFinite(amount) ? amount : 0;
        const delta = this.settledValue - next;
        return delta > 0 ? delta : 0;
    }

    /**
     * 播一次「资源被扣除」：先白闪并跳一下，跳完才从扣前值滚到扣后值，同时上方飘 -N。
     * 顺序不能反：先把新值写进 label 再演就成了「先扣再闪」，所以这里立刻把 label 钉回扣前值。
     *
     * @param next 扣后的那一格数据；不传则按已落定的当前值当扣后值
     */
    playSpendFeedback(amount: number, next?: ResBarSlot | null): void {
        if (!this.node.active) return;
        if (!Number.isFinite(amount) || amount <= 0) return;
        this.spendTo = next ? next.amount : Math.max(0, this.settledValue ?? 0);
        this.spendAmount = Math.max(1, Math.round(amount));
        this.spendFrom = this.spendTo + this.spendAmount;
        this.settledValue = this.spendTo;
        if (next) {
            this.settledKey = next.key;
            this.settledCap = next.cap;
        }
        this.pendingSlot = next ?? null;
        this.spendElapsed = 0;
        this.prepareSpendFloat();
        this.applySpend();
    }

    /** 逐帧推进扣除反馈；`true` = 还在播。 */
    step(dt: number): boolean {
        if (this.spendElapsed < 0) return false;
        const safe = Number.isFinite(dt) && dt > 0 ? dt : 0;
        this.spendElapsed += safe;
        if (!resBarSpendFx(this.spendElapsed)) {
            this.finishSpend();
            return false;
        }
        this.applySpend();
        return true;
    }

    /** 立刻中止（整格隐藏 / 数据重置）：复原缩放、位移、字色，并吞掉暂存值。 */
    cancelFeedback(): void {
        this.cancelSpend();
        // `cancelSpend` 没在播时会早退，飘字得单独收一次（它可能正飘着而时间轴刚结束）。
        this.hideSpendFloat();
        this.pendingSlot = null;
        this.settledValue = null;
        this.settledKey = '';
        this.settledCap = 0;
    }

    /**
     * 渲染单格；扣除检测与基线推进在内部原子完成，避免动画期间无关推送重播 `-N`。
     *
     * @param slot      null = 整格隐藏。
     * @param iconFrame 宿主直传的图标帧（如城墙材料）；`undefined` 时走 `iconOverride` 或 `slot.iconArt`。
     */
    render(slot: ResBarSlot | null, iconFrame?: SpriteFrame | null): void {
        if (!slot) {
            this.cancelFeedback();
            this.loadedIconArt = '';
            this.node.active = false;
            return;
        }
        this.node.active = true;
        if (this.settledValue !== null && this.settledKey === slot.key) {
            const spent = this.spendDeltaOf(slot.amount);
            if (spent > 0) {
                this.playSpendFeedback(spent, slot);
            } else if (this.isFeedbackPlaying) {
                this.settledValue = slot.amount;
                this.settledCap = slot.cap;
                this.pendingSlot = slot;
            } else {
                this.applySlot(slot);
            }
        } else {
            if (this.isFeedbackPlaying) {
                this.cancelSpend();
                this.hideSpendFloat();
                this.pendingSlot = null;
            }
            this.applySlot(slot);
        }
        if (this.plus) this.plus.active = this.alwaysShowPlus || slot.showPlus;
        this.applyIcon(slot.iconArt, iconFrame);
    }

    private onClickSlot(): void {
        if (!this.settledKey) return;
        EventMgr.instance.emit(ResBarEvent.SlotClick, { key: this.settledKey }, this.node.parent ?? this);
    }

    private applyIcon(iconArt: string, iconFrame?: SpriteFrame | null): void {
        if (this.iconOverride) {
            this.icon.spriteFrame = this.iconOverride;
            return;
        }
        if (iconFrame !== undefined) {
            this.token++;
            this.loadedIconArt = '';
            this.icon.spriteFrame = iconFrame;
            return;
        }
        if (!iconArt) {
            this.token++;
            this.loadedIconArt = '';
            this.icon.spriteFrame = null;
            return;
        }
        if (iconArt === this.loadedIconArt && this.icon.spriteFrame) return;
        const current = ++this.token;
        void loadResBarSprite(iconArt).then((frame) => {
            if (!this.isValid || current !== this.token) return;
            if (frame) {
                this.loadedIconArt = iconArt;
                this.icon.spriteFrame = frame;
            }
        });
    }

    /** 整格落地：换算口径、原始值、显示文本一起换（只写文本再反解析会丢缩写精度）。 */
    private applySlot(slot: ResBarSlot): void {
        this.settledKey = slot.key;
        this.settledCap = slot.cap;
        this.settledValue = slot.amount;
        this.valueLabel.string = slot.valueText;
    }

    /** 按当前 `spendElapsed` 写一帧（缩放 + 位移 + 字色 + 文本）。 */
    private applySpend(): void {
        const fx = resBarSpendFx(this.spendElapsed);
        if (!fx) return;
        this.icon.node.setScale(this.iconBaseScale * fx.iconScale, this.iconBaseScale * fx.iconScale, 1);
        this.valueLabel.node.setScale(this.labelBaseScale * fx.labelScale, this.labelBaseScale * fx.labelScale, 1);
        this.valueLabel.node.setPosition(this.valueLabel.node.position.x, this.labelBaseY + fx.labelHop, 0);
        const [r, g, b] = resBarSpendFlashColor(
            [this.labelBaseColor.r, this.labelBaseColor.g, this.labelBaseColor.b],
            fx.whiteStrength,
        );
        // 透明度也走 label.color：Label 顶点色带 alpha，白字「闪」靠它。
        const alpha = Math.round(this.labelBaseColor.a * fx.labelAlpha);
        this.spendColor.set(r, g, b, alpha);
        this.valueLabel.color = this.spendColor;
        const value = resBarCountValue(this.spendFrom, this.spendTo, fx.countRatio);
        this.valueLabel.string = formatResBarAmountText(this.settledKey, value, this.settledCap);
        this.applySpendFloat();
    }

    /** 上方的 `-N` 飘字：懒建在槽位下面，样式全部来自 `MainResBarSpendFloat.prefab`。 */
    private ensureSpendFloat(): Label | null {
        if (this.spendFloatLabel) return this.spendFloatLabel;
        const host = this.valueLabel.node;
        if (!host.isValid || !this.spendFloatPrefab) return null;
        const node = instantiate(this.spendFloatPrefab);
        const gap = node.position.y;
        this.spendFloatStartY = this.node.getComponent(UITransform).height / 2 + gap;
        this.spendFloatX = host.position.x;

        node.name = 'SpendFloat';
        node.layer = host.layer;
        node.setParent(this.node);
        node.setPosition(this.spendFloatX, this.spendFloatStartY, 0);
        const label = node.getComponent(Label);
        if (!label) {
            node.destroy();
            return null;
        }
        node.active = false;
        this.spendFloat = node;
        this.spendFloatLabel = label;
        return label;
    }

    /** 起播：写好文本、压回起点、显示出来。 */
    private prepareSpendFloat(): void {
        const label = this.ensureSpendFloat();
        if (!label || !this.spendFloat) return;
        label.string = formatResBarSpendFloat(this.spendAmount);
        this.spendFloat.setPosition(this.spendFloatX, this.spendFloatStartY, 0);
        this.spendFloat.active = true;
    }

    /** 每一帧：上移 + 淡出；飘完（或没在飘）就藏起来。 */
    private applySpendFloat(): void {
        const node = this.spendFloat;
        if (!node) return;
        const fx = resBarSpendFloatFx(this.spendElapsed);
        if (!fx) {
            node.active = false;
            return;
        }
        node.setPosition(this.spendFloatX, this.spendFloatStartY + fx.rise, 0);
        if (this.spendFloatLabel) {
            this.floatColor.set(255, 255, 255, Math.round(255 * fx.alpha));
            this.spendFloatLabel.color = this.floatColor;
        }
    }

    /** 收起飘字（收尾 / 中止都要调，否则下次进主城会看到一条没飘完的 `-N`）。 */
    private hideSpendFloat(): void {
        if (this.spendFloat) this.spendFloat.active = false;
    }

    /** 收尾：缩放 / 位移 / 字色 / 飘字全部复原，扣后值落地。 */
    private finishSpend(): void {
        this.spendElapsed = -1;
        this.hideSpendFloat();
        this.restoreSpendVisual();
        const pending = this.pendingSlot;
        this.pendingSlot = null;
        if (pending) {
            this.applySlot(pending);
            return;
        }
        this.settledValue = this.spendTo;
        this.valueLabel.string = formatResBarAmountText(this.settledKey, this.spendTo, this.settledCap);
    }

    /** 中止「扣」的时间轴：字色 / 透明度 / 位移 / 飘字必须一起复原，否则会留半透明白字。 */
    private cancelSpend(): void {
        if (this.spendElapsed < 0) return;
        this.spendElapsed = -1;
        this.hideSpendFloat();
        this.restoreSpendVisual();
    }

    private restoreSpendVisual(): void {
        this.icon.node.setScale(this.iconBaseScale, this.iconBaseScale, 1);
        this.valueLabel.node.setScale(this.labelBaseScale, this.labelBaseScale, 1);
        this.valueLabel.node.setPosition(this.valueLabel.node.position.x, this.labelBaseY, 0);
        this.spendColor.set(
            this.labelBaseColor.r, this.labelBaseColor.g, this.labelBaseColor.b, this.labelBaseColor.a,
        );
        this.valueLabel.color = this.spendColor;
    }
}
