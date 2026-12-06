const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const multer = require('multer');
const { login } = require('@dongdev/fca-unofficial');
const { generateAudio } = require('./tts');
const fs = require('fs-extra');
const player = require('play-sound')({ player: 'ffplay' });
const puppeteer = require('puppeteer');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static('public'));

const upload = multer({ storage: multer.memoryStorage() });

let api = null;
let isPlaying = false;
let stopFlag = false;
let browser = null;

// रैंडम कैरेक्टर/वॉइस लिस्ट (आपके tts.js के हिसाब से बदल सकते हैं)
const characters = ['male', 'female'];

// लॉगिन रूट
app.post('/login', (req, res) => {
    const { appState } = req.body;
    try {
        login({ appState: JSON.parse(appState) }, (err, apiInstance) => {
            if (err) return res.status(500).json({ error: err.message });
            api = apiInstance;
            res.json({ success: true, uid: api.getCurrentUserID() });
        });
    } catch (e) {
        res.status(500).json({ error: 'AppState गलत है' });
    }
});

// स्मार्ट ऑटो-कॉल / ग्रुप कॉल जॉइन फ़ंक्शन
async function autoCallOrJoin(targetUID, fcaApi) {
    io.emit('log', `📞 UID ${targetUID} पर ऑटो-कॉल / जॉइन शुरू हो रहा है...`);

    if (browser) {
        await browser.close().catch(() => {});
        browser = null;
    }

    browser = await puppeteer.launch({
        headless: false,
        defaultViewport: null,
        args: [
            '--use-fake-ui-for-media-stream',
            '--disable-notifications',
            '--no-sandbox'
        ]
    });

    const page = await browser.newPage();

    // FCA सेशन से कुकीज़ निकालकर ब्राउज़र में डालना ताकि अलग से कुछ न देना पड़े
    try {
        const rawAppState = fcaApi.getAppState();
        if (Array.isArray(rawAppState) && rawAppState.length > 0) {
            const cookies = rawAppState.map(item => ({
                name: item.key || item.name,
                value: String(item.value),
                domain: '.messenger.com',
                path: '/'
            })).filter(c => c.name && c.value);

            await page.setCookie(...cookies);
        }
    } catch (err) {
        io.emit('log', `⚠️ कुकी ऑटो-सिंक में हल्की दिक्कत: ${err.message}`);
    }

    await page.goto(`https://www.messenger.com/t/${targetUID}`, {
        waitUntil: 'networkidle2',
        timeout: 60000
    });

    // कॉल या जॉइन बटन ढूंढकर क्लिक करना
    const clicked = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('div[role="button"], button'));
        const targetBtn = buttons.find(btn => {
            const label = (btn.getAttribute('aria-label') || '').toLowerCase();
            const text = (btn.innerText || '').toLowerCase();
            return (
                label.includes('join') ||
                label.includes('voice call') ||
                label.includes('audio call') ||
                text.includes('join')
            );
        });

        if (targetBtn) {
            targetBtn.click();
            return true;
        }
        return false;
    });

    if (clicked) {
        io.emit('log', '✅ कॉल लग गया / ग्रुप कॉल जॉइन हो गया! ऑडियो शुरू कर रहे हैं...');
    } else {
        io.emit('log', '⚠️ कॉल बटन ऑटो-क्लिक नहीं हो सका, 6 सेकंड में ऑडियो शुरू होगा...');
    }

    // कॉल कनेक्ट / उठने के लिए इंतज़ार
    await new Promise(r => setTimeout(r, 6000));
}

// स्टार्ट रूट (सब कुछ अपने आप)
app.post('/start', upload.single('txtFile'), async (req, res) => {
    if (!api) return res.status(400).json({ error: 'पहले लॉगिन करें' });
    if (isPlaying) return res.status(400).json({ error: 'पहले से चल रहा है' });

    const { targetUID, mode } = req.body;

    if (!targetUID) return res.status(400).json({ error: 'Target UID डालें' });
    if (!req.file) return res.status(400).json({ error: 'TXT फाइल अपलोड करें' });

    const lines = req.file.buffer
        .toString('utf8')
        .split(/\r?\n/)
        .map(l => l.trim())
        .filter(l => l !== '');

    if (!lines.length) return res.status(400).json({ error: 'फाइल खाली है' });

    isPlaying = true;
    stopFlag = false;

    res.json({ success: true, lines: lines.length });

    (async () => {
        try {
            // कॉल मोड में अपने आप कॉल लगाना या ग्रुप कॉल जॉइन करना
            if (mode === 'call') {
                await autoCallOrJoin(targetUID, api);
            }

            // जब तक स्टॉप न हो, लगातार रैंडम कैरेक्टर और तेज़ आवाज़ में पढ़ते रहना
            do {
                for (let i = 0; i < lines.length; i++) {
                    if (stopFlag) break;

                    const randomChar = characters[Math.floor(Math.random() * characters.length)];
                    io.emit('log', `🎭 [${randomChar.toUpperCase()}] लाइन ${i + 1}/${lines.length}: "${lines[i]}"`);

                    let audioPath = null;
                    try {
                        audioPath = await generateAudio(lines[i], randomChar);

                        if (mode === 'voicenote') {
                            io.emit('log', `📩 UID ${targetUID} को वॉइस नोट भेजा जा रहा है...`);
                            await api.sendMessage({
                                body: `🔊 (${randomChar}) ${lines[i]}`,
                                attachment: fs.createReadStream(audioPath)
                            }, targetUID);
                            await new Promise(r => setTimeout(r, 2500));
                        } else {
                            // कॉल में तेज़ (Loud) आवाज़ में चलाना
                            await new Promise((resolve) => {
                                player.play(audioPath, {
                                    ffplay: ['-nodisp', '-autoexit', '-af', 'volume=3.0']
                                }, (err) => {
                                    if (err && !stopFlag) {
                                        io.emit('log', `❌ प्लेबैक एरर: ${err.message}`);
                                    }
                                    resolve();
                                });
                            });
                            await new Promise(r => setTimeout(r, 400));
                        }
                    } catch (e) {
                        if (!stopFlag) {
                            io.emit('log', `❌ लाइन एरर: ${e.message}`);
                        }
                    } finally {
                        if (audioPath) {
                            fs.remove(audioPath).catch(() => {});
                        }
                    }
                }
            } while (!stopFlag);
        } catch (fatalErr) {
            io.emit('log', `❌ मुख्य एरर: ${fatalErr.message}`);
        } finally {
            isPlaying = false;
            io.emit('log', '🛑 पूरी तरह बंद हो गया');
        }
    })();
});

// स्टॉप रूट (सब कुछ तुरंत बंद)
app.post('/stop', async (req, res) => {
    stopFlag = true;
    isPlaying = false;

    try {
        require('child_process').exec('taskkill /F /IM ffplay.exe');
    } catch (e) {}

    if (browser) {
        await browser.close().catch(() => {});
        browser = null;
    }

    io.emit('log', '⏹️ स्टॉप कमांड चल गई');
    res.json({ success: true });
});

io.on('connection', (socket) => {
    socket.emit('log', 'डैशबोर्ड तैयार है');
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 सर्वर चालू: ${PORT}`));
