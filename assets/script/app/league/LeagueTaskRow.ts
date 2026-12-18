import {_decorator, Button, Component, Label, Node, Sprite, UITransform} from 'cc';
import { RedDot } from '../common/RedDot';
import type { ILeagueRewardArt } from './LeagueRewardArt';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import type { ILeagueReward, ILeagueTaskRowView } from './LeagueTable';
import { leagueAdPlaybackAvailable } from './LeagueAd';
import { LeagueTaskState } from './LeagueTable';

const { ccclass, property } = _decorator;

export const LEAGUE_TASK_ROW_PROGRESS_FULL_WIDTH = 156;

@ccclass('LeagueTaskRow')
export class LeagueTaskRow extends Component {
    @property({ type: Label, tooltip: 'title：任务名（24px 居中）' })
    titleLabel: Label = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'com_goods：奖励 1（缺位整格隐藏）' })
    rewardSlot: LeagueRewardSlot = null;

    @property({ type: LeagueRewardSlot, tooltip: 'com_goods1：奖励 2（缺位整格隐藏）' })
    rewardSlot1: LeagueRewardSlot = null;

    @property({ type: Node, tooltip: 'comp_progress：整条进度（「已领取」页整块不显示）' })
    progressNode: Node = null!;

    @property({ type: Sprite, tooltip: 'comp_progress/bar：填充（按 value/max 改宽度）' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'comp_progress/lab_title：百分比文案（18/20px）' })
    progressLabel: Label = null!;

    @property({ type: Node, tooltip: 'btn_get：领取按钮（仅「可领取」页）' })
    getButton: Node = null!;

    @property({ type: Node, tooltip: 'btn_get/组件_红点：可领取红点（与按钮可见性同源）' })
    getRedDot: Node = null!;

    @property({ type: Node, tooltip: 'btn_go：前往按钮（仅「未完成」页）' })
    goButton: Node = null!;

    @property({ type: Node, tooltip: 'btn_adv：看广告按钮（仅「未完成」+ 有广告次数 + 广告能力可用）' })
    advButton: Node = null!;

    @property({ type: Node, tooltip: 'n35：整幅「已领取」标（仅「已领取」页）' })
    doneTag: Node = null!;

    onGet: ((view: ILeagueTaskRowView) => void) | null = null;
    onGo: ((view: ILeagueTaskRowView) => void) | null = null;
    onAdv: ((view: ILeagueTaskRowView) => void) | null = null;

    private current: ILeagueTaskRowView | null = null;
    private bound = false;

    protected onLoad(): void {
        this.bind();
    }

    protected onDestroy(): void {
        this.unbind(this.getButton, this.onGetClick);
        this.unbind(this.goButton, this.onGoClick);
        this.unbind(this.advButton, this.onAdvClick);
    }

    get taskResId(): number {
        return this.current?.resId ?? 0;
    }

    render(view: ILeagueTaskRowView | null, art: ILeagueRewardArt | null, showAd: boolean): void {
        this.current = view;

        if (!view) {
            this.hide();
            return;
        }

        this.titleLabel.string = view.title;

        const canReward = view.state === LeagueTaskState.CanReward;
        const undone = view.state === LeagueTaskState.Undone;
        const rewarded = view.state === LeagueTaskState.Rewarded;

        this.renderReward(this.rewardSlot, view.rewards[0] ?? null, art);
        this.renderReward(this.rewardSlot1, view.rewards[1] ?? null, art);

        this.applyProgress(view.value, view.maxValue, view.percentText);

        this.getButton.active = canReward;
        this.goButton.active = undone;
        this.advButton.active = undone && showAd && leagueAdPlaybackAvailable;
        this.doneTag.active = rewarded;
        this.progressNode.active = !rewarded;

        const dot = this.getRedDot ? this.getRedDot.getComponent(RedDot) : null;
        if (dot) dot.setRedDot(canReward ? 1 : 0);
        else this.getRedDot.active = canReward;
    }

    hide(): void {
        this.current = null;
        this.node.active = false;
    }

    private renderReward(slot: LeagueRewardSlot, reward: ILeagueReward | null, art: ILeagueRewardArt | null): void {
        if (!slot) return;
        if (!reward) {
            slot.hide();
            return;
        }
        slot.node.active = true;
        const frames = art ? art.framesOf(reward.resId) : { frame: null, icon: null };
        slot.render(frames.frame, frames.icon, reward.number, true);
    }

    private applyProgress(value: number, maxValue: number, percentText: string): void {
        this.progressLabel.string = percentText;
        const uit = this.progressFill.node.getComponent(UITransform);
        const ratio = maxValue > 0 ? Math.max(0, Math.min(1, value / maxValue)) : 0;
        uit.setContentSize(Math.max(LEAGUE_TASK_ROW_PROGRESS_FULL_WIDTH * ratio, 1), uit.contentSize.height);
    }

    private bind(): void {
        if (this.bound) return;
        this.bound = true;
        this.wire(this.getButton, this.onGetClick, 'BtnGet');
        this.wire(this.goButton, this.onGoClick, 'BtnGo');
        this.wire(this.advButton, this.onAdvClick, 'BtnAdv');
    }

    private wire(node: Node | null, handler: () => void, label: string): void {
        if (!node) {
            console.warn(`[LeagueTaskRow] ${label} 缺失，点击不会生效`);
            return;
        }
        const button = node.getComponent(Button);
        if (!button) {
            console.warn(`[LeagueTaskRow] ${label} 缺少 cc.Button，点击不会生效`);
            return;
        }
        button.node.on(Button.EventType.CLICK, handler, this);
    }

    private unbind(node: Node | null, handler: () => void): void {
        if (!node || !node.isValid) return;
        const button = node.getComponent(Button);
        if (button) button.node.off(Button.EventType.CLICK, handler, this);
    }

    private readonly onGetClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onGet) this.onGet(view);
    };

    private readonly onGoClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onGo) this.onGo(view);
    };

    private readonly onAdvClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (this.onAdv) this.onAdv(view);
    };
}
