/**
 * 「回到章节地图」时各模块的平滑入场：模块与组件引用由 `ArenaRoot.prefab` 绑定，
 * 这里只负责入场时序、逐帧姿态和收尾复位。
 *
 * 节奏表与进度公式在 MainHudMotion；触发点取 MainTerritoryMap 首帧就绪的 presented，不是 onLoad。
 * 不建 tween（页面每次切 tab 重建，tween 会在节点停用后继续跑）；收尾必须逐项复位，不能留半透明。
 *
 * 🔴 位置的唯一写入口是这里：TopHud / BottomHud 的 Widget 是 ALWAYS，每帧 AFTER_UPDATE 都会
 * 按落点重算位置，入场写下的偏移在绘制前就被抹平。所以入场期间把模块的 Widget 关掉，
 * 每帧手动 `updateAlignment()` 取「当前父级尺寸下的落点」再叠本帧偏移；长屏撑高后落点会变，
 * 收尾与兜底都读布局当前值，不写挂载时的旧快照。
 */

import { _decorator, Component, Node, UIOpacity, Vec3, Widget } from 'cc';
import { uiMotionEase, UIMotionEasing } from '../../framework/ui/UIMotion';
import {
    MAIN_HUD_INTRO_PLAN,
    mainHudIntroProgress,
    mainHudIntroTotalSeconds,
} from './MainHudMotion';

const { ccclass, property } = _decorator;

/** 入场用的缓动：统一 `out-cubic`（到位快、收尾稳，与 HUD 的「落位感」一致）。 */
const HUD_INTRO_EASING = UIMotionEasing.OutCubic;

/** 挂载后最多等这么久地图就绪；超时直接放出 HUD 并放弃本轮入场。 */
const MAIN_HUD_INTRO_HOLD_SECONDS = 2.5;

interface IResolvedHudIntroItem {
    readonly node: Node;
    readonly opacity: UIOpacity;
    /** 入场期间被关掉的布局组件，收尾要交还并重新对齐。 */
    readonly widget: Widget;
    readonly delay: number;
    readonly seconds: number;
    readonly offsetY: number;
    readonly scaleFrom: number;
    readonly baseScale: Vec3;
}

/**
 * 入场播放器（挂在 `ArenaRoot`，与 `MainPage` 同节点）：只认 prefab 里按
 * `MAIN_HUD_INTRO_PLAN` 顺序绑好的模块，加模块改 prefab 与节奏表，不改播放逻辑。
 */
@ccclass('MainHudIntroPlayer')
export class MainHudIntroPlayer extends Component {
    @property({ type: [Node], tooltip: '按 MAIN_HUD_INTRO_PLAN 顺序绑定的入场模块' })
    targets: Node[] = [];

    @property({ type: [UIOpacity], tooltip: '与 targets 一一对应：入场淡入用的透明度组件' })
    opacities: UIOpacity[] = [];

    @property({ type: [Widget], tooltip: '与 targets 一一对应：入场期间由播放器接管位置' })
    widgets: Widget[] = [];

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
     * 页面挂上就先摆好「未入场」的起始姿态，等 {@link play} 起表。
     * 地图就绪是异步的，切 tab 回来时页面已显示一段空场景；等 presented 才藏会把
     * 已静止的 HUD 一把藏掉，画面跳一下。代价是加载期只剩地图底图。
     * 兜底：超过 MAIN_HUD_INTRO_HOLD_SECONDS 直接放出 HUD 并放弃动画。
     */
    prepare(): void {
        // 已经了结过：再摆起始姿态会变成「先动一下再等」。
        if (this.settled) return;
        this.stop();
        this.collect();
        if (this.items.length === 0) return;
        try {
            this.apply(0);
            this.holdTimer = (): void => { this.releaseOnTimeout(); };
            this.scheduleOnce(this.holdTimer, MAIN_HUD_INTRO_HOLD_SECONDS);
        } catch (error) {
            // 藏到一半失败：必须把 HUD 放回去，不能留个透明页面等超时。
            console.warn('[MainHudIntro] 入场预备失败，按「照常显示」处理', error);
            this.stop();
            return;
        }
        this.armed = true;
    }

