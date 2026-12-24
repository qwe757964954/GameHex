import { _decorator, Component, Label, Sprite } from 'cc';
import type { IRankMatchLeaderboardRowState } from '../application/RankMatchEvents';
import { RANK_MATCH_THEME } from './RankMatchTheme';

const { ccclass, property } = _decorator;

@ccclass('RankMatchLeaderboardRow')
export class RankMatchLeaderboardRow extends Component {
    @property(Label) rankLabel: Label = null!;
    @property(Sprite) avatarSprite: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) pointLabel: Label = null!;

    render(state: IRankMatchLeaderboardRowState): void {
        this.rankLabel.string = String(state.rank);
        this.rankLabel.color = state.rank >= 1 && state.rank <= 3
            ? RANK_MATCH_THEME.rankTopText
            : RANK_MATCH_THEME.rankNormalText;
        this.nameLabel.string = state.name;
        this.pointLabel.string = state.pointText;
    }
}