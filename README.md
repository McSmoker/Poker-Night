# Casino Night

Casino games for a few friends in the browser: **blackjack** and **no-limit Texas Hold'em**.
Play money, no accounts, no server.

- The **host's browser is the dealer**: it shuffles, runs the rules and sends each player only what they may see.
- Players connect straight to the host with [PeerJS](https://peerjs.com) (WebRTC). PeerJS's free public
  service only introduces the browsers to each other; the game traffic goes between them.
- Everyone has one chip stack for the whole night. The host switches games between hands and the chips carry over.
- Closing the host's tab ends the night.

## Play
Open the page, enter a name, **Host a room**, then **Copy invite link** and send it. Friends open the link,
enter a name and **Join**. The room starts on blackjack; the host can switch to Hold'em with the tabs at the top.

Start stack 1,000, up to 8 seats. Anyone below 20 chips can rebuy. A player whose connection drops
plays a default move (stand, or check/fold) and can rejoin under the same name to get their seat and chips back.

**Blackjack:** everyone plays against the dealer. Bets 10–500. Six decks, dealer stands on soft 17,
blackjack pays 3:2, double on any two cards, split pairs up to four hands, split aces get one card. No insurance or surrender.
With auto-deal on, the host deals as soon as everyone has a bet down.

**Hold'em:** blinds 10/20.

## Run locally
The page uses ES modules, so serve it rather than opening the file:

    python3 -m http.server 8000    # then open http://localhost:8000

## Tests
The rules have no DOM or network code. Run the tests with GJS (the GNOME JavaScript shell):

    gjs -m test/poker.test.js
    gjs -m test/blackjack.test.js
    gjs -m test/room.test.js

## Files
- `js/room.js`: seats and chips shared by every game, joining, rebuys, switching games
- `js/blackjack.js`: shoe, totals, bets, hit/stand/double/split, dealer play, payouts
- `js/poker.js`: deck, hand evaluator, betting, side pots
- `js/net.js`: PeerJS host and player connections
- `js/app.js`: lobby, host/player wiring, timers, game tabs and shared controls
- `js/ui-blackjack.js`, `js/ui-poker.js`: drawing each table; `js/ui.js`: shared helpers
- `css/table.css`, `index.html`

### Adding a game
A game is a rules module that exports an adapter object (see `blackjackGame` and `pokerGame`)
with `create`, `live`, `busy`, `enter`/`exit`, `leave`, `turnKey`/`timeout`, `canDeal`/`deal`,
`autoDealReady`, `action` and `viewFor`. Add it to `GAMES` in `room.js`, write a renderer like
`ui-blackjack.js`, and add its table markup to `index.html`.
