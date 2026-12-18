import {
    _decorator,
    Button,
    Component,
    EventKeyboard,
    Input,
    input,
    KeyCode,
    Node,
    sys,
} from 'cc';
import { PopupLayer } from '../../framework/ui/PopupDef';
import { PopupManager } from '../../framework/ui/PopupManager';
import { GMCommandTable } from './GMCommandTable';
import { GMPanel } from './GMPanel';
import { GMUtils } from './GMUtils';

const { ccclass, property } = _decorator;

@ccclass('GMManager')
export class GMManager extends Component {
    public static __cname: string = 'GMManager';

    private static _instance: GMManager | null = null;

    static get inst(): GMManager | null {
        return GMManager._instance;
    }

    @property({ type: Node, tooltip: 'Canvas/GMButton：常驻 GM 入口（prefab 配好底图与文字）' })
    entrance: Node | null = null;

    private entranceHidden = false;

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
            if (this.entrance) this.entrance.active = false;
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
        input.on(Input.EventType.KEY_DOWN, this.onKeyDown, this);
    }

    onDestroy(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKeyDown, this);
        if (GMCommandTable.onToggleEntrance === this._onToggleEntrance) {
            GMCommandTable.onToggleEntrance = null;
        }
        if (this.entrance && this.entrance.isValid) this.entrance.off(Button.EventType.CLICK, this.togglePanel, this);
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

    private onKeyDown(event: EventKeyboard): void {
        if (event.keyCode !== KeyCode.F1) return;
        this.togglePanel();
    }
}