Players don't need the mod to play in a painted world. Only the server does. Anyone who wants to open the painter there needs it as well.

## Let the server make the world

1. In the painter, save your painting under **Saves** and press **Folder** to find the `.landpaint` file.
2. Put Landsmith and Fabric API in the `mods` folder of the server.
3. Make a folder called `landsmith` next to `server.properties`, and put that one file in it.
4. Start the server. The world it creates is your painting.

This only happens when the server creates a new world. If there's a world already, it's left alone. Set another `level-name` in `server.properties` to get a new one, or [paint the world you have](Worlds-You-Already-Have#on-a-server).

- **Same land as your preview?** Put the seed of your own world in `level-seed`.
- **More than one painting in the folder?** The one with the name of the world counts, for example `world.landpaint`.
- **The server stops right away?** Read the log. A damaged painting or an unclear choice stops it before there is a world, so you never end up with the wrong one.

## Or bring a world you already made

Create the world in single player, copy the world folder to the server, and put Landsmith and Fabric API on it.

## Painting on a server

Operators can press **J** and paint while everyone plays. The first time, tick **I have a backup** to go on. See [Painting while playing](Painting-While-Playing). The 3D preview doesn't work there.

## Mods

If you painted with blocks or biomes from other mods, the server needs those mods too. What's missing is replaced by something from the game itself.
