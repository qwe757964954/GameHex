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
import { spriteFramePathOf } from '../ArtPaths';
import { rewardAmountPairLayout } from './RewardItemAmountLayout';
import { isRewardItemGemSync, resolveRewardItemArt } from './RewardItemArt';

const { ccclass, property } = _decorator;

export interface IRewardItemData {
    readonly resId: number;
    readonly amount: number;
    readonly quality?: number;
    readonly iconPath?: string;
    /** 品质框覆写（bundle 内相对路径，如 `image/league/xxx`）；不传按 `resId` 品质自动解析。 */
    readonly framePath?: string;
    readonly ratePercent?: number;
    readonly rateText?: string;
    readonly amountText?: string;
    readonly amountSuffix?: string;
    readonly amountSuffixColor?: Readonly<Color>;
}

let amountSuffixColorCache: Color | null = null;
function amountSuffixColor(): Color {
    return (amountSuffixColorCache ??= new Color(24, 115, 30, 255));
}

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

    private readonly controller = new ComponentController('ui:reward-item');
    private readonly frameCache = new Map<string, Promise<SpriteFrame | null>>();
    private currentResId = 0;
    private currentQuality = 0;
    private currentIconPath = '';
    private currentFramePath = '';
    private rateOverflowBackup: Overflow | null = null;
    private currentIsGem = false;
    private amountSuffix: IAmountSuffixState | null = null;

    private get resourceScope(): ResourceScope {
        return this.controller.scope;
    }

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    protected onDestroy(): void {
        this.node.off(Button.EventType.CLICK, this.onClick, this);
        this.controller.dispose();
        this.frameCache.clear();
    }

    private onClick(): void {
        if (!Number.isSafeInteger(this.currentResId) || this.currentResId <= 0) return;
        if (this.currentIsGem) {
            EventMgr.instance.emit(REWARD_GEM_DETAIL_INTENT, { gemId: String(this.currentResId) });
            return;
        }
        EventMgr.instance.emit(REWARD_ITEM_DETAIL_INTENT, { resId: this.currentResId });
    }

    private loadFrame(path: string): Promise<SpriteFrame | null> {
        if (!path || this.resourceScope.disposed) return Promise.resolve(null);
        const cached = this.frameCache.get(path);
        if (cached) return cached;
        const assets = this.controller.resources.assets;
        const task = assets.load(spriteFramePathOf(path), SpriteFrame, { scope: this.resourceScope })
            .then((frame) => this.isValid && !this.resourceScope.disposed && frame?.isValid ? frame : null, (err) => {
                if (this.isValid && !this.resourceScope.disposed) {
                    console.warn(`[RewardItemView] 奖励格资源加载失败：${path}`, err);
                }
                if (this.frameCache) this.frameCache.delete(path);
                return null;
            });
        this.frameCache.set(path, task);
        return task;
    }

    render(data: IRewardItemData): void {
        this.currentResId = data.resId;
        this.currentQuality = Number(data.quality) > 0 ? Math.floor(Number(data.quality)) : 0;
        this.currentIconPath = data.iconPath ?? '';
        this.currentFramePath = (data.framePath ?? '').trim();
        this.currentIsGem = isRewardItemGemSync(data.resId, this.currentQuality);
        this.node.active = true;

        const amount = Math.floor(data.amount);
        this.applyAmount(data, Number.isFinite(data.amount) && amount > 0 ? String(amount) : '');

        const rate = Number(data.ratePercent);
        const hasRate = Number.isFinite(rate) && rate > 0;
        const rateText = (data.rateText ?? '').trim();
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
        void this.applyFrames(data.resId).catch((error: unknown) => {
            if (this.isValid) console.warn('[RewardItemView] 奖励格资源填充失败', error);
        });
    }

    private applyAmount(data: IRewardItemData, fallback: string): void {
        this.num.string = data.amountText ?? fallback;
        const suffix = (data.amountSuffix ?? '').trim();
        if (!suffix) {
            this.clearAmountSuffix();
            return;
        }
        this.applyAmountSuffix(suffix, data.amountSuffixColor);
    }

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

    private clearAmountSuffix(): void {
        const state = this.amountSuffix;
        if (!state) return;
        state.node.active = false;
        this.restoreAmountBase(state);
    }

    private restoreAmountBase(state: IAmountSuffixState): void {
        this.num.overflow = state.baseOverflow;
        this.num.horizontalAlign = state.baseAlign;
        this.num.node.getComponent(UITransform)?.setContentSize(state.baseWidth, state.baseHeight);
        this.num.node.setPosition(state.baseX, state.baseY, 0);
    }

    private createAmountSuffix(): IAmountSuffixState | null {
        const numNode = this.num?.node;
        const parent = numNode?.parent ?? this.node;
        const numTransform = numNode?.getComponent(UITransform);
        if (!numNode || !parent || !numTransform) return null;
        const node = new Node('NumGain');
        node.layer = numNode.layer;
        const transform = node.addComponent(UITransform);
        transform.setAnchorPoint(0, 0.5);
        const label = node.addComponent(Label);
        label.fontSize = this.num.fontSize;
        label.lineHeight = this.num.lineHeight;
        label.fontFamily = this.num.fontFamily;
        label.useSystemFont = this.num.useSystemFont;
        label.isBold = this.num.isBold;
        label.cacheMode = this.num.cacheMode;
        label.enableOutline = this.num.enableOutline;
        label.outlineColor = this.num.outlineColor.clone();
        label.outlineWidth = this.num.outlineWidth;
        label.verticalAlign = this.num.verticalAlign;
        label.horizontalAlign = HorizontalTextAlignment.LEFT;
        label.overflow = Overflow.NONE;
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
        const frameOverride = this.currentFramePath;
        const art = await resolveRewardItemArt(resId, qualityOverride, iconOverride);
        if (!this.isValid || this.resourceScope.disposed
            || this.currentResId !== resId || this.currentQuality !== qualityOverride
            || this.currentIconPath !== iconOverride || this.currentFramePath !== frameOverride) return;
        this.currentIsGem = art.isGem;
        const [qualityFrame, iconFrame] = await Promise.all([
            this.loadFrame(frameOverride || art.framePath),
            this.loadFrame(art.iconPath),
        ]);
        if (!this.isValid || this.resourceScope.disposed
            || this.currentResId !== resId || this.currentQuality !== qualityOverride
            || this.currentIconPath !== iconOverride || this.currentFramePath !== frameOverride) return;
        this.frame.spriteFrame = qualityFrame;
        this.icon.spriteFrame = iconFrame;
        this.icon.node.active = iconFrame !== null;
    }
}
