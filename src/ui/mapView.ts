import {
  boundsOfGeometry,
  createMercatorProjection,
  geometryToPath,
  mergeBounds,
  padBounds,
  type Bounds,
  type Projection,
} from '../lib/geo.ts';
import type { AreaFeature } from '../lib/types.ts';
import { containsBox, fitViewBox, panViewBox, wheelZoomFactor, zoomViewBox, type ViewBox } from '../lib/viewport.ts';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** 地図枠の縦横比(幅/高さ)。CSS の .map-frame と合わせる */
export const MAP_ASPECT = 5 / 4;
const PROJECTION_WIDTH = 1000;
const DRAG_THRESHOLD_PX = 4;
/** +/− ボタン1回あたりの拡大率 */
export const ZOOM_STEP = 1.3;
const MAX_ZOOM = 40;

export interface MapCallbacks {
  readonly onHover: (code: string | null, position: { x: number; y: number } | null) => void;
  readonly onSelect: (code: string) => void;
}

export interface RenderOptions {
  /** 最初に表示する範囲。省略時は全体 */
  readonly initialBounds?: Bounds | null;
  /** 投影の範囲。省略時は全地物の範囲 */
  readonly projectionBounds?: Bounds;
  readonly label: string;
}

export interface MapView {
  render(features: readonly AreaFeature[], options: RenderOptions): void;
  setSelected(code: string | null): void;
  setFillColor(code: string, color: string): void;
  /** 地物が画面に入っていなければ、その地物が見えるように移動する */
  reveal(code: string): void;
  zoomBy(factor: number): void;
  resetView(): void;
}

