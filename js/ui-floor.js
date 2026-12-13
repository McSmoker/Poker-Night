// The casino floor, seen from above: one table per game (and any heads-up tables), the Bank
// window, the standings board, the bar and the jail. Players are tokens: at their table, on the
// rail when they watch, in the jail cell, or standing on the walkway.
import { $, fmt } from './ui.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Where each table stands on the floor; heads-up tables take the small spots in order.
const SPOTS = {
	poker: { x: 250, y: 290, rx: 150, ry: 82 },
	stud: { x: 640, y: 290, rx: 135, ry: 74 },
	dice: { x: 860, y: 480, rx: 95, ry: 58, box: true },
};
const DUEL_SPOTS = [
	{ x: 420, y: 470, rx: 62, ry: 38 },
	{ x: 610, y: 470, rx: 62, ry: 38 },
	{ x: 515, y: 380, rx: 56, ry: 34 },
];
const W = 1000;
const H = 640;

const initials = (name) => name.replace(/^Bot /, '').slice(0, 2);
function token(p, i, x, y, you, opts = {}) {
	const r = opts.r ?? 17;
	const fill = i === you ? '#e8b64c' : p.bot ? '#b9c4d0' : '#f3ece0';
	const cls = ['tok', opts.click ? 'click' : '', opts.rail ? 'rail' : '', p.connected ? '' : 'away'].filter(Boolean).join(' ');
	const attrs = opts.click ? ` tabindex="0" role="button" data-player="${i}" aria-label="Challenge ${esc(p.name)}"` : '';
	return `<g class="${cls}"${attrs}><title>${esc(p.name)}${i === you ? ' (you)' : ''}</title><circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="#16130f" stroke-width="3"${opts.rail ? ' stroke-dasharray="4 3"' : ''}/>
		<text x="${x}" y="${y + 4.5}" text-anchor="middle" font-size="${r * 0.76}" font-weight="700" fill="#16130f">${esc(initials(p.name))}</text></g>`;
}

function tableSvg(t, spot, v) {
	const { x, y, rx, ry } = spot;
	const seatsN = t.max;
	let seats = '';
	for (let k = 0; k < seatsN; k++) {
		const a = Math.PI / 2 + (k * 2 * Math.PI) / seatsN;
		const sx = x + Math.cos(a) * (rx + 22);
		const sy = y + Math.sin(a) * (ry + 20);
		const i = t.seated[k];
		seats += i != null && v.players[i]
			? token(v.players[i], i, sx, sy, v.you, { r: t.duel ? 14 : 17 })
			: `<circle cx="${sx}" cy="${sy}" r="${t.duel ? 10 : 13}" fill="none" stroke="#f3ece055" stroke-width="2" stroke-dasharray="4 4"/>`;
	}
	// Watchers stand along the rail below the table.
	const rail = t.watchers
		.filter((i) => v.players[i])
		.map((i, k) => token(v.players[i], i, x - ((t.watchers.length - 1) * 24) / 2 + k * 24, y + ry + 50, v.you, { r: 10, rail: true }))
		.join('');
	const felt = spot.box
		? `<rect x="${x - rx}" y="${y - ry}" width="${rx * 2}" height="${ry * 2}" rx="40" fill="#4a2f1c"/><rect x="${x - rx + 10}" y="${y - ry + 10}" width="${rx * 2 - 20}" height="${ry * 2 - 20}" rx="32" fill="url(#felt)"/>`
		: `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#4a2f1c"/><ellipse cx="${x}" cy="${y}" rx="${rx - 10}" ry="${ry - 10}" fill="url(#felt)"/>`;
	const dice = t.game === 'dice'
		? `<g transform="rotate(-12 ${x} ${y})"><rect x="${x - 20}" y="${y - 14}" width="20" height="20" rx="4" fill="#fbf8f1"/><circle cx="${x - 10}" cy="${y - 4}" r="2.6" fill="#c22"/></g>
		   <g transform="rotate(9 ${x} ${y})"><rect x="${x + 4}" y="${y - 6}" width="20" height="20" rx="4" fill="#fbf8f1"/><circle cx="${x + 9}" cy="${y - 1}" r="2.4" fill="#111"/><circle cx="${x + 19}" cy="${y + 9}" r="2.4" fill="#111"/></g>`
		: '';
	// The pot as a little stack of chips in the middle; the bigger the pot, the taller.
	const chips = t.pot
		? Array.from({ length: Math.min(8, 1 + Math.floor(t.pot / 150)) }, (_, k) => `<ellipse cx="${x}" cy="${y + (t.game === 'dice' ? 30 : 8) - k * 4}" rx="11" ry="5" fill="${k % 2 ? '#c8333a' : '#fbf8f1'}" stroke="#16130f" stroke-width="1"/>`).join('')
		: '';
	const signY = y - ry - (t.duel ? 44 : 58);
	const signW = t.duel ? 150 : 200;
	const line2 = `${t.stakes} · ${t.seated.length}/${t.max}${t.pot ? ' · pot ' + fmt(t.pot) : ''}`;
	const title = t.duel ? `Heads-up · ${t.title.replace("Texas ", '')}` : t.title;
	const sign = `<g class="sign${t.allIn ? ' flash' : ''}" transform="translate(${x},${signY})"><rect x="${-signW / 2}" y="-17" width="${signW}" height="40" rx="8" fill="#0c0a08" stroke="#e8b64c" stroke-width="1.5"/>
		<text y="0" text-anchor="middle" font-family="Limelight,Georgia,serif" font-size="${t.duel ? 13 : 15}" fill="#e8b64c">${esc(title)}${t.allIn ? ' · ALL IN' : ''}</text>
		<text y="16" text-anchor="middle" font-size="11.5" fill="#d8ccb8">${esc(line2)}</text></g>`;
	const sitting = t.seated.includes(v.you);
	const full = t.seated.length >= t.max;
	const label = t.duel ? `${title}, ${line2}` : `${sitting ? 'Back to' : full ? 'Full:' : 'Sit down at'} ${t.title}, ${line2}`;
	const click = !t.duel && !full ? ' tabindex="0" role="button"' : '';
	const here = sitting || v.watching === t.id;
	return `<g class="tbl${t.hot ? ' hot' : ''}${here ? ' here' : ''}${click ? ' click' : ''}"${click} aria-label="${esc(label)}" data-table="${esc(t.id)}">
		<ellipse class="glow" cx="${x}" cy="${y}" rx="${rx + 46}" ry="${ry + 42}" fill="#e8b64c22" stroke="#e8b64c" stroke-width="2"/>
		<ellipse cx="${x + 6}" cy="${y + 14}" rx="${rx + 4}" ry="${ry + 4}" fill="#0008"/>${felt}${dice}${chips}${seats}${sign}</g>${rail}`;
}

