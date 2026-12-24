
"use strict";

// ============================================
// CYBER MAZE V2 - MAIN GAME ENGINE
// ============================================

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const $ = id => document.getElementById(id);

const scoreUI = $("score");
const levelUI = $("level");
const crystalsUI = $("crystals");
const timerUI = $("timer");

const overlay = $("overlay");
const overlayTitle = $("overlayTitle");
const overlayText = $("overlayText");
const startBtn = $("startBtn");

const pauseBtn = $("pauseBtn");
const soundBtn = $("soundBtn");
const bestScoreUI = $("bestScore");
const missionUI = $("mission");
const messageUI = $("gameMessage");

// ============================================
// CONFIGURATION
// ============================================

const TILE = 50;
const COLS = 16;
const ROWS = 12;

canvas.width = COLS * TILE;
canvas.height = ROWS * TILE;

const TOTAL_CRYSTALS = 15;

const DIRS = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    w: [0, -1],
    s: [0, 1],
    a: [-1, 0],
    d: [1, 0]
};

const ENEMY_COLORS = ["#ff386b", "#b45cff", "#ff8b38"];

// ============================================
// GAME STATE
// ============================================

let map = [];
let player = null;
let enemies = [];
let crystals = [];
let powerUp = null;
let particles = [];

let score = 0;
let level = 1;
let collected = 0;
let elapsedTime = 0;

let gameRunning = false;
let paused = false;
let gameFinished = false;

let animationId = null;
let lastTime = 0;

let moveCooldown = 0;
let enemyTimer = 0;
let powerTimer = 0;
let powerActive = 0;

let keys = {};
let inputDirection = null;

let soundEnabled = true;
let audioContext = null;

let shake = 0;
let bestScore = loadBestScore();

// ============================================
// STORAGE
// ============================================

function loadBestScore() {
    try {
        return Number(localStorage.getItem("cyberMazeBest")) || 0;
    } catch {
        return 0;
    }
}

function saveBestScore() {
    if (score > bestScore) {
        bestScore = score;

        try {
            localStorage.setItem("cyberMazeBest", String(score));
        } catch (error) {
            console.warn("Score storage unavailable", error);
        }
    }

    bestScoreUI.textContent = String(bestScore).padStart(5, "0");
}

bestScoreUI.textContent = String(bestScore).padStart(5, "0");

// ============================================
// SOUND ENGINE
// ============================================

function playSound(frequency = 440, duration = 0.12, type = "sine") {

    if (!soundEnabled) return;

    try {
        const AudioContextClass =
            window.AudioContext || window.webkitAudioContext;

        if (!AudioContextClass) return;

        if (!audioContext) {
            audioContext = new AudioContextClass();
        }

        if (audioContext.state === "suspended") {
            audioContext.resume();
        }

        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();

        oscillator.type = type;
        oscillator.frequency.setValueAtTime(
            frequency,
            audioContext.currentTime
        );

        gain.gain.setValueAtTime(
            0.12,
            audioContext.currentTime
        );

        gain.gain.exponentialRampToValueAtTime(
            0.001,
            audioContext.currentTime + duration
        );

        oscillator.connect(gain);
        gain.connect(audioContext.destination);

        oscillator.start();
        oscillator.stop(audioContext.currentTime + duration);

    } catch (error) {
        console.warn("Audio unavailable", error);
    }
}

soundBtn.addEventListener("click", () => {

    soundEnabled = !soundEnabled;

    soundBtn.textContent = soundEnabled ? "♫" : "×";

    if (soundEnabled) {
        playSound(600, 0.1);
    }
});

// ============================================
// MAZE GENERATION
// ============================================

