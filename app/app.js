/* global CONFIG */

const appState = {
  owm: null,
  ha: [],
  errors: { owm: null, ha: null }
};

const dom = {};
let clockTimer = null;
let owmTimer   = null;
let haTimer    = null;

document.addEventListener('DOMContentLoaded', init);

// ---------------------------------------------------------------------------
// Session Storage cache (TTL = REFRESH_INTERVAL_OWM_MS lub 10 min fallback)
// ---------------------------------------------------------------------------

const SS_KEY = 'weather_owm_cache';

function cacheSet(data) {
  try {
    sessionStorage.setItem(SS_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch (_) { /* TV może nie obsługiwać — cicho ignoruj */ }
}

function cacheGet() {
  try {
    const raw = sessionStorage.getItem(SS_KEY);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    const ttl = (CONFIG.REFRESH_INTERVAL_OWM_MS) || 600000;
    if (Date.now() - ts > ttl) return null;
    return data;
  } catch (_) {
    return null;
  }
}

function cacheClear() {
  try { sessionStorage.removeItem(SS_KEY); } catch (_) {}
}

// ---------------------------------------------------------------------------
// Init
// ---------------------------------------------------------------------------

function init() {
  if (typeof CONFIG === 'undefined') {
    renderConfigError();
    return;
  }
  cacheDom();
  renderStaticContent();
  updateClock();
  startTimers();
  loadAllData();
}

function cacheDom() {
  dom.appShell          = document.getElementById('appShell');
  dom.cityName          = document.getElementById('cityName');
  dom.clock             = document.getElementById('clock');
  dom.lastUpdated       = document.getElementById('lastUpdated');
  dom.owmStatusChip     = document.getElementById('owmStatusChip');
  dom.haStatusChip      = document.getElementById('haStatusChip');
  dom.weatherSummary    = document.getElementById('weatherSummary');
  dom.weatherEmoji      = document.getElementById('weatherEmoji');
  dom.currentTemp       = document.getElementById('currentTemp');
  dom.currentFeelsLike  = document.getElementById('currentFeelsLike');
  dom.currentDescription= document.getElementById('currentDescription');
  dom.currentHumidity   = document.getElementById('currentHumidity');
  dom.currentWind       = document.getElementById('currentWind');
  dom.currentUvi        = document.getElementById('currentUvi');
  dom.currentPressure   = document.getElementById('currentPressure');
  dom.currentVisibility = document.getElementById('currentVisibility');
  dom.todayRange        = document.getElementById('todayRange');
  dom.hourlyForecast    = document.getElementById('hourlyForecast');
  dom.dailyForecast     = document.getElementById('dailyForecast');
  dom.sensorGrid        = document.getElementById('sensorGrid');
}

function renderStaticContent() {
  dom.cityName.textContent = CONFIG.OWM_CITY_NAME || '—';
  dom.sensorGrid.replaceChildren();

  for (const entity of CONFIG.HA_ENTITIES) {
    const card = document.createElement('article');
    card.className = 'sensor-card';
    card.tabIndex  = 0;
    card.dataset.entityId = entity.entity_id;
    card.setAttribute('aria-label', entity.label);
    card.innerHTML = `
      <div>
        <div class="sensor-top">
          <div>
            <div class="sensor-label">${escapeHtml(entity.label)}</div>
            <div class="sensor-value-container">
              <span class="sensor-value unitless" data-role="value">—</span>
              <span class="sensor-unit" data-role="unit">${escapeHtml(entity.unit || '')}</span>
            </div>
          </div>
          <div class="sensor-icon" aria-hidden="true">${escapeHtml(entity.icon || '◌')}</div>
        </div>
      </div>
    `;
    dom.sensorGrid.appendChild(card);
  }

  setStatus(dom.owmStatusChip, 'loading', 'Czekam na OpenWeatherMap');
  setStatus(dom.haStatusChip,  'loading', 'Czekam na Home Assistant');
}

function startTimers() {
  const clockInterval = CONFIG.SHOW_SECONDS ? 1000 : 60000;
  clockTimer = window.setInterval(updateClock, clockInterval);
  owmTimer   = window.setInterval(loadOwmData, CONFIG.REFRESH_INTERVAL_OWM_MS);
  haTimer    = window.setInterval(loadHaData,  CONFIG.REFRESH_INTERVAL_HA_MS);
  window.addEventListener('focus', loadAllData);
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

async function loadAllData() {
  await Promise.allSettled([loadOwmData(), loadHaData()]);
  initSpatialNav(); // po załadowaniu danych karty są w DOM
}

async function loadOwmData() {
  // Najpierw spróbuj cache
  const cached = cacheGet();
  if (cached) {
    appState.owm = cached;
    appState.errors.owm = null;
    renderOwmData(cached);
    setStatus(dom.owmStatusChip, 'ready',
      `Z cache: ${formatTimestamp(new Date())}`);
    return;
  }

  setStatus(dom.owmStatusChip, 'loading', 'Pobieranie prognozy zewnętrznej');

  try {
    const data = await fetchJson(buildOwmUrl(), {
      headers: { Accept: 'application/json' }
    });
    cacheSet(data);
    appState.owm = data;
    appState.errors.owm = null;
    renderOwmData(data);
    setStatus(dom.owmStatusChip, 'ready',
      `Aktualne: ${formatTimestamp(new Date())}`);
  } catch (error) {
    appState.errors.owm = error.message;
    setStatus(dom.owmStatusChip, 'error', 'Błąd pobierania prognozy');
    dom.weatherSummary.textContent = 'Brak danych z OpenWeatherMap';
  }
}

async function loadHaData() {
  setStatus(dom.haStatusChip, 'loading', 'Pobieranie danych z czujników');

  try {
    const entries = await Promise.allSettled(
      CONFIG.HA_ENTITIES.map(async (entity) => {
        const state = await fetchJson(buildHaStateUrl(entity.entity_id), {
          headers: buildHaHeaders()
        });
        return {
          ...entity,
          state,
          lastChanged: state.last_changed || state.last_updated || null
        };
      })
    );

    const resolved = entries.map((entry, index) => {
      if (entry.status === 'fulfilled') {
        return { ...entry.value, error: null };
      }
      return {
        ...CONFIG.HA_ENTITIES[index],
        state: null,
        lastChanged: null,
        error: entry.reason?.message || 'Nieznany błąd'
      };
    });

    const hasErrors = resolved.some((item) => item.error);
    appState.ha = resolved;
    appState.errors.ha = hasErrors ? 'Część sensorów nie odpowiedziała' : null;

    renderHaData(resolved);
    setStatus(
      dom.haStatusChip,
      hasErrors ? 'error' : 'ready',
      hasErrors
        ? 'Część sensorów niedostępna'
        : `Odświeżono ${formatTimestamp(new Date())}`
    );
  } catch (error) {
    appState.errors.ha = error.message;
    setStatus(dom.haStatusChip, 'error', 'Błąd pobierania sensorów');
    renderHaFallback(error.message);
  }
}

// ---------------------------------------------------------------------------
// Rendering — OWM
// ---------------------------------------------------------------------------

function renderOwmData(data) {
  if (!data || !data.current) return;

  const current    = data.current;
  const weather    = current.weather?.[0] || {};
  const dailyToday = data.daily?.[0] || null;

  dom.weatherSummary.textContent    = weather.description ? capitalize(weather.description) : 'Pogoda bieżąca';
  dom.weatherEmoji.textContent      = weatherIcon(weather.icon);
  dom.currentTemp.textContent       = formatTemp(current.temp);
  dom.currentFeelsLike.textContent  = `Odczuwalna ${formatTemp(current.feels_like)} °C`;
  dom.currentDescription.textContent= weather.description ? capitalize(weather.description) : '—';
  dom.currentHumidity.textContent   = `${formatNumber(current.humidity)}%`;
  dom.currentWind.textContent       = formatWindSpeed(current.wind_speed);
  dom.currentUvi.textContent        = formatNumber(current.uvi, 1);
  dom.currentPressure.textContent   = `${formatNumber(current.pressure)} hPa`;
  dom.currentVisibility.textContent = formatVisibility(current.visibility);
  dom.todayRange.textContent        = dailyToday
    ? `${formatTemp(dailyToday.temp?.min)} / ${formatTemp(dailyToday.temp?.max)}`
    : '—';

  renderHourly(data.hourly || []);
  renderDaily(data.daily   || []);

  const updatedAt = new Date((current.dt || Math.floor(Date.now() / 1000)) * 1000);
  dom.lastUpdated.textContent = `Zewnętrzna: ${formatTimestamp(updatedAt)}`;
}

function renderHourly(hourly) {
  const items = hourly.slice(0, 24).map((item) => {
    const time    = new Date(item.dt * 1000);
    const weather = item.weather?.[0] || {};
    return `
      <article class="hourly-card" tabindex="0"
               aria-label="${escapeHtml(formatTime(time))} ${escapeHtml(capitalize(weather.description || ''))} ${escapeHtml(formatTemp(item.temp))}°C">
        <div class="hourly-time">${escapeHtml(formatTime(time))}</div>
        <div class="hourly-icon" aria-hidden="true">${escapeHtml(weatherIcon(weather.icon))}</div>
        <div class="hourly-temp">${escapeHtml(formatTemp(item.temp))}</div>
      </article>
    `;
  });
  dom.hourlyForecast.innerHTML = items.join('');
}

function renderDaily(daily) {
  const items = daily.slice(0, 7).map((item, index) => {
    const date    = new Date(item.dt * 1000);
    const weather = item.weather?.[0] || {};
    const dayLabel = index === 0 ? 'Dziś' : formatDay(date);
    return `
      <article class="daily-card" tabindex="0"
               aria-label="${escapeHtml(dayLabel)}: ${escapeHtml(capitalize(weather.description || ''))} min ${escapeHtml(formatTemp(item.temp?.min))}° max ${escapeHtml(formatTemp(item.temp?.max))}°">
        <div>
          <div class="daily-day">${escapeHtml(dayLabel)}</div>
          <div class="daily-date">${escapeHtml(formatShortDate(date))}</div>
        </div>
        <div class="daily-icon" aria-hidden="true">${escapeHtml(weatherIcon(weather.icon))}</div>
        <div class="daily-range">
          <span class="daily-min">${escapeHtml(formatTemp(item.temp?.min))}</span>
          <span class="daily-max">${escapeHtml(formatTemp(item.temp?.max))}</span>
        </div>
        <div class="daily-desc">${escapeHtml(capitalize(weather.description || ''))}</div>
      </article>
    `;
  });
  dom.dailyForecast.innerHTML = items.join('');
}

// ---------------------------------------------------------------------------
// Rendering — Home Assistant
// ---------------------------------------------------------------------------

function renderHaData(items) {
  for (const item of items) {
    const card = dom.sensorGrid.querySelector(
      `[data-entity-id="${cssEscape(item.entity_id)}"]`
    );
    if (!card) continue;

    const valueNode = card.querySelector('[data-role="value"]');
    const unitNode  = card.querySelector('[data-role="unit"]');
    const noteNode  = card.querySelector('[data-role="note"]');

    if (item.error || !item.state) {
      valueNode.textContent = '—';
      valueNode.classList.add('unitless');
      unitNode.textContent  = item.unit || '';
      if (noteNode) noteNode.textContent  = item.error || 'Brak danych';
      continue;
    }

    const friendlyValue = formatSensorValue(item.state.state);
    valueNode.textContent = friendlyValue;
    valueNode.classList.toggle('unitless', Number.isNaN(Number(friendlyValue)));
    unitNode.textContent  = item.unit || '';
    if (noteNode) noteNode.textContent  = item.state.attributes?.friendly_name || item.entity_id;
  }
}

function renderHaFallback(message) {
  for (const card of dom.sensorGrid.querySelectorAll('.sensor-card')) {
    const valueNode = card.querySelector('[data-role="value"]');
    const noteNode  = card.querySelector('[data-role="note"]');
    valueNode.textContent = '—';
    valueNode.classList.add('unitless');
    if (noteNode) noteNode.textContent  = message;
  }
}


// ---------------------------------------------------------------------------
// Error screens
// ---------------------------------------------------------------------------

function renderConfigError() {
  document.body.innerHTML = `
    <main class="app-shell">
      <section class="panel"
        style="display:flex;align-items:center;justify-content:center;min-height:100%;text-align:center;">
        <div>
          <p class="panel-label">Brak konfiguracji</p>
          <h1>Nie znaleziono obiektu CONFIG</h1>
          <p class="panel-hint"
            style="max-width:720px;margin:16px auto 0;line-height:1.7;">
            Plik config.js musi być załadowany przed app.js i zawierać
            ustawienia OpenWeatherMap oraz Home Assistant.
          </p>
        </div>
      </section>
    </main>
  `;
}

// ---------------------------------------------------------------------------
// URL builders
// ---------------------------------------------------------------------------

function buildOwmUrl() {
  const url = new URL('https://api.openweathermap.org/data/3.0/onecall');
  url.searchParams.set('lat',     String(CONFIG.OWM_LAT));
  url.searchParams.set('lon',     String(CONFIG.OWM_LON));
  url.searchParams.set('appid',   CONFIG.OWM_API_KEY);
  url.searchParams.set('units',   CONFIG.OWM_UNITS || 'metric');
  url.searchParams.set('lang',    CONFIG.OWM_LANG  || 'pl');
  url.searchParams.set('exclude', 'minutely,alerts');
  return url.toString();
}

function buildHaStateUrl(entityId) {
  return `${trimTrailingSlash(CONFIG.HA_URL)}/api/states/${encodeURIComponent(entityId)}`;
}

function buildHaHeaders() {
  return {
    Accept:        'application/json',
    Authorization: `Bearer ${CONFIG.HA_TOKEN}`
  };
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

async function fetchJson(url, options = {}) {
  const response = await fetch(url, { ...options });
  if (!response.ok) {
    const detail = await safeReadBody(response);
    throw new Error(detail || `${response.status} ${response.statusText}`);
  }
  return response.json();
}

async function safeReadBody(response) {
  try {
    const text = await response.text();
    return text ? text.slice(0, 240) : '';
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Clock
// ---------------------------------------------------------------------------

function updateClock() {
  dom.clock.textContent = formatClock(new Date());
}

function formatClock(date) {
  const options = { hour: '2-digit', minute: '2-digit' };
  if (CONFIG.SHOW_SECONDS) options.second = '2-digit';
  return date.toLocaleTimeString('pl-PL', options);
}

// ---------------------------------------------------------------------------
// Spatial Navigation (strzałki pilota webOS)
// ---------------------------------------------------------------------------

let spatialNavReady = false;

function initSpatialNav() {
  if (spatialNavReady) return; // wywołaj tylko raz
  spatialNavReady = true;

  const SELECTOR = '[tabindex="0"]';

  function getFocusables() {
    return Array.from(document.querySelectorAll(SELECTOR))
      .filter(el => el.offsetParent !== null); // pomiń ukryte
  }

  function midX(r) { return r.left + r.width  / 2; }
  function midY(r) { return r.top  + r.height / 2; }

  function findNearest(active, dx, dy) {
    const ar = active.getBoundingClientRect();
    const ax = midX(ar), ay = midY(ar);
    let best = null, bestScore = Infinity;

    for (const el of getFocusables()) {
      if (el === active) continue;
      const er = el.getBoundingClientRect();
      const ex = midX(er), ey = midY(er);
      const ddx = ex - ax, ddy = ey - ay;

      // Weryfikacja kierunku z dużo większą tolerancją w osi prostopadłej (ważne przy przeskakiwaniu między sekcjami o różnej szerokości)
      const inDir = dx !== 0
        ? Math.sign(ddx) === dx && Math.abs(ddy) < window.innerHeight * 0.5
        : Math.sign(ddy) === dy && Math.abs(ddx) < window.innerWidth * 0.5;

      if (!inDir) continue;

      const primary   = dx !== 0 ? Math.abs(ddx) : Math.abs(ddy);
      const secondary = dx !== 0 ? Math.abs(ddy) : Math.abs(ddx);
      const score     = primary + secondary * 0.4;

      if (score < bestScore) { bestScore = score; best = el; }
    }
    return best;
  }

  document.addEventListener('keydown', (e) => {
    const active = document.activeElement;

    if (!active || !active.matches(SELECTOR)) {
      if (['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) {
        const first = getFocusables()[0];
        if (first) { first.focus(); e.preventDefault(); }
      }
      return;
    }

    if (e.key === 'Enter') {
      active.click();
      return;
    }

    let dx = 0, dy = 0;
    if (e.key === 'ArrowRight') dx =  1;
    if (e.key === 'ArrowLeft')  dx = -1;
    if (e.key === 'ArrowDown')  dy =  1;
    if (e.key === 'ArrowUp')    dy = -1;
    if (dx === 0 && dy === 0)  return;

    e.preventDefault();
    const target = findNearest(active, dx, dy);
    if (target) {
      target.focus();
      target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    }
  });

  // Sfokusuj pierwszy element po załadowaniu danych
  const first = getFocusables()[0];
  if (first) first.focus();
}

// ---------------------------------------------------------------------------
// Formatters
// ---------------------------------------------------------------------------

function formatTimestamp(date) {
  return `${date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' })} ${date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' })}`;
}

function formatShortDate(date) {
  return date.toLocaleDateString('pl-PL', { day: '2-digit', month: '2-digit' });
}

function formatDay(date) {
  return date.toLocaleDateString('pl-PL', { weekday: 'short' });
}

function formatTime(date) {
  return date.toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' });
}

function formatTemp(value) {
  if (value === null || typeof value === 'undefined' || Number.isNaN(Number(value))) return '—';
  return `${Math.round(Number(value))}`;
}

function formatNumber(value, fractionDigits = 0) {
  if (value === null || typeof value === 'undefined' || Number.isNaN(Number(value))) return '—';
  return Number(value).toFixed(fractionDigits).replace(/\.0$/, '');
}

function formatSensorValue(value) {
  if (value === 'unavailable' || value === 'unknown' || value === '' || value === null || typeof value === 'undefined') return '—';
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? formatNumber(numeric, numeric % 1 === 0 ? 0 : 1)
    : String(value);
}

function formatWindSpeed(value) {
  if (value === null || typeof value === 'undefined' || Number.isNaN(Number(value))) return '—';
  if ((CONFIG.OWM_UNITS || 'metric') === 'imperial') return `${formatNumber(value, 1)} mph`;
  return `${formatNumber(Number(value) * 3.6, 1)} km/h`;
}

function formatVisibility(value) {
  if (value === null || typeof value === 'undefined' || Number.isNaN(Number(value))) return '—';
  if ((CONFIG.OWM_UNITS || 'metric') === 'imperial') return `${formatNumber(Number(value) / 1609.344, 1)} mi`;
  return `${formatNumber(Number(value) / 1000, 1)} km`;
}

// ---------------------------------------------------------------------------
// Icons & helpers
// ---------------------------------------------------------------------------

function weatherIcon(iconCode) {
  const map = {
    '01d': '☀️',  '01n': '🌙',
    '02d': '🌤️', '02n': '☁️',
    '03d': '☁️',  '03n': '☁️',
    '04d': '☁️',  '04n': '☁️',
    '09d': '🌧️', '09n': '🌧️',
    '10d': '🌦️', '10n': '🌧️',
    '11d': '⛈️',  '11n': '⛈️',
    '13d': '❄️',  '13n': '❄️',
    '50d': '🌫️', '50n': '🌫️'
  };
  return map[iconCode] || '☁️';
}

function capitalize(value) {
  if (!value) return '';
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function trimTrailingSlash(value) {
  return String(value || '').replace(/\/$/, '');
}

function setStatus(element, state, label) {
  element.classList.remove('is-loading', 'is-ready', 'is-error');
  element.classList.add(`is-${state}`);
  const textNode = element.querySelector('span:last-child');
  if (textNode) textNode.textContent = label;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&',  '&amp;')
    .replaceAll('<',  '&lt;')
    .replaceAll('>',  '&gt;')
    .replaceAll('"',  '&quot;')
    .replaceAll("'",  '&#39;');
}

function cssEscape(value) {
  if (window.CSS && typeof window.CSS.escape === 'function') {
    return window.CSS.escape(value);
  }
  return String(value).replace(/[^a-zA-Z0-9_-]/g, '\\$&');
}
