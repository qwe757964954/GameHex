export class ResourceScope {
    private releases: Array<() => void> = [];
    private _disposed = false;

    constructor(public readonly name: string) {}

    get disposed(): boolean {
        return this._disposed;
    }

    defer(release: () => void): () => void {
        if (this._disposed) {
            release();
            return () => {};
        }
        const registered = () => release();
        this.releases.push(registered);
        return () => {
            const index = this.releases.indexOf(registered);
            if (index >= 0) this.releases.splice(index, 1);
        };
    }

    dispose(): void {
        if (this._disposed) return;
        this._disposed = true;
        const releases = this.releases.splice(0);
        for (let i = releases.length - 1; i >= 0; i--) {
            try {
                releases[i]();
            } catch (error) {
                console.error(`[ResourceScope:${this.name}] 释放资源失败`, error);
            }
        }
    }
}
