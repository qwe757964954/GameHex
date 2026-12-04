import { _decorator, Button, EditBox, Label, Node, Sprite, SpriteFrame } from 'cc';
import { PopupBase } from '../../framework/ui/PopupBase';
import { PopupCloseReason } from '../../framework/ui/PopupDef';
import { CommonTips } from '../common/CommonTips';
import { Toast } from '../common/Toast';
import { loadItemIconArt } from '../itemdetail/ItemDetailArtLoader';
import {
    checkRenameInput,
    formatFreeRenameTips,
    formatRenameCostConfirm,
    isFreeRenamePage,
    RenameInputState,
    sanitizePlayerName,
    writeFailText,
} from './PlayerInfoTable';
import { PLAYER_INFO_TEXTS } from './PlayerInfoTexts';
import { playerInfoRepository } from './PlayerInfoRepository';
import type { IRenameCostInfo, IPlayerInfoRepository } from './PlayerInfoRepository';
import { NetRequestStatus } from '../../core/types/NetResult';

const { ccclass, property } = _decorator;

/** `RenamePage.open()` 的 `userData`。 */
export interface IRenameParams {
    /**
     * 当前昵称（首屏初值）。
     *
     * 不传也会自己 `loadSelf()` 取一遍；这个入口只是让输入框第一帧就有字，不空一帧再填。
     */
    currentName?: string;
}

/**
 * 「改名」弹窗：输入框 + 「免费」/「确定」+ 剩余免费次数。
 *
 * 判定链：过滤非法字符 → 空 / 与原名相同 / 命中敏感词各给提示 → 发请求；
 * 成功提示并关闭，失败按 offline / failed 分开提示。
 * 「确定」会先弹二次确认（花金币不可逆）。
 *
 * 未接入：
 * ① 不本地判金币 / 改名卡：拿不到背包，够不够由服务端拒。
 * ② 敏感词检查留 `sensitiveChecker` 注入点，默认放行。
 * ③ GM 彩蛋只计数，达标给「未接入」提示。
 * ④ 不拉平台昵称（没有平台 SDK 出口）。
 */
@ccclass('RenamePage')
export class RenamePage extends PopupBase {
    /** 预制体路径（与磁盘目录名一致，热更 zip 内大小写敏感）。 */
    static prefabPath = 'ui/PlayerInfo/Rename';

    // ---------- 弹窗框 ----------
    @property({ type: Node, tooltip: 'PopBg/CloseBtn：关闭按钮' })
    closeButton: Node = null;

    // ---------- 输入 ----------
    @property({ type: EditBox, tooltip: 'NameInput：姓名输入框' })
    nameInput: EditBox = null!;

    // ---------- 按钮 ----------
    @property({ type: Node, tooltip: 'FreeBtn：「免费」（绿底，免费页显示）' })
    freeButton: Node = null!;

    @property({ type: Node, tooltip: 'ConfirmBtn：「确定」（付费页显示）' })
    confirmButton: Node = null!;

    @property({ type: Sprite, tooltip: 'ConfirmBtn/CostIcon：消耗图标（改名卡 / 金币）' })
    confirmCostIcon: Sprite = null!;

    @property({ type: Label, tooltip: 'ConfirmBtn/CostLabel：消耗数量（`x1` / `x500`）' })
    confirmCostLabel: Label = null!;

    // ---------- 底部 ----------
    @property({ type: Label, tooltip: 'TipsLabel：「剩余免费次数：N」' })
    tipsLabel: Label = null!;

    @property({ type: Node, tooltip: 'GmBtn：彩蛋按钮，不挂也不影响主流程' })
    gmButton: Node = null;

    /**
     * 敏感词检查器（注入点）。
     * `null` = 没有内容安全出口 ⇒ 放行（见文件头 ②）。
     * 返回 `false` 表示命中敏感词。
     */
    sensitiveChecker: ((name: string) => Promise<boolean>) | null = null;

