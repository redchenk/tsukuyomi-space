import sunrise from '../assets/seasons/new-year-2027/first-sun.webp';
import sunriseMedium from '../assets/seasons/new-year-2027/first-sun.webp?share-cover';
import sunriseSmall from '../assets/seasons/new-year-2027/first-sun.webp?banner';
import midnight from '../assets/seasons/new-year-2027/midnight.webp';
import midnightMedium from '../assets/seasons/new-year-2027/midnight.webp?share-cover';
import midnightSmall from '../assets/seasons/new-year-2027/midnight.webp?banner';

// Match the early Hub preload, carousel and lightbox without downloading both skies.
export const newYearArt = {
  light: { small: sunriseSmall, medium: sunriseMedium, original: sunrise },
  dark: { small: midnightSmall, medium: midnightMedium, original: midnight }
};
