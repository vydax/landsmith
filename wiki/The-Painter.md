# The painter

![The painter with an island on the map](images/layer_biomes.png)

## What is where

**The top bar** has undo and redo, **Saves**, **3D preview**, **Cancel** and **Done**. While you're playing, Done is called **Apply**.

**The list on the left** has everything you can paint. The tabs above it switch between the Overworld, the Nether and the End (**U**). Below that:

| Part | What's in it |
|---|---|
| **Set up** | [Templates](Templates), [Images](Images), [Map & edges](Map-and-Edges) |
| **Ground** | the land itself, in four steps |
| **Sky islands** | a second map that floats above the first, with the same steps. In the Nether these are the hanging islands, in the End the islands above. **L** jumps between the two |

The four steps are **1 Terrain**, **2 Surface**, **3 Places** and **4 Underground**. The number keys 1 to 4 open them. A small dot means there is something painted there. **Show all layers** unfolds the whole list.

**The map** is in the middle.

**The panel** has the settings of what you picked, and the tools you can use for it.

## Moving around the map

| Do this | To |
|---|---|
| Wheel | zoom in and out |
| Right-drag, or hold Space and drag | move the map |
| O | show the other layers more or less strongly under this one (off, 25, 45, 70%) |

## The tools

Which tools you see depends on what you're painting. A river needs other tools than a biome.

| Tool | Key | What it does |
|---|---|---|
| [Brush](Brushes) | B | paints |
| Fill | F | fills the whole connected area with one click |
| Eraser | E | puts it back to what Minecraft would do |
| [Flatten](Terrain-Height) | G | levels the land to the height you click |
| [Raise, Lower, Smooth, Erode](Terrain-Height) | | shape the height |
| Click points | R | draws a [road](Roads) or [river](Rivers) bend by bend |
| Freehand | D | draws one by holding the mouse, or draws a [region](Regions) |
| [Find a way](Roads#let-the-road-find-its-own-way) | W | click two places and the road finds a way between them |
| Change | C | changes a road or river that is there already |
| [Select](Select-and-Copy) | S | picks an area, to change or copy all of it at once |
| [Stamp](Stamps) | M | puts down a volcano, a canyon or your own piece |
| Picker | I | takes what lies under the mouse |

All keys can be changed. See [Keys](Keys).

## Unpainted is not empty

Anything you don't paint is left to Minecraft, layer by layer. Paint only height and you get the game's own biomes on your mountains. Paint only biomes and they lie on the game's own hills. The eraser always means "back to normal", never "nothing". If you do want nothing, that's [Void](Void).

## Undo

**Ctrl+Z** and **Ctrl+Y** (undo and redo) work on everything, big steps too. A whole template, an imported image or erosion over the entire map is one step back.
