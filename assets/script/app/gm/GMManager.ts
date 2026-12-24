import {
    _decorator,
    Button,
    Component,
    EventKeyboard,
    Input,
    input,
    KeyCode,
    Node,
    Sprite,
    SpriteFrame,
    sys,
    Widget,
} from 'cc';
import { PopupLayer } from '../../framework/ui/PopupDef';
import { PopupManager } from '../../framework/ui/PopupManager';
import { GameNet } from '../net/GameNet';
import { GMCommandTable } from './GMCommandTable';
import { GMPanel } from './GMPanel';
import { GMUtils } from './GMUtils';

const { ccclass, property } = _decorator;

const LED_SYNC_INTERVAL_SEC = 1;

@ccclass('GMManager')
export class GMManager extends Component {
    public static __cname: string = 'GMManager';

    private static _instance: GMManager | null = null;

    static get inst(): GMManager | null {
        return GMManager._instance;
    }

    @property({ type: Node, tooltip: 'Canvas/GMButton：常驻 GM 入口（prefab 配好底图与文字）' })
    entrance: Node | null = null;

    @property({ type: Sprite, tooltip: 'Canvas/GMButton/Led：入口在线状态指示灯' })
    entranceLed: Sprite | null = null;

    @property({ type: SpriteFrame, tooltip: '入口在线指示灯贴图' })
    ledOnlineFrame: SpriteFrame | null = null;

    @property({ type: SpriteFrame, tooltip: '入口离线指示灯贴图' })
    ledOfflineFrame: SpriteFrame | null = null;

    private entranceHidden = false;
    private defaultEntranceTop: number | null = null;
    private entranceTopOffsetOwner: object | null = null;

    private _onToggleEntrance = (visible: boolean): void => {
        this.setEntranceVisible(visible);
    };

    onLoad(): void {
        if (GMManager._instance && GMManager._instance !== this) {
            console.warn('[GM] 场景内已存在 GMManager，忽略重复挂载');
            this.enabled = false;
            return;
        }
        GMManager._instance = this;

        if (!GMUtils.isGM) {
            if (this.entrance) {
                this.entrance.active = false;
            }
            return;
        }

        GMCommandTable.init();
        GMCommandTable.onToggleEntrance = this._onToggleEntrance;

        this.entranceHidden = sys.localStorage.getItem('gm_entrance_hidden') === '1';
        if (this.entrance) {
            let button = this.entrance.getComponent(Button);
            if (!button) {
                button = this.entrance.addComponent(Button);
                button.transition = Button.Transition.NONE;
                button.target = null;
            }
            this.entrance.on(Button.EventType.CLICK, this.togglePanel, this);
            this.entrance.active = !this.entranceHidden;
        }
        this.syncEntranceLed();
        this.schedule(this.syncEntranceLed, LED_SYNC_INTERVAL_SEC);
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDestroy(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        if (GMCommandTable.onToggleEntrance === this._onToggleEntrance) {
            GMCommandTable.onToggleEntrance = null;
        }
        if (this.entrance && this.entrance.isValid) {
            this.entrance.off(Button.EventType.CLICK, this.togglePanel, this);
        }
        if (GMManager._instance === this) {
            GMManager._instance = null;
        }
    }

    setEntranceVisible(visible: boolean): void {
        this.entranceHidden = !visible;
        sys.localStorage.setItem('gm_entrance_hidden', this.entranceHidden ? '1' : '0');
        if (this.entrance && this.entrance.isValid) {
            this.entrance.active = visible;
        }
    }

    pushEntranceTopOffset(owner: object, top: number): void {
        if (!this.entrance || !this.entrance.isValid) return;
        const widget = this.entrance.getComponent(Widget);
        if (!widget) return;
        if (this.defaultEntranceTop === null) {
            this.defaultEntranceTop = widget.top;
        }
        this.entranceTopOffsetOwner = owner;
        widget.top = top;
        widget.updateAlignment();
    }

    popEntranceTopOffset(owner: object): void {
        if (this.entranceTopOffsetOwner !== owner) return;
        this.entranceTopOffsetOwner = null;
        if (!this.entrance || !this.entrance.isValid || this.defaultEntranceTop === null) return;
        const widget = this.entrance.getComponent(Widget);
        if (!widget) return;
        widget.top = this.defaultEntranceTop;
        widget.updateAlignment();
    }

    openPanel(): void {
        void PopupManager.inst.openAsync(GMPanel, { layer: PopupLayer.System, userData: {} });
    }

    togglePanel(): void {
        const panel = PopupManager.inst.get(GMPanel);
        if (panel) {
            panel.close();
            return;
        }
        this.openPanel();
    }

    private syncEntranceLed(): void {
        if (!this.entranceLed || !this.ledOnlineFrame || !this.ledOfflineFrame) {
            return;
        }
        this.entranceLed.spriteFrame = GameNet.instance.isConnected ? this.ledOnlineFrame : this.ledOfflineFrame;
    }

    private onKeyDown(event: EventKeyboard): void {
        if (event.keyCode !== KeyCode.F1) {
            return;
        }
        this.togglePanel();
    }
}
