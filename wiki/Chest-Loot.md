You decide what's in the chests. That can be in one building, in one village, or everywhere in the world.

![A loot table of your own](images/loot_table.png)

## Make a table

A loot table is a list of what a chest can have in it.

1. Click **Map & edges**, then **Chest loot...**
2. Press **+ New...** and pick what to start from. That can be an empty table, one you saved before, or a copy of any table from the game or a mod.
3. Type a name at the top.
4. Press **+ Add items...** and click what you want in it. The items from your mods are in the list too.
5. Press **Back to the table** and click an item to change it.

![Adding items to a table](images/loot_add.png)

| Setting | What it does |
|---|---|
| **The top slider** | how likely a chest has this item. Every item has its own chance, whatever else is in there |
| **At least** and **At most** | how many, from 1 to 64 |
| **Enchanted** | with a random enchantment. A book becomes an enchanted book |
| **Take out** | removes the item from the table |

At the top you can see how many things a chest gets on average, in case you've been a bit too generous.

## Use it in one building or village

1. Click **Structures** or **Villages** and click the one you placed.
2. Press **Chests**.
3. Pick your table. Your own are at the top.

![Picking a table for a building](images/loot_pick.png)

If you still have to make one, **My tables...** at the bottom opens the loot screen.

## Use it in the whole world

Open the tab **The game's**. That's a list of every loot table from the game and your mods. Pick one and choose what happens with it:

| | |
|---|---|
| **As usual** | what the game or the mod puts in it |
| **Mine** | your table instead |
| **Both** | the usual loot, with yours on top of it |

![Your loot on top of the village armorer's](images/loot_games.png)

It counts for every chest that uses that table, so also for temples, villages, the carts in mineshafts and structures from mods.

To change all village chests at once, type "village" in the search box, set one of them, and press **Same for these**. Every table in the list then gets the same setting.

## Keep it or share it

**Save** keeps the table for your other worlds. It becomes a `.landloot` file in the `landsmith/loot` folder. Send that to a friend, and they only have to drop it on the painter.

## Good to know

- It isn't too late to change the loot when you're already playing. Press [J](Painting-While-Playing). It counts for every chest nobody has opened yet.
- Chests in your own buildings that already have something in them keep that, and so do dispensers.
- Potions, tipped arrows, filled maps and written books can't go in a table. If you copy a game table that has them, they're left out and the painter tells you.
- The world gets your loot as a normal data pack, so it still works if you take the mod out.