function createMap() {

    map = Array.from(
        { length: ROWS },
        (_, y) => Array.from(
            { length: COLS },
            (_, x) =>
                x === 0 || y === 0 ||
                x === COLS - 1 || y === ROWS - 1
                    ? 1 : 0
        )
    );

    // Three different maze configurations.
    const layouts = {
        1: [
            [5, 4],
            [10, 8]
        ],

        2: [
            [4, 3],
            [8, 7],
            [12, 9]
        ],

        3: [
            [4, 2],
            [7, 5],
            [10, 8],
            [13, 10]
        ]
    };

    const barriers = layouts[Math.min(level, 3)];

    // Vertical walls with openings.
    barriers.forEach(([wallX, gapY]) => {

        for (let y = 1; y < ROWS - 1; y++) {

            if (y !== gapY) {
                map[y][wallX] = 1;
            }
        }
    });

    // Exit.
    map[10][14] = 3;

    const enemyStarts = [
        [14, 1],
        [1, 10],
        [14, 6]
    ];

    // Place enemies.
    enemies = enemyStarts
        .slice(0, level === 1 ? 1 : level === 2 ? 2 : 3)
        .map(([x, y], index) => ({
            x,
            y,
            drawX: x,
            drawY: y,
            targetX: x,
            targetY: y,
            moving: false,
            timer: 0,
            color: ENEMY_COLORS[index],
            frozen: 0
        }));

    player = {
        x: 1,
        y: 1,
        drawX: 1,
        drawY: 1,
        targetX: 1,
        targetY: 1,
        moving: false
    };

    // Find all available floor positions.
    const reserved = new Set([
        "1,1",
        "14,10",
        ...enemyStarts.map(([x, y]) => `${x},${y}`)
    ]);

    const available = [];

    for (let y = 1; y < ROWS - 1; y++) {
        for (let x = 1; x < COLS - 1; x++) {

            if (map[y][x] === 0 && !reserved.has(`${x},${y}`)) {
                available.push([x, y]);
            }
        }
    }

    // Select evenly spaced crystals.
    crystals = [];

    for (let i = 0; i < TOTAL_CRYSTALS; i++) {

        const index = Math.floor(
            (i + 0.5) * available.length / TOTAL_CRYSTALS
        );

        const [x, y] = available[index];

        map[y][x] = 2;
        crystals.push({ x, y });
    }

    // Power-up position.
    const powerCandidates = available.filter(([x, y]) =>
        map[y][x] === 0 &&
        Math.abs(x - 1) + Math.abs(y - 1) > 3
    );

    const powerPosition = powerCandidates[
        Math.floor(powerCandidates.length * 0.65)
    ];

    powerUp = powerPosition
        ? {
            x: powerPosition[0],
            y: powerPosition[1]
        }
        : null;

    if (powerUp) {
        map[powerUp.y][powerUp.x] = 4;
    }

    collected = 0;
    powerActive = 0;
    particles = [];

    moveCooldown = 0;
    enemyTimer = 0;
    powerTimer = 0;

    inputDirection = null;
    keys = {};

    updateUI();
}

// ============================================
// USER INTERFACE
// ============================================

