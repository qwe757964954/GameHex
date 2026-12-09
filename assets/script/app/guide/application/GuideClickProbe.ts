/**
 * 新手引导「点了没反应」的点击链路探针（用户 2026-12-08）。
 *
 * 一次点击要穿过五道门才可能推进引导，每一道都有静默失败的可能：
 *
 * | # | 环节 | 静默失败的表现 |
 * |---|------|----------------|
 * | ① | 全局触摸 `input.TOUCH_END` | 根本没点到游戏（黑边 / 别的层） |
 * | ② | 引导层：`Blocker` / 遮罩块 / 孔上 catcher | 被吃掉，地图一行日志都没有 |
 * | ③ | 地图视图 `sendIntent` | 节点没收到 CLICK（被别的接收层盖住） |
 * | ④ | `TerritoryController.onIntent` | 收到意图但 `selectSite` 拒了（银币 / 锁定） |
 * | ⑤ | `GuideController.notify` | 上报了 cond，但与当前步 `completeCond` 不等 |
 *
 * 五个点各打一条带 {@link GUIDE_CLICK_TAG} 的单行日志；控制台过滤 `guide-click`
 * 就能看出断在第几环，不必再靠猜。
 *
 * 纯日志、无副作用、无 `cc` 依赖（可进单测沙盒）。关掉：`setGuideClickProbeEnabled(false)`。
 */

/** 控制台过滤词。所有探针日志都以它开头。 */
export const GUIDE_CLICK_TAG = '[guide-click]';

let probeEnabled = true;
/** 最近一次全局触摸的 UI 坐标：节点层回调拿不到坐标时用它对齐「点在哪 vs 孔在哪」。 */
let lastTouchUI: { readonly x: number; readonly y: number } | null = null;
/** `traceOnce` 已经打过的 key，避免每帧重复。 */
const tracedOnce = new Set<string>();

/** 总开关。排查完可整体关掉，不用逐处删日志。 */
export function setGuideClickProbeEnabled(on: boolean): void {
    probeEnabled = on;
    if (!on) tracedOnce.clear();
}

export function isGuideClickProbeEnabled(): boolean {
    return probeEnabled;
}

/** 全局触摸先把坐标记下来（节点层回调只有 Button，没有触摸点）。 */
export function noteGuideClickTouch(x: number, y: number): void {
    if (Number.isFinite(x) && Number.isFinite(y)) lastTouchUI = { x: Math.round(x), y: Math.round(y) };
}

export function lastGuideClickTouch(): { readonly x: number; readonly y: number } | null {
    return lastTouchUI;
}

function formatFields(fields: Readonly<Record<string, string | number | boolean | null | undefined>>): string {
    const parts: string[] = [];
    for (const key of Object.keys(fields)) {
        const value = fields[key];
        if (value === undefined || value === '') continue;
        parts.push(`${key}=${typeof value === 'number' ? Math.round(value * 100) / 100 : value}`);
    }
    return parts.length > 0 ? ` · ${parts.join(' · ')}` : '';
}

/** 打一条链路日志。`stage` 用短词：`touch` / `blocker` / `mask` / `catcher` / `intent` / `complete`。 */
export function guideClickTrace(stage: string,
    fields: Readonly<Record<string, string | number | boolean | null | undefined>> = {}): void {
    if (!probeEnabled) return;
    const touch = lastTouchUI;
    const at = touch ? { ui: `${touch.x},${touch.y}` } : {};
    console.log(`${GUIDE_CLICK_TAG} ${stage}${formatFields({ ...at, ...fields })}`);
}

/**
 * 同一条只打一次。给「每次点击都会重复」的判定失败用（`notify` 落空、焦点解析不出）。
 */
export function guideClickTraceOnce(key: string, stage: string,
    fields: Readonly<Record<string, string | number | boolean | null | undefined>> = {}): void {
    if (!probeEnabled || tracedOnce.has(key)) return;
    tracedOnce.add(key);
    guideClickTrace(stage, fields);
}

/** 世界矩形缩写，给孔位 / 遮罩块的日志用。 */
export function rectBrief(rect: { x: number; y: number; width: number; height: number } | null | undefined): string {
    if (!rect) return '-';
    const r = (v: number): number => Math.round(v);
    return `${r(rect.x)},${r(rect.y)} ${r(rect.width)}x${r(rect.height)}`;
}
