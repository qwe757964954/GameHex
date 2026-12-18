import {_decorator, Component, Label, Node, Sprite} from 'cc';
import { LeagueNorthRankTab, type ILeagueNorthRankRowView } from './LeagueTable';
import { LEAGUE_TEXTS } from './LeagueTexts';
import { LeagueRewardSlot } from './LeagueRewardSlot';
import type { ILeagueRewardArt } from './LeagueRewardArt';

const { ccclass, property } = _decorator;

export { LeagueNorthRankTab as LeagueNorthRankRowMode };

@ccclass('LeagueNorthRankRow')
export class LeagueNorthRankRow extends Component {

    @property({ type: Sprite, tooltip: 'RowBg：行底框（`显示背景` 控制器第 1 页时藏掉）' })
    rowBg: Sprite = null!;

    @property({ type: Label, tooltip: 'Rank/lab：名次数字（未上榜时整块换成 Unranked）' })
    rankLabel: Label = null!;

    @property({ type: Node, tooltip: 'Rank/Unranked：「未上榜」那块（名次 = -1 时显示）' })
    unranked: Node = null!;

    @property({ type: Node, tooltip: 'RankFields：联盟名 / 伤害 / 人数 / 奖励（第 0 页）' })
    rankFields: Node = null!;

    @property({ type: Label, tooltip: 'leagueName：联盟名' })
    leagueName: Label = null!;

    @property({ type: Label, tooltip: 'leaguePower：联盟伤害（`formatNumberToZH`）' })
    leaguePower: Label = null!;

    @property({ type: Label, tooltip: 'lab_role：人数（`count/maxCount`）' })
    roleCount: Label = null!;

    @property({ type: LeagueRewardSlot, tooltip: 'com_goods：奖励格 1' })
    rewardSlot: LeagueRewardSlot = null;

    @property({ type: LeagueRewardSlot, tooltip: 'com_goods1：奖励格 2' })
    rewardSlot1: LeagueRewardSlot = null;

    @property({ type: Node, tooltip: 'ProgressFields：头像 / 玩家名 / 伤害 / 战斗力（第 1 页）' })
    progressFields: Node = null!;

    @property({ type: Sprite, tooltip: 'com_head/Icon：头像内层（本端解析不出玩家头像 ⇒ 隐藏）' })
    headIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'userName：玩家名' })
    userName: Label = null!;

    @property({ type: Label, tooltip: 'userPower：伤害（`numAbbr` 缩写）' })
    userPower: Label = null!;

    @property({ type: Label, tooltip: '文本_战斗力：战斗力/伤害那一格（同 `numAbbr`）' })
    powerText: Label = null!;

    private current: ILeagueNorthRankRowView | null = null;

    render(
        view: ILeagueNorthRankRowView | null,
        tab: LeagueNorthRankTab,
        art: ILeagueRewardArt | null,
        showBackground: boolean,
    ): void {
        this.current = view;
        if (!view) {
            this.node.active = false;
            return;
        }
        this.node.active = true;

        this.rowBg.node.active = showBackground;

        const ranked = view.rank > 0;
        this.rankLabel.node.active = ranked;
        this.rankLabel.string = ranked ? String(view.rank) : '';
        this.unranked.active = !ranked;
        const label = this.unranked.getComponent(Label);
        if (!label.string) label.string = LEAGUE_TEXTS.north.rankUnranked;

        const rankMode = tab === LeagueNorthRankTab.Rank;
        this.rankFields.active = rankMode;
        this.progressFields.active = !rankMode;

        if (rankMode) this.renderRank(view, art);
        else this.renderProgress(view);
    }

    private renderRank(view: ILeagueNorthRankRowView, art: ILeagueRewardArt | null): void {
        this.leagueName.string = view.leagueName;
        this.leaguePower.string = view.powerText;
        this.roleCount.string = view.roleCountText;

        const slots: readonly (LeagueRewardSlot | null)[] = [this.rewardSlot, this.rewardSlot1];
        for (let i = 0; i < slots.length; i += 1) {
            const slot = slots[i];
            if (!slot) continue;
            const reward = view.rewards[i];
            if (!reward) {
                slot.node.active = false;
                continue;
            }
            const frames = art ? art.framesOf(reward.resId) : { frame: null, icon: null };
            slot.node.active = true;
            slot.render(frames.frame, frames.icon, reward.number, true);
        }
    }

    private renderProgress(view: ILeagueNorthRankRowView): void {
        this.userName.string = view.userName;
        this.userPower.string = view.powerAbbrText;
        this.powerText.string = view.powerAbbrText;

        this.headIcon.node.active = false;
    }

    get view(): ILeagueNorthRankRowView | null {
        return this.current;
    }
}
