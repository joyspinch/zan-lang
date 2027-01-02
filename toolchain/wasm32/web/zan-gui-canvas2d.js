// zan-gui-canvas2d.js — Universal Canvas 2D renderer for Zan HostVectorBackend draw batches.
//
// Works with ZERO DOM dependency across:
//   - WeChat Mini-Program (<canvas type="2d">) & WeChat Mini-Game (wx.createCanvas())
//   - Douyin Mini-Program (<canvas type="2d">) & Douyin Mini-Game (tt.createCanvas())
//   - Web Browsers (<canvas>)
//
// Uses OS native system fonts via ctx.fillText (0 font downloads) and includes a self-contained
// SVG path -> Canvas2D bytecode cache (M/L/H/V/C/S/Q/T/A/Z) so Path2D is never required.

const SYS_FONT = 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
const RGBA_CACHE_MAX = 512;
const PATH_CACHE_MAX = 512;
const ELLIPSIS_CACHE_MAX = 2048;

const rgbaCache = new Map();
const pathCache = new Map();
const ellipsisCache = new Map();
let sharedOffscreen = null;

function getSharedOffscreen() {
  if (sharedOffscreen) return sharedOffscreen;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    const cv = document.createElement('canvas');
    if (cv && typeof cv.getContext === 'function') sharedOffscreen = cv;
  }
  return sharedOffscreen;
}

function decodeUtf8(bytes, start, len) {
  if (len <= 0) return '';
  if (typeof TextDecoder !== 'undefined') {
    if (!decodeUtf8._dec) decodeUtf8._dec = new TextDecoder();
    return decodeUtf8._dec.decode(bytes.subarray(start, start + len));
  }
  let out = '';
  const end = start + len;
  for (let i = start; i < end;) {
    const b0 = bytes[i++];
    if (b0 < 0x80) { out += String.fromCharCode(b0); continue; }
    if ((b0 & 0xe0) === 0xc0 && i < end) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
      const cp = (((b0 & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f)) - 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function rgba(c) {
  let hit = rgbaCache.get(c);
  if (hit !== undefined) return hit;
  if (rgbaCache.size >= RGBA_CACHE_MAX) rgbaCache.clear();
  const a = (c >>> 24) & 255;
  const r = (c >>> 16) & 255;
  const g = (c >>> 8) & 255;
  const b = c & 255;
  hit = a === 255 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;
  rgbaCache.set(c, hit);
  return hit;
}

function traceRoundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(Math.max(0, r), Math.min(w, h) * 0.5);
  ctx.beginPath();
  if (rad <= 0.01) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

// Convert SVG endpoint arc (x1,y1 -> x2,y2) into normalized 24x24 cubic bezier segments [x1,y1,x2,y2,x,y...].
function compileSvgArcOps(ops, x1, y1, rx, ry, phiDeg, largeArc, sweep, x2, y2) {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (rx < 1e-6 || ry < 1e-6 || (Math.abs(x1 - x2) < 1e-6 && Math.abs(y1 - y2) < 1e-6)) {
    ops.push(2, x2, y2);
    return;
  }
  const phi = phiDeg * Math.PI / 180;
  const cosP = Math.cos(phi), sinP = Math.sin(phi);
  const dx = (x1 - x2) * 0.5, dy = (y1 - y2) * 0.5;
  const x1p = cosP * dx + sinP * dy;
  const y1p = -sinP * dx + cosP * dy;
  let rx2 = rx * rx, ry2 = ry * ry;
  const x1p2 = x1p * x1p, y1p2 = y1p * y1p;
  const lam = x1p2 / rx2 + y1p2 / ry2;
  if (lam > 1) {
    const s = Math.sqrt(lam);
    rx *= s; ry *= s; rx2 = rx * rx; ry2 = ry * ry;
  }
  const num = Math.max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2);
  const den = rx2 * y1p2 + ry2 * x1p2;
  const coef = (largeArc === sweep ? -1 : 1) * (den > 1e-12 ? Math.sqrt(num / den) : 0);
  const cxp = coef * (rx * y1p / ry);
  const cyp = coef * (-ry * x1p / rx);
  const cx = cosP * cxp - sinP * cyp + (x1 + x2) * 0.5;
  const cy = sinP * cxp + cosP * cyp + (y1 + y2) * 0.5;
  const vecAngle = (ux, uy, vx, vy) => {
    const dot = ux * vx + uy * vy;
    const mag = Math.sqrt((ux * ux + uy * uy) * (vx * vx + vy * vy));
    const a = Math.acos(Math.max(-1, Math.min(1, mag > 1e-12 ? dot / mag : 1)));
    return (ux * vy - uy * vx) < 0 ? -a : a;
  };
  const ux = (x1p - cxp) / rx, uy = (y1p - cyp) / ry;
  const vx = (-x1p - cxp) / rx, vy = (-y1p - cyp) / ry;
  const theta1 = vecAngle(1, 0, ux, uy);
  let dTheta = vecAngle(ux, uy, vx, vy);
  if (!sweep && dTheta > 0) dTheta -= Math.PI * 2;
  if (sweep && dTheta < 0) dTheta += Math.PI * 2;
  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI * 0.5)));
  const step = dTheta / segs;
  const alpha = (4 / 3) * Math.tan(step * 0.25);
  let t1 = theta1;
  for (let i = 0; i < segs; i++) {
    const t2 = t1 + step;
    const c1 = Math.cos(t1), s1 = Math.sin(t1);
    const c2 = Math.cos(t2), s2 = Math.sin(t2);
    const p1x = c1 - alpha * s1, p1y = s1 + alpha * c1;
    const p2x = c2 + alpha * s2, p2y = s2 - alpha * c2;
    const mapX = (px, py) => cx + cosP * rx * px - sinP * ry * py;
    const mapY = (px, py) => cy + sinP * rx * px + cosP * ry * py;
    ops.push(3, mapX(p1x, p1y), mapY(p1x, p1y), mapX(p2x, p2y), mapY(p2x, p2y), mapX(c2, s2), mapY(c2, s2));
    t1 = t2;
  }
}

