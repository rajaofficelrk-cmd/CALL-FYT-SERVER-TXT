const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const { login } = require('@dongdev/fca-unofficial');
const { generateAudio } = require('./tts');
const player = require('play-sound')({ player: 'ffplay' });
const fs = require('fs-extra');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static('public'));

// फाइल अपलोड सेटअप (मेमोरी में सेव होगी)
const upload = multer({ storage: multer.memoryStorage() });

let api = null;
let isPlaying = false;
let stopFlag = false;

// 1. लॉगिन रूट
app.post('/login', (req, res) => {
    const { appState } = req.body;
    try {
        login({ appState: JSON.parse(appState) }, (err, apiInstance) => {
            if (err) return res.status(500).json({ error: err.message });
            api = apiInstance;
            res.json({ success: true, uid: api.getCurrentUserID() });
        });
    } catch (e) {
        res.status(500).json({ error: 'Invalid AppState JSON' });
    }
});

// 2. स्टार्ट रूट (फाइल अपलोड + ऑडियो प्ले)
app.post('/start', upload.single('txtFile'), async (req, res) => {
    if (!api) return res.status(400).json({ error: 'पहले लॉगिन करें' });
    if (isPlaying) return res.status(400).json({ error: 'पहले से चल रहा है' });

    const { groupUID, dmUID, gender, loop } = req.body;
    const targetUID = groupUID.trim() !== '' ? groupUID.trim() : (dmUID.trim() !== '' ? dmUID.trim() : null);

    if (!targetUID) return res.status(400).json({ error: 'कृपया Group UID या DM UID डालें' });
    if (!req.file) return res.status(400).json({ error: 'कृपया .txt फाइल अपलोड करें' });

    // फाइल से टेक्स्ट निकालें
    const textData = req.file.buffer.toString('utf8');
    const lines = textData.split('\n').filter(l => l.trim() !== '');
    
    if (!lines.length) return res.status(400).json({ error: 'फाइल खाली है' });

    isPlaying = true;
    stopFlag = false;

    // बैकग्राउंड में ऑडियो प्रोसेस और प्ले
    (async () => {
        do {
            for (let i = 0; i < lines.length; i++) {
                if (stopFlag) break;
                io.emit('log', `🎤 UID: ${targetUID} पर लाइन ${i+1}/${lines.length} बोल रहा है...`);
                
                try {
                    // TTS ऑडियो बनाएं
                    const audioPath = await generateAudio(lines[i], gender);
                    
                    // लोकल PC पर VB-Cable में ऑडियो प्ले करें (Render पर यह काम नहीं करेगा)
                    await new Promise((resolve) => {
                        player.play(audioPath, (err) => {
                            fs.remove(audioPath).catch(()=>{});
                            resolve();
                        });
                    });

                    /* 
                    💡 नोट: अगर आप Render पर हैं और ऑडियो प्ले नहीं हो रहा, तो आप ऊपर वाला play() हटाकर 
                    नीचे वाला कोड चालू कर सकते हैं। यह कॉल के बजाय चैट में वॉइस मैसेज भेजेगा।
                    
                    await api.sendMessage({
                        body: `🔊 (${i+1}/${lines.length}) ${lines[i]}`,
                        attachment: fs.createReadStream(audioPath)
                    }, targetUID);
                    */

                } catch (e) {
                    io.emit('log', `❌ एरर: ${e.message}`);
                }
                // लाइनों के बीच थोड़ा इंतज़ार
                await new Promise(r => setTimeout(r, 500));
            }
        } while (loop === 'true' && !stopFlag);
        
        isPlaying = false;
        io.emit('log', '🏁 प्लेबैक रुक गया');
    })();

    res.json({ success: true, lines: lines.length, targetUID });
});

// 3. स्टॉप रूट
app.post('/stop', (req, res) => {
    stopFlag = true;
    res.json({ success: true });
});

io.on('connection', (socket) => {
    socket.emit('log', 'डैशबोर्ड तैयार है');
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
