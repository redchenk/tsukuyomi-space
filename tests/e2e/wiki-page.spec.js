const { test, expect } = require('../e2e-fixtures.cjs');

test('Wiki loads as a production route and core interactions work', async ({ page }) => {
  const response = await page.goto('/wiki?chapter=full');
  expect(response?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: '完整百科' })).toBeVisible();
  await expect(page.getByText('8000 年的时间闭环')).toBeHidden();

  await page.getByText('展开完整剧情与结局剧透', { exact: true }).click();
  await expect(page.getByText('8000 年的时间闭环')).toBeVisible();

  await page.getByRole('button', { name: '主角' }).click();
  await expect(page.locator('.wiki-character-card')).toHaveCount(3);
  await expect(page.getByText('显示 3 位角色')).toBeVisible();

  const kaguyaCard = page.getByRole('link', { name: '查看辉夜角色词条' });
  await expect(kaguyaCard).toHaveCSS('cursor', 'pointer');
  await kaguyaCard.hover();
  await kaguyaCard.focus();
  await expect(kaguyaCard).toBeFocused();
  await kaguyaCard.click();
  await expect(page).toHaveURL(/\/wiki\/characters\/kaguya$/);
  await page.goto('/wiki?chapter=full');
  await expect(page.getByRole('heading', { level: 1, name: '完整百科' })).toBeVisible();

  await page.getByRole('button', { name: '虚拟空间“月读”' }).click();
  const dialog = page.getByRole('dialog', { name: '月读／TSUKUYOMI' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '关闭词条速览' })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('link', { name: /打开独立词条/ })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: '关闭词条速览' })).toBeFocused();
  await dialog.getByRole('button', { name: '关闭词条速览' }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole('button', { name: '翻唱' }).click();
  await expect(page.locator('.wiki-music-row')).toHaveCount(7);
});

test('Wiki table of contents tracks rapid scrolling without skipping sections', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/wiki?chapter=full');
  await expect(page.locator('.wiki-toc a.active')).toHaveCount(1);

  const observed = await page.evaluate(async () => {
    const nextFrame = () => new Promise((resolve) => window.requestAnimationFrame(resolve));
    const root = document.documentElement;
    const previousScrollBehavior = root.style.scrollBehavior;
    const links = Array.from(document.querySelectorAll('.wiki-toc a'));
    const ids = links.map((link) => link.getAttribute('href')?.slice(1)).filter(Boolean);
    const sequence = [];
    const recordActive = () => {
      const id = document.querySelector('.wiki-toc a.active')?.getAttribute('href')?.slice(1);
      if (id && sequence.at(-1) !== id) sequence.push(id);
    };
    const observer = new MutationObserver(recordActive);

    root.style.scrollBehavior = 'auto';
    links.forEach((link) => observer.observe(link, { attributes: true, attributeFilter: ['class'] }));
    window.scrollTo(0, 0);
    await nextFrame();
    await nextFrame();
    recordActive();

    for (let step = 1; step <= 100; step += 1) {
      const maxScroll = root.scrollHeight - window.innerHeight;
      window.scrollTo(0, (maxScroll * step) / 100);
      await nextFrame();
    }
    window.scrollTo(0, root.scrollHeight);
    await nextFrame();
    await nextFrame();
    const down = [...sequence];

    sequence.length = 0;
    recordActive();
    for (let step = 99; step >= 0; step -= 1) {
      const maxScroll = root.scrollHeight - window.innerHeight;
      window.scrollTo(0, (maxScroll * step) / 100);
      await nextFrame();
    }
    window.scrollTo(0, 0);
    await nextFrame();
    await nextFrame();
    const up = [...sequence];

    observer.disconnect();
    root.style.scrollBehavior = previousScrollBehavior;
    return { ids, down, up };
  });

  expect(observed.down).toEqual(observed.ids);
  expect(observed.up).toEqual([...observed.ids].reverse());
});

