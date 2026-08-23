import type { Game, PlatformFamily } from '../../types'
import { reachFromRatingCount } from '../game'
import { FAMILY_LABEL } from '../platforms'

/**
 * The offline catalogue.
 *
 * ~120 games chosen to span every era and platform family the calibration round
 * probes, so the whole app — deck, fit, library, recommendations — works with
 * no proxy configured at all. It is not a demo mode with features switched off;
 * it is the same app against a much smaller pool.
 *
 * It exists for three reasons: the app has to do something coherent before the
 * Twitch credentials are set up, a failed network call has to degrade to
 * something rather than nothing, and the ranking code needs a fixture that does
 * not move underneath it.
 *
 * Rating counts are deliberately spread across the same range IGDB's are, since
 * the depth model reads reach off exactly that distribution — a catalogue of
 * uniformly famous games would fit every player as shallow.
 */

type Row = [
  name: string,
  year: number,
  genres: string,
  themes: string,
  platforms: string,
  developer: string,
  franchise: string,
  rating: number,
  ratingCount: number,
]

// prettier-ignore
const ROWS: Row[] = [
  // ---- 8-bit and earlier
  ['Super Mario Bros.', 1985, 'Platform', 'Action', 'nintendo-home', 'Nintendo', 'Mario', 88, 1900],
  ['The Legend of Zelda', 1986, 'Adventure|RPG', 'Fantasy|Action', 'nintendo-home', 'Nintendo', 'The Legend of Zelda', 85, 1100],
  ['Metroid', 1986, 'Platform|Shooter', 'Science fiction|Action', 'nintendo-home', 'Nintendo', 'Metroid', 78, 620],
  ['Tetris', 1984, 'Puzzle', 'Action', 'pc|nintendo-handheld', 'Nintendo', 'Tetris', 87, 1400],
  ['Mega Man 2', 1988, 'Platform|Shooter', 'Action|Science fiction', 'nintendo-home', 'Capcom', 'Mega Man', 86, 700],
  ['Castlevania', 1986, 'Platform', 'Horror|Action', 'nintendo-home', 'Konami', 'Castlevania', 76, 480],
  ['Contra', 1987, 'Shooter|Platform', 'Action', 'nintendo-home', 'Konami', 'Contra', 78, 420],
  ['Punch-Out!!', 1987, 'Fighting|Sport', 'Action', 'nintendo-home', 'Nintendo', 'Punch-Out!!', 80, 310],
  ['Prince of Persia', 1989, 'Platform', 'Action|Fantasy', 'pc', 'Broderbund', 'Prince of Persia', 74, 290],
  ['SimCity', 1989, 'Simulator|Strategy', 'Sandbox', 'pc', 'Maxis', 'SimCity', 79, 260],

  // ---- 16-bit
  ['Super Mario World', 1990, 'Platform', 'Action', 'nintendo-home', 'Nintendo', 'Mario', 92, 1800],
  ['The Legend of Zelda: A Link to the Past', 1991, 'Adventure|RPG', 'Fantasy|Action', 'nintendo-home', 'Nintendo', 'The Legend of Zelda', 93, 1500],
  ['Sonic the Hedgehog 2', 1992, 'Platform', 'Action', 'sega', 'Sonic Team', 'Sonic the Hedgehog', 84, 900],
  ['Street Fighter II', 1991, 'Fighting', 'Action', 'arcade|nintendo-home', 'Capcom', 'Street Fighter', 85, 780],
  ['Super Metroid', 1994, 'Platform|Shooter', 'Science fiction|Action', 'nintendo-home', 'Nintendo', 'Metroid', 94, 1300],
  ['Chrono Trigger', 1995, 'RPG', 'Fantasy|Science fiction', 'nintendo-home', 'Square', 'Chrono', 94, 1200],
  ['Doom', 1993, 'Shooter', 'Horror|Action|Science fiction', 'pc', 'id Software', 'Doom', 89, 1500],
  ['Final Fantasy VI', 1994, 'RPG', 'Fantasy', 'nintendo-home', 'Square', 'Final Fantasy', 92, 950],
  ['Donkey Kong Country', 1994, 'Platform', 'Action', 'nintendo-home', 'Rare', 'Donkey Kong', 84, 720],
  ['EarthBound', 1994, 'RPG', 'Comedy|Science fiction', 'nintendo-home', 'Ape', 'Mother', 88, 540],
  ['Sonic the Hedgehog', 1991, 'Platform', 'Action', 'sega', 'Sonic Team', 'Sonic the Hedgehog', 80, 820],
  ['Myst', 1993, 'Puzzle|Adventure', 'Mystery', 'pc', 'Cyan', '', 72, 300],
  ['Warcraft II: Tides of Darkness', 1995, 'Strategy', 'Fantasy|Warfare', 'pc', 'Blizzard', 'Warcraft', 85, 340],
  ['Mortal Kombat', 1992, 'Fighting', 'Action|Horror', 'arcade|sega', 'Midway', 'Mortal Kombat', 74, 400],

  // ---- PS1 / N64
  ['Super Mario 64', 1996, 'Platform', 'Action', 'nintendo-home', 'Nintendo', 'Mario', 92, 1900],
  ['The Legend of Zelda: Ocarina of Time', 1998, 'Adventure|RPG', 'Fantasy|Action', 'nintendo-home', 'Nintendo', 'The Legend of Zelda', 94, 2100],
  ['Final Fantasy VII', 1997, 'RPG', 'Fantasy|Science fiction', 'playstation', 'Square', 'Final Fantasy', 91, 2000],
  ['Metal Gear Solid', 1998, 'Shooter|Adventure', 'Stealth|Action', 'playstation', 'Konami', 'Metal Gear', 92, 1500],
  ['Resident Evil 2', 1998, 'Shooter|Adventure', 'Horror|Survival', 'playstation', 'Capcom', 'Resident Evil', 88, 1000],
  ['GoldenEye 007', 1997, 'Shooter', 'Action', 'nintendo-home', 'Rare', 'James Bond', 85, 700],
  ['Half-Life', 1998, 'Shooter', 'Science fiction|Action', 'pc', 'Valve', 'Half-Life', 92, 1600],
  ['StarCraft', 1998, 'Strategy', 'Science fiction|Warfare', 'pc', 'Blizzard', 'StarCraft', 90, 900],
  ['Gran Turismo', 1997, 'Racing|Simulator', '', 'playstation', 'Polyphony Digital', 'Gran Turismo', 84, 520],
  ['Pokémon Red and Blue', 1996, 'RPG', 'Fantasy', 'nintendo-handheld', 'Game Freak', 'Pokémon', 86, 1300],
  ['Banjo-Kazooie', 1998, 'Platform', 'Comedy|Fantasy', 'nintendo-home', 'Rare', 'Banjo-Kazooie', 86, 640],
  ['Crash Bandicoot', 1996, 'Platform', 'Action|Comedy', 'playstation', 'Naughty Dog', 'Crash Bandicoot', 78, 680],
  ['Tomb Raider', 1996, 'Adventure|Platform', 'Action', 'playstation', 'Core Design', 'Tomb Raider', 76, 540],
  ['Castlevania: Symphony of the Night', 1997, 'Platform|RPG', 'Horror|Fantasy', 'playstation', 'Konami', 'Castlevania', 92, 880],
  ['Silent Hill', 1999, 'Adventure', 'Horror|Survival|Mystery', 'playstation', 'Konami', 'Silent Hill', 86, 620],
  ['Age of Empires II', 1999, 'Strategy', 'Historical|Warfare', 'pc', 'Ensemble Studios', 'Age of Empires', 88, 780],
  ['System Shock 2', 1999, 'Shooter|RPG', 'Horror|Science fiction', 'pc', 'Irrational Games', 'System Shock', 89, 260],
  ['Planescape: Torment', 1999, 'RPG', 'Fantasy', 'pc', 'Black Isle Studios', '', 90, 210],
  ['Diablo II', 2000, 'RPG|Hack and slash', 'Fantasy|Horror', 'pc', 'Blizzard', 'Diablo', 88, 900],

  // ---- PS2 / GameCube / Xbox
  ['Grand Theft Auto: San Andreas', 2004, 'Shooter|Adventure', 'Action|Open world|Crime', 'playstation|xbox|pc', 'Rockstar North', 'Grand Theft Auto', 89, 1900],
  ['Grand Theft Auto III', 2001, 'Shooter|Adventure', 'Action|Open world|Crime', 'playstation|pc', 'Rockstar North', 'Grand Theft Auto', 85, 900],
  ['Halo: Combat Evolved', 2001, 'Shooter', 'Science fiction|Action', 'xbox|pc', 'Bungie', 'Halo', 88, 1200],
  ['Halo 2', 2004, 'Shooter', 'Science fiction|Action', 'xbox', 'Bungie', 'Halo', 87, 800],
  ['Shadow of the Colossus', 2005, 'Adventure', 'Fantasy|Action', 'playstation', 'Team Ico', 'Ico', 92, 1000],
  ['Ico', 2001, 'Adventure|Puzzle', 'Fantasy', 'playstation', 'Team Ico', 'Ico', 87, 380],
  ['Metroid Prime', 2002, 'Shooter|Adventure', 'Science fiction|Action', 'nintendo-home', 'Retro Studios', 'Metroid', 92, 700],
  ['The Legend of Zelda: The Wind Waker', 2002, 'Adventure', 'Fantasy|Action', 'nintendo-home', 'Nintendo', 'The Legend of Zelda', 90, 850],
  ['Resident Evil 4', 2005, 'Shooter|Adventure', 'Horror|Survival|Action', 'nintendo-home|playstation', 'Capcom', 'Resident Evil', 92, 1400],
  ['Devil May Cry', 2001, 'Hack and slash', 'Action|Fantasy|Horror', 'playstation', 'Capcom', 'Devil May Cry', 82, 480],
  ['Final Fantasy X', 2001, 'RPG', 'Fantasy', 'playstation', 'Square', 'Final Fantasy', 87, 900],
  ['Kingdom Hearts', 2002, 'RPG|Hack and slash', 'Fantasy', 'playstation', 'Square', 'Kingdom Hearts', 84, 780],
  ['Super Smash Bros. Melee', 2001, 'Fighting', 'Action|Party', 'nintendo-home', 'HAL Laboratory', 'Super Smash Bros.', 89, 720],
  ['Animal Crossing', 2002, 'Simulator', 'Sandbox|Comedy', 'nintendo-home', 'Nintendo', 'Animal Crossing', 80, 320],
  ['Star Wars: Knights of the Old Republic', 2003, 'RPG', 'Science fiction|Fantasy', 'xbox|pc', 'BioWare', 'Star Wars', 90, 620],
  ['Half-Life 2', 2004, 'Shooter', 'Science fiction|Action', 'pc|xbox', 'Valve', 'Half-Life', 93, 1700],
  ['World of Warcraft', 2004, 'RPG', 'Fantasy', 'pc', 'Blizzard', 'Warcraft', 85, 900],
  ['Psychonauts', 2005, 'Platform|Adventure', 'Comedy|Fantasy', 'xbox|pc', 'Double Fine', 'Psychonauts', 84, 300],
  ['Katamari Damacy', 2004, 'Puzzle', 'Comedy|Party', 'playstation', 'Namco', 'Katamari', 82, 190],
  ['Beyond Good & Evil', 2003, 'Adventure', 'Science fiction|Action', 'playstation|xbox|pc', 'Ubisoft', '', 82, 220],
  ['Okami', 2006, 'Adventure', 'Fantasy|Action', 'playstation', 'Clover Studio', 'Okami', 89, 340],
  ['Burnout 3: Takedown', 2004, 'Racing', 'Action', 'playstation|xbox', 'Criterion Games', 'Burnout', 84, 200],

  // ---- Xbox 360 / PS3 / Wii
  ['The Elder Scrolls V: Skyrim', 2011, 'RPG', 'Fantasy|Open world', 'pc|playstation|xbox', 'Bethesda', 'The Elder Scrolls', 89, 2400],
  ['The Elder Scrolls IV: Oblivion', 2006, 'RPG', 'Fantasy|Open world', 'pc|xbox|playstation', 'Bethesda', 'The Elder Scrolls', 84, 800],
  ['Portal', 2007, 'Puzzle|Shooter', 'Science fiction|Comedy', 'pc|xbox|playstation', 'Valve', 'Portal', 90, 1600],
  ['Portal 2', 2011, 'Puzzle|Shooter', 'Science fiction|Comedy', 'pc|xbox|playstation', 'Valve', 'Portal', 93, 1800],
  ['BioShock', 2007, 'Shooter', 'Horror|Science fiction', 'pc|xbox|playstation', 'Irrational Games', 'BioShock', 90, 1400],
  ['Mass Effect', 2007, 'RPG|Shooter', 'Science fiction', 'xbox|pc', 'BioWare', 'Mass Effect', 86, 900],
  ['Mass Effect 2', 2010, 'RPG|Shooter', 'Science fiction', 'xbox|pc|playstation', 'BioWare', 'Mass Effect', 92, 1300],
  ['Mass Effect 3', 2012, 'RPG|Shooter', 'Science fiction', 'xbox|pc|playstation', 'BioWare', 'Mass Effect', 83, 900],
  ['Red Dead Redemption', 2010, 'Shooter|Adventure', 'Open world|Action|Historical', 'xbox|playstation', 'Rockstar', 'Red Dead', 91, 1100],
  ['Grand Theft Auto V', 2013, 'Shooter|Adventure', 'Action|Open world|Crime', 'pc|playstation|xbox', 'Rockstar North', 'Grand Theft Auto', 91, 2600],
  ['The Last of Us', 2013, 'Shooter|Adventure', 'Horror|Survival|Drama', 'playstation', 'Naughty Dog', 'The Last of Us', 93, 1700],
  ['Uncharted 2: Among Thieves', 2009, 'Shooter|Adventure', 'Action', 'playstation', 'Naughty Dog', 'Uncharted', 89, 700],
  ['Dark Souls', 2011, 'RPG|Hack and slash', 'Fantasy|Action|Horror', 'pc|playstation|xbox', 'FromSoftware', 'Souls', 90, 1600],
  ['Demon’s Souls', 2009, 'RPG|Hack and slash', 'Fantasy|Action|Horror', 'playstation', 'FromSoftware', 'Souls', 86, 450],
  ['Minecraft', 2011, 'Simulator|Adventure', 'Sandbox|Survival|Open world', 'pc|mobile|xbox|playstation', 'Mojang', 'Minecraft', 87, 2200],
  ['Super Mario Galaxy', 2007, 'Platform', 'Action|Science fiction', 'nintendo-home', 'Nintendo', 'Mario', 92, 800],
  ['Wii Sports', 2006, 'Sport', 'Party', 'nintendo-home', 'Nintendo', 'Wii', 74, 380],
  ['Batman: Arkham Asylum', 2009, 'Hack and slash|Adventure', 'Action|Mystery', 'pc|xbox|playstation', 'Rocksteady', 'Batman: Arkham', 88, 800],
  ['Team Fortress 2', 2007, 'Shooter', 'Action|Comedy', 'pc', 'Valve', 'Team Fortress', 86, 900],
  ['Journey', 2012, 'Adventure', 'Fantasy', 'playstation|pc', 'Thatgamecompany', '', 88, 500],
  ['Braid', 2008, 'Platform|Puzzle', 'Fantasy', 'xbox|pc', 'Number None', '', 84, 260],
  ['Limbo', 2010, 'Platform|Puzzle', 'Horror', 'xbox|pc|playstation', 'Playdead', 'Limbo', 82, 480],
  ['Bastion', 2011, 'RPG|Hack and slash', 'Fantasy|Action', 'pc|xbox', 'Supergiant Games', '', 85, 420],
  ['Fallout 3', 2008, 'RPG|Shooter', 'Science fiction|Open world|Survival', 'pc|xbox|playstation', 'Bethesda', 'Fallout', 86, 900],
  ['Fallout: New Vegas', 2010, 'RPG|Shooter', 'Science fiction|Open world', 'pc|xbox|playstation', 'Obsidian', 'Fallout', 88, 1000],
  ['Spelunky', 2012, 'Platform', 'Action|Sandbox', 'pc|playstation', 'Mossmouth', 'Spelunky', 85, 220],
  ['Dwarf Fortress', 2006, 'Simulator|Strategy', 'Fantasy|Sandbox', 'pc', 'Bay 12 Games', '', 82, 90],
  ['Deadly Premonition', 2010, 'Adventure', 'Horror|Mystery|Comedy', 'xbox|playstation', 'Access Games', '', 68, 110],

  // ---- PS4 / Xbox One
  ['The Witcher 3: Wild Hunt', 2015, 'RPG', 'Fantasy|Open world', 'pc|playstation|xbox', 'CD Projekt Red', 'The Witcher', 93, 2800],
  ['Bloodborne', 2015, 'RPG|Hack and slash', 'Horror|Fantasy|Action', 'playstation', 'FromSoftware', 'Souls', 92, 1300],
  ['Dark Souls III', 2016, 'RPG|Hack and slash', 'Fantasy|Action', 'pc|playstation|xbox', 'FromSoftware', 'Souls', 90, 1500],
  ['The Legend of Zelda: Breath of the Wild', 2017, 'Adventure|RPG', 'Fantasy|Open world|Action', 'nintendo-home', 'Nintendo', 'The Legend of Zelda', 94, 2200],
  ['Super Mario Odyssey', 2017, 'Platform', 'Action|Comedy', 'nintendo-home', 'Nintendo', 'Mario', 92, 1200],
  ['Overwatch', 2016, 'Shooter', 'Action|Science fiction', 'pc|playstation|xbox', 'Blizzard', 'Overwatch', 83, 1100],
  ['Doom', 2016, 'Shooter', 'Horror|Action|Science fiction', 'pc|playstation|xbox', 'id Software', 'Doom', 88, 1200],
  ['Undertale', 2015, 'RPG', 'Comedy|Fantasy', 'pc|playstation', 'Toby Fox', 'Undertale', 89, 1000],
  ['Stardew Valley', 2016, 'Simulator|RPG', 'Sandbox|Comedy', 'pc|nintendo-home|mobile', 'ConcernedApe', 'Stardew Valley', 89, 1400],
  ['Hollow Knight', 2017, 'Platform|Adventure', 'Fantasy|Action', 'pc|nintendo-home|playstation', 'Team Cherry', 'Hollow Knight', 91, 1300],
  ['Celeste', 2018, 'Platform', 'Action|Drama', 'pc|nintendo-home|playstation', 'Extremely OK Games', 'Celeste', 89, 800],
  ['Red Dead Redemption 2', 2018, 'Shooter|Adventure', 'Open world|Historical|Drama', 'pc|playstation|xbox', 'Rockstar', 'Red Dead', 92, 2000],
  ['God of War', 2018, 'Hack and slash|Adventure', 'Action|Fantasy', 'playstation|pc', 'Santa Monica Studio', 'God of War', 92, 1600],
  ['Persona 5', 2016, 'RPG', 'Fantasy|Drama', 'playstation', 'Atlus', 'Persona', 90, 900],
  ['Nier: Automata', 2017, 'RPG|Hack and slash', 'Science fiction|Drama', 'playstation|pc', 'PlatinumGames', 'Nier', 89, 1000],
  ['Dead Cells', 2018, 'Platform|Hack and slash', 'Action|Fantasy', 'pc|nintendo-home|playstation', 'Motion Twin', 'Dead Cells', 87, 600],
  ['Into the Breach', 2018, 'Strategy', 'Science fiction', 'pc|nintendo-home', 'Subset Games', '', 85, 260],
  ['Return of the Obra Dinn', 2018, 'Puzzle|Adventure', 'Mystery|Historical', 'pc', 'Lucas Pope', '', 88, 190],
  ['Disco Elysium', 2019, 'RPG', 'Drama|Mystery', 'pc|playstation', 'ZA/UM', '', 91, 700],
  ['Outer Wilds', 2019, 'Adventure|Puzzle', 'Science fiction|Mystery', 'pc|xbox|playstation', 'Mobius Digital', '', 90, 600],
  ['Sekiro: Shadows Die Twice', 2019, 'Hack and slash|Adventure', 'Action|Historical', 'pc|playstation|xbox', 'FromSoftware', '', 89, 1000],
  ['Hades', 2020, 'Hack and slash|RPG', 'Action|Fantasy', 'pc|nintendo-home|playstation', 'Supergiant Games', 'Hades', 91, 1200],
  ['Kentucky Route Zero', 2013, 'Adventure', 'Drama|Mystery', 'pc', 'Cardboard Computer', '', 82, 90],
  ['Papers, Please', 2013, 'Puzzle|Simulator', 'Drama', 'pc|mobile', 'Lucas Pope', '', 86, 380],

  // ---- Current
  ['Elden Ring', 2022, 'RPG|Hack and slash', 'Fantasy|Open world|Action', 'pc|playstation|xbox', 'FromSoftware', '', 93, 2400],
  ['Baldur’s Gate 3', 2023, 'RPG', 'Fantasy|Drama', 'pc|playstation|xbox', 'Larian Studios', 'Baldur’s Gate', 94, 1900],
  ['Animal Crossing: New Horizons', 2020, 'Simulator', 'Sandbox|Comedy', 'nintendo-home', 'Nintendo', 'Animal Crossing', 84, 900],
  ['Cyberpunk 2077', 2020, 'RPG|Shooter', 'Science fiction|Open world', 'pc|playstation|xbox', 'CD Projekt Red', 'Cyberpunk', 82, 1800],
  ['Ghost of Tsushima', 2020, 'Adventure|Hack and slash', 'Historical|Open world|Action', 'playstation|pc', 'Sucker Punch', '', 88, 900],
  ['It Takes Two', 2021, 'Platform|Adventure', 'Party|Comedy', 'pc|playstation|xbox', 'Hazelight Studios', '', 88, 700],
  ['Vampire Survivors', 2022, 'Shooter', 'Action|Horror', 'pc|mobile|xbox', 'Poncle', '', 86, 500],
  ['Slay the Spire', 2019, 'Card & board game|Strategy', 'Fantasy', 'pc|nintendo-home|mobile', 'Mega Crit', '', 89, 600],
  ['Balatro', 2024, 'Card & board game|Puzzle', 'Sandbox', 'pc|nintendo-home|mobile', 'LocalThunk', '', 90, 400],
  ['Pentiment', 2022, 'Adventure|RPG', 'Historical|Mystery|Drama', 'pc|xbox', 'Obsidian', '', 85, 160],
  ['Tunic', 2022, 'Adventure|Puzzle', 'Fantasy|Mystery', 'pc|xbox|nintendo-home', 'Finji', '', 85, 260],
  ['Citizen Sleeper', 2022, 'RPG', 'Science fiction|Drama', 'pc|nintendo-home|xbox', 'Jump Over the Age', '', 82, 120],
  ['Signalis', 2022, 'Adventure|Shooter', 'Horror|Survival|Science fiction', 'pc|nintendo-home', 'rose-engine', '', 85, 110],
]