// Compile SVG 24x24 path string once into a flat Float64Array bytecode:
//   1 x y             -> moveTo
//   2 x y             -> lineTo
//   3 x1 y1 x2 y2 x y -> bezierCurveTo
//   4 x1 y1 x y       -> quadraticCurveTo
//   5                 -> closePath
function compileSvgPath24(d) {
  let cached = pathCache.get(d);
  if (cached !== undefined) return cached;
  if (pathCache.size >= PATH_CACHE_MAX) pathCache.clear();
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
  if (!tokens) {
    cached = new Float64Array(0);
    pathCache.set(d, cached);
    return cached;
  }
  const ops = [];
  let i = 0, cmd = '', prevCmd = '';
  let cx = 0, cy = 0, sx0 = 0, sy0 = 0, lcx = 0, lcy = 0;
  const isLetter = (s) => { const c = s.charCodeAt(0); return (c >= 65 && c <= 90) || (c >= 97 && c <= 122); };
  const num = () => Number(tokens[i++]);
  const hasNum = () => i < tokens.length && !isLetter(tokens[i]);
  while (i < tokens.length) {
    if (isLetter(tokens[i])) {
      cmd = tokens[i++];
      if (cmd === 'Z' || cmd === 'z') {
        ops.push(5);
        cx = sx0; cy = sy0; prevCmd = cmd;
        continue;
      }
    }
    if (!hasNum()) break;
    if (cmd === 'M' || cmd === 'm') {
      const x = num() + (cmd === 'm' ? cx : 0);
      const y = num() + (cmd === 'm' ? cy : 0);
      ops.push(1, x, y);
      cx = sx0 = x; cy = sy0 = y;
      cmd = cmd === 'm' ? 'l' : 'L';
      prevCmd = 'M';
    } else if (cmd === 'L' || cmd === 'l') {
      const x = num() + (cmd === 'l' ? cx : 0);
      const y = num() + (cmd === 'l' ? cy : 0);
      ops.push(2, x, y);
      cx = x; cy = y; prevCmd = cmd;
    } else if (cmd === 'H' || cmd === 'h') {
      const x = num() + (cmd === 'h' ? cx : 0);
      ops.push(2, x, cy);
      cx = x; prevCmd = cmd;
    } else if (cmd === 'V' || cmd === 'v') {
      const y = num() + (cmd === 'v' ? cy : 0);
      ops.push(2, cx, y);
      cy = y; prevCmd = cmd;
    } else if (cmd === 'C' || cmd === 'c') {
      const rel = cmd === 'c';
      const x1 = num() + (rel ? cx : 0), y1 = num() + (rel ? cy : 0);
      const x2 = num() + (rel ? cx : 0), y2 = num() + (rel ? cy : 0);
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      ops.push(3, x1, y1, x2, y2, x, y);
      lcx = x2; lcy = y2; cx = x; cy = y; prevCmd = cmd;
    } else if (cmd === 'S' || cmd === 's') {
      const rel = cmd === 's';
      const hasPrev = prevCmd === 'C' || prevCmd === 'c' || prevCmd === 'S' || prevCmd === 's';
      const x1 = hasPrev ? 2 * cx - lcx : cx, y1 = hasPrev ? 2 * cy - lcy : cy;
      const x2 = num() + (rel ? cx : 0), y2 = num() + (rel ? cy : 0);
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      ops.push(3, x1, y1, x2, y2, x, y);
      lcx = x2; lcy = y2; cx = x; cy = y; prevCmd = cmd;
    } else if (cmd === 'Q' || cmd === 'q') {
      const rel = cmd === 'q';
      const x1 = num() + (rel ? cx : 0), y1 = num() + (rel ? cy : 0);
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      ops.push(4, x1, y1, x, y);
      lcx = x1; lcy = y1; cx = x; cy = y; prevCmd = cmd;
    } else if (cmd === 'T' || cmd === 't') {
      const rel = cmd === 't';
      const hasPrev = prevCmd === 'Q' || prevCmd === 'q' || prevCmd === 'T' || prevCmd === 't';
      const x1 = hasPrev ? 2 * cx - lcx : cx, y1 = hasPrev ? 2 * cy - lcy : cy;
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      ops.push(4, x1, y1, x, y);
      lcx = x1; lcy = y1; cx = x; cy = y; prevCmd = cmd;
    } else if (cmd === 'A' || cmd === 'a') {
      const rel = cmd === 'a';
      const rx = num(), ry = num(), rot = num(), la = num(), sw = num();
      const x = num() + (rel ? cx : 0), y = num() + (rel ? cy : 0);
      compileSvgArcOps(ops, cx, cy, rx, ry, rot, la ? 1 : 0, sw ? 1 : 0, x, y);
      cx = x; cy = y; prevCmd = cmd;
    } else {
      i++;
    }
  }
  cached = new Float64Array(ops);
  pathCache.set(d, cached);
  return cached;
}

