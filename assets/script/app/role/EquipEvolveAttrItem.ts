import { _decorator, Component, Label, Node, UITransform } from 'cc';

const { ccclass, property } = _decorator;

const VALUE_GAP = 10;

const NEXT_ARROW_GAP = 12;

@ccclass('EquipEvolveAttrItem')
export class EquipEvolveAttrItem extends Component {
    @property({ type: Label, tooltip: '属性名标签' })
    nameLabel: Label = null!;

    @property({ type: Label, tooltip: '当前属性值标签' })
    curLabel: Label = null!;

    @property({ type: Label, tooltip: '下一级属性值标签（无下一级列时可空）' })
    nextLabel: Label | null = null;

    @property({ type: Node, tooltip: '提升箭头节点（无下一级列时可空）' })
    arrowNode: Node | null = null;

    private baseValueRight: number | null = null;

    private baseArrowX: number | null = null;
    private baseNextX: number | null = null;

    setData(name: string, cur: string | number, next?: string | number): void {
        this.node.active = true;
        this.nameLabel.string = name;
        this.curLabel.string = String(cur);

        let showNext = false;
        if (this.nextLabel) {
            if (next != null) {
                this.nextLabel.string = String(next);
                showNext = true;
            }
            this.nextLabel.node.active = showNext;
        }
        if (this.arrowNode) {
            this.arrowNode.active = showNext;
        }

        this.layoutRow(showNext);
    }

    private layoutRow(showNext: boolean): void {
        const nameNode = this.nameLabel.node;
        const curLabel = this.curLabel;
        const curNode = curLabel.node;
        const nameUI = nameNode.getComponent(UITransform);
        const curUI = curNode.getComponent(UITransform);

        if (this.baseValueRight === null) {
            this.baseValueRight = curNode.position.x + (1 - curUI.anchorX) * curUI.width;
        }
        if (this.arrowNode && this.baseArrowX === null) {
            this.baseArrowX = this.arrowNode.position.x;
        }
        if (this.nextLabel && this.baseNextX === null) {
            this.baseNextX = this.nextLabel.node.position.x;
        }

        if (curLabel.overflow !== Label.Overflow.NONE) {
            curLabel.overflow = Label.Overflow.NONE;
        }
        this.nameLabel.updateRenderData(true);
        curLabel.updateRenderData(true);

        const nameRight = nameUI.width > 0
            ? nameNode.position.x + (1 - nameUI.anchorX) * nameUI.width
            : 0;
        const valueWidth = curUI.width;
        const right = Math.max(this.baseValueRight, nameRight + VALUE_GAP + valueWidth);
        curNode.setPosition(right - (1 - curUI.anchorX) * valueWidth, curNode.position.y, curNode.position.z);

        if (!showNext || !this.arrowNode || this.baseArrowX === null) {
            return;
        }
        const arrowUI = this.arrowNode.getComponent(UITransform);
        const arrowLeft = this.baseArrowX - (arrowUI ? arrowUI.anchorX * arrowUI.width : 0);
        const shift = Math.max(0, right + NEXT_ARROW_GAP - arrowLeft);
        this.arrowNode.setPosition(this.baseArrowX + shift, this.arrowNode.position.y, this.arrowNode.position.z);
        if (this.nextLabel && this.baseNextX !== null) {
            const nextNode = this.nextLabel.node;
            nextNode.setPosition(this.baseNextX + shift, nextNode.position.y, nextNode.position.z);
        }
    }
}
