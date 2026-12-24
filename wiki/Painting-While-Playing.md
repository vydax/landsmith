# Painting while playing

Press **J** in a world you made with Landsmith and the painter opens again. In single player this works for the owner of the world. On a server you need to be an operator.

Land nobody has visited follows your new painting right away. On the map, explored land is shaded.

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

## Can I use it on an old world?

No. The world has to be made with Landsmith.