function traceSvgPath24(ctx, d, ox, oy, w, h) {
  const ops = compileSvgPath24(d);
  const len = ops.length;
  if (len === 0) return;
  const sx = w / 24, sy = h / 24;
  ctx.beginPath();
  for (let i = 0; i < len;) {
    const op = ops[i++];
    if (op === 1) {
      ctx.moveTo(ox + ops[i++] * sx, oy + ops[i++] * sy);
    } else if (op === 2) {
      ctx.lineTo(ox + ops[i++] * sx, oy + ops[i++] * sy);
    } else if (op === 3) {
      ctx.bezierCurveTo(
        ox + ops[i++] * sx, oy + ops[i++] * sy,
        ox + ops[i++] * sx, oy + ops[i++] * sy,
        ox + ops[i++] * sx, oy + ops[i++] * sy
      );
    } else if (op === 4) {
      ctx.quadraticCurveTo(
        ox + ops[i++] * sx, oy + ops[i++] * sy,
        ox + ops[i++] * sx, oy + ops[i++] * sy
      );
    } else if (op === 5) {
      ctx.closePath();
    } else {
      break;
    }
  }
}

function resolveEllipsizedText(ctx, fontKey, text, maxW) {
  if (maxW <= 0) return text;
  const key = fontKey + '\0' + maxW + '\0' + text;
  let shown = ellipsisCache.get(key);
  if (shown !== undefined) return shown;
  if (ellipsisCache.size >= ELLIPSIS_CACHE_MAX) ellipsisCache.clear();
  shown = text;
  if (ctx.measureText(shown).width > maxW) {
    let lo = 0, hi = shown.length;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (ctx.measureText(shown.slice(0, mid) + '…').width <= maxW) lo = mid;
      else hi = mid - 1;
    }
    shown = lo > 0 ? shown.slice(0, lo) + '…' : '';
  }
  ellipsisCache.set(key, shown);
  return shown;
}

