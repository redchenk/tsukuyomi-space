// For the light text on film controls the brightest possible frame is the
// worst case. Composite the actual CSS background over white before measuring.
function filmContrast(control) {
  return control.evaluate(node => {
    const css = getComputedStyle(node);
    const read = color => color.match(/[\d.]+/g).map(Number);
    const luminance = rgb => rgb.slice(0, 3).reduce((total, channel, index) => {
      const x = channel / 255;
      const light = x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
      return total + light * [.2126, .7152, .0722][index];
    }, 0);
    const blend = (front, back) =>
      back.map((channel, i) => channel + (front[i] - channel) * (front[3] ?? 1));
    const base = blend(read(css.backgroundColor), [255, 255, 255]);
    const ink = blend(read(css.color), base);
    return (luminance(ink) + .05) / (luminance(base) + .05);
  });
}
module.exports = { filmContrast };
