const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-drift-fixtures.cjs');

test.use({ reducedMotion: 'reduce' });
const prompts = require('../../shared/drift-prompts.json');
const fs = require('node:fs');
const vm = require('node:vm');
const context = {};
vm.runInNewContext(fs.readFileSync(require.resolve('../../src/frontend/data/driftCopy.js'),'utf8').replace('export const driftCopy =','this.copy ='),context);
const copy = context.copy;
const headers = baseURL => ({ Origin:new URL(baseURL).origin, 'X-Requested-With':'XMLHttpRequest' });
async function login(request, baseURL, username) {
    const response = await request.post('/api/auth/login',{ headers:headers(baseURL),data:{ username,password:'mem0-test-password' } });
    expect(response.status()).toBe(200);
    return (await response.json()).data.user;
}
for (const lang of ['zh','en','ja']) {
    test(`${lang}: daily quest, shared sea and a single localized inspiration button`, async ({ page, browser, baseURL }, info) => {
        test.setTimeout(60_000);
        const text = copy[lang];
        const user = await login(page.request,baseURL,`drift-daily-${lang}-${info.project.name}`);
        await page.addInitScript(({ lang,user }) => {
            localStorage.setItem('lang',lang);
            localStorage.setItem('tsukuyomi_user',JSON.stringify(user));
            localStorage.setItem('tsukuyomi_theme','light');
        },{ lang,user });
        await page.emulateMedia({ reducedMotion:'reduce' });
        await page.goto('/growth');
        await expect(page.locator('#boot-splash')).toBeHidden();
        const task = page.locator('.growth-task').filter({ hasText:text.questLabel });
        const prompt = (await (await page.request.get('/api/drift/daily-prompt')).json()).data;
        await expect(task).toContainText(prompt.text[lang]);
        await task.click();
        const writer = page.locator('#drift-panel-write');
        const dialog = page.locator('.drift-bottle-dialog');
        await expect(writer).toBeVisible();
        await expect(writer.locator('.drift-prompt-context')).toContainText(prompt.text[lang]);
        await expect(writer.getByRole('button',{ name:text.inspire,exact:true })).toHaveCount(0);
        await expect(page.locator('.drift-daily-entry small')).toHaveCount(0);
        await expect(writer.locator('.drift-prompt-context small')).toHaveCount(0);
        const content = `A quiet day ${lang} ${info.project.name}`;
        await page.locator('#drift-draft').fill(content);
        const send = writer.locator('button[type=submit]');
        // A long localized prompt can put the send button below the mobile fold.
        await send.scrollIntoViewIfNeeded();
        await expect(send).toBeInViewport();
        await page.screenshot({ path:info.outputPath('daily-writer.png'), scale:'css' });
        await send.click();
        await expect(page.locator('#drift-panel-bottles')).toBeVisible();
        await expect(page.locator('.drift-notice')).toHaveText(text.questCompleted.replace('{xp}','20'));
        await expect(page.locator('.drift-notice')).toBeInViewport();
        await page.screenshot({ path:info.outputPath('daily-completed.png'), scale:'css' });
        const rows = (await (await page.request.get('/api/drift')).json()).data;
        const bottle = rows.find(row => row.content === content);
        expect(bottle.dailyPrompt).toEqual({ date:prompt.date,id:prompt.id });
        const id = bottle.id;
        const reader = await browser.newContext({ baseURL });
        try {
            const card = page.locator('.drift-list-item').filter({ hasText:content });
            await expect(card).toContainText(text.dailyResponse);
            await card.click();
            await expect(dialog.locator('.drift-prompt-context')).toHaveCount(0);
            await expect(dialog).not.toContainText(prompt.text[lang]);
            await expect(dialog.locator('.drift-original-paper')).toHaveText(content);
            await page.screenshot({ path:info.outputPath('daily-letter.png'), scale:'css' });
            await dialog.getByRole('button',{ name:text.closeWindow,exact:true }).click();
            await login(reader.request,baseURL,'reply-reader');
            const shared = (await (await reader.request.get('/api/drift/daily-prompt')).json()).data;
            expect(shared).toEqual(prompt);
            const picked = await reader.request.post('/api/drift/pick',{ headers:headers(baseURL),data:{} });
            expect((await picked.json()).data.id).toBe(id);
            expect((await (await reader.request.get(`/api/drift/${id}`)).json()).data.bottle.dailyPrompt).toEqual({ date:prompt.date,id:prompt.id });
            const received = await reader.newPage();
            await received.addInitScript(lang => localStorage.setItem('lang',lang),lang);
            await received.goto(`/drift?bottle=${id}`);
            const receivedLetter = received.locator('.drift-bottle-dialog');
            await expect(receivedLetter.locator('.drift-original-paper')).toHaveText(content);
            await expect(receivedLetter.locator('.drift-prompt-context')).toHaveCount(0);
            await expect(receivedLetter).not.toContainText(prompt.text[lang]);
            await received.close();
            await page.locator('.tide-actions [data-ui=secondary]').click();
            const input = page.locator('#drift-draft');
            await input.fill('Keep my own words');
            const inspire = writer.getByRole('button',{ name:text.inspire,exact:true });
            await expect(inspire).toHaveCount(1);
            await inspire.click();
            const suggestion = writer.locator('.drift-prompt-context p');
            await expect(writer.locator('.drift-prompt-context strong, .drift-prompt-context small')).toHaveCount(0);
            const first = await suggestion.textContent();
            expect(prompts.some(prompt => prompt.text[lang] === first)).toBe(true);
            await inspire.click();
            await expect(suggestion).not.toHaveText(first);
            await expect(input).toHaveValue('Keep my own words');
            const latestText = await suggestion.textContent();
            const suggested = prompts.find(prompt => prompt.text[lang] === latestText);
            await page.screenshot({ path:info.outputPath('inspiration.png'), scale:'css' });
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
            await writer.locator('.drift-panel-heading button').click();
            if (lang === 'zh') {
                await page.locator('.tide-liner .drift-daily-link').click();
                await input.fill('A separate daily draft');
                await writer.locator('.drift-panel-heading button').click();
                await chooseNavigation(page, '.header-account');
                await page.getByRole('button',{ name:'日本語',exact:true }).click();
                await expect(page.locator('html')).toHaveAttribute('lang','ja');
                await page.keyboard.press('Escape');
                await page.locator('.tide-actions [data-ui=secondary]').click();
                await expect(input).toHaveValue('Keep my own words');
                await expect(suggestion).toHaveText(suggested.text.ja);
                await expect(writer.getByRole('button',{ name:copy.ja.inspire,exact:true })).toHaveCount(1);
                await writer.locator('.drift-panel-heading button').click();
                await page.locator('.tide-liner .drift-daily-link').click();
                await expect(input).toHaveValue('A separate daily draft');
                await expect(writer.locator('.drift-prompt-context')).toContainText(prompt.text.ja);
                await writer.locator('.drift-panel-heading button').click();
            }
            await page.goto('/growth');
            await expect(task).toBeDisabled();
            expect((await (await page.request.get('/api/growth/me')).json()).data.level.totalXp).toBe(20);
        } finally {
            await page.request.post(`/api/drift/${id}/close`,{ headers:headers(baseURL),data:{} });
            await reader.close();
        }
    });
}

