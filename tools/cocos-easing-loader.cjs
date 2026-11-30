const { readFileSync } = require('node:fs');
const { registerHooks } = require('node:module');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');

let engineEasingPath;
function getEngineEasingPath() {
    if (engineEasingPath) return engineEasingPath;
    let engine = process.env.COCOS_ENGINE_DIR;
    if (!engine) {
        try {
            const { compilerOptions } = JSON.parse(
                readFileSync(join(__dirname, '../temp/tsconfig.cocos.json'), 'utf8'),
            );
            engine = compilerOptions.paths['db://internal/*'][0].replace(/[/\\]editor[/\\]assets[/\\]\*$/, '');
        } catch {
            throw new Error('找不到 Creator 引擎目录，请先用编辑器打开工程或设置 COCOS_ENGINE_DIR。');
        }
    }
    engineEasingPath = join(engine, 'cocos/core/algorithm/easing.ts');
    return engineEasingPath;
}

// Node 没有 Creator 的虚拟 cc 模块，只为离线采样暴露安装版本的 easing。
const moduleUrl = pathToFileURL(__filename).href;
registerHooks({
    resolve(specifier, context, nextResolve) {
        try {
            return nextResolve(specifier, context);
        } catch (error) {
            if (specifier !== 'cc' || !['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'].includes(error.code)) {
                throw error;
            }
            return { url: moduleUrl, format: 'commonjs', shortCircuit: true };
        }
    },
});

Object.defineProperty(exports, 'easing', { get: () => require(getEngineEasingPath()) });
