// Street Dice: craps between friends, no house. No DOM, no network.
//
// One player shoots and bets on themselves (the line bet). Everyone else can cover ("fade")
// part of it or pass; once someone has, the shooter may roll without waiting for the rest.
// What nobody covers goes back to the shooter. There is no clock.
// Come-out roll: 7 or 11 wins, 2, 3 or 12 loses (craps), anything else is the point.
// Then the shooter rolls until the point (win) or a 7 (seven-out: the faders win and
// the dice move to the next player). Every bet is even money between two players.
import { randInt, recordPot } from './poker.js';

export const MIN_BET = 20;

export function newDice(opts = {}) {
	return {
		seats: opts.seats ?? Array(opts.maxSeats ?? 8).fill(null),
		log: opts.log ?? [],
		stats: opts.stats ?? null,
		minBet: opts.minBet ?? MIN_BET,
		mult: 1, // the stakes step: the minimum line bet is minBet × mult
		rand: opts.rand ?? randInt,
		shooter: -1,
		streak: 0, // line bets the current shooter has won in a row
		roundNo: 0,
		r: null,
	};
}

function say(g, text) {
	g.log.push(text);
	if (g.log.length > 60) g.log.splice(0, g.log.length - 60);
}

export const roundLive = (g) => !!g.r && g.r.phase !== 'done';
const minBet = (g) => g.minBet * g.mult;
const playing = (s) => !!s && s.connected && !s.sittingOut;
const canShoot = (g, s) => playing(s) && s.stack >= minBet(g);
const canFade = (s) => playing(s) && s.stack > 0;

function nextSeat(g, from, pred) {
	const n = g.seats.length;
	for (let k = 1; k <= n; k++) {
		const i = (((from + k) % n) + n) % n;
		if (pred(g.seats[i], i)) return i;
	}
	return -1;
}

// The shooter for the next round: whoever holds the dice, or the next player who can.
function nextShooter(g) {
	if (g.shooter >= 0 && canShoot(g, g.seats[g.shooter])) return g.shooter;
	return nextSeat(g, g.shooter, (s) => canShoot(g, s));
}

export function canDeal(g) {
	if (roundLive(g)) return false;
	const sh = nextShooter(g);
	return sh >= 0 && g.seats.some((s, i) => i !== sh && canFade(s));
}

export function startRound(g) {
	if (roundLive(g)) throw new Error('A round is already going.');
	if (!canDeal(g)) throw new Error(`Need a shooter with at least ${minBet(g)} chips and someone to bet against them.`);
	const sh = nextShooter(g);
	if (sh !== g.shooter) g.streak = 0;
	g.shooter = sh;
	g.roundNo++;
	g.r = {
		no: g.roundNo,
		phase: 'stake', // stake -> fade -> roll -> done
		shooter: sh,
		line: 0, // what the shooter put up
		covered: 0, // how much of it the faders took
		fades: {}, // seat -> amount bet against the shooter
		faders: [], // seats that may fade this round
		acted: [], // faders who bet or passed
		point: null,
		dice: null,
		rolls: [],
		result: null,
	};
	say(g, `— Dice round ${g.roundNo}${g.mult > 1 ? ` · stakes ×${g.mult}` : ''}: ${g.seats[sh].name} shoots —`);
}

// What seat i may do right now.
export function legalMoves(g, i) {
	const r = g.r;
	if (!roundLive(g) || !g.seats[i]) return null;
	const s = g.seats[i];
	if (r.phase === 'stake' && i === r.shooter) return { stake: { min: minBet(g), max: s.stack } };
	// Someone has bet against the shooter: they may stop waiting for the rest and roll.
	if (r.phase === 'fade' && i === r.shooter) return r.covered > 0 ? { close: true } : null;
	if (r.phase === 'fade' && r.faders.includes(i) && !r.acted.includes(i)) {
		const max = Math.min(s.stack, r.line - r.covered);
		return { fade: max > 0 ? { min: 1, max } : null, pass: true };
	}
	if (r.phase === 'roll' && i === r.shooter) {
		// Before the come-out, a shooter carrying Loaded Dice (bar.js) may roll those instead.
		const loaded = r.point === null && !r.rolls.length && !!(s.cards && s.cards.loaded);
		return loaded ? { roll: true, loaded: true } : { roll: true };
	}
	if (r.phase === 'mull' && i === r.shooter) return { mulligan: true, keep: true };
	return null;
}

