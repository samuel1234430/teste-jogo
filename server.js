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
const glooWalls = [];
const teamMatches = new Map();
const TEAM_KILL_LIMIT = 30;
const WORLD_LIMIT = 85.65;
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

function findSpawn(excludeId, room, team = null) {
  let best = SPAWN_POINTS[0];
  let bestDistance = -1;
  const candidates = team === 'BLUE' ? SPAWN_POINTS.filter(([x]) => x < 0) : team === 'RED' ? SPAWN_POINTS.filter(([x]) => x > 0) : SPAWN_POINTS;
  for (const point of (candidates.length ? candidates : SPAWN_POINTS)) {
    const [x, z] = point;
    const nearest = [...players.values()]
      .filter(other => other.id !== excludeId && other.room === room)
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


// Geometria estática alinhada ao mapa do cliente para manter o servidor autoritativo.
const buildings = [
  [-33, -32, 12, 10], [33, -32, 12, 10], [-33, 32, 12, 10],
  [33, 32, 12, 10], [0, -39, 16, 9]
];
const decorativeTowers = [[-20, -36], [20, -36], [-20, 36], [20, 36]];
const climbTowers = [[-24, 0], [24, 0], [0, 25]];

function blocked(x, z, elevation = 0, room = null) {
  if (Math.abs(x) > WORLD_LIMIT - PLAYER_RADIUS || Math.abs(z) > WORLD_LIMIT - PLAYER_RADIUS) return true;
  const overlaps = (cx, cz, w, d, pad = PLAYER_RADIUS) =>
    Math.abs(x - cx) < w / 2 + pad && Math.abs(z - cz) < d / 2 + pad;
  if (obstacles.some(([ox, oz, w, d]) => overlaps(ox, oz, w, d))) return true;
  if (buildings.some(([bx, bz, w, d]) => overlaps(bx, bz, w + 1.25, d + 1.25))) return true;
  if (decorativeTowers.some(([tx, tz]) => overlaps(tx, tz, 5.8, 5.8, 0.5))) return true;
  if (elevation < 7.2 && climbTowers.some(([tx, tz]) => overlaps(tx, tz, 4.8, 4.8, 0.48))) return true;
  const now = Date.now();
  for (const wall of glooWalls) {
    if (wall.expiresAt <= now || (room && wall.room !== room)) continue;
    const dx=x-wall.x, dz=z-wall.z, c=Math.cos(wall.yaw), sn=Math.sin(wall.yaw);
    const localX=dx*c-dz*sn, localZ=dx*sn+dz*c;
    if (Math.abs(localX) < 3.8 + PLAYER_RADIUS && Math.abs(localZ) < 0.525 + PLAYER_RADIUS) return true;
  }
  return false;
}

function lineBlocked(x1, z1, x2, z2, room = null) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 0.2));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    const inside = (cx, cz, w, d) =>
      x >= cx - w / 2 && x <= cx + w / 2 &&
      z >= cz - d / 2 && z <= cz + d / 2;
    if (obstacles.some(([ox, oz, w, d]) => inside(ox, oz, w, d))) return true;
    if (buildings.some(([bx, bz, w, d]) => inside(bx, bz, w + 1.25, d + 1.25))) return true;
    if (decorativeTowers.some(([tx, tz]) => inside(tx, tz, 5.8, 5.8))) return true;
    if (climbTowers.some(([tx, tz]) => inside(tx, tz, 4.8, 4.8))) return true;
    const now=Date.now();
    for (const wall of glooWalls) {
      if(wall.expiresAt<=now || (room && wall.room!==room))continue;
      const dx=x-wall.x,dz=z-wall.z,c=Math.cos(wall.yaw),sn=Math.sin(wall.yaw);
      const lx=dx*c-dz*sn,lz=dx*sn+dz*c;
      if(Math.abs(lx)<=3.8 && Math.abs(lz)<=0.525)return true;
    }
  }
  return false;
}

function publicPlayer(p) {
  return { id: p.id, x: p.x, z: p.z, y: p.y || 0, yaw: p.yaw, health: p.health, kills: p.kills, team: p.team || null };
}

function getTeamMatch(room) {
  if (!teamMatches.has(room)) teamMatches.set(room, { blue: 0, red: 0, finished: false });
  return teamMatches.get(room);
}

