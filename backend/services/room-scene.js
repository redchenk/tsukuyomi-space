const { toFiniteNumber, sceneConditions } = require('../../shared/room-environment.cjs');

function cleanShareText(value, maxLength) {
    return String(value || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

function normalizeShareScene(value = {}) {
    const scene = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const normalized = {
        ...sceneConditions(scene),
        city: cleanShareText(scene.city, 60) || '月读空间',
        address: cleanShareText(scene.address, 160),
        updatedAt: new Date().toISOString()
    };
    const temperature = toFiniteNumber(scene.temperature);
    const windSpeed = toFiniteNumber(scene.windSpeed);
    if (Number.isFinite(temperature)) normalized.temperature = Math.max(-80, Math.min(80, temperature));
    if (Number.isFinite(windSpeed)) normalized.windSpeed = Math.max(0, Math.min(300, windSpeed));
    const musicTitle = cleanShareText(scene.musicTitle, 100);
    if (musicTitle) normalized.musicTitle = musicTitle;
    return normalized;
}

module.exports = { cleanShareText, normalizeShareScene };
