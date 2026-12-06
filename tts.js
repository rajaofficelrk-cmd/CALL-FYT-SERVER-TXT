// tts.js
const { EdgeTTS } = require('edge-tts-universal');
const fs = require('fs-extra');
const path = require('path');

const VOICES = {
    male:   'hi-IN-MadhurNeural',   // पुरुष हिंदी
    female: 'hi-IN-SwaraNeural'    // महिला हिंदी
};

async function generateAudio(text, gender, outputDir = './temp') {
    await fs.ensureDir(outputDir);
    const voice = VOICES[gender] || VOICES.male;
    const filePath = path.join(outputDir, `tts_${Date.now()}_${gender}.mp3`);

    const tts = new EdgeTTS(text, voice, { rate: '+0%', volume: '+0%', pitch: '+0Hz' });
    const audioBuffer = await tts.synthesize();
    await fs.writeFile(filePath, audioBuffer);
    return filePath;
}

module.exports = { generateAudio };