test('Character and term secondary pages support direct production access', async ({ page }) => {
  const kaguyaResponse = await page.goto('/wiki/characters/kaguya');
  await expect(page.locator('#boot-splash')).toHaveCount(0);
  expect(kaguyaResponse?.status()).toBe(200);
  const profile = page.locator('#source-profile');
  await expect(profile.getByRole('heading', { name: '基本资料', exact: true, level: 3 })).toBeVisible();
  await expect(profile.locator('dt').first()).toHaveText('地区译名');
  await expect(profile.locator('dl > div:not(:has(dt + dd))')).toHaveCount(0);
  await expect(page.getByRole('button',{ name: '月读', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button',{ name: '现实', exact: true }).click();
  const realityImage = page.getByAltText('辉夜现实形象透明立绘');
  await expect(realityImage).toBeVisible();
  await expect(realityImage).toHaveAttribute('src', '/assets/images/wiki/entries/characters/kaguya-reality.webp');
  await expect(realityImage).toHaveJSProperty('naturalWidth', 1200);
  await expect(page.locator('.wiki-entry-hero-copy').getByText('角色词条', { exact: true })).toHaveCount(0);
  await expect(page.locator('.wiki-entry-hero-visual > figcaption')).toHaveCount(0);
  await expect(page.locator('.wiki-entry-article > .wiki-entry-notice')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 2, name: '注释及外部链接' })).toHaveCount(0);
  await expect(page.locator('.wiki-entry-toc a[href="#source-notes"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '现实', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.moon')).toHaveCount(0);
  const realityButtonIsTopmost = await page.getByRole('button', { name: '现实', exact: true }).evaluate((button) => {
    const rect = button.getBoundingClientRect();
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)?.closest('button') === button;
  });
  expect(realityButtonIsTopmost).toBe(true);
  await page.getByRole('button', { name: '月读', exact: true }).click();
  const tsukuyomiImage = page.getByAltText('辉夜月夜见形象透明立绘');
  await expect(tsukuyomiImage).toBeVisible();
  await expect(tsukuyomiImage).toHaveAttribute('src', '/assets/images/wiki/entries/characters/kaguya-tsukuyomi.webp');
  await expect(tsukuyomiImage).toHaveJSProperty('naturalWidth', 1200);
  await expect(page.getByRole('button', { name: '月读', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { level: 2, name: '基本资料（源条目）' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '简介' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '经历' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '角色相关逸事' })).toBeVisible();
  await expect(page.locator('.wiki-source-media-slot')).toHaveCount(26);
  await expect(page.locator('.wiki-source-media-float-right')).toHaveCount(7);
  await expect(page.locator('.wiki-source-media-center')).toHaveCount(5);
  await expect(page.locator('.wiki-source-profile')).toHaveCSS('float', 'none');
  const leadProfileOverlap = await page.evaluate(() => {
    const profile = document.querySelector('.wiki-source-profile')?.getBoundingClientRect();
    const quote = document.querySelector('.wiki-source-section#source-lead .wiki-source-quote')?.getBoundingClientRect();
    if (!profile || !quote) return true;
    return quote.left < profile.right && quote.right > profile.left && quote.top < profile.bottom && quote.bottom > profile.top;
  });
  expect(leadProfileOverlap).toBe(false);
  const spoiler = profile.locator('.wiki-source-blackout').first();
  await spoiler.focus();
  await expect(spoiler).toBeFocused();
  await expect(spoiler).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  await expect(page.locator('.wiki-source-media-float-right').first()).toHaveCSS('float', 'right');
  await expect(page.locator('.wiki-entry-infobox')).toHaveCount(0);
  await expect(page.getByText(/好，决定了！要自己创造Happy End/)).toBeVisible();
  const sourceEnding = page.getByText(/而这一次，是真正的.*皆大欢喜，可喜可贺/);
  await expect(sourceEnding).toBeHidden();
  await page.getByText('……这样的结局也好意思叫“Happy End”吗？！别开玩笑了！', { exact: true }).click();
  await expect(sourceEnding).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.wiki-source-profile')).toHaveCSS('float', 'none');
  await expect(page.locator('.wiki-source-media-float-right').first()).toHaveCSS('float', 'none');
  await page.setViewportSize({ width: 1280, height: 720 });

  const sourceCharacters = [
    { slug: 'iroha', title: '酒寄彩叶', alt: '酒寄彩叶现实形象清晰设定图', tsukuyomiAlt: '酒寄彩叶月夜见形象清晰设定图', switches: 4 },
    { slug: 'yachiyo', title: '月见八千代', alt: '月见八千代清晰角色设定图', switches: 3 },
    { slug: 'akira', title: '帝アキラ', alt: '酒寄朝日月夜见形象清晰设定图', switches: 3 },
    { slug: 'rai', title: '驹泽雷', alt: '驹泽雷月夜见形象清晰设定图', switches: 3 },
    { slug: 'noi', title: '驹泽乃依', alt: '驹泽乃依月夜见形象清晰设定图', switches: 3 },
    { slug: 'roka', title: '绫䌷芦花', alt: '绫䌷芦花现实形象清晰设定图', tsukuyomiAlt: '绫䌷芦花月夜见形象清晰设定图', switches: 4 },
    { slug: 'mami', title: '谏山真实', alt: '谏山真实现实形象清晰设定图', tsukuyomiAlt: '谏山真实月夜见形象清晰设定图', switches: 4 }
  ];

  for (const character of sourceCharacters) {
    const characterResponse = await page.goto(`/wiki/characters/${character.slug}`);
    expect(characterResponse?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1, name: character.title })).toBeVisible();
    await expect(page.locator('.wiki-entry-hero-copy').getByText('角色词条', { exact: true })).toHaveCount(0);
    if (character.tsukuyomiAlt) await page.getByRole('button',{ name: '现实', exact: true }).click();
    const characterImage = page.getByAltText(character.alt);
    await expect(characterImage).toBeVisible();
    await expect.poll(() => characterImage.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('.wiki-entry-image-variants button')).toHaveCount(character.switches);
    if (character.tsukuyomiAlt) {
      const tsukuyomiButton = page.getByRole('button', { name: '月读', exact: true });
      await tsukuyomiButton.click();
      await expect(tsukuyomiButton).toHaveAttribute('aria-pressed', 'true');
      const tsukuyomiImage = page.getByAltText(character.tsukuyomiAlt);
      await expect(tsukuyomiImage).toBeVisible();
      await expect.poll(() => tsukuyomiImage.evaluate((image) => image.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(page.getByRole('heading', { level: 2, name: '基本资料（源条目）' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '简介' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '经历' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '角色相关逸事' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: '注释及外部链接' })).toHaveCount(0);
    await expect(page.locator('.wiki-entry-article > .wiki-entry-notice')).toHaveCount(0);
    await expect(page.locator('.wiki-entry-infobox')).toHaveCount(0);
    expect(await page.locator('.wiki-entry-article').evaluate((article) => article.innerText.length)).toBeGreaterThan(1000);
    const sourceRenderingArtifacts = await page.locator('.wiki-entry-article').evaluate((article) => {
      const tokens = ['{{', '}}', '[[', ']]', '<span', '</span>', '&lt;br', '&gt;'];
      return tokens.filter((token) => article.innerText.includes(token));
    });
    expect(sourceRenderingArtifacts).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

    if (character.slug === 'yachiyo') {
      const blackoutCaption = page.locator('.wiki-source-media-slot figcaption').filter({ hasText: '从此，我们再也没有听说过这位敲墙邻居的下落' });
      await expect(blackoutCaption).toHaveCount(1);
      await expect(blackoutCaption.locator('.wiki-source-blackout')).toHaveText('。南无三，今天也为您带来月读空间的黑暗真实');
      const lineBreakCaption = page.locator('.wiki-source-media-slot figcaption').filter({ hasText: '弥生时代以前的饭纯纯一坨' });
      await expect(lineBreakCaption).toHaveCount(1);
      await expect(lineBreakCaption.locator('br')).toHaveCount(1);
    }

    if (character.slug === 'iroha') {
      const moegirlCard = page.locator('.wiki-entry-moegirl-card');
      await expect(moegirlCard).toHaveAttribute('href', 'https://zh.moegirl.org.cn/%E9%85%92%E5%AF%84%E5%BD%A9%E5%8F%B6');
      await expect(moegirlCard).toHaveAttribute('target', '_blank');
      await expect(moegirlCard).toHaveAttribute('rel', 'noopener noreferrer');
    }
  }

  const termResponse = await page.goto('/wiki/terms/tsukuyomi');
  expect(termResponse?.status()).toBe(200);
  await expect(page.getByRole('heading', { level: 1, name: '月读／TSUKUYOMI' })).toBeVisible();
  const termImage = page.getByAltText('月读／TSUKUYOMI：公式书场景裁图');
  await expect(termImage).toBeVisible();
  await expect(termImage).toHaveJSProperty('naturalWidth', 1095);
  await expect(page.getByText(/公式ガイドブック.*第 41 页/)).toBeVisible();
  await expect(page.getByRole('link', { name: /月见八千代/ })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: '图片资料' })).toBeVisible();

  await page.goto('/wiki/characters/fushi');
  const directoryFallback = page.locator('.wiki-entry-moegirl-card');
  await expect(directoryFallback).toContainText('该角色暂无独立词条');
  await expect(directoryFallback).toHaveAttribute('href', 'https://zh.moegirl.org.cn/%E8%B6%85%E6%97%B6%E7%A9%BA%E8%BE%89%E5%A4%9C%E5%A7%AC%EF%BC%81#%E4%B8%BB%E8%A6%81%E8%A7%92%E8%89%B2');
});

