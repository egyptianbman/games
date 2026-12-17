// SoundBlocks — static data tables (GM instrument names, scales, palette).
// Pure data, no side effects. model.js re-exports these; palette/grid import from here.

export const SCALES = {
  major:      [0, 2, 4, 5, 7, 9, 11],
  minor:      [0, 2, 3, 5, 7, 8, 10],
  pentatonic: [0, 2, 4, 7, 9],
  blues:      [0, 3, 5, 6, 7, 10],
  chromatic:  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
};

export const KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// All 128 General MIDI Level 1 programs. Family folds the 16 GM display
// families into the 12 contract families (0-23 keys, 80-103 synth, …).
const GM_RAW = [
  // --- keys (piano 0-7, chromatic percussion 8-15, organ 16-23) ---
  ['Acoustic Grand Piano', '🎹'], ['Bright Acoustic Piano', '🎹'],
  ['Electric Grand Piano', '🎹'], ['Honky-tonk Piano', '🎹'],
  ['Electric Piano 1', '🎹'], ['Electric Piano 2', '🎹'],
  ['Harpsichord', '🎹'], ['Clavichord', '🎹'],
  ['Celesta', '🔔'], ['Glockenspiel', '🔔'],
  ['Music Box', '🎵'], ['Vibraphone', '🎵'],
  ['Marimba', '🪵'], ['Xylophone', '🪵'],
  ['Tubular Bells', '🔔'], ['Dulcimer', '🪕'],
  ['Drawbar Organ', '🎛'], ['Percussive Organ', '🎛'],
  ['Rock Organ', '🎛'], ['Church Organ', '⛪'],
  ['Reed Organ', '🎛'], ['Accordion', '🪗'],
  ['Harmonica', '🎵'], ['Tango Accordion', '🪗'],
  // --- guitar (24-31) ---
  ['Nylon Guitar', '🎸'], ['Steel Guitar', '🎸'],
  ['Jazz Guitar', '🎸'], ['Clean Guitar', '🎸'],
  ['Muted Guitar', '🎸'], ['Overdrive Guitar', '🎸'],
  ['Distortion Guitar', '🎸'], ['Guitar Harmonics', '🎸'],
  // --- bass (32-39) ---
  ['Acoustic Bass', '🎸'], ['Finger Bass', '🎸'],
  ['Pick Bass', '🎸'], ['Fretless Bass', '🎸'],
  ['Slap Bass 1', '🎸'], ['Slap Bass 2', '🎸'],
  ['Synth Bass 1', '🎛'], ['Synth Bass 2', '🎛'],
  // --- strings (40-47) ---
  ['Violin', '🎻'], ['Viola', '🎻'],
  ['Cello', '🎻'], ['Contrabass', '🎻'],
  ['Tremolo Strings', '🎻'], ['Pizzicato Strings', '🎻'],
  ['Orchestral Harp', '🎵'], ['Timpani', '🥁'],
  // --- ensemble (48-55) ---
  ['String Ensemble 1', '🎻'], ['String Ensemble 2', '🎻'],
  ['SynthStrings 1', '🎻'], ['SynthStrings 2', '🎻'],
  ['Choir Aahs', '🎤'], ['Voice Oohs', '🎤'],
  ['Synth Voice', '🎤'], ['Orchestra Hit', '🎯'],
  // --- brass (56-63) ---
  ['Trumpet', '🎺'], ['Trombone', '🎺'],
  ['Tuba', '🎺'], ['Muted Trumpet', '🎺'],
  ['French Horn', '📯'], ['Brass Section', '🎺'],
  ['Synth Brass 1', '🎺'], ['Synth Brass 2', '🎺'],
  // --- reed (64-71) ---
  ['Soprano Sax', '🎷'], ['Alto Sax', '🎷'],
  ['Tenor Sax', '🎷'], ['Bari Sax', '🎷'],
  ['Oboe', '🎵'], ['English Horn', '🎵'],
  ['Bassoon', '🎵'], ['Clarinet', '🎵'],
  // --- pipe (72-79) ---
  ['Piccolo', '🪈'], ['Flute', '🪈'],
  ['Recorder', '🪈'], ['Pan Flute', '🪈'],
  ['Blown Bottle', '🍼'], ['Shakuhachi', '🪈'],
  ['Whistle', '🪈'], ['Ocarina', '🪈'],
  // --- synth (80-87 lead, 88-95 pad, 96-103 effects) ---
  ['Square Lead', '🎛'], ['Sawtooth Lead', '🎛'],
  ['Calliope Lead', '🎛'], ['Chiff Lead', '🎛'],
  ['Charang Lead', '🎛'], ['Voice Lead', '🎛'],
  ['Fifths Lead', '🎛'], ['Bass + Lead', '🎛'],
  ['New Age Pad', '🌌'], ['Warm Pad', '🌌'],
  ['Polysynth Pad', '🌌'], ['Choir Pad', '🌌'],
  ['Bowed Pad', '🌌'], ['Metallic Pad', '🌌'],
  ['Halo Pad', '🌌'], ['Sweep Pad', '🌌'],
  ['Rain', '🌧'], ['Sound Track', '🌧'],
  ['Crystal', '✨'], ['Atmosphere', '✨'],
  ['Brightness', '✨'], ['Goblin', '👻'],
  ['Echoes', '🔊'], ['Sci-Fi', '🛸'],
  // --- ethnic (104-111) ---
  ['Sitar', '🪕'], ['Banjo', '🪕'],
  ['Shamisen', '🪕'], ['Koto', '🪕'],
  ['Kalimba', '🎵'], ['Bagpipe', '🎵'],
  ['Fiddle', '🎻'], ['Shanai', '🎵'],
  // --- percussive (112-119) ---
  ['Tinkle Bell', '🔔'], ['Agogo', '🪘'],
  ['Steel Drums', '🥁'], ['Woodblock', '🪵'],
  ['Taiko Drum', '🥁'], ['Melodic Tom', '🥁'],
  ['Synth Drum', '🥁'], ['Reverse Cymbal', '🌊'],
  // --- sound effects (120-127) ---
  ['Guitar Fret Noise', '🎸'], ['Breath Noise', '💨'],
  ['Seashore', '🌊'], ['Bird Tweet', '🐦'],
  ['Telephone Ring', '☎️'], ['Helicopter', '🚁'],
  ['Applause', '👏'], ['Gunshot', '🔫'],
];

