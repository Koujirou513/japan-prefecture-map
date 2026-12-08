import './style.css';
import nationalJson from './data/national.json';
import prefectureGeoJson from './data/prefectures.geo.json';
import { NO_DATA_COLOR, rankColoring, type RankColoring } from './lib/colors.ts';
import { formatIsoDate } from './lib/format.ts';
import { boundsOfGeometry, populatedCoreBounds, type Bounds } from './lib/geo.ts';
import { isDesignatedCity, parentAreaCode, resolveArea, shortWardName, type AreaResolution } from './lib/hierarchy.ts';
import { formatRoute, parseRoute, resolveYear, type Route } from './lib/route.ts';
import { parseSettings, toggleSection, visibleSectionsOf, type Settings } from './lib/settings.ts';
import {
  buildAreaSummary,
  buildRanking,
  findMetric,
  MAPPABLE_METRICS,
  type Metric,
  type RankingOrder,
} from './lib/stats.ts';
import type {
  AreaFeature,
  AreaStats,
  DesignatedCity,
  FeatureCollection,
  NationalDataset,
  PrefectureDetail,
  PrefectureGeometryFile,
  PrefectureStatsFile,
  YearDataset,
} from './lib/types.ts';
import { createElement, requireElement } from './ui/dom.ts';
import { createLegend } from './ui/legend.ts';
import { createMapView, ZOOM_STEP } from './ui/mapView.ts';
import { renderRanking, renderSectionToggles, renderSummary } from './ui/panel.ts';

const SETTINGS_KEY = 'japan-population-map:settings:v2';
/** 全国地図の表示範囲(沖ノ鳥島・南鳥島は範囲外) */
const JAPAN_BOUNDS: Bounds = { minLon: 122.5, maxLon: 146.2, minLat: 23.8, maxLat: 45.8 };
/** 県・政令市を開いたときに最初に映す範囲: 人口の99%が住む地域とそれに接する地域 */
const CORE_POPULATION_SHARE = 0.99;

const nationalData = nationalJson as unknown as NationalDataset;
const prefectureGeometry = prefectureGeoJson as unknown as FeatureCollection;
const availableYears = nationalData.years.map((entry) => entry.year);

function yearDatasetOf(year: number): YearDataset {
  const found = nationalData.years.find((entry) => entry.year === year);
  if (!found) throw new RangeError(`No data for ${year}`);
  return found;
}

/** 表示中の年のデータ */
let dataset: YearDataset = yearDatasetOf(nationalData.latestYear);

const elements = {
  map: requireElement('#map', HTMLDivElement),
  status: requireElement('#map-status', HTMLParagraphElement),
  legend: requireElement('#legend', HTMLDivElement),
  backButton: requireElement('#back-button', HTMLButtonElement),
  areaSelect: requireElement('#area-select', HTMLSelectElement),
  areaSelectLabel: requireElement('#area-select-label', HTMLSpanElement),
  yearSelect: requireElement('#year-select', HTMLSelectElement),
  metricSelect: requireElement('#metric-select', HTMLSelectElement),
  zoomIn: requireElement('#zoom-in', HTMLButtonElement),
  zoomOut: requireElement('#zoom-out', HTMLButtonElement),
  zoomReset: requireElement('#zoom-reset', HTMLButtonElement),
  breadcrumb: requireElement('#breadcrumb', HTMLElement),
  panelTitle: requireElement('#panel-title', HTMLHeadingElement),
  toggles: requireElement('#section-toggles', HTMLDivElement),
  panelBody: requireElement('#panel-body', HTMLDivElement),
  ranking: requireElement('#ranking', HTMLElement),
  tooltip: requireElement('#tooltip', HTMLDivElement),
  sources: requireElement('#sources', HTMLElement),
};

function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(SETTINGS_KEY));
  } catch {
    // ストレージが使えない環境(プライベートモード等)では既定値で動かす
    return parseSettings(null);
  }
}

function saveSettings(next: Settings): void {
  settings = next;
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // 保存できなくても表示は続ける
  }
}

let settings = loadSettings();

