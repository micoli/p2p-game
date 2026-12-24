import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { HostGame } from './hostGame'
import { HOST_GRACE_MS } from './guestSession'
import { LocalHub } from './localHub'
import { PeerSession } from './peerSession'
import type { Arrival, Protocol, Replica } from './protocol'
import type { SessionState } from './session'

vi.mock('./ticker', () => ({
  startTicker: (intervalMs: number, onTick: () => void) => {
    const timer = setInterval(onTick, intervalMs)
    return () => clearInterval(timer)
  },
}))
vi.mock('./replicaPacking', () => ({
  packReplica: (replica: unknown) => Promise.resolve(JSON.stringify(replica)),
  unpackReplica: (packed: string) => Promise.resolve(JSON.parse(packed)),
}))

interface Snapshot {
  selfId: string
  players: string[]
  inputs: number
  actions: string[]
}

interface TestProtocol extends Protocol {
  arrival: Arrival
  snapshot: Snapshot
  input: number
  action: string
  save: { players: [string, string][]; actions: string[] }
}

const SEATS = 2

class TestGame implements HostGame<TestProtocol> {
  revision = 0
  readonly players: Map<string, string>
  readonly actions: string[]
  private host = ''
  private inputs = 0
  private readonly away = new Set<string>()

  constructor({ players, actions }: TestProtocol['save'] = { players: [], actions: [] }) {
    this.players = new Map(players)
    this.actions = [...actions]
  }

  step(): void {}

  add(id: string, name: string): boolean {
    if (this.players.size >= SEATS) return false
    this.players.set(id, name)
    this.revision++
    return true
  }

  has(id: string): boolean {
    return this.players.has(id)
  }

  nameOf(id: string): string | undefined {
    return this.players.get(id)
  }

  disconnect(id: string): void {
    this.away.add(id)
  }

  reconnect(id: string): void {
    this.away.delete(id)
  }

  holdPlacesBut(id: string): void {
    this.players.forEach((_, other) => other !== id && this.away.add(other))
  }

  claimHost(id: string): void {
    this.host = id
  }

  setInput(): void {
    this.inputs++
  }

  act(id: string, action: string): void {
    this.actions.push(`${id}:${action}`)
    this.revision++
  }

  snapshotFor(id: string): Snapshot {
    return { selfId: id, players: [...this.players.keys()], inputs: this.inputs, actions: [...this.actions] }
  }

  successor(): string | null {
    return [...this.players.keys()].find((id) => id !== this.host && !this.away.has(id)) ?? null
  }

  hearing(): Map<string, Map<string, number>> {
    return new Map()
  }

  save(): TestProtocol['save'] {
    return { players: [...this.players], actions: [...this.actions] }
  }
}

const factory = { create: () => new TestGame(), restore: (save: TestProtocol['save']) => new TestGame(save) }

type Start = Arrival | { replica: Replica<TestProtocol>; selfId: string } | null

class TestSession extends PeerSession<TestProtocol, TestGame> {
  state: SessionState<Snapshot> = { snapshot: null, error: null }
  saved: { replica: Replica<TestProtocol>; selfId: string } | null = null

  constructor(hub: LocalHub<TestProtocol>, peer: string, arrival: Arrival, start: Start) {
    super(hub.connect(peer), arrival, start, {
      factory,
      persist: (replica, selfId) => (this.saved = structuredClone({ replica, selfId })),
    })
    this.subscribe((state) => (this.state = state))
  }
}

const desk: Arrival = { name: 'Desk', token: 'desk', seatless: true }
const ann: Arrival = { name: 'Ann', token: 'ann' }
const bob: Arrival = { name: 'Bob', token: 'bob' }

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)

describe('a host without a seat', () => {
  let open: TestSession[] = []

  const table = (hub: LocalHub<TestProtocol>) => {
    const seat = (peer: string, arrival: Arrival, start: Start = null) => {
      const session = new TestSession(hub, peer, arrival, start)
      open.push(session)
      return session
    }
    return seat
  }

  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => {
    open.forEach((session) => session.leave())
    open = []
    vi.useRealTimers()
  })

  it('runs the game without a place, and gets a snapshot of its own', async () => {
    const seat = table(new LocalHub())
    const host = seat('desk', desk, desk)
    const guest = seat('ann', ann)
    await wait(500)
    expect(host.state.snapshot).toMatchObject({ selfId: 'host', players: ['player-1'] })
    expect(guest.state.snapshot?.players).toEqual(['player-1'])
    host.act('start')
    host.sendInput(1)
    await wait(500)
    expect(host.state.snapshot).toMatchObject({ actions: [], inputs: 0 })
  })

  it('comes back after a migration as a guest without a place, even in a full game', async () => {
    const hub = new LocalHub<TestProtocol>()
    const seat = table(hub)
    seat('desk', desk, desk)
    const first = seat('ann', ann)
    await wait(200)
    seat('bob', bob)
    await wait(1000)
    hub.disconnect('desk')
    await wait(HOST_GRACE_MS + 1000)
    expect(first.hosting).toBe(true)

    const back = seat('desk-2', desk)
    await wait(1000)
    expect(back.hosting).toBe(false)
    expect(back.state).toMatchObject({ error: null, snapshot: { selfId: 'host', players: ['player-1', 'player-2'] } })
    back.act('kill')
    back.sendInput(1)
    await wait(500)
    expect(first.state.snapshot).toMatchObject({ actions: [], inputs: 0, players: ['player-1', 'player-2'] })
  })

  it('becomes a guest without a place when its own connection returns after a takeover', async () => {
    const hub = new LocalHub<TestProtocol>()
    const seat = table(hub)
    const host = seat('desk', desk, desk)
    const guest = seat('ann', ann)
    await wait(1000)
    hub.disconnect('desk')
    await wait(HOST_GRACE_MS + 1000)
    hub.reconnect('desk')
    await wait(1000)
    expect([host.hosting, guest.hosting]).toEqual([false, true])
    expect(host.state.snapshot).toMatchObject({ selfId: 'host', players: ['player-1'] })
  })

  it('resumes its saved game without taking a place', async () => {
    const seat = table(new LocalHub())
    const host = seat('desk', desk, desk)
    seat('ann', ann)
    await wait(1000)
    const resumed = table(new LocalHub())('desk', desk, host.saved)
    await wait(500)
    expect(resumed.hosting).toBe(true)
    expect(resumed.state.snapshot).toMatchObject({ selfId: 'host', players: ['player-1'] })
    resumed.act('kill')
    await wait(200)
    expect(resumed.state.snapshot?.actions).toEqual([])
  })

  it('leaves a host with a place as before', async () => {
    const seat = table(new LocalHub())
    const host = seat('ann', ann, ann)
    const guest = seat('bob', bob)
    await wait(500)
    host.act('hello')
    guest.act('hi')
    await wait(500)
    expect(host.state.snapshot).toMatchObject({ players: ['host', 'player-1'], actions: ['host:hello', 'player-1:hi'] })
  })
})
