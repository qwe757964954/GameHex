/**
 * `PVP-卡牌.headIcon`（卡牌头像）的单测。
 *
 * 这一列存的**不是资源名**，而是 `icon.json` 的图标名；而且它会落到**两个目录**：
 *   - 兵种头像 `兵种_头像_*` → `ui://图标_兵种_头像/tx_icon_*` → `icons/cardHead`
 *   - 玩家头像 `图标_头像_*` → `ui://图标/图标_头像_*`       → `icons/head`
 * 目录由 **`path` 的包名**决定（`ArtPaths.ICON_PACKAGE_ART_ROOT`）。
 *
 * 为什么值得单独一个文件：这条链**每一层断了都不报错** —— 表里没填、`icon.json` 没这个 key、
 * 包名没登记、资源名在磁盘上不存在 —— 四种情况全都只表现为"卡面上那张图没出来"，
 * `resources.load` 顶多打一条 warn。所以最后一跳用「读真表 + 查真目录」钉死，不靠人眼。
 *
 * 对应实现：
 *   - 纯逻辑 `assets/script/app/HeadArtModel.ts`（零引擎，本文件直接 import）
 *   - 加载层 `assets/script/app/HeadArt.ts`（含 `cc`，本文件只测它调到的那部分口径）
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import * as ArtPaths from '../assets/script/app/ArtPaths';
import {
    EMPTY_ICON_ART, createIconArtResolver, loadIconByKey, packageFromIconPath, preloadIconKeys,
} from '../assets/script/app/HeadArtModel';
import { normalizeCardRow, parseCard } from '../assets/script/app/zcds/model/ZCGameRuntimeConfig';
import type { SpriteFrame } from 'cc';
import { assetPath } from './helpers/asset-paths';

const FRAME = { name: 'fake' } as unknown as SpriteFrame;

/** 真表：`assets/remoteRef/<表>.json`（压缩表 `{k,v,c}` 或行对象数组）。 */
function readRows(name: string): Record<string, unknown>[] {
    const raw = JSON.parse(readFileSync(`assets/remoteRef/${name}.json`, 'utf8')) as
        | Record<string, unknown>[]
        | { k: string[]; v: unknown[][] };
    if (Array.isArray(raw)) return raw;
    return raw.v.map((row) => Object.fromEntries(raw.k.map((key, i) => [key, row[i]])));
}

test('包名取 `ui://` 之后到第一个 / 之前的那段；没有 / 时为空串', () => {
    assert.equal(packageFromIconPath('ui://图标_兵种_头像/tx_icon_GB_SPL'), '图标_兵种_头像');
    assert.equal(packageFromIconPath('ui://图标/图标_头像_主角'), '图标');
    assert.equal(packageFromIconPath('ui://图标_武将/希尔瓦娜斯'), '图标_武将');
    // 没有 / → 解不出包名（无根目录 → 不该加载）
    assert.equal(packageFromIconPath('ui://什么都不带'), '');
    assert.equal(packageFromIconPath(''), '');
});

