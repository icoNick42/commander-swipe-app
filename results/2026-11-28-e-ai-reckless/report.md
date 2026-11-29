# Sim report: 2026-11-28-e-ai-reckless

AI profile test (Nick, Nov 28): sim games run ~13 rounds vs ~9 in real games (Playgroup). Same tables as 2026-11-28-e-ai-default; only the Forge AI profile differs (Reckless here).

Made 2026-11-29 04:09. 100 of 100 batches in. Forge AI pilots every deck; read the numbers as "played by a mediocre bot": best for mana, curve and version-vs-version tests.

## Decks

| Deck | Games | Win rate (95% range) | vs. baseline | Mulligan | Missed land drops | Lands t5 | Screw | Cmdr turn | Cmdr never | Damage dealt |
|---|---|---|---|---|---|---|---|---|---|---|
| zurgo | 100 | 30% (22%-40%) | baseline | 25% | 1.7 | 4.3 | 22% | 5.5 | 10% | 40 |
| nelly | 100 | 38% (29%-48%) | +8 pts (-6 to +22) | 7% | 1.3 | 4.3 | 15% | 5.2 | 10% | 53 |
| zimone | 100 | 23% (16%-32%) | -7 pts (-18 to +4) | 26% | 1.3 | 4.7 | 11% | 4.7 | 1% | 34 |
| tyvar-main | 100 | 15% (9%-23%) | -15 pts (-25 to -5) | 14% | 2.1 | 4.1 | 32% | 5.0 | 1% | 1973 |

A difference whose range includes 0 isn't one the sims can see yet. Draws and timeouts count as games not won. Paired jobs compare game by game (same seeds, opponents and seats).

## nelly: the swapped cards

| In | Used | Win rate when used | when not | First turn | AI flag |
|---|---|---|---|---|---|
| Agrus Kos, Spirit of Justice | 25% | 48% | 35% | 7.4 |  |
| Alexios, Deimos of Kosmos | 23% | 61% | 31% | 8.0 |  |
| Alliance of Arms | 0% | - | 38% | - | all |
| Ancient Tomb | 31% | 55% | 30% | - | random |
| Angel's Grace | 10% | 20% | 40% | 9.6 |  |
| Angel's Trumpet | 0% | - | 38% | - | all |
| Arena of Glory | 24% | 50% | 34% | - |  |
| Authority of the Consuls | 25% | 64% | 29% | 6.0 |  |
| Boros Charm | 17% | 41% | 37% | 8.6 |  |
| Boros Signet | 23% | 35% | 39% | 6.0 |  |
| Bothersome Quasit | 24% | 38% | 38% | 7.8 |  |
| Combat Calligrapher | 25% | 40% | 37% | 7.8 |  |
| Coveted Jewel | 10% | 50% | 37% | 8.9 |  |
| Crawlspace | 15% | 33% | 39% | 8.1 |  |
| Crescendo of War | 17% | 29% | 40% | 8.7 | random |
| Crystal Barricade | 16% | 25% | 40% | 7.6 |  |
| Delney, Streetwise Lookout | 22% | 41% | 37% | 7.0 |  |
| Descent into Avernus | 15% | 7% | 44% | 8.9 |  |
| Disrupt Decorum | 19% | 47% | 36% | 6.6 |  |
| Dolmen Gate | 19% | 42% | 37% | 6.1 |  |
| Duelist's Heritage | 13% | 46% | 37% | 8.8 |  |
| Elegant Parlor | 26% | 42% | 36% | - |  |
| False Orders | 0% | - | 38% | - | all |
| Fellwar Stone | 25% | 40% | 37% | 6.8 |  |
| Firemane Commando | 22% | 27% | 41% | 6.3 |  |
| Flumph | 19% | 32% | 40% | 5.7 |  |
| Forbidden Orchard | 28% | 39% | 38% | - |  |
| Ghostly Prison | 21% | 33% | 39% | 7.8 |  |
| Gisela, Blade of Goldnight | 24% | 54% | 33% | 8.8 |  |
| Goblin Spymaster | 15% | 33% | 39% | 7.9 |  |
| Grenzo, Havoc Raiser | 28% | 43% | 36% | 7.9 |  |
| Hot Pursuit | 12% | 58% | 35% | 8.3 | random |
| Infinite Hourglass | 15% | 40% | 38% | 9.3 | random |
| Insurrection | 1% | 100% | 37% | 10.0 |  |
| Iroas, God of Victory | 17% | 29% | 40% | 6.8 |  |
| Kazuul, Tyrant of the Cliffs | 26% | 42% | 36% | 7.7 |  |
| Khârn the Betrayer | 23% | 26% | 42% | 8.2 |  |
| Kratos, God of War | 18% | 56% | 34% | 8.4 |  |
| Land Tax | 21% | 48% | 35% | 6.2 |  |
| Life of the Party | 28% | 64% | 28% | 8.5 |  |
| Master Warcraft | 0% | - | 38% | - | all |
| Master of Ceremonies | 19% | 47% | 36% | 8.2 |  |
| Maze of Ith | 15% | 33% | 39% | - | random |
| Mithril Coat | 33% | 39% | 37% | 6.5 |  |
| Nils, Discipline Enforcer | 25% | 44% | 36% | 6.7 |  |
| Norn's Annex | 13% | 38% | 38% | 7.0 |  |
| Rebuff the Wicked | 7% | 29% | 39% | 9.1 |  |
| Reliquary Tower | 25% | 40% | 37% | - |  |
| Reprieve | 13% | 38% | 38% | 7.1 |  |
| Rite of the Raging Storm | 19% | 68% | 31% | 8.2 | random |
| Rogue's Passage | 32% | 38% | 38% | - |  |
| Scrawling Crawler | 19% | 63% | 32% | 5.4 |  |
| Smothering Tithe | 25% | 40% | 37% | 8.0 |  |
| Spectacular Showdown | 24% | 50% | 34% | 7.8 |  |
| Sunbillow Verge | 21% | 62% | 32% | - |  |
| Suture Priest | 22% | 50% | 35% | 7.1 |  |
| Swiftfoot Boots | 22% | 45% | 36% | 6.5 |  |
| Take the Bait | 0% | - | 38% | - |  |
| Tempt with Vengeance | 26% | 50% | 34% | 7.4 |  |
| Teyo, Geometric Tactician | 13% | 31% | 39% | 8.2 | random |
| Thought Vessel | 19% | 47% | 36% | 8.4 |  |
| War Room | 28% | 46% | 35% | - | noncmd |
| Windborn Muse | 17% | 41% | 37% | 8.5 |  |
| Yes Man, Personal Securitron | 21% | 38% | 38% | 8.1 |  |

