import { _decorator, Button, Component, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('GiftSubTab')
export class GiftSubTab extends Component {
    @property({ type: Sprite, tooltip: 'Bg：底图（未选 / 选中两张切换）' })
    bg: Sprite = null!;

    @property({ type: Sprite, tooltip: 'TitleArt：标题图' })
    titleArt: Sprite = null!;

    @property({ type: Button, tooltip: 'Button：本节点上的 cc.Button' })
    button: Button = null!;

    private index = 0;

    private clickHandler: ((index: number) => void) | null = null;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.emitClick, this);
    }

    bind(index: number, clickHandler: (index: number) => void): void {
        this.index = index;
        this.clickHandler = clickHandler;
    }

    render(selected: boolean, frameOff: SpriteFrame | null, frameOn: SpriteFrame | null): void {
        const target = selected ? frameOn : frameOff;
        if (target) this.bg.spriteFrame = target;
    }

    renderTitle(frame: SpriteFrame | null): void {
        if (!frame) return;
        this.titleArt.spriteFrame = frame;
        this.titleArt.node.active = true;
    }

    private emitClick(): void {
        this.clickHandler?.(this.index);
    }
}
