const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const zlib = require('node:zlib');
const { describe, it } = require('node:test');

const root = path.resolve(__dirname, '..');

function source(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), 'utf8');
}

function bytes(relativePath) {
    return fs.statSync(path.join(root, relativePath)).size;
}

describe('constrained-device performance policy', () => {
    it('keeps public list payloads compact and loads route CSS on demand', () => {
        const avatars = source('backend/utils/avatar.js');
        const messages = source('backend/repositories/message-repository.js');
        const articles = source('backend/repositories/article-repository.js');
        const pixels = source('backend/repositories/pixel-art-repository.js');
        const router = source('src/frontend/router/index.js');
        const globalCss = source('src/frontend/styles/global.css');
        const modernTheme = source('src/frontend/styles/jingyue/components.css');

        assert.match(avatars, /function publicAvatarUrl/);
        assert.match(messages, /publicAvatarUrl/);
        assert.match(articles, /publicAvatarUrl/);
        assert.match(pixels, /pixels_base64/);
        assert.match(router, /function loadRoute\(/);
        assert.match(router, /styles\/routes\/hub\.css/);
        assert.doesNotMatch(globalCss, /vue\/pages\/(?:hub|stage|plaza|gallery|arena)\.css/);
        assert.doesNotMatch(modernTheme, /\.route-view\s*\{[^}]*display:\s*block/);
    });

    it('detects hardware, network, and measured long-task pressure', () => {
        const performance = source('src/frontend/utils/performance.js');
        const main = source('src/frontend/main.js');

        assert.match(performance, /navigator\.deviceMemory/);
        assert.match(performance, /navigator\.hardwareConcurrency/);
        assert.match(performance, /\['slow-2g', '2g', '3g'\]/);
        assert.match(performance, /PerformanceObserver/);
        assert.match(performance, /entry\.duration/);
        assert.match(performance, /SLOW_FRAME_THRESHOLD_MS/);
        assert.match(performance, /unknownMemoryMobile/);
        assert.match(performance, /const INITIAL_PRESSURE_GRACE_MS = 7000/);
        assert.match(performance, /if \(entry\.startTime < pressureGraceUntil\) continue/);
        assert.match(performance, /longTaskObserver\.observe\(\{ type: 'longtask' \}\)/);
        assert.match(performance, /export function refreshPerformanceProbe/);
        assert.match(performance, /document\.documentElement\.dataset\.performance/);
        assert.match(main, /initializePerformanceProfile\(\)/);
        assert.match(main, /global\.css/);
    });

    it('keeps route motion compositor-only and bounded during navigation', () => {
        const packageJson = JSON.parse(source('package.json'));
        const app = source('src/frontend/App.vue');
        const motion = source('src/frontend/utils/motion.js');
        const animations = source('src/frontend/styles/jingyue/components.css');

        assert.match(packageJson.dependencies.animejs, /^\^4\./);
        assert.match(motion, /element\.animate\(/);
        assert.match(motion, /isReducedPerformance\(\)/);
        assert.match(motion, /prefers-reduced-motion: reduce/);
        assert.doesNotMatch(motion, /querySelectorAll|filter:|blur\(|scale\(/);
        assert.doesNotMatch(motion, /(?:width|height|top|left):\s*\[/);
        assert.match(app, /routeProgressVisible/);
        assert.match(app, /ROUTE_PROGRESS_DELAY_MS = 96/);
        assert.match(app, /routeOwnsLoading/);
        assert.match(app, /:css="false"/);
        assert.doesNotMatch(app, /route-transition-veil/);
        assert.doesNotMatch(animations, /\[class\*="grid"\][\s\S]*>\s*:where\(article, a, button, li, div\)/);
    });

    it('prefetches only a small adjacent route set during idle time', () => {
        const router = source('src/frontend/router/index.js');

        assert.match(router, /isReducedPerformance\(\)/);
        assert.match(router, /scheduleIdleTask/);
        assert.match(router, /hub: \[StagePage, PlazaPage\]/);
        assert.match(router, /if \(!loaders\.length \|\| to\.name === 'room'\) return/);
        assert.doesNotMatch(router, /setTimeout\(warm,.*(?:70|180)/);
        assert.doesNotMatch(router, /hub: \[[^\]]*(?:RoomPage|RoomSettingsPage|ArenaPage)/);
    });

    it('shares route-load promises and prefetches navigation intent without forcing slow connections', () => {
        const router = source('src/frontend/router/index.js');
        const shell = source('src/frontend/layouts/AppShell.vue');
        const hub = source('src/frontend/pages/HubPage.vue');

        assert.match(router, /let routePromise = null/);
        assert.match(router, /if \(!routePromise\)/);
        assert.match(router, /export function warmRoutePath\(path\)/);
        assert.match(router, /\['slow-2g', '2g', '3g'\]\.includes\(effectiveType\)/);
        assert.match(router, /reduced \? loaders\.slice\(0, 1\) : loaders/);
        assert.match(router, /refreshPerformanceProbe\(\)/);
        assert.match(router, /router\.resolve\(path\)/);
        assert.match(shell, /@pointerenter="warmRoutePath\(item\.path\)/);
        assert.match(source('src/frontend/utils/routeNavigation.js'), /pointerover/);
        assert.match(hub, /<RouterLink/);
        assert.match(source('src/frontend/App.vue'), /prefetch: warmRoutePath/);
    });

    it('keeps mobile actions wrapping and the pixel canvas independently editable', () => {
        const plaza = source('src/frontend/styles/routes/plaza.css');
        const arena = source('src/frontend/styles/routes/arena.css');
        const arenaPage = source('src/frontend/pages/ArenaPage.vue');
        assert.match(plaza, /\.plaza-msg-footer[^}]*flex-wrap: wrap/);
        assert.match(arena, /\.pixel-art-actions/);
        assert.match(arenaPage, /const tool = ref\('brush'\)/);
        assert.match(source('backend/routes/hub-preview.js'), /preview:\s*true/);
        assert.match(source('src/frontend/pages/HubPage.vue'), /image: content\.value\?\.pixel[\s\S]*: siteArt\.pixelCover/);
    });

    it('keeps Pixel panels and dialogs scrollable within the drawing workspace', () => {
        const arena = source('src/frontend/styles/routes/arena.css');
        assert.match(arena, /\.ps-panels-scroll[^}]*overflow-y:\s*auto/s);
        assert.match(arena, /\.ps-form-dialog[^}]*overflow-y:\s*auto/s);
        assert.match(arena, /@media \(max-width: 760px\)/);
        assert.doesNotMatch(source('src/frontend/styles/jingyue/components.css'), /\.arena-controls[^}]*overflow:\s*hidden/s);
    });

    it('opens Pixel with a central canvas and on-demand community/publishing panels', () => {
        const styles = source('src/frontend/styles/routes/arena.css');
        const page = source('src/frontend/pages/ArenaPage.vue');
        assert.match(page, /const galleryOpen = ref\(false\)/);
        assert.match(page, /ref="publishDialogRef"[\s\S]*@submit\.prevent="shareArtwork"/);
        assert.match(page, /ref="galleryDialogRef"/);
        assert.match(page, /const PIXEL_GALLERY_PAGE_SIZE = 12/);
        assert.match(styles, /grid-template-columns:\s*52px minmax\(0, 1fr\) 288px/);
        assert.match(styles, /\.ps-panels-scroll[^}]*overflow-y:\s*auto/s);
        assert.match(styles, /@media \(max-width: 760px\)/);
        assert.match(page, /useResizeObserver\(canvasViewportRef, handleCanvasViewportResize\)/);
    });

    it('defers offscreen gallery canvases without delaying the editable pixel canvas', () => {
        const canvas = source('src/frontend/components/PixelCanvasCells.vue');
        const arena = source('src/frontend/pages/ArenaPage.vue');

        assert.match(canvas, /deferOffscreen: \{ type: Boolean, default: false \}/);
        assert.match(canvas, /useIntersectionObserver\(canvasRef,/);
        assert.match(canvas, /visibility\.stop\(\)/);
        assert.match(canvas, /!visibility\?\.isSupported\.value/);
        assert.match(canvas, /rootMargin: '700px 0px'/);
        assert.match(canvas, /if \(!renderReady\.value\) return/);
        assert.match(canvas, /function renderPixelChanges\(changes\)/);
        assert.match(canvas, /defineExpose\(\{\s*renderPixelChanges/s);
        assert.match(arena, /pixelCanvasRef\.value\?\.renderPixelChanges\(pixelChanges\)/);
        assert.doesNotMatch(arena, /scheduleStrokeCommit/);
        assert.equal((arena.match(/\bdefer-offscreen\b/g) || []).length, 1);
        assert.match(arena, /class="pixel-art-preview"[\s\S]*?<PixelCanvasCells[\s\S]*?defer-offscreen/);
    });

    it('loads Gallery random media only on demand without background polling', () => {
        const gallery = source('src/frontend/pages/GalleryPage.vue');
        assert.match(gallery, /@click="browseRandom"/);
        assert.match(gallery, /loading="lazy" decoding="async"/);
        assert.doesNotMatch(gallery, /setInterval|loadRandomFeatureImage|loadLatestImage/);
        assert.match(gallery, /requestId !== listRequestId/);
    });

    it('keeps mobile content and immersive controls inside the viewport', () => {
        const stage = source('src/frontend/styles/routes/stage.css');
        const room = source('src/frontend/styles/routes/room.css');
        const accessPage = source('src/frontend/pages/AccessPage.vue');
        const accessStyles = source('assets/css/vue/pages/access.css');
        const attachments = source('src/frontend/pages/AttachmentsPage.vue');
        assert.match(stage, /@media \(max-width: 600px\)/);
        assert.match(stage, /\.journal-cover[^}]*aspect-ratio:/);
        assert.match(room, /height: var\(--ts-visual-height, 100dvh\)/);
        assert.match(room, /\.room-utility-panel[^}]*inset: 20% 0 0/);
        assert.match(accessPage, /<video/);
        assert.match(accessStyles, /\.access-video\s*\{[^}]*pointer-events:\s*none[^}]*touch-action:\s*none/s);
        assert.match(attachments, /let assetLoadController = null/);
        assert.match(attachments, /assetLoadController\?\.abort\(\)/);
        assert.match(attachments, /matchMedia\('\(max-width: 760px\)'\)\.matches \? 18 : 36/);
        assert.match(attachments, /preload="none"[\s\S]*disablepictureinpicture[\s\S]*disableremoteplayback/);
        assert.match(attachments, /v-if="state\.totalPages > 1" class="attachments-pager"/);
    });

    it('keeps Access copy legible over moving backgrounds', () => {
        const styles = source('assets/css/vue/pages/access.css');
        assert.match(styles, /--access-ink: #fff6e9/);
        assert.match(styles, /\.access-overlay[^}]*gradient/s);
        assert.match(styles, /text-shadow:/);
        assert.match(styles, /\.access-copyright/);
    });

    it('uses compressed full-resolution backgrounds and a lightweight pet frame', () => {
        const runtime = [
            source('src/frontend/utils/assetUrl.js'),
            source('src/frontend/styles/routes/room.css'),
            source('src/frontend/styles/routes/hub.css')
        ].join('\n');
        const baseThemes = [
            source('src/frontend/styles/jingyue/tokens.css'),
            source('src/frontend/styles/jingyue/background.css'),
            source('src/frontend/styles/jingyue/components.css')
        ].join('\n');
        const productPolish = source('src/frontend/styles/jingyue/auth.css');
        const pet = source('src/frontend/components/SitePet.vue');

        assert.ok(bytes('assets/images/tsukuyomi-bg.webp') < bytes('assets/images/tsukuyomi-bg.png') * 0.15);
        assert.ok(bytes('assets/images/room-bg.webp') < 350 * 1024);
        assert.ok(bytes('assets/images/auth-visual-bg.webp') < bytes('assets/images/auth-visual-bg.png') * 0.05);
        assert.ok(bytes('assets/pets/yachiyo/spritesheet-perf-r2.webp') < 1.2 * 1024 * 1024);
        assert.ok(bytes('assets/pets/yachiyo/idle.webp') < 30 * 1024);
        const model = fs.readFileSync(path.join(root, 'models/tsukimi-yachiyo/tsukimi-yachiyo.moc3'));
        const compressedModel = fs.readFileSync(path.join(root, 'models/tsukimi-yachiyo/tsukimi-yachiyo.moc3.gzip-r1'));
        assert.ok(compressedModel.length < model.length * 0.45);
        assert.deepEqual(zlib.gunzipSync(compressedModel), model);
        assert.match(pet, /spritesheet-perf-r2\.webp/);
        assert.doesNotMatch(runtime, /(?:tsukuyomi|room)-bg\.png/);
        const authFrame = source('src/frontend/components/AuthFrame.vue');
        assert.match(authFrame, /still-yachiyo\.webp\?auth-cover/);
        assert.match(authFrame, /'--auth-portrait'/);
        assert.match(productPolish, /\.auth-visual\s*\{[^}]*var\(--auth-portrait\)/);
        assert.doesNotMatch(runtime, /room-night-apartment/);
        assert.doesNotMatch(baseThemes, /tsukuyomi-bg\.webp/);
        assert.doesNotMatch(productPolish, /body,\s*html\[data-theme="dark"\] body,\s*body\.vue-global-bg-route\s*\{[^}]*tsukuyomi-bg/s);
    });

    it('keeps the pet guidance available while avoiding its full sprite animation on reduced devices', () => {
        const app = source('src/frontend/App.vue');
        const pet = source('src/frontend/components/SitePet.vue');

        assert.match(app, /defineAsyncComponent\(\(\) => import\('\.\/components\/SitePet\.vue'\)\)/);
        assert.match(app, /showSitePet = computed\(\(\) => route\.name === 'gomoku' \|\| \(guideRequested\.value && route\.name !== 'chatroom'\)\)/);
        assert.match(app, /:reduced="petReduced"/);
        assert.match(pet, /assets\/pets\/yachiyo\/idle\.webp/);
        assert.match(pet, /if \(motionReduced \|\| props\.reduced\) return/);
        assert.match(pet, /@click="activatePet"/);
        assert.match(pet, /if \(!gameInteraction\.value\) return openGuide\(\)/);
        assert.match(pet, /<DialogContent class="site-guide-dialog"/);
    });

    it('uses the Room render budget while keeping the original model loading path', () => {
        const styles = source('src/frontend/styles/routes/room.css');
        const room = source('src/live2d/main-room.ts');
        const pacing = source('src/live2d/room-frame-pacing.mjs');
        const subdelegate = source('src/live2d/lappsubdelegate.ts');
        const bridge = source('src/frontend/services/room/live2dCubismBehaviorBridge.js');
        const loader = source('src/frontend/services/room/live2dBridge.js');

        assert.match(styles, /data-performance='reduced'/);
        assert.match(styles, /backdrop-filter: none/);
        assert.match(room, /computeRoomFrameInterval\(/);
        assert.match(pacing, /activeMinimumFps: 10/);
        assert.match(pacing, /idleMinimumFps: 8/);
        assert.match(bridge, /currentFrameInterval\(\)/);
        assert.match(subdelegate, /window\.devicePixelRatio \|\| 1/);
        assert.match(subdelegate, /clientWidth \* ratio/);
        assert.match(subdelegate, /mobile: this\.exclusiveContext/);
        assert.match(loader, /loadScript\(CORE_SCRIPT\).*loadScript\(ROOM_SCRIPT\)/s);
        assert.doesNotMatch(loader, /loadScript\(assetUrl\(/);
        assert.doesNotMatch(loader, /assetUrl/);
        const preload = source('src/frontend/services/room/roomModelPreload.js');
        assert.match(loader, /preloadRoomBinary\(\)/);
        assert.match(preload, /tsukimi-yachiyo\.moc3/);
        assert.match(preload, /MODEL_MOC_COMPRESSED/);
        assert.match(preload, /window\.DecompressionStream/);
    });

    it('hints the compressed Room binary only once and respects browser and traffic constraints', () => {
        const code = source('src/frontend/services/room/roomModelPreload.js').replace(/^export /gm, '');
        const links = [];
        const document = {
            hidden: false,
            createElement: () => ({ dataset: {} }),
            head: {
                querySelector: selector => links.find(link => selector === 'link[data-room-preload="' + link.href + '"]'),
                appendChild: link => links.push(link)
            }
        };
        const navigator = { connection: { saveData: false }, vendor: 'Google Inc.' };
        const window = {};
        const { preloadRoomBinary, preloadRoomResource } = require('node:vm').runInNewContext(
            code + '\n({ preloadRoomBinary, preloadRoomResource })', { document, navigator, window }
        );
        const hint = () => preloadRoomBinary({ early: true });
        hint();
        assert.equal(links.length, 0);
        preloadRoomBinary();
        assert.match(links.pop().href, /\.moc3$/);
        window.DecompressionStream = class {};
        document.hidden = true;
        hint();
        document.hidden = false;
        navigator.connection.saveData = true;
        hint();
        navigator.connection.saveData = false;
        navigator.vendor = 'Apple Computer, Inc.';
        hint();
        preloadRoomBinary();
        preloadRoomResource({ as: 'fetch', href: '/model.json' });
        assert.equal(links.length, 0);
        preloadRoomResource({ as: 'script', href: '/renderer.js' });
        assert.equal(links.pop().as, 'script');
        navigator.vendor = 'Google Inc.';
        hint();
        hint();
        preloadRoomBinary();
        assert.equal(links.length, 1);
        assert.match(links[0].href, /\.moc3\.gzip-r1$/);
        assert.equal(links[0].as, 'fetch');
        assert.equal(links[0].crossOrigin, 'anonymous');
        assert.equal(links[0].fetchPriority, 'low');
    });

    it('reserves main-thread headroom based on render cost instead of capping capable phones at 24 fps', async () => {
        const moduleUrl = pathToFileURL(path.join(root, 'src/live2d/room-frame-pacing.mjs')).href;
        const pacing = await import(`${moduleUrl}?test=${Date.now()}`);

        const reducedIdle = pacing.computeRoomFrameInterval({
            profile: 'reduced',
            active: false,
            averageRenderCostMs: 10.6,
            renderCostMs: 10.6,
            currentIntervalMs: 1000 / 60
        });
        assert.ok(reducedIdle > 1000 / 60);
        assert.ok(reducedIdle < 1000 / 24);
        for (const profile of ['balanced', 'reduced']) {
            for (const active of [false, true]) {
                assert.equal(pacing.computeRoomFrameInterval({
                    profile, active, averageRenderCostMs: 3, renderCostMs: 3,
                    currentIntervalMs: 1000 / 60
                }), 1000 / 60);
            }
        }

        const balancedActive = pacing.computeRoomFrameInterval({
            profile: 'balanced',
            active: true,
            averageRenderCostMs: 8,
            renderCostMs: 8,
            currentIntervalMs: 1000 / 30
        });
        assert.ok(balancedActive < 1000 / 30);

        const overloaded = pacing.computeRoomFrameInterval({
            profile: 'reduced',
            active: false,
            averageRenderCostMs: 400,
            renderCostMs: 400,
            currentIntervalMs: 1000 / 24
        });
        assert.ok(overloaded > 1000 / 24);
        assert.ok(overloaded <= 1000 / 8 + 0.01);
        const severelyOverloaded = pacing.computeRoomFrameInterval({
            profile: 'reduced',
            active: false,
            averageRenderCostMs: 5500,
            renderCostMs: 5500,
            currentIntervalMs: 2000
        });
        assert.ok(severelyOverloaded >= 1000 / 8 - 0.01);
        assert.ok(severelyOverloaded <= 1000 / 8 + 0.01);
        assert.equal(pacing.roomFramePacingSnapshot({
            profile: 'reduced',
            targetIntervalMs: reducedIdle
        }).profile, 'reduced');
    });

    it('drops stale Live2D physics work instead of replaying it after a slow frame', () => {
        const physics = source('lib/Framework/src/physics/cubismphysics.ts');
        const buffers = source('lib/Framework/src/rendering/cubismdrawablebuffers.ts');
        const model = source('src/live2d/lappmodel.ts');
        const textures = source('src/live2d/lapptexturemanager.ts');

        assert.match(physics, /const MaxPhysicsStepsPerEvaluation = 1/);
        assert.match(physics, /physicsSteps < MaxPhysicsStepsPerEvaluation/);
        assert.match(physics, /Math\.min\(deltaTimeSeconds, physicsDeltaTime\)/);
        assert.doesNotMatch(physics, /\.slice\(destinationParameterIndex\)/);
        assert.match(physics, /function updateOutputParameterValue\(\s*parameterValue: number/);
        assert.match(physics, /this\._physicsRig\.inputs\.getRange/);
        assert.match(physics, /particle\.position\.x =/);
        assert.match(buffers, /gl\.bufferSubData\(target, 0, data\)/);
        assert.match(model, /Math\.max\(LAppPal\.getDeltaTime\(\), 0\),\s*1 \/ 15/);
        assert.doesNotMatch(textures, /textureInfo\.img\s*=/);
        assert.match(textures, /queueMicrotask\(\(\) => \{\s*if \(!this\.lifetime\.signal\.aborted\) callback\(textureInfo\);/);
        assert.match(textures, /public release\(\): void \{\s*this\.lifetime\.abort\(\);/);
        assert.match(model, /this\.assetLifetime\.abort\(\);\s*super\.release\(\);/);
    });
});
