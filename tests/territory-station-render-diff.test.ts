import test from 'node:test';
import assert from 'node:assert/strict';
import { readTerritorySource } from './helpers/territory-source';

const STATION_VIEW = 'assets/script/app/territory/view/TerritoryStationView.ts';
const PRESENTATION = 'assets/script/app/territory/view/TerritoryStationPresentation.ts';

function renderFields(): string[] {
    const source = readTerritorySource(STATION_VIEW);
    const start = source.indexOf('export interface ITerritoryStationRender {');
    assert.ok(start >= 0, 'ITerritoryStationRender 必须存在');
    const end = source.indexOf('\n}', start);
    assert.ok(end > start, 'ITerritoryStationRender 必须完整闭合');
    const body = source.slice(start, end);
    const fields: string[] = [];
    for (const match of body.matchAll(/readonly\s+(\w+)\??\s*:/g)) {
        fields.push(match[1]);
    }
    return fields;
}

function comparatorBody(): string {
    const source = readTerritorySource(PRESENTATION);
    const start = source.indexOf('export function sameTerritoryStationRender(');
    assert.ok(start >= 0, 'sameTerritoryStationRender 必须存在');
    const end = source.indexOf('\n}', start);
    assert.ok(end > start, 'sameTerritoryStationRender 必须完整闭合');
    return source.slice(start, end);
}

test('sameTerritoryStationRender 覆盖 ITerritoryStationRender 的全部字段', () => {
    const fields = renderFields();
    assert.ok(fields.length >= 30, `接口字段解析异常：${fields.length}`);
    const body = comparatorBody();
    const missing = fields.filter((field) => !new RegExp(`\\.${field}\\b`).test(body));
    assert.deepEqual(missing, [], `比较器遗漏字段：${missing.join(', ')}`);
});

test('sameTerritoryStationRender 对每个可选字段的变更都敏感', () => {
    const fields = renderFields();
    const body = comparatorBody();
    for (const field of fields) {
        if (field === 'site') continue;
        assert.match(body, new RegExp(`\\.${field}\\b`),
            `字段 ${field} 必须参与比较`);
    }
});