Out: Adeline, Resplendent Cathar, Ainok Strike Leader, Anim Pakal, Thousandth Moon, Ashnod's Altar, Badlands, Bastion of Remembrance, Black Market, Black Market Connections, Blade of Selves, Blood Artist, Blood Crypt, Bloodstained Mire, Brimaz, King of Oreskos, Caesar, Legion's Emperor, Carrion Feeder, Cathars' Crusade, Crowded Crypt, Dalkovan Encampment, Dark Prophecy, Dawn Charm, Deadly Dispute, Deathgreeter, Duty Beyond Death, Elas il-Kor, Sadistic Pilgrim, Elenda, the Dusk Rose, Endless Foot Assault, Enduring Innocence, Flooded Strand, Goblin Bombardment, Godless Shrine, Grim Hireling, Gut, True Soul Zealot, Impact Tremors, Indulge, Infantry Shield, Jadar, Ghoulcaller of Nephalia, Lightning Greaves, Luxury Suite, Mace of the Valiant, Mahadi, Emporium Master, Marsh Flats, Mentor of the Meek, Ocelot Pride, Ophiomancer, Phyrexian Altar, Phyrexian Tower, Pitiless Plunderer, Polluted Delta, Professional Face-Breaker, Redoubled Stormsinger, Ruinous Ultimatum, Scalding Tarn, Scrubland, Sephiroth, Fabled SOLDIER, Shinka, the Bloodsoaked Keep, Skullclamp, Soul Warden, Soul's Attendant, Spirit Mantle, Stadium Headliner, Staff of the Storyteller, Swamp, Takenuma, Abandoned Mire, Talisman of Hierarchy, Talisman of Indulgence, The Masamune, True Conviction, Urborg, Tomb of Yawgmoth, Vault of Champions, Verdant Catacombs, Viscera Seer, Voice of Victory, Warleader's Call, Warren Soultrader, Windswept Heath, Woe Strider, Wooded Foothills

## zimone: the swapped cards

| In | Used | Win rate when used | when not | First turn | AI flag |
|---|---|---|---|---|---|
| Abhorrent Oculus | 16% | 44% | 19% | 9.4 |  |
| Aesi, Tyrant of Gyre Strait | 12% | 42% | 20% | 7.0 |  |
| An Offer You Can't Refuse | 21% | 29% | 22% | 6.1 |  |
| Arboreal Grazer | 26% | 35% | 19% | 6.8 |  |
| Arcane Denial | 13% | 46% | 20% | 7.5 |  |
| Birds of Paradise | 18% | 22% | 23% | 7.3 |  |
| Blightsteel Colossus | 9% | 67% | 19% | 10.4 |  |
| Boseiju, Who Endures | 36% | 39% | 14% | - |  |
| Brainstorm | 24% | 29% | 21% | 4.5 |  |
| Breeding Pool | 13% | 46% | 20% | - |  |
| Brine Elemental | 0% | - | 23% | - |  |
| Burgeoning | 25% | 24% | 23% | 5.9 |  |
| Counterspell | 13% | 31% | 22% | 8.4 |  |
| Crop Rotation | 25% | 28% | 21% | 7.2 | random |
| Crucible of Worlds | 21% | 24% | 23% | 7.8 |  |
| Dark Depths | 19% | 26% | 22% | - |  |
| Darksteel Colossus | 10% | 50% | 20% | 11.2 |  |
| Deadeye Navigator | 30% | 40% | 16% | 7.6 |  |
| Dryad of the Ilysian Grove | 31% | 26% | 22% | 7.9 |  |
| Elvish Reclaimer | 20% | 35% | 20% | 7.5 | random |
| Escape Tunnel | 21% | 29% | 22% | - |  |
| Essence Flux | 12% | 42% | 20% | 9.2 |  |
| Evolving Wilds | 21% | 19% | 24% | - |  |
| Exploration | 24% | 33% | 20% | 7.0 |  |
| Exploration Broodship | 20% | 30% | 21% | 7.0 |  |
| Fabled Passage | 16% | 38% | 20% | - |  |
| Farseek | 23% | 30% | 21% | 7.0 | random |
| Forest | 79% | 23% | 24% | - |  |
| Gaea's Cradle | 30% | 53% | 10% | - |  |
| Growth Spiral | 17% | 53% | 17% | 6.6 |  |
| Guardian Project | 22% | 45% | 17% | 8.0 |  |
| Hauntwoods Shrieker | 18% | 17% | 24% | 8.3 |  |
| Hedge Maze | 18% | 44% | 18% | - |  |
| Heroic Intervention | 13% | 54% | 18% | 9.8 |  |
| Into the Flood Maw | 19% | 32% | 21% | 7.8 |  |
| Island | 73% | 25% | 19% | - |  |
| It That Betrays | 7% | 86% | 18% | 13.7 |  |
| Koma, World-Eater | 15% | 27% | 22% | 9.2 |  |
| Kozilek, Butcher of Truth | 9% | 44% | 21% | 11.0 |  |
| Lotus Cobra | 18% | 28% | 22% | 7.6 |  |
| Mana Drain | 14% | 43% | 20% | 8.1 |  |
| Mirri's Guile | 27% | 37% | 18% | 6.9 |  |
| Misty Rainforest | 23% | 30% | 21% | - |  |
| Nature's Lore | 19% | 26% | 22% | 6.7 |  |
| Noxious Revival | 20% | 35% | 20% | 6.0 |  |
| Oboro, Palace in the Clouds | 24% | 42% | 17% | - |  |
| Omniscience | 6% | 67% | 20% | 11.5 | random |
| Prismatic Vista | 28% | 36% | 18% | - |  |
| Quirion Ranger | 0% | - | 23% | - | all |
| Rampant Growth | 23% | 39% | 18% | 6.7 |  |
| Ramunap Excavator | 19% | 37% | 20% | 8.2 |  |
| Retreat to Coralhelm | 17% | 47% | 18% | 8.6 |  |
| Rhystic Study | 19% | 37% | 20% | 7.9 |  |
| Roil Elemental | 21% | 38% | 19% | 8.1 |  |
| Sakura-Tribe Elder | 22% | 32% | 21% | 8.0 |  |
| Scroll Rack | 0% | - | 23% | - | all |
| Scroll of Fate | 25% | 36% | 19% | 7.7 |  |
| Sensei's Divining Top | 24% | 38% | 18% | 6.2 |  |
| Shifting Woodland | 30% | 37% | 17% | - |  |
| Simic Signet | 10% | 50% | 20% | 6.2 |  |
| Snap | 16% | 38% | 20% | 7.2 |  |
| Stratus Dancer | 7% | 57% | 20% | 4.7 |  |
| Sylvan Library | 0% | - | 23% | - | all |
| Talisman of Curiosity | 20% | 30% | 21% | 8.3 |  |
| Talon Gates of Madara | 19% | 32% | 21% | - |  |
| Temple of Mystery | 27% | 26% | 22% | - |  |
| Terramorphic Expanse | 19% | 21% | 23% | - |  |
| The Reality Chip | 19% | 26% | 22% | 7.4 |  |
| Three Visits | 26% | 27% | 22% | 7.7 |  |
| Tireless Provisioner | 20% | 25% | 22% | 8.2 |  |
| Tropical Island | 17% | 29% | 22% | - |  |
| Ulamog, the Infinite Gyre | 9% | 56% | 20% | 10.6 |  |
| Valgavoth's Onslaught | 15% | 40% | 20% | 7.5 |  |
| Vannifar, Evolved Enigma | 26% | 23% | 23% | 6.6 |  |
| Vesuvan Shapeshifter | 2% | 50% | 22% | 10.0 |  |
| Yavimaya, Cradle of Growth | 14% | 36% | 21% | - | random |
| Yedora, Grave Gardener | 26% | 23% | 23% | 8.8 |  |
| Zhalfirin Void | 26% | 27% | 22% | - |  |