function emitTeamScore(room) {
  const match = getTeamMatch(room);
  io.to(room).emit('teamScore', { blue: match.blue, red: match.red, limit: TEAM_KILL_LIMIT, finished: match.finished });
}

function sendStats(p) {
  const match = p.gameMode === 'team-deathmatch' ? getTeamMatch(p.room) : null;
  io.to(p.id).emit('stats', {
    health: p.health, kills: p.kills, team: p.team || null,
    teamScore: match ? { blue: match.blue, red: match.red, limit: TEAM_KILL_LIMIT, finished: match.finished } : null
  });
}

function normalizeRoom(value) {
  const room = String(value || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 14);
  return room.length >= 3 ? room : 'SALA-01';
}

function findPublicMatchRoom(excludeId) {
  for (let index = 1; index <= 100; index++) {
    const room = 'PUBLIC-TDM-' + String(index).padStart(2, '0');
    const occupants = [...players.values()].filter(q =>
      q.id !== excludeId && q.room === room && q.gameMode === 'team-deathmatch'
    ).length;
    const match = teamMatches.get(room);
    if (occupants < 10 && !(match && match.finished)) return room;
  }
  return 'PUBLIC-TDM-01';
}

function joinPlayerRoom(socket, p, requestedRoom, requestedMode = 'solo') {
  const room = normalizeRoom(requestedRoom);
  const gameMode = requestedMode === 'team-deathmatch' ? 'team-deathmatch' : 'solo';
  if (p.room === room && p.gameMode === gameMode) return;
  if (p.room && p.room !== room) {
    socket.leave(p.room);
    socket.to(p.room).emit('left', p.id);
  }
  p.room = room;
  p.gameMode = gameMode;
  socket.join(room);
  if (gameMode === 'team-deathmatch') {
    const roomPlayers = [...players.values()].filter(q => q.id !== p.id && q.room === room && q.gameMode === gameMode);
    const blueCount = roomPlayers.filter(q => q.team === 'BLUE').length;
    const redCount = roomPlayers.filter(q => q.team === 'RED').length;
    p.team = blueCount <= redCount ? 'BLUE' : 'RED';
    getTeamMatch(room);
  } else {
    p.team = null;
  }
  const spawn = findSpawn(p.id, room, p.team);
  p.x = spawn.x; p.z = spawn.z; p.y = 0; p.health = 100;
  const peers = [...players.values()].filter(q => q.id !== p.id && q.room === room).map(publicPlayer);
  const match = gameMode === 'team-deathmatch' ? getTeamMatch(room) : null;
  socket.emit('welcome', { id: p.id, room, mode: gameMode, self: publicPlayer(p), players: peers, teamScore: match ? { ...match, limit: TEAM_KILL_LIMIT } : null });
  socket.to(room).emit('joined', publicPlayer(p));
  if (gameMode === 'team-deathmatch') emitTeamScore(room);
  sendStats(p);
}