/** 地図に表示している階層 */
type MapLevel =
  | { readonly level: 'national'; readonly key: string; readonly units: readonly AreaStats[] }
  | {
      readonly level: 'prefecture';
      readonly key: string;
      readonly units: readonly AreaStats[];
      readonly prefecture: AreaStats;
      readonly detail: PrefectureDetail;
    }
  | {
      readonly level: 'city';
      readonly key: string;
      readonly units: readonly AreaStats[];
      readonly prefecture: AreaStats;
      readonly detail: PrefectureDetail;
      readonly city: DesignatedCity;
      readonly cityStats: AreaStats;
    };

/** 現在の選択。地図の階層とパネルの内容はここから決まる */
interface Selection {
  readonly year: number;
  readonly prefecture: AreaStats | null;
  readonly detail: LoadedDetail | null;
  readonly resolution: AreaResolution;
}

interface LoadedDetail {
  readonly detail: PrefectureDetail;
  /** 境界ファイル名。同じなら年を切り替えても地図を描き直さない */
  readonly geometryFile: string;
}

function nationalSelection(year: number): Selection {
  return { year, prefecture: null, detail: null, resolution: { kind: 'prefecture' } };
}

/** 表示中の年のまま、場所だけを指定した移動先 */
function placeRoute(prefecture: string | null, area: string | null): Route {
  return { year: dataset.year, prefecture, area };
}

let shownLevel: MapLevel | null = null;
let selection: Selection = nationalSelection(dataset.year);
/** 地図に表示中の地域の統計(色分け・ツールチップ用) */
let mapUnits = new Map<string, AreaStats>();
let navigationToken = 0;
let rankingOrder: RankingOrder = 'descending';
let currentColoring: RankColoring | null = null;
const legend = createLegend(elements.legend);

/** 失敗した読み込みは次回やり直せるよう、キャッシュから外す */
function cached<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  const existing = cache.get(key);
  if (existing) return existing;
  const request = load().catch((error: unknown) => {
    cache.delete(key);
    throw error;
  });
  cache.set(key, request);
  return request;
}

