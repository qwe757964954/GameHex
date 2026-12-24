import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueRewardEvent, type ILeagueRewardIntent, type ILeagueRewardCompletion, LeagueRewardAction } from './LeagueRewardEvents';

import { _decorator, Button, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { RewardItemView } from '../common/RewardItemView';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { leagueTaskBoxArt, leagueTaskSlotFramePath } from './LeagueArt';
import { LeagueTaskBox } from './LeagueTaskBox';
import { LeagueTaskRow, LEAGUE_TASK_REWARD_COUNT_PREFIX } from './LeagueTaskRow';
import { settleLeagueWrite } from './LeagueWriteFlow';
import {
    leagueRepository,
    LeagueUnionTaskType,
    type ILeagueRepository,
    type ILeagueTaskSnapshot,
    type LeagueRequestResult,
} from './LeagueRepository';
import { requestMainJump } from '../main/MainJump';
import { playLeagueAd } from './LeagueAd';
import { LeagueTaskBoxState, type ILeagueTaskBoxView, type ILeagueTaskRowView } from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';

const { ccclass, property } = _decorator;

/** 顶部里程碑进度满宽（轨道 480 − 左右各 4 内边距）。 */
const TASK_PROGRESS_FULL_WIDTH = 472;

const TASK_BOX_REWARD_GAP = 105;

const TASK_BOX_SLOTS = 3;

@ccclass('LeagueTaskPage')
export class LeagueTaskPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueTask';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'TaskListView：任务列表（虚拟列表 + Mask）' })
    taskList: VirtualScrollView = null!;

    @property({ type: Sprite, tooltip: 'MilestonePanel/MilestoneTrack/MilestoneFill：顶部里程碑进度填充' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'MilestonePanel/Badge/CountLabel：已领奖任务数' })
    countLabel: Label = null!;

    @property({ type: Node, tooltip: 'AdNotice：看广告跳过次数的整行胶囊（广告未接入 ⇒ 整行隐藏）' })
    adNotice: Node = null!;

    @property({ type: Label, tooltip: 'AdNotice/AdLabel：看广告跳过次数文案' })
    adLabel: Label = null!;

    @property({ type: Node, tooltip: 'Box1：第 1 个宝箱（FGUI `box_3`，里程碑取自表）' })
    box1: Node = null;

    @property({ type: Node, tooltip: 'Box2：第 2 个宝箱（FGUI `box_5`）' })
    box2: Node = null;

    @property({ type: Node, tooltip: 'Box3：第 3 个宝箱（FGUI `box_8`）' })
    box3: Node = null;

    @property({ type: Node, tooltip: 'Reward：宝箱奖励浮框（默认隐藏）' })
    rewardNode: Node = null!;

    @property({ type: Node, tooltip: 'Reward/RewardItem：浮框里的公共 RewardItem.prefab 实例' })
    rewardItem: Node = null!;

    @property({ type: Node, tooltip: 'Reward/ClickClose：点任意处关掉浮框' })
    rewardClose: Node = null!;

    private rows: ILeagueTaskRowView[] = [];

    private boxFrames: ReadonlyMap<string, SpriteFrame | null> = new Map();

    private snapshot: ILeagueTaskSnapshot | null = null;

    private busy = false;

    private revision = 0;

    protected onInit(): void {
        EventMgr.instance.on(LeagueRewardEvent.Task.completed, this.onRewardCompleted, this);
        this.header.bindClose(() => this.onCloseClick());

        this.rewardClose.on(Button.EventType.CLICK, this.onRewardCloseClick, this);

        for (const node of this.boxNodes) {
            const box = node?.getComponent(LeagueTaskBox);
            if (box) box.onBoxClick = (view) => void this.onBoxClick(view);
        }

        this.taskList.renderItemFn = (node, index) => this.renderRow(node, index);
    }

    protected async onOpen(): Promise<void> {
        await this.reload();
    }

    protected onClose(): void {
        this.busy = false;
    }

    onDestroy(): void {
        EventMgr.instance.offTarget(this);
        super.onDestroy();
    }

    static get titleText(): string {
        return LEAGUE_TEXTS.task.title;
    }

    protected get repository(): ILeagueRepository {
        return leagueRepository;
    }

    private get boxNodes(): readonly (Node | null)[] {
        return [this.box1, this.box2, this.box3];
    }

    private async reload(): Promise<void> {
        const revision = ++this.revision;
        const snapshot = await this.repository.loadTask();
        if (!this.alive || revision !== this.revision) return;

        const rows = snapshot.rows.slice();
        const boxFrames = await this.loadBoxFrames();
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.rows = rows;
        this.boxFrames = boxFrames;
        this.present();
    }

    private async loadBoxFrames(): Promise<ReadonlyMap<string, SpriteFrame | null>> {
        const entries: [string, SpriteFrame | null][] = [];
        for (let tier = 0; tier < TASK_BOX_SLOTS; tier += 1) {
            for (const state of [LeagueTaskBoxState.CanReward, LeagueTaskBoxState.Rewarded] as const) {
                const art = leagueTaskBoxArt(state, tier);
                entries.push([art, await loadArt(art, LEAGUE_ART_ROOT)]);
            }
        }
        return new Map(entries);
    }

    private present(): void {
        const snapshot = this.snapshot;
        if (!snapshot) return;

        this.applyProgress(snapshot.progressValue, snapshot.progressMax);
        this.countLabel.string = String(snapshot.done);
        this.applyAdLabel(snapshot);
        this.renderBoxes(snapshot);
        this.hideReward();

        this.taskList.refreshList(this.rows);
        this.taskList.scrollToTop(false);
    }

    private renderRow(node: Node, index: number): void {
        const row = node.getComponent(LeagueTaskRow);
        const view = this.rows[index];
        if (!view) {
            row.hide();
            return;
        }
        node.active = true;
        const snapshot = this.snapshot;
        row.render(view, snapshot ? snapshot.showAd : false, (resId) => this.slotFramePathOf(resId));
        row.onGet = (current) => void this.claim(current);
        row.onGo = (current) => this.jump(current);
        row.onAdv = (current) => void this.watchAd(current);
    }

    /** 奖励格品质框：与商店共用 `alliance_shop_slot_frame_*`（1 浅紫蓝 / 3 蓝 / 4 紫 / 5 金）。 */
    private slotFramePathOf(resId: number): string | undefined {
        const snapshot = this.snapshot;
        const info = snapshot ? snapshot.items.get(resId) ?? snapshot.resources.get(resId) ?? null : null;
        return info ? leagueTaskSlotFramePath(info.quality) : undefined;
    }

    private applyProgress(value: number, max: number): void {
        const uit = this.progressFill.node.getComponent(UITransform);
        const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
        uit.setContentSize(Math.max(TASK_PROGRESS_FULL_WIDTH * ratio, 1), uit.contentSize.height);
    }

    private applyAdLabel(snapshot: ILeagueTaskSnapshot): void {
        const available = snapshot.adAvailable;
        this.adNotice.active = available;
        if (!available) return;
        this.adLabel.string = fillLeagueText(LEAGUE_TEXTS.task.adTextTemplate, snapshot.adRest, snapshot.adLimit);
    }

    private renderBoxes(snapshot: ILeagueTaskSnapshot): void {
        const nodes = this.boxNodes;
        for (let i = 0; i < TASK_BOX_SLOTS; i += 1) {
            const node = nodes[i];
            const box = node?.getComponent(LeagueTaskBox) ?? null;
            if (!node || !box) continue;
            const view = snapshot.boxes[i] ?? null;
            if (!view) {
                node.active = false;
                continue;
            }
            box.render(view, this.boxFrames.get(leagueTaskBoxArt(view.state, i)) ?? null);
        }
        if (snapshot.boxes.length > TASK_BOX_SLOTS) {
            console.warn(`[LeagueTask] taskUnionProgress 有 ${snapshot.boxes.length} 行，面板只显示前 ${TASK_BOX_SLOTS} 个`);
        }
    }

    private async claim(view: ILeagueTaskRowView): Promise<void> {
        if (!this.beginWrite()) return;
        EventMgr.instance.emit(LeagueRewardEvent.Task.intent, { action: { kind: LeagueRewardAction.Task, resId: view.resId } } satisfies ILeagueRewardIntent);
    }

    private jump(view: ILeagueTaskRowView): void {
        requestMainJump(this, { goto: view.goto });
    }

    private async watchAd(view: ILeagueTaskRowView): Promise<void> {
        if (!this.beginWrite()) return;
        try {
            const watched = await playLeagueAd();
            if (!this.alive) return;
            if (!watched) {
                FW.showTip(LEAGUE_TEXTS.tip.failed);
                return;
            }
            const result = await this.repository.requestTaskAdvert(view.resId, this);
            if (!this.alive) return;
            await this.afterWrite(result);
        } finally {
            this.busy = false;
        }
    }

    private async onBoxClick(view: ILeagueTaskBoxView): Promise<void> {
        if (view.state === LeagueTaskBoxState.CanReward) {
            if (!this.beginWrite()) return;
            EventMgr.instance.emit(LeagueRewardEvent.Task.intent, { action: { kind: LeagueRewardAction.Progress, subType: LeagueUnionTaskType.leagueTask } } satisfies ILeagueRewardIntent);
            return;
        }
        if (view.state === LeagueTaskBoxState.Locked) this.showReward(view);
    }

    private showReward(view: ILeagueTaskBoxView): void {
        const reward = view.rewards[0];
        if (!reward) {
            console.warn(`[LeagueTask] taskUnionProgress#${view.id} 没有奖励，浮框不弹`);
            return;
        }
        const box = this.boxNodes.find((node) => node?.getComponent(LeagueTaskBox)?.boxId === view.id);
        if (box) {
            const p = box.position;
            this.rewardNode.setPosition(new Vec3(p.x, p.y + TASK_BOX_REWARD_GAP, p.z));
        }
        const item = this.rewardItem ? this.rewardItem.getComponent(RewardItemView) : null;
        this.rewardItem.active = true;
        if (item) {
            const amount = Number.isFinite(reward.number) ? Math.trunc(reward.number) : 0;
            item.render({
                resId: reward.resId,
                amount,
                amountText: amount > 0 ? `${LEAGUE_TASK_REWARD_COUNT_PREFIX}${amount}` : '',
                framePath: this.slotFramePathOf(reward.resId),
            });
        }
        this.rewardNode.active = true;
    }

    private hideReward(): void {
        this.rewardNode.active = false;
    }

    private beginWrite(): boolean {
        if (this.busy) return false;
        this.busy = true;
        return true;
    }

    private readonly onRewardCompleted = async (event: ILeagueRewardCompletion): Promise<void> => {
        try {
            await this.afterWrite(event.status);
        } finally {
            this.busy = false;
        }
    };

    private async afterWrite(result: LeagueRequestResult): Promise<void> {
        await settleLeagueWrite(result, this.alive, () => this.reload());
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    private readonly onRewardCloseClick = (): void => {
        this.hideReward();
    };

    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }
}

