import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { loadViews } from './helpers/zcds-view-fixtures';

const ROOT = join(__dirname, '..');

/** 单位视图的最小桩：一根血条 + prefab 上那几个必填引用（口径同 `tests/zcds-progress.test.ts`）。 */
function unitWatch() {
    const { load, bar, cc } = loadViews();
    const view = new (load('./ZCUnitView').ZCUnitView)();
    const healthBar = bar();
    view.rootTransform = { setContentSize: () => {} };
    view.visualRoot = healthBar.node;
    view.sprite = { enabled: true, spriteFrame: null };
    view.fallback = { node: healthBar.node, enabled: false, color: null };
    view.fallbackTransform = { setContentSize: (width: number, height: number) => { view.fallback.node.size = { width, height }; } };
    view.fallbackLabel = { node: healthBar.node, enabled: true, string: '' };
    view.healthBar = healthBar;
    return { view, healthBar, cc, load };
}

/** 拿血条上的白条画布（懒建在 `HealthBar` 下）。 */
function trailOf(healthBar: any) {
    return healthBar.node.children.find((child: any) => child.name === 'ZCDamageTrail') ?? null;
}

function lastRect(cc: any, trail: any) {
    const sprite = trail.getComponent(cc.Sprite);
    const transform = trail.getComponent(cc.UITransform);
    if (!sprite || !transform) return null;
    const width = transform.contentSize.width;
    const height = transform.contentSize.height;
    return {
        x: trail.position.x - width / 2,
        y: trail.position.y - height / 2,
        width,
        height,
    };
}

// ============================================================
// 一、纯函数：0.13s 时间窗 / smoothstep 收缩 / 区间宽度
// ============================================================

test('白条时间窗 0.13s：两端都慢、单调收窄，非法时间当成「刚开始」', () => {
    const { load } = loadViews();
    const {
        HEALTH_BAR_DAMAGE_TRAIL_SECONDS,
        healthBarDamageTrailScale,
    } = load('./ZCGameViewUtil');

    assert.equal(HEALTH_BAR_DAMAGE_TRAIL_SECONDS, 0.13, '需求给定的时长');

    // 起点满宽、到点收干净（左闭右开：满 0.13s 就没有了）。
    assert.equal(healthBarDamageTrailScale(0), 1);
    assert.equal(healthBarDamageTrailScale(-0.01), 1, '起点之前按「刚开始」画，不出现负宽');
    assert.equal(healthBarDamageTrailScale(0.13), 0);
    assert.equal(healthBarDamageTrailScale(0.2), 0, '过点之后一律 0');
    assert.equal(healthBarDamageTrailScale(Number.NaN), 1, '时间脏了就退化成满宽，别缩成一条错帧');

    // 严格单调收窄。
    let previous = Number.POSITIVE_INFINITY;
    for (let step = 0; step <= 13; step += 1) {
        const value = healthBarDamageTrailScale(step * 0.01);
        assert.ok(value <= previous, `t=${step * 0.01}s 不该反而变宽`);
        previous = value;
    }

    // smoothstep 的特征：两端速度都为 0（前 1% 几乎没动、最后 1% 几乎已收干净），
    // 这正是「缓动」与线性的区别，也是这条用例要钉住的东西。
    assert.ok(healthBarDamageTrailScale(0.0013) > 0.999, '起步很慢');
    assert.ok(healthBarDamageTrailScale(0.1287) < 0.001, '收尾很慢');
    // 中点正好一半（smoothstep(0.5) = 0.5）。
    assert.ok(Math.abs(healthBarDamageTrailScale(0.065) - 0.5) < 1e-9);
});

