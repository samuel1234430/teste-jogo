#!/usr/bin/env node
'use strict';

// QA-only multiplayer bots. Run against a local/test server, never as a production service.
// Usage: npm run test:bots -- http://localhost:3000 4 30000

const { io } = require('socket.io-client');

const baseUrl = process.argv[2] || 'http://localhost:3000';
const botCount = Math.max(1, Math.min(12, Number(process.argv[3]) || 4));
const durationMs = Math.max(5000, Math.min(180000, Number(process.argv[4]) || 30000));
const bots = [];
const totals = { connected: 0, moves: 0, shots: 0, hits: 0, stats: 0, disconnects: 0 };

function makeBot(index) {
  const socket = io(baseUrl, { reconnection: false, timeout: 8000 });
  const state = {
    socket,
    id: null,
    x: 0,
    z: 0,
    yaw: 0,
    players: new Map(),
    moveTimer: null,
    shootTimer: null
  };

  socket.on('connect', () => {
    totals.connected++;
    console.log('[BOT ' + index + '] conectado: ' + socket.id);
  });

  socket.on('welcome', data => {
    state.id = data.id;
    if (data.self) {
      state.x = data.self.x;
      state.z = data.self.z;
    }
    (data.players || []).forEach(p => state.players.set(p.id, p));
  });

  socket.on('joined', p => state.players.set(p.id, p));
  socket.on('moved', p => {
    if (p.id === state.id) {
      state.x = p.x;
      state.z = p.z;
    }
    state.players.set(p.id, p);
  });
  socket.on('left', id => state.players.delete(id));
  socket.on('stats', () => { totals.stats++; });
  socket.on('hit', hit => {
    if (hit.shooterId === state.id || hit.targetId === state.id) totals.hits++;
  });
  socket.on('connect_error', err => console.error('[BOT ' + index + '] falha:', err.message));
  socket.on('disconnect', () => { totals.disconnects++; });

  state.moveTimer = setInterval(() => {
    if (!socket.connected || !state.id) return;

    // Move around a separate patrol point so bots spread out instead of stacking at spawn.
    const angle = (index / botCount) * Math.PI * 2 + Date.now() / 9000;
    const patrolX = Math.cos(angle) * 15;
    const patrolZ = Math.sin(angle) * 15;
    let dx = patrolX - state.x;
    let dz = patrolZ - state.z;
    const distance = Math.hypot(dx, dz) || 1;
    const step = Math.min(0.18, distance);
    const nextX = state.x + (dx / distance) * step;
    const nextZ = state.z + (dz / distance) * step;
    state.yaw = Math.atan2(-dx, -dz);
    socket.emit('move', { x: nextX, z: nextZ, yaw: state.yaw });
    totals.moves++;
  }, 55);

  state.shootTimer = setInterval(() => {
    if (!socket.connected || !state.id) return;
    let target = null;
    let best = Infinity;
    for (const p of state.players.values()) {
      if (p.id === state.id) continue;
      const distance = Math.hypot(p.x - state.x, p.z - state.z);
      if (distance < best) { best = distance; target = p; }
    }
    if (!target) return;
    state.yaw = Math.atan2(-(target.x - state.x), -(target.z - state.z));
    socket.emit('shoot', { yaw: state.yaw });
    totals.shots++;
  }, 300 + index * 35);

  bots.push(state);
}

console.log('Iniciando ' + botCount + ' bots contra ' + baseUrl + ' por ' + (durationMs / 1000) + 's');
for (let i = 0; i < botCount; i++) makeBot(i + 1);

setTimeout(() => {
  for (const bot of bots) {
    clearInterval(bot.moveTimer);
    clearInterval(bot.shootTimer);
    bot.socket.disconnect();
  }
  console.log('\nResumo do teste de bots:');
  console.log(JSON.stringify(totals, null, 2));
  console.log('Teste encerrado. Verifique também os logs do servidor e os eventos de erro.');
  process.exit(totals.connected === botCount ? 0 : 1);
}, durationMs);
