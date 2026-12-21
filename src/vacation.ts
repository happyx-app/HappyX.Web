// Vacations: days without the survey or the game, which don't count against participation or the
// streak. People set their own on «My evolution», as many as they need, each in every server or
// only in some, with a note for those servers' admins. Whoever manages a server can set some for
// a member there, in case they forgot.

import * as api from './api'
import { combobox, memberOption, optionChip, type Option } from './access'
import { h } from './dom'
import { showSaveError } from './errors'
import { addDays, todayIn } from './periods'
import { formatDay, formatRange, lang, t, type Key } from './i18n'

// The API's limits, checked here first so the message is in the reader's language.
export const maxVacationDays = 90
const maxLeadDays = 365
export const maxVacationNote = 80

const localToday = () => todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone)

// vacationProblem says what is wrong with the dates, or null when the API will take them. Days
// are YYYY-MM-DD, so comparing the strings compares the dates. A vacation that already started
// keeps its first day, so only its last one is checked against today.
export function vacationProblem(from: string, to: string, today: string): Key | null {
  if (!from || !to) return 'vacation.error.missing'
  if (to < from) return 'vacation.error.order'
  if (to < today) return 'vacation.error.past'
  if (addDays(from, maxVacationDays - 1) < to) return 'vacation.error.long'
  if (addDays(today, maxLeadDays) < from) return 'vacation.error.far'
  return null
}

// started reports whether its first day is before today: then only its last day and its note
// change.
export const started = (v: { from: string }, today: string) => v.from < today

const range = (v: { from: string; to: string }) => formatRange(v.from, v.to)

const longDay = (day: string) => formatDay(day, { day: 'numeric', month: 'short', year: 'numeric' })

const dayFirst = () => {
  const parts = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }).formatToParts(new Date(2027, 1, 5)).map((p) => p.type)
  return parts.indexOf('day') < parts.indexOf('month')
}

// vacationDates are a vacation's days inside a sentence, written as the bot writes them: «del 1 al
// 5 feb 2027», «del 30 ene al 5 feb 2027», «del 22 dic 2026 al 6 ene 2027».
export function vacationDates(v: { from: string; to: string }): string {
  if (v.from === v.to) return t('vacation.dates.one', { date: longDay(v.from) })
  const sameYear = v.from.slice(0, 4) === v.to.slice(0, 4)
  // «del 1 al 5 feb» only where the day goes before the month; English keeps «Feb 1».
  const sameMonth = sameYear && v.from.slice(5, 7) === v.to.slice(5, 7) && dayFirst()
  const from = sameMonth ? formatDay(v.from, { day: 'numeric' }) : sameYear ? formatDay(v.from, { day: 'numeric', month: 'short' }) : longDay(v.from)
  return t('vacation.dates', { from, to: longDay(v.to) })
}

// joinNames joins names as the language does: «A, B y C».
export function joinNames(names: string[]): string {
  return new Intl.ListFormat(lang, { style: 'long', type: 'conjunction' }).format(names)
}

// vacationWhere is where it applies: «Todos tus servidores», «Solo Equipo Lumen».
export function vacationWhere(v: api.Vacation): string {
  return v.everywhere ? t('vacation.where.all') : t('vacation.where.some', { servers: joinNames(v.guilds.map((g) => g.name)) })
}

// vacationWhereInline is vacationWhere inside a sentence: «todos tus servidores».
export function vacationWhereInline(v: api.Vacation): string {
  return v.everywhere ? t('vacation.where.all.inline') : t('vacation.where.some.inline', { servers: joinNames(v.guilds.map((g) => g.name)) })
}

// vacationMeta is what goes under a vacation's days: where, its note and who set it.
export function vacationMeta(v: api.Vacation): string {
  const parts = [vacationWhere(v)]
  if (v.note) parts.push(`«${v.note}»`)
  if (v.set_by_admin) parts.push(v.set_by_name ? t('vacation.setBy', { name: v.set_by_name }) : t('vacation.setBy.anon'))
  return parts.join(' · ')
}

