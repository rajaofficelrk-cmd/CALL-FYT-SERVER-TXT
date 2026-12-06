const { EdgeTTS } = require('edge-tts-universal');
const fs = require('fs-extra');
const path = require('path');

const VOICES = {
    male: 'hi-IN-MadhurNeural',
    female: 'hi-IN-SwaraNeural'
};

const VOICE_KEYS = Object.keys(VOICES);

async function generateAudio(text, gender, outputDir = './temp') {
    await fs.ensureDir(outputDir);

    // अगर gender नहीं दिया या 'random' है, तो रैंडम कैरेक्टर चुनें
    const chosenKey =
        gender && VOICES[gender]
            ? gender
            : VOICE_KEYS[Math.floor(Math.random() * VOICE_KEYS.length)];

    const voice = VOICES[chosenKey];
    const uniqueName = `tts_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.mp3`;
    const filePath = path.join(outputDir, uniqueName);

    // तेज़ और स्पष्ट आवाज़ के लिए volume और rate सेटिंग
    const tts = new EdgeTTS(text, voice, {
        rate: '+10%',
        volume: '+50%',
        pitch: '+0Hz'
    });

    const result = await tts.synthesize();
    const audioBuffer = Buffer.isBuffer(result)
        ? result
        : Buffer.from(result?.audio || result);

    await fs.writeFile(filePath, audioBuffer);
    return filePath;
}

module.exports = { generateAudio };
