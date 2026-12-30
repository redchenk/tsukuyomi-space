import { seasonBackgrounds } from './seasonBackgrounds';
import springBanner from '../assets/sakura/yachiyo-lake.webp?banner';
import articleCover from '../assets/sakura/moonlit-shrine.webp';
import galleryCover from '../assets/sakura/yachiyo-portrait.webp';
import pixelCover from '../assets/sakura/sakura-station.webp';
import summerBanner from '../assets/seasons/summer-v1/hero-scene.webp?banner';
import summerArticle from '../assets/seasons/summer-v1/sparkler-cover.webp';
import summerGallery from '../assets/seasons/summer-v1/background-light.webp';
import summerPixel from '../assets/seasons/summer-v1/pixel-workshop.webp';
import autumnBanner from '../assets/seasons/autumn-v2/hero-scene.webp?banner';
import autumnArticle from '../assets/seasons/autumn-v2/article-cover.webp';
import autumnGallery from '../assets/seasons/autumn-v2/background-light.webp';
import autumnPixel from '../assets/seasons/autumn-v2/pixel-workshop.webp';
import winterBanner from '../assets/seasons/winter-v1/hero-scene.webp?banner';
import winterArticle from '../assets/seasons/winter-v1/article-cover.webp';
import winterGallery from '../assets/seasons/winter-v1/background-light.webp';
import winterPixel from '../assets/seasons/winter-v1/pixel-workshop.webp';
import { activeArtwork } from '../composables/useSeasonTheme';
import { NEW_YEAR } from '../services/seasonTheme.mjs';
import { newYearArt } from './newYearArt';

// Bundled, fingerprinted artwork. User-provided covers always take precedence.
const spring = { banner: springBanner, hero: seasonBackgrounds.spring.hero, articleCover, galleryCover, pixelCover };
const summer = { banner: summerBanner, hero: seasonBackgrounds.summer.hero, articleCover: summerArticle, galleryCover: summerGallery, pixelCover: summerPixel };
const autumn = { banner: autumnBanner, hero: seasonBackgrounds.autumn.hero, articleCover: autumnArticle, galleryCover: autumnGallery, pixelCover: autumnPixel };
const winter = { banner: winterBanner, hero: seasonBackgrounds.winter.hero, articleCover: winterArticle, galleryCover: winterGallery, pixelCover: winterPixel };
const seasonalArtwork = {
  spring, summer, autumn, winter,
  [NEW_YEAR]: {
    banner: newYearArt.light.small, hero: newYearArt.light.original,
    articleCover: winterArticle, galleryCover: winterGallery, pixelCover: winterPixel
  }
};
// Getters track the reactive season inside Vue render/computed effects. URLs
// alone do not fetch images; only artwork actually displayed is downloaded.
export function seasonalArt(key, season = activeArtwork.value) { return (seasonalArtwork[season] || spring)[key]; }
export const siteArt = Object.freeze(Object.defineProperties({}, Object.fromEntries(
  Object.keys(spring).map(key => [key, { enumerable: true, get: () => seasonalArt(key) }])
)));
