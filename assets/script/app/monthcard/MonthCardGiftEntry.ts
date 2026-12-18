import { _decorator, Button, Color, Component, Label, Node, RichText, Sprite, SpriteFrame, sp } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { backgroundArtForType, dotArtForType, MONTHCARD_ART } from './MonthCardGiftArt';
import { MonthCardGiftEvent, MonthCardGiftIntentKind, type MonthCardGiftIntentEvent } from './MonthCardGiftEvents';
import { MONTHCARD_ENTRY_LAYOUT } from './MonthCardGiftLayout';
import { MonthCardGiftPrivilegeRow } from './MonthCardGiftPrivilegeRow';
import { MonthCardGiftSlot } from './MonthCardGiftSlot';
import { MONTH_CARD_TYPE_PREMIUM, MONTH_CARD_TYPE_WELFARE, MonthCardGiftPhase, type IMonthCardGiftView } from './MonthCardGiftTable';
import { MONTHCARD_TEXTS, remainText } from './MonthCardGiftTexts';

const { ccclass, property } = _decorator;

export interface IMonthCardGiftEntryArt {
    readonly frames: ReadonlyMap<string, SpriteFrame>;
    readonly rewardIcons: ReadonlyMap<number, SpriteFrame>;
}

const MONTHCARD_TEXT_COLORS: Readonly<Record<number, {
    readonly titleFill: string;
    readonly descFill: string;
    readonly descOutline: string;
}>> = {
    [MONTH_CARD_TYPE_WELFARE]: {
        titleFill: '#f6e078',
        descFill: '#e5ebfe', descOutline: '#160e08',
    },
    [MONTH_CARD_TYPE_PREMIUM]: {
        titleFill: '#ffee72',
        descFill: '#e3dae6', descOutline: '#000000',
    },
};

const MONTHCARD_DESC_HIGHLIGHT = '#FF9900';
const MONTHCARD_DESC_OUTLINE_WIDTH = 2;
const MONTHCARD_BUBBLE_SPIN_SECONDS = 48;

const _colorCache = new Map<string, Color>();
function hexColor(hex: string): Color {
    let color = _colorCache.get(hex);
    if (!color) {
        color = new Color();
        Color.fromHEX(color, hex);
        _colorCache.set(hex, color);
    }
    return color;
}

function descSegment(text: string, fill: string, outline: string): string {
    return `<outline color=${outline} width=${MONTHCARD_DESC_OUTLINE_WIDTH}><color=${fill}>${text}</color></outline>`;
}

@ccclass('MonthCardGiftEntry')
export class MonthCardGiftEntry extends Component {
    @property({ type: Sprite, tooltip: 'Bg：卡面' })
    bg: Sprite = null!;

    @property({ type: Node, tooltip: 'SpNode：yueka spine 容器' })
    spNode: Node = null!;

    @property({ type: Node, tooltip: 'BtnBuy：主按钮' })
    btnBuy: Node = null!;

    @property({ type: Label, tooltip: 'BtnBuy/Label：按钮文案' })
    btnBuyLabel: Label = null!;

    @property({ type: Node, tooltip: 'BoughtTag：已购买角标' })
    boughtTag: Node = null!;

    @property({ type: Label, tooltip: 'LbTime：剩余时间' })
    lbTime: Label = null!;

    @property({ type: RichText, tooltip: 'DescTitle：有效期说明' })
    descTitle: RichText = null!;

    @property({ type: Node, tooltip: 'BtnTaken：已领取按钮（恒隐藏）' })
    btnTaken: Node = null!;

    @property({ type: Node, tooltip: 'BtnReward：领取按钮' })
    btnReward: Node = null!;

    @property({ type: RedDot, tooltip: 'BtnReward/RedDot：领取红点（工程通用红点）' })
    redDot: RedDot = null!;

    @property({ type: Node, tooltip: 'GainBubble：立即获得气泡' })
    gainBubble: Node = null!;

    @property({ type: Node, tooltip: 'GainLabel：立即获得文案' })
    gainLabel: Node = null!;

    @property({ type: MonthCardGiftSlot, tooltip: 'GainGoods：购买即时奖励' })
    gainGoods: MonthCardGiftSlot = null!;

    @property({ type: Node, tooltip: 'DayBg：每日奖励区底' })
    dayBg: Node = null!;