export function createMapView(container: HTMLElement, callbacks: MapCallbacks): MapView {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.classList.add('area-map');
  svg.setAttribute('role', 'group');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const group = document.createElementNS(SVG_NS, 'g');
  svg.append(group);
  container.append(svg);

  let paths = new Map<string, SVGPathElement>();
  let projection: Projection | null = null;
  let homeView: ViewBox = { x: 0, y: 0, width: PROJECTION_WIDTH, height: PROJECTION_WIDTH / MAP_ASPECT };
  let view: ViewBox = homeView;
  let selectedCode: string | null = null;

  const applyView = (next: ViewBox): void => {
    view = next;
    svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.width} ${view.height}`);
  };

  const projectedBox = (bounds: Bounds): ViewBox => {
    if (!projection) return homeView;
    const [x0, y0] = projection.project([bounds.minLon, bounds.maxLat]);
    const [x1, y1] = projection.project([bounds.maxLon, bounds.minLat]);
    return { x: x0, y: y0, width: Math.max(x1 - x0, 1), height: Math.max(y1 - y0, 1) };
  };

  const zoomLimits = (): { minWidth: number; maxWidth: number } => ({
    minWidth: homeView.width / MAX_ZOOM,
    maxWidth: homeView.width * 2,
  });

  /** 画面上の座標を viewBox 座標に変換する */
  const toViewPoint = (clientX: number, clientY: number): { x: number; y: number } => {
    const rect = svg.getBoundingClientRect();
    // preserveAspectRatio="meet" の余白を考慮して、実際に描かれている倍率で換算する
    const scale = Math.min(rect.width / view.width, rect.height / view.height);
    const offsetX = (rect.width - view.width * scale) / 2;
    const offsetY = (rect.height - view.height * scale) / 2;
    return {
      x: view.x + (clientX - rect.left - offsetX) / scale,
      y: view.y + (clientY - rect.top - offsetY) / scale,
    };
  };

  // ドラッグで移動。少しでも動かしたらクリック(選択)として扱わない
  let drag: { pointerId: number; startX: number; startY: number; lastX: number; lastY: number; moved: boolean } | null = null;
  let suppressClick = false;

  svg.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false };
  });
  svg.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < DRAG_THRESHOLD_PX) return;
    if (!drag.moved) {
      drag.moved = true;
      svg.setPointerCapture(event.pointerId);
      svg.classList.add('is-panning');
      callbacks.onHover(null, null);
    }
    const from = toViewPoint(drag.lastX, drag.lastY);
    const to = toViewPoint(event.clientX, event.clientY);
    applyView(panViewBox(view, from.x - to.x, from.y - to.y));
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
  });
  const endDrag = (event: PointerEvent): void => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    suppressClick = drag.moved;
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    svg.classList.remove('is-panning');
    drag = null;
  };
  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  svg.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const factor = wheelZoomFactor(event.deltaY, event.deltaMode);
      applyView(zoomViewBox(view, factor, toViewPoint(event.clientX, event.clientY), zoomLimits()));
    },
    { passive: false },
  );

  const handlePathEvents = (path: SVGPathElement, code: string): void => {
    path.addEventListener('pointerenter', (event) => {
      if (drag?.moved) return;
      path.classList.add('is-hovered');
      callbacks.onHover(code, { x: event.clientX, y: event.clientY });
    });
    path.addEventListener('pointermove', (event) => {
      if (drag?.moved) return;
      callbacks.onHover(code, { x: event.clientX, y: event.clientY });
    });
    path.addEventListener('pointerleave', () => {
      path.classList.remove('is-hovered');
      callbacks.onHover(null, null);
    });
    path.addEventListener('focus', () => {
      const rect = path.getBoundingClientRect();
      callbacks.onHover(code, { x: rect.left + rect.width / 2, y: rect.top });
    });
    path.addEventListener('blur', () => callbacks.onHover(null, null));
    path.addEventListener('click', () => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      callbacks.onSelect(code);
    });
    path.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        callbacks.onSelect(code);
      }
    });
  };

  const fitBounds = (bounds: Bounds): ViewBox => fitViewBox(projectedBox(padBounds(bounds, 0.04)), MAP_ASPECT);

  return {
    render(features, options) {
      const allBounds = options.projectionBounds ?? mergeBounds(features.map((f) => boundsOfGeometry(f.geometry)));
      if (!allBounds) throw new Error('No geometry to render');
      projection = createMercatorProjection(allBounds, PROJECTION_WIDTH);
      svg.setAttribute('aria-label', options.label);
      paths = new Map();
      selectedCode = null;
      const fragment = document.createDocumentFragment();
      for (const feature of features) {
        const { code, name } = feature.properties;
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', geometryToPath(feature.geometry, projection));
        path.setAttribute('fill-rule', 'evenodd');
        path.setAttribute('tabindex', '0');
        path.setAttribute('role', 'button');
        path.setAttribute('aria-label', name);
        path.setAttribute('aria-pressed', 'false');
        path.dataset['code'] = code;
        path.classList.add('area');
        handlePathEvents(path, code);
        paths.set(code, path);
        fragment.append(path);
      }
      group.replaceChildren(fragment);
      homeView = fitBounds(options.initialBounds ?? allBounds);
      applyView(homeView);
    },
    setSelected(code) {
      if (selectedCode !== null) {
        const previous = paths.get(selectedCode);
        previous?.classList.remove('is-selected');
        previous?.setAttribute('aria-pressed', 'false');
      }
      selectedCode = code;
      if (code === null) return;
      const path = paths.get(code);
      if (!path) return;
      path.classList.add('is-selected');
      path.setAttribute('aria-pressed', 'true');
      // 選択枠が隣の地域の下に隠れないよう最前面へ。移動でフォーカスが外れるので戻す
      const hadFocus = document.activeElement === path;
      group.append(path);
      if (hadFocus) path.focus();
    },
    setFillColor(code, color) {
      // 属性で塗るので、ホバー時の CSS の fill が優先される
      paths.get(code)?.setAttribute('fill', color);
    },
    reveal(code) {
      const path = paths.get(code);
      if (!path) return;
      const box = path.getBBox();
      if (containsBox(view, box)) return;
      const target = fitViewBox(
        { x: box.x - box.width, y: box.y - box.height, width: box.width * 3, height: box.height * 3 },
        MAP_ASPECT,
      );
      const limits = zoomLimits();
      const width = Math.min(Math.max(target.width, limits.minWidth), limits.maxWidth);
      const height = width / MAP_ASPECT;
      applyView({ x: box.x + box.width / 2 - width / 2, y: box.y + box.height / 2 - height / 2, width, height });
    },
    zoomBy(factor) {
      applyView(zoomViewBox(view, factor, { x: view.x + view.width / 2, y: view.y + view.height / 2 }, zoomLimits()));
    },
    resetView() {
      applyView(homeView);
    },
  };
}
