/**
 * 「回到章节地图」时各模块的平滑入场：按节点名找模块，逐帧写 UIOpacity / 缩放 / 位置。
 * 节奏表与进度公式在 MainHudMotion；触发点取 MainTerritoryMap 首帧就绪的 presented，不是 onLoad。
 * 不建 tween（页面每次切 tab 重建，tween 会在节点停用后继续跑）；收尾必须逐项复位，不能留半透明。
 */

import { _decorator, Component, Node, UIOpacity, Vec3, Widget } from 'cc';
import { uiMotionEase, UIMotionEasing } from '../../framework/ui/UIMotion';
import {
    MAIN_HUD_INTRO_PLAN,
    mainHudIntroProgress,
    mainHudIntroTotalSeconds,
    type IMainHudIntroPlanItem,
} from './MainHudMotion';

const { ccclass } = _decorator;

/** 入场用的缓动：统一 `out-cubic`（到位快、收尾稳，与 HUD 的「落位感」一致）。 */
const HUD_INTRO_EASING = UIMotionEasing.OutCubic;

/** 挂载后最多等这么久地图就绪；超时直接放出 HUD 并放弃本轮入场。 */
const MAIN_HUD_INTRO_HOLD_SECONDS = 2.5;

interface IResolvedHudIntroItem {
    readonly node: Node;
    readonly delay: number;
    readonly seconds: number;
    readonly offsetY: number;
    readonly scaleFrom: number;
    readonly opacity: UIOpacity | null;
    /**
     * 位置由布局系统（`Widget`）决定的模块：入场每一帧都问它「现在的落点」，
     * 而不是用 {@link basePosition}。取不到对齐能力时退化成 `null`（只用快照）。
     */
    widget: Widget | null;
    /** 静止状态的位置 / 缩放：收尾与打断时都回到这里（`widget` 为 null 时的唯一来源）。 */
    readonly basePosition: Vec3;
    readonly baseScale: Vec3;
}

/**
 * 入场播放器（运行时挂页面根节点，不落 prefab）；只认 ArenaRoot 的直接子节点名，
 * 加模块不用改本文件。
 */
@ccclass('MainHudIntroPlayer')
export class MainHudIntroPlayer extends Component {
    private readonly items: IResolvedHudIntroItem[] = [];
    private startedAt = 0;
    private totalSeconds = 0;
    private running = false;

    /** 已经摆好起始姿态、等地图就绪就起表（见 {@link prepare}）。 */
    private armed = false;
    /** 入场已了结（播完 / 超时）；之后再收到 presented 什么都不做，否则玩家看到「先跳一下」。 */
    private settled = false;
    /** 挂载等待的兜底计时（到了还没等到地图就绪 ⇒ 直接把 HUD 放出来）。 */
    private holdTimer: (() => void) | null = null;

    /**
     * 页面挂上就先摆好「未入场」的起始姿态，等 play 起表。
     * 地图就绪是异步的，切 tab 回来时页面已显示一段空场景；等 presented 才 apply(0) 会把
     * 已静止的 HUD 一把推回起始位，画面跳一下。代价是加载期只剩地图底图。
     * 兜底：超过 MAIN_HUD_INTRO_HOLD_SECONDS 直接放出 HUD 并放弃动画。
     */
    prepare(plan: readonly IMainHudIntroPlanItem[] = MAIN_HUD_INTRO_PLAN): boolean {
        // 已经了结过：再摆起始姿态会变成「先动一下再等」。
        if (this.settled) return false;
        this.stop();
        for (const entry of plan) {
            const node = this.node.getChildByName(entry.name);
            // 与 play 同口径：未解锁 / 收起的模块不碰。
            if (!node || !node.isValid || !node.activeInHierarchy) continue;
            this.items.push(this.resolveItem(node, entry));
        }
        if (this.items.length === 0) return false;
        // 基准位置已抓完，这里落起始帧安全。
        this.apply(0);
        this.armed = true;
        this.holdTimer = (): void => { this.releaseOnTimeout(); };
        this.scheduleOnce(this.holdTimer, MAIN_HUD_INTRO_HOLD_SECONDS);
        return true;
    }