async function fetchJson(path: string): Promise<unknown> {
  const response = await fetch(`${import.meta.env.BASE_URL}data/${path}`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

const statsCache = new Map<string, Promise<PrefectureStatsFile>>();
const geometryCache = new Map<string, Promise<PrefectureGeometryFile>>();
const detailCache = new Map<string, Promise<LoadedDetail>>();

function loadStats(year: number, prefecture: string): Promise<PrefectureStatsFile> {
  return cached(statsCache, `${year}/${prefecture}`, async () => {
    const file = (await fetchJson(`${year}/${prefecture}.json`)) as PrefectureStatsFile;
    if (!Array.isArray(file.municipalities) || !Array.isArray(file.cities) || typeof file.geometryFile !== 'string') {
      throw new Error('市区町村データの形式が正しくありません');
    }
    return file;
  });
}

function loadGeometry(fileName: string): Promise<PrefectureGeometryFile> {
  return cached(geometryCache, fileName, async () => {
    const file = (await fetchJson(`geometry/${fileName}`)) as PrefectureGeometryFile;
    if (!Array.isArray(file.units?.features) || !Array.isArray(file.cities)) {
      throw new Error('境界データの形式が正しくありません');
    }
    return file;
  });
}

/** 境界の地物名を、その年の統計の名前にそろえる */
function withNames(collection: FeatureCollection, stats: readonly AreaStats[]): FeatureCollection {
  const names = new Map(stats.map((entry) => [entry.code, entry.name]));
  return {
    type: 'FeatureCollection',
    features: collection.features.map(
      (feature): AreaFeature => ({
        ...feature,
        properties: { code: feature.properties.code, name: names.get(feature.properties.code) ?? feature.properties.name },
      }),
    ),
  };
}

/** 1年分の県の統計と、その年の市区町村の構成に合う境界を合わせる */
function loadDetail(year: number, prefecture: string): Promise<LoadedDetail> {
  return cached(detailCache, `${year}/${prefecture}`, async () => {
    const stats = await loadStats(year, prefecture);
    const geometry = await loadGeometry(stats.geometryFile);
    const cities = stats.cities.map((city): DesignatedCity => {
      const cityGeometry = geometry.cities.find((candidate) => candidate.code === city.code);
      if (!cityGeometry) throw new Error(`${city.name}の区の境界がありません`);
      return { ...city, geometry: withNames(cityGeometry.geometry, city.wards) };
    });
    return {
      geometryFile: stats.geometryFile,
      detail: {
        prefectureCode: stats.prefectureCode,
        municipalities: stats.municipalities,
        geometry: withNames(geometry.units, stats.municipalities),
        cities,
      },
    };
  });
}

/** 選択から、表示すべき地図の階層を決める */
function levelFor(next: Selection): MapLevel {
  const { prefecture, resolution } = next;
  if (!prefecture || !next.detail) {
    return { level: 'national', key: 'national', units: dataset.prefectures };
  }
  const { detail, geometryFile } = next.detail;
  if (resolution.kind === 'city' || resolution.kind === 'ward') {
    const cityStats = resolution.kind === 'city' ? resolution.stats : resolution.cityStats;
    return {
      level: 'city',
      key: `${geometryFile}:${resolution.city.code}`,
      units: resolution.city.wards,
      prefecture,
      detail,
      city: resolution.city,
      cityStats,
    };
  }
  return { level: 'prefecture', key: geometryFile, units: detail.municipalities, prefecture, detail };
}

/** 地図上で選択枠を付ける地域 */
function selectedMapCode(next: Selection): string | null {
  const { resolution } = next;
  return resolution.kind === 'municipality' || resolution.kind === 'ward' ? resolution.stats.code : null;
}

/** 地図で地域を選んだときの移動先 */
function routeForMapCode(code: string): Route {
  if (!shownLevel || shownLevel.level === 'national') return placeRoute(code.slice(0, 2), null);
  return placeRoute(shownLevel.prefecture.code.slice(0, 2), code);
}

/** 1つ上の階層への移動先(全国なら null) */
function parentRoute(current: Selection): Route | null {
  const { prefecture, resolution } = current;
  if (!prefecture) return null;
  const prefectureCode = prefecture.code.slice(0, 2);
  if (resolution.kind === 'prefecture') return placeRoute(null, null);
  return placeRoute(prefectureCode, parentAreaCode(resolution));
}

const mapView = createMapView(elements.map, {
  onHover(code, position) {
    const stats = code === null ? undefined : mapUnits.get(code);
    if (!stats || !position) {
      elements.tooltip.hidden = true;
      markSelectionOnLegend();
      return;
    }
    legend.mark(stats.code, stats.name);
    const metric = currentMetric();
    const value = metric.valueOf(stats);
    const opensWards =
      shownLevel?.level === 'prefecture' && isDesignatedCity(shownLevel.detail, stats.code);
    elements.tooltip.replaceChildren(
      createElement('strong', { text: stats.name }),
      createElement('span', { text: `${metric.label}: ${value === null ? '—' : metric.format(value)}` }),
      ...(opensWards ? [createElement('span', { className: 'tooltip-hint', text: 'クリックで区ごとに表示' })] : []),
    );
    elements.tooltip.hidden = false;
    const offset = 14;
    const left = Math.min(position.x + offset, window.innerWidth - elements.tooltip.offsetWidth - 8);
    const top = Math.max(position.y - elements.tooltip.offsetHeight - offset, 8);
    elements.tooltip.style.left = `${left}px`;
    elements.tooltip.style.top = `${top}px`;
  },
  onSelect(code) {
    navigate(routeForMapCode(code));
  },
});

function currentMetric(): Metric {
  return findMetric(settings.mapMetric);
}

function scopeLabel(level: MapLevel): string {
  if (level.level === 'national') return '47都道府県を';
  if (level.level === 'prefecture') return '県内の市区町村を';
  return '市内の区を';
}

function applyColors(): void {
  if (!shownLevel) return;
  const metric = currentMetric();
  currentColoring = rankColoring(shownLevel.units, metric);
  for (const [code, color] of currentColoring.colors) mapView.setFillColor(code, color);
  legend.update(metric, currentColoring, scopeLabel(shownLevel));
  markSelectionOnLegend();
}

/** ホバーしていないときは、選択中の地域の位置を凡例に示す */
function markSelectionOnLegend(): void {
  const code = selectedMapCode(selection);
  legend.mark(code, code === null ? null : (mapUnits.get(code)?.name ?? null));
}

/** 境界が同じまま統計だけが変わったとき(年の切り替え)は、地図の表示範囲を保って塗り直す */
function refreshLevel(level: MapLevel): void {
  shownLevel = level;
  mapUnits = new Map(level.units.map((stats) => [stats.code, stats]));
  applyColors();
}

function showLevel(level: MapLevel): void {
  shownLevel = level;
  mapUnits = new Map(level.units.map((stats) => [stats.code, stats]));
  if (level.level === 'national') {
    mapView.render(prefectureGeometry.features, {
      label: '日本の都道府県',
      projectionBounds: JAPAN_BOUNDS,
      initialBounds: JAPAN_BOUNDS,
    });
  } else {
    const geometry = level.level === 'city' ? level.city.geometry : level.detail.geometry;
    const core = populatedCoreBounds(
      geometry.features.map((feature) => ({
        bounds: boundsOfGeometry(feature.geometry),
        weight: mapUnits.get(feature.properties.code)?.population ?? null,
      })),
      CORE_POPULATION_SHARE,
    );
    const label = level.level === 'city' ? `${level.city.name}の区` : `${level.prefecture.name}の市区町村`;
    mapView.render(geometry.features, { label, initialBounds: core });
  }
  applyColors();
}

function updateToolbar(level: MapLevel): void {
  const selected = selectedMapCode(selection);
  const options: HTMLOptionElement[] = [];
  if (level.level === 'national') {
    elements.backButton.hidden = true;
    elements.areaSelectLabel.textContent = '都道府県';
    options.push(new Option('選択してください', ''));
    options.push(...level.units.map((stats) => new Option(stats.name, stats.code)));
    elements.areaSelect.replaceChildren(...options);
    elements.areaSelect.value = '';
    return;
  }
  elements.backButton.hidden = false;
  if (level.level === 'prefecture') {
    elements.backButton.textContent = '← 全国に戻る';
    elements.areaSelectLabel.textContent = '市区町村';
    options.push(new Option(`${level.prefecture.name}全体`, ''));
    for (const stats of level.units) {
      const label = isDesignatedCity(level.detail, stats.code) ? `${stats.name} ▸ 区ごとに表示` : stats.name;
      options.push(new Option(label, stats.code));
    }
  } else {
    elements.backButton.textContent = `← ${level.prefecture.name}に戻る`;
    elements.areaSelectLabel.textContent = '区';
    options.push(new Option(`${level.city.name}全体`, level.city.code));
    options.push(...level.units.map((stats) => new Option(shortWardName(stats.name, level.city.name), stats.code)));
  }
  elements.areaSelect.replaceChildren(...options);
  elements.areaSelect.value = selected ?? (level.level === 'city' ? level.city.code : '');
}

function renderBreadcrumb(current: Selection): void {
  const steps: { text: string; route: Route }[] = [{ text: '全国', route: placeRoute(null, null) }];
  const { prefecture, resolution } = current;
  if (prefecture) {
    const prefectureCode = prefecture.code.slice(0, 2);
    steps.push({ text: prefecture.name, route: placeRoute(prefectureCode, null) });
    if (resolution.kind === 'ward') {
      steps.push({ text: resolution.cityStats.name, route: placeRoute(prefectureCode, resolution.city.code) });
    }
    if (resolution.kind !== 'prefecture') {
      const text =
        resolution.kind === 'ward' ? shortWardName(resolution.stats.name, resolution.cityStats.name) : resolution.stats.name;
      steps.push({ text, route: placeRoute(prefectureCode, resolution.stats.code) });
    }
  }
  const crumbs: HTMLElement[] = [];
  steps.forEach((step, index) => {
    if (index > 0) crumbs.push(createElement('span', { className: 'separator', text: '›' }));
    if (index === steps.length - 1) {
      crumbs.push(createElement('span', { text: step.text }));
      return;
    }
    const anchor = createElement('a', { text: step.text });
    anchor.href = formatRoute(step.route, nationalData.latestYear) || '#';
    anchor.addEventListener('click', (event) => {
      event.preventDefault();
      navigate(step.route);
    });
    crumbs.push(anchor);
  });
  elements.breadcrumb.replaceChildren(...crumbs);
}

function setMapMetric(metricId: string): void {
  saveSettings({ ...settings, mapMetric: findMetric(metricId).id });
  elements.metricSelect.value = settings.mapMetric;
  applyColors();
  renderPanel();
}

function renderRankingSection(): void {
  const visible = visibleSectionsOf(settings).has('ranking');
  elements.ranking.hidden = !visible || shownLevel === null;
  if (elements.ranking.hidden || !shownLevel) return;
  const level = shownLevel;
  const metric = currentMetric();
  const title =
    level.level === 'national'
      ? '都道府県ランキング'
      : level.level === 'prefecture'
        ? `${level.prefecture.name}の市区町村ランキング`
        : `${level.city.name}の区ランキング`;
  renderRanking(elements.ranking, {
    title,
    entries: buildRanking(level.units, metric, rankingOrder).map((entry) =>
      level.level === 'city' ? { ...entry, name: shortWardName(entry.name, level.city.name) } : entry,
    ),
    metric,
    metrics: MAPPABLE_METRICS,
    colorOf: (code) => currentColoring?.colors.get(code) ?? NO_DATA_COLOR,
    order: rankingOrder,
    selectedCode: selectedMapCode(selection),
    onSelect: (code) => navigate(routeForMapCode(code)),
    onMetricChange: setMapMetric,
    onOrderChange: (order) => {
      rankingOrder = order;
      renderRankingSection();
    },
  });
}

/** 見出しに年を添えて、どの時点の統計かを常に見えるようにする */
function setPanelTitle(name: string): void {
  elements.panelTitle.replaceChildren(
    name,
    createElement('span', { className: 'panel-year', text: `${dataset.year}年1月1日` }),
  );
}

function renderPanel(): void {
  renderRankingSection();
  renderBreadcrumb(selection);
  const visibleSections = visibleSectionsOf(settings);
  // ランキングはパネル下部の別枠に出すので、ここでは扱わない
  visibleSections.delete('ranking');
  const populationDate = formatIsoDate(dataset.meta.populationAsOf);
  const asOfNote = `人口・世帯数・年齢は${populationDate}現在(住民基本台帳)。増減率は${dataset.meta.changePeriod}の1年間。`;
  const { prefecture, resolution } = selection;
  const detail = selection.detail?.detail;

  if (!prefecture || !detail) {
    setPanelTitle('全国');
    // 全国には比較対象・順位がないので比較列は出さない
    visibleSections.delete('comparison');
    renderSummary(elements.panelBody, buildAreaSummary(dataset.national, [], dataset.national), {
      visibleSections,
      rankScope: '',
      asOfNote: `地図の都道府県をクリックすると、その県と市区町村の統計を表示します。${asOfNote}`,
    });
    return;
  }

  let target: AreaStats = prefecture;
  let peers: readonly AreaStats[] = dataset.prefectures;
  let parent: AreaStats = dataset.national;
  let rankScope = `${dataset.prefectures.length}都道府県中`;
  if (resolution.kind === 'municipality' || resolution.kind === 'city') {
    target = resolution.stats;
    peers = detail.municipalities;
    parent = prefecture;
    rankScope = `${prefecture.name}内の${detail.municipalities.length}市区町村中`;
  } else if (resolution.kind === 'ward') {
    target = resolution.stats;
    peers = resolution.city.wards;
    parent = resolution.cityStats;
    rankScope = `${resolution.cityStats.name}内の${resolution.city.wards.length}区中`;
  }
  setPanelTitle(target.name);
  renderSummary(elements.panelBody, buildAreaSummary(target, peers, parent), {
    visibleSections,
    rankScope,
    asOfNote:
      resolution.kind === 'city'
        ? `地図は${target.name}の区を表示しています。区をクリックすると区の統計を表示します。${asOfNote}`
        : asOfNote,
  });
}

function renderSources(): void {
  elements.sources.replaceChildren(
    createElement('h2', { text: '出典' }),
    createElement(
      'ul',
      {},
      dataset.meta.sources.map((source) => {
        const anchor = createElement('a', { text: source.title });
        anchor.href = source.url;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        return createElement('li', {}, [
          anchor,
          createElement('span', { text: `(${source.publisher}、${source.license})` }),
          createElement('div', { className: 'muted', text: source.note }),
        ]);
      }),
    ),
  );
}

function showStatus(message: string | null): void {
  elements.status.textContent = message ?? '';
  elements.status.hidden = message === null;
}

async function showRoute(route: Route): Promise<void> {
  const token = ++navigationToken;
  elements.tooltip.hidden = true;
  const year = resolveYear(route.year, availableYears, nationalData.latestYear);
  const yearData = yearDatasetOf(year);
  const prefecture = route.prefecture
    ? (yearData.prefectures.find((stats) => stats.code.slice(0, 2) === route.prefecture) ?? null)
    : null;
  let next: Selection = nationalSelection(year);
  let notice: string | null = null;
  if (prefecture && route.prefecture) {
    if (!detailCache.has(`${year}/${route.prefecture}`)) {
      showStatus(`${prefecture.name}の市区町村を読み込んでいます…`);
    }
    try {
      const loaded = await loadDetail(year, route.prefecture);
      if (token !== navigationToken) return;
      const resolution = resolveArea(loaded.detail, route.area);
      next = { year, prefecture, detail: loaded, resolution };
      // 年を切り替えた結果、その年には存在しない区などを指していた場合
      if (route.area !== null && resolution.kind === 'prefecture') {
        notice = `${year}年1月1日時点には、選んでいた地域(コード ${route.area})がないため、${prefecture.name}全体を表示しています。`;
      }
    } catch (error) {
      if (token !== navigationToken) return;
      showStatus(`${prefecture.name}の市区町村データを読み込めませんでした(${error instanceof Error ? error.message : String(error)})。`);
      return;
    }
  }
  showStatus(notice);

  const yearChanged = dataset.year !== year;
  dataset = yearData;
  selection = next;
  elements.yearSelect.value = String(year);
  if (yearChanged) renderSources();
  const level = levelFor(next);
  if (shownLevel?.key !== level.key) {
    showLevel(level);
  } else {
    refreshLevel(level);
  }
  const selected = selectedMapCode(next);
  mapView.setSelected(selected);
  if (selected) mapView.reveal(selected);
  markSelectionOnLegend();
  updateToolbar(level);
  renderPanel();
}

function navigate(route: Route): void {
  const hash = formatRoute(route, nationalData.latestYear);
  if (location.hash === hash || (hash === '' && location.hash === '')) {
    void showRoute(route);
    return;
  }
  // ハッシュの変更は hashchange で showRoute に渡る(ブラウザの戻る/進むにも対応)
  if (hash === '') {
    history.pushState(null, '', location.pathname + location.search);
    void showRoute(route);
  } else {
    location.hash = hash;
  }
}

window.addEventListener('hashchange', () => void showRoute(parseRoute(location.hash)));
window.addEventListener('popstate', () => {
  if (location.hash === '') void showRoute(parseRoute(''));
});

elements.backButton.addEventListener('click', () => {
  if (!shownLevel || shownLevel.level === 'national') return;
  navigate(shownLevel.level === 'city' ? placeRoute(shownLevel.prefecture.code.slice(0, 2), null) : placeRoute(null, null));
});
elements.areaSelect.addEventListener('change', () => {
  const value = elements.areaSelect.value;
  if (!shownLevel || shownLevel.level === 'national') {
    navigate(placeRoute(value === '' ? null : value.slice(0, 2), null));
    return;
  }
  navigate(placeRoute(shownLevel.prefecture.code.slice(0, 2), value === '' ? null : value));
});
elements.zoomIn.addEventListener('click', () => mapView.zoomBy(ZOOM_STEP));
elements.zoomOut.addEventListener('click', () => mapView.zoomBy(1 / ZOOM_STEP));
elements.zoomReset.addEventListener('click', () => mapView.resetView());
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const parent = parentRoute(selection);
  if (parent) navigate(parent);
});

// 新しい年を上に並べる
for (const year of [...availableYears].reverse()) {
  elements.yearSelect.append(new Option(`${year}年1月1日`, String(year)));
}
elements.yearSelect.addEventListener('change', () => {
  const { prefecture, resolution } = selection;
  const area = resolution.kind === 'prefecture' ? null : resolution.stats.code;
  navigate({ year: Number(elements.yearSelect.value), prefecture: prefecture?.code.slice(0, 2) ?? null, area });
});

for (const metric of MAPPABLE_METRICS) {
  elements.metricSelect.append(new Option(metric.label, metric.id, false, metric.id === settings.mapMetric));
}
elements.metricSelect.addEventListener('change', () => setMapMetric(elements.metricSelect.value));

renderSectionToggles(elements.toggles, visibleSectionsOf(settings), (section, visible) => {
  saveSettings(toggleSection(settings, section, visible));
  renderPanel();
});

renderSources();
void showRoute(parseRoute(location.hash));
