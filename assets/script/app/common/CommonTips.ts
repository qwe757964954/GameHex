/**
 * 通用提示弹窗（`CommonTips.prefab` 根节点），由 PopupManager 调度：
 * 挂到场景常驻 `Popup` 节点下、参与深度排序、点内容区以外的空白自动关闭。
 *
 * 用法：
 *   CommonTips.open({ userData: { content: '...', onSure: () => {} }, onClose: () => {} });
 */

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

/** CommonTips 的 userData 结构。 */
export interface ICommonTipsOptions {
    /** 正文内容（必填） */
    content: string;
    /** 标题，默认「提示」 */
    title?: string;
    /** 确定按钮文案，默认「确定」 */
    sureText?: string;
    /** 取消按钮文案，默认「取消」 */
    cancelText?: string;
    /** 是否显示取消按钮，默认 true（单按钮确认框传 false） */
    showCancel?: boolean;
    /** 是否显示右上角关闭按钮，默认 true */
    showClose?: boolean;
    showSure?: boolean;
    sureIntent?: string;
    cancelIntent?: string;
    /**
     * 「点两次才算确认」：第一次点确定不关闭，只把确定按钮文案换成这个值，
     * 第二次点才走 `onSure` + 关闭。缺省 = 一次即确认。
     * 用于「提前退出对局」这类不可逆操作；是两次点击，不是叠两个弹窗。
     */
    confirmAgainText?: string;
    /** 点击「确定」后的回调（关闭动作在回调之后自动执行） */
    onSure?: () => void;
    /** 点击「取消」后的回调 */
    onCancel?: () => void;
}

/** 默认文案，与预制体序列化文本保持一致 */
const DEFAULT_TITLE = COMMON_TEXTS.tipsTitle;
const DEFAULT_SURE = COMMON_TEXTS.sure;
const DEFAULT_CANCEL = COMMON_TEXTS.cancel;

@ccclass('CommonTips')
export class CommonTips extends PopupBase {
    static prefabPath = 'ui/common/CommonTips';

    /**
     * 通用确认框多为「同步流程里插一句」：调用方常在 `await open()` 之后立刻做下一步，
     * 而这里是**非**管理器宿主的 `initStandalone` 场景，统一过渡不参与（见 `PopupBase`）。
     * 显式关掉，避免将来挪回管理器时行为突然变化。
     */
    motionEnabled = false;

    /*
     * 三个按钮字段是 Node，不是 cc.Button —— 与 prefab 里实际存的节点对齐。
     * 早期按 Button 声明，运行时拿到的是 Node，`this.cancelButton.node` 直接抛 TypeError，
     * 三个按钮都绑不上且不报错。cc.Button 的 click 本来就是 node.emit 出来的，
     * 所以监听节点与监听组件等价。
     */
    @property({ type: Node, tooltip: '右上角关闭按钮 btn_close（节点；`cc.Button` 挂在它身上）' })
    closeButton: Node = null!;

    @property({ type: Node, tooltip: '确定按钮 SureBtn（节点；`cc.Button` 挂在它身上）' })
    sureButton: Node = null!;

    @property({ type: Node, tooltip: '取消按钮 CancelBtn（节点；`cc.Button` 挂在它身上）' })
    cancelButton: Node = null!;

    @property({ type: Node, tooltip: '按钮容器 Layout（取消按钮隐藏时自动重排）' })
    buttonLayout: Node = null!;

    @property({ type: Sprite, tooltip: '弹窗主背景 bg_05' })
    panelBg: Sprite = null!;

    @property({ type: Sprite, tooltip: '标题栏底图 title_01' })
    titleBg: Sprite = null!;

    @property({ type: Sprite, tooltip: '标题装饰底图 title_02' })
    titleDeco: Sprite = null!;

    @property({ type: Label, tooltip: '标题文字 TipsLab' })
    titleLabel: Label = null!;

    @property({ type: Label, tooltip: '正文文字 ContentLab' })
    contentLabel: Label = null!;

    @property({ type: Label, tooltip: '确定按钮文字 SureLab' })
    sureLabel: Label = null!;

    @property({ type: Label, tooltip: '取消按钮文字 CancelLab' })
    cancelLabel: Label = null!;

    private options: ICommonTipsOptions | null = null;
    /** 「两次确认」是否已上膛：第一次点确定后为 true，第二次点才真的确认。 */
    private armed = false;

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.sureButton.on(Button.EventType.CLICK, this.onSureClick, this);
        this.cancelButton.on(Button.EventType.CLICK, this.onCancelClick, this);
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

        this.sureLabel.string = options.sureText ?? DEFAULT_SURE;
        this.cancelLabel.string = options.cancelText ?? DEFAULT_CANCEL;

        // 单按钮模式：隐藏取消按钮，Layout 自动把确定按钮排到居中。
        this.cancelButton.active = showCancel;
        this.closeButton.active = showClose;
        this.sureButton.active = options.showSure !== false;
    }

    private onSureClick(): void {
        const options = this.options;
        // 两次确认：第一下只「上膛」，按钮文案换掉、窗口留着；第二下才回调 + 关闭。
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
