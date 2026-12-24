import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
    RecruitAction, RecruitItemTone, defaultRecruitTowerId, isRecruitResultUnconfirmed, markRecruitResultUnconfirmed,
    mergeRewards, recruitCardView, recruitDetailView, recruitRateItems, recruitRates, recruitResultDialog, recruitView,
    resetRecruitResultUnconfirmed, validRecruitConfig, type RecruitConfig, type RecruitDrop,
} from '../assets/script/app/tower/TowerRecruitModel';
import {
    applyFormationDraftSlot, buildTowerGrowthView, buildTowerView, canPerformTowerAction, formatSkillEffect, formatTowerBadgeText,
    planFormationSaveOps, resolveFormationCardAction, resolveFormationSlotAction, toggleFormationDraftCard,
    TowerAction, TowerGrowthTab, towerQualityFrameIndex, type TowerConfig, type TowerGrade, type TowerLevel,
} from '../assets/script/app/tower/TowerModel';
import {
    EMPTY_ENTRANCE_PLAYER_STATE, findBlockingEntranceCondition, indexOpenRowsByRefId, type EntranceVisibleRow,
} from '../assets/script/app/main/MainEntranceVisible';
import { parseZCModifierCatalogs } from '../assets/script/app/zcds/model/ZCModifierRuntime';
import { ccStub, loadTsModule } from './helpers/cc-sandbox';

function rows<T>(name: string, table?: string): T[] {
    const data = JSON.parse(readFileSync(new URL(`../assets/remoteRef/${name}.json`, import.meta.url), 'utf8'));
    const { k, v } = (table ? data[table] : data) as { k: string[]; v: unknown[][] };
    return v.map(row => Object.fromEntries(k.map((key, index) => [key, row[index]])) as T);
}

const configs = rows<TowerConfig>('towerDefence');
const levels = rows<TowerLevel>('towerLevel');
const grades = rows<TowerGrade>('towerGrade');
const catalog = parseZCModifierCatalogs([], [], { pvpSkillPlan: rows<Record<string, unknown>>('pvpSkillPlan') });
const arrow = { id: 69001, level: 10, curQuality: 1, battle: 1 };
const coil = { id: 69002, level: 30, curQuality: 1, battle: 0 };
const items = new Map([['10902', 10], ['19001', 20], ['19003', 50]]);
const view = (id: number, gold = 242, towers = [arrow, coil]) =>
    buildTowerView(configs, levels, grades, catalog, towers, id, items, gold);

test('tower opens at role level 5 without chapter clear data', () => {
    const entries = rows<EntranceVisibleRow & { url: string; tipShow: string }>('refSmallAll', 'open');
    const tower = entries.find(entry => entry.url === 'LayerGuards');
    assert.ok(tower);
    const byRefId = indexOpenRowsByRefId(entries);
    const blocked = (roleLevel: number, guardExists = false) => findBlockingEntranceCondition(tower, byRefId, {
        ...EMPTY_ENTRANCE_PLAYER_STATE, hasRole: true, roleLevel, guardExists,
    });
    assert.equal(tower.tipShow, '5级解锁');
    assert.equal(blocked(4)?.type, 'guardsExist');
    assert.equal(blocked(5), undefined);
    assert.equal(blocked(20), undefined);
    assert.equal(blocked(4, true), undefined);
});

test('tower growth popup presents inherit, bonus, skills and materials for grade and level tabs', () => {
    const state = view(69001);
    const grade = buildTowerGrowthView(state, TowerGrowthTab.Grade);
    assert.equal(grade.tab, TowerGrowthTab.Grade);
    assert.equal(grade.owned, true);
    assert.equal(grade.actionLabel, '升品');
    assert.equal(grade.maxed, false);
    assert.equal(grade.canAction, true);
    assert.equal(grade.inherit, 25);
    assert.equal(grade.nextInherit, 30);
    assert.equal(grade.inheritCompare, true);
    assert.deepEqual(grade.bonus, { name: '攻击力', now: 41, next: 44, compare: true });
    // 69001 exSkillId has 6 entries; 精良 opens 1,2 only
    assert.equal(grade.skills.length, 6);
    assert.deepEqual(grade.skills, [true, true, false, false, false, false]);
    assert.deepEqual(grade.materials.map(m => ({ frame: m.frameIndex, icon: m.icon, text: m.text, enough: m.enough })),
        [{ frame: 2, icon: 'piece', text: '20/20', enough: true }]);

    const level = buildTowerGrowthView(state, TowerGrowthTab.Level);
    assert.equal(level.tab, TowerGrowthTab.Level);
    assert.equal(level.actionLabel, '升级');
    assert.equal(level.inheritCompare, false);
    assert.equal(level.inherit, 25);
    assert.deepEqual(level.bonus, { name: '攻击力', now: 41, next: 43, compare: true });
    assert.deepEqual(level.skills, []);
    assert.deepEqual(level.materials.map(m => ({ frame: m.frameIndex, icon: m.icon, text: m.text, enough: m.enough })), [
        { frame: 2, icon: 'blueprint', text: '10/10', enough: true },
        { frame: 3, icon: 'gold', text: '242/242', enough: true },
    ]);

    const short = buildTowerGrowthView(view(69001, 200, [{ ...arrow, curQuality: 1 }]), TowerGrowthTab.Level);
    assert.deepEqual(short.materials.map(m => ({ text: m.text, enough: m.enough })), [
        { text: '10/10', enough: true },
        { text: '200/242', enough: false },
    ]);
    assert.equal(short.canAction, false);
});

test('tower growth popup handles unactivated, maxed and unowned previous qualities', () => {
    const inactive = buildTowerGrowthView(view(69003), TowerGrowthTab.Grade);
    assert.equal(inactive.owned, false);
    assert.equal(inactive.actionLabel, '激活');
    assert.equal(inactive.canAction, true);
    assert.equal(inactive.inheritCompare, false);
    assert.equal(inactive.hasNextGrade, false);
    assert.deepEqual(inactive.skills, [true, true, true, true, true, true]);
    assert.deepEqual(inactive.materials.map(m => ({ icon: m.icon, text: m.text, enough: m.enough })),
        [{ icon: 'piece', text: '50/50', enough: true }]);
    // Level tab falls back to grade for an unactivated tower
    assert.equal(buildTowerGrowthView(view(69003), TowerGrowthTab.Level).tab, TowerGrowthTab.Grade);

    const maxedState = view(69001, 100000, [{ ...arrow, level: 100, curQuality: 17 }]);
    const maxedGrade = buildTowerGrowthView(maxedState, TowerGrowthTab.Grade);
    assert.equal(maxedGrade.maxed, true);
    assert.equal(maxedGrade.actionLabel, '已满品');
    assert.equal(maxedGrade.canAction, false);
    assert.deepEqual(maxedGrade.materials, []);
    assert.equal(maxedGrade.inheritCompare, false);
    const maxedLevel = buildTowerGrowthView(maxedState, TowerGrowthTab.Level);
    assert.equal(maxedLevel.maxed, true);
    assert.equal(maxedLevel.actionLabel, '已满级');
    assert.equal(maxedLevel.canAction, false);
    assert.deepEqual(maxedLevel.materials, []);
});

