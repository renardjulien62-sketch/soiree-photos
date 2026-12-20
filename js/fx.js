const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function startSnow(count = 70) {
  const c = document.getElementById("snow");
  if (!c || reduced()) return;
  const ctx = c.getContext("2d");
  let w = 0, h = 0;
  const resize = () => { w = c.width = innerWidth; h = c.height = innerHeight; };
  resize();
  addEventListener("resize", resize);
  const flakes = Array.from({ length: count }, () => ({
    x: Math.random() * w, y: Math.random() * h,
    r: 1 + Math.random() * 3.5, v: 0.4 + Math.random() * 1.1, p: Math.random() * 6.28,
  }));
  (function tick() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,.8)";
    for (const f of flakes) {
      f.y += f.v; f.p += 0.01; f.x += Math.sin(f.p) * 0.4;
      if (f.y > h + 5) { f.y = -5; f.x = Math.random() * w; }
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
    }
    requestAnimationFrame(tick);
  })();
}

export function confetti(duration = 7000) {
  if (reduced()) return;
  const c = document.createElement("canvas");
  c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:50";
  c.width = innerWidth; c.height = innerHeight;
  document.body.append(c);
  const ctx = c.getContext("2d");
  const colors = ["#ffd166", "#e63946", "#2a9d8f", "#fdf6e3", "#ffffff"];
  const ps = Array.from({ length: 180 }, () => ({
    x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.6,
    w: 6 + Math.random() * 8, h: 10 + Math.random() * 10,
    vy: 2 + Math.random() * 4, vx: -1.5 + Math.random() * 3,
    a: Math.random() * 6.28, va: -0.2 + Math.random() * 0.4,
    col: colors[Math.floor(Math.random() * colors.length)],
  }));
  const end = performance.now() + duration;
  (function tick() {
    ctx.clearRect(0, 0, c.width, c.height);
    for (const p of ps) {
      p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.col; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (performance.now() < end) requestAnimationFrame(tick); else c.remove();
  })();
}