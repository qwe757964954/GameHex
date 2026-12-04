/**
 * `RefUtil.tryGetRefAll` 的可选读契约：配置未就绪时静默返回 undefined。
 *
 * 背景（2026-12-03 主界面首帧日志）：`pvpSkillPlan` 不在 `refSmallAll` 里，
 * 首帧快照读它时必然还没加载；走 `getRefAll` 会把正常未就绪打成
 * `配置还没有加载: pvpSkillPlan`。可选数据只能走静默读。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';

function loadRefUtil() {
    const errors: string[] = [];
    const record = (...args: unknown[]): void => { errors.push(args.map(String).join(' ')); };
    const dependencies: Record<string, unknown> = {
        'cc': {
            assetManager: { getBundle: () => null },
            JsonAsset: class JsonAsset {},
            path: { mainFileName: (name: string) => `ref/${name}` },
            resources: { release: () => {} },
        },
        '../../platform/cocos/AssetBundleLoader': {
            loadAssetBundle: async () => ({ load: (_path: string, _type: unknown, done: (error: Error, asset: null) => void) => done(new Error('no bundle'), null) }),
        },
        '../base/ScriptObject': { ScriptObject: class ScriptObject {} },
        '../FW': { FW: { GetRefPath: (name: string) => `ref/${name}`, isRemoteRef: false, LWX: { log: () => {} }, error: record } },
        '../utils/HttpLoader': { HttpLoader: { RequestJson: async () => ({ json: null }) } },
        './MergeKeyRef': { MergeKeyRefMgr: { inst: () => ({ Merge: (_name: string, data: unknown) => data }) } },
        './RedirectRef': { RedirectRefMgr: { inst: () => ({ Redirect: (_name: string, data: unknown) => data }) } },
    };
    const code = ts.transpileModule(readFileSync('assets/script/framework/ref/RefUtil.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const context = { exports: {} as Record<string, any>, console: { ...console, error: record }, require: (name: string) => dependencies[name] };
    runInNewContext(code, context);
    return { RefUtil: context.exports.RefUtil, errors };
}

test('配置未就绪时 tryGetRefAll 静默返回 undefined，getRefAll 才报错', () => {
    const { RefUtil, errors } = loadRefUtil();
    assert.equal(RefUtil.instance.tryGetRefAll('pvpSkillPlan'), undefined, '未加载不是错误，返回 undefined');
    assert.deepEqual(errors, [], '首帧可选读不能打 console.error');
    assert.equal(RefUtil.instance.getRefAll('pvpSkillPlan'), undefined, '强制读仍然返回 undefined');
    assert.deepEqual(errors, ['配置还没有加载: pvpSkillPlan'], '强制读保留原有配置错误提示');
});
