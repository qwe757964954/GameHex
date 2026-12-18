import { _decorator, Node, SpriteFrame, UITransform, Vec3, view } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { GoodsBox } from '../itemdetail/GoodsBox';
import { ItemInfoPage } from '../itemdetail/ItemInfoPage';
import { ACTIVITY_PREVIEW_LAYOUT, previewBubblePlacement, previewBubbleWidth, previewCellCount, previewCellX, type IPreviewAnchorBox } from './LayerActivityLayout';

const { ccclass, property } = _decorator;

const _tmpWorld = new Vec3();

export interface IRewardPreviewCell {
    readonly qualityFrame: SpriteFrame | null;
    readonly iconFrame: SpriteFrame | null;
    readonly numberText: string;
    readonly resId: number;
    readonly number: number;
}

export interface IRewardPreviewParams {
    readonly cells: readonly IRewardPreviewCell[];
    readonly anchor: IPreviewAnchorBox;
}

@ccclass('RewardPreviewPage')
export class RewardPreviewPage extends PopupBase {
    static prefabPath = 'ui/Activity/RewardPreview';

    @property({ type: Node, tooltip: 'Bubble：气泡底板（九宫格；锚点必须 (0.5,0.5)，运行时按格数改宽）' })
    bubble: Node = null!;

    @property({ type: Node, tooltip: 'Bubble/Cells：格子容器（子节点 Cell1..CellN，各挂 GoodsBox）' })
    cells: Node = null!;

    private static active: RewardPreviewPage | null = null;

    private currentCells: readonly IRewardPreviewCell[] = [];

    static showAt(params: IRewardPreviewParams): void {
        const current = RewardPreviewPage.active;
        if (current && current.isPopupOpen && current.node && current.node.isValid) {
            current.present(params);
            return;
        }
        void RewardPreviewPage.open({ userData: params });
    }

    static get current(): RewardPreviewPage | null {
        return RewardPreviewPage.active;
    }

    protected onInit(): void {
        this.contentNodes = [this.bubble];
        this.bindCells();
    }

    protected onOpen(userData?: IRewardPreviewParams): void {
        RewardPreviewPage.active = this;
        if (userData) this.present(userData);
    }

    protected onClose(): void {
        if (RewardPreviewPage.active === this) RewardPreviewPage.active = null;
        this.currentCells = [];
    }

    present(params: IRewardPreviewParams): void {
        this.currentCells = params.cells;
        const slots = this.cellNodes();
        const want = previewCellCount(params.cells.length);
        if (slots.length < want) {
            console.warn(
                `[Activity] RewardPreview 只摆了 ${slots.length} 个格子，`
                + `放不下 ${want} 条奖励，多出来的不会显示`,
            );
        }
        const shown = Math.min(want, slots.length);
        const width = previewBubbleWidth(shown);
        this.bubble.getComponent(UITransform).setContentSize(width, ACTIVITY_PREVIEW_LAYOUT.height);
        for (let index = 0; index < slots.length; index += 1) {
            const node = slots[index];
            const box = node.getComponent(GoodsBox);
            if (index >= shown) {
                box.render(null, null, '', false);
                node.active = false;
                continue;
            }
            const cell = params.cells[index] ?? null;
            const numberText = cell?.numberText ?? '';
            box?.render(
                cell?.qualityFrame ?? null,
                cell?.iconFrame ?? null,
                numberText,
                numberText.length > 0,
            );
            node.active = true;
            node.setPosition(previewCellX(index, shown), 0, 0);
        }
        this.applyPlacement(params.anchor, width);
    }

    private applyPlacement(anchor: IPreviewAnchorBox, bubbleWidth: number): void {
        const bubble = this.bubble;
        const visible = view.getVisibleSize();
        const placement = previewBubblePlacement(
            anchor,
            bubbleWidth,
            ACTIVITY_PREVIEW_LAYOUT.height,
            visible.width,
            visible.height,
        );
        const rootTransform = this.node.getComponent(UITransform);
        const local = rootTransform.convertToNodeSpaceAR(_tmpWorld.set(placement.x, placement.y, 0));
        bubble.setPosition(local.x, local.y, 0);
    }

    private cellNodes(): Node[] {
        const parent = this.cells;
        return parent.children.filter((node) => !!node && node.isValid && node.name.startsWith('Cell'));
    }

    private bindCells(): void {
        const slots = this.cellNodes();
        for (let index = 0; index < slots.length; index += 1) {
            const box = slots[index].getComponent(GoodsBox);
            box.onClick = () => this.onCellClick(index);
        }
    }

    private onCellClick(index: number): void {
        const cell = this.currentCells[index];
        if (!cell || !(cell.resId > 0)) return;
        void ItemInfoPage.open({
            userData: { resId: cell.resId, number: cell.number },
            allowMultiple: true,
        });
    }
}