// The two dates and their limits. The browser's own date picker, so nothing is typed freely. A
// vacation that started shows its first day as text.
function dateFields(prefix: string, today: string, value?: { from: string; to: string }, fixedFrom = false, short = false) {
  const fromLabel = t(short ? 'vacation.from.short' : 'vacation.from')
  const toLabel = t(short ? 'vacation.to.short' : 'vacation.to')
  const from = h('input', { id: `${prefix}-from`, type: 'date', class: 'date-input', value: value?.from ?? '' })
  const to = h('input', { id: `${prefix}-to`, type: 'date', class: 'date-input', min: today, value: value?.to ?? '' })
  from.max = addDays(today, maxLeadDays)
  // The last day follows the first: picking a first day sets the earliest last day.
  from.addEventListener('change', () => {
    to.min = from.value && from.value > today ? from.value : today
    if (from.value && (!to.value || to.value < from.value)) to.value = from.value
  })
  const first = fixedFrom
    ? h(
        'div',
        { class: 'field' },
        h('span', { class: 'field-label' }, fromLabel),
        h('p', {}, longDay(value!.from)),
        h('span', { class: 'muted small' }, t('vacation.started')),
      )
    : h('div', { class: 'field' }, h('label', { for: from.id }, fromLabel), from)
  const row = h('div', { class: 'field-row vacation-dates' }, first, h('div', { class: 'field' }, h('label', { for: to.id }, toLabel), to))
  return { from, to, row }
}

// actionButton is a row's «Change» or «Remove», named with what it acts on.
function actionButton(label: string, name: string, run: () => void) {
  const b = h('button', { class: 'btn btn-ghost small', type: 'button', 'aria-label': name }, label)
  b.addEventListener('click', run)
  return b
}

// --- «My evolution» ---

// myVacationCard lists the user's vacations, their own and the ones admins set for them, and lets
// them add, change or remove theirs, and remove the admins' ones.
export function myVacationCard(onLoggedOut: () => void): HTMLElement {
  const card = h(
    'section',
    { class: 'card settings vacation', 'aria-labelledby': 'vacation-title', 'aria-busy': 'true' },
    h('h2', { id: 'vacation-title' }, t('vacation.title')),
    h('p', { class: 'muted small' }, t('access.loading')),
  )
  // After a reload, where the focus goes: the add button, or the row just saved.
  let focusAfter: (() => HTMLElement | null) | null = null
  // One status line for the card's whole life, so screen readers announce what it says.
  const status = h('p', { class: 'small vacation-status', role: 'status' })
  const load: Reload = (then, after = {}) =>
    api.myVacations().then(
      (v) => {
        card.removeAttribute('aria-busy')
        const view = new MyVacations(card, v, load, onLoggedOut, status)
        view.render(after.said)
        const el = (then ?? focusAfter)?.()
        focusAfter = null
        el?.focus()
        // Back to the period that ran into the one just changed, as it was typed.
        if (after.resume) view.resume(after.resume)
      },
      (err) => {
        if (err instanceof api.Unauthorized) return onLoggedOut()
        card.removeAttribute('aria-busy')
        card.replaceChildren(h('h2', { id: 'vacation-title' }, t('vacation.title')), h('p', { class: 'error small' }, t('error.generic')))
      },
    )
  load()
  return card
}

// What to go back to after changing the period another one clashed with: the editor (0 adding, or
// an id) and what was typed in it.
type Resume = { id: number; draft: api.VacationInput | null }

// After a reload: what to say under the list, and the editor to open again.
type Reload = (then?: () => HTMLElement | null, after?: { said?: string; resume?: Resume }) => void

