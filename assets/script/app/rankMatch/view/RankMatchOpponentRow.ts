import { _decorator, Button, Component, Label, Sprite } from 'cc';
import type { IRankMatchOpponentRowState } from '../application/RankMatchEvents';
import { RANK_MATCH_THEME } from './RankMatchTheme';

const { ccclass, property } = _decorator;

@ccclass('RankMatchOpponentRow')
export class RankMatchOpponentRow extends Component {
    @property(Sprite) avatarSprite: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) powerLabel: Label = null!;
    @property(Label) expectScoreLabel: Label = null!;
    @property(Button) challengeButton: Button = null!;
    @property(Sprite) challengeButtonBg: Sprite = null!;
    @property(Label) challengeLabel: Label = null!;

    render(state: IRankMatchOpponentRowState): void {
        this.nameLabel.string = state.name;
        this.powerLabel.string = state.powerText;
        this.expectScoreLabel.string = state.expectScoreText;
        this.challengeButton.interactable = state.canChallenge;
        this.challengeLabel.string = state.challengeButtonText;
        this.challengeButtonBg.color = state.canChallenge
            ? RANK_MATCH_THEME.buttonEnabledTint
            : RANK_MATCH_THEME.buttonDisabledTint;
    }
}