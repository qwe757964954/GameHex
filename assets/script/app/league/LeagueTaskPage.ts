import { EventMgr } from '../../framework/event/EventMgr';
import { LeagueRewardEvent, type ILeagueRewardIntent, type ILeagueRewardCompletion, LeagueRewardAction } from './LeagueRewardEvents';

import { _decorator, Button, Label, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { FW } from '../../framework/FW';
import { PopupBase } from '../../framework/ui/PopupBase';
import { VirtualScrollView } from '../../vscrollview/VScrollView';
import { loadArt } from '../card/CardLineupIcons';
import { LEAGUE_ART_ROOT } from '../ArtPaths';
import { leagueTaskBoxArt } from './LeagueArt';
import { LeagueTaskBox } from './LeagueTaskBox';
import { LeagueTaskRow } from './LeagueTaskRow';
import { settleLeagueWrite } from './LeagueWriteFlow';
import {
    leagueRepository,
    LeagueUnionTaskType,
    type ILeagueRepository,
    type ILeagueTaskSnapshot,
    type LeagueRequestResult,
} from './LeagueRepository';
import { loadLeagueRewardArt, type ILeagueRewardArt } from './LeagueRewardArt';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import { requestMainJump } from '../main/MainJump';
import { playLeagueAd } from './LeagueAd';
import { LeagueTaskBoxState, type ILeagueTaskBoxView, type ILeagueTaskRowView } from './LeagueTable';
import { LEAGUE_TEXTS, fillLeagueText } from './LeagueTexts';

const { ccclass, property } = _decorator;

const TASK_PROGRESS_FULL_WIDTH = 441;

const TASK_BOX_REWARD_GAP = 105;

const TASK_BOX_SLOTS = 3;

@ccclass('LeagueTaskPage')
export class LeagueTaskPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueTask';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: VirtualScrollView, tooltip: 'TaskListView：任务列表（虚拟列表 + Mask）' })
    taskList: VirtualScrollView = null!;

    @property({ type: Sprite, tooltip: 'TaskProgress/ProgressFill：顶部进度填充' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'TaskProgress/ProgressLabel：顶部进度文案（老端恒置空）' })
    progressLabel: Label = null!;

    @property({ type: Label, tooltip: 'lab_count：已领奖任务数' })
    countLabel: Label = null!;

    @property({ type: Label, tooltip: 'lab_jump：看广告跳过次数（广告未接入 ⇒ 整行隐藏）' })
    adLabel: Label = null!;

    @property({ type: Node, tooltip: 'Box1：第 1 个宝箱（FGUI `box_3`，里程碑取自表）' })
    box1: Node = null;

    @property({ type: Node, tooltip: 'Box2：第 2 个宝箱（FGUI `box_5`）' })
    box2: Node = null;

    @property({ type: Node, tooltip: 'Box3：第 3 个宝箱（FGUI `box_8`）' })
    box3: Node = null;

    @property({ type: Node, tooltip: 'reward：宝箱奖励浮框（默认隐藏）' })
    rewardNode: Node = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'reward/com_goods：浮框里的奖励格' })
    rewardSlot: LeagueRewardSlot = null!;

    @property({ type: Node, tooltip: 'reward/clickNode：点任意处关掉浮框' })
    rewardClose: Node = null!;

    private rows: ILeagueTaskRowView[] = [];

    private art: ILeagueRewardArt | null = null;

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
        const art = await this.loadArtFrames(snapshot);
        if (!this.alive || revision !== this.revision) return;

        const boxFrames = await this.loadBoxFrames();
        if (!this.alive || revision !== this.revision) return;

        this.snapshot = snapshot;
        this.rows = rows;
        this.art = art;
        this.boxFrames = boxFrames;
        this.present();
    }

    private async loadArtFrames(snapshot: ILeagueTaskSnapshot): Promise<ILeagueRewardArt> {
        const resIds = new Set<number>();
        for (const row of snapshot.rows) {
            for (const reward of row.rewards) if (reward) resIds.add(reward.resId);
        }
        for (const box of snapshot.boxes) {
            const reward = box.rewards[0];
            if (reward) resIds.add(reward.resId);
        }
        return loadLeagueRewardArt(resIds, snapshot.items, snapshot.resources);
    }

    private async loadBoxFrames(): Promise<ReadonlyMap<string, SpriteFrame | null>> {
        const states = [LeagueTaskBoxState.Locked, LeagueTaskBoxState.CanReward, LeagueTaskBoxState.Rewarded] as const;
        const entries = await Promise.all(states.map(async (state) => {
            const art = leagueTaskBoxArt(state);
            return [state, await loadArt(art, LEAGUE_ART_ROOT)] as const;
        }));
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
        row.render(view, this.art, snapshot ? snapshot.showAd : false);
        row.onGet = (current) => void this.claim(current);
        row.onGo = (current) => this.jump(current);
        row.onAdv = (current) => void this.watchAd(current);
    }

    private applyProgress(value: number, max: number): void {
        this.progressLabel.string = '';
        const uit = this.progressFill.node.getComponent(UITransform);
        const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
        uit.setContentSize(Math.max(TASK_PROGRESS_FULL_WIDTH * ratio, 1), uit.contentSize.height);
    }

    private applyAdLabel(snapshot: ILeagueTaskSnapshot): void {
        const available = snapshot.adAvailable;
        this.adLabel.node.active = available;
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
            box.render(view, this.boxFrames.get(view.state) ?? null);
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
        const frames = this.art ? this.art.framesOf(reward.resId) : { frame: null, icon: null };
        this.rewardSlot.node.active = true;
        this.rewardSlot.render(frames.frame, frames.icon, reward.number, true);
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