test('tower growth popup binds buttons in onLoad and renders all dynamic states', () => {
    interface FakeEmit { event: string; intent: Record<string, unknown> }
    interface FakeNode {
        active: boolean; x: number; y: number; listeners: { event: string; cb: (...args: unknown[]) => void; target: unknown }[];
        on(event: string, cb: (...args: unknown[]) => void, target: unknown): void;
        setPosition(x: number, y: number, z: number): void;
        click(): void;
    }
    const makeNode = (): FakeNode => ({
        active: true, x: 0, y: 0, listeners: [],
        on(event, cb, target) { this.listeners.push({ event, cb, target }); },
        setPosition(x, y) { this.x = x; this.y = y; },
        click() {
            for (const l of this.listeners.filter(entry => entry.event === 'click')) l.cb.call(l.target);
        },
    });
    const themeResult = loadTsModule<{ TOWER_GROWTH_COLORS: Record<string, { r: number; g: number; b: number }> }>(
        'assets/script/app/tower/TowerTheme.ts',
        { modules: { cc: ccStub(), '/TowerRecruitModel': { RecruitItemTone } } },
    );
    assert.deepEqual(themeResult.unresolved, []);
    const events = loadTsModule<{ TowerIntent: Record<string, string>; TowerEvent: { Intent: string } }>(
        'assets/script/app/tower/TowerEvents.ts', {});
    assert.deepEqual(events.unresolved, []);
    const emitted: FakeEmit[] = [];
    const popupResult = loadTsModule<{ TowerGrowthPopup: new () => Record<string, unknown> }>(
        'assets/script/app/tower/TowerGrowthPopup.ts',
        { modules: {
            cc: ccStub({ Layout: class {}, SpriteFrame: class {} }),
            '/framework/event/EventMgr': { EventMgr: { instance: { emit: (event: string, intent: Record<string, unknown>) => emitted.push({ event, intent }) } } },
            '/TowerEvents': events.exports,
            '/TowerModel': { TowerGrowthTab, towerQualityFrameIndex },
            '/TowerTheme': themeResult.exports,
        } },
    );
    assert.deepEqual(popupResult.unresolved, []);

    const label = () => ({ node: makeNode(), string: '', color: null as unknown, updates: 0, forced: false,
        updateRenderData(force: boolean) { this.updates += 1; this.forced = force; } });
    const sprite = () => ({ node: makeNode(), spriteFrame: null as unknown });
    const button = () => ({ node: makeNode(), interactable: true });
    const layout = () => ({ node: makeNode(), updates: 0, forced: false,
        updateLayout(force: boolean) { this.updates += 1; this.forced = force; } });
    const frames = ['tabOff', 'tabOn', 'q4', 'q3', 'q2', 'q1', 'skillOn', 'skillOff'].map(name => ({ name }));
    const [tabOff, tabOn, q4, q3, q2, q1, skillOn, skillOff] = frames;
    const towerFrame = { name: 'tower' };
    const pieceFrame = { name: 'piece' };
    const popup = new popupResult.exports.TowerGrowthPopup();
    const p = popup as Record<string, any>;
    p.node = makeNode();
    p.shade = button(); p.panel = makeNode();
    p.tabGrade = button(); p.tabLevel = button();
    p.tabGradeSprite = sprite(); p.tabLevelSprite = sprite();
    p.tabGradeLabel = label(); p.tabLevelLabel = label();
    p.tabFrames = [tabOff, tabOn]; p.qualityFrames = [q4, q3, q2, q1];
    p.skillOnFrame = skillOn; p.skillOffFrame = skillOff;
    p.gradePage = makeNode(); p.levelPage = makeNode();
    p.gradeCards = makeNode(); p.nextCard = makeNode(); p.gradeArrow = makeNode();
    p.gradeFrame = sprite(); p.gradeIcon = sprite(); p.gradeLevelBg = sprite(); p.gradeLevelLabel = label(); p.gradeName = label();
    p.nextFrame = sprite(); p.nextIcon = sprite(); p.nextLevelBg = sprite(); p.nextLevelLabel = label(); p.nextName = label();
    p.gradeInheritValue = label(); p.gradeInheritArrow = makeNode();
    p.gradeInheritNextLabel = label(); p.gradeInheritNextValue = label();
    p.gradeBonusNowLabel = label(); p.gradeBonusNowValue = label(); p.gradeBonusArrow = makeNode();
    p.gradeBonusNextLabel = label(); p.gradeBonusNextValue = label();
    p.skillIcons = Array.from({ length: 6 }, () => sprite());
    p.gradeCostIcon = sprite(); p.gradeCostRow = layout(); p.gradeCostOwned = label(); p.gradeCostTarget = label();
    p.levelFrame = sprite(); p.levelIcon = sprite(); p.levelLevelLabel = label(); p.levelName = label();
    p.levelInheritValue = label();
    p.levelBonusNowLabel = label(); p.levelBonusNowValue = label(); p.levelBonusArrow = makeNode();
    p.levelBonusNextLabel = label(); p.levelBonusNextValue = label();
    p.levelCostIcon1 = sprite(); p.levelCostRow1 = layout(); p.levelCostOwned1 = label(); p.levelCostTarget1 = label();
    p.levelCostIcon2 = sprite(); p.levelCostRow2 = layout(); p.levelCostOwned2 = label(); p.levelCostTarget2 = label();
    p.actionButton = button(); p.actionLabel = label();
    p.onLoad();

    // onLoad 具名方法 + this 宿主绑定，各按钮点击派发对应意图
    const clickCases = [p.shade, p.tabGrade, p.tabLevel, p.actionButton];
    for (const ctrl of clickCases) {
        assert.equal(ctrl.node.listeners.length, 1);
        assert.equal(ctrl.node.listeners[0].target, popup);
        assert.equal(ctrl.node.listeners[0].event, 'click');
    }
    p.shade.node.click(); p.tabGrade.node.click(); p.tabLevel.node.click(); p.actionButton.node.click();
    assert.deepEqual(emitted.map(e => [e.event, e.intent.kind, e.intent.tab]), [
        ['tower.intent', 'closeGrowth', undefined],
        ['tower.intent', 'growthTab', 'grade'],
        ['tower.intent', 'growthTab', 'level'],
        ['tower.intent', 'confirmGrowth', undefined],
    ]);
    const colors = themeResult.exports.TOWER_GROWTH_COLORS;
    const rgba = (color: { r: number; g: number; b: number }) => [color.r, color.g, color.b];
    assert.deepEqual(
        [colors.qualityFine, colors.qualityGood, colors.qualityEpic, colors.qualityLegend].map(rgba),
        [[82, 172, 255], [132, 218, 38], [208, 112, 244], [255, 189, 13]],
        '塔名字色按蓝湖升品标注：精良蓝/优秀绿/史诗紫/传说绝世金',
    );

    // 未激活升品页：单卡居中、隐藏等级角标/下一塔卡/箭头、技能全解锁、按钮「激活」
    const inactive = buildTowerGrowthView(view(69003), TowerGrowthTab.Grade);
    p.render(inactive, false, towerFrame, pieceFrame);
    assert.equal(p.node.active, true);
    assert.equal(p.gradePage.active, true);
    assert.equal(p.levelPage.active, false);
    assert.equal(p.tabGradeSprite.spriteFrame, tabOn);
    assert.equal(p.tabLevelSprite.spriteFrame, tabOff);
    assert.deepEqual(rgba(p.tabGradeLabel.color), rgba(colors.tabSelected));
    assert.deepEqual(rgba(p.tabLevelLabel.color), rgba(colors.tabUnselected));
    assert.equal(p.tabLevel.interactable, false);
    assert.equal(p.actionLabel.string, '激活');
    assert.equal(p.actionButton.interactable, true);
    assert.equal(p.gradeCards.x, 137.5);
    assert.equal(p.nextCard.active, false);
    assert.equal(p.gradeArrow.active, false);
    assert.equal(p.gradeLevelBg.node.active, false);
    assert.equal(p.gradeLevelLabel.string, '');
    assert.equal(p.nextLevelBg.node.active, false);
    assert.equal(p.gradeFrame.spriteFrame, q2, '69003 守卫塔当前品质为史诗→q2');
    assert.equal(p.gradeIcon.spriteFrame, towerFrame);
    assert.equal(p.nextIcon.spriteFrame, towerFrame);
    assert.equal(p.nextFrame.spriteFrame, q2);
    assert.equal(p.gradeName.string, '守卫塔');
    assert.deepEqual(rgba(p.gradeName.color), rgba(colors.qualityEpic), '史诗品质塔名紫色');
    assert.equal(p.gradeInheritValue.string, `+${inactive.inherit}%`);
    assert.equal(p.gradeInheritArrow.active, false);
    assert.equal(p.gradeInheritNextLabel.node.active, false);
    assert.equal(p.gradeInheritNextValue.node.active, false);
    assert.equal(p.gradeBonusNowLabel.string, '攻击力');
    assert.equal(p.gradeBonusArrow.active, false);
    assert.equal(p.gradeBonusNextLabel.node.active, false);
    assert.deepEqual(p.skillIcons.map((icon: { node: { active: boolean }; spriteFrame: unknown }) => [icon.node.active, icon.spriteFrame === skillOn]), [
        [true, true], [true, true], [true, true], [true, true], [true, true], [true, true],
    ]);
    assert.equal(p.gradeCostIcon.node.active, true);
    assert.equal(p.gradeCostIcon.spriteFrame.name, 'piece');
    assert.equal(p.gradeCostRow.node.active, true);
    assert.equal(p.gradeCostOwned.string, '50');
    assert.equal(p.gradeCostTarget.string, '/50');
    assert.deepEqual(rgba(p.gradeCostOwned.color), rgba(colors.countEnough));
    assert.equal(p.gradeCostOwned.forced, true);
    assert.equal(p.gradeCostTarget.forced, true);
    assert.equal(p.gradeCostRow.forced, true);

    // 已激活升品页：双卡对比、品质框按精良→优秀、技能按 skillOpen、材料充足
    const grade = buildTowerGrowthView(view(69001), TowerGrowthTab.Grade);
    p.render(grade, false, towerFrame, pieceFrame);
    assert.equal(p.gradeCards.x, 0);
    assert.equal(p.nextCard.active, true);
    assert.equal(p.gradeArrow.active, true);
    assert.equal(p.levelPage.active, false);
    assert.equal(p.tabLevel.interactable, true);
    assert.equal(p.actionLabel.string, '升品');
    assert.equal(p.actionButton.interactable, true);
    assert.equal(p.gradeLevelBg.node.active, true);
    assert.equal(p.gradeLevelLabel.string, '10级');
    assert.equal(p.nextLevelLabel.string, '10级');
    assert.equal(p.nextName.string, '普通箭塔');
    assert.deepEqual(rgba(p.gradeName.color), rgba(colors.qualityFine), '精良品质塔名蓝色');
    assert.deepEqual(rgba(p.nextName.color), rgba(colors.qualityGood), '升品后优秀品质塔名绿色');
    assert.equal(p.gradeFrame.spriteFrame, q4);
    assert.equal(p.gradeIcon.spriteFrame, towerFrame);
    assert.equal(p.nextFrame.spriteFrame, q3);
    assert.equal(p.nextIcon.spriteFrame, towerFrame);
    assert.equal(p.gradeInheritValue.string, '+25%');
    assert.equal(p.gradeInheritNextValue.string, '+30%');
    assert.equal(p.gradeInheritArrow.active, true);
    assert.equal(p.gradeInheritNextLabel.node.active, true);
    assert.equal(p.gradeInheritNextValue.node.active, true);
    assert.equal(p.gradeBonusNowLabel.string, '攻击力');
    assert.equal(p.gradeBonusNowValue.string, '+41');
    assert.equal(p.gradeBonusNextLabel.node.active, true);
    assert.equal(p.gradeBonusNextValue.string, '+44');
    assert.equal(p.gradeBonusArrow.active, true);
    assert.deepEqual(p.skillIcons.map((icon: { spriteFrame: unknown }) => icon.spriteFrame === skillOn), [true, true, false, false, false, false]);
    assert.equal(p.gradeCostOwned.string, '20');
    assert.equal(p.gradeCostTarget.string, '/20');
    assert.deepEqual(rgba(p.gradeCostOwned.color), rgba(colors.countEnough));

    // 材料不足：只有拥有数变色，按钮禁用，/需要仍由目标 Label 承载
    const shortGrade = buildTowerGrowthView(view(69001, 242, [{ ...arrow, curQuality: 2 }]), TowerGrowthTab.Grade);
    p.render(shortGrade, false, towerFrame, pieceFrame);
    assert.equal(p.gradeCostOwned.string, '20');
    assert.equal(p.gradeCostTarget.string, '/40');
    assert.deepEqual(rgba(p.gradeCostOwned.color), rgba(colors.countShort));
    assert.equal(p.actionButton.interactable, false);
    assert.equal(p.actionLabel.string, '升品');

    // 满品：隐藏消耗框图标与数量行、下一塔卡/箭头/下一数值，单卡居中
    const maxedGrade = buildTowerGrowthView(view(69001, 100000, [{ ...arrow, level: 100, curQuality: 17 }]), TowerGrowthTab.Grade);
    p.render(maxedGrade, false, towerFrame, pieceFrame);
    assert.equal(p.actionLabel.string, '已满品');
    assert.equal(p.actionButton.interactable, false);
    assert.equal(p.gradeCards.x, 137.5);
    assert.equal(p.nextCard.active, false);
    assert.equal(p.gradeArrow.active, false);
    assert.equal(p.gradeInheritArrow.active, false);
    assert.equal(p.gradeInheritNextValue.node.active, false);
    assert.equal(p.gradeBonusArrow.active, false);
    assert.equal(p.gradeCostIcon.node.active, false);
    assert.equal(p.gradeCostRow.node.active, false);

    // 升级页：单卡、继承单值、加成对比、两段数量行与配色
    const level = buildTowerGrowthView(view(69001), TowerGrowthTab.Level);
    const levelRowsBefore1 = p.levelCostRow1.updates;
    const levelRowsBefore2 = p.levelCostRow2.updates;
    p.render(level, false, towerFrame, pieceFrame);
    assert.equal(p.gradePage.active, false);
    assert.equal(p.levelPage.active, true);
    assert.equal(p.tabGradeSprite.spriteFrame, tabOff);
    assert.equal(p.tabLevelSprite.spriteFrame, tabOn);
    assert.deepEqual(rgba(p.tabGradeLabel.color), rgba(colors.tabUnselected));
    assert.deepEqual(rgba(p.tabLevelLabel.color), rgba(colors.tabSelected));
    assert.equal(p.actionLabel.string, '升级');
    assert.equal(p.actionButton.interactable, true);
    assert.equal(p.levelFrame.spriteFrame, q4);
    assert.equal(p.levelIcon.spriteFrame, towerFrame);
    assert.equal(p.levelLevelLabel.string, '10级');
    assert.equal(p.levelName.string, '普通箭塔');
    assert.deepEqual(rgba(p.levelName.color), rgba(colors.qualityFine), '升级页塔名同步当前品质蓝色');
    assert.equal(p.levelInheritValue.string, '+25%');
    assert.equal(p.levelBonusNowValue.string, '+41');
    assert.equal(p.levelBonusNextValue.string, '+43');
    assert.equal(p.levelBonusArrow.active, true);
    assert.equal(p.levelCostOwned1.string, '10');
    assert.equal(p.levelCostTarget1.string, '/10');
    assert.deepEqual(rgba(p.levelCostOwned1.color), rgba(colors.countEnough));
    assert.equal(p.levelCostOwned2.string, '242');
    assert.equal(p.levelCostTarget2.string, '/242');
    assert.deepEqual(rgba(p.levelCostOwned2.color), rgba(colors.countEnough));
    assert.equal(p.levelCostRow1.updates, levelRowsBefore1 + 1);
    assert.equal(p.levelCostRow2.updates, levelRowsBefore2 + 1);
    assert.equal(p.levelCostTarget2.color, null, '目标数量不随充足/不足变色，保持 prefab 白色');

    const shortLevel = buildTowerGrowthView(view(69001, 200, [{ ...arrow, curQuality: 1 }]), TowerGrowthTab.Level);
    p.render(shortLevel, false, towerFrame, pieceFrame);
    assert.equal(p.levelCostOwned1.string, '10');
    assert.equal(p.levelCostTarget1.string, '/10');
    assert.equal(p.levelCostOwned2.string, '200');
    assert.equal(p.levelCostTarget2.string, '/242');
    assert.deepEqual(rgba(p.levelCostOwned2.color), rgba(colors.countShort));
    assert.equal(p.actionButton.interactable, false);

    // 升级满级：两行数量与图标隐藏
    const maxedLevel = buildTowerGrowthView(view(69001, 100000, [{ ...arrow, level: 100, curQuality: 17 }]), TowerGrowthTab.Level);
    p.render(maxedLevel, false, towerFrame, pieceFrame);
    assert.equal(p.actionLabel.string, '已满级');
    assert.equal(p.actionButton.interactable, false);
    assert.equal(p.levelCostIcon1.node.active, false);
    assert.equal(p.levelCostIcon2.node.active, false);
    assert.equal(p.levelCostRow1.node.active, false);
    assert.equal(p.levelCostRow2.node.active, false);
    assert.deepEqual(rgba(p.levelName.color), rgba(colors.qualityLegend), '满级绝世品质塔名金色');

    // pending 时页签与按钮均不可点；传 null 隐藏整个弹窗
    p.render(grade, true, towerFrame, pieceFrame);
    assert.equal(p.tabGrade.interactable, false);
    assert.equal(p.tabLevel.interactable, false);
    assert.equal(p.actionButton.interactable, false);
    p.render(null, false, null, null);
    assert.equal(p.node.active, false);
});

