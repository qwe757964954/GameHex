import { ProcedureBase, type ProcedurePreloadContext } from '../../framework/procedure/ProcedureBase';
import { MatchingComposition } from '../bootstrap/matching/MatchingComposition';
import type { IMatchingEntryParams } from '../matching/MatchTypes';

export class ProcedureMatching extends ProcedureBase {
    public static __cname = 'ProcedureMatching';
    private composition: MatchingComposition | null = null;
    async onPreload(params?: IMatchingEntryParams, context?: ProcedurePreloadContext): Promise<void> {
        if (!context) throw new Error('匹配流程缺少 ProcedurePreloadContext');
        this.disposeComposition();
        const composition = new MatchingComposition({ assets: this.assets, configs: this.configs, sessionAssets: this.sessionAssets }, this.host);
        this.composition = composition;
        await composition.preload(context, params);
    }
    onEnter(params?: IMatchingEntryParams): void {
        if (!this.composition) throw new Error('匹配流程尚未预加载');
        this.composition.mount(params);
    }
    onUpdate(elapseSeconds: number): void {
        this.composition?.advanceTime(elapseSeconds);
    }
    onPreloadCancelled(): void { this.disposeComposition(); }
    onLeave(): void { this.disposeComposition(); this.releaseResourceScope(); }
    protected onDestroy(): void { this.disposeComposition(); super.onDestroy(); }
    private disposeComposition(): void { this.composition?.dispose(); this.composition = null; }
}
