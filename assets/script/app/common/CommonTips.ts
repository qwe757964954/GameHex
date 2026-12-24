import {
    _decorator,
    Button,
    Label,
    Node,
    Sprite,
} from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { EventMgr } from '../../framework/event/EventMgr';
import { COMMON_TEXTS } from './CommonTexts';

const { ccclass, property } = _decorator;

export interface ICommonTipsOptions {
    content: string;
    title?: string;
    sureText?: string;
    cancelText?: string;
    showCancel?: boolean;
    showClose?: boolean;
    showSure?: boolean;
    sureIntent?: string;
    cancelIntent?: string;
    confirmAgainText?: string;
    contentFontSize?: number;
    contentLineHeight?: number;
    onSure?: () => void;
    onCancel?: () => void;
    /** 是否显示「不再提示」勾选栏（默认不显示）。 */
    showDontRemind?: boolean;
    /** 打开时「不再提示」是否已勾选。 */
    dontRemind?: boolean;
    /** 勾选状态变化（点勾选框立即生效，与确定/取消/关闭无关）。 */
    onDontRemindChange?: (checked: boolean) => void;
}

const DEFAULT_TITLE = COMMON_TEXTS.tipsTitle;
const DEFAULT_SURE = COMMON_TEXTS.sure;
const DEFAULT_CANCEL = COMMON_TEXTS.cancel;

@ccclass('CommonTips')
export class CommonTips extends PopupBase {
    static prefabPath = 'ui/common/CommonTips';

    motionEnabled = false;

    @property({ type: Node, tooltip: '右上角关闭按钮 btn_close（节点；`cc.Button` 挂在它身上）' })
    closeButton: Node = null!;

    @property({ type: Node, tooltip: '确定按钮 SureBtn（节点；`cc.Button` 挂在它身上）' })
    sureButton: Node = null!;

    @property({ type: Node, tooltip: '取消按钮 CancelBtn（节点；`cc.Button` 挂在它身上）' })
    cancelButton: Node = null!;

    @property({ type: Node, tooltip: '按钮容器 Layout（取消按钮隐藏时自动重排）' })
    buttonLayout: Node = null!;

    @property({ type: Sprite, tooltip: '弹窗主背景 bg_01' })
    panelBg: Sprite = null!;

    @property({ type: Sprite, tooltip: '标题栏底图 title' })
    titleBg: Sprite = null!;

    @property({ type: Sprite, tooltip: '标题装饰底图（旧装饰已停用）' })
    titleDeco: Sprite = null!;

    @property({ type: Label, tooltip: '标题文字 TipsLab' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: '正文文字 ContentLab' })
    contentLabel: Label = null!;

    @property({ type: Label, tooltip: '确定按钮文字 SureLab' })
    sureLabel: Label = null!;

    @property({ type: Label, tooltip: '取消按钮文字 CancelLab' })
    cancelLabel: Label = null!;

    @property({ type: Node, tooltip: '「不再提示」勾选栏 DontRemind（仅 showDontRemind 时显示）' })
    dontRemindToggle: Node = null!;

    @property({ type: Sprite, tooltip: '「不再提示」对勾 Check' })
    dontRemindCheck: Sprite = null!;

    private options: ICommonTipsOptions | null = null;
    private armed = false;
    private dontRemindChecked = false;

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.sureButton.on(Button.EventType.CLICK, this.onSureClick, this);
        this.cancelButton.on(Button.EventType.CLICK, this.onCancelClick, this);
        this.dontRemindToggle.on(Button.EventType.CLICK, this.onDontRemindClick, this);
    }

    protected onOpen(userData?: ICommonTipsOptions): void {
        this.render(userData ?? { content: '' });
    }

    render(options: ICommonTipsOptions): void {
        this.options = options;
        this.armed = false;
        const showCancel = options.showCancel !== false;
        const showClose = options.showClose !== false;

        this.titleLabel.string = options.title ?? DEFAULT_TITLE;
        this.contentLabel.string = options.content ?? '';
        this.contentLabel.fontSize = options.contentFontSize ?? 26;
        this.contentLabel.lineHeight = options.contentLineHeight ?? 32;

        this.sureLabel.string = options.sureText ?? DEFAULT_SURE;
        this.cancelLabel.string = options.cancelText ?? DEFAULT_CANCEL;

        this.cancelButton.active = showCancel;
        this.closeButton.active = showClose;
        this.sureButton.active = options.showSure !== false;

        const showDontRemind = options.showDontRemind === true;
        this.dontRemindToggle.active = showDontRemind;
        this.dontRemindChecked = showDontRemind && options.dontRemind === true;
        this.dontRemindCheck.node.active = this.dontRemindChecked;
    }

    private onDontRemindClick(): void {
        const options = this.options;
        if (!options || options.showDontRemind !== true) return;
        this.dontRemindChecked = !this.dontRemindChecked;
        this.dontRemindCheck.node.active = this.dontRemindChecked;
        if (options.onDontRemindChange) options.onDontRemindChange(this.dontRemindChecked);
    }

    private onSureClick(): void {
        const options = this.options;
        if (options?.confirmAgainText && !this.armed) {
            this.armed = true;
            this.sureLabel.string = options.confirmAgainText;
            return;
        }
        if (options?.sureIntent) {
            EventMgr.instance.emit(options.sureIntent, undefined, this);
            return;
        }
        if (options?.onSure) options.onSure();
        this.close(PopupCloseReason.CloseButton);
    }

    private onCancelClick(): void {
        const intent = this.options?.cancelIntent;
        if (intent) {
            EventMgr.instance.emit(intent, undefined, this);
            return;
        }
        if (this.options?.onCancel) this.options.onCancel();
        this.close(PopupCloseReason.CloseButton);
    }

    private onCloseClick(): void {
        this.closeByButton();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.options = null;
    }
}