test('tower presents the configured four cards, real positions and passive tier totals', () => {
    const state = view(0);
    assert.deepEqual(state.cards.map(card => card.name), ['普通箭塔', '电塔', '守卫塔', '机器守卫']);
    assert.equal(state.selected.name, '普通箭塔');
    assert.deepEqual(state.slots.map(slot => slot?.id), [69001, undefined]);
    assert.equal(state.selected.skill, '木石·加固');
    assert.equal(state.selected.effect, '生命 +8%');
    assert.equal(view(69002).selected.effect, '攻击 +5%');
    assert.equal(view(69004).selected.effect, '10 级解锁');
    assert.equal(view(69001, 242, [{ ...arrow, level: 30 }]).selected.effect, '生命 +14%');
    assert.equal(state.selected.qualityName, '精良');
    assert.equal(state.cards[2].qualityName, '史诗');
    assert.equal(state.selected.skillDesc, '最大生命增加8%');
    assert.equal(view(69002).cards[1].skillDesc, '增加自身攻击2.5%，当前累计增加5%');
});

test('tower enforces activation fragments, upgrade costs, max levels and empty deployment slots', () => {
    const state = view(69001);
    assert.equal(canPerformTowerAction(state, TowerAction.Level), true);
    assert.equal(canPerformTowerAction(view(69001, 241), TowerAction.Level), false);
    assert.equal(canPerformTowerAction(state, TowerAction.Grade), true);
    assert.equal(canPerformTowerAction(state, TowerAction.Remove), true);
    assert.equal(canPerformTowerAction(view(69002), TowerAction.Deploy, 1), false);
    assert.equal(canPerformTowerAction(view(69002), TowerAction.Deploy, 2), true);
    assert.equal(canPerformTowerAction(view(69003), TowerAction.Activate), true);
    assert.equal(canPerformTowerAction(view(69004), TowerAction.Activate), false);
    assert.equal(canPerformTowerAction(view(69003), TowerAction.Deploy, 2), false);
    const maxed = view(69001, 100000, [{ ...arrow, level: 100, curQuality: 17 }]);
    assert.equal(canPerformTowerAction(maxed, TowerAction.Level), false);
    assert.equal(canPerformTowerAction(maxed, TowerAction.Grade), false);
    const inactive = view(69003, 242, [{ id: 69003, level: 0, curQuality: 0, battle: 0 }]);
    assert.equal(canPerformTowerAction(inactive, TowerAction.Activate), true);
});

test('formation list selects and deploys an unlocked tower into the first empty slot', () => {
    const state = view(69001);
    const resolution = resolveFormationCardAction(state, 1);
    assert.equal(resolution.state.selected.id, 69002);
    assert.equal(resolution.action, TowerAction.Deploy);
    assert.equal(resolution.slot, 2);
    assert.equal(canPerformTowerAction(resolution.state, resolution.action!, resolution.slot), true);
    const locked = resolveFormationCardAction(state, 2);
    assert.equal(locked.state.selected.id, 69003);
    assert.equal(locked.action, undefined);
});

test('formation slot removes its occupant or deploys the selected tower', () => {
    const state = view(69001);
    const removal = resolveFormationSlotAction(state, 0);
    assert.equal(removal.state.selected.id, 69001);
    assert.equal(removal.action, TowerAction.Remove);
    const selected = resolveFormationCardAction(state, 1).state;
    const deployment = resolveFormationSlotAction(selected, 1);
    assert.equal(deployment.state.selected.id, 69002);
    assert.equal(deployment.action, TowerAction.Deploy);
    assert.equal(deployment.slot, 2);
});

test('formation cards already on field do not issue a duplicate deployment', () => {
    const state = view(69001);
    const resolution = resolveFormationCardAction(state, 0);
    assert.equal(resolution.action, undefined);
    assert.equal(resolution.slot, undefined);
});

test('formation draft toggles cards, removes slots and plans conflict-free save operations', () => {
    const state = view(69001);
    // 69001 in slot 1, 69002 unlocked undeployed, 69003 locked
    const deploySecond = toggleFormationDraftCard(state, 1);
    assert.equal(deploySecond.status, 'deployed');
    assert.deepEqual(deploySecond.slotIds, [69001, 69002]);

    const draftBoth = buildTowerView(configs, levels, grades, catalog, [arrow, coil], 69001, items, 242, 0, [69001, 69002]);
    assert.deepEqual(draftBoth.formationSlots.map(s => s?.id), [69001, 69002]);
    // Server slots remain untouched until saved
    assert.deepEqual(draftBoth.slots.map(s => s?.id), [69001, undefined]);

    // Toggling an already deployed card removes it from draft
    const removeFirst = toggleFormationDraftCard(draftBoth, 0);
    assert.equal(removeFirst.status, 'removed');
    assert.deepEqual(removeFirst.slotIds, [0, 69002]);

    // Locked card cannot deploy
    const locked = toggleFormationDraftCard(draftBoth, 2);
    assert.equal(locked.status, 'locked');
    assert.deepEqual(locked.slotIds, [69001, 69002]);

    // Removing slot 0 via slot action clears slot 0
    const slotRemove = applyFormationDraftSlot(draftBoth, 0);
    assert.equal(slotRemove.status, 'removed');
    assert.deepEqual(slotRemove.slotIds, [0, 69002]);

    // Plan save ops: no diff -> empty
    assert.deepEqual(planFormationSaveOps(state.slots, [69001, 0]), []);
    // Deploy into empty slot 2 -> single deploy
    assert.deepEqual(planFormationSaveOps(state.slots, [69001, 69002]), [{ id: 69002, index: 2 }]);
    // Replace slot 1 -> remove old first, then deploy new
    assert.deepEqual(planFormationSaveOps(state.slots, [69002, 0]), [
        { id: 69001, index: 0 },
        { id: 69002, index: 1 },
    ]);
    // Swap slot 1 and slot 2 -> remove both first, then deploy both
    const bothServer = buildTowerView(configs, levels, grades, catalog, [arrow, { ...coil, battle: 2 }], 69001, items, 242);
    assert.deepEqual(planFormationSaveOps(bothServer.slots, [69002, 69001]), [
        { id: 69001, index: 0 },
        { id: 69002, index: 0 },
        { id: 69002, index: 1 },
        { id: 69001, index: 2 },
    ]);
});

