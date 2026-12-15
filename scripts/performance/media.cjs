// Optional. FFmpeg and ffprobe must be in PATH. Compare only local source
// assets, never an MP4 served through a browser or a remote storage backend.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dir = 'src/frontend/assets/access/shrine';
const files = ['shrine-nightfall-mobile.mp4', 'shrine-nightfall.mp4', 'shrine-standby-mobile.mp4', 'shrine-standby.mp4'];
const fields = 'codec_name,profile,codec_tag_string,width,height,pix_fmt,level,color_range,color_space,color_transfer,color_primaries,r_frame_rate,duration,nb_frames';

function properties(file) {
    const info = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries',
        'stream=' + fields, '-of', 'json', file], { encoding: 'utf8' });
    const [stream] = JSON.parse(info).streams;
    assert.ok(Number(stream.nb_frames) > 0, 'Video frame count unavailable');
    return stream;
}

function scores(output, count) {
    const frames = [];
    for (const line of output.trim().split(/\r?\n/)) {
        const match = /^n:(\d+)\s+.*\bAll:([\d.-]+)(?:\s|$)/.exec(line);
        assert.ok(match && Number(match[1]) === frames.length + 1, 'Unexpected SSIM frame order');
        const value = Number(match[2]);
        assert.ok(value >= -1 && value <= 1, 'Invalid SSIM score');
        frames.push(value);
    }
    assert.equal(frames.length, count, 'SSIM frame count differs from metadata');
    return {
        ssimMean: Number((frames.reduce((sum, value) => sum + value, 0) / count).toFixed(6)),
        ssimMin: Math.min(...frames), frames
    };
}

const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function compare(reference, file) {
    const old = path.resolve(reference, dir, file);
    const current = path.resolve(__dirname, '../..', dir, file);
    assert.notEqual(fs.realpathSync(old), fs.realpathSync(current), 'Specify a separate baseline checkout');
    const props = properties(current);
    const original = properties(old);
    for (const key of ['width', 'height', 'pix_fmt', 'r_frame_rate', 'duration', 'nb_frames']) {
        assert.equal(props[key], original[key], file + ' changed ' + key);
    }
    const raw = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', old, '-i', current,
        '-filter_complex', '[0:v][1:v]ssim=stats_file=-', '-an', '-f', 'null', '-'], { encoding: 'utf8' });
    return {
        file, props, before: fs.statSync(old).size, after: fs.statSync(current).size,
        hashBefore: hash(old), hashAfter: hash(current), ...scores(raw, Number(props.nb_frames))
    };
}

if (require.main === module) {
    if (!process.argv[2]) throw new Error('Pass the baseline directory, followed by an optional output path');
    const clips = files.map(file => compare(process.argv[2], file));
    const output = path.resolve(process.argv[3] || '.codex_tmp/media-results.json');
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, JSON.stringify(clips, null, 2) + '\n');
    for (const clip of clips) console.log(clip.file, clip.frames.length, clip.ssimMean, clip.ssimMin);
}

module.exports = { scores };