const mmss = (ms) => {
	const s = Math.max(0, Math.ceil(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// handlers: { sit(id), bank(), bar(), pick(seat) }
export function renderFloor(v, handlers) {
	const spots = new Map();
	let d = 0;
	for (const t of v.tables) spots.set(t.id, SPOTS[t.id] || DUEL_SPOTS[d++ % DUEL_SPOTS.length]);
	const jailed = v.players.map((p, i) => (p && p.jailMs ? i : -1)).filter((i) => i >= 0);
	const standing = v.players.map((p, i) => (p && !p.at && !p.watching && !p.jailMs ? i : -1)).filter((i) => i >= 0);
	const top = v.standings.slice(0, 3).map((p, k) => `${k + 1} ${p.name} ${p.net > 0 ? '+' : p.net < 0 ? '−' : ''}${fmt(Math.abs(p.net))}`).join(' · ');
	const broke = v.bank && v.bank.me && v.bank.me.broke;
	const jail = jailed
		.map((i, k) => {
			const col = k % 3;
			const row = Math.floor(k / 3);
			return token(v.players[i], i, 75 + col * 40, 490 + row * 40, v.you, { r: 14 });
		})
		.join('');
	const jailNames = jailed.map((i) => `<tspan x="115" dy="16" data-until="${Date.now() + v.players[i].jailMs}" data-name="${esc(v.players[i].name)}">${esc(v.players[i].name)} out in ${mmss(v.players[i].jailMs)}</tspan>`).join('');
	const walk = standing
		.map((i, k) => {
			const x = 250 + k * 46 - (k > 10 ? 11 * 46 : 0);
			const y = k > 10 ? 552 : 596;
			return token(v.players[i], i, x, y, v.you, { click: i !== v.you }) + (i === v.you ? `<text x="${x}" y="${y + 33}" text-anchor="middle" font-size="12" font-weight="700" fill="#e8b64c">You</text>` : '');
		})
		.join('');
	const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="The casino floor, seen from above">
		<defs>
			<pattern id="carpet" width="44" height="44" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="44" height="44" fill="#3b1418"/><rect x="18" y="18" width="8" height="8" fill="#5a2026"/><path d="M0 0H44M0 0V44" stroke="#4a1a1f" stroke-width="3"/></pattern>
			<radialGradient id="felt" cx="50%" cy="45%"><stop offset="0" stop-color="#2a8a60"/><stop offset="1" stop-color="#145238"/></radialGradient>
			<radialGradient id="light" cx="50%" cy="50%"><stop offset="0" stop-color="#ffd98a" stop-opacity=".22"/><stop offset="1" stop-color="#ffd98a" stop-opacity="0"/></radialGradient>
		</defs>
		<rect width="${W}" height="${H}" fill="url(#carpet)"/>
		<rect width="${W}" height="104" fill="#1d1510"/><rect y="104" width="${W}" height="5" fill="#e8b64c55"/>
		${v.tables.map((t) => { const s = spots.get(t.id); return `<ellipse cx="${s.x}" cy="${s.y}" rx="${s.rx + 120}" ry="${s.ry + 100}" fill="url(#light)"/>`; }).join('')}
		<g class="place click${broke ? ' calling' : ''}" tabindex="0" role="button" data-place="bank" aria-label="The Bank window: borrow, gamble or try crime">
			<rect x="26" y="8" width="170" height="92" rx="6" fill="#2c3b30"/><rect x="38" y="20" width="146" height="46" fill="#0d1612"/>
			${[0, 1, 2, 3, 4, 5].map((k) => `<rect x="${44 + k * 24}" y="20" width="3" height="46" fill="#e8b64c"/>`).join('')}
			<rect x="26" y="72" width="170" height="28" fill="#3a4c3f"/><text x="111" y="92" text-anchor="middle" font-family="Limelight,Georgia,serif" font-size="16" fill="#e8b64c">The Bank</text></g>
		<g transform="translate(320,10)"><rect width="360" height="86" rx="6" fill="#0c0a08" stroke="#e8b64c66"/>
			<text x="16" y="24" font-size="12" fill="#b9ad9a">${v.ended ? 'Final standings' : v.lastCall ? 'Standings · last call!' : 'Standings'}</text>
			<text x="16" y="52" font-size="15" font-weight="700" fill="#f3ece0">${esc(top || 'Nobody yet')}</text>
			<text x="16" y="74" font-size="12" fill="#b9ad9a">${v.players.filter(Boolean).length} in the room · ${v.tables.reduce((n, t) => n + t.seated.length, 0)} seated</text></g>
		<g class="place click" tabindex="0" role="button" data-place="bar" aria-label="The bar">
			<rect x="770" y="8" width="210" height="92" rx="6" fill="#3a2416"/><rect x="770" y="72" width="210" height="28" fill="#55331d"/>
			${[0, 1, 2, 3, 4].map((k) => `<rect x="${788 + k * 38}" y="26" width="12" height="36" rx="3" fill="${['#5fd39a', '#d9434a', '#e8b64c', '#5b8ae6', '#5fd39a'][k]}" opacity=".85"/>`).join('')}
			<text x="875" y="92" text-anchor="middle" font-family="Limelight,Georgia,serif" font-size="16" fill="#e8b64c">The Bar</text></g>
		<g><rect x="40" y="456" width="150" height="128" rx="4" fill="#1a1a1c"/>${jail}
			${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `<rect x="${48 + k * 19}" y="456" width="4" height="128" fill="#8a8f98"/>`).join('')}
			<rect x="40" y="456" width="150" height="8" fill="#8a8f98"/>
			<text x="115" y="452" text-anchor="middle" font-size="13" font-weight="700" fill="#f3ece0">Jail</text>
			<text class="jail-times" x="115" y="586" text-anchor="middle" font-size="12" fill="#f3ece0">${jailNames}</text></g>
		${v.tables.map((t) => tableSvg(t, spots.get(t.id), v)).join('')}
		${walk}
	</svg>`;
	const box = $('floor');
	const focus = document.activeElement && box.contains(document.activeElement) ? keyOf(document.activeElement) : '';
	box.innerHTML = svg;
	box.querySelectorAll('[data-table].click').forEach((g) => bind(g, () => handlers.sit(g.dataset.table)));
	box.querySelectorAll('[data-place]').forEach((g) => bind(g, () => handlers[g.dataset.place]()));
	box.querySelectorAll('[data-player]').forEach((g) => bind(g, () => handlers.pick(Number(g.dataset.player))));
	if (focus) {
		const again = box.querySelector(focus);
		if (again) again.focus();
	}
}

const keyOf = (e) => (e.dataset.table ? `[data-table="${e.dataset.table}"]` : e.dataset.place ? `[data-place="${e.dataset.place}"]` : e.dataset.player ? `[data-player="${e.dataset.player}"]` : '');

function bind(g, fn) {
	g.addEventListener('click', fn);
	g.addEventListener('keydown', (e) => {
		if (e.key === 'Enter' || e.key === ' ') {
			e.preventDefault();
			fn();
		}
	});
}

// Jail countdowns tick on their own between redraws.
setInterval(() => {
	for (const t of document.querySelectorAll('.jail-times tspan[data-until]')) t.textContent = `${t.dataset.name} out in ${mmss(Number(t.dataset.until) - Date.now())}`;
}, 1000);
