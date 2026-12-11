# Casino Night

Player-vs-player casino games for a few friends in the browser. No house: chips only move between players,
and the aim of the night is to take all your friends' money. Play money, no accounts, no server.

- **Texas Hold'em**: no limit, blinds 10/20.
- **Street Dice**: craps the way it started, against a wall. One player shoots and bets on themselves; for
  25 seconds everyone else can bet against any part of it or pass. 7 or 11 on the come-out wins, 2, 3 or 12
  loses, anything else is the point: roll it again before a 7 to win. A seven-out passes the dice. Minimum bet 20.
- **Seven Card Stud**: no limit. Ante 5, the lowest card showing brings it in for 10, three cards down and
  four up, five betting rounds. With eight players the deck can run short on 7th street: then one shared
  card goes face up in the middle.

- The **host's browser is the dealer**: it shuffles, runs the rules and sends each player only what they may see.
- Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Everyone has one chip stack for the whole night; it carries over when the game switches. Rebuys are unlimited,
  and the standings show each player's result: chips minus what they bought in for.
- **Underdog's Call**: the player furthest behind picks the next game (the host picks while nobody is, or
  when two are tied for last), and can call one **Double Round** per game: every blind, ante, bring-in and
  minimum line bet doubles for one hand or dice round.
- The host can **End the night** to show everyone the final standings, the biggest pot and the hottest dice
  streak. Closing the host's tab ends it for good.

## Play
Open the page, enter a name, **Host a room**, then **Copy invite link** and send it. Friends open the link,
enter a name and **Join**. Press **Deal** once everyone is seated.

Start stack 1,000, up to 8 seats. Anyone below 20 chips can rebuy. A player whose connection drops
is checked or folded (in dice: counted as passing, or the dice finish their roll) and can rejoin under the same
name to get their seat and chips back. Street Dice is always on a clock; the poker turn timer is optional.

## Run locally
The page uses ES modules, so serve it rather than opening the file:

    python3 -m http.server 8000    # then open http://localhost:8000

## Tests
The rules have no DOM or network code. Run the tests with GJS (the GNOME JavaScript shell):

    gjs -m test/poker.test.js
    gjs -m test/stud.test.js
    gjs -m test/dice.test.js
    gjs -m test/room.test.js

## Files
- `js/room.js`: seats and chips shared by every game, joining, rebuys, switching games, Underdog's Call, standings
- `js/poker.js`: deck, hand evaluator, no-limit betting, side pots, showdown; the Hold'em deal
- `js/stud.js`: the Seven Card Stud deal, bring-in and who acts first (betting comes from poker.js)
- `js/dice.js`: Street Dice
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, host/player wiring, timers, game tabs, shared controls, standings, end of the night
- `js/ui-poker.js`: the Hold'em and Stud table; `js/ui-dice.js`: the dice table; `js/ui.js`: shared helpers
- `css/table.css`, `index.html`

### Adding a game
Games are player-vs-player only. A game is a rules module that exports an adapter object (see `pokerGame`)
with `create`, `live`, `busy`, `enter`/`exit`, `leave`, `joined`, `inPlay`, `turnKey`/`timeout` (and
`turnMs` to always run a clock), `canDeal`/`deal`, `dealLabel`, `autoDealReady`, `autoDealMs`, `action` and
`viewFor`. Read `g.mult` (2 in a Double Round) for forced bets. Add it to `GAMES` in `room.js`, write a renderer
like `ui-dice.js`, register it in `SCREENS` in `app.js`, and add its table markup to `index.html`.
A new poker variant only needs a rules object like `STUD` and `pokerAdapter()`.
