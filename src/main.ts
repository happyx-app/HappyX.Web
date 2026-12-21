import './style.css'
import * as api from './api'
import { answers, distributionChart, lineChart, trendChart, trendTable, weeklyStats, type ChartEvent, type Series } from './charts'
import { eventDialog, eventList } from './events'
import { h } from './dom'
import * as icons from './icons'
import { formatDay, formatNumber, formatRange, lang, weekdayPlural, languages, moodEmoji, moodLabel, setLanguage, t } from './i18n'
import { hasYearData, monthStarts, moodStep, toYear, type Year, type YearDay } from './yearGrid'
import { evolutionPeriods, evolutionRange, gameTotals, isEvolutionPeriod, latestMessages, seriesColor, share, toPoints, type EvolutionPeriod } from './evolution'
import { addDays, defaultPreset, isPreset, presets, rangeFor, todayIn, type Preset } from './periods'
import { comparable, delta, extremeDays, isNewGuild, filterMessages, highestWeekday, lowestWeekday, moodFilters, nextReportDay, nextSurveyDay, participationRate, previousRange, tone, weekdayAverages, type MoodFilter, type WeekdayStat } from './insights'
import { botLanguages, dangerZone, daysLabel, safeAnonymityThreshold, settingsForm, surveyMessageCard, thresholdOf } from './settings'
import { accessCard } from './access'
import { surveyRolesCard } from './surveyRoles'
import { guildVacationsCard, myVacationCard } from './vacation'
import { gamePage } from './game'
import { guildExport, privacyPage } from './privacy'
import { policyPage } from './policy'
import { termsPage } from './terms'
import { onThemeChange, savedTheme, setTheme, type ThemeChoice } from './theme'
import { crossFade, hideBarOnScroll, loadPolyfills, setTitle, toggletip } from './platform'
import logoURL from './logo.svg'
import panelEnLight from './landing/panel-en-light.jpg'
import panelEnDark from './landing/panel-en-dark.jpg'
import panelEsLight from './landing/panel-es-light.jpg'
import panelEsDark from './landing/panel-es-dark.jpg'
import panelEnLightPhone from './landing/panel-en-light-movil.jpg'
import panelEnDarkPhone from './landing/panel-en-dark-movil.jpg'
import panelEsLightPhone from './landing/panel-es-light-movil.jpg'
import panelEsDarkPhone from './landing/panel-es-dark-movil.jpg'
import reportEn from './landing/report-en.jpg'
import reportEs from './landing/report-es.jpg'
import * as survey from './surveyMessage'
import { confetti } from './confetti'
import { face, react } from './face'
import { reloadCanvas, showCanvas } from './canvas'
import * as picker from './serverPicker'

// Routes live in the hash so nginx only has to serve index.html:
//   #/                       servers (or my evolution for someone who manages none); the landing page when logged out
//   #/servers                every server the user is in (the picker's «All servers»)
//   #/about                  the landing page
//   #/g/<guildID>?p=<preset> one server's dashboard
//   #/g/<guildID>/settings   its settings
//   #/me?p=<period>&g=<id>   my own answers, optionally one server only
//   #/games                  servers where I can play «Who's who?»
//   #/game/<guildID>         the game in one server (the bot links here)
//   #/privacy                the user's own data: download or erase it
//   #/privacy-policy         the privacy policy, public (the URL given to Discord)
//   #/terms                  the terms of service, public (also given to Discord)
// /demo serves the same app on a made-up server, without logging in (see api.isDemo).

const app = document.getElementById('app')!
document.documentElement.lang = lang
loadPolyfills()
hideBarOnScroll()
// The route path last drawn («/g/123»), without the query. A new path is a new page; the same
// path with another query («?p=last-week») is the same page showing other data.
let shownPath: string | null = null
if (api.isDemo) document.title = `HappyX · ${t('demo.label')}`
let me: api.Me | null = null

// The public legal pages, by route.
const legal: Record<string, () => HTMLElement[]> = { '/privacy-policy': policyPage, '/terms': termsPage }

async function route() {
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?')
  try {
    me ??= await api.me()
    me.games ??= []
    me.member_guilds ??= []
    me.paused_guilds ??= []
  } catch (err) {
    showCanvas(null)
    // The legal pages are public, and must stay readable even if the API is down.
    if (legal[path]) return renderLegal(null, legal[path]())
    if (err instanceof api.Unauthorized && !api.isDemo) {
      const ask = signInReason(path)
      return ask ? renderSignIn(path, ask) : renderLanding(null)
    }
    return renderError(err)
  }
  // A server's pages share its team canvas, behind them.
  showCanvas(path.match(/^\/(?:g|game)\/(\d+)(?:\/settings)?$/)?.[1] ?? null)
  if (legal[path]) return renderLegal(me, legal[path]())
  // The demo's made-up admin has no landing page or personal data of their own.
  if (api.isDemo && (path === '/about' || path === '/privacy')) return location.replace('#/')
  if (path === '/about') return renderLanding(me)
  const gameID = path.match(/^\/game\/(\d+)$/)?.[1]
  // ?history (from «My evolution») scrolls to the past rounds.
  if (gameID) return renderGame(me, gameID, new URLSearchParams(query).has('history'))
  if (path === '/games') {
    if (me.games.length === 1) return location.replace(`#/game/${me.games[0].discord_guild_id}`)
    return renderGames(me)
  }
  if (path === '/privacy') return renderPrivacy(me)
  // Every server, always: «All servers» in the picker. #/ instead picks a start page.
  if (path === '/servers') return renderGuilds(me)
  const settingsID = path.match(/^\/g\/(\d+)\/settings$/)?.[1]
  if (settingsID) return renderSettings(me, settingsID, new URLSearchParams(query).get('f'))
  const guildID = path.match(/^\/g\/(\d+)$/)?.[1]
  if (guildID) {
    const q = new URLSearchParams(query)
    const p = q.get('p')
    const g = me.guilds.find((x) => x.discord_guild_id === guildID)
    // Right after «Add to Discord», the bot may not have registered the server yet.
    if (!g && q.get('added') === '1' && !api.isDemo) return renderConnecting(me, guildID)
    if (g && q.has('added')) return location.replace(`#/g/${guildID}`)
    return renderGuild(me, guildID, isPreset(p) ? p : g ? defaultPreset(g.report_frequency, todayIn(g.timezone)) : 'last-30', isPreset(p))
  }
  if (path === '/me' || (path === '' && me.guilds.length === 0)) {
    const q = new URLSearchParams(query)
    const p = q.get('p')
    return renderMe(me, isEvolutionPeriod(p) ? p : 'month', q.get('g'))
  }
  // With one server, the list would be a single card: go straight to it. «Servers» links to #/.
  if (me.guilds.length === 1 && (path === '' || path === '/')) {
    location.replace(`#/g/${me.guilds[0].discord_guild_id}`)
    return
  }
  renderGuilds(me)
}

// Draws a page. The promise settles once the new content is in the document (with a view
// transition that is a moment later, so work on the new page's elements waits for it), with
// false if a newer page was asked for in the meantime and this one was never drawn.
let pages = 0
function page(...children: (Node | null)[]): Promise<boolean> {
  const mine = ++pages
  const nodes = children.filter((c): c is Node => c !== null)
  // The section each top bar marks, as this page wants it: applied when the page is drawn, so a
  // kept bar doesn't change ahead of the page it belongs to.
  const marks = nodes.flatMap((n) => (n instanceof HTMLElement ? (n.matches('.topbar') ? [n] : [...n.querySelectorAll<HTMLElement>('.topbar')]) : []))
    .map((bar) => [bar, sectionOf.get(bar) ?? 'none'] as const)
  // In the demo the notice stays on top, together with the top bar.
  if (api.isDemo && nodes[0] instanceof HTMLElement && nodes[0].classList.contains('topbar')) {
    const top = nodes[0]
    nodes[0] = top.parentElement?.classList.contains('demo-head') ? top.parentElement : h('div', { class: 'demo-head' }, demoBanner(), top)
  }
  if (me && !api.isDemo) nodes.push(footer())
  const path = location.hash.replace(/^#/, '').split('?')[0]
  const first = shownPath === null
  const newPage = !first && path !== shownPath
  shownPath = path
  let drawn = false
  const update = () => {
    // Pages are drawn in the order they were asked for, and only the latest one at all: a page
    // still waiting for its fade when a newer one comes is dropped, never drawn over it.
    if (mine !== pages) return
    drawn = true
    mount([...skipLink(nodes), ...nodes], !newPage && !first)
    for (const [bar, section] of marks) markSection(bar, section)
    stickUnderTopbar()
    // From now on, scrolling belongs to the history entry whose page is drawn (another period of
    // the same page is an entry of its own too).
    drawnKey = entryKey()
    if (newPage) {
      // Back or forward to a page seen before: where the reader left it. A link: the top.
      window.scrollTo(0, scrollOf.get(drawnKey) ?? 0)
      // «accessibility»: after moving to another page, focus starts at its heading. A caller that
      // has a better place (a control a link pointed at) moves it there once the promise settles.
      const h1 = app.querySelector<HTMLElement>('main h1')
      if (h1) {
        h1.tabIndex = -1
        h1.focus({ preventScroll: true })
      }
    }
    setTitle(app.querySelector('main h1')?.textContent)
  }
  // The first page just appears. Every later one, a new page or new data on the same page
  // (another period), cross-fades in as a whole.
  if (first) {
    update()
    return Promise.resolve(drawn)
  }
  return crossFade(update).then(() => drawn)
}

// Each history entry gets a key of its own (two entries can share a URL), and the scroll position
// is remembered per key, so back and forward return to where the reader was.
const scrollOf = new Map<string, number>()
// The entry whose page is on screen: scrolling belongs to it, not to an entry whose page is
// still loading.
let drawnKey: string | null = null
function entryKey(): string {
  const state = history.state as { key?: string } | null
  if (state?.key) return state.key
  const key = crypto.randomUUID()
  history.replaceState({ ...state, key }, '')
  return key
}
history.scrollRestoration = 'manual'
addEventListener('scroll', () => drawnKey && scrollOf.set(drawnKey, scrollY), { passive: true })

// Shell parts (the top bar, the footer) that a render hands back unchanged are already on the
// page: they stay where they are and only the rest is replaced. Nothing in them is rebuilt, so
// they don't flash, and the logo, an open menu and focus inside them are left alone.
function mount(nodes: Node[], keepFocus: boolean) {
  // On the same page, focus on a link that the new content draws again (a period, a filter)
  // moves to the new copy of that link instead of falling back to the start of the page.
  const was = keepFocus && document.activeElement instanceof HTMLAnchorElement && app.contains(document.activeElement) ? document.activeElement.getAttribute('href') : null
  for (const child of [...app.childNodes]) if (!nodes.includes(child)) child.remove()
  let at: ChildNode | null = app.firstChild
  for (const n of nodes) {
    if (n === at) at = at.nextSibling
    else app.insertBefore(n, at)
  }
  if (was !== null && !app.contains(document.activeElement)) {
    app.querySelector<HTMLElement>(`a[href="${CSS.escape(was)}"]`)?.focus({ preventScroll: true })
  }
}

// A shell part already on the page with the same key is handed back as it is; otherwise it is
// built. The key holds everything the part shows, so an equal key means an identical part.
function shell<T extends HTMLElement>(key: string, build: () => T): T {
  for (const el of app.querySelectorAll<T>('[data-shell]')) if (el.dataset.shell === key) return el
  const el = build()
  el.dataset.shell = key
  return el
}

// The first Tab stop jumps past the top bar to the page's main content. It moves focus by hand:
// the hash belongs to the router.
function skipLink(nodes: Node[]): HTMLElement[] {
  const main = nodes.map((n) => (n instanceof HTMLElement ? n.closest('main') ?? n.querySelector('main') : null)).find((m) => m)
  if (!main) return []
  main.tabIndex = -1
  return [
    h('a', { class: 'skip-link', href: '#', onclick: (e: Event) => { e.preventDefault(); main.focus() } }, t('nav.skip')),
  ]
}

// The demo's notice: what this is, and how to get it for real.
function demoBanner() {
  return h(
    'div',
    { class: 'demo-banner', role: 'note' },
    h(
      'p',
      {},
      h('span', { class: 'demo-badge' }, t('demo.label')),
      h('span', {}, h('strong', {}, t('demo.title')), ' ', h('span', { class: 'demo-more' }, t('demo.body'))),
    ),
    h(
      'div',
      { class: 'demo-actions' },
      h('a', { class: 'btn btn-sun', href: api.inviteURL }, discordLogo(), t('landing.add')),
      h('a', { class: 'demo-home', href: '/' }, t('demo.home')),
    ),
  )
}

const footer = () =>
  shell('footer', () =>
    h(
      'footer',
      { class: 'footer' },
      h('span', { class: 'footer-links' }, h('a', { href: '#/privacy-policy' }, t('nav.privacy')), h('a', { href: '#/terms' }, t('nav.terms')), h('a', { href: '#/privacy' }, t('privacy.title'))),
    ),
  )

// The landing page's footer, also under the privacy policy when nobody is logged in.
// The language picker lives here, not in the top bar: «content-first-noise-reduction» keeps the
// bar to one compact row, and the page already follows the browser's language.
const landingFooter = () =>
  shell('landing-footer', () =>
    h('footer', { class: 'landing-footer muted small' }, brand('footer'), h('span', { class: 'footer-links' }, h('a', { href: '#/privacy-policy' }, t('nav.privacy')), h('a', { href: '#/terms' }, t('nav.terms')), h('span', {}, '© ', new Date().getFullYear())), languageField()),
  )

// The top bar of the public pages when nobody is signed in: the logo, and the language or a
// sign-in button.
const publicHeader = (kind: 'language' | 'login') =>
  shell(`public-${kind}`, () =>
    h(
      'header',
      { class: 'topbar' },
      brand(),
      h('div', { class: 'user' }, kind === 'language' ? languageField() : h('a', { class: 'btn btn-outline btn-compact', href: api.loginURL }, t('landing.login'))),
    ),
  )

// A labelled language picker (a visible <label>, not just aria-label).
function languageField() {
  return h(
    'label',
    { class: 'lang-field' },
    h('span', { class: 'lang-field-name' }, t('nav.language')),
    h(
      'select',
      { class: 'lang-picker', onchange: (e: Event) => setLanguage((e.target as HTMLSelectElement).value) },
      ...languages.map(([code, name]) => h('option', { value: code, selected: code === lang }, name)),
    ),
  )
}

// «dark-mode-toggle»: no persistent toggle in the bar. In the account menu (a settings surface),
// three explicit choices; «System» says what the system is using right now.
const systemDark = matchMedia('(prefers-color-scheme: dark)')
const systemNow = () => t('theme.system.now', { mode: t(systemDark.matches ? 'theme.dark' : 'theme.light').toLocaleLowerCase(lang) })

// The chosen radio is checked and carries autofocus: opening the account menu puts focus on it,
// the first thing to act on in the menu.
function markTheme(choice: ThemeChoice) {
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
    r.checked = r.value === choice
    r.autofocus = r.checked
  }
}

