Decide what's in the chests: in one building, in one village, or everywhere in the world.

![A loot table of your own](images/loot_table.png)

## Make a table

A loot table is a list of what a chest can have in it.

1. Click **Map & edges**, then **Chest loot...**
2. Press **+ New...** and pick what to start from: an empty table, one you saved before, or a copy of any table of the game or a mod.
3. Type a name at the top.
4. Press **+ Add items...** and click what you want in it. Items from your mods are in the list too.
5. Press **Back to the table** and click an item to change it.

![Adding items to a table](images/loot_add.png)

| Setting | What it does |
|---|---|
| **The top slider** | how likely a chest has this item. Every item has its own chance, whatever else is in there |
| **At least** and **At most** | how many, from 1 to 64 |
| **Enchanted** | with a random enchantment. A book becomes an enchanted book |
| **Take out** | removes the item from the table |

At the top it says how many things a chest gets on average, so you can see if it's too generous.

## Use it in one building or village

1. Click **Structures** or **Villages** and click the one you placed.
2. Press **Chests**.
3. Pick your table. Your own are at the top.

![Picking a table for a building](images/loot_pick.png)

**My tables...** at the bottom opens the loot screen from here.

## Use it in the whole world

Open the tab **The game's**. That's every loot table of the game and your mods. Pick one, then choose:

| | |
|---|---|
| **As usual** | what the game or the mod puts in it |
| **Mine** | your table instead |
| **Both** | the usual loot, with yours on top of it |

![Your loot on top of the village armorer's](images/loot_games.png)

It counts for every chest that uses that table: temples, villages, mineshaft carts, structures from mods.

**All village chests at once?** Type "village" in the search box, set one of them, and press **Same for these**. Every table in the list gets the same setting.

## Keep it or share it

**Save** keeps the table for your other worlds. It becomes a `.landloot` file in the `landsmith/loot` folder. Send it to a friend, and they can drop it on the painter.

## Good to know

- **Already playing?** You can change it with [J](Painting-While-Playing). It counts for every chest nobody has opened yet.
- **Chests in your own buildings** that already have something in them keep that. So do dispensers.
- **What can't go in a table:** potions, tipped arrows, filled maps and written books. A copy of a game table leaves those out and tells you.
- The world gets your loot as a normal data pack, so it still works if you take the mod out.
