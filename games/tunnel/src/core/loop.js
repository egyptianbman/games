// requestAnimationFrame clock. dt is clamped so a stall (alt-tab, tab restore,
// slow first frame) cannot hand the flight model a step large enough to
// integrate the ship straight through a ring.
const MAX_DT = 1 / 20;

export function createLoop({ onFrame }) {
  let rafId = null;
  let startTime = null;
  let prevTime = null;

  function frame(now) {
    rafId = requestAnimationFrame(frame);

    if (startTime === null) {
      startTime = now;
      prevTime = now;
    }

    let dt = (now - prevTime) / 1000;
    prevTime = now;
    if (dt > MAX_DT) dt = MAX_DT;

    onFrame(dt, (now - startTime) / 1000);
  }

  function start() {
    if (rafId !== null) return;
    startTime = null;
    prevTime = null;
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId === null) return;
    cancelAnimationFrame(rafId);
    rafId = null;
    startTime = null;
    prevTime = null;
  }

  function isRunning() {
    return rafId !== null;
  }

  return { start, stop, isRunning };
}