Out: Adeline, Resplendent Cathar, Ainok Strike Leader, Anim Pakal, Thousandth Moon, Arid Mesa, Ashnod's Altar, Badlands, Bastion of Remembrance, Battle Angels of Tyr, Black Market, Black Market Connections, Blade of Selves, Blood Artist, Blood Crypt, Bloodstained Mire, Brimaz, King of Oreskos, Caesar, Legion's Emperor, Carrion Feeder, Cathars' Crusade, Crowded Crypt, Dalkovan Encampment, Dark Prophecy, Dawn Charm, Deadly Dispute, Deathgreeter, Duty Beyond Death, Eiganjo, Seat of the Empire, Elas il-Kor, Sadistic Pilgrim, Elenda, the Dusk Rose, Endless Foot Assault, Enduring Innocence, Esper Sentinel, Generous Plunderer, Goblin Bombardment, Godless Shrine, Grim Hireling, Gut, True Soul Zealot, Impact Tremors, Indulge, Infantry Shield, Jadar, Ghoulcaller of Nephalia, Luxury Suite, Mace of the Valiant, Mahadi, Emporium Master, Marsh Flats, Mentor of the Meek, Mountain, Ocelot Pride, Ophiomancer, Phyrexian Altar, Phyrexian Tower, Pitiless Plunderer, Plains, Plateau, Professional Face-Breaker, Reconnaissance, Redoubled Stormsinger, Ruinous Ultimatum, Sacred Foundry, Scrubland, Sephiroth, Fabled SOLDIER, Shinka, the Bloodsoaked Keep, Skullclamp, Soul Warden, Soul's Attendant, Spectator Seating, Spirit Mantle, Stadium Headliner, Staff of the Storyteller, Swamp, Swords to Plowshares, Takenuma, Abandoned Mire, Talisman of Conviction, Talisman of Hierarchy, Talisman of Indulgence, The Masamune, Trouble in Pairs, True Conviction, Untimely Malfunction, Urborg, Tomb of Yawgmoth, Vault of Champions, Viscera Seer, Voice of Victory, Warleader's Call, Warren Soultrader, Woe Strider

## tyvar-main: the swapped cards

| In | Used | Win rate when used | when not | First turn | AI flag |
|---|---|---|---|---|---|
| Badgermole Cub | 28% | 32% | 8% | 6.7 |  |
| Bayou | 13% | 15% | 15% | - |  |
| Beast Whisperer | 14% | 36% | 12% | 8.6 |  |
| Beast Within | 0% | - | 15% | - | all |
| Benefactor's Draught | 14% | 43% | 10% | 8.5 |  |
| Birds of Paradise | 24% | 29% | 11% | 7.0 |  |
| Black Sun's Twilight | 20% | 25% | 12% | 7.8 |  |
| Bloodthirsty Conqueror | 16% | 31% | 12% | 7.6 |  |
| Bloom Tender | 26% | 35% | 8% | 7.1 |  |
| Boseiju, Who Endures | 28% | 32% | 8% | - |  |
| Branching Evolution | 27% | 30% | 10% | 8.2 |  |
| Castle Garenbrig | 28% | 25% | 11% | - |  |
| Cavern of Souls | 24% | 12% | 16% | - |  |
| Circle of Dreams Druid | 18% | 22% | 13% | 7.8 |  |
| Copperhorn Scout | 19% | 21% | 14% | 6.1 |  |
| Craterhoof Behemoth | 23% | 39% | 8% | 9.4 |  |
| Deathcap Glade | 23% | 22% | 13% | - |  |
| Decorum Dissertation | 15% | 13% | 15% | 6.1 |  |
| Devoted Druid | 0% | - | 15% | - | all |
| Dionus, Elvish Archdruid | 18% | 17% | 15% | 8.7 |  |
| Dryad Arbor | 17% | 29% | 12% | - |  |
| Dryad of the Ilysian Grove | 21% | 33% | 10% | 7.9 |  |
| Elves of Deep Shadow | 26% | 35% | 8% | 7.9 |  |
| Elvish Archdruid | 28% | 21% | 12% | 6.4 |  |
| Elvish Mystic | 19% | 16% | 15% | 5.8 |  |
| Exploration | 21% | 24% | 13% | 6.6 |  |
| Exquisite Blood | 19% | 21% | 14% | 9.1 |  |
| Finale of Devastation | 25% | 28% | 11% | 7.2 |  |
| Forest | 61% | 18% | 10% | - |  |
| Formidable Speaker | 17% | 24% | 13% | 7.0 |  |
| Fyndhorn Elves | 28% | 14% | 15% | 6.6 |  |
| Gift of the Viper | 21% | 24% | 13% | 8.2 |  |
| Golgari Signet | 19% | 32% | 11% | 6.4 |  |
| Green Sun's Zenith | 24% | 17% | 14% | 5.2 |  |
| Gyre Sage | 24% | 33% | 9% | 7.0 |  |
| Heroic Intervention | 13% | 38% | 11% | 10.0 |  |
| Hollowmurk Siege | 0% | - | 15% | - |  |
| Horizon of Progress | 23% | 9% | 17% | - |  |
| Imp's Mischief | 0% | - | 15% | - | all |
| Incubation Druid | 26% | 27% | 11% | 6.2 |  |
| Kami of Whispered Hopes | 14% | 43% | 10% | 8.8 |  |
| Kodama of the West Tree | 22% | 23% | 13% | 7.1 |  |
| Leaf-Crowned Visionary | 16% | 44% | 10% | 7.6 | random |
| Legolas's Quick Reflexes | 20% | 35% | 10% | 8.2 |  |
| Leyline of Abundance | 15% | 40% | 11% | 9.5 |  |
| Lifecrafter's Bestiary | 22% | 27% | 12% | 8.0 | random |
| Llanowar Elves | 19% | 26% | 12% | 4.7 |  |
| Llanowar Wastes | 22% | 14% | 15% | - |  |
| Marvin, Murderous Mimic | 22% | 14% | 15% | 6.2 |  |
| Marwyn, the Nurturer | 19% | 42% | 9% | 7.3 |  |
| Nature's Lore | 17% | 41% | 10% | 6.9 |  |
| Nurturing Peatland | 20% | 25% | 12% | - |  |
| Nykthos, Shrine to Nyx | 23% | 26% | 12% | - |  |
| Overgrown Tomb | 20% | 20% | 14% | - |  |
| Ozolith, the Shattered Spire | 18% | 17% | 15% | 7.9 |  |
| Patchwork Banner | 17% | 41% | 10% | 8.4 |  |
| Phyrexian Arena | 17% | 29% | 12% | 8.4 |  |
| Power Fist | 15% | 20% | 14% | 7.3 |  |
| Priest of Titania | 22% | 27% | 12% | 7.0 |  |
| Quest for Renewal | 19% | 47% | 7% | 5.8 |  |
| Reflecting Pool | 18% | 17% | 15% | - |  |
| Rogue's Passage | 21% | 14% | 15% | - |  |
| Seedborn Muse | 16% | 31% | 12% | 8.3 |  |
| Selvala, Heart of the Wilds | 15% | 40% | 11% | 6.9 |  |
| Shifting Woodland | 21% | 19% | 14% | - |  |
| Shizo, Death's Storehouse | 17% | 41% | 10% | - |  |
| Staff of Domination | 15% | 13% | 15% | 7.0 |  |
| Sylvan Library | 1% | 0% | 15% | 4.0 | all |
| Talisman of Resilience | 16% | 19% | 14% | 7.9 |  |
| Terrasymbiosis | 20% | 30% | 11% | 9.6 |  |
| The Great Henge | 20% | 20% | 14% | 7.3 |  |
| The Ozolith | 19% | 21% | 14% | 5.5 |  |
| Thousand-Year Elixir | 17% | 12% | 16% | 7.6 |  |
| Three Tree City | 23% | 9% | 17% | - |  |
| Three Visits | 33% | 18% | 13% | 7.0 |  |
| Topiary Lecturer | 22% | 32% | 10% | 8.8 |  |
| Toski, Bearer of Secrets | 13% | 46% | 10% | 8.9 |  |
| Twilight Mire | 24% | 25% | 12% | - |  |
| Tyvar, Jubilant Brawler | 16% | 25% | 13% | 8.9 |  |
| Umbral Mantle | 18% | 39% | 10% | 8.1 |  |
| Underground Mortuary | 18% | 22% | 13% | - |  |
| Undergrowth Stadium | 16% | 25% | 13% | - |  |
| Utopia Sprawl | 0% | - | 15% | - | all |
| Vitalize | 0% | - | 15% | - | all |
| Wastewood Verge | 18% | 11% | 16% | - |  |
| Wild Growth | 0% | - | 15% | - | all |
| Wirewood Lodge | 20% | 30% | 11% | - | random |
| Woodland Cemetery | 29% | 34% | 7% | - |  |
| Yavimaya, Cradle of Growth | 15% | 7% | 16% | - | random |

