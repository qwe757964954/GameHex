/**
 * 起始格（初始基地）的美术口径。
 *
 * 起始格不在地图 JSON 的 `sites` 里（`startCellId` 单独一档），所以它没有 `buildingId`；
 * 但它的外观在表里是**有行**的 —— `build` 表 `69001`，页签备注写的正是「初始基地」。
 *
 * 取图链路（2026-12-14 第 205 批起，`TerritoryPageAssets.loadTerritoryBattleArt`）：
 * **表优先** `buildFrames.get(69001)` ⇒ 改表 `buildresource` 即可换图，不用动代码；
 * 表缺行 / 图加载失败才退回 {@link TERRITORY_START_FALLBACK_ART}。
 *
 * 本文件保持**零 `cc` 依赖**：常量为纯数据，测试可直接在 Node 里比对表与代码是否同步。
 */

/** 起始格（初始基地）在 `build` 表里的行号。 */
export const TERRITORY_START_BUILD_ID = 69001;

/**
 * 起始格的**兜底**美术名（`image/buildings/` 下，不带目录与后缀）。
 *
 * 2026-12-14 第 205 批：`territory_home_v1`（蓝白补给箱）→ `base_main`（主城堡垒），
 * 用户原话「初始建筑icon使用这个图标base_main代替」。与大地图主城 71001、表 69001 同一张。
 *
 * ⚠️ 旧图 `image/territory/buildings/territory_home_v1` 仍被大地图「装饰雕像1」(71018) 引用，
 * **不要当死文件删掉**。
 */
export const TERRITORY_START_FALLBACK_ART = 'base_main';

/**
 * 表里 69001 该指向的完整图名（`assets/resources/` 相对路径，无后缀）。
 *
 * 兜底图在 `image/buildings/` 下；起始格与大地图主城同图，所以不套
 * `TERRITORY_BUILDING_ART_ROOT`（那是 `image/territory/buildings/`）。
 */
export const TERRITORY_START_BUILD_RESOURCE = `image/buildings/${TERRITORY_START_FALLBACK_ART}`;
