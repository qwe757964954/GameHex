import { _decorator, Button, color, Component, Label, Node, Sprite, SpriteFrame } from 'cc';
import { RedDot } from '../common/RedDot';
import { LEAGUE_NORTH_ART } from './LeagueArt';

const { ccclass, property } = _decorator;

export interface ILeagueNorthTabFrames {
    readonly normal: SpriteFrame | null;
    readonly selected: SpriteFrame | null;
}

export const LEAGUE_NORTH_TAB_ART_NAMES: readonly string[] = Object.freeze([
    LEAGUE_NORTH_ART.northTabNormal,
    LEAGUE_NORTH_ART.northTabSelected,
]);

@ccclass('LeagueNorthTab')
export class LeagueNorthTab extends Component {
    @property({ type: Sprite, tooltip: 'Bg：页签底图（两态靠换 spriteFrame）' })
    bg: Sprite = null;

    @property({ type: Label, tooltip: 'title：页签文案（联盟排名 / 盟内进度 / 联盟奖励 / 个人奖励）' })
    titleLabel: Label = null!;

    @property({ type: Node, tooltip: 'com_rd：页签红点（只有奖励页会点亮）' })
    redDot: Node = null!;

    onTabClick: (() => void) | null = null;

    private bgSprite: Sprite | null = null;

    private frames: ILeagueNorthTabFrames = { normal: null, selected: null };
    private selected = false;
    private dotOn = false;

    protected onLoad(): void {
        this.bgSprite = this.bg;
        const button = this.getComponent(Button);
        if (button) button.node.on(Button.EventType.CLICK, this.onClick, this);
        else console.warn('[LeagueNorthTab] 根节点缺少 cc.Button，点击不会生效');
        this.apply();
    }

    setFrames(frames: ILeagueNorthTabFrames): void {
        this.frames = frames;
        this.apply();
    }

    setSelected(selected: boolean): void {
        this.selected = selected === true;
        this.apply();
    }

    setRedDot(on: boolean): void {
        this.dotOn = on === true;
        this.apply();
    }

    setTitle(text: string): void {
        this.titleLabel.string = text;
    }

    get isSelected(): boolean {
        return this.selected;
    }

    private apply(): void {
        const frame = this.selected ? this.frames.selected : this.frames.normal;
        const sprite = this.bgSprite;
        if (frame && sprite) sprite.spriteFrame = frame;

        const rgb = this.selected ? LEAGUE_NORTH_ART.northTabTextSelected : LEAGUE_NORTH_ART.northTabTextNormal;
        this.titleLabel.color = color(rgb[0], rgb[1], rgb[2], 255);
        this.titleLabel.outlineColor = color(
            LEAGUE_NORTH_ART.northTabTextStroke[0],
            LEAGUE_NORTH_ART.northTabTextStroke[1],
            LEAGUE_NORTH_ART.northTabTextStroke[2],
            255,
        );

        const dot = this.redDot ? this.redDot.getComponent(RedDot) : null;
        if (dot) dot.setRedDot(this.dotOn ? 1 : 0);
        else this.redDot.active = this.dotOn;
    }

    private readonly onClick = (): void => {
        if (this.onTabClick) this.onTabClick();
    };
}
