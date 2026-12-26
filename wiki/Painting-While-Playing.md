Press **J** while you play and the painter opens again. In single player this works for the owner of the world, and on a server you need to be an operator.

It also works in a world that was made without Landsmith, but there's one extra step the first time. See [Paint a world you already have](Worlds-You-Already-Have).

## The warning

![The warning, with the choice to make a backup](images/live_warning.png)

The first time you press **J** after opening a world, the painter asks if you want a backup. Please make one. **Back up and continue** closes the world, packs it into Minecraft's own `backups` folder, opens it again and goes on to the painter.

If you want to go on without one, click **Continue without a backup** twice. Tick **Don't warn me again in this world** and it won't ask again.

## The map of your world

Where you haven't painted, you see the land you've explored from above. That makes it easy to find your house and paint around it. With the button at the top right of the map you change what you see:

| Button | What you see |
|---|---|
| **Map under paint** | your world wherever nothing is painted |
| **Map over paint** | your world faintly over the paint too, to find what you built there |
| **Map off** | only the painting, with explored land shaded |

Land nobody has visited follows your new painting right away.

## Explored land

If you changed something in land that's already explored, **Apply** asks what it should do with it.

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

You always see on a map what's going to happen before anything changes.

> **Careful:** everything in a rebuilt chunk is replaced, and that includes the animals. Leave builds alone can't recognise a build that's made only of natural blocks, like a dirt hut. If there's something in your world you'd be sad to lose, make a backup first.

You can keep playing while it works. It does up to 4096 chunks at a time, and if you restart the game halfway, it goes on where it was.

![The same place before and after: a river and a lake were added](images/live_compare.jpg)

## Undo it

**Set up > Map & edges > Undo last change** puts every block back. It remembers your last five changes. If you've built something on that ground since then, you lose it.

## Only a part

**Set up > Map & edges > Rebuild an area** makes a selected area again, even if you didn't change anything there.
