import '@testing-library/jest-dom/vitest';

// Browser stubs for jsdom; skipped for tests that opt into the node environment.
if (typeof window !== 'undefined') {
  // jsdom lacks these; Radix and cmdk call them.
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver;
  Element.prototype.scrollIntoView ??= function scrollIntoView() {};
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.releasePointerCapture ??= () => {};
  window.matchMedia ??= (query: string) =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }) as MediaQueryList;

  // jsdom does no layout. ProseMirror and the floating toolbar ask for rectangles, so answer with
  // empty ones, as a browser would for an element that is not displayed.
  const noRect = { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
  const noRects = Object.assign([] as unknown as DOMRectList, { item: () => null });
  Range.prototype.getBoundingClientRect ??= () => noRect;
  Range.prototype.getClientRects ??= () => noRects;
  Element.prototype.getClientRects ??= () => noRects;

  // jsdom's File and Blob can't be read as text or bytes yet; every browser's can.
  const read = (blob: Blob, how: 'readAsText' | 'readAsArrayBuffer') =>
    new Promise<never>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as never);
      reader.onerror = () => reject(reader.error);
      reader[how](blob);
    });
  Blob.prototype.text ??= function text(this: Blob) {
    return read(this, 'readAsText');
  };
  Blob.prototype.arrayBuffer ??= function arrayBuffer(this: Blob) {
    return read(this, 'readAsArrayBuffer');
  };

  // jsdom has no canvas. axe probes it for icon-font detection; returning null
  // is what a browser without canvas support does, and avoids a noisy warning.
  HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;
}