/**
 * Cover art is the one thing a bundled catalogue cannot carry.
 *
 * Baking ~120 images into the bundle would dwarf the code, and hotlinking would
 * make the offline mode depend on being online. Cards fall back to the
 * deterministic gradient in `ui/theme.ts` instead, which is why that fallback is
 * designed to look intentional rather than broken — offline mode is the case
 * where every single card uses it.
 */
export const LOCAL_CATALOGUE: Game[] = ROWS.map(
  ([name, year, genres, themes, platforms, developer, franchise, rating, ratingCount]) => {
    const families = split(platforms) as PlatformFamily[]
    return {
      id: `local:${slug(name)}`,
      source: 'local' as const,
      name,
      year,
      genres: split(genres),
      themes: split(themes),
      platforms: families,
      // Live records carry real hardware names here ("PlayStation 2", "SNES").
      // The offline rows only know families, so they are given the family's
      // display name — otherwise a card reads "nintendo-home" to the player.
      platformLabels: families.map((f) => FAMILY_LABEL[f]),
      summary: '',
      rating,
      ratingCount,
      follows: ratingCount,
      popularity: reachFromRatingCount(ratingCount),
      developer,
      franchise: franchise || undefined,
      detailed: true,
    }
  },
)

function split(s: string): string[] {
  return s ? s.split('|') : []
}

function slug(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