export function act(g, i, move, amount) {
	const L = legalMoves(g, i);
	if (!L) throw new Error("It's not your move.");
	const r = g.r;
	const s = g.seats[i];
	if (move === 'stake' && L.stake) {
		const x = Math.floor(Number(amount));
		if (!Number.isFinite(x) || x < L.stake.min || x > L.stake.max) throw new Error(`Bet between ${L.stake.min} and ${L.stake.max}.`);
		s.stack -= x;
		r.line = x;
		r.faders = g.seats.map((o, j) => j).filter((j) => j !== i && canFade(g.seats[j]));
		r.phase = 'fade';
		say(g, `${s.name} bets ${x} on themselves.`);
		if (!r.faders.length) closeFade(g);
	} else if (move === 'fade' && L.fade) {
		const x = Math.floor(Number(amount));
		if (!Number.isFinite(x) || x < 1 || x > L.fade.max) throw new Error(`Bet between 1 and ${L.fade.max}.`);
		s.stack -= x;
		r.fades[i] = x;
		r.covered += x;
		r.acted.push(i);
		say(g, `${s.name} bets ${x} against ${g.seats[r.shooter].name}.`);
		maybeClose(g);
	} else if (move === 'pass' && L.pass) {
		r.acted.push(i);
		say(g, `${s.name} passes.`);
		maybeClose(g);
	} else if (move === 'close' && L.close) {
		say(g, `${s.name} stops waiting and picks up the dice.`);
		closeFade(g);
	} else if (move === 'roll' && L.roll) {
		roll(g);
	} else if (move === 'mulligan' && L.mulligan) {
		s.cards.mull = 0;
		r.phase = 'roll';
		r.mulled = true;
		say(g, `Mulligan! ${s.name} picks the dice up again.`);
		roll(g);
	} else if (move === 'keep' && L.keep) {
		r.phase = 'roll';
		settle(g, false, `${s.name} takes the craps.`);
	} else throw new Error('Unknown move.');
}

// The roll goes ahead once every fader has acted, or the whole bet is covered.
function maybeClose(g) {
	const r = g.r;
	if (r.covered >= r.line || r.faders.every((j) => r.acted.includes(j))) closeFade(g);
}

function closeFade(g) {
	const r = g.r;
	const sh = g.seats[r.shooter];
	const back = r.line - r.covered;
	sh.stack += back;
	if (r.covered === 0) {
		r.phase = 'done';
		r.result = { void: true };
		say(g, `Nobody bets against ${sh.name}. The ${r.line} goes back.`);
		return;
	}
	if (back > 0) say(g, `${back} wasn't covered and goes back to ${sh.name}.`);
	r.line = r.covered;
	r.phase = 'roll';
}

// Ends a round before any dice: the shooter didn't bet, or left during the betting.
function voidRound(g, why) {
	const r = g.r;
	if (r.phase === 'fade') {
		g.seats[r.shooter].stack += r.line;
		for (const [j, x] of Object.entries(r.fades)) g.seats[j].stack += x;
	}
	r.phase = 'done';
	r.result = { void: true };
	say(g, why);
	passDice(g);
}

function passDice(g) {
	const from = g.shooter;
	g.shooter = nextSeat(g, from, (s) => canShoot(g, s));
	g.streak = 0;
	if (g.shooter >= 0 && g.shooter !== from) say(g, `The dice go to ${g.seats[g.shooter].name}.`);
}

