/**
 * `@property` 值类型字段不得直接绑定引擎静态单例（如 `Color.WHITE` / `Vec3.ZERO`）。
 *
 * Cocos Creator 3.8.x 中 `Color` 底层 RGBA 存于 `Uint8ClampedArray`（`_data`），
 * `Object.freeze(Color.WHITE)` 无法冻结 TypedArray 元素；当 prefab 反序列化把序列化颜色
 * 写入以 `Color.WHITE` 为默认值的 `@property(Color)` 字段时，会原地覆写全局 `Color.WHITE._data`，
 * 导致之后所有新建 `Sprite`（默认 `Color.WHITE.clone()`）与 `sprite.color = Color.WHITE`
 * 全部被染成该 prefab 的序列化色。
 */

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const SCRIPT_ROOT = path.resolve(import.meta.dirname, '..', 'assets', 'script');

const STATIC_VALUE_TYPE_SINGLETON_RE =
    /=\s*(?:Color|Vec2|Vec3|Vec4|Quat|Size|Mat3|Mat4|Rect)\.[A-Z][A-Z0-9_]*(?:\s*;|\s*$)/;

function collectTsFiles(dir: string, out: string[]): void {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'lib') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) collectTsFiles(full, out);
        else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
    }
}

test('组件 @property 不得直接以引擎值类型静态单例作默认值', () => {
    const files: string[] = [];
    collectTsFiles(SCRIPT_ROOT, files);

    const violations: string[] = [];
    for (const file of files) {
        const lines = readFileSync(file, 'utf8').split(/\r?\n/);
        for (let i = 0; i < lines.length; i += 1) {
            if (!/@property\b/.test(lines[i])) continue;

            // 定位 @property(...) 装饰器后的字段声明行
            let j = i;
            let depth = 0;
            let started = false;
            let declLine = -1;
            let declText = '';
            while (j < lines.length) {
                const line = lines[j];
                for (const ch of line) {
                    if (ch === '(') { depth += 1; started = true; }
                    else if (ch === ')') depth -= 1;
                }
                if ((!started && j === i) || (started && depth <= 0)) {
                    const tail = line.replace(/@property(?:\s*\([^)]*\))?/, '').trim();
                    if (tail && !tail.startsWith('//')) {
                        declLine = j;
                        declText = tail;
                        break;
                    }
                    let next = j + 1;
                    while (next < lines.length && (!lines[next].trim() || lines[next].trim().startsWith('//'))) {
                        next += 1;
                    }
                    if (next < lines.length) {
                        declLine = next;
                        declText = lines[next].trim();
                    }
                    break;
                }
                j += 1;
            }

            if (declLine >= 0 && STATIC_VALUE_TYPE_SINGLETON_RE.test(declText)) {
                const rel = path.relative(path.resolve(SCRIPT_ROOT, '..', '..'), file).replace(/\\/g, '/');
                violations.push(`${rel}:${declLine + 1}: ${declText}`);
            }
        }
    }

    assert.deepEqual(
        violations,
        [],
        `发现 @property 直接引用引擎值类型静态单例（反序列化会原地污染全局单例，请改用 new Color(...) / new Vec3(...) 或 .clone()）：\n${violations.join('\n')}`,
    );
});