    @property({ type: Node, tooltip: 'DayDot：每日领取前的点' })
    dayDot: Node = null!;

    @property({ type: Node, tooltip: 'DayLabel：每日领取文案' })
    dayLabel: Node = null!;

    @property({ type: Node, tooltip: 'DayRewardList：每日奖励格容器' })
    dayList: Node = null!;

    @property({ type: Node, tooltip: 'PrivilegeList：特权行容器' })
    privilegeList: Node = null!;

    @property({ type: Label, tooltip: 'Title：卡名' })
    titleLabel: Label = null!;

    private view: IMonthCardGiftView | null = null;
    private privilegeRows: MonthCardGiftPrivilegeRow[] = [];
    private daySlots: MonthCardGiftSlot[] = [];
    private skeleton: sp.Skeleton = null!;
    private buyButton: Button = null!;
    private rewardButton: Button = null!;
    private bubbleAngle = 0;

    protected onLoad(): void {
        this.privilegeRows = this.privilegeList.getComponentsInChildren(MonthCardGiftPrivilegeRow);
        this.daySlots = this.dayList.getComponentsInChildren(MonthCardGiftSlot);
        this.skeleton = this.spNode.getComponent(sp.Skeleton);
        this.buyButton = this.btnBuy.getComponent(Button);
        this.buyButton.node.on(Button.EventType.CLICK, this.handleBuyClick, this);
        this.rewardButton = this.btnReward.getComponent(Button);
        this.rewardButton.node.on(Button.EventType.CLICK, this.handleClaimClick, this);
    }

    applyView(view: IMonthCardGiftView, art: IMonthCardGiftEntryArt, busy: boolean): void {
        this.view = view;
        const gift = view.gift;
        const dy = view.layoutDy;
        const colors = MONTHCARD_TEXT_COLORS[gift.type] ?? MONTHCARD_TEXT_COLORS[MONTH_CARD_TYPE_WELFARE];
        this.buyButton.interactable = !busy;
        this.rewardButton.interactable = !busy;

        const bgFrame = art.frames.get(backgroundArtForType(gift.type));
        if (bgFrame) this.bg.spriteFrame = bgFrame;

        this.titleLabel.string = gift.title;
        const titlePos = MONTHCARD_ENTRY_LAYOUT.titlePos[gift.type] ?? MONTHCARD_ENTRY_LAYOUT.titlePos[MONTH_CARD_TYPE_WELFARE];
        this.titleLabel.node.setPosition(titlePos.x, titlePos.y, 0);
        this.titleLabel.color = hexColor(colors.titleFill);

        this.descTitle.string = [
            descSegment(MONTHCARD_TEXTS.descPrefix, colors.descFill, colors.descOutline),
            descSegment(String(gift.continueDays), MONTHCARD_DESC_HIGHLIGHT, colors.descOutline),
            descSegment(MONTHCARD_TEXTS.descSuffix, colors.descFill, colors.descOutline),
        ].join('');
        this.descTitle.node.setPosition(MONTHCARD_ENTRY_LAYOUT.descPos.x, MONTHCARD_ENTRY_LAYOUT.descPos.y - dy, 0);

        const bought = view.bought;
        this.boughtTag.active = bought;
        this.boughtTag.setPosition(
            MONTHCARD_ENTRY_LAYOUT.boughtTagPos.x,
            MONTHCARD_ENTRY_LAYOUT.boughtTagPos.y - view.boughtTagDy,
            0,
        );
        this.lbTime.node.active = bought;
        this.lbTime.node.setPosition(MONTHCARD_ENTRY_LAYOUT.timePos.x, MONTHCARD_ENTRY_LAYOUT.timePos.y - dy, 0);
        this.presentRemain(view.remainMs);

        const spin = bought && gift.type === MONTH_CARD_TYPE_PREMIUM && !view.claimedToday;
        this.spNode.active = spin;
        if (spin) {
            const current = this.skeleton.animation
                || this.skeleton.skeletonData.getRuntimeData(true).animations[0].name;
            if (current && this.skeleton.animation !== current) this.skeleton.setAnimation(0, current, true);
        }

        this.presentSlot(view, dy);

        const hasDayReward = gift.dayRewards.length > 0;
        this.dayBg.active = hasDayReward;
        this.dayDot.active = hasDayReward;
        this.dayLabel.active = hasDayReward;
        this.dayList.active = hasDayReward;
        if (hasDayReward) {
            const dotFrame = art.frames.get(MONTHCARD_ART.dotRich);
            const dotSprite = this.dayDot.getComponent(Sprite);
            if (dotFrame && dotSprite) dotSprite.spriteFrame = dotFrame;
            this.presentDayRewards(view, art);
        } else {
            for (const slot of this.daySlots) slot.hide();
        }

        const buyReward = gift.buyReward;
        const hasBuyReward = buyReward !== null;
        this.gainBubble.active = hasBuyReward;
        this.gainLabel.active = hasBuyReward;
        this.gainGoods.node.active = hasBuyReward;
        if (buyReward) {
            this.gainGoods.render(art.rewardIcons.get(buyReward.resId) ?? null, String(buyReward.number));
        }

        this.presentPrivileges(view, art);
    }

