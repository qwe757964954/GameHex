import { _decorator, Button, Component, Label, Sprite, SpriteFrame } from 'cc';

const { ccclass, property } = _decorator;

/**
 * 面板标题栏公共件：标题木牌 + 标题文字 + 可选关闭按钮。
 *
 * 工程里各弹窗的标题栏原本是三段各写各的：Mail/Friend 用 `common/ui/panel/title`、League 用
 * `common/title_01 + title_02`、PlayerInfo 系用 `common/ui/panel/cu_title_brown`，关闭按钮也各绑各的。
 * 这个组件把「写标题 / 亮灭关闭钮 / 接关闭意图」收敛成一处，皮相仍由 prefab 上的 Sprite 决定，
 * 不把美术路径写进代码。
 *
 * 三条边界：
 * 1. 只做视图和点击意图，不关页面：关闭后走哪条流程由宿主 `bindClose` 注入。
 * 2. 不碰 `contentSize`：木牌尺寸交给 prefab，避免运行时换皮把布局撑开。
 * 3. 绑定在 `onLoad` 与 `bindClose` 各兜一次（与 `TabButton` 同口径）：`active=false` 的面板
 *    可能先 `bindClose` 后 `onLoad`，只在 `onLoad` 挂 CLICK 会让那批关闭静默失效；
 *    `node.on` 自身按 callback + target 去重。
 */
@ccclass('PanelHeader')
export class PanelHeader extends Component {
    @property({ type: Sprite, tooltip: '标题木牌底图；留空 = 只显示文字，不画木牌' })
    titlePlate: Sprite | null = null;

    @property({ type: Label, tooltip: '标题文字' })
    titleLabel: Label = null!;

    @property({ type: Button, tooltip: '关闭按钮；留空 = 本标题栏没有关闭钮（关闭钮可独立挂在面板右上角）' })
    closeButton: Button | null = null;

    private onClose: (() => void) | null = null;
    private closeBound = false;

    protected onLoad(): void {
        this.ensureCloseBound();
    }

    /**
     * 接关闭意图。传 `null` 只取消回调，不隐藏按钮。
     *
     * 组件不派发关闭事件，也不查找 `PopupBase` —— 面板是 `destroy` 还是走返回栈，由宿主决定。
     */
    bindClose(handler: (() => void) | null): void {
        this.ensureCloseBound();
        this.onClose = handler;
    }

    /** 写标题；空串按「无标题」处理，不保留上一次的残留。 */
    setTitle(title: string): void {
        this.titleLabel.string = title;
    }

    /** 关闭钮显隐：没有绑定关闭钮的标题栏调用它是无操作，不报错。 */
    setCloseVisible(visible: boolean): void {
        if (this.closeButton) this.closeButton.node.active = visible;
    }

    /** 运行时换木牌皮（活动/节日标题等）；`null` = 保留 prefab 现值，不抹成空白。 */
    setTitleFrame(frame: SpriteFrame | null): void {
        if (this.titlePlate && frame) this.titlePlate.spriteFrame = frame;
    }

    private ensureCloseBound(): void {
        if (this.closeBound || !this.closeButton) return;
        this.closeBound = true;
        this.closeButton.node.on(Button.EventType.CLICK, this.handleCloseClick, this);
    }

    private handleCloseClick(): void {
        this.onClose?.();
    }

    protected onDestroy(): void {
        if (this.closeButton && this.closeButton.isValid) {
            this.closeButton.node.off(Button.EventType.CLICK, this.handleCloseClick, this);
        }
        this.onClose = null;
    }
}
