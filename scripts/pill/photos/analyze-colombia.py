#!/usr/bin/env python3
"""Inventory and image-quality analysis for the Zenodo Generic Colombian
Pharmaceutical Pills dataset (DOI 10.5281/zenodo.18176706).

Local research helper (not part of the browser/CI runtime). Requires Pillow,
numpy and scipy. It never copies source photographs into the repository.

Usage:
  python scripts/pill/photos/analyze-colombia.py <extracted_medDetection_dir> <output.json>
"""
import collections
import hashlib
import json
import os
import re
import statistics
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

PRODUCTS = [
    ("Acetaminofen", "Acetaminofén/Toma_1", "Acetaminofén_sinFondo", "varias_pastas_fondo_blanco/varias_pastas_blanco/Acetaminofen"),
    ("Colageno", "Colageno/Toma_5/Toma_5", "Colageno_sinFondo", "varias_pastas_fondo_blanco/varias_pastas_blanco/Colageno"),
    ("Complejo_B", "Complejo_B/Toma_2", "Complejo_B_sinFondo", None),
    ("Esomeprazol", "Esomeprazol/Toma_3", "Esomeprazol_sinFondo", None),
    ("Flunarizina", "Flunarizina/Toma_4", "Flunarizina_sinFondo", None),
]


def num(fn):
    m = re.search(r"(\d+)", fn)
    return int(m.group(1)) if m else 0


def dhash(im):
    g = im.convert("L").resize((9, 8), Image.LANCZOS)
    a = np.asarray(g, dtype=np.int16)
    bits = (a[:, 1:] > a[:, :-1]).flatten()
    return int("".join("1" if b else "0" for b in bits), 2)


def ham(a, b):
    return bin(a ^ b).count("1")


def walk_files(root):
    out = []
    for base, dirs, files in os.walk(root):
        dirs.sort()
        for f in sorted(files):
            out.append(os.path.join(base, f))
    return out


