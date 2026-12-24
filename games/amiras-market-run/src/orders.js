// Food catalogue and order generation. Pure data + pure functions so the
// same list drives the 3D food models, the order ticket, and the tests.

export const FOODS = [
  { id: 'apple', name: 'Apple', emoji: '🍎', color: '#ef4354', accent: '#62b85c' },
  { id: 'banana', name: 'Bananas', emoji: '🍌', color: '#ffd23f', accent: '#d9a516' },
  { id: 'orange', name: 'Orange', emoji: '🍊', color: '#ff9f1c', accent: '#4ea84b' },
  { id: 'tomato', name: 'Tomato', emoji: '🍅', color: '#f04a3a', accent: '#4da64a' },
  { id: 'carrot', name: 'Carrot', emoji: '🥕', color: '#ff8a2a', accent: '#53a84b' },
  { id: 'bread', name: 'Bread', emoji: '🍞', color: '#d68a3f', accent: '#f6d58a' },
  { id: 'milk', name: 'Milk', emoji: '🥛', color: '#eaf3ff', accent: '#3d8bfd' },
  { id: 'cheese', name: 'Cheese', emoji: '🧀', color: '#ffcc4d', accent: '#e39b22' },
];

export const FOOD_BY_ID = Object.fromEntries(FOODS.map((f) => [f.id, f]));

export function createRng(seed) {
  let state = (seed >>> 0) || 1;
  return function rng() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Three different foods per order, in a random order.
export function generateOrder(rng = Math.random) {
  const pool = FOODS.map((f) => f.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, 3);
}

export function orderSummary(ids) {
  return ids.map((id) => FOOD_BY_ID[id]).filter(Boolean);
}
