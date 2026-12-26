If you already have a map, use that. It can be a fantasy map you drew, a height map from another program or a map of a real place, as long as it's a PNG. Drop it on the painter and it opens this screen:

![The images screen](images/images.png)

## Two ways to read an image

| As | For | How it works |
|---|---|---|
| **As height** | grey height maps | black is low, white is high. You choose which Y black and white stand for |
| **As biomes** | drawn or coloured maps | every colour in the image is listed, and you choose which biome it becomes |

See-through parts of the image leave your painting alone. Importing is one step, so one undo takes all of it back.

## Import a map with colours

1. Click **Images** in the list, then **Import a picture...** and drop your PNG on that screen.
2. Choose **As biomes**. You get a list of all the colours, with how much of the image each one covers.
3. Click a colour to choose its biome. **Guess all** fills in the ones you haven't done yet with the biome that looks most like that colour.
4. Set the blue colours to **Water**. Thin blue lines turn into real rivers, and the wide parts become lakes and sea.
5. Set roads, borders and labels to **Same as around**, or you'll find them back as stripes in your land.
6. Press **Check** to see the image large, with what's going to be river, lake and sea. If it got one wrong, click that colour to switch it between water and land.
7. Press **Import**.

## Import a height map

Choose **As height** and set which Y black and white stand for. The screen tells you which grey is sea level. If you also want rivers that follow the valleys, set **Rivers** to Few, Normal or Many instead of None.

You'll get the smoothest land from a 16-bit PNG. An 8-bit one only has 256 heights in it.

## How big does it get?

You choose how many blocks one pixel of the image becomes, or you fit it to the map. If the image ends up larger than your map, **Grow canvas** makes the map big enough for it.

## Trace it by hand

If you'd rather draw it yourself, press **T** in the painter after an import. The image shows up faintly over the map and you follow its coasts and rivers. Press T again to hide it.

## Export

Under **Export as PNG** you can save your heights as a 16-bit grey image and your biomes as a coloured one. That's handy if you want to edit them in another program, because both load back in exactly as they were.

It only works with PNG files, up to 16,384 pixels a side.