function themeField() {
  const now = savedTheme()
  const option = (value: ThemeChoice, label: string) =>
    h('label', { class: 'choice' }, h('input', {
      type: 'radio', name: 'theme', value, checked: value === now, autofocus: value === now,
      onchange: () => {
        markTheme(value)
        void crossFade(() => setTheme(value))
      },
    }), h('span', { class: value === 'system' ? 'theme-system-now' : undefined }, label))
  return h('fieldset', { class: 'theme-field' }, h('legend', {}, t('theme.label')), option('system', systemNow()), option('light', t('theme.light')), option('dark', t('theme.dark')))
}

// Once for the whole app, not per menu: the radios follow a choice made in another tab, and
// «System» says what the system uses right now.
onThemeChange(markTheme)
systemDark.addEventListener('change', () => {
  for (const el of document.querySelectorAll('.theme-system-now')) el.textContent = systemNow()
})

// Clicking the logo makes it stick its tongue out, also while it takes you home (not in the demo,
// where it leaves for the real site: on a phone «Back to HappyX» doesn't fit).
const brand = (slot = 'header') =>
  h(
    'a',
    api.isDemo
      ? { class: 'brand', href: '/', 'aria-label': t('demo.home') }
      : { class: 'brand', href: '#/', onclick: () => react('tongue') },
    face('brand-mark', slot),
    h('span', { class: 'brand-text' }, 'HappyX'),
    // On a phone the demo's notice has no room for «Back to HappyX», so the logo says it.
    api.isDemo ? h('span', { class: 'demo-back', 'aria-hidden': 'true' }, t('demo.home')) : null,
  )

type Section = 'me' | 'servers' | 'games' | 'privacy' | 'none'

// The signed-in top bar: the logo, the server picker, the current server's pages and the user's
// own, and the account. It is the same bar on every page, so it is built once and kept (see
// shell); a page only moves the «you are here» mark and points it at its server.
function header(m: api.Me, active: Section = 'servers') {
  const list = picker.servers(m)
  const key = JSON.stringify(['header', m.user.discord_user_id, m.user.username, m.user.avatar, list])
  const bar = shell(key, () => buildHeader(m, list))
  sectionOf.set(bar, active)
  return bar
}