// covers reports whether a already takes every day and server of b: then b adds nothing.
export function covers(a: api.Vacation, b: api.VacationInput): boolean {
  if (b.from < a.from || a.to < b.to) return false
  if (a.everywhere) return true
  return !b.everywhere && b.discord_guild_ids.every((id) => a.guilds.some((g) => g.discord_guild_id === id))
}

// MyVacations draws the card: the list, and the editor open below it (to add) or in place of a row
// (to change).
class MyVacations {
  // null: no editor; 0: adding; an id: changing that one.
  private editing: number | null = null
  // A clash the last save ran into, marked in the list.
  private clash: api.Vacation | null = null
  private draft: api.VacationInput | null = null
  // Set while changing the period a save clashed with, to go back to the one being saved.
  private back: Resume | null = null
  private readonly today = localToday()

  constructor(
    private readonly card: HTMLElement,
    private readonly v: api.MyVacations,
    private readonly reload: Reload,
    private readonly onLoggedOut: () => void,
    // Says what the last action did, or why it failed, under the list.
    private readonly status: HTMLElement,
  ) {}

  private own = () => this.v.vacations.filter((x) => !x.set_by_admin)

  render(said?: string) {
    const full = this.own().length >= this.v.max
    const list = this.v.vacations.length
      ? h('ul', { class: 'grant-list vacation-list' }, ...this.v.vacations.map((x) => (this.editing === x.id ? h('li', { class: 'vacation-row-edit' }, this.editor(x)) : this.row(x))))
      : h('p', {}, t('vacation.empty'))
    // While a period is being changed in the list, adding waits.
    let foot: HTMLElement | null = null
    if (this.editing === 0) {
      foot = this.editor(null)
    } else if (this.editing === null) {
      const add = h('button', { class: 'btn vacation-add', type: 'button', id: 'vacation-add', disabled: full, 'aria-describedby': full ? 'vacation-full' : undefined }, t('vacation.add'))
      add.addEventListener('click', () => this.open(0))
      foot = full ? h('div', { class: 'form-actions' }, add, h('p', { class: 'muted small', id: 'vacation-full' }, t('vacation.full', { max: this.v.max }))) : add
    }
    this.card.replaceChildren(h('h2', { id: 'vacation-title' }, t('vacation.title')), h('p', { class: 'muted small' }, t('vacation.help')), list, this.status, ...(foot ? [foot] : []))
    if (said !== undefined) {
      this.status.className = 'small vacation-status muted'
      this.status.textContent = said
    }
  }

  // inside reports whether the period being added is all in the one it clashed with.
  private inside(): boolean {
    return this.clash !== null && this.editing === 0 && this.draft !== null && covers(this.clash, this.draft)
  }

  // resume opens again the editor a clash interrupted, with what was typed in it.
  resume(r: Resume) {
    this.open(r.id, r.draft, true)
  }

  // open shows the editor, to add (0) or to change id, and puts the focus in it.
  // keepSaid keeps what the last save said, when going back to the editor it interrupted.
  private open(id: number, draft: api.VacationInput | null = null, keepSaid = false) {
    this.editing = id
    this.draft = draft
    if (!keepSaid) this.status.textContent = ''
    this.render()
    this.card.querySelector<HTMLElement>('.vacation-editor input:not([disabled])')?.focus()
  }

  private close() {
    const id = this.editing
    this.editing = null
    this.clash = null
    this.draft = null
    const back = this.back
    this.back = null
    if (back) return this.open(back.id, back.draft)
    this.render()
    const to = id ? this.card.querySelector<HTMLElement>(`[data-vacation="${id}"] button`) : this.card.querySelector<HTMLElement>('#vacation-add')
    to?.focus()
  }

