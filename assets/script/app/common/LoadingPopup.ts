import { _decorator, Label, Node } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason, PopupLayer } from '../../framework/ui/PopupDef';

const { ccclass, property } = _decorator;

@ccclass('LoadingPopup')
export class LoadingPopup extends PopupBase {
    static prefabPath = 'ui/common/LoadingPopup';

    private static refCount = 0;
    private static current: LoadingPopup | null = null;
    private static opening = false;
    private static pendingText: string | undefined = undefined;

    motionEnabled = false;

    static show(text?: string): void {
        LoadingPopup.refCount += 1;
        if (text !== undefined) LoadingPopup.pendingText = text;

        const inst = LoadingPopup.current;
        if (inst && inst.isValid) {
            if (text !== undefined) inst.setText(text);
            return;
        }
        if (LoadingPopup.opening) return;

        LoadingPopup.opening = true;
        void LoadingPopup.open({ layer: PopupLayer.Top, closeOnBlank: false })
            .then((popup) => {
                LoadingPopup.opening = false;
                if (!popup) {
                    LoadingPopup.refCount = 0;
                    LoadingPopup.pendingText = undefined;
                    return;
                }
                LoadingPopup.current = popup;
                if (LoadingPopup.pendingText !== undefined) {
                    popup.setText(LoadingPopup.pendingText);
                    LoadingPopup.pendingText = undefined;
                }
                if (LoadingPopup.refCount <= 0) popup.close();
            })
            .catch(() => {
                LoadingPopup.opening = false;
                LoadingPopup.pendingText = undefined;
                LoadingPopup.refCount = 0;
            });
    }

    static hide(): void {
        if (LoadingPopup.refCount > 0) LoadingPopup.refCount -= 1;
        if (LoadingPopup.refCount > 0) return;
        const inst = LoadingPopup.current;
        if (inst && inst.isValid) inst.close();
    }

    static forceHide(): void {
        LoadingPopup.refCount = 0;
        const inst = LoadingPopup.current;
        if (inst && inst.isValid) inst.close();
    }

    @property({ type: Node, group: 'Loading', tooltip: 'Spinner：转圈容器' })
    spinner: Node = null!;

    @property({ type: Label, group: 'Loading', tooltip: 'Label：提示文字' })
    label: Label = null!;

    @property({ group: 'Loading', tooltip: '旋转速度（度/秒）' })
    spinSpeed = 240;

    private rotating = false;

    protected onOpen(): void {
        this.rotating = true;
        LoadingPopup.current = this;
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.rotating = false;
        if (LoadingPopup.current === this) LoadingPopup.current = null;
        LoadingPopup.refCount = 0;
        LoadingPopup.pendingText = undefined;
    }

    update(deltaTime: number): void {
        if (!this.rotating) return;
        const euler = this.spinner.eulerAngles;
        this.spinner.setRotationFromEuler(euler.x, euler.y, euler.z - this.spinSpeed * deltaTime);
    }

    setText(text: string): void {
        this.label.string = text;
    }
}
