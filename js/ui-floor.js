// The casino floor, seen from above, drawn with the pixel art: one table per game, the Bank
// window, the standings board, the bar and the jail. Everyone is a
// sprite: at their table, on the rail when they watch, napping in jail, or on the walkway.
// The floor is a fixed 1000×760 stage scaled to fit its box.
import { $, el, fmt, onFit } from './ui.js';
import { avatar, intern, cat } from './sprites.js';

const W = 1000;
const H = 760;
const ART = { table: [294, 136], dice: [319, 127] };
// The tables stand side by side in one row, all drawn the same width, their signs in a row above.
const ROW_Y = 400; // the tables' centres
const SIGN_Y = 290; // the bottom edge of every sign
const SEAT_SZ = 54;
function spotFor(k, n) {
	const gap = W / n;
	const w = Math.min(180, gap - SEAT_SZ - 22);
	return { x: gap * (k + 0.5), y: ROW_Y, w, gap };
}

const mmss = (ms) => {
	if (ms > 864e5) return 'never';
	const s = Math.max(0, Math.ceil(ms / 1000));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function at(e, x, y, z) {
	e.style.left = x + 'px';
	e.style.top = y + 'px';
	if (z != null) e.style.zIndex = Math.round(z);
	return e;
}

function img(src, w, h, cls = '') {
	const i = el('img', 'px ' + cls);
	i.src = src;
	i.alt = '';
	i.width = w;
	i.height = h;
	i.draggable = false;
	return i;
}

// A person standing with their feet at (x, y). Sprites are 68 px frames with the feet 57 px down.
function figure(v, i, x, y, anim, opts = {}) {
	const p = v.players[i];
	const sz = opts.sz ?? 68;
	const f = el('div', 'fig' + (i === v.you ? ' me' : '') + (opts.click ? ' click' : '') + (p.connected ? '' : ' away'));
	f.style.setProperty('--sz', sz + 'px');
	f.title = p.name + (i === v.you ? ' (you)' : '');
	if (opts.click) {
		Object.assign(f, { tabIndex: 0 });
		f.setAttribute('role', 'button');
		f.dataset.player = i;
		f.setAttribute('aria-label', `Challenge ${p.name}`);
	}
	f.append(el('i', 'shadow'), avatar(p, anim, 'floor' + i));
	if (opts.label !== false) f.append(el('span', 'tag', i === v.you ? 'You' : p.name.replace(/^Bot /, '')));
	if (p.bounty) f.append(el('span', 'bounty', `🎯 ${fmt(p.bounty)}`));
	return at(f, x - sz / 2, y - (sz * 57) / 68, opts.z ?? y);
}

function tableEl(t, spot, v) {
	const { x, y, w } = spot;
	const [aw, ah] = t.game === 'dice' ? ART.dice : ART.table;
	const s = w / aw;
	const h = ah * s;
	const sitting = t.seated.includes(v.you);
	const full = t.seated.length >= t.max;
	const title = t.title;
	const line2 = `${t.stakes} · ${t.seated.length}/${t.max}`;
	const out = [];

	const box = el('div', 'tbl' + (t.hot ? ' hot' : '') + (t.allIn ? ' all-in' : ''));
	box.dataset.table = t.id;
	if (!full) {
		box.classList.add('click');
		box.tabIndex = 0;
		box.setAttribute('role', 'button');
	}
	box.setAttribute('aria-label', `${sitting ? 'Back to' : full ? 'Full:' : 'Sit down at'} ${t.title}, ${line2}${t.pot ? ', pot ' + fmt(t.pot) : ''}`);
	box.style.width = w + 'px';
	box.style.height = h + 'px';
	box.append(img(t.game === 'dice' ? 'img/dice-table.png' : 'img/table-top.png', w, h));
	// The pot as a little stack of pixel chips in the middle; the bigger the pot, the taller.
	if (t.pot) {
		const stack = el('div', 'mini-pot');
		const n = Math.min(8, 1 + Math.floor(t.pot / 150));
		for (let k = 0; k < n; k++) stack.append(el('i', 'chip c-' + (k % 2 ? 'r' : 'w')));
		box.append(stack);
	}
	out.push(at(box, x - w / 2, y - h / 2, y));

	const sign = el('div', 'sign' + (t.allIn ? ' flash' : '') + (t.level ? ' raised' : ''));
	sign.style.width = spot.gap - 22 + 'px';
	sign.append(el('b', '', title + (t.allIn ? ' · ALL IN' : '')), el('small', '', line2));
	// Always three lines, so every sign in the row is the same size: the pot and the stakes step.
	const third = el('small', 'third');
	if (t.pot) third.append(el('span', 'pot', `pot ${fmt(t.pot)}`));
	if (t.pot && t.level) third.append(' · ');
	if (t.level) third.append(el('span', 'step', `stakes step ${t.level + 1}/${t.levels}`));
	if (!t.pot && !t.level) third.append(t.seated.length >= t.max ? 'full' : t.live ? 'playing' : 'open');
	sign.append(third);
	out.push(at(sign, x, SIGN_Y, 400));

	// Seats around the rail; the ones behind the table are drawn first, so the table hides their legs.
	// Every table gets the same oval, whatever its art, so the row lines up.
	const rx = w / 2 + 10;
	const ry = 58;
	const sz = SEAT_SZ;
	for (let k = 0; k < t.max; k++) {
		const a = Math.PI / 2 + (k * 2 * Math.PI) / t.max;
		const sx = x + Math.cos(a) * rx;
		const sy = y + Math.sin(a) * ry;
		const i = t.seated[k];
		if (i != null && v.players[i]) {
			const p = v.players[i];
			const anim = !p.connected ? 'nap' : t.toAct === i ? 'type' : p.stack === 0 ? 'help' : 'still';
			out.push(figure(v, i, sx, sy, anim, { sz, label: false, z: sy < y ? y - 1 : sy + 1 }));
		} else {
			out.push(at(img('img/props/t-stool.png', 16, 16, 'stool'), sx - 8, sy - 12, sy < y ? y - 2 : sy));
		}
	}
	// Watchers stand on the rail below the table.
	const rail = t.watchers.filter((i) => v.players[i]);
	rail.forEach((i, k) => out.push(figure(v, i, x - ((rail.length - 1) * 34) / 2 + k * 34, y + ry + 48, 'still', { sz: 48, label: false, z: 500 })));
	return out;
}

// A wanted poster: their face, their name, the bounty on their head.
function poster(v, i) {
	const p = v.players[i];
	const box = el('div', 'wanted-poster');
	box.title = `${p.name}: the most wanted player on the floor`;
	box.append(el('b', '', 'WANTED'), avatar(p, 'still', 'wanted' + i), el('span', 'nm', p.name.replace(/^Bot /, '')));
	box.append(el('small', '', p.bounty ? `🎯 ${fmt(p.bounty)}` : `${p.xp} XP`));
	return box;
}

// handlers: { sit(id), bank(), bar(), pick(seat) }
export function renderFloor(v, handlers) {
	const box = $('floor');
	const focus = document.activeElement && box.contains(document.activeElement) ? keyOf(document.activeElement) : '';
	let stage = box.querySelector('.stage');
	if (!stage) {
		stage = el('div', 'stage');
		box.append(stage);
		new ResizeObserver(() => requestAnimationFrame(() => fit(box, stage))).observe(box);
		onFit(() => fit(box, stage));
	}
	stage.setAttribute('aria-label', 'The casino floor, seen from above');
	stage.setAttribute('role', 'group');
	const kids = [el('div', 'carpet'), el('div', 'wall')];

	// Along the wall: the Bank window (staffed by the owl), the neon sign, the standings, the bar.
	const b = v.bank;
	// The Bank calls you when you're broke, or when someone asks the table or made you an offer.
	const broke = b && b.me && (b.me.broke || b.requests.some((r) => r.seat !== v.you) || b.offers.some((o) => o.to === v.you));
	const bank = el('div', 'place click' + (broke ? ' calling' : ''));
	Object.assign(bank, { tabIndex: 0 });
	bank.setAttribute('role', 'button');
	bank.dataset.place = 'bank';
	bank.setAttribute('aria-label', 'The Bank window: the vault, loans and crime');
	const owl = intern('owl');
	owl.classList.add('clerk');
	bank.append(img('img/bank-window.png', 114, 111), owl, el('span', 'plaque', 'The Bank'));
	kids.push(at(bank, 22, 12, 120));

	kids.push(at(img('img/neon-sign.png', 320, 102, 'neon'), 340, 14, 120));

	const board = el('div', 'standing-board');
	board.append(el('small', '', v.ended ? 'Final standings' : v.lastCall ? 'Standings · last call!' : 'Standings'));
	const top = v.standings.slice(0, 3);
	if (!top.length) board.append(el('b', '', 'Nobody yet'));
	top.forEach((p, k) => board.append(el('b', '', `${k + 1} ${p.name.replace(/^Bot /, '')} ${fmt(p.score)}`)));
	if (v.chest) board.append(el('small', 'chest', `Community chest: ${fmt(v.chest)}`));
	board.append(el('small', '', `${v.players.filter(Boolean).length} in the room · ${v.tables.reduce((n, t) => n + t.seated.length, 0)} seated`));
	kids.push(at(board, 166, 18, 120));

	const bar = el('div', 'place click');
	Object.assign(bar, { tabIndex: 0 });
	bar.setAttribute('role', 'button');
	bar.dataset.place = 'bar';
	bar.setAttribute('aria-label', 'The bar');
	bar.append(img('img/bar.png', 132, 125), el('span', 'plaque', 'The Bar'));
	kids.push(at(bar, 740, 4, 120));
	// The most wanted player's poster, between the neon sign and the bar.
	if (v.wanted >= 0 && v.players[v.wanted]) kids.push(at(poster(v, v.wanted), 668, 16, 125));
	kids.push(at(img('img/props/palm.png', 72, 72), 890, 64, 130));
	kids.push(at(cat('sit', 'floor-cat'), 880, 132, 140));
	kids.push(at(img('img/props/monstera.png', 64, 64), 920, 600, 650));

	// Tables, side by side
	v.tables.forEach((t, k) => kids.push(...tableEl(t, spotFor(k, v.tables.length), v)));

	// The jail: back wall, the prisoners napping, then the bars over them.
	const jailed = v.players.map((p, i) => (p && p.jailMs ? i : -1)).filter((i) => i >= 0);
	const jail = el('div', 'jail');
	jail.append(img('img/jail-back.png', 134, 122));
	jailed.slice(0, 3).forEach((i, k) => {
		const f = figure(v, i, 40 + k * 28, 106, 'nap', { sz: 52, label: false, z: 1 });
		jail.append(f);
	});
	jail.append(img('img/jail-bars.png', 134, 122, 'bars'));
	const times = el('div', 'jail-times');
	times.append(el('b', '', 'Jail'));
	for (const i of jailed) {
		const line = el('span', '', v.players[i].jailMs > 864e5 ? `${v.players[i].name}, for good` : `${v.players[i].name} out in ${mmss(v.players[i].jailMs)}`);
		line.dataset.until = Date.now() + v.players[i].jailMs;
		line.dataset.name = v.players[i].name;
		times.append(line);
	}
	jail.append(times);
	kids.push(at(jail, 30, 530, 500));

	// The walkway: everyone who isn't at a table, watching or in jail. Broke players wave for a loan.
	const standing = v.players.map((p, i) => (p && !p.at && !p.watching && !p.jailMs && !p.dead ? i : -1)).filter((i) => i >= 0);
	// The dead lie in a chalk outline by the walkway.
	v.players.forEach((p, i) => {
		if (!p || !p.dead) return;
		const body = figure(v, i, 120, 742, 'nap', { label: true, z: 740 });
		body.classList.add('dead');
		kids.push(body);
	});
	kids.push(at(el('div', 'walkway'), 0, 690, 600));
	standing.forEach((i, k) => {
		const p = v.players[i];
		const row = k >= 14 ? 1 : 0;
		const x = 220 + (k % 14) * 54 + row * 27;
		const y = row ? 714 : 742;
		const anim = !p.connected ? 'nap' : p.stack === 0 ? 'help' : 'still';
		kids.push(figure(v, i, x, y, anim, { click: i !== v.you && p.connected, z: 700 + y }));
	});

	stage.replaceChildren(...kids);
	fit(box, stage);
	stage.querySelectorAll('[data-table].click').forEach((g) => bind(g, () => handlers.sit(g.dataset.table)));
	stage.querySelectorAll('[data-place]').forEach((g) => bind(g, () => handlers[g.dataset.place]()));
	stage.querySelectorAll('[data-player]').forEach((g) => bind(g, () => handlers.pick(Number(g.dataset.player))));
	if (focus) {
		const again = stage.querySelector(focus);
		if (again) again.focus();
	}
}

const FLOOR_PAD = 12; // .game.on-floor's padding-bottom in css/table.css
// Fill the box's width, but never taller than the window, so the whole floor is in view.
function fit(box, stage) {
	const cw = box.clientWidth;
	if (!cw) return;
	const z = box.currentCSSZoom || 1;
	// What's left of the window below the floor's top, less the page's padding under the floor.
	const room = (innerHeight - (box.getBoundingClientRect().top + scrollY) - 8) / z - FLOOR_PAD;
	// The side panel reaches over the right edge of the floor: keep the stage out from under it.
	const side = document.getElementById('side');
	const over = side && !side.hidden && side.offsetParent ? Math.max(0, (box.getBoundingClientRect().right - side.getBoundingClientRect().left) / z) : 0;
	const free = Math.max(cw / 2, cw - over);
	const k = Math.min(free / W, Math.max(room, 260) / H);
	stage.style.transform = `scale(${k})`;
	stage.style.left = Math.max(0, (free - W * k) / 2) + 'px';
	box.style.height = H * k + 'px';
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
	for (const t of document.querySelectorAll('.jail-times [data-until]')) {
		const left = Number(t.dataset.until) - Date.now();
		t.textContent = left > 864e5 ? `${t.dataset.name}, for good` : `${t.dataset.name} out in ${mmss(left)}`;
	}
}, 1000);
