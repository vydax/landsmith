Here you set how big your map is, what's around it and how high the land can go.

![The Map and edges panel](images/map_edges.png)

## Make the map bigger or smaller

Click **Map & edges**, then **Size**. You set the width and height separately, from 256 to 131,072 blocks a side.

![The canvas size screen](images/canvas_size.png)

| Preset | Blocks |
|---|---|
| Island | 2k × 2k |
| Region | 8k × 8k |
| Continent | 32k × 32k |
| Coastline | 32k × 8k |
| Huge | 65k × 65k |
| Largest | 131k × 131k |

**Detail** is how many blocks one painted pixel covers, from 1 to 32. A map can be 4096 pixels wide at most, so on the biggest maps your brush is a lot coarser. You won't see square blocks of 32 in the game though, because it adds small shapes of its own.

Changing the size doesn't move anything you've painted. The middle of the map is always at X 0, Z 0.

If you don't know which size to take, 2k to 8k is plenty for playing with a few friends. It takes about half an hour to walk across an 8k map.

## What lies outside

| Choice | What you get |
|---|---|
| **Vanilla** | normal Minecraft, blended into your land |
| **Ocean** | endless sea. In the Nether this is a lava sea |
| **Repeat** | your map again and again |
| **Mirror** | your map mirrored, so the edges always fit |
| **Void** | nothing at all |

**Edge blend** is how far your land runs on past the edge while it changes into what's outside. It goes up to 512 blocks, and high mountains at the edge get more room on their own. At 0 it's a hard cut.

## Other settings

| Setting | What it does |
|---|---|
| **Height limit** | no tool paints land above this Y. It starts at Y 250, which is about as high as Minecraft's own mountains |
| **Smoothness** | at 0% you keep the sharp edges of your painted pixels, at 100% hills and coasts are nicely rounded |
| **Random structures** | what the game may build on your land without asking you. See [Buildings](Buildings#random-structures) |
| **Chest loot** | what's in the chests, for the whole world or for one place. See [Chest loot](Chest-Loot) |
| **Clear painting** | starts over, for the dimension you have open |

While you're playing you'll also see **Rebuild an area** and **Undo last change** here. I explain those in [Painting while playing](Painting-While-Playing).