  private row(x: api.Vacation): HTMLElement {
    const clash = this.clash?.id === x.id && !this.inside()
    const dates = vacationDates(x)
    const actions = h('div', { class: 'vacation-actions' })
    if (!x.set_by_admin) actions.append(actionButton(t('vacation.change'), t('vacation.changeNamed', { dates }), () => this.open(x.id)))
    const remove = actionButton(t('vacation.remove'), t('vacation.removeNamed', { dates }), () => this.remove(x, remove))
    actions.append(remove)
    return h(
      'li',
      { class: `grant vacation-row${clash ? ' clash' : ''}`, 'data-vacation': String(x.id) },
      h('div', { class: 'vacation-when' }, h('strong', {}, range(x)), h('span', { class: 'vacation-meta' }, vacationMeta(x), clash ? ' · ' : null, clash ? h('span', { class: 'error' }, t('vacation.clash')) : null)),
      actions,
    )
  }

  private async remove(x: api.Vacation, button: HTMLButtonElement) {
    button.disabled = true
    this.status.textContent = ''
    try {
      await api.deleteMyVacation(x.id)
    } catch (err) {
      if (err instanceof api.Unauthorized) return this.onLoggedOut()
      if (!(err instanceof api.NotFound)) {
        button.disabled = false
        this.status.className = 'small vacation-status error'
        showSaveError(this.status, err)
        return
      }
    }
    this.reload(() => this.card.querySelector<HTMLElement>('#vacation-add'), { said: t('vacation.removed', { dates: vacationDates(x) }) })
  }

  // editor adds a vacation (x null) or changes x. One that started keeps its first day and its
  // servers.
  private editor(x: api.Vacation | null): HTMLElement {
    const key = x ? `edit-${x.id}` : 'new'
    const isStarted = x !== null && started(x, this.today)
    const draft = this.draft
    const value = draft ?? (x ? { from: x.from, to: x.to, everywhere: x.everywhere, discord_guild_ids: x.guilds.map((g) => g.discord_guild_id), note: x.note } : null)
    const fields = dateFields(`vacation-${key}`, this.today, value ?? undefined, isStarted)
    const guilds = this.v.guilds

    // Where: every server, or some of them, which only shows once «Only in some» is picked.
    let where: HTMLElement | null = null
    const radios: HTMLInputElement[] = []
    const checks: HTMLInputElement[] = []
    if (isStarted) {
      where = h('div', { class: 'field' }, h('span', { class: 'field-label' }, t('vacation.where')), h('p', {}, vacationWhere(x!)))
    } else if (guilds.length > 1) {
      const everywhere = value ? value.everywhere : true
      const radio = (v: string, label: Key, checked: boolean, hint?: Key) => {
        const r = h('input', { type: 'radio', name: `vacation-where-${key}`, value: v, checked })
        radios.push(r)
        const text = hint ? h('span', { class: 'radio-text' }, t(label), h('span', { class: 'radio-hint' }, t(hint))) : t(label)
        return h('label', { class: 'radio' }, r, text)
      }
      const picked = new Set(value && !value.everywhere ? value.discord_guild_ids : [])
      const boxes = guilds.map((g) => {
        const c = h('input', { type: 'checkbox', name: `vacation-guild-${key}`, value: g.discord_guild_id, checked: picked.has(g.discord_guild_id) })
        checks.push(c)
        return h('label', { class: 'radio' }, c, g.name)
      })
      where = h(
        'fieldset',
        { class: 'field vacation-where' },
        h('legend', {}, t('vacation.where')),
        h('div', { class: 'radios stacked' }, radio('all', 'vacation.where.everywhere', everywhere, 'vacation.where.later'), radio('some', 'vacation.where.pick', !everywhere)),
        h('fieldset', { class: 'vacation-servers' }, h('legend', { class: 'sr-only' }, t('vacation.servers')), ...boxes),
      )
    }
    const someServers = () => radios.find((r) => r.value === 'some')?.checked ?? false
    const pickedIDs = () => checks.filter((c) => c.checked).map((c) => c.value)

    // The note, and whose admins see it.
    const note = h('input', {
      id: `vacation-${key}-note`,
      type: 'text',
      maxlength: maxVacationNote,
      autocomplete: 'off',
      placeholder: t('vacation.note.placeholder'),
      value: value?.note ?? '',
      'aria-describedby': `vacation-${key}-note-who`,
    })
    const who = h('span', { class: 'muted small', id: `vacation-${key}-note-who` })
    const counter = h('span', { class: 'muted small counter', 'aria-hidden': 'true' })
    const paintNote = () => {
      let names: string[]
      if (isStarted) names = x!.everywhere ? guilds.map((g) => g.name) : x!.guilds.map((g) => g.name)
      else if (someServers()) names = guilds.filter((g) => pickedIDs().includes(g.discord_guild_id)).map((g) => g.name)
      else names = guilds.map((g) => g.name)
      who.textContent = names.length ? t('vacation.note.who', { servers: joinNames(names) }) : t('vacation.note.pick')
      counter.textContent = `${note.value.length}/${maxVacationNote}`
    }

    const error = h('div', { class: 'vacation-error', id: `vacation-${key}-error`, role: 'alert' })
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, t('vacation.save'))
    const cancel = h('button', { class: 'btn', type: 'button' }, t('vacation.cancel'))
    cancel.addEventListener('click', () => this.close())

