// server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs-extra');
const { login } = require('@dongdev/fca-unofficial');
const { generateAudio } = require('./tts');
const player = require('play-sound')({ player: 'ffplay' }); // ffmpeg के साथ आता है

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

let api = null;
let isPlaying = false;
let stopFlag = false;

app.post('/login', (req, res) => {
    const { appState } = req.body;
    login({ appState: JSON.parse(appState) }, (err, apiInstance) => {
        if (err) return res.status(500).json({ error: err.message });
        api = apiInstance;
        res.json({ success: true, uid: api.getCurrentUserID() });
    });
});

app.post('/start', async (req, res) => {
    if (!api) return res.status(400).json({ error: 'पहले लॉगिन करें' });
    if (isPlaying) return res.status(400).json({ error: 'पहले से चल रहा है' });

    const { filePath, gender, loop } = req.body;
    if (!fs.existsSync(filePath)) return res.status(400).json({ error: 'फाइल नहीं मिली' });

    const lines = (await fs.readFile(filePath, 'utf8')).split('\n').filter(l => l.trim());
    if (!lines.length) return res.status(400).json({ error: 'फाइल खाली है' });

    isPlaying = true;
    stopFlag = false;

    // बैकग्राउंड में प्लेबैक वर्कर चलाएँ
    (async () => {
        do {
            for (let i = 0; i < lines.length; i++) {
                if (stopFlag) break;
                io.emit('log', `🎤 लाइन ${i+1}/${lines.length}: ${lines[i].substring(0, 40)}...`);
                try {
                    const audioPath = await generateAudio(lines[i], gender);
                    await new Promise((resolve) => {
                        player.play(audioPath, (err) => {
                            fs.remove(audioPath).catch(()=>{});
                            resolve(err);
                        });
                    });
                } catch (e) { io.emit('log', `❌ एरर: ${e.message}`); }
                await new Promise(r => setTimeout(r, 500));
            }
        } while (loop && !stopFlag);
        isPlaying = false;
        io.emit('log', '🏁 प्लेबैक रुक गया');
    })();

    res.json({ success: true, lines: lines.length });
});

app.post('/stop', (req, res) => {
    stopFlag = true;
    res.json({ success: true });
});

io.on('connection', (socket) => {
    socket.emit('log', 'डैशबोर्ड तैयार');
    socket.on('stop', () => { stopFlag = true; });
});

server.listen(3000, () => console.log('🚀 http://localhost:3000'));
