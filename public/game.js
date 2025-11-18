import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';

// Game state
let scene, camera, renderer, controls;
let ws;
let playerId = null;
let players = new Map();
let localPlayer = null;
let taggerId = null;
let caughtPlayers = new Set();

// Movement
const moveSpeed = 0.15;
const keys = {
    w: false,
    a: false,
    s: false,
    d: false
};

// Animation state
const animations = new Map();

// Initialize Three.js scene
function initScene() {
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x87CEEB);
    scene.fog = new THREE.Fog(0x87CEEB, 0, 100);

    camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 5, 10);

    renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    document.body.appendChild(renderer.domElement);

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
    directionalLight.position.set(50, 50, 50);
    directionalLight.castShadow = true;
    directionalLight.shadow.mapSize.width = 2048;
    directionalLight.shadow.mapSize.height = 2048;
    directionalLight.shadow.camera.far = 200;
    directionalLight.shadow.camera.left = -50;
    directionalLight.shadow.camera.right = 50;
    directionalLight.shadow.camera.top = 50;
    directionalLight.shadow.camera.bottom = -50;
    scene.add(directionalLight);

    // Ground
    createGround();

    // Controls
    controls = new PointerLockControls(camera, document.body);

    document.body.addEventListener('click', () => {
        controls.lock();
    });

    controls.addEventListener('lock', () => {
        document.getElementById('controls').style.display = 'none';
    });

    controls.addEventListener('unlock', () => {
        document.getElementById('controls').style.display = 'block';
    });

    // Keyboard events
    document.addEventListener('keydown', (e) => {
        if (e.key.toLowerCase() in keys) {
            keys[e.key.toLowerCase()] = true;
        }
    });

    document.addEventListener('keyup', (e) => {
        if (e.key.toLowerCase() in keys) {
            keys[e.key.toLowerCase()] = false;
        }
    });

    window.addEventListener('resize', () => {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
    });

    // Reset button
    document.getElementById('resetBtn').addEventListener('click', () => {
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'resetGame' }));
        }
    });
}

function createGround() {
    // Voxel-style ground
    const groundSize = 50;
    const voxelSize = 2;

    for (let x = -groundSize; x < groundSize; x += voxelSize) {
        for (let z = -groundSize; z < groundSize; z += voxelSize) {
            const isLight = ((x / voxelSize) + (z / voxelSize)) % 2 === 0;
            const geometry = new THREE.BoxGeometry(voxelSize, 0.2, voxelSize);
            const material = new THREE.MeshLambertMaterial({
                color: isLight ? 0x90EE90 : 0x7CCD7C
            });
            const cube = new THREE.Mesh(geometry, material);
            cube.position.set(x + voxelSize / 2, -0.1, z + voxelSize / 2);
            cube.receiveShadow = true;
            scene.add(cube);
        }
    }
}

// Create voxel stick model (tagger)
function createStickModel() {
    const group = new THREE.Group();

    // Stick body - vertical cylinder made of voxels
    const stickHeight = 3;
    const voxelSize = 0.3;

    for (let y = 0; y < stickHeight; y += voxelSize) {
        const geometry = new THREE.BoxGeometry(voxelSize, voxelSize, voxelSize);
        const material = new THREE.MeshLambertMaterial({ color: 0x8B4513 }); // Brown
        const voxel = new THREE.Mesh(geometry, material);
        voxel.position.y = y;
        voxel.castShadow = true;
        group.add(voxel);
    }

    // Top marker
    const topGeometry = new THREE.BoxGeometry(voxelSize * 1.5, voxelSize, voxelSize * 1.5);
    const topMaterial = new THREE.MeshLambertMaterial({ color: 0xFF0000 }); // Red
    const top = new THREE.Mesh(topGeometry, topMaterial);
    top.position.y = stickHeight;
    top.castShadow = true;
    group.add(top);

    return group;
}

// Create voxel ring model (runner)
function createRingModel() {
    const group = new THREE.Group();
    const radius = 0.6;
    const thickness = 0.25;
    const voxelSize = 0.2;
    const segments = 16;

    // Create ring from voxels
    for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;

        const geometry = new THREE.BoxGeometry(voxelSize, thickness, voxelSize);
        const material = new THREE.MeshLambertMaterial({ color: 0xFFD700 }); // Gold
        const voxel = new THREE.Mesh(geometry, material);
        voxel.position.set(x, 1.5, z);
        voxel.castShadow = true;
        group.add(voxel);
    }

    // Center sphere
    const centerGeometry = new THREE.BoxGeometry(0.3, 0.3, 0.3);
    const centerMaterial = new THREE.MeshLambertMaterial({ color: 0xFFA500 }); // Orange
    const center = new THREE.Mesh(centerGeometry, centerMaterial);
    center.position.y = 1.5;
    center.castShadow = true;
    group.add(center);

    return group;
}

