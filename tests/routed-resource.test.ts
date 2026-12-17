import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { AssetPriority } from '../assets/script/core/asset/AssetService';
import { ResourceScope } from '../assets/script/core/asset/ResourceScope';

function load(path: string, dependencies: Record<string, unknown>) {
    const context = { exports: {} as any, console: { warn() {} }, require: (name: string) => {
        assert.ok(name in dependencies, name); return dependencies[name];
    } };
    runInNewContext(ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
    } }).outputText, context); return context.exports;
}

/** 真实 BundleCatalog（core 纯 TS）：icons/card → main-pages、image/store → main-pages、config/x → resources。 */
const BundleCatalog = load('assets/script/core/asset/BundleCatalog.ts', {});
const ResourceLoadQueue = load('assets/script/core/asset/ResourceLoadQueue.ts', {});

class TestSpriteFrame {
    refs = 0;
    isValid = true;
    constructor(public path = '') {}
    addRef() { this.refs++; return this; }
    decRef() { this.refs--; return this; }
}

function loadSpriteFrames() {
    const requests: Array<{ path: string; options: { scope?: ResourceScope; bundle?: string } }> = [];
    const api = load('assets/script/app/common/SpriteFrameCache.ts', {
        cc: { SpriteFrame: TestSpriteFrame },
        '../ArtPaths': { spriteFramePathOf: (path: string) => path.endsWith('/spriteFrame') ? path : `${path}/spriteFrame` },
        '../../core/asset/AssetService': { AssetPriority },
        '../../core/asset/BundleCatalog': BundleCatalog,
        '../../core/asset/ResourceLoadQueue': ResourceLoadQueue,
    }) as typeof import('../assets/script/app/common/SpriteFrameCache');
    const assets = {
        load: async (path: string, _type: unknown, options: { scope?: ResourceScope; bundle?: string }) => {
            requests.push({ path, options });
            const frame = new TestSpriteFrame(path);
            options.scope?.defer(() => frame.decRef());
            frame.addRef();
            return frame;
        },
    };
    return { api, assets, requests };
}

test('会话美术入口经绑定的 AssetService 路由，作用域释放后缓存清空', async () => {
    const { api, assets, requests } = loadSpriteFrames();
    const scope = new ResourceScope('session');
    const release = api.bindSessionSpriteFrameSource(assets as never, scope);
    const cache = api.createSessionSpriteFrameCache('Probe');
    const frame = await cache.load('icons/card/yx_zhiye_ss');
    assert.ok(frame);
    assert.deepEqual(requests.map((request) => request.path), ['icons/card/yx_zhiye_ss/spriteFrame']);
    assert.equal(requests[0].options.scope, scope);
    assert.equal(requests[0].options.bundle, 'main-pages');
    assert.equal((requests[0].options as { priority?: number }).priority, AssetPriority.Foreground);
    assert.equal(cache.peek('icons/card/yx_zhiye_ss'), frame);
    assert.equal(await cache.load('icons/card/yx_zhiye_ss/spriteFrame'), frame);
    assert.equal(requests.length, 1, '同图重复请求命中缓存');
    scope.dispose();
    assert.equal(cache.peek('icons/card/yx_zhiye_ss'), null);
    assert.equal(await cache.load('icons/card/yx_zhiye_ss'), null);
    assert.equal((frame as unknown as TestSpriteFrame).refs, 0);
    release();
});

test('未绑定会话时静态缓存入口安全降级，不直接绕过调度访问引擎资源', async () => {
    const { api } = loadSpriteFrames();
    const cache = api.createSessionSpriteFrameCache('Probe');
    assert.equal(await cache.load('icons/card/none'), null);
});

const SESSION_ART_MODULES = [
    'assets/script/app/HeadArt.ts',
    'assets/script/app/card/CardLineupIcons.ts',
    'assets/script/app/common/RedDotArt.ts',
    'assets/script/app/common/RewardItemArt.ts',
    'assets/script/app/itemdetail/ItemDetailArtLoader.ts',
    'assets/script/app/main/MainEntranceList.ts',
    'assets/script/app/main/MainResBarArt.ts',
    'assets/script/app/role/RoleArtLoader.ts',
    'assets/script/app/store/StoreArt.ts',
];

test('存量静态美术入口全部走会话缓存，不再存在 RoutedResource 旁路', () => {
    for (const file of SESSION_ART_MODULES) {
        const source = readFileSync(file, 'utf8');
        assert.match(source, /createSessionSpriteFrameCache\s*\(/, `${file} 必须使用会话绑定的缓存入口`);
    }
    const found: string[] = [];
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const file = `${dir}/${entry.name}`;
            if (entry.isDirectory()) { walk(file); continue; }
            if (!entry.name.endsWith('.ts')) continue;
            const source = readFileSync(file, 'utf8');
            if (/from ['"][^'"]*RoutedResource['"]/.test(source)
                || /createRoutedSpriteFrameCache\s*\(/.test(source)
                || /routedLoad\s*\(/.test(source)) found.push(file);
        }
    };
    walk('assets/script');
    assert.deepEqual(found, [], '新代码统一走 AssetService/会话绑定缓存，禁止回退到旁路加载');
});

test('app 业务代码禁止新增 resources.load / assetManager 直连，独立调试舞台白名单除外', () => {
    // 独立 TestKapai 调试场景不经过 ProcedureBootstrap，可在编辑器里脱离游戏上下文直接运行。
    const allowed = new Set([
        'assets/script/app/zcds/ui/TestKapaiView.ts',
        'assets/script/app/zcds/ui/ZCTestKapaiStage.ts',
    ]);
    const violations: string[] = [];
    const walk = (dir: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            const file = `${dir}/${entry.name}`;
            if (entry.isDirectory()) { walk(file); continue; }
            if (!entry.name.endsWith('.ts') || allowed.has(file)) continue;
            const sourceFile = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
            const visit = (node: ts.Node): void => {
                if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
                    const receiver = node.expression.expression.getText(sourceFile);
                    const method = node.expression.name.text;
                    const forbidden = (receiver === 'resources' && (method === 'load' || method === 'loadDir'))
                        || (receiver === 'assetManager' && (method === 'loadBundle' || method === 'loadAny' || method === 'preloadAny'));
                    if (forbidden) {
                        const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
                        violations.push(`${file}:${line} ${receiver}.${method}`);
                    }
                }
                ts.forEachChild(node, visit);
            };
            visit(sourceFile);
        }
    };
    walk('assets/script/app');
    assert.deepEqual(violations, [], '业务代码必须经 AssetService/作用域加载；基础设施与调试场景按白名单保留');
});