test('formation skill entry formats unlock levels and only locks locked skills', () => {
    assert.deepEqual(formatSkillEffect('10 级解锁'), { text: 'Lv.10 解锁', locked: true });
    assert.deepEqual(formatSkillEffect('攻击 +5%'), { text: '攻击 +5%', locked: false });
});

test('tower main badge maps quality frame index and formats active or locked text', () => {
    assert.deepEqual([2, 3, 4, 5, 6].map(towerQualityFrameIndex), [0, 1, 2, 3, 3]);
    const state = view(69001, 242, [arrow, { ...coil, level: 4 }]);
    assert.equal(formatTowerBadgeText(state.cards[0]), '生命 +8%');
    assert.equal(formatTowerBadgeText(state.cards[1]), 'Lv.10 解锁');
    assert.equal(formatTowerBadgeText(state.cards[2]), '激活后获得');
});

const recruit = rows<RecruitConfig>('qingShen')[0];

test('招募余额只取商店配置的背包道具，入账后可回到对应塔激活', () => {
    const inventory = new Map([['10901', 12], ['19002', 25], ['10', 800]]);
    const state = buildTowerView(configs, levels, grades, catalog, [arrow], 69002, inventory, 1000);
    assert.equal(recruitView(state, recruit, null, false).balance, 12);
    const result = { rewards: [{ resId: 19002, number: 6 }], target: 69002, before: 19, count: 10 as const };
    const dialog = recruitResultDialog(result, configs, state);
    assert.equal(dialog.action, RecruitAction.Grow);
    assert.equal(dialog.tower?.id, 69002);
    assert.equal(dialog.confirm, '去激活电塔');
    assert.match(dialog.body, /19 → 25/);
    assert.equal(inventory.get('10901'), 12);
    assert.equal(recruitView(view(69001), recruit, null, false).balance, 0);
});

test('正式招募只展示实际回包，未确认时封锁再次购买，概率来自普通池', () => {
    assert.ok(validRecruitConfig(recruit));
    assert.equal(validRecruitConfig({ ...recruit, priceType: 10 }), false);
    const state = view(69002);
    const real = recruitView(state, recruit, null, false);
    assert.doesNotMatch(real.banner, /额外|定向/);
    assert.equal(recruitView(state, recruit, null, true).canDraw, false);
    const rewards = mergeRewards([{ resId: '19002', number: '2' }, { resId: 19002, number: '1' }]);
    assert.deepEqual(rewards, [{ resId: 19002, number: 3 }]);
    assert.deepEqual(mergeRewards([{ resId: 19002, number: 'bad' }]), []);
    const dialog = recruitResultDialog({ rewards, target: 69002, count: 10, before: 0 }, configs, state);
    assert.doesNotMatch(dialog.body, /定向|额外/);
    assert.match(dialog.body, /电塔碎片 ×3/);
    const rates = recruitRates(configs, rows<RecruitDrop>('refSmallAll', 'itemBoxPro'), recruit.rewards[0].resId);
    assert.match(rates, /电塔碎片\s+18.6%/);
    assert.match(rates, /机器守卫碎片\s+3%/);
});

test('塔页底部只保留返回、防御塔、编队页签，共享货币条且不保留演示入口', () => {
    const prefab = JSON.parse(readFileSync(new URL('../assets/bundles/main-pages/ui/Tower/TowerPage.prefab', import.meta.url), 'utf8'));
    const component = prefab.find(row => row.formationCardList);
    assert.equal(component.recruitPanel, undefined);
    assert.equal(component.recruitButton, undefined);
    assert.equal(prefab.some(row => row.__type__ === '1181dZHzSpF05cSHZFTErNU'), false);
    const footer = prefab.find(row => row._name === 'Footer');
    const nodeOf = (componentRef: { __id__: number }) => prefab[prefab[componentRef.__id__].node.__id__];
    assert.deepEqual(footer._children.map(ref => prefab[ref.__id__]._name), ['Back', 'TowerTab', 'LineupTab']);
    assert.equal(prefab[footer._parent.__id__]._name, 'TowerPage');
    assert.equal(nodeOf(component.towerTab)._name, 'TowerTab');
    assert.equal(component.tabFrames.length, 2);
    assert.equal(component.tabIconFrames.length, 4);
    assert.equal(nodeOf(component.lineupTab)._name, 'LineupTab');
    assert.equal(component.tabSprites.length, 2);
    assert.equal(component.tabIconSprites.length, 2);
    assert.equal(component.cardViews.length, 4);
    assert.equal(component.slotViews.length, 2);
    const footerUi = prefab[footer._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.UITransform')!];
    const footerWidget = prefab[footer._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.Widget')!];
    assert.deepEqual([footerUi._contentSize.width, footerUi._contentSize.height], [720, 145]);
    assert.equal(footerWidget._alignFlags, 44);
    const widgetOf = (name: string) => {
        const node = prefab[footer._children.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id]._name === name)!];
        return prefab[node._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.Widget')!];
    };
    assert.deepEqual([widgetOf('Back')._left, widgetOf('Back')._bottom], [12, 18]);
    assert.deepEqual([widgetOf('TowerTab')._right, widgetOf('TowerTab')._bottom], [152, 23]);
    assert.deepEqual([widgetOf('LineupTab')._right, widgetOf('LineupTab')._bottom], [9, 23]);
    assert.equal(prefab[component.infoModal.__id__]._active, false);
    assert.equal(nodeOf(component.infoButton)._name, 'Preview');
    assert.equal(nodeOf(component.infoShade)._name, 'Shade');
    assert.equal(nodeOf(component.rewardFrame)._name, 'RewardFrame');
    assert.equal(nodeOf(component.rewardLabel)._name, 'RewardLabel');
    assert.equal(nodeOf(component.rewardButton)._name, 'RewardButton');
    const badgeUuids = ['fyt_kuang_03', 'fyt_kuang_04', 'fyt_kuang_02', 'fyt_kuang_01'].map(name => {
        const meta = JSON.parse(readFileSync(new URL(`../assets/bundles/main-pages/image/tower/${name}.png.meta`, import.meta.url), 'utf8'));
        return `${meta.uuid}@f9941`;
    });
    assert.deepEqual(component.rewardFrames.map((ref: { __uuid__: string }) => ref.__uuid__), badgeUuids);
    assert.ok(!prefab.some(row => ['Recruit', 'RecruitTab', 'RecruitPanel', 'mode', 'Ticks', 'TowerBigIcon', 'LineupBigIcon', 'Kuang1', 'Kuang2', 'Kuang3', 'BeerSlot', 'DiamondSlot'].includes(row._name)));
    assert.ok(!prefab.some(row => /演示|定向/.test(row._string ?? '')));
    const shared = JSON.parse(readFileSync('assets/resources/ui/common/ResBar.prefab.meta', 'utf8'));
    const root = prefab[component.node.__id__];
    const nested = prefab[root._prefab.__id__].nestedPrefabInstanceRoots;
    // TowerPage/TopResBar 直接使用共享 ResBar.prefab 实例（防御塔 / 编队 / 招募三页统一复用）
    const topResBarId = component.topResBarNode.__id__;
    assert.equal(prefab[prefab[topResBarId]._parent.__id__]._name, 'TowerPage');
    assert.equal(nested.length, 1);
    assert.ok(nested.some(ref => ref.__id__ === topResBarId));
    const topResInfo = prefab[prefab[topResBarId]._prefab.__id__];
    assert.equal(topResInfo.asset.__uuid__, shared.uuid);
    const topResOverrides = prefab[topResInfo.instance.__id__].propertyOverrides.map(ref => prefab[ref.__id__]);
    assert.equal(topResOverrides.find(row => row.propertyPath[0] === 'itemMode').value, true);
    const goldMeta = JSON.parse(readFileSync('assets/resources/icons/resource/图标_铜币.png.meta', 'utf8'));
    const beerMeta = JSON.parse(readFileSync('assets/resources/icons/common/图标_守卫塔招募券.png.meta', 'utf8'));
    const blueprintMeta = JSON.parse(readFileSync('assets/bundles/main-pages/icons/item/图标_守卫塔升级设计图.png.meta', 'utf8'));
    const topIcons = topResOverrides.filter(row => row.propertyPath[0] === 'iconOverride').map(row => row.value.__uuid__);
    assert.deepEqual(topIcons, [`${goldMeta.uuid}@f9941`, `${beerMeta.uuid}@f9941`, `${blueprintMeta.uuid}@f9941`]);
    for (const [id, node] of prefab.entries()) {
        for (const ref of node._components ?? []) assert.equal(prefab[ref.__id__].node.__id__, id);
    }
    for (const ref of [component.back, component.towerTab, component.lineupTab, component.beerCell, component.rewardButton, component.formationSaveButton]) {
        const button = prefab[ref.__id__];
        assert.equal(button.__type__, 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
    }

    // 招募拆成独立弹窗页：保留 RecruitPanel、顶部货币条与精简后的 Footer（Back + 防御塔入口）
    const recruitPrefab = JSON.parse(readFileSync(new URL('../assets/bundles/main-pages/ui/Tower/TowerRecruitPage.prefab', import.meta.url), 'utf8'));
    const recruitComponent = recruitPrefab.find(row => row.recruitPanel);
    assert.ok(recruitComponent, 'TowerRecruitPage component should exist');
    const recruitRoot = recruitPrefab[recruitComponent.node.__id__];
    assert.equal(recruitRoot._name, 'TowerRecruitPage');
    assert.equal(recruitComponent.popupLayer, 0);
    assert.equal(recruitComponent.closeOnBlank, false);
    assert.equal(recruitComponent.motionEnabled, true);
    assert.equal(recruitComponent.contentNodes.length, 0);
    assert.equal(recruitComponent.towerFrames.length, 4);
    assert.equal(recruitComponent.qualityFrames.length, 4);
    const panel = recruitPrefab[recruitComponent.recruitPanel.__id__];
    assert.equal(panel.cards.length, 4);
    assert.equal(recruitPrefab[panel.node.__id__]._name, 'RecruitPanel');
    const recruitNodeOf = (componentRef: { __id__: number }) => recruitPrefab[recruitPrefab[componentRef.__id__].node.__id__];
    assert.equal(recruitNodeOf(recruitComponent.back)._name, 'Back');
    assert.equal(recruitNodeOf(recruitComponent.towerButton)._name, 'TowerTab');
    assert.equal(recruitNodeOf(recruitComponent.status)._name, 'Status');
    assert.equal(recruitNodeOf(recruitComponent.retry)._name, 'Retry');
    const recruitFooter = recruitPrefab.find(row => row._name === 'Footer');
    assert.deepEqual(recruitFooter._children.map(ref => recruitPrefab[ref.__id__]._name), ['Back', 'TowerTab']);
    assert.equal(recruitPrefab[recruitFooter._parent.__id__]._name, 'TowerRecruitPage');
    const recruitFooterUi = recruitPrefab[recruitFooter._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id].__type__ === 'cc.UITransform')!];
    const recruitFooterWidget = recruitPrefab[recruitFooter._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id].__type__ === 'cc.Widget')!];
    assert.deepEqual([recruitFooterUi._contentSize.width, recruitFooterUi._contentSize.height], [720, 145]);
    assert.equal(recruitFooterWidget._alignFlags, 44);
    const recruitWidgetOf = (name: string) => {
        const node = recruitPrefab[recruitFooter._children.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id]._name === name)!];
        return recruitPrefab[node._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id].__type__ === 'cc.Widget')!];
    };
    assert.deepEqual([recruitWidgetOf('Back')._left, recruitWidgetOf('Back')._bottom], [12, 18]);
    assert.deepEqual([recruitWidgetOf('TowerTab')._right, recruitWidgetOf('TowerTab')._bottom], [9, 23]);
    const recruitTowerTab = recruitPrefab[recruitFooter._children.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id]._name === 'TowerTab')!];
    assert.equal(recruitTowerTab._lpos.x, 284.5);
    const recruitTowerSprite = recruitPrefab[recruitTowerTab._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id].__type__ === 'cc.Sprite')!];
    const recruitTabMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/tabbar/tab_bg_off.png.meta', 'utf8'));
    assert.equal(recruitTowerSprite._spriteFrame.__uuid__, `${recruitTabMeta.uuid}@f9941`);
    const recruitTabIcon = recruitPrefab[recruitTowerTab._children.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id]._name === 'TabIcon')!];
    const recruitIconSprite = recruitPrefab[recruitTabIcon._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => recruitPrefab[id].__type__ === 'cc.Sprite')!];
    const recruitIconMeta = JSON.parse(readFileSync('assets/bundles/main-pages/image/tabbar/img_fangyuta_01.png.meta', 'utf8'));
    assert.equal(recruitIconSprite._spriteFrame.__uuid__, `${recruitIconMeta.uuid}@f9941`);
    const recruitTopResBarId = recruitComponent.topResBarNode.__id__;
    assert.equal(recruitPrefab[recruitPrefab[recruitTopResBarId]._parent.__id__]._name, 'TowerRecruitPage');
    const recruitNested = recruitPrefab[recruitRoot._prefab.__id__].nestedPrefabInstanceRoots;
    assert.equal(recruitNested.length, 1);
    assert.ok(recruitNested.some(ref => ref.__id__ === recruitTopResBarId));
    const recruitTopResInfo = recruitPrefab[recruitPrefab[recruitTopResBarId]._prefab.__id__];
    assert.equal(recruitTopResInfo.asset.__uuid__, shared.uuid);
    const recruitTopResOverrides = recruitPrefab[recruitTopResInfo.instance.__id__].propertyOverrides.map(ref => recruitPrefab[ref.__id__]);
    assert.equal(recruitTopResOverrides.find(row => row.propertyPath[0] === 'itemMode').value, true);
    const recruitTopIcons = recruitTopResOverrides.filter(row => row.propertyPath[0] === 'iconOverride').map(row => row.value.__uuid__);
    assert.deepEqual(recruitTopIcons, [`${goldMeta.uuid}@f9941`, `${beerMeta.uuid}@f9941`, `${blueprintMeta.uuid}@f9941`]);
    for (const [id, node] of recruitPrefab.entries()) {
        for (const ref of node._components ?? []) assert.equal(recruitPrefab[ref.__id__].node.__id__, id);
    }
    for (const ref of [recruitComponent.back, recruitComponent.towerButton, recruitComponent.retry, ...panel.cards, panel.single, panel.ten,
        panel.help, panel.rates, panel.detail, panel.prev, panel.next]) {
        const button = recruitPrefab[ref.__id__];
        assert.equal(button.__type__, 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
    }
});