    const input = (): api.VacationInput => {
      if (isStarted) return { from: x!.from, to: fields.to.value, everywhere: x!.everywhere, discord_guild_ids: x!.guilds.map((g) => g.discord_guild_id), note: note.value.trim() }
      const some = someServers()
      // With one server to pick from, where it applies stays: everywhere for a new one.
      const keep = guilds.length <= 1 && x !== null
      return {
        from: fields.from.value,
        to: fields.to.value,
        everywhere: keep ? x!.everywhere : !some,
        discord_guild_ids: keep ? x!.guilds.map((g) => g.discord_guild_id) : some ? pickedIDs() : [],
        note: note.value.trim(),
      }
    }
    const dirty = () => {
      const now = input()
      const was = x ? { from: x.from, to: x.to, note: x.note } : { from: '', to: '', note: '' }
      return now.from !== was.from || now.to !== was.to || now.note !== was.note || (!isStarted && (radios.some((r) => r.checked !== r.defaultChecked) || checks.some((c) => c.checked !== c.defaultChecked)))
    }
    const datesInvalid = (on: boolean) => {
      for (const f of [fields.from, fields.to]) {
        if (on) {
          f.setAttribute('aria-invalid', 'true')
          f.setAttribute('aria-describedby', error.id)
        } else {
          f.removeAttribute('aria-invalid')
          f.removeAttribute('aria-describedby')
        }
      }
    }
    const fail = (text: string, action?: HTMLElement | null) => {
      const p = h('p', { class: 'small error' }, text)
      if (action) error.replaceChildren(p, action)
      else error.replaceChildren(p)
    }
    // The clash the last save ran into: marked in the list, with a way to change that one.
    const clash = this.clash
    // A new one whose days are all in that one adds nothing: said as a note, nothing to fix.
    if (clash && this.inside()) {
      error.replaceChildren(h('p', { class: 'small muted' }, t('vacation.overlaps.inside', { dates: vacationDates(clash), where: vacationWhereInline(clash) })))
    } else if (clash) {
      const other = h('button', { class: 'btn btn-ghost small', type: 'button' }, t('vacation.overlaps.edit', { date: formatDay(clash.from) }))
      other.addEventListener('click', () => {
        const back = { id: this.editing!, draft: this.draft }
        this.clash = null
        this.open(clash.id)
        this.back = back
      })
      // Only what this form can change: the last day of one that started, the dates with one server.
      const how: Key = isStarted ? 'vacation.overlaps.last' : guilds.length > 1 ? 'vacation.overlaps' : 'vacation.overlaps.dates'
      fail(t(how, { dates: vacationDates(clash), where: vacationWhereInline(clash) }), clash.set_by_admin ? null : other)
      datesInvalid(true)
    }
    const changed = () => {
      save.dataset.dirty = String(dirty())
      paintNote()
    }