// The «you are here» mark of a signed-in top bar; page() moves it when it draws the page.
const sectionOf = new WeakMap<HTMLElement, Section>()
const markOf = new WeakMap<HTMLElement, (spot: picker.Spot | null, guild: string | null) => void>()
function markSection(bar: HTMLElement, active: Section) {
  const path = location.hash.replace(/^#/, '').split('?')[0]
  const guild = picker.guildOf(path)
  const spot: picker.Spot | null = active === 'me' ? 'me' : path.startsWith('/game/') ? 'game' : path.endsWith('/settings') ? 'settings' : guild ? 'team' : null
  markOf.get(bar)?.(spot, guild)
}

// Reads the user's servers again and swaps the top bar on the page for one built from them (a
// setting changed what the bar shows). The page itself stays as it is.
async function refreshBar() {
  let fresh: api.Me
  try {
    fresh = await api.me()
  } catch {
    return // The bar catches up on the next page.
  }
  fresh.games ??= []
  fresh.member_guilds ??= []
  fresh.paused_guilds ??= []
  me = fresh
  const old = app.querySelector<HTMLElement>('header.topbar[data-shell]')
  if (!old) return
  const bar = header(fresh, sectionOf.get(old))
  if (bar === old) return
  old.replaceWith(bar)
  markSection(bar, sectionOf.get(bar) ?? 'none')
  stickUnderTopbar()
}

// The server last on screen, so pages that aren't about one (My evolution) keep the bar on it,
// also after a reload. Storage may be blocked: the bar then starts on the first server.
const serverKey = 'happyx.server'
function rememberedServer(): string | null {
  try {
    return localStorage.getItem(serverKey)
  } catch {
    return null
  }
}
function rememberServer(id: string) {
  try {
    localStorage.setItem(serverKey, id)
  } catch {
    // Not remembered: nothing else depends on it.
  }
}

// Light dismiss covers clicks and Esc, not Tab: leaving a popover with the keyboard closes it too,
// so focus never sits on something it covers. Focus going to its own button is not leaving.
function closeOnLeave(e: Event) {
  const pop = e.currentTarget as HTMLElement
  const to = (e as FocusEvent).relatedTarget as Node | null
  if (to && !pop.contains(to) && !(to instanceof Element && to.matches(`[popovertarget="${pop.id}"]`))) pop.hidePopover()
}

function buildHeader(m: api.Me, list: picker.Server[]) {
  const u = m.user
  const initial = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?'
  const role = (sv: picker.Server) => t(`picker.role.${sv.role}`)
  // Some networks block Discord's image server: show the name's initial instead of a broken image.
  const avatar: HTMLElement = h('img', {
    class: 'avatar',
    alt: '',
    src: api.avatarURL(u.discord_user_id, u.avatar),
    onerror: () => avatar.replaceWith(h('span', { class: 'avatar avatar-initial', 'aria-hidden': 'true' }, initial(u.username))),
  })

  // The picker: the current server, and a popover with every server (each opens the same page
  // there) and the list of all of them. With one server it is just its name.
  const name = h('strong', {})
  const sub = h('span', {})
  const icon = h('span', { class: 'srv-icon', 'aria-hidden': 'true' })
  const menuList = h('ul', { role: 'list', 'aria-label': t('guilds.title') })
  const menu = list.length > 1
    ? h('div', { id: 'server-menu', class: 'srv-menu', popover: 'auto' }, menuList)
    : null
  const pick = menu ? h('button', { class: 'srv-btn', type: 'button', popovertarget: 'server-menu' }, icon, h('span', { class: 'srv-text' }, name, sub), icons.chevronsUpDown()) : null
  const pickerBox = list.length
    // Focus leaving the picker (its button or its list) closes the list, also with Shift+Tab.
    ? h('div', { class: 'srv', onfocusout: (e: Event) => { const to = (e as FocusEvent).relatedTarget as Node | null; if (to && !(e.currentTarget as HTMLElement).contains(to)) menu?.hidePopover() } }, pick ?? h('div', { class: 'srv-btn srv-only' }, icon, h('span', { class: 'srv-text' }, name, sub)), menu)
    : null

  const team = h('a', { href: '#/', class: 'nav-link' }, t('nav.team'))
  const game = h('a', { href: '#/', class: 'nav-link' }, t('game.title'))
  // The game where it isn't open to the user: greyed out, and hovering, focusing or tapping it
  // says why («interest-triggered-tooltips»: a toggletip, so touch and keyboard reach it too).
  // A hint popover, as toggletip's, so hovering it doesn't close an open menu; it holds the link
  // to turn the game on, and closes when focus leaves it.
  const offText = h('p', {}, t('game.off'))
  const offLink = h('a', { href: '#/', class: 'tip-link' }, t('game.off.turnOn'))
  const offTip = h('div', { id: 'game-off-tip', popover: 'hint', class: 'tip tip-off', onfocusout: closeOnLeave, onclick: (e: Event) => (e.target as Element).closest('a') && offTip.hidePopover() }, offText, offLink)
  const gameOff = h('button', {
    type: 'button', class: 'nav-link nav-off', 'aria-disabled': 'true',
    interestfor: 'game-off-tip', popovertarget: 'game-off-tip',
  }, icons.lock(), t('game.title'))
  // The user's own page: on the right, by the account, apart from the links that follow the picker.
  const meLink = h('a', { href: '#/me', class: 'nav-link me-link' }, icons.trendingUp(), h('span', { class: 'me-label' }, t('nav.me')))

  const bar = h(
    'header',
    { class: 'topbar' },
    h(
      'div',
      { class: 'topbar-left' },
      brand(),
      pickerBox,
      h('nav', { class: 'nav', 'aria-label': t('nav.main') }, list.length ? team : null, list.length ? game : null, list.length ? gameOff : null, list.length ? offTip : null),
    ),
    // «content-first-noise-reduction»: theme, language and log out go in a popover behind the
    // account button instead of four controls in the bar. popovertarget gives click, Enter, Esc
    // and light dismiss with no script; the button is the popover's anchor.
    h(
      'div',
      { class: 'user' },
      h('nav', { class: 'nav nav-you', 'aria-label': t('nav.you') }, meLink),
      h('button', { class: 'account-btn', type: 'button', popovertarget: 'account-menu', 'aria-label': t('account.button', { name: u.username }) }, avatar, h('span', { class: 'user-name' }, u.username), icons.chevron()),
      // A non-modal dialog shown as a popover: the button opens and closes it, Esc and a click
      // outside close it, and focus moves into it (to the radio with autofocus).
      h(
        'dialog',
        { id: 'account-menu', class: 'account-menu', popover: 'auto', 'aria-labelledby': 'account-who', onfocusout: closeOnLeave },
        h('p', { class: 'account-who' }, h('strong', { id: 'account-who' }, u.username), h('span', { class: 'muted small' }, t('account.via'))),
        themeField(),
        languageField(),
        api.isDemo
          ? null
          : h(
              'div',
              { class: 'account-actions' },
              // «Your data» was only in the footer: here too, by the account it belongs to.
              h('a', { href: '#/privacy', class: 'btn btn-ghost account-action', onclick: () => document.getElementById('account-menu')?.hidePopover() }, icons.database(), t('account.data')),
              h('button', {
                class: 'btn btn-ghost account-action', type: 'button',
                onclick: async (e: Event) => {
                  // One log out, however many clicks; if it fails, say so and allow another try.
                  const out = e.currentTarget as HTMLButtonElement
                  const said = out.nextElementSibling as HTMLElement
                  out.disabled = true
                  said.textContent = ''
                  try {
                    await api.logout()
                  } catch {
                    out.disabled = false
                    said.textContent = t('account.logout.failed')
                    return
                  }
                  me = null
                  location.hash = ''
                  route()
                },
              }, icons.logout(), t('account.logout')),
              h('p', { class: 'small error account-said', role: 'status' }),
            ),
      ),
    ),
  )

  markOf.set(bar, (spot, shown) => {
    if (shown && list.some((sv) => sv.id === shown)) rememberServer(shown)
    const cur = picker.current(list, shown, rememberedServer())
    if (cur) {
      name.textContent = cur.name
      // On a page about all servers (My evolution) the picker only says where it would take you.
      sub.textContent = shown === cur.id ? role(cur) : t('picker.last')
      icon.textContent = initial(cur.name)
      pick?.setAttribute('aria-label', t('picker.pick', { name: cur.name }))
      team.hidden = !cur.team
      team.href = picker.teamLink(cur.id, periodOf.get(cur.id))
      game.href = `#/game/${cur.id}`
      game.hidden = !cur.game
      // Greyed only for who can turn it on, with the link to do it; for everyone else it isn't
      // shown (Joan, 2026-12-21).
      gameOff.hidden = !picker.canTurnOnGame(cur)
      offLink.href = `#/g/${cur.id}/settings?f=games`
    }
    // The page's link is marked only while it shows the bar's server.
    const links: [picker.Spot, HTMLAnchorElement][] = [['team', team], ['game', game], ['me', meLink]]
    for (const [key, a] of links) {
      const on = key === spot && (spot === 'me' || shown === cur?.id)
      a.classList.toggle('nav-on', on)
      if (on) a.setAttribute('aria-current', 'page')
      else a.removeAttribute('aria-current')
    }
    menuList.replaceChildren(
      ...list.map((sv) =>
        h(
          'li',
          {},
          h('a', { href: picker.pickTarget(sv, spot, periodOf.get(sv.id)), ...(sv === cur ? { 'aria-current': 'true' } : {}), onclick: () => menu?.hidePopover() },
            h('span', { class: 'srv-icon', 'aria-hidden': 'true' }, initial(sv.name)), h('span', { class: 'srv-text' }, h('strong', {}, sv.name), h('span', {}, role(sv))), sv === cur ? icons.check() : null),
        ),
      ),
      h('li', { class: 'srv-all' }, h('a', { href: '#/servers', onclick: () => menu?.hidePopover() }, t('picker.all'))),
    )
  })
  return bar
}

const shots: Record<string, string> = { 'en-light': panelEnLight, 'en-dark': panelEnDark, 'es-light': panelEsLight, 'es-dark': panelEsDark }
const phoneShots: Record<string, string> = { 'en-light': panelEnLightPhone, 'en-dark': panelEnDarkPhone, 'es-light': panelEsLightPhone, 'es-dark': panelEsDarkPhone }

// The public landing page: what HappyX is, with buttons to add the bot and to log in. A logged-in
// user reaches it at #/about, where "Log in" becomes "Open dashboard".
function renderLanding(m: api.Me | null) {
  if (!m) me = null // logged out, or the session is gone
  const failed = new URLSearchParams(location.search).get('login') === 'failed'
  if (failed) history.replaceState(null, '', location.pathname + location.hash)
  const add = () => h('a', { class: 'btn btn-discord', href: api.inviteURL }, discordLogo(), t('landing.add'))
  const demo = () => h('a', { class: 'btn btn-outline', href: '/demo' }, t('landing.demo'))
  // Someone without any dashboard goes to «My evolution», and the button says so.
  const enter = (cls = 'btn btn-outline') =>
    !m
      ? h('a', { class: cls, href: api.loginURL }, t('landing.login'))
      : m.guilds.length
        ? h('a', { class: cls, href: '#/' }, t('landing.dashboard'))
        : h('a', { class: cls, href: '#/me' }, t('nav.me'))
  // «card»: an <article> with a heading and one paragraph, nothing else.
  const feature = (title: string, body: string) => h('li', {}, h('article', { class: 'feature' }, h('h3', {}, title), h('p', { class: 'secondary' }, body)))
  // A real capture of the demo dashboard, in the page's language and theme.
  const shotLang = lang === 'es' ? 'es' : 'en'
  const shot = (theme: 'light' | 'dark') =>
    h(
      'picture',
      { class: `shot-${theme}` },
      h('source', { media: '(max-width: 600px)', srcset: phoneShots[`${shotLang}-${theme}`], width: 780, height: 1500 }),
      h('img', { src: shots[`${shotLang}-${theme}`], alt: theme === 'light' ? t('landing.shot.alt') : '', width: 2400, height: 1500, loading: 'lazy', decoding: 'async' }),
    )
  page(
    m ? shell(`landing-${m.guilds.length ? 'dashboard' : 'me'}`, () => h('header', { class: 'topbar' }, brand(), h('div', { class: 'user' }, enter('btn btn-outline btn-compact')))) : publicHeader('login'),
    h(
      'main',
      { class: 'landing' },
      h(
        'section',
        { class: 'hero' },
        h(
          'div',
          { class: 'hero-text' },
          h('h1', {}, ...marked(t('landing.title'))),
          h('p', { class: 'lead secondary' }, t('landing.body')),
          failed ? h('p', { class: 'alert', role: 'alert' }, t('landing.failed')) : null,
          h('div', { class: 'actions' }, add(), demo()),
        ),
        h('div', { class: 'hero-art' }, surveyMock()),
      ),
      h(
        'section',
        { class: 'landing-section' },
        h('h2', {}, t('landing.shot.title')),
        h('figure', { class: 'shot' }, h('div', { class: 'shot-frame' }, shot('light'), shot('dark')), h('figcaption', {}, t('landing.shot.caption'))),
      ),
      // The report image exactly as the bot draws it, for the demo's made-up week.
      h(
        'section',
        { class: 'landing-section report-shot' },
        h('div', {}, h('h2', {}, t('landing.report.title')), h('p', { class: 'secondary' }, t('landing.report.body'))),
        h('figure', { class: 'report-figure' }, h('img', { src: lang === 'es' ? reportEs : reportEn, alt: t('landing.report.alt'), width: 1200, height: 1234, loading: 'lazy', decoding: 'async' })),
      ),
      h(
        'section',
        { class: 'landing-section' },
        h('h2', {}, t('landing.features.title')),
        h(
          'ul',
          { class: 'feature-list' },
          feature(t('landing.f.kudos.title'), t('landing.f.kudos.body')),
          feature(t('landing.f.game.title'), t('landing.f.game.body')),
          feature(t('landing.f.web.title'), t('landing.f.web.body')),
          feature(t('landing.f.settings.title'), t('landing.f.settings.body')),
        ),
      ),
      h(
        'section',
        { class: 'landing-section' },
        h('h2', {}, t('landing.privacy.title')),
        h(
          'ul',
          { class: 'checks privacy' },
          ...(['landing.privacy.1', 'landing.privacy.2', 'landing.privacy.3', 'landing.privacy.4'] as const).map((k) => h('li', {}, t(k))),
        ),
      ),
      h(
        'section',
        { class: 'cta' },
        h('h2', {}, t('landing.cta.title')),
        h('p', { class: 'secondary' }, t('landing.cta.body')),
        h('div', { class: 'actions' }, add(), demo()),
      ),
    ),
    landingFooter(),
  )
}

// *words* in a title are highlighted, like a marker pen.
const marked = (text: string) => text.split('*').map((part, i) => (i % 2 ? h('mark', {}, part) : part))

// The survey DM exactly as the bot sends it (see surveyMessage.ts), in the page's language and
// theme, to a made-up member of a made-up server.
function surveyMock() {
  const language = survey.botStrings[lang] ? lang : 'en'
  const guild = t('landing.mock.guild')
  const c = survey.surveyCard('', guild, language, true, { id: '0', name: 'Laura', streak: 0 }, new Date())
  const b = survey.botStrings[language]
  return h(
    'figure',
    { class: 'dc-preview dc-mock', 'aria-hidden': 'true' },
    h('img', { class: 'dc-avatar', src: logoURL, alt: '' }),
    h(
      'div',
      { class: 'dc-body' },
      h('div', { class: 'dc-head' }, h('strong', {}, 'HappyX'), h('span', { class: 'dc-app' }, 'APP'), h('span', { class: 'dc-time' }, t('landing.mock.time'))),
      h(
        'div',
        { class: 'dc-embed dc-embed-thumb' },
        h(
          'div',
          {},
          h('div', { class: 'dc-embed-author' }, c.author),
          h('div', { class: 'dc-embed-heading' }, c.greeting ?? ''),
          h('div', { class: 'dc-content' }, c.text),
          h('div', { class: 'dc-embed-footer' }, c.footer),
        ),
        h('span', { class: 'dc-thumb' }, [...guild][0]),
      ),
      h('div', { class: 'dc-buttons' }, ...survey.moodEmojis.map((e) => h('span', { class: 'dc-button dc-emoji' }, e))),
      h('div', { class: 'dc-buttons' }, h('span', { class: 'dc-button' }, `🔕 ${b.stop}`)),
    ),
  )
}

const memberGuilds = (m: api.Me) => m.member_guilds ?? []

// A server where the user is a member without access to the dashboard: its name, and its page
// shows the team canvas.
const memberGuildCard = (g: api.GameGuild, paused = false) =>
  h(
    'li',
    {},
    h(
      'a',
      { class: 'card guild-card', href: `#/g/${g.discord_guild_id}` },
      h('span', { class: 'guild-icon', 'aria-hidden': 'true' }, g.name.slice(0, 1).toUpperCase()),
      h('span', { class: 'guild-text' }, h('strong', {}, g.name), h('span', { class: 'muted small' }, [t('guilds.access.none'), paused ? t('guilds.paused') : ''].filter(Boolean).join(' · '))),
    ),
  )

// «Already added it?» and a button that rereads the user's servers from Discord.
const refreshLine = (next?: string, label = t('guilds.refresh')) =>
  h('p', { class: 'muted small refresh-line' }, t('guilds.added'), ' ', h('a', { class: 'btn btn-outline', href: api.refreshURL(next) }, label))

function renderGuilds(m: api.Me) {
  // Servers where the user only plays (no panel, not listed as a member) open their game.
  const listed = new Set([...m.guilds, ...memberGuilds(m)].map((g) => g.discord_guild_id))
  const playOnly = m.games.filter((g) => !listed.has(g.discord_guild_id))
  const list = m.guilds.length || memberGuilds(m).length || playOnly.length
    ? h(
        'ul',
        { class: 'guild-list' },
        ...m.guilds.map((g) =>
          h(
            'li',
            {},
            h(
              'a',
              { class: 'card guild-card', href: `#/g/${g.discord_guild_id}` },
              h('span', { class: 'guild-icon', 'aria-hidden': 'true' }, g.name.slice(0, 1).toUpperCase()),
              h(
                'span',
                { class: 'guild-text' },
                h('strong', {}, g.name),
                // Each part stays on one line, so a narrow card breaks only between them.
                h('span', { class: 'muted small guild-meta' }, ...[
                  t(g.report_frequency === 'monthly' ? 'guilds.monthly' : 'guilds.weekly'),
                  t(g.anonymous ? 'guilds.anonymous' : 'guilds.named'),
                  g.access === 'view' || g.access === 'manage' ? t(`access.level.${g.access}`) : '',
                  pausedIn(m, g.discord_guild_id).length ? t('guilds.paused') : '',
                ].filter(Boolean).flatMap((x, i) => [...(i ? [' · '] : []), h('span', {}, x)])),
              ),
            ),
          ),
        ),
        ...memberGuilds(m).map((g) => memberGuildCard(g, pausedIn(m, g.discord_guild_id).length > 0)),
        ...playOnly.map((g) =>
          h(
            'li',
            {},
            h(
              'a',
              { class: 'card guild-card', href: `#/game/${g.discord_guild_id}` },
              h('span', { class: 'guild-icon', 'aria-hidden': 'true' }, g.name.slice(0, 1).toUpperCase()),
              h('span', { class: 'guild-text' }, h('strong', {}, g.name), h('span', { class: 'muted small' }, t('game.title'))),
            ),
          ),
        ),
      )
    : h(
        'div',
        { class: 'card empty' },
        h('h2', {}, t('guilds.empty.title')),
        h('p', { class: 'secondary' }, t('guilds.empty.body')),
        h('a', { class: 'btn btn-discord', href: api.inviteURL }, discordLogo(), t('landing.add')),
        // The servers you own or administer come from Discord when you log in.
        refreshLine(),
      )
  page(header(m), h('main', { class: 'container' }, h('h1', {}, t('guilds.title')), list))
}

// How long the web waits for the bot to register a server it was just added to.
const connectTries = 8
const connectEvery = 1500

// After «Add to Discord», Discord sends the user here before the bot may have told the API about
// the new server: ask again for a few seconds, then open its panel.
async function renderConnecting(m: api.Me, guildID: string) {
  const card = h(
    'div',
    { class: 'card empty', 'aria-live': 'polite', 'aria-busy': 'true' },
    h('h2', {}, t('guild.connecting.title')),
  )
  page(header(m), h('main', { class: 'container' }, card))
  for (let i = 0; i < connectTries; i++) {
    await new Promise((r) => setTimeout(r, connectEvery))
    // The user may have left the page meanwhile.
    if (!location.hash.startsWith(`#/g/${guildID}`)) return
    try {
      const fresh = await api.me()
      fresh.games ??= []
      fresh.member_guilds ??= []
      me = fresh
      if (fresh.guilds.some((g) => g.discord_guild_id === guildID)) return location.replace(`#/g/${guildID}`)
    } catch {
      // Try again on the next round.
    }
  }
  card.removeAttribute('aria-busy')
  card.replaceChildren(
    h('h2', {}, t('guild.connecting.slowTitle')),
    h('p', { class: 'secondary' }, t('guild.connecting.slowBody')),
    h('a', { class: 'btn btn-outline', href: api.refreshURL(`/g/${guildID}`) }, t('me.noServer.refresh')),
  )
}

// «Your survey is paused in <server>» and the button that turns it back on, as /happyx resume does
// in Discord. Afterwards the page is drawn again without it.
function pausedNotice(g: api.GameGuild) {
  const note = h('p', { class: 'alert small', role: 'alert', hidden: true }, t('paused.failed'))
  const button = h('button', { class: 'btn btn-primary', type: 'button' }, t('paused.resume'))
  button.addEventListener('click', async () => {
    button.disabled = true
    note.hidden = true
    try {
      await api.setMySurvey(g.discord_guild_id, true)
      me = null
      route()
    } catch {
      button.disabled = false
      note.hidden = false
    }
  })
  return h('div', { class: 'card paused-notice' }, h('div', {}, h('p', {}, h('strong', {}, t('paused.text', { server: g.name }))), h('p', { class: 'secondary small' }, t('paused.body'))), button, note)
}

const inAnyServer = (m: api.Me) => m.guilds.length > 0 || m.games.length > 0 || memberGuilds(m).length > 0 || pausedIn(m).length > 0

const pausedIn = (m: api.Me, guildID?: string) => (m.paused_guilds ?? []).filter((g) => guildID === undefined || g.discord_guild_id === guildID)

// A member without access to the dashboard sees the server's name and its team canvas behind,
// and the way to their own answers and the game.
function renderMemberGuild(m: api.Me, g: api.GameGuild) {
  const plays = m.games.some((x) => x.discord_guild_id === g.discord_guild_id)
  page(
    header(m),
    h(
      'main',
      { class: 'container' },
      h('h1', {}, g.name),
      ...pausedIn(m, g.discord_guild_id).map(pausedNotice),
      h(
        'div',
        { class: 'card empty no-access' },
        h('h2', {}, t('guild.noAccess.title')),
        h('p', { class: 'secondary' }, t('guild.noAccess.body')),
        h(
          'p',
          { class: 'no-access-links' },
          h('a', { class: 'btn btn-primary', href: '#/me' }, t('nav.me')),
          plays ? h('a', { class: 'btn btn-outline', href: `#/game/${g.discord_guild_id}` }, t('signin.game.short')) : null,
        ),
      ),
    ),
  )
}

// The period last chosen on each server's dashboard, for links back to it.
const periodOf = new Map<string, Preset>()

async function renderGuild(m: api.Me, guildID: string, preset: Preset, chosen = true) {
  const g = m.guilds.find((x) => x.discord_guild_id === guildID)
  if (!g) {
    const member = memberGuilds(m).find((x) => x.discord_guild_id === guildID)
    if (member) return renderMemberGuild(m, member)
    page(header(m), h('main', { class: 'container' }, h('div', { class: 'card empty' }, h('p', {}, t('guild.notFound')), h('a', { class: 'btn', href: '#/servers' }, t('nav.servers')))))
    return
  }
  if (chosen) periodOf.set(guildID, preset)
  const range = rangeFor(preset, todayIn(g.timezone))
  const before = previousRange(range, preset)
  // The period before only adds comparisons, and older APIs have no health: the dashboard still
  // shows without them.
  const loading = Promise.all([
    api.report(guildID, range.from, range.to),
    api.report(guildID, before.from, before.to).catch(() => null),
    api.health(guildID).catch(() => null),
    // Older APIs have no events: the chart just shows none.
    api.guildEvents(guildID, range.from, range.to).catch((): api.TeamEvent[] => []),
  ])
  await whileLoading(loading)
  const { body, show: showData } = dataArea()
  const dates = h('p', { class: 'muted' }, nowrap(formatRange(range.from, range.to)))
  const picker = h(
    // Links, so a <nav> (not tabs: «tabs» says never for page navigation). One row that scrolls
    // and snaps on a phone instead of wrapping; the current one is marked by shape, not colour only.
    'nav',
    { class: 'segmented', 'aria-label': t('period.label') },
    ...presets.map((p) =>
      h('a', {
        href: `#/g/${guildID}?p=${p}`, ...(p === preset ? { 'aria-current': 'page' } : {}),
        class: p === preset ? 'seg seg-on' : 'seg',
      }, t(`period.${p}`)),
    ),
  )
  const shown = page(
    header(m),
    h(
      'main',
      { class: 'container' },
      // Other servers are in the top bar's picker.
      h(
        'div',
        { class: 'title-row' },
        h('div', {}, h('h1', {}, g.name), dates),
        // Also for who can only look: the settings page then says whom to ask.
        h('a', { class: 'btn btn-ghost', href: `#/g/${guildID}/settings` }, icons.gear(), h('span', { class: 'gear-label' }, t('settings.link'))),
      ),
      picker,
      body,
    ),
  )
  // «scroll-target-on-load» fallback: the CSS (scroll-initial-target) brings the current period
  // into view on a phone; older browsers get the same from script.
  if (!CSS.supports('scroll-initial-target', 'nearest')) void shown.then((drawn) => drawn && picker.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }))

  let r: api.Report
  let prev: api.Report | null
  let health: api.Health | null
  let events: api.TeamEvent[]
  try {
    ;[r, prev, health, events] = await loading
  } catch (err) {
    if (err instanceof api.Unauthorized) return renderLanding(null)
    showData(errorCard(err))
    return
  }
  // A default period without answers, when this week has some (a new server, early in the
  // month): open on this week instead.
  const thisWeek = rangeFor('this-week', todayIn(g.timezone))
  if (r.responses === 0 && !chosen && preset !== 'this-week') {
    const now = await api.report(guildID, thisWeek.from, thisWeek.to).catch(() => null)
    if (now && now.responses > 0) {
      history.replaceState(null, '', `#/g/${guildID}?p=this-week`)
      return renderGuild(m, guildID, 'this-week')
    }
  }
  const healthSection = health ? healthCard(g, health) : null
  const extra = healthSection ? [healthSection] : []
  if (r.responses === 0 && isNewGuild(g.created_at)) {
    // «First steps» starts with starting the survey, so «Server status» doesn't repeat it.
    const status = health ? healthCard(g, health, false) : null
    showData(firstSteps(g), ...(status ? [status] : []))
    return
  }
  if (r.responses === 0) {
    const next = nextSurveyDay(g.timezone, g.survey_hour, g.working_days ?? [1, 2, 3, 4, 5])
    const longer = preset !== 'last-30' && preset !== 'last-90'
    showData(
      h(
        'div',
        { class: 'card empty' },
        h('h2', {}, t('empty.title')),
        g.survey_enabled === false
          ? h('p', { class: 'secondary' }, t('empty.off'))
          : next ? h('p', { class: 'secondary' }, t('empty.body', { day: formatDay(next, { weekday: 'long', day: 'numeric', month: 'long' }), time: `${String(g.survey_hour).padStart(2, '0')}:00` })) : null,
        longer ? h('a', { class: 'btn', href: `#/g/${guildID}?p=last-30` }, t('empty.longer')) : null,
      ),
      ...extra,
    )
    return
  }
  if (r.withheld) {
    showData(withheldCard(g, r, health, range.to >= todayIn(g.timezone)), kudosCard(r.kudos ?? { count: 0, givers: 0, receivers: 0, highlights: [] }), ...extra)
    return
  }
  // With answers on fewer than 3 days there is no tone or trend yet. If they all fall in this week,
  // the dashboard opens on it, unless the period was chosen.
  const answeredDays = r.days.filter(api.hasAverage)
  const few = answeredDays.length < fewDays
  if (few && !chosen && preset !== 'this-week' && answeredDays.every((d) => d.day >= thisWeek.from)) {
    history.replaceState(null, '', `#/g/${guildID}?p=this-week`)
    return renderGuild(m, guildID, 'this-week')
  }
  const old = comparable(prev) ? prev : null
  // The comparison is said once, here; the deltas below don't repeat it.
  if (old) dates.append(' · ', nowrap(t('range.compared', { range: formatRange(before.from, before.to, false) })))
  const week = preset === 'this-week' || preset === 'last-week'
  // Over 90 days one point a day can't be read: the chart and its table go by week.
  // Who can only look is told whom to tell, instead of a link to settings they can't change.
  const ask = api.canManage(g) ? undefined : api.adminName(g) ? t('watch.ask.named', { name: api.adminName(g) }) : t('watch.ask')
  const byWeek = preset === 'last-90'
  const points = byWeek ? weeklyStats(r.days, range.to) : r.days
  const peaks = week ? { high: null, low: null } : extremeDays(points, r.average)
  const notes = [
    ...(peaks.high !== null ? [{ index: peaks.high, text: t('chart.highest', { value: formatNumber(points[peaks.high].average, 1) }) }] : []),
    ...(peaks.low !== null ? [{ index: peaks.low, text: t('chart.lowest', { value: formatNumber(points[peaks.low].average, 1) }), below: true }] : []),
  ]
  const rate = participationRate(r.participation)
  const oldRate = participationRate(old?.participation)

  const messages = messagesCard(r)
  // From a point of the chart or a row of its table (a day, or a week) to its comments.
  const span = (i: number) => (byWeek ? { from: points[i].day, to: addDays(points[i].day, 6) } : { from: points[i].day, to: points[i].day })
  const comments = (i: number) => messages.countIn(span(i).from, span(i).to)
  const pickDay = (i: number) => {
    messages.showDays(span(i).from, span(i).to)
    focusCard(messages.card)
  }
  const tableWrap = h('div', { class: 'table-wrap', hidden: true }, trendTable(points, byWeek, comments, pickDay))
  const toggle = h('button', { class: 'btn btn-ghost small', type: 'button', 'aria-expanded': 'false' }, t('chart.table.show'))
  toggle.addEventListener('click', () => {
    tableWrap.hidden = !tableWrap.hidden
    toggle.setAttribute('aria-expanded', String(!tableWrap.hidden))
    toggle.textContent = t(tableWrap.hidden ? 'chart.table.show' : 'chart.table.hide')
  })
  // Events: whoever can edit marks them on the chart (a day by clicking it, several by dragging
  // over them) or types the dates; everyone sees them as bookmarks and in the list below.
  const editable = api.canManage(g) && !api.isDemo
  let marking = false
  const markButton = editable ? h('button', { class: 'btn btn-ghost small', type: 'button', 'aria-pressed': 'false' }, icons.bookmark(), t('event.mark')) : null
  const typeDates = h('button', { type: 'button', class: 'link-btn' }, t('event.mark.type'))
  // While dragging, the days so far; otherwise what to do.
  const hintText = h('span', {}, t('event.mark.hint'))
  const markHint = h('p', { class: 'mark-hint small', hidden: true }, hintText, ' ', typeDates)
  const saved = h('p', { class: 'muted small', role: 'status' })
  const chartSlot = h('div', {})
  const listSlot = h('div', {})
  const escape = (e: KeyboardEvent) => e.key === 'Escape' && setMarking(false)
  const setMarking = (on: boolean) => {
    marking = on
    if (on) document.addEventListener('keydown', escape)
    else document.removeEventListener('keydown', escape)
    markButton?.setAttribute('aria-pressed', String(on))
    markHint.hidden = !on
    hintText.textContent = t('event.mark.hint')
    chartSlot.classList.toggle('marking', on)
  }
  const inPeriod = (e: { from: string; to: string }) => e.to >= range.from && e.from <= range.to
  // Saved outside the period, the event shows nowhere here: say so, instead of it seeming lost.
  const note = (e: api.TeamEvent | null) => {
    saved.textContent = e && !inPeriod(e) ? t('event.saved.outside', { dates: formatRange(e.from, e.to) }) : ''
  }
  const add = (from: string, to: string) => {
    setMarking(false)
    eventDialog(guildID, todayIn(g.timezone), { from, to }, null, (e) => {
      if (e) events = [...events, e]
      note(e)
      drawEvents()
    }, () => markButton)
  }
  const edit = (id: string) => {
    const e = events.find((x) => x.id === id)
    if (!e) return
    eventDialog(guildID, todayIn(g.timezone), e, e, (changed, gone) => {
      events = changed ? events.map((x) => (x.id === changed.id ? changed : x)) : events.filter((x) => x.id !== gone)
      note(changed)
      drawEvents()
    }, () => listSlot.querySelector<HTMLElement>(`[data-event="${CSS.escape(id)}"]`) ?? markButton)
  }
  markButton?.addEventListener('click', () => setMarking(!marking))
  // Typing the dates starts on today, or on the period's last day when it is over.
  typeDates.addEventListener('click', () => {
    const day = range.to < todayIn(g.timezone) ? range.to : todayIn(g.timezone)
    add(day, day)
  })
  const drawEvents = () => {
    const shown: ChartEvent[] = events
    chartSlot.replaceChildren(
      trendChart(points, byWeek && old ? weeklyStats(old.days) : old?.days, notes, byWeek, comments, pickDay, {
        events: shown,
        span,
        mark: editable
          ? { on: () => marking, done: add, preview: (from, to) => (hintText.textContent = from && to ? formatRange(from, to, false) : t('event.mark.hint')) }
          : undefined,
      }),
    )
    const list = eventList(shown.filter(inPeriod), editable ? edit : undefined)
    listSlot.replaceChildren(...(list ? [list] : []), saved)
  }
  drawEvents()
  const weekdays = weekdayAverages(r.days)
  const kudos = r.kudos ?? { count: 0, givers: 0, receivers: 0, highlights: [] }

  showData(
    summaryCard(r, old, week ? [] : weekdays, few),
    ...[toWatch([
      ...(health && healthSection ? [healthAlert(g, health, healthSection, ask)] : []),
      lowComments(r, messages),
      rate !== null && oldRate !== null && oldRate - rate >= participationDrop && healthSection
        ? { text: t('watch.participation', { n: formatNumber(oldRate - rate) }), go: () => focusCard(healthSection), ask }
        : null,
    ])].filter((n): n is HTMLElement => n !== null),
    h(
      'div',
      { class: 'stats' },
      stat(t('stat.average'), h('span', {}, h('span', { class: 'stat-emoji', 'aria-hidden': 'true' }, moodEmoji(Math.round(r.average * 10) / 10)), formatNumber(r.average, 1), h('span', { class: 'stat-unit' }, ' / 5')), old ? deltaNote(r.average, old.average, 1) : moodLabel(r.average), t('help.average')),
      rate !== null
        ? stat(t('stat.participation'), h('span', {}, formatNumber(rate), h('span', { class: 'stat-unit' }, ' %')), oldRate !== null ? deltaNote(rate, oldRate, 0, 'delta.points') : t('stat.participation.note', { n: formatNumber(r.participation!.answered), of: formatNumber(r.participation!.recipients) }), t('help.participation'))
        : stat(t('stat.responses'), formatNumber(r.responses), old ? deltaNote(r.responses, old.responses) : undefined),
      stat(
        t('stat.respondents'),
        h('span', {}, formatNumber(r.respondents), health && health.audience > 0 ? h('span', { class: 'stat-unit' }, ` ${t('stat.of', { n: formatNumber(health.audience) })}`) : null),
        // «At least once», so «10 of 10» doesn't read as the opposite of the participation figure.
        // The delta first, level with the others; «at least once» under it.
        old ? h('span', { class: 'stat-notes' }, deltaNote(r.respondents, old.respondents), t('stat.respondents.note')) : t('stat.respondents.note'),
        t('help.respondents'),
      ),
      stat(t('stat.kudos'), h('span', {}, h('span', { class: 'stat-emoji', 'aria-hidden': 'true' }, '💛'), formatNumber(kudos.count)), old?.kudos ? deltaNote(kudos.count, old.kudos.count) : undefined, t('help.kudos')),
    ),
    h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, t(byWeek ? 'chart.trend.week' : 'chart.trend')), h('div', { class: 'card-tools' }, markButton, toggle)),
      old ? h('div', { class: 'legend' }, h('span', {}, h('i', { class: 'swatch-line' }), formatRange(range.from, range.to, false)), h('span', {}, h('i', { class: 'swatch-line swatch-dashed' }), formatRange(before.from, before.to, false))) : null,
      markHint,
      chartSlot,
      // Without hover nothing says the points open their comments; the CSS shows this only on touch screens.
      points.some((_, i) => comments(i) > 0) ? h('p', { class: 'muted small tap-hint' }, t('chart.tapHint')) : null,
      r.days.some((d) => d.withheld) ? h('p', { class: 'muted small' }, icons.inline(icons.ring), t('chart.withheld.note')) : null,
      listSlot,
      tableWrap,
    ),
    week
      ? h('section', { class: 'card' }, h('h2', {}, t('chart.distribution')), h('p', { class: 'muted small' }, answers(api.countedAnswers(r))), distributionChart(r))
      : h('div', { class: 'grid-2' },
          weekdayCard(weekdays),
          h('section', { class: 'card' }, h('h2', {}, t('chart.distribution')), h('p', { class: 'muted small' }, answers(api.countedAnswers(r))), distributionChart(r)),
        ),
    h('div', { class: 'grid-2' },
      messages.card,
      kudosCard(kudos),
    ),
    ...extra,
  )
}