    /** 数据端口；测试 / 探针可替换。 */
    private repo: IPlayerInfoRepository = playerInfoRepository;
    /** 当前昵称（服务端那一份）。 */
    private currentName = '';
    /** 服务端给的免费改名次数（决定「免费 / 付费」两页）。 */
    private freeRenameCount = 0;
    /** 改名消耗配置。 */
    private cost: IRenameCostInfo | null = null;
    /** 两种消耗图标（预加载，避免铺界面时现加载闪一帧）。 */
    private costIcons = new Map<string, SpriteFrame | null>();
    /** 发请求进行中。 */
    private renaming = false;
    /** GM 彩蛋连点计数。 */
    private gmClicks = 0;

    // ============================================================
    // 生命周期
    // ============================================================

    protected onInit(): void {
        this.closeButton.on(Button.EventType.CLICK, this.onCloseClick, this);
        this.freeButton.on(Button.EventType.CLICK, this.onFree, this);
        this.confirmButton.on(Button.EventType.CLICK, this.onConfirm, this);
        this.gmButton.on(Button.EventType.CLICK, this.onGmClick, this);

        // 输入框失焦时过滤非法字符并做敏感词检查（Cocos 事件是 `EDITING_DID_ENDED`）。
        const input = this.nameInput.node;
        if (input) input.on(EditBox.EventType.EDITING_DID_ENDED, this.onEditingEnd, this);
    }

    protected async onOpen(userData?: IRenameParams): Promise<void> {
        const [snapshot, cost] = await Promise.all([
            this.repo.loadSelf(),
            this.repo.loadRenameCost(),
        ]);
        if (!this.alive) return;

        const icons = await this.loadCostIcons(cost);
        if (!this.alive) return;

        this.cost = cost;
        this.costIcons = icons;
        this.currentName = userData?.currentName ?? snapshot.roleName;
        this.freeRenameCount = snapshot.freeRenameCount;
        this.gmClicks = 0;

        // 首帧就把当前昵称填进输入框。
        this.nameInput.string = this.currentName;
        this.present();
    }

    protected onClose(_reason: PopupCloseReason): void {
        this.cost = null;
        this.costIcons.clear();
        this.renaming = false;
        this.gmClicks = 0;
    }

    /** 供测试 / 探针注入替身 Repository。 */
    setRepository(repository: IPlayerInfoRepository): void {
        this.repo = repository;
    }

    /** 弹窗还活着吗（异步回来时页面可能已被关掉）。 */
    private get alive(): boolean {
        return this.isPopupOpen && (!this.node || this.node.isValid);
    }

    // ============================================================
    // 图标与铺界面
    // ============================================================

    /** 预加载两种消耗图标（拿不到就留空，不阻断流程）。 */
    private async loadCostIcons(cost: IRenameCostInfo): Promise<Map<string, SpriteFrame | null>> {
        const out = new Map<string, SpriteFrame | null>();
        const one = async (key: string, path: string): Promise<void> => {
            if (!path) {
                out.set(key, null);
                return;
            }
            try {
                // `loadItemIconArt` 收相对 `assets/resources/` 的路径（内部拼 `/spriteFrame`）。
                out.set(key, await loadItemIconArt(path));
            } catch (error) {
                console.warn('[PlayerInfo] 改名消耗图标加载失败', path, error);
                out.set(key, null);
            }
        };
        await Promise.all([
            one('item', cost.itemIconPath),
            one('coin', cost.coinIconPath),
        ]);
        return out;
    }

    /**
     * 铺界面：免费 / 付费两页按免费次数互斥。
     *
     * 两个按钮在原稿里矩形重叠（设计上就不同时出现），这里用 `active` 显式互斥。
     */
    private present(): void {
        const free = isFreeRenamePage(this.freeRenameCount);
        this.freeButton.active = free;
        this.confirmButton.active = !free;

        // 原稿是 UBB 富文本，`cc.Label` 不认，折算成纯文本（见 `formatFreeRenameTips`）。
        this.tipsLabel.string = formatFreeRenameTips(this.freeRenameCount);

        // 消耗图标 + 数量。没有背包，固定按金币那一支显示（缺口 ①）。
        const icon = this.costIcons.get('coin') ?? null;
        this.confirmCostIcon.spriteFrame = icon;
        this.confirmCostLabel.string = `x${this.cost?.gemCost ?? 0}`;
    }

    // ============================================================
    // 交互
    // ============================================================

    /** 关闭按钮。 */
    private onCloseClick(): void {
        this.close(PopupCloseReason.CloseButton);
    }