test('main tab hosts activate/level/grade action bar and formation tab matches Lanhu layout', () => {
    const prefab = JSON.parse(readFileSync(new URL('../assets/bundles/main-pages/ui/Tower/TowerPage.prefab', import.meta.url), 'utf8'));
    const component = prefab.find(row => row.formationCardList);
    const root = prefab[component.node.__id__];
    const nodeOf = (ref: { __id__: number }) => prefab[prefab[ref.__id__].node.__id__];
    const findNode = (path: string) => {
        let node = root;
        for (const name of path.split('/')) {
            node = prefab[node._children.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id]._name === name)!];
            assert.ok(node, path);
        }
        return node;
    };
    const spriteUuidOf = (node: Record<string, unknown>) => {
        const compId = (node._components as { __id__: number }[]).map(ref => ref.__id__).find(id => prefab[id].__type__ === 'cc.Sprite')!;
        return prefab[compId]._spriteFrame.__uuid__;
    };
    const metaSfUuid = (relPath: string) => {
        const meta = JSON.parse(readFileSync(new URL(`../${relPath}.meta`, import.meta.url), 'utf8'));
        return `${meta.uuid}@f9941`;
    };

    // 防御塔主页面承载 升级 / 升星（激活）操作条（横向 Layout 自动居中，隐藏升级时激活按钮自动居中）
    const actionBar = prefab[component.actionBar.__id__];
    const buttonsRow = findNode('Content/Main/Top/ButtonsRow');
    const buttonsLayout = prefab[actionBar.buttonsLayout.__id__];
    assert.equal(buttonsLayout.__type__, 'cc.Layout');
    assert.equal(buttonsLayout.node.__id__, prefab.indexOf(buttonsRow));
    assert.equal(buttonsLayout._layoutType, 1);
    assert.equal(buttonsLayout._resizeMode, 1);
    assert.equal(findNode('Content/Main/Top/ButtonsRow/Upgrade')._lpos.y, 0);
    assert.equal(findNode('Content/Main/Top/ButtonsRow/Grade')._lpos.y, 0);
    assert.ok(findNode('Content/Main/Top/ButtonsRow/Grade/ReadyBadge'));

    // 材料图标复用工程真实物品 icon
    assert.equal(spriteUuidOf(findNode('Content/Main/Top/ButtonsRow/Upgrade/CostRow/ScrollIcon')),
        metaSfUuid('assets/bundles/main-pages/icons/item/图标_守卫塔升级设计图.png'));
    assert.equal(spriteUuidOf(findNode('Content/Main/Top/ButtonsRow/Upgrade/CostRow/CoinIcon')),
        metaSfUuid('assets/resources/icons/resource/图标_铜币.png'));
    assert.ok(actionBar.gradeCostIcon);
    const pieceUuids = [19001, 19002, 19003, 19004].map(id => metaSfUuid(`assets/bundles/main-pages/icons/item/tower_${id}.png`));
    assert.deepEqual(component.pieceFrames.map((ref: { __uuid__: string }) => ref.__uuid__), pieceUuids);

    // 编队页按蓝湖切图搭建：bg_02 背景、双圆台（含下阵蓝按钮与空位加号）、5列小卡、底部保存按钮
    assert.equal(spriteUuidOf(findNode('Content/Formation/Bg')), metaSfUuid('assets/bundles/main-pages/image/tower/bg_02.png'));
    const stage = findNode('Content/Formation/Stage');
    const stageWidget = prefab[stage._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.Widget')!];
    assert.equal(stageWidget._top, 0);
    const slot1 = findNode('Content/Formation/Stage/Slot1');
    const slot2 = findNode('Content/Formation/Stage/Slot2');
    assert.deepEqual([slot1._lpos.x, slot1._lpos.y], [-172, -576]);
    assert.deepEqual([slot2._lpos.x, slot2._lpos.y], [176, -576]);
    for (const slotNode of [slot1, slot2]) {
        const view = prefab[slotNode._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => component.slotViews.some(slotRef => slotRef.__id__ === id))!];
        for (const key of ['button', 'removeButton', 'image', 'label', 'quality', 'occupied', 'empty']) {
            assert.ok(view[key], `${slotNode._name}.${key}`);
        }
        const remBtn = prefab[view.removeButton.__id__];
        assert.equal(remBtn._transition, 0);
        assert.equal(remBtn._target, null);
    }
    assert.equal(spriteUuidOf(findNode('Content/Formation/Stage/Slot1/Pedestal')),
        metaSfUuid('assets/bundles/main-pages/image/tower/img_taizi.png'));
    assert.equal(spriteUuidOf(findNode('Content/Formation/Stage/Slot1/Empty/PlusIcon')),
        metaSfUuid('assets/bundles/main-pages/image/tower/icon_jiahao.png'));
    assert.equal(spriteUuidOf(findNode('Content/Formation/Stage/Slot1/Occupied/RemoveButton')),
        metaSfUuid('assets/bundles/main-pages/image/card_lineup/btn_03.png'));

    const panelNode = findNode('Content/Formation/FormationPanel');
    assert.equal(spriteUuidOf(panelNode), metaSfUuid('assets/bundles/main-pages/image/tower/dik.png'));
    const saveNode = findNode('Content/Formation/FormationPanel/SaveButton');
    assert.equal(nodeOf(component.formationSaveButton)._name, 'SaveButton');
    assert.equal(spriteUuidOf(saveNode), metaSfUuid('assets/resources/image/common/ui/button/btn_primary_yellow.png'));

    const pzkUuids = ['04', '03', '02', '01'].map(n => metaSfUuid(`assets/resources/image/frame/common_img_pzk_${n}.png`));
    assert.deepEqual(component.formationQualityFrames.map((ref: { __uuid__: string }) => ref.__uuid__), pzkUuids);

    const list = prefab[component.formationCardList.__id__];
    assert.equal(nodeOf(component.formationCardList)._name, 'CardList');
    assert.equal(list.useVirtualList, true);
    assert.equal(list.direction, 0);
    assert.equal(list.itemCreationMode, 0);
    assert.equal(list.gridCount, 5);
    assert.equal(list.gridSpacing, 25);
    assert.equal(list.spacing, 14);
    const template = prefab[list.itemNode.__id__];
    assert.equal(template._name, 'FormationCardTemplate');
    assert.equal(template._active, false);
    const templateButton = prefab[template._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.Button')!];
    assert.equal(templateButton._enabled, false);
    assert.equal(spriteUuidOf(findNode('Content/Formation/FormationPanel/CardList/FormationCardTemplate/Checkmark')),
        metaSfUuid('assets/resources/image/common/ui/icon/check_green.png'));
    assert.equal(spriteUuidOf(findNode('Content/Formation/FormationPanel/CardList/FormationCardTemplate/FooterBg')),
        metaSfUuid('assets/bundles/main-pages/image/tower/heidi.png'));
    assert.equal(spriteUuidOf(findNode('Content/Formation/FormationPanel/CardList/FormationCardTemplate/LevelBg')),
        metaSfUuid('assets/bundles/main-pages/image/tower/heidi_02.png'));
    assert.equal(spriteUuidOf(findNode('Content/Formation/FormationPanel/CardList/FormationCardTemplate/FooterBg/PieceRow/PieceIcon')),
        metaSfUuid('assets/bundles/main-pages/image/tower/icon_suipian.png'));
});

