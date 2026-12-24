// Shared world layout for Amira's Market Run.
// All gameplay anchors live here so the 3D sets, the HUD, the collision
// helpers and the tests agree on where things are.

export const BOX = {
  w: 0.92,
  h: 0.62,
  d: 0.78,
};
BOX.halfW = BOX.w / 2;
BOX.halfH = BOX.h / 2;
BOX.halfD = BOX.d / 2;

export const ROAD = {
  halfWidth: 4.2,
  lane: 2.05,
  shoulder: 0.85,
};

export const DEPOT = {
  // The player can walk inside this rectangle.
  bounds: { minX: -11.2, maxX: 12.2, minZ: -8.1, maxZ: 10.1 },
  playerStart: { x: 1.2, z: 7.1, yaw: Math.PI },
  table: { x: 0, z: 0.3, w: 4.8, d: 2.6, h: 0.92 },
  boxHome: { x: 0, y: 0.92 + BOX.halfH, z: 0.2 },
  bay: { x: 7.4, z: 5.4, yaw: 0 },
  cargoWorld: { x: 7.4, y: 0.02 + 1.53, z: 5.4 + 1.42 },
  stationFoodY: 0.94,
  stations: [
    { id: 'fresh', x: -6.3, z: 0.4, w: 2.5, d: 1.65, eyeZ: 0.2 },
    { id: 'yummy', x: 0.0, z: -5.25, w: 2.7, d: 1.5, eyeZ: 0.12 },
    { id: 'treats', x: 10.1, z: -1.0, w: 2.3, d: 1.6, eyeZ: 0.2 },
  ],
};

// Interaction radii (XZ metres).
export const INTERACT = {
  // Generous so Amira can toss food into the box and grab the sealed box
  // from anywhere around the packing table.
  box: 3.95,
  food: 2.75,
  // Measured from the cargo anchor at the south half of the bay; small enough
  // that Amira still has to carry the box over from the table, generous
  // enough to trigger anywhere inside the glowing bay marking.
  bay: 2.9,
};

// Every driving run leaves the depot through the same gate, then forks just
// past it into three genuinely different trips across town: the market road
// snakes through the middle, the bakery road loops out west, and the café road
// sweeps around the east side. Each tail continues from the shared fork point.
export const SHARED_ROUTE_POINTS = [
  [7.4, 5.4],
  [7.4, -2.0],
  [7.4, -10.0],
  [7.4, -16.0],
];

// Short shared run-up to the fork. All runs follow this straight stretch, then
// fan out into their own tails.
export const SHARED_FORK_POINTS = [[7.4, -19.5], [7.4, -23.0]];

