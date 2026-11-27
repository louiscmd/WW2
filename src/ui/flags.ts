// Small flag images for the battle library, drawn as inline SVG from the country data. Germany is
// shown with the military Balkenkreuz (as on its vehicles and aircraft), not the 1935-45 flag.
import { COUNTRIES, type CountryId } from '../sim/countries';

const UNION = (w: number, h: number): string => `
  <rect width="${w}" height="${h}" fill="#012169"/>
  <path d="M0 0 L${w} ${h} M${w} 0 L0 ${h}" stroke="#fff" stroke-width="${h * 0.2}"/>
  <path d="M0 0 L${w} ${h} M${w} 0 L0 ${h}" stroke="#c8102e" stroke-width="${h * 0.08}"/>
  <path d="M${w / 2} 0 V${h} M0 ${h / 2} H${w}" stroke="#fff" stroke-width="${h * 0.32}"/>
  <path d="M${w / 2} 0 V${h} M0 ${h / 2} H${w}" stroke="#c8102e" stroke-width="${h * 0.18}"/>`;

export function flagSvg(id: CountryId, w = 30, h = 20): string {
  const f = COUNTRIES[id].flag;
  let body = '';
  const n = f.bands.length;
  f.bands.forEach((c, i) => {
    body += f.vertical ? `<rect x="${(i * w) / n}" width="${w / n + 0.5}" height="${h}" fill="${c}"/>` : `<rect y="${(i * h) / n}" width="${w}" height="${h / n + 0.5}" fill="${c}"/>`;
  });
  if (id === 'DE') {
    // Balkenkreuz: black cross with white edges, centred
    body += `<path d="M${w / 2} ${h * 0.12} V${h * 0.88} M${w / 2 - h * 0.38} ${h / 2} H${w / 2 + h * 0.38}" stroke="#fff" stroke-width="${h * 0.3}"/>`;
    body += `<path d="M${w / 2} ${h * 0.17} V${h * 0.83} M${w / 2 - h * 0.33} ${h / 2} H${w / 2 + h * 0.33}" stroke="#111" stroke-width="${h * 0.16}"/>`;
  } else if (f.cross) {
    // Nordic cross, shifted toward the hoist
    const cx = w * 0.36;
    body += `<path d="M${cx} 0 V${h} M0 ${h / 2} H${w}" stroke="${f.cross}" stroke-width="${h * 0.26}"/>`;
    if (f.crossInner) body += `<path d="M${cx} 0 V${h} M0 ${h / 2} H${w}" stroke="${f.crossInner}" stroke-width="${h * 0.12}"/>`;
  }
  if (f.disc) body += `<circle cx="${w / 2}" cy="${h / 2}" r="${h * 0.3}" fill="${f.disc}"/>`;
  if (f.canton === 'union') body += id === 'UK' ? UNION(w, h) : `<svg width="${w / 2}" height="${h / 2}" viewBox="0 0 ${w} ${h}">${UNION(w, h)}</svg>`;
  if (f.canton === 'stars') {
    body += `<rect width="${w * 0.42}" height="${(h * 4) / 7}" fill="#3c3b6e"/>`;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) body += `<circle cx="${w * 0.05 + c * w * 0.1}" cy="${h * 0.09 + r * h * 0.17}" r="${h * 0.035}" fill="#fff"/>`;
  }
  return `<svg class="flag" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${COUNTRIES[id].name}">${body}<rect width="${w}" height="${h}" fill="none" stroke="rgba(0,0,0,0.35)"/></svg>`;
}