Out: Adeline, Resplendent Cathar, Ainok Strike Leader, Anim Pakal, Thousandth Moon, Arid Mesa, Ashnod's Altar, Badlands, Bastion of Remembrance, Battle Angels of Tyr, Black Market, Black Market Connections, Blade of Selves, Blood Artist, Blood Crypt, Bloodstained Mire, Brimaz, King of Oreskos, Caesar, Legion's Emperor, Carrion Feeder, Cathars' Crusade, Crowded Crypt, Dalkovan Encampment, Dark Prophecy, Dawn Charm, Deadly Dispute, Deathgreeter, Duty Beyond Death, Eiganjo, Seat of the Empire, Elas il-Kor, Sadistic Pilgrim, Elenda, the Dusk Rose, Endless Foot Assault, Enduring Innocence, Esper Sentinel, Flooded Strand, Generous Plunderer, Goblin Bombardment, Godless Shrine, Grim Hireling, Gut, True Soul Zealot, Impact Tremors, Indulge, Infantry Shield, Jadar, Ghoulcaller of Nephalia, Luxury Suite, Mace of the Valiant, Mahadi, Emporium Master, Marsh Flats, Mentor of the Meek, Mountain, Ocelot Pride, Ophiomancer, Phyrexian Altar, Phyrexian Tower, Pitiless Plunderer, Plains, Plateau, Polluted Delta, Professional Face-Breaker, Reconnaissance, Redoubled Stormsinger, Ruinous Ultimatum, Sacred Foundry, Scalding Tarn, Scrubland, Sephiroth, Fabled SOLDIER, Shinka, the Bloodsoaked Keep, Skullclamp, Soul Warden, Soul's Attendant, Spectator Seating, Spirit Mantle, Stadium Headliner, Staff of the Storyteller, Swords to Plowshares, Takenuma, Abandoned Mire, Talisman of Conviction, Talisman of Hierarchy, Talisman of Indulgence, The Masamune, Trouble in Pairs, True Conviction, Untimely Malfunction, Urborg, Tomb of Yawgmoth, Vault of Champions, Viscera Seer, Voice of Victory, Warleader's Call, Warren Soultrader, Windswept Heath, Woe Strider, Wooded Foothills

## zurgo: cards

Sorted by the gap between the deck's win rate with the card used and without. Small samples swing a lot; finishers look good because they're cast when already winning.

| Card | Used | WR used | WR not | Gap | First turn | AI flag |
|---|---|---|---|---|---|---|
| Ruinous Ultimatum | 7% | 86% | 26% | +60 | 9.7 |  |
| Black Market | 18% | 61% | 23% | +38 | 9.6 |  |
| Cathars' Crusade | 18% | 61% | 23% | +38 | 7.6 |  |
| Elas il-Kor, Sadistic Pilgrim | 22% | 59% | 22% | +37 | 8.1 |  |
| Verdant Catacombs | 22% | 59% | 22% | +37 | - |  |
| Pitiless Plunderer | 17% | 59% | 24% | +35 | 8.8 |  |
| Enduring Innocence | 12% | 58% | 26% | +32 | 7.9 |  |
| Swords to Plowshares | 22% | 55% | 23% | +31 | 5.9 |  |
| Phyrexian Altar | 16% | 56% | 25% | +31 | 8.7 | random |
| Sephiroth, Fabled SOLDIER | 16% | 56% | 25% | +31 | 8.5 |  |
| True Conviction | 25% | 52% | 23% | +29 | 8.2 |  |
| Talisman of Indulgence | 15% | 53% | 26% | +27 | 7.4 |  |
| Ashnod's Altar | 24% | 50% | 24% | +26 | 9.1 |  |
| Woe Strider | 20% | 50% | 25% | +25 | 8.6 |  |
| Blood Artist | 18% | 50% | 26% | +24 | 8.1 |  |
| Infantry Shield | 25% | 48% | 24% | +24 | 6.7 |  |
| Dark Prophecy | 14% | 50% | 27% | +23 | 8.9 |  |
| Zurgo Stormrender | 90% | 32% | 10% | +22 | 5.5 |  |
| Windswept Heath | 26% | 46% | 24% | +22 | - |  |
| Elenda, the Dusk Rose | 19% | 47% | 26% | +21 | 9.1 |  |
| Lightning Greaves | 24% | 46% | 25% | +21 | 6.4 |  |
| Shinka, the Bloodsoaked Keep | 24% | 46% | 25% | +21 | - |  |
| Stadium Headliner | 17% | 47% | 27% | +21 | 6.2 |  |
| Deadly Dispute | 15% | 47% | 27% | +20 | 10.3 |  |
| Bloodstained Mire | 30% | 43% | 24% | +19 | - |  |
| Warleader's Call | 20% | 45% | 26% | +19 | 7.4 |  |
| Redoubled Stormsinger | 18% | 44% | 27% | +18 | 7.7 |  |
| Untimely Malfunction | 18% | 44% | 27% | +18 | 7.1 |  |
| Arcane Signet | 23% | 43% | 26% | +18 | 7.8 | noncmd |
| Mentor of the Meek | 23% | 43% | 26% | +18 | 8.0 |  |
| Ophiomancer | 23% | 43% | 26% | +18 | 8.0 |  |
| Staff of the Storyteller | 21% | 43% | 27% | +16 | 7.7 |  |
| Urborg, Tomb of Yawgmoth | 21% | 43% | 27% | +16 | - | random |
| Warren Soultrader | 21% | 43% | 27% | +16 | 6.7 |  |
| Duty Beyond Death | 9% | 44% | 29% | +16 | 8.3 |  |
| Ainok Strike Leader | 14% | 43% | 28% | +15 | 5.9 |  |
| Mace of the Valiant | 14% | 43% | 28% | +15 | 8.4 | random |
| Polluted Delta | 22% | 41% | 27% | +14 | - |  |
| Talisman of Hierarchy | 22% | 41% | 27% | +14 | 5.2 |  |
| Impact Tremors | 20% | 40% | 28% | +12 | 7.0 |  |
| Luxury Suite | 20% | 40% | 28% | +12 | - |  |
| Soul Warden | 20% | 40% | 28% | +12 | 6.0 |  |
| Adeline, Resplendent Cathar | 15% | 40% | 28% | +12 | 7.7 |  |
| Command Tower | 26% | 38% | 27% | +11 | - | noncmd |
| Marsh Flats | 18% | 39% | 28% | +11 | - |  |
| Trouble in Pairs | 18% | 39% | 28% | +11 | 9.8 |  |
| Black Market Connections | 21% | 38% | 28% | +10 | 8.0 |  |
| Carrion Feeder | 21% | 38% | 28% | +10 | 5.4 |  |
| Scalding Tarn | 21% | 38% | 28% | +10 | - |  |
| Arid Mesa | 24% | 38% | 28% | +10 | - |  |
| Mahadi, Emporium Master | 24% | 38% | 28% | +10 | 6.8 |  |
| Anim Pakal, Thousandth Moon | 13% | 38% | 29% | +10 | 8.9 |  |
| Vault of Champions | 27% | 37% | 27% | +10 | - |  |
| Blade of Selves | 19% | 37% | 28% | +8 | 7.6 | random |
| Brimaz, King of Oreskos | 19% | 37% | 28% | +8 | 7.1 |  |
| Endless Foot Assault | 19% | 37% | 28% | +8 | 7.2 |  |
| Deathgreeter | 22% | 36% | 28% | +8 | 6.6 |  |
| Esper Sentinel | 22% | 36% | 28% | +8 | 6.5 |  |
| Generous Plunderer | 22% | 36% | 28% | +8 | 7.1 |  |
| Bastion of Remembrance | 11% | 36% | 29% | +7 | 7.4 |  |
| Sol Ring | 11% | 36% | 29% | +7 | 4.4 |  |
| Badlands | 14% | 36% | 29% | +7 | - |  |
| Soul's Attendant | 14% | 36% | 29% | +7 | 6.3 |  |
| Caesar, Legion's Emperor | 20% | 35% | 29% | +6 | 8.0 |  |
| Talisman of Conviction | 20% | 35% | 29% | +6 | 6.8 |  |
| Dalkovan Encampment | 23% | 35% | 29% | +6 | - |  |
| Voice of Victory | 27% | 33% | 29% | +5 | 6.4 |  |
| Battle Angels of Tyr | 21% | 33% | 29% | +4 | 7.8 |  |
| Plateau | 21% | 33% | 29% | +4 | - |  |
| Grim Hireling | 18% | 33% | 29% | +4 | 7.7 |  |
| Urza's Saga | 18% | 33% | 29% | +4 | - |  |
| Wooded Foothills | 18% | 33% | 29% | +4 | - |  |
| Spirit Mantle | 28% | 32% | 29% | +3 | 6.2 |  |
| Flooded Strand | 22% | 32% | 29% | +2 | - |  |
| Eiganjo, Seat of the Empire | 19% | 32% | 30% | +2 | - |  |
| Gut, True Soul Zealot | 13% | 31% | 30% | +1 | 8.5 |  |
| Godless Shrine | 20% | 30% | 30% | +0 | - |  |
| Jadar, Ghoulcaller of Nephalia | 20% | 30% | 30% | +0 | 7.5 |  |
| Crowded Crypt | 31% | 29% | 30% | -1 | 5.7 |  |
| Dawn Charm | 14% | 29% | 30% | -2 | 9.4 |  |
| Professional Face-Breaker | 22% | 27% | 31% | -3 | 7.1 |  |
| Phyrexian Tower | 23% | 26% | 31% | -5 | - | all |
| Takenuma, Abandoned Mire | 23% | 26% | 31% | -5 | - |  |
| Ocelot Pride | 16% | 25% | 31% | -6 | 6.5 |  |
| Scrubland | 24% | 25% | 32% | -7 | - |  |
| Sacred Foundry | 21% | 24% | 32% | -8 | - |  |
| The Masamune | 20% | 20% | 32% | -12 | 7.7 |  |
| Blood Crypt | 22% | 18% | 33% | -15 | - |  |
| Skullclamp | 19% | 16% | 33% | -18 | 5.5 |  |
| Spectator Seating | 25% | 16% | 35% | -19 | - |  |
| Goblin Bombardment | 0% | - | 30% | - | - | all |
| Indulge | 0% | - | 30% | - | - |  |
| Reconnaissance | 0% | - | 30% | - | - | all |
| Viscera Seer | 0% | - | 30% | - | - | all |

