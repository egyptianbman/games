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

export const TRACK_COLORS = [
  '#ff5d8f', '#4dc9ff', '#7bffb0', '#ffd166', '#c77bff', '#ff9d5d',
  '#5dffd8', '#ff5d5d', '#5d7bff', '#b0ff5d', '#ff5dd4', '#5dfff0',
];