import { MAPPABLE_METRICS, SECTIONS, type MetricId, type SectionId } from './stats.ts';

/**
 * 利用者の表示設定。localStorage に JSON で保存する。
 * 非表示にした項目を保存するので、あとから追加した項目は既定で表示される。
 */
export interface Settings {
  readonly hiddenSections: readonly SectionId[];
  readonly mapMetric: MetricId;
}

export const DEFAULT_SETTINGS: Settings = {
  hiddenSections: [],
  mapMetric: 'density',
};

const SECTION_IDS: readonly SectionId[] = SECTIONS.map((section) => section.id);
const MAPPABLE_IDS = new Set<string>(MAPPABLE_METRICS.map((metric) => metric.id));

/** 保存値を検証して読む。壊れた値・未知の項目は既定値で補う */
export function parseSettings(stored: string | null): Settings {
  if (stored === null) return DEFAULT_SETTINGS;
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof parsed !== 'object' || parsed === null) return DEFAULT_SETTINGS;
  const candidate = parsed as { hiddenSections?: unknown; mapMetric?: unknown };
  const hiddenSections = Array.isArray(candidate.hiddenSections)
    ? SECTION_IDS.filter((id) => (candidate.hiddenSections as unknown[]).includes(id))
    : DEFAULT_SETTINGS.hiddenSections;
  const mapMetric =
    typeof candidate.mapMetric === 'string' && MAPPABLE_IDS.has(candidate.mapMetric)
      ? (candidate.mapMetric as MetricId)
      : DEFAULT_SETTINGS.mapMetric;
  return { hiddenSections, mapMetric };
}

export function visibleSectionsOf(settings: Settings): Set<SectionId> {
  return new Set(SECTION_IDS.filter((id) => !settings.hiddenSections.includes(id)));
}

export function toggleSection(settings: Settings, section: SectionId, visible: boolean): Settings {
  const hidden = new Set(settings.hiddenSections);
  if (visible) {
    hidden.delete(section);
  } else {
    hidden.add(section);
  }
  // 並び順は SECTIONS の順にそろえる
  return { ...settings, hiddenSections: SECTION_IDS.filter((id) => hidden.has(id)) };
}
