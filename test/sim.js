// Bots-only simulator for tuning the economy.
// Run: gjs -m test/sim.js [rounds] [players] [limit] [seed] [crooks] [crime numbers as JSON]
// Every table on the floor runs at once on a pretend clock. Between hands the bots wander, do crime
// (bots never lend to bots); now and then two of them flip a coin. Bots only crime on bots when broke, so the first `crooks` players
// (default 2) play a crook: they bank their clean cash, do the best crime they can, and bet the
// dirty money at the tables to wash it. Prints how much money is in the game (stacks, the bank and
// the pots), how much is dirty, owed, broke or in jail, and what crime made and cost.
import * as R from '../js/room.js';
import * as B from '../js/bank.js';
import { decide } from '../js/bot.js';

const args = (globalThis.ARGV || []).map(Number);
const ROUNDS = args[0] || 600;
const PLAYERS = args[1] || 8;
const HAND_MS = 40000; // a hand or dice round takes about this long
const STEP_MS = 3000; // between hands, bots think this often

let seed = Number((globalThis.ARGV || [])[3]) || 4242; // optional: random seed
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const LIMIT = Number((globalThis.ARGV || [])[2]) || undefined; // optional: borrowing limit, × start stack
const CROOKS = (globalThis.ARGV || [])[4] != null ? Number(globalThis.ARGV[4]) : 2;
// optional: crime numbers to try instead, as JSON: {"shoplift":{"take":[20,60]}}
const TRY = (globalThis.ARGV || [])[5] ? JSON.parse(globalThis.ARGV[5]) : null;
const room = R.newRoom({ rand: (n) => Math.floor(rnd() * n), bank: { ...(LIMIT ? { limit: LIMIT } : {}), ...(TRY ? { crimes: TRY } : {}) } });
for (let i = 0; i < PLAYERS; i++) R.addPlayer(room, 'bot:' + i, i < CROOKS ? 'Crook ' + i : 'Bot ' + i);
const crook = (i) => room.seats[i] && room.seats[i].name.startsWith('Crook');
const mems = room.seats.map(() => ({}));
const seats = () => room.seats.map((s, i) => (s ? i : -1)).filter((i) => i >= 0);