    /**
     * 起播；返回是否真的播上。prepare 过就只起表（基准沿用挂载时抓的）；
     * 已 settled 直接 false；都没走过（测试桩 / 预览）现抓现摆。
     */
    play(plan: readonly IMainHudIntroPlanItem[] = MAIN_HUD_INTRO_PLAN): boolean {
        if (this.settled) return false;
        if (this.armed) {
            this.armed = false;
            this.cancelHold();
            // 挂载时被门禁挡掉、现在亮出来的模块：现抓现摆（从未摆过，位置即基准）。
            for (const entry of plan) {
                const node = this.node.getChildByName(entry.name);
                if (!node || !node.isValid || !node.activeInHierarchy) continue;
                if (this.items.some((item) => item.node === node)) continue;
                this.items.push(this.resolveItem(node, entry));
            }
            if (this.items.length === 0) return false;
            this.startedAt = Date.now() / 1000;
            this.totalSeconds = mainHudIntroTotalSeconds(plan);
            this.running = true;
            // 这一页的入场只有这一次，重复 presented 不重播。
            this.settled = true;
            // 补进来的模块立刻落起始帧，否则先闪一帧全不透明。
            this.apply(0);
            this.unschedule(this.step);
            this.schedule(this.step, 0);
            return true;
        }
        this.stop();
        for (const entry of plan) {
            const node = this.node.getChildByName(entry.name);
            // 未解锁 / 收起的模块跳过：它们自己会播生成动画，抢着淡入会先虚一下再弹出来。
            if (!node || !node.isValid || !node.activeInHierarchy) continue;
            this.items.push(this.resolveItem(node, entry));
        }
        if (this.items.length === 0) return false;
        this.startedAt = Date.now() / 1000;
        this.totalSeconds = mainHudIntroTotalSeconds(plan);
        this.running = true;
        // 老口径：这一次就是本页入场，记上账。
        this.settled = true;
        // 先落起始帧，避免原样渲染一帧再跳到透明。
        this.apply(0);
        this.unschedule(this.step);
        this.schedule(this.step, 0);
        return true;
    }

    /** 等太久了：直接把 HUD 放出来，并**放弃**这一轮入场（见 {@link prepare}）。 */
    private releaseOnTimeout(): void {
        this.holdTimer = null;
        if (!this.armed) return;
        this.armed = false;
        this.settled = true;
        this.restore();
        this.items.length = 0;
    }

    private cancelHold(): void {
        if (!this.holdTimer) return;
        try {
            this.unschedule(this.holdTimer);
        } catch (error) {
            console.warn('[MainHudIntro] 取消失效兜底计时失败', error);
        }
        this.holdTimer = null;
    }

    /** 立刻中止并复位（`onDisable` / `onDestroy` / 重播前）。 */
    stop(): void {
        this.running = false;
        this.armed = false;
        this.cancelHold();
        if (this.items.length === 0) return;
        try {
            this.unschedule(this.step);
        } catch (error) {
            console.warn('[MainHudIntro] 取消调度失败', error);
        }
        this.restore();
        this.items.length = 0;
    }

    onDisable(): void {
        this.stop();
    }

    onDestroy(): void {
        this.stop();
    }

    /** 入场的一帧（只在播放期间被调度）。 */
    private readonly step = (): void => {
        if (!this.running) {
            this.unschedule(this.step);
            return;
        }
        const elapsed = Date.now() / 1000 - this.startedAt;
        this.apply(elapsed);
        if (elapsed < this.totalSeconds) return;
        this.finish();
    };

    private apply(elapsed: number): void {
        for (const item of this.items) {
            if (!item.node.isValid) continue;
            const progress = mainHudIntroProgress(item.delay, item.seconds, elapsed);
            const eased = uiMotionEase(HUD_INTRO_EASING, progress);
            const scale = item.scaleFrom + (1 - item.scaleFrom) * eased;
            const offsetY = item.offsetY * (1 - eased);
            if (item.opacity && item.opacity.isValid) {
                item.opacity.opacity = Math.round(Math.max(0, Math.min(1, eased)) * 255);
            }
            item.node.setScale(item.baseScale.x * scale, item.baseScale.y * scale, item.baseScale.z);
            this.placeAt(item, offsetY);
        }
    }

