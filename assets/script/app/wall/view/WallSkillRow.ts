import { _decorator, Button, Component, Label, Node, Sprite } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';
import { formatWallSkillNodeTag } from './WallPresentation';
import { WALL_THEME } from './WallTheme';

const { ccclass, property } = _decorator;

type WallSkill = WallViewState['skillRows'][number];

/** 城墙横向技能节点（Skill1~4）：点击选中并在下方详情框展示/升级。 */
@ccclass('WallSkillRow')
export class WallSkillRow extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) icon: Sprite = null!;
    @property(Label) levelTag: Label = null!;
    @property(Node) selected: Node = null!;
    @property(Node) lockOverlay: Node = null!;
    @property(Node) redDot: Node = null!;

    private id = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(skill: WallSkill, pending: boolean): void {
        this.id = skill.id;
        this.button.interactable = !pending;
        this.icon.color = skill.unlocked || skill.selected ? WALL_THEME.skillIconUnlocked : WALL_THEME.skillIconLocked;
        this.levelTag.string = formatWallSkillNodeTag(skill);
        this.selected.active = skill.selected;
        this.lockOverlay.active = !skill.unlocked && !skill.selected;
        this.redDot.active = skill.canUpgrade && !pending;
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: WallIntent.SelectSkill, id: this.id };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
