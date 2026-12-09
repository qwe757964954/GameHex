import { _decorator, CCFloat, Component, Label, Sprite, UITransform, type SpriteFrame } from 'cc';
import {
    TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT,
    TERRITORY_DECORATION_BUBBLE_MAX_WIDTH,
    TERRITORY_DECORATION_BUBBLE_MIN_WIDTH,
    TERRITORY_DECORATION_BUBBLE_PADDING_X,
    territoryDecorationBubbleWidth,
} from '../model/TerritoryLevelBubble';

const { ccclass, property } = _decorator;

/**
 * 领地地图对白气泡 Item 组件（`ui/territory/TerritoryMonsterBubble.prefab` 根组件）。
 * 供巡逻野怪挑衅气泡与救援宝箱「救救我」气泡共用：高度、文字偏移、字号、描边均由 prefab 承载，
 * 组件内部自洽完成换底图、写文案与按实测字宽撑开九宫格，外部不再操作内部 Sprite / Label。
 */
@ccclass('TerritoryMonsterBubbleView')
export class TerritoryMonsterBubbleView extends Component {
    @property({ type: UITransform, tooltip: '气泡根节点 UITransform（SLICED 拉宽）' })
    viewTransform: UITransform = null!;

    @property({ type: Sprite, tooltip: '气泡底图 Sprite（SLICED + CUSTOM）' })
    bgSprite: Sprite = null!;

    @property({ type: UITransform, tooltip: '文本节点 UITransform' })
    textTransform: UITransform = null!;

    @property({ type: Label, tooltip: '对白文案 Label' })
    textLabel: Label = null!;

    @property({ type: CCFloat, tooltip: '文字左右留白（px，默认按预制体口径）' })
    paddingX = TERRITORY_DECORATION_BUBBLE_PADDING_X;

    @property({ type: CCFloat, tooltip: '气泡最小宽度（px，<=0 时取预制体默认宽）' })
    minWidth = TERRITORY_DECORATION_BUBBLE_MIN_WIDTH;

    @property({ type: CCFloat, tooltip: '气泡最大宽度（px）' })
    maxWidth = TERRITORY_DECORATION_BUBBLE_MAX_WIDTH;

    private designHeight = 0;
    private textLineHeight = 0;
    private ready = false;

    /** 渲染气泡底图与文案，并按实测字宽撑开九宫格（幂等）。 */
    render(text: string, frame: SpriteFrame | null): void {
        this.ensureReady();
        if (this.bgSprite.spriteFrame !== frame) this.bgSprite.spriteFrame = frame;
        const label = this.textLabel;
        label.string = text;
        label.overflow = Label.Overflow.NONE;
        const update = label.updateRenderData;
        if (typeof update === 'function') update.call(label, true);
        const width = this.computeWidth(this.textTransform.contentSize.width);
        this.viewTransform.setContentSize(width, this.designHeight);
        this.textTransform.setContentSize(Math.max(0, width - this.paddingX * 2), this.textLineHeight);
        label.overflow = Label.Overflow.SHRINK;
    }

    /** 切换显隐（未变化不标脏）。 */
    setVisible(visible: boolean): void {
        if (this.node && this.node.isValid !== false && this.node.active !== visible) {
            this.node.active = visible;
        }
    }

    /** 写入节点坐标（未变化不标脏）。 */
    setPosition(x: number, y: number): void {
        if (!this.node || this.node.isValid === false) return;
        const pos = this.node.position;
        if (pos && pos.x === x && pos.y === y && pos.z === 0) return;
        this.node.setPosition(x, y, 0);
    }

    private ensureReady(): void {
        if (this.ready) return;
        this.ready = true;
        this.designHeight = this.viewTransform.contentSize.height > 0
            ? this.viewTransform.contentSize.height
            : TERRITORY_DECORATION_BUBBLE_FRAME_HEIGHT;
        this.textLineHeight = this.textTransform.contentSize.height > 0
            ? this.textTransform.contentSize.height
            : 20;
        if (!(this.minWidth > 0)) {
            this.minWidth = this.viewTransform.contentSize.width > 0
                ? this.viewTransform.contentSize.width
                : TERRITORY_DECORATION_BUBBLE_MIN_WIDTH;
        }
    }

    private computeWidth(textWidth: number): number {
        if (this.paddingX === TERRITORY_DECORATION_BUBBLE_PADDING_X
            && this.minWidth === TERRITORY_DECORATION_BUBBLE_MIN_WIDTH
            && this.maxWidth === TERRITORY_DECORATION_BUBBLE_MAX_WIDTH) {
            return territoryDecorationBubbleWidth(textWidth);
        }
        const safe = Number.isFinite(textWidth) && textWidth > 0 ? textWidth : 0;
        const raw = safe > 0 ? Math.ceil(safe) + this.paddingX * 2 : this.minWidth;
        return Math.max(this.minWidth, Math.min(this.maxWidth, raw));
    }
}
