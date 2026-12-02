import { _decorator, Button, Component, Label, Node, Prefab, Sprite, SpriteFrame } from 'cc';
import type { ZCDeckCard } from './CardLineupTypes';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';
import type { IBoardCardHost } from './LineupBoardCard';
import { CardUnitPreview } from './CardUnitPreview';

const { ccclass, property } = _decorator;

/** 布阵站台一次渲染要的三张图（面板预加载传入）。 */
export interface ZCBoardSlotFrames {
    disc: SpriteFrame | null;
    hero: SpriteFrame | null;
    badge: SpriteFrame | null;
}

/**
 * 布阵面板上阵区一个站台。
 * 层次：木台底座 → 品级垫盘 → 职业 Q 版立绘 → 职业角标 + N级。
 * 与页面 CardLineupSlot 版式不同；角色图复用 cardHead，缺图时清空。
 *
 * ── 交互 ─────────────────────────────────────────────────────────────
 * 点已上阵的卡 → 下阵（复用 `IBoardCardHost.onCardTap`：页面收到时这张卡已在
 * `deployedIds` 里，走的就是 remove 分支）。
 * 空站台没有 `currentCard`，点击直接忽略，不会误下阵。
 * 点击由 prefab 根节点的 `cc.Button`（NONE、target=null）处理，代码只在 `onLoad`
 * 绑 `CLICK`，不再自己收 `TOUCH_*`（卡池那边由 `VScrollViewItem` 判定）。
 */
@ccclass('LineupBoardSlot')
export class LineupBoardSlot extends Component {
    @property({ type: Sprite, tooltip: 'Stage：木台底座' })
    stage: Sprite = null;

    @property({ type: Sprite, tooltip: 'Disc：品级垫盘' })
    disc: Sprite = null;

    @property({ type: Sprite, tooltip: 'Hero：职业 Q 版立绘' })
    hero: Sprite = null;

    @property({ type: Sprite, tooltip: 'ClassBadge：职业角标' })
    classBadge: Sprite = null;

    @property({ type: Label, tooltip: 'LevelLabel：等级' })
    levelLabel: Label = null;

    @property({ type: Node, tooltip: '空站位时整组隐藏（底座垫盘保留）' })
    unitGroup: Node = null;

    @property({ tooltip: '养成表落地前的等级占位值' })
    fallbackLevel = 3;

    @property({ tooltip: '上阵兵种待机动画的可见高度' })
    previewHeight = 90;

    @property({ tooltip: '拖拽悬停放大倍数' })
    dropTargetScale = 1.08;

    /** 点击宿主，由 `LineupBoardPage` 在灌数据时注入（不是 @property，不落 prefab）。 */
    tapHost: IBoardCardHost | null = null;

    private baseScaleX = 1;
    private baseScaleY = 1;
    private baseScaleZ = 1;
    private dropTargetActive = false;
    private preview: CardUnitPreview | null = null;
    private currentCard: ZCDeckCard | null = null;

    protected onLoad(): void {
        const scale = this.node.scale;
        this.baseScaleX = scale.x;
        this.baseScaleY = scale.y;
        this.baseScaleZ = scale.z;
        //  点击交给 prefab 根节点上的 cc.Button（NONE、target=null），代码只绑 CLICK，
        //  不再自己收 TOUCH_*、记按下位移。
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    /** 拖拽落点高亮（放大，幂等）。 */
    setDropTarget(active: boolean): void {
        if (active === this.dropTargetActive) return;
        this.dropTargetActive = active;
        const ratio = active ? Math.max(0.01, this.dropTargetScale) : 1;
        this.node.setScale(this.baseScaleX * ratio, this.baseScaleY * ratio, this.baseScaleZ);
    }

    /** @param frames null 项清空旧图；level 不传用 fallbackLevel。 */
    render(card: ZCDeckCard, frames: ZCBoardSlotFrames, level?: number, prefab?: Prefab | null): void {
        this.disc.spriteFrame = frames.disc;
        this.hero.spriteFrame = frames.hero;
        this.classBadge.spriteFrame = frames.badge;
        if (prefab) {
            // 体型跟阵容页同口径：归一之后乘 `prefabSize`（见 `CardPreviewScale`）。
            (this.preview ??= new CardUnitPreview(this.hero, this.previewHeight))
                .show(prefab, card.prefabSize ?? 1);
        } else {
            this.preview?.clear();
        }
        this.levelLabel.string = `${Math.max(1, Math.round(level ?? this.fallbackLevel))}${CARD_LINEUP_TEXTS.levelSuffix}`;
        this.currentCard = card;
        this.setEmpty(false);
    }

    /** 空站台：只切立绘与等级牌，底座垫盘始终在。 */
    setEmpty(empty: boolean): void {
        if (empty) {
            this.preview?.clear();
            // 空站台不再响应点击 —— 否则手指点到空格也会把上一张卡的下阵请求发出去。
            this.currentCard = null;
        }
        this.unitGroup.active = !empty;
    }

    // 短按：空站台没有 currentCard，直接忽略，避免把上一张卡的下阵请求发出去。

    private onClick(): void {
        if (!this.tapHost || !this.currentCard) return;
        this.tapHost.onCardTap(this.currentCard);
    }
}
