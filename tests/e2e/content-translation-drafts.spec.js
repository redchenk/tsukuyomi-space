const { chooseNavigation } = require('../e2e-navigation-helpers.cjs');
const { test, expect } = require('../e2e-fixtures.cjs');

for (const location of ['plaza', 'article']) {
    test(`${location} keeps an unsent reply when switching community translation`, async ({ page, baseURL, browserName }, info) => {
        const local = new URL(baseURL);
        expect(['localhost', '127.0.0.1', '[::1]']).toContain(local.hostname);
        const headers = { Origin: baseURL, 'Sec-Fetch-Site': 'same-origin', 'X-Requested-With': 'XMLHttpRequest' };
        const login = await page.request.post('/api/auth/login', { headers, data: {
            username: `translation-drafts-${location}-${info.project.name}`, password: 'mem0-test-password'
        } });
        expect(login.ok()).toBe(true);
        const created = await page.request.post('/api/messages', { headers, data: {
            content: `月下的故事 ${location} ${Date.now()}`,
            ...(location === 'article' ? { article_id: 1 } : {})
        } });
        expect(created.status()).toBe(201);
        const root = (await created.json()).data;
        const reads = [];
        const writes = [];
        // Exercise the actual English-host behavior against the isolated local
        // fixture. No request reaches the production site or translation service.
        // Browsers can upgrade HTTP before routing. Intercept either scheme
        // and abort all other network destinations for this isolated fixture.
        await page.route('**/*', async route => {
            const request = route.request();
            const url = new URL(request.url());
            if (!['http://tsukuyomi-space.com', 'https://tsukuyomi-space.com'].includes(url.origin)) return route.abort();
            const translated = url.pathname.startsWith('/en-api/');
            if (url.pathname.includes('/messages') && request.method() === 'GET') reads.push(translated);
            if (request.method() === 'POST' && url.pathname.includes('/messages')) {
                writes.push({ path: url.pathname, body: request.postDataJSON() });
            }
            url.protocol = local.protocol;
            url.host = local.host;
            expect(url.origin).toBe(local.origin);
            url.pathname = url.pathname.replace(/^\/en-api\//, '/api/');
            const forwardedHeaders = { ...request.headers(), host: url.host, origin: baseURL };
            // Let the request context use its localhost fixture session, rather
            // than replacing it with the synthetic hostname's browser cookies.
            delete forwardedHeaders.cookie;
            let response = await page.request.fetch(url.toString(), {
                method: request.method(),
                maxRedirects: 0,
                headers: forwardedHeaders,
                ...(request.postDataBuffer() ? { data: request.postDataBuffer() } : {})
            });
            // Only the first browser request in a redirect chain reaches page.route.
            // Follow the fixture's canonical article URL here, never in the browser.
            if (response.status() === 301 && request.method() === 'GET') {
                const target = new URL(response.headers().location, url);
                expect(target.origin).toBe(local.origin);
                response = await page.request.get(target.href, { headers: forwardedHeaders, maxRedirects: 0 });
            }
            if (response.status() >= 300 && response.status() < 400) return route.abort();
            if (translated && url.pathname.includes('/messages') && request.method() === 'GET') {
                const body = await response.json();
                const messages = Array.isArray(body.data) ? body.data : body.data?.messages || [];
                for (const message of messages) message.content = `EN: ${message.content}`;
                await route.fulfill({ response, json: body });
            } else await route.fulfill({ response });
        });
        // WebKit cancels navigation before route handlers in offline mode.
        // Chromium also blocks the network below the fixture routes.
        if (browserName === 'chromium') await page.context().setOffline(true);
        await page.goto(`https://tsukuyomi-space.com/${location === 'plaza' ? 'plaza' : 'article?id=1'}`);
        await expect(page.locator('#boot-splash')).toHaveCount(0);
        if (location === 'plaza') {
            // Session restoration replaces the guest wall with the signed-in
            // view. Interact only after that view's first render has settled.
            await expect(page.locator('.plaza-compose-heading, .plaza-compose-trigger')).toBeVisible();
            await expect(page.locator('.plaza-wall')).toHaveAttribute('aria-busy', 'false');
            const filtered = page.waitForResponse(response => {
                const url = new URL(response.url());
                return url.pathname.endsWith('/messages') && url.searchParams.get('q') === root.content;
            });
            await page.locator('.plaza-search').fill(root.content);
            await (await filtered).finished();
            await expect(page.locator('.plaza-wall')).toHaveAttribute('aria-busy', 'false');
            await expect(page.locator('.plaza-count')).toHaveText('1');
        }
        const prefix = location === 'plaza' ? 'msg' : 'comment';
        const target = page.locator(`#${prefix}-${root.id}`);
        const replyButton = target.getByRole('button', { name: /^Reply(?: to)?(?: \d+)?$/ }).first();
        await replyButton.click();
        const draft = `这是一条还没有发送的私人回复草稿。${location} ${root.id}`;
        const input = target.locator('.message-reply-form textarea');
        await input.fill(draft);
        for (const translated of [false, true]) {
            const count = reads.length;
            await chooseNavigation(page, '.header-account');
            await page.getByRole('switch', { name: 'Translate community content' }).setChecked(translated);
            await page.locator('#site-navigation .ts-sheet-head > button').click();
            await expect.poll(() => reads.slice(count).includes(translated)).toBe(true);
            if (location === 'article') await expect(page.locator('#article-comments')).toHaveAttribute('aria-busy', 'false');
            else await expect(page.locator('.plaza-wall')).toHaveAttribute('aria-busy', 'false');
            await expect(input).toBeVisible();
            await expect(target.locator('.message-reply-quote')).toHaveText(`${translated ? 'EN: ' : ''}${root.content}`);
            await expect(input).toHaveValue(draft);
        }
        if (location === 'plaza') {
            await page.locator('.plaza-refresh-btn').click();
            await expect(page.locator('.plaza-wall')).toHaveAttribute('aria-busy', 'false');
            await expect(input).toHaveValue(draft);
        }
        expect(writes).toEqual([]);
        const submitted = page.waitForResponse(response => response.url().endsWith(`/api/messages/${root.id}/reply`) && response.request().method() === 'POST');
        const refreshedThread = location === 'plaza' ? page.waitForResponse(response => {
            const url = new URL(response.url());
            return url.pathname.endsWith('/messages') && url.searchParams.get('thread_id') === String(root.id);
        }) : null;
        await target.locator('.message-reply-form .primary-btn').click();
        const response = await submitted;
        expect(response.status(), await response.text()).toBe(201);
        const saved = (await response.json()).data;
        if (refreshedThread) await (await refreshedThread).finished();
        await expect(target.locator(`#${prefix}-${saved.id}`)).toBeVisible();
        await expect(target.locator('.message-reply-form')).toHaveCount(0);
        expect(writes).toEqual([{ path: `/api/messages/${root.id}/reply`, body: { content: draft } }]);
        await replyButton.click();
        await expect(input).toHaveValue('');
    });
}
