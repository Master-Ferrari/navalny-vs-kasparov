// Crisp custom SVG naval-chess hybrid icons
// Each warship silhouette integrates its chess piece crown/crest for instant readability.

export function getShipSvg(type, owner = 'blue', extraClass = '') {
  const isBlue = owner === 'blue';
  const fill = isBlue ? '#38bdf8' : '#fb7185';
  const fillDark = isBlue ? '#0c4a6e' : '#881337';
  const stroke = isBlue ? '#e0f2fe' : '#ffe4e6';
  const accent = isBlue ? '#f5d380' : '#fda4af';

  const svgs = {
    // Flagship (King): Royal dreadnought + King's cross mast
    flagship: `
      <svg class="ship-svg ${extraClass}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M32 6V16M27 10H37" stroke="${accent}" stroke-width="3.2" stroke-linecap="round"/>
        <path d="M24 20H40L37 29H27L24 20Z" fill="${accent}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="20" y="29" width="24" height="9" rx="2" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <path d="M10 39H54L48 52H16L10 39Z" fill="${fillDark}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M16 44H48" stroke="${accent}" stroke-width="2" stroke-linecap="round" opacity="0.85"/>
        <circle cx="24" cy="33.5" r="1.8" fill="${stroke}"/>
        <circle cx="32" cy="33.5" r="1.8" fill="${stroke}"/>
        <circle cx="40" cy="33.5" r="1.8" fill="${stroke}"/>
      </svg>
    `,
    // Carrier (Queen): Angled flight deck + Queen's 3-point coronet
    carrier: `
      <svg class="ship-svg ${extraClass}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M17 19L23 28L32 14L41 28L47 19L45 31H19L17 19Z" fill="${accent}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
        <circle cx="17" cy="17" r="2.2" fill="${stroke}"/>
        <circle cx="32" cy="12" r="2.5" fill="${stroke}"/>
        <circle cx="47" cy="17" r="2.2" fill="${stroke}"/>
        <path d="M9 34H55L51 42H13L9 34Z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M16 42H48L44 52H20L16 42Z" fill="${fillDark}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M19 38H45" stroke="${stroke}" stroke-width="1.6" stroke-dasharray="4 3"/>
      </svg>
    `,
    // Battleship (Rook): Battlement turret tower + heavy hull
    battleship: `
      <svg class="ship-svg ${extraClass}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M19 14H25V20H29V14H35V20H39V14H45V25H19V14Z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
        <rect x="22" y="25" width="20" height="12" fill="${fillDark}" stroke="${stroke}" stroke-width="1.8"/>
        <path d="M10 38H54L49 51H15L10 38Z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M12 31H22M42 31H52" stroke="${accent}" stroke-width="2.8" stroke-linecap="round"/>
        <path d="M18 45H46" stroke="${fillDark}" stroke-width="2.4" stroke-linecap="round"/>
      </svg>
    `,
    // Cruiser (Bishop): Slanted mitre radar mast + sleek hull
    cruiser: `
      <svg class="ship-svg ${extraClass}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="11" r="2.8" fill="${accent}" stroke="${stroke}" stroke-width="1.5"/>
        <path d="M32 14C25 19 23 26 25 35H39C41 26 39 19 32 14Z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M29 22L36 29" stroke="${accent}" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M12 38H52L46 51H18L12 38Z" fill="${fillDark}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M22 44H42" stroke="${stroke}" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>
      </svg>
    `,
    // Submarine (Knight): Knight-profile conning tower + stealth torpedo body
    submarine: `
      <svg class="ship-svg ${extraClass}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <path d="M28 13C35 13 42 18 42 26C42 30 39 33 38 36H23C24 31 27 28 28 25L22 27L20 23L27 17L25 13H28Z" fill="${fill}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
        <circle cx="31.5" cy="19.5" r="1.6" fill="${accent}"/>
        <ellipse cx="32" cy="44" rx="22" ry="7.5" fill="${fillDark}" stroke="${stroke}" stroke-width="2"/>
        <path d="M16 44H48" stroke="${accent}" stroke-width="1.8" stroke-dasharray="3 4" stroke-linecap="round"/>
        <path d="M8 40L12 44L8 48" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    `,
    // Destroyer (Pawn): Scout dome turret + agile bow
    destroyer: `
      <svg class="ship-svg ${extraClass}" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="19" r="7" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <path d="M25 36L28 26H36L39 36H25Z" fill="${fillDark}" stroke="${stroke}" stroke-width="1.8" stroke-linejoin="round"/>
        <path d="M15 39H49L44 51H20L15 39Z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
        <path d="M32 12V8" stroke="${accent}" stroke-width="2.2" stroke-linecap="round"/>
      </svg>
    `,
  };

  return svgs[type] || '';
}

export const MINE_SVG = `
  <svg class="marker-svg mine-svg" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <circle cx="20" cy="20" r="9" fill="#92400e" stroke="#fbbf24" stroke-width="2"/>
    <circle cx="20" cy="20" r="3" fill="#fef08a"/>
    <path d="M20 5V10M20 30V35M5 20H10M30 20H35M9.5 9.5L13 13M27 27L30.5 30.5M30.5 9.5L27 13M13 27L9.5 30.5" stroke="#fbbf24" stroke-width="2.2" stroke-linecap="round"/>
  </svg>
`;

export const WRECK_SVG = `
  <svg class="marker-svg wreck-svg" viewBox="0 0 40 40" fill="none" aria-hidden="true">
    <path d="M11 11L29 29M29 11L11 29" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" opacity="0.55"/>
    <circle cx="20" cy="20" r="11" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 3" opacity="0.35"/>
  </svg>
`;
