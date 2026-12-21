// 地图编辑器**服务端**判据（真起进程 + 真发请求的端到端探针）。
//
// 为什么单独起进程验：`server.mjs` 的校验（validatePreset）是模块内私有函数、不导出，
// 而它恰恰是"绕开编辑器直接 PUT 预设"这条旁路的唯一守门人 —— 编辑器 app.js 侧的判据
// 管不到这里。历史上就踩过"三处口径不一致"的坑（app.js / server.mjs / map_format.py），
// 只测一处等于没测。
//
// 覆盖两块新行为：
//   1. `/bg/<资源名>` 背景图路由 —— 编辑器画布衬底取的是**游戏里同一张**贴图
//      （assetPath(`image/zdbg1.jpg`)），所以路由必须能读到它，且挡住路径穿越。
//   2. 装饰值兼容新格式 `{ art, span?, offset? }` —— 多格占位的每一格都要在虚空内，
//      坏 span 必须被挡（不能靠 `Number(null) → 0` 隐性兜底）。
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { assetExists, assetPath } from './helpers/asset-paths';

/** 先占一个空闲端口再放掉，拿到的端口交给被测服务 —— 不与开发者本机跑着的编辑器撞端口。 */
async function freePort(): Promise<number> {
    return await new Promise((resolve, reject) => {
        const probe = createServer();
        probe.on('error', reject);
        probe.listen(0, '127.0.0.1', () => {
            const address = probe.address();
            const port = typeof address === 'object' && address ? address.port : 0;
            probe.close(() => resolve(port));
        });
    });
}

async function waitForServer(base: string, child: ChildProcess): Promise<void> {
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
        if (child.exitCode !== null) throw new Error(`编辑器服务提前退出：exitCode=${child.exitCode}`);
        try {
            const response = await fetch(`${base}/api/presets`);
            if (response.ok) return;
        } catch {
            /* 还没起来，接着等 */
        }
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('编辑器服务 15s 内没起来');
}

async function withServer(run: (base: string) => Promise<void>): Promise<void> {
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const child = spawn(process.execPath, ['server.mjs'], {
        cwd: 'tools/map-editor',
        env: { ...process.env, MAP_EDITOR_PORT: String(port) },
        stdio: ['ignore', 'pipe', 'pipe'],
    });
    // 吞掉子进程输出，否则管道写满会把它堵死（僵尸挂在 15s 超时上）。
    child.stdout?.resume();
    child.stderr?.resume();
    try {
        await waitForServer(base, child);
        await run(base);
    } finally {
        child.kill();
    }
}

/** 一份合法的半场镜像底图（与 presets/gamemap/river.json 同构，虚空格在绝对行 9/10 的 0/1 列）。 */
function basePreset(id: string) {
    return {
        id, name: id, version: 3, rows: 20, columns: 11,
        playerCount: 2, cityMode: 'fixed',
        mirrorVertical: true, mirrorHorizontal: false, mirror180: false,
        ascii: [
            '..00...00..', '..00...00..', '..00...00..', '..000..000.', '.000000000.',
            '00000100000', '00000000000', '00000000000', '00000000000', '00000000000',
        ],
        homes: [{ row: 15, column: 5 }, { row: 4, column: 5 }],
    };
}

