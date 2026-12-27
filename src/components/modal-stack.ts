// Native document viewers and custom sheets may nest or unmount together.
// Only the top layer handles focus and the last close unlocks the page.
type Layer = { element: HTMLElement; opener: HTMLElement | null };
const layers: Layer[] = [];
let savedOverflow = "";

export function enterModal(element: HTMLElement, opener?: HTMLElement | null) {
  const focused = document.activeElement;
  const layer = { element, opener: opener ?? (focused instanceof HTMLElement ? focused : null) };
  if (!layers.length) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  // React runs newly mounted child layout effects before the parent's.
  const child = layers.findIndex(entry => element.contains(entry.element));
  if (child < 0) layers.push(layer);
  else layers.splice(child, 0, layer);

  const isTop = () => layers.at(-1) === layer;
  function leave() {
    const index = layers.indexOf(layer);
    if (index < 0) return;
    const top = isTop();
    layers.splice(index, 1);
    if (!layers.length) document.body.style.overflow = savedOverflow;
    if (!top) return;
    const parent = layers.at(-1)?.element;
    const target = layer.opener;
    if (target?.isConnected && (!parent || parent.contains(target))) {
      target.focus({ preventScroll: true });
    } else if (parent?.isConnected) {
      parent.focus({ preventScroll: true });
    }
  }
  return { isTop, leave };
}
