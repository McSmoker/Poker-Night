// PeerJS wrapper. The host's browser is the dealer; players connect straight to it.
// Needs the global `Peer` from peerjs.min.js.

const PREFIX = 'pokernight-v1-';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const PING_MS = 4000;
// Generous: browsers slow timers in background tabs. A closed tab drops the connection anyway.
const SILENT_MS = 90000;

export function makeCode() {
	let s = '';
	for (let i = 0; i < 4; i++) s += LETTERS[Math.floor(Math.random() * LETTERS.length)];
	return s;
}

export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);

function explain(err) {
	switch (err && err.type) {
		case 'peer-unavailable': return 'No table with that code. Check the code, or ask the host if their tab is still open.';
		case 'network':
		case 'server-error':
		case 'socket-error':
		case 'socket-closed': return "Can't reach the connection service. Check your internet and try again.";
		case 'browser-incompatible': return "This browser can't do peer-to-peer. Try an up-to-date Firefox, Chrome or Safari.";
		default: return (err && err.message) || 'Connection problem.';
	}
}

// Host: opens a table under `code`. handlers: open(code), join(conn), message(conn, msg), leave(conn), error(text, err)
export function hostTable(code, h) {
	const peer = new Peer(PREFIX + code);
	const conns = new Set();
	peer.on('open', () => h.open(code));
	peer.on('error', (err) => h.error(explain(err), err));
	peer.on('disconnected', () => {
		// Lost the signalling server only; open games keep running. Reconnect so new players can join.
		if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000);
	});
	peer.on('connection', (conn) => {
		let gone = false;
		let last = Date.now();
		const drop = () => {
			if (gone) return;
			gone = true;
			conns.delete(conn);
			clearInterval(watch);
			h.leave(conn);
			try { conn.close(); } catch {}
		};
		const watch = setInterval(() => {
			if (Date.now() - last > SILENT_MS) drop();
			else if (conn.open) conn.send({ t: 'ping' });
		}, PING_MS);
		conn.on('open', () => conns.add(conn));
		conn.on('data', (msg) => {
			last = Date.now();
			if (!msg || typeof msg !== 'object' || msg.t === 'ping') return;
			h.message(conn, msg);
		});
		conn.on('close', drop);
		conn.on('error', drop);
	});
	return {
		send(conn, msg) {
			if (conn.open) conn.send(msg);
		},
		close() {
			peer.destroy();
		},
	};
}

// Player: connects to the table `code`. handlers: open(), message(msg), closed(text), error(text)
export function joinTable(code, h) {
	const peer = new Peer();
	let conn = null;
	let opened = false;
	let ended = false;
	let last = Date.now();
	let watch = null;
	const end = (text) => {
		if (ended) return;
		ended = true;
		clearInterval(watch);
		clearTimeout(timeout);
		h.closed(text);
		peer.destroy();
	};
	const timeout = setTimeout(() => {
		if (!opened) end("Couldn't reach the table. One of your networks may block peer-to-peer connections.");
	}, 20000);
	peer.on('open', () => {
		conn = peer.connect(PREFIX + code, { reliable: true });
		conn.on('open', () => {
			opened = true;
			clearTimeout(timeout);
			last = Date.now();
			watch = setInterval(() => {
				if (Date.now() - last > SILENT_MS) end('Lost the connection to the host.');
				else if (conn.open) conn.send({ t: 'ping' });
			}, PING_MS);
			h.open();
		});
		conn.on('data', (msg) => {
			last = Date.now();
			if (!msg || typeof msg !== 'object' || msg.t === 'ping') return;
			h.message(msg);
		});
		conn.on('close', () => end('The host left the table. Game over.'));
		conn.on('error', () => end('Lost the connection to the host.'));
	});
	peer.on('error', (err) => {
		if (!opened) end(explain(err));
	});
	return {
		send(msg) {
			if (conn && conn.open) conn.send(msg);
		},
		close() {
			ended = true;
			peer.destroy();
		},
	};
}
