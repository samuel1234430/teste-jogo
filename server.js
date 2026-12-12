const express=require('express');
const http=require('http');
const {Server}=require('socket.io');
const path=require('path');
const app=express(),server=http.createServer(app),io=new Server(server);
app.use(express.static(path.join(__dirname,'public')));
app.get('/health',(_,res)=>res.json({ok:true,game:'nex-strike'}));
const players=new Map();
io.on('connection',socket=>{
  const p={id:socket.id,x:(Math.random()-.5)*12,z:(Math.random()-.5)*12,yaw:0,health:100,kills:0};
  players.set(socket.id,p);
  socket.emit('welcome',{id:socket.id,players:[...players.values()]});
  socket.broadcast.emit('joined',p);
  socket.on('move',d=>{
    if(!players.has(socket.id)||!d)return;
    p.x=Math.max(-22,Math.min(22,Number(d.x)||0));
    p.z=Math.max(-22,Math.min(22,Number(d.z)||0));
    p.yaw=Number(d.yaw)||0;
    io.emit('moved',p);
  });
  socket.on('shoot',d=>{
    if(!players.has(socket.id)||!d)return;
    const yaw=Number(d.yaw)||0;
    let target=null,best=3.2;
    for(const other of players.values()){
      if(other.id===p.id)continue;
      const dx=other.x-p.x,dz=other.z-p.z,dist=Math.hypot(dx,dz);
      const angle=Math.atan2(-dx,-dz);
      const diff=Math.atan2(Math.sin(angle-yaw),Math.cos(angle-yaw));
      if(Math.abs(diff)<.16&&dist<best){best=dist;target=other;}
    }
    if(target){target.health-=25;if(target.health<=0){p.kills++;target.health=100;target.x=(Math.random()-.5)*16;target.z=(Math.random()-.5)*16;}io.emit('stats',{id:target.id,health:target.health,kills:p.kills});}
  });
  socket.on('disconnect',()=>{players.delete(socket.id);io.emit('left',socket.id);});
});
const port=process.env.PORT||3000;server.listen(port,'0.0.0.0',()=>console.log('NEX STRIKE on '+port));