/**
 * 表达式 → 红点组件的**绑定器**：把 `RdExprResolver` 算出来的表达式接到 `RedDot` 上。
 *
 * ## 一条绑定的生命周期
 * ```
 * bind(expr)
 *   → ToolSet.AddScriptListener(expr, cb, redDot)
 *       ├ ExprMgr.AddScriptRef(expr)        ← 表达式进引擎、开始被监听（引用计数 +1）
 *       ├ ExprMgr.AddScriptListener(...)    ← 值变化回调
 *       └ 立即用当前值回调一次               ← 首帧就有正确状态，不用等第一次变化
 *   → cb(value) → RedDot.setRedDot(value)
 *
 * unbind()
 *   → ToolSet.RemoveScriptListener(handler)
 *       ├ ExprMgr.RemoveScriptListener
 *       └ ExprMgr.RemoveScriptRef(expr)     ← 引用计数 -1，归零则表达式出引擎
 *   → ToolSet.destroyToolSet
 * ```
 *
 * ⚠️ **必须 `unbind()`** 的两种场合：
 * 1. 宿主销毁（界面关闭）—— 不解绑则表达式引擎里留着指向已销毁 `RedDot` 的回调，
 *    下次值变化就往死对象上写（`setRedDot` 里 `this.node.active` 会炸）；
 * 2. 虚拟列表条目复用 —— 同一个 `RedDot` 换绑到别的入口，不先解绑会两条回调打同一个红点。
 *
 * ## 与老端 `GObjRD` 的对应
 * | 老端 | 这里 |
 * |---|---|
 * | `AddRdExpr(toolSet, rdExer)` | `bind(expr)` |
 * | `AddSystem(toolSet, sys)` | 先 `resolveRdExpr(refId, rows)` 再 `bind` |
 * | `OnRDUpdate(rdNum, rdType?)` | 回调里的 `RedDot.setRedDot(value, type)` |
 * | `ToolSet.RemoveAllScriptListener()` | `unbind()` |
 */

import { ToolSet } from '../../framework/utils/Toolset';
import { RedDot } from '../common/RedDot';
import { normalizeRedDotCount, RED_DOT_TYPE_ORDINARY, RedDotType } from '../common/RedDotState';

/** `ToolSet.AddScriptListener` 的返回句柄类型。 */
type ScriptHandler = ReturnType<ToolSet['AddScriptListener']>;

export class RdExprBinding {
    /** 当前表达式（空串 = 未绑定）。 */
    private expr = '';
    private toolSet: ToolSet | null = null;
    private handler: ScriptHandler | null = null;
    /** 表达式最近一次算出的计数（`gate` 之前）；`refresh()` 拿它重写，别丢值。 */
    private latest = 0;
    /** 值闸：把引擎算出的计数换成真正显示的计数；`null` = 原样显示。见 `setGate`。 */
    private gate: ((value: number) => number) | null = null;

    /**
     * @param redDot 目标红点组件
     * @param type   红点形态。入口红点一般是**普通红点**（`RED_DOT_TYPE_ORDINARY`，
     *               老端 `RDType.ordinaryRedDot`）；要显示数字就传 `RED_DOT_TYPE_NUMBER`。
     *               每次表达式推送 / `refresh()` 都会带上该形态；中途换形态请调 `setType()`，
     *               不要绕过绑定器直接调 `RedDot.setRedDotType`，否则下一次推送会覆盖回来。
     */
    constructor(
        private readonly redDot: RedDot,
        private type: RedDotType = RED_DOT_TYPE_ORDINARY,
    ) {}

    /** 切换红点形态并立刻按最近一次的表达式值重写一遍。 */
    setType(type: RedDotType): void {
        this.type = type;
        this.refresh();
    }

    get currentExpr(): string {
        return this.expr;
    }

    get bound(): boolean {
        return this.toolSet !== null && this.handler !== null;
    }

    /**
     * 装 / 换 / 拆值闸：`value => 实际写进红点的计数`。
     *
     * 用途是让**外部状态**压住表达式 —— 典型是 `TabButton`：页签未解锁时右上角只留锁图标，
     * 红点必须收起（两个角标叠在一起看不清）。表达式本身还在算、值也没丢，解锁后 `refresh()`
     * 就能原样恢复，不需要解绑再重绑。
     *
     * 装上时立刻按最近一次的值重写一遍，否则要等下一次表达式变化才生效。
     */
    setGate(gate: ((value: number) => number) | null): void {
        this.gate = gate;
        this.refresh();
    }

    /**
     * 用最近一次的引擎值重写红点（闸门条件变了就调它）。
     * 没绑表达式时 `latest` 为 0 ⇒ 写 0，与「没配表达式 = 没有红点」同口径。
     */
    refresh(): void {
        const redDot = this.redDot;
        if (!redDot || !redDot.isValid) return;
        redDot.setRedDot(this.gate ? this.gate(this.latest) : this.latest, this.type);
    }

    /**
     * 绑定表达式。**会先解绑上一次**（幂等，可反复调用）。
     *
     * @returns 是否真的绑上了。`expr` 为空 / 红点已销毁 ⇒ 返回 `false` 并把红点收起。
     */
    bind(expr: string | null | undefined): boolean {
        this.unbind();

        const redDot = this.redDot;
        if (!redDot || !redDot.isValid) {
            console.warn('[RdExprBinding] 红点组件已销毁 / 未装配，跳过绑定');
            return false;
        }

        if (!expr) {
            // 没配表达式 = 这个入口没有红点（老端 AddRdExpr 的 else 分支也是直接 OnRDUpdate(0)）
            this.latest = 0;
            redDot.setRedDot(0);
            return false;
        }

        const toolSet = ToolSet.createToolSet();
        this.toolSet = toolSet;
        this.expr = expr;
        try {
            const bound = toolSet.AddScriptListener(
                expr,
                (value: unknown) => {
                    // 回调可能在解绑之前就被排进了事件队列，这里再判一次
                    if (!redDot.isValid) return;
                    this.latest = normalizeRedDotCount(value as number);
                    this.refresh();
                },
                redDot,
            );
            // 若同步首调期间外部重入 unbind()，立即回收刚注册的句柄
            if (this.toolSet !== toolSet) {
                toolSet.RemoveScriptListener(bound);
                ToolSet.destroyToolSet(toolSet);
                return false;
            }
            this.handler = bound;
            return true;
        } catch (error) {
            this.toolSet = null;
            this.handler = null;
            this.expr = '';
            this.latest = 0;
            ToolSet.destroyToolSet(toolSet);
            throw error;
        }
    }

    /** 解绑并释放表达式引用。可重复调用。 */
    unbind(): void {
        if (this.toolSet && this.handler) {
            this.toolSet.RemoveScriptListener(this.handler);
        }
        if (this.toolSet) {
            ToolSet.destroyToolSet(this.toolSet);
        }
        this.toolSet = null;
        this.handler = null;
        this.expr = '';
        this.latest = 0;
    }
}
