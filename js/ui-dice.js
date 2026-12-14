// Street Dice table and action bar, written so a first-timer can follow along.
import { $, el, fmt, setChips, forgetChips, flyChips, centerIn } from './ui.js';
import { avatar } from './sprites.js';

let actionsKey = '';
let lastRoll = '';
let lastPot = { roundNo: null, paid: null };

function die(n, tumble) {
	const d = el('div', 'die' + (tumble ? ' tumble' : ''));
	d.style.setProperty('--n', n - 1); // pixel dice from img/chips-dice.png
	return d;
}

const name = (v, i) => (i === v.you ? 'You' : v.seats[i] ? v.seats[i].name : v.players[i] ? v.players[i].name : 'Someone');

// ctx: { isHost, act(move, amount), removeSeat(i) }
export function renderDice(v, ctx) {
	const r = v.round;
	const live = r && r.phase !== 'done';
	const sh = r && live ? r.shooter : v.shooter;
	const shName = sh >= 0 ? name({ ...v, you: -1 }, sh) : '';
	const youShoot = sh === v.you;
	$('info').textContent = `Street Dice · Minimum bet ${fmt(v.minBet)}${v.roundNo ? ` · Round ${v.roundNo}` : ''}`;

	// Who has the dice, and what's going on, in plain words.
	const who = $('d-who');
	const now = $('d-now');
	const outcomes = $('d-outcomes');
	outcomes.replaceChildren();
	const outcome = (cls, k, text) => {
		const o = el('div', 'outcome ' + cls);
		o.append(el('span', 'k', k), el('span', '', text));
		outcomes.append(o);
	};
	const against = youShoot ? 'everyone who bet against you' : `everyone who bet against ${shName}`;
	const winner = youShoot ? 'You win' : `${shName} wins`;
	who.textContent = sh < 0 ? '' : youShoot ? 'You have the dice' : `${shName} has the dice${v.streak > 1 ? ` · ${v.streak} wins in a row` : ''}`;
	if (!r || r.phase === 'done') {
		now.textContent = resultText(v, r) || (v.seats.filter(Boolean).length < 2 ? 'Waiting for players to sit down…' : 'Waiting for the dealer.');
	} else if (r.phase === 'mull') {
		now.textContent = youShoot ? `Craps, ${r.rolls[r.rolls.length - 1]}. Play your Mulligan and roll again?` : `Craps… but ${shName} has a Mulligan`;
	} else if (r.phase === 'stake') {
		now.textContent = youShoot ? 'Bet on yourself to start the round' : `${shName} is choosing a bet`;
	} else if (r.phase === 'fade') {
		const left = r.line - r.covered;
		now.textContent = youShoot ? `You bet ${fmt(r.line)}. Waiting for others to bet against you` : `${shName} bets ${fmt(r.line)} on themselves. ${fmt(left)} is still open to bet against`;
	} else if (r.point === null) {
		now.textContent = youShoot ? 'Your come-out roll' : `${shName}'s come-out roll`;
		outcome('w', '7 or 11', `${winner} and ${youShoot ? "collect" : "collects"} the bets`);
		outcome('l', '2, 3 or 12', `Craps: ${against} wins`);
		outcome('', 'Anything else', 'That number becomes the point');
	} else {
		now.textContent = youShoot ? `You need another ${r.point} before a 7` : `${shName} needs another ${r.point} before a 7`;
		outcome('w', `Rolls a ${r.point}`, `${winner} and ${youShoot ? "collect" : "collects"} the bets`);
		outcome('l', 'Rolls a 7', `${youShoot ? 'You lose' : `${shName} loses`}, ${against} wins, and the dice move on`);
		outcome('', 'Anything else', 'Nothing happens. Roll again');
	}

	const dice = $('d-dice');
	const rollKey = r && r.dice ? `${v.roundNo}:${r.rolls.length}` : '';
	dice.replaceChildren();
	if (r && r.dice) {
		const fresh = rollKey !== lastRoll;
		dice.append(die(r.dice[0], fresh), die(r.dice[1], fresh));
		if (r.rolls.length > 1) dice.append(el('span', 'rolls', 'Rolls: ' + r.rolls.join(' · ')));
	}
	lastRoll = rollKey;

	renderPot(v);
	renderSevenOut(v);

	// The shooter stands at the end of the table: picking a bet, throwing, then cheering or sagging.
	const settled = r && r.phase === 'done' && r.result && !r.result.void;
	const moveOf = (i) => {
		const p = v.players[i];
		if (p && !p.connected) return 'nap';
		if (i === sh) {
			if (settled) return r.result.win ? 'cheer' : 'lose';
			if (live && r.phase === 'stake') return 'type';
			if (live && r.phase === 'roll' && r.rolls.length) return 'roll';
			return 'still';
		}
		const bet = r && r.fades.find((f) => f.seat === i);
		if (settled && bet) return r.result.win ? 'lose' : 'cheer';
		if (live && r.phase === 'fade' && r.waiting.includes(i)) return 'type';
		return 'still';
	};
	const keyOf = (i) => `d${i}:${v.roundNo}:${r ? r.rolls.length : 0}`;
	const shooter = $('d-shooter');
	shooter.replaceChildren();
	if (sh >= 0 && v.seats[sh]) shooter.append(avatar(v.players[sh] || { name: v.seats[sh].name }, moveOf(sh), keyOf(sh)));

	// The bets, one line each.
	const bets = $('d-bets');
	bets.replaceChildren();
	const line = (left, right, cls = '') => {
		const li = el('li', cls);
		li.append(el('span', '', left), el('span', 'num', right));
		bets.append(li);
	};
	if (r && r.line) {
		line(`${name(v, r.shooter)} bet on ${r.shooter === v.you ? 'yourself' : 'themselves'}`, fmt(r.line));
		for (const f of r.fades) line(`${name(v, f.seat)} bet against ${r.shooter === v.you ? 'you' : name(v, r.shooter)}`, fmt(f.amount), f.seat === v.you ? 'mine' : '');
		if (r.phase === 'fade' && r.line > r.covered) line('Not covered yet', fmt(r.line - r.covered), 'muted');
		for (const j of r.passed) line(`${name(v, j)} passed`, '', 'muted');
		if (r.phase === 'fade') for (const j of r.waiting) line(`${name(v, j)} is deciding…`, '', 'muted');
	} else bets.append(el('li', 'muted', 'No bets yet.'));
	const mine = r && r.fades.find((f) => f.seat === v.you);
	if (mine && live && r.phase === 'roll') {
		const you = el('li', 'you');
		you.textContent = r.point === null
			? `You bet ${fmt(mine.amount)} against ${shName}. You win ${fmt(mine.amount)} on 2, 3 or 12 and lose it on 7 or 11.`
			: `You bet ${fmt(mine.amount)} against ${shName}. If a 7 comes first, you win ${fmt(mine.amount)}. If ${shName} rolls the ${r.point}, you lose ${fmt(mine.amount)}.`;
		bets.append(you);
	}

	// Seats
	const seats = $('d-seats');
	seats.replaceChildren();
	v.seats.forEach((s, i) => {
		if (!s) return;
		const li = el('li', 'dseat');
		if (i !== sh) li.append(avatar(v.players[i] || { name: s.name }, moveOf(i), keyOf(i)));
		li.classList.toggle('shooter', i === sh);
		li.classList.toggle('me', i === v.you);
		li.classList.toggle('away', !s.connected);
		const loaned = v.players[i] ? v.players[i].loaned : 0;
		const dirty = v.players[i] ? v.players[i].dirty : 0;
		const money = el('span', 'stack', `💵 ${fmt(s.stack - loaned - dirty)}`);
		if (loaned) money.append(el('span', 'loan', ` 💸 ${fmt(loaned)}`));
		if (dirty) {
			const d = el('span', 'dirty-tag');
			d.append(' ', el('i', 'chip c-g grimy'), fmt(dirty));
			money.append(d);
		}
		if (v.players[i] && v.players[i].owes) money.append(el('span', 'owes', ` 🧾 ${fmt(v.players[i].owes)}`));
		if (v.players[i] && v.players[i].bounty) money.append(el('span', 'bounty-pill', ` 🎯 ${fmt(v.players[i].bounty)}`));
		li.append(el('b', '', s.name + (i === v.you ? ' (you)' : '')), money);
		let tag = '';
		if (!s.connected) tag = 'Away';
		else if (v.table && v.table.leavingAll.includes(i)) tag = 'Leaving after this round';
		else if (i === sh) tag = 'Shooter';
		if (tag) li.append(el('small', '', tag));
		if (ctx.isHost && !s.connected && !(live && (i === r.shooter || r.fades.some((f) => f.seat === i)))) {
			const rm = el('button', 'small remove', 'Remove');
			rm.addEventListener('click', () => ctx.removeSeat(i));
			li.append(rm);
		}
		seats.append(li);
	});

	renderActions(v, ctx);
}

