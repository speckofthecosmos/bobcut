function drawHarbor(c, W, H, T) {
  const k = H / 1080, p = Math.max(0, Math.min(1, T / SCENES.A.len)), hor = H * 0.62;
  let g = c.createLinearGradient(0, 0, 0, hor);
  g.addColorStop(0, `hsl(${250 - 50 * p} 45% ${18 + 18 * p}%)`);
  g.addColorStop(1, `hsl(${10 + 32 * p} 78% ${56 + 12 * p}%)`);
  c.fillStyle = g; c.fillRect(0, 0, W, hor + 2);
  const sx = W * (0.08 + 0.84 * p), sy = H * (0.58 - 0.4 * Math.sin(Math.PI * p));
  c.fillStyle = `hsl(${36 + 12 * p} 96% 72%)`; c.beginPath(); c.arc(sx, sy, 50 * k, 0, 7); c.fill();
  // far hills
  c.fillStyle = `hsl(${238 - 14 * p} 22% ${24 + 10 * p}%)`;
  c.beginPath(); c.moveTo(0, hor + 1);
  for (let x = 0; x <= W + 12 * k; x += 12 * k) { const wx = x / k + T * 35; c.lineTo(x, hor - 42 * k - (Math.sin(wx / 230) * 34 + Math.sin(wx / 83) * 12) * k); }
  c.lineTo(W, hor + 1); c.closePath(); c.fill();
  // near headlands
  c.fillStyle = `hsl(150 20% ${14 + 8 * p}%)`;
  c.beginPath(); c.moveTo(0, hor + 1);
  for (let x = 0; x <= W + 10 * k; x += 10 * k) { const wx = x / k + T * 90; const s = Math.sin(wx / 420); c.lineTo(x, hor - Math.max(0, s) ** 1.6 * 120 * k); }
  c.lineTo(W, hor + 1); c.closePath(); c.fill();
  // sea
  g = c.createLinearGradient(0, hor, 0, H);
  g.addColorStop(0, `hsl(${212 - 10 * p} 45% ${30 + 8 * p}%)`); g.addColorStop(1, 'hsl(222 60% 11%)');
  c.fillStyle = g; c.fillRect(0, hor, W, H - hor);
  c.fillStyle = `hsla(${36 + 12 * p} 96% 72% / .35)`;
  for (let i = 0; i < 9; i++) { const y = hor + (i + 1) ** 1.5 * 9 * k; const w = (70 - i * 4) * k; c.fillRect(sx - w / 2 + Math.sin(T * 3 + i) * 8 * k, y, w, 3 * k); }
  c.strokeStyle = 'rgba(255,255,255,.16)'; c.lineWidth = 2 * k;
  for (let i = 0; i < 8; i++) {
    const y = hor + 20 * k + i * i * 7 * k + i * 12 * k, sp = 60 + i * 30, len = (40 + i * 14) * k, gap = (160 + i * 40) * k;
    const off = ((T * sp * k) % gap + gap) % gap;
    c.beginPath(); for (let x = -off; x < W; x += gap) { c.moveTo(x, y); c.lineTo(x + len, y); } c.stroke();
  }
  // numbered buoys: the camera moves 150 units a second, one buoy every 4 s
  const cam = T * 150, sp = 600;
  for (let n = Math.floor((cam - W / k) / sp) - 1; n <= Math.floor((cam + W / k) / sp) + 1; n++) {
    if (n < 0) continue;
    const x = (n * sp - cam + 0.62 * W / k) * k;
    if (x < -120 * k || x > W + 120 * k) continue;
    const y = hor + 150 * k + Math.sin(T * 2.2 + n) * 5 * k;
    c.strokeStyle = '#ddd'; c.lineWidth = 4 * k; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 120 * k); c.stroke();
    c.fillStyle = '#f0f0f0'; c.fillRect(x, y - 120 * k, 74 * k, 52 * k);
    c.fillStyle = '#111'; c.font = `700 ${40 * k}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(n + 1), x + 37 * k, y - 93 * k);
    c.fillStyle = '#e5484d'; c.beginPath(); c.moveTo(x - 30 * k, y); c.lineTo(x + 30 * k, y); c.lineTo(x + 18 * k, y + 34 * k); c.lineTo(x - 18 * k, y + 34 * k); c.closePath(); c.fill();
  }
  // boat
  const bx = 0.47 * W, by = hor + 250 * k + Math.sin(T * 2.1) * 7 * k;
  c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 3 * k;
  for (let i = 1; i <= 4; i++) { const wx = bx - 90 * k - i * 55 * k - ((T * 40) % 55) * k; c.beginPath(); c.moveTo(wx, by + 24 * k); c.lineTo(wx - 30 * k, by + 24 * k); c.stroke(); }
  c.fillStyle = '#1b1b1f'; c.beginPath(); c.moveTo(bx - 100 * k, by); c.lineTo(bx + 110 * k, by); c.lineTo(bx + 75 * k, by + 34 * k); c.lineTo(bx - 75 * k, by + 34 * k); c.closePath(); c.fill();
  c.strokeStyle = '#1b1b1f'; c.lineWidth = 5 * k; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx, by - 200 * k); c.stroke();
  c.fillStyle = '#f4f1ea'; c.beginPath(); c.moveTo(bx + 6 * k, by - 195 * k); c.lineTo(bx + 6 * k, by - 12 * k); c.lineTo(bx + 120 * k, by - 12 * k); c.closePath(); c.fill();
  c.fillStyle = '#d9d2c3'; c.beginPath(); c.moveTo(bx - 6 * k, by - 170 * k); c.lineTo(bx - 6 * k, by - 12 * k); c.lineTo(bx - 80 * k, by - 12 * k); c.closePath(); c.fill();
}
function drawPark(c, W, H, T) {
  const k = H / 1080, p = Math.max(0, Math.min(1, T / SCENES.B.len)), ground = H * 0.7;
  c.fillStyle = '#9fd8e8'; c.fillRect(0, 0, W, ground);
  c.fillStyle = '#5c9e3c'; c.fillRect(0, ground, W, H - ground);
  c.fillStyle = '#4b8a2f';
  for (let i = 0; i < 18; i++) c.fillRect((i * 97) % W, ground + 40 * k + (i % 4) * 60 * k, 60 * k, 6 * k);
  [[0.12, 1], [0.3, 0.8], [0.82, 1.1]].forEach(([fx, s]) => {
    const x = fx * W; c.fillStyle = '#6b4a2b'; c.fillRect(x - 10 * k * s, ground - 140 * k * s, 20 * k * s, 140 * k * s);
    c.fillStyle = '#2f6b2a'; c.beginPath(); c.arc(x, ground - 170 * k * s, 80 * k * s, 0, 7); c.fill();
  });
  // clock: one turn over the clip
  const cx = W * 0.5, cy = H * 0.2, r = 90 * k;
  c.fillStyle = '#fff'; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill();
  c.strokeStyle = '#222'; c.lineWidth = 6 * k; c.stroke();
  c.beginPath(); c.moveTo(cx, cy); const a = -Math.PI / 2 + p * Math.PI * 2; c.lineTo(cx + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8); c.stroke();
  // bouncing ball crossing the frame
  const bx = W * (0.08 + 0.84 * p), by = ground - 40 * k - Math.abs(Math.sin(T * 2.6)) * H * 0.32;
  c.fillStyle = 'rgba(0,0,0,.2)'; c.beginPath(); c.ellipse(bx, ground + 10 * k, 50 * k, 12 * k, 0, 0, 7); c.fill();
  c.fillStyle = '#ff6a00'; c.beginPath(); c.arc(bx, by, 40 * k, 0, 7); c.fill();
}
function drawPhoto(c, W, H, v) {
  const k = H / 1080;
  if (v === 0) {
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0d1030'); g.addColorStop(1, '#3a2f6b'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff'; for (let i = 0; i < 90; i++) { const x = (i * 211) % W, y = (i * 97) % (H * 0.55); c.fillRect(x, y, (i % 3 + 1) * k * 2, (i % 3 + 1) * k * 2); }
    c.fillStyle = '#f2f0e6'; c.beginPath(); c.arc(W * 0.75, H * 0.2, 60 * k, 0, 7); c.fill();
    c.fillStyle = '#1a1838'; c.beginPath(); c.moveTo(0, H); c.lineTo(W * 0.25, H * 0.45); c.lineTo(W * 0.45, H * 0.7); c.lineTo(W * 0.65, H * 0.4); c.lineTo(W, H * 0.8); c.lineTo(W, H); c.fill();
    c.fillStyle = '#e8e6f5'; c.beginPath(); c.moveTo(W * 0.65, H * 0.4); c.lineTo(W * 0.6, H * 0.47); c.lineTo(W * 0.7, H * 0.47); c.closePath(); c.fill();
  } else if (v === 1) {
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#ff9a3c'); g.addColorStop(1, '#ffd29a'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    c.fillStyle = '#fff3c4'; c.beginPath(); c.arc(W * 0.3, H * 0.45, 110 * k, 0, 7); c.fill();
    ['#c8631f', '#a74a12', '#7a330a'].forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.moveTo(0, H); for (let x = 0; x <= W; x += 20) c.lineTo(x, H * (0.55 + i * 0.12) + Math.sin(x / (180 + i * 60) + i) * 40 * k); c.lineTo(W, H); c.fill(); });
  } else {
    c.fillStyle = '#cfd8d0'; c.fillRect(0, 0, W, H);
    for (let row = 0; row < 3; row++) {
      c.fillStyle = ['#8fa594', '#5d7a63', '#2e4a35'][row];
      for (let i = 0; i < 14; i++) { const x = ((i * 157 + row * 70) % (W + 100)) - 50, h = (200 + row * 120 + (i % 3) * 40) * k, y = H * (0.6 + row * 0.15); c.beginPath(); c.moveTo(x, y - h); c.lineTo(x - 50 * k, y); c.lineTo(x + 50 * k, y); c.fill(); }
    }
  }
}

// Draws one picture of a leaf at local time u. Output frame is 16:9; other shapes are fitted (that is the re-encode).
function drawLeafFrame(c, W, H, leaf, u, overlays) {
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  if (leaf.k === 'photo') {
    drawPhoto(c, W, H, leaf.v);
    if (overlays) badge(c, 0, 0, W, H, PHOTO_COLORS[leaf.v], 'photo', leafName(leaf), 'still');
    return;
  }
  const clip = CLIPS[leaf.clip];
  const src = Math.min(leaf.in + u, leaf.out - 1e-4);
  const T = clip.s0 + fmod(src, clip.pass);
  const ar = clip.w / clip.h;
  let rw = W, rh = W / ar; if (rh > H) { rh = H; rw = H * ar; }
  const rx = (W - rw) / 2, ry = (H - rh) / 2;
  c.save(); c.beginPath(); c.rect(rx, ry, rw, rh); c.clip();
  if (clip.scene === 'A') { const LW = rh * 16 / 9; c.translate(rx - (LW - rw) / 2, ry); drawHarbor(c, LW, rh, T); }
  else { c.translate(rx, ry); drawPark(c, rw, rh, T); }
  c.restore();
  if (overlays) {
    const num = (clip.name.match(/(\d+)\./) || [])[1] || '';
    const passTxt = clip.reps > 1 ? `pass ${Math.min(clip.reps, Math.floor((src + 1e-6) / clip.pass) + 1)} of ${clip.reps}` : '';
    badge(c, rx, ry, rw, rh, clip.color, num, clip.name, passTxt);
    ruler(c, rx, ry, rw, rh, clip.scene, T);
  }
}
function badge(c, rx, ry, rw, rh, col, big, name, sub) {
  const s = Math.min(rw, rh * 16 / 9) / 1920;
  const fs = Math.max(18, 92 * s), pad = 14 * s + 6;
  c.font = `800 ${fs}px system-ui, sans-serif`;
  const bw = Math.max(c.measureText(big).width + pad * 2, fs * 1.6), bh = fs * 1.25;
  const x = rx + rw - bw - 18 * s - 8, y = ry + 18 * s + 8;
  c.fillStyle = col; roundRect(c, x, y, bw, bh, 8 * s + 3); c.fill();
  c.fillStyle = '#111'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(big, x + bw / 2, y + bh / 2 + fs * 0.04);
  c.font = `600 ${Math.max(11, 26 * s)}px system-ui, sans-serif`; c.textAlign = 'right'; c.textBaseline = 'top';
  c.fillStyle = 'rgba(0,0,0,.55)'; c.fillText(name, x + bw + 1, y + bh + 9 * s + 4);
  c.fillStyle = '#fff'; c.fillText(name, x + bw, y + bh + 8 * s + 3);
  if (sub) { c.fillStyle = 'rgba(255,255,255,.85)'; c.fillText(sub, x + bw, y + bh + 40 * s + 8); }
}
function ruler(c, rx, ry, rw, rh, scene, T) {
  const s = Math.min(rw, rh * 16 / 9) / 1920, sc = SCENES[scene];
  const h = Math.max(4, 10 * s), m = 24 * s + 6, y = ry + rh - m - h, x0 = rx + m, x1 = rx + rw - m;
  c.fillStyle = 'rgba(0,0,0,.45)'; roundRect(c, x0 - 4, y - 24 * s - 18, x1 - x0 + 8, h + 24 * s + 24, 6); c.fill();
  c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(x0, y, x1 - x0, h);
  const px = x0 + (x1 - x0) * Math.min(1, T / sc.len);
  c.fillStyle = 'rgba(255,255,255,.75)'; c.fillRect(x0, y, px - x0, h);
  c.fillStyle = '#fff'; c.fillRect(px - 2, y - 4, 4, h + 8);
  c.font = `600 ${Math.max(10, 22 * s)}px system-ui, sans-serif`; c.textAlign = 'left'; c.textBaseline = 'bottom';
  c.fillText(`${sc.name} scene ${fmtShort(T)}`, x0, y - 5);
}
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