test('stale question review preserves the draft and lost-response retries save one bottle', async ({ page, baseURL }, info) => {
    await login(page.request,baseURL,`drift-daily-retry-${info.project.name}`);
    await page.addInitScript(() => localStorage.setItem('lang','en'));
    const prompt = (await (await page.request.get('/api/drift/daily-prompt')).json()).data;
    const old = { ...prompt,date:'2000-01-01' };
    await page.route('**/api/drift/daily-prompt',route => route.fulfill({ json:{ success:true,data:old } }));
    await page.goto('/drift?daily=1');
    const writer = page.locator('#drift-panel-write');
    await expect(page.locator('#boot-splash')).toBeHidden();
    await expect(writer.locator('.drift-prompt-context')).toBeVisible();
    await page.unroute('**/api/drift/daily-prompt');
    const input = page.locator('#drift-draft');
    const content = `Preserved across midnight and retries ${info.project.name}`;
    await input.fill(content);
    await expect(input).toHaveValue(content);
    const send = writer.locator('button[type=submit]');
    await send.click();
    await expect(writer.getByRole('status')).toHaveText(copy.en.promptChanged);
    await expect(input).toHaveValue(content);
    await expect(send).toBeDisabled();
    await writer.getByRole('button',{ name:copy.en.useTodayPrompt,exact:true }).click();
    await expect(writer.locator('.drift-prompt-context time')).toHaveText(prompt.date);
    const attempts = [];
    let id;
    await page.route('**/api/drift/daily',async route => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) {
            const response = await route.fetch();
            expect(response.status()).toBe(201);
            id = (await response.json()).data.id;
            return route.abort('connectionclosed');
        }
        return route.continue();
    });
    try {
        await send.click();
        await expect(writer.getByRole('status')).toHaveText(copy.en.submissionUnknown);
        await expect(input).toHaveValue(content);
        await writer.getByRole('button',{ name:copy.en.confirmSubmission,exact:true }).click();
        await expect(page.locator('#drift-panel-bottles')).toBeVisible();
        expect(attempts[0].requestId).toBe(attempts[1].requestId);
        const rows = (await (await page.request.get('/api/drift')).json()).data;
        expect(rows.filter(row => row.content === content)).toHaveLength(1);
        expect((await (await page.request.get('/api/growth/me')).json()).data.level.totalXp).toBe(20);
    } finally {
        if (id) await page.request.post(`/api/drift/${id}/close`,{ headers:headers(baseURL),data:{} });
    }
});

