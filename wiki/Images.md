# Images

Got a map already? A fantasy map you drew, a height map from another program, a real place? Drop the PNG on the painter.

![The images screen](images/images.png)

## Two ways to read an image

| As | For | How it works |
|---|---|---|
| **As height** | grey height maps | black is low, white is high. You choose which Y black and white stand for |
| **As biomes** | drawn or coloured maps | every colour in the image is listed, and you choose which biome it becomes |

See-through parts of the image leave your painting as it is. The whole import is one undo step.

## Import a map with colours

1. Click **Images** in the list, then **Import a picture...** Drop your PNG on that screen.
2. Choose **As biomes**. You get a list of every colour, with how much of the image it covers.
3. Click a colour to choose its biome. **Guess all** gives every blank colour the biome that looks most like it.
4. Set blue colours to **Water**. Thin blue lines become real rivers, wide areas become lakes and sea.
5. Set the colours of roads, borders and labels to **Same as around**, so they don't end up as stripes in your land.
6. Press **Check** to see the image large, with what becomes river, lake and sea. Click a colour there to switch it between water and land.
7. Press **Import**.

## Import a height map

Choose **As height** and set the Y of black and white. The screen tells you which grey is sea level. Under **Rivers** you can have rivers added that follow the valleys: None, Few, Normal or Many.

16-bit PNGs give the smoothest land. An 8-bit image has only 256 heights.

## How big does it get?

You choose how many blocks one pixel of the image becomes, or fit it to the map. If it's larger than your map, **Grow canvas** makes the map big enough.

## Trace it by hand

After an import, press **T** in the painter. The image lies faintly over the map, so you can draw along its coasts and rivers yourself. Press T again to hide it.

## Export

Under **Export as PNG** you can save your heights as a 16-bit grey image and your biomes as a coloured one. Both load back exactly. Handy if you want to edit them in another program.

Only PNG works, up to 16,384 pixels a side.
