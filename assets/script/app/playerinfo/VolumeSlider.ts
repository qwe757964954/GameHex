import {_decorator, Component, EventTouch, Node, UITransform, Vec3} from 'cc';

const { ccclass, property } = _decorator;

const _tmpLocal = new Vec3();

@ccclass('VolumeSlider')
export class VolumeSlider extends Component {
    @property({ type: Node, tooltip: 'Track：底槽（同时也是拖动热区，宽度是进度分母）' })
    track: Node = null!;

    @property({ type: Node, tooltip: 'Fill：填充条（锚点 (0,1)，只改宽度）' })
    fill: Node = null!;

    @property({ type: Node, tooltip: 'Grip：滑块（40×40，位置按 ratio 平移）' })
    grip: Node = null!;

    onChanged: ((value: number) => void) | null = null;

    private _value = 0;
    private _gripDesignX = 0;
    private _trackWidth = 0;
    private _dragging = false;

    protected onLoad(): void {
        this._trackWidth = this.track.getComponent(UITransform).contentSize.width;
        this._gripDesignX = this.grip.position.x;

        this.track.on(Node.EventType.TOUCH_START, this.onTouch, this);
        this.track.on(Node.EventType.TOUCH_MOVE, this.onTouch, this);
        this.track.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.track.on(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
    }

    protected onDestroy(): void {
        this.track.off(Node.EventType.TOUCH_START, this.onTouch, this);
        this.track.off(Node.EventType.TOUCH_MOVE, this.onTouch, this);
        this.track.off(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.track.off(Node.EventType.TOUCH_CANCEL, this.onTouchEnd, this);
    }

    get value(): number {
        return this._value;
    }

    setValue(value: number, notify = false): void {
        const v = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
        this._value = v;
        this.layout(this._value);
        if (notify) this.onChanged?.(this._value);
    }

    private layout(value: number): void {
        if (this._trackWidth <= 0) this._trackWidth = this.track.getComponent(UITransform).contentSize.width;
        if (this._trackWidth <= 0) return;

        const ratio = value / 100;
        this.fill.active = ratio > 0;
        const fillUi = this.fill.getComponent(UITransform);
        fillUi.setContentSize(this._trackWidth * ratio, fillUi.contentSize.height);
        const y = this.grip.position.y;
        this.grip.setPosition(this._gripDesignX - this._trackWidth * (1 - ratio), y, 0);
    }

    private onTouch(event: EventTouch): void {
        if (this._trackWidth <= 0) return;
        this._dragging = true;
        const ui = this.track.getComponent(UITransform);
        const p = event.getUILocation();
        ui.convertToNodeSpaceAR(_tmpLocal.set(p.x, p.y, 0));
        const ratio = Math.max(0, Math.min(1, _tmpLocal.x / this._trackWidth));
        this.setValue(Math.floor(ratio * 100), true);
    }

    private onTouchEnd(): void {
        this._dragging = false;
    }

    get isDragging(): boolean {
        return this._dragging;
    }
}