function familyOf(program) {
  if (program <= 23) return 'keys';
  if (program <= 31) return 'guitar';
  if (program <= 39) return 'bass';
  if (program <= 47) return 'strings';
  if (program <= 55) return 'ensemble';
  if (program <= 63) return 'brass';
  if (program <= 71) return 'reed';
  if (program <= 79) return 'pipe';
  if (program <= 103) return 'synth';
  if (program <= 111) return 'ethnic';
  if (program <= 119) return 'percussive';
  return 'effects';
}

export const GM_PROGRAMS = GM_RAW.map(([name, emoji], program) => ({
  program, name, emoji, family: familyOf(program),
}));

// The 12 drum pieces the grid exposes (pinned by the plan; do not add/remove).
export const DRUM_PIECES = [
  { gmKey: 36, name: 'Kick',        emoji: '🥾' },
  { gmKey: 38, name: 'Snare',       emoji: '🥢' },
  { gmKey: 39, name: 'Clap',        emoji: '👏' },
  { gmKey: 42, name: 'Closed Hat',  emoji: '🎩' },
  { gmKey: 46, name: 'Open Hat',    emoji: '💥' },
  { gmKey: 45, name: 'Low Tom',     emoji: '🛢' },
  { gmKey: 50, name: 'High Tom',    emoji: '🛢' },
  { gmKey: 49, name: 'Crash',       emoji: '🌊' },
  { gmKey: 51, name: 'Ride',        emoji: '🏍' },
  { gmKey: 56, name: 'Cowbell',     emoji: '🔔' },
  { gmKey: 54, name: 'Tambourine',  emoji: '🪇' },
  { gmKey: 70, name: 'Maracas',     emoji: '🧴' },
];