test('图标名 → 资源：目录由包名决定，包名没登记的一律 null', () => {
    const resolver = createIconArtResolver([
        // 兵种头像：老端 army.icon 那套，进 icons/cardHead
        { key: '兵种_头像_弓兵', path: 'ui://图标_兵种_头像/tx_icon_GB_SPL' },
        // 玩家头像：老端 guards.head / head 表那套，进 icons/head
        { key: '图标_头像_刺杀者', path: 'ui://图标/图标_头像_刺杀者' },
        { key: '图标_头像_凯尔萨斯', path: 'ui://图标/icon_hero_head_40010' },
        // `图标_武将` 也是玩家头像那批（general.head 用的）
        { key: '队长老头', path: 'ui://图标_武将/希尔瓦娜斯' },
        // 包名**没登记**（老端「兵种_卡牌_*」→ bz_*）：本工程没导入这批图，
        // 必须解不出来 —— 与其拼一个永远 load 不到的路径，不如明确"没有"
        { key: '兵种_卡牌_弓兵', path: 'ui://图标_兵种/bz_GB_SPL' },
        // path 为空 / key 为空 → 丢掉
        { key: '图标_头像_空路径', path: '' },
        { key: '', path: 'ui://图标/xxx' },
    ]);

    assert.deepEqual(resolver.resolve('兵种_头像_弓兵'),
        { art: 'tx_icon_GB_SPL', root: ArtPaths.CARD_HEAD_ART_ROOT }, '兵种头像进 cardHead');
    assert.deepEqual(resolver.resolve('图标_头像_刺杀者'),
        { art: '图标_头像_刺杀者', root: ArtPaths.HEAD_ART_ROOT }, '末段是中文名时照用（磁盘上就有这个文件名）');
    assert.deepEqual(resolver.resolve('图标_头像_凯尔萨斯'),
        { art: 'icon_hero_head_40010', root: ArtPaths.HEAD_ART_ROOT });
    assert.deepEqual(resolver.resolve('队长老头'),
        { art: '希尔瓦娜斯', root: ArtPaths.HEAD_ART_ROOT }, '图标_武将 也是玩家头像那批');

    assert.equal(resolver.resolve('兵种_卡牌_弓兵'), null, '未登记的包名 → null，不能拼出一个加载不到的路径');
    assert.equal(resolver.resolve('图标_头像_空路径'), null);
    assert.equal(resolver.resolve(''), null);
    assert.equal(resolver.resolve('表里没有的键'), null);
    // 表读不到时（缺 icon.json）恒 null —— 与"没这张图"同口径，调用方自然保留占位图
    assert.equal(createIconArtResolver(null).resolve('兵种_头像_弓兵'), null);
    assert.equal(createIconArtResolver(undefined).resolve('兵种_头像_弓兵'), null);
    assert.equal(EMPTY_ICON_ART.resolve('兵种_头像_弓兵'), null);

    // 两个根目录必须**不同** —— 这一列的存在理由就是它俩不是一回事
    assert.notEqual(ArtPaths.CARD_HEAD_ART_ROOT, ArtPaths.HEAD_ART_ROOT);
    assert.equal(ArtPaths.CARD_HEAD_ART_ROOT, 'icons/cardHead');
    assert.equal(ArtPaths.HEAD_ART_ROOT, 'icons/head');
});

test('loadIconByKey：解不出就**不调加载器**，且永远不 reject', async () => {
    const resolver = createIconArtResolver([
        { key: '兵种_头像_弓兵', path: 'ui://图标_兵种_头像/tx_icon_GB_SPL' },
        { key: '图标_头像_刺杀者', path: 'ui://图标/图标_头像_刺杀者' },
    ]);
    const asked: { name: string; root: string }[] = [];
    const loader = (name: string, root: string) => {
        asked.push({ name, root });
        return Promise.resolve(FRAME);
    };

    assert.equal(await loadIconByKey('兵种_头像_弓兵', resolver, loader), FRAME);
    assert.deepEqual(asked, [{ name: 'tx_icon_GB_SPL', root: ArtPaths.CARD_HEAD_ART_ROOT }]);

    // 两个根要真的分开：同一个 loader 被调用时 root 必须跟着键走
    asked.length = 0;
    await loadIconByKey('图标_头像_刺杀者', resolver, loader);
    assert.deepEqual(asked, [{ name: '图标_头像_刺杀者', root: ArtPaths.HEAD_ART_ROOT }]);

    // 解不出（键不对 / 没给 resolver / 空串）→ 一次加载都不该发：
    // 发了就是拿空串或错目录去 load，只会换回一条 warn + null，而调用方把 null 当"还没回来"白等。
    asked.length = 0;
    assert.equal(await loadIconByKey('兵种_卡牌_弓兵', resolver, loader), null);
    assert.equal(await loadIconByKey('', resolver, loader), null);
    assert.equal(await loadIconByKey('兵种_头像_弓兵', null, loader), null);
    assert.equal(await loadIconByKey('兵种_头像_弓兵', undefined, loader), null);
    assert.deepEqual(asked, [], '解不出就不该调 loader');

    // 预取：无效的跳过、有效的各调一次；**不 reject**（它是可选增强，不能把调用方带崩）
    asked.length = 0;
    await preloadIconKeys(['兵种_头像_弓兵', '', '兵种_卡牌_弓兵', '图标_头像_刺杀者'], resolver, loader);
    assert.deepEqual(asked, [
        { name: 'tx_icon_GB_SPL', root: ArtPaths.CARD_HEAD_ART_ROOT },
        { name: '图标_头像_刺杀者', root: ArtPaths.HEAD_ART_ROOT },
    ]);
    await preloadIconKeys(['兵种_头像_弓兵'], resolver, () => Promise.reject(new Error('load 炸了')));
});