Never cast or played: Goblin Bombardment, Indulge, Reconnaissance, Viscera Seer

## nelly: cards

Sorted by the gap between the deck's win rate with the card used and without. Small samples swing a lot; finishers look good because they're cast when already winning.

| Card | Used | WR used | WR not | Gap | First turn | AI flag |
|---|---|---|---|---|---|---|
| Insurrection | 1% | 100% | 37% | +63 | 10.0 |  |
| Rite of the Raging Storm | 19% | 68% | 31% | +38 | 8.2 | random |
| Life of the Party | 28% | 64% | 28% | +37 | 8.5 |  |
| Authority of the Consuls | 25% | 64% | 29% | +35 | 6.0 |  |
| Scrawling Crawler | 19% | 63% | 32% | +31 | 5.4 |  |
| Sunbillow Verge | 21% | 62% | 32% | +30 | - |  |
| Alexios, Deimos of Kosmos | 23% | 61% | 31% | +30 | 8.0 |  |
| Ancient Tomb | 31% | 55% | 30% | +24 | - | random |
| Spectator Seating | 23% | 57% | 32% | +24 | - |  |
| Hot Pursuit | 12% | 58% | 35% | +23 | 8.3 | random |
| Kratos, God of War | 18% | 56% | 34% | +21 | 8.4 |  |
| Battle Angels of Tyr | 24% | 54% | 33% | +21 | 7.5 |  |
| Gisela, Blade of Goldnight | 24% | 54% | 33% | +21 | 8.8 |  |
| Command Tower | 19% | 53% | 35% | +18 | - | noncmd |
| Tempt with Vengeance | 26% | 50% | 34% | +16 | 7.4 |  |
| Arena of Glory | 24% | 50% | 34% | +16 | - |  |
| Eiganjo, Seat of the Empire | 24% | 50% | 34% | +16 | - |  |
| Spectacular Showdown | 24% | 50% | 34% | +16 | 7.8 |  |
| Plateau | 22% | 50% | 35% | +15 | - |  |
| Suture Priest | 22% | 50% | 35% | +15 | 7.1 |  |
| Coveted Jewel | 10% | 50% | 37% | +13 | 8.9 |  |
| Agrus Kos, Spirit of Justice | 25% | 48% | 35% | +13 | 7.4 |  |
| Land Tax | 21% | 48% | 35% | +12 | 6.2 |  |
| War Room | 28% | 46% | 35% | +12 | - | noncmd |
| Disrupt Decorum | 19% | 47% | 36% | +12 | 6.6 |  |
| Master of Ceremonies | 19% | 47% | 36% | +12 | 8.2 |  |
| Thought Vessel | 19% | 47% | 36% | +12 | 8.4 |  |
| Arid Mesa | 15% | 47% | 36% | +10 | - |  |
| Swiftfoot Boots | 22% | 45% | 36% | +10 | 6.5 |  |
| Swords to Plowshares | 22% | 45% | 36% | +10 | 5.8 |  |
| Duelist's Heritage | 13% | 46% | 37% | +9 | 8.8 |  |
| Nelly Borca, Impulsive Accuser | 90% | 39% | 30% | +9 | 5.2 |  |
| Nils, Discipline Enforcer | 25% | 44% | 36% | +8 | 6.7 |  |
| Trouble in Pairs | 18% | 44% | 37% | +8 | 7.6 |  |
| Grenzo, Havoc Raiser | 28% | 43% | 36% | +7 | 7.9 |  |
| Esper Sentinel | 21% | 43% | 37% | +6 | 6.9 |  |
| Elegant Parlor | 26% | 42% | 36% | +6 | - |  |
| Kazuul, Tyrant of the Cliffs | 26% | 42% | 36% | +6 | 7.7 |  |
| Dolmen Gate | 19% | 42% | 37% | +5 | 6.1 |  |
| Boros Charm | 17% | 41% | 37% | +4 | 8.6 |  |
| Sol Ring | 17% | 41% | 37% | +4 | 5.6 |  |
| Windborn Muse | 17% | 41% | 37% | +4 | 8.5 |  |
| Arcane Signet | 22% | 41% | 37% | +4 | 5.3 | noncmd |
| Delney, Streetwise Lookout | 22% | 41% | 37% | +4 | 7.0 |  |
| Combat Calligrapher | 25% | 40% | 37% | +3 | 7.8 |  |
| Fellwar Stone | 25% | 40% | 37% | +3 | 6.8 |  |
| Reliquary Tower | 25% | 40% | 37% | +3 | - |  |
| Smothering Tithe | 25% | 40% | 37% | +3 | 8.0 |  |
| Infinite Hourglass | 15% | 40% | 38% | +2 | 9.3 | random |
| Mithril Coat | 33% | 39% | 37% | +2 | 6.5 |  |
| Forbidden Orchard | 28% | 39% | 38% | +2 | - |  |
| Sacred Foundry | 18% | 39% | 38% | +1 | - |  |
| Generous Plunderer | 26% | 38% | 38% | +1 | 5.9 |  |
| Norn's Annex | 13% | 38% | 38% | +1 | 7.0 |  |
| Reprieve | 13% | 38% | 38% | +1 | 7.1 |  |
| Urza's Saga | 13% | 38% | 38% | +1 | - |  |
| Yes Man, Personal Securitron | 21% | 38% | 38% | +0 | 8.1 |  |
| Bothersome Quasit | 24% | 38% | 38% | -1 | 7.8 |  |
| Rogue's Passage | 32% | 38% | 38% | -1 | - |  |
| Boros Signet | 23% | 35% | 39% | -4 | 6.0 |  |
| Crawlspace | 15% | 33% | 39% | -5 | 8.1 |  |
| Goblin Spymaster | 15% | 33% | 39% | -5 | 7.9 |  |
| Maze of Ith | 15% | 33% | 39% | -5 | - | random |
| Ghostly Prison | 21% | 33% | 39% | -6 | 7.8 |  |
| Flumph | 19% | 32% | 40% | -8 | 5.7 |  |
| Teyo, Geometric Tactician | 13% | 31% | 39% | -8 | 8.2 | random |
| Rebuff the Wicked | 7% | 29% | 39% | -10 | 9.1 |  |
| Crescendo of War | 17% | 29% | 40% | -10 | 8.7 | random |
| Iroas, God of Victory | 17% | 29% | 40% | -10 | 6.8 |  |
| Firemane Commando | 22% | 27% | 41% | -14 | 6.3 |  |
| Talisman of Conviction | 26% | 27% | 42% | -15 | 6.5 |  |
| Khârn the Betrayer | 23% | 26% | 42% | -15 | 8.2 |  |
| Crystal Barricade | 16% | 25% | 40% | -15 | 7.6 |  |
| Angel's Grace | 10% | 20% | 40% | -20 | 9.6 |  |
| Untimely Malfunction | 27% | 19% | 45% | -27 | 6.3 |  |
| Descent into Avernus | 15% | 7% | 44% | -37 | 8.9 |  |
| Alliance of Arms | 0% | - | 38% | - | - | all |
| Angel's Trumpet | 0% | - | 38% | - | - | all |
| False Orders | 0% | - | 38% | - | - | all |
| Master Warcraft | 0% | - | 38% | - | - | all |
| Reconnaissance | 0% | - | 38% | - | - | all |
| Take the Bait | 0% | - | 38% | - | - |  |