function updateUI() {

    scoreUI.textContent =
        String(score).padStart(5, "0");

    levelUI.textContent =
        String(level).padStart(2, "0");

    crystalsUI.textContent =
        `${collected} / ${TOTAL_CRYSTALS}`;

    const mins = Math.floor(elapsedTime / 60);
    const secs = Math.floor(elapsedTime % 60);

    timerUI.textContent =
        `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;

    bestScoreUI.textContent =
        String(bestScore).padStart(5, "0");
}

// ============================================
// KEYBOARD INPUT
// ============================================

document.addEventListener("keydown", event => {

    const key = event.key.length === 1
        ? event.key.toLowerCase()
        : event.key;

    if (DIRS[key]) {

        event.preventDefault();

        if (!keys[key]) {
            inputDirection = key;
        }

        keys[key] = true;
    }

    if (event.code === "Space") {
        event.preventDefault();

        if (!event.repeat) {
            togglePause();
        }
    }
});

document.addEventListener("keyup", event => {

    const key = event.key.length === 1
        ? event.key.toLowerCase()
        : event.key;

    keys[key] = false;
});

window.addEventListener("blur", () => {
    keys = {};
});

// ============================================
// MOBILE TOUCH CONTROLS
// ============================================

const directionButtons =
    document.querySelectorAll(".direction");

directionButtons.forEach(button => {

    const direction = {
        up: "ArrowUp",
        down: "ArrowDown",
        left: "ArrowLeft",
        right: "ArrowRight"
    };

    const key = direction[button.dataset.dir];

    button.addEventListener("pointerdown", event => {

        event.preventDefault();

        inputDirection = key;
        keys[key] = true;

        button.setPointerCapture(event.pointerId);
    });

    const release = event => {
        event.preventDefault();
        keys[key] = false;
    };

    button.addEventListener("pointerup", release);
    button.addEventListener("pointercancel", release);
    button.addEventListener("lostpointercapture", release);
});

// ============================================
// COLLISION DETECTION
// ============================================

function isWall(x, y) {

    return (
        x < 0 ||
        y < 0 ||
        x >= COLS ||
        y >= ROWS ||
        map[y][x] === 1
    );
}

function checkPlayerEnemyCollision() {

    for (const enemy of enemies) {

        if (player.x === enemy.x && player.y === enemy.y) {
            gameOver();
            return true;
        }
    }

    return false;
}

// ============================================
// PLAYER MOVEMENT
// ============================================

function movePlayer(delta) {

    moveCooldown -= delta;

    if (player.moving || moveCooldown > 0) return;

    let direction = inputDirection;

    if (!direction || !keys[direction]) {
        direction = Object.keys(DIRS).find(key => keys[key]);
    }

    if (!direction) return;

    const [dx, dy] = DIRS[direction];

    const nx = player.x + dx;
    const ny = player.y + dy;

    if (!isWall(nx, ny)) {

        player.x = nx;
        player.y = ny;

        player.targetX = nx;
        player.targetY = ny;

        player.moving = true;

        moveCooldown = 0.12;

        checkTile(nx, ny);

        if (gameRunning) {
            checkPlayerEnemyCollision();
        }
    }
}

// ============================================
// COLLECTIBLES AND POWER-UPS
// ============================================

function checkTile(x, y) {

    const tile = map[y][x];

    if (tile === 2) {

        map[y][x] = 0;

        collected++;
        score += 100;

        createParticles(
            x * TILE + 25,
            y * TILE + 25,
            "#00eaff"
        );

        playSound(700, 0.15, "sine");

        messageUI.textContent = "DATA CRYSTAL ACQUIRED";

        updateUI();
    }

    if (tile === 4) {

        map[y][x] = 0;
        powerUp = null;

        powerActive = 5;

        enemies.forEach(enemy => {
            enemy.frozen = 5;
        });

        score += 200;

        createParticles(
            x * TILE + 25,
            y * TILE + 25,
            "#b45cff"
        );

        playSound(900, 0.3, "triangle");

        messageUI.textContent = "ENEMIES FROZEN - 5 SECONDS";

        updateUI();
    }

    if (tile === 3) {

        if (collected === TOTAL_CRYSTALS) {
            completeLevel();
        } else {
            messageUI.textContent =
                `COLLECT ${TOTAL_CRYSTALS - collected} MORE CRYSTALS`;
        }
    }
}

// ============================================
// ENEMY AI - BREADTH FIRST SEARCH
// ============================================

function findPath(startX, startY, targetX, targetY) {

    const queue = [[startX, startY]];
    const visited = new Set();
    const parent = new Map();

    const directions = [
        [0, -1],
        [0, 1],
        [-1, 0],
        [1, 0]
    ];

    const key = (x, y) => `${x},${y}`;

    visited.add(key(startX, startY));

    while (queue.length > 0) {

        const [x, y] = queue.shift();

        if (x === targetX && y === targetY) {

            let current = key(x, y);
            const path = [];

            while (parent.has(current)) {

                const [px, py] = current.split(",").map(Number);

                path.unshift([px, py]);

                current = parent.get(current);
            }

            return path;
        }

        for (const [dx, dy] of directions) {

            const nx = x + dx;
            const ny = y + dy;

            const nextKey = key(nx, ny);

            if (isWall(nx, ny) || visited.has(nextKey)) {
                continue;
            }

            visited.add(nextKey);
            parent.set(nextKey, key(x, y));

            queue.push([nx, ny]);
        }
    }

    return [];
}

function updateEnemies(delta) {

    enemyTimer -= delta;

    enemies.forEach(enemy => {

        enemy.frozen = Math.max(0, enemy.frozen - delta);

        if (enemy.moving) return;

        if (enemy.frozen > 0) return;

        if (enemyTimer > 0) return;

        const path = findPath(
            enemy.x,
            enemy.y,
            player.x,
            player.y
        );

        if (path.length > 0) {

            const [nx, ny] = path[0];

            enemy.x = nx;
            enemy.y = ny;

            enemy.targetX = nx;
            enemy.targetY = ny;

            enemy.moving = true;

            if (checkPlayerEnemyCollision()) return;
        }
    });

    if (enemyTimer <= 0) {
        enemyTimer = Math.max(0.24, 0.62 - level * 0.1);
    }
}

// ============================================
// SMOOTH MOVEMENT ANIMATIONS
// ============================================

function interpolateEntity(entity, delta, speed = 15) {

    const amount = Math.min(1, delta * speed);

    entity.drawX +=
        (entity.targetX - entity.drawX) * amount;

    entity.drawY +=
        (entity.targetY - entity.drawY) * amount;

    if (
        Math.abs(entity.targetX - entity.drawX) < 0.005 &&
        Math.abs(entity.targetY - entity.drawY) < 0.005
    ) {

        entity.drawX = entity.targetX;
        entity.drawY = entity.targetY;

        entity.moving = false;
    }
}

function updateAnimations(delta) {

    interpolateEntity(player, delta, 16);

    enemies.forEach(enemy => {
        interpolateEntity(enemy, delta, 12);
    });
}

// ============================================
// PARTICLE EFFECTS
// ============================================

function createParticles(x, y, color) {

    for (let i = 0; i < 22; i++) {

        particles.push({

            x,
            y,

            vx: (Math.random() - 0.5) * 7,
            vy: (Math.random() - 0.5) * 7,

            life: 1,
            size: Math.random() * 5 + 2,

            color
        });
    }
}

function updateParticles(delta) {

    particles.forEach(p => {

        p.x += p.vx * delta * 60;
        p.y += p.vy * delta * 60;

        p.life -= delta * 1.6;
    });

    particles = particles.filter(p => p.life > 0);
}

function drawParticles() {

    ctx.save();

    particles.forEach(p => {

        ctx.globalAlpha = Math.max(0, p.life);

        ctx.fillStyle = p.color;

        ctx.shadowBlur = 15;
        ctx.shadowColor = p.color;

        ctx.beginPath();

        ctx.arc(
            p.x,
            p.y,
            p.size * p.life,
            0,
            Math.PI * 2
        );

        ctx.fill();
    });

    ctx.restore();
}

// ============================================
// BACKGROUND
// ============================================

function drawBackground(time) {

    ctx.fillStyle = "#080e1d";

    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.strokeStyle = "rgba(0,210,255,0.055)";
    ctx.lineWidth = 1;

    for (let x = 0; x <= canvas.width; x += 25) {

        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
    }

    for (let y = 0; y <= canvas.height; y += 25) {

        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
    }

    // Moving decorative scan line.
    const scanY = (time * 45) % canvas.height;

    ctx.fillStyle = "rgba(0,234,255,0.025)";
    ctx.fillRect(0, scanY, canvas.width, 2);
}

// ============================================
// MAZE RENDERING
// ============================================

function drawMaze(time) {

    for (let y = 0; y < ROWS; y++) {

        for (let x = 0; x < COLS; x++) {

            const tile = map[y][x];

            const px = x * TILE;
            const py = y * TILE;

            if (tile === 1) {

                ctx.fillStyle = "#14243a";

                ctx.fillRect(
                    px + 2,
                    py + 2,
                    TILE - 4,
                    TILE - 4
                );

                ctx.strokeStyle = "#087aab";
                ctx.lineWidth = 1;

                ctx.strokeRect(
                    px + 3,
                    py + 3,
                    TILE - 6,
                    TILE - 6
                );
            }

            if (tile === 2) {

                const pulse =
                    0.8 + Math.sin(time * 5 + x) * 0.2;

                ctx.save();

                ctx.translate(px + 25, py + 25);
                ctx.rotate(time * 1.5);

                ctx.globalAlpha = pulse;

                ctx.fillStyle = "#00eaff";
                ctx.shadowBlur = 18;
                ctx.shadowColor = "#00eaff";

                ctx.beginPath();

                ctx.moveTo(0, -11);
                ctx.lineTo(9, 0);
                ctx.lineTo(0, 11);
                ctx.lineTo(-9, 0);

                ctx.closePath();
                ctx.fill();

                ctx.restore();
            }

            if (tile === 3) {

                const pulse =
                    0.7 + Math.sin(time * 4) * 0.3;

                ctx.save();

                ctx.globalAlpha = pulse;
                ctx.strokeStyle = "#00ffad";
                ctx.lineWidth = 3;

                ctx.shadowBlur = 20;
                ctx.shadowColor = "#00ffad";

                ctx.strokeRect(
                    px + 9,
                    py + 9,
                    32,
                    32
                );

                ctx.restore();
            }

            if (tile === 4) {

                ctx.save();

                ctx.translate(px + 25, py + 25);
                ctx.rotate(time);

                ctx.fillStyle = "#b45cff";
                ctx.shadowBlur = 20;
                ctx.shadowColor = "#b45cff";

                ctx.beginPath();

                ctx.moveTo(0, -12);
                ctx.lineTo(10, 0);
                ctx.lineTo(0, 12);
                ctx.lineTo(-10, 0);

                ctx.closePath();
                ctx.fill();

                ctx.restore();
            }
        }
    }
}

// ============================================
// PLAYER RENDERING
// ============================================

function drawPlayer(time) {

    const x = player.drawX * TILE + 25;
    const y = player.drawY * TILE + 25;

    ctx.save();

    ctx.shadowBlur = 25;
    ctx.shadowColor = "#00eaff";

    const gradient = ctx.createRadialGradient(
        x - 4, y - 4, 2,
        x, y, 20
    );

    gradient.addColorStop(0, "#ffffff");
    gradient.addColorStop(0.4, "#00eaff");
    gradient.addColorStop(1, "#0066ff");

    ctx.fillStyle = gradient;

    ctx.beginPath();

    ctx.arc(
        x,
        y,
        13 + Math.sin(time * 5),
        0,
        Math.PI * 2
    );

    ctx.fill();

    ctx.restore();
}

// ============================================
// ENEMY RENDERING
// ============================================

function drawEnemies(time) {

    enemies.forEach((enemy, index) => {

        const x = enemy.drawX * TILE + 25;
        const y = enemy.drawY * TILE + 25;

        const frozen = enemy.frozen > 0;

        const color = frozen ? "#70dfff" : enemy.color;

        ctx.save();

        ctx.shadowBlur = 22;
        ctx.shadowColor = color;

        ctx.fillStyle = color;

        // Animated robot body.
        ctx.beginPath();

        ctx.arc(
            x,
            y,
            13 + Math.sin(time * 4 + index) * 1.5,
            0,
            Math.PI * 2
        );

        ctx.fill();

        // Robot eyes.
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#07101e";

        ctx.beginPath();
        ctx.arc(x - 5, y - 2, 2.5, 0, Math.PI * 2);
        ctx.arc(x + 5, y - 2, 2.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
    });
}

// ============================================
// LEVEL PROGRESSION
// ============================================

function completeLevel() {

    if (!gameRunning) return;

    gameRunning = false;

    cancelAnimationFrame(animationId);

    score += 500;

    saveBestScore();

    playSound(850, 0.3, "triangle");

    if (level >= 3) {

        gameFinished = true;

        showOverlay(
            "SYSTEM ESCAPED!",
            `You survived all three levels! Final score: ${score}`,
            "PLAY AGAIN"
        );

    } else {

        level++;

        showOverlay(
            "LEVEL COMPLETE!",
            `Excellent work. Level ${level} is ready. Enemy AI is getting faster.`,
            "NEXT LEVEL"
        );
    }

    updateUI();
}

// ============================================
// GAME OVER
// ============================================

function gameOver() {

    if (!gameRunning) return;

    gameRunning = false;

    cancelAnimationFrame(animationId);

    score = Math.max(0, score - 50);

    saveBestScore();

    playSound(130, 0.45, "sawtooth");

    showOverlay(
        "SYSTEM BREACHED!",
        `An enemy caught you. Final score: ${score}. Try again!`,
        "RESTART GAME"
    );

    messageUI.textContent = "MISSION FAILED";

    updateUI();
}

// ============================================
// OVERLAY SCREEN
// ============================================

function showOverlay(title, message, buttonText) {

    overlayTitle.textContent = title;
    overlayText.textContent = message;
    startBtn.textContent = buttonText;

    overlay.classList.remove("hidden");
}

// ============================================
// START AND RESTART
// ============================================

function startLevel() {

    createMap();

    paused = false;
    gameRunning = true;

    pauseBtn.textContent = "Ⅱ";

    missionUI.textContent =
        `MISSION 0${level} — DATA RECOVERY`;

    messageUI.textContent = "MISSION ACTIVE";

    overlay.classList.add("hidden");

    lastTime = performance.now();

    cancelAnimationFrame(animationId);

    animationId = requestAnimationFrame(gameLoop);
}

function newGame() {

    score = 0;
    level = 1;
    elapsedTime = 0;

    gameFinished = false;

    saveBestScore();

    startLevel();
}

startBtn.addEventListener("click", () => {

    if (gameFinished || startBtn.textContent === "RESTART GAME") {
        newGame();
        return;
    }

    if (startBtn.textContent === "NEXT LEVEL") {
        startLevel();
        return;
    }

    if (startBtn.textContent === "RESUME GAME") {
        resumeGame();
        return;
    }

    newGame();
});

// ============================================
// PAUSE AND RESUME
// ============================================

function pauseGame() {

    if (!gameRunning) return;

    gameRunning = false;
    paused = true;

    cancelAnimationFrame(animationId);

    pauseBtn.textContent = "▶";

    showOverlay(
        "GAME PAUSED",
        "Your mission is temporarily paused.",
        "RESUME GAME"
    );
}

function resumeGame() {

    if (!paused) return;

    paused = false;
    gameRunning = true;

    keys = {};

    pauseBtn.textContent = "Ⅱ";

    overlay.classList.add("hidden");

    lastTime = performance.now();

    animationId = requestAnimationFrame(gameLoop);
}

function togglePause() {

    if (paused) {
        resumeGame();
    } else if (gameRunning) {
        pauseGame();
    }
}

pauseBtn.addEventListener("click", togglePause);

// ============================================
// MAIN GAME LOOP
// ============================================

function gameLoop(timestamp) {

    if (!gameRunning) return;

    const delta = Math.min(
        (timestamp - lastTime) / 1000,
        0.04
    );

    lastTime = timestamp;

    elapsedTime += delta;

    // Update power-up timer.
    powerActive = Math.max(0, powerActive - delta);

    // Game mechanics.
    movePlayer(delta);

    if (gameRunning) {
        updateEnemies(delta);
    }

    if (gameRunning) {
        updateAnimations(delta);
        updateParticles(delta);
    }

    // Render.
    ctx.save();

    if (shake > 0) {

        ctx.translate(
            (Math.random() - 0.5) * shake,
            (Math.random() - 0.5) * shake
        );

        shake = Math.max(0, shake - delta * 20);
    }

    drawBackground(elapsedTime);
    drawMaze(elapsedTime);
    drawParticles();
    drawEnemies(elapsedTime);
    drawPlayer(elapsedTime);

    ctx.restore();

    // Update UI.
    updateUI();

    if (gameRunning) {
        animationId = requestAnimationFrame(gameLoop);
    }
}

// ============================================
// INITIALIZE GAME
// ============================================

createMap();

drawBackground(0);
drawMaze(0);
drawEnemies(0);
drawPlayer(0);

messageUI.textContent = "READY FOR DEPLOYMENT";