test('loadIconByKey 是底层原语：加载器的错误**原样透传**', async () => {
    const resolver = createIconArtResolver([
        { key: '兵种_头像_弓兵', path: 'ui://图标_兵种_头像/tx_icon_GB_SPL' },
    ]);
    await assert.rejects(
        loadIconByKey('兵种_头像_弓兵', resolver, () => Promise.reject(new Error('load 炸了'))),
        /load 炸了/,
        '底层不吞错 —— 吞了调用方就分不清"没有这张图"和"加载器坏了"',
    );
});

/**
 * 直路径形态（2026-11-23）。
 *
 * `headIcon` / `icon` 这类格子原先只认 `icon.json` 的 key；美术换图时按习惯写成资源路径
 * （`icons/cardHead/wandouyouxia`），解析落空 ⇒ 头像整片退占位图且**不报错**。
 * 现在两种写法都认，key 优先。
 */
test('图标名也可以是直路径：真目录 / 老端包名 / 带 spriteFrame 尾巴都认', () => {
    const resolver = createIconArtResolver([
        { key: '兵种_头像_弓兵', path: 'ui://图标_兵种_头像/tx_icon_GB_SPL' },
    ]);

    // ① 真目录形态（美术现在填的就是这种）
    assert.deepEqual(resolver.resolve('icons/cardHead/wandouyouxia'),
        { art: 'wandouyouxia', root: ArtPaths.CARD_HEAD_ART_ROOT });
    assert.deepEqual(resolver.resolve('icons/head/daweitianlu'),
        { art: 'daweitianlu', root: ArtPaths.HEAD_ART_ROOT });
    // ② 老端包名形态（表里两种写法都出现过，别只认一种）
    assert.deepEqual(resolver.resolve('ui://图标_兵种_头像/wandouyouxia'),
        { art: 'wandouyouxia', root: ArtPaths.CARD_HEAD_ART_ROOT });
    assert.deepEqual(resolver.resolve('ui://图标/x'),
        { art: 'x', root: ArtPaths.HEAD_ART_ROOT });
    // ③ `spriteFrame` 尾巴（表里早期的写法）要剥掉，否则缓存键会变成
    //    `.../spriteFrame/spriteFrame`。
    assert.deepEqual(resolver.resolve('icons/head/daweitianlu/spriteFrame'),
        { art: 'daweitianlu', root: ArtPaths.HEAD_ART_ROOT });
    // ④ key 优先：同一个字符串既是 key 又能当路径时，走表（美术换了图只要改 icon.json）
    assert.deepEqual(resolver.resolve('兵种_头像_弓兵'),
        { art: 'tx_icon_GB_SPL', root: ArtPaths.CARD_HEAD_ART_ROOT });

    // ⑤ 不认的：没登记的目录（配错列的典型写法）、只有一段、空串、仅前缀/后缀含斜杠的畸形串、原型链属性名
    assert.equal(resolver.resolve('skel/豌豆射手/豌豆射手'), null, '配到「单位预设」列了，不许当头像加载');
    assert.equal(resolver.resolve('units/阿尔萨斯/阿尔萨斯'), null);
    assert.equal(resolver.resolve('icons/cardHead/'), null, '只有目录没有文件名');
    assert.equal(resolver.resolve('/wandouyouxia'), null);
    assert.equal(resolver.resolve(''), null);
    assert.equal(resolver.resolve('ui://图标_'), null, '去掉 ui:// 后无分隔符，不得用 cut=-1 截断误命中「图标」包');
    assert.equal(resolver.resolve('图标x/spriteFrame'), null, '去掉 /spriteFrame 后无分隔符，不得截断误命中「图标」包');
    assert.equal(resolver.resolve('toString/foo'), null, '原型链属性名不得误命中包名映射');
    assert.equal(resolver.resolve('ui://constructor/bar'), null, '原型链属性名不得误命中包名映射');
    assert.equal(resolver.resolve('__proto__/baz'), null, '原型链属性名不得误命中包名映射');

    const protoRowsResolver = createIconArtResolver([
        { key: 'proto_toString', path: 'ui://toString/foo' },
        { key: 'proto_constructor', path: 'ui://constructor/bar' },
    ]);
    assert.equal(protoRowsResolver.resolve('proto_toString'), null, 'icon 表中原型链包名必须忽略');
    assert.equal(protoRowsResolver.resolve('proto_constructor'), null, 'icon 表中原型链包名必须忽略');
});