const crimes = {}; // kind -> { ok, caught, take, fine }
const crimeOf = (kind) => crimes[kind] || (crimes[kind] = { ok: 0, caught: 0, take: 0, fine: 0, paid: 0 });
let peak = 0;
const count = { bank: 0, gamble: 0, friend: 0, crimeWin: 0, jail: 0, home: 0, defaults: 0, gambleWon: 0, gambleLost: 0, duels: 0, chest: 0, moves: 0, hands: {}, errors: 0 };
// Counts what happened from the room log, then empties it.
function readLog() {
	for (const line of room.log) {
		if (/borrows .* from the bank/.test(line)) count.bank++;
		else if (/makes a gamble/.test(line)) count.gamble++;
		else if (/takes .*'s \d+/.test(line)) count.friend++;
		else if (/goes to jail|minutes in jail/.test(line)) count.jail++;
		else if (/becomes a debt/.test(line)) count.defaults++;
		else if (/wins the gamble/.test(line)) count.gambleWon++;
		else if (/misses the gamble/.test(line)) count.gambleLost++;
		else if (/sits down at/.test(line)) count.moves++;
		else if (/community chest pays out/.test(line)) count.chest++;
	}
	room.log.length = 0;
}

// What a crime request did, from the room's crime record.
function noteCrime(i) {
	const c = room.bank.crimes[room.bank.crimes.length - 1];
	if (!c || c.seat !== i || c.counted) return;
	c.counted = true;
	const x = crimeOf(c.kind);
	if (c.ok) {
		x.ok++;
		x.take += c.amount;
	} else {
		x.caught++;
		x.fine += c.fine;
		x.paid += c.fine - (c.short || 0);
	}
}

// A crook on the floor: banks clean cash, then (now and then) does the best crime it can.
// Broke with money in the bank, it sometimes takes some out to play.
function crookMove(i) {
	const s = room.seats[i];
	if (R.tableOf(room, i) || B.jailed(s, now) || R.busy(room, i)) return null;
	if (B.cash(s) > 0 && !B.loaned(s)) return { t: 'deposit', amount: 'all' };
	const v = B.bankView(room, i, now).me;
	if (s.stack === 0 && v.banked >= 300 && rnd() < 0.15) return { t: 'withdraw-bank', amount: 300 };
	if (v.crimeBlock || rnd() > 0.5) return null;
	const menu = room.bank.settings.crimes;
	const open = Object.keys(menu).filter((k) => menu[k].level <= v.level);
	const kind = open[Math.floor(rnd() * open.length)];
	const C = menu[kind];
	if (C.target === 'player') return v.pickable.length ? { t: 'crime', kind, target: v.pickable[Math.floor(rnd() * v.pickable.length)] } : null;
	if (C.target === 'table') return v.robbable.length ? { t: 'crime', kind, target: v.robbable[0] } : null;
	return { t: 'crime', kind };
}

function ask(i, msg) {
	try {
		R.request(room, i, msg, now);
		if (msg.t === 'crime') noteCrime(i);
		if (msg.t === 'home') count.home++;
		return true;
	} catch (e) {
		if (msg.t === 'game') throw e; // a bot must never make an illegal move
		count.errors++;
		return false;
	}
}

let now = 0;
room.clockAt = now; // bot-only hands never start the stakes clock: start it as if a person sat down
const rows = [];
for (let h = 1; h <= ROUNDS; h++) {
	// Between hands: walking, sitting, money, answering challenges.
	for (let k = 0; k < 10; k++) {
		let moved = false;
		for (const i of seats()) {
			let msg = crook(i) ? crookMove(i) : null;
			if (!msg) msg = decide(R.viewFor(room, i, now), { rnd, mem: mems[i], now });
			if (msg && msg.t === 'home' && crook(i)) msg = null; // a crook stays and does crime
			if (msg && msg.t !== 'game' && ask(i, msg)) moved = true;
		}
		now += STEP_MS;
		if (!moved && k > 2) break;
	}
	// Now and then two bots flip a coin.
	if (h % 40 === 0) {
		const free = seats().filter((i) => room.seats[i].stack > 200);
		if (free.length >= 2) {
			try {
				R.challenge(room, free[0], free[1], 100);
				const msg = decide(R.viewFor(room, free[1], now), { rnd: () => 0, mem: mems[free[1]], now });
				if (msg && msg.t === 'answer' && msg.yes) {
					R.request(room, free[1], msg, now);
					count.duels++;
				}
			} catch {
				count.errors++;
			}
		}
	}
	// Every table that can deal, deals (its dealer does).
	for (const t of room.tables) {
		if (t.G.live(t.g) || !t.G.canDeal(t.g)) continue;
		R.deal(room, t.id, now);
		count.hands[t.game] = (count.hands[t.game] || 0) + 1;
	}
	// Play every table to the end of its hand.
	for (const t of room.tables.slice()) {
		for (let steps = 0; t.G.live(t.g); steps++) {
			if (steps > 400) throw new Error(`${t.id}: the hand never ended`);
			let moved = false;
			for (const i of R.seated(t)) {
				const msg = decide(R.viewFor(room, i, now), { rnd, mem: mems[i], now });
				if (!msg || msg.t !== 'game') continue;
				ask(i, msg);
				moved = true;
				break;
			}
			if (!moved) t.G.timeout(t.g);
		}
	}
	R.tidy(room, now);
	for (const c of room.bank.crimes) if (c.kind === 'robpot' && !c.counted) {
		c.counted = true;
		const x = crimeOf('robpot');
		if (c.ok) (x.ok++, (x.take += c.amount));
		else (x.caught++, (x.fine += c.fine), (x.paid += c.fine - (c.short || 0)));
	}
	readLog();
	now += HAND_MS;
	if (h % 50 === 0) {
		const chips = seats().reduce((t, i) => t + room.seats[i].stack + B.banked(room.seats[i]) + R.inPlay(room, i), 0);
		peak = Math.max(peak, chips);
		const dirty = seats().reduce((t, i) => t + (room.seats[i].dirty || 0), 0);
		const vault = seats().reduce((t, i) => t + B.banked(room.seats[i]), 0);
		const loaned = seats().reduce((t, i) => t + B.loaned(room.seats[i]), 0);
		const owed = seats().reduce((t, i) => t + B.owes(room, i), 0);
		const broke = seats().filter((i) => room.seats[i].stack === 0).length;
		const jailed = seats().filter((i) => B.jailed(room.seats[i], now)).length;
		const at = room.tables.map((t) => R.seated(t).length + (t.level ? '×' + R.STAKES[t.level] : '')).join('/');
		const floor = seats().filter((i) => !R.tableOf(room, i)).length;
		rows.push([h, at, floor, chips, dirty, vault, loaned, owed, broke, jailed]);
	}
}

const pad = (x, n) => String(x).padStart(n);
print(`${ROUNDS} rounds, ${PLAYERS} players (${CROOKS} crooks), start ${PLAYERS * room.startStack} chips\n`);
print(' round  S/D    floor   money   dirty  banked  borrowed    owed  broke  jail');
for (const r of rows) print(`${pad(r[0], 6)}  ${r[1].padEnd(6)} ${pad(r[2], 4)} ${pad(r[3], 7)} ${pad(r[4], 7)} ${pad(r[5], 7)} ${pad(r[6], 9)} ${pad(r[7], 7)} ${pad(r[8], 6)} ${pad(r[9], 5)}`);
print(`\nHands dealt: Stud ${count.hands.stud || 0} · Draw ${count.hands.draw || 0} · Blackjack ${count.hands.bj || 0} · Street Dice ${count.hands.dice || 0} · coin flips ${count.duels}`);
print(`Sit-downs ${count.moves} · refused requests ${count.errors}`);
print(`Bank loans ${count.bank} · bank gambles ${count.gamble} · friend loans and gambles ${count.friend}`);
print(`Gambles won ${count.gambleWon}, missed ${count.gambleLost} (bank and friends)`);
print(`Jail trips ${count.jail} · loans gone bad: ${count.defaults} · bots gone home ${count.home}`);
print('Crime          worked  caught      take     fines   paid now');
for (const [k, x] of Object.entries(crimes)) print(`  ${k.padEnd(12)} ${pad(x.ok, 6)} ${pad(x.caught, 7)} ${pad(x.take, 9)} ${pad(x.fine, 9)} ${pad(x.paid, 10)}`);
const made = ['shoplift', 'barburg', 'bankburg'].reduce((t, k) => t + (crimes[k] ? crimes[k].take : 0), 0);
const start = PLAYERS * room.startStack;
print(`Stakes ×${room.mult} at the end · community chest paid out ${count.chest} times, ${room.bank.chest} in it now`);
print(`SUMMARY money end ${(rows[rows.length - 1][3] / start).toFixed(2)}× peak ${(peak / start).toFixed(2)}× · crime made ${made} · lowest score ${Math.min(...R.standings(room).map((p) => p.score))}`);
print('\nFinal standings:');
for (const p of R.standings(room)) print(`  ${p.name.padEnd(8)} ${pad(p.stack, 7)} chips, banked ${pad(p.banked, 6)}, dirty ${pad(p.dirty, 5)}, owes ${pad(p.owes, 6)}, score ${pad(p.score, 7)}, XP ${pad(room.seats[p.seat].xp || 0, 3)}`);