// The money on the felt: the shooter's bet on one side, the bets against it on the other.
// When the dice decide, the losing side's chips slide over to the winning side.
function renderPot(v) {
	const r = v.round;
	if (v.roundNo !== lastPot.roundNo && lastPot.roundNo != null) {
		forgetChips('d:for', true);
		forgetChips('d:against', true);
	}
	const settled = r && r.phase === 'done' && r.result && !r.result.void;
	const pot = $('d-pot');
	pot.hidden = !(r && (r.line || settled));
	let mine = 0;
	let theirs = 0;
	if (settled) (r.result.win ? (mine = 2 * r.line) : (theirs = 2 * r.line));
	else if (r && r.phase !== 'done') [mine, theirs] = [r.line, r.covered];
	const forBox = $('d-chips-for');
	const againstBox = $('d-chips-against');
	const felt = pot.closest('.dice-felt');
	if (settled && lastPot.paid !== v.roundNo && lastPot.roundNo === v.roundNo && !pot.hidden) {
		const [from, to] = r.result.win ? [againstBox, forBox] : [forBox, againstBox];
		flyChips(felt, r.line, centerIn(felt, from), centerIn(felt, to), { delay: 350, duration: 600 });
	}
	setChips(forBox, mine, 'd:for');
	setChips(againstBox, theirs, 'd:against');
	// Dirty chips are bet first: the shooter's side looks grimy while they ride.
	forBox.classList.toggle('grimy', !!(r && r.phase !== 'done' && v.players[r.shooter] && v.players[r.shooter].dirtyIn));
	const you = r && r.shooter === v.you;
	$('d-for').textContent = r ? `${you ? 'Your' : `${name(v, r.shooter)}'s`} bet${mine ? ` · ${fmt(mine)}` : ''}` : '';
	$('d-against').textContent = r ? `Against${theirs ? ` · ${fmt(theirs)}` : ''}` : '';
	if (settled) lastPot.paid = v.roundNo;
	lastPot.roundNo = v.roundNo;
}