    /**
     * 起表；prepare 过就沿用挂载时抓的基准，只把期间新亮出来的模块补进来。
     * 每实例只播一次：重复的 presented 不许把 HUD 再推开一次。
     */
    play(): void {
        if (this.settled) return;
        // 没预备过（测试桩 / 预览）：先清掉可能残留的接管再从头抓。
        if (!this.armed) this.stop();
        this.armed = false;
        this.cancelHold();
        this.collect();
        if (this.items.length === 0) return;
        this.settled = true;
        this.startedAt = Date.now() / 1000;
        this.totalSeconds = mainHudIntroTotalSeconds();
        this.running = true;
        try {
            // 先落起始帧，避免原样渲染一帧再跳到透明。
            this.apply(0);
            this.unschedule(this.step);
            this.schedule(this.step, 0);
        } catch (error) {
            // 起始帧或调度失败也要复位：否则 HUD 会停在起始帧的透明态，直到页面禁用。
            console.warn('[MainHudIntro] 入场启动失败，按无动画处理', error);
            this.stop();
        }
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

    /** 立刻中止并复位（`onDisable` / `onDestroy` / 重播前 / 启动失败）。 */
    private stop(): void {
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
        try {
            this.apply(elapsed);
        } catch (error) {
            // 中途抛异常同样要收干净，不能把半透明的 HUD 留在屏幕上。
            console.warn('[MainHudIntro] 入场中断，直接复位', error);
            this.stop();
            return;
        }
        if (elapsed < this.totalSeconds) return;
        this.finish();
    };

    private apply(elapsed: number): void {
        for (const item of this.items) {
            if (!item.node.isValid) continue;
            const progress = mainHudIntroProgress(item.delay, item.seconds, elapsed);
            const eased = uiMotionEase(HUD_INTRO_EASING, progress);
            item.opacity.opacity = Math.round(Math.max(0, Math.min(1, eased)) * 255);
            const scale = item.scaleFrom + (1 - item.scaleFrom) * eased;
            item.node.setScale(item.baseScale.x * scale, item.baseScale.y * scale, item.baseScale.z);
            this.placeAt(item, item.offsetY * (1 - eased));
        }
    }

    /** 位置 = 布局按当前父级尺寸算出的落点 + 本帧入场偏移（`offsetY = 0` 时就是落点本身）。 */
    private placeAt(item: IResolvedHudIntroItem, offsetY: number): void {
        item.widget.updateAlignment();
        const position = item.node.position;
        item.node.setPosition(position.x, position.y + offsetY, position.z);
    }

    private finish(): void {
        this.running = false;
        this.armed = false;
        this.settled = true;
        this.unschedule(this.step);
        this.restore();
        this.items.length = 0;
    }

    /**
     * 逐项交还静止姿态：透明度 255 / 原始缩放 / 布局当前落点。
     * 顺序不能反：先写透明度与缩放、再把 Widget 打开，对齐失败也不影响「HUD 已经可见」。
     */
    private restore(): void {
        for (const item of this.items) {
            if (!item.node.isValid) continue;
            item.opacity.opacity = 255;
            item.node.setScale(item.baseScale);
            item.widget.enabled = true;
            try {
                item.widget.updateAlignment();
            } catch (error) {
                // 已经可见了；这一发失败就交给下一帧引擎自己重排。
                console.warn('[MainHudIntro] 收尾对齐失败，交给下一帧重排', error);
            }
        }
    }

    /**
     * 按 prefab 的绑定顺序收集当前在场的模块；收起的（未解锁 / 宝箱栏默认收起）不碰，
     * 它们自己会播生成动画，抢着淡入会先虚一下再弹出来。
     * 收集即接管位置：Widget 暂时关掉，播放期间只有 {@link placeAt} 能写位置。
     */
    private collect(): void {
        for (let index = 0; index < MAIN_HUD_INTRO_PLAN.length; index += 1) {
            const node = this.targets[index];
            if (!node.isValid || !node.activeInHierarchy) continue;
            if (this.items.some((item) => item.node === node)) continue;
            const entry = MAIN_HUD_INTRO_PLAN[index];
            const widget = this.widgets[index];
            widget.enabled = false;
            const scale = node.scale;
            this.items.push({
                node,
                opacity: this.opacities[index],
                widget,
                delay: Math.max(0, entry.delay),
                seconds: Math.max(0, entry.seconds),
                offsetY: entry.offsetY,
                scaleFrom: Math.max(0.05, entry.scaleFrom),
                baseScale: new Vec3(scale.x, scale.y, scale.z),
            });
        }
    }
}
