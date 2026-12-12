const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
app.use(express.static(path.join(__dirname, 'public')));
const players = new Map();
io.on('connection', socket => {
  players.set(socket.id, { id: socket.id, x: 0, z: 0, yaw: 0, room: 'default' });
  socket.on('join', data => {
    const p = players.get(socket.id);
    p.room = `${data.mode || 'game'}:${data.map || 'city'}:${data.kind || 'team'}`;
    socket.join(p.room);
  });
  socket.on('move', data => {
    const p = players.get(socket.id);
    if (!p) return;
    // Server clamps position to the arena bounds; authoritative collision validation
    // should be expanded before public deployment.
    p.x = Math.max(-22, Math.min(22, Number(data.x) || 0));
    p.z = Math.max(-22, Math.min(22, Number(data.z) || 0));
    p.yaw = Number(data.yaw) || 0;
    io.to(p.room).emit('state', { players: [...players.values()].filter(q => q.room === p.room) });
  });
  socket.on('disconnect', () => {
    const p = players.get(socket.id);
    players.delete(socket.id);
    if (p) io.to(p.room).emit('playerLeft', socket.id);
  });
});
server.listen(process.env.PORT || 3000, () => console.log('Bloco FPS em http://localhost:3000'));