    const form = h(
      'form',
      { class: 'vacation-editor', novalidate: true, 'aria-labelledby': `vacation-${key}-title` },
      h('h3', { id: `vacation-${key}-title` }, t(x ? 'vacation.edit' : 'vacation.new')),
      fields.row,
      error,
      where,
      h(
        'div',
        { class: 'field' },
        h('label', { for: note.id }, t('vacation.note'), ' ', h('span', { class: 'muted' }, t('vacation.optional'))),
        note,
        h('div', { class: 'field-foot' }, who, counter),
      ),
      h('div', { class: 'form-actions' }, save, cancel),
    )
    form.addEventListener('input', changed)
    form.addEventListener('change', changed)
    form.addEventListener('submit', async (e) => {
      e.preventDefault()
      const v = input()
      const problem = vacationProblem(v.from, v.to, this.today)
      if (problem) {
        datesInvalid(true)
        fail(t(isStarted && problem === 'vacation.error.past' ? 'vacation.error.past.started' : problem, { max: maxVacationDays }))
        return
      }
      if (!v.everywhere && v.discord_guild_ids.length === 0) {
        datesInvalid(false)
        fail(t('vacation.error.servers'))
        checks[0]?.focus()
        return
      }
      datesInvalid(false)
      error.replaceChildren()
      save.disabled = true
      try {
        const saved = x ? await api.changeMyVacation(x.id, v) : await api.addMyVacation(v)
        this.editing = null
        this.draft = null
        this.clash = null
        save.dataset.dirty = 'false'
        this.reload(() => this.card.querySelector<HTMLElement>(`[data-vacation="${saved.id}"] button`), { said: t('vacation.saved', { dates: vacationDates(saved) }), resume: this.back ?? undefined })
      } catch (err) {
        save.disabled = false
        if (err instanceof api.Unauthorized) return this.onLoggedOut()
        const clash = api.vacationClash(err)
        if (clash) {
          // Drawn again with what was typed, the clash marked in the list and said in the form.
          this.clash = clash
          this.draft = v
          this.render()
          this.card.querySelector<HTMLElement>('.vacation-editor input[type=date]:not([disabled])')?.focus()
          return
        }
        const max = api.vacationLimit(err)
        if (max !== null) return fail(t('vacation.full', { max }))
        const kept = api.vacationKept(err)
        if (kept !== null) return fail(t('vacation.kept', { kept }))
        const status = h('p', { class: 'small' })
        showSaveError(status, err)
        error.replaceChildren(status)
      }
    })
    paintNote()
    save.dataset.dirty = String(this.draft !== null)
    return form
  }
}

// --- Settings, for admins ---

// guildVacationsCard lists the vacations that apply in the server, with their notes, and lets an
// admin add some for someone who forgot, and change or remove the ones set here. A member's own
// only they can change.
export function guildVacationsCard(g: api.Guild, onLoggedOut: () => void): HTMLElement {
  const card = h(
    'section',
    { class: 'card settings vacation', 'aria-labelledby': 'guild-vacation-title', 'aria-busy': 'true' },
    h('h2', { id: 'guild-vacation-title' }, t('vacation.title')),
    h('p', { class: 'muted small' }, t('access.loading')),
  )
  // One status line for the card's whole life, so screen readers announce what it says.
  const status = h('p', { class: 'small vacation-status', role: 'status' })
  const load: Reload = (then, after = {}) =>
    api.guildVacations(g.discord_guild_id).then(
      (v) => {
        card.removeAttribute('aria-busy')
        card.replaceChildren(...guildVacationsForm(g, v, load, onLoggedOut, status))
        status.className = 'small vacation-status muted'
        status.textContent = after.said ?? ''
        then?.()?.focus()
      },
      (err) => {
        if (err instanceof api.Unauthorized) return onLoggedOut()
        card.removeAttribute('aria-busy')
        card.replaceChildren(h('h2', { id: 'guild-vacation-title' }, t('vacation.title')), h('p', { class: 'error small' }, t('error.generic')))
      },
    )
  load()
  return card
}