test('an unconfirmed daily submission keeps its original receipt after midnight and reopening', async ({ page, baseURL }, info) => {
    await login(page.request,baseURL,`drift-daily-midnight-${info.project.name}`);
    await page.addInitScript(() => localStorage.setItem('lang','en'));
    const prompt = (await (await page.request.get('/api/drift/daily-prompt')).json()).data;
    await page.goto('/drift?daily=1');
    await expect(page.locator('#boot-splash')).toBeHidden();
    const writer = page.locator('#drift-panel-write');
    const input = page.locator('#drift-draft');
    const content = `Receipt across midnight ${info.project.name}`;
    await input.fill(content);
    const attempts = [];
    let id;
    await page.route('**/api/drift/daily',async route => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length !== 1) return route.continue();
        const response = await route.fetch();
        expect(response.status()).toBe(201);
        id = (await response.json()).data.id;
        return route.abort('connectionclosed');
    });
    try {
        const send = writer.locator('button[type=submit]');
        await send.click();
        await expect(writer.getByRole('status')).toHaveText(copy.en.submissionUnknown);
        // The API suite covers a real server-date rollover. Here the shared
        // prompt refresh advances while a real saved receipt remains unread.
        const next = { ...prompts.find(p => p.id !== prompt.id),
            date:new Date(Date.parse(prompt.date+'T00:00:00Z')+86400000).toISOString().slice(0,10) };
        await page.route('**/api/drift/daily-prompt',route => route.fulfill({ json:{ success:true,data:next } }));
        const refreshed = page.waitForResponse(r => new URL(r.url()).pathname === '/api/drift/daily-prompt');
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await refreshed;
        await expect(send).toBeEnabled();
        await expect(writer.getByRole('button',{ name:copy.en.useTodayPrompt,exact:true })).toHaveCount(0);
        await writer.locator('.drift-panel-heading button').click();
        await page.locator('.tide-liner .drift-daily-link').click();
        await expect(writer.locator('.drift-prompt-context time')).toHaveText(prompt.date);
        await expect(input).toHaveValue(content);
        await expect(input).toHaveAttribute('readonly','');
        await send.click();
        await expect(page.locator('#drift-panel-bottles')).toBeVisible();
        expect(attempts).toHaveLength(2);
        expect(attempts[1]).toEqual(attempts[0]);
        const rows = (await (await page.request.get('/api/drift')).json()).data;
        expect(rows.filter(row => row.content === content)).toHaveLength(1);
        expect((await (await page.request.get('/api/growth/me')).json()).data.level.totalXp).toBe(20);
    } finally {
        if (id) await page.request.post(`/api/drift/${id}/close`,{ headers:headers(baseURL),data:{} });
    }
});
