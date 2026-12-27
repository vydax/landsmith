## Questions

**How big can a map be?**
From 256 to 131,072 blocks on each side. On the biggest ones a painted pixel covers up to 32 blocks, so you do lose some detail. See [Map & edges](Map-and-Edges).

**Do I have to paint everything?**
No, only what you care about. Minecraft fills in the rest and your land fades into it.

**Can I use it on a world I already have?**
Yes. Open the world and press **J**. Make a backup first, the painter offers to do it for you. See [Paint a world you already have](Worlds-You-Already-Have).

**What happens if I remove the mod?**
Your world still opens. Everything you've explored stays, and new chunks are plain Minecraft.

**Does it work with superflat?**
No, there's no terrain to paint in a superflat world. Default, Large Biomes and Amplified do work.

**Can I use it on a server?**
Yes, and your players don't need the mod. If they can't get in, it's probably the [whitelist](Servers#nobody-can-join), which is on for new servers since 26.3. Everything else is on the [Servers](Servers) page.

**Will there be other versions, or Forge?**
Yes, other versions and mod loaders are coming, but I want this one to be properly tested first. I don't have a date yet.

**Can I put it in a modpack or a video?**
Yes, you can use it in any CurseForge modpack, and in videos and streams. Whatever you make with it is yours. Just don't re-upload the mod somewhere else.

**Is this the WorldPainter program?**
No. That's a separate program by someone else, and Landsmith has nothing to do with it.

## Problems

**The Paint World button isn't there.**
Check that you started the Fabric profile, and that both Landsmith and Fabric API are in your `mods` folder, for Minecraft 26.3. See [Installing](Installing).

**My brush does nothing.**
It's usually one of these:
- Something is still selected. Press **Esc**.
- There's a [paint limit](Limits-and-Symmetry) on. Press **J**, then **Clear limits**.
- You're on the wrong level. Press **L** to switch between the ground and the sky islands.

**My world looks nothing like my painting.**
Look at the seed and the world type first. The type has to be Default, Large Biomes or Amplified.

**My village isn't there.**
It needs flat, dry ground, and about 200 blocks of room on a sky island. Also check that **Generate Structures** is on in the world options.

**The painter says a mod is not installed.**
The painting was made with that mod. You can go on without it, and you'll get the closest things from the game instead. See [Other mods](Other-Mods#taking-a-mod-out-later).

**The buildings I placed are missing.**
Turn on **Generate Structures** when you create the world. If that's off, Minecraft doesn't build anything at all.

**There are no temples or outposts on my land.**
That's the normal setting. If you want them, set **Random structures** to **All** in [Map & edges](Map-and-Edges).

**I changed the painting and the land stayed the same.**
You'd already explored that land. Press **Apply** and choose **Rebuild changes**. See [Painting while playing](Painting-While-Playing).

**I changed the dragon arena and the fight is the same.**
Somebody had already been to the End. The new pillars come when you call the dragon back with four end crystals. See [Dragon arena](Dragon-Arena#fight-it-again).

**My road stops at the water.**
Its style has **Bridges** on **None**. You can change that under **Edit style**. If it stops at a lava river, that's how it's supposed to work.

**The 3D preview is slow.**
Set **Quality** to **Low**, or pick a smaller **Area**.

**My share code won't load.**
It's probably not complete, because chat apps often cut off long texts. Send it as a text file, or send the `.landpaint` file.

**The game warns about experimental settings.**
That's because of a [biome you made](Custom-Biomes). You can go on.

## Still stuck, or found a bug?

Come to the [Landsmith Discord](https://discord.gg/qUDbJBMBjj). Tell me what you were doing, your seed and coordinates, and which other mods you use, and add the log or crash report if there is one. That makes it a lot easier to find out what went wrong.