Never cast or played: Alliance of Arms, Angel's Trumpet, False Orders, Master Warcraft, Reconnaissance, Take the Bait

## zimone: cards

Sorted by the gap between the deck's win rate with the card used and without. Small samples swing a lot; finishers look good because they're cast when already winning.

| Card | Used | WR used | WR not | Gap | First turn | AI flag |
|---|---|---|---|---|---|---|
| It That Betrays | 7% | 86% | 18% | +67 | 13.7 |  |
| Blightsteel Colossus | 9% | 67% | 19% | +48 | 10.4 |  |
| Omniscience | 6% | 67% | 20% | +46 | 11.5 | random |
| Gaea's Cradle | 30% | 53% | 10% | +43 | - |  |
| Stratus Dancer | 7% | 57% | 20% | +37 | 4.7 |  |
| Growth Spiral | 17% | 53% | 17% | +36 | 6.6 |  |
| Ulamog, the Infinite Gyre | 9% | 56% | 20% | +36 | 10.6 |  |
| Heroic Intervention | 13% | 54% | 18% | +35 | 9.8 |  |
| Darksteel Colossus | 10% | 50% | 20% | +30 | 11.2 |  |
| Simic Signet | 10% | 50% | 20% | +30 | 6.2 |  |
| Retreat to Coralhelm | 17% | 47% | 18% | +29 | 8.6 |  |
| Guardian Project | 22% | 45% | 17% | +29 | 8.0 |  |
| Vesuvan Shapeshifter | 2% | 50% | 22% | +28 | 10.0 |  |
| Arcane Denial | 13% | 46% | 20% | +27 | 7.5 |  |
| Breeding Pool | 13% | 46% | 20% | +27 | - |  |
| Hedge Maze | 18% | 44% | 18% | +26 | - |  |
| Boseiju, Who Endures | 36% | 39% | 14% | +25 | - |  |
| Abhorrent Oculus | 16% | 44% | 19% | +25 | 9.4 |  |
| Oboro, Palace in the Clouds | 24% | 42% | 17% | +25 | - |  |
| Deadeye Navigator | 30% | 40% | 16% | +24 | 7.6 |  |
| Kozilek, Butcher of Truth | 9% | 44% | 21% | +24 | 11.0 |  |
| Zimone, Mystery Unraveler | 99% | 23% | 0% | +23 | 4.7 |  |
| Mana Drain | 14% | 43% | 20% | +23 | 8.1 |  |
| Aesi, Tyrant of Gyre Strait | 12% | 42% | 20% | +21 | 7.0 |  |
| Essence Flux | 12% | 42% | 20% | +21 | 9.2 |  |
| Arcane Signet | 23% | 39% | 18% | +21 | 6.8 | noncmd |
| Rampant Growth | 23% | 39% | 18% | +21 | 6.7 |  |
| Valgavoth's Onslaught | 15% | 40% | 20% | +20 | 7.5 |  |
| Shifting Woodland | 30% | 37% | 17% | +20 | - |  |
| Mirri's Guile | 27% | 37% | 18% | +19 | 6.9 |  |
| Roil Elemental | 21% | 38% | 19% | +19 | 8.1 |  |
| Sensei's Divining Top | 24% | 38% | 18% | +19 | 6.2 |  |
| Prismatic Vista | 28% | 36% | 18% | +18 | - |  |
| Scroll of Fate | 25% | 36% | 19% | +17 | 7.7 |  |
| Fabled Passage | 16% | 38% | 20% | +17 | - |  |
| Scalding Tarn | 16% | 38% | 20% | +17 | - |  |
| Snap | 16% | 38% | 20% | +17 | 7.2 |  |
| Ramunap Excavator | 19% | 37% | 20% | +17 | 8.2 |  |
| Rhystic Study | 19% | 37% | 20% | +17 | 7.9 |  |
| Arboreal Grazer | 26% | 35% | 19% | +16 | 6.8 |  |
| Elvish Reclaimer | 20% | 35% | 20% | +15 | 7.5 | random |
| Noxious Revival | 20% | 35% | 20% | +15 | 6.0 |  |
| Yavimaya, Cradle of Growth | 14% | 36% | 21% | +15 | - | random |
| Exploration | 24% | 33% | 20% | +14 | 7.0 |  |
| Windswept Heath | 18% | 33% | 21% | +13 | - |  |
| Sakura-Tribe Elder | 22% | 32% | 21% | +11 | 8.0 |  |
| Into the Flood Maw | 19% | 32% | 21% | +11 | 7.8 |  |
| Talon Gates of Madara | 19% | 32% | 21% | +11 | - |  |
| Command Tower | 26% | 31% | 20% | +10 | - | noncmd |
| Urza's Saga | 16% | 31% | 21% | +10 | - |  |
| Farseek | 23% | 30% | 21% | +10 | 7.0 | random |
| Misty Rainforest | 23% | 30% | 21% | +10 | - |  |
| Counterspell | 13% | 31% | 22% | +9 | 8.4 |  |
| Exploration Broodship | 20% | 30% | 21% | +9 | 7.0 |  |
| Talisman of Curiosity | 20% | 30% | 21% | +9 | 8.3 |  |
| Brainstorm | 24% | 29% | 21% | +8 | 4.5 |  |
| Tropical Island | 17% | 29% | 22% | +8 | - |  |
| An Offer You Can't Refuse | 21% | 29% | 22% | +7 | 6.1 |  |
| Escape Tunnel | 21% | 29% | 22% | +7 | - |  |
| Crop Rotation | 25% | 28% | 21% | +7 | 7.2 | random |
| Wooded Foothills | 25% | 28% | 21% | +7 | - |  |
| Lotus Cobra | 18% | 28% | 22% | +6 | 7.6 |  |
| Three Visits | 26% | 27% | 22% | +5 | 7.7 |  |
| Zhalfirin Void | 26% | 27% | 22% | +5 | - |  |
| Koma, World-Eater | 15% | 27% | 22% | +4 | 9.2 |  |
| Dark Depths | 19% | 26% | 22% | +4 | - |  |
| Nature's Lore | 19% | 26% | 22% | +4 | 6.7 |  |
| The Reality Chip | 19% | 26% | 22% | +4 | 7.4 |  |
| Dryad of the Ilysian Grove | 31% | 26% | 22% | +4 | 7.9 |  |
| Lightning Greaves | 31% | 26% | 22% | +4 | 7.7 |  |
| Flooded Strand | 23% | 26% | 22% | +4 | - |  |
| Temple of Mystery | 27% | 26% | 22% | +4 | - |  |
| Verdant Catacombs | 27% | 26% | 22% | +4 | - |  |
| Tireless Provisioner | 20% | 25% | 22% | +2 | 8.2 |  |
| Burgeoning | 25% | 24% | 23% | +1 | 5.9 |  |
| Crucible of Worlds | 21% | 24% | 23% | +1 | 7.8 |  |
| Sol Ring | 17% | 24% | 23% | +1 | 6.7 |  |
| Vannifar, Evolved Enigma | 26% | 23% | 23% | +0 | 6.6 |  |
| Yedora, Grave Gardener | 26% | 23% | 23% | +0 | 8.8 |  |
| Birds of Paradise | 18% | 22% | 23% | -1 | 7.3 |  |
| Polluted Delta | 23% | 22% | 23% | -2 | - |  |
| Terramorphic Expanse | 19% | 21% | 23% | -2 | - |  |
| Evolving Wilds | 21% | 19% | 24% | -5 | - |  |
| Hauntwoods Shrieker | 18% | 17% | 24% | -8 | 8.3 |  |
| Brine Elemental | 0% | - | 23% | - | - |  |
| Quirion Ranger | 0% | - | 23% | - | - | all |
| Scroll Rack | 0% | - | 23% | - | - | all |
| Sylvan Library | 0% | - | 23% | - | - | all |