    /**
     * 把模块摆到「静止位 + 本帧偏移」。
     *
     * 🔴 有 `Widget` 的模块**不能**写挂载时抓的快照：页面根（`ArenaRoot`）的 `Widget` 是 `ALWAYS`，
     * 它要到第一帧 `update()` 才把 prefab 的设计高 1280 撑到实际可见高（长屏 ≈1598）；
     * 而入场预备发生在同一帧更早的 `start()`，那拍量到的底栏还在「1280 的底边」，
     * 比真实底边高 `(可见高 − 1280) / 2`。收尾把这个数写回去，底栏就永远悬在导航栏上方一大截
     * （用户 2026-12-04：「新手引导结束，UI 适配会偏高」）。
     *
     * 所以这类模块每帧现问布局系统（`updateAlignment()` 按**当前**父级尺寸重算），
     * 再叠加本帧的入场偏移；`offsetY = 0` 时就是布局给的落点，天然不会过期。
     */
    private placeAt(item: IResolvedHudIntroItem, offsetY: number): void {
        const widget = item.widget;
        if (widget && widget.isValid && widget.enabled) {
            try {
                widget.updateAlignment();
                const position = item.node.position;
                item.node.setPosition(position.x, position.y + offsetY, position.z);
                return;
            } catch (error) {
                // 降级成快照并**摘掉**引用，否则每帧刷同一条日志。
                item.widget = null;
                console.warn('[MainHudIntro] Widget 重新对齐失败，该模块退回挂载时的快照', error);
            }
        }
        item.node.setPosition(item.basePosition.x, item.basePosition.y + offsetY, item.basePosition.z);
    }

    private finish(): void {
        this.running = false;
        this.armed = false;
        this.settled = true;
        this.unschedule(this.step);
        this.restore();
        this.items.length = 0;
    }

    /** 逐项写回基准值（透明度 255 / 布局落点 / 原始缩放）；`placeAt` 的偏移传 0。 */
    private restore(): void {
        for (const item of this.items) {
            if (!item.node.isValid) continue;
            if (item.opacity && item.opacity.isValid) item.opacity.opacity = 255;
            item.node.setScale(item.baseScale);
            this.placeAt(item, 0);
        }
    }

    private resolveItem(node: Node, entry: IMainHudIntroPlanItem): IResolvedHudIntroItem {
        const position = node.position;
        const scale = node.scale;
        return {
            node,
            delay: Math.max(0, entry.delay),
            seconds: Math.max(0, entry.seconds),
            offsetY: entry.offsetY,
            scaleFrom: Math.max(0.05, entry.scaleFrom),
            opacity: MainHudIntroPlayer.ensureOpacity(node),
            widget: MainHudIntroPlayer.alignedWidgetOf(node),
            basePosition: new Vec3(position.x, position.y, position.z),
            baseScale: new Vec3(scale.x, scale.y, scale.z),
        };
    }

    /** 取「位置由布局系统接管」的对齐组件；没有 / 被禁用 / 引擎桩里没这个类 ⇒ `null`。 */
    private static alignedWidgetOf(node: Node): Widget | null {
        if (typeof Widget !== 'function') return null;
        try {
            const widget = node.getComponent(Widget);
            return widget && widget.isValid && widget.enabled ? widget : null;
        } catch (error) {
            console.warn('[MainHudIntro] 读取 Widget 失败，该模块按快照落位', error);
            return null;
        }
    }

    /** 取（必要时补挂）`UIOpacity`。取不到就当「只做位移与缩放」。 */
    private static ensureOpacity(node: Node): UIOpacity | null {
        if (typeof UIOpacity !== 'function') return null;
        try {
            return node.getComponent(UIOpacity) ?? node.addComponent(UIOpacity);
        } catch (error) {
            console.warn('[MainHudIntro] 补挂 UIOpacity 失败，该模块只做位移 / 缩放', error);
            return null;
        }
    }
}

/**
 * 播一次「章节地图各模块入场」；异常只退化成「不动」，不影响页面。
 */
export function playMainHudIntro(root: Node | null): boolean {
    if (!root || !root.isValid) return false;
    if (typeof UIOpacity !== 'function') return false;
    try {
        const player = root.getComponent(MainHudIntroPlayer) ?? root.addComponent(MainHudIntroPlayer);
        return player.play();
    } catch (error) {
        console.warn('[MainHudIntro] 入场动画启动失败，按无动画处理', error);
        return false;
    }
}

/**
 * 页面挂上时先摆成未入场姿态，等 playMainHudIntro 起表；起播点异步，不能到那一刻才摆位。
 */
export function prepareMainHudIntro(root: Node | null): boolean {
    if (!root || !root.isValid) return false;
    if (typeof UIOpacity !== 'function') return false;
    try {
        const player = root.getComponent(MainHudIntroPlayer) ?? root.addComponent(MainHudIntroPlayer);
        return player.prepare();
    } catch (error) {
        console.warn('[MainHudIntro] 入场预备失败，按「照常显示」处理', error);
        return false;
    }
}
