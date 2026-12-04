(function (root) {
  'use strict';

  const speeds = [0, 1, 2, 4];
  function create(tick) {
    let last = null;
    let elapsed = 0;
    let speed = 0;
    function reset() {
      last = null;
      elapsed = 0;
    }
    function setSpeed(value) {
      if (!speeds.includes(value)) throw new RangeError('Invalid speed');
      speed = value;
      reset();
    }
    function frame(time, hidden) {
      if (!speed || hidden) {
        reset();
        return;
      }
      if (last === null) {
        last = time;
        return;
      }
      elapsed += Math.max(0, Math.min(time - last, 1000)) * speed;
      last = time;
      while (elapsed >= 1000 && speed) {
        elapsed -= 1000;
        if (tick() === false) {
          setSpeed(0);
          break;
        }
      }
    }
    return { frame, reset, setSpeed, get speed() { return speed; } };
  }

  const api = { speeds, create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiiSimClock = api;
})(globalThis);
