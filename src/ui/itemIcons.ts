// Flat silhouette icons for inventory tiles (inline SVG, coloured by CSS currentColor).
import { findWeapon } from '../sim/infantry';
import type { ItemKind } from '../sim/items';

const svg = (vb: string, body: string): string => `<svg viewBox="${vb}" aria-hidden="true" fill="currentColor">${body}</svg>`;

const RIFLE = 'M2 17.2 L11 15.6 L22 15.1 L62 14.3 L62 15.7 L31 16.7 L27 19.4 L22.5 18.1 L12.5 21.2 L3 23.4 Z';

function weaponIcon(id: string): string {
  const w = findWeapon(id);
  switch (w.category) {
    case 'sniper':
      return svg('0 0 64 32', `<path d="${RIFLE}"/><circle cx="24.6" cy="13.6" r="1.3"/><rect x="19" y="10.4" width="15" height="2.7" rx="1.3"/><rect x="22" y="12.8" width="1.4" height="2.4"/><rect x="30" y="12.8" width="1.4" height="2.4"/>`);
    case 'smg':
      return svg('0 0 64 32', '<rect x="16" y="12.6" width="34" height="3" rx="1"/><rect x="50" y="13.2" width="11" height="1.6"/><path d="M19 15.6 h4.5 l-1.2 8.6 h-4.6 z"/><rect x="31" y="15.6" width="3.2" height="11"/><path d="M3 12.8 L16 13.2 L16 14.6 L5 15 L5 19.5 L3 19.5 Z"/>');
    case 'lmg':
      return svg('0 0 64 32', `<path d="${RIFLE}"/><rect x="27.5" y="17" width="4.2" height="6.5"/><path d="M50 15 L46 25 L47.2 25.4 L51.2 15.6 Z M51 15 L55 25 L53.8 25.4 L50 15.8 Z"/>`);
    case 'mg':
      return svg('0 0 64 32', '<path d="M2 16.5 L14 14.5 L20 14.2 L20 18 L15 18.6 L4 21.5 Z"/><rect x="18" y="12.4" width="22" height="4.6" rx="1.2"/><rect x="38" y="13.6" width="24" height="2.4"/><rect x="40" y="13" width="9" height="3.6" rx="1"/><path d="M44 16.5 L40 26 L41.2 26.4 L45.2 17 Z M45 16.5 L49 26 L47.8 26.4 L44 17.2 Z"/><path d="M22 17 h8 v2 h-1.5 v6 h-1.5 v-6 h-1.5 v4 h-1.5 v-4 h-2z"/>');
    case 'atRifle':
      return svg('0 0 64 32', '<path d="M2 17 L12 15.2 L22 14.8 L58 14 L58 15.8 L30 16.6 L26 19 L22 18 L12 20.8 L3 22.6 Z"/><rect x="56" y="12.8" width="6" height="4.2" rx="0.8"/><circle cx="25" cy="13.4" r="1.3"/><path d="M44 15.4 L40 25 L41.2 25.4 L45.2 16 Z M45 15.4 L49 25 L47.8 25.4 L44 16.2 Z"/>');
    case 'pistol':
      return svg('0 0 64 32', '<path d="M20 9.5 h26 v5 h-13.5 l-2.5 1.3 l-3.2 10.2 h-6.3 l3.4 -11.5 h-3.9 z"/><path d="M26.2 14.6 q1.6 3.4 4.6 2.4 l0.4 -1.2 q-2.4 0.6 -3.4 -1.2 z"/>');
    default:
      return svg('0 0 64 32', `<path d="${RIFLE}"/><circle cx="24.6" cy="13.6" r="1.3"/>`);
  }
}

export function itemIcon(kind: ItemKind, id: string): string {
  switch (kind) {
    case 'weapon':
      return weaponIcon(id);
    case 'ammo':
      return svg('0 0 32 32', '<rect x="6" y="8" width="20" height="2.6" rx="0.6"/>' + [8, 12.5, 17, 21.5].map((x) => `<path d="M${x} 11 h3.4 v11 l-0.6 1.5 v2.5 h-2.2 v-2.5 l-0.6 -1.5 z"/>`).join(''));
    case 'grenade':
      return id === 'stg24' || id === 'rgd33'
        ? svg('0 0 32 32', '<rect x="5" y="14.6" width="17" height="2.8" rx="1"/><rect x="21" y="11.5" width="7.5" height="9" rx="1.5"/>')
        : svg('0 0 32 32', '<ellipse cx="16" cy="18" rx="7" ry="9"/><rect x="13.5" y="5.5" width="5" height="4.5" rx="1"/><path d="M18.5 7 q6 -1 6 4 l-1.6 0 q0 -2.6 -4.4 -2.2 z"/>');
    case 'bandage':
      return svg('0 0 32 32', '<rect x="7" y="9" width="18" height="14" rx="3"/><path fill="#16160f" opacity="0.55" d="M10 12 h12 v2 h-12z M10 16 h12 v2 h-12z"/>');
    case 'medkit':
      return svg('0 0 32 32', '<rect x="5" y="9" width="22" height="16" rx="2.5"/><path d="M12 6 h8 v3 h-2 v-1.2 h-4 v1.2 h-2z"/><path fill="#16160f" opacity="0.7" d="M14.2 12 h3.6 v3.4 h3.4 v3.6 h-3.4 v3.4 h-3.6 v-3.4 h-3.4 v-3.6 h3.4z"/>');
    case 'repairkit':
      return svg('0 0 32 32', '<path d="M21.5 4.5 a6 6 0 0 0 -5.6 8 l-10.4 10.4 a2.4 2.4 0 0 0 3.4 3.4 l10.4 -10.4 a6 6 0 0 0 8 -5.6 l-3.6 3.6 l-3.4 -0.8 l-0.8 -3.4 z"/>');
    case 'binoculars':
      return svg('0 0 32 32', '<rect x="5" y="10" width="9" height="15" rx="3"/><rect x="18" y="10" width="9" height="15" rx="3"/><rect x="12" y="13" width="8" height="4" rx="1"/><rect x="6.5" y="6.5" width="6" height="4" rx="1"/><rect x="19.5" y="6.5" width="6" height="4" rx="1"/>');
  }
}