// guildVacationMeta is what goes beside a member's vacation: its note and who set it.
export function guildVacationMeta(x: api.GuildVacation): string {
  const by = x.set_by_you ? t('vacation.byYou') : x.set_here ? (x.set_by_name ? t('vacation.byAdmin', { name: x.set_by_name }) : t('vacation.byAnAdmin')) : t('vacation.byThem')
  return x.note ? `«${x.note}» · ${by}` : by
}

function guildVacationsForm(g: api.Guild, v: api.GuildVacations, reload: Reload, onLoggedOut: () => void, listStatus: HTMLElement): HTMLElement[] {
  const today = todayIn(g.timezone)
  const members: Option[] = v.members.map(memberOption)
  const byID = new Map(members.map((o) => [o.id, o]))
  let picked: Option | undefined
  const status = h('p', { class: 'small', role: 'status' })
  const failed = (to: HTMLElement, err: unknown) => {
    if (err instanceof api.Unauthorized) return onLoggedOut()
    const clash = api.vacationClash(err)
    if (clash) {
      to.className = 'small error'
      to.textContent = t('vacation.admin.overlaps', { dates: vacationDates(clash) })
      return
    }
    const max = api.vacationLimit(err)
    if (max !== null) {
      to.className = 'small error'
      to.textContent = t('vacation.admin.full', { max })
      return
    }
    const kept = api.vacationKept(err)
    if (kept !== null) {
      to.className = 'small error'
      to.textContent = t('vacation.admin.kept', { kept })
      return
    }
    showSaveError(to, err)
  }
  const list = h('ul', { class: 'grant-list vacation-list' })
  // While one is being changed, the rest of the card waits.
  const waiting = (on: boolean) => {
    form.inert = on
    for (const a of list.querySelectorAll<HTMLElement>('.vacation-row .vacation-actions')) a.inert = on
  }
  const focusAdd = () => document.getElementById('vacation-member')

  // A row, or its editor while one set here is being changed.
  const row = (x: api.GuildVacation): HTMLElement => {
    const name = api.shownName(x)
    const dates = vacationDates(x)
    const who = optionChip(byID.get(x.discord_user_id) ?? memberOption(x))
    const actions = h('div', { class: 'vacation-actions' })
    const remove = actionButton(t('vacation.remove'), t('vacation.removeFor', { name, dates }), async () => {
      remove.disabled = true
      listStatus.textContent = ''
      try {
        await api.deleteGuildVacation(g.discord_guild_id, x.id)
      } catch (err) {
        if (!(err instanceof api.NotFound)) {
          remove.disabled = false
          return failed(listStatus, err)
        }
      }
      reload(focusAdd)
    })
    const li = h(
      'li',
      { class: 'grant vacation-row', 'data-vacation': String(x.id) },
      h('div', { class: 'vacation-when' }, who, h('span', { class: 'vacation-meta' }, h('span', { class: 'date' }, range(x)), ` · ${guildVacationMeta(x)}`)),
      actions,
    )
    if (!x.set_here) return li
    actions.append(
      actionButton(t('vacation.change'), t('vacation.changeFor', { name, dates }), () => {
        listStatus.textContent = ''
        const edit = h('li', { class: 'vacation-row-edit' }, editor(x, li))
        li.replaceWith(edit)
        waiting(true)
        edit.querySelector<HTMLElement>('input')?.focus()
      }),
      remove,
    )
    return li
  }

  // editor changes the days of one set here; once started, only its last day.
  const editor = (x: api.GuildVacation, back: HTMLElement): HTMLElement => {
    const isStarted = started(x, today)
    const fields = dateFields(`guild-vacation-${x.id}`, today, x, isStarted, true)
    const error = h('p', { class: 'small', role: 'alert' })
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, t('vacation.save'))
    const cancel = h('button', { class: 'btn', type: 'button' }, t('vacation.cancel'))
    const edit = h(
      'form',
      { class: 'vacation-editor', novalidate: true, 'aria-labelledby': `guild-vacation-${x.id}-title` },
      h('h3', { id: `guild-vacation-${x.id}-title` }, t('vacation.edit.for', { name: api.shownName(x) })),
      fields.row,
      error,
      h('div', { class: 'form-actions' }, save, cancel),
    )
    cancel.addEventListener('click', () => {
      edit.closest('li')?.replaceWith(back)
      waiting(false)
      back.querySelector<HTMLElement>('button')?.focus()
    })
    edit.addEventListener('change', () => (save.dataset.dirty = String(fields.to.value !== x.to || (!isStarted && fields.from.value !== x.from))))
    edit.addEventListener('submit', async (e) => {
      e.preventDefault()
      const from = isStarted ? x.from : fields.from.value
      const problem = vacationProblem(from, fields.to.value, today)
      if (problem) {
        error.className = 'small error'
        error.textContent = t(isStarted && problem === 'vacation.error.past' ? 'vacation.error.past.started' : problem, { max: maxVacationDays })
        return
      }
      save.disabled = true
      try {
        await api.changeGuildVacation(g.discord_guild_id, x.id, from, fields.to.value)
        save.dataset.dirty = 'false'
        reload(() => document.querySelector<HTMLElement>(`[data-vacation="${x.id}"] button`), { said: t('vacation.admin.changed', { name: api.shownName(x), dates: vacationDates({ from, to: fields.to.value }) }) })
      } catch (err) {
        save.disabled = false
        failed(error, err)
      }
    })
    return edit
  }
  list.append(...v.vacations.map(row))

  const fields = dateFields('guild-vacation', today, undefined, false, true)
  const add = h('button', { class: 'btn btn-primary', type: 'submit' }, t('vacation.add'))
  const picker = combobox({
    id: 'vacation-member',
    label: t('vacation.member'),
    placeholder: t('vacation.member.placeholder'),
    options: () => members,
    selected: () => picked,
    onPick: (o) => {
      picked = o
      status.textContent = ''
    },
    noMatch: t('vacation.member.noMatch'),
  })
  const form = h(
    'form',
    { class: 'vacation-form', novalidate: true },
    h('div', { class: 'field' }, h('label', { for: 'vacation-member' }, t('vacation.member')), picker),
    fields.row,
    h('div', { class: 'form-actions' }, add, status),
  )
  // Only half-filled forms count as unsaved changes.
  const dirty = () => String(Boolean(picked || fields.from.value || fields.to.value))
  for (const el of [fields.from, fields.to]) el.addEventListener('change', () => (add.dataset.dirty = dirty()))
  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const problem = picked ? vacationProblem(fields.from.value, fields.to.value, today) : 'vacation.error.member'
    if (problem) {
      status.className = 'small error'
      status.textContent = t(problem, { max: maxVacationDays })
      return
    }
    add.disabled = true
    status.className = 'small muted'
    status.textContent = t('settings.saving')
    try {
      const saved = await api.addGuildVacation(g.discord_guild_id, picked!.id, fields.from.value, fields.to.value)
      add.dataset.dirty = 'false'
      reload(() => document.querySelector<HTMLElement>(`[data-vacation="${saved.id}"] button`) ?? focusAdd(), { said: t('vacation.admin.added', { name: picked!.label, dates: vacationDates(saved) }) })
    } catch (err) {
      add.disabled = false
      failed(status, err)
    }
  })

  return [
    h('h2', { id: 'guild-vacation-title' }, t('vacation.title')),
    h('p', { class: 'muted small' }, t('vacation.admin.help')),
    v.vacations.length ? list : h('p', { class: 'muted small' }, t('vacation.none')),
    listStatus,
    form,
  ]
}
