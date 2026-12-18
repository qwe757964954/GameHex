import { ProcedureBase, type ProcedurePreloadContext } from '../../framework/procedure/ProcedureBase';
import { PostLoginComposition } from '../bootstrap/login/PostLoginComposition';

export class ProcedurePostLogin extends ProcedureBase {
    public static __cname = 'ProcedurePostLogin';
    private composition: PostLoginComposition | null = null;
    async onPreload(_params?: unknown, context?: ProcedurePreloadContext): Promise<void> {
        if (!context) throw new Error('登录后加载缺少 ProcedurePreloadContext');
        this.disposeComposition();
        const composition = new PostLoginComposition({ assets: this.assets, configs: this.configs, sessionAssets: this.sessionAssets }, this.host);
        this.composition = composition;
        await composition.preload(context);
    }
    onEnter(params?: unknown): void {
        if (!this.composition) throw new Error('登录后加载流程尚未预加载');
        this.composition.mount(params);
    }
    onPreloadCancelled(): void { this.disposeComposition(); }
    onLeave(): void {
        try {
            const composition = this.composition;
            if (composition) composition.leave();
        } finally {
            this.composition = null;
            this.releaseResourceScope();
        }
    }
    protected onDestroy(): void { this.disposeComposition(); super.onDestroy(); }
    private disposeComposition(): void { this.composition?.dispose(); this.composition = null; }
}
