/**
 * 「这一关过了没」的唯一口径 —— 两条下发通道的取数顺序（需求 2026-12-08）。
 *
 * 起因：GM `battleLevel 0 30` 通过第 3 章第 10 关后，底栏「世界」仍然锁着。抓包发现服务端
 * 只推了 30 条 `CmdBattleChapter`（整章表，关卡塞在 `tlCmdBattleLevel` 里），而
 * `GameCache.addOrUpdate` 按 key 存整条、**不展开嵌套数组** ⇒ 单关表 `CmdBattleLevel` 里
 * 根本没有 level=30 这一行 ⇒ `isLevelPassed(30)` 永远 false。
 *
 * 这里钉四件事：
 *
 * | # | 钉什么 | 为什么 |
 * | :-- | :-- | :-- |
 * | ① 兜底 | 单关表没有时，从整章表里按 level 扁平化找到 | 只推整章的通道要能算出通关 |
 * | ② 优先 | 单关表有就直接用，不去翻整章表 | 两条通道同时有数据时以单关表为准 |
 * | ③ 空 | 两处都没有 / 空表 / 脏元素 ⇒ null，不抛 | 登录半途读缓存不能炸整条判定链 |
 * | ④ 文案 | `battleLevelPassDetail` 分得清三种状态 | 排障时不能再把「没这行」说成「0 星」 |
 *
 * 沙箱：`BattleLevelPassed` 只依赖 `CacheMgr` 与 `toCount`。前者用假 instance 顶掉
 * （真模块一路 import 到 `FW` → `Task`，要 `window`），后者直接用**真实现**
 * （`core/value/Coerce` 零引擎依赖，抄一份反而会漂）。
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

import { toCount } from '../assets/script/core/value/Coerce';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'assets/script/app/main/BattleLevelPassed.ts');

interface ILevelRow { level: number; star?: number }
interface IChapterRow { chapterId?: number; tlCmdBattleLevel?: (ILevelRow[] | null) | null }

/** 假缓存：单关表按 level 存，整章表是数组。 */
interface ILevelTables {
    levels?: Record<number, ILevelRow>;
    chapters?: IChapterRow[] | null;
}

interface IBattleLevelPassed {
    findLevelRowInChapters: (chapters: IChapterRow[] | null | undefined, level: number) => ILevelRow | null;
    isLevelPassed: (level: number) => boolean;
    battleLevelPassDetail: (level: number) => string;
}

function loadModule(tables: ILevelTables): IBattleLevelPassed {
    const levels = tables.levels ?? {};
    const chapters = tables.chapters ?? [];
    const instance = {
        getCmdBattleLevel: (level: number) => levels[level] ?? null,
        getTlCmdBattleChapter: () => chapters,
    };
    const exports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync(SRC, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, {
        exports,
        require: (name: string) => {
            if (name === '../cache/CacheMgr') return { CacheMgr: { instance } };
            if (name === '../net/RequestGuard') return { toCount };
            return {};
        },
        console,
    });
    return exports as unknown as IBattleLevelPassed;
}

// ── ① 纯函数：整章表扁平化 ─────────────────────────────────

test('整章表里能按 level 找出某一关', () => {
    const { findLevelRowInChapters } = loadModule({});
    const chapters: IChapterRow[] = [
        { chapterId: 1, tlCmdBattleLevel: [{ level: 1, star: 3 }, { level: 2, star: 1 }] },
        { chapterId: 3, tlCmdBattleLevel: [{ level: 29, star: 2 }, { level: 30, star: 1 }] },
    ];
    assert.deepEqual(findLevelRowInChapters(chapters, 30), { level: 30, star: 1 });
    assert.deepEqual(findLevelRowInChapters(chapters, 2), { level: 2, star: 1 });
});

test('找不到的关返回 null（不拿第一关顶包）', () => {
    const { findLevelRowInChapters } = loadModule({});
    assert.equal(findLevelRowInChapters([{ chapterId: 1, tlCmdBattleLevel: [{ level: 1, star: 3 }] }], 30), null);
});

test('空表 / null / 缺 tlCmdBattleLevel 一律 null，不抛', () => {
    const { findLevelRowInChapters } = loadModule({});
    assert.equal(findLevelRowInChapters([], 1), null);
    assert.equal(findLevelRowInChapters(null, 1), null);
    assert.equal(findLevelRowInChapters(undefined, 1), null);
    assert.equal(findLevelRowInChapters([null as unknown as IChapterRow], 1), null);
    assert.equal(findLevelRowInChapters([{ chapterId: 1 }], 1), null);
    assert.equal(findLevelRowInChapters([{ chapterId: 1, tlCmdBattleLevel: null }], 1), null);
});

test('脏元素跳过：数组里有 null 行、level 是字符串也认', () => {
    const { findLevelRowInChapters } = loadModule({});
    const dirty = { level: '30' as unknown as number, star: 2 };
    const chapters: IChapterRow[] = [{
        chapterId: 2,
        tlCmdBattleLevel: [null as unknown as ILevelRow, dirty],
    }];
    assert.equal(findLevelRowInChapters(chapters, 30), dirty, '按 toCount 匹配，返回的是原始行本身');
});

// ── ② 取数顺序：单关表优先，整章兜底 ─────────────────────────

test('单关表有这一行就直接认它（不去翻整章表）', () => {
    const { isLevelPassed } = loadModule({
        levels: { 30: { level: 30, star: 0 } },
        chapters: [{ chapterId: 3, tlCmdBattleLevel: [{ level: 30, star: 3 }] }],
    });
    assert.equal(isLevelPassed(30), false, '单关表写 0 星就是没过，不能被整章表的 3 星顶掉');
});

test('单关表没有这一行 ⇒ 退到整章表（本次 bug 的主路径）', () => {
    const { isLevelPassed } = loadModule({
        levels: {},
        chapters: [
            { chapterId: 1, tlCmdBattleLevel: [{ level: 1, star: 3 }] },
            { chapterId: 3, tlCmdBattleLevel: [{ level: 30, star: 1 }] },
        ],
    });
    assert.equal(isLevelPassed(30), true);
});

test('两处都没有 ⇒ false', () => {
    const { isLevelPassed } = loadModule({ levels: {}, chapters: [] });
    assert.equal(isLevelPassed(30), false);
});

test('整章表里星数为 0 ⇒ false（有这行 ≠ 通关）', () => {
    const { isLevelPassed } = loadModule({
        levels: {},
        chapters: [{ chapterId: 3, tlCmdBattleLevel: [{ level: 30, star: 0 }] }],
    });
    assert.equal(isLevelPassed(30), false);
});

// ── ④ 排障文案：三种状态必须分得开 ──────────────────────────

test('battleLevelPassDetail 分得清单关表命中 / 整章兜底 / 两处都没有', () => {
    const direct = loadModule({ levels: { 30: { level: 30, star: 2 } } });
    assert.match(direct.battleLevelPassDetail(30), /CmdBattleLevel\(30\)\.star=2/);

    const fallback = loadModule({
        levels: {},
        chapters: [{ chapterId: 3, tlCmdBattleLevel: [{ level: 30, star: 1 }] }],
    });
    assert.match(fallback.battleLevelPassDetail(30), /CmdBattleChapter 里有（star=1）/);

    const missing = loadModule({ levels: {}, chapters: [] });
    assert.match(missing.battleLevelPassDetail(30), /CmdBattleChapter 里都没有 level=30/);
});