// myMode says whether the admins see who answers in g. Anonymity turned off today: names
// start on named_since, and until then answers stay anonymous.
function myMode(g: api.MyGuildMoods) {
  if (g.anonymous && g.named_since)
    return t('me.mode.anonymous_until', { date: formatDay(g.named_since, { day: 'numeric', month: 'long' }) })
  if (g.anonymous) {
    // Anonymous at any minimum, since the name is never shown. Below the safe minimum it says only
    // that, not «never who answered what».
    const k = thresholdOf(g.anonymity_threshold)
    return k === 1 ? t('me.mode.anonymous_k1') : k === 2 ? t('me.mode.anonymous_k2') : t('me.mode.anonymous', { k })
  }
  return t('me.mode.named')
}

// threshold is the fewest people whose anonymous answers a day needs to show more than counts.
const threshold = (r: api.Report) => thresholdOf(r.anonymity_threshold)

// A period where no day reached the anonymity threshold: how many answered, and why nothing
// else shows. Kudos are public, so they still show below.
function withheldCard(g: api.Guild, r: api.Report, health: api.Health | null, reachesToday: boolean) {
  // k is the minimum the hidden days had; now is the server's minimum, which applies to new days.
  const k = threshold(r)
  const now = thresholdOf(g.anonymity_threshold)
  const rate = participationRate(r.participation)
  // Lowering the minimum only changes days still to come, so the link shows only when the period
  // reaches today, to whoever can change it, when it is above 3: going lower is the admin's own
  // choice, never one the dashboard suggests.
  const lower = reachesToday && now > safeAnonymityThreshold && api.canManage(g)
  return h(
    'section',
    { class: 'card withheld' },
    h('h2', {}, icons.inline(icons.lock), t(reachesToday ? 'withheld.title' : 'withheld.title.past', { k })),
    // A period already over gets no more days, so only one that reaches today says what is to come.
    h('p', { class: 'secondary' }, reachesToday ? `${t('withheld.body')} ${t('withheld.next', { k: now })}` : t('withheld.body')),
    h(
      'div',
      { class: 'stats' },
      stat(t('stat.respondents'), h('span', {}, formatNumber(r.respondents), health && health.audience > 0 ? h('span', { class: 'stat-unit' }, ` ${t('stat.of', { n: formatNumber(health.audience) })}`) : null), t('stat.respondents.note')),
      rate !== null
        ? stat(t('stat.participation'), h('span', {}, formatNumber(rate), h('span', { class: 'stat-unit' }, ' %')), t('stat.participation.note', { n: formatNumber(r.participation!.answered), of: formatNumber(r.participation!.recipients) }))
        : stat(t('stat.responses'), formatNumber(r.responses)),
    ),
    lower ? h('a', { href: `#/g/${g.discord_guild_id}/settings?f=anonymity-threshold` }, `${t('withheld.lower', { k: now })} →`) : null,
  )
}

// «To review»: at most three lines under the summary, from fixed rules on the team's own numbers,
// each leading to where to look. Without any, the section is left out.
// ask: the viewer can only look, and what it leads to is for whoever can change the settings; it
// says whom to tell.
type Watch = { text: string; go: () => void; ask?: string }

// A drop in participation of at least this many points is worth a look.
const participationDrop = 15

function toWatch(items: (Watch | null)[]) {
  const shown = items.filter((x): x is Watch => x !== null).slice(0, 3)
  if (!shown.length) return null
  return h(
    'section',
    { class: 'to-watch', 'aria-labelledby': 'to-watch-title' },
    h('h2', { id: 'to-watch-title' }, t('watch.title')),
    h(
      'ul',
      {},
      ...shown.map((w) =>
        h('li', { class: 'health-alert' }, h('span', { class: 'todo-open', 'aria-hidden': 'true' }, '○'), h('span', {}, w.text), w.ask ? h('span', { class: 'muted small watch-ask' }, w.ask) : h('a', { href: '#', onclick: (e: Event) => (e.preventDefault(), w.go()) }, `${t('health.alert.see')} →`)),
      ),
    ),
  )
}

// A server added less than 14 days ago and still without answers: what it is set to, and where
// to change it, instead of «no answers in this period». Whether the survey is on, and when it goes
// out, is in «Server status» below.
function firstSteps(g: api.Guild) {
  const settings = `#/g/${g.discord_guild_id}/settings`
  const manage = api.canManage(g)
  const hour = `${String(g.survey_hour).padStart(2, '0')}:00`
  const item = (done: boolean | null, text: string, link?: string, field?: string) =>
    h('li', {}, h('span', { class: done === null ? 'todo-info' : done ? 'todo-done' : 'todo-open', 'aria-hidden': 'true' }, done === null ? icons.info() : done ? '✓' : '○'), h('span', {}, text), link && manage ? h('a', { href: field ? `${settings}?f=${field}` : settings }, `${link} →`) : null)
  const language = botLanguages.find(([code]) => code === g.language)?.[1] ?? g.language
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, t('first.title')),
    h(
      'ul',
      { class: 'todo' },
      g.survey_enabled === false ? item(false, t('health.survey.off'), t('health.start'), 'survey-on') : null,
      item(null, t('first.language', { language }), t('first.change'), 'language'),
      item(null, t('first.time', { days: daysLabel(g.working_days ?? [1, 2, 3, 4, 5]), time: hour, timezone: g.timezone }), t('first.change'), 'hour'),
      item(null, t('first.assistant')),
    ),
  )
}

