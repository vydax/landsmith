You can paint a world that was made without Landsmith, also one you've played in for years. Nothing in it changes until you paint something and apply it. Land you've explored stays as it is, unless you choose to rebuild it.

![The same place in a world made without Landsmith, before and after: a mountain with cherry trees and a lake were painted, the house stayed](images/wild_compare.jpg)

> **Make a backup first.** Painting can mess up a world. Land you rebuild is replaced, and what stood on it can be lost.

## Start

1. Open the world and press **J**. A warning comes first.

   ![The warning in a world made without Landsmith](images/wild_warning.png)

2. Choose the **Canvas** with **<** and **>**: how much of the world you can paint, around X 0, Z 0. Below it you see how much of your explored land it covers. A bigger canvas means coarser paint.
3. Click **Back up and continue**. The world closes, Minecraft packs all of it into its `backups` folder, and the world opens again. With a big world that takes a while. The painter follows by itself.

This closing and opening happens only once per world. Rather not have a backup? Click **Continue without a backup** twice.

## Paint

The canvas is empty, so you see your own world from above.

![Explored land on the canvas](images/wild_canvas.png)

**Raise**, **Lower**, **Flatten** and **Smooth** start from the ground that's already there. The rest works like in any other world.

When you press **Apply**, land nobody has visited follows the painting. For explored land you choose: keep it, or rebuild it. That's explained in [Painting while playing](Painting-While-Playing#explored-land), and you can undo your last five changes there.

![The plan before anything is rebuilt](images/wild_plan.png)

Where your paint ends, the new land slopes over into the ground around it, and down to buildings that stay.

## On a server

1. Copy the world folder somewhere safe.
2. Press **J** as an operator, tick **I have a backup** and press **Make it ready**.
3. Restart the server and press **J** again.

## Good to know

- **Old worlds:** land from before Minecraft 1.18, or from a terrain mod you took out, has another shape than the game makes now. If you rebuild it, it keeps its old heights. The caves, trees and biomes in it are new.
- **It won't open?** Superflat and debug worlds can't be painted, and neither can other worlds without normal land. The screen tells you why.
- **Leave builds alone** protects what you built, but it can't recognise a build that's made only of dirt or plain logs. Check the plan before you press **Rebuild**.
