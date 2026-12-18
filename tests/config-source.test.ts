import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { configSource } from './helpers/config-source';

test('对账测试不允许将策划导表目录绑定到个人盘符', () => {
    for (const file of readdirSync(__dirname).filter(name => name.endsWith('.test.ts'))) {
        assert.doesNotMatch(readFileSync(join(__dirname, file), 'utf8'), /[a-z]:[\\/][^\r\n]*塔防数据配置[\\/]json[\\/]/i, file);
    }
});

test('对账输入缺失或解析回被测产物时明确报错', t => {
    const root = mkdtempSync(join(tmpdir(), 'city-tables-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    assert.throws(() => configSource('client', root), /CITY_CONFIG_JSON/);
    symlinkSync(resolve('assets/remoteRef'), join(root, 'client'), 'junction');
    assert.throws(() => configSource('client', root), /remoteRef/);
});

test('真实 eSon 工具链导出 float 与 double 正负小数', {
    skip: existsSync('../doc/eson') ? false : '缺少外部 eSon 工具链，未验证实际导表',
}, () => {
    const result = spawnSync('python', ['-B', 'tests/test_eson_negative_fractions.py'], { encoding: 'utf8', timeout: 60000 });
    assert.equal(result.status, 0, [result.error?.message, result.stdout, result.stderr].join('\n'));
});
