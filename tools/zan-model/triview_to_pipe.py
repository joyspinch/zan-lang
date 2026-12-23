#!/usr/bin/env python3
"""
Convert 3 orthogonal views (Front XY, Side ZY, Top XZ) into a 1:1 proportional
zan-model `.pipe` file, with closed-loop orthogonal IoU verification via `zan-model preview`.

Coordinate conventions (matching tools/zan-model/ModelTool.zan):
  - X: width  (Front horizontal, Top vertical)
  - Y: height (Front vertical,   Side vertical)
  - Z: depth  (Side horizontal,  Top horizontal)
"""

import argparse
import json
import math
import os
import subprocess
import sys
import tempfile
from typing import List, Optional, Tuple

import numpy as np
from PIL import Image


PREVIEW_BG = np.array([233, 238, 246], dtype=np.int16)


def load_mask_and_rgb(
    path: str, bg_tol: int = 18
) -> Tuple[np.ndarray, np.ndarray]:
    """Load an image, segment foreground mask (bool HxW), and crop tightly."""
    img = Image.open(path).convert("RGBA")
    arr = np.array(img)
    alpha = arr[:, :, 3]
    rgb = arr[:, :, :3]

    if np.any(alpha < 250):
        mask = alpha > 32
    else:
        corners = np.array(
            [rgb[0, 0], rgb[0, -1], rgb[-1, 0], rgb[-1, -1]], dtype=np.float32
        )
        bg = np.median(corners, axis=0)
        dist = np.linalg.norm(rgb.astype(np.float32) - bg[None, None, :], axis=2)
        mask = dist > bg_tol

    ys, xs = np.where(mask)
    if len(ys) == 0:
        raise ValueError(f"No foreground pixels detected in {path}")
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    return mask[y0:y1, x0:x1], rgb[y0:y1, x0:x1]


def extract_views_from_preview(
    preview_path: str, out_dir: str
) -> Tuple[str, str, str]:
    """Split a 1600x1024 zan-model preview PNG into front, side, top PNGs."""
    img = Image.open(preview_path).convert("RGB")
    w, h = img.size
    hw, hh = w // 2, h // 2
    front = img.crop((0, 0, hw, hh))
    side = img.crop((hw, 0, w, hh))
    top = img.crop((0, hh, hw, h))

    os.makedirs(out_dir, exist_ok=True)
    fp = os.path.join(out_dir, "front.png")
    sp = os.path.join(out_dir, "side.png")
    tp = os.path.join(out_dir, "top.png")
    front.save(fp)
    side.save(sp)
    top.save(tp)
    return fp, sp, tp


def infer_dimensions(
    f_shape: Tuple[int, int], s_shape: Tuple[int, int], t_shape: Tuple[int, int]
) -> Tuple[float, float, float]:
    """Infer consistent (X, Y, Z) proportions from the three tight bounding boxes."""
    fh, fw = f_shape
    sh, sw = s_shape
    th, tw = t_shape
    y_over_x = fh / max(1.0, fw)
    z_over_y = sw / max(1.0, sh)
    z_over_x_direct = tw / max(1.0, th)
    z_over_x = math.sqrt((y_over_x * z_over_y) * z_over_x_direct)

    x_dim = 1.0
    y_dim = y_over_x
    z_dim = z_over_x
    scale = 10.0 / max(x_dim, y_dim, z_dim)
    return (x_dim * scale, y_dim * scale, z_dim * scale)


def resize_mask_and_rgb(
    mask: np.ndarray, rgb: np.ndarray, target_h: int, target_w: int
) -> Tuple[np.ndarray, np.ndarray]:
    m_img = Image.fromarray((mask.astype(np.uint8) * 255), mode="L").resize(
        (target_w, target_h), Image.Resampling.BILINEAR
    )
    r_img = Image.fromarray(rgb, mode="RGB").resize(
        (target_w, target_h), Image.Resampling.BILINEAR
    )
    return (np.array(m_img) > 127), np.array(r_img)


