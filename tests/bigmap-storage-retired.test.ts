import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path: string): string => readFileSync(path, 'utf8');

test('大地图正式入口不再接本地存储，只注入内存状态槽', () => {
    const entry = read('assets/script/app/bigmap/application/BigMapEntry.ts');
    assert.doesNotMatch(entry, /from '\.\/BigMapStorage'|createBigMapStorage|sys\.localStorage|BIGMAP_SAVE_KEY/);
    assert.match(entry, /createMemoryBigMapStorage/);
});

test('端上不再保留 localStorage 适配器，运行时状态槽不依赖引擎存储', () => {
    assert.equal(existsSync('assets/script/app/bigmap/application/BigMapStorage.ts'), false);
    const keys = read('assets/script/app/bigmap/application/BigMapSaveKeys.ts');
    assert.doesNotMatch(keys, /sys\.localStorage|BIGMAP_SAVE_KEY/);
});