test('Wiki mobile layout retains navigation and spoiler protection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/wiki');
  await expect(page.locator('.archive-index a')).toHaveCount(9);
  await expect(page.getByAltText('原创月夜虚拟舞台插画：新月传送门与星空城市')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: '月读百科' })).toBeVisible();
  await expect(page.getByText('8000 年的时间闭环')).toBeHidden();
  await page.locator('.fushi-pull').click();
  await expect(page.locator('.island-main > a[aria-current=page]')).toHaveAttribute('href', '/wiki');
  await page.keyboard.press('Escape');
  await expect(page.locator('#site-navigation')).toBeHidden();
  await expect(page.locator('.fushi-pull')).toBeFocused();
  await page.getByRole('searchbox', { name: '词条速查' }).fill('八千代');
  await expect(page.locator('.archive-hits').getByText(/找到 \d+ 项/)).toBeVisible();
  await expect(page.locator('.site-pet-route-wiki')).toBeHidden();

  await page.goto('/wiki/characters/yachiyo');
  await expect(page.getByAltText('月见八千代清晰角色设定图')).toBeVisible();
  await expect(page.locator('.wiki-source-profile')).toHaveCSS('float', 'none');
  await expect(page.locator('.wiki-source-media-slot')).toHaveCount(26);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test('Wiki looks up entries above the mobile contents and loads portraits on approach', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const portraits = [];
  page.on('request', request => {
    if (/\/still-[a-z]+-banner-/.test(request.url())) portraits.push(request.url());
  });
  await page.goto('/wiki');
  const field = page.getByRole('searchbox', { name: '词条速查' });
  await expect(field).toBeInViewport();
  // The first rows of the index may enter the 240px preload margin on page load.
  const loadedLast = () => portraits.some(url => url.includes('still-terukoto-banner-'));
  expect(loadedLast()).toBe(false);
  await field.fill('八千代');
  await expect(page.locator('.wiki-matches').getByRole('link').first()).toBeVisible();
  await field.clear();
  await expect(page.locator('.wiki-matches')).toHaveCount(0);
  expect(loadedLast()).toBe(false);
  await page.locator('.archive-index a[href*="characters"]').click();
  await expect(page.getByText('页面目录', { exact: true })).toBeVisible();
  await expect(page.locator('.wiki-character-card img').first()).toBeInViewport({ timeout: 5000 });
  await expect.poll(() => portraits.some(url => url.includes('still-kaguya-banner-'))).toBe(true);
  await page.locator('.wiki-character-card img').last().scrollIntoViewIfNeeded();
  await expect.poll(loadedLast).toBe(true);
  const link = page.getByRole('link', { name: '查看辉夜角色词条' });
  await expect(link).toHaveAttribute('href', /\/wiki\/characters\/kaguya/);
  await link.press('Enter');
  await expect(page).toHaveURL(/\/wiki\/characters\/kaguya/);
});

