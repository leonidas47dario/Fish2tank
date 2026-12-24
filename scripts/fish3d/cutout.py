"""Cut each fish out of its catalog portrait, for the 3D tank (spec 071).

Reads public/portraits/<speciesId>.jpg and writes, per species:

- public/fish3d/<speciesId>.webp: the fish facing RIGHT (nose at +x), cropped to
  it with a small margin. Alpha is the fish; the colour is bled outward past
  the edge, so a 3D body sampling right at its silhouette never picks up the
  photo's old background.
- public/fish3d/<speciesId>.json: the BODY profile, i.e. the top and bottom of
  the silhouette in each of 64 columns from nose to tail. Thin fins are removed
  first by a morphological opening, since the browser draws its own fins.

The browser builds the 3D body from the profile and wraps the photo onto it
(src/aquarium3d/fishModel.ts).

Generated, never hand-edited, like src/data/seed/marts. To regenerate:

    python3 -m venv .venv-fish3d
    .venv-fish3d/bin/pip install "rembg[cpu]" pillow scipy
    .venv-fish3d/bin/python -I scripts/fish3d/cutout.py

The first run downloads rembg's isnet-general-use model (about 170 MB) from
rembg's GitHub releases.

Which way each fish faces in its photo is a per-species fact the script cannot
reliably guess, so it is listed here (FACING) rather than inferred. Phase 1 has
to replace this list with detection to cover the whole catalog.

Licences: each cut-out is a derivative of its portrait and carries the same
licence and credit (the catalog's `portrait` record), which the lab shows.
"""
from pathlib import Path

import json

import numpy as np
from PIL import Image
from rembg import new_session, remove
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "public" / "portraits"
OUT = ROOT / "public" / "fish3d"

# speciesId -> which way the fish's nose points in its portrait.
FACING = {
    "sp_pinktail_chalceus": "left",
    "sp_super_red_severum": "left",
    "sp_kissing_gourami": "right",
    "sp_mastacembelus_armatus": "right",
}

MARGIN = 6  # px of transparency kept around the fish
COLUMNS = 64  # body profile samples, nose to tail


def body_profile(alpha: np.ndarray) -> dict:
    """Top/bottom of the body per column, nose (right) to tail (left), in px."""
    solid = alpha > 96
    length = int(solid.any(axis=0).sum())
    # Fins are thin, the body is not: an opening a few percent of the fish's
    # length wide removes the one and keeps the other.
    r = max(2, round(0.035 * length))
    yy, xx = np.ogrid[-r:r + 1, -r:r + 1]
    disk = xx * xx + yy * yy <= r * r
    body = ndimage.binary_opening(solid, structure=disk)
    labels, n = ndimage.label(body)
    if n > 1:
        sizes = ndimage.sum(np.ones_like(labels), labels, range(1, n + 1))
        body = labels == 1 + int(np.argmax(sizes))
    cols = np.nonzero(body.any(axis=0))[0]
    nose, tail = int(cols.max()), int(cols.min())
    xs = np.linspace(nose, tail, COLUMNS)
    top, bottom = [], []
    for x in xs:
        ys = np.nonzero(body[:, int(round(x))])[0]
        top.append(float(ys.min()) if len(ys) else float("nan"))
        bottom.append(float(ys.max() + 1) if len(ys) else float("nan"))
    top = np.array(top)
    bottom = np.array(bottom)
    ok = ~np.isnan(top)
    idx = np.arange(COLUMNS)
    top = np.interp(idx, idx[ok], top[ok])
    bottom = np.interp(idx, idx[ok], bottom[ok])
    # A median over five columns takes out single-column notches the opening left.
    top = ndimage.median_filter(top, size=5, mode="nearest")
    bottom = ndimage.median_filter(bottom, size=5, mode="nearest")
    return {
        "noseX": nose, "tailX": tail,
        "x": [round(float(v), 2) for v in xs],
        "top": [round(float(v), 2) for v in top],
        "bottom": [round(float(v), 2) for v in bottom],
    }


def bleed(rgba: np.ndarray) -> np.ndarray:
    """Copy each transparent pixel's colour from the nearest solid one."""
    solid = rgba[..., 3] > 128
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    out = rgba.copy()
    out[..., :3] = rgba[iy, ix, :3]
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    session = new_session("isnet-general-use")
    for sid, facing in FACING.items():
        photo = Image.open(SRC / f"{sid}.jpg").convert("RGB")
        cut = remove(photo, session=session, post_process_mask=True)
        rgba = np.array(cut)
        alpha = rgba[..., 3]

        # Keep only the largest fish: some portraits have a second one behind.
        labels, n = ndimage.label(alpha > 64)
        if n > 1:
            sizes = ndimage.sum(np.ones_like(labels), labels, range(1, n + 1))
            keep = 1 + int(np.argmax(sizes))
            alpha = np.where(labels == keep, alpha, 0).astype(np.uint8)
            rgba[..., 3] = alpha

        ys, xs = np.nonzero(alpha > 16)
        x0, x1 = max(xs.min() - MARGIN, 0), min(xs.max() + MARGIN + 1, rgba.shape[1])
        y0, y1 = max(ys.min() - MARGIN, 0), min(ys.max() + MARGIN + 1, rgba.shape[0])
        crop = rgba[y0:y1, x0:x1]
        if facing == "left":
            crop = crop[:, ::-1]
        crop = np.ascontiguousarray(crop)
        Image.fromarray(bleed(crop), "RGBA").save(
            OUT / f"{sid}.webp", "WEBP", quality=92, method=6, exact=True)
        profile = body_profile(crop[..., 3])
        profile.update({"width": int(crop.shape[1]), "height": int(crop.shape[0])})
        (OUT / f"{sid}.json").write_text(json.dumps(profile))
        print(sid, crop.shape[1], "x", crop.shape[0], "body px", profile["noseX"] - profile["tailX"])


if __name__ == "__main__":
    main()