function roll(g) {
	const r = g.r;
	const a = g.rand(6) + 1;
	const b = g.rand(6) + 1;
	const t = a + b;
	r.dice = [a, b];
	r.rolls.push(t);
	const name = g.seats[r.shooter].name;
	if (r.point === null) {
		if (t === 7 || t === 11) return settle(g, true, `${name} rolls ${t}, a natural.`);
		if (t === 2 || t === 3 || t === 12) {
			// A shooter carrying a Mulligan (bar.js) may roll the come-out again, once a round.
			const s = g.seats[r.shooter];
			if (s.cards && s.cards.mull && !r.mulled && s.connected) {
				r.phase = 'mull';
				say(g, `${name} rolls ${t}, craps… but has a Mulligan.`);
				return;
			}
			return settle(g, false, `${name} rolls ${t}, craps.`);
		}
		r.point = t;
		say(g, `${name} rolls ${t}. The point is ${t}.`);
	} else if (t === r.point) settle(g, true, `${name} rolls ${t} and makes the point.`);
	else if (t === 7) settle(g, false, `${name} rolls 7: seven-out.`, true);
	else say(g, `${name} rolls ${t}. Still looking for a ${r.point}.`);
}

function settle(g, win, text, sevenOut = false) {
	const r = g.r;
	const sh = g.seats[r.shooter];
	say(g, text);
	if (win) {
		sh.stack += 2 * r.line;
		say(g, `${sh.name} wins ${r.line}.`);
		g.streak++;
		if (g.stats && (!g.stats.hotStreak || g.streak > g.stats.hotStreak.n)) g.stats.hotStreak = { n: g.streak, name: sh.name };
	} else {
		for (const [j, x] of Object.entries(r.fades)) g.seats[j].stack += 2 * x;
		const names = Object.keys(r.fades).map((j) => g.seats[j].name).join(' and ');
		say(g, `${names} ${Object.keys(r.fades).length > 1 ? 'win' : 'wins'} ${r.line} from ${sh.name}.`);
		g.streak = 0;
	}
	if (g.stats) recordPot(g.stats, 2 * r.line, win ? sh.name : Object.keys(r.fades).map((j) => g.seats[j].name).join(' & '), 'Street Dice');
	r.phase = 'done';
	r.result = { win, total: r.rolls[r.rolls.length - 1], sevenOut };
	if (sevenOut) passDice(g);
}

// Loaded Dice (bar.js decides whether a fader spots them). Not caught: a sure 7 or 11 on the
// come-out. Caught: every fader gets their bet back and double it on top, the shooter pays the
// extra from their stack (as far as it goes) and loses the dice.
export function loadedRoll(g, caught) {
	const r = g.r;
	const sh = g.seats[r.shooter];
	if (!caught) {
		const pair = [[1, 6], [2, 5], [3, 4], [5, 6]][g.rand(4)];
		const t = pair[0] + pair[1];
		r.dice = pair;
		r.rolls.push(t);
		return settle(g, true, `${sh.name} rolls ${t}, a natural.`);
	}
	say(g, `A fader grabs the dice: they're loaded! ${sh.name} is caught cheating.`);
	const extra = Math.min(sh.stack, r.line);
	sh.stack -= extra;
	let left = extra;
	const fades = Object.entries(r.fades);
	fades.forEach(([j, x], k) => {
		const add = k === fades.length - 1 ? left : Math.floor((extra * x) / r.line);
		left -= add;
		g.seats[j].stack += 2 * x + add;
	});
	say(g, `${sh.name} pays the faders ${r.line + extra}.`);
	r.phase = 'done';
	r.result = { win: false, caught: true };
	passDice(g);
}