export function renderDrawBatchToCanvas2D(ctx, buf, widthPx, heightPx, opts = {}) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fontFamily = opts.fontFamily || SYS_FONT;
  let pos = 0;
  const end = bytes.byteLength;
  const i32 = () => { const v = dv.getInt32(pos, true); pos += 4; return v; };
  const readStr = () => {
    const len = i32();
    if (len <= 0 || pos + len > end) return '';
    const s = decodeUtf8(bytes, pos, len);
    pos += len;
    return s;
  };

  let clipDepth = 0;
  let curFont = '';
  let curFill = null;
  let curStroke = null;
  let curLineW = -1;
  let curAlign = '';
  const stateStack = [];
  const invalidateState = () => {
    curFont = '';
    curFill = null;
    curStroke = null;
    curLineW = -1;
    curAlign = '';
  };
  const pushState = () => {
    stateStack.push(curFont, curFill, curStroke, curLineW, curAlign);
  };
  const popState = () => {
    if (stateStack.length >= 5) {
      curAlign = stateStack.pop();
      curLineW = stateStack.pop();
      curStroke = stateStack.pop();
      curFill = stateStack.pop();
      curFont = stateStack.pop();
    } else {
      invalidateState();
    }
  };
  const setFill = (s) => { if (curFill !== s) { ctx.fillStyle = s; curFill = s; } };
  const setStroke = (s, lw) => {
    if (curStroke !== s) { ctx.strokeStyle = s; curStroke = s; }
    if (curLineW !== lw) { ctx.lineWidth = lw; curLineW = lw; }
  };

  let lineBatch = null;
  const flushLines = () => {
    if (!lineBatch) return;
    const b = lineBatch;
    lineBatch = null;
    ctx.beginPath();
    let prevX = NaN, prevY = NaN;
    const segs = b.segs;
    for (let i = 0; i < segs.length; i += 4) {
      const x0 = segs[i], y0 = segs[i + 1], x1 = segs[i + 2], y1 = segs[i + 3];
      if (x0 === prevX && y0 === prevY) ctx.lineTo(x1, y1);
      else { ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); }
      prevX = x1; prevY = y1;
    }
    setStroke(rgba(b.argb), Math.max(1, b.thick));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textBaseline = 'middle';

  while (pos < end) {
    const cmd = bytes[pos++];
    if (cmd !== 17 && lineBatch) flushLines();

    if (cmd === 1) { // Clear
      const col = i32();
      if (clipDepth > 0) {
        while (clipDepth > 0) { ctx.restore(); popState(); clipDepth--; }
      }
      setFill(rgba(col));
      ctx.fillRect(0, 0, widthPx, heightPx);
    } else if (cmd === 2) { // SetClip
      const x = i32(), y = i32(), w = i32(), h = i32();
      ctx.save();
      pushState();
      ctx.beginPath();
      ctx.rect(x, y, Math.max(0, w), Math.max(0, h));
      ctx.clip();
      clipDepth++;
    } else if (cmd === 3) { // ResetClip
      if (clipDepth > 0) {
        ctx.restore();
        popState();
        clipDepth--;
      }
    } else if (cmd === 4) { // FillRect
      const x = i32(), y = i32(), w = i32(), h = i32(), argb = i32();
      if (w <= 0 || h <= 0) continue;
      setFill(rgba(argb));
      ctx.fillRect(x, y, w, h);
    } else if (cmd === 5) { // FillRoundRect
      const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), argb = i32();
      if (w <= 0 || h <= 0) continue;
      traceRoundRect(ctx, x, y, w, h, r);
      setFill(rgba(argb));
      ctx.fill();
    } else if (cmd === 6) { // FillLinearGradient
      const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), ca = i32(), cb = i32(), horiz = i32();
      if (w <= 0 || h <= 0) continue;
      const g = horiz ? ctx.createLinearGradient(x, y, x + w, y) : ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, rgba(ca));
      g.addColorStop(1, rgba(cb));
      traceRoundRect(ctx, x, y, w, h, r);
      setFill(g);
      ctx.fill();
    } else if (cmd === 7) { // DrawDropShadow
      const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), blur = i32(), oy = i32(), argb = i32();
      if (w <= 0 || h <= 0) continue;
      const col = rgba(argb);
      ctx.save();
      ctx.shadowColor = col;
      ctx.shadowBlur = Math.max(0, blur);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = oy;
      traceRoundRect(ctx, x, y, w, h, r);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.restore();
      invalidateState();
    } else if (cmd === 8) { // DrawRoundRectBorder
      const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), argb = i32();
      if (w <= 0 || h <= 0) continue;
      traceRoundRect(ctx, x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1), Math.max(0, r - 0.5));
      setStroke(rgba(argb), 1);
      ctx.stroke();
    } else if (cmd === 9) { // DrawFlowBorder
      const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), ca = i32(), cb = i32(), phaseMilli = i32();
      if (w <= 0 || h <= 0) continue;
      const rad = phaseMilli / 1000;
      const cx = x + w * 0.5, cy = y + h * 0.5;
      const dx = Math.cos(rad) * w * 0.5, dy = Math.sin(rad) * h * 0.5;
      const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
      g.addColorStop(0, rgba(ca));
      g.addColorStop(1, rgba(cb));
      traceRoundRect(ctx, x + 1, y + 1, Math.max(0, w - 2), Math.max(0, h - 2), Math.max(0, r - 1));
      setStroke(g, 2);
      ctx.stroke();
    } else if (cmd === 10) { // BlurRoundRect (no-op fallback on Canvas 2D)
      i32(); i32(); i32(); i32(); i32(); i32();
    } else if (cmd === 11) { // DrawSpotlight
      const x = i32(), y = i32(), w = i32(), h = i32(), r = i32(), mx = i32(), my = i32(), sr = i32(), argb = i32();
      if (w <= 0 || h <= 0 || sr <= 0) continue;
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, sr);
      g.addColorStop(0, rgba(argb));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      traceRoundRect(ctx, x, y, w, h, r);
      setFill(g);
      ctx.fill();
    } else if (cmd === 12) { // DrawRadialOrb
      const cx = i32(), cy = i32(), r = i32(), argb = i32(), maxA = i32();
      if (r <= 0) continue;
      const cr = (argb >>> 16) & 255, cg = (argb >>> 8) & 255, cb = argb & 255;
      const alpha = (Math.max(0, Math.min(255, maxA)) / 255).toFixed(3);
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      g.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha})`);
      g.addColorStop(0.7, `rgba(${cr},${cg},${cb},0)`);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      setFill(g);
      ctx.fill();
    } else if (cmd === 13) { // FillCircle
      const cx = i32(), cy = i32(), r = i32(), argb = i32();
      if (r <= 0) continue;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      setFill(rgba(argb));
      ctx.fill();
    } else if (cmd === 14) { // DrawSpinner
      const cx = i32(), cy = i32(), r = i32(), thick = i32(), argb = i32(), phaseMilli = i32();
      if (r <= 0) continue;
      const a0 = phaseMilli / 1000;
      const sw = Math.max(1.5, thick);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, r - sw * 0.5), a0, a0 + Math.PI * 1.36);
      setStroke(rgba(argb), sw);
      ctx.lineCap = 'round';
      ctx.stroke();
    } else if (cmd === 15) { // DrawText
      const x = i32(), y = i32(), maxW = i32(), maxH = i32(), argb = i32(), fontSize = i32(), flags = i32();
      const text = readStr();
      if (!text || fontSize <= 0) continue;
      const bold = (flags & 1) !== 0;
      const centered = (flags & 2) !== 0;
      const fontSpec = `${bold ? 600 : 400} ${fontSize}px ${fontFamily}`;
      if (curFont !== fontSpec) {
        ctx.font = fontSpec;
        curFont = fontSpec;
      }
      const shown = resolveEllipsizedText(ctx, fontSpec, text, maxW);
      if (!shown) continue;
      setFill(rgba(argb));
      const ty = maxH > 0 ? (y + maxH * 0.5) : y;
      const wantAlign = (centered && maxW > 0) ? 'center' : 'left';
      if (curAlign !== wantAlign) {
        ctx.textAlign = wantAlign;
        curAlign = wantAlign;
      }
      ctx.fillText(shown, wantAlign === 'center' ? (x + maxW * 0.5) : x, ty);
    } else if (cmd === 16) { // DrawImage
      const x = i32(), y = i32(), w = i32(), h = i32(), iw = i32(), ih = i32();
      const byteLen = iw * ih * 4;
      if (iw > 0 && ih > 0 && pos + byteLen <= end && typeof ctx.createImageData === 'function') {
        const img = ctx.createImageData(iw, ih);
        img.data.set(bytes.subarray(pos, pos + byteLen));
        const needBlit = clipDepth > 0 || iw !== w || ih !== h;
        const hasOptOc = Object.prototype.hasOwnProperty.call(opts, 'offscreenCanvas');
        const oc = needBlit ? (hasOptOc ? opts.offscreenCanvas : getSharedOffscreen()) : null;
        if (oc && typeof oc.getContext === 'function' && typeof ctx.drawImage === 'function') {
          if (oc.width !== iw) oc.width = iw;
          if (oc.height !== ih) oc.height = ih;
          const octx = oc.getContext('2d');
          if (octx) { octx.putImageData(img, 0, 0); ctx.drawImage(oc, x, y, w, h); }
          else { ctx.putImageData(img, x, y); }
        } else {
          ctx.putImageData(img, x, y);
        }
      }
      pos += Math.max(0, byteLen);
    } else if (cmd === 17) { // DrawLine (batched smooth polyline)
      const x0 = i32(), y0 = i32(), x1 = i32(), y1 = i32(), thick = i32(), argb = i32();
      if (lineBatch && (lineBatch.thick !== thick || lineBatch.argb !== argb)) flushLines();
      if (!lineBatch) lineBatch = { thick, argb, segs: [x0, y0, x1, y1] };
      else lineBatch.segs.push(x0, y0, x1, y1);
    } else if (cmd === 18) { // DrawPath (24x24 SVG vector space)
      const x = i32(), y = i32(), w = i32(), h = i32(), argb = i32(), fill = i32(), sw = i32();
      const d = readStr();
      if (!d || w <= 0 || h <= 0) continue;
      traceSvgPath24(ctx, d, x, y, w, h);
      if (fill) {
        setFill(rgba(argb));
        ctx.fill();
      } else {
        setStroke(rgba(argb), Math.max(1, sw));
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
    } else {
      break;
    }
  }
  if (lineBatch) flushLines();
  while (clipDepth > 0) { ctx.restore(); clipDepth--; }
  ctx.restore();
}
