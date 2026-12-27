Only the server needs the mod, so your players can join a painted world without it. If someone wants to open the painter there, they need it too.

## Let the server make the world

1. In the painter, save your painting under **Saves** and press **Folder** to find the `.landpaint` file.
2. Put Landsmith and Fabric API in the `mods` folder of the server.
3. Make a folder called `landsmith` next to `server.properties`, and put that one file in it.
4. Start the server, and it creates your world from the painting.

This only happens when the server creates a new world. If there's one already, it's left alone. Set another `level-name` in `server.properties` to get a new one, or [paint the world you have](Worlds-You-Already-Have#on-a-server).

A few things to know:

- To get the same land as in your preview, put the seed of your own world in `level-seed`.
- If there's more than one painting in the folder, the server takes the one with the name of the world, for example `world.landpaint`.
- If the server stops right away, read the log. It does that when the painting is damaged or when it can't tell which one you mean, so that you don't end up with the wrong world.

## Nobody can join?

That's probably Minecraft and not Landsmith. Since 26.3, a new server starts with its whitelist on, so it turns away everyone who isn't on the list. Type one of these in the server console:

| Command | What it does |
|---|---|
| `whitelist add Name` | lets that player in |
| `op Name` | makes that player an operator, who can always join and is allowed to paint |
| `whitelist off` | lets everyone in |

If only friends should come in, leave the whitelist on and add them one by one. A server you already had keeps the setting it had.

## Or bring a world you already made

You can also create the world in single player first. Copy the world folder to the server, and put Landsmith and Fabric API on it.

## Painting on a server

Operators can press **J** and paint while everyone plays. The first time, you have to tick **I have a backup** to go on, so make sure you really have one. The rest is in [Painting while playing](Painting-While-Playing). The 3D preview doesn't work on a server.

Players who aren't operators can't change anything. If they press **J**, they only get a message that says so.

![A new hill on a server, seen by a player without Landsmith](images/server_hill.jpg)

*An operator painted this hill while the server was running. The player who's looking at it doesn't have Landsmith.*

## Mods

If you painted with blocks or biomes from other mods, the server needs those mods too. Anything that's missing is replaced by something from the game itself.

## What was tested

On 27 December 2026 this was all tried on a real Fabric 26.3 server with two players, one with Landsmith and one without. The server made a new world from a painting, the operator painted while the other player watched, and that player could join, dig and build as usual. After a restart with another painting in the folder, the old world was still the same.

It hasn't been tried with a crowd yet, or with real accounts logging in. If you run a busy server, make a backup first and tell me on the [Discord](https://discord.gg/qUDbJBMBjj) how it went.