// Seat i dropped out or sat down: nobody waits for them.
export function leave(g, i) {
	const r = g.r;
	const s = g.seats[i];
	if (s && !s.connected) say(g, `${s.name} left the table.`);
	if (!roundLive(g)) return;
	if (i === r.shooter) {
		if (r.phase === 'mull') act(g, i, 'keep');
		else if (r.phase === 'roll') {
			// The faders' money is down: the dice finish the round on their own.
			while (roundLive(g)) roll(g);
		} else voidRound(g, `${s.name} stepped away before rolling. All bets go back.`);
	} else if (r.phase === 'fade' && r.faders.includes(i) && !r.acted.includes(i)) {
		r.acted.push(i);
		maybeClose(g);
	}
}

// Moves the round along for whoever is stuck: no bet means the dice move on; betting closes;
// the dice roll themselves. The tables have no clock; simulations and tests use this.
export function timeout(g) {
	if (!roundLive(g)) return;
	const r = g.r;
	if (r.phase === 'stake') voidRound(g, `${g.seats[r.shooter].name} didn't bet in time.`);
	else if (r.phase === 'fade') closeFade(g);
	else if (r.phase === 'mull') act(g, r.shooter, 'keep');
	else roll(g);
}

// Chips seat i has riding on this round.
export function inPlay(g, i) {
	const r = g.r;
	if (!roundLive(g)) return 0;
	if (i === r.shooter) return r.line;
	return r.fades[i] || 0;
}

// What seat i bet on the last round, live or over (until the next one).
export function putIn(g, i) {
	const r = g.r;
	if (!r) return 0;
	return i === r.shooter ? r.line : r.fades[i] || 0;
}

// Stops the round: every bet goes back (a shot ended the night).
export function abort(g) {
	if (!roundLive(g)) return;
	g.seats.forEach((s, i) => s && (s.stack += inPlay(g, i)));
	g.r.phase = 'done';
	g.r.result = { void: true };
	say(g, 'The round stops. Every bet goes back.');
}

export const totalChips = (g) => g.seats.reduce((t, s, i) => t + (s ? s.stack + inPlay(g, i) : 0), 0);

export function viewFor(g, viewer) {
	const r = g.r;
	return {
		you: viewer,
		mult: g.mult,
		minBet: minBet(g),
		shooter: r && roundLive(g) ? r.shooter : nextShooter(g),
		streak: g.streak,
		roundNo: g.roundNo,
		seats: g.seats.map((s) => s && { name: s.name, stack: s.stack, connected: s.connected, sittingOut: s.sittingOut }),
		round: r && {
			phase: r.phase,
			shooter: r.shooter,
			line: r.line,
			covered: r.covered,
			fades: Object.entries(r.fades).map(([seat, amount]) => ({ seat: Number(seat), amount })),
			waiting: r.faders.filter((j) => !r.acted.includes(j)),
			passed: r.acted.filter((j) => !(j in r.fades)),
			point: r.point,
			dice: r.dice,
			rolls: r.rolls.slice(),
			result: r.result,
		},
		legal: legalMoves(g, viewer),
		log: g.log.slice(-40),
	};
}

// ---------- adapter used by room.js ----------

export const diceGame = {
	name: 'dice',
	title: 'Street Dice',
	create: (room) => newDice({ seats: Array(room.seats.length).fill(null), stats: room.stats }),
	live: roundLive,
	busy: (g, i) => roundLive(g) && (i === g.r.shooter || !!g.r.fades[i]),
	leave,
	// Stood up from the table: a fader who hasn't bet yet counts as passing.
	removed(g, i) {
		const r = g.r;
		if (roundLive(g) && r.phase === 'fade' && r.faders.includes(i) && !r.acted.includes(i)) {
			r.acted.push(i);
			maybeClose(g);
		}
	},
	inPlay,
	putIn,
	abort,
	timeout,
	canDeal,
	deal: (g) => startRound(g),
	bigBet: (g) => minBet(g),
	stakes: (g) => `min ${minBet(g)}`,
	action: (g, i, msg) => act(g, i, String(msg.move), msg.amount),
	viewFor,
};
