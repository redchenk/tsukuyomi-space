// Vite resolves URLs here. Only the selected resolution is fetched by the hero.
// The early preload in heroPortraits stays independent of this route-level list.
const originals = import.meta.glob('../assets/portraits/still-*.webp', { eager: true, import: 'default' });
const medium = import.meta.glob('../assets/portraits/still-*.webp', { eager: true, import: 'default', query: '?share-cover' });
const small = import.meta.glob('../assets/portraits/still-*.webp', { eager: true, import: 'default', query: '?banner' });
const thumbs = import.meta.glob('../assets/portraits/still-*.webp', { eager: true, import: 'default', query: '?dock-avatar' });

function portrait(slug, zh, english, ja, position, face) {
  const path = `../assets/portraits/still-${slug}.webp`;
  const art = { original: originals[path], medium: medium[path], small: small[path] };
  return { slug, zh, english, ja, position, face, art, thumb: thumbs[path] };
}

const cast = [
  portrait('yachiyo', '月见八千代', 'Yachiyo Runami', '月見ヤチヨ', '46% 14%', '50%'),
  portrait('kaguya', '辉夜', 'Kaguya', 'かぐや', '31% 12%', '46%'),
  portrait('iroha', '酒寄彩叶', 'Iroha Sakayori', '酒寄彩葉', '72% 9%', '80%'),
  portrait('akira', '帝アキラ', 'Akira Mikado', '帝アキラ', '54% 30%', '53%'),
  portrait('rai', '驹泽雷', 'Rai Komazawa', '駒沢雷', '58% 16%', '66%'),
  portrait('noi', '驹泽乃依', 'Noi Komazawa', '駒沢乃依', '63% 24%', '76%'),
  portrait('roka', '绫䌷芦花', 'Roka Ayatsumugi', '綾紬芦花', '30% 10%', '39%'),
  portrait('mami', '谏山真实', 'Mami Isayama', '諌山真実', '57% 20%', '69%'),
  portrait('fushi', 'FUSHI', 'Fushi', '不死', '48% 75%', '50%'),
  portrait('doge', '犬DOGE', 'Doge', '犬DOGE', '50% 8%', '55%'),
  portrait('otako', '忠犬宅公', 'Chuken Otako', '忠犬オタ公', '55% 34%', '67%'),
  portrait('terukoto', '乙事照琴', 'Terukoto Okkoto', '乙事照琴', '15% 28%', '18%')
];

export const castBySlug = Object.fromEntries(cast.map(person => [person.slug, person]));
export const localizedCast = tr => cast.map(person => ({
  ...person, name: tr(person.zh, person.english, person.ja)
}));
