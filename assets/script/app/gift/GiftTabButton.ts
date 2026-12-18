import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { COMMON_THEME_COLORS } from '../common/CommonTheme';

const { ccclass, property } = _decorator;

const LABEL_COLOR_ON = COMMON_THEME_COLORS.tabLabelOn;
const LABEL_COLOR_OFF = COMMON_THEME_COLORS.tabLabelOff;
const BACKGROUND_COLOR = COMMON_THEME_COLORS.white;

@ccclass('GiftTabButton')
export class GiftTabButton extends Component {
    @property({ type: Sprite, tooltip: 'Bg：底图（选中 / 未选切换）' })
    bg: Sprite = null!;

    @property({ type: Label, tooltip: 'Label：页签文案' })
    label: Label = null!;

    @property({ type: Button, tooltip: 'Button：本节点上的 cc.Button' })
    button: Button = null!;

    @property({ type: SpriteFrame, tooltip: '选中态底板（主页同款 city/nav_sel）' })
    selectedFrame: SpriteFrame = null!;

    private index = 0;

    private clickHandler: ((index: number) => void) | null = null;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    bind(index: number, clickHandler: (index: number) => void): void {
        this.index = index;
        this.clickHandler = clickHandler;
    }

    render(text: string, selected: boolean): void {
        if (text) this.label.string = text;
        this.bg.spriteFrame = selected ? this.selectedFrame : null;
        this.bg.color = BACKGROUND_COLOR;
        this.label.color = selected ? LABEL_COLOR_ON : LABEL_COLOR_OFF;
    }

    private emitClick(): void {
        this.clickHandler?.(this.index);
    }
}
