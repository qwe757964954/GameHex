import { _decorator, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

export interface IEnemyCardData {
    readonly icon: SpriteFrame | null;
    readonly name: string;
}

@ccclass('EnemyCardView')
export class EnemyCardView extends Component {
    @property({ type: Sprite, tooltip: 'Icon：敌军头像' })
    icon: Sprite = null!;

    @property({ type: Label, tooltip: 'EnemyName：敌军名字' })
    nameLabel: Label = null!;

    @property({ type: Sprite, tooltip: 'SelectedFrame：选中框（黄色括号）' })
    selectedFrame: Sprite = null!;

    render(data: IEnemyCardData): void {
        this.icon.spriteFrame = data.icon;
        this.icon.node.active = data.icon !== null;
        this.nameLabel.string = data.name;
    }

    setSelected(selected: boolean): void {
        this.selectedFrame.node.active = selected;
    }
}