function focusCard(card: HTMLElement) {
  if (card instanceof HTMLDetailsElement) card.open = true
  // Stop below the sticky top bar, so it doesn't cover the card's title. CSSOM: the CSP forbids style attributes.
  const bar = document.querySelector<HTMLElement>('.demo-head, .topbar')
  card.style.scrollMarginTop = `${bar && getComputedStyle(bar).position === 'sticky' ? bar.offsetHeight + 12 : 12}px`
  card.tabIndex = -1
  card.scrollIntoView({ block: 'start' })
  card.focus({ preventScroll: true })
}

// teamChannelState is whether HappyX has a team channel to post in (the team channel, or else the
// kudos one): 'none', 'noPost' when it knows it can't post there, 'ok' otherwise. Older APIs don't
// say, so it goes by the guild's settings.
function teamChannelState(g: api.Guild, x: api.Health): 'none' | 'noPost' | 'ok' {
  const channel = x.team_channel !== undefined ? x.team_channel : g.team_channel_id || g.kudos_channel_id ? { id: '' } : null
  return !channel ? 'none' : channel.can_post === false ? 'noPost' : 'ok'
}

// viaChannel is how many of the last survey's undelivered DMs went to people with DMs closed who
// can answer in the team channel instead: nothing to fix there.
function viaChannel(g: api.Guild, x: api.Health): number {
  return teamChannelState(g, x) === 'ok' ? (x.last_survey?.closed_dms ?? 0) : 0
}

// When the last survey didn't reach someone who has nowhere else to answer, or reaches nobody:
// «Server status», at the bottom.
function healthAlert(g: api.Guild, x: api.Health, card: HTMLElement, ask?: string): Watch | null {
  const last = x.last_survey
  const missed = last ? last.failed - viaChannel(g, x) : 0
  const text =
    x.audience === 0
      ? t('health.audience.none')
      : last && missed > 0
        ? t(missed === 1 ? 'health.alert.failed.one' : 'health.alert.failed', { n: formatNumber(missed), day: formatDay(last.day, { weekday: 'long' }) })
        : null
  return text ? { text, go: () => focusCard(card), ask } : null
}

// Comments of Bad or Awful in the period: the comments card, filtered to them.
function lowComments(r: api.Report, messages: { card: HTMLElement; show: (f: MoodFilter) => void }): Watch | null {
  const n = filterMessages(r.messages, 'low').length
  if (n === 0) return null
  return {
    text: n === 1 ? t('watch.low.one') : t('watch.low', { n: formatNumber(n) }),
    go: () => {
      messages.show('low')
      focusCard(messages.card)
    },
  }
}

// When the next survey and report go out, how the last survey went, and what is left to set up.
function healthCard(g: api.Guild, x: api.Health, surveyOffItem = true) {
  const days = g.working_days ?? [1, 2, 3, 4, 5]
  const next = nextSurveyDay(g.timezone, g.survey_hour, days)
  const hour = `${String(g.survey_hour).padStart(2, '0')}:00`
  const long = { weekday: 'long', day: 'numeric', month: 'short' } as const
  const tile = (label: string, value: string, note: string) =>
    h('div', { class: 'health-tile' }, h('span', { class: 'muted small' }, label), h('strong', {}, value), h('span', { class: 'muted small' }, note))
  const last = x.last_survey
  const todo: HTMLElement[] = []
  let pending = 0
  // done: ✓, false: ○ (something to do), null: · (just a fact, nothing to do).
  const item = (done: boolean | null, text: string, link?: [string, string]) => {
    if (done === false) pending++
    return h('li', {}, h('span', { class: done === null ? 'todo-info' : done ? 'todo-done' : 'todo-open', 'aria-hidden': 'true' }, done === null ? icons.info() : done ? '✓' : '○'), h('span', {}, text), link && api.canManage(g) ? h('a', { href: link[0] }, `${link[1]} →`) : null)
  }
  const settings = `#/g/${g.discord_guild_id}/settings`
  const surveyOn = g.survey_enabled !== false
  if (!surveyOn && surveyOffItem) todo.push(item(false, t('health.survey.off'), [`${settings}?f=survey-on`, t('health.start')]))
  todo.push(item(x.audience > 0 && surveyOn ? true : x.audience > 0 ? null : false, x.audience > 0 ? t(`${surveyOn ? 'health.audience' : 'health.audience.off'}${x.audience === 1 ? '.one' : ''}`, { n: formatNumber(x.audience) }) : t('health.audience.none'), x.audience > 0 ? undefined : [`${settings}?f=${surveyRolesSection}`, t('health.review')]))
  if (x.opted_out > 0) todo.push(item(null, x.opted_out === 1 ? t('health.optedOut.one') : t('health.optedOut', { n: formatNumber(x.opted_out) })))
  const away = x.on_vacation ?? 0
  if (away > 0) todo.push(item(null, away === 1 ? t('health.onVacation.one') : t('health.onVacation', { n: formatNumber(away) })))
  // Whoever has DMs closed answers in the team channel; without one, or where HappyX can't post,
  // they have nowhere to answer. When they can, «Last survey» already says so.
  const closed = last?.closed_dms ?? 0
  const state = teamChannelState(g, x)
  if (closed > 0 && state !== 'ok') {
    const key = state === 'none' ? 'health.closedDMs.none' : 'health.closedDMs.noPost'
    const link = state === 'none' ? t('health.chooseChannel') : t('health.checkChannel')
    todo.push(item(false, t(closed === 1 ? `${key}.one` : key, { n: formatNumber(closed) }), [`${settings}?f=team-channel`, link]))
  }
  todo.push(item(g.games_enabled, t(!g.games_enabled ? 'health.game.off' : surveyOn ? 'health.game.on' : 'health.game.web'), g.games_enabled ? undefined : [`${settings}?f=games`, t('health.turnOn')]))
  // «content-first-noise-reduction»: rarely needed detail goes in <details>, closed. The summary
  // carries what is worth seeing at a glance: whether something needs doing, and the next survey.
  const nextLabel = next ? (next === todayIn(g.timezone) ? t('health.sum.today') : formatDay(next, long)) : ''
  const card = h(
    'details',
    { class: 'card health-card', open: pending > 0 },
    h(
      'summary',
      {},
      h('h2', { class: 'health-sum-title' }, t('health.title')),
      h('span', { class: pending ? 'health-sum-state pending' : 'health-sum-state' }, pending === 1 ? t('health.sum.todo.one') : pending ? t('health.sum.todo', { n: formatNumber(pending) }) : t('health.sum.ok')),
      h('span', { class: 'muted small health-sum-next' }, surveyOn && next ? `${t('health.nextSurvey')}: ${nextLabel}, ${hour}` : ''),
    ),
    h(
      'div',
      { class: 'health' },
      tile(t('health.nextSurvey'), !surveyOn ? t('health.survey.offShort') : next ? `${formatDay(next, long)}, ${hour}` : t('health.noDays'), surveyOn ? g.timezone : t('health.survey.offNote')),
      tile(
        t('health.lastSurvey'),
        last ? t('health.sent', { n: formatNumber(last.recipients - last.failed), of: formatNumber(last.recipients) }) : t(isNewGuild(g.created_at) ? 'health.none.yet' : 'health.none'),
        last
          ? [
              formatDay(last.day, long),
              last.failed === 0 ? t('health.noFailures') : t(last.failed === 1 ? 'health.failed.one' : 'health.failed', { n: formatNumber(last.failed) }),
              ...(viaChannel(g, x) > 0 ? [t(viaChannel(g, x) === 1 ? 'health.viaChannel.one' : 'health.viaChannel', { n: formatNumber(viaChannel(g, x)) })] : []),
            ].join(' · ')
          : '',
      ),
      // Without answers there is no report to send, so while the survey is off there is no date.
      surveyOn
        ? tile(t('health.nextReport'), formatDay(nextReportDay(g.report_frequency, g.timezone), long), t(g.report_dm === false ? 'health.report.web' : 'health.report.dm'))
        : tile(t('health.nextReport'), t('health.report.none'), ''),
    ),
    h('ul', { class: 'todo' }, ...todo),
  )
  return card
}

// Below this many days with answers, the dashboard gives no tone or trend.
const fewDays = 3

// The period in a few words: the tone as the title, then only what the numbers below don't
// say (how the average moved, and the weekday that costs the most).
function summaryCard(r: api.Report, old: api.Report | null, weekdays: WeekdayStat[], few = false) {
  if (few) return h('section', { class: 'card summary' }, h('div', {}, h('p', { class: 'secondary' }, t('summary.few', { n: fewDays }))))
  const parts: string[] = []
  if (old) {
    const d = delta(r.average, old.average, 1)
    parts.push(d.trend === 'flat' ? t('summary.avg.same') : t(d.trend === 'up' ? 'summary.avg.up' : 'summary.avg.down', { delta: formatNumber(Math.abs(d.value), 1) }))
  }
  const low = lowestWeekday(weekdays)
  if (low) parts.push(t('summary.lowDay', { day: weekdayPlural(low.day), avg: formatNumber(low.average, 1) }))
  return h(
    'section',
    { class: 'card summary' },
    h('div', {}, h('h2', {}, t(`summary.tone.${tone(r.average)}`)), parts.length ? h('p', { class: 'secondary' }, parts.join(' ')) : null),
  )
}

// «▲ +0,3», coloured by direction. The header says what it compares with.
function deltaNote(now: number, before: number, digits = 0, unit: 'delta.vs' | 'delta.points' = 'delta.vs') {
  const d = delta(now, before, digits)
  const sign = d.value > 0 ? '+' : d.value < 0 ? '−' : ''
  const arrow = d.trend === 'up' ? '▲ ' : d.trend === 'down' ? '▼ ' : '= '
  const amount = t(unit === 'delta.points' ? 'delta.sr.points' : 'delta.vs', { value: formatNumber(Math.abs(d.value), digits) })
  // Screen readers get the change in words instead of «▼ −0,2».
  const spoken = d.trend === 'flat' ? t('delta.sr.same') : t(d.trend === 'up' ? 'delta.sr.up' : 'delta.sr.down', { value: amount })
  return h(
    'span',
    { class: `delta delta-${d.trend}` },
    h('span', { 'aria-hidden': 'true' }, arrow, d.trend === 'flat' ? t('delta.same') : t(unit, { value: `${sign}${formatNumber(Math.abs(d.value), digits)}` })),
    h('span', { class: 'sr-only' }, spoken),
  )
}

function weekdayCard(stats: WeekdayStat[]) {
  const low = lowestWeekday(stats)
  const high = highestWeekday(stats)
  const desc = low && high
    ? t('weekday.desc', { low: weekdayPlural(low.day), lowAvg: formatNumber(low.average, 1), high: weekdayPlural(high.day), highAvg: formatNumber(high.average, 1) })
    : t('weekday.flat')
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, t('weekday.title')),
    stats.length < 2 ? null : h('p', { class: 'muted small' }, desc),
    stats.length < 2
      ? h('p', { class: 'muted' }, t('weekday.few'))
      : h(
          'div',
          { class: 'bars', role: 'list' },
          ...stats.map((w) =>
            h(
              'div',
              { class: 'bar-row', role: 'listitem', title: `${formatDay(w.day, { weekday: 'long' })}: ${formatNumber(w.average, 1)} · ${answers(w.responses)}` },
              // «color»: the lowest day isn't told by the yellow bar alone; it also says so.
              h('span', { class: 'bar-label' }, h('span', {}, capitalize(formatDay(w.day, { weekday: 'long' })), w === low ? h('span', { class: 'tag-low' }, t('weekday.lowest')) : null)),
              h('span', { class: 'bar-track' }, fill(((w.average - 1) / 4) * 100, w === low)),
              h('span', { class: 'bar-value' }, `${moodEmoji(w.average)} ${formatNumber(w.average, 1)}`),
            ),
          ),
        ),
  )
}

// Widths go through CSSOM: the CSP forbids inline style attributes.
function fill(pct: number, warm = false) {
  const el = h('span', { class: warm ? 'bar bar-warm' : 'bar' })
  el.style.width = `${Math.max(2, pct)}%`
  return el
}

function kudosCard(k: api.KudosSummary) {
  return h(
    'section',
    { class: 'card' },
    h('h2', {}, t('kudos.title')),
    k.count === 0
      ? h('p', { class: 'muted' }, t('kudos.empty'))
      : h('p', { class: 'muted small' }, t('kudos.counts', { givers: formatNumber(k.givers), receivers: formatNumber(k.receivers) })),
    // Titled, so the bars don't read as kudos given.
    k.top_receivers?.length ? h('h3', { id: 'kudos-top', class: 'kudos-top' }, t('kudos.top')) : null,
    k.top_receivers?.length
      ? h(
          'div',
          { class: 'bars', role: 'list', 'aria-labelledby': 'kudos-top' },
          ...k.top_receivers.map((x) =>
            h(
              'div',
              { class: 'bar-row', role: 'listitem' },
              h('span', { class: 'bar-label' }, api.shownName(x) || '?'),
              h('span', { class: 'bar-track' }, fill((x.count / k.top_receivers![0].count) * 100)),
              h('span', { class: 'bar-value' }, formatNumber(x.count)),
            ),
          ),
        )
      : null,
    ...k.highlights.map((x) => {
      const kudo = h(
        'figure',
        { class: 'kudo' },
        h('blockquote', {}, `«${x.message}»`),
        h('figcaption', { class: 'muted small' }, `${api.shownName(api.kudosGiver(x)) || '?'} → ${api.shownName(api.kudosReceiver(x)) || '?'} · ${formatDay(x.day, { weekday: 'short', day: 'numeric', month: 'short' })}`),
      )
      kudo.addEventListener('click', (e) => {
        confetti(e.clientX, e.clientY)
        // The logo blows a kiss.
        react('kiss')
      })
      return kudo
    }),
  )
}

// Whether the viewer has no answer in the last 12 months. data is the period already loaded.
async function neverAnswered(period: EvolutionPeriod, data: api.MyMoods) {
  if (period === 'year') return data.guilds.every((g) => g.responses === 0)
  const year = evolutionRange('year', todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone))
  try {
    return (await api.myMoods(year.from, year.to)).guilds.every((g) => g.responses === 0)
  } catch {
    return false
  }
}

// «My evolution» for someone without HappyX on any server: what's missing, and the way to add it.
// Admins add it; everyone else asks an admin, and can look at the demo meanwhile.
function noServerCard() {
  return h(
    'div',
    { class: 'card empty' },
    h('h2', {}, t('me.noServer.title')),
    h('p', { class: 'secondary' }, t('me.noServer.body')),
    h(
      'div',
      { class: 'empty-choices' },
      h(
        'div',
        { class: 'empty-choice' },
        h('p', {}, h('strong', {}, t('me.noServer.admin'))),
        h('a', { class: 'btn btn-discord', href: api.inviteURL }, discordLogo(), t('landing.add')),
        refreshLine('/me', t('me.noServer.refresh')),
      ),
      h(
        'div',
        { class: 'empty-choice' },
        h('p', {}, h('strong', {}, t('me.noServer.member')), ' ', t('me.noServer.ask')),
        h('a', { class: 'btn btn-outline', href: '/demo' }, t('landing.demo')),
      ),
    ),
  )
}

