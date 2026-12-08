/** SVG の viewBox を使った拡大・移動の計算 */

export interface ViewBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 箱 box を、縦横比 aspect(幅/高さ)の viewBox に中心をそろえて収める */
export function fitViewBox(box: ViewBox, aspect: number): ViewBox {
  if (!(aspect > 0)) throw new RangeError('aspect must be positive');
  const width = Math.max(box.width, box.height * aspect);
  const height = width / aspect;
  return {
    x: box.x + box.width / 2 - width / 2,
    y: box.y + box.height / 2 - height / 2,
    width,
    height,
  };
}

/**
 * 点 focus(viewBox 座標)を固定したまま factor 倍に拡大する(factor < 1 で縮小)。
 * 幅は [minWidth, maxWidth] に収める。
 */
export function zoomViewBox(
  view: ViewBox,
  factor: number,
  focus: { readonly x: number; readonly y: number },
  limits: { readonly minWidth: number; readonly maxWidth: number },
): ViewBox {
  if (!(factor > 0)) throw new RangeError('factor must be positive');
  const width = Math.min(Math.max(view.width / factor, limits.minWidth), limits.maxWidth);
  const scale = width / view.width;
  return {
    x: focus.x - (focus.x - view.x) * scale,
    y: focus.y - (focus.y - view.y) * scale,
    width,
    height: view.height * scale,
  };
}

export function panViewBox(view: ViewBox, dx: number, dy: number): ViewBox {
  return { ...view, x: view.x + dx, y: view.y + dy };
}

/** viewBox の中に箱 box が完全に入っているか */
export function containsBox(view: ViewBox, box: ViewBox): boolean {
  return (
    box.x >= view.x &&
    box.y >= view.y &&
    box.x + box.width <= view.x + view.width &&
    box.y + box.height <= view.y + view.height
  );
}

/** ホイール1回分の移動量を拡大率に変換する感度(ピクセルあたり) */
const WHEEL_SENSITIVITY = 0.0012;
/** 1イベントで変わる拡大率の上限(マウスホイールの1刻みが大きすぎないように) */
const MAX_WHEEL_FACTOR = 1.15;
const LINE_HEIGHT_PX = 16;
const PAGE_HEIGHT_PX = 400;

/**
 * WheelEvent の deltaY を拡大率に変換する(上へ回すと拡大)。
 * トラックパッドは小さな値が連続し、マウスは大きな値が1回来るため、
 * 量に比例させたうえで1回あたりの変化に上限を付ける。
 */
export function wheelZoomFactor(deltaY: number, deltaMode: number): number {
  const pixels = deltaMode === 1 ? deltaY * LINE_HEIGHT_PX : deltaMode === 2 ? deltaY * PAGE_HEIGHT_PX : deltaY;
  const factor = Math.exp(-pixels * WHEEL_SENSITIVITY);
  return Math.min(Math.max(factor, 1 / MAX_WHEEL_FACTOR), MAX_WHEEL_FACTOR);
}
