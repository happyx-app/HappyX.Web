import { expect, it } from 'vitest'
import type { GuildVacation, Vacation } from './api'
import { covers, guildVacationMeta, started, vacationDates, vacationMeta, vacationProblem, vacationWhereInline } from './vacation'

it('takes dates the API takes', () => {
  const today = '2026-11-06'
  expect(vacationProblem('2026-11-06', '2026-11-06', today)).toBeNull()
  expect(vacationProblem('2026-11-01', '2026-11-10', today)).toBeNull() // already started
  expect(vacationProblem('2026-12-22', '2027-01-06', today)).toBeNull()
  expect(vacationProblem('2026-11-06', '2027-02-03', today)).toBeNull() // 90 days
})

it('says what is wrong with the dates', () => {
  const today = '2026-11-06'
  expect(vacationProblem('', '2026-11-10', today)).toBe('vacation.error.missing')
  expect(vacationProblem('2026-11-10', '2026-11-09', today)).toBe('vacation.error.order')
  expect(vacationProblem('2026-11-01', '2026-11-05', today)).toBe('vacation.error.past')
  expect(vacationProblem('2026-11-06', '2027-02-04', today)).toBe('vacation.error.long') // 91 days
  expect(vacationProblem('2027-11-08', '2027-11-09', today)).toBe('vacation.error.far')
})

const own: Vacation = { id: 1, from: '2026-12-22', to: '2027-01-06', everywhere: true, guilds: [], note: 'Christmas!', set_by_admin: false }

it('says where a vacation applies, its note and who set it', () => {
  expect(vacationMeta(own)).toBe('All your servers · «Christmas!»')
  const some = { ...own, everywhere: false, guilds: [{ discord_guild_id: '1', name: 'Lumen' }, { discord_guild_id: '2', name: 'Games' }], note: '' }
  expect(vacationMeta(some)).toBe('Only Lumen and Games')
  expect(vacationWhereInline(some)).toBe('only Lumen and Games')
  expect(vacationMeta({ ...some, guilds: some.guilds.slice(1), set_by_admin: true, set_by_name: 'alex' })).toBe('Only Games · set by alex')
  expect(vacationMeta({ ...own, note: '', set_by_admin: true })).toBe('All your servers · set by an admin')
})

it('writes the days inside a sentence', () => {
  expect(vacationDates(own)).toBe('from Dec 22, 2026 to Jan 6, 2027')
  expect(vacationDates({ from: '2026-12-09', to: '2026-12-09' })).toBe('on Dec 9, 2026')
  // Same month or year: said once, at the end, as the bot does.
  expect(vacationDates({ from: '2027-02-01', to: '2027-02-05' })).toBe('from Feb 1 to Feb 5, 2027')
  expect(vacationDates({ from: '2027-01-30', to: '2027-02-05' })).toBe('from Jan 30 to Feb 5, 2027')
})

it('tells who set a member’s vacation, for admins', () => {
  const x: GuildVacation = { id: 1, discord_user_id: '1', username: 'ana', from: '2026-12-09', to: '2026-12-10', note: '', set_here: true, set_by_you: true }
  expect(guildVacationMeta(x)).toBe('set by you')
  expect(guildVacationMeta({ ...x, set_by_you: false, set_by_name: 'alex' })).toBe('set by alex')
  expect(guildVacationMeta({ ...x, set_here: false, set_by_you: false, note: 'Congress' })).toBe('«Congress» · set by themselves')
})

it('knows when a vacation has started', () => {
  expect(started({ from: '2026-11-05' }, '2026-11-06')).toBe(true)
  expect(started({ from: '2026-11-06' }, '2026-11-06')).toBe(false)
})

it('knows when a new vacation adds nothing to one', () => {
  const add = (from: string, to: string, ids: string[] = []) => ({ from, to, everywhere: ids.length === 0, discord_guild_ids: ids, note: '' })
  expect(covers(own, add('2027-01-02', '2027-01-04'))).toBe(true)
  expect(covers(own, add('2027-01-02', '2027-01-08'))).toBe(false)
  const some = { ...own, everywhere: false, guilds: [{ discord_guild_id: 'g1', name: 'Lumen' }] }
  expect(covers(some, add('2027-01-02', '2027-01-04', ['g1']))).toBe(true)
  expect(covers(some, add('2027-01-02', '2027-01-04'))).toBe(false)
  expect(covers(some, add('2027-01-02', '2027-01-04', ['g1', 'g2']))).toBe(false)
})