test('白条宽度 = 总长 ×（扣血前 − 当前）× 收缩比例，回血/无变化/脏参数一律 0', () => {
    const { load } = loadViews();
    const { healthBarDamageTrailWidth } = load('./ZCGameViewUtil');

    // 100 长、从满血掉到 40%：刚挨打时 60 宽，半程 30，到点 0。
    assert.equal(healthBarDamageTrailWidth(100, 0.4, 1, 0), 60);
    assert.ok(Math.abs(healthBarDamageTrailWidth(100, 0.4, 1, 0.065) - 30) < 1e-9);
    assert.equal(healthBarDamageTrailWidth(100, 0.4, 1, 0.13), 0);

    // 掉血前的比例只取「扣血前的那条边」，不是旧血量本身。
    assert.ok(Math.abs(healthBarDamageTrailWidth(100, 0.7, 0.9, 0) - 20) < 1e-9);

    // 回血 / 没掉血 / 参数非法：不画。
    assert.equal(healthBarDamageTrailWidth(100, 0.9, 0.5, 0), 0, '回血不起白条');
    assert.equal(healthBarDamageTrailWidth(100, 0.5, 0.5, 0), 0, '没掉血不起白条');
    assert.equal(healthBarDamageTrailWidth(0, 0.4, 1, 0), 0, '没有长度');
    assert.equal(healthBarDamageTrailWidth(Number.NaN, 0.4, 1, 0), 0);
    assert.equal(healthBarDamageTrailWidth(100, Number.NaN, 1, 0), 0);

    // 比例先钳到 0~1：扣血前后的值脏了也不该算出超额宽度。
    assert.ok(healthBarDamageTrailWidth(100, -1, 2, 0) <= 100);
});

// ============================================================
// 二、单位血条：扣血那一下起白条、0.13s 内从右往左缩没
// ============================================================

test('单位血条扣血：白色段贴着填充右缘起步，0.13s 收没后关掉画布', () => {
    const { view, healthBar, cc } = unitWatch();
    const unit = { hp: 100, maxHp: 100, battleState: 'idle' };
    const definition = { hero: false };
    const render = (now: number) => view.render({ unit, definition, x: 0, y: 0, now });

    // 满血静置：连画布都不该建（白条是"掉血才有"的东西）。
    render(0);
    assert.equal(trailOf(healthBar), null, '没掉过血不该建白条画布');

    // 挨一下 100 → 60：白条正好盖住「扣掉的那 40%」。
    unit.hp = 60;
    render(1);
    const trail = trailOf(healthBar);
    assert.ok(trail, '掉血后必须有白条画布');
    assert.equal(trail.active, true);
    const totalLength = healthBar.totalLength;
    const fillLeft = healthBar.barSprite.node.position.x;
    const rect = lastRect(cc, trail);
    assert.ok(rect, '白条要真的画出来');
    assert.ok(Math.abs(rect.width - totalLength * 0.4) < 1e-6, `刚挨打时白条是满宽（实际 ${rect.width}）`);
    // 🔴 左缘 = 填充条的右缘（不是填充左边）：白条覆盖的是**被扣掉**的那一段。
    assert.ok(Math.abs(rect.x - (fillLeft + totalLength * 0.6)) < 1e-6,
        '白条左缘必须齐着填充右缘');
    assert.equal(rect.height, view.barFillHeight, '白条高度 = 填充条高度（不另行放大）');
    // 垫在填充条下面：子节点序 = 渲染顺序，重叠只可能是亚像素，由填充压住白条。
    assert.equal(healthBar.node.children[0], trail, '白条要是 HealthBar 的第一个子节点');

    // 半程：smoothstep(0.5) = 0.5 ⇒ 宽度减半（左缘不动，右缘往左走）。
    render(1.065);
    const half = lastRect(cc, trail);
    assert.ok(Math.abs(half.width - totalLength * 0.2) < 1e-6, `半程剩一半（实际 ${half.width}）`);
    assert.ok(Math.abs(half.x - rect.x) < 1e-6, '左缘钉在填充右缘：只有右缘在动');

    // 0.13s 到点：白条节点与 Sprite 一起关掉。
    render(1.13);
    assert.equal(trail.active, false, '0.13s 后必须收干净');
    assert.equal(trail.getComponent(cc.Sprite).enabled, false, '收手要关闭 Sprite');
});

test('单位血条扣血：白条中途再挨打就按「新的填充右缘 → 这次扣血前的边」重新计时', () => {
    const { view, healthBar, cc } = unitWatch();
    const unit = { hp: 100, maxHp: 100, battleState: 'idle' };
    const definition = { hero: false };
    const render = (now: number) => view.render({ unit, definition, x: 0, y: 0, now });

    render(0);
    unit.hp = 60;
    render(1);
    const trail = trailOf(healthBar);
    const totalLength = healthBar.totalLength;
    const fillLeft = healthBar.barSprite.node.position.x;

    // 白条还在收（1.05s，已缩掉一部分）时又掉血 60 → 30。
    unit.hp = 30;
    render(1.05);
    const rect = lastRect(cc, trail);
    // 这次的白条只覆盖「60% → 30%」这 30%，且从**当前**填充右缘起步。
    assert.ok(Math.abs(rect.width - totalLength * 0.3) < 1e-6, `新白条只覆盖这一下扣的血（实际 ${rect.width}）`);
    assert.ok(Math.abs(rect.x - (fillLeft + totalLength * 0.3)) < 1e-6, '起点跟着填充右缘一起左移');
    assert.equal(trail.active, true);
});