// A seven-out: a big banner says where the dice go, and the dice slide over to the next shooter.
let shownSevenOut = null;
function renderSevenOut(v) {
	const r = v.round;
	const box = $('d-banner');
	const on = r && r.phase === 'done' && r.result && r.result.sevenOut;
	box.hidden = !on;
	if (!on) return;
	const next = v.shooter;
	const to = next === v.you ? 'you' : next >= 0 ? name({ ...v, you: -1 }, next) : 'the next player';
	box.replaceChildren(el('b', '', 'Seven out!'), el('span', '', `The dice pass to ${to}.`));
	if (shownSevenOut !== v.roundNo) {
		shownSevenOut = v.roundNo;
		box.classList.remove('go');
		void box.offsetWidth; // restart the animation
		box.classList.add('go');
		$('d-dice').classList.remove('pass');
		void $('d-dice').offsetWidth;
		$('d-dice').classList.add('pass');
	}
}

function resultText(v, r) {
	if (!r || !r.result) return '';
	const shName = name({ ...v, you: -1 }, r.shooter);
	if (r.result.void) return 'No bets this round.';
	const you = r.shooter === v.you;
	if (r.result.win) return `${r.result.total}! ${you ? 'You win' : `${shName} wins`} ${fmt(r.line)}.`;
	return `${r.result.total}: ${r.result.sevenOut ? 'seven-out' : 'craps'}. ${you ? 'You lose' : `${shName} loses`} ${fmt(r.line)}.`;
}

// An amount picker: slider, number box and a button that says what it does.
function amountPicker(min, max, label, onGo) {
	const wrap = el('div', 'raise');
	const slider = el('input');
	slider.type = 'range';
	slider.min = min;
	slider.max = max;
	const num = el('input', 'num');
	num.type = 'number';
	num.min = min;
	num.max = max;
	num.inputMode = 'numeric';
	const go = el('button', 'raise-go');
	const set = (val) => {
		let x = Math.round(Number(val) || min);
		x = Math.max(min, Math.min(max, x));
		slider.value = num.value = x;
		go.textContent = label(x);
		go.dataset.x = x;
	};
	slider.addEventListener('input', () => set(slider.value));
	num.addEventListener('change', () => set(num.value));
	go.addEventListener('click', () => onGo(Number(go.dataset.x)));
	return { wrap, slider, num, go, set };
}

