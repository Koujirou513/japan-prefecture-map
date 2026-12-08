import type { AgeBand } from '../lib/ages.ts';
import { SECTIONS, type AreaSummary, type Metric, type RankingEntry, type RankingOrder, type SectionId } from '../lib/stats.ts';
import { createElement } from './dom.ts';

export interface PanelContext {
  readonly visibleSections: ReadonlySet<SectionId>;
  /** 順位の説明(例: "47都道府県中" / "東京都内62区市町村中") */
  readonly rankScope: string;
  readonly asOfNote: string;
}

function renderAgeChart(bands: readonly AgeBand[]): HTMLElement {
  const maxPercent = Math.max(...bands.map((band) => band.percent), 1);
  const list = createElement('div', { className: 'age-chart' });
  list.setAttribute('role', 'list');
  for (const band of bands) {
    const bar = createElement('span', { className: 'age-bar' });
    bar.style.width = `${(band.percent / maxPercent) * 100}%`;
    const row = createElement('div', { className: 'age-row' }, [
      createElement('span', { className: 'age-label', text: band.label }),
      createElement('span', { className: 'age-track' }, [bar]),
      createElement('span', {
        className: 'age-value',
        text: `${band.percent.toFixed(1)}%(${band.population.toLocaleString('ja-JP')}人)`,
      }),
    ]);
    row.setAttribute('role', 'listitem');
    list.append(row);
  }
  return list;
}

/** 表に出している指標の意味。地域を切り替えても開閉状態を保つ */
function renderGlossary(items: AreaSummary['items'], open: boolean): HTMLElement {
  const list = createElement('dl', { className: 'glossary-list' });
  for (const item of items) {
    list.append(createElement('dt', { text: item.label }), createElement('dd', { text: item.description }));
  }
  const glossary = createElement('details', { className: 'glossary' }, [
    createElement('summary', { text: '指標の説明' }),
    list,
  ]);
  glossary.open = open;
  return glossary;
}

export function renderSummary(container: HTMLElement, summary: AreaSummary, context: PanelContext): void {
  const { visibleSections } = context;
  const glossaryWasOpen = container.querySelector<HTMLDetailsElement>('details.glossary')?.open ?? false;
  const showComparison = visibleSections.has('comparison');
  const visibleItems = summary.items.filter((item) => visibleSections.has(item.section));

  const children: HTMLElement[] = [];
  if (visibleItems.length > 0) {
    const headRow = createElement('tr', {}, [
      createElement('th', { text: '項目' }),
      createElement('th', { text: '値' }),
      ...(showComparison
        ? [createElement('th', { text: summary.parentName }), createElement('th', { text: '順位' })]
        : []),
    ]);
    const body = createElement('tbody');
    for (const item of visibleItems) {
      const label = createElement('th', { className: 'row-label', text: item.label });
      label.title = item.description;
      body.append(
        createElement('tr', {}, [
          label,
          createElement('td', { className: 'value', text: item.value }),
          ...(showComparison
            ? [
                createElement('td', { className: 'muted', text: item.parentValue }),
                createElement('td', { className: 'rank', text: item.rank === null ? '—' : `${item.rank}位` }),
              ]
            : []),
        ]),
      );
    }
    children.push(
      createElement('table', { className: 'stats-table' }, [createElement('thead', {}, [headRow]), body]),
      renderGlossary(visibleItems, glossaryWasOpen),
    );
  }
  if (showComparison) {
    children.push(
      createElement('p', { className: 'note', text: `順位は${context.rankScope}で値の大きい順。` }),
    );
  }
  if (visibleSections.has('ages')) {
    children.push(createElement('h3', { text: '年齢構成(10歳階級)' }), renderAgeChart(summary.ageBands));
  }
  if (visibleSections.has('area') && summary.areaIsReferenceValue) {
    children.push(createElement('p', { className: 'note', text: '面積は境界未定部を含む参考値です。' }));
  }
  if (children.length === 0) {
    children.push(createElement('p', { className: 'muted', text: '表示する項目が選ばれていません。「表示項目」で選んでください。' }));
  }
  children.push(createElement('p', { className: 'note', text: context.asOfNote }));
  container.replaceChildren(...children);
}

export function renderSectionToggles(
  container: HTMLElement,
  visibleSections: ReadonlySet<SectionId>,
  onChange: (section: SectionId, visible: boolean) => void,
): void {
  const items = SECTIONS.map((section) => {
    const checkbox = createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = visibleSections.has(section.id);
    checkbox.addEventListener('change', () => onChange(section.id, checkbox.checked));
    return createElement('label', { className: 'toggle' }, [checkbox, createElement('span', { text: section.label })]);
  });
  container.replaceChildren(...items);
}

export interface RankingView {
  readonly title: string;
  readonly entries: readonly RankingEntry[];
  readonly metric: Metric;
  readonly metrics: readonly Metric[];
  /** 地図と同じ色を棒に使う */
  readonly colorOf: (code: string) => string;
  readonly order: RankingOrder;
  readonly selectedCode: string | null;
  readonly onSelect: (code: string) => void;
  readonly onMetricChange: (metricId: string) => void;
  readonly onOrderChange: (order: RankingOrder) => void;
}

/** 都道府県(全国表示時)または県内市区町村のランキング */
export function renderRanking(container: HTMLElement, view: RankingView): void {
  const metricSelect = createElement('select');
  metricSelect.setAttribute('aria-label', 'ランキングの指標');
  for (const metric of view.metrics) {
    metricSelect.append(new Option(metric.label, metric.id, false, metric.id === view.metric.id));
  }
  metricSelect.addEventListener('change', () => view.onMetricChange(metricSelect.value));

  const orderButton = createElement('button', {
    className: 'secondary',
    text: view.order === 'descending' ? '高い順 ↓' : '低い順 ↑',
  });
  orderButton.type = 'button';
  orderButton.title = '並び順を切り替える';
  orderButton.addEventListener('click', () =>
    view.onOrderChange(view.order === 'descending' ? 'ascending' : 'descending'),
  );

  const title = createElement('h3', { text: view.title });
  title.id = 'ranking-title';

  const list = createElement('ol', { className: 'ranking-list' });
  let selectedRow: HTMLElement | null = null;
  for (const entry of view.entries) {
    const bar = createElement('span', { className: 'ranking-bar' });
    bar.style.width = `${entry.barRatio * 100}%`;
    bar.style.background = view.colorOf(entry.code);
    const button = createElement('button', { className: 'ranking-row' }, [
      createElement('span', { className: 'ranking-rank', text: entry.rank === null ? '—' : String(entry.rank) }),
      createElement('span', { className: 'ranking-name', text: entry.name }),
      createElement('span', { className: 'ranking-track' }, [bar]),
      createElement('span', { className: 'ranking-value', text: entry.value }),
    ]);
    button.type = 'button';
    button.addEventListener('click', () => view.onSelect(entry.code));
    const item = createElement('li', {}, [button]);
    if (entry.code === view.selectedCode) {
      item.classList.add('is-selected');
      button.setAttribute('aria-current', 'true');
      selectedRow = item;
    }
    list.append(item);
  }

  container.replaceChildren(
    createElement('div', { className: 'ranking-header' }, [title, metricSelect, orderButton]),
    list,
  );
  if (selectedRow) {
    // パネル全体ではなく一覧の中だけをスクロールさせる
    list.scrollTop = selectedRow.offsetTop - list.clientHeight / 2 + selectedRow.clientHeight / 2;
  }
}
