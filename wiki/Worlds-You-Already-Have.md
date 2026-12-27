You can also paint a world that was made without Landsmith, even one you've been playing in for years. Nothing in it changes until you paint something and apply it. The land you've explored stays as it is, unless you choose to rebuild it.

![The same place in a world made without Landsmith, before and after: a mountain with cherry trees and a lake were painted, the house stayed](images/wild_compare.jpg)

> **Make a backup first.** Painting can mess up a world. Land you rebuild is replaced, and what stood on it can be lost.

## Start

1. Open the world and press **J**. You get a warning first.

   ![The warning in a world made without Landsmith](images/wild_warning.png)

2. Choose the **Canvas** with **<** and **>**. That's how much of the world you can paint, around X 0, Z 0, and below it you see how much of your explored land it covers. If you make it bigger, your brush gets coarser.
3. Click **Back up and continue**. The world closes, Minecraft packs all of it into its `backups` folder, and the world opens again. If it's a big world this can take a while. After that the painter opens.

It only has to close and open like this once per world. If you really don't want a backup, click **Continue without a backup** twice.

## Paint

You start with an empty canvas, so you see your own world from above.

![Explored land on the canvas](images/wild_canvas.png)

**Raise**, **Lower**, **Flatten** and **Smooth** start from the ground that's already there, and so do stamps. When you point at land you haven't painted, the bottom of the map tells you how high it is. Everything else works like it does in any other world.

When you press **Apply**, land nobody has visited follows the painting. For the land you've explored, you choose to keep it or rebuild it. How that works is in [Painting while playing](Painting-While-Playing#explored-land), and so is how to undo your last five changes.

![The plan before anything is rebuilt](images/wild_plan.png)

At the edge of your paint, the new land slopes over into the ground around it, and down to any buildings that stay. That slope needs some room. A hill of 45 blocks only gets its full height if the top is about 60 blocks away from a house you're keeping, so don't paint your mountain right against the kitchen window.

## On a server

1. Copy the world folder somewhere safe.
2. Press **J** as an operator, tick **I have a backup** and press **Make it ready**.
3. Restart the server and press **J** again.

## Good to know

- Some land has another shape than the game would make now, because it's from before Minecraft 1.18 or from a terrain mod you took out. If you rebuild it, it keeps its old heights, but the caves, trees and biomes in it are new.
- You can't paint superflat and debug worlds, or other worlds without normal land. The screen tells you why it won't open.
- **Leave builds alone** protects what you built, but it can't recognise a build that's made only of dirt or plain logs. So check the plan before you press **Rebuild**.