function renderActions(v, ctx) {
	const box = $('actions');
	const L = v.legal;
	const r = v.round;
	const key = JSON.stringify(['dice', L, v.watching, v.roundNo, r && r.covered, r && r.point, r && r.rolls.length]);
	if (key === actionsKey && L) return;
	actionsKey = key;
	box.replaceChildren();
	box.classList.toggle('mine', !!L);
	if (!L) {
		if (v.watching) box.append(el('div', 'waiting', 'Watching from the rail.'));
		else if (r && r.phase !== 'done') {
			const sh = name({ ...v, you: -1 }, r.shooter);
			const text = r.phase === 'stake' ? `${sh} is choosing a bet…` : r.phase === 'fade' ? 'Waiting for bets against the shooter…' : r.phase === 'mull' ? `${sh} is deciding on a Mulligan…` : `${sh} is rolling…`;
			box.append(el('div', 'waiting', text));
		}
		return;
	}
	if (L.stake) {
		const { min, max } = L.stake;
		const p = amountPicker(min, max, (x) => `Bet ${fmt(x)} on yourself`, (x) => ctx.act('stake', x));
		const presets = el('div', 'presets');
		for (const [label, x] of [['Min', min], ['100', 100], ['250', 250], ['All in', max]]) {
			if (x < min || x > max) continue;
			const b = el('button', 'small', label);
			b.addEventListener('click', () => p.set(x));
			presets.append(b);
		}
		p.wrap.append(presets, p.slider, p.num, p.go);
		p.set(min);
		box.append(el('div', 'hint', 'You win if you roll 7 or 11 now, or make your point before a 7.'), p.wrap);
	} else if (L.pass) {
		const sh = name({ ...v, you: -1 }, r.shooter);
		const pass = el('button', 'fold', 'Pass');
		pass.addEventListener('click', () => ctx.act('pass'));
		if (L.fade) {
			const { min, max } = L.fade;
			const p = amountPicker(min, max, (x) => `Bet ${fmt(x)} against ${sh}`, (x) => ctx.act('fade', x));
			const presets = el('div', 'presets');
			for (const [label, x] of [['Half', Math.max(1, Math.floor(max / 2))], ['All of it', max]]) {
				const b = el('button', 'small', label);
				b.addEventListener('click', () => p.set(x));
				presets.append(b);
			}
			p.wrap.append(presets, p.slider, p.num, p.go);
			p.set(max);
			box.append(el('div', 'hint', `You win if ${sh} rolls craps now, or a 7 before the point.`), p.wrap, pass);
		} else box.append(pass);
	} else if (L.close) {
		const b = el('button', 'raise-go roll', 'Roll now');
		b.addEventListener('click', () => ctx.act('close'));
		box.append(el('div', 'hint', `${fmt(r.covered)} of your ${fmt(r.line)} is covered. Roll now, or wait for the others to bet or pass. What isn't covered comes back to you.`), b);
	} else if (L.roll) {
		const b = el('button', 'raise-go roll', r.point === null ? 'Roll the come-out' : `Roll for the ${r.point}`);
		b.addEventListener('click', () => ctx.act('roll'));
		box.append(b);
		if (L.loaded) {
			const ld = el('button', 'raise-go roll cheat', 'Roll the loaded dice');
			ld.addEventListener('click', () => ctx.act('loaded'));
			box.append(ld, el('div', 'hint', 'A sure 7 or 11. 1 in 5 a fader spots them: you pay them double and go to jail.'));
		}
	} else if (L.mulligan) {
		const again = el('button', 'raise-go roll', 'Mulligan: roll again');
		again.addEventListener('click', () => ctx.act('mulligan'));
		const keep = el('button', 'fold', 'Take the craps');
		keep.addEventListener('click', () => ctx.act('keep'));
		box.append(el('div', 'hint', 'Your Mulligan from the bar throws this roll away. It works once.'), again, keep);
	}
}

export function resetDiceActions() {
	actionsKey = '';
	lastPot = { roundNo: null, paid: null };
	forgetChips('d:');
}
