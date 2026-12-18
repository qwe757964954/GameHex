import { _decorator, Label, Node, UITransform } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { FW } from '../../framework/FW';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { ShowRewardItem } from './ShowRewardItem';
import { SHOW_REWARD_TEXTS, showRewardSoundKey } from './ShowRewardTexts';
import {
    SR_ENTER_DURATION,
    SR_HINT_REVEAL_DELAY,
    SR_PANEL_ENTER_START_SCALE,
    SR_TITLE_ENTER_DELAY,
    SR_TITLE_ENTER_START_SCALE,
    showRewardEnterScale,
    staggerSecondsOf,
} from './ShowRewardTable';
import { parseCmdGoodsList, resolveCmdGoodsEntries, type ICmdGoodsLike, type IShowRewardEntry as IRewardEntry } from '../common/RewardEntries';

const { ccclass, property } = _decorator;

export interface IShowRewardParams {
    readonly goods?: readonly unknown[];
    readonly isGold?: boolean;
    readonly soundKey?: string;
}

@ccclass('ShowRewardPage')
export class ShowRewardPage extends PopupBase {
    static prefabPath = 'ui/ShowReward/ShowReward';

    @property({ type: Node, tooltip: 'PanelBg：弹窗底（720×374 柔边底图，入场纵向弹入）' })
    panelBg: Node = null!;

    @property({ type: Node, tooltip: 'TitleRibbon：标题红绶带（延迟 3 帧弹入）' })
    titleRibbon: Node = null!;

    @property({ type: VirtualScrollView, tooltip: 'RewardGrid：奖励网格（FGUI list，视口 720×286 = 两排半）' })
    grid: VirtualScrollView = null!;

    @property({ type: Label, tooltip: 'HintLabel：屏幕底部提示文案（FGUI n11）' })
    hintLabel: Label = null!;

    private entries: IRewardEntry[] = [];
    private isGold = false;

    private readonly playedAni = new Set<number>();
    private gridBaseY = 0;
    private panelEnterElapsed = 0;
    private panelEntering = false;
    private titleEnterElapsed = 0;
    private titleEntering = false;

    protected onInit(): void {
        this.grid.renderItemFn = (node: Node, dataIndex: number) => this.renderItem(node, dataIndex);
        this.gridBaseY = this.grid.node.position.y;
    }

    protected async onOpen(userData?: IShowRewardParams): Promise<void> {
        this.entries = [];
        this.playedAni.clear();
        this.isGold = !!userData?.isGold;
        this.prepareEnterAnimation();

        const goods = parseCmdGoodsList(userData?.goods);
        if (goods.length === 0) {
            this.close(PopupCloseReason.Manual);
            return;
        }

        let entries: IRewardEntry[];
        try {
            entries = await this.resolveEntries(goods);
        } catch (error) {
            if (!this.alive) return;
            console.warn('[ShowRewardPage] 奖励表读取失败', error);
            this.close(PopupCloseReason.Manual);
            return;
        }
        if (!this.alive) return;
        this.entries = entries;
    }

    protected onViewReady(userData?: IShowRewardParams): void {
        this.present(userData?.soundKey);
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.unscheduleAllCallbacks();
        this.panelEntering = false;
        this.panelEnterElapsed = 0;
        this.titleEntering = false;
        this.titleEnterElapsed = 0;
        this.grid.refreshList(0);
        this.entries = [];
        this.playedAni.clear();
        this.isGold = false;
    }

    private async resolveEntries(goods: readonly ICmdGoodsLike[]): Promise<IRewardEntry[]> {
        return resolveCmdGoodsEntries(goods, this.configs);
    }

    private present(soundKey?: string): void {
        this.hintLabel.string = SHOW_REWARD_TEXTS.hint;

        this.centerSingleRowInPanel();
        this.grid.scrollToTop();
        this.grid.refreshList(this.entries.length);

        this.playEnterAnimation();

        FW.playSound(soundKey ?? showRewardSoundKey(this.isGold));
    }

    private centerSingleRowInPanel(): void {
        const node = this.grid.node;
        const transform = node.getComponent(UITransform);
        if (!transform) return;
        const viewportHeight = transform.height;
        const singleRow = this.entries.length > 0 && this.entries.length <= this.grid.gridCount;
        const y = singleRow ? this.panelBg.position.y + viewportHeight / 2 : this.gridBaseY;
        node.setPosition(node.position.x, y, node.position.z);
    }

    private renderItem(node: Node, dataIndex: number): void {
        const item = node.getComponent(ShowRewardItem);
        const sameEntry = item.dataIndex === dataIndex;
        item.dataIndex = dataIndex;

        const entry = this.entries[dataIndex];
        if (!entry) {
            item.prepareAppear();
            return;
        }

        item.render({ resId: entry.resId, amount: entry.number, quality: entry.quality, iconPath: entry.iconPath });

        if (this.playedAni.has(dataIndex)) {
            if (!sameEntry) item.settle();
            return;
        }

        item.prepareAppear();
        this.scheduleOnce(() => {
            if (!this.alive) return;
            if (item.dataIndex !== dataIndex) return;
            if (this.playedAni.has(dataIndex)) return;
            this.playedAni.add(dataIndex);
            item.appear();
        }, staggerSecondsOf(dataIndex));
    }

    private prepareEnterAnimation(): void {
        this.panelEntering = false;
        this.panelEnterElapsed = 0;
        this.panelBg.setScale(1, SR_PANEL_ENTER_START_SCALE, 1);
        this.titleEntering = false;
        this.titleEnterElapsed = 0;
        this.titleRibbon.active = false;
        this.titleRibbon.setScale(1, SR_TITLE_ENTER_START_SCALE, 1);
        this.hintLabel.node.active = false;
    }

    private playEnterAnimation(): void {
        this.prepareEnterAnimation();
        this.panelEntering = true;
        this.panelEnterElapsed = 0;

        this.scheduleOnce(() => {
            if (!this.alive) return;
            this.titleRibbon.active = true;
            this.titleEntering = true;
            this.titleEnterElapsed = 0;
        }, SR_TITLE_ENTER_DELAY);

        const hint = this.hintLabel.node;
        hint.active = false;
        this.scheduleOnce(() => {
            if (this.alive) hint.active = true;
        }, SR_HINT_REVEAL_DELAY);
    }

    protected update(dt: number): void {
        const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
        if (this.panelEntering) {
            this.panelEnterElapsed += step;
            if (this.panelEnterElapsed >= SR_ENTER_DURATION) {
                this.panelEntering = false;
                this.panelBg.setScale(1, 1, 1);
            } else {
                const scale = showRewardEnterScale(this.panelEnterElapsed, SR_ENTER_DURATION, SR_PANEL_ENTER_START_SCALE);
                this.panelBg.setScale(1, scale, 1);
            }
        }
        if (this.titleEntering) {
            this.titleEnterElapsed += step;
            if (this.titleEnterElapsed >= SR_ENTER_DURATION) {
                this.titleEntering = false;
                this.titleRibbon.setScale(1, 1, 1);
            } else {
                const scale = showRewardEnterScale(this.titleEnterElapsed, SR_ENTER_DURATION, SR_TITLE_ENTER_START_SCALE);
                this.titleRibbon.setScale(1, scale, 1);
            }
        }
    }

    get rewardCount(): number {
        return this.entries.length;
    }

    get goldReward(): boolean {
        return this.isGold;
    }

    get playedAnimationCount(): number {
        return this.playedAni.size;
    }

    entryAt(index: number): IRewardEntry | null {
        return this.entries[index] ?? null;
    }

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}