// The destinations. Colours, signage, route tail, delivery ring and hazards
// all vary per run so consecutive rounds feel like a different trip.
export const RUN_DESTINATIONS = [
  {
    id: 'market',
    name: "Amira's Market",
    sign: "AMIRA'S MARKET",
    icon: '🏪',
    dropLabel: 'DROP-OFF',
    store: { x: 0, z: -108.6, width: 13.8, depth: 6.9, height: 5.6, topper: 'apple', labels: ['FRESH', 'SWEET'] },
    zone: { x: 0, z: -98.5, radius: 4.0 },
    post: { x: -6.15, z: -97.4, ry: 0.18 },
    // winding S-curves through the middle of town
    tail: [
      [7.2, -29.5], [5.6, -35.5], [2.0, -41.0], [-2.2, -46.5], [-4.4, -53.0],
      [-3.8, -60.0], [-0.6, -67.0], [3.0, -74.0], [3.8, -81.5], [2.4, -87.0],
      [0.8, -91.5], [0.15, -95.5], [0.0, -100.0],
    ],
    palette: {
      wall: 0xfff1d8, base: 0xf0c79c, primary: 0x1f7a72, deep: 0x165a55, top: 0x2a5968,
      awning: [0xef5a5a, 0xfff8ea], signA: 0x1f7a72, signB: 0x165a55, signFg: '#fff5dc', signStroke: '#15564f',
    },
    traffic: [
      { lane: ROAD.lane, s: 36, dir: 1, speed: 3.1, color: 0x58b7ff },
      { lane: -ROAD.lane, s: 56, dir: -1, speed: 4.2, color: 0xffc247 },
      { lane: -ROAD.lane, s: 78, dir: -1, speed: 3.6, color: 0xb78cff },
      { lane: -ROAD.lane, s: 96, dir: -1, speed: 4.6, color: 0x78d36a },
    ],
    barriers: [{ s: 66.0, lane: -2.1 }, { s: 69.2, lane: -2.1 }],
  },
  {
    id: 'bakery',
    name: 'Maple Bakery',
    sign: 'MAPLE BAKERY',
    icon: '🥐',
    dropLabel: 'DROP-OFF',
    store: { x: -14.25, z: -108.6, width: 11.4, depth: 6.9, height: 5.5, topper: 'cupcake', labels: ['BREAD', 'CAKES'] },
    zone: { x: -13.4, z: -98.7, radius: 3.9 },
    post: { x: -19.55, z: -97.6, ry: 0.3 },
    // wide loop out to the west side of town, then back in to the plaza
    tail: [
      [6.3, -28.8], [3.4, -33.8], [-1.6, -38.5], [-7.8, -42.5], [-13.6, -46.8],
      [-17.6, -52.8], [-19.0, -60.0], [-17.8, -67.2], [-14.6, -74.0], [-12.0, -80.5],
      [-12.0, -86.2], [-13.0, -90.8], [-13.5, -95.2], [-12.7, -99.8],
    ],
    palette: {
      wall: 0xfff0d4, base: 0xe9c195, primary: 0xc46a3f, deep: 0x9e4e2c, top: 0x7e3a28,
      awning: [0xf08b4f, 0xfff7e8], signA: 0xc46a3f, signB: 0x9e4e2c, signFg: '#fff7e6', signStroke: '#7a3820',
    },
    traffic: [
      { lane: ROAD.lane, s: 33, dir: 1, speed: 3.4, color: 0xffc247 },
      { lane: -ROAD.lane, s: 55, dir: -1, speed: 4.0, color: 0xb78cff },
      { lane: -ROAD.lane, s: 82, dir: -1, speed: 3.8, color: 0x58b7ff },
      { lane: -ROAD.lane, s: 103, dir: -1, speed: 4.4, color: 0xf58ca5 },
    ],
    barriers: [{ s: 72.0, lane: 2.1 }, { s: 75.2, lane: 2.1 }],
  },
  {
    id: 'cafe',
    name: 'Sunny Café',
    sign: 'SUNNY CAFÉ',
    icon: '☕',
    dropLabel: 'DROP-OFF',
    store: { x: 14.25, z: -108.6, width: 11.4, depth: 6.9, height: 5.5, topper: 'coffee', labels: ['COFFEE', 'TREATS'] },
    zone: { x: 13.8, z: -98.9, radius: 3.9 },
    post: { x: 19.9, z: -97.8, ry: -0.3 },
    // sweeping loop around the east side of town
    tail: [
      [8.5, -28.8], [11.2, -33.8], [16.2, -38.5], [20.8, -43.2], [23.4, -49.2],
      [23.6, -56.0], [21.4, -62.5], [17.6, -68.5], [14.2, -74.5], [13.0, -80.8],
      [13.8, -86.5], [14.6, -91.0], [14.8, -95.2], [14.1, -99.5],
    ],
    palette: {
      wall: 0xf8f1e5, base: 0xe5c9b0, primary: 0x2f8d9a, deep: 0x226c78, top: 0x214c5e,
      awning: [0x35a7b5, 0xfff5e2], signA: 0x2f8d9a, signB: 0x226c78, signFg: '#fffdf2', signStroke: '#164957',
    },
    traffic: [
      { lane: ROAD.lane, s: 31, dir: 1, speed: 3.6, color: 0x78d36a },
      { lane: -ROAD.lane, s: 57, dir: -1, speed: 4.4, color: 0xf58ca5 },
      { lane: -ROAD.lane, s: 76, dir: -1, speed: 3.5, color: 0xffc247 },
      { lane: -ROAD.lane, s: 99, dir: -1, speed: 4.3, color: 0x58b7ff },
    ],
    barriers: [{ s: 60.0, lane: 2.1 }, { s: 88.0, lane: -2.1 }],
  },
];

// Backwards-compatible default route (the first run, to Amira's Market).
export const ROUTE_POINTS = [...SHARED_ROUTE_POINTS, ...SHARED_FORK_POINTS, ...RUN_DESTINATIONS[0].tail];

export const STORE = {
  ...RUN_DESTINATIONS[0].store,
  frontZ: RUN_DESTINATIONS[0].store.z + RUN_DESTINATIONS[0].store.depth / 2,
  unload: { x: 2.35, y: 0.02 + BOX.halfH, z: RUN_DESTINATIONS[0].store.z + RUN_DESTINATIONS[0].store.depth / 2 + 1.45 },
};

export const ZONE = { ...RUN_DESTINATIONS[0].zone };

export const TRUCK = {
  cargoLocal: { x: 0, y: 1.53, z: 1.42 },
  // Collision footprint: three circles along the truck's length so
  // side-swipes and head-on bumps both feel fair and forgiving.
  collisionRadius: 1.0,
  collisionHalfSpan: 1.25,
};

export const TRAFFIC = RUN_DESTINATIONS[0].traffic;
export const TRAFFIC_RADIUS = 0.78;

export const BARRIERS = RUN_DESTINATIONS[0].barriers;
export const BARRIER_RADIUS = 0.92;

export const HEARTS = 3;
export const INVULN_TIME = 1.8;
export const MAX_FORWARD_SPEED = 11.5;

export const STORAGE_KEYS = {
  best: 'amiras-market-run.best',
  muted: 'amiras-market-run.muted',
};
