import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';
import type { IRankMatchReportRowState } from '../application/RankMatchEvents';
import { RANK_MATCH_THEME } from './RankMatchTheme';

const { ccclass, property } = _decorator;

@ccclass('RankMatchReportRow')
export class RankMatchReportRow extends Component {
    @property(Sprite) avatarSprite: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) timeLabel: Label = null!;
    @property(Sprite) resultIconSprite: Sprite = null!;
    @property(Sprite) wreathSprite: Sprite = null!;
    @property(Label) resultLabel: Label = null!;
    @property(Label) deltaLabel: Label = null!;

    render(
        state: IRankMatchReportRowState,
        winIcon: SpriteFrame,
        loseIcon: SpriteFrame,
        winWreath: SpriteFrame,
        loseWreath: SpriteFrame,
    ): void {
        this.nameLabel.string = state.name;
        this.timeLabel.string = state.timeText;
        this.resultIconSprite.spriteFrame = state.isWin ? winIcon : loseIcon;
        this.wreathSprite.spriteFrame = state.isWin ? winWreath : loseWreath;
        this.resultLabel.string = state.resultText;
        this.resultLabel.color = state.isWin ? RANK_MATCH_THEME.winResultText : RANK_MATCH_THEME.loseResultText;
        this.deltaLabel.string = state.scoreDeltaText;
        this.deltaLabel.color = state.isWin ? RANK_MATCH_THEME.winDeltaText : RANK_MATCH_THEME.loseDeltaText;
    }
}