Never cast or played: Brine Elemental, Quirion Ranger, Scroll Rack, Sylvan Library

## tyvar-main: cards

Sorted by the gap between the deck's win rate with the card used and without. Small samples swing a lot; finishers look good because they're cast when already winning.

| Card | Used | WR used | WR not | Gap | First turn | AI flag |
|---|---|---|---|---|---|---|
| Quest for Renewal | 19% | 47% | 7% | +40 | 5.8 |  |
| Toski, Bearer of Secrets | 13% | 46% | 10% | +36 | 8.9 |  |
| Leaf-Crowned Visionary | 16% | 44% | 10% | +34 | 7.6 | random |
| Marwyn, the Nurturer | 19% | 42% | 9% | +33 | 7.3 |  |
| Benefactor's Draught | 14% | 43% | 10% | +32 | 8.5 |  |
| Kami of Whispered Hopes | 14% | 43% | 10% | +32 | 8.8 |  |
| Nature's Lore | 17% | 41% | 10% | +32 | 6.9 |  |
| Patchwork Banner | 17% | 41% | 10% | +32 | 8.4 |  |
| Shizo, Death's Storehouse | 17% | 41% | 10% | +32 | - |  |
| Craterhoof Behemoth | 23% | 39% | 8% | +31 | 9.4 |  |
| Leyline of Abundance | 15% | 40% | 11% | +29 | 9.5 |  |
| Selvala, Heart of the Wilds | 15% | 40% | 11% | +29 | 6.9 |  |
| Umbral Mantle | 18% | 39% | 10% | +29 | 8.1 |  |
| Woodland Cemetery | 29% | 34% | 7% | +27 | - |  |
| Heroic Intervention | 13% | 38% | 11% | +27 | 10.0 |  |
| Bloom Tender | 26% | 35% | 8% | +27 | 7.1 |  |
| Elves of Deep Shadow | 26% | 35% | 8% | +27 | 7.9 |  |
| Legolas's Quick Reflexes | 20% | 35% | 10% | +25 | 8.2 |  |
| Gyre Sage | 24% | 33% | 9% | +24 | 7.0 |  |
| Beast Whisperer | 14% | 36% | 12% | +24 | 8.6 |  |
| Badgermole Cub | 28% | 32% | 8% | +24 | 6.7 |  |
| Boseiju, Who Endures | 28% | 32% | 8% | +24 | - |  |
| Dryad of the Ilysian Grove | 21% | 33% | 10% | +23 | 7.9 |  |
| Topiary Lecturer | 22% | 32% | 10% | +22 | 8.8 |  |
| Command Tower | 19% | 32% | 11% | +20 | - | noncmd |
| Golgari Signet | 19% | 32% | 11% | +20 | 6.4 |  |
| Branching Evolution | 27% | 30% | 10% | +20 | 8.2 |  |
| Bloodthirsty Conqueror | 16% | 31% | 12% | +19 | 7.6 |  |
| Seedborn Muse | 16% | 31% | 12% | +19 | 8.3 |  |
| Terrasymbiosis | 20% | 30% | 11% | +19 | 9.6 |  |
| Verdant Catacombs | 20% | 30% | 11% | +19 | - |  |
| Wirewood Lodge | 20% | 30% | 11% | +19 | - | random |
| Birds of Paradise | 24% | 29% | 11% | +19 | 7.0 |  |
| Dryad Arbor | 17% | 29% | 12% | +17 | - |  |
| Phyrexian Arena | 17% | 29% | 12% | +17 | 8.4 |  |
| Finale of Devastation | 25% | 28% | 11% | +17 | 7.2 |  |
| Incubation Druid | 26% | 27% | 11% | +16 | 6.2 |  |
| Lifecrafter's Bestiary | 22% | 27% | 12% | +16 | 8.0 | random |
| Priest of Titania | 22% | 27% | 12% | +16 | 7.0 |  |
| Arcane Signet | 18% | 28% | 12% | +16 | 7.5 | noncmd |
| Tyvar the Bellicose | 99% | 15% | 0% | +15 | 5.0 |  |
| Lightning Greaves | 27% | 26% | 11% | +15 | 5.8 |  |
| Nykthos, Shrine to Nyx | 23% | 26% | 12% | +14 | - |  |
| Llanowar Elves | 19% | 26% | 12% | +14 | 4.7 |  |
| Castle Garenbrig | 28% | 25% | 11% | +14 | - |  |
| Twilight Mire | 24% | 25% | 12% | +13 | - |  |
| Black Sun's Twilight | 20% | 25% | 12% | +12 | 7.8 |  |
| Nurturing Peatland | 20% | 25% | 12% | +12 | - |  |
| Sol Ring | 16% | 25% | 13% | +12 | 6.4 |  |
| Tyvar, Jubilant Brawler | 16% | 25% | 13% | +12 | 8.9 |  |
| Undergrowth Stadium | 16% | 25% | 13% | +12 | - |  |
| Urza's Saga | 16% | 25% | 13% | +12 | - |  |
| Exploration | 21% | 24% | 13% | +11 | 6.6 |  |
| Gift of the Viper | 21% | 24% | 13% | +11 | 8.2 |  |
| Formidable Speaker | 17% | 24% | 13% | +10 | 7.0 |  |
| Kodama of the West Tree | 22% | 23% | 13% | +10 | 7.1 |  |
| Elvish Archdruid | 28% | 21% | 12% | +9 | 6.4 |  |
| Circle of Dreams Druid | 18% | 22% | 13% | +9 | 7.8 |  |
| Underground Mortuary | 18% | 22% | 13% | +9 | - |  |
| Deathcap Glade | 23% | 22% | 13% | +9 | - |  |
| Copperhorn Scout | 19% | 21% | 14% | +7 | 6.1 |  |
| Exquisite Blood | 19% | 21% | 14% | +7 | 9.1 |  |
| The Ozolith | 19% | 21% | 14% | +7 | 5.5 |  |
| Overgrown Tomb | 20% | 20% | 14% | +6 | - |  |
| The Great Henge | 20% | 20% | 14% | +6 | 7.3 |  |
| Power Fist | 15% | 20% | 14% | +6 | 7.3 |  |
| Shifting Woodland | 21% | 19% | 14% | +5 | - |  |
| Three Visits | 33% | 18% | 13% | +5 | 7.0 |  |
| Talisman of Resilience | 16% | 19% | 14% | +4 | 7.9 |  |
| Green Sun's Zenith | 24% | 17% | 14% | +2 | 5.2 |  |
| Dionus, Elvish Archdruid | 18% | 17% | 15% | +2 | 8.7 |  |
| Ozolith, the Shattered Spire | 18% | 17% | 15% | +2 | 7.9 |  |
| Reflecting Pool | 18% | 17% | 15% | +2 | - |  |
| Elvish Mystic | 19% | 16% | 15% | +1 | 5.8 |  |
| Bayou | 13% | 15% | 15% | +0 | - |  |
| Rogue's Passage | 21% | 14% | 15% | -1 | - |  |
| Fyndhorn Elves | 28% | 14% | 15% | -1 | 6.6 |  |
| Llanowar Wastes | 22% | 14% | 15% | -2 | - |  |
| Marvin, Murderous Mimic | 22% | 14% | 15% | -2 | 6.2 |  |
| Decorum Dissertation | 15% | 13% | 15% | -2 | 6.1 |  |
| Staff of Domination | 15% | 13% | 15% | -2 | 7.0 |  |
| Cavern of Souls | 24% | 12% | 16% | -3 | - |  |
| Thousand-Year Elixir | 17% | 12% | 16% | -4 | 7.6 |  |
| Wastewood Verge | 18% | 11% | 16% | -5 | - |  |
| Horizon of Progress | 23% | 9% | 17% | -8 | - |  |
| Three Tree City | 23% | 9% | 17% | -8 | - |  |
| Yavimaya, Cradle of Growth | 15% | 7% | 16% | -10 | - | random |
| Sylvan Library | 1% | 0% | 15% | -15 | 4.0 | all |
| Beast Within | 0% | - | 15% | - | - | all |
| Devoted Druid | 0% | - | 15% | - | - | all |
| Hollowmurk Siege | 0% | - | 15% | - | - |  |
| Imp's Mischief | 0% | - | 15% | - | - | all |
| Utopia Sprawl | 0% | - | 15% | - | - | all |
| Vitalize | 0% | - | 15% | - | - | all |
| Wild Growth | 0% | - | 15% | - | - | all |