// «My evolution» without answers, when the survey is off in every server the viewer manages and
// they get it from no other server: it says so instead of «the survey reaches you», and leads to
// where it starts.
function surveyOffCard(m: api.Me) {
  if (api.isDemo || m.guilds.length === 0 || memberGuilds(m).length > 0 || m.guilds.some((g) => g.survey_enabled !== false)) return null
  const one = m.guilds.length === 1 ? m.guilds[0] : null
  const start = one && api.canManage(one) ? h('a', { class: 'btn btn-primary', href: `#/g/${one.discord_guild_id}/settings?f=survey-on` }, t('health.start')) : !one ? h('a', { class: 'btn btn-primary', href: '#/' }, t('nav.servers')) : null
  return h(
    'div',
    { class: 'card empty' },
    h('h2', {}, one ? t('me.off.title', { server: one.name }) : t('me.off.title.many')),
    h('p', { class: 'secondary' }, t(one && !api.canManage(one) ? 'me.off.body.ask' : 'me.off.body')),
    start,
  )
}

let yearCache: { to: string; data: Promise<api.MyMoods> } | null = null

async function renderMe(m: api.Me, period: EvolutionPeriod, filter: string | null) {
  const range = evolutionRange(period, todayIn(Intl.DateTimeFormat().resolvedOptions().timeZone))
  const href = (p: EvolutionPeriod, g: string | null) => `#/me?p=${p}${g ? `&g=${g}` : ''}`
  const moods = api.myMoods(range.from, range.to)
  // «Your year» always covers the last 12 months, whatever the period; it is extra, like the game.
  const yearRange = evolutionRange('year', range.to)
  // Kept between periods, so switching them doesn't reload it or move the periods under the pointer.
  const cached = yearCache?.to === yearRange.to ? yearCache.data : null
  const yearMoods = cached ?? (period === 'year' ? moods : api.myMoods(yearRange.from, yearRange.to)).then(
    (data) => ((yearCache = { to: yearRange.to, data: Promise.resolve(data) }), data),
    () => null,
  )
  // Holds the year's height while it loads, so the periods and the chart don't jump.
  const yearSlot = h('div', { class: 'year-slot' }, h('div', { class: 'sk sk-year' }))
  // Your game score is extra: if it fails to load, the rest of the page still works.
  const games = api.myGames(range.from, range.to).catch(() => null)
  await whileLoading(Promise.all([moods, games]))
  const { body, show: showData } = dataArea('me')
  const myGamesSlot = h('div', { class: 'dashboard' })
  void games.then((r) => {
    const played = r ? r.guilds.filter((g) => g.weeks.some((w) => w.guesses > 0)) : []
    myGamesSlot.replaceChildren(...played.map((g) => myGamesCard(g, played.length > 1)))
  })
  const dates = h('p', { class: 'me-dates' }, nowrap(formatRange(range.from, range.to)))
  const periods = h(
    'div',
    { class: 'segmented', role: 'navigation', 'aria-label': t('me.period.label') },
    ...evolutionPeriods.map((p) =>
      h('a', { href: href(p, filter), ...(p === period ? { 'aria-current': 'page' } : {}), class: p === period ? 'seg seg-on' : 'seg' }, t(`me.period.${p}`)),
    ),
  )
  page(
    header(m, 'me'),
    h(
      'main',
      { class: 'container' },
      h('div', {}, h('h1', {}, t('nav.me')), h('p', { class: 'muted privacy-note' }, icons.lock(), t('me.subtitle'))),
      yearSlot,
      // The dates go under the periods: they belong to them, not to the year above.
      h('div', { class: 'me-period' }, periods, dates),
      // Under the periods, where «the survey is off» also shows.
      ...pausedIn(m).map(pausedNotice),
      body,
      // Vacations are for people in a server with HappyX, not for someone who has none yet.
      myGamesSlot,
      inAnyServer(m) ? myVacationCard(() => renderLanding(null)) : null,
    ),
  )

  let data: api.MyMoods
  try {
    data = await moods
  } catch (err) {
    if (err instanceof api.Unauthorized) return renderLanding(null)
    showData(errorCard(err))
    return
  }
  if (data.guilds.every((g) => g.responses === 0)) {
    // Someone with no server to manage or play in, and no answer in the last year, most likely
    // has no server with HappyX: say how to add it instead.
    const noServer = !api.isDemo && m.guilds.length === 0 && m.games.length === 0 && memberGuilds(m).length === 0 && (await neverAnswered(period, data))
    const off = noServer ? null : surveyOffCard(m)
    // Without a single answer, and none coming, the period and its dates say nothing.
    if (noServer || off) {
      dates.remove()
      periods.remove()
    }
    showData(noServer ? noServerCard() : off ?? h('div', { class: 'card empty' }, h('h2', {}, t('me.empty.title')), h('p', { class: 'secondary' }, t('me.empty.body'))))
    return
  }

  // Colours come from each server's place in the full list, so filtering never repaints a line.
  const all = data.guilds.map((g, i) => ({ g, color: seriesColor(i) }))
  const selected = all.some(({ g }) => g.discord_guild_id === filter) ? filter : null
  const shown = all.filter(({ g }) => selected === null || g.discord_guild_id === selected)
  void yearMoods.then((y) => {
    if (!y || !hasYearData(y.guilds)) return yearSlot.replaceChildren()
    // Every server, whatever the chart's filter below: a day counts as answered wherever it was.
    const gs = y.guilds
    const colors = new Map(all.map(({ g, color }) => [g.discord_guild_id, color]))
    yearSlot.replaceChildren(yearCard(toYear(gs, yearRange), gs.map((g) => ({ id: g.discord_guild_id, name: g.name, color: colors.get(g.discord_guild_id) ?? null }))))
  })
  const pts = toPoints(data.guilds, range, period)
  const lines = shown.filter((s): s is { g: api.MyGuildMoods; color: string } => s.color !== null)
  const series: Series[] = lines.map(({ g, color }) => ({ name: g.name, color, values: pts.values.get(g.discord_guild_id)! }))
  const xLabel = (x: string) => (pts.byWeek ? t('me.weekOf', { day: formatDay(x) }) : formatDay(x, { weekday: 'short', day: 'numeric', month: 'short' }))

  // The events of the servers shown, named by server when there are several.
  const myEvents: ChartEvent[] = lines.flatMap(({ g }) => (g.events ?? []).map((e) => ({ ...e, where: g.name })))
  const chart = lineChart(pts.xs, series, {
    label: t('me.chart'),
    events: myEvents,
    span: (i) => (pts.byWeek ? { from: pts.xs[i], to: addDays(pts.xs[i], 6) } : { from: pts.xs[i], to: pts.xs[i] }),
    tick: (x) => formatDay(x, pts.byWeek ? { month: 'short' } : { day: 'numeric', month: 'short' }),
    // By week, label the first week of each month.
    weekLines: !pts.byWeek,
    tickAt: pts.byWeek ? (i) => i === 0 || pts.xs[i].slice(0, 7) !== pts.xs[i - 1].slice(0, 7) : undefined,
    tooltip: (i) => [
      h('div', { class: 'tooltip-title' }, xLabel(pts.xs[i])),
      ...lines.map(({ g, color }) => {
        const v = pts.values.get(g.discord_guild_id)![i]
        const n = pts.counts.get(g.discord_guild_id)![i]
        return h(
          'div',
          { class: 'tooltip-row' },
          swatch(color),
          h('span', { class: 'tooltip-name' }, g.name),
          v === null
            ? h('span', { class: 'muted' }, '–')
            : h('strong', {}, `${moodEmoji(v)} ${formatNumber(v, pts.byWeek ? 1 : 0)}`, pts.byWeek ? h('span', { class: 'muted' }, ` · ${answers(n)}`) : null),
        )
      }),
    ],
  })

  const table = h(
    'table',
    { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', {}, t('chart.day')), ...lines.map(({ g }) => h('th', { class: 'num' }, g.name)))),
    h(
      'tbody',
      {},
      ...pts.xs.map((x, i) =>
        h('tr', {}, h('td', {}, xLabel(x)), ...lines.map(({ g }) => {
          const v = pts.values.get(g.discord_guild_id)![i]
          return h('td', { class: 'num' }, v === null ? '–' : `${moodEmoji(v)} ${formatNumber(v, pts.byWeek ? 1 : 0)}`)
        })),
      ),
    ),
  )
  const tableWrap = h('div', { class: 'table-wrap', hidden: true }, table)
  const toggle = h('button', { class: 'btn btn-ghost small', type: 'button', 'aria-expanded': 'false' }, t('chart.table.show'))
  toggle.addEventListener('click', () => {
    tableWrap.hidden = !tableWrap.hidden
    toggle.setAttribute('aria-expanded', String(!tableWrap.hidden))
    toggle.textContent = t(tableWrap.hidden ? 'chart.table.show' : 'chart.table.hide')
  })

  // The chips are the legend and the filter at once.
  const chips =
    all.length > 1
      ? h(
          'div',
          { class: 'chips', role: 'group', 'aria-label': t('me.filter.label') },
          h('a', { href: href(period, null), class: selected === null ? 'chip chip-on' : 'chip', 'aria-pressed': String(selected === null) }, t('me.all')),
          ...all.map(({ g, color }) =>
            h(
              'a',
              { href: href(period, g.discord_guild_id), class: selected === g.discord_guild_id ? 'chip chip-on' : 'chip', 'aria-pressed': String(selected === g.discord_guild_id) },
              color ? swatch(color) : null,
              g.name,
            ),
          ),
        )
      : null

  showData(
    h(
      'section',
      { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, t('me.chart')), toggle),
      h('p', { class: 'muted small' }, t(pts.byWeek ? 'me.chart.desc.week' : 'me.chart.desc.day')),
      chips,
      chart,
      // This page is private: the events are the server's, set by its admins, so it says so.
      ...(myEvents.some((e) => e.to >= range.from && e.from <= range.to)
        ? [h('p', { class: 'muted small event-by' }, t('event.list.member')), eventList(myEvents.filter((e) => e.to >= range.from && e.from <= range.to))]
        : []),
      tableWrap,
    ),
    h('div', { class: 'grid-2' }, ...shown.map(({ g, color }) => myGuildCard(g, color))),
  )
}

// The last 12 months above the chart: a square per day, coloured by mood, and nothing else but
// the key. Hovering, focusing or tapping a square shows that day's face and comment. Arrow keys
// move a day (up, down) or a week (left, right), Home and End go along the row, Ctrl+Home and
// Ctrl+End to the first day and today; only one square is in the tab order.
function yearCard(year: Year, guilds: { id: string; name: string; color: string | null }[]) {
  const state = (k: YearDay['kind'], mood?: number) =>
    k === 'mood' ? moodLabel(mood!) : t(k === 'missed' ? 'me.year.missed' : k === 'pending' ? 'me.year.pending' : k === 'vacation' ? 'me.year.vacation' : 'me.year.none')
  const cellClass = (d: YearDay) => `yd ${d.kind === 'mood' ? `yd-m${moodStep(d.mood!)}` : `yd-${d.kind}`}${d.partial ? ' yd-partial' : ''}`
  const long = (day: string) => formatDay(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  const many = guilds.length > 1
  const nameOf = (id: string) => guilds.find((x) => x.id === id)!.name
  // What a screen reader says for a square: the same as the tooltip, comments included.
  const spoken = (d: YearDay) =>
    (many ? d.guilds.filter((g) => g.kind !== 'none').map((g) => `${nameOf(g.id)}: ${state(g.kind, g.mood)}${g.message ? `. «${g.message}»` : ''}`) : [])
      .join('; ') || `${state(d.kind, d.mood)}${d.guilds[0]?.message ? `. «${d.guilds[0].message}»` : ''}`

  const grid = h('div', { class: 'year-grid', role: 'grid', 'aria-label': t('me.year.label') })
  grid.style.setProperty('--weeks', String(year.weeks.length))
  grid.style.setProperty('--rows', String(year.rows.length))
  for (const m of monthStarts(year)) {
    const label = h('span', { class: 'year-month', 'aria-hidden': 'true' }, formatDay(`${m.month}-01`, { month: 'short' }))
    label.style.gridColumn = String(m.week + 2)
    grid.append(label)
  }
  // Monday, Wednesday and Friday name their rows, as on a calendar. The column stays put while a
  // narrow grid scrolls, so every row gets its piece of it, named or not.
  const aMonday = year.weeks[1][0]!.day
  const corner = h('span', { class: 'year-weekday', 'aria-hidden': 'true' })
  corner.style.gridRow = '1'
  grid.append(corner)
  year.rows.forEach((d, r) => {
    const label = h('span', { class: 'year-weekday', 'aria-hidden': 'true' }, [0, 2, 4].includes(d) ? formatDay(addDays(aMonday, d), { weekday: 'short' }) : '')
    label.style.gridRow = String(r + 2)
    grid.append(label)
  })
  const cells: HTMLElement[] = []
  const days: YearDay[] = []
  year.rows.forEach((d, r) => {
    const row = h('div', { role: 'row', class: 'year-row' })
    year.weeks.forEach((w, i) => {
      const day = w[d]
      if (!day) return
      const cell = h('span', { role: 'gridcell', class: cellClass(day), tabindex: '-1', 'aria-label': `${long(day.day)}: ${spoken(day)}` })
      cell.style.gridColumn = String(i + 2)
      cell.style.gridRow = String(r + 2)
      cell.dataset.i = String(days.length)
      cells.push(cell)
      days.push(day)
      row.append(cell)
    })
    grid.append(row)
  })
  const indexOf = new Map(days.map((d, i) => [d.day, i]))
  const allDays = days.map((d) => d.day).sort()
  const first = indexOf.get(allDays[0])!
  const today = indexOf.get(allDays[allDays.length - 1])!
  let current = today
  cells[current].tabIndex = 0

  // The day: its face and comment, one line per server when there are several.
  const answer = (kind: YearDay['kind'], mood: number | undefined, message: string | undefined): Node[] => {
    if (kind !== 'mood') return [h('div', { class: 'muted' }, state(kind))]
    const face = h('div', { class: 'year-tip-mood' }, h('span', { class: 'year-tip-face' }, moodEmoji(mood!)), moodLabel(mood!))
    return message ? [face, h('p', { class: 'year-tip-msg' }, message)] : [face]
  }
  const ring = (color: string) => {
    const el = h('span', { class: 'swatch swatch-ring', 'aria-hidden': 'true' })
    el.style.color = color
    return el
  }
  const describe = (d: YearDay): Node[] => {
    if (!many || d.kind === 'none') return answer(d.kind, d.mood, d.guilds[0]?.message)
    return d.guilds
      .filter((g) => g.kind !== 'none')
      .flatMap((g) => {
        const info = guilds.find((x) => x.id === g.id)!
        return [h('div', { class: 'year-tip-server' }, info.color ? ring(info.color) : null, info.name), ...answer(g.kind, g.mood, g.message)]
      })
  }

  // For sight only: each square already says the same to a screen reader.
  const tooltip = h('div', { class: 'tooltip year-tip', 'aria-hidden': 'true', hidden: true })
  const scroller = h('div', { class: 'year-scroll' }, grid)
  const wrap = h('div', { class: 'year-wrap' }, scroller, tooltip)
  let shownAt = -1
  const show = (i: number) => {
    shownAt = i
    const d = days[i]
    tooltip.replaceChildren(h('div', { class: 'tooltip-title' }, formatDay(d.day, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })), ...describe(d))
    tooltip.hidden = false
    const c = cells[i].getBoundingClientRect()
    const box = wrap.getBoundingClientRect()
    const left = Math.min(Math.max(c.left - box.left + c.width / 2 - tooltip.offsetWidth / 2, 0), box.width - tooltip.offsetWidth)
    const above = c.top - box.top - tooltip.offsetHeight - 8
    tooltip.style.left = `${left}px`
    // Below the square when there is no room above it.
    tooltip.style.top = `${above >= -box.top ? above : c.bottom - box.top + 8}px`
  }
  const hide = () => (tooltip.hidden = true)
  const moveTo = (i: number) => {
    cells[current].tabIndex = -1
    current = i
    cells[current].tabIndex = 0
    cells[current].focus()
  }
  const cellOf = (e: Event) => (e.target instanceof HTMLElement && e.target.dataset.i ? Number(e.target.dataset.i) : null)
  grid.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return
    const i = cellOf(e)
    if (i === null) hide()
    else show(i)
  })
  grid.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && hide())
  // A tap shows the day until the next tap elsewhere, or a scroll.
  grid.addEventListener('click', (e) => {
    const i = cellOf(e)
    // A second tap on the same day closes it.
    if (i === null || (!tooltip.hidden && i === shownAt)) return hide()
    moveTo(i)
    show(i)
  })
  const tapAway = (e: PointerEvent) => {
    if (!grid.isConnected) return document.removeEventListener('pointerdown', tapAway)
    if (!grid.contains(e.target as Node)) hide()
  }
  document.addEventListener('pointerdown', tapAway)
  scroller.addEventListener('scroll', hide, { passive: true })
  window.addEventListener('scroll', () => grid.isConnected && hide(), { passive: true })
  grid.addEventListener('focusin', (e) => {
    const i = cellOf(e)
    if (i !== null && cells[i].matches(':focus-visible')) show(i)
  })
  grid.addEventListener('focusout', hide)
  grid.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return hide()
    const at = days[current].day
    const row = (dir: number) => {
      // The next square up or down in the same week, skipping rows that aren't shown.
      for (let n = 1; n < 7; n++) {
        const i = indexOf.get(addDays(at, dir * n))
        if (i !== undefined) return i
        if ((((new Date(`${at}T00:00:00Z`).getUTCDay() + 6) % 7) + dir * n) % 7 === (dir > 0 ? 6 : 0)) break
      }
      return undefined
    }
    const sameRow = days.map((d, i) => ({ d, i })).filter(({ d }) => new Date(`${d.day}T00:00:00Z`).getUTCDay() === new Date(`${at}T00:00:00Z`).getUTCDay())
    const target =
      e.key === 'ArrowLeft' ? indexOf.get(addDays(at, -7))
      : e.key === 'ArrowRight' ? indexOf.get(addDays(at, 7))
      : e.key === 'ArrowUp' ? row(-1)
      : e.key === 'ArrowDown' ? row(1)
      : e.key === 'Home' ? (e.ctrlKey ? first : sameRow[0].i)
      : e.key === 'End' ? (e.ctrlKey ? today : sameRow[sameRow.length - 1].i)
      : undefined
    if (target === undefined) return
    e.preventDefault()
    moveTo(target)
  })
  // Today is on the right: on a narrow screen the grid scrolls and starts there.
  requestAnimationFrame(() => (scroller.scrollLeft = scroller.scrollWidth))

  const sample = (cls: string) => h('span', { class: `yd ${cls}`, 'aria-hidden': 'true' })
  const legend = h(
    'ul',
    { class: 'year-legend' },
    h('li', {}, t('mood.1'), ...[1, 2, 3, 4, 5].map((n) => sample(`yd-m${n}`)), t('mood.5')),
    h('li', {}, sample('yd-missed'), t('me.year.missed')),
    many && days.some((d) => d.partial) ? h('li', {}, sample('yd-m4 yd-partial'), t('me.year.partial')) : null,
    h('li', {}, sample('yd-vacation'), t('me.year.vacation')),
    h('li', {}, sample('yd-none'), t('me.year.none')),
  )
  return h('section', { class: 'card year-card' }, wrap, legend)
}