io.on('connection', socket => {
  const p = {
    id: socket.id, x: 0, z: 0, yaw: 0, y: 0,
    health: 100, kills: 0, room: null, team: null, gameMode: 'solo',
    lastMoveAt: 0, lastShotAt: 0
  };
  players.set(socket.id, p);
  joinPlayerRoom(socket, p, 'PUBLIC');

  socket.on('joinRoom', data => {
    if (!players.has(socket.id)) return;
    joinPlayerRoom(socket, p, data && data.room, data && data.mode);
  });

  // Matchmaking público: coloca o jogador na primeira sala TDM disponível (máx. 10).
  socket.on('quickPlay', () => {
    if (!players.has(socket.id)) return;
    const room = findPublicMatchRoom(socket.id);
    joinPlayerRoom(socket, p, room, 'team-deathmatch');
    socket.emit('quickPlayJoined', { room });
  });

  socket.on('move', data => {
    if (!data || !players.has(socket.id)) return;
    const now = Date.now();
    if (now - p.lastMoveAt < MOVE_INTERVAL_MS) return;
    p.lastMoveAt = now;
    const requestedX = Number(data.x), requestedZ = Number(data.z);
    if (!Number.isFinite(requestedX) || !Number.isFinite(requestedZ)) return;
    const dx = requestedX - p.x, dz = requestedZ - p.z;
    const distance = Math.hypot(dx, dz);
    const elapsedSeconds = Math.min((now - (p.lastAcceptedMoveAt || now - MOVE_INTERVAL_MS)) / 1000, 0.25);
    const maxStep = MAX_MOVE_SPEED * elapsedSeconds + MOVE_TOLERANCE;
    const scale = distance > maxStep ? maxStep / distance : 1;
    p.lastAcceptedMoveAt = now;
    const nextX = p.x + dx * scale, nextZ = p.z + dz * scale;
    const elevation = Number.isFinite(Number(data.y)) ? Math.max(0, Math.min(8.4, Number(data.y))) : p.y;
    if (!blocked(nextX, p.z, elevation, p.room)) p.x = nextX;
    if (!blocked(p.x, nextZ, elevation, p.room)) p.z = nextZ;
    if (Number.isFinite(Number(data.yaw))) p.yaw = Number(data.yaw);
    if (Number.isFinite(Number(data.y))) p.y = Math.max(0, Math.min(8.4, Number(data.y)));
    io.to(p.room).emit('moved', publicPlayer(p));
  });

  socket.on('placeGloo', data => {
    if (!data || !players.has(socket.id)) return;
    const now=Date.now();
    if (now-(p.lastGlooAt||0)<2500) return;
    const x=Number(data.x),z=Number(data.z),yaw=Number(data.yaw);
    if(!Number.isFinite(x)||!Number.isFinite(z)||!Number.isFinite(yaw))return;
    if(Math.hypot(x-p.x,z-p.z)>8.5)return;
    p.lastGlooAt=now;
    const wall={id:'gloo-'+socket.id+'-'+now,owner:socket.id,room:p.room,x,z,yaw,expiresAt:now+30000};
    glooWalls.push(wall);
    io.to(p.room).emit('glooPlaced',wall);
    setTimeout(()=>{const i=glooWalls.indexOf(wall);if(i>=0)glooWalls.splice(i,1);},30000);
  });

  socket.on('shoot', data => {
    if (!players.has(socket.id)) return;
    const now = Date.now();
    if (now - p.lastShotAt < SHOT_COOLDOWN_MS) return;
    p.lastShotAt = now;
    const yaw = Number(data && data.yaw);
    if (!Number.isFinite(yaw)) return;
    const dirX = -Math.sin(yaw), dirZ = -Math.cos(yaw);
    let target = null, closest = SHOT_RANGE;
    for (const other of players.values()) {
      if (other.id === p.id || other.room !== p.room) continue;
      if (p.gameMode === 'team-deathmatch' && other.team === p.team) continue;
      const vx = other.x - p.x, vz = other.z - p.z;
      const along = vx * dirX + vz * dirZ;
      if (along <= 0 || along >= closest) continue;
      const lateral = Math.abs(vx * dirZ - vz * dirX);
      if (lateral > SHOT_HALF_WIDTH || lineBlocked(p.x, p.z, other.x, other.z, p.room)) continue;
      closest = along; target = other;
    }
    if (!target) return;
    if (p.gameMode === 'team-deathmatch' && getTeamMatch(p.room).finished) return;
    target.health -= 25;
    if (target.health <= 0) {
      p.kills += 1; target.health = 100;
      if (p.gameMode === 'team-deathmatch' && target.team && p.team) {
        const match = getTeamMatch(p.room);
        if (!match.finished) {
          if (p.team === 'BLUE') match.blue += 1;
          else match.red += 1;
          if (match.blue >= TEAM_KILL_LIMIT || match.red >= TEAM_KILL_LIMIT) {
            match.finished = true;
            io.to(p.room).emit('teamMatchOver', { winner: match.blue >= TEAM_KILL_LIMIT ? 'BLUE' : 'RED', blue: match.blue, red: match.red });
          }
          emitTeamScore(p.room);
        }
      }
      const spawn = findSpawn(target.id, target.room, target.team);
      target.x = spawn.x; target.z = spawn.z; target.y = 0;
      io.to(p.room).emit('respawned', publicPlayer(target));
      sendStats(p);
    }
    sendStats(target);
    io.to(p.room).emit('hit', { shooterId: p.id, targetId: target.id });
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    if (p.room) {
      socket.to(p.room).emit('left', socket.id);
      if (p.gameMode === 'team-deathmatch') {
        const remaining = [...players.values()].some(q => q.room === p.room && q.gameMode === 'team-deathmatch');
        if (!remaining) teamMatches.delete(p.room);
      }
    }
  });
});

const port = process.env.PORT || 3000;
server.listen(port, '0.0.0.0', () => console.log('NEX STRIKE on ' + port));
