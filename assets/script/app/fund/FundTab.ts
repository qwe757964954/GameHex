import { _decorator, Button, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { FundEvent } from './FundEvents';
import type { IFundTab } from './FundModel';

const { ccclass, property } = _decorator;

@ccclass('FundTab')
export class FundTab extends Component {
    @property(Button) button: Button = null!;
    @property(Label) title: Label = null!;
    @property(Node) highlight: Node = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(SpriteFrame) levelOn: SpriteFrame = null!;
    @property(SpriteFrame) levelOff: SpriteFrame = null!;
    @property(SpriteFrame) chapterOn: SpriteFrame = null!;
    @property(SpriteFrame) chapterOff: SpriteFrame = null!;

    /** 红点是 `ui/common/RedDot.prefab` 的嵌套实例 ⇒ 只能绑实例根节点，组件运行时取。 */
    @property({ type: Node, tooltip: 'RedDot：红点实例根节点（ui/common/RedDot.prefab）' })
    redDot: Node = null!;

    private stage = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.select, this);
    }

    render(tab: IFundTab, selected: boolean, dot: boolean): void {
        this.stage = tab.stage;
        this.title.string = tab.title;
        this.highlight.active = selected;
        this.icon.spriteFrame = this.stage
            ? (selected ? this.chapterOn : this.chapterOff)
            : (selected ? this.levelOn : this.levelOff);
        // 统一走共用组件：`RedDot.onLoad` 会把 Icon/Spine/Title 压成 inactive，直接翻根节点会「根开着、子里全灭」。
        this.redDot.getComponent(RedDot).setRedDot(dot);
    }

    private select(): void {
        EventMgr.instance.emit(FundEvent.Select, this.stage);
    }
}
