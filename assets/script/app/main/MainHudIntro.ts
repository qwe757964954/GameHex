import { _decorator, Component, Node, UIOpacity, Vec3, Widget } from 'cc';
import { uiMotionEase, UIMotionEasing } from '../../framework/ui/UIMotion';
import {
    MAIN_HUD_INTRO_PLAN,
    mainHudIntroProgress,
    mainHudIntroTotalSeconds,
} from './MainHudMotion';

const { ccclass, property } = _decorator;

const HUD_INTRO_EASING = UIMotionEasing.OutCubic;

const MAIN_HUD_INTRO_HOLD_SECONDS = 2.5;

interface IResolvedHudIntroItem {
    readonly node: Node;
    readonly opacity: UIOpacity;
    readonly widget: Widget;
    readonly delay: number;
    readonly seconds: number;
    readonly offsetY: number;
    readonly scaleFrom: number;
    readonly baseScale: Vec3;
}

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

    private armed = false;
    private settled = false;
    private holdTimer: (() => void) | null = null;

    prepare(): void {
        if (this.settled) return;
        this.stop();
        this.collect();
        if (this.items.length === 0) return;
        try {
            this.apply(0);
            this.holdTimer = (): void => { this.releaseOnTimeout(); };
            this.scheduleOnce(this.holdTimer, MAIN_HUD_INTRO_HOLD_SECONDS);
        } catch (error) {
            console.warn('[MainHudIntro] 入场预备失败，按「照常显示」处理', error);
            this.stop();
            return;
        }
        this.armed = true;
    }

    play(): void {
        if (this.settled) return;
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
            this.apply(0);
            this.unschedule(this.step);
            this.schedule(this.step, 0);
        } catch (error) {
            console.warn('[MainHudIntro] 入场启动失败，按无动画处理', error);
            this.stop();
        }
    }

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

    private readonly step = (): void => {
        if (!this.running) {
            this.unschedule(this.step);
            return;
        }
        const elapsed = Date.now() / 1000 - this.startedAt;
        try {
            this.apply(elapsed);
        } catch (error) {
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

    private restore(): void {
        for (const item of this.items) {
            if (!item.node.isValid) continue;
            item.opacity.opacity = 255;
            item.node.setScale(item.baseScale);
            item.widget.enabled = true;
            try {
                item.widget.updateAlignment();
            } catch (error) {
                console.warn('[MainHudIntro] 收尾对齐失败，交给下一帧重排', error);
            }
        }
    }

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
