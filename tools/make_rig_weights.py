"""Paint the deformation weights that bring the 2D Rika sprite to life.

Output is an RGBA PNG the same size as the sprite:
  R  head: how much a pixel follows the head (turn, tilt, nod)
  G  hair: how much hanging hair sways (more toward the tips)
  B  depth: how far a pixel sticks out toward the viewer (for parallax when she turns)
  A  body: chest/torso for breathing, skirt for a little swing

Run from the repo root:
    python3 tools/make_rig_weights.py app/assets/viewer/rika2d/rika_base.png app/assets/viewer/rika2d/weights.png
"""
import sys

import numpy as np
from PIL import Image, ImageFilter

# Landmarks in sprite pixels (533x1154 cut-out).
NECK = (266, 345)        # head pivot
FACE = (266, 235)        # centre of the face
FACE_R = (118, 135)      # face ellipse radii
SKIRT_TOP, SKIRT_BOTTOM = 560, 790
BODY_HALF = 128          # half-width of the torso/skirt column


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def main(src, dst):
    im = np.asarray(Image.open(src).convert("RGBA")).astype(float) / 255
    H, W = im.shape[:2]
    y, x = np.mgrid[0:H, 0:W].astype(float)
    r, g, b, a = (im[..., i] for i in range(4))
    mx, mn = im[..., :3].max(-1), im[..., :3].min(-1)
    d = mx - mn + 1e-6
    hue = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    sat = d / (mx + 1e-6)
    hair_colour = (a > 0.3) & (hue > 215) & (hue < 295) & (sat > 0.15) & (mx < 0.9)

    dx = np.abs(x - NECK[0])
    # Head: everything above the neck, fading out over the neck and shoulders.
    head = 1 - smoothstep(NECK[1] - 25, NECK[1] + 20, y)
    # Hanging side hair follows the head near the top, less further down.
    side = smoothstep(BODY_HALF - 10, BODY_HALF + 25, dx)
    # Close the gaps between strands so neighbouring strands move together.
    hm = Image.fromarray((hair_colour * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(21)).filter(ImageFilter.GaussianBlur(12))
    hair_soft = np.clip(np.asarray(hm).astype(float) / 255 * 1.6, 0, 1)
    hang = hair_soft * side * smoothstep(NECK[1] - 80, NECK[1] - 20, y)
    head = np.maximum(head, hang * (1 - smoothstep(NECK[1], NECK[1] + 260, y)) * 0.7)

    # Hair sway grows toward the tips (quadratic, like a pendulum).
    tip = np.clip((y - (NECK[1] - 60)) / 520, 0, 1)
    hair = hang * tip ** 1.2

    # Depth: a dome over the face, bangs included; hair around it sits behind.
    ex = (x - FACE[0]) / FACE_R[0]
    ey = (y - FACE[1]) / FACE_R[1]
    dome = np.sqrt(np.clip(1 - ex * ex - ey * ey, 0, 1))
    depth = np.where(y < NECK[1] + 10, 0.25 + 0.75 * dome, 0.2)

    # Body: chest for breathing, skirt for swing.
    chest = (1 - smoothstep(BODY_HALF, BODY_HALF + 30, dx)) * smoothstep(NECK[1], NECK[1] + 40, y) * (1 - smoothstep(520, 580, y))
    skirt = (1 - smoothstep(BODY_HALF + 10, BODY_HALF + 40, dx)) * smoothstep(SKIRT_TOP, SKIRT_TOP + 60, y) * (1 - smoothstep(SKIRT_BOTTOM - 20, SKIRT_BOTTOM + 20, y))
    body = np.clip(chest * 0.5 + skirt, 0, 1)

    def soft(ch, radius):
        img = Image.fromarray((np.clip(ch, 0, 1) * 255).astype(np.uint8))
        return np.asarray(img.filter(ImageFilter.GaussianBlur(radius)))

    out = np.dstack([soft(head, 16), soft(hair, 18), soft(depth, 12), soft(body, 10)])
    Image.fromarray(out.astype(np.uint8), "RGBA").save(dst)


if __name__ == "__main__":
    main(*sys.argv[1:3])
