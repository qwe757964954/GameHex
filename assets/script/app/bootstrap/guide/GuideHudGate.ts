import type { Node } from 'cc';
import type { IGuideViewState } from '../../guide/application/GuideController';
import { CHEST_GUIDE_FOCUS } from '../../main/ChestGuideConfig';
import { MainTabHost } from '../../main/MainTabHost';
import { MainTopHudToggle } from '../../main/MainTopHudToggle';
import { MainTaskEntry } from '../../maintask/MainTaskEntry';
import { isInsideNode } from './GuideFocusResolver';

/**
 * 主界面 HUD 引用：由 `MainPage` 的 Inspector 绑定注入，组合层不按节点名查找。
 * `taskEntry` 是 `BottomHud` 下的嵌套 prefab 根节点。
 */
export interface IGuideHudRefs {
    readonly topHud: Node | null;
    readonly bottomHud: Node | null;
    readonly beginGame: Node | null;
    readonly taskEntry: Node | null;
    /** `BottomHud` 下的战斗宝箱入口 icon（`ChestEntry`），`9-1` 的挖孔目标。 */
    readonly chestEntry: Node | null;
    /** `TopHud` 下 4-6 前锁定的入口排，仅 `MainTopHudToggle` 缺失时兜底。 */
    readonly topEntries: readonly Node[];
}

/**
 * 主界面引导期间的 HUD 进度门控与对话临时收起管理。
 * 区分「进度门控压制（`gateHidden`）」与「对话期临时隐藏（`hiddenHud`）」，避免弹窗收起误还原未解锁 HUD。
 */
export class GuideHudGate {
    private canvas: Node | null = null;
    private hudRefs: IGuideHudRefs | null = null;
    private readonly hiddenHud = new Set<Node>();
    private readonly gateHidden = new Set<Node>();
    private hudUnlocked = false;
    private taskEntryUnlocked = false;

    constructor(hudRefs: IGuideHudRefs | null = null) {
        this.hudRefs = hudRefs;
    }

    setCanvas(canvas: Node | null): void {
        this.canvas = canvas;
    }

    setHudRefs(hudRefs: IGuideHudRefs | null): void {
        this.hudRefs = hudRefs;
    }

    get refs(): IGuideHudRefs | null {
        return this.hudRefs;
    }

    get isHudUnlocked(): boolean {
        return this.hudUnlocked;
    }

    /** 切换页面宿主前归还本实例藏起的全部 HUD 与门控状态。 */
    resetBeforeHostChange(): void {
        this.restoreDialogHud();
        this.setTopHudEntriesLocked(false);
        this.restoreGatedHud();
        this.hudUnlocked = false;
        this.taskEntryUnlocked = false;
    }

    /** 主界面引导启动中止时放开主线任务入口门控。 */
    releaseMainTaskGateOnAbort(phase: 'main' | 'battle'): void {
        if (phase === 'main') {
            MainTaskEntry.guideUnlocked = true;
        }
    }

    /** 通知 TopHud 折叠组件锁定或恢复右上角入口，防止重激活时被写回可见。 */
    setTopHudEntriesLocked(locked: boolean): boolean {
        const topHud = this.hudRefs?.topHud ?? null;
        const toggle = topHud?.isValid ? topHud.getComponent(MainTopHudToggle) : null;
        if (!toggle) return false;
        toggle.setGuideLocked(locked);
        return true;
    }

    /** 应用 4-6 进度门控（常驻 HUD 与任务入口同步解锁）。 */
    applyHudGate(phase: 'main' | 'battle', unlocked: boolean): void {
        if (phase !== 'main') return;
        if (unlocked !== this.hudUnlocked) {
            this.hudUnlocked = unlocked;
            if (unlocked) {
                for (const node of this.gateHidden) if (node.isValid) node.active = true;
                this.gateHidden.clear();
                this.setTopHudEntriesLocked(false);
            }
        }
        if (!unlocked) {
            this.setTopHudEntriesLocked(true);
            for (const node of this.guideLockedHudNodes()) {
                if (!node.isValid || !node.active) continue;
                this.gateHidden.add(node);
                node.active = false;
            }
        }
        this.applyTaskEntryGate(unlocked);
    }

