import { _decorator, Button, instantiate, Label, Layout, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { UIResources } from '../../framework/ui/UIResources';
import { RewardItemView } from '../common/RewardItemView';
import { requestMainJump } from '../main/MainJump';
import { ItemInfoRow } from './ItemInfoRow';
import { ITEM_DETAIL_TEXTS, formatText } from './ItemDetailTexts';
import { itemDetailRepository, type IItemDetailRepository, type IItemDetailSnapshot } from './ItemDetailRepository';
import type { IItemAccessRef } from './ItemDetailTable';
import {
    ITEM_INFO_REWARD_ITEM_SIZE,
    ITEM_INFO_REWARD_SLOT_SIZE,
} from './ItemInfoTable';

const { ccclass, property } = _decorator;

export interface IItemInfoOpenParams {
    readonly resId: number;
    readonly number?: number;
}

@ccclass('ItemInfoPage')
export class ItemInfoPage extends PopupBase {
    static prefabPath = 'ui/ItemInfo/ItemInfo';

    @property({ group: '头部', type: Label, tooltip: 'NameLabel：物品名（蓝色标题区左上，白字描边）' })
    nameLabel: Label = null!;

    @property({ group: '头部', type: Node, tooltip: 'Goods：物品格**宿主**（100×100；运行时把公共 RewardItem 实例挂到它下面）' })
    goodsHost: Node = null!;

    @property({ group: '头部', type: Label, tooltip: 'TypeLabel：类型行（类型名查不到时整行留空）' })
    typeLabel: Label = null!;

    @property({ group: '头部', type: Label, tooltip: 'QualityLabel：品质行（品质名来自 gameConfig.qualityname）' })
    qualityLabel: Label = null!;

    @property({ group: '正文', type: Label, tooltip: 'DescLabel：道具说明正文（多行，超长自动撑高）' })
    descLabel: Label = null!;

    @property({ group: '获取途径', type: Node, tooltip: 'RowsPlate：途径底板（九宫，高度随行数收放）' })
    rowsPlate: Node = null!;

    @property({ group: '获取途径', type: Node, tooltip: 'RowsRoot：行容器（子节点为 prefab 预建的 ItemInfoRow，最多 4 行）' })
    rowsRoot: Node = null!;

    private repo: IItemDetailRepository = itemDetailRepository;

    private resId = 0;
    private ownedNumber = 0;
    private revision = 0;
    private accessRefs: IItemAccessRef[] = [];
    private rewardView: RewardItemView | null = null;
    private rewardLoading: Promise<void> | null = null;

    private static readonly REWARD_ITEM_PATH = 'ui/common/RewardItem';

    protected onInit(): void {
        for (const row of this.rows) {
            row.node.on(Button.EventType.CLICK, this.onAccessButtonClick, this);
        }
        this.createRewardView();
    }

    private onAccessButtonClick(button?: Button): void {
        const node = button?.node;
        if (!node) return;
        const index = this.rows.findIndex(row => row.node === node);
        if (index >= 0) this.onAccessClick(index);
    }

    private createRewardView(): void {
        const host = this.goodsHost;
        this.rewardLoading = (async () => {
            try {
                const prefab = await UIResources.loadAsync(this.assets, ItemInfoPage.REWARD_ITEM_PATH);
                if (!prefab) {
                    console.error('[ItemInfo] 奖励格 prefab 加载失败');
                    return;
                }
                if (!host.isValid || !this.alive) return;
                const node = instantiate(prefab);
                node.parent = host;
                const scale = ITEM_INFO_REWARD_SLOT_SIZE / ITEM_INFO_REWARD_ITEM_SIZE;
                node.setScale(scale, scale, 1);
                node.setPosition(ITEM_INFO_REWARD_SLOT_SIZE / 2, -ITEM_INFO_REWARD_SLOT_SIZE / 2, 0);
                const button = node.getComponent(Button);
                if (button) button.interactable = false;
                this.rewardView = node.getComponent(RewardItemView);
                if (!this.rewardView) console.error('[ItemInfo] 公共奖励格缺少 RewardItemView 组件');
            } catch (error) {
                console.error('[ItemInfo] 创建奖励格失败', error);
            }
        })();
    }

    protected async onOpen(userData?: IItemInfoOpenParams): Promise<void> {
        this.resId = Number.isFinite(userData?.resId) ? userData.resId : 0;
        this.ownedNumber = Number.isFinite(userData?.number) ? userData.number : 0;
        this.accessRefs = [];
        await this.reload();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.accessRefs = [];
        for (const row of this.rows) row.hide();
    }

    setRepository(repository: IItemDetailRepository): void {
        this.repo = repository;
    }

    private get alive(): boolean {
        return this.isPopupOpen && this.isValid;
    }

    private get rows(): ItemInfoRow[] {
        const out: ItemInfoRow[] = [];
        for (const child of this.rowsRoot.children) {
            const row = child.getComponent(ItemInfoRow);
            if (row) out.push(row);
        }
        return out;
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repo.load(this.resId, this.ownedNumber);
        if (!this.alive || revision !== this.revision) return;
        this.present(snapshot);
    }

    private present(snapshot: IItemDetailSnapshot): void {
        this.presentTexts(snapshot);
        this.presentGoods(snapshot);
        this.presentAccess(snapshot);
    }

    private presentTexts(snapshot: IItemDetailSnapshot): void {
        const texts = ITEM_DETAIL_TEXTS;
        const row = snapshot.row;
        this.nameLabel.string = row && row.name ? row.name : texts.unknownName;
        this.typeLabel.string = snapshot.typeName ? formatText(texts.infoTypeLine, snapshot.typeName) : '';
        this.qualityLabel.string = snapshot.qualityName ? formatText(texts.infoQualityLine, snapshot.qualityName) : '';
        this.descLabel.string = row && row.desc ? row.desc : texts.noDesc;
    }

    private presentGoods(snapshot: IItemDetailSnapshot): void {
        const revision = this.revision;
        void (async () => {
            try {
                await (this.rewardLoading ?? Promise.resolve());
                if (!this.alive || revision !== this.revision) return;
                this.rewardView?.render({ resId: this.resId, amount: snapshot.number });
            } catch (error) {
                console.error('[ItemInfo] 展示奖励格失败', error);
            }
        })();
    }

    private presentAccess(snapshot: IItemDetailSnapshot): void {
        const texts = ITEM_DETAIL_TEXTS;
        const rows = this.rows;
        const refs: IItemAccessRef[] = snapshot.accessRefs.length > 0
            ? snapshot.accessRefs.slice(0, rows.length)
            : [{ resId: 0, text: texts.noAccess }];
        if (snapshot.accessRefs.length > rows.length) {
            console.warn(`[ItemInfo] ${this.resId} 的获取途径 ${snapshot.accessRefs.length} 条，超过预建行数 ${rows.length}，多余的没显示`);
        }
        this.accessRefs = refs;

        for (let index = 0; index < rows.length; index += 1) {
            const ref = refs[index];
            if (!ref) {
                rows[index].hide();
                continue;
            }
            rows[index].node.active = true;
            rows[index].render(ref.text, ref.resId > 0);
        }
        this.applyRowsHeight();
    }

    private applyRowsHeight(): void {
        const layout = this.rowsRoot.getComponent(Layout);
        const rows = this.rowsRoot.getComponent(UITransform);
        const plate = this.rowsPlate.getComponent(UITransform);
        if (!layout || !rows || !plate) {
            console.error('[ItemInfo] 获取途径区域缺少 Layout 或 UITransform 组件');
            return;
        }
        layout.updateLayout(true);
        plate.setContentSize(plate.width, rows.height);
    }

    private onAccessClick(index: number): void {
        const ref = this.accessRefs[index];
        if (!ref || ref.resId <= 0) return;
        requestMainJump(this, { goto: ref.resId });
    }
}
