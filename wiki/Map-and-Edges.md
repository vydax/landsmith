The settings that count for the whole map: how big it is, what lies around it and how high you can build.

![The Map and edges panel](images/map_edges.png)

## Make the map bigger or smaller

Click **Map & edges**, then **Size**. Width and height are separate, from 256 to 131,072 blocks a side.

![The canvas size screen](images/canvas_size.png)

| Preset | Blocks |
|---|---|
| Island | 2k × 2k |
| Region | 8k × 8k |
| Continent | 32k × 32k |
| Coastline | 32k × 8k |
| Huge | 65k × 65k |
| Largest | 131k × 131k |

**Detail** is how many blocks one painted pixel covers, from 1 to 32. A map can be 4096 pixels wide at most, so the biggest maps are painted more coarsely. The game still adds small shapes of its own, so you won't see squares.

What you painted stays put when you change the size. The middle of the map is always at X 0, Z 0.

**Which size should I take?** For playing with a few friends, 2k to 8k is plenty. Walking across an 8k map takes about half an hour.

## What lies outside

| Choice | What you get |
|---|---|
| **Vanilla** | normal Minecraft, blended into your land |
| **Ocean** | endless sea. In the Nether this is a lava sea |
| **Repeat** | your map again and again |
| **Mirror** | your map mirrored, so the edges always fit |
| **Void** | nothing at all |

**Edge blend** is how far your land runs on past the edge while it changes into what's outside, up to 512 blocks. High mountains at the edge get more room by themselves. 0 is a hard cut.

## Other settings

- **Height limit:** no tool paints land above this Y. Normal is Y 250, about as high as Minecraft's own mountains.
- **Smoothness:** 0% keeps the edges of painted pixels sharp, 100% rounds hills and coasts.
- **Random structures:** what the game may build by itself on your land. See [Buildings](Buildings#random-structures).
- **Chest loot:** decide what's in the chests, for the whole world or for one place. See [Chest loot](Chest-Loot).
- **Clear painting:** starts over, for the dimension you have open.

While you're playing there are two more: **Rebuild an area** and **Undo last change**. Those are in [Painting while playing](Painting-While-Playing).
