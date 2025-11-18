const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

// Serve static files
app.use(express.static('public'));

// Game state
const players = new Map();
let taggerId = null;
const caughtPlayers = new Set();

// Generate unique player ID
function generatePlayerId() {
  return Math.random().toString(36).substr(2, 9);
}

// Broadcast to all clients except sender
function broadcast(data, excludeId = null) {
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.playerId !== excludeId) {
      client.send(JSON.stringify(data));
    }
  });
}

// Send to specific client
function sendToClient(playerId, data) {
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.playerId === playerId) {
      client.send(JSON.stringify(data));
    }
  });
}

wss.on('connection', (ws) => {
  const playerId = generatePlayerId();
  ws.playerId = playerId;

  // First player becomes the tagger
  if (players.size === 0) {
    taggerId = playerId;
  }

  players.set(playerId, {
    id: playerId,
    x: Math.random() * 40 - 20,
    y: 1,
    z: Math.random() * 40 - 20,
    isTagger: playerId === taggerId,
    isCaught: false
  });

  console.log(`Player ${playerId} connected. Total players: ${players.size}`);

  // Send initial state to new player
  ws.send(JSON.stringify({
    type: 'init',
    playerId: playerId,
    players: Array.from(players.values()),
    taggerId: taggerId,
    caughtPlayers: Array.from(caughtPlayers)
  }));

  // Notify others about new player
  broadcast({
    type: 'playerJoined',
    player: players.get(playerId)
  }, playerId);

  ws.on('message', (message) => {
    try {
      const data = JSON.parse(message);

      switch (data.type) {
        case 'move':
          const player = players.get(playerId);
          if (player && !player.isCaught) {
            player.x = data.x;
            player.y = data.y;
            player.z = data.z;
            player.rotation = data.rotation;

            // Broadcast movement
            broadcast({
              type: 'playerMoved',
              playerId: playerId,
              x: data.x,
              y: data.y,
              z: data.z,
              rotation: data.rotation
            }, playerId);

            // Check collisions if this is the tagger
            if (playerId === taggerId) {
              checkCollisions(playerId);
            }
          }
          break;

        case 'resetGame':
          resetGame();
          break;
      }
    } catch (error) {
      console.error('Error processing message:', error);
    }
  });

  ws.on('close', () => {
    console.log(`Player ${playerId} disconnected`);
    players.delete(playerId);
    caughtPlayers.delete(playerId);

    // If tagger left, assign new tagger
    if (playerId === taggerId && players.size > 0) {
      taggerId = Array.from(players.keys())[0];
      const newTagger = players.get(taggerId);
      newTagger.isTagger = true;
      newTagger.isCaught = false;
      caughtPlayers.delete(taggerId);
    }

    broadcast({
      type: 'playerLeft',
      playerId: playerId,
      newTaggerId: taggerId
    });
  });
});

function checkCollisions(taggerId) {
  const tagger = players.get(taggerId);
  if (!tagger) return;

  players.forEach((player, playerId) => {
    if (playerId === taggerId || player.isCaught) return;

    const dx = tagger.x - player.x;
    const dy = tagger.y - player.y;
    const dz = tagger.z - player.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

    // Collision threshold
    if (distance < 2) {
      player.isCaught = true;
      caughtPlayers.add(playerId);

      broadcast({
        type: 'playerCaught',
        playerId: playerId,
        taggerId: taggerId
      });

      // Check if all players are caught
      if (caughtPlayers.size === players.size - 1) {
        setTimeout(() => {
          broadcast({
            type: 'gameOver',
            winnerId: taggerId
          });
        }, 2000);
      }
    }
  });
}

function resetGame() {
  caughtPlayers.clear();

  // Random new tagger
  const playerIds = Array.from(players.keys());
  if (playerIds.length > 0) {
    taggerId = playerIds[Math.floor(Math.random() * playerIds.length)];
  }

  // Reset all players
  players.forEach((player, id) => {
    player.isTagger = id === taggerId;
    player.isCaught = false;
    player.x = Math.random() * 40 - 20;
    player.y = 1;
    player.z = Math.random() * 40 - 20;
  });

  broadcast({
    type: 'gameReset',
    players: Array.from(players.values()),
    taggerId: taggerId
  });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
