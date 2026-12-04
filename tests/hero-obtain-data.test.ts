import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import test from 'node:test';
import ts from 'typescript';
import { cardArtConfig } from './helpers/card-art-config';
import type { IHeroObtainData, IHeroObtainUserData } from '../assets/script/app/card/HeroObtainData';

type Resolve = (userData: IHeroObtainUserData, art: typeof cardArtConfig) => Promise<IHeroObtainData>;

function loadResolver(rows: Map<string, Record<string, unknown>>) {
    const moduleExports: Record<string, unknown> = {};
    const code = ts.transpileModule(readFileSync('assets/script/app/card/HeroObtainData.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    runInNewContext(code, {
        exports: moduleExports,
        console,
        require: (name: string) => name === './CardLineupDecks'
            ? {
                loadPvpCardRawRow: async (cardId: string) => rows.get(String(cardId)) ?? null,
                parseCardCatalogRow: (row: Record<string, unknown>) => ({
                    name: row.name,
                    unitPrefabPath: row.unitPrefabPath,
                    headIcon: row.headIcon,
                    traits: row.traits,
                }),
            }
            : name === './CardLineupTypes' ? { cardClassOfTrait: (trait?: number) => trait === 1 ? 'archer' : null } : {},
    });
    return moduleExports.resolveHeroObtainData as Resolve;
}

test('表里的 headIcon 直路径走统一解析器，徽标取已经校验过的 badge 路径', async () => {
    const resolve = loadResolver(new Map([['68005', {
        name: '椰蛋战士',
        headIcon: 'icons/cardHead/yedanzhanshi',
        unitPrefabPath: 'skel/yedan/yedan',
        traits: { attack: 1, camp: 1 },
    }]]));
    const data = await resolve({ heroId: 68005 }, cardArtConfig);
    assert.equal(data.name, '椰蛋战士');
    assert.equal(data.headIconPath, 'icons/cardHead/yedanzhanshi');
    assert.equal(data.badgePath, cardArtConfig.paths.get('badge.archer'));
    assert.equal(Object.hasOwn(data, 'prefabSize'), false, 'prefabSize 已不再由本页解析');
});

test('入参覆盖优先于表值；查不到 heroId 时仍能打开', async () => {
    const resolve = loadResolver(new Map());
    const overridden = await resolve({
        heroId: 68005,
        name: '自定义',
        headIconPath: 'icons/cardHead/custom',
        unitPrefabPath: 'skel/custom/custom',
        badgePath: 'icons/card/custom',
    }, cardArtConfig);
    assert.deepEqual(
        [overridden.name, overridden.headIconPath, overridden.unitPrefabPath, overridden.badgePath],
        ['自定义', 'icons/cardHead/custom', 'skel/custom/custom', 'icons/card/custom'],
    );
    const empty = await resolve({}, cardArtConfig);
    assert.deepEqual([empty.name, empty.headIconPath, empty.badgePath], ['英雄', null, null]);
});
