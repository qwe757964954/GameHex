import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const root = 'assets/script/app/bigmap/';
const code = (path: string) => readFileSync(root + path, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');

test('MVC：视图不持有 Model/Presenter、不订阅业务状态、不请求网络或推进业务时钟', () => {
    for (const file of readdirSync(root + 'view').filter((name) => name.endsWith('.ts'))) {
        const source = code('view/' + file);
        assert.doesNotMatch(source, /\bBigMapPresenter\b|\bBigMapModel\b|\.onChanged\(|\.request[A-Z]|\.refreshCampDetail\(|\.refreshVisibleCamps\(|\.tick\(/, file);
        assert.doesNotMatch(source, /onTap\s*:\s*\(\(|onHarvest\s*:\s*\(\(/, file);
    }
});

test('MVC：网络广播只在 Controller 绑定，仓库和 Model 不自行订阅网络', () => {
    assert.ok(existsSync(root + 'application/BigMapController.ts'));
    for (const file of ['GameNetBigMapCampGateway', 'GameNetBigMapSlgGateway', 'BigMapCampRepository', 'BigMapSlgRepository', 'BigMapModel']) {
        assert.doesNotMatch(code(`application/${file}.ts`), /\.addEvent\(|gateway\.subscribe|\.subscribeRoleEvents\(/, file);
    }
    for (const repo of ['BigMapCampRepository', 'BigMapSlgRepository']) {
        assert.doesNotMatch(code(`application/${repo}.ts`), /\bBIGMAP_SLG_TEXT\b|\bBIGMAP_CAMP_MOVE_TEXT\b|\bisDisposed\b/, repo);
    }
    assert.doesNotMatch(code('application/BigMapModel.ts'), /\bBIGMAP_SLG_TEXT\b|\bBIGMAP_CAMP_MOVE_TEXT\b|\bisDisposed\b/, 'BigMapModel');
    const controller = code('application/BigMapController.ts');
    assert.match(controller, /bindNetworkEvents/);
    assert.match(controller, /bindModelEvents/);
    assert.match(controller, /bindUiEvents/);
    assert.match(controller, /this\.releaseInputs\(\)/);
});

test('文案：BigMapUnlock / BigMapBattle 的失败原因集中在各自文案字典，判定分支不写中文字面量', () => {
    const cases = [
        { file: 'model/BigMapUnlock.ts', dict: 'BIGMAP_UNLOCK_TEXT', call: 'bigMapLocked' },
        { file: 'model/BigMapBattle.ts', dict: 'BIGMAP_BATTLE_TEXT', call: 'fail' },
    ];
    for (const item of cases) {
        // 去掉文案字典本身后，规则代码里不应再有玩家可见的中文字符串。
        const rules = code(item.file).replace(new RegExp(`const ${item.dict} = \\{[\\s\\S]*?\\n\\} as const;`), '');
        const chinese = rules.match(/['`][^'`\n]*[\u4e00-\u9fa5][^'`\n]*['`]/g) ?? [];
        assert.deepEqual(chinese, [], `${item.file} 判定分支出现了中文文案字面量，应当收敛进 ${item.dict}：${chinese.join('、')}`);
        // 兜底：确认扫描确实落在规则代码上（否则「没扫到」会假绿）。
        assert.match(rules, new RegExp(`${item.call}\\(${item.dict}\\.`), `${item.file} 应当经由 ${item.dict} 取文案`);
    }
});