test('Archive walk remembers its station and supports full artwork without losing focus', async ({ page }) => {
  await page.goto('/wiki');
  const strip = page.locator('.archive-stops');
  await expect(strip.locator('a')).toHaveCount(5);
  await strip.locator('a').first().click();
  await expect(page.locator('.archive-landscape')).toBeInViewport();
  const next = page.getByRole('link', { name: '下一站' });
  await next.click();
  await expect(page).toHaveURL(/stop=town/);
  await expect(strip.locator('a').nth(1)).toHaveAttribute('aria-current', 'page');
  const art = page.getByRole('button', { name: '欣赏场景大图' });
  await art.focus();
  await art.press('Enter');
  const dialog = page.getByRole('dialog', { name: '欣赏场景大图' });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.locator('img').evaluate(node => node.naturalWidth)).toBeGreaterThan(720);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(art).toBeFocused();
  await page.goBack();
  await expect(strip.locator('a').first()).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(strip.locator('a').first()).toBeInViewport();
});

test('Archive toggles a film still and model sheet, and retains reading size across entries', async ({ page }) => {
  await page.goto('/wiki/characters/kaguya');
  const photo = page.locator('.wiki-entry-image-frame img');
  await expect(photo).toHaveAttribute('src', /kaguya-tsukuyomi/);
  for (const [label, pattern] of [['剧照',/still-kaguya/],['设定图',/kaguya\.png/]]) {
    await page.getByRole('button', { name: label, exact: true }).click();
    await expect(photo).toHaveAttribute('src', pattern);
    await expect.poll(() => photo.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  }
  await page.getByRole('button', { name: '增大字号' }).click();
  await expect(page.locator('.entry-overline output')).toHaveText('19');
  await page.goto('/wiki/terms/tsukuyomi');
  await expect(page.locator('.entry-overline output')).toHaveText('19');
});

test('Archive search supports chapters, songs and no match recovery', async ({ page }) => {
  await page.goto('/wiki');
  const field = page.getByRole('searchbox', { name: '词条速查' });
  await field.fill('no-such-archive-entry');
  await expect(page.locator('.archive-results')).toHaveCount(0);
  await expect(page.locator('.archive-hits [role=status]')).toBeVisible();
  await field.press('Escape');
  await expect(field).toBeFocused();
  await expect(page.locator('.archive-index')).toBeVisible();
  await field.fill('ray');
  const song = page.locator('.archive-results a[href*="#song-"]').first();
  const hash = (await song.getAttribute('href')).split('#')[1];
  await song.click();
  await expect(page.locator('#'+hash)).toBeInViewport();
});

test('each Wiki character has a clear film portrait and access to the original artwork', async ({ page }) => {
  await page.goto('/wiki');
  const cards = page.locator('.archive-person');
  await expect(cards).toHaveCount(12);
  for (const card of await cards.all()) {
    const slug = await card.getAttribute('data-person');
    const photo = card.locator('img');
    await card.scrollIntoViewIfNeeded();
    await expect(photo).toHaveAttribute('src', new RegExp('still-' + slug + '-banner-'));
    await expect.poll(() => photo.evaluate(node => node.naturalWidth)).toBeGreaterThanOrEqual(832);
  }
  for (const slug of ['fushi', 'doge', 'otako', 'terukoto']) {
    await page.goto('/wiki/characters/' + slug);
    const photo = page.locator('.wiki-entry-image-frame img');
    await expect(photo).toHaveAttribute('src', new RegExp('still-' + slug + '-'));
    await expect.poll(() => photo.evaluate(node => node.naturalWidth)).toBeGreaterThanOrEqual(1056);
    await page.getByRole('button', { name: '设定图', exact: true }).click();
    await expect(photo).toHaveAttribute('src', new RegExp('/wiki/entries/characters/' + slug + '\\.'));
    await expect.poll(() => photo.evaluate(node => node.naturalWidth)).toBeGreaterThan(0);
  }
});
