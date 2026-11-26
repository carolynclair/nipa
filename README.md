# Nipa

Nipa: a Rika companion app for Android, personal project.

## What's here

- `art/room_{morning,sunset,night}.png`: Rika's room backgrounds (768x1344)
- `art/rika_*.png`: Rika frames on white (896x1200). Each frame differs from `rika_base.png` only in the eyes or mouth, so frames can be swapped in place.
- `art/sprites/`: the same frames cut out with a transparent background
- `demo/index.html`: a small browser demo. Rika stands in her room, blinks, moves her mouth while talking, and remembers words you teach her ("A PDF is ..."). Serve the repo root and open it:
  `python -m http.server 8765` then http://127.0.0.1:8765/demo/

Art was generated locally with ComfyUI + NoobAI-XL v1.1 (inpainting for the eye and mouth frames).
