## Questions

**How big can a map be?**
From 256 to 131,072 blocks on each side. On the biggest ones a painted pixel covers up to 32 blocks, so you lose some detail. See [Map & edges](Map-and-Edges).

**Do I have to paint everything?**
No. Minecraft fills in whatever you skip, and your land fades into it.

**Can I use it on a world I already have?**
Yes. Open the world and press **J**. Make a backup first, the painter offers to do it for you. See [Paint a world you already have](Worlds-You-Already-Have).

**What happens if I remove the mod?**
Your world still opens. Everything you've explored stays, and new chunks are plain Minecraft.

**Does it work with superflat?**
No, there's no terrain to paint. Default, Large Biomes and Amplified work.

**Can I use it on a server?**
Yes, and the players don't need the mod. See [Servers](Servers).

**Will there be other versions, or Forge?**
Yes, other versions and mod loaders are coming. I want this one to be properly tested first. There's no date yet.

**Can I put it in a modpack or a video?**
Yes, in any CurseForge modpack, and in videos and streams. Whatever you make with it is yours. Just don't re-upload the mod somewhere else.

**Is this the WorldPainter program?**
No. That's a separate program by someone else, and Landsmith has nothing to do with it.

## Problems

**The Paint World button isn't there.**
Check that you started the Fabric profile, and that both Landsmith and Fabric API are in your `mods` folder, for Minecraft 26.3. See [Installing](Installing).

**The game won't start and mentions `cozyworldpainter`.**
That's the old version of this mod. Take that jar out of your `mods` folder.

**My brush does nothing.**
- Is something selected? Press **Esc**.
- Is there a [paint limit](Limits-and-Symmetry) on? Press **J**, then **Clear limits**.
- Are you on the right level? Press **L** to switch between the ground and the sky islands.

**My world looks nothing like my painting.**
Look at the seed and the world type first. If you use ReTerraForged, that's why: it takes over the whole generator. See [Other mods](Other-Mods).

**My village isn't there.**
It needs flat, dry ground, and about 200 blocks of room on a sky island. Also check that **Generate Structures** is on in the world options.

**The painter says a mod is not installed.**
The painting was made with that mod. You can go on, and the closest things of the game take its place. See [Other mods](Other-Mods#taking-a-mod-out-later).

**The buildings I placed are missing.**
Turn on **Generate Structures** when you create the world. With that off, Minecraft builds nothing at all.

**There are no temples or outposts on my land.**
That's the normal setting. Set **Random structures** to **All** in [Map & edges](Map-and-Edges).

**I changed the painting and the land stayed the same.**
That land was already explored. Press **Apply** and choose **Rebuild changes**. See [Painting while playing](Painting-While-Playing).

**I changed the dragon arena and the fight is the same.**
Somebody was already in the End. The new pillars come when you call the dragon back with four end crystals. See [Dragon arena](Dragon-Arena#fight-it-again).

**My road stops at the water.**
Its style has **Bridges** on **None**. Change that under **Edit style**. A road also stops at a lava river.

**The 3D preview is slow.**
Set **Quality** to **Low**, or pick a smaller **Area**.

**My share code won't load.**
It has to be complete. Chat apps often cut off long texts. Send it as a text file, or send the `.landpaint` file.

**The game warns about experimental settings.**
That's because of a [biome you made](Custom-Biomes). You can go on.

## Still stuck, or found a bug?

Come to the [Landsmith Discord](https://discord.gg/qUDbJBMBjj). It helps to know what you were doing, your seed and coordinates, and which other mods you use. Add the log or crash report if there is one.
