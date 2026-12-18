import { _decorator, Button, Component, Label, Node, Sprite, UITransform } from 'cc';
import { LEAGUE_THEME_COLORS } from './LeagueTheme';
import type { ILeagueRewardArt } from './LeagueRewardArt';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import type { ILeagueNorthRewardRowView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { LeagueTaskState } from './LeagueTable';

const { ccclass, property } = _decorator;

const NORTH_ROW_PROGRESS_FULL_WIDTH = 156;

@ccclass('LeagueNorthRewardRow')
export class LeagueNorthRewardRow extends Component {
    @property({ type: Label, tooltip: 'labName：任务标题（`{count}` 已替换）' })
    nameLabel: Label = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'com_goods：奖励格' })
    rewardSlot: LeagueRewardSlot = null!;

    @property({ type: Node, tooltip: 'comp_progress：进度条（未完成 / 已完成两页显示）' })
    progressNode: Node = null!;

    @property({ type: Sprite, tooltip: 'comp_progress/bar：填充（按 value/max 改宽度）' })
    progressFill: Sprite = null!;

    @property({ type: Label, tooltip: 'comp_progress/lab_title：进度文案（`now/max`）' })
    progressLabel: Label = null!;

    @property({ type: Node, tooltip: 'n7：整幅「已领取」印章（只在「已领取」页显示）' })
    doneTag: Node = null!;

    @property({ type: Node, tooltip: '按钮：领取按钮（未完成 / 已完成两页显示）' })
    claimButton: Node = null!;

    @property({ type: Label, tooltip: '按钮/title：按钮文案（未完成 / 领取）' })
    claimLabel: Label = null!;

    onClaim: ((view: ILeagueNorthRewardRowView) => void) | null = null;

    private current: ILeagueNorthRewardRowView | null = null;

    protected onLoad(): void {
        const button = this.claimButton.getComponent(Button);
        button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    protected onDestroy(): void {
        this.current = null;
        this.onClaim = null;
    }

    render(view: ILeagueNorthRewardRowView | null, art: ILeagueRewardArt | null): void {
        this.current = view;
        if (!view) {
            this.node.active = false;
            return;
        }
        this.node.active = true;

        this.nameLabel.string = view.nameText;

        const reward = view.reward;
        if (!reward) {
            this.rewardSlot.node.active = false;
        } else {
            const frames = art ? art.framesOf(reward.resId) : { frame: null, icon: null };
            this.rewardSlot.node.active = true;
            this.rewardSlot.render(frames.frame, frames.icon, reward.number, true);
        }

        const rewarded = view.state === LeagueTaskState.Rewarded;
        const claimable = view.state === LeagueTaskState.CanReward;

        this.progressNode.active = !rewarded;
        this.applyProgress(view.progress);
        this.progressLabel.string = view.progressText;

        this.doneTag.active = rewarded;

        this.claimButton.active = !rewarded;
        const sprite = this.claimButton.getComponent(Sprite);
        sprite.color = claimable ? LEAGUE_THEME_COLORS.normal : LEAGUE_THEME_COLORS.gray;
        this.claimLabel.string = claimable ? LEAGUE_TEXTS.north.rewardBtnClaim : LEAGUE_TEXTS.north.rewardBtnUndone;
    }

    get view(): ILeagueNorthRewardRowView | null {
        return this.current;
    }

    private applyProgress(percent: number): void {
        const uit = this.progressFill.node.getComponent(UITransform);
        const ratio = Number.isFinite(percent) ? Math.max(0, Math.min(1, percent / 100)) : 0;
        uit.setContentSize(Math.max(NORTH_ROW_PROGRESS_FULL_WIDTH * ratio, 1), uit.contentSize.height);
    }

    private readonly onClick = (): void => {
        const view = this.current;
        if (!view) return;
        if (view.state !== LeagueTaskState.CanReward) return;
        if (this.onClaim) this.onClaim(view);
    };
}