// Create caught animation (ring sliding onto stick)
function createCaughtAnimation(stickPlayer, ringPlayer) {
    const ringModel = ringPlayer.model;
    const stickModel = stickPlayer.model;

    const startPos = ringModel.position.clone();
    const endPos = stickModel.position.clone();
    endPos.y += 0.5 + (caughtPlayers.size * 0.3); // Stack rings on stick

    let progress = 0;
    const duration = 1.5; // seconds

    return {
        update: (deltaTime) => {
            progress += deltaTime / duration;
            if (progress >= 1) {
                ringModel.position.copy(endPos);
                return true; // Animation complete
            }

            // Smooth interpolation
            const t = easeInOutCubic(progress);
            ringModel.position.lerpVectors(startPos, endPos, t);

            // Rotate during animation
            ringModel.rotation.y += deltaTime * 5;

            return false;
        }
    };
}

function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// WebSocket connection
function connectWebSocket() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}`;

    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
        console.log('Connected to server');
        updateStatus('Подключен');
    };

    ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        handleServerMessage(data);
    };

    ws.onclose = () => {
        console.log('Disconnected from server');
        updateStatus('Отключен');
        setTimeout(connectWebSocket, 2000);
    };

    ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        updateStatus('Ошибка подключения');
    };
}

function handleServerMessage(data) {
    switch (data.type) {
        case 'init':
            playerId = data.playerId;
            taggerId = data.taggerId;
            caughtPlayers = new Set(data.caughtPlayers);

            data.players.forEach(playerData => {
                if (playerData.id === playerId) {
                    createLocalPlayer(playerData);
                } else {
                    createRemotePlayer(playerData);
                }
            });

            updateUI();
            break;

        case 'playerJoined':
            createRemotePlayer(data.player);
            updateUI();
            break;

        case 'playerLeft':
            removePlayer(data.playerId);
            if (data.newTaggerId) {
                taggerId = data.newTaggerId;
                updatePlayerModels();
            }
            updateUI();
            break;

        case 'playerMoved':
            const player = players.get(data.playerId);
            if (player && player.id !== playerId) {
                player.targetX = data.x;
                player.targetY = data.y;
                player.targetZ = data.z;
                player.targetRotation = data.rotation;
            }
            break;

        case 'playerCaught':
            caughtPlayers.add(data.playerId);
            const caughtPlayer = players.get(data.playerId);
            const tagger = players.get(data.taggerId);

            if (caughtPlayer && tagger) {
                const animation = createCaughtAnimation(tagger, caughtPlayer);
                animations.set(data.playerId, animation);
            }

            updateUI();
            break;

        case 'gameOver':
            showGameOver(data.winnerId);
            break;

        case 'gameReset':
            resetGameState(data.players, data.taggerId);
            break;
    }
}

function createLocalPlayer(playerData) {
    const model = playerData.isTagger ? createStickModel() : createRingModel();
    model.position.set(playerData.x, playerData.y, playerData.z);
    scene.add(model);

    localPlayer = {
        id: playerData.id,
        model: model,
        x: playerData.x,
        y: playerData.y,
        z: playerData.z,
        isTagger: playerData.isTagger,
        isCaught: playerData.isCaught
    };

    players.set(playerData.id, localPlayer);

    // Position camera behind player
    camera.position.set(playerData.x, playerData.y + 5, playerData.z + 10);
}

function createRemotePlayer(playerData) {
    const model = playerData.isTagger ? createStickModel() : createRingModel();
    model.position.set(playerData.x, playerData.y, playerData.z);
    scene.add(model);

    const player = {
        id: playerData.id,
        model: model,
        x: playerData.x,
        y: playerData.y,
        z: playerData.z,
        targetX: playerData.x,
        targetY: playerData.y,
        targetZ: playerData.z,
        targetRotation: 0,
        isTagger: playerData.isTagger,
        isCaught: playerData.isCaught
    };

    players.set(playerData.id, player);
}

function removePlayer(playerId) {
    const player = players.get(playerId);
    if (player) {
        scene.remove(player.model);
        players.delete(playerId);
        animations.delete(playerId);
    }
}

function updatePlayerModels() {
    players.forEach(player => {
        scene.remove(player.model);
        player.isTagger = player.id === taggerId;
        player.model = player.isTagger ? createStickModel() : createRingModel();
        player.model.position.set(player.x, player.y, player.z);
        scene.add(player.model);
    });
}

function resetGameState(playersData, newTaggerId) {
    taggerId = newTaggerId;
    caughtPlayers.clear();
    animations.clear();

    document.getElementById('gameOver').style.display = 'none';

    playersData.forEach(playerData => {
        const player = players.get(playerData.id);
        if (player) {
            player.x = playerData.x;
            player.y = playerData.y;
            player.z = playerData.z;
            player.isTagger = playerData.isTagger;
            player.isCaught = false;

            // Update model
            scene.remove(player.model);
            player.model = playerData.isTagger ? createStickModel() : createRingModel();
            player.model.position.set(playerData.x, playerData.y, playerData.z);
            scene.add(player.model);
        }
    });

    updateUI();
}

function showGameOver(winnerId) {
    const winnerText = winnerId === playerId ? 'Вы победили!' : 'Палочка победила!';
    document.getElementById('winnerText').textContent = winnerText;
    document.getElementById('gameOver').style.display = 'block';
}

function updateUI() {
    const player = players.get(playerId);
    if (player) {
        const roleText = player.isTagger ? 'Палочка (водящий)' :
                        player.isCaught ? 'Колечко (пойман)' : 'Колечко';
        document.getElementById('role').textContent = `Роль: ${roleText}`;
    }

    document.getElementById('playerCount').textContent = `Игроков: ${players.size}`;
    document.getElementById('caughtCount').textContent = `Поймано: ${caughtPlayers.size}`;
}

function updateStatus(status) {
    document.getElementById('status').textContent = `Статус: ${status}`;
}

// Game loop
let lastTime = performance.now();

function animate() {
    requestAnimationFrame(animate);

    const currentTime = performance.now();
    const deltaTime = (currentTime - lastTime) / 1000;
    lastTime = currentTime;

    // Update local player movement
    if (localPlayer && !localPlayer.isCaught && controls.isLocked) {
        const direction = new THREE.Vector3();
        const right = new THREE.Vector3();

        controls.getDirection(direction);
        direction.y = 0;
        direction.normalize();

        right.crossVectors(direction, new THREE.Vector3(0, 1, 0)).normalize();

        if (keys.w) {
            localPlayer.x += direction.x * moveSpeed;
            localPlayer.z += direction.z * moveSpeed;
        }
        if (keys.s) {
            localPlayer.x -= direction.x * moveSpeed;
            localPlayer.z -= direction.z * moveSpeed;
        }
        if (keys.a) {
            localPlayer.x -= right.x * moveSpeed;
            localPlayer.z -= right.z * moveSpeed;
        }
        if (keys.d) {
            localPlayer.x += right.x * moveSpeed;
            localPlayer.z += right.z * moveSpeed;
        }

        // Boundaries
        localPlayer.x = Math.max(-45, Math.min(45, localPlayer.x));
        localPlayer.z = Math.max(-45, Math.min(45, localPlayer.z));

        localPlayer.model.position.set(localPlayer.x, localPlayer.y, localPlayer.z);

        // Send position to server
        if (ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({
                type: 'move',
                x: localPlayer.x,
                y: localPlayer.y,
                z: localPlayer.z,
                rotation: camera.rotation.y
            }));
        }

        // Update camera to follow player
        const cameraOffset = new THREE.Vector3(0, 5, 10);
        const rotatedOffset = cameraOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), camera.rotation.y);
        camera.position.set(
            localPlayer.x + rotatedOffset.x,
            localPlayer.y + 5,
            localPlayer.z + rotatedOffset.z
        );
    }

    // Update remote players with interpolation
    players.forEach(player => {
        if (player.id !== playerId && !player.isCaught) {
            player.x += (player.targetX - player.x) * 0.2;
            player.y += (player.targetY - player.y) * 0.2;
            player.z += (player.targetZ - player.z) * 0.2;
            player.model.position.set(player.x, player.y, player.z);
        }
    });

    // Update animations
    animations.forEach((animation, playerId) => {
        const complete = animation.update(deltaTime);
        if (complete) {
            animations.delete(playerId);
        }
    });

    // Idle animations
    players.forEach(player => {
        if (!player.isCaught && !animations.has(player.id)) {
            player.model.rotation.y += deltaTime * 0.5;
        }
    });

    renderer.render(scene, camera);
}

// Initialize everything
initScene();
connectWebSocket();
animate();
