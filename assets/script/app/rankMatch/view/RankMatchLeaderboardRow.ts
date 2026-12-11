import { _decorator, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import type { IRankMatchLeaderboardRowState } from '../application/RankMatchEvents';

const { ccclass, property } = _decorator;

@ccclass('RankMatchLeaderboardRow')
export class RankMatchLeaderboardRow extends Component {
    @property(Sprite) rankMedalSprite: Sprite = null!;
    @property(Node) rankWoodNode: Node = null!;
    @property(Label) rankNumberLabel: Label = null!;
    @property(Sprite) avatarSprite: Sprite = null!;
    @property(Label) nameLabel: Label = null!;
    @property(Label) pointLabel: Label = null!;

    render(
        state: IRankMatchLeaderboardRowState,
        topMedals: readonly SpriteFrame[],
    ): void {
        const isTopThree = state.rank >= 1 && state.rank <= 3 && topMedals.length >= 3;
        this.rankMedalSprite.node.active = isTopThree;
        this.rankWoodNode.active = !isTopThree;
        if (isTopThree) {
            this.rankMedalSprite.spriteFrame = topMedals[state.rank - 1];
        } else {
            this.rankNumberLabel.string = String(state.rank);
        }
        this.nameLabel.string = state.name;
        this.pointLabel.string = state.pointText;
    }
}
