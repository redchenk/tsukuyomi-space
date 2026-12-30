import springHero from '../assets/sakura/yachiyo-lake.webp';
import summerHero from '../assets/seasons/summer-v1/hero-scene.webp';
import autumnHero from '../assets/seasons/autumn-v2/hero-scene.webp';
import winterHero from '../assets/seasons/winter-v1/hero-scene.webp';
import springLight from '../assets/sakura/moonwhite-lake.webp?paper';
import springDark from '../assets/sakura/moonlit-shrine.webp?paper';
import summerLight from '../assets/seasons/summer-v1/background-light.webp?paper';
import summerDark from '../assets/seasons/summer-v1/background-dark.webp?paper';
import autumnLight from '../assets/seasons/autumn-v2/background-light.webp?paper';
import autumnDark from '../assets/seasons/autumn-v2/background-dark.webp?paper';
import winterLight from '../assets/seasons/winter-v1/background-light.webp?paper';
import winterDark from '../assets/seasons/winter-v1/background-dark.webp?paper';
import firstSun from '../assets/seasons/new-year-2027/first-sun.webp?paper';
import midnight from '../assets/seasons/new-year-2027/midnight.webp?paper';
import { newYearArt } from './newYearArt';
import { NEW_YEAR } from '../services/seasonTheme.mjs';

// Imports are URLs; the browser downloads only the background in use.
export const seasonBackgrounds = {
  [NEW_YEAR]: { light: firstSun, dark: midnight, hero: newYearArt.light.original },
  spring: { light: springLight, dark: springDark, hero: springHero },
  summer: { light: summerLight, dark: summerDark, hero: summerHero },
  autumn: { light: autumnLight, dark: autumnDark, hero: autumnHero },
  winter: { light: winterLight, dark: winterDark, hero: winterHero }
};
