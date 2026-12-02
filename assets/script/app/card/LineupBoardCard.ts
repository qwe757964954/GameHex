import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import type { ZCDeckCard } from './CardLineupTypes';
import { CARD_LINEUP_TEXTS } from './CardLineupTexts';

const { ccclass, property } = _decorator;

/** 卡池单卡一次渲染需要的三张图。 */
export interface ZCBoardCardFrames {
    /** 品级卡框 `common_img_pzk_01..04`（`image/frame`）。 */
    frame: SpriteFrame | null;
    /** 卡牌角色图（`icons/cardHead`）。 */
    hero: SpriteFrame | null;
    /** 左上角职业角标 `class_*`（`image/icon/card`）。 */
    badge: SpriteFrame | null;
}

/**
 * 布阵面板里卡面被点到的宿主（由 `LineupBoardPage` 实现，目前站台在用）。
 *
 * 卡看得见的是自己，决定「上阵 / 下阵」的是页面 —— 这里只上报点击，不碰草稿。
 */
export interface IBoardCardHost {
    /** 短按点击：未上阵 → 上阵；已上阵 → 下阵。 */
    onCardTap(card: ZCDeckCard): void;
}

/**
 * 「布阵」面板下半个卡池里的一张卡。
 *
 * 挂在 `LineupBoardCard.prefab` 根节点上，由 `LineupBoardPage` 批量取到后逐个填数据。
 *
 * 层次（自下而上）：品级卡框 → 职业角标 → 立绘 → 压暗遮罩 → 等级牌 → 「已上阵」对勾。
 * 压暗遮罩与对勾只用来表达「这张已经在上阵区」，`Dim` 的黑色与透明度绑在 prefab 的
 * Sprite 上（样式在 prefab、代码只切显隐），与项目既有约定一致。
 *
 *  卡框 100×100 来自 `image/frame`，与页面那套 155×195 的 `common_img_kp_*` 不是同一张，
 * 别把 `cardUiArt.face` 拿来这里用。
 *
 * ── 交互 ─────────────────────────────────────────────────────────────
 * 卡片自己**不收触摸**：卡池挂在 `VirtualScrollView` 上，条的按下-抬起位移判定
 * 由 `VScrollViewItem` 做（滑动列表不误触发），页面的 `onItemClickFn` 按下标取卡
 * 上报 —— 与 `CardLineupPage` 的卡库同一套。
 */
@ccclass('LineupBoardCard')
export class LineupBoardCard extends Component {
    @property({ type: Sprite, tooltip: 'Frame：品级卡框（common_img_pzk_01..04，按品级换图）' })
    frame: Sprite = null;

    @property({ type: Sprite, tooltip: 'Badge：左上角职业角标（class_*）' })
    badge: Sprite = null;

    @property({ type: Sprite, tooltip: 'Hero：cardHead 角色图' })
    hero: Sprite = null;

    @property({ type: Node, tooltip: 'Dim：整卡压暗遮罩（已上阵时显示），压在角标/立绘之上、对勾之下' })
    dim: Node = null;

    @property({ type: Node, tooltip: 'Check：绿色对勾（已上阵时显示）' })
    check: Node = null;

    @property({ type: Label, tooltip: 'LevelLabel：左下角等级（写成「N级」，与站台一致）' })
    levelLabel: Label = null;

    @property({ tooltip: '等级占位值：养成表落地前统一用这个数' })
    fallbackLevel = 1;

    /**
     * 填入一张卡池卡。
     *
     * @param card    卡牌数据
     * @param frames  已加载好的三张图；某张为 `null` 时会清空该位置（条目复用，不能保留上一张的图）
     * @param onField 是否已在上阵区（决定压暗遮罩与对勾的显隐）
     * @param level   该卡等级；不传用 `fallbackLevel`
     */
    render(card: ZCDeckCard, frames: ZCBoardCardFrames, onField: boolean, level?: number): void {
        //  三张图无条件赋值：本组件由虚拟列表复用，`null` 时跳过赋值会把上一张卡的
        //  卡框 / 角标留在这一张上（串图）。`this.frame` 等是必绑组件，不用判。
        this.frame.spriteFrame = frames.frame;
        this.badge.spriteFrame = frames.badge;
        this.hero.spriteFrame = frames.hero;
        this.levelLabel.string = `${Math.max(1, Math.round(level ?? this.fallbackLevel))}${CARD_LINEUP_TEXTS.levelSuffix}`;
        this.setOnField(onField);
    }

    /** 只切「已上阵」态（面板做一键下阵时用它整列刷新）。 */
    setOnField(onField: boolean): void {
        this.dim.active = onField;
        this.check.active = onField;
    }
}