def main():
    if len(sys.argv) != 3:
        raise SystemExit("Usage: analyze-colombia.py <extracted_dir> <output.json>")
    root = Path(sys.argv[1]).resolve()
    out_file = Path(sys.argv[2])
    # Accept either the outer archive folder or the proyecto_medicamentos folder.
    med_root = root / "proyecto_medicamentos" if (root / "proyecto_medicamentos").is_dir() else root
    if not med_root.is_dir():
        raise SystemExit("proyecto_medicamentos directory not found")

    files = walk_files(str(med_root))
    rels = [os.path.relpath(f, med_root).replace("\\", "/") for f in files]
    inventory = collections.Counter()
    ext_counts = collections.Counter()
    folder_stats = {}
    invalid = []
    exact_groups = collections.defaultdict(list)
    image_files = []
    for f, rel in zip(files, rels):
        ext = os.path.splitext(rel)[1].lower() or "(none)"
        ext_counts[ext] += 1
        folder = os.path.dirname(rel)
        st = folder_stats.setdefault(folder, {"files": 0, "images": 0, "validImages": 0, "zeroByte": 0, "invalidDecode": 0})
        st["files"] += 1
        if ext not in (".jpg", ".png"):
            continue
        image_files.append((f, rel))
        inventory[ext] += 1
        st["images"] += 1
        size = os.path.getsize(f)
        if size == 0:
            st["zeroByte"] += 1
            invalid.append({"file": rel, "reason": "zero_byte", "bytes": 0})
            continue
        try:
            im = Image.open(f)
            im.load()
            st["validImages"] += 1
        except Exception:
            st["invalidDecode"] += 1
            invalid.append({"file": rel, "reason": "invalid_decode", "bytes": size})
            continue
        exact_groups[hashlib.md5(open(f, "rb").read()).hexdigest()].append(rel)

    exact_dups = [v for v in exact_groups.values() if len(v) > 1]
    categories = {
        "singleGrayOriginalJpg": sum(1 for r in rels if r.lower().endswith(".jpg") and "_sinFondo/" not in r and not r.startswith("varias")),
        "singleBackgroundRemovedPng": sum(1 for r in rels if r.lower().endswith(".png") and "_sinFondo/" in r and not r.startswith("varias")),
        "singleWhiteBackgroundJpg": sum(1 for r in rels if r.startswith("varias_pastas_fondo_blanco") and ("/Acetaminofen/" in r or "/Colageno/" in r)),
        "multiPillGrayJpg": sum(1 for r in rels if r.startswith("varias/") and r.lower().endswith(".jpg")),
        "multiPillWhiteBackgroundJpg": sum(1 for r in rels if r.startswith("varias_pastas_fondo_blanco") and "/Varias/" in r),
        "multiPillBackgroundRemovedPng": sum(1 for r in rels if r.startswith("varias_sinFondo/") and r.lower().endswith(".png")),
    }
    categories["multiPillTotal"] = categories["multiPillGrayJpg"] + categories["multiPillWhiteBackgroundJpg"] + categories["multiPillBackgroundRemovedPng"]
    categories["singleProductImages"] = categories["singleGrayOriginalJpg"] + categories["singleBackgroundRemovedPng"] + categories["singleWhiteBackgroundJpg"]
    categories["imagesTotal"] = sum(inventory.values())
    categories["backgroundRemovedTotal"] = categories["singleBackgroundRemovedPng"] + categories["multiPillBackgroundRemovedPng"]

    product_stats = {}
    for name, orig_rel, bg_rel, white_rel in PRODUCTS:
        orig_dir = med_root / orig_rel
        bg_dir = med_root / bg_rel
        orig_names = sorted([f for f in os.listdir(orig_dir) if f.lower().endswith(".jpg")], key=num)
        bg_names = sorted([f for f in os.listdir(bg_dir) if f.lower().endswith(".png")], key=num)
        orig_by_stem = {os.path.splitext(f)[0]: f for f in orig_names}
        bg_by_stem = {os.path.splitext(f)[0]: f for f in bg_names}
        common = sorted(set(orig_by_stem) & set(bg_by_stem), key=num)
        only_orig = sorted(set(orig_by_stem) - set(bg_by_stem), key=num)
        only_bg = sorted(set(bg_by_stem) - set(orig_by_stem), key=num)

        valid_orig = 0
        orig_hashes = {}
        for fn in orig_names:
            rel = f"{orig_rel}/{fn}"
            if any(x["file"] == rel for x in invalid):
                continue
            valid_orig += 1
            try:
                orig_hashes[os.path.splitext(fn)[0]] = dhash(Image.open(orig_dir / fn))
            except Exception:
                pass

        pairs = []
        clipped = 0
        near_empty = 0
        for stem_name in common:
            of = orig_dir / orig_by_stem[stem_name]
            bf = bg_dir / bg_by_stem[stem_name]
            orel = f"{orig_rel}/{orig_by_stem[stem_name]}"
            if any(x["file"] == orel for x in invalid):
                continue
            im = Image.open(bf).convert("RGBA")
            a = np.asarray(im)[:, :, 3]
            m = a > 200
            area = int(m.sum())
            if area < 30:
                near_empty += 1
                continue
            ys, xs = np.where(m)
            x0, x1, y0, y1 = int(xs.min()), int(xs.max() + 1), int(ys.min()), int(ys.max() + 1)
            if x0 < 4 or y0 < 4 or x1 > 636 or y1 > 476:
                clipped += 1
            oim = Image.open(of).convert("RGB")
            arr = np.asarray(oim, dtype=np.float32)
            pix = arr[m]
            med = [float(np.median(pix[:, c])) for c in range(3)]
            gray = np.asarray(oim.convert("L"), dtype=np.float32)
            sharp = float(ndimage.laplace(gray[y0:y1, x0:x1]).var())
            pairs.append({"frame": orig_by_stem[stem_name], "w": x1 - x0, "h": y1 - y0, "area": area, "sharp": sharp, "rgb": med})

        hashes = [orig_hashes[k] for k in common if k in orig_hashes]
        consec = [ham(hashes[i], hashes[i + 1]) for i in range(len(hashes) - 1)]
        # Greedy near-duplicate visual clusters (dHash Hamming distance <= 6).
        reps = []
        for h in hashes:
            if not any(ham(h, r) <= 6 for r in reps):
                reps.append(h)
        outliers = []
        if pairs:
            med_area = statistics.median(x["area"] for x in pairs)
            outliers = [x["frame"] for x in pairs if x["area"] > max(med_area * 3, 4000)]
        normal_pairs = [x for x in pairs if x["frame"] not in outliers]
        product_stats[name] = {
            "originalFolder": orig_rel,
            "backgroundRemovedFolder": bg_rel,
            "whiteBackgroundFolder": white_rel,
            "originalJpgFiles": len(orig_names),
            "originalValidJpgFiles": valid_orig,
            "backgroundRemovedPngFiles": len(bg_names),
            "whiteBackgroundSingleProductJpgFiles": len([f for f in os.listdir(med_root / white_rel) if f.lower().endswith(".jpg")]) if white_rel else 0,
            "commonStems": len(common),
            "validPairedMasks": len(pairs),
            "nearEmptyBackgroundMasks": near_empty,
            "origOnlyStems": only_orig,
            "bgOnlyStems": only_bg,
            "medianPillPx": [statistics.median(x["w"] for x in pairs), statistics.median(x["h"] for x in pairs)] if pairs else None,
            "maxPillPx": [max(x["w"] for x in normal_pairs), max(x["h"] for x in normal_pairs)] if normal_pairs else None,
            "maxPillPxIncludingOutliers": [max(x["w"] for x in pairs), max(x["h"] for x in pairs)] if pairs else None,
            "clippedFrames": clipped,
            "nearDuplicateClustersDhashLe6": len(reps),
            "consecutiveNearDuplicatePairsLe4": sum(1 for d in consec if d <= 4),
            "consecutiveDhashMedian": statistics.median(consec) if consec else None,
            "medianPillColorRgb": [round(statistics.median(x["rgb"][i] for x in pairs), 1) for i in range(3)] if pairs else None,
            "backgroundMaskOutliers": outliers,
            "bestSharpFrames": [x["frame"] for x in sorted(pairs, key=lambda z: -z["sharp"])[:12]],
        }

    result = {
        "schema": 1,
        "sourceDataset": "Generic Colombian Pharmaceutical Pills (Zenodo 18176706)",
        "zipFilename": "dataset_edgeIa_medDetection.zip",
        "zipBytes": 247004297,
        "zipMd5": "deefc321b425bb2ce200ff9447205116",
        "zipEntriesIncludingDirectories": 10287,
        "rootFiles": [f for f in os.listdir(root) if os.path.isfile(root / f)],
        "totalFiles": len(files) + len([f for f in os.listdir(root) if os.path.isfile(root / f)]),
        "pdfCount": len([f for f in os.listdir(root) if os.path.isfile(root / f)]),
        "imageCount": categories["imagesTotal"],
        "jpgCount": inventory.get(".jpg", 0),
        "pngCount": inventory.get(".png", 0),
        "categoryCounts": categories,
        "integrity": {
            "validImages": categories["imagesTotal"] - len(invalid),
            "invalidImages": len(invalid),
            "zeroByteImages": sum(1 for x in invalid if x["reason"] == "zero_byte"),
            "invalidDecodeImages": sum(1 for x in invalid if x["reason"] == "invalid_decode"),
            "invalidFiles": invalid,
        },
        "duplicates": {
            "exactDuplicateValidGroups": len(exact_dups),
            "exactRedundantValidFiles": sum(len(v) - 1 for v in exact_dups),
            "exactDuplicateGroups": exact_dups,
            "backgroundRemovedFiles": categories["backgroundRemovedTotal"],
            "backgroundRemovedSinglePillFiles": categories["singleBackgroundRemovedPng"],
            "backgroundRemovedMultiPillFiles": categories["multiPillBackgroundRemovedPng"],
            "validPairedSingleMasks": sum(v["validPairedMasks"] for v in product_stats.values()),
            "nearEmptyBackgroundMasks": sum(v["nearEmptyBackgroundMasks"] for v in product_stats.values()),
        },
        "folderStats": folder_stats,
        "products": product_stats,
        "distinctMedications": 5,
        "multiPillPillTypes": 5,
    }
    out_file.parent.mkdir(parents=True, exist_ok=True)
    out_file.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({k: result[k] for k in ("totalFiles", "imageCount", "jpgCount", "pngCount", "categoryCounts", "integrity", "duplicates")}, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    main()