test('单位血条：回血与「血量不变的重渲染」都不起白条', () => {
    const { view, healthBar, cc } = unitWatch();
    const unit = { hp: 100, maxHp: 100, battleState: 'idle' };
    const definition = { hero: false };
    const render = (now: number) => view.render({ unit, definition, x: 0, y: 0, now });

    render(0);
    unit.hp = 60;
    render(1);
    render(1.2);                       // 0.13s 之后白条已收干净
    const trail = trailOf(healthBar);
    assert.equal(trail.active, false);

    // 回血（60 → 90）不该冒出白条。
    unit.hp = 90;
    render(2);
    assert.equal(trail.active, false, '回血不是「扣血」');
    assert.equal(trail.getComponent(cc.Sprite).enabled, false);
});

// ============================================================
// 三、复用复位 + 接线守卫
// ============================================================

test('白条复位：换单位/换局后第一帧满血，不许带着上一条命的白条', () => {
    const { load, bar } = loadViews();
    const { ZCHealthBarDamageTrail } = load('./ZCHealthBarDamageTrail');
    const healthBar = bar();
    const trail = new ZCHealthBarDamageTrail();

    // 建立基线后掉血，白条出现；返回值就是「这一帧还画着」。
    assert.equal(trail.render(healthBar, 1, 0), false, '第一帧只记基线');
    assert.equal(trail.render(healthBar, 0.5, 1), true, '掉血那一帧起白条');
    assert.equal(trail.render(healthBar, 0.5, 1.065), true, '半程仍在动');
    const node = healthBar.node.children.find((child: any) => child.name === 'ZCDamageTrail');
    assert.equal(node.active, true);

    // 0.13s 到点：返回 false（调用方据此出队），画布关掉。
    assert.equal(trail.render(healthBar, 0.5, 1.13), false);
    assert.equal(node.active, false);

    // 复位后重新给满血：上一帧的 `lastRatio` 不能留在 0.5 上再算出一条白条。
    trail.render(healthBar, 0.5, 1.5);
    trail.reset();
    assert.equal(trail.render(healthBar, 1, 2), false, '复位后第一帧满血不该有白条');
    assert.equal(node.active, false);

    // 复位是幂等的（单位可能连续复位两次）。
    trail.reset();
    trail.reset();
    assert.equal(node.active, false);
});

test('地块条的白条挂逐帧集合：静态刷新登记、动态帧推进（0.13s 比 0.15s 节流还短）', () => {
    const world = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCGameRenderWorld.ts'), 'utf8');
    const hexView = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCHexView.ts'), 'utf8');

    // 视图侧：静态刷新算比例 + 登记，动态帧只按时间轴重算宽度。
    assert.match(hexView, /isHealthBarTrailAnimating\(\): boolean/, '要能问"还在收吗"');
    assert.match(hexView, /advanceHealthBarTrail\(now: number\): boolean/, '要能被动态帧推进');
    assert.match(hexView, /this\.lastBarRatio = healthBarRatio\(barHp, barMaxHp\);/, '比例在静态刷新里算一次');

    // 渲染世界侧：集合 + 登记 + 出队 + 换局清空。
    assert.match(world, /private readonly healthBarTrailHexes = new Set<number>\(\)/);
    assert.match(world, /if \(view\.isHealthBarTrailAnimating\(\)\) this\.healthBarTrailHexes\.add\(state\.id\)/,
        '静态刷新时把刚掉血的格子挂进集合');
    assert.match(world, /this\.healthBarTrailHexes\.clear\(\);/, '换局/换图必须清集合');

    // 🔴 必须在 renderDynamic 里跑：留在 renderStatic（0.15s）里会"闪一帧就没"。
    const dynamic = world.slice(world.indexOf('renderDynamic(frame: ZCGameRenderFrame, events'),
        world.indexOf('renderDynamic(frame: ZCGameRenderFrame, events') + 1200);
    assert.match(dynamic, /this\.renderHealthBarTrails\(frame\);/, '白条推进必须挂在 renderDynamic');
    assert.ok(!/renderStatic\(frame: ZCGameRenderFrame\)[\s\S]{0,300}renderHealthBarTrails/.test(world),
        '不许挂回静态刷新');
});

