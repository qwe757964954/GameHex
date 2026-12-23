import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import {
    BATTLE_BUNDLE, BIGMAP_BUNDLE, MAIN_PAGES_BUNDLE, BUNDLE_DIRECTORIES, bundleForPath,
} from '../assets/script/core/asset/BundleCatalog.ts';
import { AssetPriority } from '../assets/script/core/asset/AssetService.ts';
import { ResourceLoadCancelledError } from '../assets/script/core/asset/ResourceLoadQueue.ts';

function load(path: string, dependencies: Record<string, unknown>) {
    const context = { exports: {} as Record<string, unknown>, require: (name: string) => dependencies[name], console };
    runInNewContext(ts.transpileModule(readFileSync(path, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText, context);
    return context.exports;
}

test('分包目录清单与路由表一致，命中前缀走对应 bundle', () => {
    assert.equal(BUNDLE_DIRECTORIES[BATTLE_BUNDLE].length, 10);
    assert.equal(BUNDLE_DIRECTORIES[BIGMAP_BUNDLE].length, 17);
    assert.ok(BUNDLE_DIRECTORIES[MAIN_PAGES_BUNDLE].length >= 20);
    assert.equal(bundleForPath('units/archer/archer'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('ui/ZCGameHUD'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('ui/SomeNewBattlePrefab'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('ui'), undefined);
    assert.equal(bundleForPath('ui/game/ZCGameHUD'), undefined);
    assert.equal(bundleForPath('image/effects/hex_ground_glow/hex_ground_glow_01'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/barracks/barracks_skill_empty'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/map-resource/gold'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/spawn-region/frame_01'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/gameui/whh'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/settlement/title_victory'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/projectile-trails/cardBulletPea'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/bg_01'), BATTLE_BUNDLE);
    assert.equal(bundleForPath('image/concept/top_grain'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/concept/stamina'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/design/btn_01'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/baseMapBG'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/bigMapBG'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/rally/bg_status_amber'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/rally/bg_item_card'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/BigMapWorldView'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/BigMapMonsterPopup'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/RallyTeamPopup'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/RallyListPopup'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/AutoJoinPopup'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/RallyInvitePopup'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/RallyInviteAnswerPopup'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('image/conceptx/foo'), undefined);
    assert.equal(bundleForPath('ui/Role/Role'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/League/LeagueTab'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/Tower/TowerPage'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/Wall/WallPage'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/RoleSkin/RoleSkinPage'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/Treasure/TreasurePage'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/tower/amber'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/wall/book'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/roleSkin/assassin'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/tabbar/tabbar_back'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/equipdecompose/bg'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/card/card_frame'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/card_lineup/yx_img_guang_01'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/card_quality_bonus/qb_panel'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/card_board/bz_bg_01'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/carddetail_bg/kpxx_bg_04'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('image/carddetail/upgrade_popup/frame_04'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('icons/item/foo'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('config/maps/map_01'), undefined);
    assert.equal(bundleForPath('ui/main/ArenaRoot'), undefined);
    assert.equal(bundleForPath('image/artifact/霜封冰刃'), undefined);
    assert.equal(bundleForPath('image/common/icon_jinbi/spriteFrame'), undefined);
    assert.equal(bundleForPath('image/buildings/hq-base'), undefined);
    assert.equal(bundleForPath('image/decor/wasteland/st2'), undefined);
    assert.equal(bundleForPath('skel/reddot/reddot'), undefined);
    assert.equal(bundleForPath('塔防/音效/点击音效'), undefined);
});

test('bundleForPath 精确前缀优先于单段通配，不依赖登记顺序', () => {
    assert.equal(bundleForPath('ui/BigMapPage'), BIGMAP_BUNDLE);
    assert.equal(bundleForPath('ui/Role'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/Role/Role'), MAIN_PAGES_BUNDLE);
    assert.equal(bundleForPath('ui/ZCGameHUD'), BATTLE_BUNDLE);
});

test('CocosAssetService 未显式 bundle 时按路径前缀自动路由到分包', async () => {
    const requests: { path: string; bundle: string }[] = [];
    const cc = {
        Asset: class {},
        resources: { name: 'resources', load() {}, loadDir() {}, getInfoWithPath: () => null },
        assetManager: {
            preloadAny: (request: { path: string; bundle: string }, _options: unknown, done: Function) => { requests.push(request); done(null, []); },
            getBundle: (name: string) => name === 'resources' ? null : { name, load() {}, loadDir() {}, getInfoWithPath: () => null },
            loadBundle: (name: string, done: Function) => { requests.push({ path: `__bundle:${name}`, bundle: name }); done(null, { name, load() {}, loadDir() {}, getInfoWithPath: () => null }); },
        },
    };
    const { CocosAssetService } = load('assets/script/platform/cocos/CocosAssetService.ts', {
        cc,
        '../../core/asset/AssetService': { AssetPriority },
        '../../core/asset/BundleCatalog': { bundleForPath },
        '../../core/asset/ResourceLoadQueue': { ResourceLoadCancelledError },
        './AssetBundleLoader': load('assets/script/platform/cocos/AssetBundleLoader.ts', {
            cc, '../hotupdate/CocosBundleRegistry': { CocosBundleRegistry: { resolve: () => undefined } },
        }),
        './SpriteFrameGuard': { reportDeadSpriteFrames: () => {}, installBrokenFrameWatch: () => {} },
    });
    const service = new CocosAssetService();
    await service.preload('ui/ZCGameHUD', {});
    assert.deepEqual(requests.filter((r) => !r.path.startsWith('__bundle:')).map(({ path, bundle }) => ({ path, bundle })),
        [{ path: 'ui/ZCGameHUD', bundle: 'battle' }]);
    await service.preload('config/maps/map_01', {});
    assert.deepEqual(requests.filter((r) => !r.path.startsWith('__bundle:')).slice(-1).map(({ path, bundle }) => ({ path, bundle })),
        [{ path: 'config/maps/map_01', bundle: 'resources' }]);
    await service.preload('ui/main/ArenaRoot', { bundle: 'main-pages' });
    assert.deepEqual(requests.filter((r) => !r.path.startsWith('__bundle:')).slice(-1).map(({ path, bundle }) => ({ path, bundle })),
        [{ path: 'ui/main/ArenaRoot', bundle: 'main-pages' }]);
});

test('分包里每个可加载资源都必须登记到 BUNDLE_DIRECTORIES（漏了运行时落回 resources）', () => {
    const RESOURCE_EXT = new Set([
        '.prefab', '.scene', '.png', '.jpg', '.json', '.anim', '.skel', '.effect',
        '.plist', '.atlas', '.txt', '.mp3', '.ogg', '.fnt', '.spine', '.bin',
    ]);
    const IGNORED_FILES = new Set(['auto-atlas.pac']);
    const bundles: [string, string][] = [
        [BATTLE_BUNDLE, 'assets/bundles/battle'],
        [BIGMAP_BUNDLE, 'assets/bundles/bigmap'],
        [MAIN_PAGES_BUNDLE, 'assets/bundles/main-pages'],
    ];
    const misses: string[] = [];
    for (const [bundle, root] of bundles) {
        const walk = (dir: string): void => {
            for (const entry of readdirSync(dir, { withFileTypes: true })) {
                if (entry.isDirectory()) {
                    walk(join(dir, entry.name));
                    continue;
                }
                const name = entry.name;
                if (name.endsWith('.meta') || IGNORED_FILES.has(name)) continue;
                const ext = extname(name).toLowerCase();
                if (!RESOURCE_EXT.has(ext)) continue;
                const rel = relative(root, join(dir, name)).split(sep).join('/').slice(0, -ext.length);
                if (bundleForPath(rel) !== bundle) misses.push(`${bundle}:${rel}`);
            }
        };
        walk(root);
    }
    assert.deepEqual(misses, [], '这些资源没被 BUNDLE_DIRECTORIES 命中，运行时按路径加载会落回 resources');
});
