import { ToolSet } from '../../framework/utils/Toolset';
import { RedDot } from '../common/RedDot';
import { normalizeRedDotCount, RED_DOT_TYPE_ORDINARY, RedDotType } from '../common/RedDotState';

type ScriptHandler = ReturnType<ToolSet['AddScriptListener']>;

export class RdExprBinding {
    private expr = '';
    private toolSet: ToolSet | null = null;
    private handler: ScriptHandler | null = null;

    private latest = 0;

    private gate: ((value: number) => number) | null = null;

    private readonly onExprValue = (value: unknown): void => {
        if (!this.redDot.isValid) return;
        this.latest = normalizeRedDotCount(value as number);
        this.refresh();
    };

    constructor(
        private readonly redDot: RedDot,
        private type: RedDotType = RED_DOT_TYPE_ORDINARY,
    ) {}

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

    setGate(gate: ((value: number) => number) | null): void {
        this.gate = gate;
        this.refresh();
    }

    refresh(): void {
        const redDot = this.redDot;
        if (!redDot.isValid) return;
        redDot.setRedDot(this.gate ? this.gate(this.latest) : this.latest, this.type);
    }

    bind(expr: string | null | undefined): boolean {
        this.unbind();

        const redDot = this.redDot;
        if (!redDot.isValid) {
            console.warn('[RdExprBinding] 红点组件已销毁 / 未装配，跳过绑定');
            return false;
        }

        if (!expr) {
            this.latest = 0;
            redDot.setRedDot(0, this.type);
            return false;
        }

        const toolSet = ToolSet.createToolSet();
        this.toolSet = toolSet;
        this.expr = expr;
        try {
            const bound = toolSet.AddScriptListener(expr, this.onExprValue, redDot);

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
            this.refresh();
            ToolSet.destroyToolSet(toolSet);
            throw error;
        }
    }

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
        this.refresh();
    }
}