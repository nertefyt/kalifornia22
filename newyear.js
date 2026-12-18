"use strict";

(function () {
  const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) return;

  const canvas = document.createElement("canvas");
  canvas.className = "snow-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let flakes = [];
  let running = true;
  let lastTime = 0;

  function flakeCount() {
    const base = Math.round((width * height) / 22000);
    return Math.max(25, Math.min(base, width < 700 ? 45 : 110));
  }

  function makeFlake(randomY) {
    const radius = 1 + Math.random() * 3;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -10,
      r: radius,
      speed: 18 + radius * 14 + Math.random() * 12,
      drift: (Math.random() - 0.5) * 18,
      swing: Math.random() * Math.PI * 2,
      swingSpeed: 0.6 + Math.random() * 1.2,
      opacity: 0.55 + Math.random() * 0.4
    };
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const target = flakeCount();
    while (flakes.length < target) flakes.push(makeFlake(true));
    flakes.length = target;
  }

  function frame(time) {
    if (!running) return;
    const dt = Math.min((time - lastTime) / 1000 || 0, 0.05);
    lastTime = time;

    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#FFFFFF";
    ctx.shadowColor = "rgba(110, 145, 180, 0.75)";
    ctx.shadowBlur = 3;

    for (const f of flakes) {
      f.swing += f.swingSpeed * dt;
      f.y += f.speed * dt;
      f.x += (f.drift + Math.sin(f.swing) * 12) * dt;

      if (f.y - f.r > height) Object.assign(f, makeFlake(false));
      if (f.x < -10) f.x = width + 10;
      if (f.x > width + 10) f.x = -10;

      ctx.globalAlpha = f.opacity;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    requestAnimationFrame(frame);
  }

  document.addEventListener("visibilitychange", () => {
    running = !document.hidden;
    if (running) {
      lastTime = performance.now();
      requestAnimationFrame(frame);
    }
  });

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(t => {
    lastTime = t;
    frame(t);
  });
})();
