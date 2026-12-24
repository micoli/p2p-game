# p2p-game

Host-authoritative peer-to-peer sessions over WebRTC ([Trystero](https://github.com/dmotz/trystero)), with no backend. Extracted from [Masquerader](https://github.com/micoli/masquerader).

- One peer, the host, runs the game and sends each guest a snapshot; guests send inputs and actions.
- Host migration: the host replicates the whole game to a successor, who takes over when the host stays unreachable.
- Saved game: the host also keeps the game in IndexedDB so it can resume it when nobody could take over; guests wait with a counter of the host's absence.
- Host without a seat: with `seatless` in its arrival, the host runs the game without a place in it, and comes back after a migration as a guest that only watches.
- Adaptive send rate: the host lowers the update rate of each guest whose link is slow (30, 20, 15 or 10 Hz).
- Network overlay (React): hops and throughput of each connection, switched on by a preference stored on the device.

## Install

```bash
npm install github:micoli/p2p-game
```

The package builds itself on install (`prepare`). It targets bundlers such as Vite: the emitted modules use extensionless relative imports. React is a peer dependency, used by the overlay only.

## Plugging a game in

Describe what travels with a `Protocol` (arrival, snapshot, input, action, save), implement `HostGame` on the authoritative state, and give a `HostGameFactory` to `PeerSession`. Masquerader does it in `src/net`.

## Testing a game built on it

Two seams are exported so tests can run on fake timers and without gzip streams: `@micoli/p2p-game/ticker` (the host tick, a Web Worker timer) and `@micoli/p2p-game/replicaPacking`. Mock them with `vi.mock`, and make Vitest process the package with `test.server.deps.inline: ['@micoli/p2p-game']` so the mocks reach its internal imports.

## Development

```bash
npm ci
npm test
npm run build
```