    /** 引导进行期间隐藏常驻 HUD 及底部导航栏（焦点所在宿主节点除外）。 */
    syncDialogHud(
        phase: 'main' | 'battle',
        state: IGuideViewState,
        battleFocus: boolean,
        resolveFocusNode: (focusNode: string) => Node | null,
    ): void {
        const guiding = !!state.dialogId || !!state.focusNode;
        if (phase !== 'main' || this.hudUnlocked || state.finished || battleFocus || !guiding) {
            this.restoreDialogHud();
            return;
        }
        const focus = resolveFocusNode(state.focusNode);
        const navBar = this.canvas?.isValid
            ? this.canvas.getComponentInChildren(MainTabHost)?.navBar ?? null : null;
        const keepNav = state.focusNode.startsWith('Main/') && !!navBar?.isValid;
        const keepTaskEntryHost = state.focusNode === 'Main/TaskEntry';
        const keepChestEntryHost = state.focusNode === CHEST_GUIDE_FOCUS.unlock;
        const bottomHud = this.hudRefs?.bottomHud ?? null;
        const targets = this.dialogHudNodes().filter(node => {
            if (keepNav && node === navBar) return false;
            if (keepTaskEntryHost && node === bottomHud) return false;
            if (keepChestEntryHost && node === bottomHud) return false;
            return !focus || !isInsideNode(focus, node);
        });
        for (const node of Array.from(this.hiddenHud)) {
            if (!node.isValid) {
                this.hiddenHud.delete(node);
                continue;
            }
            if (targets.includes(node)) continue;
            this.hiddenHud.delete(node);
            if (this.gateHidden.has(node)) continue;
            node.active = true;
        }
        for (const node of targets) {
            if (!node.isValid || !node.active) continue;
            this.hiddenHud.add(node);
            node.active = false;
        }
    }

    /** 恢复当前收起的 HUD 节点（受进度门控压制的节点保持隐藏）。 */
    restoreDialogHud(): void {
        for (const node of this.hiddenHud) {
            if (!node.isValid) continue;
            node.active = !this.gateHidden.has(node);
        }
        this.hiddenHud.clear();
    }

    /** 归还 4-6 之前被进度门控收起的常驻 HUD，防止重建实例后丢失恢复目标。 */
    restoreGatedHud(): void {
        for (const node of Array.from(this.gateHidden)) {
            if (node.isValid) node.active = true;
        }
        this.gateHidden.clear();
    }

    dispose(): void {
        this.restoreDialogHud();
        this.restoreGatedHud();
        this.setTopHudEntriesLocked(false);
        this.hudUnlocked = false;
        this.taskEntryUnlocked = false;
        this.canvas = null;
        this.hudRefs = null;
    }

    private applyTaskEntryGate(unlocked: boolean): void {
        const node = this.hudRefs?.taskEntry ?? null;
        MainTaskEntry.guideUnlocked = unlocked;
        if (!unlocked) {
            this.taskEntryUnlocked = false;
            if (node?.isValid) node.active = false;
            return;
        }
        if (this.taskEntryUnlocked) return;
        this.taskEntryUnlocked = true;
        if (node?.isValid) void node.getComponent(MainTaskEntry)?.refresh();
    }

    private guideLockedHudNodes(): Node[] {
        const out: Node[] = [];
        const refs = this.hudRefs;
        const topHud = refs?.topHud ?? null;
        const hasToggle = !!topHud?.isValid && !!topHud.getComponent(MainTopHudToggle);
        if (!hasToggle && refs) {
            for (const node of refs.topEntries ?? []) {
                if (node?.isValid) out.push(node);
            }
        }
        for (const node of [refs?.bottomHud ?? null, refs?.beginGame ?? null]) {
            if (node?.isValid) out.push(node);
        }
        const canvas = this.canvas;
        if (canvas?.isValid) {
            const nav = canvas.getComponentInChildren(MainTabHost)?.navBar ?? null;
            if (nav?.isValid) out.push(nav);
        }
        return out;
    }

    private dialogHudNodes(): Node[] {
        const out: Node[] = [];
        const canvas = this.canvas;
        if (canvas?.isValid) {
            const nav = canvas.getComponentInChildren(MainTabHost)?.navBar ?? null;
            if (nav?.isValid) out.push(nav);
        }
        const refs = this.hudRefs;
        for (const node of [refs?.topHud ?? null, refs?.bottomHud ?? null, refs?.beginGame ?? null]) {
            if (node?.isValid) out.push(node);
        }
        return out;
    }
}