def rdp_indices(curves: np.ndarray, max_points: int, eps: float) -> List[int]:
    """Select adaptive station indices along axis 0 using multi-channel RDP."""
    n = curves.shape[0]
    if n <= max_points:
        return list(range(n))

    keep = {0, n - 1}

    def recurse(i0: int, i1: int) -> None:
        if i1 - i0 <= 1:
            return
        p0 = curves[i0]
        p1 = curves[i1]
        v = p1 - p0
        v_len2 = float(np.dot(v, v))
        best_idx = -1
        best_dist = -1.0
        for i in range(i0 + 1, i1):
            w = curves[i] - p0
            if v_len2 > 1e-12:
                t = np.clip(float(np.dot(w, v)) / v_len2, 0.0, 1.0)
                proj = p0 + t * v
            else:
                proj = p0
            d = float(np.linalg.norm(curves[i] - proj))
            if d > best_dist:
                best_dist = d
                best_idx = i
        if best_dist > eps and best_idx != -1:
            keep.add(best_idx)
            recurse(i0, best_idx)
            recurse(best_idx, i1)

    recurse(0, n - 1)
    pts = sorted(keep)
    if len(pts) > max_points:
        sel = np.linspace(0, len(pts) - 1, max_points, dtype=int)
        pts = sorted({pts[i] for i in sel})
    return pts


