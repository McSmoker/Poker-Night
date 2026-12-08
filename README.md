# Casino Night

Player-vs-player casino games for a few friends in the browser. No house: chips only move between players.
Right now: **no-limit Texas Hold'em**. Play money, no accounts, no server.

- The **host's browser is the dealer**: it shuffles, runs the rules and sends each player only what they may see.
- Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Everyone has one chip stack for the whole night. When there's more than one game, the host switches between hands and the chips carry over.
- Closing the host's tab ends the night.

## Play
Open the page, enter a name, **Host a room**, then **Copy invite link** and send it. Friends open the link,
enter a name and **Join**. Press **Deal** once everyone is seated.

Start stack 1,000, blinds 10/20, up to 8 seats. Anyone below 20 chips can rebuy. A player whose connection drops
is checked or folded and can rejoin under the same name to get their seat and chips back.

## Run locally
The page uses ES modules, so serve it rather than opening the file:

    python3 -m http.server 8000    # then open http://localhost:8000

## Tests
The rules have no DOM or network code. Run the tests with GJS (the GNOME JavaScript shell):

    gjs -m test/poker.test.js
    gjs -m test/room.test.js

## Files
- `js/room.js`: seats and chips shared by every game, joining, rebuys, switching games
- `js/poker.js`: deck, hand evaluator, betting, side pots
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, host/player wiring, timers, game tabs and shared controls
- `js/ui-poker.js`: drawing the table and action bar; `js/ui.js`: shared helpers
- `css/table.css`, `index.html`

### Adding a game
Games are player-vs-player only. A game is a rules module that exports an adapter object (see `pokerGame`)
with `create`, `live`, `busy`, `enter`/`exit`, `leave`, `joined`, `turnKey`/`timeout`, `canDeal`/`deal`,
`autoDealReady`, `autoDealMs`, `action` and `viewFor`. Add it to `GAMES` in `room.js`, write a renderer like
`ui-poker.js`, register it in `SCREENS` in `app.js`, and add its table markup to `index.html`.
The game tabs appear once there are two or more games.
