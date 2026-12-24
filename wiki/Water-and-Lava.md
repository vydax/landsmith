# Water & lava

The coastline is the first thing to draw. It decides what is land, what is sea and where the lakes are.

![The Water and lava panel](images/layer_water.png)

## The four paints

| Paint | What you get |
|---|---|
| **Water** | seas and lakes, with a bed carved below sea level (Y 63) |
| **Land** | lifts the seabed out of the water. Use it to make islands |
| **Lava** | lakes and seas of lava on scorched basalt |
| **Dry** | ground below sea level that stays dry. The sea doesn't pour in |

Nothing at all is a fifth choice, but that has its own layer: [Void](Void).

## Make an island

1. Pick **Water** and use the **Fill** tool (F) to turn the whole map into sea.
2. Pick **Land** and brush the shape of your island.
3. Go to [Map & edges](Map-and-Edges) and set **Outside** to **Ocean**, so nothing pops up on the horizon.
4. Give it some shape with [Terrain height](Terrain-Height).

## Make a lake

Brush **Water** on land, or draw a hollow in the height first and fill that. For the hollow, pick **Water** and set the fill tool to **Basin**. One click pours water into all the connected painted ground below sea level.

## Lava in a crater

Paint **Lava** on high ground, like a crater or a hollow in a mountain, and it becomes a pool that lies level with the rim. The [volcano stamp](Stamps) makes a crater for it.

## A dry valley below sea level

Paint **Dry** on it. Leave a rim of normal land where it touches the sea.

## Tips

- Fluids from another mod work too. Paint water, then paint that fluid over it as a [ground block](Ground-Trees-and-Snow#ground-blocks).
- For the edge of the water, a beach or a cliff, see [Coasts](Coasts).
- For a stream, don't paint a thin line of water. Use [Rivers](Rivers): those run downhill.
