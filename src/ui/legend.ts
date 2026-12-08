import { legendGradient, type RankColoring } from '../lib/colors.ts';
import type { Metric } from '../lib/stats.ts';
import { createElement } from './dom.ts';

export interface Legend {
  update(metric: Metric, coloring: RankColoring, scopeLabel: string): void;
  /** 指定した地域の位置に印を付ける(null で消す) */
  mark(code: string | null, name: string | null): void;
}

/** 順位による連続グラデーションの凡例。ホバー中・選択中の地域の位置に印を出す */
export function createLegend(container: HTMLElement): Legend {
  let coloring: RankColoring | null = null;
  const marker = createElement('span', { className: 'legend-marker' });
  const markerLabel = createElement('span', { className: 'legend-marker-label' });
  marker.append(markerLabel);
  marker.hidden = true;

  return {
    update(metric, nextColoring, scopeLabel) {
      coloring = nextColoring;
      marker.hidden = true;
      if (nextColoring.steps === 0 || nextColoring.min === null || nextColoring.max === null) {
        container.replaceChildren();
        return;
      }
      const bar = createElement('div', { className: 'legend-bar' }, [marker]);
      bar.style.background = legendGradient();
      const labels = createElement('div', { className: 'legend-labels' }, [
        createElement('span', { text: `低 ${metric.format(nextColoring.min)}` }),
        createElement('span', {
          text: nextColoring.median === null ? '' : `中央値 ${metric.format(nextColoring.median)}`,
        }),
        createElement('span', { text: `高 ${metric.format(nextColoring.max)}` }),
      ]);
      container.replaceChildren(
        createElement('div', { className: 'legend-title' }, [
          createElement('strong', { text: metric.label }),
          createElement('span', {
            className: 'muted',
            text: `${scopeLabel}${nextColoring.steps}段階(順位で色分け・灰色はデータなし)`,
          }),
        ]),
        createElement('p', { className: 'legend-description', text: metric.description }),
        bar,
        labels,
      );
    },
    mark(code, name) {
      const position = code === null ? undefined : coloring?.positions.get(code);
      if (position === undefined || name === null) {
        marker.hidden = true;
        return;
      }
      marker.hidden = false;
      marker.style.left = `${position * 100}%`;
      markerLabel.textContent = name;
    },
  };
}