    /** 输入框失焦：过滤非法字符 + 写回 + 敏感词检查。 */
    private async onEditingEnd(): Promise<void> {
        if (!this.alive) return;
        const raw = this.nameInput.string ?? '';
        const name = sanitizePlayerName(raw);
        if (name !== raw && this.nameInput) this.nameInput.string = name;
        if (!name) return;

        const passed = await this.checkSensitive(name);
        // 检查期间玩家可能又改了输入 —— 只对「还是这串」的结果做处理。
        if (!this.alive || (this.nameInput.string ?? '') !== name) return;
        if (!passed) this.showSensitiveNameTip(name);
    }

    /** 「免费」按钮：三态校验后直接发请求（不做金币判定）。 */
    private async onFree(): Promise<void> {
        const name = this.validatedName();
        if (!name) return;
        await this.doRename(name);
    }

    /**
     * 「确定」按钮：先弹二次确认（不可逆花费）再发请求；金币是否够由服务端判。
     */
    private async onConfirm(): Promise<void> {
        const name = this.validatedName();
        if (!name) return;

        const gemCost = this.cost?.gemCost ?? 0;
        await CommonTips.open({
            userData: {
                content: formatRenameCostConfirm(PLAYER_INFO_TEXTS.renameCostConfirm, gemCost),
                onSure: () => { void this.doRename(name); },
            },
        });
    }

    /** 三态校验（空 / 未改 / 通过），命中前两态时弹提示并返回 `''`。 */
    private validatedName(): string {
        const raw = this.nameInput.string ?? '';
        const state = checkRenameInput(raw, this.currentName);
        if (state === RenameInputState.Empty) {
            Toast.show(PLAYER_INFO_TEXTS.renameEmpty);
            return '';
        }
        if (state === RenameInputState.Unchanged) {
            Toast.show(PLAYER_INFO_TEXTS.renameSame);
            return '';
        }
        return sanitizePlayerName(raw);
    }

    /** 敏感词检查：没接检查器就放行（缺口 ②）。 */
    private async checkSensitive(name: string): Promise<boolean> {
        if (!this.sensitiveChecker) return true;
        try {
            return await this.sensitiveChecker(name);
        } catch (error) {
            console.warn('[PlayerInfo] 敏感词检查失败，按放行处理', error);
            return true;
        }
    }

    /**
     * 命中敏感词：把输入框清成 `***` 并提示。
     * 已经是 `***` 就不重复写。
     */
    private showSensitiveNameTip(checkedName: string): void {
        if (this.alive && this.nameInput && this.nameInput.string === checkedName) {
            this.nameInput.string = PLAYER_INFO_TEXTS.renameSensitiveMask;
        }
        Toast.show(PLAYER_INFO_TEXTS.renameSensitive);
    }

    /** 真正的改名：敏感词 → 发请求 → 成功提示 + 关闭。 */
    private async doRename(name: string): Promise<void> {
        if (this.renaming) return;
        this.renaming = true;
        try {
            const passed = await this.checkSensitive(name);
            if (!this.alive) return;
            if (!passed) {
                this.showSensitiveNameTip(name);
                return;
            }

            const result = await this.repo.rename(name);
            if (!this.alive) return;
            if (result === NetRequestStatus.Ok) {
                Toast.show(PLAYER_INFO_TEXTS.renameSuccess);
                this.close(PopupCloseReason.Manual);
            } else {
                Toast.show(writeFailText(result, PLAYER_INFO_TEXTS.renameRequestFailed));
            }
        } finally {
            this.renaming = false;
        }
    }

    /**
     * GM 彩蛋：输入框里是 `gmgmgm+-` 时连点 5 次触发。
     * 没有 GM 面板 ⇒ 达标时给一句「未接入」（缺口 ③）。
     */
    private onGmClick(): void {
        const text = this.nameInput.string ?? '';
        this.gmClicks = text === 'gmgmgm+-' ? this.gmClicks + 1 : 0;
        if (this.gmClicks >= 5) {
            this.gmClicks = 0;
            Toast.show(PLAYER_INFO_TEXTS.jumpNotWired);
        }
    }

    /** 探针用：输入框里的原始字符串。 */
    get inputText(): string {
        return this.nameInput.string ?? '';
    }
}