test('接线：单位条与地块条都走同一个白条类，且不许退回 tween / 定时器', () => {
    const unitView = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCUnitView.ts'), 'utf8');
    const hexView = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCHexView.ts'), 'utf8');
    for (const [name, source] of [['ZCUnitView', unitView], ['ZCHexView', hexView]] as const) {
        assert.match(source, /private readonly damageTrail = new ZCHealthBarDamageTrail\(\)/, `${name} 要持有白条实例`);
        assert.match(source, /this\.damageTrail\.reset\(\)/, `${name} 复用/换局必须复位白条`);
        assert.match(source, /this\.damageTrail\.render\(/, `${name} 每帧要把比例喂给白条`);
        assert.match(source, /healthBarRatio\(/, `${name} 的比例要取共享口径，别自己再钳一遍`);
    }

    const trailSource = readFileSync(join(ROOT, 'assets/script/app/zcds/view/ZCHealthBarDamageTrail.ts'), 'utf8');
    assert.ok(!/tween\(/.test(trailSource), '白条是纯函数时间轴，禁止 tween');
    assert.ok(!/schedule\(|setTimeout\(/.test(trailSource), '禁止定时器：掉帧会漂');
    // 时长真源只有一处：这份实现引用 ZCGameViewUtil 的常量，不许自己再定义一个 0.13。
    assert.match(trailSource, /HEALTH_BAR_DAMAGE_TRAIL_SECONDS/, '要引用共享时长常量');
    assert.ok(!/(const|let)\s+\w*(TRAIL|DAMAGE)\w*SECONDS\s*=/.test(trailSource),
        '别在实现里另写一份时长');
    const primitiveSource = readFileSync(join(ROOT, 'assets/script/app/common/CommonPrimitiveFrames.ts'), 'utf8');
    // 防回归：运行时创建的纯白 / 柔光 Texture2D 必须显式关闭 packable 并走 uploadData，
    // 禁止用 Uint8Array 构造 ImageAsset 进动态合图触发 WebGL texSubImage2D 崩溃。
    assert.match(trailSource, /getSharedWhiteFrame\(/, '掉血白条复用公共纯白原语帧');
    assert.match(primitiveSource, /frame\.packable = false;/, '运行期原语图必须禁入动态合图');
    assert.match(primitiveSource, /texture\.uploadData\(/, '运行期原语图必须走 uploadData Buffer 上传');
    assert.ok(!/new ImageAsset\(/.test(primitiveSource), '禁止构造内存 ImageAsset 误触 DynamicAtlas copyTexImagesToTexture');
});

// ============================================================
// 四、首领大血条：同一套白条 + 首领单位不叠小血条
// ============================================================

test('首领大血条扣血：同一套白条贴着填充右缘起步，0.13s 内收没（逐帧 advance）', () => {
    const { load, FakeNode, cc } = loadViews();
    const { ZCHudBossPanel } = load('./ZCHudBossPanel');
    const barNode = new FakeNode('Bar');
    const fillNode = new FakeNode('Fill');
    fillNode.setParent(barNode);
    const hpTextNode = new FakeNode('HpText');
    hpTextNode.setParent(barNode);
    const boss = new ZCHudBossPanel();
    const hpFill = { fillRange: 1, node: fillNode };
    const hpLabel = { string: '' };
    Object.assign(boss, {
        hpFill, hpLabel,
        waveLabel: { string: '', fontSize: 0, lineHeight: 0, outlineWidth: 0 },
        nameLabel: { string: '', node: new FakeNode('BossName') },
        portraitIcon: { node: new FakeNode('Portrait'), spriteFrame: null },
        barVisible: true,
    });
    const progress = (hp: number, maxHp: number) => ({
        totalWaves: 8, spawnedWaves: 1, currentWaveId: 1, nextWaveId: 2,
        secondsUntilNextWave: 1, aliveEnemies: 1, currentWaveHp: hp, currentWaveMaxHp: maxHp,
        currentWaveHpRate: 1, currentWaveCardId: '68010', currentWaveIsBoss: true,
    });
    const trailNodeOf = () =>
        barNode.children.find((child: any) => child.name === 'ZCDamageTrail') ?? null;

    // 满血静置：不建白条画布（Bar 下只有 prefab 的 Fill / HpText）；口径 ≤1000 只有一条 → 数字 ×1。
    boss.render(progress(100, 100), '怪', null);
    assert.equal(trailNodeOf(), null, '没掉血不建白条');
    assert.equal(hpLabel.string, '×1');

    // 挨一下 100 → 60：白条盖住扣掉的 40%，左缘钉在红色填充当前右缘。
    boss.render(progress(60, 100), '怪', null);
    assert.equal(hpLabel.string, '×1');
    const trailNode = trailNodeOf();
    assert.ok(trailNode, '掉血后挂白条画布');
    assert.equal(barNode.children[0], fillNode, 'Fill 垫在 Bar 最下层');
    assert.ok(trailNode.getSiblingIndex() > fillNode.getSiblingIndex(), '白条压在血条层之上');
    assert.ok(hpTextNode.getSiblingIndex() > trailNode.getSiblingIndex(), '白条在 HpText 下面');
    assert.equal(trailNode.active, true);
    const rectOf = () => lastRect(cc, trailNode);
    const rect = rectOf()!;
    assert.ok(Math.abs(rect.width - 363 * 0.4) < 1e-6, `刚掉血白条是满宽（实际 ${rect.width}）`);
    assert.ok(Math.abs(rect.x - (-363 / 2 + 363 * 0.6)) < 1e-6, '左缘齐着红色填充当前右缘');
    assert.equal(rect.height, 21, '白条高度 = Bar/Fill 21 高');
    const fillColor = trailNode.getComponent(cc.Sprite).color;
    assert.ok(fillColor.r === 255 && fillColor.g === 255 && fillColor.b === 255, '纯白');

    // 每帧 advance：半程宽度减半（smoothstep(0.5)=0.5），左缘不动、右缘往左收。
    boss.advance(0.065);
    const half = rectOf()!;
    assert.ok(Math.abs(half.width - 363 * 0.2) < 1e-6, `半程剩一半（实际 ${half.width}）`);
    assert.ok(Math.abs(half.x - rect.x) < 1e-6, '左缘不动，只有右缘在动');

    // 0.13s 到点：节点与 Sprite 关掉。
    boss.advance(0.065);
    assert.equal(trailNode.active, false, '0.13s 后收干净');
    assert.equal(trailNode.getComponent(cc.Sprite).enabled, false, '收手要关闭 Sprite');

    // 收起血条组要复位白条；再亮起不带着上一波残影。
    boss.render(progress(50, 100), '怪', null);
    assert.equal(trailNode.active, true);
    boss.setBossBarVisible(false);
    assert.equal(trailNode.active, false, '非 BOSS / 隐藏时复位白条');
});

test('首领大血条多层：4500 → 5 条（每条 900）同块重叠，数字 ×5，红/橙/紫相邻不同且最底下恒红，白条只跟最高条', () => {
    const { load, FakeNode, cc } = loadViews();
    const { ZCHudBossPanel } = load('./ZCHudBossPanel');
    const { ZC_BOSS_HP_BAR_COLORS } = load('./ZCBossHpBars');
    const barNode = new FakeNode('Bar');
    const fillNode = new FakeNode('Fill');
    fillNode.setParent(barNode);
    const hpTextNode = new FakeNode('HpText');
    hpTextNode.setParent(barNode);
    const boss = new ZCHudBossPanel();
    const hpFill = { fillRange: 1, node: fillNode };
    const hpLabel = { string: '' };
    Object.assign(boss, {
        hpFill, hpLabel,
        waveLabel: { string: '', fontSize: 0, lineHeight: 0, outlineWidth: 0 },
        nameLabel: { string: '', node: new FakeNode('BossName') },
        portraitIcon: { node: new FakeNode('Portrait'), spriteFrame: null },
        barVisible: true,
    });
    const progress = (hp: number, maxHp: number) => ({
        totalWaves: 8, spawnedWaves: 1, currentWaveId: 1, nextWaveId: 2,
        secondsUntilNextWave: 1, aliveEnemies: 1, currentWaveHp: hp, currentWaveMaxHp: maxHp,
        currentWaveHpRate: 1, currentWaveCardId: '68010', currentWaveIsBoss: true,
    });
    const stripOf = (index: number) =>
        barNode.children.find((child: any) => child.name === `ZCBossHpBar_${index}`) ?? null;
    const visibleBars = () => [
        { node: fillNode, isFill: true },
        ...[1, 2, 3, 4, 5, 6].map(index => ({ node: stripOf(index), isFill: false })),
    ].filter(bar => bar.isFill || (bar.node && bar.node.active));

    // 4500 → ceil(4500/1000)=5 条、每条 900；满血：Fill(红) + 4 条额外条，数字 ×5。
    boss.render(progress(4500, 4500), '怪', null);
    assert.equal(hpLabel.string, '×5');
    assert.equal(hpFill.fillRange, 1, '最底下红条满条');
    assert.equal(barNode.children.length, 6, 'Bar 下 = Fill + 4 条额外条 + HpText（白条尚未建）');
    const fillTransform = fillNode.getComponent(cc.UITransform);
    assert.equal(fillTransform.contentSize.width, 363, '红条整块宽');
    assert.equal(fillTransform.contentSize.height, 21, '红条整条高（不再分槽）');
    assert.equal(fillNode.position.y, 0, '红条居中，与上层条重叠');

    const colors: Array<{ r: number; g: number; b: number }> = [{ r: 252, g: 63, b: 67 }];
    for (let index = 1; index < 5; index += 1) {
        const strip = stripOf(index);
        assert.ok(strip && strip.active, `第 ${index} 条要显示`);
        const sprite = strip.getComponent(cc.Sprite);
        const color = sprite.color;
        colors.push({ r: color.r, g: color.g, b: color.b });
        const expected = ZC_BOSS_HP_BAR_COLORS[index % 3];
        assert.equal(color.r, expected.r, `第 ${index} 条颜色取第 ${index % 3} 号色`);
        assert.equal(color.g, expected.g);
        assert.equal(color.b, expected.b);
        const transform = strip.getComponent(cc.UITransform);
        assert.equal(transform.contentSize.width, 363, '满血每条都满宽');
        assert.equal(transform.contentSize.height, 21, '每条都是整条 21 高（重叠，不切竖槽）');
        assert.ok(Math.abs(strip.position.x) < 1e-6, '所有条压在同一块填充区中心');
        assert.ok(Math.abs(strip.position.y) < 1e-6, '上下条同高重叠（不是上下并列分槽）');
        assert.ok(strip.getSiblingIndex() > fillNode.getSiblingIndex(), '层号越大越后画（盖在下层之上）');
        assert.ok(strip.getSiblingIndex() < hpTextNode.getSiblingIndex(), 'HpText 压在血条层上面');
    }
    assert.ok(stripOf(1)!.getSiblingIndex() < stripOf(2)!.getSiblingIndex());
    assert.ok(stripOf(2)!.getSiblingIndex() < stripOf(3)!.getSiblingIndex());
    assert.ok(stripOf(3)!.getSiblingIndex() < stripOf(4)!.getSiblingIndex());
    // 红 → 橙 → 紫 → 红 → 橙：最底下恒红、相邻不同（3 色循环，超过 3 条会回到红）。
    assert.deepEqual(colors.map(c => `${c.r},${c.g},${c.b}`), [
        '252,63,67', '255,146,48', '168,92,255', '252,63,67', '255,146,48',
    ]);
    for (let index = 1; index < colors.length; index += 1) {
        assert.notDeepEqual(colors[index], colors[index - 1], '相邻两条颜色必须不同');
    }

    // 4500 → 3900（扣 600）：仍 5 条，最高一条（第 4 条）按 3900/900 - 4 = 1/3 收短，右缘露出下面一条。
    boss.render(progress(3900, 4500), '怪', null);
    assert.equal(hpLabel.string, '×5');
    const topStrip = stripOf(4)!;
    assert.ok(Math.abs(topStrip.getComponent(cc.UITransform).contentSize.width - 363 / 3) < 1e-6,
        '最高条按 topRatio 收短');
    assert.ok(Math.abs(topStrip.position.x - (-363 / 2 + (363 / 3) / 2)) < 1e-6, '收短的最高条仍贴左');
    assert.equal(topStrip.position.y, 0, '最高条仍与下层同高重叠');
    assert.equal(stripOf(3)!.getComponent(cc.UITransform).contentSize.width, 363, '下面一条仍满宽，从右缘露出');
    const trailNode = barNode.children.find((child: any) => child.name === 'ZCDamageTrail');
    assert.ok(trailNode, '掉血后建白条');
    assert.ok(trailNode.getSiblingIndex() > topStrip.getSiblingIndex(), '白条要压在最高条（及下层条）上面');
    assert.ok(trailNode.getSiblingIndex() < hpTextNode.getSiblingIndex(), '白条在 HpText 下面');
    const trailRect = lastRect(cc, trailNode)!;
    assert.equal(trailRect.height, 21, '白条高度 = 整条 21（与重叠血条同高）');
    assert.ok(Math.abs(trailRect.width - 363 * (1 - 1 / 3)) < 1e-6, `白条盖住最高条被扣掉的 2/3（实际 ${trailRect.width}）`);
    assert.ok(Math.abs(trailRect.x - (-363 / 2 + 363 * (1 / 3))) < 1e-6, '白条左缘齐着最高条当前右缘');
    assert.ok(Math.abs(trailRect.y - (-21 / 2)) < 1e-6, '白条整条居中（同块重叠）');

    // 3600 = 4 × 900：最高一条打空消失，剩 4 条，数字 ×4；新顶条是满的，白条随打空收干净。
    boss.render(progress(3600, 4500), '怪', null);
    assert.equal(hpLabel.string, '×4');
    assert.equal(stripOf(4).active, false, '打空的最高条隐藏');
    assert.equal(stripOf(3).active, true);
    assert.equal(stripOf(3).getComponent(cc.UITransform).contentSize.width, 363, '新最高条是满条');
    assert.equal(hpFill.fillRange, 1, '红条仍满条');
    assert.equal(trailNode.active, false, '顶条打空后白条收起（新顶条没有掉血段）');

    // 再挨一下 3600 → 3400：白条改跟新的最高条（第 3 条），按 7/9 宽度盖住扣掉的 2/9。
    boss.render(progress(3400, 4500), '怪', null);
    assert.equal(hpLabel.string, '×4');
    assert.equal(trailNode.active, true);
    assert.equal(stripOf(3).getComponent(cc.UITransform).contentSize.width, 363 * 7 / 9, '新最高条按 7/9 收短');
    const activeRect = lastRect(cc, trailNode)!;
    assert.ok(Math.abs(activeRect.y - (-21 / 2)) < 1e-6, '白条仍占满整条高度居中');
    assert.ok(Math.abs(activeRect.width - 363 * (1 - 7 / 9)) < 1e-6, `白条只盖这一下扣掉的 2/9（实际 ${activeRect.width}）`);
    assert.ok(Math.abs(activeRect.x - (-363 / 2 + 363 * 7 / 9)) < 1e-6, '白条左缘齐着新最高条当前右缘');

    // 只剩 1 条（≤900）：红条才按比例缩短，额外条全隐藏，数字 ×1。
    boss.render(progress(450, 4500), '怪', null);
    assert.equal(hpLabel.string, '×1');
    assert.equal(stripOf(1).active, false);
    assert.equal(stripOf(2).active, false);
    assert.equal(stripOf(3).active, false);
    assert.ok(Math.abs(hpFill.fillRange - 0.5) < 1e-6, '最后一条红条按 450/900 缩一半');
    assert.equal(fillNode.getComponent(cc.UITransform).contentSize.width, 363, '红条几何仍是整条（靠 fillRange 收短）');
    assert.ok(Math.abs(lastRect(cc, trailNode)!.y - (-21 / 2)) < 1e-6, '白条仍居中');

    // 打空：×0、红条填充清空、额外条全隐藏。
    boss.render(progress(0, 4500), '怪', null);
    assert.equal(hpLabel.string, '×0');
    assert.equal(hpFill.fillRange, 0);
    assert.equal(visibleBars().length, 1, '只剩 Fill 本身（fillRange=0 不可见）');
});

test('首领大血条按章节配置 bossHpShow 分条：20000/格时 100000 → 5 条 × 20000（×5），未配置回退 1000', () => {
    const { load, FakeNode, cc } = loadViews();
    const { ZCHudBossPanel } = load('./ZCHudBossPanel');
    const barNode = new FakeNode('Bar');
    const fillNode = new FakeNode('Fill');
    fillNode.setParent(barNode);
    const hpTextNode = new FakeNode('HpText');
    hpTextNode.setParent(barNode);
    const boss = new ZCHudBossPanel();
    const hpFill = { fillRange: 1, node: fillNode };
    const hpLabel = { string: '' };
    Object.assign(boss, {
        hpFill, hpLabel,
        waveLabel: { string: '', fontSize: 0, lineHeight: 0, outlineWidth: 0 },
        nameLabel: { string: '', node: new FakeNode('BossName') },
        portraitIcon: { node: new FakeNode('Portrait'), spriteFrame: null },
        barVisible: true,
    });
    const progress = (hp: number, maxHp: number, bossHpShow?: number) => ({
        totalWaves: 8, spawnedWaves: 1, currentWaveId: 1, nextWaveId: 2,
        secondsUntilNextWave: 1, aliveEnemies: 1, currentWaveHp: hp, currentWaveMaxHp: maxHp,
        currentWaveHpRate: 1, currentWaveCardId: '68010', currentWaveIsBoss: true,
        ...(bossHpShow !== undefined ? { bossHpShow } : {}),
    });
    const stripOf = (index: number) =>
        barNode.children.find((child: any) => child.name === `ZCBossHpBar_${index}`) ?? null;

    // 100000 上限、20000/格：ceil(100000/20000)=5 条，每条 20000，满血 ×5。
    boss.render(progress(100000, 100000, 20000), '怪', null);
    assert.equal(hpLabel.string, '×5');
    assert.equal(hpFill.fillRange, 1, '最底红条满条');
    for (let index = 1; index < 5; index += 1) {
        assert.equal(stripOf(index)?.active, true, `第 ${index} 条显示`);
    }
    assert.equal(stripOf(5), null, '只有 5 条，不建第 6 条');

    // 掉到 50000：2.5 条 → ×3，最高条（第 2 条）半宽，下两条满宽。
    boss.render(progress(50000, 100000, 20000), '怪', null);
    assert.equal(hpLabel.string, '×3');
    assert.equal(stripOf(2)?.active, true);
    assert.ok(Math.abs(stripOf(2)!.getComponent(cc.UITransform).contentSize.width - 363 * 0.5) < 1e-6,
        '最高条按 0.5 收短');
    assert.equal(stripOf(1)!.getComponent(cc.UITransform).contentSize.width, 363);
    assert.equal(stripOf(3)?.active, false, '下面条隐藏（只剩 3 条）');
    assert.equal(stripOf(4)?.active, false);
    const trailNode = barNode.children.find((child: any) => child.name === 'ZCDamageTrail');
    assert.ok(trailNode, '掉血建白条');
    assert.ok(trailNode.getSiblingIndex() < hpTextNode.getSiblingIndex(), '白条压在层上、HpText 下');

    // 换章节 30000/格：100000 → ceil(100000/30000)=4 条 × 25000，×4。
    boss.render(progress(100000, 100000, 30000), '怪', null);
    assert.equal(hpLabel.string, '×4');
    assert.equal(stripOf(3)?.active, true);
    assert.equal(stripOf(4)?.active, false);

    // 未带配置 / 非法配置：回退旧口径 1000。
    boss.render(progress(4500, 4500), '怪', null);
    assert.equal(hpLabel.string, '×5');
    boss.render(progress(4500, 4500, 0), '怪', null);
    assert.equal(hpLabel.string, '×5');
    boss.render(progress(4500, 4500, Number.NaN), '怪', null);
    assert.equal(hpLabel.string, '×5');
});

test('首领单位（defenceBoss）头顶不叠小血条：受伤也不亮条、不建白条', () => {
    const { view, healthBar } = unitWatch();
    const unit = { hp: 100, maxHp: 100, battleState: 'idle', defenceBoss: true };
    const definition = { hero: false };
    view.render({ unit, definition, x: 0, y: 0, now: 0 });
    assert.equal(healthBar.node.active, false, '首领单位隐藏单位小血条（由 HUD 首领大血条显示）');
    unit.hp = 50;
    view.render({ unit, definition, x: 0, y: 0, now: 0.2 });
    assert.equal(healthBar.node.active, false, '受伤也不亮小血条');
    assert.equal(trailOf(healthBar), null, '不建白条画布');
});
