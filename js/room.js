// A casino room: one set of seats and chip stacks shared by every game.
// The host picks which game is on; chips carry over when it switches. No DOM, no network.
import { pokerGame } from './poker.js';
import { blackjackGame } from './blackjack.js';

export const GAMES = [blackjackGame, pokerGame];

// Below this you can buy back in (a blackjack minimum bet or a poker big blind).
export const REBUY_BELOW = 20;

export function newRoom(opts = {}) {
	const room = {
		seats: Array(opts.maxSeats ?? 8).fill(null),
		log: [],
		startStack: opts.startStack ?? 1000,
		games: {},
		current: null,
	};
	for (const G of GAMES) room.games[G.name] = G.create(room);
	room.current = opts.game ?? GAMES[0].name;
	active(room).G.enter(room.games[room.current]);
	return room;
}

export function active(room) {
	const G = GAMES.find((x) => x.name === room.current);
	return { G, g: room.games[G.name] };
}

function say(room, text) {
	room.log.push(text);
	if (room.log.length > 60) room.log.splice(0, room.log.length - 60);
}

const isLive = (room) => {
	const { G, g } = active(room);
	return G.live(g);
};

// Seats a player, or gives a disconnected player their seat back by name.
export function addPlayer(room, id, rawName) {
	const name = String(rawName ?? '').replace(/\s+/g, ' ').trim().slice(0, 16) || 'Player';
	const key = name.toLowerCase();
	const back = room.seats.findIndex((s) => s && !s.connected && s.name.toLowerCase() === key);
	if (back >= 0) {
		room.seats[back].id = id;
		room.seats[back].connected = true;
		say(room, `${name} is back.`);
		return back;
	}
	if (room.seats.some((s) => s && s.name.toLowerCase() === key)) throw new Error('That name is taken in this room. If it was you, wait a few seconds and join again.');
	const i = room.seats.indexOf(null);
	if (i < 0) throw new Error('The room is full.');
	room.seats[i] = { id, name, stack: room.startStack, connected: true, sittingOut: false, buyins: 1 };
	for (const G of GAMES) if (G.joined) G.joined(room.games[G.name], i);
	say(room, `${name} sits down.`);
	return i;
}

export function disconnect(room, i) {
	const s = room.seats[i];
	if (!s || !s.connected) return;
	const { G, g } = active(room);
	s.connected = false;
	G.leave(g, i); // logs, plays a default move if it was their turn
}

// Frees the seat of someone who left, between hands only.
export function removeSeat(room, i) {
	const s = room.seats[i];
	if (!s || s.connected) return false;
	const { G, g } = active(room);
	if (G.busy(g, i)) return false;
	for (const X of GAMES) if (X.removed) X.removed(room.games[X.name], i);
	room.seats[i] = null;
	return true;
}

export function setSittingOut(room, i, out) {
	const s = room.seats[i];
	if (!s) return;
	s.sittingOut = !!out;
	const { G, g } = active(room);
	if (out && G.sittingOut) G.sittingOut(g, i);
	say(room, out ? `${s.name} sits out.` : `${s.name} is back in.`);
}

export function rebuy(room, i) {
	const s = room.seats[i];
	if (!s) throw new Error('No such seat.');
	if (s.stack >= REBUY_BELOW) throw new Error('You still have chips.');
	const { G, g } = active(room);
	if (G.busy(g, i)) throw new Error('Wait until this hand is over.');
	s.stack += room.startStack;
	s.buyins++;
	say(room, `${s.name} buys back in for ${room.startStack}.`);
}

export function switchGame(room, name) {
	if (name === room.current) return;
	const next = GAMES.find((x) => x.name === name);
	if (!next) throw new Error('Unknown game.');
	if (isLive(room)) throw new Error('Finish this hand first.');
	const { G, g } = active(room);
	G.exit(g);
	room.current = name;
	next.enter(room.games[name]);
	say(room, `— Now playing ${next.title} —`);
}

export function action(room, i, msg) {
	if (!room.seats[i]) throw new Error('No such seat.');
	if (msg.game !== room.current) throw new Error('That game is not on any more.');
	const { G, g } = active(room);
	G.action(g, i, msg);
}

// What one seat sees: the room around it plus the current game's own view.
export function viewFor(room, viewer) {
	const { G, g } = active(room);
	return {
		...G.viewFor(g, viewer),
		game: G.name,
		games: GAMES.map((x) => ({ name: x.name, title: x.title })),
		canSwitch: !G.live(g),
		canDeal: G.canDeal(g),
		startStack: room.startStack,
		canRebuy: !!room.seats[viewer] && room.seats[viewer].stack < REBUY_BELOW && !G.busy(g, viewer),
	};
}