Never cast or played: Beast Within, Devoted Druid, Hollowmurk Siege, Imp's Mischief, Utopia Sprawl, Vitalize, Wild Growth

## Check by hand (Manafold or the Forge window)

Bots can be wrong about a card. Before acting on a finding, play or watch a few games and check:
- zurgo: Forge's AI is flagged as weak with Blade of Selves, Goblin Bombardment, Mace of the Valiant, Phyrexian Altar, Phyrexian Tower, Reconnaissance, Urborg, Tomb of Yawgmoth, Viscera Seer. A person would play these better.
- zurgo: rarely or never used by the bot: Duty Beyond Death, Goblin Bombardment, Indulge, Reconnaissance, Ruinous Ultimatum, Viscera Seer. Clunky, or just misplayed?
- nelly: Forge's AI is flagged as weak with Alliance of Arms, Ancient Tomb, Angel's Trumpet, Crescendo of War, False Orders, Hot Pursuit, Infinite Hourglass, Master Warcraft, Maze of Ith, Reconnaissance, Rite of the Raging Storm, Teyo, Geometric Tactician. A person would play these better.
- nelly: rarely or never used by the bot: Alliance of Arms, Angel's Trumpet, False Orders, Insurrection, Master Warcraft, Rebuff the Wicked, Reconnaissance, Take the Bait. Clunky, or just misplayed?
- zimone: Forge's AI is flagged as weak with Crop Rotation, Elvish Reclaimer, Farseek, Omniscience, Quirion Ranger, Scroll Rack, Sylvan Library, Yavimaya, Cradle of Growth. A person would play these better.
- zimone: rarely or never used by the bot: Blightsteel Colossus, Brine Elemental, It That Betrays, Kozilek, Butcher of Truth, Omniscience, Quirion Ranger, Scroll Rack, Stratus Dancer, Sylvan Library, Ulamog, the Infinite Gyre, Vesuvan Shapeshifter. Clunky, or just misplayed?
- tyvar-main: Forge's AI is flagged as weak with Beast Within, Devoted Druid, Imp's Mischief, Leaf-Crowned Visionary, Lifecrafter's Bestiary, Sylvan Library, Utopia Sprawl, Vitalize, Wild Growth, Wirewood Lodge, Yavimaya, Cradle of Growth. A person would play these better.
- tyvar-main: rarely or never used by the bot: Beast Within, Devoted Druid, Hollowmurk Siege, Imp's Mischief, Sylvan Library, Utopia Sprawl, Vitalize, Wild Growth. Clunky, or just misplayed?
- Record hand-played games in results/<job>/manual.csv (columns: date, platform, deck, seat, won, turns, notes).