function myGuildCard(g: api.MyGuildMoods, color: string | null) {
  const msgs = latestMessages(g)
  const streak = g.streak === 0 ? t('me.streak.none') : g.streak === 1 ? t('me.streak.one') : t('me.streak', { n: formatNumber(g.streak) })
  return h(
    'section',
    { class: 'card my-guild' },
    h('h2', { class: 'my-guild-name' }, color ? swatch(color) : null, g.name),
    h(
      'div',
      { class: 'my-guild-stats' },
      // Labelled «Your average», so the number under the server's name isn't read as the team's.
      g.responses > 0 ? h('span', { class: 'stat-label' }, t('me.yourAverage')) : null,
      g.responses > 0
        ? h('span', { class: 'stat-value' }, h('span', { class: 'stat-emoji', 'aria-hidden': 'true' }, moodEmoji(g.average)), formatNumber(g.average, 1), h('span', { class: 'stat-unit' }, ' / 5'))
        : h('span', { class: 'stat-value muted' }, '–'),
      h(
        'span',
        { class: 'my-guild-meta' },
        h('span', {}, g.responses > 0 ? `${moodLabel(g.average)} · ${answers(g.responses)}` : t('chart.noAnswers')),
        h('span', { class: g.streak > 0 ? 'streak streak-on' : 'streak' }, streak),
      ),
    ),
    // Older APIs don't say whether the server is anonymous: then the line is left out.
    g.anonymous === undefined
      ? null
      : h('p', { class: 'muted small' }, icons.inline(g.anonymous ? icons.lock : icons.eye), myMode(g)),
    h('h3', { class: 'small secondary' }, t('me.latest')),
    msgs.length
      ? h(
          'ul',
          { class: 'messages' },
          ...msgs.map((e) =>
            h(
              'li',
              {},
              h('span', { class: 'msg-mood', title: moodLabel(e.mood) }, moodEmoji(e.mood)),
              h('div', {}, h('p', { class: 'msg-text' }, e.message ?? ''), h('span', { class: 'muted small' }, formatDay(e.day, { weekday: 'short', day: 'numeric', month: 'short' }))),
            ),
          ),
        )
      : h('p', { class: 'muted small' }, t('me.noComments')),
  )
}

function swatch(color: string) {
  const el = h('span', { class: 'swatch', 'aria-hidden': 'true' })
  el.style.background = color
  return el
}

async function renderSettings(m: api.Me, guildID: string, focus: string | null = null) {
  const g = m.guilds.find((x) => x.discord_guild_id === guildID)
  if (!g) {
    page(header(m), h('main', { class: 'container' }, h('div', { class: 'card empty' }, h('p', {}, t('guild.notFound')), h('a', { class: 'btn', href: '#/servers' }, t('nav.servers')))))
    return
  }
  // Back to the charts as they were left: the same period.
  const period = periodOf.get(guildID)
  const back = h('a', { class: 'back', href: `#/g/${guildID}${period ? `?p=${period}` : ''}` }, `← ${t('settings.back')}`)
  if (!api.canManage(g)) {
    page(header(m), h('main', { class: 'container narrow' }, back, h('h1', {}, g.name), h('div', { class: 'card' }, h('p', {}, api.adminName(g) ? t('settings.readonly.named', { name: api.adminName(g) }) : t('settings.readonly')))))
    return
  }
  // Who has access, the server export and deleting it are for owners only. The demo can show who
  // has access, but has nothing to export or delete.
  const owner = api.isOwner(g)
  const real = owner && !api.isDemo
  const onSaved = (updated: api.Guild) => {
    const before = m.guilds.find((x) => x.discord_guild_id === updated.discord_guild_id)
    m.guilds = m.guilds.map((x) => (x.discord_guild_id === updated.discord_guild_id ? { ...updated, access: x.access } : x))
    if (before?.canvas_enabled !== updated.canvas_enabled) reloadCanvas()
    // Who plays depends on the game being on (and on roles the API knows): ask again and redraw the
    // top bar, so its «Who's who?» link follows at once.
    if (before?.games_enabled !== updated.games_enabled) void refreshBar()
  }
  const sections: [label: string, card: HTMLElement | null][] = [
    [t('settings.title'), settingsForm(g, onSaved, () => renderLanding(null))],
    [t('survey.title'), surveyMessageCard(g, onSaved, () => renderLanding(null), m.user)],
    [t('surveyRoles.title'), surveyRolesCard(g, onSaved, () => renderLanding(null))],
    [t('vacation.title'), guildVacationsCard(g, () => renderLanding(null))],
    [t('access.title'), owner ? accessCard(g, () => refreshAfterHandover(guildID), () => renderLanding(null)) : null],
    [t('export.title'), real ? guildExport(g, () => renderLanding(null)) : null],
    [
      t('danger.title'),
      real
        ? dangerZone(
            g,
            () => {
              m.guilds = m.guilds.filter((x) => x.discord_guild_id !== guildID)
              renderDeleted(m, g.name)
            },
            () => renderLanding(null),
          )
        : null,
    ],
  ]
  const cards = sections.flatMap(([label, card], i) => (card ? [{ label, card, id: `section-${i}` }] : []))
  cards.forEach((c) => {
    c.card.id ||= c.id
    // The section list moves focus to the card it scrolls to, so Tab carries on from there.
    c.card.tabIndex = -1
  })
  unsavedCards = () => cards.filter((c) => c.card.isConnected && c.card.querySelector('[data-dirty="true"]')).map((c) => c.label)
  const shown = page(
    header(m),
    h(
      'main',
      { class: 'container settings-page' },
      h(
        'div',
        { class: 'settings-layout' },
        h('div', { class: 'settings-head' }, back, h('h1', {}, g.name), h('p', { class: 'muted' }, t('settings.assistant'))),
        sectionNav(cards),
        h('div', { class: 'settings-sections' }, ...cards.map((c) => c.card)),
      ),
    ),
  )
  if (!(await shown)) return
  // «Start →», «Change →» and the like open the page on the control they are about.
  const target = focus ? document.getElementById(focus) : null
  if (target) {
    target.scrollIntoView({ block: 'center' })
    if (target.tabIndex < 0 && !target.matches('input, select, textarea, button')) target.tabIndex = -1
    target.focus({ preventScroll: true })
  }
}

// The «Who gets the survey» card, for links that lead to it (see renderSettings' sections).
const surveyRolesSection = 'section-2'

// sectionNav lists the settings cards beside them on a wide screen and above them on a phone.
// The links scroll instead of changing the hash, which the router owns, and the one being read
// is highlighted as the page scrolls.
function sectionNav(cards: { label: string; card: HTMLElement }[]): HTMLElement {
  const links = cards.map(({ label, card }) =>
    // Only the danger zone's link is red; owners alone have it, and the demo doesn't.
    h('button', { class: label === t('danger.title') ? 'section-link section-danger' : 'section-link', type: 'button', onclick: () => { card.scrollIntoView({ block: 'start' }); card.focus({ preventScroll: true }); pinned = cards.findIndex((c) => c.card === card); mark(pinned) } }, label),
  )
  let pinned = -1
  const nav = h('nav', { class: 'settings-nav', 'aria-label': t('settings.sections') }, ...links)
  // On a phone the list is one scrolling row: the marked section stays in view, and the edge fades
  // while there are more sections to the right.
  const fade = () => nav.classList.toggle('more-right', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2)
  nav.addEventListener('scroll', fade, { passive: true })
  requestAnimationFrame(fade)
  const mark = (i: number) =>
    links.forEach((l, j) => {
      if (j !== i) return l.removeAttribute('aria-current')
      l.setAttribute('aria-current', 'true')
      if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: l.offsetLeft - nav.clientWidth / 2 + l.offsetWidth / 2 })
    })
  mark(0)
  const visible = new Set<Element>()
  const spy = new IntersectionObserver(
    (entries) => {
      if (!nav.isConnected) return spy.disconnect()
      for (const e of entries) (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target))
      // A clicked link stays marked until the user scrolls on their own.
      if (pinned >= 0) return
      const atBottom = innerHeight + scrollY >= document.documentElement.scrollHeight - 4
      const i = atBottom ? cards.length - 1 : cards.findIndex((c) => visible.has(c.card))
      if (i >= 0) mark(i)
    },
    { rootMargin: '-80px 0px -55% 0px' },
  )
  cards.forEach((c) => spy.observe(c.card))
  addEventListener('wheel', () => (pinned = -1), { passive: true })
  addEventListener('touchmove', () => (pinned = -1), { passive: true })
  return nav
}

// The settings list sticks under the top bar, whose height depends on the width (on a phone the
// links wrap to a second row). The demo's head stops sticking on a phone, and then counts as 0.
// One observer for the whole app, following whichever top bar is on the page now.
let watchedBar: HTMLElement | null = null
const barSize = new ResizeObserver(() => {
  if (watchedBar) document.documentElement.style.setProperty('--topbar-h', getComputedStyle(watchedBar).position === 'sticky' ? `${watchedBar.offsetHeight}px` : '0px')
})
function stickUnderTopbar() {
  const bar = document.querySelector<HTMLElement>('.demo-head, .topbar')
  if (bar === watchedBar) return
  if (watchedBar) barSize.unobserve(watchedBar)
  watchedBar = bar
  if (bar) barSize.observe(bar)
}

// refreshAfterHandover reloads what the user can do once they gave the main admin to someone
// else, and leaves the page if they can no longer manage the server.
async function refreshAfterHandover(guildID: string) {
  try {
    me = await api.me()
  } catch (err) {
    if (err instanceof api.Unauthorized) return renderLanding(null)
    return
  }
  const g = me.guilds.find((x) => x.discord_guild_id === guildID)
  if (!g) location.hash = '#/'
  else if (!api.isOwner(g)) route()
}

function renderDeleted(m: api.Me, name: string) {
  page(
    header(m),
    h(
      'main',
      { class: 'container narrow' },
      h(
        'div',
        { class: 'card empty' },
        h('h1', {}, t('danger.done.title')),
        h('p', {}, t('danger.done.body', { name })),
        h('a', { class: 'btn', href: '#/servers' }, t('nav.servers')),
      ),
    ),
  )
}

function renderPrivacy(m: api.Me) {
  page(
    header(m, 'privacy'),
    h(
      'main',
      { class: 'container narrow' },
      h('div', {}, h('h1', {}, t('privacy.title')), h('p', { class: 'muted' }, t('privacy.subtitle'))),
      ...privacyPage(m, () => renderErased(m), () => renderLanding(null)),
    ),
  )
}

// A legal page (privacy policy, terms): with the dashboard's top bar when logged in, the
// landing's otherwise.
// A logged-out visitor who follows a link into the app (the bot's game link, say) is asked to log
// in, and comes back to the same page afterwards. Other routes show the landing page.
function signInReason(path: string) {
  if (/^\/g\/\d+(\/settings)?$/.test(path) || path === '/servers') return t('signin.guild')
  if (/^\/game\/\d+$/.test(path) || path === '/games') return t('signin.game')
  if (path === '/me') return t('signin.me')
  if (path === '/privacy') return t('signin.privacy')
  return null
}

