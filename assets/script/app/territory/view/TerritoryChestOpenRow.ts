import { _decorator, Component, Layout, type Node } from 'cc';

const { ccclass, property } = _decorator;

/** 宝箱开箱页单行容器组件：封装行节点激活、加卡、横向重排与销毁，避免页面直接操控内部 Layout。 */
@ccclass('TerritoryChestOpenRow')
export class TerritoryChestOpenRow extends Component {
    @property({ type: Layout, tooltip: '行内卡片横向排布 Layout' })
    layout: Layout = null!;

    mount(parent: Node): void {
        this.node.active = true;
        parent.addChild(this.node);
    }

    addCard(cardNode: Node): void {
        cardNode.active = true;
        this.node.addChild(cardNode);
    }

    updateLayout(): void {
        this.layout.updateLayout();
    }

    dispose(): void {
        this.node.removeFromParent();
        this.node.destroy();
    }
}
