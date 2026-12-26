# Dragon Kick Unicorn Strike

A 3D flying karate game for one or two players. Yuki rides a unicorn, Preston rides a dragon, and their battle corgis Shuki and Taco ride along. Fly through the canyons by day and by night, kick robots out of the sky and beat the Mega Mech.

It runs in the browser. Use a current version of Chrome, Edge, Safari or Firefox.

## Controls

| | Yuki | Preston | Xbox | PlayStation |
|---|---|---|---|---|
| Fly | W A S D | Arrow keys | Stick or d-pad | Stick or d-pad |
| Blast | Space | Enter | A or RT | ✕ or R2 |
| Karate | F | L | X | □ |
| Special | G | K | Y | △ |
| Corgi attack | E | J | B | ○ |
| Pause | Esc | Esc | Menu | Options |
| Swap controllers | | | View | Create |

With one player, both sets of keys control the hero you picked. With two players the screen is split: the first controller plays Yuki and the second plays Preston.

Specials: Yuki's **Blaster Corn** is a giant rainbow beam. Preston rolls a **Dragon Fireball** with his hands and the dragon shoots it. Use both at almost the same time for the **Dragon Kick Unicorn Strike**.

## Run it on your computer

```
npm install
npm start          # then open http://localhost:8080
npm run single     # packs everything into dist/dragon-kick-unicorn-strike.html
npm run sim        # plays the missions with bots, without graphics, to check the difficulty
```

`npm install` is only needed for `npm run single` and `npm run vendor`.

## How it is built

- `src/engine.js`: rendering with three.js (WebGPU, or WebGL 2 where that is missing): image-based light, shadows, ambient occlusion, reflections, bloom, temporal anti-aliasing, motion blur, tone mapping, and quality levels that adapt to the computer.
- `src/world/`: canyons, water, clouds, sky and the time of day.
- `src/heroes/`, `src/enemies/`: characters, robots and bosses, built in code.
- `src/fx/`, `src/audio/`: effects, and music and sounds.
- `src/game/`: the rules. `level.js` holds the missions and is the place to change what appears when.
- `src/ui/`: menus and displays. `src/input.js`: keyboard, controllers and touch.

See [CREDITS.md](CREDITS.md) for work by others.
