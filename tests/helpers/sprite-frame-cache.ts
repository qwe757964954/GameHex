import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as ts from 'typescript';
import * as ArtPaths from '../../assets/script/app/ArtPaths';
import * as BundleCatalog from '../../assets/script/core/asset/BundleCatalog';
import { AssetPriority } from '../../assets/script/core/asset/AssetService';
import * as MatchingResourcePlan from '../../assets/script/app/matching/MatchingResourcePlan';
import { ResourceScope } from '../../assets/script/core/asset/ResourceScope';

export class TestSpriteFrame {
    refs = 0;
    isValid = true;
    addRef() { this.refs++; return this; }
    decRef() { this.refs--; return this; }
    destroy() { this.isValid = false; }
}

export function loadSpriteFrameCacheWithSession(load?: (path: string, type: unknown, done: (error: Error | null, frame: TestSpriteFrame | null) => void) => void) {
    const exports = {};
    const dependencies: Record<string, unknown> = {
        cc: { SpriteFrame: TestSpriteFrame },
        '../ArtPaths': ArtPaths,
        '../../core/asset/AssetService': { AssetPriority },
        '../../core/asset/BundleCatalog': BundleCatalog,
        '../../core/asset/ResourceLoadQueue': { isResourceLoadCancelled: (error: unknown) => error instanceof Error && error.name === 'ResourceLoadCancelledError' },
    };
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/common/SpriteFrameCache.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, console: { warn() {} }, require(name: string) {
        if (name in dependencies) return dependencies[name];
        throw new Error(`Unexpected dependency: ${name}`);
    } });
    const scope = new ResourceScope('sprite-frame-cache-test');
    const assets = {
        load: (path: string, type: unknown, options?: { scope?: ResourceScope }) => new Promise<TestSpriteFrame | null>((resolve, reject) => {
            if (!load) { resolve(null); return; }
            load(path, type, (error, frame) => {
                if (error) { reject(error); return; }
                if (frame && options?.scope && !options.scope.disposed) {
                    frame.addRef();
                    options.scope.defer(() => frame.decRef());
                }
                resolve(frame);
            });
        }),
    };
    const api = exports as typeof import('../../assets/script/app/common/SpriteFrameCache');
    api.bindSessionSpriteFrameSource(assets as never, scope);
    return { api, scope, disposeSession: () => scope.dispose() };
}

export function loadSpriteFrameCache(load?: (path: string, type: unknown, done: (error: Error | null, frame: TestSpriteFrame | null) => void) => void) {
    return loadSpriteFrameCacheWithSession(load).api;
}

export function loadMatchIcons() {
    const exports = {};
    runInNewContext(ts.transpileModule(readFileSync('assets/script/app/matching/MatchIcons.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, { exports, require(name: string) {
        if (name === '../common/SpriteFrameCache') return loadSpriteFrameCache();
        if (name === '../ArtPaths') return ArtPaths;
        if (name === './MatchingResourcePlan') return MatchingResourcePlan;
        throw new Error(`Unexpected dependency: ${name}`);
    } });
    return exports as typeof import('../../assets/script/app/matching/MatchIcons');
}