test('直路径解析对「表没读到」也成立（不依赖 icon.json）', async () => {
    // `createIconArtResolver(null)` 是「icon.json 没读到」的形态：key 形态恒 null，
    // 但直路径不查表也能拆 —— 塔防这一路本来就不保证主包的表已经加载好。
    const empty = createIconArtResolver(null);
    assert.equal(empty.resolve('兵种_头像_弓兵'), null);
    assert.deepEqual(empty.resolve('icons/cardHead/wandouyouxia'),
        { art: 'wandouyouxia', root: ArtPaths.CARD_HEAD_ART_ROOT });

    const asked: { name: string; root: string }[] = [];
    const loader = (name: string, root: string) => {
        asked.push({ name, root });
        return Promise.resolve(FRAME);
    };
    assert.equal(await loadIconByKey('icons/cardHead/wandouyouxia', empty, loader), FRAME);
    assert.deepEqual(asked, [{ name: 'wandouyouxia', root: ArtPaths.CARD_HEAD_ART_ROOT }]);
});

test('parseCard 把 headIcon 带进 ZCDeckCard；留空 = undefined（不是空串）', () => {
    // 直接用**真表的一行**当夹具：`parseCard` 的必填列不少（baseHp / soilderAddTime /
    // cyclePerTierValue…），手拼 fixture 漏一个就报"必须是不小于 0 的数字"，
    // 而且那种报错跟本用例要验的 headIcon 毫无关系 —— 用真行能一次性绕开。
    const cards = readRows('pvpCard');
    // 只挑「配了 headIcon」的行 —— `deck` 列在 2026-09-20 合表时已下线，
    // 别再拿它当"出战卡"的判据（那样 find 恒 undefined，用例永远红）。
    const row = cards.find((r) => Number(r.type) === 2 && typeof r.headIcon === 'string' && r.headIcon);
    assert.ok(row, '真表里应存在"配了 headIcon"的行');

    const full = parseCard(normalizeCardRow(row!));
    assert.equal(full.headIcon, row!.headIcon);

    // 表里没这一列 → `undefined`，绝不能变成 `''`：消费方靠 `if (!card.headIcon)` 判断
    // "这张卡没有头像"，空串虽然等价，但会让人误以为是"配了、只是名字是空的"。
    const { headIcon: _dropped, ...withoutColumn } = row! as Record<string, unknown>;
    assert.equal(parseCard(normalizeCardRow(withoutColumn)).headIcon, undefined, '整列缺失');
    assert.equal(parseCard(normalizeCardRow({ ...row!, headIcon: '' })).headIcon, undefined, '留空');
});

