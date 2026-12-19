// Included only with --web-canvas. Zan.Gui owns layout and rendering.
// Canvas is a presentation surface, never the source of input or DOM state.
function webCanvas(el, slot, app, scope) {
  const view = el.ownerDocument.defaultView;
  let context, image, pending = false, previous, active = !view.IntersectionObserver;
  function schedule() {
    if (!pending && active) {
      pending = true;
      view.requestAnimationFrame(present);
    }
  }
  function present(time) {
    pending = false;
    if (!active || !el.isConnected || el.ownerDocument.hidden || !el.clientWidth || !el.clientHeight) {
      previous = undefined;
      return;
    }
    try {
      if (!context) context = el.getContext('2d');
      if (!context) throw new Error('Canvas 2D unavailable');
      const scale = Math.min(400, Math.max(1, Math.round((view.devicePixelRatio || 1) * 100)));
      const elapsed = previous === undefined ? 0 : Math.min(100, Math.max(0, Math.round(time - previous)));
      const cssWidth = el.clientWidth, cssHeight = el.clientHeight;
      const ptr = app.zan_present(slot, cssWidth, cssHeight, scale, elapsed);
      if (!ptr) throw new Error('Invalid or oversized Zan.Gui surface');
      const memory = app.memory.buffer;
      const [pixels, width, height, stride, more] = new Uint32Array(memory, ptr, 5);
      if (!pixels || !width || !height || stride < width || width * height > 4194304) {
        throw new Error('Invalid Zan.Gui frame');
      }
      // Pixel storage is ARGB (little-endian BGRA), with stride in pixels.
      // Copy synchronously before another call can invalidate the WASM view.
      const source = new Uint32Array(memory, pixels, stride * height);
      if (!image || image.width !== width || image.height !== height) {
        image = context.createImageData(width, height);
        el.width = width;
        el.height = height;
        // Without CSS, changing the bitmap changes the layout and can
        // trigger an unbounded resize loop on high-density displays.
        if (el.clientWidth !== cssWidth) el.style.width = cssWidth + 'px';
        if (el.clientHeight !== cssHeight) el.style.height = cssHeight + 'px';
      }
      const dst = image.data;
      for (let y = 0, p = 0; y < height; y++) {
        for (let x = 0, i = y * stride; x < width; x++, i++) {
          const color = source[i];
          dst[p++] = (color >>> 16) & 255;
          dst[p++] = (color >>> 8) & 255;
          dst[p++] = color & 255;
          dst[p++] = color >>> 24;
        }
      }
      context.putImageData(image, 0, 0);
      el.dataset.zanCanvas = 'ready';
      previous = more ? time : undefined;
      if (more) schedule();
    } catch (error) {
      el.dataset.zanCanvas = 'error';
      previous = undefined;
      console.warn('Zan Web canvas unavailable', error);
    }
  }
  const resize = view.ResizeObserver && new view.ResizeObserver(schedule);
  resize?.observe(el);
  let visibility;
  if (view.IntersectionObserver) {
    visibility = new view.IntersectionObserver(([entry]) => {
      active = entry.isIntersecting;
      if (active) schedule();
      else previous = undefined;
    });
    visibility.observe(el);
  }
  view.addEventListener('resize', schedule);
  el.ownerDocument.addEventListener('visibilitychange', schedule);
  el.addEventListener('contextrestored', schedule);
  scope?.cleanup.push(() => {
    active = false;
    resize?.disconnect();
    visibility?.disconnect();
    view.removeEventListener('resize', schedule);
    el.ownerDocument.removeEventListener('visibilitychange', schedule);
    el.removeEventListener('contextrestored', schedule);
  });
  return schedule;
}
