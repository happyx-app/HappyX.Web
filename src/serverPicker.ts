// What the top bar's server picker shows: the servers to pick from, which one is current, and
// where each of the bar's links goes. Kept apart from the DOM so it can be tested.

import type { Me } from './api'

// How the user takes part in a server: they administer it (change its settings), can only look
// at its panel, or are a member without the panel.
export type Role = 'admin' | 'view' | 'member'

export interface Server {
  id: string
  name: string
  role: Role
  // Whether it has each page: «Team» (its panel; for a member who doesn't play, the member page
  // with the team canvas, else the game is their page there),
  // «Who's who?» and its settings (read only for who can only look, as the panel's link was).
  team: boolean
  game: boolean
  settings: boolean
  // Whether «Who's who?» is on in the server: known only where the user sees its settings.
  gamesEnabled: boolean | null
}

// The bar's spots: the current server's pages (settings only via the panel), and the user's own.
export type Spot = 'team' | 'game' | 'settings' | 'me'

// Every server the user is in, each once: the ones with a panel first, then those where they are
// a member, then those where they only play.
export function servers(m: Pick<Me, 'guilds' | 'games' | 'member_guilds'>): Server[] {
  const games = new Set(m.games.map((g) => g.discord_guild_id))
  const list: Server[] = m.guilds.map((g) => ({
    id: g.discord_guild_id, name: g.name, role: g.access === 'view' ? 'view' : 'admin', team: true, game: games.has(g.discord_guild_id), settings: true, gamesEnabled: g.games_enabled,
  }))
  const seen = new Set(list.map((s) => s.id))
  for (const g of m.member_guilds ?? []) {
    if (seen.has(g.discord_guild_id)) continue
    seen.add(g.discord_guild_id)
    list.push({ id: g.discord_guild_id, name: g.name, role: 'member', team: !games.has(g.discord_guild_id), game: games.has(g.discord_guild_id), settings: false, gamesEnabled: null })
  }
  for (const g of m.games) {
    if (seen.has(g.discord_guild_id)) continue
    seen.add(g.discord_guild_id)
    list.push({ id: g.discord_guild_id, name: g.name, role: 'member', team: false, game: true, settings: false, gamesEnabled: true })
  }
  return list
}

// The server a route path is about («/g/1», «/g/1/settings», «/game/1»), if any.
export function guildOf(path: string): string | null {
  return path.match(/^\/(?:g|game)\/(\d+)(?:\/settings)?$/)?.[1] ?? null
}

// The server the bar is set to: the one on screen, else the last one seen, else the first.
export function current(list: Server[], shown: string | null, remembered: string | null): Server | null {
  return list.find((s) => s.id === shown) ?? list.find((s) => s.id === remembered) ?? list[0] ?? null
}

// Where a server's link in the picker goes: the same page in the other server when it has it, so
// switching keeps the reader where they are; else its «Team», else its game.
export function pickTarget(s: Server, spot: Spot | null, period?: string): string {
  if (spot === 'settings' && s.settings) return `#/g/${s.id}/settings`
  if (spot === 'game' && s.game) return `#/game/${s.id}`
  return s.team ? teamLink(s.id, period) : `#/game/${s.id}`
}

// «Team» goes back to the period last chosen there.
export const teamLink = (id: string, period?: string) => `#/g/${id}${period ? `?p=${encodeURIComponent(period)}` : ''}`

// Why «Who's who?» isn't open to the user in a server: it is off there (and whether they can turn
// it on), or it is on but they don't play (their roles), or we can't tell.
export type GameOff = 'offCanManage' | 'off' | 'notPlaying' | 'unknown'
export function gameOff(s: Server, canManage: boolean): GameOff | null {
  if (s.game) return null
  if (s.gamesEnabled === false) return canManage ? 'offCanManage' : 'off'
  if (s.gamesEnabled === true) return 'notPlaying'
  return 'unknown'
}