test('真表 + 磁盘：pvpCard 的每一行 headIcon 都能解出资源名，且图确实在对应目录下', () => {
    const cards = readRows('pvpCard');
    const iconRows = readRows('icon') as { key?: unknown; path?: unknown }[];
    const resolver = createIconArtResolver(iconRows);

    const cardHead = new Set(readdirSync(assetPath('icons/cardHead')));
    const head = new Set(readdirSync(assetPath('icons/head')));

    assert.ok(cards.length >= 37, `pvpCard 应有 37 行，实际 ${cards.length}`);
    const filled: string[] = [];
    const missing: string[] = [];
    const unresolved: string[] = [];
    let blank = 0;

    for (const row of cards) {
        const id = String(row.id);
        // 未配 deck 的卡池行不能走 parseCard（会抛），所以只在出战卡/目录卡上验 headIcon 这一列。
        const headIcon = typeof row.headIcon === 'string' ? row.headIcon : '';
        if (!headIcon) {
            blank += 1;
            continue;
        }
        const target = resolver.resolve(headIcon);
        if (!target) {
            unresolved.push(`${id}(${row.name}) → ${headIcon}`);
            continue;
        }
        filled.push(headIcon);
        const pool = target.root === ArtPaths.CARD_HEAD_ART_ROOT ? cardHead : head;
        if (!pool.has(`${target.art}.png`)) missing.push(`${id}(${row.name}) → ${target.root}/${target.art}.png`);
    }

    assert.deepEqual(unresolved, [],
        'headIcon 必须在 icon.json 里且包名已登记（否则界面静默留白）');
    assert.deepEqual(missing, [], '解出来的每一张都必须已在磁盘上（否则就是 resources.load 的静默留白）');
    assert.ok(filled.length >= 32, `至少应有 32 张卡配了头像，实际 ${filled.length}`);
    assert.ok(blank >= 1, '骷髅战士 / 冰霜巨龙 / 亡灵法师 老端也没有头像，应当留空');
    assert.ok(new Set(filled).size >= 32, '角色应使用专属头像，不能全部回退到同一张兵种图');
});

test('真表 + 磁盘：monsterCard 的 headIcon 逐行可解、图确实在磁盘，主城 / 金矿留空', () => {
    // 怪物卡这一列 2026-11-23 才纳入守卫：美术把源表整列改成了直路径，写的却是 **`icons/head/*`**。
    // 两个目录不是同一批图：`cardHead` = 全身立绘 256，`head` = 头像特写 128，
    // 而兵种卡面 / 传说卡横幅的立绘要的是全身 ⇒ 直路径必须指向 cardHead，否则卡面变成"裁到胸口的头像"。
    // 所以这里禁的不是 head 目录本身（近卫卡的 `图标_头像_*` 本来就落在 head），而是**直路径写成 icons/head**。
    const cards = readRows('monsterCard');
    const resolver = createIconArtResolver(readRows('icon') as { key?: unknown; path?: unknown }[]);
    const cardHead = new Set(readdirSync(assetPath('icons/cardHead')));
    const head = new Set(readdirSync(assetPath('icons/head')));

    assert.ok(cards.length >= 39, `monsterCard 应有 39 行，实际 ${cards.length}`);
    const headPath: string[] = [];
    const unresolved: string[] = [];
    const missing: string[] = [];
    const blank: string[] = [];

    for (const row of cards) {
        const id = String(row.id);
        const headIcon = typeof row.headIcon === 'string' ? row.headIcon : '';
        if (!headIcon) {
            blank.push(id);
            continue;
        }
        if (headIcon.startsWith('icons/head/')) headPath.push(`${id}(${row.name}) → ${headIcon}`);
        const target = resolver.resolve(headIcon);
        if (!target) {
            unresolved.push(`${id}(${row.name}) → ${headIcon}`);
            continue;
        }
        const pool = target.root === ArtPaths.CARD_HEAD_ART_ROOT ? cardHead : head;
        if (!pool.has(`${target.art}.png`)) missing.push(`${id}(${row.name}) → ${target.root}/${target.art}.png`);
    }

    assert.deepEqual(unresolved, [], 'headIcon 必须能解出（key 或直路径都行，解析不了 = 界面静默留白）');
    assert.deepEqual(headPath, [], '直路径不许写 icons/head（头像特写 128）：兵种卡面要 cardHead 的全身图');
    assert.deepEqual(missing, [], '解出来的每一张都必须已在对应目录下');
    // 主城 / 金矿没有头像，冰霜巨龙 / 独眼巨人 美术还没出 —— 留空合法，但不许整列空。
    assert.deepEqual(blank.sort(), ['50001', '50002', '50038', '50039'], '留空的应只有这四行');
});

