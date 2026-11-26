"""Recolour pixiv's sample VRM so the stand-in reads more like Rika.

Dark violet-blue hair, violet eyes, navy skirt-shorts and dark red shoes.
The sample's license (VRM Public License 1.0) allows modification and
redistribution. Run from the repo root:

    python3 tools/recolor_standin.py VRM1_Constraint_Twist_Sample.vrm app/assets/viewer/models/standin.vrm
"""
import io
import json
import struct
import sys

from PIL import Image

# image name -> colours for dark, mid and light, mapped onto the texture's luminance
PALETTES = {
    "HairBack_00": ["#15122b", "#2f2862", "#6f66b8"],
    "Hair_00": ["#15122b", "#2f2862", "#6f66b8"],
    "EyeIris_00": ["#1c0d3a", "#6a3fb5", "#d9c8ff"],
    "FaceBrow_00": ["#1a1530", "#2f2862", "#4a4090"],
    "Bottoms_01": ["#0e1230", "#1f2856", "#47558f"],
    "Shoes_01": ["#2a070c", "#6e1f2a", "#b0505d"],
}


def hex_rgb(h):
    return tuple(int(h[i : i + 2], 16) for i in (1, 3, 5))


def gradient_map(img, stops):
    img = img.convert("RGBA")
    r, g, b, a = img.split()
    lum = Image.merge("RGB", (r, g, b)).convert("L")
    lo, hi = lum.getextrema()
    span = max(1, hi - lo)
    c0, c1, c2 = (hex_rgb(s) for s in stops)
    lut = []
    for ch in range(3):
        for v in range(256):
            t = min(1.0, max(0.0, (v - lo) / span))
            x, y, u = (c0[ch], c1[ch], t * 2) if t < 0.5 else (c1[ch], c2[ch], t * 2 - 1)
            lut.append(round(x + (y - x) * u))
    rgb = Image.merge("RGB", (lum, lum, lum)).point(lut)
    out = rgb.convert("RGBA")
    out.putalpha(a)
    return out


def main(src, dst):
    data = open(src, "rb").read()
    jlen = struct.unpack("<I", data[12:16])[0]
    gltf = json.loads(data[20 : 20 + jlen])
    bin_start = 20 + jlen + 8
    blob = data[bin_start : bin_start + struct.unpack("<I", data[20 + jlen : 24 + jlen])[0]]

    views = gltf["bufferViews"]
    chunks = [blob[v.get("byteOffset", 0) : v.get("byteOffset", 0) + v["byteLength"]] for v in views]
    for im in gltf["images"]:
        if im.get("name") in PALETTES:
            src_img = Image.open(io.BytesIO(chunks[im["bufferView"]]))
            buf = io.BytesIO()
            gradient_map(src_img, PALETTES[im["name"]]).save(buf, "PNG", optimize=True)
            chunks[im["bufferView"]] = buf.getvalue()
            im["mimeType"] = "image/png"

    out = bytearray()
    for v, c in zip(views, chunks):
        while len(out) % 4:
            out.append(0)
        v["byteOffset"] = len(out)
        v["byteLength"] = len(c)
        out += c
    while len(out) % 4:
        out.append(0)
    gltf["buffers"][0]["byteLength"] = len(out)
    meta = gltf["extensions"]["VRMC_vrm"]["meta"]
    meta["name"] = "Rika stand-in (recoloured VRM1_Constraint_Twist_Sample)"

    js = json.dumps(gltf, separators=(",", ":")).encode()
    js += b" " * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(dst, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
        f.write(struct.pack("<II", len(out), 0x004E4942) + bytes(out))


if __name__ == "__main__":
    main(*sys.argv[1:3])
