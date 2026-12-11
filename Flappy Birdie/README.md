# Flappy Birdie

Tap to flap through the pipes. Plain HTML5 canvas and JavaScript: no engine,
no libraries, no build step.

**Play:** open `index.html` in a browser, or host this folder on any static host
(GitHub Pages: Settings → Pages → deploy from the `main` branch).

## Controls

| Action | Keyboard | Mouse / touch |
| --- | --- | --- |
| Flap / start / play again | Space, ↑, W or Enter | Click or tap |
| Pause / resume | P or Esc | Pause button |
| Back to menu (after a run) | Esc | Menu button |
| Sound on/off | M | Speaker button |

## Features

- Wing-flapping bird (3-frame animation made from the original sprite)
- Parallax background with a day and a night version; the sky turns to night
  every 10 points
- Crash sequence: flash, the bird drops to the ground, then a Game Over card
  with your score and best score
- Top-3 ranking in the top-right corner, saved in this browser (`localStorage`),
  under the name typed on the title screen

## Files

- `index.html`, `style.css`, `game.js`: the game
- `images/`: sprites (`bird-flap.png` is generated from `bird-sheet0.png`)
- `tools/make_sprites.py`: rebuilds `bird-flap.png` and the icons if you redraw
  the bird (needs Python + Pillow)
- `sw.js`: only clears the old Construct 2 offline cache for returning visitors

Tuning values (gravity, flap strength, speed, gap size) are at the top of `game.js`.
