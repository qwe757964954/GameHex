import { _decorator, Button, CCInteger, Component, Label, Node } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { RedDot } from '../common/RedDot';
import { RoleEvent, RoleIntent } from './RoleEvents';
import { ROLE_THEME_COLORS } from './RoleTheme';
import type { RoleBagTabId } from './RoleTypes';

const { ccclass, property } = _decorator;

const LABEL_IDLE = ROLE_THEME_COLORS.bagTabIdle;
const LABEL_SELECTED = ROLE_THEME_COLORS.bagTabSelected;
const LABEL_OUTLINE = ROLE_THEME_COLORS.bagTabOutline;

@ccclass('RoleBagTabItem')
export class RoleBagTabItem extends Component {
    @property({ type: CCInteger, tooltip: '页签 id：1 宝石 / 2 装备 / 3 道具' })
    tabId: RoleBagTabId = 1;

    @property({ type: Node, tooltip: 'hl：选中高亮底板（本页签被选中时显示）' })
    hl: Node = null!;

    @property({ type: Label, tooltip: 'title：页签文字（选中/未选均白字 + 黑描边，选中由 hl 底板区分）' })
    title: Label = null!;

    @property({ type: RedDot, tooltip: 'com_rd：本页签的红点（RedDot 组件）' })
    redDot: RedDot = null!;

    protected onLoad(): void {
        this.node.on(Button.EventType.CLICK, this.onClick, this);
    }

    setSelected(selected: boolean): void {
        this.hl.active = selected;
        this.title.color = selected ? LABEL_SELECTED : LABEL_IDLE;
        this.title.enableOutline = true;
        this.title.outlineColor = LABEL_OUTLINE;
        this.title.outlineWidth = 3;
    }

    setRedDot(value: number | boolean): void {
        this.redDot.setRedDot(value);
    }

    private onClick = (): void => {
        EventMgr.instance.emit(RoleEvent.Intent, { kind: RoleIntent.Bag, tab: this.tabId });
    };
}