    private presentSlot(view: IMonthCardGiftView, dy: number): void {
        this.btnTaken.active = false;

        const claimable = view.phase === MonthCardGiftPhase.Claimable;
        this.btnReward.active = claimable;
        this.redDot.setRedDot(claimable);

        if (claimable) {
            this.btnBuy.active = false;
            return;
        }

        this.btnBuy.active = true;
        const price = view.gift.price;
        if (view.bought) {
            this.btnBuy.setPosition(MONTHCARD_ENTRY_LAYOUT.renewPos.x, MONTHCARD_ENTRY_LAYOUT.renewPos.y - dy, 0);
            this.btnBuyLabel.string = `${MONTHCARD_TEXTS.renewPrefix}${MONTHCARD_TEXTS.buyPrefix}${price}`;
        } else {
            this.btnBuy.setPosition(MONTHCARD_ENTRY_LAYOUT.buyPos.x, MONTHCARD_ENTRY_LAYOUT.buyPos.y - dy, 0);
            this.btnBuyLabel.string = `${MONTHCARD_TEXTS.buyPrefix}${price}`;
        }
    }

    private presentDayRewards(view: IMonthCardGiftView, art: IMonthCardGiftEntryArt): void {
        const rewards = view.gift.dayRewards;
        const slots = this.daySlots;
        for (let index = 0; index < slots.length; index++) {
            const reward = rewards[index];
            if (!reward) {
                slots[index].hide();
                continue;
            }
            slots[index].node.active = true;
            slots[index].render(art.rewardIcons.get(reward.resId) ?? null, String(reward.number));
        }
    }

    private presentPrivileges(view: IMonthCardGiftView, art: IMonthCardGiftEntryArt): void {
        const privileges = view.gift.privileges;
        const dotFrame = art.frames.get(dotArtForType(view.gift.type)) ?? null;
        const rows = this.privilegeRows;
        for (let index = 0; index < rows.length; index++) {
            const privilege = privileges[index];
            if (!privilege) {
                rows[index].hide();
                continue;
            }
            rows[index].node.active = true;
            rows[index].render(dotFrame, privilege.desc);
        }
    }

    tickRemain(nowMs: number): boolean {
        const view = this.view;
        if (!view || !view.bought) return false;
        const remainMs = view.endTimeMs - nowMs;
        if (remainMs <= 0) {
            this.presentRemain(0);
            return true;
        }
        this.presentRemain(remainMs);
        return false;
    }

    private presentRemain(remainMs: number): void {
        this.lbTime.string = remainText(remainMs);
    }

    protected update(dt: number): void {
        if (!this.gainBubble.activeInHierarchy) return;
        this.bubbleAngle = (this.bubbleAngle + (360 / MONTHCARD_BUBBLE_SPIN_SECONDS) * dt) % 360;
        this.gainBubble.angle = -this.bubbleAngle;
    }

    private handleBuyClick(): void {
        const view = this.view;
        if (!view) return;
        EventMgr.instance.emit(MonthCardGiftEvent.Intent, {
            kind: MonthCardGiftIntentKind.Buy,
            plan: view.gift.plan,
        } satisfies MonthCardGiftIntentEvent);
    }

    private handleClaimClick(): void {
        const view = this.view;
        if (!view) return;
        EventMgr.instance.emit(MonthCardGiftEvent.Intent, {
            kind: MonthCardGiftIntentKind.Claim,
            plan: view.gift.plan,
        } satisfies MonthCardGiftIntentEvent);
    }
}
