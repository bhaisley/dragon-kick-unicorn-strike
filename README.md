# Dragon Kick Unicorn Strike

## [▶ Play in your browser](https://bhaisley.github.io/dragon-kick-unicorn-strike/)

Free, no install, one or two players · [Download the source](https://github.com/bhaisley/dragon-kick-unicorn-strike/archive/refs/heads/main.zip)

Created by **Preston (age 8)** and **Yuki (age 4)**, with help from Dad. The kids came up with the heroes, their special moves and the flying battle corgis, and they shout the hi-yas themselves.

[![Yuki on her unicorn and Preston on his dragon, with their battle corgis Shuki and Taco](docs/media/dragon-kick-unicorn-strike.webp)](https://bhaisley.github.io/dragon-kick-unicorn-strike/)

The Octopus King has sent his robots into the canyons. Climb into the saddle, blast them out of the sky, leap off your ride to kick the big ones, and call your corgi when there are too many. Fly alone, or play side by side on a split screen.

![Yuki and Preston facing the Mega Mech with the Octopus King in his seat, at night among flying lanterns](docs/media/mega-mech-night.webp)

## The team

| <img src="docs/media/yuki.webp" width="180" alt="Yuki"> | <img src="docs/media/preston.webp" width="180" alt="Preston"> | <img src="docs/media/shuki.webp" width="180" alt="Shuki"> | <img src="docs/media/taco.webp" width="180" alt="Taco"> |
| :---: | :---: | :---: | :---: |
| **Yuki** | **Preston** | **Shuki** | **Taco** |
| Karate princess on a flying unicorn. Her magic stars find their own way. | Karate kid with tech gauntlets on a fire-breathing dragon. His bolts hit hard and his missiles chase. | Blue collar. Rides with Yuki. | Red collar. Rides with Preston. |

| <img src="docs/media/unicorn.webp" width="140" alt="The unicorn"> | <img src="docs/media/dragon.webp" width="140" alt="The dragon"> | <img src="docs/media/octopus-king.webp" width="140" alt="The Octopus King"> |
| :---: | :---: | :---: |
| **The unicorn** carries Yuki | **The dragon** carries Preston | **The Octopus King** sends the robots |

- **Blaster Corn** is Yuki's special: a giant rainbow beam that sweeps the whole canyon.
- **Dragon Fireball** is Preston's: he rolls it up in his hands, and the dragon shoots it.
- **Dragon Kick Unicorn Strike** happens when both heroes use their specials at almost the same moment.
- **Battle corgis** jump off with their rocket packs, fly in low and trip the robots.

## Four flights

| Day Adventure | Night Adventure |
| --- | --- |
| ![Flying through a red canyon with waterfalls by day](docs/media/canyon-day.webp) | ![The Robo Serpent coiling through the clouds at night](docs/media/robo-serpent-night.webp) |
| Cherry trees, a red canyon full of waterfalls and a sea of clouds, from sunrise to sunset. The **Mega Mech** waits at the end. | Lanterns, glowing crystals and northern lights. First comes the **Robo Serpent**, then the Mega Mech is back. |

| Ice Adventure | Space Adventure |
| --- | --- |
| ![The Mega Yeti with his ice fists in the snowy canyon at night](docs/media/mega-yeti-ice.webp) | ![The Octopus King's Mothership over a green slime river](docs/media/mothership-space.webp) |
| Frozen cliffs, snowy trees and falling snow. The **Robo Penguin** slides at you on his belly, and the **Mega Yeti** has fists the size of a house. | Purple rock, giant mushrooms and a river of slime under a ringed planet. Get past the **Rocket Shark**, then face the Octopus King in his own **Mothership**. |

| ![The Robo Penguin opening his missile racks](docs/media/robo-penguin-ice.webp) | ![The Rocket Shark swimming through the slime canyon](docs/media/rocket-shark-space.webp) |
| --- | --- |

Each stretch ends in a checkpoint. Every 80 stars earn an extra life. If you run out of lives, you have three continues, and each one costs half your score. Finish with an orange, purple or **black belt**, depending on how often you got hit.

Choose **Easy** for little pilots, **Normal** for a real challenge, or **Hard** if you want to see how many shots fit in the air. In **Settings**, a hero can blast by themselves, so a small player only has to steer.

[![The Octopus King laughs while his Mega Mech shoots, at sunset](docs/media/mega-mech-sunset.webp)](https://bhaisley.github.io/dragon-kick-unicorn-strike/)

## Two players

![Split screen with Yuki on the left and Preston on the right](docs/media/split-screen.webp)

Share a keyboard, use two controllers, or mix both. The first controller to press a button plays Yuki and the second plays Preston. On the "Who plays?" page and in the pause menu, **View / Create** swaps them. If your partner falls, pick up a heart to bring them back.

## Controls

| Action | Yuki's keys | Preston's keys | Xbox | PlayStation |
| --- | --- | --- | --- | --- |
| Fly | W A S D | Arrow keys | Left stick or D-pad | Left stick or D-pad |
| Blast | Space | Enter | A or RT | × Cross or R2 |
| Karate | F | L | X | □ Square |
| Special | G | K | Y | △ Triangle |
| Corgi attack | E | J | B | ○ Circle |
| Pause | Esc | Esc | Menu | Options |
| Full screen | V | V | | |

With one player, both sets of keys fly the hero you picked. Touch controls appear on phones and tablets.

Use a current version of Chrome, Edge, Safari or Firefox. The game picks the picture quality for your computer and lowers it by itself when things get slow. You can choose one in **Settings**.

## Under the hood

| ![Preston's Dragon Fireball bursting over the clouds](docs/media/dragon-fireball.webp) | ![Yuki's Blaster Corn hitting the Mega Mech](docs/media/blaster-corn.webp) |
| --- | --- |

The pictures on this page are straight from the game. It runs on three.js with WebGPU, and on WebGL 2 where that is missing.

- **Light:** photographed skies light every object, together with soft sun shadows, ambient occlusion, reflections, drifting fog, film-like tone mapping and bloom.
- **Motion:** temporal anti-aliasing and motion blur from the real speed of every object.
- **World:** the canyons, clouds, trees and castles are built by code while you fly. So are most of the robots and all six bosses.
- **Sound:** a hip-hop and K-pop soundtrack made for the game, and the kids' own voices. Dad speaks the puppies and all the bad guys.

<details>
<summary><strong>Run it on your computer</strong></summary>

You need [Node.js](https://nodejs.org/).

```
npm start          # then open http://localhost:8080
npm install        # only needed for the next line
npm run single     # packs everything into one HTML file that runs offline
npm run sim        # lets bots play every mission without graphics, to check the difficulty
```

- `game.js`: everything under `src/` in one file for the online version, made by `npm run build`. Change `src/`, not this file.
- `src/engine.js`: the rendering pipeline and its quality levels
- `src/world/`: canyons, water, clouds, sky and the time of day
- `src/heroes/`, `src/enemies/`: characters, robots and bosses
- `src/fx/`, `src/audio/`: effects, music and sounds
- `src/game/`: the rules. `level.js` holds the missions and is the place to change what appears when.
- `src/ui/`: menus and displays. `src/input.js`: keyboard, controllers and touch

</details>

[Credits](CREDITS.md) for the work of others and for how the art and music were made.