// The FULL GM percussion kit — all 47 keys (35–81). The palette's drum tab
// lists every key; DRUM_PIECES above stays the pinned 12-piece subset used
// for MIDI import mapping, track naming, and grid row labels. The 12 pinned
// pieces keep their SoundBlocks names here too, so a piece shows the same
// label in the palette, on the grid row, and in track names.
export const GM_DRUM_KEYS = [
  { gmKey: 35, name: 'Bass Drum 1',    emoji: '🥾' },
  { gmKey: 36, name: 'Kick',           emoji: '🥾' },
  { gmKey: 37, name: 'Side Stick',     emoji: '🥢' },
  { gmKey: 38, name: 'Snare',          emoji: '🥢' },
  { gmKey: 39, name: 'Clap',           emoji: '👏' },
  { gmKey: 40, name: 'Electric Snare', emoji: '🥢' },
  { gmKey: 41, name: 'Low Floor Tom',  emoji: '🛢' },
  { gmKey: 42, name: 'Closed Hat',     emoji: '🎩' },
  { gmKey: 43, name: 'High Floor Tom', emoji: '🛢' },
  { gmKey: 44, name: 'Pedal Hat',      emoji: '🎩' },
  { gmKey: 45, name: 'Low Tom',        emoji: '🛢' },
  { gmKey: 46, name: 'Open Hat',       emoji: '💥' },
  { gmKey: 47, name: 'Low-Mid Tom',    emoji: '🛢' },
  { gmKey: 48, name: 'Hi-Mid Tom',     emoji: '🛢' },
  { gmKey: 49, name: 'Crash',          emoji: '🌊' },
  { gmKey: 50, name: 'High Tom',       emoji: '🛢' },
  { gmKey: 51, name: 'Ride',           emoji: '🏍' },
  { gmKey: 52, name: 'Chinese Cymbal', emoji: '🌊' },
  { gmKey: 53, name: 'Ride Bell',      emoji: '🏍' },
  { gmKey: 54, name: 'Tambourine',     emoji: '🪇' },
  { gmKey: 55, name: 'Splash',         emoji: '🌊' },
  { gmKey: 56, name: 'Cowbell',        emoji: '🔔' },
  { gmKey: 57, name: 'Crash 2',        emoji: '🌊' },
  { gmKey: 58, name: 'Vibraslap',      emoji: '🔔' },
  { gmKey: 59, name: 'Ride 2',         emoji: '🏍' },
  { gmKey: 60, name: 'Hi Bongo',       emoji: '🥁' },
  { gmKey: 61, name: 'Low Bongo',      emoji: '🥁' },
  { gmKey: 62, name: 'Mute Conga',     emoji: '🪘' },
  { gmKey: 63, name: 'Open Conga',     emoji: '🪘' },
  { gmKey: 64, name: 'Low Conga',      emoji: '🪘' },
  { gmKey: 65, name: 'High Timbale',   emoji: '🛢' },
  { gmKey: 66, name: 'Low Timbale',    emoji: '🛢' },
  { gmKey: 67, name: 'High Agogô',     emoji: '🪘' },
  { gmKey: 68, name: 'Low Agogô',      emoji: '🪘' },
  { gmKey: 69, name: 'Cabasa',         emoji: '🪇' },
  { gmKey: 70, name: 'Maracas',        emoji: '🧴' },
  { gmKey: 71, name: 'Short Whistle',  emoji: '🪈' },
  { gmKey: 72, name: 'Long Whistle',   emoji: '🪈' },
  { gmKey: 73, name: 'Short Guiro',    emoji: '🪕' },
  { gmKey: 74, name: 'Long Guiro',     emoji: '🪕' },
  { gmKey: 75, name: 'Claves',         emoji: '🪵' },
  { gmKey: 76, name: 'Hi Wood Block',  emoji: '🪵' },
  { gmKey: 77, name: 'Low Wood Block', emoji: '🪵' },
  { gmKey: 78, name: 'Mute Cuica',     emoji: '👻' },
  { gmKey: 79, name: 'Open Cuica',     emoji: '👻' },
  { gmKey: 80, name: 'Mute Triangle',  emoji: '🔔' },
  { gmKey: 81, name: 'Open Triangle',  emoji: '🔔' },
];

// Extras: named presets in MuseScore_General.sf3 that live OUTSIDE the GM
// bank (bankMSB != 0). They are addressed with MIDI bank select (CC0/CC32)
// before the program change, so the sound object carries bank: {msb, lsb}.
// Verified by parsing the bundled sf3 (309 presets) — there is NO gong /
// tam-tam / chime in the font; Orchestra Hit (GM 55), Crash (drum 49) and
// Timpani (GM 47) remain the gong-adjacent entries.
export const EXTRA_PROGRAMS = [
  // melodic / textural
  { name: 'Church Bell',      emoji: '🔔', program: 14,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Orchestral Pad',   emoji: '🌌', program: 48,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Ukulele',          emoji: '🪕', program: 24,  bank: { msb: 8,  lsb: 0 } },
  { name: '12-String Guitar', emoji: '🎸', program: 25,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Mandolin',         emoji: '🪕', program: 25,  bank: { msb: 16, lsb: 0 } },
  { name: 'Hawaiian Guitar',  emoji: '🎸', program: 26,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Funk Guitar',      emoji: '🎸', program: 28,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Bandoneon Expr.',  emoji: '🪗', program: 23,  bank: { msb: 17, lsb: 0 } },
  { name: 'Taisho Koto',      emoji: '🪕', program: 107, bank: { msb: 8,  lsb: 0 } },
  { name: 'Synth Bass 3',     emoji: '🎛', program: 38,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Synth Bass 4',     emoji: '🎛', program: 39,  bank: { msb: 8,  lsb: 0 } },
  { name: 'Sine Wave',        emoji: '🎛', program: 80,  bank: { msb: 8,  lsb: 0 } },
  // percussion
  { name: 'Temple Blocks',    emoji: '🪵', program: 115, bank: { msb: 1,  lsb: 0 } },
  { name: 'Castanets',        emoji: '🪇', program: 115, bank: { msb: 8,  lsb: 0 } },
  { name: 'Concert Bass Drum', emoji: '🥁', program: 116, bank: { msb: 8, lsb: 0 } },
  { name: 'Melo Tom 2',       emoji: '🛢', program: 117, bank: { msb: 8,  lsb: 0 } },
  { name: '808 Tom',          emoji: '🛢', program: 118, bank: { msb: 8,  lsb: 0 } },
];

export const TRACK_COLORS = [
  '#ff5d8f', '#4dc9ff', '#7bffb0', '#ffd166', '#c77bff', '#ff9d5d',
  '#5dffd8', '#ff5d5d', '#5d7bff', '#b0ff5d', '#ff5dd4', '#5dfff0',
];