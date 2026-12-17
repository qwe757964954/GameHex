import { _decorator, Component, Label, sp, Sprite } from 'cc';

const { ccclass, property } = _decorator;

@ccclass('ZCSkillAnnounceView')
export class ZCSkillAnnounceView extends Component {
    @property({ type: sp.Skeleton })
    glowSpine: sp.Skeleton = null!;

    @property({ type: Sprite })
    headSprite: Sprite = null!;

    @property({ type: Label })
    nameLabel: Label = null!;
}