function renderSignIn(path: string, reason: string) {
  me = null
  page(
    publicHeader('language'),
    h(
      'main',
      { class: 'container narrow' },
      h(
        'div',
        { class: 'card signin' },
        h('h1', {}, reason),
        h('p', {}, h('a', { class: 'btn btn-discord', href: `${api.loginURL}?next=${encodeURIComponent(path)}` }, discordLogo(), t('landing.login'))),
        // Someone who got the link from a colleague may not know HappyX yet.
        h('p', { class: 'signin-more small' }, h('a', { href: '#/about' }, t('signin.what')), h('a', { href: '/demo' }, t('landing.demo'))),
      ),
    ),
    landingFooter(),
  )
}

function renderLegal(m: api.Me | null, content: HTMLElement[]) {
  if (!m) me = null
  // The same bar as the landing page, so going from one to the other keeps it in place.
  page(
    m ? header(m, 'none') : publicHeader('login'),
    h('main', { class: 'container narrow policy' }, ...content),
    m ? null : landingFooter(),
  )
}

function renderErased(m: api.Me) {
  m.games = []
  page(
    header(m, 'privacy'),
    h(
      'main',
      { class: 'container narrow' },
      h(
        'div',
        { class: 'card empty' },
        h('h1', {}, t('privacy.erased.title')),
        h('p', {}, t('privacy.erased.body')),
        h('a', { class: 'btn', href: '#/me' }, t('nav.me')),
      ),
    ),
  )
}

function renderGames(m: api.Me) {
  const list = m.games.length
    ? h(
        'ul',
        { class: 'guild-list' },
        ...m.games.map((g) =>
          h(
            'li',
            {},
            h(
              'a',
              { class: 'card guild-card', href: `#/game/${g.discord_guild_id}` },
              h('span', { class: 'guild-icon', 'aria-hidden': 'true' }, g.name.slice(0, 1).toUpperCase()),
              h('span', { class: 'guild-text' }, h('strong', {}, g.name), h('span', { class: 'muted small' }, t('game.title'))),
            ),
          ),
        ),
      )
    : h('div', { class: 'card empty' }, h('p', {}, t('games.empty')))
  page(header(m, 'games'), h('main', { class: 'container' }, h('h1', {}, t(m.games.length ? 'games.title' : 'game.title')), list))
}

async function renderGame(m: api.Me, guildID: string, toHistory = false) {
  const name = m.games.find((g) => g.discord_guild_id === guildID)?.name ?? ''
  const loading = api.game(guildID)
  await whileLoading(loading)
  const body = h('div', { class: 'dashboard', 'aria-busy': 'true' }, skeleton('game'))
  const subtitle = h('p', { class: 'muted' }, name ? t('game.subtitle', { guild: name }) : '')
  page(
    header(m, 'games'),
    h(
      'main',
      { class: 'container game-page' },
      h('div', {}, h('h1', {}, t('game.title')), subtitle),
      body,
    ),
  )
  let board: api.GameBoard
  try {
    board = await loading
  } catch (err) {
    if (err instanceof api.Unauthorized) return renderLanding(null)
    if (err instanceof api.NotFound) {
      body.replaceChildren(h('div', { class: 'card empty' }, h('p', {}, t('game.notFound')), h('a', { class: 'btn', href: '#/me' }, t('nav.me'))))
      body.removeAttribute('aria-busy')
      return
    }
    body.replaceChildren(errorCard(err))
    body.removeAttribute('aria-busy')
    return
  }
  subtitle.textContent = t('game.subtitle', { guild: board.name })
  body.removeAttribute('aria-busy')
  body.replaceChildren(...gamePage(board, () => renderLanding(null)))
  if (toHistory) body.querySelector('#history')?.scrollIntoView()
}

function stat(label: string, value: Node | string, note?: Node | string, help?: string) {
  // «card»: an <article>; inside, a description list pairs the figure with its name. «How is
  // this counted?» is a toggletip («interest-triggered-tooltips»): wanted now and then, not always.
  const tip = help ? toggletip(t('help.what', { name: label }), help) : null
  return h(
    'article',
    { class: 'card stat' },
    h('dl', {}, h('dt', { class: 'stat-label' }, h('span', {}, label), ...(tip ?? [])), h('dd', { class: 'stat-value' }, value), note ? h('dd', { class: 'muted small' }, note) : null),
  )
}

function messagesCard(r: api.Report) {
  const list = h('ul', { class: 'messages' })
  let current: MoodFilter = 'all'
  // A day or week picked on the chart or its table: only its comments, whatever the mood.
  let days: { from: string; to: string } | null = null
  // Anonymous comments have no day, so a picked day never shows them.
  const inDays = (msg: api.ReportMessage, d: { from: string; to: string }) => msg.day !== undefined && msg.day >= d.from && msg.day <= d.to
  let all = false
  const counts = Object.fromEntries(moodFilters.map((f) => [f, filterMessages(r.messages, f).length])) as Record<MoodFilter, number>
  // «browser-ui-theming»: one choice among a few, laid out inline = native radios inside labels,
  // styled with label:has(:checked). A check mark shows the chosen one besides the colour.
  // Built once: draw() only changes which one is checked, so focus stays on the radio that the
  // arrow keys moved to.
  const radios = new Map<MoodFilter, HTMLInputElement>()
  const radio = (f: MoodFilter) => {
    const input = h('input', { type: 'radio', name: 'mood-filter', onchange: () => show(f) }) as HTMLInputElement
    radios.set(f, input)
    return h('label', { class: 'chip' }, input, h('span', { class: 'chip-mark', 'aria-hidden': 'true' }), h('span', {}, `${t(`messages.filter.${f}`)} · ${formatNumber(counts[f])}`))
  }
  // A day picked on the chart isn't one of the choices: a button that removes it.
  const clearText = h('span', {})
  const clear = h('button', { type: 'button', class: 'chip chip-clear', onclick: () => { show(current); radios.get(current)?.focus() } }, clearText, h('span', { 'aria-hidden': 'true' }, ' ×'))
  // Anonymous comments have no mood: filtering by mood only makes sense when some have one.
  const moods = moodFilters.some((f) => f !== 'all' && counts[f] > 0)
  const chips = h(
    'fieldset',
    { class: 'chips' },
    h('legend', { class: 'sr-only' }, t('messages.filter')),
    ...moodFilters.filter((f) => f === 'all' || counts[f] > 0).map(radio),
    clear,
  )
  const hiddenNote = h('p', { class: 'muted small', hidden: true }, t('messages.anonymous.filtered'))
  const more = h('button', { class: 'btn btn-ghost small more-btn', type: 'button' })
  more.addEventListener('click', () => {
    all = true
    draw()
  })
  const draw = () => {
    // Named comments newest first; anonymous ones after them, in the order they came, which has
    // nothing to do with when they were written.
    const picked = days ? r.messages.filter((msg) => inDays(msg, days!)) : filterMessages(r.messages, current)
    const matching = [...picked.filter((msg) => msg.mood !== undefined).reverse(), ...picked.filter((msg) => msg.mood === undefined)]
    const shown = all ? matching : matching.slice(0, 8)
    more.hidden = shown.length === matching.length
    more.textContent = t('messages.more', { n: formatNumber(matching.length) })
    list.replaceChildren(
      ...(shown.length
        ? shown.map((msg) =>
            msg.mood === undefined || msg.day === undefined
              ? h('li', { class: 'msg-plain' }, h('p', { class: 'msg-text' }, msg.message))
              : h(
                  'li',
                  {},
                  h('span', { class: 'msg-mood', title: moodLabel(msg.mood) }, moodEmoji(msg.mood)),
                  h(
                    'div',
                    {},
                    h('p', { class: 'msg-text' }, msg.message),
                    h('span', { class: 'muted small' }, [api.shownName(msg), formatDay(msg.day, { weekday: 'short', day: 'numeric', month: 'short' })].filter(Boolean).join(' · ')),
                  ),
                ),
          )
        : [h('li', { class: 'muted' }, t(r.messages.length ? 'messages.filter.none' : 'messages.empty'))]),
    )
    // A mood filter or a picked day leaves the anonymous comments out: they have neither.
    hiddenNote.hidden = (current === 'all' && !days) || !r.messages.some((msg) => msg.mood === undefined)
    for (const [f, input] of radios) input.checked = !days && f === current
    clear.hidden = !days
    if (days) clearText.textContent = t('messages.filter.clear', { day: days.from === days.to ? formatDay(days.from, { weekday: 'short', day: 'numeric', month: 'short' }) : t('me.weekOf', { day: formatDay(days.from, { day: 'numeric', month: 'short' }) }) })
  }
  function show(f: MoodFilter) {
    current = f
    days = null
    all = false
    draw()
  }
  draw()
  const showDays = (from: string, to: string) => {
    days = { from, to }
    all = true
    draw()
  }
  // One line on what the comments leave out: their authors, and the withheld days' comments.
  const withheld = r.days.some((d) => d.withheld) ? ` ${t('messages.withheld')}` : ''
  const privacy = r.anonymous ? t('messages.anonymous') + withheld : r.messages.some((m) => !m.username) ? t('messages.earlier_anonymous') + withheld : withheld.trim()
  const countIn = (from: string, to: string) => r.messages.filter((msg) => inDays(msg, { from, to })).length
  const card = h(
    'section',
    { class: 'card' },
    h('h2', {}, t('messages.title')),
    privacy ? h('p', { class: 'muted small privacy-note' }, icons.lock(), privacy) : null,
    moods ? chips : null,
    hiddenNote,
    list,
    more,
  )
  return { card, show, showDays, countIn }
}

// Moving on from a page that is on screen: it stays, marked busy (and dimmed if this takes a
// while), until the next page's data is in, so the next page is drawn once, complete, in one
// fade, with no skeleton in between. On the first load nothing is on screen: the page draws its
// skeleton and fills it in.
let loads = 0
async function whileLoading(data: Promise<unknown>) {
  const main = app.querySelector('main')
  if (!main) return
  loads++
  main.setAttribute('aria-busy', 'true')
  await data.then(() => {}, () => {})
  if (--loads === 0) main.removeAttribute('aria-busy')
}

// The part of a page that shows loaded data. Data that is already in (see whileLoading) goes in
// before the page is drawn; data that comes later replaces the skeleton with a cross-fade.
function dataArea(shape: 'dashboard' | 'me' = 'dashboard') {
  const body = h('div', { class: 'dashboard', 'aria-busy': 'true' }, skeleton(shape))
  const show = (...nodes: Node[]) => {
    const swap = () => {
      body.replaceChildren(...nodes)
      body.removeAttribute('aria-busy')
    }
    if (body.isConnected) void crossFade(swap)
    else swap()
  }
  return { body, show }
}

// A grey outline of what is loading, in the page's own shape so nothing jumps when it arrives.
function skeleton(shape: 'dashboard' | 'me' | 'game' = 'dashboard') {
  if (shape === 'me') return h('div', { class: 'skeleton' }, h('div', { class: 'sk sk-chart' }), h('div', { class: 'grid-2' }, h('div', { class: 'sk sk-card' })))
  if (shape === 'game') return h('div', { class: 'skeleton' }, h('div', { class: 'sk sk-steps' }), h('div', { class: 'sk sk-card' }))
  return h('div', { class: 'skeleton' }, h('div', { class: 'sk-row' }, ...[0, 1, 2, 3].map(() => h('div', { class: 'sk sk-stats' }))), h('div', { class: 'sk sk-chart' }))
}

function errorCard(err: unknown) {
  console.error(err)
  return h(
    'div',
    { class: 'card empty', role: 'alert' },
    h('h2', {}, t('error.generic')),
    h('button', { class: 'btn btn-primary', type: 'button', onclick: () => route() }, t('error.retry')),
  )
}

// The API didn't answer: a top bar without the user's links, the error with «Try again», and
// the footer, so the legal pages and the landing stay a click away.
function renderError(err: unknown) {
  me = null
  page(
    publicHeader('language'),
    h('main', { class: 'container narrow' }, errorCard(err)),
    landingFooter(),
  )
}

// A date range that breaks only before or after it, never inside («26–30 / oct»).
function nowrap(text: string) {
  return h('span', { class: 'nowrap' }, text)
}

function discordLogo() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('class', 'discord-logo')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('fill', 'currentColor')
  path.setAttribute('d', 'M20.32 4.37A19.8 19.8 0 0 0 15.4 2.85a.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.3 18.3 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.7 19.7 0 0 0-4.92 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.05 19.9 19.9 0 0 0 6 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.22-2a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1 0-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.8 8.18 1.8 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1 0 .13c-.6.35-1.22.65-1.87.9a.08.08 0 0 0-.04.1c.36.7.77 1.37 1.22 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.68-3.55-13.66a.06.06 0 0 0-.03-.03ZM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42Zm7.97 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.22 0 2.18 1.1 2.16 2.42 0 1.34-.94 2.42-2.16 2.42Z')
  svg.append(path)
  return svg
}

// Each settings card has its own Save button, so leaving the page with changes in one asks first.
let unsavedCards: () => string[] = () => []
let shownURL = location.href
window.addEventListener('hashchange', () => {
  const dirty = unsavedCards()
  if (dirty.length && !confirm(t('settings.leave', { cards: dirty.join(', ') }))) {
    history.replaceState(null, '', shownURL)
    return
  }
  shownURL = location.href
  route()
})
window.addEventListener('beforeunload', (e) => {
  if (unsavedCards().length) e.preventDefault()
})
route()

const capitalize = (x: string) => x.charAt(0).toLocaleUpperCase() + x.slice(1)

// myGamesCard is your own «Who's who?» score in one server, for the period picked above. The
// bars only show from three rounds on: with fewer, the total says it all.
function myGamesCard(g: api.MyGames['guilds'][number], many: boolean) {
  const { weeks, correct, guesses, bars: recent } = gameTotals(g.weeks)
  const list = recent.length === 0 ? null : h(
    'ol',
    { class: 'mygames-bars' },
    ...recent.map((w) => {
      const day = formatDay(w.week, { day: 'numeric', month: 'short' })
      const score = t('game.history.score', { correct: w.correct, guesses: w.guesses })
      const fill = h('span', { class: 'mygames-fill' })
      // A sliver even at 0, so a round with no right guesses still shows as played.
      fill.style.height = `${Math.max(4, share(w.correct, w.guesses))}%`
      return h('li', {}, h('span', { class: 'sr-only' }, `${day}: ${score}`), h('span', { class: 'mygames-col', 'aria-hidden': 'true' }, fill), h('span', { class: 'small mygames-score', 'aria-hidden': 'true' }, score), h('span', { class: 'muted small', 'aria-hidden': 'true' }, day))
    }),
  )
  // A long period shows only the latest rounds: say so, so the bars don't read as all of them.
  const bars = list && (recent.length < weeks.length ? h('div', { class: 'mygames-recent' }, h('p', { class: 'muted small' }, t('me.games.bars', { n: recent.length })), list) : list)
  return h(
    'section',
    { class: 'card mygames' },
    h('h2', {}, many ? t('me.games.title.guild', { guild: g.name }) : t('me.games.title')),
    h('div', { class: bars ? 'mygames-body' : 'mygames-body mygames-solo' }, h('div', { class: 'mygames-total' }, h('strong', { class: 'stat-value' }, t('me.games.total', { correct, guesses })), h('span', { class: 'muted small' }, weeks.length === 1 ? t('me.games.rounds.one') : t('me.games.rounds', { n: weeks.length })), h('a', { href: `#/game/${g.discord_guild_id}?history`, class: 'small' }, `${t('me.games.link')} →`)), bars),
  )
}
