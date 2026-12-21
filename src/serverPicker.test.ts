import { describe, expect, it } from 'vitest'
import type { Guild } from './api'
import { canTurnOnGame, current, guildOf, pickTarget, servers, teamLink, type Server } from './serverPicker'

const guild = (id: string, name: string, access?: Guild['access']) => ({ discord_guild_id: id, name, access }) as Guild

describe('servers', () => {
  it('lists panels first, then member servers, then game-only ones, each once', () => {
    const list = servers({
      guilds: [guild('1', 'Norte', 'owner'), guild('2', 'Pixel', 'view'), guild('3', 'Club')],
      member_guilds: [{ discord_guild_id: '4', name: 'Sur' }, { discord_guild_id: '1', name: 'Norte' }],
      games: [{ discord_guild_id: '4', name: 'Sur' }, { discord_guild_id: '5', name: 'Juegos' }, { discord_guild_id: '1', name: 'Norte' }],
    })
    expect(list.map((s) => [s.id, s.role, s.team, s.game, s.settings])).toEqual([
      ['1', 'admin', true, true, true],
      ['2', 'view', true, false, true],
      // An older API leaves access out: the user owns it.
      ['3', 'admin', true, false, true],
      ['4', 'member', false, true, false],
      ['5', 'member', false, true, false],
    ])
  })
  it('works with an API that sends no member servers', () => {
    expect(servers({ guilds: [], games: [] })).toEqual([])
  })
})

describe('guildOf', () => {
  it('reads the server from its pages only', () => {
    expect(guildOf('/g/123')).toBe('123')
    expect(guildOf('/g/123/settings')).toBe('123')
    expect(guildOf('/game/123')).toBe('123')
    expect(guildOf('/me')).toBeNull()
    expect(guildOf('')).toBeNull()
    expect(guildOf('/games')).toBeNull()
  })
})

const s = (id: string, more: Partial<Server> = {}): Server => ({ id, name: id, role: 'admin', team: true, game: true, settings: true, gamesEnabled: true, ...more })

describe('current', () => {
  const list = [s('1'), s('2'), s('3')]
  it('is the server on screen, else the last one seen, else the first', () => {
    expect(current(list, '2', '3')?.id).toBe('2')
    expect(current(list, null, '3')?.id).toBe('3')
    expect(current(list, null, 'gone')?.id).toBe('1')
    expect(current(list, '9', null)?.id).toBe('1')
    expect(current([], null, null)).toBeNull()
  })
})

describe('pickTarget', () => {
  it('keeps the same page when the other server has it', () => {
    expect(pickTarget(s('1'), 'settings')).toBe('#/g/1/settings')
    expect(pickTarget(s('1'), 'game')).toBe('#/game/1')
    expect(pickTarget(s('1'), 'team', 'last-week')).toBe('#/g/1?p=last-week')
  })
  it('falls back to Team, or to the game where there is no Team', () => {
    expect(pickTarget(s('1', { settings: false }), 'settings')).toBe('#/g/1')
    expect(pickTarget(s('1', { game: false }), 'game')).toBe('#/g/1')
    expect(pickTarget(s('1'), 'me')).toBe('#/g/1')
    expect(pickTarget(s('1', { team: false, settings: false }), null)).toBe('#/game/1')
  })
})

describe('teamLink', () => {
  it('adds the period last chosen', () => {
    expect(teamLink('1')).toBe('#/g/1')
    expect(teamLink('1', 'this-month')).toBe('#/g/1?p=this-month')
  })
})

describe('canTurnOnGame', () => {
  it('is only for an admin of a server with the game off', () => {
    expect(canTurnOnGame(s('1'))).toBe(false)
    expect(canTurnOnGame(s('1', { game: false, gamesEnabled: false }))).toBe(true)
    expect(canTurnOnGame(s('1', { game: false, gamesEnabled: false, role: 'view' }))).toBe(false)
    // On, but the user's roles don't play: nothing for them to turn on.
    expect(canTurnOnGame(s('1', { game: false, gamesEnabled: true }))).toBe(false)
    expect(canTurnOnGame(s('1', { game: false, gamesEnabled: null, role: 'member' }))).toBe(false)
  })
})