test('growth popup binds Lanhu slices at design positions and exposes both tabs', () => {
    const prefab = JSON.parse(readFileSync(new URL('../assets/bundles/main-pages/ui/Tower/TowerPage.prefab', import.meta.url), 'utf8'));
    const page = prefab.find((row: Record<string, unknown>) => row.formationCardList !== undefined);
    assert.ok(page.growthPopup, 'TowerPage.growthPopup should be bound');
    const popup = prefab[page.growthPopup.__id__];
    const popupNode = prefab[popup.node.__id__];
    assert.equal(popupNode._name, 'GrowthPopup');
    assert.equal(popupNode._active, false);
    assert.ok(prefab[popupNode._parent.__id__]._children.some((ref: { __id__: number }) => ref.__id__ === popup.node.__id__));

    const nodeOf = (ref: { __id__: number }) => prefab[prefab[ref.__id__].node.__id__];
    const spriteUuidOf = (node: Record<string, unknown>) => {
        const compId = (node._components as { __id__: number }[]).map(ref => ref.__id__).find(id => prefab[id].__type__ === 'cc.Sprite')!;
        return prefab[compId]._spriteFrame.__uuid__;
    };
    const metaSfUuid = (relPath: string) => {
        const meta = JSON.parse(readFileSync(new URL(`../${relPath}.meta`, import.meta.url), 'utf8'));
        return `${meta.uuid}@f9941`;
    };
    const childNamed = (node: Record<string, unknown>, name: string) => {
        const found = prefab[node._children.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id]._name === name)!];
        assert.ok(found, name);
        return found;
    };

    const panelRoot = prefab[popup.panel.__id__];
    assert.equal(panelRoot._name, 'PanelRoot');
    assert.deepEqual([panelRoot._lpos.x, panelRoot._lpos.y], [0, 640]);
    assert.equal(prefab[panelRoot._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.UITransform')!]._anchorPoint.y, 1);
    const panelWidget = prefab[panelRoot._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.Widget')!];
    assert.equal(panelWidget._alignFlags, 41);
    assert.equal(spriteUuidOf(childNamed(panelRoot, 'PanelBg')), metaSfUuid('assets/bundles/main-pages/image/tower/growth_bg.png'));
    assert.equal(spriteUuidOf(childNamed(panelRoot, 'TitleBoard')), metaSfUuid('assets/resources/image/common/ui/panel/title.png'));
    const titleBoardTransform = prefab[childNamed(panelRoot, 'TitleBoard')._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.UITransform')!];
    assert.deepEqual([titleBoardTransform._contentSize.width, titleBoardTransform._contentSize.height], [425, 122], 'TitleBoard 保持蓝湖 425×122 几何，不因 420 公共皮改布局');
    assert.deepEqual([childNamed(panelRoot, 'PanelBg')._lpos.x, childNamed(panelRoot, 'PanelBg')._lpos.y], [-5, -772.5]);
    assert.deepEqual([childNamed(panelRoot, 'TitleBoard')._lpos.x, childNamed(panelRoot, 'TitleBoard')._lpos.y], [-4.5, -298]);
    assert.equal(childNamed(panelRoot, 'Title')._lpos.y, -303);
    assert.equal(prefab[popup.tabGradeLabel.__id__]._string, '升品');
    assert.equal(prefab[popup.tabLevelLabel.__id__]._string, '升级');
    // 蓝湖更新：塔名 26 号微软雅黑粗体 + 2px 黑描边，默认传说品质金色；运行时按品质改填充色
    for (const key of ['gradeName', 'nextName', 'levelName']) {
        const label = prefab[popup[key].__id__];
        assert.equal(label.__type__, 'cc.Label');
        assert.equal(label._fontFamily, 'Microsoft YaHei');
        assert.equal(label._fontSize, 26);
        assert.equal(label._isBold, true);
        assert.equal(label._enableOutline, true);
        assert.equal(label._outlineWidth, 2);
        assert.deepEqual([label._outlineColor.r, label._outlineColor.g, label._outlineColor.b], [0, 0, 0]);
        assert.deepEqual([label._color.r, label._color.g, label._color.b], [255, 189, 13]);
    }

    // 底部页签与按钮（阴影 + 主按钮）
    const tabGrade = childNamed(panelRoot, 'TabGrade');
    const tabLevel = childNamed(panelRoot, 'TabLevel');
    const action = childNamed(panelRoot, 'ActionButton');
    assert.deepEqual([tabGrade._lpos.x, tabGrade._lpos.y], [39, -1236.5]);
    assert.deepEqual([tabLevel._lpos.x, tabLevel._lpos.y], [210, -1236.5]);
    assert.deepEqual([action._lpos.x, action._lpos.y], [2, -1140]);
    assert.equal(spriteUuidOf(action), metaSfUuid('assets/resources/image/common/ui/button/btn_primary_yellow.png'));
    assert.deepEqual(popup.tabFrames.map((ref: { __uuid__: string }) => ref.__uuid__), [
        metaSfUuid('assets/bundles/main-pages/image/tower/growth_tab_off.png'),
        metaSfUuid('assets/bundles/main-pages/image/tower/growth_tab_on.png'),
    ]);
    assert.deepEqual(popup.qualityFrames.map((ref: { __uuid__: string }) => ref.__uuid__),
        page.formationQualityFrames.map((ref: { __uuid__: string }) => ref.__uuid__));
    assert.equal(popup.qualityFrames[0].__uuid__,
        metaSfUuid('assets/resources/image/frame/common_img_pzk_04.png'));
    assert.equal(popup.qualityFrames[3].__uuid__,
        metaSfUuid('assets/resources/image/frame/common_img_pzk_01.png'));
    for (const ref of [popup.shade, popup.tabGrade, popup.tabLevel, popup.actionButton]) {
        const button = prefab[ref.__id__];
        assert.equal(button.__type__, 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
    }

    // 升品页：4 个材料/技能图与消耗框，6 个技能位（2 解锁 4 锁定）
    const gradePage = prefab[popup.gradePage.__id__];
    const levelPage = prefab[popup.levelPage.__id__];
    assert.equal(gradePage._active, true);
    assert.equal(levelPage._active, false);
    assert.equal(popup.skillIcons.length, 6);
    assert.equal(prefab[popup.skillIcons[0].__id__]._spriteFrame.__uuid__, metaSfUuid('assets/bundles/main-pages/image/tower/growth_skill_on.png'));
    assert.equal(prefab[popup.skillIcons[2].__id__]._spriteFrame.__uuid__, metaSfUuid('assets/bundles/main-pages/image/tower/growth_skill_off.png'));

    assert.equal(spriteUuidOf(childNamed(gradePage, 'GradeInheritRowBg')), metaSfUuid('assets/bundles/main-pages/image/tower/growth_row_bg.png'));
    assert.equal(spriteUuidOf(childNamed(gradePage, 'GradeCostBg')), metaSfUuid('assets/bundles/main-pages/image/tower/growth_cost_bg.png'));
    assert.equal(spriteUuidOf(childNamed(childNamed(gradePage, 'GradeCards'), 'GradeArrow')), metaSfUuid('assets/resources/image/common/ui/icon/arrow_green.png'));
    assert.equal(spriteUuidOf(childNamed(childNamed(gradePage, 'GradeCards'), 'NowFrame')),
        metaSfUuid('assets/resources/image/frame/common_img_pzk_04.png'));
    assert.equal(spriteUuidOf(childNamed(prefab[popup.nextCard.__id__], 'NextFrame')),
        metaSfUuid('assets/resources/image/frame/common_img_pzk_04.png'));
    const skillRow = childNamed(gradePage, 'SkillRow');
    const mask = prefab[skillRow._components.map((ref: { __id__: number }) => ref.__id__).find((id: number) => prefab[id].__type__ === 'cc.Mask')!];
    assert.ok(mask);
    assert.ok(skillRow._components.some((ref: { __id__: number }) => prefab[ref.__id__].__type__ === 'cc.Graphics'));
    assert.equal(prefab[popup.nextCard.__id__]._name, 'NextCard');
    assert.equal(nodeOf(popup.gradeCostIcon)._name, 'GradeCostIcon');
    assert.equal(nodeOf(popup.gradeLevelBg)._name, 'NowLevelBg');
    assert.equal(nodeOf(popup.nextLevelBg)._name, 'NextLevelBg');
    assert.equal(nodeOf(popup.gradeCostRow)._name, 'GradeCostRow');
    assert.equal(nodeOf(popup.gradeCostOwned)._name, 'GradeCostOwned');
    assert.equal(nodeOf(popup.gradeCostTarget)._name, 'GradeCostTarget');
    assert.equal(prefab[popup.gradeCostRow.__id__]._resizeMode, 1);
    assert.equal(prefab[popup.gradeCostRow.__id__]._layoutType, 1);
    assert.equal(prefab[popup.gradeCostOwned.__id__]._string, '0');
    assert.equal(prefab[popup.gradeCostTarget.__id__]._string, '/20');
    assert.deepEqual(prefab[popup.gradeCostTarget.__id__]._color, { __type__: 'cc.Color', r: 255, g: 255, b: 255, a: 255 });

    // 升级页：单卡 + 两个消耗材料位
    assert.equal(spriteUuidOf(childNamed(levelPage, 'LevelFrame')),
        metaSfUuid('assets/resources/image/frame/common_img_pzk_04.png'));
    assert.equal(spriteUuidOf(childNamed(levelPage, 'LevelCostFrame1')),
        metaSfUuid('assets/resources/image/frame/common_img_pzk_03.png'));
    assert.equal(spriteUuidOf(childNamed(levelPage, 'LevelCostFrame2')),
        metaSfUuid('assets/resources/image/frame/common_img_pzk_04.png'));
    assert.equal(spriteUuidOf(childNamed(levelPage, 'LevelCostIcon1')),
        metaSfUuid('assets/bundles/main-pages/icons/item/图标_守卫塔升级设计图.png'));
    assert.equal(spriteUuidOf(childNamed(levelPage, 'LevelCostIcon2')),
        metaSfUuid('assets/resources/icons/resource/图标_铜币.png'));
    assert.equal(nodeOf(popup.levelCostIcon1)._name, 'LevelCostIcon1');
    assert.equal(nodeOf(popup.levelCostIcon2)._name, 'LevelCostIcon2');
    assert.equal(nodeOf(popup.levelCostRow1)._name, 'LevelCostRow1');
    assert.equal(nodeOf(popup.levelCostOwned1)._name, 'LevelCostOwned1');
    assert.equal(nodeOf(popup.levelCostTarget1)._name, 'LevelCostTarget1');
    assert.equal(nodeOf(popup.levelCostRow2)._name, 'LevelCostRow2');
    assert.equal(nodeOf(popup.levelCostOwned2)._name, 'LevelCostOwned2');
    assert.equal(nodeOf(popup.levelCostTarget2)._name, 'LevelCostTarget2');
    assert.equal(prefab[popup.levelCostOwned2.__id__]._string, '2239');
    assert.equal(prefab[popup.levelCostTarget2.__id__]._string, '/86');
    assert.equal(nodeOf(popup.actionLabel)._name, 'Label');
    assert.equal(prefab[nodeOf(popup.actionLabel)._parent.__id__]._name, 'ActionButton');
    assert.equal(prefab[popup.actionLabel.__id__]._string, '升品');

    for (const key of ['shade', 'panel', 'tabGrade', 'tabLevel', 'tabGradeSprite', 'tabLevelSprite',
        'tabGradeLabel', 'tabLevelLabel', 'skillOnFrame', 'skillOffFrame', 'gradePage', 'levelPage', 'gradeCards',
        'nextCard', 'gradeArrow', 'gradeFrame', 'gradeIcon', 'gradeLevelBg', 'gradeLevelLabel', 'gradeName',
        'nextFrame', 'nextIcon', 'nextLevelBg', 'nextLevelLabel', 'nextName', 'gradeInheritValue', 'gradeInheritArrow', 'gradeInheritNextLabel',
        'gradeInheritNextValue', 'gradeBonusNowLabel', 'gradeBonusNowValue', 'gradeBonusArrow', 'gradeBonusNextLabel',
        'gradeBonusNextValue', 'skillIcons', 'gradeCostIcon', 'gradeCostRow', 'gradeCostOwned', 'gradeCostTarget',
        'levelFrame', 'levelIcon',
        'levelLevelLabel', 'levelName', 'levelInheritValue', 'levelBonusNowLabel', 'levelBonusNowValue',
        'levelBonusArrow', 'levelBonusNextLabel', 'levelBonusNextValue', 'levelCostIcon1', 'levelCostRow1',
        'levelCostOwned1', 'levelCostTarget1', 'levelCostIcon2', 'levelCostRow2', 'levelCostOwned2', 'levelCostTarget2',
        'actionButton', 'actionLabel']) {
        assert.ok(popup[key], `TowerGrowthPopup.${key} should be bound`);
    }
});

test('招募详情与塔卡视图模型覆盖未激活、可激活、可升星、高星及满星分支', () => {
    const inv = new Map([['19001', 62], ['19002', 31], ['19003', 8], ['19004', 12]]);
    const state = buildTowerView(configs, levels, grades, catalog,
        [{ id: 69002, level: 4, curQuality: 3, battle: 1 }], 69002, inv, 500, 12379);
    assert.equal(state.coin, 12379);

    const arrowCard = recruitCardView(state.cards[0]);
    assert.equal(arrowCard.canActivate, true);
    assert.equal(arrowCard.isLocked, false);
    assert.equal(arrowCard.statusTag, '可激活');
    assert.equal(arrowCard.progressText, '62 / 25');

    const coilCard = recruitCardView(state.cards[1]);
    assert.equal(coilCard.levelText, '4');
    assert.equal(coilCard.statusTag, '出战中');
    assert.equal(coilCard.canUpgrade, false);
    assert.equal(coilCard.progressText, '31 / 60');

    const guardCard = recruitCardView(state.cards[2]);
    assert.equal(guardCard.isLocked, true);
    assert.equal(guardCard.statusTag, '');
    assert.equal(guardCard.progressText, '8 / 50');

    const readyCoil = buildTowerView(configs, levels, grades, catalog,
        [{ id: 69002, level: 4, curQuality: 1, battle: 1 }], 69002, inv, 500, 12379).selected;
    const readyDetail = recruitDetailView(readyCoil);
    assert.equal(readyDetail.statusBadge, '可升星');
    assert.equal(readyDetail.showStarIcons, true);
    assert.equal(readyDetail.currentStars, 1);
    assert.equal(readyDetail.nextStars, 2);
    assert.equal(readyDetail.isSkillLocked, true);
    assert.equal(readyDetail.effectText, '10级解锁');
    assert.equal(readyDetail.isReady, true);
    assert.equal(readyDetail.hintText, '碎片充足，可升星！');
    assert.match(readyDetail.attrText, /升星属性：攻击力 \+3%/);

    const highStar = buildTowerView(configs, levels, grades, catalog,
        [{ id: 69002, level: 30, curQuality: 6, battle: 1 }], 69002, inv, 500).selected;
    const highDetail = recruitDetailView(highStar);
    assert.equal(highDetail.showStarIcons, false);
    assert.equal(highDetail.isSkillLocked, false);
    assert.match(highDetail.starSummary, /★ 6\s+→\s+★ 7/);

    const maxStar = buildTowerView(configs, levels, grades, catalog,
        [{ id: 69002, level: 100, curQuality: 17, battle: 1 }], 69002, inv, 500).selected;
    const maxDetail = recruitDetailView(maxStar);
    assert.equal(maxDetail.isMaxStar, true);
    assert.equal(maxDetail.hintText, '已达最高星级');
});

test('招募面板绑定新版详情卡、4张预览卡及未改动的单抽十连按钮', () => {
    const prefab = JSON.parse(readFileSync(new URL('../assets/bundles/main-pages/ui/Tower/TowerRecruitPage.prefab', import.meta.url), 'utf8'));
    const page = prefab.find(row => row.recruitPanel);
    const panel = prefab[page.recruitPanel.__id__];
    const nodeOf = (ref: { __id__: number }) => prefab[prefab[ref.__id__].node.__id__];

    for (const key of ['qualityBadgeBg', 'qualityBadgeLabel', 'statusBadge', 'statusBadgeLabel',
        'starIconsRow', 'unactivatedStarLabel', 'starSummaryLabel', 'skillEffect', 'skillLockIcon',
        'detailProgFill', 'detailProgLabel', 'detailProgUpArrow', 'detailHintBg', 'detailHintLabel',
        'pillReadyFrame', 'pillDefaultFrame', 'attrLabel', 'attrUpArrow']) {
        assert.ok(panel[key], `RecruitPanel.${key} should be bound`);
    }
    assert.equal(panel.coinValue, undefined);
    assert.equal(panel.supply, undefined);
    assert.equal(panel.curStarNodes.length, 5);
    assert.equal(panel.nextStarNodes.length, 5);
    for (const key of ['cardFrames', 'cardLevels', 'cardProgFills', 'cardLocks', 'cardDims',
        'cardStatusTags', 'cardStatusTagBgs', 'cardStatusTagLabels', 'cardCanUpgradeTags']) {
        assert.equal(panel[key].length, 4, `RecruitPanel.${key} length should be 4`);
    }

    const singleNode = nodeOf(panel.single);
    const tenNode = nodeOf(panel.ten);
    assert.deepEqual([singleNode._lpos.x, singleNode._lpos.y], [-174, -174]);
    assert.deepEqual([tenNode._lpos.x, tenNode._lpos.y], [174, -174]);
});

test('招募独立弹窗继承 PopupBase 支持空白关闭、概率列表及结算进度展示', () => {
    const rateList = recruitRateItems(configs, rows<RecruitDrop>('refSmallAll', 'itemBoxPro'), recruit.rewards[0].resId);
    assert.equal(rateList.length, 6);
    assert.deepEqual(rateList.map(r => r.name), ['钻石', '图纸', '普通箭塔碎片', '电塔碎片', '守卫塔碎片', '机器守卫碎片']);
    assert.equal(rateList[0].tone, RecruitItemTone.Gold);
    assert.equal(rateList[0].isPiece, false);
    assert.equal(rateList[3].tone, RecruitItemTone.Green);
    assert.equal(rateList[3].isPiece, true);
    assert.equal(rateList[5].percent, '3.0%');

    const inv = new Map([['19002', 35]]);
    const state = buildTowerView(configs, levels, grades, catalog,
        [{ id: 69002, level: 4, curQuality: 1, battle: 1 }], 69002, inv, 500, 12379);
    const dialog = recruitResultDialog({
        rewards: [{ resId: 10902, number: 3 }, { resId: 19002, number: 4 }],
        target: 69002, before: 31, count: 10,
    }, configs, state);
    assert.equal(dialog.celebratory, true);
    assert.equal(dialog.summaryName, '电塔碎片');
    assert.equal(dialog.summaryBefore, 31);
    assert.equal(dialog.summaryAfter, 35);
    assert.equal(dialog.summaryGoal, 20);
    assert.equal(dialog.summaryReadyText, '可升星!');
    assert.equal(dialog.loot?.length, 2);
    assert.equal(dialog.loot?.[0].tone, RecruitItemTone.Blueprint);
    assert.equal(dialog.loot?.[1].isPiece, true);

    const popupPrefab = JSON.parse(readFileSync(new URL('../assets/bundles/main-pages/ui/Tower/TowerRecruitPopup.prefab', import.meta.url), 'utf8'));
    const popup = popupPrefab.find((row: Record<string, unknown>) => row.modalRatesBox !== undefined);
    assert.ok(popup, 'TowerRecruitPopup component should exist');
    assert.equal(popup.closeOnBlank, true);
    assert.equal(popup.motionEnabled, true);
    assert.equal(popup.contentNodes.length, 1);
    assert.equal(popupPrefab[popup.contentNodes[0].__id__]._name, 'Panel');
    assert.equal(popupPrefab.filter((row: Record<string, unknown>) => row.__type__ === 'cc.LabelOutline').length, 0);
    for (const key of ['panel', 'heading', 'body', 'prize', 'dismiss', 'confirm', 'confirmText', 'done',
        'rewards', 'summary', 'modalRibbon', 'ribbonGoldFrame', 'ribbonRedFrame', 'modalStageBg',
        'modalRatesBox', 'modalFootnote', 'modalDeltaRow', 'modalBeforeLabel', 'modalAfterLabel',
        'modalProgRow', 'modalProgFill', 'modalProgLabel', 'modalReadyBadge', 'modalReadyLabel', 'beer']) {
        assert.ok(popup[key], `TowerRecruitPopup.${key} should be bound`);
    }
    for (const key of ['slots', 'icons', 'captions', 'slotBgs', 'slotPuzzles',
        'rateRows', 'rateRowBgs', 'rateRowPuzzles', 'rateRowIcons', 'rateRowNames', 'rateRowPcts']) {
        assert.equal(popup[key].length, 6, `TowerRecruitPopup.${key} length should be 6`);
    }
    for (const ref of [popup.dismiss, popup.confirm, popup.done]) {
        const button = popupPrefab[ref.__id__];
        assert.equal(button.__type__, 'cc.Button');
        assert.equal(button._transition, 0);
        assert.equal(button._target, null);
    }
});


test('招募默认选中可激活或升星的塔，未确认状态跨弹窗保持直到显式重置', () => {
    const state = view(69001);
    const ready = state.cards.find(card => {
        const cardView = recruitCardView(card);
        return cardView.canActivate || cardView.canUpgrade;
    });
    assert.ok(ready, 'fixture should contain a ready tower');
    assert.equal(defaultRecruitTowerId(state.cards), ready!.id);
    assert.equal(defaultRecruitTowerId([]), 0);
    resetRecruitResultUnconfirmed();
    assert.equal(isRecruitResultUnconfirmed(), false);
    markRecruitResultUnconfirmed();
    assert.equal(isRecruitResultUnconfirmed(), true);
    resetRecruitResultUnconfirmed();
    assert.equal(isRecruitResultUnconfirmed(), false);
});

test('招募弹窗页在加载中与弹窗打开时禁用关闭入口，并按状态派发意图', () => {
    let closed = 0;
    class FakePopupBase {
        contentNodes: unknown[] = [];
        closeByButton(): void { closed += 1; }
        protected onInit(): void {}
    }
    const intents: Record<string, unknown>[] = [];
    const eventsResult = loadTsModule<Record<string, unknown>>('assets/script/app/tower/TowerRecruitEvents.ts', {});
    assert.deepEqual(eventsResult.unresolved, []);
    const pageResult = loadTsModule<{ TowerRecruitPage: new () => Record<string, any> }>(
        'assets/script/app/tower/TowerRecruitPage.ts',
        { modules: {
            cc: ccStub({ SpriteFrame: class {}, Button: { EventType: { CLICK: 'click' } } }),
            '/framework/event/EventMgr': { EventMgr: { instance: { emit: (_event: string, intent: Record<string, unknown>) => intents.push(intent) } } },
            '/framework/ui/PopupBase': { PopupBase: FakePopupBase },
            '/common/ResBar': { ResBar: class {} },
            '/TowerRecruitEvents': eventsResult.exports,
            '/TowerRecruitPanel': { TowerRecruitPanel: class {} },
            '/TowerRecruitModel': { RECRUIT_BEER_ID: 10901 },
        } },
    );
    assert.deepEqual(pageResult.unresolved, []);
    const makeNode = () => {
        const listeners: { event: string; cb: (...args: unknown[]) => void; target: unknown }[] = [];
        return {
            active: true,
            on(event: string, cb: (...args: unknown[]) => void, target: unknown) { listeners.push({ event, cb, target }); },
            click() { for (const listener of listeners.filter(entry => entry.event === 'click')) listener.cb.call(listener.target); },
        };
    };
    const resBar = { entries: [] as unknown[], renderEntries(entries: unknown[]) { this.entries = entries; } };
    const page = new pageResult.exports.TowerRecruitPage();
    page.topResBarNode = { active: true, getComponent: () => resBar };
    page.back = { node: makeNode(), interactable: true };
    page.towerButton = { node: makeNode(), interactable: true };
    page.retry = { node: makeNode(), interactable: true };
    page.status = { node: makeNode(), string: '' };
    page.recruitPanel = { node: makeNode(), renders: 0, last: null as unknown, render(...args: unknown[]) { this.renders += 1; this.last = args; } };
    page.towerFrames = [];
    page.qualityFrames = [];
    page.onInit();
    assert.equal(page.contentNodes.length, 1);
    assert.equal(page.contentNodes[0], page.recruitPanel.node);
    assert.equal(page.topResBarNode.active, false);
    assert.equal(page.recruitPanel.node.active, false);
    assert.equal(page.back.interactable, true);
    assert.equal(page.towerButton.interactable, false);
    assert.equal(page.status.node.active, true);
    assert.equal(page.retry.node.active, false);

    const state = view(69001);
    const art = { forge: {}, blueprint: {}, gold: {} };
    page.render(state, true, { dialog: null }, art);
    assert.equal(page.topResBarNode.active, true);
    assert.equal(page.recruitPanel.node.active, true);
    assert.equal(page.back.interactable, false);
    assert.equal(page.towerButton.interactable, false);
    assert.equal(page.status.node.active, false);
    assert.equal(page.retry.node.active, false);
    assert.equal(resBar.entries.length, 3);
    assert.equal(page.recruitPanel.renders, 1);

    page.render(state, false, { dialog: { title: '招募说明' } }, art);
    assert.equal(page.back.interactable, false);
    assert.equal(page.towerButton.interactable, false);

    page.render(state, false, { dialog: null }, art);
    assert.equal(page.back.interactable, true);
    assert.equal(page.towerButton.interactable, true);
    page.back.node.click();
    assert.equal(closed, 1);
    const intent = eventsResult.exports.TowerRecruitIntent as Record<string, string>;
    page.towerButton.node.click();
    assert.equal(intents[intents.length - 1].kind, intent.Tower);
    page.retry.node.click();
    assert.equal(intents[intents.length - 1].kind, intent.Retry);
});

test('防御塔目录按钮复用 common 公共按钮（黄/蓝九宫），状态徽章保留原金色底图', () => {
    const read = (rel: string) => JSON.parse(readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8'));
    const metaSfUuid = (relPath: string) => {
        const meta = JSON.parse(readFileSync(new URL(`../${relPath}.meta`, import.meta.url), 'utf8'));
        return `${meta.uuid}@f9941`;
    };
    const commonYellow = metaSfUuid('assets/resources/image/common/ui/button/btn_primary_yellow.png');
    const commonBlue = metaSfUuid('assets/resources/image/common/ui/button/btn_cancel_blue.png');
    const spriteOfNamed = (doc: Record<string, any>[], name: string) => {
        const nodes = doc.filter(row => row.__type__ === 'cc.Node' && row._name === name);
        assert.equal(nodes.length, 1, `${name} 节点数量`);
        const compId = (nodes[0]._components as { __id__: number }[]).map(ref => ref.__id__).find(id => doc[id].__type__ === 'cc.Sprite');
        assert.ok(compId !== undefined, `${name} 缺 cc.Sprite`);
        return doc[compId];
    };
    const expectCommon = (doc: Record<string, any>[], name: string, frame: string) => {
        const sprite = spriteOfNamed(doc, name);
        assert.equal(sprite._spriteFrame.__uuid__, frame, `${name} 应复用公共按钮`);
        assert.equal(sprite._type, 1, `${name} 应为 SLICED 九宫`);
    };

    const tower = read('assets/bundles/main-pages/ui/Tower/TowerPage.prefab');
    expectCommon(tower, 'Upgrade', commonBlue);
    expectCommon(tower, 'Grade', commonYellow);
    expectCommon(tower, 'Retry', commonYellow);
    expectCommon(tower, 'ActionButton', commonYellow);

    const recruit = read('assets/bundles/main-pages/ui/Tower/TowerRecruitPage.prefab');
    expectCommon(recruit, 'ten', commonYellow);
    expectCommon(recruit, 'Retry', commonYellow);

    const popup = read('assets/bundles/main-pages/ui/Tower/TowerRecruitPopup.prefab');
    expectCommon(popup, 'Done', commonBlue);
    expectCommon(popup, 'Dismiss', commonBlue);
    expectCommon(popup, 'Continue', commonYellow);
    // ReadyBadge 是 132×34 的「可升星!」状态徽章而非按钮，保留原金色底图，避免 44 高九宫边框在 34 高节点上被压缩。
    assert.equal(spriteOfNamed(popup, 'ReadyBadge')._spriteFrame.__uuid__,
        metaSfUuid('assets/bundles/main-pages/image/tower/recruit_modal_btn_gold.png'));

    const playerInfo = read('assets/bundles/main-pages/ui/PlayerInfo/PlayerInfo.prefab');
    expectCommon(playerInfo, 'RenamePaidBtn', commonYellow);
    expectCommon(playerInfo, 'RedeemBtn', commonYellow);
});
