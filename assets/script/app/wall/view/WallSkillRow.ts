import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';
import { EventMgr } from '../../../framework/event/EventMgr';
import { WallEvent, WallIntent, type WallIntentEvent } from '../WallEvents';
import type { WallViewState } from '../model/WallModel';
import { formatWallCost, formatWallSkillProgress } from './WallPresentation';
import { WALL_COST_OK, WALL_COST_SHORT, WALL_SKILL_DETAIL, WALL_SKILL_LOCKED } from './WallTheme';

const { ccclass, property } = _decorator;

type WallSkill = WallViewState['skillRows'][number];

/** 城墙技能行（Skill1~4）：行底图、名称、描述、动作按钮和消耗由本组件统一渲染。 */
@ccclass('WallSkillRow')
export class WallSkillRow extends Component {
    @property(Button) button: Button = null!;
    @property(Sprite) art: Sprite = null!;
    @property(Label) title: Label = null!;
    @property(Label) detail: Label = null!;
    @property(Sprite) actionSprite: Sprite = null!;
    @property(Label) actionLabel: Label = null!;
    @property(Sprite) costIcon: Sprite = null!;

    private id = 0;

    protected onLoad(): void {
        this.button.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    render(
        skill: WallSkill,
        pending: boolean,
        rowFrame: SpriteFrame | null,
        actionFrame: SpriteFrame | null,
        costFrame: SpriteFrame | null,
    ): void {
        this.id = skill.id;
        this.art.spriteFrame = rowFrame;
        this.title.string = skill.name;
        this.detail.string = formatWallSkillProgress(skill);
        this.detail.color = skill.unlocked ? WALL_SKILL_DETAIL : WALL_SKILL_LOCKED;
        this.button.interactable = skill.action.enabled && !pending;
        this.actionSprite.spriteFrame = actionFrame;
        this.actionLabel.string = [skill.action.text, formatWallCost(skill.action, false)].filter(Boolean).join('\n');
        this.actionLabel.color = skill.action.affordable ? WALL_COST_OK : WALL_COST_SHORT;
        this.costIcon.spriteFrame = costFrame;
    }

    private onClick(): void {
        const intent: WallIntentEvent = { kind: WallIntent.Skill, id: this.id };
        EventMgr.instance.emit(WallEvent.Intent, intent);
    }
}