async function putPreset(base: string, id: string, body: unknown): Promise<{ status: number; body: any }> {
    const response = await fetch(`${base}/api/presets/${id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
}

test('领地编辑器保存并重读相同站点 ID 的巡逻宝箱，拒绝混用类型且不覆盖原存档', async () => {
    await withServer(async base => {
        const id = `territory_patrol_test_${Date.now()}`;
        const url = `${base}/api/territory-presets/${id}`;
        const map = {
            version: 1, mapKind: 'territoryChapter', id, name: id, chapterId: 1,
            rows: 20, columns: 20, startCellId: 0, defaults: {},
            sites: [346, 366].map(cellId => ({
                id: 'patrolChest_154', type: 'patrolChest', cellId, footprint: [cellId],
                battleId: 60001,
            })),
        };
        const put = (value: unknown) => fetch(url, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
        });
        try {
            const saved = await put(map);
            assert.equal(saved.status, 200, await saved.text());
            const loaded = await fetch(url);
            assert.equal(loaded.status, 200);
            const before = (await loaded.json()).preset;
            assert.deepEqual(before.sites.map(site => [site.cellId, site.id]), [
                [346, 'patrolChest_154'], [366, 'patrolChest_154'],
            ]);
            assert.deepEqual(before.sites.map(site => site.battleId), [60001, 60001]);
            const invalid = structuredClone(map);
            invalid.sites[1].type = 'stage';
            const rejected = await put(invalid);
            assert.equal(rejected.status, 400);
            assert.match((await rejected.json()).error, /duplicate site id patrolChest_154/);
            assert.deepEqual((await (await fetch(url)).json()).preset, before);
        } finally {
            await fetch(url, { method: 'DELETE' });
        }
    });
});

test('五方图独立保存，列表可回读且普通图不能同名覆盖', async () => {
    await withServer(async base => {
        const id = 'preview_test_' + Date.now();
        const root = 'tools/map-editor/presets/gamemap/';
        const payload = JSON.parse(readFileSync(root + 'preview/quad_beast_select.json', 'utf8'));
        payload.id = id;
        try {
            const saved = await putPreset(base, id, payload);
            assert.equal(saved.status, 200);
            assert.equal(existsSync(root + id + '.json'), false);
            const { presets } = await (await fetch(base + '/api/presets')).json();
            assert.deepEqual(presets.filter((m: any) => m.id === id), [payload]);
            const other = JSON.parse(readFileSync(root + 'river.json', 'utf8'));
            assert.equal((await putPreset(base, id, { ...other, id })).status, 400);
            assert.equal((await putPreset(base, id, { ...payload, playerCount: 6 })).status, 400);
            assert.equal((await fetch(base + '/api/presets/' + id, { method: 'DELETE' })).status, 200);
            assert.equal(existsSync(root + 'preview/' + id + '.json'), false);
        } finally {
            for (const file of [root + 'preview/' + id + '.json', root + id + '.json']) {
                if (existsSync(file)) unlinkSync(file);
            }
        }
    });
});

test('服务端保存巡逻范围不丢字段，并拒绝断连、越界和主城冲突', async () => {
    await withServer(async base => {
        const id = `patrol_test_${Date.now()}`;
        const layout = JSON.parse(readFileSync('tests/fixtures/zcds-map-v3-neutral-2p.json', 'utf8'));
        layout.id = id;
        layout.resourcePoints = [{ row: 8, column: 5, groupId: 1, patrolCells: [104, 93] }];
        try {
            const saved = await putPreset(base, id, layout);
            assert.equal(saved.status, 200, JSON.stringify(saved.body));
            const loaded = JSON.parse(readFileSync(`tools/map-editor/presets/gamemap/${id}.json`, 'utf8'));
            assert.deepEqual(loaded.resourcePoints[0].patrolCells, [93, 104]);
            for (const cells of [[104], [93, 0], [93, -1], [93, 93], [93, 220], '93']) {
                layout.resourcePoints[0].patrolCells = cells;
                const rejected = await putPreset(base, id, layout);
                assert.equal(rejected.status, 400);
                assert.match(rejected.body.error, /巡逻/);
            }
        } finally { await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' }); }
    });
});

test('地图编辑器服务端：/bg 背景图路由读游戏同源贴图，且挡路径穿越', async () => {
    assert.ok(assetExists('image/zdbg1.jpg'), '★默认底图 zdbg1.jpg 必须存在（游戏与编辑器共用）');
    await withServer(async (base) => {
        // 编辑器画布请求的就是 art.background（默认 image/zdbg1，不带扩展名）。
        const response = await fetch(`${base}/bg/image/zdbg1`);
        assert.equal(response.status, 200, '背景图应该能取到');
        assert.equal(response.headers.get('content-type'), 'image/jpeg');
        const bytes = Buffer.from(await response.arrayBuffer());
        assert.ok(bytes.length > 1000, `背景图像素量应该像张真图，实际 ${bytes.length} 字节`);
        // 带扩展名 / 不带扩展名都要认（策划手填常连后缀一起写）。
        assert.equal((await fetch(`${base}/bg/image/zdbg1.jpg`)).status, 200);

        // 只放行 `image/` 前缀：`/bg/config/maps/river` 会读到工程里任意文件，必须 404。
        assert.equal((await fetch(`${base}/bg/config/maps/river`)).status, 404, '非 image/ 前缀不许穿');
        // `..` 一律 404（编码与否都要挡）。
        assert.equal((await fetch(`${base}/bg/image/%2e%2e%2f%2e%2e%2fserver.mjs`)).status, 404, '路径穿越必须挡住');
        assert.equal((await fetch(`${base}/bg/image/not-a-real-bg`)).status, 404);
    });
});

test('地图编辑器服务端：校验并保存自由装饰，拒绝非法尺寸与翻转值', async () => {
    await withServer(async (base) => {
        const probeIds = ['probe-free-ok', 'probe-size', 'probe-flip', 'probe-empty-bg', 'probe-ok-bg'];
        try {
            const valid = { ...basePreset('probe-free-ok'), art: { freeDecor: [{
                id: 'rock', art: 'image/decor/sea/reef', x: 12, y: -8,
                width: 240, height: 120, rotation: 15, flipX: true, flipY: false,
            }] } };
            const r1 = await putPreset(base, 'probe-free-ok', valid);
            assert.equal(r1.status, 200, '自由装饰应被接受：' + JSON.stringify(r1.body));
            assert.deepEqual(r1.body.preset.art.freeDecor, valid.art.freeDecor);

            const badSize = { ...basePreset('probe-size'), art: { freeDecor: [{
                art: 'image/decor/sea/reef', x: 0, y: 0, width: 0, height: 100,
            }] } };
            assert.equal((await putPreset(base, 'probe-size', badSize)).status, 400);

            const badFlip = { ...basePreset('probe-flip'), art: { freeDecor: [{
                art: 'image/decor/sea/reef', x: 0, y: 0, width: 100, height: 100, flipX: 'yes',
            }] } };
            assert.equal((await putPreset(base, 'probe-flip', badFlip)).status, 400);

            // art.background 空串 → 400；合法 → 原样保留。
            const emptyBg = { ...basePreset('probe-empty-bg'), art: { background: '   ' } };
            assert.equal((await putPreset(base, 'probe-empty-bg', emptyBg)).status, 400, '空 background 应当 400');
            const okBg = { ...basePreset('probe-ok-bg'), art: { background: 'image/zdbg1' } };
            const r2 = await putPreset(base, 'probe-ok-bg', okBg);
            assert.equal(r2.status, 200);
            assert.equal(r2.body.preset.art.background, 'image/zdbg1', 'background 必须原样透传');
        } finally {
            // 失败用例也不能把探针预设留在仓库里污染预设库。
            for (const id of probeIds) {
                await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' }).catch(() => {});
            }
        }
    });
});

test('编辑器从 battle 包提供新旧资源贴图，组合接口保留类型与权重', async () => {
    await withServer(async (base) => {
        const library = await (await fetch(`${base}/api/map-resources`)).json();
        for (const id of ['chest', 'gate', 'gate_add', 'gate_multiply', 'gate_shrink', 'gate_enlarge', 'extension', 'portal', 'horn', 'monster', 'monster_ice', 'monster_cyclops', 'monster_sleep', 'monster_awake']) {
            assert.ok(library.assets.includes(`image/map-resource/${id}`), id);
            const response = await fetch(`${base}/map-resource/${encodeURIComponent(`image/map-resource/${id}`)}`);
            assert.equal(response.status, 200, id);
            const bytes = new Uint8Array(await response.arrayBuffer());
            assert.deepEqual([...bytes.slice(0, 4)], [137, 80, 78, 71], `${id} 必须是真实 PNG`);
        }
        const { groups } = await (await fetch(`${base}/api/neutral-resource-groups`)).json();
        assert.deepEqual(groups.find((group: { groupId: number }) => group.groupId === 14009).items.map(
            (item: { resId: string; icon: string }) => [item.resId, item.icon]).sort(), [['50038', 'monster_ice'], ['50039', 'monster_cyclops']]);
        assert.equal(
            groups.find((group: { groupId: number }) => group.groupId === 14001)
                ?.items.find((item: { effect: string }) => item.effect === 'shrink')?.effect,
            'shrink', '缩小强化门已并入 14001 组（gate 104），不再有独立的 14003 组');
        assert.ok(groups.find((group: { groupId: number }) => group.groupId === 14007).items.some(
            (item: { resourceType: number; weight: number }) => item.resourceType === 9 && item.weight > 0));
        assert.equal((await fetch(`${base}/map-resource/${encodeURIComponent('image/map-resource/../secret')}`)).status, 404);
    });
});

test('编辑器提供塔位组合和图标，只保存中立格上的塔位', async () => {
    await withServer(async base => {
        const { groups } = await (await fetch(`${base}/api/neutral-resource-groups`)).json();
        const towerGroup = groups.find((group: { groupId: number }) => group.groupId === 20001);
        assert.equal(towerGroup.items.length, 5);
        assert.equal(towerGroup.items.find(item => item.empty)?.weight, 1000);
        const icon = await fetch(`${base}/map-resource/${encodeURIComponent('image/map-resource/tower_empty')}`);
        assert.equal(icon.status, 200);
        assert.deepEqual(Buffer.from(await icon.arrayBuffer()), readFileSync(assetPath('image/map-resource/tower_empty.png')));

        const id = `tower_slot_probe_${Date.now()}`;
        const point = { row: 16, column: 5, groupId: 20001 };
        try {
            const preset = basePreset(id);
            const saved = await putPreset(base, id, { ...preset, resourcePoints: [point] });
            assert.equal(saved.status, 200, JSON.stringify(saved.body));
            const { presets } = await (await fetch(`${base}/api/presets`)).json();
            assert.deepEqual(presets.find((row: { id: string }) => row.id === id)?.resourcePoints, [point]);
            const occupied = { ...preset, ascii: preset.ascii.map((row, index) => index === 6 ? '00000100000' : row) };
            const invalid = await putPreset(base, id, { ...occupied, resourcePoints: [point] });
            assert.equal(invalid.status, 400);
            assert.match(invalid.body.error, /防御塔位只能放在中立格/);
        } finally {
            await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' });
        }
    });
});

// 一张坏图曾经会让 /api/presets 整包 400，编辑器于是连好图都载不进来
// （界面表现就是"地图一张都不显示"）。列表必须降级成"跳过坏图 + 回传原因"。
test('单张预设校验失败时列表仍返回其它预设并附带失败原因', async () => {
    await withServer(async (base) => {
        const id = `broken_probe_${Date.now()}`;
        const broken = {
            ...basePreset(id),
            // (17,5) 与 (17,6) 相邻，违反"资源点至少相距 3 格"。
            resourcePoints: [{ row: 17, column: 5, groupId: 14001 }, { row: 17, column: 6, groupId: 14001 }],
        };
        const path = `tools/map-editor/presets/gamemap/${id}.json`;
        try {
            writeFileSync(path, JSON.stringify(broken));
            const response = await fetch(`${base}/api/presets`);
            assert.equal(response.status, 200, '坏图不能拖垮整个列表');
            const body = await response.json();
            assert.deepEqual(body.warnings.map((row: { id: string }) => row.id), [id]);
            assert.match(body.warnings[0].error, /至少相距 3 格/);
            assert.ok(body.presets.every((row: { id: string }) => row.id !== id), '坏图不进入可载入列表');
            assert.ok(body.presets.some((row: { id: string }) => row.id === 'river'), '好图照旧返回');
        } finally {
            unlinkSync(path);
        }
    });
});

test('map editor server preserves weighted neutral-resource pools and home-candidate ranges', async () => {
    await withServer(async (base) => {
        const id = 'probe-map-metadata';
        try {
            const preset = {
                ...basePreset(id),
                cityMode: 'select',
                mirrorVertical: false,
                ascii: Array(20).fill('00000000000'),
                homeCandidates: [{ section: 1, cells: [1, 2] }],
                resourcePoints: [{ row: 2, column: 2, pool: { gold: 1, chest: 4, unit_cap: 2 } }],
            };
            const response = await putPreset(base, id, preset);
            assert.equal(response.status, 200, JSON.stringify(response.body));
            assert.deepEqual(response.body.preset.homeCandidates, preset.homeCandidates);
            assert.deepEqual(response.body.preset.resourcePoints, preset.resourcePoints);
        } finally {
            await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' }).catch(() => {});
        }
    });
});

function resourcePreset(id: string, resourcePoints: unknown[]) {
    return {
        id, name: id, version: 3, rows: 10, columns: 12, playerCount: 4,
        cityMode: 'select', mirrorVertical: false, mirrorHorizontal: false,
        ascii: Array(10).fill('012340123401'), resourcePoints,
    };
}

test('组合资源点可保存到玩家分区，读取保留坐标和组合ID，旧池保持原样', async () => {
    await withServer(async (base) => {
        const id = 'probe-resource-groups';
        const points = [
            { row: 0, column: 1, groupId: 13001 },
            { row: 4, column: 2, groupId: 13002 },
            { row: 9, column: 3, pool: { chest: 0, gold: 1 } },
        ];
        try {
            const response = await putPreset(base, id, resourcePreset(id, points));
            assert.equal(response.status, 200, JSON.stringify(response.body));
            assert.deepEqual(response.body.preset.resourcePoints, points);
            const saved = await (await fetch(`${base}/api/presets`)).json();
            assert.deepEqual(saved.presets.find((preset: { id: string }) => preset.id === id).resourcePoints, points);
        } finally {
            await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' });
        }
    });
});

test('保存拒绝非法组合ID、混合旧池、虚空、主城重叠和过近点位', async () => {
    await withServer(async (base) => {
        const id = 'probe-invalid-resource-group';
        const cases: Array<{ name: string; body: ReturnType<typeof resourcePreset> }> = [];
        for (const groupId of [0, -1, 1.2, '13001', 2147483648, null]) {
            cases.push({ name: `groupId=${groupId}`, body: resourcePreset(id, [{ row: 1, column: 1, groupId }]) });
        }
        cases.push({ name: '混合旧池', body: resourcePreset(id, [{ row: 1, column: 1, groupId: 13001, pool: { chest: 1 } }]) });
        cases.push({ name: '空点位', body: resourcePreset(id, [{ row: 1, column: 1 }]) });
        cases.push({ name: '旧池全零', body: resourcePreset(id, [{ row: 1, column: 1, pool: { chest: 0, gold: 0 } }]) });
        cases.push({ name: '重复点位', body: resourcePreset(id, [{ row: 1, column: 1, groupId: 13001 }, { row: 1, column: 1, groupId: 13002 }]) });
        cases.push({ name: '距离不足', body: resourcePreset(id, [{ row: 1, column: 1, groupId: 13001 }, { row: 2, column: 1, groupId: 13002 }]) });
        const voidMap = resourcePreset(id, [{ row: 0, column: 0, groupId: 13001 }]);
        voidMap.ascii[0] = '.12340123401';
        cases.push({ name: '虚空', body: voidMap });
        try {
            for (const entry of cases) assert.equal((await putPreset(base, id, entry.body)).status, 400, entry.name);
            const homeMap = { ...resourcePreset(id, [{ row: 1, column: 1, groupId: 13001 }]), homes: [{ row: 1, column: 1 }, null, null, null] };
            assert.equal((await putPreset(base, id, homeMap)).status, 400, '主城重叠');
            const distant = resourcePreset(id, [{ row: 1, column: 1, groupId: 13001 }, { row: 4, column: 1, groupId: 13002 }]);
            assert.equal((await putPreset(base, id, distant)).status, 200, '恰好三步可以放');
            assert.equal((await putPreset(base, id, { ...distant, spacing: { resourceMinDistance: 4 } })).status, 400, '保留配置的更大间距');
        } finally {
            await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' });
        }
    });
});

test('组合点位的间距沿可通行路径计算且镜像压缩图使用绝对坐标', async () => {
    await withServer(async (base) => {
        const id = 'probe-resource-mirror';
        try {
            const separated = { ...resourcePreset(id, [{ row: 2, column: 1, groupId: 13001 }, { row: 2, column: 3, groupId: 13002 }]), ascii: Array(10).fill('11.333333333') };
            assert.equal((await putPreset(base, id, separated)).status, 200, '虚空隔断不能当作两步路径');
            const mirrored = { ...basePreset(id), resourcePoints: [{ row: 0, column: 0, groupId: 13001 }, { row: 19, column: 0, groupId: 13002 }] };
            const response = await putPreset(base, id, mirrored);
            assert.equal(response.status, 200, JSON.stringify(response.body));
            assert.deepEqual(response.body.preset.resourcePoints, mirrored.resourcePoints);
        } finally {
            await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' });
        }
    });
});

test('塔位之间允许相邻，塔位与普通资源仍守最小间距', async () => {
    await withServer(async (base) => {
        const id = 'probe-tower-adjacent';
        const neutralMap = (points: unknown[]) => ({
            ...resourcePreset(id, points), ascii: Array(10).fill('001234012340'),
        });
        try {
            const adjacentTowers = neutralMap([
                { row: 1, column: 0, groupId: 20001 },
                { row: 1, column: 1, groupId: 20001 },
            ]);
            const accepted = await putPreset(base, id, adjacentTowers);
            assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
            const mixed = neutralMap([
                { row: 1, column: 0, groupId: 20001 },
                { row: 1, column: 1, groupId: 13001 },
            ]);
            const rejected = await putPreset(base, id, mixed);
            assert.equal(rejected.status, 400, '塔位不能贴着普通资源');
            assert.match(rejected.body.error, /防御塔位/);
        } finally {
            await fetch(`${base}/api/presets/${id}`, { method: 'DELETE' });
        }
    });
});

test('静态页面和实际导入的格式模块返回正确 MIME，缺失与穿越路径返回 404', async () => {
    await withServer(async base => {
        const modules = ['tools/map-editor/app.js', 'tools/map-editor/territory-app.js']
            .flatMap(path => Array.from(readFileSync(path, 'utf8').matchAll(/from '(\.\/formats\/[^']+)'/g),
                match => '/' + match[1].slice(2)));
        const routes = new Set(['/editor.css', '/editor-ui.js', '/bigmap-app.js', '/formats/bigmap-viewport.js', '/formats/bigmap-catalog.js', '/formats/bigmap-brush.js', '/app.js', '/territory.html', '/territory-app.js', '/bigmap.html', ...modules]);
        for (const path of routes) {
            const response = await fetch(base + path);
            assert.equal(response.status, 200, path);
            assert.match(response.headers.get('content-type') ?? '', path.endsWith('.js') ? /javascript/ : path.endsWith('.css') ? /text\/css/ : /text\/html/);
            assert.equal(response.headers.get('cache-control'), 'no-store');
            assert.deepEqual(Buffer.from(await response.arrayBuffer()), readFileSync('tools/map-editor' + path));
        }
        for (const path of ['/not-a-real-page.js', '/server.mjs', '/formats/%2e%2e%2fserver.mjs']) {
            const response = await fetch(base + path);
            assert.equal(response.status, 404, path);
            await response.body?.cancel();
        }
    });
});

test('大地图配置接口采用正式 100×100 世界和 81 座据点，等级与章节匹配', async () => {
    await withServer(async base => {
        const response = await fetch(base + '/api/bigmap-config');
        assert.equal(response.status, 200);
        const { world, cities } = await response.json();
        assert.equal(world.rows, 100);
        assert.equal(world.cols, 100);
        assert.equal(cities.length, 81);
        const throne = cities.find((city: { cityId: number }) => city.cityId === 801);
        assert.equal(throne.cityName, '太阳神座');
        assert.equal(throne.chapter, 8);
        assert.equal(throne.cityLevel, 5);
    });
});
