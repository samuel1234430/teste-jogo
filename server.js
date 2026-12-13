const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, 'public')));
app.get('/health', (_, res) => res.json({ ok: true, game: 'nex-strike' }));

const players = new Map();
const WORLD_LIMIT = 47.65;
const PLAYER_RADIUS = 0.45;
const MOVE_INTERVAL_MS = 45;
const MAX_MOVE_SPEED = 18.5;
const MOVE_TOLERANCE = 0.12;
const SHOT_COOLDOWN_MS = 250;
const SHOT_RANGE = 26;
const SHOT_HALF_WIDTH = 0.72;

// Pontos de entrada distribuídos pelo mapa para evitar jogadores empilhados.
const SPAWN_POINTS = [
  [-20, -20], [20, -20], [-20, 20], [20, 20],
  [0, -20], [20, 0], [0, 20], [-20, 0]
];

function findSpawn(excludeId) {
  let best = SPAWN_POINTS[0];
  let bestDistance = -1;
  for (const point of SPAWN_POINTS) {
    const [x, z] = point;
    const nearest = [...players.values()]
      .filter(other => other.id !== excludeId)
      .reduce((min, other) => Math.min(min, Math.hypot(other.x - x, other.z - z)), Infinity);
    if (nearest > bestDistance) {
      best = point;
      bestDistance = nearest;
    }
  }
  return { x: best[0], z: best[1] };
}

// Retângulos compartilhados com o cliente: x, z, largura, profundidade.
const obstacles = [
  [-10, -8, 3, 3], [8, -9, 3, 3], [-9, 9, 3, 3], [9, 8, 3, 3],
  [0, -13, 5, 2], [0, 13, 5, 2], [-14, 0, 2, 5], [14, 0, 2, 5],
  [-5, 2, 2, 5], [5, -2, 2, 5], [-15, -15, 3, 3], [15, 15, 3, 3]
];

function blocked(x, z) {
  if (Math.abs(x) > WORLD_LIMIT - PLAYER_RADIUS || Math.abs(z) > WORLD_LIMIT - PLAYER_RADIUS) return true;
  return obstacles.some(([ox, oz, w, d]) =>
    Math.abs(x - ox) < w / 2 + PLAYER_RADIUS &&
    Math.abs(z - oz) < d / 2 + PLAYER_RADIUS
  );
}

function lineBlocked(x1, z1, x2, z2) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.2));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    if (obstacles.some(([ox, oz, w, d]) =>
      x >= ox - w / 2 && x <= ox + w / 2 &&
      z >= oz - d / 2 && z <= oz + d / 2
    )) return true;
  }
  return false;
}

function publicPlayer(p) {
  return { id: p.id, x: p.x, z: p.z, y: p.y || 0, yaw: p.yaw, health: p.health, kills: p.kills };
}

function sendStats(p) {
  io.to(p.id).emit('stats', { health: p.health, kills: p.kills });
}

io.on('connection', socket => {
  const spawn = findSpawn(socket.id);
  const p = {
    id: socket.id,
    x: spawn.x,
    z: spawn.z,
    yaw: 0,
    y: 0,
    health: 100,
    kills: 0,
    lastMoveAt: 0,
    lastShotAt: 0
  };
  players.set(socket.id, p);
  socket.emit('welcome', { id: p.id, self: publicPlayer(p), players: [...players.values()].filter(q => q.id !== p.id).map(publicPlayer) });
  socket.broadcast.emit('joined', publicPlayer(p));
  sendStats(p);

  socket.on('move', data => {
    if (!data || !players.has(socket.id)) return;
    const now = Date.now();
    if (now - p.lastMoveAt < MOVE_INTERVAL_MS) return;
    p.lastMoveAt = now;

    const requestedX = Number(data.x);
    const requestedZ = Number(data.z);
    if (!Number.isFinite(requestedX) || !Number.isFinite(requestedZ)) return;

    const dx = requestedX - p.x;
    const dz = requestedZ - p.z;
    const distance = Math.hypot(dx, dz);
    const elapsedSeconds = Math.min((now - (p.lastAcceptedMoveAt || now - MOVE_INTERVAL_MS)) / 1000, 0.25);
    const maxStep = MAX_MOVE_SPEED * elapsedSeconds + MOVE_TOLERANCE;
    const scale = distance > maxStep ? maxStep / distance : 1;
    p.lastAcceptedMoveAt = now;
    const nextX = p.x + dx * scale;
    const nextZ = p.z + dz * scale;

    // Desliza ao longo de paredes em vez de atravessar obstáculos.
    if (!blocked(nextX, p.z)) p.x = nextX;
    if (!blocked(p.x, nextZ)) p.z = nextZ;
    if (Number.isFinite(Number(data.yaw))) p.yaw = Number(data.yaw);
    if (Number.isFinite(Number(data.y))) p.y = Math.max(0, Math.min(7.8, Number(data.y)));

    io.emit('moved', publicPlayer(p));
  });

  socket.on('shoot', data => {
    if (!players.has(socket.id)) return;
    const now = Date.now();
    if (now - p.lastShotAt < SHOT_COOLDOWN_MS) return;
    p.lastShotAt = now;
    const yaw = Number(data && data.yaw);
    if (!Number.isFinite(yaw)) return;

    const dirX = -Math.sin(yaw);
    const dirZ = -Math.cos(yaw);
    let target = null;
    let closest = SHOT_RANGE;

    for (const other of players.values()) {
      if (other.id === p.id) continue;
      const vx = other.x - p.x;
      const vz = other.z - p.z;
      const along = vx * dirX + vz * dirZ;
      if (along <= 0 || along >= closest) continue;
      const lateral = Math.abs(vx * dirZ - vz * dirX);
      if (lateral > SHOT_HALF_WIDTH) continue;
      if (lineBlocked(p.x, p.z, other.x, other.z)) continue;
      closest = along;
      target = other;
    }

    if (!target) return;
    target.health -= 25;
    if (target.health <= 0) {
      p.kills += 1;
      target.health = 100;
      const spawn = findSpawn(target.id);
      target.x = spawn.x;
      target.z = spawn.z;
      target.y = 0;
      io.emit('respawned', publicPlayer(target));
      sendStats(p);
    }
    sendStats(target);
    io.emit('hit', { shooterId: p.id, targetId: target.id });
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('left', socket.id);
  });
});

const port = process.env.PORT || 3000;
server.listen(port, '0.0.0.0', () => console.log('NEX STRIKE on ' + port));
