import { _decorator, Button, EditBox, Node } from 'cc';
import { PanelHeader } from '../common/PanelHeader';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { LeagueEditEvent, type ILeagueEditViewState, LeagueEditIntent } from './LeagueEditEvents';
import { LEAGUE_TEXTS } from './LeagueTexts';

export type { ILeagueEditParams } from './LeagueEditModel';
export type { LeagueRequestResult } from './LeagueRepository';

const { ccclass, property } = _decorator;

@ccclass('LeagueEditPage')
export class LeagueEditPage extends PopupBase {
    static prefabPath = 'ui/League/LeagueEdit';

    @property({ type: PanelHeader, tooltip: 'TitleBg：标题栏（木牌 + 标题 + 关闭钮）' })
    header: PanelHeader = null!;

    @property({ type: EditBox, tooltip: 'Input：lab_input 的 cc.EditBox（maxLength=128）' })
    inputField: EditBox = null!;

    @property({ type: Node, tooltip: 'BtnSure：确定' })
    sureButton: Node = null!;

    @property({ type: Node, tooltip: 'BtnCancel：取消' })
    cancelButton: Node = null!;

    protected onInit(): void {
        this.header.bindClose(() => this.onCancelClick());
        this.cancelButton.on(Button.EventType.CLICK, this.onCancelClick, this);
        this.sureButton.on(Button.EventType.CLICK, this.onSureClick, this);
        this.inputField.node.on('text-changed', this.onContentChanged, this);
    }

    static get titleText(): string { return LEAGUE_TEXTS.edit.title; }

    render(state: ILeagueEditViewState): void {
        this.inputField.string = state.content;
        this.sureButton.getComponent(Button).interactable = !state.submitting;
    }

    onSureClick(): void {
        EventMgr.instance.emit(LeagueEditEvent.Intent, { kind: LeagueEditIntent.Submit, content: this.inputField.string });
    }

    private onContentChanged(): void {
        EventMgr.instance.emit(LeagueEditEvent.Intent, { kind: LeagueEditIntent.Change, content: this.inputField.string });
    }

    onCancelClick(): void { this.closeByButton(); }
}
