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
| **Keep the land** | explored chunks stay as they are. Only new land changes, and whatever you painted on explored land isn't made |
| **Rebuild changes** | chunks that no longer match the painting are made again |
| **Rebuild selection** | the area you picked with [Select](Select-and-Copy) is made again, changed or not |

| Option | What it does |
|---|---|
| **Leave builds alone** | houses, farms, chests, bases underground and villages stay as they are, and the land is made again right up to them |
| **Rivers and roads** | new ones are laid through land that stays, around whatever is built |

You always see on a map what's going to happen before anything changes. Green gets made again, and yellow has something built in it that stays.

If you turn **Leave builds alone** off, villages that stood in that land are built again on the new ground. Everything else that was built there is gone.

If you only painted floating islands, the ground below them stays as it is, with its trees, plants and villages.

> **Careful:** everything else in a rebuilt chunk is replaced, and that includes the animals. Leave builds alone can't recognise a build that's made only of natural blocks, like a dirt hut. If there's something in your world you'd be sad to lose, make a backup first.

## Mountains next to land that stays

New land starts at the height of the land or the build beside it and climbs from there. About 60 blocks further on it's as high as you painted it, even if that's a huge mountain. Anything you paint closer than that comes out lower.

So give a mountain some room. If you paint one right around your house, the house survives, but it ends up at the bottom of a deep hole.

![A mountain with a deep hole in it, where the land goes down to a house that stayed](images/house_mountain.jpg)

*There's a house at the bottom of that hole. It's fine, but the view isn't what it used to be.*

## While it works

You can keep playing while the land is made. It does up to 4096 chunks at a time, and if you restart the game halfway, it goes on where it was.

![The same place before and after: a river and a lake were added](images/live_compare.jpg)

## Undo it

**Set up > Map & edges > Undo last change** puts every block back. It remembers your last five changes. If you've built something on that ground since then, you lose it.

## Only a part

**Set up > Map & edges > Rebuild an area** makes a selected area again, even if you didn't change anything there.
