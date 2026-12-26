Press **J** while you play and the painter opens again. In single player this works for the owner of the world. On a server you need to be an operator.

Was the world made without Landsmith? That works too, with one extra step. See [Paint a world you already have](Worlds-You-Already-Have).

## The warning

![The warning, with the choice to make a backup](images/live_warning.png)

The first time you press **J** after opening a world, the painter asks if you want a backup. **Back up and continue** closes the world, packs it into Minecraft's own `backups` folder, opens it again and goes on to the painter. To go on without one, click **Continue without a backup** twice. Tick **Don't warn me again in this world** and it stays away.

## The map of your world

Where you haven't painted, the canvas shows the land you've explored, seen from above. So you can find your house and paint around it. The button at the top right of the map changes how you see it:

| Button | What you see |
|---|---|
| **Map under paint** | your world wherever nothing is painted |
| **Map over paint** | your world faintly over the paint too, to find what you built there |
| **Map off** | only the painting, with explored land shaded |

Land nobody has visited follows your new painting right away.

## Explored land

If you changed something in land that is already explored, **Apply** asks what to do.

![The Apply screen, with the plan on the map](images/live_apply.png)

| Choice | What happens |
|---|---|
| **Keep the land** | explored chunks stay as they are. Only new land changes |
| **Rebuild changes** | chunks that no longer match the painting are made again |
| **Rebuild selection** | the area you picked with [Select](Select-and-Copy) is made again, changed or not |

| Option | What it does |
|---|---|
| **Leave builds alone** | chunks with something built in them are skipped, and villages too |
| **Rivers and roads** | new ones are laid through land that stays, around whatever is built |

Before anything changes, you see on a map what will happen.

> **Careful:** everything in a rebuilt chunk is replaced, animals included. Leave builds alone can't recognise a build that's made only of natural blocks, like a dirt hut. Make a backup of your world first if there's something in it you'd be sad to lose.

It runs while you play, up to 4096 chunks at a time, and goes on after a restart.

![The same place before and after: a river and a lake were added](images/live_compare.jpg)

## Undo it

**Set up > Map & edges > Undo last change** puts back every block. It remembers your last five changes. Anything built on that ground since is lost.

## Only a part

**Set up > Map & edges > Rebuild an area** makes a selected area again, even if you didn't change anything there.
