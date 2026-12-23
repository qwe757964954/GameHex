import { _decorator, Button, Label, Node, SpriteFrame } from 'cc';
import { EventMgr } from '../../framework/event/EventMgr';
import { PopupBase } from '../../framework/ui/PopupBase';
import { ResBar } from '../common/ResBar';
import {
    TowerRecruitEvent, TowerRecruitIntent, type RecruitArt, type TowerRecruitIntentEvent,
} from './TowerRecruitEvents';
import { TowerRecruitPanel } from './TowerRecruitPanel';
import { RECRUIT_BEER_ID, type RecruitViewState } from './TowerRecruitModel';
import type { TowerViewState } from './TowerModel';

const { ccclass, property } = _decorator;
const TOWER_BLUEPRINT_ID = 10902;

@ccclass('TowerRecruitPage')
export class TowerRecruitPage extends PopupBase {
    static prefabPath = 'ui/Tower/TowerRecruitPage';

    @property(Node) topResBarNode: Node = null!;
    private topResBar: ResBar = null!;
    @property(Button) back: Button = null!;
    @property(Button) towerButton: Button = null!;
    @property(Label) status: Label = null!;
    @property(Button) retry: Button = null!;
    @property(TowerRecruitPanel) recruitPanel: TowerRecruitPanel = null!;
    @property([SpriteFrame]) towerFrames: SpriteFrame[] = [];
    @property([SpriteFrame]) qualityFrames: SpriteFrame[] = [];

    protected onInit(): void {
        this.contentNodes = [this.recruitPanel.node];
        this.back.node.on(Button.EventType.CLICK, this.closeByButton, this);
        this.towerButton.node.on(Button.EventType.CLICK, this.onTower, this);
        this.retry.node.on(Button.EventType.CLICK, this.onRetry, this);
        this.topResBar = this.topResBarNode.getComponent(ResBar);
        this.render(null, true);
    }

    render(state: TowerViewState | null, pending: boolean,
        recruit: RecruitViewState | null = null, art: RecruitArt | null = null): void {
        this.topResBarNode.active = !!state;
        const showing = !!(recruit && state && art);
        this.recruitPanel.node.active = showing;
        const busy = (pending && !!state) || !!recruit?.dialog;
        this.back.interactable = !busy;
        this.towerButton.interactable = showing && !busy;
        this.status.node.active = !state && pending;
        this.retry.node.active = !state && !pending;
        if (state) {
            this.topResBar.renderEntries([
                { key: 'gold', amount: state.gold, iconArt: '图标_铜币', showPlus: true },
                { key: String(RECRUIT_BEER_ID), amount: state.items.get(String(RECRUIT_BEER_ID)) ?? 0, showPlus: true },
                { key: String(TOWER_BLUEPRINT_ID), amount: state.items.get(String(TOWER_BLUEPRINT_ID)) ?? 0, showPlus: true },
            ]);
        }
        if (recruit && state && art) {
            this.recruitPanel.render(state, recruit, pending, art, this.towerFrames, this.qualityFrames);
        }
    }

    private onTower(): void {
        this.emit({ kind: TowerRecruitIntent.Tower });
    }

    private onRetry(): void {
        this.emit({ kind: TowerRecruitIntent.Retry });
    }

    private emit(intent: TowerRecruitIntentEvent): void {
        EventMgr.instance.emit(TowerRecruitEvent.Intent, intent);
    }
}