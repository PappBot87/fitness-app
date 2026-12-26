// The palm beach from the PappGS Synthwave theme; the sky follows the clock.
const SKIES = { Sunrise: ['#42549c', '#7c68b4', '#c47cb4', '#f4989e', '#ffca8c'], Day: ['#38468e', '#6b5aa7', '#a468af', '#da7eac', '#fcb08c'], Sunset: ['#34357a', '#6a4796', '#a6539f', '#dd6a9c', '#fba47e'], Night: ['#140f32', '#23174d', '#3a2268', '#5c327e', '#8e4c8a'] };

const palm = (x, y, s, f = 1) => `<g transform="translate(${x} ${y}) scale(${s * f} ${s})" fill="#2a1547"><path d="M-5 0Q-1-55 15-104L21-102Q8-52 6 0Z"/><path d="M18-104Q-8-134-38-108Q-10-117 18-100ZM18-104Q-16-112-32-78Q-8-101 18-99ZM18-104Q14-138 48-146Q28-126 21-101ZM18-104Q48-128 72-98Q44-112 19-99ZM18-104Q48-108 54-70Q38-96 18-99Z"/><circle cx="15" cy="-98" r="4"/><circle cx="22" cy="-97" r="4"/></g>`;

export function beach(hour = new Date().getHours(), h = 150) {
  const sky = hour < 5 || hour >= 20 ? 'Night' : hour < 9 ? 'Sunrise' : hour < 16 ? 'Day' : 'Sunset';
  const n = sky === 'Night';
  const y = n ? 40 : sky === 'Day' ? 46 : 80;
  const stars = [[25, 22], [70, 48], [118, 18], [152, 62], [205, 26], [330, 20], [352, 66], [260, 50]].map((a) => `<circle cx="${a[0]}" cy="${a[1]}" r="1.5" fill="#f8effe"/>`).join('');
  return `<svg viewBox="0 0 372 ${h}" role="img" aria-label="Palm beach at ${sky.toLowerCase()}"><defs><linearGradient id="k" x2="0" y2="1">${SKIES[sky].map((c, i) => `<stop offset="${(i / 4) * 0.68}" stop-color="${c}"/>`).join('')}</linearGradient></defs><path fill="url(#k)" d="M0 0h372v${h}H0z"/>${n ? stars : ''}<circle cx="190" cy="${y}" r="${n ? 16 : 28}" fill="${n ? '#f3eafc' : '#ffdca8'}"/><path d="M0 100H372V${h}H0Z" fill="${n ? '#5a2f72' : '#8e4c8a'}"/><path d="M160 108h60M148 116h84M166 124h50" stroke="#ffdca8" stroke-width="3" stroke-linecap="round" opacity=".7"/>${palm(28, 140, 0.85)}${palm(348, 142, 0.72, -1)}<path d="M0 132Q110 116 210 132T372 128V${h}H0Z" fill="#21122f"/></svg>`;
}