def dominant_rgb(rgb: np.ndarray, mask: np.ndarray) -> Tuple[int, int, int]:
    """Use quantized color mode so secondary dark bands don't muddy the main body color."""
    pixels = rgb[mask]
    if len(pixels) == 0:
        return (200, 210, 220)
    quant = (pixels // 16) * 16 + 8
    packed = (
        (quant[:, 0].astype(np.int32) << 16)
        | (quant[:, 1].astype(np.int32) << 8)
        | quant[:, 2].astype(np.int32)
    )
    vals, counts = np.unique(packed, return_counts=True)
    best_bin = vals[int(np.argmax(counts))]
    in_bin = pixels[packed == best_bin]
    med = np.median(in_bin, axis=0)
    return (int(med[0]), int(med[1]), int(med[2]))


def split_step_segments(
    curves: np.ndarray, jump_thresh: float = 0.06, min_len: int = 4
) -> List[Tuple[int, int]]:
    """Split 1D parameter curves [N, C] at sharp step discontinuities so loft/hull stays crisp."""
    n = curves.shape[0]
    diffs = np.max(np.abs(np.diff(curves, axis=0)), axis=1)
    diffs2 = np.max(np.abs(curves[2:] - curves[:-2]), axis=1) if n > 2 else np.array([])
    cuts = [0]
    i = 1
    while i < n - 1:
        is_jump = diffs[i - 1] > jump_thresh or (
            i >= 2 and diffs2[i - 2] > jump_thresh * 1.35
        )
        if is_jump and (i - cuts[-1]) >= min_len and (n - i) >= min_len:
            cuts.append(i)
            i += min_len
        else:
            i += 1
    cuts.append(n)
    return [(cuts[k], cuts[k + 1]) for k in range(len(cuts) - 1)]


def span_at_cols(mask: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """For each column x in [0, W), return (valid, min_y_norm, max_y_norm) in [0, 1] bottom-up."""
    h, w = mask.shape
    valid = np.zeros(w, dtype=bool)
    y_bot = np.zeros(w, dtype=np.float64)
    y_top = np.zeros(w, dtype=np.float64)
    for c in range(w):
        ys = np.where(mask[:, c])[0]
        if len(ys) > 0:
            valid[c] = True
            y_top[c] = 1.0 - ys.min() / max(1, h - 1)
            y_bot[c] = 1.0 - ys.max() / max(1, h - 1)
    idx = np.where(valid)[0]
    if len(idx) > 0:
        all_c = np.arange(w)
        y_top = np.interp(all_c, idx, y_top[idx])
        y_bot = np.interp(all_c, idx, y_bot[idx])
    return valid, y_bot, y_top


def span_at_rows(mask: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """For each row y (bottom-up index), return (valid, x_left_norm, x_right_norm) in [0, 1]."""
    h, w = mask.shape
    valid = np.zeros(h, dtype=bool)
    x_l = np.zeros(h, dtype=np.float64)
    x_r = np.zeros(h, dtype=np.float64)
    for r in range(h):
        img_r = h - 1 - r
        xs = np.where(mask[img_r, :])[0]
        if len(xs) > 0:
            valid[r] = True
            x_l[r] = xs.min() / max(1, w - 1)
            x_r[r] = xs.max() / max(1, w - 1)
    idx = np.where(valid)[0]
    if len(idx) > 0:
        all_r = np.arange(h)
        x_l = np.interp(all_r, idx, x_l[idx])
        x_r = np.interp(all_r, idx, x_r[idx])
    return valid, x_l, x_r


def build_hull_pipe(
    f_mask: np.ndarray,
    s_mask: np.ndarray,
    t_mask: np.ndarray,
    s_rgb: np.ndarray,
    size_xyz: Tuple[float, float, float],
    exponent: float = 3.0,
    max_stations: int = 36,
    divisions: int = 8,
    sides: int = 64,
    rgb_color: Optional[Tuple[int, int, int]] = None,
    extract_wraps: bool = True,
    w_scale: float = 1.0,
    y_scale: float = 1.0,
) -> str:
    """Generate a hull()-based .pipe string along Z axis with optional wrap() surface bands."""
    X, Y, Z = size_xyz
    res_z, res_y, res_x = 256, 256, 256
    s_m, s_r = resize_mask_and_rgb(s_mask, s_rgb, res_y, res_z)
    t_m, _ = resize_mask_and_rgb(t_mask, np.zeros((*t_mask.shape, 3), dtype=np.uint8), res_x, res_z)

    _, y_bot_n, y_top_n = span_at_cols(s_m)
    _, x_bot_n, x_top_n = span_at_cols(t_m)

    half_w = 0.5 * (x_top_n - x_bot_n) * X * w_scale
    center_x = ((0.5 * (x_top_n + x_bot_n)) - 0.5) * X
    base_y = y_bot_n * Y
    top_y = y_top_n * Y

    mid_y = 0.5 * (top_y + base_y)
    half_y = 0.5 * (top_y - base_y) * y_scale
    top_y = mid_y + half_y
    base_y = mid_y - half_y

    half_w = np.maximum(half_w, 0.004 * X)
    min_h = 0.004 * Y
    too_thin = (top_y - base_y) < min_h
    top_y[too_thin] = mid_y[too_thin] + 0.5 * min_h
    base_y[too_thin] = mid_y[too_thin] - 0.5 * min_h

    curves = np.stack(
        [
            half_w / max(1e-6, X),
            top_y / max(1e-6, Y),
            base_y / max(1e-6, Y),
            center_x / max(1e-6, X),
        ],
        axis=1,
    )
    stations = rdp_indices(curves, max_stations, eps=0.006)
    z_coords = np.linspace(0.0, Z, res_z)

    tuples = []
    for idx in stations:
        tuples.append(
            f"{z_coords[idx]:.4f},{half_w[idx]:.4f},{top_y[idx]:.4f},{base_y[idx]:.4f},{center_x[idx]:.4f}"
        )

    if rgb_color is None:
        rgb_color = dominant_rgb(s_r, s_m)

    lines = [
        "# Auto-generated 1:1 Zan 3D model from 3 orthogonal views (Z-axis hull)",
        f"hull({divisions},{sides},{exponent:.2f}, "
        + ", ".join(tuples)
        + f") | rgb({rgb_color[0]},{rgb_color[1]},{rgb_color[2]})",
    ]

    if extract_wraps:
        base_c = np.array(rgb_color, dtype=np.float32)
        diff_c = np.linalg.norm(s_r.astype(np.float32) - base_c[None, None, :], axis=2)
        feat_mask = np.logical_and(s_m, diff_c > 55.0)
        if feat_mask.sum() > 25:
            fpix = s_r[feat_mask]
            fq = (fpix // 32) * 32 + 16
            fpack = (
                (fq[:, 0].astype(np.int32) << 16)
                | (fq[:, 1].astype(np.int32) << 8)
                | fq[:, 2].astype(np.int32)
            )
            uvals, ucnts = np.unique(fpack, return_counts=True)
            order = np.argsort(-ucnts)[:3]
            wrap_count = 0
            for rank, oidx in enumerate(order):
                if ucnts[oidx] < 25 or wrap_count >= 12:
                    continue
                target_bin = uvals[oidx]
                in_c = fpix[fpack == target_bin]
                c_med = np.median(in_c, axis=0).astype(int)
                c_dist = np.linalg.norm(s_r.astype(np.float32) - c_med[None, None, :], axis=2)
                cmask = np.logical_and(s_m, c_dist < 42.0)
                col_has = cmask.any(axis=0)
                z_idx = np.where(col_has)[0]
                if len(z_idx) < 4:
                    continue
                runs = []
                r_start = z_idx[0]
                prev = z_idx[0]
                for k in z_idx[1:]:
                    if k - prev > 3:
                        runs.append((r_start, prev))
                        r_start = k
                    prev = k
                runs.append((r_start, prev))
                for zs, ze in runs:
                    if ze - zs < 4 or wrap_count >= 12:
                        continue
                    sample_cols = np.unique(np.linspace(zs, ze, min(8, ze - zs + 1), dtype=int))
                    wrap_pts = []
                    for col in sample_cols:
                        ys_c = np.where(cmask[:, col])[0]
                        if len(ys_c) == 0:
                            continue
                        y_hi = (1.0 - ys_c.min() / max(1, res_y - 1)) * Y
                        y_lo = (1.0 - ys_c.max() / max(1, res_y - 1)) * Y
                        cy_loc = 0.5 * (top_y[col] + base_y[col])
                        ry_loc = max(1e-4, 0.5 * (top_y[col] - base_y[col]))
                        u_hi = max(-1.0, min(1.0, (y_hi - cy_loc) / ry_loc))
                        u_lo = max(-1.0, min(1.0, (y_lo - cy_loc) / ry_loc))
                        a_hi = math.degrees(math.acos(u_hi))
                        a_lo = math.degrees(math.acos(u_lo))
                        ang_c = 0.5 * (a_hi + a_lo)
                        ang_h = max(0.5, 0.5 * abs(a_lo - a_hi))
                        wrap_pts.append(f"{z_coords[col]:.4f},{ang_c:.2f},{ang_h:.2f}")
                    if len(wrap_pts) >= 2:
                        off = 0.015 + 0.003 * rank
                        lines.append(
                            f"wrap(10,12,{off:.4f}, "
                            + ", ".join(wrap_pts)
                            + f") | mirror(0) | rgb({c_med[0]},{c_med[1]},{c_med[2]})"
                        )
                        wrap_count += 1

    return "\n".join(lines) + "\n"


def build_loft_pipe(
    f_mask: np.ndarray,
    s_mask: np.ndarray,
    t_mask: np.ndarray,
    f_rgb: np.ndarray,
    size_xyz: Tuple[float, float, float],
    max_stations: int = 36,
    rows: int = 48,
    sides: int = 64,
    rgb_color: Optional[Tuple[int, int, int]] = None,
    w_scale: float = 1.0,
    z_scale: float = 1.0,
) -> str:
    """Generate a segmented loft()-based .pipe string along Y axis (bottom-up)."""
    X, Y, Z = size_xyz
    res_y, res_x, res_z = 256, 256, 256
    f_m, f_r = resize_mask_and_rgb(f_mask, f_rgb, res_y, res_x)
    s_m, _ = resize_mask_and_rgb(s_mask, np.zeros((*s_mask.shape, 3), dtype=np.uint8), res_y, res_z)

    _, f_xl_n, f_xr_n = span_at_rows(f_m)
    _, s_zl_n, s_zr_n = span_at_rows(s_m)

    rx = 0.5 * (f_xr_n - f_xl_n) * X * w_scale
    cx = ((0.5 * (f_xl_n + f_xr_n)) - 0.5) * X

    front_z = (s_zr_n - 0.5) * Z * z_scale
    back_z = (s_zl_n - 0.5) * Z * z_scale

    rx = np.maximum(rx, 0.004 * X)
    mid_z = 0.5 * (front_z + back_z)
    half_z = np.maximum(0.5 * (front_z - back_z), 0.004 * Z)
    front_z = mid_z + half_z
    back_z = mid_z - half_z

    curves = np.stack(
        [
            rx / max(1e-6, X),
            front_z / max(1e-6, Z),
            back_z / max(1e-6, Z),
            cx / max(1e-6, X),
        ],
        axis=1,
    )
    if rgb_color is None:
        rgb_color = dominant_rgb(f_r, f_m)

    segs = split_step_segments(curves, jump_thresh=0.055, min_len=4)
    y_coords = np.linspace(0.0, Y, res_y)
    lines = ["# Auto-generated 1:1 Zan 3D model from 3 orthogonal views (Y-axis loft)"]
    per_seg_max = max(4, max_stations // max(1, len(segs)))
    for s0, s1 in segs:
        sub_curves = curves[s0:s1]
        local_pts = rdp_indices(sub_curves, per_seg_max, eps=0.004)
        tuples = []
        for li in local_pts:
            idx = s0 + li
            tuples.append(
                f"{y_coords[idx]:.4f},{rx[idx]:.4f},{front_z[idx]:.4f},{back_z[idx]:.4f},{cx[idx]:.4f}"
            )
        seg_rows = max(4, min(rows, (s1 - s0) // 2))
        y_img0 = max(0, res_y - s1)
        y_img1 = min(res_y, res_y - s0)
        seg_mask = f_m[y_img0:y_img1, :]
        seg_rgb = f_r[y_img0:y_img1, :]
        c_rgb = dominant_rgb(seg_rgb, seg_mask) if seg_mask.any() else rgb_color
        lines.append(
            f"loft({seg_rows},{sides}, "
            + ", ".join(tuples)
            + f") | rgb({c_rgb[0]},{c_rgb[1]},{c_rgb[2]})"
        )
    return "\n".join(lines) + "\n"


def render_preview_and_iou(
    zan_model_bin: str,
    pipe_path: str,
    preview_out: str,
    ref_masks: Tuple[np.ndarray, np.ndarray, np.ndarray],
) -> Tuple[float, float, float, float, Tuple[np.ndarray, np.ndarray, np.ndarray]]:
    """Run zan-model preview and compute orthogonal Front/Side/Top IoU vs reference masks."""
    subprocess.run(
        [zan_model_bin, "preview", pipe_path, preview_out],
        check=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    img = np.array(Image.open(preview_out).convert("RGB"))
    h, w, _ = img.shape
    hw, hh = w // 2, h // 2
    quads = [
        img[:hh, :hw],      # front
        img[:hh, hw:],      # side
        img[hh:, :hw],      # top
    ]

    ious = []
    pred_tight = []
    for q, ref in zip(quads, ref_masks):
        dist = np.abs(q.astype(np.int16) - PREVIEW_BG[None, None, :]).sum(axis=2)
        m = dist > 12
        ys, xs = np.where(m)
        if len(ys) == 0:
            ious.append(0.0)
            pred_tight.append(np.zeros_like(ref))
            continue
        m_crop = m[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        m_resized = np.array(
            Image.fromarray(m_crop.astype(np.uint8) * 255).resize(
                (ref.shape[1], ref.shape[0]), Image.Resampling.NEAREST
            )
        ) > 127
        inter = np.logical_and(m_resized, ref).sum()
        union = np.logical_or(m_resized, ref).sum()
        ious.append(float(inter) / max(1, int(union)))
        pred_tight.append(m_resized)

    mean_iou = sum(ious) / 3.0
    return ious[0], ious[1], ious[2], mean_iou, (pred_tight[0], pred_tight[1], pred_tight[2])


def save_compare_image(
    ref_masks: Tuple[np.ndarray, np.ndarray, np.ndarray],
    pred_masks: Tuple[np.ndarray, np.ndarray, np.ndarray],
    out_path: str,
) -> None:
    """Save a visual overlay: White=match, Green=ref only (missing), Red=pred only (extra)."""
    panels = []
    for ref, pred in zip(ref_masks, pred_masks):
        h, w = ref.shape
        scale = 256.0 / max(1, h)
        nw = max(1, int(round(w * scale)))
        r = np.array(Image.fromarray(ref.astype(np.uint8) * 255).resize((nw, 256), Image.Resampling.NEAREST)) > 127
        p = np.array(Image.fromarray(pred.astype(np.uint8) * 255).resize((nw, 256), Image.Resampling.NEAREST)) > 127
        canvas = np.full((256, nw, 3), 24, dtype=np.uint8)
        both = np.logical_and(r, p)
        miss = np.logical_and(r, ~p)
        extra = np.logical_and(~r, p)
        canvas[both] = [235, 240, 248]
        canvas[miss] = [60, 200, 110]
        canvas[extra] = [230, 80, 80]
        panels.append(canvas)

    gap = np.full((256, 16, 3), 48, dtype=np.uint8)
    combined = np.concatenate([panels[0], gap, panels[1], gap, panels[2]], axis=1)
    Image.fromarray(combined).save(out_path)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Generate 1:1 zan-model .pipe from 3 orthogonal views with IoU closed-loop calibration."
    )
    parser.add_argument("--front", help="Front view image (XY)")
    parser.add_argument("--side", help="Side view image (ZY)")
    parser.add_argument("--top", help="Top view image (XZ)")
    parser.add_argument("--from-preview", help="Extract front/side/top from an existing zan-model preview.png")
    parser.add_argument("--out", required=True, help="Output .pipe path")
    parser.add_argument("--axis", choices=["auto", "z", "y"], default="auto", help="Primary loft/hull axis")
    parser.add_argument("--size", nargs=3, type=float, metavar=("X", "Y", "Z"), help="Target physical XYZ size")
    parser.add_argument("--zan-model", default="build/zan-model", help="Path to zan-model binary")
    parser.add_argument("--preview-out", help="Optional path to save final zan-model preview PNG")
    parser.add_argument("--compare-out", help="Optional path to save silhouette comparison overlay PNG")
    parser.add_argument("--obj-out", help="Optional path to export OBJ mesh")
    parser.add_argument("--stations", type=int, default=36, help="Max adaptive cross-section stations")
    parser.add_argument("--no-wraps", action="store_true", help="Disable surface wrap() color band extraction")
    args = parser.parse_args()

    with tempfile.TemporaryDirectory() as tmpdir:
        if args.from_preview:
            front_p, side_p, top_p = extract_views_from_preview(args.from_preview, tmpdir)
        else:
            if not (args.front and args.side and args.top):
                parser.error("Provide either --from-preview or all of --front, --side, --top")
            front_p, side_p, top_p = args.front, args.side, args.top

        f_mask, f_rgb = load_mask_and_rgb(front_p)
        s_mask, s_rgb = load_mask_and_rgb(side_p)
        t_mask, t_rgb = load_mask_and_rgb(top_p)

        size_xyz = tuple(args.size) if args.size else infer_dimensions(f_mask.shape, s_mask.shape, t_mask.shape)
        X, Y, Z = size_xyz

        axis = args.axis
        if axis == "auto":
            axis = "z" if Z >= Y * 1.15 else "y"

        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        tmp_preview = args.preview_out or os.path.join(tmpdir, "preview.png")

        best_iou = -1.0
        best_pipe = ""

        if axis == "z":
            for exp in [2.0, 3.2, 5.0, 8.0, 12.0]:
                pipe_src = build_hull_pipe(
                    f_mask, s_mask, t_mask, s_rgb, size_xyz,
                    exponent=exp, max_stations=args.stations,
                    extract_wraps=(not args.no_wraps),
                )
                with open(args.out, "w", encoding="utf-8") as f:
                    f.write(pipe_src)
                fi, si, ti, mi, preds = render_preview_and_iou(
                    args.zan_model, args.out, tmp_preview, (f_mask, s_mask, t_mask)
                )
                if mi > best_iou:
                    best_iou = mi
                    best_pipe = pipe_src
        else:
            best_pipe = build_loft_pipe(
                f_mask, s_mask, t_mask, f_rgb, size_xyz, max_stations=args.stations
            )

        with open(args.out, "w", encoding="utf-8") as f:
            f.write(best_pipe)

        fi, si, ti, mi, preds = render_preview_and_iou(
            args.zan_model, args.out, tmp_preview, (f_mask, s_mask, t_mask)
        )
        if args.compare_out and preds is not None:
            save_compare_image((f_mask, s_mask, t_mask), preds, args.compare_out)

        if args.obj_out:
            subprocess.run(
                [args.zan_model, "export", args.out, args.obj_out],
                check=True,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
            )

        report = {
            "axis": axis,
            "sizeXYZ": [round(X, 4), round(Y, 4), round(Z, 4)],
            "frontIoU": round(fi, 4),
            "sideIoU": round(si, 4),
            "topIoU": round(ti, 4),
            "meanIoU": round(mi, 4),
            "outputPipe": args.out,
        }
        print(json.dumps(report, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
