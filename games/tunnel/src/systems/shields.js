import { CONFIG } from '../config.js';

export function createShields() {
  const start = Math.min(CONFIG.run.startShields, CONFIG.run.maxShields);
  let shields = start;

  return {
    reset() {
      shields = start;
    },

    // Deliberately stateless: main.js gates on canHit() and owns invulnUntil,
    // so this stays a plain decrement that is safe to call at zero.
    hit(amount) {
      shields = Math.max(0, shields - amount);
      return { shields, destroyed: shields <= 0 };
    },

    canHit(state) {
      return state.time >= state.run.invulnUntil;
    },

    value(_state) {
      return shields;
    },
  };
}