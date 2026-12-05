// Plain-words step log for the owner's release check (owner 2026-12-02: steps "human readable by expressing clicking
// what the human sees, not what is on the backend"). The page a journey's steps receive is wrapped: every action on
// an element found by test id is written as the element's on-screen label, read in the browser, never as the id.
// Passwords are never written.

const MAX_LABEL = 60;

/** In the browser: what a person sees on the element. Must stay self-contained (it is serialised by Playwright). */
function seenOnScreen(el) {
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const short = (s) => (clean(s).length <= 60 ? clean(s) : '');
  const byId = (id) => (id ? document.getElementById(id) : null);
  const labelled = clean([...String(el.getAttribute('aria-labelledby') || '').split(/\s+/)].map((id) => byId(id)?.innerText).join(' '));
  const heading = el.querySelector?.('h1,h2,h3,h4,legend,label,[role=heading]');
  const label = clean(el.getAttribute('aria-label')) || labelled || clean(el.labels?.[0]?.innerText)
    || short(el.innerText) || clean(el.getAttribute('placeholder')) || clean(el.getAttribute('title'))
    || (heading ? short(heading.innerText) : '') || (el.tagName === 'INPUT' && el.type !== 'password' ? short(el.value) : '');
  return { tag: el.tagName.toLowerCase(), role: clean(el.getAttribute('role')), type: clean(el.type), label };
}

const quote = (s) => `"${String(s).slice(0, MAX_LABEL)}"`;
/** Last resort when the element is not on the page: the test id in words (default-model-select -> default model select). */
const idInWords = (id) => String(id).replace(/[-_](button|input|link|select|textarea|tab|checkbox)$/i, '').replace(/[-_]+/g, ' ').trim();

function clickText(seen) {
  if (!seen.label) return 'Clicks an unlabelled control';
  if (seen.role === 'tab') return `Opens the ${quote(seen.label)} tab`;
  if (seen.tag === 'a' || seen.role === 'link') return `Clicks the ${quote(seen.label)} link`;
  if (seen.type === 'checkbox' || seen.role === 'checkbox') return `Ticks ${quote(seen.label)}`;
  if (seen.tag === 'button' || seen.role === 'button') return `Clicks the ${quote(seen.label)} button`;
  return `Clicks ${quote(seen.label)}`;
}

function fillText(seen, value) {
  const field = seen.label ? ` into ${quote(seen.label)}` : '';
  return seen.type === 'password' ? `Types a password${field}` : `Types ${quote(value)}${field}`;
}

const seesText = (seen) => (seen.label ? `Sees ${quote(seen.label)}` : 'Sees a section of the page (no visible label)');

const FAILED = {
  click: (id) => `Tried to click "${idInWords(id)}", but it was not there`,
  fill: (id) => `Tried to type into "${idInWords(id)}", but it was not there`,
  waitFor: (id) => `Expected to see "${idInWords(id)}", but it never appeared`,
};

async function seen(locator) {
  try { return (await locator.evaluate(seenOnScreen, undefined, { timeout: 2000 })) || {}; } catch { return {}; }
}

/** Wraps a locator so click / fill / waitFor are logged in plain words. */
function recordingLocator(locator, id, log) {
  const act = (name, words) => async (...args) => {
    try {
      // Read the label before a click (a click may leave the page), after a wait or fill (the element is there then).
      const before = name === 'click' ? await seenOrNull(locator) : null;
      const out = await locator[name](...args);
      const s = before ?? (await seen(locator));
      log.push({ text: words(s, args), ok: true });
      return out;
    } catch (e) {
      log.push({ text: FAILED[name](id), ok: false });
      throw e;
    }
  };
  const seenOrNull = async (l) => { const s = await seen(l); return s.tag ? s : null; };
  const wrapped = {
    click: act('click', (s) => clickText(s)),
    fill: act('fill', (s, [value]) => fillText(s, value)),
    waitFor: act('waitFor', (s) => seesText(s)),
  };
  const chain = new Set(['first', 'last', 'nth', 'filter', 'locator']);
  return new Proxy(locator, {
    get(target, prop) {
      if (prop in wrapped) return wrapped[prop];
      const v = Reflect.get(target, prop, target);
      if (chain.has(prop) && typeof v === 'function') return (...a) => recordingLocator(v.apply(target, a), id, log);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

const pathOf = (url) => { try { const u = new URL(url); return `${u.pathname === '/' && u.hash ? '/' : u.pathname}${u.hash}`; } catch { return String(url); } };

/** The page the journey's steps get: same page, with getByTestId and goto logged into `log`. */
export function recordingPage(page, log) {
  return new Proxy(page, {
    get(target, prop) {
      if (prop === 'getByTestId') return (id, ...a) => recordingLocator(target.getByTestId(id, ...a), id, log);
      if (prop === 'goto') {
        return async (url, ...a) => {
          const out = await target.goto(url, ...a);
          log.push({ text: `Opens the page ${String(url).startsWith('/') ? url : pathOf(url)}`, ok: true });
          return out;
        };
      }
      const v = Reflect.get(target, prop, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
}