/**
 * 2026-11-10 退役：当前工程配置表零消费的 15 张民兵种族变体。
 * `pvpCard.headIcon` 与 `monsterCard.headIcon` 全不指向它们；`icon_map.json` 里同名的
 * 3 个 key 走的是 `icons/hero/` 下另一套图，不在 cardHead。名单写死在这里 = 单一真源：
 * 防止有人把退役图重新导入 cardHead。
 *
 * 2026-11-20：icon.json 里这 15 条连同老端 6 张兵种级头像（`tx_icon_DDB_HMR` 等）已整批清掉，
 * `exempt` 白名单随之取消（原注释：「策划清掉条目时把名单一起删」）—— 名单现在只剩
 * 「退役图不得再导入」这一条守卫。
 */
const RETIRED_CARD_HEAD_ARTS: readonly string[] = [
    'tx_icon_MB_BFS_KULOU', 'tx_icon_MB_BFS_SHOUREN', 'tx_icon_MB_BFS_YUREN',
    'tx_icon_MB_CQB_KULOU', 'tx_icon_MB_CQB_SHOUREN', 'tx_icon_MB_CQB_YUREN',
    'tx_icon_MB_DDB_KULOU', 'tx_icon_MB_DDB_SHOUREN', 'tx_icon_MB_DDB_YUREN',
    'tx_icon_MB_GB_KULOU', 'tx_icon_MB_GB_SHOUREN', 'tx_icon_MB_GB_YUREN',
    'tx_icon_MB_JXK_KULOU', 'tx_icon_MB_JXK_SHOUREN', 'tx_icon_MB_JXK_YUREN',
    // 老端 army / advisor / monster 独占的 6 张兵种级头像（2026-11-20 一并清条目）
    'tx_icon_DDB_HMR', 'tx_icon_FDB_yjl', 'tx_icon_MB_GB',
    'tx_icon_MB_CQB', 'tx_icon_MB_DDB', 'tx_icon_MB_BFS',
];

test('真表 + 守卫：cardHead 目录里的图与 icon.json 的「兵种_头像_*」条目一一对应', () => {
    const iconRows = readRows('icon') as { key?: unknown; path?: unknown }[];
    const resolver = createIconArtResolver(iconRows);
    const onDisk = new Set(readdirSync(assetPath('icons/cardHead'))
        .filter((f) => f.endsWith('.png')).map((f) => f.slice(0, -4)));

    const mapped = new Set<string>();
    for (const row of iconRows) {
        const key = typeof row.key === 'string' ? row.key : '';
        if (!key.startsWith('兵种_头像_')) continue;
        const target = resolver.resolve(key);
        assert.ok(target, `icon.json 里的 ${key} 必须能解出来`);
        assert.equal(target!.root, ArtPaths.CARD_HEAD_ART_ROOT);
        mapped.add(target!.art);
    }
    // 双向对应，不写死条目数：2026-11-06 补 35 张专属立绘时，硬编码的 44 整条漂掉过。
    assert.deepEqual([...mapped].filter((a) => !onDisk.has(a)), [],
        'icon.json 里每个在用兵种头像都必须已导入 icons/cardHead（否则那张卡静默留白）');
    assert.deepEqual([...onDisk].filter((a) => !mapped.has(a)), [],
        'cardHead 里不该有没登记的孤立图');
    assert.deepEqual([...RETIRED_CARD_HEAD_ARTS].filter((a) => onDisk.has(a)), [],
        '已退役的民兵种族变体不得再导入 cardHead');
});
