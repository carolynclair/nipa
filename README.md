# Nipa

Nipa: a Rika companion app for Android, personal project.

## What's here

- `art/room_{morning,sunset,night}.png`: Rika's room backgrounds (768x1344)
- `art/rika_*.png`: Rika frames on white (896x1200). Each frame differs from `rika_base.png` only in the eyes or mouth, so frames can be swapped in place.
- `art/sprites/`: the same frames cut out with a transparent background
- `art/items/`: things Rika can gain in her room (old computer, handheld game, books, plant, penguin plush)
- `demo/index.html`: a small browser demo. Rika stands in her room, blinks, moves her mouth while talking, and remembers words you teach her ("A PDF is ..."). Serve the repo root and open it:
  `python -m http.server 8765` then http://127.0.0.1:8765/demo/

Art was generated locally with ComfyUI + NoobAI-XL v1.1 (inpainting for the eye and mouth frames).

### How interests grow (demo rules)

Rika only gets something for her room after you keep coming back to a topic. One mention is never enough.

1. **Curious** (first mentions): she asks what it is or wonders about it. She asks about a strange word only once, and you can teach her ("A PDF is ...").
2. **Studying** (4+ mentions over 2+ days): she has been reading about it at the clinic or the library, and brings it up in the morning.
3. **Has one!** (7+ mentions over 3+ days): "Nipaaa~ Rika has a computer too!" and the item appears in her room. At most one new item per day.

"Rika's notebook" shows what she has picked up. "Next day" fast-forwards a day for testing. Memory is kept in the browser (localStorage).
